/* VEENVLOEK: ASCII action-RPG. Engine, world, combat, UI. Data lives in data.js. */
(() => {
'use strict';
const { SPR, CLASSES, SKILLS, ENEMIES, CHAMP, UNIQUE_FIRST, UNIQUE_LAST, ITEMS, SLOTS, RARITY, AFFIX, RARE_WORDS, LEGENDARIES, WALLSETS, DEPTHS, QUESTS } = window.VV;
const W = 72, H = 44, LOSR = 18, BOSS_DEPTH = DEPTHS.length - 1;
const WALL = 0, FLOOR = 1, DOWN = 2, LIQUID = 3, DEEP = 4, UP = 5;
const DIRS = [[0,-1],[1,0],[0,1],[-1,0],[1,-1],[1,1],[-1,1],[-1,-1]];
const MONO = '"DejaVu Sans Mono", Menlo, Consolas, "Courier New", monospace';
const SAVE_KEY = 'veenvloek.save.v1';

// ---------- utils ----------
const R = Math.random;
const ri = (a, b) => a + Math.floor(R() * (b - a + 1));
const pick = a => a[Math.floor(R() * a.length)];
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const hexCache = {};
const hex = h => hexCache[h] || (hexCache[h] = (() => { const n = parseInt(h.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; })());
const rgb = (c, m = 1) => `rgb(${clamp(c[0] * m * 255, 0, 255) | 0},${clamp(c[1] * m * 255, 0, 255) | 0},${clamp(c[2] * m * 255, 0, 255) | 0})`;
const hash = (x, y) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const idx = (x, y) => y * W + x;
const inb = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
const passT = t => t === FLOOR || t === DOWN || t === LIQUID || t === UP;
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const cheb = (ax, ay, bx, by) => Math.max(Math.abs(ax - bx), Math.abs(ay - by));
const MIRROR = { '/': '\\', '\\': '/', '(': ')', ')': '(', '<': '>', '>': '<', '[': ']', ']': '[', '{': '}', '}': '{', '╱': '╲', '╲': '╱', '▌': '▐', '▐': '▌', '▖': '▗', '▗': '▖', '▘': '▝', '▝': '▘', '┐': '┌', '┌': '┐', '┘': '└', '└': '┘', '╯': '╰', '╰': '╯', '◢': '◣', '◣': '◢', '◥': '◤', '◤': '◥', '▙': '▟', '▟': '▙', '»': '«', '«': '»', '━': '━' };

// ---------- state ----------
const levels = {};
let L = null, P = null, now = 0, last = 0, state = 'title', shake = 0, camX = 0, camY = 0;
let projectiles = [], particles = [], floats = [], flashes = [], allies = [], pending = [];
const los = new Uint8Array(W * H), vis = new Uint8Array(W * H), light = new Float32Array(W * H * 3);
let pdist = new Int16Array(W * H).fill(-1);
const keys = new Set(), mouse = { sx: 0, sy: 0, t: -1e9, touch: false, down: false };
let target = null, panel = null, ebarE = null, ebarT = 0, invSel = null, dialogOpts = [], shopWares = [], townVisits = 0, shopStamp = -1;
const msgs = [];

// ---------- DOM ----------
document.body.innerHTML = `
<canvas id="c"></canvas>
<div id="top"><div id="area"></div><div id="quests"></div></div>
<canvas id="mini" width="144" height="88"></canvas>
<div id="ebar"><div class="nm"></div><div class="bar"><i></i></div><div class="af"></div></div>
<div id="log"></div>
<div id="bottom">
  <div class="orb hp"><i></i><b></b></div>
  <div id="belt">
    <div id="xp"><i></i><span></span></div>
    <div id="slots">
      ${[0,1,2,3].map(i => `<button class="sk" data-sk="${i}"><span class="ic"></span><span class="k">${i + 1}</span><span class="rk"></span><i class="cd"></i></button>`).join('')}
      <button class="sk pot" data-use="potion"><span class="ic">!</span><span class="k">Q</span><span class="rk"></span></button>
      <button class="sk scr" data-use="scroll"><span class="ic">♨</span><span class="k">T</span><span class="rk"></span></button>
    </div>
    <div id="menu"><button data-p="char">Character<span class="badge"></span></button><button data-p="inv">Bag</button><button data-p="skills">Skills<span class="badge"></span></button></div>
  </div>
  <div class="orb mp"><i></i><b></b></div>
</div>
<div id="panel"></div>
<div id="fade"></div>
<div id="overlay"></div>`;
const cv = $('#c'), ctx = cv.getContext('2d'), mini = $('#mini'), mctx = mini.getContext('2d');
let cs = 24, dpr = 1, FONT = '';
function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = innerWidth, h = innerHeight;
  cv.width = w * dpr; cv.height = h * dpr; cv.style.width = w + 'px'; cv.style.height = h + 'px';
  cs = Math.round(clamp(Math.min(w / (w < 700 ? 17 : 34), h / 22), 18, 36));
  FONT = `${Math.round(cs * .82)}px ${MONO}`;
}
addEventListener('resize', resize); resize();

// ---------- generation helpers ----------
function bfs(m, sx, sy, maxd) {
  const d = new Int16Array(W * H).fill(-1), q = new Int32Array(W * H); let h = 0, t = 0;
  const s = idx(sx, sy); d[s] = 0; q[t++] = s;
  while (h < t) {
    const i = q[h++], x = i % W, y = i / W | 0, dd = d[i]; if (dd >= maxd) continue;
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy; if (!inb(nx, ny)) continue;
      const j = idx(nx, ny); if (d[j] >= 0 || !passT(m[j])) continue;
      if (dx && dy && (!passT(m[idx(x + dx, y)]) || !passT(m[idx(x, y + dy)]))) continue;
      d[j] = dd + 1; q[t++] = j;
    }
  }
  return d;
}
function carve(m, x, y, w, h, t = FLOOR) { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) m[idx(i, j)] = t; }
function genRooms(m) {
  const rooms = [];
  for (let t = 0; t < 400 && rooms.length < 14; t++) {
    const w = ri(5, 12), h = ri(4, 8), x = ri(2, W - w - 2), y = ri(2, H - h - 2);
    if (rooms.some(r => x <= r.x + r.w + 1 && x + w + 1 >= r.x && y <= r.y + r.h + 1 && y + h + 1 >= r.y)) continue;
    rooms.push({ x, y, w, h, cx: x + (w >> 1), cy: y + (h >> 1) }); carve(m, x, y, w, h);
  }
  rooms.sort((a, b) => a.cx - b.cx || a.cy - b.cy);
  const hl = (a, b, y) => { for (let x = Math.min(a, b); x <= Math.max(a, b); x++) m[idx(x, y)] = FLOOR; };
  const vl = (a, b, x) => { for (let y = Math.min(a, b); y <= Math.max(a, b); y++) m[idx(x, y)] = FLOOR; };
  const conn = (a, b) => { if (R() < .5) { hl(a.cx, b.cx, a.cy); vl(a.cy, b.cy, b.cx); } else { vl(a.cy, b.cy, a.cx); hl(a.cx, b.cx, b.cy); } };
  for (let i = 1; i < rooms.length; i++) conn(rooms[i - 1], rooms[i]);
  for (let k = 0; k < 3; k++) conn(pick(rooms), pick(rooms));
  // pillars in big rooms
  for (const r of rooms) if (r.w >= 9 && r.h >= 6) for (let x = r.x + 2; x < r.x + r.w - 2; x += 3) { m[idx(x, r.y + 1)] = WALL; m[idx(x, r.y + r.h - 2)] = WALL; }
  return { x: rooms[0].cx, y: rooms[0].cy };
}
function genCave(m) {
  for (let tries = 0; ; tries++) {
    const g = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) g[idx(x, y)] = (x < 2 || y < 2 || x >= W - 2 || y >= H - 2 || R() < 0.46) ? WALL : FLOOR;
    for (let it = 0; it < 5; it++) {
      const n = new Uint8Array(W * H);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        if (x < 2 || y < 2 || x >= W - 2 || y >= H - 2) { n[idx(x, y)] = WALL; continue; }
        let c = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (g[idx(x + dx, y + dy)] === WALL) c++;
        n[idx(x, y)] = c >= 5 ? WALL : FLOOR;
      }
      g.set(n);
    }
    const reg = new Int32Array(W * H).fill(-1); let best = -1, bestSize = 0, id = 0;
    for (let i = 0; i < W * H; i++) {
      if (g[i] !== FLOOR || reg[i] >= 0) continue;
      let size = 0; const st = [i]; reg[i] = id;
      while (st.length) {
        const j = st.pop(); size++; const x = j % W, y = j / W | 0;
        for (let d = 0; d < 4; d++) { const k = idx(x + DIRS[d][0], y + DIRS[d][1]); if (g[k] === FLOOR && reg[k] < 0) { reg[k] = id; st.push(k); } }
      }
      if (size > bestSize) { bestSize = size; best = id; } id++;
    }
    if (bestSize < W * H * 0.33 && tries < 30) continue;
    for (let i = 0; i < W * H; i++) m[i] = (g[i] === FLOOR && reg[i] === best) ? FLOOR : WALL;
    for (let x = 2; x < W - 2; x++) for (let y = 2; y < H - 2; y++) if (m[idx(x, y)] === FLOOR) return { x, y };
  }
}
function genArena(m) {
  const cx = W >> 1, cy = (H >> 1) - 3, rx = 17, ry = 10;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const v = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
    if (v <= 1 + (hash(x, y) - .5) * .25) m[idx(x, y)] = FLOOR;
  }
  for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; m[idx(Math.round(cx + Math.cos(a) * 10), Math.round(cy + Math.sin(a) * 6))] = WALL; }
  for (let y = cy + ry - 2; y <= cy + ry + 6; y++) m[idx(cx, y)] = FLOOR;
  carve(m, cx - 3, cy + ry + 5, 7, 4);
  return { x: cx, y: cy + ry + 7 };
}

const BOX = { 0: '■', 1: '║', 4: '║', 5: '║', 2: '═', 8: '═', 10: '═', 3: '╚', 6: '╔', 12: '╗', 9: '╝', 7: '╠', 14: '╦', 13: '╣', 11: '╩', 15: '╬' };
function computeWalls(Lv) {
  const m = Lv.map, ws = Lv.ws;
  const nearOpen = (x, y) => { for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const nx = x + dx, ny = y + dy; if (inb(nx, ny) && m[idx(nx, ny)] !== WALL) return true; } return false; };
  const boxy = i => ws.box || Lv.box[i];
  const edge = (x, y) => inb(x, y) && m[idx(x, y)] === WALL && nearOpen(x, y) && boxy(idx(x, y));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = idx(x, y);
    Lv.floorCh[i] = ws.fl[Math.floor(hash(x, y) * ws.fl.length)];
    if (m[i] !== WALL || !nearOpen(x, y)) { Lv.wallCh[i] = null; continue; }
    const hv = hash(x + 999, y);
    if (boxy(i)) {
      const k = (edge(x, y - 1) ? 1 : 0) | (edge(x + 1, y) ? 2 : 0) | (edge(x, y + 1) ? 4 : 0) | (edge(x - 1, y) ? 8 : 0);
      Lv.wallCh[i] = BOX[k];
      const cols = ws.box ? ws.cols : ['#9a7448', '#7a5634'];
      Lv.wallCol[i] = hex(cols[hv < .3 ? 1 : 0]);
    } else {
      Lv.wallCh[i] = ws.ch[Math.floor(hv * ws.ch.length)];
      const c = hex(ws.cols[Math.floor(hash(y, x) * ws.cols.length)]), v = .75 + hash(y * 3, x) * .5;
      Lv.wallCol[i] = [c[0] * v, c[1] * v, c[2] * v];
    }
  }
}
function newLevelObj(depth) {
  const def = DEPTHS[depth];
  const Lv = { depth, def, map: new Uint8Array(W * H), seen: new Uint8Array(W * H), box: new Uint8Array(W * H), wallCh: new Array(W * H), wallCol: new Array(W * H), floorCh: new Array(W * H), tint: new Array(W * H).fill(null), deco: new Array(W * H).fill(null),
    lights: [], wisps: [], enemies: [], items: [], traps: [], clouds: [], npcs: [], objects: [], up: null, down: null };
  Lv.ws = WALLSETS[def.town ? 'town' : def.walls]; Lv.floorCol = hex(Lv.ws.floor);
  Lv.ambient = def.town ? [.2, .17, .24] : def.walls === 'church' ? [.05, .05, .06] : [0, 0, 0];
  if (def.town) genTown(Lv); else genDungeon(Lv);
  return Lv;
}
function randomFloor(Lv, d, minD, maxD = 9999) {
  for (let t = 0; t < 6000; t++) {
    const x = ri(1, W - 2), y = ri(1, H - 2), i = idx(x, y);
    if (Lv.map[i] === FLOOR && (!d || (d[i] >= minD && d[i] <= maxD)) && !Lv.enemies.some(e => e.x === x && e.y === y)) return { x, y };
  }
  return null;
}
function nearFree(Lv, x, y) {
  for (let r = 1; r < 6; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const nx = x + dx, ny = y + dy; if (!inb(nx, ny)) continue; const t = Lv.map[idx(nx, ny)];
    if ((t === FLOOR || t === LIQUID) && !Lv.enemies.some(e => e.x === nx && e.y === ny) && !Lv.npcs.some(n => n.x === nx && n.y === ny) && !Lv.objects.some(o => o.x === nx && o.y === ny)) return { x: nx, y: ny };
  }
  return { x, y };
}

function genTown(Lv) {
  const m = Lv.map, cx = 36, cy = 22;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = ((x - cx) / 31) ** 2 + ((y - cy) / 18) ** 2;
    m[idx(x, y)] = v < 1 - hash(x, y) * .12 ? FLOOR : WALL;
  }
  // road
  for (let x = 6; x < 66; x++) for (let y = 21; y <= 23; y++) if (m[idx(x, y)] === FLOOR || x > 8) { m[idx(x, y)] = FLOOR; Lv.tint[idx(x, y)] = hex('#9a8460'); Lv.floorCh[idx(x, y)] = '.'; }
  // canal with bridge
  for (let y = 3; y < H - 3; y++) for (let x = 27; x <= 28; x++) if (m[idx(x, y)] === FLOOR) m[idx(x, y)] = (y >= 21 && y <= 23) ? FLOOR : DEEP;
  const house = (x, y, w, h, dx, dy) => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
      const k = idx(i, j), edgeT = i === x || j === y || i === x + w - 1 || j === y + h - 1;
      m[k] = edgeT ? WALL : FLOOR; if (edgeT) Lv.box[k] = 1; else Lv.tint[k] = hex('#8a6a48');
    }
    m[idx(dx, dy)] = FLOOR; Lv.box[idx(dx, dy)] = 0; Lv.tint[idx(dx, dy)] = hex('#8a6a48');
  };
  house(10, 11, 10, 7, 14, 17); house(40, 8, 9, 6, 44, 13); house(42, 28, 12, 7, 47, 28); house(12, 28, 9, 6, 15, 28);
  // sinkhole
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (dx * dx + dy * dy <= 5) m[idx(60 + dx, 22 + dy)] = LIQUID;
  m[idx(60, 22)] = DOWN; Lv.down = { x: 60, y: 22 };
  computeWalls(Lv);
  for (let y = 21; y <= 23; y++) for (let x = 6; x < 66; x++) if (m[idx(x, y)] === FLOOR) Lv.floorCh[idx(x, y)] = (x === 27 || x === 28) ? '═' : '.';
  for (let i = 0; i < W * H; i++) if (Lv.tint[i] && m[i] === FLOOR && Lv.floorCh[i] !== '═' && Lv.floorCh[i] !== '.') Lv.floorCh[i] = '·';
  // campfire, lanterns, waypoint
  Lv.deco[idx(36, 19)] = { ch: '▲', col: hex('#ff9a3a') };
  Lv.lights.push({ x: 36.5, y: 19.5, r: 7, col: hex('#ffa04a'), int: 1.3, fire: 1, ph: 0 });
  for (const [x, y] of [[13, 18], [43, 14], [48, 27], [16, 27], [26, 20], [29, 24]]) { Lv.lights.push({ x: x + .5, y: y + .5, r: 4, col: hex('#ffc070'), int: .9, ph: R() * 9 }); Lv.deco[idx(x, y)] = { ch: '¡', col: hex('#ffcf7a') }; }
  Lv.objects.push({ kind: 'waypoint', x: 21, y: 25, ch: 'Π', col: '#b8c8d8', name: 'Hunebed Stone' });
  Lv.lights.push({ x: 21.5, y: 25.5, r: 3, col: hex('#8ab8ff'), int: .8, ph: 1 });
  Lv.npcs.push({ id: 'smid', name: 'Smid Harm', x: 16, y: 19, face: 1 }, { id: 'aaltje', name: 'Moeder Aaltje', x: 45, y: 15, face: -1 }, { id: 'wubbe', name: 'Burgemeester Wubbe', x: 38, y: 21, face: -1 });
  Lv.start = { x: 36, y: 24 }; Lv.portalSpot = { x: 33, y: 19 };
  for (let k = 0; k < 4; k++) { const p = randomFloor(Lv, null, 0); if (p) Lv.wisps.push({ x: p.x + .5, y: p.y + .5, vx: 0, vy: 0, next: 0, ph: R() * 9 }); }
}

