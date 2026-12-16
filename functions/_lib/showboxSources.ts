// Multi-Engine International 4K / 1080p Movie & Series Provider for CarHub VF5 (`source=showbox`):
// - Catalog & Metadata: Cinemeta v3 (`https://v3-cinemeta.strem.io`)
// - Parallel Direct-Stream Engines (zero torrent, zero debrid):
//   1. NoTorrent (`https://addon.notorrent2.workers.dev`) — Direct HLS (VidPlay/VidSrc) & MP4 (Braflix)
//   2. MovieBox / Stravo II (`https://v2.stravo.site/local` + `https://hyper.stravo.site/local`) — Direct CDN MP4 & MPEG-DASH (.mpd)
//   3. 4KHDHub (`https://hdhub.thevolecitor.qzz.io/...`) — Cloudflare R2 4K UHD (2160p) & 1080p WEB-DL
//   4. CNCVerse (`https://cncverse.dpdns.org/u/p_0w1h8kl2m1r1eu`) — Cloudflare R2 / Worker 4K & 1080p WEB-DL
// - Byte-Range preflight verifier (`Range: bytes=0-511`, 2.6s) + Dual Subtitles (OpenSubtitles v3 + Stravo II)
// - Automatic Vietnamese `KKPhim` / `VSMov` Vietsub & Thuyết minh HLS cross-server bridging!

import { detectAdultFromRawJson, isAdultNormalizedMovie, stripAccents } from './adultFilter.ts';
import type { MovieSourceUrls } from './movieSources.ts';
import { isSafePublicHttpUrl, safeFetchExternal } from './security.ts';

const CINEMETA_BASE = 'https://v3-cinemeta.strem.io';
const OPENSUBTITLES_BASE = 'https://opensubtitles-v3.strem.io';
const STRAVO_SUBS_BASE = 'https://v2.stravo.site';

const ADDON_ENDPOINTS = [
  { id: 'notorrent', label: 'NoTorrent', baseUrl: 'https://addon.notorrent2.workers.dev' },
  { id: 'moviebox', label: 'MovieBox', baseUrl: 'https://v2.stravo.site/local' },
  { id: 'moviebox_hyper', label: 'MovieBox Hyper', baseUrl: 'https://hyper.stravo.site/local' },
  {
    id: 'hdhub4k',
    label: '4KHDHub',
    baseUrl:
      'https://hdhub.thevolecitor.qzz.io/eyJ0b3Jib3giOiJ1bnNldCIsInF1YWxpdGllcyI6IjIxNjBwLDEwODBwLDcyMHAiLCJzb3J0IjoiZGVzYyJ9',
  },
  { id: 'cncverse', label: 'CNCVerse', baseUrl: 'https://cncverse.dpdns.org/u/p_0w1h8kl2m1r1eu' },
] as const;

export type ShowboxTier = '1080p' | '4k' | 'notorrent' | 'moviebox' | 'hdhub';

const SHOWBOX_GENRES = [
  { name: 'Hành Động', slug: 'Action' },
  { name: 'Phiêu Lưu', slug: 'Adventure' },
  { name: 'Hoạt Hình', slug: 'Animation' },
  { name: 'Hài Hước', slug: 'Comedy' },
  { name: 'Hình Sự', slug: 'Crime' },
  { name: 'Tài Liệu', slug: 'Documentary' },
  { name: 'Chính Kịch', slug: 'Drama' },
  { name: 'Gia Đình', slug: 'Family' },
  { name: 'Giả Tưởng', slug: 'Fantasy' },
  { name: 'Kinh Dị', slug: 'Horror' },
  { name: 'Bí Ẩn', slug: 'Mystery' },
  { name: 'Tình Cảm', slug: 'Romance' },
  { name: 'Viễn Tưởng', slug: 'Sci-Fi' },
  { name: 'Giật Gân', slug: 'Thriller' },
  { name: 'Chiến Tranh', slug: 'War' },
  { name: 'Lịch Sử', slug: 'History' },
];

const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

