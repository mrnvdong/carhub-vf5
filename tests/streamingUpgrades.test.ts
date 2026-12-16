import assert from 'node:assert/strict';
import test from 'node:test';
import {
  detectAdultFromRawJson,
  isAdultGenreToken,
  isAdultNormalizedMovie,
  isAdultTaxon,
  isAdultTvChannel,
  isExplicitAdultQuery,
  shouldHideAdult,
} from '../functions/_lib/adultFilter.ts';
import {
  buildMovieTierServers,
  convertSrtToWebVtt,
  handleShowboxMeta,
  isReleasedAndStreamableCinemetaMeta,
  parseAddonStreamsPayload,
  rankCandidatesForTier,
} from '../functions/_lib/showboxSources.ts';
import { sortServersByNote8Speed } from '../functions/_lib/movieSources.ts';
import { sanitizeMovieSpeedTelemetry } from '../functions/_lib/sourceScanner.ts';
import {
  buildGlobalFastFootballMatches,
  buildGlobalFastTvChannels,
  FREE_GLOBAL_SPORTS_CHANNELS,
  GLOBAL_FAST_SPORTS_GROUP,
  resolveGlobalFastFootballStreams,
} from '../functions/_lib/freeGlobalSports.ts';
import { isSafePublicHttpUrl } from '../functions/_lib/security.ts';

test('AdultContentFilter blocks raw JSON 18+ categories, JAV codes, disguised titles, and adult queries', () => {
  // 1. Default ON unless explicitly '0' / 'false'
  assert.equal(shouldHideAdult(new URL('https://car.nguyendong.cv/api/movie?action=list')), true);
  assert.equal(
    shouldHideAdult(new URL('https://car.nguyendong.cv/api/movie?action=list&hide_adult=1')),
    true
  );
  assert.equal(
    shouldHideAdult(new URL('https://car.nguyendong.cv/api/movie?action=list&hide_adult=0')),
    false
  );

  // 2. KKPhim & NguonC raw JSON category structures
  assert.equal(
    detectAdultFromRawJson({
      name: 'Cám Dỗ Đêm Khuya',
      slug: 'cam-do-dem-khuya',
      category: [{ name: 'Phim 18+', slug: 'phim-18' }],
    }),
    true
  );
  assert.equal(
    detectAdultFromRawJson({
      name: 'Bí Mật Phòng Kín',
      slug: 'bi-mat-phong-kin',
      category: { '2': { group: { name: 'Thể loại' }, list: [{ name: 'Phim 18+' }] } },
    }),
    true
  );
  assert.equal(detectAdultFromRawJson({ name: 'X-Rated', certification: 'NC-17' }), true);

  // 3. JAV studio codes & disguised adult titles/slugs
  assert.equal(
    isAdultNormalizedMovie({
      name: '[HD] SSIS-951 Cô Thư Ký Riêng',
      originName: 'SSIS-951',
      slug: 'ssis-951-co-thu-ky',
    }),
    true
  );
  assert.equal(
    isAdultNormalizedMovie({
      name: 'Khoái Lạc Xác Thịt',
      originName: 'Erotic Affair',
      slug: 'khoai-lac-xac-thit-full',
    }),
    true
  );
  assert.equal(isAdultTaxon({ name: 'Phim 18+', slug: 'phim-18' }), true);
  assert.equal(isAdultGenreToken('phim-18'), true);
  assert.equal(isExplicitAdultQuery('phim sex khong che'), true);
  assert.equal(isExplicitAdultQuery('jav sone-240'), true);
  assert.equal(isAdultTvChannel({ name: 'Playboy TV HD', group: 'Giải trí' }), true);
  assert.equal(isAdultTvChannel({ name: 'Channel X', group: 'Adult 18+' }), true);

  // 4. Zero false positives on mainstream cinema & sports
  assert.equal(
    isAdultNormalizedMovie({
      name: '1917: Chiến Binh Thầm Lặng',
      originName: '1917',
      slug: '1917-chien-binh-tham-lang',
      categories: [{ name: 'Chiến Tranh', slug: 'chien-tranh' }],
    }),
    false
  );
  assert.equal(
    isAdultNormalizedMovie({
      name: 'Giác Quan Thứ Sáu',
      originName: 'The Sixth Sense',
      slug: 'giac-quan-thu-sau',
      categories: [{ name: 'Bí Ẩn', slug: 'bi-an' }],
    }),
    false
  );
  assert.equal(
    isAdultNormalizedMovie({
      name: 'Vụ Án Tại Sussex',
      originName: 'Mystery in Sussex',
      slug: 'vu-an-tai-sussex',
    }),
    false
  );
  assert.equal(isExplicitAdultQuery('Dune Part Two 4K'), false);
  assert.equal(isAdultTvChannel({ name: 'FIFA+ HD', group: GLOBAL_FAST_SPORTS_GROUP }), false);
});

