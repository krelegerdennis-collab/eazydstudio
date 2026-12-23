/* Wyvern Me Crazy (formerly POLDERGEIST): a 3D action-MMO in the browser.
   A medieval countryside in real-time 3D (moonlight, shadows, wind in the grass, water reflections,
   spell lights). The world: one big seeded map with the village Millbrook at its heart (potion seller,
   smith, bounty board), the meadows of Greenmead, Fenwood and the barrows of Barrowhill, monster camps
   that scale with distance, the Wyvern Herald waiting in the northern ruins, and his master the Wyvern Lord at the top of the Spire. */
import * as THREE from 'three';
import * as RU from './rules.js';
import * as MD from './models.js';
// detail tier, chosen once per page load: 'hi' on a pc, 'lo' on a touch screen (Graphics low forces 'lo'; high cannot raise a touch screen).
// hi: sharper picture (up to 2 pixels per screen point, smoothing below 1.5); lo: model files from
// models/lo.json when they exist, coarser shadows. The fps-based auto quality only thins effects within the tier, never swaps models.
const COARSE = matchMedia('(pointer:coarse)').matches;
let Q0 = 'auto'; try { Q0 = localStorage.getItem('pg.q') || 'auto'; } catch (e) {}
const TIER = Q0 === 'low' || COARSE ? 'lo' : 'hi'; // a touch screen always stays low: an old 'high' choice there only meant no automatic step-down
MD.setTier(TIER); // before the first model is asked for
// your hero's 3D model starts downloading now, while the world below is being built
try { const c0 = (JSON.parse(localStorage.getItem('pg.save2') || '{}') || {}).cls || 'turf'; if (localStorage.getItem('pg.m3d') !== 'simple') MD.prefetch(c0); } catch (e) {}

const $ = s => document.querySelector(s);

// ---------- areas: the world is a grid of 360 m map tiles. Millbrook (0_0) is built from the seed below; every other
// area comes from its tile (poldergeist/play/tiles/<id>/, made in the map editor) and is its own page load.
const AREA_RE = /^-?\d{1,2}_-?\d{1,2}$/;
let AREA = (() => { try { const q = new URLSearchParams(location.search).get('area'); if (q && AREA_RE.test(q)) return q; const d = JSON.parse(localStorage.getItem('pg.save2') || 'null'); return d && typeof d.ar === 'string' && AREA_RE.test(d.ar) ? d.ar : '0_0'; } catch (e) { return '0_0'; } })();
// toll roads: the areas this hero opened at a toll-keeper (Millbrook is always open). AREA_ASKED: the page was opened for one area
// (?area=, a test): offline it may stay there; online the server decides
let roads = [], homes = {}, homeOff = 0; /* homes: the houses the server keeps for this hero (rules.js HOMES); homeOff: the server's clock minus ours */ const AREA_ASKED = new URLSearchParams(location.search).has('area');
const cleanRoads = r => Array.isArray(r) ? [...new Set(r.filter(a => typeof a === 'string' && Object.hasOwn(RU.ROAD_LV, a)))].slice(0, RU.ROADS_MAX) : [];
const ATILE = AREA === '0_0' ? null : await (async () => {
  try {
    const b = `./tiles/${AREA}/`, ok = r => { if (!r.ok) throw new Error(r.status); return r; };
    const [j, h, p] = await Promise.all([fetch(b + 'tile.json').then(ok).then(r => r.json()), fetch(b + 'height.bin').then(ok).then(r => r.arrayBuffer()), fetch(b + 'paint.bin').then(ok).then(r => r.arrayBuffer())]);
    return { ...j, H: new Uint16Array(h), P: new Uint8Array(p) };
  } catch (e) { console.warn('area', AREA, 'could not be loaded', e); return null; }
})();
if (!ATILE) AREA = '0_0';
const MB_PROPS = ATILE ? null : fetch('./tiles/0_0/props.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null); // Millbrook's extras from the world builder (walls, towers, gatehouses, lamps)
const MB_GATES = ATILE ? null : fetch('./tiles/0_0/gates.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null); // Millbrook's gates: asked for now, used when the gates are built
const R = Math.random;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;

// ---------- noise ----------
function hash2(x, y) { const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return h - Math.floor(h); }
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x, y) => vnoise(x, y) * .5 + vnoise(x * 2.1, y * 2.1) * .25 + vnoise(x * 4.3, y * 4.3) * .125;

// ---------- world layout: one big polder, the same every visit (seeded) ----------
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const S = mulberry(20261203);
const SIZE = 360, HALF = SIZE / 2, GN = SIZE + 1, WL = -0.32, EDGE = HALF - 15;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const ZONES = [
  { n: 'Millbrook', sub: 'village · safe haven', r1: 27, lv: [0, 0] },
  { n: 'Greenmead', sub: 'monster level 1–4', r1: 74, lv: [1, 4] },
  { n: 'Fenwood', sub: 'monster level 4–7', r1: 122, lv: [4, 7] },
  { n: 'Barrowhill', sub: 'monster level 7–10', r1: 999, lv: [7, 10] },
];
const ARENA = { x: 0, z: -146, r: 17 };
const zoneAt = (x, z) => x > 500 ? (x > 1090 ? 6 : 5) : Math.hypot(x - ARENA.x, z - ARENA.z) < ARENA.r + 6 ? 4 : ZONES.findIndex(Z => Math.hypot(x, z) < Z.r1);
const ZONE_X = { 4: { n: 'The Herald\'s Ruins', sub: 'boss · level 10' }, 5: { n: 'The Undercroft', sub: 'crypt · level 6–9' }, 6: { n: 'The Sunken Chapel', sub: 'sunken chapel · level 10–12' } };
const zoneInfo = i => ZONE_X[i] || ZONES[Math.max(0, i)];
// roads: from the village plaza out to the far corners of the polder
const ROADS = [[0, -128], [150, 18], [-150, -42], [-110, 116], [96, 128]].map(([ex, ez], k) => {
  const pts = [], L = Math.hypot(ex, ez), nx = -ez / L, nz = ex / L;
  for (let s = 0; s <= L; s += 3) { const t = s / L, f = Math.min(1, s / 30), w = (Math.sin(t * 8 + k * 2) * 6 + Math.sin(t * 21 + k) * 1.5) * f; pts.push([ex * t + nx * w, ez * t + nz * w]); }
  return pts;
});
const nearRoad = (x, z, m) => ROADS.some(r => r.some(p => Math.abs(p[0] - x) < m && Math.abs(p[1] - z) < m && Math.hypot(p[0] - x, p[1] - z) < m));
// ponds & meres, scattered outside the village
const PONDS = [];
for (let t = 0; t < 900 && PONDS.length < 95; t++) {
  const x = (S() - .5) * (SIZE - 50), z = (S() - .5) * (SIZE - 50), d = Math.hypot(x, z), r = 3 + S() * S() * 9 + (d > 70 && d < 122 ? 2 : 0);
  if (d < 40 || Math.hypot(x - ARENA.x, z - ARENA.z) < ARENA.r + 12 || nearRoad(x, z, r * 1.5 + 4) || PONDS.some(p => Math.hypot(p.x - x, p.z - z) < (p.r + r) * 1.6)) continue;
  PONDS.push({ x, z, r });
}
// polder ditches ("sloten"): long straight water lines in the meadows, with a dam wherever a road crosses
const DITCHES = [];
for (let k = 0; k < 10; k++) { const z = -66 + k * 14 + 3; for (const sx of [-1, 1]) DITCHES.push({ z, x0: sx < 0 ? -96 : 34, x1: sx < 0 ? -34 : 96 }); }

// bake height / water / road distance onto a 1-unit grid; every lookup after that is a bilinear sample
const HGT = new Float32Array(GN * GN), WET = new Float32Array(GN * GN), RD = new Float32Array(GN * GN).fill(99);
const gi = (x, z) => (z + HALF) * GN + (x + HALF);
for (const p of PONDS) {
  const R1 = Math.ceil(p.r * 1.7);
  for (let z = Math.round(p.z) - R1; z <= Math.round(p.z) + R1; z++) for (let x = Math.round(p.x) - R1; x <= Math.round(p.x) + R1; x++) {
    if (Math.abs(x) > HALF || Math.abs(z) > HALF) continue;
    const a = Math.atan2(z - p.z, x - p.x), rr = p.r * (1 + Math.sin(a * 3 + p.x) * .22 + Math.sin(a * 5 + p.z) * .12 + Math.sin(a * 9 + p.r) * .05);
    const k = Math.hypot(x - p.x, z - p.z) / rr; if (k < 1.25) { const i = gi(x, z); WET[i] = Math.max(WET[i], (1.25 - k) / 1.25); }
  }
}
for (const r of ROADS) for (let s = 1; s < r.length; s++) {
  const [ax, az] = r[s - 1], [bx, bz] = r[s], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
  for (let z = Math.floor(Math.min(az, bz)) - 5; z <= Math.ceil(Math.max(az, bz)) + 5; z++) for (let x = Math.floor(Math.min(ax, bx)) - 5; x <= Math.ceil(Math.max(ax, bx)) + 5; x++) {
    if (Math.abs(x) > HALF || Math.abs(z) > HALF) continue;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / L2, 0, 1), d = Math.hypot(x - ax - dx * t, z - az - dz * t), i = gi(x, z);
    if (d < RD[i]) RD[i] = d;
  }
}
for (const D of DITCHES) for (let x = D.x0; x <= D.x1; x++) for (let z = Math.floor(D.z) - 2; z <= Math.ceil(D.z) + 2; z++) {
  const i = gi(x, z); if (RD[i] < 5) continue;
  const end = Math.min(x - D.x0, D.x1 - x) / 3, w = clamp(1 - Math.abs(z - D.z) / 1.6, 0, 1) * clamp(end, 0, 1) * .62;
  WET[i] = Math.max(WET[i], w);
}
for (let z = -HALF; z <= HALF; z++) for (let x = -HALF; x <= HALF; x++) {
  const i = gi(x, z), r = Math.hypot(x, z), e = Math.max(Math.abs(x), Math.abs(z));
  let h = fbm(x * .05 + 10, z * .05) * .7 + fbm(x * .013 + 4, z * .013 - 2) * 2.6 * smooth(105, 150, r);
  h = lerp(h, .3, smooth(30, 17, r));                                 // flat village terp
  h = lerp(h, h * .5 + .1, smooth(4, 1, RD[i]));                      // roads are smoothed out
  h += smooth(EDGE - 6, HALF - 4, e) * 6;                             // the bank ringing the map
  h -= WET[i] * 1.7;
  HGT[i] = h;
}
const tileAt = (x, z) => gi(clamp(Math.round(x), -HALF, HALF), clamp(Math.round(z), -HALF, HALF)) * 4;
if (ATILE) {
  for (let i = 0; i < GN * GN; i++) { HGT[i] = ATILE.H[i] * .0005 - 16; WET[i] = ATILE.P[i * 4 + 1] / 255; const rd = ATILE.P[i * 4] / 255; RD[i] = rd > .01 ? 2.6 - rd * .9 : 99; }
  ZONES.length = 0; ZONES.push(...ATILE.zones); ARENA.x = ARENA.z = 1e5; ARENA.r = 0;
}
function sampleGrid(A, x, z) {
  const fx = clamp(x + HALF, 0, SIZE - .001), fz = clamp(z + HALF, 0, SIZE - .001), ix = fx | 0, iz = fz | 0, tx = fx - ix, tz = fz - iz, i = iz * GN + ix;
  return (A[i] * (1 - tx) + A[i + 1] * tx) * (1 - tz) + (A[i + GN] * (1 - tx) + A[i + GN + 1] * tx) * tz;
}
const heightAt = (x, z) => x > 500 ? 0 : sampleGrid(HGT, x, z);
const pondDepth = (x, z) => x > 500 ? 0 : sampleGrid(WET, x, z);
const pathD = (x, z) => x > 500 ? 99 : sampleGrid(RD, x, z);
const inDun = x => x > 500;
// colliders live in an 8-unit hash grid so a big map stays cheap
const BG = 8, bgrid = new Map(), blockers = [];
let MUTE = false; // while true, nothing seeded is built: an area from a tile places its own things
// Millbrook's extras (tiles/0_0/props.json, set before the scatter): models and lamps to add, and seeded trees, willows and boulders to leave out.
// One left out is still rolled (the seed stays the same) and blocks while the scatter runs, so the rest lands where it always did; its blocker goes after.
let MBP = null; const SKIPPED = [];
function seedPut(t, x, z, obj, b) {
  if (MBP && !MUTE && MBP.skip.some(s => s[0] === t && Math.abs(s[1] - x) < .06 && Math.abs(s[2] - z) < .06)) { SKIPPED.push(b); addBlocker(b); return; }
  bake(obj); addBlocker(b);
}
function addBlocker(b) { if (MUTE) return;
  blockers.push(b); const e = b.r ?? Math.hypot(b.hw, b.hd);
  for (let cz = Math.floor((b.z - e) / BG); cz <= Math.floor((b.z + e) / BG); cz++) for (let cx = Math.floor((b.x - e) / BG); cx <= Math.floor((b.x + e) / BG); cx++) {
    const k = cx * 4096 + cz; let l = bgrid.get(k); if (!l) bgrid.set(k, l = []); l.push(b);
  }
}
// the nearest spot around (x, z) where the hero fits: a save can lie where a building now stands
function freeSpot(x, z) { if (freeAt(x, z, .5)) return { x, z };
  for (let r = 1; r <= 40; r++) for (let k = 0, n = Math.ceil(r * 6); k < n; k++) { const a = k / n * 6.2832, X = x + Math.cos(a) * r, Z = z + Math.sin(a) * r; if (Math.max(Math.abs(X), Math.abs(Z)) < EDGE - 1 && freeAt(X, Z, .5)) return { x: X, z: Z }; }
  return { x, z }; }
const freeAt = (x, z, m) => { const l = bgrid.get(Math.floor(x / BG) * 4096 + Math.floor(z / BG)); return !l || l.every(b => b.r ? Math.hypot(b.x - x, b.z - z) > b.r + m : Math.abs(b.x - x) > b.hw + m || Math.abs(b.z - z) > b.hd + m); };

// ---------- renderer ----------
const DPR0 = window.devicePixelRatio || 1;
// smoothing as before this tier existed (a pc screen below 1.5 pixels per point); low detail chosen by hand turns it off
const renderer = new THREE.WebGLRenderer({ antialias: !COARSE && Q0 !== 'low' && DPR0 < 1.5, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// a software GPU (no graphics card): building the shaders of skinned 3D monsters can stall the page for minutes there, so it keeps the blocky monsters
const SOFT_GL = (() => { const gl = renderer.getContext(), X = gl.getExtension('WEBGL_debug_renderer_info'); return /swiftshader|llvmpipe|softpipe|software/i.test(String(X ? gl.getParameter(X.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER))); })();
renderer.domElement.id = 'gl'; document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x020306);
scene.fog = new THREE.FogExp2(0x0c1118, 0.008);
const camera = new THREE.PerspectiveCamera(38, 1, .5, 140);
const mirrorCam = new THREE.PerspectiveCamera(38, 1, .5, 140);

let W = 0, H = 0, dpr = 1, rScale = 1, camFit = 1; // rScale: render resolution, lowered on slow devices
const rtRefl = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: true, type: THREE.HalfFloatType });
function resize() {
  dpr = Math.min(TIER === 'hi' ? 2 : 1.5, window.devicePixelRatio || 1); W = innerWidth; H = innerHeight; // dpr cap per tier: more pixels cost a lot of speed
  renderer.setPixelRatio(dpr * rScale); renderer.setSize(W, H);
  rtRefl.setSize(Math.ceil(W * dpr * rScale / 3), Math.ceil(H * dpr * rScale / 3));
  camera.aspect = mirrorCam.aspect = W / H; camFit = W < H ? Math.min(1.8, Math.pow(H / W, .6)) : 1; // a tall phone screen: step back so the sides fit
  camera.updateProjectionMatrix(); mirrorCam.updateProjectionMatrix();
}

// ---------- lights ----------
const hemi = new THREE.HemisphereLight(0x7a8cae, 0x2a2418, 2.6); scene.add(hemi);
const moon = new THREE.DirectionalLight(0xa8bcdc, 3.2);
moon.castShadow = true; moon.shadow.mapSize.setScalar(TIER === 'lo' ? 1024 : 2048); // a pc keeps the 2048 it had; a phone a quarter of that memory
Object.assign(moon.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 1, far: 90 });
moon.shadow.bias = -0.0005; scene.add(moon, moon.target);
const lantern = new THREE.PointLight(0xffa050, 19, 15, 1.35); scene.add(lantern);

// ---------- painted textures ----------
// seamless pictures in textures/ground/ (1024 on a pc, 512 on a phone). A textured material is built off to the side and swapped in
// when ready, so nothing stalls; if anything fails the plain material stays.
const TX_LO = TIER === 'lo', TXL = new THREE.TextureLoader(), uHeat = { value: 0 };
const txLoad = files => Promise.all(files.map(f => TXL.loadAsync(`./textures/ground/${f}_${TX_LO ? 512 : 1024}.webp`).then(t => {
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(TX_LO ? 2 : 8, renderer.capabilities.getMaxAnisotropy()); return t; })));
async function txSwap(mesh, m) {
  const probe = new THREE.Mesh(mesh.geometry, m); probe.receiveShadow = mesh.receiveShadow;
  await renderer.compileAsync(probe, camera, scene); const old = mesh.material; mesh.material = m; old.dispose();
}
let cryptTexP = null; // the crypt stone set, loaded once (see cryptTex)
const txAvg = a => `vec3(${a.join(', ')})`;
// Morvrax's crater on The Brimstone Tarn: burnt black ground, glowing cracks, heat
const SCORCH = (() => {
  if (!ATILE) return null; const c = (ATILE.camps || []).find(c => c.boss && (c.kinds || []).includes('morvrax')); if (!c) return null;
  const mk = (ATILE.marks || []).find(m => /crater/i.test(m.n) && Math.hypot(m.x - c.x, m.z - c.z) < (m.r || 0));
  return { x: c.x, z: c.z, r: mk ? mk.r : 26 };
})();
const scorchAt = (x, z) => SCORCH ? 1 - smooth(SCORCH.r * .72, SCORCH.r * .95, Math.hypot(x - SCORCH.x, z - SCORCH.z) + (fbm(x * .15 + 11, z * .15 - 5) - .45) * 9) : 0; // a ragged edge

// ---------- ground ----------
const tintAt = r => .5 * smooth(68, 80, r) + .5 * smooth(116, 130, r); // 0 meadow · .5 haunted fen · 1 heath
const TINT = (x, z, r) => ATILE ? ATILE.P[tileAt(x, z) + 2] / 255 : tintAt(r); // a tile paints its own land
const PLAZA = (x, z, r, a, b) => ATILE ? ATILE.P[tileAt(x, z) + 3] / 255 : r < a ? smooth(a, b, r) : 0; // cobbles
{
  const g = new THREE.PlaneGeometry(SIZE, SIZE, SIZE, SIZE); g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position, cols = new Float32Array(pos.count * 3), c = new THREE.Color(), tmp = new THREE.Color();
  const gw = new Float32Array(pos.count * 3), gz = new Float32Array(pos.count * 3), gs = new Float32Array(pos.count); // texture weights: path, cobbles, mud · fen, heath, variation
  for (let i = 0; i < pos.count; i++) {
    const x = Math.round(pos.getX(i)), z = Math.round(pos.getZ(i)), k = gi(x, z), r = Math.hypot(x, z), tn = TINT(x, z, r);
    pos.setY(i, HGT[k]);
    const moss = fbm(x * .09 + 3, z * .09 - 7), wet = WET[k], sp = .6 + vnoise(x * 1.7, z * 1.7) * .5 + hash2(x * 3.1, z * 2.7) * .35;
    c.setRGB(lerp(.05, .035, moss), lerp(.05, .07, moss), lerp(.04, .035, moss));
    if (tn > 0) c.multiply(tmp.setRGB(lerp(1, .85, Math.min(1, tn * 2)) * lerp(1, 1.5, Math.max(0, tn * 2 - 1)), lerp(1, .95, Math.min(1, tn * 2)) * lerp(1, .9, Math.max(0, tn * 2 - 1)), lerp(1, 1.2, Math.min(1, tn * 2)) * lerp(1, .6, Math.max(0, tn * 2 - 1))));
    c.multiplyScalar(sp * (1 - wet * .8));
    const pd = RD[k];
    const kk = pd < 2.6 ? clamp((2.6 - pd) / .9, 0, 1) : 0;
    if (kk) { const v = .09 + hash2(x * 5.3, z * 4.9) * .09; c.lerp(tmp.setRGB(v, v * .96, v * .9), kk); }
    const pa = PLAZA(x, z, r, 13, 11); if (pa > 0) { const v = (.055 + ((x + z) & 1) * .018 + hash2(x, z) * .035) * (ATILE ? pa : smooth(13, 10, r)); c.lerp(tmp.setRGB(v * 1.05, v, v * .92), pa); }
    cols.set([c.r, c.g, c.b], i * 3);
    gw.set([kk * (1 - pa), pa, clamp(wet * 4, 0, 1) * (1 - pa) * (1 - kk)], i * 3);
    gs[i] = scorchAt(x, z);
    gz.set([Math.min(1, tn * 2) * (1 - Math.max(0, tn * 2 - 1)), Math.max(0, tn * 2 - 1), .75 + moss * .5], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3)); g.setAttribute('gw', new THREE.BufferAttribute(gw, 3)); g.setAttribute('gz', new THREE.BufferAttribute(gz, 3)); g.setAttribute('gs', new THREE.BufferAttribute(gs, 1)); g.computeVertexNormals();
  const ground = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }));
  ground.receiveShadow = true; ground.name = 'ground'; scene.add(ground);
  // painted ground textures (textures/ground/): the picture brings the detail, the vertex colour above keeps the brightness and the zone tint
  // (each picture is divided by its own average colour). Until all six are loaded and compiled (or if one fails) the plain ground stays.
  const GT = [['grass', 'gras', [.160, .102, .042]], ['path', 'pad', [.161, .094, .038]], ['cobbles', 'keien', [.160, .105, .054]],
    ['fen', 'veen', [.057, .049, .027]], ['heath', 'heide', [.094, .049, .019]], ['mud', 'modder', [.092, .056, .027]]]; // [uniform, file, average in linear light]
  if (SCORCH) GT.push(['scorch', 'verbrand', [.035, .026, .018]]); // its own dark colour is kept, not divided out
  txLoad(GT.map(G => G[1])).then(T => {
    const U = { gScale: { value: 4 }, gTime: uHeat, gArena: { value: new THREE.Vector3(SCORCH?.x ?? 0, SCORCH?.z ?? 0, SCORCH?.r ?? 0) } };
    T.forEach((t, i) => { U['gT' + GT[i][0]] = { value: t }; });
    const m = new THREE.MeshLambertMaterial({ vertexColors: true }), avg = n => txAvg(GT.find(G => G[0] === n)[2]);
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 gw, gz; attribute float gs; varying vec3 vGw, vGz; varying vec2 vGp; varying float vGs;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGw = gw; vGz = gz; vGs = gs; vGp = (modelMatrix * vec4(position, 1.)).xz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform sampler2D gTgrass, gTpath, gTcobbles, gTfen, gTheath, gTmud${SCORCH ? ', gTscorch' : ''}; uniform float gScale, gTime; uniform vec3 gArena; varying vec3 vGw, vGz; varying vec2 vGp; varying float vGs;
// a pc mixes a second sample at another size and angle to hide the repeat; a phone takes one sample to save fill rate
vec3 gTile(sampler2D t, vec2 uv, float m) {${TX_LO ? ' return texture2D(t, uv).rgb;' : ' vec2 r = mat2(.8, -.6, .6, .8) * uv * .63 + vec2(.31, .77); return mix(texture2D(t, uv).rgb, texture2D(t, r).rgb, m);'} }`)
        .replace('#include <map_fragment>', `
  vec2 uv = vGp / gScale; float m = smoothstep(.9, 1.1, vGz.z);
  vec3 c = gTile(gTgrass, uv, m) / ${avg('grass')};   // only the pictures a spot uses are read
  if (vGz.x > .01) c = mix(c, gTile(gTfen, uv, m) / ${avg('fen')}, vGz.x);
  if (vGz.y > .01) c = mix(c, gTile(gTheath, uv, m) / ${avg('heath')}, vGz.y);
  if (vGw.z > .01) c = mix(c, gTile(gTmud, uv * 1.1, m) / ${avg('mud')}, vGw.z);
  if (vGw.x > .01) c = mix(c, gTile(gTpath, uv * .9, m) / ${avg('path')}, vGw.x);
  if (vGw.y > .01) c = mix(c, texture2D(gTcobbles, uv * 1.6).rgb / ${avg('cobbles')}, vGw.y);
  diffuseColor.rgb *= c;
  float gS = 0.; vec3 gSc = vec3(0.);${SCORCH ? `
  // the burnt crater: a ragged edge, the ground shimmers in the heat, cracks glow in slow waves
  gS = vGs;   // the crater's weight with its ragged edge, the same one that keeps grass out
  if (gS > .01) gSc = texture2D(gTscorch, uv + vec2(sin(vGp.y * 1.7 + gTime * 3.1), cos(vGp.x * 1.9 + gTime * 2.7)) * .01 * gS).rgb;` : ''}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
  if (gS > .01) diffuseColor.rgb = mix(diffuseColor.rgb, gSc * .8, gS);`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  if (gS > .01) totalEmissiveRadiance += vec3(1., .3, .07) * 1.8 * smoothstep(.04, .25, gSc.r - gSc.b * 1.3) * gS * (.6 + .4 * sin(gTime * 2.2 - distance(vGp, gArena.xy) * .35));`);
    };
    return txSwap(ground, m);
  }).catch(e => console.warn('ground textures stay off:', e));
}
// world texture for the grass shader: height, grass density, reed density, zone tint
const worldTex = (() => {
  const d = new Uint16Array(GN * GN * 4), H = THREE.DataUtils.toHalfFloat;
  for (let z = -HALF; z <= HALF; z++) for (let x = -HALF; x <= HALF; x++) {
    const k = gi(x, z), r = Math.hypot(x, z), wet = WET[k], moss = fbm(x * .09 + 3, z * .09 - 7);
    const grassD = (wet < .03 ? 1 : 0) * smooth(1.7, 2.7, RD[k]) * clamp(.35 + moss * .9, 0, 1) * (ATILE ? 1 - PLAZA(x, z) : r < 13 ? 0 : r < 27 ? .55 : 1);
    const reedD = wet > .02 && wet < .45 && scorchAt(x, z) < .1 ? .95 : 0;
    d[k * 4] = H(HGT[k]); d[k * 4 + 1] = H(grassD * (1 - Math.min(1, scorchAt(x, z) * 1.5))); d[k * 4 + 2] = H(reedD); d[k * 4 + 3] = H(TINT(x, z, r));
  }
  const t = new THREE.DataTexture(d, GN, GN, THREE.RGBAFormat, THREE.HalfFloatType);
  t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
})();

// ---------- grass: one tile of blades that wraps around the player, heights read from the world texture ----------
const TILE = 88;
const uTime = { value: 0 }, uPlayer = { value: new THREE.Vector3() }, uWorld = { value: worldTex };
const uFlat = { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, 0, -99)) }; let flatI = 0;
function flattenGrass(x, z, r) { uFlat.value[flatI++ % 8].set(x, z, r, now); }
function bladeGeo(w) {
  const g = new THREE.BufferGeometry();
  const v = [-w, 0, 0, w, 0, 0, -w * .8, .33, 0, w * .8, .33, 0, -w * .45, .66, 0, w * .45, .66, 0, 0, 1, 0];
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(7).fill([0, 1, 0]).flat(), 3));
  g.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4, 4, 5, 6]);
  return g;
}
function grassMaterial(ch) {
  const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  m.onBeforeCompile = sh => {
    sh.uniforms.uTime = uTime; sh.uniforms.uPlayer = uPlayer; sh.uniforms.uFlat = uFlat; sh.uniforms.tWorld = uWorld;
    sh.vertexShader = 'uniform float uTime; uniform vec3 uPlayer; uniform vec4 uFlat[8]; uniform sampler2D tWorld;\n' + sh.vertexShader.replace('#include <project_vertex>', `
      vec2 base = vec2(instanceMatrix[3][0], instanceMatrix[3][2]);
      vec2 wp = uPlayer.xz + mod(base - uPlayer.xz + ${TILE / 2}., ${TILE}.) - ${TILE / 2}.;
      vec4 wd = texture2D(tWorld, (wp + ${HALF + .5}) / ${GN}.);
      float rnd = fract(sin(dot(base, vec2(12.9898, 78.233))) * 43758.5453);
      vec2 rel = abs(wp - uPlayer.xz);
      float show = step(rnd, wd.${ch}) * smoothstep(${TILE / 2}., ${TILE / 2 - 10}., max(rel.x, rel.y));
      vec4 mvPosition = instanceMatrix * vec4(transformed * vec3(1., show, 1.), 1.0);
      mvPosition.xz += wp - base; mvPosition.y += wd.r;
      float hh = position.y;
      #if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )
      vColor.rgb *= mix(.18, 1.2, hh * hh);
      vColor.rgb *= wd.a < .5 ? mix(vec3(1.), vec3(.66, .82, 1.12), wd.a * 2.) : mix(vec3(.66, .82, 1.12), vec3(1.5, .95, .55), wd.a * 2. - 1.);
      #endif
      vec2 dd = mvPosition.xz - uPlayer.xz; float dl = length(dd);
      float push = smoothstep(1.9, 0.0, dl);
      mvPosition.xz += normalize(dd + 0.0001) * push * hh * 0.9;
      mvPosition.y -= push * hh * 0.35;
      for (int k = 0; k < 8; k++) {
        vec4 f = uFlat[k]; float age = uTime - f.w; if (age < 0. || age > 3.) continue;
        vec2 fd = mvPosition.xz - f.xy; float fl = length(fd);
        float k2 = smoothstep(f.z, f.z * .3, fl) * (age < .12 ? age / .12 : 1. - smoothstep(1.2, 3., age));
        mvPosition.xz += normalize(fd + .0001) * k2 * hh * 1.1; mvPosition.y -= k2 * hh * .75;
      }
      float wv = sin(uTime * 1.7 + mvPosition.x * 0.35 + mvPosition.z * 0.2) * 0.22 + sin(uTime * 3.3 + mvPosition.x * 1.1 + mvPosition.z) * 0.06;
      mvPosition.x += wv * hh * hh; mvPosition.z += wv * 0.4 * hh * hh;
      vec3 wpos = mvPosition.xyz;
      mvPosition = modelViewMatrix * mvPosition;
      gl_Position = projectionMatrix * mvPosition;`).replace('#include <worldpos_vertex>', 'vec4 worldPosition = vec4(wpos, 1.0);');
    // light both sides of a blade like its front, so back faces don't turn grey-brown
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize(vNormal);');
  };
  return m;
}
function tileBlades(count, geo, ch, setup) {
  const mesh = new THREE.InstancedMesh(geo, grassMaterial(ch), count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
  for (let n = 0; n < count; n++) {
    const o = setup(c);
    q.setFromAxisAngle(up, R() * Math.PI); p.set((R() - .5) * TILE, -.02, (R() - .5) * TILE); s.set(o.w, o.h, o.w);
    m.compose(p, q, s); mesh.setMatrixAt(n, m); mesh.setColorAt(n, c);
  }
  mesh.receiveShadow = true; mesh.frustumCulled = false; scene.add(mesh); return mesh;
}
const grass = tileBlades(60000, bladeGeo(.055), 'g', c => { const k = R(); c.setRGB(lerp(.07, .15, k), lerp(.24, .42, k), lerp(.05, .09, k)); if (R() < .12) c.setRGB(.28, .27, .12); return { w: .8 + R() * .5, h: .45 + R() * .7 }; });
const reeds = tileBlades(9000, bladeGeo(.035), 'b', c => { c.setRGB(.3, .32, .16); return { w: 1, h: 1.1 + R() * .9 }; });

// ---------- static props: built as normal meshes, then merged per 40-unit chunk into a few draw calls ----------
const SB = new Map();
function addStatic(geo, m, col, flat, glow) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone(); g.applyMatrix4(m); if (flat) g.computeVertexNormals();
  const key = (glow ? 'g' : 's') + Math.floor((m.elements[12] + HALF) / 40) + ',' + Math.floor((m.elements[14] + HALF) / 40);
  let b = SB.get(key); if (!b) SB.set(key, b = { glow, pos: [], nor: [], col: [] });
  const p = g.attributes.position.array, n = g.attributes.normal.array;
  for (let i = 0; i < p.length; i++) { b.pos.push(p[i]); b.nor.push(n[i]); }
  for (let i = 0; i < p.length / 3; i++) b.col.push(col.r, col.g, col.b);
  g.dispose();
}
function bake(g) { if (MUTE) return; g.updateMatrixWorld(true); g.traverse(o => { if (o.isMesh) addStatic(o.geometry, o.matrixWorld, o.material.color, o.material.flatShading, o.material.isMeshBasicMaterial); }); }
function buildStatic(to = scene) { // the baked meshes go into `to` (the scene, or a group that can be taken away again)
  const sm = new THREE.MeshLambertMaterial({ vertexColors: true }), gm = new THREE.MeshBasicMaterial({ vertexColors: true });
  for (const b of SB.values()) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
    const m = new THREE.Mesh(g, b.glow ? gm : sm); if (!b.glow) m.castShadow = m.receiveShadow = true; to.add(m);
  }
  SB.clear();
}
const MC = {};
const lam = col => MC[col] ??= new THREE.MeshLambertMaterial({ color: col });
const glowM = col => MC['g' + col] ??= new THREE.MeshBasicMaterial({ color: col });
const box = (w, h, d, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); return m; };
function addTree(x, z) {
  const g = new THREE.Group(), bark = lam(0x2a2018);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(.12, .3, 4.2, 6), bark); trunk.position.y = 2.1; g.add(trunk);
  for (let k = 0; k < 5; k++) {
    const br = new THREE.Mesh(new THREE.CylinderGeometry(.03, .09, 1.6 + S(), 4), bark);
    const a = S() * Math.PI * 2; br.position.set(Math.cos(a) * .4, 2.6 + S() * 1.4, Math.sin(a) * .4);
    br.rotation.set(Math.sin(a) * .9, 0, -Math.cos(a) * .9); g.add(br);
  }
  g.position.set(x, heightAt(x, z), z); g.rotation.y = S() * 6; seedPut('tree', x, z, g, { x, z, r: .5 });
}
// pollard willow (knotwilg): a stubby trunk with a crown of straight young shoots, lining the ditches
function addWillow(x, z) {
  const g = new THREE.Group(), bark = lam(0x3a3024), shoot = lam(0x4a5a2a);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(.42, .36, 1.9, 7), bark); trunk.position.y = .95; trunk.rotation.z = (S() - .5) * .2; g.add(trunk);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(.55, 7, 5), bark); knob.position.y = 2; knob.scale.y = .6; g.add(knob);
  for (let k = 0; k < 11; k++) {
    const l = 1.4 + S() * 1.6, sh = new THREE.Mesh(new THREE.CylinderGeometry(.015, .04, l, 3), shoot), a = S() * 6.28, tilt = .15 + S() * .5;
    sh.position.set(Math.cos(a) * .3 + Math.cos(a) * Math.sin(tilt) * l / 2, 2.1 + Math.cos(tilt) * l / 2, Math.sin(a) * .3 + Math.sin(a) * Math.sin(tilt) * l / 2);
    sh.rotation.set(Math.sin(a) * tilt, 0, -Math.cos(a) * tilt); g.add(sh);
  }
  g.position.set(x, heightAt(x, z) - .05, z); g.rotation.y = S() * 6; seedPut('willow', x, z, g, { x, z, r: .55 });
}
function addDolmen(x, z, rot) {
  const g = new THREE.Group(), st = lam(0x6a6a62);
  for (const dx of [-1.1, 1.1]) { const b = box(.7, 1.5, .9, st, dx, .7, 0); b.rotation.z = (S() - .5) * .15; g.add(b); }
  const cap = box(3.2, .55, 1.4, st, 0, 1.65, 0); cap.rotation.z = .06; g.add(cap);
  g.position.set(x, heightAt(x, z), z); g.rotation.y = rot; bake(g);
  addBlocker({ x: x + Math.cos(rot) * 1.1, z: z - Math.sin(rot) * 1.1, r: .8 }); addBlocker({ x: x - Math.cos(rot) * 1.1, z: z + Math.sin(rot) * 1.1, r: .8 });
}
function addGrave(x, z) {
  const g = new THREE.Group(), st = lam(0x5a626c), h = .8 + S() * .6;
  g.add(box(.62, h, .16, st, 0, h / 2, 0));
  const top = new THREE.Mesh(new THREE.CylinderGeometry(.31, .31, .16, 12, 1, false, 0, Math.PI), st); top.rotation.set(Math.PI / 2, 0, Math.PI / 2); top.position.y = h; g.add(top);
  g.position.set(x, heightAt(x, z) - .05, z); g.rotation.set((S() - .5) * .25, (S() - .5) * .5, (S() - .5) * .25);
  bake(g); addBlocker({ x, z, r: .4 });
}
const boulderMat = new THREE.MeshLambertMaterial({ color: 0x4e5258, flatShading: true });
function addBoulder(x, z, s) {
  const geo = new THREE.IcosahedronGeometry(1, 1), pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) { const k = .75 + hash2(pos.getX(i) * 7 + x, pos.getZ(i) * 7 + z) * .45; pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k * .7, pos.getZ(i) * k); }
  const m = new THREE.Mesh(geo, boulderMat);
  m.scale.setScalar(s); m.position.set(x, heightAt(x, z) + s * .15, z); m.rotation.y = S() * 6;
  seedPut('boulder', x, z, m, { x, z, r: s * .9 });
}
// a gabled house: whitewashed or brick walls, dark thatch, warm lit windows
function houseGroup(L, D, H, wall, opt = {}) {
  const g = new THREE.Group(), roofM = lam(opt.roof ?? 0x6a5638), RH = opt.rh ?? D * .62, ov = .35;
  g.add(box(L, H, D, lam(wall), 0, H / 2, 0));
  const rg = new THREE.BufferGeometry(), x0 = -L / 2 - ov, x1 = L / 2 + ov, e = D / 2 + ov, y0 = H - .15, y1 = H + RH;
  const tri = [[x0, y0, e], [x1, y0, e], [x1, y1, 0], [x0, y0, e], [x1, y1, 0], [x0, y1, 0], [x1, y0, -e], [x0, y0, -e], [x0, y1, 0], [x1, y0, -e], [x0, y1, 0], [x1, y1, 0],
    [x0, y0, -e], [x0, y0, e], [x0, y1, 0], [x1, y0, e], [x1, y0, -e], [x1, y1, 0]];
  rg.setAttribute('position', new THREE.Float32BufferAttribute(tri.flat(), 3)); rg.computeVertexNormals();
  g.add(new THREE.Mesh(rg, new THREE.MeshLambertMaterial({ color: roofM.color, flatShading: true, side: THREE.DoubleSide })));
  // gable end walls under the roof
  const gg = new THREE.BufferGeometry(), gx = L / 2 - .01, ge = D / 2;
  gg.setAttribute('position', new THREE.Float32BufferAttribute([gx, H, ge, gx, H, -ge, gx, y1 - .1, 0, -gx, H, -ge, -gx, H, ge, -gx, y1 - .1, 0], 3)); gg.computeVertexNormals();
  g.add(new THREE.Mesh(gg, new THREE.MeshLambertMaterial({ color: new THREE.Color(wall), flatShading: true })));
  g.add(box(.9, 1.7, .08, lam(0x2a1a10), 0, .85, D / 2 + .03));
  const win = glowM(0xffb050);
  for (const sx of [-1, 1]) g.add(box(.6, .55, .06, win, sx * L * .3, H * .6, D / 2 + .03));
  for (const sx of [-1, 1]) g.add(box(.06, .55, .6, win, sx * (L / 2 + .03), H * .6, 0));
  if (opt.chimney !== false) g.add(box(.5, 1.6, .5, lam(0x4a3428), L * .3, H + RH * .6, -D * .15));
  return g;
}
function placeHouse(g, x, z, L, D) {
  const rot = Math.atan2(-x, -z); g.position.set(x, heightAt(x, z), z); g.rotation.y = rot; bake(g);
  const ax = Math.cos(rot), az = -Math.sin(rot);
  for (const k of [-1, 0, 1]) addBlocker({ x: x + ax * k * L / 3, z: z + az * k * L / 3, r: D / 2 + .25 });
}

// ---------- Zwartveen: the village on its terp ----------
MUTE = !!ATILE;
const polar = (a, r) => [Math.cos(a * Math.PI / 180) * r, Math.sin(a * Math.PI / 180) * r];
const SHOPS = { aaltje: -41, wubbe: 93, jelte: -127, trijntje: 28, kist: -27, pakhuis: -155 }; // angles (deg) around the plaza, between the roads
for (const S of RU.CSET_SHOPS) SHOPS[S.id] = S.a; // the class shops (rules.js: the server knows where they stand)
SHOPS.markt = RU.MARKET_A; /* the Market Board (rules.js) */
const LAMPS = [];
{
  // the three shops face the plaza
  const [ax, az] = polar(SHOPS.aaltje, 17.5); const ap = houseGroup(6, 5, 2.8, 0x7a7466); placeHouse(ap, ax, az, 6, 5);
  const [sx, sz] = polar(SHOPS.wubbe, 17.5); const sm = houseGroup(7, 5.5, 2.6, 0x5a3428, { roof: 0x4a4440 }); placeHouse(sm, sx, sz, 7, 5.5);
  const [jx, jz] = polar(SHOPS.jelte, 17.5); const wh = houseGroup(5.5, 5, 3.2, 0x6a6458, { roof: 0x4a5660 }); placeHouse(wh, jx, jz, 5.5, 5);
  // more homes around the edge of the terp
  for (const [a, r, L, D, col] of [[30, 18, 6, 5, 0x7a7466], [165, 18, 6.5, 5, 0x5a3428], [-75, 25, 5.5, 4.5, 0x6a6458], [-8, 24, 6, 5, 0x5a3428], [70, 25, 5, 4.5, 0x7a7466], [118, 25, 6, 5, 0x6a6458], [-150, 24, 6, 5, 0x7a7466], [-108, 26, 5, 4.5, 0x5a3428], [190, 26, 5.5, 4.5, 0x6a6458]]) {
    const [x, z] = polar(a, r); if (nearRoad(x, z, Math.max(L, D) * .6 + 2.5)) continue;
    placeHouse(houseGroup(L, D, 2.6 + S() * .6, col), x, z, L, D);
  }
  // the well in the middle of the plaza
  const w = new THREE.Group(), st = lam(0x6a665c), wood = lam(0x3a2a1c);
  const ringG = new THREE.CylinderGeometry(1.1, 1.2, .9, 14, 1, true); w.add(new THREE.Mesh(ringG, new THREE.MeshLambertMaterial({ color: st.color, side: THREE.DoubleSide })));
  w.children[0].position.y = .45; w.add(box(.15, 2.4, .15, wood, -1, 1.2, 0), box(.15, 2.4, .15, wood, 1, 1.2, 0), box(2.4, .12, .12, wood, 0, 2.3, 0));
  for (const sz of [-1, 1]) { const pl = box(2.7, .08, 1.05, lam(0x2e2418), 0, 2.62, sz * .42); pl.rotation.x = sz * .55; w.add(pl); }
  const wl = new THREE.Mesh(new THREE.CircleGeometry(1.05, 14), lam(0x1a2a3a)); wl.rotation.x = -Math.PI / 2; wl.position.y = .55; w.add(wl);
  w.position.set(0, heightAt(0, 0), 0); bake(w); addBlocker({ x: 0, z: 0, r: 1.3 });
  // smithy: anvil and forge in front of Wubbe's house
  const [fx, fz] = polar(SHOPS.wubbe, 12.4), f = new THREE.Group();
  f.add(box(1.6, .8, 1.2, lam(0x4a4440), 0, .4, 0), box(1.2, .12, .8, glowM(0xff6a20), 0, .82, 0), box(.5, .5, .3, lam(0x2a2a2c), 1.6, .55, .3), box(.3, .45, .25, lam(0x3a3020), 1.6, .22, .3));
  f.position.set(fx + 1.5, heightAt(fx, fz), fz); f.rotation.y = Math.atan2(-fx, -fz); bake(f); addBlocker({ x: fx + 1.5, z: fz, r: 1 });
  LAMPS.push({ x: fx + 1.5, y: 1.4, z: fz, c: 0xff6a20, i: 12, forge: true });
  // apothecary stall: a table with glowing bottles
  const [px, pz] = polar(SHOPS.aaltje, 12.6), t = new THREE.Group();
  t.add(box(2.2, .08, .9, lam(0x4a3420), 0, .9, 0), box(.1, .9, .1, lam(0x3a2a1c), -1, .45, -.35), box(.1, .9, .1, lam(0x3a2a1c), 1, .45, .35), box(.1, .9, .1, lam(0x3a2a1c), -1, .45, .35), box(.1, .9, .1, lam(0x3a2a1c), 1, .45, -.35));
  for (let k = 0; k < 7; k++) { const b = new THREE.Mesh(new THREE.CylinderGeometry(.07, .09, .26, 6), glowM([0xff4a3a, 0x4a7aff, 0x6aff8a][k % 3])); b.position.set(-.9 + k * .3, 1.07, (k % 2 - .5) * .3); t.add(b); }
  t.position.set(px + 1.6, heightAt(px, pz), pz - 1.2); t.rotation.y = Math.atan2(-px, -pz); bake(t); addBlocker({ x: px + 1.6, z: pz - 1.2, r: 1.1 });
  // bounty board
  const [bx, bz] = polar(SHOPS.jelte, 12.2), bb = new THREE.Group();
  bb.add(box(.12, 2.2, .12, wood, -.9, 1.1, 0), box(.12, 2.2, .12, wood, .9, 1.1, 0), box(2, 1.1, .08, lam(0x4a3828), 0, 1.6, 0));
  for (let k = 0; k < 5; k++) bb.add(box(.36, .44, .02, glowM(0x8a8676), -.7 + k * .35, 1.55 + (k % 2) * .18, .06));
  bb.position.set(bx - 1.8, heightAt(bx, bz), bz + .6); bb.rotation.y = Math.atan2(-bx, -bz); bake(bb); addBlocker({ x: bx - 1.8, z: bz + .6, r: 1 });
  // the class shops: a stall under a banner in the class colour
  for (const S of RU.CSET_SHOPS) {
    const [cx, cz] = polar(S.a, 12.6), st = new THREE.Group(), cl = lam({ turf: 0x8a2a22, herb: 0x4a3a5a, poach: 0x3a4a2a }[S.cls]);
    st.add(box(2.2, .08, .9, lam(0x4a3420), 0, .9, 0), box(.1, .9, .1, wood, -1, .45, -.35), box(.1, .9, .1, wood, 1, .45, .35), box(.1, .9, .1, wood, -1, .45, .35), box(.1, .9, .1, wood, 1, .45, -.35),
      box(.12, 2.7, .12, wood, -1.15, 1.35, -.45), box(.12, 2.7, .12, wood, 1.15, 1.35, -.45), box(2.5, .1, .1, wood, 0, 2.65, -.45), box(2.1, 1.1, .04, cl, 0, 2.02, -.47), box(.5, .5, .05, glowM(0xe8c060), 0, 2.05, -.44));
    st.position.set(cx, heightAt(cx, cz), cz); st.rotation.y = Math.atan2(-cx, -cz); bake(st); addBlocker({ x: cx, z: cz, r: 1.1 });
  }
  // lantern posts around the plaza
  for (const a of [-84, 0, 62, 140, -160]) {
    const [x, z] = polar(a, 9.5); if (pathD(x, z) < 2) continue;
    const p = new THREE.Group(); p.add(box(.14, 2.6, .14, lam(0x1e1a16), 0, 1.3, 0), box(.32, .38, .32, glowM(0xffc070), 0, 2.75, 0));
    p.position.set(x, heightAt(x, z), z); bake(p); addBlocker({ x, z, r: .25 }); LAMPS.push({ x, y: 2.9, z, c: 0xffa050, i: 14 });
  }
}
// windmills: the polder's landmark, sails turning in the night wind
const mills = [];
function addMill(x, z) { if (MUTE) return;
  const g = new THREE.Group(), body = lam(0x5e564c);
  const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 2.5, 8, 8), body); tower.position.y = 4; g.add(tower);
  const gallery = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, .15, 8), lam(0x2a2420)); gallery.position.y = 3.2; g.add(gallery);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(1.8, 2, 8), lam(0x2a2420)); cap.position.y = 9; g.add(cap);
  g.add(box(.9, 1.6, .1, lam(0x1a1410), 0, .8, 2.3), box(.4, .4, .1, glowM(0xffb050), 0, 5, 1.95));
  g.position.set(x, heightAt(x, z), z); g.rotation.y = Math.atan2(-x, -z); bake(g); addBlocker({ x, z, r: 2.6 });
  const sails = new THREE.Group(), sm = new THREE.MeshLambertMaterial({ color: 0x8a8070, side: THREE.DoubleSide });
  for (let k = 0; k < 4; k++) { const arm = new THREE.Group(); arm.rotation.z = k * Math.PI / 2; const sp = box(.18, 6.4, .12, lam(0x3a2a1c), 0, 3.2, 0), sail = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 5.2), sm); sail.position.set(.65, 3.6, 0); arm.add(sp, sail); sails.add(arm); }
  const hub = new THREE.Group(); hub.position.set(x, heightAt(x, z) + 8.2, z); hub.rotation.y = g.rotation.y; scene.add(hub);
  sails.position.z = 2.2; hub.add(sails); sails.traverse(o => { o.castShadow = true; }); mills.push(sails);
}
addMill(38, -36); addMill(-58, 64);
// the boss ruins in the far north
{
  const st = lam(0x5a5850);
  for (let k = 0; k < 26; k++) {
    const a = k / 26 * Math.PI * 2; if (Math.abs(Math.sin(a) - 1) < .02 || (a > Math.PI * .38 && a < Math.PI * .62)) continue; // opening to the south road
    const x = ARENA.x + Math.cos(a) * ARENA.r, z = ARENA.z + Math.sin(a) * ARENA.r, h = 1.2 + fbm(k * .7, 3) * 5 + (k % 5 === 0 ? 3 : 0);
    const b = box(3.6, h, 1.5, st, 0, h / 2, 0); b.position.set(x, heightAt(x, z) + h / 2, z); b.rotation.y = -a + Math.PI / 2; bake(b); addBlocker({ x, z, r: 1.6 });
  }
  addDolmen(ARENA.x, ARENA.z - 7, 0);
}

// ---------- De Turfkuil: a crypt under the hunebed heath, built far east of the polder and reached by stairs ----------
const DUN = { x0: 1000, z0: 0, T: 4, map: [
  '###############',
  '#S..#.........#',
  '#...+...c.....#',
  '#...#.........#',
  '##+####+#######',
  '#.....#.......#',
  '#..c..+...c...#',
  '#.....#.......#',
  '###+######+####',
  '#.........#...#',
  '#....c....+.c.#',
  '#.........#...#',
  '#####+#########',
  '#.............#',
  '#......B......#',
  '#.............#',
  '###############'] };
const DUN2 = { x0: 1100, z0: 0, T: 4, map: [
  '###############',
  '#.....#S#.....#',
  '#..c..#.#..c..#',
  '#.....+.+.....#',
  '###+###.###+###',
  '#.....#.#.....#',
  '#..c..+.+..c..#',
  '#.....#.#.....#',
  '###+###+###+###',
  '#.............#',
  '#..c.......c..#',
  '#.............#',
  '######+########',
  '#.............#',
  '#......B......#',
  '#.............#',
  '###############'] };
// a map tile can have its own crypt (tile.json entrances): it takes the place of The Undercroft (x 1000)
const TILE_DUNS = {
  // under Deepdelve Mine in the Iron Hills: propped tunnels, amber lamps, and the Basilisk Queen's nest at the bottom
  basiliskslair: { n: "The Basilisk's Lair", lv: [36, 40], boss: ['basiliskqueen', 42], pal: { wall: 0x5a5048, cap: 0x7a6e60, torch: 0xffb060, light: 0xffb060, floor: [.9, .85, .8] },
    kinds: [['veenlijk', 'veenlijk', 'nekker'], ['giant', 'veenlijk'], ['turfgraver', 'nekker', 'nekker'], ['giant', 'giant']],
    map: ['###############',
      '#...#..S..#...#',
      '#.c.+.....+.c.#',
      '#...#.....#...#',
      '##+####.####+##',
      '#.....#.#.....#',
      '#..c..+.+..c..#',
      '#.....#.#.....#',
      '###.###.###.###',
      '#.....#.#.....#',
      '#..c..+.+..c..#',
      '#.....#.#.....#',
      '#####.#+#.#####',
      '#.............#',
      '#.....c.c.....#',
      '######.#.######',
      '#.............#',
      '#......B......#',
      '#.............#',
      '###############'] },
  // the twisted tower of Castle Wyvernrest: the end of the world's road, where the Wyvern Lord waits at the top
  wyvernspire: { n: "The Wyvern's Spire", lv: [44, 48], boss: ['wyvernlord', 50], pal: { wall: 0x3a3442, cap: 0x5a4e66, torch: 0xc070ff, light: 0xc070ff, floor: [.85, .8, .95] },
    kinds: [['giant', 'giant', 'veenlijk'], ['turfgraver', 'giant'], ['nekker', 'nekker', 'witte', 'witte'], ['giant', 'turfgraver', 'veenlijk']],
    map: ['###############',
      '######.S.######',
      '#####.....#####',
      '####..c.c..####',
      '###.........###',
      '###.###+###.###',
      '#.....#.#.....#',
      '#..c..+.+..c..#',
      '#.....#.#.....#',
      '##+#######+####',
      '#.............#',
      '#..c...c...c..#',
      '#.............#',
      '######.+.######',
      '####.......####',
      '###...c.c...###',
      '###.........###',
      '#####+###+#####',
      '#.............#',
      '#.............#',
      '#......B......#',
      '#.............#',
      '###############'] },
  barrowhalls: { n: 'The Barrow Halls', lv: [20, 24], boss: ['barrowking', 25], mound: true, pal: { wall: 0x8a8a80, cap: 0xd8d4c4, torch: 0xb8ffd0, light: 0x8affc0, floor: [.95, 1, .95] },
    kinds: [['ghost', 'ghost', 'witte'], ['veenlijk', 'veenlijk', 'ghost'], ['giant', 'ghost', 'ghost'], ['witte', 'witte', 'veenlijk']],
    map: ['###############',
      '#....#.S.#....#',
      '#..c.+...+.c..#',
      '#....#...#....#',
      '##+###.#.###+##',
      '#....#...#....#',
      '#..c.+.c.+.c..#',
      '#....#...#....#',
      '#####+#.#+#####',
      '#.............#',
      '#..c.......c..#',
      '#.............#',
      '#######+#######',
      '#.............#',
      '#......B......#',
      '#.............#',
      '###############'] },
};
const TENT = ATILE && (ATILE.entrances || []).find(e => e && Object.hasOwn(TILE_DUNS, e.id) && Number.isFinite(e.x) && Number.isFinite(e.z)), TDUN = TENT ? TILE_DUNS[TENT.id] : null;
if (TDUN) { DUN.map = TDUN.map; ZONE_X[5] = { n: TDUN.n, sub: `crypt · level ${TDUN.lv[0]}–${TDUN.boss[1]}` }; }
const dSolid = (i, j, D = DUN) => ((D.map[j] || '')[i] || '#') === '#';
const dPos = (i, j, D = DUN) => [D.x0 + (i + .5) * D.T, D.z0 + (j + .5) * D.T];
const dunOf = x => x > 1090 ? DUN2 : DUN;
const wallAt = (x, z) => { if (!inDun(x)) return false; const D = dunOf(x); return dSolid(Math.floor((x - D.x0) / D.T), Math.floor((z - D.z0) / D.T), D); };
let ENT, ENTN, DEXIT, ENT2, ENTN2;
{
  // the way down: a hunebed doorway over a dark stairwell, just off the west road
  const rp = ROADS[2], k = rp.findIndex(p => Math.hypot(p[0], p[1]) > 112), [px, pz] = rp[k], [qx, qz] = rp[k + 1], L = Math.hypot(qx - px, qz - pz);
  const nx = -(qz - pz) / L, nz = (qx - px) / L, th = Math.atan2(-nx, -nz);
  ENT = { x: px + nx * 8, z: pz + nz * 8 }; ENTN = { x: nx, z: nz };
  const g = new THREE.Group(), st = lam(0x6a6a62);
  g.add(box(.9, 2.4, 1, st, -1.6, 1.2, 0), box(.9, 2.4, 1, st, 1.6, 1.2, 0), box(4.4, .7, 1.4, st, 0, 2.7, 0), box(2.3, .06, 2.4, glowM(0x020202), 0, .05, 1.4));
  for (let s = 0; s < 3; s++) g.add(box(2.3, .08, .3, lam(0x3a3834), 0, .1, .5 + s * .7));
  g.position.set(ENT.x, heightAt(ENT.x, ENT.z), ENT.z); g.rotation.y = th; bake(g);
  for (const sd of [-1, 1]) { addBlocker({ x: ENT.x + Math.cos(th) * 1.6 * sd, z: ENT.z - Math.sin(th) * 1.6 * sd, r: .6 }); LAMPS.push({ x: ENT.x + Math.cos(th) * 2.4 * sd, y: 2, z: ENT.z - Math.sin(th) * 2.4 * sd, c: 0xff8a30, i: 8, forge: true }); }
  for (const sd of [-1, 1]) { const t = new THREE.Group(); t.add(box(.12, 1.8, .12, lam(0x2a2018), 0, .9, 0), box(.22, .26, .22, glowM(0xffa040), 0, 1.9, 0)); t.position.set(ENT.x + Math.cos(th) * 2.4 * sd, heightAt(ENT.x, ENT.z), ENT.z - Math.sin(th) * 2.4 * sd); bake(t); }
  ENT.tx = ENT.x - nx * 1.4; ENT.tz = ENT.z - nz * 1.4; // the stairwell itself
  buildCrypt(DUN, { wall: 0x7a7262, cap: 0xc8bea0, torch: 0xffa040, light: 0xff8a30, floor: [1.05, 1, .9] }); DEXIT = DUN.exit;
}
function buildCrypt(D, P) {
  D.map.forEach((row, j) => [...row].forEach((c, i) => { if (c === 'S') { const [x, z] = dPos(i, j, D); D.exit = { x, z }; } }));
  if (MUTE) return; // an area from a tile builds only its own crypt
  // the crypt: low walls (so the camera can look in), torches, bones
  const T = D.T, HW = 2.4, bone = lam(0x8a8478), WL = []; // WL: wall blocks, drawn as one textured mesh below
  D.map.forEach((row, j) => [...row].forEach((c, i) => {
    const [x, z] = dPos(i, j, D);
    if (c === '#') {
      if (![[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]].some(([a, b]) => !dSolid(i + a, j + b, D))) return;
      WL.push(x, z);
      if (!dSolid(i, j + 1, D) && (i * 7 + j) % 3 === 0) { bake(box(.2, .3, .2, glowM(P.torch), x, 1.6, z + T / 2 + .1)); LAMPS.push({ x, y: 1.6, z: z + T / 2 + .6, c: P.light, i: 10, forge: true }); }
      return;
    }
    if (c === 'S') { for (let s = 0; s < 3; s++) bake(box(2.6, .2 + s * .25, .9, lam(0x3a3834), x, .1 + s * .12, z - 1.3 + s * .9 * 0)); bake(box(2.4, .05, 2.4, glowM(0x10284a), x, .04, z)); LAMPS.push({ x, y: 1.2, z, c: 0x6aa8ff, i: 6 }); }
    if (c === '.' && hash2(i * 3.1, j * 7.7) < .22) { const b = new THREE.Mesh(new THREE.CapsuleGeometry(.06, .4, 2, 4), bone); b.position.set(x + (hash2(i, j) - .5) * 2.5, .07, z + (hash2(j, i) - .5) * 2.5); b.rotation.set(Math.PI / 2, 0, hash2(i + j, j) * 6); bake(b); }
    if (c === '.' && hash2(i * 5.3, j * 2.9) < .06) { const cof = box(1, .5, 2.2, lam(0x3a2a1c), x + 1, .25, z); cof.rotation.y = hash2(i, j * 2) * 3; bake(cof); addBlocker({ x: x + 1, z, r: .9 }); }
  }));
  const W2 = D.map[0].length * T, H2 = D.map.length * T, fg = new THREE.PlaneGeometry(W2, H2, W2 / 2, H2 / 2); fg.rotateX(-Math.PI / 2);
  const fp = fg.attributes.position, fc = new Float32Array(fp.count * 3);
  for (let i = 0; i < fp.count; i++) { const x = fp.getX(i), z = fp.getZ(i), v = .025 + hash2(Math.floor(x / 2) * 1.3, Math.floor(z / 2) * 2.1) * .03 + vnoise(x * .4, z * .4) * .02; fc.set([v * P.floor[0], v * P.floor[1], v * P.floor[2]], i * 3); }
  fg.setAttribute('color', new THREE.BufferAttribute(fc, 3)); fg.computeVertexNormals();
  const floor = new THREE.Mesh(fg, new THREE.MeshLambertMaterial({ vertexColors: true })); floor.position.set(D.x0 + W2 / 2, 0, D.z0 + H2 / 2); floor.receiveShadow = true; scene.add(floor);
  // the wall blocks as one plain mesh per kind (positions copied out of one box): a software GPU stalled on the instanced version
  const blocks = (w, h, col, y) => { const b = new THREE.BoxGeometry(w, h, w).toNonIndexed(), bp = b.attributes.position.array, bn = b.attributes.normal.array, n = WL.length / 2;
    const P3 = new Float32Array(bp.length * n), N3 = new Float32Array(bp.length * n); b.dispose();
    for (let k = 0; k < n; k++) { N3.set(bn, k * bn.length); for (let j = 0; j < bp.length; j += 3) { const o = k * bp.length + j; P3[o] = bp[j] + WL[k * 2]; P3[o + 1] = bp[j + 1] + y; P3[o + 2] = bp[j + 2] + WL[k * 2 + 1]; } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P3, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N3, 3));
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: col })); m.castShadow = m.receiveShadow = true; scene.add(m); return m; };
  const walls = blocks(T, HW, P.wall, HW / 2), caps = blocks(T + .1, .14, P.cap, HW + .07);
  cryptTex().then(X => Promise.all([txSwap(floor, X.mat(true, 'floor', 4)), txSwap(walls, X.mat(false, 'wall', 3, P.wall)), txSwap(caps, X.mat(false, 'cap', 2, P.cap))]))
    .catch(e => console.warn('crypt textures stay off:', e));
}
// crypt stone: one set for every crypt, each picture divided by its own average, so each crypt keeps its own colour.
// Walls take the picture by world position (sides from the side, tops from above): no texture coordinates needed.
function cryptTex() {
  const CT = [['floor', 'cryptvloer', [.263, .228, .168]], ['wall', 'cryptmuur', [.254, .216, .157]], ['cap', 'dekstenen', [.290, .246, .180]]];
  return cryptTexP ??= txLoad(CT.map(C => C[1])).then(T => ({
    mat(vc, kind, scale, col = 0xffffff) {
      const i = CT.findIndex(C => C[0] === kind), m = new THREE.MeshLambertMaterial(vc ? { vertexColors: true } : { color: col });
      m.onBeforeCompile = sh => {
        sh.uniforms.cT = { value: T[i] };
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCw, vCn;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCw = (modelMatrix * vec4(transformed, 1.)).xyz; vCn = normalize(mat3(modelMatrix) * objectNormal);');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D cT; varying vec3 vCw, vCn;')
          .replace('#include <map_fragment>', `vec3 cA = abs(vCn); vec2 cU = (cA.y > .5 ? vCw.xz : cA.x > cA.z ? vCw.zy : vCw.xy) / ${scale.toFixed(1)};
  diffuseColor.rgb *= texture2D(cT, cU).rgb / ${txAvg(CT[i][2])};`);
      };
      m.customProgramCacheKey = () => 'cryptTex' + kind; // the scale and average are written into the shader: one program per kind
      return m;
    }
  }));
}
{
  // the way down to the drowned church: a ruined chapel with a stump of a bell tower, off the north-east road
  const rp = ROADS[4], k = rp.findIndex(p => Math.hypot(p[0], p[1]) > 138), [px, pz] = rp[k], [qx, qz] = rp[k + 1], L = Math.hypot(qx - px, qz - pz);
  const nx = -(qz - pz) / L, nz = (qx - px) / L, th = Math.atan2(-nx, -nz);
  ENT2 = { x: px + nx * 9, z: pz + nz * 9 }; ENTN2 = { x: nx, z: nz };
  const g = new THREE.Group(), st = lam(0x5e6a64), dk = lam(0x3a4440);
  g.add(box(.6, 3.2, 5, st, -2.6, 1.6, -.6), box(.6, 2.2, 5, st, 2.6, 1.1, -.6), box(5.8, 2.8, .6, st, 0, 1.4, -3.1), box(1.4, 5.5, 1.4, st, -2.2, 2.75, -2.6), box(1.7, .4, 1.7, dk, -2.2, 5.6, -2.6));
  g.add(box(1.6, .9, .7, st, -1.6, .45, 1.9), box(1.2, .5, .7, st, 1.9, .25, 1.9), box(2.3, .06, 2.4, glowM(0x020406), 0, .05, .2));
  for (let s2 = 0; s2 < 3; s2++) g.add(box(2.3, .08, .3, dk, 0, .1, -.7 + s2 * .7));
  g.position.set(ENT2.x, heightAt(ENT2.x, ENT2.z), ENT2.z); g.rotation.y = th; bake(g);
  const lp = (lx, lz) => [ENT2.x + Math.cos(th) * lx + Math.sin(th) * lz, ENT2.z - Math.sin(th) * lx + Math.cos(th) * lz];
  for (const [bx, bz, r] of [[-2.6, -.6, 1.4], [2.6, -.6, 1.4], [0, -3.1, 1.6], [-2.2, -2.6, 1]]) { const [x, z] = lp(bx, bz); addBlocker({ x, z, r }); }
  for (const sd of [-1, 1]) { const [x, z] = lp(sd * 1.8, 1.6); LAMPS.push({ x, y: 1.4, z, c: 0x6aa8ff, i: 9 }); const t = new THREE.Group(); t.add(box(.1, 1.2, .1, lam(0x2a2a2a), 0, .6, 0), box(.2, .2, .2, glowM(0x9fd0ff), 0, 1.3, 0)); t.position.set(x, heightAt(x, z), z); bake(t); }
  const [tx, tz] = lp(0, .2); ENT2.tx = tx; ENT2.tz = tz;
}
buildCrypt(DUN2, { wall: 0x5e6e68, cap: 0x9ab0a6, torch: 0x9fd0ff, light: 0x6aa8ff, floor: [.8, 1, 1.05] });
// standing water in the church nave
{ const m = new THREE.Mesh(new THREE.PlaneGeometry(52, 60), new THREE.MeshBasicMaterial({ color: 0x0a1a22, transparent: true, opacity: .55, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.set(DUN2.x0 + 30, .04, DUN2.z0 + 34); scene.add(m); }
// scattered props, from the same seed every time
MBP = await (MB_PROPS || Promise.resolve(null)).then(j => {
  const num = v => typeof v === 'number' && Number.isFinite(v), inMap = o => num(o.x) && num(o.z) && Math.abs(o.x) <= EDGE && Math.abs(o.z) <= EDGE;
  if (!j || !Array.isArray(j.add) || !Array.isArray(j.skip) || j.add.length > 400 || j.skip.length > 200) return null;
  return { add: j.add.filter(o => o && (o.t === 'lamp' || (o.t === 'model' && typeof o.m === 'string' && /^[\w-]{1,64}$/.test(o.m))) && inMap(o) && ['rot', 'w', 'd', 'fw', 'gap'].every(k => o[k] === undefined || num(o[k]))),
    skip: j.skip.filter(s => Array.isArray(s) && ['tree', 'willow', 'boulder'].includes(s[0]) && num(s[1]) && num(s[2])) };
});
function okSpot(x, z, m) { return Math.hypot(x, z) > 30 && Math.max(Math.abs(x), Math.abs(z)) < EDGE - 3 && pondDepth(x, z) < .02 && pathD(x, z) > m + 2.2 && freeAt(x, z, m + .6) && Math.hypot(x - ARENA.x, z - ARENA.z) > ARENA.r + 4; }
for (const D of DITCHES) for (let x = D.x0 + 3; x < D.x1 - 2; x += 5 + S() * 4) { const z = D.z + 2.4; if (okSpot(x, z, .6) && S() < .8) addWillow(x, z); }
for (let t = 0; t < 3000; t++) {
  const x = (S() - .5) * (SIZE - 34), z = (S() - .5) * (SIZE - 34), r = Math.hypot(x, z), tn = tintAt(r), u = S();
  if (!okSpot(x, z, 1.5)) continue;
  if (u < .05 + tn * .06) addTree(x, z);
  else if (u < .1 + tn * .12) addBoulder(x, z, .35 + S() * S() * (1.2 + tn * 1.4));
  else if (tn > .9 && u < .24 && S() < .25) addDolmen(x, z, S() * 3);
  else if (r < 70 && u < .14) addWillow(x, z);
}
// graveyards in the haunted fen
for (let k = 0, made = 0; k < 200 && made < 7; k++) {
  const a = S() * 6.28, r = 82 + S() * 30, cx = Math.cos(a) * r, cz = Math.sin(a) * r; if (!okSpot(cx, cz, 6)) continue; made++;
  for (let i = 0; i < 14; i++) { const x = cx - 5 + (i % 5) * 1.9 + (S() - .5) * .5, z = cz - 3 + Math.floor(i / 5) * 2.1 + (S() - .5) * .5; if (okSpot(x, z, .4)) addGrave(x, z); }
  addTree(cx + 6, cz + 4);
}
const MODEL_TURN = Math.PI; // one fixed turn for every model from the 3D pipeline, should they face another way
const doorModel = o => o.t === 'model' && TENT && Math.hypot(o.x - TENT.x, o.z - TENT.z) < 3;
const modelW = o => Math.min(Math.max(+o.w || 6, 1), 40), w9 = o => o ? modelW(o) : 0;
MUTE = false;
if (SKIPPED.length) { // the left-out seeded things lose their blockers now that the scatter is done
  const gone = new Set(SKIPPED); for (let i = blockers.length - 1; i >= 0; i--) if (gone.has(blockers[i])) blockers.splice(i, 1);
  for (const [k, l] of bgrid) { const r = l.filter(b => !gone.has(b)); if (r.length) bgrid.set(k, r); else bgrid.delete(k); }
}
if (MBP) for (const o of MBP.add) placeProp(o);
if (ATILE) { LAMPS.length = 0; placeTile(); ENT.x = ENT.tx = ENT2.x = ENT2.tx = 1e5; if (TDUN) barrowDoor(); }
// the way down into a tile's own crypt: a long grassy barrow with a stone doorway, its mouth toward the middle of the map
function barrowDoor() {
  const l = Math.hypot(TENT.x, TENT.z) || 1, nx = TENT.x / l, nz = TENT.z / l, th = Math.atan2(-nx, -nz);
  Object.assign(ENT, { x: TENT.x, z: TENT.z }); ENTN.x = nx; ENTN.z = nz;
  const y = heightAt(ENT.x, ENT.z), st = lam(TDUN.mound ? 0x8a887e : TDUN.pal.cap), g = new THREE.Group();
  if (TDUN.mound) { const mound = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), lam(0x3e5a32)); mound.scale.set(4.2, 2.6, 6); mound.position.set(0, -.2, -5.2); g.add(mound); }
  else g.add(box(4, 2.9, .5, st, 0, 1.45, -1.6)); // no mound: a stone doorway with a wall behind it
  g.add(box(.9, 2.3, 1, st, -1.5, 1.15, 0), box(.9, 2.3, 1, st, 1.5, 1.15, 0), box(4, .6, 1.3, st, 0, 2.55, 0), box(2.1, .06, 2.2, glowM(0x020302), 0, .05, -.6));
  for (let s2 = 0; s2 < 3; s2++) g.add(box(2.1, .08, .3, lam(0x3a3834), 0, .1, -.2 - s2 * .6));
  g.position.set(ENT.x, y, ENT.z); g.rotation.y = th;
  // a door model from the world builder takes the place of this mound, turned so its front faces the way in; if it fails, the mound comes back
  const DM = ATILE.props.find(doorModel);
  const [cx, cz] = [ENT.x + nx * w9(DM) * .45, ENT.z + nz * w9(DM) * .45]; // its door at the way in, the mound behind it
  if (DM) placeModel({ ...DM, x: cx, z: cz, rot: th - MODEL_TURN, door: true }, () => { g.traverse(m => { m.castShadow = m.receiveShadow = true; }); scene.add(g); }); else bake(g);
  const lp = (lx, lz) => [ENT.x + Math.cos(th) * lx + Math.sin(th) * lz, ENT.z - Math.sin(th) * lx + Math.cos(th) * lz];
  for (const [bx, bz, r] of TDUN.mound ? [[-1.5, 0, .6], [1.5, 0, .6], [0, -5.6, 3.6], [-2.6, -3.2, 2], [2.6, -3.2, 2], [0, -9, 2.4]] : [[-1.5, 0, .6], [1.5, 0, .6], [-1, -1.7, .7], [1, -1.7, .7]]) { const [x, z] = lp(bx, bz); addBlocker({ x, z, r }); }
  for (const sd of [-1, 1]) { const [x, z] = lp(sd * 2.4, .6); LAMPS.push({ x, y: 1.9, z, c: TDUN.pal.light, i: 8 }); const t = new THREE.Group(); t.add(box(.12, 1.7, .12, lam(0x2a2018), 0, .85, 0), box(.22, .26, .22, glowM(TDUN.pal.torch), 0, 1.8, 0)); t.position.set(x, heightAt(x, z), z); bake(t); }
  const [tx, tz] = lp(0, -.6); ENT.tx = tx; ENT.tz = tz;
  buildCrypt(DUN, TDUN.pal); DEXIT = DUN.exit;
}
// ---------- gates: where a road leaves the map, a gate leads on to the next area
// Millbrook's own gates come from the world builder's tile 0_0 (tiles/0_0/gates.json); if that file is missing or wrong, the built-in four stand
// a gate only opens when the area behind it is published
const gateOk = G => G && ['x', 'z', 'rot', 'tx', 'tz'].every(k => Number.isFinite(G[k])) && ['x', 'z', 'tx', 'tz'].every(k => Math.abs(G[k]) <= EDGE) && Math.abs(G.rot) <= 7 && typeof G.to === 'string' && AREA_RE.test(G.to) && typeof G.n === 'string' && /^[\w '’-]{1,40}$/.test(G.n); // the name goes into a label as html: plain words only
const GATES = ATILE ? (ATILE.gates || []).slice() : await MB_GATES.then(j => j && Array.isArray(j.gates) && j.gates.length && j.gates.every(gateOk) ? j.gates.map(G => ({ x: G.x, z: G.z, rot: G.rot, to: G.to, tx: G.tx, tz: G.tz, n: G.n })) : null, () => null) || [
  { x: -151.1, z: -37.4, rot: 1.571, to: '-1_0', tx: 147.6, tz: -33.2, n: 'Greywood' },
  { x: 6.8, z: -152.5, rot: 0, to: '0_-1', tx: 5.3, tz: 149, n: 'Kingshaven' },
  { x: 152.5, z: 15.4, rot: -1.571, to: '1_0', tx: -149, tz: 20.8, n: 'The Chalk Downs West' },
  { x: -124.2, z: 152.5, rot: 3.142, to: '0_1', tx: -128.5, tz: -149, n: 'Greywood East' }];
await Promise.all(GATES.map(async G => { G.open = G.to === '0_0' || await fetch(`./tiles/${G.to}/tile.json`, { method: 'HEAD' }).then(r => r.ok && /json/.test(r.headers.get('content-type') || ''), () => false); })); // a host that answers every path with a page must not open a gate
for (const G of GATES) {
  const g = new THREE.Group(), st = lam(0x6a665c), wd = lam(0x3a2a1c), ax = Math.cos(G.rot), az = -Math.sin(G.rot);
  g.add(box(.7, 3.4, .7, st, -2.3, 1.7, 0), box(.7, 3.4, .7, st, 2.3, 1.7, 0), box(5.6, .36, .5, wd, 0, 3.5, 0), box(1.9, .6, .08, lam(0x4a3828), 0, 2.85, .3), box(1.9, .6, .08, lam(0x4a3828), 0, 2.85, -.3));
  if (!G.open) g.add(box(4.1, .22, .22, wd, 0, 1.25, 0), box(4.1, .22, .22, wd, 0, .65, 0), box(.9, .7, .08, lam(0x5a4632), 1.1, 1.75, .14)); // closed: two bars and a little sign
  for (const sd of [-1, 1]) g.add(box(.3, .34, .3, glowM(G.open ? 0xffc070 : 0x8a6a40), sd * 2.3, 3.62, 0));
  g.position.set(G.x, heightAt(G.x, G.z), G.z); g.rotation.y = G.rot; bake(g);
  for (const sd of [-1, 1]) { addBlocker({ x: G.x + ax * 2.3 * sd, z: G.z + az * 2.3 * sd, r: .5 }); if (G.open) LAMPS.push({ x: G.x + ax * 2.3 * sd, y: 3.7, z: G.z + az * 2.3 * sd, c: 0xffa050, i: 10 }); }
  if (!G.open) addBlocker({ x: G.x, z: G.z, r: 1.9 }); // the bars: you cannot walk through
  else if (G.to !== '0_0' && Object.hasOwn(RU.ROAD_LV, G.to)) { G.bar = new THREE.Group(); G.bar.add(box(4.1, .2, .2, lam(0x8a3a22), 0, 1.25, 0), box(4.1, .2, .2, lam(0x8a3a22), 0, .7, 0)); G.bar.position.copy(g.position); G.bar.rotation.y = G.rot; scene.add(G.bar); } // a toll road: red bars until you open it
  G.label = document.createElement('div'); G.label.className = 'lbl npc'; G.label.innerHTML = G.open ? `${G.n} ›<div class="role">&lt;the road goes on&gt;</div>` : `${G.n}<div class="role">&lt;the road goes on… not yet open&gt;</div>`; $('#labels').appendChild(G.label);
}
buildStatic();

// a building from the world builder (props {t:'model', m, w}): w across, centred, standing on the ground, turned like a house
// (front to -z at rot 0). Its blocker stands at once (the server's walls match); the model itself comes when its file has loaded.
// One that sits on a crypt's way in is the crypt's door: barrowDoor gives it the right blockers instead.
function placeModel(o, onFail) {
  const w = modelW(o), rot = (+o.rot || 0) + MODEL_TURN, gap = Math.min(Math.max(+o.gap || 0, 0), w * .8);
  if (o.door) { /* a crypt's door: barrowDoor sets its blockers */ }
  else if (!gap && +o.d > 0) { // a wall or a building: its footprint is fw (else w) along the front and d front to back; rows of blockers over it (one row for a wall), so you walk around it and not through it
    const X = +o.fw > 0 ? Math.min(+o.fw, w) : w, d = Math.min(+o.d, w), ax = Math.cos(rot), az = -Math.sin(rot), r = Math.min(d, X, 4) / 2, L = X / 2 - r, D = d / 2 - r;
    const n = Math.max(1, Math.ceil(2 * L / (r * 1.6))), m = D > .01 ? Math.ceil(2 * D / (r * 1.6)) : 0;
    for (let j = 0; j <= m; j++) { const s = m ? -D + 2 * D * j / m : 0;
      for (let i = 0; i <= n; i++) { const t = n ? -L + 2 * L * i / n : 0; addBlocker({ x: o.x + ax * t - az * s, z: o.z + az * t + ax * s, r }); } }
  }
  else if (!gap) addBlocker({ x: o.x, z: o.z, r: w * .45 });
  else { // a gate: a way through the middle (gap m wide, front to back), blockers along both sides
    const ax = Math.cos(rot), az = -Math.sin(rot), r = (w - gap) / 4;
    for (const sd of [-1, 1]) for (const k of [-1, 0, 1]) { const d = gap / 2 + r, x = o.x + ax * sd * d, z = o.z + az * sd * d; addBlocker({ x: x - az * k * r * 1.2, z: z + ax * k * r * 1.2, r }); }
  }
  if (MUTE) return;
  let y = heightAt(o.x, o.z); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) y = Math.min(y, heightAt(o.x + a * w * .4, o.z + b * w * .4));
  MD.propModel(o.m).then(s => {
    if (!s) { console.warn('model', o.m, 'could not be shown'); if (onFail) onFail(); return; }
    const b = new THREE.Box3().setFromObject(s), sz = b.getSize(new THREE.Vector3()), k = w / Math.max(sz.x, sz.z, .01);
    s.scale.setScalar(k); s.position.set(-(b.min.x + b.max.x) / 2 * k, -b.min.y * k, -(b.min.z + b.max.z) / 2 * k);
    const g = new THREE.Group(); g.add(s); g.position.set(o.x, y - .1, o.z); g.rotation.y = rot;
    g.updateMatrixWorld(true); g.traverse(m => { m.matrixAutoUpdate = false; }); scene.add(g);
  });
}
function placeTile() { for (const o of ATILE.props) placeProp(o); }
function placeProp(o) {
  const wood = lam(0x3a2a1c);
  {
    const x = o.x, z = o.z, rot = o.rot || 0, y = heightAt(x, z), put = (g, r) => { g.position.set(x, y, z); g.rotation.y = rot; bake(g); addBlocker({ x, z, r }); };
    switch (o.t) {
      case 'tree': addTree(x, z); break;
      case 'willow': addWillow(x, z); break;
      case 'boulder': addBoulder(x, z, o.s || 1); break;
      case 'dolmen': addDolmen(x, z, rot); break;
      case 'grave': addGrave(x, z); break;
      case 'mill': addMill(x, z); break;
      case 'house': {
        const L = o.L || 6, D = o.D || 5, g = houseGroup(L, D, 2.6 + (o.id % 5) * .12, [0x7a7466, 0x5a3428, 0x6a6458][o.id % 3]);
        g.position.set(x, y, z); g.rotation.y = rot; bake(g); const ax = Math.cos(rot), az = -Math.sin(rot);
        for (const k of [-1, 0, 1]) addBlocker({ x: x + ax * k * L / 3, z: z + az * k * L / 3, r: D / 2 + .25 }); break;
      }
      case 'well': { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.2, .9, 14), lam(0x6a665c))); g.children[0].position.y = .45;
        g.add(box(.15, 2.4, .15, wood, -1, 1.2, 0), box(.15, 2.4, .15, wood, 1, 1.2, 0), box(2.6, .1, 1.6, lam(0x2e2418), 0, 2.5, 0)); put(g, 1.3); break; }
      case 'lamp': { const g = new THREE.Group(); g.add(box(.14, 2.6, .14, lam(0x1e1a16), 0, 1.3, 0), box(.32, .38, .32, glowM(0xffc070), 0, 2.75, 0)); put(g, .25); LAMPS.push({ x, y: 2.9, z, c: 0xffa050, i: 14 }); break; }
      case 'forge': { const g = new THREE.Group(); g.add(box(1.6, .8, 1.2, lam(0x4a4440), 0, .4, 0), box(1.2, .12, .8, glowM(0xff6a20), 0, .82, 0), box(.5, .5, .3, lam(0x2a2a2c), 1.6, .55, .3)); put(g, 1); LAMPS.push({ x, y: 1.4, z, c: 0xff6a20, i: 12, forge: true }); break; }
      case 'stall': { const g = new THREE.Group(); g.add(box(2.2, .08, .9, lam(0x4a3420), 0, .9, 0)); for (const [a, b] of [[-1, -.35], [1, .35], [-1, .35], [1, -.35]]) g.add(box(.1, .9, .1, wood, a, .45, b)); put(g, 1.1); break; }
      case 'board': { const g = new THREE.Group(); g.add(box(.12, 2.2, .12, wood, -.9, 1.1, 0), box(.12, 2.2, .12, wood, .9, 1.1, 0), box(2, 1.1, .08, lam(0x4a3828), 0, 1.6, 0)); put(g, 1); break; }
      case 'model': if (!doorModel(o)) placeModel(o); break; // a crypt's door model comes with barrowDoor
      case 'ruinwall': { const h = o.h || 3, b = box(3.6, h, 1.5, lam(0x5a5850), 0, h / 2, 0); b.position.set(x, y + h / 2, z); b.rotation.y = rot; bake(b); addBlocker({ x, z, r: 1.6 }); break; }
    }
  }
}

// ---------- water: one mirror plane under the whole polder, the land hides it except in ponds & ditches ----------
const reflMatrix = new THREE.Matrix4();
const FOAM_N = 1024, foamData = new Uint8Array(FOAM_N * FOAM_N * 4);
for (let j = 0; j < FOAM_N; j++) for (let i = 0; i < FOAM_N; i++) {
  const x = (i / (FOAM_N - 1) - .5) * SIZE, z = (j / (FOAM_N - 1) - .5) * SIZE;
  const v = pondDepth(x, z) > 0 ? clamp(1 - Math.abs(heightAt(x, z) - WL) / .16, 0, 1) : 0;
  foamData[(j * FOAM_N + i) * 4] = v * 255; foamData[(j * FOAM_N + i) * 4 + 3] = 255;
}
const foamTex = new THREE.DataTexture(foamData, FOAM_N, FOAM_N); foamTex.magFilter = foamTex.minFilter = THREE.LinearFilter; foamTex.needsUpdate = true;
const waterMat = new THREE.ShaderMaterial({
  uniforms: { tRefl: { value: rtRefl.texture }, tFoam: { value: foamTex }, size: { value: SIZE }, tm: { value: reflMatrix }, uTime, base: { value: new THREE.Color().setRGB(.012, .028, .07) } },
  vertexShader: `uniform mat4 tm; varying vec4 vR; varying vec3 vW;
    void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; vR = tm * w; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: `uniform sampler2D tRefl, tFoam; uniform float uTime, size; uniform vec3 base; varying vec4 vR; varying vec3 vW;
    void main(){
      vec2 uv = vR.xy / vR.w;
      vec2 rip = vec2(sin(vW.z*2.3 + uTime*1.4) + sin(vW.x*3.1 - uTime*1.1), cos(vW.x*2.7 + uTime*1.2)) * 0.006;
      vec3 r = texture2D(tRefl, uv + rip).rgb;
      float ph = vW.z * 2.2 + sin(vW.x * .8 + uTime * .5) * 1.3 + sin(vW.x * 2.3 - uTime * .7) * .3 - uTime * 1.1;
      float line = pow(1. - abs(sin(ph)), 10.);
      float patchy = smoothstep(.15, .75, sin(vW.x * 1.1 + uTime * .3 + vW.z * .4) * sin(vW.z * .7 - uTime * .25 + vW.x * .3) * .5 + .5);
      float fm = texture2D(tFoam, vW.xz / size + .5).r;
      float churn = .55 + .45 * sin(vW.x * 5.1 + vW.z * 3.7 + uTime * 2.3) * sin(vW.z * 4.3 - uTime * 1.7);
      float foam = smoothstep(.25, .9, fm * churn * 1.4);
      gl_FragColor = vec4(base + r * 0.8 + vec3(.35, .45, .6) * line * patchy * .55 + vec3(.01, .02, .05) * (.6 + .4 * sin(vW.x * 3. + vW.z * 2. + uTime)) + vec3(.75, .82, .9) * foam * .8, 1.0);
    }`
});
const water = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE), waterMat); water.rotation.x = -Math.PI / 2; water.position.y = WL; scene.add(water);

// ---------- characters ----------
function humanoid(o) {
  const g = new THREE.Group(), mats = [];
  const M = (c, extra) => { const m = new THREE.MeshLambertMaterial(Object.assign({ color: c }, extra)); m.emissive.set(c).multiplyScalar(o.glow ?? .08); m.userData.base = m.emissive.clone(); mats.push(m); return m; };
  const cap = (r, l, c) => new THREE.Mesh(new THREE.CapsuleGeometry(r, l, 3, 8), M(c));
  const hips = new THREE.Group(); hips.position.y = .95; g.add(hips);
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(.19, .24, .62, 9), M(o.coat)); torso.position.y = .33; hips.add(torso);
  const chest = new THREE.Mesh(new THREE.SphereGeometry(.24, 10, 8), M(o.coat)); chest.scale.set(1, .7, .75); chest.position.y = .58; hips.add(chest);
  const parts = { torso, chest }; if (o.skirt !== false) { const sk = parts.sk = new THREE.Mesh(new THREE.CylinderGeometry(.25, .38, .6, 10, 1, true), M(o.coat2 ?? o.coat, { side: THREE.DoubleSide })); sk.position.y = -.22; hips.add(sk); }
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(.25, .25, .07, 10), M(0x2a2018)); belt.position.y = .06; hips.add(belt);
  const neck = new THREE.Group(); neck.position.y = .74; hips.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(.14, 10, 8), M(o.skin)); head.scale.set(.92, 1.08, 1); head.position.y = .13; neck.add(head);
  parts.neck = neck; if (o.hood) { const hood = parts.hood = new THREE.Mesh(new THREE.SphereGeometry(.19, 12, 8, 0, Math.PI * 2, 0, Math.PI * .64), M(o.hood)); hood.position.set(0, .15, -.025); hood.rotation.x = -.25; neck.add(hood);
    const drape = parts.drape = new THREE.Mesh(new THREE.CylinderGeometry(.17, .27, .22, 10, 1, true), M(o.hood, { side: THREE.DoubleSide })); drape.position.y = -.02; neck.add(drape); }
  parts.shoulders = [];
  for (const sx of [-1, 1]) { const sh = new THREE.Mesh(new THREE.SphereGeometry(.1, 8, 6), M(o.shoulder ?? o.coat)); sh.scale.set(1.2, .8, 1.1); sh.position.set(sx * .25, .62, 0); hips.add(sh); parts.shoulders.push(sh); }
  const limb = (x, y, r, l, c, c2) => { const p = new THREE.Group(); p.position.set(x, y, 0); const m = cap(r, l, c); m.position.y = -l / 2 - r * .5; p.add(m);
    if (c2 !== undefined) { const f = cap(r * 1.1, .08, c2); f.position.set(0, -l - r * 1.2, .04); f.rotation.x = Math.PI / 2; p.add(f); } return p; };
  const legL = limb(-.11, 0, .075, .7, o.legs, o.boots ?? 0x1a1510), legR = limb(.11, 0, .075, .7, o.legs, o.boots ?? 0x1a1510);
  const armL = limb(-.29, .62, .058, .5, o.sleeve ?? o.coat), armR = limb(.29, .62, .058, .5, o.sleeve ?? o.coat);
  hips.add(legL, legR, armL, armR);
  let cape = null;
  if (o.cape) { cape = new THREE.Mesh(new THREE.PlaneGeometry(.5, 1.15, 1, 4), M(o.cape, { side: THREE.DoubleSide })); cape.geometry.translate(0, -.57, 0); cape.position.set(0, .66, -.2); cape.rotation.x = .12; hips.add(cape); }
  if (o.spade) {
    const sp = new THREE.Group(), wood = M(0x4a3420), iron = M(0x8a8a86);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(.025, .025, 1.3, 5), wood); handle.position.y = -.25; sp.add(handle);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(.22, .32, .025), iron); blade.position.y = -1.0; sp.add(blade);
    sp.position.set(0, -.55, .05); sp.rotation.x = .25; armR.add(sp); g.userData.spade = sp; parts.blade = blade; parts.weapon = sp;
  }
  if (o.staff) {
    const sp = new THREE.Group(), sh = new THREE.Mesh(new THREE.CylinderGeometry(.025, .032, 1.7, 5), M(0x3a2a1c)); sh.position.y = -.2; sp.add(sh);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(.08, 8, 6), new THREE.MeshBasicMaterial({ color: o.staffCol ?? 0x9aff7a })); tip.position.y = .68; sp.add(tip);
    sp.position.set(0, -.55, .06); armR.add(sp); parts.blade = tip; parts.weapon = sp;
  }
  if (o.bow) { // the Outlaw Poachers' crossbow
    const cb = new THREE.Group(), stock = new THREE.Mesh(new THREE.BoxGeometry(.06, .06, .62), M(0x3a2a1c)); cb.add(stock);
    const arc = new THREE.Mesh(new THREE.TorusGeometry(.28, .02, 4, 12, Math.PI), M(0x5a4a38)); arc.rotation.x = Math.PI / 2; arc.position.z = .22; cb.add(arc);
    cb.position.set(0, -.62, .16); armR.add(cb); parts.blade = arc; parts.weapon = cb;
  }
  if (o.knives) { // the Poacher hero: a throwing knife in the right hand, point down (the left one carries the lantern)
    const k = new THREE.Group(), grip = new THREE.Mesh(new THREE.CylinderGeometry(.022, .022, .14, 5), M(0x3a2a1c)); k.add(grip);
    const bl = new THREE.Mesh(new THREE.BoxGeometry(.05, .24, .012), M(0xb8bcc0)); bl.position.y = -.19; k.add(bl); k.position.set(0, -.66, .06); armR.add(k); parts.blade = bl; parts.weapon = k;
  }
  if (o.lantern) {
    const lb = new THREE.Mesh(new THREE.CylinderGeometry(.06, .07, .17, 6), new THREE.MeshBasicMaterial({ color: 0xffc070 }));
    lb.position.set(0, -.66, .08); armL.add(lb); g.userData.lantern = lb; parts.lantern = lb;
  }
  if (o.hunch) { torso.rotation.x = .35; chest.position.z = .1; neck.position.z = .2; neck.position.y = .66; armL.rotation.x = armR.rotation.x = -.9; }
  g.traverse(m => { m.castShadow = true; });
  g.scale.setScalar(o.scale || 1);
  Object.assign(parts, { legL, legR, armL, armR, hips });
  return { g, hips, legL, legR, armL, armR, torso, cape, mats, phase: 0, hunch: !!o.hunch, parts, glow: o.glow ?? .08, M };
}
// Polderspook: a floating sheet ghost with a wavy hem and hollow eyes
function ghostMesh(white) {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const prof = [];
  for (let k = 0; k <= 10; k++) { const a = k / 10 * Math.PI / 2; prof.push(new THREE.Vector2(Math.sin(a) * .46 + .0001, 1.25 - (1 - Math.cos(a)) * .5)); }
  prof.push(new THREE.Vector2(.5, .4), new THREE.Vector2(.6, 0));
  const geo = new THREE.LatheGeometry(prof, 24), pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) if (pos.getY(i) < .02) pos.setY(i, Math.sin(Math.atan2(pos.getZ(i), pos.getX(i)) * 7) * .1);
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ color: white ? 0xffffff : 0xe4f4ff, emissive: white ? 0xffe2c8 : 0x8fc8ff, transparent: true, opacity: .82, side: THREE.DoubleSide, depthWrite: false });
  mat.emissive.multiplyScalar(.75); mat.userData.base = mat.emissive.clone();
  body.add(new THREE.Mesh(geo, mat));
  const dark = new THREE.MeshBasicMaterial({ color: 0x000000 });
  for (const sx of [-.15, .15]) { const eye = new THREE.Mesh(new THREE.SphereGeometry(.085, 8, 6), dark); eye.scale.set(1, 1.4, .5); eye.position.set(sx, .98, .41); body.add(eye); }
  const mouth = new THREE.Mesh(new THREE.SphereGeometry(.07, 8, 6), dark); mouth.scale.set(1, 1.5, .5); mouth.position.set(0, .74, .45); body.add(mouth);
  g.scale.setScalar(1.3);
  return { g, body, mats: [mat], ghost: true, phase: R() * 6, tall: white ? 1.45 : 1 };
}
// the White Hart: a pale stag with a soft glow
function hartMesh() {
  const g = new THREE.Group(), mats = [], M = c => { const m = new THREE.MeshLambertMaterial({ color: c }); m.emissive.set(0xfff4e0).multiplyScalar(.32); m.userData.base = m.emissive.clone(); mats.push(m); return m; };
  const white = M(0xf2eee4), horn = M(0xe6d8b8), dark = new THREE.MeshBasicMaterial({ color: 0x1a1410 });
  const body = new THREE.Group(); body.position.y = 1.05; g.add(body);
  const trunk = new THREE.Mesh(new THREE.CapsuleGeometry(.3, .85, 4, 10), white); trunk.rotation.x = Math.PI / 2; body.add(trunk);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(.09, .15, .62, 8), white); neck.position.set(0, .38, .55); neck.rotation.x = .55; body.add(neck);
  const head = new THREE.Group(); head.position.set(0, .68, .72); body.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(.13, 10, 8), white); skull.scale.set(.9, .95, 1.1); head.add(skull);
  const snout = new THREE.Mesh(new THREE.CylinderGeometry(.06, .09, .26, 8), white); snout.rotation.x = Math.PI / 2 + .35; snout.position.set(0, -.05, .17); head.add(snout);
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(.022, 6, 4), dark); eye.position.set(sx * .085, .03, .09); head.add(eye);
    const ear = new THREE.Mesh(new THREE.ConeGeometry(.04, .14, 5), white); ear.position.set(sx * .12, .1, -.03); ear.rotation.z = -sx * 1.1; head.add(ear);
    const ant = new THREE.Group(); ant.position.set(sx * .06, .12, -.02); ant.rotation.z = -sx * .45; head.add(ant);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(.014, .024, .52, 5), horn); beam.position.y = .25; ant.add(beam);
    for (const [y, a] of [[.16, .9], [.3, -.7], [.42, .8]]) { const t = new THREE.Mesh(new THREE.CylinderGeometry(.008, .014, .2, 4), horn); t.position.set(0, y, .05); t.rotation.x = a; t.translateY(.08); ant.add(t); }
  }
  const tail = new THREE.Mesh(new THREE.SphereGeometry(.07, 6, 5), white); tail.position.set(0, .15, -.6); body.add(tail);
  const legs = [];
  for (const [lx, lz] of [[-.15, .4], [.15, .4], [-.15, -.42], [.15, -.42]]) {
    const leg = new THREE.Group(); leg.position.set(lx, .95, lz); g.add(leg);
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(.045, .78, 3, 6), white); m.position.y = -.45; leg.add(m);
    const hoof = new THREE.Mesh(new THREE.CylinderGeometry(.04, .05, .07, 6), dark); hoof.position.y = -.9; leg.add(hoof); legs.push(leg);
  }
  g.traverse(m => { m.castShadow = true; });
  return { g, mats, quad: true, body, head, legs, phase: R() * 6 };
}
function animate(h, speed, dt, attackK) {
  if (h.rig) return MD.animateRig(h, speed, dt, attackK);
  if (h.mon) return MD.animateMon(h, speed, dt, attackK);
  if (h.quad) { // a trot that turns into a gallop
    h.phase += Math.max(speed, .4) * dt * 2.4; const s = Math.sin(h.phase) * Math.min(1, speed / 2 + .05);
    h.legs[0].rotation.x = h.legs[3].rotation.x = s * .7; h.legs[1].rotation.x = h.legs[2].rotation.x = -s * .7;
    h.body.position.y = 1.05 + Math.abs(Math.cos(h.phase)) * .06 * Math.min(1, speed / 2); h.body.rotation.x = Math.sin(h.phase * 2) * .03 * Math.min(1, speed / 2);
    h.head.rotation.x = speed < .3 ? .35 + Math.sin(h.phase * .3) * .25 : 0; // grazing when it stands still
    return;
  }
  if (h.ghost) {
    h.phase += dt * 3;
    h.body.position.y = .35 + Math.sin(h.phase) * .15;
    h.body.rotation.z = Math.sin(h.phase * .7) * .12;
    h.body.rotation.x = .25 + attackK * .5;
    const sq = 1 + Math.sin(h.phase * 2) * .04 + attackK * .25; h.body.scale.set(1 / Math.sqrt(sq), sq * h.tall, 1 / Math.sqrt(sq));
    h.mats[0].opacity = .55 + Math.sin(h.phase * 1.7) * .2 + Math.sin(h.phase * 6.1) * .07;
    return;
  }
  h.phase += speed * dt * 2.6;
  const s = Math.sin(h.phase) * Math.min(1, speed / 2);
  h.legL.rotation.x = s * .7; h.legR.rotation.x = -s * .7;
  const baseArm = h.hunch ? -.9 : 0;
  h.armL.rotation.x = baseArm - s * .5;
  h.armR.rotation.x = attackK > 0 ? lerp(.7, -2.4, Math.sin(attackK * Math.PI)) : baseArm + s * .5;
  if (h.bare && !h.work) { const p = attackK > 0 ? Math.sin(Math.min(1, attackK / .8) * Math.PI) : 0; h.armR.rotation.x = -1.1 - (h.punchL ? 0 : p * .5) + s * .2; h.armL.rotation.x = -1.1 - (h.punchL ? p * .5 : 0) - s * .2; } // fists up, a straight punch
  h.hips.position.y = .95 + Math.abs(Math.cos(h.phase)) * .05 * Math.min(1, speed / 2);
  if (h.cape) h.cape.rotation.x = .12 + Math.min(1, speed / 3) * .55 + Math.sin(h.phase * 2) * .06;
}
// class-set gear on a hero: code = RU.gearCode(gear), one tier digit (0-3) per visible slot
const GEAR_PAL = { // [main, trim] per tier
  turf: [[0x7a6248, 0x5a4a38], [0x8a5232, 0x8a8a84], [0x232327, 0xb01e1e]],
  herb: [[0x8a8a52, 0xd0c8a0], [0x7a9e8e, 0xe0eef0], [0x40184e, 0xffb040]],
  poach: [[0x7a5a3a, 0xb0a060], [0x56697c, 0xd0d8e0], [0x18181c, 0x50505e]],
};
function dress(h, c, code, wk, bare) {
  if (h.rig) return MD.dressRig(h, code, wk, bare);
  if (!h.parts) return; h.bare = !!bare; if (h.code === code + c + !!bare) return; h.code = code + c + !!bare;
  const P = h.parts, tierOf = s => +(code || '')[RU.CSET_SLOTS.indexOf(s)] || 0;
  for (const m of h.extra || []) { m.parent && m.parent.remove(m); const k = h.mats.indexOf(m.material); if (k >= 0) h.mats.splice(k, 1); m.geometry.dispose(); m.material.dispose(); } h.extra = [];
  const tint = (mesh, col) => { if (!mesh) return; const m = mesh.material; if (m.userData.c0 === undefined) m.userData.c0 = m.color.getHex(); m.color.setHex(col ?? m.userData.c0); m.userData.base = m.color.clone().multiplyScalar(h.glow); m.emissive.copy(m.userData.base); };
  const add = (parent, mesh, x, y, z) => { mesh.position.set(x, y, z); mesh.castShadow = true; mesh.layers.mask = h.g.layers.mask; parent.add(mesh); h.extra.push(mesh); if (!mesh.material.isMeshBasicMaterial && !h.mats.includes(mesh.material)) h.mats.push(mesh.material); return mesh; };
  const pal = s => { const t = tierOf(s); return t ? GEAR_PAL[c][t - 1] : null; };
  const Mx = col => { const m = h.M(col); h.mats.splice(h.mats.indexOf(m), 1); return m; };
  let p, t;
  // chest: coat colour, shoulders grow into pauldrons
  p = pal('chest'); t = tierOf('chest'); tint(P.torso, p && p[0]); tint(P.chest, p && p[0]); if (c !== 'herb') tint(P.sk, p && p[0]);
  for (const sh of P.shoulders) { tint(sh, p && p[1]); sh.scale.set(1.2, .8, 1.1).multiplyScalar([1, 1.05, 1.35, 1.65][t]); }
  if (t >= 2) add(P.hips, new THREE.Mesh(new THREE.CylinderGeometry(.262, .262, .09, 12), Mx(p[1])), 0, .2, 0);
  // legs (the herb-witch's skirt counts as legs)
  p = pal('legs'); for (const L of [P.legL, P.legR]) tint(L.children[0], p && p[0]); if (c === 'herb') tint(P.sk, p && p[0]);
  // hands: sleeves plus gloves or gauntlets
  p = pal('hands'); t = tierOf('hands'); for (const A of [P.armL, P.armR]) { tint(A.children[0], p && (c === 'turf' && t >= 2 ? p[1] : p[0])); if (t) add(A, new THREE.Mesh(new THREE.SphereGeometry([0, .075, .085, .1][t], 8, 6), Mx(p[1])), 0, -.6, 0); }
  // feet
  p = pal('feet'); t = tierOf('feet'); for (const L of [P.legL, P.legR]) { const b = L.children[1]; if (!b) continue; tint(b, p && p[1]); b.scale.setScalar([1, 1.1, 1.25, 1.4][t]); }
  // head: helmet, hat or cowl
  p = pal('head'); t = tierOf('head');
  if (t && c === 'turf') { add(P.neck, new THREE.Mesh(new THREE.SphereGeometry(.2 + t * .012, 12, 8, 0, Math.PI * 2, 0, Math.PI * .55), Mx(p[1])), 0, .16, 0).rotation.x = -.1; if (t >= 2) add(P.neck, new THREE.Mesh(new THREE.CylinderGeometry(.26, .26, .025, 14), Mx(p[1])), 0, .17, 0); if (t === 3) add(P.neck, new THREE.Mesh(new THREE.BoxGeometry(.04, .14, .3), Mx(p[1])), 0, .38, 0); }
  else if (t && c === 'herb') { add(P.neck, new THREE.Mesh(new THREE.CylinderGeometry(.3 + t * .04, .3 + t * .04, .02, 14), Mx(p[0])), 0, .25, 0); add(P.neck, new THREE.Mesh(new THREE.ConeGeometry(.15, .3 + t * .12, 10), Mx(p[0])), 0, .4 + t * .06, 0).rotation.z = .15 * t; if (t === 3) add(P.neck, new THREE.Mesh(new THREE.SphereGeometry(.05, 6, 5), new THREE.MeshBasicMaterial({ color: p[1] })), .1, .78, 0); }
  else if (t) { if (t >= 2) add(P.neck, new THREE.Mesh(new THREE.BoxGeometry(.02, .32, .05), Mx(p[1])), .14, .32, -.08).rotation.z = -.5; if (t === 3) add(P.neck, new THREE.Mesh(new THREE.BoxGeometry(.24, .06, .05), Mx(p[0])), 0, .1, .13); }
  tint(P.hood, c === 'poach' && p ? p[0] : null); tint(P.drape, c === 'poach' && p ? p[0] : null);
  // weapon: blade, staff tip or knife blade, bigger with the tier
  p = pal('weapon'); t = tierOf('weapon');
  if (P.blade) { const m = P.blade.material; if (m.isMeshBasicMaterial) { if (m.userData.c0 === undefined) m.userData.c0 = m.color.getHex(); m.color.setHex(p ? p[1] : m.userData.c0); } else tint(P.blade, p && p[1]); }
  if (P.weapon) { P.weapon.scale.setScalar([1, 1.05, 1.15, 1.3][t]); P.weapon.visible = !bare; }
  // off-hand: a shield or the lantern's colour (the Stroper has no off-hand set piece)
  p = pal('offhand'); t = tierOf('offhand');
  if (t && c === 'turf' && !bare) { add(P.armL, new THREE.Mesh(new THREE.CylinderGeometry(.2 + t * .04, .2 + t * .04, .05, 12), Mx(p[0])), -.06, -.42, .02).rotation.z = Math.PI / 2; add(P.armL, new THREE.Mesh(new THREE.SphereGeometry(.06, 6, 5), Mx(p[1])), -.1, -.42, .02); }
  if (P.lantern) { const m = P.lantern.material; if (m.userData.c0 === undefined) m.userData.c0 = m.color.getHex(); m.color.setHex(c === 'herb' && t ? [0, 0xffc070, 0xb8e8ff, 0xd070ff][t] : m.userData.c0); }
}
function flash(h, k) { for (const m of h.mats) m.emissive.copy(m.userData.base).add(new THREE.Color(k, k * .9, k * .8)); }

// ---------- pooled point lights: bolts, drops, embers, lamps & wisps borrow the nearest free light ----------
// (a fixed number of lights means three.js never has to recompile its shaders mid-fight)
const POOL = Array.from({ length: 8 }, () => { const l = new THREE.PointLight(0xffffff, 0, 10, 1.4); scene.add(l); return l; });
const lreq = [];
function wantLight(x, y, z, color, intensity, dist) { const d = Math.hypot(x - player.x, z - player.z); if (d < 42) lreq.push({ x, y, z, color, intensity, dist, d }); }
function flushLights() {
  lreq.sort((a, b) => a.d - b.d);
  POOL.forEach((l, i) => { const r = lreq[i]; if (r) { l.position.set(r.x, r.y, r.z); l.color.setHex(r.color); l.intensity = r.intensity; l.distance = r.dist; } else l.intensity = 0; });
  lreq.length = 0;
}

// ---------- the player ----------
const player = { iframe: 0, roll: 0, rollX: 0, rollZ: 0, x: 0, z: 5, vx: 0, vz: 0, face: Math.PI, hp: 100, maxHp: 100, mp: 50, maxMp: 50, swingT: -9, swingHit: false, cd: { bolt: 0, sweep: 0, roll: 0, pot: 0 }, dead: false, name: 'Wat' };
const CLASSES = {
  turf: { n: 'Man-at-Arms', d: 'Knight of the Realm. A heavy axe and a suit of armor: wade into battle with honor.', hp: RU.CLASS_HP.turf, mp: [45, 4], melee: 1.1, cape: 0x8a2a22, tree: 0,
    look: { skin: 0xc8a488, coat: 0x6a5c4a, coat2: 0x4e4436, hood: 0x3a3e46, shoulder: 0x7a7468, sleeve: 0x5a4e40, legs: 0x3a3228, cape: 0x8a2a22, spade: true, lantern: true, glow: .35, scale: 1.4 },
    skills: [{ id: 'sweep', n: 'Battle Swing', ic: '@', col: '#e8d090', mp: 15, cd: 2.5 }, { id: 'leap', n: 'Warrior\'s Leap', ic: '^', col: '#e8a060', mp: 12, cd: 4 }, { id: 'guard', n: 'Shield Wall', ic: '#', col: '#a8c870', mp: 18, cd: 12, lv: 6 }, { id: 'quake', n: 'Seismic Strike', ic: '≈', col: '#d89a50', mp: 30, cd: 10, lv: 12 }],
    start: { name: 'Gravedigger', g: '/', stats: { dmg: 2 } } },
  herb: { n: 'Alchemist', d: 'Apothecary. Herbal remedies and concoctions, used to heal and harm from afar.', hp: RU.CLASS_HP.herb, mp: [70, 7], melee: .75, cape: 0x4a3a5a, tree: 1,
    look: { skin: 0xd0a890, coat: 0x3a4a2a, coat2: 0x2a3820, hood: 0x4a3a5a, shoulder: 0x5a6a3a, sleeve: 0x3a4a2a, legs: 0x2a2a20, cape: 0x4a3a5a, staff: true, lantern: true, glow: .35, scale: 1.4 },
    skills: [{ id: 'bolt', n: 'Colourburst', ic: '*', col: '#ffb040', mp: 6, cd: .5 }, { id: 'nova', n: 'Blaze', ic: 'O', col: '#ff7a3a', mp: 20, cd: 3 }, { id: 'heal', n: 'Golden Balm', ic: '+', col: '#8fe08f', mp: 25, cd: 8, lv: 6 }, { id: 'wisp', n: 'Glimmer', ic: '°', col: '#cfffe8', mp: 30, cd: 14, lv: 12 }],
    start: { name: 'Oak Staff', g: '|', stats: { dmg: 1, fire: 8 } } },
  poach: { n: 'Poacher', d: 'Poacher. A pair of throwing knives and a stealthy approach: deadly critical hits from the shadows.', hp: RU.CLASS_HP.poach, mp: [55, 5], melee: .85, cape: 0x3a4a2a, tree: 2, speed: 8, crit: 5,
    look: { skin: 0xc8a080, coat: 0x2e3a26, coat2: 0x26301e, hood: 0x22301e, shoulder: 0x4a4030, sleeve: 0x3a3020, legs: 0x2a2418, cape: 0x3a4a2a, skirt: false, knives: true, lantern: true, glow: .35, scale: 1.4 },
    skills: [{ id: 'shot', n: 'Throwing Knife', ic: '-', col: '#d8d8c0', mp: 4, cd: .35 }, { id: 'volley', n: 'Fan of Knives', ic: '%', col: '#d8c890', mp: 14, cd: 2.5 }, { id: 'trap', n: 'Hunter\'s Trap', ic: 'x', col: '#c8c8b0', mp: 12, cd: 6, lv: 6 }, { id: 'rain', n: 'Rain of Blades', ic: '\'', col: '#e8e0b0', mp: 28, cd: 10, lv: 12 }],
    start: { name: 'Hunting Knives', g: '}', stats: { dmg: 2, crit: 2 } } },
};
let cls = 'turf';
// 3D heroes (models.js) where a class has a model, blocky ones otherwise; 'simple' turns models off
let m3dMode = 'auto', m3dOn = true;
try { m3dMode = localStorage.getItem('pg.m3d') || 'auto'; m3dOn = m3dMode !== 'simple'; } catch (e) {}
const heroMesh = c => (m3dOn && MD.isReady(c) && MD.makeRig(c, .35)) || humanoid(CLASSES[c].look);
function buildHero(c) {
  cls = CLASSES[c] ? c : 'turf';
  const old = player.h; if (old) { scene.remove(old.g); glowDispose(old); MD.disposeRig(old); }
  player.h = heroMesh(cls); scene.add(player.h.g);
  player.h.g.position.set(player.x, heightAt(player.x, player.z), player.z); if (old) player.h.g.rotation.y = old.g.rotation.y;
  if (m3dOn && MD.hasModel(cls) && !MD.isReady(cls)) MD.loadClass(cls).then(D => { if (D && m3dOn && !player.h.rig) { buildHero(cls); applyLook(); } upgradePeers(); });
}
// swap every other player's body when models become ready or are switched on/off
function upgradePeers() {
  for (const P of NET.peers.values()) {
    const want = m3dOn && MD.isReady(P.c); if (want === !!P.h.rig) continue;
    const old = P.h; scene.remove(old.g); glowDispose(old); MD.disposeRig(old); P.h = heroMesh(P.c); P.h.g.position.copy(old.g.position); P.h.g.rotation.copy(old.g.rotation); scene.add(P.h.g);
    if (P.gc) dress(P.h, P.c, P.gc, P.wk, P.bare);
  }
}
function setModels(m) {
  m3dMode = m; m3dOn = m !== 'simple'; try { localStorage.setItem('pg.m3d', m); } catch (e) {}
  buildHero(cls); applyLook(); upgradePeers(); upgradeMonsters();
}
buildHero('turf');
// pale ring under the player so he is easy to find in the grass
const pRing = new THREE.Mesh(new THREE.RingGeometry(.8, .88, 48), new THREE.MeshBasicMaterial({ color: 0xd8e0e8, transparent: true, opacity: .3, depthWrite: false, side: THREE.DoubleSide }));
pRing.rotation.x = -Math.PI / 2; scene.add(pRing);

// ---------- villagers ----------
const NPCS = [
  { id: 'aaltje', name: 'Healer Helen', role: 'Potions', look: { skin: 0xd0a890, coat: 0x4a2a3a, coat2: 0x3a2230, hood: 0x6a5a4a, legs: 0x2a2020, glow: .3, scale: 1.3 } },
  { id: 'wubbe', name: 'Armsmaster Godric', role: 'Arms & Armour', look: { skin: 0xb88a6a, coat: 0x3a3430, coat2: 0x2a2420, shoulder: 0x5a4a3a, sleeve: 0xb88a6a, legs: 0x2a2420, skirt: false, glow: .3, scale: 1.55 } },
  { id: 'jelte', name: 'Sheriff Thomas', role: 'Bounties', look: { skin: 0xc09a80, coat: 0x2a3a4a, coat2: 0x223040, hood: 0x1e2a36, legs: 0x1e2a36, cape: 0x2a3a4a, glow: .3, scale: 1.4 } },
  { id: 'kist', name: 'Storage Chest', role: 'Storage', chest: true },
  { id: 'pakhuis', name: 'Keeper Aldwin', role: 'Storehouse', look: { skin: 0xc4a07e, coat: 0x5a4630, coat2: 0x4a3a28, hood: 0x3a3a3a, legs: 0x2e2820, boots: 0x1e1812, glow: .3, scale: 1.35 } },
  { id: 'trijntje', name: 'Storyteller Sophia', role: 'Tales', look: { skin: 0xc8a898, coat: 0x2a2a3a, coat2: 0x222230, hood: 0x5a5a6a, legs: 0x1a1a22, hunch: true, staff: true, glow: .3, scale: 1.25 } },
];
{ const LK = { turf: { skin: 0xc0987a, coat: 0x5a5048, coat2: 0x3e3830, shoulder: 0x8a8478, sleeve: 0x5a5048, legs: 0x3a3228, cape: 0x8a2a22, glow: .3, scale: 1.45 },
    herb: { skin: 0xd0aa90, coat: 0x3a4a2a, coat2: 0x2a3820, hood: 0x4a3a5a, legs: 0x2a2a20, staff: true, glow: .3, scale: 1.3 },
    poach: { skin: 0xb89070, coat: 0x3a4a2a, coat2: 0x2e3a22, hood: 0x2a2a1e, legs: 0x2a2418, boots: 0x1e1610, cape: 0x3a4a2a, glow: .3, scale: 1.35 } };
  for (const S of RU.CSET_SHOPS) NPCS.push({ id: S.id, name: S.who, role: S.n, shop: 'cset', cls: S.cls, look: LK[S.cls] }); }
NPCS.push({ id: 'markt', name: 'The Market Board', role: 'Market', board: true });
if (ATILE) NPCS.length = 0; // the villagers live in Millbrook
// people who live out in the wild come with their map tile; some of them have a task for you
const LOOKS = { Forester: { skin: 0xc09a80, coat: 0x3a5a2a, coat2: 0x2e4a22, hood: 0x4a3a22, legs: 0x2a2a1a, boots: 0x2a1e14, glow: .3, scale: 1.35 },
  Reeve: { skin: 0xb8907a, coat: 0x6a2a1e, coat2: 0x52201a, hood: 0x2a1e18, legs: 0x2a2018, boots: 0x1e1612, cape: 0x4a1a14, glow: .35, scale: 1.45 },
  HerbWife: { skin: 0xc8a088, coat: 0x4a5a2e, coat2: 0x3a4a24, hood: 0x6a4a5a, legs: 0x2e2a1e, boots: 0x2a1e14, hunch: true, staff: true, glow: .3, scale: 1.25 },
  Miner: { skin: 0xb8906e, coat: 0x4a4038, coat2: 0x3a3028, hood: 0x2a2620, legs: 0x2e2820, boots: 0x1e1812, hunch: true, glow: .3, scale: 1.3 },
  Toll: { skin: 0xc4a084, coat: 0x6a4a1e, coat2: 0x52381a, hood: 0x3a2a18, legs: 0x2e2418, boots: 0x1e1610, cape: 0x8a3a22, glow: .3, scale: 1.4 },
  _: { skin: 0xc8a088, coat: 0x5a4a38, coat2: 0x4a3c2e, hood: 0x6a5a44, legs: 0x3a3028, glow: .3, scale: 1.3 } };
if (ATILE) for (const t of ATILE.npcs || []) if (Math.abs(t.x) < EDGE && Math.abs(t.z) < EDGE && t.name) {
  const tx = v => String(v || '').replace(/[<>&]/g, '').slice(0, 400), q = t.quest;
  const Q = q && typeof q.kind === 'string' && q.need > 0 ? { t: tx(q.t), kind: q.kind, need: q.need | 0, lv: q.lv | 0, gold: q.gold | 0, rar: clamp(q.rar | 0, 0, 3), text: tx(q.text), done: tx(q.done) } : null;
  NPCS.push({ id: 't' + t.id, tid: t.id | 0, name: tx(t.name).slice(0, 40), role: tx(t.role || 'Villager').slice(0, 30), x: t.x, z: t.z, quest: Q, shop: t.shop === 'embers' ? 'embers' : null, look: Object.hasOwn(LOOKS, t.role) ? LOOKS[t.role] : LOOKS._ });
}
// a toll-keeper beside every gate to another area: he opens that road for you, for gold (rules.js ROAD_LV, roadCost)
// he stands beside the gate, on the first free and dry spot (either side, a little further in if a rock or a wall is in the way)
GATES.forEach((G, gi) => { if (!G.open || G.to === '0_0' || !Object.hasOwn(RU.ROAD_LV, G.to)) return;
  const ax = Math.cos(G.rot), az = -Math.sin(G.rot), L = Math.hypot(G.x, G.z) || 1, ix = -G.x / L, iz = -G.z / L;
  let at = null; for (const inw of [2.5, 4, 6, 8]) for (const al of [3.8, -3.8, 5.5, -5.5]) { const x = G.x + ax * al + ix * inw, z = G.z + az * al + iz * inw; if (!at && freeAt(x, z, .9) && pondDepth(x, z) < .05) at = { x, z }; }
  at ||= freeSpot(G.x + ix * 4, G.z + iz * 4);
  NPCS.push({ id: `toll${gi}`, name: 'Toll-keeper', role: 'Road to ' + G.n, toll: G, x: at.x, z: at.z, look: LOOKS.Toll });
});
// the resident of this area (rules.js HOMES): builds you a house and sends what they gather to the Storehouse in Millbrook
if (ATILE && Object.hasOwn(RU.HOMES, AREA)) { const Q = RU.HOMES[AREA]; NPCS.push({ id: 'res', res: AREA, name: Q.who, role: Q.role, x: Q.x, z: Q.z, look: Q.kind === 'mine' ? LOOKS.Miner : LOOKS.HerbWife }); }
roadsShow(); // the gate labels and bars as the roads stand (a saved or a server hero shows them again when it loads)
for (const n of NPCS) {
  const [x, z] = n.tid !== undefined || n.toll || n.res ? [n.x, n.z] : polar(SHOPS[n.id], 10.6); n.x = x; n.z = z; n.face = Math.atan2(-x, -z); n.home = n.face;
  if (n.board) {
    const g = new THREE.Group(), wd = lam(0x4a3422), dk = lam(0x2e2216);
    g.add(box(.14, 2.5, .14, dk, -1.2, 1.25, 0), box(.14, 2.5, .14, dk, 1.2, 1.25, 0), box(2.8, .1, .5, dk, 0, 2.52, 0), box(2.3, 1.3, .08, wd, 0, 1.55, 0), box(.5, .3, .35, lam(0x5a4028), .8, .6, .25), box(.18, .06, .18, glowM(0xe8c060), .8, .78, .25));
    [0xd8d8d0, 0x6a9aff, 0xffd84a, 0xff9a3a, 0x5ae05a, 0xd8d8d0, 0x6a9aff].forEach((c, k) => g.add(box(.34, .42, .02, glowM(c), -.82 + (k % 4) * .54, 1.82 - Math.floor(k / 4) * .56 + (k % 2) * .06, .05)));
    g.position.set(x, heightAt(x, z), z); g.rotation.y = n.face; g.traverse(o => { o.castShadow = o.receiveShadow = true; }); scene.add(g); n.h = { g };
    n.label = document.createElement('div'); n.label.className = 'lbl npc'; n.label.innerHTML = `<b class="mk"></b>${n.name}<div class="role">&lt;${n.role}&gt;</div>`; $('#labels').appendChild(n.label);
    continue;
  }
  if (n.chest) {
    const g = new THREE.Group(), wd = lam(0x5a3a22), ir = lam(0x4a4a48);
    g.add(box(1.3, .7, .8, wd, 0, .35, 0), box(1.36, .22, .86, wd, 0, .8, 0), box(1.4, .08, .1, ir, 0, .5, .41), box(1.4, .08, .1, ir, 0, .5, -.41), box(.16, .2, .06, glowM(0xe8c060), 0, .62, .44));
    g.position.set(x, heightAt(x, z), z); g.rotation.y = n.face; g.traverse(o => { o.castShadow = o.receiveShadow = true; }); scene.add(g); n.h = { g };
    n.label = document.createElement('div'); n.label.className = 'lbl npc'; n.label.innerHTML = `<b class="mk"></b>${n.name}<div class="role">&lt;${n.role}&gt;</div>`; $('#labels').appendChild(n.label);
    addBlocker({ x, z, r: .7 }); continue;
  }
  n.h = humanoid(n.look);
  if (n.id === 'wubbe') { const hm = new THREE.Group(), hdl = new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, .55, 5), new THREE.MeshLambertMaterial({ color: 0x4a3420 })), head = new THREE.Mesh(new THREE.BoxGeometry(.24, .13, .13), new THREE.MeshLambertMaterial({ color: 0x6a6a6a })); hdl.position.y = -.2; head.position.y = -.47; hm.add(hdl, head); hm.position.set(0, -.55, .05); n.h.armR.add(hm); }
  n.h.g.position.set(x, heightAt(x, z), z); n.h.g.rotation.y = n.face; scene.add(n.h.g);
  n.label = document.createElement('div'); n.label.className = 'lbl npc'; n.label.innerHTML = `<b class="mk"></b>${n.name}<div class="role">&lt;${n.role}&gt;</div>`; $('#labels').appendChild(n.label);
  if (!n.toll && !n.res && n.id !== 'pakhuis') addBlocker({ x, z, r: .5 }); /* a toll-keeper, a resident and the Storehouse keeper are no blockers: the world the server checks (worldV) stays the same */
  if (n.id === 'trijntje') {
    const g = new THREE.Group(), wd = lam(0x4a3a2a), [bx, bz] = polar(SHOPS.trijntje + 9, 11.6);
    g.add(box(2, .1, .55, wd, 0, .5, 0), box(.1, .5, .5, wd, -.85, .25, 0), box(.1, .5, .5, wd, .85, .25, 0), box(2, .5, .08, wd, 0, .85, -.25));
    g.position.set(bx, heightAt(bx, bz), bz); g.rotation.y = n.face; g.traverse(o => { o.castShadow = o.receiveShadow = true; }); scene.add(g); addBlocker({ x: bx, z: bz, r: .9 });
    const [lx, lz] = polar(SHOPS.trijntje - 8, 11.4), l = new THREE.Group(); l.add(box(.12, 2.2, .12, lam(0x2a2018), 0, 1.1, 0), box(.3, .34, .3, glowM(0x9fd0a0), 0, 2.35, 0));
    l.position.set(lx, heightAt(lx, lz), lz); scene.add(l); LAMPS.push({ x: lx, y: 2.4, z: lz, c: 0x9fe0b0, i: 9 });
  }
}

// ---------- monsters: kinds, levels and camps spread over the zones ----------
// The game server runs these monsters from a copy of the map (poldergeist-server/world.json). After changing
// camps, monster stats or obstacles, run poldergeist-server/tools/world-dump.js and redeploy the server.
const KINDS = {
  drowned: { name: 'Wildman', hp: 34, dmg: [4, 7], speed: 1.7, r: .4, xp: 20, aggro: 9, plural: 'Wildmen', base: 1, look: { skin: 0x8aa494, coat: 0x2c3a33, coat2: 0x223029, hood: 0x26302b, legs: 0x26302b, hunch: true, glow: .2 } },
  ghost: { name: 'Mirewight', hp: 26, dmg: [4, 6], speed: 2.4, r: .45, xp: 24, aggro: 11, plural: 'Mirewights', base: 1.3 },
  witte: { name: 'Hedge Hag', hp: 30, dmg: [6, 9], speed: 2.2, r: .45, xp: 34, aggro: 13, plural: 'Hedge Hags', base: 1.3, ranged: true },
  veenlijk: { name: 'Barghest', hp: 64, dmg: [7, 11], speed: 1.3, r: .55, xp: 32, aggro: 8, plural: 'Barghests', base: 1.3, look: { skin: 0x5a4a34, coat: 0x2a2016, coat2: 0x221a12, hood: 0x1e1810, legs: 0x221a12, boots: 0x1a140e, hunch: true, glow: .15, scale: 1.3 } },
  giant: { name: 'Giant', hp: 150, dmg: [20, 24], speed: 1.2, r: .9, xp: 110, aggro: 10, plural: 'Giants', base: 2.4, big: true, look: { skin: 0x7a7870, coat: 0x6a685e, coat2: 0x55534a, shoulder: 0x84826f, legs: 0x5a5850, boots: 0x4a483f, scale: 2.4, glow: .1 } },
  turfgraver: { name: 'The Black Boar', hp: 240, dmg: [24, 30], speed: 1.4, r: 1.1, xp: 140, aggro: 14, plural: 'Black Boars', base: 2.8, big: true, boss: true, look: { skin: 0x6a5a48, coat: 0x3a2a1c, coat2: 0x2a2016, hood: 0x2a2016, shoulder: 0x5a4a38, legs: 0x2a2016, boots: 0x1a1410, spade: true, scale: 2.8, glow: .12 } },
  nekker: { name: 'Wolf-Man', hp: 48, dmg: [9, 13], speed: 2.6, r: .45, xp: 40, aggro: 11, plural: 'Wolf-Men', base: 1.15, look: { skin: 0x4a7a6a, coat: 0x1e3a34, coat2: 0x18302a, hood: 0x1e3a34, legs: 0x18302a, boots: 0x10201c, hunch: true, glow: .25, scale: 1.15 } },
  klok: { name: 'The Cockatrice King', hp: 280, dmg: [32, 40], speed: 1.4, r: 1.2, xp: 200, aggro: 15, plural: 'Cockatrice Kings', summon: 'nekker', call: 'The bell tolls: Wolf-Men rise from the water!', base: 2.9, big: true, boss: true, look: { skin: 0x8a9a90, coat: 0x1a2a2a, coat2: 0x142020, hood: 0x0e1818, shoulder: 0x3a4a44, legs: 0x142020, boots: 0x0e1414, cape: 0x2a3a3a, scale: 2.9, glow: .15 } },
  king: { name: 'The Wyvern Herald', hp: 260, dmg: [30, 36], speed: 1.5, r: 1.3, xp: 160, aggro: 16, plural: 'Wyvern Heralds', summon: 'ghost', call: 'The Wyvern Herald calls his beasts!', base: 3.3, big: true, boss: true },
  barrowking: { name: 'The King under the Hill', hp: 300, dmg: [34, 42], speed: 1.4, r: 1.2, xp: 220, aggro: 15, plural: 'Kings under the Hill', summon: 'ghost', call: 'The King under the Hill wakes his dead!', base: 3, big: true, boss: true },
  // a crypt boss can hold a cone (cone: every s, wind s, deg, r, and dmg (share of its hit) and/or slow (s)): a mark on the ground, then it lands
  basiliskqueen: { name: 'The Basilisk Queen', hp: 340, dmg: [36, 44], speed: 1.3, r: 1.3, xp: 260, aggro: 15, plural: 'Basilisk Queens', base: 3, big: true, boss: true, summon: 'veenlijk', call: 'The Basilisk Queen calls her brood!',
    cone: { every: 8, wind: 1.5, deg: 60, r: 9, slow: 3, col: 0xffe040, n: 'stony gaze' } },
  wyvernlord: { name: 'The Wyvern Lord', hp: 420, dmg: [40, 50], speed: 1.5, r: 1.5, xp: 320, aggro: 16, plural: 'Wyvern Lords', base: 3.5, big: true, boss: true, summon: 'nekker', call: 'The Wyvern Lord calls his beasts!',
    cone: { every: 10, wind: 1.2, deg: 45, r: 10, dmg: .7, col: 0xff7020, n: 'fire breath' } },
  // the Wild Marches' own beasts (3D models from the world builder): Wyverns, and Morvrax in his crater on The Brimstone Tarn.
  // fire: every s, n burning patches (one under each hero near, the rest around it), r, wind s (a mark first), dur s, dmg: share of its hit each .8 s you stand in one
  wyvern: { name: 'Wyvern', hp: 110, dmg: [15, 19], speed: 2, r: .8, xp: 80, aggro: 12, plural: 'Wyverns', base: 1.6, look: { skin: 0x4a7a5a, coat: 0x2e4a36, coat2: 0x243a2c, hood: 0x2e4a36, legs: 0x243a2c, boots: 0x1a2a20, hunch: true, glow: .2, scale: 1.6 } },
  // (a test: four times as big, as tough and as strong, his breath and fire four times as wide)
  morvrax: { name: 'Morvrax', hp: 1600, dmg: [160, 192], speed: 1.5, r: 6, xp: 330, aggro: 28, plural: 'Morvraxes', base: 12, size: 4, big: true, boss: true,
    cone: { every: 9, wind: 1.2, deg: 50, r: 40, dmg: .7, col: 0xff6020, n: 'brimstone breath' }, fire: { every: 12, n: 5, r: 9.6, wind: 1, dur: 6, dmg: .2, col: 0xff5010 },
    // his own moves (rules.js bossMove): rush = Charge (target past min m, every s: a strip len x w m marked for wind s, run in run s, dmg x his hit, push m aside),
    // leap (past min m: a ring of r m where the target stood, wind s, then he lands: dmg, slow s at slowK speed), gust (a hero at min-max m: wind s,
    // then every hero within max m is drawn pull m to him, no damage), rage (at that share of his life: a roar of roar s, then speed, every wait x cd)
    rush: { every: 8, min: 14, wind: 1, len: 30, w: 5, run: .8, dmg: .6, push: 4, col: 0xff7a30 }, leap: { every: 15, min: 20, wind: 1.4, r: 8, dmg: .8, slow: 2, slowK: .6, col: 0xff4020 },
    gust: { every: 12, min: 12, max: 25, wind: 1.2, pull: 6, col: 0xd8b080 }, rage: { at: .5, roar: 1.5, speed: 2.2, cd: .75 },
    look: { skin: 0x6a3a2a, coat: 0x3a1e16, coat2: 0x2a1610, hood: 0x2a1610, shoulder: 0x7a4a30, legs: 0x2a1610, boots: 0x1e100c, cape: 0x5a1a0a, hunch: true, glow: .5, scale: 12 } },
  // the wyvern brood (3D models from the world builder): the Wyrmling took the Wildmen's and Mirewights' places (between the two in strength), the Fen Wyvern most Barghests' (as strong)
  wyrmling: { name: 'Wyrmling', hp: 30, dmg: [4, 6], speed: 2, r: .45, xp: 22, aggro: 10, plural: 'Wyrmlings', base: 1, look: { skin: 0x6a9a5a, coat: 0x3a5a34, coat2: 0x2e4a2a, hood: 0x3a5a34, legs: 0x2e4a2a, boots: 0x22361e, hunch: true, glow: .2 } },
  fenwyvern: { name: 'Fen Wyvern', hp: 64, dmg: [7, 11], speed: 1.3, r: .7, xp: 32, aggro: 8, plural: 'Fen Wyverns', base: 1.4, look: { skin: 0x4a7a4a, coat: 0x2a4a2e, coat2: 0x223a26, hood: 0x2a4a2e, legs: 0x223a26, boots: 0x182a1a, hunch: true, glow: .15, scale: 1.4 } },
  poacher: { name: 'Outlaw Poacher', hp: 36, dmg: [7, 10], speed: 2.3, r: .42, xp: 36, aggro: 13, plural: 'Outlaw Poachers', base: 1.05, ranged: true, look: { skin: 0xb08a6a, coat: 0x3a4a28, coat2: 0x2e3a20, hood: 0x2f4a22, legs: 0x3a3020, boots: 0x2a2018, bow: true, glow: .12, scale: 1.05 } },
  // the Wyvern Herald's cult (no 3D model: the people's body): a Wyvern Cultist is as strong as the Wolf-Man whose camp it took, a Flamecaller
  // as the Hedge Hag (it throws fire from afar, and drift: it moves as she does, hovering, swaying in the chase, never stopped by a stone); their camps keep an altar (cult)
  cultist: { name: 'Wyvern Cultist', hp: 48, dmg: [9, 13], speed: 2.6, r: .45, xp: 40, aggro: 11, plural: 'Wyvern Cultists', base: 1.05, cult: true, look: { skin: 0xb89a80, coat: 0x4a1a1a, coat2: 0x3a1414, hood: 0x2a0e0e, legs: 0x2a1a16, boots: 0x1a100c, cape: 0x6a1a10, knives: true, glow: .15, scale: 1.05 } },
  flamecaller: { name: 'Cult Flamecaller', hp: 30, dmg: [6, 9], speed: 2.2, r: .45, xp: 34, aggro: 13, plural: 'Cult Flamecallers', base: 1.05, ranged: true, cult: true, drift: true, bolt: 'fire', look: { skin: 0xb89a80, coat: 0x2a0e0e, coat2: 0x1e0a0a, hood: 0x6a1a10, legs: 0x1e0a0a, boots: 0x140a08, cape: 0x3a1010, staff: true, staffCol: 0xff7a2a, glow: .3, scale: 1.05 } },
  // the White Hart never fights: it runs from anyone who comes close, a little faster than you walk, but never far from its glade
  hart: { name: 'The White Hart', hp: 120, dmg: [0, 0], speed: 5, r: .6, xp: 120, aggro: 11, plural: 'White Harts', base: 1, passive: true, flee: true },
};
for (const n of NPCS) if (n.quest && !Object.hasOwn(KINDS, n.quest.kind)) n.quest = null; // a task for a monster this game does not know
const CAMPS = [];
for (let t = 0; t < 6000 && CAMPS.length < 74 && !ATILE; t++) {
  const x = (S() - .5) * (SIZE - 44), z = (S() - .5) * (SIZE - 44), r = Math.hypot(x, z);
  if (r < 38 || Math.max(Math.abs(x), Math.abs(z)) > EDGE - 8 || pathD(x, z) < 7 || pondDepth(x, z) > .25 || Math.hypot(x - ARENA.x, z - ARENA.z) < ARENA.r + 16) continue;
  if (CAMPS.some(c => Math.hypot(c.x - x, c.z - z) < 21)) continue;
  const zi = zoneAt(x, z), Z = ZONES[zi], r0 = ZONES[zi - 1].r1, f = clamp((r - r0) / (Math.min(Z.r1, 170) - r0), 0, 1);
  const lv = Math.round(lerp(Z.lv[0], Z.lv[1], f) + (S() - .5));
  let kinds;
  if (zi === 1) kinds = Array(3 + Math.floor(S() * 2)).fill('drowned');
  else if (zi === 2) { const u = S(); kinds = u < .35 ? Array(3 + Math.floor(S() * 2)).fill('ghost') : u < .55 ? ['drowned', 'drowned', 'ghost', 'ghost'] : u < .8 ? ['witte', 'witte', 'ghost'] : ['veenlijk', 'veenlijk', 'ghost']; }
  else { const u = S(); kinds = u < .3 ? ['giant', 'ghost', 'ghost'] : u < .5 ? ['giant', 'giant'] : u < .68 ? ['veenlijk', 'veenlijk', 'veenlijk'] : u < .84 ? ['giant', 'witte', 'witte'] : ['giant', 'drowned', 'drowned', 'ghost']; }
  CAMPS.push({ x, z, lv: clamp(lv, Z.lv[0], Z.lv[1]), kinds, active: false, respawn: 0, members: [] });
}
// Millbrook is the first area: it keeps 17 of those camps, with one monster fewer (never under 2): first up to 6 of level 2-4 for new heroes (30 m apart) and 3 Mirewight camps in Fenwood (Wyrmlings once the brood takes them over below; bounties ask for those), then the rest at least 48 m from every camp kept
{ const keep = [], far = (c, d) => keep.every(k => Math.hypot(k.x - c.x, k.z - c.z) >= d); for (const c of CAMPS) if (c.lv <= 4 && keep.length < 6 && far(c, 30)) keep.push(c); for (const c of CAMPS) if (c.kinds.every(k => k === 'ghost') && keep.filter(k => k.kinds.every(x => x === 'ghost')).length < 3 && far(c, 30)) keep.push(c); for (const c of CAMPS) if (keep.length < 17 && !keep.includes(c) && far(c, 48)) keep.push(c); for (const c of keep) if (c.kinds.length > 2) c.kinds.pop(); CAMPS.length = 0; CAMPS.push(...keep); }
for (const c of CAMPS) c.kinds = c.kinds.map(k => k === 'drowned' || k === 'ghost' ? 'wyrmling' : k); // the wyvern brood holds Millbrook's open land (the crypts keep their dead)
CAMPS.push({ x: ARENA.x, z: ARENA.z + 2, lv: 10, kinds: ['king'], active: false, respawn: 0, members: [], boss: true });
DUN2.map.forEach((row, j) => [...row].forEach((c, i) => {
  if (c !== 'c' && c !== 'B') return; const [x, z] = dPos(i, j, DUN2);
  if (c === 'B') CAMPS.push({ x, z, lv: 12, kinds: ['klok'], active: false, respawn: 0, members: [], boss: true, dun: true });
  else CAMPS.push({ x, z, lv: Math.round(10 + j / DUN2.map.length * 1.4), kinds: [['nekker', 'nekker', 'drowned'], ['witte', 'nekker', 'veenlijk'], ['nekker', 'nekker', 'nekker'], ['veenlijk', 'witte', 'witte']][(i + j) % 4], active: false, respawn: 0, members: [], dun: true });
}));
DUN.map.forEach((row, j) => [...row].forEach((c, i) => {
  if (c !== 'c' && c !== 'B') return; const [x, z] = dPos(i, j);
  if (c === 'B') CAMPS.push({ x, z, lv: 9, kinds: ['turfgraver'], active: false, respawn: 0, members: [], boss: true, dun: true });
  else CAMPS.push({ x, z, lv: Math.round(6 + j / DUN.map.length * 2.4), kinds: [['veenlijk', 'veenlijk', 'drowned'], ['witte', 'veenlijk', 'ghost'], ['drowned', 'drowned', 'veenlijk', 'ghost']][(i + j) % 3], active: false, respawn: 0, members: [], dun: true });
}));
if (ATILE) { CAMPS.length = 0; let k = 0; if (TDUN) DUN.map.forEach((row, j) => [...row].forEach((c, i) => {
  if (c !== 'c' && c !== 'B') return; const [x, z] = dPos(i, j);
  if (c === 'B') CAMPS.push({ x, z, lv: TDUN.boss[1], kinds: [TDUN.boss[0]], active: false, respawn: 0, members: [], boss: true, dun: true });
  else CAMPS.push({ x, z, lv: Math.round(lerp(TDUN.lv[0], TDUN.lv[1], clamp((j - 1) / (DUN.map.length - 7), 0, 1))), kinds: TDUN.kinds[k++ % TDUN.kinds.length].slice(), active: false, respawn: 0, members: [], dun: true });
})); for (const c of ATILE.camps) CAMPS.push({ x: c.x, z: c.z, lv: c.lv, kinds: c.kinds.slice(), active: false, respawn: 0, members: [], ...(c.boss ? { boss: true } : {}) }); }
// the cult's altar at the heart of each of its camps: a stone table, a red cloth and a fire bowl (looks only: nothing to walk around)
const ALTAR = { st: new THREE.MeshLambertMaterial({ color: 0x4a4644 }), cloth: new THREE.MeshLambertMaterial({ color: 0x7a1a12 }), fire: new THREE.MeshBasicMaterial({ color: 0xff7a2a }) };
function addAltar(x, z) {
  const g = new THREE.Group(), bowl = new THREE.Mesh(new THREE.CylinderGeometry(.16, .1, .14, 8), ALTAR.st), fire = new THREE.Mesh(new THREE.SphereGeometry(.12, 8, 6), ALTAR.fire);
  bowl.position.set(.38, .71, 0); fire.position.set(.38, .8, 0); fire.scale.y = .6;
  g.add(box(.9, .5, .6, ALTAR.st, 0, .25, 0), box(1.3, .14, .8, ALTAR.st, 0, .57, 0), box(.5, .03, .84, ALTAR.cloth, 0, .65, 0), bowl, fire);
  g.position.set(x, heightAt(x, z), z); g.rotation.y = (Math.abs(x * 7 + z * 13)) % 6.28; scene.add(g); return g;
}
const ALTARS = CAMPS.filter(c => !c.dun && !c.boss && c.kinds.some(k => KINDS[k].cult)).map(c => addAltar(c.x, c.z));
// ---------- gathering spots: peat banks, herb patches and snare runs, tier by zone (the same for everyone: the server has them in world.json)
const NODES = [];
{
  const S2 = mulberry(4242), TIERS = [['peat', 'herb1', 'snare1'], ['iron', 'herb2', 'snare2'], ['deep', 'herb3', 'snare3']];
  if (ATILE) { // a map tile keeps 60% of its gathering spots of each kind (at least one), and its cooking fire
    const all = (ATILE.nodes || []).filter(([t]) => RU.NODE_TYPES[t]), left = {}; for (const [t] of all) left[t] = (left[t] || 0) + 1;
    for (const t in left) if (!RU.isFire(t)) left[t] = Math.max(1, Math.round(left[t] * .6));
    for (const [type, x, z] of all) if (left[type]-- > 0) NODES.push({ i: NODES.length, type, T: RU.NODE_TYPES[type], x, z, node: true, u: RU.NODE_TYPES[type].uses, back: 0 });
  }
  for (let k = 0; k < 4000 && NODES.length < 66 && !ATILE; k++) {
    const a = S2() * 6.28, r = 34 + S2() * (EDGE - 40), x = Math.cos(a) * r, z = Math.sin(a) * r, tier = r < 74 ? 0 : r < 122 ? 1 : 2;
    if (!okSpot(x, z, 1.2) || NODES.some(N => Math.hypot(N.x - x, N.z - z) < 9)) continue;
    const type = TIERS[tier][Math.floor(S2() * 3)]; if (NODES.filter(N => N.type === type).length >= [4, 2, 0][tier]) continue; // Millbrook: tier-1 spots and a few of tier 2
    NODES.push({ i: NODES.length, type, T: RU.NODE_TYPES[type], x, z, node: true, u: RU.NODE_TYPES[type].uses, back: 0 });
  }
  // the nearest open water from a bank: direction a (0 = +z) and how far; null when there is none close by
  const wetAt = (x, z) => pondDepth(x, z) > .05 || heightAt(x, z) < WL - .05;
  const waterDir = (x, z) => { let best = null; for (let a = 0; a < 6.28; a += .1) for (let r = .5; r <= 4; r += .25) if (wetAt(x + Math.sin(a) * r, z + Math.cos(a) * r)) { if (!best || r < best.d) best = { a, d: r }; break; } return best; };
  const addNode = (type, x, z) => NODES.push({ i: NODES.length, type, T: RU.NODE_TYPES[type], x, z, node: true, u: RU.NODE_TYPES[type].uses || 0, back: 0 });
  if (!ATILE) { // fishing spots on the banks of the meres (tier by distance from the village), and a cooking fire on the green
    const nf = [0, 0, 0];
    for (const p of PONDS) {
      const d = Math.hypot(p.x, p.z), tier = d < 74 ? 0 : d < 122 ? 1 : 2; if (p.r < 2.5 || nf[tier] >= [4, 2, 0][tier]) continue;
      for (let k = 0; k < 10; k++) {
        const a = S2() * 6.28; let r = p.r * .5; while (r < p.r * 2.5 && pondDepth(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r) >= .02) r += .25;
        const x = p.x + Math.cos(a) * (r + .7), z = p.z + Math.sin(a) * (r + .7);
        if (Math.hypot(x, z) < 30 || pondDepth(x, z) >= .02 || !waterDir(x, z) || pathD(x, z) < 1.5 || !freeAt(x, z, .8) || Math.hypot(x - ARENA.x, z - ARENA.z) < ARENA.r + 4 || NODES.some(N => Math.hypot(N.x - x, N.z - z) < 7)) continue;
        addNode(['fish1', 'fish2', 'fish3'][tier], x, z); nf[tier]++; break;
      }
    }
    for (let k = 0; k < 400; k++) { const a = S2() * 6.28, r = 12 + S2() * 14, x = Math.cos(a) * r, z = Math.sin(a) * r; if (pathD(x, z) > 2.5 && freeAt(x, z, 1.8) && pondDepth(x, z) < .02) { addNode('fire', x, z); break; } }
  }
  const M = (c, e) => new THREE.MeshLambertMaterial({ color: c, emissive: e || 0x000000 });
  const LOOK = {
    dig: [[0x4a3424, 0x2a1c12], [0x6a3a1e, 0xc0602a], [0x1c1e26, 0x6a8ad0]],
    forage: [[0x3a6a2a, 0xffb040], [0x3a5a4a, 0xd8eef8], [0x2a2a3a, 0xb070ff]],
    trap: [[0x3e3a24, 0xc8a070], [0x3a3220, 0xe8803a], [0x26261c, 0x5ad0a0], [0x2a1a20, 0xff5a7a]],
    fish: [[0x4a6a3a, 0xb0c0c8], [0x3a5a30, 0x8ab07a], [0x2a3a30, 0x7a8aa0], [0x2a2a40, 0xc8b0e0]],
  };
  LOOK.dig.push([0x2a2430, 0xffe27a]); LOOK.forage.push([0x24304a, 0x9ad8ff]);
  for (const N of NODES) {
    const g = new THREE.Group(), tier = Object.values(RU.NODE_TYPES).filter(T => T.sk === N.T.sk && T.lv < N.T.lv).length, /* its look: its rank among the spots of its skill (not its level) */ [c0, c1] = N.T.fire ? [0x5a5a58, 0xff9a3a] : LOOK[N.T.sk][tier], glow = tier >= 2 ? c1 : 0;
    if (N.T.fire) { // a ring of stones, crossed logs and a flame (it flickers in nodeTick)
      for (let i = 0; i < 8; i++) { const st = new THREE.Mesh(new THREE.DodecahedronGeometry(.2, 0), M(c0)); st.position.set(Math.cos(i * .785) * .75, .1, Math.sin(i * .785) * .75); g.add(st); }
      for (let i = 0; i < 3; i++) { const l = new THREE.Mesh(new THREE.CylinderGeometry(.08, .1, 1.1, 5), M(0x4a3020)); l.rotation.set(Math.PI / 2, 0, i * 1.05); l.position.y = .15; g.add(l); }
      const f = new THREE.Mesh(new THREE.ConeGeometry(.35, 1, 6), new THREE.MeshBasicMaterial({ color: c1, transparent: true, opacity: .85 })); f.position.y = .6; g.add(f); N.flame = f;
      const spit = new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, 1.8, 4), M(0x3a2a1a)); spit.rotation.z = Math.PI / 2; spit.position.y = 1.05; g.add(spit);
      for (const sx of [-.85, .85]) { const post = new THREE.Mesh(new THREE.CylinderGeometry(.04, .05, 1.1, 4), M(0x3a2a1a)); post.position.set(sx, .55, 0); g.add(post); }
    } else if (N.T.sk === 'fish') { // reeds on the bank and rings on the water where the fish rise
      for (let i = 0; i < 7; i++) { const r = new THREE.Mesh(new THREE.ConeGeometry(.04, 1 + (i % 3) * .3, 3), M(c0)); r.position.set(-.5 + (i % 4) * .3, .5, -.3 + Math.floor(i / 4) * .5); r.rotation.z = (i % 3 - 1) * .15; g.add(r); }
      const W0 = waterDir(N.x, N.z) || { a: N.i * 2.3, d: 1 }, dd = W0.d + .9; N.wa = W0.a; N.bx = N.x + Math.sin(W0.a) * dd; N.bz = N.z + Math.cos(W0.a) * dd;
      const ry0 = Math.max(WL, heightAt(N.bx, N.bz)) + .04 - heightAt(N.x, N.z);
      for (let i = 0; i < 2; i++) { const ring = new THREE.Mesh(new THREE.TorusGeometry(.35 + i * .3, .025, 4, 16), M(c1, glow || c1)); ring.rotation.x = Math.PI / 2; ring.position.set(0, ry0, dd); g.add(ring); (N.rings ||= []).push(ring); }
    } else if (N.T.sk === 'dig') { // a cut bank of peat with a heap of sods, or a rusty bog with stones, or black rock with a blue glint
      const bank = new THREE.Mesh(new THREE.CylinderGeometry(1, 1.25, .55, 7), M(c0)); bank.position.y = .2; g.add(bank);
      for (let i = 0; i < 4; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(.38, .2, .24), M(i % 2 ? c0 : c1, i % 2 ? 0 : glow)); b.position.set(Math.cos(i * 1.7) * .55, .55 + (i % 2) * .12, Math.sin(i * 1.7) * .55); b.rotation.y = i; g.add(b); }
    } else if (N.T.sk === 'forage') { // a low bush full of flowers
      for (let i = 0; i < 5; i++) { const b = new THREE.Mesh(new THREE.IcosahedronGeometry(.42 + (i % 2) * .1, 0), M(c0)); b.position.set(Math.cos(i * 1.26) * .45, .3, Math.sin(i * 1.26) * .45); g.add(b); }
      for (let i = 0; i < 9; i++) { const f = new THREE.Mesh(new THREE.SphereGeometry(.09, 5, 4), M(c1, tier ? c1 : 0)); f.position.set(Math.cos(i * 2.4) * .6, .55 + (i % 3) * .1, Math.sin(i * 2.4) * .6); g.add(f); }
    } else { // a beaten run through the grass with a stake and a snare
      const run = new THREE.Mesh(new THREE.CylinderGeometry(.75, .75, .04, 10), M(c0)); run.position.y = .03; g.add(run);
      const st = new THREE.Mesh(new THREE.CylinderGeometry(.05, .06, .8, 5), M(0x5a4028)); st.position.set(.3, .4, 0); g.add(st);
      const loop = new THREE.Mesh(new THREE.TorusGeometry(.2, .025, 4, 10), M(c1, glow)); loop.position.set(-.05, .25, 0); loop.rotation.y = Math.PI / 2; g.add(loop);
      for (let i = 0; i < 3; i++) { const t = new THREE.Mesh(new THREE.ConeGeometry(.12, .3, 4), M(c1, glow)); t.position.set(-.5 + i * .25, .1, .5); t.rotation.z = 1.4; g.add(t); }
    }
    g.traverse(o => { if (o.isMesh) o.castShadow = true; });
    const ry = N.T.sk === 'fish' ? N.wa : N.i * 2.3;
    g.position.set(N.x, heightAt(N.x, N.z), N.z); g.rotation.y = ry; scene.add(g); N.g = g;
  }
}
// numbers from a save or the server, only known keys, clamped
function setNums(dst, src, keys, max) { for (const k in dst) delete dst[k]; for (const k of keys) { const v = src && src[k]; if (Number.isFinite(v) && v > 0) dst[k] = Math.min(max, Math.round(v)); } }
const skLv = id => RU.skillLv(sk[id]);
function gainSkill(id, n) {
  const before = skLv(id); sk[id] = Math.min(RU.SKILL_XP_MAX, (sk[id] || 0) + n); const L = skLv(id);
  if (L > before) { banner(`${RU.SKILLS[id].n.toUpperCase()} LEVEL ${L}`, RU.SKILLS[id].d); SFX.level(); buzz([30, 30, 30]); log(`Your ${RU.SKILLS[id].n} is now level ${L}.`, 'sys'); ring(player.x, player.z, .5, 0x8ae05a, .8, 5); }
  renderSkl();
}
// working a gathering spot: walk there, work for a few seconds (the swing animation), get materials and XP, repeat until it is used up
let work = null;
function startWork(N) {
  if (player.dead) return;
  if (N.T.fire) { toggleSkl(true); return; }
  const T = N.T; if (skLv(T.sk) < T.lv) { toast(`You need ${RU.SKILLS[T.sk].n} level ${T.lv} for the ${T.n}`); SFX.clank(); return; }
  if (N.u <= 0 && now < N.back) { toast(`The ${T.n} needs ${Math.ceil(N.back - now)}s to grow back`); return; }
  if (N.u <= 0) N.u = T.uses;
  work = { N, t: 0, beat: 0 }; moveTarget = null; chase = null; channel = null;
}
function workTick(dt) {
  const N = work.N; player.face = N.bx !== undefined ? Math.atan2(N.bx - player.x, N.bz - player.z) : Math.atan2(N.x - player.x, N.z - player.z); work.t += dt; work.beat -= dt;
  if (N.T.sk === 'fish') { fishTick(N); if (work.beat <= 0) work.beat = 1.4; }
  else if (work.beat <= 0) { work.beat = .75; player.swingT = now; player.swingHit = true; plainSwing(); SFX.swing(); emit(N.x, .5, N.z, { n: 8, color: N.T.sk === 'forage' ? [.5, .8, .3] : N.T.sk === 'dig' ? [.35, .25, .15] : [.7, .6, .4], size: 9, life: .5, speed: 1.5, vy: 1.5 }); }
  if (work.t < N.T.t) return;
  N.u--; if (N.u <= 0) N.back = now + N.T.back;
  if (heroMode()) srvAct({ a: 'gather', n: N.i }); else gotMats(N.i, RU.gatherRoll(R, N.type), N.T.sk, RU.skillGain(N.T.sk, cls, N.T.xp));
  if (N.u > 0) { work.t = 0; } else { work = null; log(`The ${N.T.n} is used up for now.`, 'sys'); }
}
// fishing: a rod held out over the water, a line and a float that bobs and dips when a fish bites
const rod = (() => {
  const g = new THREE.Group(), m = new THREE.MeshLambertMaterial({ color: 0x6a4a2a });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(.015, .035, 2.6, 5), m); pole.position.y = 1.3; const arm = new THREE.Group(); arm.add(pole); g.add(arm);
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: 0xe8e8e0, transparent: true, opacity: .7 }));
  const bob = new THREE.Mesh(new THREE.SphereGeometry(.07, 6, 5), new THREE.MeshLambertMaterial({ color: 0xff4a3a, emissive: 0x401010 }));
  line.frustumCulled = false; g.visible = line.visible = bob.visible = false; scene.add(g); scene.add(line); scene.add(bob); return { g, arm, line, bob, tip: new THREE.Vector3() };
})();
function fishTick(N) {
  const f = player.face, hx = player.x + Math.sin(f) * .35 + Math.cos(f) * .25, hz = player.z + Math.cos(f) * .35 - Math.sin(f) * .25, hy = heightAt(player.x, player.z) + 1.05;
  rod.g.visible = rod.line.visible = rod.bob.visible = true; rod.g.position.set(hx, hy, hz); rod.g.rotation.set(0, f, 0); rod.arm.rotation.x = 1.05 + Math.sin(now * 1.3) * .04;
  rod.g.updateMatrixWorld(true); rod.arm.children[0].localToWorld(rod.tip.set(0, 1.3, 0));
  const bite = work.t > N.T.t * .75, wx = N.bx, wz = N.bz, by = Math.max(WL, heightAt(wx, wz)) + .03 + (bite ? -.06 + Math.sin(now * 20) * .04 : Math.sin(now * 3) * .02);
  rod.bob.position.set(wx, by, wz); rod.line.geometry.setFromPoints([rod.tip, rod.bob.position]);
  if (bite && !work.bit) { work.bit = true; emit(wx, by, wz, { n: 10, color: [.6, .75, .9], size: 8, life: .5, speed: 1.2, vy: 1.2 }); SFX.drink(); }
  if (work.t < .1) work.bit = false;
}
const hideRod = () => { if (rod.g.visible) rod.g.visible = rod.line.visible = rod.bob.visible = false; };
function gotMats(n, got, skId, gxp) {
  const N = NODES[n], names = [];
  for (const m in got) { if (!RU.MATS[m]) continue; mats[m] = Math.min(RU.MAT_MAX, (mats[m] || 0) + got[m]); names.push(`${got[m]} ${RU.MATS[m].n}`); }
  if (names.length) { log(`You gather ${names.join(' and ')}. +${gxp} ${RU.SKILLS[skId].n} XP`, 'loot'); dmgText(player.x, 2.8, player.z, '+' + names.join(', '), RU.MATS[Object.keys(got)[0]].css); SFX.pickup(); }
  if (RU.SKILLS[skId]) gainSkill(skId, gxp); save();
}
// the spots near you: a name tag on the nearest, a used-up spot sinks a little
function nodeTick() {
  let best = null, bd = 9;
  if (!(work && work.N.T.sk === 'fish')) hideRod();
  buffTick();
  const nf = !!nearFire(); if (nf !== nodeTick.nf) { nodeTick.nf = nf; if ($('#skl').style.display === 'block') renderSkl(); }
  for (const N of NODES) {
    const d = Math.hypot(N.x - player.x, N.z - player.z); if (d > 60) continue;
    if (N.flame) { N.flame.scale.set(1 + Math.sin(now * 13 + N.i) * .12, 1 + Math.sin(now * 9.7) * .2, 1 + Math.cos(now * 11) * .12); }
    if (N.rings) N.rings.forEach((r, k) => { const q = (now * .5 + k * .5) % 1; r.scale.setScalar(.6 + q * 1.2); r.material.opacity = 1 - q; r.material.transparent = true; });
    const used = N.u <= 0 && now < N.back; if (N.used !== used) { N.used = used; N.g.scale.setScalar(used ? .55 : 1); }
    if (d < bd) { bd = d; best = N; }
  }
  const el = nodeTick.el ||= Object.assign(document.createElement('div'), { className: 'lbl node' }); if (!el.parentNode) $('#labels').appendChild(el);
  if (!best) { el.style.display = 'none'; return; }
  const T = best.T, ok = skLv(T.sk) >= T.lv, p = project(best.x, heightAt(best.x, best.z) + 1.5, best.z);
  const html = T.fire ? `${T.n}<small>Cooking · click to cook your catch</small>` : `${T.n}<small>${ok ? (best.used ? `grows back in ${Math.ceil(best.back - now)}s` : `${RU.SKILLS[T.sk].n} · click to work`) : `needs ${RU.SKILLS[T.sk].n} level ${T.lv}`}</small>`; if (el.innerHTML !== html) el.innerHTML = html;
  el.style.color = ok ? '#c8e8a0' : '#ff8a6a'; el.style.left = p.x + 'px'; el.style.top = p.y + 'px'; el.style.display = p.vis ? '' : 'none';
}
// ---------- skills panel (J): levels, XP and the materials pouch
function renderSkl() {
  const el = $('#skllist'); if (!el) return; const F = nearFire();
  el.innerHTML = RU.SKILL_IDS.map(id => { const S1 = RU.SKILLS[id], L = skLv(id), base = RU.skillXpAt(L), need = L >= RU.SKILL_MAX ? 1 : RU.skillNeed(L), have = L >= RU.SKILL_MAX ? 1 : (sk[id] || 0) - base;
    return `<div class="skill"><span class="g">${S1.g}</span><div class="nm">${S1.n}${S1.cls === cls ? ' <i class="mine">+20% XP</i>' : ''}<small>${S1.d}</small><div class="bar"><i style="width:${Math.round(have / need * 100)}%"></i></div></div><b>${L}</b></div>`; }).join('') +
    buffHTML() +
    `<div class="sec">MATERIALS <button class="allm" data-a="allm">${renderSkl.all ? 'only mine' : 'show all'}</button></div><div class="mats">${RU.MAT_IDS.filter(m => !RU.MATS[m].food && !RU.MATS[m].buff && (renderSkl.all || mats[m])).map(m => `<div class="mat${mats[m] ? '' : ' none'}" title="${RU.MATS[m].n}">${matIconHTML(m, 'mg')}${RU.MATS[m].n}<b>${mats[m] || 0}</b></div>`).join('')}</div>` +
    `<div class="sec">FOOD & DRAUGHTS · click to use</div><div class="mats">${RU.MAT_IDS.filter(m => (RU.MATS[m].food || RU.MATS[m].buff) && (renderSkl.all || mats[m])).map(m => { const M = RU.MATS[m]; return `<button class="mat use${mats[m] ? '' : ' none'}" data-use="${m}" ${mats[m] ? '' : 'disabled'} title="${M.food ? `Heals ${Math.round(M.food.hp * 100)}% of your life over ${M.food.t}s` : M.buff.map(b => RU.BUFFS[b].d).join(', ') + ` for ${RU.BUFF_T / 60} minutes`}">${matIconHTML(m, 'mg')}${M.n}<b>${mats[m] || 0}</b></button>`; }).join('')}</div>` +
    `<div class="dim2">Gather at peat banks, herb patches, snare runs and fishing spots out in the wild (click them). Cook at a fire, brew at Healer Helen, smith at the blacksmith. F eats your food.</div>`;
  if (F) el.insertAdjacentHTML('afterbegin', cookHTML());
}
// cooking: at a fire, a few fish at once; some burn (fewer as your level rises above the recipe)
const nearFire = () => NODES.find(N => N.T.fire && Math.hypot(N.x - player.x, N.z - player.z) <= 7);
function cookHTML() {
  const L = skLv('cook');
  return `<div class="sec">COOKING AT THE FIRE · LEVEL ${L}</div>` + RU.RECIPES.filter(C => C.sk === 'cook').map(C => { const M = RU.MATS[C.mat], lock = L < C.lv, have = Math.min(RU.COOK_MAX, ...Object.entries(C.need).map(([m, n]) => Math.floor((mats[m] || 0) / n)));
    return `<div class="row">${matIconHTML(C.mat)}<div class="nm">${M.n}<small>${lock ? `<span style="color:#ff6a5a">needs Cooking level ${C.lv}</span>` : `${needHTML(C.need)} · +${C.xp} XP · burns ${Math.round(RU.burnChance(L, C.lv) * 100)}%`}</small></div><button data-cook="${C.id}" data-n="1" ${lock || !have ? 'disabled' : ''}>Cook</button><button data-cook="${C.id}" data-n="${RU.COOK_MAX}" ${lock || have < 2 ? 'disabled' : ''}>×${Math.max(2, have)}</button></div>`; }).join('');
}
function cook(k, n) {
  const C = RU.RECIPES.find(C => C.id === k && C.at === 'fire'), F = nearFire(); if (!C) return;
  if (!F) return toast('Stand by a cooking fire'); if (skLv('cook') < C.lv) return toast(`You need Cooking level ${C.lv}`); if (!RU.hasMats(mats, C.need)) return toast('You have nothing to cook');
  if (now < (cook.t || 0)) return; cook.t = now + .6; player.face = Math.atan2(F.x - player.x, F.z - player.z); player.swingT = now; player.swingHit = true; plainSwing();
  emit(F.x, 1, F.z, { n: 16, color: [1, .6, .2], size: 10, life: .6, speed: 1, vy: 2 }); SFX.drink();
  if (heroMode()) return srvAct({ a: 'craft', k, n }); // the server rolls the burning and sends 'cooked', then the hero
  let ok = 0, burnt = 0, L = skLv('cook');
  while (n-- > 0 && RU.hasMats(mats, C.need) && (mats[C.mat] || 0) < RU.MAT_MAX) { RU.takeMats(mats, C.need); if (R() < RU.burnChance(L, C.lv)) burnt++; else { ok++; mats[C.mat] = (mats[C.mat] || 0) + 1; } }
  cooked(k, ok, burnt);
}
function cooked(k, ok, burnt) {
  const C = RU.RECIPES.find(C => C.id === k); if (!C) return; const M = RU.MATS[C.mat];
  log(`You cook ${ok ? `${ok} ${M.n}` : 'nothing'}${burnt ? ` and burn ${burnt}` : ''}.${ok ? ` +${ok * C.xp} Cooking XP` : ''}`, ok ? 'loot' : 'sys');
  if (ok) { dmgText(player.x, 2.8, player.z, `+${ok} ${M.n}`, M.css); SFX.pickup(); gainSkill('cook', ok * C.xp); } else renderSkl();
  renderPots(); save();
}
// eating cooked fish heals over a few seconds; a draught makes you stronger for BUFF_T seconds (the server keeps when it ends)
const buffs = {}; // buff -> end time, seconds since 1970
const nowS = () => Date.now() / 1000;
function setBuffs(src, srvNow) { // end times from the server are in the server's clock: move them onto ours
  for (const k in buffs) delete buffs[k]; const t = nowS(), off = Number.isFinite(srvNow) ? t - srvNow : 0;
  for (const k of RU.BUFF_IDS) { const v = src && src[k] + off; if (Number.isFinite(v) && v > t) buffs[k] = Math.min(v, t + RU.BUFF_T); }
}
function useMat(k) {
  const M = RU.MATS[k]; if (!M || !(M.food || M.buff) || player.dead) return; if (!(mats[k] > 0)) return toast(`You have no ${M.n}`);
  if (M.food) { if (now < (player.cd.eat || 0)) return; if (player.hp >= player.maxHp && !(player.food && now < player.food.until)) return toast('You are not hungry'); player.cd.eat = now + RU.EAT_CD; player.food = { rate: player.maxHp * M.food.hp / M.food.t, until: now + M.food.t }; log(`You eat the ${M.n}.`, 'sys'); emit(player.x, 1.4, player.z, { n: 14, color: [1, .7, .35], size: 9, life: .6, speed: 1, vy: 1 }); SFX.pickup(); }
  else { const t = nowS(); for (const b of M.buff) buffs[b] = t + RU.BUFF_T; recalc(); log(`You drink the ${M.n}: ${M.buff.map(b => RU.BUFFS[b].d).join(', ')} for ${RU.BUFF_T / 60} minutes.`, 'loot'); banner(M.n.toUpperCase(), M.buff.map(b => RU.BUFFS[b].d).join(' · ')); emit(player.x, 1.2, player.z, { n: 40, color: [1, .85, .3], size: 14, life: .8, speed: 2, vy: 2 }); SFX.drink(); }
  if (--mats[k] <= 0) delete mats[k]; srvAct({ a: 'use', k }); renderSkl(); renderPots(); save();
}
const FOODS = () => RU.MAT_IDS.filter(m => RU.MATS[m].food && mats[m] > 0);
function eat() { // F: the smallest dish that fills the gap, else the biggest you have
  const list = FOODS(); if (!list.length) return toast('No cooked food · fish and cook at a fire');
  const miss = (player.maxHp - player.hp) / player.maxHp; useMat(list.find(m => RU.MATS[m].food.hp >= miss) || list[list.length - 1]);
}
function buffHTML() {
  const t = nowS(), on = RU.BUFF_IDS.filter(b => buffs[b] > t);
  return on.length ? `<div class="sec">ACTIVE</div>` + on.map(b => `<div class="skill"><span class="g" style="color:#ffd84a">⚗</span><div class="nm">${RU.BUFFS[b].n}<small>${RU.BUFFS[b].d}</small></div><b>${Math.ceil((buffs[b] - t) / 60)}m</b></div>`).join('') : '';
}
function buffTick() {
  if (now < (buffTick.t || 0)) return; buffTick.t = now + 1; const t = nowS(); let gone = false;
  for (const b in buffs) if (buffs[b] <= t) { delete buffs[b]; gone = true; log(`${RU.BUFFS[b].n} wears off.`, 'sys'); }
  if (gone) recalc();
  const el = $('#buffs'); if (el) { const html = RU.BUFF_IDS.filter(b => buffs[b] > t).map(b => `<span title="${RU.BUFFS[b].n}: ${RU.BUFFS[b].d}">⚗ ${RU.BUFFS[b].n} ${Math.floor((buffs[b] - t) / 60)}:${String(Math.floor((buffs[b] - t) % 60)).padStart(2, '0')}</span>`).join(''); if (el.innerHTML !== html) el.innerHTML = html; }
}
function toggleSkl(force) { const el = $('#skl'), on = force ?? el.style.display !== 'block'; closePanels(on ? 'skl' : null); el.style.display = on ? 'block' : 'none'; if (on) renderSkl(); }
// making things in town
const needHTML = need => Object.entries(need).map(([m, n]) => `<span style="color:${(mats[m] || 0) >= n ? RU.MATS[m].css : '#ff6a5a'}">${n} ${RU.MATS[m].n}</span>`).join(', ');
function craft(k) {
  const C = RU.RECIPES.find(C => C.id === k); if (!C) return;
  if (skLv(C.sk) < C.lv) return toast(`You need ${RU.SKILLS[C.sk].n} level ${C.lv}`); if (C.at) return; if (C.pot && pots[C.pot] + C.n > 99) return toast('You cannot carry more of those'); if (C.mat && (mats[C.mat] || 0) + C.n > RU.MAT_MAX) return toast('You cannot carry more of those'); if (!RU.hasMats(mats, C.need)) return toast('You do not have the materials');
  RU.takeMats(mats, C.need); srvAct({ a: 'craft', k });
  if (C.pot) { pots[C.pot] += C.n; renderPots(); log(`You brew ${C.n > 1 ? C.n + ' × ' : 'a '}${RU.POTS.find(p => p.id === C.pot).n}.`, 'loot'); SFX.drink(); }
  if (C.mat) { mats[C.mat] = (mats[C.mat] || 0) + C.n; log(`You brew a ${RU.MATS[C.mat].n}.`, 'loot'); SFX.drink(); }
  if (C.gold) { gold += C.gold; log(`You forge ${C.name.toLowerCase()} and earn ${C.gold} gold.`, 'loot'); SFX.clank(); SFX.coin(); }
  gainSkill(C.sk, RU.skillGain(C.sk, cls, C.xp)); renderShop(); renderInv(); save();
}
const upgItems = () => [...Object.entries(gear).filter(([, it]) => it).map(([s, it]) => ({ it, s })), ...bag.map((it, i) => ({ it, i })).filter(o => o.it)];
// the Forge: online the server rolls and answers with 'forged' (forgeWait until then); offline the game rolls
let forgeWait = 0, useWard = false;
function upgrade(key) {
  if (forgeWait > performance.now()) return;
  const o = key[0] === 's' ? { s: key.slice(1), it: gear[key.slice(1)] } : { i: +key.slice(1), it: bag[+key.slice(1)] }, F = o.it && RU.forgeNeed(o.it); if (!F) return;
  if (skLv('smith') < F.lv) return toast(`You need Smithing level ${F.lv}`); if (!RU.hasMats(mats, F.need)) return toast('You do not have the ore'); if (gold < F.gold) return toast(`You need ${F.gold} gold`);
  const ward = useWard && F.n >= RU.FORGE_BREAK && (mats.ward || 0) > 0;
  if (heroMode()) { forgeWait = performance.now() + 6000; srvAct({ a: 'upgrade', ...(o.s ? { s: o.s } : { i: o.i }), ...(ward ? { ward: 1 } : {}) }); SFX.clank(); renderShop(); setTimeout(() => { if (forgeWait && forgeWait <= performance.now()) { forgeWait = 0; renderShop(); } }, 6100); return; }
  RU.takeMats(mats, F.need); gold -= F.gold;
  const ok = Math.random() < RU.forgeChance(F.n), broke = !ok && F.n >= RU.FORGE_BREAK && !ward;
  if (ok) { const nu = RU.upgradeItem(o.it, F.n); if (o.s) gear[o.s] = nu; else bag[o.i] = nu; }
  else if (broke) { if (o.s) delete gear[o.s]; else bag[o.i] = null; }
  else if (ward) { if (--mats.ward <= 0) delete mats.ward; }
  forged(F.n, ok, broke, !ok && ward, o.it.name, RU.skillGain('smith', cls, F.xp));
}
// Salvage: an item from the bag back into Forge ore; rare and up and forged items ask first (a second click on that same item:
// salvSure remembers the item, not the slot, and is forgotten when the smith's window closes); online the server does it
let salvSure = null;
const salvKey = it => it.id ?? it.name;
function salvage(i) {
  const it = bag[i]; if (!it) return; const got = RU.salvageGet(it);
  if (RU.salvageAsk(it) && salvSure !== salvKey(it)) { salvSure = salvKey(it); renderShop(); return; }
  salvSure = null;
  if (Object.entries(got).some(([m, n]) => (mats[m] || 0) + n > RU.MAT_MAX)) return toast('Your pouch is full');
  if (heroMode()) { srvAct({ a: 'salvage', i, sure: 1 }); SFX.clank(); return; }
  bag[i] = null; for (const m in got) mats[m] = (mats[m] || 0) + got[m]; salvaged(it.name, got);
}
function salvaged(name, got) {
  const nm = String(name || 'the item'), txt = Object.entries(got).map(([m, n]) => `${n} ${RU.MATS[m].n}`).join(', ');
  log(`The smith takes ${nm} apart: ${txt}.`, 'loot'); toast(`Salvaged: ${txt}`); SFX.clank(); renderShop(); renderInv(); save();
}
// the outcome of a Forge attempt (from the server, or rolled offline); online the items come with the next hero message
function forged(n, ok, broke, ward, name, xp) {
  forgeWait = 0; const nm = String(name || 'the item').replace(/ \+\d+$/, '');
  if (ok) { log(`You forge ${nm} +${n}.`, 'loot'); toast(`${nm} +${n}!`); SFX.clank(); SFX.loot(n >= 10 ? 4 : 3); }
  else if (broke) { log(`The forge fails: ${nm} breaks apart.`, 'sys'); toast(`${nm} is destroyed`); SFX.clank(); }
  else if (ward) { log(`The forge fails, but the Wardstone keeps ${nm} whole. The stone is used up.`, 'sys'); toast('The Wardstone saved it'); SFX.clank(); }
  else { log(`The forge fails: ${nm} stays as it was. The ore and gold are gone.`, 'sys'); toast('The forge fails'); SFX.clank(); }
  if (xp > 0) gainSkill('smith', xp); recalc(); renderShop(); renderInv(); applyLook(); save();
}
const enemies = [];
// the blocky body of a kind (before its 3D model is here, or with models off)
function blockyMesh(kind) {
  const K = KINDS[kind], ghost = kind === 'ghost' || kind === 'witte';
  return ghost ? ghostMesh(kind === 'witte') : kind === 'king' ? kingMesh() : kind === 'barrowking' ? kingMesh({ skin: 0xb8c8c0, coat: 0x3a4a44, coat2: 0x2a3832, hood: 0x2a3430, shoulder: 0x8a948a, legs: 0x2a3430, cape: 0x1e3a2e, glow: .4, scale: 3 }, 0xd8e8d0) : kind === 'basiliskqueen' ? kingMesh({ skin: 0x8a9a6a, coat: 0x4a5a3a, coat2: 0x3a4a2e, hood: 0x3a4630, shoulder: 0x7a8a5a, legs: 0x2e3a26, cape: 0x5a6a2a, glow: .3, scale: 3 }, 0xe0d060) : kind === 'wyvernlord' ? kingMesh({ skin: 0x4a3a5a, coat: 0x2a2234, coat2: 0x1e1828, hood: 0x1a1422, shoulder: 0x5a4a6a, legs: 0x221a2a, cape: 0x3a1a4a, glow: .6, scale: 3.5 }, 0xc070ff) : kind === 'hart' ? hartMesh() : humanoid(K.look);
}
// the wyvern brood takes the colour of its land: fen-green (its own) in Millbrook and the marshes, stone-grey in the Iron Hills, fire-red in the Wild Marches
const BROOD = RU.WILD.AREAS.includes(AREA) ? { tint: '#d88a5a', glow: .35, glowCol: '#ff7030' } : ATILE && /Iron Hills/.test(ATILE.name || '') ? { tint: '#a8a49a' } : null;
const broodLook = kind => kind === 'wyrmling' || kind === 'fenwyvern' ? BROOD : null;
function spawnEnemy(kind, x, z, lv, camp, rising) {
  const K = KINDS[kind], giant = !!K.big, ghost = kind === 'ghost' || kind === 'witte';
  const mk = monOn() && MD.monKey(kind); if (mk && !MD.monReady(mk)) MD.loadMon(mk).then(D => { if (D) upgradeMonsters(); }); // the world builder's 3D body, once it is here
  const h = mk && MD.monReady(mk) ? MD.makeMon(mk, K.base, undefined, K.size, kind, broodLook(kind)) : blockyMesh(kind);
  scene.add(h.g); h.g.rotation.order = 'YXZ'; // turn first, then lean: a stagger or a fall tips the body in its own frame
  const hp0 = RU.monHp(K.hp, kind, K.boss, !!(camp && camp.boss), lv), dm = 1 + (lv - 1) * .16;
  const e = { kind, x, z, h, lv, camp, hx: x, hz: z, state: 'idle', wx: x, wz: z, wt: 0, hp: hp0, maxHp: hp0, dmg: K.dmg.map(v => Math.round(v * dm)), xp: Math.round(K.xp * (1 + (lv - 1) * .4)),
    speed: K.speed, r: K.r, cd: 0, slamCd: 2, sumT: 0, rise: rising ? 0 : 1, flash: 0, dead: 0, name: K.name, face: 0, atkT: -9, kx: 0, kz: 0, base: K.base, big: giant, boss: !!(K.boss && camp && camp.boss), ghost, ranged: !!K.ranged, flee: !!K.flee, passive: !!K.passive, drift: !!K.drift, wph: Math.abs(x * 1.7 + z * 2.3) % 6.28 };
  e.label = document.createElement('div'); e.label.className = 'lbl' + (giant ? ' boss' : '');
  e.label.innerHTML = `<span class="nm">${e.name}</span> <span class="lv">${lv}</span><div class="hb"><i></i></div>`; $('#labels').appendChild(e.label);
  enemies.push(e); return e;
}
// a monster that came in blocky (before its 3D model loaded, or with models switched off) gets the other body; a dying one keeps its own
// the start menu shows the world with blocky monsters: their 3D bodies (downloads, skinning, first shader builds) wait until you play
const inMenu = () => document.body.classList.contains('menu'), monOn = () => m3dOn && !inMenu() && !SOFT_GL;
const MON_FAR = 90; // m: past this a 3D monster is hidden; the camera never sees that far (about 40 m ahead on a phone, 72 m to a corner on the widest screen)
let kindsSeen = false;
function upgradeMonsters() {
  if (monOn() && !kindsSeen) MD.monKinds().then(K => { if (Object.keys(K).length && !kindsSeen) { kindsSeen = true; upgradeMonsters(); } }); // kinds that wear another kind's model (mon.json)
  for (const e of enemies) {
    if (e.dead || e.duel) continue; const mk = MD.monKey(e.kind), on = monOn(), want = !!(mk && on && MD.monReady(mk));
    if (mk && on && !MD.monReady(mk)) MD.loadMon(mk).then(D => { if (D) upgradeMonsters(); }); // models switched on before this kind's file was asked for
    if (want === !!e.h.mon) continue;
    const K = KINDS[e.kind], old = e.h, h = want ? MD.makeMon(mk, K.base, undefined, K.size, e.kind, broodLook(e.kind)) : blockyMesh(e.kind); if (!h) continue;
    h.g.rotation.order = 'YXZ'; h.g.position.copy(old.g.position); h.g.rotation.copy(old.g.rotation); h.g.scale.copy(old.g.scale);
    scene.remove(old.g); MD.freeMon(old); scene.add(h.g); e.h = h;
  }
}
// De Veenkoning: a giant crowned in bog-iron with a tattered peat cloak
function kingMesh(look, gold = 0xffc040) {
  const h = humanoid(look || { skin: 0x5a6a5e, coat: 0x2a2420, coat2: 0x1e1a16, hood: 0x1a1814, shoulder: 0x4a4038, legs: 0x2a2420, cape: 0x3a1a14, glow: .15, scale: 3.3 });
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(.16, .14, .12, 8, 1, true), new THREE.MeshBasicMaterial({ color: gold, side: THREE.DoubleSide }));
  crown.position.y = .3; h.hips.children.find(o => o.children.length && o.position.y > .7).add(crown);
  return h;
}
CAMPS.forEach((c, i) => c.i = i);
const ELITE_N = ['Grimbold', 'Raven Blackwood', 'Longley', 'Mother Margaret', 'Rotten Ralph', 'Weeping Winnie', 'Holloway', 'Old Mother Agnes', 'Pale Edward', 'Moldy Malcolm'];
function makeElite(e, k) {
  if (e.elite !== undefined || e.boss || KINDS[e.kind].boss) return; e.elite = k;   // a boss kind (The Black Boar in an ordinary camp) never turns elite
  e.name = `${ELITE_N[k % ELITE_N.length]} the ${KINDS[e.kind].name}`; e.maxHp = e.hp = Math.round(e.maxHp * 3); e.dmg = e.dmg.map(v => Math.round(v * 1.5)); e.xp *= 4;
  e.base *= 1.25; e.h.g.scale.setScalar(e.base); e.label.classList.add('elite'); e.label.querySelector('.nm').textContent = e.name;
}
function campTick() {
  const sw = srvWorld(); // the game server runs the monsters: camps only appear when it sends them
  for (const c of CAMPS) {
    const d = Math.hypot(c.x - player.x, c.z - player.z);
    if (sw && c.active && c.pup && now - c.ownT > 2.5) { for (const e of c.members) removeEnemy(e); c.members = []; c.active = false; c.pup = false; continue; }
    if (!c.active && d < 58 && now > c.respawn && !sw) {
      c.active = true; c.members = c.kinds.map((k, i) => { const a = i / c.kinds.length * 6.28 + c.x, rr = c.kinds.length > 1 ? 2.5 : 0; return spawnEnemy(k, c.x + Math.cos(a) * rr, c.z + Math.sin(a) * rr, c.lv, c, c.respawn > 0 && d < 34); });
      if (!c.boss && c.lv >= 4 && R() < .14) makeElite(c.members[0], Math.floor(R() * ELITE_N.length));
    } else if (c.active && d > 78 && c.members.every(e => e.state !== 'chase')) {
      if (!c.pup) netPub({ t: 'rel', c: c.i });
      for (const e of c.members) removeEnemy(e); c.members = []; c.active = false; c.pup = false;
    } else if (c.active && c.pup && now - c.ownT > 2.5) c.pup = false; // the owner went quiet: we take over
  }
}
function wuStop(e) { if (e.wuTimer) { clearTimeout(e.wuTimer); e.wuTimer = null; } for (const r of e.wuFx || []) r.t = r.dur; e.wuFx = null; }
function removeEnemy(e) { wuStop(e); scene.remove(e.h.g); MD.freeMon(e.h); e.label.remove(); const i = enemies.indexOf(e); if (i >= 0) enemies.splice(i, 1); }

// ---------- wisps: will-o'-the-wisps drifting over the haunted fen ----------
const wisps = [];
const wispMat = new THREE.MeshBasicMaterial({ color: 0xcfffe8 });
for (const p of ATILE ? [] : PONDS) if (tintAt(Math.hypot(p.x, p.z)) > .3 && wisps.length < 16) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(.09, 8, 6), wispMat); scene.add(m);
  wisps.push({ m, x: p.x, z: p.z, hx: p.x, hz: p.z, vx: 0, vz: 0, t: 0, ph: R() * 6 });
}

// ---------- particles ----------
const MAXP = 4000;
const pGeo = new THREE.BufferGeometry();
const pPos = new Float32Array(MAXP * 3), pCol = new Float32Array(MAXP * 3), pSize = new Float32Array(MAXP);
pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
pGeo.setAttribute('size', new THREE.BufferAttribute(pSize, 1));
const pMat = new THREE.ShaderMaterial({
  uniforms: { scale: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true,
  vertexShader: `attribute float size; varying vec3 vC; uniform float scale;
    void main(){ vC = color; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * scale / -mv.z; gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `varying vec3 vC; void main(){ float d = length(gl_PointCoord - .5); float a = smoothstep(.5, .0, d); gl_FragColor = vec4(vC * a * 2.0, a); }`
});
const pts = new THREE.Points(pGeo, pMat); pts.frustumCulled = false; pts.layers.set(1); scene.add(pts); camera.layers.enable(1);
const parts = [];
function emit(x, y, z, o) {
  const n = o.n || 1;
  for (let k = 0; k < n && parts.length < MAXP; k++) {
    const a = R() * Math.PI * 2, e = (R() - .3) * Math.PI, sp = (o.speed || 2) * (.4 + R() * .8);
    parts.push({ x, y, z, vx: Math.cos(a) * Math.cos(e) * sp + (o.vx || 0), vy: Math.sin(e) * sp * (o.up ?? 1) + (o.vy || 0), vz: Math.sin(a) * Math.cos(e) * sp + (o.vz || 0),
      t: 0, life: o.life * (.6 + R() * .6), c: o.color, size: o.size * (.6 + R() * .8), grav: o.grav || 0, drag: o.drag ?? 2 });
  }
}

// ---------- soul orbs: drop on kill, fly to the player, restore HP/MP ----------
const orbs = [];
function dropOrbs(x, z, n) { for (let k = 0; k < n; k++) { const a = R() * 6.28, sp = 2 + R() * 3; orbs.push({ x, y: 1, z, vx: Math.cos(a) * sp, vy: 3 + R() * 2, vz: Math.sin(a) * sp, t: 0, mana: R() < .5 }); } }
function updateOrbs(dt) {
  for (let i = orbs.length - 1; i >= 0; i--) {
    const o = orbs[i]; o.t += dt;
    if (o.t < .45) { o.vy -= 9 * dt; o.x += o.vx * dt; o.y = Math.max(.4, o.y + o.vy * dt); o.z += o.vz * dt; o.vx *= .96; o.vz *= .96; }
    else { const dx = player.x - o.x, dy = 1.2 - o.y, dz = player.z - o.z, d = Math.hypot(dx, dy, dz), sp = 6 + o.t * 14; o.x += dx / d * sp * dt; o.y += dy / d * sp * dt; o.z += dz / d * sp * dt;
      if (d < .5) { SFX.orb(); if (o.mana) player.mp = Math.min(player.maxMp, player.mp + 4); else player.hp = Math.min(player.maxHp, player.hp + 3); emit(player.x, 1.2, player.z, { n: 6, color: o.mana ? [.5, .7, 1] : [1, .45, .4], size: 10, life: .3, speed: 2 }); orbs.splice(i, 1); continue; } }
    emit(o.x, o.y, o.z, { n: 1, color: o.mana ? [.45, .65, 1] : [1, .4, .35], size: 12, life: .25, speed: .2 });
  }
}

// ---------- corpses & scorch marks: remains that linger on the ground, then sink away ----------
const remains = [];
function addCorpse(e) {
  const giant = e.big, g = new THREE.Group(), col = giant ? 0x5a5850 : e.kind === 'veenlijk' ? 0x2a2016 : 0x2c3a33;
  const mat = new THREE.MeshLambertMaterial({ color: col, transparent: true, opacity: 1 });
  const n = giant ? 9 : 0, sc = e.boss ? 1.4 : 1;
  for (let k = 0; k < n; k++) {
    const m = new THREE.Mesh(giant ? new THREE.DodecahedronGeometry((.3 + R() * .35) * sc, 0) : new THREE.CapsuleGeometry(.09, .35 + R() * .3, 2, 6), mat);
    m.position.set((R() - .5) * (giant ? 2.4 : .9) * sc, .1, (R() - .5) * (giant ? 2.4 : .9) * sc); m.rotation.set(Math.PI / 2 + (R() - .5), R() * 6, 0);
    m.castShadow = m.receiveShadow = true; g.add(m);
  }
  const pool = new THREE.Mesh(new THREE.CircleGeometry((giant ? 1.8 : .8) * sc, 20), new THREE.MeshBasicMaterial({ color: giant ? 0x1a1814 : 0x0c1a14, transparent: true, opacity: .8, depthWrite: false }));
  pool.rotation.x = -Math.PI / 2; pool.position.y = .03; g.add(pool);
  g.position.set(e.x, heightAt(e.x, e.z), e.z); g.visible = false; scene.add(g);
  remains.push({ g, mats: [mat, pool.material], t: -fallTimes(e).sink, life: giant ? 25 : 12 }); // waits until the body sinks into it
}
// a hit rocks a monster back, away from you: a lean plus a small slide of the body (looks only; the server keeps its place)
function stagger(e, dt) {
  const g = e.h.g;
  if (e.lhp !== undefined && e.hp < e.lhp - .5 && e.rise >= 1) { // lost health since the last frame (our hit, a friend's, a burn)
    const dx = e.x - player.x, dz = e.z - player.z, dd = Math.hypot(dx, dz) || 1;
    e.stag = .32; e.h.hitN = (e.h.hitN || 0) + 1; e.sk = clamp((e.lhp - e.hp) / e.maxHp * 6, .45, 1) * (e.boss ? .3 : e.big ? .5 : 1); e.sx = dx / dd; e.sz = dz / dd;
  }
  e.lhp = e.hp;
  if (!(e.stag > 0)) { g.rotation.x = g.rotation.z = 0; return; }
  e.stag = Math.max(0, e.stag - dt); const t = 1 - e.stag / .32, env = Math.sin(Math.min(1, t * 2.2) * Math.PI * .5) * (1 - t) * 1.6 * e.sk;
  const rel = Math.atan2(e.sx, e.sz) - g.rotation.y; // the push in the monster's own frame
  g.rotation.x = Math.cos(rel) * env * .38; g.rotation.z = -Math.sin(rel) * env * .38;
  g.position.x += e.sx * env * .3; g.position.z += e.sz * env * .3;
}
// how long a fall takes, how long the body lies there, when it sinks into the bog
function fallTimes(e) { return e.big ? { fall: 1.3, sink: 3.4, gone: 4.6 } : { fall: .45, sink: 2.2, gone: 3.2 }; }
// a dead monster: a ghost dissolves into wisps; anything else topples over away from you, lies still, then the bog takes it
function dying(e, dt) {
  const g = e.h.g, t = e.dead;
  if (e.h.ghost) {
    g.position.y += dt * 1.2; e.h.mats[0].opacity = Math.max(0, .6 - t * .6); g.scale.set(1.3 * (1 + t * .4), 1.3 * Math.max(.05, 1 - t * .8), 1.3 * (1 + t * .4));
    if (t < .8 && R() < dt * 40) emit(e.x + (R() - .5) * .8, g.position.y + .4 + R() * .8, e.z + (R() - .5) * .8, { n: 1, color: [.6, .85, 1], size: 10, life: .9, speed: .3, vy: 1.6, drag: 0 });
    return t > 1;
  }
  if (MD.monHasDeath(e.h)) { // a 3D monster plays its own fall; then the bog takes it
    MD.animateMon(e.h, 0, dt, 0, .3, true); const T = fallTimes(e), b = e.base || 1;
    if (e.fy0 === undefined) { e.fy0 = g.position.y; g.rotation.x = g.rotation.z = 0; g.scale.setScalar(b); }
    const sink = t > T.sink ? (t - T.sink) / (T.gone - T.sink) : 0; g.position.y = e.fy0 - sink * sink * 1.4 * b;
    if (t > T.fall && !e.landed) { e.landed = 1; emit(e.x, .2, e.z, { n: e.big ? 70 : 18, color: [.45, .4, .32], size: e.big ? 22 : 13, life: .7, speed: e.big ? 3.5 : 1.8, up: .4 }); if (e.big && Math.hypot(e.x - player.x, e.z - player.z) < 25) { shake = Math.max(shake, e.boss ? .6 : .4); SFX.slam(); } }
    if (sink > 0 && R() < dt * 10) emit(e.x + (R() - .5), .1, e.z + (R() - .5), { n: 1, color: [.3, .4, .32], size: 9, life: .6, speed: .4, vy: .5 });
    return t > T.gone;
  }
  const T = fallTimes(e), b = e.base || 1;
  if (e.fy === undefined) { // the first frame: turn to face whoever is nearest (that is who struck the blow), so it falls away from them
    const dx = player.x - e.x, dz = player.z - e.z; e.fy = Math.hypot(dx, dz) < 30 ? Math.atan2(dx, dz) : g.rotation.y; g.rotation.y = e.fy;
    e.fx0 = g.position.x; e.fz0 = g.position.z; e.fy0 = g.position.y; e.fside = R() < .5 ? -1 : 1; g.scale.setScalar(b);
  }
  const big = e.big, kneel = big ? .5 : 0, ft = clamp((t - kneel) / (T.fall - kneel), 0, 1);
  const kn = big ? clamp(t / kneel, 0, 1) : 0, drop = ft * ft; // a big one sags to its knees first; then it falls faster as it goes, like a tree
  const ang = drop * Math.PI / 2 - (ft >= 1 ? Math.sin(Math.min(1, (t - T.fall) / .25) * Math.PI) * .08 : 0); // a small bounce as it lands
  if (e.h.quad) { g.rotation.z = e.fside * ang; g.rotation.x = 0; } else { g.rotation.x = -ang + kn * .18 * (1 - ft); g.rotation.z = e.fside * ang * .12; }
  const back = drop * .55 * b, sink = t > T.sink ? (t - T.sink) / (T.gone - T.sink) : 0;
  g.position.set(e.fx0 - Math.sin(e.fy) * back, e.fy0 - kn * .25 * b * (1 - ft) + Math.sin(ang) * .16 * b - sink * sink * 1.4 * b, e.fz0 - Math.cos(e.fy) * back);
  if (ft >= 1 && !e.landed) { // the thud
    e.landed = 1; const lx = e.fx0 - Math.sin(e.fy) * 1.1 * b, lz = e.fz0 - Math.cos(e.fy) * 1.1 * b;
    emit(lx, .2, lz, { n: big ? 70 : 18, color: [.45, .4, .32], size: big ? 22 : 13, life: .7, speed: big ? 3.5 : 1.8, up: .4 });
    if (big && Math.hypot(e.x - player.x, e.z - player.z) < 25) { shake = Math.max(shake, e.boss ? .6 : .4); SFX.slam(); }
  }
  if (sink > 0 && R() < dt * 10) emit(e.x + (R() - .5), .1, e.z + (R() - .5), { n: 1, color: [.3, .4, .32], size: 9, life: .6, speed: .4, vy: .5 });
  return t > T.gone;
}
function scorch(x, z) {
  const m = new THREE.Mesh(new THREE.CircleGeometry(.9 + R() * .4, 16), new THREE.MeshBasicMaterial({ color: 0x050302, transparent: true, opacity: .85, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.set(x, Math.max(heightAt(x, z), WL) + .04, z); scene.add(m);
  remains.push({ g: m, mats: [m.material], t: 0, life: 6, ember: true, ex: x, ez: z });
}
function updateRemains(dt) {
  for (let i = remains.length - 1; i >= 0; i--) {
    const r = remains[i]; r.t += dt; if (r.t < 0) continue; r.g.visible = true; const k = r.t / r.life;
    if (r.ember && r.t < 2.5) { wantLight(r.ex, .4, r.ez, 0xff5a10, 4 * (1 - r.t / 2.5) * (.8 + R() * .4), 3); if (R() < dt * 8) emit(r.ex + (R() - .5), .2, r.ez + (R() - .5), { n: 1, color: [1, .4, .1], size: 7, life: .8, speed: .2, vy: .6 }); }
    if (k > .7) { const f = 1 - (k - .7) / .3; r.mats.forEach(m => m.opacity = Math.max(0, f) * (m.userData.o ??= m.opacity)); if (!r.ember) r.g.position.y -= dt * .15; }
    if (k >= 1) { scene.remove(r.g); remains.splice(i, 1); }
  }
}

// ---------- loot: drops with a light beam in its rarity colour, walk over / click to pick up ----------
const RARITY = [
  { n: 'Common', c: 0xd8d8d0, css: '#d8d8d0', glyph: [.85, .85, .8] },
  { n: 'Magic', c: 0x5a8aff, css: '#6a9aff', glyph: [.4, .6, 1] },
  { n: 'Rare', c: 0xffd84a, css: '#ffd84a', glyph: [1, .85, .3] },
  { n: 'Legendary', c: 0xff8a20, css: '#ff9a3a', glyph: [1, .55, .15] },
  { n: 'Set', c: 0x4ae04a, css: '#5ae05a', glyph: [.35, 1, .35] },
  { n: 'Ember', c: 0xff4a3a, css: '#ff5a46', glyph: [1, .3, .25] }, // only from the Reeve, for Brimstone Embers
];
// ---------- items: slots, affixes, legendaries ----------
const SLOTS = { weapon: 'Weapon', offhand: 'Off-hand', head: 'Head', chest: 'Chest', legs: 'Legs', hands: 'Hands', feet: 'Feet', amulet: 'Amulet', ring: 'Ring' };
const { BASES, AFFIX, SUFFIX, LEGENDARIES, FLAGS, ALL_SETS } = RU;
// ---------- item icons: one atlas (icons/icons.png + icons.json, 64x64 cells). Until it has loaded, or if it fails, items keep their old glyph. ----------
const ICONS = { map: null };
const iconSlug = s => String(s).toLowerCase().replace(/'/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const ICON_BASES = [...BASES.map(B => B.n), ...Object.values(RU.CLASS_START).map(S => S.name)].sort((a, b) => b.length - a.length);
// which icon an item uses: class-set piece by set and slot, set pieces and legendaries by name, magic and rare items by the base in their name
function itemIcon(it) {
  if (!it || !it.name) return '';
  if (it.cs) return `cs_${it.set}_${it.slot}`;
  if (it.em && ICONS.map && Object.hasOwn(ICONS.map.keys, iconSlug(it.name))) return iconSlug(it.name); // ember gear: its own icon once the atlas has one, else the base in its name
  if (it.set || it.rar === 3) return iconSlug(it.name);
  const B = ICON_BASES.find(n => it.name.includes(n)); return B ? iconSlug(B) : '';
}
// an icon span, or the glyph span when there is no icon (yet)
function iconHTML(key, glyph, css, cls = 'g') {
  const M = ICONS.map, i = M && key && Object.prototype.hasOwnProperty.call(M.keys, key) ? M.keys[key] : undefined;
  if (i === undefined) return `<span class="${cls}" style="color:${/^#[0-9a-f]{3,8}$/i.test(css) ? css : '#ddd'}">${String(glyph).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)}</span>`;
  const x = i % M.cols, y = Math.floor(i / M.cols);
  return `<span class="${cls} ico" style="background-size:${M.cols * 100}% ${M.rows * 100}%;background-position:${M.cols > 1 ? x * 100 / (M.cols - 1) : 0}% ${M.rows > 1 ? y * 100 / (M.rows - 1) : 0}%"></span>`;
}
const itemIconHTML = (it, cls) => iconHTML(itemIcon(it), it.g, RARITY[it.rar] ? RARITY[it.rar].css : '#ddd', cls);
const matIconHTML = (m, cls) => iconHTML('mat_' + m, RU.MATS[m].g, RU.MATS[m].css, cls);
const potIconHTML = (p, cls) => iconHTML('pot_' + p.id, p.g, p.css, cls);
function loadIcons() {
  fetch('icons/icons.json').then(r => r.ok ? r.json() : null).then(j => {
    if (!j || !j.keys || !(j.cols > 0) || !(j.rows > 0)) return;
    const img = new Image();
    img.onload = () => { ICONS.map = j; refreshIcons(); };
    img.onerror = () => console.warn('item icons: atlas did not load, keeping the glyphs');
    img.src = 'icons/icons.png';
  }).catch(() => console.warn('item icons: icons.json did not load, keeping the glyphs'));
}
// redraw what is already on screen once the atlas is there
function refreshIcons() {
  for (const [a, k, g, c] of [['hp', 'pot_hp1', '!', '#ff5a4a'], ['mp', 'pot_mp', '!', '#5a8aff'], ['ret', 'pot_ret', '§', '#9fd0ff'], ['food', 'mat_c_pike', '♨', '#ffb060']]) {
    const el = document.querySelector(`.slot[data-a="${a}"] .ic`); if (el) el.outerHTML = iconHTML(k, g, c, 'ic');
  }
  try { hideTip(); if (player.name) renderInv(); } catch (e) { /* not in the game yet */ }
  try { if (talkTo) renderShop(); if ($('#skl') && $('#skl').style.display === 'block') renderSkl(); } catch (e) { /* panel not ready */ }
}
// how each stat reads in tooltips
const STAT_TXT = { dmg: v => `+${v} Damage`, dmgPct: v => `+${v}% Damage`, fire: v => `+${v}% Fire Damage`, hp: v => `+${v} Life`, mp: v => `+${v} Mana`, armor: v => `+${v} Armour`,
  crit: v => `+${v}% Critical Chance`, speed: v => `+${v}% Movement Speed`, regen: v => `+${v} Life per Second`, leech: v => `${v}% Life Steal`, gold: v => `+${v}% Gold Found`, burn: () => 'Hits set enemies on fire', nova: () => 'Kills release a ghost-fire nova', thorns: () => 'Melee attackers take 12 damage',
  pvpDef: v => `In the Wild Marches: ${v}% less damage from heroes`, pvpDmg: v => `In the Wild Marches: +${v}% damage to heroes` };
const setCount = id => Object.values(gear).filter(g => g && g.set === id).length;
const ri = (a, b) => a + Math.floor(R() * (b - a + 1));
let itemId = 1;
const makeItem = (rar, ilvl = lvl) => RU.makeItem(R, rar, ilvl, itemId++);
const itemValue = RU.itemValue;
const drops = [];
let gold = 0;
function dropLoot(e) {
  for (const d of RU.lootRoll(R, { lv: e.lv, elite: e.elite !== undefined || e.kind === 'hart', boss: e.boss, big: e.big, king: e.kind === 'king', hero: lvl }, stats.gold))
    if (d.gold !== undefined) spawnDrop(e.x, e.z, -1, d.gold); else if (d.cset) spawnDrop(e.x, e.z, 4, 0, RU.classSetPiece(R, cls, d.cset, null, itemId++)); else spawnDrop(e.x, e.z, d.rar, 0, makeItem(d.rar, d.ilvl));
}
function spawnDrop(x, z, rar, goldAmt, it, did) {
  const name = it && it.name;
  const isGold = rar < 0, info = isGold ? { c: 0xffd060, css: '#ffd060', glyph: [1, .8, .3] } : RARITY[rar];
  const g = new THREE.Group();
  const item = new THREE.Mesh(isGold ? new THREE.CylinderGeometry(.13, .13, .05, 10) : new THREE.OctahedronGeometry(.17, 0), new THREE.MeshLambertMaterial({ color: info.c, emissive: info.c, emissiveIntensity: .5 }));
  item.castShadow = true; g.add(item);
  let beam = null;
  if (!isGold && rar >= 1) {
    beam = new THREE.Mesh(new THREE.CylinderGeometry(.05, .2, 7, 8, 1, true), new THREE.MeshBasicMaterial({ color: info.c, transparent: true, opacity: .55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    beam.position.y = 3.5; g.add(beam);
  }
  const a = R() * 6.28, sp = 1.5 + R() * 2;
  const d = { g, item, beam, x, z, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, y: 1.2, vy: 4.5, t: 0, rar, gold: goldAmt, name, it, info, landed: false, did };
  g.position.set(x, heightAt(x, z) + 1.2, z); scene.add(g);
  if (name) { d.label = document.createElement('div'); d.label.className = 'lbl loot'; d.label.style.color = info.css; d.label.textContent = name; $('#labels').appendChild(d.label); }
  drops.push(d);
}
function pickUp(d, i) {
  if (d.it && bag.filter(Boolean).length >= BAG_N) { if (!d.fullT || now - d.fullT > 3) { d.fullT = now; toast(`Your bag is full (${TOUCH() ? '☰ then ▣' : K('inv')})`); } return; }
  scene.remove(d.g); if (d.label) d.label.remove(); drops.splice(i, 1);
  if (d.did) srvAct({ a: 'pick', d: d.did });
  let wear = -1; if (d.it) { const fi = bag.indexOf(null); bag[fi] = d.it; if (!gear[d.it.slot] && !RU.wearBlock(d.it, cls, lvl)) wear = fi; /* an empty slot is filled at once, below */ else { renderInv(); save(); $('#invbtn').classList.add('new'); } }
  if (d.rar < 0) { gold += d.gold; save(); log(`You pick up ${d.gold} gold.`, 'loot'); dmgText(player.x, 2.6, player.z, '+' + d.gold + 'g', '#ffd060'); SFX.orb(); }
  else { log(`You pick up ${d.name}.`, 'loot'); toastLoot(d); SFX.pickup(); buzz(15); emit(d.x, .8, d.z, { n: 30, color: d.info.glyph, size: 14, life: .6, speed: 3 }); }
  if (wear >= 0) equip(wear);
}
function toastLoot(d) { const el = $('#lootmsg'); el.innerHTML = (d.it ? itemIconHTML(d.it, 'lic') : '') + '<span></span>'; el.lastChild.textContent = `${RARITY[d.rar].n}: ${d.name}` + (better(d.it) ? '  ▲' : ''); el.style.color = d.info.css; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
function updateDrops(dt) {
  for (let i = drops.length - 1; i >= 0; i--) {
    const d = drops[i]; d.t += dt;
    const gy = Math.max(heightAt(d.x, d.z), WL);
    if (!d.landed) {
      d.vy -= 14 * dt; d.x += d.vx * dt; d.z += d.vz * dt; d.y += d.vy * dt;
      if (d.y <= .25) { d.y = .25; d.landed = true; emit(d.x, gy + .2, d.z, { n: 10, color: d.info.glyph, size: 10, life: .4, speed: 2, up: .5 }); if (d.rar >= 1) SFX.loot(d.rar); }
    }
    d.g.position.set(d.x, gy + d.y + (d.landed ? Math.sin(now * 3 + i) * .06 : 0), d.z);
    d.item.rotation.y += dt * 2.2; d.item.rotation.x = d.rar < 0 ? Math.PI / 2 : 0;
    if (d.beam) { d.beam.material.opacity = (.35 + Math.sin(now * 4 + i) * .15) * Math.min(1, d.t * 2); wantLight(d.x, gy + .8, d.z, d.info.c, d.rar === 3 ? 9 : 5, 5); }
    if (d.landed && d.rar >= 1 && R() < dt * (d.rar * 3)) emit(d.x + (R() - .5) * .4, gy + .3, d.z + (R() - .5) * .4, { n: 1, color: d.info.glyph, size: 8, life: 1.2, speed: .1, vy: 1.4 + d.rar * .4, drag: 0 });
    const pd = Math.hypot(d.x - player.x, d.z - player.z);
    if (d.landed && !player.dead && pd < (d.rar < 0 ? 1.6 : 1.1)) { pickUp(d, i); continue; }
    if (d.rar < 0 && d.landed && pd < 4) { d.x += (player.x - d.x) * dt * 3; d.z += (player.z - d.z) * dt * 3; }
    if (d.t > 300 || pd > 90) { scene.remove(d.g); if (d.label) d.label.remove(); drops.splice(i, 1); continue; }
    if (d.label) { const p = project(d.x, gy + .9, d.z); d.label.style.left = p.x + 'px'; d.label.style.top = p.y + 'px'; d.label.style.display = p.vis && pd < 20 ? '' : 'none'; }
  }
}

// ---------- talents: three small trees, one point per level ----------
const TREES = ['Man-at-Arms', 'Alchemist', 'Poacher'];
const TALENTS = [
  { id: 'spade', t: 0, n: 'Battle Spirit', d: r => `+${r * 6}% combat damage` },
  { id: 'wide', t: 0, n: 'Far Reach', d: r => `Battle Swing, Warrior's Leap, Blaze and Fan of Knives reach ${r * 10}% further` },
  { id: 'hide', t: 0, n: 'Thick Skin', d: r => `+${r * 5} protection and +${r * 10} vitality` },
  { id: 'after', t: 0, n: 'Aftershock', d: r => `Warrior's Leap and Battle Swing shake the ground again for ${r * 20}% damage` },
  { id: 'kaars', t: 1, n: 'Ember\'s Edge', d: r => `+${r * 10}% fire damage` },
  { id: 'twin', t: 1, n: 'Dual Strike', d: r => `${r * 12}% chance to fire a second Colourburst or throwing knife` },
  { id: 'well', t: 1, n: 'Mana Spring', d: r => `+${r * 10} mana and +${(r * .8).toFixed(1)} mana per second` },
  { id: 'wild', t: 1, n: 'Wildfire', d: r => `Blaze and Colourburst set monsters burning for ${r} extra second${r > 1 ? 's' : ''}` },
  { id: 'fleet', t: 2, n: 'Quickstep', d: r => `+${r * 4}% movement speed, dodge recovers ${r * 8}% faster` },
  { id: 'eye', t: 2, n: 'Marksman\'s Eye', d: r => `+${r * 2}% critical chance` },
  { id: 'gut', t: 2, n: 'Mortal Wound', d: r => `Critical hits deal +${r * 10}% damage` },
  { id: 'pierce', t: 2, n: 'Piercing Shot', d: r => `Projectiles pass through ${r} more target${r > 1 ? 's' : ''}` },
];
const tal = {};
const rank = id => tal[id] || 0;
const talentPoints = () => lvl - 1 - Object.values(tal).reduce((a, b) => a + b, 0);
function renderTal() {
  const free = talentPoints();
  $('#talpts').textContent = free > 0 ? `${free} point${free > 1 ? 's' : ''} to spend` : 'no points left · one per level';
  $('#taltrees').innerHTML = (cls === 'turf' ? `<div class="fin"><div class="sec">COMBO FINISHER · your third blow</div>${[['smash', 'Smash', 'throws them back and breaks a wind-up'], ['rend', 'Rend', 'pushes less, they bleed for 3 s']].map(([k, n, d]) => `<button data-fin="${k}" class="${finisher === k ? 'on' : ''}"><b>${n}</b> ${d}</button>`).join('')}</div>` : '') + TREES.map((T, ti) => `<div class="tree"><div class="sec">${T.toUpperCase()}${ti === CLASSES[cls].tree ? ' <span class="mine">· your path</span>' : ''}</div>` + TALENTS.filter(t => t.t === ti).map(t => {
    const r = rank(t.id);
    return `<div class="talent${r ? ' has' : ''}"><div class="tn">${t.n} <span>${r}/5</span></div><div class="td">${t.d(Math.max(1, r))}</div><button data-tal="${t.id}" ${free > 0 && r < 5 ? '' : 'disabled'}>+</button></div>`;
  }).join('') + '</div>').join('');
  $('#talbtn').classList.toggle('new', free > 0);
}
function learn(id) { if (talentPoints() <= 0 || rank(id) >= 5) return; tal[id] = rank(id) + 1; srvAct({ a: 'learn', k: id }); SFX.level(); recalc(); renderTal(); renderInv(); save(); }
function toggleTal(force) { const el = $('#tal'), on = force ?? el.style.display !== 'block'; closePanels(on ? 'tal' : null); el.style.display = on ? 'block' : 'none'; if (on) renderTal(); }

// ---------- character stats from level, talents and equipment ----------
const BAG_N = RU.BAG_N, bag = Array(BAG_N).fill(null), gear = {};
const stats = { dmg: 0, dmgPct: 0, fire: 0, hp: 0, mp: 0, armor: 0, crit: 0, speed: 0, regen: 0, leech: 0, gold: 0, burn: 0, nova: 0, thorns: 0, pvpDef: 0, pvpDmg: 0 };
function recalc() {
  for (const k in stats) stats[k] = 0;
  for (const s in gear) if (gear[s]) for (const k in gear[s].stats) stats[k] += gear[s].stats[k];
  for (const S1 of ALL_SETS) { const n = setCount(S1.id); for (const t in S1.bonus) if (n >= +t) for (const k in S1.bonus[t]) stats[k] = (stats[k] || 0) + S1.bonus[t][k]; }
  { const t = nowS(); let ap = 0; for (const b in buffs) if (buffs[b] > t) { const B = RU.BUFFS[b]; stats.dmgPct += B.dmgPct || 0; stats.speed += B.speed || 0; ap += B.armorPct || 0; } stats.armorPct = ap; }
  stats.armor += rank('hide') * 5; stats.hp += rank('hide') * 10; stats.fire += rank('kaars') * 10; stats.mp += rank('well') * 10; stats.speed += rank('fleet') * 4; stats.crit += rank('eye') * 2;
  const hpFrac = player.maxHp ? player.hp / player.maxHp : 1, mpFrac = player.maxMp ? player.mp / player.maxMp : 1;
  if (stats.armorPct) stats.armor = Math.round(stats.armor * (1 + stats.armorPct / 100)); delete stats.armorPct;
  const C = CLASSES[cls]; stats.speed += C.speed || 0; stats.crit += C.crit || 0;
  stats.crit = Math.min(stats.crit, RU.CRIT_CAP - 15); stats.speed = Math.min(stats.speed, RU.SPEED_CAP);
  player.maxHp = C.hp[0] + (lvl - 1) * C.hp[1] + stats.hp; player.maxMp = C.mp[0] + (lvl - 1) * C.mp[1] + stats.mp;
  player.hp = Math.max(1, Math.round(player.maxHp * hpFrac)); player.mp = player.maxMp * mpFrac;
}
const lvlMul = () => RU.lvlMul(lvl);
const dmgRoll = (lo, hi, fire) => RU.dmgOf(ri(lo, hi), stats, lvl, fire, rank('spade')); // the same sum the server checks hits with (rules.js)
const hitRoll = k => { const H = RU.HIT[k]; return Math.max(1, Math.round(dmgRoll(H.lo, H.hi, H.fire) * RU.hitCo(k))); }; // co: rules.js HIT
const reduce = d => Math.max(1, Math.round(d * 100 / (100 + stats.armor * 2.5)));
const better = it => { if (!it || RU.wearBlock(it, cls, lvl)) return false; const cur = gear[it.slot]; return !cur || score(it) > score(cur); };
const score = it => Object.entries(it.stats).reduce((a, [k, v]) => a + v * ({ dmg: 3, dmgPct: 1.2, fire: .8, hp: .6, mp: .4, armor: 1, crit: 2.5, speed: 1.5, regen: 4, leech: 5, gold: .3, pvpDef: .5, pvpDmg: .5 }[k] ?? 30), 0);

function tipHTML(it, cmp, price) {
  const st = Object.entries(it.stats).map(([k, v]) => `<div class="st">${STAT_TXT[k](v)}</div>`).join('');
  const gt = glowTier(it), L = GLOW[gt];
  return `<div class="thd">${itemIconHTML(it, 'tic')}<div><div class="tn" style="color:${RARITY[it.rar].css}${gt ? `;text-shadow:0 0 6px ${L.css}` : ''}">${gt ? '✦ ' : ''}${it.name}</div><div class="tt">${RARITY[it.rar].n} ${SLOTS[it.slot]} · item level ${it.ilvl}</div>${it.up ? `<div class="tt" style="color:${gt ? L.css : '#a8a898'}">${gt ? L.n + ' · ' : ''}forged +${it.up} (+${Math.round(it.up * RU.UPGRADE_STEP * 100)}% stats)</div>` : ''}</div></div>${st}` +
    (it.set ? (S1 => `<div class="tset"><div>${S1.n} (${setCount(S1.id)}/${S1.pieces.length})</div>${S1.pieces.map(P => `<div class="${Object.values(gear).some(g => g && g.name === P.n) ? 'on' : ''}">· ${P.n}</div>`).join('')}${Object.entries(S1.bonus).map(([t, b]) => `<div class="${setCount(S1.id) >= +t ? 'on' : ''}">(${t}) ${Object.entries(b).map(([k, v]) => STAT_TXT[k](v)).join(', ')}</div>`).join('')}</div>`)(RU.setById(it.set)) : '') +
    (it.req || it.cls ? `<div class="tt" style="color:${RU.wearBlock(it, cls, lvl) ? '#ff6a5a' : '#a8a898'}">${it.cls ? CLASSES[it.cls].n + ' only' : ''}${it.cls && it.req ? ' · ' : ''}${it.req ? 'requires level ' + it.req : ''}</div>` : '') +
    (price ? `<div class="tv">Costs ${typeof price === 'string' ? price : price + ' gold'}</div>` : `<div class="tv">Sells for ${itemValue(it)} gold</div>`) + (cmp ? `<div class="tc">Equipped: <span style="color:${RARITY[cmp.rar].css}">${cmp.name}</span></div>` : '');
}
function slotHTML(it, where, i) {
  if (!it) return `<div class="is empty" data-w="${where}" data-i="${i}">${where === 'gear' ? `<span class="sl">${SLOTS[i]}</span>` : ''}</div>`;
  const up = where !== 'gear' && better(it) ? '<b class="up">▲</b>' : '';
  const gt = glowTier(it), fu = it.up ? `<b style="position:absolute;left:2px;bottom:0;font-size:9px;font-weight:bold;color:${gt ? GLOW[gt].css : '#b8b8a8'}${gt ? `;text-shadow:0 0 4px ${GLOW[gt].css}` : ''}">${gt ? '✦' : ''}+${it.up}</b>` : '';
  return `<div class="is r${it.rar}" data-w="${where}" data-i="${i}"${gt ? ` style="box-shadow:inset 0 0 ${4 + gt * 2}px ${GLOW[gt].css}"` : ''}>${itemIconHTML(it)}${up}${fu}</div>`;
}
function renderInv() {
  const el = $('#inv'); if (!el) return;
  $('#inv .ih b').textContent = `${player.name} · ${CLASSES[cls].n}`.toUpperCase();
  const mm = (1 + stats.dmgPct / 100) * lvlMul();
  $('#gear').innerHTML = Object.keys(SLOTS).map(s => slotHTML(gear[s], 'gear', s)).join('');
  const wb = $('#inv [data-a="wear"]'), bn = betterN(); if (wb) { wb.disabled = !bn; wb.textContent = bn ? `Wear better ▲ (${bn})` : 'Wear better ▲'; }
  $('#bag').innerHTML = bag.map((it, i) => slotHTML(it, 'bag', i)).join('');
  const tp = TOUCH() ? 'tap twice' : 'click';
  $('#baghint').textContent = shopOpen === 'kist' ? `${tp}: put in the chest` : shopOpen === 'markt' ? `${tp}: offer it on the board` : shopOpen ? `${tp}: sell · shop is open` : TOUCH() ? 'tap twice: equip · hold: sell (rare and up: at a shop)' : 'click: equip · right-click: sell';
  $('#cstats').innerHTML = [
    ['Level', lvl], ['Life', `${Math.ceil(player.hp)} / ${player.maxHp}`], ['Mana', `${Math.floor(player.mp)} / ${player.maxMp}`],
    bare() ? ['Fists', `${Math.round((FIST_DMG[0] + stats.dmg) * mm * (1 + rank('spade') * .06))}–${Math.round((FIST_DMG[1] + stats.dmg) * mm * (1 + rank('spade') * .06))}`] : ['Melee', `${Math.round((12 + stats.dmg) * mm * CLASSES[cls].melee * (1 + rank('spade') * .06))}–${Math.round((19 + stats.dmg) * mm * CLASSES[cls].melee * (1 + rank('spade') * .06))}`],
    cls === 'poach' ? ['Throwing Knife', `${Math.round((14 + stats.dmg) * mm * RU.hitCo('arrow'))}–${Math.round((20 + stats.dmg) * mm * RU.hitCo('arrow'))}`] : ['Colourburst', `${Math.round((16 + stats.dmg) * mm * (1 + stats.fire / 100) * RU.hitCo('bolt'))}–${Math.round((23 + stats.dmg) * mm * (1 + stats.fire / 100) * RU.hitCo('bolt'))}`],
    ['Armour', `${stats.armor} (−${Math.round(100 - 10000 / (100 + stats.armor * 2.5))}% dmg)`], ['Critical', `${15 + stats.crit}%`], ['Speed', `+${stats.speed}%`],
    ['Regen', `${2 + stats.regen}/s`], ['Life steal', `${stats.leech}%`], ['Gold', gold],
  ].map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('');
}
function equip(i) {
  const it = bag[i]; if (!it) return;
  const w = RU.wearBlock(it, cls, lvl); if (w) { toast(w === 'class' ? `Only a ${CLASSES[it.cls].n} can wear that` : `You need level ${it.req} to wear that`); SFX.clank(); return; }
  const old = gear[it.slot]; gear[it.slot] = it; bag[i] = old || null; srvAct({ a: 'equip', i });
  recalc(); renderInv(); save(); SFX.pickup(); log(`You equip ${it.name}.`, 'sys'); hideTip(); applyLook();
}
function unequip(s) { const it = gear[s]; if (!it) return; const fi = bag.indexOf(null); if (fi < 0) { toast('Your bag is full'); return; } bag[fi] = it; delete gear[s]; srvAct({ a: 'unequip', s }); recalc(); renderInv(); save(); hideTip(); applyLook(); if (s === 'weapon') toast('No weapon: you fight with your fists'); }
function sell(i) { const it = bag[i]; if (!it) return; gold += itemValue(it); bag[i] = null; srvAct({ a: 'sell', i }); log(`You sell ${it.name} for ${itemValue(it)} gold.`, 'loot'); SFX.coin(); renderInv(); renderShop(); save(); hideTip(); }
// for each slot, the item in the bag that beats what is worn, the biggest gain first
const betterN = () => new Set(bag.filter(better).map(it => it.slot)).size;
function wearBetter() {
  let n = 0;
  for (let k = 0; k < 20; k++) { let bi = -1, bg = -1; bag.forEach((it, i) => { if (!better(it)) return; const g = score(it) - (gear[it.slot] ? score(gear[it.slot]) : 0); if (g > bg) { bg = g; bi = i; } }); if (bi < 0) break; equip(bi); n++; }
  toast(n ? `You put on ${n} better item${n > 1 ? 's' : ''}` : 'Nothing better in your bag');
}
function sellJunk() { srvAct({ a: 'junk' }); let n = 0, g = 0; bag.forEach((it, i) => { if (it && it.rar === 0 && !it.up) { g += itemValue(it); bag[i] = null; n++; } }); /* a forged item is never junk */ gold += g; if (n) { log(`You sell ${n} common items for ${g} gold.`, 'loot'); SFX.coin(); } renderInv(); renderShop(); save(); }
function showTip(it, x, y, where, price) {
  const T = TOUCH(), c = T ? 'Tap again' : 'Click';
  const hint = where === 'stash' ? `${T ? 'Tap' : 'Click'}: take it out` : where === 'bag' && shopOpen === 'kist' ? `${c}: put in the chest` : where === 'bag' && shopOpen === 'markt' ? `${c}: offer it on the board` : where === 'mk' ? `${T ? 'Tap' : 'Click'} Buy to purchase` : where === 'bag' ? (shopOpen ? `${c}: sell for ${itemValue(it)} gold` : T ? (it.rar < 2 ? `Tap again: equip · Hold: sell for ${itemValue(it)} gold` : 'Tap again: equip · Sell it at a shop') : `Click: equip · Right-click: sell for ${itemValue(it)} gold`) : where === 'trb' ? `${c}: offer it, or take it back` : where === 'trm' ? `${c}: take it back` : where === 'trt' ? 'Their offer' : where === 'link' ? 'Linked in Trade' : where === 'shop' ? `${T ? 'Tap' : 'Click'} Buy to purchase` : `${c}: take off`;
  const t = $('#tip'); t.innerHTML = tipHTML(it, where !== 'gear' ? gear[it.slot] : null, price) + `<div class="th">${hint}</div>`;
  t.style.display = 'block'; const r = t.getBoundingClientRect();
  t.style.left = clamp(x + 14, 4, innerWidth - r.width - 4) + 'px'; t.style.top = clamp(y - r.height / 2, 4, innerHeight - r.height - 4) + 'px';
}
function hideTip() { $('#tip').style.display = 'none'; }
function toggleInv(force) { const el = $('#inv'), on = force ?? el.style.display !== 'grid'; el.style.display = on ? 'grid' : 'none'; if (on) { renderInv(); $('#invbtn').classList.remove('new'); } else { hideTip(); linkMode(false); } }
// the hero's look follows the gear: legendary items tint the cape
// the attack button without a weapon: a small fist (four knuckles, a thumb), drawn in the button's text colour
const FIST_SVG = '<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M4 8.5V6.2a1.6 1.6 0 0 1 3.2 0V8 6a1.6 1.6 0 0 1 3.2 0v2-1.6a1.6 1.6 0 0 1 3.2 0V8.5 7.4a1.6 1.6 0 0 1 3.2 0v4.4c0 3.3-2.4 5.7-5.6 5.7H9.6C6.5 17.5 4 15.2 4 12.2z"/><path d="M4 11.2h4.6a1.5 1.5 0 0 0 0-3H4"/></svg>'; // no weapon: you fight with your fists (about a third of a weapon swing)
function applyLook() {
  dress(player.h, cls, RU.gearCode(gear), { w: MD.itemKey(gear.weapon), o: MD.itemKey(gear.offhand), h: MD.itemKey(gear.head) }, !gear.weapon);
  const sw = $('#hotbar [data-a="swing"] .ic'); if (sw && sw.dataset.bare !== String(!gear.weapon)) { sw.dataset.bare = !gear.weapon; sw.innerHTML = gear.weapon ? '/' : FIST_SVG; sw.parentElement.title = gear.weapon ? 'Attack' : 'Punch (no weapon)'; }
  const capeCol = gear.chest && gear.chest.rar === 3 ? 0xd8e0e8 : gear.weapon && gear.weapon.rar >= 2 ? 0x8a6a1a : CLASSES[cls].cape;
  if (player.h.cape) { player.h.cape.material.color.set(capeCol); player.h.cape.material.userData.base.copy(new THREE.Color(capeCol).multiplyScalar(.35)); player.h.cape.material.emissive.copy(player.h.cape.material.userData.base); }
}

// ---------- the Forge's glow: an item from +5 shows how far it was forged, on the item itself (weapon, off-hand, visible armour) ----------
// tier 1-5 from GLOW_AT; col: the glow colour, k: how strong, pulse: how fast it breathes (0: steady), fx: 0 none, 1 sparks, 2 rising cinders, 3 circling star points
const GLOW_AT = [5, 7, 10, 13, 15];
const GLOW = [null,
  { n: 'Hammered', css: '#c8d6e4', col: 0x8ea2b8, k: .03, sh: .35, pulse: 0, fx: 0, halo: 0 },
  { n: 'Tempered', css: '#6aa8ff', col: 0x2f72ff, k: .1, sh: .7, pulse: .9, fx: 0, halo: 0 },
  { n: 'Gilded', css: '#ffc844', col: 0xffae22, k: .14, sh: 1, pulse: 1.6, fx: 1, halo: 0 },
  { n: 'Emberforged', css: '#ff6e4a', col: 0xff4016, k: .18, sh: 1.25, pulse: 1.2, fx: 2, halo: .32 },
  { n: 'Starforged', css: '#f2f6ff', col: 0xe6eeff, k: .75, sh: 2.4, pulse: .7, fx: 3, halo: .75 }];
// a glowing material gets a small shader addition: uGlow, a steady (or breathing) coloured light, and uSheen, flowing light:
// bright threads that drift and bend over the whole item, worked out from the item's own shape (its model space, scaled by uInv,
// offset by uPhase so every item flows on its own), plus a rim that lights up where you look along the surface. uT is shared.
const GLOW_T = { value: 0 }, NL = String.fromCharCode(10);
const GLSL_GLOW = ['uniform vec3 uGlow;', 'uniform vec3 uSheen;', 'uniform float uT;', 'uniform float uPhase;', 'uniform float uInv;', 'varying vec3 vFgPos;'].join(NL);
const GLSL_SHEEN = ['#include <emissivemap_fragment>', '{', '  vec3 vd = normalize(vViewPosition);', '  float rim = pow(1.0 - abs(dot(normal, vd)), 2.5);',
  '  vec3 q = vFgPos * uInv * 3.2 + uPhase;', '  float t = uT + uPhase;',
  '  float w = sin(q.x * 1.3 + t * 1.1) + sin(q.y * 1.7 - t * 0.9 + q.z) + sin((q.x + q.z) * 1.1 + t * 1.3);',
  '  float f1 = pow(1.0 - abs(sin(w * 1.2 + q.y * 0.8 - t * 1.6)), 7.0);',
  '  float f2 = pow(1.0 - abs(sin(w * 0.9 - q.x * 1.1 + t * 1.2)), 9.0);',
  '  totalEmissiveRadiance += uGlow + uSheen * ((f1 + f2 * 0.7) * 0.8 + rim * 0.4);', '}'].join(NL);
function glowShader(mat, mesh, phase) {
  const g = mesh.geometry; if (!g.boundingSphere) g.computeBoundingSphere();
  const U = mat.userData.glowU = { value: new THREE.Color(0, 0, 0) }, S = mat.userData.sheenU = { value: new THREE.Color(0, 0, 0) }, P = { value: phase }, I = { value: 1 / Math.max(.01, g.boundingSphere.radius) };
  mat.onBeforeCompile = sh => { Object.assign(sh.uniforms, { uGlow: U, uSheen: S, uT: GLOW_T, uPhase: P, uInv: I });
    sh.vertexShader = 'varying vec3 vFgPos;' + NL + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>' + NL + 'vFgPos = position;');
    sh.fragmentShader = GLSL_GLOW + NL + sh.fragmentShader.replace('#include <emissivemap_fragment>', GLSL_SHEEN); };
  mat.customProgramCacheKey = () => 'forgeGlow4'; mat.needsUpdate = true;
}
// from +13 a glowing item also gets a shell: the same shape, grown a small fixed step outward from its own middle (so hard edges stay closed), drawn from the inside in additive light, so the item shines past its own edge
const FG_SHELL = new WeakMap();
function glowShell(o) {
  if (FG_SHELL.has(o)) return FG_SHELL.get(o);
  const g = o.geometry; if (!g.boundingSphere) g.computeBoundingSphere();
  const push = { value: .03 }, cen = { value: g.boundingSphere.center.clone() };
  const m = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.BackSide });
  m.onBeforeCompile = sh => { sh.uniforms.uPush = push; sh.uniforms.uCen = cen; sh.vertexShader = 'uniform float uPush;' + NL + 'uniform vec3 uCen;' + NL + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>' + NL + 'transformed += normalize(transformed - uCen + vec3(0.0001)) * uPush;'); };
  m.customProgramCacheKey = () => 'forgeShell3';
  const s = o.isSkinnedMesh ? new THREE.SkinnedMesh(g, m) : new THREE.Mesh(g, m); if (o.isSkinnedMesh) s.bind(o.skeleton, o.bindMatrix); /* armour follows the same bones */
  s.fgPush = push; s.userData.fg = 1; s.raycast = () => {}; s.frustumCulled = false; s.layers.mask = o.layers.mask; s.renderOrder = 2; o.add(s); FG_SHELL.set(o, s); return s;
}
const glowTier = it => { const u = (it && it.up) || 0; let t = 0; for (const a of GLOW_AT) if (u >= a) t++; return t; };
// online, every hero sends its glow as u: one tier digit (0-5) per GLOW_SLOTS slot, left out when nothing glows; the others rebuild
// a stand-in gear list from it (each slot an item at the lowest + of its tier), so the same forgeTick draws them
const glowCode = G => { const c = GLOW_SLOTS.map(s => glowTier(G[s])).join(''); return /[1-5]/.test(c) ? c : undefined; };
const glowGear = c => { const G = {}; GLOW_SLOTS.forEach((s, i) => { const t = +c[i]; if (t) G[s] = { up: GLOW_AT[t - 1] }; }); return G; };
const GLOW_NONE = {}, glowW = new THREE.Color(0xffffff), GLOW_SLOTS = ['weapon', 'offhand', 'head', 'chest', 'legs', 'hands', 'feet'], GLOW_N = 18, glowV = [new THREE.Vector3(), new THREE.Vector3()];
// the mesh that shows this slot on a 3D hero (armour only shows for class-set pieces)
// which item a slot's model shows: a Poacher holds two knives from the weapon slot, so the left one (the off-hand model) shows the weapon
const glowKnife = R => { if (!R.offhand) return false; for (const k in R.pieces) if (R.pieces[k] === R.offhand) return k.startsWith('knife'); return false; };
const glowItem = (G, R, s) => G[s === 'offhand' && glowKnife(R) ? 'weapon' : s];
const glowMesh = (R, s) => { if (s === 'weapon') return R.weapon; if (s === 'offhand') return R.offhand; for (const k in R.pieces) if (R.pieces[k].visible && k.startsWith(s) && /^\D+\d$/.test(k)) return R.pieces[k]; return null; };
// every frame for a hero (h) wearing gear G: the glowing materials breathe, the brightest item gives off its particles (none on the lowest quality)
function forgeTick(h, G, dt) {
  const R = h && h.rig, F = h && (h.fg ||= { mats: new Map(), shells: new Map(), t: 0, em: {} });
  if (!F) return; F.t += dt; GLOW_T.value = now; // one clock for every glowing hero, so nobody's sheen jumps when another hero comes or goes
  let any = 0; if (R) for (const s of GLOW_SLOTS) if (glowTier(glowItem(G, R, s))) { any = 1; break; }
  if (!any && !F.live) return; F.live = any;
  const fxOn = qLevel < 3 && !h.far; // shells, particles and starlight: not on the lowest quality, not on heroes far away (over 30 m)
  const want = new Map(), src = {}, shells = new Map();
  if (R) GLOW_SLOTS.forEach((s, si) => { const t = glowTier(glowItem(G, R, s)); if (!t) return; const m = glowMesh(R, s); if (!m || !m.visible) return;
    let k = 0; m.traverse(o => { if (o.isMesh && o.material && o.material.emissive && o.material.userData.base) { if (!o.material.userData.glowU) glowShader(o.material, o, si * 1.9 + k++ * .7); want.set(o.material, t);
      if (GLOW[t].halo && fxOn) shells.set(glowShell(o), t); } });
    src[s] = { m, t }; });
  // every item on its own: its own colour, breathing and sheen (the sheen's phase differs per item)
  for (const [mat] of F.mats) if (!want.has(mat)) { mat.userData.glowU.value.setRGB(0, 0, 0); mat.userData.sheenU.value.setRGB(0, 0, 0); F.mats.delete(mat); }
  for (const [mat, t] of want) { const L = GLOW[t], p = L.pulse ? .6 + .4 * Math.sin(F.t * L.pulse * 3.2) : 1;
    mat.userData.glowU.value.setHex(L.col).multiplyScalar(L.k * p); mat.userData.sheenU.value.setHex(L.col).lerp(glowW, .45).multiplyScalar(L.sh); F.mats.set(mat, t); }
  // the shells from +13 breathe with their item; a shell no longer wanted is hidden
  for (const [s] of F.shells) if (!shells.has(s)) { s.visible = false; F.shells.delete(s); }
  for (const [s, t] of shells) { const L = GLOW[t]; s.visible = true; s.material.color.setHex(L.col); s.material.opacity = L.halo * (.7 + .3 * Math.sin(F.t * L.pulse * 3.2)); s.fgPush.value = t >= 5 ? .055 : .03; F.shells.set(s, t); }
  // particles: each item from +10 gives off its own (none on the lowest quality or far away); a hero that stops glowing frees them
  for (const s of GLOW_SLOTS) { const S = src[s], fx = S && fxOn ? GLOW[S.t].fx : 0, E = F.em[s];
    if (!fx || !h.g.visible) { if (E) { E.pts.visible = false; for (const s of E.halos) s.visible = false; } continue; }
    glowEmit(h, F, s, S.m, fx, GLOW[S.t].col, dt); }
  if (!any) glowFreeEm(F);
}
// where an item is now, in the world (up to two points): a skinned armour piece is carried by its bones, so take the bone (or two,
// for gloves and boots: one per hand or foot) that mainly carries most of its vertices, and move the middle of just those vertices
// the way the skinning does (bind matrix, that bone, back); a weapon is a plain mesh on a hand. Returns how many points it filled.
const glowMx = new THREE.Matrix4(), FG_BONE = new WeakMap();
function glowAt(m, out) {
  let o = null; m.traverse(x => { if (!o && x.isSkinnedMesh && x.geometry.attributes.skinIndex) o = x; });
  if (!o) { m.getWorldPosition(out[0]); return 1; }
  let B = FG_BONE.get(o);
  if (!B) { const g = o.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, ps = g.attributes.position, nb = o.skeleton.bones.length, cnt = new Uint32Array(nb), sum = new Float32Array(nb * 3);
    for (let i = 0; i < si.count; i++) { let bi = 0, bw = -1; for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; bi = si.getComponent(i, k); } }
      cnt[bi]++; sum[bi * 3] += ps.getX(i); sum[bi * 3 + 1] += ps.getY(i); sum[bi * 3 + 2] += ps.getZ(i); }
    const order = [...cnt.keys()].sort((x, y) => cnt[y] - cnt[x]).filter((k, j) => cnt[k] && (j === 0 || (j === 1 && cnt[k] >= cnt[order0(cnt)] * .4)));
    B = order.map(k => ({ bi: k, c: new THREE.Vector3(sum[k * 3], sum[k * 3 + 1], sum[k * 3 + 2]).divideScalar(cnt[k]) })); FG_BONE.set(o, B); }
  B.forEach((A, j) => { glowMx.multiplyMatrices(o.skeleton.bones[A.bi].matrixWorld, o.skeleton.boneInverses[A.bi]);
    out[j].copy(A.c).applyMatrix4(o.bindMatrix).applyMatrix4(glowMx).applyMatrix4(o.bindMatrixInverse).applyMatrix4(o.matrixWorld); });
  return B.length;
}
const order0 = cnt => { let t = 0; for (let k = 1; k < cnt.length; k++) if (cnt[k] > cnt[t]) t = k; return t; };
// the glow's own particles and light spots (they live in the scene) go when the hero's model goes (shells are meshes in the rig and go with it)
function glowFreeEm(F) { for (const k in F.em) { const E = F.em[k]; scene.remove(E.pts); E.pts.geometry.dispose(); E.pts.material.dispose(); for (const s of E.halos) { scene.remove(s); s.material.dispose(); } } F.em = {}; }
function glowDispose(h) { const F = h && h.fg; if (!F) return; glowFreeEm(F); h.fg = null; }
// a soft round spot of light (white in the middle, fading out), drawn once
let glowDotT = null;
function glowDot() { if (glowDotT) return glowDotT; const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.25, 'rgba(255,255,255,.55)'); g.addColorStop(.6, 'rgba(255,255,255,.12)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64); return glowDotT = new THREE.CanvasTexture(c); }
// one item's particles (fx 1 sparks, 2 rising cinders, 3 circling star points) around the item's point(s), in the world itself
// (so cinders keep rising straight up while the hero rolls), and at +15 a soft spot of starlight on each point
function glowEmit(h, F, s, mesh, fx, col, dt) {
  let E = F.em[s];
  if (!E) { const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(GLOW_N * 3), 3));
    E = F.em[s] = { pts: new THREE.Points(geo, new THREE.PointsMaterial({ size: .09, transparent: true, opacity: .9, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true })), life: new Float32Array(GLOW_N), vel: new Float32Array(GLOW_N * 3), fx: 0, halos: [], ph: Object.keys(F.em).length * 1.3 };
    E.pts.frustumCulled = false; E.pts.layers.mask = h.g.layers.mask; scene.add(E.pts); }
  if (E.fx !== fx) { E.fx = fx; E.life.fill(0); E.pts.material.color.setHex(col); E.pts.material.size = fx === 3 ? .12 : .09; }
  E.pts.visible = true; const n = glowAt(mesh, glowV);
  for (let j = 0; j < 2; j++) { let S = E.halos[j]; const on = fx === 3 && j < n;
    if (on && !S) { S = E.halos[j] = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowDot(), color: col, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); S.layers.mask = h.g.layers.mask; scene.add(S); }
    if (!S) continue; S.visible = on; if (!on) continue;
    S.position.copy(glowV[j]); const hs = (n > 1 ? 1.1 : 1.5) + .2 * Math.sin(F.t * 2.2 + E.ph + j); S.scale.set(hs, hs, 1); S.material.opacity = .55 + .15 * Math.sin(F.t * 3.1 + E.ph + j); }
  const P = E.pts.geometry.attributes.position, a = P.array, T = F.t + E.ph;
  for (let i = 0; i < GLOW_N; i++) {
    const j = i * 3, V = glowV[i % n];
    if (fx === 3) { const ang = T * 1.6 + i / GLOW_N * Math.PI * 2, r = .32 + .06 * Math.sin(T * 2 + i); a[j] = V.x + Math.cos(ang) * r; a[j + 1] = V.y + .15 * Math.sin(ang * 2 + i) + (i % 3 - 1) * .12; a[j + 2] = V.z + Math.sin(ang) * r; continue; }
    if ((E.life[i] -= dt) <= 0) { // a new spark or cinder at the item
      E.life[i] = fx === 1 ? .35 + Math.random() * .35 : .8 + Math.random() * .7;
      a[j] = V.x + (Math.random() - .5) * .3; a[j + 1] = V.y + (Math.random() - .5) * .3; a[j + 2] = V.z + (Math.random() - .5) * .3;
      E.vel[j] = (Math.random() - .5) * (fx === 1 ? 1.6 : .25); E.vel[j + 1] = fx === 1 ? Math.random() * 1.2 : .5 + Math.random() * .5; E.vel[j + 2] = (Math.random() - .5) * (fx === 1 ? 1.6 : .25);
    }
    if (fx === 1) E.vel[j + 1] -= 4 * dt; // sparks fall back; cinders keep rising
    a[j] += E.vel[j] * dt; a[j + 1] += E.vel[j + 1] * dt; a[j + 2] += E.vel[j + 2] * dt;
  }
  P.needsUpdate = true; E.pts.material.opacity = fx === 3 ? .8 + .2 * Math.sin(T * 5) : .9;
}

// ---------- potions & scrolls ----------
const POTS = RU.POTS.map(p => ({ ...p, price: () => p.price(lvl) }));
const pots = { hp1: 3, hp2: 0, mp: 1, ret: 1 };
const sk = {}, mats = {}; // skill XP per skill, materials in the pouch
let embers = 0; // Brimstone Embers the Reeve keeps for you (carried ones are mats.ember)
function drink(kind) {
  if (player.dead || now < player.cd.pot) return;
  const id = kind === 'hp' ? (pots.hp2 && player.maxHp - player.hp > player.maxHp * .45 ? 'hp2' : pots.hp1 ? 'hp1' : pots.hp2 ? 'hp2' : null) : pots.mp ? 'mp' : null;
  if (!id) { toast(kind === 'hp' ? 'No healing draughts left · Healer Helen sells them' : 'No mana draughts left'); return; }
  pots[id]--; player.cd.pot = now + 1; srvAct({ a: 'drink', k: id });
  if (kind === 'hp') { const a = Math.round(player.maxHp * (id === 'hp2' ? .75 : .35)); player.hp = Math.min(player.maxHp, player.hp + a); dmgText(player.x, 2.6, player.z, '+' + a, '#7aff7a'); emit(player.x, 1.2, player.z, { n: 40, color: [1, .4, .35], size: 14, life: .7, speed: 2, vy: 1.5 }); }
  else { player.mp = Math.min(player.maxMp, player.mp + player.maxMp * .6); emit(player.x, 1.2, player.z, { n: 40, color: [.4, .6, 1], size: 14, life: .7, speed: 2, vy: 1.5 }); }
  SFX.drink(); buzz(15); renderPots(); save();
}
function renderPots() {
  if ($('#pfood')) { const n = FOODS().reduce((a, m) => a + mats[m], 0); $('#pfood').textContent = n; $('#pfood').parentNode.classList.toggle('nofood', !n); }
  $('#php').textContent = pots.hp1 + pots.hp2; $('#pmp').textContent = pots.mp; $('#pret').textContent = pots.ret;
}
// town portal: channel, then a portal pair links where you stood with the village plaza
let portal = null, channel = null;
const portalMat = new THREE.MeshBasicMaterial({ color: 0x7ab8ff, transparent: true, opacity: .8, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
function portalMesh(x, z) {
  const g = new THREE.Group(); const ring = new THREE.Mesh(new THREE.TorusGeometry(1, .09, 8, 32), portalMat); ring.scale.set(.85, 1.25, 1); ring.position.y = 1.4; g.add(ring);
  const fill = new THREE.Mesh(new THREE.CircleGeometry(.95, 24), new THREE.MeshBasicMaterial({ color: 0x2a5a9a, transparent: true, opacity: .45, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })); fill.scale.set(.85, 1.25, 1); fill.position.y = 1.4; g.add(fill);
  g.position.set(x, heightAt(x, z), z); g.rotation.y = R() * 6; scene.add(g); return g;
}
function readScroll() { work = null;
  if (player.dead || channel) return;
  if (DU.foe) { toast('Not during a duel: give up first (/yield)'); return; } if (now < DU.out) { toast('Not while your duel challenge is open'); return; }
  if (!ATILE && Math.hypot(player.x, player.z) < 30) { toast('You are already in Millbrook'); return; }
  if (!pots.ret) { toast('No Scroll of Return · Healer Helen sells them'); return; }
  channel = { t: 0, x: player.x, z: player.z }; moveTarget = null; chase = null; SFX.channel(); log('You read the Scroll of Return…', 'sys');
}
function finishScroll() {
  if (DU.foe) { toast('The scroll fades: you are in a duel'); return; } // read just before the duel started: it must not carry you out of the ring
  pots.ret--; srvAct({ a: 'ret' }); renderPots();
  dropPortal(); portal = makePortal(channel.x, channel.z, AREA); portal.cool = now + 1.5;
  if (ATILE) { travel('0_0', 4, 4.5, 'Millbrook'); return; }
  teleport(4, 4.5); toast('Millbrook · the portal home stays open'); save();
}
// a portal pair: one end where you read the scroll (in whatever area that was), the other on Millbrook's plaza
function makePortal(x, z, ar) { return { x, z, ar, a: ar === AREA ? portalMesh(x, z) : null, b: AREA === '0_0' ? portalMesh(4, 6.5) : null, cool: 0 }; }
function dropPortal() { if (!portal) return; for (const g of [portal.a, portal.b]) if (g) scene.remove(g); portal = null; }
// to another area: save where you will stand there, then load the page again for that area
function travel(to, x, z, n) {
  if (travel.go) return; travel.go = true; work = null; moveTarget = null; chase = null; channel = null; pend.length = 0; // no throw or cast lands while the road loads
  player.x = x; player.z = z; saveArea = to; save(true);
  toast(`The road to ${n}…`); SFX.portal(); vign = 1;
  try { sessionStorage.setItem('pg.go', '1'); } catch (e) {}
  const q = new URLSearchParams(location.search); q.delete('area');
  setTimeout(() => { location.search = q.toString() || '?'; }, 700);
}
let saveArea = AREA;
function teleport(x, z) { work = null; pend.length = 0; // delayed casts never fire at the new spot
  emit(player.x, 1, player.z, { n: 80, color: [.5, .75, 1], size: 16, life: .8, speed: 3 }); SFX.portal();
  player.x = x; player.z = z; moveTarget = null; chase = null;
  camera.position.set(x, heightAt(x, z) + CAM_H * zoom * camFit, z + CAM_B * zoom * camFit); vign = .6;
  emit(x, 1, z, { n: 80, color: [.5, .75, 1], size: 16, life: .8, speed: 3 });
}

// ---------- shops & the bounty board ----------
const NPC_EAT = { t: -1e9, wait: false, until: -1, down: new Set() }; /* npcGuard (see the panel's click listener) */
let shopOpen = null, talkTo = null, stock = [], stockLvl = 0, stockT = -999;
const quest = { state: 'none', kind: null, need: 0, have: 0, done: 0, offer: null };
function restock() { stock = RU.restockItems(R, lvl, () => itemId++); stockLvl = lvl; stockT = now; }
const priceOf = RU.priceOf;
const bountyOffer = () => RU.bountyOffer(R, lvl);
const WHERE = { drowned: 'by the ponds of Greenmead', ghost: 'over the graves of Fenwood', giant: 'among the stones of Barrowhill', witte: 'in the mists of Fenwood and Barrowhill', veenlijk: 'among the stones of Barrowhill, and down in The Undercroft', turfgraver: 'at the bottom of The Undercroft: take the stair under the barrow by the west road', king: 'in The Herald\'s Ruins, far to the north', wyvern: 'in the Wild Marches: The Burnt Priory and The Brimstone Tarn', cultist: 'at their altars in Greywood, Kingshaven Fields, The King\'s Chase, on the Chalk Downs, Gallows Heath and The Reeve\'s Ditch', flamecaller: 'at their altars in Greywood, Kingshaven Fields, on the Chalk Downs, the Saltmarsh Coast, Gallows Heath and The Reeve\'s Ditch', wyrmling: 'on the meadows of Greenmead and over the graves of Fenwood', fenwyvern: 'out past Millbrook: the coast, the woods, the downs and the hills', morvrax: 'in Morvrax\'s Crater on The Brimstone Tarn, deep in the Wild Marches', nekker: 'in The Sunken Chapel, under the chapel by the north-east road', klok: 'at the altar of The Sunken Chapel: the chapel stairs by the north-east road', elite: 'anywhere: look for purple names' };
const STORY = RU.STORY;
// bounty help: the nearest camp of a kind that suits the hero (camp level at most one above), and where it lies from here
const DIRS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'], DIRS_S = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
/* same space as the hero (open land, or the crypt the hero is in), not a boss, not just cleared */
function here(c, kind) { return !c.boss && c.kinds.includes(kind) && (inDun(player.x) ? !!c.dun && inDun(c.x) && dunOf(c.x) === dunOf(player.x) : !c.dun); }
function fits(c, kind) { return here(c, kind) && c.lv <= lvl + 1 && !(!c.active && now < c.respawn); }
function fitCamp(kind) { let best = null, bd = 1e9; for (const c of CAMPS) { if (!fits(c, kind)) continue; const d = Math.hypot(c.x - player.x, c.z - player.z); if (d < bd) { bd = d; best = c; } } return best; }
function campZone(c) { if (inDun(c.x)) return (ZONE_X[zoneAt(c.x, c.z)] || {}).n || 'the crypt'; if (ATILE) return ATILE.name; const i = zoneAt(c.x, c.z); return (ZONES[i] || ZONE_X[i] || {}).n || 'the wild'; }
function fitLine(kind, short) {
  const c = fitCamp(kind);
  if (!c && !CAMPS.some(k => here(k, kind))) return short ? 'None near here' : 'None of them gather near here.';
  if (!c) return short ? 'No pack your level here' : 'There is no pack of them your level near here: take care.';
  const dx = c.x - player.x, dz = c.z - player.z, d = Math.round(Math.hypot(dx, dz)), i = ((Math.round(Math.atan2(dx, -dz) / (Math.PI / 4)) % 8) + 8) % 8; /* north is -z, as on the map */
  return short ? `Lv ${c.lv} · ${d} m ${DIRS_S[i]}` : `The nearest pack for you is in ${campZone(c)}, ${d} m ${DIRS[i]} of here (level ${c.lv}).`;
}
setInterval(() => { const q = $('#qfit'); if (q && quest.state === 'active') q.textContent = fitLine(quest.kind, true); }, 1000);
const KN = k => KINDS[k] || { name: 'Page Lord', plural: 'Page Lords' };
const story = { i: 0, state: 'none', have: 0 };
// tasks from people out in the wild: tq[<area>:<person id>] = { s: 'active' | 'done' | 'paid', have, kind, need }
const tq = {}, tqKey = n => AREA + ':' + n.tid, TQ_MAX = 5;
const tqOpen = () => Object.values(tq).filter(t => t.s === 'active' || t.s === 'done').length;
function setTq(src) {
  for (const k in tq) delete tq[k];
  for (const [k, T] of Object.entries(src && typeof src === 'object' ? src : {})) if (/^-?\d{1,2}_-?\d{1,2}:\d+$/.test(k) && T && ['active', 'done', 'paid'].includes(T.s) && Object.hasOwn(KINDS, T.kind)) tq[k] = { s: T.s, have: T.have | 0, kind: T.kind, need: T.need | 0 };
}
function tqAct(a) {
  const n = talkTo, Q = n && n.quest; if (!Q) return; const k = tqKey(n), T = tq[k];
  if (a === 'accept' && !T && lvl >= Q.lv && tqOpen() < TQ_MAX) { srvAct({ a: 'tq', v: a, k: n.tid }); tq[k] = { s: 'active', have: 0, kind: Q.kind, need: Q.need }; log(`New task: ${Q.t}.`, 'sys'); SFX.talk(); }
  else if (a === 'turnin' && T && T.s === 'done') {
    srvAct({ a: 'tq', v: a, k: n.tid }); T.s = 'paid'; gold += Q.gold; SFX.loot(3); toast(`${Q.t} complete! +${Q.gold} gold`); log(`Task complete: ${Q.t}. +${Q.gold} gold.`, 'loot');
    if (!heroMode()) spawnDrop(player.x, player.z, clamp(Q.rar | 0, 0, 3), 0, makeItem(clamp(Q.rar | 0, 0, 3), lvl));
    gainXp(Math.round(xpNeed() * .5));
  } else return;
  renderShop(); renderQuest(); save();
}
function storyAct(a) {
  const S0 = STORY[story.i]; if (!S0) return; srvAct({ a: 's', v: a });
  if (a === 'accept' && story.state === 'none' && lvl >= S0.lv) { story.state = 'active'; story.have = 0; log(`Story quest: ${S0.t}.`, 'sys'); SFX.talk(); }
  if (a === 'turnin' && story.state === 'done') {
    gold += S0.gold; SFX.loot(3); toast(`${S0.t} complete! +${S0.gold} gold`); log(`Story quest complete: ${S0.t}. +${S0.gold} gold.`, 'loot');
    if (!heroMode()) spawnDrop(player.x, player.z, S0.rar, 0, makeItem(S0.rar, lvl));
    banner(`CHAPTER ${story.i + 1} COMPLETE`, S0.t); $('#npctxt').dataset.end = S0.end; story.i++; story.state = 'none'; story.have = 0; gainXp(Math.round(xpNeed() * .6));
  }
  renderShop(); renderQuest(); save();
}
function openNpc(n) {
  NPC_EAT.t = performance.now(); if (NPC_EAT.down.size) NPC_EAT.wait = true; /* opened while a finger or button is still down: its click must not land on a button in the panel (npcGuard) */
  talkTo = n; shopOpen = n.id === 'jelte' || n.id === 'trijntje' || n.id === 'pakhuis' || n.tid !== undefined || n.toll || n.res ? null : n.id; closePanels('npc'); $('#npctxt').dataset.end = '';
  if (!n.chest && !n.board) n.face = Math.atan2(player.x - n.x, player.z - n.z);
  if (n.board) { MKT.pick = -1; if (mkOn()) mkSee(); }
  $('#npc').style.display = 'block'; $('#npcname').innerHTML = `${n.name} <span>&lt;${n.role}&gt;</span>`;
  if (n.id === 'wubbe') { if (heroMode()) srvAct({ a: 'shop' }); else if (lvl !== stockLvl || now - stockT > 240) restock(); }
  if (n.shop === 'cset') renderShop.tier = 0;
  if (shopOpen && innerWidth > 760) toggleInv(true);
  SFX.talk(); renderShop();
}
// open a toll road (the server checks it again: next to an open area, your level, your gold)
function buyRoad(a) {
  const G = GATES.find(G => G.to === a), w = RU.roadWhyNot(roads, AREA, a, lvl, gold); if (!G || w) return toast(w || 'There is no road there');
  gold -= RU.roadCost(a); roads.push(a); srvAct({ a: 'road', to: a }); SFX.coin(); log(`The road to ${G.n} is open to you now, for good.`, 'loot'); roadsShow(); renderShop(); save();
}
function roadsShow() { for (const G of GATES) if (G.bar) { const o = RU.roadOpen(roads, G.to); G.bar.visible = !o; G.label.innerHTML = o ? `${G.n} ›<div class="role">&lt;the road goes on&gt;</div>` : `${G.n}<div class="role">&lt;toll road · ${RU.roadCost(G.to)} gold&gt;</div>`; } }
// once the game runs: a hero in an area whose road it has not opened walks home (online only once the server has sent the hero);
// a hero from before the toll roads hears about them once
// the news of the toll roads: a hero that comes in at level 5 or more without a road gets a panel that stays until it is read;
// one that reaches level 5 while playing gets a line in the chat, so nothing covers the fight
function tollNote(panel) {
  const seen = () => { try { localStorage.setItem('pg.tollnote', '1'); } catch (e) {} };
  try { if (localStorage.getItem('pg.tollnote') === '1') return; } catch (e) {}
  log('News from the king: pay the toll-keeper at a gate once, and that road is yours for good.', 'sys');
  if (!panel) return seen();
  const el = document.createElement('div'), t0 = performance.now(); el.id = 'tollnote'; el.className = 'box';
  el.style.cssText = 'position:fixed;left:50%;top:38%;transform:translate(-50%,-50%);z-index:8;box-sizing:border-box;width:min(330px,calc(100vw - 24px));padding:12px 14px;text-align:center;line-height:1.6';
  el.innerHTML = `<b style="color:#ffe7a8">News from the king</b><br>The roads out of Millbrook ask a toll now, and every hero starts with only Millbrook open.<br>Pay the toll-keeper at a gate once, and that road is yours for good. The world map shows each toll.<br><span style="color:#8fe08f">Your level, gold and items stay as they are.</span><button style="display:block;width:100%;min-height:44px;margin-top:8px;background:#151515;border:1px solid #8a7430;color:#ffe7a8;font:12px var(--mono);cursor:pointer">Understood</button>`;
  /* a tap that was already on its way when the panel came up does not close it */
  el.onpointerdown = ev => { ev.stopPropagation(); if (!ev.target.closest('button') || performance.now() - t0 < 600) return; seen(); el.remove(); };
  document.body.append(el);
}
let roadT = Infinity;
function roadTick() {
  if (now < roadT || travel.go) return;
  roadTick.lv ??= lvl; // the level this hero came in with
  if (!roadTick.said && lvl >= 5 && !roads.length && AREA === '0_0' && $('#pinv').style.display !== 'block') { roadTick.said = true; tollNote(roadTick.lv >= 5); }
  if (AREA !== '0_0' && !RU.roadOpen(roads, AREA) && (NET.hero ? !NET.dev : !AREA_ASKED)) { toast('This road is not open to you: back to Millbrook'); travel('0_0', 4, 4.5, 'Millbrook'); }
}
// ---- homes (rules.js HOMES): a resident's house in 6 looks (0: the bare plot, then levels 1 to 5), and the Storehouse shed in Millbrook.
// Both come in on the first frame, after the camps and spots are placed, and block with boxes only: the world the server checks stays the same.
const HOME_TXT = { cottage: { plot: 'No house yet: only a plot and a pile of beams.', build: 'Build the cottage', off: 'I only build for heroes the realm keeps, dear. Come back when you play online.', first: 'what she picks' },
  mine: { plot: 'No hut, and the mouth of the mine has fallen in.', build: 'Rebuild the hut', off: 'I only dig for heroes the realm keeps. Come back when you play online.', first: 'what he digs' } };
const homeNow = () => nowS() + homeOff, rateTxt = r => Object.entries(r).map(([m, n]) => `${n} ${RU.MATS[m].n}`).join(', ');
function herbModel(L) {
  const g = new THREE.Group(), wood = lam(0x4a3422), stone = lam(0x7a766a), herbs = [lam(0xe0a040), lam(0xb8d0c8), lam(0x8a5ab0)];
  if (!L) { // the plot: corner stones, a broken wall, beams waiting
    for (const [x, z] of [[-2.4, -1.9], [2.4, -1.9], [-2.4, 1.9], [2.4, 1.9]]) g.add(box(.6, .5, .6, stone, x, .25, z));
    g.add(box(3, .7, .4, stone, -.6, .35, 1.9), box(3.2, .25, .3, wood, .4, .15, -.6), box(3, .25, .3, wood, .3, .42, -.5), box(2.6, .25, .3, wood, .5, .15, -1.1));
    return g;
  }
  const H = L >= 2 ? 2.6 : 2.2, cot = houseGroup(4.6, 3.6, H, 0x9a8a6a, { roof: 0x7a6a3a, chimney: L >= 2 }); g.add(cot);
  if (L >= 2) for (let k = 0; k < 5; k++) g.add(box(.18, .4, .18, herbs[k % 2], -1.8 + k * .9, H - .1, 2.05)); /* bundles drying under the eaves */
  if (L >= 3) { // a drying shed on the right: posts, a sloped roof, racks of herbs
    for (const [x, z] of [[2.7, -1.5], [2.7, 1.5], [4.7, -1.5], [4.7, 1.5]]) g.add(box(.16, 2, .16, wood, x, 1, z));
    const rf = box(2.4, .12, 3.6, lam(0x6a5a34), 3.7, 2.05, 0); rf.rotation.z = -.18; g.add(rf);
    for (const y of [.8, 1.4]) { g.add(box(1.8, .06, .06, wood, 3.7, y, 0)); for (let k = 0; k < 4; k++) g.add(box(.16, .3, .16, herbs[(k + (y > 1 ? 1 : 0)) % 2], 3.05 + k * .45, y - .2, 0)); }
  }
  if (L >= 4) { const c = box(2.2, 1.5, 2.6, stone, -3.5, .75, -.2); g.add(c, box(2.5, .2, 2.9, lam(0x5a5a54), -3.5, 1.6, -.2), box(.7, 1.1, .08, wood, -3.5, .55, 1.12)); } /* a stone cellar on the left */
  if (L >= 5) { // the still for the sharp herbs, and nightshade by the door
    const st = new THREE.Mesh(new THREE.CylinderGeometry(.35, .45, .9, 10), lam(0xb06a3a)); st.position.set(1.6, .45, 2.6); g.add(st, box(.12, .12, .7, lam(0xb06a3a), 1.6, 1, 2.3), box(.2, .2, .2, glowM(0xffb050), 1.6, 1.2, 2.6));
    for (let k = 0; k < 3; k++) g.add(box(.3, .35, .3, herbs[2], -1.4 - k * .5, .18, 2.5));
  }
  return g;
}
function mineModel(L) { // a miner's hut by a mine mouth in the hillside; door to the south
  const g = new THREE.Group(), wood = lam(0x4a3422), rock = lam(0x5e5a52), dark = lam(0x14110e), iron = lam(0x3a3a3e), fire = glowM(0xff6a20);
  g.add(box(9, 2.6, 1.6, rock, 0, 1.3, -1.6), box(6, 1.6, 1.2, rock, -.5, 3.3, -1.8), box(1.6, 1.8, .1, dark, -2.5, .9, -.78)); /* the hillside and the mouth */
  if (!L) { // the mouth has fallen in: rubble and broken props
    for (const [x, y, z, k] of [[-2.5, .45, -.35, .9], [-2, .3, .15, .6], [-3, .25, .2, .5], [-2.3, .95, -.45, .6]]) g.add(box(k, k, k, rock, x, y, z));
    const b1 = box(2.2, .2, .2, wood, -2.4, .3, .4); b1.rotation.y = .4; g.add(b1, box(.2, .2, 1.8, wood, 1, .12, .5));
    return g;
  }
  const hut = houseGroup(3.6, 3, 2.1, 0x7a746a, { roof: 0x4a4440, chimney: L >= 4 }); hut.position.set(1.8, 0, .6); g.add(hut);
  if (L >= 2) g.add(box(.25, 2, .25, wood, -3.4, 1, -.95), box(.25, 2, .25, wood, -1.6, 1, -.95), box(2.3, .25, .3, wood, -2.5, 2.05, -.95)); /* props in the mouth */
  if (L >= 3) { // rails out of the mouth, and a cart
    for (const x of [-2.8, -2.2]) g.add(box(.08, .08, 2.9, iron, x, .06, .75));
    for (let k = 0; k < 5; k++) g.add(box(.9, .06, .18, wood, -2.5, .03, -.5 + k * .6));
    g.add(box(1, .6, 1.2, iron, -2.5, .55, 1.4), box(.9, .12, 1.1, lam(0x8a5a3a), -2.5, .86, 1.4));
  }
  if (L >= 4) { const f = new THREE.Mesh(new THREE.CylinderGeometry(.55, .75, 2.2, 10), lam(0x6a5a4a)); f.position.set(4.45, 1.1, .2); g.add(f, box(.5, .4, .1, fire, 4.45, .5, .92), box(.35, .9, .35, lam(0x4a3a30), 4.45, 2.6, .2)); } /* a furnace */
  if (L >= 5) { // a winch over the mouth for the old star-pit, and a lantern by the door
    g.add(box(.18, 2.2, .18, wood, -3.3, 3.2, -1.2), box(.18, 2.2, .18, wood, -1.7, 3.2, -1.2), box(1.9, .15, .15, wood, -2.5, 4.25, -1.2), box(.04, 2.3, .04, lam(0xb8a070), -2.5, 3, -.9));
    const d = new THREE.Mesh(new THREE.CylinderGeometry(.22, .22, 1.2, 10), wood); d.rotation.z = Math.PI / 2; d.position.set(-2.5, 4.05, -1.2); g.add(d, box(.2, .26, .2, glowM(0xffd080), .9, 1.9, 2.2));
  }
  return g;
}
const homeModel = (kind, L) => kind === 'mine' ? mineModel(L) : herbModel(L);
let homeG = null, homeShown = -1, homeBox = [];
// the boxes each look blocks, one per part (around the middle of the house: dx, dz its offset, hw, hd half its sides), so no level walls off more than it shows
const HB = (dx, dz, hw, hd) => ({ dx, dz, hw, hd }), HERB_SHED = HB(3.7, 0, 1.25, 1.85), HERB_CELLAR = HB(-3.5, -.2, 1.25, 1.45), MINE_HILL = HB(0, -1.6, 4.5, .8), MINE_HUT = HB(1.8, .6, 1.85, 1.55);
const HOME_BOX = { cottage: [[HB(0, 0, 2.8, 2.3)], [HB(0, 0, 2.4, 1.9)], [HB(0, 0, 2.4, 1.9)], [HB(0, 0, 2.4, 1.9), HERB_SHED], [HB(0, 0, 2.4, 1.9), HERB_SHED, HERB_CELLAR], [HB(0, 0, 2.4, 1.9), HERB_SHED, HERB_CELLAR, HB(1.6, 2.6, .5, .5)]],
  mine: [[MINE_HILL, HB(-2.5, -.15, .95, .65)], [MINE_HILL, MINE_HUT], [MINE_HILL, MINE_HUT], [MINE_HILL, MINE_HUT, HB(-2.5, 1.4, .55, .65)], [MINE_HILL, MINE_HUT, HB(-2.5, 1.4, .55, .65), HB(4.45, .2, .75, .75)], [MINE_HILL, MINE_HUT, HB(-2.5, 1.4, .55, .65), HB(4.45, .2, .75, .75)]] };
function blockerSwap(old, add) { /* take boxes out of the blockers and put others in; returns the new ones */
  for (const b of [...old].reverse()) mapUnbox(b);
  const gone = new Set(old); if (gone.size) { for (let i = blockers.length - 1; i >= 0; i--) if (gone.has(blockers[i])) blockers.splice(i, 1); for (const [k, l] of bgrid) { const r = l.filter(b => !gone.has(b)); if (r.length) bgrid.set(k, r); else bgrid.delete(k); } }
  for (const b of add) { addBlocker(b); mapBox(b); } return add;
}
const mapRect = b => [Math.floor((b.x - b.hw + HALF) * 2), Math.floor((b.z - b.hd + HALF) * 2), Math.ceil(b.hw * 4) + 1, Math.ceil(b.hd * 4) + 1];
const mapBox = b => { const mx = MAPC.getContext('2d'), r = mapRect(b); b.under = mx.getImageData(...r); mx.fillStyle = '#5a5850'; mx.fillRect(...r); }; /* on the minimap and the world map; what was under it is kept */
const mapUnbox = b => { if (b.under) MAPC.getContext('2d').putImageData(b.under, ...mapRect(b).slice(0, 2)); };
function homesShow() { // the house of this area as it stands for you now (offline: the plot)
  const Q = RU.HOMES[AREA]; if (!Q || !homeTick.done) return;
  const L = heroMode() ? RU.homeLv(homes, AREA) : 0; if (L === homeShown) return; homeShown = L;
  if (homeG) { scene.remove(homeG); homeG.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); }
  const [hx, hz] = Q.house, m = homeModel(Q.kind, L); m.position.set(hx, heightAt(hx, hz), hz); /* the door faces south, to the camera and to the resident */
  homeG = new THREE.Group(); bake(m); buildStatic(homeG); scene.add(homeG); /* baked into a few meshes: a few draw calls, whatever the level */
  homeBox = blockerSwap(homeBox, HOME_BOX[Q.kind][L].map(B => ({ x: hx + B.dx, z: hz + B.dz, hw: B.hw, hd: B.hd })));
}
function homeTick() {
  if (homeTick.done) { if (talkTo && talkTo.id === 'pakhuis' && heroMode()) { const k = Object.keys(homes).map(a => JSON.stringify(RU.homeStore(a, homes[a], homeNow()))).join(); if (k !== homeTick.k) { homeTick.k = k; renderShop(); } } return; } /* the Storehouse panel follows the store, a whole piece at a time */
  homeTick.done = true;
  if (RU.HOMES[AREA]) homesShow();
  const P = NPCS.find(n => n.id === 'pakhuis'); if (!P) return;
  const g = new THREE.Group(), wood = lam(0x4a3422), crate = lam(0x8a6a3e), [sx, sz] = polar(SHOPS.pakhuis, 14.5); /* an open shed with crates and barrels at the back */
  for (const [x, z] of [[-2.6, -1.6], [2.6, -1.6], [-2.6, 1.6], [2.6, 1.6]]) g.add(box(.2, 2.8, .2, wood, x, 1.4, z));
  const rf = box(6, .14, 4, lam(0x5a4a30), 0, 2.9, 0); rf.rotation.x = -.12; g.add(rf);
  for (const [x, y, s] of [[-1.8, .4, .8], [-.9, .4, .8], [-1.4, 1.2, .7], [1.6, .4, .8], [.8, .35, .7]]) g.add(box(s, s, s, crate, x, y, -1.1));
  for (const x of [-2.1, 2.2]) { const br = new THREE.Mesh(new THREE.CylinderGeometry(.35, .35, .9, 10), lam(0x6a4a2a)); br.position.set(x, .45, .4); g.add(br); }
  g.position.set(sx, heightAt(sx, sz), sz); g.rotation.y = P.face; bake(g); buildStatic(); /* baked like the other plaza props */
  g.updateMatrixWorld(true); blockerSwap([], [-1.4, 1.2].map(x => { const v = new THREE.Vector3(x, 0, -1.1).applyMatrix4(g.matrixWorld); return { x: v.x, z: v.z, hw: .9, hd: .9 }; }));
}
// build the house here, or make it a level bigger; collect at the Storehouse. Only the server does it: the hero it sends back shows it
function homeBuild() { const w = heroMode() ? RU.homeWhyNot(homes, roads, AREA, gold, mats) : 'Only for a hero the realm keeps'; if (w) return toast(w); srvAct({ a: 'home' }); }
function homeCollect() { if (!heroMode()) return toast('The Storehouse works only online'); srvAct({ a: 'collect' }); }
function homeGot(got) { log(`From the Storehouse: ${Object.entries(got).map(([m, n]) => `${n} ${RU.MATS[m].n}`).join(', ')}.`, 'loot'); SFX.coin(); }
function homesSet(h, srvNow) { // the houses from the server; a level that went up is news
  const old = homes; homes = h && typeof h === 'object' ? h : {}; if (Number.isFinite(srvNow)) homeOff = srvNow - nowS();
  for (const a in homes) if (RU.HOMES[a] && RU.homeLv(homes, a) > RU.homeLv(old, a)) { const L = RU.homeLv(homes, a), Q = RU.HOMES[a]; if (homesSet.seen) { /* not on the first hero message of a page: a load is no news */ log(L === 1 ? `${Q.who} has a roof again: from now on ${HOME_TXT[Q.kind].first} goes to the Storehouse in Millbrook.` : `${Q.n} is level ${L} now: ${rateTxt(RU.homeRate(a, L))} an hour.`, 'loot'); SFX.coin(); } }
  homesSet.seen = true; homesShow();
}
function closeNpc() { if (!talkTo) return; talkTo = null; shopOpen = null; salvSure = null; $('#npc').style.display = 'none'; hideTip(); renderInv(); }
function closePanels(keep) { if (keep !== 'set') $('#set').style.display = 'none'; if (keep !== 'npc') closeNpc(); if (keep !== 'tal') $('#tal').style.display = 'none'; if (keep !== 'skl') $('#skl').style.display = 'none'; if (keep !== 'map') $('#wmap').style.display = 'none'; if (keep !== 'help' && $('#help')) $('#help').style.display = 'none'; if (keep !== 'dev' && $('#devp')) $('#devp').style.display = 'none'; }
function craftHTML(skId) {
  const L = skLv(skId);
  return `<div class="sec">${RU.SKILLS[skId].n.toUpperCase()} · LEVEL ${L}</div>` + RU.RECIPES.filter(C => C.sk === skId).map(C => { const P = C.pot ? RU.POTS.find(p => p.id === C.pot) : C.mat ? RU.MATS[C.mat] : null, lock = L < C.lv;
    return `<div class="row">${C.pot ? potIconHTML(P) : C.mat ? matIconHTML(C.mat) : iconHTML('smith', '⚒', '#d0743a')}<div class="nm">${P ? (C.n > 1 ? C.n + ' × ' : '') + P.n : C.name}<small>${lock ? `<span style="color:#ff6a5a">needs ${RU.SKILLS[skId].n} level ${C.lv}</span>` : needHTML(C.need)} · +${C.xp} XP${C.gold ? ` · ${C.gold} gold` : ''}</small></div><button data-craft="${C.id}" ${lock || !RU.hasMats(mats, C.need) ? 'disabled' : ''}>${skId === 'brew' ? 'Brew' : 'Forge'}</button></div>`; }).join('');
}
function upgradeHTML() {
  const L = skLv('smith'), list = upgItems(), wait = forgeWait > performance.now(), wards = mats.ward || 0;
  return `<div class="sec">THE FORGE · +1 TO +${RU.FORGE_MAX}</div><div class="dim2">Each step: +${Math.round(RU.UPGRADE_STEP * 100)}% stats. From +6 an attempt can fail (ore and gold are gone); from +${RU.FORGE_BREAK} a failed attempt destroys the item.</div>` +
    `<button class="wide" data-ward="1" ${wards ? '' : 'disabled'}>${useWard && wards ? '&#9745;' : '&#9744;'} Use Wardstone from +${RU.FORGE_BREAK} (you have ${wards})</button>` +
    (wait ? '<div class="qbox"><b>Forging…</b></div>' : '') +
    (list.length ? list.map(o => { const F = RU.forgeNeed(o.it), c = RARITY[RU.forgeRar(o.it)].css;
      if (!F) return `<div class="row">${itemIconHTML(o.it)}<div class="nm" style="color:${c}">${o.it.name}<small>at +${RU.FORGE_MAX}: as far as the Forge goes</small></div></div>`;
      const lock = L < F.lv, ch = Math.round(RU.forgeChance(F.n) * 100), risk = F.n >= RU.FORGE_BREAK && !(useWard && wards);
      return `<div class="row">${itemIconHTML(o.it)}<div class="nm" style="color:${c}">${o.it.name} → +${F.n}<small>${lock ? `<span style="color:#ff6a5a">needs Smithing level ${F.lv}</span>` : needHTML(F.need)}${F.gold ? ` · <span style="color:${gold >= F.gold ? '#e8c060' : '#ff6a5a'}">${F.gold} gold</span>` : ''} · ${ch}%${ch < 100 ? (risk ? ' · <span style="color:#ff6a5a">fails: item destroyed</span>' : F.n >= RU.FORGE_BREAK ? ' · fails: Wardstone used' : ' · fails: ore and gold lost') : ''}${o.s ? ' · worn' : ''}</small></div><button data-upg="${o.s ? 's' + o.s : 'i' + o.i}" ${wait || lock || !RU.hasMats(mats, F.need) || gold < F.gold ? 'disabled' : ''}>Forge</button></div>`; }).join('') : '<div class="dim2">Bring an item to smith it.</div>') + salvageHTML();
}
// the smith's Salvage list: every item in the bag, what it gives back; rare and up need a second click
function salvageHTML() {
  const list = bag.map((it, i) => ({ it, i })).filter(o => o.it);
  return `<div class="sec">SALVAGE · ITEMS BACK INTO ORE</div><div class="dim2">The item is gone for good. A forged item also gives back ${Math.round(RU.SALVAGE_BACK * 100)}% of the ore put into it.</div>` +
    (list.length ? list.map(o => { const got = RU.salvageGet(o.it), c = RARITY[RU.forgeRar(o.it)].css, sure = salvSure !== null && salvSure === salvKey(o.it);
      return `<div class="row">${itemIconHTML(o.it)}<div class="nm" style="color:${c}">${o.it.name}<small>${Object.entries(got).map(([m, n]) => `<span style="color:${RU.MATS[m].css}">${n} ${RU.MATS[m].n}</span>`).join(', ')}${sure ? ' · <span style="color:#ff6a5a">click again to salvage</span>' : ''}</small></div><button data-salv="${o.i}">${sure ? 'Sure?' : 'Salvage'}</button></div>`; }).join('') : '<div class="dim2">Your bag is empty.</div>');
}
function renderShop() {
  const n = talkTo; if (!n) return;
  const mkFoc = !!(document.activeElement && document.activeElement.id === 'mkp');
  const gl = `<div class="gold">You have <b>${gold}</b> gold</div>`;
  let txt = '', body = '';
  if (n.id === 'aaltje') {
    txt = 'Draughts brewed from marigold and moonwort, dearie. Drink one when the beasts get too close.';
    body = POTS.map(p => `<div class="row">${potIconHTML(p)}<div class="nm">${p.n}<small>${p.d} · you carry ${pots[p.id]}</small></div><b class="pr">${p.price()}g</b><button data-buy="${p.id}" ${gold < p.price() ? 'disabled' : ''}>Buy</button></div>`).join('') + craftHTML('brew');
  } else if (n.id === 'wubbe') {
    txt = 'Spades, shields and kettle hats, forged on this very anvil. Sell me your finds while you are here. Sets? The class shops on the plaza sell those.';
    body = craftHTML('smith') + upgradeHTML() + '<div class="sec">FROM THE ANVIL</div>' + (stock.map((it, i) => it ? `<div class="row" data-stock="${i}">${itemIconHTML(it)}<div class="nm" style="color:${RARITY[it.rar].css}">${it.name}${better(it) ? ' <i class="up">▲</i>' : ''}<small>${RARITY[it.rar].n} ${SLOTS[it.slot]} · ilvl ${it.ilvl}</small></div><b class="pr">${priceOf(it)}g</b><button data-buyi="${i}" ${gold < priceOf(it) ? 'disabled' : ''}>Buy</button></div>` : '').join('') || '<div class="row">Sold out. Come back later.</div>');
  } else if (n.shop === 'cset') {
    const mine = n.cls === cls, tiers = RU.CLASS_SETS.filter(S => S.cls === n.cls), top = mine ? tiers.filter(S => S.req <= lvl).length || 1 : 1, tv = renderShop.tier = Math.min(renderShop.tier || top, 3), S = tiers[tv - 1], price = RU.setPrice(tv, n.cls, cls), lock = lvl < S.req;
    txt = mine ? `Every ${CLASSES[n.cls].n.toLowerCase()} in the realm comes here for a proper set. Pick your tier.` : `These are made for ${/^[AEIOU]/.test(CLASSES[n.cls].n) ? 'an' : 'a'} ${CLASSES[n.cls].n.toLowerCase()}. I will sell to you, but it costs a quarter more.`;
    body = `<div class="sec">${CLASSES[n.cls].n.toUpperCase()} SETS ${tiers.map((T, k) => `<button class="tier${k + 1 === tv ? ' on' : ''}" data-tier="${k + 1}">${'I'.repeat(k + 1)}</button>`).join('')}</div><div class="dim2">${S.n} · level ${S.req}+ · ${price}g a piece${mine ? '' : ` (+${Math.round((RU.CSET_OTHER - 1) * 100)}%: not your class, you cannot wear these yourself)`} · ${Object.entries(S.bonus).map(([n, b]) => `(${n}) ${Object.entries(b).map(([k, v]) => STAT_TXT[k](v)).join(', ')}`).join(' · ')}</div>` +
      S.pieces.map(P => { const has = mine && Object.values(gear).some(g => g && g.set === S.id && g.slot === P.slot); return `<div class="row" data-setp="${S.id}:${P.slot}">${iconHTML(`cs_${S.id}_${P.slot}`, P.g, RARITY[4].css)}<div class="nm" style="color:${RARITY[4].css}">${P.n}${has ? ' <i class="up">✓</i>' : ''}<small>${lock ? `<span style="color:#ff6a5a">needs level ${S.req}</span> · ` : ''}Set ${SLOTS[P.slot]} · ${Object.entries(P.stats).map(([k, v]) => STAT_TXT[k](v)).join(', ')}</small></div><b class="pr">${price}g</b><button data-buyset="${S.id}:${P.slot}" ${gold < price || lock ? 'disabled' : ''}>${lock ? '&#128274; Lv ' + S.req : 'Buy'}</button></div>`; }).join('');
  } else if (n.toll) {
    const a = n.toll.to, lv = RU.ROAD_LV[a], why = RU.roadWhyNot(roads, AREA, a, lvl, gold);
    if (RU.roadOpen(roads, a)) txt = `The road to ${n.toll.n} is yours. Walk on, and mind the beasts: out there they are level ${lv} and up.`;
    else { txt = `The king's road to ${n.toll.n}. Pay the toll once and it stays open to you for good. Out there the beasts are level ${lv} and up.`;
      body = `<button class="wide" data-road="${a}"${why ? ' disabled' : ''}>Open the road · ${RU.roadCost(a)} gold</button>` + (why ? `<div class="dim2">${why}</div>` : ''); }
  } else if (n.res) {
    const Q = RU.HOMES[n.res], on = heroMode(), L = on ? RU.homeLv(homes, n.res) : 0, N = Q.lv[L], w = on ? RU.homeWhyNot(homes, roads, n.res, gold, mats) : 'Only for a hero the realm keeps';
    txt = on ? Q.tale[L] : HOME_TXT[Q.kind].off;
    body = `<div class="qbox"><b>${Q.n.toUpperCase()} · LEVEL ${L} / ${RU.HOME_MAX}</b><br><span>${L ? `Sends ${rateTxt(RU.homeRate(n.res, L))} an hour to the Storehouse in Millbrook; its store holds ${RU.HOME_FULL} hours.` : HOME_TXT[Q.kind].plot}</span></div>`
      + (N && on ? `<div class="row">${matIconHTML(Object.keys(N.rate).at(-1))}<div class="nm">${L ? `Level ${L + 1}` : HOME_TXT[Q.kind].build}<small>then ${rateTxt(N.rate)} an hour${Object.keys(N.need).length ? ' · costs ' + needHTML(N.need) : ''}</small></div><b class="pr">${N.gold}g</b></div><button class="wide" data-home="1"${w ? ' disabled' : ''}>${L ? `Make it level ${L + 1}` : HOME_TXT[Q.kind].build} · ${N.gold} gold</button>` + (w ? `<div class="dim2">${w}</div>` : '') : '');
  } else if (n.id === 'pakhuis') {
    const on = heroMode(), t = homeNow(), list = Object.keys(homes).filter(a => RU.HOMES[a] && RU.homeLv(homes, a));
    txt = !on ? 'Only online, friend: the Storehouse keeps what residents send to heroes the realm keeps.' : list.length ? 'Your goods came in by cart. Take them, and leave me the baskets.' : `Nothing for you here yet. Out in the Greywood, ${RU.HOMES['-1_0'].who} needs a roof: build her a cottage, and her herbs come in here every hour.`;
    body = on ? list.map(a => { const Q = RU.HOMES[a], H = homes[a], s = RU.homeStore(a, H, t), f = Math.min(100, Math.round(RU.homeFull(a, H, t) * 100));
      return `<div class="row">${matIconHTML(Object.keys(RU.homeRate(a, H.lv))[0])}<div class="nm">${Q.who} · level ${RU.homeLv(homes, a)}<small>${Object.keys(s).length ? Object.entries(s).map(([m, n]) => `<span style="color:${RU.MATS[m].css}">${n} ${RU.MATS[m].n}</span>`).join(', ') : 'nothing whole yet'} · store ${f}% full${f >= 100 ? ': nothing more comes in until you collect' : ''}</small></div></div>`; }).join('')
      + (list.length ? `<button class="wide" data-collect="1"${list.some(a => Object.keys(RU.homeStore(a, homes[a], t)).length) ? '' : ' disabled'}>Collect all</button>` : '') : '';
  } else if (n.board) { [txt, body] = mkPanel();
  } else if (n.id === 'kist') {
    txt = 'An old iron-bound chest that belongs to the whole village. Whatever you leave here stays safe.';
    const N = RU.STASH_ADD, tabs = stash.length / N, tv = stashTab = Math.min(stashTab, tabs - 1), next = RU.STASH_BUY[(stash.length - RU.STASH_N) / N], T = TOUCH() ? 'Tap' : 'Click';
    body = (tabs > 1 ? `<div class="sec">CHEST ${Array.from({ length: tabs }, (_, k) => `<button class="stab${k === tv ? ' on' : ''}" data-stab="${k}">${k + 1}</button>`).join('')} <span class="dim2">${stash.filter(Boolean).length}/${stash.length}</span></div>` : '')
      + `<div class="stash">${stash.slice(tv * N, tv * N + N).map((it, i) => slotHTML(it, 'stash', tv * N + i)).join('')}</div><div class="dim2">${T} an item in the chest to take it; ${T.toLowerCase()} an item in your bag to put it in.</div>`
      + (next ? `<button class="wide" data-stashbuy="1"${gold < next ? ' disabled' : ''}>Room for ${N} more · ${next} gold</button>` : '');
  } else if (n.shop === 'embers') {
    // the Reeve: hand in the embers you carry (he keeps them), buy ember gear with stored embers. Only for a hero the realm keeps.
    const carry = mats.ember || 0, on = heroMode();
    txt = !on ? 'I only deal with heroes the realm keeps. Come back when you play online.' : carry ? `${carry} embers? Good. Hand them over and I keep them safe.` : 'Bring me Brimstone Embers from the Wild Marches. I keep them safe, and I trade gear for them.';
    body = `<div class="qbox"><b>EMBERS</b> Carried <b>${carry}</b> · Stored <b>${embers}</b><br><span>Monsters in the Wild Marches drop them: the wilder, the more.</span></div><button class="wide" data-reeve="in" ${on && carry ? '' : 'disabled'}>${carry ? `Hand in ${carry} ember${carry > 1 ? 's' : ''}` : 'Hand in'}</button>` +
      `<div class="sec">FOR STORED EMBERS</div>` + RU.EMBER_ITEMS.filter(E => !E.cls || E.cls === cls).map(E => { const it = RU.emberItem(E.k, lvl, 0), ok = embers >= E.cost;
        return `<div class="row" data-emb="${E.k}">${itemIconHTML(it)}<div class="nm" style="color:${RARITY[5].css}">${E.n}<small>${SLOTS[E.slot]} · ${Object.entries(it.stats).map(([k, v]) => STAT_TXT[k](v)).join(', ')}</small></div><b class="pr" style="color:${ok ? '#6ad04a' : '#e8c060'}">${Math.min(embers, E.cost)} / ${E.cost}</b><button data-buyem="${E.k}" ${on && ok ? '' : 'disabled'}>Buy</button></div>`; }).join('') +
      `<div class="dim2">Ember gear grows with your level: it is made for the level you buy it at.</div>` +
      `<div class="sec">FOR THE FORGE</div><div class="row">${matIconHTML('ward')}<div class="nm" style="color:${RU.MATS.ward.css}">Wardstone<small>keeps an item whole when a Forge attempt from +${RU.FORGE_BREAK} fails · you have ${mats.ward || 0}</small></div><b class="pr" style="color:${embers >= RU.WARD_COST ? '#6ad04a' : '#e8c060'}">${Math.min(embers, RU.WARD_COST)} / ${RU.WARD_COST}</b><button data-buyward="1" ${on && embers >= RU.WARD_COST ? '' : 'disabled'}>Buy</button></div>`;
  } else if (n.tid !== undefined) {
    const Q = n.quest, T = Q && tq[tqKey(n)], rew = Q && `Reward: ${Q.gold} gold · ${RARITY[clamp(Q.rar | 0, 0, 3)].n.toLowerCase()} item · XP`;
    if (!Q) txt = 'Safe roads to you, traveller.';
    else if (!T && lvl < Q.lv) { txt = `This is no work for a beginner. Come back when you are level ${Q.lv}.`; body = `<div class="qbox"><b>TASK</b> ${Q.t}<br><span>Requires level ${Q.lv}</span></div>`; }
    else if (!T && tqOpen() >= TQ_MAX) { txt = Q.text; body = `<div class="qbox"><b>TASK</b> ${Q.t}<br><span>You already carry ${TQ_MAX} tasks. Finish one first.</span></div>`; }
    else if (!T) { txt = Q.text; body = `<div class="qbox"><b>TASK</b> ${Q.t}: slay ${Q.need} ${KINDS[Q.kind].plural}<br><span>${rew}</span></div><button class="wide" data-tq="accept">Accept</button>`; }
    else if (T.s === 'active') { const need = T.need || Q.need; txt = `${Math.max(0, need - T.have)} more to go. Be careful out there.`; body = `<div class="qbox"><b>TASK</b> ${Q.t}: ${KINDS[Q.kind].plural} ${T.have} / ${need}</div>`; }
    else if (T.s === 'done') { txt = Q.done || 'You did it. Thank you.'; body = `<div class="qbox done"><b>TASK COMPLETE</b> ${Q.t}<br><span>${rew}</span></div><button class="wide" data-tq="turnin">Collect reward</button>`; }
    else txt = 'You have my thanks, and the forest\'s. Safe roads to you.';
  } else if (n.id === 'trijntje') {
    const S0 = STORY[story.i], ended = $('#npctxt').dataset.end;
    if (!S0) { txt = ended || 'Millbrook sleeps easier for what you did, child. Go well, and mind the mist.'; body = `<div class="qbox done"><b>THE STORY IS TOLD</b> ${STORY.map(x => x.t).join(' · ')}</div>`; }
    else if (story.state === 'none' && lvl < S0.lv) { txt = (ended ? ended + '<br><br>' : '') + `You are not ready for what comes next. Come back when you are level ${S0.lv}.`; body = `<div class="qbox"><b>STORY ${story.i + 1}/${STORY.length}</b> ${S0.t}<br><span>Requires level ${S0.lv}</span></div>`; }
    else if (story.state === 'none') { txt = (ended ? ended + '<br><br>' : '') + S0.intro; body = `<div class="qbox"><b>STORY ${story.i + 1}/${STORY.length}</b> ${S0.t}: slay ${S0.need > 1 ? S0.need + ' ' + KN(S0.kind).plural : KN(S0.kind).name}<br><span>Reward: ${S0.gold} gold · ${RARITY[S0.rar].n.toLowerCase()} item · XP</span></div><button class="wide" data-s="accept">Accept</button>`; }
    else if (story.state === 'active') { txt = `Go on. You will find them ${WHERE[S0.kind]}.`; body = `<div class="qbox"><b>STORY ${story.i + 1}/${STORY.length}</b> ${S0.t}: ${KN(S0.kind).plural} ${story.have} / ${S0.need}</div>`; }
    else { txt = 'You did it. Sit, sit, and I will tell you the rest.'; body = `<div class="qbox done"><b>STORY COMPLETE</b> ${S0.t}<br><span>Reward: ${S0.gold} gold · ${RARITY[S0.rar].n.toLowerCase()} item · XP</span></div><button class="wide" data-s="turnin">Hear the rest</button>`; }
  } else {
    const K = q => KINDS[q.kind];
    if (quest.state === 'none' && !quest.offer && heroMode()) { if (!renderShop.asked) { renderShop.asked = 1; srvAct({ a: 'offer' }); } txt = 'Let me see what is on the board tonight…'; }
    else if (quest.state === 'none') {
      quest.offer ??= bountyOffer(); const o = quest.offer;
      txt = `The king's beasts won't leave Millbrook alone, ${CLASSES[cls].n.toLowerCase()}. Hunt down ${o.need} ${K(o).plural} — they gather ${WHERE[o.kind]}. ${fitLine(o.kind)}`;
      body = `<div class="qbox"><b>BOUNTY</b> Slay ${o.need} ${K(o).plural}<br><span>Reward: ${o.gold} gold · ${o.xp} XP · a chance at a magic item</span></div><button class="wide" data-q="accept">Accept bounty</button>`;
    } else if (quest.state === 'active') {
      txt = `${quest.need - quest.have} more ${K(quest).plural} to go. They gather ${WHERE[quest.kind]}. ${fitLine(quest.kind)}`;
      body = `<div class="qbox"><b>BOUNTY</b> ${K(quest).plural} ${quest.have} / ${quest.need}<br><span>Reward: ${quest.gold} gold · ${quest.xp} XP</span></div><button class="wide dim" data-q="drop">Abandon bounty</button>`;
    } else {
      txt = 'Ha! The board pays what it owes. Come back tomorrow night, there are always more.';
      body = `<div class="qbox done"><b>BOUNTY COMPLETE</b> ${K(quest).plural} ${quest.have} / ${quest.need}<br><span>Reward: ${quest.gold} gold · ${quest.xp} XP</span></div><button class="wide" data-q="turnin">Collect reward</button>`;
    }
    if (quest.done) txt += ` <i>(bounties collected: ${quest.done})</i>`;
    if (!roads.length && lvl >= 5) txt += ' And mind this: the roads out of Millbrook ask a toll now. The toll-keeper at each gate opens one for you, for good.';
  }
  $('#npctxt').innerHTML = txt; $('#npcbody').innerHTML = body + (shopOpen && shopOpen !== 'kist' && shopOpen !== 'markt' ? '<button class="wide dim" data-a="sell">Sell from your bag</button>' : shopOpen ? '<button class="wide dim" data-a="sell">Open your bag</button>' : '') + (n.id === 'kist' ? '' : gl);
  if (n.board && mkFoc) { const I = $('#mkp'); if (I) { I.focus(); I.setSelectionRange(I.value.length, I.value.length); } } /* a redraw while you type a price keeps the box */
}
// ---------- the Market Board (rules.js MARKET_*; the server keeps the board and the mailboxes): buy, offer up to 5 bag items, pick up the mail
const MKT = { tab: 'buy', f: { s: '', r: -1, lo: 1, hi: RU.MAXLV, u: 0 }, v: null, pick: -1, pickIt: null, price: '' };
const mkEsc = t => String(t).replace(/[<>&"']/g, c => `&#${c.charCodeAt(0)};`);
const mkLeft = s => s >= 3600 ? `${Math.floor(s / 3600)}h left` : `${Math.max(1, Math.ceil(s / 60))}m left`;
const mkOn = () => !!(NET.hero && NET.up); /* the server keeps your hero (a slow world heartbeat does not close the board; the server checks every step) */
const mkAct = o => { if (mkOn()) NET.c.publish(TOP + 'srv', JSON.stringify({ id: NET.id, t: 'act', a: 'mk', f: MKT.f, ...o })); }, mkSee = () => mkAct({ v: 'see' });
function mkMsg(o) {
  const okL = L => L && Number.isInteger(L.k) && Number.isFinite(L.p) && L.it && typeof L.it === 'object' && RARITY[L.it.rar] && typeof L.it.name === 'string';
  MKT.v = { list: Array.isArray(o.list) ? o.list.filter(okL) : [], mine: Array.isArray(o.mine) ? o.mine.filter(okL) : [], more: o.more | 0, mail: { g: (o.mail && o.mail.g) | 0, n: (o.mail && o.mail.n) | 0 } };
  if (talkTo && talkTo.board) renderShop();
}
function mkPick(i) { if (!bag[i]) return; if (!mkOn()) return toast('The Market Board needs the realm: play online to offer items'); MKT.pick = i; MKT.pickIt = bag[i]; MKT.tab = 'sell'; hideTip(); renderShop(); }
function mkRow(L, btn) {
  const it = L.it, up = it.up ? ` +${it.up | 0}` : '';
  return `<div class="row" data-mkk="${L.k}">${itemIconHTML(it)}<div class="nm" style="color:${RARITY[it.rar].css}">${mkEsc(it.name.replace(/ \+\d+$/, ''))}${up}<small>${SLOTS[it.slot] || ''} · item level ${it.ilvl | 0}${L.n ? ' · ' + mkEsc(L.n) : ''} · ${mkLeft(L.left)}</small></div><b class="pr">${L.p}g</b>${btn}</div>`;
}
function mkPanel() {
  if (!mkOn()) return ['Notes are pinned here by heroes the realm keeps. Play online to buy and sell on the board.', ''];
  const V = MKT.v, T = TOUCH() ? 'Tap' : 'Click', tabs = `<div class="sec">MARKET ${[['buy', 'Buy'], ['sell', 'Sell'], ['mail', `Mail${V && (V.mail.g || V.mail.n) ? ' ●' : ''}`]].map(([k, t]) => `<button class="stab${MKT.tab === k ? ' on' : ''}" data-mt="${k}">${t}</button>`).join('')}</div>`;
  if (!V) return ['Reading the notes on the board…', tabs];
  if (MKT.tab === 'buy') {
    const F = MKT.f, sel = (k, opts) => `<select class="mf" data-mf="${k}">${opts.map(([v, t]) => `<option value="${v}"${String(F[k]) === String(v) ? ' selected' : ''}>${t}</option>`).join('')}</select>`;
    const lv = [[1, 50, 'Any level'], [1, 10, 'Level 1-10'], [11, 20, 'Level 11-20'], [21, 30, 'Level 21-30'], [31, 40, 'Level 31-40'], [41, 50, 'Level 41-50']];
    const filt = `<div class="mfs">${sel('s', [['', 'Any slot'], ...Object.entries(SLOTS)])}${sel('r', [[-1, 'Any rarity'], ...RARITY.map((R, k) => [k, R.n])])}<select class="mf" data-mf="lv">${lv.map(([a, b, t]) => `<option value="${a}-${b}"${F.lo === a && F.hi === b ? ' selected' : ''}>${t}</option>`).join('')}</select>${sel('u', [[0, 'Forged or not'], [1, 'Forged +1 and up'], [5, '+5 and up'], [10, '+10 and up']])}</div>`;
    return ['Heroes pin what they sell here. Pay the price and the item is yours; the seller picks up the gold later.', tabs + filt + (V.list.length ? V.list.map(L => mkRow(L, `<button data-mkbuy="${L.k}" data-mkp="${L.p}"${gold < L.p ? ' disabled' : ''}>Buy</button>`)).join('') : '<div class="dim2">Nothing on the board matches.</div>') + (V.more ? `<div class="dim2">${V.more} more: narrow your search.</div>` : '')];
  }
  if (MKT.tab === 'sell') {
    if (MKT.pick >= 0) { const b0 = bag[MKT.pick]; if (b0 && MKT.pickIt && b0.id === MKT.pickIt.id) MKT.pickIt = b0; else MKT.pick = -1; } /* the server's hero brings new objects: the same item (id) stays picked */
    const it = MKT.pick >= 0 ? bag[MKT.pick] : null, p = Math.floor(Number(MKT.price)), okP = Number.isInteger(p) && p >= 1 && p <= RU.MARKET_MAX, full = V.mine.length >= RU.MARKET_N;
    const pick = full ? `<div class="dim2">You have ${RU.MARKET_N} items on the board: that is the most.</div>` : !it ? `<div class="dim2">${T} an item in your bag to offer it here.</div>`
      : mkRow({ k: -1, it, p: '?', left: RU.MARKET_H * 3600 }, '') + `<div class="mkp">Price <input id="mkp" type="text" inputmode="numeric" maxlength="8" autocomplete="off" value="${mkEsc(MKT.price)}"> gold</div><div class="dim2" id="mkfee">${mkFeeTxt(p)}</div><button class="wide" data-mklist="1"${okP && gold >= RU.marketFee(p) ? '' : ' disabled'}>Pin it to the board</button>`;
    return [`Offer up to ${RU.MARKET_N} items for ${RU.MARKET_H} hours. Pinning one costs 1% of the price (at least ${RU.MARKET_FEE_MIN} gold); when it sells, the board keeps 5%.`, tabs + pick + `<div class="sec">YOUR OFFERS ${V.mine.length}/${RU.MARKET_N}</div>` + (V.mine.length ? V.mine.map(L => mkRow({ ...L, n: '' }, `<button data-mkback="${L.k}">Take back</button>`)).join('') + '<div class="dim2">Taken back or not sold in time: it waits in your mail. The pinning fee is not returned.</div>' : '<div class="dim2">None yet.</div>')];
  }
  const M = V.mail;
  return ['Gold from what you sold, and items taken back or not sold in time, wait here for you.', tabs + `<div class="qbox"><b>MAIL</b> ${M.g} gold · ${M.n} item${M.n === 1 ? '' : 's'}<br><span>Items that do not fit in your bag stay here.</span></div><button class="wide" data-mkmail="1"${M.g || M.n ? '' : ' disabled'}>Pick it all up</button>`];
}
const mkFeeTxt = p => Number.isInteger(p) && p >= 1 && p <= RU.MARKET_MAX ? `Pinning costs ${RU.marketFee(p)} gold. Sold, you get ${p - RU.marketTax(p)} gold.` : `Ask 1 to ${RU.MARKET_MAX.toLocaleString('en')} gold.`;
function mkList() {
  const i = MKT.pick, it = bag[i], p = Math.floor(Number(MKT.price)); if (!it || !MKT.pickIt || it.id !== MKT.pickIt.id || !Number.isInteger(p) || p < 1 || p > RU.MARKET_MAX) return;
  const fee = RU.marketFee(p); if (gold < fee) return toast(`Pinning it costs ${fee} gold`);
  gold -= fee; bag[i] = null; MKT.pick = -1; MKT.price = ''; mkAct({ v: 'list', i, p }); SFX.coin(); log(`You pin ${it.name} to the Market Board for ${p} gold (fee ${fee}).`, 'loot'); renderInv(); renderShop();
}
const stash = Array(RU.STASH_N).fill(null); let stashTab = 0;
const stashFit = n => { const o = stash.length; if (n < o) return; stash.length = n; for (let i = o; i < n; i++) stash[i] = null; }; // the chest only grows
function stashBuy() {
  const p = RU.STASH_BUY[(stash.length - RU.STASH_N) / RU.STASH_ADD]; if (p === undefined) return;
  if (gold < p) return toast(`You need ${p - gold} more gold`);
  gold -= p; stashFit(stash.length + RU.STASH_ADD); stashTab = stash.length / RU.STASH_ADD - 1; srvAct({ a: 'stashbuy' }); SFX.coin(); log(`The chest grows to ${stash.length} slots for ${p} gold.`, 'loot'); renderShop(); renderInv(); save();
}
function stashPut(i) { const it = bag[i]; if (!it) return; const k = stash.indexOf(null); if (k < 0) { toast(stash.length < RU.STASH_N + RU.STASH_ADD * RU.STASH_BUY.length ? 'The chest is full: buy more room' : 'The chest is full'); return; } stash[k] = it; bag[i] = null; srvAct({ a: 'put', i }); SFX.clank(); hideTip(); renderShop(); renderInv(); save(); }
function stashTake(k) { const it = stash[k]; if (!it) return; const i = bag.indexOf(null); if (i < 0) { toast('Your bag is full'); return; } bag[i] = it; stash[k] = null; srvAct({ a: 'take', i: k }); SFX.clank(); hideTip(); renderShop(); renderInv(); save(); }
function buy(id) {
  const p = POTS.find(p => p.id === id); if (!p || gold < p.price()) return;
  gold -= p.price(); pots[id]++; srvAct({ a: 'buy', k: id }); SFX.coin(); log(`You buy a ${p.n}.`, 'loot'); renderPots(); renderShop(); renderInv(); save();
}
function buyItem(i) {
  const it = stock[i]; if (!it || gold < priceOf(it)) return;
  const fi = bag.indexOf(null); if (fi < 0) { toast('Your bag is full'); return; }
  gold -= priceOf(it); bag[fi] = it; stock[i] = null; srvAct({ a: 'buyi', i }); SFX.coin(); log(`You buy ${it.name}.`, 'loot'); hideTip(); renderShop(); renderInv(); save();
}
const setPiece = key => { const [sid, slot] = String(key).split(':'), S = RU.CLASS_SETS.find(S => S.id === sid); return S ? RU.classSetPiece(null, S.cls, S.t, slot, 0) : null; };
function buySet(key) {
  const it = setPiece(key), n = talkTo; if (!it || !n || n.shop !== 'cset' || n.cls !== it.cls) return; const price = RU.setPrice(it.t, it.cls, cls);
  if (lvl < it.req) { toast(`You need level ${it.req}`); return; } if (gold < price) return;
  const fi = bag.indexOf(null); if (fi < 0) { toast('Your bag is full'); return; }
  it.id = itemId++; gold -= price; bag[fi] = it; srvAct({ a: 'buyset', k: it.set, s: it.slot }); SFX.coin(); log(`You buy ${it.name}.`, 'loot'); hideTip(); renderShop(); renderInv(); save();
}
// the Reeve: hand in carried embers, buy ember gear (the server checks both: you stand by him, outside the Wild)
function reeveIn() {
  const n = mats.ember || 0; if (!heroMode()) return toast('The Reeve only deals with heroes the realm keeps'); if (!n) return toast('You carry no embers');
  srvAct({ a: 'reeve' }); embers = Math.min(RU.EMBER_MAX, embers + n); delete mats.ember; SFX.coin();
  log(`You hand ${n} Brimstone Ember${n > 1 ? 's' : ''} to the Reeve. Stored: ${embers}.`, 'loot'); renderShop(); renderSkl(); save();
}
function buyEmber(k) {
  const E = RU.EMBER_ITEMS.find(E => E.k === k); if (!E) return; if (!heroMode()) return toast('The Reeve only deals with heroes the realm keeps');
  if (E.cls && E.cls !== cls) return toast(`Only a ${CLASSES[E.cls].n} can use that`);
  if (embers < E.cost) return toast(`You need ${E.cost - embers} more stored embers`);
  const fi = bag.indexOf(null); if (fi < 0) return toast('Your bag is full');
  const it = RU.emberItem(k, lvl, itemId++); embers -= E.cost; bag[fi] = it; srvAct({ a: 'buyember', k }); SFX.coin(); log(`You buy ${it.name} for ${E.cost} embers.`, 'loot'); hideTip(); renderShop(); renderInv(); save();
}
function buyWard() {
  if (!heroMode()) return toast('The Reeve only deals with heroes the realm keeps');
  if (embers < RU.WARD_COST) return toast(`You need ${RU.WARD_COST - embers} more stored embers`);
  embers -= RU.WARD_COST; mats.ward = (mats.ward || 0) + 1; srvAct({ a: 'buyward' }); SFX.coin(); log(`You buy a Wardstone for ${RU.WARD_COST} embers.`, 'loot'); renderShop(); renderSkl(); save();
}
function questAct(a) {
  srvAct({ a: 'q', v: a });
  if (a === 'accept') { Object.assign(quest, quest.offer, { state: 'active', have: 0, offer: null }); log(`Bounty accepted: slay ${quest.need} ${KINDS[quest.kind].plural}.`, 'sys'); SFX.talk(); }
  if (a === 'drop') { quest.state = 'none'; quest.offer = null; log('Bounty abandoned.', 'sys'); }
  if (a === 'turnin') {
    gold += quest.gold; quest.done++; quest.state = 'none'; quest.offer = null; SFX.loot(2);
    log(`Bounty complete: +${quest.gold} gold, +${quest.xp} XP.`, 'loot'); toast(`Bounty paid: ${quest.gold} gold`);
    const rar = RU.bountyItem(R); if (rar > 0 && !heroMode()) spawnDrop(player.x, player.z, rar, 0, makeItem(rar, lvl));
    gainXp(quest.xp);
  }
  renderShop(); renderQuest(); save();
}
function questKill(e) {
  const S0 = STORY[story.i];
  if (S0 && story.state === 'active' && (e.kind === S0.kind || (S0.kind === 'elite' && e.elite !== undefined))) { story.have++; renderQuest(); if (story.have >= S0.need) { story.state = 'done'; toast(`${S0.t}: return to Storyteller Sophia`); log(`Story: return to Storyteller Sophia in Millbrook.`, 'sys'); SFX.level(); } }
  for (const T of Object.values(tq)) if (T.s === 'active' && T.kind === e.kind) { T.have++; if (T.have >= T.need) { T.s = 'done'; toast('Task complete! Return for your reward'); log('Task complete: return to whoever gave it to you for your reward.', 'sys'); SFX.level(); } renderQuest(); }
  if (quest.state !== 'active' || e.kind !== quest.kind) return;
  quest.have++; renderQuest();
  if (quest.have >= quest.need) { quest.state = 'done'; toast('Bounty complete! Return to Sheriff Thomas'); log('Bounty complete. Return to Sheriff Thomas in Millbrook.', 'sys'); SFX.level(); }
}
function renderQuest() {
  const el = $('#quest');
  const S0 = STORY[story.i]; let h = '';
  if (S0 && story.state !== 'none') h += `<div class="qh">STORY · ${S0.t}</div>` + (story.state === 'active' ? `<div>${S0.need > 1 ? KN(S0.kind).plural : KN(S0.kind).name} <b>${story.have} / ${S0.need}</b></div><div class="qw">${WHERE[S0.kind]}</div>` : `<div class="qd">Return to Storyteller Sophia in Millbrook</div>`);
  if (quest.state !== 'none') h += `<div class="qh">BOUNTY · Sheriff Thomas</div>` + (quest.state === 'active' ? `<div>${KINDS[quest.kind].plural} <b>${quest.have} / ${quest.need}</b></div><div class="qw">${WHERE[quest.kind]}</div><div class="qf" id="qfit">${fitLine(quest.kind, true)}</div>` : `<div class="qd">Complete! Return to Sheriff Thomas in Millbrook</div>`);
  for (const [k, T] of Object.entries(tq)) if (T.s === 'active' || T.s === 'done') { const K = KINDS[T.kind], [a, id] = k.split(':'), N = a === AREA && NPCS.find(n => n.tid === +id); if (K) h += `<div class="qh">TASK${N && N.quest ? ' · ' + N.quest.t : ''}</div>` + (T.s === 'active' ? `<div>${K.plural} <b>${T.have} / ${T.need}</b></div>` : `<div class="qd">Complete! Return to ${N ? N.name : 'whoever gave it to you (another area)'}</div>`); }
  el.style.display = h ? 'block' : 'none'; el.innerHTML = h;
}

// save to this browser
let hasChar = false;
const cleanName = t => String(t || '').replace(/[^A-Za-z0-9 '\-\u00C0-\u017F]/g, '').trim().slice(0, 14);
const saveData = () => ({ name: player.name, cls, story, tq, tut, stash, stashN: stash.length, lvl, xp, gold, kills, bag, gear, itemId, pots, tal, sk, mats, buffs, embers, roads, dmgv: 1, forgev: 1, quest: { ...quest, offer: null }, x: player.x, z: player.z, ar: saveArea, portal: portal && { x: portal.x, z: portal.z, ar: portal.ar } });
function save(now_) {
  try { localStorage.setItem('pg.save2', JSON.stringify(saveData())); } catch (e) {}
  if (now_ && heroMode()) { save.keepT = 0; }
  if (heroMode()) { if (Date.now() - (save.keepT || 0) > 10000) { save.keepT = Date.now(); srvAct({ a: 'keep', x: +player.x.toFixed(1), z: +player.z.toFixed(1), ar: saveArea, tut, portal: portal && { x: portal.x, z: portal.z, ar: portal.ar } }); } }
  else if (SRV && !noCloud() && hasCharOK() && Date.now() - (save.cloudT || 0) > 30000) { save.cloudT = Date.now(); cloudSave(); }
}
// the game server (when there is one) keeps a copy of your character under a secret code
const SRV = (new URLSearchParams(location.search).get('srv') || window.PG_SERVER || '').replace(/\/$/, '');
// a developer's key: opened once with ?dev=<key> it stays in this browser (?dev=off forgets it); only the server knows whether it is one
const DEVKEY = (() => { try { const q = new URLSearchParams(location.search), k = q.get('dev'); if (k !== null) { if (/^[A-Za-z0-9_-]{16,64}$/.test(k)) localStorage.setItem('pg.dev', k); else localStorage.removeItem('pg.dev'); q.delete('dev'); history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash); } return localStorage.getItem('pg.dev') || ''; } catch (e) { return ''; } })();
let tut = 0;
const hasCharOK = () => lvl > 1 || kills > 0 || tut > 0;
async function cloudToken() {
  const t = localStorage.getItem('pg.token'); if (t) return t;
  // one request at a time, so two saves at once can't make two codes
  return cloudToken.p ||= fetch(SRV + '/token').then(r => r.json()).then(d => { localStorage.setItem('pg.token', d.token); return d.token; }).finally(() => { cloudToken.p = null; });
}
const noCloud = () => { try { return localStorage.getItem('pg.nocloud') === '1'; } catch (e) { return false; } };
// remove the server copy and stop saving there (the hero in this browser stays)
async function cloudDelete() {
  const t = localStorage.getItem('pg.token'); if (!t) { localStorage.setItem('pg.nocloud', '1'); return setCloud('Nothing on the server. The server copy is off.'); }
  try { const r = await fetch(`${SRV}/save/${t}`, { method: 'DELETE' }); if (!r.ok && r.status !== 404) throw 0;
    localStorage.removeItem('pg.token'); localStorage.setItem('pg.nocloud', '1'); toggleSet(true); setCloud('Deleted from the server. Your hero is now only in this browser.');
  } catch (e) { setCloud('Could not reach the server. Nothing was deleted; try again later.'); }
}
async function cloudSave() {
  try { const t = await cloudToken(); await fetch(`${SRV}/save/${t}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(saveData()) }); setCloud(`Saved to the server · ${new Date().toLocaleTimeString().slice(0, 5)}`); } catch (e) { setCloud('Could not reach the server'); }
}
async function cloudLoad(code) {
  code = String(code || '').trim().toLowerCase();
  if (!/^[a-z0-9]{16,40}$/.test(code)) return setCloud('That code does not look right');
  try { const r = await fetch(`${SRV}/save/${code}`); if (!r.ok) return setCloud('No character found for that code'); const d = await r.json();
    localStorage.setItem('pg.save2', JSON.stringify(d)); localStorage.setItem('pg.token', code); localStorage.removeItem('pg.nocloud'); sessionStorage.setItem('pg.go', '1'); location.reload();
  } catch (e) { setCloud('Could not reach the server'); }
}
const setCloud = t => { const el = document.querySelector('#set .cloudst') || document.querySelector('#st-cloudst'); if (el) el.textContent = t; };
function load() {
  try { const d = JSON.parse(localStorage.getItem('pg.save2')); if (!d) return false;
    player.name = cleanName(d.name) || 'Wat'; cls = CLASSES[d.cls] ? d.cls : 'turf';
    if (d.fresh) return false;
    if (d.story) Object.assign(story, d.story); setTq(d.tq); stashFit(RU.stashSize(d.stashN)); if (Array.isArray(d.stash)) d.stash.forEach((it, i) => { if (i < stash.length) stash[i] = RU.renameItem(it); }); tut = d.tut ?? 9;
    lvl = d.lvl; xp = Math.max(0, Math.min(+d.xp || 0, RU.xpNeed(d.lvl) - 1)); gold = d.gold; kills = d.kills; itemId = d.itemId || 1; d.bag.forEach((it, i) => bag[i] = RU.renameItem(it)); for (const k in d.gear || {}) gear[k] = RU.renameItem(d.gear[k]); Object.assign(pots, d.pots); Object.assign(tal, d.tal); Object.assign(quest, d.quest); setBuffs(d.buffs); setNums(sk, d.sk, RU.SKILL_IDS, RU.SKILL_XP_MAX); setNums(mats, d.mats, RU.MAT_IDS, RU.MAT_MAX); embers = clamp(d.embers | 0, 0, RU.EMBER_MAX);
    if (Number.isFinite(d.x) && Math.max(Math.abs(d.x), Math.abs(d.z)) < EDGE) { const f = freeSpot(d.x, d.z); player.x = f.x; player.z = f.z; }
    if (d.dmgv !== 1) { const H = { bag, stash, gear }; RU.migrateHero(H); } // a save from before rules 18: damage stats drop to the new curve, once (the next save says dmgv: 1)
    if (d.forgev !== 1) RU.forgeMigrate({ bag, stash, gear }); // a save from before the Forge: class-set +1/+2/+3 become +2/+3/+5, once (the next save says forgev: 1)
    roads = cleanRoads(d.roads); roadsShow();
    hasChar = true;
    if (d.portal) portal = makePortal(d.portal.x, d.portal.z, typeof d.portal.ar === 'string' && AREA_RE.test(d.portal.ar) ? d.portal.ar : '0_0');
    return true;
  } catch (e) { return false; }
}

resize(); addEventListener('resize', resize);

// ---------- telegraphs / rings ----------
const rings = [];
// a flat ground mark follows the ground (a crater floor is a bowl): each vertex at the height under it, relative to the centre
function drape(g, x, z) { const gy = (x, z) => inDun(x) ? 0 : Math.max(heightAt(x, z), WL), P = g.attributes.position, y0 = gy(x, z); for (let i = 0; i < P.count; i++) P.setY(i, gy(x + P.getX(i), z + P.getZ(i)) - y0); P.needsUpdate = true; return g; }
function ring(x, z, r, color, dur, grow) {
  const geo = new THREE.RingGeometry(r * .92, r, 64).rotateX(-Math.PI / 2); if (!grow) drape(geo, x, z); /* a growing ring scales, so it stays flat */
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .9, side: THREE.DoubleSide, depthWrite: false }));
  m.position.set(x, heightAt(x, z) + .08, z); scene.add(m);
  rings.push({ m, t: 0, dur, grow: grow || 0, r });
}
const bolts = [];
// a thrown knife: one shared blade + grip, spun end over end while it flies (Poacher's shots)
const FLYKNIFE = (() => { const g = new THREE.Group(), bl = new THREE.Mesh(new THREE.BoxGeometry(.06, .3, .014), new THREE.MeshLambertMaterial({ color: 0xc8ccd0 })), gr = new THREE.Mesh(new THREE.CylinderGeometry(.025, .025, .14, 5), new THREE.MeshLambertMaterial({ color: 0x3a2a1c }));
  bl.position.y = .15; gr.position.y = -.07; g.add(bl, gr); return g; })();
function knifeMesh(b) { const m = FLYKNIFE.clone(); m.position.set(b.x, b.y, b.z); m.rotation.order = 'YXZ'; m.rotation.y = Math.atan2(b.vx, b.vz); scene.add(m); b.m = m; return b; }
const eshots = [];
const hotShot = src => Object.values(KINDS).some(K => K.bolt === 'fire' && (aName(K.name) === src || src.endsWith(' the ' + K.name))); /* a Flamecaller's fire (by the shooter's name, so the server's shots look the same; an elite is "<name> the Cult Flamecaller") */
function aName(n) { return (/^[aeiou]/i.test(n) ? 'an ' : 'a ') + n; }   // 'a Wolf-Man', 'an Outlaw Poacher'
function eshot(e, dx, dz) { const b = { x: e.x + dx * .6, y: 1.5, z: e.z + dz * .6, vx: dx * 7, vz: dz * 7, t: 0, dmg: ri(e.dmg[0], e.dmg[1]), src: aName(e.name), lv: e.lv }; eshots.push(b); SFX.wail(); netPub({ t: 'sh', x: +b.x.toFixed(1), z: +b.z.toFixed(1), vx: +b.vx.toFixed(2), vz: +b.vz.toFixed(2), d: b.dmg, s: b.src, lv: b.lv }); }
function updateEshots(dt) {
  updateFires(dt); updateMoves(dt);
  for (let i = eshots.length - 1; i >= 0; i--) {
    const b = eshots[i]; b.t += dt; b.x += b.vx * dt; b.z += b.vz * dt;
    const col = (b.hot ??= hotShot(b.src)) ? [1, .5, .15] : [1, .92, .8];
    emit(b.x, b.y, b.z, { n: 3, color: col, size: b.hot ? 16 : 13, life: .35, speed: .5 });
    if (Math.hypot(b.x - player.x, b.z - player.z) < .75 && !player.dead) { hurtPlayer(b.dmg, b.src, b.lv); emit(b.x, b.y, b.z, { n: 30, color: col, size: 12, life: .5, speed: 3 }); eshots.splice(i, 1); continue; }
    if (b.t > 2.6 || wallAt(b.x, b.z)) eshots.splice(i, 1);
  }
}
let boomT = 0; const boomP = new THREE.Vector3();

// ---------- HUD ----------
function frameHTML(name, hp, maxHp, mp, maxMp, lv, xpf, cl = '') {
  const bar = (v, m, c) => `<div class="bar ${c}"><i style="width:${clamp(v / m, 0, 1) * 100}%"></i></div>`;
  const lw = cl === 'me' && hp > 0 && hp < maxHp * .3 ? (.55 + .45 * Math.sin(performance.now() / 160)).toFixed(2) : 0; // low life: the frame pulses red
  return `<div class="pf box ${cl}"${lw ? ` style="border-color:rgba(208,74,58,${lw});box-shadow:0 0 10px rgba(208,74,58,${(lw * .7).toFixed(2)})"` : ''}><div class="nm">${name}</div><div class="row"><span>HP</span>${bar(hp, maxHp, '')}<b>${Math.ceil(hp)}/${maxHp}</b></div>${maxMp ? `<div class="row"><span>MP</span>${bar(mp, maxMp, 'mp')}<b>${Math.floor(mp)}/${maxMp}</b></div>` : ''}${lv ? `<div class="row"><span>LV</span>${lv}</div>` : ''}${xpf !== undefined ? `<div class="xpl"><i style="width:${clamp(xpf, 0, 1) * 100}%"></i></div>` : ''}</div>`;
}
// the whole polder painted once into a canvas; the minimap and world map cut from it
const MAPC = document.createElement('canvas'); MAPC.width = MAPC.height = SIZE * 2;
{
  const mx = MAPC.getContext('2d'), im = mx.createImageData(SIZE * 2, SIZE * 2);
  for (let py = 0; py < SIZE * 2; py++) for (let px = 0; px < SIZE * 2; px++) {
    const x = px / 2 - HALF, z = py / 2 - HALF, k = gi(Math.round(x), Math.round(z)), r = Math.hypot(x, z), tn = TINT(x, z, r), v = .8 + hash2(px * .7, py * .3) * .3;
    let c = tn < .5 ? [14, 22 + 6 * (1 - tn * 2), 13 + 8 * tn * 2] : [14 + 14 * (tn * 2 - 1), 20, 21 - 9 * (tn * 2 - 1)];
    if (Math.max(Math.abs(x), Math.abs(z)) > EDGE) c = [32, 34, 26];
    if (ATILE ? PLAZA(x, z) > .5 : r < 13) c = [44, 42, 38];
    if (RD[k] < 1.8) c = [70, 66, 54];
    if (WET[k] > .3) c = [16, 34, 56];
    const i = (py * SIZE * 2 + px) * 4; im.data[i] = c[0] * v; im.data[i + 1] = c[1] * v; im.data[i + 2] = c[2] * v; im.data[i + 3] = 255;
  }
  mx.putImageData(im, 0, 0);
  mx.fillStyle = '#5a5850'; for (const b of blockers) { if (b.r === undefined) continue; /* boxes come later and paint themselves (mapBox) */ mx.beginPath(); mx.arc((b.x + HALF) * 2, (b.z + HALF) * 2, Math.max(1.2, b.r * 1.6), 0, 7); mx.fill(); }
}
const mmc = $('#mm canvas'), mmx = mmc.getContext('2d'), MMS = 3.2; // minimap: canvas pixels per metre
function mapMarks(ctx, tx, tz, sc) {
  if (quest.state === 'active') { ctx.strokeStyle = '#ffd84a'; ctx.lineWidth = 2; for (const c of CAMPS) if (fits(c, quest.kind)) { ctx.beginPath(); ctx.arc(tx(c.x), tz(c.z), sc ? 7 : 9, 0, 7); ctx.stroke(); } } /* bounty camps that suit you */
  for (const e of enemies) { if (e.dead) continue; ctx.fillStyle = e.ghost ? '#9fd0ff' : e.big ? '#e8c060' : '#d05050'; ctx.fillRect(tx(e.x) - 2, tz(e.z) - 2, 4, 4); }
  for (const P of NET.peers.values()) { ctx.fillStyle = NET.pid && P.pid === NET.pid ? '#8fe08f' : '#6ad0ff'; ctx.beginPath(); ctx.arc(tx(P.x), tz(P.z), 3, 0, 7); ctx.fill(); }
  for (const n of NPCS) { ctx.fillStyle = '#ffd84a'; ctx.beginPath(); ctx.arc(tx(n.x), tz(n.z), 3, 0, 7); ctx.fill(); }
  if (portal) for (const [x, z] of [portal.a && [portal.x, portal.z], portal.b && [4, 6.5]].filter(Boolean)) { ctx.strokeStyle = '#7ab8ff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(tx(x), tz(z), 4, 0, 7); ctx.stroke(); }
  if (moveTarget) { ctx.strokeStyle = '#ffd84a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(tx(moveTarget.x), tz(moveTarget.z), 4, 0, 7); ctx.stroke(); } // where you walk to
  ctx.save(); ctx.translate(tx(player.x), tz(player.z)); ctx.rotate(-player.face + Math.PI); ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(4, 4); ctx.lineTo(-4, 4); ctx.fill(); ctx.restore();
}
function minimap() {
  const Wm = mmc.width, Hm = mmc.height, S2 = MMS;
  mmx.fillStyle = '#050607'; mmx.fillRect(0, 0, Wm, Hm);
  if (envDun) { const DD = dunOf(player.x), T = DD.T; mmx.fillStyle = '#3e3a32'; DD.map.forEach((row, j) => [...row].forEach((c, i) => { if (c === '#') return; mmx.fillRect(Wm / 2 + (DD.x0 + i * T - player.x) * S2, Hm / 2 + (DD.z0 + j * T - player.z) * S2, T * S2 + 1, T * S2 + 1); })); mmx.fillStyle = '#6aa8ff'; mmx.fillRect(Wm / 2 + (DD.exit.x - player.x) * S2 - 3, Hm / 2 + (DD.exit.z - player.z) * S2 - 3, 6, 6); }
  else mmx.drawImage(MAPC, (player.x - Wm / 2 / S2 + HALF) * 2, (player.z - Hm / 2 / S2 + HALF) * 2, Wm / S2 * 2, Hm / S2 * 2, 0, 0, Wm, Hm);
  mapMarks(mmx, x => Wm / 2 + (x - player.x) * S2, z => Hm / 2 + (z - player.z) * S2);
}
const wmc = $('#wmap canvas'), wmx = wmc.getContext('2d');
function worldMap() {
  const N = wmc.width, sc = N / SIZE, tx = x => (x + HALF) * sc, tz = z => (z + HALF) * sc;
  wmx.drawImage(MAPC, 0, 0, N, N);
  wmx.strokeStyle = 'rgba(255,255,255,.12)'; wmx.setLineDash([4, 6]); for (const Z of ATILE ? [] : ZONES.slice(0, 3)) { wmx.beginPath(); wmx.arc(tx(0), tz(0), Z.r1 * sc, 0, 7); wmx.stroke(); } wmx.setLineDash([]);
  wmx.font = 'bold 13px "DejaVu Sans Mono", monospace'; wmx.textAlign = 'center';
  const lab = (t, x, z, c) => { wmx.fillStyle = '#000'; wmx.fillText(t, tx(x) + 1, tz(z) + 1); wmx.fillStyle = c; wmx.fillText(t, tx(x), tz(z)); };
  if (ATILE) { lab(ATILE.name.toUpperCase(), 0, -HALF + 30, '#ffd84a'); for (const m of ATILE.marks || []) if (!/later/.test(m.n) && !(TDUN && m.n.startsWith(TDUN.n))) lab(m.n, m.x, m.z - 4, '#c8e0a0'); if (TDUN) lab('▼ ' + TDUN.n.toUpperCase(), ENT.x, ENT.z - 5, '#c8a0ff'); }
  for (const G of GATES) { const ew = Math.abs(G.x) > Math.abs(G.z), n = G.n.toUpperCase(), t = ew ? (G.x < 0 ? '‹ ' + n : n + ' ›') : (G.z < 0 ? '▴ ' + n : '▾ ' + n);
    const tl = !!G.bar && !RU.roadOpen(roads, G.to); lab(tl ? `${t} (toll ${RU.roadCost(G.to)}g)` : G.open ? t : t + ' (closed)', ew ? G.x - Math.sign(G.x) * (tl ? 34 : 16) : G.x, ew ? G.z + (tl ? 7 : -4) : G.z - Math.sign(G.z) * 10, tl ? '#e8904a' : G.open ? '#ffcf7a' : '#8a8070'); }
  if (!ATILE) lab('MILLBROOK', 0, -6, '#ffd84a'), lab('GREENMEAD', 0, 52, '#9fd08a'); !ATILE && lab('FENWOOD', 0, 100, '#9fc8e8'); !ATILE && lab('BARROWHILL', 0, 150, '#e8b880'); !ATILE && lab("☠ THE HERALD'S RUINS", ARENA.x, ARENA.z - 20, '#ff8a6a'); if (!ATILE) { lab('▼ THE UNDERCROFT', ENT.x, ENT.z - 5, '#c8a0ff'); lab('▼ SUNKEN CHAPEL', ENT2.x, ENT2.z - 5, '#9fd0ff'); }
  for (const c of CAMPS) if (!c.boss) { wmx.fillStyle = 'rgba(200,80,70,.55)'; wmx.fillRect(tx(c.x) - 1.5, tz(c.z) - 1.5, 3, 3); }
  mapMarks(wmx, tx, tz, sc);
}
function toggleMap(force) { const el = $('#wmap'), on = force ?? el.style.display !== 'flex'; closePanels(on ? 'map' : null); el.style.display = on ? 'flex' : 'none'; if (on) worldMap(); }
const pLabel = document.createElement('div'); pLabel.className = 'lbl me'; $('#labels').appendChild(pLabel);
const meBub = document.createElement('div'); meBub.className = 'lbl'; meBub.innerHTML = ''; meBub.classList.add('mebub'); $('#labels').appendChild(meBub);
let kills = 0, toastT = 0, xp = 0, lvl = 1;
const MAXLV = RU.MAXLV;
const xpNeed = () => RU.xpNeed(lvl);
function log(msg, cls) { const el = document.createElement('div'); el.textContent = msg; if (cls) el.className = cls; const L = $('#log'); L.appendChild(el); trimLog(L, /\btrade\b/.test(cls || ''), 12); if (/\b(chat|party)\b/.test(cls || '') && !/\btrade\b/.test(cls)) chNew('g'); }
// the chat has two tabs: General (everything) and Trade (offers only); each keeps its own last lines
function trimLog(L, tr, max) { const a = [...L.children].filter(e => e.classList.contains('trade') === tr); for (let k = 0; k < a.length - (tr ? 20 : max); k++) a[k].remove(); }
const chOn = () => $('#chat').classList.contains('tt') ? 't' : 'g';
function chNew(ch) { if (chOn() !== ch) { const b = document.querySelector(`#chat .tabs b[data-ch="${ch}"]`); if (b) b.classList.add('new'); } }
function chTab(ch) {
  const C = $('#chat'); C.classList.toggle('tt', ch === 't');
  for (const b of C.querySelectorAll('.tabs b[data-ch]')) { b.classList.toggle('on', b.dataset.ch === ch); if (b.dataset.ch === ch) b.classList.remove('new'); }
  $('#chat .say span').textContent = ch === 't' ? 'Offer:' : 'Say:';
  $('#say').placeholder = ch === 't' ? (TOUCH() ? 'tap to write an offer' : 'Enter: offer · shift-click an item: link it') : TOUCH() ? 'tap to chat' : 'press Enter to chat';
}
function gainXp(n) {
  if (lvl >= MAXLV) return; xp += n;
  while (xp >= xpNeed() && lvl < MAXLV) { xp -= xpNeed(); lvl++; toast(`Level up! You are now level ${lvl} · ${TOUCH() ? '☰ then ✦' : K('tal')}: spend your talent point`); SFX.level(); buzz([30, 30, 30]); log(`You reached level ${lvl}. You gain a talent point (${TOUCH() ? '☰ then ✦' : K('tal')}).`, 'sys'); recalc(); player.hp = player.maxHp; player.mp = player.maxMp; renderInv(); renderTal(); ring(player.x, player.z, .5, 0xffd84a, .8, 6); emit(player.x, 1, player.z, { n: 120, color: [1, .85, .4], size: 16, life: 1.2, speed: 3, vy: 2 }); }
  save();
}
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 2600); }
let zoneI = -1, zoneT = 0;
// the Wild Marches: a "Wild N" badge on the minimap, and a word when you come in (once a visit: walking on to the next wild tile says nothing)
function wildTick() {
  const w = RU.wildAt(AREA, player.x), el = $('#wildb');
  if (el && w !== wildTick.w) { el.textContent = w ? `Wild ${w}` : ''; el.style.display = w ? 'block' : 'none'; }
  wildTick.w = w;
  if (wildTick.told || document.body.classList.contains('menu')) return;
  wildTick.told = 1; let seen = null; try { seen = sessionStorage.getItem('pg.wild'); if (w) sessionStorage.setItem('pg.wild', '1'); else sessionStorage.removeItem('pg.wild'); } catch (e) {}
  if (w && seen !== '1') { const t = `The Wild Marches · Wild ${w}: monsters here drop Brimstone Embers. Hand them to the Reeve at the gate.`; toast(t); log(t, 'sys'); }
}
function banner(t, sub) { const el = $('#zone'); el.innerHTML = `${t}<small>${sub}</small>`; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
function zoneBanner(i) { SFX.zone(i); const Z = zoneInfo(i), el = $('#zone'); el.innerHTML = `${Z.n}<small>${Z.sub}</small>`; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); log(`You enter ${Z.n}.`, 'sys'); }
const v3 = new THREE.Vector3();
function project(x, y, z) { v3.set(x, y, z).project(camera); return { x: (v3.x + 1) / 2 * W, y: (1 - v3.y) / 2 * H, vis: v3.z < 1 }; }
const dmgs = [];
function dmgText(x, y, z, txt, col, big) { const el = document.createElement('div'); el.className = 'dmg' + (big ? ' crit' : ''); el.textContent = txt; el.style.color = col || '#fff'; $('#labels').appendChild(el); dmgs.push({ el, x, y, z, t: 0, dx: (R() - .5) * 1.2, big }); }
// a monster's level colour warns before a fight: orange at 2 levels above you, red at 3 or more; grey far below you
const lvCol = l => l - lvl >= 3 ? '#ff4a3a' : l - lvl >= 2 ? '#ff9a3a' : lvl - l >= 5 ? '#8a8a8a' : '#e8e8e8';

// ---------- sound: everything synthesized with WebAudio, no sound files ----------
const SFX = (() => {
  let ac = null, master = null, noiseBuf = null, muted = false, last = {}, mus = null, vol = .55, mvol = .5, musicOn = true;
  try { muted = localStorage.getItem('pg.mute') === '1'; vol = +(localStorage.getItem('pg.vol') ?? .55); mvol = +(localStorage.getItem('pg.mvol') ?? .5); } catch (e) {}
  function init() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    ac = new AC(); master = ac.createGain(); master.gain.value = muted ? 0 : vol;
    const comp = ac.createDynamicsCompressor(); master.connect(comp); comp.connect(ac.destination);
    mus = ac.createGain(); mus.gain.value = mvol * .9; mus.connect(master);
    noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    ambience();
  }
  const env = (g, t, a, peak, dec) => { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec); };
  function tone(type, f0, f1, dur, vol, at = 0, dest = master) {
    if (!ac || muted) return;
    const t = ac.currentTime + at, o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    env(g, t, .005, vol, dur); o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + .05);
  }
  function noise(fType, f0, f1, q, dur, vol, at = 0, dest = master) {
    if (!ac || muted) return;
    const t = ac.currentTime + at, n = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    n.buffer = noiseBuf; n.playbackRate.value = .7 + Math.random() * .6; f.type = fType; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    env(g, t, .006, vol, dur); n.connect(f); f.connect(g); g.connect(dest); n.start(t, Math.random() * .5); n.stop(t + dur + .05);
  }
  function ambience() {
    // low wind over the polder + a distant drone
    const n = ac.createBufferSource(); n.buffer = noiseBuf; n.loop = true;
    const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 380; const g = ac.createGain(); g.gain.value = .05;
    const lfo = ac.createOscillator(), lg = ac.createGain(); lfo.frequency.value = .08; lg.gain.value = 180; lfo.connect(lg); lg.connect(f.frequency); lfo.start();
    n.connect(f); f.connect(g); g.connect(master); n.start();
    const o = ac.createOscillator(), og = ac.createGain(); o.type = 'sine'; o.frequency.value = 55; og.gain.value = .025; o.connect(og); og.connect(master); o.start();
    drone = o; setZone(zoneWant);
    // the score: slow pad chords and a sparse bell melody in A minor, moodier in the crypt
    const rev = ac.createConvolver(), ir = ac.createBuffer(2, ac.sampleRate * 2.5, ac.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const dd = ir.getChannelData(ch); for (let i = 0; i < dd.length; i++) dd[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / dd.length, 3); }
    rev.buffer = ir; const wet = ac.createGain(); wet.gain.value = .5; rev.connect(wet); wet.connect(mus);
    const CH = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]], DCH = [[45, 48, 52], [44, 48, 51]], PENT = [0, 3, 5, 7, 10, 12, 15];
    const mf = m => 440 * Math.pow(2, (m - 69) / 12);
    let bar = 0, mel = 2;
    const pad = (notes, t, len, dark) => notes.forEach(n => [-6, 6].forEach(det => {
      const o = ac.createOscillator(), f = ac.createBiquadFilter(), g = ac.createGain(); o.type = 'sawtooth'; o.frequency.value = mf(n - 12); o.detune.value = det;
      f.type = 'lowpass'; f.frequency.value = dark ? 380 : 650; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(.022, t + len * .35); g.gain.linearRampToValueAtTime(0.0001, t + len);
      o.connect(f); f.connect(g); g.connect(mus); g.connect(rev); o.start(t); o.stop(t + len + .1);
    }));
    const bell = (n, t) => { const o = ac.createOscillator(), o2 = ac.createOscillator(), g = ac.createGain(); o.type = 'sine'; o2.type = 'sine'; o.frequency.value = mf(n); o2.frequency.value = mf(n) * 2.76; env(g, t, .01, .045, 2.4); o.connect(g); o2.connect(g); g.connect(rev); g.connect(mus); o.start(t); o2.start(t); o.stop(t + 2.6); o2.stop(t + 2.6); };
    const step = () => {
      if (!musicOn || muted || mvol <= 0) return;
      const t = ac.currentTime + .1, dark = zoneWant >= 5, len = dark ? 10 : 8, chord = dark ? DCH[bar % 2] : CH[bar % 4]; bar++;
      pad(chord, t, len + 1, dark);
      const notes = dark ? 2 : 3 + Math.floor(Math.random() * 3);
      for (let k = 0; k < notes; k++) if (Math.random() < .8) { mel = Math.max(0, Math.min(PENT.length - 1, mel + Math.floor(Math.random() * 3) - 1)); bell((dark ? 57 : 69) + PENT[mel], t + k * len / notes + Math.random() * .3); }
    };
    step(); setInterval(step, 8000);
  }
  let drone = null, zoneWant = 0;
  function setZone(i) { zoneWant = i; if (drone) drone.frequency.setTargetAtTime([65.4, 55, 49, 41.2, 36.7, 32.7, 30.9][i] || 55, ac.currentTime, 2.5); }
  const ok = (k, gap) => { if (!ac || muted) return false; const t = performance.now(); if (last[k] && t - last[k] < gap) return false; last[k] = t; return true; };
  return {
    init,
    setVol(v) { vol = v; if (master && !muted) master.gain.value = v; try { localStorage.setItem('pg.vol', v); } catch (e) {} },
    setMusic(v) { mvol = v; if (mus) mus.gain.value = v * .9; try { localStorage.setItem('pg.mvol', v); } catch (e) {} },
    get vol() { return vol; }, get mvol() { return mvol; },
    toggle() { muted = !muted; if (master) master.gain.value = muted ? 0 : vol; try { localStorage.setItem('pg.mute', muted ? '1' : '0'); } catch (e) {} return muted; },
    get muted() { return muted; },
    swing() { if (ok('sw', 60)) noise('bandpass', 900, 2600, 1.2, .16, .25); },
    punch() { if (ok('sw', 60)) noise('bandpass', 700, 1500, 1.4, .09, .18); },
    hit(crit) { if (!ok('hit', 25)) return; tone('sine', crit ? 150 : 120, 45, .14, .6); noise('lowpass', 1800, 300, .7, .08, .35); if (crit) tone('square', 900, 1400, .08, .08, .01); },
    fire() { if (ok('fi', 50)) { noise('bandpass', 400, 1600, .8, .28, .3); tone('sawtooth', 220, 440, .2, .05); } },
    boom() { if (ok('bo', 40)) { noise('lowpass', 1400, 90, .6, .5, .55); tone('sine', 90, 35, .4, .5); } },
    sweep() { noise('bandpass', 300, 2000, .7, .3, .35); tone('triangle', 160, 60, .3, .3); },
    hurt() { if (ok('hu', 80)) { tone('sawtooth', 140, 70, .18, .18); noise('lowpass', 900, 200, .7, .12, .3); } },
    slam() { tone('sine', 70, 25, .9, .9); noise('lowpass', 600, 40, .5, .9, .7); },
    die(kind) { if (!ok('die' + kind, 40)) return; if (kind === 'ghost') { tone('sine', 900, 1800, .5, .12); tone('sine', 600, 1200, .6, .08, .05); } else { noise('lowpass', 800, 100, .6, .45, .4); tone('sine', 110, 40, .4, .3); } },
    orb() { if (ok('orb', 35)) tone('sine', 880 + Math.random() * 300, 1500, .09, .06); },
    loot(rar) { const base = [520, 660, 780, 990, 1170][Math.min(Math.max(rar | 0, 0), 4)]; [0, .07, .14, .21].slice(0, rar + 2).forEach((d, i) => tone('triangle', base * [1, 1.25, 1.5, 2][i], base * [1, 1.25, 1.5, 2][i], .25, .1, d)); },
    pickup() { tone('square', 660, 990, .08, .05); tone('square', 990, 1320, .08, .04, .06); },
    roar() { if (!ok('roar', 20000)) return; noise('bandpass', 520, 170, 2.2, 1.7, .11); tone('sawtooth', 150, 62, 1.6, .045); tone('square', 96, 52, 1.3, .025, .1); noise('lowpass', 300, 80, .6, 1.2, .06, .35); },
    dodge() { noise('highpass', 3000, 900, .8, .2, .2); },
    level() { [523, 659, 784, 1046].forEach((f, i) => tone('triangle', f, f, .35, .12, i * .09)); },
    rise() { if (ok('ri', 300)) noise('lowpass', 200, 700, 1, .7, .12); },
    zone: setZone,
    note() { if (!ok('no', 700)) return; const sc = [523, 587, 659, 784, 880, 1046]; const f = sc[Math.floor(Math.random() * sc.length)]; tone('triangle', f, f, 1.6, .025); },
    drip() { if (ok('dr', 400)) tone('sine', 1400 + Math.random() * 900, 500, .12, .05); },
    shot() { if (ok('sh', 40)) { noise('highpass', 2500, 1200, .9, .1, .2); tone('square', 300, 120, .06, .05); } },
    wail() { if (ok('wa', 150)) { tone('sine', 700, 1100, .5, .06); tone('sine', 740, 1060, .55, .04, .03); } },
    coin() { tone('triangle', 1320, 1320, .06, .07); tone('triangle', 1760, 1760, .12, .06, .05); },
    drink() { noise('bandpass', 600, 1400, 3, .25, .12); tone('sine', 300, 620, .3, .08, .05); },
    channel() { [392, 494, 587].forEach((f, i) => tone('sine', f, f * 1.5, 1.2, .05, i * .1)); },
    portal() { tone('sine', 200, 1600, .6, .15); noise('highpass', 2000, 6000, .7, .5, .12); },
    talk() { tone('triangle', 440, 520, .08, .05); tone('triangle', 520, 600, .08, .04, .07); },
    clank() { if (ok('cl', 200)) { tone('square', 1800, 1500, .05, .04); noise('highpass', 3000, 2000, 2, .12, .1); } },
  };
})();
const buzz = ms => { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) {} };
addEventListener('pointerdown', () => SFX.init(), { once: false, capture: true });
addEventListener('keydown', () => SFX.init(), { capture: true });

// ---------- combat ----------
let shake = 0, hitstop = 0, slowmo = 0, combo = 0, comboT = 0, kick = { x: 0, z: 0 }, fov0 = 38, fovPunch = 0, vign = 0, lastHit = null, lastHitT = -9;
const isCrit = () => R() < .15 + stats.crit / 100;
const inTown = (x, z) => !ATILE && Math.hypot(x, z) < 28;
// a shy beast (the White Hart): grazes near home, bolts from whoever comes close (or hits it), turns back toward home
// when it strays too far, so you can corner it. Returns [speed, dir x, dir z]. The server does the same (world.js).
function fleeStep(e, T, hd) {
  if (T) { e.fleeT = Math.max(e.fleeT || 0, now + 1.5); e.fx = T.x; e.fz = T.z; }
  if (now < (e.fleeT || 0) && e.fx !== undefined) {
    let ax = e.x - e.fx, az = e.z - e.fz; const ad = Math.hypot(ax, az) || 1; ax /= ad; az /= ad;
    if (hd > 16) { const k = Math.min(1, (hd - 16) / 9), hx = (e.hx - e.x) / hd, hz = (e.hz - e.z) / hd; ax += (hx - ax) * k; az += (hz - az) * k; const l = Math.hypot(ax, az) || 1; ax /= l; az /= l; }
    e.face = Math.atan2(ax, az); return [e.speed, ax, az];
  }
  if (now > e.wt) { e.wt = now + 4 + R() * 6; const a = R() * 6.28, r = R() * 9; e.wx = e.hx + Math.cos(a) * r; e.wz = e.hz + Math.sin(a) * r; }
  const wx = e.wx - e.x, wz = e.wz - e.z, wd = Math.hypot(wx, wz);
  if (wd > .3) { e.face = Math.atan2(wx, wz); return [e.speed * .2, wx / wd, wz / wd]; }
  return [0, 0, 0];
}
function punchCam(dx, dz, k) { const l = Math.hypot(dx, dz) || 1; kick.x += dx / l * k; kick.z += dz / l * k; }
function aggro(e) {
  if (e.dead || e.duel || e.state === 'return') return;
  if (e.passive) { e.fleeT = now + 3; e.fx = player.x; e.fz = player.z; return; } // hit: it bolts
  e.state = 'chase';
  if (e.camp) for (const o of e.camp.members) if (!o.dead && !o.passive && o.state === 'idle' && Math.hypot(o.x - e.x, o.z - e.z) < 12) o.state = 'chase';
}
// which kind of hit (rules.js HIT) each source is: the server checks the damage against that kind
const HIT_KEY = { Fist: 'fist', 'Peat Leap': 'leap', Aftershock: 'after', 'Spade Sweep': 'sweep', Earthquake: 'quake', 'Marsh Fire': 'nova', Colourburst: 'bolt', "Will-o'-Wisp": 'wisp', 'Ghost Nova': 'gnova', 'Throwing Knife': 'arrow', 'Bear Trap': 'trap', 'Rain of Blades': 'rain', Thorns: 'thorns', Bleeding: 'bleed', Burning: 'burn' };
function hurtEnemy(e, d, kb, src, brk) {
  if (e.dead) return;
  if (e.duel) return duelHit(e, d, src);
  if (brk && e.wuTimer) { clearTimeout(e.wuTimer); e.wuTimer = null; e.atkT = now - .4; wuEnd(e); if (e.camp && !e.camp.pup && NET.id) netPub({ t: 'ix', c: e.camp.i, j: e.camp.members.indexOf(e) }); } // we run this camp: tell the others
  const crit = isCrit(); if (crit) d = Math.round(d * RU.critMul(rank('gut')));
  d = Math.max(1, Math.round(d * RU.dmgOutMul(e.lv - lvl))); // a monster far above you takes less (rules.js)
  if (e.boss) d = Math.min(d, RU.bossHitCap(e.maxHp)); // and a boss at most BOSS_HIT of its life (the server cuts it there too)
  aggro(e); lastHit = e; lastHitT = now;
  hitstop = Math.max(hitstop, crit ? .09 : .045); shake = Math.max(shake, crit ? .35 : .15);
  combo++; comboT = 2.2; if (combo >= 3) { const c = $('#combo'); c.textContent = combo + ' HIT'; c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop'); }
  e.squash = .18; punchCam(e.x - player.x, e.z - player.z, crit ? .35 : .15); SFX.hit(crit); buzz(crit ? 25 : 12);
  flattenGrass(e.x, e.z, .9);
  log(`${src ? src + ' hits' : 'You hit'} ${e.name} for ${d} damage`, 'dmg-out');
  e.hp -= d; e.flash = .12; e.myHit = now; e.tg = NET.id;
  if (e.camp && e.camp.pup) netPub({ t: 'd', c: e.camp.i, j: e.camp.members.indexOf(e), d, k: src ? HIT_KEY[src] : 'melee', ix: brk ? 1 : undefined }); // a source missing from HIT_KEY is not counted by the server: add it there
  if (stats.leech) player.hp = Math.min(player.maxHp, player.hp + d * stats.leech / 100);
  const big = e.big;
  if (src === 'Colourburst' && (stats.burn || rank('wild'))) e.burn = Math.max(e.burn || 0, (stats.burn ? 3 : 0) + rank('wild')); dmgText(e.x, 2.4 * (big ? e.base * .8 : 1), e.z, crit ? d + '!' : d, crit ? '#ffcf3a' : d > 20 ? '#ffe9a0' : '#fff', crit);
  if (crit) emit(e.x, 1.2, e.z, { n: 30, color: [1, .9, .4], size: 16, life: .45, speed: 6 });
  emit(e.x, 1.1, e.z, { n: 10, color: [.6, .9, .6], size: 14, life: .5, speed: 3 });
  if (kb && !big) { e.kx += kb.x; e.kz += kb.z; }
  if (KINDS[e.kind].summon && e.hp > 0 && !e.camp.pup) for (const th of [.66, .33]) if (e.hp / e.maxHp < th && !e['sum' + th]) { e['sum' + th] = 1; summon(e); }
  if (e.hp <= 0) killEnemy(e);
}
function killEnemy(e) {
  const big = e.big;
    e.dead = .001; const credit = !e.camp || e.myHit > now - 20 || partyNear(e), mine = credit && !heroMode(); if (mine) kills++;
    emit(e.x, 1, e.z, { n: e.boss ? 400 : big ? 260 : 70, color: big ? [1, .8, .4] : [.5, 1, .7], size: 22, life: 1.1, speed: big ? 6 : 4 });
    hitstop = Math.max(hitstop, .07); vign = Math.max(vign, .25);
    if (big && !e.boss) { shake = .9; slowmo = 1.2; vign = .8; }
    if (e.boss) { shake = 1.4; slowmo = 2.5; vign = 1; toast(`${e.name} has fallen!`); log(e.kind === 'king' ? 'The Wyvern Herald has fallen. His master stirs in the Spire…' : e.kind === 'wyvernlord' ? 'The Wyvern Lord has fallen. The Spire goes still, and the beasts have no master.' : `${e.name} has fallen. The crypt goes quiet.`, 'kill'); }
    if (credit) dropOrbs(e.x, e.z, e.boss ? 30 : big ? 14 : 3);
    if (stats.nova && credit) { const ex = e.x, ez = e.z; ring(ex, ez, .4, 0x9fd0ff, .5, 8); for (let k = 0; k < 50; k++) { const a = k / 50 * 6.28; emit(ex, .6, ez, { n: 1, color: [.6, .85, 1], size: 14, life: .5, speed: .1, vx: Math.cos(a) * 8, vz: Math.sin(a) * 8 }); } setTimeout(() => { for (const o of enemies) if (!o.dead && o !== e && Math.hypot(o.x - ex, o.z - ez) < 3.5) hurtEnemy(o, hitRoll('gnova'), null, 'Ghost Nova'); }, 60); }
    SFX.die(e.kind); buzz(big ? [60, 40, 120] : 30);
    if (!e.ghost) addCorpse(e); if (mine) dropLoot(e);
    const gx = RU.killXp(lvl, e.lv, e.xp);
    if (mine) { log(`${e.name} is destroyed. +${gx} XP`, 'kill'); gainXp(gx); questKill(e); }
    const c = e.camp; if (c && c.members.every(m => m.dead)) { c.active = false; c.members = []; c.respawn = now + (c.boss ? 150 : 90); }
}
function summon(k) {
  const K = KINDS[k.kind], kl = k.kind === 'klok', sk = K.summon || 'ghost'; toast(K.call || `${K.name} calls for help!`); SFX.rise(); shake = .5; if (kl) SFX.slam();
  for (let i = 0; i < 3; i++) { let a = R() * 6.28, x = k.x + Math.cos(a) * 5, z = k.z + Math.sin(a) * 5; if (wallAt(x, z)) { x = k.x; z = k.z + 3; } const g = spawnEnemy(sk, x, z, k.lv - (sk === 'ghost' ? 2 : 1), k.camp, true); g.state = 'chase'; k.camp.members.push(g); ring(x, z, 1.2, 0x9fd0ff, .8, 2); }
}
function hurtPlayer(d, src, mlv) {
  if (player.dead) return;
  if (DEV.god && NET.dev) { dmgText(player.x, 2.3, player.z, 'god', '#c8a0ff'); return; } // developers' test tools: nothing hurts
  if (num(mlv, 1000)) d = Math.round(d * RU.dmgInMul(mlv - lvl)); // a monster far above you hits harder (rules.js)
  if (now < player.iframe) { dmgText(player.x, 2.3, player.z, 'dodge', '#9fd0ff'); return; }
  d = reduce(d);
  if (player.guard > now) { d = Math.max(1, Math.round(d * .5)); emit(player.x, 1.2, player.z, { n: 12, color: [.6, .8, .4], size: 12, life: .4, speed: 2 }); }
  if (d >= Math.max(8, player.maxHp * .1) && pend.some(P => P.mp)) { let mp = 0; for (let i = pend.length - 1; i >= 0; i--) if (pend[i].mp) { mp += pend[i].mp; pend.splice(i, 1); } player.mp = Math.min(player.maxMp, player.mp + Math.floor(mp)); player.h.style = null; dmgText(player.x, 2.9, player.z, 'cast broken', '#ffd060'); }
  SFX.hurt(); buzz(40); channel = null;
  const hs = nearestEnemy(8); player.h.hitN = (player.h.hitN || 0) + 1; player.h.hitX = hs ? hs.x - player.x : 0; player.h.hitZ = hs ? hs.z - player.z : 0; // the body takes the knock from that side
  player.hp -= d; flash(player.h, .9); setTimeout(() => flash(player.h, 0), 120); shake = Math.max(shake, .3 + d / 60); hitstop = Math.max(hitstop, .04); vign = Math.max(vign, .6 + d / 40); combo = 0;
  dmgText(player.x, 2.3, player.z, '-' + d, '#ff6a6a'); log(`You take ${d} damage`, 'dmg-in');
  if (player.hp <= 0) {
    player.dead = true; player.deadT = now; toast('Slain by ' + src + '. You wake up in Millbrook…'); emit(player.x, 1, player.z, { n: 120, color: [1, .5, .3], size: 20, life: 1.2, speed: 3 });
    log(`You were slain by ${src}.`, 'dmg-in');
    setTimeout(() => { player.dead = false; recalc(); player.hp = player.maxHp; player.mp = player.maxMp; if (ATILE) travel('0_0', 0, 5, 'Millbrook'); else { teleport(0, 5); save(); } }, 2600);
  }
}
const bare = () => !gear.weapon, FIST_DMG = [4, 7];
// the Man-at-Arms' combo: a chop, a wide sweep, then a heavy chop with a step forward; a blow chains when it starts within .9 s of the last one.
// dur: length of the blow (s), hit: when it lands (fraction of dur), cd: time before the next blow, step: lunge (m), dmg and kb: multiplier and knockback,
// cone: how far to the side it still hits (dot product), arc and r: the swoosh (rad, m) and the reach
const CHAIN = [
  { style: 'turf', dur: .3, hit: .45, cd: .42, step: .25, dmg: 1, kb: 2.4, cone: .2, arc: 1, r: 2 },
  { style: 'turfSweep', dur: .3, hit: .45, cd: .42, step: .3, dmg: 1.1, kb: 3, cone: -.3, arc: 2.6, r: 2.1 },
  { style: 'turfHeavy', dur: .42, hit: .52, cd: .62, step: .75, dmg: RU.FIN_MUL, kb: 5, cone: .2, arc: 1.5, r: 2.5, heavy: 1, brk: 1 }];
// the third blow is the hero's own choice (Talents panel): Smash throws them back and breaks a wind-up, Rend pushes less but they bleed 3 s
const FIN = { smash: CHAIN[2], rend: { style: 'turfHeavy', dur: .42, hit: .52, cd: .62, step: .5, dmg: RU.REND_MUL, kb: 1.8, cone: .2, arc: 1.5, r: 2.5, bleed: RU.BLEED } };
let finisher = (() => { try { return localStorage.getItem('pg.fin') === 'rend' ? 'rend' : 'smash'; } catch (e) { return 'smash'; } })();
const PLAIN = { style: null, dur: .3, hit: .45, step: .25, dmg: 1, kb: 2.3, cone: .2, arc: 1, r: 2 };
function plainSwing() { player.blow = null; player.swingDur = .3; player.h.style = null; } // gathering, cooking and skills use the plain pose
function swing() {
  if (player.dead || player.leap || now - player.swingT < (bare() ? .4 : (player.blow && player.blow.cd) || (cls === 'poach' ? .34 : .45))) return;
  const chain = cls === 'turf' && !bare(); player.chain = chain && player.blow && player.blow.style && now - player.swingT < .9 ? (player.chain + 1) % 3 : 0;
  player.blow = chain ? (player.chain === 2 ? FIN[finisher] : CHAIN[player.chain]) : PLAIN; player.swingDur = player.blow.dur; player.h.style = player.blow.style || (cls === 'poach' && !bare() ? 'poachStab' : null); // the Poacher stabs with his knife (gathering and cooking keep the plain pose)
  player.swingT = now; player.swingHit = false; channel = null; player.atkN = (player.atkN || 0) + 1; // atkN: peers start the blow once per attack
  if (bare()) { player.h.punchL = !player.h.punchL; player.punchT = now; SFX.punch(); } else SFX.swing();
}
// a melee swoosh: a flat crescent around the hero along the blow that fades fast (it reads well from the camera above)
const slashes = [];
function slashFx(B) {
  const a = player.face - Math.PI / 2, m = new THREE.Mesh(new THREE.RingGeometry(B.r * .5, B.r, 24, 1, a - B.arc / 2, B.arc), new THREE.MeshBasicMaterial({ color: B.heavy ? 0xffd890 : 0xfff2d8, transparent: true, opacity: .75, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
  m.rotation.x = -Math.PI / 2; m.position.set(player.x, heightAt(player.x, player.z) + 1.05, player.z); scene.add(m); slashes.push({ m, t: 0 });
  for (let k = -4; k <= 4; k++) { const q = player.face + k / 4 * B.arc / 2; emit(player.x + Math.sin(q) * B.r * .85, 1.05, player.z + Math.cos(q) * B.r * .85, { n: 1, color: [1, .9, .7], size: 10, life: .2, speed: .4 }); }
}
function slashTick(dt) {
  for (let i = slashes.length - 1; i >= 0; i--) { const S = slashes[i]; S.t += dt; const k = S.t / .18; if (k >= 1) { scene.remove(S.m); S.m.geometry.dispose(); S.m.material.dispose(); slashes.splice(i, 1); continue; } S.m.material.opacity = .75 * (1 - k); S.m.scale.setScalar(1 + k * .12); }
}
// the heavy third blow: dust and a shock ring where the spade lands
function heavyFx(fx, fz) {
  const x = player.x + fx * 1.4, z = player.z + fz * 1.4; ring(x, z, .3, 0xe8b070, .35, 3); emit(x, .3, z, { n: 40, color: [.7, .58, .4], size: 14, life: .5, speed: 4, up: .4 });
  shake = Math.max(shake, .45); hitstop = Math.max(hitstop, .07); fovPunch = Math.max(fovPunch, 1.5); flattenGrass(x, z, 1.6); SFX.slam(); buzz(25);
}
// effects that land a moment after their cast starts (after the staff thrust or slam); game time, so hitstop and slow motion hold them too
const pend = [];
const later = (t, fn, mp = 0) => pend.push({ at: now + t, fn, mp }); // mp > 0: a cast; a hard hit breaks it and gives the mana back
function pendTick() { for (let i = pend.length - 1; i >= 0; i--) if (now >= pend[i].at) { const P = pend.splice(i, 1)[0]; if (!player.dead) P.fn(); } }
// the lunge stops at an enemy in front instead of stepping into its body
function lungeBlocked() { const fx = Math.sin(player.face), fz = Math.cos(player.face);
  return enemies.some(e => { if (e.dead) return false; const dx = e.x - player.x, dz = e.z - player.z, d = Math.hypot(dx, dz); return d < (e.r || .6) + .7 && dx * fx + dz * fz > d * .3; }); }
function castPose(style, dur) { player.atkN = (player.atkN || 0) + 1; player.shotT = now; player.shotDur = dur; player.h.style = style; } // the Alchemist's cast poses (models.js STYLE)
function chargeFx(k) { const fx = Math.sin(player.face), fz = Math.cos(player.face); emit(player.x + fx * .4, 1.9, player.z + fz * .4, { n: Math.round(14 * k), color: [1, .8, .35], size: 12, life: .25, speed: 1.6 }); }
// the dodge per class: the Man-at-Arms shoulders forward, the Poacher side-steps and leaves a shadow trail, the Alchemist blinks
const DASH = { turf: { t: .34, spd: 13.2 }, poach: { t: .24, spd: 16 }, herb: { t: 0, spd: 0, far: 6 } };
// the Alchemist's blink: the furthest dry, open spot up to 6 m along the way; it never jumps through a wall, out of the area or into water
function blinkTo(ux, uz, far) {
  let best = 0; const P = { x: 0, z: 0 };
  for (let d = .3; d <= far + 1e-6; d += .3) {
    P.x = player.x + ux * d; P.z = player.z + uz * d; collide(P, .4);
    if (Math.hypot(P.x - player.x - ux * d, P.z - player.z - uz * d) > .02) break; // a wall, a tree or the edge: stop before it
    if (heightAt(P.x, P.z) >= WL) best = d;
  }
  return best;
}
function blink(ux, uz) {
  const d = blinkTo(ux, uz, player.dash.far), x0 = player.x, z0 = player.z;
  if (d < .5) { player.cd.roll = now + .2; emit(x0, 1, z0, { n: 10, color: [.75, .45, 1], size: 10, life: .3, speed: 1.5 }); dmgText(x0, 2.3, z0, 'blocked', '#c8a0ff'); return; } // nothing to blink to: a short fizzle, the cooldown is kept
  player.x += ux * d; player.z += uz * d; collide(player, .4); player.iframe = now + .3; player.blinkT = now + .12;
  for (const [x, z] of [[x0, z0], [player.x, player.z]]) { ring(x, z, .3, 0xb070ff, .35, 1.6); emit(x, 1, z, { n: 26, color: [.75, .45, 1], size: 14, life: .45, speed: 3, up: .8 }); }
  for (let k = 1; k < 8; k++) emit(lerp(x0, player.x, k / 8), 1, lerp(z0, player.z, k / 8), { n: 2, color: [.85, .7, 1], size: 9, life: .3, speed: .5 });
}
// a fading dark copy of the hero, left behind by the Poacher's side-step
const shades = [];
function shade() {
  const g = MD.cloneRig(player.h.g), mat = new THREE.MeshBasicMaterial({ color: 0x141824, transparent: true, opacity: .5, depthWrite: false });
  g.traverse(o => { if (o.userData.fg) { o.visible = false; return; } /* no Forge glow on the shade */ if (o.isMesh) { if (o.material.visible === false) { o.visible = false; return; } /* the hidden click capsule stays hidden */ o.material = mat; o.castShadow = false; } else if (o.isLight) o.visible = false; });
  scene.add(g); shades.push({ g, mat, t: 0 });
}
function shadeTick(dt) {
  for (let i = shades.length - 1; i >= 0; i--) { const S = shades[i]; S.t += dt; S.mat.opacity = .5 * Math.max(0, 1 - S.t / .45); if (S.t > .45) { scene.remove(S.g); S.g.traverse(o => o.skeleton && o.skeleton.dispose()); S.mat.dispose(); shades.splice(i, 1); } } // skClone gives every copy its own skeletons (and their bone textures)
}
function dodge() { work = null;
  if (player.dead || now < player.cd.roll) return;
  let dx = 0, dz = 0;
  if (held('up', 'ArrowUp')) dz--; if (held('down', 'ArrowDown')) dz++;
  if (held('left', 'ArrowLeft')) dx--; if (held('right', 'ArrowRight')) dx++;
  if (!dx && !dz && moveTarget) { dx = moveTarget.x - player.x; dz = moveTarget.z - player.z; }
  if (!dx && !dz) { dx = Math.sin(player.face); dz = Math.cos(player.face); }
  const l = Math.hypot(dx, dz), ux = dx / l, uz = dz / l; player.rollX = ux; player.rollZ = uz; player.face = Math.atan2(dx, dz);
  player.cd.roll = now + .9 * (1 - rank('fleet') * .08); moveTarget = null; chase = null; channel = null;
  SFX.dodge(); buzz(10); player.dash = DASH[cls] || DASH.turf;
  if (cls === 'herb') return blink(ux, uz);
  player.roll = player.dash.t; player.iframe = now + player.dash.t + .04; player.shoved = []; player.trail = 0;
  if (cls === 'turf') shake = Math.max(shake, .12);
  else { player.h.rollN = (player.h.rollN || 0) + 1; player.h.rollDur = player.dash.t; } // the Poacher rolls
  for (let k = 0; k < 14; k++) emit(player.x, .3, player.z, { n: 1, color: cls === 'poach' ? [.25, .25, .3] : [.6, .6, .55], size: 12, life: .5, speed: 1.5, up: .3 });
}
function nearestEnemy(maxD, not) { let best = null, bd = maxD; for (const e of enemies) { if (e.dead || e.rise < 1 || e === not) continue; const d = Math.hypot(e.x - player.x, e.z - player.z); if (d < bd) { bd = d; best = e; } } return best; }
function fireBolt(t) {
  const dir = t ? new THREE.Vector2(t.x - player.x, t.z - player.z).normalize() : new THREE.Vector2(Math.sin(player.face), Math.cos(player.face));
  player.face = Math.atan2(dir.x, dir.y);
  fovPunch = 1.2; punchCam(-dir.x, -dir.y, .15); SFX.fire();
  bolts.push({ x: player.x + dir.x * .6, y: 1.5, z: player.z + dir.y * .6, vx: dir.x * 11, vz: dir.y * 11, t: 0, target: t });
}
function useSkill(k) { work = null;
  const sk = CLASSES[cls].skills[k]; if (!sk || player.dead) return;
  if (sk.lv && lvl < sk.lv) { if (now - (useSkill.t || 0) > 1) { useSkill.t = now; toast(`${sk.n} unlocks at level ${sk.lv}`); } return; }
  if (now >= (player.cd[sk.id] || 0) && player.mp < sk.mp) { const sl = $(`#hotbar [data-a="s${k + 1}"]`); sl.classList.remove('nomana'); void sl.offsetWidth; sl.classList.add('nomana'); if (now - (useSkill.t || 0) > 1) { useSkill.t = now; toast('Not enough mana'); } return; }
  if (now < (player.cd[sk.id] || 0)) return;
  ({ bolt: castBolt, sweep, leap, nova, shot, volley, guard, quake, heal: moonwort, wisp: wisps3, trap, rain })[sk.id]();
}
const LEAP_MAX = 15; // m: the longest Leap, also at a target far away
function leap() {
  if (player.dead || now < (player.cd.leap || 0) || player.mp < 12) return;
  const t = aimEnemy || nearestEnemy(10); let tx, tz;
  if (t) { const d = Math.hypot(t.x - player.x, t.z - player.z) || 1; tx = t.x - (t.x - player.x) / d * (t.r + .9); tz = t.z - (t.z - player.z) / d * (t.r + .9); }
  else { tx = player.x + Math.sin(player.face) * 6; tz = player.z + Math.cos(player.face) * 6; }
  { const dx = tx - player.x, dz = tz - player.z, d = Math.hypot(dx, dz), mx = LEAP_MAX * (1 + rank('wide') * .1); if (d > mx) { let k = mx; while (k > 0 && (wallAt(player.x + dx / d * k, player.z + dz / d * k) || !freeAt(player.x + dx / d * k, player.z + dz / d * k, .4))) k -= .5; k = Math.max(0, k); tx = player.x + dx / d * k; tz = player.z + dz / d * k; } } // a far target: jump 15 m (Far Reach: further) towards it, back off a wall, then walk
  player.cd.leap = now + 4; player.mp -= 12; channel = null; moveTarget = null; walkTo = null; chase = t || null;
  player.leap = { t: 0, x0: player.x, z0: player.z, x1: tx, z1: tz }; player.iframe = now + .55; player.face = Math.atan2(tx - player.x, tz - player.z); SFX.dodge();
}
function aftershock(x, z, r, lo, hi, src) {
  if (!rank('after')) return; setTimeout(() => { ring(x, z, .4, 0xc89050, .4, r); shake = Math.max(shake, .25); for (const e of enemies) { if (e.dead || e.rise < 1) continue; if (Math.hypot(e.x - x, e.z - z) < r + e.r) hurtEnemy(e, Math.max(1, Math.round(dmgRoll(lo, hi) * rank('after') * .2)), null, 'Aftershock'); } }, 500);
}
function landLeap() {
  const rr = 1 + rank('wide') * .1; aftershock(player.x, player.z, 2.8 * rr, 20, 28, 'Aftershock'); shake = .5; hitstop = .06; fovPunch = 2; SFX.slam(); buzz(30); flattenGrass(player.x, player.z, 3 * rr);
  ring(player.x, player.z, .4, 0xe8a060, .45, 6 * rr); emit(player.x, .3, player.z, { n: 90, color: [.75, .6, .4], size: 16, life: .6, speed: 5, up: .4 });
  for (const e of enemies) { if (e.dead || e.rise < 1) continue; const dx = e.x - player.x, dz = e.z - player.z, d = Math.hypot(dx, dz) || 1; if (d < 2.8 * rr + e.r) hurtEnemy(e, hitRoll('leap'), { x: dx / d * 3, z: dz / d * 3 }, 'Peat Leap'); }
}
function nova() {
  if (player.dead || now < (player.cd.nova || 0) || player.mp < 20) return;
  player.cd.nova = now + 3; player.mp -= 20; channel = null; castPose('herbSlam', .45); chargeFx(1); later(.2, novaBlast, 20); // the blast comes when the staff hits the ground
}
function novaBlast() {
  const rr = 1 + rank('wide') * .1; shake = .35; fovPunch = 2.5; hitstop = .05; SFX.boom(); buzz(20); flattenGrass(player.x, player.z, 4 * rr);
  ring(player.x, player.z, .5, 0xff7a2a, .5, 9 * rr); boomP.set(player.x, 1, player.z); boomT = .45;
  for (let k = 0; k < 110; k++) { const a = k / 110 * Math.PI * 2; emit(player.x + Math.cos(a) * .6, .4, player.z + Math.sin(a) * .6, { n: 1, color: [1, .5 + R() * .3, .15], size: 18, life: .5, speed: .1, vx: Math.cos(a) * 9 * rr, vz: Math.sin(a) * 9 * rr, vy: 1, drag: 3 }); }
  for (const e of enemies) { if (e.dead || e.rise < 1) continue; const dx = e.x - player.x, dz = e.z - player.z, d = Math.hypot(dx, dz) || 1; if (d < 4.2 * rr + e.r) { hurtEnemy(e, hitRoll('nova'), { x: dx / d * 2, z: dz / d * 2 }, 'Marsh Fire', 1); e.burn = Math.max(e.burn || 0, 2 + rank('wild')); } }
}
function fireArrow(t, ang) {
  let dx, dz; if (t) { dx = t.x - player.x; dz = t.z - player.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; } else { dx = Math.sin(player.face); dz = Math.cos(player.face); }
  if (ang) { const c = Math.cos(ang), sn = Math.sin(ang); [dx, dz] = [dx * c - dz * sn, dx * sn + dz * c]; }
  if (!ang) player.face = Math.atan2(dx, dz);
  bolts.push(knifeMesh({ arrow: true, x: player.x + dx * .6, y: 1.4, z: player.z + dz * .6, vx: dx * 24, vz: dz * 24, t: 0, target: null }));
}
// Poacher's free basic shot, aimed with the mouse (right button held, or click a monster); weaker than the Throwing Knife skill.
let aimPt = null, aimXY = null, rightHeld = false;
function cursorDir() {
  if (aimEnemy && !aimEnemy.dead) { const dx = aimEnemy.x - player.x, dz = aimEnemy.z - player.z, l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; }
  if (aimXY) { const p = pick(aimXY); if (p && p.e) aimPt = { x: p.e.x, z: p.e.z }; else if (p && p.p) aimPt = p.p; }
  if (!aimPt) return null;
  const dx = aimPt.x - player.x, dz = aimPt.z - player.z, l = Math.hypot(dx, dz); return l > .3 ? [dx / l, dz / l] : null;
}
function arrowDir(dx, dz, weak) { player.face = Math.atan2(dx, dz); bolts.push(knifeMesh({ arrow: true, weak, x: player.x + dx * .6, y: 1.4, z: player.z + dz * .6, vx: dx * 24, vz: dz * 24, t: 0, target: null })); }
function basicShot(dir) { work = null;
  if (bare()) { if (!dir || player.dead || player.leap || channel || player.roll > 0) return false; player.face = Math.atan2(dir[0], dir[1]); swing(); return true; } // no knives: a punch
  if (!dir || player.dead || player.leap || channel || player.roll > 0 || now < (player.cd.basic || 0)) return false;
  player.cd.basic = now + .38; player.face = Math.atan2(dir[0], dir[1]); throwPose(MD.KNIFE.throw, () => { arrowDir(dir[0], dir[1], true); SFX.shot(); punchCam(-dir[0], -dir[1], .05); }); return true;
}
function shot() {
  if (player.dead || now < (player.cd.shot || 0) || player.mp < 4) return;
  player.cd.shot = now + .35; player.mp -= 4; channel = null;
  const t = aimEnemy || (aimXY ? null : nearestEnemy(18)), cd = t ? null : cursorDir();
  if (cd) player.face = Math.atan2(cd[0], cd[1]); else if (t) player.face = Math.atan2(t.x - player.x, t.z - player.z);
  const f0 = player.face, rel = throwPose(MD.KNIFE.throw, () => { if (cd) arrowDir(cd[0], cd[1]); else { const u = t && !t.dead ? t : null; if (!u) player.face = f0; fireArrow(u); } /* target gone: the knife still flies where it was aimed */ SFX.shot(); punchCam(-Math.sin(player.face), -Math.cos(player.face), .1); });
  if (R() < rank('twin') * .12) later(rel + .12, () => { const u = nearestEnemy(18, t) || (t && !t.dead ? t : null); if (!u) player.face = f0; fireArrow(u); });
}
// the Poacher's throws: the pose plays (models.js KNIFE: its style and length), the knife leaves at its release; returns that delay in s
function throwPose(K, fn) { castPose(K.style, K.dur); const rel = K.dur * K.release; later(rel, () => { if (!player.dead) fn(); }); return rel; }
function volley() {
  if (player.dead || now < (player.cd.volley || 0) || player.mp < 14) return;
  player.cd.volley = now + 2.5; player.mp -= 14; channel = null; fovPunch = 1.5;
  const t = aimEnemy || nearestEnemy(18), w = .16 * (1 + rank('wide') * .1); if (t) player.face = Math.atan2(t.x - player.x, t.z - player.z);
  const f0 = player.face; throwPose(MD.KNIFE.fan, () => { const u = t && !t.dead ? t : null; if (!u) player.face = f0; fireArrow(u); /* target gone: the fan still flies where it was aimed */ for (const k of [-2, -1, 1, 2]) fireArrow(u, k * w); SFX.shot(); setTimeout(() => SFX.shot(), 60); });
}
const spend = (id, mp, cd) => { if (player.dead || now < (player.cd[id] || 0) || player.mp < mp) return false; player.cd[id] = now + cd; player.mp -= mp; channel = null; return true; };
function guard() {
  if (!spend('guard', 18, 12)) return;
  player.guard = now + 5; SFX.level(); ring(player.x, player.z, .5, 0xa8c870, .6, 3); emit(player.x, 1, player.z, { n: 60, color: [.6, .8, .4], size: 14, life: .8, speed: 2.5, vy: 1 });
  for (const e of enemies) if (!e.dead && Math.hypot(e.x - player.x, e.z - player.z) < 9) { e.tg = NET.id; aggro(e); }
  log('Shield Wall: half damage for 5 seconds, and the beasts come for you.', 'sys');
}
function quake() {
  if (!spend('quake', 30, 10)) return;
  const x = player.x, z = player.z, rr = 5 * (1 + rank('wide') * .1);
  for (let k = 0; k < 3; k++) setTimeout(() => {
    shake = .6; SFX.slam(); buzz(40); flattenGrass(x, z, rr); ring(x, z, .5, 0xd89a50, .5, rr * (.7 + k * .15));
    emit(x, .3, z, { n: 140, color: [.7, .6, .45], size: 16, life: .7, speed: 7, up: .4 });
    for (const e of enemies) { if (e.dead || e.rise < 1) continue; const dx = e.x - x, dz = e.z - z, d = Math.hypot(dx, dz) || 1; if (d < rr + e.r) hurtEnemy(e, hitRoll('quake'), { x: dx / d * 1.5, z: dz / d * 1.5 }, 'Earthquake'); }
  }, k * 450);
}
function moonwort() {
  if (!spend('heal', 25, 8)) return; castPose('herbRaise', .6);
  const amt = Math.round(player.maxHp * .35); player.hp = Math.min(player.maxHp, player.hp + amt); dmgText(player.x, 2.6, player.z, '+' + amt, '#8fe08f');
  SFX.drink(); ring(player.x, player.z, .5, 0x8fe08f, .7, 12); emit(player.x, 1, player.z, { n: 90, color: [.55, 1, .55], size: 14, life: 1, speed: 2, vy: 2 });
  if (NET.pid) netPub({ t: 'heal', pid: NET.pid, x: +player.x.toFixed(1), z: +player.z.toFixed(1) });
}
const wispOrbs = [0, 1, 2].map(() => { const m = new THREE.Mesh(new THREE.SphereGeometry(.16, 8, 6), new THREE.MeshBasicMaterial({ color: 0xcfffe8 })); m.visible = false; m.layers.enable(1); scene.add(m); return m; });
function wisps3() { if (!spend('wisp', 30, 14)) return; castPose('herbRaise', .6); player.wisp = now + 8; player.wispHit = 0; SFX.rise(); }
function wispTick(dt) {
  const on = player.wisp > now && !player.dead;
  wispOrbs.forEach((m, i) => {
    m.visible = on; if (!on) return;
    const a = now * 2.4 + i * 2.094, x = player.x + Math.cos(a) * 2.3, z = player.z + Math.sin(a) * 2.3, y = heightAt(player.x, player.z) + 1.3 + Math.sin(now * 3 + i) * .2;
    m.position.set(x, y, z); if (R() < dt * 30) emit(x, y, z, { n: 1, color: [.7, 1, .9], size: 10, life: .5, speed: .2 }); if (i === 0) wantLight(x, y, z, 0x9fffd0, 6, 6);
    if (now > (player.wispHit || 0)) for (const e of enemies) { if (e.dead || e.rise < 1) continue; if (Math.hypot(e.x - x, e.z - z) < e.r + .8) { hurtEnemy(e, hitRoll('wisp'), null, 'Will-o\'-Wisp'); player.wispHit = now + .35; break; } }
  });
}
const traps = [];
function trap() {
  if (!spend('trap', 12, 6)) return;
  const t = aimEnemy && Math.hypot(aimEnemy.x - player.x, aimEnemy.z - player.z) < 8 ? aimEnemy : null, x = t ? t.x : player.x + Math.sin(player.face) * 1.5, z = t ? t.z : player.z + Math.cos(player.face) * 1.5;
  const g = new THREE.Group(), mt = lam(0x8a8a80); g.add(new THREE.Mesh(new THREE.TorusGeometry(.45, .05, 4, 14), mt)); for (let k = 0; k < 8; k++) { const a = k / 8 * 6.28, tooth = box(.05, .18, .05, mt, Math.cos(a) * .45, .08, Math.sin(a) * .45); g.add(tooth); }
  g.children[0].rotation.x = Math.PI / 2; g.position.set(x, heightAt(x, z) + .05, z); scene.add(g); SFX.clank();
  traps.push({ g, x, z, until: now + 20 }); if (traps.length > 2) scene.remove(traps.shift().g);
}
function trapTick() {
  for (let i = traps.length - 1; i >= 0; i--) {
    const T = traps[i]; let hit = now > T.until;
    if (!hit) for (const e of enemies) { if (e.dead || e.rise < 1) continue; if (Math.hypot(e.x - T.x, e.z - T.z) < e.r + .6) { hurtEnemy(e, hitRoll('trap'), null, 'Bear Trap'); e.root = now + 3; hit = true; SFX.slam(); emit(T.x, .4, T.z, { n: 40, color: [.9, .9, .8], size: 12, life: .4, speed: 4 }); break; } }
    if (hit) { scene.remove(T.g); traps.splice(i, 1); }
  }
}
function rain() {
  if (!spend('rain', 28, 10)) return;
  const t = aimEnemy || nearestEnemy(16), cx = t ? t.x : player.x + Math.sin(player.face) * 6, cz = t ? t.z : player.z + Math.cos(player.face) * 6, rr = 3.5 * (1 + rank('wide') * .1);
  ring(cx, cz, rr, 0xe8e0b0, 2.1, 0); SFX.shot();
  for (let k = 0; k < 8; k++) setTimeout(() => {
    for (let j = 0; j < 3; j++) { const a = R() * 6.28, r = Math.sqrt(R()) * rr, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r, y = heightAt(x, z);
      emit(x, y + 4, z, { n: 6, color: [.95, .92, .8], size: 9, life: .25, speed: .2, vy: -16, drag: 0 }); emit(x, y + .2, z, { n: 8, color: [.8, .75, .6], size: 9, life: .3, speed: 2 });
      for (const e of enemies) { if (e.dead || e.rise < 1) continue; if (Math.hypot(e.x - x, e.z - z) < e.r + 1.1) hurtEnemy(e, hitRoll('rain'), null, 'Rain of Blades'); } }
    SFX.shot();
  }, 200 + k * 230);
}
function castBolt() {
  if (player.dead || now < player.cd.bolt || player.mp < 6) return;
  player.cd.bolt = now + .5; player.mp -= 6; channel = null;
  const t = aimEnemy || nearestEnemy(16); if (t) player.face = Math.atan2(t.x - player.x, t.z - player.z);
  castPose('herb', .3); chargeFx(.6); later(.1, () => fireBolt(t && !t.dead ? t : nearestEnemy(16)), 6); // the bolt leaves with the staff thrust
  if (R() < rank('twin') * .12) later(.24, () => fireBolt(nearestEnemy(16, t) || (t && !t.dead ? t : null)), .001); // a free echo: broken with the cast, nothing to give back
}
function sweep() {
  if (player.dead || now < player.cd.sweep || player.mp < 15) return;
  const rr = 1 + rank('wide') * .1;
  player.cd.sweep = now + 2.5; player.mp -= 15; player.swingT = now; player.swingHit = true; shake = .3; channel = null; plainSwing(); player.h.style = cls === 'turf' ? 'turfSweep' : null;
  ring(player.x, player.z, .5, 0xffcf7a, .45, 7 * rr); fovPunch = 2.5; hitstop = .05; SFX.sweep(); buzz(20); flattenGrass(player.x, player.z, 3.6 * rr);
  for (let k = 0; k < 90; k++) { const a = k / 90 * Math.PI * 2; emit(player.x + Math.cos(a) * .6, .5, player.z + Math.sin(a) * .6, { n: 1, color: [1, .75, .35], size: 18, life: .45, speed: .1, vx: Math.cos(a) * 7 * rr, vz: Math.sin(a) * 7 * rr, vy: .5, drag: 3 }); }
  for (const e of enemies) { if (e.dead || e.rise < 1) continue; const dx = e.x - player.x, dz = e.z - player.z, d = Math.hypot(dx, dz); if (d < 3.2 * rr + e.r) hurtEnemy(e, hitRoll('sweep'), { x: dx / d * 3, z: dz / d * 3 }, 'Spade Sweep'); }
  aftershock(player.x, player.z, 3.2 * rr, 22, 31);
}

// ---------- input ----------
const keys = new Set(); let moveTarget = null, chase = null, aimEnemy = null, mouseDown = false, walkTo = null;
const typing = e => e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA');
// ---------- keys: one key per action; players change them under settings (saved in this browser) ----------
const KEYDEF = [['up', 'Walk up', 'KeyW'], ['left', 'Walk left', 'KeyA'], ['down', 'Walk down', 'KeyS'], ['right', 'Walk right', 'KeyD'], ['swing', 'Swing', 'Space'], ['s1', 'Skill 1', 'Digit1'], ['s2', 'Skill 2', 'Digit2'], ['s3', 'Skill 3', 'Digit3'], ['s4', 'Skill 4', 'Digit4'], ['dodge', 'Dodge', 'ShiftLeft'], ['hp', 'Healing draught', 'KeyQ'], ['mp', 'Mana draught', 'KeyR'], ['food', 'Eat', 'KeyF'], ['ret', 'Scroll of Return', 'Digit5'], ['talk', 'Talk', 'KeyE'], ['inv', 'Bag', 'KeyI'], ['tal', 'Talents', 'KeyT'], ['skl', 'Skills', 'KeyJ'], ['map', 'World map', 'KeyM'], ['help', 'Help', 'KeyH'], ['mute', 'Sound on/off', 'KeyK'], ['set', 'Settings', 'KeyO'], ['zin', 'Zoom in', 'Equal'], ['zout', 'Zoom out', 'Minus']];
const KEY = {}, KEYNO = ['Enter', 'NumpadEnter', 'Escape', 'Tab']; // Enter chats, Escape closes, Tab stays in the game: those stay fixed
{ let s = {}; try { s = JSON.parse(localStorage.getItem('pg.keys') || '{}') || {}; } catch (e) {} for (const [id, , d] of KEYDEF) KEY[id] = typeof s[id] === 'string' && s[id] && !KEYNO.includes(s[id]) ? s[id] : d; }
const keyNorm = c => c.replace(/^(Shift|Control|Alt|Meta)Right$/, '$1Left'); // left and right Shift are the same key
const keyAct = c => { c = keyNorm(c); for (const id in KEY) if (KEY[id] === c) return id; return null; };
const keyLbl = c => !c ? '–' : c.startsWith('Key') ? c.slice(3) : c.startsWith('Digit') ? c.slice(5) : c.startsWith('Numpad') ? 'Num' + c.slice(6) : ({ ShiftLeft: 'Shift', ControlLeft: 'Ctrl', AltLeft: 'Alt', MetaLeft: 'Meta', Minus: '-', Equal: '=', Backquote: '`', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\', CapsLock: 'Caps', Backspace: 'Bksp', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' })[c] || c;
const K = id => keyLbl(KEY[id]);
const held = (id, arrow) => keys.has(KEY[id]) || (keys.has(arrow) && !keyAct(arrow)); // the arrows always walk, unless given to another action
let binding = null; // the action waiting for a new key (settings)
function setKey(id, code) { const other = keyAct(code); if (other && other !== id) KEY[other] = KEY[id]; KEY[id] = code; try { localStorage.setItem('pg.keys', JSON.stringify(KEY)); } catch (e) {} showKeys(); }
function showKeys() {
  const short = id => ({ Space: '␣', ShiftLeft: '⇧' })[KEY[id]] || K(id);
  document.querySelectorAll('#hotbar [data-a]').forEach(b => { const k = b.querySelector('.k'); if (k && KEY[b.dataset.a]) k.textContent = short(b.dataset.a); });
  const mm = $('#mm .mmi span:last-child'); if (mm) mm.textContent = `${K('map')}: map`;
  const fd = $('#hotbar [data-a="food"]'); if (fd) fd.title = `Eat cooked fish (${K('food')})`;
  document.querySelectorAll('#menu [data-a]').forEach(b => { const h = b.querySelector('.hk'), id = b.dataset.a; if (!h || !KEY[id]) return; h.textContent = K(id); b.title = `${KEYDEF.find(d => d[0] === id)[1]} (${K(id)})`; });
}
addEventListener('keydown', e => { // while a key is being set, the next key press is the new key
  if (!binding || typing(e)) return; e.preventDefault(); e.stopImmediatePropagation();
  if (!KEYNO.includes(e.code)) setKey(binding, keyNorm(e.code));
  binding = null; toggleSet(true);
}, { capture: true });
addEventListener('keydown', e => {
  if (typing(e)) return;
  if (e.code === 'Enter' || e.code === 'NumpadEnter') { e.preventDefault(); keys.clear(); $('#say').focus(); return; }
  const a = keyAct(e.code);
  if (e.code.startsWith('Arrow') || e.code === 'Tab' || (a && !/^(Key|Digit)/.test(KEY[a]))) e.preventDefault();
  keys.add(keyNorm(e.code));
  if (e.repeat) return;
  if (e.code === 'Escape') { if (TRD.st) { srvAct({ a: 'tr', v: 'x' }); tradeClose(); } toggleInv(false); closePanels(null); $('#menu').classList.remove('open'); return; }
  if ((e.ctrlKey || e.metaKey) && !/^(Control|Meta)/.test(keyNorm(e.code))) return; // Ctrl+R reloads, it does not drink
  const A = { swing, s1: () => useSkill(0), s2: () => useSkill(1), s3: () => useSkill(2), s4: () => useSkill(3), hp: () => drink('hp'), mp: () => drink('mp'), ret: readScroll, dodge: () => { if (!document.querySelector('#inv:hover')) dodge(); } /* over the bag, Shift is shift-click (link an item in Trade) */, food: eat,
    talk: () => { const n = nearNpc(3.6); if (n) openNpc(n); }, mute: muteToggle, inv: () => toggleInv(), tal: () => toggleTal(), skl: () => toggleSkl(), help: () => toggleHelp(), map: () => toggleMap(), set: () => toggleSet() };
  if (a && A[a]) A[a]();
});
addEventListener('keyup', e => keys.delete(keyNorm(e.code)));
addEventListener('keydown', e => { if (e.code === 'F9' && !typing(e) && NET.dev) { e.preventDefault(); toggleDev(); } });
function muteToggle() { const m = SFX.toggle(), b = $('#menu [data-a="mute"] span'); if (b) b.textContent = m ? '×' : '♪'; toast(m ? 'Sound off' : 'Sound on'); }
// ---------- virtual joystick (touch screens) ----------
const joy = { on: false, dx: 0, dy: 0, id: null, cx: 0, cy: 0 };
{
  const J = $('#joy'), knob = J.querySelector('i');
  const mv = ev => { const dx = ev.clientX - joy.cx, dy = ev.clientY - joy.cy, d = Math.hypot(dx, dy), k = Math.min(d, 44) / (d || 1); knob.style.transform = `translate(${dx * k}px,${dy * k}px)`; joy.on = d > 8; joy.dx = dx / (d || 1); joy.dy = dy / (d || 1); };
  J.addEventListener('pointerdown', ev => { ev.preventDefault(); ev.stopPropagation(); SFX.init(); const r = J.getBoundingClientRect(); joy.cx = r.left + r.width / 2; joy.cy = r.top + r.height / 2; joy.id = ev.pointerId; J.setPointerCapture(ev.pointerId); mv(ev); });
  J.addEventListener('pointermove', ev => { if (ev.pointerId === joy.id) mv(ev); });
  const end = ev => { if (ev.pointerId !== joy.id) return; joy.id = null; joy.on = false; joy.dx = joy.dy = 0; knob.style.transform = ''; };
  J.addEventListener('pointerup', end); J.addEventListener('pointercancel', end);
}
// ---------- other players: presence, chat, parties and shared monsters over MQTT ----------
const Q = new URLSearchParams(location.search), TOP = 'poldergeist/v1/';
const NET = { pid: null, id: Math.random().toString(36).slice(2, 10), peers: new Map(), c: null, up: false, sendT: 0, chatT: 0, url: Q.get('mq') || (SRV ? SRV.replace(/^http/, 'ws') + '/mqtt' : 'wss://broker.emqx.io:8084/mqtt') };
// players the monsters can see: you and the wanderers near you
function nearestPlayer(x, z, max) {
  let best = null, bd = max;
  if (!player.dead && !inTown(player.x, player.z)) { const d = Math.hypot(player.x - x, player.z - z); if (d < bd) { bd = d; best = { id: NET.id, x: player.x, z: player.z, lv: lvl, me: true }; } }
  for (const P of NET.peers.values()) { if (P.dead || now - P.seen > 3 || inTown(P.tx, P.tz)) continue; const d = Math.hypot(P.tx - x, P.tz - z); if (d < bd) { bd = d; best = { id: P.id, x: P.tx, z: P.tz, lv: P.lv || 1 }; } }
  return best;
}
function playerById(id) {
  if (!id) return null;
  if (id === NET.id) return player.dead || inTown(player.x, player.z) ? null : { id, x: player.x, z: player.z, lv: lvl, me: true };
  const P = NET.peers.get(id); return P && !P.dead && now - P.seen < 3 && !inTown(P.tx, P.tz) ? { id, x: P.tx, z: P.tz, lv: P.lv || 1 } : null;
}
const partyNear = e => !!NET.pid && Math.hypot(player.x - e.x, player.z - e.z) < 40 && [...NET.peers.values()].some(P => P.pid === NET.pid && Math.hypot(P.tx - e.x, P.tz - e.z) < 40);
const MT = AREA === '0_0' ? TOP + 'm' : TOP + 'a/' + AREA + '/m'; // monster news of this area
function netPub(o) { if (!NET.up) return; o.id = NET.id; NET.c.publish(MT, JSON.stringify(o)); }
const num = (v, m) => Number.isFinite(v) && Math.abs(v) < m;
// The game server can run the monsters itself, so everyone shares one world. It only does that when its
// copy of the map matches ours: this fingerprint is compared with the one in its heartbeat.
function worldV() {
  if (worldV.v) return worldV.v;
  const s = JSON.stringify([CAMPS.map(c => [Math.round(c.x * 10), Math.round(c.z * 10), c.lv, c.kinds.join()]), blockers.filter(b => b.r).length, Object.values(KINDS).map(K => [K.hp, K.speed, K.dmg]), NODES.map(N => [N.type, Math.round(N.x * 10), Math.round(N.z * 10)])]);
  let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return worldV.v = (h >>> 0).toString(36);
}
const srvWorld = () => NET.up && now - (NET.worldT ?? -99) < 6;
// what the server needs to know about the map (tools/world-dump.js writes it to poldergeist-server/world.json)
const worldDump = () => ({ v: worldV(), ar: AREA, edge: EDGE, arena: ARENA, eliteN: ELITE_N.length,
  camps: CAMPS.map(c => ({ x: +c.x.toFixed(2), z: +c.z.toFixed(2), lv: c.lv, kinds: c.kinds, boss: !!c.boss, dun: !!c.dun })),
  kinds: Object.fromEntries(Object.entries(KINDS).map(([k, K]) => [k, { name: K.name, hp: K.hp, dmg: K.dmg, speed: K.speed, r: K.r, aggro: K.aggro, xp: K.xp, big: !!K.big, boss: !!K.boss, ranged: !!K.ranged, passive: !!K.passive, flee: !!K.flee, ...(K.summon ? { summon: K.summon } : {}), ...(K.cone ? { cone: K.cone } : {}), ...(K.fire ? { fire: K.fire } : {}), ...(K.rush ? { rush: K.rush } : {}), ...(K.leap ? { leap: K.leap } : {}), ...(K.gust ? { gust: K.gust } : {}), ...(K.rage ? { rage: K.rage } : {}), ...(K.drift ? { drift: true } : {}) }])),
  npcs: NPCS.filter(n => n.tid !== undefined && (n.quest || n.shop)).map(n => ({ id: n.tid, x: n.x, z: n.z, ...(n.quest ? { quest: { kind: n.quest.kind, need: n.quest.need, lv: n.quest.lv, gold: n.quest.gold, rar: n.quest.rar } } : {}), ...(n.shop ? { shop: n.shop } : {}) })),
  blockers: blockers.filter(b => b.r).map(b => [+b.x.toFixed(2), +b.z.toFixed(2), +b.r.toFixed(2)]),
  duns: (ATILE ? TDUN ? [DUN] : [] : [DUN, DUN2]).map(D => ({ x0: D.x0, z0: D.z0, T: D.T, map: D.map })), nodes: NODES.map(N => [N.type, +N.x.toFixed(2), +N.z.toFixed(2)]) });
// ---- the server keeps your hero: it checks every change and sends the hero back
const heroMode = () => !!NET.hero && srvWorld();
function srvAct(o) { if (heroMode()) NET.c.publish(TOP + 'srv', JSON.stringify({ id: NET.id, t: 'act', ...o })); }
// the developer's key only goes to our own server (PG_SERVER), or to one on this computer for testing: a link with ?srv= or ?mq= could point anywhere
const devKeyOk = () => { const q = new URLSearchParams(location.search), s = q.get('srv'); return !!DEVKEY && !q.has('mq') && (s === null ? !!window.PG_SERVER && SRV === String(window.PG_SERVER).replace(/\/$/, '') : /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(SRV)); };
async function heroHello() {
  if (NET.hero || NET.noHero || NET.rv !== RU.RULES_V || !SRV || noCloud() || (NET.helloT && Date.now() - NET.helloT < 10000)) return;
  NET.helloT = Date.now();
  try {
    const tok = await cloudToken(), o = { id: NET.id, t: 'hello', tok, save: saveData(), ...(devKeyOk() ? { dev: DEVKEY } : {}) };
    if ((fresh || NET.wantFresh) && !NET.freshSent) { o.fresh = { name: player.name, cls }; NET.freshSent = true; }
    NET.c.publish(TOP + 'srv', JSON.stringify(o));
  } catch (e) {}
}
function applyHero(h, st, srvNow) {
  lvl = h.lvl; xp = h.xp; gold = h.gold; kills = h.kills; itemId = h.itemId; embers = clamp(h.embers | 0, 0, RU.EMBER_MAX); roads = cleanRoads(h.roads); roadsShow(); homesSet(h.homes, srvNow);
  for (let i = 0; i < BAG_N; i++) bag[i] = h.bag[i] || null;
  stash.length = h.stash.length; for (let i = 0; i < stash.length; i++) stash[i] = h.stash[i] || null; // the server's chest, also when it is smaller than ours (a purchase it refused or never got)
  for (const k in gear) delete gear[k]; Object.assign(gear, h.gear);
  Object.assign(pots, h.pots); for (const k in tal) delete tal[k]; Object.assign(tal, h.tal);
  Object.assign(quest, h.quest); Object.assign(story, h.story); setTq(h.tq); setNums(sk, h.sk, RU.SKILL_IDS, RU.SKILL_XP_MAX); setNums(mats, h.mats, RU.MAT_IDS, RU.MAT_MAX); setBuffs(h.buffs, srvNow); renderSkl();
  if (Array.isArray(st)) stock = st;
  renderShop.asked = 0; recalc(); renderInv(); renderPots(); renderQuest(); renderTal(); renderShop(); applyLook(); if (TRD.st) renderTrade();
  try { localStorage.setItem('pg.save2', JSON.stringify(saveData())); } catch (e) {}
}
const serverDrops = ds => { if (Array.isArray(ds)) for (const d of ds) if (num(d.x, 3000) && num(d.z, 3000) && Number.isInteger(d.d)) spawnDrop(d.x, d.z, d.rar, d.gold, d.it || undefined, d.d); };
function heroMsg(o) {
  if (!o) return;
  if (o.t === 'hero' && o.h) { if (!NET.hero) log('The realm keeps your hero now: loot and gold are safe on the server.', 'sys'); NET.hero = true; if (NET.dev !== !!o.dev) { NET.dev = !!o.dev; devUi(); } applyHero(o.h, o.stock, o.now); if (DEV.ask && $('#devp') && $('#devp').style.display === 'block') { DEV.ask = false; renderDev(); } } // only after a dev action: a panel rebuilt on every kill would eat clicks
  else if (o.t === 'kill') { if (num(o.em, 100) && o.em > 0) { log(`+${o.em} Brimstone Ember${o.em > 1 ? 's' : ''}`, 'loot'); dmgText(player.x, 2.8, player.z, `+${o.em} ✦`, RU.MATS.ember.css); } kills++; log(`${o.name} is destroyed. +${o.xp} XP`, 'kill'); gainXp(o.xp); questKill({ kind: o.kind, elite: o.elite ? 1 : undefined }); serverDrops(o.ds); }
  else if (o.t === 'gift') serverDrops(o.ds);
  else if (o.t === 'homegot' && o.got && typeof o.got === 'object' && Object.entries(o.got).every(([m, n]) => RU.MATS[m] && num(n, RU.MAT_MAX + 1) && n >= 1)) homeGot(o.got);
  else if (o.t === 'got' && o.got && typeof o.got === 'object' && NODES[o.n] && RU.SKILLS[o.sk] && num(o.xp, 1e4)) gotMats(o.n, o.got, o.sk, o.xp);
  else if (o.t === 'cooked' && RU.RECIPES.some(C => C.id === o.k && C.at) && num(o.ok, 99) && num(o.burnt, 99)) cooked(o.k, o.ok, o.burnt);
  else if (o.t === 'salvaged' && o.got && typeof o.got === 'object' && Object.entries(o.got).every(([m, n]) => RU.MATS[m] && num(n, RU.MAT_MAX + 1) && n >= 1)) salvaged(typeof o.name === 'string' ? o.name.slice(0, 60) : '', o.got);
  else if (o.t === 'forged' && num(o.n, RU.FORGE_MAX + 1) && o.n >= 1) forged(o.n | 0, !!o.ok, !!o.broke, !!o.ward, typeof o.name === 'string' ? o.name.slice(0, 60) : '', num(o.xp, 1e5) ? o.xp : 0);
  else if (o.t === 'tr') tradeMsg(o);
  else if (o.t === 'mkt') mkMsg(o);
  else if (o.t === 'mkn' && typeof o.m === 'string') { const m = o.m.slice(0, 160); log(m, 'loot'); toast(m); }
  else if (o.t === 'herr') { DU.out = 0; forgeWait = 0; if (o.m === 'gone') NET.hero = false; else if (o.m === 'offline') offlineAsk(o); else if (o.m) toast(o.m); } // a challenge that did not go out (or a no) no longer holds the scroll
}
function monMsg(o) {
  if (!o || typeof o.id !== 'string' || o.id === NET.id) return;
  const from = o.id, srv = from === 'srv'; // 'srv' is the game server itself; the relay refuses that id from players
  if (o.t === 'w') { if (srv && o.rv > RU.RULES_V && !NET.rvWarn) { NET.rvWarn = 1; toast('A new version of the game is out: reload the page'); log('A new version of the game is out: reload the page to keep playing with the server.'); }
    if (srv && o.v === worldV()) { NET.worldT = now; NET.rv = o.rv; heroHello(); } return; }
  if (o.t === 's' && Array.isArray(o.cs)) {
    for (const [ci, ms] of o.cs) {
      const c = CAMPS[ci]; if (!c || !Array.isArray(ms)) continue;
      if (c.active && !c.pup && !srv && NET.id < from) continue; // we are the authority here; they will yield
      const born = new Set();
      if (!c.active) {
        if (Math.hypot(c.x - player.x, c.z - player.z) > 78 || (srv && ms.every(m => Array.isArray(m) && m[6]))) continue;
        c.active = true; c.members = c.kinds.map((k, i) => { const a = i / c.kinds.length * 6.28 + c.x, rr = c.kinds.length > 1 ? 2.5 : 0; return spawnEnemy(k, c.x + Math.cos(a) * rr, c.z + Math.sin(a) * rr, c.lv, c, false); }); c.members.forEach(e => born.add(e));
      }
      if (!c.pup) c.members.forEach(wuStop); // they run this camp now: our pending blows are theirs to land
      c.pup = true; c.own = from; c.ownT = now;
      ms.forEach((m, j) => {
        if (!Array.isArray(m) || !num(m[0], 3000) || !num(m[1], 3000)) return;
        let e = c.members[j];
        if (!e) { if (!KINDS[m[7]] || c.members.length > 12) return; e = spawnEnemy(m[7], m[0], m[1], num(m[10], 100) ? m[10] | 0 : c.boss ? c.lv - 2 : c.lv, c, true); c.members.push(e); born.add(e); }
        if (e.dead) return;
        if (born.has(e)) {
          if (srv && m[6]) { e.dead = 2; removeEnemy(e); return; } // died before we got here: no loot, no corpse
          e.x = m[0]; e.z = m[1]; if (srv && m[9]) e.rise = 0;
        }
        if (num(m[8], 100) && m[8] >= 0) makeElite(e, m[8] | 0);
        e.px = m[0]; e.pz = m[1]; if (num(m[4], 100)) e.face = m[4]; e.pak = num(m[5], 2) ? m[5] : 0;
        if (num(m[2], 1e6)) e.hp = e.myHit > now - .6 ? Math.min(e.hp, m[2]) : Math.min(m[2], e.maxHp);
        e.state = ['idle', 'chase', 'return'][m[3]] || 'idle';
        if (m[6]) killEnemy(e);
      });
    }
  } else if (o.t === 'd') {
    const c = CAMPS[o.c], e = c && c.active && !c.pup && c.members[o.j];
    if (!e || e.dead || !num(o.d, 5000)) return;
    e.hp -= o.d; e.flash = .12; if (e.state === 'idle') { e.tg = from; aggro(e); }
    if (o.ix === 1 && e.wuTimer) { clearTimeout(e.wuTimer); e.wuTimer = null; e.atkT = now - .4; wuEnd(e); netPub({ t: 'ix', c: o.c, j: o.j }); }
    dmgText(e.x, 2.2 * (e.big ? e.base * .8 : 1), e.z, Math.round(o.d), '#9fe0ff');
    if (e.hp <= 0) killEnemy(e);
  } else if (o.t === 'rel') { const c = CAMPS[o.c]; if (c && c.pup && c.own === from) { if (srv) { for (const e of c.members) removeEnemy(e); c.members = []; c.active = false; } c.pup = false; } }
  else if ((o.t === 'wu' || o.t === 'ix') && Number.isInteger(o.c) && Number.isInteger(o.j)) { const c = CAMPS[o.c], e = c && c.active && c.members[o.j]; if (e && !e.dead) { if (o.t === 'wu') windupFx(e); else wuEnd(e); } }
  else if (o.t === 'h' && o.to === NET.id && num(o.d, 5000)) hurtPlayer(Math.round(o.d), String(o.s || 'a monster').slice(0, 40), o.lv);
  else if (o.t === 'cn' && num(o.x, 3000) && num(o.z, 3000) && num(o.a, 3.2) && num(o.h, 1.6) && num(o.r, 50) && num(o.w, 3) && num(o.d, 5000) && num(o.sl, 5) && num(o.c, 0xffffff) && Math.hypot(o.x - player.x, o.z - player.z) < 60) coneAt({ ...o, w: Math.max(o.w, .3), s: String(o.s || 'a monster').slice(0, 40) });
  else if (o.t === 'fp' && num(o.x, 3000) && num(o.z, 3000) && Array.isArray(o.p) && o.p.length && o.p.length <= 8 && o.p.every(q => Array.isArray(q) && num(q[0], 3000) && num(q[1], 3000) && Math.hypot(q[0] - o.x, q[1] - o.z) < 25) && num(o.r, 12) && num(o.w, 3) && num(o.u, 12) && num(o.d, 5000) && num(o.c, 0x1000000) && Math.hypot(o.x - player.x, o.z - player.z) < 60) fireAt({ ...o, w: Math.max(o.w, .3), s: String(o.s || 'a monster').slice(0, 40) });
  else if (o.t === 'sl' && num(o.x, 3000) && num(o.z, 3000) && num(o.r, 30) && num(o.d, 5000) && Math.hypot(o.x - player.x, o.z - player.z) < 60) slamAt(o.x, o.z, o.r, Math.round(o.d), String(o.s || 'a monster').slice(0, 40), !!o.k, null, o.lv);
  else if (o.t === 'ru' && num(o.x, 3000) && num(o.z, 3000) && num(o.a, 7) && num(o.l, 41) && num(o.w, 12) && num(o.wd, 3) && num(o.u, 3) && num(o.d, 5000) && num(o.p, 10) && num(o.c, 0x1000000) && Math.hypot(o.x - player.x, o.z - player.z) < 80) rushAt({ ...o, wd: Math.max(o.wd, 1), u: Math.max(o.u, .1), s: mvName(o) });
  else if (o.t === 'lp' && num(o.x, 3000) && num(o.z, 3000) && num(o.x1, 3000) && num(o.z1, 3000) && Math.hypot(o.x1 - o.x, o.z1 - o.z) < 60 && num(o.r, 15) && num(o.wd, 3) && num(o.d, 5000) && num(o.sl, 5) && num(o.k, 1.01) && num(o.c, 0x1000000) && Math.hypot(o.x - player.x, o.z - player.z) < 80) leapAt({ ...o, wd: Math.max(o.wd, 1), s: mvName(o) });
  else if (o.t === 'gu' && num(o.x, 3000) && num(o.z, 3000) && num(o.r, 30) && num(o.p, 10) && num(o.wd, 3) && num(o.c, 0x1000000) && Math.hypot(o.x - player.x, o.z - player.z) < 80) gustAt({ ...o, wd: Math.max(o.wd, 1), s: mvName(o) });
  else if (o.t === 'rg' && num(o.x, 3000) && num(o.z, 3000) && num(o.u, 4) && Math.hypot(o.x - player.x, o.z - player.z) < 80) rageAt({ ...o, s: mvName(o) });
  else if (o.t === 'sh' && num(o.x, 3000) && num(o.z, 3000) && num(o.vx, 20) && num(o.vz, 20) && num(o.d, 500) && Math.hypot(o.x - player.x, o.z - player.z) < 40) { eshots.push({ x: o.x, y: 1.5, z: o.z, vx: o.vx, vz: o.vz, t: 0, dmg: Math.round(o.d), src: String(o.s || 'a monster').slice(0, 40), lv: o.lv }); SFX.wail(); }
  else if (srv && (o.t === 'dI' || o.t === 'ds' || o.t === 'ph' || o.t === 'de') && typeof o.a === 'string' && typeof o.b === 'string') duelMsg(o);
  else if (o.t === 'inv' && o.to === NET.id && typeof o.pid === 'string' && o.pid.length < 20) { const P = NET.peers.get(from); if (P) partyAsk(P, o.pid); }
  else if (o.t === 'pc' && o.pid === NET.pid && typeof o.m === 'string') log(`[Party] ${cleanName(o.n) || 'Wanderer'}: ${o.m.slice(0, 120)}`, 'party');
  else if (o.t === 'heal' && o.pid === NET.pid && num(o.x, 3000) && num(o.z, 3000) && Math.hypot(o.x - player.x, o.z - player.z) < 14 && !player.dead) { const amt = Math.round(player.maxHp * .25); player.hp = Math.min(player.maxHp, player.hp + amt); dmgText(player.x, 2.6, player.z, '+' + amt, '#8fe08f'); emit(player.x, 1, player.z, { n: 50, color: [.55, 1, .55], size: 12, life: .9, speed: 1.5, vy: 2 }); }
  else if (o.t === 'join' && o.pid === NET.pid) { const P = NET.peers.get(from); if (P) log(`${P.nm} joins the party.`, 'party'); }
}
function netSnap() {
  if (srvWorld()) return; // the server runs the monsters
  const cs = [], r1 = v => Math.round(v * 10) / 10, near = c => [...NET.peers.values()].some(P => Math.hypot(P.tx - c.x, P.tz - c.z) < 85);
  for (const c of CAMPS) if (c.active && !c.pup && c.members.length && near(c)) cs.push([c.i, c.members.map(e => [r1(e.x), r1(e.z), Math.max(0, Math.round(e.hp)), e.state === 'chase' ? 1 : e.state === 'return' ? 2 : 0, r1(e.face), r1(e.ak || 0), e.dead ? 1 : 0, e.kind, e.elite ?? -1])]);
  if (cs.length) netPub({ t: 's', cs });
}
// parties: invite by clicking a wanderer or with /invite name
function partyAsk(P, pid) {
  if (askOpen()) return log(`${P.nm} invites you to a party: answer the realm's question first.`, 'party');
  const el = $('#pinv'); el.style.display = 'block'; el.dataset.k = 'party';
  el.innerHTML = `<div>${P.nm} invites you to a party.</div><button data-pa="yes">Join</button><button data-pa="no">No thanks</button>`;
  el.onpointerdown = ev => { ev.stopPropagation(); const b = ev.target.closest('button'); if (!b) return; el.style.display = 'none'; if (b.dataset.pa === 'yes') { NET.pid = pid; netPub({ t: 'join', pid }); log(`You join ${P.nm}'s party. Kills nearby count for everyone.`, 'party'); NET.sendT = 0; } };
  SFX.talk(); log(`${P.nm} invites you to a party.`, 'party');
}
// ---- trading: with a wanderer next to you in Millbrook, both heroes kept by the realm. Each side offers up to RU.TRADE.N bag items
// and gold, both lock, both accept; the server swaps everything at once (hero.js trCommit). A change to an offer unlocks both sides.
const TRD = { st: null, ask: null, tap: null, tapT: 0 }; // st: the trade as the server last sent it · ask: an open offer to you {from, name, t}
const trEsc = v => String(v ?? '').replace(/[<>&"]/g, '').slice(0, 60);
const trItem = it => it && typeof it === 'object' && RU.SLOT_KEYS.includes(it.slot) ? { ...it, name: trEsc(it.name), g: String(it.g ?? '?').replace(/[<>&]/g, '').slice(0, 2) } : null;
const tradeClose = () => { TRD.st = null; renderTrade(); }; // also without the server: after a lost connection it has no trade left to end
const tradeBtn = () => heroMode() ? '<button data-pa="trade">Trade</button>' : '';
function tradeAsk(P) {
  if (!heroMode()) return log('Trading needs your hero kept by the realm.', 'sys');
  if (TRD.st) return log('You are already trading.', 'sys');
  if (AREA !== '0_0' || Math.hypot(player.x, player.z) >= 40) return log('Trade in Millbrook.', 'sys');
  if (Math.hypot(P.x - player.x, P.z - player.z) > RU.TRADE.R) return log(`Walk closer to ${P.nm} to trade.`, 'sys');
  srvAct({ a: 'tr', v: 'ask', to: P.id });
}
function tradeAskUI(from, nm) {
  if (askOpen()) return log(`${nm} wants to trade: answer the realm's question first.`, 'party');
  const el = $('#pinv'); el.style.display = 'block'; el.dataset.k = 'trade';
  el.innerHTML = `<div>${nm} wants to trade with you.</div><button data-pa="yes">Trade</button><button data-pa="no">No thanks</button>`;
  el.onpointerdown = ev => { ev.stopPropagation(); const b = ev.target.closest('button'); if (!b) return; el.style.display = 'none'; TRD.ask = null;
    srvAct({ a: 'tr', v: b.dataset.pa === 'yes' ? 'yes' : 'no', to: from }); };
}
function tradeMsg(o) {
  if (o.s === 'ask' && typeof o.from === 'string') { const nm = trEsc(o.name).slice(0, 14) || 'A wanderer'; TRD.ask = { from: o.from, name: nm, t: now }; tradeAskUI(o.from, nm); SFX.talk(); log(`${nm} wants to trade with you.`, 'party'); }
  else if (o.s === 'open' && o.me && o.them && Array.isArray(o.me.it) && Array.isArray(o.them.it) && Array.isArray(o.me.is)) {
    if (!TRD.st) log(`Trading with ${trEsc(o.name).slice(0, 14)}. Pick items from your bag, lock, then accept.`, 'sys');
    TRD.st = { name: trEsc(o.name).slice(0, 14), me: { is: o.me.is.filter(i => Number.isInteger(i) && i >= 0 && i < BAG_N), it: o.me.it.slice(0, RU.TRADE.N).map(trItem), g: o.me.g | 0, lock: !!o.me.lock, ok: !!o.me.ok },
      them: { it: o.them.it.slice(0, RU.TRADE.N).map(trItem), g: Math.max(0, o.them.g | 0), lock: !!o.them.lock, ok: !!o.them.ok } };
    renderTrade();
  } else if (o.s === 'end' || o.s === 'done') {
    const was = TRD.st; TRD.st = null; renderTrade();
    if (o.s === 'done') { log(`Trade with ${was ? was.name : 'them'} done.`, 'loot'); toast('Trade done'); SFX.loot(2); }
    else if (typeof o.why === 'string') { log(trEsc(o.why).slice(0, 120), 'sys'); toast(trEsc(o.why).slice(0, 120)); }
  }
}
function renderTrade() {
  const el = $('#trd'); if (!el) return; const S = TRD.st;
  if (!S) { if (el.style.display !== 'none') hideTip(); el.style.display = 'none'; return; }
  const gIn = el.querySelector('input'), typing = gIn && document.activeElement === gIn ? gIn.value : null; // keep what you are typing
  el.style.display = 'block'; const N = RU.TRADE.N, mine = new Set(S.me.is);
  const row = (list, w) => Array.from({ length: N }, (_, i) => slotHTML(list[i] || null, w, i)).join('');
  const st = x => x.ok ? '<span class="ok">✓ accepted</span>' : x.lock ? '<span class="lk">locked</span>' : '<span class="dim2">choosing</span>';
  const both = S.me.lock && S.them.lock;
  const act = S.me.ok ? `<div class="dim2">Waiting for ${S.name} to accept…</div>` : !S.me.lock ? '<button data-tr="lock">Lock my offer</button>' : both ? '<button data-tr="ok" class="go">Accept the trade</button>' : `<div class="dim2">Waiting for ${S.name} to lock…</div>`;
  el.innerHTML = `<div class="ih"><b>TRADE · ${S.name}</b><button data-tr="x" title="Stop trading">✕</button></div>
<div class="trh">${S.name} offers ${st(S.them)}</div><div class="trg">${row(S.them.it, 'trt')}</div><div class="trgd">${S.them.g} gold</div>
<div class="trh">You offer ${st(S.me)}</div><div class="trg">${row(S.me.it, 'trm')}</div>
<div class="trgd">Gold <input type="number" min="0" max="${gold}" step="1" value="${typing ?? S.me.g}" inputmode="numeric"><button data-tr="g">Set</button> <span class="dim2">you have ${gold}</span></div>
<div class="trh">Your bag <span class="dim2">· ${TOUCH() ? 'tap' : 'click'} an item to offer it, again to take it back</span></div>
<div class="trg trb">${bag.map((it, i) => slotHTML(it, 'trb', i).replace('class="is', `class="is${mine.has(i) ? ' sel' : ''}`)).join('')}</div>
<div class="trbt">${act}</div><div class="dim2">Any change to an offer unlocks both sides. Nothing moves until you both accept.</div>`;
  if (typing !== null) { const I = el.querySelector('input'); I.focus(); I.setSelectionRange?.(I.value.length, I.value.length); }
}
const trOf = el => { const S = TRD.st, i = +el.dataset.i; if (!S) return null; return el.dataset.w === 'trb' ? bag[i] : el.dataset.w === 'trm' ? S.me.it[i] : el.dataset.w === 'trt' ? S.them.it[i] : null; };
function tradeSet(is, g) { const S = TRD.st; if (!S) return; srvAct({ a: 'tr', v: 'set', is, g: clamp(Math.floor(g) || 0, 0, gold) }); }
{ const el = $('#trd');
  if (el) {
    el.addEventListener('click', ev => { // on a full click only: a swipe to scroll the panel never changes the offer
      ev.stopPropagation(); const S = TRD.st; if (!S) return;
      const b = ev.target.closest('button'), c = ev.target.closest('.is[data-w]');
      if (b && b.dataset.tr === 'x') { srvAct({ a: 'tr', v: 'x' }); tradeClose(); }
      else if (b && b.dataset.tr === 'lock') srvAct({ a: 'tr', v: 'lock' });
      else if (b && b.dataset.tr === 'ok') srvAct({ a: 'tr', v: 'ok' });
      else if (b && b.dataset.tr === 'g') tradeSet(S.me.is, +el.querySelector('input').value);
      else if (c && trOf(c)) {
        const i = +c.dataset.i, key = c.dataset.w + i;
        if (ev.pointerType === 'touch' && c.dataset.w !== 'trt' && (TRD.tap !== key || performance.now() - TRD.tapT > 1500)) { TRD.tap = key; TRD.tapT = performance.now(); return showTip(trOf(c), ev.clientX, ev.clientY, c.dataset.w); } // touch: the first tap shows the item, the second acts
        TRD.tap = null;
        if (c.dataset.w === 'trt') return showTip(trOf(c), ev.clientX, ev.clientY, 'trt');
        if (c.dataset.w === 'trm') tradeSet(S.me.is.filter((_, k) => k !== i), S.me.g);
        else if (mine(i)) tradeSet(S.me.is.filter(k => k !== i), S.me.g);
        else if (S.me.is.length < RU.TRADE.N) tradeSet([...S.me.is, i], S.me.g); else toast(`At most ${RU.TRADE.N} items`);
      }
      function mine(i) { return S.me.is.includes(i); }
    });
    el.addEventListener('pointerdown', ev => ev.stopPropagation());
    el.addEventListener('pointerover', ev => { if (ev.pointerType === 'touch') return; const c = ev.target.closest('.is[data-w]'), it = c && trOf(c); if (it) showTip(it, ev.clientX, ev.clientY, c.dataset.w); else hideTip(); });
    el.addEventListener('pointerleave', ev => { if (ev.pointerType !== 'touch') hideTip(); });
    el.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Enter' && ev.target.tagName === 'INPUT') { tradeSet(TRD.st ? TRD.st.me.is : [], +ev.target.value); ev.target.blur(); }
      if (ev.key === 'Escape') { ev.target.blur && ev.target.blur(); srvAct({ a: 'tr', v: 'x' }); tradeClose(); } });
  } }
function peerMenu(P) {
  if (askOpen()) return log("Answer the realm's question first.", 'sys');
  if (DU.inv && DU.inv.id === P.id && now - DU.inv.t < 30) return duelAskUI(P); // they challenged you: answer that first
  if (TRD.ask && TRD.ask.from === P.id && now - TRD.ask.t < RU.TRADE.ASK) return tradeAskUI(P.id, TRD.ask.name); // they offered a trade: answer that first
  const el = $('#pinv'); el.style.display = 'block'; el.dataset.k = 'menu';
  const inP = NET.pid && P.pid === NET.pid;
  el.innerHTML = `<div><b>${P.nm}</b> · ${P.role}</div>${inP ? '<div class="dim">In your party</div>' : '<button data-pa="inv">Invite to party</button>'}${duelBtn(P)}${tradeBtn()}<button data-pa="no">Close</button>`;
  el.onpointerdown = ev => { ev.stopPropagation(); const b = ev.target.closest('button'); if (!b) return; el.style.display = 'none'; if (b.dataset.pa === 'inv') invite(P); else if (b.dataset.pa === 'duel') duelAsk(P); else if (b.dataset.pa === 'trade') tradeAsk(P); };
}
function invite(P) { if (!NET.up) return log('You are playing offline.', 'sys'); if (!NET.pid) NET.pid = NET.id; netPub({ t: 'inv', to: P.id, pid: NET.pid }); NET.sendT = 0; log(`You invite ${P.nm} to your party.`, 'party'); }
// ---- duels: challenge a wanderer (Lv within RU.DUEL.LV) by clicking them. The server keeps a duel HP pool for both of you and
// checks every hit (duel.js); your own HP is not touched. Whoever drops to 1 duel HP loses: nobody dies, nobody loses anything.
// While it lasts, the opponent is one more target among the enemies (e.duel), so every attack works on them.
const DU = { foe: null, go: 0, me: 0, mx: 0, cd: -1, inv: null, ring: null, out: 0, endT: -9 }; // inv: an open challenge to you {id, t} · ring: the duel ring · out: your own challenge is open until · endT: when the last duel ended
const duelOk = () => heroMode() && !DU.foe && !player.dead;
{ const b = $('#dquit'); if (b) b.addEventListener('pointerdown', ev => { ev.stopPropagation(); ev.preventDefault(); duelQuit(); }); }
function duelBtn(P) {
  if (!heroMode()) return '';
  if (DU.foe) return '<div class="dim">You are in a duel</div>';
  return Math.abs((P.lv || 1) - lvl) > RU.DUEL.LV ? `<div class="dim">Too far apart in level to duel (${RU.DUEL.LV} at most)</div>` : '<button data-pa="duel">Challenge to a duel</button>';
}
function duelAsk(P) {
  if (!duelOk()) return;
  if (Math.hypot(P.x - player.x, P.z - player.z) > RU.DUEL.R) return log(`Walk closer to ${P.nm} to challenge them.`, 'sys');
  netPub({ t: 'dq', to: P.id }); channel = null; DU.out = now + RU.DUEL.OPEN; // the server answers with the challenge (dI), or tells us why not; no scroll while it is open
}
function duelMsg(o) {
  const me = NET.id, mine = o.a === me || o.b === me, other = o.a === me ? o.b : o.a, P = NET.peers.get(other), nm = P ? P.nm : 'A wanderer';
  if (!mine) { if (o.t === 'de' && o.w) { const W = NET.peers.get(o.w), L = NET.peers.get(o.l); if (W && L) log(`${W.nm} beats ${L.nm} in a duel.`, 'sys'); } return; }
  if (o.t === 'dI') {
    if (o.a === me) { log(`You challenge ${nm} to a duel…`, 'party'); return; }
    if (!P) return;
    DU.inv = { id: other, t: now }; SFX.talk();
    const el = $('#pinv');
    if (el.style.display === 'block' && el.dataset.k === 'party') log(`${nm} challenges you to a duel: click them to answer.`, 'party');
    else { log(`${nm} challenges you to a duel.`, 'party'); duelAskUI(P); }
  } else if (o.t === 'ds') {
    if (!P || DU.foe || !num(o.ha, 1e5) || !num(o.hb, 1e5) || !num(o.go, 10)) return;
    const mx = o.a === me ? o.hb : o.ha;
    DU.me = DU.mxMe = o.a === me ? o.ha : o.hb; DU.go = now + o.go; DU.cd = -1;
    DU.foe = { duel: 1, id: other, peer: P, name: nm, lv: P.lv || 1, hp: mx, maxHp: mx, x: P.x, z: P.z, h: P.h, r: .5, rise: 1, dead: 0, kx: 0, kz: 0, base: 1, kind: 'duel', state: 'chase', hx: P.x, hz: P.z, label: document.createElement('div') };
    enemies.push(DU.foe); DU.inv = null; if (!['party', 'offline'].includes($('#pinv').dataset.k)) $('#pinv').style.display = 'none';
    if (num(o.cx, 3000) && num(o.cz, 3000) && num(o.r, 100) && o.r > 2) duelRingMake(o.cx, o.cz, o.r);
    const AR = ARENA_RINGS.find(m => Math.hypot(m.x - o.cx, m.z - o.cz) < .5);
    log(`A duel with ${nm} begins${AR ? ' in ' + AR.n : ''}: down to 1 HP wins. Stay inside the ring: whoever leaves it loses. /yield gives up.`, 'party'); toast('Stay inside the ring');
  } else if (o.t === 'ph') {
    if (!DU.foe || !num(o.d, 1e5) || !num(o.hp, 1e5)) return;
    if (o.b === me) { DU.me = o.hp; dmgText(player.x, 2.3, player.z, '-' + o.d, '#ff9a6a'); flash(player.h, .9); setTimeout(() => flash(player.h, 0), 120); SFX.hurt(); buzz(30); shake = Math.max(shake, .2); log(`${nm} hits you for ${o.d} (duel)`, 'dmg-in'); }
    else { DU.foe.hp = o.hp; const F = DU.foe, c = o.c === 1; dmgText(F.x, 2.4, F.z, c ? o.d + '!' : o.d, c ? '#ffcf3a' : '#ffe9a0', c); }
  } else if (o.t === 'de') duelEnd(o.w === me ? 'win' : o.w ? 'lose' : 'draw', o.why);
}
// the realm did not keep this hero (played offline, after the move to the server closed): it is never replaced without the player's choice
const askOpen = () => { const e = $('#pinv'); return e.dataset.k === 'offline' && e.style.display === 'block'; }; // every other panel waits while the realm asks
const pinvHide = () => { const e = $('#pinv'); if (e.dataset.k !== 'offline') e.style.display = 'none'; }; // the realm's question stays until the player answers it
function offlineAsk(o) {
  NET.noHero = true; const el = $('#pinv'), n = String(o.name || player.name).replace(/[^A-Za-z0-9 '\-\u00c0-\u017f]/g, '').slice(0, 14) || 'Your hero', L = o.lvl | 0 || lvl; el.style.display = 'block'; el.dataset.k = 'offline';
  el.innerHTML = `<div>The realm does not know ${n} (Lv ${L}): this hero was played offline.</div><div class="dim">Keep playing here without the server, or start a new level-1 hero in the realm. That replaces ${n} in this browser.</div><button data-pa="keep">Keep playing here</button><button data-pa="new">New hero in the realm</button>`;
  el.onpointerdown = ev => { ev.stopPropagation(); const b = ev.target.closest('button'); if (!b) return; el.style.display = 'none'; el.dataset.k = '';
    if (b.dataset.pa === 'keep') { try { localStorage.setItem('pg.online', '0'); } catch (e) {} log(`${n} stays offline: your progress is kept in this browser.`, 'sys'); }
    else if (b.dataset.pa === 'new') { try { localStorage.setItem('pg.save2.offline', JSON.stringify(saveData())); } catch (e) {} NET.noHero = false; NET.wantFresh = true; NET.freshSent = false; NET.helloT = 0; heroHello(); } };
}
function duelAskUI(P) {
  if (askOpen()) return log(`${P.nm} challenges you to a duel: answer the realm's question first.`, 'party');
  const el = $('#pinv'); el.style.display = 'block'; el.dataset.k = 'duel';
  el.innerHTML = `<div>${P.nm} (Lv ${P.lv || 1}) challenges you to a duel.</div><div class="dim">To 1 HP: nobody dies or loses anything.</div><button data-pa="yes">Accept</button><button data-pa="no">No thanks</button>`;
  el.onpointerdown = ev => { ev.stopPropagation(); const b = ev.target.closest('button'); if (!b) return; el.style.display = 'none'; DU.inv = null;
    if (b.dataset.pa === 'yes' && duelOk() && NET.peers.has(P.id)) { channel = null; netPub({ t: 'da', to: P.id }); } else if (b.dataset.pa === 'no') netPub({ t: 'dn', to: P.id }); };
}
// a hit on the opponent: the duel scale (half, crits x1.4), then the server decides what lands
function duelHit(e, d, src) {
  if (now < DU.go) return;
  const k = src ? HIT_KEY[src] : 'melee'; if (!k) return;
  const crit = isCrit(); d = Math.max(1, Math.round(d * (crit ? RU.DUEL.CRIT : 1) * RU.DUEL.MUL));
  netPub({ t: 'pd', to: e.id, k, d, c: crit ? 1 : 0 });
  lastHit = e; lastHitT = now; hitstop = Math.max(hitstop, crit ? .07 : .04); shake = Math.max(shake, crit ? .3 : .12); SFX.hit(crit); buzz(crit ? 20 : 10);
  punchCam(e.x - player.x, e.z - player.z, crit ? .3 : .12); emit(e.x, 1.1, e.z, { n: crit ? 24 : 10, color: [1, .85, .5], size: 14, life: .45, speed: 3 });
  // the number itself comes back from the server (ph, with our crit flag): it may cut a hit down
}
function duelEnd(res, why) {
  const F = DU.foe; if (!F) return; DU.foe = null; duelRingDrop(); DU.out = 0; DU.endT = now; tpCool = Math.max(tpCool, now + 3);
  const i = enemies.indexOf(F); if (i >= 0) enemies.splice(i, 1);
  if (chase === F) chase = null; if (aimEnemy === F) aimEnemy = null; if (lastHit === F) lastHit = null;
  const who = res === 'win' ? 'they' : 'you', why2 = why === 'gave up' ? ` (${who} gave up)` : why === 'left' ? ` (${who} left)` : why === 'ring' ? ` (${who} left the ring)` : why === 'time' ? ' (time is up)' : '';
  const t = res === 'win' ? `You win the duel against ${F.name}${why2}!` : res === 'lose' ? `${F.name} wins the duel${why2}.` : res === 'draw' ? `The duel with ${F.name} is a draw${why2}.` : `The duel with ${F.name} is over.`;
  toast(t); log(t, 'party'); if (res === 'win') { SFX.level && SFX.level(); emit(player.x, 1.4, player.z, { n: 60, color: [1, .85, .4], size: 16, life: .8, speed: 4 }); }
}
// the duel ring: DUEL.FAR across, around where the duel started (the server's numbers). Drawn on the ground; walking, a dash,
// a Blink or a Leap stop at its edge. Whoever is out of it loses (the server checks); a teleport far away is not pulled back.
// a ribbon on the ground around (x, z): dashed (every other piece) for a duel, so it never reads as a path; whole for the arena's chalk
function groundRing(x, z, r, dashed, color, op, y = .09) {
  const N = 160, w = .16, pos = [], idx = [];
  for (let i = 0; i <= N; i++) { const a = i / N * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    for (const rr of [r - w, r + w]) { const px = x + c * rr, pz = z + s * rr; pos.push(px, heightAt(px, pz) + y, pz); }
    if (i < N && (!dashed || i % 2 === 0)) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, side: THREE.DoubleSide, depthWrite: false }));
  scene.add(m); return m;
}
function duelRingMake(x, z, r) { duelRingDrop(); DU.ring = { x, z, r, m: groundRing(x, z, r, true, 0xffd36a, .85), warn: 0 }; }
// the Tourney Field: its duel rings drawn in chalk; challenge someone while you both stand in one and the duel is fought there
const ARENA_RINGS = ATILE ? (ATILE.marks || []).filter(m => m.duel === true && num(m.x, 3000) && num(m.z, 3000) && num(m.r, 100)) : [];
for (const m of ARENA_RINGS) groundRing(m.x, m.z, m.r, false, 0xf2ead8, .45, .07);
function duelRingDrop() { const R = DU.ring; if (!R) return; scene.remove(R.m); R.m.geometry.dispose(); R.m.material.dispose(); DU.ring = null; }
function duelRingKeep() {
  const R = DU.ring; if (!R) return; R.m.material.opacity = .6 + .3 * Math.sin(now * 4); if (player.dead) return;
  const dx = player.x - R.x, dz = player.z - R.z, d = Math.hypot(dx, dz), lim = R.r - .4;
  if (d <= lim || d > R.r + 8) return; // inside, or far off after a teleport (that already left the ring)
  player.x = R.x + dx / d * lim; player.z = R.z + dz / d * lim; moveTarget = null; walkTo = null; chase = null;
  if (player.leap) { player.leap.x1 = player.x; player.leap.z1 = player.z; }
  if (now > R.warn) { R.warn = now + 2; toast('The edge of the duel ring'); }
}
function duelNo() { if (now > (duelNo.t || 0)) { duelNo.t = now + 2; toast('Not during a duel: give up first (/yield)'); } } // stairs, gates and the portal wait until the duel is over
function duelQuit() { if (DU.foe) { netPub({ t: 'dx' }); log('You give up the duel.', 'party'); } else log('You are not in a duel.', 'sys'); }
function duelTick() {
  const bar = $('#duel'); if (!bar) return;
  document.body.classList.toggle('duel', !!DU.foe); // on a phone, toasts move below the duel bar
  if (!DU.foe) { bar.style.display = 'none'; return; }
  if (!srvWorld()) return duelEnd(null, 'left');
  DU.foe.lv = DU.foe.peer.lv || DU.foe.lv;
  bar.style.display = 'block';
  const c = Math.ceil(DU.go - now); if (c !== DU.cd) { DU.cd = c; bar.querySelector('.dt span').textContent = c > 0 ? `⚔ DUEL · ${c}` : c > -2 ? '⚔ DUEL · FIGHT!' : '⚔ DUEL'; if (c > 0) SFX.talk(); }
  bar.querySelector('.dme i').style.width = DU.me / DU.mxMe * 100 + '%'; bar.querySelector('.dme b').textContent = `You ${DU.me}`;
  bar.querySelector('.dfo i').style.width = DU.foe.hp / DU.foe.maxHp * 100 + '%'; bar.querySelector('.dfo b').textContent = `${DU.foe.name} ${DU.foe.hp}`;
}
function command(txt) {
  const [c, ...rest] = txt.slice(1).split(' '), arg = rest.join(' ').trim();
  if (c === 'invite' || c === 'inv') { const P = [...NET.peers.values()].find(P => (P.nm || '').toLowerCase() === arg.toLowerCase()); if (P) invite(P); else log(`Nobody called "${arg}" is nearby.`, 'sys'); }
  else if (c === 'leave') { if (NET.pid) { NET.pid = null; NET.sendT = 0; log('You leave the party.', 'party'); } }
  else if (c === 'p') { if (!NET.pid) return log('You are not in a party.', 'sys'); log(`[Party] ${player.name}: ${arg}`, 'party'); netPub({ t: 'pc', pid: NET.pid, n: player.name, m: arg.slice(0, 120) }); }
  else if (c === 'yield' || c === 'giveup') duelQuit();
  else if (c === 'dev' && NET.dev) toggleDev();
  else if (c === 'who') log(`Online: ${[player.name, ...[...NET.peers.values()].map(P => P.nm)].join(', ')}`, 'sys');
  else log('Commands: /invite name · /leave · /p message (party chat) · /yield (give up a duel) · /who', 'sys');
}
// ---------- developers' test tools (F9, the DEV button or /dev): only for a hero the server knows is played with a developer's key ----------
const DEV = { god: false, tiles: null, ask: false };
function devUi() {
  let b = $('#devbtn');
  if (NET.dev && !b) {
    b = document.createElement('button'); b.className = 'box'; b.id = 'devbtn'; b.title = 'Dev tools (F9)'; b.innerHTML = '<span style="font-size:9px;color:#c8a0ff">DEV</span>';
    b.addEventListener('pointerdown', ev => { ev.preventDefault(); ev.stopPropagation(); $('#menu').classList.remove('open'); toggleDev(); }); $('#menu').appendChild(b);
    log('Dev tools are on for this hero: F9, the DEV button or /dev.', 'sys');
  }
  if (b) b.style.display = NET.dev ? '' : 'none';
  if (!NET.dev) { DEV.god = false; if ($('#devp')) $('#devp').style.display = 'none'; }
}
function toggleDev(force) {
  if (!NET.dev) return;
  let el = $('#devp');
  if (!el) {
    el = document.createElement('div'); el.id = 'devp'; el.className = 'box';
    el.style.cssText = 'position:fixed;left:50%;top:70px;transform:translateX(-50%);width:420px;max-width:calc(100% - 16px);max-height:calc(100% - 160px);overflow:auto;display:none;z-index:7;padding:8px 10px 10px;font:11px var(--mono);color:#ddd';
    el.addEventListener('keydown', ev => ev.stopPropagation()); el.addEventListener('pointerdown', ev => ev.stopPropagation());
    el.addEventListener('click', ev => { const B = ev.target.closest('button'); if (B) devDo(B.dataset.d, B.dataset.n); });
    document.body.appendChild(el);
  }
  const on = force ?? el.style.display !== 'block'; closePanels(on ? 'dev' : null); el.style.display = on ? 'block' : 'none'; if (on) renderDev();
}
function renderDev() {
  const el = $('#devp'); if (!el) return;
  const bt = (d, n, t) => `<button data-d="${d}" data-n="${n}" style="background:#151515;border:1px solid var(--line);color:#ddd;font:11px var(--mono);cursor:pointer;padding:2px 6px;margin:2px">${t}</button>`;
  const sec = t => `<div style="color:#8a8678;letter-spacing:.1em;margin:8px 0 3px">${t}</div>`;
  const tiles = DEV.tiles ? DEV.tiles.map(([id, n]) => bt('go', id, (id === AREA ? '• ' : '') + n)).join('') : '<span style="color:#6a6658">looking for areas…</span>';
  el.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--line);padding-bottom:4px;color:#c8a0ff;letter-spacing:.04em"><b>DEV TOOLS</b>${bt('close', 0, '✕')}</div>` +
    `<div style="color:#8a8678;margin-top:4px">Only for this hero. Every change is in the server log.</div>` +
    sec('YOU') + bt('god', 0, `God mode: ${DEV.god ? 'ON' : 'off'}`) + bt('heal', 0, 'Full HP + mana') + bt('town', 0, 'To Millbrook') +
    sec(`LEVEL (now ${lvl})`) + [1, 5, 10, 20, 30, 40, 50].map(n => bt('lvl', n, n)).join('') +
    sec('GOLD') + [1000, 10000, 100000].map(n => bt('gold', n, '+' + n)).join('') +
    sec('ITEMS (your level)') + RARITY.slice(0, 5).map((R0, i) => bt('item', i, `<span style="color:${R0.css}">${R0.n}</span>`)).join('') + bt('cset', 0, 'Class-set piece') +
    sec('SKILLS (all)') + [1, 10, 20, 30].map(n => bt('sk', n, 'Lv ' + n)).join('') +
    sec('SUPPLIES') + bt('mats', 0, '+25 every material') + bt('pots', 0, '20 of each potion') + bt('embers', 0, '+50 stored embers') +
    sec('WORLD') + bt('respawn', 0, 'Respawn camps + gathering spots here') +
    sec('TRAVEL') + tiles;
  if (!DEV.tiles) devTiles();
}
async function devTiles() { // the areas that exist: Millbrook and every map tile that answers (a host that answers every path with a page does not count)
  if (devTiles.busy) return; devTiles.busy = true;
  const ids = []; for (let x = -3; x <= 5; x++) for (let z = -3; z <= 3; z++) if (x || z) ids.push(x + '_' + z);
  const got = await Promise.all(ids.map(id => fetch(`./tiles/${id}/tile.json`).then(r => r.ok && /json/.test(r.headers.get('content-type') || '') ? r.json() : null).then(j => j ? [id, String(j.name || id).replace(/[<>&"]/g, '')] : null, () => null)));
  DEV.tiles = [['0_0', 'Millbrook'], ...got.filter(Boolean)]; devTiles.busy = false; renderDev();
}
function devDo(d, v) {
  if (!NET.dev) return; const n = +v || 0;
  if (d === 'close') return toggleDev(false);
  if (d === 'god') { DEV.god = !DEV.god; toast(DEV.god ? 'God mode on' : 'God mode off'); }
  else if (d === 'heal') { recalc(); player.hp = player.maxHp; player.mp = player.maxMp; }
  else if (d === 'town') { if (ATILE) travel('0_0', 0, 5, 'Millbrook'); else teleport(0, 5); }
  else if (d === 'go') { const T = DEV.tiles && DEV.tiles.find(t => t[0] === v); if (T) { if (T[0] === AREA) teleport(0, 5); else travel(T[0], 0, 5, T[1]); } }
  else { DEV.ask = true; srvAct({ a: 'dev', v: d, n }); }
  renderDev();
}
function netStart() {
  if (NET.c || NET.loading || Q.has('offline')) return; NET.loading = true;
  const go = () => {
    try {
      const c = NET.c = mqtt.connect(NET.url, { clientId: 'pg_' + NET.id, keepalive: 30, reconnectPeriod: 5000, connectTimeout: 10000, clean: true, will: { topic: TOP + 'p/' + NET.id, payload: '{"bye":1}', qos: 0, retain: false } });
      c.on('connect', () => { if (TRD.st) tradeClose(); TRD.ask = null; NET.hero = false; NET.helloT = 0; if (!NET.up) log('Connected. Other wanderers in the realm can see you (Enter to chat).', 'sys'); NET.up = true; c.subscribe([TOP + 'p/+', TOP + 'chat', TOP + 'trade', MT, TOP + 'u/' + NET.id]); NET.sendT = 0; onlineTab(); });
      c.on('close', () => { if (TRD.st) tradeClose(); if (NET.up) log('Lost the connection to the other wanderers; retrying…', 'sys'); NET.up = false; onlineTab(); });
      c.on('error', () => {});
      c.on('message', (t, m) => { try { netMsg(t, m.toString()); } catch (e) {} });
    } catch (e) { log('Could not connect; playing offline.', 'sys'); }
  };
  if (window.mqtt) return go();
  const sc = document.createElement('script'); sc.src = 'lib/mqtt.min.js'; sc.onload = go; sc.onerror = () => log('Could not load the network library; playing offline.', 'sys'); document.head.appendChild(sc);
}
function onlineTab() { const el = $('#onl'); if (el) el.innerHTML = NET.up ? `<i>Online: </i>${NET.peers.size + 1}` : NET.c ? '<i>Connecting</i>…' : '<i>Offline</i><s>–</s>'; } /* a narrow phone shows only the number (the words are <i>) */
const fin = (v, m) => Number.isFinite(v) && Math.abs(v) < m;
function netMsg(t, raw) {
  if (t === TOP + 'u/' + NET.id) return raw.length < 70000 && heroMsg(JSON.parse(raw));
  if (t === TOP + 'trade') return raw.length <= TRADE_MAX && offerMsg(JSON.parse(raw));
  if (raw.length > 6000 || (t !== MT && raw.length > 400)) return;
  if (t === MT) return monMsg(JSON.parse(raw));
  if (t === TOP + 'chat') { const d = JSON.parse(raw); if (!d || d.id === NET.id || typeof d.t !== 'string') return; const n = cleanName(d.n) || 'Wanderer', txt = String(d.t).slice(0, 120); log(`${n}: ${txt}`, 'chat'); const P = NET.peers.get(d.id); if (P) { P.bub.textContent = txt; P.bubT = now + 6; } return; }
  const id = t.slice((TOP + 'p/').length); if (!id || id === NET.id || id.length > 16) return;
  if (!raw) return dropPeer(id);
  const d = JSON.parse(raw); if (d.bye) return dropPeer(id);
  if (!fin(d.x, 3000) || !fin(d.z, 3000)) return;
  if ((typeof d.ar === 'string' ? d.ar : '0_0') !== AREA) return NET.peers.has(id) && dropPeer(id); // in another area
  let P = NET.peers.get(id), c = CLASSES[d.c] ? d.c : 'turf';
  if (P && P.c !== c) { dropPeer(id); P = null; }
  if (!P) {
    if (NET.peers.size >= 40) return;
    const h = heroMesh(c); scene.add(h.g); if (m3dOn && MD.hasModel(c) && !MD.isReady(c)) MD.loadClass(c).then(upgradePeers);
    const label = document.createElement('div'); label.className = 'lbl peer'; label.innerHTML = '<div class="bub"></div><span class="pn"></span><div class="role"></div><div class="hb"><i></i></div>'; $('#labels').appendChild(label);
    P = { id, c, h, label, bub: label.firstChild, x: d.x, z: d.z, f: 0, bubT: 0 }; NET.peers.set(id, P); h.g.position.set(d.x, heightAt(d.x, d.z), d.z);
    log(`${cleanName(d.n) || 'A wanderer'} is in the realm.`, 'sys'); onlineTab();
  }
  P.tx = d.x; P.tz = d.z; P.tf = fin(d.f, 100) ? d.f : 0; P.m = !!d.m; P.seen = now; P.lv = fin(d.l, 100) ? d.l | 0 : 1; P.pid = typeof d.p === 'string' && d.p.length < 20 ? d.p : null; P.label.classList.toggle('party', !!NET.pid && P.pid === NET.pid); P.hp = fin(d.h, 2) ? d.h : 1; if (d.a) P.h.punchL = d.a === 2; if (d.a && (d.q === undefined || d.q !== P.q)) { P.atk = now; P.q = d.q; P.akD = fin(d.k, 1) ? Math.min(.8, Math.max(.2, d.k)) : .4; P.h.style = typeof d.y === 'string' && Object.hasOwn(MD.STYLE, d.y) ? d.y : null; } P.atk = P.atk || -9; P.dead = !!d.d; // a: 1 = attack (right fist), 2 = left fist; older clients only check that a is set
  const ik = v => typeof v === 'string' && /^[a-z0-9-]{1,40}$/.test(v) ? v : ''; P.wk = { w: ik(d.w), o: ik(d.o), h: ik(d.hk) }; P.bare = d.b === 1; // the item model keys (o: off-hand, hk: head; k is the attack length); b: no weapon (fists); older clients never send them
  if (typeof d.g === 'string' && /^[0-3]{7}$/.test(d.g)) { P.gc = d.g; dress(P.h, c, d.g, P.wk, P.bare); }
  const u = typeof d.u === 'string' && /^[0-5]{7}$/.test(d.u) ? d.u : ''; if (u !== (P.uc || '')) { P.uc = u; P.ug = u ? glowGear(u) : null; } // u: the Forge glow per slot (older clients never send it)
  const nm = cleanName(d.n) || 'Wanderer', dv = d.dv === 1 && srvWorld(), role = `${dv ? 'DEV · ' : ''}Lv ${fin(d.l, 100) ? d.l | 0 : 1} ${CLASSES[c].n}`; P.label.classList.toggle('dev', dv); // only our own server (it runs the world) lets just developers send dv
  if (P.nm !== nm) { P.nm = nm; P.label.querySelector('.pn').textContent = nm; } if (P.role !== role) { P.role = role; P.label.querySelector('.role').textContent = role; }
}
function dropPeer(id) { const P = NET.peers.get(id); if (!P) return; if (DU.foe && DU.foe.id === id) duelEnd(null, 'left'); scene.remove(P.h.g); glowDispose(P.h); MD.disposeRig(P.h); P.label.remove(); NET.peers.delete(id); log(`${P.nm || 'A wanderer'} has left.`, 'sys'); onlineTab(); }
function netTick(dt) {
  for (const P of NET.peers.values()) {
    if (now - P.seen > 9) { dropPeer(P.id); continue; }
    const k = Math.min(1, dt * 8), ox = P.x, oz = P.z; P.x = lerp(P.x, P.tx, k); P.z = lerp(P.z, P.tz, k);
    if (Math.hypot(P.tx - P.x, P.tz - P.z) > 30) { P.x = P.tx; P.z = P.tz; }
    const sp = Math.hypot(P.x - ox, P.z - oz) / Math.max(dt, 1e-3), g = P.h.g;
    g.position.set(P.x, Math.max(heightAt(P.x, P.z), inDun(P.x) ? 0 : WL - .35), P.z); g.rotation.y = lerpAngle(g.rotation.y, P.tf, Math.min(1, dt * 10));
    g.rotation.z = P.dead ? Math.PI / 2 : 0;
    const pd = P.akD || .4, ak = now - P.atk < pd ? (now - P.atk) / pd : 0; if (!ak && P.h.style) P.h.style = null; P.h.far = Math.hypot(P.x - player.x, P.z - player.z) > 30; animate(P.h, P.m ? Math.max(sp, 3) : 0, dt, ak); forgeTick(P.h, P.ug || GLOW_NONE, dt);
    const pr = project(P.x, 3.4, P.z), dd = Math.hypot(P.x - player.x, P.z - player.z);
    P.label.style.left = pr.x + 'px'; P.label.style.top = pr.y + 'px'; P.label.style.display = pr.vis && dd < 45 ? '' : 'none';
    P.bub.style.display = now < P.bubT ? '' : 'none'; P.label.lastChild.firstChild.style.width = P.hp * 100 + '%';
  }
  if (!NET.up) return;
  NET.sendT -= dt;
  if (NET.sendT <= 0) {
    const moving = player.moving || now - Math.max(player.swingT, player.shotT || -9) < .4, atkOn = now - Math.max(player.swingT, player.shotT || -9) < .5; NET.sendT = moving ? .2 : 1.5;
    NET.c.publish(TOP + 'p/' + NET.id, JSON.stringify({ n: player.name, dv: NET.dev ? 1 : undefined, c: cls, l: lvl, x: +player.x.toFixed(2), z: +player.z.toFixed(2), ar: AREA === '0_0' ? undefined : AREA, f: +player.face.toFixed(2), m: player.moving ? 1 : 0, a: now - (bare() ? player.punchT || -9 : Math.max(player.swingT, player.shotT || -9)) < .3 ? (bare() && player.h.punchL ? 2 : 1) : 0, h: +(player.hp / player.maxHp).toFixed(2), d: player.dead ? 1 : 0, p: NET.pid || undefined, g: RU.gearCode(gear), u: glowCode(gear), w: MD.itemKey(gear.weapon) || undefined, o: MD.itemKey(gear.offhand) || undefined, hk: MD.itemKey(gear.head) || undefined, b: gear.weapon ? undefined : 1,
      y: atkOn && player.h.style || undefined, k: atkOn ? +((player.swingT >= (player.shotT || -9) ? player.swingDur : player.shotDur) || .3).toFixed(2) : undefined, q: atkOn ? (player.atkN || 0) % 100 : undefined })); // y/k/q: blow or cast pose, its length, attack number
  }
  NET.snapT = (NET.snapT || 0) - dt; if (NET.snapT <= 0) { NET.snapT = .2; netSnap();
  }
}
function say(txt) {
  txt = String(txt || '').replace(/\s+/g, ' ').trim().slice(0, 120); if (!txt) return;
  if (txt[0] === '/') { if (chOn() === 't') chTab('g'); return command(txt); } /* a command answers in General */
  if (chOn() === 't') return sayTrade(txt);
  if (now - NET.chatT < 1.2) { log('You are speaking too fast.', 'sys'); return; }
  NET.chatT = now; log(`${player.name}: ${txt}`, 'chat me'); meBub.textContent = txt; meBub.t = now + 6;
  if (NET.up) NET.c.publish(TOP + 'chat', JSON.stringify({ id: NET.id, n: player.name, t: txt })); else log('(nobody hears you: you are playing offline)', 'sys');
}
addEventListener('pagehide', () => { if (NET.up) NET.c.publish(TOP + 'p/' + NET.id, '{"bye":1}'); });
// ---------- the Trade tab: offers on their own channel (TOP + 'trade'), one per TRADE_GAP seconds a player (the server drops faster ones too),
// with up to LINK_MAX items linked by shift-click or the bag's Link button; a link shows the item's tooltip
const TRADE_GAP = 10, LINK_MAX = 3, TRADE_MAX = 2500, TCH = { links: [], pick: false, seen: new Map(), tip: false };
function sayTrade(txt) {
  if (!NET.up) { log('(nobody sees your offer: you are playing offline)', 'sys trade'); return 'keep'; }
  const w = TRADE_GAP - (now - (NET.tradeT ?? -99)); if (w > 0) { log(`You can post in Trade again in ${Math.ceil(w)} s.`, 'sys trade'); return 'keep'; }
  const its = TCH.links.filter(L => txt.includes(L.tag)).map(L => L.it), msg = JSON.stringify({ id: NET.id, n: player.name, t: txt, it: its.length ? its : undefined });
  if (new TextEncoder().encode(msg).length > TRADE_MAX) { log('That offer is too long: link fewer items.', 'sys trade'); return 'keep'; }
  NET.tradeT = now; tradeLine(player.name, txt, its, true); NET.c.publish(TOP + 'trade', msg);
}
function offerMsg(d) {
  if (!d || typeof d !== 'object' || typeof d.id !== 'string' || d.id === NET.id || typeof d.t !== 'string') return;
  const last = TCH.seen.get(d.id); if (last !== undefined && now - last < TRADE_GAP - 1) return; if (TCH.seen.size > 500) TCH.seen.clear(); TCH.seen.set(d.id, now);
  const txt = d.t.replace(/\s+/g, ' ').trim().slice(0, 120); if (!txt) return;
  tradeLine(cleanName(d.n) || 'Wanderer', txt, (Array.isArray(d.it) ? d.it.slice(0, LINK_MAX) : []).map(linkItem).filter(Boolean), false);
}
// one Trade line: the text, each [item] in it a link (an item not found in the text is linked at the end)
function tradeLine(n, txt, its, me) {
  const el = document.createElement('div'); el.className = 'chat trade' + (me ? ' me' : ''); el._its = its; el.append(n + ': ');
  const lnk = k => { const s = document.createElement('span'); s.className = 'lnk'; s.dataset.k = k; s.textContent = `[${its[k].name}]`; s.style.color = RARITY[its[k].rar].css; return s; };
  const left = its.map((_, k) => k); let rest = txt;
  for (;;) { let bi = -1, bk = -1; for (const k of left) { const i = rest.indexOf(`[${its[k].name}]`); if (i >= 0 && (bi < 0 || i < bi)) { bi = i; bk = k; } } if (bk < 0) break; el.append(rest.slice(0, bi), lnk(bk)); rest = rest.slice(bi + its[bk].name.length + 2); left.splice(left.indexOf(bk), 1); }
  el.append(rest); for (const k of left) el.append(' ', lnk(k));
  const L = $('#log'); L.appendChild(el); trimLog(L, true); if (!me) chNew('t');
}
// a linked item from another player: only what a tooltip shows, rebuilt from the rules where it can be (class sets, ember gear);
// a name keeps only letters, digits and a few marks, so nothing from the message ever lands in the page as markup
function linkItem(it) {
  if (!it || typeof it !== 'object' || !RU.SLOT_KEYS.includes(it.slot)) return null;
  const int = (v, lo, hi) => Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : lo, up = int(it.up, 0, RU.FORGE_MAX);
  const CS = RU.CLASS_SETS.find(S => S.id === it.set); if (CS) return RU.classSetPiece(null, CS.cls, CS.t, it.slot, 0, up);
  if (it.em !== undefined) { const e = RU.emberItem(String(it.em), int(it.ilvl, 1, RU.MAXLV), 0); return e && e.slot === it.slot ? (up ? RU.upgradeItem(e, up) : e) : null; }
  const st = o => { const s = {}; if (o && typeof o === 'object') for (const k of Object.keys(o)) if (RU.STAT_KEYS.includes(k) && Number.isFinite(o[k]) && o[k] > 0) s[k] = RU.FLAGS.includes(k) ? 1 : Math.min(400, Math.round(o[k])); return s; };
  const o = { id: 0, name: String(it.name || '').replace(/ \+\d+$/, '').replace(/[^A-Za-z0-9 '\-,.:\u00C0-\u017F]/g, '').trim().slice(0, 60) || 'Item', slot: it.slot, g: String(it.g || '?').slice(0, 2), rar: int(it.rar, 0, 4), ilvl: int(it.ilvl, 1, RU.MAXLV), stats: st(it.stats) };
  if (typeof it.set === 'string' && RU.setById(it.set)) o.set = it.set;
  if (typeof it.cls === 'string' && Object.hasOwn(CLASSES, it.cls)) o.cls = it.cls;
  if (it.req) o.req = int(it.req, 1, RU.MAXLV);
  if (!up) return o;
  const bs = st(it.bs); return Object.keys(bs).length ? RU.upgradeItem({ ...o, stats: bs }, up) : { ...o, name: o.name + ' +' + up, up };
}
// link an item of your own: its name goes into the Trade box, the item rides along with the offer
function linkPick(it) {
  linkMode(false); if (!it) return;
  const I = $('#say'), tag = `[${it.name}]`;
  if (TCH.links.length >= LINK_MAX) { toast(`At most ${LINK_MAX} items in one offer`); return; }
  if (I.value.length + tag.length + 1 > 120) { toast('No room for another item in this offer'); return; }
  const { id, ...x } = it; TCH.links.push({ tag, it: x }); chTab('t');
  I.value = (I.value && !I.value.endsWith(' ') ? I.value + ' ' : I.value) + tag + ' '; I.focus(); setTimeout(() => I.focus(), 0); /* the click that linked it would take the focus back */
}
function linkMode(on) { TCH.pick = on; const b = document.querySelector('#inv [data-a="link"]'); if (b) { b.classList.toggle('on', on); b.textContent = on ? (TOUCH() ? 'Tap an item to link it (tap here to stop)' : 'Click an item to link it (click here to stop)') : 'Link an item in Trade'; } }
{
  const I = $('#say'); if (matchMedia('(pointer:coarse)').matches) I.placeholder = 'tap to chat';
  I.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { if (say(I.value) !== 'keep') { I.value = ''; TCH.links = []; I.blur(); } } if (e.key === 'Escape') { I.value = ''; TCH.links = []; I.blur(); } });
  $('#chat .tabs').addEventListener('pointerdown', e => { const b = e.target.closest('b[data-ch]'); if (!b) return; e.stopPropagation(); chTab(b.dataset.ch); });
  I.addEventListener('pointerdown', e => e.stopPropagation());
}
// ---------- settings ----------
function toggleSet(force) {
  const el = $('#set'), on = force ?? el.style.display !== 'block'; closePanels(on ? 'set' : null); el.style.display = on ? 'block' : 'none'; if (!on) { binding = null; return; }
  const top = el.scrollTop;
  const tok = localStorage.getItem('pg.token');
  el.innerHTML = `<div class="ih"><b>SETTINGS</b><button data-a="close">✕</button></div>
  <label>Sound <input type="range" min="0" max="1" step=".05" value="${SFX.vol}" data-s="vol"></label>
  <label>Music <input type="range" min="0" max="1" step=".05" value="${SFX.mvol}" data-s="mvol"></label>
  <div class="row">Graphics ${[['auto', 'auto'], ['high', 'high (pc)'], ['low', 'low (phone)']].map(([m, n]) => `<button data-q="${m}" class="${qMode === m ? 'on' : ''}">${n}</button>`).join('')}</div>
  <div class="dim">Now: ${TIER === 'hi' ? 'high' : 'low'} detail.${COARSE ? ' A touch screen always uses low detail.' : ' Model detail, sharpness and shadows change after a reload.'}</div>
  <div class="row">Heroes ${['auto', '3d', 'simple'].map(m => `<button data-m3d="${m}" class="${m3dMode === m ? 'on' : ''}">${m}</button>`).join('')}</div>
  <div class="row">View <button data-v="mute" class="${SFX.muted ? 'on' : ''}">Mute</button><button data-v="fps" class="${showFps ? 'on' : ''}">Show FPS</button></div>
  <div class="sec">CHARACTER</div>
  ${!SRV ? '<div class="dim">Saved in this browser.</div>' : noCloud()
    ? `<div class="dim">Your hero is only saved in this browser. The server keeps no copy.</div>
  <div class="row"><button data-v="cloudon">Save on the server again</button></div>`
    : `<div class="dim">Your code (play on another device, keep it secret):</div><div class="code">${tok || '(made at your first save)'}</div>
  <div class="row"><button data-v="cloudoff" class="${toggleSet.sure ? 'on' : ''}">${toggleSet.sure ? 'Sure? Click again to delete' : 'Delete my hero from the server'}</button></div>`}
  ${SRV ? `<div class="row"><input id="setcode" placeholder="paste a code" maxlength="40" spellcheck="false"><button data-v="load">Load</button></div><div class="cloudst dim"></div>` : ''}
  <div class="row"><button data-v="tut">Show the tips again</button><button data-v="newchar">Switch character</button></div>
  <div class="row"><a class="wiki" href="/wyvern-me-crazy/wiki/" target="_blank" rel="noopener">📖 Open the wiki: guide, areas, monsters</a></div>
  ${TOUCH() ? '' : `<div class="sec">KEYS <button data-v="keyreset">reset all</button></div>
  <div class="kgrid">${KEYDEF.map(([id, n]) => `<div class="kr"><span>${n}</span><button data-key="${id}" class="${binding === id ? 'on' : ''}">${binding === id ? 'press a key…' : K(id)}</button></div>`).join('')}</div>
  <div class="dim keys">Click a key, then press the new one (Esc cancels). A key that is taken swaps places. Enter chats, Esc closes, Tab stays put, the arrows also walk.</div>`}`;
  el.scrollTop = top;
}
{
  const el = $('#set');
  el.addEventListener('pointerdown', ev => {
    ev.stopPropagation(); const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.a === 'close') return toggleSet(false);
    if (b.dataset.q) { setQuality(b.dataset.q); toast(`Graphics: ${b.dataset.q}`); }
    if (b.dataset.m3d) { setModels(b.dataset.m3d); toast(`Heroes: ${b.dataset.m3d}`); }
    const v = b.dataset.v;
    if (v === 'mute') muteToggle();
    if (v === 'fps') { showFps = !showFps; document.body.classList.toggle('fps', showFps); try { localStorage.setItem('pg.fps', showFps ? '1' : '0'); } catch (e) {} }
    if (b.dataset.key) { binding = binding === b.dataset.key ? null : b.dataset.key; b.blur(); }
    if (v === 'keyreset') { for (const [id, , d] of KEYDEF) KEY[id] = d; try { localStorage.removeItem('pg.keys'); } catch (e) {} showKeys(); toast('Keys reset'); }
    if (v === 'load') return cloudLoad($('#setcode').value);
    if (v === 'cloudoff') { if (!toggleSet.sure) { toggleSet.sure = true; clearTimeout(toggleSet.sureT); toggleSet.sureT = setTimeout(() => { toggleSet.sure = false; if ($('#set').style.display === 'block') toggleSet(true); }, 8000); return toggleSet(true); } toggleSet.sure = false; return cloudDelete(); }
    if (v === 'cloudon') { localStorage.removeItem('pg.nocloud'); save.cloudT = 0; save(); toggleSet(true); return setCloud('Saving on the server again'); }
    if (v === 'tut') { tut = 0; tutShow(); }
    if (v === 'newchar') { save(); sessionStorage.removeItem('pg.go'); location.href = location.pathname + location.search.replace(/[?&]play\b/, ''); return; }
    toggleSet(true);
  });
  el.addEventListener('input', ev => { const r = ev.target; if (r.dataset.s === 'vol') SFX.setVol(+r.value); if (r.dataset.s === 'mvol') SFX.setMusic(+r.value); });
  el.addEventListener('keydown', ev => ev.stopPropagation());
}
// ---------- first steps: a handful of tips for a new character ----------
const TOUCH = () => matchMedia('(pointer:coarse)').matches;
// ---------- help (H or ?): every key and button, and what there is to do
function helpHTML() {
  const t = TOUCH(), S = CLASSES[cls].skills, row = (k, d) => `<div class="hr"><b>${k}</b><span>${d}</span></div>`;
  const keys = t ? [['stick', 'walk'], ['map', 'tap the minimap to walk there'], ['tap', 'fight a monster, talk to a villager, work a spot, pick up loot'], ['1 2 3 4', `${S.map((s, i) => `${s.n}${s.lv ? ` (level ${s.lv})` : ''}`).join(' · ')}`], ['!', 'healing draught · blue ! mana'], ['♨', 'eat cooked food'], ['§', 'Scroll of Return: a portal home and back'], ['»', 'dodge'], ['☰', 'menu: bag ▣ · talents ✦ · skills ⚒ · help ? · wiki 📖 · world map ◎ · sound ♪ · settings ⚙'], ['bag', 'tap an item to see it, tap again to wear it, hold to sell it (rare and up: at a shop)']]
    : [[`${K('up')}${K('left')}${K('down')}${K('right')} / click`, 'walk'], ['minimap', 'click it to walk there'], [`click / ${K('swing')}`, `fight (${K('swing')} swings at what is near)`], [`${K('s1')} ${K('s2')} ${K('s3')} ${K('s4')}`, `${S.map((s, i) => `${s.n}${s.lv ? ` (level ${s.lv})` : ''}`).join(' · ')}`], [`${K('hp')} · ${K('mp')}`, 'healing draught · mana draught'], [K('food'), 'eat cooked food'], [K('ret'), 'Scroll of Return: a portal home and back'], [K('dodge'), 'dodge'], [K('talk'), 'talk to a villager'], [`${K('inv')} · ${K('tal')} · ${K('skl')} · ${K('map')}`, 'bag · talents · skills · world map'], [K('set'), 'settings, your save code, quality, your own keys'], ['Enter', 'chat'], [`${K('zout')} / ${K('zin')}`, 'zoom']];
  return `<div class="sec">${t ? 'BUTTONS' : 'KEYS'}</div>${keys.map(([k, d]) => row(k, d)).join('')}<div class="sec">WHAT TO DO</div>` +
    row('fight', 'Monster camps outside the village; the further out, the stronger. Sheriff Thomas pays bounties.') + row('red ring', 'a blow is coming: step out of it, or dodge') + row('gear', 'Monsters drop gear and class sets; Armsmaster Godric sells sets of your class.') +
    row('skills', 'Gather out in the wild, cook at a fire, brew at Healer Helen, forge at Armsmaster Godric.') + row('roads', `Every gate to another area has a toll-keeper: pay him once and that road is yours for good (Greywood, west: ${RU.roadCost('-1_0')} gold, from level ${RU.ROAD_LV['-1_0'] - RU.ROAD_UNDER}).`) + row('save', 'Online, the realm keeps your hero. Your save code is under settings.') + row('wiki', 'Areas, monsters, bosses and quests: the 📖 button, or the wiki link at the top of this panel.');
}
function toggleHelp(force) { const el = $('#help'), on = force ?? el.style.display !== 'block'; closePanels(on ? 'help' : null); el.style.display = on ? 'block' : 'none'; if (on) $('#helplist').innerHTML = helpHTML(); }
const TUT = [
  { t: () => matchMedia('(pointer:coarse)').matches ? 'Drag the stick (bottom left) or tap the ground to walk.' : `Walk with ${K('up')}${K('left')}${K('down')}${K('right')}, or click the ground.`, done: () => Math.hypot(player.x, player.z - 5) > 2.5 },
  { t: () => `Talk to Sheriff Thomas (the ! on the plaza): ${TOUCH() ? 'tap him' : `click him or press ${K('talk')}`}.`, done: () => quest.state !== 'none' || lvl >= 5 },
  { t: () => cls === 'poach' ? (matchMedia('(pointer:coarse)').matches ? `Leave the village and fight. Tap a monster to throw a knife at it; ${CLASSES[cls].skills[0].n} and ${CLASSES[cls].skills[1].n} are the buttons next to the big one.` : `Leave the village and fight. Click a monster to throw a knife at it, or hold the right mouse button to throw where you aim. ${CLASSES[cls].skills[0].n} is on ${K('s1')}, ${CLASSES[cls].skills[1].n} on ${K('s2')}.`) : `Leave the village and fight. Click a monster or press ${K('swing')}; ${CLASSES[cls].skills[0].n} is on ${K('s1')}, ${CLASSES[cls].skills[1].n} on ${K('s2')}.`, done: () => kills > 0 },
  { t: () => TOUCH() ? 'Monsters drop gear. Open your bag (☰ then ▣) to wear it; the red ! potion heals.' : `Monsters drop gear. Open your bag (${K('inv')} or ▣) to wear it; red ! potions heal (${K('hp')}).`, done: () => $('#inv').style.display === 'grid' || (kills > 4 && !bag.some(better)) },
  { t: () => `Every level gives a talent point (${TOUCH() ? '☰ then ✦' : `${K('tal')} or ✦`}). Storyteller Sophia has a story when you reach level 4.`, done: () => lvl >= 3 && $('#tal').style.display === 'block' || lvl >= 5 },
  // skills: these come after the fighting tips, also for heroes past level 6
  { t: () => `Out in the wild you can gather: ${TOUCH() ? 'tap' : 'click'} a peat bank, herb patch, snare run or fishing spot. Your skills are under ${TOUCH() ? '☰ then ⚒' : `${K('skl')} (⚒)`}.`, done: () => ['dig', 'forage', 'trap', 'fish'].some(k => sk[k] > 0) },
  { t: () => `Cook fish at the fire on the village green (${TOUCH() ? 'tap' : 'click'} it). Cooked food heals you slowly, even in a fight: ${TOUCH() ? 'the ♨ button' : `press ${K('food')}`}.`, done: () => sk.cook > 0 },
  { t: () => 'Brew draughts at Healer Helen and forge at Armsmaster Godric with what you gather. When you are ready, the road west leads to Greywood.', done: () => sk.brew > 0 || sk.smith > 0 || AREA !== '0_0' },
];
const TUT_SKILLS = 5; // the first skills tip
let newsDone = false; function newsSeen() { if (newsDone) return; newsDone = true; try { localStorage.setItem('pg.news.skills', '1'); } catch (e) {} } // seen the skills tips: no 'new' banner later
// tutShow.hold: the red-ring hint (ringTip) has the tip box for now
function tutShow() { if (tutShow.hold) return; const el = $('#tut'), T = TUT[tut]; if (!T) { el.style.display = 'none'; return; } el.style.display = 'block'; el.innerHTML = `<b>TIP ${tut + 1}/${TUT.length}</b> ${T.t()} <button>skip</button>`; }
function tutTick() { const T = TUT[tut]; if (!T) return; if (tut >= TUT_SKILLS) newsSeen(); if (lvl >= 6 && tut < TUT_SKILLS) { tut = TUT_SKILLS; tutShow(); save(); return; } if (T.done()) { tut++; SFX.coin(); tutShow(); save(); } }
// the red-ring hint: once per browser, the first time a blow from a red ring (a wind-up or a big slam) lands on you; it holds the tip box for 9 s or until ok
// (the tutorial waits meanwhile); brk: a wind-up the Man-at-Arms' Smash can break (a big monster's slam cannot)
let ringTipSeen = (() => { try { return localStorage.getItem('pg.tip.ring') === '1'; } catch (e) { return false; } })(), ringTipT = 0;
function ringTip(brk) {
  if (ringTipSeen || player.dead || now < player.iframe) return; ringTipSeen = true; try { localStorage.setItem('pg.tip.ring', '1'); } catch (e) {}
  const el = $('#tut'); el.style.display = 'block';
  el.innerHTML = `<b>TIP</b> A red ring means a blow is coming: step out of it, or dodge with ${TOUCH() ? '»' : K('dodge')}.${brk && cls === 'turf' && finisher === 'smash' ? ' Your heavy third blow (Smash) breaks it.' : ''} <button data-ring="1">ok</button>`;
  tutShow.hold = true; clearTimeout(ringTipT); ringTipT = setTimeout(ringTipClose, 9000);
}
function ringTipClose() { clearTimeout(ringTipT); tutShow.hold = false; tutShow(); }
$('#tut').addEventListener('pointerdown', ev => { ev.stopPropagation(); if (ev.target.closest('button[data-ring]')) { ringTipClose(); return; } if (ev.target.closest('button')) { tut = 99; newsSeen(); tutShow(); save(); } });
// ---------- start screen: continue, or make a new character ----------
function startScreen() {
  const St = $('#start'); let pick = cls; $('#boot')?.remove();
  const want = localStorage.getItem('pg.online'); $('#st-online').checked = want === null ? true : want === '1';
  const begin = () => { St.style.display = 'none'; document.body.classList.remove('menu'); upgradeMonsters(); tutShow(); showNews(); try { localStorage.setItem('pg.online', $('#st-online').checked ? '1' : '0'); } catch (e) {} if ($('#st-online').checked) netStart(); else onlineTab(); toast(`${player.name} · ${CLASSES[cls].n}`); roadT = now + ($('#st-online').checked ? 10 : 1); };
  if (sessionStorage.getItem('pg.go') || Q.has('play')) { sessionStorage.removeItem('pg.go'); if (Q.has('offline')) $('#st-online').checked = false; return begin(); }
  St.style.display = 'flex'; document.body.classList.add('menu');
  const cards = $('#st-cls');
  cards.innerHTML = Object.entries(CLASSES).map(([k, C]) => `<button data-c="${k}"><b>${C.n}</b><span>${C.d}</span><small>${C.skills.map(s => s.n).join(' · ')} · HP ${C.hp[0]} · MP ${C.mp[0]}</small></button>`).join('');
  const mark = () => cards.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.c === pick)); mark();
  cards.addEventListener('click', e => { const b = e.target.closest('button'); if (b) { pick = b.dataset.c; mark(); } });
  const NAMES = ['Wat', 'Agnes', 'Walter', 'Matilda', 'Godwin', 'Edith', 'Piers', 'Alys', 'Osric', 'Maud', 'Robin', 'Joan'];
  $('#st-name').value = hasChar ? '' : player.name !== 'Wat' ? player.name : NAMES[Math.floor(Math.random() * NAMES.length)];
  if (!$('#st-name').value) $('#st-name').value = NAMES[Math.floor(Math.random() * NAMES.length)];
  const cont = $('#st-cont');
  if (hasChar) { cont.style.display = ''; cont.innerHTML = `Continue as <b>${player.name}</b> · ${CLASSES[cls].n} · level ${lvl}`; cont.onclick = begin; $('#st-warn').style.display = ''; }
  else { cont.style.display = 'none'; $('#st-warn').style.display = 'none'; }
  $('#st-new').onclick = () => {
    const nm = cleanName($('#st-name').value); if (!nm) { $('#st-name').focus(); return; }
    if (hasChar && !confirm(`Start over as ${nm}? Your level ${lvl} ${CLASSES[cls].n} will be lost.`)) return;
    try { localStorage.setItem('pg.save2', JSON.stringify({ fresh: true, name: nm, cls: pick })); localStorage.setItem('pg.online', $('#st-online').checked ? '1' : '0'); } catch (e) {}
    sessionStorage.setItem('pg.go', '1'); location.reload();
  };
  if (SRV) { $('#st-cloud').style.display = ''; $('#st-load').onclick = () => cloudLoad($('#st-code').value); $('#st-code').addEventListener('keydown', e => e.stopPropagation()); }
  $('#st-name').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') $('#st-new').click(); });
  St.addEventListener('pointerdown', e => e.stopPropagation());
}
const nearNpc = m => { let best = null, bd = m; for (const n of NPCS) { const d = Math.hypot(n.x - player.x, n.z - player.z); if (d < bd) { bd = d; best = n; } } return best; };
// zoom: mouse wheel, - / = keys, or pinch
let zoom = 1, zoomT = 1, camBig = 1; const CAM_H = 19, CAM_B = 10; // camera height and distance behind the hero at zoom 1
const setZoom = z => { zoomT = clamp(z, .55, 1.6); };
addEventListener('wheel', e => { if (e.target.closest && e.target.closest('#npc,#inv,#tal,#log,#help,#skl')) return; e.preventDefault(); setZoom(zoomT * (e.deltaY > 0 ? 1.1 : 1 / 1.1)); }, { passive: false });
addEventListener('keydown', e => { if (typing(e)) return; const a = keyAct(e.code); if (a === 'zout') setZoom(zoomT * 1.15); if (a === 'zin') setZoom(zoomT / 1.15); });
const touches = new Map(); let pinch0 = 0, pinchZ = 1;
addEventListener('pointerdown', e => { if (e.pointerType !== 'touch' || e.target !== cv) return; touches.set(e.pointerId, e); if (touches.size === 2) { const [a, b] = [...touches.values()]; pinch0 = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); pinchZ = zoomT; } });
addEventListener('pointermove', e => { if (!touches.has(e.pointerId)) return; touches.set(e.pointerId, e); if (touches.size === 2 && pinch0) { const [a, b] = [...touches.values()]; setZoom(pinchZ * pinch0 / Math.max(20, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY))); moveTarget = null; } });
const tEnd = e => { touches.delete(e.pointerId); if (touches.size < 2) pinch0 = 0; };
addEventListener('pointerup', tEnd); addEventListener('pointercancel', tEnd);
addEventListener('blur', () => keys.clear());
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
// ground picking: march the mouse ray over the height field (no raycast against 260k triangles)
function rayGround() {
  const o = ray.ray.origin, d = ray.ray.direction, under = t => o.y + d.y * t < Math.max(heightAt(o.x + d.x * t, o.z + d.z * t), WL);
  for (let t = 1; t < 260; t += .5) if (under(t)) {
    let a = t - .5, b = t; for (let k = 0; k < 8; k++) { const m = (a + b) / 2; if (under(m)) b = m; else a = m; }
    return new THREE.Vector3(o.x + d.x * b, 0, o.z + d.z * b);
  }
  return null;
}
function pick(ev) {
  ndc.set(ev.clientX / W * 2 - 1, -(ev.clientY / H) * 2 + 1); ray.setFromCamera(ndc, camera);
  for (const e of enemies) { if (e.dead || e.rise < 1 || Math.hypot(e.x - player.x, e.z - player.z) > 45) continue; if (ray.intersectObject(e.h.g, true).length) return { e }; }
  for (const n of NPCS) if (Math.hypot(n.x - player.x, n.z - player.z) < 45 && ray.intersectObject(n.h.g, true).length) return { n };
  for (const N of NODES) if (Math.hypot(N.x - player.x, N.z - player.z) < 45 && ray.intersectObject(N.g, true).length) return { n: N };
  for (const P of NET.peers.values()) if (Math.hypot(P.x - player.x, P.z - player.z) < 45 && ray.intersectObject(P.h.g, true).length) return { peer: P };
  for (const d of drops) if (d.landed && ray.intersectObject(d.g, true).length) return { p: new THREE.Vector3(d.x, 0, d.z) };
  const p = rayGround(); return p ? { p } : null;
}
const cv = renderer.domElement;
cv.addEventListener('pointerdown', ev => {
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  if (ev.pointerType === 'mouse') aimXY = { clientX: ev.clientX, clientY: ev.clientY };
  if (ev.button === 2 && cls === 'poach') { rightHeld = true; cv.setPointerCapture(ev.pointerId); pinvHide(); basicShot(cursorDir()); return; }
  mouseDown = true; cv.setPointerCapture(ev.pointerId); const p = pick(ev); if (!p) return; channel = null; work = null; pinvHide();
  if (p.peer) { mouseDown = false; peerMenu(p.peer); return; }
  if (p.e) { chase = p.e; moveTarget = null; walkTo = null; } else if (p.n) { walkTo = p.n; chase = null; moveTarget = null; } else { chase = null; walkTo = null; moveTarget = p.p; }
});
cv.addEventListener('pointermove', ev => { if (ev.pointerType === 'mouse') aimXY = { clientX: ev.clientX, clientY: ev.clientY }; if (ev.pointerType === 'mouse' && !mouseDown && !rightHeld && (hud.pk = (hud.pk || 0) + 1) % 2) return; const p = pick(ev); aimEnemy = p && p.e ? p.e : null; cv.style.cursor = p && p.n ? 'pointer' : 'crosshair'; if (mouseDown && p && p.p && !chase && !walkTo) moveTarget = p.p; });
const up = ev => { if (ev.button === 2) rightHeld = false; else mouseDown = false; if (ev.type === 'pointercancel') rightHeld = mouseDown = false; }; cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
addEventListener('blur', () => { rightHeld = false; mouseDown = false; });
cv.addEventListener('contextmenu', e => e.preventDefault());
document.querySelectorAll('#hotbar [data-a], #menu [data-a]').forEach(b => b.addEventListener('pointerdown', ev => { ev.preventDefault(); ev.stopPropagation(); if (b.dataset.a === 'menu') { $('#menu').classList.toggle('open'); return; } if (b.closest('#menu')) $('#menu').classList.remove('open'); ({ swing, s1: () => useSkill(0), s2: () => useSkill(1), s3: () => useSkill(2), s4: () => useSkill(3), dodge, hp: () => drink('hp'), mp: () => drink('mp'), food: eat, help: () => toggleHelp(), ret: readScroll, set: () => toggleSet(), inv: () => toggleInv(), tal: () => toggleTal(), skl: () => toggleSkl(), map: () => toggleMap(), mute: muteToggle })[b.dataset.a](); }));
// click or tap the minimap: the hero walks to that spot (the keys, the stick or a click on the ground take over again)
mmc.addEventListener('pointerdown', ev => {
  ev.preventDefault(); ev.stopPropagation(); if (player.dead || travel.go) return;
  const r = mmc.getBoundingClientRect(); if (!r.width || !r.height) return;
  const x = player.x + ((ev.clientX - r.left) / r.width * mmc.width - mmc.width / 2) / MMS, z = player.z + ((ev.clientY - r.top) / r.height * mmc.height - mmc.height / 2) / MMS;
  chase = null; walkTo = null; channel = null; work = null; pinvHide();
  moveTarget = envDun ? { x, z } : { x: clamp(x, -EDGE, EDGE), z: clamp(z, -EDGE, EDGE) }; // dungeons lie far out (x 1000+); their walls hold you in
});
$('#wikibtn').addEventListener('click', () => $('#menu').classList.remove('open'));
addEventListener('pointerdown', ev => { if (!ev.target.closest('#menu')) $('#menu').classList.remove('open'); }, { capture: true }); // the touch menu folds away on any other tap
showKeys();

// ---------- update ----------
let now = 0, last = performance.now(), fpsT = 0, frames = 0, fps = 0, campT = 0, saveT = 0;
function collide(o, r) {
  const cx = Math.floor(o.x / BG), cz = Math.floor(o.z / BG);
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const l = bgrid.get((cx + i) * 4096 + cz + j); if (!l) continue;
    for (const b of l) {
      if (b.r === undefined) { /* a box (hw, hd: half its sides): out to r from its nearest point, or out by the nearest side from inside */
        const px = clamp(o.x, b.x - b.hw, b.x + b.hw), pz = clamp(o.z, b.z - b.hd, b.z + b.hd), dx = o.x - px, dz = o.z - pz, d = Math.hypot(dx, dz);
        if (d >= r) continue; if (d > 1e-4) { o.x = px + dx / d * r; o.z = pz + dz / d * r; continue; }
        const ex = b.hw - Math.abs(o.x - b.x), ez = b.hd - Math.abs(o.z - b.z);
        if (ex < ez) o.x = b.x + Math.sign(o.x - b.x || 1) * (b.hw + r); else o.z = b.z + Math.sign(o.z - b.z || 1) * (b.hd + r); continue;
      }
      const dx = o.x - b.x, dz = o.z - b.z, d = Math.hypot(dx, dz), m = b.r + r; if (d < m && d > 1e-4) { o.x = b.x + dx / d * m; o.z = b.z + dz / d * m; } }
  }
  if (inDun(o.x)) {
    const D = dunOf(o.x), T = D.T, ci = Math.floor((o.x - D.x0) / T), cj = Math.floor((o.z - D.z0) / T);
    for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) if (dSolid(i, j, D)) {
      const x0 = D.x0 + i * T, z0 = D.z0 + j * T, nx = clamp(o.x, x0, x0 + T), nz = clamp(o.z, z0, z0 + T), dx = o.x - nx, dz = o.z - nz, d = Math.hypot(dx, dz);
      if (d < r) { if (d > 1e-4) { o.x = nx + dx / d * r; o.z = nz + dz / d * r; } else { const ex = o.x - x0 - T / 2, ez = o.z - z0 - T / 2; if (Math.abs(ex) > Math.abs(ez)) o.x = x0 + T / 2 + Math.sign(ex || 1) * (T / 2 + r); else o.z = z0 + T / 2 + Math.sign(ez || 1) * (T / 2 + r); } }
    }
    return;
  }
  o.x = clamp(o.x, -EDGE, EDGE); o.z = clamp(o.z, -EDGE, EDGE);
}
let envDun = false, tpCool = 0;
const HEATF = new THREE.Color(0x2a0a04), HEATH = new THREE.Color(0xc06a40), NIGHT = new THREE.Color(0x7a8cae), DUSK = new THREE.Color(0x9a8aa0), FOGN = new THREE.Color(0x0c1118), FOGD = new THREE.Color(0x16141a);
function lightTick() {
  const d = inDun(player.x);
  if (d !== envDun) { envDun = d; grass.visible = reeds.visible = water.visible = !d; scene.fog.density = d ? .018 : .008; SFX.zone(zoneAt(player.x, player.z)); }
  if (envDun) { moon.intensity = .55; hemi.intensity = 1.1; hemi.color.setHex(0x6a6a7a); scene.fog.color.setHex(0x050505); return; }
  // a slow night: deep blue midnight, then a mauve hour before dawn, and back (one cycle every 16 minutes)
  const k = (Math.sin(now / 960 * Math.PI * 2) + 1) / 2;
  moon.intensity = lerp(2.8, 3.6, k); hemi.intensity = lerp(2.3, 3, k); hemi.color.lerpColors(NIGHT, DUSK, k); scene.fog.color.lerpColors(FOGN, FOGD, k);
  if (SCORCH) { const h = 1 - smooth(SCORCH.r * .6, SCORCH.r * 1.3, Math.hypot(player.x - SCORCH.x, player.z - SCORCH.z)); if (h > 0) { scene.fog.color.lerp(HEATF, h * .85); hemi.color.lerp(HEATH, h * .45); } } // Morvrax's crater: the air is hot and red
}
function slamAt(ex, ez, rr, dmg, src, king, e, mlv) {
  ring(ex, ez, rr, 0xff5030, 1.1, 0); ring(ex, ez, rr / 2, 0xff5030, 1.1, 0);
  setTimeout(() => { if (e && e.dead) return; if (Math.hypot(player.x - ex, player.z - ez) < 40) { shake = king ? .8 : .5; SFX.slam(); buzz(70); } flattenGrass(ex, ez, rr + .4); emit(ex, .3, ez, { n: king ? 260 : 160, color: [.7, .65, .5], size: 18, life: .8, speed: king ? 8 : 6, up: .4 }); if (Math.hypot(player.x - ex, player.z - ez) < rr + .2) { ringTip(); hurtPlayer(dmg, src, mlv); } }, 1100);
}
// a boss's cone (the Basilisk Queen's stony gaze, the Wyvern Lord's fire breath): it stops, marks the ground ahead, then it lands
function bossCone(e) {
  const C = KINDS[e.kind].cone; e.coneT = now + C.every * RU.bossCdK(KINDS[e.kind], e); e.atkT = now + C.wind + .3;
  const o = { t: 'cn', lv: e.lv, x: +e.x.toFixed(1), z: +e.z.toFixed(1), a: +e.face.toFixed(3), h: +(C.deg / 2 * Math.PI / 180).toFixed(3), r: C.r, w: C.wind, d: C.dmg ? Math.round(ri(e.dmg[0], e.dmg[1]) * C.dmg) : 0, sl: C.slow || 0, c: C.col, s: e.name };
  coneAt(o, e); netPub(o); return 0;
}
function coneAt(o, e) {
  const B = e || enemies.find(q => q.boss && !q.dead && Math.hypot(q.x - o.x, q.z - o.z) < 4); if (B && B.h.mon) MD.monPlay(B.h, 'Breath', o.w); // a 3D boss breathes (also the copy a friend sees)
  const g = new THREE.RingGeometry(.01, o.r, 24, 5, Math.PI / 2 - o.h, o.h * 2); g.rotateX(-Math.PI / 2); g.rotateY(o.a + Math.PI); drape(g, o.x, o.z);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: o.c, transparent: true, opacity: .32, depthWrite: false }));
  m.position.set(o.x, heightAt(o.x, o.z) + .08, o.z); scene.add(m);
  setTimeout(() => {
    scene.remove(m); g.dispose(); m.material.dispose(); if (e && e.dead) return;
    const dx = player.x - o.x, dz = player.z - o.z, dd = Math.hypot(dx, dz), da = Math.abs(((Math.atan2(dx, dz) - o.a + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
    emit(o.x + Math.sin(o.a) * o.r * .5, .8, o.z + Math.cos(o.a) * o.r * .5, { n: 120, color: o.d ? [1, .5, .15] : [1, .9, .4], size: 18, life: .7, speed: 5 });
    if (player.dead || dd > o.r || (dd > 1 && da > o.h)) return;
    if (o.sl) { player.slowT = now + o.sl; player.slowK = .4; toast(`${o.s}'s gaze turns your legs to stone!`); emit(player.x, 1, player.z, { n: 30, color: [.7, .7, .6], size: 12, life: .6, speed: 2 }); }
    if (o.d) { log(`${o.s} breathes fire on you!`, 'dmg-in'); hurtPlayer(o.d, o.s, o.lv); }
  }, o.w * 1000);
}
// a boss's fire on the ground (Morvrax): marks under the heroes near it and around it, then they burn for a while; standing in one hurts
function bossFire(e) {
  const F = KINDS[e.kind].fire; e.fireT = now + F.every * RU.bossCdK(KINDS[e.kind], e); e.atkT = now + F.wind + .3;
  const pts = [[player.x, player.z, player.dead], ...[...NET.peers.values()].filter(P => now - P.seen < 3 && !inTown(P.tx, P.tz)).map(P => [P.tx, P.tz, P.dead])]
    .filter(([x, z, dead]) => !dead && Math.hypot(x - e.x, z - e.z) < 22).slice(0, F.n).map(([x, z]) => [x, z]);
  while (pts.length < F.n) { const a = R() * Math.PI * 2, r = 3 + R() * 7; pts.push([e.x + Math.cos(a) * r, e.z + Math.sin(a) * r]); }
  const o = { t: 'fp', lv: e.lv, x: +e.x.toFixed(1), z: +e.z.toFixed(1), p: pts.map(([x, z]) => [+x.toFixed(1), +z.toFixed(1)]), r: F.r, w: F.wind, u: F.dur, d: Math.max(1, Math.round(ri(e.dmg[0], e.dmg[1]) * F.dmg)), c: F.col, s: e.name };
  fireAt(o, e); netPub(o); return 0;
}
const fires = [];
function fireAt(o, e) {
  const B = e || enemies.find(q => q.boss && !q.dead && Math.hypot(q.x - o.x, q.z - o.z) < 4); if (B && B.h.mon) MD.monPlay(B.h, 'Stomp', o.w);
  const gy = (x, z) => heightAt(x, z) + .12; // just above the ground, under its mark
  for (const [x, z] of o.p) ring(x, z, o.r, o.c, o.w, 0);
  setTimeout(() => {
    if (e && e.dead) return;
    const ms = o.p.map(([x, z]) => { const m = new THREE.Mesh(drape(new THREE.CircleGeometry(o.r, 28).rotateX(-Math.PI / 2), x, z), new THREE.MeshBasicMaterial({ color: o.c, transparent: true, opacity: .45, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); m.position.set(x, gy(x, z), z); m.renderOrder = 5; scene.add(m); return m; });
    fires.push({ ms, p: o.p, r: o.r, end: now + o.u, d: o.d, s: o.s, lv: o.lv });
    if (Math.hypot(o.x - player.x, o.z - player.z) < 30) { shake = Math.max(shake, .35); SFX.slam(); }
  }, o.w * 1000);
}
function updateFires(dt) {
  for (let i = fires.length - 1; i >= 0; i--) {
    const F = fires[i], left = F.end - now;
    F.ms.forEach((m, j) => { m.material.opacity = Math.min(1, left / .6) * (.38 + Math.sin(now * 9 + j * 2.1) * .08); if (R() < dt * 14) { const [x, z] = F.p[j], a = R() * Math.PI * 2, r = R() * F.r; emit(x + Math.cos(a) * r, heightAt(x + Math.cos(a) * r, z + Math.sin(a) * r) + .2, z + Math.sin(a) * r, { n: 1, color: [1, .45 + R() * .3, .1], size: 11, life: .6, speed: .3, vy: 1.5 }); } });
    if (!player.dead && now > (player.fireHit || 0) && F.p.some(([x, z]) => Math.hypot(player.x - x, player.z - z) < F.r)) { player.fireHit = now + .8; log(`${F.s}'s fire burns you!`, 'dmg-in'); hurtPlayer(F.d, F.s, F.lv); }
    if (left <= 0) { for (const m of F.ms) { scene.remove(m); m.geometry.dispose(); m.material.dispose(); } fires.splice(i, 1); }
  }
}
// a boss's own moves (Morvrax; rules.js bossMove, the server's rush, leap, gust and roar): a mark on the ground for at least 1 s, then each
// player checks itself, and a roll or dash in time dodges it. The boss follows its move (B.mv, rules.js bossActPos) on every screen alike.
const moves = [];
const mvName = o => String(o.s || 'a monster').slice(0, 40);
const bossAt = (o, e) => e || enemies.find(q => q.boss && !q.dead && Math.hypot(q.x - o.x, q.z - o.z) < 9);
const dodged = () => now < player.iframe; // a roll or dash at that moment (hurtPlayer then says 'dodge')
const shove = (dx, dz) => { player.shove = { vx: dx / .25, vz: dz / .25, t: .25 }; }; // thrown aside or drawn in over .25 s
function markMesh(g, x, z, c, op) {
  drape(g, x, z); const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: op, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  m.position.set(x, heightAt(x, z) + .1, z); m.renderOrder = 5; scene.add(m); return m;
}
function rushAt(o, e) {
  const B = bossAt(o, e), x1 = o.x + Math.sin(o.a) * o.l, z1 = o.z + Math.cos(o.a) * o.l;
  if (B) { B.mv = { k: 'rush', t0: now, wd: o.wd, u: o.u, x: o.x, z: o.z, x1, z1, end: now + o.wd + o.u }; B.face = o.a; if (B.h.mon) MD.monPlay(B.h, 'Charge', o.wd); }
  const m = markMesh(new THREE.PlaneGeometry(o.w, o.l, 1, Math.max(2, Math.round(o.l / 2))).rotateX(-Math.PI / 2).translate(0, 0, o.l / 2).rotateY(o.a), o.x, o.z, o.c, .25);
  moves.push({ o, k: 'rush', t0: now, m, end: now + o.wd + o.u + .25, B, step: 0, hit: false });
  if (Math.hypot(o.x - player.x, o.z - player.z) < 45) emit(o.x, 1, o.z, { n: 40, color: [.6, .45, .3], size: 16, life: .8, speed: 3, up: .3 }); // he paws the ground
}
function leapAt(o, e) {
  const B = bossAt(o, e);
  if (B) { B.mv = { k: 'leap', t0: now, wd: o.wd, u: 0, x: o.x, z: o.z, x1: o.x1, z1: o.z1, end: now + o.wd + .4 }; if (Math.hypot(o.x1 - o.x, o.z1 - o.z) > .5) B.face = Math.atan2(o.x1 - o.x, o.z1 - o.z); if (B.h.mon) MD.monPlay(B.h, 'Leap', o.wd); }
  const m = markMesh(new THREE.CircleGeometry(o.r, 36).rotateX(-Math.PI / 2), o.x1, o.z1, o.c, .2); ring(o.x1, o.z1, o.r, o.c, o.wd, 0);
  moves.push({ o, k: 'leap', t0: now, m, end: now + o.wd, B });
}
function gustAt(o, e) {
  const B = bossAt(o, e); if (B) { B.mv = { k: 'gust', t0: now, end: now + o.wd + .3 }; if (B.h.mon) MD.monPlay(B.h, 'Gust', o.wd); }
  ring(o.x, o.z, o.r, o.c, o.wd, 0);
  moves.push({ o, k: 'gust', t0: now, end: now + o.wd, B });
}
function rageAt(o, e) {
  const B = bossAt(o, e); if (B) { B.rage = true; B.mv = { k: 'roar', t0: now, end: now + o.u }; if (B.h.mon) MD.monPlay(B.h, 'Roar', 0); }
  emit(o.x, 4, o.z, { n: 220, color: [1, .35, .1], size: 22, life: 1.2, speed: 7 });
  if (Math.hypot(o.x - player.x, o.z - player.z) < 60) { shake = Math.max(shake, .9); SFX.roar(); buzz(120); toast(`${o.s} is enraged!`); log(`${o.s} is enraged!`, 'dmg-in'); }
}
function updateMoves(dt) {
  for (let i = moves.length - 1; i >= 0; i--) {
    const M = moves[i], o = M.o, k = (now - M.t0) / o.wd, gone = M.B && M.B.dead;
    if (M.k === 'rush') {
      const run = (now - M.t0 - o.wd) / o.u;
      M.m.material.opacity = run < 0 ? .2 + .2 * k + Math.sin(now * 18) * .05 : .4 * Math.max(0, 1 - run);
      if (run >= 0 && !gone) {
        const done = o.l * Math.min(1, run);
        // his footfalls: dust and a shake every .2 s of the run
        if (run < 1 && run * o.u >= M.step * .2) { M.step++; const fx = o.x + Math.sin(o.a) * done, fz = o.z + Math.cos(o.a) * done; emit(fx, heightAt(fx, fz) + .3, fz, { n: 50, color: [.55, .45, .35], size: 18, life: .7, speed: 5, up: .4 }); if (Math.hypot(fx - player.x, fz - player.z) < 40) { shake = Math.max(shake, .35); SFX.slam(); } }
        if (!M.hit && !player.dead && RU.inRush(o, player.x, player.z, done)) {
          M.hit = true; const sd = Math.sign((player.x - o.x) * Math.cos(o.a) - (player.z - o.z) * Math.sin(o.a)) || 1;
          if (!dodged()) { shove(Math.cos(o.a) * sd * o.p, -Math.sin(o.a) * sd * o.p); log(`${o.s} charges into you!`, 'dmg-in'); }
          hurtPlayer(o.d, o.s, o.lv);
        }
      }
    } else if (M.k === 'leap') {
      M.m.material.opacity = .18 + .22 * Math.min(1, k) + Math.sin(now * 14) * .04;
      if (now >= M.end) {
        if (!gone) {
          if (M.B && M.B.h.mon) MD.monPlay(M.B.h, 'Land', 0);
          flattenGrass(o.x1, o.z1, o.r); emit(o.x1, heightAt(o.x1, o.z1) + .3, o.z1, { n: 260, color: [.6, .5, .38], size: 20, life: .9, speed: 9, up: .35 });
          if (Math.hypot(o.x1 - player.x, o.z1 - player.z) < 45) { shake = Math.max(shake, .8); SFX.slam(); buzz(70); }
          if (!player.dead && Math.hypot(player.x - o.x1, player.z - o.z1) < o.r) {
            if (!dodged()) { player.slowK = player.slowT > now ? Math.min(player.slowK || .4, o.k) : o.k; player.slowT = Math.max(player.slowT || 0, now + o.sl); log(`${o.s} lands on you!`, 'dmg-in'); }
            hurtPlayer(o.d, o.s, o.lv);
          }
        }
        scene.remove(M.m); M.m.geometry.dispose(); M.m.material.dispose(); moves.splice(i, 1); continue;
      }
    } else if (M.k === 'gust') {
      // dust blows in toward him while his wings beat
      if (!gone && R() < dt * 40) { const a = R() * Math.PI * 2, r = 8 + R() * (o.r - 8), x = o.x + Math.cos(a) * r, z = o.z + Math.sin(a) * r; emit(x, heightAt(x, z) + .4 + R(), z, { n: 2, color: [.75, .65, .5], size: 14, life: .9, speed: .3, vx: -Math.cos(a) * 9, vz: -Math.sin(a) * 9, drag: 0 }); }
      if (now >= M.end) {
        const dx = player.x - o.x, dz = player.z - o.z, d = Math.hypot(dx, dz) || 1, pull = Math.min(o.p, d - (M.B ? M.B.r + 2 : 3));
        if (!gone && !player.dead && d < o.r && pull > 0) {
          if (dodged()) dmgText(player.x, 2.3, player.z, 'dodge', '#9fd0ff');
          else { shove(-dx / d * pull, -dz / d * pull); log(`${o.s}'s wings draw you in!`, 'dmg-in'); emit(player.x, 1, player.z, { n: 30, color: [.75, .65, .5], size: 14, life: .6, speed: 2 }); }
        }
        if (Math.hypot(o.x - player.x, o.z - player.z) < 40) shake = Math.max(shake, .3);
        moves.splice(i, 1); continue;
      }
    }
    if (now >= M.end) { if (M.m) { scene.remove(M.m); M.m.geometry.dispose(); M.m.material.dispose(); } moves.splice(i, 1); }
  }
}
// the same moves when this game runs the boss (offline, or a camp only we see): the same numbers and picks as the server
const heroDists = e => [...(player.dead || inTown(player.x, player.z) ? [] : [Math.hypot(player.x - e.x, player.z - e.z)]), ...[...NET.peers.values()].filter(P => !P.dead && now - P.seen < 3 && !inTown(P.tx, P.tz)).map(P => Math.hypot(P.tx - e.x, P.tz - e.z))];
function bossRush(e) {
  const K = KINDS[e.kind], C = K.rush, a = e.face, len = RU.rushLen(e.hx, e.hz, e.x, e.z, a, C.len);
  if (len < 8) { e.rushT = now + 1; return 0; }
  e.rushT = now + C.every * RU.bossCdK(K, e); e.newT = now + C.wind + C.run + RU.BOSS_GAP;
  const o = { t: 'ru', lv: e.lv, x: +e.x.toFixed(1), z: +e.z.toFixed(1), a: +a.toFixed(3), l: +len.toFixed(1), w: C.w, wd: C.wind, u: C.run, d: Math.round(ri(e.dmg[0], e.dmg[1]) * C.dmg), p: C.push, c: C.col, s: e.name };
  rushAt(o, e); netPub(o); return 0;
}
function bossLeap(e, T) {
  const K = KINDS[e.kind], C = K.leap, [x1, z1] = RU.leashPt(e.hx, e.hz, T.x, T.z);
  e.leapT = now + C.every * RU.bossCdK(K, e); e.newT = now + C.wind + .4 + RU.BOSS_GAP;
  const o = { t: 'lp', lv: e.lv, x: +e.x.toFixed(1), z: +e.z.toFixed(1), x1: +x1.toFixed(1), z1: +z1.toFixed(1), r: C.r, wd: C.wind, d: Math.round(ri(e.dmg[0], e.dmg[1]) * C.dmg), sl: C.slow, k: C.slowK, c: C.col, s: e.name };
  leapAt(o, e); netPub(o); return 0;
}
function bossGust(e) {
  const K = KINDS[e.kind], C = K.gust; e.gustT = now + C.every * RU.bossCdK(K, e); e.newT = now + C.wind + .3 + RU.BOSS_GAP;
  const o = { t: 'gu', x: +e.x.toFixed(1), z: +e.z.toFixed(1), r: C.max, p: C.pull, wd: C.wind, c: C.col, s: e.name };
  gustAt(o, e); netPub(o); return 0;
}
function bossRoar(e) {
  const K = KINDS[e.kind]; e.speed = K.rage.speed;
  const o = { t: 'rg', x: +e.x.toFixed(1), z: +e.z.toFixed(1), u: K.rage.roar, s: e.name };
  rageAt(o, e); e.rage = true; netPub(o); return 0;
}
// a leaping boss in the air: highest halfway, higher for a longer leap
const leapLift = e => { const A = e.mv; if (!A || A.k !== 'leap' || now > A.t0 + A.wd) return 0; return Math.sin(Math.PI * RU.bossActPos(A, now)[2]) * (2 + Math.hypot(A.x1 - A.x, A.z1 - A.z) * .2); };
// a monster's blow: it winds up for WINDUP s with a red ring on the ground where it lands, so you can step out (or break it with a heavy blow)
const WINDUP = .45;
// the wind-up: a red disc fills out to the edge ring until the blow lands; drawn over the grass so it is never hidden
function windupFx(e) {
  const R = 1.8 + e.r, y = heightAt(e.x, e.z) + .1; ring(e.x, e.z, R, 0xff4a30, WINDUP, 0); const edge = rings[rings.length - 1];
  const m = new THREE.Mesh(new THREE.CircleGeometry(R, 40), new THREE.MeshBasicMaterial({ color: 0xff3020, transparent: true, opacity: .25, depthTest: false, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.set(e.x, y, e.z); scene.add(m); const fill = { m, t: 0, dur: WINDUP, fill: 1, r: R }; rings.push(fill);
  for (const r of [edge, fill]) { r.m.material.depthTest = false; r.m.renderOrder = 6; } e.wuFx = [edge, fill];
  e.flash = Math.max(e.flash || 0, .08); emit(e.x, 2 * (e.big ? e.base * .8 : 1), e.z, { n: 6, color: [1, .35, .2], size: 12, life: WINDUP, speed: .6 });
}
function wuEnd(e) { wuStop(e); dmgText(e.x, 2.9, e.z, 'interrupted', '#ffd060'); }
function enemyAttack(e, d, T) {
  const big = e.big, king = e.boss, k = Math.max(1, e.r / 1.5), reach = (king ? 5 : 3.4) * k; // k: a very big beast (wider than 1.5 m) slams from further and wider
  if (big && d < reach && now > e.slamCd) {
    e.slamCd = now + (king ? 3.2 : 4.5) * RU.bossCdK(KINDS[e.kind], e); e.atkT = now + 1.1; const rr = (king ? 4.6 : 3.2) * k, dmg = ri(e.dmg[0], e.dmg[1]), src = king ? e.name : aName(e.name);
    slamAt(e.x, e.z, rr, dmg, src, king, e, e.lv); netPub({ t: 'sl', x: +e.x.toFixed(1), z: +e.z.toFixed(1), r: rr, d: dmg, s: src, k: king ? 1 : 0, lv: e.lv });
    return 0;
  }
  if (d > 1.2 + e.r && now > e.atkT) return e.speed;
  if (d <= 1.3 + e.r && now > e.cd && !big) {
    e.cd = now + 1.3; e.atkT = now + WINDUP + .05; const gh = e.ghost; windupFx(e);
    e.wuTimer = setTimeout(() => {
      e.wuTimer = null; e.wuFx = null; if (e.dead) return;
      if (T.me) { if (Math.hypot(player.x - e.x, player.z - e.z) < 1.8 + e.r) { ringTip(true); hurtPlayer(ri(e.dmg[0], e.dmg[1]), aName(e.name), e.lv); if (stats.thorns) hurtEnemy(e, RU.HIT.thorns.flat, null, 'Thorns'); if (gh) emit(player.x, 1.2, player.z, { n: 40, color: [.6, .85, 1], size: 14, life: .7, speed: 2.5 }); } }
      else { const P = NET.peers.get(T.id); if (P && Math.hypot(P.tx - e.x, P.tz - e.z) < 2.4 + e.r) { netPub({ t: 'h', to: T.id, d: ri(e.dmg[0], e.dmg[1]), s: aName(e.name), lv: e.lv }); emit(P.x, 1.2, P.z, { n: 20, color: gh ? [.6, .85, 1] : [1, .4, .3], size: 12, life: .5, speed: 2.5 }); } }
    }, WINDUP * 1000);
    if (e.camp && !e.camp.pup && NET.id) netPub({ t: 'wu', c: e.camp.i, j: e.camp.members.indexOf(e) });
  }
  return 0;
}
function update(dt) {
  uTime.value = uHeat.value = now;
  // player movement
  let mx = 0, mz = 0;
  if (!player.dead) {
    if (held('up', 'ArrowUp')) mz--; if (held('down', 'ArrowDown')) mz++;
    if (held('left', 'ArrowLeft')) mx--; if (held('right', 'ArrowRight')) mx++;
    if (mx || mz) { moveTarget = null; chase = null; walkTo = null; channel = null; work = null; }
    if (rightHeld && cls === 'poach') basicShot(cursorDir());
    if (chase) { if (chase.dead) chase = null; else { const dx = chase.x - player.x, dz = chase.z - player.z, d = Math.hypot(dx, dz); if (cls === 'poach' && !bare() && d > 1.5 + chase.r && d < 16) { player.face = Math.atan2(dx, dz); basicShot([dx / d, dz / d]); } else if (d > 1.5 + chase.r) { mx = dx / d; mz = dz / d; } else { player.face = Math.atan2(dx, dz); swing(); } } }
    else if (walkTo) { const dx = walkTo.x - player.x, dz = walkTo.z - player.z, d = Math.hypot(dx, dz); if (d > 2.4) { mx = dx / d; mz = dz / d; } else { player.face = Math.atan2(dx, dz); if (walkTo.node) startWork(walkTo); else openNpc(walkTo); walkTo = null; } }
    else if (moveTarget) { const T = moveTarget, dx = T.x - player.x, dz = T.z - player.z, d = Math.hypot(dx, dz); if (d < .2) moveTarget = null; else { mx = dx / d; mz = dz / d;
      // stuck against a tree or a wall: stop instead of walking on the spot
      if (!T.st || now - T.st > .8) { if (T.st && Math.hypot(player.x - T.sx, player.z - T.sz) < .4) moveTarget = null; else { T.st = now; T.sx = player.x; T.sz = player.z; } } } }
  }
  if (work) { if (player.dead || chase) work = null; else { mx = mz = 0; workTick(dt); } }
  if (channel) { mx = mz = 0; channel.t += dt; if (R() < dt * 40) { const a = R() * 6.28; emit(player.x + Math.cos(a) * 1.2, .2, player.z + Math.sin(a) * 1.2, { n: 1, color: [.5, .75, 1], size: 12, life: .8, speed: .2, vy: 2.5, drag: 0 }); } if (channel.t > 1.3) { finishScroll(); channel = null; } }
  if (player.leap) {
    const L = player.leap; L.t = Math.min(1, L.t + dt / .45); mx = mz = 0;
    player.x = lerp(L.x0, L.x1, L.t); player.z = lerp(L.z0, L.z1, L.t);
    if (L.t >= 1) { player.leap = null; landLeap(); }
  }
  if (joy.on && !player.leap && !player.dead) { mx = joy.dx; mz = joy.dy; moveTarget = null; chase = null; walkTo = null; channel = null; work = null; }
  if (player.roll > 0) { player.roll -= dt; mx = player.rollX; mz = player.rollZ;
    if (cls === 'turf') for (const e of enemies) { // the shoulder push: shoves (no damage) whatever it runs into, once per dash
      if (e.dead || e.rise < 1 || e.big || player.shoved.includes(e) || Math.hypot(e.x - player.x, e.z - player.z) > e.r + .9) continue;
      player.shoved.push(e); e.kx += player.rollX * 3; e.kz += player.rollZ * 3; SFX.hit(); emit(e.x, .8, e.z, { n: 10, color: [.7, .65, .5], size: 12, life: .4, speed: 2 }); }
    else if (cls === 'poach' && (player.trail += dt) > .06) { player.trail = 0; shade(); }
    if (cls === 'turf' && R() < dt * 50) emit(player.x, .2, player.z, { n: 1, color: [.6, .55, .45], size: 14, life: .5, speed: 1, up: .3 }); }
  shadeTick(dt); slashTick(dt); pendTick();
  const ml = Math.hypot(mx, mz), wet = heightAt(player.x, player.z) < WL;
  const spd = player.roll > 0 ? (player.dash || DASH.turf).spd : ml ? 4.4 * (1 + stats.speed / 100) * (wet ? .55 : 1) * (player.slowT > now ? player.slowK || .4 : 1) : 0;
  if (ml) { player.x += mx / ml * spd * dt; player.z += mz / ml * spd * dt; player.face = Math.atan2(mx, mz); if (wet && R() < dt * 14) emit(player.x, WL + .05, player.z, { n: 4, color: [.4, .6, .7], size: 10, life: .5, speed: 1.2, grav: 6 }); }
  if (player.shove) { const S = player.shove, k = Math.min(dt, S.t); player.x += S.vx * k; player.z += S.vz * k; if ((S.t -= dt) <= 0) player.shove = null; } // thrown aside or drawn in by a boss
  player.moving = ml > 0 || !!player.leap;
  collide(player, .4);
  const py = Math.max(heightAt(player.x, player.z), WL - .35);
  const hg = player.h.g; hg.position.set(player.x, py, player.z); hg.visible = !(player.dead && (now - player.deadT > 1.8 || !MD.canFall(player.h))) && !(now < (player.blinkT || 0)); // falling takes about a second, then the body fades into the respawn
  hg.rotation.y = lerpAngle(hg.rotation.y, player.face, Math.min(1, dt * 14));
  hg.rotation.x = player.roll > 0 && cls === 'turf' ? .35 : 0; // a forward lean in the shoulder push (the Poacher's roll is in the animation)
  if (player.leap) hg.position.y += Math.sin(player.leap.t * Math.PI) * 2.2;
  const B = player.blow || PLAIN, sk = (now - player.swingT) / (player.swingDur || .3), swingLast = player.swingT >= (player.shotT || -9);
  const ak = bare() ? (now - (player.punchT || -9)) / .3 : swingLast ? sk : (now - player.shotT) / (player.shotDur || .3); // the pose follows the last swing or cast (fists: only a real punch, not gathering or cooking)
  if (!(ak >= 0 && ak < 1)) player.h.style = null; // a finished blow or cast leaves no pose behind (channelling uses the class pose)
  player.h.work = !!work;
  player.h.air = !!player.leap; // in the air: the feet do not plant
  player.h.dead = player.dead; player.h.push = player.roll > 0 && cls === 'turf';
  animate(player.h, spd, dt, ak >= 0 && ak < 1 ? ak : channel && !bare() ? .5 : 0); forgeTick(player.h, gear, dt);
  if (sk >= 0 && sk < B.hit && !player.swingHit && !player.dead && !lungeBlocked()) { const v = B.step / (B.dur * B.hit) * dt; player.x += Math.sin(player.face) * v; player.z += Math.cos(player.face) * v; } // the lunge, spread over the wind-up
  if (sk > B.hit && !player.swingHit && !player.dead) {
    player.swingHit = true;
    const fx = Math.sin(player.face), fz = Math.cos(player.face);
    if (bare()) { for (const e of enemies) { if (e.dead || e.rise < 1) continue; const dx = e.x - player.x, dz = e.z - player.z, d = Math.hypot(dx, dz); if (d < 1.6 + e.r && (dx * fx + dz * fz) / (d || 1) > .4) { hurtEnemy(e, hitRoll('fist'), { x: dx / d * .8, z: dz / d * .8 }, 'Fist'); break; } } }
    else for (const e of enemies) { if (e.dead || e.rise < 1) continue; const dx = e.x - player.x, dz = e.z - player.z, d = Math.hypot(dx, dz); if (d < 1.9 * B.r / 2 + e.r && (dx * fx + dz * fz) / (d || 1) > B.cone) { const hd = Math.round(hitRoll('melee') * RU.MELEE_MUL[cls] * B.dmg); hurtEnemy(e, hd, { x: dx / d * B.kb, z: dz / d * B.kb }, null, B.brk); if (B.bleed && !e.dead) { e.bleed = 3; e.bleedT = 1; e.bleedD = Math.max(1, Math.round(hd * B.bleed * RU.dmgOutMul(e.lv - lvl))); } } }
    if (!bare()) slashFx(B);
    if (B.heavy && !bare()) heavyFx(fx, fz);
  }
  duelRingKeep();
  const town = inTown(player.x, player.z);
  lightTick(); netTick(dt); wispTick(dt); trapTick(); if (now > (tutTick.t || 0)) { tutTick.t = now + .5; tutTick(); }
  if (!player.dead && now > tpCool && !channel && !player.leap) {
    for (const [E, N, D, nm] of [[ENT, ENTN, DUN, TDUN ? TDUN.n : 'The Undercroft'], [ENT2, ENTN2, DUN2, 'The Sunken Chapel']]) {
      if (DU.foe && Math.hypot(player.x - (inDun(player.x) ? D.exit.x : E.tx), player.z - (inDun(player.x) ? D.exit.z : E.tz)) < 1.2) { duelNo(); break; } // the stairs would carry you out of the duel ring
      if (!inDun(player.x) && Math.hypot(player.x - E.tx, player.z - E.tz) < 1.2) { tpCool = now + 1.5; teleport(D.exit.x, D.exit.z + 3.5); log(`You go down the stairs into ${nm}…`, 'sys'); break; }
      if (inDun(player.x) && dunOf(player.x) === D && Math.hypot(player.x - D.exit.x, player.z - D.exit.z) < 1.1) { tpCool = now + 1.5; teleport(E.x - N.x * 3.6, E.z - N.z * 3.6); log('You climb back up into the night air.', 'sys'); break; }
    }
  }
  if (!player.dead && !channel && !player.leap && !inDun(player.x)) for (const G of GATES) {
    const d = Math.hypot(player.x - G.x, player.z - G.z), p = d < 30 && project(G.x, heightAt(G.x, G.z) + 4.4, G.z);
    G.label.style.display = p && p.vis ? '' : 'none'; if (p) { G.label.style.left = p.x + 'px'; G.label.style.top = p.y + 'px'; }
    if (d < 1.7 && G.open && (!G.bar || RU.roadOpen(roads, G.to))) { if (DU.foe) duelNo(); else if (now > DU.endT + 3) travel(G.to, G.tx, G.tz, G.n); }
    else if (d < 3.4 && G.bar && !RU.roadOpen(roads, G.to) && now > (G.said || 0)) { G.said = now + 6; toast(`The road to ${G.n} asks a toll: talk to the toll-keeper`); }
    else if (d < 3.4 && !G.open && now > (G.said || 0)) { G.said = now + 6; toast(`The road to ${G.n} is not open yet`); }
  }
  roadTick(); homeTick();
  if (town && R() < dt * .35) SFX.note();
  if (envDun && R() < dt * .5) SFX.drip();
  if (player.food) { if (now < player.food.until) player.hp = Math.min(player.maxHp, player.hp + player.food.rate * dt); else player.food = null; }
  player.hp = Math.min(player.maxHp, player.hp + (2 + stats.regen + (town ? player.maxHp * .05 : 0)) * dt); player.mp = Math.min(player.maxMp, player.mp + (4 + rank('well') * .8 + (town ? player.maxMp * .05 : 0)) * dt);
  uPlayer.value.set(player.x, py, player.z);
  pRing.position.set(player.x, py + .06, player.z); pRing.visible = !player.dead; pRing.material.opacity = .22 + Math.sin(now * 3) * .06;
  const lw = player.h.g.userData.lantern.getWorldPosition(v3);
  lantern.position.set(lw.x, lw.y + .1, lw.z); lantern.intensity = player.dead ? 0 : 18 + Math.sin(now * 13) * 1.2 + R() * 1.5;
  // camps wake up as you approach and fall asleep behind you
  if (now > campT) { campT = now + .4; campTick(); wildTick(); const zi = zoneAt(player.x, player.z); if (zi !== zoneI) { SFX.zone(zi); if (zoneI >= 0) zoneBanner(zi); zoneI = zi; } }
  if (now > saveT) { saveT = now + 12; save(); }
  // enemies
  for (let i = enemies.length - 1; i >= 0; i--) {
    const e = enemies[i], ghost = e.ghost || e.drift; /* drift: a Flamecaller moves as a Hedge Hag does */
    if (e.duel) { e.x = e.peer.x; e.z = e.peer.z; e.kx = e.kz = 0; continue; }
    if (e.dead) { e.dead += dt; if (dying(e, dt)) removeEnemy(e); continue; }
    if (e.rise < 1) { if (e.rise === 0 && Math.hypot(e.x - player.x, e.z - player.z) < 14) SFX.rise(); e.rise = Math.min(1, e.rise + dt * .5); if (!ghost && R() < dt * 20) emit(e.x, WL, e.z, { n: 3, color: [.3, .5, .6], size: 10, life: .6, speed: 1.5, grav: 5 }); }
    const hd = Math.hypot(e.hx - e.x, e.hz - e.z), pup = e.camp && e.camp.pup;
    let spd = 0, tx = 0, tz = 0;
    const busy = e.mv && now < e.mv.end, runs = e.mv && (e.mv.k === 'rush' || e.mv.k === 'leap') && now < e.mv.end + .3; // a boss's move under way: it follows the move, not the snapshots
    if (runs) { const [x, z] = RU.bossActPos(e.mv, now); e.x = x; e.z = z; e.pspd = 0; }
    else if (pup) {
      const px = e.px ?? e.x, pz = e.pz ?? e.z, ox = e.x, oz = e.z, k = Math.min(1, dt * 8);
      e.x = lerp(e.x, px, k); e.z = lerp(e.z, pz, k); if (Math.hypot(px - e.x, pz - e.z) > 12) { e.x = px; e.z = pz; }
      e.pspd = Math.hypot(e.x - ox, e.z - oz) / Math.max(dt, 1e-3);
    } else if (busy) {} else {
    if (e.flee) [spd, tx, tz] = fleeStep(e, e.rise >= 1 ? nearestPlayer(e.x, e.z, KINDS[e.kind].aggro) : null, hd);
    else if (e.state === 'idle') {
      const T0 = e.rise >= 1 ? nearestPlayer(e.x, e.z, KINDS[e.kind].aggro) : null;
      if (T0 && (T0.lv - e.lv < 6 || Math.hypot(T0.x - e.x, T0.z - e.z) < KINDS[e.kind].aggro * .5)) { e.tg = T0.id; aggro(e); }
      else {
        if (now > e.wt) { e.wt = now + 3 + R() * 5; const a = R() * 6.28, r = R() * (e.boss ? 2 : 4); e.wx = e.hx + Math.cos(a) * r; e.wz = e.hz + Math.sin(a) * r; }
        const wx = e.wx - e.x, wz = e.wz - e.z, wd = Math.hypot(wx, wz);
        if (wd > .3) { spd = e.speed * .35; tx = wx / wd; tz = wz / wd; e.face = Math.atan2(wx, wz); }
      }
    }
    if (e.state === 'chase') {
      let T = playerById(e.tg); if (!T) { T = nearestPlayer(e.x, e.z, 22); if (T) e.tg = T.id; }
      const leash = e.kind === 'king' ? !T || Math.hypot(T.x - ARENA.x, T.z - ARENA.z) > ARENA.r + 9 : hd > 28;
      if (!T || leash) { e.state = 'return'; e.tg = null; }
      else if (e.rise >= 1) { const dx = T.x - e.x, dz = T.z - e.z, d = Math.hypot(dx, dz) || 1; e.face = Math.atan2(dx, dz); tx = dx / d; tz = dz / d; let mv; if (e.ranged) { spd = d < 5 ? -e.speed * .8 : d > 9 ? e.speed : 0; if (d < 13 && now > e.cd) { e.cd = now + 2.4; e.atkT = now + .3; eshot(e, dx / d, dz / d); } } else if (e.boss && RU.bossRage(KINDS[e.kind], e)) spd = bossRoar(e); else if (e.boss && now > e.atkT && (mv = RU.bossMove(KINDS[e.kind], e, now, d, heroDists(e)))) spd = mv === 'leap' ? bossLeap(e, T) : mv === 'rush' ? bossRush(e) : bossGust(e); else if (KINDS[e.kind].fire && e.boss && now > e.atkT && now > (e.fireT ??= now + KINDS[e.kind].fire.every * .4)) spd = bossFire(e); else if (KINDS[e.kind].cone && e.boss && now > e.atkT && now > (e.coneT ??= now + KINDS[e.kind].cone.every * .6)) spd = bossCone(e); else spd = enemyAttack(e, d, T); }
    }
    if (e.state === 'return') {
      const rx = e.hx - e.x, rz = e.hz - e.z;
      if (hd < .6) { e.state = 'idle'; e.hp = e.maxHp; e.burn = 0; e.bleed = 0; e.rage = false; e.speed = KINDS[e.kind].speed; e.leapT = e.rushT = e.gustT = e.coneT = e.fireT = undefined; } // home and whole again: calm, its moves wait anew
      else { spd = e.speed * 1.5; tx = rx / hd; tz = rz / hd; e.face = Math.atan2(rx, rz); e.hp = Math.min(e.maxHp, e.hp + e.maxHp * dt * .2); }
    }
    }
    if (e.root > now) spd = 0;
    if (spd) { const wob = ghost && e.state === 'chase' ? Math.sin(now * 2.3 + (e.ghost ? e.h.phase : e.wph)) * .9 : 0; e.x += (tx - tz * wob) * spd * dt; e.z += (tz + tx * wob) * spd * dt; }
    e.x += e.kx * dt * 4; e.z += e.kz * dt * 4; e.kx *= Math.max(0, 1 - dt * 6); e.kz *= Math.max(0, 1 - dt * 6);
    if (!ghost) collide(e, e.r);
    else if (R() < dt * 6) emit(e.x, 1 + R() * .6, e.z, { n: 1, color: e.ghost ? [.55, .8, 1] : [1, .5, .15], size: 9, life: .9, speed: .3, vy: .4 });
    // enemies never wander into the village
    const er = Math.hypot(e.x, e.z); if (er < 30 && !ATILE) { e.x *= 30 / er; e.z *= 30 / er; }
    for (const o of enemies) if (o !== e && !o.dead) { const ox = e.x - o.x, oz = e.z - o.z, od = Math.hypot(ox, oz), m = e.r + o.r; if (od < m && od > 1e-4) { e.x += ox / od * (m - od) * .5; e.z += oz / od * (m - od) * .5; } }
    const ey = ghost ? Math.max(heightAt(e.x, e.z), WL) + .25 - (e.ghost ? 0 : (1 - e.rise) * 2.2) : Math.max(heightAt(e.x, e.z), WL - .4) - (1 - e.rise) * 2.2;
    e.h.g.position.set(e.x, ey + leapLift(e), e.z); e.h.g.rotation.y = lerpAngle(e.h.g.rotation.y, e.face, Math.min(1, dt * (runs ? 14 : 8)));
    if (e.boss && e.h.mon) { const T = e.state === 'chase' ? nearestPlayer(e.x, e.z, 45) : null; e.h.look = T ? clamp(((Math.atan2(T.x - e.x, T.z - e.z) - e.h.g.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI, -.7, .7) : 0; } // a boss's head turns to its target (40 degrees at most)
    stagger(e, dt);
    const big = e.big;
    const ak = pup ? e.pak || 0 : e.atkT > now - .35 && e.atkT < now + 1.2 ? clamp(1 - (e.atkT - now) / (big ? 1.1 : .3), 0, 1) : 0; e.ak = ak;
    // a 3D monster far off is not drawn or animated: skinned meshes are never culled by the camera (their bounds do not follow the bones)
    if (e.h.mon) { const near = Math.hypot(e.x - player.x, e.z - player.z) < MON_FAR; e.h.g.visible = near; if (near) MD.animateMon(e.h, pup ? e.pspd : spd, dt, ak, big ? 1.1 : .3); } else animate(e.h, pup ? e.pspd : spd, dt, ak);
    if (e.squash > 0) { e.squash = Math.max(0, e.squash - dt); const q = e.squash / .18; e.h.g.scale.set(e.base * (1 + q * .22), e.base * (1 - q * .2), e.base * (1 + q * .22)); }
    if (e.ghost && e.rise < 1) e.h.mats[0].opacity *= e.rise;
    if (e.bleed > 0) { e.bleed -= dt; e.bleedT -= dt; if (R() < dt * 12) emit(e.x + (R() - .5) * .5, .7 + R() * .6, e.z + (R() - .5) * .5, { n: 1, color: [.75, .08, .08], size: 9, life: .5, speed: .2, vy: -1 });
      if (e.bleedT <= 0) { e.bleedT = 1; e.hp -= e.bleedD; if (e.camp && e.camp.pup) netPub({ t: 'd', c: e.camp.i, j: e.camp.members.indexOf(e), d: e.bleedD, k: 'bleed' }); dmgText(e.x, 2.2, e.z, e.bleedD, '#e04848'); if (e.hp <= 0) hurtEnemy(e, 1, null, 'Bleeding'); } }
    if (e.burn > 0) { e.burn -= dt; e.burnT = (e.burnT || 0) - dt; if (R() < dt * 25) emit(e.x + (R() - .5) * .6, .6 + R(), e.z + (R() - .5) * .6, { n: 1, color: [1, .5, .1], size: 10, life: .5, speed: .3, vy: 1.2 }); if (e.burnT <= 0) { e.burnT = .5; const bd = Math.max(1, Math.round(RU.HIT.burn.flat * RU.dmgOutMul(e.lv - lvl))); e.hp -= bd; if (e.camp && e.camp.pup) netPub({ t: 'd', c: e.camp.i, j: e.camp.members.indexOf(e), d: bd, k: 'burn' }); dmgText(e.x, 2.2, e.z, bd, '#ff8a3a'); if (e.hp <= 0) hurtEnemy(e, 1, null, 'Burning'); } }
    if (e.flash > 0) { e.flash -= dt; flash(e.h, e.flash > 0 ? .9 : 0); }
  }
  // villagers: idle, turn to face you, the smith hammers away
  for (const n of NPCS) {
    if (n.chest || n.board) continue;
    const d = Math.hypot(player.x - n.x, player.z - n.z), want = d < 7 ? Math.atan2(player.x - n.x, player.z - n.z) : n.home;
    n.h.g.rotation.y = lerpAngle(n.h.g.rotation.y, want, Math.min(1, dt * 4));
    const hammer = n.id === 'wubbe' && talkTo !== n ? (now * .7) % 1 : 0;
    animate(n.h, 0, dt, hammer < .5 ? hammer * 2 : 0);
    if (hammer > .42 && hammer < .45 && d < 20 && !n.clank) { n.clank = 1; SFX.clank(); emit(n.x + Math.sin(n.home) * 1.6 + 1.5, 1, n.z + Math.cos(n.home) * 1.6, { n: 12, color: [1, .7, .3], size: 9, life: .4, speed: 3 }); } else if (hammer < .4) n.clank = 0;
  }
  if (talkTo && Math.hypot(player.x - talkTo.x, player.z - talkTo.z) > 7) closeNpc();
  for (const L of LAMPS) wantLight(L.x, L.y, L.z, L.c, L.i * (L.forge ? .8 + Math.sin(now * 9) * .15 + R() * .1 : 1), L.forge ? 8 : 12);
  for (const s of mills) s.rotation.z -= dt * .5;
  // portal home
  if (portal) {
    for (const g of [portal.a, portal.b]) if (g) { g.rotation.y += dt * .8; const p = g.position; wantLight(p.x, p.y + 1.4, p.z, 0x6aa8ff, 8, 7); if (R() < dt * 20) emit(p.x + (R() - .5), p.y + .2, p.z + (R() - .5), { n: 1, color: [.5, .75, 1], size: 9, life: 1, speed: .2, vy: 1.6, drag: 0 }); }
    if (portal.b && now > portal.cool && Math.hypot(player.x - 4, player.z - 6.5) < 1.1) if (DU.foe) duelNo(); else if (now > DU.endT + 3) { const { x, z, ar } = portal; dropPortal(); if (ar !== AREA) travel(ar, x + 1.4, z + 1.4, 'the portal'); else { teleport(x + 1.4, z + 1.4); toast('Back through the portal'); save(); } }
  }
  // wisps
  for (const w of wisps) {
    const pd = Math.hypot(player.x - w.x, player.z - w.z); w.m.visible = pd < 70; if (pd > 70) continue;
    if (now > w.t) { const a = R() * 6.28; w.vx = Math.cos(a) * .9; w.vz = Math.sin(a) * .9; w.t = now + 2 + R() * 3; }
    if (Math.hypot(w.hx - w.x, w.hz - w.z) > 8) { w.vx += (w.hx - w.x) * dt * .1; w.vz += (w.hz - w.z) * dt * .1; }
    if (pd < 8 && pd > 3) { w.vx += (player.x - w.x) / pd * dt * .6; w.vz += (player.z - w.z) / pd * dt * .6; }
    w.x += w.vx * dt; w.z += w.vz * dt;
    const wy = Math.max(heightAt(w.x, w.z), WL) + 1.2 + Math.sin(now * 2 + w.ph) * .25; w.m.position.set(w.x, wy, w.z);
    wantLight(w.x, wy, w.z, 0x8affc8, 4 + Math.sin(now * 3 + w.ph) * 1.2, 9);
    if (R() < dt * 8) emit(w.x, wy, w.z, { n: 1, color: [.5, 1, .75], size: 8, life: 1, speed: .3, vy: .3 });
  }
  // bolts
  for (let i = bolts.length - 1; i >= 0; i--) {
    const b = bolts[i]; b.t += dt;
    if (b.target && !b.target.dead) { const dx = b.target.x - b.x, dz = b.target.z - b.z, d = Math.hypot(dx, dz); b.vx = lerp(b.vx, dx / d * 12, dt * 6); b.vz = lerp(b.vz, dz / d * 12, dt * 6); }
    b.x += b.vx * dt; b.z += b.vz * dt;
    const wall = wallAt(b.x, b.z);
    if (b.arrow) {
      if (b.m) { b.m.position.set(b.x, b.y, b.z); b.m.rotation.x = b.t * 28; } // end over end
      emit(b.x, b.y, b.z, { n: 1, color: [.9, .88, .75], size: 7, life: .1, speed: .1 });
      let hit = b.t > .85 || wall;
      for (const e of enemies) { if (e.dead || e.rise < 1 || (b.hits && b.hits.includes(e))) continue; if (Math.hypot(e.x - b.x, e.z - b.z) < e.r + .35) { hurtEnemy(e, b.weak ? Math.max(1, Math.round(dmgRoll(10, 14) * RU.hitCo('arrow'))) : hitRoll('arrow'), { x: b.vx * .04, z: b.vz * .04 }, 'Throwing Knife'); (b.hits ??= []).push(e); if (b.hits.length > rank('pierce')) hit = true; break; } }
      if (hit) { emit(b.x, b.y, b.z, { n: 14, color: [.9, .85, .7], size: 10, life: .3, speed: 2.5 }); if (b.m) scene.remove(b.m); bolts.splice(i, 1); }
      continue;
    }
    emit(b.x, b.y, b.z, { n: 5, color: [1, .55, .15], size: 15, life: .4, speed: .7 });
    if (R() < .5) emit(b.x, b.y, b.z, { n: 1, color: [1, .9, .5], size: 9, life: .7, speed: .2, grav: -1 });
    wantLight(b.x, b.y, b.z, 0xff8a30, 18 + R() * 4, 10);
    let hit = b.t > 1.6 || wall;
    for (const e of enemies) { if (e.dead || e.rise < 1) continue; if (Math.hypot(e.x - b.x, e.z - b.z) < e.r + .4) { hurtEnemy(e, hitRoll('bolt'), { x: b.vx * .15, z: b.vz * .15 }, 'Colourburst'); hit = true; break; } }
    if (hit) { emit(b.x, b.y, b.z, { n: 70, color: [1, .6, .2], size: 18, life: .7, speed: 4.5 }); emit(b.x, b.y, b.z, { n: 25, color: [1, .9, .55], size: 12, life: 1, speed: 2, grav: -1.5 }); boomP.set(b.x, b.y, b.z); boomT = .45; SFX.boom(); flattenGrass(b.x, b.z, 2.2); scorch(b.x, b.z); bolts.splice(i, 1); }
  }
  boomT = Math.max(0, boomT - dt); if (boomT > 0) wantLight(boomP.x, boomP.y, boomP.z, 0xffa040, boomT * 70, 14);
  // ambient spores
  if (R() < dt * 30) { const a = R() * 6.28, r = 2 + R() * 12; const x = player.x + Math.cos(a) * r, z = player.z + Math.sin(a) * r; emit(x, Math.max(heightAt(x, z), WL) + .3 + R() * 1.5, z, { n: 1, color: [.85, .95, .8], size: 5, life: 2.5, speed: .15, vy: .15, drag: 0 }); }
  // particles
  let n = 0;
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i]; p.t += dt; if (p.t > p.life) { parts[i] = parts[parts.length - 1]; parts.pop(); continue; }
    const f = Math.max(0, 1 - p.drag * dt); p.vx *= f; p.vz *= f; p.vy = p.vy * f - p.grav * dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
  }
  for (const p of parts) { const k = 1 - p.t / p.life; pPos[n * 3] = p.x; pPos[n * 3 + 1] = p.y; pPos[n * 3 + 2] = p.z; pCol[n * 3] = p.c[0] * k; pCol[n * 3 + 1] = p.c[1] * k; pCol[n * 3 + 2] = p.c[2] * k; pSize[n] = p.size; n++; }
  pGeo.setDrawRange(0, n); pGeo.attributes.position.needsUpdate = pGeo.attributes.color.needsUpdate = pGeo.attributes.size.needsUpdate = true;
  pMat.uniforms.scale.value = H * dpr * rScale / 30;
  // rings
  for (let i = rings.length - 1; i >= 0; i--) { const r = rings[i]; r.t += dt; const k = r.t / r.dur; if (k >= 1) { scene.remove(r.m); r.m.geometry.dispose(); r.m.material.dispose(); rings.splice(i, 1); continue; } if (r.fill) { r.m.scale.setScalar(.12 + .88 * k); r.m.material.opacity = .18 + .27 * k; continue; } if (r.grow) r.m.scale.setScalar(1 + k * r.grow); r.m.material.opacity = r.grow ? 1 - k : .5 + Math.sin(now * 20) * .3 + k * .2; }
  updateOrbs(dt); updateRemains(dt); updateDrops(dt); nodeTick(); updateEshots(dt); flushLights();
  comboT -= dt; if (comboT <= 0 && combo) { combo = 0; }
  // camera
  kick.x *= Math.max(0, 1 - dt * 10); kick.z *= Math.max(0, 1 - dt * 10);
  const cx = player.x + (R() - .5) * shake + kick.x, cz = player.z + (R() - .5) * shake + kick.z; shake = Math.max(0, shake - dt * 1.8);
  fovPunch *= Math.max(0, 1 - dt * 8); const fv = fov0 - fovPunch; if (Math.abs(camera.fov - fv) > .01) { camera.fov = fv; camera.updateProjectionMatrix(); }
  vign = Math.max(0, vign - dt * 1.6); $('#vign').style.opacity = Math.max(vign, player.hp / player.maxHp < .3 ? .35 + Math.sin(now * 5) * .15 : 0);
  zoom = lerp(zoom, zoomT, Math.min(1, dt * 8));
  // a towering monster close by (a 3D Giant is 5.5 m): the camera eases back a little so its head stays in view
  let tall = 0; for (const e of enemies) if (!e.dead && e.h.top && e.h.top * e.h.g.scale.y > 4 && Math.hypot(e.x - player.x, e.z - player.z) < 20) { tall = 1; break; }
  camBig = lerp(camBig, 1 + .3 * tall, Math.min(1, dt * 1.5));
  const CH = CAM_H * zoom * camFit * camBig, CB = CAM_B * zoom * camFit * camBig;
  camera.position.set(lerp(camera.position.x, cx, Math.min(1, dt * 5)), py + CH, lerp(camera.position.z, cz + CB, Math.min(1, dt * 5)));
  camera.lookAt(camera.position.x, py + .6, camera.position.z - CB);
  moon.position.set(player.x - 10, py + 22, player.z + 6); moon.target.position.set(player.x, py, player.z);
}
function lerpAngle(a, b, t) { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return a + d * t; }

// ---------- render ----------
function renderReflection() {
  camera.updateMatrixWorld();
  mirrorCam.position.set(camera.position.x, 2 * WL - camera.position.y, camera.position.z);
  const look = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).add(camera.position);
  look.y = 2 * WL - look.y; mirrorCam.up.set(0, -1, 0); mirrorCam.lookAt(look);
  mirrorCam.projectionMatrix.copy(camera.projectionMatrix); mirrorCam.updateMatrixWorld();
  reflMatrix.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(mirrorCam.projectionMatrix).multiply(mirrorCam.matrixWorldInverse);
  water.visible = false; grass.visible = reeds.visible = false;
  renderer.setRenderTarget(rtRefl); renderer.render(scene, mirrorCam);
  water.visible = true; grass.visible = reeds.visible = true;
}
function hud() {
  duelTick();
  const t = (aimEnemy && !aimEnemy.dead && aimEnemy) || (chase && !chase.dead && chase) || (lastHit && !lastHit.dead && now - lastHitT < 6 && lastHit);
  $('#party').innerHTML = frameHTML(player.name, player.hp, player.maxHp, player.mp, player.maxMp, `<b style="margin-left:0;text-align:left">${lvl} · <span style="color:#e8c060">${gold}g</span></b>`, lvl >= MAXLV ? 1 : xp / xpNeed(), 'me') +
    (NET.pid ? [...NET.peers.values()].filter(P => P.pid === NET.pid).map(P => frameHTML(`<span style="color:#8fe08f">${P.nm} · ${P.lv || 1}</span>`, Math.round(P.hp * 100), 100, 0, 0)).join('') : '') +
    (t ? frameHTML(`<span style="color:${lvCol(t.lv)}">${t.name} · ${t.lv}</span>`, Math.max(0, t.hp), t.maxHp, 0, 0, 0, undefined, 'tg') : '');
  $('#xpt').textContent = lvl >= MAXLV ? `LV ${lvl} · max level` : `LV ${lvl} · ${xp.toLocaleString('en')} / ${xpNeed().toLocaleString('en')} XP`;
  $('.xpbar i').style.width = (lvl >= MAXLV ? 100 : xp / xpNeed() * 100) + '%';
  $('#coords').textContent = zoneInfo(zoneI).n;
  if (!hud.mt || now - hud.mt > .1) { hud.mt = now; minimap(); $('#menutog').classList.toggle('new', !!$('#menu .new')); if ($('#wmap').style.display === 'flex') worldMap(); }
  const pp = project(player.x, -.2, player.z); pLabel.style.left = pp.x + 'px'; pLabel.style.top = pp.y + 'px'; pLabel.textContent = NET.dev ? player.name + ' · DEV' : player.name; pLabel.style.display = player.dead ? 'none' : '';
  if (now < (meBub.t || 0)) { const bp = project(player.x, 3.6, player.z); meBub.style.left = bp.x + 'px'; meBub.style.top = bp.y + 'px'; meBub.style.display = ''; } else meBub.style.display = 'none';
  for (const e of enemies) {
    if (e.duel) continue;
    const big = e.big, p = project(e.x, e.h.top ? e.h.top * e.h.g.scale.y + .3 : big ? e.base * 1.95 : e.kind === 'witte' ? 2.8 : 2.2, e.z); // a 3D monster: just over its head
    e.label.style.left = p.x + 'px'; e.label.style.top = p.y + 'px'; e.label.style.display = p.vis && !e.dead && e.rise > .8 && Math.hypot(e.x - player.x, e.z - player.z) < 22 ? '' : 'none';
    e.label.querySelector('i').style.width = Math.max(0, e.hp / e.maxHp * 100) + '%';
    const c = lvCol(e.lv); if (e.lc !== c) { e.lc = c; e.label.querySelector('.lv').style.color = c; }
  }
  const mk = quest.state === 'none' ? '!' : '?', mc = quest.state === 'active' ? '#8a8a8a' : '#ffd84a';
  for (const n of NPCS) {
    const d = Math.hypot(n.x - player.x, n.z - player.z), p = project(n.x, n.chest ? 1.6 : n.board ? 2.9 : 3.1, n.z);
    n.label.style.left = p.x + 'px'; n.label.style.top = p.y + 'px'; n.label.style.display = p.vis && d < 40 ? '' : 'none';
    if (n.id === 'jelte') { const m = n.label.firstChild; if (m.textContent !== mk) m.textContent = mk; m.style.color = mc; }
    if (n.shop === 'embers') { const m = n.label.firstChild, k = mats.ember > 0 ? '✦' : ''; if (m.textContent !== k) { m.textContent = k; m.style.color = RU.MATS.ember.css; } }
    if (n.quest) { const T = tq[tqKey(n)], m = n.label.firstChild, k = !T ? (lvl >= n.quest.lv ? '!' : '') : T.s === 'paid' ? '' : '?'; if (m.textContent !== k) m.textContent = k; m.style.color = T && T.s === 'active' ? '#8a8a8a' : '#ffd84a'; }
    if (n.id === 'trijntje') { const S0 = STORY[story.i], m = n.label.firstChild, k = !S0 ? '' : story.state === 'none' ? (lvl >= S0.lv ? '!' : '') : '?'; if (m.textContent !== k) m.textContent = k; m.style.color = story.state === 'active' ? '#8a8a8a' : '#ffd84a'; }
  }
  const near = !talkTo && !player.dead && nearNpc(3.6), pr = $('#prompt');
  const ptxt = near ? (TOUCH() ? `Tap ${near.name} to talk` : `${K('talk')} · Talk to ${near.name}`) : portal && portal.b && Math.hypot(player.x - 4, player.z - 6.5) < 4 ? 'Step into the portal to return' : channel ? 'Reading the Scroll of Return…' : '';
  if (pr.textContent !== ptxt) { pr.textContent = ptxt; pr.style.display = ptxt ? 'block' : 'none'; }
  $('#cast').style.display = channel ? 'block' : 'none'; if (channel) $('#cast i').style.width = Math.min(100, channel.t / 1.3 * 100) + '%';
  document.querySelectorAll('#hotbar .cd').forEach(el => { const a = el.parentElement.dataset.a, sk = a[0] === 's' && a.length === 2 ? CLASSES[cls].skills[+a[1] - 1] : null, k = sk ? sk.id : a === 'dodge' ? 'roll' : 'pot'; const tot = sk ? sk.cd : k === 'roll' ? .9 : 1; if (sk) el.parentElement.classList.toggle('locked', (sk.lv || 0) > lvl); el.style.height = clamp(((player.cd[k] || 0) - now) / tot, 0, 1) * 100 + '%'; });
  const RI = renderer.info; // the last frame, shadow pass included: what the budget per map counts
  $('#stats').textContent = `FPS ${fps} · ${Math.round(rScale * 100)}% · ${TIER} · ${Math.round(RI.render.triangles / 1000)}k tris · ${RI.render.calls} calls · ${RI.memory.textures} tex · ${RI.memory.geometries} geo · X ${Math.round(player.x)} Y ${Math.round(player.z)}`;
}
// auto quality: on slow devices thin the grass, then drop the reflection pass, then shadows
let slow = 0, qLevel = 0, reflOn = true, qMode = 'auto', showFps = false;
try { showFps = localStorage.getItem('pg.fps') === '1'; } catch (e) {}
document.body.classList.toggle('fps', showFps); // the FPS line: off unless the player turns it on (settings)
qMode = Q0;
function setQuality(m) {
  qMode = m; try { localStorage.setItem('pg.q', m); } catch (e) {}
  if (m === 'low') { qLevel = 3; grass.count = Math.floor(grassFull * .3); reeds.count = Math.floor(reedFull * .6); reflOn = false; renderer.setRenderTarget(rtRefl); renderer.clear(); renderer.setRenderTarget(null); moon.castShadow = false; rScale = .6; }
  else { qLevel = 0; slow = 0; rScale = 1; grass.count = grassFull; reeds.count = reedFull; reflOn = true; moon.castShadow = true; }
  resize();
  const want = m3dMode !== 'simple'; if (want !== m3dOn) { m3dOn = want; buildHero(cls); applyLook(); upgradePeers(); upgradeMonsters(); }
}
const grassFull = grass.count, reedFull = reeds.count;
if (qMode !== 'auto') setQuality(qMode); // a saved Graphics choice applies from the start
function autoQuality() {
  if (now < 3 || qMode !== 'auto') return;
  slow = fps < 32 ? slow + 1 : Math.max(0, slow - 1);
  if (slow < 5 || qLevel >= 3) return;
  slow = 0; qLevel++; rScale = [1, .85, .7, .55][qLevel]; resize();
  if (qLevel === 1) { grass.count = Math.floor(grassFull * .55); reeds.count = Math.floor(reedFull * .6); }
  if (qLevel === 2) { reflOn = false; renderer.setRenderTarget(rtRefl); renderer.clear(); }
  if (qLevel === 3) { grass.count = Math.floor(grassFull * .3); moon.castShadow = false; if (m3dMode === 'auto' && m3dOn) { m3dOn = false; buildHero(cls); applyLook(); upgradePeers(); upgradeMonsters(); } }
}
// the living sky: 1-3 Fen Wyverns of the land's colour fly over the open land, their shadows sweeping the ground, now and then a roar far off
// only a picture: no server, no hitbox, nothing to click; not in the crypts, not on the lowest quality, not without 3D monsters
// the camera hangs 19 m over the hero and looks steeply down, so a wyvern circling high would never be seen: each one sweeps low over you
// (5-7.5 m up, 9-11 m/s, on a gentle curve) and then wheels away out of sight for 12-35 s before it comes back from another side
const SKY = { list: [], n: 1 + [...AREA].reduce((s, ch) => (s * 31 + ch.charCodeAt(0)) >>> 0, 7) % 3, roarT: 25 + Math.random() * 30, on: false };
const SKY_SHADOW = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 2, 32, 32, 31);
  g.addColorStop(0, 'rgba(0,0,0,.55)'); g.addColorStop(.6, 'rgba(0,0,0,.25)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();
function skyMake(i) {
  const K = KINDS.fenwyvern, h = MD.makeMon('fenwyvern', K.base, undefined, 1, 'fenwyvern', broodLook('fenwyvern')); if (!h) return null;
  h.g.rotation.order = 'YXZ'; h.g.scale.setScalar(K.base * 1.3); h.g.traverse(o => { o.castShadow = false; }); h.g.visible = false; scene.add(h.g);
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: SKY_SHADOW, transparent: true, depthWrite: false })); sh.rotation.x = -Math.PI / 2; sh.renderOrder = 1; sh.visible = false; scene.add(sh);
  return { h, sh, t: 0, dur: 0, wait: 3 + i * 9 + Math.random() * 6, p0: null, p1: null, c: null, H: 7 };
}
// a new pass: in from 45 m away, over a point just in front of the hero, out 45 m on the other side, bending a little
function skyPass(s) {
  const a = Math.random() * Math.PI * 2, ux = Math.cos(a), uz = Math.sin(a), mx = player.x + (Math.random() - .5) * 8, mz = player.z + 1 + Math.random() * 4, bend = (Math.random() - .5) * 24;
  s.p0 = [mx - ux * 45, mz - uz * 45]; s.p1 = [mx + ux * 45, mz + uz * 45]; s.c = [mx - uz * bend, mz + ux * bend];
  s.H = 5 + Math.random() * 2.5; s.t = 0; s.dur = 90 / (9 + Math.random() * 2);
}
function sky(dt) {
  const on = monOn() && qLevel < 3 && !inDun(player.x) && !envDun;
  if (on && !SKY.list.length) { if (!MD.monReady('fenwyvern')) MD.loadMon('fenwyvern'); else for (let i = 0; i < SKY.n; i++) { const s = skyMake(i); if (s) SKY.list.push(s); } }
  if (on !== SKY.on) { SKY.on = on; if (!on) for (const s of SKY.list) { s.h.g.visible = s.sh.visible = false; s.dur = 0; s.wait = 5 + Math.random() * 10; } }
  if (!on || !SKY.list.length) return;
  for (const s of SKY.list) {
    if (!s.dur) { s.wait -= dt; if (s.wait > 0) continue; skyPass(s); s.h.g.visible = s.sh.visible = true; }
    s.t += dt; const u = s.t / s.dur;
    if (u >= 1) { s.dur = 0; s.wait = 12 + Math.random() * 23; s.h.g.visible = s.sh.visible = false; continue; }
    const q = 1 - u, x = q * q * s.p0[0] + 2 * q * u * s.c[0] + u * u * s.p1[0], z = q * q * s.p0[1] + 2 * q * u * s.c[1] + u * u * s.p1[1];
    const tx = q * (s.c[0] - s.p0[0]) + u * (s.p1[0] - s.c[0]), tz = q * (s.c[1] - s.p0[1]) + u * (s.p1[1] - s.c[1]);
    const turn = (s.p0[0] - 2 * s.c[0] + s.p1[0]) * tz - (s.p0[1] - 2 * s.c[1] + s.p1[1]) * tx, gy = Math.max(heightAt(x, z), WL);
    s.h.g.position.set(x, gy + s.H + Math.sin(u * Math.PI) * -1.5, z); s.h.g.rotation.y = Math.atan2(tx, tz); s.h.g.rotation.z = clamp(turn * -.0004, -.4, .4); s.h.g.rotation.x = .06;
    MD.animateFly(s.h, dt);
    const span = 5 * s.h.g.scale.x / KINDS.fenwyvern.base; s.sh.position.set(x, gy + .06, z); s.sh.scale.set(span, span * .7, 1); s.sh.rotation.z = s.h.g.rotation.y;
  }
  SKY.roarT -= dt; if (SKY.roarT <= 0) { SKY.roarT = 60 + Math.random() * 60; SFX.roar(); }
}
function frame() {
  const t = performance.now(), raw = Math.min(.05, (t - last) / 1000); last = t;
  let dt = raw;
  if (hitstop > 0) { hitstop -= raw; dt = raw * .05; }
  if (slowmo > 0) { slowmo -= raw; dt *= .35 + .65 * (1 - Math.min(1, slowmo)); }
  now += dt;
  frames++; if (t - fpsT > 500) { fps = Math.round(frames * 1000 / (t - fpsT)); frames = 0; fpsT = t; autoQuality(); }
  update(dt);
  sky(dt);
  for (let i = dmgs.length - 1; i >= 0; i--) { const d = dmgs[i]; d.t += dt; if (d.t > .9) { d.el.remove(); dmgs.splice(i, 1); continue; } const p = project(d.x + d.dx * d.t, d.y + d.t * 2.2 - d.t * d.t * 1.8, d.z); const sc = d.big ? (d.t < .15 ? 1 + (.15 - d.t) * 12 : 1.15) : d.t < .08 ? 1 + (.08 - d.t) * 14 : 1; /* a crit pops bigger and stays larger */ d.el.style.left = p.x + 'px'; d.el.style.top = p.y + 'px'; d.el.style.opacity = 1 - Math.max(0, d.t - .5) * 2.5; d.el.style.transform = `translate(-50%,-50%) scale(${sc})`; }
  if (reflOn && !envDun) renderReflection();
  renderer.setRenderTarget(null); renderer.render(scene, camera);
  hud();
  requestAnimationFrame(frame);
}
// ---------- panels: inventory, shops, talents, map ----------
{
  const inv = $('#inv');
  const hit = ev => ev.target.closest('.is');
  const itOf = el => el.dataset.w === 'bag' ? bag[+el.dataset.i] : gear[el.dataset.i];
  inv.addEventListener('pointermove', ev => { if (ev.pointerType === 'touch') return; const el = hit(ev); const it = el && itOf(el); if (it) showTip(it, ev.clientX, ev.clientY, el.dataset.w); else hideTip(); });
  inv.addEventListener('pointerleave', ev => { if (ev.pointerType !== 'touch') hideTip(); }); // a finger 'leaves' as it lifts: keep its tooltip
  let lastTap = { it: null, t: 0 }, hold = null; const HOLD_MS = 650;
  inv.addEventListener('pointerdown', ev => {
    ev.stopPropagation(); const el = hit(ev); if (!el) { hideTip(); if (ev.target.dataset.a === 'junk') sellJunk(); if (ev.target.dataset.a === 'wear') wearBetter(); if (ev.target.dataset.a === 'link') linkMode(!TCH.pick); if (ev.target.dataset.a === 'close') toggleInv(false); return; }
    const it = itOf(el); if (!it) { hideTip(); return; }
    if (ev.shiftKey || TCH.pick) { ev.preventDefault(); hideTip(); linkPick(it); return; } /* shift-click (or the Link button) links the item in Trade */
    if (ev.pointerType === 'touch') { // touch: first tap shows the tooltip, second tap acts, holding a bag item sells it
      if (el.dataset.w === 'bag' && shopOpen !== 'kist' && shopOpen !== 'markt' && it.rar < 2) { hold = { el, i: +el.dataset.i, it, t: ev.timeStamp }; el.classList.add('hold'); }
      if (lastTap.it !== it || performance.now() - lastTap.t > 1500) { lastTap = { it, t: performance.now() }; showTip(it, ev.clientX, ev.clientY, el.dataset.w); return; }
      endHold();
      lastTap = { it: null, t: 0 };
    }
    if (el.dataset.w === 'bag' && shopOpen === 'kist') { stashPut(+el.dataset.i); return; }
    if (el.dataset.w === 'bag' && shopOpen === 'markt') { mkPick(+el.dataset.i); return; }
    if (el.dataset.w === 'bag' && (ev.button === 2 || shopOpen)) { sell(+el.dataset.i); return; }
    el.dataset.w === 'bag' ? equip(+el.dataset.i) : unequip(el.dataset.i);
  });
  inv.addEventListener('contextmenu', e => e.preventDefault());
  // holding a bag item (touch) sells it: timed on the finger's own clock, so a slow frame never turns a tap into a sale
  const endHold = () => { if (hold) hold.el.classList.remove('hold'); hold = null; };
  inv.addEventListener('pointerup', ev => { const H = hold; endHold(); if (H && ev.timeStamp - H.t >= HOLD_MS && bag[H.i] === H.it) { lastTap = { it: null, t: 0 }; buzz(25); sell(H.i); } });
  inv.addEventListener('pointercancel', endHold);
  const npc = $('#npc');
  // npcGuard: a tap (or click) that opens a panel never also presses what opens under the finger, however long the finger stays down or
  // however busy the page is: the click of a pointer that was down when the panel opened is eaten (for up to 3 s), and so is any click made within 400 ms
  addEventListener('pointerdown', ev => NPC_EAT.down.add(ev.pointerId), true);
  for (const k of ['pointerup', 'pointercancel']) addEventListener(k, ev => { NPC_EAT.down.clear(); if (NPC_EAT.wait && !NPC_EAT.down.size) { NPC_EAT.wait = false; NPC_EAT.until = ev.timeStamp + 150; } }, true);
  npc.addEventListener('click', ev => { if (NPC_EAT.wait && ev.timeStamp - NPC_EAT.t < 3000 || ev.timeStamp <= NPC_EAT.until || ev.timeStamp - NPC_EAT.t < 400) { NPC_EAT.until = 0; ev.stopImmediatePropagation(); ev.preventDefault(); } }, true);
  const emberTip = (k, ev) => { const E = RU.EMBER_ITEMS.find(E => E.k === k); if (E) showTip(RU.emberItem(k, lvl, 0), ev.clientX, ev.clientY, 'shop', `${E.cost} stored embers`); };
  npc.addEventListener('click', ev => { const b = ev.target.closest('[data-salv]'); if (b) { ev.stopPropagation(); salvage(+b.dataset.salv); } const hb = ev.target.closest('[data-home],[data-collect]'); if (hb && !hb.disabled) { ev.stopPropagation(); if (ev.detail < 2 && performance.now() - (homeBuild.t || 0) > 600) { homeBuild.t = performance.now(); if (hb.dataset.home) homeBuild(); else homeCollect(); } } const rd = ev.target.closest('[data-road]'); if (rd && !rd.disabled) { ev.stopPropagation(); if (ev.detail < 2 && performance.now() - (buyRoad.t || 0) > 600) { buyRoad.t = performance.now(); buyRoad(rd.dataset.road); } } if (ev.target.closest('[data-stashbuy]')) { ev.stopPropagation(); if (ev.detail < 2 && performance.now() - (stashBuy.t || 0) > 600) { stashBuy.t = performance.now(); stashBuy(); } } }); // a double click buys one step, never two // Salvage and buying chest room on a full click only: a swipe to scroll never takes an item apart or spends gold
  npc.addEventListener('pointerdown', ev => {
    ev.stopPropagation(); const b = ev.target.closest('button'), row = ev.target.closest('[data-stock]'), sti = ev.target.closest('.is[data-w="stash"]');
    if (sti) { stashTake(+sti.dataset.i); return; }
    if (row && !b && ev.pointerType === 'touch') { const it = stock[+row.dataset.stock]; if (it) showTip(it, ev.clientX, ev.clientY, 'shop', priceOf(it)); }
    const srow = ev.target.closest('[data-setp]'); if (srow && !b && ev.pointerType === 'touch') { const it = setPiece(srow.dataset.setp); if (it) showTip(it, ev.clientX, ev.clientY, 'shop', RU.setPrice(it.t, it.cls, cls)); }
    const erow = ev.target.closest('[data-emb]'); if (erow && !b && ev.pointerType === 'touch') emberTip(erow.dataset.emb, ev);
    if (!b) return;
    if (b.dataset.a === 'close') closeNpc(); else if (b.dataset.a === 'sell') toggleInv(true); else if (b.dataset.buy) buy(b.dataset.buy); else if (b.dataset.buyi) buyItem(+b.dataset.buyi); else if (b.dataset.buyset) buySet(b.dataset.buyset); else if (b.dataset.tier) { renderShop.tier = +b.dataset.tier; renderShop(); } else if (b.dataset.stab) { stashTab = +b.dataset.stab; renderShop(); } else if (b.dataset.craft) craft(b.dataset.craft); else if (b.dataset.upg) upgrade(b.dataset.upg); else if (b.dataset.ward) { useWard = !useWard; renderShop(); } else if (b.dataset.q) questAct(b.dataset.q); else if (b.dataset.s) storyAct(b.dataset.s); else if (b.dataset.tq) tqAct(b.dataset.tq); else if (b.dataset.reeve) reeveIn(); else if (b.dataset.buyem) buyEmber(b.dataset.buyem); else if (b.dataset.buyward) buyWard();
  });
  npc.addEventListener('pointermove', ev => { const sti = ev.target.closest('.is[data-w="stash"]'); if (sti && ev.pointerType !== 'touch') { const it = stash[+sti.dataset.i]; if (it) showTip(it, ev.clientX, ev.clientY, 'stash'); else hideTip(); return; } const row = ev.target.closest('[data-stock]'), srow = ev.target.closest('[data-setp]'); const sp = srow && setPiece(srow.dataset.setp); if (sp && ev.pointerType !== 'touch') { showTip(sp, ev.clientX, ev.clientY, 'shop', RU.setPrice(sp.t, sp.cls, cls)); return; } const erow = ev.target.closest('[data-emb]'); if (erow && ev.pointerType !== 'touch') { emberTip(erow.dataset.emb, ev); return; } const it = row && stock[+row.dataset.stock]; if (it && ev.pointerType !== 'touch') showTip(it, ev.clientX, ev.clientY, 'shop', priceOf(it)); else if (ev.pointerType !== 'touch') hideTip(); });
  npc.addEventListener('pointerleave', ev => { if (ev.pointerType !== 'touch') hideTip(); });
  npc.addEventListener('click', ev => { const b = ev.target.closest('button'); if (!b || b.disabled || !talkTo || !talkTo.board) return; const d = b.dataset;
    if (d.mt) { MKT.tab = d.mt; renderShop(); if (d.mt !== 'sell') mkSee(); }
    else if (d.mkbuy) { mkAct({ v: 'buy', k: +d.mkbuy, p: +d.mkp }); b.disabled = true; SFX.coin(); } /* the button is off until the board answers; a second buy of one offer is refused there */
    else if (d.mkback) { mkAct({ v: 'back', k: +d.mkback }); b.disabled = true; }
    else if (d.mkmail) { mkAct({ v: 'mail' }); b.disabled = true; SFX.coin(); }
    else if (d.mklist) mkList(); });
  npc.addEventListener('change', ev => { const s = ev.target.closest('select[data-mf]'); if (!s) return; const k = s.dataset.mf, F = MKT.f;
    if (k === 'lv') { const [a, b] = s.value.split('-').map(Number); F.lo = a; F.hi = b; } else if (k === 's') F.s = s.value; else F[k] = +s.value; s.blur(); mkSee(); }); /* blur: game keys go back to the game, never to the list */
  npc.addEventListener('input', ev => { if (ev.target.id !== 'mkp') return; ev.target.value = ev.target.value.replace(/\D/g, ''); MKT.price = ev.target.value; const p = +MKT.price, b = $('#npc [data-mklist]');
    $('#mkfee').textContent = mkFeeTxt(p); if (b) b.disabled = !(Number.isInteger(p) && p >= 1 && p <= RU.MARKET_MAX && gold >= RU.marketFee(p)); });
  npc.addEventListener('keydown', ev => { if (ev.target.matches && ev.target.matches('select.mf')) { ev.stopPropagation(); return; } if (ev.target.id !== 'mkp') return; ev.stopPropagation(); if (ev.key === 'Enter') { const b = $('#npc [data-mklist]'); if (b && !b.disabled) mkList(); } if (ev.key === 'Escape') ev.target.blur(); });
  { const mkIt = ev => { const r = ev.target.closest('[data-mkk]'), V = MKT.v; if (!r || !V) return null; const k = +r.dataset.mkk; return k < 0 ? (bag[MKT.pick] || null) : ([...V.list, ...V.mine].find(L => L.k === k) || {}).it || null; };
    npc.addEventListener('pointermove', ev => { if (ev.pointerType === 'touch' || !talkTo || !talkTo.board) return; const it = mkIt(ev); if (it && !ev.target.closest('button,select,input')) showTip(it, ev.clientX, ev.clientY, 'mk'); });
    npc.addEventListener('pointerdown', ev => { if (ev.pointerType !== 'touch' || !talkTo || !talkTo.board || ev.target.closest('button,select,input')) return; const it = mkIt(ev); if (it) showTip(it, ev.clientX, ev.clientY, 'mk'); }); }
  { const lnk = ev => { const s = ev.target.closest && ev.target.closest('.lnk'), L = s && s.parentElement._its; return L ? L[+s.dataset.k] : null; };
    $('#log').addEventListener('pointerdown', ev => { const it = lnk(ev); if (it) { ev.stopPropagation(); showTip(it, ev.clientX, ev.clientY, 'link'); TCH.tip = true; return; } if (TOUCH()) $('#chat').classList.toggle('open'); });
    addEventListener('pointerdown', ev => { if (TCH.tip && !(ev.target.closest && ev.target.closest('.lnk'))) { TCH.tip = false; hideTip(); } }, { capture: true }); /* a link's tooltip closes on the next tap anywhere else */
    $('#log').addEventListener('pointerover', ev => { if (ev.pointerType === 'touch') return; const it = lnk(ev); if (it) showTip(it, ev.clientX, ev.clientY, 'link'); else hideTip(); });
    $('#log').addEventListener('pointerleave', ev => { if (ev.pointerType !== 'touch') hideTip(); }); }
  $('#help').addEventListener('pointerdown', ev => { ev.stopPropagation(); const b = ev.target.closest('button'); if (b && b.dataset.a === 'close') toggleHelp(false); });
  $('#skl').addEventListener('pointerdown', ev => { ev.stopPropagation(); const b = ev.target.closest('button'); if (!b) return; if (b.dataset.a === 'close') toggleSkl(false); else if (b.dataset.a === 'allm') { renderSkl.all = !renderSkl.all; renderSkl(); } else if (b.dataset.cook) cook(b.dataset.cook, +b.dataset.n || 1); else if (b.dataset.use) useMat(b.dataset.use); });
  $('#tal').addEventListener('pointerdown', ev => { ev.stopPropagation(); const b = ev.target.closest('button'); if (!b) return; if (b.dataset.a === 'close') toggleTal(false); else if (b.dataset.tal) learn(b.dataset.tal); else if (b.dataset.fin && FIN[b.dataset.fin]) { finisher = b.dataset.fin; try { localStorage.setItem('pg.fin', finisher); } catch (e) {} renderTal(); } });
  $('#wmap').addEventListener('pointerdown', ev => { ev.stopPropagation(); // a click on the map walks the hero there (outside: just close)
    const r = wmc.getBoundingClientRect();
    if (ev.target === wmc && r.width && !envDun && !player.dead && !travel.go) {
      const x = (ev.clientX - r.left) / r.width * SIZE - HALF, z = (ev.clientY - r.top) / r.height * SIZE - HALF;
      chase = null; walkTo = null; channel = null; work = null; moveTarget = { x: clamp(x, -EDGE, EDGE), z: clamp(z, -EDGE, EDGE) };
    }
    toggleMap(false); });
}
const fresh = !load();
buildHero(cls);
if (fresh) { const st = CLASSES[cls].start; gear.weapon = { id: itemId++, name: st.name, slot: 'weapon', g: st.g, rar: 0, ilvl: 1, stats: { ...st.stats } }; gear.offhand = { id: itemId++, name: 'Lantern', slot: 'offhand', g: 'ò', rar: 0, ilvl: 1, stats: { fire: 5 } }; }
CLASSES[cls].skills.forEach((sk, i) => { const b = $(`#hotbar [data-a="s${i + 1}"]`); b.dataset.lv = sk.lv || 0; b.title = `${sk.n} · ${sk.mp} mana · ${sk.cd}s cooldown`; b.querySelector('.ic').textContent = sk.ic; b.querySelector('.ic').style.color = sk.col; });
recalc(); player.hp = player.maxHp; player.mp = player.maxMp; applyLook(); renderInv(); renderPots(); renderTal(); renderQuest();
player.h.g.rotation.y = player.face;
camera.position.set(player.x, heightAt(player.x, player.z) + CAM_H * camFit, player.z + CAM_B * camFit);
toast('WYVERN ME CRAZY');
log('Welcome to Millbrook. The Bestiary remembers every name.', 'sys');
log(TOUCH() ? 'Drag the stick to walk, tap a monster to fight, tap a villager to talk. Every button: ☰ then ?.' : `${K('up')}${K('left')}${K('down')}${K('right')} or click to walk, click a monster to fight, ${K('talk')} to talk. Every key: ${K('help')}; change them under settings (${K('set')}).`, 'sys');
if (!fresh) log(`Welcome back, ${player.name}. Level ${lvl}, ${gold} gold.`, 'sys');
else log('Sheriff Thomas has work for you on the plaza (!), and Storyteller Sophia has a story to tell.', 'sys');
let news = !fresh && tut >= TUT.length && !localStorage.getItem('pg.news.skills'); if (fresh || (tut >= TUT_SKILLS && !news)) newsSeen();
const showNews = () => { if (!news) return; news = false; newsSeen(); setTimeout(() => { banner('NEW: SKILLS', `Gather, fish, cook, brew and forge · ${TOUCH() ? '☰ then ⚒' : `press ${K('skl')}`}`); log(`New in the realm: seven skills to level. Gather out in the wild, fish, cook at a fire, brew and forge in the village. ${TOUCH() ? 'Open ☰, then ⚒.' : `Press ${K('skl')}.`}`, 'sys'); }, 2500); };
MD.setOnTier(() => { if (player.h.rig) applyLook(); for (const P of NET.peers.values()) if (P.gc && P.h && P.h.rig) dress(P.h, P.c, P.gc, P.wk, P.bare); });
requestAnimationFrame(frame);
loadIcons();
startScreen();
window.__v3 = { SKY, get roads() { return roads; }, buyRoad, get moveTarget() { return moveTarget; }, set aim(e) { aimEnemy = e; }, get embers() { return embers; }, reeveIn, buyEmber, wildTick, DU, peerMenu, duelQuit, peerMsg: (id, d) => netMsg(TOP + 'p/' + id, JSON.stringify(d)), GATES, dodge, blinkTo, toastLoot, NODES, sk, mats, buffs, ground: { heightAt, pondDepth, pathD, freeAt, WL }, stats, cook, useMat, eat, nearFire, startWork, craft, upgrade, toggleSkl, get work() { return work; }, worldDump, worldV, get srvWorld() { return srvWorld(); }, ENT2, DUN2, toggleSet, cloudSave, cloudLoad, get tut() { return tut; }, setQuality, CAMPS_: 0, say: (t) => say(t), ENT, DEXIT, DUN, useSkill, basicShot, leap, nova, shot, volley, story, storyAct, STORY, NET, say, joy, get cls() { return cls; }, get hasChar() { return hasChar; }, info: renderer.info, hurtEnemy, hurtPlayer, player, bag, gear, stats, drops, makeItem, equip, toggleInv, spawnDrop, enemies, swing, castBolt, sweep, NPCS, openNpc, closeNpc, quest, questAct, buy, buyItem, buySet, unequip, setModels, MD, pots, drink, readScroll, teleport, CAMPS, toggleMap, toggleTal, learn, tal, gainXp, get lvl() { return lvl; }, get gold() { return gold; }, set gold(v) { gold = v; }, get fps() { return fps; }, get portal() { return portal; }, get talkTo() { return talkTo; } };
