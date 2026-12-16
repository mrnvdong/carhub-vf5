// Global Cloudflare Edge OTA Update Handler for BMKF TV (com.bmkf.tv)
// Serves both OTA JSON manifests (/api/bmkf-update) and cached binary APK downloads
// (/api/bmkf-update?action=apk&v=<versionCode> and /downloads/BMKF-TV.apk) from CARHUB_KV.

export interface BmkfOtaManifest {
  appId: string;
  versionCode: number;
  versionName: string;
  sha256: string;
  sizeBytes: number;
  minSupportedVersionCode?: number;
  forceUpdate?: boolean;
  releaseNotes?: string;
  publishedAt?: string;
  customApkUrl?: string;
}

const DEFAULT_APP_ID = 'com.bmkf.tv';
const LAUNCHER_APP_ID = 'vn.nvdong.bmklauncher';
const PRIMARY_ORIGIN = 'https://car.nguyendong.cv';
const FALLBACK_ORIGIN = 'https://carhub-vf5.pages.dev';

function sanitizeAppId(raw: string | null): string {
  const clean = (raw || '').trim().toLowerCase();
  if (!clean || clean === DEFAULT_APP_ID) return DEFAULT_APP_ID;
  return /^[a-z0-9._-]{3,64}$/.test(clean) ? clean : DEFAULT_APP_ID;
}

function getKvKeys(appId: string): { manifestKey: string; apkKey: string } {
  if (appId === DEFAULT_APP_ID) {
    return {
      manifestKey: 'bmkf_tv_ota:manifest_v1',
      apkKey: 'bmkf_tv_ota:apk_latest',
    };
  }
  return {
    manifestKey: `ota:${appId}:manifest_v1`,
    apkKey: `ota:${appId}:apk_latest`,
  };
}

