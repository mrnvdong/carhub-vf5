import { buildTrustedJsonHeaders, isTrustedAppRequest } from '../functions/_lib/security.ts';
import { handleBmkfOtaRequest } from '../functions/_lib/bmkfOta.ts';
import { handleCinemaDubRequest } from '../functions/_lib/cinemaDub.ts';
import { handleAiSubRequest } from '../functions/_lib/aiSubtitleTranslator.ts';
import { handleWatchSyncRequest } from '../functions/_lib/watchSync.ts';
import {
  getAllStreamingTelemetry,
  getPublicRegistryView,
  getSourceRegistry,
  hasValidScannerKey,
  runDomainScan,
  saveUnifiedTelemetry,
} from '../functions/_lib/sourceScanner.ts';

const UPSTREAM = 'https://carhub-vf5.pages.dev';
const SOURCES_CACHE_KEY = 'https://carhub-sources.internal/v1';

// Static assets served from Cloudflare Edge cache (caches.default) instead of
// proxying every request cross-region to pages.dev.
// - /assets/*  : Vite content-hashed files -> immutable for 1 year
// - icon/manifest : short 1h TTL
function getStaticCachePolicy(pathname) {
  if (pathname.startsWith('/assets/')) return { immutable: true, ttl: 31536000 };
  if (pathname === '/car-icon.svg' || pathname === '/manifest.json') return { immutable: false, ttl: 3600 };
  return null;
}

async function notifyTelegramScanDiff(env, scanRes, triggerLabel) {
  const token = String(env?.TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = String(env?.TELEGRAM_CHAT_ID || '').trim();
  if (!token || !chatId) return;

  const { changed, recovered, degraded, registry } = scanRes;
  if (changed.length === 0 && recovered.length === 0 && degraded.length === 0) return;

  const lines = [`🛰️ <b>CarHub &amp; BMKF TV — Quét nguồn tự động</b> (${triggerLabel})`];
  for (const c of changed) {
    lines.push(`🔄 <b>${c.label}:</b> <code>${c.from}</code> → <code>${c.to}</code>`);
  }
  for (const id of recovered) {
    const s = registry.sources[id];
    if (s && !changed.some((c) => c.id === id)) {
      lines.push(`✅ <b>${s.label}</b> đã hoạt động lại (<code>${s.url}</code>)`);
    }
  }
  for (const id of degraded) {
    const s = registry.sources[id];
    if (s) {
      lines.push(`⚠️ <b>${s.label}</b> tạm không phản hồi (<code>${s.lastError || s.status}</code>)`);
    }
  }
  lines.push(
    `📊 Trực tuyến: <b>${registry.healthyCount}/${registry.totalCount}</b> · KV &amp; API đã đồng bộ.`
  );

  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: lines.join('\n'),
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(7000),
    });
  } catch {}
}

