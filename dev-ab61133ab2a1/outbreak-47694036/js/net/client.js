// Outbreak: network client (browser + Node). Written by Claude (AI), Netcode Engineer.
//
// ============================== API (for main.js) ==============================
//   import { createClient } from './net/client.js';
//   const net = createClient({
//     url,                    // e.g. `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`
//     name,                   // nickname (server trims + filters)
//     code,                   // optional private room code, e.g. 'MOCH-78': same room AND same team (party, max 4;
//                             // overflow to the next team). Matching ignores '-'; lobby/welcome show it as typed
//     transport,              // optional: custom transport (see transport.js); default WebSocket
//     WebSocketImpl,          // optional: Node only, pass `WebSocket` from the 'ws' package
//     autoReconnect: true,    // reconnect with the token for cfg.lobby.reconnectGrace s after a drop
//     storage,                // optional {getItem,setItem,removeItem}; default sessionStorage when present
//     onLobby(msg),           // queue status: {n humans, max, cd seconds to start, code, names[]}
//     onWelcome(w),           // match start / reconnect: {id, seed, room:{id,code}, ob:[[x,y,z,r,h,kindIndex,hp,maxHp]],
//                             //   ro roster, cfg, rec}; net.objects is rebuilt from ob BEFORE this callback
//     onObjects(changes, snap), // object hp changes [[o, hp]] already applied to net.objects (hp <= 0 = destroyed)
//     onRoster(ro),           // roster changed: [[id, name, isBot(0/1), origTeam]]
//     onSnapshot(snap, recvMs), // every snapshot (contract shape, see protocol.js SnapDecoder), after reconciliation
//     onEvent(ev, snap),      // every sim event (shot, hit, ko, cocoonHit, rescued, converted, win, jump)
//     onEnd(result),          // {w winner, ws winners, why, tc teamCounts, st:[[id,name,team,origTeam,kills,inf,rescues,bot]], next s}
//     onClose(info),          // connection gone for good (no reconnect possible)
//     onError(msg),           // server error message {why}
//   });
//   net.connect();            // opens the socket, sends hello, joins the quick queue
//   net.sendInput(cmd)        // call ONCE PER FIXED SIM TICK (30 Hz) with {move, aim, pitch, aimDist, fire, dash, jump};
//                             // aimDist (u, optional) = convergence distance, sent clamped to 1..90 (0.01 u steps);
//                             // missing/non-finite -> not sent, the sim then uses weapon.defaultAimDist (30);
//                             // pitch in rad (+ = up), the server clamps it to +-weapon.pitchMax;
//                             // assigns seq, sends it and predicts the local player. Returns seq.
//   net.local                 // predicted local player: {p:[x,y,z] unit, face, h (jump height), pitch (rad, clamped), alive, team, hp}
//                             // render YOUR player from this (no interpolation delay).
//   net.interpolate(nowMs)    // others for rendering, CONFIG.net.interpDelay behind:
//                             // {tick, players:[rows], projectiles:[rows], phase, teamCounts, winner} or null;
//                             // rows interpolate position, face, h (col 12) and pitch (col 13) linearly
//   net.objects               // world objects [{id, p:[x,y,z] unit, r, h, hp, maxHp, kind}] (same array for the
//                             // whole match, hp updated in place; hp <= 0 = destroyed); null before welcome
//   net.latest                // latest decoded snapshot (raw, server tick)
//   net.id, net.welcome, net.inMatch
//   net.stats                 // {pingMs, kbIn, kbOut (KB/s, 1 s window), corrections, predErrAvg, predErrMax, snaps}
//   net.close()               // leave (no reconnect)
//   net.dropForTest()         // tests only: kill the socket as if the network dropped (triggers reconnect)
//
// Prediction: the local player is moved with the SAME movement code as js/sim.js (great-circle moves,
// obstacle push-out, dash, jump timers) for every input. On each snapshot we reset to the server state
// of our player (incl. dash/jump timers from the snapshot's own block) and replay inputs with
// seq > lastSeq. Other players are interpolated between snapshots, interpDelay behind the estimated
// server clock. No lag-compensated rewind (phase 1 scope, see docs/netcode-plan.md).
// ===============================================================================
import { CONFIG } from '../config.js';
import { dot, tangent, tangentLen, anyTangent, moveAlongTo, geoDist } from '../sphere.js';
import { speedMult, objectsNear, padUnder, objFlat, terrainOf, inZone, elSpeedMult, homeMult } from '../sim.js';
import {
  PROTOCOL_VERSION, SnapDecoder, encodeInput, quantizeCmd, encodeText, decodeText, jumpH, configHash,
} from './protocol.js';
import { createWebSocketTransport } from './transport.js';
import { arcDuration, holdOn, glideOn, arcFallStart } from '../jumparc.js';

