# HANDOFF — CarHub VF5 (`car.nguyendong.cv` / `carhub-vf5.pages.dev`)

## 1. Trạng thái hiện tại
- **Cập nhật:** 2026-12-16 (**v10.0.0 — Đồng bộ toàn diện kiến trúc Live TV Đa Nguồn & Đa Mirror chuẩn `BMK TV Home` lên CarHub VF5 + Bộ quét tốc độ CDN Video 24/7 từ Note 8**) · **Trạng thái:** Đã triển khai live trên `https://car.nguyendong.cv` (Cloudflare Pages `carhub-vf5` & Worker `carhub-edge-domain`), kiểm thử **`12/12` Unit Tests PASS**, build từ xa trên Google Colab Pro CPU High-RAM (`0` session treo).

## 2. Đã hoàn thành
- **Nâng cấp Live TV Đa Nguồn & Đa Luồng Dự Phòng chuẩn `BMK TV Home` (`v10.0.0` — `functions/_lib/liveTvAggregator.ts`, `functions/api/tv.ts`, `functions/_lib/freeGlobalSports.ts`, `src/services/tv.ts`, `src/hooks/useTvLive.ts`, `src/components/TvPlayerStage.tsx`, `src/components/TvLiveView.tsx`, `src/components/CockpitView.tsx`):**
  - **Hợp nhất song song 8 nguồn kênh trên Edge (`/api/tv?action=playlist`, Edge Cache 5 phút):** Gộp **48 kênh chuẩn nhà đài Việt Nam không mã hóa (`VERIFIED_SEEDS`)** (`VTV1..10`, `HTV1..9/HTVC`, `VTVcab ON Sports/Football/Golf/Phim Việt/Cine/Movies`, `14` kênh `SCTV2..20` chính thức `vtvdigital.vn`, `THVL1..5`) + nguồn chính `vmttv` (EPG `lichphatsong.io.vn/epg.xml`, 53+ đài địa phương, 43 đài Radio VOV/VOH, TV360) + **5 kho IPTV Việt Nam tự động kiểm định** (`iptv-org`, `adeel-vn`, `khanh71`, `bugsfree-vn`, `thung65-free`) + **28 kênh Thể Thao Quốc Tế FAST 24/7** (`~735+` kênh sạch, `~910+` luồng phát).
  - **Khử trùng thông minh, tối đa 6 Mirror/kênh & Tương thích 100% iOS Safari / Apple CarPlay:** Chuẩn hóa tên kênh (`canonicalChannelKey`), bảo vệ tuyệt đối `VTV6 HD` không bị luồng `vtvdigital.vn/manifest/vtv6` (`VTV10 Cần Thơ`) ghi đè, hỗ trợ cú pháp Kodi pipe `url|User-Agent=...&Referer=...`, gộp khoá ClearKey đa CDN, loại bỏ luồng multicast ISP (`/udp/`, `/rtp/`) & proxy rác, và **xếp mirror HLS không mã hóa (`.m3u8`) lên vị trí #1** trước luồng DASH ClearKey (`.mpd`) để iPhone & Apple CarPlay phát mượt trực tiếp không vướng giới hạn MSE ClearKey.
  - **Tự động nhảy Mirror dự phòng & Nút chọn nhanh `Nguồn 1/N`:** `TvPlayerStage` tự động phục hồi theo chuỗi `Direct → Proxy → Mirror #2..#6` không giật lỗi, đồng thời hỗ trợ bấm đổi tay `Nguồn 1/N` ngay trên thanh điều khiển TV Live, Cockpit và chế độ Toàn màn hình.