function genDungeon(Lv) {
  const m = Lv.map, def = Lv.def, depth = Lv.depth;
  const start = def.gen === 'cave' ? genCave(m) : def.gen === 'rooms' ? genRooms(m) : genArena(m);
  const d = bfs(m, start.x, start.y, 999);
  m[idx(start.x, start.y)] = UP; Lv.up = { x: start.x, y: start.y };
  if (!def.boss) { let best = 0, bi = 0; for (let i = 0; i < W * H; i++) if (d[i] > best) { best = d[i]; bi = i; } m[bi] = DOWN; Lv.down = { x: bi % W, y: bi / W | 0 }; }
  for (let k = 0; k < def.pools; k++) {
    const p = randomFloor(Lv, d, 6); if (!p) continue; const r = ri(1, 3);
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const x = p.x + dx, y = p.y + dy; if (!inb(x, y)) continue; const i = idx(x, y);
      if (m[i] === FLOOR && d[i] > 2 && dx * dx + dy * dy <= r * r + 1 && hash(x * 3, y * 7) < .85) m[i] = LIQUID;
    }
  }
  computeWalls(Lv);
  const church = def.walls === 'church';
  const nl = def.boss ? 10 : 8;
  for (let k = 0; k < nl; k++) {
    const p = randomFloor(Lv, d, 3); if (!p) continue;
    const col = hex(church ? pick(['#ffc070', '#ffb050']) : pick(['#7dffb0', '#c9a7ff', '#ffb35c']));
    Lv.deco[idx(p.x, p.y)] = { ch: church ? '¡' : pick(['♠', '†', '¥']), col };
    Lv.lights.push({ x: p.x + .5, y: p.y + .5, r: church ? 4 : 3.5, col, int: .9, ph: R() * 9, fire: church ? 1 : 0 });
  }
  for (let k = 0; k < (church ? 3 : 7); k++) { const p = randomFloor(Lv, d, 4); if (p) Lv.wisps.push({ x: p.x + .5, y: p.y + .5, vx: 0, vy: 0, next: 0, ph: R() * 9 }); }
  // monsters
  if (def.boss) {
    const b = spawnEnemy(Lv, 'boss', W >> 1, (H >> 1) - 6); b.awake = false;
    for (let k = 0; k < 6; k++) { const p = randomFloor(Lv, d, 8); if (p) spawnEnemy(Lv, pick(['drowned', 'veenlijk']), p.x, p.y); }
  } else {
    const n = 14 + depth * 4;
    for (let k = 0; k < n; k++) {
      const p = randomFloor(Lv, d, 8); if (!p) continue;
      const id = pick(def.foes), champ = R() < .06 + depth * .015;
      const e = spawnEnemy(Lv, id, p.x, p.y, champ ? { champ: 1 } : null);
      if (ENEMIES[id].pack && !champ) for (let q = 0; q < ENEMIES[id].pack; q++) { const f = nearFree(Lv, p.x, p.y); spawnEnemy(Lv, id, f.x, f.y); }
      if (champ) for (let q = 0; q < 2; q++) { const f = nearFree(Lv, e.x, e.y); spawnEnemy(Lv, id, f.x, f.y); }
    }
    // one named unique per floor
    const up = randomFloor(Lv, d, 22);
    if (up) spawnEnemy(Lv, pick(def.foes.filter(f => f !== 'rat')), up.x, up.y, { unique: `${pick(UNIQUE_FIRST)} ${pick(UNIQUE_LAST)}` });
    // quests
    if (depth === 2 && P.quests.miller.step === 0) {
      const p = randomFloor(Lv, d, 26) || randomFloor(Lv, d, 15);
      if (p) { spawnEnemy(Lv, 'drowned', p.x, p.y, { unique: 'Molenaar Hendrik', affix: ['vamp', 'fast'], quest: 'miller' }); for (let q = 0; q < 4; q++) { const f = nearFree(Lv, p.x, p.y); spawnEnemy(Lv, 'drowned', f.x, f.y); } }
    }
    if (depth === 3 && P.quests.moonwort.step === 0) {
      const p = randomFloor(Lv, d, 24) || randomFloor(Lv, d, 12);
      if (p) {
        Lv.items.push({ x: p.x, y: p.y, kind: 'quest', name: 'Moonwort' });
        Lv.lights.push({ x: p.x + .5, y: p.y + .5, r: 4, col: hex('#c6ff6a'), int: 1, ph: 0 });
        const f = nearFree(Lv, p.x + 2, p.y); spawnEnemy(Lv, 'kobold', f.x, f.y, { champ: 1 });
        for (let q = 0; q < 4; q++) { const g = nearFree(Lv, p.x, p.y); spawnEnemy(Lv, 'kobold', g.x, g.y); }
      }
    }
    for (let k = 0; k < 2; k++) { const p = randomFloor(Lv, d, 4); if (p) Lv.items.push({ x: p.x, y: p.y, kind: 'potion' }); }
    const p = randomFloor(Lv, d, 10); if (p) Lv.items.push({ x: p.x, y: p.y, kind: 'item', item: makeItem(depth, { minRar: 1 }) });
  }
}

// ---------- lighting ----------
function computeLOS() {
  los.fill(0); const px = P.x + .5, py = P.y + .5, m = L.map;
  for (let a = 0; a < 420; a++) {
    const ang = a / 420 * Math.PI * 2, dx = Math.cos(ang) * .33, dy = Math.sin(ang) * .33; let x = px, y = py;
    for (let s = 0; s < LOSR * 3; s++) {
      const tx = Math.floor(x), ty = Math.floor(y); if (!inb(tx, ty)) break;
      const i = idx(tx, ty); los[i] = 1; if (m[i] === WALL) break;
      x += dx; y += dy;
    }
  }
}
function lineClear(x0, y0, x1, y1) {
  const m = L.map;
  let dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1, err = dx + dy;
  for (;;) {
    if (x0 === x1 && y0 === y1) return true;
    const e2 = 2 * err; if (e2 >= dy) { err += dy; x0 += sx; } if (e2 <= dx) { err += dx; y0 += sy; }
    if (x0 === x1 && y0 === y1) return true;
    if (m[idx(x0, y0)] === WALL) return false;
  }
}
function allLights() {
  const out = [], t = now / 1000;
  for (const l of L.lights) out.push({ x: l.x, y: l.y, r: l.r, col: l.col, int: l.int * (l.fire ? .85 + Math.sin(t * 11 + l.ph) * .08 + R() * .1 : .9 + Math.sin(t * 2 + l.ph) * .1) });
  for (const w of L.wisps) out.push({ x: w.x, y: w.y, r: 4.5, col: hex('#a8ffcf'), int: .9 + Math.sin(t * 3 + w.ph) * .15 });
  for (const p of projectiles) if (p.lr) out.push({ x: p.x, y: p.y, r: p.lr, col: p.col, int: 1 });
  for (const a of allies) out.push({ x: a.x, y: a.y, r: 3.5, col: hex('#7dd8ff'), int: 1 });
  for (const g of L.items) if (g.kind === 'item' && g.item.rar >= 2) out.push({ x: g.x + .5, y: g.y + .5, r: g.item.rar === 3 ? 3.5 : 2.2, col: hex(RARITY[g.item.rar].col), int: .8 + Math.sin(t * 4) * .2 });
  for (const s of [L.down, L.up]) if (s) out.push({ x: s.x + .5, y: s.y + .5, r: 3, col: hex('#ffcf7a'), int: .7 + Math.sin(t * 3) * .3 });
  for (const o of L.objects) if (o.kind === 'portal' || o.kind === 'exit') out.push({ x: o.x + .5, y: o.y + .5, r: 4.5, col: hex('#8a9aff'), int: 1.1 + Math.sin(t * 5) * .2 });
  for (const c of L.clouds) out.push({ x: c.x, y: c.y, r: c.r + 1, col: hex(c.col), int: .5 });
  for (const e of L.enemies) if (e.boss) out.push({ x: e.rx + .5, y: e.ry + .5, r: 5, col: hex(e.def.col), int: .8 });
  if (P.stats.powers.wisp) out.push({ x: P.rx + .5 + Math.cos(t * 3) * 1.6, y: P.ry + .5 + Math.sin(t * 3) * 1.6, r: 3, col: hex('#a8ffcf'), int: .9 });
  for (const f of flashes) { const k = 1 - (now - f.t) / f.dur; if (k > 0) out.push({ x: f.x, y: f.y, r: f.r, col: f.col, int: f.int * k }); }
  flashes = flashes.filter(f => now - f.t < f.dur);
  return out;
}
function computeLight(vx0, vy0, vx1, vy1) {
  light.fill(0); vis.fill(0);
  const fl = 1 + (Math.sin(now / 90) * .5 + R() - .5) * .12;
  const tr = 7 * fl, tc = [1.2, .82, .45], am = L.ambient, px = P.rx + .5, py = P.ry + .5;
  for (let y = vy0; y <= vy1; y++) for (let x = vx0; x <= vx1; x++) {
    const i = idx(x, y); if (!los[i]) continue;
    const d = Math.hypot(x + .5 - px, y + .5 - py); let f = Math.max(0, 1 - d / tr); f = Math.min(1.3, f * 1.5);
    const k = i * 3; light[k] = tc[0] * f + am[0]; light[k + 1] = tc[1] * f + am[1]; light[k + 2] = tc[2] * f + am[2];
  }
  for (const Lt of allLights()) {
    const r = Lt.r, lx = Math.floor(Lt.x), ly = Math.floor(Lt.y);
    if (lx + r < vx0 || lx - r > vx1 || ly + r < vy0 || ly - r > vy1 || !inb(lx, ly)) continue;
    const R0 = Math.ceil(r);
    for (let dy = -R0; dy <= R0; dy++) for (let dx = -R0; dx <= R0; dx++) {
      const x = lx + dx, y = ly + dy; if (x < vx0 || y < vy0 || x > vx1 || y > vy1) continue;
      const i = idx(x, y); if (!los[i]) continue;
      const d = Math.hypot(x + .5 - Lt.x, y + .5 - Lt.y); if (d > r || !lineClear(lx, ly, x, y)) continue;
      const f = Math.pow(1 - d / r, 1.4) * Lt.int * 1.3, k = i * 3;
      light[k] += Lt.col[0] * f; light[k + 1] += Lt.col[1] * f; light[k + 2] += Lt.col[2] * f;
    }
  }
  for (let y = vy0; y <= vy1; y++) for (let x = vx0; x <= vx1; x++) {
    const i = idx(x, y), k = i * 3;
    if (los[i] && light[k] + light[k + 1] + light[k + 2] > 0.09) { vis[i] = 1; L.seen[i] = 1; }
  }
}
const lightAt = (x, y) => { const k = idx(clamp(x, 0, W - 1), clamp(y, 0, H - 1)) * 3; return clamp((light[k] + light[k + 1] + light[k + 2]) / 2.2, .45, 1.15); };

// ---------- items ----------
function makeItem(il, o = {}) {
  let slot = o.slot || pick(['weapon', 'weapon', 'weapon', 'helm', 'helm', 'armor', 'armor', 'boots', 'boots', 'amulet', 'ring', 'ring']);
  const r = R(); let rar = r < 0.02 + il * 0.008 ? 3 : r < 0.16 ? 2 : r < 0.5 ? 1 : 0; rar = Math.max(rar, o.minRar || 0);
  let leg = null;
  if (rar === 3) { leg = pick(LEGENDARIES); slot = leg.slot; }
  const stats = {}, baseLines = []; let wtype = null, spd = 0, base;
  if (slot === 'weapon') {
    wtype = o.wtype || (R() < .7 && P ? CLASSES[P.cls].wtype : pick(['spade', 'staff', 'bow']));
    const T = ITEMS.weapon.types[wtype]; base = T.bases[clamp(Math.floor(il / 1.3) + ri(-1, 0), 0, T.bases.length - 1)];
    stats.wMin = Math.round(2 + il * 2.2 + ri(0, 2)); stats.wMax = stats.wMin + 3 + Math.round(il * 2.4) + ri(0, 3); spd = T.spd;
    baseLines.push(`${stats.wMin}–${stats.wMax} damage`, `${(1000 / spd).toFixed(1)} attacks/s`);
  } else {
    const T = ITEMS[slot]; base = T.bases[clamp(Math.floor(il / 1.6) + ri(-1, 0), 0, T.bases.length - 1)];
    if (slot === 'armor') stats.armor = 4 + il * 4 + ri(0, 3);
    if (slot === 'helm') stats.armor = 2 + il * 2 + ri(0, 2);
    if (slot === 'boots') stats.armor = 1 + il * 2 + ri(0, 1);
    if (slot === 'amulet') stats.spi = 2 + il + ri(0, 2);
    if (slot === 'ring') stats.crit = 2 + ri(0, 2);
    for (const k in stats) baseLines.push(AFFIX[k].label(stats[k]));
  }
  const pool = Object.keys(AFFIX).filter(k => !(slot !== 'weapon' && k === 'lifesteal' && R() < .5));
  const n = [0, 1, ri(2, 3), 3][rar], aff = [];
  while (aff.length < n && pool.length) {
    const k = pool.splice(Math.floor(R() * pool.length), 1)[0];
    const v = Math.max(1, Math.round(AFFIX[k].roll(il) * (.6 + R() * .5) * (rar === 3 ? 1.4 : 1)));
    aff.push([k, v]); stats[k] = (stats[k] || 0) + v;
  }
  let name = base;
  if (rar === 1) { const k = aff[0][0]; name = R() < .5 ? AFFIX[k].names[0] + ' ' + base : base + ' ' + AFFIX[k].names[1]; }
  if (rar === 2) name = pick(RARE_WORDS[0]) + ' ' + pick(RARE_WORDS[1]);
  if (rar === 3) name = leg.name;
  const it = { slot, base, name, rar, stats, aff, il, baseLines, wtype, spd, req: Math.max(1, il * 2 - 1), power: leg ? leg.power : null, powerDesc: leg ? leg.desc : null };
  it.value = Math.round((6 + il * 7) * (1 + rar * 1.6) * (.8 + R() * .4));
  return it;
}
const itemGlyph = it => it.slot === 'weapon' ? ITEMS.weapon.types[it.wtype].ch : ITEMS[it.slot].ch;
const canEquip = it => P.lvl >= it.req && (it.slot !== 'weapon' || it.wtype === CLASSES[P.cls].wtype);

// ---------- player stats ----------
function computeStats(eq, buffs) {
  const c = CLASSES[P.cls];
  const s = { str: P.attrs.str, dex: P.attrs.dex, spi: P.attrs.spi, dmgPct: 0, maxHp: 0, maxMp: 0, crit: 0, atkSpd: 0, lifesteal: 0, armor: 0, mpRegen: 0, powers: {} };
  for (const sl of SLOTS) { const it = eq[sl]; if (!it) continue; for (const k in it.stats) if (k !== 'wMin' && k !== 'wMax') s[k] = (s[k] || 0) + it.stats[k]; if (it.power) s.powers[it.power] = 1; }
  for (const b of buffs) for (const k in b.stats) s[k] = (s[k] || 0) + b.stats[k];
  const w = eq.weapon, main = s[c.main];
  const wMin = w ? w.stats.wMin : 1, wMax = w ? w.stats.wMax : 3;
  const f = (1 + main / 100) * (1 + s.dmgPct / 100);
  s.dmgMin = Math.max(1, Math.round(wMin * f)); s.dmgMax = Math.max(s.dmgMin + 1, Math.round(wMax * f));
  s.hpMax = Math.round(40 + s.str * 2 + P.lvl * 8 + s.maxHp);
  s.mpMax = Math.round(25 + s.spi * 1.5 + P.lvl * 2 + s.maxMp);
  s.critC = Math.min(60, Math.round((5 + s.dex * .15 + s.crit) * 10) / 10);
  s.atkMs = (w ? w.spd : 450) / (1 + (s.atkSpd + s.dex * .1) / 100);
  s.regen = 2 + s.spi * .05 + s.mpRegen;
  s.armorTot = Math.round(s.armor + s.str * .2);
  s.dodge = Math.min(25, s.dex * .1);
  s.moveMs = 125 / (s.powers.swift ? 1.2 : 1);
  return s;
}
function calcStats() { P.stats = computeStats(P.eq, P.buffs); P.hp = Math.min(P.hp, P.stats.hpMax); P.mp = Math.min(P.mp, P.stats.mpMax); }
const xpNeed = l => Math.round(40 * Math.pow(l, 1.7));

