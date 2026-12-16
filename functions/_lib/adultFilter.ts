// Multi-layer Family-Safe 18+ Adult Content Filter for CarHub VF5 (/api/movie & /api/tv).
// Enabled by default (`hide_adult !== '0'`).

import { ADULT_SLUGS_SEED } from './adultSlugsSeed.ts';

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
  'vivamax',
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
  /\b(?:SSIS|SSNI|SNIS|SONE|IPX|IPZZ|IDEA|MIDE|MIDV|MIDA|MIRD|ABP|ABW|ABF|STARS|START|PRED|JUL|JUQ|JUR|ADN|ATID|RBD|SHKD|FSDSS|DLDSS|CAWD|MEYD|MIAA|MIAB|PPPD|EBOD|WANZ|ROE|VENX|VEC|GVH|HMN|MIMK|DASD|DASS|HUNTA|ROYD|WAAA|SQTE|SAME|NIMA|LULU|JUFE|CEMD|NGOD|JNKE|NPJS|MUDR|SDDE|SDMU|SDNM|DVMM|ALDN|ONSG|HEYZO|CARIB|1PON|FC2[-\s]?PPV)[-\s]\d{3,7}\b/i;

const VI_ACCENTED_ADULT_RE =
  /(?:^|[^\p{L}\p{N}])(?:phim\s*18\+?|phim\s*19\+?|phim\s+sex|phim\s+heo|phim\s+cấp\s*3|phim\s+người\s+lớn|khiêu\s+dâm|sắc\s+dục|nhục\s+dục|kích\s+dục|tình\s+dục|dục\s+vọng|dâm\s+đãng|dâm\s+nữ|dâm\s+phụ|dâm\s+loạn|dâm\s+ô|dâm\s+tặc|dâm\s+dục|dâm\s+ác|cưỡng\s+dâm|hiếp\s+dâm|cưỡng\s+hiếp|mại\s+dâm|bán\s+dâm|mua\s+dâm|loạn\s+luân|thác\s+loạn|truy\s+hoan|gợi\s+dục|gợi\s+tình|làm\s+tình|ân\s+ái|tình\s+một\s+đêm|bạn\s+tình|gái\s+gọi|gái\s+bao|gái\s+điếm|lầu\s+xanh|kỹ\s+viện|thanh\s+lâu|khỏa\s+thân|thoát\s+y|phòng\s+thể|chuyện\s+chăn\s+gối|cảnh\s+nóng|hợp\s+đồng\s+bao\s+nuôi|búp\s+bê\s+tình\s+dục|đồ\s+chơi\s+tình\s+dục|không\s+che\s+18|full\s+không\s+che|bản\s+không\s+che)(?=$|[^\p{L}\p{N}])/iu;

const VI_UNACCENTED_ADULT_RE =
  /\b(?:phim\s*18\+?|phim\s*19\+?|phim\s+sex|phim\s+heo|phim\s+cap\s*3|phim\s+nguoi\s+lon|khieu\s+dam|sac\s+duc|nhuc\s+duc|kich\s+duc|duc\s+vong|dam\s+dang|dam\s+nu|dam\s+phu|dam\s+loan|cuong\s+dam|hiep\s+dam|cuong\s+hiep|mai\s+dam|ban\s+dam|mua\s+dam|loan\s+luan|thac\s+loan|truy\s+hoan|goi\s+duc|lam\s+tinh|khoai\s+lac\s+xac\s+thit|duc\s+vong\s+the\s+xac|duc\s+vong\s+xac\s+thit|gai\s+goi|gai\s+bao|gai\s+diem|lau\s+xanh|ky\s+vien|khoa\s+than|vu\s+nu\s+thoat\s+y|phong\s+the|chuyen\s+chan\s+goi|hop\s+dong\s+bao\s+nuoi|bup\s+be\s+tinh\s+duc|do\s+choi\s+tinh\s+duc|kim\s+binh\s+mai|phan\s+kim\s+lien|nhuc\s+bo\s+doan|ngoc\s+nu\s+tam\s+kinh|50\s+sac\s+thai|nam\s+muoi\s+sac\s+thai|365\s+ngay\s+yeu|nang\s+lolita|khong\s+che\s+18|full\s+khong\s+che|ban\s+khong\s+che)\b/i;

