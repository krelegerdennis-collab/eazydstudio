// POLDERGEIST world: the server runs every monster, so all players share one polder.
// Camps wake up when a player comes near and sleep when everyone has left; the server moves the
// monsters, picks their targets, hits players, keeps their HP and respawns them. Players send the
// damage they deal ('d'); the server sends snapshots ('s'), hits ('h'), slams ('sl'), shots ('sh') and a boss's moves
// (breath 'cn', fire 'fp', charge 'ru', leap 'lp', gust 'gu', rage 'rg').
// world.json is the game's own map (camps, monster kinds, trees and walls); tools/world-dump.js
// writes it from the game, and its fingerprint (v) must match the game's or the game ignores us.
'use strict';
function aName(n) { return (/^[aeiou]/i.test(n) ? 'an ' : 'a ') + n; }   // 'a Wolf-Man', 'an Outlaw Poacher'
const W = require('./world.json');

const TICK = .1, SNAP = .2, BEAT = 2, WINDUP = .45;
const R = Math.random, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), ri = (a, b) => a + Math.floor(R() * (b - a + 1));
// areas: Millbrook (with its two crypts far to the east) is the top level of world.json, other map tiles are in W.areas.
// Every area has its own camps, obstacles and gathering spots, in its own coordinates.
const MAIN = '0_0', AREAS = { [MAIN]: W, ...(W.areas || {}) };
const hyp = Math.hypot, inTown = (x, z, a) => a === MAIN && hyp(x, z) < 28, inDun = x => x > 500;

// trees, houses and other round blockers in an 8-unit grid per area, like the game
const BG = 8;
for (const [id, A] of Object.entries(AREAS)) {
  A.id = id; A.bgrid = new Map();
  for (const [x, z, r] of A.blockers) {
    for (let cz = Math.floor((z - r) / BG); cz <= Math.floor((z + r) / BG); cz++) for (let cx = Math.floor((x - r) / BG); cx <= Math.floor((x + r) / BG); cx++) {
      const k = cx * 4096 + cz; let l = A.bgrid.get(k); if (!l) A.bgrid.set(k, l = []); l.push({ x, z, r });
    }
  }
}
// crypts: Millbrook has two (x 1000 and 1100); a map tile can have one of its own at x 1000 (areas[a].duns)
const dunOf = (x, A = W) => (x > 1090 && A.duns[1]) || A.duns[0];
const dSolid = (i, j, D) => ((D.map[j] || '')[i] || '#') === '#';
const wallAt = (x, z, A = W) => { if (!inDun(x) || !(A.duns || []).length) return false; const D = dunOf(x, A); return dSolid(Math.floor((x - D.x0) / D.T), Math.floor((z - D.z0) / D.T), D); };
function collide(o, r, A) {
  const cx = Math.floor(o.x / BG), cz = Math.floor(o.z / BG);
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const l = A.bgrid.get((cx + i) * 4096 + cz + j); if (!l) continue;
    for (const b of l) { const dx = o.x - b.x, dz = o.z - b.z, d = hyp(dx, dz), m = b.r + r; if (d < m && d > 1e-4) { o.x = b.x + dx / d * m; o.z = b.z + dz / d * m; } }
  }
  if ((A.duns || []).length && inDun(o.x)) {
    const D = dunOf(o.x, A), T = D.T, ci = Math.floor((o.x - D.x0) / T), cj = Math.floor((o.z - D.z0) / T);
    for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) if (dSolid(i, j, D)) {
      const x0 = D.x0 + i * T, z0 = D.z0 + j * T, nx = clamp(o.x, x0, x0 + T), nz = clamp(o.z, z0, z0 + T), dx = o.x - nx, dz = o.z - nz, d = hyp(dx, dz);
      if (d < r) { if (d > 1e-4) { o.x = nx + dx / d * r; o.z = nz + dz / d * r; } else { const ex = o.x - x0 - T / 2, ez = o.z - z0 - T / 2; if (Math.abs(ex) > Math.abs(ez)) o.x = x0 + T / 2 + Math.sign(ex || 1) * (T / 2 + r); else o.z = z0 + T / 2 + Math.sign(ez || 1) * (T / 2 + r); } }
    }
    return;
  }
  o.x = clamp(o.x, -A.edge, A.edge); o.z = clamp(o.z, -A.edge, A.edge);
}

