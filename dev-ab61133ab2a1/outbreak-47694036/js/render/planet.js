// Outbreak render: planet surface, ground tufts, sky gradient and starfield. Written by Claude (AI), 5 Dec 2026.
// v2 (0.3): radius 64 world seen from a shoulder camera -> dense faceted surface with colour patches,
// instanced grass tufts so movement reads, horizon fog colour = sky horizon colour.
// v3 (5 dec): procedural region ground shader (5 biomes, plazas, team tint), tufts per region.
import * as THREE from 'three';
import { SURF } from '../terrain.js';
import { LAVA_LIQUID, LAVA_BANK, LAVA_U } from './lava.js';   // 8 Dec: flowing lava + glowing banks
import { SURF_GLSL, SURF_U } from './surfaces.js';
import { MOOD_U, MOOD } from './mood.js';   // 8 Dec: dusk glow + glowing footprints            // 8 Dec: alien water + deep crystal ice

/** 3-step toon ramp shared by all toon materials. */
let ramp = null;
export function toonRamp() {
  if (ramp) return ramp;
  const data = new Uint8Array([90, 170, 255]);
  ramp = new THREE.DataTexture(data, 3, 1, THREE.RedFormat);
  ramp.minFilter = ramp.magFilter = THREE.NearestFilter;
  ramp.generateMipmaps = false;
  ramp.needsUpdate = true;
  return ramp;
}
export const toon = (color, extra = {}) => new THREE.MeshToonMaterial({ color, gradientMap: toonRamp(), ...extra });

