# HANDOFF — CarHub VF5 (`car.nguyendong.cv` / `carhub-vf5.pages.dev`)

## 1. Trạng thái hiện tại
- **Cập nhật:** 2026-12-12 (**v9.7 — Bộ quét & Tự cập nhật tên miền nguồn Phim/Bóng đá 24/7 (`Cloudflare Cron + KV + Self-Heal`)**) · **Trạng thái:** Đã triển khai live 100% cả Worker [`carhub-edge-domain`](edge-domain/worker.js) (`schedule: */30 * * * *`) lẫn Pages `carhub-vf5` tại **`https://car.nguyendong.cv`** (`/api/sources` **`10/10` XANH** trong `805ms`, `/api/health` **`9/9` XANH**, `/api/football` **`172` trận / `51` live**).
- **Bộ quét & Tự chữa lành tên miền tự động (`functions/_lib/sourceScanner.ts`, `edge-domain/worker.js`, `functions/api/sources.ts`, `football.ts`, `movie.ts`, `movieSources.ts`, `health.ts`):**
  - Quét định kỳ 30 phút/lần trên Edge Worker + tự chữa lành giữa chu kỳ (`withSourceSelfHeal`, cooldown `5p/nguồn`) khi nguồn bất kỳ gặp DNS/403/530/timeout/trang parked.
  - Xác thực **dấu vân tay DOM/JSON + Anti-Parking** (chặn tuyệt đối trang rao bán domain Bodis/Sedo/GoDaddy & Cloudflare challenge giả HTTP 200), đọc giới hạn đầu HTML `768 KB` (`readResponseHead`) cho trang SSR nặng, tự học sẵn mirror phụ từ `canonical`/`og:url`/link nội trang (`altUrls`), chỉ ghi `CARHUB_KV` (`source_domains:v1`) khi có thay đổi hoặc tới chu kỳ `6h` heartbeat, và tự đẩy cảnh báo Telegram qua секрет Worker khi đổi domain.
  - Phơi API đọc công khai **`GET https://car.nguyendong.cv/api/sources`** cho BMKF TV Android TV & Note 8 Box + **`POST /api/sources/scan`** (xác thực timing-safe `X-Scanner-Key` / `isTrustedAppRequest`).
- **Né thanh bar dọc bên trái Apple CarPlay (`index.html`, `src/index.css`, `src/App.tsx`, `VideoPlayer.tsx`, `CockpitView.tsx`, `FootballView.tsx`, `TvLiveView.tsx`, `HudOverlay.tsx`, `Vf5ToolsModal.tsx`, `NoTouchPairingOverlay.tsx`):**
  - Thêm biến CSS chuẩn `--carplay-left-inset: max(env(safe-area-inset-left, 0px), var(--carplay-user-left-inset, 0px))` tính ngay trước lần vẽ đầu tiên (0ms CLS, không cộng dồn khi WebView đã có `safe-area-inset-left`).
  - Chế độ **`Tự động`** nhận diện Apple CarPlay iOS ngang (chừa `68px` ở 800×480, `74px` ở 980×552, `84px` ở 1280×720; tự về `0px` trên Desktop & điện thoại dọc); có cụm chỉnh nhanh ngay trong **Menu nhanh CarHub VF5** (`Tự động • Tắt • 56px • 72px • 88px • 104px`) và tham số URL `?leftbar=72`.
  - Áp dụng đồng bộ `.carplay-safe-fixed`, `.carplay-safe-center`, `.carplay-safe-left-edge` cho toàn bộ khung app, toàn màn hình Video/TV/Bóng Đá/HUD, các modal, toast và nút căn giữa; tinh gọn Menu nhanh vừa khít màn 800×480 không bị cắt.
- **Triệt tiêu màn đen ~5 giây lúc mới mở trang (`index.html`, `src/App.tsx`, `VideoPlayer.tsx`, `public/sw.js`, `vite.config.ts`, `edge-domain/worker.js`):**
  - Đo thực tế live trên `car.nguyendong.cv`: **FCP giảm từ `3,46s` → `0,45s`** (tải lại **`0,27s`**), **Cockpit sẵn sàng giảm từ `5,42s` → `0,48s`**.
  - Thêm khung khởi động Cockpit nội tuyến (inline HTML/CSS theo Sáng/Tối + lề trái CarPlay) trong `index.html`; bỏ chặn render Cockpit chờ `/api/search` (tải Bản đồ 3D song song danh sách nhạc); bật Cloudflare Edge Cache (`caches.default`) cho `/assets/*` trong `edge-domain/worker.js`; tách chunk `vendor-react` + lazy-load `TvPlayerStage`; đổi SW `carhub-vf5-shell-v16` sang **Fast Race 900ms** + làm mới cache ngầm.
