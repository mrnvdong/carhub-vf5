// Unified Movie & Football Domain Registry + Anti-Parking Auto-Scanner + Runtime Self-Healing Engine
// Shared across:
//   - Cloudflare Worker `carhub-edge-domain` (Cron Trigger + GET /api/sources + POST /api/sources/scan)
//   - Cloudflare Pages Functions (/api/movie, /api/football, /api/health)
//   - BMKF TV Android TV App + Note 8 HomeServer (@bmkaibot /domains & /scan_domains)

import { isSafePublicHttpUrl, readTextLimited, safeFetchExternal } from './security.ts';

export type ManagedSourceId =
  | 'kkphim'
  | 'vsmov'
  | 'cobephim'
  | 'nguonc'
  | 'khophim'
  | 'cola'
  | 'xoiche'
  | 'gavang'
  | 'xoilac'
  | 'sutbong'
  | 'sportxz';

export interface SourceEntry {
  id: ManagedSourceId;
  kind: 'movie' | 'football';
  label: string;
  url: string;
  webUrl: string;
  apiUrl: string;
  healthy: boolean;
  status: number;
  latencyMs: number;
  checkedAt: number;
  altUrls?: string[];
  lastError?: string;
  consecutiveFailures?: number;
  lastVerifiedBy?: 'edge' | 'residential';
}

export interface DomainChangeEvent {
  id: ManagedSourceId;
  label: string;
  from: string;
  to: string;
  at: number;
}

export interface SourceRegistryDoc {
  version: number;
  updatedAt: number;
  lastScanAt: number;
  lastScanMs: number;
  healthyCount: number;
  totalCount: number;
  recentChanges: DomainChangeEvent[];
  sources: Record<ManagedSourceId, SourceEntry>;
}

export interface ScanResult {
  registry: SourceRegistryDoc;
  changed: DomainChangeEvent[];
  recovered: ManagedSourceId[];
  degraded: ManagedSourceId[];
  kvWritten: boolean;
  subrequestsUsed: number;
}

export const SOURCE_REGISTRY_KV_KEY = 'source_domains:v1';
export const UNIFIED_TELEMETRY_KV_KEY = 'streaming_telemetry_bundle:v1';
export const MOVIE_SPEED_KV_KEY = 'movie_speed_telemetry:v1';
export const SPORT_SPEED_KV_KEY = 'sport_speed_telemetry:v1';
export const TV_SPEED_KV_KEY = 'tv_speed_telemetry:v1';
export const MUSIC_SPEED_KV_KEY = 'music_speed_telemetry:v1';

export type BenchmarkMovieSourceId = 'kkphim' | 'vsmov' | 'cobephim' | 'nguonc' | 'showbox';
export type BenchmarkSportSourceId =
  | 'cola'
  | 'xoiche'
  | 'gavang'
  | 'sutbong'
  | 'xoilac'
  | 'sportxz'
  | 'fast';
export type BenchmarkTvCdnId =
  | 'vtvdigital'
  | 'dethich'
  | 'freem3u'
  | 'vnns'
  | 'vietanhtv'
  | 'hanoiiptv'
  | 'hvt125'
  | 'fast'
  | 'vmttv';

export const BENCHMARK_MOVIE_SOURCE_IDS: BenchmarkMovieSourceId[] = [
  'kkphim',
  'cobephim',
  'showbox',
  'vsmov',
  'nguonc',
];

export const BENCHMARK_SPORT_SOURCE_IDS: BenchmarkSportSourceId[] = [
  'cola',
  'sutbong',
  'xoiche',
  'sportxz',
  'gavang',
  'xoilac',
  'fast',
];

export const BENCHMARK_TV_CDN_IDS: BenchmarkTvCdnId[] = [
  'vtvdigital',
  'fast',
  'dethich',
  'freem3u',
  'vnns',
  'vietanhtv',
  'hanoiiptv',
  'hvt125',
  'vmttv',
];

export interface SportSourceSpeedMetric {
  id: BenchmarkSportSourceId;
  label: string;
  ok: boolean;
  apiLatencyMs: number;
  streamTtfbMs: number;
  throughputMbps: number;
  liveMatches: number;
  totalMatches: number;
  speedScore: number;
  tier: 'fast' | 'good' | 'slow' | 'down';
  cdnHost?: string;
  note?: string;
  checkedAt: number;
}

export interface SportSpeedTelemetryDoc {
  version: 1;
  measuredBy: 'note8-vn' | 'default';
  wanMode?: string;
  updatedAt: number;
  ranking: BenchmarkSportSourceId[];
  metrics: Record<BenchmarkSportSourceId, SportSourceSpeedMetric>;
}

export interface TvCdnSpeedMetric {
  id: BenchmarkTvCdnId;
  label: string;
  ok: boolean;
  streamTtfbMs: number;
  throughputMbps: number;
  speedScore: number;
  tier: 'fast' | 'good' | 'slow' | 'down';
  cdnHost?: string;
  note?: string;
  checkedAt: number;
}

export interface TvSpeedTelemetryDoc {
  version: 1;
  measuredBy: 'note8-vn' | 'default';
  wanMode?: string;
  updatedAt: number;
  ranking: BenchmarkTvCdnId[];
  cdnMetrics: Record<BenchmarkTvCdnId, TvCdnSpeedMetric>;
  resolvedVmttvUrl?: string;
  healthyPlaylists?: string[];
}

export interface MusicSpeedTelemetryDoc {
  ok: boolean;
  relayConnected: boolean;
  bestClient: string;
  clientRanking: string[];
  resolveLatencyMs: number;
  streamTtfbMs: number;
  throughputMbps: number;
  speedScore: number;
  edgeColo?: string;
  cacheHits?: number;
  cacheMisses?: number;
  updatedAt: number;
}

export interface MovieSourceSpeedMetric {
  id: BenchmarkMovieSourceId;
  label: string;
  ok: boolean;
  apiLatencyMs: number;
  streamTtfbMs: number;
  throughputMbps: number;
  requiredMbps: number;
  speedScore: number;
  tier: 'fast' | 'good' | 'slow' | 'down';
  cdnHost?: string;
  note?: string;
  checkedAt: number;
}

export interface MovieSpeedTelemetryDoc {
  version: 1;
  measuredBy: 'note8-vn' | 'default';
  wanMode?: string;
  updatedAt: number;
  ranking: BenchmarkMovieSourceId[];
  metrics: Record<BenchmarkMovieSourceId, MovieSourceSpeedMetric>;
}

const DEFAULT_MOVIE_LABELS: Record<BenchmarkMovieSourceId, string> = {
  kkphim: 'KKPhim',
  vsmov: 'VSMov',
  cobephim: 'CoBePhim',
  nguonc: 'NguonC',
  showbox: 'Quốc tế 4K',
};

const DEFAULT_SPORT_LABELS: Record<BenchmarkSportSourceId, string> = {
  cola: 'Cola TV',
  xoiche: 'Xôi Chè',
  gavang: 'Gà Vàng',
  sutbong: 'Sút Bóng',
  xoilac: 'Xôi Lạc',
  sportxz: 'SportXZ HD',
  fast: 'Quốc tế FAST',
};

const DEFAULT_TV_CDN_LABELS: Record<BenchmarkTvCdnId, string> = {
  vtvdigital: 'VTV Digital',
  dethich: 'CDN VN #1',
  freem3u: 'CDN VN #2',
  vnns: 'CDN FPT',
  vietanhtv: 'VieON',
  hanoiiptv: 'HaNoiIPTV',
  hvt125: 'Relay VN',
  fast: 'Global FAST',
  vmttv: 'vmttv',
};

export interface UnifiedStreamingTelemetryBundle {
  version: 1;
  updatedAt: number;
  movieSpeed: MovieSpeedTelemetryDoc;
  sportSpeed: SportSpeedTelemetryDoc;
  tvSpeed: TvSpeedTelemetryDoc;
  musicSpeed: MusicSpeedTelemetryDoc;
}

const TELEMETRY_MEM_CACHE_TTL_MS = 180_000;
const TELEMETRY_MAX_AGE_MS = 4 * 3600 * 1000;
const TELEMETRY_HEARTBEAT_KV_WRITE_MS = 30 * 60 * 1000;

let memoryTelemetryBundleCache: {
  bundle: UnifiedStreamingTelemetryBundle;
  fromKv: boolean;
  expiresAt: number;
} | null = null;
let memoryLastPersistedBundle: UnifiedStreamingTelemetryBundle | null = null;
let memoryMovieSpeedCache: { doc: MovieSpeedTelemetryDoc; expiresAt: number } | null = null;
let memorySportSpeedCache: { doc: SportSpeedTelemetryDoc; expiresAt: number } | null = null;
let memoryTvSpeedCache: { doc: TvSpeedTelemetryDoc; expiresAt: number } | null = null;
let memoryMusicSpeedCache: { doc: MusicSpeedTelemetryDoc; expiresAt: number } | null = null;

export function invalidateTelemetryCache(): void {
  memoryTelemetryBundleCache = null;
  memoryLastPersistedBundle = null;
  memoryMovieSpeedCache = null;
  memorySportSpeedCache = null;
  memoryTvSpeedCache = null;
  memoryMusicSpeedCache = null;
}

function cacheTelemetryDocsInMemory(
  bundle: UnifiedStreamingTelemetryBundle,
  fromKv: boolean,
  ttlMs = TELEMETRY_MEM_CACHE_TTL_MS,
  now = Date.now()
) {
  const expiresAt = now + ttlMs;
  memoryTelemetryBundleCache = { bundle, fromKv, expiresAt };
  if (fromKv) {
    memoryMovieSpeedCache = { doc: bundle.movieSpeed, expiresAt };
    memorySportSpeedCache = { doc: bundle.sportSpeed, expiresAt };
    memoryTvSpeedCache = { doc: bundle.tvSpeed, expiresAt };
    memoryMusicSpeedCache = { doc: bundle.musicSpeed, expiresAt };
  }
}

function isFreshDocTimestamp(ts: unknown, now: number): boolean {
  const n = Number(ts);
  return n > 0 && now - n < TELEMETRY_MAX_AGE_MS;
}