/** Small deterministic hash -> [0,1). */
export function hash01(a, b = 0) {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export const SKY = {
  zenith: new THREE.Color('#07061a'),
  horizon: new THREE.Color('#4a4f92'),   // also the fog colour
  fogNear: 14,
  fogFar: 62,
};

// ---------------------------------------------------------------- v3 regions: procedural ground shader
// BESLISSING Dennis 5 dec: five coloured race regions, each with its own nature + a plaza with a town.
// Own procedural shader (no textures): 3D value noise on the sphere position (no UV seams, no pole
// problems), per-region biome pattern, soft warped borders, plaza with cobbles and a team-colour ring.
// Fine detail fades out by screen footprint (fwidth) so the far ground never shimmers.

/** Biome ids used by the shader (CONFIG.regions[team].biome). */
export const BIOMES = ['moss', 'ice', 'lava', 'desert', 'meadow'];

/** Ground palette per biome (sRGB): base, dark, light, accent. Pastels = meadow flowers. */
export const GROUND = {
  // 8 Dec (Dennis: "duidelijk alien"): teal/violet moss, mint/violet crystal ice, purple basalt, magenta-rust dunes, pink-lilac meadow
  moss: ['#2f9c8c', '#1d4f63', '#5fd6b8', '#b06cff'],
  ice: ['#c4f0e6', '#8f9ce0', '#f0fffb', '#7a5cd0'],
  lava: ['#3a2a44', '#1e1628', '#5a4466', '#ff6a1a'],
  desert: ['#c8705a', '#8e3f52', '#eaa07c', '#5e2a4e'],
  meadow: ['#d68ac4', '#9a62b8', '#f4b8dc', '#ffffff'],
  pastels: ['#7ff0ff', '#d8ff7a', '#ffffff', '#ffb46a'],   // glowing flower bulbs
  stone: ['#b6aec6', '#80778c'],
  teamTint: 0.12,          // how far the ground leans to the team colour (luminance kept)
};

/** Tuft colour per biome: [hue, sat, light min, light range, share hidden]. */
const TUFT = {
  moss: [0.47, 0.55, 0.26, 0.12, 0], ice: [0.46, 0.4, 0.72, 0.14, 0.25], lava: [0.8, 0.3, 0.12, 0.08, 0.55],
  desert: [0.96, 0.45, 0.36, 0.12, 0.45], meadow: [0.84, 0.5, 0.5, 0.14, 0],
};

const S3 = Math.sqrt(3) / 2;
/** Fallback centres (same layout as js/regions.js, unrotated) until setRegions is called. */
export const DEFAULT_CENTERS = [[0, 1, 0], [1, 0, 0], [-0.5, 0, S3], [0, -1, 0], [-0.5, 0, -S3]];

const GLSL_HEAD = /* glsl */`
uniform vec3 uCenters[5];
uniform vec3 uTeam[5];
uniform float uBiome[5];
uniform vec3 uPal[24];
uniform vec3 uStone[2];
uniform float uBlend, uPlazaR, uTime, uR, uTint, uLevel;
varying vec3 vPlanetP;
float pHash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
uniform highp sampler3D uNoise;
// smooth value noise, one fetch: a tileable 3D noise volume baked at start (NOISE_CELLS cells per repeat)
float pNoise(vec3 p) { return texture(uNoise, p * ${(1 / 16).toFixed(6)}).r; }
float pFade(float fw, float freq) { return 1.0 - smoothstep(0.22, 0.6, fw * freq); }
float pRidge(vec3 p) { return 1.0 - abs(2.0 * pNoise(p) - 1.0); }
float pLine(float x, float t) { float w = fwidth(x) + 1e-4; return smoothstep(t - w, t + w, x); }
float pLuma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 pBankE = vec3(0.0);   // 8 Dec: lava light / glowing foam on the banks (not darkened by the wet-bank pass)
// 8 Dec alien: wind gusts running over the grass (same phase as the tuft sway in buildTufts)
float pGust(vec3 p) { return sin(uTime * 1.7 + dot(p, vec3(0.21, 0.17, 0.23))) + 0.5 * sin(uTime * 3.1 + dot(p, vec3(0.5, 0.41, 0.37))); }
// glowing foam where alien water meets the bank
vec3 pFoam(vec3 p, float fine) { float d = length(p) - uR - uLevel; float k = 1.0 - smoothstep(0.0, 0.16, d);
  if (k <= 0.0 || uLevel < -50.0) return vec3(0.0); return vec3(0.55, 1.0, 0.95) * k * k * (0.25 + 0.2 * sin(uTime * 2.2 + fine * 14.0)); }
${LAVA_BANK}

vec3 pBiome(float b, vec3 p, vec3 c, float big, float mid, float fine, float grain, float fw, float w, inout vec3 emis, inout float iceW) {
  vec3 col;
  if (b < 0.5) {                                   // moss: green, dark/light patches, mossy grain, lichen spots
    col = mix(uPal[1], uPal[0], smoothstep(0.3, 0.7, mid));
    col = mix(col, uPal[2], smoothstep(0.5, 0.9, big) * 0.4);
    col *= 0.78 + 0.44 * grain;
    col = mix(col, uPal[3], smoothstep(0.7, 0.8, fine) * 0.45);
    col *= 1.0 - 0.28 * smoothstep(0.66, 0.82, 1.0 - fine);
    col *= 1.0 + 0.07 * pGust(p);
    // 8 Dec alien: glowing spore pods that breathe
    vec3 sq = p * 1.6; vec3 si = floor(sq);
    float pod = step(0.9, pHash(si + 2.9)) * (1.0 - smoothstep(0.07, 0.16, length(fract(sq) - 0.5))) * pFade(fw, 5.0);
    emis += w * pod * mix(vec3(0.2, 1.0, 0.85), vec3(0.75, 0.4, 1.0), pHash(si + 8.1)) * (0.45 + 0.4 * sin(uTime * 1.4 + pHash(si) * 30.0));
    pBankE += w * pFoam(p, fine);
  } else if (b < 1.5) {                            // ice: blue-white, cracks (ridged noise), sheen + glints
    col = mix(uPal[5], uPal[4], smoothstep(0.2, 0.7, big));
    col = mix(col, uPal[6], smoothstep(0.45, 0.8, mid) * 0.7);
    col *= 0.94 + 0.12 * grain;
    float cr = pLine(pRidge(p * 0.6 + (fine - 0.5) * 0.9 + (mid - 0.5) * 1.2), 0.972) * pFade(fw, 1.2);
    cr = max(cr, pLine(pRidge(p * 1.7 + (grain - 0.5) * 0.5 + 13.0), 0.978) * pFade(fw, 3.4) * 0.6);
    col = mix(col, uPal[7], cr * 0.8);
    emis += w * cr * vec3(0.45, 0.25, 0.9) * (0.25 + 0.15 * sin(uTime * 0.9 + mid * 20.0));   // 8 Dec alien: faint violet glow in the cracks
    vec3 gq = p * 6.0; vec3 gi = floor(gq);
    float gl = step(0.975, pHash(gi + 3.3)) * (1.0 - smoothstep(0.08, 0.2, length(fract(gq) - 0.5))) * pFade(fw, 9.0);
    emis += w * gl * vec3(0.75, 0.9, 1.0) * (0.55 + 0.45 * sin(uTime * 3.0 + pHash(gi) * 40.0));
    iceW += w;
  } else if (b < 2.5) {                            // lava: dark basalt, glowing orange veins with a soft pulse
    col = mix(uPal[9], uPal[8], smoothstep(0.25, 0.75, mid));
    col = mix(col, uPal[10], smoothstep(0.6, 0.85, fine) * 0.5);
    col *= 0.82 + 0.36 * grain;
    float rv = pRidge(p * 0.42 + (big - 0.5) * 3.0 + (fine - 0.5) * 0.7);
    float vf = pFade(fw, 0.84);
    float v = smoothstep(0.92, 0.985, rv) * vf, core = smoothstep(0.972, 0.995, rv) * vf;
    v = max(v, pLine(pRidge(p * 1.2 + 5.0 + (grain - 0.5) * 0.4), 0.975) * pFade(fw, 2.4) * 0.4 * smoothstep(0.5, 0.75, mid));
    float pulse = 0.6 + 0.4 * sin(uTime * 1.7 + big * 25.0 - fine * 7.0);      // 8 Dec: the glow creeps along the veins
    col = mix(col, uPal[11] * 0.5, v);
    emis += w * (uPal[11] * (v * 0.95 + 0.07 * (1.0 - vf)) + vec3(1.0, 0.8, 0.35) * core * 0.7) * pulse;
    // 8 Dec: scattered embers in the basalt that glow up and fade, and the light of the lava on the low banks
    vec3 eq = p * 2.2; vec3 ei = floor(eq);
    float em = step(0.93, pHash(ei + 5.7)) * (1.0 - smoothstep(0.06, 0.22, length(fract(eq) - 0.5))) * pFade(fw, 4.0);
    emis += w * em * vec3(1.0, 0.36, 0.08) * max(0.0, sin(uTime * 0.9 + pHash(ei) * 30.0)) * 1.4;
    pBankE += w * lavaBank(p, length(p) - uR, uLevel, uTime);
  } else if (b < 3.5) {                            // desert: sand, dunes along the region, fine ripples
    vec3 ax = normalize(cross(c, abs(c.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
    float d = dot(p, ax) * 0.75 + (mid - 0.5) * 3.0 + (big - 0.5) * 4.0;
    float dune = 0.5 + 0.5 * sin(d);
    col = mix(uPal[13] * 0.85, uPal[12], smoothstep(0.1, 0.6, dune));
    col = mix(col, uPal[14], smoothstep(0.8, 0.95, dune) * 0.85);
    float rip = 0.5 + 0.5 * sin(d * 7.0 + (fine - 0.5) * 4.0);
    col *= 1.0 + (rip - 0.5) * 0.3 * pFade(fw, 0.75);
    col *= 0.95 + 0.1 * grain;
    col = mix(col, uPal[15], smoothstep(0.8, 0.9, fine) * 0.3);
    // 8 Dec alien: patches of glassy sand that glint pink / cyan
    float gl = smoothstep(0.74, 0.8, pNoise(p * 0.5 + 31.0));
    col = mix(col, vec3(0.42, 0.22, 0.4), gl * 0.6);
    vec3 dq = p * 5.0; vec3 di = floor(dq);
    float tw = step(0.8, pHash(di + 1.7)) * (1.0 - smoothstep(0.05, 0.16, length(fract(dq) - 0.5))) * pFade(fw, 7.0);
    emis += w * gl * tw * mix(vec3(1.0, 0.45, 0.85), vec3(0.4, 1.0, 1.0), pHash(di)) * max(0.0, sin(uTime * 2.5 + pHash(di) * 40.0)) * 1.2;
  } else {                                         // meadow: light grass + small pastel flowers
    col = mix(uPal[17], uPal[16], smoothstep(0.3, 0.7, mid));
    col = mix(col, uPal[18], smoothstep(0.5, 0.85, big) * 0.6);
    col *= 0.88 + 0.24 * grain;
    col *= 1.0 + 0.1 * pGust(p);                  // 8 Dec alien: wind waves over the grass
    vec3 q = p * 1.7; vec3 ci = floor(q);
    float hh = pHash(ci + 7.1);
    vec3 off = vec3(pHash(ci + 1.3), pHash(ci + 2.7), pHash(ci + 5.1)) * 0.5 + 0.25;
    vec3 rq = fract(q) - off; vec3 nn = normalize(p); rq -= nn * dot(rq, nn);
    rq += vec3(0.03, 0.0, 0.02) * sin(uTime * 2.0 + hh * 30.0);   // bulbs sway a little
    float dd = length(rq), aa = fw * 1.7 + 1e-4;
    float fl = (1.0 - smoothstep(0.15 - aa, 0.15 + aa, dd)) * step(0.45 + 0.35 * (1.0 - mid), hh);
    float pick = pHash(ci + 9.4);
    vec3 fc = pick < 0.3 ? uPal[20] : pick < 0.55 ? uPal[21] : pick < 0.8 ? uPal[22] : uPal[23];
    float ff = pFade(fw, 7.0);
    col = mix(col, fc, fl * ff);
    col = mix(col, mix(uPal[20], uPal[22], 0.5), (1.0 - ff) * 0.06);
    emis += w * fc * fl * ff * (0.35 + 0.25 * sin(uTime * 1.5 + pick * 30.0));   // glowing bulbs
    pBankE += w * pFoam(p, fine);
  }
  return col;
}

vec3 planetGround(out vec3 emis, out float iceW) {
  emis = vec3(0.0); iceW = 0.0;
  vec3 p = vPlanetP, n = normalize(p);
  float fw = length(fwidth(p));
  float big = pNoise(p * 0.09);
  float mid = pNoise(p * 0.33 + 17.0);
  float f1 = pFade(fw, 1.4), f2 = pFade(fw, 4.5);
  float fine = f1 > 0.0 ? mix(0.5, pNoise(p * 1.4 + 3.0), f1) : 0.5;
  float grain = f2 > 0.0 ? mix(0.5, pNoise(p * 4.5 + 9.0), f2) : 0.5;
  // region weights: angle to each centre, borders warped by the large noise
  float K[5] = float[5](1.0, -1.0, 0.55, -0.55, 0.0);
  float a[5];
  float warp = (mid - 0.5) * 0.11 + (big - 0.5) * 0.09, amin = 10.0, araw = 10.0;
  int best = 0;
  for (int i = 0; i < 5; i++) {
    float ar = acos(clamp(dot(n, uCenters[i]), -1.0, 1.0));
    a[i] = ar + warp * K[i];
    if (a[i] < amin) { amin = a[i]; best = i; araw = ar; }
  }
  vec3 col = vec3(0.0), team = vec3(0.0); float ws = 0.0;
  vec3 colBest = vec3(0.5);
  for (int i = 0; i < 5; i++) {
    float w = smoothstep(0.0, 1.0, 1.0 - (a[i] - amin) / uBlend);
    if (w > 0.002) {
      vec3 bc = pBiome(uBiome[i], p, uCenters[i], big, mid, fine, grain, fw, w, emis, iceW);
      col += w * bc; team += w * uTeam[i]; ws += w;
      if (i == best) colBest = bc;
    }
  }
  col /= ws; team /= ws; emis /= ws; iceW /= ws; pBankE /= ws;
  vec3 tc = team * (pLuma(col) / max(pLuma(team), 0.05));
  col = mix(col, tc, uTint);
  // plaza around the nearest centre: packed cobbles + team-colour ring + centre disc
  float dist = araw * uR;
  if (dist < uPlazaR + 1.6) {
    vec3 c = uCenters[best];
    float pm = 1.0 - smoothstep(uPlazaR - 0.4, uPlazaR + 0.5, dist + (fine - 0.5) * 0.9 + (mid - 0.5) * 1.4);
    vec3 t1 = normalize(cross(c, abs(c.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
    vec3 t2 = cross(c, t1);
    vec2 g = vec2(dot(p, t1), dot(p, t2)) * 1.1;
    vec2 gi = floor(g), gf = fract(g);
    float F1 = 8.0, F2 = 8.0, idc = 0.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 o = vec2(float(x), float(y));
      vec3 hc = vec3(gi + o, 7.0);
      vec2 r = o + vec2(pHash(hc), pHash(hc + 4.1)) * 0.8 + 0.1 - gf;
      float d2 = dot(r, r);
      if (d2 < F1) { F2 = F1; F1 = d2; idc = pHash(hc + 2.2); } else if (d2 < F2) F2 = d2;
    }
    float edge = sqrt(F2) - sqrt(F1);
    vec3 stone = mix(uStone[1], uStone[0], 0.45 + 0.55 * idc) * (0.9 + 0.2 * grain);
    stone = mix(stone, colBest, 0.22);
    float mortar = (1.0 - smoothstep(0.05, 0.14, edge)) * pFade(fw, 2.2);
    stone = mix(stone, uStone[1] * 0.55, mortar * 0.8);
    col = mix(col, stone, pm);
    emis *= 1.0 - pm; iceW *= 1.0 - pm; pBankE *= 1.0 - pm;
    float aa = fwidth(dist) + 1e-3;
    float ring = 1.0 - smoothstep(0.24 - aa, 0.24 + aa, abs(dist - (uPlazaR - 1.0)));
    ring = max(ring, 1.0 - smoothstep(0.1 - aa, 0.1 + aa, abs(dist - 1.25)));
    ring = max(ring, 1.0 - smoothstep(0.55 - aa, 0.55 + aa, dist));
    vec3 tcol = uTeam[best];
    col = mix(col, tcol, ring * pm);
    emis += tcol * ring * pm * 0.18;
  }
  return col;
}
`;

const NOISE_CELLS = 16, NOISE_RES = 64;
let noiseTex = null;
/**
 * Tileable 3D value-noise volume (NOISE_CELLS^3 random lattice values, smoothstep-interpolated, NOISE_RES^3 half-float
 * texels). Generated in code at start (no image asset); the shader then pays one trilinear fetch per noise instead of 8 hashes.
 */
export function noiseVolume() {
  if (noiseTex) return noiseTex;
  const C = NOISE_CELLS, N = NOISE_RES, k = N / C;
  const lat = new Float32Array(C * C * C);
  for (let i = 0; i < lat.length; i++) lat[i] = hash01(i, 4242);
  const L = (x, y, z) => lat[((z % C) * C + (y % C)) * C + (x % C)];
  const sm = (t) => t * t * (3 - 2 * t);
  const data = new Uint16Array(N * N * N);
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const fx = x / k, fy = y / k, fz = z / k, ix = Math.floor(fx), iy = Math.floor(fy), iz = Math.floor(fz);
    const ux = sm(fx - ix), uy = sm(fy - iy), uz = sm(fz - iz);
    const a = L(ix, iy, iz) + (L(ix + 1, iy, iz) - L(ix, iy, iz)) * ux, b = L(ix, iy + 1, iz) + (L(ix + 1, iy + 1, iz) - L(ix, iy + 1, iz)) * ux;
    const c = L(ix, iy, iz + 1) + (L(ix + 1, iy, iz + 1) - L(ix, iy, iz + 1)) * ux, d = L(ix, iy + 1, iz + 1) + (L(ix + 1, iy + 1, iz + 1) - L(ix, iy + 1, iz + 1)) * ux;
    const e = a + (b - a) * uy, f = c + (d - c) * uy;
    data[(z * N + y) * N + x] = THREE.DataUtils.toHalfFloat(e + (f - e) * uz);
  }
  noiseTex = new THREE.Data3DTexture(data, N, N, N);
  noiseTex.format = THREE.RedFormat; noiseTex.type = THREE.HalfFloatType;
  noiseTex.minFilter = noiseTex.magFilter = THREE.LinearFilter;
  noiseTex.wrapS = noiseTex.wrapT = noiseTex.wrapR = THREE.RepeatWrapping;
  noiseTex.generateMipmaps = false; noiseTex.unpackAlignment = 1;
  noiseTex.needsUpdate = true;
  return noiseTex;
}

