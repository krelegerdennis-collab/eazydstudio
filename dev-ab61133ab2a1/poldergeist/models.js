// Wyvern Me Crazy 3D heroes: VRoid-based models (J_Bip skeleton) with clothing pieces per set tier, animated in code.
// A rig looks like a blocky humanoid to the game: { g, mats, rig } and animateRig / dressRig instead of animate / dress.
// Files (models/<file>.glb, models/<file>_<tier>.glb) are packed by the model pipeline: one atlas, meshopt geometry.
import * as THREE from 'three';
import { GLTFLoader } from './lib/GLTFLoader.js';
import { clone as skClone } from './lib/SkeletonUtils.js';
import { MeshoptDecoder } from './lib/meshopt_decoder.module.js';

// hold: 'aim' = a two-handed weapon in front, both hands reach for its grips; 'hand' = weapon and shield sit in the hand sockets
// knives: a throwing knife in each hand (made here), instead of a weapon model
// which classes have a model; tiers = the set tiers that exist as clothing (others borrow the nearest, tinted)
// grip: a fixed turn (x, y, z) of a held piece (per slot, or slot+tier); its direction is then set each frame in character space
export const MODELS = {
  poach: { file: 'stroper', tiers: [1, 2, 3], scale: 1.55, hold: 'hand', knives: true, hide: { chest: 'lijf_romp', legs: 'lijf_benen', hands: 'lijf_handen', feet: 'lijf_voeten' }, hideT: { head3: 'haar' } },
  turf: { file: 'turfsteker', tiers: [1, 2, 3], scale: 1.5, hold: 'hand', hide: { head: 'haar', chest: 'lijf_romp', legs: 'lijf_benen', hands: 'lijf_handen', feet: 'lijf_voeten' }, hideT: { head3: ['lijf_hoofd', 'baard'] },
    grip: { weapon: [0, 0, 0], weapon3: [0, -Math.PI / 2, 0], offhand: [0, 0, 0] } }, // the pick's point (+X) turned to the front
  herb: { file: 'kruidenvrouw', tiers: [1, 2, 3], scale: 1.5, hold: 'hand', hide: { head: 'haar', chest: 'lijf_romp', legs: 'lijf_benen', hands: 'lijf_handen', feet: 'lijf_voeten' },
    grip: { weapon: [0, 0, 0], offhand: [0, 0, 0] } },
};
const VAK = { head: 'hoofd', chest: 'borst', legs: 'benen', hands: 'handen', feet: 'voeten', weapon: 'wapen', offhand: 'tweedehand' };
const HELD = { weapon: 'hand_R_socket', offhand: 'hand_L_socket' };
const CODE_SLOTS = ['head', 'chest', 'legs', 'hands', 'feet', 'weapon', 'offhand']; // RU.gearCode order
const HAIR_SHOWS = new Set(['kings-crown', 'greenwood-hood', 'moonwhisper-hood', 'emperors-hood']); // head items that only ring the head (crown, circlet) keep the hair; a hood or helm hides it
const TINT = [0xffffff, 0xffffff, 0xa8bccf, 0x5a5a68]; // tier 2 and 3 shown on tier-1 pieces until their own models exist

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const base = new URL('./models/', import.meta.url).href;
const files = new Map(), ready = {}, pending = {};
// detail tier, set once by the game before any model loads: 'hi' (pc) or 'lo' (phone). On 'lo' a model listed in models/lo.json
// loads as <name>.lo.glb (fewer triangles, smaller textures), falling back to <name>.glb; 'hi' asks nothing extra.
// The game calls setTier before its first model; a page that never calls it (the wikis) stays on 'hi'.
// 'hi' starts every download at once, as before the tier existed: waiting would bunch them up behind the world build.
const TIER = { t: 'hi', lo: null };
export function setTier(t) {
  TIER.t = t === 'lo' ? 'lo' : 'hi';
  if (TIER.t === 'lo') TIER.lo = Promise.race([fetch(base + 'lo.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : []), new Promise(r => setTimeout(() => r([]), 3000))]).catch(() => []) // a stalled request: after 3 s the normal models
    .then(a => new Set(Array.isArray(a) ? a.filter(s => typeof s === 'string' && /^[\w-]+$/.test(s)) : []));
}
const glb = (name, why) => loader.loadAsync(base + name + '.glb').catch(e => { console.warn(why, name, e.message); return null; });
const get = name => { if (!files.has(name)) files.set(name, !TIER.lo ? glb(name, 'model') : TIER.lo.then(L => L.has(name) ? glb(name + '.lo', 'model lo').then(G => G || glb(name, 'model')) : glb(name, 'model'))); return files.get(name); };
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
// a held piece knows the group that turns it (userData.hold); not enumerable, so a copy of the hero (clone: userData through JSON) does not loop
const setHold = (m, hold) => Object.defineProperty(m.userData, 'hold', { value: hold, configurable: true, writable: true });
const D2R = Math.PI / 180;
const itemMeta = key => (key && IT.list && IT.list.find(x => x.key === key)) || null;
// an item's model once it is loaded, else null (the load starts once; when it is here everyone is dressed again)
function itemGlb(key, meta) {
  const G = IT.glb.get(key); if (G || !meta) return G || null;
  if (!IT.want.has(key)) { IT.want.add(key); // on a phone, an item with lo: true in items.json has a lighter items/<key>.lo.glb
    const url = lo => base + 'items/' + key + (lo ? '.lo' : '') + '.glb?v=' + meta.ver, lo = TIER.t === 'lo' && meta.lo === true;
    loader.loadAsync(url(lo)).catch(e => { if (!lo) throw e; return loader.loadAsync(url(false)); })
      .then(g => { IT.glb.set(key, g); if (onTier) onTier(); }, e => console.warn('item model', key, e.message)); }
  return null;
}
// the item model standing on its grip point at its own length: centred in x and z, the grip (0-1 from the bottom) at the origin
function itemModel(R, G, meta) {
  const src = G.scene.clone(true);
  src.traverse(o => { if (o.isMesh) { if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals(); o.material = toLambert(o.material, R.glow); } });
  src.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(src), sz = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const inner = new THREE.Group(); inner.add(src); inner.position.set(-c.x, -(box.min.y + (+meta.grip || 0) * sz.y), -c.z);
  const st = meta.stretch || [1, 1, 1], s = meta.len / (sz.y || 1), wrap = new THREE.Group(); wrap.add(inner);
  wrap.scale.set(s * (+st[0] || 1), s * (+st[1] || 1), s * (+st[2] || 1)); return wrap;
}
// a weapon or off-hand item rides its hand socket, a head item the head bone; hold.hand turns and moves it around the grip
// (in the hero's own frame: the hand pieces are turned each frame by point(), a head item keeps the head's rest frame and turns with the head)
function itemPiece(R, key) {
  const k = 'item:' + key; if (R.pieces[k]) return R.pieces[k];
  const meta = itemMeta(key), head = meta && meta.slot === 'head', sock = meta && (head ? R.b.J_Bip_C_Head : R.hold === 'hand' && R.b[HELD[meta.slot]]);
  if (!meta || !sock) return null;
  const G = itemGlb(key, meta); if (!G) return null; // the hero shows its usual piece until the model is here
  const wrap = itemModel(R, G, meta), H = (meta.hold && meta.hold.hand) || {}, r = H.rot || [0, 0, 0], p = H.pos || [0, 0, 0];
  wrap.rotation.set(+r[0] * D2R || 0, +r[1] * D2R || 0, +r[2] * D2R || 0, 'ZXY'); wrap.position.set(+p[0] || 0, +p[1] || 0, +p[2] || 0);
  const hold = new THREE.Group(); hold.add(wrap); sock.add(hold); setHold(wrap, hold);
  if (head && R.rest.J_Bip_C_Head) hold.quaternion.copy(R.rest.J_Bip_C_Head.Rwi);
  wrap.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; o.raycast = () => {}; R.mats.push(o.material); } o.layers.mask = R.g.layers.mask; });
  wrap.userData.tier = 0; wrap.userData.item = key;
  return R.pieces[k] = wrap;
}

// --- materials: the game is lit by a moon and lanterns; Lambert with a little self-light like the blocky heroes
function toLambert(m, glow) {
  // a glow map (runes) lights up fully; otherwise the texture lights itself a little
  const L = new THREE.MeshLambertMaterial({ map: m.map, color: 0xffffff, transparent: m.transparent, alphaTest: m.alphaTest || (m.transparent ? .5 : 0), side: m.side, emissive: m.emissiveMap ? new THREE.Color(1, 1, 1) : new THREE.Color(glow, glow, glow), emissiveMap: m.emissiveMap || m.map });
  if (L.transparent && L.alphaTest) L.transparent = false;
  L.userData.base = L.emissive.clone(); return L;
}