const SLUG_ADULT_RE =
  /(?:^|-)(?:phim-18|18-plus|19-plus|phim-sex|phim-heo|phim-cap-3|phim-nguoi-lon|khieu-dam|sac-duc|nhuc-duc|kich-duc|duc-vong|dam-dang|dam-nu|dam-phu|dam-loan|cuong-dam|hiep-dam|mai-dam|loan-luan|thac-loan|truy-hoan|lau-xanh|ky-vien|gai-goi|gai-bao|khoa-than|phong-the|kim-binh-mai|phan-kim-lien|nhuc-bo-doan|ngoc-nu-tam-kinh|50-sac-thai|hop-dong-bao-nuoi|jav-hd|hentai|vivamax|erotic|uncensored|khong-che)(?:$|\b|-)/i;

const EN_ADULT_WORD_RE =
  /\b(?:porn|porno|pornography|pornographic|pornhub|xvideos|xnxx|vlxx|brazzers|playboy\s*tv|dorcel\s*tv|hustler\s*tv|redlight\s*hd|babes\s*tv|vivamax|hentai|erotic|erotica|jav|javhd|nsfw|uncensored\s+jav|sex|orgy|orgies|kamasutra|kama\s+sutra|nymphomaniac|emmanuelle|caligula|fifty\s+shades|365\s+days|365\s+dni|angel\s+guts|entrails\s+of\s+a\s+virgin|a\s+serbian\s+film|sex\s+and\s+zen|brothel|prostitute|prostitution|stripper|striptease|threesome|swingers|bdsm|gravure|pinku|softcore|hardcore\s+sex|av\s+idol|nude\s+models?|a\s+night\s+in\s+nude|adult\s+movie|adult\s+film|adult\s+video|x-rated)\b/i;

const EXPLICIT_QUERY_RE =
  /^(?:18\+|19\+|sex|phim\s*sex|phim\s*18\+?|phim\s*19\+?|phim\s*heo|phim\s*cap\s*3|phim\s*nguoi\s*lon|jav|javhd|hentai|vivamax|erotic|porn|porno|xxx|xnxx|xvideos|pornhub|vlxx|khieu\s*dam|sac\s*duc|loan\s*luan|gai\s*goi|kim\s*binh\s*mai|nhuc\s*bo\s*doan)$/i;

const TRAILING_YEAR_OR_QUALITY_RE =
  /(?:-(?:19|20)\d{2}|-hd|-fhd|-full|-vietsub|-thuyet-minh|-long-tieng)+$/i;

const seededAdultSlugs = new Set<string>(ADULT_SLUGS_SEED);
const learnedAdultSlugs = new Set<string>();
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

export function titleToSlug(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  return stripAccents(trimmed.toLowerCase())
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '');
}

function normalizeSlugKey(raw: string): string {
  const tail = (raw || '')
    .trim()
    .toLowerCase()
    .split(':')
    .pop()!
    .split('/')
    .pop()!
    .trim()
    .replace(/^[-_]+|[-_]+$/g, '');
  if (/^tt\d+$/.test(tail)) return '';
  if (tail.length > 2 && /^\d+$/.test(tail)) return '';
  return tail;
}

export function markSlugAsAdult(rawSlug: string): void {
  const clean = normalizeSlugKey(rawSlug || '');
  if (clean.length >= 2 && !seededAdultSlugs.has(clean)) {
    learnedAdultSlugs.add(clean);
  }
}

export function clearAdultSlugsForTest(): void {
  learnedAdultSlugs.clear();
  lastRemoteSlugSyncMs = 0;
}

