// 三年之约 PWA 离线缓存服务（0ms 秒开 + 后台无感静默更新）
const CACHE_NAME = 'sannian-zhiyue-v37';
const CORE_ASSETS = [
  '/',
  '/index.html',
  '/styles.css?v=rise37',
  '/cloud_sync.js?v=rise37',
  '/feedback.js?v=rise37',
  '/growth.js?v=rise37',
  '/retest.js?v=37', '/retest.css?v=37',
  '/app.js?v=rise37',
  '/studyos.webmanifest?v=hand2',
  '/manifest.json?v=hand2',
  '/icon-xiaoyan-180.png?v=hand2',
  '/icon-xiaoyan-192.png?v=hand2',
  '/icon-xiaoyan-512.png?v=hand2',
  '/splash-xiaoyan.png?v=hand2',
  '/data/study_data.json',
  '/models/model_vocab_chem_quiz.html?v=rise33',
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

  // 首页和单词页联网优先，断网时回退到相同页面。
  const page = event.request.mode === 'navigate';
  const home = url.pathname === '/' || url.pathname === '/index.html';
  const cachedResponse = caches.open(CACHE_NAME).then(async cache => {
    const hit = await cache.match(event.request);
    if (hit) return hit;
    if (home) return cache.match('/index.html');
    if (page) return cache.match(event.request, {ignoreSearch:true});
  });
  const network = fetch(event.request, {cache:'no-cache'}).then(async response => {
    if (response.ok) {
      try {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(home ? '/index.html' : event.request, response.clone());
        if (home) await cache.put('/', response.clone());
      } catch (_) {}
    }
    return response;
  }).catch(()=>null);
  event.waitUntil(network.then(()=>{}));
  event.respondWith((async () => {
    if (page || home) {
      const fresh = await network;
      if (fresh?.ok) return fresh;
      return await cachedResponse || fresh || Response.error();
    }
    return await cachedResponse || await network || Response.error();
  })());
});
