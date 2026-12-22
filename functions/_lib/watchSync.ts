// Cross-Device Family Cloud Watch-Sync Handler (/api/watch-sync)
// Bridges BMK TV Home (vn.nvdong.bmklauncher) <-> BMKF TV (com.bmkf.tv) <-> CarHub VF5
// on the SAME 4-8 character code key (`sync:${code}`) in CARHUB_KV!

import { readJsonBodyLimited } from './security.ts';

const memoryWatchSyncStore = new Map<string, string>();

const VALID_MOVIE_SOURCES = new Set([
  'kkphim',
  'vsmov',
  'cobephim',
  'nguonc',
  'k20',
  'showbox',
  'khophim',
  'sport_tv',
]);

export function normalizeWatchSyncCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = String(raw)
    .toUpperCase()
    .replace(/^(?:VF5|BMKF|BMK)[-_\s]?/, '')
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
  return cleaned.length >= 4 ? cleaned : null;
}

export function canonicalMovieSource(raw: unknown): string {
  const lower = String(raw || '')
    .trim()
    .toLowerCase();
  if (lower === 'k20') return 'nguonc';
  return VALID_MOVIE_SOURCES.has(lower) ? lower : 'kkphim';
}

export interface WatchSyncMovieItem {
  id: string;
  source: string;
  name: string;
  originName: string;
  slug: string;
  type: string;
  posterUrl: string;
  thumbUrl: string;
  year: number;
  quality: string;
  lang: string;
  time: string;
  episodeCurrent: string;
  episodeTotal: string;
  chieurap: boolean;
  subDocQuyen: boolean;
  rating: number;
  categories: never[];
  countries: never[];
}

export interface WatchSyncHistoryItem {
  source: string;
  slug: string;
  name: string;
  originName: string;
  posterUrl: string;
  thumbUrl: string;
  year: number;
  quality: string;
  lang: string;
  serverIndex: number;
  serverName: string;
  episodeSlug: string;
  episodeName: string;
  currentTime: number; // seconds (CarHub KV canonical unit)
  duration: number; // seconds (CarHub KV canonical unit)
  updatedAt: number; // epoch ms
}

export function sanitizeWatchMovieItem(m: any): WatchSyncMovieItem | null {
  const rawSlug = typeof m?.slug === 'string' && m.slug.trim() ? m.slug : m?.id;
  if (typeof rawSlug !== 'string' || !rawSlug.trim()) return null;
  const slug = rawSlug.trim().slice(0, 160);
  const src = canonicalMovieSource(m.source);
  const rawName = m.name ?? m.title ?? '';
  const rawOrigin = m.originName ?? m.originTitle ?? '';
  const rawThumb = m.thumbUrl ?? m.backdropUrl ?? '';
  return {
    id: String(m.id || slug).slice(0, 160),
    source: src,
    name: String(rawName).trim().slice(0, 160),
    originName: String(rawOrigin).trim().slice(0, 160),
    slug,
    type: String(m.type || m.mediaType || '').toLowerCase().slice(0, 40),
    posterUrl: String(m.posterUrl || '').slice(0, 350),
    thumbUrl: String(rawThumb).slice(0, 350),
    year: Number(m.year) || 0,
    quality: String(m.quality || 'HD').slice(0, 24),
    lang: String(m.lang || 'Vietsub').slice(0, 40),
    time: String(m.time || '').slice(0, 40),
    episodeCurrent: String(m.episodeCurrent || '').slice(0, 50),
    episodeTotal: String(m.episodeTotal || '').slice(0, 30),
    chieurap: Boolean(m.chieurap),
    subDocQuyen: Boolean(m.subDocQuyen),
    rating: Number(m.rating) || 0,
    categories: [],
    countries: [],
  };
}