test('ShowBox parser filters unsafe/junk streams, ranks tiers cleanly, and converts SRT to Safari WebVTT', () => {
  const meta = handleShowboxMeta();
  assert.equal(meta.source, 'showbox');
  assert.ok(meta.genres.length >= 15);

  const servers = buildMovieTierServers('tt15239678');
  assert.equal(servers.length, 5);
  assert.equal(servers[0].episodes[0].linkM3u8, 'k20-ep://movie/tt15239678?tier=1080p');
  assert.equal(servers[1].episodes[0].linkM3u8, 'k20-ep://movie/tt15239678?tier=4k');

  const rawPayload = {
    streams: [
      {
        name: '4KHDHub 2160p',
        title: 'Dune.Part.Two.2024.2160p.WEB-DL.x265\n💾 12.5 GB',
        url: 'https://pub-abc.r2.dev/dune2-2160p.mkv',
      },
      {
        name: '4KHDHub Remux',
        title: 'Dune.Part.Two.2024.2160p.UHD.BluRay.REMUX\n💾 62.4 GB',
        url: 'https://pub-abc.r2.dev/dune2-remux.mkv',
      },
      {
        name: 'NoTorrent Auto',
        title: '1080p Direct HLS Fast Start',
        url: 'https://cdn.vidsrc-stream.example.com/master.m3u8',
        behaviorHints: {
          proxyHeaders: {
            request: { Referer: 'https://vidsrc.example.com/' },
          },
        },
      },
      {
        name: 'Fake Promo Clip',
        title: 'Sign in required\n💾 2.1 MB',
        url: 'https://cdn.example.com/promo.mp4',
      },
      {
        name: 'HubDrive Redirect',
        title: '[Download Only] 1080p',
        url: 'https://hubdrive.foo/file/12345',
      },
      {
        name: 'SSRF Attempt',
        title: '1080p',
        url: 'http://127.0.0.1:8080/internal.m3u8',
      },
    ],
  };

  const parsed = parseAddonStreamsPayload(rawPayload, 'hdhub4k', '4KHDHub');
  assert.equal(parsed.length, 3);
  assert.equal(parsed[2].headers.Referer, 'https://vidsrc.example.com/');

  const ranked4k = rankCandidatesForTier(parsed, '4k');
  assert.equal(ranked4k[0].url, 'https://pub-abc.r2.dev/dune2-2160p.mkv');

  const ranked1080 = rankCandidatesForTier(parsed, '1080p');
  assert.equal(ranked1080[0].url, 'https://cdn.vidsrc-stream.example.com/master.m3u8');

  const srt = '\uFEFF1\r\n00:01:05,250 --> 00:01:08,900\r\nXin chào VinFast VF5!\r\n';
  const vtt = convertSrtToWebVtt(srt);
  assert.ok(vtt.startsWith('WEBVTT\n\n'));
  assert.ok(vtt.includes('00:01:05.250 --> 00:01:08.900'));
  assert.ok(vtt.includes('Xin chào VinFast VF5!'));
});

