// Outbreak atmosphere: sky, space backdrop, haze, clouds, region particles and the UFOs (all visual, no sim / net).
// Written by Claude (AI), 6 Dec 2026. Dennis: "de wereld, belichting, omgeving en achtergrond zijn nogal saai, ook hebben
// we assets voor ufo's, hoe gaan we die gebruiken?" -> "Alles".
//
//   const atmos = createAtmos(scene, { R, config });
//   atmos.update(dt, nowS, camera, pivotUp, sunDir, weights)   // weights = soft region weights at the pivot (5, sum 1)
//   atmos.beam(unitPos, color)          // spawn: a small UFO beams a player down (start of the match, after a convert)
//   atmos.drop(unitPos)                 // the big rival UFO lowers the mid-match supply crate
//   atmos.setDetail(d)                  // 1 / 0.75 / 0.5 (quality steps): fewer particles + clouds on low
//   atmos.loadModels()                  // ship / rival_ship / moon GLBs (placeholders until loaded)
import * as THREE from 'three';
import { groundAt } from '../terrain.js';
import { GLTFLoader } from '../../lib/GLTFLoader.js';
import { SKY, toon, hash01 } from './planet.js';
import { createSpaceFx } from './spacefx.js';   // 8 Dec: comets, shooting stars, far explosions, space battle
import { createIslands } from './islands.js';   // 8 Dec: floating islands
import { MOOD_U, setMoodDetail } from './mood.js';   // 8 Dec: dusk + footprints
import { setLavaDetail } from './lava.js';       // 8 Dec: lava quality follows the effect detail
import { setSurfDetail, SURF_U } from './surfaces.js';   // 8 Dec alien: water / ice quality + sun for the glints

export const ATMOS = {
  zenith: '#0a0726', mid: '#2b2170', glow: '#ff9b73',      // sky colours (horizon = SKY.horizon = fog colour)
  nebulaA: '#8a2f9c', nebulaB: '#1f7a9a', nebula: 0.55,
  hazeColor: '#9aa2ff', haze: 0.22,                        // thin air shell over the ground: rim + soft distance haze
  clouds: 16, cloudAlt: [15, 21], cloudSpeed: 0.012,       // rad/s around their own axis
  particles: 900, particleBox: 34,                         // u, wrap box around the camera
  ufos: 3, ufoAlt: [21, 28], ufoSpeed: [0.035, 0.06],
  beamEvery: [10, 18], beamTime: 4,                        // s, ambient UFO search beams
  spawnBeamTime: 1.3, spawnSlots: 8, spawnRange: 45,       // u: beams further from the camera are skipped
  dropTime: 6.5,
  abductColor: '#b68cff',                                  // A1 UFO abduction beam
};
// biome order = js/render/planet.js BIOMES: moss, ice, lava, desert, meadow
const PART = [
  { color: [0.4, 1.5, 1.6], size: 0.11, rise: 0.35, wob: 0.5, wind: 0.2, glow: 1 },     // moss: glowing spores drift up (8 Dec alien: cyan)
  { color: [1.0, 1.0, 1.05], size: 0.09, rise: -1.1, wob: 0.35, wind: 0.5, glow: 0 },   // ice: snow falls
  { color: [2.4, 1.0, 0.3], size: 0.08, rise: 1.6, wob: 0.6, wind: 0.3, glow: 1 },      // lava: embers rise (bloom)
  { color: [0.95, 0.6, 0.7], size: 0.06, rise: -0.1, wob: 0.2, wind: 3.2, glow: 0 },    // desert: blowing sand (8 Dec alien: pink)
  { color: [1.4, 0.8, 1.5], size: 0.07, rise: 0.15, wob: 0.7, wind: 0.6, glow: 1 },     // meadow: pollen (8 Dec alien: glowing pink)
];

const GLSL_NOISE = /* glsl */`
float h31(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z); }
float fbm(vec3 p){ float a = 0.5, s = 0.0; for (int k = 0; k < 4; k++){ s += a * vnoise(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }`;