export function sanitizeWatchHistoryItem(h: any): WatchSyncHistoryItem | null {
  const rawSlug = typeof h?.slug === 'string' && h.slug.trim() ? h.slug : h?.id;
  if (typeof rawSlug !== 'string' || !rawSlug.trim()) return null;
  const slug = rawSlug.trim().slice(0, 160);
  const src = canonicalMovieSource(h.source);
  const currentTimeSec =
    typeof h.currentTime === 'number' && Number.isFinite(h.currentTime)
      ? Math.max(0, Math.round(h.currentTime))
      : typeof h.positionMs === 'number' && Number.isFinite(h.positionMs)
        ? Math.max(0, Math.round(h.positionMs / 1000))
        : 0;
  const durationSec =
    typeof h.duration === 'number' && Number.isFinite(h.duration)
      ? Math.max(0, Math.round(h.duration))
      : typeof h.durationMs === 'number' && Number.isFinite(h.durationMs)
        ? Math.max(0, Math.round(h.durationMs / 1000))
        : 0;

  return {
    source: src,
    slug,
    name: String(h.name ?? h.title ?? '').trim().slice(0, 160),
    originName: String(h.originName ?? h.originTitle ?? '').trim().slice(0, 160),
    posterUrl: String(h.posterUrl || '').slice(0, 350),
    thumbUrl: String(h.thumbUrl ?? h.backdropUrl ?? '').slice(0, 350),
    year: Number(h.year) || 0,
    quality: String(h.quality || 'HD').slice(0, 24),
    lang: String(h.lang || '').slice(0, 40),
    serverIndex: Math.max(0, Number(h.serverIndex) || 0),
    serverName: String(h.serverName || '').slice(0, 80),
    episodeSlug: String(h.episodeSlug ?? h.episodeId ?? '').slice(0, 120),
    episodeName: String(h.episodeName || '').slice(0, 80),
    currentTime: currentTimeSec,
    duration: durationSec,
    updatedAt: Number(h.updatedAt) > 0 ? Number(h.updatedAt) : Date.now(),
  };
}

export function sanitizeTvFavorites(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, 120);
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= 120) break;
  }
  return out;
}

function historyItemKey(item: WatchSyncHistoryItem): string {
  return `${canonicalMovieSource(item.source)}:${item.slug.toLowerCase()}`;
}

function movieItemKey(item: WatchSyncMovieItem): string {
  return `${canonicalMovieSource(item.source)}:${item.slug.toLowerCase()}`;
}

export function mergeWatchHistory(
  existingRaw: any[],
  incomingRaw: any[],
  removedKeysRaw?: unknown
): WatchSyncHistoryItem[] {
  const removed = new Set<string>();
  if (Array.isArray(removedKeysRaw)) {
    for (const k of removedKeysRaw) {
      if (typeof k === 'string' && k.trim()) {
        const parts = k.trim().split(':');
        if (parts.length >= 2) {
          removed.add(`${canonicalMovieSource(parts[0])}:${parts.slice(1).join(':').toLowerCase()}`);
        } else {
          removed.add(k.trim().toLowerCase());
        }
      }
    }
  }

  const map = new Map<string, WatchSyncHistoryItem>();

  for (const raw of existingRaw) {
    const clean = sanitizeWatchHistoryItem(raw);
    if (!clean) continue;
    const key = historyItemKey(clean);
    if (removed.has(key) || removed.has(clean.slug.toLowerCase())) continue;
    map.set(key, clean);
  }

  for (const raw of incomingRaw) {
    const clean = sanitizeWatchHistoryItem(raw);
    if (!clean) continue;
    const key = historyItemKey(clean);
    if (removed.has(key) || removed.has(clean.slug.toLowerCase())) continue;
    const prev = map.get(key);
    if (!prev) {
      map.set(key, clean);
      continue;
    }
    const incomingIsNewer =
      clean.updatedAt > prev.updatedAt ||
      (clean.updatedAt === prev.updatedAt && clean.currentTime >= prev.currentTime);
    const winner = incomingIsNewer ? clean : prev;
    const fallback = incomingIsNewer ? prev : clean;
    map.set(key, {
      ...winner,
      originName: winner.originName || fallback.originName,
      posterUrl: winner.posterUrl || fallback.posterUrl,
      thumbUrl: winner.thumbUrl || fallback.thumbUrl,
      episodeName: winner.episodeName || fallback.episodeName,
      duration: winner.duration > 0 ? winner.duration : fallback.duration,
    });
  }

  return Array.from(map.values())
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 40);
}

export function mergeMovieFavorites(
  existingRaw: any[],
  incomingRaw: any[],
  replace: boolean
): WatchSyncMovieItem[] {
  const incoming = incomingRaw
    .map(sanitizeWatchMovieItem)
    .filter((x): x is WatchSyncMovieItem => x !== null);
  if (replace) {
    const seen = new Set<string>();
    return incoming
      .filter((item) => {
        const key = movieItemKey(item);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 80);
  }

  const existing = existingRaw
    .map(sanitizeWatchMovieItem)
    .filter((x): x is WatchSyncMovieItem => x !== null);
  const seen = new Set<string>();
  const out: WatchSyncMovieItem[] = [];
  for (const item of [...incoming, ...existing]) {
    const key = movieItemKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= 80) break;
  }
  return out;
}

