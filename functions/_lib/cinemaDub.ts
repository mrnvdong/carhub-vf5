// Global Cloudflare Edge Tier-2 Cinema Voice Stem Delivery ("★ Thuyết Minh Rạp 48kHz")
// Serves manifest JSON + 5-minute Ogg Opus (32 kbps) standalone narrator stems from R2 or CARHUB_KV ($0 egress!).
//
// Endpoints:
//   GET /api/cinema-dub?action=catalog
//   GET /api/cinema-dub?imdb=tt15239678&ep=1&voice=male
//   GET /api/cinema-dub?action=chapter&imdb=tt15239678&ep=1&voice=male&ch=0

const PRIMARY_ORIGIN = 'https://car.nguyendong.cv';
const FALLBACK_ORIGIN = 'https://carhub-vf5.pages.dev';

function cleanImdb(raw: string | null): string {
  const s = (raw || '').trim().toLowerCase();
  return /^tt\d{5,12}$/.test(s) ? s : '';
}

function cleanVoice(raw: string | null): string {
  const s = (raw || 'male').trim().toLowerCase();
  return s === 'female' ? 'female' : 'male';
}

function cleanInt(raw: string | null, fallback: number, minVal: number, maxVal: number): number {
  const n = Number.parseInt((raw || '').trim(), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(minVal, Math.min(maxVal, n));
}

async function readTextFromStore(env: any, key: string): Promise<string | null> {
  if (env?.DUB_R2) {
    const obj = await env.DUB_R2.get(key);
    if (obj) return await obj.text();
  }
  if (env?.CARHUB_KV) {
    return await env.CARHUB_KV.get(key, 'text');
  }
  return null;
}

async function readBinaryFromStore(env: any, key: string): Promise<ArrayBuffer | null> {
  if (env?.DUB_R2) {
    const obj = await env.DUB_R2.get(key);
    if (obj) return await obj.arrayBuffer();
  }
  if (env?.CARHUB_KV) {
    return await env.CARHUB_KV.get(key, 'arrayBuffer');
  }
  return null;
}

export async function handleCinemaDubRequest(
  request: Request,
  incomingUrl: URL,
  env: any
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
  const action = (incomingUrl.searchParams.get('action') || '').trim().toLowerCase();

  // 1. Global Tier-2 Catalog listing
  if (action === 'catalog') {
    const raw = await readTextFromStore(env, 'cinema_dub:catalog_v1');
    let items: any[] = [];
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.items)) items = parsed.items;
      } catch {}
    }
    return new Response(
      JSON.stringify({ ok: true, count: items.length, items }),
      {
        status: 200,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=120',
        },
      }
    );
  }

  const imdb = cleanImdb(incomingUrl.searchParams.get('imdb'));
  if (!imdb) {
    return new Response(
      JSON.stringify({ ok: true, available: false, reason: 'missing_or_invalid_imdb' }),
      {
        status: 200,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=60',
        },
      }
    );
  }

  const ep = cleanInt(incomingUrl.searchParams.get('ep'), 1, 1, 9999);
  const voice = cleanVoice(incomingUrl.searchParams.get('voice'));

  // 2. Binary 5-minute Ogg Opus chapter stream (with Range support for instant TV MediaPlayer seeking!)
  if (action === 'chapter') {
    const ch = cleanInt(incomingUrl.searchParams.get('ch'), 0, 0, 200);
    const key = `cinema_dub:${imdb}:ep${ep}:${voice}:ch:${ch}`;
    const buf = await readBinaryFromStore(env, key);
    if (!buf || buf.byteLength < 128) {
      return new Response(JSON.stringify({ ok: false, error: 'chapter_not_found' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
      });
    }

    const totalLen = buf.byteLength;
    const baseHeaders: Record<string, string> = {
      ...corsHeaders,
      'Content-Type': 'audio/ogg',
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'public, max-age=604800, immutable',
    };

    const rangeHeader = request.headers.get('Range');
    if (rangeHeader && rangeHeader.startsWith('bytes=')) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
      if (m) {
        const start = m[1] ? Number.parseInt(m[1], 10) : 0;
        const end = m[2] ? Math.min(totalLen - 1, Number.parseInt(m[2], 10)) : totalLen - 1;
        if (Number.isFinite(start) && Number.isFinite(end) && start >= 0 && start <= end && end < totalLen) {
          const slice = buf.slice(start, end + 1);
          return new Response(isHead ? null : slice, {
            status: 206,
            headers: {
              ...baseHeaders,
              'Content-Range': `bytes ${start}-${end}/${totalLen}`,
              'Content-Length': String(slice.byteLength),
            },
          });
        }
      }
    }

    return new Response(isHead ? null : buf, {
      status: 200,
      headers: {
        ...baseHeaders,
        'Content-Length': String(totalLen),
      },
    });
  }

  // 3. Manifest JSON lookup (falls back from female -> male if only male cinema stem is published)
  let resolvedVoice = voice;
  let manifestRaw = await readTextFromStore(env, `cinema_dub:${imdb}:ep${ep}:${voice}:manifest`);
  if (!manifestRaw && voice !== 'male') {
    const alt = await readTextFromStore(env, `cinema_dub:${imdb}:ep${ep}:male:manifest`);
    if (alt) {
      manifestRaw = alt;
      resolvedVoice = 'male';
    }
  }

  if (!manifestRaw) {
    return new Response(
      JSON.stringify({ ok: true, available: false, imdbId: imdb, episode: ep, voice }),
      {
        status: 200,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=180',
        },
      }
    );
  }

  try {
    const manifest = JSON.parse(manifestRaw);
    const origin = incomingUrl.origin || PRIMARY_ORIGIN;
    const chapters = Array.isArray(manifest.chapters)
      ? manifest.chapters.map((c: any) => ({
          ...c,
          url: `${origin}/api/cinema-dub?action=chapter&imdb=${imdb}&ep=${ep}&voice=${resolvedVoice}&ch=${c.index}`,
          fallbackUrl: `${FALLBACK_ORIGIN}/api/cinema-dub?action=chapter&imdb=${imdb}&ep=${ep}&voice=${resolvedVoice}&ch=${c.index}`,
        }))
      : [];
    return new Response(
      JSON.stringify({
        ok: true,
        available: true,
        ...manifest,
        voice: resolvedVoice,
        chapters,
      }),
      {
        status: 200,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=600',
        },
      }
    );
  } catch {
    return new Response(
      JSON.stringify({ ok: false, available: false, error: 'corrupt_manifest' }),
      {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
      }
    );
  }
}
