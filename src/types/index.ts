export type MusicSource = 'youtube';

export interface VideoItem {
  id: string;
  source?: MusicSource;
  title: string;
  uploaderName: string;
  thumbnail: string;
  duration?: number;
  durationText?: string;
  viewsText?: string;
  uploadedDate?: string;
}

export type PlaybackType = 'embed' | 'direct' | 'hls' | 'unplayable';

export interface SponsorSegment {
  category: string;
  start: number;
  end: number;
}

export interface StreamData {
  id: string;
  title: string;
  uploader: string;
  uploaderAvatar?: string | null;
  thumbnailUrl: string;
  duration: number;
  views?: number;
  playbackType: PlaybackType;
  source: string;
  error?: string;
  embedUrl?: string | null;
  relatedStreams?: VideoItem[];
}

export interface UserPlaylist {
  id: string;
  name: string;
  icon: string;
  items: VideoItem[];
}

export interface SavedPlace {
  id: string;
  slot?: 'home' | 'work' | 'custom';
  icon: string;
  name: string;
  subtitle: string;
  lat: number;
  lon: number;
}

export interface PendingNavTarget {
  id: string;
  name: string;
  subtitle: string;
  lat: number;
  lon: number;
  sentAt: string;
}

export interface ActiveNavSummary {
  destinationName: string;
  remainingKm: number;
  remainingMin: number;
  nextInstruction: string;
  nextArrow: string;
  nextDistM: number;
  isRerouting?: boolean;
  isRouteOverview?: boolean;
  voiceNavEnabled?: boolean;
}

export interface CockpitNavControls {
  cancelRoute: () => void;
  startGuidanceFollow: () => void;
  toggleVoiceNav: () => void;
  zoomIn?: () => void;
  zoomOut?: () => void;
  recenter?: () => void;
  toggleFollow?: () => void;
  toggleExpand?: () => void;
  toggleCameras?: () => void;
  toggleTraffic?: () => void;
}

export type UiScale = 'compact' | 'normal' | 'large' | 'xlarge' | 'carplay';
export type ViewMode = 'classic' | 'ytmusic';
export type RepeatMode = 'off' | 'all' | 'one';
export type NightMode = 'auto' | 'on' | 'off';
export type MapTheme = 'vector3d' | 'dark3d' | 'osm' | 'satellite';
export type CarPlayLeftBarMode = 'auto' | '0' | '56' | '72' | '88' | '104';
export type RailSection =
  | 'nowPlaying'
  | 'cockpit'
  | 'tv'
  | 'football'
  | 'news'
  | 'movies'
  | 'browse'
  | 'favorites'
  | 'history';
export type QueueSource = 'explore' | 'mix' | 'favorites' | 'playlist' | 'history';
export type CockpitMediaTab = 'music' | 'video' | 'tv' | 'news';

export interface TvStreamMirror {
  url: string;
  label: string;
  ua?: string;
  referer?: string;
  isDrm?: boolean;
  manifestType?: 'hls' | 'mpd';
  clearKey?: string;
}

export interface TvChannel {
  id: string;
  name: string;
  group: string;
  logo: string;
  tvgId: string;
  url: string;
  ua?: string;
  referer?: string;
  isRadio: boolean;
  isVod: boolean;
  isDrm?: boolean;
  manifestType?: 'hls' | 'mpd';
  clearKey?: string;
  mirrors?: TvStreamMirror[];
}

export interface TvGroupInfo {
  name: string;
  count: number;
}

export interface TvPlaylistData {
  sourceUrl: string;
  resolvedSourceUrl?: string;
  epgUrl: string | null;
  totalRaw: number;
  totalPlayable: number;
  totalDrmCount: number;
  totalMirrors?: number;
  activeSources?: string[];
  groups: TvGroupInfo[];
  channels: TvChannel[];
}

export interface TvResolvedStream {
  mode: 'direct' | 'proxy';
  streamType: 'hls' | 'mpd' | 'audio';
  playUrl: string;
  directUrl: string | null;
  proxyUrl: string;
}

export interface TvPingResult {
  status: 'checking' | 'live' | 'dead';
  latencyMs?: number;
  checkedAt?: number;
  reason?: string;
}

export type FootballSourceId =
  | 'cola'
  | 'xoiche'
  | 'gavang'
  | 'xoilac'
  | 'sutbong'
  | 'sportxz'
  | 'fast';

