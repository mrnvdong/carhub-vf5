import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Trophy,
  Search,
  X,
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  RefreshCw,
  Loader2,
  Headphones,
  Tv,
  Wifi,
  AlertCircle,
  ShieldCheck,
  ChevronRight,
  Radio,
} from 'lucide-react';
import {
  FootballExternalCommand,
  FootballMatch,
  FootballSourceId,
  FootballSportSpeedDoc,
  FootballStreamOption,
} from '../types';
import {
  FOOTBALL_SOURCES,
  fetchFootballMatches,
  getFootballSourceBadge,
  resolveFootballStreams,
} from '../services/football';
import { stripVietnameseTones } from '../services/voiceCommands';
import { getCarTheme } from '../utils/theme';

interface FootballViewProps {
  isLightTheme: boolean;
  onPauseOtherAudio: () => void;
  onNotifyToast: (msg: string) => void;
  drivingVideoLock?: boolean;
  currentSpeedKmh?: number | null;
  externalCommand?: FootballExternalCommand | null;
}

function supportsNativeHls(video: HTMLVideoElement | null): boolean {
  if (!video) return false;
  return Boolean(
    video.canPlayType('application/vnd.apple.mpegurl') ||
      video.canPlayType('application/x-mpegurl')
  );
}

function parseFootballClearKeys(rawKey?: string): Record<string, string> | null {
  if (!rawKey) return null;
  const trimmed = rawKey.trim();
  const m = trimmed.match(/^([0-9a-fA-F]{16,64}):([0-9a-fA-F]{16,64})$/);
  if (m) {
    return { [m[1].toLowerCase()]: m[2].toLowerCase() };
  }
  return null;
}

function prefersClearHlsOnBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIosLike =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && (navigator as any).maxTouchPoints > 1);
  if (isIosLike) return true;
  return typeof navigator.requestMediaKeySystemAccess !== 'function';
}

