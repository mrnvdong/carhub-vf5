// Cloudflare Pages Function fallback for /api/sources (when hit via pages.dev directly)
import { buildTrustedJsonHeaders, isTrustedAppRequest } from '../_lib/security';
import {
  getAllStreamingTelemetry,
  getPublicRegistryView,
  getSourceRegistry,
  hasValidScannerKey,
  runDomainScan,
  saveUnifiedTelemetry,
  type ManagedSourceId,
} from '../_lib/sourceScanner';

export const onRequest: PagesFunction = async (context) => {
  const { request, env } = context;
  const JSON_HEADERS = {
    ...buildTrustedJsonHeaders(request),
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Scanner-Key',
  };

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: JSON_HEADERS });
  }

  const reqUrl = new URL(request.url);
  const action = (reqUrl.searchParams.get('action') || '').trim().toLowerCase();

  if (request.method === 'POST' && action === 'telemetry') {
    if (!hasValidScannerKey(request, env)) {
      return new Response(JSON.stringify({ ok: false, error: 'Unauthorized telemetry push' }), {
        status: 401,
        headers: JSON_HEADERS,
      });
    }
    let payload: any = {};
    try {
      payload = await request.json();
    } catch {
      return new Response(JSON.stringify({ ok: false, error: 'Invalid JSON payload' }), {
        status: 400,
        headers: JSON_HEADERS,
      });
    }
    const saved = await saveUnifiedTelemetry(env, payload);
    return new Response(
      JSON.stringify({
        ok: true,
        movieSpeed: saved.movieSpeed,
        sportSpeed: saved.sportSpeed,
        tvSpeed: saved.tvSpeed,
        musicSpeed: saved.musicSpeed,
        domainHealed: Boolean(saved.domainHeal),
      }),
      {
        status: 200,
        headers: { ...JSON_HEADERS, 'Cache-Control': 'no-store' },
      }
    );
  }

  if (request.method === 'POST' || action === 'scan') {
    const keyValid = hasValidScannerKey(request, env);
    if (!keyValid && !isTrustedAppRequest(request)) {
      return new Response(JSON.stringify({ ok: false, error: 'Unauthorized scanner request' }), {
        status: 401,
        headers: JSON_HEADERS,
      });
    }
    const singleRaw = (reqUrl.searchParams.get('source') || '').trim().toLowerCase() as ManagedSourceId;
    const scanRes = await runDomainScan(env, {
      forceWrite: true,
      ...(singleRaw ? { singleSource: singleRaw } : {}),
    });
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
      { status: 200, headers: { ...JSON_HEADERS, 'Cache-Control': 'no-store' } }
    );
  }

  const [reg, telem] = await Promise.all([
    getSourceRegistry(env),
    getAllStreamingTelemetry(env),
  ]);
  return new Response(JSON.stringify(getPublicRegistryView(reg, telem.movieSpeed, telem)), {
    status: 200,
    headers: { ...JSON_HEADERS, 'Cache-Control': 'public, max-age=60, s-maxage=60' },
  });
};
