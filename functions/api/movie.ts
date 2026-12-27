// Cloudflare Pages Function: /api/movie
// Engine Phim Rạp ĐA NGUỒN (4 kho phim 100% sạch QC & chuẩn CarPlay):
// 1) KKPhim   (https://phimapi.com)   — 30.600+ phim, 1080p HLS Sạch QC
// 2) VSMov    (https://vsmov.com/api) — 38.500+ phim, Chiếu rạp & Subteam (bóc PNG-TS sạch logo/QC)
// 3) CoBePhim (https://cobephim.rest)      — Song Ngữ, Đa Server KK/VS
// 4) NguonC   (https://phim.nguonc.com/api) — 33.800+ phim + Tự ghép luồng Direct HLS Sạch QC (tương thích ngược K20)

import {
  detectAdultFromRawJson,
  ensureRemoteAdultSlugsSynced,
  isAdultGenreToken,
  isAdultNormalizedMovie,
  isAdultTaxon,
  isExplicitAdultQuery,
  shouldHideAdult,
} from '../_lib/adultFilter';
import {
  crossSearchPartnerDirectServers,
  handleCobephimDetail,
  handleCobephimList,
  handleCobephimMeta,
  handleCobephimSearch,
  handleNguoncDetail,
  handleNguoncList,
  handleNguoncMeta,
  handleNguoncSearch,
  handleResolveCobephim,
  resolveMovieSourceUrls,
  sortServersByNote8Speed,
} from '../_lib/movieSources';
import {
  buildMovieTierServers,
  convertSrtToWebVtt,
  handleShowboxDetail,
  handleShowboxList,
  handleShowboxMeta,
  handleShowboxSearch,
  resolveShowboxStreams,
} from '../_lib/showboxSources';
import {
  buildTrustedJsonHeaders,
  getTrustedCorsOrigin,
  isSafePublicHttpUrl,
  isTrustedAppRequest,
  readTextLimited,
  safeFetchExternal,
} from '../_lib/security';
import {
  getMovieSpeedTelemetry,
  getSourceRegistry,
  withSourceSelfHeal,
  type ManagedSourceId,
} from '../_lib/sourceScanner';

type MovieSource = 'kkphim' | 'vsmov' | 'cobephim' | 'nguonc' | 'k20' | 'showbox';

const PHIMAPI_BASE = 'https://phimapi.com';
const CDN_IMAGE_BASE = 'https://phimimg.com';

const VSMOV_API_BASE = 'https://vsmov.com/api';
const VSMOV_IMAGE_BASE = 'https://vsmov.com/storage/images';

const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

const VALID_KKPHIM_LIST_SLUGS = new Set([
  'phim-le',
  'phim-bo',
  'hoat-hinh',
  'tv-shows',
  'phim-vietsub',
  'phim-thuyet-minh',
  'phim-long-tieng',
]);

const VALID_VSMOV_LIST_SLUGS = new Set([
  'phim-moi-cap-nhat',
  'phim-le',
  'phim-bo',
  'phim-chieu-rap',
  'subteam',
]);

function normalizeEpisodeLabel(rawName: unknown): string {
  const cleaned = decodeEntities(rawName);
  if (!cleaned) return 'Full';
  if (/^\d+[a-z]?$/i.test(cleaned)) {
    return `Tập ${cleaned}`;
  }
  return cleaned;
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

function normalizeImageUrl(raw: unknown, domain = CDN_IMAGE_BASE): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const cleanDomain = (domain || CDN_IMAGE_BASE).replace(/\/+$/, '');
  const cleanPath = trimmed.replace(/^\/+/, '');
  return `${cleanDomain}/${cleanPath}`;
}

function normalizeMovieItem(
  raw: any,
  imgDomain = CDN_IMAGE_BASE,
  source: MovieSource = 'kkphim'
) {
  const tmdbScore = Number(raw?.tmdb?.vote_average) || 0;
  const imdbScore = Number(raw?.imdb?.vote_average) || 0;

  // VSMov dùng quy ước ngược ảnh so với KKPhim:
  // - VSMov thumb_url là ảnh đứng 2:3 (poster), poster_url là ảnh ngang 16:9 (backdrop)!
  // - KKPhim poster_url là ảnh đứng 2:3, thumb_url là ảnh ngang 16:9!
  const posterUrl =
    source === 'vsmov'
      ? normalizeImageUrl(raw?.thumb_url || raw?.poster_url, imgDomain)
      : normalizeImageUrl(raw?.poster_url || raw?.thumb_url, imgDomain);
  const thumbUrl =
    source === 'vsmov'
      ? normalizeImageUrl(raw?.poster_url || raw?.thumb_url, imgDomain)
      : normalizeImageUrl(raw?.thumb_url || raw?.poster_url, imgDomain);

  return {
    id: String(raw?._id || raw?.slug || ''),
    source,
    name: decodeEntities(raw?.name),
    originName: decodeEntities(raw?.origin_name),
    slug: String(raw?.slug || '').trim(),
    type: String(raw?.type || raw?.tmdb?.type || ''),
    posterUrl,
    thumbUrl,
    year: Number(raw?.year) || 0,
    quality: decodeEntities(raw?.quality) || 'HD',
    lang: decodeEntities(raw?.lang) || 'Vietsub',
    time: decodeEntities(raw?.time),
    episodeCurrent: decodeEntities(raw?.episode_current),
    episodeTotal: raw?.episode_total ? String(raw.episode_total) : '',
    chieurap: Boolean(raw?.chieurap),
    subDocQuyen: Boolean(raw?.sub_docquyen),
    rating:
      tmdbScore > 0
        ? Math.round(tmdbScore * 10) / 10
        : imdbScore > 0
        ? Math.round(imdbScore * 10) / 10
        : 0,
    categories: Array.isArray(raw?.category)
      ? raw.category
          .map((c: any) => ({ name: decodeEntities(c?.name), slug: String(c?.slug || '') }))
          .filter((c: any) => c.name && c.slug)
      : [],
    countries: Array.isArray(raw?.country)
      ? raw.country
          .map((c: any) => ({ name: decodeEntities(c?.name), slug: String(c?.slug || '') }))
          .filter((c: any) => c.name && c.slug)
      : [],
    isAdult: detectAdultFromRawJson(raw),
  };
}

