// POLDERGEIST duels: two heroes the server keeps challenge each other. The server keeps a duel HP pool for both,
// checks every hit (kind, class, range, rate, the most that hero can deal) and decides who wins. Your own HP is not
// touched: whoever drops to 1 duel HP loses. Nobody dies, nobody loses anything. Rules in rules.mjs (DUEL, duelHp, duelMax).
//   from a player: dq {to} challenge · da {to} accept a challenge from to · dn {to} "No thanks" to to · pd {to, k, d, c} a hit · dx give up
//   from us:       dI {a, b} a challenges b · ds {a, b, ha, hb, go} it starts (go: seconds of countdown) ·
//                  ph {a, b, d, hp} a hit b for d, b has hp left · de {w, l, why} it ended (w null: a draw, only when time runs out
//                  or both leave; whoever leaves, changes area or walks off loses) · ph.c: the hitter said it was a crit
//   and on the player's own topic, why a challenge did not go out: herr {m}
'use strict';
module.exports = function startDuels({ RU, pub, players, heroes, tell = () => {} }) {
  const D = RU.DUEL, hyp = Math.hypot, clock = () => Date.now() / 1000;
  // a step between two ticks over JUMP m (+ RUN m/s of quiet before a late position, at most 2 s) is more than any skill or
  // run reaches (Leap ~10, Blink 6, at most 8 m/s); GAP_TAU: s over which a share of the gap fades
  const JUMP = 12, RUN = 10, GAP_TAU = 1;
  const quiet = new Map(); // 'a>b' -> until when a may not challenge b (one per ASK s; NO s after b said no)
  const asks = new Map();  // challenger id -> { to, t }
  const duels = new Map(); // player id -> duel (both ids point at the same one)
  const heroOf = id => heroes && heroes.heroOf(id);
  const seen = new Map(); // id -> wall clock of the last presence we know of (players.seen is the world's own clock)
  const near = (P, Q) => P && Q && P.a === Q.a && hyp(P.x - Q.x, P.z - Q.z);
  // can these two start a duel right now (both heroes kept by the server, both here, close, levels close, neither busy): null if so, else why not
  function whyNot(a, b) {
    const A = players.get(a), B = players.get(b), ha = heroOf(a), hb = heroOf(b);
    if (!A || !B || a === b || !seen.has(a) || !seen.has(b) || clock() - seen.get(a) > 4 || clock() - seen.get(b) > 4) return 'They are not here.';
    if (!ha || !hb) return 'Duels need both heroes kept by the realm.';
    const d = near(A, B); if (d === false || d > D.R) return 'Walk closer to challenge them.';
    if (Math.abs(ha.lvl - hb.lvl) > D.LV) return `Too far apart in level to duel (${D.LV} at most).`;
    if (duels.has(a) || duels.has(b)) return 'One of you is already in a duel.';
    return null;
  }
  function end(U, w, why) {
    if (U.over) return; U.over = true; duels.delete(U.a); duels.delete(U.b);
    pub({ t: 'de', a: U.a, b: U.b, w, l: w ? (w === U.a ? U.b : U.a) : null, why }, U.ar);
  }
  function onMsg(id, o, ar) {
    const t = clock();
    if (o.t === 'dq' && typeof o.to === 'string') { // a challenge: at most one every 3 s, and one to the same hero every ASK s
      const q = asks.get(id); if (q && t - q.t < 3) return;
      const qk = id + '>' + o.to; if ((quiet.get(qk) || 0) > t) return tell(id, 'You challenged them a moment ago: wait a little.');
      const no = whyNot(id, o.to); if (no) return tell(id, no);
      asks.set(id, { to: o.to, t }); quiet.set(qk, t + D.ASK); pub({ t: 'dI', a: id, b: o.to }, ar);
    } else if (o.t === 'dn' && typeof o.to === 'string') { // "No thanks": no new challenge from them for NO s
      const q = asks.get(o.to); if (!q || q.to !== id) return;
      asks.delete(o.to); quiet.set(o.to + '>' + id, t + D.NO); tell(o.to, 'They said no thanks to a duel.');
    } else if (o.t === 'da' && typeof o.to === 'string') { // accepting a challenge from o.to (made in the last 30 s)
      const q = asks.get(o.to); if (!q || q.to !== id || t - q.t > 30) return tell(id, 'That challenge is no longer open.');
      asks.delete(o.to); const no = whyNot(o.to, id); if (no) return tell(id, no);
      const a = o.to, b = id, A = players.get(a), B = players.get(b), U = { a, b, ar, go: t + D.GO, t0: t, last: { [a]: [A.x, A.z], [b]: [B.x, B.z] }, gap: { [a]: 0, [b]: 0 }, ls: { [a]: seen.get(a), [b]: seen.get(b) }, lt: t, hp: { [a]: RU.duelHp(heroOf(a)), [b]: RU.duelHp(heroOf(b)) }, hk: new Map(), dps: { [a]: [], [b]: [] } };
      U.mx = { ...U.hp }; duels.set(a, U); duels.set(b, U);
      pub({ t: 'ds', a, b, ha: U.hp[a], hb: U.hp[b], go: D.GO }, ar);
    } else if (o.t === 'pd' && typeof o.to === 'string') { // a hit in a duel
      const U = duels.get(id), H = typeof o.k === 'string' && Object.hasOwn(RU.HIT, o.k) && RU.HIT[o.k];
      if (!U || U.over || t < U.go || ar !== U.ar || !H || !Number.isFinite(o.d) || o.d <= 0) return;
      const to = id === U.a ? U.b : U.a; if (o.to !== to) return;
      const h = heroOf(id), P = players.get(id), Q = players.get(to), d0 = near(P, Q);
      if (!h || d0 === false || d0 > H.r + 6 || !RU.hitAllowed(h, o.k)) return; // a little slack: the positions we know lag behind
      const N = U.hk.get(id + ':' + o.k); if (N && t - N.t < 1) { if (++N.n > H.n) return; } else U.hk.set(id + ':' + o.k, { t, n: 1 }); // each kind at most n times a second
      // all hits of one hero together: at most duelBudget in any second; a hit over it is cut down to what is left
      const W = U.dps[id] = U.dps[id].filter(x => t - x[0] < 1), used = W.reduce((n, x) => n + x[1], 0);
      const d = Math.min(Math.round(o.d), RU.duelMax(h, o.k, t), RU.duelBudget(h, t) - used); if (!(d > 0)) return;
      W.push([t, d]);
      U.hp[to] = Math.max(1, U.hp[to] - d);
      pub({ t: 'ph', a: id, b: to, d, hp: U.hp[to], c: o.c === 1 ? 1 : 0 }, ar); // c: the hitter's own crit flag, only for the number's colour
      if (U.hp[to] <= 1) end(U, id, 'won');
    } else if (o.t === 'dx') { const U = duels.get(id); if (U) end(U, id === U.a ? U.b : U.a, 'gave up'); }
  }
  function onPresence(id) { seen.set(id, clock()); }
  // every tick: a duel ends when someone leaves, goes to another area or walks far off (they lose), or after T seconds (a draw)
  function tick() {
    const t = clock();
    for (const [id, q] of asks) if (t - q.t > 30) asks.delete(id);
    for (const [k, u] of quiet) if (u < t) quiet.delete(k);
    for (const [id, s] of seen) if (t - s > 30 && !duels.has(id)) seen.delete(id);
    for (const U of new Set(duels.values())) {
      const A = players.get(U.a), B = players.get(U.b), gone = id => !players.get(id) || !heroOf(id) || t - (seen.get(id) || 0) > 6 || players.get(id).a !== U.ar;
      if (gone(U.a) || gone(U.b)) { end(U, gone(U.a) && gone(U.b) ? null : gone(U.a) ? U.b : U.a, 'left'); continue; }
      // walking off. Each tick, what each hero's own move added to the gap (against the other's last position) goes into
      // their share, which fades over GAP_TAU s: a chaser who closes in or moves sideways adds nothing or less than nothing.
      // A step no skill can make (a scroll, a respawn, a forged jump: see JUMP) is walking off at once.
      // Too far apart (DUEL.FAR): the larger share made the gap and loses; within 1 cm it is a draw.
      const [ax, az] = U.last[U.a], [bx, bz] = U.last[U.b], was = hyp(ax - bx, az - bz), f = Math.exp(-(t - U.lt) / GAP_TAU);
      const room = id => JUMP + RUN * Math.min(2, (seen.get(id) || 0) - (U.ls[id] || 0)); // a position after a quiet spell may come from further
      const ja = hyp(A.x - ax, A.z - az) > room(U.a), jb = hyp(B.x - bx, B.z - bz) > room(U.b); U.ls[U.a] = seen.get(U.a); U.ls[U.b] = seen.get(U.b);
      if (ja || jb) { end(U, ja && jb ? null : ja ? U.b : U.a, 'walked off'); continue; }
      U.gap[U.a] = U.gap[U.a] * f + hyp(A.x - bx, A.z - bz) - was; U.gap[U.b] = U.gap[U.b] * f + hyp(B.x - ax, B.z - az) - was;
      U.last[U.a] = [A.x, A.z]; U.last[U.b] = [B.x, B.z]; U.lt = t;
      if (hyp(A.x - B.x, A.z - B.z) > D.FAR) { const ga = U.gap[U.a], gb = U.gap[U.b]; end(U, ga > gb + .01 ? U.b : gb > ga + .01 ? U.a : null, 'walked off'); continue; }
      if (t - U.go > D.T) end(U, null, 'time');
    }
  }
  return { onMsg, onPresence, tick, drop: id => { const U = duels.get(id); if (U) end(U, id === U.a ? U.b : U.a, 'left'); asks.delete(id); seen.delete(id); }, count: () => new Set(duels.values()).size };
};
