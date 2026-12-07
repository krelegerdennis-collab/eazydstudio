// Outbreak terrain: hills, rivers and lakes on the sphere planet. Shared by the sim (server + client prediction),
// the bots and the renderer, so everyone sees and plays the same ground. DOM-free, deterministic per seed.
// Written by Claude (AI), 6 Dec 2026 (Dennis: "de wereld is groot genoeg voor iets meer diepgang, heuvels, rivieren").
//
//   const T = terrainFor(seed, cfg);       // null when cfg.terrain is off or the world has no 5 regions
//   T.ground(x, y, z)   -> ground height (u) above the base sphere R at direction (x,y,z) (any length)
//   T.surface(x, y, z)  -> SURF.NONE | WATER | ICE | LAVA  (what your feet are in / on)
//   T.solid(x, y, z)    -> height a projectile stops at: the ground, or the liquid surface above it
//   T.speed(x, y, z)    -> movement multiplier (water/lava slow, ice glides)
//   T.level             -> liquid surface height (u)
//
// Heights are ABSOLUTE above R everywhere in the sim (projectile h, muzzle, eye); a player's feet are at
// ground(p) + jump height. Per biome (CONFIG.regions[t].biome): moss = rolling hills + streams, ice = low hills +
// frozen lakes you glide over, lava = rough hills + lava streams that burn, desert = dunes (dry), meadow = almost
// flat (open fights) + a few brooks. Plazas, the beacon and the town centres stay flat; rivers keep out of towns.
// The field is baked once per seed into a cube-map grid and sampled bilinearly (cheap enough for every projectile step).
import { CONFIG } from './config.js';
import { regionCenters, regionWeights } from './regions.js';
import { seedToUint } from './rng.js';

export const SURF = { NONE: 0, WATER: 1, ICE: 2, LAVA: 3 };
const LIQUID = { moss: SURF.WATER, meadow: SURF.WATER, ice: SURF.ICE, lava: SURF.LAVA, desert: SURF.NONE };