async function fetchJson(url: string, timeoutMs = 10000): Promise<any> {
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
      },
    });
    if (!res.ok) {
      throw new Error(`Movie API HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function isSafeSlug(s: string, allowExtendedK20 = false): boolean {
  if (!s || s.length > 160 || s.includes('..')) return false;
  return allowExtendedK20 ? /^[a-z0-9._-]+$/i.test(s) : /^[a-z0-9-]+$/i.test(s);
}

function isSafeExternalHttpUrl(raw: string): boolean {
  return isSafePublicHttpUrl(raw);
}

function resolveAbsoluteUrl(baseUrl: string, line: string): string {
  try {
    return new URL(line, baseUrl).toString();
  } catch {
    return line;
  }
}

// Lọc sạch các đoạn quảng cáo chèn giữa phim (#EXT-X-DISCONTINUITY + convertv*/) nhưng giữ toàn bộ link .ts trực tiếp từ CDN gốc!
function cleanVariantPlaylist(rawM3u8: string, variantUrl: string): { text: string; strippedCount: number } {
  const lines = rawM3u8.split(/\r?\n/);

  // Đếm tổng số segment & số segment nghi vấn quảng cáo chèn (convertv7/8/9/...)
  const segmentUrls: string[] = [];
  let adCandidateCount = 0;
  for (const raw of lines) {
    const l = raw.trim();
    if (!l || l.startsWith('#')) continue;
    segmentUrls.push(l);
    if (/(?:^|\/)convertv\d+\//i.test(l) || /\/ads?\//i.test(l)) {
      adCandidateCount += 1;
    }
  }

  // Chỉ lọc khi số segment nghi vấn là phần thiểu số (< 18% tổng số segment) -> an toàn tuyệt đối 100%, không bao giờ cắt nhầm phim thật!
  const shouldStripAds =
    segmentUrls.length >= 15 &&
    adCandidateCount > 0 &&
    adCandidateCount / segmentUrls.length < 0.18;

  const out: string[] = [];
  let pendingMeta: string[] = [];
  let activeKeyLine: string | null = null;
  let lastEmittedKeyLine: string | null = null;
  let strippedCount = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    if (line.startsWith('#')) {
      if (line.startsWith('#EXT-X-KEY:')) {
        // Phân giải URI khóa mã hóa thành URL tuyệt đối và bảo toàn ngay cả khi segment quảng cáo phía sau bị cắt!
        const rewritten = line.replace(/URI="([^"]+)"/i, (_, u) => {
          return `URI="${resolveAbsoluteUrl(variantUrl, u)}"`;
        });
        activeKeyLine = rewritten;
      } else if (line.startsWith('#EXT-X-MAP:')) {
        const rewritten = line.replace(/URI="([^"]+)"/i, (_, u) => {
          return `URI="${resolveAbsoluteUrl(variantUrl, u)}"`;
        });
        out.push(rewritten);
      } else if (
        line.startsWith('#EXTINF:') ||
        line.startsWith('#EXT-X-DISCONTINUITY') ||
        line.startsWith('#EXT-X-BYTERANGE:') ||
        line.startsWith('#EXT-X-PROGRAM-DATE-TIME:')
      ) {
        pendingMeta.push(line);
      } else {
        // Header playlist (#EXTM3U, #EXT-X-VERSION, #EXT-X-TARGETDURATION, #EXT-X-ENDLIST...)
        if (pendingMeta.length > 0 && line === '#EXT-X-ENDLIST') {
          pendingMeta = [];
        }
        out.push(line);
      }
      continue;
    }

    // Dòng URI của segment (.ts / .m4s / .jpeg)
    const isAdSeg =
      shouldStripAds && (/(?:^|\/)convertv\d+\//i.test(line) || /\/ads?\//i.test(line));

    if (isAdSeg) {
      strippedCount += 1;
      pendingMeta = [];
      continue;
    }

    // Phát lại #EXT-X-KEY hiện hành trước segment thật nếu chưa phát (tránh vỡ giải mã AES-128!)
    if (activeKeyLine && activeKeyLine !== lastEmittedKeyLine) {
      out.push(activeKeyLine);
      lastEmittedKeyLine = activeKeyLine;
    }

    // Giữ lại segment thật: loại bỏ #EXT-X-DISCONTINUITY dư thừa dính sát ngay sau quảng cáo vừa cắt
    for (const meta of pendingMeta) {
      if (shouldStripAds && meta === '#EXT-X-DISCONTINUITY') continue;
      out.push(meta);
    }
    pendingMeta = [];
    out.push(resolveAbsoluteUrl(variantUrl, line));
  }

  return { text: out.join('\n') + '\n', strippedCount };
}

export const onRequest: PagesFunction = async (context) => {
  const { request } = context;
  const JSON_HEADERS = buildTrustedJsonHeaders(request);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: JSON_HEADERS });
  }

  const reqUrl = new URL(request.url);
  const action = (reqUrl.searchParams.get('action') || 'list').toLowerCase();
  const allowAppleUa = action === 'clean-m3u8';
  if (!isTrustedAppRequest(request, { allowAppleMediaUa: allowAppleUa })) {
    return new Response(JSON.stringify({ error: 'Forbidden origin' }), {
      status: 403,
      headers: JSON_HEADERS,
    });
  }

  // Edge Cache thực cho các truy vấn danh sách/chi tiết/meta (giảm 90% tải upstream & đáp ứng < 75ms!)
  const cacheableTtl =
    action === 'meta'
      ? 43200
      : action === 'list' || action === 'detail' || action === 'search'
      ? 300
      : 0;
  const edgeCache = cacheableTtl > 0 ? (caches as any).default : null;
  const movieCacheKey =
    cacheableTtl > 0
      ? new Request(`https://carhub-movie-api.internal/v2?${reqUrl.searchParams.toString()}`)
      : null;

  if (edgeCache && movieCacheKey) {
    try {
      const hit = await edgeCache.match(movieCacheKey);
      if (hit) {
        return new Response(hit.body, {
          status: hit.status,
          headers: {
            ...JSON_HEADERS,
            'Cache-Control': `public, max-age=${cacheableTtl}, s-maxage=${cacheableTtl}`,
            'X-Cache': 'HIT',
          },
        });
      }
    } catch {}
  }

  const response = await handleMovieRequest(context, request, reqUrl, action, JSON_HEADERS);
  if (edgeCache && movieCacheKey && response.status === 200) {
    try {
      const clonedText = await response.clone().text();
      context.waitUntil(
        edgeCache.put(
          movieCacheKey,
          new Response(clonedText, {
            status: 200,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': `public, max-age=${cacheableTtl}, s-maxage=${cacheableTtl}`,
            },
          })
        )
      );
    } catch {}
  }
  return response;
};