const TOKEN_KEY = 'outbreak.tok';
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

function defaultStorage() {
  try { if (typeof sessionStorage !== 'undefined') return sessionStorage; } catch { /* privacy mode */ }
  return null;
}

// ------------------------------------------------------------------ local movement (copy of sim rules)

/**
 * Build the local world from welcome objects [[x,y,z,r,h,kindIndex,hp,maxHp]]. `objects` is shared with
 * the renderer (net.objects) and updated in place from snapshot obj changes. Collision thresholds and
 * the spatial index are the sim's own (objectsNear on a minimal state), so prediction matches sim.js.
 */
function makeWorld(ob, cfg, seed = null) {
  const R = cfg.planet.radius;
  const kinds = Object.keys(cfg.objects || {});
  const objects = ob.map((o, i) => ({
    id: i, p: [o[0], o[1], o[2]], r: o[3], h: o[4], kind: kinds[o[5]] || null, hp: o[6], maxHp: o[7],
  }));
  const pr = cfg.player.radius;
  const cos = objects.map((o) => Math.cos(Math.min(Math.PI, (o.r + pr) / R)));
  let minObjR = Infinity;
  for (const k of kinds) minObjR = Math.min(minObjR, cfg.objects[k].r[0]);
  for (const o of objects) minObjR = Math.min(minObjR, o.r);
  if (!Number.isFinite(minObjR)) minObjR = pr;
  const view = { obstacles: objects, config: cfg, seed }; // enough for sim.objectsNear (index cached per array) + terrainOf (6 Dec)
  return { objects, cos, cfg, R, minObjR, view };
}

const _t2 = [0, 0, 0], _dir = [0, 0, 0];
/** Copy of sim.js pushOut: push p out of every STANDING object near p (destroyed ones are skipped). */
function pushOut(world, p) {
  const { objects: obs, cos, cfg, R, view } = world;
  const margin = 1e-5 * R;
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    const list = objectsNear(view, p);
    for (let k = 0; k < list.length; k++) {
      const i = list[k];
      const o = obs[i];
      if (o.hp > 0 && !objFlat(view, i) && dot(p, o.p) > cos[i]) {   // v7: pads/pickups have no collision
        const t = tangent(o.p, p, _t2) || anyTangent(o.p, _t2);
        moveAlongTo(o.p, t, o.r + cfg.player.radius + margin, R, p, _t2);
        moved = true;
      }
    }
    if (!moved) break;
  }
}

function movePlayer(world, pl, dir, dist) {
  const { cfg, R } = world;
  if (!(dist > 0)) return;
  const maxSub = 0.5 * Math.min(cfg.player.radius, world.minObjR);
  const n = Math.max(1, Math.ceil(dist / maxSub));
  const d = dist / n;
  for (let i = 0; i < n; i++) {
    moveAlongTo(pl.p, dir, d, R, pl.p, dir);
    pushOut(world, pl.p);
    if (!tangent(pl.p, dir, dir)) anyTangent(pl.p, dir);
  }
  if (!tangent(pl.p, pl.face, pl.face)) anyTangent(pl.p, pl.face);
}