module.exports = function startWorld(aedes, TOP, opts = {}) {
  const t0 = process.hrtime.bigint(), clock = opts.clock || (() => Number(process.hrtime.bigint() - t0) / 1e9); // opts.clock: the checks drive it with their own
  let now = 0;
  const topicOf = a => a === MAIN ? TOP + 'm' : TOP + 'a/' + a + '/m';
  const pub = (o, a = MAIN) => { o.id = 'srv'; aedes.publish({ cmd: 'publish', topic: topicOf(a), payload: Buffer.from(JSON.stringify(o)), qos: 0, retain: false, dup: false }, () => {}); };

  // ---- players, from their presence messages
  const players = new Map(); // id -> { x, z, l, d, p (party), seen, dmgT, dmgN }
  const pins = new Map();    // id -> { c, lc, lcT, seen }: class and level a player without a server hero is checked as
  const heroes = opts.RU ? require('./hero')({ ...opts, respawn: a => { for (const c of camps) if (c.a === a && !c.active) c.respawn = 0; }, aedes, TOP, players, nodes: Object.fromEntries(Object.values(AREAS).map(A => [A.id, A.nodes || []])), people: Object.fromEntries(Object.values(AREAS).map(A => [A.id, A.npcs || []])) }) : null;
  const duels = opts.RU && heroes ? require('./duel')({ RU: opts.RU, pub, players, heroes, tell: (id, m) => aedes.publish({ cmd: 'publish', topic: TOP + 'u/' + id, payload: Buffer.from(JSON.stringify({ t: 'herr', m })), qos: 0, retain: false, dup: false }, () => {}) }) : null;
  function onPresence(id, raw) {
    let d; try { d = raw.length ? JSON.parse(raw) : { bye: 1 }; } catch (e) { return; }
    if (!d || d.bye) return players.delete(id);
    if (!Number.isFinite(d.x) || !Number.isFinite(d.z) || Math.abs(d.x) > 3000 || Math.abs(d.z) > 3000) return;
    const P = players.get(id) || { dmgT: 0, dmgN: 0 };
    P.x = d.x; P.z = d.z; P.a = typeof d.ar === 'string' && d.ar.length < 8 ? d.ar : MAIN; P.l = Number.isFinite(d.l) ? d.l | 0 : 1;
    // the class and level we check the hits of a player without a server hero with: the class stays, the level rises one step per 30 s at most
    // (kept apart from players, so leaving and coming back does not reset it)
    const Q = pins.get(id) || { c: typeof d.c === 'string' ? d.c.slice(0, 8) : null, lc: P.l, lcT: now }; Q.seen = now; pins.set(id, Q);
    if (P.l < Q.lc) { Q.lc = P.l; Q.lcT = now; } else if (P.l > Q.lc && now - Q.lcT > 30) { Q.lc++; Q.lcT = now; } P.d = !!d.d; P.p = typeof d.p === 'string' && d.p.length < 20 ? d.p : null; P.seen = now; players.set(id, P); if (duels) duels.onPresence(id);
  }
  const canSee = P => !P.d && now - P.seen < 3 && !inTown(P.x, P.z, P.a);
  function nearestPlayer(x, z, max, a) {
    let best = null, bd = max;
    for (const [id, P] of players) { if (P.a !== a || !canSee(P)) continue; const d = hyp(P.x - x, P.z - z); if (d < bd) { bd = d; best = { id, x: P.x, z: P.z, lv: P.l }; } }
    return best;
  }
  const seen = e => { const o = []; for (const P of players.values()) if (P.a === e.camp.a && canSee(P)) o.push(hyp(P.x - e.x, P.z - e.z)); return o; };
  function playerById(id, a) { const P = id && players.get(id); return P && P.a === a && canSee(P) ? { id, x: P.x, z: P.z, lv: P.l } : null; }

  // ---- camps and monsters, same rules as the game
  const camps = [];
  for (const A of Object.values(AREAS)) A.list = A.camps.map((c, i) => { const C = { ...c, i, a: A.id, A, active: false, respawn: 0, members: [], clearAt: 0 }; camps.push(C); return C; });
  function spawn(kind, x, z, lv, camp, rising) {
    const K = W.kinds[kind], hp = opts.RU.monHp(K.hp, kind, K.boss, !!(camp && camp.boss), lv), dm = 1 + (lv - 1) * .16;
    return { kind, x, z, lv, camp, hx: x, hz: z, state: 'idle', wx: x, wz: z, wt: 0, hp, maxHp: hp, dmg: K.dmg.map(v => Math.round(v * dm)),
      xp: Math.round(K.xp * (1 + (lv - 1) * .4)), hits: new Map(), hk: new Map(), speed: K.speed, r: K.r, aggroR: K.aggro, cd: 0, slamCd: now + 2, rise: rising ? 0 : 1, dead: false, name: K.name, face: 0, atkT: -9, big: K.big, boss: !!(K.boss && camp && camp.boss), ranged: K.ranged, passive: !!K.passive, flee: !!K.flee,
      ghost: kind === 'ghost' || kind === 'witte' || !!W.kinds[kind].drift, elite: -1, tg: null, sums: 0 };
  }
  function makeElite(e, k) { if (e.elite >= 0 || e.boss || W.kinds[e.kind].boss) return; e.elite = k; e.maxHp = e.hp = Math.round(e.maxHp * 3); e.dmg = e.dmg.map(v => Math.round(v * 1.5)); e.xp *= 4; }
  function activate(c, rising) {
    c.active = true; c.clearAt = 0;
    c.members = c.kinds.map((k, i) => { const a = i / c.kinds.length * 6.28 + c.x, rr = c.kinds.length > 1 ? 2.5 : 0; return spawn(k, c.x + Math.cos(a) * rr, c.z + Math.sin(a) * rr, c.lv, c, rising); });
    if (!c.boss && c.lv >= 4 && R() < .14) makeElite(c.members[0], Math.floor(R() * W.eliteN));
  }
  function aggro(e) {
    if (e.dead || e.state === 'return') return;
    if (e.passive) { e.fleeT = now + 3; return; } // the White Hart never fights back: it bolts
    e.state = 'chase';
    for (const o of e.camp.members) if (!o.dead && !o.passive && o.state === 'idle' && hyp(o.x - e.x, o.z - e.z) < 12) o.state = 'chase';
  }
  function summon(k) {
    const sk = W.kinds[k.kind].summon || 'ghost';
    for (let i = 0; i < 3 && k.camp.members.length < 12; i++) {
      const a = R() * 6.28; let x = k.x + Math.cos(a) * 5, z = k.z + Math.sin(a) * 5; if (wallAt(x, z, k.camp.A)) { x = k.x; z = k.z + 3; }
      const g = spawn(sk, x, z, k.lv - (sk === 'ghost' ? 2 : 1), k.camp, true); g.state = 'chase'; g.tg = k.tg; k.camp.members.push(g);
    }
  }
  // healing takes back unchecked damage first, so it never counts against a later fight
  function healLoose(e, h0) { if (e.loose > 0 && e.hp > h0) e.loose = Math.max(0, e.loose - (e.hp - h0)); }
  function kill(e) {
    e.dead = true; const c = e.camp; if (c.members.every(m => m.dead)) c.clearAt = now + 1; // the dead stay in the snapshots for a second
    if (!heroes || (e.loose || 0) > e.maxHp * .5) return; // mostly killed by damage we could not check: no loot or XP for anyone
    // who earned it: everyone who hit it in the last 20 s, and their party members close by
    const ids = new Set(), near = P => P && P.a === c.a && hyp(P.x - e.x, P.z - e.z) < 40;
    for (const [id, t] of e.hits) if (now - t < 20) ids.add(id);
    for (const [id, P] of players) if (!ids.has(id) && P.p && near(P) && [...ids].some(q => { const Q = players.get(q); return Q && Q.p === P.p && near(Q); })) ids.add(id);
    heroes.onKill(ids, { c: c.i, a: c.a, j: c.members.indexOf(e), kind: e.kind, lv: e.lv, xp: e.xp, elite: e.elite >= 0, boss: e.boss, big: e.big, name: e.name, x: e.x, z: e.z });
  }
  // a boss's cone (the same as the game's bossCone): it stops, marks the ground ahead; each player checks whether they stood in it
  function cone(e) {
    const C = W.kinds[e.kind].cone; e.coneT = now + C.every * opts.RU.bossCdK(W.kinds[e.kind], e); e.atkT = now + C.wind + .3;
    pub({ t: 'cn', lv: e.lv, x: +e.x.toFixed(1), z: +e.z.toFixed(1), a: +e.face.toFixed(3), h: +(C.deg / 2 * Math.PI / 180).toFixed(3), r: C.r, w: C.wind, d: C.dmg ? Math.round(ri(e.dmg[0], e.dmg[1]) * C.dmg) : 0, sl: C.slow || 0, c: C.col, s: e.name }, e.camp.a);
    return 0;
  }
  // a boss's fire on the ground (the same as the game's bossFire): marks under the heroes near it and around it; each player checks whether they stand in one
  function fire(e) {
    const F = W.kinds[e.kind].fire; e.fireT = now + F.every * opts.RU.bossCdK(W.kinds[e.kind], e); e.atkT = now + F.wind + .3;
    const pts = []; for (const P of players.values()) if (pts.length < F.n && P.a === e.camp.a && canSee(P) && hyp(P.x - e.x, P.z - e.z) < 22) pts.push([P.x, P.z]);
    while (pts.length < F.n) { const a = R() * 6.283, r = 3 + R() * 7; pts.push([e.x + Math.cos(a) * r, e.z + Math.sin(a) * r]); }
    pub({ t: 'fp', lv: e.lv, x: +e.x.toFixed(1), z: +e.z.toFixed(1), p: pts.map(([x, z]) => [+x.toFixed(1), +z.toFixed(1)]), r: F.r, w: F.wind, u: F.dur, d: Math.max(1, Math.round(ri(e.dmg[0], e.dmg[1]) * F.dmg)), c: F.col, s: e.name }, e.camp.a);
    return 0;
  }
  // a boss's own moves (rules.js bossMove; the same as the game's bossRush, bossLeap, bossGust, bossRoar): each marks the ground first,
  // each player checks whether it was hit. While one is under way (e.act) the boss does nothing else; then no other new move for BOSS_GAP s.
  const f1 = v => +v.toFixed(1);
  function rush(e, K) {
    const RU = opts.RU, C = K.rush, a = e.face, len = RU.rushLen(e.hx, e.hz, e.x, e.z, a, C.len);
    if (len < 8) { e.rushT = now + 1; return 0; } // too close to the end of its leash: try again soon
    const x1 = e.x + Math.sin(a) * len, z1 = e.z + Math.cos(a) * len;
    e.act = { k: 'rush', t0: now, wd: C.wind, u: C.run, x: e.x, z: e.z, x1, z1, end: now + C.wind + C.run };
    e.rushT = now + C.every * RU.bossCdK(K, e); e.newT = e.act.end + RU.BOSS_GAP;
    pub({ t: 'ru', lv: e.lv, x: f1(e.x), z: f1(e.z), a: +a.toFixed(3), l: f1(len), w: C.w, wd: C.wind, u: C.run, d: Math.round(ri(e.dmg[0], e.dmg[1]) * C.dmg), p: C.push, c: C.col, s: e.name }, e.camp.a);
    return 0;
  }
  function leap(e, K, T) {
    const RU = opts.RU, C = K.leap, [x1, z1] = RU.leashPt(e.hx, e.hz, T.x, T.z); // the spot is fixed when the mark appears
    e.act = { k: 'leap', t0: now, wd: C.wind, x: e.x, z: e.z, x1, z1, end: now + C.wind + .4 }; if (hyp(x1 - e.x, z1 - e.z) > .5) e.face = Math.atan2(x1 - e.x, z1 - e.z);
    e.leapT = now + C.every * RU.bossCdK(K, e); e.newT = e.act.end + RU.BOSS_GAP;
    pub({ t: 'lp', lv: e.lv, x: f1(e.x), z: f1(e.z), x1: f1(x1), z1: f1(z1), r: C.r, wd: C.wind, d: Math.round(ri(e.dmg[0], e.dmg[1]) * C.dmg), sl: C.slow, k: C.slowK, c: C.col, s: e.name }, e.camp.a);
    return 0;
  }
  function gust(e, K) {
    const RU = opts.RU, C = K.gust; e.act = { k: 'gust', t0: now, end: now + C.wind + .3 };
    e.gustT = now + C.every * RU.bossCdK(K, e); e.newT = e.act.end + RU.BOSS_GAP;
    pub({ t: 'gu', x: f1(e.x), z: f1(e.z), r: C.max, p: C.pull, wd: C.wind, c: C.col, s: e.name }, e.camp.a);
    return 0;
  }
  function roar(e, K) {
    e.rage = true; e.speed = K.rage.speed; e.act = { k: 'roar', t0: now, end: now + K.rage.roar };
    pub({ t: 'rg', x: f1(e.x), z: f1(e.z), u: K.rage.roar, s: e.name }, e.camp.a);
    return 0;
  }
  function actStep(e) {
    const A = e.act; if (now >= A.end) { e.act = null; return; }
    if (A.k === 'rush' || A.k === 'leap') { const [x, z] = opts.RU.bossActPos(A, now); e.x = x; e.z = z; }
  }
  function attack(e, d, T) {
    const k = Math.max(1, e.r / 1.5), reach = (e.boss ? 5 : 3.4) * k, src = e.boss ? e.name : aName(e.name); // k: a very big beast slams from further and wider (the same as the game)
    if (e.big && d < reach && now > e.slamCd) {
      e.slamCd = now + (e.boss ? 3.2 : 4.5) * opts.RU.bossCdK(W.kinds[e.kind], e); e.atkT = now + 1.1;
      pub({ t: 'sl', lv: e.lv, x: +e.x.toFixed(1), z: +e.z.toFixed(1), r: +((e.boss ? 4.6 : 3.2) * k).toFixed(1), d: ri(e.dmg[0], e.dmg[1]), s: src, k: e.boss ? 1 : 0 }, e.camp.a);
      return 0;
    }
    if (d > 1.2 + e.r && now > e.atkT) return e.speed;
    if (d <= 1.3 + e.r && now > e.cd && !e.big) {
      // the wind-up (WINDUP s, the same as the game): players see it coming; a heavy blow (ix) breaks it
      e.cd = now + 1.3; e.atkT = now + WINDUP + .05; pub({ t: 'wu', c: e.camp.i, j: e.camp.members.indexOf(e) }, e.camp.a);
      e.wuTimer = setTimeout(() => { e.wuTimer = null; if (e.dead) return; const P = playerById(T.id, e.camp.a); if (P && hyp(P.x - e.x, P.z - e.z) < 2.4 + e.r) pub({ t: 'h', to: T.id, lv: e.lv, d: ri(e.dmg[0], e.dmg[1]), s: src }, e.camp.a); }, WINDUP * 1000);
    }
    return 0;
  }
  // a shy beast: grazes near home, bolts from whoever comes close (or hits it), turns back toward home when it strays (same as the game)
  function fleeStep(e, T, hd) {
    if (T) { e.fleeT = Math.max(e.fleeT || 0, now + 1.5); e.fx = T.x; e.fz = T.z; }
    if (now < (e.fleeT || 0) && e.fx !== undefined) {
      let ax = e.x - e.fx, az = e.z - e.fz; const ad = hyp(ax, az) || 1; ax /= ad; az /= ad;
      if (hd > 16) { const k = Math.min(1, (hd - 16) / 9), hx = (e.hx - e.x) / hd, hz = (e.hz - e.z) / hd; ax += (hx - ax) * k; az += (hz - az) * k; const l = hyp(ax, az) || 1; ax /= l; az /= l; }
      e.face = Math.atan2(ax, az); return [e.speed, ax, az];
    }
    if (now > e.wt) { e.wt = now + 4 + R() * 6; const a = R() * 6.28, r = R() * 9; e.wx = e.hx + Math.cos(a) * r; e.wz = e.hz + Math.sin(a) * r; }
    const wx = e.wx - e.x, wz = e.wz - e.z, wd = hyp(wx, wz);
    if (wd > .3) { e.face = Math.atan2(wx, wz); return [e.speed * .2, wx / wd, wz / wd]; }
    return [0, 0, 0];
  }
  function step(dt) {
    // camps wake up near players and sleep when everyone has gone
    for (const c of camps) {
      let d = 1e9; for (const P of players.values()) if (P.a === c.a && now - P.seen < 9) d = Math.min(d, hyp(c.x - P.x, c.z - P.z));
      if (c.active && c.clearAt && now > c.clearAt) { c.active = false; c.members = []; c.respawn = now + (c.boss ? 150 : 90); continue; }
      if (!c.active && d < 58 && now > c.respawn) activate(c, c.respawn > 0 && d < 34);
      else if (c.active && !c.clearAt && d > 78 && c.members.every(e => e.state !== 'chase')) { c.active = false; c.members = []; pub({ t: 'rel', c: c.i }, c.a); }
    }
    const live = [];
    for (const c of camps) if (c.active) for (const e of c.members) if (!e.dead) live.push(e);
    for (const e of live) {
      if (e.rise < 1) e.rise = Math.min(1, e.rise + dt * .5);
      const hd = hyp(e.hx - e.x, e.hz - e.z);
      let spd = 0, tx = 0, tz = 0;
      if (e.act) actStep(e); // a boss's move under way: nothing else until it ends
      else if (e.flee) [spd, tx, tz] = fleeStep(e, e.rise >= 1 ? nearestPlayer(e.x, e.z, e.aggroR, e.camp.a) : null, hd);
      else if (e.state === 'idle') {
        const T0 = e.rise >= 1 ? nearestPlayer(e.x, e.z, e.aggroR, e.camp.a) : null;
        if (T0 && (T0.lv - e.lv < 6 || hyp(T0.x - e.x, T0.z - e.z) < e.aggroR * .5)) { e.tg = T0.id; aggro(e); }
        else {
          if (now > e.wt) { e.wt = now + 3 + R() * 5; const a = R() * 6.28, r = R() * (e.boss ? 2 : 4); e.wx = e.hx + Math.cos(a) * r; e.wz = e.hz + Math.sin(a) * r; }
          const wx = e.wx - e.x, wz = e.wz - e.z, wd = hyp(wx, wz);
          if (wd > .3) { spd = e.speed * .35; tx = wx / wd; tz = wz / wd; e.face = Math.atan2(wx, wz); }
        }
      }
      if (e.state === 'chase' && !e.act) {
        let T = playerById(e.tg, e.camp.a); if (!T) { T = nearestPlayer(e.x, e.z, 22, e.camp.a); if (T) e.tg = T.id; }
        const leash = e.kind === 'king' ? !T || hyp(T.x - W.arena.x, T.z - W.arena.z) > W.arena.r + 9 : hd > 28;
        if (!T || leash) { e.state = 'return'; e.tg = null; }
        else if (e.rise >= 1) {
          const dx = T.x - e.x, dz = T.z - e.z, d = hyp(dx, dz) || 1; e.face = Math.atan2(dx, dz); tx = dx / d; tz = dz / d; let mv;
          if (e.ranged) {
            spd = d < 5 ? -e.speed * .8 : d > 9 ? e.speed : 0;
            if (d < 13 && now > e.cd) { e.cd = now + 2.4; e.atkT = now + .3; pub({ t: 'sh', lv: e.lv, x: +(e.x + tx * .6).toFixed(1), z: +(e.z + tz * .6).toFixed(1), vx: +(tx * 7).toFixed(2), vz: +(tz * 7).toFixed(2), d: ri(e.dmg[0], e.dmg[1]), s: aName(e.name) }, e.camp.a); }
          } else if (e.boss && opts.RU.bossRage(W.kinds[e.kind], e)) spd = roar(e, W.kinds[e.kind]);
          else if (e.boss && now > e.atkT && (mv = opts.RU.bossMove(W.kinds[e.kind], e, now, d, seen(e)))) spd = mv === 'leap' ? leap(e, W.kinds[e.kind], T) : mv === 'rush' ? rush(e, W.kinds[e.kind]) : gust(e, W.kinds[e.kind]);
          else if (W.kinds[e.kind].fire && e.boss && now > e.atkT && now > (e.fireT ??= now + W.kinds[e.kind].fire.every * .4)) spd = fire(e);
          else if (W.kinds[e.kind].cone && e.boss && now > e.atkT && now > (e.coneT ??= now + W.kinds[e.kind].cone.every * .6)) spd = cone(e);
          else spd = attack(e, d, T);
        }
      }
      if (e.state === 'return' && !e.act) {
        const rx = e.hx - e.x, rz = e.hz - e.z;
        if (hd < .6) { e.state = 'idle'; e.hp = e.maxHp; e.loose = 0; e.rage = false; e.speed = W.kinds[e.kind].speed; e.leapT = e.rushT = e.gustT = e.coneT = e.fireT = undefined; } // home and whole again: calm, and its moves wait anew
        else { spd = e.speed * 1.5; tx = rx / hd; tz = rz / hd; e.face = Math.atan2(rx, rz); const h0 = e.hp; e.hp = Math.min(e.maxHp, e.hp + e.maxHp * dt * .2); healLoose(e, h0); }
      }
      if (spd) { e.x += tx * spd * dt; e.z += tz * spd * dt; }
      if (!e.ghost) collide(e, e.r, e.camp.A);
      const er = hyp(e.x, e.z); if (er < 30 && e.camp.a === MAIN) { e.x *= 30 / er; e.z *= 30 / er; } // never into the village
    }
    for (const e of live) for (const o of live) if (o !== e && o.camp.a === e.camp.a) { const ox = e.x - o.x, oz = e.z - o.z, od = hyp(ox, oz), m = e.r + o.r; if (od < m && od > 1e-4) { e.x += ox / od * (m - od) * .5; e.z += oz / od * (m - od) * .5; } }
  }
  const r1 = v => Math.round(v * 10) / 10;
  function snapshot() {
    const cs = {};
    for (const c of camps) {
      if (!c.active || !c.members.length) continue;
      let near = false; for (const P of players.values()) if (P.a === c.a && now - P.seen < 9 && hyp(P.x - c.x, P.z - c.z) < 85) { near = true; break; }
      if (!near) continue;
      (cs[c.a] ||= []).push([c.i, c.members.map(e => {
        const ak = e.atkT > now - .35 && e.atkT < now + 1.2 ? clamp(1 - (e.atkT - now) / (e.big ? 1.1 : .3), 0, 1) : 0;
        return [r1(e.x), r1(e.z), Math.max(0, Math.round(e.hp)), e.state === 'chase' ? 1 : e.state === 'return' ? 2 : 0, r1(e.face), r1(ak), e.dead ? 1 : 0, e.kind, e.elite, e.rise < 1 ? 1 : 0, e.lv];
      })]);
    }
    for (const a in cs) pub({ t: 's', cs: cs[a] }, a);
  }

  // ---- damage from players: checked, then applied
  function onDamage(id, o, a) {
    const P = players.get(id), c = P && P.a === a && AREAS[a] && AREAS[a].list[o.c], e = c && c.active && Number.isInteger(o.j) && c.members[o.j];
    const RU = opts.RU, H = RU && typeof o.k === 'string' && Object.hasOwn(RU.HIT, o.k) && RU.HIT[o.k];
    if (!P || !e || e.dead || !H || !Number.isFinite(o.d) || o.d <= 0 || hyp(P.x - e.x, P.z - e.z) > H.r + 6 + Math.max(0, e.r - 1.5)) return; // a little slack: the position we know lags behind (and a very big beast is hit at its edge)
    const own = heroes && heroes.heroOf(id), Q = pins.get(id), h = own || RU.looseHero(Q && Q.c, Math.max(1, Math.min(RU.MAXLV, Q ? Q.lc | 0 : 1)));
    if (!RU.hitAllowed(h, o.k)) return; // not this hero's class, or not its item
    // each kind of hit lands on one monster at most n times a second, and never harder than the hero's gear, level and talents allow
    const hk = id + ':' + o.k, N = e.hk.get(hk); if (N && now - N.t < 1) { if (++N.n > H.n) return; } else e.hk.set(hk, { t: now, n: 1 });
    if (now - P.dmgT > 1) { P.dmgT = now; P.dmgN = 0; } if (++P.dmgN > 80) return; // all hits of one player, on all monsters (area attacks on a group)
    const d = Math.min(o.d, RU.hitMax(h, o.k, Date.now() / 1000, e.lv), e.boss ? RU.bossHitCap(e.maxHp) : Infinity); // a monster far above the hero takes less (the level gap); a boss at most BOSS_HIT of its life
    if (!(d > 0)) return; // never NaN or nothing
    if (!own) e.loose = (e.loose || 0) + d; // damage we could not check against a hero: decided now, and it stays unchecked
    e.hp -= d; e.hits.set(id, now); if (!e.tg || e.state === 'idle') e.tg = id; aggro(e); if (e.passive) { e.fx = P.x; e.fz = P.z; }
    // a heavy blow (the Man-at-Arms' Smash, Marsh Fire) breaks a wind-up
    if (o.ix === 1 && e.wuTimer && (o.k === 'melee' && h.cls === 'turf' || o.k === 'nova') && d >= 5) { clearTimeout(e.wuTimer); e.wuTimer = null; e.atkT = now - .4; pub({ t: 'ix', c: c.i, j: o.j }, a); }
    if (W.kinds[e.kind].summon && e.hp > 0) for (const th of [.66, .33]) if (e.hp / e.maxHp < th && !(e.sums & (th > .5 ? 1 : 2))) { e.sums |= th > .5 ? 1 : 2; summon(e); }
    if (e.hp <= 0) kill(e);
  }

  aedes.on('publish', (packet, client) => {
    if (!client) return;
    const t = packet.topic;
    if (t.startsWith(TOP + 'p/')) onPresence(t.slice(TOP.length + 2), packet.payload.toString());
    else if (t === TOP + 'm' || t.startsWith(TOP + 'a/')) { const a = t === TOP + 'm' ? MAIN : t.slice(TOP.length + 2, -2); if (!AREAS[a] || topicOf(a) !== t) return; let o; try { o = JSON.parse(packet.payload); } catch (e) { return; } if (o && o.t === 'd') onDamage(o.id, o, a); else if (o && duels && ['dq', 'da', 'dn', 'pd', 'dx'].includes(o.t)) duels.onMsg(o.id, o, a); }
    else if (t === TOP + 'srv' && heroes) {
      let o; try { o = JSON.parse(packet.payload); } catch (e) { return; } if (!o || typeof o.id !== 'string') return;
      if (o.t === 'hello') heroes.hello(o.id, o, String((client.req && client.req.headers && client.req.headers['fly-client-ip']) || (client.req && client.req.socket && client.req.socket.remoteAddress) || '?'));
      else if (o.t === 'act') heroes.act(o.id, o);
    }
  });
  aedes.on('clientDisconnect', client => { if (client && client.id && client.id.startsWith('pg_')) { const id = client.id.slice(3); players.delete(id); if (duels) duels.drop(id); if (heroes) heroes.bye(id); } });

  let snapT = 0, beatT = 0;
  const tick = () => {
    const t = clock(), dt = Math.min(.5, t - now); now = t;
    for (const [id, P] of players) if (now - P.seen > 12) players.delete(id);
    for (const [id, Q] of pins) if (now - Q.seen > 600) pins.delete(id);
    step(dt); if (duels) duels.tick();
    if ((snapT -= dt) <= 0) { snapT = SNAP; snapshot(); }
    if ((beatT -= dt) <= 0) { beatT = BEAT; for (const A of Object.values(AREAS)) pub({ t: 'w', v: A.v, rv: heroes ? opts.RU.RULES_V : 0 }, A.id); }
  };
  if (!opts.manual) setInterval(tick, TICK * 1000); // opts.manual: the checks call tick() themselves
  return { tick, camps, v: W.v, areas: Object.keys(AREAS).length, rv: opts.RU ? opts.RU.RULES_V : 0, heroes, stats: () => ({ players: players.size, camps: camps.filter(c => c.active).length, monsters: camps.reduce((n, c) => n + c.members.filter(e => !e.dead).length, 0), duels: duels ? duels.count() : 0 }) };
};