async function readRecord(code: string, env: any): Promise<{ data: any; storage: string } | null> {
  if (env?.CARHUB_KV) {
    const raw = await env.CARHUB_KV.get(`sync:${code}`);
    if (!raw) return null;
    try {
      return {
        data: typeof raw === 'string' ? JSON.parse(raw) : raw,
        storage: 'cloudflare-kv',
      };
    } catch {
      return null;
    }
  }
  if (memoryWatchSyncStore.has(code)) {
    try {
      return {
        data: JSON.parse(memoryWatchSyncStore.get(code)!),
        storage: 'memory-dev',
      };
    } catch {
      return null;
    }
  }
  return null;
}

async function writeRecord(code: string, payload: any, env: any): Promise<string> {
  const serialized = JSON.stringify(payload);
  if (env?.CARHUB_KV) {
    await env.CARHUB_KV.put(`sync:${code}`, serialized, {
      expirationTtl: 31536000, // 365 days
    });
    return 'cloudflare-kv';
  }
  if (memoryWatchSyncStore.size > 200) {
    const oldest = memoryWatchSyncStore.keys().next().value;
    if (oldest) memoryWatchSyncStore.delete(oldest);
  }
  memoryWatchSyncStore.set(code, serialized);
  return 'memory-dev';
}

export async function handleWatchSyncRequest(
  request: Request,
  incomingUrl: URL,
  env: any
): Promise<Response> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Device-Name, X-App-Id',
    'X-Content-Type-Options': 'nosniff',
  };

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers });
  }

  if (request.method === 'GET') {
    const code = normalizeWatchSyncCode(incomingUrl.searchParams.get('code'));
    if (!code) {
      return new Response(
        JSON.stringify({
          ok: false,
          success: false,
          error: 'Mã đồng bộ phải gồm 4–8 chữ số hoặc chữ cái.',
        }),
        { status: 400, headers }
      );
    }

    try {
      const record = await readRecord(code, env);
      if (!record?.data) {
        return new Response(
          JSON.stringify({
            ok: true,
            success: true,
            exists: false,
            code,
            updatedAt: null,
            movieHistory: [],
            movieFavorites: [],
            tvFavorites: [],
          }),
          { status: 200, headers }
        );
      }

      const movieHistory = Array.isArray(record.data.movieHistory)
        ? record.data.movieHistory
            .map(sanitizeWatchHistoryItem)
            .filter((x: WatchSyncHistoryItem | null): x is WatchSyncHistoryItem => x !== null)
            .slice(0, 40)
        : [];
      const movieFavorites = Array.isArray(record.data.movieFavorites)
        ? record.data.movieFavorites
            .map(sanitizeWatchMovieItem)
            .filter((x: WatchSyncMovieItem | null): x is WatchSyncMovieItem => x !== null)
            .slice(0, 80)
        : [];
      const tvFavorites = sanitizeTvFavorites(record.data.tvFavorites);

      return new Response(
        JSON.stringify({
          ok: true,
          success: true,
          exists: true,
          code,
          storage: record.storage,
          updatedAt: record.data.updatedAt || null,
          lastDevice: record.data.lastWatchSyncDevice || null,
          movieHistory,
          movieFavorites,
          tvFavorites,
        }),
        { status: 200, headers }
      );
    } catch {
      return new Response(
        JSON.stringify({
          ok: false,
          success: false,
          error: 'Dịch vụ đồng bộ đám mây tạm thời bận, vui lòng thử lại sau.',
        }),
        { status: 503, headers }
      );
    }
  }

  if (request.method === 'POST') {
    const parsed = await readJsonBodyLimited(request, 262144);
    if (!parsed.ok) {
      return new Response(
        JSON.stringify({ ok: false, success: false, error: parsed.error }),
        { status: parsed.status, headers }
      );
    }

    const body = parsed.data || {};
    const code = normalizeWatchSyncCode(body.code);
    if (!code) {
      return new Response(
        JSON.stringify({
          ok: false,
          success: false,
          error: 'Mã đồng bộ phải gồm 4–8 chữ số hoặc chữ cái.',
        }),
        { status: 400, headers }
      );
    }

    try {
      const existingRecord = await readRecord(code, env);
      const existing = existingRecord?.data || null;
      const existingHistory = Array.isArray(existing?.movieHistory) ? existing.movieHistory : [];
      const existingMovieFavs = Array.isArray(existing?.movieFavorites)
        ? existing.movieFavorites
        : [];
      const existingTvFavs = sanitizeTvFavorites(existing?.tvFavorites);

      const replaceHistory = body.replaceHistory === true;
      const replaceMovieFavorites = body.replaceMovieFavorites === true;
      const replaceTvFavorites = body.replaceTvFavorites === true;

      const movieHistory = Array.isArray(body.movieHistory)
        ? replaceHistory
          ? body.movieHistory
              .map(sanitizeWatchHistoryItem)
              .filter((x: WatchSyncHistoryItem | null): x is WatchSyncHistoryItem => x !== null)
              .slice(0, 40)
          : mergeWatchHistory(existingHistory, body.movieHistory, body.removedHistoryKeys)
        : mergeWatchHistory(existingHistory, [], body.removedHistoryKeys);

      const movieFavorites = Array.isArray(body.movieFavorites)
        ? mergeMovieFavorites(existingMovieFavs, body.movieFavorites, replaceMovieFavorites)
        : existingMovieFavs
            .map(sanitizeWatchMovieItem)
            .filter((x: WatchSyncMovieItem | null): x is WatchSyncMovieItem => x !== null)
            .slice(0, 80);

      const tvFavorites = Array.isArray(body.tvFavorites)
        ? replaceTvFavorites
          ? sanitizeTvFavorites(body.tvFavorites)
          : sanitizeTvFavorites([...body.tvFavorites, ...existingTvFavs])
        : existingTvFavs;

      const updatedAt = new Date().toISOString();
      const deviceName =
        typeof body.deviceName === 'string' ? body.deviceName.trim().slice(0, 64) : '';

      const prevSanitizedHistory = mergeWatchHistory(existingHistory, [], undefined);
      const prevSanitizedMovieFavs = existingMovieFavs
        .map(sanitizeWatchMovieItem)
        .filter((x: WatchSyncMovieItem | null): x is WatchSyncMovieItem => x !== null)
        .slice(0, 80);
      const prevEffectiveDevice = existing?.lastWatchSyncDevice || '';
      const nextEffectiveDevice = deviceName || prevEffectiveDevice;
      const isNoOpSync =
        existing !== null &&
        !existing?.remoteCmd &&
        nextEffectiveDevice === prevEffectiveDevice &&
        JSON.stringify(movieHistory) === JSON.stringify(prevSanitizedHistory) &&
        JSON.stringify(movieFavorites) === JSON.stringify(prevSanitizedMovieFavs) &&
        JSON.stringify(tvFavorites) === JSON.stringify(existingTvFavs);

      // Preserve ALL CarHub VF5 Cockpit data untouched inside sync:${code}!
      const effectiveUpdatedAt =
        isNoOpSync && typeof existing?.updatedAt === 'string' && existing.updatedAt
          ? existing.updatedAt
          : updatedAt;
      const mergedRecord = {
        updatedAt: effectiveUpdatedAt,
        favorites: Array.isArray(existing?.favorites) ? existing.favorites : [],
        playlists: Array.isArray(existing?.playlists) ? existing.playlists : [],
        savedPlaces: Array.isArray(existing?.savedPlaces) ? existing.savedPlaces : [],
        movieFavorites,
        movieHistory,
        tvFavorites,
        customHazards: Array.isArray(existing?.customHazards) ? existing.customHazards : [],
        pendingNav: existing?.pendingNav || null,
        remoteCmd: null,
        ...(nextEffectiveDevice ? { lastWatchSyncDevice: nextEffectiveDevice } : {}),
      };

      const storage = isNoOpSync
        ? existingRecord?.storage || 'cloudflare-kv'
        : await writeRecord(code, mergedRecord, env);

      return new Response(
        JSON.stringify({
          ok: true,
          success: true,
          exists: true,
          code,
          storage,
          kvWritten: !isNoOpSync,
          updatedAt: effectiveUpdatedAt,
          lastDevice: mergedRecord.lastWatchSyncDevice || null,
          movieHistory,
          movieFavorites,
          tvFavorites,
        }),
        { status: 200, headers }
      );
    } catch {
      return new Response(
        JSON.stringify({
          ok: false,
          success: false,
          error: 'Không thể lưu đồng bộ đám mây lúc này, vui lòng thử lại sau.',
        }),
        { status: 503, headers }
      );
    }
  }

  return new Response(JSON.stringify({ ok: false, success: false, error: 'Method not allowed' }), {
    status: 405,
    headers,
  });
}
