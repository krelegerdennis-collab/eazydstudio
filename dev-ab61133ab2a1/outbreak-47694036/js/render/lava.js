// Outbreak lava look (Pyrrhi region): flowing lava streams with a crumbly crust, hot cracks and glowing banks.
// Written by Claude (AI), 8 Dec 2026. Dennis: "mooier: shaders, de lava" -> go. Visual only (no sim / net).
//
// GLSL pieces used by js/render/planet.js:
//   LAVA_LIQUID  - lavaLiquid(vec3 p, vec3 n, float t) -> HDR colour of the liquid shell in the lava region
//   LAVA_BANK    - lavaBank(vec3 p, float hh, float lvl, float t) -> extra emissive on the basalt right above the lava
// Quality: LAVA_U.uLavaQ (1 = full, 0 = simple). Set through setLavaDetail(d) (called from atmos.setDetail, which
// follows the Auto / Low quality steps): effects <= 50% -> simple lava (one noise layer, no crust breakup).
import * as THREE from 'three';

export const LAVA = {
  crust: '#1d0f0c',      // cooled crust plates (sRGB)
  crustHot: '#6a1a08',   // crust that still glows a little at the edges
  hot: '#ff5a10',        // molten lava (x glow -> bloom)
  core: '#ffd27a',       // white-hot cracks and the fastest flow
  glow: 2.1,             // HDR multiplier of the molten parts
  flow: 0.32,            // flow speed (u/s, along the stream)
  bank: 0.3,             // glow of the basalt just above the lava
};

export const LAVA_U = {
  uLavaQ: { value: 1 },
  uLavaC: { value: [LAVA.crust, LAVA.crustHot, LAVA.hot, LAVA.core].map((h) => new THREE.Color(h)) },
  uLavaG: { value: LAVA.glow }, uLavaF: { value: LAVA.flow }, uLavaB: { value: LAVA.bank },
};

/** Quality step 0.4..1 (atmos.setDetail): <= 0.5 = simple lava. */
export function setLavaDetail(d) { LAVA_U.uLavaQ.value = d > 0.6 ? 1 : 0; }

// 8 Dec (Dennis: "go" on gimmick 4): every ~minute a spot in a lava stream flares up and throws a fountain of glowing
// lumps (fx only, no damage). The flare is a hot glow in the lava shader around uErupt.xyz from time uErupt.w.
const ER_COL = new THREE.Color('#ff7a2a');
export const ERUPT = { first: [15, 30], every: [45, 75], dur: 3.2, rate: 0.03, spread: 0.45 };
LAVA_U.uErupt = { value: new THREE.Vector4(0, 0, 0, -100) };
let erNext = ERUPT.first[0] + Math.random() * (ERUPT.first[1] - ERUPT.first[0]), erT = -1, erAcc = 0;
const erP = [0, 0, 0, 0, 0, 0];
/** Call every frame. T = terrain (js/terrain.js) or null, centers = unit centres of the lava regions, far(x,y,z) = skip fx. */
export function lavaErupt(dt, now, fx, T, centers, R, far) {
  if (!T || !centers || !centers.length) return;
  if (erT < 0) {
    erNext -= dt;
    if (erNext > 0) return;
    erNext = ERUPT.every[0] + Math.random() * (ERUPT.every[1] - ERUPT.every[0]);
    let found = false;
    for (let k = 0; k < 80 && !found; k++) {
      const c = centers[k % centers.length];
      let x = c[0] + (Math.random() - 0.5) * ERUPT.spread * 2, y = c[1] + (Math.random() - 0.5) * ERUPT.spread * 2, z = c[2] + (Math.random() - 0.5) * ERUPT.spread * 2;
      const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l;
      if (T.surface(x * R, y * R, z * R) === 3) {
        const r = R + T.level + 0.06;
        erP[0] = x * r; erP[1] = y * r; erP[2] = z * r; erP[3] = x; erP[4] = y; erP[5] = z; found = true;
      }
    }
    if (!found) return;
    erT = 0; erAcc = 0;
    LAVA_U.uErupt.value.set(erP[0], erP[1], erP[2], now);
    if (!far(erP[0], erP[1], erP[2])) { fx.shock(erP[0], erP[1], erP[2], erP[3], erP[4], erP[5], ER_COL, 2.6); fx.elementHit(2, erP[0], erP[1], erP[2], erP[3], erP[4], erP[5], 1); }
  }
  erT += dt; erAcc += dt;
  const rate = LAVA_U.uLavaQ.value > 0.5 ? ERUPT.rate : ERUPT.rate * 2.5;
  while (erAcc > rate) {
    erAcc -= rate;
    if (far(erP[0], erP[1], erP[2])) continue;
    const j = 0.25, nx = erP[3] + (Math.random() - 0.5) * j, ny = erP[4] + (Math.random() - 0.5) * j, nz = erP[5] + (Math.random() - 0.5) * j;
    const l = Math.hypot(nx, ny, nz);
    fx.surfaceHit(erP[0], erP[1], erP[2], nx / l, ny / l, nz / l, 3);
    if (erT < ERUPT.dur * 0.75) {   // flame column: a few jets stacked up the column
      for (let k = 0; k < 3; k++) { const h = 0.4 + k * 0.7; fx.elementMuzzle(2, erP[0] + erP[3] * h, erP[1] + erP[4] * h, erP[2] + erP[5] * h, nx / l, ny / l, nz / l); }
      fx.embers(erP[0], erP[1], erP[2], erP[3], erP[4], erP[5], 3);
    }
  }
  if (erT > ERUPT.dur) erT = -1;
}

