# HANDOFF — CarHub VF5 (`car.nguyendong.cv` / `carhub-vf5.pages.dev`)

## 1. Trạng thái hiện tại
- **Cập nhật:** 2026-12-16 (**v9.8.0 — Nâng cấp Rạp Phim 5 nguồn Quốc tế 4K/1080p, 28 kênh Thể Thao Quốc Tế FAST 24/7 & Bộ lọc Gia đình 18+ đa tầng**) · **Trạng thái:** Đã build từ xa trên Google Colab Pro CPU High-RAM (`0` session treo), kiểm thử `10/10 PASS` (`tests/sourceScanner.test.ts` + `tests/streamingUpgrades.test.ts`), deploy live lên Cloudflare Pages `carhub-vf5` tại **`https://car.nguyendong.cv`** (`/api/health` xanh **11/11 nguồn `200 OK`**).

## 2. Đã hoàn thành
- **Nâng cấp Rạp Phim lên 5 nguồn + Đa Engine Quốc tế 4K/1080p (`showbox` — `functions/_lib/showboxSources.ts`, `functions/api/movie.ts`, `src/services/movie.ts`, `src/components/MoviesView.tsx`, `src/components/MoviePlayerStage.tsx`, `src/components/CoPilotRemoteView.tsx`):**
  - Tích hợp danh mục/tìm kiếm Cinemeta v3 (`Phổ biến 4K`, `Top IMDb`, `Phim lẻ 4K`, `Series Quốc tế`, `Hoạt hình`) kèm **bộ phân giải lai Edge + Client CORS** tổng hợp song song `NoTorrent` + `MovieBox/Stravo II` + `4KHDHub Cloudflare R2` + `CNCVerse 4K` (tự loại bỏ `.ts` lẻ, kiểm tra hạn chữ ký `X-Amz-Expires` của R2, chống Mixed Content `http://` và chuyển tiếp đủ `Referer`/`User-Agent`/`X-MB-Token`/`Origin` qua `/api/movie?action=proxy-hls|proxy-media`).
  - Tự động ghép chéo server **Vietsub & Thuyết minh HLS sạch QC** từ `KKPhim`/`VSMov` ngay trong trang chi tiết phim Quốc tế, đồng thời gắn 5 server chất lượng `4K/1080p` Quốc tế cho phim lẻ có `imdbId` trên `KKPhim`/`VSMov`.
  - Chuyển đổi phụ đề `.srt -> WEBVTT` chuẩn Safari/CarPlay tại `/api/movie?action=sub-vtt` (kết hợp `OpenSubtitles v3` + `Stravo II`), lazy-load `shaka-player` cho luồng MPEG-DASH (`.mpd`) và tự động nhảy luồng dự phòng kế tiếp khi gặp lỗi codec/mạng.
  - Mở rộng Tìm gộp song song **5 nguồn** trên cả màn hình xe lẫn điện thoại hàng ghế sau (**QR Co-Pilot**).
