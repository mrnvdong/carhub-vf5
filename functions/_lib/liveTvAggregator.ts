// Multi-source Vietnamese & International Live TV Aggregator for CarHub VF5
// Ported from BMK TV Home (bmk-tv-launcher: VmtTvParser.kt + LiveChannelAggregator.kt)
//
// Unifies:
// 1. 48 Built-in Tier-1 Official Unencrypted Vietnamese Broadcast Seeds
//    (vtvdigital.vn, dethich.pw, freem3u.xyz, HaNoiIPTV, vnns.net)
// 2. Primary vmttv playlist (EPG lichphatsong.io.vn/epg.xml, 53+ local stations, Radio VOV/VOH, ClearKey TV360)
// 3. 5 Live-verified GitHub Vietnam IPTV playlists (iptv-org, adeel-vn, khanh71, bugsfree-vn, thung65-free)
// 4. 28 Global 24/7 FAST Sports channels (FIFA+, beIN SPORTS XTRA, CBS Golazo, Red Bull TV, DAZN...)
//
// Deduplicates heterogeneous channel names into canonical multi-mirror channels (up to 6 ranked mirrors each),
// prioritizing clear unencrypted HLS (.m3u8) first for 100% iOS Safari / Apple CarPlay + VF5 compatibility.

import {
  buildGlobalFastTvChannels,
  FREE_GLOBAL_SPORTS_CHANNELS,
  GLOBAL_FAST_SPORTS_GROUP,
} from './freeGlobalSports.ts';
import { isSafePublicHttpUrl } from './security.ts';
import type { BenchmarkTvCdnId, TvSpeedTelemetryDoc } from './sourceScanner.ts';

export const GROUP_VTV = 'VTV';
export const GROUP_HTV = 'HTV & HTVC';
export const GROUP_VTVCAB = 'VTVcab';
export const GROUP_SCTV = 'SCTV';
export const GROUP_TV360_SPORT = 'TV360 & Thể Thao';
export const GROUP_GLOBAL_SPORTS = GLOBAL_FAST_SPORTS_GROUP;
export const GROUP_ENTERTAINMENT = 'Giải trí & TVB';
export const GROUP_LOCAL = 'Địa phương';
export const GROUP_INTERNATIONAL = 'Quốc Tế';
export const GROUP_ASIAN = 'Hàn · Trung · Châu Á';
export const GROUP_RADIO = 'Radio';
export const GROUP_EXTRA = 'Phim & Sự kiện (vmttv)';

export const CURATED_GROUP_ORDER: string[] = [
  GROUP_VTV,
  GROUP_RADIO,
  GROUP_HTV,
  GROUP_VTVCAB,
  GROUP_SCTV,
  GROUP_TV360_SPORT,
  GROUP_GLOBAL_SPORTS,
  GROUP_INTERNATIONAL,
  GROUP_ASIAN,
  GROUP_ENTERTAINMENT,
  GROUP_LOCAL,
  GROUP_EXTRA,
];

export interface UpstreamPlaylistSource {
  id: string;
  label: string;
  url: string;
}

export const SUPPLEMENTAL_PLAYLIST_SOURCES: UpstreamPlaylistSource[] = [
  {
    id: 'iptv-org',
    label: 'IPTV-Org VN',
    url: 'https://iptv-org.github.io/iptv/countries/vn.m3u',
  },
  {
    id: 'adeel-vn',
    label: 'VN Validated',
    url: 'https://raw.githubusercontent.com/AdeelWajid/iptv_validated_list/main/playlists/countries/vn.m3u',
  },
  {
    id: 'khanh71',
    label: 'All-In-One VN',
    url: 'https://raw.githubusercontent.com/khanh71/All-In-One-IPTV/main/http-iptv.m3u',
  },
  {
    id: 'bugsfree-vn',
    label: 'LiveTV VN',
    url: 'https://raw.githubusercontent.com/bugsfreeweb/LiveTVCollector/main/LiveTV/Vietnam/LiveTV.m3u',
  },
  {
    id: 'thung65-free',
    label: 'Truyền hình Free',
    url: 'https://raw.githubusercontent.com/thung65/Iptv-vietnam/main/truyenhinhfree',
  },
];

export interface ClearKeySpec {
  pairs: Record<string, string>; // lowercased 32-hex kid -> 32-hex key
  rawJwkJson?: string;
}

export interface AggregatedStreamMirror {
  url: string;
  label: string;
  ua?: string;
  referer?: string;
  isDrm: boolean;
  manifestType: 'hls' | 'mpd';
  clearKey?: string;
  priority: number;
  _ckSpec?: ClearKeySpec;
  _sourceId?: string;
}

export interface AggregatedTvChannel {
  id: string;
  name: string;
  group: string;
  rawGroup: string;
  logo: string;
  tvgId: string;
  url: string;
  ua?: string;
  referer?: string;
  isRadio: boolean;
  isVod: boolean;
  isDrm: boolean;
  manifestType: 'hls' | 'mpd';
  clearKey?: string;
  isDuplicateContent: boolean;
  mirrors: Array<{
    url: string;
    label: string;
    ua?: string;
    referer?: string;
    isDrm: boolean;
    manifestType: 'hls' | 'mpd';
    clearKey?: string;
  }>;
  _mirrorsFull?: AggregatedStreamMirror[];
}

interface SeedSpec {
  id: string;
  name: string;
  tvgId: string;
  group: string;
  urls: string[];
}

const MAX_MIRRORS_PER_CHANNEL = 6;

/**
 * 48 Built-in Tier-1 official/verified unencrypted Vietnamese broadcast streams
 * (all segment-verified sync=0x47, clear HLS from Vietnam ISPs).
 */
