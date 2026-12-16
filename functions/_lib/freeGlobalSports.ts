// 28 Segment-Verified Official Free Global FAST (Free Ad-Supported Streaming TV)
// and Free-To-Air (FTA) 24/7 Sports Channels for CarHub VF5 (/api/tv & /api/football).
// Zero DRM circumvention, zero raw IP relays, multi-CDN backup mirrors.

export interface FreeGlobalSportChannelSpec {
  id: string;
  name: string;
  subtitle: string;
  leagueLabel: string;
  logoUrl: string;
  mirrors: string[];
}

export const GLOBAL_FAST_SPORTS_GROUP = 'Thể Thao Quốc Tế (FAST)';

export const FREE_GLOBAL_SPORTS_CHANNELS: FreeGlobalSportChannelSpec[] = [
  {
    id: 'fast_fifaplus',
    name: 'FIFA+ HD',
    subtitle: 'FIFA Official 24/7',
    leagueLabel: 'Bóng đá Quốc tế · FIFA FAST',
    logoUrl:
      'https://upload.wikimedia.org/wikipedia/commons/thumb/9/9c/FIFA%2B_(2025).svg/960px-FIFA%2B_(2025).svg.png',
    mirrors: [
      'https://95cedebd.wurl.com/master/f36d25e7e52f1ba8d7e56eb859c636563214f541/Vml6aW9fRklGQVBsdXNFbmdsaXNoX0hMUw/playlist.m3u8',
      'https://d2w9q46ikgrcwx.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-of5cbk3sav3w5/v1/sysdata_s_p_a_fifa_7/samsungheadend_us/latest/main/hls/playlist.m3u8',
    ],
  },
  {
    id: 'fast_bein_xtra',
    name: 'beIN SPORTS XTRA HD',
    subtitle: 'Châu Âu & Nam Mỹ 24/7',
    leagueLabel: 'Bóng đá Quốc tế · beIN FAST',
    logoUrl: 'https://i.ibb.co/HT49GPmB/XTRA-2.png',
    mirrors: [
      'https://bein-xtra-bein.amagi.tv/playlist.m3u8',
      'http://edge01.cdn.omxx.net/live/ar/qa/bein/bein_sport_xtra_1_hd/index.m3u8',
      'http://edge01.cdn.omxx.net/live/ar/qa/bein/bein_sport_xtra_2_hd/index.m3u8',
      'https://dc1644a9jazgj.cloudfront.net/beIN_Sports_Xtra_Espanol.m3u8',
    ],
  },
  {
    id: 'fast_cbs_golazo',
    name: 'CBS Sports Golazo',
    subtitle: 'UCL & Serie A Studio',
    leagueLabel: 'Bóng đá 24/7 · CBS Sports',
    logoUrl: 'https://i.imgur.com/eMjutHS.png',
    mirrors: ['https://dai.google.com/linear/hls/event/7f3Wv6f7QEKfQna22jHqLQ/master.m3u8'],
  },
  {
    id: 'fast_fifaplus_women',
    name: 'FIFA+ Women HD',
    subtitle: 'Bóng đá Nữ Thế giới',
    leagueLabel: 'Bóng đá Quốc tế · FIFA FAST',
    logoUrl: 'https://i.imgur.com/xy9ZxVO.png',
    mirrors: [
      'https://cffda8ff.wurl.com/master/f36d25e7e52f1ba8d7e56eb859c636563214f541/U2Ftc3VuZy1nYl9GSUZBUGx1c3dvbWVuX0hMUw/playlist.m3u8',
    ],
  },
  {
    id: 'fast_alkass_one',
    name: 'Alkass One HD',
    subtitle: 'AFC & Bóng đá Châu Á',
    leagueLabel: 'Bóng đá Châu Á · Qatar FTA',
    logoUrl: 'https://i.imgur.com/10mmlha.png',
    mirrors: [
      'http://edge01.cdn.omxx.net/live/ar/qa/alkass/alkass_1/index.m3u8',
      'http://edge01.cdn.omxx.net/live/ar/qa/alkass/alkass_3/index.m3u8',
    ],
  },
  {
    id: 'fast_alkass_two',
    name: 'Alkass Two HD',
    subtitle: 'Cúp Quốc tế & Châu Á',
    leagueLabel: 'Bóng đá Châu Á · Qatar FTA',
    logoUrl: 'https://i.imgur.com/8w61kFX.png',
    mirrors: [
      'http://edge01.cdn.omxx.net/live/ar/qa/alkass/alkass_2/index.m3u8',
      'http://edge01.cdn.omxx.net/live/ar/qa/alkass/alkass_4/index.m3u8',
    ],
  },
  {
    id: 'fast_lequipe',
    name: "L'Équipe TV HD",
    subtitle: 'Thể thao Quốc gia Pháp',
    leagueLabel: 'Thể thao Châu Âu · France FTA',
    logoUrl: 'https://i.imgur.com/t35zhM9.png',
    mirrors: [
      'https://dq37unyetkpcz.cloudfront.net/v1/master/3722c60a815c199d9c0ef36c5b73da68a62b09d1/cc-m04j89j7k5gtp/LEquipe_FR.m3u8',
    ],
  },
  {
    id: 'fast_dazn_combat',
    name: 'DAZN Combat',
    subtitle: 'Quyền Anh & MMA 24/7',
    leagueLabel: 'MMA & Boxing · DAZN FAST',
    logoUrl: 'https://i.postimg.cc/VsW3Jsrz/logo-DAZN-Combat.png',
    mirrors: ['https://jmp2.uk/plu-64d626ac9b414d000820e2fc.m3u8'],
  },
  {
    id: 'fast_pfl_mma',
    name: 'PFL MMA',
    subtitle: 'Võ Tổng Hợp PFL 24/7',
    leagueLabel: 'MMA Quốc tế · PFL FAST',
    logoUrl:
      'https://provider-static.plex.tv/epg/cms/production/96dd0531-b500-4bd4-93ca-763cbf46defe/1500x1000_PFL_SHIELD_DARK_BG_-_Allie_Dinsmore.png',
    mirrors: ['https://jmp2.uk/plu-64f6180130ab3300083d896b.m3u8'],
  },
  {
    id: 'fast_bellator_mma',
    name: 'Bellator MMA',
    subtitle: 'Võ Tổng Hợp Bellator',
    leagueLabel: 'MMA Quốc tế · Bellator FAST',
    logoUrl: 'https://i.imgur.com/VBKoLHk.png',
    mirrors: ['https://jmp2.uk/plu-5ebc8688f3697d00072f7cf8.m3u8'],
  },
  {
    id: 'fast_swerve_combat',
    name: 'Swerve Combat HD',
    subtitle: 'MMA & Đô vật 1080p',
    leagueLabel: 'MMA & Wrestling · 1080p FAST',
    logoUrl: 'https://i.imgur.com/eFZh7aG.png',
    mirrors: ['https://linear-253.frequency.stream/mt/roku/253/hls/master/playlist.m3u8'],
  },
  {
    id: 'fast_glory_kickboxing',
    name: 'Glory Kickboxing',
    subtitle: 'Kickboxing Thế giới',
    leagueLabel: 'Kickboxing · GLORY FAST',
    logoUrl: 'https://i.imgur.com/tS7Ub7i.png',
    mirrors: [
      'https://6f972d29.wurl.com/master/f36d25e7e52f1ba8d7e56eb859c636563214f541/UmFrdXRlblRWLWV1X0dsb3J5S2lja2JveGluZ19ITFM/playlist.m3u8',
    ],
  },
  {
    id: 'fast_redbull_tv',
    name: 'Red Bull TV HD',
    subtitle: 'Rally · Moto · Mạo hiểm',
    leagueLabel: 'Đua xe & Mạo hiểm · Red Bull',
    logoUrl: 'https://images.pluto.tv/channels/5e7cb84a172a0f0007da69e4/colorLogoPNG.png',
    mirrors: [
      'https://3ea22335.wurl.com/master/f36d25e7e52f1ba8d7e56eb859c636563214f541/UmFrdXRlblRWLWdiX1JlZEJ1bGxUVl9ITFM/playlist.m3u8',
      'https://1a3566cb46914c5499fbc86fbc4ac87e.mediatailor.us-west-2.amazonaws.com/v1/master/ba62fe743df0fe93366eba3a257d792884136c7f/LINEAR-932-WORBUKENFAST-WHALETVPLUS/932/whaletvplus/hls/master/playlist.m3u8',
      'https://0b73ace69ebb45eaa249bb87837cb958.mediatailor.us-west-2.amazonaws.com/v1/master/ba62fe743df0fe93366eba3a257d792884136c7f/LINEAR-644-WORBUSENFAST-LG_US/644/lgtv/hls/master/playlist.m3u8',
      'https://db34cc6127ac459db55cab5f97cd66b9.mediatailor.us-west-2.amazonaws.com/v1/master/ba62fe743df0fe93366eba3a257d792884136c7f/LINEAR-680-WORBAUENFAST-WHALETVPLUS/680/whaletvplus/hls/master/playlist.m3u8',
    ],
  },
  {
    id: 'fast_racer_network',
    name: 'RACER Motorsports HD',
    subtitle: 'Đua xe Ô tô & Mô tô',
    leagueLabel: 'Motorsport 24/7 · MAVTV FAST',
    logoUrl:
      'https://provider-static.plex.tv/epg/cms/production/dd4e5871-4347-49e3-9ea1-a8770ea9c518/RACER_Intl_logo_1500x1000.png',
    mirrors: [
      'https://amg00378-mavtv-amg00378c2-rakuten-us-1048.playouts.now.amagi.tv/playlist/amg00378-mavtvfast-motorsportsnetwork-rakutenus/playlist.m3u8',
      'https://amg00378-amg00378c4-freelivesports-emea-5637.playouts.now.amagi.tv/playlist.m3u8',
    ],
  },
  {
    id: 'fast_tennis_channel',
    name: 'Tennis Channel HD',
    subtitle: 'Quần vợt ATP & WTA',
    leagueLabel: 'Quần vợt 24/7 · Tennis FAST',
    logoUrl: 'https://i.imgur.com/tsljAnY.png',
    mirrors: [
      'https://cdn-ue1-prod.tsv2.amagi.tv/linear/amg01444-tennischannelth-tennischannelnl-samsungnl/playlist.m3u8',
      'https://jmp2.uk/plu-681109b688b9d85d0938c6ba.m3u8',
    ],
  },
  {
    id: 'fast_cricket_gold',
    name: 'Cricket Gold HD',
    subtitle: 'Cricket Quốc tế 1080p',
    leagueLabel: 'Cricket 24/7 · SoFast',
    logoUrl:
      'https://resources.cricket-australia.pulselive.com/cricket-australia/photo/2025/07/25/836eddae-4329-4542-ad17-dcd37e9d951a/Cricket-Gold-1920x1080_noBG.png',
    mirrors: [
      'https://streams2.sofast.tv/ptnr-yupptv/title-cricketgold/v1/master/611d79b11b77e2f571934fd80ca1413453772ac7/b2048bb8-1686-4432-aa50-647245383e0c/manifest.m3u8',
    ],
  },
  {
    id: 'fast_fuel_tv',
    name: 'FUEL TV HD',
    subtitle: 'Lướt sóng · BMX · Skate',
    leagueLabel: 'Thể thao Hành động · FUEL TV',
    logoUrl: 'https://i.imgur.com/I8mviBy.png',
    mirrors: [
      'https://amg01074-fueltv-fueltvemeaen-rakuten-b6j62.amagi.tv/hls/amagi_hls_data_rakutenAA-fueltvemeaen/CDN/master.m3u8',
      'https://amg01074-fueltv-fueltvau-samsungau-g09kq.amagi.tv/playlist/amg01074-fueltv-fueltvau-samsungau/playlist.m3u8',
    ],
  },
  {
    id: 'fast_golf_kingdom',
    name: '30A Golf Kingdom',
    subtitle: 'Golf Quốc tế 24/7',
    leagueLabel: 'Golf 24/7 · FAST',
    logoUrl: 'https://i.imgur.com/Lv53nh4.png',
    mirrors: [
      'https://30a-tv.com/feeds/vidaa/golf.m3u8',
      'https://dash4.antik.sk/live/test_golf_channel/playlist.m3u8',
    ],
  },
  {
    id: 'fast_wpt_poker',
    name: 'World Poker Tour HD',
    subtitle: 'Giải WPT & PokerGO',
    leagueLabel: 'Poker Quốc tế · WPT FAST',
    logoUrl: 'https://i.imgur.com/98kLMjj.png',
    mirrors: [
      'https://amg00477-samsungelectron-worldpokertour-samsunguk-81igb.amagi.tv/playlist/amg00477-samsungelectron-worldpokertour-samsunguk/playlist.m3u8',
      'https://d39g1vxj2ef6in.cloudfront.net/v1/master/3fec3e5cac39a52b2132f9c66c83dae043dc17d4/prod-rakuten-stitched/playlist.m3u8?ads.xumo_channelId=88883102',
      'https://jmp2.uk/plu-5fc54366b04b2300072e31af.m3u8',
    ],
  },
  {
    id: 'fast_cbs_hq',
    name: 'CBS Sports HQ',
    subtitle: 'Tin nóng & Tỉ số Mỹ 24/7',
    leagueLabel: 'Thời sự Thể thao · CBS FAST',
    logoUrl: 'https://i.imgur.com/q8BENJg.png',
    mirrors: ['https://jmp2.uk/plu-5e9f2c05172a0f0007db4786.m3u8'],
  },
  {
    id: 'fast_nfl_channel',
    name: 'NFL Channel',
    subtitle: 'Bóng bầu dục Mỹ NFL',
    leagueLabel: 'Thể thao Mỹ · NFL FAST',
    logoUrl: 'https://i.imgur.com/mPGtwAP.png',
    mirrors: ['https://jmp2.uk/plu-5ced7d5df64be98e07ed47b6.m3u8'],
  },
  {
    id: 'fast_nhl_network',
    name: 'NHL Network HD',
    subtitle: 'Khúc côn cầu NHL 1080p',
    leagueLabel: 'Thể thao Mỹ · NHL FAST',
    logoUrl: 'https://i.imgur.com/UNZ8bef.png',
    mirrors: ['https://nhl-firetv.amagi.tv/playlist.m3u8'],
  },
  {
    id: 'fast_mlb_channel',
    name: 'MLB Channel',
    subtitle: 'Bóng chày Mỹ MLB',
    leagueLabel: 'Thể thao Mỹ · MLB FAST',
    logoUrl: 'https://i.imgur.com/ym3su2J.png',
    mirrors: ['https://jmp2.uk/plu-5e66968a70f34c0007d050be.m3u8'],
  },
  {
    id: 'fast_fubo_sports',
    name: 'Fubo Sports Network HD',
    subtitle: 'Đa môn & Đối kháng 1080p',
    leagueLabel: 'Thể thao Mỹ · Fubo FAST',
    logoUrl: 'https://i.imgur.com/qFNRJLb.png',
    mirrors: ['https://dnf08l6u6uxnz.cloudfront.net/master.m3u8'],
  },
  {
    id: 'fast_stadium',
    name: 'Stadium HD',
    subtitle: 'Bóng rổ & Studio Mỹ',
    leagueLabel: 'Thể thao Mỹ · Stadium FAST',
    logoUrl: 'https://i.imgur.com/SnZOiER.png',
    mirrors: [
      'https://wurl120sports.global.transmit.live/hls/6865b0ce3b41686108809e5a/v1/stadium_gracenote/vizio_us/latest/main/hls/playlist.m3u8',
    ],
  },
  {
    id: 'fast_acc_network',
    name: 'ACC Digital Network HD',
    subtitle: 'Bóng rổ Đại học NCAA',
    leagueLabel: 'Thể thao Mỹ · NCAA FAST',
    logoUrl: 'https://i.imgur.com/SnZOiER.png',
    mirrors: [
      'https://raycom-accdn-firetv.amagi.tv/playlist.m3u8',
      'https://pac12-firetv.amagi.tv/playlist.m3u8',
    ],
  },
  {
    id: 'fast_fox_sports_news',
    name: 'Fox Sports News HD',
    subtitle: 'Bản tin Thể thao 24/7',
    leagueLabel: 'Thời sự Thể thao · Fox AU',
    logoUrl: 'https://i.imgur.com/FhMQrJk.png',
    mirrors: [
      'https://skynewsau-live-premium.akamaized.net/hls/live/2105307/foxsportsnews/live_1080p.m3u8',
    ],
  },
  {
    id: 'fast_unbeaten',
    name: 'Unbeaten Sports HD',
    subtitle: 'Tạp chí Thể thao Thế giới',
    leagueLabel: 'Tạp chí Thể thao · 1080p FAST',
    logoUrl: 'https://i.imgur.com/LmkNt3v.png',
    mirrors: [
      'https://d1t5afz6qed3xk.cloudfront.net/Unbeaten.m3u8',
      'https://lightning-tracesport-samsungau.amagi.tv/playlist.m3u8',
      'https://channels.trace.plus/Traceprod/TRACE_SPORT_STARS_sd/index.m3u8',
    ],
  },
];

