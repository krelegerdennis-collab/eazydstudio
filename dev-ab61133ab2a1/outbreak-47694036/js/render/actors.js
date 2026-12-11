// Outbreak render: players (model, ring, cocoon, invuln shield) and projectiles. Written by Claude (AI), 5 Dec 2026.
import * as THREE from 'three';
import { MODELS, cloneModel, modelHeight, RIGGED, cloneRigged } from '../models.js';
import { toon, toonRamp } from './planet.js';
import { buildGunGeometries, GUN } from './weapon.js';

export const PLAYER_HEIGHT = 1.2;       // fallback visual height; the view passes CONFIG.player.height (collision height)
export const MUZZLE_HEIGHT = 0.8;       // fallback; the view uses CONFIG.player.muzzleHeight
export const MODEL_YAW = 0;             // extra yaw (rad) if the GLB models do not face +Z

/** Player look tuning. */
export const ACTOR = {
  pitchTilt: 0.45,      // share of the aim pitch the whole model leans (pivot at tiltPivot * height)
  tiltPivot: 0.45,
  hitFlash: 0.16,       // s white flash after a hit (levendiger 6 Dec: was 0.11)
  hitKnock: 0.32,       // rad the body snaps back on a hit ('au'-knikje), springs back in hitKnockTime
  hitKnockTime: 0.22,   // s
  splitTime: 0.22,      // s the cocoon splits before the clone pops out
  standTime: 0.5,       // s squash-and-stretch of the new clone
  glowTime: 0.7,        // s team-colour glow on the new clone
  swarmGlow: [0.4, 0.2, 5], // A2 swarm glow: base + amplitude * sin(t * speed) of the race colour (emissive)
  odGlow: [0.55, 0.3, 11],  // 10 Dec brainstorm 1: overdrive glow (emissive base + amp * sin(t * speed)) for its duration
  odAura: [0.32, 0.12, 1.25], // overdrive aura shell: opacity base, opacity amp, size
  rescueGlow: 0.6,      // s soft green glow after a rescue
  recoil: 0.12,         // s model kick when shooting (levendiger: was 0.09)
  recoilSquash: 0.12,   // body squash at the shot (was 0.06)
  recoilTilt: 0.12,     // rad the body rocks back on a shot
  gunKick: 0.12,        // u the gun slides back on a shot (v4; levendiger: was 0.07)
  gunKickTime: 0.12,    // s gun recoil recovery
};

/** Procedural locomotion (step 1 of 'betere animaties', lead 5 Dec): no rig needed, works for every model.
 *  Legs: the lowest part of the mesh steps (vertex shader, left/right half in opposite phase).
 *  Body: bounce, waddle, lean into the run and sideways, stretch in the air, squash on landing, breathe when idle.
 *  'Levendiger' (Dennis 6 Dec: "ik zag de animaties amper"): all amplitudes up ~1.6-2x; rigged races get part of the
 *  procedural bounce / waddle on top of their clips (rigBoost), plus an idle sway. */
export const LOCO = {
  walkSpeed: 7.0,       // u/s that counts as a full walk cycle amplitude (CONFIG.player.moveSpeed)
  strideLen: 1.5,       // u per full step cycle (left + right): procedural (unrigged) figures
  // 6 Dec "lopen i.p.v. huppelen" (Dennis): one step clock drives clip, body and footsteps; walk and run blend by speed
  strideWalk: 1.7,      // u per cycle while walking (rigged)
  strideRun: 3.2,       // u per cycle at full run (7 u/s: ~2.2 cycles/s = ~4.4 steps/s)
  runFrom: 2.5,         // u/s: run blend starts
  runTo: 5.5,           // u/s: full run
  gaitBob: [0.45, 0.6], // walk / run: share of the clip's own hip bob that is kept (smooth shape, see fixGait)
  strafeAmp: 0.65,      // leg swing left when stepping fully sideways
  backAmp: 0.75,        // leg swing left when walking backwards (shorter steps)
  backStride: 0.7,      // stride factor backwards
  rigBob: 0.03,         // u soft body bob on the step clock for rigged figures (walk: up as the legs pass, run: up in the stride)
  twist: 0.07,          // s: lower body lags the turn by yawRate * twist (rad)
  twistMax: 0.45,       // rad
  strafeSign: 1,        // flips the side-step axis if a rig's leg bones point the other way
  legH: 0.36,           // share of the height that moves as legs
  stride: 0.26,         // u foot swing (forward/back) at full amplitude (was 0.16)
  lift: 0.15,           // u foot lift (was 0.09)
  bounce: 0.04,         // u body bounce per step (was 0.1: read as hopping; 6 Dec)
  waddle: 0.06,         // rad side roll per step (was 0.13; 6 Dec)
  lean: 0.26,           // rad forward lean at walk speed (more when dashing) (was 0.16)
  leanSide: 0.17,       // rad lean into sideways movement (was 0.1)
  breathe: 0.035,       // idle chest scale (was 0.018)
  idleSway: 0.05,       // rad slow idle side-to-side sway
  air: 0.16,            // stretch while rising / falling (was 0.08)
  land: 0.3,            // squash on landing (was 0.16)
  landTime: 0.24,       // s (was 0.18)
  rigBoost: 0.35,       // share of the procedural waddle added on top of a rigged clip (6 Dec: no extra bounce)
};
const _m4 = new THREE.Matrix4();
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qd = new THREE.Quaternion(), _qI = new THREE.Quaternion(), _Y = new THREE.Vector3(0, 1, 0);