test('28 Official Global FAST 24/7 Sports Channels validate cleanly for both TV Live and Football Hub', () => {
  assert.equal(FREE_GLOBAL_SPORTS_CHANNELS.length, 28);
  const seenIds = new Set<string>();
  for (const ch of FREE_GLOBAL_SPORTS_CHANNELS) {
    assert.ok(!seenIds.has(ch.id), `Duplicate FAST channel id: ${ch.id}`);
    seenIds.add(ch.id);
    assert.ok(ch.name.length >= 3);
    assert.ok(ch.mirrors.length >= 1);
    for (const mirror of ch.mirrors) {
      assert.equal(isSafePublicHttpUrl(mirror), true, `Unsafe mirror URL on ${ch.id}: ${mirror}`);
    }
  }

  const tvList = buildGlobalFastTvChannels(2000);
  assert.equal(tvList.length, 28);
  assert.equal(tvList[0].group, GLOBAL_FAST_SPORTS_GROUP);
  assert.equal(tvList[0].isDrm, false);

  const matches = buildGlobalFastFootballMatches((u) => `/api/football?action=proxy&url=${encodeURIComponent(u)}`);
  assert.equal(matches.length, 28);
  assert.equal(matches[0].source, 'fast');
  assert.equal(matches[0].isLive, true);

  const fifaStreams = resolveGlobalFastFootballStreams(
    'fast_fifaplus',
    (u) => `/api/football?action=proxy&url=${encodeURIComponent(u)}`
  );
  assert.ok(fifaStreams.length >= 2);
  assert.equal(fifaStreams[0].isHls, true);
});

test('Note 8 movie CDN speed telemetry ranks fast Direct HLS servers above slow Backblaze/embed servers and filters unreleased movies', () => {
  const nowMs = Date.UTC(2026, 11, 16);
  // Released 2024 blockbuster passes
  assert.equal(
    isReleasedAndStreamableCinemetaMeta(
      { id: 'tt15239678', releaseInfo: '2024', released: '2024-03-01T00:00:00.000Z', imdbRating: '8.4' },
      'movie',
      nowMs
    ),
    true
  );
  // Unreleased / missing-date / <35-day theatrical-only 2026 items are filtered out
  assert.equal(
    isReleasedAndStreamableCinemetaMeta(
      { id: 'tt38973703', releaseInfo: '2026', released: null, imdbRating: '' },
      'movie',
      nowMs
    ),
    false
  );
  assert.equal(
    isReleasedAndStreamableCinemetaMeta(
      { id: 'tt99999999', releaseInfo: '2026', released: '2026-12-05T00:00:00.000Z', imdbRating: '7.9' },
      'movie',
      nowMs
    ),
    false
  );

  const telemetry = sanitizeMovieSpeedTelemetry(
    {
      measuredBy: 'note8-vn',
      wanMode: 'wifi',
      metrics: {
        kkphim: { ok: true, apiLatencyMs: 300, streamTtfbMs: 190, throughputMbps: 9.2, speedScore: 95 },
        vsmov: { ok: true, apiLatencyMs: 650, streamTtfbMs: 920, throughputMbps: 1.4, speedScore: 34 },
        cobephim: { ok: true, apiLatencyMs: 500, streamTtfbMs: 210, throughputMbps: 8.5, speedScore: 92 },
        showbox: { ok: true, apiLatencyMs: 420, streamTtfbMs: 260, throughputMbps: 8.8, speedScore: 93 },
        nguonc: { ok: true, apiLatencyMs: 380, streamTtfbMs: 380, throughputMbps: 3.1, speedScore: 52 },
      },
    },
    nowMs
  );

  assert.equal(telemetry.ranking[0], 'kkphim');
  assert.equal(telemetry.metrics.kkphim.tier, 'fast');
  assert.equal(telemetry.metrics.vsmov.tier, 'slow');

  const unsortedServers = [
    {
      serverName: '🎞️ NguonC • Embed',
      episodes: [{ name: 'Tập 1', slug: '1', linkM3u8: '', linkEmbed: 'https://embed13.streamc.xyz/embed.php?hash=abc' }],
    },
    {
      serverName: '🍿 VSMov • Vietsub #1',
      episodes: [{ name: 'Tập 1', slug: '1', linkM3u8: '', linkEmbed: 'https://v8.streamvsmov.com/video/12345' }],
    },
    {
      serverName: '⚡ KKPhim • Vietsub',
      episodes: [{ name: 'Tập 1', slug: '1', linkM3u8: 'https://a.kvp1202.com/20261215/abc/index.m3u8', linkEmbed: '' }],
    },
  ];

  const sorted = sortServersByNote8Speed(unsortedServers, telemetry);
  assert.equal(sorted[0].serverName, '⚡ KKPhim • Vietsub');
  assert.equal(sorted[1].serverName, '🍿 VSMov • Vietsub #1');
  assert.equal(sorted[2].serverName, '🎞️ NguonC • Embed');
});
