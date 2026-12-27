# HANDOFF — CarHub VF5 (`car.nguyendong.cv` / `carhub-vf5.pages.dev`)

## 1. Trạng thái hiện tại
- **Cập nhật:** 2026-12-27 (**v10.3.2 — Khôi phục `10/10` nguồn phim/bóng đá + Vá triệt để lỗi `resolve-vsmov` HTTP 500 trên mọi phim VSMov + Chặn flip-flop `khophim.top ↔ khophim.pro` & lỗi giả WAF `403/503` từ Edge POP**) · **Kiểm thử:** **`26/26` Unit Tests PASS** (`esbuild` + `node --test`) + 4 Edge bundles biên dịch sạch.
- **Live trên Note 8 & `https://car.nguyendong.cv/api/sources`:** Đã cập nhật trực tiếp `/root/.bmkbox/bmkbox_guardian.py` (gửi `Referer` + `Origin` + bổ sung đầy đủ mirror `xoiche3.live`..`xoiche.us`, chuẩn hóa `api_suffix`), khởi động lại Guardian 24/7 và đẩy phục hồi live **`10/10` nguồn khỏe** ngay lập tức (`nguonc: 200`, `xoiche: 200`, `khophim.top` ổn định).
- **Chờ deploy Cloudflare Edge (`carhub-edge-domain` + `carhub-vf5` Pages):** Code `v10.3.2` đã push lên `origin/main` (`mrnvdong/carhub-vf5`), chờ chạy 2 lệnh `wrangler deploy` từ máy có phiên Cloudflare login (do token OAuth Wrangler trên Note 8 đã hết hạn `400 Bad Request`) để kích hoạt live bản vá `resolve-vsmov`, `/api/health` (`11/11`) và Residential WAF Grace trên Cron 30 phút.

## 2. Đã hoàn thành (`v10.3.2`)
- **Sửa lỗi `403 Forbidden` trên `xoiche` & `nguonc` (`functions/_lib/sourceScanner.ts`, `functions/api/health.ts`, `/root/.bmkbox/bmkbox_guardian.py`):**
  - Bổ sung `Referer: <origin>/`, `Origin: <origin>` và `Accept-Language: vi-VN...` cho `probeSourceCandidateOnce()`, `pingUpstream('xoiche'/'nguonc')` và `_verify_residential_candidate()` (nginx trên `xoiche.live` / `xoiche3.live` bắt buộc `Referer` cùng tên miền mới trả `200 OK`).
  - Cập nhật danh sách mirror chính thức của Xôi Chè (`xoiche.live`, `xoiche3.live`, `xoiche1.live`, `xoiche2.live`, `xoiche.tv`, `xoiche.xyz`, `xoiche.fit`, `xoiche.ink`, `xoiche.online`, `xoiche.us`) và `Accept: application/json, text/html, */*` cho `nguonc`.
- **Chặn flip-flop `khophim.top ↔ khophim.pro` & lỗi giả Cloudflare Edge WAF (`functions/_lib/sourceScanner.ts`):**
  - Đẩy `khophim.pro` (đang `502` từ VN) xuống cuối danh sách ưu tiên, giữ `khophim.top` đầu bảng.
  - Thêm `lastVerifiedBy: 'edge' | 'residential'` + kiểm tra `loadUnifiedTelemetryBundle(env, false)` trong Cron `runDomainScan()` (chỉ áp dụng khi `!options.forceWrite` để không cản `withSourceSelfHeal` runtime): giữ trạng thái khỏe khi Edge POP gặp WAF `403/503/520–530` trên nguồn vừa được Note 8 VN Fiber xác nhận `ok: true` trong 60 phút gần nhất; `applyResidentialDomainDiscoveries()` đồng thời xóa sạch strike-1 / `status: 503` tồn đọng.
- **Vá triệt để lỗi `resolve-vsmov` HTTP 500 trên toàn bộ kho phim VSMov (`functions/api/movie.ts`):**
  - CDN `v3.streamvsmov.com/stream/{hash}/master.m3u8` bỏ qua `Range: bytes=0-255` và trả thẳng playlist `132 KB` (`HTTP 200`), khiến `readTextLimited(checkM3u8, 4096)` cũ luôn trả lỗi `413` → `HTTP 500` (`vsmov=0pts` suốt các lượt đo). Đã chuyển sang đọc lát đầu `<= 2048 byte` bằng `body.getReader()` rồi `reader.cancel()` ngay lập tức.
- **Unit Tests mới (`tests/sourceScanner.test.ts`):** Bổ sung 2 bài kiểm thử hồi quy cho `Referer/Origin` Xôi Chè và Residential WAF Grace chống flip-flop (`26/26 PASS`).
- **Tối ưu trước đó (`v10.3.1`):** Gộp 4 khoá telemetry thành `streaming_telemetry_bundle:v1` + khử ghi trùng (`>90%` giảm `KV.put`), đồng bộ đám mây gia đình 6 chữ số `/api/watch-sync`, bộ lọc 18+ ~1.000 slug, AI dịch phụ đề `gemma-sea-lion-v4-27b-it`, OTA `/api/bmkf-update`.

## 3. Quyết định đã chốt & Không làm ngược lại
- **Tiết kiệm hạn mức `CARHUB_KV` Free (`1.000` `KV.put`/ngày):** Mọi chỉ số đo tốc độ từ Note 8 luôn gộp chung vào 1 khoá `streaming_telemetry_bundle:v1` và luôn kiểm tra thay đổi thực trước khi `KV.put`.
- **Không dùng `readTextLimited(res, 4096)` để kiểm tra đầu file playlist HLS có thể dài >4 KB:** Luôn đọc stream lát đầu `<= 2 KB` rồi `reader.cancel()` trong `finally`.
- **Không trả `status: 502` / `504` cho JSON lỗi từ Cloudflare Pages Functions**; **100% YouTube qua Note 8 HomeServer (`https://music.nguyendong.cv`)**; build nặng (`tsc && vite build`) luôn offload lên Google Colab Pro (`colab-remote-build`).

## 4. Lệnh build, kiểm thử & deploy nhanh
```bash
git pull --ff-only
node --experimental-strip-types --test tests/sourceScanner.test.ts tests/streamingUpgrades.test.ts tests/bmkfOta.test.ts tests/aiSub.test.ts tests/watchSync.test.ts
cd edge-domain && npx wrangler deploy && cd ..
npx wrangler pages deploy dist --project-name carhub-vf5 --branch main
curl -fsS https://car.nguyendong.cv/api/sources | head -c 500
```