- **Vá nguồn Xôi Lạc & Thêm nguồn thứ 5 Sút Bóng TV (`functions/api/football.ts`, `FootballView.tsx`, `services/football.ts`, `voiceCommands.ts`):**
  - **Xôi Lạc (`xoilac`):** Chuyển UA fetch embed sang **iPhone Safari (`IOS_SAFARI_UA`)** để cả Server 1 (`zundrixmediapipeline`/`quickscoreboardz`) lẫn Server 2 (`myloventransitcdn`) trả trực tiếp `.m3u8` đã ký hợp lệ thay vì `.flv` gãy chữ ký khi đổi đuôi; đặt mặc định **`needsProxy: true`** (kèm `Referer` + `IOS_SAFARI_UA`) vượt qua lỗi `403 denied by Referer ACL`; dự phòng mirror `xoilacz.ca` → `xoilaczlz.co`; bỏ `video.load()` trong `cleanupPlayer()` + thêm `playSeqRef` chặn sự kiện `onError` giả trên Safari/CarPlay.
  - **Sút Bóng TV (`sutbong` — nguồn thứ 5):** Tích hợp `https://sutbongtv.tv/` (`match-item` bóng đá `sport-id="1"`) kết hợp `https://biz.vnres.co/api/live/livingRoom` (nạp toàn bộ phòng BLV đang phát chỉ trong 1 request 6.8 KB, chuẩn hóa `pull*.scstream.net -> pull.niues.live` và `.flv -> .m3u8` Direct CORS `200 OK` cho cả `.m3u8` lẫn `.ts`), chống nhầm trận bằng cửa sổ thi đấu `[−3.5h, +10p]`, dự phòng `/wp-json/soco/v1/stream/resolve`, hỗ trợ lọc chip & giọng nói (`"Mở Sút Bóng"`).
- **Tối ưu giao diện chọn trận Bóng Đá & chọn kênh TV cho màn xe 8" / CarPlay (`FootballView.tsx`, `TvLiveView.tsx`):**
  - Gộp 3 hàng lọc/tìm kiếm cồng kềnh thành **2 thanh 1 dòng không rớt chữ** (Tìm + nút lọc `Đang đá (N)` + Cập nhật ở hàng 1; dải nguồn nhà đài/nhóm kênh cuộn ngang `h-7` ở hàng 2), giải phóng thêm ~75px chiều cao cho danh sách chọn trận/kênh.
  - Đổi thẻ trận đấu từ bố cục 3 cột đối xứng (từng cắt tên đội còn `Er...` vs `Ka...`) sang **bố cục Scoreboard 2 dòng rộng ngang** (đọc rõ toàn bộ tên đội nhà/đội khách + tỷ số phải + trạng thái LIVE/nguồn gọn bên phải), hiển thị mượt **3–4 trận cùng lúc** thay vì chỉ 1 trận.
  - Thu gọn header & thanh điều khiển bên khung phát và cân tỷ lệ chia đôi `50% / 50%` trên màn `car:`.
- **Sửa lỗi Phóng to / Toàn màn hình Bóng Đá & TV Live (`FootballView.tsx`, `TvLiveView.tsx`, `TvPlayerStage.tsx`, `VideoPlayer.tsx`):**
  - Trước đây nút phóng to chỉ ẩn cột danh sách bên phải nên khung phát vẫn kẹt trong card, margin dock phải `car:pr-[5.5rem]` và header/footer chiếm chỗ. Nay chuyển sang **`fixed inset-0 z-[220] w-screen h-[100dvh] bg-black`** tràn mép thật sự, nâng `tvStageWrapperRef` lên `z-[220]` đè lên dock nổi `z-40`, hỗ trợ **`requestFullscreen()`** + **`webkitEnterFullscreen()`** (iOS) và **chạm đúp** vào video để phóng to/thu nhỏ kèm thanh nổi tự ẩn (Thu nhỏ, Đổi kênh/BLV, Play/Pause, Mute, Chỉ BLV).
  - Bổ sung `aspect-video` cân đối trên màn hình dọc & gỡ bỏ khóa xoay tròn giả `onStalled` trên `<video>` TV/Bóng Đá.
