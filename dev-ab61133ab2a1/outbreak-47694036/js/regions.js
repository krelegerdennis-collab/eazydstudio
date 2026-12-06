// Outbreak: the five race regions on the planet (v3, docs/sim-api.md "v3: gebieden en steden").
// Written by Claude (AI), Gameplay Programmer. DOM-free; used by the sim (towns, spawns, nature) and
// by the renderer (ground colour per region). Pure functions, deterministic per seed.
//
//   regionCenters(seed)               -> [[x,y,z] x5]  unit vectors, index = team index
//   regionOf(p, centers)              -> index of the nearest centre (largest dot)
//   regionWeights(p, centers, blend?) -> [w0..w4], sum 1 (soft border of width `blend` rad)
//   REGION_BLEND                      -> default border width (rad)
import { rotate, randomPoint } from './sphere.js';
import { createRng, seedToUint, rngNext, rngRange } from './rng.js';

/** Width of the soft border between two regions (rad). 0.12 rad = ~7.7 u at radius 64. */
export const REGION_BLEND = 0.12;

// Salt so the region RNG stream is independent of the sim's own RNG stream for the same seed.
const SALT = 0x5ee0c3a1;

// Triangular bipyramid: 2 poles + 3 on the equator, 120 deg apart. Pole-equator 90 deg, equator-equator 120 deg.
const S3 = Math.sqrt(3) / 2;
const BASE = [[0, 1, 0], [1, 0, 0], [-0.5, 0, S3], [0, -1, 0], [-0.5, 0, -S3]];

/**
 * Five region centres (unit vectors, index = team index): the bipyramid above, turned by a
 * seed-dependent rotation (random axis + random angle from js/rng.js). Same seed -> same centres
 * (numbers and strings accepted, like createMatch). Pairwise angle >= 90 deg.
 */
export function regionCenters(seed) {
  const rng = createRng((seedToUint(seed) ^ SALT) >>> 0);
  const axis = randomPoint(() => rngNext(rng));
  const ang = rngRange(rng, 0, Math.PI * 2);
  return BASE.map((b) => {
    const q = rotate(b, axis, ang);
    const l = Math.hypot(q[0], q[1], q[2]);
    return [q[0] / l, q[1] / l, q[2] / l];
  });
}

/** Index of the region that contains unit vector p (nearest centre = largest dot; tie: lowest index). */
export function regionOf(p, centers) {
  let best = 0, bd = -Infinity;
  for (let i = 0; i < centers.length; i++) {
    const c = centers[i];
    const d = p[0] * c[0] + p[1] * c[1] + p[2] * c[2];
    if (d > bd) { bd = d; best = i; }
  }
  return best;
}

/**
 * Soft region weights at p (sum 1). With a_i = angle to centre i and a_min the smallest:
 * w_i = max(0, 1 - (a_i - a_min) / blend), then normalised. Deep inside a region: [0,..,1,..,0];
 * exactly on a border between two regions: 0.5 / 0.5. `out` (optional) is filled and returned.
 */
export function regionWeights(p, centers, blend = REGION_BLEND, out) {
  const n = centers.length;
  const w = out || new Array(n);
  let amin = Infinity;
  for (let i = 0; i < n; i++) {
    const c = centers[i];
    let d = p[0] * c[0] + p[1] * c[1] + p[2] * c[2];
    d = d > 1 ? 1 : d < -1 ? -1 : d;
    const a = Math.acos(d);
    w[i] = a;
    if (a < amin) amin = a;
  }
  const b = blend > 1e-9 ? blend : 1e-9;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const x = 1 - (w[i] - amin) / b;
    w[i] = x > 0 ? x : 0;
    sum += w[i];
  }
  for (let i = 0; i < n; i++) w[i] /= sum; // sum >= 1 (the nearest centre has weight 1)
  return w;
}
