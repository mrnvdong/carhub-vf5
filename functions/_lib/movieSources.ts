// Shared multi-source movie engine helpers for /api/movie:
// - CoBePhim (dynamic KV mirror + public /api/v1 — Song Ngữ, Đa Server KK/VS)
// - NguonC   (dynamic KV mirror — 33.800+ phim mới + Tự động ghép luồng Direct HLS Sạch QC từ KK/VS)

import type { MovieSpeedTelemetryDoc, SourceRegistryDoc } from './sourceScanner.ts';
import { detectAdultFromRawJson, stripAccents } from './adultFilter.ts';

export type ExtraMovieSource = 'cobephim' | 'nguonc' | 'k20';

const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export const COBEPHIM_SITE_BASE = 'https://cobephim.rest';
export const COBEPHIM_API_BASE = 'https://egluy2hhb21vaw5ndw9pbmhl.darkbytes.xyz/api/v1';
export const NGUONC_API_BASE = 'https://phim.nguonc.com/api';
const KKPHIM_API_BASE = 'https://phimapi.com';
const VSMOV_API_BASE = 'https://vsmov.com/api';

export interface MovieSourceUrls {
  kkphimApiBase?: string;
  vsmovApiBase?: string;
  vsmovWebBase?: string;
  cobephimSiteBase?: string;
  cobephimApiBase?: string;
  nguoncApiBase?: string;
}

export function resolveMovieSourceUrls(reg?: SourceRegistryDoc): Required<MovieSourceUrls> {
  const s = reg?.sources;
  const trim = (v: string | undefined, fb: string) => (v && v.trim() ? v.trim().replace(/\/+$/, '') : fb);
  return {
    kkphimApiBase: trim(s?.kkphim?.apiUrl || s?.kkphim?.url, KKPHIM_API_BASE),
    vsmovApiBase: trim(s?.vsmov?.apiUrl || s?.vsmov?.url, VSMOV_API_BASE),
    vsmovWebBase: trim(s?.vsmov?.webUrl, 'https://vsmov.com'),
    cobephimSiteBase: trim(s?.cobephim?.webUrl || s?.cobephim?.url, COBEPHIM_SITE_BASE),
    cobephimApiBase: trim(s?.cobephim?.apiUrl, COBEPHIM_API_BASE),
    nguoncApiBase: trim(s?.nguonc?.apiUrl || s?.nguonc?.url, NGUONC_API_BASE),
  };
}

