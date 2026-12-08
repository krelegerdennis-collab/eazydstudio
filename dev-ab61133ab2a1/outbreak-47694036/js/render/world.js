// Outbreak render v2: destructible world objects (instanced per kind), debris, dust rings, ray tests.
// Written by Claude (AI), 5 Dec 2026.
//
//   const world = createWorld(scene, config);
//   world.setObjects(rows, seed);  // rows: [[x,y,z,r,h,kindIndex,hp,maxHp]] (welcome) or [{p,r,h?,kind?,hp?,maxHp?}]
//   world.hit(o, hp); world.destroy(o);
//   world.update(dt, nowS, pivotUnit, camHeight);   // once per frame (culling, shake, debris)
//   world.raycast(ox,oy,oz, dx,dy,dz, tmin, tmax, out) -> object index or -1 (out.t = distance)
//
// kindIndex = index into Object.keys(CONFIG.objects) (tree, rock, ice_crystal, mushroom, desert_plant, lava_rock,
// house, tower, farm, rival_building, then the v3 huts hut_mossling .. hut_tinies). Every kind is ONE InstancedMesh; instances are compacted to the visible ones.
import * as THREE from 'three';
import { GLTFLoader } from '../../lib/GLTFLoader.js';
import { toon, hash01 } from './planet.js';
import { beaconInfo } from '../sim.js';
import { groundAt } from '../terrain.js';

export const WORLD = {
  cullDist: 70,          // u; instances further away are not drawn
  horizonMargin: 6,      // u added to the horizon distance test
  recullMove: 0.4,       // u the pivot must move before instances are re-culled
  sink: 0.06,            // u objects sink into the ground (the surface noise is +-0.06)
  widthScale: { tree: 1.5, mushroom: 1.25, ice_crystal: 1.2, desert_plant: 1.3,
    house: 1.0, tower: 1.0, farm: 1.0, rival_building: 1.0,
    hut_mossling: 1.0, hut_frostkin: 1.0, hut_emberfolk: 1.0, hut_drifters: 1.0, hut_tinies: 1.0,
    base_mossling: 1.0, base_frostkin: 1.0, base_emberfolk: 1.0, base_drifters: 1.0, base_tinies: 1.0, bulwark: 1.0, jump_pad: 1.0, beacon: 1.0 },   // visual half-width / footprint r (default 1.1; placeholders + fit 'r')
  // GLB models keep their own aspect ratio (uniform scale). Which size leads per kind:
  //   'r' = visual half-width = widthScale * r (height follows), 'h' = visual height = h (width follows),
  //   'mix' = geometric mean of both (when the config r/h is far from the model's shape).
  fit: { tree: 'h', ice_crystal: 'h', mushroom: 'h', desert_plant: 'h', rock: 'r', lava_rock: 'r',
    house: 'r', tower: 'r', farm: 'r', rival_building: 'r',
    hut_mossling: 'r', hut_frostkin: 'r', hut_emberfolk: 'r', hut_drifters: 'r', hut_tinies: 'r' },   // v3 race huts: footprint leads
  // kinds with an older art/<kind>/v0/slim.glb fallback; newer kinds load only from models/ (else placeholder, no 404)
  artFallback: ['tree', 'rock', 'ice_crystal', 'mushroom', 'desert_plant', 'lava_rock', 'house', 'tower', 'farm', 'rival_building'],
  hitFlash: 0.12,        // s white flash after a hit
  shakeTime: 0.28,       // s wobble after a hit
  shakeAmp: 0.07,        // u
  debrisMax: 640,
  debrisPerObject: 26,   // nature; buildings get 2x
  rings: 6,
  // levendiger (Dennis 6 Dec): a living world. All visual, no sim / net change.
  sway: { tree: 0.04, mushroom: 0.03, desert_plant: 0.05 },   // wind lean at the top, share of the model height
  pickupSpin: 1.8,       // rad/s
  pickupBob: 0.12,       // u up/down
  padPulse: 0.06,        // footprint scale pulse
  beamRadius: 0.45,      // u beacon light beam
  beamHeight: 38,        // u
  bannerOffset: 1.2,     // x base r: where the banner pole stands
  alias: { pu_ufo: 'gift' },   // kind -> model file (6 Dec: the UFO crate uses models/gift.glb)
};

// debris colours per kind (two tones)
const KIND_COLORS = {
  tree: ['#3f9b4f', '#7a5236'], rock: ['#8f8a9e', '#6d6878'], ice_crystal: ['#9fe6ff', '#e6fbff'],
  mushroom: ['#e0566a', '#efe3c8'], desert_plant: ['#6fae5a', '#c9b071'], lava_rock: ['#4a3a3a', '#ff7a2e'],
  house: ['#c98d5a', '#e8dcc0'], tower: ['#9a97b0', '#5f5b78'], farm: ['#b5813e', '#d9c27a'], rival_building: ['#7b4fa0', '#3b2e4f'],
  hut_mossling: ['#4f8a3c', '#8a6a44'], hut_frostkin: ['#cfeeff', '#7fb8e0'], hut_emberfolk: ['#5a3a30', '#ff7a2e'],
  hut_drifters: ['#d9b77a', '#b0704a'], hut_tinies: ['#f5d6e6', '#9fd36c'],
  // v7 (voorstel C)
  base_mossling: ['#4f8a3c', '#8a6a44'], base_frostkin: ['#cfeeff', '#7fb8e0'], base_emberfolk: ['#5a3a30', '#ff7a2e'],
  base_drifters: ['#d9b77a', '#b0704a'], base_tinies: ['#f5d6e6', '#9fd36c'],
  bulwark: ['#8a8496', '#6a6476'], jump_pad: ['#7df9ff', '#3b3b52'],
  pu_shield: ['#5ab8ff', '#e8f6ff'], pu_rapid: ['#ffb43a', '#fff1c8'], pu_heal: ['#5fe07a', '#eaffef'], beacon: ['#f0f0ff', '#b8b4d0'],
};
const BASE_FLAG = { base_mossling: '#009E73', base_frostkin: '#56B4E9', base_emberfolk: '#D55E00', base_drifters: '#CC79A7', base_tinies: '#F0E442' };