function buildSkyDome(radius) {
  const U = {
    uZen: { value: new THREE.Color(ATMOS.zenith) }, uMid: { value: new THREE.Color(ATMOS.mid) },
    uHor: { value: SKY.horizon.clone() }, uGlow: { value: new THREE.Color(ATMOS.glow) },
    uNebA: { value: new THREE.Color(ATMOS.nebulaA) }, uNebB: { value: new THREE.Color(ATMOS.nebulaB) },
    uNeb: { value: ATMOS.nebula }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uUp: { value: new THREE.Vector3(0, 1, 0) },
    uT: { value: 0 },   // 8 Dec: the nebula turns and churns slowly
    uAurA: { value: new THREE.Color(0.15, 1.0, 0.65) }, uAurB: { value: new THREE.Color(0.85, 0.3, 1.0) }, uAurK: { value: 0.26 },   // 8 Dec: aurora (leader colour)
    uNight: MOOD_U.uNight,
  };
  const mat = new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: GLSL_NOISE + /* glsl */`
      uniform vec3 uZen, uMid, uHor, uGlow, uNebA, uNebB, uSun, uUp; uniform float uNeb, uT, uAurK, uNight; uniform vec3 uAurA, uAurB; varying vec3 vW;
      void main(){
        vec3 d = normalize(vW - cameraPosition);
        float e = dot(d, uUp);
        // horizon -> mid -> zenith
        vec3 c = mix(uHor, uMid, smoothstep(-0.12, 0.28, e));
        c = mix(c, uZen, smoothstep(0.22, 0.85, e));
        // warm glow on the sun's side of the horizon
        vec3 sh = normalize(uSun - uUp * dot(uSun, uUp) + 1e-4);
        vec3 dh = normalize(d - uUp * e + 1e-4);
        float side = max(0.0, dot(sh, dh));
        c += uGlow * pow(side, 3.0) * exp(-abs(e) * 6.0) * 0.55;
        // nebula: two-tone cloudy bands in the upper sky (world-fixed, so it turns with the planet)
        // 8 Dec: the whole nebula turns slowly round a tilted axis, the fine layer churns against it
        float ra = uT * 0.006; vec3 ax = normalize(vec3(0.3, 1.0, 0.15));
        vec3 dn = d * cos(ra) + cross(ax, d) * sin(ra) + ax * dot(ax, d) * (1.0 - cos(ra));
        float n = fbm(dn * 2.6 + vec3(3.0, 1.0, 7.0));
        float band = smoothstep(0.45, 0.85, n) * smoothstep(-0.05, 0.45, e);
        float n2 = fbm(dn * 5.3 + 11.0 + vec3(0.0, uT * 0.012, n * 0.6));
        c += mix(uNebA, uNebB, smoothstep(0.35, 0.7, n2)) * band * uNeb * (0.5 + n2);
        // 8 Dec alien: aurora curtains a little above the horizon (green -> violet), slowly waving
        float az = atan(d.z, d.x) + d.y * 1.5;
        float cur = sin(az * 6.0 + sin(az * 2.0 + uT * 0.15) * 2.5 + uT * 0.08);
        float rays = 0.5 + 0.5 * sin(az * 55.0 + sin(az * 9.0 - uT * 0.3) * 3.0);
        float ah = smoothstep(0.03, 0.14, e) * (1.0 - smoothstep(0.2, 0.5, e - cur * 0.07));
        float au = smoothstep(0.1, 0.9, cur * 0.5 + 0.5) * ah * (0.35 + 0.65 * rays);
        c = mix(c, c * vec3(0.42, 0.36, 0.62), uNight * 0.75);   // 8 Dec: dusk in the last minute
        c += mix(uAurA, uAurB, smoothstep(0.1, 0.38, e)) * au * uAurK * (1.0 + uNight * 1.3);
        // sun: hot core (bloom picks it up) + soft halo
        float s = max(0.0, dot(d, uSun));
        c += vec3(1.0, 0.92, 0.8) * (pow(s, 900.0) * 6.0 + pow(s, 40.0) * 0.25 + pow(s, 6.0) * 0.06);
        gl_FragColor = vec4(c, 1.0);
      }`,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 24), mat);
  m.renderOrder = -10; m.frustumCulled = false; m.name = 'sky';
  m.userData.U = U;
  return m;
}

/** Distant bodies: a ringed gas giant and a small icy planet, lit by the sun direction (shader, no textures). */
function buildPlanetoid(radius, colA, colB, bands, seed) {
  const U = { uA: { value: new THREE.Color(colA) }, uB: { value: new THREE.Color(colB) }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uBands: { value: bands }, uSeed: { value: seed } };
  const mat = new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: `varying vec3 vN; varying vec3 vL; void main(){ vN = normalize(mat3(modelMatrix) * normal); vL = position / ${radius.toFixed(1)}; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: GLSL_NOISE + /* glsl */`uniform vec3 uA, uB, uSun; uniform float uBands, uSeed; varying vec3 vN; varying vec3 vL;
      void main(){
        float t = vL.y * uBands + fbm(vL * 3.0 + uSeed) * 2.2;
        vec3 c = mix(uA, uB, 0.5 + 0.5 * sin(t));
        float lit = smoothstep(-0.25, 0.6, dot(normalize(vN), uSun));
        c *= 0.12 + 0.95 * lit;
        gl_FragColor = vec4(c, 1.0);
      }`,
    fog: false,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 24), mat);
  m.userData.U = U; m.renderOrder = -8;
  return m;
}
function buildRing(rIn, rOut, color) {
  const g = new THREE.RingGeometry(rIn, rOut, 96, 1);
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) { const r = Math.hypot(pos.getX(i), pos.getY(i)); uv.setXY(i, (r - rIn) / (rOut - rIn), 0); }
  const mat = new THREE.ShaderMaterial({
    uniforms: { uC: { value: new THREE.Color(color) } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform vec3 uC; varying vec2 vUv; void main(){ float x = vUv.x;
      float a = (0.55 + 0.45 * sin(x * 38.0)) * smoothstep(0.0, 0.08, x) * smoothstep(1.0, 0.85, x) * (x > 0.42 && x < 0.47 ? 0.15 : 1.0);
      gl_FragColor = vec4(uC * (0.6 + 0.5 * sin(x * 13.0)), a * 0.75); }`,
    transparent: true, side: THREE.DoubleSide, depthWrite: false, fog: false,
  });
  const m = new THREE.Mesh(g, mat); m.renderOrder = -7;
  return m;
}

