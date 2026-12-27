// 三年之约 PWA 离线缓存服务（0ms 秒开 + 后台无感静默更新）
const CACHE_NAME = 'sannian-zhiyue-v43';
const CORE_ASSETS = [
  '/',
  '/index.html',
  '/styles.css?v=rise43',
  '/cloud_sync.js?v=rise43',
  '/feedback.js?v=rise43',
  '/growth.js?v=rise43',
  '/retest.js?v=43', '/retest.css?v=43',
  '/app.js?v=rise43',
  '/studyos.webmanifest?v=hand2',
  '/manifest.json?v=hand2',
  '/icon-xiaoyan-180.png?v=hand2',
  '/icon-xiaoyan-192.png?v=hand2',
  '/icon-xiaoyan-512.png?v=hand2',
  '/splash-xiaoyan.png?v=hand2',
  '/data/study_data.json',
  '/models/model_vocab_chem_quiz.html?v=rise43',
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
      Promise.all(keys.filter((k) => k.startsWith("sannian-zhiyue-") && k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/version.json') return;

  const page = event.request.mode === 'navigate';
  const home = url.pathname === '/' || url.pathname === '/index.html';
  const cachedResponse = caches.open(CACHE_NAME).then(async cache => {
    const hit = await cache.match(event.request);
    if (hit) return hit;
    if (home) return cache.match('/index.html');
    if (page) return cache.match(event.request, { ignoreSearch: true });
  });
  const network = fetch(event.request, { cache: 'no-cache' }).then(async response => {
    if (response.ok) {
      try {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(home ? '/index.html' : event.request, response.clone());
        if (home) await cache.put('/', response.clone());
      } catch (_) {}
    }
    return response;
  }).catch(() => null);

  event.waitUntil(network.then(() => {}));
  event.respondWith((async () => {
    // 首页：优先联网更新，但最多等 800ms，超时立即用本地缓存防止空白卡顿
    if (home) {
      const cached = await cachedResponse;
      if (!cached) {
        const fresh = await network;
        return fresh || Response.error();
      }
      const fastNet = Promise.race([
        network,
        new Promise((resolve) => setTimeout(() => resolve(null), 800))
      ]);
      const fresh = await fastNet;
      if (fresh?.ok) return fresh;
      return cached;
    }
    // 背诵页 iframe 及带版本静态资源：缓存优先秒开 + 后台静默刷新
    return (await cachedResponse) || (await network) || Response.error();
  })());
});
