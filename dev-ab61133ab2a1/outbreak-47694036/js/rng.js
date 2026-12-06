// Outbreak: seeded RNG (mulberry32). Written by Claude (AI), Gameplay Programmer.
// The RNG is a plain object { s: uint32 } so it is serialisable and can live inside sim state.
// No Math.random anywhere in sim/bots/server logic: always go through these functions.

/** Turn any seed (number or string) into a uint32. */
export function seedToUint(seed) {
  if (typeof seed === 'number' && Number.isFinite(seed)) return (Math.floor(seed) >>> 0);
  const str = String(seed);
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Create a serialisable RNG state. */
export function createRng(seed) {
  return { s: seedToUint(seed) };
}

/** Next float in [0, 1). Mutates r.s. */
export function rngNext(r) {
  r.s = (r.s + 0x6D2B79F5) >>> 0;
  let t = r.s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Float in [a, b). */
export function rngRange(r, a, b) {
  return a + (b - a) * rngNext(r);
}

/** Integer in [0, n). */
export function rngInt(r, n) {
  return Math.floor(rngNext(r) * n);
}