/** Planet: faceted toon sphere (~1.5 u triangles) with the region ground shader. Surface stays within +-0.06 of R. */
export function buildPlanet(R, config = null) {
  const detail = Math.max(9, Math.round(R * 0.7));          // R 64 -> 45 -> ~42k triangles, edge ~1.5 u
  const geo = new THREE.IcosahedronGeometry(R, detail);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  const k1 = 14 / R;
  const bump = new Float32Array(pos.count), dirs = new Float32Array(pos.count * 3);   // 6 Dec: kept for setTerrain
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = noise(v.x * k1 * 3, v.y * k1 * 3, v.z * k1 * 3);
    bump[i] = n * 0.04 - 0.03;
    v.normalize(); dirs[i * 3] = v.x; dirs[i * 3 + 1] = v.y; dirs[i * 3 + 2] = v.z;
    v.multiplyScalar(R + bump[i]);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  // per-face brightness jitter only (the colour comes from the shader): keeps the faceted 'moving floor'
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 3) {
    const j = 1 + (hash01(i, 7) - 0.5) * 0.07;
    for (let k = 0; k < 9; k++) col[i * 3 + k] = j;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();

  const U = {
    uCenters: { value: DEFAULT_CENTERS.map((c) => new THREE.Vector3(...c)) },
    uTeam: { value: [0, 1, 2, 3, 4].map(() => new THREE.Color(1, 1, 1)) },
    uBiome: { value: [0, 1, 2, 3, 4] },
    uPal: { value: [] },
    uStone: { value: GROUND.stone.map((h) => new THREE.Color(h)) },
    uNoise: { value: noiseVolume() },
    uBlend: { value: 0.12 }, uPlazaR: { value: 6 }, uTime: { value: 0 }, uR: { value: R }, uTint: { value: GROUND.teamTint },
    uLevel: { value: -100 },   // 6 Dec terrain: liquid level (wet banks darken towards it); -100 = no terrain
  };
  for (const b of BIOMES) for (const h of GROUND[b]) U.uPal.value.push(new THREE.Color(h));
  for (const h of GROUND.pastels) U.uPal.value.push(new THREE.Color(h));

  const mat = toon(0xffffff, { vertexColors: true });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, LAVA_U, MOOD_U);
    sh.vertexShader = 'varying vec3 vPlanetP;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vPlanetP = transformed;');
    sh.fragmentShader = `#define STEPS ${MOOD.steps}\n#define STEP_LIFE ${MOOD.stepLife.toFixed(1)}\nuniform float uNight, uStepsOn; uniform vec4 uSteps[STEPS];\n` + GLSL_HEAD + sh.fragmentShader
      .replace('#include <color_fragment>', `vec3 pEmis; float pIceW;
  diffuseColor.rgb = planetGround(pEmis, pIceW) * vColor;
  { float hh = length(vPlanetP) - uR; float wet = 1.0 - smoothstep(uLevel + 0.02, uLevel + 0.38, hh);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.55, 0.5, 0.46) + vec3(0.05, 0.04, 0.03), wet * 0.85); pEmis *= 1.0 - wet; }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  totalEmissiveRadiance += (pEmis + pBankE) * (1.0 + uNight * 1.2);
  if (uStepsOn > 0.5) {   // 8 Dec: glowing footprints in the moss / meadow (fed by view.js -> mood.js addStep)
    vec3 stp = vec3(0.0);
    for (int i = 0; i < STEPS; i++) {
      vec4 s = uSteps[i]; float age = uTime - s.w;
      if (age < 0.0 || age > STEP_LIFE) continue;
      float d = length(vPlanetP - s.xyz);
      if (d > 0.4) continue;
      float bd = -2.0, bb = 0.0; vec3 nn = normalize(s.xyz);
      for (int k = 0; k < 5; k++) { float q = dot(nn, uCenters[k]); if (q > bd) { bd = q; bb = uBiome[k]; } }
      vec3 sc = bb < 0.5 ? vec3(0.05, 1.0, 0.65) : vec3(1.0, 0.15, 0.8);
      float ring = smoothstep(0.06, 0.12, d) * (1.0 - smoothstep(0.13, 0.19, d));   // a glowing ring with a faint core
      stp += sc * (ring + 0.35 * (1.0 - smoothstep(0.0, 0.12, d))) * (1.0 - age / STEP_LIFE) * (1.0 - age / STEP_LIFE) * 0.8;
    }
    totalEmissiveRadiance += stp * (1.0 + uNight);
  }
  if (pIceW > 0.001) { float fr = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0); totalEmissiveRadiance += pIceW * fr * vec3(0.22, 0.3, 0.4); }`);
  };
  mat.customProgramCacheKey = () => 'planet-regions-v7-mood';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'planet';
  const g = new THREE.Group();
  g.add(mesh);
  const tufts = buildTufts(R, 16000);   // 6 Dec look upgrade: 7000 -> 16000, waving in the wind
  g.add(tufts);

  /** setRegions(centers [[x,y,z] x5], { biomes, teamColors, blend, plazaRadius }) - ground + tufts follow the regions. */
  g.setRegions = (centers, o = {}) => {
    const biomes = o.biomes || BIOMES;
    for (let i = 0; i < 5; i++) {
      const c = centers[i] || DEFAULT_CENTERS[i];
      U.uCenters.value[i].set(c[0], c[1], c[2]).normalize();
      const b = BIOMES.indexOf(biomes[i]);
      U.uBiome.value[i] = b >= 0 ? b : i;
      if (o.teamColors && o.teamColors[i]) U.uTeam.value[i].set(o.teamColors[i]);
    }
    if (o.blend > 0) U.uBlend.value = o.blend;
    if (o.plazaRadius > 0) U.uPlazaR.value = o.plazaRadius;
    recolorTufts(tufts, R, U.uCenters.value, U.uBiome.value, U.uPlazaR.value);
    g.regions = { centers: U.uCenters.value.map((c) => [c.x, c.y, c.z]), biomes: U.uBiome.value.map((b) => BIOMES[b]) };
  };
  // 6 Dec terrain: hills + river beds in the surface, a liquid shell (water / ice / lava per region), tufts on the slopes
  const liquid = buildLiquid(R, U);
  liquid.visible = false;
  g.add(liquid);
  /** setTerrain(T | null): js/terrain.js terrain of the match (null = smooth planet again). */
  g.setTerrain = (T) => {
    for (let i = 0; i < pos.count; i++) {
      const x = dirs[i * 3], y = dirs[i * 3 + 1], z = dirs[i * 3 + 2];
      let h = bump[i];
      if (T) { h += T.ground(x, y, z); if (T.surface(x, y, z) === SURF.ICE) h -= 0.1; }   // under the ice sheet
      pos.setXYZ(i, x * (R + h), y * (R + h), z * (R + h));
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    U.uLevel.value = T ? T.level : -100;
    liquid.visible = !!T;
    if (T) liquid.scale.setScalar((R + T.level) / R);
    tufts.userData.ter = T;
    recolorTufts(tufts, R, U.uCenters.value, U.uBiome.value, U.uPlazaR.value);
  };
  g.setTime = (s) => { U.uTime.value = s % 1000; TUFT_TIME.value = s % 1000; };
  g.uniforms = U;
  if (config) {
    g.setRegions(DEFAULT_CENTERS, {
      biomes: config.regions ? config.regions.map((r) => r.biome) : BIOMES,
      teamColors: config.teamColors, plazaRadius: config.town && config.town.plazaRadius,
    });
  }
  return g;
}

