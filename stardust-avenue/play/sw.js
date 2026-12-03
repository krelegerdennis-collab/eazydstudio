// Stardust Avenue service worker: after the first visit the game starts from the cache (faster, works offline).
// Each build has its own cache (BUILD is filled in by tools/build_web_release.py and tools/publish_dev.py);
// a new build replaces the old cache. The page itself is fetched from the network first, so updates arrive.
// The online scoreboard is on another server and never goes through this cache.
const BUILD = "e9688056";
const CACHE = "stardust-avenue-" + BUILD;

self.addEventListener("install", (e) => { self.skipWaiting(); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith("stardust-avenue-") && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin || BUILD === "dev") return;
  if (!url.pathname.startsWith(new URL("./", self.location).pathname)) return;
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).then((res) => { const c = res.clone(); caches.open(CACHE).then((ca) => ca.put("./", c)); return res; })
      .catch(() => caches.match("./")));
    return;
  }
  e.respondWith(caches.open(CACHE).then((ca) => ca.match(req).then((hit) => hit || fetch(req).then((res) => { if (res.ok) ca.put(req, res.clone()); return res; }))));
});