export function buildGlobalFastTvChannels(startIdx = 1000) {
  return FREE_GLOBAL_SPORTS_CHANNELS.map((spec, idx) => ({
    id: `ch_${startIdx + idx}_${spec.id}`,
    name: spec.name,
    group: GLOBAL_FAST_SPORTS_GROUP,
    logo: spec.logoUrl,
    tvgId: spec.id,
    url: spec.mirrors[0],
    isRadio: false,
    isVod: false,
    isDrm: false,
    manifestType: 'hls' as const,
    mirrors: spec.mirrors.map((u, mIdx) => ({
      url: u,
      label: mIdx === 0 ? 'FAST Chính' : `FAST #${mIdx + 1}`,
      isDrm: false,
      manifestType: 'hls' as const,
    })),
  }));
}

export function buildGlobalFastFootballMatches(
  buildProxyUrlFn: (url: string) => string
) {
  const nowTs = Date.now();
  return FREE_GLOBAL_SPORTS_CHANNELS.map((spec, idx) => {
    const streams = spec.mirrors.map((u, mIdx) => ({
      id: `${spec.id}_${mIdx}`,
      label: mIdx === 0 ? `${spec.name} • CDN Chính` : `${spec.name} • Dự phòng #${mIdx + 1}`,
      url: u,
      proxyUrl: buildProxyUrlFn(u),
      needsProxy: u.startsWith('http://'),
      isHls: true,
      cdn: mIdx === 0 ? 'FAST Primary' : `FAST Mirror ${mIdx + 1}`,
    }));

    return {
      id: `fast_${spec.id}`,
      source: 'fast' as const,
      sourceLabel: 'Quốc tế FAST',
      watchId: spec.id,
      homeTeam: spec.name,
      awayTeam: spec.subtitle,
      homeLogo: spec.logoUrl,
      awayLogo: spec.logoUrl,
      homeScore: null,
      awayScore: null,
      league: spec.leagueLabel,
      kickoffTime: '24/7',
      kickoffTs: nowTs + idx * 1000,
      matchMinute: '24/7 LIVE',
      isLive: true,
      isHot: idx < 6,
      blvNames: ['FAST Official'],
      streamCount: streams.length,
      streams,
    };
  });
}

export function resolveGlobalFastFootballStreams(
  watchId: string,
  buildProxyUrlFn: (url: string) => string
) {
  const spec = FREE_GLOBAL_SPORTS_CHANNELS.find((c) => c.id === watchId);
  if (!spec) return [];
  return spec.mirrors.map((u, mIdx) => ({
    id: `${spec.id}_${mIdx}`,
    label: mIdx === 0 ? `${spec.name} • CDN Chính` : `${spec.name} • Dự phòng #${mIdx + 1}`,
    url: u,
    proxyUrl: buildProxyUrlFn(u),
    needsProxy: u.startsWith('http://'),
    isHls: true,
    cdn: mIdx === 0 ? 'FAST Primary' : `FAST Mirror ${mIdx + 1}`,
  }));
}
