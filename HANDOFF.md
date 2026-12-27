# HANDOFF — CarHub VF5 (`car.nguyendong.cv` / `carhub-vf5.pages.dev`)

## 1. Trạng thái hiện tại
- **Cập nhật:** 2026-12-27 (**v10.4.0 — ĐÃ DEPLOY LIVE TRÊN `https://car.nguyendong.cv` (`11/11` nguồn khỏe) — Tích hợp nguồn thể thao `SportXZ HD` (`https://sportxz.fun/`, mirror `https://sportxz.bond`) + Hỗ trợ phát trực tiếp MPEG-DASH `.mpd` ClearKey DRM qua Shaka Player & HLS `.m3u8` + 15 cụm kênh Thể Thao Quốc Tế 24/7**) · **Kiểm thử:** **`27/27` Unit Tests PASS** + `tsc && vite build` sạch (`5.47s`).
- **Trạng thái Production (`https://car.nguyendong.cv`):**
  - `carhub-edge-domain` Worker: Version `defffe15-9956-400a-82f3-3cf35f144ee8` (`/api/sources` trả **`11/11` nguồn khỏe**, `sportxz: https://sportxz.fun`).
  - `carhub-vf5` Pages: `https://7eefd8d6.carhub-vf5.pages.dev` (`/api/football?action=matches&source=sportxz` trả `200 OK` trực tiếp trận đấu & 15 cụm kênh 24/7).
  - Deploy Cloudflare Edge thực hiện tự động qua phiên Wrangler hợp lệ trong chroot Note 8 (`/root/workspace/carhub-vf5`).

## 2. Đã hoàn thành (`v10.4.0` & `v10.3.2`)
- **Tích hợp nguồn thể thao `SportXZ HD` (`https://sportxz.fun/`) toàn diện:**
  - **Domain Registry & Auto-Scanner (`functions/_lib/sourceScanner.ts`, `functions/api/health.ts`):** Bổ sung `'sportxz'` vào `ManagedSourceId` (`11/11` nguồn: 5 Phim + 6 Bóng đá), `BENCHMARK_SPORT_SOURCE_IDS` (giữ nguyên 1 khóa gộp `streaming_telemetry_bundle:v1`, 0 phát sinh thêm `KV.put`), probe `/api/events` kèm failover sang `https://sportxz.bond` và health check `/api/health` (`v8`).
  - **Football API (`functions/api/football.ts`):** Bổ sung `fetchSportXzMatches` & `resolveSportXzStreams` kết hợp đồng thời `/api/events` (fallback GitHub raw `events.json`), `/api/sky-sports` (cập nhật tỷ số live & proxy huy hiệu `e0.365dm.com` qua `/api/badge`) và `/api/channels` (15 cụm / 43 kênh Quốc tế 24/7: `TNT Sports`, `BEIN SPORTS`, `La Liga TV`, `Premier Sports`, `FOX SPORTS`, `SETANTA`, `TSN`, `ESPN`, `NBC`, `CBS`...). Tự tách header `link|Referer=...&User-Agent=...` và khóa `api` ClearKey (`kid:key`).
  - **Trình phát Shaka ClearKey DASH + Tự chuyển HLS trên iOS/CarPlay (`src/components/FootballView.tsx`, `src/services/football.ts`, `src/services/voiceCommands.ts`, `src/types/index.ts`):** Lazy-load `shaka-player` cho luồng `.mpd` ClearKey trên Chrome/Edge/Android VF5 (hỗ trợ cả Direct CloudFront `aiv-cdn.net` lẫn Proxy `/api/tv?action=proxy`), tự động ưu tiên luồng `.m3u8` HLS trên iOS Safari/CarPlay và bổ sung nhận diện giọng nói `"mở bóng đá SportXZ"`.
  - **Unit Test mới (`tests/sourceScanner.test.ts`):** Kiểm thử xác thực schema `events` lồng nhau và failover `sportxz.fun -> sportxz.bond` (`27/27 PASS`).
- **Kế thừa từ `v10.3.1–v10.3.2`:** Vá `resolve-vsmov` đọc lát đầu `<= 2 KB`, gửi `Referer/Origin` cho `xoiche` & `nguonc`, Residential WAF Grace chống flip-flop `khophim.top`, gộp telemetry 1 khoá `streaming_telemetry_bundle:v1`, đồng bộ gia đình `/api/watch-sync`, AI dịch phụ đề `gemma-sea-lion-v4-27b-it`, OTA `/api/bmkf-update`.

## 3. Quyết định đã chốt & Không làm ngược lại
- **Tiết kiệm hạn mức `CARHUB_KV` Free (`1.000` `KV.put`/ngày):** Mọi chỉ số đo tốc độ từ Note 8 luôn gộp chung vào 1 khoá `streaming_telemetry_bundle:v1` và luôn kiểm tra thay đổi thực trước khi `KV.put`.
- **Không dùng `readTextLimited(res, 4096)` để kiểm tra đầu file playlist HLS có thể dài >4 KB:** Luôn đọc stream lát đầu `<= 2 KB` rồi `reader.cancel()` trong `finally`.
- **Không trả `status: 502` / `504` cho JSON lỗi từ Cloudflare Pages Functions**; **100% YouTube qua Note 8 HomeServer (`https://music.nguyendong.cv`)**; bọc lệnh build qua `~/.local/bin/colab-build-guard`.

## 4. Lệnh build, kiểm thử & deploy nhanh
```bash
git pull --ff-only
node --experimental-strip-types --test tests/sourceScanner.test.ts tests/streamingUpgrades.test.ts tests/bmkfOta.test.ts tests/aiSub.test.ts tests/watchSync.test.ts
npx wrangler login   # chạy 1 lần nếu token OAuth Wrangler hết hạn
cd edge-domain && npx wrangler deploy && cd ..
npx wrangler pages deploy dist --project-name carhub-vf5 --branch main
curl -fsS https://car.nguyendong.cv/api/sources | head -c 500
```