/** Retint / hide the tufts per region (frost spikes on ice, charred stubs on lava, none on the plazas). */
function recolorTufts(mesh, R, centers, biomes, plazaR) {
  const dirs = mesh.userData.dirs, mats = mesh.userData.mats, c = new THREE.Color(), m4 = new THREE.Matrix4();
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < mesh.count; i++) {
    const x = dirs[i * 3], y = dirs[i * 3 + 1], z = dirs[i * 3 + 2];
    let best = 0, bd = -2;
    for (let k = 0; k < 5; k++) { const d = x * centers[k].x + y * centers[k].y + z * centers[k].z; if (d > bd) { bd = d; best = k; } }
    const t = TUFT[BIOMES[biomes[best]]] || TUFT.moss;
    const onPlaza = Math.acos(Math.min(1, bd)) * R < plazaR + 0.6;
    const T = mesh.userData.ter;
    const gh = T ? T.ground(x, y, z) : 0;
    const wet = T && gh < T.level + 0.12;
    const hidden = onPlaza || wet || hash01(i, 91) < t[4];
    if (hidden) mesh.setMatrixAt(i, zero);
    else {
      m4.fromArray(mats, i * 16);
      if (gh) { m4.elements[12] += x * gh; m4.elements[13] += y * gh; m4.elements[14] += z * gh; }   // 6 Dec: on the hills
      mesh.setMatrixAt(i, m4);
    }
    c.setHSL(t[0] + (hash01(i, 92) - 0.5) * 0.04, t[1], t[2] + hash01(i, 93) * t[3]);
    mesh.setColorAt(i, c);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.instanceColor.needsUpdate = true;
}