- **Bộ quét tốc độ CDN Video thực tế 24/7 từ Note 8 Homeserver + Tự động ưu tiên nguồn nhanh nhất (`v9.9.0` — `functions/_lib/sourceScanner.ts`, `edge-domain/worker.js`, `functions/api/sources.ts`, `functions/_lib/movieSources.ts`, `functions/api/movie.ts`, `src/services/movie.ts`, `src/components/MoviesView.tsx`, `src/components/MoviePlayerStage.tsx`):**
  - **Note 8 Homeserver (`bmkbox_guardian.py` chạy nền 24/7, chu kỳ 10 phút/lần trên Wi-Fi Fiber):** Không chỉ ping JSON API mà tự tải thử **384 KB phân đoạn video giữa phim (`mid_seg`)** trên cả 5 nguồn (`kkphim`, `showbox`, `cobephim`, `vsmov`, `nguonc`) để đo chính xác `streamTtfbMs` & `throughputMbps` thực tế tại Việt Nam (phát hiện ngay hiện tượng Backblaze B2 `p*.streamvsmov.com` nghẽn `cf-cache-status: MISS` hay `embed*.streamc.xyz` chặn Cloudflare), chấm điểm `speedScore` (`0..100`) và đẩy về `CARHUB_KV` (`movie_speed_telemetry:v1` qua `POST /api/sources?action=telemetry`).
  - **Gộp chéo đa nguồn & Sắp xếp Server theo điểm tốc độ Note 8 (`crossSearchPartnerDirectServers` + `sortServersByNote8Speed`):** Khi mở bất kỳ phim nào trên `KKPhim`, `VSMov`, `CoBePhim`, `NguonC` hay `Quốc tế 4K`, `/api/movie?action=detail` tự động dò chéo nguồn anh em (cả theo `slug` lẫn `name`/`originName` + `±1 năm` trong `1.8s`) và **đưa Server Direct HLS có điểm Mbps Note 8 cao nhất lên vị trí #1** (đẩy VSMov chậm & NguonC iframe embed xuống dự phòng cuối); đồng thời kiểm tra tồn tại `#EXTM3U` thật trong `resolve-vsmov`.
  - **Triệt tiêu độ trễ mở phim & Tự động nhảy Server khi lag/lỗi (`MoviesView.tsx`, `MoviePlayerStage.tsx`):** Thanh nguồn phim tự sắp xếp & chọn nguồn nhanh nhất theo điểm Note 8 (kèm huy hiệu `Mbps`), giới hạn tiền xử lý `clean-m3u8` `<= 1.4s` (bỏ qua bước tải kép trên VSMov & proxy HLS), và thêm **watchdog 7.5 giây + `onAutoSwitchServer`** tự động chuyển sang server tốc độ cao kế tiếp (giữ nguyên giây đang xem) ngay khi server hiện tại kẹt tải hoặc báo luồng không tồn tại.
- **Rạp Phim 5 nguồn Quốc tế 4K/1080p, 28 kênh Thể Thao Quốc Tế FAST 24/7 & Chế độ Gia đình 18+ (`v9.8.0`):**
  - Nguồn thứ 5 **`Quốc tế 4K` (`showbox`)** (Cinemeta v3 đã lọc phim chưa ra mắt + `NoTorrent` / `MovieBox` / `4KHDHub R2` / `CNCVerse` + phụ đề Việt `.srt -> WEBVTT` + lazy `shaka-player` DASH + tìm gộp 5 nguồn trên cả màn xe & QR Co-Pilot).
  - **28 kênh Thể Thao Quốc Tế FAST 24/7** (`FIFA+ HD`, `beIN SPORTS XTRA`, `CBS Sports Golazo`, `DAZN Combat`, `Red Bull TV`...) trên cả **Bóng Đá (`FAST 24/7`)** lẫn **TV Live (`Thể Thao Quốc Tế (FAST)`)**.
  - **Bộ lọc Gia đình · Ẩn phim & kênh 18+ đa tầng** (bật mặc định, công tắc trong **Tiện ích VF5 → Tab An toàn**).
- **Nền tảng cốt lõi v7–v9.7.1:** Quét & tự chữa lành tên miền 30p/lần (`2-strike guard`), né thanh trái Apple CarPlay (`--carplay-left-inset`), FCP `0,45s`, khóa hình `> 15 km/h`, Báo Audio 4 giọng AI, và 100% YouTube qua Note 8 (`https://music.nguyendong.cv`).

## 3. Quyết định đã chốt & Không làm ngược lại
- **Không trả `status: 502` / `504` cho JSON lỗi từ Cloudflare Pages Functions** (tránh bị Custom Domain `car.nguyendong.cv` ghi đè thành `"error code: 502"`).
- **100% YouTube qua Note 8 HomeServer (`https://music.nguyendong.cv`), 0% SoundCloud, 0% `backdrop-blur` khi chạy Turbo CarPlay.**
- **Luôn đo tốc độ bằng phân đoạn video giữa phim từ Note 8 Homeserver** (tránh bị đánh lừa bởi JSON API `200 OK` hoặc cache phân đoạn đầu trên CDN chậm); luôn đặt iframe embed bên thứ ba sau tất cả các server Direct HLS.
- **Build nặng (`tsc && vite build`) luôn offload lên Google Colab Pro CPU High-RAM** (`colab-remote-build`) và tắt sạch session ngay sau khi kéo `dist/` về máy Mac.

## 4. Lệnh build, kiểm thử & deploy nhanh
```bash
node --test tests/sourceScanner.test.ts tests/streamingUpgrades.test.ts
cd edge-domain && npx wrangler deploy && cd ..
npx wrangler pages deploy dist --project-name carhub-vf5 --branch main
curl -fsS https://car.nguyendong.cv/api/sources | head -c 500
```
