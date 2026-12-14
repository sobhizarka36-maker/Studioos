/* StudioOS service worker — relative paths only, so it works under /REPO/ on GitHub Pages. */
const CACHE_VERSION = 'studioos-v2';

const PRECACHE = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'css/print.css',
  'js/app.js',
  'js/utils.js',
  'js/money.js',
  'js/i18n.js',
  'js/db.js',
  'js/seed.js',
  'js/ui.js',
  'js/charts.js',
  'js/backup.js',
  'js/views/dashboard.js',
  'js/views/clients.js',
  'js/views/projects.js',
  'js/views/project.js',
  'js/views/time.js',
  'js/views/billing.js',
  'js/views/expenses.js',
  'js/views/calendar.js',
  'js/views/contracts.js',
  'js/views/settings.js',
  'js/views/search.js',
  'tests/tests.html',
  'tests/money.test.js',
  'icons/icon.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_VERSION);
      // Cache each file independently: one missing asset must not break the
      // whole install (cache.addAll is all-or-nothing).
      await Promise.allSettled(PRECACHE.map((url) => cache.add(url)));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((key) => key !== CACHE_VERSION).map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_VERSION);
      // Cache-first: instant loads and full offline support.
      const cached = await cache.match(request, { ignoreSearch: true });
      if (cached) return cached;

      try {
        const response = await fetch(request);
        if (response && response.ok) {
          cache.put(request, response.clone());
        }
        return response;
      } catch (err) {
        // Offline navigation fallback to the app shell.
        if (request.mode === 'navigate') {
          const shell = (await cache.match('index.html')) || (await cache.match('./'));
          if (shell) return shell;
        }
        throw err;
      }
    })(),
  );
});
