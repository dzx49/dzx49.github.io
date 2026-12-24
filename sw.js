// 三年之约 PWA 离线缓存服务（0ms 秒开 + 后台无感静默更新）
const CACHE_NAME = 'sannian-zhiyue-v21';
const CORE_ASSETS = [
  '/',
  '/index.html',
  '/styles.css?v=ios4',
  '/cloud_sync.js?v=fast3',
  '/app.js?v=fast4',
  '/studyos.webmanifest?v=hand2',
  '/manifest.json?v=hand2',
  '/icon-xiaoyan-180.png?v=hand2',
  '/icon-xiaoyan-192.png?v=hand2',
  '/icon-xiaoyan-512.png?v=hand2',
  '/splash-xiaoyan.png?v=hand2',
  '/data/study_data.json',
  '/models/model_vocab_chem_quiz.html?v=grammar4',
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

  // 统一采用 0ms 缓存秒开 + 后台静默更新（Stale-While-Revalidate），绝不白屏卡加载
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(event.request).then((cached) => {
        const netFetch = fetch(event.request, { cache: 'no-cache' })
          .then((resp) => {
            if (resp && resp.status === 200) {
              cache.put(event.request, resp.clone());
            }
            return resp;
          })
          .catch(() => cached || caches.match('/index.html'));
        return cached || netFetch;
      })
    )
  );
});