function newCharacter(cls, name) {
  const c = CLASSES[cls];
  P = { name, cls, x: 0, y: 0, rx: 0, ry: 0, face: 1, lvl: 1, xp: 0, attrs: { ...c.attrs }, attrPts: 0, skillPts: 0, skills: { [c.skills[0]]: 1 },
    hp: 1, mp: 1, gold: 30, potions: 4, scrolls: 1, eq: {}, bag: new Array(24).fill(null), maxDepth: 0,
    quests: { main: { step: 0 }, miller: { step: -1 }, moonwort: { step: -1 } }, questItems: [], kills: 0, deaths: 0, won: false };
  initRuntime();
  const w = makeItem(1, { slot: 'weapon', wtype: c.wtype }); w.rar = 0; w.aff = []; w.name = w.base; w.stats = { wMin: 2, wMax: 6 }; w.baseLines = ['2–6 damage', `${(1000 / w.spd).toFixed(1)} attacks/s`]; w.req = 1; w.power = null;
  const a = { slot: 'armor', base: 'Wool Smock', name: 'Wool Smock', rar: 0, stats: { armor: 3 }, aff: [], il: 1, baseLines: ['+3 armor'], req: 1, value: 5 };
  P.eq.weapon = w; P.eq.armor = a;
  calcStats(); P.hp = P.stats.hpMax; P.mp = P.stats.mpMax;
}
function initRuntime() {
  Object.assign(P, { nextMove: 0, nextAtk: 0, cd: {}, buffs: [], anim: null, flash: 0, poison: null, hot: null, dead: false, leap: null });
  if (!P.stats) P.stats = { powers: {} };
}

// ---------- save ----------
function save() {
  if (!P) return;
  try {
    const keep = ['name', 'cls', 'lvl', 'xp', 'attrs', 'attrPts', 'skillPts', 'skills', 'gold', 'potions', 'scrolls', 'eq', 'bag', 'maxDepth', 'quests', 'questItems', 'kills', 'deaths', 'won'];
    const o = {}; for (const k of keep) o[k] = P[k];
    localStorage.setItem(SAVE_KEY, JSON.stringify(o));
  } catch (e) { /* storage unavailable */ }
}
function loadSave() { try { const s = localStorage.getItem(SAVE_KEY); return s ? JSON.parse(s) : null; } catch (e) { return null; } }

// ---------- enemies ----------
function spawnEnemy(Lv, id, x, y, o = {}) {
  o = o || {};
  const def = ENEMIES[id], depth = Lv.depth;
  const sc = def.boss ? 1 : 1 + .45 * (depth - 1), dc = def.boss ? 1 : 1 + .3 * (depth - 1);
  const unique = !!o.unique, champ = !!o.champ;
  const hm = unique ? 4 : champ ? 2.5 : 1, dm = unique ? 1.5 : champ ? 1.35 : 1;
  const e = { id, def, name: o.unique || def.name, x, y, rx: x, ry: y, face: -1, alive: true,
    maxHp: Math.round(def.hp * sc * hm), dmg: [Math.round(def.dmg[0] * dc * dm), Math.round(def.dmg[1] * dc * dm)],
    moveMs: def.moveMs, atkMs: def.atkMs, xp: Math.round(def.xp * (1 + .4 * (depth - 1)) * (unique ? 6 : champ ? 3 : 1)),
    awake: false, nextAct: 0, flash: 0, champ, unique, boss: !!def.boss, quest: o.quest || null, affix: o.affix || [], anim: null,
    stun: 0, slow: 0, root: 0, windup: null, nextSlam: 0, nextRing: 0, nextSummon: 0, nextBlink: 0, phase2: false };
  if ((champ || unique) && !o.affix) { const ks = Object.keys(CHAMP); e.affix = [pick(ks)]; if (unique) { let k2 = pick(ks); while (k2 === e.affix[0]) k2 = pick(ks); e.affix.push(k2); } }
  if (champ && !unique) e.name = CHAMP[e.affix[0]].name + ' ' + def.name;
  if (e.affix.includes('fast')) { e.moveMs *= .65; e.atkMs *= .8; }
  e.hp = e.maxHp; Lv.enemies.push(e); return e;
}
const enemyAt = (x, y) => { for (const e of L.enemies) if (e.x === x && e.y === y) return e; return null; };
const npcAt = (x, y) => L.npcs.find(n => n.x === x && n.y === y);
const walkable = (x, y) => inb(x, y) && passT(L.map[idx(x, y)]) && !npcAt(x, y);
const diagOK = (x0, y0, x1, y1) => !(x1 !== x0 && y1 !== y0) || (walkable(x1, y0) && walkable(x0, y1));
const sees = e => vis[idx(e.x, e.y)];

// ---------- effects ----------
function float(x, y, text, col, big) { floats.push({ x: x + .5, y: y - .3, text, col, t: now, big }); }
function burst(x, y, col, n, chs, spd = 5) { const c = typeof col === 'string' ? hex(col) : col; for (let k = 0; k < n; k++) { const a = R() * Math.PI * 2, s = spd * (.4 + R() * .8); particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, t: now, life: 300 + R() * 350, ch: pick(chs), col: c, drag: 3 }); } }
function log(text, col) { msgs.push({ text, col, t: performance.now() }); if (msgs.length > 6) msgs.shift(); $('#log').innerHTML = msgs.map(m => `<div style="color:${m.col || '#ccc'}">${esc(m.text)}</div>`).join(''); }
function later(ms, fn) { pending.push({ t: now + ms, fn }); }

// ---------- combat ----------
function rollHit(mult) { const s = P.stats; let d = (s.dmgMin + R() * (s.dmgMax - s.dmgMin)) * mult; const crit = R() * 100 < s.critC; if (crit) d *= 1.75; return { d: Math.max(1, Math.round(d)), crit }; }
function hitEnemy(e, mult, o = {}) { if (!e.alive) return; const { d, crit } = rollHit(mult); damageEnemy(e, d, crit, o); }
function damageEnemy(e, d, crit, o = {}) {
  if (!e.alive) return;
  e.hp -= d; e.flash = now + 110; e.awake = true; ebarE = e; ebarT = now;
  float(e.x, e.y - (e.boss ? 2 : 1), d + (crit ? '!' : ''), crit ? '#ffd84a' : o.dot ? '#9aff7a' : '#ffffff', crit);
  if (!o.dot) burst(e.rx + .5, e.ry + .2, hex(e.def.col), crit ? 10 : 5, ['·', ',', "'", '*']);
  if (crit) shake = Math.max(shake, 5);
  if (!o.dot && P.stats.lifesteal) P.hp = Math.min(P.stats.hpMax, P.hp + d * P.stats.lifesteal / 100);
  if (o.stun && !e.boss) e.stun = now + o.stun;
  if (o.slow || (P.stats.powers.chill && !o.dot)) e.slow = now + (o.slow || 1500);
  if (o.root && !e.boss) e.root = now + o.root;
  if (!e.boss && !o.dot && (o.knock || (crit && o.melee))) {
    const dx = Math.sign(e.x - P.x), dy = Math.sign(e.y - P.y), nx = e.x + dx, ny = e.y + dy;
    if (walkable(nx, ny) && !enemyAt(nx, ny) && diagOK(e.x, e.y, nx, ny) && !(nx === P.x && ny === P.y)) { e.x = nx; e.y = ny; e.nextAct = Math.max(e.nextAct, now + 250); }
  }
  if (e.hp <= 0) killEnemy(e);
}
function dropAt(x, y, g) {
  for (const [dx, dy] of [[0, 0], ...DIRS]) { const nx = x + dx, ny = y + dy; if (walkable(nx, ny) && L.map[idx(nx, ny)] !== DOWN && L.map[idx(nx, ny)] !== UP && !L.items.some(i => i.x === nx && i.y === ny)) { g.x = nx; g.y = ny; L.items.push(g); return; } }
  g.x = x; g.y = y; L.items.push(g);
}
function killEnemy(e) {
  e.alive = false; L.enemies.splice(L.enemies.indexOf(e), 1); P.kills++;
  burst(e.rx + .5, e.ry + .3, hex(e.def.col), e.boss ? 60 : 14, ['%', ',', "'", '~', '*', '.'], e.boss ? 9 : 5);
  gainXp(e.xp);
  if (P.stats.powers.rage) P.hp = Math.min(P.stats.hpMax, P.hp + P.stats.hpMax * .04);
  if (e.affix.includes('explode')) telegraph(e.x + .5, e.y + .5, 1.8, 800, () => { if (Math.hypot(P.x - e.x, P.y - e.y) <= 1.9) hurtPlayer(e.dmg[1] * 1.3, `${e.name}'s blast`); burst(e.x + .5, e.y + .5, '#ffa040', 24, ['*', '#', '%'], 7); shake = 7; });
  if (e.def.deathCloud) L.clouds.push({ x: e.x + .5, y: e.y + .5, r: 1.6, until: now + 3500, owner: 'e', dmg: e.dmg[0] * .6, col: '#8aff6a', next: now + 400 });
  const il = L.depth;
  if (e.boss) {
    shake = 16; flashes.push({ x: e.x + .5, y: e.y + .5, r: 12, col: hex(e.def.col), int: 2, t: now, dur: 1600 });
    dropAt(e.x, e.y, { kind: 'item', item: makeItem(il, { minRar: 3 }) }); dropAt(e.x, e.y, { kind: 'item', item: makeItem(il, { minRar: 2 }) }); dropAt(e.x, e.y, { kind: 'item', item: makeItem(il, { minRar: 2 }) });
    dropAt(e.x, e.y, { kind: 'gold', amount: 400 });
    log('De Veenkoning sinks back into the peat. The moor exhales.', '#c6ff6a');
    if (P.quests.main.step < 2) P.quests.main.step = 2;
    const f = nearFree(L, e.x, e.y + 2); L.objects.push({ kind: 'exit', x: f.x, y: f.y, ch: '◎', col: '#8a9aff', name: 'Path home' });
    save(); return;
  }
  if (e.quest === 'miller') { P.quests.miller.step = 1; log('Molenaar Hendrik is at rest. Tell Burgemeester Wubbe.', '#c6ff6a'); }
  if (R() < .55 || e.champ || e.unique) dropAt(e.x, e.y, { kind: 'gold', amount: Math.round(ri(2, 6) * il * (e.unique ? 6 : e.champ ? 3 : 1)) });
  if (e.unique) { dropAt(e.x, e.y, { kind: 'item', item: makeItem(il, { minRar: 2 }) }); dropAt(e.x, e.y, { kind: 'item', item: makeItem(il, { minRar: 1 }) }); }
  else if (e.champ) dropAt(e.x, e.y, { kind: 'item', item: makeItem(il, { minRar: 1 }) });
  else if (R() < .17) dropAt(e.x, e.y, { kind: 'item', item: makeItem(il) });
  if (R() < .08) dropAt(e.x, e.y, { kind: 'potion' });
  if (R() < .03) dropAt(e.x, e.y, { kind: 'scroll' });
}
function gainXp(v) {
  P.xp += v;
  while (P.xp >= xpNeed(P.lvl)) {
    P.xp -= xpNeed(P.lvl); P.lvl++; P.attrPts += 3; P.skillPts++;
    calcStats(); P.hp = P.stats.hpMax; P.mp = P.stats.mpMax;
    float(P.x, P.y - 2, 'LEVEL UP', '#ffcf7a', true); burst(P.x + .5, P.y + .5, '#ffcf7a', 30, ['+', '*', '·'], 7);
    flashes.push({ x: P.x + .5, y: P.y + .5, r: 7, col: hex('#ffcf7a'), int: 1.2, t: now, dur: 700 });
    log(`Level ${P.lvl}! +3 attribute points, +1 skill point.`, '#ffcf7a'); save();
  }
}
function hurtPlayer(raw, src, o = {}) {
  if (state !== 'play' || P.dead || panel) return 0;
  if (R() * 100 < P.stats.dodge) { float(P.x, P.y - 2, 'dodge', '#c8e07a'); return 0; }
  const d = Math.max(1, Math.round(raw * 60 / (60 + P.stats.armorTot)));
  P.hp -= d; P.flash = now + 140; shake = Math.max(shake, 4);
  float(P.x, P.y - 1, '-' + d, '#ff5a5a'); burst(P.x + .5, P.y + .2, [1, .3, .3], 5, ['·', "'", ',']);
  if (o.e) {
    if (o.e.affix.includes('vamp')) o.e.hp = Math.min(o.e.maxHp, o.e.hp + d * .6);
    if (o.e.affix.includes('poison')) P.poison = { dps: raw * .25, until: now + 3000 };
    if (o.melee && P.stats.powers.thorns) damageEnemy(o.e, Math.round(d * .4), false, { dot: true });
  }
  if (o.slow) P.slowUntil = now + o.slow;
  if (P.hp <= 0) die(src);
  return d;
}
function telegraph(x, y, r, ms, fn) { const t = { x, y, r, t0: now, until: now + ms }; L.telegraphs = L.telegraphs || []; L.telegraphs.push(t); later(ms, () => { L.telegraphs = (L.telegraphs || []).filter(q => q !== t); fn(); }); }

