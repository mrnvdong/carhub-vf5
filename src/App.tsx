import React, { useState, useEffect, useCallback, useRef, Suspense } from 'react';
import { VideoPlayer } from './components/VideoPlayer';
import type { MovieExternalCommand } from './components/MoviesView';

const LazyCarSearchModal = React.lazy(() =>
  import('./components/CarSearchModal').then((m) => ({ default: m.CarSearchModal }))
);
const LazyPlaylistSyncModal = React.lazy(() =>
  import('./components/PlaylistSyncModal').then((m) => ({ default: m.PlaylistSyncModal }))
);
const LazyCoPilotRemoteView = React.lazy(() =>
  import('./components/CoPilotRemoteView').then((m) => ({ default: m.CoPilotRemoteView }))
);
import {
  VideoItem,
  StreamData,
  UiScale,
  ViewMode,
  RepeatMode,
  RailSection,
  QueueSource,
  UserPlaylist,
  NightMode,
  MapTheme,
  CarPlayLeftBarMode,
  SavedPlace,
  PendingNavTarget,
  MovieItem,
  MovieWatchHistoryItem,
  CustomHazardPin,
  FootballExternalCommand,
} from './types';
import { getCarTheme, isLightMapTheme } from './utils/theme';
import { getCategoryQuery } from './constants/categories';
import { searchVideos, fetchRadioMix } from './services/api';
import {
  pullSyncData,
  pushSyncData,
  normalizeSyncCode,
  pollCarRemoteState,
  clearPendingNav,
} from './services/sync';
import {
  loadMovieFavorites,
  loadMovieHistory,
  replaceMovieFavoritesStorage,
  replaceMovieHistoryStorage,
} from './services/movie';
import { loadCustomHazards, saveCustomHazards } from './services/vf5Tools';
import { VoiceCommandIntent } from './services/voiceCommands';
import { useCarHardwareControls } from './hooks/useCarHardwareControls';
import { useRemoteHostSession } from './hooks/useRemoteHostSession';

const DEFAULT_PLAYLISTS: UserPlaylist[] = [
  { id: 'pl-highway', name: 'Đi Cao Tốc', icon: '🚗', items: [] },
  { id: 'pl-bolero', name: 'Bolero Chọn Lọc', icon: '📻', items: [] },
  { id: 'pl-kids', name: 'Nhạc Cho Bé', icon: '👶', items: [] },
];

function isValidYoutubeTrack(v: any): v is VideoItem {
  return Boolean(
    v &&
      typeof v.id === 'string' &&
      !v.id.startsWith('sc_') &&
      (v as any).source !== 'soundcloud'
  );
}

function filterYoutubeTracks(list: unknown): VideoItem[] {
  if (!Array.isArray(list)) return [];
  return list.filter(isValidYoutubeTrack).map((v) => ({ ...v, source: 'youtube' }));
}

function detectCarPlayOrCompactCarEnv(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIOS =
    /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const w = window.innerWidth || 800;
  const h = window.innerHeight || 480;
  const aspect = w / Math.max(h, 1);
  // Màn hình ngang trên iOS CarPlay (APTV / asCar / CarBridge) hoặc màn hình xe thấp <= 580px
  if (h <= 580 && aspect >= 1.3) return true;
  if (isIOS && aspect >= 1.35) return true;
  return false;
}

function buildEmbedStreamData(video: VideoItem): StreamData {
  const isStandby = video.id === 'offline_standby' || video.id === 'loading_standby';
  return {
    id: video.id,
    title: video.title,
    uploader: video.uploaderName,
    thumbnailUrl:
      video.thumbnail || (isStandby ? '' : `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`),
    duration: video.duration || 0,
    playbackType: 'direct',
    source: 'youtube-homeserver',
  };
}

const LOADING_STANDBY_VIDEO: VideoItem = {
  id: 'loading_standby',
  source: 'youtube',
  title: 'Đang tải danh sách nhạc VF5...',
  uploaderName: 'CarHub VF5 • YouTube HomeServer',
  thumbnail: '',
  duration: 0,
  durationText: '',
};

const OFFLINE_STANDBY_VIDEO: VideoItem = {
  id: 'offline_standby',
  source: 'youtube',
  title: 'Chế độ lái xe Ngoại tuyến (GPS & Bản đồ VF5)',
  uploaderName: 'CarHub VF5',
  thumbnail: '',
  duration: 0,
  durationText: '',
};

const VALID_CARPLAY_LEFT_BAR_MODES = new Set<CarPlayLeftBarMode>([
  'auto',
  '0',
  '56',
  '72',
  '88',
  '104',
]);

function computeCarPlayLeftBarPx(mode: CarPlayLeftBarMode, w: number, h: number): number {
  if (mode !== 'auto') {
    const n = Number(mode);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  }
  if (typeof navigator === 'undefined') return 0;
  const ua = navigator.userAgent || '';
  const isIOS =
    /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const aspect = w / Math.max(h, 1);
  // Apple CarPlay (APTV / asCar / CarBridge WKWebView): thanh bar dọc bên trái chiếm ~68-84px
  if (isIOS && aspect >= 1.35 && h <= 820) {
    return w >= 1100 ? 84 : w >= 860 ? 74 : 68;
  }
  return 0;
}

function mergeUniqueTracks(incoming: VideoItem[], existing: VideoItem[]): VideoItem[] {
  const seen = new Set<string>();
  const out: VideoItem[] = [];
  for (const v of [...incoming, ...existing]) {
    if (!isValidYoutubeTrack(v) || seen.has(v.id)) continue;
    seen.add(v.id);
    out.push({ ...v, source: 'youtube' });
  }
  return out;
}

const VALID_UI_SCALES = new Set<UiScale>(['compact', 'normal', 'large', 'xlarge', 'carplay']);

