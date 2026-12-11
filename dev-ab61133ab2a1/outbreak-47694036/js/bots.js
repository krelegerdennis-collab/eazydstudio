// Outbreak: bot AI (v2, Outbreak 0.3). Written by Claude (AI), Bot-AI & Balance engineer.
// Contract: docs/sim-api.md (v1 + v2).
//
//   createBot(id, level = CONFIG.bots.defaultLevel, seed = 1) -> { id, level, think(state) -> cmd }
//   cmd = { move, aim, pitch, fire, dash, jump? }
//
// - think() only READS the state (never writes it, never touches state.rng, no Math.random).
//   Every bot has its own mulberry32 RNG seeded from seed ^ hash(id): deterministic for the same
//   state sequence.
// - Level numbers come from (state.config || CONFIG).bots[level] (reactionTime, aimError, fireChance,
//   fleeHp, rescueChance, leadTarget, dodgeChance) plus bots.sightRange / bots.retargetInterval.
//   Behaviour constants that are not in the config are in BEHAVE below.
// - v2 behaviour:
//   * v4: own race weapon (weaponFor(team)); cmd.aimDist = eye distance to the aim point (convergence),
//     pitch from the EYE (player.eyeHeight), aim point raised by gravity*tof^2/2.
//   * 3D aim (v2): pitch = atan2(targetCentre - (muzzleHeight + myJumpHeight), horizontal distance) with a
//     level-dependent error; target centre = feet + height/2 (feet = his predicted jump height).
//   * Line of fire with heights: blocked only by a standing object (hp > 0) whose top is above the
//     bullet where the bullet crosses it. If centre aim is blocked the bot tries a higher aim point
//     (over low cover) and may jump to shoot over it.
//   * Cover: under fire (or low hp) the bot may move behind a standing object between it and the
//     enemy and peek from there. An enemy behind weak destructible cover: the bot may shoot the cover.
//   * Navigation: wander toward the action (enemy with most players around it), loose team cohesion,
//     object steering through objectsNear (cheap cell lookups), stuck detection.
//   * Dodge: jump over a shot that will hit (feet above the bullet on arrival) or dash sideways.
// - Cost: targets/cover re-evaluated every retargetInterval (staggered); per tick one line-of-fire
//   check (~12 cell lookups) and one steering pass (2 cell lookups).
import { CONFIG } from './config.js';
import { dot, tangent, anyTangent, moveAlongTo } from './sphere.js';
import { findPlayer, objectsNear, jumpHeight, weaponFor, objFlat, terrainOf, groundOf, feetOf, objGround, swarmTeam, inZone, rescuesLeft } from './sim.js';
import { SURF } from './terrain.js';
import { jumpArc, arcHeight, holdOn } from './jumparc.js';

/** 6 Dec terrain: what firstBlock returns when a hill (or the water surface) is in the line of fire. */
const HILL = { hp: Infinity, h: Infinity, terrain: true };

// Behaviour constants per level (not balance numbers; proposal: move to CONFIG.bots[level]).
const BEHAVE = {
  easy:   { prefDist: 9,  strafe: 0.55, coverChance: 0.25, shootCoverChance: 0.15, overCoverJump: 0.1, pitchErr: 0.35, dodge: 0.15, element: 0.4 },
  normal: { prefDist: 11, strafe: 0.8,  coverChance: 0.55, shootCoverChance: 0.4,  overCoverJump: 0.35, pitchErr: 0.3, dodge: 0.35, element: 0.8 },
  hard:   { prefDist: 13, strafe: 0.95, coverChance: 0.8,  shootCoverChance: 0.75, overCoverJump: 0.6, pitchErr: 0.25, dodge: 0.6, element: 1.2 },
};
// B (5 Dec, solo among bots): which bot is after which target, per state object (server only; think() still never
// writes the state). Used to keep at most cfg.bots.maxPerHuman bots on one human player.
const CLAIMS = new WeakMap();
function claimsFor(state) { let c = CLAIMS.get(state); if (!c) { c = new Map(); CLAIMS.set(state, c); } return c; }
const SHOOT_COVER_MAX_HP = 75;
const PICKUP_RANGE = 18;         // v7: u; an idle bot walks to an available power-up this close   // only shoot cover that dies in <= ~6 hits (trees, crystals, plants)
const COVER_MIN_H = 1.2;         // object must be at least this high to hide a body
const COVER_SEARCH = 9;          // u; max walk to a cover spot
const LOS_STEP = 2.0;            // u between cell lookups along a line of fire
const FLEE_CHECK = 5.0;          // s: low-hp progress window (bot sim: 3 s -> first-conv wins 35.6%, 5 s 34.3%, 7 s 31.7% + 1 long stall)
const FLEE_MIN_PROGRESS = 2.0;   // u: less than this in FLEE_CHECK s while low = dithering
const FLEE_HOLD = 4.0;           // s to keep the fixed flee direction
const FLEE_GOAL_DIST = 40;       // u: flee goal distance along that direction

// ---------------------------------------------------------------- small helpers

