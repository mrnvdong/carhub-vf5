// Cloudflare Pages Function: /api/football
// Live Football Streaming Engine 5 nguồn BLV Tiếng Việt chuẩn CarPlay / VF5:
// 1. Cola TV   (https://colatv111.live -> https://api.cltvlv.com) — BLV Việt + Official HD, Direct CORS HLS
// 2. Xôi Chè   (https://xoiche.live/api/matches/)                 — BLV Việt + Tỷ số & Phút trực tiếp, Direct CORS HLS
// 3. Gà Vàng   (https://gavang69.com -> /v2/match-streams)        — BLV Việt đa CDN Alibaba/Tencent (qua Proxy Referer)
// 4. Xôi Lạc   (https://xoilacz.ca -> list_stream -> urlStream)   — BLV Việt, embed iPhone Safari UA -> .m3u8 đã ký (qua Proxy Referer)
// 5. Sút Bóng  (https://sutbongtv.tv + biz.vnres.co livingRoom)   — BLV Việt, pull.niues.live Direct CORS HLS

import {
  buildGlobalFastFootballMatches,
  resolveGlobalFastFootballStreams,
} from '../_lib/freeGlobalSports';
import {
  buildTrustedJsonHeaders,
  isSafePublicHttpUrl,
  isTrustedAppRequest,
  readTextLimited,
  safeFetchExternal,
} from '../_lib/security';
import {
  buildSourceEntriesForFallback,
  getSourceRegistry,
  getSportSpeedTelemetry,
  withSourceSelfHeal,
  type BenchmarkSportSourceId,
  type SourceEntry,
  type SportSpeedTelemetryDoc,
} from '../_lib/sourceScanner';

export type FootballSourceId =
  | 'cola'
  | 'xoiche'
  | 'gavang'
  | 'xoilac'
  | 'sutbong'
  | 'sportxz'
  | 'fast';

const FOOTBALL_SOURCE_IDS: FootballSourceId[] = [
  'cola',
  'xoiche',
  'gavang',
  'xoilac',
  'sutbong',
  'sportxz',
  'fast',
];
const BLV_SOURCE_IDS: Array<Exclude<FootballSourceId, 'fast'>> = [
  'cola',
  'xoiche',
  'gavang',
  'xoilac',
  'sutbong',
  'sportxz',
];

interface FootballStreamOption {
  id: string;
  label: string;
  url: string;
  proxyUrl: string;
  referer?: string;
  needsProxy: boolean;
  isHls: boolean;
  isDash?: boolean;
  clearKey?: string;
  cdn?: string;
}

interface FootballMatch {
  id: string;
  source: FootballSourceId;
  sourceLabel: string;
  watchId: string;
  homeTeam: string;
  awayTeam: string;
  homeLogo: string;
  awayLogo: string;
  homeScore: number | null;
  awayScore: number | null;
  league: string;
  kickoffTime: string;
  kickoffTs: number;
  matchMinute: string;
  isLive: boolean;
  isHot: boolean;
  blvNames: string[];
  streamCount: number;
  streams?: FootballStreamOption[];
}

const DEFAULT_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const COLA_DOMAIN = 'colatvwsi.cc';
const COLA_API_BASE = 'https://api.cltvlv.com';
const XOICHE_BASE = 'https://xoiche.live';
const GAVANG_ENTRY = 'https://gavango.com/';
const XOILAC_ENTRIES = ['https://xoilaczlz.co/', 'https://xoilacz.ca/'];
const SUTBONG_ENTRIES = ['https://sutbongtv.tv/', 'https://sutbong.tv/'];
const SUTBONG_LIVING_API = 'https://biz.vnres.co/api/live/livingRoom';

function entryHostname(entry: SourceEntry, fallbackHost: string): string {
  try {
    return new URL(entry.webUrl || entry.url).hostname || fallbackHost;
  } catch {
    return fallbackHost;
  }
}

function entryOrigin(entry: SourceEntry, fallbackOrigin: string): string {
  return (entry.webUrl || entry.url || fallbackOrigin).replace(/\/+$/, '');
}

function resolveWatchTargetUrl(watchRef: string, baseOrigin: string, forceNewOrigin = false): string {
  const raw = watchRef.trim();
  if (!/^https?:\/\//i.test(raw)) {
    return `${baseOrigin.replace(/\/+$/, '')}/${raw.replace(/^\/+/, '')}`;
  }
  if (forceNewOrigin) {
    try {
      const p = new URL(raw).pathname;
      return `${baseOrigin.replace(/\/+$/, '')}${p}`;
    } catch {}
  }
  return raw;
}

// iPhone Safari UA: embed Xôi Lạc trả thẳng .m3u8 đã ký thay vì .flv (token gắn với UA này)
const IOS_SAFARI_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

function decodeEntities(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanLogoUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const lastHttps = trimmed.lastIndexOf('https://');
  const candidate = lastHttps > 0 ? trimmed.slice(lastHttps) : trimmed;
  return isSafePublicHttpUrl(candidate) ? candidate : '';
}

function buildProxyUrl(targetUrl: string, referer?: string, ua?: string): string {
  const params = new URLSearchParams();
  params.set('action', 'proxy');
  params.set('url', targetUrl);
  if (referer && isSafePublicHttpUrl(referer)) params.set('ref', referer);
  if (ua) params.set('ua', ua);
  return `/api/tv?${params.toString()}`;
}

function formatVnEpoch(epochSec: number): string {
  if (!Number.isFinite(epochSec) || epochSec <= 0) return '';
  try {
    const vnMs = epochSec * 1000 + 7 * 3600 * 1000;
    const d = new Date(vnMs);
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mm = String(d.getUTCMinutes()).padStart(2, '0');
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const mo = String(d.getUTCMonth() + 1).padStart(2, '0');
    return `${hh}:${mm} • ${dd}/${mo}`;
  } catch {
    return '';
  }
}

function formatVnIso(iso: string): { label: string; ts: number } {
  if (!iso) return { label: '', ts: 0 };
  const parsedMs = Date.parse(iso);
  if (Number.isFinite(parsedMs) && parsedMs > 0) {
    const sec = Math.floor(parsedMs / 1000);
    return { label: formatVnEpoch(sec), ts: sec };
  }
  const m = iso.match(/\d{4}-(\d{2})-(\d{2})T(\d{2}:\d{2})/);
  if (m) {
    return { label: `${m[3]} • ${m[2]}/${m[1]}`, ts: 0 };
  }
  return { label: '', ts: 0 };
}

function formatBlvLabel(rawName: string, fallback: string): string {
  const clean = rawName.trim() || fallback;
  return /^blv\b/i.test(clean) ? clean : `BLV ${clean}`;
}

function makeStreamOption(
  idx: number,
  prefix: string,
  label: string,
  url: string,
  referer: string | undefined,
  needsProxy: boolean,
  cdn?: string,
  ua: string = DEFAULT_UA
): FootballStreamOption | null {
  const trimmed = url.trim();
  if (!isSafePublicHttpUrl(trimmed)) return null;
  const isHls = /\.m3u8(\?|$)/i.test(trimmed);
  if (!isHls) return null;
  return {
    id: `${prefix}_${idx}`,
    label,
    url: trimmed,
    proxyUrl: buildProxyUrl(trimmed, referer, ua),
    referer,
    needsProxy,
    isHls: true,
    cdn,
  };
}

/** Thử lần lượt từng entry (mirror) cho tới khi lấy được HTML hợp lệ. */
async function fetchFromEntries(
  entries: string[],
  headers: Record<string, string>,
  timeoutMs: number,
  limitBytes: number
): Promise<{ text: string; origin: string }> {
  let lastErr: unknown = null;
  for (const entry of entries) {
    try {
      const { response, finalUrl } = await safeFetchExternal(
        entry,
        { headers, signal: AbortSignal.timeout(timeoutMs) },
        5
      );
      if (!response.ok) {
        try {
          await response.body?.cancel();
        } catch {}
        lastErr = new Error(`HTTP ${response.status}`);
        continue;
      }
      const read = await readTextLimited(response, limitBytes);
      if (!read.ok) {
        lastErr = new Error(read.error);
        continue;
      }
      return { text: read.text, origin: new URL(finalUrl || entry).origin };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Upstream unavailable');
}

/** Dò origin đang hoạt động (theo redirect) của danh sách entry; mặc định entry đầu tiên. */
async function resolveEntryOrigin(entries: string[], timeoutMs: number): Promise<string> {
  for (const entry of entries) {
    try {
      const { response, finalUrl } = await safeFetchExternal(
        entry,
        { headers: { 'User-Agent': DEFAULT_UA }, signal: AbortSignal.timeout(timeoutMs) },
        5
      );
      const ok = response.ok;
      try {
        await response.body?.cancel();
      } catch {}
      if (ok) return new URL(finalUrl || entry).origin;
    } catch {}
  }
  return new URL(entries[0]).origin;
}

function dedupeStreams(list: FootballStreamOption[]): FootballStreamOption[] {
  const seen = new Set<string>();
  const out: FootballStreamOption[] = [];
  for (const s of list) {
    if (!s.url || seen.has(s.url)) continue;
    seen.add(s.url);
    out.push(s);
  }
  return out;
}

// =========================================================================
// 1. COLA TV (dynamic X-Domain + API Base từ KV Registry)
// =========================================================================
function colaHeaders(domain: string = COLA_DOMAIN): Record<string, string> {
  return {
    'User-Agent': DEFAULT_UA,
    'X-Domain': domain,
    Referer: `https://${domain}/`,
    Origin: `https://${domain}`,
    Accept: 'application/json',
  };
}

function extractColaStreams(obj: any, domain: string = COLA_DOMAIN): { blvNames: string[]; streams: FootballStreamOption[] } {
  const blvNames: string[] = [];
  const streams: FootballStreamOption[] = [];
  const ref = `https://${domain}/`;
  let idx = 0;

  const anchors = Array.isArray(obj?.anchorAppointmentVoList) ? obj.anchorAppointmentVoList : [];
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i];
    const nick = String(a?.nickName || '').trim() || `BLV ${i + 1}`;
    const blvLabel = formatBlvLabel(nick, `BLV ${i + 1}`);
    blvNames.push(blvLabel);

    const hls2 = String(a?.playStreamAddress2 || '').trim();
    const s1 = makeStreamOption(++idx, 'cola', `${blvLabel} (HLS)`, hls2, ref, false, 'Cola');
    if (s1) streams.push(s1);

    if (Array.isArray(a?.servers)) {
      for (let j = 0; j < a.servers.length; j++) {
        const sUrl = String(a.servers[j] || '').trim();
        const sExtra = makeStreamOption(
          ++idx,
          'cola',
          `${blvLabel} (CDN ${j + 2})`,
          sUrl,
          ref,
          false,
          'Cola CDN'
        );
        if (sExtra) streams.push(sExtra);
      }
    }
  }

  const official = String(obj?.video_url || obj?.videoUrl || '').trim();
  const sOff = makeStreamOption(++idx, 'cola', 'Cola HD (Gốc)', official, ref, false, 'Official');
  if (sOff) streams.push(sOff);

  return {
    blvNames: Array.from(new Set(blvNames)),
    streams: dedupeStreams(streams),
  };
}

