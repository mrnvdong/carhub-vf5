// Direct Zero-Iframe YouTube Audio & Video Relay powered by Note 8 HomeServer (via music.nguyendong.cv).
// - Music mode: 128 kbps AAC M4A with HTTP 206 Range + Note 8 2 GB UFS LRU cache (<20ms HIT),
//   with automatic HLS audio fallback if progressive fails.
// - Video mode: Adaptive 360p -> 480p -> 720p -> 1080p -> 2K (1440p) -> 4K (2160p) HLS
//   (native AVPlayer on iOS/CarPlay, hls.js ABR on Chrome/Android).
// - Full CORS (Access-Control-Allow-Origin: *) -> enables CarHub VF5 5-band DSP Equalizer & Speed-Volume on YouTube!

export const HOMESERVER_RELAY_ORIGIN = 'https://music.nguyendong.cv';

const prewarmedTracks = new Map<string, number>();

export function getYoutubeAudioStreamUrl(videoId: string, fmt: 'aac' | 'opus' = 'aac', retryNonce = 0): string {
  const base = `${HOMESERVER_RELAY_ORIGIN}/api/stream/${encodeURIComponent(videoId)}?fmt=${fmt}`;
  return retryNonce > 0 ? `${base}&_r=${retryNonce}` : base;
}

export function getYoutubeAudioHlsUrl(videoId: string): string {
  return `${HOMESERVER_RELAY_ORIGIN}/api/hls/${encodeURIComponent(videoId)}/index.m3u8`;
}

export function getYoutubeVideoHlsUrl(videoId: string, maxHeight = 2160): string {
  return `${HOMESERVER_RELAY_ORIGIN}/api/hls-video/${encodeURIComponent(videoId)}/master.m3u8?max=${maxHeight}`;
}

export function isNativeHlsPreferredBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isSafari = /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|FxiOS|Edg|OPR|Android/i.test(ua);
  return isIOS || isSafari;
}

/**
 * Pre-resolve next track metadata on Note 8 HomeServer in the background so switching tracks has near-0ms resolve delay.
 */
export function prewarmYoutubeTrack(videoId: string | null | undefined): void {
  if (!videoId || !/^[A-Za-z0-9_-]{11}$/.test(videoId)) return;
  const now = Date.now();
  const prev = prewarmedTracks.get(videoId) || 0;
  if (now - prev < 4 * 60 * 1000) return;
  prewarmedTracks.set(videoId, now);
  if (prewarmedTracks.size > 80) {
    const firstKey = prewarmedTracks.keys().next().value;
    if (firstKey) prewarmedTracks.delete(firstKey);
  }
  try {
    fetch(`${HOMESERVER_RELAY_ORIGIN}/api/resolve/${encodeURIComponent(videoId)}`, {
      method: 'GET',
      mode: 'cors',
      credentials: 'omit',
    }).catch(() => {});
  } catch {}
}

export function formatVideoQualityLabel(height: number): string {
  if (!Number.isFinite(height) || height <= 0) return 'Auto';
  if (height >= 2160) return '4K';
  if (height >= 1440) return '2K';
  return `${height}p`;
}