function hashStr(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

function mulberry32(seed) {
  let s = seed >>> 0;
  return function next() {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

/** Unit tangent at p, perpendicular to tangent u (= cross(p, u)). */
function sideOf(p, u, out) {
  out[0] = p[1] * u[2] - p[2] * u[1];
  out[1] = p[2] * u[0] - p[0] * u[2];
  out[2] = p[0] * u[1] - p[1] * u[0];
  return out;
}

function geo(a, b, R) {
  const d = dot(a, b);
  return R * Math.acos(d > 1 ? 1 : d < -1 ? -1 : d);
}

// Dedupe stamps for object queries (module-level; think() is synchronous so this is safe).
let stamp = new Int32Array(0), stampN = 0;
function nextStamp(n) {
  if (stamp.length < n) { stamp = new Int32Array(n); stampN = 0; }
  stampN++;
  if (stampN > 0x7ffffff0) { stamp.fill(0); stampN = 1; }
  return stampN;
}

const _n = [0, 0, 0], _q = [0, 0, 0], _qd = [0, 0, 0], _lv = [0, 0, 0];
/**
 * First standing object that stops a bullet fired from p along unit tangent u, starting at height h0
 * with slope (dh per u of horizontal distance), within `dist` u. Returns the object or null.
 * Exact geometry on the sphere (along-track atan2, cross-track asin); candidates via objectsNear
 * at points every LOS_STEP along the path.
 */
export function firstBlock(state, p, u, dist, h0, slope, R, pad) {
  const obs = state.obstacles;
  if (!obs || !obs.length) return null;
  const st = nextStamp(obs.length);
  sideOf(p, u, _n);
  let best = null, bestAlong = Infinity;
  const steps = Math.max(1, Math.ceil(dist / LOS_STEP));
  for (let k = 0; k <= steps; k++) {
    const s = Math.min(dist, k * LOS_STEP);
    let q = p;
    if (s > 0) { moveAlongTo(p, u, s, R, _q, _qd); q = _q; }
    const list = objectsNear(state, q);
    for (let m = 0; m < list.length; m++) {
      const i = list[m];
      if (stamp[i] === st) continue;
      stamp[i] = st;
      const o = obs[i];
      if (!(o.hp > 0) || objFlat(state, i)) continue;   // v7: bullets fly over pads and pickups
      const a = dot(o.p, p);
      const along = Math.atan2(dot(o.p, u), a) * R;
      const rr = o.r + pad;
      if (along < -rr || along > dist + rr) continue;
      const c = dot(o.p, _n);
      const cross = Math.asin(c > 1 ? 1 : c < -1 ? -1 : c) * R;
      if (Math.abs(cross) >= rr) continue;
      // Bullet over the footprint chord [along - w, along + w] (clamped to the path).
      const w = Math.sqrt(rr * rr - cross * cross);
      const s0 = Math.max(0, along - w), s1 = Math.min(dist, along + w);
      if (s1 < s0) continue;
      const hMin = Math.min(h0 + slope * s0, h0 + slope * s1);
      if (hMin < objGround(state, i) + o.h && along < bestAlong) { bestAlong = along; best = o; }
    }
  }
  // 6 Dec terrain: a hill between shooter and target (at most 10 samples, >= 1.2 u apart, the end point excluded)
  const ter = terrainOf(state);
  if (ter) {
    const ds = Math.max(1.2, dist / 10);
    for (let s = ds; s < Math.min(dist - 0.6, bestAlong); s += ds) {
      moveAlongTo(p, u, s, R, _q, _qd);
      if (ter.solid(_q[0], _q[1], _q[2]) > h0 + slope * s - 0.05) return HILL;
    }
  }
  return best;
}

// ---------------------------------------------------------------- v5 weapon helpers (shared with tools/ttk.js)

/**
 * Aim solution for weapon W at a target `hd` u away (horizontal) at height `th`: the aim point is raised by
 * the discrete gravity drop g/2 * tof * (tof + dt) (3 fixed-point iterations on the elevation).
 * Returns { pitch (from the eye), aimDist, slope (straight stand-in for the arc, from the muzzle), tof }.
 */
export function solveAim(W, hd, th, muzzleH, eyeH, dt = 1 / 30) {
  const g = W.gravity > 0 ? W.gravity : 0;
  const v = Math.max(1e-6, W.projectileSpeed);
  hd = Math.max(hd, 0.3);
  let t2 = th, tof = hd / v;
  for (let i = 0; i < (g > 0 ? 3 : 1); i++) {
    const e = Math.atan2(t2 - muzzleH, hd);
    tof = hd / (v * Math.cos(e));
    t2 = th + 0.5 * g * tof * (tof + dt);
  }
  // slope for line-of-fire checks: the arc lies between the chord to the target and the chord to the
  // raised aim point; their mean is a fair straight-line stand-in (equal to the chord without gravity).
  const slope = ((t2 - muzzleH) / hd + (th - muzzleH) / hd) / 2;
  return { pitch: Math.atan2(t2 - eyeH, hd), aimDist: Math.hypot(hd, t2 - eyeH), slope, tof };
}

const _rangeCache = new WeakMap();
/**
 * Effective range (u) of weapon W: straight weapons speed * lifetime; with gravity the farthest ground
 * distance over elevations 0..pitchMax (from muzzle height), limited by the lifetime.
 */
export function effRange(W, cfg = CONFIG) {
  let r = _rangeCache.get(W);
  if (r !== undefined) return r;
  const v = W.projectileSpeed, life = W.lifetime, g = W.gravity > 0 ? W.gravity : 0;
  if (!(g > 0)) r = v * life;
  else {
    const hm = cfg.player.muzzleHeight, pm = cfg.weapon.pitchMax || 0.6;
    r = 0;
    for (let k = 0; k <= 24; k++) {
      const e = (pm * k) / 24, vy = v * Math.sin(e);
      const tg = (vy + Math.sqrt(vy * vy + 2 * g * hm)) / g; // time to the ground
      r = Math.max(r, v * Math.cos(e) * Math.min(life, tg));
    }
  }
  _rangeCache.set(W, r);
  return r;
}

/**
 * Extra trigger pulls (after the first) a rescue needs with weapon W: damage rule
 * (balance.cocoonRescueDamage) or hit rule (infection.cocoonHitsToRescue); pellets and bursts count
 * per projectile (assumes about 2/3 of the pellets hit).
 */
function rescueTriggers(W, cfg) {
  const perTrig = W.burst * (W.pellets > 1 ? Math.max(1, Math.round(W.pellets * 0.67)) : 1);
  const need = (cfg.balance && cfg.balance.cocoonRescueDamage) || 0;
  const n = need > 0 ? Math.ceil(need / Math.max(1e-6, W.damage * perTrig) - 1e-9)
    : Math.ceil(cfg.infection.cocoonHitsToRescue / perTrig - 1e-9);
  return Math.max(0, n - 1);
}

/** Preferred fighting distance for weapon W at a behaviour level (base blaster range 24 -> ~B.prefDist). */
function prefFor(W, B, cfg) {
  const k = W.pellets > 1 ? 0.35 : 0.5; // scatter: get in close (burst at 0.5: closer made it too strong)
  return clamp(k * effRange(W, cfg), 4.5, 17) * (B.prefDist / 11.5);
}



/** Predicted jump height of player pl after `dt` more seconds (parabola; 0 when grounded/landed). */
function jumpHeightAt(pl, cfg, dt) {
  if (!(pl.jumpT > 0)) return 0;
  return arcHeight(pl.jumpT + dt, cfg, pl.jumpK === 1, pl.jumpRel || 0);   // 9 Dec: the shared arc (js/jumparc.js)
}

// ---------------------------------------------------------------- bot

export function createBot(id, level = CONFIG.bots.defaultLevel, seed = 1) {
  const rnd = mulberry32(((seed >>> 0) ^ hashStr(String(id))) >>> 0);
  const B = BEHAVE[level] || BEHAVE.normal;
  const m = {
    targetId: null, kind: null, goalId: null,
    reactUntil: 0, nextRetarget: -1,
    strafeSign: rnd() < 0.5 ? 1 : -1, nextStrafeFlip: 0,
    aimOff: 0, pitchOff: 0, nextAimOff: 0,
    fireOn: false, nextFireRoll: 0,
    prefDist: B.prefDist + (rnd() * 2 - 1) * 2,
    prefJit: (rnd() * 2 - 1) * 1.5, // v5: jitter on the weapon-dependent preferred distance
    wanderAng: (rnd() * 2 - 1) * 0.6, nextWanderAng: 0,
    beaconMind: (hashStr('b' + id) % 10) < 4,   // v7: ~40% of the bots go for the beacon when idle
    trackId: null, trackP: [0, 0, 0], vel: [0, 0, 0],
    rescueRoll: new Map(),
    lastTeam: -1, dodgedProj: -1,
    lastHp: -1, hitT: -99, coverRollT: -99,
    cover: null, coverSpot: [0, 0, 0], coverUntil: 0,
    shootCover: false,
    stuckP: [0, 0, 0], stuckT: 0, unstickUntil: 0, unstickSign: 1,
    // anti-dither: low hp and < FLEE_MIN_PROGRESS u in FLEE_CHECK s -> run to a fixed flee goal
    lowP: [0, 0, 0], lowT: -1, fleeGoal: [0, 0, 0], fleeUntil: -1,
  };
  const dirT = [0, 0, 0], side = [0, 0, 0], mv = [0, 0, 0], aimD = [0, 0, 0], tmp = [0, 0, 0],
    tmp2 = [0, 0, 0], pred = [0, 0, 0];

  function idle(me) {
    const f = me ? me.face : null;
    return { move: [0, 0, 0], aim: f ? [f[0], f[1], f[2]] : [1, 0, 0], pitch: 0, fire: false, dash: false };
  }

  /** Target selection, rescue decision and "where is the action" goal. */
  function pick(state, me, cfg, L, t, R, range) {
    const sight = cfg.bots.sightRange;
    const players = state.players;
    const maxHp = cfg.player.hp;
    const muzzle = cfg.player.muzzleHeight, bodyMid = cfg.player.height / 2;
    let best = null, bestScore = Infinity, goal = null, goalScore = Infinity;
    const crowdCos = Math.cos(20 / R);
    const claims = claimsFor(state), cap = cfg.bots.maxPerHuman || 0;
    const swarm = swarmTeam(state.teamCounts, cfg), swW = (cfg.swarm && cfg.swarm.botWeight) || 0;   // A2: hunt the swarm
    for (let i = 0; i < players.length; i++) {
      const q = players[i];
      if (q === me || q.team === me.team || q.state !== 'alive') continue;
      const d = geo(me.p, q.p, R);
      // Action goal: near + many players around it (fights).
      let crowd = 0;
      for (let j = 0; j < players.length; j++) if (j !== i && dot(players[j].p, q.p) > crowdCos) crowd++;
      const gs = d - 10 * crowd + rnd() * 6;
      if (gs < goalScore) { goalScore = gs; goal = q; }
      if (d > sight) continue;
      let score = d + 6 * (q.hp / maxHp) + rnd() * 2.5;
      if (q.invulnT > 0.3) score += 14;
      if (q.noInfectT > 0.5) score += 5;
      if (q.id === m.targetId) score -= 2.5;
      if (q.team === swarm) score -= swW;
      if (!q.bot && cap > 0 && q.id !== m.targetId) {   // B: max N bots on one human (soft: big penalty, not a ban)
        let n = 0;
        for (const [bid, c] of claims) if (bid !== id && c.id === q.id && c.until >= t) n++;
        if (n >= cap) score += 30;
      }
      if (d > 3 && score < bestScore) {
        const u = tangent(me.p, q.p, tmp);
        const g0 = groundOf(state, me.p), slope = (groundOf(state, q.p) + bodyMid - g0 - muzzle) / Math.max(d, 1);   // 6 Dec: absolute heights
        const o = u && firstBlock(state, me.p, u, d, g0 + muzzle, slope, R, cfg.weapon.projectileRadius);
        if (o) score += o.hp <= SHOOT_COVER_MAX_HP ? 5 : 10; // behind cover ("no x-ray")
      }
      if (score < bestScore) { bestScore = score; best = q; }
    }
    m.goalId = goal ? goal.id : null;

    // Rescue an infected teammate?
    let resc = null, rescD = Infinity;
    const speed = cfg.player.moveSpeed;
    for (let i = 0; i < players.length; i++) {
      const q = players[i];
      if (q === me || q.team !== me.team || q.state !== 'infected') continue;
      let r = m.rescueRoll.get(q.id);
      if (!r || t > r.until) {
        r = { until: t + q.infectT + 0.5, go: rnd() < L.rescueChance };
        m.rescueRoll.set(q.id, r);
      }
      if (!r.go) continue;
      const d = geo(me.p, q.p, R);
      const need = Math.max(0, d - 7) / speed + 7 / weaponFor(me.team, cfg).projectileSpeed +
        rescueTriggers(weaponFor(me.team, cfg), cfg) * weaponFor(me.team, cfg).fireCooldown;
      if (d > sight || need > q.infectT + 0.1) continue;
      if (rescuesLeft(state, q, cfg) <= 0) continue;   // 10 Dec Final Clash: a worn-out cocoon cannot be rescued
      if (d < rescD) { rescD = d; resc = q; }
    }

    let newId = best ? best.id : null, newKind = best ? 'enemy' : null;
    if (resc) {
      const k = findPlayer(state, resc.killerId);
      if (k && k.state === 'alive' && k.team !== me.team && k.invulnT <= 0 && k.hp <= weaponFor(me.team, cfg).damage * 2 &&
          geo(me.p, k.p, R) < range * 0.8) {
        newId = k.id; newKind = 'enemy';
      } else {
        newId = resc.id; newKind = 'cocoon';
      }
    }
    if (newId !== m.targetId || newKind !== m.kind) {
      m.reactUntil = t + (newKind === 'cocoon' ? 0.5 : 0.8 + 0.4 * rnd()) * L.reactionTime;
    }
    m.targetId = newId; m.kind = newKind;
    if (newKind === 'enemy') claimsFor(state).set(id, { id: newId, until: t + cfg.bots.retargetInterval * 1.5 });
    else claimsFor(state).delete(id);
    m.shootCover = rnd() < B.shootCoverChance;
  }

  /** Find a cover spot: a standing object (h >= COVER_MIN_H) with the enemy on the other side. */
  function findCover(state, me, enemy, cfg, R) {
    const obs = state.obstacles;
    if (!obs || !obs.length) return null;
    const st = nextStamp(obs.length);
    const u = tangent(me.p, enemy.p, tmp) || anyTangent(me.p, tmp);
    sideOf(me.p, u, tmp2);
    let best = null, bestS = Infinity;
    const pr = cfg.player.radius;
    for (let k = 0; k < 5; k++) {
      // Probe cells: here, toward/away from the enemy, both sides.
      let q = me.p;
      if (k > 0) {
        const dir = k === 1 ? u : k === 2 ? tmp2 : k === 3 ? [-tmp2[0], -tmp2[1], -tmp2[2]] : [-u[0], -u[1], -u[2]];
        moveAlongTo(me.p, dir, 4.5, R, _q, _qd); q = _q;
      }
      const list = objectsNear(state, q);
      for (let j = 0; j < list.length; j++) {
        const i = list[j];
        if (stamp[i] === st) continue;
        stamp[i] = st;
        const o = obs[i];
        if (!(o.hp > 0) || o.h < COVER_MIN_H) continue;
        const dme = geo(me.p, o.p, R);
        if (dme > COVER_SEARCH) continue;
        const de = geo(enemy.p, o.p, R);
        if (de < 4) continue; // enemy is right there
        const s = dme + Math.abs(de - m.prefDist) * 0.3 - Math.min(o.hp, 300) / 100;
        if (s < bestS) { bestS = s; best = o; }
      }
    }
    if (!best) return null;
    // Spot behind it: from the object centre away from the enemy.
    const away = tangent(best.p, enemy.p, _qd);
    if (!away) return null;
    away[0] = -away[0]; away[1] = -away[1]; away[2] = -away[2];
    moveAlongTo(best.p, away, best.r + pr + 0.35, R, m.coverSpot, _n);
    return best;
  }

  function steerObstacles(state, p, R, mvec, look) {
    const obs = state.obstacles;
    if (!obs || !obs.length) return;
    const pr = (state.config || CONFIG).player.radius;
    const st = nextStamp(obs.length);
    for (let k = 0; k < 2; k++) {
      let q = p;
      if (k === 1) { moveAlongTo(p, mvec, look * 0.8, R, _q, _qd); q = _q; }
      const list = objectsNear(state, q);
      for (let j = 0; j < list.length; j++) {
        const i = list[j];
        if (stamp[i] === st) continue;
        stamp[i] = st;
        const o = obs[i];
        if (!(o.hp > 0) || objFlat(state, i)) continue;   // v7: walk over pads/pickups
        const a = dot(p, o.p);
        const clear = o.r + pr + 0.35;
        const gap = R * Math.acos(a > 1 ? 1 : a) - clear;
        if (gap > look) continue;
        const toO = tangent(p, o.p, tmp);
        if (!toO) continue;
        const ahead = dot(mvec, toO);
        if (ahead <= 0) continue;
        sideOf(p, toO, side);
        const s = dot(mvec, side) >= 0 ? 1 : -1;
        const w = clamp(1 - gap / look, 0, 1);
        mvec[0] += (side[0] * s - toO[0]) * ahead * w;
        mvec[1] += (side[1] * s - toO[1]) * ahead * w;
        mvec[2] += (side[2] * s - toO[2]) * ahead * w;
      }
    }
  }

  function think(state) {
    const cfg = state.config || CONFIG;
    const me = findPlayer(state, id);
    if (!me || state.phase !== 'play' || me.state !== 'alive') {
      if (me) m.lastHp = me.hp;
      return idle(me);
    }
    let L = cfg.bots[level] || cfg.bots[cfg.bots.defaultLevel];
    const SE = cfg.bots.soloEase;
    if (SE) {   // B: exactly one human in the match -> bots react a bit slower and aim a bit worse
      let humans = 0;
      for (const q of state.players) if (!q.bot) humans++;
      if (humans === 1) L = { ...L, reactionTime: L.reactionTime * SE.react, aimError: L.aimError * SE.aim };
    }
    const R = cfg.planet.radius;
    const WG = cfg.weapon;                 // global: projectileRadius, pitchMax
    const W = weaponFor(me.team, cfg);     // v4: my race's weapon
    const P = cfg.player;
    const dt = 1 / cfg.tickRate;
    const range = effRange(W, cfg);
    m.prefDist = prefFor(W, B, cfg) + m.prefJit; // v5: per weapon (scatter/burst close, rifle far)
    const t = state.tick * dt;
    const p = me.p;

    if (me.team !== m.lastTeam) {
      m.lastTeam = me.team; m.nextRetarget = t; m.rescueRoll.clear(); m.cover = null;
    }
    if (m.lastHp >= 0 && me.hp < m.lastHp) m.hitT = t;
    m.lastHp = me.hp;

    // --- target (validity every tick, full re-evaluation every retargetInterval)
    let tg = m.targetId != null ? findPlayer(state, m.targetId) : null;
    if (tg) {
      const ok = m.kind === 'cocoon'
        ? tg.state === 'infected' && tg.team === me.team
        : tg.state === 'alive' && tg.team !== me.team;
      if (!ok) { tg = null; m.targetId = null; m.kind = null; m.nextRetarget = Math.min(m.nextRetarget, t + 0.1); }
    }
    if (t >= m.nextRetarget) {
      pick(state, me, cfg, L, t, R, range);
      m.nextRetarget = t + cfg.bots.retargetInterval * (0.85 + 0.3 * rnd());
      tg = m.targetId != null ? findPlayer(state, m.targetId) : null;
      // Cover: under fire or low hp, with an enemy target.
      const low0 = me.hp / Math.max(P.hp, me.hp) < L.fleeHp;
      if (m.cover && (!(m.cover.hp > 0) || t > m.coverUntil || !tg || m.kind !== 'enemy')) m.cover = null;
      if (!m.cover && t >= m.fleeUntil && tg && m.kind === 'enemy' && (t - m.hitT < 1.0 || low0) && t - m.coverRollT > 2.5) {
        m.coverRollT = t;
        if (rnd() < B.coverChance) {
          m.cover = findCover(state, me, tg, cfg, R);
          m.coverUntil = t + 2 + rnd() * 2;
        }
      }
    }

    // --- timers
    if (t >= m.nextStrafeFlip) {
      if (rnd() < 0.7) m.strafeSign = -m.strafeSign;
      m.nextStrafeFlip = t + 0.45 + rnd() * 1.0;
    }
    if (t >= m.nextAimOff) {
      m.aimOff = (rnd() * 2 - 1) * L.aimError;
      m.pitchOff = (rnd() * 2 - 1) * L.aimError * B.pitchErr;
      m.nextAimOff = t + 0.25 + rnd() * 0.25;
    }
    if (t >= m.nextFireRoll) {
      m.fireOn = rnd() < L.fireChance;
      m.nextFireRoll = t + 0.25;
    }

    const low = me.hp / Math.max(P.hp, me.hp) < L.fleeHp;
    mv[0] = 0; mv[1] = 0; mv[2] = 0;
    let fire = false, haveAim = false, dash = false, jump = false, pitch = 0, aimDist = null;
    // My muzzle height when the shot leaves (next step: jumpT advances one tick before firing).
    const myJ = jumpHeightAt(me, cfg, dt) + groundOf(state, me.p);   // 6 Dec: absolute (ground + jump)
    const myH = P.muzzleHeight + myJ;
    const eyeH = (P.eyeHeight != null ? P.eyeHeight : P.muzzleHeight) + myJ;
    /** v4: aim at horizontal distance hd, height th: pitch from the eye, aimDist, slope from the muzzle. */
    const aimAtH = (hd, th) => {
      const a = solveAim(W, hd, th, myH, eyeH, dt); // gravity-compensated (lob for the spore weapon)
      aimDist = a.aimDist; pitch = a.pitch;
      return a.slope; // slope of the line of fire from the muzzle (for firstBlock)
    };
    const J = cfg.jump;
    const canJump = !!J && J.enabled !== false && !(me.jumpT > 0) && !(me.jumpCd > 0);
    // 9 Dec F3: a bot picks a short hop or a long (held) jump. Long = keep the button down until the top.
    const hold = holdOn(cfg), arcFull = J ? jumpArc(cfg, false, 0) : null, arcTap = hold ? jumpArc(cfg, false, 2 * dt) : arcFull;
    if (m.jumpLong) {
      if (hold && me.jumpT > 0 && me.jumpK !== 1 && me.jumpT < arcFull.tUp) jump = true;
      else m.jumpLong = false;
    }

    if (tg) {
      const d = geo(p, tg.p, R);
      const u = tangent(p, tg.p, dirT) || anyTangent(p, dirT);
      sideOf(p, u, side);
      if (m.kind === 'cocoon') {
        const radial = clamp((d - 6) / 2, -0.5, 1);
        for (let k = 0; k < 3; k++) mv[k] = u[k] * radial + side[k] * m.strafeSign * 0.35;
        aimD[0] = u[0]; aimD[1] = u[1]; aimD[2] = u[2];
        haveAim = true;
        const cocH = cfg.infection.cocoonHeight > 0 ? cfg.infection.cocoonHeight : 1.0;
        const hd = Math.max(d, 0.5);
        const slope = aimAtH(hd, groundOf(state, tg.p) + cocH * 0.5);
        const blk = firstBlock(state, p, u, d, myH, slope, R, WG.projectileRadius);
        if (blk) for (let k = 0; k < 3; k++) mv[k] += side[k] * m.strafeSign;
        fire = t >= m.reactUntil && d < range * 0.9 && (!blk || (m.shootCover && blk.hp <= SHOOT_COVER_MAX_HP));
      } else {
        // --- target velocity estimate (for leading)
        if (m.trackId !== tg.id) {
          m.trackId = tg.id; m.vel[0] = 0; m.vel[1] = 0; m.vel[2] = 0;
        } else {
          const k = cfg.tickRate;
          for (let j = 0; j < 3; j++) m.vel[j] = m.vel[j] * 0.5 + (tg.p[j] - m.trackP[j]) * k * 0.5;
        }
        m.trackP[0] = tg.p[0]; m.trackP[1] = tg.p[1]; m.trackP[2] = tg.p[2];

        // --- movement: cover spot, or preferred distance + strafe (kite when low)
        let inCover = false;
        if (m.cover && m.cover.hp > 0) {
          const dc = geo(p, m.coverSpot, R);
          const uc = tangent(p, m.coverSpot, tmp2);
          if (dc > 0.6 && uc) {
            for (let k = 0; k < 3; k++) mv[k] = uc[k];
          } else {
            inCover = true; // peek: small side steps
            for (let k = 0; k < 3; k++) mv[k] = side[k] * m.strafeSign * 0.5;
          }
        } else {
          const pref = low ? range * 0.85 : m.prefDist;
          const radial = clamp((d - pref) / 3, -1, 1);
          for (let k = 0; k < 3; k++) mv[k] = u[k] * radial + side[k] * m.strafeSign * B.strafe;
          // v5: scatter bots dash in when the target is just out of their sweet spot
          if (!low && W.pellets > 1 && cfg.dash && cfg.dash.enabled && me.dashCd <= 0 && !(me.dashT > 0) &&
              d > pref + 3 && d < range * 1.3 && t >= m.reactUntil && rnd() < 2.0 * dt) {
            for (let k = 0; k < 3; k++) mv[k] = u[k];
            dash = true;
          }
        }

        // --- aim (horizontal lead + 3D pitch at the predicted body centre)
        const tof = d / W.projectileSpeed;
        let aimPt = tg.p;
        if (L.leadTarget) {
          for (let j = 0; j < 3; j++) pred[j] = tg.p[j] + m.vel[j] * tof;
          const l = Math.hypot(pred[0], pred[1], pred[2]) || 1;
          pred[0] /= l; pred[1] /= l; pred[2] /= l;
          aimPt = pred;
        }
        const a = tangent(p, aimPt, aimD) || u;
        if (a !== aimD) { aimD[0] = a[0]; aimD[1] = a[1]; aimD[2] = a[2]; }
        haveAim = true;
        const feet = groundOf(state, aimPt) + (L.leadTarget ? jumpHeightAt(tg, cfg, dt + tof) : jumpHeight(tg, cfg));
        const hd = Math.max(d, 0.5);
        const slope = aimAtH(hd, feet + P.height * 0.5);
        let blk = firstBlock(state, p, aimD, d, myH, slope, R, WG.projectileRadius);
        if (blk) {
          // Over low cover: aim at the top of the body instead.
          const keepP = pitch, keepD = aimDist;
          const slope2 = aimAtH(hd, feet + P.height * 0.88);
          const blk2 = firstBlock(state, p, aimD, d, myH, slope2, R, WG.projectileRadius);
          if (!blk2) blk = null;
          else { pitch = keepP; aimDist = keepD; }
          if (blk2 && canJump && !blk.terrain && groundOf(state, blk.p) + blk.h < myH + arcFull.peak && rnd() < B.overCoverJump * dt * 4) {
            jump = true; // jump to shoot over it
            m.jumpLong = hold && groundOf(state, blk.p) + blk.h >= myH + arcTap.peak;   // F3: a hop is enough for low cover
          }
        }
        if (blk && !inCover) for (let k = 0; k < 3; k++) mv[k] += side[k] * m.strafeSign * 0.8 + u[k] * 0.3;
        const coverShot = !!blk && !blk.terrain && m.shootCover && blk.hp <= SHOOT_COVER_MAX_HP && blk.h >= 1;
        fire = t >= m.reactUntil && m.fireOn && d < range * 0.95 && (!blk || coverShot) &&
          !(tg.invulnT > 0.25 && level !== 'easy');
      }
    } else {
      // --- wander toward the action
      const g = m.goalId != null ? findPlayer(state, m.goalId) : null;
      if (t >= m.nextWanderAng) {
        m.wanderAng = (rnd() * 2 - 1) * 0.6;
        m.nextWanderAng = t + 1.5 + rnd() * 2;
      }
      // v7: a power-up close by first, else (beacon-minded bots) the beacon when my team does not own it
      let gp = null;
      if (cfg.pickups && state.pickupIds) {
        let bd = PICKUP_RANGE;
        for (const oid of state.pickupIds) {
          const o = state.obstacles[oid];
          if (!o || !(o.hp > 0)) continue;
          const d = geo(p, o.p, R);
          if (d < bd) { bd = d; gp = o.p; }
        }
      }
      const bc = state.beacon;
      if (!gp && m.beaconMind && cfg.beacon && bc && bc.o >= 0 && bc.owner !== me.team) {
        const o = state.obstacles[bc.o];
        if (o && geo(p, o.p, R) > cfg.beacon.radius * 0.5) gp = o.p;
      }
      let u = gp ? tangent(p, gp, dirT) : g && g.state === 'alive' ? tangent(p, g.p, dirT) : null;
      if (!u) u = tangent(p, me.face, dirT) || anyTangent(p, dirT);
      sideOf(p, u, side);
      const wa = gp ? m.wanderAng * 0.3 : m.wanderAng;
      const c = Math.cos(wa), s = Math.sin(wa);
      for (let k = 0; k < 3; k++) mv[k] = u[k] * c + side[k] * s;
    }

    // --- low HP: drift toward the team centroid; team cohesion while wandering
    if ((low && !m.cover) || !tg) {
      let cx = 0, cy = 0, cz = 0, n = 0;
      const players = state.players;
      for (let i = 0; i < players.length; i++) {
        const q = players[i];
        if (q === me || q.team !== me.team || q.state !== 'alive') continue;
        cx += q.p[0]; cy += q.p[1]; cz += q.p[2]; n++;
      }
      const l = Math.hypot(cx, cy, cz);
      if (n > 0 && l > 1e-6) {
        tmp[0] = cx / l; tmp[1] = cy / l; tmp[2] = cz / l;
        const dc = geo(p, tmp, R);
        if (dc > 6) {
          const u = tangent(p, tmp, tmp);
          const w = low ? 0.8 : clamp((dc - 6) / 15, 0, 0.6);
          if (u) for (let k = 0; k < 3; k++) mv[k] += u[k] * w;
        }
      }
    }

    // --- anti-dither (low hp): kite vs. team-cohesion can cancel out. If a low-hp bot made less than
    //     FLEE_MIN_PROGRESS u in FLEE_CHECK s, it picks ONE flee direction (away from its target, else
    //     its facing turned by a random angle) and runs to a goal FLEE_GOAL_DIST away for FLEE_HOLD s
//     (drops its cover spot and takes no new one meanwhile; it keeps aiming and shooting).
    if (low && m.kind !== 'cocoon') {
      if (m.lowT < 0) { m.lowT = t; m.lowP[0] = p[0]; m.lowP[1] = p[1]; m.lowP[2] = p[2]; }
      else if (t - m.lowT >= FLEE_CHECK) {
        if (t >= m.fleeUntil && geo(p, m.lowP, R) < FLEE_MIN_PROGRESS) {
          let away = tg && m.kind === 'enemy' ? tangent(p, tg.p, tmp2) : null;
          if (away) { away[0] = -away[0]; away[1] = -away[1]; away[2] = -away[2]; }
          else {
            const a0 = (rnd() * 2 - 1) * Math.PI;
            const f = tangent(p, me.face, tmp2) || anyTangent(p, tmp2);
            sideOf(p, f, side);
            const c = Math.cos(a0), s2 = Math.sin(a0);
            for (let k = 0; k < 3; k++) tmp2[k] = f[k] * c + side[k] * s2;
            away = tmp2;
          }
          moveAlongTo(p, away, FLEE_GOAL_DIST, R, m.fleeGoal, _qd);
          m.fleeUntil = t + FLEE_HOLD;
          m.cover = null; // also endless peeking from cover counts as dithering
        }
        m.lowT = t; m.lowP[0] = p[0]; m.lowP[1] = p[1]; m.lowP[2] = p[2];
      }
    } else { m.lowT = -1; if (!low) m.fleeUntil = -1; }
    if (t < m.fleeUntil && low) {
      const uf = tangent(p, m.fleeGoal, tmp);
      if (uf) { mv[0] = uf[0]; mv[1] = uf[1]; mv[2] = uf[2]; }
    }

    // --- stuck detection: barely moved for 1 s while wanting to move -> side-step for 0.8 s
    let ml = Math.hypot(mv[0], mv[1], mv[2]);
    if (t >= m.stuckT) {
      if (ml > 0.3 && geo(p, m.stuckP, R) < 1.2 && !m.cover) {
        m.unstickUntil = t + 0.8; m.unstickSign = rnd() < 0.5 ? 1 : -1;
      }
      m.stuckP[0] = p[0]; m.stuckP[1] = p[1]; m.stuckP[2] = p[2];
      m.stuckT = t + 1;
    }
    if (t < m.unstickUntil && ml > 1e-6) {
      sideOf(p, mv, tmp);
      for (let k = 0; k < 3; k++) mv[k] = tmp[k] * m.unstickSign * ml - mv[k] * 0.3;
      ml = Math.hypot(mv[0], mv[1], mv[2]);
    }

    // --- objects
    if (ml > 1e-6) {
      mv[0] /= ml; mv[1] /= ml; mv[2] /= ml;
      const tl = tangent(p, mv, mv);
      if (tl) steerObstacles(state, p, R, mv, 2.4);
    }

    // --- aim error (yaw around the surface normal, plus pitch)
    if (haveAim) {
      sideOf(p, aimD, side);
      const c = Math.cos(m.aimOff), s = Math.sin(m.aimOff);
      for (let k = 0; k < 3; k++) aimD[k] = aimD[k] * c + side[k] * s;
      pitch += m.pitchOff;
    }

    // --- dodge: a shot will hit -> jump over it (feet above the bullet on arrival) or dash sideways
    const canDash = !!(cfg.dash && cfg.dash.enabled) && me.dashCd <= 0 && !(me.dashT > 0);
    if ((canJump && !jump) || canDash) {
      const projs = state.projectiles;
      const hitR = P.radius + WG.projectileRadius + 0.25;
      const look = W.projectileSpeed * 0.4;
      const cosNear = Math.cos(look / R);
      const myFeet = feetOf(state, me, cfg);
      for (let i = 0; i < projs.length; i++) {
        const pr = projs[i];
        if (pr.team === me.team || pr.id === m.dodgedProj || dot(pr.p, p) < cosNear) continue;
        const along = Math.atan2(dot(p, pr.dir), dot(p, pr.p)) * R;
        if (along <= 0) continue;
        sideOf(pr.p, pr.dir, tmp);
        const c = dot(p, tmp);
        const crossD = Math.asin(c > 1 ? 1 : c < -1 ? -1 : c) * R;
        if (Math.abs(crossD) > hitR) continue;
        const vh = pr.vh || 0;
        const hs = pr.hs > 0 ? pr.hs : Math.sqrt(Math.max(1e-6, W.projectileSpeed * W.projectileSpeed - vh * vh));
        const tta = along / hs;
        const hb = (pr.h ?? P.muzzleHeight) + vh * tta; // bullet height on arrival
        if (hb < myFeet - 0.05 || hb > myFeet + P.height + 0.05) continue; // misses anyway
        // Jump window: feet above hb+margin. parabola 4*peak*u*(1-u); +1 tick for takeoff.
        let tLow = Infinity, tHigh = -Infinity, tapOk = false;
        if (canJump) {
          const wF = arcFull.window(hb + 0.15);   // 9 Dec: from the shared arc (legacy parabola or gravity model)
          if (wF) { tLow = wF[0] + dt; tHigh = wF[1]; }
          const wT = hold ? arcTap.window(hb + 0.15) : null;   // F3: is a short hop enough?
          tapOk = !!wT && tta >= wT[0] + dt && tta <= wT[1];
        }
        const jumpPossible = tLow < tHigh;
        if (jumpPossible && tta > Math.min(tHigh, tLow + 0.12)) continue; // too early to decide
        const jumpOk = jumpPossible && tta >= tLow && tta <= tHigh;
        if (!jumpOk && !canDash) continue;
        m.dodgedProj = pr.id;
        if (rnd() >= (L.dodgeChance ?? B.dodge)) break;
        if (jumpOk && (!canDash || rnd() < 0.6)) { jump = true; m.jumpLong = hold && !tapOk; break; }
        if (canDash) {
          const sgn = crossD >= 0 ? 1 : -1;
          for (let k = 0; k < 3; k++) mv[k] = tmp[k] * sgn;
          dash = true;
        }
        break;
      }
      if (!dash && canDash && m.kind === 'cocoon' && tg) {
        const d = geo(p, tg.p, R);
        if (d > 9 && tg.infectT < 2.2 && rnd() < 0.2) dash = true; // hurry to the cocoon
      }
    }

    // 8 Dec dash elements: use the dash for the race field (B.element = tries per second while it makes sense),
    // and do not walk into an enemy field.
    const DE = cfg.dashElement;
    if (DE && DE.enabled) {
      if (!dash && canDash && tg && m.kind !== 'cocoon' && t >= m.reactUntil) {
        const d = geo(p, tg.p, R);
        const race = me.team;
        // offence (Glacians, Pyrrhi, Driftani, Thallans): field toward a close enemy; Tinies: heal when hurt in a fight
        const want = race === 4 ? (me.hp < P.hp * 0.7 && d < range) : (d < DE.radius + cfg.dash.speed * cfg.dash.duration + 1.5);
        const use = DE.botUse ? (DE.botUse[race] ?? 1) : 1;
        if (want && rnd() < (B.element || 0) * use * dt) {
          const u = tangent(p, tg.p, tmp2) || anyTangent(p, tmp2);
          sideOf(p, u, tmp);
          if (race === 4) for (let k = 0; k < 3; k++) mv[k] = tmp[k] * m.strafeSign;      // sideways: stay in the fight
          else for (let k = 0; k < 3; k++) mv[k] = u[k] * 0.8 + tmp[k] * m.strafeSign * 0.6; // past the enemy
          dash = true;
        }
      }
      const zs = state.zones;
      if (DE.botAvoid !== false && zs && zs.length && !dash && (mv[0] || mv[1] || mv[2])) {
        const ml = Math.hypot(mv[0], mv[1], mv[2]);
        _lv[0] = mv[0] / ml; _lv[1] = mv[1] / ml; _lv[2] = mv[2] / ml;
        if (tangent(p, _lv, _lv)) {
          moveAlongTo(p, _lv, 1.2, R, _q, _qd);
          for (const z of zs) {
            if (z.team === me.team || inZone(z, p, cfg) || !inZone(z, _q, cfg)) continue;
            sideOf(p, _lv, tmp);
            for (let k = 0; k < 3; k++) mv[k] = tmp[k] * m.strafeSign * ml;
            break;
          }
        }
      }
    }

    // 6 Dec terrain: never walk into lava (turn along the bank), and step out of it when you stand in it
    const ter = terrainOf(state);
    if (ter && (mv[0] || mv[1] || mv[2])) {
      const ml = Math.hypot(mv[0], mv[1], mv[2]);
      _lv[0] = mv[0] / ml; _lv[1] = mv[1] / ml; _lv[2] = mv[2] / ml;
      const inLava = ter.surface(p[0], p[1], p[2]) === SURF.LAVA;
      if (tangent(p, _lv, _lv)) {
        moveAlongTo(p, _lv, 1.6, R, _q, _qd);
        if (!inLava && ter.surface(_q[0], _q[1], _q[2]) === SURF.LAVA) {
          sideOf(p, _lv, tmp);
          const sg = m.strafeSign < 0 ? -1 : 1;
          for (let k = 0; k < 3; k++) { tmp[k] *= sg; mv[k] = tmp[k] * ml; }
          moveAlongTo(p, tmp, 1.6, R, _q, _qd);
          if (ter.surface(_q[0], _q[1], _q[2]) === SURF.LAVA) for (let k = 0; k < 3; k++) mv[k] = -_lv[k] * ml;
        }
      }
    }
    const aim = haveAim ? [aimD[0], aimD[1], aimD[2]] : [mv[0], mv[1], mv[2]];
    if (!(Math.abs(aim[0]) + Math.abs(aim[1]) + Math.abs(aim[2]) > 1e-9)) {
      aim[0] = me.face[0]; aim[1] = me.face[1]; aim[2] = me.face[2];
    }
    const pm = WG.pitchMax || 0;
    pitch = Number.isFinite(pitch) ? clamp(pitch, -pm, pm) : 0;
    const cmd = { move: [mv[0], mv[1], mv[2]], aim, pitch, fire: !!fire, dash };
    if (J) cmd.jump = jump;
    if (fire && m.kind === 'enemy' && cfg.raceSkill && cfg.raceSkill.enabled && !(me.skCd > 0)) cmd.skill = true;   // 10 Dec C3: race skill in a fight
    if (me.pkP > 0 && cfg.perks && cfg.perks.enabled) cmd.perk = 1 + ((Number(me.id) | 0) + (me.pkD || 0) + (me.pkF || 0) + (me.pkH || 0)) % 3;   // 10 Dec K3: a bot picks by itself, spread over the three
    if (fire && me.od >= 1 && cfg.overdrive && cfg.overdrive.enabled && m.kind === 'enemy') cmd.od = true;   // 10 Dec K1: overdrive in a fight
    if (aimDist != null && Number.isFinite(aimDist)) cmd.aimDist = clamp(aimDist, 1, 90); // v4 convergence
    return cmd;
  }

  return { id, level, think, get debug() { return m; } }; // debug: read-only view of the bot memory (tools)
}