export const VERIFIED_SEEDS: SeedSpec[] = [
  // VTV National Suite (12 channels)
  {
    id: 'vtv1',
    name: 'VTV1 HD',
    tvgId: 'vtv1hd',
    group: GROUP_VTV,
    urls: [
      'https://vtvgolive-sctvdrm.vtvdigital.vn/manifest/vtv1/master.m3u8',
      'https://freem3u.xyz/api/live/play.m3u8?vid=2',
      'https://HaNoiIPTV.short.gy/HaNoiIPTV-VTV1_HD',
    ],
  },
  {
    id: 'vtv2',
    name: 'VTV2 HD',
    tvgId: 'vtv2hd',
    group: GROUP_VTV,
    urls: [
      'https://vtvgolive-sctvdrm.vtvdigital.vn/manifest/vtv2/master.m3u8',
      'http://125hvt.ddns.net:21585/vtv2/playlist.m3u8',
    ],
  },
  {
    id: 'vtv3',
    name: 'VTV3 HD',
    tvgId: 'vtv3hd',
    group: GROUP_VTV,
    urls: [
      'https://vtvgolive-sctvdrm.vtvdigital.vn/manifest/vtv3/master.m3u8',
      'https://dethich.pw/vtv3/index.m3u8',
      'http://125hvt.ddns.net:21585/vtv3/playlist.m3u8',
    ],
  },
  {
    id: 'vtv4',
    name: 'VTV4 HD',
    tvgId: 'vtv4hd',
    group: GROUP_VTV,
    urls: [
      'https://vtvgolive-sctvdrm.vtvdigital.vn/manifest/vtv4/master.m3u8',
      'https://dethich.pw/vtv4/index.m3u8',
    ],
  },
  {
    id: 'vtv5',
    name: 'VTV5 HD',
    tvgId: 'vtv5hd',
    group: GROUP_VTV,
    urls: [
      'https://vtvgolive-sctvdrm.vtvdigital.vn/manifest/vtv5/master.m3u8',
      'https://freem3u.xyz/api/live/play.m3u8?vid=110',
      'https://HaNoiIPTV.short.gy/HaNoiIPTV-VTV5_HD',
    ],
  },
  {
    id: 'vtv5taynguyen',
    name: 'VTV5 Tây Nguyên HD',
    tvgId: 'vtv5tn',
    group: GROUP_VTV,
    urls: [
      'https://vtvgolive-sctvdrm.vtvdigital.vn/manifest/vtv5tn/master.m3u8',
      'http://dethich.pw/vtv5tn/index.m3u8',
    ],
  },
  {
    id: 'vtv5taynambo',
    name: 'VTV5 Tây Nam Bộ HD',
    tvgId: 'vtv5tnb',
    group: GROUP_VTV,
    urls: [
      'https://vtvgolive-sctvdrm.vtvdigital.vn/manifest/vtv5tnb/master.m3u8',
      'https://dethich.pw/vtv5tnb/index.m3u8',
    ],
  },
  {
    id: 'vtv6',
    name: 'VTV6 HD',
    tvgId: 'vtv6hd',
    group: GROUP_VTV,
    urls: [
      'https://dethich.pw/vtv6/index.m3u8',
      'https://HaNoiIPTV.short.gy/HaNoiIPTV-VTV6_HD',
    ],
  },
  {
    id: 'vtv7',
    name: 'VTV7 HD',
    tvgId: 'vtv7hd',
    group: GROUP_VTV,
    urls: [
      'https://vtvgolive-sctvdrm.vtvdigital.vn/manifest/vtv7/master.m3u8',
      'https://dethich.pw/vtv7/index.m3u8',
    ],
  },
  {
    id: 'vtv8',
    name: 'VTV8 HD',
    tvgId: 'vtv8hd',
    group: GROUP_VTV,
    urls: [
      'https://vtvgolive-sctvdrm.vtvdigital.vn/manifest/vtv8/master.m3u8',
      'https://dethich.pw/vtv8/index.m3u8',
    ],
  },
  {
    id: 'vtv9',
    name: 'VTV9 HD',
    tvgId: 'vtv9hd',
    group: GROUP_VTV,
    urls: [
      'https://vtvgolive-sctvdrm.vtvdigital.vn/manifest/vtv9/master.m3u8',
      'https://dethich.pw/vtv9/index.m3u8',
    ],
  },
  {
    id: 'vtv10',
    name: 'VTV10 HD (VTV Cần Thơ)',
    tvgId: 'vtv10hd',
    group: GROUP_VTV,
    urls: [
      'https://dethich.pw/vtv10/index.m3u8',
      'https://vtvgolive-sctvdrm.vtvdigital.vn/manifest/vtv6/master.m3u8',
    ],
  },

  // HTV & HTVC Suite (8 channels)
  {
    id: 'htv7',
    name: 'HTV7 HD',
    tvgId: 'htv7hd',
    group: GROUP_HTV,
    urls: ['https://freem3u.xyz/api/live/play.m3u8?vid=193'],
  },
  {
    id: 'htv9',
    name: 'HTV9 HD',
    tvgId: 'htv9hd',
    group: GROUP_HTV,
    urls: ['https://freem3u.xyz/api/live/play.m3u8?vid=194'],
  },
  {
    id: 'htv2',
    name: 'HTV2 - Vie Channel',
    tvgId: 'htv2hd',
    group: GROUP_HTV,
    urls: [
      'https://freem3u.xyz/api/live/play.m3u8?vid=191',
      'https://tv.vietanhtv.top/vieon/vieon.php?id=vie-channel-htv2-hd',
      'https://HaNoiIPTV.short.gy/HaNoiIPTV-HTV2_HD',
    ],
  },
  {
    id: 'htvthethao',
    name: 'HTV Thể Thao HD',
    tvgId: 'htvthethao',
    group: GROUP_HTV,
    urls: ['https://dethich.pw/htvthethao/index.m3u8'],
  },
  {
    id: 'htv1',
    name: 'HTV1',
    tvgId: 'htv1',
    group: GROUP_HTV,
    urls: ['https://freem3u.xyz/api/live/play.m3u8?vid=190'],
  },
  {
    id: 'htv3',
    name: 'HTV3',
    tvgId: 'htv3',
    group: GROUP_HTV,
    urls: ['https://freem3u.xyz/api/live/play.m3u8?vid=192'],
  },
  {
    id: 'htv4',
    name: 'HTV Key (HTV4)',
    tvgId: 'htv4',
    group: GROUP_HTV,
    urls: ['https://freem3u.xyz/api/live/play.m3u8?vid=9'],
  },
  {
    id: 'htvcgiadinh',
    name: 'HTVC Gia Đình HD',
    tvgId: 'htvcgiadinh',
    group: GROUP_HTV,
    urls: [
      'https://dethich.pw/htvcgiadinh/index.m3u8',
      'https://freem3u.xyz/api/live/play.m3u8?vid=11',
    ],
  },

  // VTVcab Sports & Cinema (9 channels)
  {
    id: 'onsports',
    name: 'ON Sports HD',
    tvgId: 'onsports',
    group: GROUP_VTVCAB,
    urls: ['https://freem3u.xyz/api/live/play.m3u8?oid=onsports'],
  },
  {
    id: 'onsports+',
    name: 'ON Sports+ HD',
    tvgId: 'onsportsplus',
    group: GROUP_VTVCAB,
    urls: ['https://freem3u.xyz/api/live/play.m3u8?oid=onsportsplus'],
  },
  {
    id: 'onsportsnews',
    name: 'ON Sports News HD',
    tvgId: 'onsportsnews',
    group: GROUP_VTVCAB,
    urls: ['https://freem3u.xyz/api/live/play.m3u8?oid=onsportsnews'],
  },
  {
    id: 'onfootball',
    name: 'ON Football HD',
    tvgId: 'onfootball',
    group: GROUP_VTVCAB,
    urls: ['https://freem3u.xyz/api/live/play.m3u8?oid=onfootball'],
  },
  {
    id: 'ongolf',
    name: 'ON Golf HD',
    tvgId: 'ongolf',
    group: GROUP_VTVCAB,
    urls: ['https://freem3u.xyz/api/live/play.m3u8?oid=ongolf'],
  },
  {
    id: 'onphimviet',
    name: 'ON Phim Việt HD',
    tvgId: 'onphimviet',
    group: GROUP_VTVCAB,
    urls: ['https://freem3u.xyz/api/live/play.m3u8?vid=175'],
  },
  {
    id: 'oncine',
    name: 'ON Cine HD',
    tvgId: 'oncine',
    group: GROUP_VTVCAB,
    urls: [
      'https://freem3u.xyz/api/live/play.m3u8?vid=176',
      'https://HaNoiIPTV.short.gy/HaNoiIPTV-ON_Cine_HD_du_phong',
    ],
  },
  {
    id: 'onmovies',
    name: 'ON Movies HD',
    tvgId: 'onmovies',
    group: GROUP_VTVCAB,
    urls: [
      'https://freem3u.xyz/api/live/play.m3u8?vid=181',
      'https://HaNoiIPTV.short.gy/HaNoiIPTV-ON_Movies_HD_du_phong',
    ],
  },
  {
    id: 'onechannel',
    name: 'ON E Channel HD',
    tvgId: 'onechannel',
    group: GROUP_VTVCAB,
    urls: [
      'https://freem3u.xyz/api/live/play.m3u8?vid=182',
      'https://HaNoiIPTV.short.gy/HaNoiIPTV-ON_E_Channel_HD_du_phong',
    ],
  },

  // SCTV Official Unencrypted Suite (14 channels)
  {
    id: 'sctv2',
    name: 'SCTV2 - TodayTV',
    tvgId: 'sctv2',
    group: GROUP_SCTV,
    urls: [
      'https://vtvgolive-sctvdrm.vtvdigital.vn/manifest/sctv2/master.m3u8',
      'https://freem3u.xyz/api/live/play.m3u8?vid=201',
    ],
  },
  {
    id: 'sctv3',
    name: 'SCTV3 - SeeTV',
    tvgId: 'sctv3',
    group: GROUP_SCTV,
    urls: ['https://vtvgolive-sctvdrm.vtvdigital.vn/manifest/sctv3/master.m3u8'],
  },
  {
    id: 'sctv4',
    name: 'SCTV4 HD',
    tvgId: 'sctv4',
    group: GROUP_SCTV,
    urls: ['https://vtvgolive-sctvdrm.vtvdigital.vn/manifest/sctv4/master.m3u8'],
  },
  {
    id: 'sctv6',
    name: 'SCTV6 - FIM360',
    tvgId: 'sctv6',
    group: GROUP_SCTV,
    urls: [
      'https://vtvgolive-sctvdrm.vtvdigital.vn/manifest/sctv6/master.m3u8',
      'https://freem3u.xyz/api/live/play.m3u8?vid=232',
    ],
  },
  {
    id: 'sctv7',
    name: 'SCTV7 HD',
    tvgId: 'sctv7',
    group: GROUP_SCTV,
    urls: ['https://vtvgolive-sctvdrm.vtvdigital.vn/manifest/sctv7/master.m3u8'],
  },
  {
    id: 'sctv9',
    name: 'SCTV9 - Phim Châu Á',
    tvgId: 'sctv9',
    group: GROUP_SCTV,
    urls: ['https://vtvgolive-sctvdrm.vtvdigital.vn/manifest/sctv9/master.m3u8'],
  },
  {
    id: 'sctv11',
    name: 'SCTV11 - TVStar',
    tvgId: 'sctv11',
    group: GROUP_SCTV,
    urls: ['https://vtvgolive-sctvdrm.vtvdigital.vn/manifest/sctv11/master.m3u8'],
  },
  {
    id: 'sctv12',
    name: 'SCTV12 - Du lịch',
    tvgId: 'sctv12',
    group: GROUP_SCTV,
    urls: ['https://vtvgolive-sctvdrm.vtvdigital.vn/manifest/sctv12/master.m3u8'],
  },
  {
    id: 'sctv13',
    name: 'SCTV13 - Phụ nữ',
    tvgId: 'sctv13',
    group: GROUP_SCTV,
    urls: ['https://vtvgolive-sctvdrm.vtvdigital.vn/manifest/sctv13/master.m3u8'],
  },
  {
    id: 'sctv14',
    name: 'SCTV14 - Phim Việt',
    tvgId: 'sctv14',
    group: GROUP_SCTV,
    urls: ['https://vtvgolive-sctvdrm.vtvdigital.vn/manifest/sctv14/master.m3u8'],
  },
  {
    id: 'sctv16',
    name: 'SCTV16 - Phim Đặc Sắc',
    tvgId: 'sctv16',
    group: GROUP_SCTV,
    urls: ['https://vtvgolive-sctvdrm.vtvdigital.vn/manifest/sctv16/master.m3u8'],
  },
  {
    id: 'sctv18',
    name: 'SCTV18 HD',
    tvgId: 'sctv18',
    group: GROUP_SCTV,
    urls: ['https://vtvgolive-sctvdrm.vtvdigital.vn/manifest/sctv18/master.m3u8'],
  },
  {
    id: 'sctv19',
    name: 'SCTV19 HD',
    tvgId: 'sctv19',
    group: GROUP_SCTV,
    urls: ['https://vtvgolive-sctvdrm.vtvdigital.vn/manifest/sctv19/master.m3u8'],
  },
  {
    id: 'sctv20',
    name: 'SCTV20 HD',
    tvgId: 'sctv20',
    group: GROUP_SCTV,
    urls: ['https://vtvgolive-sctvdrm.vtvdigital.vn/manifest/sctv20/master.m3u8'],
  },

  // THVL Vĩnh Long 1-5 (5 channels)
  {
    id: 'thvl1',
    name: 'THVL1 HD',
    tvgId: 'thvl1hd',
    group: GROUP_LOCAL,
    urls: [
      'https://dethich.pw/thvl1/index.m3u8',
      'https://freem3u.xyz/api/live/play.m3u8?vid=25',
      'https://HaNoiIPTV.short.gy/HaNoiIPTV-THVL1_HD',
    ],
  },
  {
    id: 'thvl2',
    name: 'THVL2 HD',
    tvgId: 'thvl2hd',
    group: GROUP_LOCAL,
    urls: [
      'https://1011154949.vnns.net/CDN-FPT02/THVL2-HD-1080p/playlist.m3u8',
      'https://freem3u.xyz/api/live/play.m3u8?vid=26',
      'https://HaNoiIPTV.short.gy/HaNoiIPTV-THVL2_HD',
    ],
  },
  {
    id: 'thvl3',
    name: 'THVL3 HD',
    tvgId: 'thvl3hd',
    group: GROUP_LOCAL,
    urls: [
      'https://dethich.pw/thvl3/index.m3u8',
      'https://freem3u.xyz/api/live/play.m3u8?vid=219',
    ],
  },
  {
    id: 'thvl4',
    name: 'THVL4 HD',
    tvgId: 'thvl4hd',
    group: GROUP_LOCAL,
    urls: [
      'https://dethich.pw/thvl4/index.m3u8',
      'https://freem3u.xyz/api/live/play.m3u8?vid=220',
    ],
  },
  {
    id: 'thvl5',
    name: 'THVL5 HD',
    tvgId: 'thvl5hd',
    group: GROUP_LOCAL,
    urls: ['https://freem3u.xyz/api/live/play.m3u8?vid=91'],
  },
];

