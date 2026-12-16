// Multi-layer Family-Safe 18+ Adult Content Filter for CarHub VF5 (/api/movie & /api/tv).
// Enabled by default (`hide_adult !== '0'`).

const EXACT_ADULT_SLUGS = new Set([
  'phim-18',
  'phim-18+',
  'phim18',
  'phim18+',
  '18+',
  '18-plus',
  '18plus',
  '19+',
  '19-plus',
  'nguoi-lon',
  'phim-nguoi-lon',
  'cap-3',
  'phim-cap-3',
  'adult',
  'adults',
  'erotic',
  'erotica',
  'hentai',
  'jav',
  'jav-hd',
  'av',
  'porn',
  'porno',
  'sex',
  'phim-sex',
  'xxx',
  'nsfw',
  'khieu-dam',
  'sac-duc',
  'ecchi-18',
]);

const EXPLICIT_CERTIFICATIONS = new Set([
  'nc-17',
  'nc17',
  'xxx',
  'x-rated',
  'r18',
  'r-18',
  'r18+',
  '18+',
  '19+',
  'adults only',
  'ao',
]);

const AGE_TAG_RE =
  /(?:^|[[\](\s\-_/|•·:])(?:18\+|19\+|r-?18\+?|nc-?17|xxx)(?:$|[[\])\s\-_/|•·.,!?:])/i;

const JAV_CODE_RE =
  /\b(?:SSIS|SSNI|SONE|IPX|IPZZ|IDEA|MIDE|MIDV|MIDA|ABP|ABW|ABF|STARS|START|PRED|JUL|JUQ|JUR|ADN|ATID|RBD|SHKD|FSDSS|DLDSS|CAWD|MEYD|MIAA|MIAB|PPPD|EBOD|WANZ|ROE|VENX|VEC|GVH|HMN|MIMK|DASD|HUNTA|ROYD|WAAA|SQTE|SAME|NIMA|LULU|JUFE|CEMD|NGOD|FC2[-\s]?PPV)[-\s]\d{3,7}\b/i;

const VI_UNACCENTED_ADULT_RE =
  /\b(?:phim\s*18\+?|phim\s+sex|phim\s+heo|phim\s+cap\s*3|phim\s+nguoi\s+lon|khieu\s+dam|sac\s+duc|nhuc\s+duc|kich\s+duc|dam\s+dang|dam\s+nu|dam\s+phu|cuong\s+dam|loan\s+luan|thac\s+loan|goi\s+duc|lam\s+tinh|khoai\s+lac\s+xac\s+thit|duc\s+vong\s+the\s+xac|khong\s+che\s+18|full\s+khong\s+che)\b/i;

const SLUG_ADULT_RE =
  /(?:^|-)(?:phim-18|18-plus|phim-sex|phim-cap-3|phim-nguoi-lon|khieu-dam|sac-duc|nhuc-duc|kich-duc|dam-dang|dam-nu|dam-phu|cuong-dam|loan-luan|jav-hd|hentai|uncensored|khong-che)(?:$|\b|-)/i;

const EN_ADULT_WORD_RE =
  /\b(?:porn|porno|pornography|pornographic|pornhub|xvideos|xnxx|vlxx|brazzers|playboy\s*tv|dorcel\s*tv|hustler\s*tv|redlight\s*hd|babes\s*tv|hentai|erotica|erotic\s+(?:film|movie|thriller|massage|tale|desire|affair)|jav|javhd|nsfw|uncensored\s+jav|hardcore\s+sex|softcore\s+sex|sex\s+tape|sex\s+film|sex\s+movie|adult\s+movie|adult\s+film|adult\s+video|av\s+idol|nude\s+models?)\b/i;

const EXPLICIT_QUERY_RE =
  /^(?:18\+|19\+|sex|phim\s*sex|phim\s*18\+?|phim\s*heo|phim\s*cap\s*3|phim\s*nguoi\s*lon|jav|javhd|hentai|porn|porno|xxx|xnxx|xvideos|pornhub|vlxx|khieu\s*dam|sac\s*duc)$/i;

const knownAdultSlugs = new Set<string>();
let lastRemoteSlugSyncMs = 0;
let inflightSlugSync: Promise<void> | null = null;
const SLUG_SYNC_TTL_MS = 15 * 60 * 1000;

export function stripAccents(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

function normalizeSlugKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .split(':')
    .pop()!
    .split('/')
    .pop()!
    .trim();
}

export function markSlugAsAdult(rawSlug: string): void {
  const clean = normalizeSlugKey(rawSlug || '');
  if (clean.length >= 3) {
    knownAdultSlugs.add(clean);
  }
}

export function clearAdultSlugsForTest(): void {
  knownAdultSlugs.clear();
  lastRemoteSlugSyncMs = 0;
}

export function isKnownAdultSlug(rawSlug: string): boolean {
  const clean = normalizeSlugKey(rawSlug || '');
  return clean.length > 0 && knownAdultSlugs.has(clean);
}