// ---------------------------------------------------------------- noise (integer hash lattice, deterministic)
function hash3(x, y, z, s) {
  let h = (Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177) ^ Math.imul(s, 1103515245)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 2147483648 - 1;   // [-1, 1)
}
function vnoise(x, y, z, s) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let fx = x - xi, fy = y - yi, fz = z - zi;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
  const a = hash3(xi, yi, zi, s), b = hash3(xi + 1, yi, zi, s), c = hash3(xi, yi + 1, zi, s), d = hash3(xi + 1, yi + 1, zi, s);
  const e = hash3(xi, yi, zi + 1, s), f = hash3(xi + 1, yi, zi + 1, s), g = hash3(xi, yi + 1, zi + 1, s), h = hash3(xi + 1, yi + 1, zi + 1, s);
  const x1 = a + (b - a) * fx, x2 = c + (d - c) * fx, x3 = e + (f - e) * fx, x4 = g + (h - g) * fx;
  const y1 = x1 + (x2 - x1) * fy, y2 = x3 + (x4 - x3) * fy;
  return y1 + (y2 - y1) * fz;
}
function fbm(x, y, z, s, oct) {
  let sum = 0, amp = 1, norm = 0;
  for (let o = 0; o < oct; o++) {
    sum += amp * vnoise(x, y, z, s + o * 7919);
    norm += amp; amp *= 0.5;
    x = x * 2.03 + 11.7; y = y * 2.03 - 5.3; z = z * 2.03 + 3.1;
  }
  return sum / norm;
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Point of the sphere farthest from every centre (same Fibonacci search as sim.js farPoint: the beacon square). */
export function farPoint(centers) {
  const N = 4000, ga = Math.PI * (3 - Math.sqrt(5));
  let best = [0, 1, 0], bestV = Infinity;
  for (let i = 0; i < N; i++) {
    const y = 1 - (2 * (i + 0.5)) / N, r = Math.sqrt(1 - y * y), a = ga * i;
    const p = [Math.cos(a) * r, y, Math.sin(a) * r];
    let m = -2;
    for (const c of centers) m = Math.max(m, p[0] * c[0] + p[1] * c[1] + p[2] * c[2]);
    if (m < bestV) { bestV = m; best = p; }
  }
  return best;
}

// ---------------------------------------------------------------- height field
function makeField(seed, cfg) {
  const T = cfg.terrain, R = cfg.planet.radius;
  const s = seedToUint(seed) ^ 0x7e11a3;
  const centers = regionCenters(seed);
  const tower = farPoint(centers);
  const biomes = cfg.regions.map((r) => r.biome);
  const B = T.biomes;
  const plaza = (cfg.town && cfg.town.plazaRadius) || 6;
  const townOuter = cfg.town && cfg.town.bigRing ? cfg.town.bigRing[1] + 6 : plaza + 20;
  const clearT = (cfg.beacon && cfg.beacon.clear) || 8;
  const w = new Array(5);
  const level = T.level, bed = T.bed;
  /** Height + liquid kind at unit p. */
  return function sample(px, py, pz, out) {
    regionWeights([px, py, pz], centers, T.blend, w);
    let amp = 0, river = 0, dune = 0, rough = 0, wide = 0, bi = 0, bw = -1;
    for (let i = 0; i < 5; i++) {
      const b = B[biomes[i]] || B.moss;
      amp += w[i] * b.amp; river += w[i] * b.river; dune += w[i] * (b.dune || 0); rough += w[i] * (b.rough || 0); wide += w[i] * (b.wide || 1);
      if (w[i] > bw) { bw = w[i]; bi = i; }
    }
    // distance to the nearest town centre and to the beacon (u)
    let dc = Infinity;
    for (let i = 0; i < 5; i++) {
      const c = centers[i], d = Math.acos(Math.min(1, Math.max(-1, px * c[0] + py * c[1] + pz * c[2]))) * R;
      if (d < dc) dc = d;
    }
    const dt = Math.acos(Math.min(1, Math.max(-1, px * tower[0] + py * tower[1] + pz * tower[2]))) * R;
    const X = px * R, Y = py * R, Z = pz * R;
    // hills: broad bumps with flat valleys between them
    const k = 1 / T.hillScale;
    const n = fbm(X * k, Y * k, Z * k, s, 3);
    let hill = amp * smooth(-0.12, 0.5, n);
    if (rough > 0) hill += rough * amp * 0.35 * fbm(X * k * 3, Y * k * 3, Z * k * 3, s + 77, 2);
    if (dune > 0) {   // dunes: parallel ridges, bent by noise
      const r = Math.abs(Math.sin((X * 0.8 + Z * 0.6) / 5.5 + fbm(X * 0.05, Y * 0.05, Z * 0.05, s + 5, 2) * 5));
      hill = hill * (1 - dune) + dune * amp * (1 - r) * (1 - r) * (0.6 + 0.4 * smooth(-0.3, 0.3, n));
    }
    // flat plazas and beacon square; gentler ground inside the towns
    const flat = smooth(plaza + 1, plaza + 9, dc) * smooth(clearT - 1, clearT + 6, dt);
    hill *= flat * (0.55 + 0.45 * smooth(townOuter - 8, townOuter + 2, dc));
    // rivers: the zero lines of a large-scale noise (they meander and branch), carved below the liquid level
    const kr = 1 / T.riverScale;
    const rn = Math.abs(fbm(X * kr + 31.4, Y * kr - 12.9, Z * kr + 7.7, s + 1234, 3));
    const rw = T.riverWidth * wide;
    const mask = river * smooth(townOuter - 2, townOuter + 6, dc) * smooth(clearT + 4, clearT + 10, dt);
    let g = hill, kind = SURF.NONE;
    if (mask > 0) {
      const bank = (1 - smooth(rw, rw * T.bank, rn)) * mask;
      const core = (1 - smooth(rw * 0.35, rw, rn)) * Math.min(1, mask * 1.5);
      g = hill * (1 - bank);
      g += (bed - g) * core;
      if (g < level - 0.02) kind = LIQUID[biomes[bi]] || SURF.NONE;
      if (kind === SURF.NONE && g < level) g = level + 0.02;   // dry biome: no hole below the (absent) water
      if (kind === SURF.ICE) g = level;                         // frozen: you walk on the ice sheet
    }
    out[0] = g; out[1] = kind;
    return out;
  };
}

// ---------------------------------------------------------------- baked cube-map grid
function bake(seed, cfg) {
  const N = cfg.terrain.res, M = N + 1;
  const h = new Float32Array(6 * M * M), kind = new Uint8Array(6 * M * M);
  const sample = makeField(seed, cfg), o = [0, 0], d = [0, 0, 0];
  for (let f = 0; f < 6; f++) {
    const a = f >> 1, sg = f & 1 ? -1 : 1, b = (a + 1) % 3, c = (a + 2) % 3;
    for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
      d[a] = sg; d[b] = -1 + (2 * i) / N; d[c] = -1 + (2 * j) / N;
      const l = Math.hypot(d[0], d[1], d[2]);
      sample(d[0] / l, d[1] / l, d[2] / l, o);
      const idx = (f * M + j) * M + i;
      h[idx] = o[0]; kind[idx] = o[1];
    }
  }
  return { N, M, h, kind };
}

