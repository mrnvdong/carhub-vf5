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
import {
  applyResidentialDomainDiscoveries,
  getAllStreamingTelemetry,
  invalidateTelemetryCache,
  MOVIE_SPEED_KV_KEY,
  sanitizeMovieSpeedTelemetry,
  sanitizeSportSpeedTelemetry,
  sanitizeTvSpeedTelemetry,
  saveMovieSpeedTelemetry,
  saveUnifiedTelemetry,
  SPORT_SPEED_KV_KEY,
  UNIFIED_TELEMETRY_KV_KEY,
} from '../functions/_lib/sourceScanner.ts';
import {
  buildGlobalFastFootballMatches,
  buildGlobalFastTvChannels,
  FREE_GLOBAL_SPORTS_CHANNELS,
  GLOBAL_FAST_SPORTS_GROUP,
  resolveGlobalFastFootballStreams,
} from '../functions/_lib/freeGlobalSports.ts';
import {
  canonicalChannelKey,
  CURATED_GROUP_ORDER,
  GROUP_ASIAN,
  GROUP_INTERNATIONAL,
  GROUP_LOCAL,
  mergeLiveTvSources,
  parseRichM3uPlaylist,
  SUPPLEMENTAL_PLAYLIST_SOURCES,
  VERIFIED_SEEDS,
} from '../functions/_lib/liveTvAggregator.ts';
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

  // 5. Disguised `phim-18` seed & year-stripped cross-provider matching + Vietnamese accented disambiguation
  assert.equal(
    isAdultNormalizedMovie({
      name: 'Rắn Và Khuyên Lưỡi',
      originName: 'Snakes and Earrings',
      slug: 'ran-va-khuyen-luoi-2008',
    }),
    true
  );
  assert.equal(
    isAdultNormalizedMovie({
      name: 'Hợp Đồng Bao Nuôi',
      originName: 'Sugar Contract',
      slug: 'hop-dong-bao-nuoi',
    }),
    true
  );
  assert.equal(
    isAdultNormalizedMovie({
      name: 'Bản Tình Ca Mùa Đông',
      originName: 'Winter Sonata',
      slug: 'ban-tinh-ca-mua-dong',
    }),
    false
  );
  assert.equal(
    isAdultNormalizedMovie({
      name: 'Hoan Lạc Tụng',
      originName: 'Ode to Joy',
      slug: 'hoan-lac-tung',
    }),
    false
  );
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