export async function handleBmkfOtaRequest(
  request: Request,
  incomingUrl: URL,
  env: any,
  waitUntil?: (promise: Promise<any>) => void
): Promise<Response> {
  const corsHeaders: Record<string, string> = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Range, If-None-Match',
    'X-Content-Type-Options': 'nosniff',
  };

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(JSON.stringify({ ok: false, error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  const isHead = request.method === 'HEAD';
  const lowerPath = incomingUrl.pathname.toLowerCase();
  const isLauncherDirectDownload = lowerPath === '/downloads/bmk-tv-home.apk';
  const isBmkfDirectDownload = lowerPath === '/downloads/bmkf-tv.apk';
  const isDirectDownloadPath = isBmkfDirectDownload || isLauncherDirectDownload;
  const appId = isLauncherDirectDownload
    ? LAUNCHER_APP_ID
    : sanitizeAppId(incomingUrl.searchParams.get('app'));
  const action = (incomingUrl.searchParams.get('action') || '').trim().toLowerCase();
  const isApkDownload = action === 'apk' || isDirectDownloadPath;
  const kv = env?.CARHUB_KV;

  if (!kv) {
    return new Response(
      JSON.stringify({ ok: false, available: false, error: 'KV namespace unavailable' }),
      {
        status: 200,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      }
    );
  }

  const { manifestKey, apkKey } = getKvKeys(appId);

  if (isApkDownload) {
    const requestedVersion = (incomingUrl.searchParams.get('v') || '').trim();
    const cache = (globalThis as any).caches?.default;
    const edgeCacheKey =
      requestedVersion && /^\d+$/.test(requestedVersion)
        ? new Request(`https://bmkf-ota-apk.internal/${appId}/v${requestedVersion}`, {
            method: 'GET',
          })
        : null;

    if (cache && edgeCacheKey) {
      try {
        const hit = await cache.match(edgeCacheKey);
        if (hit) {
          const hitHeaders = new Headers(hit.headers);
          hitHeaders.set('X-OTA-Cache', 'HIT');
          return new Response(isHead ? null : hit.body, {
            status: 200,
            headers: hitHeaders,
          });
        }
      } catch {}
    }

    const [manifest, apkBuffer] = await Promise.all([
      kv.get(manifestKey, 'json').catch(() => null) as Promise<BmkfOtaManifest | null>,
      kv.get(apkKey, 'arrayBuffer').catch(() => null) as Promise<ArrayBuffer | null>,
    ]);

    if (!apkBuffer || apkBuffer.byteLength < 1024) {
      return new Response(
        JSON.stringify({ ok: false, error: 'APK binary has not been uploaded yet' }),
        {
          status: 404,
          headers: {
            ...corsHeaders,
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        }
      );
    }

    const verName = String(manifest?.versionName || 'latest').replace(/[^a-zA-Z0-9._-]/g, '');
    const sha256 = String(manifest?.sha256 || '').trim().toLowerCase();
    const isImmutableMatch =
      Boolean(edgeCacheKey) &&
      manifest != null &&
      Number(requestedVersion) === Number(manifest.versionCode);

    const filePrefix = appId === LAUNCHER_APP_ID ? 'BMK-TV-Home' : 'BMKF-TV';
    const apkHeaders: Record<string, string> = {
      ...corsHeaders,
      'Content-Type': 'application/vnd.android.package-archive',
      'Content-Disposition': `attachment; filename="${filePrefix}-v${verName}.apk"`,
      'Content-Length': String(apkBuffer.byteLength),
      'Cache-Control': isImmutableMatch
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=60, s-maxage=60',
      'X-OTA-Cache': 'MISS',
    };
    if (sha256) {
      apkHeaders['ETag'] = `"${sha256}"`;
      apkHeaders['X-APK-SHA256'] = sha256;
    }

    if (cache && edgeCacheKey && isImmutableMatch && waitUntil) {
      const toCache = new Response(apkBuffer, { status: 200, headers: apkHeaders });
      waitUntil(cache.put(edgeCacheKey, toCache).catch(() => {}));
    }

    return new Response(isHead ? null : apkBuffer, {
      status: 200,
      headers: apkHeaders,
    });
  }

  // Manifest JSON mode
  const rawManifest = (await kv
    .get(manifestKey, 'json')
    .catch(() => null)) as BmkfOtaManifest | null;

  if (!rawManifest || !rawManifest.versionCode) {
    return new Response(
      JSON.stringify({
        ok: true,
        available: false,
        appId,
        versionCode: 0,
        versionName: '0.0.0',
      }),
      {
        status: 200,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=30, s-maxage=30',
        },
      }
    );
  }

  const vCode = Number(rawManifest.versionCode) || 0;
  const appQuery = appId === DEFAULT_APP_ID ? '' : `&app=${encodeURIComponent(appId)}`;
  const primaryApkUrl =
    rawManifest.customApkUrl ||
    `${PRIMARY_ORIGIN}/api/bmkf-update?action=apk&v=${vCode}${appQuery}`;
  const fallbackApkUrl = `${FALLBACK_ORIGIN}/api/bmkf-update?action=apk&v=${vCode}${appQuery}`;

  const responsePayload = {
    ok: true,
    available: true,
    appId: rawManifest.appId || appId,
    versionCode: vCode,
    versionName: String(rawManifest.versionName || ''),
    sha256: String(rawManifest.sha256 || '').toLowerCase(),
    sizeBytes: Number(rawManifest.sizeBytes) || 0,
    minSupportedVersionCode: Number(rawManifest.minSupportedVersionCode) || 1,
    forceUpdate: Boolean(rawManifest.forceUpdate),
    releaseNotes: String(rawManifest.releaseNotes || ''),
    publishedAt: String(rawManifest.publishedAt || ''),
    apkUrl: primaryApkUrl,
    fallbackApkUrl,
    directDownloadUrl:
      appId === LAUNCHER_APP_ID
        ? `${PRIMARY_ORIGIN}/downloads/BMK-TV-Home.apk`
        : `${PRIMARY_ORIGIN}/downloads/BMKF-TV.apk`,
  };

  return new Response(isHead ? null : JSON.stringify(responsePayload), {
    status: 200,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=45, s-maxage=45',
    },
  });
}