function pickBestInitialStreamIndex(list: FootballStreamOption[]): number {
  if (!Array.isArray(list) || list.length === 0) return 0;
  if (!prefersClearHlsOnBrowser()) return 0;
  const hlsIdx = list.findIndex((s) => !s.isDash && !s.clearKey && !/\.mpd(\?|#|$)/i.test(s.url));
  return hlsIdx >= 0 ? hlsIdx : 0;
}

const TeamCrest: React.FC<{
  src: string;
  name: string;
  sizeClass?: string;
  isLightTheme: boolean;
}> = ({ src, name, sizeClass = 'w-7 h-7', isLightTheme }) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (src && !failed) {
    return (
      <img
        src={src}
        alt=""
        loading="lazy"
        onError={() => setFailed(true)}
        className={`${sizeClass} rounded-full object-contain p-0.5 shrink-0 border ${
          isLightTheme ? 'bg-slate-100 border-slate-300' : 'bg-white/10 border-white/15'
        }`}
      />
    );
  }

  const initial = (name.trim().charAt(0) || 'F').toUpperCase();
  return (
    <span
      aria-hidden="true"
      className={`${sizeClass} rounded-full shrink-0 border flex items-center justify-center text-[0.7rem] font-black ${
        isLightTheme
          ? 'bg-slate-200 border-slate-300 text-slate-700'
          : 'bg-white/10 border-white/15 text-white/80'
      }`}
    >
      {initial}
    </span>
  );
};

export const FootballView: React.FC<FootballViewProps> = ({
  isLightTheme,
  onPauseOtherAudio,
  onNotifyToast,
  drivingVideoLock = false,
  currentSpeedKmh = null,
  externalCommand = null,
}) => {
  const theme = getCarTheme(isLightTheme);

  const [selectedSource, setSelectedSource] = useState<'all' | FootballSourceId>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'live'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [matches, setMatches] = useState<FootballMatch[]>([]);
  const [sourceStats, setSourceStats] = useState<
    Record<string, { ok: boolean; count: number; live: number; error?: string }>
  >({});
  const [sportSpeed, setSportSpeed] = useState<FootballSportSpeedDoc | null>(null);
  const [isLoadingList, setIsLoadingList] = useState<boolean>(true);
  const [listError, setListError] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number>(0);

  // Active Match & Playback State
  const [activeMatch, setActiveMatch] = useState<FootballMatch | null>(null);
  const [streams, setStreams] = useState<FootballStreamOption[]>([]);
  const [activeStreamIdx, setActiveStreamIdx] = useState<number>(0);
  const [useProxy, setUseProxy] = useState<boolean>(false);
  const [isResolvingStreams, setIsResolvingStreams] = useState<boolean>(false);
  const [isBuffering, setIsBuffering] = useState<boolean>(false);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [audioOnlyMode, setAudioOnlyMode] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [playError, setPlayError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState<number>(0);
  const [passengerUnlocked, setPassengerUnlocked] = useState<boolean>(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const lastTapRef = useRef<number>(0);
  const hlsRef = useRef<any>(null);
  const shakaRef = useRef<any>(null);
  const listAbortRef = useRef<AbortController | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);
  const isCleaningUpRef = useRef<boolean>(false);
  const playSeqRef = useRef<number>(0);
  const handledCmdNonceRef = useRef<number>(0);
  const autoFailoverTriedRef = useRef<Set<string>>(new Set());

  const onPauseOtherAudioRef = useRef(onPauseOtherAudio);
  onPauseOtherAudioRef.current = onPauseOtherAudio;
  const onNotifyToastRef = useRef(onNotifyToast);
  onNotifyToastRef.current = onNotifyToast;

  const isSpeedLocked = Boolean(
    drivingVideoLock &&
      !audioOnlyMode &&
      !passengerUnlocked &&
      currentSpeedKmh !== null &&
      currentSpeedKmh > 15
  );

  const toggleFullscreen = useCallback(() => {
    const stage = stageBoxRef.current;
    const video = videoRef.current as any;
    setIsFullscreen((prev) => {
      const next = !prev;
      if (next) {
        if (stage && typeof stage.requestFullscreen === 'function') {
          stage.requestFullscreen().catch(() => {
            if (!audioOnlyMode && video && typeof video.webkitEnterFullscreen === 'function') {
              try {
                video.webkitEnterFullscreen();
              } catch {}
            }
          });
        } else if (!audioOnlyMode && video && typeof video.webkitEnterFullscreen === 'function') {
          try {
            video.webkitEnterFullscreen();
          } catch {}
        }
      } else if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
        document.exitFullscreen().catch(() => {});
      }
      return next;
    });
  }, [audioOnlyMode]);

  // Escape & browser fullscreenchange sync
  useEffect(() => {
    const onFsChange = () => {
      const fsEl = document.fullscreenElement;
      if (!fsEl && isFullscreen && stageBoxRef.current) {
        // Khi người dùng bấm Esc thoát native fullscreen -> đồng bộ thoát khỏi CSS fullscreen
        setIsFullscreen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) {
        setIsFullscreen(false);
        if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
          document.exitFullscreen().catch(() => {});
        }
      }
    };
    const onWebkitEnd = () => {
      setIsFullscreen(false);
    };
    const vid = videoRef.current;
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKey);
    vid?.addEventListener('webkitendfullscreen', onWebkitEnd);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKey);
      vid?.removeEventListener('webkitendfullscreen', onWebkitEnd);
    };
  }, [isFullscreen]);

  // Load match list
  const loadMatches = useCallback(
    async (source: 'all' | FootballSourceId, forceRefresh = false) => {
      listAbortRef.current?.abort();
      const ctrl = new AbortController();
      listAbortRef.current = ctrl;

      if (matches.length === 0 || forceRefresh) {
        setIsLoadingList(true);
      }
      setListError(null);

      const { data, error } = await fetchFootballMatches(source, ctrl.signal, forceRefresh);
      if (ctrl.signal.aborted) return;

      setIsLoadingList(false);
      if (!data) {
        setListError(error || 'Không tải được danh sách trận đấu trực tiếp.');
        return;
      }

      setMatches(data.matches);
      setSourceStats(data.sourceStats || {});
      if (data.sportSpeed) setSportSpeed(data.sportSpeed);
      setLastUpdatedAt(data.updatedAt || Date.now());

      // Cập nhật tỷ số & phút mới nhất cho trận đang xem (không làm gián đoạn luồng video!)
      setActiveMatch((prev) => {
        if (!prev) return prev;
        const fresh = data.matches.find((m) => m.id === prev.id);
        if (!fresh) return prev;
        return {
          ...prev,
          homeScore: fresh.homeScore,
          awayScore: fresh.awayScore,
          matchMinute: fresh.matchMinute,
          isLive: fresh.isLive,
        };
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  useEffect(() => {
    loadMatches(selectedSource, false);
    return () => {
      listAbortRef.current?.abort();
    };
  }, [selectedSource, loadMatches]);

  // Tự động cập nhật tỷ số & trận đang đấu mỗi 60s khi tab hiển thị
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadMatches(selectedSource, true);
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [selectedSource, loadMatches]);

  // Chọn trận & phân giải luồng HLS
  const handleSelectMatch = useCallback((match: FootballMatch) => {
    onPauseOtherAudioRef.current();
    streamAbortRef.current?.abort();
    const ctrl = new AbortController();
    streamAbortRef.current = ctrl;

    autoFailoverTriedRef.current = new Set();
    setActiveMatch(match);
    setPlayError(null);
    setActiveStreamIdx(0);
    setPassengerUnlocked(false);

    const preloaded = match.streams && match.streams.length > 0 ? match.streams : [];
    if (preloaded.length > 0) {
      const initIdx = pickBestInitialStreamIndex(preloaded);
      setStreams(preloaded);
      setActiveStreamIdx(initIdx);
      setUseProxy(Boolean(preloaded[initIdx]?.needsProxy));
      setIsResolvingStreams(false);
    } else {
      setStreams([]);
      setIsResolvingStreams(true);
    }

    // Luôn gọi /api/football?action=streams để lấy token tươi nhất (hoặc resolve Gà Vàng / Xôi Lạc / SportXZ)
    resolveFootballStreams(match, ctrl.signal).then(({ streams: resolved, error }) => {
      if (ctrl.signal.aborted) return;
      setIsResolvingStreams(false);
      if (resolved.length > 0) {
        setStreams((cur) => {
          // Nếu luồng preloaded đầu tiên trùng URL với luồng mới -> giữ nguyên tránh reload giật hình!
          if (cur.length > 0 && resolved[0].url === cur[0].url && resolved.length === cur.length) {
            return cur;
          }
          const initIdx = pickBestInitialStreamIndex(resolved);
          setActiveStreamIdx(initIdx);
          setUseProxy(Boolean(resolved[initIdx]?.needsProxy));
          return resolved;
        });
        setPlayError(null);
      } else if (preloaded.length === 0) {
        setPlayError(
          error || 'Trận đấu chưa có luồng trực tiếp — hãy thử nguồn khác hoặc quay lại gần giờ bóng lăn.'
        );
      }
    });
  }, []);

  // Xử lý lệnh từ Trợ lý giọng nói hoặc QR Co-Pilot
  useEffect(() => {
    if (!externalCommand || externalCommand.nonce === handledCmdNonceRef.current) return;
    handledCmdNonceRef.current = externalCommand.nonce;

    if (externalCommand.source) {
      setSelectedSource(externalCommand.source);
    }
    if (typeof externalCommand.query === 'string') {
      setSearchQuery(externalCommand.query);
      setStatusFilter('all');
    }
    if (externalCommand.match) {
      handleSelectMatch(externalCommand.match);
    }
  }, [externalCommand, handleSelectMatch]);

  const activeStream: FootballStreamOption | null = streams[activeStreamIdx] || null;

  // Dọn sạch hls.js, Shaka Player & video element (KHÔNG gọi v.load() sau removeAttribute('src') để tránh Safari bắn onError giả)
  const cleanupPlayer = useCallback(() => {
    isCleaningUpRef.current = true;
    playSeqRef.current += 1;
    if (hlsRef.current) {
      try {
        hlsRef.current.destroy();
      } catch {}
      hlsRef.current = null;
    }
    if (shakaRef.current) {
      try {
        shakaRef.current.destroy();
      } catch {}
      shakaRef.current = null;
    }
    const v = videoRef.current;
    if (v) {
      try {
        v.pause();
        v.removeAttribute('src');
      } catch {}
    }
    window.setTimeout(() => {
      isCleaningUpRef.current = false;
    }, 0);
  }, []);

  // Tự động chuyển Proxy -> Server BLV kế tiếp nếu CDN hiện tại lỗi
  const tryAutoFailover = useCallback(
    (failedStream: FootballStreamOption, wasProxy: boolean) => {
      if (!wasProxy && failedStream.proxyUrl) {
        const proxyKey = `proxy:${failedStream.url}`;
        if (!autoFailoverTriedRef.current.has(proxyKey)) {
          autoFailoverTriedRef.current.add(proxyKey);
          setUseProxy(true);
          return true;
        }
      }

      const nextIdx = activeStreamIdx + 1;
      if (nextIdx < streams.length) {
        const nextStream = streams[nextIdx];
        const nextKey = `idx:${nextIdx}:${nextStream.url}`;
        if (!autoFailoverTriedRef.current.has(nextKey)) {
          autoFailoverTriedRef.current.add(nextKey);
          setActiveStreamIdx(nextIdx);
          setUseProxy(Boolean(nextStream.needsProxy));
          onNotifyToastRef.current(`Đổi sang ${nextStream.label}...`);
          return true;
        }
      }
      return false;
    },
    [activeStreamIdx, streams]
  );

  // Sync mute state
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.muted = isMuted;
    }
  }, [isMuted]);

  // Watchdog tự động đổi Proxy / luồng BLV kế tiếp nếu kẹt nạp sóng liên tục quá 7.5 giây
  useEffect(() => {
    if (!activeStream || !isBuffering || isResolvingStreams || playError) return;
    const timer = window.setTimeout(() => {
      const effProxy = useProxy || activeStream.needsProxy;
      tryAutoFailover(activeStream, effProxy);
    }, 7500);
    return () => window.clearTimeout(timer);
  }, [activeStream, isBuffering, isResolvingStreams, playError, useProxy, tryAutoFailover]);

  // Attach HLS stream to <video>
  useEffect(() => {
    if (!activeStream) {
      cleanupPlayer();
      setIsPlaying(false);
      setIsBuffering(false);
      return;
    }

    const video = videoRef.current;
    if (!video) return;

    let cancelled = false;
    cleanupPlayer();
    const mySeq = ++playSeqRef.current;
    setPlayError(null);
    setIsBuffering(true);
    setIsPlaying(false);
    video.muted = isMuted;

    const effectiveProxy = useProxy || activeStream.needsProxy;
    const playUrl = effectiveProxy ? activeStream.proxyUrl : activeStream.url;

    const onFatalFail = () => {
      if (cancelled || isCleaningUpRef.current || playSeqRef.current !== mySeq) return;
      if (tryAutoFailover(activeStream, effectiveProxy)) return;
      setIsBuffering(false);
      setIsPlaying(false);
      setPlayError(
        'Luồng BLV này đang gián đoạn — hãy chọn BLV/CDN khác ngay bên dưới hoặc đổi nguồn trận.'
      );
    };

    const startPlayback = async () => {
      const isDashStream =
        Boolean(activeStream.isDash) || /\.mpd(\?|#|$)/i.test(activeStream.url);

      if (isDashStream) {
        try {
          const shakaMod: any = await import('shaka-player');
          if (cancelled || playSeqRef.current !== mySeq) return;
          const shaka = shakaMod.default || shakaMod;
          if (shaka?.polyfill?.installAll) shaka.polyfill.installAll();

          if (!shaka?.Player?.isBrowserSupported?.()) {
            onFatalFail();
            return;
          }

          const player = new shaka.Player();
          await player.attach(video);
          if (cancelled || playSeqRef.current !== mySeq) {
            try {
              await player.destroy();
            } catch {}
            return;
          }
          shakaRef.current = player;

          const clearKeys = parseFootballClearKeys(activeStream.clearKey);
          player.configure({
            streaming: {
              retryParameters: {
                maxAttempts: 3,
                baseDelay: 700,
                backoffFactor: 1.8,
                timeout: 14000,
              },
              bufferingGoal: 18,
              rebufferingGoal: 2,
            },
            ...(clearKeys ? { drm: { clearKeys } } : {}),
          });

          if (effectiveProxy) {
            const netEngine = player.getNetworkingEngine?.();
            netEngine?.registerRequestFilter?.((_type: any, request: any) => {
              if (!Array.isArray(request?.uris)) return;
              request.uris = request.uris.map((u: string) => {
                if (u.startsWith('http://') || u.startsWith('https://')) {
                  if (u.includes('/api/tv?')) return u;
                  const params = new URLSearchParams({ action: 'proxy', url: u });
                  if (activeStream.referer) params.set('ref', activeStream.referer);
                  return `/api/tv?${params.toString()}`;
                }
                return u;
              });
            });
          }

          player.addEventListener('error', () => {
            onFatalFail();
          });

          await player.load(playUrl);
          if (cancelled || playSeqRef.current !== mySeq) return;
          setIsBuffering(false);
          video.play().catch(() => {});
          return;
        } catch {
          onFatalFail();
          return;
        }
      }

      if (supportsNativeHls(video)) {
        isCleaningUpRef.current = false;
        video.dataset.playSeq = String(mySeq);
        video.src = playUrl;
        video.load();
        video.play().catch(() => {});
        return;
      }

      try {
        const HlsMod = await import('hls.js');
        if (cancelled || playSeqRef.current !== mySeq) return;
        const Hls = HlsMod.default;
        if (!Hls || !Hls.isSupported()) {
          isCleaningUpRef.current = false;
          video.dataset.playSeq = String(mySeq);
          video.src = playUrl;
          video.load();
          video.play().catch(() => {});
          return;
        }

        let netRetries = 0;
        let mediaRetries = 0;
        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: false,
          backBufferLength: 15,
          maxBufferLength: 24,
          maxMaxBufferLength: 48,
          maxBufferHole: 0.8,
          liveSyncDurationCount: 3,
          liveMaxLatencyDurationCount: 10,
          manifestLoadingTimeOut: 10000,
          manifestLoadingMaxRetry: 2,
          manifestLoadingRetryDelay: 700,
          levelLoadingTimeOut: 10000,
          levelLoadingMaxRetry: 2,
          fragLoadingTimeOut: 12000,
          fragLoadingMaxRetry: 3,
        });
        hlsRef.current = hls;

        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          if (cancelled) return;
          setIsBuffering(false);
          video.play().catch(() => {});
        });

        hls.on(Hls.Events.FRAG_LOADED, () => {
          netRetries = 0;
        });

        hls.on(Hls.Events.ERROR, (_ev: any, data: any) => {
          if (cancelled || !data?.fatal) return;
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            if (netRetries < 1) {
              netRetries += 1;
              try {
                hls.startLoad();
              } catch {}
              return;
            }
            onFatalFail();
          } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            if (mediaRetries < 2) {
              mediaRetries += 1;
              try {
                if (mediaRetries === 2) hls.swapAudioCodec();
                hls.recoverMediaError();
                return;
              } catch {}
            }
            onFatalFail();
          } else {
            onFatalFail();
          }
        });

        hls.loadSource(playUrl);
        hls.attachMedia(video);
      } catch {
        video.src = playUrl;
        video.load();
        video.play().catch(() => {});
      }
    };

    startPlayback();

    return () => {
      cancelled = true;
      cleanupPlayer();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStream, useProxy, reloadNonce]);

  // Cleanup toàn bộ khi rời tab Bóng đá
  useEffect(() => {
    return () => {
      listAbortRef.current?.abort();
      streamAbortRef.current?.abort();
      cleanupPlayer();
    };
  }, [cleanupPlayer]);

  const handleTogglePlay = () => {
    const v = videoRef.current;
    if (!v || !activeStream) return;
    if (v.paused) {
      onPauseOtherAudioRef.current();
      v.play().catch(() => {});
    } else {
      v.pause();
    }
  };

  // Lọc danh sách trận theo trạng thái & từ khóa không dấu
  const liveTotal = useMemo(() => matches.filter((m) => m.isLive).length, [matches]);

  const displayedMatches = useMemo(() => {
    const q = stripVietnameseTones(searchQuery.trim());
    return matches.filter((m) => {
      if (statusFilter === 'live' && !m.isLive) return false;
      if (!q) return true;
      const hay = stripVietnameseTones(
        `${m.homeTeam} ${m.awayTeam} ${m.league} ${m.sourceLabel} ${m.blvNames.join(' ')}`
      );
      return hay.includes(q);
    });
  }, [matches, statusFilter, searchQuery]);

  const activeScoreText =
    activeMatch && activeMatch.homeScore !== null && activeMatch.awayScore !== null
      ? `${activeMatch.homeScore} - ${activeMatch.awayScore}`
      : 'VS';

  const updatedLabel = useMemo(() => {
    if (!lastUpdatedAt) return '';
    try {
      const d = new Date(lastUpdatedAt);
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    } catch {
      return '';
    }
  }, [lastUpdatedAt]);

  const orderedSources = useMemo(() => {
    if (!sportSpeed || sportSpeed.measuredBy !== 'note8-vn' || !Array.isArray(sportSpeed.ranking)) {
      return FOOTBALL_SOURCES;
    }
    const rankMap = new Map<string, number>();
    sportSpeed.ranking.forEach((id, idx) => rankMap.set(id, idx));
    const allItem = FOOTBALL_SOURCES.find((s) => s.id === 'all');
    const fastItem = FOOTBALL_SOURCES.find((s) => s.id === 'fast');
    const blvItems = FOOTBALL_SOURCES.filter((s) => s.id !== 'all' && s.id !== 'fast').sort(
      (a, b) => (rankMap.get(a.id) ?? 99) - (rankMap.get(b.id) ?? 99)
    );
    return [
      ...(allItem ? [allItem] : []),
      ...blvItems,
      ...(fastItem ? [fastItem] : []),
    ];
  }, [sportSpeed]);

  const activeSourceSpeedText = useMemo(() => {
    if (!activeMatch || sportSpeed?.measuredBy !== 'note8-vn') return '';
    const m = sportSpeed.metrics?.[activeMatch.source];
    if (!m || !m.ok || !(m.throughputMbps >= 0.5)) return '';
    return ` • ${m.throughputMbps.toFixed(1)} Mbps`;
  }, [activeMatch, sportSpeed]);

  return (
    <div className="flex-1 min-h-0 h-full w-full max-w-[1960px] mx-auto flex flex-col car:flex-row gap-2.5 short:gap-2 overflow-y-auto car:overflow-hidden no-scrollbar">
      {/* =====================================================================
          1. SÂN KHẤU PHÁT BÓNG ĐÁ TRỰC TIẾP (50% chiều ngang hoặc 100% Toàn màn hình)
         ===================================================================== */}
      <div
        className={`flex flex-col min-h-0 rounded-2xl sm:rounded-3xl border p-2 sm:p-2.5 gap-1.5 ${theme.card} ${
          isFullscreen
            ? 'flex-1 w-full h-full'
            : 'w-full car:w-[50%] lg:w-[52%] shrink-0 car:h-full'
        }`}
      >
        {/* Header trận đang phát (1 dòng gọn không bao giờ rớt chữ trên màn CarPlay) */}
        <div className="flex items-center justify-between gap-1.5 shrink-0 min-h-[2.25rem]">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {activeMatch?.isLive ? (
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-rose-600 text-white text-[0.68rem] font-black shrink-0 whitespace-nowrap">
                {activeMatch.matchMinute || 'LIVE'}
              </span>
            ) : (
              <div
                className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${
                  isLightTheme
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                    : 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                }`}
              >
                <Trophy className="w-4 h-4" />
              </div>
            )}

            <div className="min-w-0 flex-1">
              <h3 className={`text-xs sm:text-sm font-black truncate ${theme.text}`}>
                {activeMatch
                  ? `${activeMatch.homeTeam} ${activeScoreText} ${activeMatch.awayTeam}`
                  : 'Bóng Đá Trực Tiếp BLV Việt'}
              </h3>
              <p className={`text-[0.68rem] font-semibold truncate hidden sm:block short:hidden ${theme.textSub}`}>
                {activeMatch
                  ? `${activeMatch.league} • ${activeMatch.sourceLabel}${activeSourceSpeedText}`
                  : '5 nguồn BLV Tiếng Việt & FAST 24/7'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {activeMatch && (
              <button
                type="button"
                onClick={() => {
                  setAudioOnlyMode((v) => {
                    const next = !v;
                    onNotifyToast(
                      next
                        ? 'Chế độ Chỉ nghe BLV (an toàn khi đang lái xe)'
                        : 'Đã bật lại hình ảnh trận đấu'
                    );
                    return next;
                  });
                }}
                aria-label={audioOnlyMode ? 'Hiện lại hình ảnh trận đấu' : 'Chỉ nghe bình luận viên'}
                title={audioOnlyMode ? 'Bật lại hình' : 'Chỉ nghe BLV khi lái xe'}
                className={`h-9 px-2.5 rounded-xl border text-xs font-extrabold whitespace-nowrap flex items-center gap-1 active:scale-95 transition ${
                  audioOnlyMode
                    ? 'bg-emerald-600 border-emerald-500 text-white'
                    : theme.iconBtn
                }`}
              >
                {audioOnlyMode ? <Tv className="w-3.5 h-3.5 shrink-0" /> : <Headphones className="w-3.5 h-3.5 shrink-0" />}
                <span className="hidden xs:inline">{audioOnlyMode ? 'Hình' : 'BLV'}</span>
              </button>
            )}

            {activeStream && (
              <button
                type="button"
                onClick={() => {
                  setUseProxy((prev) => {
                    const next = !prev;
                    onNotifyToast(
                      next ? 'Đã chuyển sang Proxy chống chặn CDN' : 'Thử phát CDN trực tiếp'
                    );
                    return next;
                  });
                }}
                title="Đổi giữa CDN trực tiếp và Proxy chống chặn"
                className={`h-9 px-2.5 rounded-xl border text-xs font-extrabold whitespace-nowrap flex items-center gap-1 active:scale-95 transition ${
                  useProxy || activeStream.needsProxy
                    ? isLightTheme
                      ? 'bg-blue-600 border-blue-600 text-white'
                      : 'bg-sky-500/25 border-sky-400/50 text-sky-200'
                    : theme.iconBtn
                }`}
              >
                <Wifi className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">
                  {useProxy || activeStream.needsProxy ? 'Proxy' : 'CDN'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label={isFullscreen ? 'Thu gọn danh sách trận' : 'Xem bóng đá toàn màn hình'}
              title={isFullscreen ? 'Hiện danh sách trận' : 'Xem toàn màn hình'}
              className={`w-9 h-9 rounded-xl border flex items-center justify-center active:scale-90 transition ${
                isLightTheme
                  ? 'bg-emerald-50 hover:bg-emerald-100 border-emerald-300 text-emerald-800'
                  : 'bg-white/10 hover:bg-white/20 border-white/15 text-emerald-300'
              }`}
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Khung video HLS / Chế độ Chỉ nghe BLV / Khóa hình an toàn (Toàn màn hình 100% w-screen h-[100dvh] vượt qua mọi dock & header!) */}
        <div
          ref={stageBoxRef}
          className={
            isFullscreen
              ? 'fixed inset-0 carplay-safe-fixed z-[220] w-screen h-[100dvh] bg-black flex items-center justify-center overflow-hidden'
              : `relative aspect-video car:aspect-auto car:flex-1 min-h-[210px] car:min-h-0 w-full rounded-2xl overflow-hidden bg-black border flex items-center justify-center ${
                  isLightTheme ? 'border-slate-300' : 'border-white/12'
                }`
          }
        >
          <video
            ref={videoRef}
            playsInline
            autoPlay
            controls={false}
            onClick={() => {
              const now = Date.now();
              if (now - lastTapRef.current < 280) {
                lastTapRef.current = 0;
                toggleFullscreen();
                return;
              }
              lastTapRef.current = now;
              handleTogglePlay();
            }}
            onPlaying={() => {
              setIsPlaying(true);
              setIsBuffering(false);
              setPlayError(null);
            }}
            onCanPlay={() => setIsBuffering(false)}
            onCanPlayThrough={() => setIsBuffering(false)}
            onTimeUpdate={() => {
              const v = videoRef.current;
              if (v && !v.paused && v.readyState >= 3) {
                setIsBuffering(false);
              }
            }}
            onPause={() => setIsPlaying(false)}
            onWaiting={() => {
              const v = videoRef.current;
              if (v && v.readyState < 3) setIsBuffering(true);
            }}
            onError={() => {
              const v = videoRef.current;
              if (
                isCleaningUpRef.current ||
                hlsRef.current ||
                shakaRef.current ||
                !v ||
                !v.getAttribute('src') ||
                v.dataset.playSeq !== String(playSeqRef.current)
              ) {
                return;
              }
              if (activeStream) {
                const effProxy = useProxy || activeStream.needsProxy;
                if (tryAutoFailover(activeStream, effProxy)) return;
              }
              setIsBuffering(false);
              setIsPlaying(false);
              setPlayError('Không phát được luồng này — hãy thử chọn BLV/CDN khác ngay bên dưới.');
            }}
            className={`w-full h-full object-contain cursor-pointer ${
              audioOnlyMode || isSpeedLocked || !activeMatch ? 'opacity-0' : 'opacity-100'
            }`}
          />

          {/* Lớp điều khiển gọn nổi phía trên/dưới khi đang Toàn màn hình Bóng Đá */}
          {isFullscreen && (
            <>
              <div className="absolute top-3 left-3 right-3 z-30 flex items-center justify-between gap-2 pointer-events-none">
                <div className="pointer-events-auto flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/70 border border-white/15 text-white max-w-[65%]">
                  {activeMatch?.isLive && (
                    <span className="px-1.5 py-0.5 rounded bg-rose-600 text-[0.65rem] font-black shrink-0">
                      {activeMatch.matchMinute || 'LIVE'}
                    </span>
                  )}
                  <span className="text-xs sm:text-sm font-black truncate">
                    {activeMatch
                      ? `${activeMatch.homeTeam} ${activeScoreText} ${activeMatch.awayTeam}`
                      : 'Bóng Đá Trực Tiếp'}
                  </span>
                </div>

                <div className="pointer-events-auto flex items-center gap-1.5">
                  {activeMatch && (
                    <button
                      type="button"
                      onClick={() => setAudioOnlyMode((v) => !v)}
                      className={`h-10 px-3 rounded-full border text-xs font-black flex items-center gap-1.5 active:scale-95 transition ${
                        audioOnlyMode
                          ? 'bg-emerald-600 border-emerald-400 text-white'
                          : 'bg-black/70 border-white/20 text-white hover:bg-black/90'
                      }`}
                    >
                      {audioOnlyMode ? <Tv className="w-4 h-4" /> : <Headphones className="w-4 h-4" />}
                      <span className="hidden xs:inline">{audioOnlyMode ? 'Xem hình' : 'Chỉ BLV'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={toggleFullscreen}
                    aria-label="Thu nhỏ khung hình"
                    className="h-10 px-3.5 rounded-full bg-black/75 hover:bg-black/95 border border-white/25 text-white text-xs font-black flex items-center gap-1.5 active:scale-95 transition"
                  >
                    <Minimize2 className="w-4 h-4" />
                    <span>Thu nhỏ</span>
                  </button>
                </div>
              </div>

              <div className="absolute bottom-3 left-3 right-3 z-30 flex items-center justify-between gap-2 pointer-events-none">
                <div className="pointer-events-auto flex items-center gap-2 bg-black/70 border border-white/15 rounded-full px-2 py-1.5">
                  <button
                    type="button"
                    onClick={handleTogglePlay}
                    aria-label={isPlaying ? 'Tạm dừng' : 'Phát'}
                    className="w-9 h-9 rounded-full bg-white text-slate-950 flex items-center justify-center active:scale-90 transition"
                  >
                    {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsMuted((m) => !m)}
                    aria-label={isMuted ? 'Bật tiếng' : 'Tắt tiếng'}
                    className="w-9 h-9 rounded-full bg-white/15 text-white flex items-center justify-center active:scale-90 transition"
                  >
                    {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  </button>
                  {activeStream && (
                    <button
                      type="button"
                      onClick={() => setUseProxy((p) => !p)}
                      className={`h-8 px-2.5 rounded-full text-xs font-extrabold ${
                        useProxy || activeStream.needsProxy ? 'bg-sky-500 text-slate-950' : 'bg-white/15 text-white'
                      }`}
                    >
                      {useProxy || activeStream.needsProxy ? 'Proxy' : 'CDN'}
                    </button>
                  )}
                </div>

                {streams.length > 1 && (
                  <div className="pointer-events-auto flex items-center gap-1 overflow-x-auto no-scrollbar max-w-[55%]">
                    {streams.map((st, idx) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => {
                          setActiveStreamIdx(idx);
                          setUseProxy(Boolean(st.needsProxy));
                          setPlayError(null);
                        }}
                        className={`h-8 px-2.5 rounded-full text-xs font-extrabold whitespace-nowrap border ${
                          idx === activeStreamIdx
                            ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                            : 'bg-black/70 border-white/20 text-white'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {/* Màn hình chờ khi chưa chọn trận */}
          {!activeMatch && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-5 text-center bg-slate-950">
              <Trophy className="w-10 h-10 text-emerald-400 shrink-0" />
              <div className="max-w-sm space-y-1">
                <p className="text-base font-black text-white">Sẵn sàng lên sóng thể thao</p>
                <p className="text-xs font-semibold text-slate-300 leading-relaxed">
                  Tổng hợp trực tiếp 6 nguồn Bóng Đá &amp; Quốc Tế (Cola, Xôi Chè, Gà Vàng, Sút Bóng, Xôi Lạc, SportXZ HD) cùng 28 kênh FAST 24/7.
                  Chạm một trận hoặc kênh ở danh sách bên cạnh để phát ngay.
                </p>
              </div>
              {displayedMatches.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleSelectMatch(displayedMatches[0])}
                  className="min-h-[2.75rem] px-5 rounded-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs sm:text-sm font-black flex items-center gap-2 active:scale-95 transition"
                >
                  <Play className="w-4 h-4 fill-slate-950" />
                  <span>
                    {displayedMatches[0].source === 'fast' ||
                    displayedMatches[0].watchId.startsWith('bouquet:')
                      ? `Xem ngay: ${displayedMatches[0].homeTeam}`
                      : `Xem ngay: ${displayedMatches[0].homeTeam} vs ${displayedMatches[0].awayTeam}`}
                  </span>
                </button>
              )}
            </div>
          )}

          {/* Chế độ Chỉ nghe BLV (Radio Scoreboard an toàn khi đang lái xe!) */}
          {activeMatch && audioOnlyMode && !playError && (
            <button
              type="button"
              onClick={handleTogglePlay}
              aria-label={isPlaying ? 'Tạm dừng tường thuật bình luận viên' : 'Tiếp tục nghe bình luận viên'}
              className={`absolute inset-0 w-full h-full flex flex-col items-center justify-center gap-3 p-4 text-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                isLightTheme ? 'bg-slate-900 text-white' : 'bg-[#07111e] text-white'
              }`}
            >
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-xs font-black">
                <Radio className="w-3.5 h-3.5" />
                <span>Chế độ nghe tường thuật BLV</span>
              </span>

              <div className="flex items-center justify-center gap-4 sm:gap-6 w-full max-w-lg">
                <div className="flex flex-col items-center gap-1.5 flex-1 min-w-0">
                  <TeamCrest
                    src={activeMatch.homeLogo}
                    name={activeMatch.homeTeam}
                    sizeClass="w-12 h-12 sm:w-14 sm:h-14"
                    isLightTheme={false}
                  />
                  <span className="text-xs sm:text-sm font-black text-white line-clamp-2">
                    {activeMatch.homeTeam}
                  </span>
                </div>

                <div className="flex flex-col items-center gap-1 shrink-0">
                  <span className="px-3.5 py-1.5 rounded-xl bg-white/10 border border-white/15 font-mono tabular-nums text-xl sm:text-2xl font-black text-white">
                    {activeScoreText}
                  </span>
                  <span className="text-xs font-bold text-emerald-300">
                    {activeMatch.isLive
                      ? activeMatch.matchMinute || 'Đang đấu'
                      : activeMatch.kickoffTime || 'Sắp đá'}
                  </span>
                </div>

                <div className="flex flex-col items-center gap-1.5 flex-1 min-w-0">
                  <TeamCrest
                    src={activeMatch.awayLogo}
                    name={activeMatch.awayTeam}
                    sizeClass="w-12 h-12 sm:w-14 sm:h-14"
                    isLightTheme={false}
                  />
                  <span className="text-xs sm:text-sm font-black text-white line-clamp-2">
                    {activeMatch.awayTeam}
                  </span>
                </div>
              </div>

              <p className="text-xs font-semibold text-slate-300">
                {activeStream?.label || activeMatch.sourceLabel} •{' '}
                {isPlaying ? 'Đang phát tiếng trực tiếp' : 'Chạm để phát tiếp'}
              </p>
            </button>
          )}

          {/* Khóa hình an toàn theo tốc độ (> 15 km/h) */}
          {activeMatch && isSpeedLocked && !playError && (
            <div className="absolute inset-0 bg-slate-950/95 flex flex-col items-center justify-center gap-3 p-4 text-center z-20">
              <ShieldCheck className="w-10 h-10 text-emerald-400" />
              <div className="space-y-1 max-w-sm">
                <p className="text-sm sm:text-base font-black text-white">
                  Đang chạy {Math.round(currentSpeedKmh || 0)} km/h — Tạm che hình cho an toàn
                </p>
                <p className="text-xs font-semibold text-slate-300">
                  Âm thanh bình luận viên vẫn đang phát qua loa xe.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setAudioOnlyMode(true)}
                  className="min-h-[2.6rem] px-4 rounded-full bg-emerald-500 text-slate-950 text-xs font-black active:scale-95 transition"
                >
                  Chuyển sang bảng tỷ số Audio
                </button>
                <button
                  type="button"
                  onClick={() => setPassengerUnlocked(true)}
                  className="min-h-[2.6rem] px-4 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-bold active:scale-95 transition"
                >
                  Hành khách mở hình
                </button>
              </div>
            </div>
          )}

          {/* Đang tải luồng */}
          {activeMatch && (isResolvingStreams || isBuffering) && !playError && !audioOnlyMode && (
            <div className="absolute inset-0 bg-black/60 flex flex-col items-center justify-center gap-2 pointer-events-none z-10">
              <Loader2 className="w-8 h-8 text-emerald-400 animate-spin motion-reduce:animate-none" />
              <span className="text-xs font-extrabold text-white">
                {isResolvingStreams
                  ? `Đang lấy luồng BLV ${activeMatch.sourceLabel}...`
                  : 'Đang nạp sóng trực tiếp...'}
              </span>
            </div>
          )}

          {/* Lỗi phát kèm nút thử Proxy / đổi BLV */}
          {activeMatch && playError && (
            <div className="absolute inset-0 bg-slate-950/95 flex flex-col items-center justify-center gap-3 p-4 text-center z-20">
              <AlertCircle className="w-9 h-9 text-rose-400 shrink-0" />
              <p className="text-xs sm:text-sm font-bold text-white max-w-md leading-snug">
                {playError}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPlayError(null);
                    setUseProxy(true);
                    setReloadNonce((n) => n + 1);
                  }}
                  className="min-h-[2.5rem] px-4 rounded-full bg-emerald-500 text-slate-950 text-xs font-black flex items-center gap-1.5 active:scale-95 transition"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Thử lại qua Proxy</span>
                </button>
                {streams.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = (activeStreamIdx + 1) % streams.length;
                      setActiveStreamIdx(next);
                      setUseProxy(Boolean(streams[next].needsProxy));
                      setPlayError(null);
                    }}
                    className="min-h-[2.5rem] px-4 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-bold flex items-center gap-1 active:scale-95 transition"
                  >
                    <span>Đổi BLV kế</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Thanh chọn nhanh BLV / Server + Điều khiển thu gọn thành 1 dải trên màn nhỏ */}
        {activeMatch && streams.length > 0 && (
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar shrink-0">
            {streams.map((st, idx) => {
              const selected = idx === activeStreamIdx;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => {
                    setActiveStreamIdx(idx);
                    setUseProxy(Boolean(st.needsProxy));
                    setPlayError(null);
                  }}
                  className={`h-8 px-2.5 rounded-lg border text-[0.72rem] font-extrabold whitespace-nowrap active:scale-95 transition ${
                    selected
                      ? 'bg-emerald-600 border-emerald-500 text-white shadow-sm'
                      : theme.chipIdle
                  }`}
                >
                  {st.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Thanh điều khiển chính chuẩn cảm ứng VF5 */}
        <div className="flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleTogglePlay}
              disabled={!activeStream}
              aria-label={isPlaying ? 'Tạm dừng' : 'Phát'}
              className={`w-10 h-10 rounded-full flex items-center justify-center active:scale-90 transition disabled:opacity-40 ${theme.primaryCta}`}
            >
              {isPlaying ? (
                <Pause className={`w-4 h-4 ${theme.primaryCtaIcon}`} />
              ) : (
                <Play className={`w-4 h-4 ml-0.5 ${theme.primaryCtaIcon}`} />
              )}
            </button>

            <button
              type="button"
              onClick={() => setIsMuted((m) => !m)}
              aria-label={isMuted ? 'Bật tiếng' : 'Tắt tiếng'}
              className={`w-9 h-9 rounded-xl border flex items-center justify-center active:scale-90 transition ${
                isMuted
                  ? isLightTheme
                    ? 'bg-rose-50 border-rose-300 text-rose-600'
                    : 'bg-rose-500/25 border-rose-400/50 text-rose-300'
                  : theme.iconBtn
              }`}
            >
              {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>

            {activeMatch && (
              <button
                type="button"
                onClick={() => handleSelectMatch(activeMatch)}
                aria-label="Làm mới luồng trận đấu"
                title="Lấy lại link luồng mới nhất"
                className={`h-9 px-2.5 rounded-xl border text-xs font-extrabold whitespace-nowrap flex items-center gap-1 active:scale-95 transition ${theme.iconBtn}`}
              >
                <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isResolvingStreams ? 'animate-spin' : ''}`} />
                <span>Làm mới</span>
              </button>
            )}
          </div>

          {activeMatch && (
            <div className={`text-[0.72rem] font-bold whitespace-nowrap ${theme.textMuted}`}>
              {streams.length > 0
                ? `${activeStreamIdx + 1}/${streams.length} luồng`
                : isResolvingStreams
                ? 'Đang dò...'
                : 'Chưa mở'}
            </div>
          )}
        </div>
      </div>

      {/* =====================================================================
          2. TRUNG TÂM CHỌN TRẬN (Gọn, rộng tên đội, hiển thị 3-5 trận liền mạch!)
         ===================================================================== */}
      {!isFullscreen && (
        <div
          className={`flex-1 min-w-0 min-h-[260px] car:min-h-0 car:h-full rounded-2xl sm:rounded-3xl border p-2 sm:p-2.5 flex flex-col gap-1.5 overflow-hidden ${theme.card}`}
        >
          {/* Thanh 1: Tìm nhanh + Toggle Đang đấu + Làm mới (gộp gọn trên 1 hàng!) */}
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="relative flex-1 min-w-0">
              <Search
                className={`w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none ${theme.textMuted}`}
              />
              <input
                type="search"
                aria-label="Tìm đội bóng, giải đấu hoặc tên bình luận viên"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm đội / giải..."
                className={`w-full h-9 pl-8 pr-7 rounded-xl border text-xs sm:text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${theme.input}`}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Xóa từ khóa tìm trận"
                  className={`w-6 h-6 rounded-full absolute right-1 top-1/2 -translate-y-1/2 flex items-center justify-center ${theme.textMuted}`}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setStatusFilter((s) => (s === 'live' ? 'all' : 'live'))}
              aria-pressed={statusFilter === 'live'}
              title="Bật/tắt chỉ xem các trận đang đá"
              className={`h-9 px-2.5 rounded-xl border text-xs font-black whitespace-nowrap flex items-center gap-1 shrink-0 active:scale-95 transition ${
                statusFilter === 'live'
                  ? 'bg-rose-600 border-rose-500 text-white shadow-sm'
                  : theme.chipIdle
              }`}
            >
              <Radio className="w-3.5 h-3.5 shrink-0" />
              <span>Đang đá ({liveTotal})</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onNotifyToast('Đang cập nhật tỷ số & trận đấu mới nhất...');
                loadMatches(selectedSource, true);
              }}
              aria-label="Cập nhật danh sách trận đấu"
              title={updatedLabel ? `Cập nhật lúc ${updatedLabel}` : 'Cập nhật tỷ số'}
              className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 active:scale-95 transition ${theme.iconBtn}`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingList ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {/* Thanh 2: Bộ chọn nguồn nhà đài tự sắp xếp theo tốc độ Note 8 VN */}
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar shrink-0">
            {orderedSources.map((src) => {
              const active = selectedSource === src.id;
              const stat = src.id !== 'all' ? sourceStats[src.id] : null;
              const sp =
                src.id !== 'all' && sportSpeed?.measuredBy === 'note8-vn'
                  ? sportSpeed.metrics?.[src.id]
                  : undefined;
              const tip =
                sp && sp.ok && sp.throughputMbps >= 0.5
                  ? `${src.label} • ${sp.throughputMbps.toFixed(1)} Mbps`
                  : src.label;
              return (
                <button
                  key={src.id}
                  type="button"
                  title={tip}
                  onClick={() => setSelectedSource(src.id)}
                  className={`h-7 px-2.5 rounded-full text-[0.72rem] font-extrabold whitespace-nowrap border active:scale-95 transition shrink-0 ${
                    active
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                      : theme.chipIdle
                  }`}
                >
                  {src.shortLabel}
                  {stat && stat.ok ? ` (${stat.count})` : src.id === 'all' && matches.length > 0 ? ` (${matches.length})` : ''}
                </button>
              );
            })}
          </div>

          {/* Danh sách thẻ trận đấu — Bố cục Scoreboard 2 dòng rộng ngang, đọc trọn tên đội & xem 3-4 trận cùng lúc! */}
          <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar space-y-1.5 pr-0.5 pb-1">
            {isLoadingList && matches.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center gap-2 py-8 text-center">
                <Loader2 className="w-7 h-7 text-emerald-500 animate-spin" />
                <p className={`text-xs sm:text-sm font-bold ${theme.textSub}`}>
                  Đang tải lịch thể thao 7 nguồn trực tiếp...
                </p>
              </div>
            ) : listError && matches.length === 0 ? (
              <div
                className={`p-4 rounded-2xl border text-center space-y-2 ${
                  isLightTheme
                    ? 'bg-rose-50 border-rose-300'
                    : 'bg-rose-500/15 border-rose-400/35'
                }`}
              >
                <AlertCircle className="w-7 h-7 text-rose-500 mx-auto" />
                <p className={`text-xs sm:text-sm font-bold ${theme.text}`}>{listError}</p>
                <button
                  type="button"
                  onClick={() => loadMatches(selectedSource, true)}
                  className={`min-h-[2.4rem] px-4 rounded-full text-xs font-extrabold active:scale-95 ${theme.primaryCta}`}
                >
                  Thử tải lại
                </button>
              </div>
            ) : displayedMatches.length === 0 ? (
              <div className={`py-8 text-center space-y-2 text-xs sm:text-sm font-bold ${theme.textMuted}`}>
                <p>
                  {statusFilter === 'live'
                    ? 'Chưa có trận nào đang lăn bóng ở nguồn này.'
                    : 'Không tìm thấy trận đấu phù hợp.'}
                </p>
                {statusFilter === 'live' && (
                  <button
                    type="button"
                    onClick={() => setStatusFilter('all')}
                    className={`min-h-[2.3rem] px-4 rounded-full border text-xs font-extrabold ${theme.iconBtn}`}
                  >
                    Xem toàn bộ {matches.length} trận hôm nay
                  </button>
                )}
              </div>
            ) : (
              displayedMatches.map((m) => {
                const isSelected = activeMatch?.id === m.id;
                const hasScore = m.homeScore !== null && m.awayScore !== null;
                const isFastChannel = m.source === 'fast' || m.watchId.startsWith('bouquet:');
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleSelectMatch(m)}
                    className={`w-full text-left rounded-xl border px-2.5 py-2 flex items-center gap-2.5 active:scale-[0.99] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                      isSelected ? theme.itemActive : theme.itemIdle
                    }`}
                  >
                    {isFastChannel ? (
                      <div className="flex-1 min-w-0 flex items-center gap-2.5">
                        <TeamCrest
                          src={m.homeLogo}
                          name={m.homeTeam}
                          sizeClass="w-8 h-8"
                          isLightTheme={isLightTheme}
                        />
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className={`text-xs sm:text-sm font-black truncate ${theme.text}`}>
                            {m.homeTeam}
                          </div>
                          <div className={`text-[0.7rem] font-bold truncate ${theme.textSub}`}>
                            {m.awayTeam}
                          </div>
                          <div className={`text-[0.66rem] font-semibold truncate ${theme.textMuted}`}>
                            {m.league}
                            {m.blvNames.length > 0 ? ` • ${m.blvNames[0]}` : ''}
                          </div>
                        </div>
                      </div>
                    ) : (
                      /* Trái: 2 đội xếp dọc — tên đội rộng tối đa, không bao giờ bị cắt còn 2 chữ! */
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-center justify-between gap-2 min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0 flex-1">
                            <TeamCrest
                              src={m.homeLogo}
                              name={m.homeTeam}
                              sizeClass="w-5 h-5"
                              isLightTheme={isLightTheme}
                            />
                            <span className={`text-xs sm:text-sm font-black truncate ${theme.text}`}>
                              {m.homeTeam}
                            </span>
                          </div>
                          <span
                            className={`font-mono tabular-nums text-xs sm:text-sm font-black shrink-0 ${
                              m.isLive
                                ? isLightTheme
                                  ? 'text-emerald-700'
                                  : 'text-emerald-400'
                                : theme.text
                            }`}
                          >
                            {hasScore ? m.homeScore : '-'}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2 min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0 flex-1">
                            <TeamCrest
                              src={m.awayLogo}
                              name={m.awayTeam}
                              sizeClass="w-5 h-5"
                              isLightTheme={isLightTheme}
                            />
                            <span className={`text-xs sm:text-sm font-black truncate ${theme.text}`}>
                              {m.awayTeam}
                            </span>
                          </div>
                          <span
                            className={`font-mono tabular-nums text-xs sm:text-sm font-black shrink-0 ${
                              m.isLive
                                ? isLightTheme
                                  ? 'text-emerald-700'
                                  : 'text-emerald-400'
                                : theme.text
                            }`}
                          >
                            {hasScore ? m.awayScore : '-'}
                          </span>
                        </div>

                        <div className={`flex items-center gap-1.5 text-[0.68rem] font-semibold truncate ${theme.textMuted}`}>
                          <span className="truncate">{m.league}</span>
                          {m.blvNames.length > 0 && (
                            <span className="truncate max-w-[45%] shrink-0">• BLV {m.blvNames[0]}</span>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Phải: Trạng thái LIVE/Giờ + Nguồn + Nhãn đang phát */}
                    <div className="shrink-0 flex flex-col items-end justify-center gap-1">
                      {m.isLive ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-rose-600 text-white text-[0.68rem] font-black whitespace-nowrap">
                          {m.matchMinute || 'LIVE'}
                        </span>
                      ) : (
                        <span className={`font-mono text-[0.7rem] font-bold whitespace-nowrap ${theme.textMuted}`}>
                          {m.kickoffTime || 'Sắp đá'}
                        </span>
                      )}
                      <span
                        className={`px-1.5 py-0.5 rounded-md border text-[0.64rem] font-black whitespace-nowrap ${getFootballSourceBadge(
                          m.source,
                          isLightTheme
                        )}`}
                      >
                        {m.sourceLabel}
                      </span>
                      {isSelected && (
                        <span
                          className={`px-1.5 py-0.5 rounded-md text-[0.64rem] font-black whitespace-nowrap ${
                            isLightTheme
                              ? 'bg-blue-100 text-blue-700'
                              : 'bg-sky-500/20 text-sky-300'
                          }`}
                        >
                          Đang phát
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
