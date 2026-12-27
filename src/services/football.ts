import {
  FootballMatch,
  FootballMatchesResponse,
  FootballSourceId,
  FootballStreamOption,
} from '../types';

export const FOOTBALL_SOURCES: Array<{
  id: 'all' | FootballSourceId;
  label: string;
  shortLabel: string;
}> = [
  { id: 'all', label: 'Tất cả 7 nguồn', shortLabel: 'Tất cả' },
  { id: 'cola', label: 'Cola TV', shortLabel: 'Cola TV' },
  { id: 'xoiche', label: 'Xôi Chè', shortLabel: 'Xôi Chè' },
  { id: 'gavang', label: 'Gà Vàng', shortLabel: 'Gà Vàng' },
  { id: 'xoilac', label: 'Xôi Lạc', shortLabel: 'Xôi Lạc' },
  { id: 'sutbong', label: 'Sút Bóng', shortLabel: 'Sút Bóng' },
  { id: 'sportxz', label: 'SportXZ HD', shortLabel: 'SportXZ' },
  { id: 'fast', label: 'Quốc tế FAST', shortLabel: 'FAST 24/7' },
];

const memoryCache = new Map<string, { ts: number; data: FootballMatchesResponse }>();
const CACHE_TTL_MS = 25_000;

export async function fetchFootballMatches(
  source: 'all' | FootballSourceId = 'all',
  signal?: AbortSignal,
  forceRefresh = false
): Promise<{ data: FootballMatchesResponse | null; error?: string }> {
  const key = source;
  if (!forceRefresh) {
    const hit = memoryCache.get(key);
    if (hit && Date.now() - hit.ts < CACHE_TTL_MS) {
      return { data: hit.data };
    }
  }

  try {
    const params = new URLSearchParams({ action: 'matches', source });
    if (forceRefresh) params.set('refresh', '1');
    const res = await fetch(`/api/football?${params.toString()}`, {
      signal,
      cache: forceRefresh ? 'no-store' : 'default',
    });
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) {
      return { data: null, error: 'Máy chủ không trả về dữ liệu lịch thi đấu hợp lệ.' };
    }
    const json = (await res.json()) as FootballMatchesResponse;
    if (!res.ok || !Array.isArray(json?.matches)) {
      return {
        data: null,
        error: json?.error || 'Không tải được danh sách trận đấu trực tiếp.',
      };
    }
    memoryCache.set(key, { ts: Date.now(), data: json });
    return { data: json };
  } catch (err: any) {
    if (signal?.aborted) return { data: null };
    return {
      data: null,
      error: err?.message || 'Mất kết nối mạng khi tải danh sách trận đấu.',
    };
  }
}

export async function resolveFootballStreams(
  match: FootballMatch,
  signal?: AbortSignal
): Promise<{ streams: FootballStreamOption[]; error?: string }> {
  try {
    const params = new URLSearchParams({
      action: 'streams',
      source: match.source,
      id: match.watchId,
    });
    const res = await fetch(`/api/football?${params.toString()}`, {
      signal,
      cache: 'no-store',
    });
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json')) {
      return {
        streams: match.streams || [],
        error: match.streams?.length ? undefined : 'Không giải mã được luồng phát trận đấu.',
      };
    }
    const json = await res.json();
    const fresh: FootballStreamOption[] = Array.isArray(json?.streams) ? json.streams : [];
    const merged = mergeUniqueStreams(fresh, match.streams || []);
    if (merged.length === 0) {
      return {
        streams: [],
        error:
          json?.error ||
          'Trận đấu chưa lên sóng hoặc BLV chưa mở luồng — hãy thử nguồn khác.',
      };
    }
    return { streams: merged };
  } catch (err: any) {
    if (signal?.aborted) return { streams: [] };
    if (match.streams && match.streams.length > 0) {
      return { streams: match.streams };
    }
    return {
      streams: [],
      error: err?.message || 'Lỗi mạng khi lấy luồng phát trực tiếp.',
    };
  }
}

function mergeUniqueStreams(
  primary: FootballStreamOption[],
  secondary: FootballStreamOption[]
): FootballStreamOption[] {
  const seen = new Set<string>();
  const out: FootballStreamOption[] = [];
  for (const s of [...primary, ...secondary]) {
    if (!s?.url || seen.has(s.url)) continue;
    seen.add(s.url);
    out.push(s);
  }
  return out;
}

export function getFootballSourceBadge(source: FootballSourceId, isLight: boolean): string {
  if (source === 'cola') {
    return isLight
      ? 'bg-rose-50 border-rose-300 text-rose-700'
      : 'bg-rose-500/20 border-rose-400/40 text-rose-200';
  }
  if (source === 'xoiche') {
    return isLight
      ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
      : 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200';
  }
  if (source === 'gavang') {
    return isLight
      ? 'bg-amber-50 border-amber-300 text-amber-800'
      : 'bg-amber-500/20 border-amber-400/40 text-amber-200';
  }
  if (source === 'sutbong') {
    return isLight
      ? 'bg-orange-50 border-orange-300 text-orange-800'
      : 'bg-orange-500/20 border-orange-400/40 text-orange-200';
  }
  if (source === 'sportxz') {
    return isLight
      ? 'bg-teal-50 border-teal-300 text-teal-800'
      : 'bg-teal-500/20 border-teal-400/40 text-teal-200';
  }
  if (source === 'fast') {
    return isLight
      ? 'bg-violet-50 border-violet-300 text-violet-800'
      : 'bg-violet-500/20 border-violet-400/40 text-violet-200';
  }
  return isLight
    ? 'bg-sky-50 border-sky-300 text-sky-800'
    : 'bg-sky-500/20 border-sky-400/40 text-sky-200';
}
