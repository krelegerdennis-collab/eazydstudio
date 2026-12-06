// Outbreak: vector helpers on the unit sphere. Written by Claude (AI), Gameplay Programmer.
// Positions are unit vectors p=[x,y,z]; directions are unit tangent vectors (perpendicular to p).
// No latitude/longitude anywhere, so no pole problems. Every function takes an optional `out`
// array as last argument to avoid allocation in the hot loop (out may alias an input).
import { CONFIG } from './config.js';

const EPS = 1e-9;

export function vec(x = 0, y = 0, z = 0) { return [x, y, z]; }
export function copy(a, out = [0, 0, 0]) { out[0] = a[0]; out[1] = a[1]; out[2] = a[2]; return out; }
export function set(out, x, y, z) { out[0] = x; out[1] = y; out[2] = z; return out; }
export function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
export function len(a) { return Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]); }

export function add(a, b, out = [0, 0, 0]) {
  out[0] = a[0] + b[0]; out[1] = a[1] + b[1]; out[2] = a[2] + b[2]; return out;
}
export function sub(a, b, out = [0, 0, 0]) {
  out[0] = a[0] - b[0]; out[1] = a[1] - b[1]; out[2] = a[2] - b[2]; return out;
}
export function scale(a, s, out = [0, 0, 0]) {
  out[0] = a[0] * s; out[1] = a[1] * s; out[2] = a[2] * s; return out;
}
export function cross(a, b, out = [0, 0, 0]) {
  const x = a[1] * b[2] - a[2] * b[1];
  const y = a[2] * b[0] - a[0] * b[2];
  const z = a[0] * b[1] - a[1] * b[0];
  out[0] = x; out[1] = y; out[2] = z; return out;
}

/** Normalise. A (near) zero vector gives [0,0,0] (never NaN). */
export function norm(a, out = [0, 0, 0]) {
  const l = len(a);
  if (!(l > EPS)) { out[0] = 0; out[1] = 0; out[2] = 0; return out; }
  const k = 1 / l;
  out[0] = a[0] * k; out[1] = a[1] * k; out[2] = a[2] * k; return out;
}

/** Geodesic (great-circle) distance in world units between unit vectors a and b. */
export function geoDist(a, b, R = CONFIG.planet.radius) {
  let d = dot(a, b);
  if (d > 1) d = 1; else if (d < -1) d = -1;
  return R * Math.acos(d);
}

/** Project v onto the tangent plane at p and normalise. Returns null if the result is ~0. */
export function tangent(p, v, out = [0, 0, 0]) {
  const d = dot(p, v);
  const x = v[0] - p[0] * d, y = v[1] - p[1] * d, z = v[2] - p[2] * d;
  const l = Math.sqrt(x * x + y * y + z * z);
  if (!(l > 1e-9)) return null;
  out[0] = x / l; out[1] = y / l; out[2] = z / l;
  return out;
}

/** Length of v projected on the tangent plane at p (0 for radial or zero vectors). */
export function tangentLen(p, v) {
  const d = dot(p, v);
  const x = v[0] - p[0] * d, y = v[1] - p[1] * d, z = v[2] - p[2] * d;
  return Math.sqrt(x * x + y * y + z * z);
}

/** Some unit tangent at p (deterministic). Used as fallback when a direction degenerates. */
export function anyTangent(p, out = [0, 0, 0]) {
  // Cross with the world axis least aligned with p: never degenerate.
  const ax = Math.abs(p[0]), ay = Math.abs(p[1]), az = Math.abs(p[2]);
  let r;
  if (ax <= ay && ax <= az) r = tangent(p, [1, 0, 0], out);
  else if (ay <= az) r = tangent(p, [0, 1, 0], out);
  else r = tangent(p, [0, 0, 1], out);
  return r || set(out, 1, 0, 0);
}

/**
 * Move along a great circle: rotate p and dir around axis normalize(cross(p, dir)) over angle dist/R.
 * Returns {p, dir} (fresh arrays unless outP/outDir are given). p is re-normalised and dir is
 * re-orthogonalised against the new p every call, so repeated small steps do not drift.
 */