/** Water colours (sRGB) for the liquid shell: water deep/light, ice base/light/crack, lava crust/hot (hot is HDR -> glow). */
export const LIQUID = {
  water: ['#155a78', '#2c9aa8', '#d8f4ff'], ice: ['#b8dcf4', '#f4fbff', '#6f9cd0'], lava: ['#8a2306', '#ff7a1f'], lavaGlow: 1.7,
};
/**
 * 6 Dec terrain: one sphere at the liquid level (R + terrain.level). The ground covers it everywhere except in the
 * river beds and lakes, so only those show. Colour per region (nearest centre): water ripples + glints, an ice sheet
 * with cracks, or flowing lava (bright enough to bloom).
 */
function buildLiquid(R, U) {
  const col = (h) => new THREE.Color(h);
  const uni = THREE.UniformsUtils.merge([THREE.UniformsLib.fog]);
  Object.assign(uni, {
    uCenters: U.uCenters, uBiome: U.uBiome, uTime: U.uTime, uNoise: U.uNoise,
    ...LAVA_U, ...SURF_U, uNight: MOOD_U.uNight,
    uW: { value: LIQUID.water.map(col) }, uI: { value: LIQUID.ice.map(col) }, uL: { value: LIQUID.lava.map(col) }, uLG: { value: LIQUID.lavaGlow },
  });
  const mat = new THREE.ShaderMaterial({
    uniforms: uni, fog: true,
    vertexShader: `#include <common>
      #include <fog_pars_vertex>
      varying vec3 vP; varying vec3 vW;
      void main(){ vP = position; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
      }`,
    fragmentShader: `#include <common>
      #include <fog_pars_fragment>
      uniform vec3 uCenters[5]; uniform float uBiome[5]; uniform float uTime, uLG, uNight; uniform highp sampler3D uNoise;
      uniform vec3 uW[3]; uniform vec3 uI[3]; uniform vec3 uL[2];
      varying vec3 vP; varying vec3 vW;
      float nz(vec3 p){ return texture(uNoise, p * 0.0625).r; }
      ${LAVA_LIQUID}
      ${SURF_GLSL}
      void main(){
        vec3 n = normalize(vP);
        float bd = -2.0, b = 0.0;
        for (int i = 0; i < 5; i++) { float d = dot(n, uCenters[i]); if (d > bd) { bd = d; b = uBiome[i]; } }
        vec3 V = normalize(cameraPosition - vW);
        float fr = pow(1.0 - clamp(dot(n, V), 0.0, 1.0), 3.0);
        float t = uTime;
        vec3 c;
        if (b > 1.5 && b < 2.5) {            // lava (8 Dec, js/render/lava.js): flowing streams, crumbly crust, hot cracks
          c = lavaLiquid(vP, n, t);
        } else if (b > 0.5 && b < 1.5) {     // ice (8 Dec alien, js/render/surfaces.js): mint/violet crystal, depth, glowing veins
          c = alienIce(vP, n, V, t);
        } else {                             // water (8 Dec alien): glowing turquoise, flowing, sun glint
          c = alienWater(vP, n, V, t);
        }
        c *= 1.0 + uNight * 0.3;   // 8 Dec: dusk, the water / lava / ice glow stands out
        gl_FragColor = vec4(c, 1.0);
        #include <fog_fragment>
      }`,
  });
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(R, 40), mat);
  m.name = 'liquid'; m.receiveShadow = false;
  return m;
}

