// Wyvern Me Crazy 3D heroes: VRoid-based models (J_Bip skeleton) with clothing pieces per set tier, animated in code.
// A rig looks like a blocky humanoid to the game: { g, mats, rig } and animateRig / dressRig instead of animate / dress.
// Files (models/<file>.glb, models/<file>_<tier>.glb) are packed by the model pipeline: one atlas, meshopt geometry.
import * as THREE from 'three';
import { GLTFLoader } from './lib/GLTFLoader.js';
import { clone as skClone } from './lib/SkeletonUtils.js';
import { MeshoptDecoder } from './lib/meshopt_decoder.module.js';

// hold: 'aim' = a two-handed weapon in front, both hands reach for its grips; 'hand' = weapon and shield sit in the hand sockets
// which classes have a model; tiers = the set tiers that exist as clothing (others borrow the nearest, tinted)
// grip: a fixed turn (x, y, z) of a held piece (per slot, or slot+tier); its direction is then set each frame in character space
export const MODELS = {
  poach: { file: 'stroper', tiers: [1, 2, 3], scale: 1.55, hold: 'aim', hide: { chest: 'lijf_romp', legs: 'lijf_benen', hands: 'lijf_handen', feet: 'lijf_voeten' }, hideT: { head3: 'haar' } },
  turf: { file: 'turfsteker', tiers: [1, 2, 3], scale: 1.5, hold: 'hand', hide: { head: 'haar', chest: 'lijf_romp', legs: 'lijf_benen', hands: 'lijf_handen', feet: 'lijf_voeten' }, hideT: { head3: ['lijf_hoofd', 'baard'] },
    grip: { weapon: [0, 0, 0], weapon3: [0, -Math.PI / 2, 0], offhand: [0, 0, 0] } }, // the pick's point (+X) turned to the front
  herb: { file: 'kruidenvrouw', tiers: [1, 2, 3], scale: 1.5, hold: 'hand', hide: { head: 'haar', chest: 'lijf_romp', legs: 'lijf_benen', hands: 'lijf_handen', feet: 'lijf_voeten' },
    grip: { weapon: [0, 0, 0], offhand: [0, 0, 0] } },
};
const VAK = { head: 'hoofd', chest: 'borst', legs: 'benen', hands: 'handen', feet: 'voeten', weapon: 'wapen', offhand: 'tweedehand' };
const HELD = { weapon: 'hand_R_socket', offhand: 'hand_L_socket' };
const CODE_SLOTS = ['head', 'chest', 'legs', 'hands', 'feet', 'weapon', 'offhand']; // RU.gearCode order
const TINT = [0xffffff, 0xffffff, 0xa8bccf, 0x5a5a68]; // tier 2 and 3 shown on tier-1 pieces until their own models exist

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const base = new URL('./models/', import.meta.url).href;
const files = new Map(), ready = {}, pending = {};
// detail tier, set once by the game before any model loads: 'hi' (pc) or 'lo' (phone). On 'lo' a model listed in models/lo.json
// loads as <name>.lo.glb (fewer triangles, smaller textures), falling back to <name>.glb; 'hi' asks nothing extra.
// aniso: texture sharpness at a slant (1 = off)
// A model asked for before setTier (the hero prefetch at the top of game3d.js) waits until the tier is known.
let tierSet; const TIER = { t: 'hi', aniso: 1, lo: new Promise(r => { tierSet = r; }) };
export function setTier(t, aniso) {
  TIER.t = t === 'lo' ? 'lo' : 'hi'; TIER.aniso = Math.max(1, aniso | 0);
  tierSet(TIER.t !== 'lo' ? new Set() : fetch(base + 'lo.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : []).catch(() => [])
    .then(a => new Set(Array.isArray(a) ? a.filter(s => typeof s === 'string' && /^[\w-]+$/.test(s)) : [])));
}
const glb = (name, why) => loader.loadAsync(base + name + '.glb').catch(e => { console.warn(why, name, e.message); return null; });
const get = name => { if (!files.has(name)) files.set(name, TIER.lo.then(L => L.has(name) ? glb(name + '.lo', 'model lo').then(G => G || glb(name, 'model')) : glb(name, 'model'))); return files.get(name); };
export const hasModel = c => !!MODELS[c];
export const cloneRig = g => skClone(g); // a copy with its own skeletons (dispose them when done)
export const isReady = c => !!ready[c];
// a tier file: its pieces by slot
const tierPieces = T => { const P = {}; T.scene.updateMatrixWorld(true);
  T.scene.traverse(o => { const m = /_(\d)_([a-z]+)$/.exec(o.name); if (!m) return; const slot = Object.keys(VAK).find(k => VAK[k] === m[2]); if (slot && (o.isSkinnedMesh || HELD[slot])) P[slot] = o; }); return P; };
// start downloading a class's body early (while the game builds its world); loadClass picks it up
export const prefetch = c => { const M = MODELS[c]; if (M) { get(M.file); get(`${M.file}_${M.tiers[0]}`); } };
// the body and the first tier (every hero shows at least the tier-1 weapon); higher tiers come when someone wears them
export function loadClass(c) {
  const M = MODELS[c]; if (!M) return Promise.resolve(null);
  if (ready[c]) return Promise.resolve(ready[c]);
  const t0 = M.tiers[0];
  return pending[c] ??= Promise.all([get(M.file), get(`${M.file}_${t0}`)]).then(([b, T]) => {
    if (!b) return null;
    const tiers = {}; if (T) tiers[t0] = tierPieces(T);
    return ready[c] = { M, base: b, tiers, rest: null, asked: {} };
  });
}
// a higher tier: load it once, then tell the game so it can dress its heroes again
export let onTier = null; export const setOnTier = f => { onTier = f; };
function loadTier(c, t) {
  const D = ready[c]; if (!D || D.tiers[t] || D.asked[t]) return; D.asked[t] = 1;
  get(`${D.M.file}_${t}`).then(T => { if (!T) { D.asked[t] = 0; files.delete(`${D.M.file}_${t}`); return; } D.tiers[t] = tierPieces(T); for (const R of rigs) if (R.c === c) R.code = null; if (onTier) onTier(c); });
}
const rigs = new Set();

// world props: an approved building from the world builder (models/<item id>.glb, Y up, any scale, one textured mesh, often without normals).
// Loaded once per id; every use gets a clone that shares geometry and materials. null when the file is missing or broken.
const props = new Map();
export function propModel(m) {
  if (typeof m !== 'string' || !/^[\w-]+$/.test(m)) return Promise.resolve(null);
  if (!props.has(m)) props.set(m, get(m).then(G => { if (!G) return null;
    G.scene.traverse(o => { if (o.isMesh) { if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals(); o.material = toLambert(o.material, .06); o.castShadow = o.receiveShadow = true; } });
    return G.scene; }));
  return props.get(m).then(s => s && s.clone(true));
}

// --- item models (models/items/<key>.glb, made in the world builder's Items tab from the item's icon).
// items.json lists every item; `model: true` ones have a .glb with len (m), grip (0-1 from the bottom), stretch [x,y,z]
// and hold.hand { rot [pitch,yaw,roll] deg (ZXY), pos [x,y,z] m } around the grip. Models stand upright (Y), grip at the bottom.
const IT = { list: null, glb: new Map(), want: new Set() };
fetch(base + 'items/items.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : []).catch(() => []).then(d => {
  IT.list = (Array.isArray(d) ? d : d.items || []).filter(x => x && x.model && /^[a-z0-9-]{1,40}$/.test(x.key) && x.len > 0);
  // a new model or a new hold gets a new address, so no browser keeps an old .glb (x.v if the builder sets one, else a hash of the entry)
  for (const x of IT.list) { let h = 0; for (const c of JSON.stringify(x)) h = (h * 31 + c.charCodeAt(0)) | 0; x.ver = String(x.v ?? (h >>> 0).toString(36)).replace(/[^a-z0-9.-]/gi, '').slice(0, 20); }
  if (IT.list.length && onTier) onTier();
});
// the item model key for an item: the longest model name inside its name ("Majestic Fury Hunting Spade" -> hunting-spade); '' = none
export function itemKey(it) {
  if (!it || !IT.list || typeof it.name !== 'string') return '';
  let best = null; for (const x of IT.list) if (x.slot === it.slot && it.name.includes(x.name) && (!best || x.name.length > best.name.length)) best = x;
  return best ? best.key : '';
}
const D2R = Math.PI / 180;
function itemPiece(R, key) {
  const k = 'item:' + key; if (R.pieces[k]) return R.pieces[k];
  const meta = IT.list && IT.list.find(x => x.key === key), sock = R.hold === 'hand' && R.b[HELD[meta ? meta.slot : 'weapon']];
  if (!meta || !sock) return null;
  const G = IT.glb.get(key);
  if (!G) { // load once; the hero shows its usual weapon until the model is here, then everyone is dressed again
    if (!IT.want.has(key)) { IT.want.add(key); // on a phone, an item with lo: true in items.json has a lighter items/<key>.lo.glb
      const url = lo => base + 'items/' + key + (lo ? '.lo' : '') + '.glb?v=' + meta.ver, lo = TIER.t === 'lo' && meta.lo === true;
      loader.loadAsync(url(lo)).catch(e => { if (!lo) throw e; return loader.loadAsync(url(false)); })
        .then(g => { IT.glb.set(key, g); if (onTier) onTier(); }, e => console.warn('item model', key, e.message)); }
    return null;
  }
  const src = G.scene.clone(true);
  src.traverse(o => { if (o.isMesh) { if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals(); o.material = toLambert(o.material, R.glow); } });
  src.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(src), sz = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const inner = new THREE.Group(); inner.add(src); inner.position.set(-c.x, -(box.min.y + (+meta.grip || 0) * sz.y), -c.z);
  const H = (meta.hold && meta.hold.hand) || {}, r = H.rot || [0, 0, 0], p = H.pos || [0, 0, 0], st = meta.stretch || [1, 1, 1], s = meta.len / (sz.y || 1);
  const wrap = new THREE.Group(); wrap.add(inner);
  wrap.scale.set(s * (+st[0] || 1), s * (+st[1] || 1), s * (+st[2] || 1)); wrap.rotation.set(+r[0] * D2R || 0, +r[1] * D2R || 0, +r[2] * D2R || 0, 'ZXY'); wrap.position.set(+p[0] || 0, +p[1] || 0, +p[2] || 0);
  const hold = new THREE.Group(); hold.add(wrap); sock.add(hold); wrap.userData.hold = hold;
  wrap.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; o.raycast = () => {}; R.mats.push(o.material); } o.layers.mask = R.g.layers.mask; });
  wrap.userData.tier = 0;
  return R.pieces[k] = wrap;
}

