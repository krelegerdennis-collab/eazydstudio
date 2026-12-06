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
  strideLen: 1.5,       // u per full step cycle (left + right)
  legH: 0.36,           // share of the height that moves as legs
  stride: 0.26,         // u foot swing (forward/back) at full amplitude (was 0.16)
  lift: 0.15,           // u foot lift (was 0.09)
  bounce: 0.1,          // u body bounce per step (was 0.05)
  waddle: 0.13,         // rad side roll per step (was 0.07)
  lean: 0.26,           // rad forward lean at walk speed (more when dashing) (was 0.16)
  leanSide: 0.17,       // rad lean into sideways movement (was 0.1)
  breathe: 0.035,       // idle chest scale (was 0.018)
  idleSway: 0.05,       // rad slow idle side-to-side sway
  air: 0.16,            // stretch while rising / falling (was 0.08)
  land: 0.3,            // squash on landing (was 0.16)
  landTime: 0.24,       // s (was 0.18)
  rigBoost: 0.6,        // share of the procedural bounce / waddle added on top of a rigged clip
};
const _m4 = new THREE.Matrix4();

/** Adds the leg-step deformation to a material clone. `u` holds per-mesh uniforms (shared phase/amp + own matrices). */
function addWalk(mat, u) {
  mat.onBeforeCompile = (sh) => {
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
  };
  mat.customProgramCacheKey = () => 'twbo-walk1';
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
function riggedModel(name, teamColor, team, height, mats) {
  const r = cloneRigged(name);
  if (!r) return null;
  tintAll(r.obj, teamColor, team, mats, null);
  r.obj.scale.multiplyScalar(height / Math.max(1e-3, r.height));
  const mixer = new THREE.AnimationMixer(r.obj), act = {};
  for (const c of r.clips) {
    let clip = c;
    if (c.name === 'shoot') clip = new THREE.AnimationClip('shoot_upper', c.duration, c.tracks.filter((t) => UPPER.test(t.name.split('.')[0])));
    const a = mixer.clipAction(clip);
    if (c.name === 'jump' || c.name === 'shoot' || c.name === 'hit') { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = false; }
    act[c.name] = a;
  }
  if (!act.idle || !act.walk) return null;       // contract: at least idle + walk
  act.idle.play();
  return { obj: r.obj, rig: { mixer, act, base: act.idle } };
}

function tintAll(obj, teamColor, team, mats, walk) {
  obj.traverse((o) => {
    if (!o.isMesh || !o.material) return;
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
      if (own.emissive) mats.push(own);
      return own;
    };
    o.material = Array.isArray(o.material) ? o.material.map(tint) : tint(o.material);
  });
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
      guns: buildGunGeometries(config),          // v4: one low-poly gun per race (weapons[team].name)
    },
    mat: {
      body: teamColors.map((c) => toon(c)),
      ring: teamColors.map((c) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.9, depthWrite: false })),
      lobe: teamColors.map((c) => toon(c.clone().lerp(new THREE.Color(1, 1, 1), 0.25), { transparent: true, opacity: 0.7 })),
      core: teamColors.map((c) => new THREE.MeshBasicMaterial({ color: c })),
      eye: new THREE.MeshBasicMaterial({ color: 0x111122 }),
      shield: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false }),
      gun: new THREE.MeshToonMaterial({ color: 0xffffff, vertexColors: true, gradientMap: toonRamp() }),
    },
  };
  return kit;
}

/** TRELLIS gun (models/weapon_*.glb) turned into the code-gun convention: muzzle tip at the origin, barrel along -Z,
 *  length GUN_LEN. The long horizontal axis is the barrel; the end where the grip hangs lowest is the back
 *  (config.weaponFlip[team] overrides). Built once per race, cloned per player. Lead, 5 Dec 2026. */
