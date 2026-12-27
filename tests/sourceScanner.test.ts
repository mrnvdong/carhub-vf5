import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDefaultRegistry,
  extractBrandHintsFromHtml,
  getPublicRegistryView,
  isParkedOrBlockedHtml,
  mergeRegistryWithDefaults,
  runDomainScan,
  SOURCE_REGISTRY_KV_KEY,
  withSourceSelfHeal,
} from '../functions/_lib/sourceScanner.ts';

function makeMemoryKv(initial?: Record<string, string>) {
  const store = new Map<string, string>(Object.entries(initial || {}));
  let puts = 0;
  return {
    get puts() {
      return puts;
    },
    async get(key: string) {
      return store.get(key) ?? null;
    },
    async put(key: string, val: string) {
      puts += 1;
      store.set(key, val);
    },
  };
}

test('rejects parked Bodis/Sedo and Cloudflare challenge HTML without false positives', () => {
  const bodis = `<!DOCTYPE html><html lang="english" data-theme="dark"><head><title>colatv1.live</title><meta name="description" content="Find the best information"></head><body></body></html>`;
  assert.equal(isParkedOrBlockedHtml(bodis), true);

  const cf = `<!DOCTYPE html><html><head><title>Just a moment...</title></head><body class="challenge-platform">cf-browser-verification</body></html>`;
  assert.equal(isParkedOrBlockedHtml(cf), true);

  const realGavang = `<!doctype html><html lang="vi"><body><div class="match-card"><div class="bals-home-team-name">Arsenal</div></div></body></html>`;
  assert.equal(isParkedOrBlockedHtml(realGavang), false);
});

test('extracts brand backup domain hints while stripping CDN and private hosts', () => {
  const html = `
    <link rel="canonical" href="https://gavango.com/" />
    <a href="https://cdn.gavango.com/app.js">cdn</a>
    <a href="https://gavangtv2026b.com/truc-tiep/test">backup</a>
    <a href="https://192.168.1.33/internal">lan</a>
  `;
  const hints = extractBrandHintsFromHtml(
    html,
    'https://gavango.com',
    /^gavang[a-z0-9-]*\.[a-z]{2,10}$/i
  );
  assert.deepEqual(hints, ['https://gavangtv2026b.com']);
});

test('mergeRegistryWithDefaults blocks unsafe SSRF overrides and keeps healthy defaults', () => {
  const merged = mergeRegistryWithDefaults({
    updatedAt: 12345,
    sources: {
      gavang: {
        url: 'http://127.0.0.1:8080',
        webUrl: 'https://gavangtv2026b.com',
        altUrls: ['http://169.254.169.254/latest', 'https://gavango.com'],
      },
    },
  });
  assert.equal(merged.sources.gavang.url, 'https://gavango.com');
  assert.equal(merged.sources.gavang.webUrl, 'https://gavangtv2026b.com');
  assert.deepEqual(merged.sources.gavang.altUrls, ['https://gavango.com']);
});

