// Outbreak: authoritative game simulation (DOM-free, runs in Node and browser).
// Written by Claude (AI), Gameplay Programmer. Contract: docs/sim-api.md (v1 + v2 + v2.1 + v3 + v4). Rules: docs/gdd-shooter.md.
// All numbers come from the config passed to createMatch (default CONFIG).
//
// ---- v2 (0.3) quick reference for other agents ----
// - OBJECT CHANGES / SNAPSHOT: `snapshot(state)` CONSUMES the list of objects whose hp changed: its
//   `obj` field holds [[o, hp]] for every object hit since the PREVIOUS snapshot() call on this state,
//   and the call clears that list. So the server must call snapshot() exactly ONCE per send and give
//   that result to every client (or track objHit/objDestroyed events per client itself). A client
//   that (re)joins gets the full list from `objectsForWelcome(state)` (current hp included).
//   `takeObjChanges(state)` is the same consume-step on its own (snapshot() calls it).
// - Welcome objects: objectsForWelcome(state) -> [[x,y,z, r, h, kindIndex, hp, maxHp]] (full precision,
//   kindIndex = index in Object.keys(CONFIG.objects)).
// - Projectile snapshot rows: [id, team, px,py,pz, dx,dy,dz, h, vh] (h, vh rounded to 4 decimals).
// - Object `o` in events/obj = object id = index in state.obstacles.
// - state.obstacles is fixed after createMatch (only hp changes). The spatial index is cached by the
//   identity of that array; if you REPLACE the array (tests do), the index is rebuilt automatically.
//   Do not push into the array after the first step.
// - Destroyed object (hp <= 0): no collision, no hits. Players walk through, projectiles fly through.
// - Cocoon height: cfg.infection.cocoonHeight (fallback 1.0, not yet in config.js).
// - Pitch: cmd.pitch (rad, + = up). A valid cmd without pitch sets pitch 0 (contract); no/invalid cmd
//   keeps the previous pitch. Stored in pl.pitch (hashed).
//
// ---- v4 (docs/sim-api.md "v4: fysica en wapens") ----
// - weaponFor(pl.team) = CONFIG.weapons[team] over CONFIG.weapon. Projectiles start at the muzzle
//   (muzzleAim(): right = cross(face, up)) and fly to the eye's aim point at cmd.aimDist (convergence);
//   spread from state.rng; gravity per tick on vh; burst / pellets / splash. Projectile has hs.
//
// ---- v3 (docs/sim-api.md "v3: gebieden en steden") ----
// - With 5 teams + CONFIG.regions: state.spawns = regionCenters(seed) (js/regions.js) = the town plazas;
//   makeWorld() builds 5 towns (huts CONFIG.townKinds[t] + big buildings), neutral buildings in the
//   wilderness and region nature. state.regions = true. Otherwise the v2 generator (makeObjects).
//
// ---- v2.1 (docs/sim-api.md) ----
// - Snapshot player row: [id, team, hp, px,py,pz, fx,fy,fz, stateFlags, infectT, lastSeq, h, pitch]
//   (pitch = column 13, rad, 3 decimals).
// - createMatch players may carry `party` (string|null): see assignTeams(). Stored as pl.party.
// - Early-calm rules (CONFIG.balance): graceTime (KO in the first N s of play is auto-rescued, event
//   {type:'rescued', target, by:null, auto:true}), lastStandSize/lastStandInvuln/lastStandUntil
//   (event {type:'lastStand', id, t}), earlyDamageMult/earlyDamageTime. Missing keys = off.
//
// ---- interpretations (v1, still valid) ----
// - `time` is seconds of PLAY (0 during the countdown); `countdownT` holds the remaining freeze time.
//   Timers (invuln, infection, cooldowns) only run during play, so the 2 s spawn invuln starts when play starts.
// - Projectile `t` is its AGE in seconds (0 at fire, dies at weapon.projectileLifetime).
// - A projectile starts at the shooter (h = muzzleHeight + shooter jump height) and travels
//   muzzleOffset (3D distance along its pitched direction) in the firing tick, with hit checks, so
//   point-blank shots still hit and shots fired into a wall stop at the wall.
// - Killer-kill rescue: if the killer B of a cocoon A goes KO (by anyone), A is rescued (GDD 5.6).
// - Conversion: the victim joins the killer's CURRENT team at the end of the countdown. If the killer is
//   gone from the match, the victim keeps his team.
// - Rescue returns the victim to the team he had when he went KO (his `team`), not `origTeam`.
// - Hits on an invulnerable player consume the projectile and emit 'hit' with unchanged hp.
// - During noInfectT (minInfectionGap) hp cannot drop below 1 (GDD 5.5 proposal).
// - Time-out with a full tie (also after tieBreak) = shared win: `winner` = lowest tied team index,
//   `winners` = all tied teams, and the 'win' event carries `teams`.
// - Snapshot stateFlags bits: 1 infected, 2 invulnerable, 4 dashing, 8 no-infect window, 16 airborne.
//   Player rows get the jump height (3 decimals) appended as LAST column: [..., lastSeq, h].
// - Jump: jumpT = seconds since takeoff (0 = grounded). Height is a parabola (jumpHeight()). v2: no
//   dodge rule any more; a player is hit only if the projectile height is within [feet, feet+height]
//   with feet = his jump height. Objects still block a jumping player. Infected players cannot jump.
import { CONFIG } from './config.js';
import {
  dot, cross, tangent, tangentLen, anyTangent, moveAlongTo, rotate, randomPoint, geoDist,
  cubeCell, cubeGrid, gridSizeFor,
} from './sphere.js';
import { createRng, rngNext, rngRange, seedToUint } from './rng.js';
import { regionCenters, regionOf } from './regions.js';
import { terrainFor, SURF } from './terrain.js';
import { jumpArc, arcHeight, arcDuration, holdOn, glideOn, arcFallStart } from './jumparc.js';

export const FLAG_INFECTED = 1, FLAG_INVULN = 2, FLAG_DASH = 4, FLAG_NOINFECT = 8, FLAG_AIR = 16;
export const FLAG_PAD = 32, FLAG_SHIELD = 64, FLAG_RAPID = 128; // v7 (0.8): pad jump, shield / rapid power-up
const PHASE_CODE = { countdown: 1, play: 2, ended: 3 };
const DEFAULT_COCOON_HEIGHT = 1.0;

// ---------------------------------------------------------------- helpers

const cfgOf = (state) => state.config || CONFIG;

function cmpId(a, b) {
  const x = a.id, y = b.id;
  if (typeof x === 'number' && typeof y === 'number') return x - y;
  const sx = String(x), sy = String(y);
  return sx < sy ? -1 : sx > sy ? 1 : 0;
}

const idIndex = new WeakMap(); // players array -> Map(id -> player)
export function findPlayer(state, id) {
  let m = idIndex.get(state.players);
  if (!m) {
    m = new Map();
    for (const pl of state.players) m.set(pl.id, pl);
    idIndex.set(state.players, m);
  }
  return m.get(id) || null;
}

/** Speed multiplier for a team of n players (snowball brake). */
export function speedMult(n, cfg = CONFIG, fc = false) {
  const b = cfg.balance;
  const m = 1 + b.speedPerPlayerDiff * (b.idealTeamSize - n);
  const S = fc ? fcPart(cfg, 'soften') : null;   // 10 Dec Final Clash: smaller speed differences
  return Math.min(S && S.speedMultMax != null ? S.speedMultMax : b.speedMultMax, Math.max(S && S.speedMultMin != null ? S.speedMultMin : b.speedMultMin, m));
}
/** 10 Dec Final Clash: part `key` of cfg.finalClash when the rule and that part are switched on, else null. */
function fcPart(cfg, key) {
  const F = cfg.finalClash;
  return F && F.enabled && F[key] && F[key].enabled ? F[key] : null;
}
/** 10 Dec: true once the end-game rule 'Final Clash' is on in this match (it never goes off again). */
export function finalClashOn(state) { return state.fc > 0; }
/**
 * 10 Dec Final Clash wear: how many more times player q can be rescued (Infinity before Final Clash or when
 * the wear part is off). 0 = his cocoon cannot be rescued any more: he always stands up as a clone.
 */
export function rescuesLeft(state, q, cfg = cfgOf(state)) {
  const W = state.fc > 0 ? fcPart(cfg, 'wear') : null;
  return W ? Math.max(0, W.maxRescues - (q.fcRes || 0)) : Infinity;
}
/**
 * 10 Dec C2 home biome: speed factor of a player of `team` standing at p. In the region of his own (current)
 * race he walks homeBiome.speedMult faster. `view` = the match state, or the client's world view {seed}.
 */
export function homeMult(view, p, team, cfg) {
  const H = cfg.homeBiome;
  if (!H || !H.enabled) return 1;
  let c = view.regions && view.spawns ? view.spawns : view._rc;
  if (!c && !view.players && view.seed != null && cfg.regions && cfg.teams === 5) c = view._rc = regionCenters(view.seed);
  if (!c || team < 0 || team >= c.length) return 1;
  return regionOf(p, c) === team ? H.speedMult : 1;
}
/** 10 Dec K3 perks: extra max HP of this player. */
function perkHp(pl, cfg) { const P = cfg.perks; return P && P.enabled && pl.pkH > 0 ? P.hp * pl.pkH : 0; }
/** 10 Dec K3: a player who changes race loses his perks (event {type:'perkLost', id}). */
function dropPerks(state, pl) {
  if (!(pl.pkD > 0 || pl.pkF > 0 || pl.pkH > 0)) return;
  pl.pkD = 0; pl.pkF = 0; pl.pkH = 0;
  emit(state, { type: 'perkLost', id: pl.id });
}
/**
 * 10 Dec K3 perks: every perks.every s of play each player gets one choice (pl.pkP pending, event
 * {type:'perkOffer', n}); cmd.perk = 1 damage | 2 fire rate | 3 max HP takes it (event {type:'perk', id, k: 0..2}).
 */
function updatePerks(state, cfg, valid) {
  const P = cfg.perks;
  if (!P || !P.enabled || state.phase !== 'play') return;
  const n = state.perkN || 0;
  if (n < P.max && state.time >= P.every * (n + 1) - 1e-9) {
    state.perkN = n + 1;
    for (const pl of state.players) pl.pkP = (pl.pkP || 0) + 1;
    emit(state, { type: 'perkOffer', n: n + 1 });
  }
  for (let i = 0; i < state.players.length; i++) {
    const pl = state.players[i], c = valid[i];
    if (!(pl.pkP > 0) || !c || !(c.perk >= 1 && c.perk <= 3) || pl.state !== 'alive') continue;
    pl.pkP--;
    if (c.perk === 1) pl.pkD = (pl.pkD || 0) + 1;
    else if (c.perk === 2) pl.pkF = (pl.pkF || 0) + 1;
    else { pl.pkH = (pl.pkH || 0) + 1; pl.hp = Math.min(255, pl.hp + P.hp); }
    emit(state, { type: 'perk', id: pl.id, k: c.perk - 1 });
  }
}
/** 10 Dec K2: evolution level of race/team t (0 = none). */
export function evoLevel(state, t) { return (state.evo && state.evo[t]) || 0; }
/**
 * 10 Dec K2 'evolution for small teams': at each evolve.at time every race with 1..maxTeam players gains a
 * level (+dmg damage, fires `fire` faster, per level). Event {type:'evolve', team, level}.
 */
function updateEvolve(state, cfg) {
  const E = cfg.evolve;
  if (!E || !E.enabled || !E.at || state.phase !== 'play') return;
  const n = state.evoN || 0;
  if (n >= E.at.length || state.time < E.at[n] - 1e-9) return;
  state.evoN = n + 1;
  if (!state.evo) state.evo = new Array(state.teamCounts.length).fill(0);
  for (let t = 0; t < state.teamCounts.length; t++) {
    const c = state.teamCounts[t] || 0;
    if (c < 1 || c > E.maxTeam) continue;
    state.evo[t]++;
    emit(state, { type: 'evolve', team: t, level: state.evo[t] });
  }
}
/** 10 Dec K1/K2: damage factor of a real bullet from its shooter (overdrive) and his race (evolution). */
function skillDamageMult(state, pr, cfg) {
  let m = 1;
  const E = cfg.evolve, lv = evoLevel(state, pr.team);
  if (E && E.enabled && lv > 0) m *= 1 + E.dmg * lv;
  const OD = cfg.overdrive, PK = cfg.perks;
  if ((OD && OD.enabled) || (PK && PK.enabled)) {
    const sh = findPlayer(state, pr.owner);
    if (sh && OD && OD.enabled && sh.odT > 0) m *= OD.damageMult;
    if (sh && PK && PK.enabled && sh.pkD > 0 && sh.team === pr.team) m *= 1 + PK.dmg * sh.pkD;   // K3
  }
  // 10 Dec: in Final Clash the weapons that win end duels (Frost, Spore) hit a little softer
  const WN = state.fc > 0 ? fcPart(cfg, 'weaponNerf') : null;
  if (WN && WN.mult && WN.mult[pr.team] != null) m *= WN.mult[pr.team];
  return m;
}
/** Final Clash starts when only `atTeams` races are left or at `atTime` s of play; then stays on. */
function updateFinalClash(state, cfg) {
  const F = cfg.finalClash;
  if (!F || !F.enabled || state.fc > 0 || state.phase !== 'play') return;
  let alive = 0;
  for (let t = 0; t < state.teamCounts.length; t++) if (state.teamCounts[t] > 0) alive++;
  const byTeams = F.atTeams > 0 && alive <= F.atTeams && alive > 1 && !state.pz /* Patient Zero has 2 teams from the start */, byTime = F.atTime > 0 && state.time >= F.atTime - 1e-9;
  if (!byTeams && !byTime) return;
  state.fc = state.tick;
  emit(state, { type: 'finalClash', why: byTeams ? 'teams' : 'time', left: fcPart(cfg, 'wear') ? F.wear.maxRescues : -1 });
}

/** Height above the surface (u) of a player, parabola over the jump duration. 0 when grounded. */
export function jumpHeight(pl, cfg = CONFIG) {
  return pl.jumpT > 0 ? jumpHeightAtT(pl.jumpT, pl.jumpK === 1, cfg, pl.jumpRel || 0) : 0;
}
/** v7: height for jumpT seconds since takeoff; pad = launched by a jump pad (cfg.pads duration/peak). */
export function jumpHeightAtT(jumpT, pad, cfg = CONFIG, rel = 0) {
  return arcHeight(jumpT, cfg, pad, rel);   // 9 Dec F1/F2/F3: one arc for sim, client, protocol and bots (js/jumparc.js)
}
/** v7: duration (s) of the current jump of pl (normal jump or pad launch). */
export function jumpDur(pl, cfg = CONFIG) {
  return cfg.jump ? arcDuration(cfg, pl.jumpK === 1, pl.jumpRel || 0) : 0;
}
/** v7: object spec (config.objects[kind]) of object o, or {} */
export function objSpec(o, cfg = CONFIG) { return (cfg.objects && cfg.objects[o.kind]) || {}; }

/** 6 Dec terrain: the match terrain (js/terrain.js) of a state or client view ({seed, config}); null = flat world. */
export function terrainOf(state) {
  let t = state._ter;
  if (t === undefined) {
    t = state.seed != null ? terrainFor(state.seed, cfgOf(state)) : null;
    Object.defineProperty(state, '_ter', { value: t, writable: true, enumerable: false });
  }
  return t;
}
/** Ground height (u above R) under unit point p; 0 without terrain. */
export function groundOf(state, p) { const t = terrainOf(state); return t ? t.ground(p[0], p[1], p[2]) : 0; }
/** Ground under object index i (cached in the spatial index). */
export function objGround(state, i) { return getIndex(state).objG[i]; }
/**
 * 9 Dec (measuring only: not hashed, not in snapshots): counts a bullet that passes UNDER an airborne
 * player and would have hit him standing on the ground. Once per bullet and player.
 */
function jumpDodged(state, pl, pr, feet, hb, cfg) {
  if (!(pl.jumpT > 0) || pr.h >= feet - hb || pr.dj === pl.id) return;
  const g = groundOf(state, pl.p);
  if (pr.h >= g - hb && pr.h <= g + cfg.player.height + hb) { pr.dj = pl.id; state.jumpDodges = (state.jumpDodges || 0) + 1; }
}
/** Absolute feet height of a player: ground + jump height. */
export function feetOf(state, pl, cfg = cfgOf(state)) { return groundOf(state, pl.p) + jumpHeight(pl, cfg); }

/**
 * v7: the beacon's state travels as the object's hp (u16, no protocol change):
 * hp = 1 + (owner+1) + 6*(cap+1) + 36*q, q = capture progress 0..50 (of beacon.captureTime). Always > 0.
 */
export function beaconHp(owner, cap, prog, cfg = CONFIG) {
  const ct = (cfg.beacon && cfg.beacon.captureTime) || 1;
  const q = Math.max(0, Math.min(50, Math.round((prog / ct) * 50)));
  return 1 + (owner + 1) + 6 * (cap + 1) + 36 * q;
}
export function beaconInfo(hp) {
  const x = Math.max(0, Math.round(hp) - 1);
  return { owner: (x % 6) - 1, cap: (Math.floor(x / 6) % 6) - 1, progress: Math.min(1, Math.floor(x / 36) / 50) };
}

/** v7: the jump pad under unit point p (standing, within its footprint), or null. Works on a client view too. */
export function padUnder(state, p) {
  const cfg = cfgOf(state);
  const ix = getIndex(state);
  const list = ix.objBuckets[cubeCell(p, ix.N)];
  for (let k = 0; k < list.length; k++) {
    const i = list[k];
    if (!ix.pad[i]) continue;
    const o = state.obstacles[i];
    if (o.hp > 0 && dot(p, o.p) > Math.cos(o.r / cfg.planet.radius)) return o;
  }
  return null;
}
/** v7: true when object i of this state/view has no collision (pads, pickups). */
export function objFlat(state, i) { return getIndex(state).flat[i] === 1; }

