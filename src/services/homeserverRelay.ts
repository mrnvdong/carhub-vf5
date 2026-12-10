// Direct Zero-Iframe YouTube Audio & Video Relay powered by Note 8 HomeServer (via music.nvdong.site).
// - Music mode: 128 kbps AAC M4A with HTTP 206 Range + Note 8 2 GB UFS LRU cache (<20ms HIT),
//   with automatic HLS audio fallback if progressive fails.
// - Video mode: Adaptive 360p -> 480p -> 720p -> 1080p -> 2K (1440p) -> 4K (2160p) HLS
//   (native AVPlayer on iOS/CarPlay, hls.js ABR on Chrome/Android).
// - Full CORS (Access-Control-Allow-Origin: *) -> enables CarHub VF5 5-band DSP Equalizer & Speed-Volume on YouTube!

export const HOMESERVER_RELAY_ORIGIN = 'https://music.nvdong.site';

export function getYoutubeAudioStreamUrl(videoId: string, fmt: 'aac' | 'opus' = 'aac'): string {
  return `${HOMESERVER_RELAY_ORIGIN}/api/stream/${encodeURIComponent(videoId)}?fmt=${fmt}`;
}

export function getYoutubeAudioHlsUrl(videoId: string): string {
  return `${HOMESERVER_RELAY_ORIGIN}/api/hls/${encodeURIComponent(videoId)}/index.m3u8`;
}

export function getYoutubeVideoHlsUrl(videoId: string, maxHeight = 2160): string {
  return `${HOMESERVER_RELAY_ORIGIN}/api/hls-video/${encodeURIComponent(videoId)}/master.m3u8?max=${maxHeight}`;
}

export function formatVideoQualityLabel(height: number): string {
  if (!Number.isFinite(height) || height <= 0) return 'Auto';
  if (height >= 2160) return '4K';
  if (height >= 1440) return '2K';
  return `${height}p`;
}