// --- pose helpers: rotations are given in the character's own frame (x right... +z forward), relative to the rest pose
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _t1 = new THREE.Vector3(), _t2 = new THREE.Vector3(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _m = new THREE.Matrix4();
const qe = (x, y, z) => _q2.setFromEuler(_e.set(x, y, z, 'YXZ'));
// with a mocap clip playing (R.cb: the clip's turn per bone), rot() turns on top of the clip's pose instead of the rest pose
function rot(R, name, x, y = 0, z = 0) { const b = R.b[name], r = R.rest[name]; if (!b) return; _q.copy(r.Rwi).multiply(qe(x, y, z)); const c = R.cb && R.cb[name]; if (c) _q.multiply(c); b.quaternion.copy(r.q0).multiply(_q.multiply(r.Rw)); }
function restPose(R) { for (const n in R.rest) R.b[n].quaternion.copy(R.rest[n].q0); if (R.cb) for (const n in R.cb) rot(R, n, 0); }

// --- mocap clips (Quaternius Universal Animation Library, CC0), retargeted to J_Bip by the world builder's retarget tool:
// per bone and frame the turn from the T-pose in the character's frame (int16 quaternions), and the hips height (mm).
// They drive the torso, neck, head and shoulders, and the arms' swing (a free arm takes the clip's arm as it is);
// blows and punches play their own clip on the torso and the striking arm (ACT). Legs (foot planting) and held pieces stay as below.
// Without the file (or CLIPS.on = false) the heroes move as before.
export const CLIPS = { on: true, d: null };
export const canFall = h => !!(h && h.rig && !h.far && (useHero(h.rig, h) ? !!HERO.d[h.rig.c].C.death : CLIPS.on && CLIPS.d && CLIPS.d.C.Death01)); // the game keeps a slain hero visible while the fall plays
const CLIP_BONES = /^J_Bip_C_(Hips|Spine|Chest|UpperChest|Neck|Head)$|^J_Bip_[LR]_Shoulder$/, ARM_BONES = /^J_Bip_[LR]_(UpperArm|LowerArm|Hand)$/;
fetch(base + 'anim/clips.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null).then(d => {
  if (!d || !d.clips || !d.bones) return;
  const i16 = s => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new Int16Array(u.buffer); };
  const C = {}, nb = d.bones.length; for (const k in d.clips) { const c = d.clips[k]; if (c.missing || !c.q) continue; let q, hy;
    try { q = i16(c.q); hy = i16(c.hy); } catch (e) { console.warn('clips', k, e.message); continue; } // a broken file: leave this clip out
    if (!(c.n > 1) || !(c.dur > 0) || q.length !== c.n * nb * 4 || hy.length !== c.n) { console.warn('clips', k, 'wrong size'); continue; }
    const m = hy.reduce((a, v) => a + v, 0) / hy.length, bob = k === 'Jog_Fwd_Loop' ? .45 : 1; // the jog bounces a lot: less up and down around its mean
    C[k] = { n: c.n, dur: c.dur, lphase: c.lphase || 0, q: Float32Array.from(q, v => v / 32767), hy: Float32Array.from(hy, v => m + (v - m) * bob) }; }
  if (C.Idle_Loop && C.Walk_Loop && C.Jog_Fwd_Loop && d.hip0 > 0) CLIPS.d = { bones: d.bones, hip0: d.hip0, use: d.bones.map(n => CLIP_BONES.test(n)), arm: d.bones.map(n => ARM_BONES.test(n)), C };
}).catch(e => console.warn('clips', e.message));
const _c0 = new THREE.Quaternion(), _c1 = new THREE.Quaternion(), _c3 = new THREE.Quaternion();
function clipQ(c, t, i, nb, out) { // bone i of clip c at loop time t (0-1), interpolated between frames
  const x = (t % 1 + 1) % 1 * c.n, f0 = Math.floor(x) % c.n, f1 = (f0 + 1) % c.n, a = x - Math.floor(x), q = c.q, o = (f0 * nb + i) * 4, p = (f1 * nb + i) * 4;
  return out.set(q[o], q[o + 1], q[o + 2], q[o + 3]).slerp(_c3.set(q[p], q[p + 1], q[p + 2], q[p + 3]), a).normalize();
}
function clipQ1(c, t, i, nb, out) { // one-shot clip: t 0-1 from the first to the last frame (held there)
  const x = Math.min(Math.max(t, 0), 1) * (c.n - 1), f0 = Math.min(Math.floor(x), c.n - 2), a = x - f0, q = c.q, o = (f0 * nb + i) * 4, p = o + nb * 4;
  return out.set(q[o], q[o + 1], q[o + 2], q[o + 3]).slerp(_c3.set(q[p], q[p + 1], q[p + 2], q[p + 3]), a).normalize();
}
const clipY1 = (c, t) => { const x = Math.min(Math.max(t, 0), 1) * (c.n - 1), f0 = Math.min(Math.floor(x), c.n - 2), a = x - f0; return c.hy[f0] + (c.hy[f0 + 1] - c.hy[f0]) * a; };
const clipY = (c, t) => { const x = (t % 1 + 1) % 1 * c.n, f0 = Math.floor(x) % c.n, a = x - Math.floor(x); return c.hy[f0] + (c.hy[(f0 + 1) % c.n] - c.hy[f0]) * a; };
const spring = (S, to, k, dt) => { dt = Math.min(dt, .05); S[1] += ((to - S[0]) * k * k - 2 * k * S[1]) * dt; S[0] = Math.min(1, Math.max(0, S[0] + S[1] * dt)); return S[0]; }; // critically damped, [value, speed]
// the blended clip pose for this frame: idle by time; walk and jog in step with the feet (phase u), mixed by speed; returns the hips height offset
function clipPose(R, h, speed, run, dt) {
  const D = CLIPS.d, nb = D.bones.length, C = D.C;
  if (!R.cb) { R.cb = {}; R.cd = D.bones.map(() => new THREE.Quaternion()); R.cpar = D.bones.map(n => { let p = R.b[n] && R.b[n].parent; while (p && !D.bones.includes(p.name)) p = p.parent; return p ? D.bones.indexOf(p.name) : -1; }); R.ct = 0; R.cu = 0; R.coff = 0; R.cmv = false; R.jw = [0, 0]; R.lw = [0, 0]; R.hitN = h.hitN || 0; R.hitE = 9; R.hy = new THREE.Quaternion(); R.ca = {}; R.cx = {}; R.cr = {};
    D.bones.forEach((n, i) => { const p = R.cpar[i]; if (!D.arm[i] || p < 0) return; R.cr[n] = clipQ(C.Idle_Loop, 0, p, nb, new THREE.Quaternion()).invert().multiply(clipQ(C.Idle_Loop, 0, i, nb, _c0)).invert(); }); } // R.cr: the arm at rest in the idle clip (inverted), what its swing is measured from
  // a hit: a short knock of the torso and head (Hit_Chest / Hit_Head in turn), turned to where the blow came from, on top of what the body does
  if ((h.hitN || 0) !== R.hitN) { R.hitN = h.hitN || 0; R.hitE = 0; R.hitC = R.hitN % 2 ? C.Hit_Chest : C.Hit_Head;
    const dx = h.hitX || 0, dz = h.hitZ || 0; let a = 0; if (dx || dz) { _v.set(dx, 0, dz).applyQuaternion(R.root.getWorldQuaternion(_c1).invert()); a = Math.atan2(_v.x, _v.z); } R.hy.setFromAxisAngle(UPY, a + Math.PI); } // the clips double over forward: turned around, the body recoils away from the blow
  R.hitE += dt; const HC = R.hitC, ht = HC ? R.hitE / HC.dur : 9, hw = ht < 1 ? .6 * smooth(ht / .12) * (1 - smooth((ht - .55) / .45)) : 0; // 60%: a recoil of about 15-25 degrees
  // the clip's step follows the feet; when walking starts, it catches up from where it was instead of jumping
  R.ct += dt; const mv = !!(R.gait && R.gait.moving);
  if (mv) { if (!R.cmv) R.coff = R.lw[0] < .05 ? 0 : ((R.cu - R.gait.u) % 1 + 1.5) % 1 - .5; // barely blended in: in step at once (no catching up backwards)
    R.coff *= Math.exp(-dt * 5); R.cu = ((R.gait.u + R.coff) % 1 + 1) % 1; }
  R.cmv = mv; // standing / walking / jogging blend in with a soft spring: no sudden start of a blend (a pop) when starting or stopping
  const jw = spring(R.jw, smooth((speed - 1.2) / 1.5), 9, dt), lw = spring(R.lw, mv ? run : 0, 11, dt); // only while the feet step (not in a dash, a leap or running into a wall): otherwise the torso goes back to standing
  const I = R.knives && !R.bare && C.Knife_Idle || C.Idle_Loop, ti = R.ct / I.dur, W = C.Walk_Loop, J = C.Jog_Fwd_Loop; // standing: the idle clip, or the Poacher's knife stance
  const A = R.act, aw = A ? A.w : 0;
  for (let i = 0; i < nb; i++) {
    if (!D.use[i] && !D.arm[i]) continue; // only the bones the clip drives (their parents are driven too)
    const q = clipQ(I, ti, i, nb, R.cd[i]);
    if (lw > .001) { clipQ(W, R.cu + W.lphase, i, nb, _c0); if (jw > .001) _c0.slerp(clipQ(J, R.cu + J.lphase, i, nb, _c1), jw); q.slerp(_c0, lw); }
    if (aw > 0) q.slerp(clipQ1(A.c, A.t, i, nb, _c0), i ? aw : .6 * aw * (1 - .7 * lw)); // a blow: torso and arms play its clip (the hips less, and less while running: the legs keep stepping); the arms too, or they would turn back against the torso
    if (hw > 0) { clipQ1(HC, 0, i, nb, _c1).invert(); clipQ1(HC, ht, i, nb, _c0).multiply(_c1); _c0.premultiply(R.hy).multiply(_c1.copy(R.hy).invert()); q.premultiply(_c1.identity().slerp(_c0, hw)); } // the knock, from the clip's first frame
  }
  for (let i = 0; i < nb; i++) { // in the hero's rig: the turn relative to the parent's clip turn
    if (!(D.use[i] || D.arm[i]) || !R.b[D.bones[i]]) continue; const n = D.bones[i], p = R.cpar[i], M = D.use[i] ? R.cb : R.ca, e = M[n] || (M[n] = new THREE.Quaternion());
    if (p < 0) e.copy(R.cd[i]); else e.copy(R.cd[p]).invert().multiply(R.cd[i]);
    if (D.arm[i] && aw > 0 && A.arms.includes(n[6])) { const x = R.cx[n] || (R.cx[n] = new THREE.Quaternion()); clipQ1(A.c, A.t, p, nb, _c0).invert(); x.copy(_c0.multiply(clipQ1(A.c, A.t, i, nb, _c1))); } // the striking arm of a blow (armClip)
  }
  let hy = clipY(I, ti) * (1 - lw) + (clipY(W, R.cu + W.lphase) * (1 - jw) + clipY(J, R.cu + J.lphase) * jw) * lw;
  if (aw > 0) hy += (clipY1(A.c, A.t) - hy) * .5 * aw * (1 - lw); // half its dip: the feet stay planted
  return hy / 1000 * R.hips0 / D.hip0;
}

// blows from clips: c the clip, i its moment of impact (0-1), e where it stops (the rest would be a slow recovery), arms the arms it drives,
// w how much of it (the sword clip lunges deep: a staff thrust takes less), hit the game's own hit moment when it differs.
// The clip is timed so its impact lands on the game's hit moment; the weapon keeps pointing as in STYLE, the arm brings it there.
const ACT = { fistL: { c: 'Punch_Jab', i: .23, e: .55, arms: 'LR', w: 1 }, fistR: { c: 'Punch_Cross', i: .3, e: .6, arms: 'LR', w: 1 },
  turf: { c: 'Sword_Attack', i: .25, e: .5, arms: 'R', w: .8 }, turfSweep: { c: 'Sword_Attack', i: .25, e: .5, arms: 'R', w: .8 }, turfHeavy: { c: 'Sword_Attack', i: .25, e: .55, arms: 'R', w: 1 },
  herb: { c: 'Sword_Attack', i: .25, e: .45, arms: '', w: .55 }, herbSlam: { c: 'Sword_Attack', i: .25, e: .5, arms: '', w: .7 },
  poach: { c: 'Knife_Throw', i: .4833, e: 1, arms: 'LR', w: 1 }, poachFan: { c: 'Knife_Fan', i: .525, e: 1, arms: 'LR', w: 1 }, // hand-keyed: i = the knife's release
  poachStab: { c: 'Punch_Cross', i: .3, e: .6, arms: 'LR', w: 1 } }; // the Poacher's stab at close range: a cross with the knife hand
function act(R, h, k, hit) { // which clip plays at blow time k (0-1) and how much; null: none
  const a = k > 0 && CLIPS.d && ACT[R.bare ? (h.punchL ? 'fistL' : 'fistR') : h.style || (R.knives ? '' : R.c)], c = a && CLIPS.d.C[a.c];
  if (!c || h.work) return R.act = null;
  if (a.hit) hit = a.hit;
  const t = k < hit ? a.i * k / hit : a.i + (a.e - a.i) * (k - hit) / (1 - hit), w = a.w * smooth(k / .08) * (1 - smooth((k - .7) / .3));
  const A = R.act || (R.act = {}); A.c = c; A.t = t; A.w = w; A.arms = a.arms; return A;
}
// the arms from the clips: a free arm (nothing in that hand) takes the clip's arm; a holding arm gets the clip's swing on top of its pose (k: how much);
// the striking arm of a blow is brought to the blow's clip pose
const ARM = ['UpperArm', 'LowerArm', 'Hand'], _aq = new THREE.Quaternion(), _aq2 = new THREE.Quaternion();
function armClip(R, s, free, k) {
  const A = R.act;
  for (const n of ARM) { const name = `J_Bip_${s}_${n}`, b = R.b[name], r = R.rest[name], E = R.ca && R.ca[name]; if (!b || !E) continue;
    if (free) b.quaternion.slerp(_aq.copy(r.Rwi).multiply(E).multiply(r.Rw).premultiply(r.q0), k);
    else if (k > 0) { _aq2.copy(E).multiply(R.cr[name]); _aq.identity().slerp(_aq2, k); _aq.premultiply(r.Rwi).multiply(r.Rw).premultiply(r.q0).multiply(_aq2.copy(r.q0).invert()); b.quaternion.premultiply(_aq); }
    if (A && A.w > 0 && A.arms.includes(s) && R.cx[name]) b.quaternion.slerp(_aq.copy(r.Rwi).multiply(R.cx[name]).multiply(r.Rw).premultiply(r.q0), A.w);
  }
}