// ---------- player actions ----------
function setFace(dx) { if (dx) P.face = dx > 0 ? 1 : -1; }
function basicAttack(e) {
  if (now < P.nextAtk) return true;
  const c = CLASSES[P.cls];
  if (c.ranged) {
    if (Math.hypot(e.x - P.x, e.y - P.y) > 8 || !lineClear(P.x, P.y, e.x, e.y)) return false;
    P.nextAtk = now + P.stats.atkMs; P.anim = { k: 'attack', t: now }; setFace(e.x - P.x);
    fireProj(e.x + .5, e.y + .5, { mult: 1, speed: 20, ch: '-', col: '#e8e8d0', dirGlyph: 1, lr: 0 });
    return true;
  }
  if (cheb(P.x, P.y, e.x, e.y) !== 1 || !diagOK(P.x, P.y, e.x, e.y)) return false;
  P.nextAtk = now + P.stats.atkMs; P.anim = { k: 'attack', t: now }; setFace(e.x - P.x);
  hitEnemy(e, c.wtype === 'staff' ? .8 : 1, { melee: true });
  return true;
}
function fireProj(tx, ty, o) {
  const sx = P.x + .5, sy = P.y + .3;
  const n = o.n || 1, spread = o.spread || 0, base = Math.atan2(ty - sy, tx - sx);
  for (let k = 0; k < n; k++) {
    const a = base + (n > 1 ? (k / (n - 1) - .5) * spread : 0);
    projectiles.push({ x: sx, y: sy, vx: Math.cos(a) * o.speed, vy: Math.sin(a) * o.speed, owner: 'p', mult: o.mult, ch: o.ch, col: hex(o.col), life: 1400, lr: o.lr === undefined ? 2.5 : o.lr, pierce: o.pierce || 0, hit: [], homing: o.homing, dirGlyph: o.dirGlyph, opts: o.opts || {} });
  }
}
function nearestEnemy(maxD = 12, needLOS = true) {
  let best = null, bd = 1e9;
  for (const e of L.enemies) { if (!sees(e)) continue; const d = Math.hypot(e.x - P.x, e.y - P.y); if (d < bd && d <= maxD && (!needLOS || lineClear(P.x, P.y, e.x, e.y))) { bd = d; best = e; } }
  return best;
}
function hoverEnemy() {
  if (mouse.touch || now - mouse.t > 4000) return null;
  return enemyAtScreen(mouse.sx, mouse.sy);
}
function aim() {
  const he = hoverEnemy(); if (he) return { x: he.x + .5, y: he.y + .5, e: he };
  if (!mouse.touch && now - mouse.t < 4000) { const t = screenTile(mouse.sx, mouse.sy); const ne = nearestEnemy(3.5); return { x: t.x + .5, y: t.y + .5, e: ne && Math.hypot(ne.x - t.x, ne.y - t.y) < 2 ? ne : null }; }
  const e = nearestEnemy(); if (e) return { x: e.x + .5, y: e.y + .5, e };
  return { x: P.x + .5 + P.face * 4, y: P.y + .5, e: null };
}
function useSkill(slotI) {
  if (state !== 'play' || P.dead || panel) return;
  const id = CLASSES[P.cls].skills[slotI], sk = SKILLS[id], rank = P.skills[id] || 0;
  if (!rank) { float(P.x, P.y - 2, P.lvl < sk.lvl ? `needs level ${sk.lvl}` : 'learn it first (K)', '#aaa'); return; }
  if (now < (P.cd[id] || 0)) return;
  const cost = Math.round(sk.cost * (P.stats.powers.cheap ? .7 : 1));
  if (P.mp < cost) { if (!floats.some(f => f.warn)) { float(P.x, P.y - 2, 'not enough spirit', '#6fd6a0'); floats[floats.length - 1].warn = 1; } return; }
  const a = aim(), mult = (sk.mult || 0) + (sk.per || 0) * (rank - 1), col = hex(sk.col);
  let ok = true;
  switch (sk.kind) {
    case 'strike': {
      let e = a.e && cheb(a.e.x, a.e.y, P.x, P.y) === 1 && diagOK(P.x, P.y, a.e.x, a.e.y) ? a.e : null;
      if (!e) e = L.enemies.find(q => cheb(q.x, q.y, P.x, P.y) === 1 && diagOK(P.x, P.y, q.x, q.y));
      if (!e) { const t = a.e || nearestEnemy(8); if (t) target = { e: t, skill: slotI }; return; }
      setFace(e.x - P.x); P.anim = { k: 'attack', t: now };
      hitEnemy(e, mult, { melee: true, stun: sk.stun, knock: true }); shake = Math.max(shake, 3);
      burst(e.rx + .5, e.ry + .5, col, 10, ['▼', '*', '·']);
      break;
    }
    case 'aoe': {
      P.anim = { k: 'attack', t: now }; shake = Math.max(shake, 4);
      for (let k = 0; k < 32; k++) { const ang = k / 32 * Math.PI * 2; particles.push({ x: P.x + .5, y: P.y + .5, vx: Math.cos(ang) * 8, vy: Math.sin(ang) * 8, t: now, life: 320, ch: ['/', '—', '\\', '|'][k % 4], col, drag: 2, glow: 1 }); }
      flashes.push({ x: P.x + .5, y: P.y + .5, r: 5, col, int: 1.2, t: now, dur: 350 });
      for (const e of L.enemies.slice()) if (Math.hypot(e.x - P.x, e.y - P.y) <= sk.r && lineClear(P.x, P.y, e.x, e.y)) hitEnemy(e, mult, { knock: sk.knock });
      break;
    }
    case 'leap': {
      let tx = Math.floor(a.x), ty = Math.floor(a.y);
      const d = Math.hypot(tx - P.x, ty - P.y);
      if (d > sk.range) { tx = Math.round(P.x + (tx - P.x) / d * sk.range); ty = Math.round(P.y + (ty - P.y) / d * sk.range); }
      let land = null;
      for (let r = 0; r < 3 && !land; r++) for (const [dx, dy] of [[0, 0], ...DIRS]) { const x = tx + dx * r, y = ty + dy * r; if (walkable(x, y) && !enemyAt(x, y) && lineClear(P.x, P.y, x, y)) { land = { x, y }; break; } }
      if (!land) { ok = false; break; }
      setFace(land.x - P.x); P.leap = { t: now, dur: 280 }; P.anim = { k: 'cast', t: now };
      P.x = land.x; P.y = land.y; afterMove(false);
      later(260, () => {
        shake = 9; flashes.push({ x: P.x + .5, y: P.y + .5, r: 5, col, int: 1.4, t: now, dur: 450 });
        burst(P.x + .5, P.y + .6, col, 30, ['▓', '▒', '░', '.', ','], 7);
        for (const e of L.enemies.slice()) if (Math.hypot(e.x - P.x, e.y - P.y) <= sk.r) hitEnemy(e, mult, { slow: sk.slow });
      });
      break;
    }
    case 'buff': P.buffs = P.buffs.filter(b => b.id !== id); P.buffs.push({ id, until: now + sk.dur, stats: sk.stats(rank) }); calcStats(); P.anim = { k: 'cast', t: now };
      burst(P.x + .5, P.y, col, 18, ['▣', '+', '·']); float(P.x, P.y - 2, sk.name + '!', sk.col); break;
    case 'proj': P.anim = { k: sk.n > 1 ? 'attack' : 'cast', t: now }; setFace(a.x - P.x - .5);
      fireProj(a.x, a.y, { mult, speed: sk.speed, n: sk.n, spread: sk.spread, ch: sk.ch, col: sk.col, homing: sk.homing, pierce: sk.pierce, dirGlyph: sk.ch === '═' || sk.ch === '-', lr: sk.homing ? 3.5 : 2 }); break;
    case 'cloud': {
      let tx = a.x, ty = a.y; const d = Math.hypot(tx - P.x - .5, ty - P.y - .5); if (d > 9) { tx = P.x + .5 + (tx - P.x - .5) / d * 9; ty = P.y + .5 + (ty - P.y - .5) / d * 9; }
      if (!lineClear(P.x, P.y, Math.floor(tx), Math.floor(ty)) || !inb(Math.floor(tx), Math.floor(ty)) || L.map[idx(Math.floor(tx), Math.floor(ty))] === WALL) { ok = false; break; }
      P.anim = { k: 'cast', t: now }; setFace(tx - P.x - .5);
      L.clouds.push({ x: tx, y: ty, r: sk.r, until: now + sk.dur, owner: 'p', mult, col: sk.col, next: now + 300 });
      burst(tx, ty, col, 20, ['≈', '~', '°'], 4); break;
    }
    case 'summon': {
      while (allies.length >= sk.max) allies.shift();
      allies.push({ x: P.x + .5, y: P.y - .5, until: now + sk.dur, next: now + 500, mult, ph: R() * 6 });
      P.anim = { k: 'cast', t: now }; burst(P.x + .5, P.y - .5, col, 16, ['♦', '·', '*']); break;
    }
    case 'heal': P.hot = { per: P.stats.hpMax * (sk.pct + sk.per * (rank - 1)) / (sk.dur / 1000), until: now + sk.dur }; P.anim = { k: 'cast', t: now };
      burst(P.x + .5, P.y, col, 16, ['♥', '+', '·']); break;
    case 'trap': {
      const mine = L.traps.filter(t => t.armed); if (mine.length >= sk.max) mine[0].armed = false;
      if (L.traps.some(t => t.x === P.x && t.y === P.y && t.armed)) { ok = false; break; }
      L.traps.push({ x: P.x, y: P.y, armed: true, mult, root: sk.root, t: now }); P.anim = { k: 'cast', t: now }; float(P.x, P.y - 2, 'trap set', sk.col); break;
    }
    case 'dash': {
      const e = nearestEnemy(10, false); let dx = e ? Math.sign(P.x - e.x) : -P.face, dy = e ? Math.sign(P.y - e.y) : 0; if (!dx && !dy) dx = -P.face;
      let nx = P.x, ny = P.y;
      for (let s = 0; s < sk.dist; s++) { const tx = nx + dx, ty = ny + dy; if (!walkable(tx, ty) || enemyAt(tx, ty) || !diagOK(nx, ny, tx, ty)) break; nx = tx; ny = ty; }
      if (nx === P.x && ny === P.y) { ok = false; break; }
      L.clouds.push({ x: P.x + .5, y: P.y + .5, r: sk.r, until: now + 2500, owner: 'p', mult: 0, slow: (sk.slow + 300 * (rank - 1)), col: '#9a9a8a', next: now });
      burst(P.x + .5, P.y + .5, '#9a9a8a', 20, ['░', '▒', '·'], 3);
      P.leap = { t: now, dur: 220 }; setFace(-dx || P.face); P.x = nx; P.y = ny; afterMove(false); break;
    }
  }
  if (!ok) { float(P.x, P.y - 2, 'no room', '#aaa'); return; }
  P.mp -= cost;
  P.cd[id] = now + (P.stats.powers.echo && R() < .2 ? 0 : sk.cd);
}
function usePotion() {
  if (state !== 'play' || P.dead || panel || P.potions <= 0 || P.hp >= P.stats.hpMax || now < (P.cd.potion || 0)) return;
  P.potions--; const h = Math.round(P.stats.hpMax * .4); P.hp = Math.min(P.stats.hpMax, P.hp + h); P.cd.potion = now + 800;
  float(P.x, P.y - 1, '+' + h, '#7dff9b'); burst(P.x + .5, P.y, [1, .4, .5], 12, ['+', '·']);
}
function useScroll() {
  if (state !== 'play' || P.dead || panel) return;
  if (L.depth === 0) { float(P.x, P.y - 2, 'you are home already', '#aaa'); return; }
  if (P.scrolls <= 0) { float(P.x, P.y - 2, 'no Turfvuur scrolls', '#aaa'); return; }
  P.scrolls--;
  L.objects = L.objects.filter(o => o.kind !== 'portal');
  const f = nearFree(L, P.x, P.y);
  L.objects.push({ kind: 'portal', x: f.x, y: f.y, ch: '◎', col: '#8a9aff', name: 'Turfvuur portal' });
  P.portal = { depth: L.depth, x: f.x, y: f.y };
  burst(f.x + .5, f.y + .5, '#8a9aff', 24, ['*', '°', '·'], 5);
  later(500, () => goLevel(0, 'portal'));
}

// ---------- movement ----------
function tryStep(dx, dy) {
  if (now < P.nextMove) return true;
  let nx = P.x + dx, ny = P.y + dy;
  const e = enemyAt(nx, ny);
  if (e && diagOK(P.x, P.y, nx, ny)) { basicAttack(e); return true; }
  if (dx && dy && !diagOK(P.x, P.y, nx, ny)) {
    if (walkable(P.x + dx, P.y) && !enemyAt(P.x + dx, P.y)) ny = P.y;
    else if (walkable(P.x, P.y + dy) && !enemyAt(P.x, P.y + dy)) nx = P.x;
    else return false;
  }
  if (!walkable(nx, ny) || enemyAt(nx, ny)) return false;
  setFace(nx - P.x);
  const diag = nx !== P.x && ny !== P.y;
  P.x = nx; P.y = ny;
  const wet = L.map[idx(nx, ny)] === LIQUID;
  P.nextMove = now + P.stats.moveMs * (wet ? 1.6 : 1) * (diag ? 1.25 : 1) * (now < (P.slowUntil || 0) ? 1.6 : 1);
  if (wet && R() < .5) particles.push({ x: nx + .5, y: ny + .7, vx: (R() - .5) * 2, vy: -1, t: now, life: 400, ch: '~', col: hex('#3f8f86'), drag: 2 });
  afterMove(true);
  return true;
}
function afterMove(triggers) {
  computeLOS(); pdist = bfs(L.map, P.x, P.y, 30);
  pickup();
  if (!triggers) return;
  const t = L.map[idx(P.x, P.y)];
  if (t === DOWN) goLevel(L.depth + 1, 'down');
  else if (t === UP) goLevel(L.depth - 1, 'up');
}
function stepToward(tx, ty, adjacentOK) {
  if (now < P.nextMove) return true;
  if (adjacentOK && cheb(P.x, P.y, tx, ty) <= 1) return true;
  const m = L.map;
  const d = bfs(m, tx, ty, 50); const bd0 = d[idx(P.x, P.y)];
  if (bd0 < 0) {
    // target not reachable (e.g. NPC tile): head to best neighbour
    let best = null, bd = 1e9;
    for (const [dx, dy] of DIRS) { const nx = P.x + dx, ny = P.y + dy; if (!walkable(nx, ny) || enemyAt(nx, ny) || !diagOK(P.x, P.y, nx, ny)) continue; const h = Math.hypot(nx - tx, ny - ty); if (h < bd && h < Math.hypot(P.x - tx, P.y - ty)) { bd = h; best = [dx, dy]; } }
    return best ? tryStep(best[0], best[1]) : false;
  }
  let best = null, bd = bd0;
  for (const [dx, dy] of DIRS) {
    const nx = P.x + dx, ny = P.y + dy; if (!inb(nx, ny)) continue; const j = idx(nx, ny);
    if (d[j] < 0 || d[j] >= bd || !diagOK(P.x, P.y, nx, ny) || npcAt(nx, ny)) continue;
    if (enemyAt(nx, ny) && !(nx === tx && ny === ty)) continue;
    bd = d[j]; best = [dx, dy];
  }
  if (!best) return true;
  return tryStep(best[0], best[1]);
}
function pickup() {
  for (let k = L.items.length - 1; k >= 0; k--) {
    const g = L.items[k]; if (g.x !== P.x || g.y !== P.y) continue;
    if (g.kind === 'gold') { P.gold += g.amount; float(P.x, P.y - 1, `+${g.amount}$`, '#e8c15a'); }
    else if (g.kind === 'potion') { if (P.potions >= 10) continue; P.potions++; log('Picked up Jenever.', '#ff8fa3'); }
    else if (g.kind === 'scroll') { if (P.scrolls >= 10) continue; P.scrolls++; log('Picked up a Turfvuur scroll.', '#8a9aff'); }
    else if (g.kind === 'quest') { P.questItems.push('moonwort'); P.quests.moonwort.step = 1; log('You picked the Moonwort. Bring it to Moeder Aaltje.', '#c6ff6a'); burst(P.x + .5, P.y, '#c6ff6a', 20, ['*', '·', '+']); L.lights = L.lights.filter(l => !(Math.floor(l.x) === g.x && Math.floor(l.y) === g.y)); }
    else {
      const slot = P.bag.indexOf(null);
      if (slot < 0) { if (!floats.some(f => f.warn)) { float(P.x, P.y - 2, 'bag full', '#ff8a8a'); floats[floats.length - 1].warn = 1; } continue; }
      P.bag[slot] = g.item; log(`Picked up ${g.item.name}`, RARITY[g.item.rar].col);
      if (g.item.rar === 3) { shake = 6; burst(P.x + .5, P.y + .5, hex(RARITY[3].col), 26, ['*', '+', '✦']); }
    }
    L.items.splice(k, 1);
  }
}

// ---------- levels ----------
function goLevel(depth, arrive) {
  if (state === 'travel') return;
  state = 'travel'; $('#fade').classList.add('on'); target = null;
  setTimeout(() => {
    if (!levels[depth]) levels[depth] = newLevelObj(depth);
    L = levels[depth]; projectiles = []; particles = []; floats = []; pending = []; L.telegraphs = [];
    let at;
    if (arrive === 'down') at = nearFree(L, L.up.x, L.up.y);
    else if (arrive === 'up') at = L.depth === 0 ? nearFree(L, L.down.x - 3, L.down.y) : nearFree(L, L.down.x, L.down.y);
    else if (arrive === 'waypoint') at = nearFree(L, L.up.x, L.up.y);
    else if (arrive === 'portal') {
      if (depth === 0) { at = nearFree(L, L.portalSpot.x, L.portalSpot.y); L.objects = L.objects.filter(o => o.kind !== 'portal'); if (P.portal) L.objects.push({ kind: 'portal', x: L.portalSpot.x, y: L.portalSpot.y, ch: '◎', col: '#8a9aff', name: `Portal to ${DEPTHS[P.portal.depth].name}` }); }
      else { at = nearFree(L, P.portal.x, P.portal.y); L.objects = L.objects.filter(o => o.kind !== 'portal'); levels[0].objects = levels[0].objects.filter(o => o.kind !== 'portal'); P.portal = null; }
    } else at = L.start ? { ...L.start } : nearFree(L, L.up.x, L.up.y);
    P.x = P.rx = at.x; P.y = P.ry = at.y;
    for (const a of allies) { a.x = P.x + .5; a.y = P.y - .5; }
    camX = P.x + .5 - innerWidth / cs / 2; camY = P.y - innerHeight / cs / 2;
    if (depth > P.maxDepth) P.maxDepth = depth;
    if (depth >= 5 && P.quests.main.step < 1) P.quests.main.step = 1;
    if (depth === 0) { townVisits++; P.hp = Math.max(P.hp, Math.round(P.stats.hpMax * .5)); }
    computeLOS(); pdist = bfs(L.map, P.x, P.y, 30);
    log(DEPTHS[depth].name, '#ffcf7a');
    if (DEPTHS[depth].boss && L.enemies.some(e => e.boss)) log('The water here is warm. Something is breathing under it.', '#ff7a6a');
    save();
    state = 'play'; $('#fade').classList.remove('on');
  }, 320);
}
function die(src) {
  P.dead = true; P.deaths++; state = 'dead';
  burst(P.x + .5, P.y, hex(CLASSES[P.cls].col), 40, ['%', '*', ',', '~'], 6);
  setTimeout(() => {
    const lost = Math.floor(P.gold * .2);
    overlay(`<h1>Drowned</h1><p class="sub">${esc(P.name)} was taken by ${esc(src || 'the moor')} in ${esc(DEPTHS[L.depth].name)}.</p>
      <p>The villagers pull you out of the peat at dawn. You lose ${lost}$ to the moor.</p><div class="row"><button data-o="respawn">Wake in Zwartveen</button></div>`);
    P._lost = lost;
  }, 1300);
}
function respawn() {
  P.gold -= P._lost || 0; P.dead = false; P.poison = null; P.hot = null; P.buffs = []; calcStats();
  P.hp = P.stats.hpMax; P.mp = P.stats.mpMax; hideOverlay(); state = 'play'; goLevel(0, 'start');
}