function decodeEntities(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&ndash;/gi, '–')
    .replace(/&mdash;/gi, '—')
    .replace(/&hellip;/gi, '...')
    .replace(/&#(\d+);/g, (_, n) => {
      const code = parseInt(n, 10);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeEpisodeLabel(rawName: unknown): string {
  const cleaned = decodeEntities(rawName);
  if (!cleaned) return 'Full';
  if (/^\d+[a-z]?$/i.test(cleaned)) {
    return `Tập ${cleaned}`;
  }
  return cleaned;
}

function isSafeSlug(s: string): boolean {
  return /^[a-z0-9-]+$/i.test(s) && s.length <= 160;
}

async function fetchJson(
  url: string,
  timeoutMs = 10000,
  extraHeaders?: Record<string, string>
): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': UA,
        Accept: 'application/json',
        ...extraHeaders,
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchText(
  url: string,
  timeoutMs = 10000,
  extraHeaders?: Record<string, string>
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': UA,
        Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
        ...extraHeaders,
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

function naturalEpNumber(name: string): number {
  const m = name.match(/(\d+(?:\.\d+)?)/);
  return m ? parseFloat(m[1]) : Number.MAX_SAFE_INTEGER;
}

function slugifyVn(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// =========================================================================
// 1. COBEPHIM (https://cobephim.rest + public /api/v1 — Song Ngữ & Đa Server)
// =========================================================================
function cobephimHeaders(siteBase: string): Record<string, string> {
  const clean = siteBase.replace(/\/+$/, '');
  return {
    Origin: clean,
    Referer: `${clean}/`,
  };
}

function decodeNextRscPayload(html: string): string {
  const parts: string[] = [];
  const re = /self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    try {
      parts.push(JSON.parse(`"${m[1]}"`));
    } catch {
      parts.push(m[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\'));
    }
  }
  return parts.join('\n');
}

function extractBalancedJson(text: string, openBraceIdx: number): string | null {
  if (openBraceIdx < 0 || text[openBraceIdx] !== '{') return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = openBraceIdx; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (esc) {
        esc = false;
      } else if (ch === '\\') {
        esc = true;
      } else if (ch === '"') {
        inStr = false;
      }
      continue;
    }
    if (ch === '"') {
      inStr = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return text.slice(openBraceIdx, i + 1);
      }
    }
  }
  return null;
}

function normalizeCobephimItem(raw: any) {
  // CoBePhim: thumbnail = 500x750 dọc (2:3 poster), poster = 1908x1073 ngang (16:9 backdrop)
  const posterUrl = String(raw?.thumbnail || raw?.poster || '').trim();
  const thumbUrl = String(raw?.poster || raw?.thumbnail || '').trim();
  const imdbScore = parseFloat(String(raw?.imdb_rating || '0'));
  const starScore = parseFloat(String(raw?.rating_star || '0'));
  const rating =
    Number.isFinite(imdbScore) && imdbScore > 0
      ? Math.round(imdbScore * 10) / 10
      : Number.isFinite(starScore) && starScore > 0
      ? Math.round(starScore * 10) / 10
      : 0;

  return {
    id: String(raw?.id || raw?.slug || ''),
    source: 'cobephim',
    name: decodeEntities(raw?.name),
    originName: decodeEntities(raw?.origin_name),
    slug: String(raw?.slug || '').trim(),
    type: String(raw?.type || ''),
    posterUrl,
    thumbUrl,
    year: Number(raw?.publish_year || raw?.year) || 0,
    quality: decodeEntities(raw?.quality) || 'HD',
    lang: decodeEntities(raw?.language) || (raw?.is_bilingual ? 'Song Ngữ' : 'Vietsub'),
    time: decodeEntities(raw?.episode_time),
    episodeCurrent: decodeEntities(raw?.episode_current),
    episodeTotal: raw?.episode_total ? String(raw.episode_total) : '',
    chieurap: false,
    subDocQuyen: Boolean(raw?.is_bilingual),
    rating,
    categories: Array.isArray(raw?.categories)
      ? raw.categories
          .map((c: any) => ({ name: decodeEntities(c?.name), slug: String(c?.slug || '') }))
          .filter((c: any) => c.name && c.slug)
      : [],
    countries: Array.isArray(raw?.countries)
      ? raw.countries
          .map((c: any) => ({ name: decodeEntities(c?.name), slug: String(c?.slug || '') }))
          .filter((c: any) => c.name && c.slug)
      : [],
    isAdult: detectAdultFromRawJson(raw),
  };
}

export async function handleCobephimMeta(urls?: MovieSourceUrls) {
  const resolved = resolveMovieSourceUrls();
  const siteBase = (urls?.cobephimSiteBase || resolved.cobephimSiteBase).replace(/\/+$/, '');
  const apiBase = (urls?.cobephimApiBase || resolved.cobephimApiBase).replace(/\/+$/, '');
  const menus = await fetchJson(`${apiBase}/menus`, 10000, cobephimHeaders(siteBase));
  const genres: Array<{ name: string; slug: string }> = [];
  const countries: Array<{ name: string; slug: string }> = [];

  if (Array.isArray(menus)) {
    for (const m of menus) {
      const lbl = String(m?.label || '').toLowerCase();
      const kids = Array.isArray(m?.children) ? m.children : [];
      if (lbl.includes('thể loại')) {
        for (const k of kids) {
          const slug = String(k?.data || '').replace(/^\/the-loai\//, '').trim();
          const name = decodeEntities(k?.label);
          if (name && slug) genres.push({ name, slug });
        }
      } else if (lbl.includes('quốc gia')) {
        for (const k of kids) {
          const slug = String(k?.data || '').replace(/^\/quoc-gia\//, '').trim();
          const name = decodeEntities(k?.label);
          if (name && slug) countries.push({ name, slug });
        }
      }
    }
  }
  return { source: 'cobephim', genres, countries };
}

async function fetchCobephimSsrGrid(pageUrl: string, page: number, siteBase: string) {
  const html = await fetchText(pageUrl, 12000, cobephimHeaders(siteBase));
  const rsc = decodeNextRscPayload(html);
  const items: any[] = [];
  const seen = new Set<string>();

  const marker = '{"item":{"id":';
  let pos = 0;
  while (true) {
    const idx = rsc.indexOf(marker, pos);
    if (idx < 0) break;
    const objStart = idx + '{"item":'.length;
    const jsonStr = extractBalancedJson(rsc, objStart);
    if (jsonStr) {
      try {
        const parsed = JSON.parse(jsonStr);
        const norm = normalizeCobephimItem(parsed);
        if (norm.slug && !seen.has(norm.slug)) {
          seen.add(norm.slug);
          items.push(norm);
        }
      } catch {}
      pos = objStart + jsonStr.length;
    } else {
      pos = idx + marker.length;
    }
  }

  const tpMatch = rsc.match(/"totalPages":(\d+)/);
  const totalPages = tpMatch
    ? Math.max(1, parseInt(tpMatch[1], 10))
    : items.length >= 20
    ? page + 1
    : page;
  return {
    source: 'cobephim',
    title: 'Kho Phim CoBePhim',
    page,
    totalPages,
    totalItems: totalPages * Math.max(items.length, 24),
    items,
  };
}

export async function handleCobephimList(
  opts: {
    type: string;
    category: string;
    country: string;
    page: number;
  },
  urls?: MovieSourceUrls
) {
  const { type, category, country, page } = opts;
  const resolved = resolveMovieSourceUrls();
  const siteBase = (urls?.cobephimSiteBase || resolved.cobephimSiteBase).replace(/\/+$/, '');
  const apiBase = (urls?.cobephimApiBase || resolved.cobephimApiBase).replace(/\/+$/, '');
  const headers = cobephimHeaders(siteBase);

  if (category && isSafeSlug(category)) {
    return await fetchCobephimSsrGrid(
      `${siteBase}/the-loai/${category}?page=${page}`,
      page,
      siteBase
    );
  }
  if (country && isSafeSlug(country)) {
    return await fetchCobephimSsrGrid(
      `${siteBase}/quoc-gia/${country}?page=${page}`,
      page,
      siteBase
    );
  }
  if (type === 'phim-le') {
    return await fetchCobephimSsrGrid(`${siteBase}/phim-le?page=${page}`, page, siteBase);
  }
  if (type === 'phim-bo') {
    return await fetchCobephimSsrGrid(`${siteBase}/phim-bo?page=${page}`, page, siteBase);
  }

  // Các tab tuyển chọn (Hot & Song Ngữ / Song Ngữ / Trung Quốc mới / Âu Mỹ mới / Điện ảnh mới) dùng public JSON API siêu nhanh!
  const [hotRes, listsRes] = await Promise.allSettled([
    page === 1
      ? fetchJson(`${apiBase}/movies/hot`, 10000, headers)
      : Promise.resolve({ result: [] }),
    fetchJson(`${apiBase}/lists/homepageLists?page=1`, 10000, headers),
  ]);

  const hotMovies =
    hotRes.status === 'fulfilled' && Array.isArray(hotRes.value?.result)
      ? hotRes.value.result
      : [];
  const collections =
    listsRes.status === 'fulfilled' && Array.isArray(listsRes.value?.result?.collections)
      ? listsRes.value.result.collections
      : [];

  const findCol = (slugPart: string) =>
    collections.find((c: any) => String(c?.slug || '').includes(slugPart))?.movies || [];

  let chosen: any[] = [];
  if (type === 'song-ngu') {
    chosen = findCol('song-ngu');
  } else if (type === 'trung-quoc') {
    chosen = findCol('trung-quoc');
  } else if (type === 'au-my') {
    chosen = findCol('us-uk');
  } else if (type === 'dien-anh') {
    chosen = findCol('dien-anh');
  } else {
    chosen = [...hotMovies, ...collections.flatMap((c: any) => c?.movies || [])];
  }

  const seen = new Set<string>();
  const deduped: any[] = [];
  for (const m of chosen) {
    const norm = normalizeCobephimItem(m);
    if (norm.slug && !seen.has(norm.slug)) {
      seen.add(norm.slug);
      deduped.push(norm);
    }
  }

  const perPage = 24;
  const totalPages = Math.max(1, Math.ceil(deduped.length / perPage));
  const start = (page - 1) * perPage;
  return {
    source: 'cobephim',
    title: 'Kho Phim CoBePhim',
    page,
    totalPages,
    totalItems: deduped.length,
    items: deduped.slice(start, start + perPage),
  };
}

export async function handleCobephimSearch(keyword: string, urls?: MovieSourceUrls) {
  const resolved = resolveMovieSourceUrls();
  const siteBase = (urls?.cobephimSiteBase || resolved.cobephimSiteBase).replace(/\/+$/, '');
  const apiBase = (urls?.cobephimApiBase || resolved.cobephimApiBase).replace(/\/+$/, '');
  const res = await fetchJson(
    `${apiBase}/movies/search?keyword=${encodeURIComponent(keyword)}`,
    10000,
    cobephimHeaders(siteBase)
  );
  const raw = Array.isArray(res?.result) ? res.result : [];
  const items = raw.map(normalizeCobephimItem).filter((x: any) => x.slug);
  return {
    source: 'cobephim',
    title: `Tìm kiếm CoBePhim: "${keyword}"`,
    keyword,
    page: 1,
    totalPages: 1,
    totalItems: items.length,
    items,
  };
}

function classifyCobephimLink(
  rawType: string,
  rawLink: string
): {
  linkM3u8: string;
  linkEmbed: string;
  isEncrypted4k: boolean;
} {
  const link = (rawLink || '').trim();
  const type = (rawType || '').toLowerCase();
  if (!link) return { linkM3u8: '', linkEmbed: '', isEncrypted4k: false };

  // Các luồng /phim4k/.../aes-... trên CoBePhim dùng khóa mã hóa riêng %%CHOPHIM_KEY%%
  if (link.includes('/phim4k/') && link.includes('/aes-')) {
    return { linkM3u8: '', linkEmbed: '', isEncrypted4k: true };
  }
  if (type === 'm3u8' || /\.m3u8(\?|$)/i.test(link)) {
    return { linkM3u8: link, linkEmbed: '', isEncrypted4k: false };
  }
  return { linkM3u8: '', linkEmbed: link, isEncrypted4k: false };
}

function cobephimServerPriority(name: string): number {
  const low = name.toLowerCase();
  if (low.includes('4k')) return 50; // 4K thường dùng %%CHOPHIM_KEY%% nên xếp sau các server mở
  if (low.includes('(nc)')) return 40; // Server NC (NguonC embed) xếp sau KK / VS Direct HLS
  if (low.includes('(kk)')) return 1;
  if (low.includes('song ngữ')) return 2;
  if (low.includes('(vs)')) return 3;
  if (low.includes('thuyết minh')) return 4;
  return 10;
}

export async function handleCobephimDetail(slug: string, urls?: MovieSourceUrls) {
  const resolved = resolveMovieSourceUrls();
  const siteBase = (urls?.cobephimSiteBase || resolved.cobephimSiteBase).replace(/\/+$/, '');
  const apiBase = (urls?.cobephimApiBase || resolved.cobephimApiBase).replace(/\/+$/, '');
  const headers = cobephimHeaders(siteBase);
  const html = await fetchText(
    `${siteBase}/phim/${slug}/tap-latest`,
    12000,
    headers
  );
  const rsc = decodeNextRscPayload(html);

  // 1) Tách object "movie":{...} đầy đủ từ RSC
  const movieMarker = '{"movie":{"id":';
  const mIdx = rsc.indexOf(movieMarker);
  let movieObj: any = null;
  if (mIdx >= 0) {
    const jsonStr = extractBalancedJson(rsc, mIdx + '{"movie":'.length);
    if (jsonStr) {
      try {
        movieObj = JSON.parse(jsonStr);
      } catch {}
    }
  }
  if (!movieObj) {
    throw new Error('Không tìm thấy thông tin phim trên CoBePhim');
  }

  // 2) Tách tập đang phát sẵn trên trang (đỡ tốn thêm 1 request cho tập đầu!)
  let loadedEp: any = null;
  const epIdx = rsc.indexOf('{"episode":{"id":');
  if (epIdx >= 0) {
    const jsonStr = extractBalancedJson(rsc, epIdx + '{"episode":'.length);
    if (jsonStr) {
      try {
        loadedEp = JSON.parse(jsonStr);
      } catch {}
    }
  }

  // 3) Tải danh sách đầy đủ tất cả tập & server từ public /episodes/by-idMovie/{id}
  let allEps: any[] = [];
  if (movieObj.id) {
    try {
      const epsRes = await fetchJson(
        `${apiBase}/episodes/by-idMovie/${movieObj.id}`,
        10000,
        headers
      );
      if (Array.isArray(epsRes)) allEps = epsRes;
    } catch {}
  }

  const baseItem = normalizeCobephimItem(movieObj);
  const byServer = new Map<string, any[]>();
  for (const ep of allEps) {
    const srvName = decodeEntities(ep?.server) || 'Server 1';
    const list = byServer.get(srvName) || [];
    list.push(ep);
    byServer.set(srvName, list);
  }

  const allServerNames = Array.from(byServer.keys());
  const cleanNonNcServers = allServerNames.filter((n) => {
    const low = n.toLowerCase();
    return !low.includes('(nc)') && !low.includes('4k');
  });
  // Ẩn server (NC) khi bộ phim đã có ít nhất 1 server sạch Direct HLS (KK / VS / Song Ngữ)
  const filteredServerNames =
    cleanNonNcServers.length > 0
      ? allServerNames.filter((n) => !n.toLowerCase().includes('(nc)'))
      : allServerNames;

  const sortedServerNames = filteredServerNames.sort(
    (a, b) => cobephimServerPriority(a) - cobephimServerPriority(b)
  );

  const servers = sortedServerNames.map((srvName) => {
    const rawList = (byServer.get(srvName) || []).sort(
      (a, b) => naturalEpNumber(String(a?.name || '')) - naturalEpNumber(String(b?.name || ''))
    );
    return {
      serverName: srvName,
      episodes: rawList.map((ep: any) => {
        const epId = String(ep?.id || '');
        const label = normalizeEpisodeLabel(ep?.name);
        if (loadedEp && String(loadedEp.id) === epId && loadedEp.link) {
          const classified = classifyCobephimLink(loadedEp.type, loadedEp.link);
          if (classified.linkM3u8 || classified.linkEmbed) {
            return {
              name: label,
              slug: `${ep.slug || 'ep'}-${epId}`,
              filename: `${baseItem.name} • ${label} (${srvName})`,
              linkM3u8: classified.linkM3u8,
              linkEmbed: classified.linkEmbed,
            };
          }
        }
        return {
          name: label,
          slug: `${ep.slug || 'ep'}-${epId}`,
          filename: `${baseItem.name} • ${label} (${srvName})`,
          linkM3u8: '',
          linkEmbed: `cobephim-ep://${slug}/${epId}`,
        };
      }),
    };
  });

  // Nếu API episodes rỗng nhưng trang SSR vẫn có tập hiện tại -> tạo server trực tiếp
  if (servers.length === 0 && loadedEp?.link) {
    const classified = classifyCobephimLink(loadedEp.type, loadedEp.link);
    if (classified.linkM3u8 || classified.linkEmbed) {
      servers.push({
        serverName: decodeEntities(loadedEp.server) || 'CoBePhim',
        episodes: [
          {
            name: normalizeEpisodeLabel(loadedEp.name),
            slug: String(loadedEp.slug || 'full'),
            filename: `${baseItem.name} • ${normalizeEpisodeLabel(loadedEp.name)}`,
            linkM3u8: classified.linkM3u8,
            linkEmbed: classified.linkEmbed,
          },
        ],
      });
    }
  }

  return {
    ...baseItem,
    content: decodeEntities(movieObj.description),
    status: decodeEntities(movieObj.status),
    trailerUrl: typeof movieObj.trailer_url === 'string' ? movieObj.trailer_url.trim() : '',
    notify: decodeEntities(movieObj.notify),
    showtimes: decodeEntities(movieObj.showtime),
    view: Number(movieObj.view_total) || 0,
    actors: Array.isArray(movieObj.actors)
      ? movieObj.actors.map((a: any) => decodeEntities(a?.name)).filter(Boolean)
      : [],
    directors: Array.isArray(movieObj.directors)
      ? movieObj.directors
          .map((d: any) => decodeEntities(d?.name))
          .filter((d: string) => d && d !== 'Đang cập nhật')
      : [],
    servers,
  };
}

export async function handleResolveCobephim(slug: string, epId: string, urls?: MovieSourceUrls) {
  if (!isSafeSlug(slug) || !/^\d{1,12}$/.test(epId)) {
    throw new Error('Tham số tập phim CoBePhim không hợp lệ');
  }
  const resolved = resolveMovieSourceUrls();
  const siteBase = (urls?.cobephimSiteBase || resolved.cobephimSiteBase).replace(/\/+$/, '');
  const html = await fetchText(
    `${siteBase}/phim/${slug}/tap-${epId}`,
    12000,
    cobephimHeaders(siteBase)
  );
  const rsc = decodeNextRscPayload(html);
  const epIdx = rsc.indexOf('{"episode":{"id":');
  if (epIdx < 0) {
    throw new Error('Không tìm thấy luồng phát cho tập phim này');
  }
  const jsonStr = extractBalancedJson(rsc, epIdx + '{"episode":'.length);
  if (!jsonStr) {
    throw new Error('Không phân tích được dữ liệu tập phim');
  }
  const ep = JSON.parse(jsonStr);
  const classified = classifyCobephimLink(ep?.type, ep?.link);
  return {
    ...classified,
    server: decodeEntities(ep?.server),
  };
}

// =========================================================================
// 2. NGUONC (https://phim.nguonc.com/api — 33.800+ Phim + Tự ghép luồng Direct HLS Sạch QC từ KK/VS)
// =========================================================================
const NGUONC_GENRES: Array<{ name: string; slug: string }> = [
  { name: 'Hành Động', slug: 'hanh-dong' },
  { name: 'Tình Cảm', slug: 'tinh-cam' },
  { name: 'Hài Hước', slug: 'hai-huoc' },
  { name: 'Cổ Trang', slug: 'co-trang' },
  { name: 'Tâm Lý', slug: 'tam-ly' },
  { name: 'Hình Sự', slug: 'hinh-su' },
  { name: 'Chiến Tranh', slug: 'chien-tranh' },
  { name: 'Võ Thuật', slug: 'vo-thuat' },
  { name: 'Viễn Tưởng', slug: 'vien-tuong' },
  { name: 'Phiêu Lưu', slug: 'phieu-luu' },
  { name: 'Khoa Học', slug: 'khoa-hoc' },
  { name: 'Kinh Dị', slug: 'kinh-di' },
  { name: 'Chính Kịch', slug: 'chinh-kich' },
  { name: 'Bí Ẩn', slug: 'bi-an' },
  { name: 'Gia Đình', slug: 'gia-dinh' },
  { name: 'Học Đường', slug: 'hoc-duong' },
];

const NGUONC_COUNTRIES: Array<{ name: string; slug: string }> = [
  { name: 'Hàn Quốc', slug: 'han-quoc' },
  { name: 'Trung Quốc', slug: 'trung-quoc' },
  { name: 'Âu Mỹ', slug: 'au-my' },
  { name: 'Nhật Bản', slug: 'nhat-ban' },
  { name: 'Thái Lan', slug: 'thai-lan' },
  { name: 'Việt Nam', slug: 'viet-nam' },
  { name: 'Hồng Kông', slug: 'hong-kong' },
  { name: 'Đài Loan', slug: 'dai-loan' },
  { name: 'Ấn Độ', slug: 'an-do' },
];

export function handleNguoncMeta() {
  return {
    source: 'nguonc',
    genres: NGUONC_GENRES,
    countries: NGUONC_COUNTRIES,
  };
}

function extractNguoncCategories(catObj: any): {
  year: number;
  categories: Array<{ name: string; slug: string }>;
  countries: Array<{ name: string; slug: string }>;
} {
  let year = 0;
  const categories: Array<{ name: string; slug: string }> = [];
  const countries: Array<{ name: string; slug: string }> = [];

  if (catObj && typeof catObj === 'object') {
    for (const val of Object.values(catObj) as any[]) {
      const groupName = String(val?.group?.name || '').toLowerCase();
      const list = Array.isArray(val?.list) ? val.list : [];
      if (groupName.includes('năm')) {
        const y = parseInt(String(list[0]?.name || ''), 10);
        if (Number.isFinite(y) && y >= 1950 && y <= 2035) year = y;
      } else if (groupName.includes('thể loại')) {
        for (const it of list) {
          const name = decodeEntities(it?.name);
          const slug = slugifyVn(name);
          if (name && slug) categories.push({ name, slug });
        }
      } else if (groupName.includes('quốc gia')) {
        for (const it of list) {
          const name = decodeEntities(it?.name);
          const slug = slugifyVn(name);
          if (name && slug) countries.push({ name, slug });
        }
      }
    }
  }
  return { year, categories, countries };
}

function normalizeNguoncItem(raw: any) {
  const posterUrl = String(raw?.thumb_url_webp || raw?.thumb_url || raw?.poster_url || '').trim();
  const thumbUrl = String(raw?.poster_url_webp || raw?.poster_url || raw?.thumb_url || '').trim();
  const parsedCats = extractNguoncCategories(raw?.category);
  const directYear = parseInt(String(raw?.year || ''), 10);
  const year =
    Number.isFinite(directYear) && directYear >= 1950 ? directYear : parsedCats.year || 0;
  const tmdbVote = Number(raw?.tmdb?.vote_average || raw?.imdb?.vote_average) || 0;

  return {
    id: String(raw?.id || raw?.slug || ''),
    source: 'nguonc',
    name: decodeEntities(raw?.name),
    originName: decodeEntities(raw?.original_name),
    slug: String(raw?.slug || '').trim(),
    type: Number(raw?.total_episodes) > 1 ? 'series' : 'single',
    posterUrl,
    thumbUrl,
    year,
    quality: decodeEntities(raw?.quality) || 'HD',
    lang: decodeEntities(raw?.language) || 'Vietsub',
    time: decodeEntities(raw?.time),
    episodeCurrent: decodeEntities(raw?.current_episode),
    episodeTotal: raw?.total_episodes ? String(raw.total_episodes) : '',
    chieurap: false,
    subDocQuyen: false,
    rating: tmdbVote > 0 ? Math.round(tmdbVote * 10) / 10 : 0,
    categories: parsedCats.categories,
    countries: parsedCats.countries,
    isAdult: detectAdultFromRawJson(raw),
  };
}

const VALID_NGUONC_LIST_TYPES = new Set(['phim-le', 'phim-bo', 'hoat-hinh', 'tv-shows']);

export async function handleNguoncList(
  opts: {
    type: string;
    category?: string;
    country?: string;
    year?: string;
    page: number;
  },
  urls?: MovieSourceUrls
) {
  const { type, category = '', country = '', year = '', page } = opts;
  const nguoncBase = (urls?.nguoncApiBase || NGUONC_API_BASE).replace(/\/+$/, '');
  let basePath = `${nguoncBase}/films/phim-moi-cap-nhat`;

  if (category && isSafeSlug(category)) {
    basePath = `${nguoncBase}/films/the-loai/${category}`;
  } else if (country && isSafeSlug(country)) {
    basePath = `${nguoncBase}/films/quoc-gia/${country}`;
  } else if (year && /^\d{4}$/.test(year)) {
    basePath = `${nguoncBase}/films/nam-phat-hanh/${year}`;
  } else if (VALID_NGUONC_LIST_TYPES.has(type)) {
    basePath = `${nguoncBase}/films/danh-sach/${type}`;
  }

  // NguonC trả 10 phim/trang -> tải gộp 2 trang song song để đủ 20 phim/trang cho lưới CarHub
  const p1 = (page - 1) * 2 + 1;
  const p2 = p1 + 1;
  const [r1, r2] = await Promise.allSettled([
    fetchJson(`${basePath}?page=${p1}`, 9000),
    fetchJson(`${basePath}?page=${p2}`, 9000),
  ]);

  if (r1.status !== 'fulfilled') {
    throw new Error('Không tải được danh sách phim từ NguonC');
  }

  const raw1 = Array.isArray(r1.value?.items) ? r1.value.items : [];
  const raw2 = r2.status === 'fulfilled' && Array.isArray(r2.value?.items) ? r2.value.items : [];
  const seen = new Set<string>();
  const items: any[] = [];
  for (const it of [...raw1, ...raw2]) {
    const norm = normalizeNguoncItem(it);
    if (norm.slug && !seen.has(norm.slug)) {
      seen.add(norm.slug);
      items.push(norm);
    }
  }

  const pag = r1.value?.paginate || {};
  const upstreamTotalPages = Number(pag.total_page) || 1;
  const totalPages = Math.max(1, Math.ceil(upstreamTotalPages / 2));
  const totalItems = Number(pag.total_items) || items.length;

  return {
    source: 'nguonc',
    title: 'Kho Phim NguonC (33.800+ Phim)',
    page,
    totalPages,
    totalItems,
    items,
  };
}

export async function handleNguoncSearch(keyword: string, urls?: MovieSourceUrls) {
  const nguoncBase = (urls?.nguoncApiBase || NGUONC_API_BASE).replace(/\/+$/, '');
  const res = await fetchJson(
    `${nguoncBase}/films/search?keyword=${encodeURIComponent(keyword)}`,
    9000
  );
  const raw = Array.isArray(res?.items) ? res.items : [];
  const items = raw.map(normalizeNguoncItem).filter((x: any) => x.slug);
  return {
    source: 'nguonc',
    title: `Tìm kiếm NguonC: "${keyword}"`,
    keyword,
    page: 1,
    totalPages: 1,
    totalItems: items.length,
    items,
  };
}

function decodeLegacyK20Slug(
  slug: string
): { targetSource: 'kkphim' | 'vsmov'; cleanSlug: string } | null {
  const m = slug.match(/^(?:movie|series)--(kkphim|vsmov)--([a-z0-9-]+)$/i);
  if (!m) return null;
  return {
    targetSource: m[1].toLowerCase() as 'kkphim' | 'vsmov',
    cleanSlug: m[2].toLowerCase(),
  };
}

function normalizeTitleForCrossMatch(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return stripAccents(decodeEntities(raw))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

export async function crossSearchPartnerDirectServers(opts: {
  slug?: string;
  name: string;
  originName?: string;
  year?: number;
  excludeSource?: 'kkphim' | 'vsmov';
  urls?: MovieSourceUrls;
}): Promise<Array<{ serverName: string; episodes: any[] }>> {
  const resolved = resolveMovieSourceUrls();
  const kkBase = (opts.urls?.kkphimApiBase || resolved.kkphimApiBase).replace(/\/+$/, '');
  const vsBase = (opts.urls?.vsmovApiBase || resolved.vsmovApiBase).replace(/\/+$/, '');
  const normName = normalizeTitleForCrossMatch(opts.name);
  const normOrig = normalizeTitleForCrossMatch(opts.originName || '');
  const targetYear = Number(opts.year) || 0;

  const isSameMovie = (cand: any): boolean => {
    if (!cand) return false;
    const cy = parseInt(String(cand.year || '0').slice(0, 4), 10) || 0;
    if (targetYear > 0 && cy > 0 && Math.abs(targetYear - cy) > 1) return false;
    if (targetYear >= 2024 && cy === 0) return false;
    const cName = normalizeTitleForCrossMatch(cand.name);
    const cOrig = normalizeTitleForCrossMatch(cand.origin_name);
    if (normOrig.length >= 3 && (cOrig === normOrig || cName === normOrig)) return true;
    if (normName.length >= 3 && (cName === normName || cOrig === normName)) return true;
    return false;
  };

  const tasks: Array<Promise<Array<{ serverName: string; episodes: any[] }>>> = [];

  if (opts.excludeSource !== 'kkphim') {
    tasks.push(
      (async () => {
        if (opts.slug && isSafeSlug(opts.slug)) {
          try {
            const direct = await fetchJson(`${kkBase}/phim/${opts.slug}`, 1700);
            if (direct?.movie && isSameMovie(direct.movie)) {
              const s = extractDirectHlsServersFromPartner(direct, '⚡ KKPhim •');
              if (s.length > 0) return s;
            }
          } catch {}
        }
        const kw = (opts.originName || opts.name || '').trim();
        if (kw.length < 2) return [];
        const sJson = await fetchJson(
          `${kkBase}/v1/api/tim-kiem?keyword=${encodeURIComponent(kw)}&limit=5`,
          1900
        );
        const items: any[] = sJson?.data?.items || [];
        const hit = items.find(isSameMovie);
        if (!hit?.slug) return [];
        const det = await fetchJson(`${kkBase}/phim/${hit.slug}`, 1900);
        return extractDirectHlsServersFromPartner(det, '⚡ KKPhim •');
      })().catch(() => [])
    );
  }

  if (opts.excludeSource !== 'vsmov') {
    tasks.push(
      (async () => {
        if (opts.slug && isSafeSlug(opts.slug)) {
          try {
            const direct = await fetchJson(`${vsBase}/phim/${opts.slug}`, 1700);
            if (direct?.movie && isSameMovie(direct.movie)) {
              const s = extractDirectHlsServersFromPartner(direct, '🍿 VSMov •');
              if (s.length > 0) return s;
            }
          } catch {}
        }
        const kw = (opts.originName || opts.name || '').trim();
        if (kw.length < 2) return [];
        const sJson = await fetchJson(
          `${vsBase}/tim-kiem?keyword=${encodeURIComponent(kw)}&limit=5`,
          1900
        );
        const items: any[] = sJson?.items || sJson?.data?.items || [];
        const hit = items.find(isSameMovie);
        if (!hit?.slug) return [];
        const det = await fetchJson(`${vsBase}/phim/${hit.slug}`, 1900);
        return extractDirectHlsServersFromPartner(det, '🍿 VSMov •');
      })().catch(() => [])
    );
  }

  const settled = await Promise.all(tasks);
  return settled.flat();
}

export function sortServersByNote8Speed<T extends { serverName: string; episodes: any[] }>(
  servers: T[],
  movieSpeed?: MovieSpeedTelemetryDoc | null
): T[] {
  if (!Array.isArray(servers) || servers.length <= 1) return servers;
  const scoreOfSource = (id: 'kkphim' | 'vsmov' | 'cobephim' | 'nguonc' | 'showbox', fallback: number) => {
    const m = movieSpeed?.metrics?.[id];
    if (!m) return fallback;
    return m.ok ? m.speedScore : 0;
  };

  const kkScore = scoreOfSource('kkphim', 92);
  const cbScore = scoreOfSource('cobephim', 86);
  const sbScore = scoreOfSource('showbox', 82);
  const vsScore = scoreOfSource('vsmov', 60);

  const serverRankScore = (srv: T): number => {
    const low = (srv.serverName || '').toLowerCase();
    const ep0 = srv.episodes?.[0] || {};
    const m3u8 = String(ep0.linkM3u8 || '');
    const emb = String(ep0.linkEmbed || '');

    // Encrypted 4K CoBePhim server cannot be played directly -> always last
    if (low.includes('4k') && emb.startsWith('cobephim-ep://')) return -100;

    // Raw third-party iframe-only embed (e.g. embed13.streamc.xyz) -> always behind direct HLS!
    const isDirectCapable =
      Boolean(m3u8) ||
      emb.includes('streamvsmov.com/video/') ||
      emb.startsWith('cobephim-ep://');
    if (!isDirectCapable) return 12;

    if (m3u8.startsWith('k20-ep://')) return sbScore;
    if (low.includes('kkphim') || low.includes('(kk)') || low.includes('hls sạch') || m3u8.includes('kvp') || m3u8.includes('phim1280')) {
      return kkScore + 2;
    }
    if (low.includes('vsmov') || low.includes('(vs)') || low.includes('hls vs') || emb.includes('streamvsmov.com')) {
      return vsScore;
    }
    if (emb.startsWith('cobephim-ep://')) return cbScore;
    if (m3u8) return Math.max(kkScore, 75);
    return 40;
  };

  return servers
    .map((srv, idx) => ({ srv, idx, sc: serverRankScore(srv) }))
    .sort((a, b) => (b.sc !== a.sc ? b.sc - a.sc : a.idx - b.idx))
    .map((x) => x.srv);
}

function extractDirectHlsServersFromPartner(
  partnerRes: any,
  badgePrefix: string
): Array<{ serverName: string; episodes: any[] }> {
  if (!Array.isArray(partnerRes?.episodes)) return [];
  return partnerRes.episodes
    .map((srv: any) => ({
      serverName: `${badgePrefix} ${decodeEntities(srv?.server_name) || 'HLS'}`.trim(),
      episodes: Array.isArray(srv?.server_data)
        ? srv.server_data
            .map((ep: any) => ({
              name: normalizeEpisodeLabel(ep?.name),
              slug: String(ep?.slug || '').trim(),
              filename: decodeEntities(ep?.filename),
              linkEmbed: typeof ep?.link_embed === 'string' ? ep.link_embed.trim() : '',
              linkM3u8: typeof ep?.link_m3u8 === 'string' ? ep.link_m3u8.trim() : '',
            }))
            .filter((ep: any) => ep.linkM3u8 || ep.linkEmbed)
        : [],
    }))
    .filter((srv: any) => srv.episodes.length > 0);
}

export async function handleNguoncDetail(slug: string, urls?: MovieSourceUrls) {
  const resolved = resolveMovieSourceUrls();
  const kkBase = (urls?.kkphimApiBase || resolved.kkphimApiBase).replace(/\/+$/, '');
  const vsBase = (urls?.vsmovApiBase || resolved.vsmovApiBase).replace(/\/+$/, '');
  const nguoncBase = (urls?.nguoncApiBase || resolved.nguoncApiBase).replace(/\/+$/, '');

  // Cứu hộ tự động các phim K20 cũ đã lưu trong Lịch sử / Yêu thích (vd movie--vsmov--tan-the-z)
  const legacy = decodeLegacyK20Slug(slug);
  if (legacy) {
    const fallbackUrl =
      legacy.targetSource === 'vsmov'
        ? `${vsBase}/phim/${legacy.cleanSlug}`
        : `${kkBase}/phim/${legacy.cleanSlug}`;
    const partner = await fetchJson(fallbackUrl, 9000);
    const pm = partner?.movie;
    if (!pm) throw new Error('Không tìm thấy thông tin phim đã lưu');
    const servers = extractDirectHlsServersFromPartner(
      partner,
      legacy.targetSource === 'vsmov' ? '🍿 VS' : '🎬 KK'
    );
    return {
      id: String(pm._id || legacy.cleanSlug),
      source: 'nguonc',
      name: decodeEntities(pm.name),
      originName: decodeEntities(pm.origin_name),
      slug,
      type: String(pm.type || 'single'),
      posterUrl: String(pm.poster_url || pm.thumb_url || ''),
      thumbUrl: String(pm.thumb_url || pm.poster_url || ''),
      year: Number(pm.year) || 0,
      quality: decodeEntities(pm.quality) || 'HD',
      lang: decodeEntities(pm.lang) || 'Vietsub',
      time: decodeEntities(pm.time),
      episodeCurrent: decodeEntities(pm.episode_current),
      episodeTotal: pm.episode_total ? String(pm.episode_total) : '',
      chieurap: Boolean(pm.chieurap),
      subDocQuyen: false,
      rating: 0,
      categories: [],
      countries: [],
      content: decodeEntities(pm.content),
      status: decodeEntities(pm.status),
      trailerUrl: typeof pm.trailer_url === 'string' ? pm.trailer_url.trim() : '',
      notify: '',
      showtimes: '',
      view: Number(pm.view) || 0,
      actors: Array.isArray(pm.actor) ? pm.actor.map(decodeEntities).filter(Boolean) : [],
      directors: Array.isArray(pm.director) ? pm.director.map(decodeEntities).filter(Boolean) : [],
      servers,
    };
  }

  // Song song lấy chi tiết NguonC
  const ncRes = await fetchJson(`${nguoncBase}/film/${slug}`, 8000);
  if (!ncRes?.movie) {
    throw new Error('Không tìm thấy thông tin phim trên NguonC');
  }

  const m = ncRes.movie;
  const baseItem = normalizeNguoncItem(m);

  // 1) Tự động dò cả theo slug lẫn tên phim + tên gốc trên KKPhim & VSMov (1.8s) để lấy Direct HLS 1080p Sạch QC!
  const directCleanServers = await crossSearchPartnerDirectServers({
    slug,
    name: baseItem.name,
    originName: baseItem.originName,
    year: baseItem.year,
    urls: { kkphimApiBase: kkBase, vsmovApiBase: vsBase },
  });

  // 2) Server gốc của NguonC (hỗ trợ cả m3u8 nếu có và Embed chống popup)
  const ncServers = Array.isArray(m.episodes)
    ? m.episodes
        .map((srv: any) => ({
          serverName: `🎞️ NguonC • ${decodeEntities(srv?.server_name) || 'Server 1'}`,
          episodes: Array.isArray(srv?.items)
            ? srv.items
                .map((ep: any, idx: number) => ({
                  name: normalizeEpisodeLabel(ep?.name),
                  slug: String(ep?.slug || `ep-${idx + 1}`).trim(),
                  filename: `${baseItem.name} • ${normalizeEpisodeLabel(ep?.name)}`,
                  linkM3u8: typeof ep?.m3u8 === 'string' ? ep.m3u8.trim() : '',
                  linkEmbed: typeof ep?.embed === 'string' ? ep.embed.trim() : '',
                }))
                .filter((ep: any) => ep.linkM3u8 || ep.linkEmbed)
            : [],
        }))
        .filter((srv: any) => srv.episodes.length > 0)
    : [];

  return {
    ...baseItem,
    content: decodeEntities(m.description),
    status: decodeEntities(m.current_episode),
    trailerUrl: '',
    notify: '',
    showtimes: '',
    view: 0,
    actors: typeof m.casts === 'string'
      ? m.casts
          .split(',')
          .map((a: string) => decodeEntities(a))
          .filter(Boolean)
      : [],
    directors: typeof m.director === 'string'
      ? m.director
          .split(',')
          .map((d: string) => decodeEntities(d))
          .filter(Boolean)
      : [],
    servers: [...directCleanServers, ...ncServers],
  };
}
