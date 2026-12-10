# HANDOFF — CarHub VF5 (`car.nvdong.site` / `carhub-vf5.pages.dev`)

## 1. Trạng thái hiện tại
- **Cập nhật:** 2026-12-10 · **Trạng thái:** Đang vận hành ổn định tại **`https://car.nvdong.site`** và **`https://carhub-vf5.pages.dev`** (Cloudflare Pages + KV `CARHUB_KV`).
- **Phát YouTube 0% iframe qua Note 8 HomeServer (thích ứng tới 4K):** Toàn bộ YouTube (cả chế độ **Nghe nhạc** lẫn **Video YT thích ứng ABR `240p → 1080p → 2K → 4K`** & **Toàn màn hình**) chạy thuần HTML5 `<audio>` / `<video>` qua **`https://music.nvdong.site`** (0% quảng cáo, 0% khóa nhúng `150`/`101`, bật trọn bộ **EQ 5 băng tần loa VF5 + Speed-Sensitive Volume** cho cả YouTube).
- **Kiểm chứng thực tế (Chrome Headless trên `car.nvdong.site`):**
  - Nghe nhạc AAC (mix 73 phút `kPKall6GWHg`): `ytIframeCount=0`, `readyState=4`, `paused=false`, tua 25s tức thì (`Range 206`), nối tiếp đúng giây khi chuyển `Nghe nhạc ↔ Video YT`, `playingVideos=0` / `playingAudios=0` (0 chồng tiếng).
  - Video thích ứng ABR (`dQw4w9WgXcQ` 4K Remaster): `AUTO` tự leo **`1920×1080` (`16,6 Mbps`) → `2560×1440` 2K (`18,9 Mbps`)**, chọn thủ công giải mã thực **`3840×2160` 4K** (`readyState=4`), `0` lỗi relay.

## 2. Đã hoàn thành
- **Dịch vụ kết nối HomeServer** ([src/services/homeserverRelay.ts](src/services/homeserverRelay.ts)):
  - Nghe nhạc (`ytmusic`): `https://music.nvdong.site/api/stream/:id?fmt=aac` (tận dụng chung bộ đệm UFS 2 GB trên Note 8, tự fallback sang `/api/hls/:id/index.m3u8` nếu cần).
  - Video YT (`classic` & Fullscreen): `https://music.nvdong.site/api/hls-video/:id/master.m3u8?max=2160` (tự thích ứng ABR `240p → 1080p → 2K → 4K` không khóa theo kích thước khung phát, kèm nút chọn chất lượng **`Auto · 1080p / 2K / 4K`** lưu `localStorage`, tự hạ về 1080p H.264 nếu GPU xe không giải mã được VP9 2K/4K, và tự fallback về audio nếu video không có HLS).
- **Thay thế hoàn toàn YouTube `<iframe>` trong [src/components/VideoPlayer.tsx](src/components/VideoPlayer.tsx):**
  - Xóa sạch `iframeRef`, `postEmbedCommand`, `window.message`, `needsIframeTapHint`.
  - Gắn `attachAudioEq`, `updateGlobalEqSettings`, `updateGlobalEqSpeed` cho cả `audioRef` lẫn `ytVideoRef` (`crossOrigin="anonymous"`), cập nhật mô tả trong [src/components/Vf5ToolsModal.tsx](src/components/Vf5ToolsModal.tsx).
  - Bảo toàn vị trí giây phát chính xác (`captureModeHandoff`) khi chuyển 1 chạm `Nghe nhạc ↔ Video YT`, giữ nguyên SponsorBlock, Lời bài hát đồng bộ v6, phím vô lăng, Cockpit chia đôi và tự phát tiếp sau giọng nói dẫn đường.
- **Sức khỏe & bảo mật:** Thêm `car.nvdong.site` vào [functions/_lib/security.ts](functions/_lib/security.ts), thêm kiểm tra `note8-relay` vào [functions/api/health.ts](functions/api/health.ts), nâng cache Service Worker lên `carhub-vf5-shell-v5` ([public/sw.js](public/sw.js)).

## 3. Quyết định đã chốt & Không làm ngược lại
- **Dùng chung Note 8 Relay qua `https://music.nvdong.site` (Direct CORS `*`)** thay vì proxy vòng qua Cloudflare Pages Function → giảm 1 chặng mạng, tiết kiệm 50% request Cloudflare, dùng chung cache đĩa 2 GB giữa `music.nvdong.site` và xe VF5.
- **Không quay lại YouTube `<iframe>`:** HTML5 `<audio>` / `<video>` thuần cho phép EQ 5 băng tần, tua tức thì và không bị chặn trên CarPlay/xe hơi.
- **Bảo mật:** Không commit `node_modules/`, `dist/`, `.wrangler/`, bí mật hay khóa vào Git.

## 4. Lệnh build & deploy nhanh
```bash
npm run build
npx wrangler pages deploy dist --project-name carhub-vf5 --branch main
curl -fsS https://car.nvdong.site/api/health
```