async function loadUnifiedTelemetryBundle(
  env: any,
  forceRefresh = false
): Promise<{ bundle: UnifiedStreamingTelemetryBundle; fromKv: boolean }> {
  const now = Date.now();
  if (!forceRefresh && memoryTelemetryBundleCache && memoryTelemetryBundleCache.expiresAt > now) {
    return {
      bundle: memoryTelemetryBundleCache.bundle,
      fromKv: memoryTelemetryBundleCache.fromKv,
    };
  }
  const kv = env?.CARHUB_KV;
  if (kv && typeof kv.get === 'function') {
    try {
      const rawBundle = await kv.get(UNIFIED_TELEMETRY_KV_KEY);
      if (rawBundle) {
        const parsed = JSON.parse(rawBundle);
        const updatedAt = Number(parsed?.updatedAt) > 0 ? Number(parsed.updatedAt) : 0;
        if (updatedAt > 0 && now - updatedAt < TELEMETRY_MAX_AGE_MS) {
          const movieSpeed = isFreshDocTimestamp(parsed?.movieSpeed?.updatedAt ?? updatedAt, now)
            ? sanitizeMovieSpeedTelemetry(parsed.movieSpeed, now)
            : buildDefaultMovieSpeedTelemetry(now);
          const sportSpeed = isFreshDocTimestamp(parsed?.sportSpeed?.updatedAt ?? updatedAt, now)
            ? sanitizeSportSpeedTelemetry(parsed.sportSpeed, now)
            : buildDefaultSportSpeedTelemetry(now);
          const tvSpeed = isFreshDocTimestamp(parsed?.tvSpeed?.updatedAt ?? updatedAt, now)
            ? sanitizeTvSpeedTelemetry(parsed.tvSpeed, now)
            : buildDefaultTvSpeedTelemetry(now);
          const musicSpeed = isFreshDocTimestamp(parsed?.musicSpeed?.updatedAt ?? updatedAt, now)
            ? sanitizeMusicSpeedTelemetry(parsed.musicSpeed, now)
            : sanitizeMusicSpeedTelemetry(null, now);
          const bundle: UnifiedStreamingTelemetryBundle = {
            version: 1,
            updatedAt,
            movieSpeed,
            sportSpeed,
            tvSpeed,
            musicSpeed,
          };
          memoryLastPersistedBundle = bundle;
          cacheTelemetryDocsInMemory(bundle, true, TELEMETRY_MEM_CACHE_TTL_MS, now);
          return { bundle, fromKv: true };
        }
      }
    } catch {}
  }
  const fallbackBundle: UnifiedStreamingTelemetryBundle = {
    version: 1,
    updatedAt: now,
    movieSpeed: buildDefaultMovieSpeedTelemetry(now),
    sportSpeed: buildDefaultSportSpeedTelemetry(now),
    tvSpeed: buildDefaultTvSpeedTelemetry(now),
    musicSpeed: sanitizeMusicSpeedTelemetry(null, now),
  };
  // Negative-cache missing bundle for 60s so 4 legacy fallback getters don't re-query the bundle key!
  cacheTelemetryDocsInMemory(fallbackBundle, false, 60_000, now);
  return { bundle: fallbackBundle, fromKv: false };
}

export function buildDefaultMovieSpeedTelemetry(now = Date.now()): MovieSpeedTelemetryDoc {
  const defaultScores: Record<BenchmarkMovieSourceId, number> = {
    kkphim: 92,
    cobephim: 84,
    showbox: 78,
    vsmov: 62,
    nguonc: 55,
  };
  const metrics = {} as Record<BenchmarkMovieSourceId, MovieSourceSpeedMetric>;
  for (const id of BENCHMARK_MOVIE_SOURCE_IDS) {
    const sc = defaultScores[id];
    metrics[id] = {
      id,
      label: DEFAULT_MOVIE_LABELS[id],
      ok: true,
      apiLatencyMs: 350,
      streamTtfbMs: 320,
      throughputMbps: sc >= 80 ? 12.0 : 4.5,
      requiredMbps: 3.2,
      speedScore: sc,
      tier: sc >= 80 ? 'fast' : 'good',
      checkedAt: now,
    };
  }
  return {
    version: 1,
    measuredBy: 'default',
    updatedAt: now,
    ranking: [...BENCHMARK_MOVIE_SOURCE_IDS],
    metrics,
  };
}

export function sanitizeMovieSpeedTelemetry(
  raw: any,
  now = Date.now()
): MovieSpeedTelemetryDoc {
  const base = buildDefaultMovieSpeedTelemetry(now);
  if (!raw || typeof raw !== 'object') return base;
  const rawMetrics = raw.metrics && typeof raw.metrics === 'object' ? raw.metrics : {};
  const metrics = {} as Record<BenchmarkMovieSourceId, MovieSourceSpeedMetric>;

  for (const id of BENCHMARK_MOVIE_SOURCE_IDS) {
    const m = rawMetrics[id];
    if (!m || typeof m !== 'object') {
      metrics[id] = base.metrics[id];
      continue;
    }
    const ok = Boolean(m.ok);
    const apiLatencyMs = Math.max(0, Math.min(30_000, Math.round(Number(m.apiLatencyMs) || 0)));
    const streamTtfbMs = Math.max(0, Math.min(30_000, Math.round(Number(m.streamTtfbMs) || 0)));
    const throughputMbps = Math.max(
      0,
      Math.min(1000, Math.round((Number(m.throughputMbps) || 0) * 100) / 100)
    );
    const requiredMbps = Math.max(0.5, Math.min(50, Number(m.requiredMbps) || 3.2));
    const speedScore = ok
      ? Math.max(1, Math.min(100, Math.round(Number(m.speedScore) || 1)))
      : 0;
    const tier: 'fast' | 'good' | 'slow' | 'down' = !ok
      ? 'down'
      : speedScore >= 78
      ? 'fast'
      : speedScore >= 52
      ? 'good'
      : 'slow';

    metrics[id] = {
      id,
      label: DEFAULT_MOVIE_LABELS[id],
      ok,
      apiLatencyMs,
      streamTtfbMs,
      throughputMbps,
      requiredMbps,
      speedScore,
      tier,
      ...(typeof m.cdnHost === 'string' && m.cdnHost ? { cdnHost: m.cdnHost.slice(0, 80) } : {}),
      ...(typeof m.note === 'string' && m.note ? { note: m.note.slice(0, 120) } : {}),
      checkedAt: Number(m.checkedAt) > 0 ? Number(m.checkedAt) : now,
    };
  }

  const ranking = [...BENCHMARK_MOVIE_SOURCE_IDS].sort((a, b) => {
    const ma = metrics[a];
    const mb = metrics[b];
    if (ma.ok !== mb.ok) return ma.ok ? -1 : 1;
    if (mb.speedScore !== ma.speedScore) return mb.speedScore - ma.speedScore;
    return mb.throughputMbps - ma.throughputMbps;
  });

  return {
    version: 1,
    measuredBy: raw.measuredBy === 'note8-vn' ? 'note8-vn' : 'default',
    ...(typeof raw.wanMode === 'string' && raw.wanMode ? { wanMode: raw.wanMode.slice(0, 16) } : {}),
    updatedAt: Number(raw.updatedAt) > 0 ? Number(raw.updatedAt) : now,
    ranking,
    metrics,
  };
}

export async function getMovieSpeedTelemetry(
  env: any,
  forceRefresh = false
): Promise<MovieSpeedTelemetryDoc> {
  const now = Date.now();
  if (!forceRefresh && memoryMovieSpeedCache && memoryMovieSpeedCache.expiresAt > now) {
    return memoryMovieSpeedCache.doc;
  }
  const unified = await loadUnifiedTelemetryBundle(env, forceRefresh);
  if (unified.fromKv) {
    return unified.bundle.movieSpeed;
  }
  const kv = env?.CARHUB_KV;
  if (kv && typeof kv.get === 'function') {
    try {
      const rawStr = await kv.get(MOVIE_SPEED_KV_KEY);
      if (rawStr) {
        const parsed = sanitizeMovieSpeedTelemetry(JSON.parse(rawStr), now);
        if (now - parsed.updatedAt < TELEMETRY_MAX_AGE_MS) {
          memoryMovieSpeedCache = { doc: parsed, expiresAt: now + TELEMETRY_MEM_CACHE_TTL_MS };
          return parsed;
        }
      }
    } catch {}
  }
  const fallback = unified.bundle.movieSpeed;
  memoryMovieSpeedCache = { doc: fallback, expiresAt: now + 60_000 };
  return fallback;
}

export async function saveMovieSpeedTelemetry(
  env: any,
  rawPayload: any
): Promise<MovieSpeedTelemetryDoc> {
  const saved = await saveUnifiedTelemetry(env, rawPayload);
  return saved.movieSpeed;
}

export function buildDefaultSportSpeedTelemetry(now = Date.now()): SportSpeedTelemetryDoc {
  const defaultScores: Record<BenchmarkSportSourceId, number> = {
    cola: 88,
    sportxz: 87,
    sutbong: 85,
    xoiche: 83,
    fast: 86,
    gavang: 80,
    xoilac: 76,
  };
  const metrics = {} as Record<BenchmarkSportSourceId, SportSourceSpeedMetric>;
  for (const id of BENCHMARK_SPORT_SOURCE_IDS) {
    const sc = defaultScores[id];
    metrics[id] = {
      id,
      label: DEFAULT_SPORT_LABELS[id],
      ok: true,
      apiLatencyMs: 320,
      streamTtfbMs: 300,
      throughputMbps: 0,
      liveMatches: 0,
      totalMatches: 0,
      speedScore: sc,
      tier: sc >= 78 ? 'fast' : 'good',
      checkedAt: now,
    };
  }
  return {
    version: 1,
    measuredBy: 'default',
    updatedAt: now,
    ranking: [...BENCHMARK_SPORT_SOURCE_IDS].sort(
      (a, b) => metrics[b].speedScore - metrics[a].speedScore
    ),
    metrics,
  };
}

export function sanitizeSportSpeedTelemetry(raw: any, now = Date.now()): SportSpeedTelemetryDoc {
  const base = buildDefaultSportSpeedTelemetry(now);
  if (!raw || typeof raw !== 'object') return base;
  const rawMetrics = raw.metrics && typeof raw.metrics === 'object' ? raw.metrics : {};
  const metrics = {} as Record<BenchmarkSportSourceId, SportSourceSpeedMetric>;

  for (const id of BENCHMARK_SPORT_SOURCE_IDS) {
    const m = rawMetrics[id];
    if (!m || typeof m !== 'object') {
      metrics[id] = base.metrics[id];
      continue;
    }
    const ok = Boolean(m.ok);
    const apiLatencyMs = Math.max(0, Math.min(30_000, Math.round(Number(m.apiLatencyMs) || 0)));
    const streamTtfbMs = Math.max(0, Math.min(30_000, Math.round(Number(m.streamTtfbMs) || 0)));
    const throughputMbps = Math.max(
      0,
      Math.min(1000, Math.round((Number(m.throughputMbps) || 0) * 100) / 100)
    );
    const speedScore = ok
      ? Math.max(1, Math.min(100, Math.round(Number(m.speedScore) || 1)))
      : 0;
    const tier: 'fast' | 'good' | 'slow' | 'down' = !ok
      ? 'down'
      : speedScore >= 78
      ? 'fast'
      : speedScore >= 52
      ? 'good'
      : 'slow';

    metrics[id] = {
      id,
      label: DEFAULT_SPORT_LABELS[id],
      ok,
      apiLatencyMs,
      streamTtfbMs,
      throughputMbps,
      liveMatches: Math.max(0, Math.round(Number(m.liveMatches) || 0)),
      totalMatches: Math.max(0, Math.round(Number(m.totalMatches) || 0)),
      speedScore,
      tier,
      ...(typeof m.cdnHost === 'string' && m.cdnHost ? { cdnHost: m.cdnHost.slice(0, 80) } : {}),
      ...(typeof m.note === 'string' && m.note ? { note: m.note.slice(0, 120) } : {}),
      checkedAt: Number(m.checkedAt) > 0 ? Number(m.checkedAt) : now,
    };
  }

  const ranking = [...BENCHMARK_SPORT_SOURCE_IDS].sort((a, b) => {
    const ma = metrics[a];
    const mb = metrics[b];
    if (ma.ok !== mb.ok) return ma.ok ? -1 : 1;
    if (mb.speedScore !== ma.speedScore) return mb.speedScore - ma.speedScore;
    return mb.throughputMbps - ma.throughputMbps;
  });

  return {
    version: 1,
    measuredBy: raw.measuredBy === 'note8-vn' ? 'note8-vn' : 'default',
    ...(typeof raw.wanMode === 'string' && raw.wanMode ? { wanMode: raw.wanMode.slice(0, 16) } : {}),
    updatedAt: Number(raw.updatedAt) > 0 ? Number(raw.updatedAt) : now,
    ranking,
    metrics,
  };
}

