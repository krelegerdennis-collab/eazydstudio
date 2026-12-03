// POLDERGEIST game server: an MQTT-over-WebSocket relay for presence, chat, parties and shared
// monsters (same protocol the game speaks to any MQTT broker), plus cloud saves over HTTP.
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { WebSocketServer, createWebSocketStream } = require('ws');
const aedes = require('aedes')();

const PORT = +process.env.PORT || 8080, DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const ORIGINS = (process.env.ALLOWED_ORIGINS || '*').split(',').map(s => s.trim());
const TOP = 'poldergeist/v1/';
fs.mkdirSync(path.join(DATA, 'saves'), { recursive: true });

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
  cb(null);
};
let online = 0;
aedes.on('client', () => online++); aedes.on('clientDisconnect', () => online--);

// ---- cloud saves: a secret code per character, stored as a small JSON file
const okToken = t => /^[a-z0-9]{16,40}$/.test(t || '');
function cors(req, res) {
  const o = req.headers.origin;
  res.setHeader('Access-Control-Allow-Origin', ORIGINS.includes('*') ? '*' : ORIGINS.includes(o) ? o : ORIGINS[0]);
  res.setHeader('Access-Control-Allow-Methods', 'GET,PUT,OPTIONS'); res.setHeader('Access-Control-Allow-Headers', 'content-type');
}
const server = http.createServer((req, res) => {
  cors(req, res);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const u = new URL(req.url, 'http://x'), m = u.pathname.match(/^\/save\/([a-z0-9]+)$/);
  if (u.pathname === '/' || u.pathname === '/health') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ ok: true, online })); }
  if (u.pathname === '/token' && req.method === 'GET') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ token: crypto.randomBytes(12).toString('hex') })); }
  if (!m || !okToken(m[1])) { res.writeHead(404); return res.end(); }
  const f = path.join(DATA, 'saves', m[1] + '.json');
  if (req.method === 'GET') {
    fs.readFile(f, (err, buf) => { if (err) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': 'application/json' }); res.end(buf); });
  } else if (req.method === 'PUT') {
    let body = '', big = false;
    req.on('data', c => { body += c; if (body.length > 64000) { big = true; req.destroy(); } });
    req.on('end', () => {
      if (big) return;
      try { const d = JSON.parse(body); if (!d || typeof d !== 'object' || !Number.isFinite(d.lvl)) throw 0; } catch (e) { res.writeHead(400); return res.end(); }
      const tmp = f + '.tmp'; fs.writeFile(tmp, body, err => { if (err) { res.writeHead(500); return res.end(); } fs.rename(tmp, f, () => { res.writeHead(204); res.end(); }); });
    });
  } else { res.writeHead(405); res.end(); }
});
const wss = new WebSocketServer({ server, path: '/mqtt', maxPayload: 16384 });
wss.on('connection', (ws, req) => { const s = createWebSocketStream(ws); s.on('error', () => {}); aedes.handle(s, req); });
server.listen(PORT, () => console.log(`POLDERGEIST server on :${PORT} (ws /mqtt, saves in ${DATA})`));
