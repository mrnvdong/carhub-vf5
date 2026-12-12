// CarHub VF5 Lightweight Offline App-Shell Service Worker (v3)
// - Cache-first cho /assets/* CHỈ khi đúng Content-Type JS/CSS/font/image (chặn cache nhầm SPA fallback text/html!)
// - Điều hướng (/) dùng FAST RACE: mạng thắng trong 900ms -> HTML mới; chậm/mất sóng -> App Shell cache ngay,
//   đồng thời vẫn làm mới cache ngầm (event.waitUntil). Cài mới chưa có cache -> chờ mạng tối đa 8s.
// - TUYỆT ĐỐI không can thiệp /api/* hay luồng media (HLS / MP4 / Range 206 / YouTube)

const CACHE_NAME = 'carhub-vf5-shell-v16';
const NAV_RACE_MS = 900;
const NAV_COLD_TIMEOUT_MS = 8000;
const CORE_URLS = ['/', '/index.html', '/manifest.json', '/car-icon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(CORE_URLS))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

function isCacheableAssetResponse(res) {
  if (!res || !res.ok) return false;
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  // TUYỆT ĐỐI không cache HTML SPA fallback làm file JS/CSS trong /assets/
  if (ct.includes('text/html')) return false;
  return (
    ct.includes('javascript') ||
    ct.includes('text/css') ||
    ct.includes('font/') ||
    ct.includes('image/') ||
    ct.includes('application/wasm')
  );
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Chỉ xử lý cùng domain và bỏ qua hoàn toàn /api/*
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  if (url.pathname === '/sw.js') return;

  // 1) Vite immutable hashed assets -> Cache-first (chống cache poisoning HTML)
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached && isCacheableAssetResponse(cached)) return cached;
        return fetch(req).then((res) => {
          if (isCacheableAssetResponse(res)) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, clone)).catch(() => {});
          }
          return res;
        });
      })
    );
    return;
  }

  // 2) Điều hướng trang SPA -> FAST RACE (900ms) với App Shell đã cache
  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const offlineResponse = () =>
          new Response('CarHub VF5 đang ngoại tuyến. Vui lòng thử lại khi có mạng.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          });

        let cachedRoot = null;
        try {
          cachedRoot = (await caches.match('/')) || (await caches.match('/index.html')) || null;
        } catch {
          cachedRoot = null;
        }

        const isShellPath = url.pathname === '/' || url.pathname === '/index.html';
        const controller = cachedRoot ? null : new AbortController();
        const coldTimer = controller ? setTimeout(() => controller.abort(), NAV_COLD_TIMEOUT_MS) : null;

        const networkFetch = fetch(req, controller ? { signal: controller.signal } : undefined)
          .then(async (res) => {
            if (coldTimer) clearTimeout(coldTimer);
            const ct = (res.headers.get('content-type') || '').toLowerCase();
            if (!res.ok || !ct.includes('text/html')) {
              // Không trả trang lỗi/không phải HTML khi đã có App Shell dự phòng
              if (cachedRoot) throw new Error('invalid-nav-response');
              return res;
            }
            if (isShellPath) {
              const forRoot = res.clone();
              const forIndex = res.clone();
              const putPromise = caches
                .open(CACHE_NAME)
                .then((cache) => Promise.all([cache.put('/', forRoot), cache.put('/index.html', forIndex)]))
                .catch(() => {});
              try {
                event.waitUntil(putPromise);
              } catch {}
            }
            return res;
          })
          .catch((err) => {
            if (coldTimer) clearTimeout(coldTimer);
            throw err;
          });

        if (cachedRoot) {
          let raceTimer = null;
          const timeout = new Promise((resolve) => {
            raceTimer = setTimeout(() => resolve(null), NAV_RACE_MS);
          });
          const winner = await Promise.race([networkFetch.catch(() => null), timeout]);
          if (raceTimer) clearTimeout(raceTimer);
          if (winner) return winner;
          // Mạng chậm/lỗi -> trả App Shell ngay, vẫn làm mới cache ngầm
          event.waitUntil(networkFetch.catch(() => {}));
          return cachedRoot;
        }

        try {
          return await networkFetch;
        } catch {
          return offlineResponse();
        }
      })()
    );
  }
});