/** One tick of the local player, mirroring sim.step section 1 for a single player. */
function predictStep(world, pl, c, phase, teamCount, zones = null, fc = false) {
  const cfg = world.cfg;
  const dt = 1 / cfg.tickRate;
  if (phase !== 'play') return;
  const DE = cfg.dashElement;
  if (DE && DE.enabled && pl.zd) {   // 8 Dec dash elements: same order as sim updateZones (buff + frost only; the rest is not movement)
    pl.zb = Math.max(0, (pl.zb || 0) - dt); pl.zd[1] = Math.max(0, pl.zd[1] - dt);
    if (pl.alive && zones) for (const z of zones) {
      if (!inZone(z, pl.p, cfg)) continue;
      if (z.team === pl.team) pl.zb = DE.linger; else if (z.team === 1 && !pl.invuln) pl.zd[1] = DE.linger;
    }
  }
  pl.dashCd = Math.max(0, pl.dashCd - dt);
  pl.jumpCd = Math.max(0, pl.jumpCd - dt);
  if (pl.jumpT > 0) {
    pl.jumpT += dt;
    const dur = cfg.jump ? arcDuration(cfg, pl.jumpK === 1, pl.jumpRel || 0) : 0;   // 9 Dec F1/F2/F3: same arc as sim.step
    if (!cfg.jump || pl.jumpT >= dur - 1e-9) { pl.jumpT = 0; pl.jumpK = 0; pl.jumpRel = 0; }
  }
  if (!pl.alive) { pl.dashT = 0; return; }
  if (c && c.aim) tangent(pl.p, c.aim, pl.face);
  let moveLen = 0;
  if (c && c.move) {
    moveLen = Math.min(1, tangentLen(pl.p, c.move));
    if (moveLen > 1e-6) tangent(pl.p, c.move, _dir); else moveLen = 0;
  }
  if (cfg.jump && cfg.jump.enabled && c && c.jump === true && pl.jumpT <= 0 && pl.jumpCd <= 0) {
    pl.jumpT = dt; pl.jumpK = 0; pl.jumpRel = 0; pl.jumpCd = cfg.jump.cooldown;
  } else if (pl.jumpT > 0 && pl.jumpK !== 1 && !(pl.jumpRel > 0) && c && c.jump !== true && holdOn(cfg)) {
    pl.jumpRel = pl.jumpT;   // 9 Dec F3: released -> lower jump (same rule as sim.step)
  } else if (pl.jumpT > 0 && pl.jumpK === 1 && !(pl.jumpRel > 0) && glideOn(cfg)) {
    if (pl.jumpT >= arcFallStart(cfg, true, 0) - 1e-9 && c && c.jump !== true) pl.jumpRel = pl.jumpT;   // 10 Dec F4 pad glide (same rule as sim.step)
  }
  if (cfg.dash.enabled && c && c.dash === true && pl.dashCd <= 0 && pl.dashT <= 0) {
    const src = moveLen > 0 ? _dir : pl.face;
    pl.dashDir[0] = src[0]; pl.dashDir[1] = src[1]; pl.dashDir[2] = src[2];
    pl.dashT = cfg.dash.duration; pl.dashCd = cfg.dash.cooldown * (DE && DE.enabled && pl.team === 3 && pl.zb > 0 ? DE.dashCdMult : 1);
  }
  const ter = terrainOf(world.view), tsp = ter && !(pl.jumpT > 0) ? ter.speed(pl.p[0], pl.p[1], pl.p[2]) : 1;   // 6 Dec: same as sim.step
  if (pl.dashT > 0) {
    const t = Math.min(dt, pl.dashT);
    if (!tangent(pl.p, pl.dashDir, pl.dashDir)) anyTangent(pl.p, pl.dashDir);
    movePlayer(world, pl, pl.dashDir, cfg.dash.speed * t * tsp);
    pl.dashT = Math.max(0, pl.dashT - dt);
  } else if (moveLen > 0 || (pl.jumpK === 1 && pl.jumpT > 0)) {
    const padJ = pl.jumpK === 1 && pl.jumpT > 0 && cfg.pads;
    const speed = cfg.player.moveSpeed * speedMult(teamCount, cfg, fc) * (padJ ? cfg.pads.speedMult : 1) * elSpeedMult(pl, cfg) * homeMult(world.view, pl.p, pl.team, cfg);
    movePlayer(world, pl, moveLen > 0 ? _dir : pl.face, speed * (moveLen > 0 ? moveLen : 1) * dt * tsp);
  }
  if (cfg.pads && pl.jumpT <= 0 && padUnder(world.view, pl.p)) {   // v7 jump pad (same rule as sim.step)
    pl.jumpT = dt; pl.jumpK = 1; pl.jumpRel = 0; pl.jumpCd = cfg.jump ? cfg.jump.cooldown : 0;
  }
}

// ------------------------------------------------------------------ client

