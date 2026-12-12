// Cloudflare Pages Function fallback for /api/sources (when hit via pages.dev directly)
import { buildTrustedJsonHeaders, isTrustedAppRequest } from '../_lib/security';
import {
  getPublicRegistryView,
  getSourceRegistry,
  hasValidScannerKey,
  runDomainScan,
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
  if (request.method === 'POST' || reqUrl.searchParams.get('action') === 'scan') {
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

  const reg = await getSourceRegistry(env);
  return new Response(JSON.stringify(getPublicRegistryView(reg)), {
    status: 200,
    headers: { ...JSON_HEADERS, 'Cache-Control': 'public, max-age=60, s-maxage=60' },
  });
};
