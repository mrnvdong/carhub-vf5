const UPSTREAM = 'https://carhub-vf5.pages.dev';

// Static assets served from Cloudflare Edge cache (caches.default) instead of
// proxying every request cross-region to pages.dev.
// - /assets/*  : Vite content-hashed files -> immutable for 1 year
// - icon/manifest : short 1h TTL
function getStaticCachePolicy(pathname) {
  if (pathname.startsWith('/assets/')) return { immutable: true, ttl: 31536000 };
  if (pathname === '/car-icon.svg' || pathname === '/manifest.json') return { immutable: false, ttl: 3600 };
  return null;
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
};
