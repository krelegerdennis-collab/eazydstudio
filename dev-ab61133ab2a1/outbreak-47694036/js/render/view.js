// Outbreak render v2 (0.3): over-the-shoulder camera, destructible instanced world, 3D tracers, crosshair raycast.
// Written by Claude (AI), 5 Dec 2026.
//
//   const view = createView(canvas, { config: CONFIG });
//   view.setObjects(welcome.ob, welcome.seed);          // [[x,y,z,r,h,kindIndex,hp,maxHp]]
//   view.setRoster([{ id, name }]);                    // names for teammate labels
//   view.push(snapshot, performance.now());            // every server snapshot; handles snap.obj + objHit/objDestroyed events
//   view.loop((now) => {                               // rAF loop with optional fps cap
//     const frame = view.cameraFrame(input.pointer);   // applies mouse/stick look, returns the shared frame for input.sample
//     view.frame(now, myId, net.local);                // predicted local player {p, face, h}
//   });
//   view.crosshairInfo() -> { targetType: 'player'|'object'|'ground'|null, targetId, distance }
// v4 (blok G, fysica en wapens):
//   view.localShot(net.local, aimDist, team)  // instant muzzle flash + gun kick for the local player (the server 'shot' then skips the flash)
//   view.kick(rad)                             // camera recoil kick (springs back, no permanent pitch change)
//   projectiles: drawn at p*(R+h), extrapolated with hs (column 10), vh and weapons[team].gravity; own projectiles
//   without the interpolation delay; impacts (ground dust / object chips / body sparks) where a projectile ended,
//   'splash' events add a small shock ring.
import * as THREE from 'three';
import { loadModels } from '../models.js';
import { buildPlanet, buildStars, buildSky, SKY, GROUND } from './planet.js';
import { createWorld, rayCylinder } from './world.js';
import { regionCenters, regionOf, REGION_BLEND } from '../regions.js';
import { muzzleAim, weaponFor } from '../sim.js';
import { createActorKit, PlayerVis, createProjectiles, PLAYER_HEIGHT, ACTOR, TRACER, projStyle } from './actors.js';
import { createFx } from './fx.js';
import { createOverlay } from './overlay.js';
import { get as getSetting } from './settings.js';

// Snapshot row layout (docs/sim-api.md)
const P_ID = 0, P_TEAM = 1, P_PX = 3, P_FX = 6, P_FLAGS = 9, P_INFT = 10, P_H = 12, P_PITCH = 13;
const J_ID = 0, J_TEAM = 1, J_PX = 2, J_DX = 5, J_H = 8, J_VH = 9, J_HS = 10;   // v4: column 10 = hs (optional)

/** stateFlags bits. ASSUMPTION until js/net/protocol.js fixes it: bit0 infected, bit1 invulnerable. */
export const FLAGS = { INFECTED: 1, INVULN: 2 };

/** Shoulder camera tuning (all in u / rad / 1/s). */
export const CAM = {
  back: 4.5,          // distance behind the shoulder pivot
  up: 1.6,            // pivot height above the feet
  right: 0.9,         // pivot offset to the right (over the right shoulder)
  fov: 70,
  pitchMin: -1.05,    // look down limit
  pitchMax: 1.15,     // look up limit
  follow: 30,         // 1/s pivot follow rate (softens reconciliation snaps)
  liftFollow: 14,     // 1/s follow rate of the jump height
  snapDist: 4,        // u; larger jumps of the player snap the camera (respawn/teleport)
  minDist: 0.7,       // closest the camera gets when pulled in by an obstacle
  clearance: 0.3,     // u kept between the camera and an obstacle
  pushOut: 5,         // 1/s how fast the camera returns after an obstacle
  groundClear: 0.35,  // u the camera stays above the surface
  aimRange: 40,       // u past the pivot the crosshair ray looks for a target
  hideSelfDist: 1.2,  // hide the local model when the camera is closer than this
  shakeScale: 0.35,   // world shake amount (u) per unit of view.shake(amount)
  skyAim: 22,         // u past the pivot: virtual aim point on the crosshair ray when it hits nothing (~projectile range)
  kickRate: 30,       // 1/s critically damped spring of the recoil kick (peak after ~33 ms, gone after ~150 ms)
};

const BUF = 32;      // snapshot buffer size