// whole-body clips (death, the Poacher's roll): every mapped bone, legs and arms too, blended over the pose made above with weight w
const KNEEL = [.15, .85]; // Gather_Kneel: down until 15%, the work until 85%, then up
const UPY = new THREE.Vector3(0, 1, 0), _fq = new THREE.Quaternion(), _fq2 = new THREE.Quaternion(), _fq3 = new THREE.Quaternion(), _fp = new THREE.Vector3(), _fp1 = new THREE.Vector3();
function fullBody(R, h, dt) {
  const D = CLIPS.d, C = D.C, nb = D.bones.length, F = R.full || (R.full = { dE: -1, rN: h.rollN || 0, rE: 9, rD: .24, w: [0, 0], d: D.bones.map(() => new THREE.Quaternion()), last: D.bones.map(() => new THREE.Quaternion()), snap: D.bones.map(() => new THREE.Quaternion()), sT: 9 });
  if (h.dead) { if (F.rE >= F.rD + .35) { if (F.dE < 0) F.dE = 0; F.dE += dt; } } else if (F.dE >= 0) { F.dE = -1; F.w[0] = F.w[1] = 0; F.c = null; } // respawned (a teleport): standing at once
  if ((h.rollN || 0) !== F.rN) { F.rN = h.rollN || 0; F.w0 = F.rE < F.rD + .35 ? F.w[0] : 0; if (F.w0 > .05) { F.last.forEach((q, i) => F.snap[i].copy(q)); F.sT = 0; } F.rE = 0; F.rD = Math.max(.1, h.rollDur || .24); } // a roll right after a roll starts from the weight it had (no jump)
  F.rE += dt; // (slain while getting up from a roll: the roll ends first, then the fall)
  // gathering: kneel down (the clip's first 15%), work with the hands (its middle, back and forth), and rise as it fades when the work ends
  const K = C.Gather_Kneel; if (K && h.work && !h.dead) F.kE = (F.kE >= 0 ? F.kE : 0) + dt; else F.kE = -1;
  // the roll: the dive and the roll on the ground during the dash (55% of the clip), getting up in .35 s after it while the clip fades
  let c = null, t = 0, w = 0;
  if (F.dE >= 0 && C.Death01) { c = C.Death01; t = F.dE / c.dur; w = spring(F.w, 1, 14, dt); }
  else if (C.Roll && F.rE < F.rD + .35) { c = C.Roll; t = F.rE < F.rD ? .55 * F.rE / F.rD : .55 + .45 * (F.rE - F.rD) / .35; w = Math.max(smooth(F.rE / .04), F.w0 || 0) * (1 - smooth((t - .7) / .3)); F.w[0] = w; F.w[1] = 0; }
  else if (F.kE >= 0) { c = K; const x = F.kE / K.dur; t = x < KNEEL[0] ? x : KNEEL[0] + (KNEEL[1] - KNEEL[0]) * (1 - Math.abs(((x - KNEEL[0]) / (KNEEL[1] - KNEEL[0]) % 2) - 1)); w = spring(F.w, 1, 9, dt); }
  else { w = spring(F.w, 0, 14, dt); c = F.c; t = c === K && F.t >= KNEEL[1] - .01 ? F.t + dt / K.dur * 1.5 : F.t; } // after the work: getting up while it fades (from where it was)
  F.c = c; F.t = t; if (!c || w < .002) return false;
  for (let i = 0; i < nb; i++) clipQ1(c, t, i, nb, F.d[i]);
  // the crossbow is not in a hand: it goes along with the chest
  const A = R.hold === 'aim' && R.aimer, ch = R.b.J_Bip_C_UpperChest;
  if (A && ch) { R.root.updateMatrixWorld(true); _fq3.copy(R.root.getWorldQuaternion(_fq2).invert().multiply(ch.getWorldQuaternion(_fq))); R.root.worldToLocal(ch.getWorldPosition(_fp1)); }
  for (let i = 0; i < nb; i++) {
    const n = D.bones[i], b = R.b[n], r = R.rest[n]; if (!b) continue; const p = R.cpar[i];
    if (p < 0) _fq.copy(F.d[i]); else _fq.copy(F.d[p]).invert().multiply(F.d[i]); // E: the turn relative to the parent's
    _fq2.copy(r.Rwi).multiply(_fq).multiply(r.Rw); _fq.copy(r.q0).multiply(_fq2); b.quaternion.slerp(_fq, w);
  }
  if (F.sT < .1) { F.sT += dt; const k = smooth(F.sT / .1); for (let i = 0; i < nb; i++) { const b = R.b[D.bones[i]]; if (b) { _fq.copy(b.quaternion); b.quaternion.slerpQuaternions(F.snap[i], _fq, k); } } } // a roll on a roll: from the last pose, over .1 s
  for (let i = 0; i < nb; i++) { const b = R.b[D.bones[i]]; if (b) F.last[i].copy(b.quaternion); }
  const hp = R.b.J_Bip_C_Hips.position; hp.x += (R.hipsX0 - hp.x) * w; hp.y += (R.hips0 - .015 + clipY1(c, t) / 1000 * R.hips0 / D.hip0 - hp.y) * w;
  if (A && ch) { R.root.updateMatrixWorld(true); const q2 = R.root.getWorldQuaternion(_fq2).invert().multiply(ch.getWorldQuaternion(_fq)), dq = q2.multiply(_fq3.invert()), p2 = R.root.worldToLocal(ch.getWorldPosition(_fp));
    A.position.sub(_fp1).applyQuaternion(dq).add(p2); A.quaternion.premultiply(dq); }
  return true;
}

// --- hero clips, baked in the world builder's skeleton tab (models/anim/heroes/<class>.json, 30 fps): per clip and frame the turn of each bone
// relative to its rest, in the character's axes and relative to its parent (int16 xyzw), and the hips' offset from rest (int16 mm).
// Near the camera a hero plays only these clips; on top of them the automation stays: planted feet while standing, the knock turned
// toward the blow, the held weapon and shield pointing as in STYLE. Without the file (or HERO.on = false) the heroes move as above.
// The game reads the file on every page load (no cache), so a clip baked again shows after a reload.
export const HERO = { on: true, d: {} }; // d[class]: the clips once loaded; null while loading, or when the file is missing or broken
const i16 = s => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new Int16Array(u.buffer); };
const LEG = /^J_Bip_[LR]_(UpperLeg|LowerLeg|Foot|ToeBase)$/, ARMB = /^J_Bip_[LR]_(Shoulder|UpperArm|LowerArm|Hand)$/;
function loadHero(c) {
  if (c in HERO.d) return; HERO.d[c] = null;
  fetch(base + 'anim/heroes/' + c + '.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).catch(() => null).then(d => {
    if (!d || !d.clips || !Array.isArray(d.bones) || !d.bones.includes('J_Bip_C_Hips')) return;
    const nb = d.bones.length, C = {}, by = {};
    for (const k in d.clips) { const c = d.clips[k]; let q, o;
      try { q = i16(c.q); o = i16(c.off); } catch (e) { console.warn('hero clip', k, e.message); continue; }
      if (!(c.n > 1) || !(c.dur > 0) || q.length !== c.n * nb * 4 || o.length !== c.n * 3) { console.warn('hero clip', k, 'wrong size'); continue; }
      const x = c.extras || {}; C[k] = { n: c.n, dur: c.dur, q: Float32Array.from(q, v => v / 32767), o: Float32Array.from(o, v => v / 1000), atk: x.attack > 0 ? x.attack : .3 }; // atk: the blow's length in s (a punch: .3)
      if (typeof x.scenario === 'string' && x.scenario.startsWith('attack:')) by[x.scenario.slice(7)] = C[k]; }
    if (C.idle && C.run) HERO.d[c] = { bones: d.bones, C, by, leg: d.bones.map(n => LEG.test(n)), arm: d.bones.map(n => ARMB.test(n)), hips: d.bones.indexOf('J_Bip_C_Hips') };
    else console.warn('hero clips', c, 'need idle and run');
  }).catch(e => console.warn('hero clips', c, e.message));
}
const _h0 = new THREE.Quaternion(), _h1 = new THREE.Quaternion(), _h2 = new THREE.Quaternion(), _hv = new THREE.Vector3();
function heroQ(c, t, i, nb, out) { // bone i of clip c at t seconds (held at the ends), between frames
  const x = Math.min(Math.max(t / c.dur, 0), 1) * (c.n - 1), f0 = Math.min(Math.floor(x), c.n - 2), a = x - f0, q = c.q, o = (f0 * nb + i) * 4, p = o + nb * 4;
  return out.set(q[o], q[o + 1], q[o + 2], q[o + 3]).slerp(_h2.set(q[p], q[p + 1], q[p + 2], q[p + 3]), a).normalize();
}
function heroO(c, t, out) { const x = Math.min(Math.max(t / c.dur, 0), 1) * (c.n - 1), f0 = Math.min(Math.floor(x), c.n - 2), a = x - f0, o = c.o, i = f0 * 3, j = i + 3;
  return out.set(o[i] + (o[j] - o[i]) * a, o[i + 1] + (o[j + 1] - o[i + 1]) * a, o[i + 2] + (o[j + 2] - o[i + 2]) * a); }