// ---------- update ----------
function keyDir() {
  let dx = 0, dy = 0;
  if (keys.has('ArrowLeft') || keys.has('KeyA')) dx--; if (keys.has('ArrowRight') || keys.has('KeyD')) dx++;
  if (keys.has('ArrowUp') || keys.has('KeyW')) dy--; if (keys.has('ArrowDown') || keys.has('KeyS')) dy++;
  return [dx, dy];
}
function interact(t) {
  if (t.npc) openDialog(t.npc.id);
  else if (t.obj) {
    if (t.obj.kind === 'waypoint') openWaypoint();
    else if (t.obj.kind === 'portal') { if (L.depth === 0 && P.portal) goLevel(P.portal.depth, 'portal'); else if (L.depth > 0) goLevel(0, 'portal'); }
    else if (t.obj.kind === 'exit') goLevel(0, 'start');
  }
}
function nearbyInteractable() {
  const n = L.npcs.find(q => cheb(q.x, q.y, P.x, P.y) <= 1); if (n) return { npc: n };
  const o = L.objects.find(q => cheb(q.x, q.y, P.x, P.y) <= 1); if (o) return { obj: o };
  return null;
}
function updatePlayer(dt) {
  const s = P.stats;
  P.mp = Math.min(s.mpMax, P.mp + s.regen * dt / 1000);
  if (L.depth === 0) P.hp = Math.min(s.hpMax, P.hp + s.hpMax * .03 * dt / 1000);
  if (P.hot) { if (now > P.hot.until) P.hot = null; else P.hp = Math.min(s.hpMax, P.hp + P.hot.per * dt / 1000); }
  if (P.poison) { if (now > P.poison.until) P.poison = null; else { P.hp -= P.poison.dps * dt / 1000; if (P.hp <= 0) die('poison'); } }
  if (P.buffs.length && P.buffs.some(b => now > b.until)) { P.buffs = P.buffs.filter(b => now <= b.until); calcStats(); }
  if (P.dead) return;
  // wisp power: orbiting burn
  if (s.powers.wisp && now > (P.wispNext || 0)) { P.wispNext = now + 500; const wx = P.rx + .5 + Math.cos(now / 333) * 1.6, wy = P.ry + .5 + Math.sin(now / 333) * 1.6; for (const e of L.enemies.slice()) if (Math.hypot(e.x + .5 - wx, e.y + .5 - wy) < 1.2) hitEnemy(e, .35, { dot: true }); }
  const [dx, dy] = keyDir();
  if (dx || dy) { target = null; tryStep(dx, dy); return; }
  if (keys.has('Space')) { const e = nearestEnemy(CLASSES[P.cls].ranged ? 8 : 12); if (e) target = { e }; }
  if (!target) return;
  if (target.e) {
    const e = target.e; if (!e.alive || !L.enemies.includes(e)) { target = null; return; }
    if (target.skill !== undefined) {
      if (cheb(e.x, e.y, P.x, P.y) === 1 && diagOK(P.x, P.y, e.x, e.y)) { const sI = target.skill; target = { e }; useSkill(sI); return; }
      if (!stepToward(e.x, e.y)) target = null; return;
    }
    if (!basicAttack(e)) { if (!stepToward(e.x, e.y)) target = null; }
    else if (!mouse.down && !keys.has('Space') && !e.alive) target = null;
  } else if (target.npc || target.obj) {
    const o = target.npc || target.obj;
    if (cheb(o.x, o.y, P.x, P.y) <= 1) { const t = target; target = null; interact(t); return; }
    if (!stepToward(o.x, o.y, true)) target = null;
  } else {
    if (P.x === target.x && P.y === target.y) { if (!mouse.down) target = null; return; }
    if (!stepToward(target.x, target.y)) target = null;
  }
}
function updateEnemies() {
  for (const e of L.enemies.slice()) {
    if (!e.alive) continue;
    const i = idx(e.x, e.y), d = pdist[i], cdx = P.x - e.x, cdy = P.y - e.y, ch = Math.max(Math.abs(cdx), Math.abs(cdy));
    if (!e.awake) {
      if ((vis[i] && ch <= (e.boss ? 9 : 11)) || (d >= 0 && d <= 5)) { e.awake = true; e.nextAct = now + 250 + R() * 350; if (e.boss) { log('De Veenkoning rises from the water!', '#ff7a6a'); shake = 10; } if (e.unique && !e.boss) log(`${e.name} has noticed you.`, '#e8d36a'); }
      else continue;
    }
    if (now < e.stun || now < e.nextAct || e.windup || P.dead) continue;
    const slowF = now < e.slow ? 1.6 : 1, enr = e.boss && e.phase2 ? .7 : 1;
    if (e.boss && !e.phase2 && e.hp < e.maxHp / 2) {
      e.phase2 = true; log('The Veenkoning roars. The bog rises!', '#ff7a6a'); shake = 12;
      for (let k = 0; k < 40; k++) { const x = e.x + ri(-9, 9), y = e.y + ri(-6, 6); if (inb(x, y) && L.map[idx(x, y)] === FLOOR && hash(x, y) < .6) L.map[idx(x, y)] = LIQUID; }
    }
    if (e.boss) {
      if (now > e.nextRing) {
        e.nextRing = now + 4200 * enr; const n = e.phase2 ? 16 : 10, off = R();
        for (let k = 0; k < n; k++) { const a = (k + off) / n * Math.PI * 2; projectiles.push({ x: e.x + .5, y: e.y + .5, vx: Math.cos(a) * 7, vy: Math.sin(a) * 7, owner: 'e', dmg: ri(e.dmg[0], e.dmg[1]) * .55, ch: '*', col: hex('#c6ff6a'), life: 2600, lr: 2, src: e.name, hit: [] }); }
        flashes.push({ x: e.x + .5, y: e.y + .5, r: 6, col: hex('#c6ff6a'), int: 1.2, t: now, dur: 500 });
      }
      if (now > e.nextSummon && L.enemies.length < 18) {
        e.nextSummon = now + (e.phase2 ? 6000 : 9000); let c = 0;
        for (const [dx, dy] of DIRS) { const x = e.x + dx * 2, y = e.y + dy * 2; if (c < 3 && walkable(x, y) && !enemyAt(x, y) && !(x === P.x && y === P.y)) { const m = spawnEnemy(L, 'drowned', x, y); m.awake = true; m.nextAct = now + 700; burst(x + .5, y + .5, '#3f8f86', 10, ['~', '≈']); c++; } }
        if (c) log('The Veenkoning calls up the drowned.', '#ff9b6b');
      }
    }
    if (e.def.slam && ch <= Math.ceil(e.def.slam.r) && now > e.nextSlam && lineClear(e.x, e.y, P.x, P.y)) {
      const sl = e.def.slam; e.nextSlam = now + sl.every * enr; e.windup = true; e.anim = { k: 'attack', t: now + sl.windup - 150 };
      telegraph(e.x + .5, e.y + .5, sl.r, sl.windup * slowF, () => {
        e.windup = null; if (!e.alive) return;
        shake = 10; burst(e.x + .5, e.y + .5, '#b4b09a', 26, ['▓', '▒', '.', ','], 7);
        if (Math.hypot(P.x - e.x, P.y - e.y) <= sl.r + .3) hurtPlayer(e.dmg[1] * 1.6, e.name, { e, stunned: true });
        e.nextAct = now + 500;
      });
      continue;
    }
    if (e.def.blink && now > e.nextBlink && vis[i] && ch >= 3 && ch <= 10) {
      e.nextBlink = now + 5000 + R() * 2000;
      const f = nearFree(L, P.x + ri(-1, 1), P.y + ri(-1, 1));
      if (cheb(f.x, f.y, P.x, P.y) <= 2) { burst(e.x + .5, e.y + .5, '#9a6aca', 12, ['░', '·']); e.x = e.rx = f.x; e.y = e.ry = f.y; burst(e.x + .5, e.y + .5, '#9a6aca', 12, ['░', '·']); e.nextAct = now + 400; continue; }
    }
    const rg = e.def.ranged;
    if (rg && vis[i] && ch >= 2 && ch <= rg.range && lineClear(e.x, e.y, P.x, P.y)) {
      const l = Math.hypot(cdx, cdy);
      projectiles.push({ x: e.x + .5, y: e.y + .3, vx: cdx / l * rg.speed, vy: cdy / l * rg.speed, owner: 'e', dmg: ri(e.dmg[0], e.dmg[1]), ch: rg.ch, col: hex(rg.col), life: 1600, lr: 2, src: e.name, slow: rg.slow, hit: [], from: e });
      e.anim = { k: 'attack', t: now }; e.face = cdx >= 0 ? 1 : -1;
      e.nextAct = now + e.atkMs * enr * slowF * (0.9 + R() * .3); continue;
    }
    if (ch === 1 && diagOK(e.x, e.y, P.x, P.y)) {
      e.anim = { k: 'attack', t: now }; e.face = cdx >= 0 ? 1 : -1;
      hurtPlayer(ri(e.dmg[0], e.dmg[1]), e.name, { e, melee: true });
      e.nextAct = now + e.atkMs * enr * slowF; continue;
    }
    if (now < e.root) { e.nextAct = now + 200; continue; }
    let best = null, bd = d < 0 ? 999 : d;
    for (const [dx, dy] of DIRS) {
      const nx = e.x + dx, ny = e.y + dy; if (!inb(nx, ny)) continue; const j = idx(nx, ny);
      if (!passT(L.map[j]) || pdist[j] < 0 || !diagOK(e.x, e.y, nx, ny) || enemyAt(nx, ny) || (nx === P.x && ny === P.y)) continue;
      if (pdist[j] < bd || (pdist[j] === bd && best && R() < .3)) { bd = pdist[j]; best = [nx, ny]; }
    }
    if (!best && d < 0) { const [dx, dy] = pick(DIRS); if (walkable(e.x + dx, e.y + dy) && !enemyAt(e.x + dx, e.y + dy) && diagOK(e.x, e.y, e.x + dx, e.y + dy)) best = [e.x + dx, e.y + dy]; }
    if (best) { if (best[0] !== e.x) e.face = best[0] > e.x ? 1 : -1; e.x = best[0]; e.y = best[1]; checkTrap(e); }
    e.nextAct = now + e.moveMs * (L.map[idx(e.x, e.y)] === LIQUID ? 1.5 : 1) * enr * slowF * (0.85 + R() * .3);
  }
}
function checkTrap(e) {
  const t = L.traps.find(q => q.armed && q.x === e.x && q.y === e.y); if (!t) return;
  t.armed = false; t.sprung = now; hitEnemy(e, t.mult, { root: t.root }); shake = Math.max(shake, 4); burst(e.x + .5, e.y + .5, '#c8c8c0', 14, ['ж', '*', '·']);
}
function updateProjectiles(dt) {
  for (let k = projectiles.length - 1; k >= 0; k--) {
    const p = projectiles[k]; p.life -= dt; let dead = p.life <= 0;
    if (p.homing) {
      let best = null, bd = 9; for (const e of L.enemies) { if (!sees(e)) continue; const d = Math.hypot(e.x + .5 - p.x, e.y + .5 - p.y); if (d < bd) { bd = d; best = e; } }
      if (best) { const sp = Math.hypot(p.vx, p.vy), a = Math.atan2(best.y + .5 - p.y, best.x + .5 - p.x), cur = Math.atan2(p.vy, p.vx); let da = a - cur; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI; const na = cur + clamp(da, -dt * .009, dt * .009); p.vx = Math.cos(na) * sp; p.vy = Math.sin(na) * sp; }
    }
    const steps = Math.max(1, Math.ceil(Math.hypot(p.vx, p.vy) * dt / 1000 / 0.4));
    for (let s = 0; s < steps && !dead; s++) {
      p.x += p.vx * dt / 1000 / steps; p.y += p.vy * dt / 1000 / steps;
      const tx = Math.floor(p.x), ty = Math.floor(p.y);
      if (!inb(tx, ty) || L.map[idx(tx, ty)] === WALL) { burst(p.x - p.vx * .02, p.y - p.vy * .02, p.col, 5, ['·', "'"]); dead = true; break; }
      if (p.owner === 'p') {
        const e = enemyAt(tx, ty);
        if (e && !p.hit.includes(e)) { p.hit.push(e); hitEnemy(e, p.mult, p.opts); if (p.pierce > 0) p.pierce--; else dead = true; }
      } else if (tx === P.x && ty === P.y) { hurtPlayer(p.dmg, p.src, { slow: p.slow, e: p.from }); burst(p.x, p.y, p.col, 6, ['*', '·']); dead = true; }
    }
    if (p.owner === 'p' && R() < .5) particles.push({ x: p.x, y: p.y, vx: (R() - .5), vy: (R() - .5), t: now, life: 220, ch: '·', col: p.col, drag: 1 });
    if (dead) projectiles.splice(k, 1);
  }
}
function updateWorld(dt) {
  for (const w of L.wisps) {
    if (now > w.next) { const a = R() * Math.PI * 2, s = .6 + R() * .8; w.vx = Math.cos(a) * s; w.vy = Math.sin(a) * s; w.next = now + 1500 + R() * 2500; }
    const dx = P.x + .5 - w.x, dy = P.y + .5 - w.y, d = Math.hypot(dx, dy);
    if (d < 7 && d > 2.5) { w.vx += dx / d * .02 * dt / 16; w.vy += dy / d * .02 * dt / 16; }
    const nx = w.x + w.vx * dt / 1000, ny = w.y + w.vy * dt / 1000;
    if (inb(Math.floor(nx), Math.floor(w.y)) && L.map[idx(Math.floor(nx), Math.floor(w.y))] !== WALL) w.x = nx; else w.vx *= -1;
    if (inb(Math.floor(w.x), Math.floor(ny)) && L.map[idx(Math.floor(w.x), Math.floor(ny))] !== WALL) w.y = ny; else w.vy *= -1;
  }
  for (let k = L.clouds.length - 1; k >= 0; k--) {
    const c = L.clouds[k]; if (now > c.until) { L.clouds.splice(k, 1); continue; }
    if (now < c.next) continue; c.next = now + 500;
    if (c.owner === 'p') { for (const e of L.enemies.slice()) if (Math.hypot(e.x + .5 - c.x, e.y + .5 - c.y) <= c.r) { if (c.mult) hitEnemy(e, c.mult * .5, { dot: true }); if (c.slow) e.slow = now + c.slow; } }
    else if (Math.hypot(P.x + .5 - c.x, P.y + .5 - c.y) <= c.r) hurtPlayer(c.dmg, 'bog gas');
  }
  for (let k = allies.length - 1; k >= 0; k--) {
    const a = allies[k]; if (now > a.until) { burst(a.x, a.y, '#7dd8ff', 10, ['·', '*']); allies.splice(k, 1); continue; }
    const ang = now / 900 + a.ph, tx = P.rx + .5 + Math.cos(ang) * 1.6, ty = P.ry + .2 + Math.sin(ang) * 1.2;
    a.x += (tx - a.x) * Math.min(1, dt * .006); a.y += (ty - a.y) * Math.min(1, dt * .006);
    if (now > a.next) {
      let best = null, bd = 7; for (const e of L.enemies) { if (!sees(e)) continue; const d = Math.hypot(e.x + .5 - a.x, e.y + .5 - a.y); if (d < bd && lineClear(Math.floor(a.x), Math.floor(a.y), e.x, e.y)) { bd = d; best = e; } }
      if (best) { a.next = now + 900; const l = Math.hypot(best.x + .5 - a.x, best.y + .5 - a.y); projectiles.push({ x: a.x, y: a.y, vx: (best.x + .5 - a.x) / l * 14, vy: (best.y + .5 - a.y) / l * 14, owner: 'p', mult: a.mult, ch: '•', col: hex('#7dd8ff'), life: 900, lr: 1.5, pierce: 0, hit: [], opts: {} }); }
    }
  }
}
function spawnAmbient(dt) {
  if (R() > (L.depth === 0 ? 4 : 9) * dt / 1000) return;
  const x = P.x + ri(-14, 14), y = P.y + ri(-9, 9); if (!inb(x, y)) return; const i = idx(x, y);
  if (!vis[i] || L.map[i] === WALL) return;
  particles.push({ x: x + .5, y: y + .5, vx: .4 + R() * .5, vy: (R() - .5) * .1, t: now, life: 2600, ch: pick(['~', '-', '~', '≈']), col: hex('#5f7a66'), drag: 0, dim: .4 });
}
function update(dt) {
  if (state === 'play' && !panel) {
    for (const q of pending.splice(0)) { if (now >= q.t) q.fn(); else pending.push(q); }
    updatePlayer(dt);
    if (state === 'play') { updateEnemies(); updateProjectiles(dt); updateWorld(dt); }
  }
  if (!L) return;
  spawnAmbient(dt);
  for (let k = particles.length - 1; k >= 0; k--) { const p = particles[k]; if (now - p.t > p.life) { particles.splice(k, 1); continue; } const f = Math.max(0, 1 - p.drag * dt / 1000); p.vx *= f; p.vy *= f; p.x += p.vx * dt / 1000; p.y += p.vy * dt / 1000; }
  floats = floats.filter(f => now - f.t < 900);
  const sm = Math.min(1, dt * (P.leap && now - P.leap.t < P.leap.dur ? .016 : .028));
  P.rx += (P.x - P.rx) * sm; P.ry += (P.y - P.ry) * sm;
  for (const e of L.enemies) { e.rx += (e.x - e.rx) * sm * .8; e.ry += (e.y - e.ry) * sm * .8; }
  const tcx = P.rx + .5 - innerWidth / cs / 2, tcy = P.ry - innerHeight / cs / 2 + .5;
  camX += (tcx - camX) * Math.min(1, dt * .01); camY += (tcy - camY) * Math.min(1, dt * .01);
  shake = Math.max(0, shake - dt * .03);
}

