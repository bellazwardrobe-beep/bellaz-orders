// Bellaz Orders PWA — Service Worker (Production Hardened)
// Bump CACHE on every HTML/JS/CSS update pushed to GitHub.
const CACHE = 'bellaz-orders-v11';
const CORE_FILES = [
  './',
  './index.html',
  './manifest.json',
  './config.js'
];
const OPTIONAL_ASSETS = [
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // Core shell must succeed; no-store prevents stale HTTP cache from freezing old files
    await Promise.all(CORE_FILES.map(async (url) => {
      const req = new Request(url, { cache: 'no-store' });
      const res = await fetch(req);
      if (!res || !res.ok) throw new Error('Precache failed for ' + url + ' (' + (res ? res.status : 'net') + ')');
      await cache.put(url, res);
    }));
    // Optional icons: cache if present; missing icon will never break offline SW install
    await Promise.allSettled(OPTIONAL_ASSETS.map(async (url) => {
      const res = await fetch(new Request(url, { cache: 'no-cache' }));
      if (res && res.ok && res.type === 'basic') await cache.put(url, res);
    }));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

// Controlled update: wait until staff clicks "Update Now" so active order forms aren't wiped
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  // Never intercept POST (Apps Script API) or cross-origin requests
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const isNav = req.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('/index.html');
  const isConfig = url.pathname.endsWith('/config.js');

  // Network-first for HTML shell & config.js (prevents stale /exec URL or stuck versions)
  if (isNav || isConfig) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const netRes = await fetch(new Request(req, { cache: isConfig ? 'no-store' : 'no-cache' }));
        if (netRes && netRes.ok && netRes.type === 'basic') {
          const cacheKey = isNav ? './index.html' : './config.js';
          cache.put(cacheKey, netRes.clone()).catch(() => {});
          return netRes;
        }
        throw new Error('Bad response ' + (netRes ? netRes.status : 'none'));
      } catch (err) {
        const fallback = await cache.match(isNav ? './index.html' : './config.js') || await caches.match(req);
        if (fallback) return fallback;
        return new Response('Offline — please reconnect to load Bellaz Orders.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      }
    })());
    return;
  }

  // Stale-while-revalidate for static same-origin icons & manifest
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req);
    const fetchPromise = fetch(req).then((res) => {
      if (res && res.ok && res.type === 'basic') {
        cache.put(req, res.clone()).catch(() => {});
      }
      return res;
    }).catch(() => null);
    return cached || (await fetchPromise) || new Response('', { status: 504 });
  })());
});