// --- materials: the game is lit by a moon and lanterns; Lambert with a little self-light like the blocky heroes
function toLambert(m, glow) {
  // a glow map (runes) lights up fully; otherwise the texture lights itself a little
  const L = new THREE.MeshLambertMaterial({ map: m.map, color: 0xffffff, transparent: m.transparent, alphaTest: m.alphaTest || (m.transparent ? .5 : 0), side: m.side, emissive: m.emissiveMap ? new THREE.Color(1, 1, 1) : new THREE.Color(glow, glow, glow), emissiveMap: m.emissiveMap || m.map });
  if (L.transparent && L.alphaTest) L.transparent = false;
  if (L.map && TIER.aniso > 1 && L.map.anisotropy !== TIER.aniso) { L.map.anisotropy = TIER.aniso; L.map.needsUpdate = true; }
  L.userData.base = L.emissive.clone(); return L;
}

// --- pose helpers: rotations are given in the character's own frame (x right... +z forward), relative to the rest pose
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _t1 = new THREE.Vector3(), _t2 = new THREE.Vector3(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _m = new THREE.Matrix4();
const qe = (x, y, z) => _q2.setFromEuler(_e.set(x, y, z, 'YXZ'));
function rot(R, name, x, y = 0, z = 0) { const b = R.b[name], r = R.rest[name]; if (!b) return; _q.copy(r.Rwi).multiply(qe(x, y, z)).multiply(r.Rw); b.quaternion.copy(r.q0).multiply(_q); }
function restPose(R) { for (const n in R.rest) R.b[n].quaternion.copy(R.rest[n].q0); }

export function makeRig(c, glow = .35) {
  const D = ready[c]; if (!D) return null;
  const root = skClone(D.base.scene), g = new THREE.Group(), body = new THREE.Group(); body.scale.setScalar(D.M.scale); body.add(root); g.add(body);
  const R = { c, g, body, root, b: {}, mats: [], parts: {}, pieces: {}, code: null, phase: 0, aim: 0, glow };
  root.traverse(o => {
    if (o.isBone) R.b[o.name] = o;
    if (o.isMesh) { o.material = toLambert(o.material, glow); R.mats.push(o.material); o.castShadow = true; o.frustumCulled = false; }
    if (/^lijf_|^haar|^baard/.test(o.name)) R.parts[o.name] = o;
  });
  root.updateMatrixWorld(true);
  if (!D.rest) { // rest pose in character space, once per class
    D.rest = {}; const rq = root.getWorldQuaternion(new THREE.Quaternion()).invert();
    for (const n in R.b) { const Rw = R.b[n].getWorldQuaternion(new THREE.Quaternion()).premultiply(rq); D.rest[n] = { q0: R.b[n].quaternion.clone(), Rw, Rwi: Rw.clone().invert() }; }
    D.hips = R.b.J_Bip_C_Hips.position.y;
  }
  R.rest = D.rest; R.hips0 = D.hips;
  root.traverse(o => { if (o.isMesh) o.raycast = () => {}; });
  const hit = new THREE.Mesh(new THREE.CapsuleGeometry(.35, 1.1, 2, 6), new THREE.MeshBasicMaterial({ visible: false })); hit.position.y = .95; g.add(hit); R.hit = hit;
  R.skinParent = (R.parts.lijf_romp || root).parent;
  // 'aim': the crossbow is held in front, both hands go to its grips; 'hand': weapon and shield ride the hand sockets
  R.aimer = new THREE.Group(); root.add(R.aimer); R.hold = D.M.hold; R.swing = 0;
  // a small lantern at the belt: the hero's own light follows it
  const lan = new THREE.Mesh(new THREE.CylinderGeometry(.045, .05, .12, 6), new THREE.MeshBasicMaterial({ color: 0xffc070 }));
  (R.b.belt_socket || root).add(lan); lan.position.set(.06, -.1, -.08); g.userData.lantern = R.lan = lan;
  return { g, mats: R.mats, rig: R, phase: 0 };
}

function piece(R, slot, t) {
  const D = ready[R.c], have = D.M.tiers.filter(x => D.tiers[x] && D.tiers[x][slot]), use = have.includes(t) ? t : have.filter(x => x <= t).pop() ?? have[0];
  if (use === undefined) return null;
  const key = slot + use; if (R.pieces[key]) return R.pieces[key];
  const src = D.tiers[use][slot]; let m;
  if (src.isSkinnedMesh) {
    m = new THREE.SkinnedMesh(src.geometry, toLambert(src.material, R.glow));
    m.bind(new THREE.Skeleton(src.skeleton.bones.map(b => R.b[b.name] || R.b[b.name.replace(/_\d+$/, '')] || R.root), src.skeleton.boneInverses), src.bindMatrix);
    m.position.copy(src.position); m.quaternion.copy(src.quaternion); m.scale.copy(src.scale); R.skinParent.add(m);
  } else {
    m = src.clone(true); m.traverse(o => { if (o.isMesh) o.material = toLambert(o.material, R.glow); });
    const sock = R.hold === 'hand' && R.b[HELD[slot]];
    if (sock) { const G = D.M.grip[slot + use] || D.M.grip[slot], hold = new THREE.Group(), tw = new THREE.Group(); tw.rotation.set(G[0], G[1], G[2]); tw.add(m); hold.add(tw); sock.add(hold); m.userData.hold = hold; } // the piece keeps its own (quantized) transform
    else { R.aimer.add(m); m.userData.gripL = m.getObjectByName('greep_L'); }
  }
  m.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; o.raycast = () => {}; R.mats.push(o.material); } });
  m.layers.mask = R.g.layers.mask; m.traverse(o => { o.layers.mask = R.g.layers.mask; });
  m.userData.tier = use;
  return R.pieces[key] = m;
}

