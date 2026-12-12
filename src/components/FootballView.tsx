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
  const listAbortRef = useRef<AbortController | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);
  const isCleaningUpRef = useRef<boolean>(false);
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
      setStreams(preloaded);
      setUseProxy(Boolean(preloaded[0].needsProxy));
      setIsResolvingStreams(false);
    } else {
      setStreams([]);
      setIsResolvingStreams(true);
    }

    // Luôn gọi /api/football?action=streams để lấy token tươi nhất (hoặc resolve Gà Vàng / Xôi Lạc)
    resolveFootballStreams(match, ctrl.signal).then(({ streams: resolved, error }) => {
      if (ctrl.signal.aborted) return;
      setIsResolvingStreams(false);
      if (resolved.length > 0) {
        setStreams((cur) => {
          // Nếu luồng preloaded đầu tiên trùng URL với luồng mới -> giữ nguyên tránh reload giật hình!
          if (cur.length > 0 && resolved[0].url === cur[0].url && resolved.length === cur.length) {
            return cur;
          }
          setActiveStreamIdx(0);
          setUseProxy(Boolean(resolved[0].needsProxy));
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

  // Dọn sạch hls.js & video element
  const cleanupPlayer = useCallback(() => {
    isCleaningUpRef.current = true;
    if (hlsRef.current) {
      try {
        hlsRef.current.destroy();
      } catch {}
      hlsRef.current = null;
    }
    const v = videoRef.current;
    if (v) {
      try {
        v.pause();
        v.removeAttribute('src');
        v.load();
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
          onNotifyToastRef.current(`⚽ Đổi sang ${nextStream.label}...`);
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
    setPlayError(null);
    setIsBuffering(true);
    setIsPlaying(false);
    video.muted = isMuted;

    const effectiveProxy = useProxy || activeStream.needsProxy;
    const playUrl = effectiveProxy ? activeStream.proxyUrl : activeStream.url;

    const onFatalFail = () => {
      if (cancelled || isCleaningUpRef.current) return;
      if (tryAutoFailover(activeStream, effectiveProxy)) return;
      setIsBuffering(false);
      setIsPlaying(false);
      setPlayError(
        'Luồng BLV này đang gián đoạn — hãy chọn BLV/CDN khác ngay bên dưới hoặc đổi nguồn trận.'
      );
    };

    const startPlayback = async () => {
      if (supportsNativeHls(video)) {
        video.src = playUrl;
        video.load();
        video.play().catch(() => {});
        return;
      }

      try {
        const HlsMod = await import('hls.js');
        if (cancelled) return;
        const Hls = HlsMod.default;
        if (!Hls || !Hls.isSupported()) {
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

  return (
    <div className="flex-1 min-h-0 h-full w-full max-w-[1960px] mx-auto flex flex-col car:flex-row gap-2.5 short:gap-2 overflow-y-auto car:overflow-hidden no-scrollbar">
      {/* =====================================================================
          1. SÂN KHẤU PHÁT BÓNG ĐÁ TRỰC TIẾP (56% chiều ngang hoặc 100% Toàn màn hình)
         ===================================================================== */}
      <div
        className={`flex flex-col min-h-0 rounded-2xl sm:rounded-3xl border p-2.5 sm:p-3 gap-2 ${theme.card} ${
          isFullscreen
            ? 'flex-1 w-full h-full'
            : 'w-full car:w-[55%] lg:w-[57%] shrink-0 car:h-full'
        }`}
      >
        {/* Header trận đang phát */}
        <div className="flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <div
              className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                isLightTheme
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                  : 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
              }`}
            >
              <Trophy className="w-5 h-5" />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                {activeMatch?.isLive && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded bg-rose-600 text-white text-[0.7rem] font-black shrink-0">
                    {activeMatch.matchMinute || 'LIVE'}
                  </span>
                )}
                <h3 className={`text-sm sm:text-base font-black truncate ${theme.text}`}>
                  {activeMatch
                    ? `${activeMatch.homeTeam} ${activeScoreText} ${activeMatch.awayTeam}`
                    : 'Bóng Đá Trực Tiếp BLV Việt'}
                </h3>
              </div>
              <p className={`text-xs font-semibold truncate mt-0.5 ${theme.textSub}`}>
                {activeMatch
                  ? `${activeMatch.league} • ${activeMatch.sourceLabel}${
                      activeStream
                        ? ` • ${useProxy || activeStream.needsProxy ? 'Proxy HLS' : 'CDN Trực tiếp'}`
                        : ''
                    }`
                  : 'Chọn trận đấu bên phải để xem trực tiếp 4 nguồn BLV Tiếng Việt'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {activeMatch && (
              <button
                type="button"
                onClick={() => {
                  setAudioOnlyMode((v) => {
                    const next = !v;
                    onNotifyToast(
                      next
                        ? '🎧 Chế độ Chỉ nghe BLV (an toàn khi đang lái xe)'
                        : '📺 Đã bật lại hình ảnh trận đấu'
                    );
                    return next;
                  });
                }}
                aria-label={audioOnlyMode ? 'Hiện lại hình ảnh trận đấu' : 'Chỉ nghe bình luận viên'}
                title={audioOnlyMode ? 'Bật lại hình' : 'Chỉ nghe BLV khi lái xe'}
                className={`min-h-[2.5rem] px-2.5 rounded-xl border text-xs font-extrabold flex items-center gap-1.5 active:scale-95 transition ${
                  audioOnlyMode
                    ? 'bg-emerald-600 border-emerald-500 text-white'
                    : theme.iconBtn
                }`}
              >
                {audioOnlyMode ? <Tv className="w-4 h-4" /> : <Headphones className="w-4 h-4" />}
                <span className="hidden sm:inline">{audioOnlyMode ? 'Xem hình' : 'Nghe BLV'}</span>
              </button>
            )}

            {activeStream && (
              <button
                type="button"
                onClick={() => {
                  setUseProxy((prev) => {
                    const next = !prev;
                    onNotifyToast(
                      next ? '🛡️ Đã chuyển sang Proxy chống chặn CDN' : '⚡ Thử phát CDN trực tiếp'
                    );
                    return next;
                  });
                }}
                title="Đổi giữa CDN trực tiếp và Proxy chống chặn"
                className={`min-h-[2.5rem] px-2.5 rounded-xl border text-xs font-extrabold flex items-center gap-1.5 active:scale-95 transition ${
                  useProxy || activeStream.needsProxy
                    ? isLightTheme
                      ? 'bg-blue-600 border-blue-600 text-white'
                      : 'bg-sky-500/25 border-sky-400/50 text-sky-200'
                    : theme.iconBtn
                }`}
              >
                <Wifi className="w-4 h-4" />
                <span className="hidden xs:inline">
                  {useProxy || activeStream.needsProxy ? 'Proxy' : 'CDN'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label={isFullscreen ? 'Thu gọn danh sách trận' : 'Xem bóng đá toàn màn hình'}
              title={isFullscreen ? 'Hiện danh sách trận' : 'Xem toàn màn hình'}
              className={`w-10 h-10 rounded-xl border flex items-center justify-center active:scale-90 transition ${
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
              ? 'fixed inset-0 z-[220] w-screen h-[100dvh] bg-black flex items-center justify-center overflow-hidden'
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
              if (isCleaningUpRef.current || hlsRef.current) return;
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
                <p className="text-base font-black text-white">Sẵn sàng lên sóng bóng đá</p>
                <p className="text-xs font-semibold text-slate-300 leading-relaxed">
                  Tổng hợp trực tiếp 4 nguồn BLV Tiếng Việt (Cola TV, Xôi Chè, Gà Vàng, Xôi Lạc).
                  Chạm một trận ở danh sách bên cạnh để phát ngay.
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
                    Xem ngay: {displayedMatches[0].homeTeam} vs {displayedMatches[0].awayTeam}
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

        {/* Thanh chọn nhanh BLV / Server của trận đang phát */}
        {activeMatch && streams.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0 py-0.5">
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
                  className={`min-h-[2.4rem] px-3 rounded-xl border text-xs font-extrabold whitespace-nowrap active:scale-95 transition ${
                    selected
                      ? 'bg-emerald-600 border-emerald-500 text-white shadow'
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
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleTogglePlay}
              disabled={!activeStream}
              aria-label={isPlaying ? 'Tạm dừng' : 'Phát'}
              className={`w-12 h-12 rounded-full flex items-center justify-center active:scale-90 transition disabled:opacity-40 ${theme.primaryCta}`}
            >
              {isPlaying ? (
                <Pause className={`w-5 h-5 ${theme.primaryCtaIcon}`} />
              ) : (
                <Play className={`w-5 h-5 ml-0.5 ${theme.primaryCtaIcon}`} />
              )}
            </button>

            <button
              type="button"
              onClick={() => setIsMuted((m) => !m)}
              aria-label={isMuted ? 'Bật tiếng' : 'Tắt tiếng'}
              className={`w-11 h-11 rounded-xl border flex items-center justify-center active:scale-90 transition ${
                isMuted
                  ? isLightTheme
                    ? 'bg-rose-50 border-rose-300 text-rose-600'
                    : 'bg-rose-500/25 border-rose-400/50 text-rose-300'
                  : theme.iconBtn
              }`}
            >
              {isMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
            </button>

            {activeMatch && (
              <button
                type="button"
                onClick={() => handleSelectMatch(activeMatch)}
                aria-label="Làm mới luồng trận đấu"
                title="Lấy lại link luồng mới nhất"
                className={`min-h-[2.75rem] px-3.5 rounded-xl border text-xs font-extrabold flex items-center gap-1.5 active:scale-95 transition ${theme.iconBtn}`}
              >
                <RefreshCw className={`w-4 h-4 ${isResolvingStreams ? 'animate-spin' : ''}`} />
                <span className="hidden xs:inline">Làm mới luồng</span>
              </button>
            )}
          </div>

          {activeMatch && (
            <div className={`text-xs font-bold truncate max-w-[45%] text-right ${theme.textMuted}`}>
              {streams.length > 0
                ? `${activeStreamIdx + 1}/${streams.length} luồng HLS`
                : isResolvingStreams
                ? 'Đang dò luồng...'
                : 'Chưa mở luồng'}
            </div>
          )}
        </div>
      </div>

      {/* =====================================================================
          2. TRUNG TÂM LỊCH THI ĐẤU & TRẬN ĐANG ĐẤU (44% chiều ngang)
         ===================================================================== */}
      {!isFullscreen && (
        <div
          className={`flex-1 min-w-0 min-h-[300px] car:min-h-0 car:h-full rounded-2xl sm:rounded-3xl border p-2.5 sm:p-3 flex flex-col gap-2 overflow-hidden ${theme.card}`}
        >
          {/* Ô tìm đội bóng / giải đấu + nút Làm mới */}
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="relative flex-1 min-w-0">
              <Search
                className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${theme.textMuted}`}
              />
              <input
                type="search"
                aria-label="Tìm đội bóng, giải đấu hoặc tên bình luận viên"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm đội bóng, giải đấu, tên BLV..."
                className={`w-full h-11 pl-9 pr-8 rounded-xl border text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${theme.input}`}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Xóa từ khóa tìm trận"
                  className={`w-8 h-8 rounded-full absolute right-1 top-1/2 -translate-y-1/2 flex items-center justify-center ${theme.textMuted}`}
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                onNotifyToast('⚽ Đang cập nhật tỷ số & trận đấu mới nhất...');
                loadMatches(selectedSource, true);
              }}
              aria-label="Cập nhật danh sách trận đấu"
              title="Cập nhật tỷ số & lịch trực tiếp"
              className={`h-11 px-3 rounded-xl border text-xs font-extrabold flex items-center gap-1.5 shrink-0 active:scale-95 transition ${theme.iconBtn}`}
            >
              <RefreshCw className={`w-4 h-4 ${isLoadingList ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">{updatedLabel || 'Cập nhật'}</span>
            </button>
          </div>

          {/* Bộ chọn nguồn 4 nhà đài BLV Tiếng Việt */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0 pb-0.5">
            {FOOTBALL_SOURCES.map((src) => {
              const active = selectedSource === src.id;
              const stat = src.id !== 'all' ? sourceStats[src.id] : null;
              return (
                <button
                  key={src.id}
                  type="button"
                  onClick={() => setSelectedSource(src.id)}
                  className={`min-h-[2.35rem] px-3 rounded-full text-xs font-extrabold whitespace-nowrap border active:scale-95 transition ${
                    active
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow'
                      : theme.chipIdle
                  }`}
                >
                  {src.shortLabel}
                  {stat && stat.ok ? ` (${stat.count})` : ''}
                </button>
              );
            })}
          </div>

          {/* Thanh lọc Trực tiếp vs Tất cả trận */}
          <div
            className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border shrink-0 ${theme.well}`}
          >
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                className={`min-h-[2.15rem] px-3 rounded-full border text-xs font-extrabold active:scale-95 transition ${
                  statusFilter === 'all' ? theme.chipActive : theme.chipIdle
                }`}
              >
                Tất cả ({matches.length})
              </button>
              <button
                type="button"
                onClick={() => setStatusFilter('live')}
                className={`min-h-[2.15rem] px-3 rounded-full border text-xs font-extrabold flex items-center gap-1.5 active:scale-95 transition ${
                  statusFilter === 'live'
                    ? 'bg-rose-600 border-rose-500 text-white shadow'
                    : theme.chipIdle
                }`}
              >
                <Radio className="w-3.5 h-3.5 shrink-0" />
                <span>Đang đấu ({liveTotal})</span>
              </button>
            </div>

            <span className={`text-xs font-bold truncate ${theme.textMuted}`}>
              {displayedMatches.length} trận
            </span>
          </div>

          {/* Danh sách thẻ trận đấu */}
          <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar space-y-2 pr-0.5 pb-1">
            {isLoadingList && matches.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center gap-2 py-10 text-center">
                <Loader2 className="w-8 h-8 text-emerald-500 animate-spin" />
                <p className={`text-sm font-bold ${theme.textSub}`}>
                  Đang tải lịch bóng đá trực tiếp từ 4 nguồn BLV...
                </p>
              </div>
            ) : listError && matches.length === 0 ? (
              <div
                className={`p-4 rounded-2xl border text-center space-y-2.5 ${
                  isLightTheme
                    ? 'bg-rose-50 border-rose-300'
                    : 'bg-rose-500/15 border-rose-400/35'
                }`}
              >
                <AlertCircle className="w-8 h-8 text-rose-500 mx-auto" />
                <p className={`text-sm font-bold ${theme.text}`}>{listError}</p>
                <button
                  type="button"
                  onClick={() => loadMatches(selectedSource, true)}
                  className={`min-h-[2.6rem] px-4 rounded-full text-xs font-extrabold active:scale-95 ${theme.primaryCta}`}
                >
                  Thử tải lại
                </button>
              </div>
            ) : displayedMatches.length === 0 ? (
              <div className={`py-10 text-center space-y-2.5 text-sm font-bold ${theme.textMuted}`}>
                <p>
                  {statusFilter === 'live'
                    ? 'Hiện chưa có trận nào đang lăn bóng ở nguồn này.'
                    : 'Không tìm thấy trận đấu phù hợp với từ khóa.'}
                </p>
                {statusFilter === 'live' && (
                  <button
                    type="button"
                    onClick={() => setStatusFilter('all')}
                    className={`min-h-[2.5rem] px-4 rounded-full border text-xs font-extrabold ${theme.iconBtn}`}
                  >
                    Xem toàn bộ lịch hôm nay
                  </button>
                )}
              </div>
            ) : (
              displayedMatches.map((m) => {
                const isSelected = activeMatch?.id === m.id;
                const hasScore = m.homeScore !== null && m.awayScore !== null;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleSelectMatch(m)}
                    className={`w-full text-left rounded-2xl border p-2.5 sm:p-3 space-y-2 active:scale-[0.99] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                      isSelected ? theme.itemActive : theme.itemIdle
                    }`}
                  >
                    {/* Hàng trên: Giải đấu + Trạng thái LIVE / Giờ đá + Nguồn */}
                    <div className="flex items-center justify-between gap-2 text-[0.7rem] font-extrabold">
                      <span className={`truncate flex-1 ${theme.textSub}`}>{m.league}</span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {m.isLive ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-rose-600 text-white font-black">
                            {m.matchMinute || 'LIVE'}
                          </span>
                        ) : (
                          <span className={`font-mono font-bold ${theme.textMuted}`}>
                            {m.kickoffTime || 'Sắp đá'}
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded-full border text-[0.65rem] font-black ${getFootballSourceBadge(
                            m.source,
                            isLightTheme
                          )}`}
                        >
                          {m.sourceLabel}
                        </span>
                      </div>
                    </div>

                    {/* Hàng giữa: Đội nhà — Tỷ số / VS — Đội khách */}
                    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                      <div className="flex items-center justify-end gap-2 min-w-0">
                        <span
                          className={`text-xs sm:text-sm font-black truncate text-right ${theme.text}`}
                        >
                          {m.homeTeam}
                        </span>
                        <TeamCrest
                          src={m.homeLogo}
                          name={m.homeTeam}
                          sizeClass="w-7 h-7"
                          isLightTheme={isLightTheme}
                        />
                      </div>

                      <div
                        className={`px-2.5 py-1 rounded-xl font-mono tabular-nums text-xs sm:text-sm font-black text-center min-w-[3.4rem] ${
                          m.isLive
                            ? 'bg-emerald-600 text-white'
                            : isLightTheme
                            ? 'bg-slate-200 text-slate-800'
                            : 'bg-white/10 text-slate-200'
                        }`}
                      >
                        {hasScore ? `${m.homeScore} - ${m.awayScore}` : 'VS'}
                      </div>

                      <div className="flex items-center justify-start gap-2 min-w-0">
                        <TeamCrest
                          src={m.awayLogo}
                          name={m.awayTeam}
                          sizeClass="w-7 h-7"
                          isLightTheme={isLightTheme}
                        />
                        <span
                          className={`text-xs sm:text-sm font-black truncate text-left ${theme.text}`}
                        >
                          {m.awayTeam}
                        </span>
                      </div>
                    </div>

                    {/* Hàng dưới: BLV / Số luồng */}
                    {(m.blvNames.length > 0 || m.streamCount > 0) && (
                      <div className={`flex items-center justify-between gap-2 text-[0.72rem] font-semibold ${theme.textMuted}`}>
                        <span className="truncate">
                          {m.blvNames.length > 0
                            ? `BLV: ${m.blvNames.slice(0, 3).join(', ')}`
                            : `${m.streamCount} luồng trực tiếp`}
                        </span>
                        <span
                          className={`shrink-0 font-extrabold ${
                            isSelected
                              ? isLightTheme
                                ? 'text-blue-700'
                                : 'text-sky-300'
                              : isLightTheme
                              ? 'text-emerald-700'
                              : 'text-emerald-300'
                          }`}
                        >
                          {isSelected ? 'Đang xem' : 'Xem ngay →'}
                        </span>
                      </div>
                    )}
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