/** Smooth-ish 3D value noise from sines (deterministic, cheap, build-time only). */
function noise(x, y, z) {
  return Math.sin(x * 0.55 + 1.3) * Math.cos(y * 0.47 - 0.4) * Math.sin(z * 0.61 + 2.1)
    + 0.5 * Math.sin(x * 1.3 - z * 0.9) * Math.cos(y * 1.1 + x * 0.3);
}

/** Instanced grass tufts / pebbles: one draw call; gives a sense of speed close to the camera. */
const TUFT_TIME = { value: 0 };
export function buildTufts(R, count = 7000, seed = 5) {
  const blade = new THREE.ConeGeometry(0.06, 0.32, 3, 1, true);
  blade.translate(0, 0.16, 0);
  const parts = [];
  for (let k = 0; k < 3; k++) {
    const g = blade.clone();
    g.rotateZ((k - 1) * 0.35); g.rotateY(k * 2.1); g.translate((k - 1) * 0.07, 0, (k % 2) * 0.05);
    parts.push(g.toNonIndexed());
  }
  let n = 0; for (const p of parts) n += p.attributes.position.count;
  const posA = new Float32Array(n * 3); let o = 0;
  for (const p of parts) { posA.set(p.attributes.position.array, o); o += p.attributes.position.array.length; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(posA, 3));
  geo.computeVertexNormals();
  const mat = toon(0xffffff, { side: THREE.DoubleSide });
  // wind: blade tips sway (base fixed), phase from the instance position so neighbours move together like gusts
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTuftT = TUFT_TIME; sh.uniforms.uNight = MOOD_U.uNight;
    sh.vertexShader = 'uniform float uTuftT;\nvarying float vTipK;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
  float tk = clamp(position.y / 0.32, 0.0, 1.0); vTipK = tk; tk *= tk;
  vec3 ip = instanceMatrix[3].xyz;
  float gust = sin(uTuftT * 1.7 + dot(ip, vec3(0.21, 0.17, 0.23))) + 0.5 * sin(uTuftT * 3.1 + dot(ip, vec3(0.5, 0.41, 0.37)));
  transformed.x += gust * 0.07 * tk; transformed.z += gust * 0.04 * tk;
  // 8 Dec alien: the tips curl over into hooks (tendrils instead of grass)
  float tk3 = tk * tk;
  transformed.x += tk3 * 0.16 * sign(position.x + 0.001); transformed.y -= tk3 * 0.05;`);
    // glowing tips (bioluminescent) in the tuft's own colour
    sh.fragmentShader = 'uniform float uNight;\nvarying float vTipK;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  #if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )
  totalEmissiveRadiance += vColor.rgb * pow(vTipK, 4.0) * 0.9 * (1.0 + uNight * 1.5);
  #endif`);
  };
  mat.customProgramCacheKey = () => 'twbo-tufts-wind-alien-mood';
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), qy = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3();
  const Y = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
  const mats = new Float32Array(count * 16), dirs = new Float32Array(count * 3);   // kept for recolorTufts
  for (let i = 0; i < count; i++) {
    const u = hash01(i, seed) * 2 - 1, t = hash01(i, seed + 1) * Math.PI * 2, r = Math.sqrt(1 - u * u);
    v.set(r * Math.cos(t), u, r * Math.sin(t));
    q.setFromUnitVectors(Y, v); qy.setFromAxisAngle(Y, hash01(i, seed + 2) * 6.283); q.multiply(qy);
    const sc = 0.7 + hash01(i, seed + 3) * 0.9;
    m4.compose(v.multiplyScalar(R - 0.04), q, s.set(sc, sc * (0.8 + hash01(i, seed + 4) * 0.6), sc));
    mesh.setMatrixAt(i, m4);
    m4.toArray(mats, i * 16); dirs[i * 3] = v.x / R; dirs[i * 3 + 1] = v.y / R; dirs[i * 3 + 2] = v.z / R;
    c.setHSL(0.27 + hash01(i, seed + 5) * 0.08, 0.45, 0.28 + hash01(i, seed + 6) * 0.12);
    mesh.setColorAt(i, c);
  }
  mesh.name = 'tufts';
  mesh.userData.mats = mats; mesh.userData.dirs = dirs;
  return mesh;
}

