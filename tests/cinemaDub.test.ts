import test from 'node:test';
import assert from 'node:assert/strict';
import { handleCinemaDubRequest } from '../functions/_lib/cinemaDub.ts';

function makeMockKv(initial: Record<string, string | ArrayBuffer>) {
  const store = new Map<string, string | ArrayBuffer>(Object.entries(initial));
  return {
    async get(key: string, type: 'text' | 'arrayBuffer' = 'text') {
      const v = store.get(key);
      if (v === undefined) return null;
      if (type === 'arrayBuffer') {
        return v instanceof ArrayBuffer ? v : new TextEncoder().encode(v).buffer;
      }
      return typeof v === 'string' ? v : new TextDecoder().decode(v);
    },
  };
}

test('handleCinemaDubRequest returns available:false when movie has no Tier-2 stem yet', async () => {
  const env = { CARHUB_KV: makeMockKv({}) };
  const req = new Request('https://car.nguyendong.cv/api/cinema-dub?imdb=tt9999999&ep=1&voice=male');
  const res = await handleCinemaDubRequest(req, new URL(req.url), env);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.available, false);
});

test('handleCinemaDubRequest serves manifest, binary chapter with 206 Range, and catalog', async () => {
  const chBytes = new Uint8Array(512);
  for (let i = 0; i < chBytes.length; i++) chBytes[i] = i & 0xff;
  const manifest = {
    imdbId: 'tt15239678',
    episode: 1,
    title: 'Dune: Part Two',
    voice: 'male',
    voiceLabel: '★ Thuyết Minh Rạp (Binh · VieNeu 48kHz)',
    chapterDurationSec: 300,
    qcScorePct: 99.2,
    chapters: [{ index: 0, file: 'ch_000.ogg', startMs: 0, durationMs: 300000, sizeBytes: 512 }],
    speechWindows: [[3840, 11300]],
  };
  const env = {
    CARHUB_KV: makeMockKv({
      'cinema_dub:tt15239678:ep1:male:manifest': JSON.stringify(manifest),
      'cinema_dub:tt15239678:ep1:male:ch:0': chBytes.buffer,
      'cinema_dub:catalog_v1': JSON.stringify({ items: [{ imdbId: 'tt15239678', title: 'Dune: Part Two' }] }),
    }),
  };

  // Manifest lookup (even requesting female falls back cleanly to male!)
  const mReq = new Request('https://car.nguyendong.cv/api/cinema-dub?imdb=tt15239678&ep=1&voice=female');
  const mRes = await handleCinemaDubRequest(mReq, new URL(mReq.url), env);
  const mBody = await mRes.json();
  assert.equal(mBody.available, true);
  assert.equal(mBody.voice, 'male');
  assert.equal(mBody.chapters.length, 1);
  assert.match(mBody.chapters[0].url, /action=chapter.*ch=0/);

  // Binary 206 Range request
  const cReq = new Request('https://car.nguyendong.cv/api/cinema-dub?action=chapter&imdb=tt15239678&ep=1&voice=male&ch=0', {
    headers: { Range: 'bytes=10-109' },
  });
  const cRes = await handleCinemaDubRequest(cReq, new URL(cReq.url), env);
  assert.equal(cRes.status, 206);
  assert.equal(cRes.headers.get('Content-Range'), 'bytes 10-109/512');
  const slice = new Uint8Array(await cRes.arrayBuffer());
  assert.equal(slice.length, 100);
  assert.equal(slice[0], 10);

  // Catalog
  const catReq = new Request('https://car.nguyendong.cv/api/cinema-dub?action=catalog');
  const catRes = await handleCinemaDubRequest(catReq, new URL(catReq.url), env);
  const catBody = await catRes.json();
  assert.equal(catBody.ok, true);
  assert.equal(catBody.count, 1);
});