- **Vá lỗi vừa nghe vừa quay tròn (`isBuffering` kẹt `true` trên CarPlay/Safari) & tối ưu mix > 1.5 tiếng:**
  - Gỡ `onStalled={() => setIsBuffering(true)}` khỏi `<audio>` trong `src/components/VideoPlayer.tsx` (Safari thường phát `stalled` khi đã tải đủ cửa sổ `Range 206` trong lúc nhạc vẫn chạy).
  - Chỉ bật `isBuffering` trong `onWaiting` khi `readyState < 3`, đồng thời tự tắt `isBuffering` tại `onCanPlayThrough`, `onSeeked`, khi `onTimeUpdate` thấy `currentTime` đang chạy, và trong watchdog 3s.
  - Nâng trần UFS cache `CACHE_TRACK_MAX_BYTES` trong Note 8 Relay (`relay.mjs`) từ `80 MB` lên **`120 MB`** để các playlist/mix dài 1.5–2 tiếng được cache trọn vẹn xuống đĩa UFS.
- **Sửa lỗi lag/đơ nhạc & báo "Trình duyệt không phát được luồng media" (v9 — đồng bộ cả 3 tầng CarHub VF5 + Worker `music.nguyendong.cv` + Note 8 Relay):**
  1. **Tầng Frontend (`src/components/VideoPlayer.tsx`, `src/services/homeserverRelay.ts`, `index.html`):**
     - Vá lỗi tranh chấp `el.play().catch(NotSupportedError)` vs `<audio onError>` vốn nhảy thẳng vào `failActiveTrack('Trình duyệt không phát được luồng media')` trước khi chuyển sang HLS dự phòng; thay bằng state machine `stream -> stream_retry -> hls -> failed` có khóa `stageSeq`/`audioAttemptSeqRef` chống sự kiện trễ, ưu tiên Native HLS trên Safari/iOS/CarPlay và `hls.js` tự phục hồi mạng/media trên Chrome/Android/VF5.
     - Bổ sung `onCanPlay`, `onCanPlayThrough`, `onSeeked`, **watchdog chống đơ** (tự nhảy HLS nếu treo mở bài `>9s` hoặc đứng buffer `>9s`/`18s` giữa bài), thêm `<link rel="preconnect" href="https://music.nguyendong.cv" crossorigin />` trong `index.html` và **pre-warm bài kế tiếp** (`/api/resolve/:nextId`) sau 5s đang phát.
  2. **Tầng Worker `music.nguyendong.cv` (`mrnvdong/BMKMusic`, `web/src/{relay_hub,stream,worker}.ts`):**
     - Vá lỗi mất **`Content-Length` trên mọi phản hồi `HTTP 206`** (dùng `FixedLengthStream` + buffer `<=128 KB` và `video/mp2t` HLS segment), giữ `Access-Control-Allow-Origin: *` cả trên mã lỗi `404`/`502`/`503`.
     - Thêm **Cloudflare Edge Cache (`caches.default`)** cho đầu bài 64 KB (phục vụ probe Safari `bytes=0-1` → `0-65535` HIT ngay tại Edge), cửa sổ `1–2 MiB` Range, playlist `/api/hls/:id/index.m3u8` và segment `/api/hls-seg`.
     - Thêm `waitForRelaySocket(3500)` trong `MusicRelayHub` DO để triệt tiêu lỗi `503 -> 502` khi hầm WS Note 8 nối lại.
  3. **Tầng Note 8 HomeServer Relay (`/root/.bmkmusic/relay.mjs`):**
     - Đảo `IOS_PRODUCER` lên đầu (`~100–136ms`, trả đồng thời AAC + HLS trong 1 lần gọi, `gl=VN`), không trả nhầm `audio/webm` cho `?fmt=aac`, cache playlist HLS 3 phút.
     - Vá lỗi `warmDiskCacheAsync` tải lặp 1 MiB vô ích trên các bản mix dài (nâng trần cache lên `120 MB`, nhớ `skipWarmKeys` cho mix `>120 MB`, trễ warm 500ms để nhường băng thông phát trực tiếp).
     - Mở rộng `EDGE_CANDIDATES` ưu tiên cụm `HKG` nhanh (`172.64.150.1`, `104.18.27.120`, `104.17.10.10`), nối lại nhanh `250ms` theo edge gần nhất + gộp chunk nhỏ `4–16 KB` thành khung WS `48–64 KB`.