const ATTR_REGEX = /([a-zA-Z0-9_-]+)\s*=\s*"([^"]*)"/g;
const HEX_PAIR_EXACT_REGEX = /^\s*([0-9a-fA-F]{16,64})\s*:\s*([0-9a-fA-F]{16,64})\s*$/;
const HEX_PAIR_GLOBAL_REGEX = /([0-9a-fA-F]{32})\s*:\s*([0-9a-fA-F]{32})/g;
const JSON_HEX_MAP_REGEX = /"([0-9a-fA-F]{32})"\s*:\s*"([0-9a-fA-F]{32})"/g;
const PAREN_TAG_REGEX = /\s*[([][^)\]]*[)\]]/g;
const QUALITY_WORD_REGEX =
  /\b(?:hd|fhd|uhd|sd|4k|1080p|720p|576p|480p|backup|du\s*phong|link\s*\d+|sv\s*\d+)\b/gi;

export function normalizeLiveStreamUrl(rawUrl: string): string {
  // Wowza Streaming Engine (e.g. VOV Giao thông str.vov.gov.vn/...sdp_aac/chunklist_w12345.m3u8)
  // rotates session w<id>; rewrite to /playlist.m3u8 so a fresh session is always issued.
  if (/\.sdp[a-z0-9_-]*\/chunklist_w\d+\.m3u8(\?.*)?$/i.test(rawUrl)) {
    return rawUrl.replace(/\/chunklist_w\d+\.m3u8(\?.*)?$/i, '/playlist.m3u8$1');
  }
  return rawUrl;
}

export function normalizeKey(raw: string): string {
  if (!raw) return '';
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9+]+/g, '');
}