/** Thin air shell just above the ground: fresnel rim (bright where the view grazes it) = horizon haze + the planet's glow. */
function buildHaze(R) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uC: { value: new THREE.Color(ATMOS.hazeColor) }, uK: { value: ATMOS.haze }, uR: { value: R } },
    vertexShader: `varying vec3 vN; varying vec3 vV; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vN = normalize(w.xyz); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform vec3 uC; uniform float uK, uR; varying vec3 vN; varying vec3 vV;
      // only seen from high up: near the ground the eye sits at the shell's own height and its grazing edge drew a bright band through the scene
      void main(){ float f = 1.0 - abs(dot(vN, vV)); float up = smoothstep(5.0, 16.0, length(cameraPosition) - uR); gl_FragColor = vec4(uC, pow(f, 6.0) * uK * up); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  });
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(R + 1.6, 40), mat);
  m.renderOrder = 2; m.name = 'haze';
  return m;
}

// ---------------------------------------------------------------- small helpers
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _s = new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0);
function anyPerp(a, out) { out.set(Math.abs(a.x) < 0.9 ? 1 : 0, Math.abs(a.x) < 0.9 ? 0 : 1, 0); return out.cross(a).normalize(); }

/** Additive light cone (tip at the UFO, open end on the ground), fades along its length. Unit: height 1, radius 1 at the bottom. */
function beamMaterial(color) {
  return new THREE.ShaderMaterial({
    uniforms: { uC: { value: new THREE.Color(color) }, uA: { value: 0 }, uT: { value: 0 } },
    vertexShader: `varying float vY; varying vec3 vN; varying vec3 vV; varying float vD; void main(){ vY = position.y; vec4 w = modelMatrix * vec4(position,1.0);
      vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); vD = distance(cameraPosition, w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform vec3 uC; uniform float uA, uT; varying float vY; varying vec3 vN; varying vec3 vV; varying float vD;
      void main(){ float edge = pow(abs(dot(normalize(vN), vV)), 1.5) * smoothstep(3.0, 9.0, vD);   // fades out near the camera (own spawn)
        float stripes = 0.75 + 0.25 * sin(vY * 40.0 + uT * 9.0);
        float a = uA * edge * stripes * (0.35 + 0.65 * smoothstep(1.0, 0.0, vY));
        gl_FragColor = vec4(uC * 1.6, a); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
  });
}
function beamGeo() {   // y 0 (ground, radius 1) .. 1 (UFO, radius 0.25)
  const g = new THREE.CylinderGeometry(0.25, 1, 1, 24, 8, true);
  g.translate(0, 0.5, 0);
  return g;
}

/** Placeholder saucer until the GLB is in: dome + disc + rim. Unit: ~2 u wide. */
function saucerGeo() {
  const disc = new THREE.SphereGeometry(1, 24, 10); disc.scale(1, 0.28, 1);
  const dome = new THREE.SphereGeometry(0.45, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2); dome.translate(0, 0.18, 0);
  const g = new THREE.Group();
  g.add(new THREE.Mesh(disc, toon(0x9aa0c8)), new THREE.Mesh(dome, toon(0x7df9ff, { emissive: 0x1a6a80 })));
  return g;
}