async function fetchColaMatches(entry?: SourceEntry): Promise<FootballMatch[]> {
  const colaDomain = entry ? entryHostname(entry, COLA_DOMAIN) : COLA_DOMAIN;
  const colaApiBase = (entry?.apiUrl || COLA_API_BASE).replace(/\/+$/, '');
  const { response } = await safeFetchExternal(
    `${colaApiBase}/api/matches`,
    { headers: colaHeaders(colaDomain), signal: AbortSignal.timeout(7000) },
    3
  );
  if (!response.ok) throw new Error(`Cola HTTP ${response.status}`);
  const read = await readTextLimited(response, 2 * 1024 * 1024);
  if (!read.ok) throw new Error(read.error);
  const root = JSON.parse(read.text);
  const dataObj = root?.data && typeof root.data === 'object' ? root.data : {};

  const out: FootballMatch[] = [];
  for (const [slug, val] of Object.entries<any>(dataObj)) {
    if (!val || typeof val !== 'object') continue;
    const sportId = Number(val.sportId || 1);
    if (sportId === 2) continue; // Tập trung Bóng đá

    const matchStatus = Number(val.matchStatus || 1);
    const isLive = matchStatus === 2;
    const matchTimeSec = Number(val.matchTime || 0);
    const homeTeam = String(val.homeTeamName || '').trim() || slug;
    const awayTeam = String(val.awayTeamName || '').trim() || '';
    if (!homeTeam || !awayTeam) continue;

    const hScore = Array.isArray(val.homeScore) && typeof val.homeScore[0] === 'number' ? val.homeScore[0] : null;
    const aScore = Array.isArray(val.awayScore) && typeof val.awayScore[0] === 'number' ? val.awayScore[0] : null;
    const { blvNames, streams } = extractColaStreams(val, colaDomain);

    out.push({
      id: `cola:${slug}`,
      source: 'cola',
      sourceLabel: 'Cola TV',
      watchId: slug,
      homeTeam,
      awayTeam,
      homeLogo: cleanLogoUrl(val.homeTeamLogo),
      awayLogo: cleanLogoUrl(val.awayTeamLogo),
      homeScore: isLive ? hScore : null,
      awayScore: isLive ? aScore : null,
      league: String(val.competitionName || '').trim() || 'Bóng đá',
      kickoffTime: formatVnEpoch(matchTimeSec),
      kickoffTs: matchTimeSec,
      matchMinute: isLive ? 'Đang đấu' : '',
      isLive,
      isHot: blvNames.length > 0,
      blvNames,
      streamCount: Math.max(streams.length, blvNames.length),
      streams: streams.length > 0 ? streams : undefined,
    });
  }
  return out;
}

async function resolveColaStreams(slug: string, entry?: SourceEntry): Promise<FootballStreamOption[]> {
  if (!/^[a-z0-9._-]+$/i.test(slug)) return [];
  const colaDomain = entry ? entryHostname(entry, COLA_DOMAIN) : COLA_DOMAIN;
  const colaApiBase = (entry?.apiUrl || COLA_API_BASE).replace(/\/+$/, '');
  try {
    const { response } = await safeFetchExternal(
      `${colaApiBase}/api/match/${encodeURIComponent(slug)}`,
      { headers: colaHeaders(colaDomain), signal: AbortSignal.timeout(7000) },
      3
    );
    if (response.ok) {
      const read = await readTextLimited(response, 512 * 1024);
      if (read.ok) {
        const root = JSON.parse(read.text);
        const obj = root?.match || root?.data || root;
        const { streams } = extractColaStreams(obj, colaDomain);
        if (streams.length > 0) return streams;
      }
    }
  } catch {}
  const list = await fetchColaMatches(entry).catch(() => []);
  return list.find((m) => m.watchId === slug)?.streams || [];
}

// =========================================================================
// 2. XÔI CHÈ TV (dynamic Base từ KV Registry)
// =========================================================================
function parseXoiCheResults(rawJson: string, baseOrigin: string = XOICHE_BASE): FootballMatch[] {
  const root = JSON.parse(rawJson);
  const results = Array.isArray(root?.results) ? root.results : [];
  const ref = `${baseOrigin.replace(/\/+$/, '')}/`;
  const out: FootballMatch[] = [];

  for (const obj of results) {
    const slug = String(obj?.slug || '').trim();
    if (!slug) continue;

    const sportSlug = String(obj?.sport_slug || obj?.sport?.slug || 'football').toLowerCase();
    if (sportSlug && sportSlug !== 'football' && sportSlug !== 'soccer') continue;

    const homeTeam = String(obj?.home_team_name || obj?.home_team?.name || '').trim();
    const awayTeam = String(obj?.away_team_name || obj?.away_team?.name || '').trim();
    if (!homeTeam || !awayTeam) continue;

    const isLive = String(obj?.status || '').toLowerCase() === 'live';
    const isHot = Boolean(obj?.is_hot);
    const { label: kickoffTime, ts: kickoffTs } = formatVnIso(String(obj?.start_time || ''));
    const matchMinute = isLive ? String(obj?.match_time || '').trim() || 'Đang đấu' : '';
    const homeScore = isLive && typeof obj?.home_score === 'number' ? obj.home_score : null;
    const awayScore = isLive && typeof obj?.away_score === 'number' ? obj.away_score : null;

    const blvNames: string[] = [];
    const streams: FootballStreamOption[] = [];
    let idx = 0;

    const commStreams = Array.isArray(obj?.commentator_streams) ? obj.commentator_streams : [];
    for (let i = 0; i < commStreams.length; i++) {
      const cs = commStreams[i];
      const comm = cs?.commentator || {};
      const blv = formatBlvLabel(String(comm?.name || ''), `BLV ${i + 1}`);
      blvNames.push(blv);

      const u1 = String(cs?.stream_url || comm?.stream_url || '').trim();
      const s1 = makeStreamOption(++idx, 'xc', `${blv} (HLS)`, u1, ref, false, 'Xôi Chè');
      if (s1) streams.push(s1);

      const u2 = String(cs?.backup_stream_url || comm?.backup_stream_url || '').trim();
      const s2 = makeStreamOption(++idx, 'xc', `${blv} (Dự phòng)`, u2, ref, false, 'Backup');
      if (s2) streams.push(s2);
    }

    const top1 = String(obj?.primary_stream_url || '').trim();
    const sTop1 = makeStreamOption(++idx, 'xc', 'Xôi Chè (Chính)', top1, ref, false, 'Xôi Chè');
    if (sTop1) streams.push(sTop1);

    const top2 = String(obj?.backup_stream_url || '').trim();
    const sTop2 = makeStreamOption(++idx, 'xc', 'Xôi Chè (Dự phòng)', top2, ref, false, 'Backup');
    if (sTop2) streams.push(sTop2);

    const uniqueStreams = dedupeStreams(streams);

    out.push({
      id: `xoiche:${slug}`,
      source: 'xoiche',
      sourceLabel: 'Xôi Chè',
      watchId: slug,
      homeTeam,
      awayTeam,
      homeLogo: cleanLogoUrl(obj?.home_team_logo || obj?.home_team?.logo),
      awayLogo: cleanLogoUrl(obj?.away_team_logo || obj?.away_team?.logo),
      homeScore,
      awayScore,
      league: String(obj?.tournament_name || obj?.tournament?.name || '').trim() || 'Bóng đá',
      kickoffTime,
      kickoffTs,
      matchMinute,
      isLive,
      isHot,
      blvNames: Array.from(new Set(blvNames)),
      streamCount: Math.max(uniqueStreams.length, blvNames.length),
      streams: uniqueStreams.length > 0 ? uniqueStreams : undefined,
    });
  }
  return out;
}

async function fetchXoiCheMatches(entry?: SourceEntry): Promise<FootballMatch[]> {
  const base = entry ? entryOrigin(entry, XOICHE_BASE) : XOICHE_BASE;
  const headers = { 'User-Agent': DEFAULT_UA, Referer: `${base}/`, Accept: 'application/json' };
  const [liveRes, schedRes] = await Promise.allSettled([
    safeFetchExternal(
      `${base}/api/matches/?status=live&has_commentator=true&page_size=60&ordering=smart`,
      { headers, signal: AbortSignal.timeout(7000) },
      3
    ),
    safeFetchExternal(
      `${base}/api/matches/?status=scheduled&has_commentator=true&page_size=60&ordering=smart`,
      { headers, signal: AbortSignal.timeout(7000) },
      3
    ),
  ]);

  let parsedAny = false;
  const merged = new Map<string, FootballMatch>();
  for (const res of [liveRes, schedRes]) {
    if (res.status !== 'fulfilled' || !res.value.response.ok) continue;
    const read = await readTextLimited(res.value.response, 1024 * 1024);
    if (!read.ok) continue;
    try {
      for (const m of parseXoiCheResults(read.text, base)) {
        if (!merged.has(m.id)) merged.set(m.id, m);
      }
      parsedAny = true;
    } catch {}
  }
  if (!parsedAny) throw new Error('XoiChe unreachable or invalid JSON');
  return Array.from(merged.values());
}