export function createView(canvas, { config, obstacles = [], seed = 1, flags = FLAGS } = {}) {
  const R = config.planet.radius;
  const interpMs = config.net.interpDelay * 1000;
  const TICK_MS = 1000 / config.tickRate;
  const EYE = config.player.eyeHeight != null ? config.player.eyeHeight : 1.25;
  const countdown = config.infection.countdown;
  const MUZZLE = config.player.muzzleHeight != null ? config.player.muzzleHeight : 0.8;
  const BODY_H = config.player.height || PLAYER_HEIGHT;
  const PITCH_MAX = config.weapon.pitchMax || 0.6;
  const BODY_R = config.player.radius;
  const COCOON_R = config.infection.cocoonRadius, COCOON_H = config.infection.cocoonHeight || 1.0;

  // ---- renderer / scene ----
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  // blok C: one source of truth = the 'settings' object that main.js stores (twbo.settings); the view only reads it
  // at start and never persists (Auto quality changes the scale per session without touching the user's choice).
  const stored = getSetting('settings', {}) || {};
  let renderScale = +stored.renderScale || 1;
  let fpsCap = +stored.fpsCap || 0;
  const applyPixelRatio = () => renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, 2) * renderScale);
  applyPixelRatio();
  const scene = new THREE.Scene();
  scene.background = SKY.zenith.clone();
  scene.fog = new THREE.Fog(SKY.horizon.getHex(), SKY.fogNear, SKY.fogFar);
  const camera = new THREE.PerspectiveCamera(CAM.fov, 1, 0.1, 1000);
  scene.add(new THREE.HemisphereLight(0xbfc8ff, 0x302040, 1.15));
  // camera-attached fill light (lead fix 0.3): a hemisphere light has a global up, which on a sphere
  // world leaves most of the planet lit from 'below'; this keeps what the camera looks at readable.
  const fill = new THREE.DirectionalLight(0xffffff, 1.3);
  fill.position.set(0.4, 0.8, 0.5); fill.target.position.set(0, 0, -1);
  camera.add(fill, fill.target); scene.add(camera);
  const sun = new THREE.DirectionalLight(0xfff2dd, 2.1);
  scene.add(sun, sun.target);
  scene.add(buildSky(800));
  scene.add(buildStars(7));
  const planet = buildPlanet(R, config);
  scene.add(planet);
  /** v3: region ground follows the match seed (same centres as the sim: js/regions.js). */
  function applyRegions(s, centers = null) {
    planet.setRegions(centers || regionCenters(s), {
      biomes: config.regions ? config.regions.map((r) => r.biome) : undefined,
      teamColors: config.teamColors, blend: REGION_BLEND, plazaRadius: config.town ? config.town.plazaRadius : 6,
    });
  }
  applyRegions(seed);
  const world = createWorld(scene, config);
  if (obstacles && obstacles.length) world.setObjects(obstacles, seed);

  const kit = createActorKit(config);
  const proj = createProjectiles(kit, 512);   // v5: ~2x projectiles with the race weapons (stress avg ~250, max ~300)
  scene.add(proj.mesh);
  const fx = createFx(config);
  scene.add(fx.group);
  let shadows = !!stored.shadows;   // no real-time shadows in this renderer (setShadows is a no-op; main stores the choice)
  const overlay = createOverlay(canvas);

  // ---- sizes ----
  let cssW = 1, cssH = 1;
  function resize() {
    const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
    if (w === cssW && h === cssH) return;
    cssW = w; cssH = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    overlay.place();
  }
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { cssW = -1; }) : null;
  if (ro) ro.observe(canvas); else addEventListener('resize', () => { cssW = -1; });
  resize();

  // ---- models (async; placeholders until loaded) ----
  let modelsReady = false;
  const ready = Promise.allSettled([
    loadModels([...config.teamModels, ...(config.weaponModels || [])]).then(() => { for (const v of pool) v.resetModels(); }),
    world.loadModels(),
  ]).then(() => { modelsReady = true; prewarm(); });

  /**
   * Draw every mesh once now (after loading), with everything hidden made visible, so shader compile/link,
   * texture upload, geometry upload and the driver's per-draw shader variants (ANGLE/D3D) all happen here,
   * not at first sight of a cocoon, shield, debris, effect or team model in the match (50-240 ms hitches).
   * Drawn through a 1x1 scissor, so it costs no fill; the next frame overwrites the canvas.
   */
  let warmed = 0, warmPending = false;
  function prewarm() {
    warmPending = false;
    const t0 = performance.now();
    const hidden = [], culled = [], counts = [];
    for (const v of pool) v.showAllForWarmup(true);
    scene.traverse((o) => {
      if (!o.visible) { hidden.push(o); o.visible = true; }
      if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; }
      if (o.isInstancedMesh && o.count === 0) { counts.push(o); o.count = 1; }
    });
    try {
      camera.updateMatrixWorld();
      renderer.compile(scene, camera);
      renderer.setScissorTest(true); renderer.setScissor(0, 0, 1, 1);
      renderer.render(scene, camera);
    } catch (e) { console.warn('prewarm', e); }
    renderer.setScissorTest(false);
    for (const o of hidden) o.visible = false;
    for (const o of culled) o.frustumCulled = true;
    for (const o of counts) o.count = 0;
    for (const v of pool) v.showAllForWarmup(false);
    warmed = performance.now() - t0;
  }

  // ---- snapshot buffer + clock ----
  const buf = [];                 // {snap, t (server ms), idx: Map id->row}; entries are recycled (no Map per snapshot)
  const spare = [];
  // render-time event queue (effects play when the interpolated view reaches the snapshot, in sync with the state)
  const EVQ = 256, evT = new Float64Array(EVQ), evRef = new Array(EVQ).fill(null);
  let evHead = 0, evTail = 0;
  let lastLocalId = null;
  let clockOffset = null;         // local ms - server ms (min-biased)
  const killerTeam = new Map();   // victim id -> killer team (from 'ko' events)
  const names = new Map();

  function push(snap, receivedAtMs) {
    if (!snap || !snap.players) return;
    const t = snap.time * 1000;
    const o = receivedAtMs - t;
    if (clockOffset === null || o < clockOffset) clockOffset = o;      // faster packet: jump down
    else clockOffset += (o - clockOffset) * 0.02;                       // slow drift up (lag spike tolerance)
    // object damage is applied on arrival (no interpolation needed); both paths are idempotent
    if (snap.obj) for (let i = 0; i < snap.obj.length; i++) world.hit(snap.obj[i][0], snap.obj[i][1]);
    if (buf.length && t <= buf[buf.length - 1].t) {
      if (t < buf[buf.length - 1].t - 2000) { while (buf.length) spare.push(buf.pop()); resetProjectiles(); }   // new match / time reset
      else return;                                                      // duplicate or out of order
    }
    const prev = buf.length ? buf[buf.length - 1] : null;
    const entry = buf.length >= BUF ? buf.shift() : (spare.pop() || { snap: null, t: 0, idx: new Map(), pids: new Set() });
    const idx = entry.idx;
    idx.clear();
    for (let i = 0; i < snap.players.length; i++) idx.set(snap.players[i][P_ID], snap.players[i]);
    const pids = entry.pids; pids.clear();
    const prows = snap.projectiles || NONE;
    for (let i = 0; i < prows.length; i++) { const id = prows[i][J_ID]; pids.add(id); if (!firstSeen.has(id)) firstSeen.set(id, t); }
    if (prev) projectileDeaths(prev, snap, t, pids);
    const evs = snap.events;
    if (evs) {
      shotsInSnap.clear();
      for (let i = 0; i < evs.length; i++) {
        const e = evs[i], ty = e.type;
        if (ty === 'splash') { const d = deaths.get(e.id); if (d) d.splash = true; continue; }
        let when = t;
        if (ty === 'shot') {
          // v5: one flash per shot, not per pellet (Dune Scatter: 6 'shot' events in one tick); burst shots that
          // arrive in one snapshot (Ember Burst) flash burstGap apart instead of all at once
          // (a volley is emitted in one tick, so its pellets are always in the same snapshot)
          const row = idx.get(e.owner), wp = weaponFor(row ? row[P_TEAM] : 0, config);
          const k = shotsInSnap.get(e.owner) || 0;      // raw 'shot' events of this owner in this snapshot so far
          shotsInSnap.set(e.owner, k + 1);
          const own = lastLocalId != null && e.owner === lastLocalId;
          if (own) ownIds.add(e.id);
          if (k % wp.pellets !== 0) continue;
          if (own && predictShots) continue;       // the flash already played on the click (view.localShot)
          when = t + Math.floor(k / wp.pellets) * wp.burstGap * 1000;
        }
        if (ty === 'ko') {
          const k = idx.get(e.by); killerTeam.set(e.target, k ? k[P_TEAM] : -1);
          // levendiger: cocoon plop in the killer's colour when the view reaches this snapshot
          if ((evTail + 1) % EVQ === evHead) evHead = (evHead + 1) % EVQ;
          evT[evTail] = when; evRef[evTail] = e; evTail = (evTail + 1) % EVQ;
        }
        else if (ty === 'objHit') world.hit(e.o, e.hp);
        else if (ty === 'objDestroyed') world.destroy(e.o);
        else if (ty === 'shot' || ty === 'hit' || ty === 'converted' || ty === 'rescued') {
          if (ty === 'rescued' || ty === 'converted') killerTeam.delete(e.target);
          // the local player is predicted (no interpolation delay): his shot / hit effects play right away
          if (lastLocalId != null && (ty === 'shot' ? e.owner : e.target) === lastLocalId && (ty === 'shot' || ty === 'hit')) { playEvent(e); continue; }
          if ((evTail + 1) % EVQ === evHead) evHead = (evHead + 1) % EVQ;          // full: drop the oldest
          evT[evTail] = when; evRef[evTail] = e; evTail = (evTail + 1) % EVQ;
        }
      }
    }
    entry.snap = snap; entry.t = t;
    buf.push(entry);
  }

  // ---- players ----
  const pool = [];                // PlayerVis list (for iteration without Map iterators)
  const visById = new Map();
  const freeVis = [];
  function newVis() { const v = new PlayerVis(kit, config); v.id = -1; v.lift = 0; v.root.visible = false; pool.push(v); scene.add(v.root); return v; }
  for (let i = 0; i < (config.maxPlayers || 20); i++) freeVis.push(newVis());   // built up front: no model clones mid-match
  function vis(id) {
    let v = visById.get(id);
    if (!v) { v = freeVis.pop() || newVis(); v.id = id; visById.set(id, v); }
    return v;
  }

  // ---- effects ----
  const fxCol = kit.teamColors;
  function upOf(v, out) { const p = v.root.position, l = p.length() || 1; return out.set(p.x / l, p.y / l, p.z / l); }
  const eUp = new THREE.Vector3(), eF = new THREE.Vector3();
  // v4 muzzle: sim.muzzleAim on a reused fake player (right = cross(face, up), muzzleForward/Right, muzzleHeight + jump)
  const maPl = { p: [0, 1, 0], face: [0, 0, 1], pitch: 0, aimDist: 30, jumpT: 0 }, maOut = {};
  const mzPos = [0, 0, 0], mzDir = [0, 0, 1];
  /** Muzzle world point + 3D shot direction (elevation toward the convergence point) into mzPos / mzDir. */
  function muzzleWorld(p, f, pitch, aimDist, lift) {
    const pl = Math.hypot(p[0], p[1], p[2]) || 1;
    const ux = p[0] / pl, uy = p[1] / pl, uz = p[2] / pl;
    const d = f[0] * ux + f[1] * uy + f[2] * uz;
    let fx0 = f[0] - ux * d, fy0 = f[1] - uy * d, fz0 = f[2] - uz * d;
    const fl = Math.hypot(fx0, fy0, fz0);
    if (fl < 1e-6) return false;
    maPl.p[0] = ux; maPl.p[1] = uy; maPl.p[2] = uz;
    maPl.face[0] = fx0 / fl; maPl.face[1] = fy0 / fl; maPl.face[2] = fz0 / fl;
    maPl.pitch = pitch || 0; maPl.aimDist = aimDist || 30; maPl.jumpT = 0;
    const a = muzzleAim(maPl, config, maOut);
    const rr = R + a.h + (lift || 0), m = a.p, ce = Math.cos(a.elev), se = Math.sin(a.elev);
    mzPos[0] = m[0] * rr; mzPos[1] = m[1] * rr; mzPos[2] = m[2] * rr;
    mzDir[0] = a.dir[0] * ce + m[0] * se; mzDir[1] = a.dir[1] * ce + m[1] * se; mzDir[2] = a.dir[2] * ce + m[2] * se;
    return true;
  }
  let predictShots = false;
  const shotsInSnap = new Map();       // v5: owner -> 'shot' events in the snapshot being pushed (1 flash per volley)            // true once main.js calls localShot: server 'shot' events of the local player skip the flash
  function playEvent(e) {
    switch (e.type) {
      case 'shot': {
        const v = visById.get(e.owner);
        if (!v || !v.root.visible) return;
        v.shot();
        if (!muzzleWorld(v.p, v.f, v.pitch, 30, v.lift)) return;
        if (farFromCamera(mzPos[0], mzPos[1], mzPos[2])) return;
        const st = projStyle(v.team);
        fx.muzzle(mzPos[0], mzPos[1], mzPos[2], mzDir[0], mzDir[1], mzDir[2], fxCol[v.team] || fxCol[0], st.flash, st.sparks);
        return;
      }
      case 'hit': { const v = visById.get(e.target); if (v) v.hit(); return; }
      case 'converted': { const v = visById.get(e.target); if (v) v.convert(e.to); return; }
      case 'ko': {
        const v = visById.get(e.target);
        if (!v || !v.root.visible) return;
        upOf(v, eUp);
        const p = v.root.position, kt = killerTeam.has(e.target) ? killerTeam.get(e.target) : -1;
        if (farFromCamera(p.x, p.y, p.z)) return;
        fx.down(p.x + eUp.x * 0.6, p.y + eUp.y * 0.6, p.z + eUp.z * 0.6, eUp.x, eUp.y, eUp.z, fxCol[kt >= 0 ? kt : v.team] || fxCol[0]);
        return;
      }
      case 'rescued': {
        const v = visById.get(e.target);
        if (!v || !v.root.visible) return;
        v.rescued();
        upOf(v, eUp);
        const p = v.root.position;
        fx.rescue(p.x + eUp.x * 0.6, p.y + eUp.y * 0.6, p.z + eUp.z * 0.6, eUp.x, eUp.y, eUp.z, fxCol[v.team] || fxCol[0]);
        return;
      }
    }
  }
  // ---- v4 projectile ends: where a projectile vanished from the stream, replay its last ticks to find the impact ----
  const NONE = [];
  const ownIds = new Set();             // projectile ids of the local player (from 'shot' events): drawn without interp delay
  const firstSeen = new Map();          // projectile id -> server ms of its first snapshot (age -> tracer length)
  const deaths = new Map();             // projectile id -> death record (drawn until rec.t, then the impact plays)
  const pending = [], recPool = [];
  const rayHit = { t: 0 };
  function resetProjectiles() {
    ownIds.clear(); firstSeen.clear(); deaths.clear();
    while (pending.length) recPool.push(pending.pop());
  }
  function projectileDeaths(prev, snap, t, pids) {
    const rows = prev.snap.projectiles || NONE, players = snap.players;
    const dtT = 1 / config.tickRate;
    const n = Math.max(1, Math.min(8, Math.round((t - prev.t) / TICK_MS)));
    for (let i = 0; i < rows.length; i++) {
      const j = rows[i], id = j[J_ID];
      if (pids.has(id) || deaths.has(id)) continue;
      const team = j[J_TEAM], wp = weaponFor(team, config), sp = wp.projectileSpeed, g = wp.gravity;
      let px = j[J_PX], py = j[J_PX + 1], pz = j[J_PX + 2], dx = j[J_DX], dy = j[J_DX + 1], dz = j[J_DX + 2];
      let h = j[J_H] != null ? j[J_H] : MUZZLE, vh = j[J_VH] || 0;
      const hs = j[J_HS] != null ? j[J_HS] : Math.sqrt(Math.max(0, sp * sp - vh * vh));
      const fs = firstSeen.get(id);
      const age0 = fs != null ? (prev.t - fs) / 1000 : 0;
      let kind = 2, k = n, hx = 0, hy = 0, hz = 0, nx = 0, ny = 0, nz = 0, found = false;
      const ca = Math.cos(hs * dtT / R), sa = Math.sin(hs * dtT / R);
      for (let s = 1; s <= n && !found; s++) {
        const r0 = R + h, ox = px * r0, oy = py * r0, oz = pz * r0, h0 = h;
        vh -= g * dtT;                                           // sim order: gravity, then move
        const qx = px * ca + dx * sa, qy = py * ca + dy * sa, qz = pz * ca + dz * sa;
        dx = dx * ca - px * sa; dy = dy * ca - py * sa; dz = dz * ca - pz * sa;
        px = qx; py = qy; pz = qz;
        h += vh * dtT;
        const r1 = R + h, ex = px * r1, ey = py * r1, ez = pz * r1;
        k = s;
        if (h < 0) {                                             // ground: where the segment crosses h = 0
          const f = h0 / Math.max(1e-6, h0 - h);
          hx = ox + (ex - ox) * f; hy = oy + (ey - oy) * f; hz = oz + (ez - oz) * f;
          const l = Math.hypot(hx, hy, hz); hx *= R / l; hy *= R / l; hz *= R / l;
          nx = hx / R; ny = hy / R; nz = hz / R; kind = 0; found = true; break;
        }
        const sx = ex - ox, sy = ey - oy, sz = ez - oz, sl = Math.hypot(sx, sy, sz) || 1;
        if (world.raycast(ox, oy, oz, sx / sl, sy / sl, sz / sl, 0, sl + 0.2, rayHit) >= 0) {
          const tt = Math.min(rayHit.t, sl);
          hx = ox + sx / sl * tt; hy = oy + sy / sl * tt; hz = oz + sz / sl * tt;
          nx = -sx / sl; ny = -sy / sl; nz = -sz / sl; kind = 1; found = true; break;
        }
        // players (snapshot rows): enemies hit bodies, team-mates hit cocoons
        const cosBody = Math.cos((BODY_R + 0.25) / R), cosCoc = Math.cos((COCOON_R + 0.25) / R);
        for (let q = 0; q < players.length; q++) {
          const r = players[q], inf = (r[P_FLAGS] & flags.INFECTED) !== 0;
          if (inf ? r[P_TEAM] !== team : r[P_TEAM] === team) continue;
          const c = px * r[P_PX] + py * r[P_PX + 1] + pz * r[P_PX + 2];
          const foot = r[P_H] || 0;
          if (c > (inf ? cosCoc : cosBody) && h >= foot - 0.1 && h <= foot + (inf ? COCOON_H : BODY_H) + 0.1) {
            hx = ex; hy = ey; hz = ez; nx = -sx / sl; ny = -sy / sl; nz = -sz / sl; kind = 2; found = true; break;
          }
        }
        if (found) break;
        if (age0 + s * dtT >= wp.lifetime - 1e-6) { kind = -1; found = true; hx = ex; hy = ey; hz = ez; break; }
      }
      if (!found && age0 + n * dtT >= wp.lifetime - 1.5 * dtT) {  // lifetime ran out (first-seen age is +-1 tick): no impact
        kind = -1; found = true; const r1 = R + Math.max(0, h); hx = px * r1; hy = py * r1; hz = pz * r1;
      }
      if (!found) {                                              // not resolved (e.g. a cocoon we missed): sparks at the end point
        const r1 = R + Math.max(0, h); hx = px * r1; hy = py * r1; hz = pz * r1;
        nx = -dx; ny = -dy; nz = -dz; kind = 2;
      }
      const rec = recPool.pop() || { id: 0, t: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, kind: 0, team: 0, splash: false };
      rec.id = id; rec.t = prev.t + k * TICK_MS; rec.x = hx; rec.y = hy; rec.z = hz; rec.nx = nx; rec.ny = ny; rec.nz = nz;
      rec.kind = kind; rec.team = team; rec.splash = false;
      deaths.set(id, rec);
      if (pending.length >= 256) { const old = pending.shift(); deaths.delete(old.id); recPool.push(old); }
      pending.push(rec);
    }
  }
  const dustCols = new Map(), cDust = new THREE.Color(), cNeutral = new THREE.Color('#d8cfc0');
  function dustColor(x, y, z) {
    const rg = planet.regions;
    if (!rg || !rg.centers) return cNeutral;
    const l = Math.hypot(x, y, z) || 1;
    tmpP[0] = x / l; tmpP[1] = y / l; tmpP[2] = z / l;
    const b = rg.biomes[regionOf(tmpP, rg.centers)];
    let c = dustCols.get(b);
    if (!c) { c = new THREE.Color(GROUND[b] ? GROUND[b][2] : '#d8cfc0').lerp(cNeutral, 0.25); dustCols.set(b, c); }
    return c;
  }
  const tmpP = [0, 0, 0], lastImpact = [0, 0, 0, -1];
  const FX_FAR2 = 55 * 55;                                  // u^2: effects beyond this from the camera are skipped (fog)
  const farFromCamera = (x, y, z) => { const c = camera.position, dx = x - c.x, dy = y - c.y, dz = z - c.z; return dx * dx + dy * dy + dz * dz > FX_FAR2; };
  let impacts = 0;
  /** Play the impacts whose time has come (own projectiles on the own clock, the rest on the interpolated clock). */
  function drainImpacts(rt, rtOwn) {
    for (let i = 0; i < pending.length; i++) {
      const d = pending[i], own = ownIds.has(d.id);
      if (d.t > (own ? rtOwn : rt)) continue;
      lastImpact[0] = d.x; lastImpact[1] = d.y; lastImpact[2] = d.z; lastImpact[3] = d.kind; impacts++;
      const far = farFromCamera(d.x, d.y, d.z);                  // v5: no particles for impacts nobody can see
      if (d.kind >= 0 && !far && (own ? rtOwn : rt) - d.t < 1500) {
        const col = d.kind === 0 ? dustColor(d.x, d.y, d.z) : fxCol[d.team] || fxCol[0];
        fx.impact(d.x, d.y, d.z, d.nx, d.ny, d.nz, d.kind, col);
      }
      if (d.splash && !far) {
        const l = Math.hypot(d.x, d.y, d.z) || 1, wp = weaponFor(d.team, config), r = Math.max(0.8, wp.splashRadius || 1.5);
        if (projStyle(d.team).splash === 'spores') fx.spores(d.x, d.y, d.z, d.x / l, d.y / l, d.z / l, fxCol[d.team] || fxCol[0], r);
        else fx.shock(d.x, d.y, d.z, d.x / l, d.y / l, d.z / l, fxCol[d.team] || fxCol[0], r);
      }
      deaths.delete(d.id); firstSeen.delete(d.id); ownIds.delete(d.id);
      pending[i] = pending[pending.length - 1]; pending.pop(); i--;
      recPool.push(d);
    }
  }

  function drainEvents(rt) {
    while (evHead !== evTail && evT[evHead] <= rt) {
      const e = evRef[evHead]; evRef[evHead] = null; evHead = (evHead + 1) % EVQ;
      playEvent(e);
    }
  }

  // ---- scratch (no allocations in the hot path) ----
  const vP = new THREE.Vector3(), vF = new THREE.Vector3(), vR = new THREE.Vector3(), vT = new THREE.Vector3();
  const m4 = new THREE.Matrix4();
  const pivotUp = new THREE.Vector3(0, 1, 0);        // smoothed unit vector under the camera pivot
  const camFwd = new THREE.Vector3(0, 0, -1);        // camera yaw: tangent at pivotUp, parallel-transported
  const camRight = new THREE.Vector3(1, 0, 0);
  const camDir = new THREE.Vector3(0, 0, -1);        // actual camera look direction (world)
  const pivot = new THREE.Vector3();
  const localP = new THREE.Vector3(0, 1, 0);         // rendered local player position (unit)
  const localFace = new THREE.Vector3(0, 0, 1);
  let camPitch = -0.12, camDist = CAM.back, camLift = 0, localLift = 0;
  let kickX = 0, kickV = 0;                             // recoil spring (rad, rad/s) on top of camPitch, never permanent
  const aimDir = new THREE.Vector3(0, 0, -1);          // un-kicked look direction: the crosshair ray (aim stays exact during a kick)
  let haveCam = false, haveLocal = false;             // camera snaps to the local player the first time we see him
  let localVis = null;
  const frameOut = {
    up: [0, 1, 0], forward: [0, 0, -1], right: [1, 0, 0], camPitch: 0, radius: R,
    muzzleWorld: [0, R, 0], muzzleOffset: config.weapon.muzzleOffset, pitchMax: config.weapon.pitchMax,
    crosshairTarget: null, playerScreen: { x: 0, y: 0 }, cursorWorld: null, locked: false,
    lift: 0, eyeHeight: EYE,                           // v4: jump height of the local player and eye height (convergence)
  };
  const crossArr = [0, 0, 0];
  const cross = { targetType: null, targetId: -1, distance: 0 };
  const rayOut = { t: 0 };
  const ndc = new THREE.Vector3(), ray = new THREE.Vector3(), scr = { x: 0, y: 0 };
  let localTeam = -1;
  const SUNW = new THREE.Vector3(0.45, 0.8, 0.4).normalize();

  /** Parallel transport: project the old forward onto the new tangent plane (no pole flip). */
  function transport(fwd, up) {
    fwd.addScaledVector(up, -fwd.dot(up));
    if (fwd.lengthSq() < 1e-8) {               // degenerate: pick any perpendicular
      fwd.set(0, 1, 0).addScaledVector(up, -up.y);
      if (fwd.lengthSq() < 1e-8) fwd.set(1, 0, 0).addScaledVector(up, -up.x);
    }
    fwd.normalize();
  }

  /** Orient a root at unit p facing f (tangent); Y = up, Z = face. */
  function place(root, px, py, pz, fx, fy, fz, lift = 0) {
    vP.set(px, py, pz).normalize();
    vF.set(fx, fy, fz).addScaledVector(vP, -(fx * vP.x + fy * vP.y + fz * vP.z));
    if (vF.lengthSq() < 1e-8) vF.copy(camFwd).addScaledVector(vP, -camFwd.dot(vP));
    vF.normalize();
    vR.crossVectors(vP, vF);
    m4.makeBasis(vR, vP, vF);
    root.quaternion.setFromRotationMatrix(m4);
    root.position.copy(vP).multiplyScalar(R + lift);
  }

  /** World -> CSS px. Returns false when behind the planet, behind the camera or off screen. */
  function project(px, py, pz, out, lift) {
    vT.set(px, py, pz);
    const l = vT.length();
    if (l < 1.5) vT.multiplyScalar((R + lift) / l);       // unit vector given
    ray.copy(vT).sub(camera.position);
    const len = ray.length(); ray.divideScalar(len);
    const b = camera.position.dot(ray), c = camera.position.lengthSq() - R * R * 0.998;
    const disc = b * b - c;
    if (disc > 0) { const tHit = -b - Math.sqrt(disc); if (tHit > 0 && tHit < len - 0.3) return false; }
    ndc.copy(vT).project(camera);
    if (ndc.z > 1 || ndc.x < -1.2 || ndc.x > 1.2 || ndc.y < -1.2 || ndc.y > 1.2) return false;
    out.x = (ndc.x * 0.5 + 0.5) * cssW; out.y = (-ndc.y * 0.5 + 0.5) * cssH;
    return true;
  }
  const projectPop = (p, out) => project(p[0], p[1], p[2], out, BODY_H + 0.5);

  // ---- juice ----
  let shakeAmp = 0, shakeDur = 0.25, shakeT = 0;
  function shake(amount = 0.3, duration = 0.25) {
    const current = shakeT > 0 ? shakeAmp * shakeT / shakeDur : 0;
    if (amount >= current) { shakeAmp = amount; shakeDur = Math.max(0.01, duration); shakeT = shakeDur; }
  }

  // ---- stats ----
  const ring = new Float32Array(2048), ringT = new Float64Array(2048);
  let head = 0, count = 0, lastNow = 0;
  const sortBuf = new Float32Array(2048);
  const statsObj = { fps: 0, low1: 0, frameMs: 0, samples: 0 };
  let statsAt = 0, statsCalcAt = -1e9;
  function computeStats(now) {
    let n = 0, sum = 0;
    for (let i = 0; i < count; i++) {
      const k = (head - 1 - i + ring.length) % ring.length;
      if (now - ringT[k] > 5000) break;
      sortBuf[n++] = ring[k]; sum += ring[k];
    }
    if (!n) return statsObj;
    const s = sortBuf.subarray(0, n); s.sort();
    const worst = Math.max(1, Math.floor(n / 100));
    let ws = 0; for (let i = n - worst; i < n; i++) ws += s[i];
    statsObj.fps = 1000 * n / sum; statsObj.low1 = 1000 * worst / ws; statsObj.frameMs = sum / n; statsObj.samples = n;
    return statsObj;
  }
  function onKey(e) {
    if (e.code === 'F3') { e.preventDefault(); overlay.f3 = !overlay.f3; }
  }
  addEventListener('keydown', onKey);

  // ---- camera ----
  function yawBy(a) {
    if (!a) return;
    camRight.crossVectors(camFwd, pivotUp);
    const c = Math.cos(a), s = Math.sin(a);
    camFwd.multiplyScalar(c).addScaledVector(camRight, s);
    transport(camFwd, pivotUp);
  }

  function updateCamera(dt, nowS) {
    if (haveLocal) {
      const jump = pivotUp.distanceTo(localP) * R;
      if (!haveCam || jump > CAM.snapDist) {
        pivotUp.copy(localP);
        camFwd.copy(localFace); transport(camFwd, pivotUp);   // look where the player faces after a teleport/respawn
        camLift = localLift; camDist = CAM.back;
        haveCam = true;
      } else {
        pivotUp.lerp(localP, 1 - Math.exp(-CAM.follow * dt)).normalize();
        camLift += (localLift - camLift) * (1 - Math.exp(-CAM.liftFollow * dt));
      }
    }
    transport(camFwd, pivotUp);
    camRight.crossVectors(camFwd, pivotUp);
    // recoil: exact critically damped spring step (stable for any dt)
    if (kickX !== 0 || kickV !== 0) {
      const w = CAM.kickRate, e = Math.exp(-w * dt), c = kickV + w * kickX;
      kickX = (kickX + c * dt) * e; kickV = (kickV - w * c * dt) * e;
      if (Math.abs(kickX) < 1e-5 && Math.abs(kickV) < 1e-4) kickX = kickV = 0;
    }
    aimDir.copy(camFwd).multiplyScalar(Math.cos(camPitch)).addScaledVector(pivotUp, Math.sin(camPitch));
    const cp = Math.cos(camPitch + kickX), sp = Math.sin(camPitch + kickX);
    camDir.copy(camFwd).multiplyScalar(cp).addScaledVector(pivotUp, sp);
    pivot.copy(pivotUp).multiplyScalar(R + camLift + CAM.up).addScaledVector(camRight, CAM.right);
    // light collision: pull in when an object is between pivot and camera, ease back out
    let want = CAM.back;
    const hit = world.raycast(pivot.x, pivot.y, pivot.z, -camDir.x, -camDir.y, -camDir.z, 0, want + CAM.clearance, rayOut);
    if (hit >= 0) want = Math.max(CAM.minDist, rayOut.t - CAM.clearance);
    camDist = want < camDist ? want : camDist + (want - camDist) * (1 - Math.exp(-CAM.pushOut * dt));
    camera.position.copy(pivot).addScaledVector(camDir, -camDist);
    const cl = camera.position.length();
    if (cl < R + CAM.groundClear) camera.position.multiplyScalar((R + CAM.groundClear) / cl);
    if (shakeT > 0) {
      shakeT -= dt;
      const a = shakeAmp * Math.max(0, shakeT / shakeDur) * CAM.shakeScale;
      camera.position.addScaledVector(camRight, a * Math.sin(nowS * 71.3)).addScaledVector(pivotUp, a * Math.sin(nowS * 53.9 + 1.7));
    }
    camera.up.copy(pivotUp);
    vT.copy(pivot).addScaledVector(camDir, 12);
    camera.lookAt(vT);
    camera.updateMatrixWorld();
    camera.getWorldDirection(camDir);
    // sun: mostly overhead wherever you are, from a fixed compass side so turning does not move the light
    vT.copy(SUNW).addScaledVector(pivotUp, -SUNW.dot(pivotUp));
    if (vT.lengthSq() > 1e-6) vT.normalize().multiplyScalar(0.6);
    vT.add(pivotUp).normalize();
    sun.target.position.copy(pivotUp).multiplyScalar(R);
    sun.position.copy(sun.target.position).addScaledVector(vT, 50);
    sun.target.updateMatrixWorld();
  }

  /** Crosshair: ray from the camera through the screen centre vs. players, objects and the planet. */
  function updateCrosshair(localId) {
    const o = camera.position, d = aimDir;
    const tmin = Math.max(0, (pivot.x - o.x) * d.x + (pivot.y - o.y) * d.y + (pivot.z - o.z) * d.z);
    let best = tmin + CAM.aimRange, type = null, id = -1;
    // planet
    const b = o.dot(d), c = o.lengthSq() - R * R, disc = b * b - c;
    if (disc > 0) { const t = -b - Math.sqrt(disc); if (t > tmin && t < best) { best = t; type = 'ground'; } }
    // objects
    const oi = world.raycast(o.x, o.y, o.z, d.x, d.y, d.z, tmin, best, rayOut);
    if (oi >= 0) { best = rayOut.t; type = 'object'; id = oi; }
    // players
    for (let i = 0; i < pool.length; i++) {
      const v = pool[i];
      if (!v.root.visible || v.id === localId) continue;
      const p = v.root.position;
      const l = p.length();
      const r = v.infected ? COCOON_R : BODY_R, h = v.infected ? COCOON_H : BODY_H;
      const t = rayCylinder(o.x, o.y, o.z, d.x, d.y, d.z, p.x, p.y, p.z, p.x / l, p.y / l, p.z / l, r, h);
      if (t > tmin && t < best) { best = t; type = 'player'; id = v.id; }
    }
    const mx = localP.x * (R + localLift + MUZZLE), my = localP.y * (R + localLift + MUZZLE), mz = localP.z * (R + localLift + MUZZLE);
    frameOut.muzzleWorld[0] = mx; frameOut.muzzleWorld[1] = my; frameOut.muzzleWorld[2] = mz;
    if (type) {
      crossArr[0] = o.x + d.x * best; crossArr[1] = o.y + d.y * best; crossArr[2] = o.z + d.z * best;
      frameOut.crosshairTarget = crossArr;
      cross.distance = Math.hypot(crossArr[0] - mx, crossArr[1] - my, crossArr[2] - mz);
    } else {
      // v4: nothing under the crosshair (sky just above the close horizon of this small planet): aim at a virtual point
      // on the ray at about projectile range, so the shot follows the crosshair instead of diving into the ground
      const ts = tmin + CAM.skyAim;
      crossArr[0] = o.x + d.x * ts; crossArr[1] = o.y + d.y * ts; crossArr[2] = o.z + d.z * ts;
      frameOut.crosshairTarget = crossArr; cross.distance = 0;
    }
    frameOut.crosshairSky = !type;
    cross.targetType = type; cross.targetId = id;
  }

  // ---- v4 projectiles ----
  let pair0 = null, pair1 = null;
  function pickPair(t) {
    let i = buf.length - 1;
    while (i > 0 && buf[i - 1].t > t) i--;
    if (i === 0 && t < buf[0].t) pair0 = pair1 = buf[0];
    else if (t >= buf[buf.length - 1].t) pair0 = pair1 = buf[buf.length - 1];
    else { pair0 = buf[i - 1]; pair1 = buf[i]; }
  }
  function drawProjectiles(e0, e1, t, own) {
    const rows = e1.snap.projectiles || NONE;
    for (let i = 0; i < rows.length; i++) {
      const j = rows[i];
      if (ownIds.has(j[J_ID]) !== own) continue;
      if (e0 !== e1 && !e0.pids.has(j[J_ID]) && t < e1.t) continue;   // fired after e0: appears when the clock reaches it
      let tau = (t - e1.t) / 1000; if (tau > 0.25) tau = 0.25;
      drawProjectile(j, tau, t);
    }
    if (e0 === e1) return;
    const rows0 = e0.snap.projectiles || NONE;                       // ended between e0 and e1: fly on until the impact
    for (let i = 0; i < rows0.length; i++) {
      const j = rows0[i], id = j[J_ID];
      if (e1.pids.has(id) || ownIds.has(id) !== own) continue;
      const d = deaths.get(id);
      if (!d || t >= d.t) continue;
      drawProjectile(j, (t - e0.t) / 1000, t);
    }
  }
  function drawProjectile(j, tau, t) {
    const team = j[J_TEAM], wp = weaponFor(team, config), sp = wp.projectileSpeed || 1, g = wp.gravity;
    const vh0 = j[J_VH] || 0, h0 = j[J_H] != null ? j[J_H] : MUZZLE;
    const hs = j[J_HS] != null ? j[J_HS] : Math.sqrt(Math.max(0, sp * sp - vh0 * vh0));
    let h = h0 + vh0 * tau - 0.5 * g * tau * tau; if (h < 0.02) h = 0.02;
    const vh = vh0 - g * tau;
    const ang = hs * tau / R, ca = Math.cos(ang), sa = Math.sin(ang);
    const px = j[J_PX], py = j[J_PX + 1], pz = j[J_PX + 2], dx = j[J_DX], dy = j[J_DX + 1], dz = j[J_DX + 2];
    const nx = px * ca + dx * sa, ny = py * ca + dy * sa, nz = pz * ca + dz * sa;
    const ex = dx * ca - px * sa, ey = dy * ca - py * sa, ez = dz * ca - pz * sa;
    const v = Math.hypot(hs, vh) || 1, kh = hs / v, kv = vh / v, rr = R + h;
    const fs = firstSeen.get(j[J_ID]);
    const maxLen = projStyle(team).len || TRACER.length, minLen = Math.min(0.35, maxLen);
    let len = fs != null ? (t - fs) / 1000 * sp + minLen : maxLen;        // tracer grows out of the muzzle (v5: max per weapon)
    if (len > maxLen) len = maxLen; else if (len < minLen) len = minLen;
    proj.add(nx * rr, ny * rr, nz * rr, ex * kh + nx * kv, ey * kh + ny * kv, ez * kh + nz * kv, nx, ny, nz, team, len);
  }

  // ---- frame ----
  let frameNo = 0;
  function frame(nowMs, localId, predicted) {
    resize();
    const dtMs = lastNow ? Math.max(0, Math.min(250, nowMs - lastNow)) : 16.7;
    if (lastNow) { ring[head] = dtMs; ringT[head] = nowMs; head = (head + 1) % ring.length; if (count < ring.length) count++; }
    lastNow = nowMs;
    const dt = dtMs / 1000, nowS = nowMs / 1000;
    frameNo++;
    if (menu.on) { menuFrame(dt, nowS); return; }

    // pick the two snapshots around the render time
    let s0 = null, s1 = null, alpha = 0, rt = 0;
    if (buf.length) {
      rt = nowMs - clockOffset - interpMs;
      let i = buf.length - 1;
      while (i > 0 && buf[i - 1].t > rt) i--;
      if (i === 0 && rt < buf[0].t) { s0 = s1 = buf[0]; alpha = 0; }
      else if (rt >= buf[buf.length - 1].t) { s0 = s1 = buf[buf.length - 1]; alpha = 0; }
      else { s0 = buf[i - 1]; s1 = buf[i]; alpha = (rt - s0.t) / Math.max(1, s1.t - s0.t); }
    }
    const newest = buf.length ? buf[buf.length - 1] : null;
    const localRow = newest ? newest.idx.get(localId) : null;
    if (localRow) localTeam = localRow[P_TEAM];
    lastLocalId = localId;
    if (s0) drainEvents(rt);

    // players
    localVis = null;
    if (s0) {
      const rows = s0.snap.players;
      for (let i = 0; i < rows.length; i++) {
        const a = rows[i], id = a[P_ID];
        const isLocal = id === localId;
        const b = s1.idx.get(id) || a;
        const d = isLocal && localRow ? localRow : a;             // discrete state
        const v = vis(id);
        v.seen = frameNo;
        v.setTeam(d[P_TEAM]);
        if (isLocal && predicted && predicted.p) {
          v.p[0] = predicted.p[0]; v.p[1] = predicted.p[1]; v.p[2] = predicted.p[2];
          const f = predicted.face;                               // face optional
          if (f) { v.f[0] = f[0]; v.f[1] = f[1]; v.f[2] = f[2]; }
          else { v.f[0] = d[P_FX]; v.f[1] = d[P_FX + 1]; v.f[2] = d[P_FX + 2]; }
        } else {
          // nlerp unit vectors; snap if the jump is large (teleport / respawn)
          const dp = a[P_PX] * b[P_PX] + a[P_PX + 1] * b[P_PX + 1] + a[P_PX + 2] * b[P_PX + 2];
          const k = dp < 0.995 ? 1 : alpha;
          for (let c = 0; c < 3; c++) {
            v.p[c] = a[P_PX + c] + (b[P_PX + c] - a[P_PX + c]) * k;
            v.f[c] = a[P_FX + c] + (b[P_FX + c] - a[P_FX + c]) * k;
          }
        }
        const fl = d[P_FLAGS] | 0;
        const infected = (fl & flags.INFECTED) !== 0;
        const invuln = (fl & flags.INVULN) !== 0;
        const prog = infected ? 1 - (d[P_INFT] || 0) / countdown : 0;   // ASSUMPTION: infectT counts down from countdown
        // aim pitch: snapshot column 13 (remote), camera pitch for yourself
        let pitch;
        if (isLocal) pitch = predicted && predicted.pitch != null ? predicted.pitch : Math.max(-PITCH_MAX, Math.min(PITCH_MAX, camPitch));
        else { const pa = a[P_PITCH] ?? 0, pb = b[P_PITCH] ?? pa; pitch = pa + (pb - pa) * alpha; }
        const popped = v.animate(dt, nowS, infected, prog, infected ? (killerTeam.has(id) ? killerTeam.get(id) : -1) : -1, invuln, pitch);
        if (invuln) kit.mat.shield.opacity = 0.16 + 0.14 * (0.5 + 0.5 * Math.sin(nowS * 12));
        // jump height: snapshot column 12; local player from prediction
        const lift = isLocal && predicted && predicted.h != null ? predicted.h
          : ((a[P_H] || 0) + ((b[P_H] || 0) - (a[P_H] || 0)) * alpha);
        v.lift = lift;
        v.locomote(dt, R, lift);
        if (v.stepEvt) {                                          // levendiger: dust puff per footstep, ring on landing
          const big = v.stepEvt === 2; v.stepEvt = 0;
          const fl2 = Math.hypot(v.p[0], v.p[1], v.p[2]) || 1, ux0 = v.p[0] / fl2, uy0 = v.p[1] / fl2, uz0 = v.p[2] / fl2;
          const gx = ux0 * (R + 0.08), gy = uy0 * (R + 0.08), gz = uz0 * (R + 0.08);
          if (!infected && !farFromCamera(gx, gy, gz)) fx.dust(gx, gy, gz, ux0, uy0, uz0, big);
        }
        place(v.root, v.p[0], v.p[1], v.p[2], v.f[0], v.f[1], v.f[2], lift);
        v.root.visible = true;
        if (popped) {                                             // cocoon split: pop in the new team colour
          const h = lift + 0.6;
          fx.split(vP.x * (R + h), vP.y * (R + h), vP.z * (R + h), vP.x, vP.y, vP.z, fxCol[v.glowTeam] || fxCol[0]);
          if (isLocal) shake(0.2, 0.2);
        }
        if (isLocal) {
          localP.set(v.p[0], v.p[1], v.p[2]).normalize(); localFace.set(v.f[0], v.f[1], v.f[2]);
          localLift = lift; haveLocal = true; localVis = v;
        }
      }
    }
    // hide players that are gone
    for (let i = 0; i < pool.length; i++) {
      const v = pool[i];
      if (v.seen !== frameNo && v.root.visible) { v.root.visible = false; overlay.hideLabel(v.id); }
    }

    // projectiles (v4): p*(R+h), extrapolated along the great circle with hs, height with vh and gravity.
    // Own projectiles run on the newest server clock (no interpolation delay), the rest on the interpolated clock.
    proj.begin();
    if (s0) {
      const rtOwn = Math.max(rt, nowMs - clockOffset);
      drawProjectiles(s0, s1, rt, false);
      if (ownIds.size) { pickPair(rtOwn); drawProjectiles(pair0, pair1, rtOwn, true); }
      drainImpacts(rt, rtOwn);
    }
    proj.end();
    fx.update(dt);

    // camera + crosshair
    updateCamera(dt, nowS);
    if (localVis) localVis.root.visible = camDist > CAM.hideSelfDist;
    updateCrosshair(localId);
    world.update(dt, nowS, pivotUp, camera.position.length() - R);

    // input frame at the local player (yaw transported from the pivot onto the player's plane)
    vF.copy(camFwd); transport(vF, localP);
    vR.crossVectors(vF, localP);
    frameOut.up[0] = localP.x; frameOut.up[1] = localP.y; frameOut.up[2] = localP.z;
    frameOut.forward[0] = vF.x; frameOut.forward[1] = vF.y; frameOut.forward[2] = vF.z;
    frameOut.right[0] = vR.x; frameOut.right[1] = vR.y; frameOut.right[2] = vR.z;
    frameOut.camPitch = camPitch;
    frameOut.lift = localLift;
    if (project(localP.x, localP.y, localP.z, scr, localLift + MUZZLE)) { frameOut.playerScreen.x = scr.x; frameOut.playerScreen.y = scr.y; }

    // labels: teammates only (not yourself)
    for (let i = 0; i < pool.length; i++) {
      const v = pool[i];
      if (!v.root.visible) continue;
      if (v.id === localId || v.team !== localTeam || localTeam < 0) { overlay.hideLabel(v.id); continue; }
      const name = names.get(v.id);
      if (name && project(v.p[0], v.p[1], v.p[2], scr, v.lift + BODY_H + 0.35)) overlay.showLabel(v.id, name, config.teamColors[v.team], scr.x, scr.y);
      else overlay.hideLabel(v.id);
    }
    overlay.updatePops(dt, projectPop, scr);

    planet.setTime(nowS);
    if (warmPending) prewarm();                       // new world meshes (welcome): warm them before their first real frame
    renderer.render(scene, camera);

    if (overlay.f3 && nowMs - statsAt > 250) {        // graph + text refresh 4x per second
      statsAt = nowMs;
      computeStats(nowMs);
      const inf = renderer.info.render;
      overlay.drawF3(ring, head, count, statsObj, `${inf.calls} calls ${(inf.triangles / 1000).toFixed(0)}k tris x${renderScale}`);
    }
  }

  /**
   * cameraFrame(pointer) -> shared frame object for input.sample (valid until the next call).
   * If pointer.takeLook exists (input.js v2) the mouse/stick look since the last call is applied to the camera here.
   */
  function cameraFrame(pointer) {
    if (pointer && pointer.takeLook) {
      const l = pointer.takeLook();
      yawBy(l.yaw);
      camPitch = Math.max(CAM.pitchMin, Math.min(CAM.pitchMax, camPitch + l.pitch));
      frameOut.locked = !!pointer.locked;
      // keep the input frame in step with the yaw change of this frame
      vF.copy(camFwd); transport(vF, localP); vR.crossVectors(vF, localP);
      frameOut.forward[0] = vF.x; frameOut.forward[1] = vF.y; frameOut.forward[2] = vF.z;
      frameOut.right[0] = vR.x; frameOut.right[1] = vR.y; frameOut.right[2] = vR.z;
      frameOut.camPitch = camPitch;
    }
    return frameOut;
  }

  // ---- UI redesign 6 Dec: living menu background (orbiting camera, wandering figures of all races) ----
  const MENU = { walkers: 10, area: 6.5, speed: 2.1, orbit: 0.07, camDist: 11, camH: 3.4, lookH: 0.4, hopEvery: 6, shotEvery: 3.5 };
  const menu = { on: false, ang: 0.6, walkers: null, U: new THREE.Vector3(0, 1, 0), F: new THREE.Vector3(0, 0, 1), Rt: new THREE.Vector3(1, 0, 0) };
  const mrand = (() => { let s = 12345; return () => ((s = (s * 1103515245 + 12345) >>> 0) / 4294967296); })();
  function menuWalker(i) {
    const v = new PlayerVis(kit, config); v.id = -100 - i; v.lift = 0; scene.add(v.root); v.setTeam(i % config.teamColors.length);
    const a = mrand() * Math.PI * 2, r = Math.sqrt(mrand()) * MENU.area;
    return { v, x: Math.cos(a) * r, z: Math.sin(a) * r, h: mrand() * Math.PI * 2, tx: 0, tz: 0, wait: mrand() * 2, hopT: -1, nextHop: 2 + mrand() * MENU.hopEvery, nextShot: 1 + mrand() * MENU.shotEvery };
  }
  function menuPick(w) { const a = mrand() * Math.PI * 2, r = Math.sqrt(mrand()) * MENU.area; w.tx = Math.cos(a) * r; w.tz = Math.sin(a) * r; }
  function menuTo(x, z, lift, out) {   // local plane -> unit position on the planet
    return out.copy(menu.U).multiplyScalar(R).addScaledVector(menu.Rt, x).addScaledVector(menu.F, z).normalize().multiplyScalar(1 + 0 * lift);
  }
  const mP = new THREE.Vector3();
  function menuFrame(dt, nowS) {
    if (!menu.walkers) { menu.walkers = []; for (let i = 0; i < MENU.walkers; i++) { const w = menuWalker(i); menuPick(w); menu.walkers.push(w); } }
    for (const w of menu.walkers) {
      const v = w.v;
      if (w.wait > 0) { w.wait -= dt; }
      else {
        const dx = w.tx - w.x, dz = w.tz - w.z, d = Math.hypot(dx, dz);
        if (d < 0.4) { w.wait = 0.6 + mrand() * 2.2; menuPick(w); }
        else {
          const want = Math.atan2(dx, dz); let dh = want - w.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
          w.h += dh * (1 - Math.exp(-5 * dt));
          const s = MENU.speed * Math.min(1, d / 1.2);
          w.x += Math.sin(w.h) * s * dt; w.z += Math.cos(w.h) * s * dt;
        }
      }
      w.nextHop -= dt;
      if (w.nextHop <= 0 && w.hopT < 0) { w.hopT = 0; w.nextHop = 3 + mrand() * MENU.hopEvery; }
      let lift = 0;
      if (w.hopT >= 0) { w.hopT += dt; const T = 0.7; if (w.hopT >= T) w.hopT = -1; else lift = 1.4 * 4 * (w.hopT / T) * (1 - w.hopT / T); }
      w.nextShot -= dt;
      if (w.nextShot <= 0) { w.nextShot = 1.5 + mrand() * MENU.shotEvery; v.shot(); }
      menuTo(w.x, w.z, lift, mP);
      v.p[0] = mP.x; v.p[1] = mP.y; v.p[2] = mP.z;
      vT.copy(menu.Rt).multiplyScalar(Math.sin(w.h)).addScaledVector(menu.F, Math.cos(w.h));
      v.f[0] = vT.x; v.f[1] = vT.y; v.f[2] = vT.z;
      v.animate(dt, nowS, false, 0, -1, false, 0);
      v.lift = lift;
      v.locomote(dt, R, lift);
      v.stepEvt = 0;
      place(v.root, v.p[0], v.p[1], v.p[2], v.f[0], v.f[1], v.f[2], lift);
      v.root.visible = true;
    }
    // camera: slow orbit around the group, looking a little down at it
    menu.ang += dt * MENU.orbit;
    const ca = Math.cos(menu.ang), sa = Math.sin(menu.ang);
    vF.copy(menu.F).multiplyScalar(ca).addScaledVector(menu.Rt, sa);             // camera heading
    pivotUp.copy(menu.U); camFwd.copy(vF);
    camera.position.copy(menu.U).multiplyScalar(R + MENU.camH).addScaledVector(vF, -MENU.camDist);
    camera.up.copy(menu.U);
    vT.copy(menu.U).multiplyScalar(R + MENU.lookH).addScaledVector(vF, 2);
    camera.lookAt(vT);
    camera.updateMatrixWorld();
    vT.copy(SUNW).addScaledVector(pivotUp, -SUNW.dot(pivotUp));
    if (vT.lengthSq() > 1e-6) vT.normalize().multiplyScalar(0.6);
    vT.add(pivotUp).normalize();
    sun.target.position.copy(pivotUp).multiplyScalar(R);
    sun.position.copy(sun.target.position).addScaledVector(vT, 50);
    sun.target.updateMatrixWorld();
    fx.update(dt);
    world.update(dt, nowS, pivotUp, MENU.camH);
    overlay.updatePops(dt, projectPop, scr);
    planet.setTime(nowS);
    if (warmPending) prewarm();
    renderer.render(scene, camera);
  }
  function setMenu(on, focus) {
    on = !!on;
    if (focus) {
      menu.U.set(focus[0], focus[1], focus[2]).normalize();
      menu.F.set(0, 1, 0).addScaledVector(menu.U, -menu.U.y);
      if (menu.F.lengthSq() < 1e-6) menu.F.set(1, 0, 0).addScaledVector(menu.U, -menu.U.x);
      menu.F.normalize(); menu.Rt.crossVectors(menu.U, menu.F);
    }
    if (on === menu.on) return;
    menu.on = on;
    if (on) {
      haveCam = haveLocal = false; clockOffset = null; killerTeam.clear(); resetProjectiles(); kickX = kickV = 0;
      while (buf.length) spare.push(buf.pop());
      while (evHead !== evTail) { evRef[evHead] = null; evHead = (evHead + 1) % EVQ; }
      fx.clear();
      for (const v of pool) { v.root.visible = false; overlay.hideLabel(v.id); }
    } else if (menu.walkers) {
      for (const w of menu.walkers) w.v.root.visible = false;
    }
  }
  /** Portraits of the five races (transparent PNG data URLs) for the landing cards. */
  async function racePortraits(size = 200) {
    await ready;
    const ps = new THREE.Scene();
    ps.add(new THREE.HemisphereLight(0xdfe4ff, 0x40305a, 1.6));
    const key = new THREE.DirectionalLight(0xffffff, 2.4); key.position.set(1.5, 2.5, 3); ps.add(key);
    const H = kit.height;
    const pc = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    pc.position.set(0, H * 0.6, H * 2.35); pc.lookAt(0, H * 0.48, 0);
    const rt = new THREE.WebGLRenderTarget(size, size, { samples: 4 });
    rt.texture.colorSpace = THREE.SRGBColorSpace;
    const px = new Uint8Array(size * size * 4);
    const cv = document.createElement('canvas'); cv.width = cv.height = size;
    const c2 = cv.getContext('2d'), img = c2.createImageData(size, size);
    const prevClear = renderer.getClearColor(new THREE.Color()), prevAlpha = renderer.getClearAlpha();
    const out = [];
    for (let t = 0; t < config.teamColors.length; t++) {
      const v = new PlayerVis(kit, config); v.setTeam(t);
      v.animate(0.016, 0, false, 0, -1, false, 0);
      v.root.rotation.y = -0.45; ps.add(v.root);
      renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear();
      renderer.render(ps, pc);
      renderer.readRenderTargetPixels(rt, 0, 0, size, size, px);
      for (let y = 0; y < size; y++) img.data.set(px.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4);
      c2.putImageData(img, 0, 0);
      out.push(cv.toDataURL('image/png'));
      ps.remove(v.root);
    }
    renderer.setRenderTarget(null); renderer.setClearColor(prevClear, prevAlpha);
    rt.dispose();
    return out;
  }

  // ---- loop with optional fps cap ----
  let raf = 0, nextAt = 0;
  function loop(cb) {
    const tick = (now) => {
      raf = requestAnimationFrame(tick);
      if (fpsCap > 0) {
        const step = 1000 / fpsCap;
        if (now < nextAt - 1) return;
        nextAt = Math.max(nextAt + step, now - step);
      }
      cb(now);
    };
    raf = requestAnimationFrame(tick);
  }

  return {
    push, frame, cameraFrame, loop, shake,
    setMenu, racePortraits, get menuOn() { return menu.on; },
    /** v4: camera recoil kick of `rad` (peak ~33 ms after the shot, springs back in ~150 ms; aim is not moved). */
    kick(rad) { if (rad > 0) kickV += rad * CAM.kickRate * Math.E; },
    get kickPitch() { return kickX; },
    /**
     * v4: the local player fired (client estimate, see js/render/weapon.js): muzzle flash at sim.muzzleAim right now,
     * gun + body recoil. From then on the server's 'shot' events of the local player do not flash again.
     * me = net.local ({p, face, pitch, h}); aimDist = the sent convergence distance.
     */
    localShot(me, aimDist, team) {
      predictShots = true;
      if (!me || !me.p || !me.face) return;
      const v = lastLocalId != null ? visById.get(lastLocalId) : null;
      if (v) v.shot();
      if (!muzzleWorld(me.p, me.face, me.pitch, aimDist, me.h || 0)) return;
      const tm = team != null && team >= 0 ? team : (v ? v.team : 0), st = projStyle(tm);
      fx.muzzle(mzPos[0], mzPos[1], mzPos[2], mzDir[0], mzDir[1], mzDir[2], fxCol[tm] || fxCol[0], st.flash, st.sparks);
    },
    /** v4 debug: { projectiles drawn, pending impacts, own ids } */
    projInfo() { return { drawn: proj.count, pending: pending.length, own: ownIds.size, seen: firstSeen.size, impacts, lastImpact: lastImpact.slice() }; },
    /** popup(text, p, color?, dur?) — p: unit vector (sim position) or world point. */
    popup(text, p, color, dur, kind) { overlay.popup(text, p, color, dur, kind); },
    /** stats() -> { fps, low1, frameMs, samples } over the last 5 s (recomputed at most 4x per second). */
    stats(now = performance.now()) {
      if (now - statsCalcAt > 250) { statsCalcAt = now; computeStats(now); }
      return statsObj;
    },
    /** Shadows: this renderer has no real-time shadows (toon look + footprint discs), so this only stores the choice. */
    setShadows(on) { shadows = !!on; },
    get shadows() { return shadows; },
    /** ms the shader/texture pre-warm took after loading (0 = not yet). */
    get warmupMs() { return warmed; },
    fx,
    setRoster(list) { names.clear(); for (const p of list || []) names.set(p.id, p.name); },
    /** setObjects(rows [[x,y,z,r,h,kindIndex,hp,maxHp]] or [{p,r,h?,kind?,hp?,maxHp?}], seed) */
    setObjects(list, s = seed) { seed = s; applyRegions(s); world.setObjects(list, s); warmPending = modelsReady; },
    /** Override the region centres (tests); default = regionCenters(seed). */
    setRegions(centers) { applyRegions(seed, centers); },
    get regions() { return planet.regions; },
    /** v1 name, kept so old callers work (same as setObjects). */
    setObstacles(list, s = seed) { seed = s; applyRegions(s); world.setObjects(list, s); warmPending = modelsReady; },
    objHit(o, hp) { world.hit(o, hp); },
    objDestroyed(o) { world.destroy(o); },
    crosshairInfo() { return cross; },
    /** Point the camera yaw along a world direction (e.g. on spawn). */
    setCameraForward(dir, pitch) {
      camFwd.set(dir[0], dir[1], dir[2]); transport(camFwd, pivotUp);
      if (pitch != null) camPitch = Math.max(CAM.pitchMin, Math.min(CAM.pitchMax, pitch));
    },
    renderInfo() { const r = renderer.info.render; return { calls: r.calls, triangles: r.triangles, programs: renderer.info.programs ? renderer.info.programs.length : 0 }; },
    setRenderScale(s) { const v = Math.min(2, Math.max(0.25, +s || 1)); if (v === renderScale) return; renderScale = v; applyPixelRatio(); cssW = -1; },
    setFpsCap(n) { fpsCap = Math.max(0, n | 0); },
    /** blok C: effect detail 0.25..1 (particle counts; Auto/Low quality). */
    setFxDetail(k) { fx.setDetail(k); },
    get renderScale() { return renderScale; },
    get fpsCap() { return fpsCap; },
    get f3() { return overlay.f3; }, set f3(v) { overlay.f3 = v; },
    get modelsReady() { return modelsReady; },
    get camPitch() { return camPitch; },
    ready,
    clear() {
      haveCam = haveLocal = false; clockOffset = null; killerTeam.clear(); resetProjectiles(); kickX = kickV = 0;
      while (buf.length) spare.push(buf.pop());
      while (evHead !== evTail) { evRef[evHead] = null; evHead = (evHead + 1) % EVQ; }
      fx.clear();
      for (const v of pool) { v.root.visible = false; overlay.hideLabel(v.id); }
    },
    renderer, scene, camera, world, planet, CAM,
    dispose() {
      cancelAnimationFrame(raf); removeEventListener('keydown', onKey); if (ro) ro.disconnect();
      overlay.dispose(); renderer.dispose();
    },
  };
}