/**
 * A2 (8 Dec): the 'swarm' team: the single largest team when it has at least cfg.swarm.lead players more than the
 * second largest, else -1. Pure function of teamCounts (client and bots use it too). Off when cfg.swarm is off.
 */
export function swarmTeam(teamCounts, cfg = CONFIG) {
  const S = cfg.swarm;
  if (!S || !S.enabled || !teamCounts) return -1;
  let a = -1, b = -1, t1 = -1;
  for (let t = 0; t < teamCounts.length; t++) {
    const n = teamCounts[t];
    if (n > a) { b = a; a = n; t1 = t; } else if (n > b) b = n;
  }
  return a > 0 && a - Math.max(0, b) >= (S.lead || 0) ? t1 : -1;
}

/** Max HP for a player standing up in a team of n players. */
export function maxHpFor(n, cfg = CONFIG, base = cfg.player.hp) {
  return base + (n <= 2 ? cfg.balance.lastTeamBonusHp : 0);
}

/**
 * v2.1 early damage ramp: weapon damage x mult, mult goes linearly from balance.earlyDamageMult at
 * play time 0 to 1 at balance.earlyDamageTime (off when earlyDamageTime is 0/missing).
 */
export function earlyDamageMult(time, cfg = CONFIG) {
  const b = cfg.balance || {};
  const T = b.earlyDamageTime || 0;
  if (!(T > 0) || time >= T) return 1;
  const m0 = Number.isFinite(b.earlyDamageMult) ? b.earlyDamageMult : 1;
  return m0 + (1 - m0) * Math.max(0, time) / T;
}

/** Index of an object kind in Object.keys(cfg.objects) (the kindIndex of the welcome message). */
export function kindIndex(kind, cfg = CONFIG) {
  return Object.keys(cfg.objects || {}).indexOf(kind);
}

/** Clamp a pitch to +-weapon.pitchMax (0 for non-numbers). */
export function clampPitch(pitch, cfg = CONFIG) {
  if (typeof pitch !== 'number' || !Number.isFinite(pitch)) return 0;
  const m = cfg.weapon.pitchMax || 0;
  return pitch > m ? m : pitch < -m ? -m : pitch;
}

// ---- v4 weapons per race
const _wCache = new WeakMap(); // cfg -> normalised weapons (cfg objects are frozen or copied per run)

function normWeapon(base, w) {
  const x = { ...base, ...(w || {}) };
  const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  for (const k of Object.keys(base)) if (k !== 'name') x[k] = num(x[k], base[k]);
  x.burst = Math.max(1, Math.floor(x.burst));
  x.pellets = Math.max(1, Math.floor(x.pellets));
  x.burstGap = Math.max(0, x.burstGap);
  x.spreadMax = Math.max(0, x.spreadMax);
  return x;
}

/**
 * The weapon of team `team` (v4): cfg.weapons[team] over the classic cfg.weapon (fallback/alias:
 * projectileLifetime -> lifetime; missing fields mean no gravity, no spread, burst 1, pellets 1, no splash).
 * Cached per cfg object: do not mutate a config after its first match.
 */
export function weaponFor(team, cfg = CONFIG) {
  let c = _wCache.get(cfg);
  if (!c) {
    const W = cfg.weapon || {};
    const base = normWeapon({
      name: 'Blaster', damage: 0, fireCooldown: 0.3, projectileSpeed: 0, lifetime: 1, gravity: 0,
      spreadBase: 0, spreadMove: 0, spreadAir: 0, spreadPerShot: 0, spreadMax: 0, spreadRecover: 0,
      burst: 1, burstGap: 0, pellets: 1, splashRadius: 0, splashDamage: 0, recoilPitch: 0,
    }, { damage: W.damage, fireCooldown: W.fireCooldown, projectileSpeed: W.projectileSpeed, lifetime: W.projectileLifetime });
    const list = Array.isArray(cfg.weapons) ? cfg.weapons.map((w) => normWeapon(base, w)) : [];
    c = { base, list };
    _wCache.set(cfg, c);
  }
  return c.list[team] || c.base;
}

/** Clamp a convergence distance to [1, 90] u (default weapon.defaultAimDist for non-numbers). */
export function clampAimDist(d, cfg = CONFIG) {
  const def = (cfg.weapon && cfg.weapon.defaultAimDist) || 30;
  if (typeof d !== 'number' || !Number.isFinite(d)) return Math.min(90, Math.max(1, def));
  return d < 1 ? 1 : d > 90 ? 90 : d;
}

function isVec3(v) {
  return Array.isArray(v) && v.length === 3 &&
    Number.isFinite(v[0]) && Number.isFinite(v[1]) && Number.isFinite(v[2]) &&
    Math.abs(v[0]) < 1e6 && Math.abs(v[1]) < 1e6 && Math.abs(v[2]) < 1e6;
}

/**
 * Validate a cmd. Returns the cmd if usable, otherwise null (= no input).
 * Missing optional fields are fine (no move / keep aim / pitch 0 / no fire); a present but malformed
 * field invalidates the whole cmd (also pitch NaN/Infinity/non-number). Pitch is clamped in step().
 */
export function validateCmd(c) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) return null;
  if (c.move !== undefined && !isVec3(c.move)) return null;
  if (c.aim !== undefined && !isVec3(c.aim)) return null;
  if (c.pitch !== undefined && !(typeof c.pitch === 'number' && Number.isFinite(c.pitch))) return null;
  if (c.aimDist !== undefined && !(typeof c.aimDist === 'number' && Number.isFinite(c.aimDist))) return null;
  if (c.fire !== undefined && typeof c.fire !== 'boolean') return null;
  if (c.dash !== undefined && typeof c.dash !== 'boolean') return null;
  if (c.jump !== undefined && typeof c.jump !== 'boolean') return null;
  if (c.seq !== undefined && !(Number.isSafeInteger(c.seq) && c.seq >= 0)) return null;
  if (c.lag !== undefined && !(typeof c.lag === 'number' && Number.isFinite(c.lag) && c.lag >= 0)) return null;
  if (c.assist !== undefined && typeof c.assist !== 'boolean') return null;
  if (c.od !== undefined && typeof c.od !== 'boolean') return null;
  if (c.perk !== undefined && !(c.perk === 0 || c.perk === 1 || c.perk === 2 || c.perk === 3)) return null;   // 10 Dec K3
  if (c.skill !== undefined && typeof c.skill !== 'boolean') return null;   // 10 Dec C3 race skill (E)   // 10 Dec K1 overdrive (Q)
  return c;
}

function getCmd(cmds, id) {
  if (!cmds) return undefined;
  if (cmds instanceof Map) return cmds.get(id);
  if (typeof cmds === 'object') return cmds[id];
  return undefined;
}

// ---------------------------------------------------------------- world generation

function makeSpawns(rng, nTeams) {
  let pts;
  if (nTeams === 5) {
    // Triangular bipyramid: 2 poles + 3 on the equator (GDD 2).
    const s = Math.sqrt(3) / 2;
    pts = [[0, 1, 0], [1, 0, 0], [-0.5, 0, s], [0, -1, 0], [-0.5, 0, -s]];
  } else {
    // Fibonacci sphere for any other team count.
    pts = [];
    const ga = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < nTeams; i++) {
      const y = nTeams === 1 ? 1 : 1 - (2 * i + 1) / nTeams;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      pts.push([Math.cos(ga * i) * r, y, Math.sin(ga * i) * r]);
    }
  }
  // Random rotation per seed so spawn spots are not fixed.
  const axis = randomPoint(() => rngNext(rng));
  const ang = rngRange(rng, 0, Math.PI * 2);
  return pts.map((p) => {
    const q = rotate(p, axis, ang);
    const l = Math.hypot(q[0], q[1], q[2]);
    return [q[0] / l, q[1] / l, q[2] / l];
  });
}

/** Pick a kind from `kinds` by cfg.objects[kind].weight (weights need not sum to 1). */
function pickKind(rng, kinds, objects) {
  let total = 0;
  for (const k of kinds) total += Math.max(0, (objects[k] && objects[k].weight) || 0);
  if (!(total > 0)) return kinds[0];
  let x = rngNext(rng) * total;
  for (const k of kinds) {
    x -= Math.max(0, (objects[k] && objects[k].weight) || 0);
    if (x < 0) return k;
  }
  return kinds[kinds.length - 1];
}

/** Pick a key of `map` ({kind: weight}) by weight. */
function pickWeighted(rng, map) {
  const keys = Object.keys(map);
  let total = 0;
  for (const k of keys) total += Math.max(0, map[k] || 0);
  if (!keys.length) return null;
  if (!(total > 0)) return keys[0];
  let x = rngNext(rng) * total;
  for (const k of keys) {
    x -= Math.max(0, map[k] || 0);
    if (x < 0) return k;
  }
  return keys[keys.length - 1];
}

/**
 * Placement helper shared by both generators: rejection test against the gap to every placed object
 * (coarse cube-grid buckets) and against `clear` = [[centre, radius]] free zones.
 */
function makePlacer(cfg, clear, ter = null) {
  const P = cfg.planet, R = P.radius;
  const objects = cfg.objects || {};
  const gap = P.obstacleMinGap || 0;
  const out = [];
  let maxR = 0;
  for (const k of Object.keys(objects)) maxR = Math.max(maxR, (objects[k].r || [0, 0])[1] || 0);
  const N = gridSizeFor(R, 8);
  const grid = cubeGrid(N);
  const reach = (2 * maxR + gap) / R + 1e-6;
  const nb = grid.neighbors(reach);
  const buckets = new Array(grid.count);
  const fits = (p, r) => {
    for (const [c, cr] of clear) if (geoDist(p, c, R) < cr + r) return false;
    if (ter && ter.ground(p[0], p[1], p[2]) < ter.level + 0.25) return false;   // 6 Dec: nothing in rivers / on banks
    const list = nb[cubeCell(p, N)];
    for (let n = 0; n < list.length; n++) {
      const b = buckets[list[n]];
      if (!b) continue;
      for (let m = 0; m < b.length; m++) {
        const o = out[b[m]];
        if (geoDist(p, o.p, R) < r + o.r + gap) return false;
      }
    }
    return true;
  };
  const add = (kind, p, r, h, hp) => {
    const id = out.length;
    out.push({ id, kind, p: [p[0], p[1], p[2]], r, h, hp, maxHp: hp });
    const c = cubeCell(p, N);
    (buckets[c] || (buckets[c] = [])).push(id);
  };
  const defOf = (kind) => objects[kind] || { r: [P.obstacleRadiusMin, P.obstacleRadiusMax], h: [1, 1], hp: 100 };
  const rebuild = () => {   // after out was filtered (ids renumbered)
    for (let c = 0; c < buckets.length; c++) buckets[c] = undefined;
    for (const o of out) { const c = cubeCell(o.p, N); (buckets[c] || (buckets[c] = [])).push(o.id); }
  };
  return { out, fits, add, defOf, rebuild };
}

/**
 * v2 objects (fallback when there are no regions, e.g. teams != 5): first planet.buildingCount buildings
 * (buildingKinds), then planet.obstacleCount nature objects (natureKinds), kinds by weight, r/h uniform
 * in the kind's range. Rejection sampling keeps obstacleMinGap between footprints and spawnClearRadius
 * (+r) around every spawn point.
 */
function makeObjects(rng, cfg, spawns) {
  const P = cfg.planet;
  const objects = cfg.objects || {};
  const pl = makePlacer(cfg, spawns.map((s) => [s, P.spawnClearRadius || 0]));
  const place = (kinds, count) => {
    if (!kinds || !kinds.length || !(count > 0)) return;
    const maxAttempts = count * 400;
    let placed = 0;
    for (let a = 0; a < maxAttempts && placed < count; a++) {
      const kind = pickKind(rng, kinds, objects);
      const def = pl.defOf(kind);
      const p = randomPoint(() => rngNext(rng));
      const r = rngRange(rng, def.r[0], def.r[1]);
      const h = rngRange(rng, def.h[0], def.h[1]);
      if (!pl.fits(p, r)) continue;
      pl.add(kind, p, r, h, def.hp);
      placed++;
    }
  };
  place(cfg.buildingKinds, P.buildingCount || 0);
  place(cfg.natureKinds, P.obstacleCount || 0);
  return pl.out;
}

/** Point at geodesic distance `dist` (u) from centre c in direction angle `ang` of the frame (e1, e2). */
function polarPoint(c, e1, e2, ang, dist, R) {
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const d = [ca * e1[0] + sa * e2[0], ca * e1[1] + sa * e2[1], ca * e1[2] + sa * e2[2]];
  const p = [0, 0, 0], f = [0, 0, 0];
  moveAlongTo(c, d, dist, R, p, f);
  return p;
}

/**
 * v3 world (docs/sim-api.md "v3: gebieden en steden"), deterministic per seed, in this order:
 * 1. per team t (0..4) a town around centres[t]: a free plaza (town.plazaRadius), town.huts huts of
 *    kind townKinds[t] on an inner ring and an outer ring (outer huts at the angles between the inner
 *    ones, so there are streets), then town.bigBuildings big buildings (regions[t].buildings) further out;
 * 2. planet.buildingCount neutral buildings (wilderness.buildings) outside every town;
 * 3. planet.obstacleCount nature objects: within planet.biomeRadius of the nearest centre the region's
 *    own mix (regions[t].nature, r/h x regions[t].scale), fading over biomeFade to the wilderness mix.
 * Every object keeps obstacleMinGap to the others and stays off every plaza.
 */
function makeWorld(rng, cfg, centers, ter = null) {
  const P = cfg.planet, R = P.radius;
  const T = cfg.town || {};
  const regions = cfg.regions || [];
  const wild = cfg.wilderness || {};
  const objects = cfg.objects || {};
  const towns = T.enabled !== false;
  const plaza = Math.max(towns ? T.plazaRadius || 0 : 0, P.spawnClearRadius || 0);
  const clearList = centers.map((c) => [c, plaza]);
  const pl = makePlacer(cfg, clearList, ter);
  const roll = (def, scale = 1) => [rngRange(rng, def.r[0], def.r[1]) * scale, rngRange(rng, def.h[0], def.h[1]) * scale];
  const range = (a, fb) => (Array.isArray(a) ? a : [fb, fb]);

  // 1. towns
  if (towns) {
    const hutsR = range(T.huts, 7), inR = range(T.innerRing, 10), outR = range(T.outerRing, 15.5);
    const bigN = range(T.bigBuildings, 1), bigR = range(T.bigRing, 20);
    const jit = T.hutJitter || 0;
    for (let t = 0; t < centers.length; t++) {
      const c = centers[t];
      const e1 = anyTangent(c), e2 = cross(c, e1);
      const hutKind = (cfg.townKinds || [])[t];
      const hutDef = hutKind && objects[hutKind];
      if (hutDef) {
        const n = hutsR[0] + Math.floor(rngNext(rng) * (hutsR[1] - hutsR[0] + 1));
        const nIn = Math.min(n, Math.max(3, Math.ceil(n * 0.6)));
        const nOut = n - nIn;
        const a0 = rngRange(rng, 0, Math.PI * 2);
        let placed = 0;
        const tryHut = (baseAng, ringR, tries) => {
          for (let k = 0; k < tries; k++) {
            const ang = baseAng + rngRange(rng, -jit, jit) * (1 + k * 0.5);
            const dist = rngRange(rng, ringR[0], ringR[1]);
            const [r, h] = roll(hutDef);
            const p = polarPoint(c, e1, e2, ang, dist, R);
            if (!pl.fits(p, r)) continue;
            pl.add(hutKind, p, r, h, hutDef.hp);
            placed++;
            return true;
          }
          return false;
        };
        for (let k = 0; k < nIn; k++) tryHut(a0 + (2 * Math.PI * k) / nIn, inR, 12);
        for (let k = 0; k < nOut; k++) tryHut(a0 + (2 * Math.PI * (k + 0.5)) / Math.max(1, nOut) + Math.PI / nIn, outR, 12);
        // Guarantee: anything that did not fit goes anywhere in the town belt.
        for (let k = 0; placed < n && k < 400; k++) {
          tryHut(rngRange(rng, 0, Math.PI * 2), [inR[0], outR[1]], 1);
        }
      }
      const bigKinds = (regions[t] && regions[t].buildings) || cfg.buildingKinds || [];
      if (bigKinds.length) {
        const nb = bigN[0] + Math.floor(rngNext(rng) * (bigN[1] - bigN[0] + 1));
        const b0 = rngRange(rng, 0, Math.PI * 2);
        for (let k = 0; k < nb; k++) {
          const kind = bigKinds[Math.floor(rngNext(rng) * bigKinds.length)];
          const def = pl.defOf(kind);
          for (let a = 0; a < 40; a++) {
            const ang = b0 + (2 * Math.PI * k) / nb + rngRange(rng, -0.4, 0.4) * (1 + a * 0.2);
            const dist = rngRange(rng, bigR[0], bigR[1]);
            const [r, h] = roll(def);
            const p = polarPoint(c, e1, e2, ang, dist, R);
            if (!pl.fits(p, r)) continue;
            pl.add(kind, p, r, h, def.hp);
            break;
          }
        }
      }
    }
  }

  const townOuter = towns ? range(T.bigRing, 20)[1] + 6 : plaza;

  // 2. neutral buildings in the wilderness (outside every town)
  const wildB = wild.buildings || cfg.buildingKinds || [];
  const nB = P.buildingCount || 0;
  for (let a = 0, placed = 0; wildB.length && a < nB * 400 && placed < nB; a++) {
    const kind = pickKind(rng, wildB, objects);
    const def = pl.defOf(kind);
    const p = randomPoint(() => rngNext(rng));
    const [r, h] = roll(def);
    const t = regionOf(p, centers);
    if (geoDist(p, centers[t], R) < townOuter + r) continue;
    if (!pl.fits(p, r)) continue;
    pl.add(kind, p, r, h, def.hp);
    placed++;
  }

  // 3. nature: region mix near the centre, wilderness mix near the borders
  const wildMix = wild.nature || Object.fromEntries((cfg.natureKinds || []).map((k) => [k, (objects[k] || {}).weight || 0]));
  const core = P.biomeRadius != null ? P.biomeRadius : 34, fade = Math.max(1e-6, P.biomeFade || 0);
  const nN = P.obstacleCount || 0;
  for (let a = 0, placed = 0; a < nN * 400 && placed < nN; a++) {
    const p = randomPoint(() => rngNext(rng));
    const t = regionOf(p, centers);
    const reg = regions[t];
    const d = geoDist(p, centers[t], R);
    if (towns && ter && d < range(T.outerRing, 15.5)[1] + 1) continue;   // 6 Dec: keep the streets between the huts open
    const f = Math.min(1, Math.max(0, 1 - (d - core) / fade));
    const own = reg && reg.nature && rngNext(rng) < f;
    const kind = pickWeighted(rng, own ? reg.nature : wildMix);
    if (!kind) break;
    const def = pl.defOf(kind);
    const [r, h] = roll(def, own && reg.scale > 0 ? reg.scale : 1);
    if (!pl.fits(p, r)) continue;
    pl.add(kind, p, r, h, def.hp);
    placed++;
  }
  // 4. v7 (voorstel C), last so the older world stays identical: base + low walls per plaza, the beacon
  //    (clears nature around it), jump pads, pickup spots, wilderness cover
  return makeFeatures(rng, cfg, centers, pl, clearList, roll, towns, townOuter);
}