- **28 kênh Thể Thao Quốc Tế FAST & FTA 24/7 bản quyền miễn phí (`functions/_lib/freeGlobalSports.ts`, `functions/api/football.ts`, `functions/api/tv.ts`, `src/services/football.ts`, `src/components/FootballView.tsx`, `src/services/voiceCommands.ts`):**
  - Bổ sung 28 kênh HLS 1080p/720p không mã hóa DRM kèm CDN dự phòng (`FIFA+ HD`, `beIN SPORTS XTRA HD`, `CBS Sports Golazo`, `FIFA+ Women HD`, `Alkass One/Two HD`, `L'Équipe TV HD`, `DAZN Combat`, `PFL MMA`, `Bellator MMA`, `Swerve Combat`, `Glory Kickboxing`, `Red Bull TV HD`, `RACER Motorsports`, `Tennis Channel`, `Cricket Gold`, `FUEL TV`, `30A Golf Kingdom`, `World Poker Tour`, `Fox Sports News`, `Unbeaten Sports`, `CBS Sports HQ`, `NFL Channel`, `NHL Network`, `MLB Channel`, `Fubo Sports`, `Stadium`, `ACC Digital Network`).
  - Lên sóng đồng thời tại **Bóng Đá Trực Tiếp** (`source='fast'` — nguồn thứ 6 **`FAST 24/7`** bên cạnh `Cola TV`, `Xôi Chè`, `Gà Vàng`, `Xôi Lạc`, `Sút Bóng`, hiển thị thẻ kênh truyền hình 1 logo gọn gàng trên màn 8") và **TV Live** (nhóm ưu tiên **`Thể Thao Quốc Tế (FAST)`**), hỗ trợ khẩu lệnh `"Mở kênh FAST"` / `"Thể thao quốc tế"`.
- **Bộ lọc Gia đình · Ẩn phim & kênh 18+ đa tầng, BẬT mặc định (`functions/_lib/adultFilter.ts`, `src/utils/adultFilter.ts`, `src/components/Vf5ToolsModal.tsx`, `src/components/VideoPlayer.tsx`):**
  - Chặn 4 lớp trên cả `/api/movie` & `/api/tv`: cờ/thể loại JSON thô (`phim-18`, `NC-17`, `adult: true`), đồng bộ danh sách slug `phim-18` từ `KKPhim` & `NguonC` (cache isolate 15p), nhận diện mã studio JAV & từ khóa/slug nhạy cảm không làm ẩn nhầm phim chính thống (*1917*, *The Sixth Sense*, *Sussex*), và chặn kênh IPTV người lớn.
  - Bổ sung công tắc **`🔞 Chế độ Gia đình · Ẩn phim & kênh 18+`** trong **Tiện ích VF5 → Tab An toàn** (`carhub_family_safe_18`, mặc định `true`), tự xóa cache & lọc tức thì cả danh sách Yêu thích / Lịch sử xem.
- **Các nền tảng cốt lõi đã ổn định từ v7–v9.7.1:**
  - **Bộ quét & Tự chữa lành tên miền 24/7 (`functions/_lib/sourceScanner.ts`, `edge-domain/worker.js`):** Cron 30p/lần + `withSourceSelfHeal`, chống báo đỏ giả `HTTP 530` (retry `250ms` + `2-strike guard`), chống trang parked Bodis/Sedo.
  - **Tối ưu Apple CarPlay & Cockpit VF5:** Né thanh bar dọc bên trái CarPlay (`--carplay-left-inset`), FCP `0,45s` (inline Cockpit shell + Fast Race SW), phóng to toàn màn hình `fixed inset-0 z-[220]`, khóa hình an toàn khi xe chạy `> 15 km/h`, Báo Audio 4 giọng AI, và 100% YouTube Music/Video qua Note 8 HomeServer (`https://music.nguyendong.cv`).

## 3. Quyết định đã chốt & Không làm ngược lại
- **Không trả `status: 502` / `504` cho JSON lỗi từ Cloudflare Pages Functions** (tránh bị Custom Domain `car.nguyendong.cv` ghi đè thành `"error code: 502"`).
- **100% YouTube qua Note 8 HomeServer (`https://music.nguyendong.cv`), 0% SoundCloud, 0% `backdrop-blur` khi chạy Turbo CarPlay.**
- **Không gọi `audio.removeAttribute('src') + audio.load()` gây sự kiện `error` giả**; luôn bọc `sandbox` chống popup cho `<iframe>` phim bên thứ ba; không dịch ngược hay lấy luồng riêng tư từ ứng dụng thứ ba (`SportzX`).
- **Build nặng (`tsc && vite build`) luôn offload lên Google Colab Pro CPU High-RAM** (`colab-remote-build`) và tắt sạch session ngay sau khi kéo `dist/` về máy Mac.

## 4. Bước tiếp theo (nếu cần)
- Theo dõi độ ổn định thực tế của các CDN `Quốc tế 4K` & `FAST 24/7` trên màn hình VF5 / CarPlay qua `/api/health`.

## 5. Lệnh build, kiểm thử & deploy nhanh
```bash
node --test tests/sourceScanner.test.ts tests/streamingUpgrades.test.ts
# Build dist/ từ xa qua Google Colab Pro CPU High-RAM (xem skill colab-remote-build), sau đó deploy:
npx wrangler pages deploy dist --project-name carhub-vf5 --branch main
curl -fsS https://car.nguyendong.cv/api/health
```