async function handleSourcesEndpoint(request, incomingUrl, env, ctx) {
  const jsonHeaders = {
    ...buildTrustedJsonHeaders(request),
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Scanner-Key',
  };

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: jsonHeaders });
  }

  const isAdmin = hasValidScannerKey(request, env);
  const action = (incomingUrl.searchParams.get('action') || '').trim().toLowerCase();
  const isTelemetry =
    request.method === 'POST' &&
    (incomingUrl.pathname === '/api/sources/telemetry' || action === 'telemetry');

  if (isTelemetry) {
    if (!isAdmin) {
      return new Response(JSON.stringify({ ok: false, error: 'Unauthorized telemetry push' }), {
        status: 401,
        headers: jsonHeaders,
      });
    }
    let payload = {};
    try {
      payload = await request.json();
    } catch {
      return new Response(JSON.stringify({ ok: false, error: 'Invalid JSON payload' }), {
        status: 400,
        headers: jsonHeaders,
      });
    }
    const saved = await saveUnifiedTelemetry(env, payload);
    if (caches?.default && (saved.kvWritten || saved.domainHeal)) {
      ctx.waitUntil(caches.default.delete(new Request(SOURCES_CACHE_KEY)).catch(() => {}));
    }
    if (
      saved.domainHeal &&
      (saved.domainHeal.changed.length > 0 || saved.domainHeal.recovered.length > 0)
    ) {
      ctx.waitUntil(notifyTelegramScanDiff(env, saved.domainHeal, 'Note 8 Fiber Auto-Heal'));
    }
    return new Response(
      JSON.stringify({
        ok: true,
        kvWritten: saved.kvWritten,
        movieSpeed: saved.movieSpeed,
        sportSpeed: saved.sportSpeed,
        tvSpeed: saved.tvSpeed,
        musicSpeed: saved.musicSpeed,
        domainHealed: Boolean(saved.domainHeal),
      }),
      {
        status: 200,
        headers: { ...jsonHeaders, 'Cache-Control': 'no-store' },
      }
    );
  }

  const isScan =
    (request.method === 'POST' &&
      (incomingUrl.pathname === '/api/sources/scan' || action === 'scan' || action === '')) ||
    (request.method === 'GET' && action === 'scan' && isAdmin);

  if (isScan) {
    if (!isAdmin && !isTrustedAppRequest(request)) {
      return new Response(JSON.stringify({ ok: false, error: 'Unauthorized scanner request' }), {
        status: 401,
        headers: jsonHeaders,
      });
    }
    const singleRaw = (incomingUrl.searchParams.get('source') || '').trim().toLowerCase();
    const scanRes = await runDomainScan(env, {
      forceWrite: true,
      ...(singleRaw ? { singleSource: singleRaw } : {}),
    });
    if (caches?.default) {
      ctx.waitUntil(caches.default.delete(new Request(SOURCES_CACHE_KEY)).catch(() => {}));
    }
    if (scanRes.changed.length > 0) {
      ctx.waitUntil(notifyTelegramScanDiff(env, scanRes, isAdmin ? 'Telegram/Admin' : 'CarHub'));
    }
    return new Response(
      JSON.stringify({
        ok: true,
        changed: scanRes.changed,
        recovered: scanRes.recovered,
        degraded: scanRes.degraded,
        kvWritten: scanRes.kvWritten,
        subrequestsUsed: scanRes.subrequestsUsed,
        ...getPublicRegistryView(scanRes.registry),
      }),
      {
        status: 200,
        headers: { ...jsonHeaders, 'Cache-Control': 'no-store' },
      }
    );
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(JSON.stringify({ ok: false, error: 'Method not allowed' }), {
      status: 405,
      headers: jsonHeaders,
    });
  }

  const cache = caches?.default;
  const cacheKey = new Request(SOURCES_CACHE_KEY);
  const bypass = isAdmin && incomingUrl.searchParams.get('fresh') === '1';

  if (cache && !bypass) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) {
        return new Response(request.method === 'HEAD' ? null : hit.body, {
          status: 200,
          headers: {
            ...jsonHeaders,
            'Cache-Control': 'public, max-age=180, s-maxage=180',
            'X-Cache': 'HIT',
          },
        });
      }
    } catch {}
  }

  const [reg, telem] = await Promise.all([
    getSourceRegistry(env, bypass),
    getAllStreamingTelemetry(env, bypass),
  ]);
  const serialized = JSON.stringify(getPublicRegistryView(reg, telem.movieSpeed, telem));
  if (cache) {
    ctx.waitUntil(
      cache
        .put(
          cacheKey,
          new Response(serialized, {
            status: 200,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'public, max-age=180, s-maxage=180',
            },
          })
        )
        .catch(() => {})
    );
  }

  return new Response(request.method === 'HEAD' ? null : serialized, {
    status: 200,
    headers: {
      ...jsonHeaders,
      'Cache-Control': bypass ? 'no-store' : 'public, max-age=180, s-maxage=180',
      'X-Cache': 'MISS',
    },
  });
}