export function isKnownAdultSlug(rawSlug: string): boolean {
  const clean = normalizeSlugKey(rawSlug || '');
  if (!clean) return false;
  if (seededAdultSlugs.has(clean) || learnedAdultSlugs.has(clean)) return true;
  const base = clean.replace(TRAILING_YEAR_OR_QUALITY_RE, '');
  if (base !== clean && (base.match(/-/g) || []).length >= 2) {
    if (seededAdultSlugs.has(base) || learnedAdultSlugs.has(base)) return true;
  }
  return false;
}

export function isKnownAdultTitle(rawTitle?: string | null): boolean {
  if (!rawTitle) return false;
  const slug = titleToSlug(rawTitle);
  if (slug.length < 10 || (slug.match(/-/g) || []).length < 2) return false;
  return isKnownAdultSlug(slug);
}

export async function ensureRemoteAdultSlugsSynced(
  kkphimApiBase = 'https://phimapi.com',
  nguoncApiBase = 'https://phim.nguonc.com/api'
): Promise<void> {
  const now = Date.now();
  if (lastRemoteSlugSyncMs > 0 && now - lastRemoteSlugSyncMs < SLUG_SYNC_TTL_MS) {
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
        `${kk}/v1/api/the-loai/phim-18?page=2&limit=64`,
        `${nc}/films/the-loai/phim-18?page=1`,
        `${nc}/films/the-loai/phim-18?page=2`,
        `${nc}/films/the-loai/phim-18?page=3`,
        `${nc}/films/the-loai/phim-18?page=4`,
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
            const orig = it?.origin_name || it?.original_name || '';
            const origSlug = titleToSlug(String(orig));
            if (origSlug.length >= 12 && (origSlug.match(/-/g) || []).length >= 2) {
              markSlugAsAdult(origSlug);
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
  if (VI_ACCENTED_ADULT_RE.test(text)) return true;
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
  if (VI_ACCENTED_ADULT_RE.test(trimmed)) return true;
  const unaccented = stripAccents(lower);
  return (
    VI_UNACCENTED_ADULT_RE.test(unaccented) ||
    /\b(?:erotic|erotica|hentai|vivamax|porn|porno|adult\s*18|jav|sex)\b/i.test(unaccented)
  );
}

export function isAdultTaxon(taxon?: { name?: string; slug?: string } | null): boolean {
  if (!taxon) return false;
  return isAdultGenreToken(taxon.slug) || isAdultGenreToken(taxon.name);
}

export function isExplicitAdultQuery(query?: string | null): boolean {
  if (!query) return false;
  const trimmed = query.trim();
  if (!trimmed) return false;
  if (VI_ACCENTED_ADULT_RE.test(trimmed)) return true;
  const unaccented = stripAccents(trimmed.toLowerCase()).replace(/\s+/g, ' ');
  return EXPLICIT_QUERY_RE.test(unaccented) || isAdultText(trimmed);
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
    if (
      raw.alternative_names.some(
        (a: any) => typeof a === 'string' && (isAdultText(a) || isKnownAdultTitle(a))
      )
    ) {
      return true;
    }
  }

  if (typeof raw.slug === 'string' && isKnownAdultSlug(raw.slug)) return true;
  const title = raw.name || raw.title || '';
  if (typeof title === 'string' && isKnownAdultTitle(title)) return true;
  const orig = raw.origin_name || raw.original_name || '';
  if (typeof orig === 'string' && isKnownAdultTitle(orig)) return true;
  return false;
}

export function isAdultNormalizedMovie(item: any): boolean {
  if (!item || typeof item !== 'object') return false;
  const slug = String(item.slug || item.id || '');
  if (item.isAdult === true) {
    markSlugAsAdult(slug);
    return true;
  }
  if (
    (slug && isKnownAdultSlug(slug)) ||
    isKnownAdultTitle(item.name) ||
    isKnownAdultTitle(item.originName)
  ) {
    return true;
  }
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