export async function getSportSpeedTelemetry(
  env: any,
  forceRefresh = false
): Promise<SportSpeedTelemetryDoc> {
  const now = Date.now();
  if (!forceRefresh && memorySportSpeedCache && memorySportSpeedCache.expiresAt > now) {
    return memorySportSpeedCache.doc;
  }
  const unified = await loadUnifiedTelemetryBundle(env, forceRefresh);
  if (unified.fromKv) {
    return unified.bundle.sportSpeed;
  }
  const kv = env?.CARHUB_KV;
  if (kv && typeof kv.get === 'function') {
    try {
      const rawStr = await kv.get(SPORT_SPEED_KV_KEY);
      if (rawStr) {
        const parsed = sanitizeSportSpeedTelemetry(JSON.parse(rawStr), now);
        if (now - parsed.updatedAt < TELEMETRY_MAX_AGE_MS) {
          memorySportSpeedCache = { doc: parsed, expiresAt: now + TELEMETRY_MEM_CACHE_TTL_MS };
          return parsed;
        }
      }
    } catch {}
  }
  const fallback = unified.bundle.sportSpeed;
  memorySportSpeedCache = { doc: fallback, expiresAt: now + 60_000 };
  return fallback;
}

export function buildDefaultTvSpeedTelemetry(now = Date.now()): TvSpeedTelemetryDoc {
  const defaultScores: Record<BenchmarkTvCdnId, number> = {
    vtvdigital: 95,
    fast: 92,
    dethich: 90,
    freem3u: 88,
    vnns: 86,
    vietanhtv: 82,
    hanoiiptv: 78,
    hvt125: 74,
    vmttv: 48,
  };
  const cdnMetrics = {} as Record<BenchmarkTvCdnId, TvCdnSpeedMetric>;
  for (const id of BENCHMARK_TV_CDN_IDS) {
    const sc = defaultScores[id];
    cdnMetrics[id] = {
      id,
      label: DEFAULT_TV_CDN_LABELS[id],
      ok: true,
      streamTtfbMs: 250,
      throughputMbps: 0,
      speedScore: sc,
      tier: sc >= 78 ? 'fast' : sc >= 52 ? 'good' : 'slow',
      checkedAt: now,
    };
  }
  return {
    version: 1,
    measuredBy: 'default',
    updatedAt: now,
    ranking: [...BENCHMARK_TV_CDN_IDS],
    cdnMetrics,
  };
}

export function sanitizeTvSpeedTelemetry(raw: any, now = Date.now()): TvSpeedTelemetryDoc {
  const base = buildDefaultTvSpeedTelemetry(now);
  if (!raw || typeof raw !== 'object') return base;
  const rawMetrics = raw.cdnMetrics && typeof raw.cdnMetrics === 'object' ? raw.cdnMetrics : {};
  const cdnMetrics = {} as Record<BenchmarkTvCdnId, TvCdnSpeedMetric>;

  for (const id of BENCHMARK_TV_CDN_IDS) {
    const m = rawMetrics[id];
    if (!m || typeof m !== 'object') {
      cdnMetrics[id] = base.cdnMetrics[id];
      continue;
    }
    const ok = Boolean(m.ok);
    const streamTtfbMs = Math.max(0, Math.min(30_000, Math.round(Number(m.streamTtfbMs) || 0)));
    const throughputMbps = Math.max(
      0,
      Math.min(1000, Math.round((Number(m.throughputMbps) || 0) * 100) / 100)
    );
    const speedScore = ok
      ? Math.max(1, Math.min(100, Math.round(Number(m.speedScore) || 1)))
      : 0;
    const tier: 'fast' | 'good' | 'slow' | 'down' = !ok
      ? 'down'
      : speedScore >= 78
      ? 'fast'
      : speedScore >= 52
      ? 'good'
      : 'slow';
    cdnMetrics[id] = {
      id,
      label: DEFAULT_TV_CDN_LABELS[id],
      ok,
      streamTtfbMs,
      throughputMbps,
      speedScore,
      tier,
      ...(typeof m.cdnHost === 'string' && m.cdnHost ? { cdnHost: m.cdnHost.slice(0, 80) } : {}),
      ...(typeof m.note === 'string' && m.note ? { note: m.note.slice(0, 120) } : {}),
      checkedAt: Number(m.checkedAt) > 0 ? Number(m.checkedAt) : now,
    };
  }

  const ranking = [...BENCHMARK_TV_CDN_IDS].sort((a, b) => {
    const ma = cdnMetrics[a];
    const mb = cdnMetrics[b];
    if (ma.ok !== mb.ok) return ma.ok ? -1 : 1;
    if (mb.speedScore !== ma.speedScore) return mb.speedScore - ma.speedScore;
    return mb.throughputMbps - ma.throughputMbps;
  });

  const resolvedVmttvUrl =
    typeof raw.resolvedVmttvUrl === 'string' && isSafePublicHttpUrl(raw.resolvedVmttvUrl)
      ? raw.resolvedVmttvUrl.trim()
      : undefined;
  const healthyPlaylists = Array.isArray(raw.healthyPlaylists)
    ? raw.healthyPlaylists.filter((x: any) => typeof x === 'string').slice(0, 12)
    : undefined;

  return {
    version: 1,
    measuredBy: raw.measuredBy === 'note8-vn' ? 'note8-vn' : 'default',
    ...(typeof raw.wanMode === 'string' && raw.wanMode ? { wanMode: raw.wanMode.slice(0, 16) } : {}),
    updatedAt: Number(raw.updatedAt) > 0 ? Number(raw.updatedAt) : now,
    ranking,
    cdnMetrics,
    ...(resolvedVmttvUrl ? { resolvedVmttvUrl } : {}),
    ...(healthyPlaylists ? { healthyPlaylists } : {}),
  };
}

export async function getTvSpeedTelemetry(
  env: any,
  forceRefresh = false
): Promise<TvSpeedTelemetryDoc> {
  const now = Date.now();
  if (!forceRefresh && memoryTvSpeedCache && memoryTvSpeedCache.expiresAt > now) {
    return memoryTvSpeedCache.doc;
  }
  const unified = await loadUnifiedTelemetryBundle(env, forceRefresh);
  if (unified.fromKv) {
    return unified.bundle.tvSpeed;
  }
  const kv = env?.CARHUB_KV;
  if (kv && typeof kv.get === 'function') {
    try {
      const rawStr = await kv.get(TV_SPEED_KV_KEY);
      if (rawStr) {
        const parsed = sanitizeTvSpeedTelemetry(JSON.parse(rawStr), now);
        if (now - parsed.updatedAt < TELEMETRY_MAX_AGE_MS) {
          memoryTvSpeedCache = { doc: parsed, expiresAt: now + TELEMETRY_MEM_CACHE_TTL_MS };
          return parsed;
        }
      }
    } catch {}
  }
  const fallback = unified.bundle.tvSpeed;
  memoryTvSpeedCache = { doc: fallback, expiresAt: now + 60_000 };
  return fallback;
}

export function sanitizeMusicSpeedTelemetry(raw: any, now = Date.now()): MusicSpeedTelemetryDoc {
  if (!raw || typeof raw !== 'object') {
    return {
      ok: true,
      relayConnected: true,
      bestClient: 'IOS_PRODUCER',
      clientRanking: ['IOS_PRODUCER', 'IOS', 'VISIONOS', 'ANDROID_VR'],
      resolveLatencyMs: 120,
      streamTtfbMs: 140,
      throughputMbps: 10.8,
      speedScore: 95,
      updatedAt: now,
    };
  }
  const ok = Boolean(raw.ok);
  return {
    ok,
    relayConnected: Boolean(raw.relayConnected),
    bestClient: typeof raw.bestClient === 'string' && raw.bestClient ? raw.bestClient.slice(0, 32) : 'IOS_PRODUCER',
    clientRanking: Array.isArray(raw.clientRanking)
      ? raw.clientRanking.filter((x: any) => typeof x === 'string').slice(0, 6)
      : ['IOS_PRODUCER'],
    resolveLatencyMs: Math.max(0, Math.min(30_000, Math.round(Number(raw.resolveLatencyMs) || 0))),
    streamTtfbMs: Math.max(0, Math.min(30_000, Math.round(Number(raw.streamTtfbMs) || 0))),
    throughputMbps: Math.max(0, Math.min(1000, Math.round((Number(raw.throughputMbps) || 0) * 100) / 100)),
    speedScore: ok ? Math.max(1, Math.min(100, Math.round(Number(raw.speedScore) || 90))) : 0,
    ...(typeof raw.edgeColo === 'string' && raw.edgeColo ? { edgeColo: raw.edgeColo.slice(0, 16) } : {}),
    cacheHits: Math.max(0, Math.round(Number(raw.cacheHits) || 0)),
    cacheMisses: Math.max(0, Math.round(Number(raw.cacheMisses) || 0)),
    updatedAt: Number(raw.updatedAt) > 0 ? Number(raw.updatedAt) : now,
  };
}

export async function getMusicSpeedTelemetry(
  env: any,
  forceRefresh = false
): Promise<MusicSpeedTelemetryDoc> {
  const now = Date.now();
  if (!forceRefresh && memoryMusicSpeedCache && memoryMusicSpeedCache.expiresAt > now) {
    return memoryMusicSpeedCache.doc;
  }
  const unified = await loadUnifiedTelemetryBundle(env, forceRefresh);
  if (unified.fromKv) {
    return unified.bundle.musicSpeed;
  }
  const kv = env?.CARHUB_KV;
  if (kv && typeof kv.get === 'function') {
    try {
      const rawStr = await kv.get(MUSIC_SPEED_KV_KEY);
      if (rawStr) {
        const parsed = sanitizeMusicSpeedTelemetry(JSON.parse(rawStr), now);
        if (now - parsed.updatedAt < TELEMETRY_MAX_AGE_MS) {
          memoryMusicSpeedCache = { doc: parsed, expiresAt: now + TELEMETRY_MEM_CACHE_TTL_MS };
          return parsed;
        }
      }
    } catch {}
  }
  const fallback = unified.bundle.musicSpeed;
  memoryMusicSpeedCache = { doc: fallback, expiresAt: now + 60_000 };
  return fallback;
}

export async function getAllStreamingTelemetry(env: any, forceRefresh = false) {
  const unified = await loadUnifiedTelemetryBundle(env, forceRefresh);
  if (unified.fromKv) {
    const { movieSpeed, sportSpeed, tvSpeed, musicSpeed } = unified.bundle;
    return { movieSpeed, sportSpeed, tvSpeed, musicSpeed };
  }
  if (forceRefresh) {
    memoryMovieSpeedCache = null;
    memorySportSpeedCache = null;
    memoryTvSpeedCache = null;
    memoryMusicSpeedCache = null;
  }
  const [movieSpeed, sportSpeed, tvSpeed, musicSpeed] = await Promise.all([
    getMovieSpeedTelemetry(env, false),
    getSportSpeedTelemetry(env, false),
    getTvSpeedTelemetry(env, false),
    getMusicSpeedTelemetry(env, false),
  ]);
  return { movieSpeed, sportSpeed, tvSpeed, musicSpeed };
}

const MEMORY_CACHE_TTL_MS = 180_000;
const HEARTBEAT_KV_WRITE_MS = 6 * 3600 * 1000;
const SELF_HEAL_COOLDOWN_MS = 5 * 60 * 1000;
const MAX_SUBREQUESTS_BUDGET = 40;
const TRANSIENT_RETRY_DELAY_MS = 250;
const DEGRADE_STRIKE_THRESHOLD = 2;
const PROBE_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

interface ProbeBudget {
  used: number;
  limit: number;
}

interface SourceCandidateSpec {
  id: ManagedSourceId;
  kind: 'movie' | 'football';
  label: string;
  defaultUrl: string;
  defaultWebUrl: string;
  defaultApiUrl: string;
  probePath: string;
  acceptHeader: string;
  candidates: string[];
  hintRegex?: RegExp;
  verify: (
    text: string,
    finalUrl: string,
    extraHeaders?: Record<string, string>
  ) => {
    ok: boolean;
    url?: string;
    webUrl?: string;
    apiUrl?: string;
    reason?: string;
  };
}