export function moveAlong(p, dir, dist, R = CONFIG.planet.radius, outP = [0, 0, 0], outDir = [0, 0, 0]) {
  moveAlongTo(p, dir, dist, R, outP, outDir);
  return { p: outP, dir: outDir };
}

/** Same as moveAlong but writes into outP/outDir only (no object allocation; outs may alias inputs). */
export function moveAlongTo(p, dir, dist, R = CONFIG.planet.radius, outP = p, outDir = dir) {
  // Sanitize inputs: unit p, unit tangent dir.
  let px = p[0], py = p[1], pz = p[2];
  let pl = Math.sqrt(px * px + py * py + pz * pz);
  if (!(pl > EPS)) { px = 0; py = 1; pz = 0; pl = 1; }
  px /= pl; py /= pl; pz /= pl;
  const pd = px * dir[0] + py * dir[1] + pz * dir[2];
  let dx = dir[0] - px * pd, dy = dir[1] - py * pd, dz = dir[2] - pz * pd;
  let dl = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (!(dl > 1e-9)) {
    const t = anyTangent([px, py, pz]);
    dx = t[0]; dy = t[1]; dz = t[2]; dl = 1;
  }
  dx /= dl; dy /= dl; dz /= dl;
  const a = (Number.isFinite(dist) ? dist : 0) / R;
  const c = Math.cos(a), s = Math.sin(a);
  // Rotation in the plane spanned by (p, dir) == rotation around cross(p, dir).
  let nx = px * c + dx * s, ny = py * c + dy * s, nz = pz * c + dz * s;
  let ex = dx * c - px * s, ey = dy * c - py * s, ez = dz * c - pz * s;
  // Re-normalise p.
  const nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
  nx /= nl; ny /= nl; nz /= nl;
  // Re-orthogonalise dir against new p, then normalise.
  const ed = nx * ex + ny * ey + nz * ez;
  ex -= nx * ed; ey -= ny * ed; ez -= nz * ed;
  const el = Math.sqrt(ex * ex + ey * ey + ez * ez) || 1;
  outP[0] = nx; outP[1] = ny; outP[2] = nz;
  outDir[0] = ex / el; outDir[1] = ey / el; outDir[2] = ez / el;
}

/** Rotate v around unit axis k by angle a (Rodrigues). */
export function rotate(v, k, a, out = [0, 0, 0]) {
  const c = Math.cos(a), s = Math.sin(a);
  const kd = dot(k, v) * (1 - c);
  const cx = k[1] * v[2] - k[2] * v[1];
  const cy = k[2] * v[0] - k[0] * v[2];
  const cz = k[0] * v[1] - k[1] * v[0];
  const x = v[0] * c + cx * s + k[0] * kd;
  const y = v[1] * c + cy * s + k[1] * kd;
  const z = v[2] * c + cz * s + k[2] * kd;
  out[0] = x; out[1] = y; out[2] = z; return out;
}

/** Uniform random point on the unit sphere. `rng` is a function returning [0,1). */
export function randomPoint(rng, out = [0, 0, 0]) {
  // Marsaglia rejection in the cube: no angles involved, uniform on the sphere.
  for (let i = 0; i < 64; i++) {
    const x = rng() * 2 - 1, y = rng() * 2 - 1, z = rng() * 2 - 1;
    const l2 = x * x + y * y + z * z;
    if (l2 > 1e-6 && l2 <= 1) {
      const k = 1 / Math.sqrt(l2);
      out[0] = x * k; out[1] = y * k; out[2] = z * k; return out;
    }
  }
  return set(out, 0, 1, 0);
}

// ---------------------------------------------------------------- spatial index (cube-map grid)
// Equi-angular cube map: a point goes to the cube face of its largest |component|, and the two other
// components (divided by it) are mapped with atan to N x N cells per face. Lines of constant cell
// coordinate are great circles, so every cell is a small geodesic quad. No latitude/longitude, so it
// is pole-safe (the poles are ordinary face centres). Cells are ~(pi/2)/N rad wide everywhere.