async function fetchJsonFast(url: string, timeoutMs = 6500): Promise<any> {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function cleanText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function stripScraperEmojis(raw: string): string {
  return raw
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isReleasedAndStreamableCinemetaMeta(
  meta: any,
  mediaType: 'movie' | 'series' = 'movie',
  nowMs = Date.now()
): boolean {
  const yearRaw = String(meta?.releaseInfo || meta?.year || '').trim();
  const yearNum = parseInt(yearRaw.slice(0, 4), 10) || 0;
  const curYear = new Date(nowMs).getUTCFullYear();
  if (yearNum > curYear) return false;

  const releasedStr = typeof meta?.released === 'string' ? meta.released.trim() : '';
  const releasedMs = releasedStr ? Date.parse(releasedStr) : NaN;
  if (Number.isFinite(releasedMs)) {
    // Future unreleased theatrical titles have zero streams
    if (releasedMs > nowMs + 86_400_000) return false;
    // Brand-new theatrical movies (< 35 days in cinemas) rarely have non-camrip 4K/1080p WEB-DL streams yet
    if (mediaType === 'movie' && nowMs - releasedMs < 35 * 86_400_000) return false;
  } else if (yearNum >= curYear) {
    // Current-year entry with no release date in Cinemeta is an unscheduled announcement
    return false;
  }

  const ratingNum = parseFloat(String(meta?.imdbRating || '0')) || 0;
  if (yearNum >= curYear && ratingNum <= 0) return false;
  return true;
}

function normalizeCinemetaItem(meta: any, fallbackMediaType: 'movie' | 'series' = 'movie') {
  const imdbId = String(meta?.id || meta?.imdb_id || '').trim();
  const mediaType =
    String(meta?.type || fallbackMediaType).toLowerCase() === 'series' ? 'series' : 'movie';
  const yearRaw = String(meta?.releaseInfo || meta?.year || '').trim();
  const yearNum = parseInt(yearRaw.slice(0, 4), 10) || 0;
  const ratingNum = parseFloat(String(meta?.imdbRating || '0')) || 0;
  const genresArr: string[] = Array.isArray(meta?.genres)
    ? meta.genres
    : Array.isArray(meta?.genre)
    ? meta.genre
    : [];
  const poster = String(meta?.poster || meta?.background || '').trim();
  const thumb = String(meta?.background || meta?.poster || '').trim();

  return {
    id: imdbId,
    source: 'showbox' as const,
    name: cleanText(meta?.name) || imdbId,
    originName: cleanText(meta?.name) || imdbId,
    slug: `${mediaType}-${imdbId}`,
    type: mediaType,
    posterUrl: poster,
    thumbUrl: thumb,
    year: yearNum,
    quality: '4K / 1080P',
    lang: 'Multi-Sub Việt',
    time: cleanText(meta?.runtime),
    episodeCurrent: mediaType === 'series' ? 'Series Quốc tế' : 'Full 4K/HD',
    episodeTotal: '',
    chieurap: true,
    subDocQuyen: false,
    rating: ratingNum > 0 ? Math.round(ratingNum * 10) / 10 : 0,
    categories: genresArr
      .filter((g) => typeof g === 'string' && g.trim())
      .map((g) => ({ name: g.trim(), slug: g.trim() })),
    countries: [{ name: 'Quốc tế', slug: 'au-my' }],
    isAdult: detectAdultFromRawJson(meta),
  };
}

export function handleShowboxMeta() {
  return {
    source: 'showbox',
    genres: SHOWBOX_GENRES,
    countries: [{ name: 'Âu Mỹ & Quốc tế', slug: 'au-my' }],
  };
}

export async function handleShowboxList(opts: {
  type: string;
  category?: string;
  page?: number;
  hideAdult?: boolean;
}) {
  const page = Math.max(1, opts.page || 1);
  const skip = (page - 1) * 24;
  const isSeries = opts.type === 'phim-bo' || opts.type === 'tv-shows';
  const cType = isSeries ? 'series' : 'movie';
  const catId = opts.type === 'phim-chieu-rap' ? 'imdbRating' : 'top';
  const genre = opts.type === 'hoat-hinh' ? 'Animation' : (opts.category || '').trim();

  const extras: string[] = [];
  if (genre && /^[a-zA-Z0-9 -]+$/.test(genre)) {
    extras.push(`genre=${encodeURIComponent(genre)}`);
  }
  if (skip > 0) {
    extras.push(`skip=${skip}`);
  }
  const suffix = extras.length > 0 ? `/${extras.join('&')}` : '';
  const url = `${CINEMETA_BASE}/catalog/${cType}/${catId}${suffix}.json`;
  const data = await fetchJsonFast(url, 7000);
  const metas = Array.isArray(data?.metas) ? data.metas : [];
  let items = metas
    .filter(
      (m: any) =>
        String(m?.id || m?.imdb_id || '').startsWith('tt') &&
        isReleasedAndStreamableCinemetaMeta(m, cType)
    )
    .map((m: any) => normalizeCinemetaItem(m, cType));

  if (opts.hideAdult !== false) {
    items = items.filter((it: any) => !isAdultNormalizedMovie(it));
  }

  return {
    source: 'showbox',
    title: isSeries ? 'Series Quốc Tế 4K/1080p' : 'Phim Chiếu Rạp Quốc Tế 4K/1080p',
    page,
    totalPages: items.length >= 20 ? page + 5 : page,
    totalItems: items.length,
    items: items.slice(0, 24),
  };
}

export async function handleShowboxSearch(keyword: string, hideAdult = true) {
  const q = encodeURIComponent(keyword.trim());
  const [mRes, sRes] = await Promise.allSettled([
    fetchJsonFast(`${CINEMETA_BASE}/catalog/movie/top/search=${q}.json`, 6000),
    fetchJsonFast(`${CINEMETA_BASE}/catalog/series/top/search=${q}.json`, 6000),
  ]);
  const movies =
    mRes.status === 'fulfilled' && Array.isArray(mRes.value?.metas)
      ? mRes.value.metas.map((m: any) => normalizeCinemetaItem(m, 'movie'))
      : [];
  const series =
    sRes.status === 'fulfilled' && Array.isArray(sRes.value?.metas)
      ? sRes.value.metas.map((m: any) => normalizeCinemetaItem(m, 'series'))
      : [];

  let combined = [...movies, ...series].filter((it) => it.id.startsWith('tt'));
  if (hideAdult) {
    combined = combined.filter((it) => !isAdultNormalizedMovie(it));
  }
  return {
    source: 'showbox',
    title: `Tìm kiếm Quốc tế 4K: "${keyword}"`,
    keyword,
    page: 1,
    totalPages: 1,
    totalItems: combined.length,
    items: combined.slice(0, 24),
  };
}

function parseShowboxSlug(rawSlug: string): { mediaType: 'movie' | 'series'; imdbId: string } {
  const clean = rawSlug.trim().toLowerCase();
  if (clean.startsWith('series-tt')) {
    return { mediaType: 'series', imdbId: clean.replace(/^series-/, '') };
  }
  if (clean.startsWith('movie-tt')) {
    return { mediaType: 'movie', imdbId: clean.replace(/^movie-/, '') };
  }
  return { mediaType: 'movie', imdbId: clean };
}

function normalizeCompareTitle(raw: string): string {
  return stripAccents(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

async function findMatchingVietnameseServers(
  title: string,
  year: number,
  urls: MovieSourceUrls
): Promise<Array<{ serverName: string; episodes: any[] }>> {
  const targetNorm = normalizeCompareTitle(title);
  if (targetNorm.length < 2) return [];

  const matchesCandidate = (cand: any): boolean => {
    const cy = parseInt(String(cand?.year || '0').slice(0, 4), 10) || 0;
    if (year > 0 && cy > 0 && Math.abs(year - cy) > 1) return false;
    if (year >= 2024 && cy === 0) return false;
    const n1 = normalizeCompareTitle(String(cand?.origin_name || ''));
    const n2 = normalizeCompareTitle(String(cand?.name || ''));
    return (n1.length >= 2 && n1 === targetNorm) || (n2.length >= 2 && n2 === targetNorm);
  };

  const q = encodeURIComponent(title.trim());
  const [kkSettled, vsSettled] = await Promise.allSettled([
    (async () => {
      const sJson = await fetchJsonFast(`${urls.kkphimApiBase}/v1/api/tim-kiem?keyword=${q}&limit=6`, 3000);
      const items: any[] = sJson?.data?.items || [];
      const hit = items.find(matchesCandidate);
      if (!hit?.slug) return [];
      const dJson = await fetchJsonFast(`${urls.kkphimApiBase}/phim/${hit.slug}`, 3000);
      const eps: any[] = Array.isArray(dJson?.episodes) ? dJson.episodes : [];
      return eps
        .map((srv: any) => ({
          serverName: `KKPhim • ${cleanText(srv?.server_name) || 'Vietsub HLS'}`,
          episodes: (Array.isArray(srv?.server_data) ? srv.server_data : [])
            .map((ep: any) => ({
              name: cleanText(ep?.name) || 'Full',
              slug: String(ep?.slug || 'full'),
              filename: cleanText(ep?.filename),
              linkEmbed: String(ep?.link_embed || '').trim(),
              linkM3u8: String(ep?.link_m3u8 || '').trim(),
            }))
            .filter((ep: any) => ep.linkM3u8 || ep.linkEmbed),
        }))
        .filter((s) => s.episodes.length > 0);
    })(),
    (async () => {
      const sJson = await fetchJsonFast(`${urls.vsmovApiBase}/tim-kiem?keyword=${q}&limit=6`, 3000);
      const items: any[] = sJson?.items || sJson?.data?.items || [];
      const hit = items.find(matchesCandidate);
      if (!hit?.slug) return [];
      const dJson = await fetchJsonFast(`${urls.vsmovApiBase}/phim/${hit.slug}`, 3000);
      const eps: any[] = Array.isArray(dJson?.episodes) ? dJson.episodes : [];
      return eps
        .map((srv: any) => ({
          serverName: `VSMov • ${cleanText(srv?.server_name) || 'Vietsub HLS'}`,
          episodes: (Array.isArray(srv?.server_data) ? srv.server_data : [])
            .map((ep: any) => ({
              name: cleanText(ep?.name) || 'Full',
              slug: String(ep?.slug || 'full'),
              filename: cleanText(ep?.filename),
              linkEmbed: String(ep?.link_embed || '').trim(),
              linkM3u8: String(ep?.link_m3u8 || '').trim(),
            }))
            .filter((ep: any) => ep.linkM3u8 || ep.linkEmbed),
        }))
        .filter((s) => s.episodes.length > 0);
    })(),
  ]);

  const out: Array<{ serverName: string; episodes: any[] }> = [];
  if (kkSettled.status === 'fulfilled') out.push(...kkSettled.value);
  if (vsSettled.status === 'fulfilled') out.push(...vsSettled.value);
  return out;
}

export function buildMovieTierServers(imdbId: string) {
  const tiers: Array<{ tier: ShowboxTier; label: string }> = [
    { tier: '1080p', label: 'Quốc tế 1080p (Đa luồng)' },
    { tier: '4k', label: 'Quốc tế 4K UHD' },
    { tier: 'notorrent', label: 'NoTorrent HLS' },
    { tier: 'moviebox', label: 'MovieBox Direct' },
    { tier: 'hdhub', label: '4KHDHub Cloudflare R2' },
  ];
  return tiers.map(({ tier, label }) => ({
    serverName: label,
    episodes: [
      {
        name: tier === '4k' ? 'Full 4K' : 'Full HD',
        slug: `sb_${tier}`,
        filename: `${imdbId} (${label})`,
        linkEmbed: '',
        linkM3u8: `k20-ep://movie/${imdbId}?tier=${tier}`,
      },
    ],
  }));
}

export async function handleShowboxDetail(
  rawSlug: string,
  urls: MovieSourceUrls,
  hideAdult = true
) {
  const { mediaType, imdbId } = parseShowboxSlug(rawSlug);
  if (!/^tt\d{5,12}$/i.test(imdbId)) {
    throw new Error('Mã IMDb không hợp lệ');
  }

  const data = await fetchJsonFast(`${CINEMETA_BASE}/meta/${mediaType}/${imdbId}.json`, 7000);
  const meta = data?.meta || data;
  if (!meta || typeof meta !== 'object') {
    throw new Error('Không tìm thấy thông tin phim Quốc tế');
  }

  const base = normalizeCinemetaItem(meta, mediaType);
  base.slug = `${mediaType}-${imdbId}`;

  if (hideAdult && (detectAdultFromRawJson(meta) || isAdultNormalizedMovie(base))) {
    throw new Error('Nội dung 18+ đã được ẩn bởi Chế độ Gia đình.');
  }

  const servers: Array<{ serverName: string; episodes: any[] }> = [];

  if (mediaType === 'series' && Array.isArray(meta.videos) && meta.videos.length > 0) {
    const bySeason = new Map<number, any[]>();
    for (const v of meta.videos) {
      const sNum = Number(v?.season ?? 1);
      const epNum = Number(v?.episode ?? v?.number ?? 0);
      if (sNum <= 0 || epNum <= 0) continue;
      const vid = String(v?.id || `${imdbId}:${sNum}:${epNum}`).trim();
      const list = bySeason.get(sNum) || [];
      list.push({
        epNum,
        vid,
        title: cleanText(v?.name || v?.title) || `Tập ${epNum}`,
      });
      bySeason.set(sNum, list);
    }

    const sortedSeasons = Array.from(bySeason.keys()).sort((a, b) => a - b);
    for (const sNum of sortedSeasons) {
      const eps = (bySeason.get(sNum) || []).sort((a, b) => a.epNum - b.epNum);
      servers.push({
        serverName: `Phần ${sNum} • Quốc tế 1080p`,
        episodes: eps.map((e) => ({
          name: `Tập ${e.epNum}`,
          slug: `s${sNum}e${e.epNum}_1080p`,
          filename: e.title,
          linkEmbed: '',
          linkM3u8: `k20-ep://series/${e.vid}?tier=1080p`,
        })),
      });
      servers.push({
        serverName: `Phần ${sNum} • Quốc tế 4K`,
        episodes: eps.map((e) => ({
          name: `Tập ${e.epNum}`,
          slug: `s${sNum}e${e.epNum}_4k`,
          filename: e.title,
          linkEmbed: '',
          linkM3u8: `k20-ep://series/${e.vid}?tier=4k`,
        })),
      });
    }
  } else {
    // Movie: attach Vietnamese Vietsub/Thuyết minh HLS servers alongside 5 International servers!
    const viServers = await findMatchingVietnameseServers(base.name, base.year, urls);
    servers.push(...viServers, ...buildMovieTierServers(imdbId));
  }

  return {
    ...base,
    content: cleanText(meta.description) || `Phim Quốc tế ${base.name} (${base.year || '4K/1080p'}).`,
    status: mediaType === 'series' ? 'Đang phát hành' : 'Full 4K / 1080p',
    trailerUrl: '',
    notify: '',
    showtimes: '',
    view: 0,
    actors: Array.isArray(meta.cast) ? meta.cast.map(cleanText).filter(Boolean) : [],
    directors: Array.isArray(meta.director) ? meta.director.map(cleanText).filter(Boolean) : [],
    servers,
  };
}

interface RawCandidateStream {
  addonId: string;
  addonLabel: string;
  label: string;
  url: string;
  quality: '4K' | '1080P' | '720P' | 'HD';
  sizeBytes: number;
  headers: Record<string, string>;
}

function parseSizeHintBytes(text: string): number {
  const m = text.match(/(\d+(?:\.\d+)?)\s*(GB|GiB|MB|MiB)/i);
  if (!m) return 0;
  const val = parseFloat(m[1]);
  const unit = m[2].toUpperCase();
  if (unit.startsWith('G')) return Math.round(val * 1024 * 1024 * 1024);
  return Math.round(val * 1024 * 1024);
}

function detectQualityTag(text: string): '4K' | '1080P' | '720P' | 'HD' {
  const low = text.toLowerCase();
  if (low.includes('2160p') || low.includes('4k') || low.includes('uhd')) return '4K';
  if (low.includes('1080p') || low.includes('fhd')) return '1080P';
  if (low.includes('720p')) return '720P';
  return 'HD';
}

function isRejectedScraperItem(combined: string, url: string): boolean {
  const low = combined.toLowerCase();
  const uLow = url.toLowerCase();
  if (!url.startsWith('http://') && !url.startsWith('https://')) return true;
  if (/\.ts(\?|$)/i.test(url) && !/\.m3u8/i.test(url)) return true;
  if (
    low.includes('hubdrive') ||
    low.includes('10gbps download only') ||
    (low.includes('[download only]') && !uLow.includes('r2.cloudflarestorage.com')) ||
    low.includes('dublado') ||
    low.includes('audio latino') ||
    low.includes('camrip') ||
    low.includes('hdcam') ||
    uLow.includes('hubdrive') ||
    uLow.includes('hubcloud.') ||
    uLow.includes('rohitkiskk.workers.dev') ||
    uLow.includes('cryptonewz')
  ) {
    return true;
  }
  return false;
}

export function parseAddonStreamsPayload(
  rawJson: any,
  addonId: string,
  addonLabel: string
): RawCandidateStream[] {
  const arr: any[] = Array.isArray(rawJson?.streams) ? rawJson.streams : [];
  const out: RawCandidateStream[] = [];

  for (const s of arr) {
    const url = typeof s?.url === 'string' ? s.url.trim() : '';
    if (!url || !isSafePublicHttpUrl(url)) continue;
    const rawName = stripScraperEmojis(String(s?.name || ''));
    const rawTitle = stripScraperEmojis(String(s?.title || s?.description || ''));
    const combined = `${rawName} ${rawTitle}`.trim();
    if (isRejectedScraperItem(combined, url)) continue;

    const quality = detectQualityTag(`${combined} ${url}`);
    const sizeBytes = Number(s?.behaviorHints?.videoSize) || parseSizeHintBytes(combined);
    if (sizeBytes > 0 && sizeBytes < 8 * 1024 * 1024) continue; // Reject < 8 MB fake promo clips

    const headers: Record<string, string> = {};
    const reqH = s?.behaviorHints?.proxyHeaders?.request;
    if (reqH && typeof reqH === 'object') {
      for (const [hk, hv] of Object.entries(reqH)) {
        if (typeof hv === 'string' && hv.trim()) {
          headers[hk] = hv.trim();
        }
      }
    }

    const shortDesc = rawTitle
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 2)
      .join(' · ')
      .slice(0, 68);
    const label = `${addonLabel} ${quality}${shortDesc ? ` · ${shortDesc}` : ''}`;

    out.push({
      addonId,
      addonLabel,
      label,
      url,
      quality,
      sizeBytes,
      headers,
    });
  }
  return out;
}

export function rankCandidatesForTier(
  candidates: RawCandidateStream[],
  tier: ShowboxTier
): RawCandidateStream[] {
  const scoreOf = (c: RawCandidateStream): number => {
    let score = 0;
    const isHlsHint = /\.m3u8(\?|$)/i.test(c.url) || c.addonId === 'notorrent';
    const isDashHint = /\.mpd(\?|$)/i.test(c.url);
    // Avoid 50+ GB remux files on car cellular/Wi-Fi; prefer smooth 1.5–22 GB WEB-DL & adaptive HLS/DASH!
    const gb = c.sizeBytes / (1024 * 1024 * 1024);
    if (gb > 32) score -= 400;
    else if (gb > 0 && gb <= 18) score += 120;

    const lowLabel = c.label.toLowerCase();
    if (
      lowLabel.includes('castellano') ||
      lowLabel.includes('español') ||
      lowLabel.includes('bengali audio') ||
      lowLabel.includes('tamil') ||
      lowLabel.includes('telugu')
    ) {
      score -= 550;
    } else if (
      lowLabel.includes('english') ||
      lowLabel.includes('original audio') ||
      lowLabel.includes('dual') ||
      lowLabel.includes('multi')
    ) {
      score += 180;
    }

    if (tier === '4k') {
      if (c.quality === '4K') score += 1000;
      else if (c.quality === '1080P') score += 500;
      if (c.addonId === 'hdhub4k' || c.addonId === 'cncverse') score += 200;
    } else if (tier === 'notorrent') {
      if (c.addonId === 'notorrent') score += 1200;
      if (isHlsHint) score += 300;
    } else if (tier === 'moviebox') {
      if (c.addonId.startsWith('moviebox')) score += 1200;
      if (!isDashHint) score += 150;
    } else if (tier === 'hdhub') {
      if (c.addonId === 'hdhub4k') score += 1200;
      if (c.quality === '1080P') score += 300;
      else if (c.quality === '4K') score += 250;
    } else {
      // Default '1080p': fastest start for CarPlay & VF5 cellular!
      if (c.quality === '1080P') score += 900;
      else if (c.quality === '720P') score += 650;
      else if (c.quality === '4K') score += 400;
      if (isHlsHint) score += 260;
      if (c.addonId === 'notorrent' || c.addonId.startsWith('moviebox')) score += 220;
    }
    return score;
  };

  return [...candidates].sort((a, b) => scoreOf(b) - scoreOf(a));
}

export interface ResolvedShowboxOption {
  label: string;
  url: string;
  isMp4: boolean;
  isDash?: boolean;
  subtitles: Array<{ label: string; lang: string; url: string }>;
}

function buildMediaProxyPath(
  targetUrl: string,
  headers: Record<string, string>,
  asHlsManifest = false
): string {
  const params = new URLSearchParams({
    action: asHlsManifest ? 'proxy-hls' : 'proxy-media',
    url: targetUrl,
  });
  const ref = headers['Referer'] || headers['referer'];
  const tok = headers['X-MB-Token'] || headers['x-mb-token'];
  const ua = headers['User-Agent'] || headers['user-agent'];
  const orig = headers['Origin'] || headers['origin'];
  if (ref) params.set('ref', ref);
  if (tok) params.set('tok', tok);
  if (ua && ua.length <= 240) params.set('ua', ua);
  if (orig) params.set('orig', orig);
  return `/api/movie?${params.toString()}`;
}

async function preflightVerifyStream(
  cand: RawCandidateStream
): Promise<{
  finalUrl: string;
  kind: 'hls' | 'dash' | 'mp4';
  needsHeaderProxy: boolean;
} | null> {
  try {
    const reqHeaders: Record<string, string> = {
      'User-Agent': UA,
      Range: 'bytes=0-511',
      ...cand.headers,
    };
    const { response, finalUrl } = await safeFetchExternal(
      cand.url,
      {
        method: 'GET',
        headers: reqHeaders,
        signal: AbortSignal.timeout(2600),
      },
      4
    );

    if (!response.ok && response.status !== 206) {
      try {
        await response.body?.cancel();
      } catch {}
      return null;
    }

    const ct = (response.headers.get('content-type') || '').toLowerCase();
    const cl = parseInt(response.headers.get('content-length') || '0', 10);
    const cr = response.headers.get('content-range') || '';
    const totalMatch = cr.match(/\/(\d+)$/);
    const totalBytes = totalMatch ? parseInt(totalMatch[1], 10) : cl;

    const reader = response.body?.getReader();
    let headBytes = new Uint8Array(0);
    if (reader) {
      const chunk = await reader.read();
      if (chunk.value) headBytes = chunk.value.slice(0, 512);
      try {
        await reader.cancel();
      } catch {}
    }

    const headText = new TextDecoder('utf-8', { fatal: false }).decode(headBytes).trimStart();
    if (
      ct.includes('text/html') ||
      headText.startsWith('<!DOCTYPE html') ||
      headText.startsWith('<html')
    ) {
      return null;
    }

    const needsHeaderProxy = Object.keys(cand.headers).length > 0;

    if (
      headText.startsWith('#EXTM3U') ||
      ct.includes('mpegurl') ||
      /\.m3u8(\?|$)/i.test(finalUrl)
    ) {
      return { finalUrl, kind: 'hls', needsHeaderProxy };
    }

    if (
      headText.startsWith('<MPD') ||
      headText.includes('<MPD ') ||
      ct.includes('dash+xml') ||
      /\.mpd(\?|$)/i.test(finalUrl)
    ) {
      return { finalUrl, kind: 'dash', needsHeaderProxy };
    }

    // Reject tiny < 8 MB fake MP4 sign-in clips
    if (totalBytes > 0 && totalBytes < 8 * 1024 * 1024) {
      return null;
    }

    return { finalUrl, kind: 'mp4', needsHeaderProxy };
  } catch {
    return null;
  }
}

async function fetchMergedSubtitles(
  mediaType: 'movie' | 'series',
  videoId: string
): Promise<Array<{ label: string; lang: string; url: string }>> {
  const encId = encodeURIComponent(videoId);
  const [osRes, stRes] = await Promise.allSettled([
    fetchJsonFast(`${OPENSUBTITLES_BASE}/subtitles/${mediaType}/${encId}.json`, 2800),
    fetchJsonFast(`${STRAVO_SUBS_BASE}/subtitles/${mediaType}/${encId}.json`, 2800),
  ]);

  const rawSubs: any[] = [];
  if (osRes.status === 'fulfilled' && Array.isArray(osRes.value?.subtitles)) {
    rawSubs.push(...osRes.value.subtitles);
  }
  if (stRes.status === 'fulfilled' && Array.isArray(stRes.value?.subtitles)) {
    rawSubs.push(...stRes.value.subtitles);
  }

  const viList: Array<{ label: string; lang: string; url: string }> = [];
  const enList: Array<{ label: string; lang: string; url: string }> = [];
  const seen = new Set<string>();

  for (const sub of rawSubs) {
    const u = typeof sub?.url === 'string' ? sub.url.trim() : '';
    if (!u || seen.has(u) || !isSafePublicHttpUrl(u)) continue;
    seen.add(u);
    const langRaw = String(sub?.lang || sub?.language || '').toLowerCase();
    const proxiedVtt = `/api/movie?action=sub-vtt&url=${encodeURIComponent(u)}`;
    if (langRaw === 'vie' || langRaw === 'vi' || langRaw.includes('viet')) {
      if (viList.length < 3) {
        viList.push({
          label: viList.length === 0 ? 'Tiếng Việt' : `Tiếng Việt #${viList.length + 1}`,
          lang: 'vi',
          url: proxiedVtt,
        });
      }
    } else if (langRaw === 'eng' || langRaw === 'en' || langRaw.includes('english')) {
      if (enList.length < 2) {
        enList.push({
          label: enList.length === 0 ? 'English' : `English #${enList.length + 1}`,
          lang: 'en',
          url: proxiedVtt,
        });
      }
    }
  }

  return [...viList, ...enList];
}

export async function resolveShowboxStreams(
  rawType: string,
  rawIdAndQuery: string
): Promise<{
  streams: ResolvedShowboxOption[];
  subtitles: Array<{ label: string; lang: string; url: string }>;
}> {
  const mediaType: 'movie' | 'series' = rawType === 'series' ? 'series' : 'movie';
  const [videoIdPart, queryPart] = rawIdAndQuery.split('?');
  const videoId = decodeURIComponent(videoIdPart || '').trim();
  const qp = new URLSearchParams(queryPart || '');
  const tierRaw = (qp.get('tier') || '1080p').toLowerCase();
  const tier: ShowboxTier =
    tierRaw === '4k' ||
    tierRaw === 'notorrent' ||
    tierRaw === 'moviebox' ||
    tierRaw === 'hdhub'
      ? tierRaw
      : '1080p';

  if (!/^tt\d{5,12}(?::\d+:\d+)?$/i.test(videoId)) {
    throw new Error('Mã video Quốc tế không hợp lệ');
  }

  const encVideoId = encodeURIComponent(videoId);
  const [subs, ...addonResults] = await Promise.all([
    fetchMergedSubtitles(mediaType, videoId),
    ...ADDON_ENDPOINTS.map((ep) =>
      fetchJsonFast(`${ep.baseUrl}/stream/${mediaType}/${encVideoId}.json`, 4800)
        .then((json) => parseAddonStreamsPayload(json, ep.id, ep.label))
        .catch(() => [] as RawCandidateStream[])
    ),
  ]);

  const pooled = addonResults.flat();
  const uniqueByUrl = new Map<string, RawCandidateStream>();
  for (const c of pooled) {
    if (!uniqueByUrl.has(c.url)) uniqueByUrl.set(c.url, c);
  }

  const ranked = rankCandidatesForTier(Array.from(uniqueByUrl.values()), tier).slice(0, 10);
  const verified = await Promise.all(
    ranked.map(async (cand) => {
      const probe = await preflightVerifyStream(cand);
      if (!probe) return null;

      let playUrl = probe.finalUrl;
      if (probe.kind === 'hls') {
        playUrl = buildMediaProxyPath(probe.finalUrl, cand.headers, true);
      } else if (probe.needsHeaderProxy || probe.finalUrl.startsWith('http://')) {
        playUrl = buildMediaProxyPath(probe.finalUrl, cand.headers, false);
      }

      return {
        label: cand.label,
        url: playUrl,
        isMp4: probe.kind === 'mp4',
        isDash: probe.kind === 'dash',
        subtitles: subs,
      } as ResolvedShowboxOption;
    })
  );

  const liveStreams = verified.filter((x): x is ResolvedShowboxOption => x !== null);
  return { streams: liveStreams, subtitles: subs };
}

export function convertSrtToWebVtt(rawText: string): string {
  const cleaned = rawText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!cleaned) return 'WEBVTT\n\n';
  if (cleaned.startsWith('WEBVTT')) return cleaned + '\n';
  const body = cleaned.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
  return `WEBVTT\n\n${body}\n`;
}
