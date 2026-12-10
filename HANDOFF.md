# HANDOFF — CarHub VF5 (`car.nvdong.site` / `carhub-vf5.pages.dev`)

## 1. Trạng thái hiện tại
- **Cập nhật:** 2026-12-11 (**v8 — Tích hợp Bóng Đá Trực Tiếp 4 nguồn BLV Việt**) · **Trạng thái:** Đã build (`tsc && vite build` sạch lỗi, `FootballView` lazy chunk `7.35 kB` gzip), kiểm chứng E2E 4/4 nguồn trả `#EXTM3U 200 OK`, cập nhật Service Worker `carhub-vf5-shell-v9` và đẩy mã nguồn lên nhánh `main` (`mrnvdong/carhub-vf5`). *(Lưu ý: `wrangler` OAuth trên Note 8 đã hết hạn nên cần chạy 1 lệnh `npx wrangler pages deploy dist --project-name carhub-vf5 --branch main` trên MacBook để phát hành bản v8 lên `car.nvdong.site` nếu Pages chưa tự auto-deploy từ GitHub.)*
- **Bóng Đá Trực Tiếp 4 nguồn BLV Tiếng Việt (`functions/api/football.ts`, `src/services/football.ts`, `src/components/FootballView.tsx`):**
  - Tổng hợp trực tiếp 4 nhà đài từ hệ sinh thái BMKF TV: **Cola TV** (`api.cltvlv.com`), **Xôi Chè** (`xoiche.live`), **Gà Vàng** (`gavang69.com` + `/v2/match-streams` đa CDN Alibaba/Tencent qua Proxy `Referer`/`Origin`), và **Xôi Lạc** (`xoilacz.ca` + tự chuyển `.flv -> .m3u8` chuẩn iOS CarPlay/Safari).
  - Giao diện chia đôi chuẩn màn VF5 8" (cả Sáng/Tối, 0% blur Turbo, tự cập nhật tỷ số 60s), tự động failover `Direct -> Proxy -> BLV kế tiếp`, nút **Chỉ nghe BLV** (hiển thị bảng tỷ số an toàn khi lái xe), tích hợp **Khóa hình > 15 km/h**, **Giọng nói tiếng Việt** (`"Mở bóng đá"`, `"Xem trận Arsenal"`, `"Mở Gà Vàng"`...) và **QR Co-Pilot** (chọn trận chiếu lên xe từ điện thoại hàng ghế sau).
