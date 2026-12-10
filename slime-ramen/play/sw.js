// Slime Ramen as an app (PWA, Dennis 9 Dec 2026): keeps the whole game in the browser's cache, so the installed app
// also starts without a network. The online parts (weekly board, Lantern Yokocho) talk to the game server on another
// host; this worker never touches those requests.
//
// The source lives in the game repo (web/sw.js). tools/web_release.sh copies it into the site's play/ and writes
// VERSION: a hash of every file below, so a new build always gives a new sw.js (never edit VERSION by hand). A
// changed sw.js is how browsers and installed apps learn there is a new build: the new worker downloads every file in
// the background while the old build keeps playing, takes over at once, and the next start runs the new build.
//
// Used instead of Godot's generated service worker: the site's page loads the engine as engine-gz.wasm through a
// fetch wrapper and index.js with a ?v= stamp, which Godot's worker does not know.
const VERSION = 'd86188d1873bcf74';
const PREFIX = 'slime-ramen-play-';
const CACHE = PREFIX + VERSION;
// The page ('./', for play/ and play/index.html) and the stamped index.js?v=... it loads are added at install.
const FILES = [
	'engine-gz.wasm',
	'index.pck',
	'index.audio.worklet.js',
	'index.audio.position.worklet.js',
	'index.icon.png',
	'install.js',
	'manifest.webmanifest',
	'app-144.png',
	'app-180.png',
	'app-192.png',
	'app-512.png',
	'app-maskable-512.png',
];

// 'no-cache' asks the server (a cheap 304 when unchanged), so a fresh worker never stores an old file from the HTTP
// cache next to a new one.
function fresh(url) {
	return new Request(url, { cache: 'no-cache' });
}

async function precache() {
	const cache = await caches.open(CACHE);
	const page = await fetch(fresh('./'));
	if (!page.ok) throw new Error('page ' + page.status);
	const html = await page.clone().text();
	// The scripts the page loads with a stamp (index.js?v=...), cached under that exact address.
	const stamped = Array.from(html.matchAll(/src="([^"/:]+\?[^"]+)"/g), (m) => m[1]);
	await cache.addAll(FILES.concat(stamped).map(fresh));
	await cache.put('./', page);
}

self.addEventListener('install', (event) => {
	event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
	event.waitUntil(caches.keys()
		.then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
		.then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
	const req = event.request;
	if (req.method !== 'GET') return;
	const url = new URL(req.url);
	const scope = new URL('./', self.location.href);
	if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;
	const page = req.mode === 'navigate' || url.pathname === scope.pathname + 'index.html';
	event.respondWith(caches.open(CACHE)
		.then((cache) => cache.match(page ? './' : req))
		.then((hit) => hit || fetch(req)));
});