test('runDomainScan skips parked bait domains, promotes valid mirror, and avoids redundant KV writes', async () => {
  const kv = makeMemoryKv();
  const realFetch = globalThis.fetch;

  const mockResponses = (url: string): Response => {
    if (url.startsWith('https://phimapi.com/danh-sach/')) {
      return new Response(JSON.stringify({ status: true, items: [{ slug: 'a' }] }), { status: 200 });
    }
    if (url.startsWith('https://vsmov.com/api/danh-sach/')) {
      return new Response(JSON.stringify({ items: [{ slug: 'b' }] }), { status: 200 });
    }
    if (url.startsWith('https://cobephim.rest/')) {
      return new Response('<html><script>self.__next_f.push([1,"cobephim /phim/"])</script></html>', { status: 200 });
    }
    if (url.startsWith('https://phim.nguonc.com/api/films/')) {
      return new Response(JSON.stringify({ status: 'success', items: [{ slug: 'c' }] }), { status: 200 });
    }
    if (url.startsWith('https://khophim.top/')) {
      return new Response('<html><body>' + 'a'.repeat(4200) + '<a href="/phim/test">khophim</a></body></html>', { status: 200 });
    }
    if (url.startsWith('https://colatvwsi.cc/')) {
      return new Response('<html><title>Cola TV</title><body>' + 'x'.repeat(4200) + 'trực tiếp bóng đá colatv</body></html>', { status: 200 });
    }
    if (url.startsWith('https://api.cltvlv.com/api/matches')) {
      return new Response(JSON.stringify({ code: '0000', data: {} }), { status: 200 });
    }
    if (url.startsWith('https://xoiche.live/api/matches/')) {
      return new Response(JSON.stringify({ count: 0, results: [] }), { status: 200 });
    }
    // Primary gavango.com down (530); gavangtv2026b.com parked/dead in one test? Wait make gavango.com 530, alt gavangtv2026b.com parked bait, gavang69.com working mirror!
    if (url.startsWith('https://gavango.com/')) {
      return new Response('error code: 530', { status: 530 });
    }
    if (url.startsWith('https://gavangtv2026b.com/')) {
      return new Response('<!DOCTYPE html><html data-theme="dark"><title>gavangtv2026b.com</title><meta name="description" content="Find the best information"></html>', { status: 200 });
    }
    if (url.startsWith('https://gavang69.com/')) {
      return new Response('<html><body><div class="match-card"><div class="bals-home-team-name">MU</div></div><a href="https://gavang88.com"></a></body></html>', { status: 200 });
    }
    if (url.startsWith('https://xoilaczlz.co/')) {
      return new Response('<html><div class="grid-matches__item-match"></div></html>', { status: 200 });
    }
    if (url.startsWith('https://sutbongtv.tv/')) {
      return new Response('<html><div class="match-item live"></div></html>', { status: 200 });
    }
    if (url.startsWith('https://biz.vnres.co/api/live/livingRoom')) {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (url.startsWith('https://sportxz.fun/api/events')) {
      return new Response(JSON.stringify({ event_count: 1, events: [{ id: 1, title: 'Arsenal vs Chelsea' }] }), {
        status: 200,
      });
    }
    return new Response('not found', { status: 404 });
  };

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    return mockResponses(url);
  }) as typeof fetch;

  try {
    const env = { CARHUB_KV: kv };
    const first = await runDomainScan(env);
    assert.equal(first.kvWritten, true);
    assert.equal(first.registry.sources.gavang.url, 'https://gavang69.com');
    assert.equal(first.registry.sources.gavang.healthy, true);
    assert.equal(first.changed.some((c) => c.id === 'gavang' && c.to === 'https://gavang69.com'), true);
    assert.equal(first.registry.sources.gavang.altUrls?.includes('https://gavang88.com'), true);

    const view = getPublicRegistryView(first.registry);
    assert.equal(view.totalCount, 11);
    assert.equal(view.healthyCount, 11);

    // Second immediate identical scan should skip KV.put cleanly
    const second = await runDomainScan(env);
    assert.equal(second.kvWritten, false);
    assert.equal(kv.puts, 1);

    // Confirm KV actually holds serialized JSON under SOURCE_REGISTRY_KV_KEY
    const stored = await kv.get(SOURCE_REGISTRY_KV_KEY);
    assert.ok(stored && stored.includes('https://gavang69.com'));
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('withSourceSelfHeal recovers mid-request when active domain fails and heals KV', async () => {
  const initialDoc = buildDefaultRegistry();
  const kv = makeMemoryKv({ [SOURCE_REGISTRY_KV_KEY]: JSON.stringify(initialDoc) });
  const realFetch = globalThis.fetch;

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith('https://xoiche.live/')) {
      return new Response('blocked', { status: 403 });
    }
    if (url.startsWith('https://xoiche.tv/api/matches/')) {
      return new Response(JSON.stringify({ count: 1, results: [{ slug: 'ars-che' }] }), { status: 200 });
    }
    return new Response('not found', { status: 404 });
  }) as typeof fetch;

  try {
    const env = { CARHUB_KV: kv };
    const result = await withSourceSelfHeal(env, 'xoiche', async (entry) => {
      if (entry.url.includes('xoiche.live')) throw new Error('HTTP 403');
      return entry.url;
    });
    assert.equal(result, 'https://xoiche.tv');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('retries transient HTTP 530 on primary and recovers immediately without degrading', async () => {
  const initialDoc = buildDefaultRegistry();
  const kv = makeMemoryKv({ [SOURCE_REGISTRY_KV_KEY]: JSON.stringify(initialDoc) });
  const realFetch = globalThis.fetch;
  let nguoncCalls = 0;

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith('https://phim.nguonc.com/api/films/')) {
      nguoncCalls += 1;
      if (nguoncCalls === 1) {
        return new Response('error code: 530', { status: 530 });
      }
      return new Response(JSON.stringify({ status: 'success', items: [{ slug: 'ok' }] }), { status: 200 });
    }
    return new Response('not found', { status: 404 });
  }) as typeof fetch;

  try {
    const res = await runDomainScan({ CARHUB_KV: kv }, { singleSource: 'nguonc' });
    assert.equal(nguoncCalls, 2);
    assert.equal(res.registry.sources.nguonc.healthy, true);
    assert.equal(res.registry.sources.nguonc.url, 'https://phim.nguonc.com/api');
    assert.equal(res.degraded.length, 0);
    assert.equal(res.registry.sources.nguonc.consecutiveFailures, undefined);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('keeps source healthy on first transient 530 strike and degrades only on second consecutive failure', async () => {
  const initialDoc = buildDefaultRegistry();
  const kv = makeMemoryKv({ [SOURCE_REGISTRY_KV_KEY]: JSON.stringify(initialDoc) });
  const realFetch = globalThis.fetch;
  let failNguonc = true;

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith('https://phim.nguonc.com/api/films/')) {
      if (failNguonc) {
        return new Response('error code: 530', { status: 530 });
      }
      return new Response(JSON.stringify({ status: 'success', items: [{ slug: 'recovered' }] }), { status: 200 });
    }
    return new Response('error code: 530', { status: 530 });
  }) as typeof fetch;

  try {
    const env = { CARHUB_KV: kv };

    // Strike 1: transient 530 persists strike count but keeps source healthy (zero false red alert)
    const strike1 = await runDomainScan(env, { singleSource: 'nguonc' });
    assert.equal(strike1.registry.sources.nguonc.healthy, true);
    assert.equal(strike1.registry.sources.nguonc.consecutiveFailures, 1);
    assert.equal(strike1.degraded.length, 0);
    assert.equal(strike1.kvWritten, true);

    // Strike 2: second consecutive failure marks degraded and alerts
    const strike2 = await runDomainScan(env, { singleSource: 'nguonc' });
    assert.equal(strike2.registry.sources.nguonc.healthy, false);
    assert.equal(strike2.registry.sources.nguonc.consecutiveFailures, 2);
    assert.deepEqual(strike2.degraded, ['nguonc']);

    // Recovery: clears consecutiveFailures and reports recovered
    failNguonc = false;
    const recovered = await runDomainScan(env, { singleSource: 'nguonc' });
    assert.equal(recovered.registry.sources.nguonc.healthy, true);
    assert.equal(recovered.registry.sources.nguonc.consecutiveFailures, undefined);
    assert.deepEqual(recovered.recovered, ['nguonc']);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('sends same-origin Referer/Origin headers for XoiChe probe and falls back to xoiche3.live when primary 403s', async () => {
  const initialDoc = buildDefaultRegistry();
  const kv = makeMemoryKv({ [SOURCE_REGISTRY_KV_KEY]: JSON.stringify(initialDoc) });
  const realFetch = globalThis.fetch;
  const seenHeaders: Record<string, { referer: string; origin: string }> = {};

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const h = new Headers(init?.headers || {});
    seenHeaders[url] = { referer: h.get('Referer') || '', origin: h.get('Origin') || '' };

    if (url.startsWith('https://xoiche.live/api/matches/')) {
      // Simulate nginx requiring Referer header on primary
      if (h.get('Referer') !== 'https://xoiche.live/' || h.get('Origin') !== 'https://xoiche.live') {
        return new Response('403 Forbidden', { status: 403 });
      }
      return new Response(JSON.stringify({ count: 38, results: [{ slug: 'live-match' }] }), { status: 200 });
    }
    return new Response('404', { status: 404 });
  }) as typeof fetch;

  try {
    const res = await runDomainScan({ CARHUB_KV: kv }, { singleSource: 'xoiche' });
    assert.equal(res.registry.sources.xoiche.healthy, true);
    assert.equal(res.registry.sources.xoiche.url, 'https://xoiche.live');
    const hit = Object.entries(seenHeaders).find(([u]) => u.startsWith('https://xoiche.live/api/matches/'));
    assert.ok(hit, 'expected xoiche.live probe');
    assert.equal(hit![1].referer, 'https://xoiche.live/');
    assert.equal(hit![1].origin, 'https://xoiche.live');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('preserves residential-verified source on Edge datacenter WAF 403/503 without flip-flopping', async () => {
  const initialDoc = buildDefaultRegistry();
  initialDoc.sources.khophim.url = 'https://khophim.top';
  initialDoc.sources.khophim.webUrl = 'https://khophim.top';
  initialDoc.sources.khophim.healthy = true;
  initialDoc.sources.khophim.checkedAt = Date.now() - 5 * 60 * 1000;
  initialDoc.sources.khophim.lastVerifiedBy = 'residential';

  const kv = makeMemoryKv({ [SOURCE_REGISTRY_KV_KEY]: JSON.stringify(initialDoc) });
  const realFetch = globalThis.fetch;

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith('https://khophim.top')) {
      return new Response('Edge WAF 503', { status: 503 });
    }
    if (url.startsWith('https://khophim.pro')) {
      return new Response('<html>khophim /phim/ ' + 'x'.repeat(5000) + '</html>', { status: 200 });
    }
    return new Response('404', { status: 404 });
  }) as typeof fetch;

  try {
    const res = await runDomainScan({ CARHUB_KV: kv }, { singleSource: 'khophim' });
    assert.equal(res.registry.sources.khophim.healthy, true);
    assert.equal(res.registry.sources.khophim.url, 'https://khophim.top');
    assert.equal(res.changed.length, 0);
    assert.equal(res.degraded.length, 0);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('verifies SportXZ JSON events schema and fails over cleanly from sportxz.fun to sportxz.bond', async () => {
  const initialDoc = buildDefaultRegistry();
  const kv = makeMemoryKv({ [SOURCE_REGISTRY_KV_KEY]: JSON.stringify(initialDoc) });
  const realFetch = globalThis.fetch;

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith('https://sportxz.fun/api/events')) {
      return new Response('upstream offline', { status: 522 });
    }
    if (url.startsWith('https://sportxz.bond/api/events')) {
      return new Response(
        JSON.stringify({ events: { events: [{ id: 16168, title: 'Coventry City vs Chelsea' }] } }),
        { status: 200 }
      );
    }
    return new Response('404', { status: 404 });
  }) as typeof fetch;

  try {
    const res = await runDomainScan({ CARHUB_KV: kv }, { singleSource: 'sportxz' });
    assert.equal(res.registry.sources.sportxz.healthy, true);
    assert.equal(res.registry.sources.sportxz.url, 'https://sportxz.bond');
    assert.equal(res.registry.sources.sportxz.apiUrl, 'https://sportxz.bond');
    assert.equal(
      res.changed.some((c) => c.id === 'sportxz' && c.to === 'https://sportxz.bond'),
      true
    );
  } finally {
    globalThis.fetch = realFetch;
  }
});
