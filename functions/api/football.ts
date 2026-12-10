// Cloudflare Pages Function: /api/football
// Live Football Streaming Engine 4 nguồn BLV Tiếng Việt chuẩn CarPlay / VF5:
// 1. Cola TV   (https://colatv111.live -> https://api.cltvlv.com) — BLV Việt + Official HD, Direct CORS HLS
// 2. Xôi Chè   (https://xoiche.live/api/matches/)                 — BLV Việt + Tỷ số & Phút trực tiếp, Direct CORS HLS
// 3. Gà Vàng   (https://gavang69.com -> /v2/match-streams)        — BLV Việt đa CDN Alibaba/Tencent (qua Proxy Referer)
// 4. Xôi Lạc   (https://xoilacz.ca -> list_stream -> urlStream)   — BLV Việt + tự chuyển .flv -> .m3u8 chuẩn Safari/CarPlay

import {
  buildTrustedJsonHeaders,
  isSafePublicHttpUrl,
  isTrustedAppRequest,
  readTextLimited,
  safeFetchExternal,
} from '../_lib/security';

export type FootballSourceId = 'cola' | 'xoiche' | 'gavang' | 'xoilac';

interface FootballStreamOption {
  id: string;
  label: string;
  url: string;
  proxyUrl: string;
  referer?: string;
  needsProxy: boolean;
  isHls: boolean;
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

const COLA_DOMAIN = 'colatv111.live';
const COLA_API_BASE = 'https://api.cltvlv.com';
const XOICHE_BASE = 'https://xoiche.live';
const GAVANG_ENTRY = 'https://gavang69.com/';
const XOILAC_ENTRY = 'https://xoilacz.ca/';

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
  cdn?: string
): FootballStreamOption | null {
  const trimmed = url.trim();
  if (!isSafePublicHttpUrl(trimmed)) return null;
  const isHls = /\.m3u8(\?|$)/i.test(trimmed);
  if (!isHls) return null;
  return {
    id: `${prefix}_${idx}`,
    label,
    url: trimmed,
    proxyUrl: buildProxyUrl(trimmed, referer, DEFAULT_UA),
    referer,
    needsProxy,
    isHls: true,
    cdn,
  };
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
// 1. COLA TV (https://api.cltvlv.com)
// =========================================================================
function colaHeaders(): Record<string, string> {
  return {
    'User-Agent': DEFAULT_UA,
    'X-Domain': COLA_DOMAIN,
    Referer: `https://${COLA_DOMAIN}/`,
    Origin: `https://${COLA_DOMAIN}`,
    Accept: 'application/json',
  };
}

function extractColaStreams(obj: any): { blvNames: string[]; streams: FootballStreamOption[] } {
  const blvNames: string[] = [];
  const streams: FootballStreamOption[] = [];
  const ref = `https://${COLA_DOMAIN}/`;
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

async function fetchColaMatches(): Promise<FootballMatch[]> {
  const { response } = await safeFetchExternal(
    `${COLA_API_BASE}/api/matches`,
    { headers: colaHeaders(), signal: AbortSignal.timeout(7000) },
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
    const { blvNames, streams } = extractColaStreams(val);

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

async function resolveColaStreams(slug: string): Promise<FootballStreamOption[]> {
  if (!/^[a-z0-9._-]+$/i.test(slug)) return [];
  try {
    const { response } = await safeFetchExternal(
      `${COLA_API_BASE}/api/match/${encodeURIComponent(slug)}`,
      { headers: colaHeaders(), signal: AbortSignal.timeout(7000) },
      3
    );
    if (response.ok) {
      const read = await readTextLimited(response, 512 * 1024);
      if (read.ok) {
        const root = JSON.parse(read.text);
        const obj = root?.match || root?.data || root;
        const { streams } = extractColaStreams(obj);
        if (streams.length > 0) return streams;
      }
    }
  } catch {}
  const list = await fetchColaMatches().catch(() => []);
  return list.find((m) => m.watchId === slug)?.streams || [];
}

// =========================================================================
// 2. XÔI CHÈ TV (https://xoiche.live/api/matches/)
// =========================================================================
function parseXoiCheResults(rawJson: string): FootballMatch[] {
  const root = JSON.parse(rawJson);
  const results = Array.isArray(root?.results) ? root.results : [];
  const ref = `${XOICHE_BASE}/`;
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

async function fetchXoiCheMatches(): Promise<FootballMatch[]> {
  const headers = { 'User-Agent': DEFAULT_UA, Referer: `${XOICHE_BASE}/`, Accept: 'application/json' };
  const [liveRes, schedRes] = await Promise.allSettled([
    safeFetchExternal(
      `${XOICHE_BASE}/api/matches/?status=live&has_commentator=true&page_size=60&ordering=smart`,
      { headers, signal: AbortSignal.timeout(7000) },
      3
    ),
    safeFetchExternal(
      `${XOICHE_BASE}/api/matches/?status=scheduled&has_commentator=true&page_size=60&ordering=smart`,
      { headers, signal: AbortSignal.timeout(7000) },
      3
    ),
  ]);

  const merged = new Map<string, FootballMatch>();
  for (const res of [liveRes, schedRes]) {
    if (res.status !== 'fulfilled' || !res.value.response.ok) continue;
    const read = await readTextLimited(res.value.response, 1024 * 1024);
    if (!read.ok) continue;
    try {
      for (const m of parseXoiCheResults(read.text)) {
        if (!merged.has(m.id)) merged.set(m.id, m);
      }
    } catch {}
  }
  return Array.from(merged.values());
}

async function resolveXoiCheStreams(slug: string): Promise<FootballStreamOption[]> {
  if (!/^[a-z0-9._-]+$/i.test(slug)) return [];
  const all = await fetchXoiCheMatches().catch(() => []);
  const found = all.find((m) => m.watchId === slug);
  if (found?.streams && found.streams.length > 0) return found.streams;

  // Fallback SSR watch page
  try {
    const { response } = await safeFetchExternal(
      `${XOICHE_BASE}/truc-tiep/${encodeURIComponent(slug)}`,
      { headers: { 'User-Agent': DEFAULT_UA, Referer: `${XOICHE_BASE}/` }, signal: AbortSignal.timeout(7000) },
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
      const opt = makeStreamOption(++idx, 'xc', `Xôi Chè #${idx}`, u, `${XOICHE_BASE}/`, false, 'Xôi Chè');
      if (opt) out.push(opt);
    }
    return dedupeStreams(out);
  } catch {
    return [];
  }
}

// =========================================================================
// 3. GÀ VÀNG TV (https://gavang69.com -> active mirror + /v2/match-streams)
// =========================================================================
async function fetchGaVangMatches(): Promise<FootballMatch[]> {
  const { response, finalUrl } = await safeFetchExternal(
    GAVANG_ENTRY,
    { headers: { 'User-Agent': DEFAULT_UA, Accept: 'text/html' }, signal: AbortSignal.timeout(7500) },
    5
  );
  if (!response.ok) throw new Error(`GaVang HTTP ${response.status}`);
  const read = await readTextLimited(response, 2.5 * 1024 * 1024);
  if (!read.ok) throw new Error(read.error);
  const html = read.text;
  const origin = new URL(finalUrl || GAVANG_ENTRY).origin;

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

async function resolveGaVangStreams(watchRef: string): Promise<FootballStreamOption[]> {
  let watchUrl = watchRef.trim();
  if (!/^https?:\/\//i.test(watchUrl)) {
    const { response: entryRes, finalUrl } = await safeFetchExternal(
      GAVANG_ENTRY,
      { headers: { 'User-Agent': DEFAULT_UA }, signal: AbortSignal.timeout(6000) },
      5
    );
    try {
      await entryRes.body?.cancel();
    } catch {}
    const origin = new URL(finalUrl || GAVANG_ENTRY).origin;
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
  if (!response.ok) return [];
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
// 4. XÔI LẠC TV (https://xoilacz.ca -> active mirror -> list_stream -> .m3u8)
// =========================================================================
async function fetchXoiLacMatches(): Promise<FootballMatch[]> {
  const { response, finalUrl } = await safeFetchExternal(
    XOILAC_ENTRY,
    { headers: { 'User-Agent': DEFAULT_UA, Accept: 'text/html' }, signal: AbortSignal.timeout(7000) },
    5
  );
  if (!response.ok) throw new Error(`XoiLac HTTP ${response.status}`);
  const read = await readTextLimited(response, 2 * 1024 * 1024);
  if (!read.ok) throw new Error(read.error);
  const html = read.text;
  const origin = new URL(finalUrl || XOILAC_ENTRY).origin;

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

async function resolveXoiLacStreams(watchRef: string): Promise<FootballStreamOption[]> {
  let watchUrl = watchRef.trim();
  if (!/^https?:\/\//i.test(watchUrl)) {
    const { response: entryRes, finalUrl } = await safeFetchExternal(
      XOILAC_ENTRY,
      { headers: { 'User-Agent': DEFAULT_UA }, signal: AbortSignal.timeout(6000) },
      5
    );
    try {
      await entryRes.body?.cancel();
    } catch {}
    const origin = new URL(finalUrl || XOILAC_ENTRY).origin;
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
    { headers: { 'User-Agent': DEFAULT_UA, Accept: 'text/html' }, signal: AbortSignal.timeout(7000) },
    5
  );
  if (!response.ok) return [];
  const read = await readTextLimited(response, 1.5 * 1024 * 1024);
  if (!read.ok) return [];
  const watchHtml = read.text;
  const activeOrigin = new URL(finalUrl || watchUrl).origin;

  const listMatch = watchHtml.match(/var\s+list_stream\s*=\s*(\[[\s\S]*?\]);/);
  if (!listMatch?.[1]) return [];

  const serverLabels = Array.from(
    watchHtml.matchAll(/title="([^"]+)"\s+data-link="\d+"/g),
    (m) => decodeEntities(m[1])
  );

  let embedUrls: string[] = [];
  try {
    const parsed = JSON.parse(listMatch[1]);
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
          headers: { 'User-Agent': DEFAULT_UA, Referer: `${activeOrigin}/` },
          signal: AbortSignal.timeout(5500),
        },
        3
      );
      if (!er.ok) return null;
      const erRead = await readTextLimited(er, 512 * 1024);
      if (!erRead.ok) return null;

      const rawStream = (
        erRead.text.match(/var\s+urlStream\s*=\s*["']([^"']+)["']/)?.[1] ||
        erRead.text.match(/https?:\/\/[^\s"'<>\\]+\.(?:m3u8|flv)(?:\?[^\s"'<>\\]*)?/i)?.[0] ||
        ''
      ).replace(/\\\//g, '/');

      if (!rawStream || !isSafePublicHttpUrl(rawStream)) return null;
      const embOrigin = new URL(embUrl).origin;

      // Chuyển .flv sang .m3u8 cùng CDN (tương thích 100% Safari / Apple CarPlay / hls.js!)
      const hlsCandidate = /\.flv(\?|$)/i.test(rawStream)
        ? rawStream.replace(/\.flv(\?|$)/i, '.m3u8$1')
        : rawStream;
      if (!/\.m3u8(\?|$)/i.test(hlsCandidate)) return null;

      // Kiểm chứng nhanh .m3u8 đích có thực sự tồn tại khi vừa đổi từ .flv
      if (hlsCandidate !== rawStream) {
        try {
          const { response: checkRes } = await safeFetchExternal(
            hlsCandidate,
            {
              headers: { 'User-Agent': DEFAULT_UA, Referer: `${embOrigin}/`, Origin: embOrigin },
              signal: AbortSignal.timeout(3500),
            },
            2
          );
          const ok = checkRes.ok;
          const acao = checkRes.headers.get('access-control-allow-origin') || '';
          try {
            await checkRes.body?.cancel();
          } catch {}
          if (!ok) return null;
          return makeStreamOption(i + 1, 'xl', `${label} (HLS)`, hlsCandidate, `${embOrigin}/`, acao !== '*', 'Xôi Lạc');
        } catch {
          return null;
        }
      }

      return makeStreamOption(i + 1, 'xl', `${label} (HLS)`, hlsCandidate, `${embOrigin}/`, false, 'Xôi Lạc');
    })
  );

  const out: FootballStreamOption[] = [];
  for (const s of settled) {
    if (s.status === 'fulfilled' && s.value) out.push(s.value);
  }
  return dedupeStreams(out);
}

// =========================================================================
// SORT & HANDLER
// =========================================================================
function sortMatches(list: FootballMatch[]): FootballMatch[] {
  return [...list].sort((a, b) => {
    if (a.isLive !== b.isLive) return a.isLive ? -1 : 1;
    // Khi cùng đang đấu: ưu tiên trận có stream sẵn (Cola / Xôi Chè) & nhiều BLV
    const aReady = a.streams && a.streams.length > 0 ? 1 : 0;
    const bReady = b.streams && b.streams.length > 0 ? 1 : 0;
    if (a.isLive && aReady !== bReady) return bReady - aReady;
    if (a.isHot !== b.isHot) return a.isHot ? -1 : 1;
    if (a.streamCount !== b.streamCount) return b.streamCount - a.streamCount;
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
  const { request } = context;
  const JSON_HEADERS = buildTrustedJsonHeaders(request);

  if (!isTrustedAppRequest(request)) {
    return new Response(JSON.stringify({ success: false, error: 'Forbidden origin' }), {
      status: 403,
      headers: JSON_HEADERS,
    });
  }

  const reqUrl = new URL(request.url);
  const action = (reqUrl.searchParams.get('action') || 'matches').trim().toLowerCase();

  // 1. ACTION = MATCHES (Danh sách trận đấu trực tiếp & sắp đá từ 4 nguồn BLV Việt)
  if (action === 'matches') {
    const rawSource = (reqUrl.searchParams.get('source') || 'all').trim().toLowerCase();
    const source: 'all' | FootballSourceId =
      rawSource === 'cola' || rawSource === 'xoiche' || rawSource === 'gavang' || rawSource === 'xoilac'
        ? rawSource
        : 'all';
    const forceRefresh = reqUrl.searchParams.get('refresh') === '1';

    const cache = (caches as any).default;
    const cacheKey = new Request(`https://carhub-football.internal/v1/matches?source=${source}`);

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

    const targets: FootballSourceId[] =
      source === 'all' ? ['cola', 'xoiche', 'gavang', 'xoilac'] : [source];

    const runners: Record<FootballSourceId, () => Promise<FootballMatch[]>> = {
      cola: fetchColaMatches,
      xoiche: fetchXoiCheMatches,
      gavang: fetchGaVangMatches,
      xoilac: fetchXoiLacMatches,
    };

    const settled = await Promise.allSettled(targets.map((s) => runners[s]()));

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

    const sorted = sortMatches(allMatches);
    const payload = {
      success: sorted.length > 0 || Object.values(sourceStats).some((s) => s.ok),
      source,
      updatedAt: Date.now(),
      total: sorted.length,
      liveCount: sorted.filter((m) => m.isLive).length,
      sourceStats,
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
    if (!watchId || !['cola', 'xoiche', 'gavang', 'xoilac'].includes(source)) {
      return new Response(
        JSON.stringify({ success: false, error: 'Thiếu thông tin nguồn hoặc mã trận đấu.', streams: [] }),
        { status: 400, headers: JSON_HEADERS }
      );
    }

    try {
      let streams: FootballStreamOption[] = [];
      if (source === 'cola') streams = await resolveColaStreams(watchId);
      else if (source === 'xoiche') streams = await resolveXoiCheStreams(watchId);
      else if (source === 'gavang') streams = await resolveGaVangStreams(watchId);
      else if (source === 'xoilac') streams = await resolveXoiLacStreams(watchId);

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