const loopT = (c, t) => (t % c.dur + c.dur) % c.dur;
// which clip a blow plays: fists (punch, punchL), else the style's or the class's attack; the Poacher's stab borrows the right punch
export function heroAttack(R, h) {
  const D = HERO.d[R.c]; if (!D) return null;
  if (R.bare) return D.C[h.punchL ? 'punchL' : 'punch'] || D.C.punch || null;
  return D.by[h.style || R.c] || (h.style === 'poachStab' ? D.C.punch : null) || D.by[R.c] || null;
}
// the clips near the camera: the file is here and the hero holds its pieces in the hands (canFall asks the same)
const useHero = (R, h) => !!(HERO.on && HERO.d[R.c] && R.hold === 'hand' && !h.far);
const heroQs = n => Array.from({ length: n }, () => new THREE.Quaternion());
function heroFade(S, d) { if (S.fresh) return; for (let i = 0; i < S.last.length; i++) S.snap[i].copy(S.last[i]); S.snapO.copy(S.lastO); S.fT = 0; S.fD = d; } // (nothing shown yet: nothing to fade from)
function heroLoc(R, D, i, out) { const r = R.rest[D.bones[i]]; return out.copy(r.Rwi).multiply(R.hs.V[i]).multiply(r.Rw).premultiply(r.q0); } // real local: q0 * Rest^-1 * V * Rest
// the roll and the push in their clips: the dash (.24 s, .34 s; the game's own roll length is mapped onto it), then .35 s of getting up, then .3 s of fading out
// (the rest of the recording only stands); walking or a blow after the dash fades them out at once (.15 s)
const ROLL_DASH = .24, PUSH_DASH = .34, FULL_UP = .35, FULL_OUT = .3;
function heroAnim(R, h, speed, dt, k) {
  const D = HERO.d[R.c], C = D.C, nb = D.bones.length;
  const S = R.hs || (R.hs = { V: heroQs(nb), last: heroQs(nb), snap: heroQs(nb), fresh: true, O: new THREE.Vector3(), lastO: new THREE.Vector3(), snapO: new THREE.Vector3(), fT: 9, fD: .1,
    ct: 0, ru: 0, lw: [0, 0], ww: [0, 0], ac: null, at: 0, tail: 9, lk: 0, bare: R.bare, hitN: h.hitN || 0, hE: 9, hy: new THREE.Quaternion(), rN: h.rollN || 0, rE: 9, rD: ROLL_DASH, pu: !!h.push, pE: 9, fk: 1, dE: h.dead ? 99 : -1, aRec: null });
  if (S.aRec === null) { R.g.updateMatrixWorld(true); _h1.copy(R.g.getWorldQuaternion(_h0).invert().multiply(R.root.getWorldQuaternion(_h2))).invert(); _hv.set(0, 0, 3).applyQuaternion(_h1); S.aRec = Math.atan2(_hv.x, _hv.z); } // the recorded knock came from (0, 0, 3) in the hero's own space
  const V = S.V, O = S.O;
  if (S.bare !== R.bare) { S.bare = R.bare; heroFade(S, .15); } // weapon in or out of the hands
  // base: standing (the idle clip by time) or running (the run clip in step with the speed: one loop is one stride of 4.4 m/s x its length, so the feet do not slide)
  S.ct += dt; const mv = speed > .3 && !h.dead;
  R.runS = (R.runS || 0) + (Math.min(1, speed / 3) - (R.runS || 0)) * (1 - Math.exp(-dt * 9)); // (plantFeet's step height)
  if (mv) { S.ru = (S.ru + dt * speed / (4.4 * C.run.dur)) % 1; // the clip starts at a step of the right foot, as the feet's own cycle (gait.u 0):
    if (R.gait && R.gait.moving) { const d = ((R.gait.u - S.ru) % 1 + 1.5) % 1 - .5; S.ru = ((S.ru + d * (1 - S.lw[0])) % 1 + 1) % 1; } } // in step with the planted feet while those still count (starting, stopping)
  const lw = spring(S.lw, mv ? 1 : 0, 11, dt), ww = C.work ? spring(S.ww, h.work && !h.dead ? 1 : 0, 9, dt) : 0, ti = loopT(C.idle, S.ct), tr = S.ru * C.run.dur;
  for (let i = 0; i < nb; i++) { heroQ(C.idle, ti, i, nb, V[i]); if (lw > .001) V[i].slerp(heroQ(C.run, tr, i, nb, _h0), lw); }
  heroO(C.idle, ti, O); if (lw > .001) O.lerp(heroO(C.run, tr, _hv), lw);
  if (ww > .001) { const tw = loopT(C.work, S.ct); for (let i = 0; i < nb; i++) V[i].slerp(heroQ(C.work, tw, i, nb, _h0), ww); O.lerp(heroO(C.work, tw, _hv), ww); } // gathering: kneel and work (the whole body)
  // empty hands: the arms in the fists' guard (the first frame of the punch)
  if (R.bare && C.punch && ww < 1) for (let i = 0; i < nb; i++) if (D.arm[i]) V[i].slerp(heroQ(C.punch, 0, i, nb, _h0), 1 - ww);
  // a blow: its clip at k x the blow's length; after it the clip plays on to its end while it fades. Running, the legs keep running (the hips mostly too)
  const A = k > 0 && !h.work && !h.dead ? heroAttack(R, h) : null;
  if (A) { if (A !== S.ac || k < S.lk - .05 || S.tail < 9 && S.tail > 0) heroFade(S, .07); S.ac = A; S.at = Math.min(k * A.atk, A.dur); S.tail = 0; S.lk = k; } // a new blow (or the next one of a combo) starts from the pose it was in
  else if (S.ac) { S.tail += dt; S.at += dt; S.lk = 0; if (S.tail > .35 || S.at >= S.ac.dur || h.work || h.dead) { S.ac = null; S.tail = 9; } }
  if (S.ac) { const w = A ? 1 : 1 - smooth(S.tail / .35);
    for (let i = 0; i < nb; i++) V[i].slerp(heroQ(S.ac, S.at, i, nb, _h0), w * (D.leg[i] ? 1 - lw : i === D.hips ? 1 - .7 * lw : 1));
    O.lerp(heroO(S.ac, S.at, _hv), w * (1 - lw)); }
  // a knock: the hit clip's turn from its first frame, turned toward where the blow came from (the clip was recorded with a blow from the front: aRec)
  if ((h.hitN || 0) !== S.hitN) { S.hitN = h.hitN || 0; S.hE = 0; const dx = h.hitX || 0, dz = h.hitZ || 0; let a = 0;
    if (dx || dz) { _hv.set(dx, 0, dz).applyQuaternion(R.root.getWorldQuaternion(_h1).invert()); a = Math.atan2(_hv.x, _hv.z) - S.aRec; } S.hy.setFromAxisAngle(UPY, a); }
  S.hE += dt;
  if (C.hit && S.hE < C.hit.dur && !h.dead) { const hw = 1 - smooth((S.hE / C.hit.dur - .7) / .3);
    for (let i = 0; i < nb; i++) { if (D.leg[i]) continue; heroQ(C.hit, 0, i, nb, _h1).invert(); heroQ(C.hit, S.hE, i, nb, _h0).multiply(_h1);
      _h0.premultiply(S.hy).multiply(_h1.copy(S.hy).invert()); V[i].premultiply(_h1.identity().slerp(_h0, hw)); } }
  // the whole body: the roll (its dash mapped onto the game's), the shoulder push, and the death (held at its last frame until the respawn)
  if ((h.rollN || 0) !== S.rN) { S.rN = h.rollN || 0; S.rE = 0; S.rD = Math.max(.1, h.rollDur || ROLL_DASH); S.fk = 1; heroFade(S, .06); }
  if (!!h.push !== S.pu) { S.pu = !!h.push; if (S.pu) { S.pE = 0; S.fk = 1; heroFade(S, .06); } }
  S.rE += dt; S.pE += dt; if (h.dead) { if (S.dE < 0) { S.dE = 0; heroFade(S, .1); } else S.dE += dt; } // (slain mid-blow: the fall from the pose it was in)
  else if (S.dE >= 0) { S.dE = -1; S.fT = S.fD; S.ac = null; S.tail = 9; S.hE = S.rE = S.pE = 9; } // respawned (a teleport): standing at once
  let F = null, ft = 0, fw = 0;
  if (S.dE >= 0 && C.death) { F = C.death; ft = S.dE; fw = smooth(S.dE / .08); }
  else { let dash = 0;
    if (C.roll && (ft = S.rE < S.rD ? ROLL_DASH * S.rE / S.rD : ROLL_DASH + S.rE - S.rD) < ROLL_DASH + FULL_UP + FULL_OUT) { F = C.roll; dash = ROLL_DASH; }
    else if (C.push && (ft = S.pE) < PUSH_DASH + FULL_UP + FULL_OUT) { F = C.push; dash = PUSH_DASH; }
    if (F) { if (ft > dash && (A || mv)) S.fk = Math.max(0, S.fk - dt / .15); fw = (1 - smooth((ft - dash - FULL_UP) / FULL_OUT)) * S.fk; } }
  if (F && fw > 0) { for (let i = 0; i < nb; i++) V[i].slerp(heroQ(F, ft, i, nb, _h0), fw); O.lerp(heroO(F, ft, _hv), fw); } else fw = 0;
  // a change that would jump (a new blow, the weapon away, a roll): from the last frame's pose
  if (S.fT < S.fD) { S.fT += dt; const w = smooth(S.fT / S.fD); for (let i = 0; i < nb; i++) V[i].copy(_h0.copy(S.snap[i]).slerp(V[i], w)); O.lerpVectors(S.snapO, O, w); }
  for (let i = 0; i < nb; i++) S.last[i].copy(V[i]); S.lastO.copy(O); S.fresh = false;
  // onto the rig: real locals q0 * Rest^-1 * V * Rest (Rest: the bone's rest turn in the character's frame)
  for (const n in R.rest) R.b[n].quaternion.copy(R.rest[n].q0);
  for (let i = 0; i < nb; i++) if (!D.leg[i] && R.b[D.bones[i]]) heroLoc(R, D, i, R.b[D.bones[i]].quaternion);
  R.b.J_Bip_C_Hips.position.set(R.hipsX0 + O.x, R.hips0 + O.y, R.hipsZ0 + O.z);
  // legs: standing they keep the feet planted (small steps when the body turns); running, kneeling, rolling and falling they come from the clips
  const ph = plantFeet(R, h, speed, dt), legW = ph === false ? 1 : Math.max(lw, ww, fw);
  for (let i = 0; i < nb; i++) if (D.leg[i] && R.b[D.bones[i]]) { heroLoc(R, D, i, _h1); R.b[D.bones[i]].quaternion.slerp(_h1, legW); }
  if (fw > .5 && R.gait) R.gait.reset = 1; // after a roll or a death the feet are planted again
  R.phase = S.ru * Math.PI * 2; R.act = null;
  // the held pieces point as in STYLE (the arms bring them there); in a roll or a fall they stay as they are in the hand
  const St = R.bare ? null : STYLE[h.style] || STYLE[R.c];
  if (St && St.W && fw < .5) { const kk = A ? k : 0, [up, down] = St.hold ? [kk < .25 ? smooth(kk / .25) : 1 - smooth((kk - .8) / .2), 0] : beats(kk, St.hit);
    R.root.updateMatrixWorld(true);
    if (R.weapon) point(R, R.weapon, _q3.slerpQuaternions(St.W[0], St.W[1], up).slerp(St.W[2], down));
    if (R.offhand) { _q3.slerpQuaternions(St.O[0], St.O[1], up); if (St.left === 'lantern') _q3.multiply(_qs.setFromEuler(_e.set(-Math.cos(R.phase) * lw * .25, 0, Math.sin(R.phase * .5) * .05 * lw))); point(R, R.offhand, _q3); } }
}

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
    // legs at rest in root space: where each ankle stands and how long the bones are (for the foot planting below)
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), P = n => R.b[n].getWorldPosition(new THREE.Vector3()).applyMatrix4(inv);
    D.leg = {}; for (const s of ['L', 'R']) { const h = P(`J_Bip_${s}_UpperLeg`), k = P(`J_Bip_${s}_LowerLeg`), a = P(`J_Bip_${s}_Foot`); D.leg[s] = { x: a.x, z: a.z, y: a.y, a: h.distanceTo(k), b: k.distanceTo(a) }; }
  }
  R.rest = D.rest; R.hips0 = D.hips; R.hipsX0 = R.b.J_Bip_C_Hips.position.x; R.hipsZ0 = R.b.J_Bip_C_Hips.position.z; loadHero(c);
  root.traverse(o => { if (o.isMesh) o.raycast = () => {}; });
  const hit = new THREE.Mesh(new THREE.CapsuleGeometry(.35, 1.1, 2, 6), new THREE.MeshBasicMaterial({ visible: false })); hit.position.y = .95; g.add(hit); R.hit = hit;
  R.skinParent = (R.parts.lijf_romp || root).parent;
  // 'aim': the crossbow is held in front, both hands go to its grips; 'hand': weapon and shield ride the hand sockets
  R.aimer = new THREE.Group(); root.add(R.aimer); R.hold = D.M.hold; R.knives = !!D.M.knives; R.swing = 0;
  // a small lantern at the belt: the hero's own light follows it
  const lan = new THREE.Mesh(new THREE.CylinderGeometry(.045, .05, .12, 6), new THREE.MeshBasicMaterial({ color: 0xffc070 }));
  (R.b.belt_socket || root).add(lan); lan.position.set(.06, -.1, -.08); g.userData.lantern = R.lan = lan;
  return { g, mats: R.mats, rig: R, phase: 0 };
}