// needs: nz(vec3) (one fetch of the shared 3D noise volume, period 16), uniforms from LAVA_U
export const LAVA_LIQUID = /* glsl */`
uniform float uLavaQ, uLavaG, uLavaF; uniform vec3 uLavaC[4]; uniform vec4 uErupt;
// flow direction: swirls around a tilted axis + a large slow noise bend -> every stream has a clear 'downstream'
vec3 lavaDir(vec3 n, float w) {
  vec3 ax = normalize(vec3(0.35, 1.0, 0.2));
  vec3 d = cross(ax, n) + (w - 0.5) * 1.6 * cross(n, normalize(vec3(1.0, 0.1, 0.4)));
  d -= n * dot(d, n);
  return normalize(d + 1e-4);
}
vec3 lavaLiquid(vec3 p, vec3 n, float t) {
  float w = nz(p * 0.11 + 3.0);
  vec3 dir = lavaDir(n, w);
  float sp = uLavaF * (0.75 + 0.5 * w);
  // two-phase flow map: two copies of the pattern slide downstream, cross-faded so it never stretches
  float ph0 = fract(t * 0.07), ph1 = fract(t * 0.07 + 0.5);
  float fade = abs(2.0 * ph0 - 1.0);
  vec3 q0 = p - dir * (ph0 * sp / 0.07), q1 = p - dir * (ph1 * sp / 0.07) + 7.3;
  float a0 = nz(q0 * 0.85), a1 = nz(q1 * 0.85);
  float crustN = mix(a0, a1, fade);                 // big crust plates
  float molt;
  vec3 c;
  if (uLavaQ > 0.5) {
    float b0 = nz(q0 * 2.7 + 11.0), b1 = nz(q1 * 2.7 + 11.0);
    float fine = mix(b0, b1, fade);                 // crumbly detail + cracks inside the plates
    // crust breaks up and closes again: threshold breathes slowly per area
    float br = nz(p * 0.25 - vec3(0.0, t * 0.05, 0.0));
    float thr = 0.4 + (br - 0.5) * 0.24;
    float plate = crustN + (fine - 0.5) * 0.38;     // more fine noise = crumbly, broken plate edges
    float crust = smoothstep(thr - 0.015, thr + 0.03, plate);
    // hot cracks: ridge lines of the fine noise, only inside the crust
    float rid = 1.0 - abs(2.0 * fine - 1.0);
    float crack = smoothstep(0.8, 0.95, rid) * smoothstep(thr + 0.04, thr + 0.12, plate);
    // bright rim where molten lava meets a plate edge
    float rim = (1.0 - smoothstep(0.0, 0.035, abs(plate - thr - 0.01))) * 0.5;
    // pulses running downstream
    float pulse = 0.82 + 0.18 * sin(dot(p, dir) * 1.3 - t * 2.4 + w * 9.0);
    vec3 hot = mix(uLavaC[2], uLavaC[3], smoothstep(0.3, 0.05, plate) * 0.8) * uLavaG * pulse * (0.7 + 0.6 * fine);   // streaks in the molten flow
    vec3 cr = mix(uLavaC[0], uLavaC[1], (1.0 - crust) * 0.7 + smoothstep(0.6, 0.9, fine) * 0.3) * (0.7 + 0.6 * fine);
    c = mix(hot, cr, crust);
    c += mix(uLavaC[2], uLavaC[3], 0.4) * uLavaG * (crack * 0.8 + rim) * pulse;
    molt = 1.0 - crust;
  } else {                                          // simple: one layer, soft crust, no cracks
    float crust = smoothstep(0.45, 0.62, crustN);
    c = mix(mix(uLavaC[2], uLavaC[3], 0.25) * uLavaG, uLavaC[1] * 0.8, crust);
    molt = 1.0 - crust;
  }
  // 8 Dec: eruption flare (js/render/lava.js lavaErupt)
  float ea = t - uErupt.w;
  if (ea > 0.0 && ea < 5.0) c += mix(uLavaC[2], uLavaC[3], 0.6) * uLavaG * (1.0 - smoothstep(0.3, 4.5, length(p - uErupt.xyz))) * smoothstep(0.0, 0.25, ea) * (1.0 - smoothstep(2.4, 5.5, ea)) * 2.4;
  return c;
}`;

// needs: pNoise(vec3) from the ground shader; hh = height above R, lvl = liquid level
export const LAVA_BANK = /* glsl */`
uniform float uLavaB;
vec3 lavaBank(vec3 p, float hh, float lvl, float t) {
  float d = hh - lvl;
  float k = 1.0 - smoothstep(0.0, 0.22, d);          // the lowest ~0.2 u of the banks
  if (k <= 0.0) return vec3(0.0);
  float fl = 0.7 + 0.3 * sin(t * 3.1 + pNoise(p * 0.8) * 12.0);   // flicker of the light from below
  return vec3(1.0, 0.33, 0.07) * k * k * uLavaB * fl;
}`;
