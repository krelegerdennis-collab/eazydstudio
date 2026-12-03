// Service worker: laat het spel ook zonder internet werken.
// Eerst het netwerk (zo krijg je altijd de nieuwste versie), anders de bewaarde kopie.
// Nieuwe bestanden? Zet ze in FILES en hoog VERSION op.
const VERSION = 'starpatience-v10';
const FILES = [
  './',
  'index.html',
  'style.css',
  'game.js',
  'rules.js',
  'peaks.js',
  'meta.js',
  'lang.js',
  'sound.js',
  'winnable.js',
  'winnable_peaks.js',
  'winnable_freecell.js',
  'freecell.js',
  'levels.js',
  'levels_data.js',
  'extras.js',
  'canasta.js',
  'canasta-ui.js',
  'manifest.webmanifest',
  'favicon.svg',
  'icon-192.png',
  'icon-512.png',
  'apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(req, copy));
        }
        return res;
      })
      // ?v=... in de adressen negeren: de bewaarde kopie heet zonder.
      .catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match('index.html')))
  );
});