export function cleanDisplayName(raw: string): string {
  const cleaned = raw
    .replace(/\s*\(\d+p\)\s*/gi, ' ')
    .replace(/\s*\[Geo-blocked\]\s*/gi, ' ')
    .replace(/\s*-\s*Báo và PTTH.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || raw.trim();
}

export function canonicalChannelKey(rawName: string): string {
  const stripped = rawName
    .replace(PAREN_TAG_REGEX, ' ')
    .replace(/\s*-\s*Báo và PTTH.*$/i, '')
    .replace(/\s*\|\s*VĨNH LONG.*$/i, '')
    .replace(/\s*-\s*Vie\s*Channel.*$/i, '')
    .replace(/\s*-\s*TODAY\s*TV.*$/i, '')
    .replace(/^VTVcab\s*\d+\s*-\s*/i, '')
    .replace(/^((?:sctv|htv|thvl)\s*\d+)\b\s*[-–:|].*$/i, '$1')
    .replace(/^(vtv\s*(?:[1-46-9]|10))\b\s*[-–:|].*$/i, '$1')
    .replace(QUALITY_WORD_REGEX, ' ')
    .trim();

  const norm = normalizeKey(stripped);
  switch (norm) {
    case 'vtv5tn':
    case 'vtv5taynguyen':
      return 'vtv5taynguyen';
    case 'vtv5tnb':
    case 'vtv5taynambo':
      return 'vtv5taynambo';
    case 'vtv6':
      return 'vtv6';
    case 'vtvcantho':
    case 'vtv10':
      return 'vtv10';
    case 'htvsports':
    case 'htvthethao':
      return 'htvthethao';
    case 'htvkey':
    case 'htv4':
      return 'htv4';
    case 'htvcfamily':
    case 'htvcgiadinh':
      return 'htvcgiadinh';
    case 'htvcdulich':
    case 'htvcdulichcuocsong':
      return 'htvcdulich';
    case 'vinhlongtv1':
    case 'vinhlong1':
    case 'thvl1':
      return 'thvl1';
    case 'vinhlongtv2':
    case 'vinhlong2':
    case 'thvl2':
      return 'thvl2';
    case 'vinhlongtv3':
    case 'vinhlong3':
    case 'thvl3':
      return 'thvl3';
    case 'vinhlongtv4':
    case 'vinhlong4':
    case 'thvl4':
      return 'thvl4';
    case 'vinhlongtv5':
    case 'vinhlong5':
    case 'thvl5':
      return 'thvl5';
    case 'hanoitv1':
    case 'hanoi1':
    case 'hanoitv':
      return 'hanoi1';
    case 'hanoitv2':
    case 'hanoi2':
      return 'hanoi2';
    case 'onechannel':
    case 'one':
      return 'onechannel';
    case 'onsportsplus':
    case 'onsports+':
      return 'onsports+';
    case 'asianfoodnetworkvietnam':
      return 'asianfoodnetwork';
    case 'outdoorchannelvietnam':
      return 'outdoorchannel';
    case 'hbovietnam':
      return 'hbo';
    case 'cinemaxvietnam':
      return 'cinemax';
    case 'axnvietnam':
      return 'axn';
    case 'warnertvvietnam':
      return 'warnertv';
    case 'cartoonnetworkvietnam':
      return 'cartoonnetwork';
    case 'discoveryvietnam':
    case 'discoverychannelvietnam':
      return 'discovery';
    case 'animalplanetvietnam':
      return 'animalplanet';
    case 'davincivietnam':
      return 'davinci';
    case 'dreamworksvietnam':
      return 'dreamworks';
    case 'kixvietnam':
      return 'kix';
    case 'tlcvietnam':
      return 'tlc';
    case 'hgtvvietnam':
      return 'hgtv';
    default:
      return norm;
  }
}

export function buildClearKeySpec(
  licenseType: string,
  licenseKey: string
): ClearKeySpec | undefined {
  const trimmed = (licenseKey || '').trim();
  if (!trimmed) return undefined;
  const typeLower = (licenseType || '').trim().toLowerCase();
  if (typeLower && !typeLower.includes('clearkey') && !typeLower.includes('widevine')) {
    return undefined;
  }

  if (trimmed.startsWith('{') && trimmed.includes('"keys"')) {
    return { pairs: {}, rawJwkJson: trimmed };
  }

  const exact = trimmed.match(HEX_PAIR_EXACT_REGEX);
  if (exact) {
    return {
      pairs: { [exact[1].toLowerCase()]: exact[2].toLowerCase() },
    };
  }

  const pairs: Record<string, string> = {};
  if (trimmed.startsWith('{')) {
    for (const m of trimmed.matchAll(JSON_HEX_MAP_REGEX)) {
      pairs[m[1].toLowerCase()] = m[2].toLowerCase();
    }
  } else if (trimmed.includes(',') || trimmed.includes(';')) {
    for (const m of trimmed.matchAll(HEX_PAIR_GLOBAL_REGEX)) {
      pairs[m[1].toLowerCase()] = m[2].toLowerCase();
    }
  }

  if (Object.keys(pairs).length > 0) {
    return { pairs };
  }
  return undefined;
}

export function mergeClearKeySpecs(
  a?: ClearKeySpec,
  b?: ClearKeySpec
): ClearKeySpec | undefined {
  if (!a) return b;
  if (!b) return a;
  return {
    pairs: { ...a.pairs, ...b.pairs },
    rawJwkJson: a.rawJwkJson || b.rawJwkJson,
  };
}

export function serializeClearKeySpec(spec?: ClearKeySpec): string | undefined {
  if (!spec) return undefined;
  const entries = Object.entries(spec.pairs);
  if (entries.length === 1 && !spec.rawJwkJson) {
    return `${entries[0][0]}:${entries[0][1]}`;
  }
  if (entries.length > 1) {
    return JSON.stringify(spec.pairs);
  }
  return spec.rawJwkJson || undefined;
}

/**
 * Ranks CDN reliability from Vietnam ISP & Apple CarPlay compatibility telemetry
 * (lower number = higher priority):
 * - Tier 1 (10-22): Direct official VN broadcast HLS & FAST Sports CDNs (universal HLS, 0 DRM issues on iOS Safari)
 * - Tier 2 (28-45): Validated community HLS relays (HaNoiIPTV, 125hvt, iptv-org, adeel-vn, khanh71, bugsfree, thung65)
 * - Tier 3 (62-88): ClearKey DASH (.mpd) streams & rate-limited proxies (vmttv.dpdns.org)
 */
export function computeMirrorPriority(
  url: string,
  hasClearKeyOrMpd: boolean,
  sourceId: string
): number {
  const u = url.toLowerCase();
  if (u.includes('vtvdigital.vn')) return 10;
  if (sourceId === 'fast-primary') return 12;
  if (u.includes('vieon.vn') || u.includes('dethich.pw')) return 14;
  if (u.includes('freem3u.xyz')) return 16;
  if (
    u.includes('vnns.net') ||
    u.includes('sctvonline.vn') ||
    u.includes('vtvcab.vn') ||
    u.includes('thvli.vn')
  ) {
    return 18;
  }
  if (sourceId === 'fast-mirror') return 20;
  if (u.includes('tv.vietanhtv.top')) return 22;
  if (u.includes('hanoiiptv.short.gy')) return 28;
  if (u.includes('125hvt.ddns.net')) return 30;
  if (u.includes('vmttv.dpdns.org')) return hasClearKeyOrMpd ? 78 : 88;
  if (u.includes('vtvprime.vn')) return hasClearKeyOrMpd ? 62 : 72;
  if (hasClearKeyOrMpd) return 65;
  if (sourceId === 'seed' || sourceId === 'iptv-org' || sourceId === 'adeel-vn' || sourceId === 'khanh71') {
    return 35;
  }
  return 44;
}

export function identifyTvCdnId(url: string, sourceId?: string): BenchmarkTvCdnId | null {
  const u = url.toLowerCase();
  if (u.includes('vtvdigital.vn')) return 'vtvdigital';
  if (
    sourceId === 'fast-primary' ||
    sourceId === 'fast-mirror' ||
    u.includes('amagi.tv') ||
    u.includes('redbull.tv') ||
    u.includes('dazn') ||
    u.includes('wurl.tv')
  ) {
    return 'fast';
  }
  if (u.includes('dethich.pw')) return 'dethich';
  if (u.includes('freem3u.xyz')) return 'freem3u';
  if (
    u.includes('vnns.net') ||
    u.includes('sctvonline.vn') ||
    u.includes('vtvcab.vn') ||
    u.includes('thvli.vn')
  ) {
    return 'vnns';
  }
  if (u.includes('vietanhtv.top') || u.includes('vieon.vn')) return 'vietanhtv';
  if (u.includes('hanoiiptv.short.gy')) return 'hanoiiptv';
  if (u.includes('125hvt.ddns.net')) return 'hvt125';
  if (u.includes('vmttv.dpdns.org')) return 'vmttv';
  return null;
}

export function computeDynamicMirrorPriority(
  url: string,
  hasClearKeyOrMpd: boolean,
  sourceId: string,
  tvSpeed?: TvSpeedTelemetryDoc
): number {
  const base = computeMirrorPriority(url, hasClearKeyOrMpd, sourceId);
  if (!tvSpeed || tvSpeed.measuredBy !== 'note8-vn') return base;

  const cdnId = identifyTvCdnId(url, sourceId);
  if (!cdnId) return base;
  const metric = tvSpeed.cdnMetrics?.[cdnId];
  if (!metric) return base;

  // Keep ClearKey DASH (.mpd) strictly >= 60 so iOS Safari / Apple CarPlay always prefers clear HLS (< 58)
  if (hasClearKeyOrMpd) {
    return metric.ok ? base : Math.max(base, 92);
  }

  if (cdnId === 'vmttv') {
    return metric.ok ? base : 94;
  }

  // Demote offline/stalled clear HLS CDNs (e.g. timed-out HaNoiIPTV) below healthy ClearKey DASH (62-65)
  // so international channels on mytvnet.vn / seenow.vn never stall on dead supplemental mirrors,
  // while still staying ahead of flaky vmttv.dpdns.org MPD (78).
  if (!metric.ok) {
    return Math.max(base, 74);
  }

  const dynamicRank =
    8 + Math.round((100 - metric.speedScore) * 0.36) + Math.round(base * 0.15);
  return Math.min(52, Math.max(8, dynamicRank));
}

function parseAttributes(segment: string): Record<string, string> {
  const map: Record<string, string> = {};
  ATTR_REGEX.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ATTR_REGEX.exec(segment)) !== null) {
    map[m[1].toLowerCase()] = m[2];
  }
  return map;
}