const GUN_LEN = 0.46;
/** Live, mutable copy of config.weaponHold (the config itself is frozen); anim-test.html?tune edits it. */
export const HOLD = [];
function holdFor(config, t) {
  if (!HOLD.length && config.weaponHold) for (const h of config.weaponHold) HOLD.push({ ...h });
  return HOLD[t] || null;
}
const gunTemplates = new Map();
function gunTemplate(config, team) {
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
export class PlayerVis {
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

  /** Rigged clip choice: idle / walk / run by ground speed (time scale follows the speed), jump on take-off. */
  _rig(r, dt, air, speed, dir) {
    const A = r.act;
    let want = A.idle, ts = 1;
    if (!air) {
      if (A.run && speed > LOCO.walkSpeed * 1.3) { want = A.run; ts = speed / (LOCO.walkSpeed * 2); }
      else if (speed > 0.8) { want = A.walk; ts = speed / LOCO.walkSpeed; }
    } else if (A.jump && !this._rigAir) A.jump.reset().play();
    this._rigAir = air;
    if (air && A.jump && A.jump.isRunning()) want = r.base;      // keep the base clip under the jump
    if (want !== r.base) { want.reset().play(); want.crossFadeFrom(r.base, 0.18, false); r.base = want; }
    want.timeScale = dir * Math.max(0.5, Math.min(1.8, ts));
    if (want === A.idle) want.timeScale = 1;
    r.mixer.update(dt);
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
    const air = lift > 0.05;
    const speed = Math.hypot(vx, vz);
    const target = this.infected || air ? 0 : Math.min(1.4, speed / LOCO.walkSpeed);
    L.amp += (target - L.amp) * k(10);
    const dir = vz < -0.5 ? -1 : 1;                                    // walking backwards: legs cycle the other way
    const ph0 = L.phase;
    if (!air) L.phase += dir * dt * Math.min(speed, LOCO.walkSpeed * 2.2) / LOCO.strideLen * Math.PI * 2;
    // footstep = the phase crosses a multiple of pi (one foot down) while walking
    if (!air && L.amp > 0.35 && Math.floor(ph0 / Math.PI) !== Math.floor(L.phase / Math.PI)) this.stepEvt = 1;
    else L.phase += (Math.PI * 0.5 - (L.phase % Math.PI)) * k(8);   // legs settle mid-step in the air
    S.uPhase.value = L.phase;
    S.uAmp.value = Math.min(1, L.amp);
    // body
    L.vh = (lift - L.lift) / dt; L.lift = lift;
    if (air) L.airT += dt;
    if (!air && this._wasAir) { L.landT = LOCO.landTime; if (L.airT > 0.2) this.stepEvt = 2; }
    if (!air) L.airT = 0;
    this._wasAir = air;
    if (L.landT > 0) L.landT = Math.max(0, L.landT - dt);
    L.lean += (Math.max(-0.6, Math.min(1.6, vz / LOCO.walkSpeed)) * LOCO.lean - L.lean) * k(8);
    L.side += (Math.max(-1, Math.min(1, vx / LOCO.walkSpeed)) * LOCO.leanSide - L.side) * k(8);
    L.t += dt;
    const rig = this.rigs[this.team];
    if (rig) this._rig(rig, dt, air, speed, dir);
    const a0 = Math.min(1, L.amp), a = rig ? a0 * LOCO.rigBoost : a0, st = Math.sin(L.phase);   // rigged: clip + part of the procedural motion
    if (this.knockT > 0) this.knockT = Math.max(0, this.knockT - dt);
    const kq = this.knockT / ACTOR.hitKnockTime, knock = ACTOR.hitKnock * Math.sin(kq * Math.PI) * kq;   // snap back, ease forward
    const rq = this.recoilT / ACTOR.recoil, rock = ACTOR.recoilTilt * rq * rq;
    const idle = (1 - a0) * LOCO.idleSway * Math.sin(L.t * 1.3);
    this.bob.position.y = -this.kit.height * ACTOR.tiltPivot + LOCO.bounce * a * Math.abs(Math.cos(L.phase));
    this.bob.rotation.set((rig ? L.lean * 0.8 : L.lean) - knock - rock, idle * 0.6, LOCO.waddle * a * st - L.side + idle);
    let sy = 1 + LOCO.breathe * (1 - a0) * Math.sin(L.t * 2.6);
    if (air) sy *= 1 + LOCO.air * Math.max(-1, Math.min(1, L.vh / 6));
    if (L.landT > 0) { const q = L.landT / LOCO.landTime; sy *= 1 - LOCO.land * Math.sin(q * Math.PI); }
    this.bob.scale.set(1 / Math.sqrt(sy), sy, 1 / Math.sqrt(sy));
  }
  shot() {
    this.recoilT = ACTOR.recoil; this.gunT = ACTOR.gunKickTime;
    const r = this.rigs[this.team];   // fast guns re-fire before the clip ends: restart only after half of it
    if (r && r.act.shoot && (!r.act.shoot.isRunning() || r.act.shoot.time > r.act.shoot.getClip().duration * 0.5)) r.act.shoot.reset().play();
  }
  /** Cell division: the cocoon splits, then the clone stands up glowing in its new team colour. */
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
    if (fw > 0 || gw > 0 || hw > 0 || this._emissiveOn) {
      const tc = this.kit.teamColors[this.glowTeam] || this.kit.teamColors[0];
      _glow.setRGB(
        Math.min(1, fw * 0.9 + tc.r * gw * 0.8 + 0.35 * hw),
        Math.min(1, fw * 0.9 + tc.g * gw * 0.8 + 0.6 * hw),
        Math.min(1, fw * 0.9 + tc.b * gw * 0.8 + 0.45 * hw));
      const mats = this.mats[this.team] || [];
      for (let i = 0; i < mats.length; i++) mats[i].emissive.copy(_glow);
      this._emissiveOn = fw > 0 || gw > 0 || hw > 0;
    }
    return popped;
  }
}