/** Point of the sphere farthest from every centre (deterministic Fibonacci search). */
function farPoint(centers) {
  const N = 4000, ga = Math.PI * (3 - Math.sqrt(5));
  let best = [0, 1, 0], bestV = Infinity;
  for (let i = 0; i < N; i++) {
    const y = 1 - (2 * (i + 0.5)) / N, r = Math.sqrt(1 - y * y), a = ga * i;
    const p = [Math.cos(a) * r, y, Math.sin(a) * r];
    let m = -2;
    for (const c of centers) m = Math.max(m, dot(p, c));
    if (m < bestV) { bestV = m; best = p; }
  }
  return best;
}

/** v7 (voorstel C) world features; see makeWorld 1b. Order is fixed (determinism). */
function makeFeatures(rng, cfg, centers, pl, clearList, roll, towns, townOuter) {
  const R = cfg.planet.radius, objects = cfg.objects || {};
  const B = cfg.base, bKinds = cfg.baseKinds || [];
  const wild = (r, tries, fn) => {   // random wilderness point outside every town that fits
    for (let a = 0; a < tries; a++) {
      const p = randomPoint(() => rngNext(rng));
      const t = regionOf(p, centers);
      if (towns && geoDist(p, centers[t], R) < townOuter + r) continue;
      if (!pl.fits(p, r)) continue;
      fn(p); return true;
    }
    return false;
  };
  // base + walls (inside the plaza: no fits check, the plaza is kept free for them)
  if (towns && B && B.enabled !== false) {
    for (let t = 0; t < centers.length; t++) {
      const kind = bKinds[t], def = kind && objects[kind];
      if (!def) continue;
      const c = centers[t];
      pl.add(kind, c, def.r[0], def.h[0], def.hp);
      const w = objects.bulwark;
      if (!w) continue;
      const e1 = anyTangent(c), e2 = cross(c, e1), a0 = rngRange(rng, 0, Math.PI * 2);
      for (let k = 0; k < (B.walls || 0); k++) {
        const [r, h] = roll(w);
        pl.add('bulwark', polarPoint(c, e1, e2, a0 + (2 * Math.PI * k) / B.walls, B.wallDist, R), r * 0.75, h * 0.8, w.hp);
      }
    }
  }
  // beacon: farthest from every town
  const BC = cfg.beacon, bdef = objects.beacon;
  if (BC && BC.enabled !== false && bdef && centers.length >= 2) {
    const p = farPoint(centers), clr = BC.clear || 8;
    // remove what stands on the beacon square (wilderness only: the point is far from every town)
    const keep = pl.out.filter((o) => geoDist(o.p, p, R) >= clr + o.r);
    if (keep.length !== pl.out.length) {
      pl.out.length = 0;
      keep.forEach((o, i) => { o.id = i; pl.out.push(o); });
      pl.rebuild();
    }
    clearList.push([p, clr]);
    pl.add('beacon', p, bdef.r[0], bdef.h[0], beaconHp(-1, -1, 0, cfg));
    pl.out[pl.out.length - 1].maxHp = bdef.hp;
  }
  // jump pads: one at the edge of every plaza, more in the wilderness
  const P = cfg.pads, pdef = objects.jump_pad;
  if (P && pdef) {
    if (towns) for (let t = 0; t < centers.length; t++) {
      const c = centers[t], e1 = anyTangent(c), e2 = cross(c, e1), a0 = rngRange(rng, 0, Math.PI * 2);
      for (let k = 0, done = 0; k < 48 && done < (P.perTown || 0); k++) {   // 6 Dec: 48 tries, a bit further out (was 24: towns often had none)
        const p = polarPoint(c, e1, e2, a0 + k * 0.9, P.townDist + (k % 4) * 0.45, R);
        if (!pl.fits(p, pdef.r[0])) continue;
        pl.add('jump_pad', p, pdef.r[0], pdef.h[0], pdef.hp); done++;
      }
    }
    for (let k = 0; k < (P.wild || 0); k++) wild(pdef.r[0], 400, (p) => pl.add('jump_pad', p, pdef.r[0], pdef.h[0], pdef.hp));
  }
  // pickup spots (shield, rapid, heal in turn)
  const PU = cfg.pickups, puKinds = ['pu_shield', 'pu_rapid', 'pu_heal'].filter((k) => objects[k]);
  if (PU && puKinds.length) for (let k = 0; k < (PU.spots || 0); k++) {
    const kind = puKinds[k % puKinds.length], d = objects[kind];
    wild(d.r[0] + 1, 400, (p) => pl.add(kind, p, d.r[0], d.h[0], d.hp));
  }
  // 6 Dec: the UFO crate: placed now but taken (hp 0) until ufoAt x match length, then it 'respawns' once
  const ud = objects.pu_ufo;
  if (PU && ud && PU.ufoAt > 0) wild(ud.r[0] + 2, 400, (p) => {
    pl.add('pu_ufo', p, ud.r[0], ud.h[0], ud.hp);
    const o = pl.out[pl.out.length - 1]; o.hp = 0; o.respawnT = cfg.match.length * PU.ufoAt;
  });
  // indestructible cover in the wilderness
  const C = cfg.cover, wdef = objects.bulwark;
  if (C && wdef) for (let k = 0; k < (C.count || 0); k++) {
    const [r, h] = roll(wdef);
    wild(r, 400, (p) => pl.add('bulwark', p, r, h, wdef.hp));
  }
  return pl.out;
}

/** v7: pickups (take + respawn) and the beacon (capture), once per play tick after movement. */
function updatePickupsAndBeacon(state, dt) {
  const cfg = cfgOf(state), R = cfg.planet.radius, players = state.players, obs = state.obstacles;
  const PU = cfg.pickups;
  if (PU && state.pickupIds) for (const id of state.pickupIds) {
    const o = obs[id];
    if (!o || !objSpec(o, cfg).pickup) continue;   // tests may swap the obstacle list
    if (!(o.hp > 0)) {
      o.respawnT = Math.max(0, (o.respawnT || 0) - dt);
      if (o.respawnT <= 0) { o.hp = o.maxHp; state.objDirty.push(o.id); }
      continue;
    }
    const cosT = Math.cos((o.r + cfg.player.radius) / R);
    for (const pl of players) {
      if (pl.state !== 'alive' || dot(pl.p, o.p) <= cosT || jumpHeight(pl, cfg) > o.h + 0.5) continue;
      const what = objSpec(o, cfg).pickup;
      if (what === 'shield') pl.shieldT = PU.shieldT;
      else if (what === 'rapid') pl.rapidT = PU.rapidT;
      else if (what === 'heal') pl.hp = Math.min(maxHpFor(state.teamCounts[pl.team] || 0, cfg) + perkHp(pl, cfg), pl.hp + PU.heal);
      else if (what === 'ufo') { pl.shieldT = PU.ufoT; pl.rapidT = PU.ufoT; pl.hp = maxHpFor(state.teamCounts[pl.team] || 0, cfg) + perkHp(pl, cfg); }
      o.hp = 0; o.respawnT = what === 'ufo' ? 1e9 : PU.respawn; state.objDirty.push(o.id);
      emit(state, { type: 'pickup', id: pl.id, o: o.id, what });
      break;
    }
  }
  const BC = cfg.beacon, b = state.beacon;
  if (BC && b && b.o >= 0) {
    const o = obs[b.o];
    if (!o || !objSpec(o, cfg).beacon) return;
    const cosB = Math.cos(BC.radius / R);
    let team = -1, mixed = false;
    for (const pl of players) {
      if (pl.state !== 'alive' || dot(pl.p, o.p) <= cosB) continue;
      if (team === -1) team = pl.team; else if (pl.team !== team) { mixed = true; break; }
    }
    if (!mixed && team >= 0 && team !== b.owner) {
      if (b.cap !== team) { b.prog = Math.max(0, b.prog - dt * 2); if (b.prog <= 0) b.cap = team; }
      if (b.cap === team) {
        b.prog += dt;
        if (b.prog >= BC.captureTime - 1e-9) {
          b.owner = team; b.cap = -1; b.prog = 0;
          emit(state, { type: 'beacon', team });
        }
      }
    } else if (!mixed && b.prog > 0) {
      b.prog = Math.max(0, b.prog - dt * BC.decay);
      if (b.prog <= 0) b.cap = -1;
    }
    const hp = beaconHp(b.owner, b.cap, b.prog, cfg);
    if (hp !== o.hp) { o.hp = hp; state.objDirty.push(o.id); }
  }
}

// ---------------------------------------------------------------- teams (v2.1 parties)

/** Party key of a player entry: a non-empty string, else null (no party). */
function partyKey(x) { return typeof x === 'string' && x.length > 0 ? x : null; }

/**
 * Team index per player of `sorted` (players sorted by id). v2.1:
 * 1. Parties (same `party` string, >= 2 members) are placed first: biggest party first (tie: lowest
 *    first member). A party goes to the team with the fewest players (tie: lowest index) and fills it up
 *    to cap = max(teamSize, ceil(n / nTeams)); overflow spills to the next team index (wrapping) that
 *    still has room. Party members keep id order.
 * 2. Everybody else (no party or a party of 1) in id order goes to the team with the fewest players
 *    (tie: lowest index). Without parties this is exactly the v1 rule `i % nTeams`.
 */
function assignTeams(sorted, nTeams, teamSize) {
  const n = sorted.length;
  const out = new Array(n).fill(-1);
  if (!(nTeams > 0)) return out.fill(0);
  const cap = Math.max(teamSize > 0 ? teamSize : 1, Math.ceil(n / nTeams));
  const count = new Array(nTeams).fill(0);
  const groups = new Map(); // key -> [player index]
  sorted.forEach((src, i) => {
    const k = partyKey(src && src.party);
    if (k === null) return;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(i);
  });
  const parties = [...groups.values()].filter((g) => g.length >= 2)
    .sort((a, b) => (b.length - a.length) || (a[0] - b[0]));
  const fewest = () => {
    let best = 0;
    for (let t = 1; t < nTeams; t++) if (count[t] < count[best]) best = t;
    return best;
  };
  for (const g of parties) {
    let t = fewest();
    for (const i of g) {
      for (let tries = 0; count[t] >= cap && tries < nTeams; tries++) t = (t + 1) % nTeams;
      if (count[t] >= cap) t = fewest(); // everything full (cannot happen with cap >= n/nTeams)
      out[i] = t; count[t]++;
    }
  }
  for (let i = 0; i < n; i++) {
    if (out[i] >= 0) continue;
    const t = fewest();
    out[i] = t; count[t]++;
  }
  return out;
}

// ---------------------------------------------------------------- createMatch

export function createMatch({ seed = 1, players = [], config, shuffleTeams = false, mode = null } = {}) {
  const cfg = config || CONFIG;
  const R = cfg.planet.radius;
  const rng = createRng(seed);
  const nTeams = cfg.teams;
  // v3: 5 teams + CONFIG.regions -> region centres (js/regions.js) are the spawn points (town plazas).
  const useRegions = nTeams === 5 && Array.isArray(cfg.regions) && cfg.regions.length >= 5;
  const spawns = useRegions ? regionCenters(seed) : makeSpawns(rng, nTeams);
  const obstacles = useRegions ? makeWorld(rng, cfg, spawns, terrainFor(seed, cfg)) : makeObjects(rng, cfg, spawns);

  const sorted = (Array.isArray(players) ? players : []).slice().sort(cmpId);
  const teamOf = assignTeams(sorted, nTeams, cfg.teamSize);
  // 10 Dec (Dennis: 'ik begin elk potje met Thallans, kan dat random?'): humans have the lowest ids, so
  // they always landed in team 0. Shuffle the team order per match from its own seeded rng (the main rng
  // stream stays untouched). Parties stay together: the permutation maps whole teams.
  if (shuffleTeams && nTeams > 1) {   // live rooms only (server/rooms.js); tests/tools keep id order
    const prng = createRng((seedToUint(seed) ^ 0x5eed7ea) >>> 0), perm = [];
    for (let t = 0; t < nTeams; t++) perm.push(t);
    for (let t = nTeams - 1; t > 0; t--) { const j = Math.floor(rngNext(prng) * (t + 1)); const x = perm[t]; perm[t] = perm[j]; perm[j] = x; }
    for (let i = 0; i < teamOf.length; i++) if (teamOf[i] >= 0) teamOf[i] = perm[teamOf[i]];
  }
  const list = sorted.map((src, i) => ({
    id: src.id,
    name: src.name == null ? String(src.id) : String(src.name),
    bot: !!src.bot,
    level: src.level || null,
    party: partyKey(src.party),
    team: teamOf[i],
    origTeam: teamOf[i],
    hp: cfg.player.hp,
    lastHitT: -1e9,        // voorstel B: time of the last hit taken (home regen delay)
    p: [0, 1, 0],
    face: [1, 0, 0],
    pitch: 0,
    state: 'alive',
    infectT: 0,
    killerId: null,
    graceKO: false,
    cocoonHits: 0,
    cocoonDmg: 0,          // v5: teammate damage on the cocoon (balance.cocoonRescueDamage)
    invulnT: cfg.spawn.invuln,
    noInfectT: 0,
    fireCd: 0,
    aimDist: clampAimDist(undefined, cfg), // v4 convergence distance (u)
    spread: 0,             // v4 current spread cone (rad)
    burstLeft: 0,          // v4 burst shots still to fire
    burstT: 0,             // v4 s until the next burst shot
    dashT: 0,
    dashCd: 0,
    jumpT: 0,
    jumpK: 0,              // v7: 1 = the current jump is a jump-pad launch
    jumpCd: 0,
    jumpRel: 0,            // 9 Dec F3: s after takeoff at which the jump button was released (0 = still held)
    shieldT: 0,            // v7 power-ups (s left)
    rapidT: 0,
    dashDir: [1, 0, 0],
    dashEl: 0,             // 8 Dec dash elements: 1 = the running dash is an own dash (leaves a field at its end)
    dashFrom: [0, 0, 0],   // where that dash started
    zb: 0,                 // s left of the own-race field buff
    zd: new Array(cfg.teams).fill(0), // s left of each race's field debuff (index = race of the field)
    kills: 0,
    infections: 0,
    rescues: 0,
    lastSeq: 0,
  }));

  // Each team stands together on a ring around its spawn point, facing outward.
  for (let t = 0; t < nTeams; t++) {
    const members = list.filter((pl) => pl.team === t);
    const n = members.length;
    const s = spawns[t];
    const e1 = anyTangent(s);
    const e2 = cross(s, e1);
    let ringR = n > 1 ? cfg.player.spawnSpread / (2 * Math.sin(Math.PI / n)) : 0;
    if (useRegions && cfg.base && cfg.base.enabled !== false && cfg.town && cfg.town.enabled !== false) ringR = Math.max(ringR, cfg.base.spawnRing); // v7: around the base
    members.forEach((pl, k) => {
      const a = (2 * Math.PI * k) / Math.max(1, n);
      const d = [Math.cos(a) * e1[0] + Math.sin(a) * e2[0],
        Math.cos(a) * e1[1] + Math.sin(a) * e2[1],
        Math.cos(a) * e1[2] + Math.sin(a) * e2[2]];
      const p = [0, 0, 0], f = [0, 0, 0];
      moveAlongTo(s, d, ringR, R, p, f);
      pl.p = p; pl.face = f;
      pl.dashDir = [f[0], f[1], f[2]];
    });
  }

  const state = {
    seed,
    tick: 0,
    playTick: 0,
    time: 0,
    phase: 'countdown',
    countdownT: cfg.spawn.freezeCountdown,
    winner: null,
    winners: null,
    winReason: null,
    rng,
    spawns,                // v3: = regionCenters(seed) = the team plazas (index = team)
    regions: useRegions,   // v3: true when the world has regions + towns
    obstacles,
    objDirty: [],          // object ids whose hp changed since the last snapshot()/takeObjChanges()
    players: list,
    projectiles: [],
    nextProjId: 1,
    events: [],
    teamCounts: new Array(nTeams).fill(0),
    // v7: capturable beacon (object id, owner team, team capturing, progress s) and the pickup object ids
    beacon: { o: obstacles.findIndex((o) => objSpec(o, cfg).beacon), owner: -1, cap: -1, prog: 0 },
    pickupIds: obstacles.filter((o) => objSpec(o, cfg).pickup).map((o) => o.id),
    ufo: { phase: 0, team: -1, ids: [] },   // A1 (8 Dec): UFO abduction (0 wait, 1 warned, 2 hovering, 3 done)
    zones: [],             // 8 Dec dash elements: {owner, team, a, b, t, hit:[ids]} (see updateZones)
  };
  // Config is attached non-enumerable: not part of the hash, JSON or snapshot.
  Object.defineProperty(state, 'config', { value: cfg, enumerable: false, writable: true });
  for (const pl of list) pushOut(state, pl.p);
  // 10 Dec mode Patient Zero (private rooms): one seeded player keeps his race = the infected race; everyone
  // else becomes ONE team of survivors (they keep their spawn places). state.pz = {zero, surv} (team indices).
  if (mode === 'zero' && cfg.patientZero && cfg.patientZero.enabled && list.length > 1 && nTeams > 1) {
    const zi = Math.floor(seedHash(seed, 7001) * list.length) % list.length, z = list[zi];
    const surv = (z.team + 1 + Math.floor(seedHash(seed, 7002) * (nTeams - 1)) % (nTeams - 1)) % nTeams;
    for (const pl of list) if (pl !== z) { pl.team = surv; pl.origTeam = surv; }
    state.pz = { zero: z.team, surv, id: z.id };
    z.hp = cfg.player.hp + (cfg.patientZero.zeroHp || 0);
    z.invulnT = Math.max(z.invulnT, cfg.patientZero.zeroInvuln || 0);
  }
  countTeams(state);
  if (cfg.spawn.freezeCountdown <= 0) state.phase = 'play';
  return state;
}