function findTitleCommaIndex(extInfLine: string): number {
  let inQuotes = false;
  for (let i = 0; i < extInfLine.length; i++) {
    const c = extInfLine[i];
    if (c === '"') inQuotes = !inQuotes;
    else if (c === ',' && !inQuotes) return i;
  }
  return extInfLine.lastIndexOf(',');
}

export function detectDuplicateContent(
  groupTitle: string,
  _name: string,
  streamUrl: string
): boolean {
  const g = normalizeKey(groupTitle);
  const u = streamUrl.toLowerCase();
  if (
    u.includes('kkphimplayer') ||
    u.includes('phimapi') ||
    u.includes('opstream') ||
    u.includes('rumble.com/hls-vod')
  ) {
    return true;
  }
  if (g.includes('liveevents')) return true;
  if (
    g.includes('colatv') ||
    g.includes('gavang') ||
    g.includes('xoiche') ||
    g.includes('khandai')
  ) {
    return true;
  }
  return false;
}

export function classifyCuratedGroup(
  groupTitle: string,
  name: string,
  isDuplicate: boolean
): string {
  if (groupTitle === GROUP_GLOBAL_SPORTS) return GROUP_GLOBAL_SPORTS;
  if (isDuplicate) return GROUP_EXTRA;
  const g = normalizeKey(groupTitle);
  const n = normalizeKey(name);

  if (
    g === 'radio' ||
    g.includes('radio') ||
    g.includes('vov') ||
    /\b(vov\s*[1-5]|vov\s*giao\s*thong|voh\s*fm|fm\s*\d+)/i.test(
      name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/gi, 'd')
    )
  ) {
    return GROUP_RADIO;
  }
  if (n.startsWith('vtv') && !n.startsWith('vtvcab') && !n.startsWith('vtvprime')) {
    return GROUP_VTV;
  }
  if (g === 'vtv' || (g.includes('vtv') && !g.includes('vtvcab') && !g.includes('vtvprime'))) {
    return GROUP_VTV;
  }
  if (n.startsWith('htv') || g.includes('htvc') || g === 'htv' || g.startsWith('htv')) {
    return GROUP_HTV;
  }
  if (n.startsWith('sctv') || g.includes('sctv')) {
    return GROUP_SCTV;
  }
  if (
    n.startsWith('vtvcab') ||
    n.startsWith('onsport') ||
    n.startsWith('onfoot') ||
    n.startsWith('ongolf') ||
    n.startsWith('oncine') ||
    n.startsWith('onmovie') ||
    n.startsWith('onphim') ||
    n.startsWith('onechannel') ||
    n.startsWith('onbibi') ||
    n.startsWith('onkids') ||
    n.startsWith('onlife') ||
    n.startsWith('onmusic') ||
    n.startsWith('oninfo') ||
    n.startsWith('ono2') ||
    g.includes('vtvcab')
  ) {
    return GROUP_VTVCAB;
  }
  if (
    g.includes('hanquoc') ||
    g.includes('trungquoc') ||
    g.includes('thailan') ||
    g === 'korea' ||
    g === 'china' ||
    g === 'thailand' ||
    /^cctv\d/.test(n)
  ) {
    return GROUP_ASIAN;
  }
  if (
    g.includes('quocte') ||
    g.includes('inthebox') ||
    g.includes('nhat') ||
    g.includes('anh') ||
    g.includes('israel')
  ) {
    return GROUP_INTERNATIONAL;
  }
  if (
    g.includes('thethao') ||
    g.includes('tv360') ||
    g.includes('vtvprime') ||
    g.includes('sport') ||
    n.startsWith('tv360') ||
    n.startsWith('360')
  ) {
    return GROUP_TV360_SPORT;
  }
  if (
    n.startsWith('thvl') ||
    n.startsWith('vinhlong') ||
    n.startsWith('hanoi') ||
    n === 'antv' ||
    n === 'qpvn' ||
    g.includes('diaphuong') ||
    g.includes('tinh') ||
    g.includes('thietyeu')
  ) {
    return GROUP_LOCAL;
  }
  if (g.includes('giaitri') || g.includes('tvb') || g.includes('phim')) {
    return GROUP_ENTERTAINMENT;
  }
  if (
    g === 'cooking' ||
    g === 'outdoor' ||
    g === 'documentary' ||
    g === 'movies' ||
    g === 'kids' ||
    g === 'animation' ||
    g === 'business' ||
    g === 'lifestyle'
  ) {
    return GROUP_INTERNATIONAL;
  }
  return GROUP_LOCAL;
}

function mirrorSourceLabel(sourceId: string, url: string): string {
  const u = url.toLowerCase();
  if (u.includes('vtvdigital.vn')) return 'VTV Digital';
  if (u.includes('dethich.pw')) return 'CDN VN #1';
  if (u.includes('freem3u.xyz')) return 'CDN VN #2';
  if (u.includes('vnns.net')) return 'CDN FPT';
  if (u.includes('hanoiiptv.short.gy')) return 'HaNoiIPTV';
  if (u.includes('125hvt.ddns.net')) return 'Relay VN';
  if (u.includes('vietanhtv.top')) return 'VieON';
  switch (sourceId) {
    case 'seed':
      return 'Chính thức';
    case 'iptv-org':
      return 'IPTV-Org';
    case 'adeel-vn':
      return 'VN Validated';
    case 'khanh71':
      return 'All-In-One';
    case 'bugsfree-vn':
      return 'LiveTV VN';
    case 'thung65-free':
      return 'TH Free';
    case 'fast-primary':
      return 'FAST Chính';
    case 'fast-mirror':
      return 'FAST Dự phòng';
    default:
      return sourceId || 'vmttv';
  }
}