// a throwing knife in a hand socket: grip in the fist, the blade out past the thumb; a bit longer per tier.
// The 3D knife per tier is models/werpmes_<t>.glb (point +Y, an empty 'grip' node in the handle); until it is here (or if it fails) a plain knife is made here.
const KG = { g: new Map(), n: 0 };
function knifeGlb(t) {
  if (!KG.g.has(t)) { KG.g.set(t, null); get('werpmes_' + t).then(g => { if (!g) return; KG.g.set(t, g); KG.n++; for (const R of rigs) if (R.knives && R.dressed) dressRig(...R.dressed); if (onTier) onTier(); }); } // every Poacher rig is dressed again at once (also where no onTier is set, as in the wiki viewer)
  return KG.g.get(t);
}
const KN = { blade: new THREE.BoxGeometry(.034, .17, .008).translate(0, .14, 0), grip: new THREE.CylinderGeometry(.014, .016, .1, 6), guard: new THREE.BoxGeometry(.06, .012, .016).translate(0, .052, 0) };
// ik: a knife item (Hunter's Knives...): its model in both hands, at its own length, until it is here the knife of the tier
function knifePiece(R, s, t, ik) {
  const IM = itemMeta(ik), IG = IM && itemGlb(ik, IM), G = IG ? null : knifeGlb(t), key = 'knife' + s + (IG ? ':' + ik : t + (G ? 'g' : '')); if (R.pieces[key]) return R.pieces[key];
  const sock = R.b[HELD[s === 'R' ? 'weapon' : 'offhand']]; if (!sock) return null;
  const m = new THREE.Group();
  if (IG) m.add(itemModel(R, IG, IM)); // point along +Y and the grip at the origin, like the knife of the tier
  else if (G) { // the 3D knife: its grip node on the socket, the point along +Y like the plain one
    const src = G.scene.clone(true); src.traverse(o => { if (o.isMesh) { if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals(); o.material = toLambert(o.material, R.glow); } });
    src.updateMatrixWorld(true); const gn = src.getObjectByName('grip'), gp = gn ? gn.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(0, .0476, 0);
    src.position.sub(gp); m.add(src);
  } else {
    const mat = c => { const L = new THREE.MeshLambertMaterial({ color: c, emissive: new THREE.Color(c).multiplyScalar(R.glow * .6) }); L.userData.base = L.emissive.clone(); return L; }, steel = mat(t > 2 ? 0xe8e0b8 : 0xc8ccd0), wood = mat(0x3a2a1c);
    m.add(new THREE.Mesh(KN.blade, steel), new THREE.Mesh(KN.grip, wood), new THREE.Mesh(KN.guard, steel));
  }
  R.root.updateMatrixWorld(true); m.scale.setScalar((IG ? 1 : 1 + .08 * (t - 1)) / sock.getWorldScale(_v).x * R.g.getWorldScale(_v2).x);
  const hold = new THREE.Group(); hold.add(m); sock.add(hold); setHold(m, hold); m.userData.tier = t;
  m.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; o.raycast = () => {}; R.mats.push(o.material); } o.layers.mask = R.g.layers.mask; });
  return R.pieces[key] = m;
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
    if (sock) { const G = D.M.grip[slot + use] || D.M.grip[slot], hold = new THREE.Group(), tw = new THREE.Group(); tw.rotation.set(G[0], G[1], G[2]); tw.add(m); hold.add(tw); sock.add(hold); setHold(m, hold); } // the piece keeps its own (quantized) transform
    else { R.aimer.add(m); m.userData.gripL = m.getObjectByName('greep_L'); }
  }
  m.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; o.raycast = () => {}; R.mats.push(o.material); } });
  m.layers.mask = R.g.layers.mask; m.traverse(o => { o.layers.mask = R.g.layers.mask; });
  m.userData.tier = use;
  return R.pieces[key] = m;
}