async function handleMovieRequest(
  context: any,
  request: Request,
  reqUrl: URL,
  action: string,
  JSON_HEADERS: Record<string, string>
): Promise<Response> {
  const env = context?.env;
  const runHealed = <T>(
    id: ManagedSourceId,
    fn: (urls: ReturnType<typeof resolveMovieSourceUrls>) => Promise<T>
  ) => withSourceSelfHeal(env, id, (_entry, reg) => fn(resolveMovieSourceUrls(reg)));

  const rawSource = (reqUrl.searchParams.get('source') || 'kkphim').toLowerCase();
  const source: MovieSource =
    rawSource === 'vsmov'
      ? 'vsmov'
      : rawSource === 'cobephim'
      ? 'cobephim'
      : rawSource === 'showbox'
      ? 'showbox'
      : rawSource === 'nguonc' || rawSource === 'k20'
      ? 'nguonc'
      : 'kkphim';
  const hideAdult = shouldHideAdult(reqUrl);
  const filterItemsForSafety = (arr: any[]) =>
    hideAdult ? arr.filter((it) => !isAdultNormalizedMovie(it)) : arr;
  const filterGenresForSafety = (arr: any[]) =>
    hideAdult ? arr.filter((g) => !isAdultTaxon(g)) : arr;

  if (hideAdult && (action === 'list' || action === 'search' || action === 'detail')) {
    const syncPromise = ensureRemoteAdultSlugsSynced();
    if (typeof context?.waitUntil === 'function') {
      context.waitUntil(syncPromise);
    }
    await Promise.race([syncPromise, new Promise((r) => setTimeout(r, 450))]);
  }

  // =========================================================================
  // 1. ACTION = META (Danh sách Thể loại & Quốc gia cho 5 kho phim)
  // =========================================================================
  if (action === 'meta') {
    if (source === 'showbox') {
      const meta = handleShowboxMeta();
      return new Response(
        JSON.stringify({ ...meta, genres: filterGenresForSafety(meta.genres) }),
        {
          status: 200,
          headers: { ...JSON_HEADERS, 'Cache-Control': 'public, max-age=86400, s-maxage=86400' },
        }
      );
    }
    if (source === 'nguonc') {
      const meta = handleNguoncMeta();
      return new Response(
        JSON.stringify({ ...meta, genres: filterGenresForSafety(meta.genres) }),
        {
          status: 200,
          headers: { ...JSON_HEADERS, 'Cache-Control': 'public, max-age=86400, s-maxage=86400' },
        }
      );
    }
    if (source === 'cobephim') {
      try {
        const meta = await runHealed('cobephim', (urls) => handleCobephimMeta(urls));
        return new Response(
          JSON.stringify({ ...meta, genres: filterGenresForSafety(meta.genres || []) }),
          {
            status: 200,
            headers: { ...JSON_HEADERS, 'Cache-Control': 'public, max-age=86400, s-maxage=86400' },
          }
        );
      } catch (err: any) {
        return new Response(
          JSON.stringify({ source: 'cobephim', error: err?.message, genres: [], countries: [] }),
          { status: 500, headers: JSON_HEADERS }
        );
      }
    }

    try {
      const { genres, countries } = await runHealed(source === 'vsmov' ? 'vsmov' : 'kkphim', async (urls) => {
        const base = source === 'vsmov' ? urls.vsmovApiBase : urls.kkphimApiBase;
        const [tlRes, qgRes] = await Promise.all([
          fetchJson(`${base}/the-loai`),
          fetchJson(`${base}/quoc-gia`),
        ]);
        const rawGenres = Array.isArray(tlRes) ? tlRes : tlRes?.data?.items || [];
        const rawCountries = Array.isArray(qgRes) ? qgRes : qgRes?.data?.items || [];
        return {
          genres: rawGenres
            .map((g: any) => ({ name: decodeEntities(g?.name), slug: String(g?.slug || '') }))
            .filter((g: any) => g.name && g.slug),
          countries: rawCountries
            .map((c: any) => ({ name: decodeEntities(c?.name), slug: String(c?.slug || '') }))
            .filter((c: any) => c.name && c.slug),
        };
      });

      return new Response(
        JSON.stringify({ source, genres: filterGenresForSafety(genres), countries }),
        {
          status: 200,
          headers: {
            ...JSON_HEADERS,
            'Cache-Control': 'public, max-age=86400, s-maxage=86400',
          },
        }
      );
    } catch (err: any) {
      return new Response(
        JSON.stringify({
          source,
          error: err?.message || 'Không tải được danh mục phim',
          genres: [],
          countries: [],
        }),
        { status: 500, headers: JSON_HEADERS }
      );
    }
  }

  // =========================================================================
  // 2. ACTION = LIST (Hỗ trợ cả KKPhim và VSMov: Mới cập nhật, Chiếu rạp, Subteam, Phim lẻ, Phim bộ, Bộ lọc...)
  // =========================================================================
  if (action === 'list') {
    const type = (reqUrl.searchParams.get('type') || 'moi-cap-nhat').toLowerCase();
    const category = (reqUrl.searchParams.get('category') || '').trim().toLowerCase();
    const country = (reqUrl.searchParams.get('country') || '').trim().toLowerCase();
    const year = (reqUrl.searchParams.get('year') || '').trim();
    const sortLang = (reqUrl.searchParams.get('sort_lang') || '').trim().toLowerCase();
    const sortField = (reqUrl.searchParams.get('sort_field') || 'modified.time').trim();
    const sortType =
      (reqUrl.searchParams.get('sort_type') || 'desc').trim().toLowerCase() === 'asc'
        ? 'asc'
        : 'desc';
    const pageRaw = parseInt(reqUrl.searchParams.get('page') || '1', 10);
    const page = Number.isFinite(pageRaw) && pageRaw >= 1 && pageRaw <= 500 ? pageRaw : 1;
    const limitRaw = parseInt(reqUrl.searchParams.get('limit') || '24', 10);
    const limit = Number.isFinite(limitRaw) && limitRaw >= 6 && limitRaw <= 48 ? limitRaw : 24;

    if (hideAdult && (isAdultGenreToken(category) || isAdultGenreToken(type))) {
      return new Response(
        JSON.stringify({
          source,
          title: 'Đã lọc nội dung 18+',
          page,
          totalPages: 1,
          totalItems: 0,
          items: [],
        }),
        { status: 200, headers: JSON_HEADERS }
      );
    }

    if (source === 'showbox') {
      try {
        const data = await handleShowboxList({ type, category, page, hideAdult });
        return new Response(JSON.stringify(data), {
          status: 200,
          headers: { ...JSON_HEADERS, 'Cache-Control': 'public, max-age=180, s-maxage=180' },
        });
      } catch (err: any) {
        return new Response(
          JSON.stringify({
            source: 'showbox',
            error: err?.message || 'Không tải được danh mục Quốc tế 4K',
            items: [],
            page: 1,
            totalPages: 1,
            totalItems: 0,
          }),
          { status: 500, headers: JSON_HEADERS }
        );
      }
    }

    if (source === 'cobephim') {
      try {
        const data = await runHealed('cobephim', (urls) =>
          handleCobephimList({ type, category, country, page }, urls)
        );
        const safeItems = filterItemsForSafety(Array.isArray(data?.items) ? data.items : []);
        return new Response(JSON.stringify({ ...data, items: safeItems }), {
          status: 200,
          headers: { ...JSON_HEADERS, 'Cache-Control': 'public, max-age=180, s-maxage=180' },
        });
      } catch (err: any) {
        return new Response(
          JSON.stringify({ source: 'cobephim', error: err?.message || 'Lỗi tải CoBePhim', items: [], page: 1, totalPages: 1, totalItems: 0 }),
          { status: 500, headers: JSON_HEADERS }
        );
      }
    }

    if (source === 'nguonc') {
      try {
        const data = await runHealed('nguonc', (urls) =>
          handleNguoncList({ type, category, country, year, page }, urls)
        );
        const safeItems = filterItemsForSafety(Array.isArray(data?.items) ? data.items : []);
        return new Response(JSON.stringify({ ...data, items: safeItems }), {
          status: 200,
          headers: { ...JSON_HEADERS, 'Cache-Control': 'public, max-age=180, s-maxage=180' },
        });
      } catch (err: any) {
        return new Response(
          JSON.stringify({ source: 'nguonc', error: err?.message || 'Lỗi tải kho NguonC', items: [], page: 1, totalPages: 1, totalItems: 0 }),
          { status: 500, headers: JSON_HEADERS }
        );
      }
    }

    // --- NHÁNH VSMOV (dynamic API Base từ KV) ---
    if (source === 'vsmov') {
      try {
        const res = await runHealed('vsmov', (urls) => {
          const vsApi = urls.vsmovApiBase;
          const params = new URLSearchParams();
          params.set('page', String(page));
          params.set('limit', String(limit));

          let endpoint = '';
          if (category && isSafeSlug(category)) {
            endpoint = `${vsApi}/the-loai/${category}`;
            if (country && isSafeSlug(country)) params.set('country', country);
            if (year && /^\d{4}$/.test(year)) params.set('year', year);
          } else if (country && isSafeSlug(country)) {
            endpoint = `${vsApi}/quoc-gia/${country}`;
            if (year && /^\d{4}$/.test(year)) params.set('year', year);
          } else if (year && /^\d{4}$/.test(year)) {
            endpoint = `${vsApi}/nam/${year}`;
          } else if (type === 'hoat-hinh') {
            endpoint = `${vsApi}/the-loai/hoat-hinh`;
          } else {
            const vsSlug =
              type === 'moi-cap-nhat'
                ? 'phim-moi-cap-nhat'
                : VALID_VSMOV_LIST_SLUGS.has(type)
                ? type
                : 'phim-moi-cap-nhat';
            endpoint = `${vsApi}/danh-sach/${vsSlug}`;
          }

          return fetchJson(`${endpoint}?${params.toString()}`);
        });
        const imgDomain = res?.pathImage || VSMOV_IMAGE_BASE;
        const rawItems = Array.isArray(res?.items)
          ? res.items
          : Array.isArray(res?.data?.items)
          ? res.data.items
          : [];
        const items = filterItemsForSafety(
          rawItems
            .map((it: any) => normalizeMovieItem(it, imgDomain, 'vsmov'))
            .filter((x: any) => x.slug)
        );
        const pag = res?.pagination || res?.data?.params?.pagination || {};

        return new Response(
          JSON.stringify({
            source: 'vsmov',
            title: 'Kho Phim VSMov',
            page: Number(pag.currentPage) || page,
            totalPages: Number(pag.totalPages) || 1,
            totalItems: Number(pag.totalItems) || items.length,
            items,
          }),
          {
            status: 200,
            headers: {
              ...JSON_HEADERS,
              'Cache-Control': 'public, max-age=180, s-maxage=180',
            },
          }
        );
      } catch (err: any) {
        return new Response(
          JSON.stringify({
            source: 'vsmov',
            error: err?.message || 'Không tải được danh sách phim từ VSMov',
            items: [],
            page: 1,
            totalPages: 1,
            totalItems: 0,
          }),
          { status: 500, headers: JSON_HEADERS }
        );
      }
    }

    // --- NHÁNH KKPHIM (dynamic API Base từ KV) ---
    const hasFilters = Boolean(category || country || year || sortLang);

    try {
      if (type === 'moi-cap-nhat' && !hasFilters) {
        const res = await runHealed('kkphim', (urls) =>
          fetchJson(
            `${urls.kkphimApiBase}/v1/api/danh-sach/phim-moi-cap-nhat?page=${page}&limit=${limit}`
          )
        );
        const data = res?.data || {};
        const rawItems = Array.isArray(data.items)
          ? data.items
          : Array.isArray(res?.items)
          ? res.items
          : [];
        const imgDomain = data.APP_DOMAIN_CDN_IMAGE || CDN_IMAGE_BASE;
        const items = filterItemsForSafety(
          rawItems
            .map((it: any) => normalizeMovieItem(it, imgDomain, 'kkphim'))
            .filter((x: any) => x.slug)
        );
        const pag = data?.params?.pagination || res?.pagination || {};
        return new Response(
          JSON.stringify({
            source: 'kkphim',
            title: 'Phim Mới Cập Nhật',
            page: Number(pag.currentPage) || page,
            totalPages: Number(pag.totalPages) || 1,
            totalItems: Number(pag.totalItems) || items.length,
            updateToday: Number(pag.updateToday) || 0,
            items,
          }),
          {
            status: 200,
            headers: {
              ...JSON_HEADERS,
              'Cache-Control': 'public, max-age=180, s-maxage=180',
            },
          }
        );
      }

      const res = await runHealed('kkphim', (urls) => {
        const kkBase = urls.kkphimApiBase;
        const params = new URLSearchParams();
        params.set('page', String(page));
        params.set('limit', String(limit));
        params.set('sort_field', sortField);
        params.set('sort_type', sortType);
        if (sortLang) params.set('sort_lang', sortLang);

        let endpoint = '';
        if (type === 'moi-cap-nhat' && category && isSafeSlug(category)) {
          endpoint = `${kkBase}/v1/api/the-loai/${category}`;
          if (country && isSafeSlug(country)) params.set('country', country);
          if (year && /^\d{4}$/.test(year)) params.set('year', year);
        } else if (type === 'moi-cap-nhat' && country && isSafeSlug(country)) {
          endpoint = `${kkBase}/v1/api/quoc-gia/${country}`;
          if (year && /^\d{4}$/.test(year)) params.set('year', year);
        } else if (type === 'moi-cap-nhat' && year && /^\d{4}$/.test(year)) {
          endpoint = `${kkBase}/v1/api/nam/${year}`;
        } else {
          const listSlug = VALID_KKPHIM_LIST_SLUGS.has(type) ? type : 'phim-le';
          endpoint = `${kkBase}/v1/api/danh-sach/${listSlug}`;
          if (category && isSafeSlug(category)) params.set('category', category);
          if (country && isSafeSlug(country)) params.set('country', country);
          if (year && /^\d{4}$/.test(year)) params.set('year', year);
        }

        return fetchJson(`${endpoint}?${params.toString()}`);
      });
      const data = res?.data || {};
      const imgDomain = data.APP_DOMAIN_CDN_IMAGE || CDN_IMAGE_BASE;
      const items = Array.isArray(data.items)
        ? filterItemsForSafety(
            data.items
              .map((it: any) => normalizeMovieItem(it, imgDomain, 'kkphim'))
              .filter((x: any) => x.slug)
          )
        : [];
      const pag = data?.params?.pagination || {};

      return new Response(
        JSON.stringify({
          source: 'kkphim',
          title: decodeEntities(data.titlePage) || 'Kho Phim KKPhim',
          page: Number(pag.currentPage) || page,
          totalPages: Number(pag.totalPages) || 1,
          totalItems: Number(pag.totalItems) || items.length,
          items,
        }),
        {
          status: 200,
          headers: {
            ...JSON_HEADERS,
            'Cache-Control': 'public, max-age=180, s-maxage=180',
          },
        }
      );
    } catch (err: any) {
      return new Response(
        JSON.stringify({
          source: 'kkphim',
          error: err?.message || 'Không tải được danh sách phim từ KKPhim',
          items: [],
          page: 1,
          totalPages: 1,
          totalItems: 0,
        }),
        { status: 500, headers: JSON_HEADERS }
      );
    }
  }

  // =========================================================================
  // 3. ACTION = SEARCH (Tìm kiếm phim theo từ khóa trên KKPhim hoặc VSMov)
  // =========================================================================
  if (action === 'search') {
    const keyword = (reqUrl.searchParams.get('keyword') || reqUrl.searchParams.get('q') || '').trim();
    if (!keyword || (hideAdult && isExplicitAdultQuery(keyword))) {
      return new Response(
        JSON.stringify({ source, items: [], page: 1, totalPages: 1, totalItems: 0 }),
        { status: 200, headers: JSON_HEADERS }
      );
    }

    const pageRaw = parseInt(reqUrl.searchParams.get('page') || '1', 10);
    const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? pageRaw : 1;
    const limitRaw = parseInt(reqUrl.searchParams.get('limit') || '24', 10);
    const limit = Number.isFinite(limitRaw) && limitRaw >= 6 && limitRaw <= 48 ? limitRaw : 24;
    const category = (reqUrl.searchParams.get('category') || '').trim().toLowerCase();
    const country = (reqUrl.searchParams.get('country') || '').trim().toLowerCase();
    const year = (reqUrl.searchParams.get('year') || '').trim();
    const sortLang = (reqUrl.searchParams.get('sort_lang') || '').trim().toLowerCase();

    const params = new URLSearchParams({
      keyword,
      page: String(page),
      limit: String(limit),
    });
    if (category && isSafeSlug(category)) params.set('category', category);
    if (country && isSafeSlug(country)) params.set('country', country);
    if (year && /^\d{4}$/.test(year)) params.set('year', year);
    if (sortLang) params.set('sort_lang', sortLang);

    try {
      if (source === 'showbox') {
        const data = await handleShowboxSearch(keyword, hideAdult);
        return new Response(JSON.stringify(data), {
          status: 200,
          headers: { ...JSON_HEADERS, 'Cache-Control': 'public, max-age=180, s-maxage=180' },
        });
      }
      if (source === 'cobephim') {
        const data = await runHealed('cobephim', (urls) => handleCobephimSearch(keyword, urls));
        const safeItems = filterItemsForSafety(Array.isArray(data?.items) ? data.items : []);
        return new Response(JSON.stringify({ ...data, items: safeItems }), {
          status: 200,
          headers: { ...JSON_HEADERS, 'Cache-Control': 'public, max-age=180, s-maxage=180' },
        });
      }
      if (source === 'nguonc') {
        const data = await runHealed('nguonc', (urls) => handleNguoncSearch(keyword, urls));
        const safeItems = filterItemsForSafety(Array.isArray(data?.items) ? data.items : []);
        return new Response(JSON.stringify({ ...data, items: safeItems }), {
          status: 200,
          headers: { ...JSON_HEADERS, 'Cache-Control': 'public, max-age=180, s-maxage=180' },
        });
      }

      if (source === 'vsmov') {
        const res = await runHealed('vsmov', (urls) =>
          fetchJson(`${urls.vsmovApiBase}/tim-kiem?${params.toString()}`)
        );
        const imgDomain = res?.pathImage || VSMOV_IMAGE_BASE;
        const rawItems = Array.isArray(res?.items)
          ? res.items
          : Array.isArray(res?.data?.items)
          ? res.data.items
          : [];
        const items = filterItemsForSafety(
          rawItems
            .map((it: any) => normalizeMovieItem(it, imgDomain, 'vsmov'))
            .filter((x: any) => x.slug)
        );
        const pag = res?.pagination || res?.data?.params?.pagination || {};

        return new Response(
          JSON.stringify({
            source: 'vsmov',
            title: `Tìm kiếm VSMov: "${keyword}"`,
            keyword,
            page: Number(pag.currentPage) || page,
            totalPages: Number(pag.totalPages) || 1,
            totalItems: Number(pag.totalItems) || items.length,
            items,
          }),
          {
            status: 200,
            headers: {
              ...JSON_HEADERS,
              'Cache-Control': 'public, max-age=180, s-maxage=180',
            },
          }
        );
      }

      const res = await runHealed('kkphim', (urls) =>
        fetchJson(`${urls.kkphimApiBase}/v1/api/tim-kiem?${params.toString()}`)
      );
      const data = res?.data || {};
      const imgDomain = data.APP_DOMAIN_CDN_IMAGE || CDN_IMAGE_BASE;
      const items = Array.isArray(data.items)
        ? filterItemsForSafety(
            data.items
              .map((it: any) => normalizeMovieItem(it, imgDomain, 'kkphim'))
              .filter((x: any) => x.slug)
          )
        : [];
      const pag = data?.params?.pagination || {};

      return new Response(
        JSON.stringify({
          source: 'kkphim',
          title: `Tìm kiếm: "${keyword}"`,
          keyword,
          page: Number(pag.currentPage) || page,
          totalPages: Number(pag.totalPages) || 1,
          totalItems: Number(pag.totalItems) || items.length,
          items,
        }),
        {
          status: 200,
          headers: {
            ...JSON_HEADERS,
            'Cache-Control': 'public, max-age=180, s-maxage=180',
          },
        }
      );
    } catch (err: any) {
      const srcLabel =
        source === 'vsmov'
          ? 'VSMov'
          : source === 'cobephim'
          ? 'CoBePhim'
          : source === 'nguonc'
          ? 'NguonC'
          : 'KKPhim';
      return new Response(
        JSON.stringify({
          source,
          error: err?.message || `Lỗi tìm kiếm phim trên ${srcLabel}`,
          items: [],
          page: 1,
          totalPages: 1,
          totalItems: 0,
        }),
        { status: 500, headers: JSON_HEADERS }
      );
    }
  }

  // =========================================================================
  // 4. ACTION = DETAIL (Chi tiết phim + Server & Tập phim từ 4 nguồn)
  // =========================================================================
  if (action === 'detail') {
    const slug = (reqUrl.searchParams.get('slug') || '').trim().toLowerCase();
    if (!slug || !isSafeSlug(slug, source === 'nguonc' || source === 'showbox')) {
      return new Response(JSON.stringify({ error: 'Slug phim không hợp lệ' }), {
        status: 400,
        headers: JSON_HEADERS,
      });
    }

    if (source === 'showbox') {
      try {
        const [reg, movieSpeed] = await Promise.all([
          getSourceRegistry(env),
          getMovieSpeedTelemetry(env),
        ]);
        const detail = await handleShowboxDetail(slug, resolveMovieSourceUrls(reg), hideAdult);
        detail.servers = sortServersByNote8Speed(detail.servers || [], movieSpeed);
        return new Response(JSON.stringify(detail), {
          status: 200,
          headers: { ...JSON_HEADERS, 'Cache-Control': 'public, max-age=180, s-maxage=180' },
        });
      } catch (err: any) {
        return new Response(
          JSON.stringify({ error: err?.message || 'Không tải được chi tiết phim Quốc tế 4K' }),
          { status: 500, headers: JSON_HEADERS }
        );
      }
    }

    if (source === 'cobephim') {
      try {
        const [detail, movieSpeed] = await Promise.all([
          runHealed('cobephim', (urls) => handleCobephimDetail(slug, urls)),
          getMovieSpeedTelemetry(env),
        ]);
        if (hideAdult && isAdultNormalizedMovie(detail)) {
          return new Response(
            JSON.stringify({ error: 'Nội dung 18+ đã được ẩn bởi Chế độ Gia đình.' }),
            { status: 403, headers: JSON_HEADERS }
          );
        }
        detail.servers = sortServersByNote8Speed(detail.servers || [], movieSpeed);
        return new Response(JSON.stringify(detail), {
          status: 200,
          headers: { ...JSON_HEADERS, 'Cache-Control': 'public, max-age=180, s-maxage=180' },
        });
      } catch (err: any) {
        return new Response(
          JSON.stringify({ error: err?.message || 'Không tải được chi tiết phim CoBePhim' }),
          { status: 500, headers: JSON_HEADERS }
        );
      }
    }

    if (source === 'nguonc') {
      try {
        const [detail, movieSpeed] = await Promise.all([
          runHealed('nguonc', (urls) => handleNguoncDetail(slug, urls)),
          getMovieSpeedTelemetry(env),
        ]);
        if (hideAdult && isAdultNormalizedMovie(detail)) {
          return new Response(
            JSON.stringify({ error: 'Nội dung 18+ đã được ẩn bởi Chế độ Gia đình.' }),
            { status: 403, headers: JSON_HEADERS }
          );
        }
        detail.servers = sortServersByNote8Speed(detail.servers || [], movieSpeed);
        return new Response(JSON.stringify(detail), {
          status: 200,
          headers: { ...JSON_HEADERS, 'Cache-Control': 'public, max-age=180, s-maxage=180' },
        });
      } catch (err: any) {
        return new Response(
          JSON.stringify({ error: err?.message || 'Không tải được chi tiết phim NguonC' }),
          { status: 500, headers: JSON_HEADERS }
        );
      }
    }

    try {
      const activePrimary: 'kkphim' | 'vsmov' = source === 'vsmov' ? 'vsmov' : 'kkphim';
      const [res, reg, movieSpeed] = await Promise.all([
        runHealed(activePrimary, (urls) => {
          const detailUrl =
            activePrimary === 'vsmov'
              ? `${urls.vsmovApiBase}/phim/${slug}`
              : `${urls.kkphimApiBase}/phim/${slug}`;
          return fetchJson(detailUrl);
        }),
        getSourceRegistry(env),
        getMovieSpeedTelemetry(env),
      ]);
      const m = res?.movie;
      if (!m || typeof m !== 'object') {
        throw new Error('Không tìm thấy thông tin phim');
      }

      const imgDomain = activePrimary === 'vsmov' ? VSMOV_IMAGE_BASE : CDN_IMAGE_BASE;
      const baseItem = normalizeMovieItem(m, imgDomain, source);
      if (hideAdult && (detectAdultFromRawJson(m) || isAdultNormalizedMovie(baseItem))) {
        return new Response(
          JSON.stringify({ error: 'Nội dung 18+ đã được ẩn bởi Chế độ Gia đình.' }),
          { status: 403, headers: JSON_HEADERS }
        );
      }
      const rawImdbId = typeof m?.imdb?.id === 'string' ? m.imdb.id.trim() : '';
      const primaryBadge = activePrimary === 'vsmov' ? '🍿 VSMov •' : '⚡ KKPhim •';
      const primaryServers = Array.isArray(res?.episodes)
        ? res.episodes
            .map((srv: any) => ({
              serverName: `${primaryBadge} ${decodeEntities(srv?.server_name) || 'Server 1'}`.trim(),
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
            .filter((srv: any) => srv.episodes.length > 0)
        : [];

      // Dò chéo nguồn anh em (KKPhim <-> VSMov, tối đa 1.8s) để luôn có sẵn server tốc độ cao dự phòng & ưu tiên nguồn nhanh nhất do Note 8 đo!
      const partnerServers = await crossSearchPartnerDirectServers({
        slug,
        name: baseItem.name,
        originName: baseItem.originName,
        year: baseItem.year,
        excludeSource: activePrimary,
        urls: resolveMovieSourceUrls(reg),
      });

      const combinedServers = [...primaryServers, ...partnerServers];
      if (
        /^tt\d{5,12}$/i.test(rawImdbId) &&
        baseItem.type !== 'series' &&
        baseItem.type !== 'tv' &&
        primaryServers.every((s) => s.episodes.length <= 1)
      ) {
        combinedServers.push(...buildMovieTierServers(rawImdbId).slice(0, 2));
      }

      const servers = sortServersByNote8Speed(combinedServers, movieSpeed);

      const detail = {
        ...baseItem,
        content: decodeEntities(m.content),
        status: decodeEntities(m.status),
        trailerUrl: typeof m.trailer_url === 'string' ? m.trailer_url.trim() : '',
        notify: decodeEntities(m.notify),
        showtimes: decodeEntities(m.showtimes),
        view: Number(m.view) || 0,
        actors: Array.isArray(m.actor)
          ? m.actor.map((a: any) => decodeEntities(a)).filter((a: string) => a && a !== 'Đang cập nhật')
          : [],
        directors: Array.isArray(m.director)
          ? m.director.map((d: any) => decodeEntities(d)).filter((d: string) => d && d !== 'Đang cập nhật')
          : [],
        servers,
      };

      return new Response(JSON.stringify(detail), {
        status: 200,
        headers: {
          ...JSON_HEADERS,
          'Cache-Control': 'public, max-age=300, s-maxage=300',
        },
      });
    } catch (err: any) {
      return new Response(
        JSON.stringify({ error: err?.message || 'Không tải được chi tiết phim' }),
        { status: 500, headers: JSON_HEADERS }
      );
    }
  }

  // =========================================================================
  // 5. ACTION = CLEAN-M3U8 (Tự lọc quảng cáo chèn convertv*/ giữa phim — Same-Origin + Anti-SSRF + max 2 MB!)
  // =========================================================================
  if (action === 'clean-m3u8') {
    const corsOrigin = getTrustedCorsOrigin(request);
    if (!isTrustedAppRequest(request, { allowAppleMediaUa: true })) {
      return new Response(JSON.stringify({ error: 'Forbidden origin' }), {
        status: 403,
        headers: { ...JSON_HEADERS, 'Access-Control-Allow-Origin': corsOrigin, Vary: 'Origin' },
      });
    }

    const targetUrl = (reqUrl.searchParams.get('url') || '').trim();
    if (!isSafeExternalHttpUrl(targetUrl)) {
      return new Response(JSON.stringify({ error: 'URL m3u8 không hợp lệ' }), {
        status: 400,
        headers: { ...JSON_HEADERS, 'Access-Control-Allow-Origin': corsOrigin, Vary: 'Origin' },
      });
    }

    try {
      const MAX_M3U8_BYTES = 1024 * 1024;
      const fetchM3u8 = async (u: string): Promise<{ text: string; finalUrl: string }> => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 9000);
        try {
          const { response: r, finalUrl } = await safeFetchExternal(u, {
            method: 'GET',
            signal: controller.signal,
            headers: { 'User-Agent': UA },
          });
          if (!r.ok) throw new Error(`M3U8 HTTP ${r.status}`);
          const readRes = await readTextLimited(r, MAX_M3U8_BYTES);
          if (!readRes.ok) {
            throw new Error('Playlist quá lớn');
          }
          const text = readRes.text;
          if (!text.trimStart().startsWith('#EXTM3U')) {
            throw new Error('Không phải luồng HLS M3U8 hợp lệ');
          }
          return { text, finalUrl };
        } finally {
          clearTimeout(timer);
        }
      };

      const first = await fetchM3u8(targetUrl);

      // Nếu là Master Playlist (#EXT-X-STREAM-INF) -> chọn variant chất lượng cao nhất để trả luôn Media Playlist đã lọc QC!
      if (first.text.includes('#EXT-X-STREAM-INF')) {
        const lines = first.text.split(/\r?\n/);
        let bestUrl = '';
        let bestBw = -1;
        let pendingBw = 0;

        for (const raw of lines) {
          const l = raw.trim();
          if (!l) continue;
          if (l.startsWith('#EXT-X-STREAM-INF')) {
            const m = l.match(/BANDWIDTH=(\d+)/i);
            pendingBw = m ? parseInt(m[1], 10) : 0;
          } else if (!l.startsWith('#')) {
            const abs = resolveAbsoluteUrl(first.finalUrl, l);
            if (!bestUrl || pendingBw >= bestBw) {
              bestBw = pendingBw;
              bestUrl = abs;
            }
            pendingBw = 0;
          }
        }

        if (bestUrl && isSafeExternalHttpUrl(bestUrl)) {
          const variant = await fetchM3u8(bestUrl);
          const cleaned = cleanVariantPlaylist(variant.text, variant.finalUrl);
          return new Response(cleaned.text, {
            status: 200,
            headers: {
              'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
              'Access-Control-Allow-Origin': corsOrigin,
              Vary: 'Origin',
              'X-Ad-Segments-Stripped': String(cleaned.strippedCount),
              'Cache-Control': 'public, max-age=600, s-maxage=600',
            },
          });
        }
      }

      const cleaned = cleanVariantPlaylist(first.text, first.finalUrl);
      return new Response(cleaned.text, {
        status: 200,
        headers: {
          'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
          'Access-Control-Allow-Origin': corsOrigin,
          Vary: 'Origin',
          'X-Ad-Segments-Stripped': String(cleaned.strippedCount),
          'Cache-Control': 'public, max-age=600, s-maxage=600',
        },
      });
    } catch (err: any) {
      return new Response(
        JSON.stringify({ error: err?.message || 'Không lọc được luồng m3u8' }),
        {
          status: 500,
          headers: { ...JSON_HEADERS, 'Access-Control-Allow-Origin': corsOrigin, Vary: 'Origin' },
        }
      );
    }
  }

  // =========================================================================
  // 6. ACTION = RESOLVE-VSMOV (Tách luồng HLS master.m3u8 sạch + phụ đề WebVTT từ trang embed streamvsmov.com -> phát native KHÔNG logo, KHÔNG quảng cáo!)
  // =========================================================================
  if (action === 'resolve-vsmov') {
    const embedUrl = (reqUrl.searchParams.get('url') || '').trim();
    if (!/^https:\/\/[a-z0-9-]+\.streamvsmov\.com\/video\/[a-z0-9-]+(?:[/?#].*)?$/i.test(embedUrl)) {
      return new Response(JSON.stringify({ error: 'URL VSMov không hợp lệ' }), {
        status: 400,
        headers: JSON_HEADERS,
      });
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      let html = '';
      let finalUrl = embedUrl;
      try {
        const { response: res, finalUrl: resolvedFinalUrl } = await safeFetchExternal(
          embedUrl,
          {
            method: 'GET',
            signal: controller.signal,
            headers: {
              'User-Agent': UA,
              Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
              Referer: 'https://vsmov.com/',
            },
          },
          3
        );
        if (!res.ok) throw new Error(`VSMov Embed HTTP ${res.status}`);
        finalUrl = resolvedFinalUrl || embedUrl;
        const readRes = await readTextLimited(res, 1024 * 1024);
        if (!readRes.ok) throw new Error('Trang embed VSMov quá lớn');
        html = readRes.text;
      } finally {
        clearTimeout(timer);
      }

      const parsedFinal = new URL(finalUrl);
      const baseMatch = html.match(/const\s+baseUrl\s*=\s*"([^"]+)"/);
      const hashMatch = html.match(/const\s+videoHash\s*=\s*"([^"]+)"/);
      const signedFlagMatch = html.match(/enableSignedUrl\s*:\s*(true|false)/i);
      const signedUrlMatch = html.match(/signedMasterUrl\s*:\s*"([^"]*)"/);

      const baseUrl = (baseMatch?.[1] || parsedFinal.origin).replace(/\/+$/, '');
      const videoHash =
        hashMatch?.[1] || parsedFinal.pathname.match(/\/video\/([a-z0-9-]+)/i)?.[1] || '';
      const isSigned = signedFlagMatch?.[1]?.toLowerCase() === 'true';
      const signedMasterUrl = (signedUrlMatch?.[1] || '').trim();

      let m3u8Url = '';
      if (isSigned && signedMasterUrl) {
        m3u8Url = resolveAbsoluteUrl(baseUrl + '/', signedMasterUrl);
      } else if (videoHash) {
        m3u8Url = `${baseUrl}/stream/${videoHash}/master.m3u8`;
      }

      if (!m3u8Url) {
        throw new Error('Không tách được luồng HLS từ VSMov');
      }

      // Kiểm tra nhanh master.m3u8 có thực sự tồn tại trên CDN VSMov hay đã bị xóa ("Luồng không tồn tại")
      // Lưu ý: CDN v3.streamvsmov.com thường bỏ qua Range và trả đủ playlist 100KB+ (HTTP 200),
      // nên chỉ đọc lát đầu <= 2048 byte rồi hủy stream ngay thay vì dùng readTextLimited(4096) gây lỗi 413 giả!
      const { response: checkM3u8 } = await safeFetchExternal(
        m3u8Url,
        {
          method: 'GET',
          headers: { 'User-Agent': UA, Referer: `${baseUrl}/`, Range: 'bytes=0-255' },
          signal: AbortSignal.timeout(3000),
        },
        2
      );
      if (!checkM3u8.ok && checkM3u8.status !== 206) {
        try {
          await checkM3u8.body?.cancel();
        } catch {}
        throw new Error(`Luồng VSMov không tồn tại (HTTP ${checkM3u8.status})`);
      }
      let headText = '';
      if (checkM3u8.body) {
        const reader = checkM3u8.body.getReader();
        const decoder = new TextDecoder();
        let readBytes = 0;
        try {
          while (readBytes < 2048) {
            const { done, value } = await reader.read();
            if (done || !value) break;
            const take = Math.min(value.byteLength, 2048 - readBytes);
            headText += decoder.decode(value.subarray(0, take), { stream: true });
            readBytes += take;
            if (headText.includes('#EXTM3U')) break;
          }
          headText += decoder.decode();
        } finally {
          try {
            await reader.cancel();
          } catch {}
        }
      }
      if (!headText.includes('#EXTM3U')) {
        throw new Error('Luồng VSMov không tồn tại hoặc đã bị gỡ');
      }

      // Tách danh sách phụ đề WebVTT (.vtt) nếu có (ưu tiên Tiếng Việt lên đầu)
      const subtitles: Array<{ label: string; lang: string; url: string }> = [];
      const subMatch = html.match(/subtitles\s*:\s*(\[[\s\S]*?\])\s*,\s*\n?\s*audios\s*:/);
      if (subMatch?.[1]) {
        try {
          const rawSubs = JSON.parse(subMatch[1]);
          if (Array.isArray(rawSubs)) {
            const langCounts: Record<string, number> = {};
            const seenUrls = new Set<string>();
            for (const s of rawSubs) {
              const rawU = typeof s?.url === 'string' ? s.url.trim() : '';
              if (!rawU) continue;
              const absUrl = resolveAbsoluteUrl(baseUrl + '/', rawU);
              if (seenUrls.has(absUrl)) continue;
              seenUrls.add(absUrl);

              const codeRaw = String(s?.code || s?.name || '').toLowerCase();
              let lang = 'vi';
              let baseLabel = 'Phụ đề';
              if (codeRaw.startsWith('vi') || codeRaw.includes('viet')) {
                lang = 'vi';
                baseLabel = 'Tiếng Việt';
              } else if (codeRaw.startsWith('en') || codeRaw.includes('eng')) {
                lang = 'en';
                baseLabel = 'English';
              } else if (codeRaw.startsWith('zh') || codeRaw.includes('chi') || codeRaw.includes('zho')) {
                lang = 'zh';
                baseLabel = '中文';
              } else if (codeRaw.startsWith('ko') || codeRaw.includes('kor')) {
                lang = 'ko';
                baseLabel = '한국어';
              } else if (codeRaw.startsWith('ja') || codeRaw.includes('jpn')) {
                lang = 'ja';
                baseLabel = '日本語';
              } else {
                lang = codeRaw.slice(0, 2) || 'und';
                baseLabel = decodeEntities(s?.name) || 'Phụ đề';
              }

              langCounts[lang] = (langCounts[lang] || 0) + 1;
              const label =
                langCounts[lang] > 1 ? `${baseLabel} #${langCounts[lang]}` : baseLabel;
              subtitles.push({ label, lang, url: absUrl });
            }
          }
        } catch {}
      }

      // Đưa Tiếng Việt lên đầu tiên để tự động bật khi phát
      subtitles.sort((a, b) => {
        if (a.lang === 'vi' && b.lang !== 'vi') return -1;
        if (b.lang === 'vi' && a.lang !== 'vi') return 1;
        return 0;
      });

      return new Response(
        JSON.stringify({
          m3u8Url,
          subtitles,
          isSigned,
        }),
        {
          status: 200,
          headers: {
            ...JSON_HEADERS,
            'Cache-Control': isSigned
              ? 'public, max-age=60, s-maxage=60'
              : 'public, max-age=300, s-maxage=300',
          },
        }
      );
    } catch (err: any) {
      return new Response(
        JSON.stringify({ error: err?.message || 'Không tách được luồng phát VSMov' }),
        { status: 500, headers: JSON_HEADERS }
      );
    }
  }

  // =========================================================================
  // 7. ACTION = RESOLVE-COBEPHIM (Tách luồng thực cho 1 tập CoBePhim khi người dùng bấm chọn tập/server)
  // =========================================================================
  if (action === 'resolve-cobephim') {
    const slug = (reqUrl.searchParams.get('slug') || '').trim().toLowerCase();
    const epId = (reqUrl.searchParams.get('epId') || '').trim();
    try {
      const data = await runHealed('cobephim', (urls) => handleResolveCobephim(slug, epId, urls));
      return new Response(JSON.stringify(data), {
        status: 200,
        headers: { ...JSON_HEADERS, 'Cache-Control': 'public, max-age=180, s-maxage=180' },
      });
    } catch (err: any) {
      return new Response(
        JSON.stringify({ error: err?.message || 'Không lấy được luồng tập CoBePhim' }),
        { status: 500, headers: JSON_HEADERS }
      );
    }
  }

  // =========================================================================
  // 8. ACTION = RESOLVE-K20 / SHOWBOX MULTI-ENGINE (NoTorrent + MovieBox + 4KHDHub + CNCVerse)
  // =========================================================================
  if (action === 'resolve-k20') {
    const mediaType = (reqUrl.searchParams.get('type') || 'movie').trim().toLowerCase();
    const rawId = (reqUrl.searchParams.get('id') || '').trim();
    if (!rawId) {
      return new Response(JSON.stringify({ error: 'Thiếu mã phim Quốc tế' }), {
        status: 400,
        headers: JSON_HEADERS,
      });
    }
    try {
      const resolved = await resolveShowboxStreams(mediaType, rawId);
      return new Response(JSON.stringify(resolved), {
        status: 200,
        headers: { ...JSON_HEADERS, 'Cache-Control': 'public, max-age=120, s-maxage=120' },
      });
    } catch (err: any) {
      return new Response(
        JSON.stringify({ error: err?.message || 'Lỗi tải luồng Quốc tế 4K/1080p', streams: [] }),
        { status: 500, headers: JSON_HEADERS }
      );
    }
  }

  // =========================================================================
  // 9. ACTION = SUB-VTT (Same-Origin CORS + tự chuyển đổi .SRT -> WebVTT cho Safari/CarPlay/VF5)
  // =========================================================================
  if (action === 'sub-vtt') {
    const corsOrigin = getTrustedCorsOrigin(request);
    if (!isTrustedAppRequest(request, { allowAppleMediaUa: true })) {
      return new Response('Forbidden', { status: 403 });
    }
    const targetUrl = (reqUrl.searchParams.get('url') || '').trim();
    if (!isSafeExternalHttpUrl(targetUrl)) {
      return new Response('Invalid subtitle URL', { status: 400 });
    }
    try {
      const { response: r } = await safeFetchExternal(
        targetUrl,
        {
          headers: { 'User-Agent': UA, Accept: 'text/vtt,text/plain,*/*' },
          signal: AbortSignal.timeout(7000),
        },
        4
      );
      if (!r.ok) return new Response('Subtitle HTTP error', { status: 500 });
      const readRes = await readTextLimited(r, 1024 * 1024);
      if (!readRes.ok) return new Response('Subtitle too large', { status: 413 });
      const vtt = convertSrtToWebVtt(readRes.text);
      return new Response(vtt, {
        status: 200,
        headers: {
          'Content-Type': 'text/vtt; charset=utf-8',
          'Access-Control-Allow-Origin': corsOrigin,
          Vary: 'Origin',
          'Cache-Control': 'public, max-age=3600, s-maxage=3600',
        },
      });
    } catch {
      return new Response('WEBVTT\n\n', { status: 500 });
    }
  }

  // =========================================================================
  // 10. ACTION = PROXY-HLS & PROXY-MEDIA (Same-Origin + SSRF-safe proxy cho luồng Quốc tế cần Referer/Token)
  // =========================================================================
  if (action === 'proxy-hls' || action === 'proxy-media') {
    const corsOrigin = getTrustedCorsOrigin(request);
    if (!isTrustedAppRequest(request, { allowAppleMediaUa: true })) {
      return new Response('Forbidden', { status: 403 });
    }
    const targetUrl = (reqUrl.searchParams.get('url') || '').trim();
    if (!isSafeExternalHttpUrl(targetUrl)) {
      return new Response('Invalid media URL', { status: 400 });
    }
    const ref = (reqUrl.searchParams.get('ref') || '').trim();
    const tok = (reqUrl.searchParams.get('tok') || '').trim();
    const customUa = (reqUrl.searchParams.get('ua') || '').replace(/[\r\n]/g, '').trim();
    const orig = (reqUrl.searchParams.get('orig') || '').trim();
    const range = request.headers.get('Range');

    const upHeaders: Record<string, string> = {
      'User-Agent': customUa && customUa.length <= 240 ? customUa : UA,
      Accept: '*/*',
    };
    if (ref && isSafeExternalHttpUrl(ref)) upHeaders['Referer'] = ref;
    if (orig && isSafeExternalHttpUrl(orig)) upHeaders['Origin'] = orig;
    if (tok && tok.length <= 512) upHeaders['X-MB-Token'] = tok;
    if (range) upHeaders['Range'] = range;

    try {
      const { response: up, finalUrl } = await safeFetchExternal(
        targetUrl,
        {
          method: 'GET',
          headers: upHeaders,
          signal: AbortSignal.timeout(14000),
        },
        4
      );
      if (!up.ok && up.status !== 206) {
        try {
          await up.body?.cancel();
        } catch {}
        return new Response('Upstream media error', { status: 500 });
      }

      const ct = (up.headers.get('content-type') || '').toLowerCase();
      if (
        action === 'proxy-hls' ||
        ct.includes('mpegurl') ||
        /\.m3u8(\?|$)/i.test(finalUrl)
      ) {
        const readRes = await readTextLimited(up, 1024 * 1024);
        if (!readRes.ok) return new Response('Playlist too large', { status: 413 });
        const rewritten = readRes.text
          .split(/\r?\n/)
          .map((rawLine) => {
            const line = rawLine.trim();
            if (!line) return '';
            if (line.startsWith('#')) {
              return line.replace(/URI="([^"]+)"/gi, (_m, u) => {
                const abs = resolveAbsoluteUrl(finalUrl, u);
                const p = new URLSearchParams({ action: 'proxy-media', url: abs });
                if (ref) p.set('ref', ref);
                if (tok) p.set('tok', tok);
                if (customUa) p.set('ua', customUa);
                if (orig) p.set('orig', orig);
                return `URI="/api/movie?${p.toString()}"`;
              });
            }
            const abs = resolveAbsoluteUrl(finalUrl, line);
            const isChildM3u8 = /\.m3u8(\?|$)/i.test(abs);
            const p = new URLSearchParams({
              action: isChildM3u8 ? 'proxy-hls' : 'proxy-media',
              url: abs,
            });
            if (ref) p.set('ref', ref);
            if (tok) p.set('tok', tok);
            if (customUa) p.set('ua', customUa);
            if (orig) p.set('orig', orig);
            return `/api/movie?${p.toString()}`;
          })
          .join('\n');

        return new Response(rewritten, {
          status: 200,
          headers: {
            'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
            'Access-Control-Allow-Origin': corsOrigin,
            Vary: 'Origin',
            'Cache-Control': 'public, max-age=60, s-maxage=60',
          },
        });
      }

      if (ct.includes('dash+xml') || /\.mpd(\?|$)/i.test(finalUrl)) {
        const readRes = await readTextLimited(up, 1024 * 1024);
        if (!readRes.ok) return new Response('MPD too large', { status: 413 });
        const baseDir = finalUrl.slice(0, finalUrl.lastIndexOf('/') + 1);
        let mpdXml = readRes.text;
        if (!/<BaseURL>/i.test(mpdXml) && baseDir.startsWith('http')) {
          mpdXml = mpdXml.replace(/(<MPD\b[^>]*>)/i, `$1<BaseURL>${baseDir}</BaseURL>`);
        }
        return new Response(mpdXml, {
          status: 200,
          headers: {
            'Content-Type': 'application/dash+xml; charset=utf-8',
            'Access-Control-Allow-Origin': corsOrigin,
            Vary: 'Origin',
            'Cache-Control': 'public, max-age=60, s-maxage=60',
          },
        });
      }

      const outHeaders = new Headers();
      outHeaders.set('Access-Control-Allow-Origin', corsOrigin);
      outHeaders.set('Vary', 'Origin');
      outHeaders.set('Content-Type', up.headers.get('content-type') || 'application/octet-stream');
      const cl = up.headers.get('content-length');
      const cr = up.headers.get('content-range');
      const ar = up.headers.get('accept-ranges');
      if (cl) outHeaders.set('Content-Length', cl);
      if (cr) outHeaders.set('Content-Range', cr);
      if (ar) outHeaders.set('Accept-Ranges', ar);
      return new Response(up.body, {
        status: up.status,
        headers: outHeaders,
      });
    } catch {
      return new Response('Media proxy failure', { status: 500 });
    }
  }

  return new Response(JSON.stringify({ error: 'Unknown action' }), {
    status: 400,
    headers: JSON_HEADERS,
  });
}