const QUARTER_PI = Math.PI / 4;

/** Index (0 .. 6*N*N-1) of the cell that contains unit vector p. */
export function cubeCell(p, N) {
  const x = p[0], y = p[1], z = p[2];
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
  let face, a, b, m;
  if (ax >= ay && ax >= az) { face = x >= 0 ? 0 : 1; m = ax; a = y; b = z; }
  else if (ay >= az) { face = y >= 0 ? 2 : 3; m = ay; a = x; b = z; }
  else { face = z >= 0 ? 4 : 5; m = az; a = x; b = y; }
  if (!(m > 0)) return 0;
  let i = Math.floor((Math.atan(a / m) / QUARTER_PI + 1) * 0.5 * N);
  let j = Math.floor((Math.atan(b / m) / QUARTER_PI + 1) * 0.5 * N);
  if (i < 0) i = 0; else if (i >= N) i = N - 1;
  if (j < 0) j = 0; else if (j >= N) j = N - 1;
  return (face * N + i) * N + j;
}

function facePoint(face, a, b) {
  let v;
  switch (face) {
    case 0: v = [1, a, b]; break;
    case 1: v = [-1, a, b]; break;
    case 2: v = [a, 1, b]; break;
    case 3: v = [a, -1, b]; break;
    case 4: v = [a, b, 1]; break;
    default: v = [a, b, -1];
  }
  return norm(v, v);
}

const gridCache = new Map();

/**
 * Cube-map grid with N cells per face edge. Per cell: centre (cx, cy, cz) and capR = angular radius of
 * a spherical cap around the centre that contains the whole cell. `neighbors(M)` lists, per cell, all
 * cells whose cap comes within angle M of that cell's cap (conservative; includes the cell itself).
 */
export function cubeGrid(N) {
  let g = gridCache.get(N);
  if (g) return g;
  const count = 6 * N * N;
  const cx = new Float64Array(count), cy = new Float64Array(count), cz = new Float64Array(count);
  const capR = new Float64Array(count);
  let maxCapR = 0;
  const t = (k) => Math.tan(((k / N) * 2 - 1) * QUARTER_PI);
  for (let f = 0; f < 6; f++) {
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const c = (f * N + i) * N + j;
        const ctr = facePoint(f, t(i + 0.5), t(j + 0.5));
        cx[c] = ctr[0]; cy[c] = ctr[1]; cz[c] = ctr[2];
        let r = 0;
        for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
          const q = facePoint(f, t(i + di), t(j + dj));
          let d = dot(ctr, q); if (d > 1) d = 1; else if (d < -1) d = -1;
          r = Math.max(r, Math.acos(d));
        }
        capR[c] = r * 1.0001 + 1e-9;
        if (capR[c] > maxCapR) maxCapR = capR[c];
      }
    }
  }
  const nbCache = new Map();
  g = {
    N, count, cx, cy, cz, capR, maxCapR,
    neighbors(M) {
      let nb = nbCache.get(M);
      if (nb) return nb;
      nb = new Array(count);
      const tmp = [];
      for (let c = 0; c < count; c++) {
        const lim = Math.cos(Math.min(Math.PI, capR[c] + maxCapR + M));
        tmp.length = 0;
        const x = cx[c], y = cy[c], z = cz[c];
        for (let d = 0; d < count; d++) if (x * cx[d] + y * cy[d] + z * cz[d] > lim) tmp.push(d);
        nb[c] = Int32Array.from(tmp);
      }
      nbCache.set(M, nb);
      return nb;
    },
  };
  gridCache.set(N, g);
  return g;
}

/** Grid resolution for a planet of radius R: cells of about `cellSize` world units (default 6). */
export function gridSizeFor(R, cellSize = 6) {
  return Math.max(2, Math.min(48, Math.round((Math.PI / 2) * R / cellSize)));
}