- **Bóng Đá Trực Tiếp 5 nguồn BLV Tiếng Việt (`functions/api/football.ts`, `src/services/football.ts`, `src/components/FootballView.tsx`):**
  - Tổng hợp trực tiếp 5 nhà đài: **Cola TV** (`api.cltvlv.com`), **Xôi Chè** (`xoiche.live`), **Gà Vàng** (`gavang69.com` + `/v2/match-streams` ưu tiên CDN Tencent qua Proxy `Referer`), **Xôi Lạc** (`xoilacz.ca` + embed iPhone Safari UA `.m3u8` đã ký qua Proxy `Referer`), và **Sút Bóng TV** (`sutbongtv.tv` + `biz.vnres.co/api/live/livingRoom` Direct CORS `pull.niues.live`/`pull.niur.live`).
  - Giao diện chia đôi chuẩn màn VF5 8" (cả Sáng/Tối, 0% blur Turbo, tự cập nhật tỷ số 60s), tự động failover `Direct -> Proxy -> BLV kế tiếp`, nút **Chỉ nghe BLV** (hiển thị bảng tỷ số an toàn khi lái xe), tích hợp **Khóa hình > 15 km/h**, **Giọng nói tiếng Việt** (`"Mở bóng đá"`, `"Xem trận Arsenal"`, `"Mở Gà Vàng"`...) và **QR Co-Pilot** (chọn trận chiếu lên xe từ điện thoại hàng ghế sau).
- **Tổng rà soát & Vá dứt điểm các lỗi logic / nguồn dữ liệu thực tế (v7):**
  1. **Vá lỗi Cloudflare Custom Domain (`car.nguyendong.cv`) nuốt JSON lỗi `HTTP 502`/`504`:** Chuyển toàn bộ mã lỗi catch JSON ở `functions/api/*.ts` từ `502`/`504` sang `500` để Cloudflare không ghi đè nội dung thành chuỗi thô `"error code: 502"`.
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
  7. **Tối ưu CarPlay iOS & Màn VF5 8":** 0% `backdrop-filter` toàn cục khi bật Turbo (`html[data-turbo='1']`), 5 mức tỉ lệ chữ (`92% → 158%`), tách gói `React.lazy`, Auto-Resume Mix `>= 8 phút`, 100% YouTube qua Note 8 HomeServer (`https://music.nguyendong.cv`, 0% SoundCloud, 0% iframe YouTube).

## 2. File chính
- **Backend Functions:** [functions/api/football.ts](functions/api/football.ts), [functions/_lib/movieSources.ts](functions/_lib/movieSources.ts), [functions/api/movie.ts](functions/api/movie.ts), [functions/api/news.ts](functions/api/news.ts), [functions/api/places.ts](functions/api/places.ts), [functions/api/tv.ts](functions/api/tv.ts), [functions/api/health.ts](functions/api/health.ts), [functions/api/remote.ts](functions/api/remote.ts), [functions/api/sync.ts](functions/api/sync.ts).
- **Frontend & Voice/UX:** [src/components/FootballView.tsx](src/components/FootballView.tsx), [src/services/football.ts](src/services/football.ts), [src/services/voiceCommands.ts](src/services/voiceCommands.ts), [src/App.tsx](src/App.tsx), [src/components/VideoPlayer.tsx](src/components/VideoPlayer.tsx), [src/components/MoviesView.tsx](src/components/MoviesView.tsx), [src/components/MoviePlayerStage.tsx](src/components/MoviePlayerStage.tsx), [src/hooks/useNewsAudio.ts](src/hooks/useNewsAudio.ts), [src/components/CoPilotRemoteView.tsx](src/components/CoPilotRemoteView.tsx), [src/index.css](src/index.css).

## 3. Quyết định đã chốt & Không làm ngược lại
- **Không trả `status: 502` / `504` cho JSON lỗi từ Cloudflare Pages Functions** (tránh bị Custom Domain `car.nguyendong.cv` ghi đè thành `"error code: 502"`).
- **100% YouTube qua Note 8 HomeServer (`https://music.nguyendong.cv`), 0% SoundCloud, 0% `backdrop-blur` khi chạy Turbo CarPlay.**
- **Không gọi `audio.removeAttribute('src') + audio.load()` gây sự kiện `error` giả**; luôn bọc `sandbox` chống popup cho `<iframe>` phim bên thứ ba.

## 4. Lệnh build, kiểm thử & deploy nhanh
```bash
node --test tests/sourceScanner.test.ts
cd edge-domain && npx wrangler deploy && cd ..
npm run build && npx wrangler pages deploy dist --project-name carhub-vf5 --branch main
curl -fsS https://car.nguyendong.cv/api/sources | head -c 400 && curl -fsS https://car.nguyendong.cv/api/health
```