// ---------------------------------------------------------------- spatial index

// Scratch vectors (sim is single-threaded; never hold these across calls).
const _dir = [0, 0, 0], _t2 = [0, 0, 0];
const EMPTY = new Int32Array(0);
const idxCache = new WeakMap(); // obstacles array -> index

/**
 * Spatial index for a state (cached per obstacles array + config):
 * - objBuckets[cell]: ids of every object whose footprint, inflated by max(player.radius,
 *   projectileRadius), may overlap the cell (conservative cap test; static).
 * - plBuckets[cell]: indices of players whose largest hit circle (max(player.radius, cocoonRadius)
 *   + projectileRadius) may overlap the cell; rebuilt every tick after movement.
 * A query is a single cell lookup; the exact test (dot > cos threshold) is done afterwards, so the
 * result is identical to a brute-force loop (checked in tools/test_sim.js).
 */
function getIndex(state) {
  const cfg = cfgOf(state);
  let ix = idxCache.get(state.obstacles);
  if (ix && ix.cfg === cfg) return ix;
  const R = cfg.planet.radius;
  const obs = state.obstacles;
  const N = gridSizeFor(R);
  const grid = cubeGrid(N);
  const pr = cfg.player.radius, qr = cfg.weapon.projectileRadius;
  const margin = 1e-4; // rad; covers float differences at cell borders (any JS engine)
  const objInfl = Math.max(pr, qr);
  const n = obs.length;
  const playerCos = new Float64Array(n), projCos = new Float64Array(n);
  const tmp = new Array(grid.count);
  // cos(capR + ang) = cos capR cos ang - sin capR sin ang (caps and footprints are << pi here).
  const cc = new Float64Array(grid.count), sc = new Float64Array(grid.count);
  for (let c = 0; c < grid.count; c++) { cc[c] = Math.cos(grid.capR[c]); sc[c] = Math.sin(grid.capR[c]); }
  for (let i = 0; i < n; i++) {
    const o = obs[i];
    playerCos[i] = Math.cos(Math.min(Math.PI, (o.r + pr) / R));
    projCos[i] = Math.cos(Math.min(Math.PI, (o.r + qr) / R));
    const ang = Math.min(Math.PI / 2, (o.r + objInfl) / R + margin);
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const x = o.p[0], y = o.p[1], z = o.p[2];
    for (let c = 0; c < grid.count; c++) {
      if (grid.cx[c] * x + grid.cy[c] * y + grid.cz[c] * z > cc[c] * ca - sc[c] * sa - 1e-12) {
        (tmp[c] || (tmp[c] = [])).push(i);
      }
    }
  }
  const objBuckets = new Array(grid.count);
  for (let c = 0; c < grid.count; c++) objBuckets[c] = tmp[c] ? Int32Array.from(tmp[c]) : EMPTY;
  // Player buckets: per cell the cos threshold for "player hit circle may touch this cell".
  const coc = cfg.infection.cocoonRadius || 0;
  const hitAng = (Math.max(pr, coc) + qr) / R + margin;
  const plCellCos = new Float64Array(grid.count);
  for (let c = 0; c < grid.count; c++) plCellCos[c] = Math.cos(Math.min(Math.PI, grid.capR[c] + hitAng));
  const nb = grid.neighbors(hitAng);
  const plBuckets = new Array(grid.count);
  for (let c = 0; c < grid.count; c++) plBuckets[c] = [];
  let minObjR = Infinity;
  for (const k of Object.keys(cfg.objects || {})) minObjR = Math.min(minObjR, cfg.objects[k].r[0]);
  for (const o of obs) minObjR = Math.min(minObjR, o.r);
  if (!Number.isFinite(minObjR)) minObjR = pr;
  // v7: per-object flags from the kind spec
  const flat = new Uint8Array(n), inv = new Uint8Array(n), pad = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const sp = (cfg.objects && cfg.objects[obs[i].kind]) || {};
    flat[i] = sp.flat ? 1 : 0; inv[i] = sp.inv ? 1 : 0; pad[i] = sp.pad ? 1 : 0;
  }
  // 6 Dec terrain: ground under every object (its foot; o.h is the height above that)
  const ter = terrainOf(state), objG = new Float64Array(n);
  if (ter) for (let i = 0; i < n; i++) objG[i] = ter.ground(obs[i].p[0], obs[i].p[1], obs[i].p[2]);
  ix = { cfg, N, grid, objBuckets, playerCos, projCos, plBuckets, plCellCos, nb, touched: [], minObjR, flat, inv, pad, objG, ter };
  idxCache.set(state.obstacles, ix);
  return ix;
}

/** Fill the per-tick player buckets (after movement). */
function indexPlayers(state, ix) {
  const { grid, plBuckets, plCellCos, nb, touched, N } = ix;
  for (let k = 0; k < touched.length; k++) plBuckets[touched[k]].length = 0;
  touched.length = 0;
  const players = state.players;
  for (let i = 0; i < players.length; i++) {
    const p = players[i].p;
    const list = nb[cubeCell(p, N)];
    for (let k = 0; k < list.length; k++) {
      const c = list[k];
      if (grid.cx[c] * p[0] + grid.cy[c] * p[1] + grid.cz[c] * p[2] > plCellCos[c]) {
        if (plBuckets[c].length === 0) touched.push(c);
        plBuckets[c].push(i);
      }
    }
  }
}

/**
 * Candidate object ids near unit point p (read-only; for bots/client). Contains at least every object
 * whose footprint is within max(player.radius, projectileRadius) of p. Includes destroyed objects:
 * check `hp > 0` yourself.
 */
export function objectsNear(state, p) {
  const ix = getIndex(state);
  return ix.objBuckets[cubeCell(p, ix.N)];
}

function countTeams(state) {
  const tc = state.teamCounts;
  for (let i = 0; i < tc.length; i++) tc[i] = 0;
  for (const pl of state.players) if (pl.team >= 0 && pl.team < tc.length) tc[pl.team]++;
}

/** Push p (in place) out of every standing object, along the tangent away from the object centre. */
function pushOut(state, p) {
  const cfg = cfgOf(state);
  const R = cfg.planet.radius;
  const obs = state.obstacles;
  const ix = getIndex(state);
  const cos = ix.playerCos;
  const margin = 1e-5 * R;
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    const list = ix.objBuckets[cubeCell(p, ix.N)];
    for (let k = 0; k < list.length; k++) {
      const i = list[k];
      const o = obs[i];
      if (o.hp > 0 && !ix.flat[i] && dot(p, o.p) > cos[i]) {
        const t = tangent(o.p, p, _t2) || anyTangent(o.p, _t2);
        moveAlongTo(o.p, t, o.r + cfg.player.radius + margin, R, p, _t2);
        moved = true;
      }
    }
    if (!moved) break;
  }
}

/** Move a player dist along dir (dir is updated in place) with object collision; no tunnelling. */
function movePlayer(state, pl, dir, dist) {
  const cfg = cfgOf(state);
  const R = cfg.planet.radius;
  if (!(dist > 0)) return;
  const ix = getIndex(state);
  const maxSub = 0.5 * Math.min(cfg.player.radius, ix.minObjR);
  const n = Math.max(1, Math.ceil(dist / maxSub));
  const d = dist / n;
  for (let i = 0; i < n; i++) {
    moveAlongTo(pl.p, dir, d, R, pl.p, dir);
    pushOut(state, pl.p);
    // Keep dir tangent at the (possibly pushed) position.
    if (!tangent(pl.p, dir, dir)) anyTangent(pl.p, dir);
  }
  if (!tangent(pl.p, pl.face, pl.face)) anyTangent(pl.p, pl.face);
}

function emit(state, ev) { state.events.push(ev); }
/** minInfectionGap, shorter in Final Clash (10 Dec). */
function infectionGap(state, cfg) {
  const S = state.fc > 0 ? fcPart(cfg, 'soften') : null;
  return S && S.minInfectionGap != null ? S.minInfectionGap : (cfg.infection.minInfectionGap || 0);
}

function rescue(state, q, byId, auto = false) {
  const cfg = cfgOf(state);
  if (!auto && rescuesLeft(state, q, cfg) <= 0) return;   // 10 Dec Final Clash: this cocoon is worn out
  if (!auto && state.fc > 0 && fcPart(cfg, 'wear')) q.fcRes = (q.fcRes || 0) + 1;
  q.state = 'alive';
  q.infectT = 0;
  q.killerId = null;
  q.cocoonHits = 0; q.cocoonDmg = 0;
  q.graceKO = false;
  q.hp = maxHpFor(state.teamCounts[q.team] || 0, cfg) + perkHp(q, cfg);
  q.invulnT = cfg.infection.rescueInvuln;
  q.noInfectT = infectionGap(state, cfg);
  const by = findPlayer(state, byId);
  if (by) by.rescues++;
  { const OD = cfg.overdrive; if (by && !auto && OD && OD.enabled && by.team === q.team && !(by.odT > 0)) by.od = Math.min(1, (by.od || 0) + OD.rescueCharge); }   // 10 Dec K1
  emit(state, auto ? { type: 'rescued', target: q.id, by: null, auto: true } : { type: 'rescued', target: q.id, by: byId });
  if (!auto) savedBlast(state, q, byId);
}

/**
 * B1 (8 Dec): a rescued cocoon bursts open. Alive enemies of q within savedBlast.radius take savedBlast.damage
 * (normal hit rules: invulnerability, shield, can KO) and are shoved away from q with the dash physics
 * (dashDir away, dashT = push / dash.speed) plus a normal jump hop. Event {type:'savedBlast', id, by, n}.
 */
const _sb = [0, 0, 0];
function savedBlast(state, q, byId) {
  const cfg = cfgOf(state), SB = cfg.savedBlast;
  if (!SB || !SB.enabled || !(SB.radius > 0)) return;
  const R = cfg.planet.radius, cosR = Math.cos(SB.radius / R);
  const hits = [];
  for (const pl of state.players) {
    if (pl === q || pl.state !== 'alive' || pl.team === q.team || dot(pl.p, q.p) <= cosR) continue;
    hits.push(pl);
  }
  emit(state, { type: 'savedBlast', id: q.id, by: byId, n: hits.length });
  const src = { owner: byId, team: q.team, id: 0 };
  for (const pl of hits) {
    if (pl.invulnT <= 0 && SB.push > 0 && cfg.dash && cfg.dash.speed > 0) {
      if (!tangent(pl.p, q.p, _sb)) anyTangent(pl.p, _sb);
      pl.dashDir[0] = -_sb[0]; pl.dashDir[1] = -_sb[1]; pl.dashDir[2] = -_sb[2];
      pl.dashT = SB.push / cfg.dash.speed; pl.dashEl = 0;
      if (SB.hop && cfg.jump && pl.jumpT <= 0) { pl.jumpT = 1 / cfg.tickRate; pl.jumpK = 0; pl.jumpRel = 0; }
    }
    if (SB.damage > 0) applyHit(state, pl, src, SB.damage);
  }
}

// ---------------------------------------------------------------- 10 Dec C3: race skill on E
// One skill per race (team index), raceSkill.cooldown s apart; it follows the player's CURRENT race.
//  0 Thallans spore wall: a field across his facing that stops enemy bullets for wall.life s
//    (state.sk entry {k:0, team, a, b, t}); players can walk through it.
//  1 Glacians ice slide: a fast slide of slide.dist u along his move direction (dash physics, no dash cooldown).
//  2 Pyrrhi heat burst: enemies within heat.radius are shoved heat.push u away and take heat.damage.
//  3 Driftani sand cloud: a round field of cloud.radius u for cloud.life s (state.sk entry {k:3, p, t});
//    bullets get no aim assist onto anyone standing in it (the client dims the view inside).
//  4 Tinies swarm dash: two short dashes of swarm.dist u, swarm.gap s apart.
// Event {type:'raceSkill', id, team, p:[x,y,z], t} (t = life of the field, 0 for the instant ones).
const _rs = [0, 0, 0];
function capsuleD2(a, b, p) {
  const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2], apx = p[0] - a[0], apy = p[1] - a[1], apz = p[2] - a[2];
  const L = abx * abx + aby * aby + abz * abz;
  let t = L > 1e-12 ? (apx * abx + apy * aby + apz * abz) / L : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = apx - t * abx, dy = apy - t * aby, dz = apz - t * abz;
  return dx * dx + dy * dy + dz * dz;
}
/** True when unit point p stands in a sand cloud (10 Dec C3). */
export function inCloud(state, p, cfg = cfgOf(state)) {
  if (!state.sk || !state.sk.length) return false;
  const r = cfg.raceSkill.cloud.radius / cfg.planet.radius, r2 = r * r;
  for (const z of state.sk) if (z.k === 3) { const dx = p[0] - z.p[0], dy = p[1] - z.p[1], dz = p[2] - z.p[2]; if (dx * dx + dy * dy + dz * dz <= r2) return true; }
  return false;
}
/** True when an enemy bullet at pr is stopped by a spore wall. */
function wallStops(state, pr, cfg) {
  if (!state.sk || !state.sk.length) return false;
  const W = cfg.raceSkill.wall, r = W.radius / cfg.planet.radius, r2 = r * r;
  for (const z of state.sk) {
    if (z.k !== 0 || z.team === pr.team) continue;
    if (capsuleD2(z.a, z.b, pr.p) <= r2 && pr.h <= groundOf(state, pr.p) + W.height) return true;
  }
  return false;
}
function useRaceSkill(state, pl, dir, cfg) {
  const RS = cfg.raceSkill, R = cfg.planet.radius, k = pl.team;
  pl.skCd = RS.cooldown;
  let life = 0;
  if (k === 0) {
    const W = RS.wall, c = [0, 0, 0], f = [0, 0, 0], a = [0, 0, 0], b = [0, 0, 0], side = cross(pl.p, pl.face);
    moveAlongTo(pl.p, pl.face, W.dist, R, c, f);
    const s2 = cross(c, f);
    moveAlongTo(c, s2, W.width / 2, R, a, _rs); moveAlongTo(c, [-s2[0], -s2[1], -s2[2]], W.width / 2, R, b, _rs);
    if (!state.sk) state.sk = [];
    for (let i = state.sk.length - 1; i >= 0; i--) if (state.sk[i].owner === pl.id) state.sk.splice(i, 1);   // one field per player
    state.sk.push({ k: 0, owner: pl.id, team: pl.team, a, b, p: c, t: W.life });
    life = W.life; void side;
  } else if (k === 1 || k === 4) {
    const d = k === 1 ? RS.slide.dist : RS.swarm.dist;
    pl.dashDir[0] = dir[0]; pl.dashDir[1] = dir[1]; pl.dashDir[2] = dir[2];
    pl.dashT = d / cfg.dash.speed; pl.dashEl = 0;
    if (k === 4) pl.sk2 = pl.dashT + RS.swarm.gap;
  } else if (k === 2) {
    const H = RS.heat, cosR = Math.cos(H.radius / R), src = { owner: pl.id, team: pl.team };
    for (const q of state.players) {
      if (q === pl || q.state !== 'alive' || q.team === pl.team || dot(q.p, pl.p) <= cosR) continue;
      if (q.invulnT <= 0 && H.push > 0) {
        if (!tangent(q.p, pl.p, _rs)) anyTangent(q.p, _rs);
        q.dashDir[0] = -_rs[0]; q.dashDir[1] = -_rs[1]; q.dashDir[2] = -_rs[2];
        q.dashT = H.push / cfg.dash.speed; q.dashEl = 0;
      }
      if (H.damage > 0) applyHit(state, q, src, H.damage);
    }
  } else if (k === 3) {
    if (!state.sk) state.sk = [];
    for (let i = state.sk.length - 1; i >= 0; i--) if (state.sk[i].owner === pl.id) state.sk.splice(i, 1);
    state.sk.push({ k: 3, owner: pl.id, team: pl.team, p: pl.p.slice(), a: pl.p.slice(), b: pl.p.slice(), t: RS.cloud.life });
    life = RS.cloud.life;
  }
  emit(state, { type: 'raceSkill', id: pl.id, team: k, p: pl.p.map((x) => Math.round(x * 1e4) / 1e4), t: life });
}

