// The app's service worker. vite.config.ts prepends VERSION and FILES ([address, SHA-256]) when building.
/* global VERSION, FILES */
const PREFIX = "gestor-app-";
const paths = new Set(FILES.map(([path]) => path));

// The hosting answers 200 with the app's HTML for a missing file, and a deploy may land halfway: only the exact file counts.
async function download([path, expected]) {
  const response = await fetch(path, { cache: "no-store" });
  const digest = await crypto.subtle.digest("SHA-256", await response.clone().arrayBuffer());
  if (!response.ok || response.redirected || btoa(String.fromCharCode(...new Uint8Array(digest))) !== expected) throw new Error(`Not the expected file: ${path}`);
  return [path, response];
}

self.addEventListener("install", (e) => {
  // All of them are checked before any is saved: a failed install leaves nothing and the previous version goes on.
  e.waitUntil(Promise.all(FILES.map(download)).then(async (files) => {
    const cache = await caches.open(VERSION);
    await Promise.all(files.map(([path, response]) => cache.put(path, response)));
  }));
});
// Only when the person asks: otherwise a new version waits until the app is closed.
self.addEventListener("message", (e) => { if (e.data === "skipWaiting") self.skipWaiting(); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((names) =>
    // A newer version on its way has its cache here too: leave the cleaning to it.
    self.registration.installing || self.registration.waiting ? undefined
      : Promise.all(names.filter((n) => n.startsWith(PREFIX) && n !== VERSION).map((n) => caches.delete(n)))));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  // Only the app's own address gets the app; /registro and /google always go to the network.
  if (e.request.mode === "navigate" ? url.pathname !== "/" : url.pathname === "/" || !paths.has(url.pathname)) return;
  e.respondWith(caches.match(url.pathname, { cacheName: VERSION, ignoreVary: true }).then((r) => r ?? fetch(e.request)));
});
