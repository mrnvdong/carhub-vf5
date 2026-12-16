import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { TvChannel, TvPingResult, TvPlaylistData } from '../types';
import {
  DEFAULT_TV_PLAYLIST_URL,
  fetchTvPlaylist,
  getChannelEffectiveMirrors,
  pingTvChannelsBatch,
} from '../services/tv';

export interface TvPlayerStatus {
  isPlaying: boolean;
  isBuffering: boolean;
  isResolving: boolean;
  streamMode: 'direct' | 'proxy';
  canSwitchDirect: boolean;
  error: string | null;
  mirrorIndex?: number;
  mirrorCount?: number;
  mirrorLabel?: string;
}

const POPULAR_CHANNEL_PATTERNS: RegExp[] = [
  /^vtv\s*1\b/i,
  /^vtv\s*3\b/i,
  /^vtv\s*2\b/i,
  /vov\s*giao\s*thông\s*hà\s*nội/i,
  /vov\s*giao\s*thông\s*hồ\s*chí\s*minh/i,
  /^vov\s*1\b/i,
  /^vov\s*3\b/i,
  /^voh\s*fm\s*99\.9/i,
  /^htv\s*7\b/i,
  /^htv\s*9\b/i,
  /^on\s*sports\s*hd\b|^on\s*sports\b/i,
  /^on\s*football\b/i,
  /^thvl\s*1\b/i,
  /^thvl\s*2\b/i,
  /^sctv\s*6\b/i,
  /^sctv\s*14\b/i,
  /^vtv\s*5\b/i,
  /^vtv\s*8\b/i,
  /^vtv\s*9\b/i,
  /^vtv\s*10\b/i,
  /^fifa\+\b/i,
  /^bein\s*sports\s*xtra\b/i,
  /^red\s*bull\s*tv\b/i,
  /^hbo\b/i,
  /^kbs\s*world\b/i,
  /^nhk\s*world\b/i,
  /^dw\b/i,
  /^france\s*24\b/i,
  /^discovery\b/i,
  /^cartoon\s*network\b/i,
  /^360\s*c1/i,
  /^360\s*bundesliga/i,
  /^htv\s*2\b/i,
];

const PING_TTL_MS = 5 * 60 * 1000; // Cache kết quả ping 5 phút

