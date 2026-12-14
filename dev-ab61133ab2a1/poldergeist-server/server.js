// POLDERGEIST game server: an MQTT-over-WebSocket relay for presence, chat, parties and shared
// monsters (same protocol the game speaks to any MQTT broker), plus cloud saves over HTTP.
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { saveRefused } = require('./saveguard');
const { WebSocketServer, createWebSocketStream } = require('ws');
const aedes = require('aedes')();

const PORT = +process.env.PORT || 8080, DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
// who may use the save API: exact origins, plus any subdomain of the suffixes, plus localhost
const ORIGINS = (process.env.ALLOWED_ORIGINS || 'https://eazydstudio.com,https://www.eazydstudio.com,https://claude.ai').split(',').map(s => s.trim()).filter(Boolean);
const SUFFIXES = (process.env.ALLOWED_SUFFIXES || '.eazydstudio.com,.claude.ai,.claudeusercontent.com,.claude.site').split(',').map(s => s.trim()).filter(Boolean);
// developers' keys (a Fly secret, comma-separated, never in the repo): a hero played with one gets the test tools (hero.js 'dev')
const DEV_KEYS = new Set((process.env.DEV_KEYS || '').split(',').map(s => s.trim()).filter(s => /^[A-Za-z0-9_-]{16,64}$/.test(s)));
const MAX_SAVES = +process.env.MAX_SAVES || 5000, NEW_PER_DAY = +process.env.NEW_SAVES_PER_IP_DAY || 20, WRITES_PER_MIN = +process.env.WRITES_PER_IP_MIN || 30;
function originOk(o) {
  if (!o) return true; // not a browser page (curl, health checks)
  if (ORIGINS.includes('*') || ORIGINS.includes(o)) return true;
  try { const u = new URL(o); if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') return true; return u.protocol === 'https:' && SUFFIXES.some(sf => u.hostname.endsWith(sf)); } catch (e) { return false; }
}
const ipOf = req => String(req.headers['fly-client-ip'] || req.socket.remoteAddress || '?');
const quota = new Map(); // ip -> { day, made, min, writes }
function allowWrite(ip, isNew) {
  const now = Date.now(), q = quota.get(ip) || { day: now, made: 0, min: now, writes: 0 };
  if (now - q.day > 864e5) { q.day = now; q.made = 0; }
  if (now - q.min > 6e4) { q.min = now; q.writes = 0; }
  if (q.writes >= WRITES_PER_MIN || (isNew && q.made >= NEW_PER_DAY)) { quota.set(ip, q); return false; }
  q.writes++; if (isNew) q.made++; quota.set(ip, q); return true;
}
setInterval(() => { const now = Date.now(); for (const [ip, q] of quota) if (now - q.day > 864e5 && now - q.min > 6e4) quota.delete(ip); }, 36e5).unref();
let saveCount = 0;
const TOP = 'poldergeist/v1/';
fs.mkdirSync(path.join(DATA, 'saves'), { recursive: true });
saveCount = fs.readdirSync(path.join(DATA, 'saves')).filter(f => f.endsWith('.json')).length;

// ---- relay rules: only game topics, small messages, chat rate-limited
const LIMIT = { m: 6000, chat: 400, p: 400, srv: 60000, trade: 2500 }, TRADE_MS = 9500; /* the Trade tab: an offer with up to 3 linked items, one per 10 s a player (a little slack for timers) */
const meOf = client => String(client.id || '').startsWith('pg_') ? client.id.slice(3) : null;
aedes.authorizeSubscribe = (client, sub, cb) => {
  const t = sub.topic;
  // game topics only; your own private topic (u/<you>) but nobody else's; the server's inbox is not readable
  const ok = t.startsWith(TOP) && !t.includes('#') && (!t.includes('+') || t === TOP + 'p/+') && t !== TOP + 'srv' && t !== TOP + 'void' && (!t.startsWith(TOP + 'u/') || t === TOP + 'u/' + meOf(client));
  cb(ok ? null : new Error('no'), sub);
};
aedes.authorizePublish = (client, packet, cb) => {
  const t = packet.topic, kind = t.startsWith(TOP + 'p/') ? 'p' : t === TOP + 'chat' ? 'chat' : t === TOP + 'trade' ? 'trade' : t === TOP + 'm' || /^poldergeist\/v1\/a\/-?\d{1,2}_-?\d{1,2}\/m$/.test(t) ? 'm' : t === TOP + 'srv' ? 'srv' : null;
  if (!kind || packet.payload.length > LIMIT[kind] || packet.retain) return cb(new Error('no'));
  const now = Date.now(), r = client.rate ??= { chat: 0, n: 0, t: now };
  if (now - r.t > 1000) { r.t = now; r.n = 0; }
  if (++r.n > 120) return cb(new Error('flood')); // area attacks on a pack send one hit per monster
  if (kind === 'chat') { if (now - r.chat < 1000) return cb(new Error('slow')); r.chat = now; }
  // a Trade offer speaks only for its sender and comes at most once per TRADE_MS; any other is quietly dropped (a refusal would cut the connection)
  if (kind === 'trade') { let o = null; try { o = JSON.parse(packet.payload); } catch (e) {} if (!o || typeof o !== 'object' || o.id !== meOf(client) || now - (r.trade || 0) < TRADE_MS) packet.topic = TOP + 'void'; else r.trade = now; }
  if (WORLD) {
    // players speak only for themselves; monster news (snapshots, hits, slams, shots) comes from the server
    const me = meOf(client);
    if (kind === 'p' && t.slice(TOP.length + 2) !== me) return cb(new Error('not you'));
    // the DEV mark over a name: only a hero played with a developer's key may show it
    // (read as JSON, not searched as text: an escaped name like "dv" is the same key)
    if (kind === 'p' && packet.payload.length && !(WORLD.heroes && WORLD.heroes.isDev(me))) { let o = null; try { o = JSON.parse(packet.payload); } catch (e) {} if (!o || typeof o !== 'object' || Array.isArray(o)) packet.topic = TOP + 'void'; else if (Object.hasOwn(o, 'dv')) { delete o.dv; packet.payload = Buffer.from(JSON.stringify(o)); } }
    // a refused message is quietly dropped (sent to a topic nobody can read): refusing it would cut the player's connection
    if (kind === 'm' || kind === 'srv') { let o = null; try { o = JSON.parse(packet.payload); } catch (e) {} if (!o || o.id !== me || (kind === 'm' && SERVER_ONLY.has(o.t))) packet.topic = TOP + 'void'; }
  } else if (kind === 'srv') return cb(new Error('no'));
  cb(null);
};
let online = 0;
aedes.on('client', () => online++); aedes.on('clientDisconnect', () => online--);

// ---- the shared world: the server runs the monsters (WORLD=off turns it off; players then share monsters among themselves)
// and keeps every online hero: XP, gold, loot and items only change on the server (hero.js, rules.mjs)
const SERVER_ONLY = new Set(['s', 'h', 'sl', 'sh', 'rel', 'w', 'dI', 'ds', 'ph', 'de', 'cn', 'fp', 'ru', 'lp', 'gu', 'rg']); // de/ds/dI/ph: duel news (duel.js); cn/fp/ru/lp/gu/rg: a boss's moves (world.js)
const IMPORT_UNTIL = Date.parse(process.env.IMPORT_UNTIL || '2026-12-17T23:59:59Z'); // until then, existing heroes move over as they are
const allowNew = ip => saveCount < MAX_SAVES && allowWrite(ip, true) && ++saveCount > 0;
let WORLD = null;

// ---- cloud saves: a secret code per character, stored as a small JSON file
const okToken = t => /^[a-z0-9]{16,40}$/.test(t || '');
function cors(req, res) {
  const o = req.headers.origin;
  if (o && originOk(o)) { res.setHeader('Access-Control-Allow-Origin', o); res.setHeader('Vary', 'Origin'); }
  res.setHeader('Access-Control-Allow-Methods', 'GET,PUT,DELETE,OPTIONS'); res.setHeader('Access-Control-Allow-Headers', 'content-type');
}
const server = http.createServer((req, res) => {
  cors(req, res);
  if (req.headers.origin && !originOk(req.headers.origin)) { console.log('refused origin', req.headers.origin); res.writeHead(403); return res.end(); }
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const u = new URL(req.url, 'http://x'), m = u.pathname.match(/^\/save\/([a-z0-9]+)$/);
  if (u.pathname === '/' || u.pathname === '/health') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ ok: true, online, ...(WORLD ? { world: WORLD.v, rules: WORLD.rv, heroes: WORLD.heroes ? WORLD.heroes.count() : 0, ...WORLD.stats() } : {}) })); }
  if (u.pathname === '/token' && req.method === 'GET') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ token: crypto.randomBytes(12).toString('hex') })); }
  if (!m || !okToken(m[1])) { res.writeHead(404); return res.end(); }
  const f = path.join(DATA, 'saves', m[1] + '.json');
  if (req.method === 'GET') {
    fs.readFile(f, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': 'application/json' }); res.end(buf); });
  } else if (req.method === 'PUT') {
    const isNew = !fs.existsSync(f), owned = !!(WORLD && WORLD.heroes && WORLD.heroes.owns(m[1]));
    // a hero the server keeps can't be overwritten from outside (checked again on the body below)
    let was = null; if (!isNew) try { was = fs.readFileSync(f, 'utf8'); } catch (e) {}
    if (owned || saveRefused(false, was, '{"lvl":1}')) { res.writeHead(409); return res.end(); }
    if (isNew && saveCount >= MAX_SAVES) { res.writeHead(507); return res.end(); }
    if (!allowWrite(ipOf(req), isNew)) { res.writeHead(429); return res.end(); }
    let body = '', big = false;
    req.on('data', c => { body += c; if (body.length > 64000) { big = true; req.destroy(); } });
    req.on('end', () => {
      if (big) return;
      let old = null; try { old = fs.readFileSync(f, 'utf8'); } catch (e) {}
      const no = saveRefused(!!(WORLD && WORLD.heroes && WORLD.heroes.owns(m[1])), old, body); if (no) { res.writeHead(no); return res.end(); }
      const tmp = `${f}.${crypto.randomBytes(4).toString('hex')}.put.tmp`; fs.writeFile(tmp, body, err => { if (err) { res.writeHead(500); return res.end(); } if (WORLD && WORLD.heroes && WORLD.heroes.owns(m[1])) { fs.unlink(tmp, () => {}); res.writeHead(409); return res.end(); } /* the hero logged in while this was written */ fs.rename(tmp, f, err2 => { if (err2) { res.writeHead(500); return res.end(); } if (isNew) saveCount++; res.writeHead(204); res.end(); }); }); /* its own tmp name: the server's hero writes use another */
    });
  } else if (req.method === 'DELETE') {
    if (!allowWrite(ipOf(req), false)) { res.writeHead(429); return res.end(); }
    if (WORLD && WORLD.heroes) WORLD.heroes.forget(m[1]);
    fs.unlink(f, err => { if (err) { res.writeHead(404); return res.end(); } saveCount = Math.max(0, saveCount - 1); res.writeHead(204); res.end(); });
  } else { res.writeHead(405); res.end(); }
});
const wss = new WebSocketServer({ server, path: '/mqtt', maxPayload: 65536 });
wss.on('connection', (ws, req) => { const s = createWebSocketStream(ws); s.on('error', () => {}); aedes.handle(s, req); });
(process.env.WORLD === 'off' ? Promise.resolve() : import('./rules.mjs').then(RU => { WORLD = require('./world')(aedes, TOP, { RU, DATA, allowNew, importUntil: IMPORT_UNTIL, devKeys: DEV_KEYS }); }))
  .then(() => server.listen(PORT, () => console.log(`POLDERGEIST server on :${PORT} (ws /mqtt, saves in ${DATA}${WORLD ? ', world ' + WORLD.v + ', rules ' + WORLD.rv : ''}, ${DEV_KEYS.size} dev keys)`)));
// fly stops the machine with a signal on every deploy: write the heroes first
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { if (WORLD && WORLD.heroes) WORLD.heroes.flushAll(); process.exit(0); });