async function resolveXoiCheStreams(slug: string, entry?: SourceEntry): Promise<FootballStreamOption[]> {
  if (!/^[a-z0-9._-]+$/i.test(slug)) return [];
  const base = entry ? entryOrigin(entry, XOICHE_BASE) : XOICHE_BASE;
  const all = await fetchXoiCheMatches(entry).catch(() => []);
  const found = all.find((m) => m.watchId === slug);
  if (found?.streams && found.streams.length > 0) return found.streams;

  // Fallback SSR watch page
  try {
    const { response } = await safeFetchExternal(
      `${base}/truc-tiep/${encodeURIComponent(slug)}`,
      { headers: { 'User-Agent': DEFAULT_UA, Referer: `${base}/` }, signal: AbortSignal.timeout(7000) },
      3
    );
    if (!response.ok) return [];
    const read = await readTextLimited(response, 1024 * 1024);
    if (!read.ok) return [];
    const unescaped = read.text.replace(/\\u002F/gi, '/').replace(/\\\//g, '/').replace(/\\u0026/gi, '&');
    const matches = unescaped.match(/https?:\/\/[^\s"'<>\\]+\.m3u8(?:\?[^\s"'<>\\]*)?/gi) || [];
    const out: FootballStreamOption[] = [];
    let idx = 0;
    for (const u of matches) {
      if (/tvc-|\/ads?\//i.test(u)) continue;
      const opt = makeStreamOption(++idx, 'xc', `Xôi Chè #${idx}`, u, `${base}/`, false, 'Xôi Chè');
      if (opt) out.push(opt);
    }
    return dedupeStreams(out);
  } catch {
    return [];
  }
}

// =========================================================================
// 3. GÀ VÀNG TV (dynamic mirrors từ KV Registry + /v2/match-streams)
// =========================================================================
async function fetchGaVangMatches(entry?: SourceEntry): Promise<FootballMatch[]> {
  const entries = entry ? buildSourceEntriesForFallback(entry, [GAVANG_ENTRY]) : [GAVANG_ENTRY];
  const { text: html, origin } = await fetchFromEntries(
    entries,
    { 'User-Agent': DEFAULT_UA, Accept: 'text/html' },
    7500,
    2.5 * 1024 * 1024
  );
  if (!html.includes('match-card') && !/gà vàng|gavang/i.test(html)) {
    throw new Error('GaVang domain mismatch or parked');
  }

  const cardRegex = /<div[^>]+class="[^"]*\bmatch-card\b[^"]*"/g;
  const starts: number[] = [];
  let m: RegExpExecArray | null;
  while ((m = cardRegex.exec(html)) !== null) {
    starts.push(m.index);
  }

  const seen = new Set<string>();
  const raw: FootballMatch[] = [];

  for (let i = 0; i < starts.length; i++) {
    const start = starts[i];
    const end = i + 1 < starts.length ? Math.min(starts[i + 1], start + 7000) : Math.min(html.length, start + 7000);
    const block = html.slice(start, end);

    const hrefRaw = block.match(/href="((?:https?:\/\/[^"]+)?\/(?:truc-tiep|basketball)\/[^"]+)"/)?.[1]?.trim();
    if (!hrefRaw) continue;
    let path = hrefRaw;
    try {
      if (/^https?:\/\//i.test(hrefRaw)) path = new URL(hrefRaw).pathname;
    } catch {}
    if (!path.startsWith('/truc-tiep/')) continue; // Chỉ bóng đá
    if (seen.has(path)) continue;
    seen.add(path);

    const streamerIds = block.match(/data-streamer-ids="([^"]*)"/)?.[1] || '';
    const streamerCount = (streamerIds.match(/[0-9a-fA-F]{20,}/g) || []).length;

    const headChunk = block.slice(0, 380);
    const hasLiveClass = headChunk.includes('bals-live-match');
    const livePillHidden = /bals-live-pill[^>]*style="[^"]*display\s*:\s*none/i.test(block);
    const isLive = hasLiveClass && !livePillHidden;

    const accent = (block.match(/data-accent="([^"]+)"/)?.[1] || '').toLowerCase();
    const isHot = accent === 'featured' || accent === 'hot';

    const homeTeam = decodeEntities(block.match(/bals-home-team-name[^>]*>([\s\S]*?)<\/div>/)?.[1] || '');
    const awayTeam = decodeEntities(block.match(/bals-away-team-name[^>]*>([\s\S]*?)<\/div>/)?.[1] || '');
    if (!homeTeam || !awayTeam) continue;

    const league = decodeEntities(block.match(/bals-competition-name[^>]*>([^<]+)</)?.[1] || '') || 'Bóng đá';
    const matchTimeTs = Number(block.match(/data-match-time="(\d+)"/)?.[1] || 0);
    let kickoffTime = matchTimeTs > 0 ? formatVnEpoch(matchTimeTs) : '';
    if (!kickoffTime) {
      const tm = block.match(
        /bals-match-time[^>]*>[\s\S]*?<span>\s*([0-9]{1,2}:[0-9]{2})\s*<\/span>[\s\S]*?<span>\s*([0-9]{1,2}\/[0-9]{1,2})\s*<\/span>/
      );
      if (tm) kickoffTime = `${tm[1]} • ${tm[2]}`;
    }

    const statusName = decodeEntities(block.match(/bals-status-name[^>]*>([^<]+)</)?.[1] || '');
    const elapsed = decodeEntities(block.match(/bals-elapsed-time[^>]*>([^<]+)</)?.[1] || '');
    const matchMinute =
      isLive && statusName && statusName.toUpperCase() !== 'NS'
        ? elapsed && elapsed !== '-'
          ? `${statusName} ${elapsed}`
          : statusName
        : isLive
        ? 'Đang đấu'
        : '';

    const homeScoreRaw = decodeEntities(block.match(/bals-home-score[^>]*>([^<]+)</)?.[1] || '');
    const awayScoreRaw = decodeEntities(block.match(/bals-away-score[^>]*>([^<]+)</)?.[1] || '');
    const homeScore = isLive && /^\d+$/.test(homeScoreRaw) ? Number(homeScoreRaw) : null;
    const awayScore = isLive && /^\d+$/.test(awayScoreRaw) ? Number(awayScoreRaw) : null;

    const logos = Array.from(
      block.matchAll(/(https?:\/\/static\.sportsfeed\.pro\/football\/team\/[^\s"'<>]+)/g),
      (x) => x[1]
    );
    const homeLogo = cleanLogoUrl(logos[0] || '');
    const awayLogo = cleanLogoUrl(logos[1] || '');

    raw.push({
      id: `gavang:${path}`,
      source: 'gavang',
      sourceLabel: 'Gà Vàng',
      watchId: `${origin}${path}`,
      homeTeam,
      awayTeam,
      homeLogo,
      awayLogo,
      homeScore,
      awayScore,
      league,
      kickoffTime,
      kickoffTs: matchTimeTs,
      matchMinute,
      isLive,
      isHot,
      blvNames: streamerCount > 0 ? [`${streamerCount} BLV`] : [],
      streamCount: streamerCount,
    });
  }

  const withStreamers = raw.filter((x) => x.streamCount > 0);
  return withStreamers.length > 0 ? withStreamers : raw;
}

async function resolveGaVangStreams(
  watchRef: string,
  entry?: SourceEntry,
  forceNewOrigin = false
): Promise<FootballStreamOption[]> {
  const entries = entry ? buildSourceEntriesForFallback(entry, [GAVANG_ENTRY]) : [GAVANG_ENTRY];
  const fallbackBase = entry ? entryOrigin(entry, GAVANG_ENTRY) : GAVANG_ENTRY;
  let watchUrl = resolveWatchTargetUrl(watchRef, fallbackBase, forceNewOrigin);
  if (!/^https?:\/\//i.test(watchUrl)) {
    const origin = await resolveEntryOrigin(entries, 6000);
    watchUrl = `${origin}/${watchUrl.replace(/^\/+/, '')}`;
  }
  if (!isSafePublicHttpUrl(watchUrl)) return [];
  try {
    if (!new URL(watchUrl).pathname.startsWith('/truc-tiep/')) return [];
  } catch {
    return [];
  }

  const { response, finalUrl } = await safeFetchExternal(
    watchUrl,
    { headers: { 'User-Agent': DEFAULT_UA, Accept: 'text/html' }, signal: AbortSignal.timeout(7500) },
    5
  );
  if (!response.ok) throw new Error(`GaVang watch HTTP ${response.status}`);
  const read = await readTextLimited(response, 1.5 * 1024 * 1024);
  if (!read.ok) return [];
  const watchHtml = read.text;
  const activeOrigin = new URL(finalUrl || watchUrl).origin;

  const out: FootballStreamOption[] = [];
  let idx = 0;

  // Engine v2: window.baRuntimeStreams (`cfg = {"api":...}, own =`)
  const cfgMatch = watchHtml.match(/\bcfg\s*=\s*(\{"api"\s*:[\s\S]*?\})\s*,\s*own\s*=/);
  if (cfgMatch?.[1]) {
    try {
      const cfg = JSON.parse(cfgMatch[1]);
      const apiBase = String(cfg?.api || '').trim().replace(/\/+$/, '');
      const matchUuid = String(cfg?.match || '').trim();
      if (apiBase && matchUuid && isSafePublicHttpUrl(apiBase)) {
        const sport = String(cfg?.sport || 'football').trim() || 'football';
        const brand = String(cfg?.b || new URL(activeOrigin).hostname).trim();
        const apiUrl = `${apiBase}/v2/match-streams?match=${encodeURIComponent(matchUuid)}&sport=${encodeURIComponent(sport)}&b=${encodeURIComponent(brand)}`;
        const { response: apiRes } = await safeFetchExternal(
          apiUrl,
          {
            headers: {
              'User-Agent': DEFAULT_UA,
              Referer: `${activeOrigin}/`,
              Origin: activeOrigin,
              Accept: 'application/json',
            },
            signal: AbortSignal.timeout(6500),
          },
          3
        );
        if (apiRes.ok) {
          const apiRead = await readTextLimited(apiRes, 512 * 1024);
          if (apiRead.ok) {
            const apiJson = JSON.parse(apiRead.text);
            const sources = Array.isArray(apiJson?.sources) ? apiJson.sources : [];
            const hosts = (Array.isArray(cfg?.hosts) ? cfg.hosts : [])
              .filter((h: any) => h?.host)
              .sort((a: any, b: any) => {
                // Trên Cloudflare Edge: Tencent CDN mở 200 OK ổn định còn Alibaba thường chặn IP datacenter (403)
                const aScore = (String(a?.provider || '').toLowerCase() === 'tencent' ? 1000 : 0) + Number(a?.weight || 1);
                const bScore = (String(b?.provider || '').toLowerCase() === 'tencent' ? 1000 : 0) + Number(b?.weight || 1);
                return bScore - aScore;
              });
            const playerOrigin =
              typeof cfg?.player === 'string' && isSafePublicHttpUrl(cfg.player)
                ? new URL(cfg.player).origin
                : activeOrigin;
            const streamRef = `${playerOrigin}/`;

            for (let i = 0; i < sources.length; i++) {
              const s = sources[i];
              const rawName = String(s?.name || '').trim() || `Server ${i + 1}`;
              const prefix = s?.kind === 'video' ? `HD ${rawName}` : formatBlvLabel(rawName, `BLV ${i + 1}`);
              const directHls = String(s?.hls || '').trim();
              if (directHls && isSafePublicHttpUrl(directHls)) {
                const opt = makeStreamOption(++idx, 'gv', `${prefix} (HLS)`, directHls, streamRef, true, 'Gà Vàng');
                if (opt) out.push(opt);
              } else if (s?.streamId) {
                const streamId = String(s.streamId).trim();
                const suffix = String(s?.suffix || '');
                for (const h of hosts) {
                  const hPath = String(h.path || '/live').trim() || '/live';
                  const effSuffix = suffix || String(h.renditionSuffix || '');
                  const cdn = String(h.provider || '').trim();
                  const cdnLabel = cdn ? cdn.charAt(0).toUpperCase() + cdn.slice(1) : 'CDN';
                  const m3u8Url = `https://${h.host}${hPath}/${streamId}${effSuffix}.m3u8`;
                  const opt = makeStreamOption(
                    ++idx,
                    'gv',
                    `${prefix} (${cdnLabel})`,
                    m3u8Url,
                    streamRef,
                    true,
                    cdnLabel
                  );
                  if (opt) out.push(opt);
                }
              }
            }
          }
        }
      }
    } catch {}
  }

  if (out.length > 0) return dedupeStreams(out);

  // Fallback SSR commentator cards
  const cardTags = watchHtml.match(/<div[^>]+class="[^"]*\bcommentator-card\b[^"]*"[^>]*>/g) || [];
  const fallbackRef = `${activeOrigin}/`;
  for (let i = 0; i < cardTags.length; i++) {
    const tag = cardTags[i];
    const blv = formatBlvLabel(decodeEntities(tag.match(/data-stream-name="([^"]+)"/)?.[1] || ''), `Server ${i + 1}`);
    const cdn = tag.match(/data-cdn="([^"]+)"/)?.[1]?.trim() || '';
    const hlsUrl = tag.match(/data-stream-url="([^"]+)"/)?.[1]?.trim() || '';
    const opt = makeStreamOption(
      ++idx,
      'gv',
      `${blv}${cdn ? ` (${cdn})` : ''}`,
      hlsUrl,
      fallbackRef,
      true,
      cdn || 'Gà Vàng'
    );
    if (opt) out.push(opt);
  }

  // Fallback URL-encoded hls=
  if (out.length === 0) {
    const encMatches = watchHtml.matchAll(/hls=(https?%3A%2F%2F[^&"'<>\\]+)/gi);
    for (const em of encMatches) {
      try {
        const decoded = decodeURIComponent(em[1]);
        const opt = makeStreamOption(++idx, 'gv', `Gà Vàng HLS #${idx}`, decoded, fallbackRef, true, 'Gà Vàng');
        if (opt) out.push(opt);
      } catch {}
    }
  }

  return dedupeStreams(out);
}

// =========================================================================
// 4. XÔI LẠC TV (dynamic mirrors từ KV Registry -> list_stream -> .m3u8)
// =========================================================================
async function fetchXoiLacMatches(entry?: SourceEntry): Promise<FootballMatch[]> {
  const entries = entry ? buildSourceEntriesForFallback(entry, XOILAC_ENTRIES) : XOILAC_ENTRIES;
  const { text: html, origin } = await fetchFromEntries(
    entries,
    { 'User-Agent': DEFAULT_UA, Accept: 'text/html' },
    7000,
    2 * 1024 * 1024
  );
  if (!html.includes('grid-matches__item-match') && !/xôi lạc|xoilac/i.test(html)) {
    throw new Error('XoiLac domain mismatch or parked');
  }

  const blockRegex = /<div[^>]+class="[^"]*grid-matches__item-match[^"]*"/g;
  const starts: number[] = [];
  let m: RegExpExecArray | null;
  while ((m = blockRegex.exec(html)) !== null) {
    starts.push(m.index);
  }

  const seen = new Set<string>();
  const out: FootballMatch[] = [];

  for (let i = 0; i < starts.length; i++) {
    const start = starts[i];
    const end = i + 1 < starts.length ? Math.min(starts[i + 1], start + 6000) : Math.min(html.length, start + 6000);
    const block = html.slice(start, end);

    const href = block.match(/href="(\/truc-tiep\/[^"]+)"/)?.[1]?.trim();
    if (!href || href.includes('/link/') || seen.has(href)) continue;
    const sport = (block.match(/data-sport="([^"]+)"/)?.[1] || 'football').toLowerCase();
    if (sport !== 'football') continue;
    seen.add(href);

    const statusCode = Number(block.match(/data-status="(\d+)"/)?.[1] || 1);
    const isLive = statusCode >= 2 && statusCode <= 7;
    const isHot = block.match(/data-hot="(\d+)"/)?.[1] === '1';

    const homeTeam = decodeEntities(block.match(/grid-match__team--home-name">([^<]+)</)?.[1] || '');
    const awayTeam = decodeEntities(block.match(/grid-match__team--away-name">([^<]+)</)?.[1] || '');
    if (!homeTeam || !awayTeam) continue;

    const league =
      decodeEntities(block.match(/class="grid-match__league"[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>/)?.[1] || '') ||
      'Bóng đá';
    const kickoffTs = Number(block.match(/data-runtime="(\d+)"/)?.[1] || 0);
    const kickoffRaw = decodeEntities(block.match(/class="grid-match__date">([^<]+)</)?.[1] || '');
    const kickoffTime = kickoffTs > 0 ? formatVnEpoch(kickoffTs) : kickoffRaw;

    const homeLogo = cleanLogoUrl(
      block.match(/team-logo-group-home-logo[\s\S]*?src=['"]([^'"]+)['"]/)?.[1] || ''
    );
    const awayLogo = cleanLogoUrl(
      block.match(/team-logo-group-away-logo[\s\S]*?src=['"]([^'"]+)['"]/)?.[1] || ''
    );

    out.push({
      id: `xoilac:${href}`,
      source: 'xoilac',
      sourceLabel: 'Xôi Lạc',
      watchId: `${origin}${href}`,
      homeTeam,
      awayTeam,
      homeLogo,
      awayLogo,
      homeScore: null,
      awayScore: null,
      league,
      kickoffTime,
      kickoffTs,
      matchMinute: isLive ? 'Đang đấu' : '',
      isLive,
      isHot,
      blvNames: ['BLV Xôi Lạc'],
      streamCount: 2,
    });
  }
  return out;
}

/** Tách nhãn server từ watchHtml (hỗ trợ `title` đứng trước hoặc sau `data-link`). */
function extractXoiLacServerLabels(watchHtml: string): string[] {
  const labels: string[] = [];
  const tagRegex = /<[a-z][^>]*\bdata-link="\d+"[^>]*>/gi;
  let tm: RegExpExecArray | null;
  while ((tm = tagRegex.exec(watchHtml)) !== null) {
    const title = tm[0].match(/\btitle="([^"]*)"/i)?.[1] || '';
    labels.push(decodeEntities(title));
  }
  return labels;
}

/** Bóc link luồng từ HTML embed: ưu tiên .m3u8 (đã ký sẵn cho iPhone Safari UA), rồi mới tới .flv. */
function pickXoiLacEmbedStream(embedHtml: string): string {
  const text = embedHtml.replace(/\\u0026/gi, '&').replace(/\\\//g, '/');
  const candidates: string[] = [];
  const varStream = text.match(/var\s+urlStream\s*=\s*["']([^"']+)["']/)?.[1];
  if (varStream) candidates.push(varStream.trim());
  const m3u8 = text.match(/https?:\/\/[^\s"'<>\\]+\.m3u8(?:\?[^\s"'<>\\]*)?/i)?.[0];
  if (m3u8) candidates.push(m3u8.trim());
  const flv = text.match(/https?:\/\/[^\s"'<>\\]+\.flv(?:\?[^\s"'<>\\]*)?/i)?.[0];
  if (flv) candidates.push(flv.trim());

  const safe = candidates.filter((u) => isSafePublicHttpUrl(u));
  return safe.find((u) => /\.m3u8(\?|$)/i.test(u)) || safe.find((u) => /\.flv(\?|$)/i.test(u)) || '';
}

async function resolveXoiLacStreams(
  watchRef: string,
  entry?: SourceEntry,
  forceNewOrigin = false
): Promise<FootballStreamOption[]> {
  const entries = entry ? buildSourceEntriesForFallback(entry, XOILAC_ENTRIES) : XOILAC_ENTRIES;
  const fallbackOrigin = entry ? entryOrigin(entry, XOILAC_ENTRIES[0]) : XOILAC_ENTRIES[0];
  let watchUrl = /^https?:\/\//i.test(watchRef.trim())
    ? resolveWatchTargetUrl(watchRef, fallbackOrigin, forceNewOrigin)
    : `${(await resolveEntryOrigin(entries, 6000)).replace(/\/+$/, '')}/${watchRef.trim().replace(/^\/+/, '')}`;
  if (!isSafePublicHttpUrl(watchUrl)) return [];
  try {
    if (!new URL(watchUrl).pathname.startsWith('/truc-tiep/')) return [];
  } catch {
    return [];
  }

  // Ưu tiên giao diện iPhone Safari (khớp UA ký token), dự phòng UA desktop nếu chưa thấy list_stream
  let watchHtml = '';
  let activeOrigin = '';
  let listRaw = '';
  for (const ua of [IOS_SAFARI_UA, DEFAULT_UA]) {
    try {
      const { response, finalUrl } = await safeFetchExternal(
        watchUrl,
        { headers: { 'User-Agent': ua, Accept: 'text/html' }, signal: AbortSignal.timeout(7000) },
        5
      );
      if (!response.ok) {
        try {
          await response.body?.cancel();
        } catch {}
        continue;
      }
      const read = await readTextLimited(response, 1.5 * 1024 * 1024);
      if (!read.ok) continue;
      const found = read.text.match(/var\s+list_stream\s*=\s*(\[[\s\S]*?\]);/)?.[1];
      if (!found) continue;
      watchHtml = read.text;
      activeOrigin = new URL(finalUrl || watchUrl).origin;
      listRaw = found;
      break;
    } catch {}
  }
  if (!listRaw || !activeOrigin) return [];

  const serverLabels = extractXoiLacServerLabels(watchHtml);

  let embedUrls: string[] = [];
  try {
    const parsed = JSON.parse(listRaw);
    const flat: unknown[] = Array.isArray(parsed) ? parsed.flat(3) : [];
    embedUrls = Array.from(
      new Set(flat.filter((u): u is string => typeof u === 'string' && isSafePublicHttpUrl(u)))
    );
  } catch {
    return [];
  }

  const settled = await Promise.allSettled(
    embedUrls.slice(0, 5).map(async (embUrl, i) => {
      const label = serverLabels[i] || `Xôi Lạc #${i + 1}`;
      const { response: er } = await safeFetchExternal(
        embUrl,
        {
          headers: { 'User-Agent': IOS_SAFARI_UA, Referer: `${activeOrigin}/`, Accept: 'text/html' },
          signal: AbortSignal.timeout(5500),
        },
        3
      );
      if (!er.ok) {
        try {
          await er.body?.cancel();
        } catch {}
        return null;
      }
      const erRead = await readTextLimited(er, 512 * 1024);
      if (!erRead.ok) return null;

      const rawStream = pickXoiLacEmbedStream(erRead.text);
      if (!rawStream) return null;
      const embOrigin = new URL(embUrl).origin;
      const streamRef = `${embOrigin}/`;

      // iPhone Safari UA: cả Server 1 lẫn Server 2 trả thẳng .m3u8 đã ký -> đi qua Proxy Referer (CDN chặn Referer ACL)
      if (/\.m3u8(\?|$)/i.test(rawStream)) {
        return makeStreamOption(i + 1, 'xl', `${label} (HLS)`, rawStream, streamRef, true, 'Xôi Lạc', IOS_SAFARI_UA);
      }

      // Fallback: server vẫn trả .flv -> đổi sang .m3u8 cùng CDN và xác thực HTTP 200
      const hlsCandidate = rawStream.replace(/\.flv(\?|$)/i, '.m3u8$1');
      if (!/\.m3u8(\?|$)/i.test(hlsCandidate)) return null;
      try {
        const { response: checkRes } = await safeFetchExternal(
          hlsCandidate,
          {
            headers: { 'User-Agent': IOS_SAFARI_UA, Referer: streamRef, Origin: embOrigin },
            signal: AbortSignal.timeout(3500),
          },
          2
        );
        const ok = checkRes.ok;
        try {
          await checkRes.body?.cancel();
        } catch {}
        if (!ok) return null;
        return makeStreamOption(i + 1, 'xl', `${label} (HLS)`, hlsCandidate, streamRef, true, 'Xôi Lạc', IOS_SAFARI_UA);
      } catch {
        return null;
      }
    })
  );

  const out: FootballStreamOption[] = [];
  for (const s of settled) {
    if (s.status === 'fulfilled' && s.value) out.push(s.value);
  }
  return dedupeStreams(out);
}

// =========================================================================
// 5. SÚT BÓNG TV (SUTBONG_ENTRIES + biz.vnres.co livingRoom -> pull.niues.live .m3u8)
// =========================================================================
const SUTBONG_WINDOW_BEFORE_SEC = 10 * 60; // mở luồng sớm 10 phút trước giờ bóng lăn
const SUTBONG_WINDOW_AFTER_SEC = 3.5 * 3600; // tối đa 3.5 tiếng sau giờ bóng lăn

function normalizeSutBongStreamUrl(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/\\\//g, '/')
    .replace(/^https:\/\/pull\d+\.scstream\.net\//i, 'https://pull.niues.live/')
    .replace(/\.flv(?=([?#]|$))/i, '.m3u8');
}

function isWithinSutBongWindow(kickoffTs: number, nowSec: number): boolean {
  if (!Number.isFinite(kickoffTs) || kickoffTs <= 0) return false;
  return kickoffTs >= nowSec - SUTBONG_WINDOW_AFTER_SEC && kickoffTs <= nowSec + SUTBONG_WINDOW_BEFORE_SEC;
}

async function fetchSutBongLivingRooms(entry?: SourceEntry): Promise<Map<string, string>> {
  const rooms = new Map<string, string>();
  const apiUrl = entry?.apiUrl || SUTBONG_LIVING_API;
  const refUrl = `${entry ? entryOrigin(entry, SUTBONG_ENTRIES[0]) : 'https://sutbongtv.tv'}/`;
  const { response } = await safeFetchExternal(
    apiUrl,
    {
      headers: { 'User-Agent': DEFAULT_UA, Referer: refUrl, Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    },
    3
  );
  if (!response.ok) {
    try {
      await response.body?.cancel();
    } catch {}
    return rooms;
  }
  const read = await readTextLimited(response, 1024 * 1024);
  if (!read.ok) return rooms;
  let root: any;
  try {
    root = JSON.parse(read.text);
  } catch {
    return rooms;
  }
  const list: any[] = Array.isArray(root) ? root : Array.isArray(root?.data) ? root.data : [];
  for (const item of list) {
    const uid = String(item?.id ?? item?.uid ?? item?.roomId ?? '').trim();
    const rawStream = typeof item?.stream === 'string' ? item.stream : '';
    if (!/^\d+$/.test(uid) || !rawStream) continue;
    const url = normalizeSutBongStreamUrl(rawStream);
    if (!isSafePublicHttpUrl(url) || !/\.m3u8(\?|#|$)/i.test(url)) continue;
    if (!rooms.has(uid)) rooms.set(uid, url);
  }
  return rooms;
}

/** '18:00 12/12' (giờ VN, UTC+7) -> { label: '18:00 • 12/12', ts: epochSec } (xử lý giao năm 12 <-> 1). */
function parseVnDayMonthToEpoch(raw: string): { label: string; ts: number } {
  const m = String(raw || '').match(/(\d{1,2}):(\d{2})\s+(\d{1,2})\/(\d{1,2})/);
  if (!m) return { label: decodeEntities(String(raw || '')), ts: 0 };
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  const dd = Number(m[3]);
  const mo = Number(m[4]);
  const label = `${String(hh).padStart(2, '0')}:${m[2]} • ${String(dd).padStart(2, '0')}/${String(mo).padStart(2, '0')}`;
  if (hh > 23 || mm > 59 || dd < 1 || dd > 31 || mo < 1 || mo > 12) return { label, ts: 0 };

  const vnNow = new Date(Date.now() + 7 * 3600 * 1000);
  let year = vnNow.getUTCFullYear();
  const curMonth = vnNow.getUTCMonth() + 1;
  if (curMonth === 12 && mo === 1) year += 1;
  else if (curMonth === 1 && mo === 12) year -= 1;

  const ts = Math.floor(Date.UTC(year, mo - 1, dd, hh, mm) / 1000) - 7 * 3600;
  return { label, ts };
}

interface SutBongBlv {
  uid: string;
  name: string;
  roomId?: string;
}

/** Tách cặp (uid, tên) BLV trong các khối `blv-item-scl` (chỉ lấy link đúng pathname nếu truyền vào). */
function parseSutBongBlvs(html: string, onlyPath?: string): SutBongBlv[] {
  const out: SutBongBlv[] = [];
  const seen = new Set<string>();
  const parts = html.split(/blv-item-scl/).slice(1);
  for (const part of parts) {
    const seg = part.slice(0, 1500);
    const hrefMatch = seg.match(/href="([^"]*[?&]blv=(\d+)[^"]*)"/);
    if (!hrefMatch) continue;
    const uid = hrefMatch[2];
    if (onlyPath) {
      try {
        if (new URL(decodeEntities(hrefMatch[1]), 'https://sutbongtv.tv/').pathname !== onlyPath) continue;
      } catch {
        continue;
      }
    }
    if (seen.has(uid)) continue;
    seen.add(uid);
    const name =
      decodeEntities(seg.match(/<span[^>]*>([\s\S]*?)<\/span>/)?.[1] || '') ||
      decodeEntities(seg.match(/\balt="([^"]*)"/)?.[1] || '');
    out.push({ uid, name });
  }
  return out;
}

function buildSutBongStreamsFromRooms(
  blvs: SutBongBlv[],
  rooms: Map<string, string>,
  referer: string
): FootballStreamOption[] {
  const out: FootballStreamOption[] = [];
  let idx = 0;
  for (let i = 0; i < blvs.length; i++) {
    const url = rooms.get(blvs[i].uid) || (blvs[i].roomId ? rooms.get(blvs[i].roomId as string) : undefined);
    if (!url) continue;
    const label = `${formatBlvLabel(blvs[i].name, `BLV ${i + 1}`)} (HLS)`;
    // pull.niues.live & pull.niur.live: Direct CORS 200 OK cho cả .m3u8 lẫn .ts -> không cần Proxy
    const opt = makeStreamOption(++idx, 'sb', label, url, referer, false, 'Sút Bóng');
    if (opt) out.push(opt);
  }
  return dedupeStreams(out);
}

async function fetchSutBongMatches(entry?: SourceEntry): Promise<FootballMatch[]> {
  const entries = entry ? buildSourceEntriesForFallback(entry, SUTBONG_ENTRIES) : SUTBONG_ENTRIES;
  const [homeRes, roomsRes] = await Promise.allSettled([
    fetchFromEntries(entries, { 'User-Agent': DEFAULT_UA, Accept: 'text/html' }, 7000, 2.5 * 1024 * 1024),
    fetchSutBongLivingRooms(entry),
  ]);
  if (homeRes.status !== 'fulfilled') {
    throw homeRes.reason instanceof Error ? homeRes.reason : new Error('SutBong unavailable');
  }
  const { text: html, origin } = homeRes.value;
  if (!/<div\s+class="match-item\s/i.test(html) && !/sutbong|sút bóng/i.test(html)) {
    throw new Error('SutBong domain mismatch or parked');
  }
  const rooms = roomsRes.status === 'fulfilled' ? roomsRes.value : new Map<string, string>();
  const referer = `${origin}/`;
  const nowSec = Math.floor(Date.now() / 1000);

  // KHÔNG dùng \bmatch-item\b (dính cả match-item-inner)
  const itemRegex = /<div\s+class="match-item\s/g;
  const starts: number[] = [];
  let m: RegExpExecArray | null;
  while ((m = itemRegex.exec(html)) !== null) {
    starts.push(m.index);
  }

  const seen = new Set<string>();
  const out: FootballMatch[] = [];

  for (let i = 0; i < starts.length; i++) {
    const start = starts[i];
    const end = i + 1 < starts.length ? Math.min(starts[i + 1], start + 24000) : Math.min(html.length, start + 24000);
    const block = html.slice(start, end);
    const openEnd = block.indexOf('>');
    const openTag = openEnd > 0 ? block.slice(0, openEnd + 1) : block.slice(0, 800);

    if ((openTag.match(/\bsport-id="(\d+)"/)?.[1] || '1') !== '1') continue; // Chỉ bóng đá

    const hrefRaw = block.match(/href="((?:https?:\/\/[^"]+)?\/truc-tiep\/[^"]+)"/)?.[1]?.trim();
    if (!hrefRaw) continue;
    let path = '';
    try {
      path = new URL(decodeEntities(hrefRaw), referer).pathname;
    } catch {
      continue;
    }
    if (!path.startsWith('/truc-tiep/') || seen.has(path)) continue;
    seen.add(path);

    const isLive = /\bis-live="1"/.test(openTag);
    const isHot = /\bhot-match\b/.test(openTag);

    const homeTeam = decodeEntities(block.match(/name-home[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>/)?.[1] || '');
    const awayTeam = decodeEntities(block.match(/name-away[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>/)?.[1] || '');
    if (!homeTeam || !awayTeam) continue;

    const homeLogo = cleanLogoUrl(block.match(/logo-home[\s\S]*?<img[^>]*?\ssrc="([^"]+)"/)?.[1] || '');
    const awayLogo = cleanLogoUrl(block.match(/logo-away[\s\S]*?<img[^>]*?\ssrc="([^"]+)"/)?.[1] || '');
    const league = decodeEntities(block.match(/match-item__comp[^>]*>([\s\S]*?)<\/div>/)?.[1] || '') || 'Bóng đá';
    const kickoffRaw = decodeEntities(
      block.match(/match-item__time[^>]*>[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>/)?.[1] || ''
    );
    const { label: kickoffTime, ts: kickoffTs } = parseVnDayMonthToEpoch(kickoffRaw);

    let homeScore: number | null = null;
    let awayScore: number | null = null;
    let matchMinute = '';
    if (isLive) {
      const hs = block.match(/class="home-score[^"]*"[^>]*>\s*(\d+)\s*</)?.[1];
      const as = block.match(/class="away-score[^"]*"[^>]*>\s*(\d+)\s*</)?.[1];
      homeScore = hs !== undefined ? Number(hs) : null;
      awayScore = as !== undefined ? Number(as) : null;
      const statusText = decodeEntities(openTag.match(/\bdata-status-text="([^"]*)"/)?.[1] || '');
      const timeText = decodeEntities(block.match(/class="time-text"[^>]*>([\s\S]*?)<\/span>/)?.[1] || '');
      matchMinute =
        [statusText, timeText && timeText !== statusText ? timeText : ''].filter(Boolean).join(' ') || 'Đang đấu';
    }

    const blvs = parseSutBongBlvs(block);
    const blvNames = Array.from(new Set(blvs.map((b, j) => formatBlvLabel(b.name, `BLV ${j + 1}`))));

    // CHỐNG NHẦM TRẬN: BLV có thể đang phát trận khác -> chỉ gán luồng khi trận nằm trong cửa sổ thi đấu
    const eligible = isLive || isWithinSutBongWindow(kickoffTs, nowSec);
    const streams = eligible ? buildSutBongStreamsFromRooms(blvs, rooms, referer) : [];

    out.push({
      id: `sutbong:${path}`,
      source: 'sutbong',
      sourceLabel: 'Sút Bóng',
      watchId: `${origin}${path}`,
      homeTeam,
      awayTeam,
      homeLogo,
      awayLogo,
      homeScore,
      awayScore,
      league,
      kickoffTime,
      kickoffTs,
      matchMinute,
      isLive,
      isHot,
      blvNames,
      streamCount: Math.max(streams.length, blvs.length),
      streams: streams.length > 0 ? streams : undefined,
    });
  }
  return out;
}

function pickSutBongResolvedUrl(root: any): string {
  const candidates: unknown[] = [
    root?.stream,
    root?.data?.stream,
    root?.data?.stream?.hdM3u8,
    root?.data?.stream?.sdM3u8,
    root?.data?.data?.stream?.hdM3u8,
    root?.data?.data?.stream?.sdM3u8,
    root?.stream?.hdM3u8,
    root?.stream?.sdM3u8,
  ];
  for (const c of candidates) {
    if (typeof c !== 'string' || !c.trim()) continue;
    const url = normalizeSutBongStreamUrl(c);
    if (isSafePublicHttpUrl(url) && /\.m3u8(\?|#|$)/i.test(url)) return url;
  }
  return '';
}

async function resolveSutBongStreams(
  watchRef: string,
  entry?: SourceEntry,
  forceNewOrigin = false
): Promise<FootballStreamOption[]> {
  const entries = entry ? buildSourceEntriesForFallback(entry, SUTBONG_ENTRIES) : SUTBONG_ENTRIES;
  const fallbackOrigin = entry ? entryOrigin(entry, SUTBONG_ENTRIES[0]) : SUTBONG_ENTRIES[0];
  let watchUrl = /^https?:\/\//i.test(watchRef.trim())
    ? resolveWatchTargetUrl(watchRef, fallbackOrigin, forceNewOrigin)
    : `${(await resolveEntryOrigin(entries, 6000)).replace(/\/+$/, '')}/${watchRef.trim().replace(/^\/+/, '')}`;
  if (!isSafePublicHttpUrl(watchUrl)) return [];
  let watchPath = '';
  try {
    watchPath = new URL(watchUrl).pathname;
  } catch {
    return [];
  }
  if (!watchPath.startsWith('/truc-tiep/')) return [];

  const [pageRes, roomsRes] = await Promise.allSettled([
    (async () => {
      const { response, finalUrl } = await safeFetchExternal(
        watchUrl,
        { headers: { 'User-Agent': DEFAULT_UA, Accept: 'text/html' }, signal: AbortSignal.timeout(7000) },
        5
      );
      if (!response.ok) {
        try {
          await response.body?.cancel();
        } catch {}
        throw new Error(`SutBong HTTP ${response.status}`);
      }
      const read = await readTextLimited(response, 2 * 1024 * 1024);
      if (!read.ok) throw new Error(read.error);
      return { html: read.text, finalUrl: finalUrl || watchUrl };
    })(),
    fetchSutBongLivingRooms(entry),
  ]);
  if (pageRes.status !== 'fulfilled') return [];
  const watchHtml = pageRes.value.html;
  const activeOrigin = new URL(pageRes.value.finalUrl).origin;
  const activePath = new URL(pageRes.value.finalUrl).pathname || watchPath;
  const rooms = roomsRes.status === 'fulfilled' ? roomsRes.value : new Map<string, string>();
  const referer = `${activeOrigin}/`;

  // window.streamData = ({...}); hoặc window.streamData = {...};
  let streamData: any = null;
  const sdRaw = watchHtml.match(/window\.streamData\s*=\s*\(?\s*(\{[\s\S]*?\})\s*\)?\s*;/)?.[1];
  if (sdRaw) {
    try {
      streamData = JSON.parse(sdRaw);
    } catch {}
  }

  const anchors: SutBongBlv[] = [];
  const pushAnchor = (uid: string, name: string, roomId?: string) => {
    if (!/^\d+$/.test(uid) || anchors.some((a) => a.uid === uid)) return;
    anchors.push({ uid, name, roomId: roomId && /^\d+$/.test(roomId) ? roomId : undefined });
  };
  if (Array.isArray(streamData?.anchors)) {
    for (const a of streamData.anchors) {
      pushAnchor(
        String(a?.uid ?? a?.roomID ?? '').trim(),
        String(a?.nickName || '').trim(),
        String(a?.roomID ?? '').trim()
      );
    }
  }
  if (anchors.length === 0) {
    const uidS = watchHtml.match(/\buid_s\s*=\s*['"]?(\d+)['"]?/)?.[1];
    if (uidS) pushAnchor(uidS, '');
    // Chỉ lấy ?blv= trỏ đúng trận hiện tại (trang xem còn liệt kê BLV của trận khác)
    for (const b of parseSutBongBlvs(watchHtml, activePath)) pushAnchor(b.uid, b.name);
  } else {
    // Bổ sung tên BLV còn trống từ khối blv-item-scl của đúng trận
    const named = parseSutBongBlvs(watchHtml, activePath);
    for (const a of anchors) {
      if (!a.name) a.name = named.find((b) => b.uid === a.uid)?.name || '';
    }
  }

  const postId = watchHtml.match(/var\s+postId\s*=\s*['"]?(\d+)/)?.[1] || '';
  const matchTime =
    Number(streamData?.matchTime || 0) || Number(watchHtml.match(/var\s+match_time\s*=\s*['"]?(\d+)/)?.[1] || 0);
  const isFinished = streamData?.isFinished === true || String(streamData?.isFinished || '') === '1';
  const statusRaw = String(streamData?.status ?? '').trim().toLowerCase();
  const statusNum = Number(statusRaw);
  const isLive = statusRaw === 'live' || (Number.isFinite(statusNum) && statusNum >= 1 && statusNum <= 7);
  const nowSec = Math.floor(Date.now() / 1000);

  // CHỐNG NHẦM TRẬN: chỉ mở luồng khi đang trong cửa sổ thi đấu và trận chưa kết thúc
  if (isFinished || !(isLive || isWithinSutBongWindow(matchTime, nowSec))) return [];

  const fromRooms = buildSutBongStreamsFromRooms(anchors, rooms, referer);
  if (fromRooms.length > 0) return fromRooms;
  if (!postId || anchors.length === 0) return [];

  // Dự phòng: resolver chính chủ /wp-json/soco/v1/stream/resolve (tối đa 3 BLV đầu)
  const top = anchors.slice(0, 3);
  const settled = await Promise.allSettled(
    top.map(async (a) => {
      const apiUrl = `${activeOrigin}/wp-json/soco/v1/stream/resolve?post_id=${encodeURIComponent(postId)}&blv=${encodeURIComponent(a.uid)}`;
      const { response } = await safeFetchExternal(
        apiUrl,
        {
          headers: { 'User-Agent': DEFAULT_UA, Referer: pageRes.value.finalUrl, Accept: 'application/json' },
          signal: AbortSignal.timeout(4500),
        },
        2
      );
      if (!response.ok) {
        try {
          await response.body?.cancel();
        } catch {}
        return null;
      }
      const read = await readTextLimited(response, 256 * 1024);
      if (!read.ok) return null;
      const root = JSON.parse(read.text);
      const url = pickSutBongResolvedUrl(root);
      if (!url) return null;
      // Resolver có thể trả luồng của BLV khác -> gắn nhãn theo BLV thực tế được trả về
      const returnedUid = String(root?.blv ?? root?.data?.id ?? '').trim();
      const owner = anchors.find((x) => x.uid === returnedUid) || a;
      return { url, owner };
    })
  );

  const out: FootballStreamOption[] = [];
  let idx = 0;
  for (const s of settled) {
    if (s.status !== 'fulfilled' || !s.value) continue;
    const ownerIdx = anchors.indexOf(s.value.owner);
    const label = `${formatBlvLabel(s.value.owner.name, `BLV ${ownerIdx + 1}`)} (HLS)`;
    const opt = makeStreamOption(++idx, 'sb', label, s.value.url, referer, false, 'Sút Bóng');
    if (opt) out.push(opt);
  }
  return dedupeStreams(out);
}

// =========================================================================
// 6. SPORTXZ HD (https://sportxz.fun -> /api/events + /api/sky-sports + /api/channels)
// =========================================================================
const SPORTXZ_ENTRIES = ['https://sportxz.fun', 'https://sportxz.bond'];
const SPORTXZ_GITHUB_EVENTS_URL =
  'https://raw.githubusercontent.com/Roshavarma/cfy/main/api/events.json';

function slugifySportXz(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function normSportXzTeamKey(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/\b(fc|afc|cf|sc|united|utd|city|club)\b/g, (m) => (m === 'utd' ? 'united' : m))
    .replace(/[^a-z0-9]+/g, '');
}

function normalizeSportXzLogo(raw: unknown, baseOrigin: string): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const skyMatch = trimmed.match(/^https?:\/\/e0\.365dm\.com\/football\/badges\/\d+\/(\d+)\.png/i);
  if (skyMatch) {
    return cleanLogoUrl(`${baseOrigin.replace(/\/+$/, '')}/api/badge?id=${skyMatch[1]}`);
  }
  return cleanLogoUrl(trimmed);
}

function parseSportXzTime(raw: unknown): { label: string; ts: number } {
  const s = String(raw || '').trim();
  if (!s) return { label: '', ts: 0 };
  const iso = s.replace(
    /^(\d{4})\/(\d{2})\/(\d{2})\s+(\d{2}:\d{2}:\d{2})\s+([+-]\d{2})(\d{2})$/,
    '$1-$2-$3T$4$5:$6'
  );
  return formatVnIso(iso);
}

function parseSportXzPipeLink(rawLink: unknown): {
  url: string;
  referer?: string;
  origin?: string;
  userAgent?: string;
} {
  const raw = String(rawLink || '').trim();
  if (!raw) return { url: '' };
  const barIdx = raw.indexOf('|');
  const url = (barIdx >= 0 ? raw.slice(0, barIdx) : raw).trim();
  const headerPart = barIdx >= 0 ? raw.slice(barIdx + 1).trim() : '';
  let referer: string | undefined;
  let origin: string | undefined;
  let userAgent: string | undefined;
  if (headerPart) {
    for (const seg of headerPart.split('&')) {
      const eq = seg.indexOf('=');
      if (eq <= 0) continue;
      const k = seg.slice(0, eq).trim().toLowerCase();
      let v = seg.slice(eq + 1).trim();
      try {
        v = decodeURIComponent(v);
      } catch {}
      if (!v) continue;
      if (k === 'referer' || k === 'referrer') referer = v;
      else if (k === 'origin') origin = v;
      else if (k === 'user-agent' || k === 'useragent' || k === 'ua') userAgent = v;
    }
  }
  return { url, referer, origin, userAgent };
}

function sportXzNeedsProxy(targetUrl: string, customReferer?: string): boolean {
  if (/^http:\/\//i.test(targetUrl)) return true;
  if (customReferer && isSafePublicHttpUrl(customReferer)) return true;
  try {
    const host = new URL(targetUrl).hostname.toLowerCase();
    if (
      host.endsWith('aiv-cdn.net') ||
      host.endsWith('3qsdn.com') ||
      host.endsWith('cloudfront.net') ||
      host.endsWith('akamaized.net') ||
      host.endsWith('akamaihd.net') ||
      host.endsWith('fastly.net')
    ) {
      return false;
    }
  } catch {}
  return true;
}

function buildSportXzStream(
  idx: number,
  prefix: string,
  titleRaw: unknown,
  linkRaw: unknown,
  clearKeyRaw: unknown,
  typeRaw: unknown,
  baseOrigin: string
): { option: FootballStreamOption; rank: number } | null {
  const { url, referer, userAgent } = parseSportXzPipeLink(linkRaw);
  if (!isSafePublicHttpUrl(url)) return null;
  const numType = Number(typeRaw);
  const isDash = numType === 7 || /\.mpd(\?|#|$)/i.test(url);
  const isDirectM3u8 = !isDash && /\.m3u8(\?|#|$)/i.test(url);
  const isDynamicHls = !isDash && !isDirectM3u8 && (numType === 0 || /\/playlist\/|\/load-playlist/i.test(url));
  const isHls = isDirectM3u8 || isDynamicHls;
  if (!isDash && !isHls) return null;

  const ckTrim = typeof clearKeyRaw === 'string' ? clearKeyRaw.trim() : '';
  const clearKey = /^[0-9a-fA-F]{16,64}:[0-9a-fA-F]{16,64}$/.test(ckTrim)
    ? ckTrim.toLowerCase()
    : undefined;
  const needsProxy = sportXzNeedsProxy(url, referer);
  const effectiveRef =
    referer && isSafePublicHttpUrl(referer) ? referer : `${baseOrigin.replace(/\/+$/, '')}/`;
  const cleanTitle = decodeEntities(String(titleRaw || '').trim()) || `Server ${idx}`;
  const suffix = isDash ? 'DASH HD' : 'HLS';
  const label = cleanTitle.toUpperCase().includes(suffix) ? cleanTitle : `${cleanTitle} (${suffix})`;

  const rank = !needsProxy && isDirectM3u8 ? 0 : !needsProxy && isDash ? 1 : isDirectM3u8 ? 2 : isDash ? 3 : 4;
  return {
    rank,
    option: {
      id: `${prefix}_${idx}`,
      label,
      url,
      proxyUrl: buildProxyUrl(url, effectiveRef, userAgent || DEFAULT_UA),
      referer: effectiveRef,
      needsProxy,
      isHls,
      ...(isDash ? { isDash: true } : {}),
      ...(clearKey ? { clearKey } : {}),
      cdn: 'SportXZ',
    },
  };
}

function unwrapSportXzEvents(parsed: any): any[] {
  if (Array.isArray(parsed)) return parsed;
  if (Array.isArray(parsed?.events)) return parsed.events;
  if (Array.isArray(parsed?.events?.events)) return parsed.events.events;
  return [];
}

async function fetchSportXzJson(
  urls: string[],
  refererOrigin: string,
  timeoutMs = 5500
): Promise<{ json: any; origin: string }> {
  let lastErr: unknown = null;
  for (const u of urls) {
    try {
      const { response, finalUrl } = await safeFetchExternal(
        u,
        {
          headers: {
            'User-Agent': DEFAULT_UA,
            Accept: 'application/json',
            Referer: `${refererOrigin}/`,
            Origin: refererOrigin,
          },
          signal: AbortSignal.timeout(timeoutMs),
        },
        4
      );
      if (!response.ok) {
        try {
          await response.body?.cancel();
        } catch {}
        lastErr = new Error(`HTTP ${response.status}`);
        continue;
      }
      const read = await readTextLimited(response, 1.5 * 1024 * 1024);
      if (!read.ok) {
        lastErr = new Error(read.error);
        continue;
      }
      const json = JSON.parse(read.text);
      const resolvedOrigin = u.includes('githubusercontent.com')
        ? refererOrigin
        : new URL(finalUrl || u).origin;
      return { json, origin: resolvedOrigin };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('SportXZ unavailable');
}

async function fetchSportXzMatches(entry?: SourceEntry): Promise<FootballMatch[]> {
  const baseEntries = entry ? buildSourceEntriesForFallback(entry, SPORTXZ_ENTRIES) : SPORTXZ_ENTRIES;
  const primaryOrigin = entry ? entryOrigin(entry, SPORTXZ_ENTRIES[0]) : SPORTXZ_ENTRIES[0];
  const eventUrls = [
    ...baseEntries.map((b) => `${b.replace(/\/+$/, '')}/api/events`),
    SPORTXZ_GITHUB_EVENTS_URL,
  ];
  const channelUrls = baseEntries.map((b) => `${b.replace(/\/+$/, '')}/api/channels`);
  const skyUrls = baseEntries.map((b) => `${b.replace(/\/+$/, '')}/api/sky-sports`);

  const [eventsRes, channelsRes, skyRes] = await Promise.allSettled([
    fetchSportXzJson(eventUrls, primaryOrigin, 6000),
    fetchSportXzJson(channelUrls, primaryOrigin, 4500),
    fetchSportXzJson(skyUrls, primaryOrigin, 3800),
  ]);

  if (eventsRes.status !== 'fulfilled' && channelsRes.status !== 'fulfilled') {
    throw eventsRes.status === 'rejected' && eventsRes.reason instanceof Error
      ? eventsRes.reason
      : new Error('SportXZ unavailable');
  }

  const activeOrigin =
    eventsRes.status === 'fulfilled'
      ? eventsRes.value.origin
      : channelsRes.status === 'fulfilled'
      ? channelsRes.value.origin
      : primaryOrigin;

  const skyMap = new Map<
    string,
    { homeScore: number | null; awayScore: number | null; isLive: boolean; homeBadge: string; awayBadge: string }
  >();
  if (skyRes.status === 'fulfilled' && Array.isArray(skyRes.value.json)) {
    for (const item of skyRes.value.json) {
      const m = item?.match || item;
      const hName = String(m?.teams?.home?.name?.full || m?.teams?.home?.name?.short || '');
      const aName = String(m?.teams?.away?.name?.full || m?.teams?.away?.name?.short || '');
      const hk = normSportXzTeamKey(hName);
      const ak = normSportXzTeamKey(aName);
      if (!hk || !ak) continue;
      const hsRaw = m?.teams?.home?.score?.current;
      const asRaw = m?.teams?.away?.score?.current;
      skyMap.set(`${hk}::${ak}`, {
        homeScore: typeof hsRaw === 'number' ? hsRaw : Number.isFinite(Number(hsRaw)) && hsRaw !== null && hsRaw !== '' ? Number(hsRaw) : null,
        awayScore: typeof asRaw === 'number' ? asRaw : Number.isFinite(Number(asRaw)) && asRaw !== null && asRaw !== '' ? Number(asRaw) : null,
        isLive: Boolean(m?.isInPlay),
        homeBadge: normalizeSportXzLogo(m?.teams?.home?.badge, activeOrigin),
        awayBadge: normalizeSportXzLogo(m?.teams?.away?.badge, activeOrigin),
      });
    }
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const out: FootballMatch[] = [];

  if (eventsRes.status === 'fulfilled') {
    const events = unwrapSportXzEvents(eventsRes.value.json);
    for (const evt of events) {
      const id = String(evt?.id ?? '').trim();
      if (!id) continue;
      const info = evt?.eventInfo || {};
      const cat = String(evt?.cat || info?.eventCat || '').trim();
      const catLower = cat.toLowerCase();
      const isFootball =
        (catLower.includes('football') && !catLower.includes('american')) ||
        catLower.includes('soccer');
      const statusStr = String(info?.Status || '').trim().toLowerCase();
      const { label: kickoffTime, ts: kickoffTs } = parseSportXzTime(info?.startTime);
      const { ts: endTs } = parseSportXzTime(info?.endTime);
      const inLiveWindow =
        kickoffTs > 0 && nowSec >= kickoffTs - 5 * 60 && (endTs > 0 ? nowSec <= endTs + 20 * 60 : nowSec <= kickoffTs + 3 * 3600);
      const isLive = statusStr === 'live' || inLiveWindow;
      const isHot = String(info?.isHot || '0') === '1';

      if (!isFootball && !isLive && !isHot) continue;
      if (endTs > 0 && nowSec > endTs + 45 * 60 && statusStr !== 'live') continue;

      let homeTeam = decodeEntities(String(info?.teamA || '').trim());
      let awayTeam = decodeEntities(String(info?.teamB || '').trim());
      const rawTitle = decodeEntities(String(evt?.title || '').trim());
      if ((!homeTeam || !awayTeam) && rawTitle.includes(' vs ')) {
        const [h, a] = rawTitle.split(/\s+vs\s+/i);
        homeTeam = homeTeam || (h || '').trim();
        awayTeam = awayTeam || (a || '').trim();
      }
      if (!homeTeam) homeTeam = rawTitle || 'SportXZ Live';
      if (!awayTeam) awayTeam = cat || 'Trực tiếp';

      const rankedStreams: Array<{ option: FootballStreamOption; rank: number }> = [];
      const chData = Array.isArray(evt?.channels_data) ? evt.channels_data : [];
      for (let i = 0; i < chData.length; i++) {
        const ch = chData[i];
        const built = buildSportXzStream(
          i + 1,
          `sx_${id}`,
          ch?.title,
          ch?.link,
          ch?.api,
          ch?.type,
          activeOrigin
        );
        if (built) rankedStreams.push(built);
      }
      rankedStreams.sort((a, b) => a.rank - b.rank);
      const streams = dedupeStreams(rankedStreams.map((r) => r.option));

      const sky = skyMap.get(`${normSportXzTeamKey(homeTeam)}::${normSportXzTeamKey(awayTeam)}`);
      const homeLogo =
        normalizeSportXzLogo(info?.teamAFlag, activeOrigin) || sky?.homeBadge || normalizeSportXzLogo(evt?.image, activeOrigin);
      const awayLogo =
        normalizeSportXzLogo(info?.teamBFlag, activeOrigin) || sky?.awayBadge || '';
      const leagueRaw = decodeEntities(String(info?.eventName || cat || 'SportXZ HD'));
      const league = !isFootball && cat && !leagueRaw.toLowerCase().includes(catLower)
        ? `${cat} • ${leagueRaw}`
        : leagueRaw;

      const broadcasterNames = streams
        .slice(0, 3)
        .map((s) => s.label.replace(/\s*\((?:DASH HD|HLS)\)\s*$/i, '').replace(/\s*-\s*AQ$/i, '').trim())
        .filter(Boolean);

      out.push({
        id: `sportxz:event:${id}`,
        source: 'sportxz',
        sourceLabel: 'SportXZ',
        watchId: `event:${id}`,
        homeTeam,
        awayTeam,
        homeLogo,
        awayLogo,
        homeScore: sky?.homeScore ?? null,
        awayScore: sky?.awayScore ?? null,
        league,
        kickoffTime,
        kickoffTs,
        matchMinute: isLive || sky?.isLive ? 'LIVE HD' : '',
        isLive: isLive || Boolean(sky?.isLive),
        isHot,
        blvNames: broadcasterNames,
        streamCount: streams.length,
        streams: streams.length > 0 ? streams : undefined,
      });
    }
  }

  if (channelsRes.status === 'fulfilled' && Array.isArray(channelsRes.value.json)) {
    for (const group of channelsRes.value.json) {
      const groupName = decodeEntities(String(group?.name || '').trim());
      const slug = slugifySportXz(groupName);
      if (!groupName || !slug) continue;
      const rawChs = Array.isArray(group?.channels) ? group.channels : [];
      const rankedStreams: Array<{ option: FootballStreamOption; rank: number }> = [];
      for (let i = 0; i < rawChs.length; i++) {
        const d = rawChs[i]?.data || rawChs[i];
        const k1 = String(d?.k1 || '').trim();
        const k2 = String(d?.k2 || '').trim();
        const ck = k1 && k2 ? `${k1}:${k2}` : '';
        const url = String(d?.url || '').trim();
        const typeGuess = /\.mpd(\?|#|$)/i.test(url) ? 7 : 0;
        const built = buildSportXzStream(
          i + 1,
          `sxb_${slug}`,
          d?.name || `${groupName} ${i + 1}`,
          url,
          ck,
          typeGuess,
          activeOrigin
        );
        if (built) rankedStreams.push(built);
      }
      rankedStreams.sort((a, b) => a.rank - b.rank);
      const streams = dedupeStreams(rankedStreams.map((r) => r.option));
      if (streams.length === 0) continue;

      const previewNames = streams
        .slice(0, 3)
        .map((s) => s.label.replace(/\s*\((?:DASH HD|HLS)\)\s*$/i, ''))
        .join(' • ');

      out.push({
        id: `sportxz:bouquet:${slug}`,
        source: 'sportxz',
        sourceLabel: 'SportXZ',
        watchId: `bouquet:${slug}`,
        homeTeam: `${groupName} (${streams.length} kênh)`,
        awayTeam: previewNames || 'Trực tiếp Thể Thao Quốc Tế 24/7',
        homeLogo: normalizeSportXzLogo(group?.logo, activeOrigin),
        awayLogo: '',
        homeScore: null,
        awayScore: null,
        league: 'Kênh Thể Thao Quốc Tế 24/7',
        kickoffTime: '24/7',
        kickoffTs: 0,
        matchMinute: '24/7 HD',
        isLive: true,
        isHot: /tnt|bein|la liga|premier|espn|fox/i.test(groupName),
        blvNames: [`${streams.length} kênh HD`],
        streamCount: streams.length,
        streams,
      });
    }
  }

  return out;
}

async function resolveSportXzStreams(
  watchId: string,
  entry?: SourceEntry
): Promise<FootballStreamOption[]> {
  const baseEntries = entry ? buildSourceEntriesForFallback(entry, SPORTXZ_ENTRIES) : SPORTXZ_ENTRIES;
  const primaryOrigin = entry ? entryOrigin(entry, SPORTXZ_ENTRIES[0]) : SPORTXZ_ENTRIES[0];

  if (watchId.startsWith('bouquet:')) {
    const targetSlug = watchId.slice('bouquet:'.length).trim().toLowerCase();
    const channelUrls = baseEntries.map((b) => `${b.replace(/\/+$/, '')}/api/channels`);
    const { json, origin } = await fetchSportXzJson(channelUrls, primaryOrigin, 5500);
    if (!Array.isArray(json)) return [];
    const group = json.find((g: any) => slugifySportXz(g?.name || '') === targetSlug);
    if (!group || !Array.isArray(group?.channels)) return [];
    const ranked: Array<{ option: FootballStreamOption; rank: number }> = [];
    for (let i = 0; i < group.channels.length; i++) {
      const d = group.channels[i]?.data || group.channels[i];
      const k1 = String(d?.k1 || '').trim();
      const k2 = String(d?.k2 || '').trim();
      const ck = k1 && k2 ? `${k1}:${k2}` : '';
      const url = String(d?.url || '').trim();
      const built = buildSportXzStream(
        i + 1,
        `sxb_${targetSlug}`,
        d?.name || `${group.name} ${i + 1}`,
        url,
        ck,
        /\.mpd(\?|#|$)/i.test(url) ? 7 : 0,
        origin
      );
      if (built) ranked.push(built);
    }
    ranked.sort((a, b) => a.rank - b.rank);
    return dedupeStreams(ranked.map((r) => r.option));
  }

  const eventId = watchId.replace(/^event:/i, '').trim();
  if (!eventId) return [];
  const eventUrls = [
    ...baseEntries.map((b) => `${b.replace(/\/+$/, '')}/api/events`),
    SPORTXZ_GITHUB_EVENTS_URL,
  ];
  const { json, origin } = await fetchSportXzJson(eventUrls, primaryOrigin, 6000);
  const events = unwrapSportXzEvents(json);
  const found = events.find((e: any) => String(e?.id ?? '').trim() === eventId);
  if (!found || !Array.isArray(found?.channels_data)) return [];

  const ranked: Array<{ option: FootballStreamOption; rank: number }> = [];
  for (let i = 0; i < found.channels_data.length; i++) {
    const ch = found.channels_data[i];
    const built = buildSportXzStream(
      i + 1,
      `sx_${eventId}`,
      ch?.title,
      ch?.link,
      ch?.api,
      ch?.type,
      origin
    );
    if (built) ranked.push(built);
  }
  ranked.sort((a, b) => a.rank - b.rank);
  return dedupeStreams(ranked.map((r) => r.option));
}

// =========================================================================
// SORT & HANDLER
// =========================================================================
function sortMatches(
  list: FootballMatch[],
  sportSpeed?: SportSpeedTelemetryDoc
): FootballMatch[] {
  const useNote8Speed = sportSpeed?.measuredBy === 'note8-vn';
  const scoreOf = (source: FootballSourceId): number =>
    useNote8Speed ? sportSpeed?.metrics?.[source as BenchmarkSportSourceId]?.speedScore ?? 75 : 75;
  const okOf = (source: FootballSourceId): boolean =>
    useNote8Speed ? sportSpeed?.metrics?.[source as BenchmarkSportSourceId]?.ok !== false : true;

  return [...list].sort((a, b) => {
    if (a.isLive !== b.isLive) return a.isLive ? -1 : 1;
    if (a.isLive && useNote8Speed) {
      const aOk = okOf(a.source);
      const bOk = okOf(b.source);
      if (aOk !== bOk) return aOk ? -1 : 1;
    }
    // Khi cùng đang đấu: ưu tiên trận hot & nguồn có tốc độ CDN cao nhất từ Note 8 VN
    const aReady = a.streams && a.streams.length > 0 ? 1 : 0;
    const bReady = b.streams && b.streams.length > 0 ? 1 : 0;
    if (a.isHot !== b.isHot) return a.isHot ? -1 : 1;
    if (a.isLive && useNote8Speed) {
      const sa = scoreOf(a.source);
      const sb = scoreOf(b.source);
      if (Math.abs(sb - sa) >= 6) return sb - sa;
    }
    if (a.isLive && aReady !== bReady) return bReady - aReady;
    if (a.streamCount !== b.streamCount) return b.streamCount - a.streamCount;
    if (useNote8Speed) {
      const sa = scoreOf(a.source);
      const sb = scoreOf(b.source);
      if (sa !== sb) return sb - sa;
    }
    const ta = a.kickoffTs > 0 ? a.kickoffTs : Number.MAX_SAFE_INTEGER;
    const tb = b.kickoffTs > 0 ? b.kickoffTs : Number.MAX_SAFE_INTEGER;
    return ta - tb;
  });
}

export async function onRequestOptions(context: any) {
  return new Response(null, {
    status: 204,
    headers: buildTrustedJsonHeaders(context.request),
  });
}

export async function onRequestGet(context: any) {
  const { request, env } = context;
  const JSON_HEADERS = buildTrustedJsonHeaders(request);

  if (!isTrustedAppRequest(request)) {
    return new Response(JSON.stringify({ success: false, error: 'Forbidden origin' }), {
      status: 403,
      headers: JSON_HEADERS,
    });
  }

  const reqUrl = new URL(request.url);
  const action = (reqUrl.searchParams.get('action') || 'matches').trim().toLowerCase();

  // 1. ACTION = MATCHES (Danh sách trận đấu trực tiếp & sắp đá từ 5 nguồn BLV Việt, tự cập nhật domain qua KV)
  if (action === 'matches') {
    const rawSource = (reqUrl.searchParams.get('source') || 'all').trim().toLowerCase();
    const source: 'all' | FootballSourceId = (FOOTBALL_SOURCE_IDS as string[]).includes(rawSource)
      ? (rawSource as FootballSourceId)
      : 'all';
    const forceRefresh = reqUrl.searchParams.get('refresh') === '1';

    const sportSpeed = await getSportSpeedTelemetry(env);
    const rankSig =
      sportSpeed.measuredBy === 'note8-vn' ? sportSpeed.ranking.slice(0, 4).join('-') : 'def';
    const cache = (caches as any).default;
    const cacheKey = new Request(
      `https://carhub-football.internal/v6/matches?source=${source}&r=${rankSig}`
    );

    if (cache && !forceRefresh) {
      try {
        const hit = await cache.match(cacheKey);
        if (hit) {
          return new Response(hit.body, {
            status: hit.status,
            headers: {
              ...JSON_HEADERS,
              'Cache-Control': 'public, max-age=25, s-maxage=25',
              'X-Cache': 'HIT',
            },
          });
        }
      } catch {}
    }

    const targets: Array<Exclude<FootballSourceId, 'fast'>> =
      source === 'all'
        ? BLV_SOURCE_IDS
        : source === 'fast'
        ? []
        : [source];

    const runners: Record<Exclude<FootballSourceId, 'fast'>, (entry: SourceEntry) => Promise<FootballMatch[]>> = {
      cola: fetchColaMatches,
      xoiche: fetchXoiCheMatches,
      gavang: fetchGaVangMatches,
      xoilac: fetchXoiLacMatches,
      sutbong: fetchSutBongMatches,
      sportxz: fetchSportXzMatches,
    };

    const settled = await Promise.allSettled(
      targets.map((s) => withSourceSelfHeal(env, s, (entry) => runners[s](entry)))
    );

    const allMatches: FootballMatch[] = [];
    const sourceStats: Record<string, { ok: boolean; count: number; live: number; error?: string }> = {};

    settled.forEach((res, idx) => {
      const sid = targets[idx];
      if (res.status === 'fulfilled') {
        const list = res.value;
        allMatches.push(...list);
        sourceStats[sid] = {
          ok: true,
          count: list.length,
          live: list.filter((m) => m.isLive).length,
        };
      } else {
        sourceStats[sid] = {
          ok: false,
          count: 0,
          live: 0,
          error: res.reason?.message || 'Timeout',
        };
      }
    });

    const sortedBlv = sortMatches(allMatches, sportSpeed);
    const fastChannels =
      source === 'all' || source === 'fast'
        ? (buildGlobalFastFootballMatches(buildProxyUrl) as FootballMatch[])
        : [];
    if (source === 'all' || source === 'fast') {
      sourceStats.fast = {
        ok: true,
        count: fastChannels.length,
        live: fastChannels.length,
      };
    }
    const sorted = source === 'fast' ? fastChannels : [...sortedBlv, ...fastChannels];
    const kickoffLiveCount =
      source === 'fast' ? fastChannels.length : sortedBlv.filter((m) => m.isLive).length;
    const reg = await getSourceRegistry(env);
    const payload = {
      success: sorted.length > 0 || Object.values(sourceStats).some((s) => s.ok),
      source,
      updatedAt: Date.now(),
      domainUpdatedAt: reg.updatedAt,
      total: sorted.length,
      liveCount: kickoffLiveCount,
      sourceStats,
      sportSpeed,
      matches: sorted,
    };

    const serialized = JSON.stringify(payload);
    if (cache && sorted.length > 0) {
      context.waitUntil(
        cache.put(
          cacheKey,
          new Response(serialized, {
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'public, max-age=25, s-maxage=25',
            },
          })
        )
      );
    }

    return new Response(serialized, {
      status: 200,
      headers: {
        ...JSON_HEADERS,
        'Cache-Control': 'public, max-age=25, s-maxage=25',
        'X-Cache': 'MISS',
      },
    });
  }

  // 2. ACTION = STREAMS (Giải mã luồng HLS .m3u8 tươi nhất cho từng trận đấu)
  if (action === 'streams') {
    const source = (reqUrl.searchParams.get('source') || '').trim().toLowerCase() as FootballSourceId;
    const watchId = (reqUrl.searchParams.get('id') || '').trim();
    if (!watchId || !FOOTBALL_SOURCE_IDS.includes(source)) {
      return new Response(
        JSON.stringify({ success: false, error: 'Thiếu thông tin nguồn hoặc mã trận đấu.', streams: [] }),
        { status: 400, headers: JSON_HEADERS }
      );
    }

    try {
      let streams: FootballStreamOption[] = [];
      if (source === 'fast') {
        streams = resolveGlobalFastFootballStreams(watchId, buildProxyUrl);
      } else {
        const reg = await getSourceRegistry(env);
        const initialEntry = reg.sources[source];
        streams = await withSourceSelfHeal(env, source, (entry) => {
          const healedChanged = entry.url !== initialEntry.url;
          if (source === 'cola') return resolveColaStreams(watchId, entry);
          if (source === 'xoiche') return resolveXoiCheStreams(watchId, entry);
          if (source === 'sportxz') return resolveSportXzStreams(watchId, entry);
          if (source === 'gavang') return resolveGaVangStreams(watchId, entry, healedChanged);
          if (source === 'xoilac') return resolveXoiLacStreams(watchId, entry, healedChanged);
          return resolveSutBongStreams(watchId, entry, healedChanged);
        });
      }

      if (streams.length === 0) {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Trận đấu chưa lên sóng hoặc BLV chưa mở luồng — hãy thử nguồn khác hoặc quay lại gần giờ bóng lăn.',
            streams: [],
          }),
          { status: 200, headers: { ...JSON_HEADERS, 'Cache-Control': 'no-store' } }
        );
      }

      return new Response(
        JSON.stringify({
          success: true,
          source,
          streams,
        }),
        { status: 200, headers: { ...JSON_HEADERS, 'Cache-Control': 'no-store' } }
      );
    } catch (err: any) {
      return new Response(
        JSON.stringify({
          success: false,
          error: err?.message || 'Không lấy được luồng phát trực tiếp cho trận đấu này.',
          streams: [],
        }),
        { status: 500, headers: { ...JSON_HEADERS, 'Cache-Control': 'no-store' } }
      );
    }
  }

  return new Response(JSON.stringify({ success: false, error: 'Unsupported football action' }), {
    status: 400,
    headers: JSON_HEADERS,
  });
}