const SKIP_HINT_HOST_PREFIX = /^(?:cdn|static|img|imgts|media|assets|pull|live|ws|wss)\./i;

const PARKING_AND_BLOCK_PATTERNS: RegExp[] = [
  /cf-browser-verification|challenge-platform|just a moment\.\.\.|attention required!\s*\|\s*cloudflare/i,
  /<title[^>]*>\s*cloudflare\s*\|\s*error/i,
  /error code:\s*5\d{2}/i,
  /find the best information|bodis\.com|parkingcrew|sedoparking|hugedomains|afternic|dan\.com/i,
  /domain is for sale|buy this domain|is available for purchase|this domain may be for sale|parking-lander/i,
  /godaddy\.com\/domainsearch|namecheap\.com\/domains/i,
];

export function isParkedOrBlockedHtml(body: string): boolean {
  const sample = body.slice(0, 24_000);
  if (PARKING_AND_BLOCK_PATTERNS.some((re) => re.test(sample))) {
    return true;
  }
  // Minimal white-label Bodis parking template: <html lang="english" data-theme="dark"> with generic domain <title>
  if (/data-theme="dark"[\s\S]{0,400}<title>[a-z0-9.-]+\.[a-z]{2,10}<\/title>/i.test(sample) && body.length < 45_000) {
    if (!sample.includes('__next_f') && !sample.includes('match-')) {
      return true;
    }
  }
  return false;
}

