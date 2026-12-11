// The service worker.
//
// The application is a browser application: the data never leaves the
// device, and the application itself has to work without a network. The
// worker keeps two things: the application shell, and the WebAssembly
// engine.
//
// The shell is cached when it is fetched. The engine is large, so it is
// cached the first time the engine is used rather than on install, and the
// cache is the only copy that exists: nothing is fetched from a third-party
// host, ever.
//
// Nothing here sends anything anywhere. The worker only reads requests.

// The version of the cached files.
//
// A cache that is never invalidated serves a stale engine for as long as the
// browser keeps it, and a stale engine is worse than no engine: it fails in
// ways that look like the application's bugs. The version is therefore
// derived from the build, so a new deployment is a new cache.
//
// The build writes the version into this file.
const VERSION = "opendv-v1";
const SHELL_CACHE = `${VERSION}-shell`;
const ENGINE_CACHE = `${VERSION}-engine`;

/** The files that make up the application shell. */
const SHELL = ["/", "/index.html", "/manifest.webmanifest"];

/**
 * The engine files, matched by path rather than listed one by one.
 *
 * The worker script and the bundle it imports are as much a part of the
 * engine as the WebAssembly module is, so they are cached the same way: the
 * first time the engine is used, and not before.
 */
const ENGINE_PATTERN = /^\/(duckdb\/duckdb-.*\.(wasm|js)|vendor\/.*|worker\.js)$/;

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      // A missing shell file must not fail the installation: the fetch
      // handler will pick it up on the first request.
      await Promise.allSettled(SHELL.map((path) => cache.add(path)));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => !name.startsWith(VERSION))
          .map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (ENGINE_PATTERN.test(url.pathname)) {
    event.respondWith(cacheFirst(request, ENGINE_CACHE));
    return;
  }

  // A navigation always resolves to the shell, so the application opens
  // without a network even on a URL that was never visited before.
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          return await fetch(request);
        } catch {
          const cache = await caches.open(SHELL_CACHE);
          const shell = await cache.match('/index.html');
          if (shell) return shell;
          return new Response('The application is not available offline yet.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain' },
          });
        }
      })(),
    );
    return;
  }

  event.respondWith(staleWhileRevalidate(request));
});

/** Serves from the cache, and puts the response in the cache for next time. */
async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;

  const response = await fetch(request);
  if (response.ok) {
    await cache.put(request, response.clone());
  }
  return response;
}

/** Serves the cached copy at once, and refreshes it in the background. */
async function staleWhileRevalidate(request) {
  const cache = await caches.open(SHELL_CACHE);
  const hit = await cache.match(request);

  const refresh = fetch(request)
    .then((response) => {
      if (response.ok) {
        void cache.put(request, response.clone());
      }
      return response;
    })
    .catch(() => undefined);

  if (hit) {
    void refresh;
    return hit;
  }

  const response = await refresh;
  if (response) return response;
  return new Response('', { status: 504 });
}
