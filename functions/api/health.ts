// Cloudflare Pages Function: /api/health
// Tổng hợp tình trạng sức khỏe hệ thống CarHub VF5 (KV, TTS, các nguồn Phim/TV/Báo) — Edge Cache 60s thực.

import { getSourceRegistry } from '../_lib/sourceScanner';
import { FREE_GLOBAL_SPORTS_CHANNELS } from '../_lib/freeGlobalSports';

const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

async function pingUpstream(
  name: string,
  url: string,
  timeoutMs = 4500,
  extraHeaders?: Record<string, string>
) {
  const t0 = Date.now();
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'User-Agent': UA,
        Accept: 'application/json, text/html, */*',
        ...(extraHeaders || {}),
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    try {
      await res.body?.cancel();
    } catch {}
    return {
      name,
      ok: res.ok,
      status: res.status,
      latencyMs: Date.now() - t0,
    };
  } catch (err: any) {
    return {
      name,
      ok: false,
      status: 0,
      latencyMs: Date.now() - t0,
      error: err?.name === 'TimeoutError' ? 'timeout' : 'network_error',
    };
  }
}

export async function onRequestGet(context: any) {
  const { env } = context;

  const cache = (caches as any).default;
  const cacheKey = new Request('https://carhub-health.internal/v8');
  if (cache) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) {
        return new Response(hit.body, {
          status: hit.status,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'public, max-age=60, s-maxage=60',
            'X-Content-Type-Options': 'nosniff',
            'X-Cache': 'HIT',
          },
        });
      }
    } catch {}
  }

  const reg = await getSourceRegistry(env);
  const s = reg.sources;
  const colaApi = (s.cola.apiUrl || 'https://api.cltvlv.com').replace(/\/+$/, '');
  const xoicheApi = (s.xoiche.apiUrl || s.xoiche.url || 'https://xoiche.live').replace(/\/+$/, '');
  const sutbongApi = s.sutbong.apiUrl || 'https://biz.vnres.co/api/live/livingRoom';
  const sportxzApi = (s.sportxz?.apiUrl || s.sportxz?.url || 'https://sportxz.fun').replace(/\/+$/, '');

  const checks = await Promise.all([
    pingUpstream('note8-relay', 'https://music.nguyendong.cv/api/health'),
    pingUpstream('kkphim', `${s.kkphim.apiUrl.replace(/\/+$/, '')}/danh-sach/phim-moi-cap-nhat-v3?page=1`),
    pingUpstream('vsmov', `${s.vsmov.apiUrl.replace(/\/+$/, '')}/danh-sach/phim-moi-cap-nhat?page=1`),
    pingUpstream('cobephim', `${s.cobephim.webUrl.replace(/\/+$/, '')}/`),
    pingUpstream('nguonc', `${s.nguonc.apiUrl.replace(/\/+$/, '')}/films/phim-moi-cap-nhat?page=1`, 4500, {
      Referer: `${(s.nguonc.webUrl || 'https://phim.nguonc.com').replace(/\/+$/, '')}/`,
    }),
    pingUpstream('showbox-4k', 'https://v3-cinemeta.strem.io/catalog/movie/top.json'),
    pingUpstream('baomoi', 'https://baomoi.com/'),
    pingUpstream('colatv', `${colaApi}/api/matches`),
    pingUpstream('xoiche', `${xoicheApi}/api/matches/?status=live&page_size=1`, 4500, {
      Referer: `${xoicheApi}/`,
      Origin: xoicheApi,
    }),
    pingUpstream('sutbong', sutbongApi),
    pingUpstream('sportxz', `${sportxzApi}/api/events`, 4500, {
      Referer: `${sportxzApi}/`,
      Origin: sportxzApi,
    }),
    pingUpstream(
      'fast-sports',
      FREE_GLOBAL_SPORTS_CHANNELS[0]?.mirrors[0] || 'https://bein-xtra-bein.amagi.tv/playlist.m3u8'
    ),
  ]);

  const healthyCount = checks.filter((c) => c.ok).length;
  const ttsProvider = env?.AZURE_SPEECH_KEY
    ? 'azure-neural'
    : env?.FPT_TTS_API_KEY
    ? 'fpt-neural'
    : env?.VIENEU_API_URL
    ? 'vieneu-neural'
    : 'google-fallback';

  const body = {
    status: healthyCount >= 4 ? 'ok' : healthyCount >= 2 ? 'degraded' : 'down',
    timestamp: new Date().toISOString(),
    kvBound: Boolean(env?.CARHUB_KV),
    ttsProvider,
    domainScanner: {
      updatedAt: reg.updatedAt,
      lastScanAt: reg.lastScanAt,
      healthyCount: reg.healthyCount,
      totalCount: reg.totalCount,
      recentChanges: (reg.recentChanges || []).slice(0, 5),
    },
    upstreams: checks,
  };

  const serialized = JSON.stringify(body);
  const status = body.status === 'down' ? 503 : 200;

  if (cache && status === 200) {
    context.waitUntil(
      cache.put(
        cacheKey,
        new Response(serialized, {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'public, max-age=60, s-maxage=60',
          },
        })
      )
    );
  }

  return new Response(serialized, {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': status === 200 ? 'public, max-age=60, s-maxage=60' : 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Cache': 'MISS',
    },
  });
}