/**
 * Single-pass M3U / M3U8 / KODIPROP / EXTVLCOPT / Kodi-pipe parser.
 * Rejects unplayable multicast (udp://, rtp://, /udp/, /rtp/) and unsafe URLs.
 */
export function parseRichM3uPlaylist(
  rawContent: string,
  sourceId = 'vmttv',
  useCuratedGroups = true
): {
  epgUrl: string | null;
  channels: AggregatedTvChannel[];
} {
  let epgUrl: string | null = null;
  const channels: AggregatedTvChannel[] = [];

  let pendingName = '';
  let pendingGroup = '';
  let pendingTvgId = '';
  let pendingLogo = '';
  let pendingUa = '';
  let pendingReferer = '';
  let pendingLicenseType = '';
  let pendingLicenseKey = '';
  let pendingManifestType = '';
  let hasExtInf = false;

  const seenIdCounts = new Map<string, number>();

  const resetPending = () => {
    pendingName = '';
    pendingGroup = '';
    pendingTvgId = '';
    pendingLogo = '';
    pendingUa = '';
    pendingReferer = '';
    pendingLicenseType = '';
    pendingLicenseKey = '';
    pendingManifestType = '';
    hasExtInf = false;
  };

  const lines = rawContent.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (/^#EXTM3U/i.test(line)) {
      const attrs = parseAttributes(line);
      const candidate = attrs['url-tvg'] || attrs['x-tvg-url'];
      if (candidate && isSafePublicHttpUrl(candidate)) {
        epgUrl = candidate.trim();
      }
      continue;
    }

    if (/^#EXTINF:/i.test(line)) {
      resetPending();
      const commaIdx = findTitleCommaIndex(line);
      const metaPart = commaIdx >= 0 ? line.slice(0, commaIdx) : line;
      const titlePart = commaIdx >= 0 ? line.slice(commaIdx + 1).trim() : '';
      const attrs = parseAttributes(metaPart);
      pendingTvgId = (attrs['tvg-id'] || '').trim();
      pendingLogo = (attrs['tvg-logo'] || '').trim();
      pendingGroup = (attrs['group-title'] || '').trim();
      pendingName = titlePart || (attrs['tvg-name'] || '').trim();
      hasExtInf = true;
      continue;
    }

    if (/^#EXTVLCOPT:/i.test(line)) {
      const colonIdx = line.indexOf(':');
      const opt = colonIdx >= 0 ? line.slice(colonIdx + 1).trim() : '';
      if (/^http-user-agent=/i.test(opt)) {
        pendingUa = opt.slice('http-user-agent='.length).trim();
      } else if (/^http-referrer=/i.test(opt)) {
        pendingReferer = opt.slice('http-referrer='.length).trim();
      } else if (/^http-referer=/i.test(opt)) {
        pendingReferer = opt.slice('http-referer='.length).trim();
      }
      continue;
    }

    if (/^#KODIPROP:/i.test(line)) {
      const colonIdx = line.indexOf(':');
      const prop = colonIdx >= 0 ? line.slice(colonIdx + 1).trim() : '';
      const eqIdx = prop.indexOf('=');
      if (eqIdx > 0) {
        const keyPart = prop.slice(0, eqIdx).trim().toLowerCase();
        const valPart = prop.slice(eqIdx + 1).trim();
        if (keyPart.includes('license_type')) {
          pendingLicenseType = valPart;
        } else if (keyPart.includes('license_key')) {
          pendingLicenseKey = valPart;
        } else if (keyPart.includes('manifest_type')) {
          pendingManifestType = valPart.toLowerCase();
        }
      }
      continue;
    }

    if (line.startsWith('#')) continue;

    if (/^https?:\/\//i.test(line)) {
      if (hasExtInf) {
        let streamUrl = line;
        let ua = pendingUa;
        let referer = pendingReferer;

        // Parse Kodi pipe header syntax: https://.../index.m3u8|User-Agent=...&Referer=...
        const pipeIdx = streamUrl.indexOf('|');
        if (pipeIdx > 0) {
          const headerPart = streamUrl.slice(pipeIdx + 1);
          streamUrl = streamUrl.slice(0, pipeIdx).trim();
          for (const pair of headerPart.split('&')) {
            const eq = pair.indexOf('=');
            if (eq > 0) {
              const k = pair.slice(0, eq).trim().toLowerCase();
              const rawVal = pair.slice(eq + 1).trim();
              let decodedVal = rawVal;
              try {
                decodedVal = decodeURIComponent(rawVal);
              } catch {}
              if (k === 'user-agent' && !ua) ua = decodedVal;
              if ((k === 'referer' || k === 'referrer') && !referer) referer = decodedVal;
            }
          }
        }

        streamUrl = normalizeLiveStreamUrl(streamUrl);

        // Drop ISP-only multicast proxies (/udp/, /rtp/, disguised udpxy 224.0.0.0-239.255.255.255:port),
        // known dead proxy hijackers (khaitv.giize.com, toiyeuvietnam.dpdns.org), & malformed/unsafe URLs
        const isMulticastOrMalformed =
          /\/(?:udp|rtp)\/|\/(?:22[4-9]|23\d)(?:\.\d{1,3}){3}:\d+|pkt_size=1316/i.test(streamUrl) ||
          /khaitv\.giize\.com|toiyeuvietnam\.dpdns\.org/i.test(streamUrl) ||
          /\s/.test(streamUrl) ||
          !isSafePublicHttpUrl(streamUrl);

        if (!isMulticastOrMalformed) {
          const name = pendingName || `Kênh ${channels.length + 1}`;
          const ckSpec = buildClearKeySpec(pendingLicenseType, pendingLicenseKey);
          const clearKey = serializeClearKeySpec(ckSpec);
          const isMpd =
            /\.mpd(\?|$)/i.test(streamUrl) ||
            /\/mpd\.php/i.test(streamUrl) ||
            pendingManifestType === 'mpd' ||
            pendingManifestType === 'dash' ||
            Boolean(ckSpec);
          const isDrm =
            Boolean(ckSpec) ||
            isMpd ||
            /clearkey|widevine/i.test(pendingLicenseType);
          const isDuplicate = detectDuplicateContent(pendingGroup, name, streamUrl);
          const curatedGroup = classifyCuratedGroup(pendingGroup, name, isDuplicate);
          const effectiveGroup = useCuratedGroups
            ? curatedGroup
            : pendingGroup || curatedGroup;
          const isRadio = curatedGroup === GROUP_RADIO;
          const isVod =
            pendingGroup.toLowerCase().includes('live events') ||
            /kkphimplayer|phimapi|opstream|rumble\.com\/hls-vod/i.test(streamUrl);

          const baseKey = (pendingTvgId || normalizeKey(name) || `tv_${channels.length + 1}`).toLowerCase();
          const occ = (seenIdCounts.get(baseKey) || 0) + 1;
          seenIdCounts.set(baseKey, occ);
          const stableId = occ === 1 ? baseKey : `${baseKey}_${occ}`;

          const safeRef = referer && isSafePublicHttpUrl(referer) ? referer : undefined;
          const label = mirrorSourceLabel(sourceId, streamUrl);
          const fullMirror: AggregatedStreamMirror = {
            url: streamUrl,
            label,
            ua: ua || undefined,
            referer: safeRef,
            isDrm,
            manifestType: isMpd ? 'mpd' : 'hls',
            clearKey,
            priority: computeMirrorPriority(streamUrl, isDrm, sourceId),
            _ckSpec: ckSpec,
            _sourceId: sourceId,
          };

          channels.push({
            id: stableId,
            name,
            group: effectiveGroup,
            rawGroup: pendingGroup || curatedGroup,
            logo: pendingLogo && isSafePublicHttpUrl(pendingLogo) ? pendingLogo : '',
            tvgId: pendingTvgId,
            url: streamUrl,
            ua: ua || undefined,
            referer: safeRef,
            isRadio,
            isVod,
            isDrm,
            manifestType: isMpd ? 'mpd' : 'hls',
            clearKey,
            isDuplicateContent: isDuplicate,
            mirrors: [
              {
                url: fullMirror.url,
                label: fullMirror.label,
                ua: fullMirror.ua,
                referer: fullMirror.referer,
                isDrm: fullMirror.isDrm,
                manifestType: fullMirror.manifestType,
                clearKey: fullMirror.clearKey,
              },
            ],
            _mirrorsFull: [fullMirror],
          });
        }
      }
      resetPending();
    }
  }

  return { epgUrl, channels };
}