// ---------------------------------------------------------------- 8 Dec: dash elements

/** True when unit point p lies in field z (capsule a-b, chord distance x planet radius <= dashElement.radius). */
export function inZone(z, p, cfg = CONFIG) {
  const a = z.a, b = z.b, E = cfg.dashElement;
  const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
  const apx = p[0] - a[0], apy = p[1] - a[1], apz = p[2] - a[2];
  const L = abx * abx + aby * aby + abz * abz;
  let t = L > 1e-12 ? (apx * abx + apy * aby + apz * abz) / L : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = apx - t * abx, dy = apy - t * aby, dz = apz - t * abz;
  const r = E.radius / cfg.planet.radius;
  return dx * dx + dy * dy + dz * dz <= r * r;
}
const elOn = (cfg) => !!(cfg.dashElement && cfg.dashElement.enabled);
/** pl has the field buff of race k (only its own race's fields buff it). */
function elBuff(pl, cfg, k) { return elOn(cfg) && pl.team === k && pl.zb > 0; }
/** pl suffers the field debuff of race k. */
function elDebuff(pl, cfg, k) { return elOn(cfg) && !!pl.zd && pl.zd[k] > 0; }
/** Walk speed factor from fields (Glacians buff / debuff). Shared with the client prediction. */
export function elSpeedMult(pl, cfg = CONFIG) {
  if (!elOn(cfg)) return 1;
  const E = cfg.dashElement;
  return (elBuff(pl, cfg, 1) ? E.speedBuff : 1) * (elBuff(pl, cfg, 3) ? (E.tailwindSpeed || 1) : 1) * (elDebuff(pl, cfg, 1) ? E.slowMult : 1);
}
/** Fire cooldown factor from fields (Pyrrhi buff, Tinies debuff). */
function elFireMult(pl, cfg) {
  if (!elOn(cfg)) return 1;
  const E = cfg.dashElement;
  return (elBuff(pl, cfg, 2) ? 1 / E.fireRateBuff : 1) * (elDebuff(pl, cfg, 4) ? 1 / E.fireRateDebuff : 1);
}
/** An own dash ended: its field replaces the maker's previous one. Event {type:'zone', id, team, a, b}. */
function makeZone(state, pl) {
  const zs = state.zones, E = cfgOf(state).dashElement; if (!zs) return;
  if (E.races && !E.races[pl.team]) return;   // per-race switch (balance tests)
  for (let i = zs.length - 1; i >= 0; i--) if (zs[i].owner === pl.id) zs.splice(i, 1);
  const z = { owner: pl.id, team: pl.team, a: pl.dashFrom.slice(), b: pl.p.slice(), t: 0, hit: [] };
  zs.push(z);
  emit(state, { type: 'zone', id: pl.id, team: pl.team, a: z.a.slice(), b: z.b.slice() });
}
/** pl changed race (conversion / UFO): its field disappears and its buff ends. */
function dropZones(state, pl) {
  const zs = state.zones;
  if (zs) for (let i = zs.length - 1; i >= 0; i--) if (zs[i].owner === pl.id) zs.splice(i, 1);
  pl.zb = 0;
}
/**
 * Once per play tick, before movement: age/expire fields, run down buff/debuff timers, mark alive players
 * inside fields (own race -> zb, enemy race k -> zd[k], unless invulnerable), then apply the per-tick effects:
 * Tinies heal, Pyrrhi burn (min 1 HP), Driftani gust (once per field per enemy, dash physics + hop).
 */
const _zt = [0, 0, 0];
function updateZones(state, cfg, dt) {
  const E = cfg.dashElement, zs = state.zones;
  if (!E || !E.enabled || !zs) return;
  let w = 0;
  for (let i = 0; i < zs.length; i++) { const z = zs[i]; z.t += dt; if (z.t < E.life - 1e-9) zs[w++] = z; }
  zs.length = w;
  for (const pl of state.players) {
    if (pl.zb > 0) pl.zb = Math.max(0, pl.zb - dt);
    for (let k = 0; k < pl.zd.length; k++) if (pl.zd[k] > 0) pl.zd[k] = Math.max(0, pl.zd[k] - dt);
    if (pl.state !== 'alive') continue;
    for (const z of zs) {
      if (!inZone(z, pl.p, cfg)) continue;
      if (z.team === pl.team) { pl.zb = E.linger; continue; }
      if (pl.invulnT > 0) continue;
      if (z.team < pl.zd.length) pl.zd[z.team] = E.linger;
      if (z.team === 3 && E.push > 0 && cfg.dash && cfg.dash.speed > 0 && !z.hit.includes(pl.id)) {
        z.hit.push(pl.id);
        const mid = [z.a[0] + z.b[0], z.a[1] + z.b[1], z.a[2] + z.b[2]];
        const ml = Math.hypot(mid[0], mid[1], mid[2]) || 1; mid[0] /= ml; mid[1] /= ml; mid[2] /= ml;
        if (!tangent(pl.p, mid, _zt)) anyTangent(pl.p, _zt);
        const sg = E.pull ? 1 : -1, dist = E.pull ? Math.min(E.push, geoDist(pl.p, mid, cfg.planet.radius)) : E.push;
        pl.dashDir[0] = sg * _zt[0]; pl.dashDir[1] = sg * _zt[1]; pl.dashDir[2] = sg * _zt[2];
        pl.dashT = dist / cfg.dash.speed; pl.dashEl = 0;
        if (cfg.jump && pl.jumpT <= 0) { pl.jumpT = dt; pl.jumpK = 0; pl.jumpRel = 0; }
        emit(state, { type: 'gust', id: pl.id, by: z.owner });
      }
    }
    if (pl.zb > 0 && pl.team === 4 && E.healHps > 0) {
      const mx = maxHpFor(state.teamCounts[pl.team] || 0, cfg);
      if (pl.hp < mx) pl.hp = Math.min(mx, pl.hp + E.healHps * dt);
    }
    if (pl.zd[2] > 0 && pl.invulnT <= 0 && pl.hp > 1 && E.burnDps > 0) pl.hp = Math.max(1, pl.hp - E.burnDps * dt);
  }
}

/**
 * v2.1 'last stand': when a conversion leaves team t with 1..balance.lastStandSize members, its alive
 * members get balance.lastStandInvuln s invulnerability and full hp (only while time < lastStandUntil;
 * lastStandUntil 0 = whole match). Off when lastStandSize or lastStandInvuln is 0/missing.
 */
function lastStand(state, t) {
  const cfg = cfgOf(state);
  const b = cfg.balance || {};
  const n = state.teamCounts[t] || 0;
  if (!(b.lastStandSize > 0) || !(b.lastStandInvuln > 0) || n === 0 || n > b.lastStandSize) return;
  if (b.lastStandUntil > 0 && state.time >= b.lastStandUntil - 1e-9) return;
  { const S = state.fc > 0 ? fcPart(cfg, 'soften') : null; if (S && S.lastStand === false) return; }   // 10 Dec Final Clash
  for (const pl of state.players) {
    if (pl.team !== t || pl.state !== 'alive') continue;
    pl.invulnT = Math.max(pl.invulnT, b.lastStandInvuln);
    pl.hp = Math.max(pl.hp, maxHpFor(n, cfg));
    emit(state, { type: 'lastStand', id: pl.id, t: b.lastStandInvuln });
  }
}

function knockOut(state, target, byId) {
  const cfg = cfgOf(state);
  target.state = 'infected';
  target.hp = 0;
  const CD = state.fc > 0 ? fcPart(cfg, 'countdown') : null;   // 10 Dec Final Clash: shorter cocoon countdown
  target.infectT = CD ? CD.secs : cfg.infection.countdown;
  { // 10 Dec A3: a big killer team needs longer to convert (more time to rescue); not during Final Clash
    const BT = cfg.infection.bigTeam, kl = BT && BT.enabled && !(state.fc > 0) ? findPlayer(state, byId) : null;
    if (kl && kl.team !== target.team) target.infectT += BT.perPlayer * Math.max(0, (state.teamCounts[kl.team] || 0) - BT.above);
  }
  target.killerId = byId;
  target.cocoonHits = 0; target.cocoonDmg = 0;
  target.dashT = 0; target.dashEl = 0;
  target.jumpT = 0; target.jumpRel = 0;
  // v2.1 early-calm rule: a KO in the first balance.graceTime s of play never converts (auto-rescue).
  target.graceKO = state.time < ((cfg.balance && cfg.balance.graceTime) || 0) - 1e-9;
  const killer = findPlayer(state, byId);
  if (killer) killer.kills++;
  emit(state, { type: 'ko', target: target.id, by: byId });
  // 10 Dec Final Clash wear: tell the clients how many rescues this cocoon has left (cracks)
  if (state.fc > 0 && fcPart(cfg, 'wear')) emit(state, { type: 'cocoonWear', id: target.id, left: rescuesLeft(state, target, cfg), max: cfg.finalClash.wear.maxRescues });
  // A2 (8 Dec): bounty for knocking out a member of the swarm (largest team, far ahead)
  const SW = cfg.swarm;
  if (SW && SW.enabled && SW.bountyHp > 0 && killer && killer.state === 'alive' && killer.team !== target.team &&
      target.team === swarmTeam(state.teamCounts, cfg)) {
    const mx = maxHpFor(state.teamCounts[killer.team] || 0, cfg) + perkHp(killer, cfg);
    if (killer.hp < mx) killer.hp = Math.min(mx, killer.hp + SW.bountyHp);
    emit(state, { type: 'bounty', id: killer.id, target: target.id, hp: killer.hp });
  }
  if (cfg.infection.killerKillRescues) {
    for (const q of state.players) {
      if (q !== target && q.state === 'infected' && q.killerId === target.id) rescue(state, q, byId);
    }
  }
}

/**
 * 9 Dec S4: damage factor of a direct hit after `d` u of flight. Inside the weapon's ideal band
 * (wp.ideal = [near, far]) it is 1; closer than `near` it falls linearly to the minimum at 0 u, beyond `far`
 * linearly to the minimum at the maximum range (speed x lifetime). Minimum = wp.falloffMin or falloff.min.
 */
export function rangeMult(wp, d, cfg = CONFIG) {
  const F = cfg.falloff;
  if (!F || !F.enabled || !wp.ideal) return 1;
  const mn = wp.falloffMin != null ? wp.falloffMin : F.min, near = wp.ideal[0], far = wp.ideal[1];
  if (d < near) return near > 0 ? 1 - (1 - mn) * (near - d) / near : 1;
  if (d > far) { const mx = wp.projectileSpeed * wp.lifetime; return mx > far ? Math.max(mn, 1 - (1 - mn) * (d - far) / (mx - far)) : 1; }
  return 1;
}
/**
 * 9 Dec S3/S4/S6: damage of a direct hit of projectile pr on a player with feet at `feet`. Sets pr.head when
 * the bullet is in the top `headshot.zone` u of the body (x headshot.mult or wp.headMult, never above
 * headshot.maxHit unless the body hit already was). A bullet that pierced an object does pierce.damageMult.
 */
function directDamage(pr, wp, feet, cfg) {
  let dmg = wp.damage * rangeMult(wp, pr.d || 0, cfg);
  const PC = cfg.pierce;
  if (pr.po !== undefined && PC) dmg *= PC.damageMult;
  const H = cfg.headshot;
  pr.head = false;
  if (H && H.enabled && pr.h >= feet + cfg.player.height - H.zone) {
    pr.head = true;
    const m = wp.headMult != null ? wp.headMult : H.mult;
    dmg = Math.min(dmg * m, Math.max(dmg, H.maxHit > 0 ? H.maxHit : Infinity));
  }
  return dmg;
}
/**
 * 9 Dec S5: an enemy bullet passes within suppression.radius of a living player: a little extra spread on his
 * next shots (pl.sup, capped, recovers fast). Once per bullet and player; event {type:'suppress', id, by, k}
 * (by = shooter, k = 0..1 how suppressed he is now) at most
 * once per eventGap s per player (client effect only).
 */
function suppress(state, pl, pr, S) {
  if (pr.sp === pl.id || pl.invulnT > 0) return;
  pr.sp = pl.id;
  pl.sup = Math.min(S.max, (pl.sup || 0) + S.perShot);
  if (!(pl.supE > 0)) { pl.supE = S.eventGap; emit(state, { type: 'suppress', id: pl.id, by: pr.owner, k: Math.round(100 * pl.sup / S.max) / 100 }); }
}

function applyHit(state, target, pr, dmg, head = false) {
  const cfg = cfgOf(state);
  const hitEv = (hp) => (head ? { type: 'hit', target: target.id, by: pr.owner, hp, head: true } : { type: 'hit', target: target.id, by: pr.owner, hp });
  if (target.invulnT > 0) {
    emit(state, hitEv(target.hp));
    return;
  }
  target.lastHitT = state.time;
  const PU = cfg.pickups, BC = cfg.beacon;
  if (target.shieldT > 0 && PU) dmg *= PU.shieldMult;                                   // v7 shield power-up
  const DE = cfg.dashElement;
  if (DE && DE.enabled && target.zb > 0 && target.team === 0) dmg *= DE.dmgTakenMult;    // 8 Dec Thallans moss mantle
  if (BC && state.beacon && state.beacon.owner >= 0 && state.beacon.owner === pr.team) dmg *= 1 + BC.damageBonus; // v7 beacon
  const UD = cfg.balance && cfg.balance.underdog;   // c2: small races hit harder (snowball brake; off when missing)
  if (UD && UD.perPlayer > 0) {
    const n = state.teamCounts[pr.team] || 0, below = (UD.size || cfg.balance.idealTeamSize || 4) - n;
    if (below > 0) dmg *= 1 + Math.min(UD.max || 0.25, below * UD.perPlayer);
  }
  if (pr.id !== undefined) dmg *= skillDamageMult(state, pr, cfg);   // 10 Dec K1 overdrive / K2 evolution (real bullets only)
  let hp = target.hp - dmg * earlyDamageMult(state.time, cfg);
  if (target.noInfectT > 0 && hp < 1) hp = Math.min(target.hp, 1);
  target.hp = Math.max(0, hp);
  emit(state, hitEv(target.hp));
  if (target.hp <= 0) knockOut(state, target, pr.owner);
}

function cocoonHit(state, q, pr) {
  const cfg = cfgOf(state);
  if (rescuesLeft(state, q, cfg) <= 0) return;   // 10 Dec Final Clash: worn out, the bullet just stops
  q.cocoonHits++;
  // v5: with balance.cocoonRescueDamage > 0 a rescue needs that much teammate weapon damage on the cocoon
  // (weapon-fair: pellets/bursts do not rescue with one trigger); otherwise cocoonHitsToRescue hits.
  const need = (cfg.balance && cfg.balance.cocoonRescueDamage) || 0;
  q.cocoonDmg = (q.cocoonDmg || 0) + (need > 0 ? weaponFor(pr.team, cfg).damage : 0);
  emit(state, { type: 'cocoonHit', target: q.id, by: pr.owner, hits: q.cocoonHits });
  if (need > 0 ? q.cocoonDmg >= need - 1e-9 : q.cocoonHits >= cfg.infection.cocoonHitsToRescue) rescue(state, q, pr.owner);
}

function hitObject(state, o, pr, dmg) {
  if (objSpec(o, cfgOf(state)).inv) { emit(state, { type: 'objHit', o: o.id, hp: o.hp, by: pr.owner }); return; } // v7: indestructible
  o.hp = Math.max(0, o.hp - dmg);
  const d = state.objDirty;
  d.push(o.id);
  if (d.length > 2 * state.obstacles.length + 64) { // nobody takes changes: keep it bounded
    const u = Array.from(new Set(d)); d.length = 0; for (const x of u) d.push(x);
  }
  emit(state, { type: 'objHit', o: o.id, hp: o.hp, by: pr.owner });
  if (o.hp <= 0) emit(state, { type: 'objDestroyed', o: o.id, by: pr.owner });
}

/**
 * v4 splash at the impact point of pr (position pr.p, height pr.h): enemy players (not the owner, not
 * `skipId` = the direct-hit target) and standing objects (not `skipObj`) within wp.splashRadius take
 * splashDamage * (1 - d / splashRadius), d = 3D-ish distance to the body segment / object footprint.
 */
function splash(state, pr, wp, skipId, skipObj) {
  if (!(wp.splashRadius > 0) || !(wp.splashDamage > 0)) return;
  const cfg = cfgOf(state);
  const R = cfg.planet.radius;
  const sr = wp.splashRadius;
  emit(state, { type: 'splash', id: pr.id, by: pr.owner });
  for (const pl of state.players) {
    if (pl.state !== 'alive' || pl.id === pr.owner || pl.id === skipId || pl.team === pr.team) continue;
    const g = geoDist(pr.p, pl.p, R);
    if (g > sr + cfg.player.radius) continue;
    const feet = feetOf(state, pl, cfg);
    const dz = pr.h < feet ? feet - pr.h : pr.h > feet + cfg.player.height ? pr.h - feet - cfg.player.height : 0;
    const gx = Math.max(0, g - cfg.player.radius);
    const d = Math.sqrt(gx * gx + dz * dz);
    if (d < sr) applyHit(state, pl, pr, wp.splashDamage * (1 - d / sr));
  }
  const obs = state.obstacles, objG = getIndex(state).objG;
  for (let i = 0; i < obs.length; i++) {
    const o = obs[i];
    if (!(o.hp > 0) || o === skipObj || objSpec(o, cfg).inv) continue;
    const g = geoDist(pr.p, o.p, R) - o.r;
    if (g > sr) continue;
    const gx = Math.max(0, g), dz = Math.max(0, pr.h - objG[i] - o.h);
    const d = Math.sqrt(gx * gx + dz * dz);
    if (d < sr) hitObject(state, o, pr, wp.splashDamage * (1 - d / sr));
  }
}