async function serveStaticAsset(request, incomingUrl, policy, ctx) {
  const isHead = request.method === 'HEAD';
  const cache = caches.default;
  const cacheKey = new Request(incomingUrl.origin + incomingUrl.pathname, { method: 'GET' });

  const cached = await cache.match(cacheKey);
  if (cached) {
    const hitHeaders = new Headers(cached.headers);
    hitHeaders.set('x-carhub-edge-cache', 'HIT');
    return new Response(isHead ? null : cached.body, {
      status: cached.status,
      statusText: cached.statusText,
      headers: hitHeaders,
    });
  }

  // Minimal clean upstream headers (no cookie / pragma / cache-control busting)
  const upstreamHeaders = new Headers();
  for (const name of ['accept', 'accept-encoding', 'user-agent']) {
    const v = request.headers.get(name);
    if (v) upstreamHeaders.set(name, v);
  }

  const targetUrl = new URL(incomingUrl.pathname, UPSTREAM);
  const upstreamRes = await fetch(targetUrl.toString(), {
    method: 'GET',
    headers: upstreamHeaders,
    redirect: 'follow',
    cf: { cacheEverything: true, cacheTtl: policy.ttl },
  });

  const ct = (upstreamRes.headers.get('content-type') || '').toLowerCase();
  const cacheable =
    upstreamRes.ok &&
    upstreamRes.status === 200 &&
    // Anti-poisoning: never cache SPA HTML fallback as a JS/CSS asset
    !(policy.immutable && ct.includes('text/html'));

  if (!cacheable) {
    const passHeaders = new Headers(upstreamRes.headers);
    passHeaders.set('cache-control', 'no-store');
    passHeaders.set('x-carhub-edge-cache', 'BYPASS');
    return new Response(isHead ? null : upstreamRes.body, {
      status: upstreamRes.status,
      statusText: upstreamRes.statusText,
      headers: passHeaders,
    });
  }

  const outHeaders = new Headers(upstreamRes.headers);
  outHeaders.delete('set-cookie');
  outHeaders.set(
    'cache-control',
    policy.immutable ? 'public, max-age=31536000, immutable' : `public, max-age=${policy.ttl}`
  );

  const resToCache = new Response(upstreamRes.body, {
    status: upstreamRes.status,
    statusText: upstreamRes.statusText,
    headers: outHeaders,
  });
  const resToReturn = resToCache.clone();
  ctx.waitUntil(cache.put(cacheKey, resToCache).catch(() => {}));

  const missHeaders = new Headers(resToReturn.headers);
  missHeaders.set('x-carhub-edge-cache', 'MISS');
  return new Response(isHead ? null : resToReturn.body, {
    status: resToReturn.status,
    statusText: resToReturn.statusText,
    headers: missHeaders,
  });
}

async function proxyToUpstream(request, incomingUrl) {
  const targetUrl = new URL(incomingUrl.pathname + incomingUrl.search, UPSTREAM);
  const headers = new Headers(request.headers);
  headers.delete('host');
  headers.set('x-forwarded-host', incomingUrl.host);

  const init = {
    method: request.method,
    headers,
    redirect: 'manual',
  };
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    init.body = request.body;
  }

  const upstreamRes = await fetch(targetUrl.toString(), init);
  const outHeaders = new Headers(upstreamRes.headers);
  const loc = outHeaders.get('location');
  if (loc && loc.startsWith(UPSTREAM)) {
    outHeaders.set('location', incomingUrl.origin + loc.slice(UPSTREAM.length));
  }

  return new Response(upstreamRes.body, {
    status: upstreamRes.status,
    statusText: upstreamRes.statusText,
    headers: outHeaders,
  });
}

export default {
  async fetch(request, env, ctx) {
    const incomingUrl = new URL(request.url);
    if (incomingUrl.pathname === '/api/ai-sub') {
      return handleAiSubRequest(request, env, (p) => ctx.waitUntil(p));
    }
    if (incomingUrl.pathname === '/api/cinema-dub') {
      return handleCinemaDubRequest(request, incomingUrl, env);
    }
    if (incomingUrl.pathname === '/api/watch-sync') {
      return handleWatchSyncRequest(request, incomingUrl, env);
    }
    const lowerPath = incomingUrl.pathname.toLowerCase();
    if (
      incomingUrl.pathname === '/api/bmkf-update' ||
      lowerPath === '/downloads/bmkf-tv.apk' ||
      lowerPath === '/downloads/bmk-tv-home.apk'
    ) {
      return handleBmkfOtaRequest(request, incomingUrl, env, (p) => ctx.waitUntil(p));
    }
    if (
      incomingUrl.pathname === '/api/sources' ||
      incomingUrl.pathname === '/api/sources/scan'
    ) {
      return handleSourcesEndpoint(request, incomingUrl, env, ctx);
    }

    const isReadMethod = request.method === 'GET' || request.method === 'HEAD';
    const policy = isReadMethod ? getStaticCachePolicy(incomingUrl.pathname) : null;

    if (policy) {
      try {
        return await serveStaticAsset(request, incomingUrl, policy, ctx);
      } catch {
        // Edge cache failure must never break the app -> fall through to plain proxy
      }
    }

    // '/', '/index.html', '/sw.js', '/api/*' and non-GET requests -> clean proxy
    return proxyToUpstream(request, incomingUrl);
  },

  async scheduled(_controller, env, ctx) {
    const scanRes = await runDomainScan(env);
    if (caches?.default) {
      ctx.waitUntil(caches.default.delete(new Request(SOURCES_CACHE_KEY)).catch(() => {}));
    }
    if (scanRes.changed.length > 0 || scanRes.recovered.length > 0 || scanRes.degraded.length > 0) {
      await notifyTelegramScanDiff(env, scanRes, 'Cron 30m');
    }
  },
};