export function buildSeedTvChannels(tvSpeed?: TvSpeedTelemetryDoc): AggregatedTvChannel[] {
  const vnSeeds: AggregatedTvChannel[] = VERIFIED_SEEDS.map((spec) => {
    const fullMirrors: AggregatedStreamMirror[] = spec.urls.map((u) => ({
      url: u,
      label: mirrorSourceLabel('seed', u),
      isDrm: false,
      manifestType: 'hls' as const,
      priority: computeDynamicMirrorPriority(u, false, 'seed', tvSpeed),
      _sourceId: 'seed',
    }));
    fullMirrors.sort((a, b) => a.priority - b.priority);
    const primary = fullMirrors[0];
    return {
      id: spec.id,
      name: spec.name,
      group: spec.group,
      rawGroup: spec.group,
      logo: '',
      tvgId: spec.tvgId,
      url: primary.url,
      isRadio: false,
      isVod: false,
      isDrm: false,
      manifestType: 'hls',
      isDuplicateContent: false,
      mirrors: fullMirrors.map((m) => ({
        url: m.url,
        label: m.label,
        isDrm: false,
        manifestType: 'hls' as const,
      })),
      _mirrorsFull: fullMirrors,
    };
  });

  const fastChannels: AggregatedTvChannel[] = buildGlobalFastTvChannels(1).map((fc) => {
    const rawMirrors =
      fc.mirrors && fc.mirrors.length > 0
        ? fc.mirrors
        : [{ url: fc.url, label: 'FAST Chính', isDrm: false, manifestType: 'hls' as const }];
    const fullMirrors: AggregatedStreamMirror[] = rawMirrors.map((m, idx) => {
      const srcId = idx === 0 ? 'fast-primary' : 'fast-mirror';
      return {
        url: m.url,
        label: m.label || (idx === 0 ? 'FAST Chính' : `FAST #${idx + 1}`),
        isDrm: false,
        manifestType: 'hls' as const,
        priority: computeDynamicMirrorPriority(m.url, false, srcId, tvSpeed),
        _sourceId: srcId,
      };
    });
    return {
      id: fc.tvgId || fc.id,
      name: fc.name,
      group: GROUP_GLOBAL_SPORTS,
      rawGroup: GROUP_GLOBAL_SPORTS,
      logo: fc.logo,
      tvgId: fc.tvgId,
      url: fullMirrors[0].url,
      isRadio: false,
      isVod: false,
      isDrm: false,
      manifestType: 'hls',
      isDuplicateContent: false,
      mirrors: fullMirrors.map((m) => ({
        url: m.url,
        label: m.label,
        isDrm: false,
        manifestType: 'hls' as const,
      })),
      _mirrorsFull: fullMirrors,
    };
  });

  return [...vnSeeds, ...fastChannels];
}

const INTERNATIONAL_FLAGSHIP_ORDER: string[] = [
  'hbo',
  'cinemax',
  'warnertv',
  'axn',
  'boxmovie1',
  'boxhits',
  'hollywoodclassics',
  'cinemaworld',
  'filmbox',
  'kix',
  'discovery',
  'discoveryasia',
  'animalplanet',
  'bbcearth',
  'history',
  'dmax',
  'outdoorchannel',
  'cgtndocumentary',
  'cartoonnetwork',
  'cartoonito',
  'dreamworks',
  'bbccbeebies',
  'davinci',
  'babytv',
  'cnn',
  'bbcworldnews',
  'bloomberg',
  'cnbc',
  'nhkworld',
  'kbsworld',
  'dw',
  'france24',
  'cna',
  'tv5monde',
  'aljazeeraenglish',
  'trtworld',
  'arirang',
  'cgtn',
  'abcaustralia',
  'asianfoodnetwork',
  'bbclifestyle',
  'hgtv',
  'tlc',
  'fashiontv',
  'musicbox',
  'woman',
];

function channelSortRank(ch: AggregatedTvChannel): number {
  const id = ch.id;
  const numMatch = id.match(/^(vtv|htv|sctv|thvl|tv360\+?|cctv)(\d+)(\+?)$/);
  if (numMatch) {
    const n = Number(numMatch[2]);
    if (Number.isFinite(n)) return numMatch[3] === '+' ? n + 0.5 : n;
  }
  if (id.startsWith('fast_')) {
    const fastIdx = FREE_GLOBAL_SPORTS_CHANNELS.findIndex((c) => c.id === id);
    if (fastIdx >= 0) return fastIdx + 1;
  }
  if (ch.group === GROUP_INTERNATIONAL) {
    const intlIdx = INTERNATIONAL_FLAGSHIP_ORDER.indexOf(id);
    if (intlIdx >= 0) return intlIdx + 1;
  }
  if (id === 'vtv5taynguyen') return 5.1;
  if (id === 'vtv5taynambo') return 5.2;
  if (id === 'htvthethao') return 10;
  if (id.startsWith('onsport')) return 1;
  if (id.startsWith('onfoot')) return 2;
  if (id.startsWith('ongolf')) return 3;
  return ch.mirrors.length > 1 ? 100 : 200;
}

interface MutableChannelBucket {
  canonicalKey: string;
  displayName: string;
  group: string;
  rawGroup: string;
  tvgId: string;
  logo: string;
  isRadio: boolean;
  isVod: boolean;
  isDuplicateContent: boolean;
  mirrorsByUrl: Map<string, AggregatedStreamMirror>;
  orderHint: number;
}

/**
 * Merges built-in verified Tier-1 seeds + primary vmttv + supplemental verified VN playlists
 * into a clean, deduplicated channel list with up to 6 prioritized mirrors per channel.
 */