// ---------- render ----------
function glyph(ch, x, y, col, alpha = 1, glow = 0) {
  const sx = (x - camX) * cs, sy = (y - camY) * cs;
  if (sx < -cs * 2 || sy < -cs * 2 || sx > innerWidth + cs * 2 || sy > innerHeight + cs * 2) return;
  ctx.globalAlpha = alpha; ctx.fillStyle = typeof col === 'string' ? col : rgb(col);
  if (glow) { ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = cs * .6 * glow; }
  ctx.fillText(ch, sx, sy);
  if (glow) ctx.shadowBlur = 0;
  ctx.globalAlpha = 1;
}
function spriteFrame(key, anim, moving) {
  const S = SPR[key];
  if (anim && S[anim.k] && now - anim.t < 200 && now >= anim.t) return S[anim.k][0];
  if (moving && S.walk) return S.walk[Math.floor(now / 150) % S.walk.length];
  return (S.idle || S.walk)[0];
}
function spriteMetrics(key) { const S = SPR[key], fs = cs * .5 * (S.scale || 1); return { fs, sw: fs * .62, sh: fs * 1.0 }; }
function drawSprite(key, frame, x, y, face, o = {}) {
  const S = SPR[key]; if (!S._pal) { S._pal = {}; for (const k in S.pal) S._pal[k] = hex(S.pal[k]); }
  const { fs, sw, sh } = spriteMetrics(key);
  const bx = (x - camX) * cs, footY = (y - camY) * cs + cs * .42 - (o.lift || 0) * cs;
  const rows = frame.length, width = Math.max(...frame.map(r => r[0].length));
  ctx.globalAlpha = (o.alpha ?? 1) * .55; ctx.fillStyle = '#000';
  ctx.beginPath(); ctx.ellipse(bx, (y - camY) * cs + cs * .38, width * sw * .5, cs * .16, 0, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = o.alpha ?? 1;
  ctx.font = `bold ${Math.round(fs)}px ${MONO}`;
  const bob = o.bob ? Math.sin(now / 400) * fs * .04 : 0;
  if (o.glow) { ctx.shadowColor = o.glow; ctx.shadowBlur = cs * .28; }
  for (let r = 0; r < rows; r++) {
    const [chars, cols] = frame[r];
    for (let c = 0; c < chars.length; c++) {
      let ch = chars[c]; if (ch === ' ') continue;
      const ck = cols[c]; const pc = S._pal[ck] || S._pal[Object.keys(S._pal)[0]];
      if (face < 0) ch = MIRROR[ch] || ch;
      ctx.fillStyle = o.flash ? o.flash : rgb(pc, o.light || 1);
      ctx.fillText(ch, bx + (c - S.ax) * sw * face, footY - (rows - 1 - r) * sh - sh * .5 + bob);
    }
  }
  if (o.glow) ctx.shadowBlur = 0;
  ctx.globalAlpha = 1; ctx.font = FONT;
  return { top: footY - rows * sh, h: rows * sh, w: width * sw, bx };
}
function screenTile(sx, sy) { return { x: Math.floor(sx / cs + camX), y: Math.floor(sy / cs + camY) }; }
function enemyAtScreen(sx, sy) {
  let best = null;
  for (const e of L.enemies) {
    if (!sees(e)) continue;
    const S = SPR[e.def.spr], { sw, sh } = spriteMetrics(e.def.spr), fr = (S.walk || S.idle)[0];
    const w = Math.max(...fr.map(r => r[0].length)) * sw, h = fr.length * sh;
    const bx = (e.rx + .5 - camX) * cs, foot = (e.ry + .5 - camY) * cs + cs * .42;
    if (sx > bx - Math.max(w / 2, cs * .5) && sx < bx + Math.max(w / 2, cs * .5) && sy > foot - Math.max(h, cs) - 4 && sy < foot + 4) if (!best || e.ry > best.ry) best = e;
  }
  return best;
}
function render() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#050604'; ctx.fillRect(0, 0, innerWidth, innerHeight);
  if (!L || !P) return;
  ctx.translate((R() - .5) * shake, (R() - .5) * shake);
  ctx.font = FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const cols = Math.ceil(innerWidth / cs) + 2, rows = Math.ceil(innerHeight / cs) + 2;
  const vx0 = Math.max(0, Math.floor(camX) - 1), vy0 = Math.max(0, Math.floor(camY) - 1);
  const vx1 = Math.min(W - 1, vx0 + cols + 1), vy1 = Math.min(H - 1, vy0 + rows + 1);
  computeLight(vx0, vy0, vx1, vy1);
  const t = now / 1000, m = L.map;
  for (let y = vy0; y <= vy1; y++) for (let x = vx0; x <= vx1; x++) {
    const i = idx(x, y); if (!L.seen[i]) continue;
    let ch, col, bright = false; const tt = m[i];
    if (tt === WALL) { ch = L.wallCh[i]; if (!ch) continue; col = L.wallCol[i]; }
    else if (tt === LIQUID || tt === DEEP) { const s = ['≈', '~', '≈']; ch = s[Math.floor(hash(x, y) * 2 + t * .8 + x * .25) % 3]; col = tt === DEEP ? hex('#2a6a8a') : hex('#3f8f86'); }
    else if (tt === DOWN) { ch = '○'; col = hex('#ffcf7a'); bright = true; }
    else if (tt === UP) { ch = '▲'; col = hex('#ffcf7a'); bright = true; }
    else if (L.deco[i]) { ch = L.deco[i].ch; col = L.deco[i].col; bright = true; }
    else { ch = L.floorCh[i]; col = L.tint[i] || L.floorCol; }
    if (vis[i]) {
      const k = i * 3;
      const c = bright ? col : [col[0] * light[k] * 1.15, col[1] * light[k + 1] * 1.15, col[2] * light[k + 2] * 1.15];
      if (!bright && Math.max(c[0], c[1], c[2]) < .02) continue;
      glyph(ch, x + .5, y + .5, c, 1, bright ? .6 : 0);
    } else glyph(ch, x + .5, y + .5, col, tt === WALL ? .17 : .1);
  }
  // telegraphs
  for (const tg of L.telegraphs || []) {
    const k = (now - tg.t0) / (tg.until - tg.t0);
    ctx.fillStyle = `rgba(255,60,40,${.12 + k * .3 + Math.sin(now / 50) * .05})`;
    const R0 = Math.ceil(tg.r);
    for (let dy = -R0; dy <= R0; dy++) for (let dx = -R0; dx <= R0; dx++) { const x = Math.floor(tg.x) + dx, y = Math.floor(tg.y) + dy; if (Math.hypot(x + .5 - tg.x, y + .5 - tg.y) <= tg.r + .3 && inb(x, y) && m[idx(x, y)] !== WALL) ctx.fillRect((x - camX) * cs + 1, (y - camY) * cs + 1, cs - 2, cs - 2); }
  }
  // clouds
  for (const c of L.clouds) { const R0 = Math.ceil(c.r), cc = hex(c.col); for (let dy = -R0; dy <= R0; dy++) for (let dx = -R0; dx <= R0; dx++) { const x = Math.floor(c.x) + dx, y = Math.floor(c.y) + dy; if (!inb(x, y) || !vis[idx(x, y)] || Math.hypot(x + .5 - c.x, y + .5 - c.y) > c.r) continue; glyph(['░', '▒', '~', '░'][Math.floor(hash(x, y) * 3 + t * 2) % 4], x + .5, y + .5, cc, .35 + Math.sin(t * 3 + x) * .1); } }
  // traps
  for (const tr of L.traps) { if (!vis[idx(tr.x, tr.y)]) continue; if (tr.armed) glyph('¤', tr.x + .5, tr.y + .5, '#c8c8c0', .9); else if (now - tr.sprung < 1500) glyph('ж', tr.x + .5, tr.y + .5, '#c8c8c0', 1 - (now - tr.sprung) / 1500); }
  // items
  ctx.font = FONT;
  for (const g of L.items) {
    if (!vis[idx(g.x, g.y)]) continue;
    if (g.kind === 'gold') glyph('$', g.x + .5, g.y + .5, '#e8c15a', 1, .4);
    else if (g.kind === 'potion') glyph('!', g.x + .5, g.y + .5, '#ff4d6d', 1, .5);
    else if (g.kind === 'scroll') glyph('♨', g.x + .5, g.y + .5, '#8a9aff', 1, .5);
    else if (g.kind === 'quest') { glyph('✿', g.x + .5, g.y + .5, '#c6ff6a', 1, 1.4); }
    else {
      const it = g.item, col = RARITY[it.rar].col;
      if (it.rar === 3) for (let b = 1; b <= 4; b++) glyph('│', g.x + .5, g.y + .5 - b, col, (.5 - b * .1) * (.7 + Math.sin(t * 5 + b) * .3), 1);
      glyph(itemGlyph(it), g.x + .5, g.y + .5, col, 1, it.rar >= 2 ? 1 : it.rar ? .4 : 0);
    }
  }
  // objects
  for (const o of L.objects) {
    if (!L.seen[idx(o.x, o.y)]) continue;
    if (o.kind === 'portal' || o.kind === 'exit') { const sp = ['◎', '◉', '○', '◉'][Math.floor(t * 6) % 4]; glyph(sp, o.x + .5, o.y + .5, o.col, 1, 1.5); glyph('·', o.x + .5 + Math.cos(t * 4) * .5, o.y + .5 + Math.sin(t * 4) * .5, '#ffffff', .8); }
    else glyph(o.ch, o.x + .5, o.y + .5, o.col, vis[idx(o.x, o.y)] ? 1 : .3, .5);
  }
  // entities sorted by y
  const ents = [];
  for (const e of L.enemies) if (sees(e)) ents.push({ y: e.ry, e });
  for (const n of L.npcs) if (L.seen[idx(n.x, n.y)]) ents.push({ y: n.y, n });
  if (!P.dead) ents.push({ y: P.ry, p: 1 });
  ents.sort((a, b) => a.y - b.y);
  const hov = hoverEnemy();
  for (const en of ents) {
    if (en.p) {
      const moving = Math.abs(P.rx - P.x) + Math.abs(P.ry - P.y) > .06;
      const lift = P.leap && now - P.leap.t < P.leap.dur ? Math.sin(Math.PI * (now - P.leap.t) / P.leap.dur) * 1.3 : 0;
      drawSprite(CLASSES[P.cls].spr, spriteFrame(CLASSES[P.cls].spr, P.anim, moving), P.rx + .5, P.ry + .5, P.face, { light: lightAt(P.x, P.y) * 1.05, flash: now < P.flash ? '#ff5050' : null, bob: !moving, lift, glow: P.buffs.length ? '#ff9a5a' : null });
    } else if (en.n) {
      const n = en.n; const b = drawSprite(n.id, SPR[n.id].idle[0], n.x + .5, n.y + .5, n.face, { light: vis[idx(n.x, n.y)] ? lightAt(n.x, n.y) : .3, bob: 1 });
      ctx.font = `${Math.round(cs * .42)}px ${MONO}`; ctx.fillStyle = '#e8d8a8'; ctx.globalAlpha = .9; ctx.fillText(n.name, b.bx, b.top - cs * .2); ctx.globalAlpha = 1; ctx.font = FONT;
    } else {
      const e = en.e, moving = Math.abs(e.rx - e.x) + Math.abs(e.ry - e.y) > .06;
      const glowC = e.boss ? e.def.col : e.unique ? '#e8d36a' : e.champ ? CHAMP[e.affix[0]].col : null;
      const b = drawSprite(e.def.spr, spriteFrame(e.def.spr, e.anim, moving), e.rx + .5, e.ry + .5, e.face, { flash: now < e.flash ? (e.boss ? null : '#ffffff') : null, light: now < e.flash && e.boss ? 1.6 : lightAt(e.x, e.y), glow: glowC });
      if (now < e.stun) glyph('✶', e.rx + .5 + Math.cos(now / 120) * .3, (b.top / cs) + camY - .1, '#ffe080', .9);
      if (now < e.root) glyph('ж', e.rx + .5, e.ry + .8, '#c8c8c0', .8);
      if (e.hp < e.maxHp && !e.boss) {
        const bw = Math.max(cs * .9, b.w * .8), sx = b.bx - bw / 2, sy = b.top - 6;
        ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(sx, sy, bw, 3);
        ctx.fillStyle = e.unique ? '#e8d36a' : e.champ ? '#7ad0ff' : '#ff4d4d'; ctx.fillRect(sx, sy, bw * Math.max(0, e.hp / e.maxHp), 3);
      }
      if (e === hov) { ctx.strokeStyle = 'rgba(255,90,70,.7)'; ctx.lineWidth = 1; ctx.strokeRect(b.bx - b.w / 2 - 3, b.top - 2, b.w + 6, b.h + 6); }
    }
  }
  // allies & wisps
  for (const a of allies) { glyph('^', a.x, a.y - .45, '#ffffff', .8 + Math.sin(t * 20) * .2, 1); glyph('♦', a.x, a.y, '#7dd8ff', 1, 1.2); }
  for (const w of L.wisps) { const i = idx(Math.floor(w.x), Math.floor(w.y)); if (vis[i]) glyph('°', w.x, w.y + Math.sin(t * 3 + w.ph) * .15, '#a8ffcf', .9, 1.2); }
  if (P.stats.powers.wisp && !P.dead) glyph('°', P.rx + .5 + Math.cos(now / 333) * 1.6, P.ry + .5 + Math.sin(now / 333) * 1.6, '#a8ffcf', 1, 1.2);
  for (const p of projectiles) {
    let ch = p.ch;
    if (p.dirGlyph) { const a = Math.atan2(p.vy, p.vx) / Math.PI * 4; const o = ((Math.round(a) % 4) + 4) % 4; ch = ['─', '╲', '│', '╱'][o]; }
    glyph(ch, p.x, p.y, p.col, 1, 1.2);
  }
  for (const p of particles) { const a = 1 - (now - p.t) / p.life; glyph(p.ch, p.x, p.y, p.col, a * (p.dim || 1), p.glow ? .8 : 0); }
  // item labels (magic and better)
  ctx.font = `${Math.round(cs * .42)}px ${MONO}`;
  for (const g of L.items) {
    if (!vis[idx(g.x, g.y)] || Math.hypot(g.x - P.x, g.y - P.y) > 9) continue;
    const label = g.kind === 'item' && g.item.rar >= 1 ? g.item.name : g.kind === 'quest' ? 'Moonwort' : null; if (!label) continue;
    const sx = (g.x + .5 - camX) * cs, sy = (g.y - .15 - camY) * cs, w = ctx.measureText(label).width + 8;
    ctx.fillStyle = 'rgba(0,0,0,.65)'; ctx.fillRect(sx - w / 2, sy - cs * .25, w, cs * .48);
    ctx.fillStyle = g.kind === 'quest' ? RARITY[4].col : RARITY[g.item.rar].col; ctx.fillText(label, sx, sy);
  }
  // floating text
  for (const f of floats) {
    const k = (now - f.t) / 900, sx = (f.x - camX) * cs, sy = (f.y - camY - k * 1.2) * cs;
    ctx.font = `bold ${Math.round(cs * (f.big ? .8 : .55))}px ${MONO}`;
    ctx.globalAlpha = 1 - k * k; ctx.fillStyle = '#000'; ctx.fillText(f.text, sx + 1, sy + 1); ctx.fillStyle = f.col; ctx.fillText(f.text, sx, sy);
  }
  ctx.globalAlpha = 1; ctx.font = FONT;
  if (target && target.x !== undefined && state === 'play') glyph('◦', target.x + .5, target.y + .5, '#ffcf7a', .6 + Math.sin(t * 8) * .3);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const g = ctx.createRadialGradient(innerWidth / 2, innerHeight / 2, Math.min(innerWidth, innerHeight) * .3, innerWidth / 2, innerHeight / 2, Math.max(innerWidth, innerHeight) * .75);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.55)'); ctx.fillStyle = g; ctx.fillRect(0, 0, innerWidth, innerHeight);
  if (P.hp < P.stats.hpMax * .3 && state === 'play') { ctx.fillStyle = `rgba(255,0,0,${.07 + Math.sin(t * 6) * .04})`; ctx.fillRect(0, 0, innerWidth, innerHeight); }
  if (P.poison) { ctx.fillStyle = 'rgba(80,255,60,.06)'; ctx.fillRect(0, 0, innerWidth, innerHeight); }
}
let miniT = 0;
function renderMini() {
  if (!L || now - miniT < 200) return; miniT = now;
  mctx.fillStyle = 'rgba(0,0,0,.6)'; mctx.fillRect(0, 0, 144, 88);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = idx(x, y); if (!L.seen[i]) continue; const t = L.map[i];
    if (t === WALL) { if (!L.wallCh[i]) continue; mctx.fillStyle = '#5a6a4a'; }
    else if (t === LIQUID || t === DEEP) mctx.fillStyle = '#2a5a5a';
    else if (t === DOWN || t === UP) mctx.fillStyle = '#ffcf7a';
    else mctx.fillStyle = '#2e2c22';
    mctx.fillRect(x * 2, y * 2, 2, 2);
  }
  for (const n of L.npcs) { mctx.fillStyle = '#e8d8a8'; mctx.fillRect(n.x * 2, n.y * 2, 2, 2); }
  for (const o of L.objects) if (L.seen[idx(o.x, o.y)]) { mctx.fillStyle = '#8a9aff'; mctx.fillRect(o.x * 2 - 1, o.y * 2 - 1, 3, 3); }
  for (const e of L.enemies) if (sees(e)) { mctx.fillStyle = '#ff4d4d'; mctx.fillRect(e.x * 2, e.y * 2, 2, 2); }
  mctx.fillStyle = '#ffffff'; mctx.fillRect(P.x * 2 - 1, P.y * 2 - 1, 3, 3);
}

