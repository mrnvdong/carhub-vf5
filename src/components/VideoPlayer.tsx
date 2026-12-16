import React, {
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  useMemo,
  useCallback,
  Suspense,
} from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  SkipForward,
  SkipBack,
  Maximize2,
  Minimize2,
  Headphones,
  Film,
  Tv,
  ShieldCheck,
  Loader2,
  Heart,
  Shuffle,
  Repeat,
  Repeat1,
  Music,
  ListMusic,
  Compass,
  History,
  Bookmark,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Search,
  Mic,
  Quote,
  Sparkles,
  Trash2,
  AlertTriangle,
  SlidersHorizontal,
  Gauge,
  Moon,
  Sun,
  Zap,
  FolderPlus,
  Cloud,
  Plus,
  FastForward,
  Navigation,
  Newspaper,
  Clapperboard,
  QrCode,
  LayoutGrid,
  PanelTop,
  PanelBottom,
  PanelRight,
  Smartphone,
  Trophy,
  X,
} from 'lucide-react';
import {
  StreamData,
  ViewMode,
  RepeatMode,
  VideoItem,
  UiScale,
  RailSection,
  QueueSource,
  SponsorSegment,
  UserPlaylist,
  NightMode,
  MapTheme,
  CarPlayLeftBarMode,
  SavedPlace,
  PendingNavTarget,
  ActiveNavSummary,
  CockpitNavControls,
  CustomHazardKind,
  CustomHazardPin,
  EqSettings,
  FootballExternalCommand,
} from '../types';
import { MEDIA_CATEGORIES } from '../constants/categories';
import { formatSeconds } from '../services/api';
import {
  formatVideoQualityLabel,
  getYoutubeAudioHlsUrl,
  getYoutubeAudioStreamUrl,
  getYoutubeVideoHlsUrl,
  isNativeHlsPreferredBrowser,
  prewarmYoutubeTrack,
} from '../services/homeserverRelay';
import { fetchSyncedLyrics, LyricsPreferMode, LyricsResult } from '../services/lyrics';
import { fetchSponsorSegments, getSponsorCategoryLabel } from '../services/sponsorblock';
import { registerMediaResumeHandler } from '../services/voiceAudio';
import { stripVietnameseTones } from '../services/voiceCommands';
import { useCarHardwareControls } from '../hooks/useCarHardwareControls';
import { useCockpitTelemetry } from '../hooks/useCockpitTelemetry';
import { useTvLive } from '../hooks/useTvLive';
import { useNewsAudio, NewsAudioController } from '../hooks/useNewsAudio';
import { RemoteHostController } from '../hooks/useRemoteHostSession';
import { CockpitView, VideoSlotRect } from './CockpitView';
import type { Vf5ToolsTab } from './Vf5ToolsModal';
import type { MovieExternalCommand } from './MoviesView';
import { getCarTheme } from '../utils/theme';
import { loadHideAdultContent, saveHideAdultContent } from '../utils/adultFilter';
import { clearMovieCaches } from '../services/movie';
import { clearTvPlaylistCache } from '../services/tv';
import {
  getHazardKindMeta,
  loadCustomHazards,
  loadDrivingVideoLock,
  loadMoviePreferDub,
  loadVf5BatterySoc,
  loadVf5KmPerPct,
  saveCustomHazards,
  saveDrivingVideoLock,
  saveMoviePreferDub,
  saveVf5BatterySoc,
  saveVf5KmPerPct,
} from '../services/vf5Tools';
import {
  attachAudioEq,
  isEqProcessingActive,
  loadEqSettings,
  updateGlobalEqSettings,
  updateGlobalEqSpeed,
} from '../services/audioEq';
import { pushExtrasSyncData } from '../services/sync';

// Lazy-load toàn bộ các tab & hộp thoại phụ để giảm ~50% JS nạp ban đầu khi mở Cockpit VF5 qua 4G CarPlay!
const LazyTvPlayerStage = React.lazy(() =>
  import('./TvPlayerStage').then((m) => ({ default: m.TvPlayerStage }))
);
const LazyTvLiveView = React.lazy(() => import('./TvLiveView'));
const LazyNewsAudioView = React.lazy(() =>
  import('./NewsAudioView').then((m) => ({ default: m.NewsAudioView }))
);
const LazyMoviesView = React.lazy(() =>
  import('./MoviesView').then((m) => ({ default: m.MoviesView }))
);
const LazyFootballView = React.lazy(() =>
  import('./FootballView').then((m) => ({ default: m.FootballView }))
);
const LazyVf5ToolsModal = React.lazy(() =>
  import('./Vf5ToolsModal').then((m) => ({ default: m.Vf5ToolsModal }))
);
const LazyHudOverlay = React.lazy(() =>
  import('./HudOverlay').then((m) => ({ default: m.HudOverlay }))
);
const LazyNoTouchPairingOverlay = React.lazy(() =>
  import('./NoTouchPairingOverlay').then((m) => ({ default: m.NoTouchPairingOverlay }))
);

const MIX_RESUME_STORAGE_KEY = 'carhub_resume_positions_v1';

function readMixResumePosition(videoId: string): number {
  if (!videoId || videoId === 'offline_standby' || videoId === 'loading_standby') return 0;
  try {
    const raw = localStorage.getItem(MIX_RESUME_STORAGE_KEY);
    if (!raw) return 0;
    const map = JSON.parse(raw);
    const entry = map?.[videoId];
    if (entry && typeof entry.t === 'number' && entry.t >= 20) {
      return entry.t;
    }
  } catch {}
  return 0;
}

