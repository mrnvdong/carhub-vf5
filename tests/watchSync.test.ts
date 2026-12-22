import test from 'node:test';
import assert from 'node:assert/strict';
import {
  handleWatchSyncRequest,
  normalizeWatchSyncCode,
} from '../functions/_lib/watchSync.ts';

function createMockEnv(initial: Record<string, any> = {}) {
  const store = new Map<string, string>(
    Object.entries(initial).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)])
  );
  return {
    store,
    CARHUB_KV: {
      async get(key: string) {
        return store.get(key) ?? null;
      },
      async put(key: string, value: string) {
        store.set(key, value);
      },
    },
  };
}

test('normalizeWatchSyncCode strips VF5/BMK prefixes and enforces 4..8 chars', () => {
  assert.equal(normalizeWatchSyncCode('vf5-686899'), '686899');
  assert.equal(normalizeWatchSyncCode('BMK_123456'), '123456');
  assert.equal(normalizeWatchSyncCode('123'), null);
});

test('GET /api/watch-sync returns exists:false 200 on unused 6-digit code', async () => {
  const env = createMockEnv();
  const req = new Request('https://car.nguyendong.cv/api/watch-sync?code=889900');
  const res = await handleWatchSyncRequest(req, new URL(req.url), env);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.exists, false);
  assert.equal(body.code, '889900');
  assert.deepEqual(body.movieHistory, []);
});

test('POST /api/watch-sync merges TV millisecond progress with CarHub VF5 KV record without losing playlists', async () => {
  const env = createMockEnv({
    'sync:686899': {
      updatedAt: '2026-12-16T10:00:00Z',
      favorites: [{ id: 'dQw4w9WgXcQ', title: 'CarHub Song' }],
      playlists: [{ id: 'pl1', name: 'Cao Tốc', items: [] }],
      savedPlaces: [{ id: 'home', slot: 'home', name: 'Nhà', lat: 21.02, lon: 105.85 }],
      movieFavorites: [
        { slug: 'mai-2024', source: 'kkphim', name: 'Mai', posterUrl: 'https://img/mai.jpg' },
      ],
      movieHistory: [
        {
          source: 'kkphim',
          slug: 'mai-2024',
          name: 'Mai',
          episodeSlug: 'full',
          episodeName: 'Full',
          currentTime: 720,
          duration: 7800,
          updatedAt: 1700000001000,
        },
        {
          source: 'nguonc',
          slug: 'squid-game-2',
          name: 'Trò Chơi Con Mực 2',
          episodeSlug: 'tap-3',
          episodeName: 'Tập 3',
          currentTime: 1500,
          duration: 3600,
          updatedAt: 1700000005000,
        },
      ],
    },
  });

  // Android TV (BMKF TV / BMK TV Home) pushes newer Mai timestamp in ms + K20 source + ShowBox movie + TV channels
  const postReq = new Request('https://car.nguyendong.cv/api/watch-sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      code: 'VF5-686899',
      deviceName: 'BMK TV Home Phòng Khách',
      movieHistory: [
        {
          source: 'KKPHIM',
          id: 'mai-2024',
          title: 'Mai',
          episodeId: 'full',
          episodeName: 'Full HD',
          positionMs: 2_310_000,
          durationMs: 7_800_000,
          updatedAt: 1700000099000,
        },
        {
          source: 'K20',
          id: 'squid-game-2',
          title: 'Trò Chơi Con Mực 2',
          episodeId: 'tap-1',
          episodeName: 'Tập 1',
          positionMs: 300_000,
          durationMs: 3_600_000,
          updatedAt: 1700000000500, // Older than CarHub's Tập 3 -> CarHub's Tập 3 must win!
        },
        {
          source: 'SHOWBOX',
          id: 'tt15239678',
          title: 'Dune: Part Two',
          episodeId: 'full',
          episodeName: '4K HDR',
          positionMs: 3_600_000,
          durationMs: 9_960_000,
          updatedAt: 1700000120000,
        },
      ],
      movieFavorites: [
        { source: 'SHOWBOX', id: 'tt15239678', title: 'Dune: Part Two', quality: '4K' },
      ],
      tvFavorites: ['vtv1', 'vtv3', 'VTV1'],
    }),
  });

  const postRes = await handleWatchSyncRequest(postReq, new URL(postReq.url), env);
  assert.equal(postRes.status, 200);
  const body = await postRes.json();
  assert.equal(body.ok, true);
  assert.equal(body.code, '686899');
  assert.equal(body.lastDevice, 'BMK TV Home Phòng Khách');

  // Order by updatedAt desc: Dune (120000) -> Mai (099000, 2310s) -> Squid Game 2 (005000, Tập 3 1500s!)
  assert.equal(body.movieHistory.length, 3);
  assert.equal(body.movieHistory[0].slug, 'tt15239678');
  assert.equal(body.movieHistory[0].source, 'showbox');
  assert.equal(body.movieHistory[0].currentTime, 3600);

  assert.equal(body.movieHistory[1].slug, 'mai-2024');
  assert.equal(body.movieHistory[1].currentTime, 2310);

  assert.equal(body.movieHistory[2].slug, 'squid-game-2');
  assert.equal(body.movieHistory[2].source, 'nguonc'); // K20 & nguonc deduplicated!
  assert.equal(body.movieHistory[2].episodeName, 'Tập 3');
  assert.equal(body.movieHistory[2].currentTime, 1500);

  // Favorites merged across ShowBox + KKPhim, TV favorites deduplicated case-insensitively
  assert.equal(body.movieFavorites.length, 2);
  assert.deepEqual(body.tvFavorites, ['vtv1', 'vtv3']);

  // Verify CarHub's YouTube favorites, playlists, and savedPlaces were preserved 100% intact!
  const storedRaw = JSON.parse(env.store.get('sync:686899')!);
  assert.equal(storedRaw.favorites.length, 1);
  assert.equal(storedRaw.playlists.length, 1);
  assert.equal(storedRaw.savedPlaces.length, 1);
});

