// Funziona offline. Con la rete prende sempre la versione più recente dei file (così gli aggiornamenti
// arrivano subito); senza rete usa la copia salvata.
const CACHE = 'libri-v10';
const FILES = ['./', 'index.html', 'manifest.webmanifest',
  'backend/storage.js', 'backend/isbn.js', 'backend/library.js',
  'frontend/app.js', 'frontend/scanner.js', 'frontend/styles.css', 'frontend/vendor/zxing.min.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async cache => {
    try {
      const res = await fetch(e.request, { cache: 'no-cache' });
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    } catch (err) {
      const cached = await cache.match(e.request, { ignoreSearch: true });
      if (cached) return cached;
      throw err;
    }
  }));
});
