// 三年之约 PWA 离线缓存服务（HTTPS 环境下自动开启，断网/电脑关机照常秒开）
const CACHE_NAME = 'sannian-zhiyue-v9';
const CORE_ASSETS = [
  '/',
  '/index.html',
  '/styles.css?v=ios3',
  '/cloud_sync.js?v=fast1',
  '/app.js?v=fast1',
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

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  event.respondWith(
    fetch(event.request)
      .then((resp) => {
        if (resp && resp.status === 200) {
          const clone = resp.clone();
          caches.open(CACHE_NAME).then((c) => c.put(event.request, clone));
        }
        return resp;
      })
      .catch(() => caches.match(event.request).then((m) => m || caches.match('/index.html')))
  );
});