/**
 * Advance a projectile for `secs` seconds with sub-steps (horizontal speed pr.hs along its great
 * circle, vertical pr.vh; gravity is applied per tick in step()). Returns false when it died (ground,
 * object, player or cocoon). secs = 0 only checks the start point (used in the firing tick).
 */
// ---------------------------------------------------------------- c1 lag compensation (7 Dec)
// Every tick (after movement) the sim keeps where each player stood (unit p + feet height) in a small ring.
// A human's shot carries lag = ticks the shooter's screen was behind (the server sets it from the client's view
// tick, capped at weapon.lagComp.maxSecs). Its player hit test then uses positions lag ticks ago (lerped), so a
// shot that hit on the shooter's screen also hits here. Bots and lag 0 use the normal path (hash unchanged).
// State stays deterministic: the ring is derived from the state and kept non-enumerable (not hashed).
function histOf(state, cfg) {
  let h = state._hist;
  const np = state.players.length;
  const LC = cfg.weapon.lagComp;
  const n = Math.max(2, Math.ceil(((LC && LC.maxSecs) || 0) * cfg.tickRate) + 2);
  if (!h || h.np !== np || h.n !== n) {
    h = { n, np, tick: new Int32Array(n).fill(-1), p: new Float64Array(n * np * 3), feet: new Float64Array(n * np), cache: new Map(), cacheTick: -1 };
    Object.defineProperty(state, '_hist', { value: h, enumerable: false, writable: true, configurable: true });
  }
  return h;
}
function recordHistory(state, cfg) {
  const LC = cfg.weapon.lagComp;
  if (!LC || !(LC.maxSecs > 0)) return;
  const h = histOf(state, cfg), np = h.np, slot = state.tick % h.n, players = state.players;
  h.tick[slot] = state.tick;
  for (let i = 0; i < np; i++) {
    const pl = players[i], o = (slot * np + i) * 3;
    h.p[o] = pl.p[0]; h.p[o + 1] = pl.p[1]; h.p[o + 2] = pl.p[2];
    h.feet[slot * np + i] = feetOf(state, pl, cfg);
  }
}
/** Positions (unit p, feet) of all players `lag` ticks ago (fractional, lerped), cached per tick and lag. */
function rewound(state, lag, cfg) {
  const h = histOf(state, cfg), np = h.np;
  if (h.cacheTick !== state.tick) { h.cache.clear(); h.cacheTick = state.tick; }
  let rv = h.cache.get(lag);
  if (rv) return rv;
  rv = { p: new Float64Array(np * 3), feet: new Float64Array(np) };
  const tt = state.tick - lag, t0 = Math.floor(tt), f = tt - t0;
  const slotOf = (t) => { const s = ((t % h.n) + h.n) % h.n; return h.tick[s] === t ? s : -1; };
  let s0 = slotOf(t0), s1 = slotOf(t0 + 1);
  if (s1 < 0) s1 = slotOf(state.tick);
  if (s0 < 0) s0 = s1;
  for (let i = 0; i < np; i++) {
    if (s0 < 0) {   // no history yet: current positions
      const pl = state.players[i];
      rv.p[3 * i] = pl.p[0]; rv.p[3 * i + 1] = pl.p[1]; rv.p[3 * i + 2] = pl.p[2]; rv.feet[i] = feetOf(state, pl, cfg);
      continue;
    }
    const a = (s0 * np + i) * 3, b = (s1 * np + i) * 3;
    let x = h.p[a] + (h.p[b] - h.p[a]) * f, y = h.p[a + 1] + (h.p[b + 1] - h.p[a + 1]) * f, z = h.p[a + 2] + (h.p[b + 2] - h.p[a + 2]) * f;
    const l = Math.hypot(x, y, z) || 1;
    rv.p[3 * i] = x / l; rv.p[3 * i + 1] = y / l; rv.p[3 * i + 2] = z / l;
    rv.feet[i] = h.feet[s0 * np + i] + (h.feet[s1 * np + i] - h.feet[s0 * np + i]) * f;
  }
  h.cache.set(lag, rv);
  return rv;
}
/** Lag (ticks) a shot of pl carries: from this tick's cmd (or the last one, for burst follow-ups), capped. */
function lagOf(state, i, c, cfg) {
  const LC = cfg.weapon.lagComp;
  if (!LC || !(LC.maxSecs > 0)) return 0;
  const h = histOf(state, cfg);
  if (!h.lag) h.lag = new Float64Array(h.np);
  if (c && c.lag !== undefined) h.lag[i] = c.lag;
  return Math.min(h.lag[i], LC.maxSecs * cfg.tickRate);
}
/** c1: a human turned aim assist off (cmd.assist === false): his shots fly straight (remembered for bursts). */
function noAssistOf(state, i, c) {
  if (!c && !state._na) return false;
  if (!state._na) Object.defineProperty(state, '_na', { value: new Uint8Array(state.players.length), enumerable: false, writable: true });
  if (c && c.assist !== undefined) state._na[i] = c.assist === false ? 1 : 0;
  return state._na[i] === 1;
}

function advanceProjectile(state, pr, secs, k) {
  const cfg = cfgOf(state);
  const R = cfg.planet.radius;
  const obs = state.obstacles;
  const players = state.players;
  const ix = k.ix;
  const wp = weaponFor(pr.team, cfg);
  // A (0.7): per-weapon hit bonus (wp.hitBonus) overrides weapon.playerHitBonus (spray weapons get less)
  const hb = wp.hitBonus != null ? wp.hitBonus : k.hitBonus;
  const cosPl = hb === k.hitBonus ? k.cosPlayer : Math.cos((cfg.player.radius + cfg.weapon.projectileRadius + hb) / R);
  const horiz = pr.hs * secs, vert = pr.vh * secs;
  const n = Math.max(1, Math.ceil(Math.max(horiz, Math.abs(vert)) / cfg.weapon.projectileRadius));
  const dh = horiz / n, dv = vert / n;
  const PC = cfg.pierce && cfg.pierce.enabled ? cfg.pierce : null;
  const SU = cfg.suppression && cfg.suppression.enabled ? cfg.suppression : null, cosSup = SU ? k.cosSup : 2;
  const supH = SU ? SU.radius : 0;
  for (let s = 0; s < n; s++) {
    if (dh !== 0) { moveAlongTo(pr.p, pr.dir, dh, R, pr.p, pr.dir); pr.d = (pr.d || 0) + dh; }   // pr.d: u flown (S4)
    pr.h += dv;
    const floor = ix.ter ? ix.ter.solid(pr.p[0], pr.p[1], pr.p[2]) : 0;   // 6 Dec: hills, water and lava stop shots
    if (pr.h < floor) { pr.h = floor; splash(state, pr, wp, null, null); return false; } // into the ground
    const cell = cubeCell(pr.p, ix.N);
    const ol = ix.objBuckets[cell];
    for (let m = 0; m < ol.length; m++) {
      const i = ol[m];
      const o = obs[i];
      if (o.hp > 0 && !ix.flat[i] && pr.po !== i && pr.h < ix.objG[i] + o.h && dot(pr.p, o.p) > ix.projCos[i]) {
        // 9 Dec S6: a piercing weapon goes through ONE thin nature object (no building, base or wall) at reduced damage
        if (PC && wp.pierce && pr.po === undefined && o.r <= PC.maxR && !ix.inv[i] && cfg.natureKinds.includes(o.kind)) {
          hitObject(state, o, pr, wp.damage);
          pr.po = i;
          emit(state, { type: 'pierce', id: pr.id, o: o.id, by: pr.owner });
          continue;
        }
        hitObject(state, o, pr, pr.po !== undefined && PC ? wp.damage * PC.damageMult : wp.damage);
        splash(state, pr, wp, null, o);
        return false;
      }
    }
    if (pr.lag > 0) {   // c1 lag compensation: enemies where the shooter saw them, cocoons where they are now
      const rv = rewound(state, pr.lag, cfg);
      for (let m = 0; m < players.length; m++) {
        const pl = players[m];
        if (pl.id === pr.owner) continue;
        if (pl.state === 'alive') {
          if (pl.team === pr.team) continue;
          const dd = pr.p[0] * rv.p[3 * m] + pr.p[1] * rv.p[3 * m + 1] + pr.p[2] * rv.p[3 * m + 2];
          if (dd > cosPl) {
            const feet = rv.feet[m];
            if (pr.h >= feet - hb && pr.h <= feet + cfg.player.height + hb) {
              const dmg = directDamage(pr, wp, feet, cfg);
              applyHit(state, pl, pr, dmg, pr.head);
              splash(state, pr, wp, pl.id, null);
              return false;
            }
            jumpDodged(state, pl, pr, feet, hb, cfg);
          }
          if (dd > cosSup && pr.h >= rv.feet[m] - supH && pr.h <= rv.feet[m] + cfg.player.height + supH) suppress(state, pl, pr, SU);
        } else if (pl.team === pr.team && dot(pr.p, pl.p) > k.cosCocoon && pr.h < groundOf(state, pl.p) + k.cocoonH) {
          cocoonHit(state, pl, pr);
          return false;
        }
      }
      continue;
    }
    const pl2 = ix.plBuckets[cell];
    for (let m = 0; m < pl2.length; m++) {
      const pl = players[pl2[m]];
      if (pl.id === pr.owner) continue;
      if (pl.state === 'alive') {
        if (pl.team === pr.team) continue;
        const dd = dot(pr.p, pl.p);
        if (dd > cosPl) {
          const feet = feetOf(state, pl, cfg);
          if (pr.h >= feet - hb && pr.h <= feet + cfg.player.height + hb) {
            const dmg = directDamage(pr, wp, feet, cfg);
            applyHit(state, pl, pr, dmg, pr.head);
            splash(state, pr, wp, pl.id, null);
            return false;
          }
          jumpDodged(state, pl, pr, feet, hb, cfg);
        }
        if (dd > cosSup) { const feet = feetOf(state, pl, cfg); if (pr.h >= feet - supH && pr.h <= feet + cfg.player.height + supH) suppress(state, pl, pr, SU); }
      } else if (pl.team === pr.team && dot(pr.p, pl.p) > k.cosCocoon && pr.h < groundOf(state, pl.p) + k.cocoonH) {
        cocoonHit(state, pl, pr);
        return false;
      }
      // Enemy projectiles pass through cocoons; friendly ones pass through live teammates.
    }
  }
  return true;
}

const _gt = [0, 0, 0];
/**
 * Voorstel A: gentle projectile magnetism. The nearest alive enemy within `range` whose direction differs less
 * than `cone` from the flight direction pulls the projectile toward it by at most turn*dt rad (horizontal); for
 * flat weapons (gravity <= maxGravity) the elevation is nudged toward the body centre the same way. Deterministic
 * (fixed player order, no RNG).
 */
function magnetize(state, pr, wp, dt, cfg) {
  const M = cfg.weapon.magnet, R = cfg.planet.radius, players = state.players;
  let best = null, bestA = M.cone, bestD = 0;
  for (let i = 0; i < players.length; i++) {
    const pl = players[i];
    if (pl.state !== 'alive' || pl.team === pr.team || pl.id === pr.owner) continue;
    const d = geoDist(pr.p, pl.p, R);
    if (d > M.range || d < 1e-3 || !tangent(pr.p, pl.p, _gt)) continue;
    if (state.sk && state.sk.length && inCloud(state, pl.p, cfg)) continue;   // 10 Dec C3 sand cloud: no aim assist onto him
    const c = pr.dir[0] * _gt[0] + pr.dir[1] * _gt[1] + pr.dir[2] * _gt[2];
    const a = Math.acos(c > 1 ? 1 : c < -1 ? -1 : c);
    if (a < bestA) { bestA = a; best = pl; bestD = d; }
  }
  if (!best) return;
  tangent(pr.p, best.p, _gt);
  // C1 (8 Dec): per-weapon aim-assist strength (wp.assistScale, default 1), switch: weapon.magnet.perWeapon
  const turn = M.turn * (wp.magnetScale != null ? wp.magnetScale : 1) * (M.perWeapon && wp.assistScale != null ? wp.assistScale : 1);
  if (turn <= 0) return;
  const step = Math.min(bestA, turn * dt);
  if (bestA > 1e-6) {
    // rotate dir toward _gt within their common tangent plane
    const c = Math.cos(bestA);
    let qx = _gt[0] - pr.dir[0] * c, qy = _gt[1] - pr.dir[1] * c, qz = _gt[2] - pr.dir[2] * c;
    const ql = Math.hypot(qx, qy, qz);
    if (ql > 1e-9) {
      qx /= ql; qy /= ql; qz /= ql;
      const cs = Math.cos(step), sn = Math.sin(step);
      const nx = pr.dir[0] * cs + qx * sn, ny = pr.dir[1] * cs + qy * sn, nz = pr.dir[2] * cs + qz * sn;
      const nl = Math.hypot(nx, ny, nz) || 1;
      pr.dir[0] = nx / nl; pr.dir[1] = ny / nl; pr.dir[2] = nz / nl;
      pr.mag = (pr.mag || 0) + step;   // total steering (rad): the net encoder re-sends steered shots
    }
  }
  // vertical nudge only for flat weapons, grounded targets and small height errors (jumping over a shot and
  // aiming over a target on purpose keep working)
  if (wp.gravity <= M.maxGravity && jumpHeight(best, cfg) < 0.15) {
    const feet = feetOf(state, best, cfg), th = feet + cfg.player.height * 0.5;
    const sp = Math.hypot(pr.hs, pr.vh);
    let e = Math.atan2(pr.vh, pr.hs);
    const et = Math.atan2(th - pr.h, bestD);
    // 9 Dec S3: with head hits on, a bullet that is already going to land on the body is left alone
    // (otherwise the assist would pull every head shot down to the belly)
    const HS = cfg.headshot, hAt = HS && HS.enabled ? pr.h + Math.tan(e) * bestD : NaN;
    const onBody = hAt >= feet && hAt <= feet + cfg.player.height;
    const de = et - e, lim = !onBody && Math.abs(et - e) < M.cone ? turn * dt : 0;
    e += de > lim ? lim : de < -lim ? -lim : de;
    pr.hs = sp * Math.cos(e); pr.vh = sp * Math.sin(e);
    if (de !== 0 && lim > 0) pr.mag = (pr.mag || 0) + Math.min(Math.abs(de), lim);
  }
}

const _mv = [0, 0, 0], _mp = [0, 0, 0], _md = [0, 0, 0], _tp = [0, 0, 0], _td = [0, 0, 0], _sd = [0, 0, 0];

/**
 * v4 muzzle + convergence for player pl (pure, no RNG): fills `out` = {p (muzzle surface point), h
 * (muzzle height), dir (unit tangent at p toward the aim point), elev (rad), tp, th (aim point)}.
 * Muzzle = p moved by muzzleForward along face and muzzleRight along right = cross(face, up); height
 * muzzleHeight + jump. Aim point = from the eye (eyeHeight + jump, above pl.p) along face with pitch
 * over aimDist, in surface coordinates: arc aimDist*cos(pitch) along face's great circle, height
 * eye + aimDist*sin(pitch). The projectile flies the great circle muzzle -> aim point with elevation
 * atan2(th - h, arc(muzzle, aim point)).
 */
export function muzzleAim(pl, cfg = CONFIG, out = {}, ground = 0) {
  const R = cfg.planet.radius;
  const P = cfg.player;
  const up = pl.p, f = pl.face;
  const mf = P.muzzleForward || 0, mr = P.muzzleRight || 0;
  // right = cross(face, up)
  const rx = f[1] * up[2] - f[2] * up[1], ry = f[2] * up[0] - f[0] * up[2], rz = f[0] * up[1] - f[1] * up[0];
  _mv[0] = f[0] * mf + rx * mr; _mv[1] = f[1] * mf + ry * mr; _mv[2] = f[2] * mf + rz * mr;
  const ml = Math.hypot(_mv[0], _mv[1], _mv[2]);
  const mp = out.p || (out.p = [0, 0, 0]);
  if (ml > 1e-9) {
    _md[0] = _mv[0] / ml; _md[1] = _mv[1] / ml; _md[2] = _mv[2] / ml;
    moveAlongTo(up, _md, ml, R, mp, _sd);
  } else { mp[0] = up[0]; mp[1] = up[1]; mp[2] = up[2]; }
  const jh = jumpHeight(pl, cfg) + ground;   // 6 Dec: heights are absolute (ground under the player + jump)
  const hm = P.muzzleHeight + jh;
  const he = (P.eyeHeight != null ? P.eyeHeight : P.muzzleHeight) + jh;
  const pitch = clampPitch(pl.pitch || 0, cfg);
  const ad = clampAimDist(pl.aimDist, cfg);
  const tp = out.tp || (out.tp = [0, 0, 0]);
  _td[0] = f[0]; _td[1] = f[1]; _td[2] = f[2];
  moveAlongTo(up, _td, ad * Math.cos(pitch), R, tp, _td);
  const th = he + ad * Math.sin(pitch);
  const dir = out.dir || (out.dir = [0, 0, 0]);
  const hd = geoDist(mp, tp, R);
  if (!(hd > 1e-4 && tangent(mp, tp, dir))) {
    if (!tangent(mp, f, dir)) anyTangent(mp, dir);
  }
  out.h = hm; out.th = th; out.hd = hd;
  const e = Math.atan2(th - hm, Math.max(hd, 1e-4));
  out.elev = e > 1.2 ? 1.2 : e < -1.2 ? -1.2 : e;
  return out;
}