/**
 * All projectiles as bright tracers: a white-hot core + an additive team-coloured glow, two InstancedMeshes (2 draw calls).
 * The head of the tracer sits at the projectile position, the tail streams back along -dir.
 */
export const TRACER = { length: 1.5, coreRadius: 0.06, glowRadius: 0.2 };
/**
 * v5 (blok H) projectile look per weapon (index = team = race weapon, CONFIG.weapons[team]):
 * len = max tail length (u), width = radius factor, core/glow = colours (null = team colour), flash = muzzle flash size,
 * sparks = muzzle sparks, splash = 'spores' for the lobber's splash cloud.
 */
export const PROJ_STYLE = [
  { name: 'Spore Lobber', len: 0.42, width: 2.4, core: '#eaffc8', glow: '#7ddc4a', flash: 1.15, sparks: 2, splash: 'spores' },   // slow round spore ball
  { name: 'Frost Rifle', len: 2.6, width: 0.9, core: '#ffffff', glow: '#9fe0ff', flash: 1.5, sparks: 4 },                       // fast bolt, long ice streak
  { name: 'Ember Burst', len: 0.85, width: 1.15, core: '#fff1c4', glow: '#ff7a1a', flash: 0.75, sparks: 2 },                    // short fiery tracers
  { name: 'Dune Scatter', len: 0.32, width: 0.55, core: '#fff6dc', glow: '#e2bf7c', flash: 1.4, sparks: 5 },                    // small short sand grains
  { name: 'Petal Buzzer', len: 0.9, width: 0.6, core: '#fff0f7', glow: '#ff9fcf', flash: 0.5, sparks: 1 },                      // thin fast tracers
];
export const projStyle = (team) => PROJ_STYLE[team] || PROJ_STYLE[0];
export function createProjectiles(kit, max = 200) {
  const coreGeo = new THREE.CylinderGeometry(TRACER.coreRadius * 0.5, TRACER.coreRadius, TRACER.length, 6, 1);
  coreGeo.rotateX(Math.PI / 2); coreGeo.translate(0, 0, -TRACER.length / 2);          // head at z = 0, tail at -length
  const head = new THREE.SphereGeometry(TRACER.coreRadius * 1.6, 8, 6);
  const glowGeo = new THREE.SphereGeometry(TRACER.glowRadius, 10, 6);
  glowGeo.scale(1, 1, TRACER.length / TRACER.glowRadius / 2.2); glowGeo.translate(0, 0, -TRACER.length * 0.35);
  const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: false });
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending,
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
  const m4 = new THREE.Matrix4(), mb = new THREE.Matrix4(), mg = new THREE.Matrix4(), bx = new THREE.Vector3(), by = new THREE.Vector3(), bz = new THREE.Vector3();
  let count = 0;
  return {
    mesh, max,
    get count() { return count; },
    begin() { count = 0; },
    /** add(px,py,pz world head, dx,dy,dz unit 3D travel dir, nx,ny,nz unit up, team, len? = tail length in u) */
    add(px, py, pz, dx, dy, dz, nx, ny, nz, team, len = TRACER.length) {
      if (count >= max) return;
      bz.set(dx, dy, dz);
      bx.set(ny * dz - nz * dy, nz * dx - nx * dz, nx * dy - ny * dx);              // up x dir
      if (bx.lengthSq() < 1e-8) bx.set(1, 0, 0);
      bx.normalize(); by.crossVectors(bz, bx);
      const w = widths[team] || 1, k = len / TRACER.length;
      bx.multiplyScalar(w); by.multiplyScalar(w);                                    // v5: thickness per weapon
      bz.multiplyScalar(w);
      mb.makeBasis(bx, by, bz); mb.setPosition(px, py, pz);                          // round head
      bz.multiplyScalar(Math.max(k, 0.3 * w) / w);
      mg.makeBasis(bx, by, bz); mg.setPosition(px, py, pz);                          // glow: at least a short blob
      bz.multiplyScalar(k / Math.max(k, 0.3 * w));
      m4.makeBasis(bx, by, bz); m4.setPosition(px, py, pz);                          // tail: short right after the muzzle
      core.setMatrixAt(count, m4); ball.setMatrixAt(count, mb); glow.setMatrixAt(count, mg);
      const cc = coreCol[team] || coreCol[0];
      core.setColorAt(count, cc); ball.setColorAt(count, cc); glow.setColorAt(count, glowCol[team] || glowCol[0]);
      count++;
    },
    end() {
      core.count = ball.count = glow.count = count;
      core.instanceMatrix.needsUpdate = ball.instanceMatrix.needsUpdate = glow.instanceMatrix.needsUpdate = true;
      core.instanceColor.needsUpdate = ball.instanceColor.needsUpdate = glow.instanceColor.needsUpdate = true;
    },
  };
}
