/* Legz & Co service worker.
 * Rules that must never regress:
 *  - /api/* is NEVER cached (auth, prices, payment state are live-only).
 *  - Non-GET requests are never intercepted for caching.
 *  - Navigations are network-first so a new deploy is seen immediately;
 *    the cached app shell is only an offline fallback.
 *  - Static assets (hashed JS/CSS, icons, product images) are
 *    stale-while-revalidate.
 */
const CACHE = "legz-shell-v1";
const SHELL = ["/", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png", "/favicon.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return; // never cache API

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put("/", copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match("/").then((r) => r || Response.error()))
    );
    return;
  }

  const isStatic = /\.(?:js|css|png|jpe?g|webp|svg|ico|woff2?)$/.test(url.pathname) ||
    url.pathname.startsWith("/assets/") || url.pathname.startsWith("/products/") ||
    url.pathname.startsWith("/icons/");
  if (!isStatic) return;
  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(request, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached || Response.error());
      return cached || network;
    })
  );
});
