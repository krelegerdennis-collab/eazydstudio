// POLDERGEIST game server: an MQTT-over-WebSocket relay for presence, chat, parties and shared
// monsters (same protocol the game speaks to any MQTT broker), plus cloud saves over HTTP.
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { WebSocketServer, createWebSocketStream } = require('ws');
const aedes = require('aedes')();

const PORT = +process.env.PORT || 8080, DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
// who may use the save API: exact origins, plus any subdomain of the suffixes, plus localhost
const ORIGINS = (process.env.ALLOWED_ORIGINS || 'https://eazydstudio.com,https://www.eazydstudio.com,https://claude.ai').split(',').map(s => s.trim()).filter(Boolean);
const SUFFIXES = (process.env.ALLOWED_SUFFIXES || '.eazydstudio.com,.claude.ai,.claudeusercontent.com,.claude.site').split(',').map(s => s.trim()).filter(Boolean);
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
const LIMIT = { m: 6000, chat: 400, p: 400 };
aedes.authorizeSubscribe = (client, sub, cb) => cb(sub.topic.startsWith(TOP) ? null : new Error('no'), sub);
aedes.authorizePublish = (client, packet, cb) => {
  const t = packet.topic, kind = t.startsWith(TOP + 'p/') ? 'p' : t === TOP + 'chat' ? 'chat' : t === TOP + 'm' ? 'm' : null;
  if (!kind || packet.payload.length > LIMIT[kind] || packet.retain) return cb(new Error('no'));
  const now = Date.now(), r = client.rate ??= { chat: 0, n: 0, t: now };
  if (now - r.t > 1000) { r.t = now; r.n = 0; }
  if (++r.n > 60) return cb(new Error('flood'));
  if (kind === 'chat') { if (now - r.chat < 1000) return cb(new Error('slow')); r.chat = now; }
  if (WORLD) {
    // players speak only for themselves; monster news (snapshots, hits, slams, shots) comes from the server
    const me = String(client.id || '').startsWith('pg_') ? client.id.slice(3) : null;
    if (kind === 'p' && t.slice(TOP.length + 2) !== me) return cb(new Error('not you'));
    if (kind === 'm') { let o; try { o = JSON.parse(packet.payload); } catch (e) { return cb(new Error('bad')); } if (!o || o.id !== me || SERVER_ONLY.has(o.t)) return cb(new Error('no')); }
  }
  cb(null);
};
let online = 0;
aedes.on('client', () => online++); aedes.on('clientDisconnect', () => online--);

// ---- the shared world: the server runs the monsters (WORLD=off turns it off; players then share monsters among themselves)
const SERVER_ONLY = new Set(['s', 'h', 'sl', 'sh', 'rel', 'w']);
const WORLD = process.env.WORLD === 'off' ? null : require('./world')(aedes, TOP);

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
  if (u.pathname === '/' || u.pathname === '/health') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ ok: true, online, ...(WORLD ? { world: WORLD.v, ...WORLD.stats() } : {}) })); }
  if (u.pathname === '/token' && req.method === 'GET') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ token: crypto.randomBytes(12).toString('hex') })); }
  if (!m || !okToken(m[1])) { res.writeHead(404); return res.end(); }
  const f = path.join(DATA, 'saves', m[1] + '.json');
  if (req.method === 'GET') {
    fs.readFile(f, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': 'application/json' }); res.end(buf); });
  } else if (req.method === 'PUT') {
    const isNew = !fs.existsSync(f);
    if (isNew && saveCount >= MAX_SAVES) { res.writeHead(507); return res.end(); }
    if (!allowWrite(ipOf(req), isNew)) { res.writeHead(429); return res.end(); }
    let body = '', big = false;
    req.on('data', c => { body += c; if (body.length > 64000) { big = true; req.destroy(); } });
    req.on('end', () => {
      if (big) return;
      try { const d = JSON.parse(body); if (!d || typeof d !== 'object' || !Number.isFinite(d.lvl)) throw 0; } catch (e) { res.writeHead(400); return res.end(); }
      const tmp = f + '.tmp'; fs.writeFile(tmp, body, err => { if (err) { res.writeHead(500); return res.end(); } fs.rename(tmp, f, () => { if (isNew) saveCount++; res.writeHead(204); res.end(); }); });
    });
  } else if (req.method === 'DELETE') {
    if (!allowWrite(ipOf(req), false)) { res.writeHead(429); return res.end(); }
    fs.unlink(f, err => { if (err) { res.writeHead(404); return res.end(); } saveCount = Math.max(0, saveCount - 1); res.writeHead(204); res.end(); });
  } else { res.writeHead(405); res.end(); }
});
const wss = new WebSocketServer({ server, path: '/mqtt', maxPayload: 16384 });
wss.on('connection', (ws, req) => { const s = createWebSocketStream(ws); s.on('error', () => {}); aedes.handle(s, req); });
server.listen(PORT, () => console.log(`POLDERGEIST server on :${PORT} (ws /mqtt, saves in ${DATA})`));