export function createClient(opts = {}) {
  const cfg = opts.cfg || CONFIG;
  const storage = opts.storage !== undefined ? opts.storage : defaultStorage();
  const cb = (name) => (typeof opts[name] === 'function' ? opts[name] : () => {});
  const tickMs = 1000 / cfg.tickRate;
  const decoder = new SnapDecoder(cfg, moveAlongTo);

  let transport = null;
  let token = storage ? storage.getItem(TOKEN_KEY) : null;
  let closedByUser = false;
  let reconnectUntil = 0;
  let pingTimer = null;
  let world = null;
  let seq = 0;
  const pending = [];          // quantized cmds not yet acknowledged by the server
  const hist = new Map();      // seq -> predicted position after that input (for error stats)
  const buf = [];              // snapshot buffer for interpolation
  let clockOffset = null;      // estimate of (local ms - serverTick*tickMs)
  let bwWin = { t: now(), inn: 0, out: 0 };
  let errSum = 0, errN = 0;

  const api = {
    id: null, welcome: null, latest: null, inMatch: false, local: null, objects: null,
    stats: { pingMs: null, kbIn: 0, kbOut: 0, corrections: 0, predErrAvg: 0, predErrMax: 0, snaps: 0, reconnects: 0 },
    connect,
    close() { closedByUser = true; stopPing(); if (transport) transport.close(); },
    dropForTest() { if (transport) transport.close(); },
    sendInput,
    interpolate,
  };

  function connect() {
    closedByUser = false;
    transport = opts.transport ? opts.transport() : createWebSocketTransport({ WebSocketImpl: opts.WebSocketImpl });
    transport.onOpen = () => {
      const hello = { t: 'h', v: PROTOCOL_VERSION, n: opts.name || 'Player' };
      if (token) hello.tok = token;
      if (opts.code) hello.code = String(opts.code);
      if (opts.code && opts.mode) hello.mode = String(opts.mode);   // 10 Dec: 'zero' = Patient Zero (private rooms)
      if (opts.account) hello.acc = String(opts.account);   // account key (6 Dec): your name + ranked points
      transport.send(encodeText(hello));
      startPing();
    };
    transport.onMessage = onMessage;
    transport.onClose = onClose;
    transport.connect(opts.url);
    return api;
  }

  function startPing() {
    stopPing();
    pingTimer = setInterval(() => { if (transport && transport.open) transport.send(encodeText({ t: 'p', c: now() })); }, 1000);
  }
  function stopPing() { if (pingTimer) clearInterval(pingTimer); pingTimer = null; }

  function onClose(info) {
    stopPing();
    const canRetry = !closedByUser && opts.autoReconnect !== false && token && api.inMatch;
    if (canRetry) {
      if (!reconnectUntil) reconnectUntil = now() + (api.welcome?.cfg?.reconnectGrace ?? cfg.lobby.reconnectGrace) * 1000;
      if (now() < reconnectUntil) { setTimeout(() => { if (!closedByUser) { api.stats.reconnects++; connect(); } }, 1000); return; }
    }
    reconnectUntil = 0;
    api.inMatch = false;
    cb('onClose')(info);
  }

  function onMessage(data) {
    const t = now();
    if (typeof data !== 'string') {
      const snap = decoder.decode(data, api.id);
      if (snap) onSnap(snap, t);
      return;
    }
    const m = decodeText(data, 1 << 20);
    if (!m) return;
    switch (m.t) {
      case 'l': cb('onLobby')(m); break;
      case 'w': onWelcome(m); break;
      case 'r': if (api.welcome) api.welcome.ro = m.ro; cb('onRoster')(m.ro); break;
      case 'e':
        api.inMatch = false; token = null;
        if (storage) storage.removeItem(TOKEN_KEY);
        cb('onEnd')(m); break;
      case 'P': {
        const rtt = t - m.c;
        api.stats.pingMs = api.stats.pingMs === null ? rtt : api.stats.pingMs * 0.8 + rtt * 0.2;
        break;
      }
      case 'x': cb('onError')(m); break;
      case 'k': cb('onRank')(m); break;   // ranked result: {d delta, pts, tier, tn tierName, up, win, hk, sr stayed, pl place of start race, rs rescues}
      default: break;
    }
  }

  function onWelcome(m) {
    reconnectUntil = 0;
    api.welcome = m;
    api.id = m.id;
    api.inMatch = true;
    token = m.tok;
    if (storage && token) storage.setItem(TOKEN_KEY, token);
    if (m.ch !== configHash(CONFIG)) console.warn('[net] config hash differs from server: prediction may drift');
    world = makeWorld(m.ob, cfg, m.seed);
    api.objects = world.objects;
    decoder.reset();
    buf.length = 0; pending.length = 0; hist.clear(); clockOffset = null;
    api.local = null; zones.length = 0;
    cb('onWelcome')(m);
  }

  function onSnap(snap, t) {
    api.latest = snap;
    api.stats.snaps++;
    // Server clock estimate: take the lowest-latency sample quickly, drift slowly otherwise.
    const sample = t - snap.tick * tickMs;
    if (clockOffset === null || sample < clockOffset) clockOffset = sample;
    else clockOffset += (sample - clockOffset) * 0.02;
    buf.push({ tick: snap.tick, snap });
    while (buf.length > 40) buf.shift();
    if (snap.obj.length && world) {
      const objs = world.objects;
      for (const [o, hp] of snap.obj) if (objs[o]) objs[o].hp = hp;
      cb('onObjects')(snap.obj, snap);
    }
    trackZones(snap);
    reconcile(snap);
    updateBw(t);
    cb('onSnapshot')(snap, t);
    const onEv = cb('onEvent');
    for (const ev of snap.events) onEv(ev, snap);
  }

  // 8 Dec dash elements: fields known from 'zone' events (for prediction); dropped when the maker changes race or on expiry.
  const zones = [];
  function trackZones(snap) {
    const DE = cfg.dashElement;
    if (!DE || !DE.enabled) return;
    for (const ev of snap.events) {
      if (ev.type === 'zone') {
        for (let i = zones.length - 1; i >= 0; i--) if (zones[i].owner === ev.id) zones.splice(i, 1);
        zones.push({ owner: ev.id, team: ev.team, a: ev.a, b: ev.b, tick: snap.tick });
      } else if ((ev.type === 'converted' && ev.from !== ev.to) || (ev.type === 'abduct' && ev.from !== ev.to)) {
        const id = ev.type === 'converted' ? ev.target : ev.id;
        for (let i = zones.length - 1; i >= 0; i--) if (zones[i].owner === id) zones.splice(i, 1);
      }
    }
    const lifeT = DE.life * cfg.tickRate;
    for (let i = zones.length - 1; i >= 0; i--) if (snap.tick - zones[i].tick >= lifeT) zones.splice(i, 1);
  }
  api.zones = zones;

  function reconcile(snap) {
    const row = snap.players.find((r) => r[0] === api.id);
    if (!row || !world) return;
    const own = snap.own;
    const sl = Math.hypot(row[3], row[4], row[5]) || 1;
    const sp = [row[3] / sl, row[4] / sl, row[5] / sl]; // rows are quantised + rounded: re-normalise
    // Prediction error at the acknowledged input.
    const predicted = hist.get(own.lastSeq);
    if (predicted) {
      const err = geoDist(predicted, sp, cfg.planet.radius);
      errSum += err; errN++;
      api.stats.predErrAvg = errSum / errN;
      if (err > api.stats.predErrMax) api.stats.predErrMax = err;
      if (err > 0.05) { api.stats.corrections++; if (opts.onCorrection) opts.onCorrection(err, snap, row); }
    }
    for (const k of hist.keys()) if (k <= own.lastSeq) hist.delete(k);
    while (pending.length && pending[0].seq <= own.lastSeq) pending.shift();
    const l = api.local || { face: [row[6], row[7], row[8]], dashDir: [0, 0, 0] };
    const pl = {
      p: sp, face: l.face, team: row[1], hp: row[2], alive: !(row[9] & 1),
      dashT: own.dashT, dashCd: own.dashCd, jumpT: own.jumpT, jumpCd: own.jumpCd, jumpK: own.jumpK || 0, jumpRel: own.jumpRel || 0,
      dashDir: own.dashT > 0 ? own.dashDir.slice() : l.dashDir,
      pitch: l.pitch !== undefined ? l.pitch : (row[13] || 0),
      zb: own.zb || 0, zd: [0, own.zd1 || 0, 0, 0, 0], invuln: !!(row[9] & 2),   // v4 dash elements
    };
    if (!pl.alive) pl.face = [row[6], row[7], row[8]];
    const tc = snap.teamCounts[pl.team] || 0;
    for (const c of pending) { predictStep(world, pl, c, snap.phase, tc, zones, !!snap.fc); hist.set(c.seq, pl.p.slice()); }
    pl.h = jumpH(pl.jumpT, cfg, pl.jumpK === 1, pl.jumpRel || 0);
    api.local = pl;
  }

  function sendInput(cmd) {
    if (!transport || !transport.open || !api.inMatch) return -1;
    seq++;
    const full = { seq, move: cmd.move, aim: cmd.aim, pitch: Number.isFinite(cmd.pitch) ? cmd.pitch : 0,
      aimDist: Number.isFinite(cmd.aimDist) ? cmd.aimDist : undefined, fire: !!cmd.fire, dash: !!cmd.dash, jump: !!cmd.jump };
    if (cmd.assist === false) full.assist = false;
    if (cmd.od) full.od = true;   // 10 Dec K1 overdrive (Q)
    if (cmd.perk >= 1 && cmd.perk <= 3) full.perk = cmd.perk;   // 10 Dec K3
    if (cmd.skill) full.skill = true;   // 10 Dec C3 (E)
    // c1: the tick we show the other players at, so the server hit-tests this shot where we saw them
    if (clockOffset !== null) full.vt = Math.max(0, (now() - clockOffset) / tickMs - cfg.net.interpDelay * cfg.tickRate);
    transport.send(encodeInput(full));
    const q = quantizeCmd(full); // exactly what the server will see
    if (api.local && world && api.latest) {
      predictStep(world, api.local, q, api.latest.phase, api.latest.teamCounts[api.local.team] || 0, zones, !!api.latest.fc);
      const pm = cfg.weapon.pitchMax || 0;
      api.local.pitch = Math.max(-pm, Math.min(pm, q.pitch || 0));
      api.local.h = jumpH(api.local.jumpT, cfg, api.local.jumpK === 1, api.local.jumpRel || 0);
      hist.set(seq, api.local.p.slice());
      if (hist.size > 300) hist.delete(hist.keys().next().value);
    }
    pending.push(q);
    if (pending.length > 300) pending.shift();
    updateBw(now());
    return seq;
  }

  function updateBw(t) {
    const dt = t - bwWin.t;
    if (dt >= 1000 && transport) {
      api.stats.kbIn = (transport.bytesIn - bwWin.inn) / dt;   // bytes/ms == KB/s (1000 B)
      api.stats.kbOut = (transport.bytesOut - bwWin.out) / dt;
      bwWin = { t, inn: transport.bytesIn, out: transport.bytesOut };
    }
  }

  /** Interpolated view of the world interpDelay behind the server clock (for OTHER players). */
  function interpolate(nowMs = now()) {
    if (!buf.length || clockOffset === null) return null;
    const renderTick = (nowMs - clockOffset) / tickMs - cfg.net.interpDelay * cfg.tickRate;
    let a = buf[0], b = buf[buf.length - 1];
    if (renderTick >= b.tick) a = b;
    else if (renderTick <= a.tick) b = a;
    else {
      for (let i = buf.length - 1; i > 0; i--) {
        if (buf[i - 1].tick <= renderTick) { a = buf[i - 1]; b = buf[i]; break; }
      }
    }
    const f = b.tick === a.tick ? 1 : (renderTick - a.tick) / (b.tick - a.tick);
    const lerpRows = (ra, rb, posIdx, n) => {
      const byId = new Map(ra.map((r) => [r[0], r]));
      return rb.map((r1) => {
        const r0 = byId.get(r1[0]);
        if (!r0) return r1.slice();
        const out = r1.slice();
        for (const base of posIdx) {
          let x = r0[base] + (r1[base] - r0[base]) * f, y = r0[base + 1] + (r1[base + 1] - r0[base + 1]) * f, z = r0[base + 2] + (r1[base + 2] - r0[base + 2]) * f;
          const l = Math.hypot(x, y, z) || 1;
          out[base] = x / l; out[base + 1] = y / l; out[base + 2] = z / l;
        }
        if (n !== undefined) for (const k of [].concat(n)) out[k] = r0[k] + (r1[k] - r0[k]) * f; // scalars (jump h, pitch, proj h)
        return out;
      });
    };
    const s = b.snap;
    return {
      tick: renderTick, phase: s.phase, winner: s.winner, teamCounts: s.teamCounts,
      players: lerpRows(a.snap.players, s.players, [3, 6], [12, 13]),
      projectiles: lerpRows(a.snap.projectiles, s.projectiles, [2, 5], [8, 9]), // rows [id,team,p,dir,h,vh,hs]
    };
  }

  return api;
}