export function extractBrandHintsFromHtml(
  html: string,
  baseOrigin: string,
  hintRegex?: RegExp
): string[] {
  const out: string[] = [];
  const seen = new Set<string>([baseOrigin]);
  const pushOrigin = (raw: string) => {
    try {
      const resolved = new URL(raw, baseOrigin);
      if (resolved.protocol !== 'https:' && resolved.protocol !== 'http:') return;
      const host = resolved.hostname.toLowerCase();
      if (SKIP_HINT_HOST_PREFIX.test(host)) return;
      if (hintRegex && !hintRegex.test(host)) return;
      const origin = `${resolved.protocol}//${resolved.host}`;
      if (!seen.has(origin) && isSafePublicHttpUrl(origin)) {
        seen.add(origin);
        out.push(origin);
      }
    } catch {}
  };

  const canon = html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i)?.[1];
  if (canon) pushOrigin(canon);
  const og = html.match(/<meta[^>]+property=["']og:url["'][^>]+content=["']([^"']+)["']/i)?.[1];
  if (og) pushOrigin(og);

  if (hintRegex) {
    const matches = html.slice(0, 120_000).match(/https?:\/\/[a-z0-9.-]{4,80}/gi) || [];
    for (const u of matches) {
      pushOrigin(u);
      if (out.length >= 6) break;
    }
  }
  return out;
}

function normalizeOriginUrl(raw: string): string {
  try {
    const u = new URL(raw.trim());
    return `${u.protocol}//${u.host}`;
  } catch {
    return raw.trim().replace(/\/+$/, '');
  }
}

function normalizeApiSuffixUrl(raw: string, apiSuffix = '/api'): string {
  try {
    const u = new URL(raw.trim());
    const cleanPath = u.pathname.replace(/\/+$/, '');
    if (cleanPath === apiSuffix || cleanPath.endsWith(apiSuffix)) {
      return `${u.protocol}//${u.host}${cleanPath}`;
    }
    return `${u.protocol}//${u.host}${apiSuffix}`;
  } catch {
    return raw.trim().replace(/\/+$/, '');
  }
}

function extractMetaOrJsRedirect(html: string, currentUrl: string): string | null {
  if (html.length > 20_000) return null;
  const metaMatch = html.match(
    /<meta[^>]+http-equiv=["']refresh["'][^>]+content=["'][^"']*url\s*=\s*([^"'\s>]+)/i
  )?.[1];
  if (metaMatch) {
    try {
      const next = new URL(metaMatch.trim(), currentUrl).toString();
      if (isSafePublicHttpUrl(next) && next !== currentUrl) return next;
    } catch {}
  }
  const jsMatch = html.match(
    /window\.location(?:\.href)?\s*=\s*["'](https?:\/\/[^"']+)["']|location\.replace\(\s*["'](https?:\/\/[^"']+)["']\s*\)/i
  );
  const target = jsMatch?.[1] || jsMatch?.[2];
  if (target && isSafePublicHttpUrl(target) && target !== currentUrl) {
    return target;
  }
  return null;
}

const SOURCE_SPECS: SourceCandidateSpec[] = [
  {
    id: 'kkphim',
    kind: 'movie',
    label: 'KKPhim',
    defaultUrl: 'https://phimapi.com',
    defaultWebUrl: 'https://kkphim.vip',
    defaultApiUrl: 'https://phimapi.com',
    probePath: '/danh-sach/phim-moi-cap-nhat-v3?page=1',
    acceptHeader: 'application/json',
    candidates: [
      'https://phimapi.com',
      'https://phimapi.net',
      'https://phimapi.org',
      'https://phimapi.tv',
    ],
    verify: (text, finalUrl) => {
      try {
        const json = JSON.parse(text);
        const items = Array.isArray(json?.items) ? json.items : [];
        if (items.length > 0 && (json?.status === true || json?.pagination)) {
          const origin = normalizeOriginUrl(finalUrl);
          return { ok: true, url: origin, webUrl: origin, apiUrl: origin };
        }
      } catch {}
      return { ok: false, reason: 'invalid_kkphim_json' };
    },
  },
  {
    id: 'vsmov',
    kind: 'movie',
    label: 'VSMov',
    defaultUrl: 'https://vsmov.com/api',
    defaultWebUrl: 'https://vsmov.com',
    defaultApiUrl: 'https://vsmov.com/api',
    probePath: '/danh-sach/phim-moi-cap-nhat?page=1',
    acceptHeader: 'application/json',
    candidates: [
      'https://vsmov.com/api',
      'https://vsmov.net/api',
      'https://vsmov.tv/api',
      'https://vsmov.co/api',
      'https://vsmov.rest/api',
      'https://vsmov.live/api',
    ],
    verify: (text, finalUrl) => {
      try {
        const json = JSON.parse(text);
        const items = Array.isArray(json?.items) ? json.items : Array.isArray(json?.data?.items) ? json.data.items : [];
        if (items.length > 0) {
          const web = normalizeOriginUrl(finalUrl);
          const api = normalizeApiSuffixUrl(finalUrl, '/api');
          return { ok: true, url: api, webUrl: web, apiUrl: api };
        }
      } catch {}
      return { ok: false, reason: 'invalid_vsmov_json' };
    },
  },
  {
    id: 'cobephim',
    kind: 'movie',
    label: 'CoBePhim',
    defaultUrl: 'https://cobephim.rest',
    defaultWebUrl: 'https://cobephim.rest',
    defaultApiUrl: 'https://egluy2hhb21vaw5ndw9pbmhl.darkbytes.xyz/api/v1',
    probePath: '/',
    acceptHeader: 'text/html,application/xhtml+xml,*/*;q=0.8',
    candidates: [
      'https://cobephim.rest',
      'https://cobephim.live',
      'https://cobephim.net',
      'https://cobephim.tv',
      'https://cobephim.com',
      'https://cobephim.co',
      'https://cobephim.pro',
      'https://cobephim.vip',
      'https://cobephim.top',
      'https://cobephim.club',
      'https://cobephim.org',
      'https://cobephim.xyz',
      'https://cobephim.cc',
      'https://cobephim.online',
      'https://cobephim.site',
      'https://cobephim.me',
      'https://cobephim.one',
      'https://cobephim.icu',
    ],
    hintRegex: /^cobephim[a-z0-9-]*\.[a-z]{2,10}$/i,
    verify: (text, finalUrl) => {
      if (isParkedOrBlockedHtml(text)) return { ok: false, reason: 'parked_or_blocked' };
      const hasFingerprint =
        text.includes('__next_f') &&
        (/cobephim/i.test(text) || text.includes('/the-loai/') || text.includes('/phim/'));
      if (!hasFingerprint) return { ok: false, reason: 'missing_cobephim_fingerprint' };
      const origin = normalizeOriginUrl(finalUrl);
      const apiHint = text.match(/https:\/\/[a-z0-9.-]+\.darkbytes\.xyz\/api\/v1/i)?.[0];
      return {
        ok: true,
        url: origin,
        webUrl: origin,
        ...(apiHint && isSafePublicHttpUrl(apiHint) ? { apiUrl: apiHint } : {}),
      };
    },
  },
  {
    id: 'nguonc',
    kind: 'movie',
    label: 'NguonC',
    defaultUrl: 'https://phim.nguonc.com/api',
    defaultWebUrl: 'https://phim.nguonc.com',
    defaultApiUrl: 'https://phim.nguonc.com/api',
    probePath: '/films/phim-moi-cap-nhat?page=1',
    acceptHeader: 'application/json, text/html, */*',
    candidates: [
      'https://phim.nguonc.com/api',
      'https://nguonc.com/api',
      'https://phim.nguonc.tv/api',
      'https://phim.nguonc.net/api',
      'https://phim.nguonc.co/api',
      'https://phim.nguonc.rest/api',
    ],
    verify: (text, finalUrl) => {
      try {
        const json = JSON.parse(text);
        const items = Array.isArray(json?.items) ? json.items : [];
        if ((json?.status === 'success' || items.length > 0) && items.length > 0) {
          const web = normalizeOriginUrl(finalUrl);
          const api = normalizeApiSuffixUrl(finalUrl, '/api');
          return { ok: true, url: api, webUrl: web, apiUrl: api };
        }
      } catch {}
      return { ok: false, reason: 'invalid_nguonc_json' };
    },
  },
  {
    id: 'khophim',
    kind: 'movie',
    label: 'KhoPhim',
    defaultUrl: 'https://khophim.top',
    defaultWebUrl: 'https://khophim.top',
    defaultApiUrl: 'https://kp.streamhub.solutions/publisher',
    probePath: '/',
    acceptHeader: 'text/html,application/xhtml+xml,*/*;q=0.8',
    candidates: [
      'https://khophim.top',
      'https://khophim.tv',
      'https://khophim.net',
      'https://khophim.com',
      'https://khophim.co',
      'https://khophim.rest',
      'https://khophim.club',
      'https://khophim.vip',
      'https://khophim.live',
      'https://khophim.pro',
    ],
    hintRegex: /^khophim[a-z0-9-]*\.[a-z]{2,10}$/i,
    verify: (text, finalUrl) => {
      if (isParkedOrBlockedHtml(text)) return { ok: false, reason: 'parked_or_blocked' };
      const hasFingerprint =
        text.length > 4000 &&
        (/khophim/i.test(text) || /\/phim\//i.test(text) || /__next_f|danh-muc/i.test(text));
      if (!hasFingerprint) return { ok: false, reason: 'missing_khophim_fingerprint' };
      const origin = normalizeOriginUrl(finalUrl);
      return { ok: true, url: origin, webUrl: origin };
    },
  },
  {
    id: 'cola',
    kind: 'football',
    label: 'Cola TV',
    defaultUrl: 'https://colatvwsi.cc',
    defaultWebUrl: 'https://colatvwsi.cc',
    defaultApiUrl: 'https://api.cltvlv.com',
    probePath: '/',
    acceptHeader: 'text/html,application/xhtml+xml,*/*;q=0.8',
    candidates: [
      'https://colatvwsi.cc',
      'https://colatv14.com',
      'https://colatv.agency',
      'https://colatv.academy',
      'https://cola-tv.cam',
      'https://colatv88.live',
      'https://colatv111.live',
      'https://colatv112.live',
      'https://colatv113.live',
      'https://colatv114.live',
      'https://colatv115.live',
      'https://colatv.live',
      'https://colatv.tv',
      'https://colatv68.live',
    ],
    hintRegex: /^colatv[a-z0-9-]*\.[a-z]{2,10}$/i,
    verify: (text, finalUrl) => {
      if (isParkedOrBlockedHtml(text)) return { ok: false, reason: 'parked_or_blocked' };
      const hasFingerprint =
        text.length > 4000 &&
        /(?:colatv|cola tv)/i.test(text) &&
        /(?:trực tiếp bóng đá|lịch thi đấu|cdn\.colatv|cdn\.admincltv|wp-content)/i.test(text);
      if (!hasFingerprint) return { ok: false, reason: 'missing_cola_fingerprint' };
      const origin = normalizeOriginUrl(finalUrl);
      return { ok: true, url: origin, webUrl: origin };
    },
  },
  {
    id: 'xoiche',
    kind: 'football',
    label: 'Xôi Chè',
    defaultUrl: 'https://xoiche.live',
    defaultWebUrl: 'https://xoiche.live',
    defaultApiUrl: 'https://xoiche.live',
    probePath: '/api/matches/?status=live&page_size=2',
    acceptHeader: 'application/json',
    candidates: [
      'https://xoiche.live',
      'https://xoiche3.live',
      'https://xoiche1.live',
      'https://xoiche2.live',
      'https://xoiche.tv',
      'https://xoiche.xyz',
      'https://xoiche.fit',
      'https://xoiche.ink',
      'https://xoiche.online',
      'https://xoiche.us',
      'https://xoiche.net',
      'https://xoiche.org',
      'https://xoiche.club',
      'https://xoiche.com',
      'https://xoiche.co',
      'https://xoiche.vip',
      'https://xoiche.pro',
      'https://xoiche.rest',
    ],
    hintRegex: /^xoiche[a-z0-9-]*\.[a-z]{2,10}$/i,
    verify: (text, finalUrl) => {
      try {
        const json = JSON.parse(text);
        if (Array.isArray(json?.results) && typeof json?.count === 'number') {
          const origin = normalizeOriginUrl(finalUrl);
          return { ok: true, url: origin, webUrl: origin, apiUrl: origin };
        }
      } catch {}
      return { ok: false, reason: 'invalid_xoiche_json' };
    },
  },
  {
    id: 'gavang',
    kind: 'football',
    label: 'Gà Vàng',
    defaultUrl: 'https://gavango.com',
    defaultWebUrl: 'https://gavango.com',
    defaultApiUrl: 'https://gavango.com',
    probePath: '/',
    acceptHeader: 'text/html,application/xhtml+xml,*/*;q=0.8',
    candidates: [
      'https://gavango.com',
      'https://gavangtv2026b.com',
      'https://gavang69.com',
      'https://gavang.tv',
      'https://gavang.live',
      'https://gavangtv.com',
      'https://gavangtv.live',
      'https://gavang68.com',
      'https://gavang79.com',
      'https://gavang88.com',
      'https://gavang99.com',
      'https://gavanglink.com',
      'https://gavang.co',
    ],
    hintRegex: /^gavang[a-z0-9-]*\.[a-z]{2,10}$/i,
    verify: (text, finalUrl) => {
      if (isParkedOrBlockedHtml(text)) return { ok: false, reason: 'parked_or_blocked' };
      const hasFingerprint =
        text.includes('match-card') ||
        text.includes('bals-home-team-name') ||
        text.includes('baRuntimeStreams') ||
        (/gà vàng|gavang/i.test(text) && text.includes('/truc-tiep/'));
      if (!hasFingerprint) return { ok: false, reason: 'missing_gavang_fingerprint' };
      const origin = normalizeOriginUrl(finalUrl);
      return { ok: true, url: origin, webUrl: origin, apiUrl: origin };
    },
  },
  {
    id: 'xoilac',
    kind: 'football',
    label: 'Xôi Lạc',
    defaultUrl: 'https://xoilaczlz.co',
    defaultWebUrl: 'https://xoilaczlz.co',
    defaultApiUrl: 'https://xoilaczlz.co',
    probePath: '/',
    acceptHeader: 'text/html,application/xhtml+xml,*/*;q=0.8',
    candidates: [
      'https://xoilaczlz.co',
      'https://xoilaczzs.mobi',
      'https://xoilacz.ca',
      'https://xoilacz.co',
      'https://xoilac.tv',
      'https://xoilac1.tv',
      'https://xoilac7.tv',
      'https://xoilac8.tv',
      'https://xoilac68.tv',
      'https://xoilactv.com',
      'https://xoilac.live',
      'https://xoilac.cc',
    ],
    hintRegex: /^xoilac[a-z0-9-]*\.[a-z]{2,10}$/i,
    verify: (text, finalUrl) => {
      if (isParkedOrBlockedHtml(text)) return { ok: false, reason: 'parked_or_blocked' };
      const hasFingerprint =
        text.includes('grid-matches__item-match') ||
        text.includes('grid-match__team--home-name') ||
        (/xôi lạc|xoilac/i.test(text) && text.includes('/truc-tiep/'));
      if (!hasFingerprint) return { ok: false, reason: 'missing_xoilac_fingerprint' };
      const origin = normalizeOriginUrl(finalUrl);
      return { ok: true, url: origin, webUrl: origin, apiUrl: origin };
    },
  },
  {
    id: 'sutbong',
    kind: 'football',
    label: 'Sút Bóng',
    defaultUrl: 'https://sutbongtv.tv',
    defaultWebUrl: 'https://sutbongtv.tv',
    defaultApiUrl: 'https://biz.vnres.co/api/live/livingRoom',
    probePath: '/',
    acceptHeader: 'text/html,application/xhtml+xml,*/*;q=0.8',
    candidates: [
      'https://sutbongtv.tv',
      'https://sutbongtv.ai',
      'https://sutbong.tv',
      'https://sutbongtv.live',
      'https://sutbongtv.net',
      'https://sutbongtv.vip',
      'https://sutbong.live',
      'https://sutbong.net',
      'https://sutbong.co',
    ],
    hintRegex: /^sutbong[a-z0-9-]*\.[a-z]{2,10}$/i,
    verify: (text, finalUrl) => {
      if (isParkedOrBlockedHtml(text)) return { ok: false, reason: 'parked_or_blocked' };
      const hasFingerprint =
        /<div\s+class="match-item\s/i.test(text) ||
        text.includes('blv-item-scl') ||
        (/sport-id=/i.test(text) && text.includes('/truc-tiep/')) ||
        (/sút bóng|sutbong/i.test(text) && text.includes('/truc-tiep/'));
      if (!hasFingerprint) return { ok: false, reason: 'missing_sutbong_fingerprint' };
      const origin = normalizeOriginUrl(finalUrl);
      return { ok: true, url: origin, webUrl: origin };
    },
  },
  {
    id: 'sportxz',
    kind: 'football',
    label: 'SportXZ HD',
    defaultUrl: 'https://sportxz.fun',
    defaultWebUrl: 'https://sportxz.fun',
    defaultApiUrl: 'https://sportxz.fun',
    probePath: '/api/events',
    acceptHeader: 'application/json',
    candidates: [
      'https://sportxz.fun',
      'https://sportxz.bond',
    ],
    hintRegex: /^sportxz[a-z0-9-]*\.[a-z]{2,10}$/i,
    verify: (text, finalUrl) => {
      try {
        const json = JSON.parse(text);
        const list = Array.isArray(json)
          ? json
          : Array.isArray(json?.events)
          ? json.events
          : Array.isArray(json?.events?.events)
          ? json.events.events
          : null;
        if (Array.isArray(list)) {
          const origin = normalizeOriginUrl(finalUrl);
          return { ok: true, url: origin, webUrl: origin, apiUrl: origin };
        }
      } catch {}
      return { ok: false, reason: 'invalid_sportxz_json' };
    },
  },
];

const SPEC_MAP: Record<ManagedSourceId, SourceCandidateSpec> = Object.fromEntries(
  SOURCE_SPECS.map((s) => [s.id, s])
) as Record<ManagedSourceId, SourceCandidateSpec>;

export function buildDefaultRegistry(): SourceRegistryDoc {
  const now = Date.now();
  const sources = {} as Record<ManagedSourceId, SourceEntry>;
  for (const spec of SOURCE_SPECS) {
    sources[spec.id] = {
      id: spec.id,
      kind: spec.kind,
      label: spec.label,
      url: spec.defaultUrl,
      webUrl: spec.defaultWebUrl,
      apiUrl: spec.defaultApiUrl,
      healthy: true,
      status: 200,
      latencyMs: 0,
      checkedAt: 0,
      altUrls: [],
    };
  }
  return {
    version: 1,
    updatedAt: now,
    lastScanAt: 0,
    lastScanMs: 0,
    healthyCount: SOURCE_SPECS.length,
    totalCount: SOURCE_SPECS.length,
    recentChanges: [],
    sources,
  };
}

export function mergeRegistryWithDefaults(raw: unknown): SourceRegistryDoc {
  const base = buildDefaultRegistry();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, any>;
  if (typeof obj.updatedAt === 'number') base.updatedAt = obj.updatedAt;
  if (typeof obj.lastScanAt === 'number') base.lastScanAt = obj.lastScanAt;
  if (typeof obj.lastScanMs === 'number') base.lastScanMs = obj.lastScanMs;
  if (Array.isArray(obj.recentChanges)) {
    base.recentChanges = obj.recentChanges.slice(0, 20);
  }
  if (obj.sources && typeof obj.sources === 'object') {
    for (const spec of SOURCE_SPECS) {
      const saved = obj.sources[spec.id];
      if (!saved || typeof saved !== 'object') continue;
      base.sources[spec.id] = {
        ...base.sources[spec.id],
        url:
          typeof saved.url === 'string' && isSafePublicHttpUrl(saved.url)
            ? saved.url
            : base.sources[spec.id].url,
        webUrl:
          typeof saved.webUrl === 'string' && isSafePublicHttpUrl(saved.webUrl)
            ? saved.webUrl
            : base.sources[spec.id].webUrl,
        apiUrl:
          typeof saved.apiUrl === 'string' && isSafePublicHttpUrl(saved.apiUrl)
            ? saved.apiUrl
            : base.sources[spec.id].apiUrl,
        healthy: typeof saved.healthy === 'boolean' ? saved.healthy : true,
        status: typeof saved.status === 'number' ? saved.status : 200,
        latencyMs: typeof saved.latencyMs === 'number' ? saved.latencyMs : 0,
        checkedAt: typeof saved.checkedAt === 'number' ? saved.checkedAt : 0,
        altUrls: Array.isArray(saved.altUrls)
          ? saved.altUrls.filter((u: unknown) => typeof u === 'string' && isSafePublicHttpUrl(u)).slice(0, 8)
          : [],
        ...(typeof saved.lastError === 'string' ? { lastError: saved.lastError } : {}),
        ...(typeof saved.consecutiveFailures === 'number' && saved.consecutiveFailures > 0
          ? { consecutiveFailures: Math.floor(saved.consecutiveFailures) }
          : {}),
        ...(saved.lastVerifiedBy === 'edge' || saved.lastVerifiedBy === 'residential'
          ? { lastVerifiedBy: saved.lastVerifiedBy }
          : {}),
      };
    }
  }
  const all = Object.values(base.sources);
  base.healthyCount = all.filter((s) => s.healthy).length;
  base.totalCount = all.length;
  return base;
}

// Per-isolate read cache (saves KV read quota + keeps latency <1ms)
let memRegistry: SourceRegistryDoc | null = null;
let memFetchedAt = 0;
const lastSelfHealAt = new Map<string, number>();

export async function getSourceRegistry(env: any, forceFresh = false): Promise<SourceRegistryDoc> {
  const now = Date.now();
  if (!forceFresh && memRegistry && now - memFetchedAt < MEMORY_CACHE_TTL_MS) {
    return memRegistry;
  }
  let parsed: unknown = null;
  if (env?.CARHUB_KV) {
    try {
      const raw = await env.CARHUB_KV.get(SOURCE_REGISTRY_KV_KEY);
      if (raw) parsed = JSON.parse(raw);
    } catch {}
  }
  const merged = mergeRegistryWithDefaults(parsed);
  memRegistry = merged;
  memFetchedAt = now;
  return merged;
}

export function invalidateRegistryCache(): void {
  memRegistry = null;
  memFetchedAt = 0;
}

function buildProbeTargetUrl(candidateBase: string, spec: SourceCandidateSpec): string {
  const clean = candidateBase.trim().replace(/\/+$/, '');
  if (spec.probePath === '/') return `${clean}/`;
  // Avoid double `/api/api/...` when base already includes `/api`
  const apiBase =
    spec.id === 'vsmov' || spec.id === 'nguonc'
      ? normalizeApiSuffixUrl(clean, '/api')
      : clean;
  return `${apiBase}${spec.probePath}`;
}

interface ProbeOutcome {
  ok: boolean;
  status: number;
  latencyMs: number;
  url?: string;
  webUrl?: string;
  apiUrl?: string;
  altUrls: string[];
  error?: string;
}

async function readResponseHead(
  response: Response,
  maxBytes: number
): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const body = response.body;
  if (!body) return { ok: true, text: '' };
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let totalBytes = 0;
  let text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      const remaining = maxBytes - totalBytes;
      if (value.byteLength >= remaining) {
        text += decoder.decode(value.subarray(0, remaining), { stream: false });
        try {
          await reader.cancel();
        } catch {}
        return { ok: true, text };
      }
      totalBytes += value.byteLength;
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return { ok: true, text };
  } catch {
    return { ok: false, error: 'stream_read_error' };
  }
}

function isTransientEdgeFailure(outcome: ProbeOutcome): boolean {
  if (outcome.ok) return false;
  const st = outcome.status || 0;
  if (st === 429 || st === 502 || st === 503 || st === 504 || st === 520 || st === 521 || st === 522 || st === 523 || st === 524 || st === 525 || st === 526 || st === 530) {
    return true;
  }
  const err = (outcome.error || '').toLowerCase();
  return err === 'timeout' || err === 'network_error' || err === 'stream_read_error';
}

async function probeSourceCandidate(
  spec: SourceCandidateSpec,
  candidateBase: string,
  budget: ProbeBudget,
  timeoutMs = 4500,
  retryTransient = false
): Promise<ProbeOutcome> {
  const first = await probeSourceCandidateOnce(spec, candidateBase, budget, timeoutMs);
  if (first.ok || !retryTransient || !isTransientEdgeFailure(first) || budget.used >= budget.limit) {
    return first;
  }
  await new Promise((r) => setTimeout(r, TRANSIENT_RETRY_DELAY_MS));
  const second = await probeSourceCandidateOnce(spec, candidateBase, budget, timeoutMs);
  return second.ok ? second : first;
}

async function probeSourceCandidateOnce(
  spec: SourceCandidateSpec,
  candidateBase: string,
  budget: ProbeBudget,
  timeoutMs = 4500
): Promise<ProbeOutcome> {
  if (budget.used >= budget.limit) {
    return { ok: false, status: 0, latencyMs: 0, altUrls: [], error: 'budget_exhausted' };
  }
  let targetUrl = buildProbeTargetUrl(candidateBase, spec);
  if (!isSafePublicHttpUrl(targetUrl)) {
    return { ok: false, status: 0, latencyMs: 0, altUrls: [], error: 'unsafe_url' };
  }

  const t0 = Date.now();
  let lastStatus = 0;
  try {
    for (let hop = 0; hop < 2; hop++) {
      if (budget.used >= budget.limit) {
        return {
          ok: false,
          status: lastStatus,
          latencyMs: Date.now() - t0,
          altUrls: [],
          error: 'budget_exhausted',
        };
      }
      budget.used += 1;
      const targetOrigin = normalizeOriginUrl(targetUrl);
      const probeHeaders: Record<string, string> = {
        'User-Agent': PROBE_UA,
        Accept: spec.acceptHeader,
        'Accept-Language': 'vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7',
      };
      if (targetOrigin) {
        probeHeaders.Referer = `${targetOrigin}/`;
        probeHeaders.Origin = targetOrigin;
      }
      const { response, finalUrl } = await safeFetchExternal(
        targetUrl,
        {
          headers: probeHeaders,
          signal: AbortSignal.timeout(timeoutMs),
        },
        4
      );
      lastStatus = response.status;
      if (!response.ok) {
        try {
          await response.body?.cancel();
        } catch {}
        return {
          ok: false,
          status: response.status,
          latencyMs: Date.now() - t0,
          altUrls: [],
          error: `HTTP ${response.status}`,
        };
      }

      const maxBytes = spec.acceptHeader.includes('json') ? 384 * 1024 : 768 * 1024;
      const read = spec.acceptHeader.includes('json')
        ? await readTextLimited(response, maxBytes)
        : await readResponseHead(response, maxBytes);
      if (!read.ok) {
        return {
          ok: false,
          status: response.status,
          latencyMs: Date.now() - t0,
          altUrls: [],
          error: read.error,
        };
      }

      const redirectNext = extractMetaOrJsRedirect(read.text, finalUrl || targetUrl);
      if (redirectNext && hop === 0) {
        targetUrl = redirectNext;
        continue;
      }

      const verified = spec.verify(read.text, finalUrl || targetUrl);
      if (!verified.ok) {
        return {
          ok: false,
          status: response.status,
          latencyMs: Date.now() - t0,
          altUrls: [],
          error: verified.reason || 'verification_failed',
        };
      }

      const resolvedOrigin = normalizeOriginUrl(verified.webUrl || verified.url || finalUrl || targetUrl);
      const hints = spec.acceptHeader.includes('html')
        ? extractBrandHintsFromHtml(read.text, resolvedOrigin, spec.hintRegex)
        : [];

      return {
        ok: true,
        status: response.status,
        latencyMs: Date.now() - t0,
        url: verified.url || resolvedOrigin,
        webUrl: verified.webUrl || resolvedOrigin,
        apiUrl: verified.apiUrl,
        altUrls: hints,
      };
    }
  } catch (err: any) {
    return {
      ok: false,
      status: lastStatus,
      latencyMs: Date.now() - t0,
      altUrls: [],
      error: err?.name === 'TimeoutError' || err?.name === 'AbortError' ? 'timeout' : err?.message || 'network_error',
    };
  }

  return {
    ok: false,
    status: lastStatus,
    latencyMs: Date.now() - t0,
    altUrls: [],
    error: 'redirect_limit',
  };
}

function buildOrderedCandidateQueue(spec: SourceCandidateSpec, current: SourceEntry): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (u?: string) => {
    if (!u || !isSafePublicHttpUrl(u)) return;
    const key = u.trim().replace(/\/+$/, '').toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(u.trim().replace(/\/+$/, ''));
    }
  };
  push(current.url);
  for (const h of current.altUrls || []) push(h);
  for (const c of spec.candidates) push(c);
  return out;
}