/** Adds the leg-step deformation to a material clone. `u` holds per-mesh uniforms (shared phase/amp + own matrices). */
function addWalk(mat, u) {
  mat.onBeforeCompile = (sh) => walkPatch(sh, u);
  mat.customProgramCacheKey = () => 'twbo-walk1';
}
function walkPatch(sh, u) {
  {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
uniform float uPhase; uniform float uAmp; uniform float uLegH; uniform float uHalfW; uniform float uStride; uniform float uLift;
uniform mat4 uToRoot; uniform mat4 uFromRoot;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
{ vec3 wb = (uToRoot * vec4(transformed, 1.0)).xyz;
  float legW = 1.0 - smoothstep(0.0, uLegH, wb.y); legW *= legW;
  float side = clamp(wb.x / uHalfW, -1.0, 1.0);
  float sw = sin(uPhase) * side, up = max(0.0, cos(uPhase) * side);
  vec3 off = vec3(0.0, uLift * up, uStride * sw) * (uAmp * legW);
  transformed += (uFromRoot * vec4(off, 0.0)).xyz; }`);
  }
}

// Outline (6 Dec, Dennis: models should look finished): inverted hull. A back-face copy of each character mesh,
// pushed out along its normals, drawn in a dark ink colour. Shares geometry (and skeleton for rigged models).
/** 6 Dec look upgrade: cool rim light on the figures (fresnel emissive), so they stand out from the ground. */
export const RIM = { color: [0.55, 0.62, 1.0], strength: 0.5, power: 3.0 };
const rimU = { uRimC: { value: new THREE.Color(...RIM.color) }, uRimK: { value: RIM.strength }, uRimP: { value: RIM.power } };
/** 8 Dec ambience: the rim colour + strength follow the region you are in (view.js lookFrame). */
// 10 Dec brainstorm 2: glowing cracks on the cocoon, one set per rescue used in Final Clash (3 sets, seeded).
// Each set is a few jagged ribbons lying on the lobe sphere (r 0.5), built once and shared by all actors.
function crackGeometry(seed) {
  let s = seed * 9301 + 49297;
  const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  const pos = [];
  const R = 0.53, W = 0.06;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  for (let c = 0; c < 3; c++) {
    let p = V(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize();
    let dir = V(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).cross(p).normalize();
    const n = 5 + Math.floor(rnd() * 3);
    for (let i = 0; i < n; i++) {
      dir.applyAxisAngle(p, (rnd() - 0.5) * 1.4).normalize();
      const q = p.clone().addScaledVector(dir, 0.12 + rnd() * 0.06).normalize();
      dir = dir.clone().sub(q.clone().multiplyScalar(dir.dot(q))).normalize();
      const w = W * (1 - i / (n + 1));
      const sideA = dir.clone().cross(p).normalize().multiplyScalar(w), sideB = dir.clone().cross(q).normalize().multiplyScalar(w * 0.8);
      const a0 = p.clone().multiplyScalar(R).add(sideA), a1 = p.clone().multiplyScalar(R).sub(sideA);
      const b0 = q.clone().multiplyScalar(R).add(sideB), b1 = q.clone().multiplyScalar(R).sub(sideB);
      pos.push(a0.x, a0.y, a0.z, a1.x, a1.y, a1.z, b0.x, b0.y, b0.z, a1.x, a1.y, a1.z, b1.x, b1.y, b1.z, b0.x, b0.y, b0.z);
      p = q;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

// 10 Dec brainstorm 4 (B2 clone remnant, cosmetic): a clone keeps ONE small piece of its old race, painted in the
// colour of its new race: 0 Thallans leaf, 1 Glacians crystal, 2 Pyrrhi flame, 3 Driftani scarf, 4 Tinies flower.
// Off unless config.cloneRemnant.enabled (the switch lives with the mechanics switches). y/x/z = fraction of the body height.
export const REMNANT = { size: 1.4, y: [0.88, 0.9, 0.88, 0.42, 0.88], x: [0.12, -0.1, 0.1, 0, -0.12], z: [0, 0.02, 0, 0, 0.02] };
function remnantPiece(kind, H) {
  const g = new THREE.Group(), parts = [];
  const add = (geo, x, y, z, sx, sy, sz, rx, rz) => { const m = new THREE.Mesh(geo, null); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.rotation.set(rx || 0, 0, rz || 0); g.add(m); parts.push(m); };
  const s = H / 1.4;
  if (kind === 0) {        // leaf on a short stem
    add(new THREE.CylinderGeometry(0.012 * s, 0.012 * s, 0.1 * s, 5), 0, 0.05 * s, 0, 1, 1, 1, 0, 0.3);
    add(new THREE.SphereGeometry(0.09 * s, 10, 6), 0.05 * s, 0.13 * s, 0, 1, 0.3, 0.55, 0.2, -0.7);
  } else if (kind === 1) { // ice crystal: a long octahedron with a small one beside it
    add(new THREE.OctahedronGeometry(0.07 * s), 0, 0.09 * s, 0, 1, 2, 1, 0, 0.15);
    add(new THREE.OctahedronGeometry(0.045 * s), 0.06 * s, 0.05 * s, 0, 1, 1.7, 1, 0, -0.5);
  } else if (kind === 2) { // flame: a twisted cone on a little ball
    add(new THREE.SphereGeometry(0.055 * s, 10, 8), 0, 0.04 * s, 0, 1, 1, 1);
    add(new THREE.ConeGeometry(0.05 * s, 0.17 * s, 8), 0, 0.14 * s, 0, 1, 1, 1, 0, 0.25);
  } else if (kind === 3) { // scarf: a ring round the neck with a hanging tail
    add(new THREE.TorusGeometry(0.31 * s, 0.05 * s, 6, 20), 0, 0, 0, 1, 1, 1, Math.PI / 2);
    add(new THREE.BoxGeometry(0.08 * s, 0.22 * s, 0.035 * s), 0.16 * s, -0.1 * s, 0.24 * s, 1, 1, 1, -0.2, 0.35);
  } else {                 // flower: five petals round a heart
    add(new THREE.SphereGeometry(0.035 * s, 8, 6), 0, 0.08 * s, 0, 1, 1, 1);
    for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; add(new THREE.SphereGeometry(0.04 * s, 8, 6), Math.cos(a) * 0.055 * s, 0.08 * s, Math.sin(a) * 0.055 * s, 1, 0.45, 1); }
    add(new THREE.CylinderGeometry(0.01 * s, 0.01 * s, 0.08 * s, 5), 0, 0.03 * s, 0, 1, 1, 1);
  }
  g.userData.parts = parts;
  return g;
}

export function setRim(color, k) { if (color) rimU.uRimC.value.copy(color); if (k != null) rimU.uRimK.value = k; }
function addRim(mat) {
  if (!mat.isMeshToonMaterial && !mat.isMeshStandardMaterial && !mat.isMeshLambertMaterial && !mat.isMeshPhongMaterial) return;
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(mat, sh, r);
    Object.assign(sh.uniforms, rimU);
    sh.fragmentShader = 'uniform vec3 uRimC; uniform float uRimK; uniform float uRimP;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n  totalEmissiveRadiance += uRimC * uRimK * pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), uRimP);');
  };
  mat.customProgramCacheKey = () => (prevKey ? prevKey.call(mat) : '') + '-rim';
}
export const OUTLINE = { on: true, width: 0.03,  color: 0x1a0f2e };   // width = share of the mesh's bounding radius
const outlineMat = (width, u) => {
  const m = new THREE.MeshBasicMaterial({ color: OUTLINE.color, side: THREE.BackSide });
  m.userData.uOutline = { value: width }; m.userData.w0 = width;   // c3: per-actor width (enemy silhouettes)
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uOutline = m.userData.uOutline;
    if (u) walkPatch(sh, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uOutline;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += normalize(normal) * uOutline;');
  };
  m.customProgramCacheKey = () => 'twbo-outline' + (u ? '-walk' : '');
  return m;
};
function addOutline(o, u) {
  if (!OUTLINE.on || !o.geometry || !o.geometry.attributes.normal) return;
  if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
  const w = o.geometry.boundingSphere.radius * OUTLINE.width;
  let ol;
  if (o.isSkinnedMesh) { ol = new THREE.SkinnedMesh(o.geometry, outlineMat(w, u)); ol.bind(o.skeleton, o.bindMatrix); }
  else ol = new THREE.Mesh(o.geometry, outlineMat(w, u));
  ol.name = 'outline'; ol.userData.outline = true; ol.castShadow = false; ol.receiveShadow = false;
  ol.frustumCulled = o.frustumCulled;
  if (u) ol.onBeforeRender = o.onBeforeRender;
  o.add(ol);
}


const tintCache = new Map();            // `${material.uuid}|${team}` -> tinted base material (cloned per player)

/** Team-tinted GLB model with its OWN material clones (so one player can flash without the others). */
function tintedModel(name, teamColor, team, height, mats, walk) {
  const obj = cloneModel(name);
  if (!obj) return null;
  tintAll(obj, teamColor, team, mats, walk);
  obj.scale.multiplyScalar(height / Math.max(1e-3, modelHeight(name)));
  return obj;
}

/** Rigged model (Blender skeleton + clips): own skeleton, own tinted materials, own AnimationMixer. */
const UPPER = /spine|chest|arm|head|hand|top/i;   // shoot = upper body only, so the legs keep walking
/**
 * 6 Dec gait fix: the rigged walk/run clips lift the hips with |sin| (highest when the legs are spread = a hop on every
 * footfall). Rebuilt here as a smooth curve: walking is highest when the legs pass (mid-stance), running highest in
 * the flight phase, with a smaller amplitude. Clips are shared by all clones, so this runs once per clip.
 */
const fixedClips = new WeakMap();
function fixGait(clip) {
  if (fixedClips.has(clip)) return fixedClips.get(clip);
  let out = clip;
  const mode = clip.name === 'walk' ? 0 : clip.name === 'run' ? 1 : -1;
  if (mode >= 0) {
    out = clip.clone();
    for (const tr of out.tracks) {
      if (!/hips\.position$/i.test(tr.name)) continue;
      const v = tr.values, n = tr.times.length, D = out.duration || 1;
      const b0 = [v[0], v[1], v[2]];                                   // t = 0: legs together, rest height
      let iq = 0, best = Infinity;                                     // key nearest a quarter cycle (legs spread, max |sin|)
      for (let i = 0; i < n; i++) { const d = Math.abs(tr.times[i] / D - 0.25); if (d < best) { best = d; iq = i; } }
      const dv = [v[iq * 3] - b0[0], v[iq * 3 + 1] - b0[1], v[iq * 3 + 2] - b0[2]];
      const keep = LOCO.gaitBob[mode];
      for (let i = 0; i < n; i++) {
        const ph = tr.times[i] / D * Math.PI * 2;
        const c2 = Math.cos(2 * ph);
        const sh = (mode === 0 ? 0.5 + 0.5 * c2 : 0.5 - 0.5 * c2) * keep - (mode === 0 ? 0.5 * keep : 0);   // walk: centred, run: rises at the spread
        v[i * 3] = b0[0] + dv[0] * sh; v[i * 3 + 1] = b0[1] + dv[1] * sh; v[i * 3 + 2] = b0[2] + dv[2] * sh;
      }
    }
  }
  fixedClips.set(clip, out);
  return out;
}

function riggedModel(name, teamColor, team, height, mats) {
  const r = cloneRigged(name);
  if (!r) return null;
  tintAll(r.obj, teamColor, team, mats, null);
  r.obj.scale.multiplyScalar(height / Math.max(1e-3, r.height));
  const mixer = new THREE.AnimationMixer(r.obj), act = {};
  for (const c0 of r.clips) {
    const c = fixGait(c0);
    let clip = c;
    if (c.name === 'shoot') clip = new THREE.AnimationClip('shoot_upper', c.duration, c.tracks.filter((t) => UPPER.test(t.name.split('.')[0])));
    const a = mixer.clipAction(clip);
    if (c.name === 'jump' || c.name === 'shoot' || c.name === 'hit') { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = false; }
    act[c.name] = a;
  }
  if (!act.idle || !act.walk) return null;       // contract: at least idle + walk
  // 6 Dec gait: idle / walk / run always play together; weights follow the speed, walk/run time follows the step clock
  for (const k of ['idle', 'walk', 'run']) if (act[k]) { act[k].play(); act[k].setEffectiveWeight(k === 'idle' ? 1 : 0); }
  if (act.walk) act.walk.timeScale = 0;
  if (act.run) act.run.timeScale = 0;
  const bones = {};
  r.obj.traverse((o) => { if (o.isBone && /^(hips|spine|leg_L|leg_R)$/.test(o.name)) bones[o.name] = { b: o, rest: o.quaternion.clone() }; });
  return { obj: r.obj, rig: { mixer, act, base: act.idle, bones, w: [1, 0, 0] } };
}

function tintAll(obj, teamColor, team, mats, walk) {
  const meshes = [];
  obj.traverse((o) => { if (o.isMesh && o.material && !o.userData.outline) meshes.push(o); });
  for (const o of meshes) {
    const u = walk ? { ...walk.shared, uToRoot: { value: new THREE.Matrix4() }, uFromRoot: { value: new THREE.Matrix4() } } : null;
    if (u) {   // matrices into / out of the actor root frame (y up, +Z forward, feet at 0), fresh every render
      o.onBeforeRender = () => {
        _m4.copy(walk.root.matrixWorld).invert();
        u.uToRoot.value.multiplyMatrices(_m4, o.matrixWorld);
        u.uFromRoot.value.copy(u.uToRoot.value).invert();
      };
    }
    const tint = (mat) => {
      const key = mat.uuid + '|' + team;
      let t = tintCache.get(key);
      if (!t) {
        t = mat.clone();
        if (t.color) t.color.lerp(teamColor, 0.35);
        tintCache.set(key, t);
      }
      const own = t.clone();               // same shader program, own uniforms
      if (u) addWalk(own, u);
      addRim(own);
      if (own.emissive) mats.push(own);
      return own;
    };
    o.material = Array.isArray(o.material) ? o.material.map(tint) : tint(o.material);
    o.castShadow = true;                 // 6 Dec look upgrade: figures cast sun shadows
    addOutline(o, u);
  }
}

/** Shared geometries + per-team materials. */
export function createActorKit(config) {
  const teamColors = config.teamColors.map((c) => new THREE.Color(c));
  const kit = {
    teamColors,
    height: config.player.height || PLAYER_HEIGHT,
    geo: {
      body: new THREE.CapsuleGeometry(0.38, 0.5, 4, 10),
      eye: new THREE.SphereGeometry(0.08, 8, 6),
      ring: new THREE.RingGeometry(0.55, 0.72, 32),
      lobe: new THREE.SphereGeometry(0.5, 18, 12),
      core: new THREE.SphereGeometry(0.3, 14, 10),
      shield: new THREE.SphereGeometry(0.85, 20, 14),
      cracks: [0, 1, 2].map((i) => crackGeometry(11 + i * 7)),   // 10 Dec brainstorm 2
      wing: (() => { const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.quadraticCurveTo(0.35, 0.28, 0.75, 0.12); sh.quadraticCurveTo(0.42, -0.02, 0, 0); return new THREE.ShapeGeometry(sh, 8); })(),
      guns: buildGunGeometries(config),          // v4: one low-poly gun per race (weapons[team].name)
    },
    mat: {
      body: teamColors.map((c) => toon(c)),
      ring: teamColors.map((c) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.9, depthWrite: false })),
      lobe: teamColors.map((c) => toon(c.clone().lerp(new THREE.Color(1, 1, 1), 0.25), { transparent: true, opacity: 0.7 })),
      core: teamColors.map((c) => new THREE.MeshBasicMaterial({ color: c })),
      eye: new THREE.MeshBasicMaterial({ color: 0x111122 }),
      shield: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false }),
      // 10 Dec brainstorm 1/2: overdrive aura per race (additive, opacity animated per actor: cloned on use) + crack glow
      aura: teamColors.map((c) => new THREE.MeshBasicMaterial({ color: c.clone().lerp(new THREE.Color(1, 1, 1), 0.15), transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.BackSide })),
      crack: new THREE.MeshBasicMaterial({ color: 0xfffbe0, side: THREE.DoubleSide }),
      // 10 Dec brainstorm 5 (F4 glide): two leaf-shaped glow wings per race
      wing: teamColors.map((c) => new THREE.MeshBasicMaterial({ color: c.clone().lerp(new THREE.Color(1, 1, 1), 0.35), transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })),
      crackRed: new THREE.MeshBasicMaterial({ color: 0xff2040, side: THREE.DoubleSide }),
      gun: new THREE.MeshToonMaterial({ color: 0xffffff, vertexColors: true, gradientMap: toonRamp() }),
    },
  };
  return kit;
}

/** TRELLIS gun (models/weapon_*.glb) turned into the code-gun convention: muzzle tip at the origin, barrel along -Z,
 *  length GUN_LEN. The long horizontal axis is the barrel; the end where the grip hangs lowest is the back
 *  (config.weaponFlip[team] overrides). Built once per race, cloned per player. Lead, 5 Dec 2026. */
export const GUN_LEN = 0.46;
/** Live, mutable copy of config.weaponHold (the config itself is frozen); anim-test.html?tune edits it. */
export const HOLD = [];
export function holdFor(config, t) {
  if (!HOLD.length && config.weaponHold) for (const h of config.weaponHold) HOLD.push({ ...h });
  return HOLD[t] || null;
}
const gunTemplates = new Map();
export function gunTemplate(config, team) {
  const name = config.weaponModels && config.weaponModels[team];
  if (!name || !MODELS.has(name)) return null;
  if (gunTemplates.has(name)) return gunTemplates.get(name);
  const src = cloneModel(name);
  src.updateMatrixWorld(true);
  const pts = [], v = new THREE.Vector3();
  src.traverse((o) => {
    if (!o.isMesh) return;
    const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i += 3) pts.push(v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).clone());
  });
  if (pts.length < 10) { gunTemplates.set(name, null); return null; }
  const box = new THREE.Box3().setFromPoints(pts);
  const ax = box.max.x - box.min.x >= box.max.z - box.min.z ? 'x' : 'z';
  const lo = box.min[ax], len = box.max[ax] - lo;
  const end = (a, b) => { let minY = Infinity, sy = 0, n = 0; for (const q of pts) { const t = (q[ax] - lo) / len; if (t >= a && t <= b) { minY = Math.min(minY, q.y); sy += q.y; n++; } } return { minY, cy: n ? sy / n : 0 }; };
  const A = end(0, 0.35), Bq = end(0.65, 1);
  let muzzleAtMax = A.minY < Bq.minY;                    // the grip end hangs lower: the muzzle is the other end
  if (config.weaponFlip && config.weaponFlip[team]) muzzleAtMax = !muzzleAtMax;
  const tip = end(muzzleAtMax ? 0.9 : 0, muzzleAtMax ? 1 : 0.1);
  const s = GUN_LEN / len;
  const muzzle = new THREE.Vector3(); muzzle[ax] = muzzleAtMax ? box.max[ax] : lo;
  const mid = (box.min.x + box.max.x) / 2, midz = (box.min.z + box.max.z) / 2;
  if (ax === 'x') muzzle.z = midz; else muzzle.x = mid;
  muzzle.y = tip.cy;
  // inner: move the muzzle to the origin; outer: rotate the barrel onto -Z and scale
  const inner = new THREE.Group(); inner.add(src); inner.position.copy(muzzle).multiplyScalar(-1);
  const outer = new THREE.Group(); outer.add(inner); outer.scale.setScalar(s);
  // the barrel currently runs from the muzzle towards -dir (dir = +ax if the muzzle is at max)
  const dir = new THREE.Vector3(); dir[ax] = muzzleAtMax ? 1 : -1;   // muzzle direction in model space
  outer.quaternion.setFromUnitVectors(dir, new THREE.Vector3(0, 0, 1)); // muzzle points +Z, body along -Z
  const tpl = new THREE.Group(); tpl.add(outer);
  { const ms = []; src.traverse((o) => { if (o.isMesh && !o.userData.outline) ms.push(o); }); for (const o of ms) addOutline(o, null); }   // 6 Dec: cartoon outline on the guns too
  gunTemplates.set(name, tpl);
  return tpl;
}

function placeholderBody(kit, team, mats) {
  const g = new THREE.Group();
  const own = kit.mat.body[team].clone(); mats.push(own);
  const k = kit.height / 1.26;
  const b = new THREE.Mesh(kit.geo.body, own);
  b.position.y = 0.63; g.add(b);
  for (const s of [-1, 1]) {           // eyes on +Z show the facing
    const e = new THREE.Mesh(kit.geo.eye, kit.mat.eye);
    e.position.set(0.14 * s, 0.95, 0.33); g.add(e);
  }
  g.scale.setScalar(k);
  return g;
}

const _glow = new THREE.Color();

/** One player's visual. Everything hangs under `root`, which the view orients each frame. */
// c3 (7 Dec, competitive readability): enemies get their outline in their race colour, thicker with distance,
// so they read against grass, sand and snow (also in first person). Teammates and you keep the dark ink.
export const ENEMY_OUTLINE = { on: true, near: 7, far: 30, maxWidth: 2.6, mix: 0.85 };
const _olInk = new THREE.Color(OUTLINE.color), _olCol = new THREE.Color(), _olTc = new THREE.Color();

export class PlayerVis {
  /** c3: k 0 = normal ink outline, 1 = full enemy silhouette (race colour, maxWidth x thicker). */
  setEnemyOutline(k) {
    k = Math.round(Math.max(0, Math.min(1, k)) * 20) / 20;
    const team = this.team != null ? this.team : -1;
    if (k === this._olK && team === this._olTeam && this._olModels === this.models.length) return;
    this._olK = k; this._olTeam = team; this._olModels = this.models.length;
    const tc = this.kit.teamColors[team] || _olInk;
    _olTc.copy(tc).offsetHSL(0, 0.1, 0.08);
    _olCol.copy(_olInk).lerp(_olTc, ENEMY_OUTLINE.mix * k);
    const wk = 1 + (ENEMY_OUTLINE.maxWidth - 1) * k;
    this.root.traverse((o) => {
      if (!o.userData.outline || !o.material || !o.material.userData.uOutline) return;
      o.material.color.copy(_olCol);
      o.material.userData.uOutline.value = o.material.userData.w0 * wk;
    });
  }
  constructor(kit, config) {
    this.kit = kit; this.config = config;
    const H = kit.height;
    this.root = new THREE.Group();
    this.tilt = new THREE.Group();              // leans with the aim pitch (pivot at the hips)
    this.tilt.position.y = H * ACTOR.tiltPivot;
    this.bob = new THREE.Group();               // locomotion: bounce / waddle / lean, pivot at the feet
    this.bob.position.y = -H * ACTOR.tiltPivot;
    this.tilt.add(this.bob);
    this.body = new THREE.Group();              // holds the per-team models (one visible); squash/stretch scale
    this.bob.add(this.body);
    this.walk = { root: this.root, shared: {
      uPhase: { value: 0 }, uAmp: { value: 0 }, uLegH: { value: H * LOCO.legH }, uHalfW: { value: 0.22 * H },
      uStride: { value: LOCO.stride }, uLift: { value: LOCO.lift } } };
    this.loco = { phase: 0, amp: 0, lean: 0, side: 0, prev: new Float64Array(3), has: false, lift: 0, vh: 0, landT: 0, t: Math.random() * 10, airT: 0 };
    this.stepEvt = 0;           // set by locomote: 1 = footstep, 2 = landing (view spawns dust); view clears it
    this.knockT = 0;
    this.root.add(this.tilt);
    this.models = [];                            // team -> Object3D (all teams built up front: no work on conversion)
    this.mats = [];                              // team -> own materials (for flash / glow)
    this.ring = new THREE.Mesh(kit.geo.ring, kit.mat.ring[0]);
    this.ring.rotation.x = -Math.PI / 2; this.ring.position.y = 0.05; this.ring.renderOrder = 1;
    this.root.add(this.ring);
    this.cocoon = new THREE.Group();
    this.lobeA = new THREE.Mesh(kit.geo.lobe, kit.mat.lobe[0]);
    this.lobeB = new THREE.Mesh(kit.geo.lobe, kit.mat.lobe[0]);
    this.core = new THREE.Mesh(kit.geo.core, kit.mat.core[0]);
    this.cocoon.add(this.core, this.lobeA, this.lobeB);
    this.cocoon.position.y = 0.6;
    this.cocoon.visible = false;
    this.root.add(this.cocoon);
    // 10 Dec brainstorm 2: crack sets on both lobes (view sets this.wear 0..3 and this.wearOut)
    this.cracks = [];
    for (let i = 0; i < 3; i++) for (const lobe of [this.lobeA, this.lobeB]) {
      const m = new THREE.Mesh(kit.geo.cracks[i], kit.mat.crack); m.visible = false;
      if (lobe === this.lobeB) m.rotation.set(1.1 * (i + 1), 2.3 * i, 0.7);
      lobe.add(m); this.cracks.push(m);
    }
    this.wear = 0; this.wearOut = false; this._wearShown = -1;
    // 10 Dec brainstorm 1: overdrive aura shell (view sets this.odT = s left, this.odDur)
    this.aura = new THREE.Mesh(kit.geo.shield, kit.mat.aura[0].clone());
    this.aura.position.y = 0.62; this.aura.visible = false; this.aura.renderOrder = 2;
    this.root.add(this.aura);
    this.odT = 0; this.odDur = 5;
    // 10 Dec brainstorm 5: F4 glide wings (view calls glide(); they fold away on landing)
    this.wings = new THREE.Group(); this.wings.position.set(0, H * 0.7, -0.2); this.wings.visible = false;
    this.wingL = new THREE.Mesh(kit.geo.wing, kit.mat.wing[0]); this.wingR = new THREE.Mesh(kit.geo.wing, kit.mat.wing[0]);
    this.wingR.scale.x = -1; this.wings.add(this.wingL, this.wingR); this.bob.add(this.wings);
    this.glideT = 0; this.glideAge = 0;
    // 10 Dec brainstorm 4: clone remnant (view sets this.origTeam; shown only when team != origTeam)
    this.remOn = !!(config.cloneRemnant && config.cloneRemnant.enabled);
    this.origTeam = -1; this._remKey = '';
    if (this.remOn) {
      this.remnants = [0, 1, 2, 3, 4].map((k) => { const g = remnantPiece(k, H); g.visible = false; g.scale.setScalar(REMNANT.size); this.bob.add(g); return g; });
    }
    this.shield = new THREE.Mesh(kit.geo.shield, kit.mat.shield);
    this.shield.position.y = 0.6; this.shield.visible = false;
    this.root.add(this.shield);
    // v4 gun: the group sits ON the sim muzzle point (muzzleRight to the right = local -X, muzzleForward along +Z,
    // muzzleHeight up) and pivots there with the aim pitch, so the muzzle flash / projectile start match the tip.
    const P = config.player;
    this.gun = new THREE.Group();
    this.gunBase = new THREE.Vector3(-(P.muzzleRight || 0.35), P.muzzleHeight != null ? P.muzzleHeight : 0.8, P.muzzleForward || 0.45);
    this.gun.position.copy(this.gunBase);
    const hold = new THREE.Group();                // yaw + size of the held gun around its grip (weaponHold)
    hold.rotation.y = GUN.yaw; hold.scale.setScalar(GUN.scale);
    this.gun.add(hold);
    this.hold = hold;
    this.hands = [];                                 // team -> anchor Object3D on the right arm bone (rigged races)
    this._gp = new THREE.Vector3();
    this.guns = kit.geo.guns.map((g) => { const m = new THREE.Mesh(g, kit.mat.gun); m.visible = false; hold.add(m); return m; });
    this.root.add(this.gun);
    this.gunPitch = 0; this.gunT = 0;
    this.team = -1;
    this.phase = 0;            // cocoon pulse phase (rad)
    this.p = new Float64Array(3);
    this.f = new Float64Array(3);
    this.seen = 0;             // frame counter of last update
    this.infected = false;
    this.pitch = 0;            // smoothed aim pitch (rad)
    this.flashT = 0; this.glowT = 0; this.glowDur = 1; this.glowTeam = 0; this.healT = 0;
    this.splitT = -1;          // >= 0 while the convert animation runs (s since start)
    this.recoilT = 0;
    this.lastProgress = 0;
    this.buildModels();
  }

  /** Swap the code guns for the TRELLIS guns where a model is loaded (the code gun stays as fallback). */
  buildGuns() {
    for (let t = 0; t < this.guns.length; t++) {
      const tpl = gunTemplate(this.config, t);
      if (!tpl || this.guns[t].userData.glb) continue;
      const g = tpl.clone(true); g.userData.glb = true; g.visible = this.guns[t].visible;
      this.guns[t].parent.add(g); this.guns[t].parent.remove(this.guns[t]);
      this.guns[t] = g;
    }
  }

  buildModels() {
    for (const m of this.models) if (m) this.body.remove(m);
    this.models = []; this.mats = []; this.rigs = [];
    const n = this.kit.teamColors.length;
    for (let t = 0; t < n; t++) {
      const name = this.config.teamModels[t];
      const mats = [];
      let m = null;
      if (RIGGED.has(name)) { const r = riggedModel(name, this.kit.teamColors[t], t, this.kit.height, mats); if (r) { m = r.obj; this.rigs[t] = r.rig; } }
      if (!m) { mats.length = 0; m = (MODELS.has(name) && tintedModel(name, this.kit.teamColors[t], t, this.kit.height, mats, this.walk)) || placeholderBody(this.kit, t, mats); }
      m.rotation.y = MODEL_YAW;
      m.visible = t === this.team;
      this.models[t] = m; this.mats[t] = mats;
      this.body.add(m);
    }
    this.buildGuns();
    this.buildHands();
  }

  /** Held gun from config.weaponHold[team]: at the hand (rigged) or the sim muzzle point, with size / offset / yaw / grip. */
  _placeGun() {
    const t = this.team, H = holdFor(this.config, t);
    const glb = this.guns[t] && this.guns[t].userData.glb;
    const h = glb && H ? H : { scale: 1, x: 0, y: 0, z: 0, yaw: 0, grip: 0, reach: 0 };
    const a = this.hands[t];
    if (a && glb) {
      a.position.set(0, (h.reach || 0) * a.userData.k, 0);
      a.updateWorldMatrix(true, false);
      _m4.copy(this.root.matrixWorld).invert().multiply(a.matrixWorld);
      this._gp.setFromMatrixPosition(_m4);
    } else this._gp.copy(this.gunBase);
    this.gun.position.set(this._gp.x + (h.x || 0), this._gp.y + (h.y || 0), this._gp.z + (h.z || 0));
    this.hold.scale.setScalar(GUN.scale * (h.scale || 1));
    this.hold.rotation.y = GUN.yaw + (h.yaw || 0);
    if (this.guns[t]) this.guns[t].position.z = (h.grip || 0) * GUN_LEN;   // grip at the hold origin, muzzle ahead
  }

  /** Rigged races: an anchor at the end of the arm bone on the actor's right (-X) side; the held gun follows it. */
  buildHands() {
    this.hands = [];
    this.root.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(this.root.matrixWorld).invert(), p = new THREE.Vector3(), sc = new THREE.Vector3();
    for (let t = 0; t < this.models.length; t++) {
      if (!this.rigs[t]) continue;
      let best = null, bx = Infinity;
      this.models[t].traverse((o) => {
        if (!o.isBone || !/^arm/i.test(o.name)) return;
        p.setFromMatrixPosition(o.matrixWorld).applyMatrix4(inv);
        if (p.x < bx) { bx = p.x; best = o; }        // most -X = the actor's right
      });
      if (!best) continue;
      const a = new THREE.Object3D(); best.add(a);
      best.getWorldScale(sc);
      a.userData.k = 1 / Math.max(1e-6, sc.y);       // world u -> bone units (reach)
      this.hands[t] = a;
    }
  }

  setTeam(team) {
    if (team === this.team) return;
    const old = this.mats[this.team];
    if (old) for (let i = 0; i < old.length; i++) old[i].emissive.setRGB(0, 0, 0);
    this._emissiveOn = true;                     // re-apply the current flash/glow on the new team's materials
    this.team = team;
    for (let i = 0; i < this.models.length; i++) if (this.models[i]) this.models[i].visible = i === team;
    for (let i = 0; i < this.guns.length; i++) this.guns[i].visible = i === team;
    this.ring.material = this.kit.mat.ring[team];
    this.lobeA.material = this.lobeB.material = this.kit.mat.lobe[team];
  }

  /** Rebuild the models (call after loadModels finished so GLBs replace placeholders). */
  resetModels() {
    this._olK = -1;   // c3: new outline meshes, re-apply the enemy silhouette
    const t = this.team;
    this.buildModels();
    this.team = -1;
    if (t >= 0) this.setTeam(t);
  }

  /** All models visible (for shader pre-compilation); call restoreVisibility afterwards. */
  showAllForWarmup(on) {
    for (let i = 0; i < this.models.length; i++) this.models[i].visible = on || i === this.team;
    for (let i = 0; i < this.guns.length; i++) this.guns[i].visible = on || i === this.team;
  }

  hit() { this.flashT = ACTOR.hitFlash; this.knockT = ACTOR.hitKnockTime; const r = this.rigs[this.team]; if (r && r.act.hit) r.act.hit.reset().setEffectiveWeight(1).fadeIn(0.04).play(); }

  /**
   * 6 Dec gait (Dennis: "ze huppelen meer dan lopen"): idle / walk / run blend by speed; walk and run are not played
   * on their own clock but follow L.phase, so legs, body and footsteps share one rhythm. Afterwards the leg swing is
   * turned sideways for strafing, shortened backwards, and the lower body lags a turn (upper body leads).
   */
  _rig(r, dt, air) {
    const A = r.act, L = this.loco;
    const sm = Math.min(1.4, L.amp) * LOCO.walkSpeed;                 // smoothed ground speed (u/s)
    const move = air ? 0 : Math.min(1, Math.max(0, (sm - 0.3) / 0.9));
    const run = A.run ? Math.min(1, Math.max(0, (sm - LOCO.runFrom) / (LOCO.runTo - LOCO.runFrom))) : 0;
    const want0 = 1 - move, want1 = move * (1 - run), want2 = move * run;
    const kk = 1 - Math.exp(-12 * dt);
    r.w[0] += (want0 - r.w[0]) * kk; r.w[1] += (want1 - r.w[1]) * kk; r.w[2] += (want2 - r.w[2]) * kk;
    A.idle.setEffectiveWeight(r.w[0]);
    const cyc = ((L.phase / (Math.PI * 2)) % 1 + 1) % 1;
    A.walk.setEffectiveWeight(r.w[1]); A.walk.time = cyc * A.walk.getClip().duration;
    if (A.run) { A.run.setEffectiveWeight(r.w[2]); A.run.time = cyc * A.run.getClip().duration; }
    if (air && A.jump && !this._rigAir) A.jump.reset().play();
    this._rigAir = air;
    const B = r.bones;
    for (const k in B) B[k].b.quaternion.copy(B[k].rest);             // mixer writes on top of rest (no drift)
    r.mixer.update(dt);
    // strafe / backwards: rotate each leg's swing (delta from rest) about the leg's own long axis, and shorten it
    const beta = L.beta * LOCO.strafeSign, amp = 1 - (1 - LOCO.strafeAmp) * Math.abs(Math.sin(L.beta)) - (L.back > 0 ? (1 - LOCO.backAmp) * L.back : 0);
    if (Math.abs(beta) > 0.01 || amp < 0.999) {
      _qa.setFromAxisAngle(_Y, beta); _qb.copy(_qa).invert();
      for (const k of ['leg_L', 'leg_R']) {
        const e = B[k]; if (!e) continue;
        _qd.copy(e.rest).invert().multiply(e.b.quaternion);            // delta in the leg's frame
        _qd.premultiply(_qa).multiply(_qb);                              // swing axis turned by beta
        _qd.slerp(_qI, 1 - amp);                                         // shorter steps
        e.b.quaternion.copy(e.rest).multiply(_qd);
      }
    }
    // turning: hips (lower body) lag, spine turns back so the upper body keeps facing the aim
    if (Math.abs(L.twist) > 0.005) {
      if (B.hips) B.hips.b.quaternion.multiply(_qa.setFromAxisAngle(_Y, -L.twist));
      if (B.spine) B.spine.b.quaternion.multiply(_qa.setFromAxisAngle(_Y, L.twist));
    }
  }

  /**
   * Locomotion from the actor's own motion (call after p / f are set). p: unit position, f: unit facing,
   * R: planet radius, lift: height above the ground. Teleports (respawn) reset the history.
   */
  locomote(dt, R, lift) {
    const L = this.loco, p = this.p, f = this.f, S = this.walk.shared;
    if (dt <= 0) return;
    let vz = 0, vx = 0;
    if (L.has) {
      const dx = (p[0] - L.prev[0]) * R, dy = (p[1] - L.prev[1]) * R, dz = (p[2] - L.prev[2]) * R;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < 9) {                                   // < 3 u per frame: real motion, not a teleport
        // up x f = sideways (+X of the actor frame = its left)
        const sx = p[1] * f[2] - p[2] * f[1], sy = p[2] * f[0] - p[0] * f[2], sz = p[0] * f[1] - p[1] * f[0];
        vz = (dx * f[0] + dy * f[1] + dz * f[2]) / dt;
        vx = (dx * sx + dy * sy + dz * sz) / dt;
      }
    }
    L.prev[0] = p[0]; L.prev[1] = p[1]; L.prev[2] = p[2]; L.has = true;
    const k = (r) => 1 - Math.exp(-r * dt);
    // 7 Dec: measured per-frame velocity is noisy (30 Hz prediction / 20 Hz snapshots vs 60-144 Hz frames): low-pass it,
    // so the step clock, walk/run blend and strafe angle do not stutter
    L.vz = (L.vz || 0) + (vz - (L.vz || 0)) * k(14); L.vx = (L.vx || 0) + (vx - (L.vx || 0)) * k(14);
    vz = L.vz; vx = L.vx;
    const air = lift > 0.05;
    const speed = Math.hypot(vx, vz);
    const target = this.infected || air ? 0 : Math.min(1.4, speed / LOCO.walkSpeed);
    L.amp += (target - L.amp) * k(10);
    const dir = vz < -0.5 ? -1 : 1;                                    // walking backwards: legs cycle the other way
    const ph0 = L.phase, rigged = !!this.rigs[this.team];
    // 6 Dec gait: one step clock. Rigged: stride per cycle grows from walk to run, shorter backwards.
    let stride = LOCO.strideLen;
    if (rigged) {
      const sm = Math.min(1.4, L.amp) * LOCO.walkSpeed, run = Math.min(1, Math.max(0, (sm - LOCO.runFrom) / (LOCO.runTo - LOCO.runFrom)));
      stride = (LOCO.strideWalk + (LOCO.strideRun - LOCO.strideWalk) * run) * (dir < 0 ? LOCO.backStride : 1);
      L.run = run;
    }
    if (!air) L.phase += dir * dt * Math.min(speed, LOCO.walkSpeed * 2.2) / stride * Math.PI * 2;
    // footstep = a foot plants: legs fully spread (rigged clip: |sin| = 1, i.e. phase crosses pi/2 + k*pi)
    const off = rigged ? Math.PI * 0.5 : 0;
    if (!air && L.amp > 0.25 && Math.floor((ph0 - off) / Math.PI) !== Math.floor((L.phase - off) / Math.PI)) this.stepEvt = 1;
    else if (air || L.amp < 0.25) { const tgt = rigged ? 0 : Math.PI * 0.5, m = ((L.phase % Math.PI) + Math.PI) % Math.PI; L.phase += ((tgt === 0 && m > Math.PI * 0.5 ? Math.PI : tgt) - m) * k(8); }   // legs settle together (rigged) / mid-step
    // strafe angle (0 = straight ahead / back, +-pi/2 = fully sideways) and backwards share, smoothed
    const bt = speed > 0.6 && !air ? Math.atan2(vx, Math.abs(vz)) : 0;
    L.beta = (L.beta || 0) + (bt - (L.beta || 0)) * k(10);
    L.back = (L.back || 0) + ((dir < 0 && speed > 0.6 ? 1 : 0) - (L.back || 0)) * k(8);
    // turn rate (rad/s) around the up axis -> lower body lag
    if (L.pf) {
      const cx = L.pf[1] * f[2] - L.pf[2] * f[1], cy = L.pf[2] * f[0] - L.pf[0] * f[2], cz = L.pf[0] * f[1] - L.pf[1] * f[0];
      const s = cx * p[0] + cy * p[1] + cz * p[2], c = L.pf[0] * f[0] + L.pf[1] * f[1] + L.pf[2] * f[2];
      const rate = Math.atan2(s, c) / dt, tw = Math.max(-LOCO.twistMax, Math.min(LOCO.twistMax, rate * LOCO.twist));
      L.twist = (L.twist || 0) + (tw - (L.twist || 0)) * k(9);
    } else { L.pf = new Float64Array(3); L.twist = 0; }
    L.pf[0] = f[0]; L.pf[1] = f[1]; L.pf[2] = f[2];
    S.uPhase.value = L.phase;
    S.uAmp.value = Math.min(1, L.amp);
    // body
    L.vh = (lift - L.lift) / dt; L.lift = lift;
    if (air) L.airT += dt;
    if (!air && this._wasAir) {   // 6 Dec gamefeel: a long fall squashes harder (0.6x hop .. 1.4x big drop)
      L.landT = LOCO.landTime; L.landK = 0.6 + Math.min(0.8, L.airT * 0.6); this.landAir = L.airT;
      if (L.airT > 0.2) this.stepEvt = 2;
    }
    if (!air) L.airT = 0;
    this._wasAir = air;
    if (L.landT > 0) L.landT = Math.max(0, L.landT - dt);
    L.lean += (Math.max(-0.6, Math.min(1.6, vz / LOCO.walkSpeed)) * LOCO.lean - L.lean) * k(8);
    L.side += (Math.max(-1, Math.min(1, vx / LOCO.walkSpeed)) * LOCO.leanSide - L.side) * k(8);
    L.t += dt;
    const rig = this.rigs[this.team];
    if (rig) this._rig(rig, dt, air);
    const a0 = Math.min(1, L.amp), a = rig ? a0 * LOCO.rigBoost : a0, st = Math.sin(L.phase);   // rigged: clip + part of the procedural motion
    if (this.knockT > 0) this.knockT = Math.max(0, this.knockT - dt);
    const kq = this.knockT / ACTOR.hitKnockTime, knock = ACTOR.hitKnock * Math.sin(kq * Math.PI) * kq;   // snap back, ease forward
    const rq = this.recoilT / ACTOR.recoil, rock = ACTOR.recoilTilt * rq * rq;
    const idle = (1 - a0) * LOCO.idleSway * Math.sin(L.t * 1.3);
    // 6 Dec: smooth bob, highest when the legs pass (no hard bounce at the footfall); rigged clips carry their own bob
    this.bob.position.y = -this.kit.height * ACTOR.tiltPivot + (rig ? LOCO.rigBob * a0 * (0.5 + 0.5 * Math.cos(2 * L.phase) * (1 - 2 * (L.run || 0))) : LOCO.bounce * a * (0.5 + 0.5 * Math.cos(2 * L.phase)));
    this.bob.rotation.set((rig ? L.lean * 0.8 : L.lean) - knock - rock, idle * 0.6, LOCO.waddle * a * st - L.side + idle);
    let sy = 1 + LOCO.breathe * (1 - a0) * Math.sin(L.t * 2.6);
    if (air) sy *= 1 + LOCO.air * Math.max(-1, Math.min(1, L.vh / 6));
    if (L.landT > 0) { const q = L.landT / LOCO.landTime; sy *= 1 - LOCO.land * (L.landK || 1) * Math.sin(q * Math.PI); }
    this.bob.scale.set(1 / Math.sqrt(sy), sy, 1 / Math.sqrt(sy));
  }
  shot() {
    this.recoilT = ACTOR.recoil; this.gunT = ACTOR.gunKickTime;
    const r = this.rigs[this.team];   // fast guns re-fire before the clip ends: restart only after half of it
    if (r && r.act.shoot && (!r.act.shoot.isRunning() || r.act.shoot.time > r.act.shoot.getClip().duration * 0.5)) r.act.shoot.reset().play();
  }
  /** Cell division: the cocoon splits, then the clone stands up glowing in its new team colour. */
  /** 10 Dec brainstorm 5: F4 glide started. */
  glide() { this.glideT = 4; this.glideAge = 0; }
  convert(toTeam) { this.splitT = 0; this.glowTeam = toTeam; this.glowT = this.glowDur = ACTOR.glowTime; }
  rescued() { this.splitT = -1; this.healT = ACTOR.rescueGlow; }
  /** True during the first phase of the convert animation (cocoon still visible, splitting). */
  get splitting() { return this.splitT >= 0 && this.splitT < ACTOR.splitTime; }

  /**
   * Per-frame look. progress: 0..1 of the infection countdown; killerTeam: colour that fills the cocoon (or -1).
   * pitch: aim pitch (rad, + = up). Returns true the frame the cocoon pops (view spawns the particles).
   */
  animate(dt, nowS, infected, progress, killerTeam, invuln, pitch = 0) {
    let popped = false;
    if (this.splitT >= 0) {
      const was = this.splitT;
      this.splitT += dt;
      if (was < ACTOR.splitTime && this.splitT >= ACTOR.splitTime) popped = true;
      if (this.splitT > ACTOR.splitTime + ACTOR.standTime) this.splitT = -1;
    }
    const splitting = this.splitting;
    const showCocoon = infected || splitting;
    this.infected = infected;
    this.body.visible = !showCocoon;
    this.cocoon.visible = showCocoon;
    if (infected) this.lastProgress = Math.min(1, Math.max(0, progress));
    if (showCocoon) {
      const q = infected ? this.lastProgress : 1;
      this.phase += dt * Math.PI * 2 * (1.5 + 6 * q * q);       // pulses faster and faster
      const pulse = Math.sin(this.phase);
      let split = 0.08 + 0.32 * q;                                // lobes drift apart like a dividing cell
      let s = 1 + 0.07 * pulse, pinch = 1;
      if (splitting) {                                            // final division: lobes pull apart and swell
        const k = this.splitT / ACTOR.splitTime;
        split = 0.4 + 0.75 * k * k; s = 1 + 0.25 * k; pinch = 1 - 0.6 * k;
      }
      this.lobeA.position.set(-split * 0.5, 0, 0);
      this.lobeB.position.set(split * 0.5, 0, 0);
      this.lobeA.scale.set(s * (1 - 0.15 * q), s * (1 + 0.1 * pulse), s);
      this.lobeB.scale.set(s * (1 - 0.15 * q), s * (1 - 0.1 * pulse), s);
      this.core.material = this.kit.mat.core[splitting ? this.glowTeam : killerTeam >= 0 ? killerTeam : Math.max(0, this.team)];
      this.core.scale.setScalar((0.25 + 1.1 * q) * pinch);
      this.cocoon.scale.set(1, 0.9 + 0.08 * pulse, 1);
      const wk = (this.wearOut ? 8 : 0) + Math.min(3, this.wear | 0);
      if (wk !== this._wearShown) {
        this._wearShown = wk;
        for (let i = 0; i < this.cracks.length; i++) { const m = this.cracks[i]; m.visible = (i >> 1) < (wk & 7); m.material = this.wearOut ? this.kit.mat.crackRed : this.kit.mat.crack; }
      }
    } else this.phase = 0;
    this.shield.visible = invuln && !showCocoon;
    if (this.shield.visible) this.shield.scale.setScalar(1 + 0.04 * Math.sin(nowS * 9));

    // body: squash-and-stretch after the split, recoil kick, lean with the aim pitch
    let sy = 1;
    if (this.splitT >= ACTOR.splitTime) {
      const k = (this.splitT - ACTOR.splitTime) / ACTOR.standTime;     // 0 -> 1
      // 0.25 -> 1.28 (stretch) -> 0.88 (squash) -> 1, damped
      sy = k < 0.35 ? 0.25 + (1.28 - 0.25) * (k / 0.35) : 1 + 0.28 * Math.cos((k - 0.35) / 0.65 * Math.PI * 1.5) * (1 - k) / 0.65;
    }
    if (this.recoilT > 0) { this.recoilT = Math.max(0, this.recoilT - dt); sy *= 1 - ACTOR.recoilSquash * this.recoilT / ACTOR.recoil; }
    const sxz = 1 / Math.sqrt(Math.max(0.2, sy));
    this.body.scale.set(sxz, sy, sxz);
    this.pitch += (pitch - this.pitch) * (1 - Math.exp(-12 * dt));
    this.tilt.rotation.x = -this.pitch * ACTOR.pitchTilt;
    // gun: full aim pitch (pivot at the muzzle tip), short slide back on a shot; hidden in the cocoon
    this.gun.visible = !showCocoon;
    this.gunPitch += (pitch - this.gunPitch) * (1 - Math.exp(-25 * dt));
    this.gun.rotation.x = -this.gunPitch;
    if (this.gunT > 0) this.gunT = Math.max(0, this.gunT - dt);
    const gk = this.gunT / ACTOR.gunKickTime;
    this._placeGun();
    this.gun.position.z -= ACTOR.gunKick * gk * gk;

    // flash (white) + glow (team colour after a split, mint after a rescue) via the model's own emissive
    if (this.flashT > 0) this.flashT = Math.max(0, this.flashT - dt);
    if (this.glowT > 0 && !splitting) this.glowT = Math.max(0, this.glowT - dt);
    if (this.healT > 0) this.healT = Math.max(0, this.healT - dt);
    const fw = this.flashT / ACTOR.hitFlash, gw = this.glowT / this.glowDur, hw = this.healT / ACTOR.rescueGlow;
    // A2 (8 Dec): swarm members pulse in their own race colour (view sets this.swarm)
    let sw = this.swarm && !infected ? ACTOR.swarmGlow[0] + ACTOR.swarmGlow[1] * Math.sin(nowS * ACTOR.swarmGlow[2]) : 0;
    // 10 Dec brainstorm 1: overdrive: strong pulsing race-colour glow + an additive aura shell, fading in the last 0.6 s
    if (this.odT > 0) this.odT = Math.max(0, this.odT - dt);
    const odOn = this.odT > 0 && !infected && !splitting;
    if (odOn) {
      const fade = Math.min(1, this.odT / 0.6, (this.odDur - this.odT) / 0.15 + 0.2);
      sw = Math.max(sw, (ACTOR.odGlow[0] + ACTOR.odGlow[1] * Math.sin(nowS * ACTOR.odGlow[2])) * fade);
      const am = this.aura.material;
      if (am.color !== this.kit.mat.aura[Math.max(0, this.team)].color) am.color.copy(this.kit.mat.aura[Math.max(0, this.team)].color);
      am.opacity = (ACTOR.odAura[0] + ACTOR.odAura[1] * Math.sin(nowS * 7)) * fade;
      this.aura.scale.setScalar(ACTOR.odAura[2] * (1 + 0.05 * Math.sin(nowS * 13)));
    }
    this.aura.visible = odOn;
    // 10 Dec brainstorm 5: glide wings: unfold, flap slowly, fold away when landed (or after 4 s)
    if (this.glideT > 0) {
      this.glideAge += dt;
      const landed = this.glideAge > 0.25 && this.loco.lift < 0.05;
      this.glideT = landed ? Math.min(this.glideT, 0.2) : this.glideT;
      this.glideT = Math.max(0, this.glideT - dt);
      const open = Math.min(1, this.glideAge / 0.18, this.glideT / 0.2);
      const flap = 0.25 + 0.18 * Math.sin(nowS * 6);
      this.wingL.rotation.set(0, 0, flap); this.wingR.rotation.set(0, 0, -flap);
      this.wings.scale.setScalar(Math.max(0.01, open) * 1.6);
      this.wingL.material = this.wingR.material = this.kit.mat.wing[Math.max(0, this.team)];
    }
    this.wings.visible = this.glideT > 0 && !showCocoon;
    if (this.remOn) {   // 10 Dec brainstorm 4
      const o = this.origTeam, show = o >= 0 && o < 5 && this.team >= 0 && o !== this.team && !showCocoon;
      const key = show ? o + ':' + this.team : '';
      if (key !== this._remKey) {
        this._remKey = key;
        for (let k = 0; k < this.remnants.length; k++) this.remnants[k].visible = show && k === o;
        if (show) {
          const g = this.remnants[o], H = this.kit.height, mat = this.kit.mat.body[this.team];
          for (const m of g.userData.parts) m.material = mat;
          g.position.set(REMNANT.x[o] * H, REMNANT.y[o] * H, REMNANT.z[o] * H);
        }
      }
    }
    if (fw > 0 || gw > 0 || hw > 0 || sw > 0 || this._emissiveOn) {
      const tc = this.kit.teamColors[this.glowTeam] || this.kit.teamColors[0];
      const ts = this.kit.teamColors[this.team] || this.kit.teamColors[0];
      _glow.setRGB(
        Math.min(1, fw * 0.9 + tc.r * gw * 0.8 + 0.35 * hw + ts.r * sw),
        Math.min(1, fw * 0.9 + tc.g * gw * 0.8 + 0.6 * hw + ts.g * sw),
        Math.min(1, fw * 0.9 + tc.b * gw * 0.8 + 0.45 * hw + ts.b * sw));
      const mats = this.mats[this.team] || [];
      for (let i = 0; i < mats.length; i++) mats[i].emissive.copy(_glow);
      this._emissiveOn = fw > 0 || gw > 0 || hw > 0 || sw > 0;
    }
    return popped;
  }
}

/**
 * All projectiles as bright tracers: a white-hot core + an additive team-coloured glow, two InstancedMeshes (2 draw calls).
 * The head of the tracer sits at the projectile position, the tail streams back along -dir.
 */
export const TRACER = { length: 1.5, coreRadius: 0.06, glowRadius: 0.27 };   // 9 Dec S1: glow 0.2 -> 0.27 (glowing tracer)
/**
 * v5 (blok H) projectile look per weapon (index = team = race weapon, CONFIG.weapons[team]):
 * len = max tail length (u), width = radius factor, core/glow = colours (null = team colour), flash = muzzle flash size,
 * sparks = muzzle sparks, splash = 'spores' for the lobber's splash cloud.
 */
export const PROJ_STYLE = [
  // 6 Dec "echte elementen" (Dennis: "Kogels aanpakken, echte elementen"): shape = the element head (createProjectiles),
  // tail = show the thin streak, ball = bright round core, glowK = glow size factor, trail = trail bits per second (view.js)
  { name: 'Spore Lobber', len: 0.42, width: 2.4, core: '#eaffc8', glow: '#7ddc4a', flash: 1.15, sparks: 2, splash: 'spores',
    shape: 'spore', tail: false, ball: false, glowK: 0.42, trail: 22 },                                  // bumpy spore ball that wobbles
  { name: 'Frost Rifle', len: 2.6, width: 0.9, core: '#ffffff', glow: '#9fe0ff', flash: 1.5, sparks: 4,
    shape: 'ice', tail: true, ball: false, glowK: 0.8, trail: 45 },                                       // crystal icicle + frost streak
  { name: 'Ember Burst', len: 0.85, width: 1.15, core: '#fff1c4', glow: '#ff7a1a', flash: 0.75, sparks: 2,
    shape: 'fire', tail: false, ball: true, glowK: 1.25, trail: 32 },                                     // flickering fireball
  { name: 'Dune Scatter', len: 0.32, width: 0.55, core: '#fff6dc', glow: '#e2bf7c', flash: 1.4, sparks: 5,
    shape: 'grain', tail: true, ball: false, glowK: 0.6, trail: 9 },                                      // tumbling sand + scrap bits
  { name: 'Petal Buzzer', len: 0.9, width: 0.6, core: '#fff0f7', glow: '#ff9fcf', flash: 0.5, sparks: 1,
    shape: 'petal', tail: false, ball: false, glowK: 0.55, trail: 7 },                                    // fluttering petals
];
export const projStyle = (team) => PROJ_STYLE[team] || PROJ_STYLE[0];
export function createProjectiles(kit, max = 200) {
  const coreGeo = new THREE.CylinderGeometry(TRACER.coreRadius * 0.5, TRACER.coreRadius, TRACER.length, 6, 1);
  coreGeo.rotateX(Math.PI / 2); coreGeo.translate(0, 0, -TRACER.length / 2);          // head at z = 0, tail at -length
  const head = new THREE.SphereGeometry(TRACER.coreRadius * 1.6, 8, 6);
  const glowGeo = new THREE.SphereGeometry(TRACER.glowRadius, 10, 6);
  glowGeo.scale(1, 1, TRACER.length / TRACER.glowRadius / 2.2); glowGeo.translate(0, 0, -TRACER.length * 0.35);
  const coreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.2, 2.2), toneMapped: false, fog: false });   // >1: bloom glow (6 Dec)
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending,
    depthWrite: false, toneMapped: false, fog: false });
  // v5: tail (scaled by the tracer length) and head (always round) are separate instanced meshes (+1 draw call),
  // so a short spore ball or sand grain keeps a round head
  const core = new THREE.InstancedMesh(coreGeo, coreMat, max);
  const ball = new THREE.InstancedMesh(head, coreMat, max);
  const glow = new THREE.InstancedMesh(glowGeo, glowMat, max);
  const W = new THREE.Color(1, 1, 1);
  const coreCol = kit.teamColors.map((c, t) => (projStyle(t).core ? new THREE.Color(projStyle(t).core) : c.clone().lerp(W, 0.6)));
  const glowCol = kit.teamColors.map((c, t) => (projStyle(t).glow ? new THREE.Color(projStyle(t).glow).lerp(c, 0.25) : c.clone().lerp(W, 0.15)));
  const widths = kit.teamColors.map((c, t) => projStyle(t).width || 1);
  for (const m of [core, ball, glow]) {
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false; m.count = 0;
    for (let i = 0; i < max; i++) m.setColorAt(i, coreCol[0]);
    m.instanceColor.setUsage(THREE.DynamicDrawUsage);
  }
  glow.renderOrder = 3;
  const mesh = new THREE.Group(); mesh.add(core, ball, glow); mesh.name = 'projectiles';
  // 6 Dec "echte elementen": one instanced head mesh per element (+5 draw calls), all made in code
  const heads = { spore: null, ice: null, fire: null, grain: null, petal: null };
  {
    const sporeGeo = new THREE.IcosahedronGeometry(0.17, 1), pa = sporeGeo.attributes.position;
    for (let i = 0; i < pa.count; i++) {                                          // bumps: deterministic per vertex direction
      const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i), l = Math.hypot(x, y, z);
      const k = 1 + 0.2 * Math.sin(x * 41 + y * 17) * Math.cos(z * 29 - x * 11);
      pa.setXYZ(i, x / l * 0.17 * k, y / l * 0.17 * k, z / l * 0.17 * k);
    }
    sporeGeo.computeVertexNormals();
    const iceGeo = new THREE.OctahedronGeometry(0.085, 0); iceGeo.scale(1, 1, 5); iceGeo.translate(0, 0, -0.2);   // long pointed crystal
    const fireGeo = new THREE.SphereGeometry(0.19, 12, 8); fireGeo.scale(1, 1, 2.1); fireGeo.translate(0, 0, -0.16); // flame teardrop
    const grainGeo = new THREE.DodecahedronGeometry(0.065, 0);
    const petalGeo = new THREE.SphereGeometry(0.1, 10, 6); petalGeo.scale(0.6, 0.14, 1.15);                       // flat petal
    const add = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending,
      depthWrite: false, toneMapped: false, fog: false });
    const make = (geo, mat, order = 0) => {
      const m = new THREE.InstancedMesh(geo, mat, max);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.frustumCulled = false; m.count = 0; m.renderOrder = order;
      for (let i = 0; i < max; i++) m.setColorAt(i, W);
      m.instanceColor.setUsage(THREE.DynamicDrawUsage); mesh.add(m); return m;
    };
    heads.spore = make(sporeGeo, toon(0xffffff, { emissive: new THREE.Color('#1f4a12') }));
    heads.ice = make(iceGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(1.7, 1.7, 1.7), toneMapped: false, fog: false }));
    heads.fire = make(fireGeo, add, 3);
    heads.grain = make(grainGeo, toon(0xffffff, { emissive: new THREE.Color('#3a2c18') }));
    heads.petal = make(petalGeo, toon(0xffffff, { emissive: new THREE.Color('#4a1f34') }));
  }
  const HEAD_COL = { spore: [new THREE.Color('#9be35a'), new THREE.Color('#c6f27a')], ice: [new THREE.Color('#d8f4ff'), new THREE.Color('#bfe8ff')],
    fire: [new THREE.Color('#ff7a1f'), new THREE.Color('#ff9a2a')], grain: [new THREE.Color('#e2c48a'), new THREE.Color('#9aa3ad')],
    petal: [new THREE.Color('#ff9fcf'), new THREE.Color('#fff0f7')] };
  const headN = { spore: 0, ice: 0, fire: 0, grain: 0, petal: 0 };
  const mr = new THREE.Matrix4(), mh = new THREE.Matrix4(), qa = new THREE.Quaternion(), va = new THREE.Vector3(), vs = new THREE.Vector3(1, 1, 1), v0 = new THREE.Vector3();
  let nowT = 0;
  function putHead(shape, basis, id, team) {
    const m = heads[shape], n = headN[shape];
    if (n >= max) return;
    const ph = (id * 0.618) % 1 * 6.283, t = nowT;
    let sc = 1;
    if (shape === 'spore') { va.set(0.3, 1, 0.2).normalize(); qa.setFromAxisAngle(va, t * 7 + ph); sc = 1 + 0.08 * Math.sin(t * 19 + ph); }
    else if (shape === 'ice') { va.set(0, 0, 1); qa.setFromAxisAngle(va, t * 9 + ph); }
    else if (shape === 'fire') { qa.identity(); sc = 1 + 0.16 * Math.sin(t * 31 + ph) + 0.09 * Math.sin(t * 53 + ph * 2); }
    else { va.set(Math.sin(ph), Math.cos(ph * 1.7), 0.5).normalize(); qa.setFromAxisAngle(va, t * (shape === 'petal' ? 11 : 17) + ph); }
    vs.set(sc, sc, sc);
    mr.compose(v0, qa, vs);
    mh.multiplyMatrices(basis, mr);
    m.setMatrixAt(n, mh);
    m.setColorAt(n, HEAD_COL[shape][id & 1]);
    headN[shape] = n + 1;
    if (shape === 'petal' && n + 1 < max) {                          // a second petal tumbling beside the first
      qa.setFromAxisAngle(va.set(Math.cos(ph), 0.4, Math.sin(ph)).normalize(), -t * 9 + ph);
      mr.compose(v0.set(0.09, 0.05, -0.12), qa, vs.set(0.8, 0.8, 0.8)); v0.set(0, 0, 0);
      mh.multiplyMatrices(basis, mr); m.setMatrixAt(n + 1, mh); m.setColorAt(n + 1, HEAD_COL.petal[(id + 1) & 1]); headN.petal = n + 2;
    }
  }
  const m4 = new THREE.Matrix4(), mb = new THREE.Matrix4(), mg = new THREE.Matrix4(), bx = new THREE.Vector3(), by = new THREE.Vector3(), bz = new THREE.Vector3();
  const gx = new THREE.Vector3(), gy = new THREE.Vector3(), gz = new THREE.Vector3();
  const mBase = new THREE.Matrix4(), styles = kit.teamColors.map((c, t) => projStyle(t));
  let count = 0, nBall = 0, nTail = 0, nGlow = 0;
  return {
    mesh, max,
    get count() { return count; },
    /** t = seconds (spin / flicker clock) */
    begin(t = 0) { count = nBall = nTail = nGlow = 0; nowT = t; for (const k in headN) headN[k] = 0; },
    /** add(px,py,pz world head, dx,dy,dz unit 3D travel dir, nx,ny,nz unit up, team, len? = tail length in u, id? = spin phase) */
    add(px, py, pz, dx, dy, dz, nx, ny, nz, team, len = TRACER.length, id = 0) {
      if (count >= max) return;
      const st = styles[team] || styles[0];
      bz.set(dx, dy, dz);
      bx.set(ny * dz - nz * dy, nz * dx - nx * dz, nx * dy - ny * dx);              // up x dir
      if (bx.lengthSq() < 1e-8) bx.set(1, 0, 0);
      bx.normalize(); by.crossVectors(bz, bx);
      if (st.shape) { mBase.makeBasis(bx, by, bz); mBase.setPosition(px, py, pz); putHead(st.shape, mBase, id, team); }
      const w = widths[team] || 1, k = len / TRACER.length;
      bx.multiplyScalar(w); by.multiplyScalar(w);                                    // v5: thickness per weapon
      bz.multiplyScalar(w);
      mb.makeBasis(bx, by, bz); mb.setPosition(px, py, pz);                          // round head
      bz.multiplyScalar(Math.max(k, 0.3 * w) / w);
      const gk = (st.glowK || 1) * (st.shape === 'fire' ? 1 + 0.15 * Math.sin(nowT * 37 + id) : 1);
      mg.makeBasis(gx.copy(bx).multiplyScalar(gk), gy.copy(by).multiplyScalar(gk), gz.copy(bz).multiplyScalar(gk)); mg.setPosition(px, py, pz);   // glow: at least a short blob
      bz.multiplyScalar(k / Math.max(k, 0.3 * w));
      m4.makeBasis(bx, by, bz); m4.setPosition(px, py, pz);                          // tail: short right after the muzzle
      const cc = coreCol[team] || coreCol[0];
      if (st.tail !== false) { core.setMatrixAt(nTail, m4); core.setColorAt(nTail, cc); nTail++; }
      if (st.ball !== false) { ball.setMatrixAt(nBall, mb); ball.setColorAt(nBall, cc); nBall++; }
      glow.setMatrixAt(nGlow, mg); glow.setColorAt(nGlow, glowCol[team] || glowCol[0]); nGlow++;
      count++;
    },
    end() {
      core.count = nTail; ball.count = nBall; glow.count = nGlow;
      for (const k in heads) { const m = heads[k]; m.count = headN[k]; if (headN[k]) { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; } }
      core.instanceMatrix.needsUpdate = ball.instanceMatrix.needsUpdate = glow.instanceMatrix.needsUpdate = true;
      core.instanceColor.needsUpdate = ball.instanceColor.needsUpdate = glow.instanceColor.needsUpdate = true;
    },
  };
}