test('LiveTvAggregator merges 48 official VN seeds + vmttv + 5 supplemental lists with CarPlay HLS priority, VTV10 guard & ClearKey pooling', () => {
  assert.equal(VERIFIED_SEEDS.length, 48);
  assert.equal(SUPPLEMENTAL_PLAYLIST_SOURCES.length, 5);
  for (const seed of VERIFIED_SEEDS) {
    assert.ok(seed.urls.length >= 1);
    for (const u of seed.urls) {
      assert.equal(isSafePublicHttpUrl(u), true, `Unsafe seed URL on ${seed.id}: ${u}`);
    }
  }

  const sampleVmttv = [
    '#EXTM3U url-tvg="https://lichphatsong.io.vn/epg.xml"',
    '#EXTINF:-1 tvg-id="vtv1" tvg-logo="https://cdn.example.com/vtv1.png" group-title="VTV, Quốc gia",VTV1 (1080p)',
    '#KODIPROP:inpustream.adaptive.manifest_type=mpd',
    '#KODIPROP:inpustream.adaptive.license_type=clearkey',
    '#KODIPROP:inpustream.adaptive.license_key=11111111111111111111111111111111:22222222222222222222222222222222',
    'https://vmttv.dpdns.org/vtv1/manifest.mpd',
    '#EXTINF:-1 tvg-id="360c1" group-title="Sự Kiện TV360",360 C1 HD',
    '#KODIPROP:inputstream.adaptive.license_type=clearkey',
    '#KODIPROP:inputstream.adaptive.license_key=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    'https://vtvprime.vn/live/c1_node1.mpd',
    '#EXTINF:-1 tvg-id="360c1" group-title="Sự Kiện TV360",360 C1 FHD',
    '#KODIPROP:inputstream.adaptive.license_type=clearkey',
    '#KODIPROP:inputstream.adaptive.license_key=cccccccccccccccccccccccccccccccc:dddddddddddddddddddddddddddddddd',
    'https://vtvprime.vn/live/c1_node2.mpd',
    '#EXTINF:-1 group-title="Địa phương",Dead Stub Proxy',
    'https://vmttv.dpdns.org/dead/stub.m3u8',
    '#EXTINF:-1 group-title="Sự Kiện TV360",TV360+ 1',
    'https://vmttv.dpdns.org/tv360plus1/index.m3u8',
    '#EXTINF:-1 group-title="Radio",VOV Giao thông Hà Nội',
    'https://str.vov.gov.vn/vovlive/vovGTHN.sdp_aac/chunklist_w987654.m3u8',
  ].join('\n');

  const sampleSupplemental = [
    '#EXTM3U',
    '#EXTINF:-1 group-title="VTV",VTV6 HD',
    'https://vtvgolive-sctvdrm.vtvdigital.vn/manifest/vtv6/master.m3u8',
    '#EXTINF:-1 group-title="HTV",HTV7 (720p)',
    'https://cdn.htv-mirror.example.com/htv7/index.m3u8|User-Agent=VLC%2F3.0.20&Referer=https%3A%2F%2Fhtv.com.vn%2F',
    '#EXTINF:-1 group-title="SCTV",SCTV 6 - Kênh Phim 360 HD',
    'https://cdn.sctv-mirror.example.com/sctv6/index.m3u8',
    '#EXTINF:-1 group-title="ISP Multicast",VTV1 Multicast',
    'http://123.30.1.1:8080/udp/232.84.1.1:1234',
  ].join('\n');

  const parsedPrimary = parseRichM3uPlaylist(sampleVmttv, 'vmttv', true);
  assert.equal(parsedPrimary.epgUrl, 'https://lichphatsong.io.vn/epg.xml');
  const parsedSupp = parseRichM3uPlaylist(sampleSupplemental, 'iptv-org', true);

  // Multicast /udp/ must be dropped
  assert.equal(
    parsedSupp.channels.some((c) => c.url.includes('/udp/')),
    false
  );

  const merged = mergeLiveTvSources({
    primaryChannels: parsedPrimary.channels,
    supplementalLists: [parsedSupp.channels],
    includeSeeds: true,
  });

  // 1. VTV1 merges seeds + vmttv MPD into 1 channel, with clear official vtvdigital HLS ranked #1 (CarPlay safe!)
  const vtv1 = merged.channels.find((c) => c.id === 'vtv1');
  assert.ok(vtv1);
  assert.equal(vtv1.manifestType, 'hls');
  assert.equal(vtv1.isDrm, false);
  assert.ok(vtv1.url.includes('vtvdigital.vn/manifest/vtv1'));
  assert.equal(vtv1.logo, 'https://cdn.example.com/vtv1.png');
  assert.ok(vtv1.mirrors.length >= 4);
  assert.equal(
    vtv1.mirrors.some((m) => m.manifestType === 'mpd' && Boolean(m.clearKey)),
    true
  );

  // 2. Legacy vtvdigital.vn/manifest/vtv6 is routed strictly to vtv10, never polluting vtv6!
  const vtv6 = merged.channels.find((c) => c.id === 'vtv6');
  const vtv10 = merged.channels.find((c) => c.id === 'vtv10');
  assert.ok(vtv6);
  assert.ok(vtv10);
  assert.equal(
    vtv6.mirrors.some((m) => m.url.includes('vtvdigital.vn/manifest/vtv6')),
    false
  );
  assert.equal(
    vtv10.mirrors.some((m) => m.url.includes('vtvdigital.vn/manifest/vtv6')),
    true
  );

  // 3. Kodi pipe headers (User-Agent + Referer) are preserved onto HTV7 backup mirror
  const htv7 = merged.channels.find((c) => c.id === 'htv7');
  assert.ok(htv7);
  assert.equal(htv7.mirrors.length, 2);
  const pipeMirror = htv7.mirrors.find((m) => m.url.includes('htv-mirror.example.com'));
  assert.ok(pipeMirror);
  assert.equal(pipeMirror.ua, 'VLC/3.0.20');
  assert.equal(pipeMirror.referer, 'https://htv.com.vn/');

  // 4. ClearKeys across multi-CDN DASH mirrors of 360 C1 are pooled into one combined JSON map
  const c1 = merged.channels.find((c) => c.id === '360c1');
  assert.ok(c1);
  assert.equal(c1.mirrors.length, 2);
  const pooled = JSON.parse(c1.clearKey || '{}');
  assert.equal(pooled['aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'], 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
  assert.equal(pooled['cccccccccccccccccccccccccccccccc'], 'dddddddddddddddddddddddddddddddd');

  // 5. SCTV6 - FIM360 seed merges cleanly with "SCTV 6 - Kênh Phim 360 HD" without splitting
  const sctv6 = merged.channels.find((c) => c.id === 'sctv6');
  assert.ok(sctv6);
  assert.equal(sctv6.name, 'SCTV6 - FIM360');
  assert.equal(sctv6.mirrors.length, 3);
  assert.equal(
    merged.channels.filter((c) => c.id.startsWith('sctv6')).length,
    1
  );

  // 6. Dead single-link non-DRM vmttv.dpdns.org stub is hidden, while TV360+ plain HLS & Wowza VOV Radio survive
  assert.equal(
    merged.channels.some((c) => c.name === 'Dead Stub Proxy'),
    false
  );
  assert.equal(
    merged.channels.some((c) => c.id === 'tv360+1'),
    true
  );
  const vov = merged.channels.find((c) => c.id === canonicalChannelKey('VOV Giao thông Hà Nội'));
  assert.ok(vov);
  assert.equal(vov.isRadio, true);
  assert.ok(vov.url.endsWith('/playlist.m3u8'));
});

test('Unified Note 8 Sport & Live TV speed telemetry + Residential Domain Healer dynamically rerank mirrors and heal domains', async () => {
  const nowMs = Date.UTC(2026, 11, 16, 5, 30, 0);

  // 1. Sport speed telemetry ranks fastest live sport provider #1 and demotes offline sources
  const sportSpeed = sanitizeSportSpeedTelemetry(
    {
      measuredBy: 'note8-vn',
      wanMode: 'wifi',
      metrics: {
        cola: { ok: false, apiLatencyMs: 4200, streamTtfbMs: 0, throughputMbps: 0, speedScore: 0 },
        gavang: { ok: true, apiLatencyMs: 210, streamTtfbMs: 170, throughputMbps: 14.6, speedScore: 96, liveMatches: 4 },
        sutbong: { ok: true, apiLatencyMs: 260, streamTtfbMs: 220, throughputMbps: 11.2, speedScore: 91, liveMatches: 3 },
        xoiche: { ok: true, apiLatencyMs: 310, streamTtfbMs: 340, throughputMbps: 6.4, speedScore: 78, liveMatches: 2 },
        xoilac: { ok: true, apiLatencyMs: 520, streamTtfbMs: 690, throughputMbps: 2.8, speedScore: 54, liveMatches: 2 },
        fast: { ok: true, apiLatencyMs: 120, streamTtfbMs: 150, throughputMbps: 18.4, speedScore: 95, liveMatches: 28 },
      },
    },
    nowMs
  );
  assert.equal(sportSpeed.measuredBy, 'note8-vn');
  assert.equal(sportSpeed.ranking[0], 'gavang');
  assert.equal(sportSpeed.ranking[sportSpeed.ranking.length - 1], 'cola');
  assert.equal(sportSpeed.metrics.cola.tier, 'down');

  // 2. TV speed telemetry demotes an offline Tier-1 CDN (vtvdigital) so healthy freem3u/dethich becomes Mirror #1,
  // while still keeping ClearKey MPD behind clear HLS for Apple CarPlay compatibility!
  const tvSpeed = sanitizeTvSpeedTelemetry(
    {
      measuredBy: 'note8-vn',
      wanMode: 'wifi',
      resolvedVmttvUrl: 'https://raw.githubusercontent.com/vuminhthanh12/vuminhthanh12/refs/heads/main/vmttv',
      healthyPlaylists: ['vmttv', 'iptv-org', 'adeel-vn'],
      cdnMetrics: {
        vtvdigital: { ok: false, streamTtfbMs: 5000, throughputMbps: 0, speedScore: 0 },
        freem3u: { ok: true, streamTtfbMs: 160, throughputMbps: 16.5, speedScore: 97 },
        dethich: { ok: true, streamTtfbMs: 210, throughputMbps: 12.1, speedScore: 92 },
        hanoiiptv: { ok: true, streamTtfbMs: 380, throughputMbps: 6.2, speedScore: 76 },
      },
    },
    nowMs
  );
  assert.equal(tvSpeed.resolvedVmttvUrl, 'https://raw.githubusercontent.com/vuminhthanh12/vuminhthanh12/refs/heads/main/vmttv');
  assert.equal(tvSpeed.ranking[0], 'freem3u');

  const vmttvSample = [
    '#EXTM3U',
    '#EXTINF:-1 tvg-id="vtv1" group-title="VTV",VTV1 (MPD)',
    '#KODIPROP:inputstream.adaptive.manifest_type=mpd',
    '#KODIPROP:inputstream.adaptive.license_type=clearkey',
    '#KODIPROP:inputstream.adaptive.license_key=11111111111111111111111111111111:22222222222222222222222222222222',
    'https://vmttv.dpdns.org/vtv1/manifest.mpd',
  ].join('\n');
  const parsedPrimary = parseRichM3uPlaylist(vmttvSample, 'vmttv', true);
  const mergedWithSpeed = mergeLiveTvSources({
    primaryChannels: parsedPrimary.channels,
    includeSeeds: true,
    tvSpeed,
  });

  const vtv1 = mergedWithSpeed.channels.find((c) => c.id === 'vtv1');
  assert.ok(vtv1);
  assert.ok(vtv1.url.includes('freem3u.xyz'), `Expected freem3u #1 when vtvdigital is down, got ${vtv1.url}`);
  assert.equal(vtv1.isDrm, false);
  const mpdIdx = vtv1.mirrors.findIndex((m) => m.manifestType === 'mpd');
  const vtvDigitalIdx = vtv1.mirrors.findIndex((m) => m.url.includes('vtvdigital.vn'));
  assert.ok(vtvDigitalIdx > 0 && vtvDigitalIdx < mpdIdx);

  // 3. Residential domain discovery heals rotated movie & sport domains directly into CARHUB_KV
  const kvMap = new Map<string, string>();
  const mockEnv = {
    CARHUB_KV: {
      get: async (k: string) => kvMap.get(k) ?? null,
      put: async (k: string, v: string) => {
        kvMap.set(k, v);
      },
    },
  };

  const healRes = await applyResidentialDomainDiscoveries(mockEnv, {
    gavang: {
      ok: true,
      url: 'https://gavang99.tv/',
      webUrl: 'https://gavang99.tv',
      latencyMs: 185,
    },
    cobephim: {
      ok: true,
      url: 'https://cobephim.vip/',
      webUrl: 'https://cobephim.vip',
      apiUrl: 'https://api2.darkbytes.xyz/api/v1',
      latencyMs: 240,
    },
    // Unsafe / SSRF domain must be ignored even if ok=true
    xoilac: {
      ok: true,
      url: 'http://127.0.0.1:8080/',
    },
  });

  assert.ok(healRes);
  assert.equal(healRes.kvWritten, true);
  assert.equal(healRes.changed.length, 2);
  assert.equal(healRes.registry.sources.gavang.webUrl, 'https://gavang99.tv');
  assert.equal(healRes.registry.sources.cobephim.apiUrl, 'https://api2.darkbytes.xyz/api/v1');
  assert.notEqual(healRes.registry.sources.xoilac.url, 'http://127.0.0.1:8080/');
});

test('International channels from vmttv (Quốc Tế, In The Box, Hàn · Trung · Châu Á) stay prominent and protected from disguised udpxy/dead-proxy hijacking', () => {
  // Quốc Tế & Hàn · Trung · Châu Á must appear ahead of Địa phương in CURATED_GROUP_ORDER
  const intlTabIdx = CURATED_GROUP_ORDER.indexOf(GROUP_INTERNATIONAL);
  const asianTabIdx = CURATED_GROUP_ORDER.indexOf(GROUP_ASIAN);
  const localTabIdx = CURATED_GROUP_ORDER.indexOf(GROUP_LOCAL);
  assert.ok(intlTabIdx > 0 && intlTabIdx < localTabIdx);
  assert.ok(asianTabIdx > intlTabIdx && asianTabIdx < localTabIdx);

  const vmttvIntl = [
    '#EXTM3U',
    '#EXTINF:-1 group-title="Quốc Tế",ABC Australia',
    '#KODIPROP:inputstream.adaptive.license_type=clearkey',
    '#KODIPROP:inputstream.adaptive.license_key=11111111111111111111111111111111:22222222222222222222222222222222',
    'https://s935.cdn.mytvnet.vn/pkg20/live_dzones/aplus.smil/manifest.mpd',
    '#EXTINF:-1 group-title="Quốc Tế",HBO',
    '#KODIPROP:inputstream.adaptive.license_type=clearkey',
    '#KODIPROP:inputstream.adaptive.license_key=33333333333333333333333333333333:44444444444444444444444444444444',
    'https://s2129134.cdn.mytvnet.vn/pkg20/live_dzones/hbo.smil/manifest.mpd',
    '#EXTINF:-1 group-title="📦| In The Box",Hollywood Classics',
    '#KODIPROP:inputstream.adaptive.license_type=clearkey',
    '#KODIPROP:inputstream.adaptive.license_key=55555555555555555555555555555555:66666666666666666666666666666666',
    'https://livevlisctcdnw.seenow.vn/Live_DASHDRM1/HC/manifest.mpd',
    '#EXTINF:-1 group-title="Quốc Tế",Asian Food Network',
    'https://freem3u.xyz/api/live/play.m3u8?vid=215',
    '#EXTINF:-1 group-title="Quốc Tế",Da Vinci HD',
    'https://vmttv.dpdns.org/tv360/?id=davinci-hd',
    '#EXTINF:-1 group-title="🇹🇭| Thái Lan",MONOMAX SPORT',
    'http://3bb.engatetv.com:25461/hstn/line/14',
    '#EXTINF:-1 group-title="🇨🇳| Trung Quốc",CCTV10',
    'http://74.91.26.218:82/live/cctv10hd.m3u8',
    '#EXTINF:-1 group-title="🇨🇳| Trung Quốc",CCTV2',
    'http://74.91.26.218:82/live/cctv2hd.m3u8',
  ].join('\n');

  const pollutedSupp = [
    '#EXTM3U',
    '#EXTINF:-1 group-title="Movies",HBO HD',
    'http://khaitv.giize.com:8090/225.1.4.90:30120?pkt_size=1316&buffer_size=409600',
    '#EXTINF:-1 group-title="Movies",Hollywood Classics',
    'https://toiyeuvietnam.dpdns.org/Start/VMT678_HW',
    '#EXTINF:-1 group-title="Movies",Hollywood Classics Backup',
    'https://HaNoiIPTV.short.gy/HaNoiIPTV-Hollywood_Classics',
    '#EXTINF:-1 group-title="Cooking",Asian Food Network Vietnam',
    'https://freem3u.xyz/api/live/play.m3u8?vid=215',
  ].join('\n');

  const tvSpeed = sanitizeTvSpeedTelemetry({
    measuredBy: 'note8-vn',
    wanMode: 'wifi',
    cdnMetrics: {
      hanoiiptv: { ok: false, streamTtfbMs: 5000, throughputMbps: 0, speedScore: 0 },
      freem3u: { ok: true, streamTtfbMs: 170, throughputMbps: 14.2, speedScore: 95 },
    },
  });

  const primary = parseRichM3uPlaylist(vmttvIntl, 'vmttv', true).channels;
  const supp = parseRichM3uPlaylist(pollutedSupp, 'thung65-free', true).channels;
  // Disguised udpxy multicast & dead toiyeuvietnam.dpdns.org are rejected at parse time
  assert.equal(
    supp.some((c) => c.url.includes('khaitv.giize.com') || c.url.includes('toiyeuvietnam.dpdns.org')),
    false
  );

  // Rewrite Hollywood Classics Backup name to test offline HaNoiIPTV demotion vs seenow ClearKey MPD
  const suppForMerge = parseRichM3uPlaylist(
    [
      '#EXTM3U',
      '#EXTINF:-1 group-title="Movies",Hollywood Classics',
      'https://HaNoiIPTV.short.gy/HaNoiIPTV-Hollywood_Classics',
      '#EXTINF:-1 group-title="Cooking",Asian Food Network Vietnam',
      'https://freem3u.xyz/api/live/play.m3u8?vid=215',
    ].join('\n'),
    'bugsfree-vn',
    true
  ).channels;

  const merged = mergeLiveTvSources({
    primaryChannels: primary,
    supplementalLists: [suppForMerge],
    includeSeeds: true,
    tvSpeed,
  });

  const intlChannels = merged.channels.filter((c) => c.group === GROUP_INTERNATIONAL);
  const asianChannels = merged.channels.filter((c) => c.group === GROUP_ASIAN);

  // HBO ranks #1 in Quốc Tế ahead of ABC Australia, and uses working mytvnet.vn MPD
  assert.equal(intlChannels[0].id, 'hbo');
  assert.ok(intlChannels[0].url.includes('cdn.mytvnet.vn'));
  const abcIdx = intlChannels.findIndex((c) => c.id === 'abcaustralia');
  assert.ok(abcIdx > 0);

  // Hollywood Classics lands in Quốc Tế and working seenow.vn MPD outranks offline HaNoiIPTV!
  const hw = intlChannels.find((c) => c.id === 'hollywoodclassics');
  assert.ok(hw);
  assert.ok(hw.url.includes('seenow.vn'), `Expected seenow.vn #1 over dead HaNoiIPTV, got ${hw.url}`);

  // Asian Food Network Vietnam merges into Asian Food Network without spawning a duplicate in Địa phương
  assert.equal(
    merged.channels.filter((c) => c.name.toLowerCase().includes('asian food')).length,
    1
  );
  assert.ok(intlChannels.some((c) => c.id === 'asianfoodnetwork'));

  // Da Vinci HD in Quốc Tế is preserved rather than dropped
  assert.ok(intlChannels.some((c) => c.id === 'davinci'));

  // MONOMAX SPORT & numeric CCTV2 < CCTV10 land cleanly in Hàn · Trung · Châu Á
  assert.ok(asianChannels.some((c) => c.name === 'MONOMAX SPORT'));
  const cctv2Idx = asianChannels.findIndex((c) => c.id === 'cctv2');
  const cctv10Idx = asianChannels.findIndex((c) => c.id === 'cctv10');
  assert.ok(cctv2Idx >= 0 && cctv2Idx < cctv10Idx);
});

test('saveUnifiedTelemetry writes 1 single bundle KV key, skips unchanged repeats, and writes immediately on ranking/health shift', async () => {
  invalidateTelemetryCache();
  let kvGets = 0;
  let kvPuts = 0;
  const store = new Map<string, string>();
  const env = {
    CARHUB_KV: {
      async get(key: string) {
        kvGets += 1;
        return store.get(key) ?? null;
      },
      async put(key: string, val: string) {
        kvPuts += 1;
        store.set(key, val);
      },
    },
  };

  const basePayload = {
    movieSpeed: {
      metrics: {
        kkphim: { ok: true, apiLatencyMs: 180, streamTtfbMs: 190, throughputMbps: 18.2, speedScore: 95 },
        cobephim: { ok: true, apiLatencyMs: 220, streamTtfbMs: 240, throughputMbps: 12.4, speedScore: 86 },
        showbox: { ok: true, apiLatencyMs: 260, streamTtfbMs: 280, throughputMbps: 10.1, speedScore: 80 },
      },
    },
    sportSpeed: {
      metrics: {
        cola: { ok: true, apiLatencyMs: 190, streamTtfbMs: 210, throughputMbps: 14.0, speedScore: 92 },
        sutbong: { ok: true, apiLatencyMs: 230, streamTtfbMs: 250, throughputMbps: 11.0, speedScore: 84 },
      },
    },
    tvSpeed: {
      resolvedVmttvUrl: 'https://raw.githubusercontent.com/vuminhthanh12/vuminhthanh12/refs/heads/main/vmttv',
      cdnMetrics: {
        vtvdigital: { ok: true, streamTtfbMs: 140, throughputMbps: 20.0, speedScore: 96 },
      },
    },
    musicSpeed: {
      ok: true,
      relayConnected: true,
      bestClient: 'IOS_PRODUCER',
      speedScore: 95,
    },
  };

  // 1. Initial push writes ONLY 1 KV key (`streaming_telemetry_bundle:v1`) instead of 4 separate keys!
  const first = await saveUnifiedTelemetry(env, basePayload);
  assert.equal(first.kvWritten, true);
  assert.equal(kvPuts, 1);
  assert.equal(store.has(UNIFIED_TELEMETRY_KV_KEY), true);
  assert.equal(store.has(MOVIE_SPEED_KV_KEY), false);

  // 2. Subsequent repeat with minor jitter (<12 pts, same ranking & health) skips KV.put completely!
  const jitterPayload = structuredClone(basePayload);
  jitterPayload.movieSpeed.metrics.kkphim.speedScore = 93;
  const second = await saveUnifiedTelemetry(env, jitterPayload);
  assert.equal(second.kvWritten, false);
  assert.equal(kvPuts, 1);

  // 3. Cold-isolate read fetches ONLY 1 KV key for all 4 telemetry domains!
  invalidateTelemetryCache();
  kvGets = 0;
  const all = await getAllStreamingTelemetry(env, false);
  assert.equal(kvGets, 1);
  assert.equal(all.movieSpeed.ranking[0], 'kkphim');
  assert.equal(all.sportSpeed.ranking[0], 'cola');
  assert.equal(all.musicSpeed.bestClient, 'IOS_PRODUCER');

  // 4. Real outage / ranking flip writes immediately even within the 30-min heartbeat window!
  const outagePayload = structuredClone(basePayload);
  outagePayload.movieSpeed.metrics.kkphim = {
    ok: false,
    apiLatencyMs: 5000,
    streamTtfbMs: 5000,
    throughputMbps: 0,
    speedScore: 0,
  };
  const third = await saveUnifiedTelemetry(env, outagePayload);
  assert.equal(third.kvWritten, true);
  assert.equal(kvPuts, 2);
  assert.equal(third.movieSpeed.ranking[0], 'cobephim');

  // 5. Partial movie-only save before bundle migration seeds from legacy keys without masking fresh sport telemetry!
  invalidateTelemetryCache();
  const legacyStore = new Map<string, string>();
  legacyStore.set(
    SPORT_SPEED_KV_KEY,
    JSON.stringify({
      version: 1,
      measuredBy: 'note8-vn',
      updatedAt: Date.now(),
      metrics: {
        gavang: { ok: true, apiLatencyMs: 140, streamTtfbMs: 150, throughputMbps: 17.0, speedScore: 98 },
        cola: { ok: false, apiLatencyMs: 5000, streamTtfbMs: 5000, throughputMbps: 0, speedScore: 0 },
      },
    })
  );
  let legacyGets = 0;
  const legacyEnv = {
    CARHUB_KV: {
      async get(k: string) {
        legacyGets += 1;
        return legacyStore.get(k) ?? null;
      },
      async put(k: string, v: string) {
        legacyStore.set(k, v);
      },
    },
  };
  await saveMovieSpeedTelemetry(legacyEnv, basePayload.movieSpeed);
  invalidateTelemetryCache();
  legacyGets = 0;
  const migrated = await getAllStreamingTelemetry(legacyEnv, true);
  assert.equal(legacyGets, 1);
  assert.equal(migrated.sportSpeed.measuredBy, 'note8-vn');
  assert.equal(migrated.sportSpeed.ranking[0], 'gavang');
});
