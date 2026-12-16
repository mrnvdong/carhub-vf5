import { MovieItem, MovieWatchHistoryItem } from '../types';

const STORAGE_KEY = 'carhub_family_safe_18';

const AGE_TAG_RE =
  /(?:^|[[\](\s\-_/|•·:])(?:18\+|19\+|r-?18\+?|nc-?17|xxx)(?:$|[[\])\s\-_/|•·.,!?:])/i;

const JAV_CODE_RE =
  /\b(?:SSIS|SSNI|SONE|IPX|IPZZ|IDEA|MIDE|MIDV|MIDA|ABP|ABW|ABF|STARS|START|PRED|JUL|JUQ|JUR|ADN|ATID|RBD|SHKD|FSDSS|DLDSS|CAWD|MEYD|MIAA|MIAB|PPPD|EBOD|WANZ|ROE|VENX|VEC|GVH|HMN|MIMK|DASD|HUNTA|ROYD|WAAA|SQTE|SAME|NIMA|LULU|JUFE|CEMD|NGOD|FC2[-\s]?PPV)[-\s]\d{3,7}\b/i;

const VI_UNACCENTED_ADULT_RE =
  /\b(?:phim\s*18\+?|phim\s+sex|phim\s+heo|phim\s+cap\s*3|phim\s+nguoi\s+lon|khieu\s+dam|sac\s+duc|nhuc\s+duc|kich\s+duc|dam\s+dang|dam\s+nu|dam\s+phu|cuong\s+dam|loan\s+luan|thac\s+loan|goi\s+duc|lam\s+tinh|khoai\s+lac\s+xac\s+thit|duc\s+vong\s+the\s+xac|khong\s+che\s+18|full\s+khong\s+che)\b/i;

const SLUG_ADULT_RE =
  /(?:^|-)(?:phim-18|18-plus|phim-sex|phim-cap-3|phim-nguoi-lon|khieu-dam|sac-duc|nhuc-duc|kich-duc|dam-dang|dam-nu|dam-phu|cuong-dam|loan-luan|jav-hd|hentai|uncensored|khong-che)(?:$|\b|-)/i;

const EN_ADULT_WORD_RE =
  /\b(?:porn|porno|pornography|pornographic|hentai|erotica|erotic\s+(?:film|movie|thriller|massage|tale|desire|affair)|jav|javhd|nsfw|uncensored\s+jav|hardcore\s+sex|softcore\s+sex|sex\s+tape|sex\s+film|sex\s+movie|adult\s+movie|adult\s+film|adult\s+video|av\s+idol|nude\s+models?)\b/i;

function stripAccents(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

export function loadHideAdultContent(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return true; // ON by default for Family / CarPlay safety
    return raw !== '0' && raw !== 'false';
  } catch {
    return true;
  }
}

export function saveHideAdultContent(enabled: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
  } catch {}
}

function isAdultTextClient(raw?: string | null): boolean {
  if (!raw) return false;
  const text = raw.trim();
  if (!text) return false;
  if (AGE_TAG_RE.test(text) || JAV_CODE_RE.test(text) || EN_ADULT_WORD_RE.test(text)) {
    return true;
  }
  return VI_UNACCENTED_ADULT_RE.test(stripAccents(text.toLowerCase()));
}

export function isAdultMovieClient(item?: Partial<MovieItem> | Partial<MovieWatchHistoryItem> | null): boolean {
  if (!item) return false;
  if ((item as any).isAdult === true) return true;
  const slug = String(item.slug || '').toLowerCase();
  if (SLUG_ADULT_RE.test(slug) || JAV_CODE_RE.test(slug)) return true;
  const cats = (item as Partial<MovieItem>).categories;
  if (
    Array.isArray(cats) &&
    cats.some((c) => isAdultTextClient(c?.name) || SLUG_ADULT_RE.test(String(c?.slug || '')))
  ) {
    return true;
  }
  return (
    isAdultTextClient(item.name) ||
    isAdultTextClient(item.originName) ||
    isAdultTextClient(item.quality) ||
    isAdultTextClient(item.lang)
  );
}