const OL_COLOR = 0x1a0f2e;
function withOutline(root, width = 0.03) {
  const ms = []; root.traverse((o) => { if (o.isMesh && !o.userData.outline) ms.push(o); });
  for (const o of ms) {
    if (!o.geometry.attributes.normal) continue;
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    const w = o.geometry.boundingSphere.radius * width;
    const m = new THREE.MeshBasicMaterial({ color: OL_COLOR, side: THREE.BackSide });
    m.onBeforeCompile = (sh) => { sh.uniforms.uOl = { value: w }; sh.vertexShader = 'uniform float uOl;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += normalize(normal) * uOl;'); };
    m.customProgramCacheKey = () => 'twbo-atmos-ol';
    const ol = new THREE.Mesh(o.geometry, m); ol.userData.outline = true; o.add(ol);
  }
  return root;
}

// ---------------------------------------------------------------- the atmosphere
export function createAtmos(scene, { R, config }) {
  const group = new THREE.Group(); group.name = 'atmos';
  scene.add(group);
  let detail = 1;

  // sky + space
  const sky = buildSkyDome(820); group.add(sky);
  const giant = buildPlanetoid(70, '#c9935e', '#6b3f7a', 9, 2.0);
  giant.position.set(-380, 260, -420);
  const ring = buildRing(95, 160, '#d8c2a0'); ring.rotation.set(1.2, 0.3, 0.2); giant.add(ring);
  const icy = buildPlanetoid(26, '#9fe6ff', '#3d5fa8', 4, 7.0);
  icy.position.set(430, -180, 300);
  group.add(giant, icy);
  const space = createSpaceFx(group, { battleAt: giant.position });
  const islands = createIslands(group, R);
  // 8 Dec: aurora drifts to the colour of the team in the lead (setLeader)
  const AUR = { a: new THREE.Color(0.15, 1.0, 0.65), b: new THREE.Color(0.85, 0.3, 1.0), k: 0.26, kLead: 0.34, mix: 0.8 };
  const aurA = new THREE.Color(), aurB = new THREE.Color(); let leadCol = null;
  // the moon model orbits slowly, nearer than the planets
  const moonPivot = new THREE.Group(); group.add(moonPivot);
  moonPivot.rotation.set(0.5, 0, 0.3);
  let moon = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), toon(0xb8b4d0)); moon.scale.setScalar(16);
  moon.position.set(0, 0, -230); moonPivot.add(moon);

  const haze = buildHaze(R); group.add(haze);

  // clouds: instanced toon puffs, 6 per cloud, casting shadows
  const PUFFS = 6, cloudMat = toon(0xf3eeff, { emissive: 0x2a2650 });
  const puffGeo = new THREE.IcosahedronGeometry(1, 2);
  const clouds = new THREE.InstancedMesh(puffGeo, cloudMat, ATMOS.clouds * PUFFS);
  clouds.castShadow = true; clouds.frustumCulled = false; clouds.name = 'clouds';
  const cl = [];
  for (let i = 0; i < ATMOS.clouds; i++) {
    const axis = new THREE.Vector3(hash01(i, 41) - 0.5, hash01(i, 42) - 0.5, hash01(i, 43) - 0.5).normalize();
    const start = anyPerp(axis, new THREE.Vector3()).applyAxisAngle(axis, hash01(i, 44) * 6.283);
    const alt = R + ATMOS.cloudAlt[0] + hash01(i, 45) * (ATMOS.cloudAlt[1] - ATMOS.cloudAlt[0]);
    const size = 2.2 + hash01(i, 46) * 2.2;
    const puffs = [];
    for (let k = 0; k < PUFFS; k++) {
      const a = (k / PUFFS) * 6.283 + hash01(i * 7 + k, 47);
      const rr = k === 0 ? 0 : size * (0.45 + hash01(i * 7 + k, 48) * 0.5);
      puffs.push([Math.cos(a) * rr, (hash01(i * 7 + k, 49) - 0.3) * size * 0.25, Math.sin(a) * rr * 0.6, size * (k === 0 ? 1 : 0.55 + hash01(i * 7 + k, 50) * 0.4)]);
    }
    cl.push({ axis, start, alt, speed: ATMOS.cloudSpeed * (0.6 + hash01(i, 51) * 0.8) * (hash01(i, 52) < 0.5 ? -1 : 1), puffs });
  }
  group.add(clouds);
  const cP = new THREE.Vector3(), cUp = new THREE.Vector3(), cF = new THREE.Vector3(), cR = new THREE.Vector3();
  function updateClouds(t) {
    const nShow = Math.round(ATMOS.clouds * (detail < 0.6 ? 0.5 : 1));
    let c = 0;
    for (let i = 0; i < nShow; i++) {
      const k = cl[i];
      cUp.copy(k.start).applyAxisAngle(k.axis, t * k.speed);
      cF.crossVectors(k.axis, cUp).normalize(); cR.crossVectors(cF, cUp);
      for (const p of k.puffs) {
        cP.copy(cUp).multiplyScalar(k.alt + p[1]).addScaledVector(cR, p[0]).addScaledVector(cF, p[2]);
        _q.setFromUnitVectors(Y, cUp);
        _m.compose(cP, _q, _s.set(p[3], p[3] * 0.62, p[3]));
        clouds.setMatrixAt(c++, _m);
      }
    }
    clouds.count = c;
    clouds.instanceMatrix.needsUpdate = true;
  }

  // region particles (CPU integrated, wrapped in a box around the camera)
  const NP = ATMOS.particles;
  const pPos = new Float32Array(NP * 3), pAux = new Float32Array(NP * 2), pCol = new Float32Array(NP * 3);
  for (let i = 0; i < NP; i++) {
    const b = i % 5, P = PART[b];
    pAux[i * 2] = b; pAux[i * 2 + 1] = hash01(i, 61);
    pCol[i * 3] = P.color[0]; pCol[i * 3 + 1] = P.color[1]; pCol[i * 3 + 2] = P.color[2];
    pPos[i * 3] = pPos[i * 3 + 1] = pPos[i * 3 + 2] = 1e5;      // placed on the first update
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3).setUsage(THREE.DynamicDrawUsage));
  pGeo.setAttribute('aAux', new THREE.BufferAttribute(pAux, 2));
  pGeo.setAttribute('aCol', new THREE.BufferAttribute(pCol, 3));
  const pU = { uW: { value: [0, 0, 0, 0, 0] }, uSize: { value: PART.map((p) => p.size) }, uScale: { value: 600 }, uT: { value: 0 }, uDetail: { value: 1 } };
  const pMat = new THREE.ShaderMaterial({
    uniforms: pU,
    vertexShader: /* glsl */`attribute vec2 aAux; attribute vec3 aCol; uniform float uW[5]; uniform float uSize[5]; uniform float uScale, uT, uDetail;
      varying vec3 vC; varying float vA;
      void main(){
        int b = int(aAux.x + 0.5);
        float w = b == 0 ? uW[0] : b == 1 ? uW[1] : b == 2 ? uW[2] : b == 3 ? uW[3] : uW[4];
        float sz = b == 0 ? uSize[0] : b == 1 ? uSize[1] : b == 2 ? uSize[2] : b == 3 ? uSize[3] : uSize[4];
        float keep = step(aAux.y, uDetail);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float dist = -mv.z;
        vA = clamp(w * 1.6, 0.0, 1.0) * keep * smoothstep(0.4, 1.5, dist) * smoothstep(17.0, 9.0, dist);
        vA *= b == 2 ? 0.6 + 0.4 * sin(uT * 9.0 + aAux.y * 40.0) : 1.0;     // embers flicker
        vC = aCol;
        gl_PointSize = vA > 0.001 ? sz * uScale / dist : 0.0;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`varying vec3 vC; varying float vA;
      void main(){ vec2 q = gl_PointCoord - 0.5; float r = dot(q, q); if (r > 0.25) discard;
        gl_FragColor = vec4(vC, vA * smoothstep(0.25, 0.05, r)); }`,
    transparent: true, depthWrite: false, fog: false,
  });
  const points = new THREE.Points(pGeo, pMat);
  points.frustumCulled = false; points.renderOrder = 3; points.name = 'particles';
  group.add(points);
  let pInit = false;
  const anchor = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  function updateParticles(dt, t, camera, up) {
    const B = ATMOS.particleBox, H = B / 2;
    anchor.copy(camera.position).addScaledVector(up, 3);
    anyPerp(up, e1); e2.crossVectors(up, e1);
    if (!pInit) {
      pInit = true;
      for (let i = 0; i < NP; i++) {
        pPos[i * 3] = anchor.x + (hash01(i, 71) - 0.5) * B; pPos[i * 3 + 1] = anchor.y + (hash01(i, 72) - 0.5) * B; pPos[i * 3 + 2] = anchor.z + (hash01(i, 73) - 0.5) * B;
      }
    }
    for (let i = 0; i < NP; i++) {
      const P = PART[pAux[i * 2]], ph = pAux[i * 2 + 1] * 50;
      const wob = Math.sin(t * 1.3 + ph) * P.wob, wob2 = Math.cos(t * 0.9 + ph * 1.7) * P.wob;
      const vx = up.x * P.rise + e1.x * (P.wind + wob) + e2.x * wob2;
      const vy = up.y * P.rise + e1.y * (P.wind + wob) + e2.y * wob2;
      const vz = up.z * P.rise + e1.z * (P.wind + wob) + e2.z * wob2;
      let x = pPos[i * 3] + vx * dt, y = pPos[i * 3 + 1] + vy * dt, z = pPos[i * 3 + 2] + vz * dt;
      let d = x - anchor.x; if (d > H) x -= B; else if (d < -H) x += B;
      d = y - anchor.y; if (d > H) y -= B; else if (d < -H) y += B;
      d = z - anchor.z; if (d > H) z -= B; else if (d < -H) z += B;
      pPos[i * 3] = x; pPos[i * 3 + 1] = y; pPos[i * 3 + 2] = z;
    }
    pGeo.attributes.position.needsUpdate = true;
  }

  // ---------------------------------------------------------------- UFOs
  const tpl = { ship: null, rival: null };
  const ufoMats = [];
  function ufoModel(kind, width) {
    const src = tpl[kind];
    const o = src ? src.clone(true) : saucerGeo();
    const box = new THREE.Box3().setFromObject(o), sz = box.getSize(_v);
    const k = width / Math.max(1e-3, Math.max(sz.x, sz.z));
    const c = box.getCenter(_w);
    const inner = new THREE.Group(); inner.add(o); o.position.set(-c.x, -c.y, -c.z);
    const outer = new THREE.Group(); outer.add(inner); outer.scale.setScalar(k);
    outer.userData.kind = kind;
    outer.traverse((m) => { if (m.isMesh && !m.userData.outline) m.castShadow = true; });
    return outer;
  }
  // blinking rim lights (bright -> bloom), one instanced mesh for every UFO
  const LIGHTS = 10;
  const lightMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
  const lights = new THREE.InstancedMesh(new THREE.SphereGeometry(0.16, 8, 6), lightMat, (ATMOS.ufos + ATMOS.spawnSlots + 1) * LIGHTS);
  lights.frustumCulled = false; lights.count = 0;
  lights.setColorAt(0, new THREE.Color(1, 1, 1)); group.add(lights);
  const lightCols = [new THREE.Color(3, 0.6, 2.4), new THREE.Color(0.6, 3, 2.6), new THREE.Color(3, 2.6, 0.6)];
  let nLights = 0;
  function rimLights(holder, radius, t, phase, scale = 1) {
    holder.updateMatrixWorld();
    for (let k = 0; k < LIGHTS; k++) {
      const a = (k / LIGHTS) * 6.283 + t * 1.5;
      _v.set(Math.cos(a) * radius, -0.05, Math.sin(a) * radius).applyMatrix4(holder.matrixWorld);
      const on = 0.5 + 0.5 * Math.sin(t * 6 + k * 1.7 + phase);
      _m.compose(_v, _q.identity(), _s.setScalar(scale * (0.6 + 0.6 * on)));
      lights.setMatrixAt(nLights, _m);
      lights.setColorAt(nLights, lightCols[(k + Math.floor(t * 2)) % 3]);
      nLights++;
    }
  }

  const ufos = [];
  for (let i = 0; i < ATMOS.ufos; i++) {
    const axis = new THREE.Vector3(hash01(i, 81) - 0.5, hash01(i, 82) - 0.5, hash01(i, 83) - 0.5).normalize();
    const holder = new THREE.Group(); group.add(holder);
    const beam = new THREE.Mesh(beamGeo(), beamMaterial(i === 1 ? '#ff7ad9' : '#7dfcff'));
    beam.frustumCulled = false; beam.visible = false; group.add(beam);
    ufos.push({
      axis, start: anyPerp(axis, new THREE.Vector3()).applyAxisAngle(axis, hash01(i, 84) * 6.283),
      alt: R + ATMOS.ufoAlt[0] + hash01(i, 85) * (ATMOS.ufoAlt[1] - ATMOS.ufoAlt[0]),
      speed: (ATMOS.ufoSpeed[0] + hash01(i, 86) * (ATMOS.ufoSpeed[1] - ATMOS.ufoSpeed[0])) * (i % 2 ? -1 : 1),
      kind: i === 1 ? 'rival' : 'ship', width: i === 1 ? 7 : 5, holder, model: null, beam,
      nextBeam: 4 + hash01(i, 87) * 8, beamT: 0, ang: 0,
    });
  }
  function placeUfo(u) {
    if (u.model) u.holder.remove(u.model);
    u.model = ufoModel(u.kind, u.width); u.holder.add(u.model);
  }
  for (const u of ufos) placeUfo(u);

  const up = new THREE.Vector3(), fwd = new THREE.Vector3(), side = new THREE.Vector3(), gnd = new THREE.Vector3();
  function orient(holder, pos, upv, yaw) {
    _q.setFromUnitVectors(Y, upv); holder.quaternion.copy(_q);
    holder.rotateY(yaw); holder.position.copy(pos);
  }
  function setBeam(beam, top, bottomUp, len, radius, a, t) {
    beam.visible = a > 0.001;
    if (!beam.visible) return;
    _q.setFromUnitVectors(Y, bottomUp);
    beam.position.copy(top).addScaledVector(bottomUp, -len);
    beam.quaternion.copy(_q);
    beam.scale.set(radius, len, radius);
    beam.material.uniforms.uA.value = a; beam.material.uniforms.uT.value = t;
  }
  function updateUfos(dt, t) {
    for (const u of ufos) {
      // slow down while searching with the beam
      const searching = u.beamT > 0;
      u.ang += dt * u.speed * (searching ? 0.25 : 1);
      up.copy(u.start).applyAxisAngle(u.axis, u.ang);
      const bob = Math.sin(t * 0.8 + u.width) * 0.6;
      gnd.copy(up).multiplyScalar(u.alt + bob);
      orient(u.holder, gnd, up, t * 0.6);
      u.holder.rotateZ(Math.sin(t * 0.7 + u.width) * 0.08);
      rimLights(u.holder, u.width * 0.42, t, u.width);
      if (searching) {
        u.beamT -= dt;
        const k = u.beamT / ATMOS.beamTime, a = Math.min(1, Math.min(k, 1 - k) * 6) * 0.55;
        setBeam(u.beam, gnd, up, u.alt + bob - R, u.width * 0.55, a, t);
        if (u.beamT <= 0) { u.beam.visible = false; u.nextBeam = ATMOS.beamEvery[0] + Math.random() * (ATMOS.beamEvery[1] - ATMOS.beamEvery[0]); }
      } else {
        u.nextBeam -= dt;
        if (u.nextBeam <= 0) u.beamT = ATMOS.beamTime;
      }
    }
  }

  // spawn beams: a small UFO drops in over the player, beams, and zooms off
  const slots = [];
  for (let i = 0; i < ATMOS.spawnSlots; i++) {
    const holder = new THREE.Group(); holder.visible = false; group.add(holder);
    const beam = new THREE.Mesh(beamGeo(), beamMaterial('#ffffff'));
    beam.frustumCulled = false; beam.visible = false; group.add(beam);
    slots.push({ holder, beam, model: null, t: -1, dur: 1, pos: new THREE.Vector3(), color: new THREE.Color(), big: false });
  }
  function freeSlot(big) {
    let best = null;
    for (const s of slots) if (s.t < 0) { best = s; break; }
    if (!best && big) best = slots[0];
    return best;
  }
  function startSlot(s, unit, color, dur, big) {
    s.t = 0; s.dur = dur; s.big = big; s.pos.copy(unit).normalize(); s.color.set(color);
    if (s.model) s.holder.remove(s.model);
    s.model = ufoModel(big ? 'rival' : 'ship', big ? 6 : 3.2); s.holder.add(s.model);
    s.holder.visible = true;
    s.beam.material.uniforms.uC.value.copy(s.color);
  }
  let camPos = new THREE.Vector3();
  /** Spawn / convert: color = team colour. Skipped when far from the camera. */
  function beam(unit, color) {
    _v.set(unit[0], unit[1], unit[2]).normalize().multiplyScalar(R);
    if (_v.distanceTo(camPos) > ATMOS.spawnRange) return;
    const s = freeSlot(false); if (!s) return;
    startSlot(s, _v, color, ATMOS.spawnBeamTime, false);
  }
  /** Mid-match supply drop: the big rival UFO comes down over the crate. */
  function drop(unit) {
    _v.set(unit[0], unit[1], unit[2]).normalize();
    const s = freeSlot(true); if (!s) return;
    startSlot(s, _v, '#ffd84a', ATMOS.dropTime, true);
  }
  /** A1 (8 Dec): the abduction UFO hovers over a race for `dur` s (+ swoop in/out) with a violet beam. */
  function abduct(unit, dur) {
    _v.set(unit[0], unit[1], unit[2]).normalize();
    const s = freeSlot(true); if (!s) return;
    startSlot(s, _v, ATMOS.abductColor, dur / 0.6, true);   // the hover part of a slot is 60% of its time
  }
  function updateSlots(dt, t) {
    for (const s of slots) {
      if (s.t < 0) continue;
      s.t += dt;
      const k = s.t / s.dur;
      if (k >= 1) { s.t = -1; s.holder.visible = false; s.beam.visible = false; continue; }
      // height: swoop in from high up (0..0.2), hover (..0.8), zoom away (..1)
      const hover = s.big ? 9 : 6.5, high = 45;
      let h;
      if (k < 0.2) { const e = 1 - k / 0.2; h = hover + (high - hover) * e * e; }
      else if (k < 0.8) h = hover + Math.sin(t * 3) * 0.15;
      else { const e = (k - 0.8) / 0.2; h = hover + (high - hover) * e * e; }
      gnd.copy(s.pos).multiplyScalar(R + groundAt(s.pos.x, s.pos.y, s.pos.z) + h);
      orient(s.holder, gnd, s.pos, t * 2.2);
      rimLights(s.holder, (s.big ? 6 : 3.2) * 0.42, t, 1, s.big ? 1.2 : 0.8);
      const a = k < 0.15 || k > 0.85 ? 0 : Math.min(1, Math.min(k - 0.15, 0.85 - k) * 8);
      setBeam(s.beam, gnd, s.pos, h, s.big ? 2.2 : 1.1, a * (s.big ? 0.9 : 0.8), t);
    }
  }

  // ---------------------------------------------------------------- update
  const sunTmp = new THREE.Vector3();
  function update(dt, t, camera, pivotUp, sunDir, weights) {
    camPos.copy(camera.position);
    const U = sky.userData.U;
    U.uUp.value.copy(pivotUp); U.uSun.value.copy(sunDir); U.uT.value = t % 10000;
    // distant bodies: lit by a fixed sun (world), so they show phases as you walk round the planet
    sunTmp.set(0.45, 0.7, 0.55).normalize();
    giant.userData.U.uSun.value.copy(sunTmp); icy.userData.U.uSun.value.copy(sunTmp);
    SURF_U.uSunW.value.copy(sunDir);
    giant.rotation.y = t * 0.01;
    moonPivot.rotation.y = t * 0.004;
    updateClouds(t);
    islands.update(t);
    { const sk = sky.userData.U, a = 1 - Math.exp(-0.4 * Math.min(dt, 0.1));
      aurA.copy(AUR.a); aurB.copy(AUR.b); if (leadCol) { aurA.lerp(leadCol, AUR.mix); aurB.lerp(leadCol, AUR.mix * 0.45); }
      sk.uAurA.value.lerp(aurA, a); sk.uAurB.value.lerp(aurB, a); sk.uAurK.value += ((leadCol ? AUR.kLead : AUR.k) - sk.uAurK.value) * a; }
    space.update(Math.min(dt, 0.1), t, camera, pivotUp);
    if (weights) for (let i = 0; i < 5; i++) pU.uW.value[i] = weights[i] || 0;
    pU.uT.value = t; pU.uDetail.value = detail;
    updateParticles(dt, t, camera, pivotUp);
    nLights = 0;
    updateUfos(dt, t);
    updateSlots(dt, t);
    lights.count = nLights;
    lights.instanceMatrix.needsUpdate = true;
    if (lights.instanceColor) lights.instanceColor.needsUpdate = true;
  }
  function resize(heightPx, fov) {   // point size: px per u at distance 1
    pU.uScale.value = heightPx / (2 * Math.tan((fov * Math.PI) / 360));
  }

  async function loadModels() {
    const loader = new GLTFLoader();
    const toToon = (root) => {
      root.traverse((o) => {
        if (!o.isMesh) return;
        const src = Array.isArray(o.material) ? o.material[0] : o.material;
        const m = toon(0xffffff, { map: src.map || null });
        if (!src.map && src.color) m.color.copy(src.color);
        o.material = m; ufoMats.push(m);
      });
      return withOutline(root);
    };
    const get = (name) => loader.loadAsync(`models/${name}.glb`).then((g) => toToon(g.scene));
    const [ship, rival, moonG] = await Promise.allSettled([get('ship'), get('rival_ship'), get('moon')]);
    if (ship.status === 'fulfilled') tpl.ship = ship.value;
    if (rival.status === 'fulfilled') tpl.rival = rival.value;
    for (const u of ufos) placeUfo(u);
    if (moonG.status === 'fulfilled') {
      const m = moonG.value, box = new THREE.Box3().setFromObject(m), sz = box.getSize(_v), c = box.getCenter(_w);
      const inner = new THREE.Group(); inner.add(m); m.position.set(-c.x, -c.y, -c.z);
      inner.scale.setScalar(32 / Math.max(sz.x, sz.y, sz.z));
      inner.traverse((o) => { if (o.material) { o.material.fog = false; } });
      inner.position.copy(moon.position);
      moonPivot.remove(moon); moonPivot.add(inner); moon = inner;
    }
  }

  return {
    group, update, beam, drop, abduct, resize, loadModels, clouds, sky,
    setDetail(d) { detail = d; space.setDetail(d); setLavaDetail(d); setSurfDetail(d); setMoodDetail(d); },
    space, islands,
    skyFocus: giant.position,   // 8 Dec: what the menu camera looks up at
    /** 8 Dec: aurora colour = this team colour (THREE.Color / hex), null = default green-violet */
    setLeader(c) { leadCol = c == null ? null : (leadCol || new THREE.Color()).set(c); },
    get busySlots() { return slots.filter((s) => s.t >= 0).length; },
  };
}