export function stripVietnameseTones(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

export function getChannelFavKey(ch: TvChannel): string {
  return `${ch.group}::${ch.name}`.toLowerCase();
}

export interface TvLiveController {
  playlistUrl: string;
  setPlaylistUrl: (url: string) => void;
  playlist: TvPlaylistData | null;
  isLoadingPlaylist: boolean;
  playlistError: string | null;
  reloadPlaylist: () => void;
  activeChannel: TvChannel | null;
  setActiveChannel: (ch: TvChannel | null) => void;
  favoriteKeys: string[];
  favoriteSet: Set<string>;
  toggleFavoriteChannel: (ch: TvChannel) => void;
  popularChannels: TvChannel[];
  pingMap: Record<string, TvPingResult>;
  isPinging: boolean;
  pingChannels: (channels: TvChannel[], force?: boolean) => Promise<void>;
  cancelPing: () => void;
  markChannelLiveState: (channelId: string, status: 'live' | 'dead', reason?: string) => void;
  // Trạng thái & điều khiển dùng chung cho 1 bộ phát TV duy nhất (0ms reload khi chuyển TV Live <-> Cockpit!)
  videoRef: React.RefObject<HTMLVideoElement>;
  isMuted: boolean;
  toggleMute: () => void;
  forceProxy: boolean;
  activeMirrorIndex: number;
  cycleMirror: () => void;
  handleMirrorIndexChange: (nextIdx: number, mode?: 'auto' | 'manual') => void;
  reloadNonce: number;
  reloadStream: () => void;
  forceProxyRetry: () => void;
  switchStreamMode: () => void;
  playerStatus: TvPlayerStatus;
  setPlayerStatus: (status: TvPlayerStatus) => void;
  togglePlay: (onBeforePlay?: () => void) => void;
  setZapContextList: (channels: TvChannel[]) => void;
  zapChannel: (delta: number, listOverride?: TvChannel[]) => void;
}

export function useTvLive(
  shouldActivate: boolean,
  onNotifyToast?: (msg: string) => void
): TvLiveController {
  const [hasActivated, setHasActivated] = useState<boolean>(shouldActivate);
  useEffect(() => {
    if (shouldActivate && !hasActivated) {
      setHasActivated(true);
    }
  }, [shouldActivate, hasActivated]);

  const [playlistUrl, setPlaylistUrlState] = useState<string>(() => {
    try {
      return localStorage.getItem('carhub_tv_playlist_url') || DEFAULT_TV_PLAYLIST_URL;
    } catch {
      return DEFAULT_TV_PLAYLIST_URL;
    }
  });

  const [playlist, setPlaylist] = useState<TvPlaylistData | null>(null);
  const [isLoadingPlaylist, setIsLoadingPlaylist] = useState<boolean>(false);
  const [playlistError, setPlaylistError] = useState<string | null>(null);
  const [activeChannel, setActiveChannel] = useState<TvChannel | null>(null);

  const [favoriteKeys, setFavoriteKeys] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('carhub_tv_favorites');
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const [pingMap, setPingMap] = useState<Record<string, TvPingResult>>({});
  const pingMapRef = useRef<Record<string, TvPingResult>>(pingMap);
  pingMapRef.current = pingMap;

  const [isPinging, setIsPinging] = useState<boolean>(false);
  const pingAbortRef = useRef<AbortController | null>(null);
  const playlistAbortRef = useRef<AbortController | null>(null);
  const onNotifyToastRef = useRef(onNotifyToast);
  onNotifyToastRef.current = onNotifyToast;

  // Shared singleton player controls
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [forceProxy, setForceProxy] = useState<boolean>(false);
  const [activeMirrorIndex, setActiveMirrorIndex] = useState<number>(0);
  const activeMirrorIndexRef = useRef<number>(0);
  activeMirrorIndexRef.current = activeMirrorIndex;
  const [reloadNonce, setReloadNonce] = useState<number>(0);
  const [playerStatus, setPlayerStatus] = useState<TvPlayerStatus>({
    isPlaying: false,
    isBuffering: false,
    isResolving: false,
    streamMode: 'direct',
    canSwitchDirect: true,
    error: null,
  });
  const playerStatusRef = useRef<TvPlayerStatus>(playerStatus);
  playerStatusRef.current = playerStatus;
  const activeChannelRef = useRef<TvChannel | null>(activeChannel);
  activeChannelRef.current = activeChannel;
  const zapContextListRef = useRef<TvChannel[]>([]);

  useEffect(() => {
    setForceProxy(false);
    setActiveMirrorIndex(0);
  }, [activeChannel?.id]);

  useEffect(() => {
    try {
      localStorage.setItem('carhub_tv_favorites', JSON.stringify(favoriteKeys));
    } catch {}
  }, [favoriteKeys]);

  useEffect(() => {
    try {
      localStorage.setItem('carhub_tv_playlist_url', playlistUrl);
    } catch {}
  }, [playlistUrl]);

  useEffect(() => {
    if (!activeChannel) return;
    try {
      localStorage.setItem('carhub_tv_last_channel', activeChannel.name);
    } catch {}
  }, [activeChannel]);

  const loadPlaylist = useCallback(async (urlToLoad: string, forceRefresh = false) => {
    playlistAbortRef.current?.abort();
    const controller = new AbortController();
    playlistAbortRef.current = controller;

    setIsLoadingPlaylist(true);
    setPlaylistError(null);
    const { data, error } = await fetchTvPlaylist(urlToLoad, controller.signal, forceRefresh);
    if (controller.signal.aborted || playlistAbortRef.current !== controller) return;
    if (data) {
      setPlaylist(data);
      setPlaylistError(null);
      setPingMap({});
      setActiveChannel((prev) => {
        if (prev) {
          const same = data.channels.find((c) => c.id === prev.id || c.url === prev.url);
          if (same) return same;
        }
        try {
          const lastName = localStorage.getItem('carhub_tv_last_channel');
          if (lastName) {
            const matched = data.channels.find((c) => c.name === lastName);
            if (matched) return matched;
          }
        } catch {}
        return (
          data.channels.find((c) => /^vtv\s*1\b/i.test(c.name)) ||
          data.channels[0] ||
          null
        );
      });
    } else if (error) {
      setPlaylistError(error);
    }
    setIsLoadingPlaylist(false);
  }, []);

  useEffect(() => {
    if (!hasActivated) return;
    loadPlaylist(playlistUrl);
  }, [hasActivated, playlistUrl, loadPlaylist]);

  const setPlaylistUrl = useCallback((url: string) => {
    const cleaned = url.trim() || DEFAULT_TV_PLAYLIST_URL;
    setPlaylistUrlState(cleaned);
  }, []);

  const reloadPlaylist = useCallback(() => {
    loadPlaylist(playlistUrl, true);
  }, [loadPlaylist, playlistUrl]);

  const favoriteSet = useMemo(() => new Set(favoriteKeys), [favoriteKeys]);

  const toggleFavoriteChannel = useCallback((ch: TvChannel) => {
    const key = getChannelFavKey(ch);
    setFavoriteKeys((prev) => {
      const exists = prev.includes(key);
      onNotifyToastRef.current?.(
        exists ? `Đã bỏ yêu thích ${ch.name}` : `⭐ Đã lưu kênh ${ch.name}`
      );
      return exists ? prev.filter((k) => k !== key) : [key, ...prev];
    });
  }, []);

  const popularChannels = useMemo(() => {
    if (!playlist) return [];
    const picked: TvChannel[] = [];
    const used = new Set<string>();
    for (const pat of POPULAR_CHANNEL_PATTERNS) {
      const found = playlist.channels.find((c) => !used.has(c.id) && pat.test(c.name));
      if (found) {
        used.add(found.id);
        picked.push(found);
      }
    }
    if (picked.length < 24) {
      for (const ch of playlist.channels) {
        if (used.has(ch.id)) continue;
        if (
          ch.group === 'VTV' ||
          ch.group === 'Radio' ||
          ch.group === 'HTV & HTVC' ||
          ch.group === 'HTV' ||
          ch.group === 'VTVcab' ||
          ch.group === 'SCTV'
        ) {
          used.add(ch.id);
          picked.push(ch);
          if (picked.length >= 28) break;
        }
      }
    }
    return picked;
  }, [playlist]);

  const cancelPing = useCallback(() => {
    pingAbortRef.current?.abort();
    pingAbortRef.current = null;
    setIsPinging(false);
  }, []);

  // Ping hàng loạt theo từng đợt 10 kênh song song (có cache 5 phút, không làm nghẽn mạng)
  const pingChannels = useCallback(async (channels: TvChannel[], force = false) => {
    const now = Date.now();
    const targets = channels.filter((ch) => {
      if (force) return true;
      const existing = pingMapRef.current[ch.id];
      if (!existing) return true;
      if (existing.status === 'checking') return false;
      if (existing.checkedAt && now - existing.checkedAt < PING_TTL_MS) return false;
      return true;
    });

    if (targets.length === 0) return;

    pingAbortRef.current?.abort();
    const controller = new AbortController();
    pingAbortRef.current = controller;
    setIsPinging(true);

    const queue = targets.slice(0, force ? 120 : 40);
    const BATCH_SIZE = 10;

    try {
      for (let i = 0; i < queue.length; i += BATCH_SIZE) {
        if (controller.signal.aborted) break;
        const batch = queue.slice(i, i + BATCH_SIZE);

        setPingMap((prev) => {
          const next = { ...prev };
          for (const c of batch) {
            next[c.id] = { ...(next[c.id] || {}), status: 'checking' };
          }
          return next;
        });

        const results = await pingTvChannelsBatch(batch, controller.signal);
        if (controller.signal.aborted) break;

        setPingMap((prev) => {
          const next = { ...prev };
          for (const c of batch) {
            if (results[c.id]) {
              next[c.id] = results[c.id];
            } else {
              next[c.id] = { status: 'dead', checkedAt: Date.now(), reason: 'Không phản hồi' };
            }
          }
          return next;
        });
      }
    } finally {
      if (pingAbortRef.current === controller) {
        pingAbortRef.current = null;
        setIsPinging(false);
      }
    }
  }, []);

  const markChannelLiveState = useCallback(
    (channelId: string, status: 'live' | 'dead', reason?: string) => {
      setPingMap((prev) => ({
        ...prev,
        [channelId]: {
          status,
          latencyMs: prev[channelId]?.latencyMs,
          checkedAt: Date.now(),
          reason,
        },
      }));
    },
    []
  );

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => !prev);
  }, []);

  const reloadStream = useCallback(() => {
    setReloadNonce((n) => n + 1);
  }, []);

  const forceProxyRetry = useCallback(() => {
    setForceProxy(true);
    setReloadNonce((n) => n + 1);
  }, []);

  const handleMirrorIndexChange = useCallback(
    (nextIdx: number, mode: 'auto' | 'manual' = 'manual') => {
      const ch = activeChannelRef.current;
      if (!ch) return;
      const mirrors = getChannelEffectiveMirrors(ch);
      if (mirrors.length <= 1) return;
      const safeIdx = ((nextIdx % mirrors.length) + mirrors.length) % mirrors.length;
      setActiveMirrorIndex(safeIdx);
      if (mode === 'manual') {
        setForceProxy(false);
        const label = mirrors[safeIdx]?.label || `Nguồn #${safeIdx + 1}`;
        onNotifyToastRef.current?.(
          `🔀 Đổi sang Nguồn ${safeIdx + 1}/${mirrors.length} (${label})`
        );
      }
    },
    []
  );

  const cycleMirror = useCallback(() => {
    const ch = activeChannelRef.current;
    if (!ch) return;
    const mirrors = getChannelEffectiveMirrors(ch);
    if (mirrors.length <= 1) return;
    const nextIdx = (activeMirrorIndexRef.current + 1) % mirrors.length;
    handleMirrorIndexChange(nextIdx, 'manual');
  }, [handleMirrorIndexChange]);

  const switchStreamMode = useCallback(() => {
    if (!activeChannelRef.current) return;
    const curStatus = playerStatusRef.current;
    const nextProxy = curStatus.streamMode === 'direct';
    if (!nextProxy && !curStatus.canSwitchDirect) {
      onNotifyToastRef.current?.(
        'Kênh này bắt buộc chạy qua Proxy do nguồn không hỗ trợ HTTPS/CORS.'
      );
      return;
    }
    onNotifyToastRef.current?.(
      nextProxy ? '🔁 Đang chuyển sang chế độ Proxy ổn định...' : '⚡ Đang phát trực tiếp từ CDN...'
    );
    setForceProxy(nextProxy);
    setReloadNonce((n) => n + 1);
  }, []);

  const togglePlay = useCallback((onBeforePlay?: () => void) => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      onBeforePlay?.();
      v.play().catch(() => {});
    } else {
      v.pause();
    }
  }, []);

  const setZapContextList = useCallback((channels: TvChannel[]) => {
    zapContextListRef.current = channels;
  }, []);

  const zapChannel = useCallback(
    (delta: number, listOverride?: TvChannel[]) => {
      const list =
        listOverride && listOverride.length > 0
          ? listOverride
          : zapContextListRef.current.length > 0
          ? zapContextListRef.current
          : popularChannels.length > 0
          ? popularChannels
          : playlist?.channels || [];
      if (list.length === 0) return;
      const cur = activeChannelRef.current;
      const curIdx = cur ? list.findIndex((c) => c.id === cur.id) : -1;
      const nextIdx = curIdx < 0 ? 0 : (curIdx + delta + list.length) % list.length;
      setActiveChannel(list[nextIdx]);
    },
    [popularChannels, playlist]
  );

  useEffect(() => {
    return () => {
      pingAbortRef.current?.abort();
    };
  }, []);

  return useMemo(
    () => ({
      playlistUrl,
      setPlaylistUrl,
      playlist,
      isLoadingPlaylist,
      playlistError,
      reloadPlaylist,
      activeChannel,
      setActiveChannel,
      favoriteKeys,
      favoriteSet,
      toggleFavoriteChannel,
      popularChannels,
      pingMap,
      isPinging,
      pingChannels,
      cancelPing,
      markChannelLiveState,
      videoRef,
      isMuted,
      toggleMute,
      forceProxy,
      activeMirrorIndex,
      cycleMirror,
      handleMirrorIndexChange,
      reloadNonce,
      reloadStream,
      forceProxyRetry,
      switchStreamMode,
      playerStatus,
      setPlayerStatus,
      togglePlay,
      setZapContextList,
      zapChannel,
    }),
    [
      playlistUrl,
      setPlaylistUrl,
      playlist,
      isLoadingPlaylist,
      playlistError,
      reloadPlaylist,
      activeChannel,
      favoriteKeys,
      favoriteSet,
      toggleFavoriteChannel,
      popularChannels,
      pingMap,
      isPinging,
      pingChannels,
      cancelPing,
      markChannelLiveState,
      isMuted,
      toggleMute,
      forceProxy,
      activeMirrorIndex,
      cycleMirror,
      handleMirrorIndexChange,
      reloadNonce,
      reloadStream,
      forceProxyRetry,
      switchStreamMode,
      playerStatus,
      togglePlay,
      setZapContextList,
      zapChannel,
    ]
  );
}
