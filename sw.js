/* Offline support: the app's own files are cached so it opens without internet.
 * Money data is never cached here (it lives in IndexedDB and in the family sheet).
 * Updates: files are served from cache instantly and refreshed in the background; bump VERSION
 * when publishing a new release so old caches are cleared. */
const VERSION = "mm-1.10.0";
const SHELL = ["./", "index.html", "core.js", "connect.js", "app.js", "manifest.webmanifest", "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;  // family sheet calls go straight to Google
  e.respondWith(caches.open(VERSION).then(async cache => {
    const cached = await cache.match(e.request, {ignoreSearch: true});
    const fresh = fetch(e.request).then(r => { if (r.ok) cache.put(e.request, r.clone()); return r; }).catch(() => null);
    return cached || (await fresh) || cache.match("index.html");
  }));
});