function sameStringArray(a: string[] = [], b: string[] = []): boolean {
  return a.length === b.length && a.every((v, idx) => v === b[idx]);
}

/** Verify supplementary API endpoints (Cola JSON API & Sút Bóng livingRoom) once per scan. */
async function probeSupplementaryFootballApis(
  nextSources: Record<ManagedSourceId, SourceEntry>,
  budget: ProbeBudget
): Promise<void> {
  if (budget.used + 2 > budget.limit) return;
  const colaEntry = nextSources.cola;
  const sbEntry = nextSources.sutbong;
  const colaDomain = (() => {
    try {
      return new URL(colaEntry.webUrl || colaEntry.url).hostname;
    } catch {
      return 'colatvwsi.cc';
    }
  })();

  budget.used += 2;
  const [colaRes, sbRes] = await Promise.allSettled([
    safeFetchExternal(
      `${(colaEntry.apiUrl || 'https://api.cltvlv.com').replace(/\/+$/, '')}/api/matches`,
      {
        headers: {
          'User-Agent': PROBE_UA,
          'X-Domain': colaDomain,
          Referer: `https://${colaDomain}/`,
          Origin: `https://${colaDomain}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(4500),
      },
      2
    ).then(async ({ response }) => {
      if (!response.ok) return false;
      const r = await readTextLimited(response, 512 * 1024);
      if (!r.ok) return false;
      const j = JSON.parse(r.text);
      return Boolean(j?.code === '0000' || (j?.data && typeof j.data === 'object'));
    }),
    safeFetchExternal(
      sbEntry.apiUrl || 'https://biz.vnres.co/api/live/livingRoom',
      {
        headers: {
          'User-Agent': PROBE_UA,
          Referer: `${(sbEntry.webUrl || sbEntry.url).replace(/\/+$/, '')}/`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(4500),
      },
      2
    ).then(async ({ response }) => {
      if (!response.ok) return false;
      const r = await readTextLimited(response, 512 * 1024);
      if (!r.ok) return false;
      const j = JSON.parse(r.text);
      return Array.isArray(j) || Array.isArray(j?.data);
    }),
  ]);

  if (colaRes.status !== 'fulfilled' || !colaRes.value) {
    colaEntry.lastError = colaEntry.lastError || 'cola_api_unhealthy';
  }
  if (sbRes.status !== 'fulfilled' || !sbRes.value) {
    sbEntry.lastError = sbEntry.lastError || 'sutbong_living_api_unhealthy';
  }
}

/**
 * Quét toàn bộ 10 nguồn Phim & Bóng đá (chống trang parked/lừa đảo), tự dò mirror mới khi nguồn cũ chết,
 * trích xuất sẵn hint tên miền phụ phòng ngừa, và chỉ ghi KV khi có thay đổi hoặc tới chu kỳ heartbeat.
 */
export async function runDomainScan(
  env: any,
  options: { forceWrite?: boolean; singleSource?: ManagedSourceId } = {}
): Promise<ScanResult> {
  const startedAt = Date.now();
  const prev = await getSourceRegistry(env, true);
  const budget: ProbeBudget = { used: 0, limit: MAX_SUBREQUESTS_BUDGET };

  const targetSpecs = options.singleSource
    ? SOURCE_SPECS.filter((s) => s.id === options.singleSource)
    : SOURCE_SPECS;

  const nextSources: Record<ManagedSourceId, SourceEntry> = { ...prev.sources };
  const changed: DomainChangeEvent[] = [];
  const recovered: ManagedSourceId[] = [];
  const degraded: ManagedSourceId[] = [];
  let structuralDiff = false;

  // Read cached/KV Vietnam residential Note 8 telemetry (0 extra KV reads when warm) so
  // Cloudflare datacenter WAF 403/503 blips don't flap or overwrite freshly verified VN sources.
  const RESIDENTIAL_WAF_GRACE_MS = 60 * 60 * 1000;
  let residentialOkIds = new Set<string>();
  try {
    const tel = await loadUnifiedTelemetryBundle(env, false);
    const nowTel = Date.now();
    if (tel.fromKv) {
      const mMetrics = tel.bundle.movieSpeed?.metrics || {};
      for (const [k, m] of Object.entries(mMetrics)) {
        if (m && m.ok && nowTel - (Number(m.checkedAt) || tel.bundle.movieSpeed.updatedAt || 0) < RESIDENTIAL_WAF_GRACE_MS) {
          residentialOkIds.add(k);
        }
      }
      const sMetrics = tel.bundle.sportSpeed?.metrics || {};
      for (const [k, m] of Object.entries(sMetrics)) {
        if (m && m.ok && nowTel - (Number(m.checkedAt) || tel.bundle.sportSpeed.updatedAt || 0) < RESIDENTIAL_WAF_GRACE_MS) {
          residentialOkIds.add(k);
        }
      }
    }
  } catch {}

  // Phase 1: Check all primary endpoints in parallel (with 1 lightweight retry for transient 530/5xx edge blips)
  const primaryOutcomes = await Promise.all(
    targetSpecs.map(async (spec) => {
      const current = prev.sources[spec.id];
      const res = await probeSourceCandidate(spec, current.url, budget, 4500, true);
      return { spec, current, res };
    })
  );

  // Phase 2: For any failed primary, walk ordered backup/candidate mirrors inside remaining budget
  for (const { spec, current, res } of primaryOutcomes) {
    const isEdgeWafStatus = res.status === 403 || res.status === 503 || (res.status >= 520 && res.status <= 530);
    const recentlyVerifiedResidential =
      !options.forceWrite &&
      current.healthy &&
      isEdgeWafStatus &&
      (residentialOkIds.has(spec.id) ||
        (current.lastVerifiedBy === 'residential' &&
          startedAt - (current.checkedAt || 0) < RESIDENTIAL_WAF_GRACE_MS));

    let best = res;
    if (!best.ok && !recentlyVerifiedResidential) {
      const candidates = buildOrderedCandidateQueue(spec, current).slice(1);
      for (let i = 0; i < candidates.length && budget.used < budget.limit; i += 2) {
        const batch = candidates.slice(i, i + 2);
        const results = await Promise.all(
          batch.map((c) => probeSourceCandidate(spec, c, budget, 4000, false))
        );
        const hit = results.find((r) => r.ok);
        if (hit) {
          best = hit;
          break;
        }
      }
    }

    const now = Date.now();
    if (!best.ok && recentlyVerifiedResidential) {
      // Edge POP hit datacenter WAF 403/503 while Note 8 VN residential fiber verified this exact URL live.
      // Keep current entry healthy & avoid unnecessary mirror flip-flop or KV write burn.
      nextSources[spec.id] = {
        ...current,
        healthy: true,
        lastError: undefined,
        consecutiveFailures: 0,
      };
      continue;
    }
    if (best.ok && best.url) {
      const mergedAlts = Array.from(
        new Set([...(best.altUrls || []), ...(current.altUrls || [])])
      )
        .filter((u) => normalizeOriginUrl(u) !== normalizeOriginUrl(best.url!))
        .slice(0, 6);

      if (best.url !== current.url) {
        const ev: DomainChangeEvent = {
          id: spec.id,
          label: spec.label,
          from: current.url,
          to: best.url,
          at: now,
        };
        changed.push(ev);
        structuralDiff = true;
      }
      if (!current.healthy || (current.consecutiveFailures || 0) > 0) {
        if (!current.healthy) {
          recovered.push(spec.id);
        }
        structuralDiff = true;
      }
      if (!sameStringArray(mergedAlts, current.altUrls || [])) {
        structuralDiff = true;
      }

      nextSources[spec.id] = {
        id: spec.id,
        kind: spec.kind,
        label: spec.label,
        url: best.url,
        webUrl: best.webUrl || normalizeOriginUrl(best.url),
        apiUrl: best.apiUrl || current.apiUrl || spec.defaultApiUrl,
        healthy: true,
        status: best.status || 200,
        latencyMs: best.latencyMs,
        checkedAt: now,
        altUrls: mergedAlts,
        lastVerifiedBy: 'edge',
      };
    } else {
      const nextFailures = (current.consecutiveFailures || 0) + 1;
      const transientGrace =
        current.healthy &&
        isTransientEdgeFailure(best) &&
        nextFailures < DEGRADE_STRIKE_THRESHOLD;

      if (transientGrace) {
        // First transient Cloudflare POP blip (e.g. HTTP 530 / 502 / timeout): keep source healthy
        // until a second consecutive scan confirms real downtime; persist strike count in KV.
        structuralDiff = true;
        nextSources[spec.id] = {
          ...current,
          healthy: true,
          status: best.status || current.status || 200,
          latencyMs: best.latencyMs || current.latencyMs,
          checkedAt: now,
          lastError: best.error || 'transient_error',
          consecutiveFailures: nextFailures,
        };
      } else {
        if (current.healthy) {
          degraded.push(spec.id);
          structuralDiff = true;
        } else if (nextFailures !== current.consecutiveFailures) {
          structuralDiff = true;
        }
        nextSources[spec.id] = {
          ...current,
          healthy: false,
          status: best.status || 0,
          latencyMs: best.latencyMs,
          checkedAt: now,
          lastError: best.error || 'unreachable',
          consecutiveFailures: nextFailures,
        };
      }
    }
  }

  if (!options.singleSource) {
    await probeSupplementaryFootballApis(nextSources, budget);
  }

  const now = Date.now();
  const allEntries = Object.values(nextSources);
  const nextDoc: SourceRegistryDoc = {
    version: 1,
    updatedAt: structuralDiff || options.forceWrite ? now : prev.updatedAt || now,
    lastScanAt: now,
    lastScanMs: now - startedAt,
    healthyCount: allEntries.filter((s) => s.healthy).length,
    totalCount: allEntries.length,
    recentChanges: [...changed.reverse(), ...(prev.recentChanges || [])].slice(0, 20),
    sources: nextSources,
  };

  let kvWritten = false;
  const needsHeartbeat = !prev.lastScanAt || now - prev.updatedAt >= HEARTBEAT_KV_WRITE_MS;
  if (env?.CARHUB_KV && (structuralDiff || needsHeartbeat || options.forceWrite)) {
    try {
      await env.CARHUB_KV.put(SOURCE_REGISTRY_KV_KEY, JSON.stringify(nextDoc));
      kvWritten = true;
    } catch {}
  }

  memRegistry = nextDoc;
  memFetchedAt = now;

  return {
    registry: nextDoc,
    changed,
    recovered,
    degraded,
    kvWritten,
    subrequestsUsed: budget.used,
  };
}

/**
 * Tự cứu hộ tức thời 1 nguồn nếu gặp lỗi ở runtime (giữa các chu kỳ Cron 30 phút),
 * giới hạn cooldown 5 phút/nguồn chống bão request đồng thời.
 */
export async function selfHealSingleSource(
  env: any,
  sourceId: ManagedSourceId
): Promise<SourceEntry | null> {
  const now = Date.now();
  const prevAttempt = lastSelfHealAt.get(sourceId) || 0;
  if (now - prevAttempt < SELF_HEAL_COOLDOWN_MS) {
    return null;
  }
  lastSelfHealAt.set(sourceId, now);

  try {
    const res = await runDomainScan(env, { singleSource: sourceId, forceWrite: true });
    return res.registry.sources[sourceId] || null;
  } catch {
    return null;
  }
}

export async function applyResidentialDomainDiscoveries(
  env: any,
  discoveredRaw: any
): Promise<ScanResult | null> {
  if (!discoveredRaw || typeof discoveredRaw !== 'object') return null;
  const cached = await getSourceRegistry(env, false);
  const mightModify = SOURCE_SPECS.some((spec) => {
    const d = discoveredRaw[spec.id];
    if (!d || typeof d !== 'object' || !d.ok) return false;
    const url =
      typeof d.url === 'string' && isSafePublicHttpUrl(d.url) ? d.url.trim().replace(/\/+$/, '') : '';
    if (!url) return false;
    const cur = cached.sources[spec.id];
    const apiUrl =
      typeof d.apiUrl === 'string' && isSafePublicHttpUrl(d.apiUrl)
        ? d.apiUrl.trim().replace(/\/+$/, '')
        : cur.apiUrl;
    return (
      url !== cur.url ||
      apiUrl !== cur.apiUrl ||
      !cur.healthy ||
      (cur.consecutiveFailures || 0) > 0 ||
      (cur.status !== 200 && cur.status !== 0)
    );
  });
  if (!mightModify) return null;

  const prev = await getSourceRegistry(env, true);
  const nextSources: Record<ManagedSourceId, SourceEntry> = { ...prev.sources };
  const changed: DomainChangeEvent[] = [];
  const recovered: ManagedSourceId[] = [];
  const now = Date.now();
  let modified = false;

  for (const spec of SOURCE_SPECS) {
    const d = discoveredRaw[spec.id];
    if (!d || typeof d !== 'object' || !d.ok) continue;
    const url = typeof d.url === 'string' && isSafePublicHttpUrl(d.url) ? d.url.trim().replace(/\/+$/, '') : '';
    if (!url) continue;
    const webUrl =
      typeof d.webUrl === 'string' && isSafePublicHttpUrl(d.webUrl)
        ? d.webUrl.trim().replace(/\/+$/, '')
        : url;
    const cur = prev.sources[spec.id];
    const apiUrl =
      typeof d.apiUrl === 'string' && isSafePublicHttpUrl(d.apiUrl)
        ? d.apiUrl.trim().replace(/\/+$/, '')
        : cur.apiUrl;
    const altUrls = Array.isArray(d.altUrls)
      ? d.altUrls.filter((x: any) => typeof x === 'string' && isSafePublicHttpUrl(x)).slice(0, 6)
      : cur.altUrls || [];

    // Promote residential discovery whenever current Edge entry was unhealthy (e.g. datacenter 403/530)
    // OR the official domain redirected/migrated to a new verified origin!
    const urlChanged = url !== cur.url;
    const apiChanged = apiUrl !== cur.apiUrl;
    const wasUnhealthy = !cur.healthy;
    const hadStaleEdgeError = (cur.consecutiveFailures || 0) > 0 || (cur.status !== 200 && cur.status !== 0);
    if (urlChanged || apiChanged || wasUnhealthy || hadStaleEdgeError) {
      if (urlChanged || apiChanged) {
        changed.push({
          id: spec.id,
          label: spec.label,
          from: urlChanged ? cur.url : cur.apiUrl,
          to: urlChanged ? url : apiUrl,
          at: now,
        });
      }
      if (wasUnhealthy) {
        recovered.push(spec.id);
      }
      nextSources[spec.id] = {
        ...cur,
        url,
        webUrl,
        apiUrl,
        healthy: true,
        status: 200,
        latencyMs: Math.max(1, Math.min(15_000, Math.round(Number(d.latencyMs) || cur.latencyMs || 250))),
        checkedAt: now,
        altUrls: Array.from(new Set([...altUrls, ...(cur.altUrls || [])])).slice(0, 6),
        consecutiveFailures: 0,
        lastError: undefined,
        lastVerifiedBy: 'residential',
      };
      modified = true;
    }
  }

  if (!modified) return null;

  const allEntries = Object.values(nextSources);
  const nextDoc: SourceRegistryDoc = {
    ...prev,
    updatedAt: now,
    lastScanAt: now,
    healthyCount: allEntries.filter((s) => s.healthy).length,
    totalCount: allEntries.length,
    recentChanges: [...changed.reverse(), ...(prev.recentChanges || [])].slice(0, 20),
    sources: nextSources,
  };

  let kvWritten = false;
  if (env?.CARHUB_KV && typeof env.CARHUB_KV.put === 'function') {
    try {
      await env.CARHUB_KV.put(SOURCE_REGISTRY_KV_KEY, JSON.stringify(nextDoc));
      kvWritten = true;
    } catch {}
  }
  memRegistry = nextDoc;
  memFetchedAt = now;
  return {
    registry: nextDoc,
    changed,
    recovered,
    degraded: [],
    kvWritten,
    subrequestsUsed: 0,
  };
}

function buildTelemetryStructuralSignature(b: UnifiedStreamingTelemetryBundle): string {
  const movieSig = BENCHMARK_MOVIE_SOURCE_IDS.map((id) => {
    const m = b.movieSpeed.metrics[id];
    return `${id}:${m?.ok ? 1 : 0}:${m?.tier || 'x'}`;
  }).join(',');
  const sportSig = BENCHMARK_SPORT_SOURCE_IDS.map((id) => {
    const m = b.sportSpeed.metrics[id];
    return `${id}:${m?.ok ? 1 : 0}:${m?.tier || 'x'}`;
  }).join(',');
  const tvSig = BENCHMARK_TV_CDN_IDS.map((id) => {
    const m = b.tvSpeed.cdnMetrics[id];
    return `${id}:${m?.ok ? 1 : 0}:${m?.tier || 'x'}`;
  }).join(',');
  return [
    b.movieSpeed.ranking.slice(0, 3).join('>'),
    movieSig,
    b.sportSpeed.ranking.slice(0, 3).join('>'),
    sportSig,
    b.tvSpeed.ranking.slice(0, 3).join('>'),
    tvSig,
    b.tvSpeed.resolvedVmttvUrl || '',
    `${b.musicSpeed.ok ? 1 : 0}:${b.musicSpeed.relayConnected ? 1 : 0}:${b.musicSpeed.bestClient}`,
  ].join('|');
}

function hasLargeTopScoreDrift(
  prev: UnifiedStreamingTelemetryBundle,
  next: UnifiedStreamingTelemetryBundle
): boolean {
  for (const id of BENCHMARK_MOVIE_SOURCE_IDS) {
    const a = prev.movieSpeed.metrics[id]?.speedScore ?? 0;
    const b = next.movieSpeed.metrics[id]?.speedScore ?? 0;
    if (Math.abs(a - b) >= 12) return true;
  }
  for (const id of BENCHMARK_SPORT_SOURCE_IDS) {
    const a = prev.sportSpeed.metrics[id]?.speedScore ?? 0;
    const b = next.sportSpeed.metrics[id]?.speedScore ?? 0;
    if (Math.abs(a - b) >= 12) return true;
  }
  return false;
}

export async function saveUnifiedTelemetry(env: any, rawPayload: any) {
  const now = Date.now();
  const kv = env?.CARHUB_KV;
  const hasFullFourDomains = Boolean(
    rawPayload?.sportSpeed &&
      typeof rawPayload.sportSpeed === 'object' &&
      rawPayload?.tvSpeed &&
      typeof rawPayload.tvSpeed === 'object' &&
      rawPayload?.musicSpeed &&
      typeof rawPayload.musicSpeed === 'object'
  );
  // For partial payloads, refresh from KV (and seed from legacy keys if bundle not migrated yet)
  // so partial updates never clobber or mask fresh legacy domain telemetry!
  const existing = await loadUnifiedTelemetryBundle(env, !hasFullFourDomains);
  let prevBundle = existing.bundle;
  if (!existing.fromKv && !hasFullFourDomains) {
    const seeded = await getAllStreamingTelemetry(env, true);
    prevBundle = {
      version: 1,
      updatedAt: now,
      ...seeded,
    };
  }
  const persistedBaseline = memoryLastPersistedBundle || prevBundle;

  const movieRaw =
    rawPayload?.movieSpeed && typeof rawPayload.movieSpeed === 'object'
      ? rawPayload.movieSpeed
      : rawPayload;
  const movieSpeed = sanitizeMovieSpeedTelemetry(
    { ...movieRaw, measuredBy: 'note8-vn', updatedAt: now },
    now
  );

  const sportSpeed =
    rawPayload?.sportSpeed && typeof rawPayload.sportSpeed === 'object'
      ? sanitizeSportSpeedTelemetry(
          { ...rawPayload.sportSpeed, measuredBy: 'note8-vn', updatedAt: now },
          now
        )
      : isFreshDocTimestamp(prevBundle.sportSpeed?.updatedAt, now)
      ? prevBundle.sportSpeed
      : buildDefaultSportSpeedTelemetry(now);

  const tvSpeed =
    rawPayload?.tvSpeed && typeof rawPayload.tvSpeed === 'object'
      ? sanitizeTvSpeedTelemetry(
          { ...rawPayload.tvSpeed, measuredBy: 'note8-vn', updatedAt: now },
          now
        )
      : isFreshDocTimestamp(prevBundle.tvSpeed?.updatedAt, now)
      ? prevBundle.tvSpeed
      : buildDefaultTvSpeedTelemetry(now);

  const musicSpeed =
    rawPayload?.musicSpeed && typeof rawPayload.musicSpeed === 'object'
      ? sanitizeMusicSpeedTelemetry({ ...rawPayload.musicSpeed, updatedAt: now }, now)
      : isFreshDocTimestamp(prevBundle.musicSpeed?.updatedAt, now)
      ? prevBundle.musicSpeed
      : sanitizeMusicSpeedTelemetry(null, now);

  const nextBundle: UnifiedStreamingTelemetryBundle = {
    version: 1,
    updatedAt: now,
    movieSpeed,
    sportSpeed,
    tvSpeed,
    musicSpeed,
  };

  const forceWrite = Boolean(rawPayload?.forceWrite);
  const structuralChanged =
    !existing.fromKv ||
    buildTelemetryStructuralSignature(persistedBaseline) !==
      buildTelemetryStructuralSignature(nextBundle) ||
    hasLargeTopScoreDrift(persistedBaseline, nextBundle);
  const heartbeatDue =
    !existing.fromKv || now - persistedBaseline.updatedAt >= TELEMETRY_HEARTBEAT_KV_WRITE_MS;
  const shouldWriteKv = forceWrite || structuralChanged || heartbeatDue;

  let kvWritten = false;
  if (shouldWriteKv && kv && typeof kv.put === 'function') {
    // Single atomic KV write (1 operation instead of 4 separate KV.put calls!)
    await kv.put(UNIFIED_TELEMETRY_KV_KEY, JSON.stringify(nextBundle));
    memoryLastPersistedBundle = nextBundle;
    kvWritten = true;
  }

  cacheTelemetryDocsInMemory(
    kvWritten
      ? nextBundle
      : {
          ...nextBundle,
          updatedAt: existing.fromKv ? persistedBaseline.updatedAt : now,
        },
    existing.fromKv || kvWritten,
    TELEMETRY_MEM_CACHE_TTL_MS,
    now
  );

  let domainHeal: ScanResult | null = null;
  if (rawPayload?.discoveredDomains && typeof rawPayload.discoveredDomains === 'object') {
    domainHeal = await applyResidentialDomainDiscoveries(env, rawPayload.discoveredDomains);
  }

  return {
    movieSpeed,
    sportSpeed: rawPayload?.sportSpeed ? sportSpeed : undefined,
    tvSpeed: rawPayload?.tvSpeed ? tvSpeed : undefined,
    musicSpeed: rawPayload?.musicSpeed ? musicSpeed : undefined,
    domainHeal,
    kvWritten,
  };
}

export function getPublicRegistryView(
  doc: SourceRegistryDoc,
  movieSpeed?: MovieSpeedTelemetryDoc,
  extraTelemetry?: {
    sportSpeed?: SportSpeedTelemetryDoc;
    tvSpeed?: TvSpeedTelemetryDoc;
    musicSpeed?: MusicSpeedTelemetryDoc;
  }
) {
  const cleanSources: Record<string, any> = {};
  for (const spec of SOURCE_SPECS) {
    const s = doc.sources[spec.id];
    const sp =
      movieSpeed?.metrics?.[spec.id as BenchmarkMovieSourceId] ||
      extraTelemetry?.sportSpeed?.metrics?.[spec.id as BenchmarkSportSourceId];
    cleanSources[spec.id] = {
      id: s.id,
      kind: s.kind,
      label: s.label,
      url: s.url,
      webUrl: s.webUrl,
      apiUrl: s.apiUrl,
      healthy: s.healthy,
      status: s.status,
      latencyMs: s.latencyMs,
      checkedAt: s.checkedAt,
      ...(sp
        ? {
            speedScore: sp.speedScore,
            throughputMbps: sp.throughputMbps,
            streamTtfbMs: sp.streamTtfbMs,
            speedTier: sp.tier,
          }
        : {}),
    };
  }
  return {
    version: doc.version,
    updatedAt: doc.updatedAt,
    lastScanAt: doc.lastScanAt,
    lastScanMs: doc.lastScanMs,
    healthyCount: doc.healthyCount,
    totalCount: doc.totalCount,
    recentChanges: doc.recentChanges || [],
    sources: cleanSources,
    ...(movieSpeed ? { movieSpeed } : {}),
    ...(extraTelemetry?.sportSpeed ? { sportSpeed: extraTelemetry.sportSpeed } : {}),
    ...(extraTelemetry?.tvSpeed ? { tvSpeed: extraTelemetry.tvSpeed } : {}),
    ...(extraTelemetry?.musicSpeed ? { musicSpeed: extraTelemetry.musicSpeed } : {}),
  };
}

export function buildSourceEntriesForFallback(
  entry: SourceEntry,
  extraDefaults: string[] = []
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (u?: string) => {
    if (!u || !isSafePublicHttpUrl(u)) return;
    const slash = u.trim().replace(/\/+$/, '') + '/';
    if (!seen.has(slash)) {
      seen.add(slash);
      out.push(slash);
    }
  };
  add(entry.url);
  for (const h of entry.altUrls || []) add(h);
  for (const d of extraDefaults) add(d);
  return out;
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const s1 = String(a || '');
  const s2 = String(b || '');
  const len = Math.max(s1.length, s2.length);
  let diff = s1.length ^ s2.length;
  for (let i = 0; i < len; i++) {
    diff |= (s1.charCodeAt(i) || 0) ^ (s2.charCodeAt(i) || 0);
  }
  return diff === 0;
}

export function hasValidScannerKey(request: Request, env: any): boolean {
  const secret = String(env?.SCANNER_KEY || '').trim();
  if (!secret) return false;
  const headerKey = (request.headers.get('X-Scanner-Key') || '').trim();
  if (headerKey && timingSafeEqualStr(headerKey, secret)) return true;
  const auth = (request.headers.get('Authorization') || '').trim();
  if (auth.toLowerCase().startsWith('bearer ')) {
    const token = auth.slice(7).trim();
    if (token && timingSafeEqualStr(token, secret)) return true;
  }
  return false;
}

export async function withSourceSelfHeal<T>(
  env: any,
  sourceId: ManagedSourceId,
  fn: (entry: SourceEntry, registry: SourceRegistryDoc) => Promise<T>
): Promise<T> {
  const reg = await getSourceRegistry(env);
  const current = reg.sources[sourceId];
  try {
    return await fn(current, reg);
  } catch (err) {
    const healed = await selfHealSingleSource(env, sourceId);
    if (
      healed &&
      healed.healthy &&
      (healed.url !== current.url || healed.webUrl !== current.webUrl || healed.apiUrl !== current.apiUrl)
    ) {
      const freshReg = await getSourceRegistry(env, true);
      return await fn(healed, freshReg);
    }
    throw err;
  }
}

export function getSourceSpec(id: ManagedSourceId): SourceCandidateSpec {
  return SPEC_MAP[id];
}