- **Tổng rà soát & Vá dứt điểm các lỗi logic / nguồn dữ liệu thực tế (v7):**
  1. **Vá lỗi Cloudflare Custom Domain (`car.nvdong.site`) nuốt JSON lỗi `HTTP 502`/`504`:** Chuyển toàn bộ mã lỗi catch JSON ở `functions/api/*.ts` từ `502`/`504` sang `500` để Cloudflare không ghi đè nội dung thành chuỗi thô `"error code: 502"`.
  2. **Rạp Phim 4 nguồn sống 100% + Chống Popup Quảng cáo:**
     - Cập nhật tên miền **CoBePhim** từ `cobephim.club` (bị redirect 301 mất đường dẫn sâu) sang **`https://cobephim.rest`**, khôi phục hoàn toàn trang chi tiết phim, danh sách tập & tách luồng `.m3u8`.
     - Thay thế nguồn **K20** (`sc.k-20.xyz` đã chết hầm `530`) bằng **`NguonC` (`https://phim.nguonc.com/api`, 33.800+ phim)** kèm cơ chế **tự động dò & ghép luồng Direct HLS Sạch QC từ KKPhim/VSMov** ngay trên trang chi tiết + tự cứu hộ các phim `k20` cũ đã lưu trong Lịch sử/Yêu thích + hỗ trợ Tìm gộp 4 nguồn trên cả Màn Xe lẫn điện thoại QR Co-Pilot.
     - Bọc `sandbox="allow-scripts allow-same-origin allow-forms allow-presentation"` cho `<iframe>` Embed (chặn tuyệt đối quảng cáo popup/chuyển trang) và đưa lớp **Khóa hình an toàn `> 15 km/h`** phủ lên cả chế độ Embed lẫn HLS.
  3. **Báo Audio (`functions/api/news.ts` + `useNewsAudio.ts`) rảnh tay thực chiến:**
     - Chuyên mục **`🎙️ Bản tin Audio`** tự lọc song song các bài tin **mới nhất trong ngày** có đủ 4 giọng đọc AI `.m4a` (thay vì trang `/audio.epi` cũ ngừng cập nhật của Báo Mới), tự bồi nội dung bài gốc cho tin `-a<id>.epi`, và hỗ trợ cả `GET` lẫn `POST` cho `/api/news?action=tts`.
     - Vá lỗi báo đỏ giả khi `src` rỗng trên `<audio>` và **tự động chuyển sang đọc Giọng AI Server** khi bài mới chưa có file `.m4a` thu sẵn (không bao giờ im tiếng khi đang lái xe).
  4. **Trạm sạc VinFast/V-Green & POI quanh xe (`functions/api/places.ts`):** Loại bỏ nhiễu từ khóa `"Green"` và văn phòng công ty, xếp hạng **`mode=ev` chuẩn theo khoảng cách gần nhất thực tế** (`3.7 km` luôn đứng trước `5.5 km`), bổ sung `mode=gas` (Cây xăng gần nhất).
  5. **TV Live & VOV Giao thông (`functions/api/tv.ts`):** Tự chuẩn hóa link Wowza `chunklist_w<id>.m3u8` sang `/playlist.m3u8` để VOV Giao thông Hà Nội / TP.HCM không bao giờ chết link khi Wowza xoay phiên.
  6. **Trợ lý Giọng nói Tiếng Việt v2 (`voiceCommands.ts` + `App.tsx`):** Mở rộng lên **16 nhóm lệnh rảnh tay** (Tạm dừng, Phát tiếp, Bài tiếp theo, Bài trước, Đài Auto-Mix, Ngẫu nhiên, Yêu thích, Tìm trạm sạc / bãi đỗ xe / cây xăng / cà phê / TTTM, Phóng to / Thu nhỏ cỡ chữ, Chuyển Nhạc ↔ Video, Mở QR / EQ / Pin VF5 / HUD / Phim / VOV / Báo / Sáng-Tối).
  7. **Tối ưu CarPlay iOS & Màn VF5 8":** 0% `backdrop-filter` toàn cục khi bật Turbo (`html[data-turbo='1']`), 5 mức tỉ lệ chữ (`92% → 158%`), tách gói `React.lazy`, Auto-Resume Mix `>= 8 phút`, 100% YouTube qua Note 8 HomeServer (`https://music.nvdong.site`, 0% SoundCloud, 0% iframe YouTube).

## 2. File chính
- **Backend Functions:** [functions/api/football.ts](functions/api/football.ts), [functions/_lib/movieSources.ts](functions/_lib/movieSources.ts), [functions/api/movie.ts](functions/api/movie.ts), [functions/api/news.ts](functions/api/news.ts), [functions/api/places.ts](functions/api/places.ts), [functions/api/tv.ts](functions/api/tv.ts), [functions/api/health.ts](functions/api/health.ts), [functions/api/remote.ts](functions/api/remote.ts), [functions/api/sync.ts](functions/api/sync.ts).
- **Frontend & Voice/UX:** [src/components/FootballView.tsx](src/components/FootballView.tsx), [src/services/football.ts](src/services/football.ts), [src/services/voiceCommands.ts](src/services/voiceCommands.ts), [src/App.tsx](src/App.tsx), [src/components/VideoPlayer.tsx](src/components/VideoPlayer.tsx), [src/components/MoviesView.tsx](src/components/MoviesView.tsx), [src/components/MoviePlayerStage.tsx](src/components/MoviePlayerStage.tsx), [src/hooks/useNewsAudio.ts](src/hooks/useNewsAudio.ts), [src/components/CoPilotRemoteView.tsx](src/components/CoPilotRemoteView.tsx), [src/index.css](src/index.css).

## 3. Quyết định đã chốt & Không làm ngược lại
- **Không trả `status: 502` / `504` cho JSON lỗi từ Cloudflare Pages Functions** (tránh bị Custom Domain `car.nvdong.site` ghi đè thành `"error code: 502"`).
- **100% YouTube qua Note 8 HomeServer (`https://music.nvdong.site`), 0% SoundCloud, 0% `backdrop-blur` khi chạy Turbo CarPlay.**
- **Không gọi `audio.removeAttribute('src') + audio.load()` gây sự kiện `error` giả**; luôn bọc `sandbox` chống popup cho `<iframe>` phim bên thứ ba.

## 4. Lệnh build, kiểm thử & deploy nhanh
```bash
npm run build
npx wrangler pages deploy dist --project-name carhub-vf5 --branch main
curl -fsS https://car.nvdong.site/api/health
```