export interface FootballStreamOption {
  id: string;
  label: string;
  url: string;
  proxyUrl: string;
  referer?: string;
  needsProxy: boolean;
  isHls: boolean;
  isDash?: boolean;
  clearKey?: string;
  cdn?: string;
}

export interface FootballMatch {
  id: string;
  source: FootballSourceId;
  sourceLabel: string;
  watchId: string;
  homeTeam: string;
  awayTeam: string;
  homeLogo: string;
  awayLogo: string;
  homeScore: number | null;
  awayScore: number | null;
  league: string;
  kickoffTime: string;
  kickoffTs: number;
  matchMinute: string;
  isLive: boolean;
  isHot: boolean;
  blvNames: string[];
  streamCount: number;
  streams?: FootballStreamOption[];
}

export interface FootballSportSpeedMetric {
  id: FootballSourceId;
  label: string;
  ok: boolean;
  apiLatencyMs: number;
  streamTtfbMs: number;
  throughputMbps: number;
  speedScore: number;
  tier: 'fast' | 'good' | 'slow' | 'down';
  checkedAt?: number;
}

export interface FootballSportSpeedDoc {
  version: number;
  measuredBy: 'note8-vn' | 'default';
  wanMode?: string;
  updatedAt: number;
  ranking: FootballSourceId[];
  metrics: Record<string, FootballSportSpeedMetric>;
}

export interface FootballMatchesResponse {
  success: boolean;
  source: 'all' | FootballSourceId;
  updatedAt: number;
  total: number;
  liveCount: number;
  sourceStats: Record<string, { ok: boolean; count: number; live: number; error?: string }>;
  sportSpeed?: FootballSportSpeedDoc;
  matches: FootballMatch[];
  error?: string;
}

export interface FootballExternalCommand {
  nonce: number;
  query?: string;
  source?: 'all' | FootballSourceId;
  match?: FootballMatch;
}

export type NewsCategoryId =
  | 'hot'
  | 'audio'
  | 'tin-moi'
  | 'xa-hoi'
  | 'kinh-te'
  | 'xe-co'
  | 'the-gioi'
  | 'cong-nghe'
  | 'the-thao'
  | 'phap-luat'
  | 'giai-tri'
  | 'doi-song';

export interface NewsCategory {
  id: NewsCategoryId;
  label: string;
  icon: string;
}

export interface NewsItem {
  id: string;
  title: string;
  description: string;
  url: string;
  thumb: string;
  date: number;
  publisherName: string;
  publisherIcon: string;
  isAudioPost: boolean;
  durationText?: string;
  sectionTitle?: string;
}

export interface NewsVoice {
  id: number;
  name: string;
  streamingUrl: string;
}

export interface NewsBodyBlock {
  type: 'text' | 'image';
  text?: string;
  url?: string;
  isCaption?: boolean;
  isAuthor?: boolean;
}

export interface NewsArticleDetail {
  id: string;
  title: string;
  description: string;
  url: string;
  originalUrl?: string;
  thumb: string;
  date: number;
  categoryName?: string;
  publisherName: string;
  publisherIcon: string;
  durationText?: string;
  voices: NewsVoice[];
  blocks: NewsBodyBlock[];
  plainText: string;
}

export interface NewsFeedResponse {
  cat: string;
  query?: string;
  page: number;
  hasMore: boolean;
  total: number;
  items: NewsItem[];
  error?: string;
}

export interface NewsTtsVoiceOption {
  id: string;
  label: string;
  provider: 'azure' | 'fpt' | 'vieneu' | 'google';
}

export interface NewsTtsProviderInfo {
  provider: 'azure' | 'fpt' | 'vieneu' | 'google';
  providerLabel: string;
  isNeural: boolean;
  maxChunkLen: number;
  defaultVoice: string;
  voices: NewsTtsVoiceOption[];
}

export type MovieSource = 'kkphim' | 'vsmov' | 'cobephim' | 'nguonc' | 'k20' | 'showbox';

export type MovieListType =
  | 'moi-cap-nhat'
  | 'phim-thuyet-minh'
  | 'phim-long-tieng'
  | 'phim-le'
  | 'phim-bo'
  | 'phim-chieu-rap'
  | 'subteam'
  | 'song-ngu'
  | 'trung-quoc'
  | 'au-my'
  | 'dien-anh'
  | 'phim-xua'
  | 'hoat-hinh'
  | 'tv-shows'
  | 'phim-vietsub';