const _aim = {};
/** Fire one shot (weapon wp.pellets projectiles) for pl; spread from the sim RNG. */
function fireShot(state, pl, wp, k, lag = 0, noMag = false) {
  const cfg = cfgOf(state);
  const a = muzzleAim(pl, cfg, _aim, groundOf(state, pl.p));
  const speed = wp.projectileSpeed;
  const DE = cfg.dashElement, spored = !!(DE && DE.enabled && pl.zd && pl.zd[0] > 0);   // 8 Dec Thallans spores
  const spread = Math.min(pl.spread, wp.spreadMax > 0 ? wp.spreadMax : Infinity) + (spored ? DE.sporeSpread || 0 : 0) + (pl.sup > 0 ? pl.sup : 0);   // + S5 suppression
  if (spored && DE.sporeNoAssist) noMag = true;
  const projs = state.projectiles;
  const up = a.p, d = a.dir;
  const sx = up[1] * d[2] - up[2] * d[1], sy = up[2] * d[0] - up[0] * d[2], sz = up[0] * d[1] - up[1] * d[0];
  for (let n = 0; n < wp.pellets; n++) {
    let yaw = 0, de = 0;
    if (spread > 0) {
      const r = spread * Math.sqrt(rngNext(state.rng));
      const phi = 2 * Math.PI * rngNext(state.rng);
      yaw = r * Math.cos(phi); de = r * Math.sin(phi);
    }
    const cy = Math.cos(yaw), sy2 = Math.sin(yaw);
    const dir = [d[0] * cy + sx * sy2, d[1] * cy + sy * sy2, d[2] * cy + sz * sy2];
    const l = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    dir[0] /= l; dir[1] /= l; dir[2] /= l;
    let e = a.elev + de;
    e = e > 1.3 ? 1.3 : e < -1.3 ? -1.3 : e;
    const pr = {
      id: state.nextProjId++, owner: pl.id, team: pl.team,
      p: [up[0], up[1], up[2]], dir, h: a.h, vh: speed * Math.sin(e), hs: speed * Math.cos(e), t: 0,
    };
    if (lag > 0) pr.lag = lag;   // c1: hit-test players where the shooter saw them
    if (noMag) pr.noMag = true;  // c1: aim assist off for this shooter
    emit(state, { type: 'shot', id: pr.id, owner: pl.id });
    if (speed > 0 && advanceProjectile(state, pr, 0, k)) projs.push(pr);
  }
  if (wp.spreadPerShot > 0) pl.spread = Math.min(wp.spreadMax > 0 ? wp.spreadMax : Infinity, pl.spread + wp.spreadPerShot);
}