export async function ensureRemoteAdultSlugsSynced(
  kkphimApiBase = 'https://phimapi.com',
  nguoncApiBase = 'https://phim.nguonc.com/api'
): Promise<void> {
  const now = Date.now();
  if (knownAdultSlugs.size > 0 && now - lastRemoteSlugSyncMs < SLUG_SYNC_TTL_MS) {
    return;
  }
  if (inflightSlugSync) {
    return inflightSlugSync;
  }

  inflightSlugSync = (async () => {
    try {
      const kk = kkphimApiBase.replace(/\/+$/, '');
      const nc = nguoncApiBase.replace(/\/+$/, '');
      const urls = [
        `${kk}/v1/api/the-loai/phim-18?page=1&limit=64`,
        `${nc}/films/the-loai/phim-18?page=1`,
        `${nc}/films/the-loai/phim-18?page=2`,
      ];
      await Promise.allSettled(
        urls.map(async (u) => {
          const res = await fetch(u, {
            headers: { 'User-Agent': 'Mozilla/5.0' },
            signal: AbortSignal.timeout(2800),
          });
          if (!res.ok) return;
          const json: any = await res.json();
          const items: any[] = Array.isArray(json?.items)
            ? json.items
            : Array.isArray(json?.data?.items)
            ? json.data.items
            : [];
          for (const it of items) {
            if (typeof it?.slug === 'string' && it.slug.trim()) {
              markSlugAsAdult(it.slug);
            }
          }
        })
      );
      lastRemoteSlugSyncMs = Date.now();
    } catch {
      // Non-fatal enrichment
    } finally {
      inflightSlugSync = null;
    }
  })();

  return inflightSlugSync;
}

export function isAdultText(raw?: string | null): boolean {
  if (!raw) return false;
  const text = raw.trim();
  if (!text) return false;
  if (AGE_TAG_RE.test(text)) return true;
  if (JAV_CODE_RE.test(text)) return true;
  if (EN_ADULT_WORD_RE.test(text)) return true;
  const unaccented = stripAccents(text.toLowerCase());
  return VI_UNACCENTED_ADULT_RE.test(unaccented);
}

export function isAdultGenreToken(raw?: string | null): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (EXACT_ADULT_SLUGS.has(lower)) return true;
  const normSlug = stripAccents(lower)
    .replace(/[^a-z0-9+]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (EXACT_ADULT_SLUGS.has(normSlug)) return true;
  if (AGE_TAG_RE.test(lower)) return true;
  const unaccented = stripAccents(lower);
  return (
    VI_UNACCENTED_ADULT_RE.test(unaccented) ||
    /\b(?:erotic|erotica|hentai|porn|porno|adult\s*18|jav|sex)\b/i.test(unaccented)
  );
}

export function isAdultTaxon(taxon?: { name?: string; slug?: string } | null): boolean {
  if (!taxon) return false;
  return isAdultGenreToken(taxon.slug) || isAdultGenreToken(taxon.name);
}

export function isExplicitAdultQuery(query?: string | null): boolean {
  if (!query) return false;
  const unaccented = stripAccents(query.trim().toLowerCase()).replace(/\s+/g, ' ');
  if (!unaccented) return false;
  return EXPLICIT_QUERY_RE.test(unaccented) || isAdultText(unaccented);
}

function inspectCategoryNode(node: any): boolean {
  if (!node) return false;
  if (typeof node === 'string') return isAdultGenreToken(node);
  if (Array.isArray(node)) return node.some(inspectCategoryNode);
  if (typeof node === 'object') {
    if (typeof node.slug === 'string' && isAdultGenreToken(node.slug)) return true;
    if (typeof node.name === 'string' && isAdultGenreToken(node.name)) return true;
    return Object.values(node).some(
      (v) => (Array.isArray(v) || (v && typeof v === 'object')) && inspectCategoryNode(v)
    );
  }
  return false;
}

export function detectAdultFromRawJson(raw: any): boolean {
  if (!raw || typeof raw !== 'object') return false;

  for (const k of ['adult', 'is_adult', 'isAdult', 'is_18', 'nsfw']) {
    if (raw[k] === true) return true;
  }
  if (raw?.behaviorHints?.adult === true) return true;

  for (const rk of ['age_rating', 'content_rating', 'certification', 'rated', 'ageRating']) {
    const rv = typeof raw[rk] === 'string' ? raw[rk].trim().toLowerCase() : '';
    if (rv && (EXPLICIT_CERTIFICATIONS.has(rv) || AGE_TAG_RE.test(rv))) return true;
  }

  if (typeof raw.type === 'string' && isAdultGenreToken(raw.type)) return true;

  for (const ck of ['category', 'categories', 'genres', 'genre', 'tags']) {
    if (raw[ck] && inspectCategoryNode(raw[ck])) return true;
  }

  if (Array.isArray(raw.alternative_names)) {
    if (raw.alternative_names.some((a: any) => typeof a === 'string' && isAdultText(a))) {
      return true;
    }
  }

  if (typeof raw.slug === 'string' && isKnownAdultSlug(raw.slug)) return true;
  return false;
}

export function isAdultNormalizedMovie(item: any): boolean {
  if (!item || typeof item !== 'object') return false;
  const slug = String(item.slug || item.id || '');
  if (item.isAdult === true) {
    markSlugAsAdult(slug);
    return true;
  }
  if (slug && isKnownAdultSlug(slug)) return true;
  const cleanSlug = normalizeSlugKey(slug);
  if (SLUG_ADULT_RE.test(cleanSlug) || JAV_CODE_RE.test(cleanSlug)) {
    markSlugAsAdult(slug);
    return true;
  }
  if (Array.isArray(item.categories) && item.categories.some(isAdultTaxon)) {
    markSlugAsAdult(slug);
    return true;
  }
  if (
    isAdultText(item.name) ||
    isAdultText(item.originName) ||
    isAdultText(item.quality) ||
    isAdultText(item.lang) ||
    isAdultText(item.episodeCurrent) ||
    isAdultText(item.content) ||
    isAdultText(item.description)
  ) {
    markSlugAsAdult(slug);
    return true;
  }
  return false;
}

export function isAdultTvChannel(ch: { name?: string; group?: string }): boolean {
  return isAdultGenreToken(ch.group) || isAdultText(ch.name);
}

export function shouldHideAdult(reqUrl: URL): boolean {
  return reqUrl.searchParams.get('hide_adult') !== '0';
}
