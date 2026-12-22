# HANDOFF — CarHub VF5 (`car.nguyendong.cv` / `carhub-vf5.pages.dev`)

## 1. Trạng thái hiện tại
- **Cập nhật:** 2026-12-22 (**v10.3.1 — Cắt giảm `>90%` lượt ghi `CARHUB_KV` (`657 → ~50` lượt ghi/ngày, `<7%` trần Free): gộp 4 khoá Telemetry vào 1 khoá `streaming_telemetry_bundle:v1` + Khử ghi trùng theo chữ ký cấu trúc/heartbeat 30 phút + Chặn `KV.put` rỗng trên `/api/watch-sync`**) · **Trạng thái:** Đã triển khai live trên `https://car.nguyendong.cv` (`carhub-edge-domain` + `carhub-vf5` Pages), kiểm thử **`24/24` Unit Tests PASS**.

## 2. Đã hoàn thành
- **Tối ưu >90% Hạn mức `CARHUB_KV` Write/Read (`v10.3.1` — `functions/_lib/sourceScanner.ts`, `functions/_lib/watchSync.ts`, `edge-domain/worker.js`, `tests/streamingUpgrades.test.ts`, `tests/watchSync.test.ts`):**
  - **Gộp 4 khoá telemetry rời (`movie`, `sport`, `tv`, `music`) thành 1 bundle nguyên tử `streaming_telemetry_bundle:v1`:** Giảm ngay **4 lần** cả lượt ghi `KV.put` lẫn lượt đọc `KV.get` trên isolate lạnh; có negative-cache 60s, tự động seed từ 4 khoá legacy khi payload từng phần và hết hạn độc lập 4h cho từng mảng để dữ liệu cũ không bao giờ kẹt vô hạn.
  - **Khử ghi trùng thông minh trên Edge (`buildTelemetryStructuralSignature` + `TELEMETRY_HEARTBEAT_KV_WRITE_MS = 30m`):** Chỉ gọi `KV.put` ngay lập tức khi thứ hạng top-3, trạng thái sống/chết (`ok`/`tier`), `resolvedVmttvUrl`, `musicSpeed.bestClient` đổi hoặc điểm trôi `>= 12` so với bản đã lưu KV (ngược lại chỉ ghi heartbeat mỗi 30 phút); nâng Edge Cache `/api/sources` lên `180s` (chỉ xóa cache khi `kvWritten || domainHeal`) và pre-check `applyResidentialDomainDiscoveries` trên memory cache trước khi đọc tươi KV.
  - **Chặn ghi KV thừa trên `POST /api/watch-sync`:** Bỏ qua `KV.put` (`kvWritten: false`) khi lịch sử xem + danh sách yêu thích sau hợp nhất không thay đổi và không còn `remoteCmd` chờ xóa.
- **Đồng bộ Đám mây Gia đình Đa Thiết Bị 6 Chữ Số (`v10.3.0` — `functions/_lib/watchSync.ts`, `functions/api/watch-sync.ts`, `edge-domain/worker.js`):** Hợp nhất `movieHistory` (`K20 ↔ nguonc`, `ms ↔ giây`), `movieFavorites`, `tvFavorites` chung khoá `sync:${code}` giữa `BMK TV Home ↔ BMKF TV ↔ CarHub VF5` mà giữ nguyên 100% dữ liệu Cockpit VF5.
- **Bộ lọc 18+ Đa Tầng ~1.000 slug (`v10.2.2`), AI Dịch Phụ đề `gemma-sea-lion-v4-27b-it` (`v10.2.0`), Máy chủ OTA `/api/bmkf-update` (`v10.1.2`), Khôi phục Kênh Quốc Tế `vmttv` (`v10.1.1`), Đồng bộ Tốc độ CDN 4 mảng & Tự chữa lành Tên miền Note 8 (`v10.1.0`), Live TV 8 nguồn ~735+ kênh tương thích CarPlay (`v10.0.0`), Rạp Phim 5 nguồn 4K + 28 kênh Thể thao FAST 24/7 (`v9.8.0–v9.9.0`).**

## 3. Quyết định đã chốt & Không làm ngược lại
- **Tiết kiệm hạn mức `CARHUB_KV` Free (`1.000` `KV.put`/ngày):** Mọi chỉ số đo tốc độ từ Note 8 luôn gộp chung vào 1 khoá `streaming_telemetry_bundle:v1` (không tách lại thành nhiều khoá rời) và luôn kiểm tra thay đổi thực trước khi `KV.put`.
- **Không trả `status: 502` / `504` cho JSON lỗi từ Cloudflare Pages Functions** (tránh bị Custom Domain `car.nguyendong.cv` ghi đè thành `"error code: 502"`).
- **100% YouTube qua Note 8 HomeServer (`https://music.nguyendong.cv`), 0% SoundCloud, 0% `backdrop-blur` khi chạy Turbo CarPlay.**
- **Luôn đo tốc độ bằng phân đoạn video giữa phim từ Note 8 Homeserver**; luôn đặt iframe embed bên thứ ba sau tất cả các server Direct HLS.
- **Build nặng (`tsc && vite build`) luôn offload lên Google Colab Pro** (`colab-remote-build`) và tắt sạch session ngay sau khi kéo `dist/` về Mac.

## 4. Lệnh build, kiểm thử & deploy nhanh
```bash
node --experimental-strip-types --test tests/sourceScanner.test.ts tests/streamingUpgrades.test.ts tests/bmkfOta.test.ts tests/aiSub.test.ts tests/watchSync.test.ts
cd edge-domain && npx wrangler deploy && cd ..
npx wrangler pages deploy dist --project-name carhub-vf5 --branch main
curl -fsS https://car.nguyendong.cv/api/sources | head -c 500
```