// code: RU.gearCode (tier per visible slot). The weapon always shows: no set weapon = the tier-1 model, untinted.
// wkey: the item model key of the weapon (itemKey); with a loaded model it replaces the class weapon in the hand
export function dressRig(h, code, wkey, bare) { // bare: no weapon at all, empty hands (fists)
  const R = h.rig, key = (code || '') + '|' + (bare ? '-' : wkey || '') + '|' + (wkey && IT.glb.has(wkey) ? 1 : 0) + (IT.list ? 1 : 0);
  if (!R || R.code === key) return; R.code = key; // dressed again once the item list or the model is here
  const D = ready[R.c];
  for (const k in R.pieces) R.pieces[k].visible = false; R.weapon = R.offhand = null; R.bare = !!bare; rigs.add(R);
  for (const ch of code || '') if (+ch > 1 && D.M.tiers.includes(+ch) && !D.tiers[+ch]) loadTier(R.c, +ch);
  for (const p in R.parts) R.parts[p].visible = true;
  CODE_SLOTS.forEach((slot, i) => {
    const t = +(code || '')[i] || 0; if (!VAK[slot] || (!t && slot !== 'weapon') || ((slot === 'weapon' || slot === 'offhand') && bare)) return; // fists: no off-hand either (a shield or lantern would sit in front of the face)
    const m = (slot === 'weapon' && wkey && itemPiece(R, wkey)) || piece(R, slot, Math.max(1, t)); if (!m) return; m.visible = true;
    const u = m.userData.tier, col = u === t || !t ? 0xffffff : TINT[t] || 0xffffff; // a lower tier standing in (still loading) is tinted
    m.traverse(o => { if (o.isMesh) o.material.color.setHex(col); });
    for (const hide of [].concat(D.M.hide[slot] || [], (D.M.hideT && D.M.hideT[slot + u]) || [])) if (R.parts[hide]) R.parts[hide].visible = false;
    if (slot === 'weapon') R.weapon = m; if (slot === 'offhand') R.offhand = m;
  });
  R.lan.visible = !(R.offhand && (STYLE[R.c] || {}).left === 'lantern'); // a lantern in the hand replaces the one at the belt (the light still follows the belt)
}