// code: RU.gearCode (tier per visible slot). The weapon always shows: no set weapon = the tier-1 model, untinted.
// wkey: the item model keys (itemKey) { w: weapon, o: off-hand, h: head }, or only the weapon's as a string. A loaded weapon or off-hand model
// replaces the class piece in the hand; a loaded head model replaces the set's helm too (until it is loaded the set's helm shows)
export function dressRig(h, code, wkey, bare) { // bare: no weapon at all, empty hands (fists)
  const R = h.rig; if (!R) return;
  const K = wkey && typeof wkey === 'object' ? wkey : { w: wkey }, has = k => k && IT.glb.has(k) ? 1 : 0;
  const inSlot = (k, s) => { const m = itemMeta(k); return k && (!IT.list || (m && m.slot === s)) ? k : ''; }; /* a key from another player only counts for its own slot */
  const kw = inSlot(K.w, 'weapon'), ko = inSlot(K.o, 'offhand'), kh = inSlot(K.h, 'head');
  const key = (code || '') + '|' + (bare ? '-' : kw) + '|' + ko + '|' + kh + '|' + has(kw) + has(ko) + has(kh) + (IT.list ? 1 : 0) + (ready[R.c] && ready[R.c].M.knives ? '|k' + KG.n : '');
  R.dressed = [h, code, K, bare]; if (R.code === key) return; R.code = key; // dressed again once the item list or a model is here
  const D = ready[R.c];
  for (const k in R.pieces) R.pieces[k].visible = false; R.weapon = R.offhand = null; R.bare = !!bare; rigs.add(R);
  for (const ch of code || '') if (+ch > 1 && D.M.tiers.includes(+ch) && !D.tiers[+ch]) loadTier(R.c, +ch);
  for (const p in R.parts) R.parts[p].visible = true;
  CODE_SLOTS.forEach((slot, i) => {
    const t = +(code || '')[i] || 0, ik = slot === 'offhand' ? ko : slot === 'head' ? kh : '';
    if (!VAK[slot] || (!t && slot !== 'weapon' && !ik) || ((slot === 'weapon' || slot === 'offhand') && bare)) return; // fists: no off-hand either (a shield or lantern would sit in front of the face)
    if (D.M.knives && (slot === 'weapon' || slot === 'offhand')) { if (slot === 'offhand') return; const kt = Math.max(1, Math.min(3, t)); // a knife in each hand (the off-hand slot holds no model)
      const kk = /knife|knives/.test(kw) ? kw : ''; R.weapon = knifePiece(R, 'R', kt, kk); R.offhand = knifePiece(R, 'L', kt, kk); for (const m of [R.weapon, R.offhand]) if (m) m.visible = true; return; }
    const m = (slot === 'weapon' && kw && itemPiece(R, kw)) || (ik && itemPiece(R, ik)) || (t || slot === 'weapon' ? piece(R, slot, Math.max(1, t)) : null); if (!m) return; m.visible = true;
    const u = m.userData.tier, col = u === t || !t || m.userData.item ? 0xffffff : TINT[t] || 0xffffff; // a lower tier standing in (still loading) is tinted, an item model never
    m.traverse(o => { if (o.isMesh) o.material.color.setHex(col); });
    const hides = m.userData.item ? (slot === 'head' && !HAIR_SHOWS.has(m.userData.item) ? ['haar'] : []) : [].concat(D.M.hide[slot] || [], (D.M.hideT && D.M.hideT[slot + u]) || []);
    for (const hide of hides) if (R.parts[hide]) R.parts[hide].visible = false;
    if (slot === 'weapon') R.weapon = m; if (slot === 'offhand') R.offhand = m;
  });
  R.lan.visible = !(R.offhand && ((STYLE[R.c] || {}).left === 'lantern' || /lantern|torch/.test(R.offhand.userData.item || ''))); // a lantern or torch in the hand replaces the one at the belt (the light still follows the belt)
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

// --- legs: in a gait cycle each foot is planted on the ground (it stays where it landed while the body moves over it)
// or swings to where it lands next; two-bone IK bends the knee forward. Standing still the feet stay put and take a
// small step when the body turned or drifted away from them. Far-away heroes and dashes use the simple swing.
const _g6 = new THREE.Vector3(), _g0 = new THREE.Vector3(), _g1 = new THREE.Vector3(), _g2 = new THREE.Vector3(), _g3 = new THREE.Vector3(), _g4 = new THREE.Vector3(), _g5 = new THREE.Vector3(), _gq = new THREE.Quaternion(), _gq2 = new THREE.Quaternion(), _gq3 = new THREE.Quaternion(), _ge = new THREE.Euler();
const smooth = x => x < 0 ? 0 : x > 1 ? 1 : x * x * (3 - 2 * x);
function aimBone(bone, child, target) { // turn a bone so its child lies on the line to target (world)
  const bp = bone.getWorldPosition(_g1), a = child.getWorldPosition(_g2).sub(bp).normalize(), b = _g3.copy(target).sub(bp).normalize();
  if (a.lengthSq() < 1e-8 || b.lengthSq() < 1e-8) return;
  _gq.setFromUnitVectors(a, b); const pw = bone.parent.getWorldQuaternion(_gq2).invert(), bw = bone.getWorldQuaternion(_gq3);
  bone.quaternion.copy(pw.multiply(_gq).multiply(bw)); bone.updateMatrixWorld(true);
}
function legIK(R, s, T, pitch) { // T: where the ankle should be (world); pitch: toes up (-) / down (+) in the character's frame
  const up = R.b[`J_Bip_${s}_UpperLeg`], lo = R.b[`J_Bip_${s}_LowerLeg`], ft = R.b[`J_Bip_${s}_Foot`], L = ready[R.c].leg[s], k = R.gait.ws;
  const a = L.a * k, b = L.b * k, H = up.getWorldPosition(_g4), n = _g5.copy(T).sub(H), d0 = Math.max(1e-4, n.length()); n.normalize();
  // soft reach: the leg never snaps straight (a nearly straight knee would flick from frame to frame)
  const da = (a + b) * .9, sf = (a + b) - da, d = d0 < da ? d0 : da + sf * (1 - Math.exp(-(d0 - da) / sf));
  const x = (a * a - b * b + d * d) / (2 * d), hh = Math.sqrt(Math.max(0, a * a - x * x));
  const rq = R.root.getWorldQuaternion(_gq3), pole = _g0.set(Math.sign(L.x) * .15, 0, 1).applyQuaternion(rq); pole.addScaledVector(n, -pole.dot(n)).normalize();
  const K = pole.multiplyScalar(hh).addScaledVector(n, x).add(H), A = _g6.copy(n).multiplyScalar(d).add(H);
  aimBone(up, lo, K); aimBone(lo, ft, A);
  // the foot keeps its rest turn in the character's frame (flat on the ground), plus the toe pitch
  const want = R.root.getWorldQuaternion(_gq).multiply(_gq2.setFromEuler(_ge.set(pitch, 0, 0, 'YXZ'))).multiply(R.rest[`J_Bip_${s}_Foot`].Rw);
  ft.quaternion.copy(lo.getWorldQuaternion(_gq3).invert().multiply(want));
}
// a foot is planted for 42% of the cycle (duty; a short flight in between, as in a jog), steps short enough for the leg to reach; returns the cycle phase (radians) for the arms and body; false = not done here (use the simple swing)
function plantFeet(R, h, speed, dt) {
  const Lg = ready[R.c].leg;
  if (!Lg || h.far || h.air || speed > 8 || !(dt >= 0)) { if (R.gait) { R.gait.reset = 1; R.gait.moving = false; R.gait.v.set(0, 0, 0); } return false; } // (a teleport keeps its speed: see below)
  dt = Math.max(dt, 1e-4); // a paused frame (dt 0) keeps the feet where they are
  R.g.updateMatrixWorld(true);
  const G = R.gait || (R.gait = { u: 0, lead: new THREE.Vector3(), ws: R.root.getWorldScale(new THREE.Vector3()).x, v: new THREE.Vector3(), last: new THREE.Vector3(), reset: 1, moving: false,
    f: { L: { P: new THREE.Vector3(), lift: new THREE.Vector3(), land: new THREE.Vector3(), cur: new THREE.Vector3(), st: true, step: -1 }, R: { P: new THREE.Vector3(), lift: new THREE.Vector3(), land: new THREE.Vector3(), cur: new THREE.Vector3(), st: true, step: -1 } } });
  const ws = G.ws, pos = R.root.getWorldPosition(_g0), ground = pos.y;
  const home = (s, out) => out.set(Lg[s].x, 0, Lg[s].z).applyMatrix4(R.root.matrixWorld).setY(ground);
  if (G.last.distanceTo(pos) > .5 + 12 * dt) G.reset = 1; // teleport, blink, a peer that jumped (faster than 12 m/s): plant both feet again instead of a burst of speed
  if (G.reset) { G.reset = 0; G.fresh = 1; G.last.copy(pos); G.moving = false; for (const s of ['L', 'R']) { home(s, G.f[s].P); G.f[s].st = true; G.f[s].step = -1; } }
  G.v.lerp(_g1.set((pos.x - G.last.x) / dt, 0, (pos.z - G.last.z) / dt), 1 - Math.exp(-dt * 12)); G.last.copy(pos);
  const sp = G.v.length(), run = R.runS, moving = sp > .25 && speed > .05;
  const f = .8 + .2 * Math.max(sp, 1), duty = .42, reach = (Lg.L.a + Lg.L.b) * ws;
  if (moving && !G.moving) { // start walking with the foot that is furthest behind
    const dL = home('L', _g2).distanceTo(G.f.L.P), dR = home('R', _g2).distanceTo(G.f.R.P);
    G.u = dL >= dR ? .5 : 0; // that foot is just off the ground, the other one just planted
    for (const s of ['L', 'R']) { const F = G.f[s]; if (F.step >= 0) F.P.copy(F.cur).setY(ground); F.st = true; F.step = -1; } // a small step in place ends where the foot is now
    if (G.fresh) for (const s of ['L', 'R']) home(s, G.f[s].P).addScaledVector(G.v, duty / f * .5); // already running (teleport): plant where a running foot lands
  }
  if (!moving && G.moving) for (const s of ['L', 'R']) { const F = G.f[s]; if (!F.st) { F.st = true; F.step = 0; F.lift.copy(F.cur); F.p0 = F.pitch || 0; } } // a foot in the air finishes as a small step
  G.moving = moving; G.fresh = 0;
  if (moving) G.u = (G.u + f * dt) % 1;
  const lead = G.lead.copy(G.v).multiplyScalar(duty / f * .5);
  let stepping = false; for (const s of ['L', 'R']) if (G.f[s].step >= 0) stepping = true;
  for (const s of ['L', 'R']) {
    const F = G.f[s], p = s === 'L' ? G.u : (G.u + .5) % 1, ank = Lg[s].y * ws;
    let T, pitch = 0;
    if (moving) {
      home(s, F.land).add(lead);
      const st = p < duty;
      if (st && !F.st) F.P.copy(F.land).setY(ground); // touch down
      if (!st && F.st) F.lift.copy(F.P);               // lift off
      F.st = st;
      if (st) T = _g2.copy(F.P);
      else { const t = (p - duty) / (1 - duty), e = smooth(t); T = _g2.copy(F.lift).lerp(F.land, e); T.y = ground + Math.sin(Math.PI * t) * (.07 + .11 * run) * ws; pitch = Math.sin(Math.PI * t) * (.45 * run + .2); }
    } else {
      // standing: a foot that drifted from its place steps back under the body (one foot at a time)
      if (F.step < 0 && !stepping && (home(s, _g3).distanceTo(F.P) > .2 * ws || Math.abs(F.P.y - ground) > .25 * ws)) { F.step = 0; F.lift.copy(F.P); stepping = true; }
      if (F.step >= 0) {
        F.step += dt / .24; home(s, F.land); const t = Math.min(1, F.step);
        T = _g2.copy(F.lift).lerp(F.land, smooth(t)); T.y += Math.sin(Math.PI * t) * .06 * ws; pitch = Math.sin(Math.PI * t) * .25 + (F.p0 || 0) * (1 - smooth(t)); // from where it was (also in the air) down to its place
        if (t >= 1) { F.P.copy(F.land); F.step = -1; F.p0 = 0; }
      } else T = _g2.copy(F.P);
    }
    // never stretch past the leg (a teleport, a leap, a hard knock-back): plant it under the body again
    const hip = R.b[`J_Bip_${s}_UpperLeg`].getWorldPosition(_g4);
    if (F.st && F.step < 0 && hip.distanceTo(_g3.copy(F.P).setY(F.P.y + ank)) > reach * 1.4) { home(s, F.P); T = _g2.copy(F.P); }
    F.cur.copy(T); F.pitch = pitch; T.y += ank;
    legIK(R, s, T, pitch);
  }
  return G.u * Math.PI * 2;
}

// --- an attack in beats, so a blow reads: a fast wind-up that slows into the top, a short held beat (anticipation),
// the strike that speeds up and lands on the game's hit moment c, a follow-through past the target, then recovery.
// returns [up, down] weights for the poses in STYLE
export function beats(k, c = .45) {
  if (!(k > 0)) return [0, 0];
  const w = c * .35, hold = c * .55;
  if (k < w) return [1 - (1 - k / w) ** 3, 0];
  if (k < hold) return [1 + .08 * smooth((k - w) / (hold - w)), 0];
  if (k < c) { const t = (k - hold) / (c - hold), e = .45 * t + .55 * t * t; return [1.08 * (1 - e), 1.1 * e]; }
  if (k < c + .15) return [0, 1.1 - .1 * smooth((k - c) / .15)];
  return [0, 1 - smooth((k - c - .15) / (.85 - c))];
}

// --- soft changes of the upper body (start or end of a blow, fists, gathering): crossfade from the last frame's pose
const UPPER = /^J_Bip_C_(Spine|Chest|UpperChest|Neck|Head)$|^J_Bip_[LR]_(Shoulder|UpperArm|LowerArm|Hand)$/, _qf = new THREE.Quaternion();
function fadeUpper(R, key, dur, dt) {
  if (!R.upBones) { R.upBones = Object.keys(R.b).filter(n => UPPER.test(n)); R.last = R.upBones.map(() => new THREE.Quaternion()); R.snap = R.upBones.map(() => new THREE.Quaternion()); R.fT = 9; }
  if (R.fkey !== undefined && key !== R.fkey) { R.upBones.forEach((n, i) => R.snap[i].copy(R.last[i])); R.fT = 0; R.fD = dur; }
  R.fkey = key;
  if (R.fT < R.fD) { R.fT += dt; const w = smooth(R.fT / R.fD); R.upBones.forEach((n, i) => { const q = R.b[n].quaternion; _qf.copy(q); q.slerpQuaternions(R.snap[i], _qf, w); }); }
  R.upBones.forEach((n, i) => R.last[i].copy(R.b[n].quaternion));
}

// speed in m/s, attackK 0..1 while an attack plays; roll and death are done by the game on h.g
// free what one rig owns (its materials, bone textures, the lantern and the click capsule); the glTF geometry is shared
export function disposeRig(h) {
  const R = h && h.rig; if (!R) return; rigs.delete(R);
  R.g.traverse(o => { if (o.isSkinnedMesh) o.skeleton.dispose(); if (o.isMesh) o.material.dispose(); });
  R.hit.geometry.dispose(); if (R.g.userData.lantern) R.g.userData.lantern.geometry.dispose();
}
export function animateRig(h, speed, dt, attackK) {
  const R = h.rig; if (R.poseK != null) attackK = R.poseK; // poseK: hold one attack frame (testing)
  if (useHero(R, h)) return heroAnim(R, h, speed, dt, attackK > 0 ? attackK : 0); // the baked clips (above); far away the cheaper code below
  if (R.hs) { R.hs = null; R.b.J_Bip_C_Hips.position.z = R.hipsZ0; } // (back near: the clips start afresh from the counters as they are then)
  const W = h.work ? 1 : 0; if (W && R.hold === 'aim') attackK = 0; // gathering: bend over the work; the crossbow stays down
  // speed eases in and out, so starting and stopping blend instead of popping
  R.runS = (R.runS || 0) + (Math.min(1, speed / 3) - (R.runS || 0)) * (1 - Math.exp(-dt * 9)); const run = R.runS;
  R.aim = R.hold === "hand" || R.bare ? 0 : attackK > 0 ? Math.min(1, R.aim + dt * 12) : Math.max(0, R.aim - dt * 1.6);
  const aimK = Math.min(1, R.aim * 1.5), rec = attackK > 0 ? Math.sin(Math.min(1, attackK * 2.5) * Math.PI) : 0, tm = performance.now(), br = Math.sin(tm / 700) * (1 - run);
  const S = R.hold === 'hand' && !R.bare ? STYLE[h.style] || STYLE[R.c] || STYLE.turf : null, k = attackK > 0 ? attackK : 0;
  const [up, down] = !S ? [0, 0] : S.hold ? [k < .25 ? smooth(k / .25) : 1 - smooth((k - .8) / .2), 0] : beats(k, S.hit);
  const useClip = CLIPS.on && CLIPS.d && !h.far, A = useClip ? act(R, h, k, S && S.hit || (R.bare ? .3 : .45)) : (R.act = null), aw = A ? A.w : 0;
  const tw = S ? S.twist * (1 - aw) : 0; // a blow from a clip turns the body itself
  const cy = useClip ? clipPose(R, h, speed, run, dt) : 0, pb = useClip ? 0 : 1; // pb: the procedural body motion (without a clip)
  if (!useClip) R.cb = null;
  restPose(R);
  // body: weight shifts from foot to foot standing still; running, the hips turn with the legs and the chest turns back
  const u = R.gait && R.gait.moving ? R.gait.u * Math.PI * 2 : null, s = useClip ? Math.cos(R.cu * Math.PI * 2) * R.lw[0] : u == null ? 0 : Math.cos(u) * run, // with a clip the arm swing keeps the clip's step and fades out with the speed
    sway = Math.sin(tm / 1700) * (1 - run) * (1 - W);
  rot(R, 'J_Bip_C_Hips', -.03 * down * tw, -.2 * s * pb + (.12 * up - .18 * down) * tw, (.05 * sway - (u == null ? 0 : .04 * Math.sin(2 * u) * run)) * pb);
  const P = R.push = (R.push || 0) + ((h.push ? 1 : 0) - (R.push || 0)) * (1 - Math.exp(-dt * 18)); // the Man-at-Arms' shoulder push: lean in, shield shoulder first
  rot(R, 'J_Bip_C_Spine', (.08 * run + .02 * br) * pb + .3 * P + W * (.45 + .08 * Math.sin(tm / 160)) + (.14 * down - .05 * up) * tw, (s * .12 * (1 - aimK) + .2 * s) * pb - .45 * P, -.04 * sway * pb);
  rot(R, 'J_Bip_C_Chest', .03 * br * pb, -.25 * aimK); rot(R, 'J_Bip_C_Neck', -.05 * run * pb, .2 * aimK);
  R.b.J_Bip_C_Hips.position.x = R.hipsX0 + .025 * sway * pb;
  R.b.J_Bip_C_Hips.position.y = R.hips0 - .05 * W - .035 * down * tw - .015 + cy + pb * (-.045 * run + (u == null ? 0 : -.03 * run * Math.cos(4 * u - .42 * Math.PI)) + .004 * br);
  // legs: planted feet with IK, or the simple swing far away / while dashing
  const ph = plantFeet(R, h, speed, dt);
  if (ph === false) {
    R.phase += speed * dt * 2.2; const ss = Math.sin(R.phase) * Math.min(1, speed / 3);
    rot(R, 'J_Bip_L_UpperLeg', -ss * .55); rot(R, 'J_Bip_R_UpperLeg', ss * .55);
    rot(R, 'J_Bip_L_LowerLeg', Math.max(0, -Math.cos(R.phase)) * .9 * run + .05); rot(R, 'J_Bip_R_LowerLeg', Math.max(0, Math.cos(R.phase)) * .9 * run + .05);
    rot(R, 'J_Bip_L_Foot', ss * .2); rot(R, 'J_Bip_R_Foot', -ss * .2);
  } else R.phase = ph;
  const sa = ph === false ? Math.sin(R.phase) * run : s, ca = useClip && R.ca && !h.work; // arm swing: opposite to the legs; with the clips it comes from them
  if (R.bare) armsFist(R, h, sa, attackK, ca);
  else if (R.hold === 'hand') armsMelee(R, h, sa, run, S, up, down, br, ca, aw);
  else {
    // arms down first, then reach for the weapon's grips
    rot(R, 'J_Bip_L_Shoulder', 0, 0, -.1); rot(R, 'J_Bip_R_Shoulder', 0, 0, .1);
    rot(R, 'J_Bip_L_UpperArm', .2, 0, -1.25); rot(R, 'J_Bip_R_UpperArm', .2, 0, 1.25);
    rot(R, 'J_Bip_L_LowerArm', 0, -.5); rot(R, 'J_Bip_R_LowerArm', 0, .5);
    // where the weapon is: carried low across the hips, raised to the shoulder when shooting
    const A = R.aimer, bob = Math.abs(Math.cos(R.phase)) * .03 * run;
    A.position.set(-.1 + .02 * aimK, .98 + .38 * aimK + bob, .26 + .08 * aimK - rec * .06);
    A.rotation.set(.5 * (1 - aimK) - rec * .12, .5 * (1 - aimK), .2 * (1 - aimK));
    if (R.weapon && !h.far) { // hands on the grips (skipped for far-away players: nobody sees it)
      R.root.updateMatrixWorld(true);
      reach(R, 'R', R.weapon.getWorldPosition(_t1));
      const gl = R.weapon.userData.gripL; if (gl) reach(R, 'L', gl.getWorldPosition(_t2));
    }
  }
  if (h.far) { R.fkey = undefined; R.fT = 9; } // no fade from a pose remembered while far away
  else if (R.hold === 'hand' || R.bare) fadeUpper(R, (k > 0 ? 'a' + (h.style || '') : '') + (R.bare ? 'b' : '') + W, k > 0 ? .07 : .15, dt);
  if (!useClip && R.full) { R.full.rN = h.rollN || 0; R.full.dE = -1; R.full.rE = 9; } // switched off: nothing left to play when it comes back
  if (useClip && fullBody(R, h, dt) && R.gait) R.gait.reset = 1; // after a roll or a death the feet are planted again
}

// held weapon in the right hand, shield or lantern in the left. An attack has two beats: 'up' (wind up / raise) and 'down' (chop / thrust).
// The arms only bring the hands to the right place; where the shaft, shield or lantern point is set in character space, so it reads well.
const ease = x => x < 0 ? 0 : x > 1 ? 1 : x * x * (3 - 2 * x);
const UP = new THREE.Vector3(0, 1, 0), dirQ = (x, y, z) => new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(x, y, z).normalize());
const eQ = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
// hit: the moment (0-1) the game deals the blow (default .45, game3d BLOWS); the strike lands there
// W: weapon direction idle / up / down; O: offhand turn idle / up; arm: right upper arm x and z, forearm bend, each as [rest, +up, +down]; twist: chest turn
export const STYLE = { // exported for pose tests
  // Turfsteker: spade upright at the side, up behind the head, chopped down in front; shield on the forearm
  turf: { W: [dirQ(-.2, .9, .35), dirQ(-.15, .75, -.65), dirQ(.05, -.3, .95)], O: [eQ(0, .3, 0), eQ(-.2, -.1, 0)], ax: [-.15, -2.5, -.9], az: [1.2, -.5, -.2], al: [.7, .9, -.5], twist: 1, left: 'shield' },
  // Kruidenvrouw: walking staff, raised in front, then pointed at the target; the lantern hangs straight down
  herb: { W: [dirQ(-.12, 1, .2), dirQ(-.05, .95, .5), dirQ(0, .45, 1)], O: [eQ(0, 0, 0), eQ(0, 0, 0)], ax: [-.1, -1.6, -1.3], az: [1.2, -.4, -.3], al: [.55, -.1, -.45], twist: .4, left: 'lantern' },
  // the Man-at-Arms' combo: 2nd blow a flat sweep from the right across the front, 3rd a heavy chop from far behind
  turfSweep: { W: [dirQ(-.2, .9, .35), dirQ(-.9, .35, -.25), dirQ(.75, .15, .65)], O: [eQ(0, .3, 0), eQ(-.2, -.1, 0)], ax: [-.15, -1.3, -1.2], az: [1.2, -.1, -.6], al: [.7, .3, .1], twist: 1.4, left: 'shield' },
  turfHeavy: { W: [dirQ(-.2, .9, .35), dirQ(-.1, .55, -.85), dirQ(.05, -.45, .9)], O: [eQ(0, .3, 0), eQ(-.3, -.1, 0)], ax: [-.15, -2.8, -.7], az: [1.2, -.6, -.2], al: [.7, 1.1, -.6], twist: 1.3, left: 'shield', hit: .52 },
  // the Alchemist's casts: a slam (staff overhead, then its foot to the ground) and a raise (staff held high while the spell works)
  herbSlam: { W: [dirQ(-.12, 1, .2), dirQ(0, .8, -.6), dirQ(0, -.55, .85)], O: [eQ(0, 0, 0), eQ(0, 0, 0)], ax: [-.1, -2.6, -1.0], az: [1.2, -.3, -.2], al: [.55, .2, -.3], twist: .3, left: 'lantern' },
  herbRaise: { W: [dirQ(-.12, 1, .2), dirQ(0, 1, .08), dirQ(0, 1, .08)], O: [eQ(0, 0, 0), eQ(-.6, 0, 0)], ax: [-.1, -2.5, 0], az: [1.2, -.2, 0], al: [.55, -.2, 0], twist: 0, left: 'lantern', hold: 1 },
  // the Poacher's throwing knives (armsKnife): an overhand throw with the right hand, and the fan (both hands swept out); hit = the release
  poach: { left: 'knife', twist: 0, hit: .48, R: [[.13, 1.3, .25], [.16, 1.72, -.12], [.1, 1.5, .55]], L: [[.13, 1.3, .25], [.13, 1.35, .45], [.2, 1.2, .15]] },
  poachStab: { left: 'knife', twist: 0, hit: .45, R: [[.13, 1.3, .25], [.16, 1.4, .1], [.1, 1.35, .6]], L: [[.13, 1.3, .25], [.13, 1.3, .3], [.15, 1.25, .2]] }, // the stab (a style, so other players see it too): the knife hand pulls back and thrusts
  poachFan: { left: 'knife', twist: 0, hit: .525, R: [[.13, 1.3, .25], [-.12, 1.3, .3], [.6, 1.4, .3]], L: [[.13, 1.3, .25], [-.12, 1.35, .32], [.6, 1.4, .3]] },
};
// when the game lets a knife go: the attack (style, its length in s) and the moment of release (0-1 of the attack, = STYLE hit)
export const KNIFE = { throw: { style: 'poach', dur: .5, release: .48 }, fan: { style: 'poachFan', dur: .8, release: .525 } };
const _qa = new THREE.Quaternion(), _qr = new THREE.Quaternion(), _qs = new THREE.Quaternion();
function point(R, m, q) { // turn a held piece so it points along q (character space)
  const H = m.userData.hold; R.root.getWorldQuaternion(_qr); H.parent.getWorldQuaternion(_qa);
  H.quaternion.copy(_qa.invert().multiply(_qr).multiply(q));
}
// no weapon: fists up in a guard, a straight punch with one hand (h.punchL: the left one), then back. The hands are placed with reach().
export const FIST = { guard: [.13, 1.42, .17], punch: [.08, 1.4, .44] }; // right hand x, y, z in the hero's own space (x mirrors for the left)
const _f1 = new THREE.Vector3();
function armsFist(R, h, s, attackK, ca) {
  const k = attackK > 0 ? attackK : 0, p = k < .12 ? -.25 * ease(k / .12) : k < .3 ? -.25 + 1.25 * ((k - .12) / .18) ** 2 : 1 - ease((k - .3) / .5), pl = h.punchL ? p : 0, pr = h.punchL ? 0 : p;
  rot(R, 'J_Bip_C_Chest', .04, (pl - pr) * .3);
  rot(R, 'J_Bip_L_Shoulder', 0, 0, -.1); rot(R, 'J_Bip_R_Shoulder', 0, 0, .1);
  rot(R, 'J_Bip_L_UpperArm', .2, 0, -1.25); rot(R, 'J_Bip_R_UpperArm', .2, 0, 1.25);
  rot(R, 'J_Bip_L_LowerArm', 0, -.5); rot(R, 'J_Bip_R_LowerArm', 0, .5);
  if (h.far || h.work) return; // gathering or cooking: the arms hang down while bending over the work
  R.root.updateMatrixWorld(true);
  const G = FIST.guard, P = FIST.punch, at = (side, q, bob) => R.root.localToWorld(_f1.set(side * (G[0] + (P[0] - G[0]) * q), G[1] + (P[1] - G[1]) * q + bob, G[2] + (P[2] - G[2]) * q));
  reach(R, 'R', at(-1, pr, s * .03)); reach(R, 'L', at(1, pl, -s * .03));
  if (ca && R.act) { armClip(R, 'R', false, 0); armClip(R, 'L', false, 0); } // the punch from its clip (Punch_Jab / Punch_Cross start and end in a guard)
}
// the Poacher's knives: with the clips both arms are free and come from them (the knife stance, the throw, the fan), the knives ride the hands.
// Without them (switched off, or far away) a plain guard: each hand goes to [rest, up, down] of S.R / S.L (x mirrored for the left) with reach().
function armsKnife(R, h, s, S, up, down, ca) {
  rot(R, 'J_Bip_L_Shoulder', 0, 0, -.1); rot(R, 'J_Bip_R_Shoulder', 0, 0, .1);
  if (ca) { armClip(R, 'R', true, 1); armClip(R, 'L', true, 1); return; }
  rot(R, 'J_Bip_L_UpperArm', .2 - s * .3, 0, -1.25); rot(R, 'J_Bip_R_UpperArm', .2 + s * .3, 0, 1.25); rot(R, 'J_Bip_L_LowerArm', 0, -.5); rot(R, 'J_Bip_R_LowerArm', 0, .5);
  if (h.far || h.work) return;
  R.root.updateMatrixWorld(true);
  for (const [sd, x] of [['R', -1], ['L', 1]]) { const P = S[sd], a = P[0], b = P[1], c = P[2], v = i => a[i] + (b[i] - a[i]) * up + (c[i] - a[i]) * down;
    reach(R, sd, R.root.localToWorld(_f1.set(x * v(0), v(1) + (sd === 'R' ? s : -s) * .03, v(2)))); }
}
function armsMelee(R, h, s, run, S, up, down, br, ca, aw) { // S, up, down: the blow's pose and its beats (animateRig); ca: the arms swing with the clips; aw: a blow's clip weight
  if (S.left === 'knife') return armsKnife(R, h, s, S, up, down, ca);
  const v = A => A[0] + A[1] * up + A[2] * down, sl = s; if (ca) s = 0; // (the lantern still swings with the step)
  // body turns into the blow (a blow from a clip turns it itself)
  const tw = S.twist * (1 - aw); rot(R, 'J_Bip_C_Chest', .03 * br + (.25 * down - .08 * up) * tw, (.35 * up - .3 * down) * tw);
  rot(R, 'J_Bip_L_Shoulder', 0, 0, -.1); rot(R, 'J_Bip_R_Shoulder', 0, 0, .1 - .15 * up);
  rot(R, 'J_Bip_R_UpperArm', v(S.ax) + s * .35, 0, v(S.az));
  rot(R, 'J_Bip_R_LowerArm', 0, v(S.al));
  // left arm: shield across the front / lantern held out a little / free swing without either
  if (R.offhand && S.left === 'shield') { rot(R, 'J_Bip_L_UpperArm', -.1 - s * .2 + .1 * run - .25 * up - .5 * (R.push || 0), 0, -1.2); rot(R, 'J_Bip_L_LowerArm', 0, -1.05 + .2 * run - .3 * up); }
  else if (R.offhand) { rot(R, 'J_Bip_L_UpperArm', -.3 - s * .25 - .3 * up, 0, -1.25); rot(R, 'J_Bip_L_LowerArm', 0, -.75); }
  else { rot(R, 'J_Bip_L_UpperArm', .1 - s * .4 - .3 * up, 0, -1.3); rot(R, 'J_Bip_L_LowerArm', 0, -.3 - .5 * up); }
  if (ca) { armClip(R, 'R', false, .8 * Math.max(0, 1 - up - down * .5)); armClip(R, 'L', !R.offhand, R.offhand ? .6 : Math.max(0, 1 - up)); } // the weapon arm swings a little less, and not in a blow
  R.root.updateMatrixWorld(true);
  if (R.weapon) point(R, R.weapon, _q3.slerpQuaternions(S.W[0], S.W[1], up).slerp(S.W[2], down));
  if (R.offhand) { _q3.slerpQuaternions(S.O[0], S.O[1], up); if (S.left === 'lantern') _q3.multiply(_qs.setFromEuler(_e.set(-sl * .25, 0, Math.sin(R.phase * .5) * .05 * run))); point(R, R.offhand, _q3); } // a lantern swings with the step
}