function saveMixResumePosition(videoId: string, timeSec: number, durationSec: number): void {
  if (!videoId || videoId === 'offline_standby' || videoId === 'loading_standby') return;
  if (!Number.isFinite(durationSec) || durationSec < 480) return; // Chỉ nhớ cho mix dài / podcast >= 8 phút
  try {
    const raw = localStorage.getItem(MIX_RESUME_STORAGE_KEY);
    const map: Record<string, { t: number; u: number }> = raw ? JSON.parse(raw) : {};
    if (durationSec - timeSec <= 18) {
      if (map[videoId]) {
        delete map[videoId];
        localStorage.setItem(MIX_RESUME_STORAGE_KEY, JSON.stringify(map));
      }
      return;
    }
    if (timeSec < 20) return;
    map[videoId] = { t: Math.floor(timeSec), u: Date.now() };
    const entries = Object.entries(map).sort((a, b) => (b[1]?.u || 0) - (a[1]?.u || 0)).slice(0, 30);
    localStorage.setItem(MIX_RESUME_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {}
}

function clearMixResumePosition(videoId: string): void {
  if (!videoId) return;
  try {
    const raw = localStorage.getItem(MIX_RESUME_STORAGE_KEY);
    if (!raw) return;
    const map = JSON.parse(raw);
    if (map && map[videoId]) {
      delete map[videoId];
      localStorage.setItem(MIX_RESUME_STORAGE_KEY, JSON.stringify(map));
    }
  } catch {}
}

interface VideoPlayerProps {
  streamData: StreamData;
  isLoading: boolean;
  isMusicOffline?: boolean;
  onRetryInitialMusic?: () => void;
  railSection: RailSection;
  onChangeRailSection: (section: RailSection) => void;
  onNext: () => void;
  onPrev: () => void;
  hasNext: boolean;
  hasPrev: boolean;
  isFavorite: boolean;
  onToggleFavorite: () => void;
  viewMode: ViewMode;
  onViewModeChange: (view: ViewMode) => void;
  isShuffle: boolean;
  onToggleShuffle: () => void;
  repeatMode: RepeatMode;
  onToggleRepeat: () => void;
  playbackQueue: VideoItem[];
  browseVideos: VideoItem[];
  queueSource: QueueSource;
  currentVideoId: string;
  onSelectQueueVideo: (video: VideoItem) => void;
  onSelectBrowseVideo: (video: VideoItem, source: QueueSource, playlistId?: string) => void;
  isLoadingBrowse: boolean;
  hasMoreExplore: boolean;
  isLoadingMoreExplore: boolean;
  onLoadMoreExplore: () => void;
  selectedCategory: string;
  onSelectCategory: (catId: string, query: string) => void;
  searchQuery: string;
  favoritesCount: number;
  favoritesOnlyCount: number;
  historyCount: number;
  onClearHistory: () => void;
  onOpenSearchModal: (startVoice?: boolean) => void;
  uiScale: UiScale;
  onChangeUiScale: (scale: UiScale) => void;
  carplayLeftBarMode?: CarPlayLeftBarMode;
  carplayLeftBarPx?: number;
  onChangeCarplayLeftBarMode?: (mode: CarPlayLeftBarMode) => void;
  // Upgrade #1: SponsorBlock Auto-Skip
  autoSkipEnabled: boolean;
  onToggleAutoSkip: () => void;
  // Upgrade #2: Multi-Playlists & Cloud Sync
  playlists: UserPlaylist[];
  selectedPlaylistId: string;
  onSelectPlaylistId: (id: string) => void;
  syncCode: string;
  onSaveSyncCode?: (code: string) => void;
  onOpenSyncModal: (mode: 'sync' | 'addTrack') => void;
  onBoostRemotePolling?: () => void;
  // Upgrade #4: Unified Day/Night Theme synced with Map Theme
  nightMode: NightMode;
  isNightDimmed: boolean;
  onCycleNightMode: () => void;
  mapTheme: MapTheme;
  onChangeMapTheme: (theme: MapTheme) => void;
  isLightTheme: boolean;
  // Upgrade #5: Auto-Mix Radio
  isMixActive: boolean;
  isLoadingMix: boolean;
  onStartAutoMix: () => void;
  // Upgrade #6: Saved Map Places & Send-to-Car Navigation
  savedPlaces: SavedPlace[];
  onSavePlace: (place: SavedPlace) => void;
  onRemoveSavedPlace: (id: string) => void;
  incomingNavTarget: PendingNavTarget | null;
  onConsumeIncomingNav: () => void;
  // Upgrade #7: CarPlay Turbo Mode (Zero-Blur GPU + WebGL DPR optimization)
  turboMode?: boolean;
  onToggleTurboMode?: () => void;
  // Upgrade #8: VF5 Tools, Voice Assistant, Co-Pilot Remote & Sync Extras
  syncPullNonce?: number;
  movieCommand?: MovieExternalCommand | null;
  footballCommand?: FootballExternalCommand | null;
  tvChannelCommand?: { nonce: number; query: string } | null;
  newsAutoPlayNonce?: number;
  hudOpenNonce?: number;
  remoteTogglePlayNonce?: number;
  forceMusicFocusNonce?: number;
  remoteUiCommand?: { id: string; action: string; payload?: any } | null;
  noTouchMode?: boolean;
  onToggleNoTouchMode?: () => void;
  externalNotice?: { id: number; text: string } | null;
  onStartRouteToTarget?: (target: PendingNavTarget) => void;
  remoteHost?: RemoteHostController;
}

export const VideoPlayer: React.FC<VideoPlayerProps> = ({
  streamData,
  isLoading,
  isMusicOffline = false,
  onRetryInitialMusic,
  railSection,
  onChangeRailSection,
  onNext,
  onPrev,
  hasNext,
  hasPrev,
  isFavorite,
  onToggleFavorite,
  viewMode,
  onViewModeChange,
  isShuffle,
  onToggleShuffle,
  repeatMode,
  onToggleRepeat,
  playbackQueue,
  browseVideos,
  queueSource,
  currentVideoId,
  onSelectQueueVideo,
  onSelectBrowseVideo,
  isLoadingBrowse,
  hasMoreExplore,
  isLoadingMoreExplore,
  onLoadMoreExplore,
  selectedCategory,
  onSelectCategory,
  searchQuery,
  favoritesCount,
  favoritesOnlyCount,
  historyCount,
  onClearHistory,
  onOpenSearchModal,
  uiScale,
  onChangeUiScale,
  carplayLeftBarMode = 'auto',
  carplayLeftBarPx = 0,
  onChangeCarplayLeftBarMode,
  autoSkipEnabled,
  onToggleAutoSkip,
  playlists,
  selectedPlaylistId,
  onSelectPlaylistId,
  syncCode,
  onSaveSyncCode,
  onOpenSyncModal,
  onBoostRemotePolling,
  nightMode: _nightMode,
  isNightDimmed: _isNightDimmed,
  onCycleNightMode,
  mapTheme,
  onChangeMapTheme,
  isLightTheme,
  isMixActive,
  isLoadingMix,
  onStartAutoMix,
  savedPlaces,
  onSavePlace,
  onRemoveSavedPlace,
  incomingNavTarget,
  onConsumeIncomingNav,
  turboMode = false,
  onToggleTurboMode,
  syncPullNonce = 0,
  movieCommand = null,
  footballCommand = null,
  tvChannelCommand = null,
  newsAutoPlayNonce = 0,
  hudOpenNonce = 0,
  remoteTogglePlayNonce = 0,
  forceMusicFocusNonce = 0,
  remoteUiCommand = null,
  noTouchMode = false,
  onToggleNoTouchMode,
  externalNotice = null,
  onStartRouteToTarget,
  remoteHost,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const cockpitNavControlsRef = useRef<CockpitNavControls | null>(null);
  const videoStageWrapperRef = useRef<HTMLDivElement>(null);
  const ytVideoRef = useRef<HTMLVideoElement>(null);
  const ytVideoHlsRef = useRef<any>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const audioHlsRef = useRef<any>(null);
  const activeLyricRef = useRef<HTMLButtonElement | null>(null);
  const lyricsContainerRef = useRef<HTMLDivElement | null>(null);
  const cockpitVideoRectRef = useRef<VideoSlotRect | null>(null);
  const tvStageWrapperRef = useRef<HTMLDivElement>(null);
  const tvPageRectRef = useRef<VideoSlotRect | null>(null);
  const cockpitTvRectRef = useRef<VideoSlotRect | null>(null);

  const isOfflineStandby =
    streamData.id === 'offline_standby' || streamData.id === 'loading_standby';

  const activeAudioSourceRef = useRef<'youtube' | 'none'>('none');
  const ytVideoActiveRef = useRef<boolean>(false);
  const ytAudioHlsFallbackTriedRef = useRef<string>('');
  const audioAttemptSeqRef = useRef<number>(0);
  const lastTrackIdRef = useRef<string>('');
  const modeHandoffRef = useRef<{ videoId: string; time: number; shouldPlay: boolean } | null>(null);
  const consecutiveErrorsRef = useRef<number>(0);
  const errorSkipTimerRef = useRef<number | null>(null);
  const lastManualSeekAtRef = useRef<number>(0);
  const lastTimeUiSyncRef = useRef<number>(0);
  const lastResumeSaveAtRef = useRef<number>(0);
  const isSyncedLyricsVisibleRef = useRef<boolean>(false);
  const failActiveTrackRef = useRef<((msg: string) => void) | null>(null);
  const triggerYtAudioHlsFallbackRef = useRef<
    ((reason?: string, isNotSupported?: boolean, failedSrc?: string) => void) | null
  >(null);

  // SponsorBlock state & anti-loop tracking
  const [sponsorSegments, setSponsorSegments] = useState<SponsorSegment[]>([]);
  const skippedKeysRef = useRef<Set<string>>(new Set());

  // Blind Touch Gesture refs
  const touchStartRef = useRef<{ x: number; y: number; time: number; interactive: boolean } | null>(
    null
  );
  const singleTapTimerRef = useRef<number | null>(null);
  const lastArtTapTimeRef = useRef<number>(0);
  const [heartBurst, setHeartBurst] = useState<boolean>(false);

  const onNextRef = useRef(onNext);
  const repeatModeRef = useRef(repeatMode);
  const hasNextRef = useRef(hasNext);
  useEffect(() => {
    onNextRef.current = onNext;
    repeatModeRef.current = repeatMode;
    hasNextRef.current = hasNext;
  });

  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const isPlayingRef = useRef<boolean>(isPlaying);
  isPlayingRef.current = isPlaying;
  const lastManualPauseAtRef = useRef<number>(0);
  const [isBuffering, setIsBuffering] = useState<boolean>(() => !isOfflineStandby);
  const isBufferingRef = useRef<boolean>(isBuffering);
  isBufferingRef.current = isBuffering;
  const lastMediaProgressTimeRef = useRef<number>(-1);
  const [hasUnlockedAudio, setHasUnlockedAudio] = useState<boolean>(false);
  const hasUnlockedAudioRef = useRef<boolean>(false);
  hasUnlockedAudioRef.current = hasUnlockedAudio;
  const isMainScrubbingRef = useRef<boolean>(false);
  const lastTouchEndAtRef = useRef<number>(0);

  const [embedError, setEmbedError] = useState<string | null>(null);
  const [hasMountedCockpit, setHasMountedCockpit] = useState<boolean>(
    () => railSection === 'cockpit'
  );
  const [activeNavSummary, setActiveNavSummary] = useState<ActiveNavSummary | null>(null);
  const [hasCockpitVideoSlot, setHasCockpitVideoSlot] = useState<boolean>(false);
  const [isDraggingCockpitSplit, setIsDraggingCockpitSplit] = useState<boolean>(false);
  const [isTvSessionActive, setIsTvSessionActive] = useState<boolean>(() => railSection === 'tv');
  const [cockpitTvMode, setCockpitTvMode] = useState<boolean>(() => railSection === 'tv');
  const [cockpitNewsMode, setCockpitNewsMode] = useState<boolean>(() => railSection === 'news');
  const [hasTvPageSlot, setHasTvPageSlot] = useState<boolean>(false);
  const [hasCockpitTvSlot, setHasCockpitTvSlot] = useState<boolean>(false);
  const newsControllerRef = useRef<NewsAudioController | null>(null);

  const [currentTime, setCurrentTime] = useState<number>(0);
  const currentTimeRef = useRef<number>(0);
  currentTimeRef.current = currentTime;
  const [dragTime, setDragTime] = useState<number | null>(null);
  const [duration, setDuration] = useState<number>(streamData.duration || 0);

  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [isTvPageFullscreen, setIsTvPageFullscreen] = useState<boolean>(false);
  const [showCinemaBar, setShowCinemaBar] = useState<boolean>(false);
  const [fsCornerExpanded, setFsCornerExpanded] = useState<boolean>(false);
  const fullscreenReturnSectionRef = useRef<RailSection | null>(null);
  const fsCornerTimerRef = useRef<number | null>(null);
  const fsCinemaTimerRef = useRef<number | null>(null);
  const [hardwareNotice, setHardwareNotice] = useState<string | null>(null);
  const [confirmClearHistory, setConfirmClearHistory] = useState<boolean>(false);
  const [showScalePopover, setShowScalePopover] = useState<boolean>(false);
  const [showQualityMenu, setShowQualityMenu] = useState<boolean>(false);
  const [videoQualityLevels, setVideoQualityLevels] = useState<
    Array<{ index: number; height: number; label: string; bitrateKbps: number }>
  >([]);
  const [activeVideoHeight, setActiveVideoHeight] = useState<number>(0);
  const [preferredVideoQuality, setPreferredVideoQuality] = useState<'auto' | number>(() => {
    try {
      const saved = localStorage.getItem('carhub_yt_video_quality_v1');
      if (saved && saved !== 'auto') {
        const n = Number(saved);
        if (Number.isFinite(n) && n >= 360 && n <= 4320) return n;
      }
    } catch {}
    return 'auto';
  });
  const preferredVideoQualityRef = useRef<'auto' | number>(preferredVideoQuality);
  preferredVideoQualityRef.current = preferredVideoQuality;
  const [showAppLauncher, setShowAppLauncher] = useState<boolean>(false);
  const [isDockCollapsed, setIsDockCollapsed] = useState<boolean>(false);
  // Vị trí thanh điều hướng (KHÔNG đè nội dung & né 100% menu trái cố định của CarPlay!):
  // - 'right' (Mặc định): Thanh mini gọn bên PHẢI chỉ 3 nút lớn [Cockpit • Menu • QR] — giữ 100% chiều cao, 0% đè nội dung!
  // - 'bottom': Thanh ngang dưới đáy
  // - 'top': Thanh ngang trên đầu
  const [dockMode, setDockMode] = useState<'right' | 'bottom' | 'top'>(() => {
    try {
      const saved = localStorage.getItem('carhub_dock_mode_v3');
      if (saved === 'right' || saved === 'bottom' || saved === 'top') return saved;
    } catch {}
    return 'right';
  });

  const handleChangeDockMode = useCallback((next: 'right' | 'bottom' | 'top') => {
    setDockMode(next);
    try {
      localStorage.setItem('carhub_dock_mode_v3', next);
    } catch {}
    window.requestAnimationFrame(() => {
      window.dispatchEvent(new Event('resize'));
      window.setTimeout(() => window.dispatchEvent(new Event('resize')), 100);
    });
  }, []);

  const [musicRightTab, setMusicRightTab] = useState<'lyrics' | 'queue' | 'categories'>('lyrics');
  const [videoRightTab, setVideoRightTab] = useState<'queue' | 'categories'>('queue');
  const [lyricsData, setLyricsData] = useState<LyricsResult | null>(null);
  const [isLoadingLyrics, setIsLoadingLyrics] = useState<boolean>(false);
  const [clockTime, setClockTime] = useState<string>('');

  const isVideoMode = viewMode === 'classic';
  const effectiveVideoMode = isVideoMode;
  const effectiveVideoModeRef = useRef<boolean>(effectiveVideoMode);
  effectiveVideoModeRef.current = effectiveVideoMode;
  const isNowPlayingView = railSection === 'nowPlaying';
  const isCockpitView = railSection === 'cockpit';
  const isTvView = railSection === 'tv';
  const isFootballView = railSection === 'football';
  const isNewsView = railSection === 'news';
  const isMoviesView = railSection === 'movies';

  const isTvViewRef = useRef<boolean>(isTvView);
  isTvViewRef.current = isTvView;
  const isCockpitViewRef = useRef<boolean>(isCockpitView);
  isCockpitViewRef.current = isCockpitView;
  const cockpitTvModeRef = useRef<boolean>(cockpitTvMode);
  cockpitTvModeRef.current = cockpitTvMode;

  const showVideoInViewport = effectiveVideoMode && isNowPlayingView;
  const showVideoInCockpit =
    effectiveVideoMode &&
    isCockpitView &&
    !cockpitTvMode &&
    !cockpitNewsMode &&
    !isFullscreen &&
    hasCockpitVideoSlot;

  const showTvInPage = isTvSessionActive && isTvView && !isFullscreen && hasTvPageSlot;
  const showTvInCockpit =
    isTvSessionActive &&
    isCockpitView &&
    cockpitTvMode &&
    !cockpitNewsMode &&
    !isFullscreen &&
    hasCockpitTvSlot;
  const showTvVisible = showTvInPage || showTvInCockpit;

  // Chuyển tab TV Live <-> Cockpit: giữ nguyên 1 bộ phát duy nhất (0ms reload!)
  useEffect(() => {
    if (isTvView) {
      setIsTvSessionActive(true);
      setCockpitTvMode(true);
      setCockpitNewsMode(false);
    } else if (isNowPlayingView) {
      setIsTvSessionActive(false);
      setCockpitTvMode(false);
      setCockpitNewsMode(false);
    }
    if (!isTvView) {
      setIsTvPageFullscreen(false);
    }
  }, [isTvView, isNowPlayingView]);

  // Nếu người dùng chọn bài nhạc mới từ Tìm kiếm / Khám phá / Playlist -> tắt TV & Báo Audio để không chồng tiếng
  const prevStreamIdForTvRef = useRef<string>(streamData.id);
  useEffect(() => {
    const prevId = prevStreamIdForTvRef.current;
    if (prevId !== streamData.id) {
      prevStreamIdForTvRef.current = streamData.id;
      if (prevId === 'loading_standby') return;
      setIsTvSessionActive(false);
      setCockpitTvMode(false);
      setCockpitNewsMode(false);
      newsControllerRef.current?.pauseNews();
    }
  }, [streamData.id]);

  const handleToggleCockpitViewMode = useCallback(() => {
    if (!isOfflineStandby) {
      const activeEl = ytVideoActiveRef.current ? ytVideoRef.current : audioRef.current;
      const t = activeEl && isFinite(activeEl.currentTime) ? activeEl.currentTime : currentTimeRef.current;
      modeHandoffRef.current = {
        videoId: streamData.id,
        time: t > 0.25 ? t : 0,
        shouldPlay: isPlayingRef.current || Boolean(activeEl && !activeEl.paused),
      };
    }
    onViewModeChange(isVideoMode ? 'ytmusic' : 'classic');
  }, [isOfflineStandby, streamData.id, isVideoMode, onViewModeChange]);

  const handleOpenFullTv = useCallback(() => {
    setIsTvSessionActive(true);
    setCockpitTvMode(true);
    setCockpitNewsMode(false);
    newsControllerRef.current?.pauseNews();
    onChangeRailSection('tv');
  }, [onChangeRailSection]);

  const handleChangeCockpitTvMode = useCallback((active: boolean) => {
    setCockpitTvMode(active);
    setIsTvSessionActive(active);
    if (active) {
      setCockpitNewsMode(false);
      newsControllerRef.current?.pauseNews();
    }
  }, []);

  const handleOpenFullNews = useCallback(() => {
    setCockpitNewsMode(true);
    setCockpitTvMode(false);
    onChangeRailSection('news');
  }, [onChangeRailSection]);

  const handleOpenCockpitWithNews = useCallback(() => {
    setCockpitNewsMode(true);
    setCockpitTvMode(false);
    setIsTvSessionActive(false);
    onChangeRailSection('cockpit');
  }, [onChangeRailSection]);

  const handleChangeCockpitNewsMode = useCallback((active: boolean) => {
    setCockpitNewsMode(active);
    if (active) {
      setCockpitTvMode(false);
      setIsTvSessionActive(false);
    }
  }, []);

  const applyTvStageWrapperPosition = useCallback(
    (rect: VideoSlotRect | null) => {
      const wrapper = tvStageWrapperRef.current;
      if (!wrapper) return;
      if (isTvPageFullscreen && isTvViewRef.current) {
        wrapper.style.top = '0px';
        wrapper.style.left = '0px';
        wrapper.style.bottom = '0px';
        wrapper.style.right = '0px';
        wrapper.style.width = '100vw';
        wrapper.style.height = '100dvh';
        return;
      }
      if (rect && rect.width > 40 && rect.height > 40) {
        wrapper.style.top = `${rect.top}px`;
        wrapper.style.left = `${rect.left}px`;
        wrapper.style.bottom = 'auto';
        wrapper.style.right = 'auto';
        wrapper.style.width = `${rect.width}px`;
        wrapper.style.height = `${rect.height}px`;
      } else {
        wrapper.style.top = '';
        wrapper.style.left = '';
        wrapper.style.bottom = '';
        wrapper.style.right = '';
        wrapper.style.width = '';
        wrapper.style.height = '';
      }
    },
    [isTvPageFullscreen]
  );

  // Đồng bộ tọa độ bộ phát TV duy nhất vào khung trang TV Live (0 re-render khi resize!)
  const handleTvPageSlotRectChange = useCallback(
    (rect: VideoSlotRect | null) => {
      tvPageRectRef.current = rect;
      const valid = Boolean(rect && rect.width > 40 && rect.height > 40);
      if (isTvViewRef.current) {
        applyTvStageWrapperPosition(valid ? rect : null);
      }
      setHasTvPageSlot((prev) => (prev === valid ? prev : valid));
    },
    [applyTvStageWrapperPosition]
  );

  // Đồng bộ tọa độ bộ phát TV duy nhất vào khung Cockpit TV (60fps khi kéo chia tỉ lệ, 0ms reload!)
  const handleCockpitTvSlotRectChange = useCallback(
    (rect: VideoSlotRect | null) => {
      cockpitTvRectRef.current = rect;
      const valid = Boolean(rect && rect.width > 40 && rect.height > 40);
      if (isCockpitViewRef.current && cockpitTvModeRef.current) {
        applyTvStageWrapperPosition(valid ? rect : null);
      }
      setHasCockpitTvSlot((prev) => (prev === valid ? prev : valid));
    },
    [applyTvStageWrapperPosition]
  );

  useLayoutEffect(() => {
    const activeRect = showTvInPage
      ? tvPageRectRef.current
      : showTvInCockpit
      ? cockpitTvRectRef.current
      : null;
    applyTvStageWrapperPosition(activeRect);
  }, [
    showTvInPage,
    showTvInCockpit,
    isFullscreen,
    isTvPageFullscreen,
    isTvSessionActive,
    applyTvStageWrapperPosition,
  ]);

  const showVideoInCockpitRef = useRef<boolean>(showVideoInCockpit);
  showVideoInCockpitRef.current = showVideoInCockpit;

  // Đồng bộ trực tiếp tọa độ khung <video> YouTube duy nhất vào ô Video 16:9 trong Cockpit (0 re-render khi kéo chia tỉ lệ!)
  const handleCockpitVideoSlotRectChange = useCallback((rect: VideoSlotRect | null) => {
    cockpitVideoRectRef.current = rect;
    const wrapper = videoStageWrapperRef.current;

    if (rect && rect.width > 40 && rect.height > 40) {
      if (wrapper && showVideoInCockpitRef.current) {
        wrapper.style.top = `${rect.top}px`;
        wrapper.style.left = `${rect.left}px`;
        wrapper.style.bottom = 'auto';
        wrapper.style.right = 'auto';
        wrapper.style.width = `${rect.width}px`;
        wrapper.style.height = `${rect.height}px`;
      }
      setHasCockpitVideoSlot((prev) => (prev ? prev : true));
    } else {
      if (wrapper && showVideoInCockpitRef.current) {
        wrapper.style.top = '';
        wrapper.style.left = '';
        wrapper.style.bottom = '';
        wrapper.style.right = '';
        wrapper.style.width = '';
        wrapper.style.height = '';
      }
      setHasCockpitVideoSlot((prev) => (prev ? false : prev));
    }
  }, []);

  useLayoutEffect(() => {
    const wrapper = videoStageWrapperRef.current;
    if (!wrapper) return;

    if (showVideoInCockpit && cockpitVideoRectRef.current) {
      const r = cockpitVideoRectRef.current;
      wrapper.style.top = `${r.top}px`;
      wrapper.style.left = `${r.left}px`;
      wrapper.style.bottom = 'auto';
      wrapper.style.right = 'auto';
      wrapper.style.width = `${r.width}px`;
      wrapper.style.height = `${r.height}px`;
    } else {
      wrapper.style.top = '';
      wrapper.style.left = '';
      wrapper.style.bottom = '';
      wrapper.style.right = '';
      wrapper.style.width = '';
      wrapper.style.height = '';
    }
  }, [showVideoInCockpit, showVideoInViewport, isFullscreen]);

  // Giữ sống CockpitView ngay sau lần mở đầu tiên (hoặc khi nhận điểm đến từ điện thoại Send-to-Car!)
  useEffect(() => {
    if (isCockpitView && !hasMountedCockpit) {
      setHasMountedCockpit(true);
    }
  }, [isCockpitView, hasMountedCockpit]);

  useEffect(() => {
    if (incomingNavTarget) {
      setHasMountedCockpit(true);
      if (!isCockpitView) {
        onChangeRailSection('cockpit');
      }
    }
  }, [incomingNavTarget, isCockpitView, onChangeRailSection]);

  // VF5 Utility Hub: Pin EV, DSP Equalizer, Camera Cá Nhân, HUD Kính Lái, Khóa hình lái xe & Ưu tiên Phim Thuyết minh
  const [batterySoc, setBatterySoc] = useState<number>(() => loadVf5BatterySoc());
  const [kmPerPct, setKmPerPct] = useState<number>(() => loadVf5KmPerPct());
  const [eqSettings, setEqSettings] = useState<EqSettings>(() => loadEqSettings());
  const [customHazards, setCustomHazards] = useState<CustomHazardPin[]>(() => loadCustomHazards());
  const [drivingVideoLock, setDrivingVideoLock] = useState<boolean>(() => loadDrivingVideoLock());
  const [moviePreferDub, setMoviePreferDub] = useState<boolean>(() => loadMoviePreferDub());
  const [hideAdultContent, setHideAdultContent] = useState<boolean>(() => loadHideAdultContent());
  const [showVf5Tools, setShowVf5Tools] = useState<boolean>(false);
  const [vf5ToolsTab, setVf5ToolsTab] = useState<Vf5ToolsTab>('ev');
  const [showHud, setShowHud] = useState<boolean>(false);

  // Giữ GPS & cảnh báo tốc độ / giọng nói chỉ đường / camera cá nhân chạy nền!
  const telemetry = useCockpitTelemetry(
    isCockpitView || Boolean(activeNavSummary) || showHud || drivingVideoLock,
    customHazards
  );

  // Đồng bộ tốc độ xe vào DSP Speed-Sensitive Volume (áp dụng trực tiếp cho YouTube Note 8 HomeServer!)
  useEffect(() => {
    updateGlobalEqSpeed(telemetry.speedKmh, [audioRef.current, ytVideoRef.current]);
  }, [telemetry.speedKmh]);

  // Nạp lại điểm Camera cá nhân khi App vừa đồng bộ từ mây về
  useEffect(() => {
    if (syncPullNonce > 0) {
      setCustomHazards(loadCustomHazards());
    }
  }, [syncPullNonce]);

  // Tự đẩy điểm Camera cá nhân lên CARHUB_KV khi chỉnh sửa
  const hazardsInitRef = useRef(true);
  useEffect(() => {
    if (hazardsInitRef.current) {
      hazardsInitRef.current = false;
      return;
    }
    saveCustomHazards(customHazards);
    if (syncCode.length >= 4) {
      const t = window.setTimeout(() => {
        pushExtrasSyncData(syncCode, { customHazards }).catch(() => {});
      }, 2000);
      return () => window.clearTimeout(t);
    }
  }, [customHazards, syncCode]);

  // Mở HUD kính lái khi Trợ lý giọng nói yêu cầu
  useEffect(() => {
    if (hudOpenNonce > 0) {
      setShowHud(true);
    }
  }, [hudOpenNonce]);

  const handleOpenVf5Tools = useCallback(
    (tab: Vf5ToolsTab = 'ev') => {
      setVf5ToolsTab(tab);
      setShowVf5Tools(true);
      if (tab === 'qr') {
        onBoostRemotePolling?.();
      }
    },
    [onBoostRemotePolling]
  );

  const handleChangeBatterySoc = useCallback((soc: number) => {
    setBatterySoc(saveVf5BatterySoc(soc));
  }, []);

  const handleChangeKmPerPct = useCallback((eff: number) => {
    setKmPerPct(saveVf5KmPerPct(eff));
  }, []);

  const handleChangeEqSettings = useCallback((next: EqSettings) => {
    setEqSettings(next);
    updateGlobalEqSettings(next, [audioRef.current, ytVideoRef.current]);
  }, []);

  const handleAddCustomHazard = useCallback(
    (kind: CustomHazardKind, customLabel?: string) => {
      const meta = getHazardKindMeta(kind);
      const pin: CustomHazardPin = {
        id: `hz-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        kind,
        label: customLabel || meta.defaultLabel,
        lat: telemetry.position.lat,
        lon: telemetry.position.lon,
        createdAt: Date.now(),
      };
      setCustomHazards((prev) => [pin, ...prev].slice(0, 50));
      setHardwareNotice(`📍 Đã ghim "${pin.label}" tại vị trí hiện tại!`);
      window.setTimeout(() => setHardwareNotice(null), 2400);
    },
    [telemetry.position.lat, telemetry.position.lon]
  );

  const handleRemoveCustomHazard = useCallback((id: string) => {
    setCustomHazards((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const handleFindEvChargersQuick = useCallback(async () => {
    onChangeRailSection('cockpit');
    try {
      const res = await fetch(
        `/api/places?mode=ev&lat=${telemetry.position.lat.toFixed(4)}&lon=${telemetry.position.lon.toFixed(4)}`
      );
      const data = await res.json();
      const first = Array.isArray(data?.items) ? data.items[0] : null;
      if (first && onStartRouteToTarget) {
        onStartRouteToTarget({
          id: `ev-${Date.now()}`,
          name: first.name || 'Trạm sạc VinFast gần nhất',
          subtitle: first.subtitle || `Cách ${first.distanceKm?.toFixed?.(1) || '?'} km`,
          lat: first.lat,
          lon: first.lon,
          sentAt: new Date().toISOString(),
        });
        setHardwareNotice(`⚡ Dẫn đường tới: ${first.name}`);
        window.setTimeout(() => setHardwareNotice(null), 2500);
      } else {
        setHardwareNotice('⚡ Đang mở bản đồ Cockpit — hãy chạm nút tìm Trạm sạc');
        window.setTimeout(() => setHardwareNotice(null), 2500);
      }
    } catch {
      setHardwareNotice('⚡ Không dò được trạm sạc gần nhất lúc này');
      window.setTimeout(() => setHardwareNotice(null), 2500);
    }
  }, [onChangeRailSection, onStartRouteToTarget, telemetry.position.lat, telemetry.position.lon]);

  const showToast = useCallback((label: string) => {
    setHardwareNotice(label);
    window.setTimeout(() => {
      setHardwareNotice((prev) => (prev === label ? null : prev));
    }, 2200);
  }, []);

  const clearFullscreenTimers = useCallback(() => {
    if (fsCornerTimerRef.current) {
      window.clearTimeout(fsCornerTimerRef.current);
      fsCornerTimerRef.current = null;
    }
    if (fsCinemaTimerRef.current) {
      window.clearTimeout(fsCinemaTimerRef.current);
      fsCinemaTimerRef.current = null;
    }
  }, []);

  const armFsCornerAutoDim = useCallback(() => {
    setFsCornerExpanded(true);
    if (fsCornerTimerRef.current) window.clearTimeout(fsCornerTimerRef.current);
    fsCornerTimerRef.current = window.setTimeout(() => {
      fsCornerTimerRef.current = null;
      setFsCornerExpanded(false);
    }, 3000);
  }, []);

  const armCinemaBarAutoHide = useCallback(() => {
    if (fsCinemaTimerRef.current) window.clearTimeout(fsCinemaTimerRef.current);
    fsCinemaTimerRef.current = window.setTimeout(() => {
      fsCinemaTimerRef.current = null;
      setShowCinemaBar(false);
      setFsCornerExpanded(false);
    }, 6500);
  }, []);

  const exitPureVideoFullscreen = useCallback(() => {
    clearFullscreenTimers();
    setShowCinemaBar(false);
    setFsCornerExpanded(false);
    setIsFullscreen(false);
    try {
      if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
        document.exitFullscreen().catch(() => {});
      }
    } catch {}
    const returnTo = fullscreenReturnSectionRef.current;
    fullscreenReturnSectionRef.current = null;
    if (returnTo === 'cockpit') {
      onChangeRailSection('cockpit');
    }
  }, [clearFullscreenTimers, onChangeRailSection]);

  const captureModeHandoff = useCallback(() => {
    if (isOfflineStandby) return;
    const activeEl = ytVideoActiveRef.current ? ytVideoRef.current : audioRef.current;
    const t = activeEl && isFinite(activeEl.currentTime) ? activeEl.currentTime : currentTimeRef.current;
    modeHandoffRef.current = {
      videoId: streamData.id,
      time: t > 0.25 ? t : 0,
      shouldPlay: isPlayingRef.current || Boolean(activeEl && !activeEl.paused),
    };
  }, [isOfflineStandby, streamData.id]);

  const handleSwitchToMusicMode = useCallback(() => {
    if (isFullscreen) {
      clearFullscreenTimers();
      setShowCinemaBar(false);
      setFsCornerExpanded(false);
      setIsFullscreen(false);
      fullscreenReturnSectionRef.current = null;
      try {
        if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
          document.exitFullscreen().catch(() => {});
        }
      } catch {}
    }
    setIsTvSessionActive(false);
    setCockpitTvMode(false);
    setCockpitNewsMode(false);
    newsControllerRef.current?.pauseNews();
    if (isVideoMode) {
      captureModeHandoff();
      onViewModeChange('ytmusic');
    }
  }, [isFullscreen, clearFullscreenTimers, isVideoMode, onViewModeChange, captureModeHandoff]);

  const handleSwitchToVideoMode = useCallback(() => {
    setIsTvSessionActive(false);
    setCockpitTvMode(false);
    setCockpitNewsMode(false);
    newsControllerRef.current?.pauseNews();
    if (!isVideoMode) {
      captureModeHandoff();
      onViewModeChange('classic');
    }
  }, [onViewModeChange, isVideoMode, captureModeHandoff]);

  const enterPureVideoFullscreen = useCallback(
    (returnSection?: RailSection) => {
      fullscreenReturnSectionRef.current = returnSection ?? railSection;
      setIsTvSessionActive(false);
      setCockpitTvMode(false);
      setCockpitNewsMode(false);
      newsControllerRef.current?.pauseNews();
      if (!isVideoMode) {
        captureModeHandoff();
        onViewModeChange('classic');
      }
      if (railSection !== 'nowPlaying') {
        onChangeRailSection('nowPlaying');
      }
      setShowCinemaBar(false);
      setIsFullscreen(true);
      armFsCornerAutoDim();
      try {
        if (
          containerRef.current &&
          typeof containerRef.current.requestFullscreen === 'function'
        ) {
          containerRef.current.requestFullscreen().catch(() => {});
        }
      } catch {}
    },
    [
      railSection,
      isVideoMode,
      onViewModeChange,
      onChangeRailSection,
      armFsCornerAutoDim,
      captureModeHandoff,
    ]
  );

  const toggleFullscreen = useCallback(() => {
    if (isFullscreen) {
      exitPureVideoFullscreen();
    } else {
      enterPureVideoFullscreen(railSection);
    }
  }, [isFullscreen, exitPureVideoFullscreen, enterPureVideoFullscreen, railSection]);

  const handleOpenFullVideo = useCallback(() => {
    enterPureVideoFullscreen('cockpit');
  }, [enterPureVideoFullscreen]);

  useEffect(() => clearFullscreenTimers, [clearFullscreenTimers]);

  // Kho TV Live & Ping dùng chung cho cả Cockpit TV lẫn trang TV Live đầy đủ (chỉ nạp khi bật TV!)
  const tvController = useTvLive(isTvSessionActive || isTvView, showToast);
  const handleTvZapNext = useCallback(() => {
    tvController.zapChannel(1);
  }, [tvController]);
  const handleTvZapPrev = useCallback(() => {
    tvController.zapChannel(-1);
  }, [tvController]);

  const handleToggleTvFullscreen = useCallback(() => {
    const wrapper = tvStageWrapperRef.current as any;
    const video = tvController.videoRef.current as any;
    const openingFromCockpit = !isTvViewRef.current;
    if (openingFromCockpit) {
      setIsTvSessionActive(true);
      setCockpitTvMode(true);
      setCockpitNewsMode(false);
      newsControllerRef.current?.pauseNews();
      onChangeRailSection('tv');
    }
    setIsTvPageFullscreen((prev) => {
      const next = openingFromCockpit ? true : !prev;
      if (next) {
        if (wrapper && typeof wrapper.requestFullscreen === 'function') {
          wrapper.requestFullscreen().catch(() => {
            if (!tvController.activeChannel?.isRadio && video && typeof video.webkitEnterFullscreen === 'function') {
              try {
                video.webkitEnterFullscreen();
              } catch {}
            }
          });
        } else if (!tvController.activeChannel?.isRadio && video && typeof video.webkitEnterFullscreen === 'function') {
          try {
            video.webkitEnterFullscreen();
          } catch {}
        }
      } else if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
        document.exitFullscreen().catch(() => {});
      }
      return next;
    });
  }, [onChangeRailSection, tvController.activeChannel?.isRadio, tvController.videoRef]);

  // Thoát toàn màn hình TV khi người dùng bấm Escape hoặc thoát native fullscreen
  useEffect(() => {
    if (!isTvPageFullscreen) return;
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        setIsTvPageFullscreen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsTvPageFullscreen(false);
        if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
          document.exitFullscreen().catch(() => {});
        }
      }
    };
    const onWebkitEnd = () => {
      setIsTvPageFullscreen(false);
    };
    const vid = tvController.videoRef.current;
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKey);
    vid?.addEventListener('webkitendfullscreen', onWebkitEnd);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKey);
      vid?.removeEventListener('webkitendfullscreen', onWebkitEnd);
    };
  }, [isTvPageFullscreen, tvController.videoRef]);

  // Đồng hồ xe
  useEffect(() => {
    const update = () => {
      setClockTime(
        new Date().toLocaleTimeString('vi-VN', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        })
      );
    };
    update();
    const id = window.setInterval(update, 15000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    setConfirmClearHistory(false);
  }, [railSection]);

  // Tải lời bài hát đồng bộ (ưu tiên tách CC trực tiếp từ YouTube + kết hợp LRCLIB chuẩn xác!)
  const lyricsRequestSeqRef = useRef<number>(0);

  const loadLyricsForCurrentTrack = useCallback(
    (prefer: LyricsPreferMode = 'auto', forceRefresh = false) => {
      if (!streamData.id || isOfflineStandby) {
        setLyricsData(null);
        setIsLoadingLyrics(false);
        return;
      }
      const seq = ++lyricsRequestSeqRef.current;
      setIsLoadingLyrics(true);
      if (prefer === 'auto' && !forceRefresh) {
        setLyricsData(null);
      }

      fetchSyncedLyrics(streamData.id, streamData.title, streamData.uploader, {
        durationSec: streamData.duration || 0,
        prefer,
        forceRefresh,
      })
        .then((res) => {
          if (lyricsRequestSeqRef.current !== seq) return;
          if (res && res.lines.length > 0) {
            setLyricsData(res);
          } else if (prefer === 'auto' || forceRefresh) {
            setLyricsData(res);
          } else {
            showToast(
              prefer === 'youtube'
                ? '📺 Video YouTube này chưa có phụ đề CC — bấm Video YT để xem lời trong hình'
                : '🎵 Không tìm thấy lời chuẩn trên LRCLIB'
            );
          }
          setIsLoadingLyrics(false);
        })
        .catch(() => {
          if (lyricsRequestSeqRef.current === seq) {
            setIsLoadingLyrics(false);
          }
        });
    },
    [streamData.id, streamData.title, streamData.uploader, streamData.duration, isOfflineStandby, showToast]
  );

  useEffect(() => {
    loadLyricsForCurrentTrack('auto', false);
    return () => {
      lyricsRequestSeqRef.current += 1;
    };
  }, [loadLyricsForCurrentTrack]);

  // Upgrade #1: Tải phân đoạn SponsorBlock & Non-Music Intro/Outro cho YouTube
  useEffect(() => {
    if (!streamData.id || isOfflineStandby) {
      setSponsorSegments([]);
      return;
    }
    let cancelled = false;
    skippedKeysRef.current = new Set();
    setSponsorSegments([]);

    fetchSponsorSegments(streamData.id).then((segs) => {
      if (!cancelled) {
        setSponsorSegments(segs);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [streamData.id, isOfflineStandby]);

  // Theo dõi xem Lời bài hát Karaoke có đang hiển thị trên màn hình không -> tự hạ nhịp re-render timeUpdate về 1Hz khi không hiện lời!
  isSyncedLyricsVisibleRef.current = Boolean(
    lyricsData?.isSynced &&
      !effectiveVideoMode &&
      ((isCockpitView && !cockpitTvMode && !cockpitNewsMode) ||
        (isNowPlayingView && musicRightTab === 'lyrics'))
  );

  const handleMediaTimeTick = useCallback(
    (rawTime: number, rawDuration?: number) => {
      const now = Date.now();
      if (now - lastManualSeekAtRef.current <= 650) return;
      const minIntervalMs = isSyncedLyricsVisibleRef.current ? 260 : 950;
      if (now - lastTimeUiSyncRef.current >= minIntervalMs) {
        lastTimeUiSyncRef.current = now;
        setCurrentTime(rawTime || 0);
      }
      if (now - lastResumeSaveAtRef.current >= 5000) {
        lastResumeSaveAtRef.current = now;
        const dur =
          rawDuration && Number.isFinite(rawDuration) && rawDuration > 0
            ? rawDuration
            : streamData.duration || 0;
        saveMixResumePosition(streamData.id, rawTime || 0, dur);
      }
    },
    [streamData.id, streamData.duration]
  );

  // Xác định câu hát đang phát
  const effectiveTime = dragTime !== null ? dragTime : currentTime;
  const activeLyricIndex = useMemo(() => {
    if (!lyricsData || !lyricsData.isSynced || lyricsData.lines.length === 0) return -1;
    let idx = -1;
    for (let i = 0; i < lyricsData.lines.length; i++) {
      if (effectiveTime >= lyricsData.lines[i].time - 0.25) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [lyricsData, effectiveTime]);

  // Tự cuộn lời bài hát bên trong khung riêng
  useEffect(() => {
    if (isVideoMode || musicRightTab !== 'lyrics' || !isNowPlayingView) return;
    const container = lyricsContainerRef.current;
    const el = activeLyricRef.current;
    if (!container || !el) return;

    const targetTop = el.offsetTop - container.clientHeight / 2 + el.clientHeight / 2;
    container.scrollTo({
      top: Math.max(0, targetTop),
      behavior: 'smooth',
    });
  }, [activeLyricIndex, musicRightTab, isNowPlayingView, isVideoMode]);

  // Helper dừng sạch <audio> + audio hls.js
  const teardownAudio = useCallback(() => {
    audioAttemptSeqRef.current += 1;
    activeAudioSourceRef.current = 'none';
    if (audioHlsRef.current) {
      try {
        audioHlsRef.current.destroy();
      } catch {}
      audioHlsRef.current = null;
    }
    const audio = audioRef.current;
    if (audio) {
      try {
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
      } catch {}
    }
  }, []);

  // Helper dừng sạch <video> YouTube + video hls.js
  const teardownYoutubeVideo = useCallback(() => {
    ytVideoActiveRef.current = false;
    if (ytVideoHlsRef.current) {
      try {
        ytVideoHlsRef.current.destroy();
      } catch {}
      ytVideoHlsRef.current = null;
    }
    const video = ytVideoRef.current;
    if (video) {
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {}
    }
  }, []);

  const getActiveMediaEl = useCallback((): HTMLMediaElement | null => {
    if (ytVideoActiveRef.current && ytVideoRef.current) {
      return ytVideoRef.current;
    }
    return audioRef.current;
  }, []);

  // Zero-Iframe Native Media Engine: YouTube Note 8 HomeServer (Audio AAC/HLS <-> Adaptive 4K HLS Video + Auto-Resume Mix)
  useEffect(() => {
    const isSameTrackSwitch =
      lastTrackIdRef.current === streamData.id &&
      modeHandoffRef.current?.videoId === streamData.id;
    const handoff = isSameTrackSwitch ? modeHandoffRef.current : null;
    modeHandoffRef.current = null;
    lastTrackIdRef.current = streamData.id;

    const savedMixResume =
      !handoff && (streamData.duration === 0 || streamData.duration >= 480)
        ? readMixResumePosition(streamData.id)
        : 0;
    const initialSeekTime = handoff?.time || savedMixResume || 0;

    if (!handoff) {
      setCurrentTime(savedMixResume > 0 ? savedMixResume : 0);
      setDragTime(null);
      setDuration(streamData.duration || 0);
    }
    lastMediaProgressTimeRef.current = -1;
    setEmbedError(null);
    ytAudioHlsFallbackTriedRef.current = '';

    if (errorSkipTimerRef.current) {
      window.clearTimeout(errorSkipTimerRef.current);
      errorSkipTimerRef.current = null;
    }

    if (isOfflineStandby) {
      teardownAudio();
      teardownYoutubeVideo();
      setIsPlaying(false);
      setIsBuffering(false);
      return;
    }

    const controller = new AbortController();
    const shouldSuppressAutoplay =
      !handoff?.shouldPlay &&
      (isTvViewRef.current ||
        cockpitTvModeRef.current ||
        railSection === 'news' ||
        railSection === 'movies' ||
        railSection === 'football');
    const shouldAutoPlay = handoff ? handoff.shouldPlay : !shouldSuppressAutoplay;

    const clearErrorSkipTimer = () => {
      if (errorSkipTimerRef.current) {
        window.clearTimeout(errorSkipTimerRef.current);
        errorSkipTimerRef.current = null;
      }
    };

    const failActiveTrack = (msg: string) => {
      if (controller.signal.aborted) return;
      clearErrorSkipTimer();
      consecutiveErrorsRef.current += 1;
      setIsPlaying(false);
      setIsBuffering(false);
      if (consecutiveErrorsRef.current <= 4 && hasNextRef.current) {
        setEmbedError(`${msg} — Tự chuyển bài tiếp theo...`);
        errorSkipTimerRef.current = window.setTimeout(() => {
          onNextRef.current();
        }, 1600);
      } else {
        setEmbedError(`${msg}. Hãy chọn bài khác hoặc kiểm tra kết nối.`);
      }
    };
    failActiveTrackRef.current = failActiveTrack;
    triggerYtAudioHlsFallbackRef.current = null;

    let announcedMixResume = false;
    let watchdogTimer: number | null = null;
    let retryTimer: number | null = null;
    const clearAudioTimers = () => {
      if (watchdogTimer) {
        window.clearInterval(watchdogTimer);
        watchdogTimer = null;
      }
      if (retryTimer) {
        window.clearTimeout(retryTimer);
        retryTimer = null;
      }
    };

    const applyHandoffAndPlay = (
      el: HTMLMediaElement,
      opts?: {
        seekOverride?: number;
        attemptSeq?: number;
        onPlayFailure?: (err: any) => boolean;
      }
    ) => {
      const seekTime = typeof opts?.seekOverride === 'number' ? opts.seekOverride : initialSeekTime;
      const expectedSeq = opts?.attemptSeq;
      const isStale = () =>
        controller.signal.aborted ||
        (typeof expectedSeq === 'number' && expectedSeq !== audioAttemptSeqRef.current);

      const runPlay = () => {
        if (isStale()) return;
        if (!shouldAutoPlay) {
          setIsPlaying(false);
          setIsBuffering(false);
          return;
        }
        el.play()
          .then(() => {
            if (!isStale()) {
              clearErrorSkipTimer();
              consecutiveErrorsRef.current = 0;
              setHasUnlockedAudio(true);
              setEmbedError(null);
              setIsPlaying(true);
              setIsBuffering(false);
              if (savedMixResume >= 20 && !announcedMixResume) {
                announcedMixResume = true;
                showToast(`Phát tiếp từ ${formatSeconds(savedMixResume)}`);
              }
            }
          })
          .catch((err: any) => {
            if (isStale()) return;
            if (err?.name === 'NotAllowedError' || err?.name === 'AbortError') {
              setIsPlaying(false);
              setIsBuffering(false);
              return;
            }
            if (opts?.onPlayFailure && opts.onPlayFailure(err)) {
              return;
            }
            failActiveTrack('Trình duyệt không phát được luồng media');
          });
      };

      if (seekTime > 0.25) {
        const onMeta = () => {
          if (isStale()) return;
          try {
            if (isFinite(el.duration) && el.duration > 0) {
              el.currentTime = Math.min(seekTime, Math.max(0, el.duration - 0.5));
            } else {
              el.currentTime = seekTime;
            }
          } catch {}
          runPlay();
        };
        if (el.readyState >= 1) {
          onMeta();
        } else {
          el.addEventListener('loadedmetadata', onMeta, { once: true });
        }
      } else {
        runPlay();
      }
    };

    const startYoutubeAudio = (resumeAt = 0) => {
      teardownYoutubeVideo();
      clearAudioTimers();
      clearErrorSkipTimer();
      if (audioHlsRef.current) {
        try {
          audioHlsRef.current.destroy();
        } catch {}
        audioHlsRef.current = null;
      }
      const audio = audioRef.current;
      if (!audio || controller.signal.aborted) return;

      const baseSeek = resumeAt > 0.25 && !handoff ? resumeAt : initialSeekTime;
      const attemptSeq = ++audioAttemptSeqRef.current;
      // Không gọi removeAttribute('src') + load() trước khi gán src mới để tránh sự kiện error rỗng bất đồng bộ!
      activeAudioSourceRef.current = 'youtube';
      setIsBuffering(true);
      setEmbedError(null);

      let stage: 'stream' | 'stream_retry' | 'hls' | 'failed' = 'stream';
      let stageSeq = 0;
      let stageStartedAt = Date.now();
      let lastWatchTime = -1;
      let stallTicks = 0;

      const isCurrentAttempt = () =>
        !controller.signal.aborted &&
        attemptSeq === audioAttemptSeqRef.current &&
        activeAudioSourceRef.current === 'youtube';

      const loadHlsAudioFallback = async (resumePos = 0) => {
        if (!isCurrentAttempt()) return;
        if (ytAudioHlsFallbackTriedRef.current === streamData.id && stage === 'hls') {
          stage = 'failed';
          failActiveTrack('Không phát được luồng nhạc YouTube từ HomeServer');
          return;
        }
        stage = 'hls';
        const myStageSeq = ++stageSeq;
        stageStartedAt = Date.now();
        stallTicks = 0;
        ytAudioHlsFallbackTriedRef.current = streamData.id;
        clearErrorSkipTimer();
        setEmbedError(null);
        setIsBuffering(true);

        if (audioHlsRef.current) {
          try {
            audioHlsRef.current.destroy();
          } catch {}
          audioHlsRef.current = null;
        }

        const targetSeek = resumePos > 0.25 ? resumePos : baseSeek;
        const hlsUrl = getYoutubeAudioHlsUrl(streamData.id);
        const canNativeHls =
          audio.canPlayType('application/vnd.apple.mpegurl') !== '' ||
          audio.canPlayType('application/x-mpegURL') !== '';

        // Trên Safari / iOS / CarPlay ưu tiên HLS native AVPlayer trước (0ms tải hls.js, giải mã cứng chuẩn Apple!)
        if (canNativeHls && isNativeHlsPreferredBrowser()) {
          audio.src = hlsUrl;
          audio.load();
          applyHandoffAndPlay(audio, {
            seekOverride: targetSeek,
            attemptSeq,
            onPlayFailure: () => {
              if (!isCurrentAttempt() || stageSeq !== myStageSeq) return true;
              stage = 'failed';
              failActiveTrack('Không phát được luồng nhạc YouTube từ HomeServer');
              return true;
            },
          });
          return;
        }

        try {
          const { default: Hls } = await import('hls.js');
          if (!isCurrentAttempt() || stageSeq !== myStageSeq) return;
          if (Hls.isSupported()) {
            let networkRecoveryCount = 0;
            let mediaRecoveryCount = 0;
            const hls = new Hls({
              maxBufferLength: 30,
              maxMaxBufferLength: 60,
              lowLatencyMode: false,
              fragLoadingTimeOut: 15000,
              fragLoadingMaxRetry: 4,
              manifestLoadingTimeOut: 15000,
              manifestLoadingMaxRetry: 3,
              startPosition: targetSeek > 0.25 ? targetSeek : -1,
            });
            audioHlsRef.current = hls;
            hls.loadSource(hlsUrl);
            hls.attachMedia(audio);
            hls.on(Hls.Events.MANIFEST_PARSED, () => {
              if (!isCurrentAttempt() || stageSeq !== myStageSeq) return;
              applyHandoffAndPlay(audio, {
                seekOverride: targetSeek,
                attemptSeq,
                onPlayFailure: () => {
                  if (!isCurrentAttempt() || stageSeq !== myStageSeq) return true;
                  stage = 'failed';
                  failActiveTrack('Luồng âm thanh YouTube bị gián đoạn');
                  return true;
                },
              });
            });
            hls.on(Hls.Events.ERROR, (_ev: any, data: any) => {
              if (!isCurrentAttempt() || stageSeq !== myStageSeq || !data?.fatal) return;
              if (data.type === Hls.ErrorTypes.NETWORK_ERROR && networkRecoveryCount < 2) {
                networkRecoveryCount += 1;
                try {
                  hls.startLoad();
                  return;
                } catch {}
              } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRecoveryCount < 2) {
                mediaRecoveryCount += 1;
                try {
                  hls.recoverMediaError();
                  return;
                } catch {}
              }
              stage = 'failed';
              failActiveTrack('Luồng âm thanh YouTube bị gián đoạn');
            });
            return;
          }
        } catch {}

        if (canNativeHls) {
          audio.src = hlsUrl;
          audio.load();
          applyHandoffAndPlay(audio, {
            seekOverride: targetSeek,
            attemptSeq,
            onPlayFailure: () => {
              if (!isCurrentAttempt() || stageSeq !== myStageSeq) return true;
              stage = 'failed';
              failActiveTrack('Không phát được luồng nhạc YouTube từ HomeServer');
              return true;
            },
          });
          return;
        }
        stage = 'failed';
        failActiveTrack('Trình duyệt không hỗ trợ luồng nhạc dự phòng');
      };

      const handleAudioFailure = (
        reason: string,
        isNotSupported = false,
        fromStageSeq?: number,
        failedSrc?: string
      ): boolean => {
        if (!isCurrentAttempt() || stage === 'failed') return true;
        // Bỏ qua sự kiện lỗi cũ từ stage trước (vd: <audio onError> đến sau play().catch() 1ms khi đã chuyển sang HLS!)
        if (typeof fromStageSeq === 'number' && fromStageSeq !== stageSeq) return true;
        if (stage === 'hls' && failedSrc && failedSrc.includes('/api/stream/')) return true;

        const curPos =
          isFinite(audio.currentTime) && audio.currentTime > 0.5 ? audio.currentTime : baseSeek;

        // Lỗi NotSupportedError / MEDIA_ERR_SRC_NOT_SUPPORTED (vd: Safari từ chối ftypdash hoặc 404/502) -> chuyển ngay sang HLS âm thầm!
        if (stage === 'stream' && isNotSupported) {
          void loadHlsAudioFallback(curPos);
          return true;
        }

        // Lỗi mạng thoáng qua lần đầu -> thử nối lại 1 lần nhanh sau 450ms trước khi chuyển HLS
        if (stage === 'stream') {
          stage = 'stream_retry';
          const retrySeq = ++stageSeq;
          stageStartedAt = Date.now();
          stallTicks = 0;
          clearErrorSkipTimer();
          setIsBuffering(true);
          retryTimer = window.setTimeout(() => {
            if (!isCurrentAttempt() || stage !== 'stream_retry' || stageSeq !== retrySeq) return;
            audio.src = getYoutubeAudioStreamUrl(streamData.id, 'aac', 1);
            audio.load();
            applyHandoffAndPlay(audio, {
              seekOverride: curPos,
              attemptSeq,
              onPlayFailure: (err) =>
                handleAudioFailure(
                  'Trình duyệt không phát được luồng media',
                  err?.name === 'NotSupportedError',
                  retrySeq
                ),
            });
          }, 450);
          return true;
        }

        if (stage === 'stream_retry') {
          // Chặn lỗi trễ từ lần thử đầu tiên (chưa có &_r=1) làm hủy lần retry
          if (failedSrc && !failedSrc.includes('_r=1')) return true;
          void loadHlsAudioFallback(curPos);
          return true;
        }

        stage = 'failed';
        failActiveTrack(reason);
        return true;
      };

      triggerYtAudioHlsFallbackRef.current = (
        reason = 'Luồng nhạc YouTube gặp lỗi phát',
        isNotSupported = false,
        failedSrc?: string
      ) => {
        if (!isCurrentAttempt()) return;
        handleAudioFailure(reason, isNotSupported, undefined, failedSrc);
      };

      // Bộ giám sát chống đơ/treo buffer (chỉ kích hoạt khi đang cần phát mà luồng đứng im >9s)
      watchdogTimer = window.setInterval(() => {
        if (!isCurrentAttempt() || stage === 'failed') return;
        const now = Date.now();
        if (audio.ended) return;

        // 1) Treo lúc mới mở bài (>9s mà readyState < 2 và chưa phát được giây nào) -> tự nhảy sang HLS ổn định
        if (
          shouldAutoPlay &&
          (stage === 'stream' || stage === 'stream_retry') &&
          audio.readyState < 2 &&
          audio.currentTime < 0.1 &&
          now - stageStartedAt > 9000
        ) {
          void loadHlsAudioFallback(baseSeek);
          return;
        }

        // 2) Đang phát nhưng bị đứng hình/đơ giữa bài (không tiến thêm giây nào sau 9s)
        if (!audio.paused) {
          const curT = isFinite(audio.currentTime) ? audio.currentTime : 0;
          if (lastWatchTime >= 0 && Math.abs(curT - lastWatchTime) < 0.08) {
            stallTicks += 1;
            if (stallTicks === 3) {
              // 9s đứng im -> kích hồi phục nhẹ (startLoad cho HLS hoặc nhích 0.05s cho progressive)
              if (audioHlsRef.current) {
                try {
                  audioHlsRef.current.startLoad();
                } catch {}
              } else {
                try {
                  audio.currentTime = Math.max(0, curT + 0.05);
                  audio.play().catch(() => {});
                } catch {}
              }
            } else if (stallTicks >= 6 && (stage === 'stream' || stage === 'stream_retry')) {
              // 18s vẫn đơ trên progressive -> chuyển sang HLS mượt tại đúng giây hiện tại!
              void loadHlsAudioFallback(curT);
            }
          } else {
            stallTicks = 0;
            if (isBufferingRef.current) {
              setIsBuffering(false);
            }
          }
          lastWatchTime = curT;
        } else {
          stallTicks = 0;
          lastWatchTime = -1;
        }
      }, 3000);

      const primaryStageSeq = stageSeq;
      const targetUrl = getYoutubeAudioStreamUrl(streamData.id, 'aac');
      audio.src = targetUrl;
      audio.load();
      applyHandoffAndPlay(audio, {
        seekOverride: baseSeek,
        attemptSeq,
        onPlayFailure: (err) =>
          handleAudioFailure(
            'Trình duyệt không phát được luồng media',
            err?.name === 'NotSupportedError',
            primaryStageSeq
          ),
      });
    };

    setIsBuffering(true);

    // 1. NGUỒN YOUTUBE CHẾ ĐỘ NGHE NHẠC (Note 8 HomeServer AAC 128kbps + 2GB UFS Cache + CF Edge Cache, 0% iframe)
    if (!effectiveVideoMode) {
      startYoutubeAudio();
      return () => {
        clearAudioTimers();
        controller.abort();
        failActiveTrackRef.current = null;
        triggerYtAudioHlsFallbackRef.current = null;
      };
    }

    // 2. NGUỒN YOUTUBE CHẾ ĐỘ VIDEO (Note 8 HomeServer Adaptive HLS: 240p -> 1080p -> 2K -> 4K, 0% iframe)
    teardownAudio();
    teardownYoutubeVideo();
    setVideoQualityLevels([]);
    setActiveVideoHeight(0);
    setShowQualityMenu(false);
    const video = ytVideoRef.current;
    if (!video) {
      startYoutubeAudio();
      return () => {
        controller.abort();
      };
    }
    ytVideoActiveRef.current = true;
    const nativeMax =
      preferredVideoQualityRef.current === 'auto' ? 2160 : preferredVideoQualityRef.current;
    const masterUrl = getYoutubeVideoHlsUrl(streamData.id, 2160);
    const canPlayNativeVideoHls =
      video.canPlayType('application/vnd.apple.mpegurl') !== '' ||
      video.canPlayType('application/x-mpegURL') !== '';

    const fallbackVideoToAudio = () => {
      if (controller.signal.aborted) return;
      showToast('🎧 Video này không có luồng HLS hình ảnh — chuyển sang phát nhạc trực tiếp từ Note 8');
      startYoutubeAudio(currentTimeRef.current);
    };

    if (canPlayNativeVideoHls) {
      video.src = getYoutubeVideoHlsUrl(streamData.id, nativeMax);
      video.load();
      applyHandoffAndPlay(video);
    } else {
      (async () => {
        try {
          const { default: Hls } = await import('hls.js');
          if (controller.signal.aborted) return;
          if (Hls.isSupported()) {
            const hls = new Hls({
              maxBufferLength: 25,
              maxMaxBufferLength: 60,
              capLevelToPlayerSize: false,
              abrEwmaDefaultEstimate: 8_000_000,
              abrBandWidthFactor: 0.9,
              abrBandWidthUpFactor: 0.8,
              startLevel: -1,
              startPosition: initialSeekTime > 0.25 ? initialSeekTime : -1,
            });
            ytVideoHlsRef.current = hls;
            let codecFallbackApplied = false;
            hls.loadSource(masterUrl);
            hls.attachMedia(video);
            hls.on(Hls.Events.MANIFEST_PARSED, (_ev: any, parsed: any) => {
              if (controller.signal.aborted) return;
              const rawLevels: any[] = Array.isArray(parsed?.levels) ? parsed.levels : hls.levels || [];
              // Deduplicate levels by height for clean UI menu (preferring the active codec family or highest bitrate)
              const byH = new Map<number, { index: number; height: number; label: string; bitrateKbps: number }>();
              rawLevels.forEach((lvl: any, idx: number) => {
                const h = Number(lvl?.height || 0);
                if (h < 240) return;
                const kbps = Math.round(Number(lvl?.bitrate || 0) / 1000);
                const prev = byH.get(h);
                if (!prev) {
                  byH.set(h, { index: idx, height: h, label: formatVideoQualityLabel(h), bitrateKbps: kbps });
                }
              });
              const mapped = Array.from(byH.values()).sort((a, b) => b.height - a.height);
              setVideoQualityLevels(mapped);

              const pref = preferredVideoQualityRef.current;
              if (pref !== 'auto' && mapped.length > 0) {
                const match =
                  mapped.find((l) => l.height <= pref) || mapped[mapped.length - 1];
                if (match) hls.currentLevel = match.index;
              } else {
                hls.currentLevel = -1;
              }
              applyHandoffAndPlay(video);
            });
            hls.on(Hls.Events.LEVEL_SWITCHED, (_ev: any, data: any) => {
              if (controller.signal.aborted) return;
              const lvl = hls.levels?.[data?.level];
              if (lvl?.height) setActiveVideoHeight(Number(lvl.height));
            });
            hls.on(Hls.Events.ERROR, (_ev: any, data: any) => {
              if (!data?.fatal || controller.signal.aborted) return;
              if (data.type === Hls.ErrorTypes.NETWORK_ERROR && data.response?.code === 404) {
                fallbackVideoToAudio();
              } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
                // Nếu phần cứng xe không giải mã được VP9 2K/4K -> hạ trần tự động về 1080p H.264 trước khi fallback audio!
                if (!codecFallbackApplied && Array.isArray(hls.levels) && hls.levels.length > 1) {
                  const maxH264Idx = hls.levels.reduce(
                    (best: number, lv: any, idx: number) =>
                      Number(lv?.height || 0) <= 1080 ? idx : best,
                    0
                  );
                  if (hls.currentLevel > maxH264Idx || hls.loadLevel > maxH264Idx) {
                    codecFallbackApplied = true;
                    hls.autoLevelCapping = maxH264Idx;
                    hls.currentLevel = maxH264Idx;
                    try {
                      hls.recoverMediaError();
                      return;
                    } catch {}
                  }
                }
                try {
                  hls.recoverMediaError();
                } catch {
                  fallbackVideoToAudio();
                }
              } else {
                fallbackVideoToAudio();
              }
            });
          } else {
            fallbackVideoToAudio();
          }
        } catch {
          fallbackVideoToAudio();
        }
      })();
    }

    return () => {
      clearAudioTimers();
      controller.abort();
      failActiveTrackRef.current = null;
      triggerYtAudioHlsFallbackRef.current = null;
    };
  }, [
    streamData.id,
    streamData.duration,
    isOfflineStandby,
    effectiveVideoMode,
    teardownAudio,
    teardownYoutubeVideo,
    showToast,
  ]);

  // Pre-resolve bài tiếp theo trên Note 8 sau 5s khi bài hiện tại đã phát ổn định -> bấm Next mở gần như tức thì!
  useEffect(() => {
    if (!isPlaying || isOfflineStandby || !streamData.id || playbackQueue.length < 2) return;
    const curIdx = playbackQueue.findIndex((it) => it.id === streamData.id);
    if (curIdx < 0) return;
    const nextItem = playbackQueue[(curIdx + 1) % playbackQueue.length];
    if (!nextItem?.id || nextItem.id === streamData.id) return;
    const t = window.setTimeout(() => {
      prewarmYoutubeTrack(nextItem.id);
    }, 5000);
    return () => window.clearTimeout(t);
  }, [isPlaying, isOfflineStandby, streamData.id, playbackQueue]);

  useEffect(() => {
    return () => {
      teardownAudio();
      teardownYoutubeVideo();
      if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
      if (errorSkipTimerRef.current) window.clearTimeout(errorSkipTimerRef.current);
    };
  }, [teardownAudio, teardownYoutubeVideo]);

  const handleSelectVideoQuality = useCallback(
    (choice: 'auto' | number) => {
      setPreferredVideoQuality(choice);
      preferredVideoQualityRef.current = choice;
      setShowQualityMenu(false);
      try {
        localStorage.setItem('carhub_yt_video_quality_v1', String(choice));
      } catch {}

      const hls = ytVideoHlsRef.current;
      if (hls) {
        if (choice === 'auto') {
          hls.autoLevelCapping = -1;
          hls.currentLevel = -1;
          showToast('⚡ Chất lượng Video: Tự động theo tốc độ mạng (tới 4K)');
        } else {
          const match =
            videoQualityLevels.find((l) => l.height <= choice) ||
            videoQualityLevels[videoQualityLevels.length - 1];
          if (match) {
            hls.autoLevelCapping = -1;
            hls.currentLevel = match.index;
            setActiveVideoHeight(match.height);
            showToast(`🎬 Đã chọn chất lượng ${match.label}`);
          }
        }
        return;
      }

      // iOS Safari native HLS: reload cleanly at the exact current second with new ?max= cap
      const video = ytVideoRef.current;
      if (video && ytVideoActiveRef.current) {
        const curT = isFinite(video.currentTime) ? video.currentTime : currentTimeRef.current;
        const wasPlaying = !video.paused;
        const maxH = choice === 'auto' ? 2160 : choice;
        video.src = getYoutubeVideoHlsUrl(streamData.id, maxH);
        video.load();
        const onMeta = () => {
          try {
            if (curT > 0.25) video.currentTime = curT;
          } catch {}
          if (wasPlaying) video.play().catch(() => {});
        };
        video.addEventListener('loadedmetadata', onMeta, { once: true });
        showToast(
          choice === 'auto'
            ? '⚡ Chất lượng Video: Tự động theo mạng (tới 4K)'
            : `🎬 Trần chất lượng Video: ${formatVideoQualityLabel(choice)}`
        );
      }
    },
    [videoQualityLevels, streamData.id, showToast]
  );

  const handleSeekTo = useCallback(
    (val: number) => {
      const maxDur = duration > 0 ? duration : 100;
      const clamped = Math.max(0, Math.min(val, maxDur));
      lastManualSeekAtRef.current = Date.now();
      setCurrentTime(clamped);
      const el = getActiveMediaEl();
      if (el && isFinite(clamped)) {
        try {
          el.currentTime = clamped;
        } catch {}
      }
    },
    [duration, getActiveMediaEl]
  );

  // Upgrade #1: Tự động nhảy qua đoạn dạo đầu kịch MV / quảng cáo SponsorBlock
  useEffect(() => {
    if (
      !autoSkipEnabled ||
      !isPlaying ||
      dragTime !== null ||
      sponsorSegments.length === 0 ||
      Date.now() - lastManualSeekAtRef.current < 1500
    ) {
      return;
    }

    for (const seg of sponsorSegments) {
      const segKey = `${seg.start.toFixed(1)}-${seg.end.toFixed(1)}`;
      if (skippedKeysRef.current.has(segKey)) continue;

      if (currentTime >= seg.start && currentTime < seg.end - 0.75) {
        skippedKeysRef.current.add(segKey);
        const skippedSecs = Math.max(1, Math.round(seg.end - currentTime));
        const label = getSponsorCategoryLabel(seg.category);

        if (duration > 20 && seg.end >= duration - 1.5) {
          showToast(`⏭️ Đã bỏ qua ${label} — Chuyển bài mới`);
          if (repeatMode === 'one') {
            handleSeekTo(0);
          } else {
            onNext();
          }
        } else {
          handleSeekTo(seg.end);
          showToast(`⏭️ Đã tự bỏ qua ${label} (+${skippedSecs}s)`);
        }
        break;
      }
    }
  }, [
    autoSkipEnabled,
    isPlaying,
    dragTime,
    currentTime,
    duration,
    sponsorSegments,
    repeatMode,
    handleSeekTo,
    onNext,
    showToast,
  ]);

  const handlePlayExplicit = useCallback(() => {
    if (streamData.id === 'offline_standby' && onRetryInitialMusic) {
      onRetryInitialMusic();
      return;
    }
    if (isOfflineStandby) return;
    setIsTvSessionActive(false);
    setCockpitTvMode(false);
    setCockpitNewsMode(false);
    newsControllerRef.current?.pauseNews();
    const el = getActiveMediaEl();
    if (el) {
      el.play()
        .then(() => {
          setHasUnlockedAudio(true);
          setIsPlaying(true);
          setIsBuffering(false);
        })
        .catch(() => {});
    }
  }, [getActiveMediaEl, isOfflineStandby, onRetryInitialMusic, streamData.id]);

  const handlePauseExplicit = useCallback(() => {
    lastManualPauseAtRef.current = Date.now();
    try {
      audioRef.current?.pause();
    } catch {}
    try {
      ytVideoRef.current?.pause();
    } catch {}
    setIsPlaying(false);
  }, []);

  // Đăng ký cơ chế TỰ ĐỘNG PHÁT TIẾP Nhạc / Video / TV / Báo / Phim sau khi giọng nói cảnh báo đọc xong trên iOS CarPlay!
  useEffect(() => {
    return registerMediaResumeHandler(() => {
      const capturedAt = Date.now();

      if (isPlayingRef.current) {
        const el = getActiveMediaEl();
        if (el) {
          return () => {
            if (lastManualPauseAtRef.current >= capturedAt) return;
            if (el.paused) {
              el.play().catch(() => {});
            }
          };
        }
      }

      const tvVid = tvController.videoRef.current;
      if (tvVid && !tvVid.paused) {
        return () => {
          if (lastManualPauseAtRef.current >= capturedAt) return;
          if (tvVid.paused) {
            tvVid.play().catch(() => {});
          }
        };
      }

      const newsAudio = newsControllerRef.current?.audioRef.current;
      if (newsAudio && !newsAudio.paused) {
        return () => {
          if (lastManualPauseAtRef.current >= capturedAt) return;
          if (newsAudio.paused) {
            newsAudio.play().catch(() => {});
          }
        };
      }

      const activeMovieVideo = Array.from(document.querySelectorAll('video')).find(
        (v) => v !== tvVid && v !== ytVideoRef.current && !v.paused && !v.ended
      );
      if (activeMovieVideo) {
        return () => {
          if (lastManualPauseAtRef.current >= capturedAt) return;
          if (activeMovieVideo.paused) {
            activeMovieVideo.play().catch(() => {});
          }
        };
      }

      return null;
    });
  }, [getActiveMediaEl, tvController.videoRef]);

  const pauseAllMusicForTv = useCallback(() => {
    try {
      audioRef.current?.pause();
      ytVideoRef.current?.pause();
    } catch {}
    setIsPlaying(false);
    newsControllerRef.current?.pauseNews();
    setCockpitNewsMode(false);
  }, []);

  const pauseMusicAndTvForNews = useCallback(() => {
    try {
      audioRef.current?.pause();
      ytVideoRef.current?.pause();
    } catch {}
    setIsPlaying(false);
    setIsTvSessionActive(false);
    setCockpitTvMode(false);
    setCockpitNewsMode(true);
  }, []);

  const pauseAllOtherAudioForMovies = useCallback(() => {
    try {
      audioRef.current?.pause();
      ytVideoRef.current?.pause();
    } catch {}
    setIsPlaying(false);
    setIsTvSessionActive(false);
    setCockpitTvMode(false);
    setCockpitNewsMode(false);
    newsControllerRef.current?.pauseNews();
  }, []);

  // Bộ phát Báo Audio Báo Mới dùng chung toàn app (1 thẻ <audio> duy nhất -> chuyển Báo Audio <-> Cockpit 0ms reload!)
  const newsController = useNewsAudio(
    isNewsView || cockpitNewsMode,
    pauseMusicAndTvForNews,
    showToast
  );
  newsControllerRef.current = newsController;

  const togglePlay = useCallback(() => {
    if (isPlaying) {
      handlePauseExplicit();
    } else {
      handlePlayExplicit();
    }
  }, [isPlaying, handlePauseExplicit, handlePlayExplicit]);

  const handleSeekRelative = useCallback(
    (seconds: number) => {
      const base = dragTime !== null ? dragTime : currentTime;
      handleSeekTo(base + seconds);
    },
    [currentTime, dragTime, handleSeekTo]
  );

  // Upgrade #5: Cử chỉ Vuốt Mù (Vuốt Trái/Phải chuyển bài, Chạm đúp thả tim ❤️, Chạm đơn Play/Pause)
  const triggerDoubleTapHeart = useCallback(() => {
    onToggleFavorite();
    setHeartBurst(true);
    window.setTimeout(() => setHeartBurst(false), 650);
    showToast(isFavorite ? '💔 Đã bỏ lưu Yêu thích' : '❤️ Đã lưu vào Yêu thích');
  }, [isFavorite, onToggleFavorite, showToast]);

  const handleArtOrCardTouchStart = useCallback((e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    const target = e.target as HTMLElement | null;
    const interactive = Boolean(target?.closest('button, input, a'));
    touchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      time: Date.now(),
      interactive,
    };
  }, []);

  const handleArtTouchEnd = useCallback(
    (e: React.TouchEvent, allowTapPlayToggle: boolean) => {
      lastTouchEndAtRef.current = Date.now();
      const start = touchStartRef.current;
      touchStartRef.current = null;
      if (!start || start.interactive || e.changedTouches.length === 0) return;

      const dx = e.changedTouches[0].clientX - start.x;
      const dy = e.changedTouches[0].clientY - start.y;
      const dt = Date.now() - start.time;

      // Vuốt ngang nhanh không cần nhìn
      if (Math.abs(dx) >= 52 && Math.abs(dx) > Math.abs(dy) * 1.35 && dt < 700) {
        if (singleTapTimerRef.current) {
          window.clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = null;
        }
        if (dx < 0 && hasNext) {
          showToast('⏭️ Vuốt: Bài tiếp theo');
          onNext();
        } else if (dx > 0 && hasPrev) {
          showToast('⏮️ Vuốt: Bài trước đó');
          onPrev();
        }
        return;
      }

      // Chạm tại chỗ: Phân biệt Chạm đơn (Play/Pause) và Chạm đúp (Thả tim ❤️)
      if (Math.abs(dx) < 16 && Math.abs(dy) < 16 && dt < 350) {
        const now = Date.now();
        if (now - lastArtTapTimeRef.current < 260) {
          lastArtTapTimeRef.current = 0;
          if (singleTapTimerRef.current) {
            window.clearTimeout(singleTapTimerRef.current);
            singleTapTimerRef.current = null;
          }
          triggerDoubleTapHeart();
        } else {
          lastArtTapTimeRef.current = now;
          if (allowTapPlayToggle) {
            if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
            singleTapTimerRef.current = window.setTimeout(() => {
              singleTapTimerRef.current = null;
              togglePlay();
            }, 240);
          }
        }
      }
    },
    [hasNext, hasPrev, onNext, onPrev, showToast, togglePlay, triggerDoubleTapHeart]
  );

  // Nhận lệnh từ Trợ lý giọng nói / Co-Pilot: mở kênh TV / VOV Giao thông tương ứng (so khớp không dấu tiếng Việt!)
  const handledTvCmdRef = useRef<number>(0);
  useEffect(() => {
    if (!tvChannelCommand || tvChannelCommand.nonce === handledTvCmdRef.current) return;
    const channels = tvController.playlist?.channels || [];
    if (channels.length === 0) return;
    handledTvCmdRef.current = tvChannelCommand.nonce;
    const q = stripVietnameseTones((tvChannelCommand.query || '').toLowerCase().trim());
    if (!q) return;
    const matched = channels.find((c) => stripVietnameseTones(c.name.toLowerCase()).includes(q));
    if (matched) {
      pauseAllMusicForTv();
      setIsTvSessionActive(true);
      tvController.setActiveChannel(matched);
      showToast(`📺 Đang mở kênh: ${matched.name}`);
    } else {
      showToast(`📺 Không tìm thấy kênh "${tvChannelCommand.query}" trong danh sách M3U`);
    }
  }, [tvChannelCommand, tvController, pauseAllMusicForTv, showToast]);

  // Nhận lệnh từ Trợ lý giọng nói / Co-Pilot: mở & phát bản tin Báo Audio mới nhất
  const handledNewsAutoRef = useRef<number>(0);
  useEffect(() => {
    if (newsAutoPlayNonce <= 0 || newsAutoPlayNonce === handledNewsAutoRef.current) return;
    if (!newsController.items || newsController.items.length === 0) return;
    handledNewsAutoRef.current = newsAutoPlayNonce;
    newsController.playLatestAudioBulletin();
  }, [newsAutoPlayNonce, newsController]);

  // Nhận lệnh Co-Pilot ghế sau: Play / Pause thông minh theo nguồn media đang hoạt động (không bật đè nhạc lên TV/Báo/Phim!)
  const handledRemoteToggleRef = useRef<number>(0);
  useEffect(() => {
    if (remoteTogglePlayNonce <= 0 || remoteTogglePlayNonce === handledRemoteToggleRef.current) return;
    handledRemoteToggleRef.current = remoteTogglePlayNonce;
    if (isTvSessionActive) {
      const tvVid = tvController.videoRef.current;
      if (tvVid) {
        if (tvVid.paused) {
          pauseAllMusicForTv();
          tvVid.play().catch(() => {});
        } else {
          lastManualPauseAtRef.current = Date.now();
          tvVid.pause();
        }
      }
      return;
    }
    if (newsController.isPlaying || newsController.isTtsSpeaking || isNewsView || cockpitNewsMode) {
      newsController.togglePlay();
      return;
    }
    if (!isMoviesView) {
      togglePlay();
    }
  }, [
    remoteTogglePlayNonce,
    isTvSessionActive,
    tvController.videoRef,
    pauseAllMusicForTv,
    newsController,
    isNewsView,
    cockpitNewsMode,
    isMoviesView,
    togglePlay,
  ]);

  // Khi Co-Pilot ghế sau gửi lệnh phát bài nhạc (kể cả trùng bài hiện tại đang tạm dừng) -> tắt TV/Báo và phát nhạc ngay!
  const handledForceMusicRef = useRef<number>(0);
  useEffect(() => {
    if (forceMusicFocusNonce <= 0 || forceMusicFocusNonce === handledForceMusicRef.current) return;
    handledForceMusicRef.current = forceMusicFocusNonce;
    setIsTvSessionActive(false);
    setCockpitTvMode(false);
    setCockpitNewsMode(false);
    newsControllerRef.current?.pauseNews();
    handlePlayExplicit();
  }, [forceMusicFocusNonce, handlePlayExplicit]);

  // Hiển thị thông báo từ App.tsx (VD: phản hồi trợ lý giọng nói hoặc xếp hàng đợi từ hàng ghế sau)
  const handledExtNoticeRef = useRef<number>(0);
  useEffect(() => {
    if (!externalNotice || externalNotice.id === handledExtNoticeRef.current) return;
    handledExtNoticeRef.current = externalNotice.id;
    showToast(externalNotice.text);
  }, [externalNotice, showToast]);

  // Thực thi toàn bộ lệnh điều khiển màn hình từ xa (Chế độ Màn Không Cảm Ứng / Chủ xe P2P!)
  const handledRemoteUiCmdRef = useRef<string>('');
  useEffect(() => {
    if (!remoteUiCommand || remoteUiCommand.id === handledRemoteUiCmdRef.current) return;
    handledRemoteUiCmdRef.current = remoteUiCommand.id;
    const { action, payload } = remoteUiCommand;

    if (action === 'seekRelative') {
      const delta = Number(payload?.delta) || 0;
      if (newsController.isPlaying || isNewsView || cockpitNewsMode) {
        newsController.seekRelative(delta);
      } else {
        handleSeekRelative(delta);
      }
      showToast(`${delta >= 0 ? '⏩' : '⏪'} Tua ${delta >= 0 ? `+${delta}` : delta} giây`);
    } else if (action === 'toggleFullscreen') {
      toggleFullscreen();
    } else if (action === 'toggleVoiceAlert') {
      telemetry.onToggleSpeedAlertSound();
      showToast(
        telemetry.speedAlertSound
          ? '🔇 Đã tắt giọng đọc cảnh báo biển báo'
          : '🔔 Đã bật giọng đọc cảnh báo biển báo'
      );
    } else if (action === 'cycleDockMode') {
      const nextDock: 'right' | 'bottom' | 'top' =
        dockMode === 'right' ? 'bottom' : dockMode === 'bottom' ? 'top' : 'right';
      handleChangeDockMode(nextDock);
      showToast(`◫ Đổi vị trí menu nổi: ${nextDock === 'right' ? 'Phải' : nextDock === 'bottom' ? 'Dưới' : 'Trên'}`);
    } else if (action === 'tvZap') {
      setIsTvSessionActive(true);
      tvController.zapChannel(payload?.dir === 'prev' ? -1 : 1);
    } else if (action === 'newsNav') {
      if (payload?.dir === 'prev') {
        newsController.playPrevArticle();
      } else {
        newsController.playNextArticle();
      }
    } else if (action === 'mapControl') {
      if (!isCockpitView) onChangeRailSection('cockpit');
      const mapAction = payload?.mapAction as keyof CockpitNavControls | undefined;
      if (mapAction) {
        window.setTimeout(() => {
          cockpitNavControlsRef.current?.[mapAction]?.();
        }, isCockpitView ? 0 : 120);
      }
    } else if (action === 'pauseMedia') {
      if (isTvSessionActive) {
        lastManualPauseAtRef.current = Date.now();
        tvController.videoRef.current?.pause();
      } else if (isFootballView || isMoviesView) {
        lastManualPauseAtRef.current = Date.now();
        const activeVid = Array.from(document.querySelectorAll('video')).find(
          (v) => v !== tvController.videoRef.current && v !== ytVideoRef.current && !v.paused
        );
        activeVid?.pause();
      } else if (newsController.isPlaying || newsController.isTtsSpeaking) {
        newsController.pauseNews();
      } else {
        handlePauseExplicit();
      }
    } else if (action === 'playMedia') {
      if (isTvSessionActive && tvController.videoRef.current) {
        pauseAllMusicForTv();
        tvController.videoRef.current.play().catch(() => {});
      } else if (isFootballView || isMoviesView) {
        const pausedVid = Array.from(document.querySelectorAll('video')).find(
          (v) => v !== tvController.videoRef.current && v !== ytVideoRef.current && Boolean(v.currentSrc || v.src)
        );
        pausedVid?.play().catch(() => {});
      } else if (isNewsView || cockpitNewsMode) {
        if (!newsController.isPlaying && !newsController.isTtsSpeaking) {
          newsController.togglePlay();
        }
      } else {
        handlePlayExplicit();
      }
    } else if (action === 'openTools') {
      const targetTab = (payload?.tab || 'ev') as Vf5ToolsTab;
      handleOpenVf5Tools(targetTab);
    } else if (action === 'scrollPage') {
      const deltaY = payload?.dir === 'up' ? -280 : 280;
      const scrollables = Array.from(
        containerRef.current?.querySelectorAll<HTMLElement>('.overflow-y-auto') || []
      ).filter((el) => el.scrollHeight > el.clientHeight + 20 && el.offsetParent !== null);
      if (scrollables.length > 0) {
        scrollables[0].scrollBy({ top: deltaY, behavior: 'smooth' });
      } else {
        window.scrollBy({ top: deltaY, behavior: 'smooth' });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remoteUiCommand]);

  // Đẩy trạng thái trực tiếp từ Màn Xe -> Điện thoại qua WebRTC P2P (0 request server, độ trễ < 15ms!)
  useEffect(() => {
    if (!remoteHost?.isP2pConnected) return;
    const title = isTvSessionActive && tvController.activeChannel
      ? `📺 ${tvController.activeChannel.name}`
      : (newsController.isPlaying || newsController.isTtsSpeaking || isNewsView) &&
        newsController.activeArticle
      ? `📰 ${newsController.activeArticle.title}`
      : streamData.title;
    const subtitle = isTvSessionActive && tvController.activeChannel
      ? tvController.activeChannel.group
      : (newsController.isPlaying || newsController.isTtsSpeaking || isNewsView) &&
        newsController.activeArticle
      ? newsController.activeArticle.publisherName || 'Báo Audio'
      : streamData.uploader;

    remoteHost.broadcastStateSnapshot({
      screen: railSection,
      title,
      subtitle,
      isPlaying: isTvSessionActive
        ? Boolean(tvController.playerStatus.isPlaying)
        : newsController.isPlaying || newsController.isTtsSpeaking
        ? true
        : isPlaying,
      isFavorite,
      isLightTheme,
      viewMode,
      speedKmh: telemetry.speedKmh,
      activeNavName: activeNavSummary?.destinationName || null,
      ts: Date.now(),
    });
  }, [
    remoteHost,
    railSection,
    streamData.title,
    streamData.uploader,
    isPlaying,
    isFavorite,
    isLightTheme,
    viewMode,
    isTvSessionActive,
    tvController.activeChannel,
    tvController.playerStatus.isPlaying,
    newsController.isPlaying,
    newsController.isTtsSpeaking,
    newsController.activeArticle,
    isNewsView,
    telemetry.speedKmh,
    activeNavSummary?.destinationName,
  ]);

  // Đồng bộ trạng thái Fullscreen chuẩn khi nhấn Esc hoặc cử chỉ hệ điều hành
  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement && isFullscreen) {
        exitPureVideoFullscreen();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) {
        exitPureVideoFullscreen();
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isFullscreen, exitPureVideoFullscreen]);

  // Điều khiển phím cứng vô lăng VF5 & Apple CarPlay MediaSession
  // (Nhường quyền hoàn toàn khi đang nghe/mở Báo Audio, xem Phim hoặc xem TV Live để bấm vô lăng không bật đè nhạc!)
  useCarHardwareControls({
    enabled:
      !newsController.isPlaying &&
      !newsController.isTtsSpeaking &&
      !isNewsView &&
      !cockpitNewsMode &&
      !isMoviesView &&
      !isFootballView &&
      !isTvSessionActive,
    streamData,
    isPlaying,
    currentTime,
    duration,
    onPlay: handlePlayExplicit,
    onPause: handlePauseExplicit,
    onTogglePlay: togglePlay,
    onNext,
    onPrev,
    onSeekRelative: handleSeekRelative,
    onSeekTo: handleSeekTo,
    onHardwareAction: showToast,
  });

  const scaleLabel =
    uiScale === 'compact'
      ? '92%'
      : uiScale === 'normal'
      ? '108%'
      : uiScale === 'large'
      ? '124%'
      : uiScale === 'xlarge'
      ? '140%'
      : '158%';
  const safeDuration = duration > 0 ? duration : 0;
  const displayedTime = dragTime !== null ? dragTime : currentTime;
  const progressPercent =
    safeDuration > 0 ? Math.min(100, Math.max(0, (displayedTime / safeDuration) * 100)) : 0;
  const remainingTime = Math.max(0, safeDuration - displayedTime);

  const handleOpenAddPlaylistModal = useCallback(() => {
    onOpenSyncModal('addTrack');
  }, [onOpenSyncModal]);

  const handleCockpitScrubStart = useCallback(() => {
    setDragTime(currentTime);
  }, [currentTime]);

  const handleCockpitScrubMove = useCallback((val: number) => {
    setDragTime(val);
  }, []);

  const handleCockpitScrubCommit = useCallback(
    (val: number) => {
      setDragTime(null);
      handleSeekTo(val);
    },
    [handleSeekTo]
  );

  const cockpitGestureHandlers = useMemo(
    () => ({
      onTouchStart: handleArtOrCardTouchStart,
      onTouchEnd: (e: React.TouchEvent) => handleArtTouchEnd(e, false),
    }),
    [handleArtOrCardTouchStart, handleArtTouchEnd]
  );

  const theme = getCarTheme(isLightTheme);
  // Khi phóng to toàn màn hình Video -> luôn giữ thanh điều khiển nền tối chuẩn điện ảnh
  const npLight = isLightTheme && !isFullscreen;
  const npTheme = getCarTheme(npLight);

  return (
    <div
      ref={containerRef}
      className={`${
        isFullscreen
          ? 'fixed inset-0 carplay-safe-fixed z-[200] w-screen h-[100dvh] bg-black text-white'
          : `relative w-full h-full ${theme.shell}`
      } overflow-hidden select-none flex flex-col transition-colors duration-300`}
    >
      {/* AUDIO NATIVE DUY NHẤT CHO BÁO AUDIO BÁO MỚI (0ms reload khi chuyển giữa Báo Audio <-> Cockpit!) */}
      <audio ref={newsController.audioRef} playsInline preload="auto" className="hidden" />

      {/* AUDIO NATIVE DUY NHẤT CHO YOUTUBE MUSIC (Note 8 HomeServer AAC/HLS) + DSP Equalizer 5 băng tần */}
      <audio
        ref={audioRef}
        crossOrigin="anonymous"
        playsInline
        preload="auto"
        className="hidden"
        onPlaying={() => {
          if (activeAudioSourceRef.current === 'none') return;
          if (errorSkipTimerRef.current) {
            window.clearTimeout(errorSkipTimerRef.current);
            errorSkipTimerRef.current = null;
          }
          attachAudioEq(audioRef.current);
          consecutiveErrorsRef.current = 0;
          setHasUnlockedAudio(true);
          setEmbedError(null);
          setIsPlaying(true);
          setIsBuffering(false);
          setIsTvSessionActive(false);
          setCockpitTvMode(false);
          setCockpitNewsMode(false);
          newsControllerRef.current?.pauseNews();
        }}
        onCanPlay={() => {
          if (activeAudioSourceRef.current === 'none') return;
          setIsBuffering(false);
        }}
        onCanPlayThrough={() => {
          if (activeAudioSourceRef.current === 'none') return;
          setIsBuffering(false);
        }}
        onSeeked={() => {
          if (activeAudioSourceRef.current === 'none') return;
          const a = audioRef.current;
          if (a && a.readyState >= 3) setIsBuffering(false);
        }}
        onPause={() => {
          if (activeAudioSourceRef.current === 'none') return;
          setIsPlaying(false);
        }}
        onWaiting={() => {
          if (activeAudioSourceRef.current === 'none') return;
          const a = audioRef.current;
          // Chỉ bật xoay chờ khi thực sự thiếu dữ liệu kế tiếp (tránh iOS Safari/CarPlay bật giả khi chạm ranh giới Range!)
          if (a && a.readyState < 3) {
            setIsBuffering(true);
          }
        }}
        onError={() => {
          if (activeAudioSourceRef.current === 'none' || audioHlsRef.current) return;
          const a = audioRef.current;
          const curSrc = a?.getAttribute('src') || '';
          if (!curSrc) return;
          const errCode = a?.error?.code || 0;
          const isNotSupported = errCode === 4; // MEDIA_ERR_SRC_NOT_SUPPORTED
          if (
            activeAudioSourceRef.current === 'youtube' &&
            triggerYtAudioHlsFallbackRef.current
          ) {
            triggerYtAudioHlsFallbackRef.current(
              'Luồng nhạc YouTube từ HomeServer gặp lỗi phát',
              isNotSupported,
              curSrc
            );
            return;
          }
          failActiveTrackRef.current?.('Luồng nhạc YouTube từ HomeServer gặp lỗi phát');
        }}
        onTimeUpdate={() => {
          if (activeAudioSourceRef.current === 'none') return;
          const a = audioRef.current;
          if (a) {
            const cur = a.currentTime || 0;
            if (!a.paused && (a.readyState >= 3 || cur > lastMediaProgressTimeRef.current + 0.05)) {
              if (isBufferingRef.current) setIsBuffering(false);
              if (!isPlayingRef.current) setIsPlaying(true);
            }
            lastMediaProgressTimeRef.current = cur;
            handleMediaTimeTick(cur, a.duration);
          }
        }}
        onLoadedMetadata={() => {
          if (activeAudioSourceRef.current === 'none') return;
          const a = audioRef.current;
          if (a && isFinite(a.duration) && a.duration > 0) {
            setDuration(a.duration);
          }
        }}
        onEnded={() => {
          if (activeAudioSourceRef.current === 'none') return;
          clearMixResumePosition(streamData.id);
          setIsPlaying(false);
          setIsBuffering(false);
          if (repeatModeRef.current === 'one' && audioRef.current) {
            skippedKeysRef.current = new Set();
            audioRef.current.currentTime = 0;
            audioRef.current.play().catch(() => {});
          } else {
            onNextRef.current();
          }
        }}
      />

      {/* BỘ PHÁT TV LIVE & RADIO DUY NHẤT (Dùng chung cho cả trang TV Live lẫn Cockpit -> chuyển qua lại 0ms reload!) */}
      {isTvSessionActive && (
        <div
          ref={tvStageWrapperRef}
          className={
            showTvInPage && isTvPageFullscreen
              ? 'fixed inset-0 carplay-safe-fixed z-[220] w-screen h-[100dvh] bg-black rounded-none overflow-hidden'
              : showTvVisible
              ? `fixed z-20 overflow-hidden rounded-2xl shadow-xl ${
                  isDraggingCockpitSplit ? 'pointer-events-none' : 'pointer-events-auto'
                }`
              : 'fixed bottom-0 right-0 w-[2px] h-[2px] opacity-[0.01] pointer-events-none overflow-hidden'
          }
        >
          <Suspense
            fallback={
              <div className="w-full h-full bg-black flex items-center justify-center">
                <Loader2 className="w-7 h-7 text-sky-400 animate-spin" />
              </div>
            }
          >
            <LazyTvPlayerStage
              channel={tvController.activeChannel}
              isLightTheme={isLightTheme}
              compact={showTvInCockpit}
              isFullscreen={Boolean(showTvInPage && isTvPageFullscreen)}
              isMuted={tvController.isMuted}
              forceProxy={tvController.forceProxy}
              mirrorIndex={tvController.activeMirrorIndex}
              reloadNonce={tvController.reloadNonce}
              videoRef={tvController.videoRef}
              onPauseMusic={pauseAllMusicForTv}
              onZapNext={handleTvZapNext}
              onZapPrev={handleTvZapPrev}
              onToggleMute={tvController.toggleMute}
              onToggleFullscreen={handleToggleTvFullscreen}
              onForceProxyRetry={tvController.forceProxyRetry}
              onMirrorIndexChange={tvController.handleMirrorIndexChange}
              onStatusChange={tvController.setPlayerStatus}
              onPingUpdate={tvController.markChannelLiveState}
            />
          </Suspense>
        </div>
      )}

      {/* NỀN TĨNH NHẸ KHI XEM NOW PLAYING (TỰ TẮT HOÀN TOÀN TRONG COCKPIT & CHẾ ĐỘ TURBO CARPLAY ĐỂ 0% TẢI GPU BLUR!) */}
      {!isFullscreen && !isCockpitView && !turboMode && (
        <>
          <div
            key={`bg-${streamData.id}`}
            className={`absolute inset-0 pointer-events-none blur-2xl ${
              isLightTheme ? 'opacity-15' : 'opacity-25'
            }`}
            style={{
              backgroundImage: `url(${streamData.thumbnailUrl})`,
              backgroundPosition: 'center',
              backgroundSize: 'cover',
            }}
          />
          <div
            className={`absolute inset-0 pointer-events-none ${
              isLightTheme
                ? 'bg-[#e8edf5]/88'
                : 'bg-[#070a12]/85'
            }`}
          />
        </>
      )}

      {/* Toast thông báo thông minh (Vô lăng, Vuốt mù, SponsorBlock, Auto-Mix, Send-to-Car) */}
      {hardwareNotice && (
        <div
          className={`fixed ${
            dockMode === 'top' && !isFullscreen
              ? 'top-[4.5rem] short:top-auto short:bottom-2.5'
              : dockMode === 'bottom' && !isFullscreen && !isDockCollapsed
              ? 'top-3 short:top-auto short:bottom-[4.35rem]'
              : 'top-3 short:top-auto short:bottom-2.5'
          } left-1/2 carplay-safe-center -translate-x-1/2 z-[230] px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-bold flex items-center gap-2 shadow-2xl border pointer-events-none max-w-[90vw] ${theme.toast}`}
        >
          <ShieldCheck className="w-4 h-4 text-rose-400 shrink-0" />
          <span className="truncate">{hardwareNotice}</span>
        </div>
      )}

      {/* MINI SPEED & TURN PILL: Căn giữa mép trên để KHÔNG đè nút góc phải trên các màn TV / Phim / Khám phá */}
      {!isCockpitView && !isFullscreen && activeNavSummary && (
        <button
          type="button"
          onClick={() => onChangeRailSection('cockpit')}
          className={`fixed ${
            dockMode === 'top' && !isDockCollapsed ? 'top-[4.5rem] short:top-[4.1rem]' : 'top-2'
          } left-1/2 carplay-safe-center -translate-x-1/2 z-40 max-w-[min(360px,calc(100vw-6rem))] px-3 py-1.5 rounded-full border shadow-2xl flex items-center gap-2 active:scale-95 transition ${
            telemetry.roadInfo?.speedLimit &&
            telemetry.speedKmh !== null &&
            telemetry.speedKmh >= telemetry.roadInfo.speedLimit + 5
              ? 'bg-rose-600 border-rose-300 text-white animate-pulse'
              : isLightTheme
              ? 'bg-blue-600 border-blue-500 text-white hover:bg-blue-700'
              : 'bg-sky-950 border-sky-400/60 text-white hover:bg-sky-900'
          }`}
        >
          <span className="px-1.5 py-0.5 rounded-md bg-black/35 font-mono text-xs font-black text-emerald-300 shrink-0">
            {telemetry.speedKmh ?? 0} km/h
          </span>
          <Navigation className="w-3.5 h-3.5 text-sky-200 shrink-0" />
          <span className="text-xs font-extrabold truncate">
            {activeNavSummary.nextArrow} {activeNavSummary.nextInstruction}
            {activeNavSummary.nextDistM > 0 ? ` (${activeNavSummary.nextDistM}m)` : ''} •{' '}
            {activeNavSummary.remainingKm}km
          </span>
        </button>
      )}

      {/* =====================================================================
          1. MENU NỔI SIÊU GỌN CHUẨN CARPLAY (TOÀN MÀN HÌNH 100% — 4 NÚT LỚN: COCKPIT • TÌM • MENU • QR + 1 CHẠM THU GỌN)
             - 'right' (mặc định): Viên thuốc dọc nổi gọn bên PHẢI giữa màn (kèm nút thu gọn sát mép khi muốn xem full 100%)
             - 'top' / 'bottom': Viên thuốc ngang nổi giữa mép TRÊN / DƯỚI
         ===================================================================== */}
      {!isFullscreen && isDockCollapsed && (
        <button
          type="button"
          onClick={() => {
            setIsDockCollapsed(false);
            window.requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
          }}
          aria-label="Mở lại menu nổi CarHub"
          title="Hiện menu nổi (Cockpit • Tìm • Menu • QR)"
          className={`fixed z-40 border-2 shadow-2xl flex items-center justify-center gap-1 active:scale-95 transition ${
            dockMode === 'right'
              ? 'right-0 top-1/2 -translate-y-1/2 pl-1.5 pr-1 py-3.5 rounded-l-2xl border-r-0 flex-col'
              : dockMode === 'top'
              ? 'top-0 left-1/2 carplay-safe-center -translate-x-1/2 px-4 py-1.5 rounded-b-2xl border-t-0 flex-row'
              : 'bottom-0 left-1/2 carplay-safe-center -translate-x-1/2 px-4 py-1.5 rounded-t-2xl border-b-0 flex-row'
          } ${
            isLightTheme
              ? 'bg-white border-slate-300 text-slate-900'
              : 'bg-[#0b101d] border-white/25 text-white'
          }`}
        >
          {dockMode === 'right' ? (
            <ChevronLeft className="w-4 h-4 shrink-0" />
          ) : dockMode === 'top' ? (
            <ChevronDown className="w-4 h-4 shrink-0" />
          ) : (
            <ChevronUp className="w-4 h-4 shrink-0" />
          )}
          <span className="text-[0.65rem] font-black leading-none">Menu</span>
          {remoteHost && remoteHost.pendingDevices.length > 0 && (
            <span className="w-2.5 h-2.5 rounded-full bg-amber-400 animate-ping" />
          )}
        </button>
      )}

      {!isFullscreen && !isDockCollapsed && (
        <aside
          aria-label="Menu nổi nhanh CarHub"
          className={`fixed z-40 border-2 shadow-2xl transition-all ${
            dockMode === 'right'
              ? 'right-2 top-1/2 -translate-y-1/2 flex flex-col items-center gap-1.5 p-1.5 rounded-3xl'
              : dockMode === 'top'
              ? 'top-2 left-1/2 carplay-safe-center -translate-x-1/2 max-w-[96vw] flex flex-row items-center gap-1.5 sm:gap-2 px-2 py-1.5 rounded-full'
              : 'bottom-2 left-1/2 carplay-safe-center -translate-x-1/2 max-w-[96vw] flex flex-row items-center gap-1.5 sm:gap-2 px-2 py-1.5 rounded-full'
          } ${
            isLightTheme
              ? 'bg-white border-slate-300 text-slate-900'
              : 'bg-[#0b101d] border-white/25 text-white'
          }`}
        >
          {/* Nút 1: Cockpit */}
          <button
            type="button"
            onClick={() => onChangeRailSection('cockpit')}
            aria-label="Về màn hình lái xe Cockpit"
            title="Màn hình Cockpit"
            className={`${
              dockMode === 'right'
                ? 'w-[3.75rem] h-[3.2rem] short:w-[3.45rem] short:h-[2.85rem] rounded-2xl flex-col gap-0.5 px-1'
                : 'h-11 short:h-10 px-3 sm:px-3.5 rounded-full flex-row gap-1.5'
            } border flex items-center justify-center ios-spring-fast active:scale-95 transition shrink-0 ${
              railSection === 'cockpit'
                ? theme.railCockpitActive
                : isLightTheme
                ? 'bg-slate-100/90 hover:bg-slate-200 border-slate-200 text-slate-800'
                : 'bg-white/10 hover:bg-white/20 border-white/15 text-white/90'
            }`}
          >
            <Gauge className="w-5 h-5 shrink-0" />
            <span
              className={`${
                dockMode === 'right' ? 'text-[0.65rem]' : 'text-xs sm:text-sm'
              } font-black leading-none whitespace-nowrap`}
            >
              Cockpit
            </span>
          </button>

          {/* Nút 2: Tìm kiếm nhanh (Nhạc / Video / Giọng nói) */}
          <button
            type="button"
            onClick={() => onOpenSearchModal(false)}
            aria-label="Tìm kiếm nhạc, video và giọng nói"
            title="Tìm kiếm nhạc / Video / Giọng nói"
            className={`${
              dockMode === 'right'
                ? 'w-[3.75rem] h-[3.2rem] short:w-[3.45rem] short:h-[2.85rem] rounded-2xl flex-col gap-0.5 px-1'
                : 'h-11 short:h-10 px-3 sm:px-3.5 rounded-full flex-row gap-1.5'
            } border flex items-center justify-center ios-spring-fast active:scale-95 transition shrink-0 ${
              isLightTheme
                ? 'bg-rose-50 hover:bg-rose-100 border-rose-300 text-rose-700 shadow-sm'
                : 'bg-rose-500/20 hover:bg-rose-500/35 border-rose-400/45 text-rose-200 shadow-sm'
            }`}
          >
            <Search className="w-5 h-5 shrink-0" />
            <span
              className={`${
                dockMode === 'right' ? 'text-[0.65rem]' : 'text-xs sm:text-sm'
              } font-black leading-none whitespace-nowrap`}
            >
              Tìm
            </span>
          </button>

          {/* Nút 3: Menu (Mở toàn bộ danh mục TV / Báo / Phim / Nhạc / Video / VF5) */}
          <button
            type="button"
            onClick={() => setShowAppLauncher(true)}
            aria-label="Mở Menu ứng dụng và cài đặt CarHub"
            title="Mở Menu nhanh CarHub"
            className={`relative ${
              dockMode === 'right'
                ? 'w-[3.75rem] h-[3.2rem] short:w-[3.45rem] short:h-[2.85rem] rounded-2xl flex-col gap-0.5 px-1'
                : 'h-11 short:h-10 px-3 sm:px-3.5 rounded-full flex-row gap-1.5'
            } border flex items-center justify-center ios-spring-fast active:scale-95 transition shrink-0 ${
              showAppLauncher || railSection !== 'cockpit'
                ? isLightTheme
                  ? 'bg-slate-900 border-slate-900 text-white shadow'
                  : 'bg-white/25 border-white/35 text-white shadow'
                : isLightTheme
                ? 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-800'
                : 'bg-white/15 hover:bg-white/25 border-white/20 text-white'
            }`}
          >
            <LayoutGrid className="w-5 h-5 shrink-0" />
            <span
              className={`${
                dockMode === 'right' ? 'text-[0.65rem]' : 'text-xs sm:text-sm'
              } font-black leading-none whitespace-nowrap`}
            >
              Menu
            </span>
            {(newsController.isPlaying || newsController.isTtsSpeaking) &&
              railSection !== 'news' && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-amber-400 animate-ping" />
              )}
          </button>

          {/* Nút 4: QR Code */}
          <button
            type="button"
            onClick={() => handleOpenVf5Tools('qr')}
            aria-label="Mở mã QR bảo mật quét bằng điện thoại"
            title="Quét mã QR phiên tạm thời (PIN 4 số + duyệt máy) trên điện thoại"
            className={`relative ${
              dockMode === 'right'
                ? 'w-[3.75rem] h-[3.2rem] short:w-[3.45rem] short:h-[2.85rem] rounded-2xl flex-col gap-0.5 px-1'
                : 'h-11 short:h-10 px-3 sm:px-3.5 rounded-full flex-row gap-1.5'
            } border flex items-center justify-center ios-spring-fast active:scale-95 transition shrink-0 ${
              isLightTheme
                ? 'bg-sky-50 hover:bg-sky-100 border-sky-300 text-sky-800 shadow-sm'
                : 'bg-sky-500/25 hover:bg-sky-500/40 border-sky-400/50 text-sky-200 shadow-sm'
            }`}
          >
            <QrCode className="w-5 h-5 shrink-0" />
            <span
              className={`${
                dockMode === 'right' ? 'text-[0.65rem]' : 'text-xs sm:text-sm'
              } font-black leading-none whitespace-nowrap`}
            >
              QR
            </span>
            {remoteHost && remoteHost.pendingDevices.length > 0 && (
              <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black flex items-center justify-center animate-bounce shadow">
                {remoteHost.pendingDevices.length}
              </span>
            )}
          </button>

          {/* Nút thu gọn sát mép màn hình (1 chạm giải phóng 100% tầm nhìn khi xem phim/bản đồ/TV) */}
          <button
            type="button"
            onClick={() => {
              setIsDockCollapsed(true);
              window.requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
            }}
            aria-label="Thu gọn menu nổi sát mép"
            title="Ẩn gọn sát mép"
            className={`${
              dockMode === 'right' ? 'w-full h-6 rounded-xl' : 'w-8 h-9 rounded-full'
            } flex items-center justify-center opacity-70 hover:opacity-100 active:scale-90 transition ${
              isLightTheme ? 'hover:bg-slate-200/80 text-slate-600' : 'hover:bg-white/15 text-white/75'
            }`}
          >
            {dockMode === 'right' ? (
              <ChevronRight className="w-4 h-4" />
            ) : dockMode === 'top' ? (
              <ChevronUp className="w-4 h-4" />
            ) : (
              <ChevronDown className="w-4 h-4" />
            )}
          </button>
        </aside>
      )}

      {/* THẺ GHÉP NỐI 0-CHẠM CHO MÀN HÌNH KHÔNG CẢM ỨNG (?notouch=1 -> Lazy-loaded, không tốn 1KB JS nào khi tắt!) */}
      {noTouchMode && (
        <Suspense fallback={null}>
          <LazyNoTouchPairingOverlay
            enabled={Boolean(noTouchMode)}
            isFullscreen={isFullscreen}
            isLightTheme={isLightTheme}
            remoteHost={remoteHost}
          />
        </Suspense>
      )}

      {/* BANNER DUYỆT THIẾT BỊ ĐIỆN THOẠI MỚI 1 CHẠM */}
      {!isFullscreen && remoteHost && remoteHost.pendingDevices.length > 0 && (
        <div
          className={`fixed ${
            dockMode === 'top' && !isDockCollapsed ? 'top-[4.5rem]' : 'top-2.5'
          } left-1/2 carplay-safe-center -translate-x-1/2 z-[110] w-[min(94vw,30rem)] rounded-2xl border-2 border-amber-400/70 bg-slate-950 text-white shadow-2xl px-3.5 py-2.5 flex items-center justify-between gap-2.5 animate-ios-sheet-in`}
        >
          <div className="min-w-0 flex-1">
            <p className="text-xs sm:text-sm font-black text-amber-300 truncate">
              📱 {remoteHost.pendingDevices[0].label} xin điều khiển xe
            </p>
            <p className="text-[11px] font-semibold text-slate-300 truncate">
              Chỉ bấm Cho phép nếu đúng người ngồi trên xe bạn
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={async () => {
                const dev = remoteHost.pendingDevices[0];
                if (!dev) return;
                const ok = await remoteHost.approveDevice(dev.id);
                showToast(
                  ok
                    ? `✅ Đã cho phép "${dev.label}" điều khiển trong chuyến này`
                    : `⚠️ Lỗi mạng — chưa duyệt được "${dev.label}", thử lại`
                );
              }}
              className="h-10 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black active:scale-95 transition"
            >
              Cho phép
            </button>
            <button
              type="button"
              onClick={async () => {
                const dev = remoteHost.pendingDevices[0];
                if (!dev) return;
                const ok = await remoteHost.blockDevice(dev.id);
                showToast(
                  ok
                    ? `🚫 Đã chặn thiết bị "${dev.label}"`
                    : `⚠️ Lỗi mạng — chưa chặn được "${dev.label}", thử lại`
                );
              }}
              className="h-10 px-3 rounded-xl bg-rose-600/30 hover:bg-rose-600/50 border border-rose-400/50 text-rose-200 text-xs font-black active:scale-95 transition"
            >
              Chặn
            </button>
          </div>
        </div>
      )}

      {/* BẢNG MENU NHANH CARHUB (APP LAUNCHER + TÙY CHỈNH VỊ TRÍ THANH MENU CHO CARPLAY) */}
      {showAppLauncher && !isFullscreen && (
        <div
          onClick={() => setShowAppLauncher(false)}
          className="fixed inset-0 carplay-safe-fixed z-50 bg-black/65 flex items-center justify-center p-1.5 sm:p-3"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-[38rem] max-h-[96dvh] overflow-y-auto rounded-3xl border p-2.5 sm:p-3.5 short:p-2 space-y-2 short:space-y-1.5 shadow-2xl animate-ios-sheet-in ${theme.cardElevated}`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className={`text-sm sm:text-base short:text-xs font-black leading-tight ${theme.text}`}>
                  Menu nhanh CarHub VF5
                </h3>
                <p className={`short:hidden text-xs font-semibold ${theme.textSub}`}>
                  Mở ứng dụng, tiện ích &amp; chỉnh lề né thanh trái Apple CarPlay
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAppLauncher(false)}
                aria-label="Đóng Menu nhanh"
                className={`w-8 h-8 sm:w-9 sm:h-9 short:w-7 short:h-7 rounded-full border flex items-center justify-center shrink-0 active:scale-90 ${theme.iconBtn}`}
              >
                <X className="w-4 h-4 short:w-3.5 short:h-3.5" />
              </button>
            </div>

            {/* Lưới 12 ứng dụng cốt lõi (4 cột x 3 hàng vừa khít, không còn ô trống lẻ, chiều cao gọn để thấy ngay mục Né thanh trái CarPlay!) */}
            <div className="grid grid-cols-4 gap-1.5 short:gap-1 sm:gap-2">
              {[
                {
                  key: 'cockpit',
                  label: 'Cockpit',
                  icon: Gauge,
                  active: railSection === 'cockpit',
                  activeClass: theme.railCockpitActive,
                  onClick: () => onChangeRailSection('cockpit'),
                },
                {
                  key: 'music',
                  label: 'Nghe nhạc',
                  icon: Headphones,
                  active: railSection === 'nowPlaying' && !effectiveVideoMode,
                  activeClass: theme.railNavActive,
                  onClick: () => {
                    handleSwitchToMusicMode();
                    onChangeRailSection('nowPlaying');
                  },
                },
                {
                  key: 'video',
                  label: 'Video YT',
                  icon: Film,
                  active: railSection === 'nowPlaying' && effectiveVideoMode,
                  activeClass: isLightTheme
                    ? 'bg-blue-600 border-blue-600 text-white shadow'
                    : 'bg-sky-400 border-sky-300 text-slate-950 shadow',
                  onClick: () => {
                    handleSwitchToVideoMode();
                    onChangeRailSection('nowPlaying');
                  },
                },
                {
                  key: 'tv',
                  label: 'TV Live',
                  icon: Tv,
                  active: railSection === 'tv',
                  activeClass: theme.railTvActive,
                  onClick: () => onChangeRailSection('tv'),
                },
                {
                  key: 'football',
                  label: 'Bóng đá',
                  icon: Trophy,
                  active: railSection === 'football',
                  activeClass: theme.railFootballActive,
                  onClick: () => onChangeRailSection('football'),
                },
                {
                  key: 'news',
                  label: 'Báo Audio',
                  icon: Newspaper,
                  active: railSection === 'news',
                  activeClass: theme.railNewsActive,
                  onClick: () => onChangeRailSection('news'),
                },
                {
                  key: 'movies',
                  label: 'Phim',
                  icon: Clapperboard,
                  active: railSection === 'movies',
                  activeClass: theme.railMovieActive,
                  onClick: () => onChangeRailSection('movies'),
                },
                {
                  key: 'browse',
                  label: 'Khám phá',
                  icon: Compass,
                  active: railSection === 'browse',
                  activeClass: theme.railNavActive,
                  onClick: () => onChangeRailSection('browse'),
                },
                {
                  key: 'favorites',
                  label: `Playlist${favoritesCount > 0 ? ` (${favoritesCount})` : ''}`,
                  icon: Bookmark,
                  active: railSection === 'favorites',
                  activeClass: theme.railNavActive,
                  onClick: () => onChangeRailSection('favorites'),
                },
                {
                  key: 'history',
                  label: 'Lịch sử',
                  icon: History,
                  active: railSection === 'history',
                  activeClass: theme.railNavActive,
                  onClick: () => onChangeRailSection('history'),
                },
              ].map((app) => {
                const Icon = app.icon;
                return (
                  <button
                    key={app.key}
                    type="button"
                    onClick={() => {
                      app.onClick();
                      setShowAppLauncher(false);
                    }}
                    className={`min-h-[2.75rem] sm:min-h-[3.25rem] short:min-h-[2.15rem] rounded-xl sm:rounded-2xl border px-1.5 py-1.5 short:py-1 flex flex-col items-center justify-center gap-0.5 active:scale-95 transition ${
                      app.active ? app.activeClass : theme.itemIdle
                    }`}
                  >
                    <Icon className="w-4 h-4 sm:w-5 sm:h-5 short:w-3.5 short:h-3.5 shrink-0" />
                    <span className="text-[0.7rem] short:text-[0.64rem] sm:text-xs font-extrabold text-center leading-tight line-clamp-1">
                      {app.label}
                    </span>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  setShowAppLauncher(false);
                  onOpenSearchModal(false);
                }}
                className={`min-h-[2.75rem] sm:min-h-[3.25rem] short:min-h-[2.15rem] rounded-xl sm:rounded-2xl border px-1.5 py-1.5 short:py-1 flex flex-col items-center justify-center gap-0.5 active:scale-95 transition ${theme.itemIdle}`}
              >
                <Search className="w-4 h-4 sm:w-5 sm:h-5 short:w-3.5 short:h-3.5 shrink-0" />
                <span className="text-[0.7rem] short:text-[0.64rem] sm:text-xs font-extrabold text-center leading-tight line-clamp-1">
                  Tìm kiếm
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowAppLauncher(false);
                  handleOpenVf5Tools('ev');
                }}
                className={`min-h-[2.75rem] sm:min-h-[3.25rem] short:min-h-[2.15rem] rounded-xl sm:rounded-2xl border px-1.5 py-1.5 short:py-1 flex flex-col items-center justify-center gap-0.5 active:scale-95 transition ${
                  isLightTheme
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                    : 'bg-emerald-500/20 border-emerald-400/45 text-emerald-300'
                }`}
              >
                <Zap className="w-4 h-4 sm:w-5 sm:h-5 short:w-3.5 short:h-3.5 shrink-0" />
                <span className="text-[0.7rem] short:text-[0.64rem] sm:text-xs font-extrabold text-center leading-tight line-clamp-1">
                  Tiện ích VF5
                </span>
              </button>
            </div>

            {/* Cụm tiện ích nhanh 1 chạm (1 hàng gọn không rớt dòng) */}
            <div className="grid grid-cols-4 gap-1.5 short:gap-1">
              <button
                type="button"
                onClick={() => {
                  setShowAppLauncher(false);
                  onOpenSearchModal(true);
                }}
                className={`min-h-[2.3rem] short:min-h-[1.95rem] px-2 rounded-xl border text-[0.72rem] short:text-[0.65rem] font-black flex items-center justify-center gap-1 whitespace-nowrap active:scale-95 transition ${
                  isLightTheme
                    ? 'bg-rose-50 border-rose-300 text-rose-700'
                    : 'bg-rose-500/20 border-rose-400/50 text-rose-200'
                }`}
              >
                <Mic className="w-3.5 h-3.5 shrink-0" />
                <span>Giọng nói</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const willBeDark = isLightTheme;
                  onCycleNightMode();
                  showToast(
                    willBeDark
                      ? '🌙 Giao diện & Bản đồ 3D: Chế độ Tối'
                      : '☀️ Giao diện & Bản đồ 3D: Chế độ Sáng'
                  );
                }}
                className={`min-h-[2.3rem] short:min-h-[1.95rem] px-2 rounded-xl border text-[0.72rem] short:text-[0.65rem] font-black flex items-center justify-center gap-1 whitespace-nowrap active:scale-95 transition ${
                  isLightTheme
                    ? 'bg-amber-100 border-amber-300 text-amber-800'
                    : 'bg-indigo-500/25 border-indigo-400/50 text-amber-200'
                }`}
              >
                {isLightTheme ? (
                  <Sun className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Moon className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{isLightTheme ? 'Sáng' : 'Tối'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowAppLauncher(false);
                  setShowScalePopover(true);
                }}
                className={`min-h-[2.3rem] short:min-h-[1.95rem] px-2 rounded-xl border text-[0.72rem] short:text-[0.65rem] font-black flex items-center justify-center gap-1 whitespace-nowrap active:scale-95 transition ${theme.iconBtn}`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                <span>Chữ {scaleLabel}</span>
              </button>

              {onToggleTurboMode ? (
                <button
                  type="button"
                  onClick={onToggleTurboMode}
                  title="Siêu Mượt CarPlay (0% Blur GPU • WebGL 60fps)"
                  className={`min-h-[2.3rem] short:min-h-[1.95rem] px-2 rounded-xl border text-[0.72rem] short:text-[0.65rem] font-black flex items-center justify-center gap-1 whitespace-nowrap active:scale-95 transition ${
                    turboMode
                      ? 'bg-emerald-500 border-emerald-400 text-slate-950 shadow'
                      : theme.iconBtn
                  }`}
                >
                  <Zap className="w-3.5 h-3.5 shrink-0" />
                  <span>Turbo {turboMode ? 'BẬT' : 'TẮT'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setShowAppLauncher(false);
                    handleOpenVf5Tools('qr');
                  }}
                  className={`min-h-[2.3rem] short:min-h-[1.95rem] px-2 rounded-xl border text-[0.72rem] short:text-[0.65rem] font-black flex items-center justify-center gap-1 whitespace-nowrap active:scale-95 transition ${theme.iconBtn}`}
                >
                  <QrCode className="w-3.5 h-3.5 shrink-0" />
                  <span>QR Xe</span>
                </button>
              )}
            </div>

            {/* Vùng né thanh bar dọc bên trái của Apple CarPlay (hiển thị NGAY phía trên màn hình 800x480 không cần cuộn!) */}
            {onChangeCarplayLeftBarMode && (
              <div className={`rounded-2xl border px-2 py-1.5 short:py-1 space-y-1 ${theme.well}`}>
                <div className="flex items-center justify-between gap-2">
                  <p className={`text-[0.66rem] short:text-[0.62rem] font-extrabold uppercase tracking-wider ${theme.textMuted}`}>
                    Né thanh bên trái Apple CarPlay
                  </p>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[0.64rem] short:text-[0.6rem] font-mono font-extrabold border whitespace-nowrap ${
                      carplayLeftBarPx > 0
                        ? isLightTheme
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                          : 'bg-emerald-500/20 border-emerald-400/45 text-emerald-300'
                        : theme.chipIdle
                    }`}
                  >
                    {carplayLeftBarMode === 'auto'
                      ? `Tự động • ${carplayLeftBarPx}px`
                      : `${carplayLeftBarPx}px`}
                  </span>
                </div>
                <div className="grid grid-cols-6 gap-1">
                  {(
                    [
                      { id: 'auto', label: 'Tự động' },
                      { id: '0', label: 'Tắt' },
                      { id: '56', label: '56px' },
                      { id: '72', label: '72px' },
                      { id: '88', label: '88px' },
                      { id: '104', label: '104px' },
                    ] as const
                  ).map((opt) => {
                    const active = carplayLeftBarMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          onChangeCarplayLeftBarMode(opt.id);
                          showToast(
                            opt.id === 'auto'
                              ? '📐 Tự động né thanh trái CarPlay'
                              : opt.id === '0'
                              ? '📐 Đã tắt lề trái CarPlay (0px)'
                              : `📐 Đã chừa lề trái ${opt.label} né CarPlay`
                          );
                        }}
                        className={`min-h-[2.1rem] short:min-h-[1.85rem] px-1 rounded-xl border text-[0.68rem] short:text-[0.62rem] font-black flex items-center justify-center whitespace-nowrap active:scale-95 transition ${
                          active ? theme.segActive : theme.itemIdle
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Hàng đáy gọn: Vị trí cụm Menu nổi + Màn không cảm ứng */}
            <div className="grid grid-cols-4 gap-1.5 short:gap-1">
              <button
                type="button"
                onClick={() => {
                  handleChangeDockMode('right');
                  setShowAppLauncher(false);
                  showToast('➡️ Menu nổi bên Phải');
                }}
                className={`min-h-[2.15rem] short:min-h-[1.85rem] px-1.5 rounded-xl border text-[0.7rem] short:text-[0.63rem] font-black flex items-center justify-center gap-1 whitespace-nowrap active:scale-95 transition ${
                  dockMode === 'right' ? theme.segActive : theme.itemIdle
                }`}
              >
                <PanelRight className="w-3.5 h-3.5 shrink-0" />
                <span>Dock Phải</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  handleChangeDockMode('bottom');
                  setShowAppLauncher(false);
                  showToast('⬇️ Menu nổi dưới Đáy');
                }}
                className={`min-h-[2.15rem] short:min-h-[1.85rem] px-1.5 rounded-xl border text-[0.7rem] short:text-[0.63rem] font-black flex items-center justify-center gap-1 whitespace-nowrap active:scale-95 transition ${
                  dockMode === 'bottom' ? theme.segActive : theme.itemIdle
                }`}
              >
                <PanelBottom className="w-3.5 h-3.5 shrink-0" />
                <span>Dock Dưới</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  handleChangeDockMode('top');
                  setShowAppLauncher(false);
                  showToast('⬆️ Menu nổi trên Đầu');
                }}
                className={`min-h-[2.15rem] short:min-h-[1.85rem] px-1.5 rounded-xl border text-[0.7rem] short:text-[0.63rem] font-black flex items-center justify-center gap-1 whitespace-nowrap active:scale-95 transition ${
                  dockMode === 'top' ? theme.segActive : theme.itemIdle
                }`}
              >
                <PanelTop className="w-3.5 h-3.5 shrink-0" />
                <span>Dock Trên</span>
              </button>

              {onToggleNoTouchMode && (
                <button
                  type="button"
                  onClick={() => {
                    onToggleNoTouchMode();
                    setShowAppLauncher(false);
                  }}
                  title="Bật chế độ màn hình không cảm ứng (điều khiển 100% qua QR điện thoại)"
                  className={`min-h-[2.15rem] short:min-h-[1.85rem] px-1.5 rounded-xl border text-[0.7rem] short:text-[0.63rem] font-black flex items-center justify-center gap-1 whitespace-nowrap active:scale-95 transition ${
                    noTouchMode
                      ? 'bg-emerald-500 border-emerald-400 text-slate-950 shadow'
                      : theme.itemIdle
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5 shrink-0" />
                  <span>0-Chạm {noTouchMode ? 'BẬT' : ''}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* BẢNG CHỌN CỠ HIỂN THỊ 5 MỨC TRỰC QUAN (Tối ưu cho màn VF5 8" CarPlay iOS, màn to, màn dài & điện thoại!) */}
      {showScalePopover && !isFullscreen && (
        <div
          onClick={() => setShowScalePopover(false)}
          className="fixed inset-0 carplay-safe-fixed z-50 bg-black/60 flex items-center justify-center p-3"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-[24rem] rounded-2xl border p-3.5 space-y-2.5 shadow-2xl animate-ios-sheet-in ${theme.cardElevated}`}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h4 className={`text-sm font-black ${theme.text}`}>Cỡ chữ &amp; Nút cảm ứng VF5</h4>
                <p className={`text-xs font-semibold ${theme.textSub}`}>
                  Màn hình hiện tại:{' '}
                  <span className="font-mono font-bold">
                    {typeof window !== 'undefined'
                      ? `${window.innerWidth}×${window.innerHeight}`
                      : ''}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowScalePopover(false)}
                className={`w-9 h-9 rounded-full border flex items-center justify-center active:scale-90 ${theme.iconBtn}`}
              >
                <span className="text-sm font-black">✕</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'compact', title: 'Gọn • 92%', desc: 'Máy tính ngồi gần' },
                  { id: 'normal', title: 'Vừa • 108%', desc: 'iPad / Màn 11–13"' },
                  { id: 'large', title: 'Rõ • 124%', desc: 'Màn Android 9–10"' },
                  { id: 'xlarge', title: 'To VF5 • 140%', desc: 'Chuẩn CarPlay 8" VF5' },
                  { id: 'carplay', title: 'Siêu Đại • 158%', desc: 'Nút & chữ cực đại dễ chạm' },
                ] as const
              ).map((opt) => {
                const active = uiScale === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      onChangeUiScale(opt.id);
                      setShowScalePopover(false);
                      showToast(`🔍 Đã đặt cỡ giao diện: ${opt.title}`);
                    }}
                    className={`min-h-[3.5rem] px-3 py-2 rounded-xl border text-left active:scale-95 transition ${
                      active
                        ? isLightTheme
                          ? 'bg-blue-600 text-white border-blue-600 shadow-md'
                          : 'bg-sky-400 text-slate-950 border-sky-300 shadow-md'
                        : theme.itemIdle
                    }`}
                  >
                    <div className="text-xs font-black">{opt.title}</div>
                    <div
                      className={`text-[0.7rem] font-semibold mt-0.5 ${
                        active ? 'opacity-90' : theme.textSub
                      }`}
                    >
                      {opt.desc}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          2. KHÔNG GIAN HIỂN THỊ CHÍNH (Tự chừa vùng an toàn trong suốt cho menu nổi ở các trang danh sách để không bao giờ che nút!)
         ===================================================================== */}
      <div
        className={`relative z-10 flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden ${
          isFullscreen
            ? 'p-0'
            : `p-2.5 sm:p-3.5 md:p-4 short:p-2 vshort:p-1.5 ${
                !isDockCollapsed
                  ? dockMode === 'right'
                    ? 'car:pr-[5.5rem] sm:pr-[5.5rem] short:pr-[5.25rem] vshort:pr-[5.15rem]'
                    : dockMode === 'bottom'
                    ? 'pb-[4.5rem]'
                    : 'pt-[4.5rem]'
                  : ''
              }`
        }`}
      >
        {/* -------------------------------------------------------------------
            A. MÀN HÌNH ĐANG PHÁT (Giữ cố định cây DOM của <iframe> để nhạc không bao giờ ngắt!)
           ------------------------------------------------------------------- */}
        <div
          className={
            isNowPlayingView
              ? isFullscreen
                ? 'flex-1 min-h-0 flex flex-col w-full h-full'
                : 'flex-1 min-h-0 overflow-y-auto car:overflow-hidden grid grid-cols-1 car:grid-cols-12 gap-3 lg:gap-5 items-stretch max-w-[1520px] mx-auto w-full'
              : 'w-0 h-0 overflow-visible shrink-0 pointer-events-none'
          }
        >
          {/* CỘT TRÁI: Đĩa nhạc / Video + Thanh tua + Nút điều khiển */}
          <div
            className={
              isNowPlayingView
                ? isFullscreen
                  ? 'fixed inset-0 carplay-safe-fixed z-10 w-screen h-[100dvh] bg-black overflow-hidden'
                  : `flex flex-col justify-between min-h-0 h-full w-full mx-auto gap-2 short:gap-1.5 vshort:gap-1 ${
                      effectiveVideoMode
                        ? 'car:col-span-7 lg:col-span-8'
                        : 'car:col-span-5 md:col-span-5 max-w-md'
                    }`
                : 'w-0 h-0 overflow-visible'
            }
          >
            {/* THANH CHUYỂN NHANH 1 CHẠM: 🎧 NHẠC ↔ 🎬 VIDEO YOUTUBE + ⛶ TOÀN MÀN HÌNH */}
            {isNowPlayingView && !isFullscreen && (
              <div className="shrink-0 w-full flex items-center justify-between gap-2">
                <div
                  role="tablist"
                  aria-label="Chuyển chế độ Nghe nhạc hoặc Xem Video YouTube"
                  className={`flex-1 grid grid-cols-2 p-1 rounded-2xl border ${theme.segTrack}`}
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={!effectiveVideoMode}
                    onClick={handleSwitchToMusicMode}
                    className={`min-h-[2.4rem] short:min-h-[2.1rem] px-3 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 ios-spring-fast active:scale-95 ${
                      !effectiveVideoMode ? theme.segActive : theme.segIdle
                    }`}
                  >
                    <Headphones className="w-4 h-4 shrink-0" />
                    <span className="truncate">Nghe nhạc</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={effectiveVideoMode}
                    onClick={handleSwitchToVideoMode}
                    className={`min-h-[2.4rem] short:min-h-[2.1rem] px-3 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 ios-spring-fast active:scale-95 ${
                      effectiveVideoMode
                        ? isLightTheme
                          ? 'bg-blue-600 text-white shadow'
                          : 'bg-sky-400 text-slate-950 shadow'
                        : theme.segIdle
                    }`}
                  >
                    <Film className="w-4 h-4 shrink-0" />
                    <span className="truncate">Video YT</span>
                  </button>
                </div>

                {effectiveVideoMode && (
                  <div className="relative shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowQualityMenu((prev) => !prev)}
                      aria-label="Chọn độ phân giải Video YouTube"
                      title="Chất lượng Video tự động theo mạng hoặc chọn thủ công tới 4K"
                      className={`min-h-[2.65rem] short:min-h-[2.35rem] px-3 rounded-2xl border text-xs font-black flex items-center gap-1 ios-spring-fast active:scale-95 ${theme.iconBtn}`}
                    >
                      <span className="tabular-nums">
                        {preferredVideoQuality === 'auto'
                          ? activeVideoHeight > 0
                            ? `Auto · ${formatVideoQualityLabel(activeVideoHeight)}`
                            : 'Auto'
                          : formatVideoQualityLabel(preferredVideoQuality)}
                      </span>
                      <ChevronDown className="w-3.5 h-3.5 opacity-75" />
                    </button>
                    {showQualityMenu && (
                      <div
                        className={`absolute right-0 top-[calc(100%+6px)] z-50 w-48 rounded-2xl border p-1.5 shadow-2xl ${
                          isLightTheme
                            ? 'bg-white border-slate-200 text-slate-900'
                            : 'bg-[#0f172a] border-white/15 text-white'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectVideoQuality('auto')}
                          className={`w-full px-3 py-2 rounded-xl text-left text-xs font-extrabold flex items-center justify-between ${
                            preferredVideoQuality === 'auto'
                              ? isLightTheme
                                ? 'bg-blue-600 text-white'
                                : 'bg-sky-400 text-slate-950'
                              : isLightTheme
                              ? 'hover:bg-slate-100'
                              : 'hover:bg-white/10'
                          }`}
                        >
                          <span>Tự động (theo mạng)</span>
                          {activeVideoHeight > 0 && (
                            <span className="opacity-80">{formatVideoQualityLabel(activeVideoHeight)}</span>
                          )}
                        </button>
                        {(videoQualityLevels.length > 0
                          ? videoQualityLevels
                          : [2160, 1440, 1080, 720, 480, 360].map((h, i) => ({
                              index: i,
                              height: h,
                              label: formatVideoQualityLabel(h),
                              bitrateKbps: 0,
                            }))
                        ).map((lvl) => {
                          const active = preferredVideoQuality === lvl.height;
                          return (
                            <button
                              key={lvl.height}
                              type="button"
                              onClick={() => handleSelectVideoQuality(lvl.height)}
                              className={`w-full px-3 py-2 rounded-xl text-left text-xs font-bold flex items-center justify-between ${
                                active
                                  ? isLightTheme
                                    ? 'bg-blue-600 text-white'
                                    : 'bg-sky-400 text-slate-950'
                                  : isLightTheme
                                  ? 'hover:bg-slate-100'
                                  : 'hover:bg-white/10'
                              }`}
                            >
                              <span>
                                {lvl.label}
                                {lvl.height >= 2160
                                  ? ' (Ultra HD)'
                                  : lvl.height >= 1440
                                  ? ' (QHD)'
                                  : lvl.height >= 1080
                                  ? ' (Full HD)'
                                  : ''}
                              </span>
                              {lvl.bitrateKbps > 0 && (
                                <span className="text-[10px] opacity-70 tabular-nums">
                                  {(lvl.bitrateKbps / 1000).toFixed(1)} Mbps
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => enterPureVideoFullscreen('nowPlaying')}
                  aria-label="Xem Video YouTube toàn màn hình nguyên màn"
                  title="Phóng to Video YouTube tràn kín 100% màn hình"
                  className={`min-h-[2.65rem] short:min-h-[2.35rem] px-3.5 rounded-2xl border text-xs sm:text-sm font-black flex items-center gap-1.5 shrink-0 ios-spring-fast active:scale-95 ${
                    effectiveVideoMode
                      ? isLightTheme
                        ? 'bg-blue-600 hover:bg-blue-700 border-blue-600 text-white shadow-md'
                        : 'bg-sky-400 hover:bg-sky-300 border-sky-300 text-slate-950 shadow-md'
                      : theme.iconBtn
                  }`}
                >
                  <Maximize2 className="w-4 h-4 shrink-0" />
                  <span className="hidden xs:inline">Toàn màn</span>
                </button>
              </div>
            )}

            {/* SÂN KHẤU MEDIA (container-type: size) */}
            <div
              className={
                isNowPlayingView
                  ? isFullscreen
                    ? 'fixed inset-0 carplay-safe-fixed w-screen h-[100dvh] bg-black overflow-hidden'
                    : 'media-stage relative h-48 xs:h-56 car:h-auto car:flex-1 car:min-h-0 w-full flex items-center justify-center'
                  : 'w-0 h-0 overflow-visible'
              }
            >
              {/* 1. ẢNH BÌA ALBUM VUÔNG + CỬ CHỈ VUỐT MÙ & CHẠM ĐÚP ❤️ (hiện cho chế độ Nghe nhạc YouTube) */}
              {isNowPlayingView && !effectiveVideoMode && (
                <div
                  onTouchStart={handleArtOrCardTouchStart}
                  onTouchEnd={(e) => handleArtTouchEnd(e, true)}
                  onClick={(e) => {
                    // Tránh bắn đúp nếu sự kiện vừa được xử lý qua TouchEvent (< 450ms)
                    if (Date.now() - lastTouchEndAtRef.current < 450) return;
                    if (e.detail === 2) {
                      if (singleTapTimerRef.current) {
                        window.clearTimeout(singleTapTimerRef.current);
                        singleTapTimerRef.current = null;
                      }
                      triggerDoubleTapHeart();
                    } else if (e.detail === 1) {
                      if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
                      singleTapTimerRef.current = window.setTimeout(() => {
                        singleTapTimerRef.current = null;
                        togglePlay();
                      }, 220);
                    }
                  }}
                  className={`car-art-fit relative rounded-2xl sm:rounded-3xl overflow-hidden shadow-[0_18px_50px_rgba(0,0,0,0.75)] border border-white/15 cursor-pointer ios-spring ${
                    isPlaying && !isBuffering ? 'scale-100' : 'scale-[0.94]'
                  }`}
                >
                  {streamData.thumbnailUrl ? (
                    <img
                      key={`art-${streamData.id}`}
                      src={streamData.thumbnailUrl}
                      alt={streamData.title}
                      className="w-full h-full object-cover animate-artwork-enter"
                    />
                  ) : (
                    <div className="w-full h-full bg-slate-900 flex items-center justify-center">
                      <Music className="w-12 h-12 text-sky-400/70" />
                    </div>
                  )}

                  {heartBurst && (
                    <div className="absolute inset-0 z-30 bg-black/25 flex items-center justify-center pointer-events-none">
                      <Heart className="w-16 h-16 text-rose-500 fill-rose-500 animate-ping" />
                    </div>
                  )}

                  {(isLoading || isBuffering) && (
                    <div className="absolute inset-0 bg-black/55 flex items-center justify-center pointer-events-none">
                      <Loader2 className="w-10 h-10 text-white animate-spin" />
                    </div>
                  )}

                  {!isPlaying && !isBuffering && !embedError && (
                    <div className="absolute inset-0 bg-black/35 flex flex-col items-center justify-center gap-1.5 p-3 text-center pointer-events-none">
                      <div className="w-14 h-14 rounded-full bg-white/95 text-black flex items-center justify-center shadow-2xl">
                        <Play className="w-7 h-7 fill-black ml-1" />
                      </div>
                      {!hasUnlockedAudio && (
                        <span className="px-2.5 py-1 rounded-full bg-black/75 border border-white/15 text-[11px] font-extrabold text-white shadow">
                          Chạm ảnh bìa để phát qua Note 8 HomeServer
                        </span>
                      )}
                    </div>
                  )}

                  <div className="absolute bottom-2 inset-x-2 flex items-center justify-between gap-1 pointer-events-none">
                    <span className="px-2 py-0.5 rounded-full bg-black/75 border border-white/10 text-[0.65rem] font-bold text-white/80 truncate">
                      Vuốt ⇄ • Đúp ❤️
                    </span>
                    {sponsorSegments.length > 0 && autoSkipEnabled && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/90 text-black text-[0.65rem] font-extrabold shrink-0">
                        Skip Intro ({sponsorSegments.length})
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* 2. VIDEO NATIVE HTML5 DUY NHẤT TỪ NOTE 8 HOMESERVER (720p H.264 + AAC HLS · 0% iframe · 0% quảng cáo · Full EQ 5 băng tần!) */}
              <div
                ref={videoStageWrapperRef}
                onClick={(e) => {
                  if (!showVideoInViewport && !showVideoInCockpit) return;
                  if (Date.now() - lastTouchEndAtRef.current < 450) return;
                  if (isFullscreen) {
                    setShowCinemaBar((prev) => {
                      const next = !prev;
                      if (next) {
                        setFsCornerExpanded(true);
                        armCinemaBarAutoHide();
                      } else {
                        armFsCornerAutoDim();
                      }
                      return next;
                    });
                    return;
                  }
                  if (e.detail === 2) {
                    if (singleTapTimerRef.current) {
                      window.clearTimeout(singleTapTimerRef.current);
                      singleTapTimerRef.current = null;
                    }
                    triggerDoubleTapHeart();
                  } else if (e.detail === 1) {
                    if (singleTapTimerRef.current) window.clearTimeout(singleTapTimerRef.current);
                    singleTapTimerRef.current = window.setTimeout(() => {
                      singleTapTimerRef.current = null;
                      togglePlay();
                    }, 220);
                  }
                }}
                className={
                  showVideoInViewport
                    ? isFullscreen
                      ? 'fixed inset-0 carplay-safe-fixed z-10 w-screen h-[100dvh] bg-black overflow-hidden cursor-pointer'
                      : 'car-video-fit relative overflow-hidden rounded-2xl sm:rounded-3xl bg-black border border-white/15 shadow-[0_18px_50px_rgba(0,0,0,0.75)] animate-artwork-enter cursor-pointer'
                    : showVideoInCockpit
                    ? `fixed z-20 overflow-hidden rounded-2xl bg-black border border-white/15 shadow-xl cursor-pointer ${
                        isDraggingCockpitSplit ? 'pointer-events-none' : 'pointer-events-auto'
                      }`
                    : 'fixed bottom-0 right-0 w-[2px] h-[2px] opacity-[0.01] pointer-events-none overflow-hidden'
                }
              >
                <video
                  ref={ytVideoRef}
                  crossOrigin="anonymous"
                  playsInline
                  preload="auto"
                  poster={streamData.thumbnailUrl}
                  className="w-full h-full object-contain bg-black block"
                  onPlaying={() => {
                    if (!ytVideoActiveRef.current) return;
                    attachAudioEq(ytVideoRef.current);
                    consecutiveErrorsRef.current = 0;
                    setHasUnlockedAudio(true);
                    setEmbedError(null);
                    setIsPlaying(true);
                    setIsBuffering(false);
                    setIsTvSessionActive(false);
                    setCockpitTvMode(false);
                    setCockpitNewsMode(false);
                    newsControllerRef.current?.pauseNews();
                  }}
                  onPause={() => {
                    if (!ytVideoActiveRef.current) return;
                    setIsPlaying(false);
                  }}
                  onWaiting={() => {
                    if (!ytVideoActiveRef.current) return;
                    const v = ytVideoRef.current;
                    if (v && v.readyState < 3) setIsBuffering(true);
                  }}
                  onCanPlay={() => {
                    if (!ytVideoActiveRef.current) return;
                    setIsBuffering(false);
                  }}
                  onTimeUpdate={() => {
                    if (!ytVideoActiveRef.current) return;
                    const v = ytVideoRef.current;
                    if (v) {
                      const cur = v.currentTime || 0;
                      if (!v.paused && (v.readyState >= 3 || cur > lastMediaProgressTimeRef.current + 0.05)) {
                        if (isBufferingRef.current) setIsBuffering(false);
                      }
                      lastMediaProgressTimeRef.current = cur;
                      handleMediaTimeTick(cur, v.duration);
                    }
                  }}
                  onLoadedMetadata={() => {
                    if (!ytVideoActiveRef.current) return;
                    const v = ytVideoRef.current;
                    if (v && isFinite(v.duration) && v.duration > 0) {
                      setDuration(v.duration);
                    }
                    if (v && v.videoHeight > 0) {
                      setActiveVideoHeight(v.videoHeight);
                    }
                  }}
                  onResize={() => {
                    if (!ytVideoActiveRef.current) return;
                    const v = ytVideoRef.current;
                    if (v && v.videoHeight > 0) {
                      setActiveVideoHeight(v.videoHeight);
                    }
                  }}
                  onEnded={() => {
                    if (!ytVideoActiveRef.current) return;
                    clearMixResumePosition(streamData.id);
                    setIsPlaying(false);
                    setIsBuffering(false);
                    if (repeatModeRef.current === 'one' && ytVideoRef.current) {
                      skippedKeysRef.current = new Set();
                      ytVideoRef.current.currentTime = 0;
                      ytVideoRef.current.play().catch(() => {});
                    } else {
                      onNextRef.current();
                    }
                  }}
                  onError={() => {
                    if (!ytVideoActiveRef.current || ytVideoHlsRef.current) return;
                    failActiveTrackRef.current?.('Luồng Video YouTube từ Note 8 gặp lỗi phát');
                  }}
                />
                {(showVideoInViewport || showVideoInCockpit) && !isPlaying && !isBuffering && !embedError && (
                  <div className="absolute inset-0 bg-black/35 flex items-center justify-center pointer-events-none">
                    <div className="w-14 h-14 rounded-full bg-white/95 text-black flex items-center justify-center shadow-2xl">
                      <Play className="w-7 h-7 fill-black ml-1" />
                    </div>
                  </div>
                )}
                {(showVideoInViewport || showVideoInCockpit) && (isLoading || isBuffering) && (
                  <div className="absolute inset-0 bg-black/60 flex items-center justify-center pointer-events-none">
                    <Loader2 className="w-10 h-10 text-white animate-spin" />
                  </div>
                )}
                {showVideoInCockpit && embedError && (
                  <div className="absolute inset-x-2 bottom-2 z-30 bg-amber-950/95 border border-amber-400/50 text-amber-100 px-2.5 py-1.5 rounded-xl text-[11px] font-bold flex items-center justify-between gap-2 shadow-xl">
                    <span className="truncate">{embedError}</span>
                    {hasNext && (
                      <button
                        type="button"
                        onClick={onNext}
                        className="px-2 py-1 rounded-lg bg-amber-400 text-black font-extrabold shrink-0 active:scale-95"
                      >
                        Bài kế
                      </button>
                    )}
                  </div>
                )}
              </div>

              {isNowPlayingView && embedError && (
                <div className="absolute inset-x-2 bottom-2 z-30 bg-amber-950/95 border border-amber-400/50 text-amber-100 px-3 py-2 rounded-2xl text-xs font-bold flex items-center justify-between gap-2 shadow-2xl">
                  <div className="flex items-center gap-2 min-w-0">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                    <span className="truncate">{embedError}</span>
                  </div>
                  {hasNext && (
                    <button
                      type="button"
                      onClick={onNext}
                      className="px-3 py-1.5 rounded-xl bg-amber-400 text-black font-extrabold shrink-0 active:scale-95"
                    >
                      Bài kế
                    </button>
                  )}
                </div>
              )}

              {isNowPlayingView && isFullscreen && (
                <div
                  className={`fixed top-2.5 right-2.5 z-[220] flex items-center gap-1.5 transition-opacity duration-500 ${
                    fsCornerExpanded || showCinemaBar
                      ? 'opacity-100'
                      : 'opacity-25 hover:opacity-100 focus-within:opacity-100'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setShowCinemaBar((prev) => {
                        const next = !prev;
                        if (next) {
                          setFsCornerExpanded(true);
                          armCinemaBarAutoHide();
                        } else {
                          armFsCornerAutoDim();
                        }
                        return next;
                      });
                    }}
                    aria-label={showCinemaBar ? 'Ẩn thanh điều khiển' : 'Hiện thanh điều khiển'}
                    title={showCinemaBar ? 'Ẩn điều khiển' : 'Hiện thanh tua & chuyển bài'}
                    className={`${
                      fsCornerExpanded || showCinemaBar
                        ? 'min-h-[38px] px-3 rounded-full gap-1.5'
                        : 'w-9 h-9 rounded-full justify-center'
                    } bg-black/80 hover:bg-black/90 border border-white/25 text-white text-xs font-extrabold flex items-center shadow-xl active:scale-95 transition-all`}
                  >
                    <SlidersHorizontal className="w-4 h-4 shrink-0" />
                    {(fsCornerExpanded || showCinemaBar) && (
                      <span>{showCinemaBar ? 'Ẩn' : 'Điều khiển'}</span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={exitPureVideoFullscreen}
                    aria-label="Thoát toàn màn hình Video"
                    title="Thoát toàn màn hình (Esc)"
                    className={`${
                      fsCornerExpanded || showCinemaBar
                        ? 'min-h-[38px] px-3.5 rounded-full gap-1.5 bg-rose-600/95 hover:bg-rose-500 border-rose-300/40'
                        : 'w-9 h-9 rounded-full justify-center bg-black/80 hover:bg-rose-600 border-white/25'
                    } border text-white text-xs font-extrabold flex items-center shadow-xl active:scale-95 transition-all`}
                  >
                    <Minimize2 className="w-4 h-4 shrink-0" />
                    {(fsCornerExpanded || showCinemaBar) && <span>Thoát</span>}
                  </button>
                </div>
              )}
            </div>

            {/* BẢNG ĐIỀU KHIỂN PHÍA DƯỚI (Khi Toàn màn hình -> NỔI TRONG SUỐT ĐÈ NHẸ ĐÁY, KHÔNG THU NHỎ VIDEO!) */}
            {isNowPlayingView && (!isFullscreen || showCinemaBar) && (
              <div
                onPointerDown={isFullscreen ? armCinemaBarAutoHide : undefined}
                onTouchStart={isFullscreen ? armCinemaBarAutoHide : undefined}
                className={
                  isFullscreen
                    ? 'fixed bottom-0 right-0 carplay-safe-fixed z-[220] bg-gradient-to-t from-black/95 via-black/82 to-transparent pt-7 pb-3 px-4 flex flex-col gap-1 animate-ios-mini-up'
                    : 'shrink-0 w-full flex flex-col gap-1 short:gap-0.5'
                }
              >
                {/* Tiêu đề bài hát + Cụm nút thông minh (Auto-Mix ⚡, Auto-Skip ⏭️, Playlist ➕, Tim ❤️, Phóng to ⛶) */}
                <div className="w-full flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <h2
                      className={`text-base sm:text-lg lg:text-xl short:text-sm vshort:text-xs font-extrabold truncate tracking-tight ${npTheme.text}`}
                    >
                      {streamData.title}
                    </h2>
                    <p
                      className={`text-xs sm:text-sm short:text-[11px] font-semibold truncate ${npTheme.textSub}`}
                    >
                      {streamData.uploader}
                    </p>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {/* Upgrade #5: Đài phát Auto-Mix tương tự bài này */}
                    <button
                      type="button"
                      onClick={() => {
                        onStartAutoMix();
                        if (!isVideoMode) setMusicRightTab('queue');
                      }}
                      disabled={isLoadingMix}
                      aria-label="Phát đài nhạc tương tự bài này"
                      title="Phát liên hoàn các bài tương tự bài này (Auto-Mix)"
                      className={`h-9 short:h-8 px-2.5 rounded-full border text-[11px] font-extrabold flex items-center gap-1 ios-spring-fast active:scale-90 ${
                        isMixActive
                          ? 'bg-amber-400 text-slate-950 border-amber-400 shadow'
                          : npLight
                          ? 'bg-amber-50 hover:bg-amber-100 border-amber-300 text-amber-800'
                          : 'bg-white/10 hover:bg-white/20 border-white/15 text-amber-200'
                      }`}
                    >
                      {isLoadingMix ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Zap className="w-3.5 h-3.5 fill-current" />
                      )}
                      <span className="hidden xs:inline">Mix</span>
                    </button>

                    {/* Upgrade #1: Nút bật/tắt tự bỏ qua dạo đầu MV & SponsorBlock */}
                    <button
                      type="button"
                      onClick={() => {
                        onToggleAutoSkip();
                        showToast(
                          autoSkipEnabled
                            ? 'Đã tắt tự bỏ qua dạo đầu MV'
                            : '⏭️ Đã bật Tự bỏ qua dạo đầu MV & Quảng cáo'
                        );
                      }}
                      aria-label="Bật hoặc tắt tự bỏ qua đoạn dạo đầu MV"
                      title={
                        autoSkipEnabled
                          ? 'Đang bật Tự bỏ qua dạo đầu MV / Quảng cáo'
                          : 'Đang tắt Tự bỏ qua dạo đầu MV'
                      }
                      className={`w-9 h-9 short:w-8 short:h-8 rounded-full border flex items-center justify-center ios-spring-fast active:scale-90 ${
                        autoSkipEnabled
                          ? npLight
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                            : 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                          : npTheme.iconBtn
                      }`}
                    >
                      <FastForward className="w-4 h-4" />
                    </button>

                    {/* Upgrade #2: Lưu vào Playlist riêng */}
                    <button
                      type="button"
                      onClick={() => onOpenSyncModal('addTrack')}
                      aria-label="Lưu bài hát vào Playlist riêng"
                      title="Lưu vào Playlist"
                      className={`w-9 h-9 short:w-8 short:h-8 rounded-full border flex items-center justify-center ios-spring-fast active:scale-90 ${npTheme.iconBtn}`}
                    >
                      <FolderPlus className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={onToggleFavorite}
                      aria-label={isFavorite ? 'Bỏ lưu yêu thích' : 'Lưu vào yêu thích'}
                      title="Yêu thích"
                      className={`w-9 h-9 short:w-8 short:h-8 rounded-full flex items-center justify-center border ios-spring-fast active:scale-90 ${
                        isFavorite
                          ? npLight
                            ? 'bg-rose-50 border-rose-300 text-rose-600'
                            : 'bg-rose-500/25 border-rose-400/50 text-rose-400'
                          : npTheme.iconBtn
                      }`}
                    >
                      <Heart
                        className={`w-4 h-4 ${
                          isFavorite ? (npLight ? 'fill-rose-600' : 'fill-rose-400') : ''
                        }`}
                      />
                    </button>

                    {isFullscreen && (
                      <button
                        type="button"
                        onClick={handleSwitchToMusicMode}
                        aria-label="Chuyển về chế độ nghe nhạc"
                        title="Về chế độ Nghe nhạc & Lời bài hát"
                        className="h-9 short:h-8 px-2.5 rounded-full border border-white/20 bg-white/15 hover:bg-white/25 text-white text-xs font-extrabold flex items-center gap-1 ios-spring-fast active:scale-90"
                      >
                        <Headphones className="w-3.5 h-3.5" />
                        <span className="hidden xs:inline">Nhạc</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={toggleFullscreen}
                      aria-label={isFullscreen ? 'Thu nhỏ khung hình' : 'Xem Video toàn màn hình nguyên màn'}
                      title={isFullscreen ? 'Thoát toàn màn hình' : 'Xem Video tràn kín toàn màn hình'}
                      className={`w-9 h-9 short:w-8 short:h-8 rounded-full flex items-center justify-center border ios-spring-fast active:scale-90 ${npTheme.iconBtn}`}
                    >
                      {isFullscreen ? (
                        <Minimize2 className="w-4 h-4" />
                      ) : (
                        <Maximize2 className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Thanh Tua Cảm Ứng Dày */}
                <div className="w-full">
                  <input
                    type="range"
                    aria-label="Thanh tiến trình bài hát"
                    min={0}
                    max={safeDuration || 100}
                    step={1}
                    value={Math.min(displayedTime, safeDuration || 100)}
                    style={{ '--progress': `${progressPercent}%` } as React.CSSProperties}
                    onPointerDown={() => {
                      isMainScrubbingRef.current = true;
                      setDragTime(currentTime);
                    }}
                    onChange={(e) => setDragTime(parseFloat(e.target.value))}
                    onPointerUp={(e) => {
                      if (!isMainScrubbingRef.current) return;
                      isMainScrubbingRef.current = false;
                      const val = parseFloat((e.target as HTMLInputElement).value);
                      setDragTime(null);
                      handleSeekTo(val);
                    }}
                    onPointerCancel={(e) => {
                      if (!isMainScrubbingRef.current) return;
                      isMainScrubbingRef.current = false;
                      const val = parseFloat((e.target as HTMLInputElement).value);
                      setDragTime(null);
                      handleSeekTo(val);
                    }}
                    onKeyUp={() => {
                      if (dragTime !== null) {
                        isMainScrubbingRef.current = false;
                        const finalVal = dragTime;
                        setDragTime(null);
                        handleSeekTo(finalVal);
                      }
                    }}
                    className={npTheme.scrubber}
                  />
                  <div
                    className={`flex justify-between text-[11px] font-mono font-bold -mt-1.5 px-0.5 ${npTheme.textMuted}`}
                  >
                    <span>{formatSeconds(displayedTime)}</span>
                    <span>
                      {safeDuration > 0 ? `-${formatSeconds(remainingTime)}` : 'LIVE / AUTO'}
                    </span>
                  </div>
                </div>

                {/* Cụm Nút Điều Khiển Lớn Chuẩn Ô Tô */}
                <div
                  className={`w-full flex items-center justify-between px-1 mx-auto ${
                    isVideoMode ? 'max-w-lg' : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={onToggleShuffle}
                    aria-label="Phát ngẫu nhiên"
                    className={`w-10 h-10 short:w-9 short:h-9 rounded-full flex items-center justify-center ios-spring-fast active:scale-90 ${
                      isShuffle
                        ? npLight
                          ? 'bg-rose-100 border border-rose-300 text-rose-700'
                          : 'bg-rose-500/30 border border-rose-400/50 text-rose-200'
                        : npLight
                        ? 'text-slate-500 hover:text-slate-950 hover:bg-slate-200/70'
                        : 'text-white/55 hover:text-white hover:bg-white/10'
                    }`}
                  >
                    <Shuffle className="w-4 h-4 sm:w-5 sm:h-5" />
                  </button>

                  <button
                    type="button"
                    onClick={onPrev}
                    disabled={!hasPrev}
                    aria-label="Bài trước đó"
                    className={`w-11 h-11 sm:w-12 sm:h-12 short:w-10 short:h-10 rounded-full flex items-center justify-center disabled:opacity-30 ios-spring-fast active:scale-90 ${
                      npLight
                        ? 'text-slate-900 hover:bg-slate-200/80'
                        : 'text-white hover:bg-white/10'
                    }`}
                  >
                    <SkipBack className="w-6 h-6 short:w-5 short:h-5 fill-current" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSeekRelative(-10)}
                    aria-label="Tua lùi 10 giây"
                    className={`w-10 h-10 short:w-9 short:h-9 rounded-full flex flex-col items-center justify-center ios-spring-fast active:scale-90 ${
                      npLight
                        ? 'text-slate-700 hover:text-slate-950 hover:bg-slate-200/80'
                        : 'text-white/80 hover:text-white hover:bg-white/10'
                    }`}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span className="text-[9px] font-extrabold leading-none mt-0.5">-10s</span>
                  </button>

                  <button
                    type="button"
                    onClick={togglePlay}
                    aria-label={isPlaying ? 'Tạm dừng' : 'Phát'}
                    className={`w-14 h-14 sm:w-16 sm:h-16 short:w-12 short:h-12 rounded-full flex items-center justify-center ios-spring-fast active:scale-90 ${npTheme.primaryCta}`}
                  >
                    {isBuffering || isLoading ? (
                      <Loader2 className="w-6 h-6 sm:w-7 sm:h-7 short:w-5 short:h-5 animate-spin" />
                    ) : isPlaying ? (
                      <Pause
                        className={`w-6 h-6 sm:w-7 sm:h-7 short:w-5 short:h-5 ${npTheme.primaryCtaIcon}`}
                      />
                    ) : (
                      <Play
                        className={`w-6 h-6 sm:w-7 sm:h-7 short:w-5 short:h-5 ml-0.5 ${npTheme.primaryCtaIcon}`}
                      />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSeekRelative(10)}
                    aria-label="Tua tới 10 giây"
                    className={`w-10 h-10 short:w-9 short:h-9 rounded-full flex flex-col items-center justify-center ios-spring-fast active:scale-90 ${
                      npLight
                        ? 'text-slate-700 hover:text-slate-950 hover:bg-slate-200/80'
                        : 'text-white/80 hover:text-white hover:bg-white/10'
                    }`}
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    <span className="text-[9px] font-extrabold leading-none mt-0.5">+10s</span>
                  </button>

                  <button
                    type="button"
                    onClick={onNext}
                    disabled={!hasNext}
                    aria-label="Bài tiếp theo"
                    className={`w-11 h-11 sm:w-12 sm:h-12 short:w-10 short:h-10 rounded-full flex items-center justify-center disabled:opacity-30 ios-spring-fast active:scale-90 ${
                      npLight
                        ? 'text-slate-900 hover:bg-slate-200/80'
                        : 'text-white hover:bg-white/10'
                    }`}
                  >
                    <SkipForward className="w-6 h-6 short:w-5 short:h-5 fill-current" />
                  </button>

                  <button
                    type="button"
                    onClick={onToggleRepeat}
                    aria-label={`Chế độ lặp: ${repeatMode}`}
                    className={`w-10 h-10 short:w-9 short:h-9 rounded-full flex items-center justify-center ios-spring-fast active:scale-90 ${
                      repeatMode !== 'off'
                        ? npLight
                          ? 'bg-slate-200 border border-slate-300 text-slate-950'
                          : 'bg-white/20 border border-white/25 text-white'
                        : npLight
                        ? 'text-slate-500 hover:text-slate-950 hover:bg-slate-200/70'
                        : 'text-white/55 hover:text-white hover:bg-white/10'
                    }`}
                  >
                    {repeatMode === 'one' ? (
                      <Repeat1
                        className={`w-4 h-4 sm:w-5 sm:h-5 ${
                          npLight ? 'text-rose-600' : 'text-rose-300'
                        }`}
                      />
                    ) : (
                      <Repeat className="w-4 h-4 sm:w-5 sm:h-5" />
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* CỘT PHẢI: Lời bài hát / Danh sách phát tiếp theo / Chủ đề */}
          {isNowPlayingView && !isFullscreen && (
            <div
              className={`flex flex-col min-h-[260px] car:min-h-0 car:h-full max-h-full rounded-2xl sm:rounded-3xl border overflow-hidden ${theme.card} ${
                effectiveVideoMode ? 'car:col-span-5 lg:col-span-4' : 'car:col-span-7 md:col-span-7'
              }`}
            >
              <div
                className={`flex items-center justify-between gap-2 px-3 py-2 short:py-1.5 border-b shrink-0 ${theme.divider}`}
              >
                {!effectiveVideoMode ? (
                  <div className={`grid grid-cols-3 p-1 rounded-full border w-full ${theme.segTrack}`}>
                    <button
                      type="button"
                      onClick={() => setMusicRightTab('lyrics')}
                      className={`flex items-center justify-center gap-1 min-h-[36px] short:min-h-[32px] px-2 rounded-full text-xs font-extrabold ios-spring-fast ${
                        musicRightTab === 'lyrics' ? theme.segActive : theme.segIdle
                      }`}
                    >
                      <Quote className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Lời nhạc</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMusicRightTab('queue')}
                      className={`flex items-center justify-center gap-1 min-h-[36px] short:min-h-[32px] px-2 rounded-full text-xs font-extrabold ios-spring-fast ${
                        musicRightTab === 'queue' ? theme.segActive : theme.segIdle
                      }`}
                    >
                      {isMixActive ? (
                        <Zap className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      ) : (
                        <ListMusic className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span className="truncate">
                        {isMixActive ? `Mix (${playbackQueue.length})` : `Tiếp (${playbackQueue.length})`}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMusicRightTab('categories')}
                      className={`flex items-center justify-center gap-1 min-h-[36px] short:min-h-[32px] px-2 rounded-full text-xs font-extrabold ios-spring-fast ${
                        musicRightTab === 'categories' ? theme.segActive : theme.segIdle
                      }`}
                    >
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Chủ đề</span>
                    </button>
                  </div>
                ) : (
                  <div className={`grid grid-cols-2 p-1 rounded-full border w-full ${theme.segTrack}`}>
                    <button
                      type="button"
                      onClick={() => setVideoRightTab('queue')}
                      className={`flex items-center justify-center gap-1.5 min-h-[36px] short:min-h-[32px] px-3 rounded-full text-xs font-extrabold ios-spring-fast ${
                        videoRightTab === 'queue' ? theme.segActive : theme.segIdle
                      }`}
                    >
                      <ListMusic className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Tiếp theo ({playbackQueue.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setVideoRightTab('categories')}
                      className={`flex items-center justify-center gap-1.5 min-h-[36px] short:min-h-[32px] px-3 rounded-full text-xs font-extrabold ios-spring-fast ${
                        videoRightTab === 'categories' ? theme.segActive : theme.segIdle
                      }`}
                    >
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Chủ đề</span>
                    </button>
                  </div>
                )}
              </div>

              {!effectiveVideoMode && musicRightTab === 'lyrics' ? (
                <div
                  ref={lyricsContainerRef}
                  key={`lyrics-${streamData.id}`}
                  className="relative flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-5 short:py-3.5 no-scrollbar space-y-4 short:space-y-3 animate-ios-browse-in"
                >
                  {isLoadingLyrics ? (
                    <div className={`h-full flex flex-col items-center justify-center gap-2.5 ${theme.textSub}`}>
                      <Loader2 className="w-7 h-7 animate-spin" />
                      <p className="text-xs sm:text-sm font-semibold">Đang tải lời bài hát...</p>
                    </div>
                  ) : lyricsData && lyricsData.lines.length > 0 ? (
                    <>
                      <div className={`flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold pb-1.5 ${theme.textMuted}`}>
                        <span>
                          {lyricsData.isSynced
                            ? 'Chạm vào câu hát bất kỳ để tua nhanh'
                            : 'Lời bài hát tiêu chuẩn'}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="px-2 py-0.5 rounded-full bg-white/10 border border-white/10 text-[0.68rem] font-extrabold">
                            {lyricsData.source}
                          </span>
                          {!lyricsData.source.startsWith('YouTube') && (
                            <button
                              type="button"
                              onClick={() => loadLyricsForCurrentTrack('youtube', true)}
                              className={`px-2 py-0.5 rounded-full border text-[0.68rem] font-extrabold active:scale-95 transition ${theme.iconBtn}`}
                            >
                              Dùng CC YouTube
                            </button>
                          )}
                          {lyricsData.source.startsWith('YouTube') && (
                            <button
                              type="button"
                              onClick={() => loadLyricsForCurrentTrack('lrclib', false)}
                              className={`px-2 py-0.5 rounded-full border text-[0.68rem] font-extrabold active:scale-95 transition ${theme.iconBtn}`}
                            >
                              Thử LRCLIB
                            </button>
                          )}
                        </div>
                      </div>
                      {lyricsData.lines.map((line, i) => {
                        if (!lyricsData.isSynced) {
                          return (
                            <p
                              key={i}
                              className={`text-base sm:text-lg short:text-sm font-bold leading-relaxed ${theme.text}`}
                            >
                              {line.text}
                            </p>
                          );
                        }

                        const isActive = i === activeLyricIndex;
                        const isPast = activeLyricIndex > i;
                        return (
                          <button
                            key={i}
                            ref={isActive ? activeLyricRef : null}
                            type="button"
                            onClick={() => {
                              if (line.time >= 0) handleSeekTo(line.time);
                            }}
                            className={`block w-full text-left font-extrabold tracking-tight ios-lyric-ease origin-left py-0.5 ${
                              isActive
                                ? `text-xl sm:text-2xl short:text-lg scale-[1.02] ${
                                    isLightTheme ? 'text-blue-700' : 'text-white'
                                  }`
                                : isPast
                                ? `text-base sm:text-lg short:text-sm ${
                                    isLightTheme
                                      ? 'text-slate-400 hover:text-slate-700'
                                      : 'text-white/30 hover:text-white/75'
                                  }`
                                : `text-base sm:text-lg short:text-sm ${
                                    isLightTheme
                                      ? 'text-slate-600 hover:text-slate-950'
                                      : 'text-white/55 hover:text-white/90'
                                  }`
                            }`}
                          >
                            {line.text}
                          </button>
                        );
                      })}
                    </>
                  ) : (
                    <div className="h-full flex flex-col items-center justify-center text-center gap-3 px-3">
                      <Quote className={`w-10 h-10 ${theme.textDim}`} />
                      <div>
                        <p className={`text-sm sm:text-base font-bold ${theme.text}`}>
                          Chưa tách được lời văn bản cho bài này
                        </p>
                        <p className={`text-xs mt-1 max-w-sm ${theme.textMuted}`}>
                          Nếu video YouTube chạy chữ cứng trong hình (không có nút phụ đề CC), hãy chuyển sang tab Video YT để xem trực tiếp lời trong video.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => loadLyricsForCurrentTrack('youtube', true)}
                          className={`min-h-[40px] px-4 rounded-full border text-xs sm:text-sm font-extrabold transition active:scale-95 ${theme.iconBtn}`}
                        >
                          Thử tách lại CC YouTube
                        </button>
                        <button
                          type="button"
                          onClick={handleSwitchToVideoMode}
                          className={`min-h-[40px] px-4 rounded-full text-xs sm:text-sm font-extrabold transition active:scale-95 ${
                            isLightTheme
                              ? 'bg-blue-600 text-white shadow'
                              : 'bg-sky-400 text-slate-950 shadow'
                          }`}
                        >
                          Mở Video YT xem lời
                        </button>
                        <button
                          type="button"
                          onClick={() => setMusicRightTab('queue')}
                          className={`min-h-[40px] px-4 rounded-full border text-xs sm:text-sm font-bold transition active:scale-95 ${theme.iconBtn}`}
                        >
                          Tiếp theo ({playbackQueue.length})
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (!effectiveVideoMode && musicRightTab === 'categories') ||
                (effectiveVideoMode && videoRightTab === 'categories') ? (
                <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2 no-scrollbar animate-ios-browse-in">
                  {MEDIA_CATEGORIES.map((cat) => {
                    const isSelected = selectedCategory === cat.id && queueSource === 'explore';
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => {
                          onSelectCategory(cat.id, cat.query);
                          if (isVideoMode) setVideoRightTab('queue');
                          else setMusicRightTab('queue');
                        }}
                        className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-left text-sm font-bold flex items-center justify-between ios-spring-fast active:scale-98 border ${
                          isSelected ? theme.chipActive : `${theme.itemIdle} ${theme.text}`
                        }`}
                      >
                        <span>{cat.label}</span>
                        {isSelected && <span className="text-xs font-extrabold">Đang nghe</span>}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="flex-1 min-h-0 overflow-y-auto px-2.5 sm:px-3 py-2 space-y-1.5 no-scrollbar animate-ios-browse-in">
                  {playbackQueue.map((item, idx) => {
                    const isCurrent = (currentVideoId || streamData.id) === item.id;
                    return (
                      <button
                        key={`${item.id}-${idx}`}
                        type="button"
                        onClick={() => onSelectQueueVideo(item)}
                        className={`w-full text-left flex items-center gap-2.5 p-2 rounded-xl border ios-spring-fast active:scale-99 ${
                          isCurrent
                            ? theme.itemActive
                            : isLightTheme
                            ? 'hover:bg-slate-100 border-transparent'
                            : 'hover:bg-white/10 border-transparent'
                        }`}
                      >
                        <div className="w-5 text-center shrink-0">
                          {isCurrent ? (
                            <div className="flex items-end justify-center gap-0.5 h-3.5">
                              <span
                                className={`w-1 rounded-full h-full ${
                                  isPlaying ? 'animate-bounce' : ''
                                } ${
                                  isVideoMode
                                    ? isLightTheme
                                      ? 'bg-blue-600'
                                      : 'bg-sky-400'
                                    : isLightTheme
                                    ? 'bg-rose-600'
                                    : 'bg-rose-400'
                                }`}
                              />
                              <span
                                className={`w-1 rounded-full h-3/5 ${
                                  isPlaying ? 'animate-bounce' : ''
                                } ${
                                  isVideoMode
                                    ? isLightTheme
                                      ? 'bg-blue-600'
                                      : 'bg-sky-400'
                                    : isLightTheme
                                    ? 'bg-rose-600'
                                    : 'bg-rose-400'
                                }`}
                                style={{ animationDelay: '150ms' }}
                              />
                              <span
                                className={`w-1 rounded-full h-4/5 ${
                                  isPlaying ? 'animate-bounce' : ''
                                } ${
                                  isVideoMode
                                    ? isLightTheme
                                      ? 'bg-blue-600'
                                      : 'bg-sky-400'
                                    : isLightTheme
                                    ? 'bg-rose-600'
                                    : 'bg-rose-400'
                                }`}
                                style={{ animationDelay: '300ms' }}
                              />
                            </div>
                          ) : (
                            <span className={`text-xs font-mono font-bold ${theme.textMuted}`}>
                              {idx + 1 < 10 ? `0${idx + 1}` : idx + 1}
                            </span>
                          )}
                        </div>
                        <img
                          src={item.thumbnail}
                          alt={item.title}
                          loading="lazy"
                          className={`${
                            isVideoMode ? 'w-18 aspect-video' : 'w-11 h-11 short:w-10 short:h-10'
                          } rounded-lg object-cover shrink-0 border ${
                            isLightTheme ? 'border-slate-300' : 'border-white/10'
                          } bg-black`}
                        />
                        <div className="min-w-0 flex-1">
                          <h4 className={`text-xs sm:text-sm font-bold line-clamp-1 ${theme.text}`}>
                            {item.title}
                          </h4>
                          <p className={`text-[11px] truncate mt-0.5 ${theme.textSub}`}>
                            {item.uploaderName}
                          </p>
                        </div>
                        {item.durationText && (
                          <span className={`text-[11px] font-mono font-bold shrink-0 pr-0.5 ${theme.textMuted}`}>
                            {item.durationText}
                          </span>
                        )}
                      </button>
                    );
                  })}

                  {queueSource === 'explore' && hasMoreExplore && (
                    <button
                      type="button"
                      onClick={onLoadMoreExplore}
                      disabled={isLoadingMoreExplore}
                      className={`w-full min-h-[44px] py-2.5 mt-1 rounded-xl text-xs font-bold border flex items-center justify-center gap-2 transition disabled:opacity-50 ${theme.iconBtn}`}
                    >
                      {isLoadingMoreExplore ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                      <span>Tải thêm {isVideoMode ? 'video' : 'bài hát'}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* -------------------------------------------------------------------
            B. MÀN HÌNH COCKPIT HUD LÁI XE VF5 (Giữ sống sau lần mở đầu để không mất lộ trình dẫn đường khi đổi tab!)
           ------------------------------------------------------------------- */}
        {hasMountedCockpit && (
          <CockpitView
            isVisible={isCockpitView}
            isVideoMode={isVideoMode}
            onToggleViewMode={handleToggleCockpitViewMode}
            onVideoSlotRectChange={handleCockpitVideoSlotRectChange}
            onDraggingSplitChange={setIsDraggingCockpitSplit}
            streamData={streamData}
            isLoadingTrack={isLoading}
            isMusicOffline={isMusicOffline}
            onRetryInitialMusic={onRetryInitialMusic}
            isPlaying={isPlaying}
            isBuffering={isBuffering}
            displayedTime={displayedTime}
            safeDuration={safeDuration}
            progressPercent={progressPercent}
            remainingTime={remainingTime}
            clockTime={clockTime}
            telemetry={telemetry}
            lyricsData={lyricsData}
            activeLyricIndex={activeLyricIndex}
            isFavorite={isFavorite}
            onToggleFavorite={onToggleFavorite}
            onOpenAddPlaylist={handleOpenAddPlaylistModal}
            isMixActive={isMixActive}
            isLoadingMix={isLoadingMix}
            onStartAutoMix={onStartAutoMix}
            isShuffle={isShuffle}
            onToggleShuffle={onToggleShuffle}
            repeatMode={repeatMode}
            onToggleRepeat={onToggleRepeat}
            hasNext={hasNext}
            hasPrev={hasPrev}
            onNext={onNext}
            onPrev={onPrev}
            onTogglePlay={togglePlay}
            onScrubStart={handleCockpitScrubStart}
            onScrubMove={handleCockpitScrubMove}
            onScrubCommit={handleCockpitScrubCommit}
            gestureHandlers={cockpitGestureHandlers}
            heartBurst={heartBurst}
            savedPlaces={savedPlaces}
            onSavePlace={onSavePlace}
            onRemoveSavedPlace={onRemoveSavedPlace}
            syncCode={syncCode}
            incomingNavTarget={incomingNavTarget}
            onConsumeIncomingNav={onConsumeIncomingNav}
            onActiveNavChange={setActiveNavSummary}
            onNotifyToast={showToast}
            mapTheme={mapTheme}
            onChangeMapTheme={onChangeMapTheme}
            isLightTheme={isLightTheme}
            tv={tvController}
            cockpitTvMode={cockpitTvMode}
            onChangeCockpitTvMode={handleChangeCockpitTvMode}
            onTvSlotRectChange={handleCockpitTvSlotRectChange}
            onPauseMusic={pauseAllMusicForTv}
            onOpenFullTv={handleOpenFullTv}
            news={newsController}
            cockpitNewsMode={cockpitNewsMode}
            onChangeCockpitNewsMode={handleChangeCockpitNewsMode}
            onOpenFullNews={handleOpenFullNews}
            onOpenFullVideo={handleOpenFullVideo}
            uiScale={uiScale}
            onChangeUiScale={onChangeUiScale}
            batterySoc={batterySoc}
            kmPerPct={kmPerPct}
            onOpenVf5Tools={handleOpenVf5Tools}
            onQuickPinCamera={() => handleAddCustomHazard('camera', 'Camera phạt nguội')}
            onQuickPinNoStopping={() => handleAddCustomHazard('no_stopping', 'Cấm dừng & đỗ (P.130)')}
            externalNavControlsRef={cockpitNavControlsRef}
          />
        )}

        {/* -------------------------------------------------------------------
            B2. MÀN HÌNH TRUYỀN HÌNH & RADIO TRỰC TIẾP M3U8 (Lazy-loaded giảm ~35% JS ban đầu!)
           ------------------------------------------------------------------- */}
        {isTvView && (
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center gap-2 text-sm font-bold opacity-70">
                <Loader2 className="w-5 h-5 animate-spin text-sky-400" />
                <span>Đang mở TV Live...</span>
              </div>
            }
          >
            <LazyTvLiveView
              tv={tvController}
              onPauseMusic={pauseAllMusicForTv}
              onNotifyToast={showToast}
              onTvSlotRectChange={handleTvPageSlotRectChange}
              isLightTheme={isLightTheme}
              isFullscreen={isTvPageFullscreen}
              onToggleFullscreen={handleToggleTvFullscreen}
            />
          </Suspense>
        )}

        {/* -------------------------------------------------------------------
            B3. MÀN HÌNH ĐỌC BÁO & BÁO AUDIO TỪ BÁO MỚI (Lazy-loaded!)
           ------------------------------------------------------------------- */}
        {isNewsView && (
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center gap-2 text-sm font-bold opacity-70">
                <Loader2 className="w-5 h-5 animate-spin text-amber-400" />
                <span>Đang mở Báo Audio...</span>
              </div>
            }
          >
            <LazyNewsAudioView
              news={newsController}
              isLightTheme={isLightTheme}
              onOpenCockpitWithNews={handleOpenCockpitWithNews}
            />
          </Suspense>
        )}

        {/* -------------------------------------------------------------------
            B4. RẠP PHIM 4 NGUỒN SẠCH QC (Lazy-loaded + Tìm gộp 4 nguồn + Đồng bộ Mã Xe + Khóa hình an toàn!)
           ------------------------------------------------------------------- */}
        {isMoviesView && (
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center gap-2 text-sm font-bold opacity-70">
                <Loader2 className="w-5 h-5 animate-spin text-violet-400" />
                <span>Đang mở Rạp Phim 5 nguồn...</span>
              </div>
            }
          >
            <LazyMoviesView
              isLightTheme={isLightTheme}
              onPauseOtherAudio={pauseAllOtherAudioForMovies}
              onNotifyToast={showToast}
              syncCode={syncCode}
              syncPullNonce={syncPullNonce}
              moviePreferDub={moviePreferDub}
              hideAdultContent={hideAdultContent}
              drivingVideoLock={drivingVideoLock}
              currentSpeedKmh={telemetry.speedKmh}
              externalCommand={movieCommand}
            />
          </Suspense>
        )}

        {/* -------------------------------------------------------------------
            B5. BÓNG ĐÁ TRỰC TIẾP 4 NGUỒN BLV TIẾNG VIỆT (Cola / Xôi Chè / Gà Vàng / Xôi Lạc)
           ------------------------------------------------------------------- */}
        {isFootballView && (
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center gap-2 text-sm font-bold opacity-70">
                <Loader2 className="w-5 h-5 animate-spin text-emerald-400" />
                <span>Đang mở Bóng Đá Trực Tiếp...</span>
              </div>
            }
          >
            <LazyFootballView
              isLightTheme={isLightTheme}
              onPauseOtherAudio={pauseAllOtherAudioForMovies}
              onNotifyToast={showToast}
              drivingVideoLock={drivingVideoLock}
              currentSpeedKmh={telemetry.speedKmh}
              externalCommand={footballCommand}
            />
          </Suspense>
        )}

        {/* -------------------------------------------------------------------
            C. MÀN HÌNH KHÁM PHÁ / PLAYLIST ĐỒNG BỘ / LỊCH SỬ + MINI PLAYER
           ------------------------------------------------------------------- */}
        {!isNowPlayingView &&
          !isCockpitView &&
          !isTvView &&
          !isFootballView &&
          !isNewsView &&
          !isMoviesView && (
          <div
            key={`browse-${railSection}-${viewMode}-${selectedPlaylistId}`}
            className="flex-1 flex flex-col min-h-0 max-w-[1920px] mx-auto w-full animate-ios-browse-in"
          >
            {/* Header trang */}
            <div className="flex items-center justify-between gap-2 mb-2 shrink-0">
              <div className="min-w-0">
                <h2
                  className={`text-lg sm:text-xl font-black tracking-tight truncate ${theme.text}`}
                >
                  {railSection === 'favorites'
                    ? 'Playlist & Đồng bộ VF5'
                    : railSection === 'history'
                    ? 'Lịch sử vừa phát'
                    : searchQuery && !selectedCategory
                    ? `Kết quả: "${searchQuery}"`
                    : isVideoMode
                    ? 'Khám phá Video'
                    : 'Khám phá Âm nhạc'}
                </h2>
              </div>

              <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
                {railSection === 'browse' && (
                  <div className={`inline-flex items-center p-0.5 rounded-full border ${theme.segTrack}`}>
                    <button
                      type="button"
                      onClick={handleSwitchToMusicMode}
                      className={`min-h-[2.35rem] px-3 rounded-full text-xs font-extrabold flex items-center gap-1 transition ${
                        !isVideoMode ? theme.segActive : theme.segIdle
                      }`}
                    >
                      <Headphones className="w-3.5 h-3.5" />
                      <span>Nhạc</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleSwitchToVideoMode}
                      className={`min-h-[2.35rem] px-3 rounded-full text-xs font-extrabold flex items-center gap-1 transition ${
                        isVideoMode
                          ? isLightTheme
                            ? 'bg-blue-600 text-white shadow'
                            : 'bg-sky-400 text-slate-950 shadow'
                          : theme.segIdle
                      }`}
                    >
                      <Film className="w-3.5 h-3.5" />
                      <span>Video YT</span>
                    </button>
                  </div>
                )}

                {railSection === 'favorites' && (
                  <button
                    type="button"
                    onClick={() => onOpenSyncModal('sync')}
                    className="min-h-[2.45rem] px-3.5 rounded-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 shadow-lg active:scale-95 transition"
                  >
                    <Cloud className="w-4 h-4" />
                    <span>{syncCode ? `Mã VF5-${syncCode}` : 'Đồng bộ Mã Xe'}</span>
                  </button>
                )}

                {railSection === 'history' && historyCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (confirmClearHistory) {
                        onClearHistory();
                        setConfirmClearHistory(false);
                      } else {
                        setConfirmClearHistory(true);
                      }
                    }}
                    className={`min-h-[2.45rem] px-3.5 rounded-full text-xs font-bold flex items-center gap-1.5 border transition active:scale-95 ${
                      confirmClearHistory ? 'bg-rose-600 text-white border-rose-500' : theme.iconBtn
                    }`}
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>{confirmClearHistory ? 'Bấm lần nữa để xóa' : 'Xóa lịch sử'}</span>
                  </button>
                )}

                <span
                  className={`text-xs font-mono font-bold px-2.5 py-1 rounded-full border ${
                    isLightTheme
                      ? 'bg-white/90 text-slate-700 border-slate-300'
                      : 'bg-white/10 text-white/60 border-white/10'
                  }`}
                >
                  {browseVideos.length} bài
                </span>

                {railSection === 'browse' && hasMoreExplore && (
                  <button
                    type="button"
                    onClick={onLoadMoreExplore}
                    disabled={isLoadingMoreExplore}
                    className={`min-h-[2.35rem] px-3 rounded-full text-xs font-extrabold border flex items-center gap-1 active:scale-95 transition disabled:opacity-50 ${theme.iconBtn}`}
                  >
                    {isLoadingMoreExplore ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Plus className="w-4 h-4" />
                    )}
                    <span className="hidden xs:inline">Xem thêm</span>
                  </button>
                )}
              </div>
            </div>

            {/* Thanh chọn các Playlist riêng (hiển thị trong mục Playlist) */}
            {railSection === 'favorites' && (
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onSelectPlaylistId('favorites')}
                  className={`min-h-[2.5rem] px-3.5 rounded-full text-xs sm:text-sm font-bold whitespace-nowrap border flex items-center gap-1.5 active:scale-95 transition ${
                    selectedPlaylistId === 'favorites' ? theme.chipActive : theme.chipIdle
                  }`}
                >
                  <span>❤️ Yêu thích ({favoritesOnlyCount})</span>
                </button>

                {playlists.map((pl) => {
                  const active = selectedPlaylistId === pl.id;
                  return (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => onSelectPlaylistId(pl.id)}
                      className={`min-h-[2.5rem] px-3.5 rounded-full text-xs sm:text-sm font-bold whitespace-nowrap border flex items-center gap-1.5 active:scale-95 transition ${
                        active ? theme.chipActive : theme.chipIdle
                      }`}
                    >
                      <span>
                        {pl.icon} {pl.name} ({pl.items.length})
                      </span>
                    </button>
                  );
                })}

                <button
                  type="button"
                  onClick={() => onOpenSyncModal('addTrack')}
                  className={`min-h-[2.5rem] px-3.5 rounded-full text-xs sm:text-sm font-bold whitespace-nowrap border border-dashed flex items-center gap-1 active:scale-95 transition ${theme.chipIdle}`}
                >
                  <Plus className="w-4 h-4" />
                  <span>Quản lý / Tạo mới</span>
                </button>
              </div>
            )}

            {/* Thanh Chủ đề ngang (chỉ hiện ở Khám phá) */}
            {railSection === 'browse' && (
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-2.5 shrink-0">
                {MEDIA_CATEGORIES.map((cat) => {
                  const isSelected = selectedCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => onSelectCategory(cat.id, cat.query)}
                      className={`min-h-[2.5rem] px-3.5 rounded-full text-xs sm:text-sm font-bold whitespace-nowrap ios-spring-fast active:scale-95 border ${
                        isSelected ? theme.chipActive : theme.chipIdle
                      }`}
                    >
                      {cat.label}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Lưới bài hát tự thích ứng mọi độ rộng: 1 cột (dọc), 2 cột (VF5), 3–4 cột (màn to/dài!) */}
            <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] gap-2.5 sm:gap-3 content-start pb-2">
              {isLoadingBrowse && browseVideos.length === 0 ? (
                <div className="col-span-full py-12 text-center flex flex-col items-center gap-3">
                  <Loader2 className={`w-9 h-9 animate-spin ${theme.text}`} />
                  <p className={`text-sm font-bold ${theme.textSub}`}>Đang tải danh sách...</p>
                </div>
              ) : browseVideos.length === 0 ? (
                <div
                  className={`col-span-full py-8 px-4 rounded-2xl border text-center flex flex-col items-center gap-3 ${theme.card}`}
                >
                  {railSection === 'favorites' ? (
                    <>
                      <Heart className="w-10 h-10 text-rose-500/70" />
                      <p className={`text-base font-extrabold ${theme.text}`}>
                        Playlist này chưa có bài hát nào
                      </p>
                      <p className={`text-xs sm:text-sm max-w-md ${theme.textSub}`}>
                        Bấm nút ➕ hoặc ❤️ khi đang nghe để lưu bài, hoặc dùng Đồng bộ Mã Xe để tải
                        danh sách nhạc đã soạn từ điện thoại ở nhà lên xe VF5.
                      </p>
                      <div className="flex flex-wrap justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenSyncModal('sync')}
                          className="min-h-[42px] px-4 rounded-full bg-emerald-500 text-slate-950 font-extrabold text-xs sm:text-sm active:scale-95 transition"
                        >
                          Nhập Mã Xe tải về
                        </button>
                        <button
                          type="button"
                          onClick={() => onChangeRailSection('browse')}
                          className={`min-h-[42px] px-4 rounded-full font-extrabold text-xs sm:text-sm active:scale-95 transition ${theme.primaryCta}`}
                        >
                          Khám phá nhạc
                        </button>
                      </div>
                    </>
                  ) : railSection === 'history' ? (
                    <>
                      <History className={`w-10 h-10 ${theme.textDim}`} />
                      <p className={`text-base font-extrabold ${theme.text}`}>
                        Lịch sử phát đang trống
                      </p>
                    </>
                  ) : (
                    <>
                      <Search className={`w-10 h-10 ${theme.textDim}`} />
                      <p className={`text-base font-extrabold ${theme.text}`}>
                        Không tìm thấy bài hát phù hợp
                      </p>
                    </>
                  )}
                </div>
              ) : (
                browseVideos.map((item, idx) => {
                  const isCurrent = (currentVideoId || streamData.id) === item.id;
                  const targetSource: QueueSource =
                    railSection === 'favorites'
                      ? selectedPlaylistId === 'favorites'
                        ? 'favorites'
                        : 'playlist'
                      : railSection === 'history'
                      ? 'history'
                      : 'explore';

                  return (
                    <button
                      key={`${item.id}-${idx}`}
                      type="button"
                      onClick={() =>
                        onSelectBrowseVideo(
                          item,
                          targetSource,
                          targetSource === 'playlist' ? selectedPlaylistId : undefined
                        )
                      }
                      className={`w-full text-left flex items-center gap-3 p-2.5 short:p-2 rounded-2xl border ios-spring-fast active:scale-98 ${
                        isCurrent ? theme.itemActive : theme.itemIdle
                      }`}
                    >
                      <div className="relative shrink-0">
                        <img
                          src={item.thumbnail}
                          alt={item.title}
                          loading="lazy"
                          className={`${
                            isVideoMode
                              ? 'w-28 short:w-24 aspect-video'
                              : 'w-14 h-14 short:w-12 short:h-12'
                          } rounded-xl object-cover shadow bg-black`}
                        />
                        {item.durationText && (
                          <span className="absolute bottom-1 right-1 bg-black/80 text-white text-[0.68rem] font-mono font-bold px-1.5 py-0.5 rounded border border-white/10">
                            {item.durationText}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1 pr-1">
                        <h4 className={`text-xs sm:text-sm font-bold line-clamp-2 leading-snug ${theme.text}`}>
                          {item.title}
                        </h4>
                        <p className={`text-[0.74rem] truncate mt-1 ${theme.textSub}`}>
                          {item.uploaderName}
                        </p>
                      </div>
                    </button>
                  );
                })
              )}

              {railSection === 'browse' && hasMoreExplore && (
                <div className="col-span-full pt-1 pb-2 flex justify-center">
                  <button
                    type="button"
                    onClick={onLoadMoreExplore}
                    disabled={isLoadingMoreExplore}
                    className={`w-full sm:max-w-md min-h-[46px] rounded-2xl border font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg ios-spring-fast active:scale-95 disabled:opacity-50 ${theme.iconBtn}`}
                  >
                    {isLoadingMoreExplore ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Đang tải thêm...</span>
                      </>
                    ) : (
                      <>
                        <ChevronDown className="w-4 h-4" />
                        <span>{`Xem thêm ${isVideoMode ? 'video' : 'bài hát'}`}</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>

            {/* MINI PLAYER NỔI PHÍA DƯỚI (Tự hiện Báo Audio nếu đang nghe báo!) */}
            {(newsController.isPlaying || newsController.isTtsSpeaking) && newsController.activeItem ? (
              <div
                onClick={() => onChangeRailSection('news')}
                className={`shrink-0 mt-2 short:mt-1.5 border rounded-2xl px-3 py-2 short:py-1.5 flex items-center justify-between gap-2.5 cursor-pointer ios-spring-fast animate-ios-mini-up active:scale-[0.99] ${theme.miniPlayer}`}
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div className="w-10 h-10 short:w-9 short:h-9 rounded-xl overflow-hidden shrink-0 bg-amber-500/20 flex items-center justify-center shadow">
                    {newsController.activeItem.thumb ? (
                      <img
                        src={newsController.activeItem.thumb}
                        alt=""
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Newspaper className="w-5 h-5 text-amber-500" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 text-[0.6rem] font-black shrink-0">
                        BÁO AUDIO
                      </span>
                      <h4 className={`text-xs sm:text-sm font-extrabold truncate ${theme.text}`}>
                        {newsController.activeItem.title}
                      </h4>
                    </div>
                    <p className={`text-[0.74rem] truncate ${theme.textSub}`}>
                      {newsController.activeItem.publisherName} • {newsController.playbackRate}x
                    </p>
                  </div>
                </div>

                <div
                  className="flex items-center gap-1.5 shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => newsController.playPrevArticle()}
                    disabled={!newsController.hasPrevArticle}
                    aria-label="Bài báo trước"
                    className={`w-10 h-10 short:w-9 short:h-9 rounded-full border flex items-center justify-center disabled:opacity-30 active:scale-90 transition ${theme.iconBtn}`}
                  >
                    <SkipBack className="w-4 h-4 fill-current" />
                  </button>
                  <button
                    type="button"
                    onClick={newsController.togglePlay}
                    aria-label="Tạm dừng báo audio"
                    className={`w-11 h-11 short:w-10 short:h-10 rounded-full flex items-center justify-center active:scale-90 transition ${theme.primaryCta}`}
                  >
                    <Pause className={`w-4 h-4 ${theme.primaryCtaIcon}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => newsController.playNextArticle(true)}
                    disabled={!newsController.hasNextArticle}
                    aria-label="Bài báo tiếp theo"
                    className={`w-10 h-10 short:w-9 short:h-9 rounded-full border flex items-center justify-center disabled:opacity-30 active:scale-90 transition ${theme.iconBtn}`}
                  >
                    <SkipForward className="w-4 h-4 fill-current" />
                  </button>
                </div>
              </div>
            ) : (
              <div
                onClick={() => onChangeRailSection('nowPlaying')}
                className={`shrink-0 mt-2 short:mt-1.5 border rounded-2xl px-3 py-2 short:py-1.5 flex items-center justify-between gap-2.5 cursor-pointer ios-spring-fast animate-ios-mini-up active:scale-[0.99] ${theme.miniPlayer}`}
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <img
                    src={streamData.thumbnailUrl}
                    alt={streamData.title}
                    className={`${
                      isVideoMode ? 'w-14 aspect-video' : 'w-10 h-10 short:w-9 short:h-9'
                    } rounded-xl object-cover shrink-0 shadow bg-black`}
                  />
                  <div className="min-w-0">
                    <h4 className={`text-xs sm:text-sm font-extrabold truncate ${theme.text}`}>
                      {streamData.title}
                    </h4>
                    <p className={`text-[0.74rem] truncate ${theme.textSub}`}>{streamData.uploader}</p>
                  </div>
                </div>

                <div
                  className="flex items-center gap-1.5 shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={onPrev}
                    disabled={!hasPrev}
                    aria-label="Bài trước"
                    className={`w-10 h-10 short:w-9 short:h-9 rounded-full border flex items-center justify-center disabled:opacity-30 active:scale-90 transition ${theme.iconBtn}`}
                  >
                    <SkipBack className="w-4 h-4 fill-current" />
                  </button>
                  <button
                    type="button"
                    onClick={togglePlay}
                    aria-label={isPlaying ? 'Tạm dừng' : 'Phát'}
                    className={`w-11 h-11 short:w-10 short:h-10 rounded-full flex items-center justify-center active:scale-90 transition ${theme.primaryCta}`}
                  >
                    {isPlaying ? (
                      <Pause className={`w-4 h-4 ${theme.primaryCtaIcon}`} />
                    ) : (
                      <Play className={`w-4 h-4 ml-0.5 ${theme.primaryCtaIcon}`} />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={onNext}
                    disabled={!hasNext}
                    aria-label="Bài tiếp theo"
                    className={`w-10 h-10 short:w-9 short:h-9 rounded-full border flex items-center justify-center disabled:opacity-30 active:scale-90 transition ${theme.iconBtn}`}
                  >
                    <SkipForward className="w-4 h-4 fill-current" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* MODAL TIỆN ÍCH VF5 (Lazy-loaded: chỉ tải JS + QRCode khi bấm nút QR hoặc Tiện ích VF5!) */}
      {showVf5Tools && (
        <Suspense fallback={null}>
          <LazyVf5ToolsModal
            isOpen={showVf5Tools}
            initialTab={vf5ToolsTab}
            onClose={() => setShowVf5Tools(false)}
            isLightTheme={isLightTheme}
            syncCode={syncCode}
            onSaveSyncCode={onSaveSyncCode}
            onOpenSyncSettings={() => onOpenSyncModal('sync')}
            remoteHost={remoteHost}
            telemetry={telemetry}
            activeNavSummary={activeNavSummary}
            batterySoc={batterySoc}
            kmPerPct={kmPerPct}
            onChangeBatterySoc={handleChangeBatterySoc}
            onChangeKmPerPct={handleChangeKmPerPct}
            onFindEvChargers={handleFindEvChargersQuick}
            onOpenHud={() => setShowHud(true)}
            eqSettings={eqSettings}
            onChangeEqSettings={handleChangeEqSettings}
            customHazards={customHazards}
            onAddCustomHazard={handleAddCustomHazard}
            onRemoveCustomHazard={handleRemoveCustomHazard}
            drivingVideoLock={drivingVideoLock}
            onToggleDrivingVideoLock={() => {
              setDrivingVideoLock((v) => {
                const next = !v;
                saveDrivingVideoLock(next);
                showToast(
                  next
                    ? '🛡️ Đã bật khóa hình Phim khi xe chạy > 15 km/h'
                    : '🔓 Đã tắt khóa hình Phim theo tốc độ'
                );
                return next;
              });
            }}
            moviePreferDub={moviePreferDub}
            onToggleMoviePreferDub={() => {
              setMoviePreferDub((v) => {
                const next = !v;
                saveMoviePreferDub(next);
                showToast(
                  next
                    ? '🎙️ Luôn ưu tiên bản Phim Thuyết Minh / Lồng Tiếng'
                    : '🎬 Chọn server mặc định khi mở phim'
                );
                return next;
              });
            }}
            hideAdultContent={hideAdultContent}
            onToggleHideAdultContent={() => {
              setHideAdultContent((v) => {
                const next = !v;
                saveHideAdultContent(next);
                clearMovieCaches();
                clearTvPlaylistCache();
                tvController.reloadPlaylist();
                showToast(
                  next
                    ? '🔞 Đã bật Chế độ Gia đình — tự động ẩn phim & kênh 18+'
                    : '🔓 Đã tắt bộ lọc phim 18+'
                );
                return next;
              });
            }}
          />
        </Suspense>
      )}

      {/* CHẾ ĐỘ HUD CHIẾU KÍNH LÁI BAN ĐÊM (Lazy-loaded) */}
      {showHud && (
        <Suspense fallback={null}>
          <LazyHudOverlay
            isOpen={showHud}
            onClose={() => setShowHud(false)}
            telemetry={telemetry}
            activeNavSummary={activeNavSummary}
            batterySoc={batterySoc}
            rangeKm={Math.round(batterySoc * kmPerPct)}
            clockTime={clockTime}
          />
        </Suspense>
      )}
    </div>
  );
};