export function mergeLiveTvSources(opts: {
  primaryChannels: AggregatedTvChannel[];
  supplementalLists?: AggregatedTvChannel[][];
  includeSeeds?: boolean;
  tvSpeed?: TvSpeedTelemetryDoc;
}): {
  channels: AggregatedTvChannel[];
  drmCount: number;
  totalMirrors: number;
} {
  const { primaryChannels, supplementalLists = [], includeSeeds = true, tvSpeed } = opts;
  const buckets = new Map<string, MutableChannelBucket>();
  let seq = 0;

  const absorb = (
    ch: AggregatedTvChannel,
    isSeed: boolean,
    isPrimaryVmttv: boolean
  ) => {
    const rawKey = canonicalChannelKey(ch.name);
    const defaultSrcId = isSeed ? 'seed' : 'vmttv';
    const fullMirrors: AggregatedStreamMirror[] =
      ch._mirrorsFull && ch._mirrorsFull.length > 0
        ? ch._mirrorsFull.map((m) => ({
            ...m,
            priority: computeDynamicMirrorPriority(
              m.url,
              m.isDrm,
              m._sourceId || defaultSrcId,
              tvSpeed
            ),
          }))
        : ch.mirrors.map((m) => ({
            ...m,
            priority: computeDynamicMirrorPriority(m.url, m.isDrm, defaultSrcId, tvSpeed),
            _ckSpec: m.clearKey ? buildClearKeySpec('clearkey', m.clearKey) : undefined,
            _sourceId: defaultSrcId,
          }));

    // Legacy vtvdigital.vn/manifest/vtv6 path now broadcasts VTV10 (renamed from VTV Can Tho on 30/03/2026).
    // Route it strictly to vtv10 so VTV6 HD never gets hijacked by VTV10!
    const isLegacyVtv10Url =
      !isSeed &&
      rawKey === 'vtv6' &&
      fullMirrors.length > 0 &&
      fullMirrors.every((m) => /vtvdigital\.vn\/manifest\/vtv6/i.test(m.url));

    let key: string;
    if (isSeed) {
      key = ch.id;
    } else if (ch.isDuplicateContent) {
      key = `dup_${ch.id}`;
    } else if (ch.id.startsWith('fast_')) {
      key = ch.id;
    } else if (isLegacyVtv10Url) {
      key = 'vtv10';
    } else {
      key = rawKey || ch.id;
    }

    const existing = buckets.get(key);
    if (!existing) {
      const bucket: MutableChannelBucket = {
        canonicalKey: key,
        displayName: cleanDisplayName(ch.name),
        group: ch.group,
        rawGroup: ch.rawGroup,
        tvgId: ch.tvgId,
        logo: ch.logo,
        isRadio: ch.isRadio,
        isVod: ch.isVod,
        isDuplicateContent: ch.isDuplicateContent,
        mirrorsByUrl: new Map<string, AggregatedStreamMirror>(),
        orderHint: isSeed ? seq : 1000 + seq,
      };
      seq++;
      for (const m of fullMirrors) {
        if (key === 'vtv6' && /vtvdigital\.vn\/manifest\/vtv6/i.test(m.url)) continue;
        bucket.mirrorsByUrl.set(m.url, m);
      }
      if (bucket.mirrorsByUrl.size > 0) {
        buckets.set(key, bucket);
      }
    } else {
      if (!existing.tvgId && ch.tvgId) existing.tvgId = ch.tvgId;
      if (isPrimaryVmttv && ch.tvgId && !isLegacyVtv10Url) existing.tvgId = ch.tvgId;
      if (
        isPrimaryVmttv &&
        (ch.group === GROUP_INTERNATIONAL || ch.group === GROUP_ASIAN) &&
        existing.group !== ch.group
      ) {
        existing.group = ch.group;
        existing.rawGroup = ch.rawGroup;
        existing.displayName = cleanDisplayName(ch.name);
      }
      if (!existing.logo && ch.logo) existing.logo = ch.logo;
      if (!ch.isDuplicateContent) existing.isDuplicateContent = false;
      if (!ch.isVod) existing.isVod = false;

      for (const m of fullMirrors) {
        if (key === 'vtv6' && /vtvdigital\.vn\/manifest\/vtv6/i.test(m.url)) continue;
        const prev = existing.mirrorsByUrl.get(m.url);
        if (!prev) {
          existing.mirrorsByUrl.set(m.url, m);
        } else {
          const combinedCk = mergeClearKeySpecs(prev._ckSpec, m._ckSpec);
          const chosen = m.priority < prev.priority ? m : prev;
          existing.mirrorsByUrl.set(m.url, {
            ...chosen,
            ua: chosen.ua || prev.ua || m.ua,
            referer: chosen.referer || prev.referer || m.referer,
            _ckSpec: combinedCk,
            clearKey: serializeClearKeySpec(combinedCk) || chosen.clearKey || prev.clearKey,
          });
        }
      }
    }
  };

  if (includeSeeds) {
    for (const seedCh of buildSeedTvChannels(tvSpeed)) {
      absorb(seedCh, true, false);
    }
  }
  for (const ch of primaryChannels) {
    absorb(ch, false, true);
  }
  for (const suppList of supplementalLists) {
    for (const ch of suppList) {
      if (!ch.isDuplicateContent) {
        absorb(ch, false, false);
      }
    }
  }

  const finalized: AggregatedTvChannel[] = [];
  let drmCount = 0;
  let totalMirrors = 0;

  for (const b of buckets.values()) {
    // Pool ClearKey pairs across all DASH mirrors of the same channel
    let pooledCk: ClearKeySpec | undefined;
    for (const m of b.mirrorsByUrl.values()) {
      if (m._ckSpec) {
        pooledCk = mergeClearKeySpecs(pooledCk, m._ckSpec);
      }
    }

    const sortedFull = Array.from(b.mirrorsByUrl.values())
      .map((m) => {
        if (m._ckSpec && pooledCk) {
          const mergedSpec = mergeClearKeySpecs(m._ckSpec, pooledCk);
          return {
            ...m,
            _ckSpec: mergedSpec,
            clearKey: serializeClearKeySpec(mergedSpec) || m.clearKey,
          };
        }
        return m;
      })
      .sort((a, bMirror) => a.priority - bMirror.priority)
      .slice(0, MAX_MIRRORS_PER_CHANNEL);

    if (sortedFull.length === 0) continue;

    const primary = sortedFull[0];
    const isTv360Plus = b.canonicalKey.startsWith('tv360+');
    const isPreservedIntlGroup =
      b.group === GROUP_INTERNATIONAL || b.group === GROUP_ASIAN;
    const onlyFlakyDeadProxy =
      sortedFull.length === 1 &&
      /vmttv\.dpdns\.org/i.test(primary.url) &&
      !primary.clearKey &&
      !isTv360Plus &&
      !isPreservedIntlGroup;

    if (onlyFlakyDeadProxy && includeSeeds) {
      continue;
    }

    if (primary.isDrm) drmCount++;
    totalMirrors += sortedFull.length;

    const cleanMirrors = sortedFull.map((m) => ({
      url: m.url,
      label: m.label,
      ...(m.ua ? { ua: m.ua } : {}),
      ...(m.referer ? { referer: m.referer } : {}),
      isDrm: m.isDrm,
      manifestType: m.manifestType,
      ...(m.clearKey ? { clearKey: m.clearKey } : {}),
    }));

    finalized.push({
      id: b.canonicalKey,
      name: b.displayName,
      group: b.group,
      rawGroup: b.rawGroup,
      logo: b.logo,
      tvgId: b.tvgId,
      url: primary.url,
      ...(primary.ua ? { ua: primary.ua } : {}),
      ...(primary.referer ? { referer: primary.referer } : {}),
      isRadio: b.isRadio,
      isVod: b.isVod,
      isDrm: primary.isDrm,
      manifestType: primary.manifestType,
      ...(primary.clearKey ? { clearKey: primary.clearKey } : {}),
      isDuplicateContent: b.isDuplicateContent,
      mirrors: cleanMirrors,
    });
  }

  finalized.sort((a, b) => {
    const ga = CURATED_GROUP_ORDER.indexOf(a.group);
    const gb = CURATED_GROUP_ORDER.indexOf(b.group);
    const idxA = ga >= 0 ? ga : 99;
    const idxB = gb >= 0 ? gb : 99;
    if (idxA !== idxB) return idxA - idxB;
    const ra = channelSortRank(a);
    const rb = channelSortRank(b);
    if (ra !== rb) return ra - rb;
    return a.name.localeCompare(b.name, 'vi');
  });

  return { channels: finalized, drmCount, totalMirrors };
}