export const App: React.FC = () => {
  // Mặc định mở thẳng màn hình Cockpit 3D + Nhạc khi lên xe VF5!
  const [railSection, setRailSection] = useState<RailSection>('cockpit');
  const [queueSource, setQueueSource] = useState<QueueSource>('explore');

  // Chế độ Siêu Mượt CarPlay (Turbo): mặc định BẬT trên iOS CarPlay & màn xe nhỏ để tắt 100% blur/hiệu ứng nặng GPU!
  const [turboMode, setTurboMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('carhub_turbo_mode_v1');
      if (saved === 'true' || saved === 'false') return saved === 'true';
    } catch {}
    return detectCarPlayOrCompactCarEnv();
  });

  // Vùng chừa an toàn bên trái cho thanh hệ thống Apple CarPlay (tự động nhận diện CarPlay iOS hoặc chọn tay 0/56/72/88/104px)
  const [carplayLeftBarMode, setCarplayLeftBarMode] = useState<CarPlayLeftBarMode>(() => {
    try {
      if (typeof window !== 'undefined') {
        const q = (new URLSearchParams(window.location.search).get('leftbar') || '').trim() as CarPlayLeftBarMode;
        if (VALID_CARPLAY_LEFT_BAR_MODES.has(q)) {
          localStorage.setItem('carhub_carplay_left_bar_v1', q);
          return q;
        }
      }
      const saved = localStorage.getItem('carhub_carplay_left_bar_v1') as CarPlayLeftBarMode | null;
      if (saved && VALID_CARPLAY_LEFT_BAR_MODES.has(saved)) return saved;
    } catch {}
    return 'auto';
  });

  const [carplayLeftBarPx, setCarplayLeftBarPx] = useState<number>(() => {
    if (typeof window === 'undefined') return 0;
    return computeCarPlayLeftBarPx(
      carplayLeftBarMode,
      window.innerWidth || 800,
      window.innerHeight || 480
    );
  });

  const handleChangeCarplayLeftBarMode = useCallback((next: CarPlayLeftBarMode) => {
    setCarplayLeftBarMode(next);
    try {
      localStorage.setItem('carhub_carplay_left_bar_v1', next);
    } catch {}
    if (typeof window !== 'undefined') {
      const px = computeCarPlayLeftBarPx(next, window.innerWidth || 800, window.innerHeight || 480);
      setCarplayLeftBarPx(px);
      document.documentElement.style.setProperty('--carplay-user-left-inset', `${px}px`);
      document.documentElement.dataset.carplayBar = next;
      window.requestAnimationFrame(() => {
        window.dispatchEvent(new Event('resize'));
        window.setTimeout(() => window.dispatchEvent(new Event('resize')), 100);
      });
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('carhub_turbo_mode_v1', String(turboMode));
    } catch {}
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.turbo = turboMode ? '1' : '0';
    }
  }, [turboMode]);

  const [selectedCategory, setSelectedCategory] = useState<string>(() => {
    try {
      return localStorage.getItem('carhub_last_category') || 'remix';
    } catch {
      return 'remix';
    }
  });
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Co-Pilot Remote mode (?copilot=s_<144bit-token> cho hành khách quét QR phiên tạm thời!)
  const [copilotCode, setCopilotCode] = useState<string>(() => {
    try {
      if (typeof window !== 'undefined') {
        const raw = (new URLSearchParams(window.location.search).get('copilot') || '').trim();
        if (raw.length >= 4) return raw;
      }
    } catch {}
    return '';
  });

  // Lệnh điều phối toàn app từ Trợ lý giọng nói & Phiên QR Bảo Mật 4 lớp
  const [syncPullNonce, setSyncPullNonce] = useState<number>(0);
  const [movieCommand, setMovieCommand] = useState<MovieExternalCommand | null>(null);
  const [footballCommand, setFootballCommand] = useState<FootballExternalCommand | null>(null);
  const [tvChannelCommand, setTvChannelCommand] = useState<{ nonce: number; query: string } | null>(null);
  const [newsAutoPlayNonce, setNewsAutoPlayNonce] = useState<number>(0);
  const [hudOpenNonce, setHudOpenNonce] = useState<number>(0);
  const [remoteTogglePlayNonce, setRemoteTogglePlayNonce] = useState<number>(0);
  const [remoteBoostUntil, setRemoteBoostUntil] = useState<number>(0);
  const handleBoostRemotePolling = useCallback(() => {
    setRemoteBoostUntil(Date.now() + 10 * 60 * 1000);
  }, []);

  // Search Modal state
  const [isSearchModalOpen, setIsSearchModalOpen] = useState<boolean>(false);
  const [startVoiceOnOpen, setStartVoiceOnOpen] = useState<boolean>(false);

  // Sync & Playlist Modal state (Upgrade #2)
  const [syncModalOpen, setSyncModalOpen] = useState<boolean>(false);
  const [syncModalMode, setSyncModalMode] = useState<'sync' | 'addTrack'>('sync');

  const handleOpenSearchModal = useCallback((startVoice = false) => {
    setStartVoiceOnOpen(startVoice);
    setIsSearchModalOpen(true);
  }, []);

  const handleOpenSyncModal = useCallback((mode: 'sync' | 'addTrack') => {
    setSyncModalMode(mode);
    setSyncModalOpen(true);
  }, []);

  // UI Scale (5 mức tối ưu màn VF5 8" & CarPlay iOS: compact 92% | normal 108% | large 124% | xlarge 140% CarPlay | carplay 158% Siêu Đại 8")
  const [uiScale, setUiScale] = useState<UiScale>(() => {
    try {
      const savedV2 = localStorage.getItem('carhub_ui_scale_v2') as UiScale | null;
      if (savedV2 && VALID_UI_SCALES.has(savedV2)) return savedV2;
      const legacy = localStorage.getItem('carhub_ui_scale') as UiScale | null;
      if (legacy === 'compact' || legacy === 'normal' || legacy === 'xlarge') return legacy;
      // Nếu chưa từng chỉnh tay trên bản v2 và đang mở trên iOS CarPlay / màn xe nhỏ -> mặc định 'xlarge' (140% To rõ ngay!)
      if (detectCarPlayOrCompactCarEnv()) return 'xlarge';
      return 'large';
    } catch {
      return 'xlarge';
    }
  });

  // View Mode
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    try {
      if (typeof window !== 'undefined') {
        const urlParams = new URLSearchParams(window.location.search);
        const modeParam = urlParams.get('mode');
        if (modeParam === 'ytmusic' || modeParam === 'music') return 'ytmusic';
        if (modeParam === 'classic' || modeParam === 'video') return 'classic';
      }
      const saved = localStorage.getItem('carhub_view_mode') as ViewMode | null;
      if (saved === 'classic' || saved === 'ytmusic') return saved;
      return 'ytmusic';
    } catch {
      return 'ytmusic';
    }
  });

  const handleViewModeChange = useCallback((mode: ViewMode) => {
    setViewMode(mode);
    try {
      localStorage.setItem('carhub_view_mode', mode);
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.set('mode', mode);
        window.history.replaceState({}, '', url.toString());
      }
    } catch {}
  }, []);

  // Upgrade #1: SponsorBlock Auto-Skip ON by default
  const [autoSkipEnabled, setAutoSkipEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('carhub_autoskip');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });

  // Đồng bộ chủ đề toàn hệ thống (Bản đồ 3D Sáng / OSM -> Toàn app Sáng; 3D Đêm / Vệ tinh -> Toàn app Tối)
  const [mapTheme, setMapTheme] = useState<MapTheme>(() => {
    try {
      const saved = localStorage.getItem('carhub_cockpit_map_theme') as MapTheme | null;
      if (saved === 'vector3d' || saved === 'dark3d' || saved === 'osm' || saved === 'satellite') {
        return saved;
      }
    } catch {}
    const hr = new Date().getHours();
    return hr >= 18 || hr < 6 ? 'dark3d' : 'vector3d';
  });

  const isLightTheme = isLightMapTheme(mapTheme);
  const nightMode: NightMode = isLightTheme ? 'off' : 'on';
  const isNightDimmed = !isLightTheme;

  const handleToggleDayNight = useCallback(() => {
    setMapTheme((prev) => (isLightMapTheme(prev) ? 'dark3d' : 'vector3d'));
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('carhub_cockpit_map_theme', mapTheme);
    } catch {}
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = isLightTheme ? 'light' : 'dark';
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) {
        metaTheme.setAttribute('content', isLightTheme ? '#e8edf5' : '#070a12');
      }
    }
  }, [mapTheme, isLightTheme]);

  // Playback modes: Shuffle & Repeat
  const [isShuffle, setIsShuffle] = useState<boolean>(() => {
    try {
      return localStorage.getItem('carhub_shuffle') === 'true';
    } catch {
      return false;
    }
  });

  const [repeatMode, setRepeatMode] = useState<RepeatMode>(() => {
    try {
      const saved = localStorage.getItem('carhub_repeat') as RepeatMode | null;
      if (saved === 'off' || saved === 'all' || saved === 'one') return saved;
      return 'all';
    } catch {
      return 'all';
    }
  });

  // Local storage: history, favorites, custom playlists & sync code (tự lọc bỏ các bài SoundCloud sc_* cũ nếu có)
  const [history, setHistory] = useState<VideoItem[]>(() => {
    try {
      const saved = localStorage.getItem('carhub_history');
      return saved ? filterYoutubeTracks(JSON.parse(saved)) : [];
    } catch {
      return [];
    }
  });

  const [favorites, setFavorites] = useState<VideoItem[]>(() => {
    try {
      const saved = localStorage.getItem('carhub_favorites');
      return saved ? filterYoutubeTracks(JSON.parse(saved)) : [];
    } catch {
      return [];
    }
  });

  const [playlists, setPlaylists] = useState<UserPlaylist[]>(() => {
    try {
      const saved = localStorage.getItem('carhub_playlists');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((pl: UserPlaylist) => ({
            ...pl,
            items: filterYoutubeTracks(pl?.items),
          }));
        }
      }
      return DEFAULT_PLAYLISTS;
    } catch {
      return DEFAULT_PLAYLISTS;
    }
  });

  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string>('favorites');
  const [activeQueuePlaylistId, setActiveQueuePlaylistId] = useState<string>('');

  const [syncCode, setSyncCode] = useState<string>(() => {
    try {
      return localStorage.getItem('carhub_sync_code') || '';
    } catch {
      return '';
    }
  });

  const [savedPlaces, setSavedPlaces] = useState<SavedPlace[]>(() => {
    try {
      const saved = localStorage.getItem('carhub_saved_places');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });

  const [incomingNavTarget, setIncomingNavTarget] = useState<PendingNavTarget | null>(null);
  const lastSeenNavIdRef = useRef<string>('');
  const searchAbortRef = useRef<AbortController | null>(null);
  const suppressNextAutoPushRef = useRef<boolean>(false);

  const [videos, setVideos] = useState<VideoItem[]>(() => {
    try {
      const cached = localStorage.getItem('carhub_cached_videos');
      return cached ? filterYoutubeTracks(JSON.parse(cached)) : [];
    } catch {
      return [];
    }
  });
  const videosRef = useRef<VideoItem[]>(videos);
  videosRef.current = videos;

  // Upgrade #5: Auto-Mix Queue state
  const [mixVideos, setMixVideos] = useState<VideoItem[]>([]);
  const [isLoadingMix, setIsLoadingMix] = useState<boolean>(false);
  const lastAutoMixAttemptRef = useRef<string>('');
  const [forceMusicFocusNonce, setForceMusicFocusNonce] = useState<number>(0);
  const [remoteUiCommand, setRemoteUiCommand] = useState<{
    id: string;
    action: string;
    payload?: any;
  } | null>(null);
  const [externalNotice, setExternalNotice] = useState<{ id: number; text: string } | null>(null);
  const notifyApp = useCallback((text: string) => {
    setExternalNotice({ id: Date.now() + Math.random(), text });
  }, []);

  // Chế độ Màn Hình Không Cảm Ứng (?notouch=1 hoặc bật trong Menu -> tự hiện QR+PIN, điều khiển 100% qua điện thoại!)
  const [noTouchMode, setNoTouchMode] = useState<boolean>(() => {
    try {
      if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        const nt = params.get('notouch');
        if (nt === '1' || nt === 'true') {
          localStorage.setItem('carhub_notouch_mode_v1', 'true');
          return true;
        }
        if (nt === '0' || nt === 'false') {
          localStorage.setItem('carhub_notouch_mode_v1', 'false');
          return false;
        }
      }
      return localStorage.getItem('carhub_notouch_mode_v1') === 'true';
    } catch {
      return false;
    }
  });

  const handleToggleNoTouchMode = useCallback(() => {
    setNoTouchMode((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('carhub_notouch_mode_v1', String(next));
      } catch {}
      notifyApp(
        next
          ? '🖥️ Đã bật Chế độ Màn Không Cảm Ứng — quét QR trên màn xe để điều khiển toàn bộ qua điện thoại!'
          : '👆 Đã tắt Chế độ Màn Không Cảm Ứng (trở về chế độ cảm ứng chuẩn)'
      );
      return next;
    });
  }, [notifyApp]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.notouch = noTouchMode ? '1' : '0';
    }
  }, [noTouchMode]);

  // Nạp ngầm hộp Tìm kiếm (12KB) sau 3.5s khi rảnh để không tranh băng thông lúc khởi động Cockpit!
  useEffect(() => {
    if (copilotCode) return;
    const t = window.setTimeout(() => {
      import('./components/CarSearchModal').catch(() => {});
    }, 3500);
    return () => window.clearTimeout(t);
  }, [copilotCode]);

  const [currentVideo, setCurrentVideo] = useState<VideoItem | null>(() => {
    try {
      const savedLast = localStorage.getItem('carhub_last_video');
      if (savedLast) {
        const parsed = JSON.parse(savedLast);
        if (isValidYoutubeTrack(parsed)) return { ...parsed, source: 'youtube' };
      }
    } catch {}
    return null;
  });

  const [streamData, setStreamData] = useState<StreamData | null>(() =>
    currentVideo ? buildEmbedStreamData(currentVideo) : null
  );

  const [nextContinuation, setNextContinuation] = useState<string | null>(null);
  const [isLoadingVideos, setIsLoadingVideos] = useState<boolean>(true);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);

  const [recentSearches, setRecentSearches] = useState<string[]>(() => {
    const fallback = ['Nhạc trẻ remix bass căng', 'Vinahouse nonstop', 'Bolero hải ngoại'];
    try {
      const saved = localStorage.getItem('carhub_recent_searches');
      const parsed = saved ? JSON.parse(saved) : fallback;
      return Array.isArray(parsed) ? parsed : fallback;
    } catch {
      return fallback;
    }
  });

  const currentVideoRef = useRef<VideoItem | null>(currentVideo);
  useEffect(() => {
    currentVideoRef.current = currentVideo;
  }, [currentVideo]);

  // Adaptive root font-size scaling + đồng bộ vùng né thanh trái Apple CarPlay cho MỌI màn hình!
  useEffect(() => {
    const applyResponsiveRootScale = () => {
      const h = window.innerHeight || 480;
      const w = window.innerWidth || 800;
      const leftBarPx = computeCarPlayLeftBarPx(carplayLeftBarMode, w, h);
      setCarplayLeftBarPx(leftBarPx);
      document.documentElement.style.setProperty('--carplay-user-left-inset', `${leftBarPx}px`);
      document.documentElement.dataset.carplayBar = carplayLeftBarMode;

      const effectiveW = Math.max(320, w - leftBarPx);
      const aspect = effectiveW / Math.max(h, 1);
      const ua = navigator.userAgent || '';
      const isIOS =
        /iPhone|iPad|iPod/i.test(ua) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

      const screenClass =
        effectiveW < 560
          ? 'portrait'
          : effectiveW >= 980 && aspect >= 2.05
          ? 'ultrawide'
          : h <= 540
          ? 'compact-car'
          : 'standard';
      document.documentElement.dataset.screen = screenClass;

      // Bù tỉ lệ thông minh cho WKWebView trên iOS CarPlay (APTV / asCar thường giả lập khung 980–1280px ép vào màn 8" vật lý!)
      let basePx = 16.5;
      if (h <= 390) {
        // CarPlay @2x siêu thấp (640x360)
        basePx = 14.5;
      } else if (h <= 520) {
        // CarPlay 800x480 / 720x432 (giảm nhẹ khi đang chừa thanh trái CarPlay để không chật thẻ Cockpit)
        basePx = effectiveW < 700 ? 14.8 : 15.5;
      } else if (isIOS && aspect >= 1.35 && effectiveW >= 840) {
        // iOS CarPlay WKWebView giả lập desktop (980x552 / 1280x720) chiếu lên màn VF5 8 inch -> bù chữ lớn hơn hẳn!
        basePx = effectiveW >= 1060 ? 18.8 : 17.5;
      } else if (effectiveW >= 1120 && h >= 660) {
        // VF5 8" 1280x720 @1x, Android Box 1280x720, Tablet/Desktop lớn
        basePx = 18.0;
      } else if (effectiveW < 560) {
        basePx = 15.5;
      }

      const multiplier =
        uiScale === 'compact'
          ? 0.92
          : uiScale === 'normal'
          ? 1.08
          : uiScale === 'large'
          ? 1.24
          : uiScale === 'xlarge'
          ? 1.38
          : 1.56;

      // Trần an toàn rộng rãi theo chiều cao & bề ngang thực để chế độ To VF5 (140%) & Siêu Đại 8" (158%) chênh lệch rõ rệt và không tràn khung!
      const maxSafe =
        h <= 390
          ? 19.5
          : h <= 500
          ? effectiveW < 700
            ? 22.8
            : 24.4
          : h <= 640
          ? 26.8
          : 29.8;
      const finalPx = Math.min(maxSafe, Math.max(14.0, Math.round(basePx * multiplier * 10) / 10));
      document.documentElement.style.fontSize = `${finalPx}px`;
    };

    applyResponsiveRootScale();
    const rafSync = window.requestAnimationFrame(() => {
      window.dispatchEvent(new Event('resize'));
    });
    window.addEventListener('resize', applyResponsiveRootScale);
    window.visualViewport?.addEventListener('resize', applyResponsiveRootScale);
    return () => {
      window.cancelAnimationFrame(rafSync);
      window.removeEventListener('resize', applyResponsiveRootScale);
      window.visualViewport?.removeEventListener('resize', applyResponsiveRootScale);
    };
  }, [uiScale, carplayLeftBarMode]);

  // Screen Wake Lock
  useEffect(() => {
    let wakeLock: any = null;
    const requestWakeLock = async () => {
      try {
        if ('wakeLock' in navigator && document.visibilityState === 'visible') {
          wakeLock = await (navigator as any).wakeLock.request('screen');
        }
      } catch {}
    };
    requestWakeLock();
    const onVis = () => {
      if (document.visibilityState === 'visible') requestWakeLock();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      try {
        wakeLock?.release?.();
      } catch {}
    };
  }, []);

  // Persist user settings & playlists
  useEffect(() => {
    try {
      localStorage.setItem('carhub_ui_scale', uiScale);
      localStorage.setItem('carhub_ui_scale_v2', uiScale);
    } catch {}
  }, [uiScale]);

  useEffect(() => {
    try {
      localStorage.setItem('carhub_view_mode', viewMode);
    } catch {}
  }, [viewMode]);

  useEffect(() => {
    try {
      localStorage.setItem('carhub_autoskip', String(autoSkipEnabled));
    } catch {}
  }, [autoSkipEnabled]);

  useEffect(() => {
    try {
      localStorage.setItem('carhub_night_mode', nightMode);
    } catch {}
  }, [nightMode]);

  useEffect(() => {
    try {
      localStorage.setItem('carhub_shuffle', String(isShuffle));
    } catch {}
  }, [isShuffle]);

  useEffect(() => {
    try {
      localStorage.setItem('carhub_repeat', repeatMode);
    } catch {}
  }, [repeatMode]);

  useEffect(() => {
    try {
      localStorage.setItem('carhub_history', JSON.stringify(history));
    } catch {}
  }, [history]);

  useEffect(() => {
    try {
      localStorage.setItem('carhub_favorites', JSON.stringify(favorites));
    } catch {}
  }, [favorites]);

  useEffect(() => {
    try {
      localStorage.setItem('carhub_playlists', JSON.stringify(playlists));
    } catch {}
  }, [playlists]);

  useEffect(() => {
    try {
      localStorage.setItem('carhub_sync_code', syncCode);
    } catch {}
  }, [syncCode]);

  useEffect(() => {
    try {
      localStorage.setItem('carhub_saved_places', JSON.stringify(savedPlaces));
    } catch {}
  }, [savedPlaces]);

  useEffect(() => {
    try {
      localStorage.setItem('carhub_recent_searches', JSON.stringify(recentSearches));
    } catch {}
  }, [recentSearches]);

  useEffect(() => {
    if (videos.length > 0) {
      try {
        localStorage.setItem('carhub_cached_videos', JSON.stringify(videos.slice(0, 40)));
      } catch {}
    }
  }, [videos]);

  // Upgrade #2 + #8: Đồng bộ chuẩn xác Nhạc + Điểm ghim + Phim xem dở + Camera cá nhân!
  const applyPulledSync = useCallback(
    (
      pulledFavs: VideoItem[],
      pulledPlaylists: UserPlaylist[],
      pulledPlaces: SavedPlace[],
      code: string,
      extras?: {
        movieFavorites?: MovieItem[];
        movieHistory?: MovieWatchHistoryItem[];
        customHazards?: CustomHazardPin[];
      }
    ) => {
      suppressNextAutoPushRef.current = true;
      setSyncCode(code);
      setFavorites(filterYoutubeTracks(pulledFavs));
      if (Array.isArray(pulledPlaylists) && pulledPlaylists.length > 0) {
        setPlaylists(
          pulledPlaylists.map((pl) => ({
            ...pl,
            items: filterYoutubeTracks(pl?.items),
          }))
        );
      }
      if (Array.isArray(pulledPlaces)) {
        setSavedPlaces(pulledPlaces);
      }
      if (extras) {
        if (Array.isArray(extras.movieFavorites) && extras.movieFavorites.length > 0) {
          replaceMovieFavoritesStorage(extras.movieFavorites);
        }
        if (Array.isArray(extras.movieHistory) && extras.movieHistory.length > 0) {
          replaceMovieHistoryStorage(extras.movieHistory);
        }
        if (Array.isArray(extras.customHazards) && extras.customHazards.length > 0) {
          saveCustomHazards(extras.customHazards);
        }
        setSyncPullNonce((n) => n + 1);
      }
    },
    []
  );

  useEffect(() => {
    if (typeof window === 'undefined' || copilotCode) return;
    const params = new URLSearchParams(window.location.search);
    const urlSync = normalizeSyncCode(params.get('sync') || '');
    const targetCode = urlSync || syncCode;
    if (targetCode.length >= 4) {
      pullSyncData(targetCode)
        .then((res) => {
          if (res.success && res.data) {
            applyPulledSync(
              res.data.favorites || [],
              res.data.playlists || [],
              res.data.savedPlaces || [],
              targetCode,
              {
                movieFavorites: res.data.movieFavorites,
                movieHistory: res.data.movieHistory,
                customHazards: res.data.customHazards,
              }
            );
            if (res.data.pendingNav) {
              let isSelfSent = false;
              try {
                isSelfSent =
                  sessionStorage.getItem('carhub_self_sent_nav_id') === res.data.pendingNav.id;
              } catch {}
              const sentMs = Date.parse(res.data.pendingNav.sentAt || '');
              const isFresh = !isNaN(sentMs) && Date.now() - sentMs < 20 * 60 * 1000;
              if (!isSelfSent && isFresh && lastSeenNavIdRef.current !== res.data.pendingNav.id) {
                lastSeenNavIdRef.current = res.data.pendingNav.id;
                setIncomingNavTarget(res.data.pendingNav);
              }
            }
          }
        })
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Tự động đẩy ngầm lên mây khi người dùng sửa Yêu thích / Playlist / Điểm ghim (kèm Phim & Camera)
  const isInitialMountRef = useRef(true);
  useEffect(() => {
    if (isInitialMountRef.current) {
      isInitialMountRef.current = false;
      return;
    }
    if (suppressNextAutoPushRef.current) {
      suppressNextAutoPushRef.current = false;
      return;
    }
    if (syncCode.length < 4 || copilotCode) return;
    const timer = window.setTimeout(() => {
      pushSyncData(syncCode, favorites, playlists, savedPlaces, {
        movieFavorites: loadMovieFavorites(),
        movieHistory: loadMovieHistory(),
        customHazards: loadCustomHazards(),
      }).catch(() => {});
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [favorites, playlists, savedPlaces, syncCode, copilotCode]);

  // Phiên QR Bảo Mật 4 lớp + WebRTC P2P 0-cost + Chế độ Màn Không Cảm Ứng (Full Owner Control)
  const remoteHost = useRemoteHostSession({
    disabled: Boolean(copilotCode),
    noTouchMode,
    onRemoteCmd: (remoteCmd) => {
      if (remoteCmd.action === 'playTrack' && remoteCmd.payload?.id) {
        const tr = remoteCmd.payload as VideoItem;
        setVideos((prev) => mergeUniqueTracks([tr], prev));
        setRailSection((prev) => (prev === 'movies' || prev === 'football' ? 'cockpit' : prev));
        playVideoRef.current?.(tr, 'explore');
        setForceMusicFocusNonce((n) => n + 1);
      } else if (remoteCmd.action === 'queueTrack' && remoteCmd.payload?.id) {
        const tr = remoteCmd.payload as VideoItem;
        setVideos((prev) => {
          if (prev.some((x) => x.id === tr.id)) return prev;
          return [...prev, tr];
        });
        notifyApp(`➕ Đã xếp hàng đợi từ Remote: ${tr.title}`);
      } else if (remoteCmd.action === 'openMovie' && remoteCmd.payload?.slug) {
        setRailSection('movies');
        setMovieCommand({
          nonce: Date.now(),
          open: {
            slug: remoteCmd.payload.slug,
            source: remoteCmd.payload.source || 'kkphim',
          },
        });
      } else if (remoteCmd.action === 'openTv' && remoteCmd.payload?.query) {
        setRailSection('tv');
        setTvChannelCommand({ nonce: Date.now(), query: remoteCmd.payload.query });
      } else if (remoteCmd.action === 'openFootball') {
        setRailSection('football');
        setFootballCommand({
          nonce: Date.now(),
          query: remoteCmd.payload?.query,
          source: remoteCmd.payload?.source,
          match: remoteCmd.payload?.match,
        });
      } else if (remoteCmd.action === 'openNews') {
        setRailSection('news');
        setNewsAutoPlayNonce((n) => n + 1);
      } else if (remoteCmd.action === 'playPause') {
        setRemoteTogglePlayNonce((n) => n + 1);
      } else if (remoteCmd.action === 'next') {
        setRailSection((prev) => (prev === 'movies' || prev === 'football' ? 'cockpit' : prev));
        handleNextRef.current?.();
      } else if (remoteCmd.action === 'prev') {
        setRailSection((prev) => (prev === 'movies' || prev === 'football' ? 'cockpit' : prev));
        handlePrevRef.current?.();
      } else if (remoteCmd.action === 'switchScreen' && remoteCmd.payload?.screen) {
        setRailSection(remoteCmd.payload.screen as RailSection);
      } else if (remoteCmd.action === 'toggleTheme') {
        handleToggleDayNight();
      } else if (remoteCmd.action === 'toggleHud') {
        setHudOpenNonce((n) => n + 1);
      } else if (remoteCmd.action === 'toggleViewMode') {
        handleViewModeChange(viewModeRef.current === 'classic' ? 'ytmusic' : 'classic');
      } else if (remoteCmd.action === 'toggleFavorite') {
        toggleFavoriteCurrentRef.current?.();
      } else if (remoteCmd.action === 'toggleShuffle') {
        setIsShuffle((s) => !s);
      } else if (remoteCmd.action === 'toggleRepeat') {
        handleToggleRepeatRef.current?.();
      } else if (remoteCmd.action === 'cycleUiScale') {
        setUiScale((prev) =>
          prev === 'compact'
            ? 'normal'
            : prev === 'normal'
            ? 'large'
            : prev === 'large'
            ? 'xlarge'
            : prev === 'xlarge'
            ? 'carplay'
            : 'compact'
        );
      } else if (
        remoteCmd.action === 'seekRelative' ||
        remoteCmd.action === 'toggleFullscreen' ||
        remoteCmd.action === 'mapControl' ||
        remoteCmd.action === 'scrollPage' ||
        remoteCmd.action === 'tvZap' ||
        remoteCmd.action === 'newsNav' ||
        remoteCmd.action === 'toggleVoiceAlert' ||
        remoteCmd.action === 'cycleDockMode'
      ) {
        setRemoteUiCommand({
          id: remoteCmd.id || `rui-${Date.now()}`,
          action: remoteCmd.action,
          payload: remoteCmd.payload,
        });
      }
    },
    onRemoteNav: (nav) => {
      setRailSection('cockpit');
      setIncomingNavTarget(nav);
    },
  });

  // Send-to-Car cá nhân qua Mã Đồng Bộ (chỉ đọc pendingNav cá nhân, KHÔNG nhận lệnh điều khiển giải trí ẩn danh!)
  useEffect(() => {
    if (syncCode.length < 4 || copilotCode) return;
    let cancelled = false;
    let timer: number | null = null;

    const checkRemote = async () => {
      if (cancelled || document.visibilityState !== 'visible') return;
      const { pendingNav } = await pollCarRemoteState(syncCode);
      if (cancelled) return;

      if (pendingNav && pendingNav.id && lastSeenNavIdRef.current !== pendingNav.id) {
        let isSelfSent = false;
        try {
          isSelfSent = sessionStorage.getItem('carhub_self_sent_nav_id') === pendingNav.id;
        } catch {}
        const sentMs = Date.parse(pendingNav.sentAt || '');
        const isFresh = isNaN(sentMs) || Date.now() - sentMs < 20 * 60 * 1000;
        if (!isSelfSent && isFresh) {
          lastSeenNavIdRef.current = pendingNav.id;
          setIncomingNavTarget(pendingNav);
          setRemoteBoostUntil(Date.now() + 10 * 60 * 1000);
        }
      }
    };

    const scheduleNext = () => {
      if (cancelled) return;
      // Tiết kiệm 60% lượt đọc KV khi nhàn rỗi (60s), tăng tốc 6s khi vừa gửi điểm đến
      const delay = Date.now() < remoteBoostUntil ? 6000 : 60000;
      timer = window.setTimeout(async () => {
        await checkRemote();
        scheduleNext();
      }, delay);
    };

    scheduleNext();
    const onVis = () => {
      if (document.visibilityState === 'visible') checkRemote();
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      cancelled = true;
      if (timer !== null) window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [syncCode, copilotCode, remoteBoostUntil]);

  const handleConsumeIncomingNav = useCallback(() => {
    setIncomingNavTarget(null);
    if (syncCode.length >= 4) {
      clearPendingNav(syncCode).catch(() => {});
    }
  }, [syncCode]);

  const handleSavePlace = useCallback((place: SavedPlace) => {
    setSavedPlaces((prev) => {
      if (place.slot === 'home' || place.slot === 'work') {
        const filtered = prev.filter((p) => p.slot !== place.slot);
        return [place, ...filtered];
      }
      const filtered = prev.filter((p) => p.id !== place.id);
      return [place, ...filtered].slice(0, 20);
    });
  }, []);

  const handleRemoveSavedPlace = useCallback((id: string) => {
    setSavedPlaces((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const playVideo = useCallback(
    (video: VideoItem, sourceOverride?: QueueSource, playlistId?: string) => {
      if (sourceOverride) {
        setQueueSource(sourceOverride);
      }
      if (playlistId) {
        setActiveQueuePlaylistId(playlistId);
      }
      setCurrentVideo(video);
      setStreamData(buildEmbedStreamData(video));

      try {
        localStorage.setItem('carhub_last_video', JSON.stringify(video));
      } catch {}

      setHistory((prev) => {
        const filtered = prev.filter((item) => item.id !== video.id);
        return [video, ...filtered].slice(0, 50);
      });
    },
    []
  );

  const loadCategory = useCallback(
    async (catId: string, query: string, isInitialStartup = false) => {
      searchAbortRef.current?.abort();
      const controller = new AbortController();
      searchAbortRef.current = controller;

      setSelectedCategory(catId);
      setSearchQuery('');
      setIsLoadingVideos(true);
      setNextContinuation(null);

      try {
        localStorage.setItem('carhub_last_category', catId);
      } catch {}

      if (!isInitialStartup) {
        setQueueSource('explore');
      }

      try {
        const result = await searchVideos(query, null, controller.signal);
        if (controller.signal.aborted) return;
        if (result.items.length > 0) {
          setVideos(result.items);
          setNextContinuation(result.nextContinuation);
          try {
            localStorage.setItem(
              'carhub_cached_videos_meta',
              JSON.stringify({ cat: catId, source: 'youtube', ts: Date.now() })
            );
          } catch {}
          if (!currentVideoRef.current || !isInitialStartup) {
            playVideo(result.items[0], 'explore');
          }
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          console.error('Failed to load category', err);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoadingVideos(false);
        }
      }
    },
    [playVideo]
  );

  useEffect(() => {
    if (copilotCode) {
      setIsLoadingVideos(false);
      return;
    }
    const startCat = selectedCategory || 'remix';
    try {
      const metaRaw = localStorage.getItem('carhub_cached_videos_meta');
      if (metaRaw && videosRef.current.length >= 6 && currentVideoRef.current) {
        const meta = JSON.parse(metaRaw);
        if (
          meta?.cat === startCat &&
          typeof meta?.ts === 'number' &&
          Date.now() - meta.ts < 30 * 60 * 1000
        ) {
          setIsLoadingVideos(false);
          return;
        }
      }
    } catch {}
    loadCategory(startCat, getCategoryQuery(startCat), true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [copilotCode]);

  useEffect(() => {
    const onOnline = () => {
      if (videos.length === 0) {
        const cat = selectedCategory || 'remix';
        loadCategory(cat, getCategoryQuery(cat), true);
      }
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [videos.length, selectedCategory, loadCategory]);

  const handleSearch = useCallback(
    async (query: string) => {
      const cleanQuery = query.trim();
      if (!cleanQuery) return;

      searchAbortRef.current?.abort();
      const controller = new AbortController();
      searchAbortRef.current = controller;

      setSearchQuery(cleanQuery);
      setSelectedCategory('');
      setQueueSource('explore');
      setIsLoadingVideos(true);
      setNextContinuation(null);

      setRailSection('browse');

      setRecentSearches((prev) => {
        const filtered = prev.filter((item) => item.toLowerCase() !== cleanQuery.toLowerCase());
        return [cleanQuery, ...filtered].slice(0, 10);
      });

      try {
        const result = await searchVideos(cleanQuery, null, controller.signal);
        if (controller.signal.aborted) return;
        setVideos(result.items);
        setNextContinuation(result.nextContinuation);
        if (result.items.length > 0) {
          playVideo(result.items[0], 'explore');
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          console.error('Search failed', err);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoadingVideos(false);
        }
      }
    },
    [playVideo]
  );

  // Upgrade #5: Bật Đài phát thông minh (Auto-Mix) cho YouTube
  const handleStartAutoMix = useCallback(async () => {
    if (!currentVideo || isLoadingMix) return;
    setIsLoadingMix(true);
    try {
      const related = await fetchRadioMix(
        currentVideo.id,
        currentVideo.title,
        currentVideo.uploaderName
      );
      if (related.length > 0) {
        const newMix = [currentVideo, ...related.filter((r) => r.id !== currentVideo.id)];
        setMixVideos(newMix);
        setQueueSource('mix');
      }
    } catch (err) {
      console.error('Auto-mix failed', err);
    } finally {
      setIsLoadingMix(false);
    }
  }, [currentVideo, isLoadingMix]);

  const loadMoreExplore = useCallback(async (): Promise<VideoItem[]> => {
    if (!nextContinuation || isLoadingMore) return [];
    setIsLoadingMore(true);
    const activeQuery = selectedCategory
      ? getCategoryQuery(selectedCategory)
      : searchQuery || 'nhạc hay trên ô tô';

    try {
      const existingIds = new Set(videosRef.current.map((v) => v.id));
      let cursor: string | null = nextContinuation;
      let appended: VideoItem[] = [];

      for (let step = 0; step < 2 && cursor; step++) {
        const result = await searchVideos(activeQuery, cursor);
        const fresh = result.items.filter((item) => {
          if (existingIds.has(item.id)) return false;
          existingIds.add(item.id);
          return true;
        });
        if (fresh.length > 0) {
          appended = [...appended, ...fresh];
        }
        cursor = result.nextContinuation && result.nextContinuation !== cursor ? result.nextContinuation : null;
        if (appended.length > 0) break;
      }

      if (appended.length > 0) {
        setVideos((prev) => {
          const prevIds = new Set(prev.map((v) => v.id));
          const unique = appended.filter((item) => !prevIds.has(item.id));
          return [...prev, ...unique];
        });
      }
      setNextContinuation(cursor);
      return appended;
    } catch (err) {
      console.error('Load more failed', err);
      return [];
    } finally {
      setIsLoadingMore(false);
    }
  }, [nextContinuation, isLoadingMore, selectedCategory, searchQuery]);

  // Xác định danh sách phát đang hoạt động
  const activePlaylistObj = playlists.find((p) => p.id === activeQueuePlaylistId);
  const activePlaybackList =
    queueSource === 'mix' && mixVideos.length > 0
      ? mixVideos
      : queueSource === 'playlist' && activePlaylistObj && activePlaylistObj.items.length > 0
      ? activePlaylistObj.items
      : queueSource === 'favorites' && favorites.length > 0
      ? favorites
      : queueSource === 'history' && history.length > 0
      ? history
      : videos;

  const currentIndex = currentVideo
    ? activePlaybackList.findIndex((v) => v.id === currentVideo.id)
    : -1;

  // Tự động nối thêm bài cho cả Explore lẫn Auto-Mix khi gần hết danh sách!
  useEffect(() => {
    if (
      queueSource === 'explore' &&
      currentIndex >= 0 &&
      videos.length > 0 &&
      currentIndex >= videos.length - 3 &&
      nextContinuation &&
      !isLoadingMore
    ) {
      loadMoreExplore();
    } else if (
      queueSource === 'mix' &&
      currentVideo &&
      currentVideo.id !== 'offline_standby' &&
      mixVideos.length > 0 &&
      mixVideos.length < 120 &&
      currentIndex >= mixVideos.length - 2 &&
      !isLoadingMix
    ) {
      // Chống vòng lặp vô hạn khi mất mạng hoặc danh sách Mix đã đạt đỉnh trùng lặp
      const attemptKey = `${currentVideo.id}:${mixVideos.length}`;
      if (lastAutoMixAttemptRef.current === attemptKey) return;
      lastAutoMixAttemptRef.current = attemptKey;

      setIsLoadingMix(true);
      fetchRadioMix(
        currentVideo.id,
        currentVideo.title,
        currentVideo.uploaderName
      )
        .then((more) => {
          if (more.length > 0) {
            setMixVideos((prev) => mergeUniqueTracks(prev, more).slice(0, 120));
          }
        })
        .catch(() => {})
        .finally(() => setIsLoadingMix(false));
    }
  }, [
    queueSource,
    currentIndex,
    videos.length,
    nextContinuation,
    isLoadingMore,
    loadMoreExplore,
    currentVideo,
    mixVideos.length,
    isLoadingMix,
  ]);

  const handleNext = useCallback(async () => {
    const list = activePlaybackList;
    if (list.length === 0) return;

    if (isShuffle && list.length > 1) {
      let randIdx = Math.floor(Math.random() * list.length);
      if (randIdx === currentIndex) {
        randIdx = (currentIndex + 1) % list.length;
      }
      playVideo(list[randIdx]);
      return;
    }

    if (currentIndex >= 0 && currentIndex < list.length - 1) {
      playVideo(list[currentIndex + 1]);
      return;
    }

    if (queueSource === 'explore' && nextContinuation) {
      const more = await loadMoreExplore();
      if (more.length > 0) {
        playVideo(more[0], 'explore');
        return;
      }
    }

    if (repeatMode === 'all' || currentIndex === -1) {
      playVideo(list[0]);
    }
  }, [
    activePlaybackList,
    isShuffle,
    currentIndex,
    playVideo,
    queueSource,
    nextContinuation,
    loadMoreExplore,
    repeatMode,
  ]);

  const handlePrev = useCallback(() => {
    const list = activePlaybackList;
    if (list.length === 0) return;

    if (currentIndex > 0) {
      playVideo(list[currentIndex - 1]);
    } else if (repeatMode === 'all' && list.length > 1) {
      playVideo(list[list.length - 1]);
    } else {
      playVideo(list[0]);
    }
  }, [activePlaybackList, currentIndex, repeatMode, playVideo]);

  const handleToggleRepeat = useCallback(() => {
    setRepeatMode((prev) => {
      if (prev === 'off') return 'all';
      if (prev === 'all') return 'one';
      return 'off';
    });
  }, []);

  useCarHardwareControls({
    enabled: !currentVideo,
    streamData: null,
    isPlaying: false,
    currentTime: 0,
    duration: 0,
    onPlay: () => {
      if (!currentVideo && videos.length > 0) playVideo(videos[0], 'explore');
    },
    onPause: () => {},
    onTogglePlay: () => {
      if (!currentVideo && videos.length > 0) playVideo(videos[0], 'explore');
    },
    onNext: () => {
      if (!currentVideo && videos.length > 0) playVideo(videos[0], 'explore');
    },
    onPrev: () => {},
    onSeekRelative: () => {},
  });

  const isFavorite = currentVideo ? favorites.some((f) => f.id === currentVideo.id) : false;

  const toggleFavoriteTrack = useCallback((track: VideoItem) => {
    setFavorites((prev) => {
      const exists = prev.some((f) => f.id === track.id);
      return exists ? prev.filter((f) => f.id !== track.id) : [track, ...prev];
    });
  }, []);

  const toggleFavoriteCurrent = useCallback(() => {
    if (currentVideo) toggleFavoriteTrack(currentVideo);
  }, [currentVideo, toggleFavoriteTrack]);

  // Quản lý Playlist riêng (Upgrade #2)
  const handleToggleTrackInPlaylist = useCallback((playlistId: string, track: VideoItem) => {
    setPlaylists((prev) =>
      prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        const exists = pl.items.some((it) => it.id === track.id);
        return {
          ...pl,
          items: exists ? pl.items.filter((it) => it.id !== track.id) : [track, ...pl.items],
        };
      })
    );
  }, []);

  const handleCreatePlaylist = useCallback((name: string, icon: string): string => {
    const newId = `pl-${Date.now()}`;
    setPlaylists((prev) => [...prev, { id: newId, name, icon, items: [] }]);
    return newId;
  }, []);

  const handleDeletePlaylist = useCallback(
    (playlistId: string) => {
      setPlaylists((prev) => prev.filter((pl) => pl.id !== playlistId));
      if (selectedPlaylistId === playlistId) setSelectedPlaylistId('favorites');
      if (activeQueuePlaylistId === playlistId && queueSource === 'playlist') {
        setQueueSource('explore');
      }
    },
    [selectedPlaylistId, activeQueuePlaylistId, queueSource]
  );

  const handleClearHistory = useCallback(() => {
    setHistory([]);
    if (queueSource === 'history') {
      setQueueSource('explore');
    }
  }, [queueSource]);

  const hasNext =
    activePlaybackList.length > 1 ||
    repeatMode === 'all' ||
    (queueSource === 'explore' && Boolean(nextContinuation));
  const hasPrev = activePlaybackList.length > 0;

  const selectedBrowsePlaylist = playlists.find((p) => p.id === selectedPlaylistId);
  const browseVideos =
    railSection === 'favorites'
      ? selectedPlaylistId === 'favorites'
        ? favorites
        : selectedBrowsePlaylist?.items || []
      : railSection === 'history'
      ? history
      : videos;

  const totalSavedCount =
    favorites.length + playlists.reduce((sum, p) => sum + p.items.length, 0);

  // Refs trỏ tới hàm phát/chuyển bài mới nhất cho Co-Pilot & P2P Remote
  const playVideoRef = useRef(playVideo);
  playVideoRef.current = playVideo;
  const handleNextRef = useRef(handleNext);
  handleNextRef.current = handleNext;
  const handlePrevRef = useRef(handlePrev);
  handlePrevRef.current = handlePrev;
  const viewModeRef = useRef(viewMode);
  viewModeRef.current = viewMode;
  const toggleFavoriteCurrentRef = useRef(toggleFavoriteCurrent);
  toggleFavoriteCurrentRef.current = toggleFavoriteCurrent;
  const handleToggleRepeatRef = useRef(handleToggleRepeat);
  handleToggleRepeatRef.current = handleToggleRepeat;

  // Trợ lý Giọng Nói Đa Năng Toàn App VF5
  const handleVoiceCommand = useCallback(
    (intent: VoiceCommandIntent): boolean => {
      const getLastCoords = () => {
        try {
          const saved = localStorage.getItem('carhub_last_coords');
          if (saved) {
            const p = JSON.parse(saved);
            if (typeof p.lat === 'number' && typeof p.lon === 'number') return p;
          }
        } catch {}
        return { lat: 21.0285, lon: 105.8542 };
      };

      if (intent.type === 'navigate_home') {
        const home = savedPlaces.find((p) => p.slot === 'home');
        setRailSection('cockpit');
        if (home) {
          setIncomingNavTarget({
            id: `voice-home-${Date.now()}`,
            name: home.name || 'Nhà riêng',
            subtitle: home.subtitle || 'Điểm đã ghim',
            lat: home.lat,
            lon: home.lon,
            sentAt: new Date().toISOString(),
          });
        } else {
          notifyApp('🏠 Bạn chưa ghim địa chỉ Nhà riêng — mở Tìm điểm trên Bản đồ để ghim.');
        }
        return true;
      }

      if (intent.type === 'navigate_work') {
        const work = savedPlaces.find((p) => p.slot === 'work');
        setRailSection('cockpit');
        if (work) {
          setIncomingNavTarget({
            id: `voice-work-${Date.now()}`,
            name: work.name || 'Cơ quan',
            subtitle: work.subtitle || 'Điểm đã ghim',
            lat: work.lat,
            lon: work.lon,
            sentAt: new Date().toISOString(),
          });
        } else {
          notifyApp('🏢 Bạn chưa ghim địa chỉ Cơ quan — mở Tìm điểm trên Bản đồ để ghim.');
        }
        return true;
      }

      if (intent.type === 'find_ev') {
        setRailSection('cockpit');
        const c = getLastCoords();
        fetch(`/api/places?mode=ev&lat=${c.lat.toFixed(4)}&lon=${c.lon.toFixed(4)}`)
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => {
            const first = Array.isArray(d?.items) ? d.items[0] : null;
            if (first) {
              setIncomingNavTarget({
                id: `voice-ev-${Date.now()}`,
                name: first.name || 'Trạm sạc VinFast gần nhất',
                subtitle: first.subtitle || '',
                lat: first.lat,
                lon: first.lon,
                sentAt: new Date().toISOString(),
              });
            } else {
              notifyApp('⚡ Không tìm thấy trạm sạc gần vị trí hiện tại.');
            }
          })
          .catch(() => {
            notifyApp('⚠️ Mất kết nối mạng khi tìm trạm sạc gần nhất.');
          });
        return true;
      }

      if (intent.type === 'find_poi') {
        setRailSection('cockpit');
        const c = getLastCoords();
        fetch(`/api/places?mode=${encodeURIComponent(intent.mode)}&lat=${c.lat.toFixed(4)}&lon=${c.lon.toFixed(4)}`)
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => {
            const first = Array.isArray(d?.items) ? d.items[0] : null;
            if (first) {
              setIncomingNavTarget({
                id: `voice-poi-${Date.now()}`,
                name: first.name || intent.label,
                subtitle: first.subtitle || '',
                lat: first.lat,
                lon: first.lon,
                sentAt: new Date().toISOString(),
              });
            } else {
              notifyApp(`📍 Không tìm thấy ${intent.label.toLowerCase()} quanh vị trí hiện tại.`);
            }
          })
          .catch(() => {
            notifyApp(`⚠️ Mất kết nối mạng khi tìm ${intent.label.toLowerCase()}.`);
          });
        return true;
      }

      if (intent.type === 'media_control') {
        if (intent.action === 'pause') {
          setRemoteUiCommand({ id: `vc-${Date.now()}`, action: 'pauseMedia' });
          notifyApp('⏸️ Đã tạm dừng phát');
        } else if (intent.action === 'play') {
          setRemoteUiCommand({ id: `vc-${Date.now()}`, action: 'playMedia' });
          notifyApp('▶️ Tiếp tục phát');
        } else if (intent.action === 'next') {
          handleNextRef.current();
          notifyApp('⏭️ Đã chuyển sang bài tiếp theo');
        } else if (intent.action === 'prev') {
          handlePrevRef.current();
          notifyApp('⏮️ Đã quay lại bài trước');
        } else if (intent.action === 'mix') {
          handleStartAutoMix();
          notifyApp('📻 Đang bật Đài phát tự động Auto-Mix...');
        } else if (intent.action === 'shuffle') {
          setIsShuffle((prev) => {
            const next = !prev;
            notifyApp(next ? '🔀 Đã bật Phát ngẫu nhiên' : '➡️ Đã tắt Phát ngẫu nhiên');
            return next;
          });
        } else if (intent.action === 'favorite') {
          toggleFavoriteCurrentRef.current();
          notifyApp('❤️ Đã cập nhật Yêu thích cho bài hiện tại');
        }
        return true;
      }

      if (intent.type === 'switch_screen') {
        setRailSection(intent.screen);
        return true;
      }

      if (intent.type === 'set_view_mode') {
        handleViewModeChange(intent.mode);
        notifyApp(
          intent.mode === 'classic'
            ? '🎬 Đã chuyển sang chế độ Xem Video'
            : '🎵 Đã chuyển sang chế độ Chỉ nghe nhạc'
        );
        return true;
      }

      if (intent.type === 'adjust_scale') {
        const order: UiScale[] = ['compact', 'normal', 'large', 'xlarge', 'carplay'];
        setUiScale((prev) => {
          const idx = order.indexOf(prev);
          const cur = idx >= 0 ? idx : 3;
          const nextIdx =
            intent.dir === 'up' ? Math.min(order.length - 1, cur + 1) : Math.max(0, cur - 1);
          const next = order[nextIdx];
          const pctMap: Record<UiScale, string> = {
            compact: '92%',
            normal: '108%',
            large: '124%',
            xlarge: '140% To VF5',
            carplay: '158% Siêu Đại 8"',
          };
          notifyApp(`🔍 Cỡ chữ giao diện: ${pctMap[next]}`);
          return next;
        });
        return true;
      }

      if (intent.type === 'open_tools') {
        setRemoteUiCommand({
          id: `vc-tools-${Date.now()}`,
          action: 'openTools',
          payload: { tab: intent.tab },
        });
        return true;
      }

      if (intent.type === 'navigate_place') {
        setRailSection('cockpit');
        const c = getLastCoords();
        fetch(
          `/api/places?q=${encodeURIComponent(intent.query)}&lat=${c.lat.toFixed(4)}&lon=${c.lon.toFixed(4)}`
        )
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => {
            const first = Array.isArray(d?.items) ? d.items[0] : null;
            if (first) {
              setIncomingNavTarget({
                id: `voice-nav-${Date.now()}`,
                name: first.name || intent.query,
                subtitle: first.subtitle || '',
                lat: first.lat,
                lon: first.lon,
                sentAt: new Date().toISOString(),
              });
            } else {
              notifyApp(`📍 Không tìm thấy địa điểm "${intent.query}".`);
            }
          })
          .catch(() => {
            notifyApp('⚠️ Mất kết nối mạng khi tìm địa điểm dẫn đường.');
          });
        return true;
      }

      if (intent.type === 'search_movie') {
        setRailSection('movies');
        if (intent.query) {
          setMovieCommand({ nonce: Date.now(), search: intent.query });
        }
        return true;
      }

      if (intent.type === 'open_football') {
        setRailSection('football');
        setFootballCommand({
          nonce: Date.now(),
          query: intent.query,
          source: intent.source,
        });
        notifyApp(
          intent.query
            ? `⚽ Đang tìm trận bóng đá "${intent.query}"...`
            : '⚽ Đang mở Bóng Đá Trực Tiếp 5 nguồn BLV Việt...'
        );
        return true;
      }

      if (intent.type === 'open_tv') {
        setRailSection('tv');
        if (intent.channelQuery) {
          setTvChannelCommand({ nonce: Date.now(), query: intent.channelQuery });
        }
        return true;
      }

      if (intent.type === 'open_news') {
        setRailSection('news');
        setNewsAutoPlayNonce((n) => n + 1);
        return true;
      }

      if (intent.type === 'open_hud') {
        setHudOpenNonce((n) => n + 1);
        return true;
      }

      if (intent.type === 'set_theme') {
        setMapTheme(intent.theme === 'light' ? 'vector3d' : 'dark3d');
        return true;
      }

      return false;
    },
    [savedPlaces, notifyApp, handleStartAutoMix, handleViewModeChange]
  );

  // Chế độ Co-Pilot Hàng Ghế Sau (Lazy-loaded: chỉ tải JS này trên điện thoại hành khách quét QR ?copilot=CODE!)
  if (copilotCode) {
    return (
      <Suspense fallback={<div className="w-screen h-screen bg-slate-950" />}>
        <LazyCoPilotRemoteView
          initialCode={copilotCode}
          onExitCoPilot={() => {
            setCopilotCode('');
            try {
              const u = new URL(window.location.href);
              u.searchParams.delete('copilot');
              window.history.replaceState({}, '', u.toString());
            } catch {}
          }}
        />
      </Suspense>
    );
  }

  const theme = getCarTheme(isLightTheme);
  // Luôn mở thẳng Cockpit & VideoPlayer ngay khung hình đầu tiên (0ms chờ /api/search, nạp Bản đồ 3D song song với danh sách nhạc!)
  const activeVideo = currentVideo || (isLoadingVideos ? LOADING_STANDBY_VIDEO : OFFLINE_STANDBY_VIDEO);
  const activeStreamData = currentVideo
    ? streamData || buildEmbedStreamData(currentVideo)
    : buildEmbedStreamData(activeVideo);
  const isInitialMusicLoading = !currentVideo && isLoadingVideos;
  const isMusicOffline = !currentVideo && !isLoadingVideos;

  const handleRetryInitialMusic = useCallback(() => {
    const cat = selectedCategory || 'remix';
    loadCategory(cat, getCategoryQuery(cat), false);
  }, [selectedCategory, loadCategory]);

  return (
    <div
      className={`car-app-shell w-full ${theme.shell} flex flex-col overflow-hidden transition-colors duration-300`}
    >
      <main className="flex-1 min-h-0 w-full h-full">
        <VideoPlayer
          streamData={activeStreamData}
          isLoading={isInitialMusicLoading}
          isMusicOffline={isMusicOffline}
          onRetryInitialMusic={handleRetryInitialMusic}
          railSection={railSection}
          onChangeRailSection={setRailSection}
          onNext={handleNext}
          onPrev={handlePrev}
          hasNext={hasNext}
          hasPrev={hasPrev}
          isFavorite={isFavorite}
          onToggleFavorite={toggleFavoriteCurrent}
          viewMode={viewMode}
          onViewModeChange={handleViewModeChange}
          isShuffle={isShuffle}
          onToggleShuffle={() => setIsShuffle((s) => !s)}
          repeatMode={repeatMode}
          onToggleRepeat={handleToggleRepeat}
          playbackQueue={activePlaybackList}
          browseVideos={browseVideos}
          queueSource={queueSource}
          currentVideoId={activeVideo.id}
          onSelectQueueVideo={(v) => playVideo(v)}
          onSelectBrowseVideo={(v, source, plId) => {
            playVideo(v, source, plId);
            setRailSection('nowPlaying');
          }}
          isLoadingBrowse={railSection === 'browse' && isLoadingVideos}
          hasMoreExplore={Boolean(nextContinuation)}
          isLoadingMoreExplore={isLoadingMore}
          onLoadMoreExplore={loadMoreExplore}
          selectedCategory={selectedCategory}
          onSelectCategory={(catId, q) => loadCategory(catId, q, false)}
          searchQuery={searchQuery}
          favoritesCount={totalSavedCount}
          favoritesOnlyCount={favorites.length}
          historyCount={history.length}
          onClearHistory={handleClearHistory}
          onOpenSearchModal={handleOpenSearchModal}
          uiScale={uiScale}
          onChangeUiScale={setUiScale}
          carplayLeftBarMode={carplayLeftBarMode}
          carplayLeftBarPx={carplayLeftBarPx}
          onChangeCarplayLeftBarMode={handleChangeCarplayLeftBarMode}
          autoSkipEnabled={autoSkipEnabled}
          onToggleAutoSkip={() => setAutoSkipEnabled((v) => !v)}
          playlists={playlists}
          selectedPlaylistId={selectedPlaylistId}
          onSelectPlaylistId={setSelectedPlaylistId}
          syncCode={syncCode}
          onSaveSyncCode={setSyncCode}
          onOpenSyncModal={handleOpenSyncModal}
          onBoostRemotePolling={handleBoostRemotePolling}
          nightMode={nightMode}
          isNightDimmed={isNightDimmed}
          onCycleNightMode={handleToggleDayNight}
          mapTheme={mapTheme}
          onChangeMapTheme={setMapTheme}
          isLightTheme={isLightTheme}
          isMixActive={queueSource === 'mix'}
          isLoadingMix={isLoadingMix}
          onStartAutoMix={handleStartAutoMix}
          savedPlaces={savedPlaces}
          onSavePlace={handleSavePlace}
          onRemoveSavedPlace={handleRemoveSavedPlace}
          incomingNavTarget={incomingNavTarget}
          onConsumeIncomingNav={handleConsumeIncomingNav}
          turboMode={turboMode}
          onToggleTurboMode={() => {
            setTurboMode((prev) => {
              const next = !prev;
              notifyApp(
                next
                  ? '⚡ Đã bật Chế độ Siêu Mượt CarPlay (0% Blur GPU • Tối ưu WebGL)'
                  : '✨ Đã tắt Chế độ Siêu Mượt (bật lại hiệu ứng nền & nhà 3D đầy đủ)'
              );
              return next;
            });
          }}
          syncPullNonce={syncPullNonce}
          movieCommand={movieCommand}
          footballCommand={footballCommand}
          tvChannelCommand={tvChannelCommand}
          newsAutoPlayNonce={newsAutoPlayNonce}
          hudOpenNonce={hudOpenNonce}
          remoteTogglePlayNonce={remoteTogglePlayNonce}
          forceMusicFocusNonce={forceMusicFocusNonce}
          remoteUiCommand={remoteUiCommand}
          noTouchMode={noTouchMode}
          onToggleNoTouchMode={handleToggleNoTouchMode}
          externalNotice={externalNotice}
          onStartRouteToTarget={setIncomingNavTarget}
          remoteHost={remoteHost}
        />
      </main>

      {isSearchModalOpen && (
        <Suspense fallback={null}>
          <LazyCarSearchModal
            isOpen={isSearchModalOpen}
            onClose={() => {
              setIsSearchModalOpen(false);
              setStartVoiceOnOpen(false);
            }}
            onSearch={handleSearch}
            onVoiceCommand={handleVoiceCommand}
            initialQuery={searchQuery}
            recentSearches={recentSearches}
            onClearRecentSearches={() => setRecentSearches([])}
            onRemoveRecentSearch={(itemToRemove) =>
              setRecentSearches((prev) => prev.filter((item) => item !== itemToRemove))
            }
            variant={viewMode}
            startVoice={startVoiceOnOpen}
            isLightTheme={isLightTheme}
          />
        </Suspense>
      )}

      {syncModalOpen && (
        <Suspense fallback={null}>
          <LazyPlaylistSyncModal
            isOpen={syncModalOpen}
            mode={syncModalMode}
            onClose={() => setSyncModalOpen(false)}
            onSwitchMode={setSyncModalMode}
            currentTrack={currentVideo}
            favorites={favorites}
            onToggleFavoriteTrack={toggleFavoriteTrack}
            playlists={playlists}
            onToggleTrackInPlaylist={handleToggleTrackInPlaylist}
            onCreatePlaylist={handleCreatePlaylist}
            onDeletePlaylist={handleDeletePlaylist}
            savedPlaces={savedPlaces}
            syncCode={syncCode}
            onSaveSyncCode={(code, skipAutoPush) => {
              if (skipAutoPush) suppressNextAutoPushRef.current = true;
              setSyncCode(code);
            }}
            onApplyPulledData={applyPulledSync}
            isLightTheme={isLightTheme}
          />
        </Suspense>
      )}
    </div>
  );
};