/** Sky: big inside-out sphere with a horizon -> zenith gradient computed from the camera's up (works anywhere on the planet). */
export function buildSky(radius = 800) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { zenith: { value: SKY.zenith }, horizon: { value: SKY.horizon } },
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform vec3 zenith; uniform vec3 horizon; varying vec3 vW;
      void main(){ vec3 d = normalize(vW - cameraPosition); vec3 up = normalize(cameraPosition);
        float e = dot(d, up);
        float k = smoothstep(-0.32, 0.38, e);
        gl_FragColor = vec4(mix(horizon, zenith, k), 1.0); }`,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 16), mat);
  m.renderOrder = -10; m.frustumCulled = false; m.name = 'sky';
  return m;
}

/** Starfield far away (fixed pixel size, no fog). */
export function buildStars(seed = 1, rMin = 450, rMax = 700) {
  const n = 2200, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  const v = new THREE.Vector3(), c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const u = hash01(i, seed) * 2 - 1, t = hash01(i, seed + 1) * Math.PI * 2, r = rMin + hash01(i, seed + 2) * (rMax - rMin);
    const s = Math.sqrt(1 - u * u);
    v.set(s * Math.cos(t), u, s * Math.sin(t)).multiplyScalar(r);
    pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z;
    c.setHSL(0.6 + hash01(i, seed + 3) * 0.3, 0.6, 0.6 + hash01(i, seed + 4) * 0.4);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const p = new THREE.Points(geo, new THREE.PointsMaterial({ size: 1.8, sizeAttenuation: false, vertexColors: true, depthWrite: false, fog: false }));
  p.renderOrder = -9; p.frustumCulled = false; p.name = 'stars';
  return p;
}