// ---------- HUD ----------
const skBtns = [...document.querySelectorAll('[data-sk]')];
let hudT = 0;
function questLines() {
  const out = [], q = P.quests;
  if (q.main.step < 3) out.push(['The Bog King', QUESTS.main.steps[Math.min(2, q.main.step)]]);
  if (q.miller.step >= 0 && q.miller.step < 2) out.push(['The Drowned Miller', QUESTS.miller.steps[q.miller.step]]);
  if (q.moonwort.step >= 0 && q.moonwort.step < 2) out.push(['Moonwort', QUESTS.moonwort.steps[q.moonwort.step]]);
  return out;
}
function renderHud() {
  if (!P || !L || now - hudT < 90) return; hudT = now;
  const s = P.stats;
  $('.orb.hp i').style.height = (clamp(P.hp / s.hpMax, 0, 1) * 100) + '%'; $('.orb.hp b').textContent = `${Math.ceil(Math.max(0, P.hp))}`;
  $('.orb.mp i').style.height = (clamp(P.mp / s.mpMax, 0, 1) * 100) + '%'; $('.orb.mp b').textContent = `${Math.floor(P.mp)}`;
  $('#xp i').style.width = (P.xp / xpNeed(P.lvl) * 100) + '%'; $('#xp span').textContent = `Level ${P.lvl}`;
  $('#area').textContent = DEPTHS[L.depth].name + (L.depth ? ` · floor ${L.depth}` : '');
  $('#quests').innerHTML = questLines().map(([n, s2]) => `<div><b>${esc(n)}</b> ${esc(s2)}</div>`).join('');
  const cls = CLASSES[P.cls];
  skBtns.forEach((b, i) => {
    const id = cls.skills[i], sk = SKILLS[id], rank = P.skills[id] || 0;
    b.querySelector('.ic').textContent = sk.icon; b.querySelector('.rk').textContent = rank ? '•'.repeat(rank) : '';
    b.title = `${sk.name}: ${sk.desc(Math.max(1, rank))}`;
    const rem = Math.max(0, (P.cd[id] || 0) - now); b.querySelector('.cd').style.height = (sk.cd ? rem / sk.cd * 100 : 0) + '%';
    b.classList.toggle('off', !rank || P.mp < sk.cost * (s.powers.cheap ? .7 : 1)); b.classList.toggle('locked', !rank);
    b.style.setProperty('--sc', sk.col);
  });
  $('.pot .rk').textContent = P.potions; $('.scr .rk').textContent = P.scrolls;
  $('[data-p="char"] .badge').textContent = P.attrPts || ''; $('[data-p="skills"] .badge').textContent = P.skillPts || '';
  const eb = $('#ebar'), he = hoverEnemy() || (ebarE && ebarE.alive && now - ebarT < 3000 ? ebarE : null) || L.enemies.find(e => e.boss && e.awake);
  if (he && (he.alive || he.boss)) {
    eb.className = 'on' + (he.boss ? ' boss' : he.unique ? ' uniq' : he.champ ? ' champ' : '');
    eb.querySelector('.nm').textContent = he.name; eb.querySelector('i').style.width = (Math.max(0, he.hp / he.maxHp) * 100) + '%';
    eb.querySelector('.af').textContent = he.affix.map(a => CHAMP[a].name).join(' · ');
  } else eb.className = '';
  [...$('#log').children].forEach((el, k) => { const age = performance.now() - msgs[k].t; el.style.opacity = Math.max(0, 1 - Math.max(0, age - 6000) / 2000); });
}

// ---------- panels ----------
function spritePre(key, size = 1) {
  const S = SPR[key], fr = (S.idle || S.walk)[0];
  return `<pre class="spr" style="font-size:${size}em">` + fr.map(([ch, co]) => [...ch].map((c, i) => c === ' ' ? ' ' : `<span style="color:${S.pal[co[i]] || '#ccc'}">${esc(c)}</span>`).join('')).join('\n') + '</pre>';
}
function openPanel(p) { panel = p; renderPanel(); $('#panel').className = 'on ' + p; keys.clear(); }
function closePanel() { panel = null; invSel = null; $('#panel').className = ''; $('#panel').innerHTML = ''; save(); }
function togglePanel(p) { if (state !== 'play') return; if (panel === p) closePanel(); else openPanel(p); }
function hdr(title, extra = '') { return `<header><h2>${title}</h2>${extra}<button class="x" data-act="close" aria-label="Close">✕</button></header>`; }
function itemTip(it, ctxt) {
  if (!it) return '<p class="mut">Hover or tap an item to see it here.</p>';
  const r = RARITY[it.rar]; let h = `<div class="tip"><div class="nm" style="color:${r.col}">${esc(it.name)}</div><div class="mut">${r.name} ${esc(it.base)} · ${esc(it.slot === 'weapon' ? it.wtype === 'spade' ? 'melee weapon' : it.wtype === 'staff' ? 'staff' : 'ranged weapon' : ITEMS[it.slot].label)}</div>`;
  h += it.baseLines.map(l => `<div>${esc(l)}</div>`).join('');
  h += it.aff.map(([k, v]) => `<div class="af">${esc(AFFIX[k].label(v))}</div>`).join('');
  if (it.powerDesc) h += `<div class="pw">${esc(it.powerDesc)}</div>`;
  const okCls = it.slot !== 'weapon' || it.wtype === CLASSES[P.cls].wtype;
  if (!okCls) h += `<div class="bad">${CLASSES[P.cls].name}s can't use this weapon</div>`;
  if (P.lvl < it.req) h += `<div class="bad">Requires level ${it.req}</div>`; else h += `<div class="mut">Requires level ${it.req}</div>`;
  if (ctxt !== 'eq' && canEquip(it)) {
    const s0 = P.stats, eq2 = { ...P.eq, [it.slot]: it }, s1 = computeStats(eq2, P.buffs);
    const dmg0 = (s0.dmgMin + s0.dmgMax) / 2 * (1000 / s0.atkMs), dmg1 = (s1.dmgMin + s1.dmgMax) / 2 * (1000 / s1.atkMs);
    const rows = [['Damage/s', Math.round((dmg1 / dmg0 - 1) * 100), '%'], ['Life', s1.hpMax - s0.hpMax, ''], ['Spirit', s1.mpMax - s0.mpMax, ''], ['Armor', s1.armorTot - s0.armorTot, ''], ['Crit', Math.round((s1.critC - s0.critC) * 10) / 10, '%']].filter(r => r[1]);
    h += `<div class="cmp"><div class="mut">If equipped${P.eq[it.slot] ? ` (replaces ${esc(P.eq[it.slot].name)})` : ''}:</div>` + (rows.length ? rows.map(([n, v, u]) => `<div class="${v > 0 ? 'up' : 'dn'}">${v > 0 ? '▲ +' : '▼ '}${v}${u} ${n}</div>`).join('') : '<div class="mut">no change</div>') + '</div>';
  }
  return h + '</div>';
}
function renderPanel() {
  const el = $('#panel'); let h = '';
  if (panel === 'char') {
    const s = P.stats, c = CLASSES[P.cls];
    h = hdr('Character') + `<div class="char"><div class="port">${spritePre(c.spr, 2.1)}<div class="nm">${esc(P.name)}</div><div class="mut">Level ${P.lvl} ${c.name}</div><div class="mut">${P.xp} / ${xpNeed(P.lvl)} xp</div></div>
      <div class="attrs"><h3>Attributes ${P.attrPts ? `<span class="pts">${P.attrPts} points</span>` : ''}</h3>
      ${[['str', 'Strength', 'Life, armor. Damage with spades.'], ['dex', 'Dexterity', 'Crit, dodge, attack speed. Damage with bows.'], ['spi', 'Spirit', 'Spirit pool and regen. Damage with staffs.']].map(([k, n, d]) => `<div class="attr"><span class="an">${n}</span><b>${s[k]}</b>${P.attrPts ? `<button data-act="attr" data-k="${k}">+</button>` : ''}<div class="mut sm">${d}</div></div>`).join('')}
      <h3>Stats</h3><dl>
      <dt>Damage</dt><dd>${s.dmgMin}–${s.dmgMax}</dd><dt>Attacks/s</dt><dd>${(1000 / s.atkMs).toFixed(2)}</dd><dt>Crit chance</dt><dd>${s.critC}%</dd>
      <dt>Life</dt><dd>${s.hpMax}</dd><dt>Spirit</dt><dd>${s.mpMax} (+${s.regen.toFixed(1)}/s)</dd><dt>Armor</dt><dd>${s.armorTot}</dd><dt>Dodge</dt><dd>${s.dodge.toFixed(1)}%</dd>
      ${s.lifesteal ? `<dt>Life leech</dt><dd>${s.lifesteal}%</dd>` : ''}</dl></div>
      <div class="qlog"><h3>Quests</h3>${questLines().map(([n, t]) => `<div class="q"><b>${esc(n)}</b><div class="mut">${esc(t)}</div></div>`).join('') || '<div class="mut">No open quests.</div>'}
      <h3>Record</h3><div class="mut">${P.kills} kills · ${P.deaths} deaths · deepest: ${esc(DEPTHS[P.maxDepth].name)}</div></div></div>`;
  } else if (panel === 'skills') {
    const c = CLASSES[P.cls];
    h = hdr('Skills', P.skillPts ? `<span class="pts">${P.skillPts} point${P.skillPts > 1 ? 's' : ''}</span>` : '') + '<div class="skills">' + c.skills.map((id, i) => {
      const sk = SKILLS[id], r = P.skills[id] || 0, can = P.skillPts > 0 && P.lvl >= sk.lvl && r < 5;
      return `<div class="skr ${r ? '' : 'lk'}"><div class="si" style="color:${sk.col}">${sk.icon}</div><div class="sb"><div><b>${sk.name}</b> <span class="mut">key ${i + 1} · rank ${r}/5 · ${sk.cost} spirit${sk.cd > 1000 ? ` · ${sk.cd / 1000}s cooldown` : ''}</span></div>
        <div>${esc(sk.desc(Math.max(1, r)))}</div>${r && r < 5 ? `<div class="mut sm">Next rank: ${esc(sk.desc(r + 1))}</div>` : ''}${P.lvl < sk.lvl ? `<div class="bad sm">Unlocks at level ${sk.lvl}</div>` : ''}</div>
        ${can ? `<button data-act="learn" data-k="${id}">${r ? '+' : 'Learn'}</button>` : ''}</div>`;
    }).join('') + '</div>';
  } else if (panel === 'inv' || panel === 'shop') {
    const shop = panel === 'shop';
    const sel = invSel ? (invSel.src === 'eq' ? P.eq[invSel.k] : invSel.src === 'bag' ? P.bag[invSel.k] : shopWares[invSel.k]?.item) : null;
    h = hdr(shop ? 'Smid Harm\'s Wares' : 'Inventory', `<span class="gold">${P.gold}$</span>`) + `<div class="inv">
      <div class="eq">${SLOTS.map(sl => { const it = P.eq[sl]; return `<div class="slot ${invSel && invSel.src === 'eq' && invSel.k === sl ? 'sel' : ''}" data-act="sel" data-src="eq" data-k="${sl}"><span class="g" style="color:${it ? RARITY[it.rar].col : '#444'}">${it ? itemGlyph(it) : '·'}</span><span class="sl">${sl}</span><span class="n" style="color:${it ? RARITY[it.rar].col : '#555'}">${it ? esc(it.name) : 'empty'}</span></div>`; }).join('')}</div>
      <div class="bagw"><div class="mut sm">Bag (${P.bag.filter(Boolean).length}/24)${shop ? ' · select an item to sell it' : ''}</div><div class="bag">${P.bag.map((it, i) => `<div class="cell ${invSel && invSel.src === 'bag' && invSel.k === i ? 'sel' : ''} ${it && !canEquip(it) ? 'no' : ''}" data-act="sel" data-src="bag" data-k="${i}" style="${it ? `color:${RARITY[it.rar].col};border-color:${it.rar ? RARITY[it.rar].col + '66' : ''}` : ''}">${it ? itemGlyph(it) : ''}</div>`).join('')}</div>
      <div class="mut sm">Jenever ×${P.potions} · Turfvuur ×${P.scrolls}${P.questItems.length ? ' · Moonwort' : ''}</div></div>
      ${shop ? `<div class="wares"><div class="mut sm">For sale</div>${shopWares.map((w, i) => `<div class="ware ${invSel && invSel.src === 'shop' && invSel.k === i ? 'sel' : ''}" data-act="${w.item ? 'sel' : 'buy'}" data-src="shop" data-k="${i}"><span style="color:${w.item ? RARITY[w.item.rar].col : w.col}">${w.item ? itemGlyph(w.item) + ' ' + esc(w.item.name) : esc(w.name)}</span><span class="pr">${w.price}$</span></div>`).join('')}</div>` : ''}
      <div class="det">${itemTip(sel, invSel && invSel.src)}${sel ? `<div class="acts">${
        invSel.src === 'bag' ? `${canEquip(sel) ? '<button data-act="equip">Equip</button>' : ''}${shop ? `<button data-act="sell">Sell for ${sel.value}$</button>` : '<button data-act="drop" class="ghost">Drop</button>'}` :
        invSel.src === 'eq' ? '<button data-act="unequip">Unequip</button>' :
        `<button data-act="buy" data-k="${invSel.k}">Buy for ${shopWares[invSel.k].price}$</button>`}</div>` : ''}</div></div>`;
  } else if (panel === 'dialog') {
    const d = dialogOpts.d;
    h = hdr(esc(d.name)) + `<div class="dlg"><div class="port">${spritePre(d.spr, 2)}</div><div class="txt">${d.text.map(t => `<p>${esc(t)}</p>`).join('')}<div class="opts">${dialogOpts.map((o, i) => `<button data-act="opt" data-k="${i}">${esc(o.label)}</button>`).join('')}</div></div></div>`;
  } else if (panel === 'waypoint') {
    h = hdr('Hunebed Stone') + `<div class="wp"><p class="mut">The old stones remember every place you have been. Touch one to travel there.</p>${DEPTHS.map((d, i) => i && i <= P.maxDepth ? `<button data-act="wp" data-k="${i}">${i}. ${esc(d.name)}</button>` : i ? `<button disabled>${i}. ???</button>` : '').join('')}</div>`;
  }
  el.innerHTML = `<div class="pn">${h}</div>`;
}
$('#panel').addEventListener('click', ev => {
  const t = ev.target.closest('[data-act]'); if (!t) { if (ev.target.id === 'panel') closePanel(); return; }
  const a = t.dataset.act, k = t.dataset.k;
  if (a === 'close') return closePanel();
  if (a === 'attr' && P.attrPts > 0) { P.attrs[k]++; P.attrPts--; calcStats(); }
  if (a === 'learn' && P.skillPts > 0) { P.skills[k] = (P.skills[k] || 0) + 1; P.skillPts--; log(`${SKILLS[k].name} is now rank ${P.skills[k]}.`, SKILLS[k].col); }
  if (a === 'sel') invSel = { src: t.dataset.src, k: t.dataset.src === 'eq' ? k : +k };
  if (a === 'equip' && invSel && invSel.src === 'bag') { const it = P.bag[invSel.k]; if (it && canEquip(it)) { P.bag[invSel.k] = P.eq[it.slot] || null; P.eq[it.slot] = it; calcStats(); invSel = { src: 'eq', k: it.slot }; } }
  if (a === 'unequip' && invSel && invSel.src === 'eq') { const f = P.bag.indexOf(null); if (f >= 0 && P.eq[invSel.k]) { P.bag[f] = P.eq[invSel.k]; P.eq[invSel.k] = null; calcStats(); invSel = { src: 'bag', k: f }; } }
  if (a === 'drop' && invSel && invSel.src === 'bag') { const it = P.bag[invSel.k]; if (it) { P.bag[invSel.k] = null; dropAt(P.x, P.y, { kind: 'item', item: it }); invSel = null; } }
  if (a === 'sell' && invSel && invSel.src === 'bag') { const it = P.bag[invSel.k]; if (it) { P.gold += it.value; P.bag[invSel.k] = null; invSel = null; } }
  if (a === 'buy') {
    const w = shopWares[+k]; if (w && P.gold >= w.price) {
      if (w.item) { const f = P.bag.indexOf(null); if (f < 0) { log('Your bag is full.', '#ff8a8a'); } else { P.gold -= w.price; P.bag[f] = w.item; shopWares.splice(+k, 1); invSel = { src: 'bag', k: f }; } }
      else if (w.kind === 'potion' && P.potions < 10) { P.gold -= w.price; P.potions++; }
      else if (w.kind === 'scroll' && P.scrolls < 10) { P.gold -= w.price; P.scrolls++; }
    } else if (w) log('Not enough gold.', '#ff8a8a');
  }
  if (a === 'opt') { const o = dialogOpts[+k]; closePanel(); if (o && o.fn) o.fn(); return; }
  if (a === 'wp') { closePanel(); goLevel(+k, 'waypoint'); return; }
  renderPanel();
});
$('#panel').addEventListener('mouseover', ev => {
  if (panel !== 'inv' && panel !== 'shop' || mouse.touch) return;
  const t = ev.target.closest('[data-act="sel"]'); if (!t) return;
  const src = t.dataset.src, k = src === 'eq' ? t.dataset.k : +t.dataset.k;
  const it = src === 'eq' ? P.eq[k] : src === 'bag' ? P.bag[k] : shopWares[k]?.item;
  if (it && !(invSel && invSel.src === src && invSel.k === k)) { const d = $('#panel .det'); if (d && !invSel) d.innerHTML = itemTip(it, src); }
});

