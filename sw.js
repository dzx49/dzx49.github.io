// 三年之约 PWA 离线缓存服务（核心代码网络优先防卡旧版，断网秒回退缓存）
const CACHE_NAME = 'sannian-zhiyue-v15';
const CORE_ASSETS = [
  '/',
  '/index.html',
  '/styles.css?v=ios4',
  '/cloud_sync.js?v=fast2',
  '/app.js?v=fast2',
  '/studyos.webmanifest?v=hand2',
  '/manifest.json?v=hand2',
  '/icon-xiaoyan-180.png?v=hand2',
  '/icon-xiaoyan-192.png?v=hand2',
  '/icon-xiaoyan-512.png?v=hand2',
  '/splash-xiaoyan.png?v=hand2',
  '/data/study_data.json',
  '/models/model_conical_pendulum.html',
  '/models/model_conveyor_spring.html',
  '/models/model_dihedral_q10.html',
  '/models/model_double_slot.html',
  '/models/model_dual_board.html',
  '/models/model_ellipse_q18.html',
  '/models/model_histogram.html',
  '/models/model_polar_coord.html',
  '/models/model_tetrahedron_q16.html',
  '/models/model_triangle_q16.html',
  '/models/model_trig_climb.html',
  '/models/model_trig_q13.html',
  '/models/model_two_circles_q9.html',
  '/models/model_vocab_chem_quiz.html',
  '/models/vocab300_data.js?v=rich1'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(CORE_ASSETS.map((url) => cache.add(url)))
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  const isDocOrCode =
    event.request.mode === 'navigate' ||
    url.pathname === '/' ||
    url.pathname.endsWith('.html') ||
    url.pathname.endsWith('.js') ||
    url.pathname.endsWith('.css') ||
    url.pathname.endsWith('.json');

  if (isDocOrCode) {
    // 核心页面/脚本/样式/数据：网络优先（带 3.5 秒超时），保证主屏幕图标随时自动拿到最新版，断网秒回退缓存
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) => {
        const netPromise = fetch(event.request, { cache: 'no-cache' })
          .then((resp) => {
            if (resp && resp.status === 200) {
              cache.put(event.request, resp.clone());
            }
            return resp;
          });
        const timeoutPromise = new Promise((_, reject) =>
          setTimeout(() => reject(new Error('sw-timeout')), 3500)
        );
        return Promise.race([netPromise, timeoutPromise]).catch(() =>
          cache.match(event.request).then((cached) => cached || caches.match('/index.html'))
        );
      })
    );
    return;
  }

  // 图片/图标等静态资源：缓存优先 + 后台更新，保证 0ms 秒开
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(event.request).then((cached) => {
        const netFetch = fetch(event.request)
          .then((resp) => {
            if (resp && resp.status === 200) {
              cache.put(event.request, resp.clone());
            }
            return resp;
          })
          .catch(() => cached);
        return cached || netFetch;
      })
    )
  );
});
