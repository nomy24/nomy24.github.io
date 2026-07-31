// オフラインでも画面が開くようにアプリ本体をキャッシュする。
// 地図タイル・ストリートビュー・動画は通信が必要です。
const CACHE = 'shuttle-route-v1';

const SHELL = [
  './',
  './index.html',
  './manifest.json',
  './icon.svg',
  './css/style.css',
  './js/app.js',
  './js/views.js',
  './js/ui.js',
  './js/store.js',
  './js/media.js',
  './js/db.js',
  './vendor/leaflet/leaflet.js',
  './vendor/leaflet/leaflet.css',
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  const sameOrigin = url.origin === self.location.origin;

  // 画面の HTML は最新を優先し、取れなければキャッシュを使う。
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(res => {
          const copy = res.clone();
          caches.open(CACHE).then(cache => cache.put('./index.html', copy));
          return res;
        })
        .catch(() => caches.match('./index.html').then(res => res || fetch(request)))
    );
    return;
  }

  // アプリ本体はキャッシュ優先。地図タイルなど外部リソースは素通し。
  if (!sameOrigin) return;

  event.respondWith(
    caches.match(request).then(cached => {
      const network = fetch(request)
        .then(res => {
          if (res && res.ok && (res.type === 'basic' || res.type === 'cors')) {
            const copy = res.clone();
            caches.open(CACHE).then(cache => cache.put(request, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
