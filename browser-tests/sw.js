// Service worker of the test page. vite.config.ts prepends VERSION and FILES when building.
/* global VERSION, FILES */
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((c) => c.startsWith("browser-tests-") && c !== VERSION).map((c) => caches.delete(c))))
      .then(() => self.clients.claim()),
  );
});
self.addEventListener("fetch", (e) => {
  // Only its own files: Google is simulated by the tests, which cannot see what goes through here.
  if (e.request.method !== "GET" || !e.request.url.startsWith(self.location.origin)) return;
  e.respondWith(caches.match(e.request, { cacheName: VERSION, ignoreSearch: true, ignoreVary: true }).then((r) => r ?? fetch(e.request)));
});
