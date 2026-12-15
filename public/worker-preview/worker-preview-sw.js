/* This scope only serves the opt-in worker preview's live app shell. */
const cacheName = 'koretail-worker-live-shell-v7';
const assets = ['live.html', 'live.css', 'visual.css', 'sheets.js', 'live.js', 'worker-data.js', 'resources.js', 'operating-content.js', 'fonts/PretendardVariable.woff2', '../fonts/koretail-sans-variable.woff2?v=8a8517c9e1a9'];
for (const zone of ['T1','T2','CONCOURSE','OVERVIEW_LANDSCAPE']) {
  assets.push('../airport-models/v14/' + zone + '_day-390.webp');
}
const cacheable = new Set(assets.map(path => new URL(path, self.registration.scope).href));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll([...cacheable])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith('koretail-worker-live-shell-') && key !== cacheName)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || !cacheable.has(event.request.url)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    try {
      const response = await fetch(event.request);
      if (response.ok) {
        try { await cache.put(event.request, response.clone()); } catch { /* Keep the network response if storage is full. */ }
        return response;
      }
      return await cache.match(event.request) || response;
    } catch (error) {
      const copy = await cache.match(event.request);
      if (copy) return copy;
      throw error;
    }
  })());
});
