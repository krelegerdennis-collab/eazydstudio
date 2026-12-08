// Outbreak alien surfaces: glowing alien water (moss / meadow rivers) and deep crystal ice (frozen lakes).
// Written by Claude (AI), 8 Dec 2026. Dennis: "water, ijs en bloemenweide ... ik wil dat de wereld meer alien wordt,
// het lijkt teveel op aarde" -> "duidelijk alien". Visual only (no sim / net). Lava lives in js/render/lava.js.
//
// GLSL used by the liquid shell in js/render/planet.js (needs nz(vec3) = one fetch of the shared noise volume):
//   alienWater(vec3 p, vec3 n, vec3 V, float t) -> HDR colour     alienIce(vec3 p, vec3 n, vec3 V, float t) -> HDR colour
// Quality: SURF_U.uSurfQ (1 full, 0 simple), set by setSurfDetail(d) from atmos.setDetail (<= 0.5 = simple).
// Sun: SURF_U.uSunW (world sun direction) is set every frame by atmos.update.
import * as THREE from 'three';

export const ALIEN_WATER = {
  deep: '#0a2458',      // violet-blue depth
  mid: '#14b8b0',       // glowing turquoise
  hi: '#b6fff0',        // ripple crests / foam (x glow)
  glow: 1.25,           // how much the water lights itself (bloom on the crests)
  flow: 0.55,           // u/s
};
export const ALIEN_ICE = {
  base: '#7fcfc4',      // mint
  light: '#c8f4ec',
  deep: '#5a3fb8',      // violet depth under the surface
  vein: '#b77cff',      // glowing veins deep in the ice (x glow)
  glow: 0.75,
};

const c = (h) => new THREE.Color(h);
export const SURF_U = {
  uSurfQ: { value: 1 },
  uSunW: { value: new THREE.Vector3(0.45, 0.7, 0.55).normalize() },
  uAW: { value: [ALIEN_WATER.deep, ALIEN_WATER.mid, ALIEN_WATER.hi].map(c) }, uAWG: { value: ALIEN_WATER.glow }, uAWF: { value: ALIEN_WATER.flow },
  uAI: { value: [ALIEN_ICE.base, ALIEN_ICE.light, ALIEN_ICE.deep, ALIEN_ICE.vein].map(c) }, uAIG: { value: ALIEN_ICE.glow },
};

/** Quality step 0.4..1 (atmos.setDetail): <= 0.5 = simple water / ice. */
export function setSurfDetail(d) { SURF_U.uSurfQ.value = d > 0.6 ? 1 : 0; }

export const SURF_GLSL = /* glsl */`
uniform float uSurfQ, uAWG, uAWF, uAIG; uniform vec3 uSunW; uniform vec3 uAW[3]; uniform vec3 uAI[4];
vec3 alienWater(vec3 p, vec3 n, vec3 V, float t) {
  // flow: same two-phase trick as the lava, along a swirl round a tilted axis (bent by a slow noise)
  float w = nz(p * 0.13 + 21.0);
  vec3 ax = normalize(vec3(-0.4, 1.0, 0.3));
  vec3 dir = cross(ax, n) + (w - 0.5) * 1.4 * cross(n, normalize(vec3(0.2, 0.3, 1.0)));
  dir = normalize(dir - n * dot(dir, n) + 1e-4);
  float ph0 = fract(t * 0.1), ph1 = fract(t * 0.1 + 0.5), fade = abs(2.0 * ph0 - 1.0);
  vec3 q0 = p - dir * (ph0 * uAWF * 10.0), q1 = p - dir * (ph1 * uAWF * 10.0) + 5.1;
  float r1 = mix(nz(q0 * 1.5), nz(q1 * 1.5), fade);
  vec3 col = mix(uAW[0], uAW[1], smoothstep(0.25, 0.75, r1));
  float fr = pow(1.0 - clamp(dot(n, V), 0.0, 1.0), 3.0);
  if (uSurfQ > 0.5) {
    float r2 = mix(nz(q0 * 4.4 + 3.0), nz(q1 * 4.4 + 3.0), fade);
    float crest = smoothstep(0.78, 0.94, r1 * 0.5 + r2 * 0.6);
    col += uAW[2] * crest * 0.55 * uAWG;
    // sun glint: tilt the normal by the ripples, mirror the sun
    vec3 nn = normalize(n + (vec3(r2, r1, r2 * r1) - 0.4) * 0.35);
    float sp = pow(max(0.0, dot(reflect(-V, nn), uSunW)), 60.0);
    col += vec3(1.0, 0.95, 0.85) * sp * 1.6;
    // slow glowing pulses drifting downstream (bioluminescence)
    float bio = smoothstep(0.62, 0.8, nz(q0 * 0.5 + 9.0)) * (0.5 + 0.5 * sin(t * 1.3 + w * 20.0));
    col += uAW[1] * bio * 0.45 * uAWG;
  }
  // grazing angles: violet sky sheen
  col = mix(col, vec3(0.55, 0.45, 0.95), fr * 0.4);
  return col;
}
vec3 alienIce(vec3 p, vec3 n, vec3 V, float t) {
  float m = nz(p * 0.8);
  vec3 col = mix(uAI[0], uAI[1], smoothstep(0.35, 0.72, m));
  float cr = 1.0 - smoothstep(0.0, 0.03, abs(nz(p * 3.0 + 9.0) - 0.5));
  float fr = pow(1.0 - clamp(dot(n, V), 0.0, 1.0), 3.0);
  if (uSurfQ > 0.5) {
    // depth: the same crack / vein fields sampled 'below' the surface along the view ray (parallax) -> thick clear ice
    vec3 Vt = V - n * dot(V, n);
    vec3 d1 = p - Vt * 0.9 - n * 0.9, d2 = p - Vt * 2.2 - n * 2.2;
    float deep1 = 1.0 - smoothstep(0.0, 0.05, abs(nz(d1 * 2.2 + 4.0) - 0.5));
    float vein = 1.0 - smoothstep(0.0, 0.07, abs(nz(d2 * 0.9 + 17.0) - 0.5));
    col = mix(col, uAI[2], deep1 * 0.45 + 0.3 * smoothstep(0.35, 0.8, nz(d2 * 0.5)));
    col += uAI[3] * vein * uAIG * (0.55 + 0.45 * sin(t * 0.8 + m * 12.0));
    // trapped bubbles (small bright dots at depth)
    vec3 bq = d1 * 2.5; vec3 bi = floor(bq);
    float bub = step(0.9, fract(sin(dot(bi, vec3(12.9898, 78.233, 37.719))) * 43758.5453)) * (1.0 - smoothstep(0.05, 0.14, length(fract(bq) - 0.5)));
    col += vec3(0.85, 1.0, 1.0) * bub * 0.5;
    // sun sheen
    col += vec3(0.9, 1.0, 1.0) * pow(max(0.0, dot(reflect(-V, n), uSunW)), 24.0) * 0.6;
  }
  col = mix(col, uAI[2] * 0.6, cr * 0.55);
  col += fr * vec3(0.2, 0.28, 0.36);
  return col;
}`;