function makeTerrain(seed, cfg) {
  const T = cfg.terrain;
  const { N, M, h, kind } = bake(seed, cfg);
  const level = T.level;
  // shared lookup: face + cell + fractions (module scratch: single-threaded)
  let fI = 0, fX = 0, fY = 0, cI = 0, cJ = 0;
  function locate(x, y, z) {
    const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
    let a, m, u, v;
    if (ax >= ay && ax >= az) { a = 0; m = ax; u = y; v = z; }
    else if (ay >= az) { a = 1; m = ay; u = z; v = x; }
    else { a = 2; m = az; u = x; v = y; }
    const sg = (a === 0 ? x : a === 1 ? y : z) < 0 ? 1 : 0;
    fI = a * 2 + sg;
    if (!(m > 0)) { fI = 0; cI = 0; cJ = 0; fX = 0; fY = 0; return; }
    const gx = (u / m + 1) * 0.5 * N, gy = (v / m + 1) * 0.5 * N;
    cI = Math.min(N - 1, Math.max(0, Math.floor(gx))); cJ = Math.min(N - 1, Math.max(0, Math.floor(gy)));
    fX = Math.min(1, Math.max(0, gx - cI)); fY = Math.min(1, Math.max(0, gy - cJ));
  }
  function ground(x, y, z) {
    locate(x, y, z);
    const i0 = (fI * M + cJ) * M + cI, i1 = i0 + M;
    const a = h[i0] + (h[i0 + 1] - h[i0]) * fX, b = h[i1] + (h[i1 + 1] - h[i1]) * fX;
    return a + (b - a) * fY;
  }
  function surface(x, y, z) {
    const g = ground(x, y, z);   // also locates
    if (g > level + 0.03) return SURF.NONE;
    const i = (fI * M + cJ + (fY > 0.5 ? 1 : 0)) * M + cI + (fX > 0.5 ? 1 : 0);
    let k = kind[i];
    if (!k) { const i0 = (fI * M + cJ) * M + cI; k = kind[i0] || kind[i0 + 1] || kind[i0 + M] || kind[i0 + M + 1]; }
    return k;
  }
  const SP = T.speed;
  return {
    seed, level, N, heights: h, kinds: kind,
    ground,
    surface,
    solid(x, y, z) { const g = ground(x, y, z); return g < level && surface(x, y, z) !== SURF.NONE ? level : g; },
    speed(x, y, z) {
      const k = surface(x, y, z);
      return k === SURF.WATER ? SP.water : k === SURF.LAVA ? SP.lava : k === SURF.ICE ? SP.ice : 1;
    },
  };
}

const cache = new Map();   // `${seed}` -> terrain (per config object)
const cfgIds = new WeakMap(); let nextCfg = 1;
/** Terrain for a match seed (cached; at most 8 kept). null when cfg.terrain is off or the world has no 5 regions. */
export function terrainFor(seed, cfg = CONFIG) {
  const T = cfg && cfg.terrain;
  if (!T || T.enabled === false || cfg.teams !== 5 || !Array.isArray(cfg.regions) || cfg.regions.length < 5) return null;
  if (!cfgIds.has(cfg)) cfgIds.set(cfg, nextCfg++);
  const key = cfgIds.get(cfg) + ':' + seedToUint(seed);
  let t = cache.get(key);
  if (!t) {
    t = makeTerrain(seed, cfg);
    cache.set(key, t);
    if (cache.size > 8) cache.delete(cache.keys().next().value);
  }
  return t;
}

/** Renderer helper: one active terrain for this client (set when the match/seed is known). */
export const ACTIVE = { t: null };
export function groundAt(x, y, z) { return ACTIVE.t ? ACTIVE.t.ground(x, y, z) : 0; }
