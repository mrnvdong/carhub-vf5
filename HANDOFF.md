# HANDOFF — CarHub VF5 (`car.nvdong.site` / `carhub-vf5.pages.dev`)

## 1. Trạng thái hiện tại
- **Cập nhật:** 2026-12-10 · **Trạng thái:** Vận hành ổn định tại **`https://car.nvdong.site`** và **`https://carhub-vf5.pages.dev`** (Cloudflare Pages + KV `CARHUB_KV`, Service Worker `carhub-vf5-shell-v6`).
- **Đã gỡ hoàn toàn SoundCloud:** Xóa `functions/api/soundcloud.ts`, toàn bộ hàm/nút/nhãn SoundCloud trên Frontend, Remote QR & Cloud Sync, đồng thời tự lọc sạch các bài `sc_*` cũ trong `localStorage` / KV để không bao giờ lỗi phát.
- **Tối ưu đặc chủng cho màn VF5 8" & Apple CarPlay iOS (`APTV` / `asCar` WKWebView):**
  - **Chống lag triệt để (0% GPU Blur + Turbo 60fps):** Gỡ bỏ toàn bộ `backdrop-blur-*` trong `theme.ts`, `CarCockpitMap.tsx`, `CarSearchModal.tsx`, `VideoPlayer.tsx` (`blurCount = 0`), tắt nền động tốn GPU, giới hạn DPR WebGL MapLibre `1.35x` + ẩn khối nhà `fill-extrusion` 3D ở chế độ Turbo, hoãn mount WebGL `130ms`, hạ tần số `onTimeUpdate` về `1 Hz` khi không hiện lời đồng bộ, và tách gói `React.lazy` giúp JS khởi động giảm từ **`610 KB` xuống `443 KB`** (kèm nạp ngầm hộp Tìm kiếm sau `1.2s`).
  - **Chống chữ/nút bị nhỏ trên VF5 8":** Nâng hệ thống tỉ lệ lên **5 mức** (`92%` → `108%` → `124%` → **`140% To VF5`** mặc định trên iOS CarPlay → **`158% Siêu Đại 8"`**), tự bù `font-size` gốc tới `26.2px` khi WebView CarPlay giả lập khung desktop `1280×720`, chuyển chữ `px` cứng sang `rem`, tích hợp nút **`A+` phóng to 1 chạm** ngay trên Cockpit và **Thanh HUD Gọn 1 dòng** tự động mở thêm ~35% chiều cao cho khung Nhạc / Lời Karaoke / Video.
  - **Tính năng thực chiến mới:** Tự lưu & phát tiếp vị trí nghe dở (**Auto-Resume Mix >= 8 phút**) cho nhạc nonstop/podcast dài; vá triệt để race condition `error` rỗng trên `<audio>` khi chuyển nguồn và nối tiếp đúng giây khi bấm `Nhạc ↔ Video` ngay trong Cockpit.

## 2. Đã hoàn thành & File chính
- **Xóa SoundCloud & làm sạch dữ liệu:** [functions/api/remote.ts](functions/api/remote.ts), [functions/api/sync.ts](functions/api/sync.ts), [src/services/api.ts](src/services/api.ts), [src/types/index.ts](src/types/index.ts), [src/App.tsx](src/App.tsx).
- **Zero-Blur Theme, Turbo CarPlay & Tách gói JS:** [src/utils/theme.ts](src/utils/theme.ts), [src/index.css](src/index.css), [vite.config.ts](vite.config.ts), [src/components/CarCockpitMap.tsx](src/components/CarCockpitMap.tsx).
- **HUD 1 dòng VF5 8", Nút `A+` 5 mức & Auto-Resume Mix:** [src/components/CockpitView.tsx](src/components/CockpitView.tsx), [src/components/VideoPlayer.tsx](src/components/VideoPlayer.tsx), [src/components/CarSearchModal.tsx](src/components/CarSearchModal.tsx), [src/components/CoPilotRemoteView.tsx](src/components/CoPilotRemoteView.tsx).

## 3. Quyết định đã chốt & Không làm ngược lại
- **100% YouTube qua Note 8 HomeServer (`https://music.nvdong.site`, 0% iframe, 0% SoundCloud):** Nghe nhạc dùng Direct AAC Range 206 + cache UFS 2 GB; Video dùng Adaptive HLS `240p → 4K`; hỗ trợ trọn bộ EQ 5 băng tần loa VF5.
- **Không dùng lại `backdrop-blur` tràn lan đè lên canvas WebGL MapLibre** để bảo vệ tốc độ khung hình trên iPhone khi vừa render WebGL vừa mã hóa H.264 chiếu lên CarPlay.
- **Không gọi `audio.removeAttribute('src') + audio.load()` ngay trước khi gán `audio.src` mới** (tránh sự kiện `error` bất đồng bộ làm nhảy nhầm sang luồng dự phòng).
- **Bảo mật:** Không commit `node_modules/`, `dist/`, `.wrangler/`, khóa hay dữ liệu nhạy cảm.

## 4. Lệnh build, kiểm thử & deploy nhanh
```bash
npm run build
npx wrangler pages deploy dist --project-name carhub-vf5 --branch main
curl -fsS https://car.nvdong.site/api/health
```