// two-bone reach: turn the upper and lower arm so the hand lands on a target (world space), a few CCD passes
function reach(R, side, target) {
  const chain = [R.b[`J_Bip_${side}_LowerArm`], R.b[`J_Bip_${side}_UpperArm`]], hand = R.b[`J_Bip_${side}_Hand`];
  if (!hand || !chain[0] || !chain[1]) return;
  for (let it = 0; it < 4; it++) for (const bone of chain) {
    bone.updateMatrixWorld(true);
    const bp = bone.getWorldPosition(_v), ep = hand.getWorldPosition(_v2), tp = _v3.copy(target);
    const a = ep.sub(bp).normalize(), b = tp.sub(bp).normalize(); if (a.lengthSq() < 1e-6 || b.lengthSq() < 1e-6) continue;
    _q.setFromUnitVectors(a, b); const pw = bone.parent.getWorldQuaternion(_q2), bw = bone.getWorldQuaternion(_q3);
    bone.quaternion.copy(pw.invert().multiply(_q).multiply(bw));
  }
}

// speed in m/s, attackK 0..1 while an attack plays; roll and death are done by the game on h.g
// free what one rig owns (its materials, bone textures, the lantern and the click capsule); the glTF geometry is shared
export function disposeRig(h) {
  const R = h && h.rig; if (!R) return; rigs.delete(R);
  R.g.traverse(o => { if (o.isSkinnedMesh) o.skeleton.dispose(); if (o.isMesh) o.material.dispose(); });
  R.hit.geometry.dispose(); if (R.g.userData.lantern) R.g.userData.lantern.geometry.dispose();
}
export function animateRig(h, speed, dt, attackK) {
  const R = h.rig; R.phase += speed * dt * 2.2; if (R.poseK != null) attackK = R.poseK; // poseK: hold one attack frame (testing)
  const W = h.work ? 1 : 0; if (W && R.hold === 'aim') attackK = 0; // gathering: bend over the work; the crossbow stays down
  const run = Math.min(1, speed / 3), s = Math.sin(R.phase) * run, c = Math.cos(R.phase);
  R.aim = R.hold === "hand" || R.bare ? 0 : attackK > 0 ? 1 : Math.max(0, R.aim - dt * 1.6);
  const aimK = Math.min(1, R.aim * 1.5), rec = attackK > 0 ? Math.sin(Math.min(1, attackK * 2.5) * Math.PI) : 0, br = Math.sin(performance.now() / 700) * (1 - run);
  restPose(R);
  // legs: swing, knees bend on the way forward
  rot(R, 'J_Bip_L_UpperLeg', -s * .55); rot(R, 'J_Bip_R_UpperLeg', s * .55);
  rot(R, 'J_Bip_L_LowerLeg', Math.max(0, -Math.cos(R.phase)) * .9 * run + .05); rot(R, 'J_Bip_R_LowerLeg', Math.max(0, Math.cos(R.phase)) * .9 * run + .05);
  rot(R, 'J_Bip_L_Foot', s * .2); rot(R, 'J_Bip_R_Foot', -s * .2);
  // body: lean into the run, sway, breathe; turn the shoulders to the crossbow when aiming
  rot(R, 'J_Bip_C_Spine', .08 * run + .02 * br + W * (.45 + .08 * Math.sin(performance.now() / 160)), s * .12 * (1 - aimK)); rot(R, 'J_Bip_C_Chest', .03 * br, -.25 * aimK); rot(R, 'J_Bip_C_Neck', -.05 * run, .2 * aimK);
  R.b.J_Bip_C_Hips.position.y = R.hips0 - .05 * W - .02 * run + Math.abs(c) * .035 * run + .004 * br;
  if (R.bare) return armsFist(R, h, s, attackK);
  if (R.hold === 'hand') return armsMelee(R, h, s, run, attackK, br);
  // arms down first, then reach for the weapon's grips
  rot(R, 'J_Bip_L_Shoulder', 0, 0, -.1); rot(R, 'J_Bip_R_Shoulder', 0, 0, .1);
  rot(R, 'J_Bip_L_UpperArm', .2, 0, -1.25); rot(R, 'J_Bip_R_UpperArm', .2, 0, 1.25);
  rot(R, 'J_Bip_L_LowerArm', 0, -.5); rot(R, 'J_Bip_R_LowerArm', 0, .5);
  // where the weapon is: carried low across the hips, raised to the shoulder when shooting
  const A = R.aimer, bob = Math.abs(c) * .03 * run;
  A.position.set(-.1 + .02 * aimK, .98 + .38 * aimK + bob, .26 + .08 * aimK - rec * .06);
  A.rotation.set(.5 * (1 - aimK) - rec * .12, .5 * (1 - aimK), .2 * (1 - aimK));
  if (R.weapon && !h.far) { // hands on the grips (skipped for far-away players: nobody sees it)
    R.root.updateMatrixWorld(true);
    reach(R, 'R', R.weapon.getWorldPosition(_t1));
    const gl = R.weapon.userData.gripL; if (gl) reach(R, 'L', gl.getWorldPosition(_t2));
  }
}