// ---------------------------------------------------------------- placeholder geometry (unit: radius 1, height 1)
function colored(geo, color) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  if (g.attributes.uv) g.deleteAttribute('uv');
  return g;
}
function merge(parts) {
  let n = 0;
  for (const p of parts) n += p.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let o = 0;
  for (const p of parts) {
    pos.set(p.attributes.position.array, o * 3); nor.set(p.attributes.normal.array, o * 3); col.set(p.attributes.color.array, o * 3);
    o += p.attributes.position.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
const at = (geo, x, y, z, sx = 1, sy = 1, sz = 1, ry = 0) => {
  geo.scale(sx, sy, sz); if (ry) geo.rotateY(ry); geo.translate(x, y, z); return geo;
};

function placeholderGeo(kind) {
  const P = [];
  switch (kind) {
    case 'tree':
      P.push(colored(at(new THREE.CylinderGeometry(0.12, 0.16, 0.35, 6), 0, 0.175, 0), '#7a5236'));
      for (let k = 0; k < 3; k++) P.push(colored(at(new THREE.ConeGeometry(1 - k * 0.25, 0.32, 7), 0, 0.38 + k * 0.2, 0), k === 1 ? '#358a45' : '#3f9b4f'));
      break;
    case 'rock':
      P.push(colored(at(new THREE.DodecahedronGeometry(1, 0), 0, 0.42, 0, 0.95, 0.6, 0.85, 0.4), '#8f8a9e'));
      break;
    case 'lava_rock':
      P.push(colored(at(new THREE.DodecahedronGeometry(1, 0), 0, 0.45, 0, 0.95, 0.6, 0.85), '#4a3a3a'));
      P.push(colored(at(new THREE.IcosahedronGeometry(0.35, 0), 0.1, 0.85, 0.1, 1, 0.4, 1), '#ff7a2e'));
      break;
    case 'ice_crystal':
      for (let k = 0; k < 4; k++) {
        const a = k * 1.7, d = k ? 0.55 : 0, hh = k ? 0.65 : 1;
        P.push(colored(at(new THREE.OctahedronGeometry(0.38, 0), Math.cos(a) * d, hh * 0.5, Math.sin(a) * d, 1, hh / 0.76, 1), k ? '#9fe6ff' : '#c8f4ff'));
      }
      break;
    case 'mushroom':
      P.push(colored(at(new THREE.CylinderGeometry(0.22, 0.3, 0.6, 8), 0, 0.3, 0), '#efe3c8'));
      P.push(colored(at(new THREE.SphereGeometry(1, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0.55, 0, 1, 0.45, 1), '#e0566a'));
      break;
    case 'desert_plant':
      P.push(colored(at(new THREE.CylinderGeometry(0.28, 0.34, 1, 8), 0, 0.5, 0), '#6fae5a'));
      P.push(colored(at(new THREE.CylinderGeometry(0.14, 0.16, 0.4, 6), 0.45, 0.55, 0), '#6fae5a'));
      P.push(colored(at(new THREE.CylinderGeometry(0.14, 0.16, 0.3, 6), -0.42, 0.45, 0.1), '#5f9e4a'));
      break;
    case 'house':
      P.push(colored(at(new THREE.BoxGeometry(1.4, 0.6, 1.2), 0, 0.3, 0), '#e8dcc0'));
      P.push(colored(at(new THREE.ConeGeometry(1.05, 0.4, 4), 0, 0.8, 0, 1, 1, 1, Math.PI / 4), '#c0573e'));
      P.push(colored(at(new THREE.BoxGeometry(0.25, 0.35, 0.05), 0, 0.17, 0.61), '#6b4a2f'));
      break;
    case 'tower':
      P.push(colored(at(new THREE.CylinderGeometry(0.7, 0.85, 0.78, 10), 0, 0.39, 0), '#9a97b0'));
      P.push(colored(at(new THREE.CylinderGeometry(0.95, 0.95, 0.06, 10), 0, 0.8, 0), '#7a7790'));
      P.push(colored(at(new THREE.ConeGeometry(0.95, 0.17, 10), 0, 0.915, 0), '#5f5b78'));
      break;
    case 'farm':
      P.push(colored(at(new THREE.BoxGeometry(1.5, 0.55, 1.0), -0.2, 0.275, 0), '#b5813e'));
      P.push(colored(at(new THREE.CylinderGeometry(0.3, 0.3, 1, 10), 0.75, 0.5, 0.2), '#d9c27a'));
      P.push(colored(at(new THREE.BoxGeometry(1.6, 0.1, 1.1), -0.2, 0.6, 0), '#8a4b2c'));
      break;
    case 'rival_building':
      P.push(colored(at(new THREE.CylinderGeometry(0.9, 1, 0.55, 8), 0, 0.275, 0), '#3b2e4f'));
      P.push(colored(at(new THREE.SphereGeometry(0.85, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0.55, 0, 1, 0.53, 1), '#7b4fa0'));
      break;
    case 'hut_frostkin':     // placeholder until models/hut_frostkin.glb exists: igloo dome + entrance tunnel
      P.push(colored(at(new THREE.SphereGeometry(0.95, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0, 0, 1, 1.05, 1), '#dff4ff'));
      P.push(colored(at(new THREE.CylinderGeometry(0.32, 0.36, 0.5, 10, 1, false, 0, Math.PI), 0, 0, 0.85, 1, 1, 1), '#bfe4fa'));
      P.push(colored(at(new THREE.CylinderGeometry(0.98, 0.98, 0.06, 14), 0, 0.03, 0), '#7fb8e0'));
      break;
    // ---- v7 (voorstel C) placeholders until models/<kind>.glb exists ----
    case 'bulwark':          // low stone wall with a few merlons
      P.push(colored(at(new THREE.BoxGeometry(1.9, 0.78, 0.8), 0, 0.39, 0), '#8a8496'));
      for (let k = -1; k <= 1; k++) P.push(colored(at(new THREE.BoxGeometry(0.42, 0.22, 0.82), k * 0.7, 0.89, 0), '#6a6476'));
      break;
    case 'jump_pad':         // flat disc with a glowing ring and arrow
      P.push(colored(at(new THREE.CylinderGeometry(1, 1.05, 0.6, 20), 0, 0.3, 0), '#3b3b52'));
      P.push(colored(at(new THREE.CylinderGeometry(0.78, 0.78, 0.5, 20), 0, 0.6, 0), '#7df9ff'));
      P.push(colored(at(new THREE.ConeGeometry(0.35, 0.6, 3), 0, 0.95, 0, 1, 0.5, 1), '#ffffff'));
      break;
    case 'pu_shield': case 'pu_rapid': case 'pu_heal': {   // pedestal + floating gem
      const c = KIND_COLORS[kind];
      P.push(colored(at(new THREE.CylinderGeometry(0.55, 0.7, 0.18, 12), 0, 0.09, 0), '#4a4660'));
      if (kind === 'pu_heal') {
        P.push(colored(at(new THREE.BoxGeometry(0.75, 0.25, 0.25), 0, 0.62, 0), c[0]));
        P.push(colored(at(new THREE.BoxGeometry(0.25, 0.75, 0.25), 0, 0.62, 0), c[0]));
      } else if (kind === 'pu_rapid') {
        P.push(colored(at(new THREE.ConeGeometry(0.3, 0.5, 4), 0, 0.5, 0), c[0]));
        P.push(colored(at(new THREE.ConeGeometry(0.3, 0.5, 4), 0, 0.8, 0), c[0]));
      } else {
        P.push(colored(at(new THREE.OctahedronGeometry(0.4, 0), 0, 0.62, 0, 1, 0.9, 1), c[0]));
      }
      P.push(colored(at(new THREE.TorusGeometry(0.55, 0.05, 6, 20), 0, 0.62, 0, 1, 1, 1), c[1]));
      break;
    }
    case 'beacon':           // obelisk + crystal; light colours so the owner's team tint shows
      P.push(colored(at(new THREE.CylinderGeometry(1, 1.1, 0.08, 12), 0, 0.04, 0), '#b8b4d0'));
      P.push(colored(at(new THREE.CylinderGeometry(0.35, 0.6, 0.75, 6), 0, 0.455, 0), '#f0f0ff'));
      P.push(colored(at(new THREE.OctahedronGeometry(0.55, 0), 0, 0.9, 0, 1, 0.16, 1), '#ffffff'));
      break;
    default:
      if (kind.startsWith('base_')) {   // faction base: round hall, dome, door and a team banner
        const c = KIND_COLORS[kind] || ['#c98d5a', '#e8dcc0'];
        P.push(colored(at(new THREE.CylinderGeometry(0.92, 1, 0.42, 14), 0, 0.21, 0), c[1]));
        P.push(colored(at(new THREE.SphereGeometry(0.9, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0.42, 0, 1, 0.38, 1), c[0]));
        P.push(colored(at(new THREE.BoxGeometry(0.34, 0.26, 0.08), 0, 0.13, 0.96), '#3a2a1e'));
        P.push(colored(at(new THREE.CylinderGeometry(0.03, 0.03, 0.42, 6), 0, 0.97, 0), '#ddd'));
        P.push(colored(at(new THREE.BoxGeometry(0.34, 0.12, 0.02), 0.18, 1.1, 0), BASE_FLAG[kind] || '#fff'));
        break;
      }
      if (kind.startsWith('hut_')) {   // generic race hut: round wall + cone roof
        const c = KIND_COLORS[kind] || ['#c98d5a', '#e8dcc0'];
        P.push(colored(at(new THREE.CylinderGeometry(0.8, 0.85, 0.5, 10), 0, 0.25, 0), c[1]));
        P.push(colored(at(new THREE.ConeGeometry(1, 0.5, 10), 0, 0.75, 0), c[0]));
        break;
      }
      P.push(colored(at(new THREE.CylinderGeometry(1, 1, 1, 8), 0, 0.5, 0), '#888'));
  }
  return merge(P);
}

/** Normalise a GLB mesh geometry uniformly: centred on XZ, standing on y = 0, half-width 1 (height = aspect). */
function normaliseGeo(mesh) {
  mesh.updateWorldMatrix(true, false);
  const g = mesh.geometry.clone();
  g.applyMatrix4(mesh.matrixWorld);
  g.computeBoundingBox();
  const b = g.boundingBox;
  const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
  const half = Math.max(b.max.x - b.min.x, b.max.z - b.min.z) / 2 || 1, hh = (b.max.y - b.min.y) || 1;
  g.translate(-cx, -b.min.y, -cz);
  g.scale(1 / half, 1 / half, 1 / half);
  g.computeBoundingSphere();
  g.userData.aspect = hh / half;          // height / half-width of the model
  return g;
}

let gltfLoader = null;
/** Load one kind's GLB (models/<kind>.glb if listed in models/index.json, else art/<kind>/v0/slim.glb). */
async function loadKind(kind, inModels) {
  gltfLoader = gltfLoader || new GLTFLoader();
  const url = inModels ? `models/${kind}.glb` : `art/${kind}/v0/slim.glb`;
  const gltf = await gltfLoader.loadAsync(url);
  let mesh = null;
  gltf.scene.traverse((o) => { if (!mesh && o.isMesh) mesh = o; });
  if (!mesh) throw new Error('no mesh');
  const src = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  const mat = toon(0xffffff, { map: src.map || null });
  if (!src.map && src.color) mat.color.copy(src.color);
  const geo = normaliseGeo(mesh);
  return { geo, mat, aspect: geo.userData.aspect };
}

// ---------------------------------------------------------------- levendiger: shader patches
const timeU = { value: 0 };
/** Wind sway for an instanced vegetation material: the top leans, the base stays (h = model height in local units). */
function addSway(mat, amount, h) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = timeU; sh.uniforms.uSway = { value: amount }; sh.uniforms.uSwayH = { value: h };
    sh.vertexShader = 'uniform float uTime; uniform float uSway; uniform float uSwayH;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
  float swPh = dot(instanceMatrix[3].xyz, vec3(0.37, 0.71, 0.53));
#else
  float swPh = 0.0;
#endif
  float swK = clamp(position.y / uSwayH, 0.0, 1.0); swK *= swK;
  transformed.x += sin(uTime * 1.4 + swPh) * uSway * uSwayH * swK;
  transformed.z += cos(uTime * 1.1 + swPh * 1.3) * uSway * 0.7 * uSwayH * swK;`);
  };
  mat.customProgramCacheKey = () => 'twbo-sway-' + amount + '-' + h.toFixed(3);
}
/** 8 Dec (Dennis: "duidelijk alien"): hue turn (rad) + saturation per nature kind, in the fragment shader (no new art).
 *  Chains onto an existing onBeforeCompile (wind sway). Huts / bases keep their race colours. */
export const ALIEN_TINT = { tree: [-1.3, 1.15], mushroom: [-0.6, 1.1], desert_plant: [2.6, 1.1], rock: [0.9, 1.25], lava_rock: [0.4, 1.0], ice_crystal: [0.6, 1.1] };
function addAlienTint(mat, kind) {
  const t = ALIEN_TINT[kind]; if (!t) return;
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    sh.uniforms.uHueT = { value: t[0] }; sh.uniforms.uSatT = { value: t[1] };
    sh.fragmentShader = 'uniform float uHueT; uniform float uSatT;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
  { vec3 cc = diffuseColor.rgb; const mat3 toY = mat3(0.299, 0.596, 0.211, 0.587, -0.274, -0.523, 0.114, -0.322, 0.312);
    const mat3 toR = mat3(1.0, 1.0, 1.0, 0.956, -0.272, -1.106, 0.621, -0.647, 1.703);
    vec3 yiq = toY * cc; float hs = cos(uHueT), hn = sin(uHueT);
    yiq.yz = vec2(yiq.y * hs - yiq.z * hn, yiq.y * hn + yiq.z * hs) * uSatT;
    diffuseColor.rgb = max(toR * yiq, 0.0); }`);
  };
  mat.customProgramCacheKey = () => (prevKey ? prevKey.call(mat) : '') + '-alien-' + kind;
}
/** 6 Dec (Dennis: "de andere modellen ook de cartoony omlijning"): inverted-hull outline for an instanced kind.
 * Same look as the actors (js/render/actors.js OUTLINE): dark back faces pushed out along the normal; sways with the model. */
export const WORLD_OUTLINE = { on: true, width: 0.022, color: 0x1a0f2e };
function outlineMatFor(width, sway, h) {
  const m = new THREE.MeshBasicMaterial({ color: WORLD_OUTLINE.color, side: THREE.BackSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uOutline = { value: width }; sh.uniforms.uTime = timeU; sh.uniforms.uSway = { value: sway || 0 }; sh.uniforms.uSwayH = { value: h || 1 };
    sh.vertexShader = 'uniform float uOutline; uniform float uTime; uniform float uSway; uniform float uSwayH;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
  transformed += normalize(normal) * uOutline;
#ifdef USE_INSTANCING
  float swPh = dot(instanceMatrix[3].xyz, vec3(0.37, 0.71, 0.53));
#else
  float swPh = 0.0;
#endif
  float swK = clamp(position.y / uSwayH, 0.0, 1.0); swK *= swK;
  transformed.x += sin(uTime * 1.4 + swPh) * uSway * uSwayH * swK;
  transformed.z += cos(uTime * 1.1 + swPh * 1.3) * uSway * 0.7 * uSwayH * swK;`);
  };
  m.customProgramCacheKey = () => 'twbo-wol-' + (sway || 0) + '-' + (h || 1).toFixed(3);
  return m;
}

/** Base banner: pole + waving flag (aWave = 0 on the pole, 0..1 along the flag). Local units = u. */
function bannerGeo() {
  const pole = new THREE.CylinderGeometry(0.06, 0.07, 3.8, 6); pole.translate(0, 1.9, 0);
  const flag = new THREE.PlaneGeometry(1.4, 0.85, 10, 1); flag.translate(0.7, 3.3, 0);
  const parts = [[pole, 0.42], [flag, 1]], pos = [], nor = [], colA = [], wave = [];
  for (const [g0, shade] of parts) {
    const g = g0.index ? g0.toNonIndexed() : g0, P = g.attributes.position, N = g.attributes.normal;
    for (let i = 0; i < P.count; i++) {
      pos.push(P.getX(i), P.getY(i), P.getZ(i)); nor.push(N.getX(i), N.getY(i), N.getZ(i));
      colA.push(shade, shade, shade); wave.push(shade === 1 ? P.getX(i) / 1.4 : 0);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colA, 3));
  g.setAttribute('aWave', new THREE.Float32BufferAttribute(wave, 1));
  return g;
}
function bannerMat() {
  const m = toon(0xffffff, { vertexColors: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = timeU;
    sh.vertexShader = 'uniform float uTime; attribute float aWave;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
  float bnPh = dot(instanceMatrix[3].xyz, vec3(0.41, 0.67, 0.29));
#else
  float bnPh = 0.0;
#endif
  transformed.z += sin(uTime * 6.5 - aWave * 4.0 + bnPh) * 0.2 * aWave;
  transformed.y += sin(uTime * 4.3 - aWave * 3.0 + bnPh) * 0.05 * aWave;`);
  };
  m.customProgramCacheKey = () => 'twbo-banner';
  return m;
}

// ---------------------------------------------------------------- ray vs upright cylinder
/**
 * Ray o + t*d (d unit) against a cylinder standing on base point b along unit axis a, radius r, height h.
 * Returns the entry distance t (>= 0) or Infinity. Hits on the side or the top cap.
 */
export function rayCylinder(ox, oy, oz, dx, dy, dz, bx, by, bz, ax, ay, az, r, h) {
  const wx = ox - bx, wy = oy - by, wz = oz - bz;
  const wa = wx * ax + wy * ay + wz * az, da = dx * ax + dy * ay + dz * az;
  const px = wx - wa * ax, py = wy - wa * ay, pz = wz - wa * az;
  const qx = dx - da * ax, qy = dy - da * ay, qz = dz - da * az;
  const A = qx * qx + qy * qy + qz * qz, B = 2 * (px * qx + py * qy + pz * qz), C = px * px + py * py + pz * pz - r * r;
  let t1, t2;
  if (A < 1e-9) { if (C > 0) return Infinity; t1 = -Infinity; t2 = Infinity; }
  else {
    const disc = B * B - 4 * A * C;
    if (disc < 0) return Infinity;
    const s = Math.sqrt(disc);
    t1 = (-B - s) / (2 * A); t2 = (-B + s) / (2 * A);
  }
  if (t2 < 0) return Infinity;
  // side entry
  if (t1 >= 0) { const y = wa + da * t1; if (y >= 0 && y <= h) return t1; }
  // top cap (ray coming down into it)
  if (da < -1e-6) {
    const tc = (h - wa) / da;
    if (tc >= 0 && tc >= t1 && tc <= t2) return tc;
  }
  return Infinity;
}

// ---------------------------------------------------------------- world
export function createWorld(scene, config) {
  const R = config.planet.radius;
  const KINDS = Object.keys(config.objects);
  const group = new THREE.Group();
  scene.add(group);

  let n = 0, cap = 0;
  let ux, uy, uz, rr, hh, hp, maxHp, kindOf, alive, shakeT, flashT, mats, discMats, slotOf, sxOf, yaw, tcol;
  let gg, gc;   // 6 Dec terrain: foot height (lowest ground under the footprint) and ground at the centre (sim foot)
  const SPEC = KINDS.map((k) => config.objects[k] || {});   // v7: inv / flat / beacon flags per kind
  const kindLists = KINDS.map(() => []);     // kind -> object indices
  const meshes = [];                         // kind -> InstancedMesh
  const kindGeo = KINDS.map((k) => placeholderGeo(k));
  const phMat = toon(0xffffff, { vertexColors: true });
  const loaded = KINDS.map(() => null);       // {geo, mat} after GLB load

  // footprint discs (one instanced mesh)
  const discGeo = new THREE.CircleGeometry(1, 20); discGeo.rotateX(-Math.PI / 2);
  const discMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.2, depthWrite: false });
  let discs = null;

  // scratch
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), qy = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3();
  const Y = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  const pivot = new THREE.Vector3(0, 1, 0), lastCull = new THREE.Vector3(9, 9, 9);
  let dirty = true, active = 0;              // active = number of objects shaking/flashing
  // levendiger: animated kinds (pickups spin + float, pads pulse, beacon glows), beacon beam, base banners
  const ANIM_K = KINDS.map((_, k) => k).filter((k) => SPEC[k].pickup || SPEC[k].pad || SPEC[k].beacon);
  let beaconIdx = -1;
  const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 16, 1, true); beamGeo.translate(0, 0.5, 0);
  const beamMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending,
    depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const beam = new THREE.Mesh(beamGeo, beamMat); beam.visible = false; beam.renderOrder = 5; beam.frustumCulled = false;
  group.add(beam);
  const bGeo = bannerGeo(), bMat = bannerMat();
  let banners = null;
  const am4 = new THREE.Matrix4(), aq = new THREE.Quaternion(), aq2 = new THREE.Quaternion(), av = new THREE.Vector3(), as = new THREE.Vector3(), aoff = new THREE.Vector3();

  function ensure(size) {
    if (size <= cap) return;
    cap = size;
    ux = new Float32Array(cap); uy = new Float32Array(cap); uz = new Float32Array(cap);
    rr = new Float32Array(cap); hh = new Float32Array(cap); hp = new Float32Array(cap); maxHp = new Float32Array(cap);
    kindOf = new Int16Array(cap); alive = new Uint8Array(cap); shakeT = new Float32Array(cap); flashT = new Float32Array(cap);
    mats = new Float32Array(cap * 16); discMats = new Float32Array(cap * 16); slotOf = new Int32Array(cap);
    sxOf = new Float32Array(cap); yaw = new Float32Array(cap); tcol = new Float32Array(cap * 3).fill(1);
    gg = new Float32Array(cap); gc = new Float32Array(cap);
  }

  /** Outline twin of a kind's instanced mesh: shares its instance matrices, follows its count every draw. */
  function attachOutline(mesh, k) {
    if (mesh.userData.ol) { group.remove(mesh.userData.ol); mesh.userData.ol.dispose(); mesh.userData.ol = null; }
    const l = loaded[k];
    if (!WORLD_OUTLINE.on || !l || !l.geo.attributes.normal) return;     // placeholders stay without (flat code shapes)
    if (!l.geo.boundingSphere) l.geo.computeBoundingSphere();
    if (!l.olMat) l.olMat = outlineMatFor(l.geo.boundingSphere.radius * WORLD_OUTLINE.width, WORLD.sway[KINDS[k]], l.aspect);
    const ol = new THREE.InstancedMesh(l.geo, l.olMat, 1);
    ol.instanceMatrix = mesh.instanceMatrix;               // same buffer: no extra upload
    ol.count = 0; ol.frustumCulled = false; ol.name = 'outline:' + KINDS[k]; ol.userData.outline = true;
    ol.onBeforeRender = () => { ol.count = mesh.count; };
    mesh.userData.ol = ol; group.add(ol);
  }

  function buildMeshes() {
    for (const m of meshes) if (m) { if (m.userData.ol) { group.remove(m.userData.ol); m.userData.ol.dispose(); } group.remove(m); m.dispose(); }
    meshes.length = 0;
    for (let k = 0; k < KINDS.length; k++) {
      const count = Math.max(1, kindLists[k].length);
      const l = loaded[k];
      const mesh = new THREE.InstancedMesh(l ? l.geo : kindGeo[k], l ? l.mat : phMat, count);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, col.set(1, 1, 1));
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;            // instances are compacted to the visible ones each re-cull
      mesh.count = 0;
      mesh.name = 'obj:' + KINDS[k];
      mesh.castShadow = true; mesh.receiveShadow = true;   // 6 Dec look upgrade: sun shadows
      meshes.push(mesh); group.add(mesh);
      attachOutline(mesh, k);
    }
    if (discs) { group.remove(discs); discs.dispose(); }
    discs = new THREE.InstancedMesh(discGeo, discMat, Math.max(1, n));
    discs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    discs.frustumCulled = false; discs.count = 0; discs.renderOrder = 1;
    group.add(discs);
    dirty = true;
  }

  function setObjects(list, seed = 1) {
    list = list || [];
    n = list.length; ensure(n);
    for (const l of kindLists) l.length = 0;
    for (let i = 0; i < n; i++) {
      const o = list[i];
      let x, y, z, r, h, k, life, max;
      if (Array.isArray(o)) { [x, y, z, r, h, k, life, max] = o; }
      else {
        x = o.p[0]; y = o.p[1]; z = o.p[2]; r = o.r; h = o.h;
        k = typeof o.kind === 'string' ? KINDS.indexOf(o.kind) : o.kind;
        life = o.hp; max = o.maxHp;
      }
      if (!(k >= 0 && k < KINDS.length)) k = Math.floor(hash01(i, seed) * 6) % KINDS.length;   // v1 list without kind
      const spec = config.objects[KINDS[k]];
      if (!(h > 0)) h = spec ? (spec.h[0] + spec.h[1]) / 2 : r * 2;
      if (!(max > 0)) max = spec ? spec.hp : 100;
      if (life == null) life = max;
      const l = Math.hypot(x, y, z) || 1;
      ux[i] = x / l; uy[i] = y / l; uz[i] = z / l; rr[i] = r; hh[i] = h; kindOf[i] = k;
      footGround(i);
      hp[i] = life; maxHp[i] = max; alive[i] = life > 0 ? 1 : 0; shakeT[i] = 0; flashT[i] = 0;
      tcol[i * 3] = tcol[i * 3 + 1] = tcol[i * 3 + 2] = 1;
      if (SPEC[k].beacon) beaconTint(i, life);
      kindLists[k].push(i);
      yaw[i] = hash01(i, seed + 3) * Math.PI * 2;
      baseMatrix(i);
    }
    active = 0;
    beaconIdx = -1;
    for (let i = 0; i < n; i++) if (SPEC[kindOf[i]].beacon) { beaconIdx = i; break; }
    buildMeshes();
    buildBanners();
  }

  /** 6 Dec terrain: an object stands at the lowest ground under its footprint (sunk in on the uphill side, never floating). */
  function footGround(i) {
    const x = ux[i], y = uy[i], z = uz[i];
    const c = groundAt(x, y, z);
    gc[i] = c;
    let lo = c;
    tx.set(y, -x, 0); if (tx.lengthSq() < 1e-6) tx.set(0, z, -y); tx.normalize();
    ty.set(x, y, z).cross(tx);
    const k = (rr[i] * 0.85) / R;
    for (let a = 0; a < 6; a++) {
      const ca = Math.cos(a * 1.047) * k, sa = Math.sin(a * 1.047) * k;
      lo = Math.min(lo, groundAt(x + tx.x * ca + ty.x * sa, y + tx.y * ca + ty.y * sa, z + tx.z * ca + ty.z * sa));
    }
    gg[i] = lo;
  }
  /** Re-read the ground under every object (after the terrain changed). */
  function refreshGround() { for (let i = 0; i < n; i++) { footGround(i); baseMatrix(i); } buildBanners(); dirty = true; }

  /** levendiger: one waving team banner beside every faction base (instanced, one draw call). */
  function buildBanners() {
    if (banners) { group.remove(banners); banners.dispose(); banners = null; }
    const list = [];
    for (let i = 0; i < n; i++) if (KINDS[kindOf[i]].startsWith('base_')) list.push(i);
    if (!list.length) return;
    banners = new THREE.InstancedMesh(bGeo, bMat, list.length);
    banners.frustumCulled = false; banners.name = 'banners';
    list.forEach((i, j) => {
      av.set(ux[i], uy[i], uz[i]);
      aq.setFromUnitVectors(Y, av); aq2.setFromAxisAngle(Y, yaw[i] + 0.8); aq.multiply(aq2);
      aoff.set(rr[i] * WORLD.bannerOffset, 0, 0).applyQuaternion(aq);
      av.multiplyScalar(R + gg[i] - WORLD.sink).add(aoff);
      am4.compose(av, aq, as.set(1, 1, 1));
      banners.setMatrixAt(j, am4);
      banners.setColorAt(j, col.set(BASE_FLAG[KINDS[kindOf[i]]] || '#ffffff'));
    });
    banners.instanceMatrix.needsUpdate = true;
    if (banners.instanceColor) banners.instanceColor.needsUpdate = true;
    group.add(banners);
  }

  /** levendiger: per-frame motion of the few animated objects (after recompact wrote their base matrices). */
  function animateObjects(nowS) {
    for (const k of ANIM_K) {
      const mesh = meshes[k];
      if (!mesh || !mesh.count) continue;
      const arr = mesh.instanceMatrix.array, carr = mesh.instanceColor.array, sp = SPEC[k];
      for (const i of kindLists[k]) {
        const c = slotOf[i];
        if (c < 0 || !alive[i]) continue;
        let tint = 1;
        if (sp.pickup) {
          av.set(ux[i], uy[i], uz[i]);
          aq.setFromUnitVectors(Y, av); aq2.setFromAxisAngle(Y, yaw[i] + nowS * WORLD.pickupSpin); aq.multiply(aq2);
          scaleOf(i, as);
          av.multiplyScalar(R + gg[i] - WORLD.sink + WORLD.pickupBob * (1.2 + Math.sin(nowS * 2.4 + i)));
          am4.compose(av, aq, as); am4.toArray(arr, c * 16);
          tint = 1.15 + 0.3 * Math.sin(nowS * 4 + i);
        } else if (sp.pad) {
          const pq = 0.5 + 0.5 * Math.sin(nowS * 5 + i);
          av.set(ux[i], uy[i], uz[i]);
          aq.setFromUnitVectors(Y, av); aq2.setFromAxisAngle(Y, yaw[i]); aq.multiply(aq2);
          scaleOf(i, as); as.x *= 1 + WORLD.padPulse * pq; as.z *= 1 + WORLD.padPulse * pq;
          am4.compose(av.multiplyScalar(R + gg[i] - WORLD.sink), aq, as); am4.toArray(arr, c * 16);
          tint = 1.1 + 0.55 * pq;
        } else if (sp.beacon) tint = beaconInfo(hp[i]).owner >= 0 ? 1 + 0.25 * Math.sin(nowS * 3) : 1;
        carr[c * 3] = tint * tcol[i * 3]; carr[c * 3 + 1] = tint * tcol[i * 3 + 1]; carr[c * 3 + 2] = tint * tcol[i * 3 + 2];
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    }
    // beacon beam: owner's colour; while a team captures an unowned beacon, its colour fades in with the progress
    if (beaconIdx >= 0 && alive[beaconIdx]) {
      const inf = beaconInfo(hp[beaconIdx]), tc = config.teamColors || [];
      const team = inf.owner >= 0 ? inf.owner : inf.cap;
      if (team >= 0 && tc[team]) {
        const strength = inf.owner >= 0 ? 1 : 0.25 + 0.5 * inf.progress;
        beam.visible = true;
        beamMat.color.set(tc[team]);
        beamMat.opacity = (0.16 + 0.07 * Math.sin(nowS * 3.2)) * strength;
        av.set(ux[beaconIdx], uy[beaconIdx], uz[beaconIdx]);
        aq.setFromUnitVectors(Y, av);
        const r0 = WORLD.beamRadius * (1 + 0.08 * Math.sin(nowS * 5));
        beam.position.copy(av).multiplyScalar(R + gg[beaconIdx] + hh[beaconIdx] * 0.85);
        beam.quaternion.copy(aq);
        beam.scale.set(r0, WORLD.beamHeight, r0);
      } else beam.visible = false;
    } else beam.visible = false;
  }

  /** Visual scale of object i: placeholders stretch to r/h, GLB models scale uniformly (WORLD.fit). */
  function scaleOf(i, out) {
    const kind = KINDS[kindOf[i]], ws = (WORLD.widthScale[kind] || 1.1) * rr[i], l = loaded[kindOf[i]];
    if (!l) return out.set(ws, hh[i], ws);
    const byR = ws, byH = hh[i] / l.aspect, fit = WORLD.fit[kind] || 'r';
    const sc = fit === 'h' ? byH : fit === 'mix' ? Math.sqrt(byR * byH) : byR;
    return out.set(sc, sc, sc);
  }
  /** Base matrices of object i: object and footprint disc. */
  function baseMatrix(i) {
    v.set(ux[i], uy[i], uz[i]);
    q.setFromUnitVectors(Y, v);
    qy.setFromAxisAngle(Y, yaw[i]);
    q.multiply(qy);
    scaleOf(i, s); sxOf[i] = s.x;
    m4.compose(v.multiplyScalar(R + gg[i] - WORLD.sink), q, s); m4.toArray(mats, i * 16);
    v.set(ux[i], uy[i], uz[i]);
    m4.compose(v.multiplyScalar(R + gc[i] + 0.045), q, s.set(rr[i] * 1.05, 1, rr[i] * 1.05)); m4.toArray(discMats, i * 16);
  }

  const stageTint = (i) => { if (SPEC[kindOf[i]].inv) return 1; const f = hp[i] / maxHp[i]; return f > 0.66 ? 1 : f > 0.33 ? 0.78 : 0.58; };
  /** v7: the beacon takes the owner's team colour (hp carries the beacon state, sim.beaconInfo). */
  function beaconTint(i, code) {
    const inf = beaconInfo(code), tc = config.teamColors || [];
    if (inf.owner >= 0 && tc[inf.owner]) { col.set(tc[inf.owner]); tcol[i * 3] = col.r * 1.3; tcol[i * 3 + 1] = col.g * 1.3; tcol[i * 3 + 2] = col.b * 1.3; }
    else { tcol[i * 3] = tcol[i * 3 + 1] = tcol[i * 3 + 2] = 1; }
  }

  /** Re-cull + compact visible instances. Called when dirty / pivot moved / something animates. */
  function recompact(nowS) {
    const camH = Math.max(0.5, camHeight);
    const hc = Math.sqrt(2 * R * camH);
    const px = pivot.x, py = pivot.y, pz = pivot.z;
    let nd = 0;
    const dArr = discs.instanceMatrix.array;
    for (let k = 0; k < meshes.length; k++) {
      const mesh = meshes[k], list = kindLists[k], arr = mesh.instanceMatrix.array, carr = mesh.instanceColor.array;
      let c = 0;
      for (let j = 0; j < list.length; j++) {
        const i = list[j];
        slotOf[i] = -1;
        if (!alive[i]) continue;
        const lim = Math.min(WORLD.cullDist, hc + Math.sqrt(2 * R * hh[i]) + WORLD.horizonMargin + rr[i]) / R;
        if (ux[i] * px + uy[i] * py + uz[i] * pz < Math.cos(lim)) continue;
        const o = c * 16, src = i * 16;
        for (let e = 0; e < 16; e++) arr[o + e] = mats[src + e];
        let tint = stageTint(i);
        if (shakeT[i] > 0) {
          const a = WORLD.shakeAmp * (shakeT[i] / WORLD.shakeTime);
          const w = Math.sin(nowS * 55 + i) * a, w2 = Math.cos(nowS * 47 + i * 3) * a;
          // wobble along the object's local X / Z axes (columns 0 and 2, normalised by the scale)
          const sx = sxOf[i];
          arr[o + 12] += (mats[src] * w + mats[src + 8] * w2) / sx;
          arr[o + 13] += (mats[src + 1] * w + mats[src + 9] * w2) / sx;
          arr[o + 14] += (mats[src + 2] * w + mats[src + 10] * w2) / sx;
        }
        if (flashT[i] > 0) tint += 1.2 * (flashT[i] / WORLD.hitFlash);
        carr[c * 3] = tint * tcol[i * 3]; carr[c * 3 + 1] = tint * tcol[i * 3 + 1]; carr[c * 3 + 2] = tint * tcol[i * 3 + 2];
        slotOf[i] = c;
        c++;
        const d = nd * 16;
        for (let e = 0; e < 16; e++) dArr[d + e] = discMats[src + e];
        nd++;
      }
      mesh.count = c;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    }
    discs.count = nd;
    discs.instanceMatrix.needsUpdate = true;
  }

  // ---------------------------------------------------------------- debris + dust (pooled)
  const DM = WORLD.debrisMax;
  const dPos = new Float32Array(DM * 3), dVel = new Float32Array(DM * 3), dLife = new Float32Array(DM), dMax = new Float32Array(DM);
  const dSize = new Float32Array(DM), dAxis = new Float32Array(DM * 3), dSpin = new Float32Array(DM);
  let dHead = 0, dAlive = 0;
  const debris = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), toon(0xffffff), DM);
  debris.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  debris.setColorAt(0, col.set(1, 1, 1)); debris.instanceColor.setUsage(THREE.DynamicDrawUsage);
  debris.frustumCulled = false; debris.visible = false;
  for (let i = 0; i < DM; i++) { m4.makeScale(0, 0, 0); debris.setMatrixAt(i, m4); }
  group.add(debris);
  const ringGeo = new THREE.RingGeometry(0.7, 1, 36); ringGeo.rotateX(-Math.PI / 2);
  const rings = [];
  for (let i = 0; i < WORLD.rings; i++) {
    const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xd9c9a0, transparent: true, opacity: 0, depthWrite: false }));
    m.visible = false; m.renderOrder = 2; m.userData.t = 0; m.userData.r = 1;
    rings.push(m); group.add(m);
  }
  let ringHead = 0;
  const cA = new THREE.Color(), cB = new THREE.Color(), tx = new THREE.Vector3(), ty = new THREE.Vector3();

  function burst(i) {
    const kind = KINDS[kindOf[i]], cols = KIND_COLORS[kind] || ['#999', '#666'];
    cA.set(cols[0]); cB.set(cols[1]);
    const big = config.buildingKinds && config.buildingKinds.includes(kind);
    const count = WORLD.debrisPerObject * (big ? 2 : 1);
    const nx = ux[i], ny = uy[i], nz = uz[i];
    // tangent basis at the object
    tx.set(ny, -nx, 0); if (tx.lengthSq() < 1e-6) tx.set(0, nz, -ny); tx.normalize();
    ty.set(nx, ny, nz).cross(tx);
    for (let k = 0; k < count; k++) {
      const p = dHead; dHead = (dHead + 1) % DM;
      const a = hash01(i * 131 + k, 11) * Math.PI * 2, rad = hash01(i * 131 + k, 12) * rr[i] * 0.9;
      const hgt = hash01(i * 131 + k, 13) * hh[i] * 0.85;
      const ca = Math.cos(a), sa = Math.sin(a);
      const ex = tx.x * ca + ty.x * sa, ey = tx.y * ca + ty.y * sa, ez = tx.z * ca + ty.z * sa;
      const rb = R + gg[i] + hgt;
      dPos[p * 3] = nx * rb + ex * rad; dPos[p * 3 + 1] = ny * rb + ey * rad; dPos[p * 3 + 2] = nz * rb + ez * rad;
      const out = 2.5 + hash01(i * 131 + k, 14) * 4, upv = 3 + hash01(i * 131 + k, 15) * 5;
      dVel[p * 3] = ex * out + nx * upv; dVel[p * 3 + 1] = ey * out + ny * upv; dVel[p * 3 + 2] = ez * out + nz * upv;
      dMax[p] = dLife[p] = 0.9 + hash01(i * 131 + k, 16) * 0.8;
      dSize[p] = (0.12 + hash01(i * 131 + k, 17) * 0.22) * (big ? 1.5 : 1);
      dAxis[p * 3] = hash01(k, 1) - 0.5; dAxis[p * 3 + 1] = hash01(k, 2) - 0.5; dAxis[p * 3 + 2] = hash01(k, 3) - 0.5;
      dSpin[p] = 4 + hash01(k, 4) * 10;
      debris.setColorAt(p, k & 1 ? cA : cB);
    }
    dAlive = Math.min(DM, dAlive + count);
    debris.instanceColor.needsUpdate = true;
    debris.visible = true;
    // dust ring
    const ring = rings[ringHead]; ringHead = (ringHead + 1) % rings.length;
    v.set(nx, ny, nz);
    ring.quaternion.setFromUnitVectors(Y, v);
    ring.position.copy(v).multiplyScalar(R + gc[i] + 0.08);
    ring.userData.t = 0; ring.userData.r = rr[i] * (big ? 1.2 : 1);
    ring.visible = true;
  }

  const axis = new THREE.Vector3();
  function updateDebris(dt) {
    if (!debris.visible) return;
    let any = false;
    for (let p = 0; p < DM; p++) {
      if (dLife[p] <= 0) continue;
      dLife[p] -= dt;
      if (dLife[p] <= 0) { m4.makeScale(0, 0, 0); debris.setMatrixAt(p, m4); continue; }
      any = true;
      const o = p * 3;
      let x = dPos[o], y = dPos[o + 1], z = dPos[o + 2];
      const l = Math.hypot(x, y, z), gx = x / l, gy = y / l, gz = z / l;
      dVel[o] -= gx * 14 * dt; dVel[o + 1] -= gy * 14 * dt; dVel[o + 2] -= gz * 14 * dt;
      x += dVel[o] * dt; y += dVel[o + 1] * dt; z += dVel[o + 2] * dt;
      const l2 = Math.hypot(x, y, z), fl = R + groundAt(x, y, z) + dSize[p] * 0.5;
      if (l2 < fl) {        // bounce on the ground, lose speed
        const k = fl / l2; x *= k; y *= k; z *= k;
        const vn = dVel[o] * gx + dVel[o + 1] * gy + dVel[o + 2] * gz;
        if (vn < 0) { dVel[o] -= 1.35 * vn * gx; dVel[o + 1] -= 1.35 * vn * gy; dVel[o + 2] -= 1.35 * vn * gz; }
        dVel[o] *= 0.7; dVel[o + 1] *= 0.7; dVel[o + 2] *= 0.7;
      }
      dPos[o] = x; dPos[o + 1] = y; dPos[o + 2] = z;
      const life = dLife[p] / dMax[p];
      const sc = dSize[p] * Math.min(1, life * 3);
      axis.set(dAxis[o], dAxis[o + 1], dAxis[o + 2]).normalize();
      q.setFromAxisAngle(axis, (dMax[p] - dLife[p]) * dSpin[p]);
      m4.compose(v.set(x, y, z), q, s.set(sc, sc, sc));
      debris.setMatrixAt(p, m4);
    }
    debris.instanceMatrix.needsUpdate = true;
    if (!any) { debris.visible = false; dAlive = 0; }
  }
  function updateRings(dt) {
    for (const ring of rings) {
      if (!ring.visible) continue;
      ring.userData.t += dt;
      const t = ring.userData.t / 0.75;
      if (t >= 1) { ring.visible = false; continue; }
      const sc = ring.userData.r * (1 + 2.2 * (1 - (1 - t) * (1 - t)));
      ring.scale.set(sc, 1, sc);
      ring.material.opacity = 0.55 * (1 - t);
    }
  }

  // ---------------------------------------------------------------- API
  function hit(o, newHp) {
    if (!(o >= 0 && o < n)) return;
    if (newHp == null) newHp = hp[o];
    if (newHp <= 0) { destroy(o); return; }
    if (SPEC[kindOf[o]].inv) {          // v7: indestructible (beacon state / pickup back): no shake, no damage look
      if (SPEC[kindOf[o]].beacon) beaconTint(o, newHp);
      hp[o] = newHp;
      if (!alive[o]) { alive[o] = 1; if (api.onAppear) api.onAppear(o, KINDS[kindOf[o]], [ux[o], uy[o], uz[o]]); }   // 6 Dec: UFO drop
      dirty = true; return;
    }
    const lower = newHp < hp[o];
    hp[o] = newHp;
    if (!alive[o]) { alive[o] = 1; dirty = true; return; }    // restored (new round / resync)
    if (lower) { shakeT[o] = WORLD.shakeTime; flashT[o] = WORLD.hitFlash; }
    dirty = true;
  }
  function destroy(o) {
    if (!(o >= 0 && o < n) || !alive[o]) return;
    hp[o] = 0; alive[o] = 0; shakeT[o] = 0; flashT[o] = 0;
    burst(o);
    dirty = true;
  }

  let camHeight = 2;
  function update(dt, nowS, pivotUnit, camH) {
    camHeight = camH;
    pivot.copy(pivotUnit);
    // animate hit wobble / flash
    let anim = false;
    if (active || dirty) {
      active = 0;
      for (let i = 0; i < n; i++) {
        if (shakeT[i] > 0) { shakeT[i] = Math.max(0, shakeT[i] - dt); anim = true; if (shakeT[i] > 0) active++; }
        if (flashT[i] > 0) { flashT[i] = Math.max(0, flashT[i] - dt); anim = true; if (flashT[i] > 0) active++; }
      }
    }
    if (n && meshes.length && (dirty || anim || pivot.distanceToSquared(lastCull) * R * R > WORLD.recullMove * WORLD.recullMove)) {
      lastCull.copy(pivot);
      recompact(nowS);
      dirty = false;
    }
    timeU.value = nowS;
    if (n && meshes.length) animateObjects(nowS);
    updateDebris(dt);
    updateRings(dt);
  }

  /** Closest alive object hit by the ray within [tmin, tmax]; out.t receives the distance. -1 if none. */
  function raycast(ox, oy, oz, dx, dy, dz, tmin, tmax, out) {
    let best = -1, bt = tmax;
    for (let i = 0; i < n; i++) {
      if (!alive[i] || SPEC[kindOf[i]].flat) continue;   // v7: pads/pickups do not stop the aim ray
      const rb = R + gc[i], bx = ux[i] * rb, by = uy[i] * rb, bz = uz[i] * rb;   // 6 Dec: the sim's foot (ground at the centre)
      const wx = bx - ox, wy = by - oy, wz = bz - oz;
      const tc = wx * dx + wy * dy + wz * dz, ext = rr[i] + hh[i];
      if (tc < tmin - ext || tc > bt + ext) continue;
      const perp = wx * wx + wy * wy + wz * wz - tc * tc;
      if (perp > ext * ext) continue;
      const t = rayCylinder(ox, oy, oz, dx, dy, dz, bx, by, bz, ux[i], uy[i], uz[i], rr[i], hh[i]);
      if (t >= tmin && t < bt) { bt = t; best = i; }
    }
    out.t = bt;
    return best;
  }

  /** Start GLB loading for all kinds; resolves with the number of kinds that got a model. */
  async function loadModels() {
    const have = await fetch('models/index.json').then((r) => (r.ok ? r.json() : [])).catch(() => []);
    let got = 0;
    await Promise.allSettled(KINDS.map((kind, k) => { const f = WORLD.alias[kind] || kind; return (have.includes(f) || WORLD.artFallback.includes(f)
    ? loadKind(f, have.includes(f)) : Promise.reject(new Error('no model'))); }).map((pr, k) => pr.then((res) => {
      const kind = KINDS[k];
      loaded[k] = res; got++;
      if (WORLD.sway[kind]) addSway(res.mat, WORLD.sway[kind], res.aspect);
      addAlienTint(res.mat, kind);   // 8 Dec alien
      if (meshes[k]) { meshes[k].geometry = res.geo; meshes[k].material = res.mat; attachOutline(meshes[k], k); }
      for (const i of kindLists[k]) baseMatrix(i);       // switch from stretched placeholder to uniform model scale
      dirty = true;
    })));
    return got;
  }

  const api = {
    onAppear: null,          // (index, kind, unitPos) when an indestructible object comes back (pickup respawn, UFO drop)
    group, setObjects, hit, destroy, update, raycast, loadModels, refreshGround, kinds: KINDS,
    groundOf: (o) => gc[o],
    get count() { return n; },
    hpOf: (o) => hp[o], maxHpOf: (o) => maxHp[o], isAlive: (o) => !!alive[o], kindOf: (o) => KINDS[kindOf[o]],
    /** world-space base point (unit * R) */
    unitOf: (o, out) => { out[0] = ux[o]; out[1] = uy[o]; out[2] = uz[o]; return out; },
    radiusOf: (o) => rr[o], heightOf: (o) => hh[o],
    get visibleCount() { let c = 0; for (const m of meshes) c += m.count; return c; },
    get modelKinds() { return KINDS.filter((_, k) => !!loaded[k]); },
    /** Model aspect (height / half-width) per kind, null for placeholders. */
    aspects() { const o = {}; KINDS.forEach((kd, k) => { o[kd] = loaded[k] ? +loaded[k].aspect.toFixed(3) : null; }); return o; },
    /** Visual size of object o: { halfWidth, height } (u) vs. its collision r/h. */
    visualOf(o) { const t = new THREE.Vector3(); scaleOf(o, t); const l = loaded[kindOf[o]]; return { halfWidth: t.x, height: l ? t.y * l.aspect : t.y, r: rr[o], h: hh[o] }; },
    /** All materials/textures used (for shader pre-warm). */
    get debris() { return debris; }, get rings() { return rings; },
  };
  return api;
}
