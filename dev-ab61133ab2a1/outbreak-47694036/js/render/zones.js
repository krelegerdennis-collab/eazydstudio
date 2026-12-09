// Outbreak render: dash-element fields (8 Dec, Dennis go). Written by Claude (AI).
// A field is a capsule from dash start (a) to dash end (b) on the ground, in the maker's race colour: a soft fill,
// a bright rim that pulses, and element bits rising from it (spores, frost, embers, sand, petals = fx.trail styles).
// Driven only by 'zone' events (same in practice and online); fields fade out over the last 0.6 s of their life.
//
//   const zones = createZones(config, fx, scene, teamColors);
//   zones.add(ev)          // ev = {type:'zone', id, team, a, b}
//   zones.drop(id)         // maker changed race
//   zones.update(dt, far)  // far(x,y,z) -> true skips particles
//   zones.at(p)            // fields (list of {owner, team}) that contain unit point p (for the local "you are in" cue)
//   zones.clear()
import * as THREE from 'three';
import { groundAt } from '../terrain.js';
import { inZone } from '../sim.js';

const MAX = 24, SEG = 14;                 // fields at once; outline points per half circle
const NV = 2 * SEG;                       // outline points

export function createZones(config, fx, scene, teamColors) {
  const R = config.planet.radius, E = config.dashElement || {};
  const group = new THREE.Group(); group.name = 'dashZones';
  scene.add(group);
  // fill: fan (centre + outline), rim: band between outline and an inner outline
  const fillIdx = [], rimIdx = [];
  for (let i = 0; i < NV; i++) { const j = (i + 1) % NV; fillIdx.push(0, 1 + i, 1 + j); rimIdx.push(i, j, NV + i, j, NV + j, NV + i); }
  const slots = [];
  for (let s = 0; s < MAX; s++) {
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.BufferAttribute(new Float32Array((NV + 1) * 3), 3));
    fg.setIndex(fillIdx);
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(2 * NV * 3), 3));
    rg.setIndex(rimIdx);
    const fm = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.25, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const rm = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide });
    const fill = new THREE.Mesh(fg, fm), rim = new THREE.Mesh(rg, rm);
    fill.frustumCulled = false; rim.frustumCulled = false; fill.renderOrder = 2; rim.renderOrder = 3;
    fill.visible = rim.visible = false;
    group.add(fill, rim);
    slots.push({ fill, rim, on: false, owner: null, team: 0, a: null, b: null, t: 0, emitT: 0, mid: [0, 0, 1], seed: s });
  }
  const up = new THREE.Vector3(), dir = new THREE.Vector3(), side = new THREE.Vector3(), q = new THREE.Vector3();
  const col = new THREE.Color();
  /** world point on the ground (+lift) for local (x along dir, y along side) around the unit point m */
  function ground(m, x, y, lift, out) {
    q.set(m.x * R + dir.x * x + side.x * y, m.y * R + dir.y * x + side.y * y, m.z * R + dir.z * x + side.z * y).normalize();
    const h = R + groundAt(q.x, q.y, q.z) + lift;
    out.set(q.x * h, q.y * h, q.z * h);
    return out;
  }
  const tmp = new THREE.Vector3(), mv = new THREE.Vector3();
  function build(sl) {
    const a = sl.a, b = sl.b;
    mv.set(a[0] + b[0], a[1] + b[1], a[2] + b[2]).normalize();
    sl.mid[0] = mv.x; sl.mid[1] = mv.y; sl.mid[2] = mv.z;
    up.copy(mv);
    dir.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const half = dir.length() * R / 2;
    dir.addScaledVector(up, -dir.dot(up));
    if (dir.lengthSq() < 1e-12) { dir.set(1, 0, 0); if (Math.abs(up.x) > 0.9) dir.set(0, 1, 0); dir.addScaledVector(up, -dir.dot(up)); }
    dir.normalize(); side.crossVectors(up, dir);
    const r = E.radius || 2;
    const fp = sl.fill.geometry.attributes.position, rp = sl.rim.geometry.attributes.position;
    ground(mv, 0, 0, 0.09, tmp); fp.setXYZ(0, tmp.x, tmp.y, tmp.z);
    for (let i = 0; i < NV; i++) {
      // first half: around b (angles -90..90), second half: around a (90..270)
      const k = i < SEG ? i : i - SEG, ang = -Math.PI / 2 + Math.PI * k / (SEG - 1) + (i < SEG ? 0 : Math.PI);
      const cx = i < SEG ? half : -half, ca = Math.cos(ang), sa = Math.sin(ang);
      ground(mv, cx + ca * r, sa * r, 0.1, tmp); fp.setXYZ(1 + i, tmp.x, tmp.y, tmp.z); rp.setXYZ(i, tmp.x, tmp.y, tmp.z);
      ground(mv, cx + ca * r * 0.86, sa * r * 0.86, 0.11, tmp); rp.setXYZ(NV + i, tmp.x, tmp.y, tmp.z);
    }
    fp.needsUpdate = true; rp.needsUpdate = true;
    col.set(teamColors[sl.team] || '#ffffff');
    sl.fill.material.color.copy(col); sl.rim.material.color.copy(col).lerp(new THREE.Color(1, 1, 1), 0.25);
  }
  function add(ev) {
    if (!ev || !ev.a || !ev.b) return;
    drop(ev.id);
    let sl = slots.find((s) => !s.on);
    if (!sl) { sl = slots.reduce((m, s) => (s.t > m.t ? s : m), slots[0]); }   // all busy: reuse the oldest
    sl.on = true; sl.owner = ev.id; sl.team = ev.team | 0; sl.a = ev.a; sl.b = ev.b; sl.t = 0; sl.emitT = 0;
    build(sl);
    sl.fill.visible = sl.rim.visible = true;
    // spawn burst along the path
    for (const p of [ev.a, sl.mid, ev.b]) {
      const h = R + groundAt(p[0], p[1], p[2]) + 0.3;
      fx.elementMuzzle(sl.team, p[0] * h, p[1] * h, p[2] * h, p[0], p[1], p[2]);
    }
  }
  function drop(id) {
    for (const sl of slots) if (sl.on && sl.owner === id) { sl.on = false; sl.fill.visible = sl.rim.visible = false; }
  }
  function update(dt, far) {
    const life = E.life || 3, r = E.radius || 2;
    for (const sl of slots) {
      if (!sl.on) continue;
      sl.t += dt;
      if (sl.t >= life) { sl.on = false; sl.fill.visible = sl.rim.visible = false; continue; }
      const fadeIn = Math.min(1, sl.t / 0.12), fadeOut = Math.min(1, (life - sl.t) / 0.6), k = fadeIn * fadeOut;
      const pulse = 0.75 + 0.25 * Math.sin(sl.t * 9 + sl.seed);
      sl.fill.material.opacity = 0.36 * k;
      sl.rim.material.opacity = 0.9 * k * pulse;
      sl.emitT -= dt;
      if (sl.emitT > 0) continue;
      sl.emitT = 0.07;
      const m = sl.mid, h0 = R + groundAt(m[0], m[1], m[2]);
      if (far && far(m[0] * h0, m[1] * h0, m[2] * h0)) continue;
      // element bit at a random point inside the capsule, drifting up
      const u = Math.random(), a = sl.a, b = sl.b;
      mv.set(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u).normalize();
      up.copy(mv); dir.set(1, 0, 0); if (Math.abs(up.x) > 0.9) dir.set(0, 1, 0);
      dir.addScaledVector(up, -dir.dot(up)).normalize(); side.crossVectors(up, dir);
      const ang = Math.random() * Math.PI * 2, rr = r * Math.sqrt(Math.random()) * 0.9;
      ground(mv, Math.cos(ang) * rr, Math.sin(ang) * rr, 0.15, tmp);
      fx.trail(sl.team, tmp.x, tmp.y, tmp.z, -up.x * 0.8, -up.y * 0.8, -up.z * 0.8, up.x, up.y, up.z);
    }
  }
  function at(p) {
    const out = [];
    for (const sl of slots) if (sl.on && inZone(sl, p, config)) out.push(sl);
    return out;
  }
  function clear() { for (const sl of slots) { sl.on = false; sl.fill.visible = sl.rim.visible = false; } }
  return { add, drop, update, at, clear, group, get count() { return slots.filter((s) => s.on).length; } };
}