// ---------- NPCs & quests ----------
function openDialog(id) {
  const q = P.quests; let text = [], opts = [];
  const name = { smid: 'Smid Harm', aaltje: 'Moeder Aaltje', wubbe: 'Burgemeester Wubbe' }[id];
  if (id === 'wubbe') {
    if (q.main.step === 2) {
      text = ['You... you actually did it. The water is going down all over the moor. Zwartveen will not forget this, ' + P.name + '.', 'Take this. It was my father\'s, and his father\'s before him.'];
      opts.push({ label: 'Accept the reward', fn: () => { q.main.step = 3; P.won = true; P.gold += 500; giveItem(makeItem(Math.max(5, P.maxDepth), { minRar: 3 })); gainXp(xpNeed(P.lvl)); save(); victory(); } });
    } else if (q.miller.step === 1) {
      text = ['Hendrik is at rest? Then the mill can turn again. Here, the miller\'s guild pays its debts.'];
      opts.push({ label: 'Take the reward (250$ and an item)', fn: () => { q.miller.step = 2; P.gold += 250; giveItem(makeItem(3, { minRar: 2 })); gainXp(80); save(); } });
    } else {
      text = q.main.step === 0 && !P.talkedWubbe ? ['So you are the one going down. Good. Three farms have sunk this month, and the bells of the old church ring under the peat at night.',
        'The peat-cutters opened a sinkhole east of the village. Whatever woke down there calls itself the Veenkoning, the Bog King. Find it. End it.'] :
        ['The sinkhole is east of the village, past the road. Hold your lantern high.'];
      P.talkedWubbe = true;
      if (q.miller.step === -1) { text.push('And one more thing: old Hendrik the miller drowned in his millpond, and he will not stay down. If you pass his mill on the second floor, put him to rest.'); opts.push({ label: 'I\'ll find the miller', fn: () => { q.miller.step = 0; log('New quest: The Drowned Miller', '#c6ff6a'); if (levels[2]) delete levels[2]; } }); }
    }
  }
  if (id === 'aaltje') {
    if (q.moonwort.step === 1 && P.questItems.includes('moonwort')) {
      text = ['Moonwort! Still glowing, too. With this I can brew something that lets you remember more of what the moor teaches you.'];
      opts.push({ label: 'Hand over the Moonwort', fn: () => { q.moonwort.step = 2; P.questItems = P.questItems.filter(x => x !== 'moonwort'); P.skillPts += 1; P.attrPts += 5; P.potions = Math.min(10, P.potions + 3); log('Moonwort brew: +1 skill point, +5 attribute points, 3 Jenever.', '#c6ff6a'); save(); } });
    } else {
      text = ['Sit by the fire, child. The moor bites, but it can be mended.'];
      if (q.moonwort.step === -1) { text.push('If you go as deep as the Hunebed Fields, look for Moonwort. It glows pale green between the stones. Bring me some and I\'ll make it worth your while.'); opts.push({ label: 'I\'ll look for Moonwort', fn: () => { q.moonwort.step = 0; log('New quest: Moonwort', '#c6ff6a'); if (levels[3]) delete levels[3]; } }); }
    }
    opts.push({ label: 'Heal me (free)', fn: () => { P.hp = P.stats.hpMax; P.mp = P.stats.mpMax; P.poison = null; burst(P.x + .5, P.y, '#ff9ad0', 20, ['♥', '+', '·']); } });
  }
  if (id === 'smid') {
    text = ['Harm. Blacksmith. I buy what you drag up from the peat and sell what keeps you alive down there.'];
    opts.push({ label: 'Trade', fn: openShop });
  }
  opts.push({ label: 'Goodbye' });
  dialogOpts = opts; dialogOpts.d = { name, spr: id, text };
  openPanel('dialog');
}
function giveItem(it) { const f = P.bag.indexOf(null); if (f >= 0) { P.bag[f] = it; log(`Received ${it.name}.`, RARITY[it.rar].col); } else dropAt(P.x, P.y, { kind: 'item', item: it }); }
function openShop() {
  if (shopStamp !== townVisits) {
    shopStamp = townVisits; const il = Math.max(1, P.maxDepth);
    shopWares = [{ kind: 'potion', name: '! Jenever (heals 40%)', price: 20, col: '#ff4d6d' }, { kind: 'scroll', name: '♨ Turfvuur scroll (portal home)', price: 35, col: '#8a9aff' }];
    for (let k = 0; k < 6; k++) { const it = makeItem(il, { minRar: k < 3 ? 1 : 0 }); shopWares.push({ item: it, price: Math.round(it.value * 3) }); }
  }
  invSel = null; openPanel('shop');
}
function openWaypoint() { if (P.maxDepth < 1) { log('The stones are silent. Go down the sinkhole first.', '#aaa'); return; } openPanel('waypoint'); }

// ---------- overlays ----------
function overlay(html) { const o = $('#overlay'); o.innerHTML = `<div class="panel">${html}</div>`; o.className = 'on'; }
function hideOverlay() { $('#overlay').className = ''; $('#overlay').innerHTML = ''; }
const NAMES = ['Geert', 'Hilde', 'Jelte', 'Mieke', 'Wietse', 'Femke', 'Sjoerd', 'Aukje', 'Tjeerd', 'Roelie', 'Harmen', 'Wendelien'];
let pickCls = 'turfsteker';
function titleScreen() {
  state = 'title';
  const sv = loadSave();
  overlay(`<h1>POLDERGEIST</h1><p class="sub">The polder remembers every name.</p>
    <p>The peat-cutters of Zwartveen dug too deep. Now the Veenkoning walks again, and the moor swallows the farms one by one.</p>
    <div class="row">${sv ? `<button data-o="continue">Continue: ${esc(sv.name)}, level ${sv.lvl} ${esc(CLASSES[sv.cls].name)}</button>` : ''}<button data-o="new" class="${sv ? 'ghost' : ''}">New character</button></div>
    <p class="tiny">Progress saves in this browser.</p>`);
}
function createScreen() {
  overlay(`<h1>Who goes down?</h1><div class="classes">${Object.entries(CLASSES).map(([k, c]) => `<button class="cls ${k === pickCls ? 'on' : ''}" data-o="cls" data-k="${k}">${spritePre(c.spr, 1.6)}<b style="color:${c.col}">${c.name}</b><span class="mut">${c.title}</span><span class="d">${c.desc}</span>
    <span class="sks">${c.skills.map(s => `<i style="color:${SKILLS[s].col}" title="${esc(SKILLS[s].name)}">${SKILLS[s].icon}</i>`).join('')}</span></button>`).join('')}</div>
    <label class="nmf">Name <input id="pname" maxlength="16" value="${pick(NAMES)}" autocomplete="off"></label>
    <div class="row"><button data-o="begin">Begin</button><button data-o="title" class="ghost">Back</button></div>`);
}
function controlsHint() {
  log('Click or WASD to move. Click enemies to attack. 1-4 for skills, Q drinks Jenever.', '#bbb');
  log('Talk to Burgemeester Wubbe by the fire. C character · I bag · K skills.', '#bbb');
}
function startGame(fromSave) {
  for (const k in levels) delete levels[k];
  if (fromSave) { const sv = loadSave(); P = Object.assign({}, sv); P.stats = null; initRuntime(); P.bag = P.bag.concat(new Array(Math.max(0, 24 - P.bag.length)).fill(null)); calcStats(); P.hp = P.stats.hpMax; P.mp = P.stats.mpMax; }
  shopStamp = -1; allies = [];
  hideOverlay(); state = 'play'; goLevel(0, 'start'); setTimeout(controlsHint, 400);
}
function victory() {
  overlay(`<h1>The Moor Sleeps</h1><p class="sub">Until someone digs too deep again.</p><p>${esc(P.name)} the ${esc(CLASSES[P.cls].name)} ended the Veenkoning at level ${P.lvl}, with ${P.kills} kills and ${P.deaths} deaths.</p><p class="mut">This is the end of the prototype. You can keep playing to hunt for better loot.</p><div class="row"><button data-o="close">Keep playing</button></div>`);
  state = 'won';
}
$('#overlay').addEventListener('click', ev => {
  const b = ev.target.closest('[data-o]'); if (!b) return; const o = b.dataset.o;
  if (o === 'new') createScreen();
  if (o === 'title') titleScreen();
  if (o === 'cls') { pickCls = b.dataset.k; createScreen(); }
  if (o === 'begin') {
    const sv = loadSave(), nm = ($('#pname').value || '').trim() || pick(NAMES);
    if (sv && !b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'This replaces your saved character. Begin?'; return; }
    newCharacter(pickCls, nm); save(); startGame(false);
  }
  if (o === 'continue') startGame(true);
  if (o === 'respawn') respawn();
  if (o === 'close') { hideOverlay(); state = 'play'; }
});

// ---------- input ----------
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') { if (e.code === 'Enter') $('[data-o="begin"]')?.click(); return; }
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(e.code)) e.preventDefault();
  if (e.code === 'Escape') { if (panel) closePanel(); return; }
  if (state !== 'play') return;
  if (e.code === 'KeyC') return togglePanel('char');
  if (e.code === 'KeyI' || e.code === 'KeyB') return togglePanel('inv');
  if (e.code === 'KeyK') return togglePanel('skills');
  if (panel) return;
  keys.add(e.code);
  const n = { Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3 }[e.code]; if (n !== undefined) useSkill(n);
  if (e.code === 'KeyQ') usePotion();
  if (e.code === 'KeyT') useScroll();
  if (e.code === 'KeyE') { const t = nearbyInteractable(); if (t) interact(t); }
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
function pointerTarget(sx, sy, initial) {
  const e = enemyAtScreen(sx, sy);
  if (e) { if (initial) target = { e }; return; }
  const { x, y } = screenTile(sx, sy); if (!inb(x, y)) return;
  if (initial) {
    const n = L.npcs.find(q => (q.x === x && (q.y === y || q.y === y + 1))); if (n) { target = { npc: n }; return; }
    const o = L.objects.find(q => q.x === x && q.y === y); if (o) { target = { obj: o }; return; }
  }
  if (passT(L.map[idx(x, y)]) && L.seen[idx(x, y)]) target = { x, y };
}
cv.addEventListener('pointerdown', ev => {
  mouse.touch = ev.pointerType === 'touch'; mouse.sx = ev.clientX; mouse.sy = ev.clientY; mouse.t = now;
  if (state !== 'play' || panel) return;
  mouse.down = true; cv.setPointerCapture(ev.pointerId); pointerTarget(ev.clientX, ev.clientY, true);
});
cv.addEventListener('pointermove', ev => {
  mouse.sx = ev.clientX; mouse.sy = ev.clientY; mouse.t = now; if (ev.pointerType !== 'touch') mouse.touch = false;
  if (mouse.down && state === 'play' && !panel && !(target && (target.e || target.npc || target.obj))) pointerTarget(ev.clientX, ev.clientY, false);
});
const up = () => { mouse.down = false; };
cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
cv.addEventListener('contextmenu', e => e.preventDefault());
skBtns.forEach((b, i) => b.addEventListener('pointerdown', ev => { ev.preventDefault(); mouse.touch = ev.pointerType === 'touch'; useSkill(i); }));
$('.pot').addEventListener('pointerdown', ev => { ev.preventDefault(); usePotion(); });
$('.scr').addEventListener('pointerdown', ev => { ev.preventDefault(); useScroll(); });
document.querySelectorAll('#menu [data-p]').forEach(b => b.addEventListener('click', () => togglePanel(b.dataset.p)));
addEventListener('pagehide', save);
document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });
setInterval(() => { if (state === 'play') save(); }, 20000);

// ---------- loop ----------
function frame(t) {
  const dt = Math.min(50, t - (last || t)); last = t; now = t;
  try { update(dt); render(); renderHud(); renderMini(); } catch (err) { console.error(err); }
  requestAnimationFrame(frame);
}
// a quiet moor behind the title screen
newCharacter('turfsteker', 'Geert'); P.quests.miller.step = 1; L = levels[1] = newLevelObj(1); P.quests.miller.step = -1;
P.x = P.rx = L.up.x; P.y = P.ry = L.up.y; computeLOS(); camX = P.x - innerWidth / cs / 2; camY = P.y - innerHeight / cs / 2;
L.enemies.forEach(e => e.awake = false);
titleScreen();
requestAnimationFrame(frame);
window.__vv = { get state() { return state; }, get P() { return P; }, get L() { return L; }, useSkill, goLevel, openPanel, closePanel, makeItem, gainXp, openDialog, setTarget: t => { target = t; }, get panel() { return panel; } };
})();
