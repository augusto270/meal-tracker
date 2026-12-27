// Service worker: makes the app installable and usable offline.
// Strategy: try the network first (so updates show up right away), fall back to the cache when offline.
const CACHE = 'mealtracker-v2'; // caches app files only; your data is in localStorage and is never touched here
const ASSETS = [
  './',
  'index.html',
  'css/styles.css?v=2',
  'js/app.js?v=2',
  'js/foods.js?v=2',
  'data/foods.json?v=1',
  'vendor/chart.umd.js',
  'vendor/chartjs-adapter-date-fns.bundle.min.js',
  'manifest.webmanifest',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // the food list is large and versioned by its URL: serve it straight from the cache
    if (req.url.includes('/data/')) {
      const hit = await cache.match(req);
      if (hit) return hit;
    }
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 3500);
      const res = await fetch(req, { signal: ctrl.signal });
      clearTimeout(timer);
      if (res.ok) cache.put(req, res.clone());
      return res;
    } catch (err) {
      const hit = (await cache.match(req, { ignoreSearch: true })) || (req.mode === 'navigate' && (await cache.match('index.html')));
      if (hit) return hit;
      throw err;
    }
  })());
});