// --- monsters from the world builder (models/mon_<file>.glb, on a phone mon_<file>.lo.glb): one skinned mesh, Y up, front +Z, feet on y=0,
// in metres at game size, with clips Idle, Walk, Attack, Death and maybe Hit (and a boss's own, as Breath and Stomp).
// models/mon.json: per file { stride: metres per Walk loop, <clip>: { hit: 0-1, the moment the blow lands }, v: { hi, lo } file hashes } (one request for all).
// The game keeps its own monster logic; a model only replaces the blocky body. Until it is here (or if it fails) the blocky one stays.
export const MONS = { drowned: 'wildman', giant: 'giant', veenlijk: 'barghest', wyvern: 'wyvern', morvrax: 'morvrax', wyrmling: 'wyrmling', fenwyvern: 'fenwyvern' };
const MG = new Map(); // file -> { G, meta } once loaded, null while loading or failed
let MMETA = null; const monMeta = () => MMETA ??= fetch(base + 'mon.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : {}).catch(() => ({}));
// mon.json "kinds": a kind that wears another kind's model, changed (the world builder's variant list, e.g. the Wyvern Lord as a big dark wyvern):
// { model: file, size: x its model, tint: '#rrggbb' over the texture, glow: 0-1 self-light, glowCol: '#rrggbb', wings: x wing length, tempo: x idle speed }
let MKIND = {}, MKASK = null;
export const monKinds = () => MKASK ??= monMeta().then(J => (MKIND = J && J.kinds && typeof J.kinds === 'object' ? J.kinds : {}));
export const monKey = kind => MONS[kind] || (MKIND[kind] && MKIND[kind].model) || null;
export const monReady = f => !!MG.get(f);
export function loadMon(f) {
  if (MG.has(f)) return Promise.resolve(MG.get(f)); MG.set(f, null);
  // v: a short hash of the file (mon.json), so no browser keeps an old model after it changes
  const get1 = (n, v, why) => loader.loadAsync(base + n + '.glb' + (v ? '?v=' + encodeURIComponent(v) : '')).catch(e => { console.warn(why, n, e.message); return null; });
  return monMeta().then(J => { const m = J && typeof J[f] === 'object' ? J[f] : {}, V = m.v || {};
    return (TIER.t === 'lo' ? get1('mon_' + f + '.lo', V.lo, 'monster lo') : Promise.resolve(null)).then(g => g || get1('mon_' + f, V.hi, 'monster'))
      .then(g => { if (!g) return null; const D = { G: g, meta: m }; MG.set(f, D); return D; }); });
}
// a monster body for the game: { g, mats, mon }; unit = the kind's own size factor (the game scales g by it, the model already has its size)
export function makeMon(f, unit = 1, glow = .15, size = 1, kind = null, look = null) { // size: a kind shown bigger than its model (Morvrax, the 4x test); kind: its variant in mon.json
  const V = { ...((kind && !MONS[kind] && MKIND[kind]) || {}), ...(look || {}) }; // look: the colour of the land it lives in (tint, glow, glowCol)
  size *= +V.size > 0 ? +V.size : 1; if (V.glow !== undefined) glow = +V.glow || 0;
  unit /= size;
  const D = MG.get(f); if (!D) return null;
  const root = skClone(D.G.scene), g = new THREE.Group(), body = new THREE.Group(); body.scale.setScalar(1 / unit); body.add(root); g.add(body); g.scale.setScalar(unit * size); // shown at its own size: the game keeps scaling g by the kind's base (elites, squash, the fall)
  const mats = [], tint = V.tint ? new THREE.Color(V.tint) : null, gc = V.glowCol ? new THREE.Color(V.glowCol) : null;
  root.traverse(o => { if (o.isMesh) { if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals(); o.material = toLambert(o.material, glow);
    if (tint) o.material.color.copy(tint); if (gc) o.material.emissive.multiply(gc); // the texture's self-light in the variant's colour
    o.material.userData.base = o.material.emissive.clone(); mats.push(o.material); o.castShadow = true; o.frustumCulled = false; o.raycast = () => {}; } });
  if (+V.wings > 0) root.traverse(o => { if (o.isBone && /^Wing_[LR]$/.test(o.name)) o.scale.setScalar(+V.wings); }); // longer wings (the clips turn bones, they never scale them)
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root), sz = box.getSize(new THREE.Vector3()), top = box.max.y;
  // clicking: an invisible capsule around the body (raycasting a skinned mesh is slow and misses moving limbs)
  const rad = Math.max(.3, Math.min(sz.x, sz.z) * .4), hit = new THREE.Mesh(new THREE.CapsuleGeometry(rad, Math.max(.1, top - 2 * rad), 2, 6), new THREE.MeshBasicMaterial({ visible: false }));
  hit.position.y = top / 2; body.add(hit);
  const mixer = new THREE.AnimationMixer(root), A = {};
  for (const c of D.G.animations || []) { const a = mixer.clipAction(c); a.enabled = true; a.setEffectiveWeight(0); A[c.name] = a; }
  for (const k of ['Idle', 'Walk']) if (A[k]) A[k].play();
  if (A.Idle && +V.tempo > 0) A.Idle.timeScale = +V.tempo; // a slower (or livelier) variant breathes at its own pace; walk and blows keep their timing
  for (const k of ['Attack', 'Death', 'Hit', 'Breath', 'Stomp', 'Roar', 'Charge', 'Leap', 'Land', 'Gust']) if (A[k]) { A[k].setLoop(THREE.LoopOnce, 1); A[k].clampWhenFinished = true; }
  const mon = { f, mixer, A, meta: D.meta, root, top, unit, w: { walk: 0 }, one: null, oneT: 0, dead: false, hitN: 0, phase: 0 };
  return { g, mats, mon, top: top / unit, phase: 0 };
}
// play a one-shot clip (Attack, Breath, Stomp, Hit, a boss's Roar, Charge, Leap, Land, Gust) so its hit moment lands in `lead` seconds (or at its own speed);
// it fades in over MFADE s, and a clip it cuts off fades out over MFADE s
const MFADE = .2;
export function monPlay(h, name, lead) {
  const M = h.mon, a = M && M.A[name]; if (!a || M.dead) return false;
  const d = a.getClip().duration, hit = (M.meta[name] && +M.meta[name].hit) || .5;
  if (M.fade) { M.fade.a.setEffectiveWeight(0); M.fade.a.stop(); M.fade = null; }
  if (M.one && M.one !== a) M.fade = { a: M.one, w: M.oneW || 0 };
  a.reset(); a.timeScale = lead > 0 ? Math.min(3, Math.max(.4, hit * d / lead)) : 1; a.play();
  M.one = a; M.oneHit = hit * d; M.oneT = 0; return true;
}
const UPV = new THREE.Vector3(0, 1, 0), QY = new THREE.Quaternion();
const MSMOOTH = (a, b, k) => a + (b - a) * k;
// each frame: walk or stand by speed; a blow when attackK starts (ramp: how long attackK takes from 0 to 1, the blow lands at 1); dead: the fall
export function animateMon(h, speed, dt, attackK, ramp = .3, dead = false) {
  const M = h.mon, A = M.A;
  if (dead && !M.dead) { M.dead = true; if (M.fade) { M.fade.a.setEffectiveWeight(0); M.fade.a.stop(); M.fade = null; } if (M.one) { M.one.setEffectiveWeight(0); M.one.stop(); } if (A.Death) { A.Death.reset(); A.Death.timeScale = 1; A.Death.setEffectiveWeight(1); A.Death.play(); } M.one = null; }
  if (!M.dead && attackK > 0 && !(M.ak > 0) && A.Attack && (!M.one || M.one === A.Hit)) monPlay(h, 'Attack', (1 - attackK) * ramp);
  M.ak = attackK;
  if (!M.dead && (h.hitN || 0) !== M.hitN) { M.hitN = h.hitN || 0; if (A.Hit && !M.one) monPlay(h, 'Hit', 0); }
  const k = 1 - Math.exp(-dt * 8), walk = M.w.walk = MSMOOTH(M.w.walk, M.dead ? 0 : Math.min(1, speed / .6), k);
  let oneW = 0;
  if (M.one) { const a = M.one, d = a.getClip().duration; if (a.time >= M.oneHit) a.timeScale = 1; // after the hit moment: its own speed
    M.oneT += dt; oneW = a.time >= d - 1e-3 || !a.isRunning() ? 0 : Math.min(1, (M.fade ? 0 : .2) + M.oneT / MFADE) * Math.min(1, (d - a.time) / MFADE);
    if (oneW <= 0) { a.setEffectiveWeight(0); M.one = null; } else a.setEffectiveWeight(oneW); }
  M.oneW = oneW; let fadeW = 0;
  if (M.fade) { const F = M.fade; F.w -= dt / MFADE; if (F.w <= 0 || M.dead) { F.a.setEffectiveWeight(0); F.a.stop(); M.fade = null; } else { fadeW = Math.min(F.w, 1 - oneW); F.a.setEffectiveWeight(fadeW); } }
  const deadW = M.dead && A.Death ? 1 : 0, rest = Math.max(0, 1 - oneW - fadeW - deadW);
  if (A.Walk) { A.Walk.setEffectiveWeight(rest * walk); const st = +M.meta.stride; A.Walk.timeScale = st > 0 ? Math.max(.3, speed / (st * h.g.scale.x / M.unit) * A.Walk.getClip().duration) : Math.max(.5, speed / 1.5); } // in step with the ground: stride in model metres, times the size it is shown at
  if (A.Idle) A.Idle.setEffectiveWeight(rest * (A.Walk ? 1 - walk : 1));
  M.mixer.update(dt);
  // a boss turns its head toward its target (h.look, radians, at most .7), split over the upper neck and the head, on top of the clips
  M.look = (M.look || 0) + ((M.dead ? 0 : h.look || 0) - (M.look || 0)) * (1 - Math.exp(-dt * 5));
  if (Math.abs(M.look) > 1e-3) { M.nb ??= ['Neck2', 'Head'].map(n => M.root.getObjectByName(n)).filter(Boolean); for (const b of M.nb) b.quaternion.multiply(QY.setFromAxisAngle(UPV, Math.max(-.7, Math.min(.7, M.look)) / M.nb.length)); }
  if (!A.Idle && !A.Walk && !M.dead) { M.phase += dt * (1 + speed * 2); M.root.position.y = Math.abs(Math.sin(M.phase * 2)) * .04 * walk; M.root.rotation.z = Math.sin(M.phase) * .04 * walk; } // no clips yet: a little step
}
// a monster in the sky: only its Fly clip (or Idle while the model has none), always at full weight
export function animateFly(h, dt) {
  const M = h.mon, A = M.A, a = A.Fly || A.Idle; if (!a) return;
  if (!a.isRunning()) { a.reset(); a.setLoop(THREE.LoopRepeat, Infinity); a.play(); }
  for (const k in A) A[k].setEffectiveWeight(A[k] === a ? 1 : 0);
  M.mixer.update(dt);
}
export const monHasDeath = h => !!(h && h.mon && h.mon.A.Death);
export function freeMon(h) { const M = h && h.mon; if (!M) return; M.mixer.stopAllAction(); M.mixer.uncacheRoot(M.root); h.g.traverse(o => { if (o.isSkinnedMesh) o.skeleton.dispose(); else if (o.isMesh) o.geometry.dispose(); if (o.isMesh) o.material.dispose(); }); } // (the skinned geometry is shared by all of that kind)