// ---------------------------------------------------------------- A1 UFO abduction (8 Dec)
function seedHash(seed, salt) {
  let h = (Math.imul((seed >>> 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(salt, 0xc2b2ae35)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d); h = Math.imul(h ^ (h >>> 15), 0x846ca68b); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
/**
 * A1: the UFO plan of a match (pure, from the seed; the client uses it for the HUD countdown):
 * {warnAt, at, beamAt, count} in play seconds, or null when off. warnAt = at - warn, beamAt = at + hover.
 */
export function ufoPlan(seed, cfg = CONFIG) {
  const U = cfg.ufo;
  if (!U || !U.enabled || !(cfg.match && cfg.match.length > 0)) return null;
  const at = Math.round(cfg.match.length * (U.at + (U.jitter || 0) * (2 * seedHash(seed, 1) - 1)) * cfg.tickRate) / cfg.tickRate;
  const c = U.count || [2, 3];
  const count = c[0] + Math.floor(seedHash(seed, 2) * (c[1] - c[0] + 1));
  return { warnAt: at - (U.warn || 0), at, beamAt: at + (U.hover || 0), count };
}
function ufoOf(state) {
  if (state.ufo === undefined) state.ufo = { phase: 0, team: -1, ids: [] };   // phase 0 wait, 1 warned, 2 hovering, 3 done
  return state.ufo;
}
/** Once per play tick (after movement, before firing). Deterministic: no RNG. */
function updateUfo(state, cfg) {
  const plan = ufoPlan(state.seed, cfg);
  if (!plan) return;
  const u = ufoOf(state), t = state.time + 1e-9;
  // 10 Dec Final Clash: no abduction once it is on (a UFO that already hovers still finishes)
  if (state.pz && u.phase < 2) { u.phase = 3; return; }   // 10 Dec Patient Zero: no abduction (it would hand the infected back)
  if (state.fc > 0 && u.phase < 2 && cfg.finalClash && cfg.finalClash.noUfo) {
    emit(state, { type: 'ufoCancel' });
    u.phase = 3;
    return;
  }
  if (u.phase === 0 && t >= plan.warnAt) {
    u.phase = 1;
    emit(state, { type: 'ufoWarn', at: plan.at });
  }
  if (u.phase === 1 && t >= plan.at) {
    u.phase = 2;
    // the largest race (tie: lowest index) and up to `count` of its alive clones, in a seeded order
    const tc = state.teamCounts;
    let team = 0;
    for (let i = 1; i < tc.length; i++) if (tc[i] > tc[team]) team = i;
    const clones = state.players.filter((pl) => pl.team === team && pl.origTeam !== team && pl.state === 'alive');
    clones.sort((a, b) => (seedHash(state.seed, 100 + (Number(a.id) | 0)) - seedHash(state.seed, 100 + (Number(b.id) | 0))) || cmpId(a, b));
    u.team = team;
    u.ids = clones.slice(0, plan.count).map((pl) => pl.id);
    // hover point: the centre of the race's alive members
    const c = [0, 0, 0];
    for (const pl of state.players) if (pl.team === team && pl.state === 'alive') { c[0] += pl.p[0]; c[1] += pl.p[1]; c[2] += pl.p[2]; }
    const l = Math.hypot(c[0], c[1], c[2]);
    const at = l > 1e-9 ? [c[0] / l, c[1] / l, c[2] / l] : state.spawns[team].slice();
    emit(state, { type: 'ufoArrive', team, ids: u.ids.slice(), p: at.map((x) => Math.round(x * 1e4) / 1e4), t: plan.beamAt - plan.at });
  }
  if (u.phase === 2 && t >= plan.beamAt) {
    u.phase = 3;
    const U = cfg.ufo, R = cfg.planet.radius, out = outTimes(state);
    const home = new Map();   // origTeam -> how many landed there (spread them on the spawn ring)
    for (const id of u.ids) {
      const pl = findPlayer(state, id);
      // still a clone of that race? (it may be a cocoon now, or converted again)
      if (!pl || pl.state !== 'alive' || pl.team !== u.team || pl.origTeam === pl.team) continue;
      const from = pl.team, to = pl.origTeam, s = state.spawns[to];
      const k = home.get(to) || 0; home.set(to, k + 1);
      const e1 = anyTangent(s), e2 = cross(s, e1), a = 2.4 + k * 2.1;
      const d = [Math.cos(a) * e1[0] + Math.sin(a) * e2[0], Math.cos(a) * e1[1] + Math.sin(a) * e2[1], Math.cos(a) * e1[2] + Math.sin(a) * e2[2]];
      const ring = (cfg.base && cfg.base.spawnRing) || cfg.player.spawnSpread || 2;
      const p = [0, 0, 0], f = [0, 0, 0];
      moveAlongTo(s, d, ring, R, p, f);
      pushOut(state, p);
      pl.p = p; pl.face = f[0] || f[1] || f[2] ? f : pl.face;
      if (!tangent(pl.p, pl.face, pl.face)) anyTangent(pl.p, pl.face);
      pl.team = to;
      pl.hp = maxHpFor((state.teamCounts[to] || 0) + 1, cfg);
      pl.invulnT = Math.max(pl.invulnT, U.invuln || 0);
      pl.noInfectT = Math.max(pl.noInfectT, infectionGap(state, cfg));
      pl.dashT = 0; pl.jumpT = 0; pl.jumpK = 0; pl.jumpRel = 0; pl.burstLeft = 0; pl.burstT = 0; pl.spread = 0;
      if (from !== to) { dropZones(state, pl); dropPerks(state, pl); }   // 8 Dec dash elements; 10 Dec K3
      countTeams(state);
      if (state.teamCounts[to] > 0) out[to] = null;   // a wiped-out race is back in the game
      emit(state, { type: 'abduct', id: pl.id, from, to });
      if (from !== to) lastStand(state, from);
    }
  }
}

/** 7 Dec ranks ("plek van je startras"): time each race first dropped to 0 players (non-enumerable: not hashed). */
function outTimes(state) {
  if (!state._raceOut) Object.defineProperty(state, '_raceOut', { value: new Array(state.teamCounts.length).fill(null), enumerable: false, writable: true });
  return state._raceOut;
}
/**
 * Place (1 = best) of every race at the end of a match: the winners share place 1; races still alive come next
 * (more players first); races that died out are ranked by how long they lasted. Ties share the better place.
 */
export function racePlaces(state) {
  const tc = state.teamCounts, out = outTimes(state), ws = state.winners || (state.winner != null ? [state.winner] : []);
  const key = (t) => (ws.includes(t) ? [2, 0] : out[t] == null ? [1, tc[t]] : [0, out[t]]);
  const cmp = (a, b) => { const x = key(a), y = key(b); return x[0] !== y[0] ? y[0] - x[0] : y[1] - x[1]; };
  const order = tc.map((_, t) => t).sort(cmp), place = new Array(tc.length).fill(tc.length);
  for (let i = 0; i < order.length; i++) place[order[i]] = i > 0 && cmp(order[i - 1], order[i]) === 0 ? place[order[i - 1]] : i + 1;
  return place;
}

function checkWin(state) {
  const cfg = cfgOf(state);
  const tc = state.teamCounts;
  if (state.phase === 'play') { const out = outTimes(state); for (let t = 0; t < tc.length; t++) if (tc[t] === 0 && out[t] == null) out[t] = state.time; }
  if (state.time >= cfg.balance.minMatchTime - 1e-9) {
    let alive = 0, last = -1;
    for (let t = 0; t < tc.length; t++) if (tc[t] > 0) { alive++; last = t; }
    if (alive === 1) return endMatch(state, [last], 'oneColour');
  }
  if (state.pz && state.time >= cfg.match.length - 1e-9) return endMatch(state, [tc[state.pz.surv] > 0 ? state.pz.surv : state.pz.zero], tc[state.pz.surv] > 0 ? 'survivors' : 'oneColour');   // 10 Dec Patient Zero: time up = the survivors win
  if (state.time >= cfg.match.length - 1e-9) {
    let max = -1;
    for (let t = 0; t < tc.length; t++) if (tc[t] > max) max = tc[t];
    let tied = [];
    for (let t = 0; t < tc.length; t++) if (tc[t] === max) tied.push(t);
    if (tied.length > 1 && cfg.match.tieBreak === 'hp') {
      const hpSum = new Array(tc.length).fill(0);
      for (const pl of state.players) hpSum[pl.team] += pl.hp;
      let best = -1;
      for (const t of tied) if (hpSum[t] > best) best = hpSum[t];
      tied = tied.filter((t) => hpSum[t] === best);
    }
    return endMatch(state, tied, 'time');
  }
}

function endMatch(state, teams, reason) {
  state.phase = 'ended';
  state.winner = teams[0];
  state.winners = teams.slice();
  state.winReason = reason;
  const ev = { type: 'win', team: teams[0], reason };
  if (teams.length > 1) ev.teams = teams.slice();
  emit(state, ev);
}

// ---------------------------------------------------------------- step

/** Advance exactly one tick. `cmds` is a Map<id, cmd> (a plain {id: cmd} object also works). */
export function step(state, cmds) {
  const cfg = cfgOf(state);
  const dt = 1 / cfg.tickRate;
  const R = cfg.planet.radius;
  state.events.length = 0;
  if (state.phase === 'ended') return state;
  if (!state.objDirty) state.objDirty = [];
  state.tick++;
  const players = state.players;

  // Record seq numbers for reconciliation (also during countdown).
  const valid = _validScratch(players.length);
  for (let i = 0; i < players.length; i++) {
    const c = validateCmd(getCmd(cmds, players[i].id));
    valid[i] = c;
    if (c && c.seq !== undefined) players[i].lastSeq = c.seq;
  }

  if (state.phase === 'countdown') {
    state.countdownT = Math.max(0, cfg.spawn.freezeCountdown - state.tick * dt);
    if (state.countdownT <= 1e-9) { state.countdownT = 0; state.phase = 'play'; }
    return state;
  }

  state.playTick++;
  state.time = state.playTick / cfg.tickRate;
  countTeams(state);
  updateZones(state, cfg, dt);   // 8 Dec dash elements

  // 1) timers, aim, pitch, movement, dash, jump
  for (let i = 0; i < players.length; i++) {
    const pl = players[i];
    pl.invulnT = Math.max(0, pl.invulnT - dt);
    pl.noInfectT = Math.max(0, pl.noInfectT - dt);
    pl.fireCd = Math.max(0, pl.fireCd - dt);
    pl.dashCd = Math.max(0, pl.dashCd - dt);
    pl.jumpCd = Math.max(0, pl.jumpCd - dt);
    if (pl.jumpT > 0) {
      pl.jumpT += dt;
      if (!cfg.jump || pl.jumpT >= jumpDur(pl, cfg) - 1e-9) { pl.jumpT = 0; pl.jumpK = 0; pl.jumpRel = 0; } // landed
    }
    if (pl.shieldT > 0) pl.shieldT = Math.max(0, pl.shieldT - dt);
    if (pl.rapidT > 0) pl.rapidT = Math.max(0, pl.rapidT - dt);
    { // 10 Dec K1 overdrive: the bar fills while alive (small teams faster); Q with a full bar = odT s of extra damage
      const OD = cfg.overdrive;
      if (OD && OD.enabled && state.phase === 'play') {
        if (pl.odT > 0) pl.odT = Math.max(0, pl.odT - dt);
        else if (pl.state === 'alive') {
          const small = (state.teamCounts[pl.team] || 0) <= OD.smallTeam ? OD.smallMult : 1;
          pl.od = Math.min(1, (pl.od || 0) + dt * small / OD.chargeTime);
          const cq = valid[i];
          if (cq && cq.od === true && pl.od >= 1 - 1e-9) { pl.od = 0; pl.odT = OD.duration; emit(state, { type: 'overdrive', id: pl.id, t: OD.duration }); }
        }
      }
    }
    if (pl.state !== 'alive') {
      pl.dashT = 0; pl.dashEl = 0;
      pl.burstLeft = 0; pl.burstT = 0;
      pl.infectT = Math.max(0, pl.infectT - dt); // KO'd in an earlier tick: exactly countdown seconds
      continue;
    }
    const HR = cfg.balance && cfg.balance.homeRegen;
    if (HR && HR.hps > 0 && state.spawns && state.spawns[pl.team] && state.time - (pl.lastHitT ?? -1e9) >= HR.delay) {
      const mx = maxHpFor(state.teamCounts[pl.team] || 0, cfg) + perkHp(pl, cfg);
      if (pl.hp < mx && geoDist(pl.p, state.spawns[pl.team], R) <= HR.radius) pl.hp = Math.min(mx, pl.hp + HR.hps * dt);
    }
    const c = valid[i];
    if (c && c.aim) tangent(pl.p, c.aim, pl.face);
    if (c) pl.pitch = clampPitch(c.pitch === undefined ? 0 : c.pitch, cfg);
    if (c) pl.aimDist = clampAimDist(c.aimDist, cfg);
    let moveLen = 0;
    if (c && c.move) {
      moveLen = Math.min(1, tangentLen(pl.p, c.move));
      if (moveLen > 1e-6) tangent(pl.p, c.move, _dir); else moveLen = 0;
    }
    if (cfg.jump && cfg.jump.enabled && c && c.jump === true && pl.jumpT <= 0 && pl.jumpCd <= 0) {
      pl.jumpT = dt; pl.jumpK = 0; pl.jumpRel = 0;
      pl.jumpCd = cfg.jump.cooldown;
      emit(state, { type: 'jump', id: pl.id });
    } else if (pl.jumpT > 0 && pl.jumpK !== 1 && !(pl.jumpRel > 0) && c && c.jump !== true && holdOn(cfg)) {
      // 9 Dec F3: button released -> the rise is cut short (js/jumparc.js). A tick WITHOUT a cmd (network
      // jitter) is not a release, or a held jump would be cut at random.
      pl.jumpRel = pl.jumpT;
    } else if (pl.jumpT > 0 && pl.jumpK === 1 && !(pl.jumpRel > 0) && glideOn(cfg)) {
      // 10 Dec F4: after a pad, holding jump during the fall = glide; the first tick of the fall WITH a cmd
      // that does not hold jump ends it (jumpRel = that moment). No cmd = no release, as with F3.
      const tf = arcFallStart(cfg, true, 0);
      if (pl.jumpT >= tf - 1e-9) {
        if (c && c.jump !== true) pl.jumpRel = pl.jumpT;
        else if (c && pl.jumpT - dt < tf - 1e-9) emit(state, { type: 'glide', id: pl.id });
      }
    }
    if (cfg.dash.enabled && c && c.dash === true && pl.dashCd <= 0 && pl.dashT <= 0) {
      const src = moveLen > 0 ? _dir : pl.face;
      pl.dashDir[0] = src[0]; pl.dashDir[1] = src[1]; pl.dashDir[2] = src[2];
      pl.dashT = cfg.dash.duration;
      pl.dashCd = cfg.dash.cooldown * (elBuff(pl, cfg, 3) ? cfg.dashElement.dashCdMult : 1);   // 8 Dec Driftani tailwind
      if (cfg.dashElement && cfg.dashElement.enabled) { pl.dashEl = 1; pl.dashFrom[0] = pl.p[0]; pl.dashFrom[1] = pl.p[1]; pl.dashFrom[2] = pl.p[2]; }
    }
    { // 10 Dec C3 race skill on E
      const RS = cfg.raceSkill;
      if (RS && RS.enabled) {
        if (pl.skCd > 0) pl.skCd = Math.max(0, pl.skCd - dt);
        if (pl.sk2 > 0) {   // Tinies: the second dash of the swarm dash
          pl.sk2 = Math.max(0, pl.sk2 - dt);
          if (pl.sk2 <= 0 && pl.team === 4 && pl.dashT <= 0) {
            const src = moveLen > 0 ? _dir : pl.face;
            pl.dashDir[0] = src[0]; pl.dashDir[1] = src[1]; pl.dashDir[2] = src[2];
            pl.dashT = RS.swarm.dist / cfg.dash.speed; pl.dashEl = 0;
          }
        }
        if (c && c.skill === true && !(pl.skCd > 0) && pl.dashT <= 0 && pl.team >= 0 && pl.team < 5) useRaceSkill(state, pl, moveLen > 0 ? _dir : pl.face, cfg);
      }
    }
    const ter = terrainOf(state), tsp = ter && !(pl.jumpT > 0) ? ter.speed(pl.p[0], pl.p[1], pl.p[2]) : 1;   // 6 Dec: water / lava / ice
    if (pl.dashT > 0) {
      const t = Math.min(dt, pl.dashT);
      if (!tangent(pl.p, pl.dashDir, pl.dashDir)) anyTangent(pl.p, pl.dashDir);
      movePlayer(state, pl, pl.dashDir, cfg.dash.speed * t * tsp);
      pl.dashT = Math.max(0, pl.dashT - dt);
      if (pl.dashT <= 0 && pl.dashEl) { pl.dashEl = 0; makeZone(state, pl); }   // 8 Dec dash elements
    } else if (moveLen > 0 || (pl.jumpK === 1 && pl.jumpT > 0)) {
      // v7: a pad launch carries you along your move direction (or facing) at pads.speedMult
      const padJ = pl.jumpK === 1 && pl.jumpT > 0 && cfg.pads;
      const speed = cfg.player.moveSpeed * speedMult(state.teamCounts[pl.team], cfg, state.fc > 0) * (padJ ? cfg.pads.speedMult : 1) *
        elSpeedMult(pl, cfg) * homeMult(state, pl.p, pl.team, cfg);   // 8 Dec Glacians ice glide / frost; 10 Dec C2 home biome
      const dir = moveLen > 0 ? _dir : pl.face;
      movePlayer(state, pl, dir, speed * (moveLen > 0 ? moveLen : 1) * dt * tsp);
    }
    // 6 Dec: lava burns (never below 1 HP)
    if (ter && !(pl.jumpT > 0) && pl.invulnT <= 0 && pl.hp > 1 && ter.surface(pl.p[0], pl.p[1], pl.p[2]) === SURF.LAVA) {
      pl.hp = Math.max(1, pl.hp - (cfg.terrain.lavaDps || 0) * dt);
      if (!(pl.burnT > 0)) { emit(state, { type: 'burn', id: pl.id, hp: pl.hp }); pl.burnT = 0.5; }
    }
    if (pl.burnT > 0) pl.burnT -= dt;
    // v7: standing on a jump pad -> launch (next tick flies)
    if (cfg.pads && pl.jumpT <= 0 && padUnder(state, pl.p)) {
      pl.jumpT = dt; pl.jumpK = 1; pl.jumpRel = 0; pl.jumpCd = cfg.jump ? cfg.jump.cooldown : 0;
      emit(state, { type: 'jump', id: pl.id, pad: true });
    }
    // v4 spread: base + moving + airborne; jumps up at once, recovers at spreadRecover rad/s.
    const wp = weaponFor(pl.team, cfg);
    let base = wp.spreadBase + wp.spreadMove * (pl.dashT > 0 ? 1 : moveLen) + (pl.jumpT > 0 ? wp.spreadAir : 0);
    if (wp.spreadMax > 0 && base > wp.spreadMax) base = wp.spreadMax;
    pl.spread = pl.spread <= base ? base : Math.max(base, pl.spread - wp.spreadRecover * dt);
    if (pl.sup > 0) pl.sup = Math.max(0, pl.sup - ((cfg.suppression && cfg.suppression.recover) || 1) * dt);   // 9 Dec S5
    if (pl.supE > 0) pl.supE -= dt;
  }

  updatePickupsAndBeacon(state, dt);
  updateUfo(state, cfg);   // A1 (8 Dec)
  recordHistory(state, cfg);

  // 2) existing projectiles fly
  const ix = getIndex(state);
  indexPlayers(state, ix);
  const hitBonus = cfg.weapon.playerHitBonus || 0;
  const hitR = cfg.player.radius + cfg.weapon.projectileRadius + hitBonus;
  const k = {
    ix, hitBonus,
    cosPlayer: Math.cos(hitR / R),
    cosCocoon: Math.cos((cfg.infection.cocoonRadius + cfg.weapon.projectileRadius) / R),
    cosSup: Math.cos((cfg.player.radius + ((cfg.suppression && cfg.suppression.radius) || 0)) / R),   // 9 Dec S5
    cocoonH: cfg.infection.cocoonHeight > 0 ? cfg.infection.cocoonHeight : DEFAULT_COCOON_HEIGHT,
  };
  const projs = state.projectiles;
  let w = 0;
  for (let i = 0; i < projs.length; i++) {
    const pr = projs[i];
    const wp = weaponFor(pr.team, cfg);
    const life = wp.lifetime;
    pr.vh -= wp.gravity * dt; // v4 gravity, applied before moving
    if (cfg.weapon.magnet && !pr.noMag) magnetize(state, pr, wp, dt, cfg);
    const remaining = Math.min(dt, life - pr.t);
    let alive = remaining > 1e-9 && advanceProjectile(state, pr, remaining, k);
    pr.t += dt;
    if (pr.t >= life - 1e-9) alive = false;
    if (alive && state.sk && state.sk.length && wallStops(state, pr, cfg)) { alive = false; emit(state, { type: 'wallHit', id: pr.id }); }   // 10 Dec C3 spore wall
    if (alive) projs[w++] = pr;
  }
  projs.length = w;

  // 3) firing (v4): trigger -> burst of wp.burst shots (burstGap apart) of wp.pellets projectiles each.
  //    A new projectile starts at the muzzle, hit-checked there, and first moves next tick.
  for (let i = 0; i < players.length; i++) {
    const pl = players[i];
    if (pl.state !== 'alive') continue;
    const c = valid[i];
    const canShoot = !(pl.jumpT > 0 && cfg.jump && !cfg.jump.canShootInAir);
    const wp = weaponFor(pl.team, cfg);
    if (pl.burstLeft > 0) {
      pl.burstT -= dt;
      while (pl.burstLeft > 0 && pl.burstT <= 1e-9 && pl.state === 'alive') {
        if (canShoot) fireShot(state, pl, wp, k, lagOf(state, i, c, cfg), noAssistOf(state, i, c));
        pl.burstLeft--; pl.burstT += wp.burstGap;
      }
      continue;
    }
    if (!c || c.fire !== true || pl.fireCd > 0 || !canShoot) continue;
    const cdMul = (pl.rapidT > 0 && cfg.pickups ? cfg.pickups.rapidMult : 1) * elFireMult(pl, cfg) /
      (cfg.evolve && cfg.evolve.enabled ? 1 + cfg.evolve.fire * evoLevel(state, pl.team) : 1) /   // 10 Dec K2
      (cfg.perks && cfg.perks.enabled && pl.pkF > 0 ? 1 + cfg.perks.fire * pl.pkF : 1);   // 10 Dec K3   // v7 rapid power-up, 8 Dec ember glow / pollen
    pl.fireCd = Math.max(wp.fireCooldown * cdMul, (wp.burst - 1) * wp.burstGap + dt);
    const lag = lagOf(state, i, c, cfg), na = noAssistOf(state, i, c);
    fireShot(state, pl, wp, k, lag, na);
    pl.burstLeft = wp.burst - 1; pl.burstT = wp.burstGap;
    while (pl.burstLeft > 0 && pl.burstT <= 1e-9 && pl.state === 'alive') {
      fireShot(state, pl, wp, k, lag, na);
      pl.burstLeft--; pl.burstT += wp.burstGap;
    }
  }

  // 4) infection countdowns -> conversion
  countTeams(state);
  for (let i = 0; i < players.length; i++) {
    const q = players[i];
    if (q.state !== 'infected' || q.infectT > 1e-9) continue;
    if (q.graceKO) { rescue(state, q, null, true); countTeams(state); continue; }
    const killer = findPlayer(state, q.killerId);
    const from = q.team;
    let to = killer ? killer.team : q.team;
    if (state.pz && from === state.pz.zero) to = from;   // 10 Dec Patient Zero: the infected never turn back
    q.team = to;
    q.state = 'alive';
    q.infectT = 0;
    q.cocoonHits = 0; q.cocoonDmg = 0;
    q.hp = maxHpFor((state.teamCounts[to] || 0) + (to === from ? 0 : 1), cfg, cfg.infection.respawnHp);
    q.invulnT = cfg.infection.invulnAfterRespawn;
    q.noInfectT = infectionGap(state, cfg);
    q.spread = 0; q.burstLeft = 0; q.burstT = 0;
    if (from !== to) { dropZones(state, q); dropPerks(state, q); }   // 8 Dec dash elements; 10 Dec K3
    const by = q.killerId;
    q.killerId = null;
    if (killer) killer.infections++;
    countTeams(state);
    emit(state, { type: 'converted', target: q.id, from, to, by });
    if (from !== to) lastStand(state, from);
  }

  // 5) win
  countTeams(state);
  updateFinalClash(state, cfg);
  updateEvolve(state, cfg);
  updatePerks(state, cfg, valid);
  if (state.sk && state.sk.length) { for (let i = state.sk.length - 1; i >= 0; i--) { state.sk[i].t -= dt; if (state.sk[i].t <= 1e-9) state.sk.splice(i, 1); } }   // 10 Dec C3 fields
  checkWin(state);
  return state;
}

let _validArr = [];
function _validScratch(n) {
  if (_validArr.length < n) _validArr = new Array(n).fill(null);
  return _validArr;
}

// ---------------------------------------------------------------- hash + snapshot

const _f64 = new Float64Array(1);
const _u32 = new Uint32Array(_f64.buffer);

/** Deterministic hash over all gameplay fields (exact float bits). Returns 16 hex chars. */
export function hashState(state) {
  let h1 = 0x811c9dc5 | 0, h2 = 0x01000193 ^ 0x5bd1e995;
  const u = (x) => {
    h1 = Math.imul(h1 ^ (x | 0), 0x01000193);
    h2 = Math.imul(h2 ^ (x | 0), 0x5bd1e995); h2 ^= h2 >>> 13;
  };
  const f = (x) => { _f64[0] = x; u(_u32[0]); u(_u32[1]); };
  const s = (x) => {
    if (x === null || x === undefined) { u(-1); return; }
    if (typeof x === 'number') { u(1); f(x); return; }
    const str = String(x); u(2); u(str.length);
    for (let i = 0; i < str.length; i++) u(str.charCodeAt(i));
  };
  const v = (a) => { f(a[0]); f(a[1]); f(a[2]); };
  u(state.tick); u(state.playTick); f(state.time); f(state.countdownT);
  u(PHASE_CODE[state.phase] || 0); s(state.winner); u(state.rng.s); u(state.nextProjId);
  u(state.obstacles.length);
  for (const o of state.obstacles) { s(o.kind); v(o.p); f(o.r); f(o.h); f(o.hp); f(o.maxHp); f(o.respawnT || 0); }
  if (state.beacon) { u(state.beacon.o); u(state.beacon.owner + 1); u(state.beacon.cap + 1); f(state.beacon.prog); }
  if (state.pz) { u(state.pz.zero + 1); u(state.pz.surv + 1); }   // 10 Dec Patient Zero (only in that mode)
  if (state.evo) for (const x of state.evo) u(x);   // 10 Dec K2 (only when set)
  if (state.sk && state.sk.length) { u(state.sk.length); for (const z of state.sk) { u(z.k); s(z.owner); u(z.team); v(z.a); v(z.b); f(z.t); } }   // 10 Dec C3
  for (const pl of state.players) { if (pl.skCd > 0) f(pl.skCd); if (pl.sk2 > 0) f(pl.sk2); }
  for (const pl of state.players) { if (pl.od > 0) f(pl.od); if (pl.odT > 0) f(pl.odT); if (pl.pkP > 0 || pl.pkD > 0 || pl.pkF > 0 || pl.pkH > 0) { u(pl.pkP || 0); u(pl.pkD || 0); u(pl.pkF || 0); u(pl.pkH || 0); } }   // 10 Dec K1 (only when set)
  if (state.fc > 0) { u(state.fc); for (const pl of state.players) u(pl.fcRes || 0); }   // 10 Dec Final Clash (only when on)
  if (state.ufo) { u(state.ufo.phase); u(state.ufo.team + 1); u(state.ufo.ids.length); for (const id of state.ufo.ids) s(id); }   // A1
  for (const c of state.teamCounts) u(c);
  u(state.players.length);
  for (const pl of state.players) {
    s(pl.id); u(pl.team); u(pl.origTeam); f(pl.hp); v(pl.p); v(pl.face); f(pl.pitch || 0);
    u(pl.state === 'alive' ? 1 : 2); f(pl.infectT); s(pl.killerId); u(pl.graceKO ? 1 : 0); u(pl.cocoonHits); f(pl.cocoonDmg || 0);
    f(pl.invulnT); f(pl.noInfectT); f(pl.fireCd); f(pl.dashT); f(pl.dashCd); f(pl.jumpT); f(pl.jumpCd); v(pl.dashDir);
    u(pl.kills); u(pl.infections); u(pl.rescues); u(pl.lastSeq);
    f(pl.aimDist || 0); f(pl.spread || 0); u(pl.burstLeft || 0); f(pl.burstT || 0);
    u(pl.jumpK || 0); f(pl.shieldT || 0); f(pl.rapidT || 0);
    if (pl.jumpRel > 0) f(pl.jumpRel);
    if (pl.sup > 0) f(pl.sup);   // 9 Dec S5 (only when set)   // 9 Dec F3 (only when set: older hashes stay the same)
    u(pl.dashEl || 0); if (pl.dashFrom) v(pl.dashFrom); f(pl.zb || 0); if (pl.zd) for (const x of pl.zd) f(x);   // 8 Dec
  }
  if (state.zones) { u(state.zones.length); for (const z of state.zones) { s(z.owner); u(z.team); v(z.a); v(z.b); f(z.t); u(z.hit.length); for (const id of z.hit) s(id); } }
  u(state.projectiles.length);
  for (const pr of state.projectiles) { u(pr.id); s(pr.owner); u(pr.team); v(pr.p); v(pr.dir); f(pr.h); f(pr.vh); f(pr.hs || 0); f(pr.t); if (pr.po !== undefined) u(pr.po + 1); }
  const hex = (x) => (x >>> 0).toString(16).padStart(8, '0');
  return hex(h1) + hex(h2);
}

const r4 = (x) => Math.round(x * 1e4) / 1e4;

export function playerFlags(pl) {
  return (pl.state === 'infected' ? FLAG_INFECTED : 0) | (pl.invulnT > 0 ? FLAG_INVULN : 0) |
    (pl.dashT > 0 ? FLAG_DASH : 0) | (pl.noInfectT > 0 ? FLAG_NOINFECT : 0) | (pl.jumpT > 0 ? FLAG_AIR : 0) |
    (pl.jumpT > 0 && pl.jumpK === 1 ? FLAG_PAD : 0) | (pl.shieldT > 0 ? FLAG_SHIELD : 0) | (pl.rapidT > 0 ? FLAG_RAPID : 0);
}

/**
 * Objects whose hp changed since the previous call: [[o, hp]] (each id once, ascending), and CLEAR the
 * list. snapshot() calls this, so call snapshot() once per send (see top of file).
 */
export function takeObjChanges(state) {
  const d = state.objDirty;
  if (!d || d.length === 0) return [];
  const ids = Array.from(new Set(d)).sort((a, b) => a - b);
  d.length = 0;
  return ids.map((i) => [i, state.obstacles[i].hp]);
}

/** Full object list for the welcome message: [[x,y,z, r, h, kindIndex, hp, maxHp]] (full precision). */
export function objectsForWelcome(state) {
  const keys = Object.keys(cfgOf(state).objects || {});
  return state.obstacles.map((o) => [o.p[0], o.p[1], o.p[2], o.r, o.h, keys.indexOf(o.kind), o.hp, o.maxHp]);
}

/** Plain object for the network (contract shape). CONSUMES the object-change list (see top). */
export function snapshot(state) {
  const cfg = cfgOf(state);
  return {
    tick: state.tick,
    time: r4(state.time),
    countdownT: r4(state.countdownT || 0),
    phase: state.phase,
    winner: state.winner,
    teamCounts: state.teamCounts.slice(),
    players: state.players.map((pl) => [
      pl.id, pl.team, pl.hp, r4(pl.p[0]), r4(pl.p[1]), r4(pl.p[2]),
      r4(pl.face[0]), r4(pl.face[1]), r4(pl.face[2]), playerFlags(pl), r4(pl.infectT), pl.lastSeq,
      Math.round(jumpHeight(pl, cfg) * 1e3) / 1e3, Math.round((pl.pitch || 0) * 1e3) / 1e3,
    ]),
    projectiles: state.projectiles.map((pr) => [
      pr.id, pr.team, r4(pr.p[0]), r4(pr.p[1]), r4(pr.p[2]), r4(pr.dir[0]), r4(pr.dir[1]), r4(pr.dir[2]),
      r4(pr.h), r4(pr.vh), r4(pr.hs),
    ]),
    obj: takeObjChanges(state),
    events: state.events.map((e) => ({ ...e })),
    fc: state.fc > 0,   // 10 Dec Final Clash on
    ufo: state.ufo ? { phase: state.ufo.phase, team: state.ufo.team, ids: state.ufo.ids.slice() } : null,   // A1 (plain snapshot only)
  };
}