test('POST /api/watch-sync supports replaceMovieFavorites and removedHistoryKeys', async () => {
  const env = createMockEnv({
    'sync:112233': {
      movieFavorites: [
        { slug: 'a', source: 'kkphim', name: 'A' },
        { slug: 'b', source: 'showbox', name: 'B' },
      ],
      movieHistory: [
        { slug: 'a', source: 'kkphim', name: 'A', currentTime: 100, duration: 500, updatedAt: 10 },
        { slug: 'b', source: 'showbox', name: 'B', currentTime: 200, duration: 500, updatedAt: 20 },
      ],
      tvFavorites: ['vtv1', 'htv7'],
    },
  });

  const req = new Request('https://car.nguyendong.cv/api/watch-sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      code: '112233',
      removedHistoryKeys: ['kkphim:a'],
      replaceMovieFavorites: true,
      movieFavorites: [{ slug: 'b', source: 'showbox', name: 'B' }],
      replaceTvFavorites: true,
      tvFavorites: ['htv7'],
    }),
  });

  const res = await handleWatchSyncRequest(req, new URL(req.url), env);
  const body = await res.json();
  assert.equal(body.movieHistory.length, 1);
  assert.equal(body.movieHistory[0].slug, 'b');
  assert.equal(body.movieFavorites.length, 1);
  assert.equal(body.movieFavorites[0].slug, 'b');
  assert.deepEqual(body.tvFavorites, ['htv7']);

  // Repeating an identical two-way sync POST must skip redundant KV.put (`kvWritten: false`)!
  let putCount = 0;
  const origPut = env.CARHUB_KV.put;
  env.CARHUB_KV.put = async (k: string, v: string) => {
    putCount += 1;
    return origPut(k, v);
  };
  const noOpReq = new Request('https://car.nguyendong.cv/api/watch-sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      code: '112233',
      movieHistory: [
        { slug: 'b', source: 'showbox', name: 'B', currentTime: 200, duration: 500, updatedAt: 20 },
      ],
      movieFavorites: [{ slug: 'b', source: 'showbox', name: 'B' }],
      tvFavorites: ['htv7'],
    }),
  });
  const noOpRes = await handleWatchSyncRequest(noOpReq, new URL(noOpReq.url), env);
  const noOpBody = await noOpRes.json();
  assert.equal(noOpBody.ok, true);
  assert.equal(noOpBody.kvWritten, false);
  assert.equal(putCount, 0);
});