export interface MovieTaxon {
  name: string;
  slug: string;
}

export interface MovieItem {
  id: string;
  source?: MovieSource;
  name: string;
  originName: string;
  slug: string;
  type: string;
  posterUrl: string;
  thumbUrl: string;
  year: number;
  quality: string;
  lang: string;
  time: string;
  episodeCurrent: string;
  episodeTotal: string;
  chieurap: boolean;
  subDocQuyen: boolean;
  rating: number;
  categories: MovieTaxon[];
  countries: MovieTaxon[];
  isAdult?: boolean;
}

export interface MovieSubtitleTrack {
  label: string;
  lang: string;
  url: string;
}

export interface MovieEpisode {
  name: string;
  slug: string;
  filename: string;
  linkEmbed: string;
  linkM3u8: string;
}

export interface MovieServer {
  serverName: string;
  episodes: MovieEpisode[];
}

export interface MovieDetail extends MovieItem {
  content: string;
  status: string;
  trailerUrl: string;
  notify: string;
  showtimes: string;
  view: number;
  actors: string[];
  directors: string[];
  servers: MovieServer[];
}

export interface MovieListResponse {
  source?: MovieSource;
  title: string;
  keyword?: string;
  page: number;
  totalPages: number;
  totalItems: number;
  updateToday?: number;
  items: MovieItem[];
  error?: string;
}

export interface MovieMetaResponse {
  source?: MovieSource;
  genres: MovieTaxon[];
  countries: MovieTaxon[];
}

export interface MovieWatchHistoryItem {
  source?: MovieSource;
  slug: string;
  name: string;
  originName: string;
  posterUrl: string;
  thumbUrl: string;
  quality: string;
  lang: string;
  year: number;
  serverIndex: number;
  serverName: string;
  episodeSlug: string;
  episodeName: string;
  currentTime: number;
  duration: number;
  updatedAt: number;
}

export type CustomHazardKind =
  | 'camera'
  | 'no_stopping'
  | 'no_parking'
  | 'police'
  | 'pothole'
  | 'speedbump'
  | 'custom';

export interface CustomHazardPin {
  id: string;
  kind: CustomHazardKind;
  label: string;
  lat: number;
  lon: number;
  createdAt: number;
}

export type RemoteMapAction =
  | 'zoomIn'
  | 'zoomOut'
  | 'recenter'
  | 'toggleFollow'
  | 'toggleExpand'
  | 'toggleCameras'
  | 'toggleTraffic'
  | 'cancelRoute';

export type RemoteCommandAction =
  | 'playTrack'
  | 'queueTrack'
  | 'openMovie'
  | 'openTv'
  | 'openFootball'
  | 'openNews'
  | 'playPause'
  | 'next'
  | 'prev'
  // Full Remote Control actions (dành cho Màn hình Không Cảm Ứng & Chủ xe P2P!)
  | 'switchScreen'
  | 'seekRelative'
  | 'toggleFullscreen'
  | 'toggleTheme'
  | 'toggleHud'
  | 'toggleViewMode'
  | 'toggleFavorite'
  | 'toggleShuffle'
  | 'toggleRepeat'
  | 'mapControl'
  | 'scrollPage'
  | 'tvZap'
  | 'newsNav'
  | 'toggleVoiceAlert'
  | 'cycleUiScale'
  | 'cycleDockMode';

export interface RemoteControlCommand {
  id: string;
  action: RemoteCommandAction;
  payload?: any;
  sentAt: string;
}

export interface RemoteLiveSnapshot {
  screen: RailSection;
  title: string;
  subtitle: string;
  isPlaying: boolean;
  isFavorite?: boolean;
  isLightTheme: boolean;
  viewMode: ViewMode;
  speedKmh: number | null;
  activeNavName?: string | null;
  ts: number;
}

export interface TripStats {
  distanceKm: number;
  elapsedSec: number;
  avgSpeedKmh: number;
  maxSpeedKmh: number;
  startedAt: number;
}

export type EqPresetId = 'flat' | 'vf5-bass' | 'vocal' | 'bolero' | 'edm' | 'custom';

export interface EqSettings {
  preset: EqPresetId;
  gains: [number, number, number, number, number]; // 60Hz, 230Hz, 910Hz, 3.6kHz, 14kHz (-10..+10 dB)
  speedVolumeEnabled: boolean;
}