// held weapon in the right hand, shield or lantern in the left. An attack has two beats: 'up' (wind up / raise) and 'down' (chop / thrust).
// The arms only bring the hands to the right place; where the shaft, shield or lantern point is set in character space, so it reads well.
const ease = x => x < 0 ? 0 : x > 1 ? 1 : x * x * (3 - 2 * x);
const UP = new THREE.Vector3(0, 1, 0), dirQ = (x, y, z) => new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(x, y, z).normalize());
const eQ = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
// W: weapon direction idle / up / down; O: offhand turn idle / up; arm: right upper arm x and z, forearm bend, each as [rest, +up, +down]; twist: chest turn
export const STYLE = { // exported for pose tests
  // Turfsteker: spade upright at the side, up behind the head, chopped down in front; shield on the forearm
  turf: { W: [dirQ(-.2, .9, .35), dirQ(-.15, .75, -.65), dirQ(.05, -.3, .95)], O: [eQ(0, .3, 0), eQ(-.2, -.1, 0)], ax: [-.15, -2.5, -.9], az: [1.2, -.5, -.2], al: [.7, .9, -.5], twist: 1, left: 'shield' },
  // Kruidenvrouw: walking staff, raised in front, then pointed at the target; the lantern hangs straight down
  herb: { W: [dirQ(-.12, 1, .2), dirQ(-.05, .95, .5), dirQ(0, .45, 1)], O: [eQ(0, 0, 0), eQ(0, 0, 0)], ax: [-.1, -1.6, -1.3], az: [1.2, -.4, -.3], al: [.55, -.1, -.45], twist: .4, left: 'lantern' },
  // the Man-at-Arms' combo: 2nd blow a flat sweep from the right across the front, 3rd a heavy chop from far behind
  turfSweep: { W: [dirQ(-.2, .9, .35), dirQ(-.9, .35, -.25), dirQ(.75, .15, .65)], O: [eQ(0, .3, 0), eQ(-.2, -.1, 0)], ax: [-.15, -1.3, -1.2], az: [1.2, -.1, -.6], al: [.7, .3, .1], twist: 1.4, left: 'shield' },
  turfHeavy: { W: [dirQ(-.2, .9, .35), dirQ(-.1, .55, -.85), dirQ(.05, -.45, .9)], O: [eQ(0, .3, 0), eQ(-.3, -.1, 0)], ax: [-.15, -2.8, -.7], az: [1.2, -.6, -.2], al: [.7, 1.1, -.6], twist: 1.3, left: 'shield' },
  // the Alchemist's casts: a slam (staff overhead, then its foot to the ground) and a raise (staff held high while the spell works)
  herbSlam: { W: [dirQ(-.12, 1, .2), dirQ(0, .8, -.6), dirQ(0, -.55, .85)], O: [eQ(0, 0, 0), eQ(0, 0, 0)], ax: [-.1, -2.6, -1.0], az: [1.2, -.3, -.2], al: [.55, .2, -.3], twist: .3, left: 'lantern' },
  herbRaise: { W: [dirQ(-.12, 1, .2), dirQ(0, 1, .08), dirQ(0, 1, .08)], O: [eQ(0, 0, 0), eQ(-.6, 0, 0)], ax: [-.1, -2.5, 0], az: [1.2, -.2, 0], al: [.55, -.2, 0], twist: 0, left: 'lantern', hold: 1 },
};
const _qa = new THREE.Quaternion(), _qr = new THREE.Quaternion(), _qs = new THREE.Quaternion();
function point(R, m, q) { // turn a held piece so it points along q (character space)
  const H = m.userData.hold; R.root.getWorldQuaternion(_qr); H.parent.getWorldQuaternion(_qa);
  H.quaternion.copy(_qa.invert().multiply(_qr).multiply(q));
}
// no weapon: fists up in a guard, a straight punch with one hand (h.punchL: the left one), then back. The hands are placed with reach().
export const FIST = { guard: [.13, 1.42, .17], punch: [.08, 1.4, .44] }; // right hand x, y, z in the hero's own space (x mirrors for the left)
const _f1 = new THREE.Vector3();
function armsFist(R, h, s, attackK) {
  const k = attackK > 0 ? attackK : 0, p = k < .3 ? ease(k / .3) : 1 - ease((k - .3) / .5), pl = h.punchL ? p : 0, pr = h.punchL ? 0 : p;
  rot(R, 'J_Bip_C_Chest', .04, (pl - pr) * .3);
  rot(R, 'J_Bip_L_Shoulder', 0, 0, -.1); rot(R, 'J_Bip_R_Shoulder', 0, 0, .1);
  rot(R, 'J_Bip_L_UpperArm', .2, 0, -1.25); rot(R, 'J_Bip_R_UpperArm', .2, 0, 1.25);
  rot(R, 'J_Bip_L_LowerArm', 0, -.5); rot(R, 'J_Bip_R_LowerArm', 0, .5);
  if (h.far || h.work) return; // gathering or cooking: the arms hang down while bending over the work
  R.root.updateMatrixWorld(true);
  const G = FIST.guard, P = FIST.punch, at = (side, q, bob) => R.root.localToWorld(_f1.set(side * (G[0] + (P[0] - G[0]) * q), G[1] + (P[1] - G[1]) * q + bob, G[2] + (P[2] - G[2]) * q));
  reach(R, 'R', at(-1, pr, s * .03)); reach(R, 'L', at(1, pl, -s * .03));
}
function armsMelee(R, h, s, run, attackK, br) {
  const S = STYLE[h.style] || STYLE[R.c] || STYLE.turf, k = attackK > 0 ? attackK : 0; // h.style: the game picks a combo blow or a cast pose
  const up = S.hold ? (k < .25 ? ease(k / .25) : 1 - ease((k - .8) / .2)) : k < .35 ? ease(k / .35) : 1 - ease((k - .35) / .2), down = S.hold ? 0 : k < .35 ? 0 : k < .55 ? ease((k - .35) / .2) : 1 - ease((k - .55) / .45);
  const v = A => A[0] + A[1] * up + A[2] * down;
  // body turns into the blow
  rot(R, 'J_Bip_C_Chest', .03 * br + (.25 * down - .08 * up) * S.twist, (.35 * up - .3 * down) * S.twist);
  rot(R, 'J_Bip_L_Shoulder', 0, 0, -.1); rot(R, 'J_Bip_R_Shoulder', 0, 0, .1 - .15 * up);
  rot(R, 'J_Bip_R_UpperArm', v(S.ax) + s * .35, 0, v(S.az));
  rot(R, 'J_Bip_R_LowerArm', 0, v(S.al));
  // left arm: shield across the front / lantern held out a little / free swing without either
  if (R.offhand && S.left === 'shield') { rot(R, 'J_Bip_L_UpperArm', -.1 - s * .2 + .1 * run - .25 * up, 0, -1.2); rot(R, 'J_Bip_L_LowerArm', 0, -1.05 + .2 * run - .3 * up); }
  else if (R.offhand) { rot(R, 'J_Bip_L_UpperArm', -.3 - s * .25 - .3 * up, 0, -1.25); rot(R, 'J_Bip_L_LowerArm', 0, -.75); }
  else { rot(R, 'J_Bip_L_UpperArm', .1 - s * .4 - .3 * up, 0, -1.3); rot(R, 'J_Bip_L_LowerArm', 0, -.3 - .5 * up); }
  R.root.updateMatrixWorld(true);
  if (R.weapon) point(R, R.weapon, _q3.slerpQuaternions(S.W[0], S.W[1], up).slerp(S.W[2], down));
  if (R.offhand) { _q3.slerpQuaternions(S.O[0], S.O[1], up); if (S.left === 'lantern') _q3.multiply(_qs.setFromEuler(_e.set(-s * .25, 0, Math.sin(R.phase * .5) * .05 * run))); point(R, R.offhand, _q3); } // a lantern swings with the step
}
