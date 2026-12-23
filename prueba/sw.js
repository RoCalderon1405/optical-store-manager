// Service worker de la página de prueba. VERSION y ARCHIVOS los antepone vite.config.ts al compilar.
/* global VERSION, ARCHIVOS */
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((claves) => Promise.all(claves.filter((c) => c.startsWith("prueba-") && c !== VERSION).map((c) => caches.delete(c))))
      .then(() => self.clients.claim()),
  );
});
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  e.respondWith(caches.match(e.request, { cacheName: VERSION, ignoreSearch: true, ignoreVary: true }).then((r) => r ?? fetch(e.request)));
});
