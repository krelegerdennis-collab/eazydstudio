// POLDERGEIST duels: two heroes the server keeps challenge each other. The server keeps a duel HP pool for both,
// checks every hit (kind, class, range, rate, the most that hero can deal) and decides who wins. Your own HP is not
// touched: whoever drops to 1 duel HP loses. Nobody dies, nobody loses anything. Rules in rules.mjs (DUEL, duelHp, duelMax).
//   from a player: dq {to} challenge · da {to} accept a challenge from to · pd {to, k, d} a hit · dx give up
//   from us:       dI {a, b} a challenges b · ds {a, b, ha, hb, go} it starts (go: seconds of countdown) ·
//                  ph {a, b, d, hp} a hit b for d, b has hp left · de {w, l, why} it ended (w null: a draw)
'use strict';
module.exports = function startDuels({ RU, pub, players, heroes }) {
  const D = RU.DUEL, hyp = Math.hypot, clock = () => Date.now() / 1000;
  const asks = new Map();  // challenger id -> { to, t }
  const duels = new Map(); // player id -> duel (both ids point at the same one)
  const heroOf = id => heroes && heroes.heroOf(id);
  const seen = new Map(); // id -> wall clock of the last presence we know of (players.seen is the world's own clock)
  const near = (P, Q) => P && Q && P.a === Q.a && hyp(P.x - Q.x, P.z - Q.z);
  // can these two start a duel right now (both heroes kept by the server, both here, close, levels close, neither busy)
  function canDuel(a, b) {
    const A = players.get(a), B = players.get(b), ha = heroOf(a), hb = heroOf(b);
    if (!A || !B || a === b || !ha || !hb || !seen.has(a) || !seen.has(b) || clock() - seen.get(a) > 4 || clock() - seen.get(b) > 4) return false;
    const d = near(A, B); if (d === false || d > D.R) return false;
    return Math.abs(ha.lvl - hb.lvl) <= D.LV && !duels.has(a) && !duels.has(b);
  }
  function end(U, w, why) {
    if (U.over) return; U.over = true; duels.delete(U.a); duels.delete(U.b);
    pub({ t: 'de', a: U.a, b: U.b, w, l: w ? (w === U.a ? U.b : U.a) : null, why }, U.ar);
  }
  function onMsg(id, o, ar) {
    const t = clock();
    if (o.t === 'dq' && typeof o.to === 'string') { // a challenge: at most one every 3 s
      const q = asks.get(id); if (q && t - q.t < 3) return;
      if (!canDuel(id, o.to)) return;
      asks.set(id, { to: o.to, t }); pub({ t: 'dI', a: id, b: o.to }, ar);
    } else if (o.t === 'da' && typeof o.to === 'string') { // accepting a challenge from o.to (made in the last 30 s)
      const q = asks.get(o.to); if (!q || q.to !== id || t - q.t > 30) return;
      asks.delete(o.to); if (!canDuel(o.to, id)) return;
      const a = o.to, b = id, U = { a, b, ar, go: t + D.GO, t0: t, hp: { [a]: RU.duelHp(heroOf(a)), [b]: RU.duelHp(heroOf(b)) }, hk: new Map() };
      U.mx = { ...U.hp }; duels.set(a, U); duels.set(b, U);
      pub({ t: 'ds', a, b, ha: U.hp[a], hb: U.hp[b], go: D.GO }, ar);
    } else if (o.t === 'pd' && typeof o.to === 'string') { // a hit in a duel
      const U = duels.get(id), H = typeof o.k === 'string' && Object.hasOwn(RU.HIT, o.k) && RU.HIT[o.k];
      if (!U || U.over || t < U.go || ar !== U.ar || !H || !Number.isFinite(o.d) || o.d <= 0) return;
      const to = id === U.a ? U.b : U.a; if (o.to !== to) return;
      const h = heroOf(id), P = players.get(id), Q = players.get(to), d0 = near(P, Q);
      if (!h || d0 === false || d0 > H.r + 6 || !RU.hitAllowed(h, o.k)) return; // a little slack: the positions we know lag behind
      const N = U.hk.get(id + ':' + o.k); if (N && t - N.t < 1) { if (++N.n > H.n) return; } else U.hk.set(id + ':' + o.k, { t, n: 1 }); // each kind at most n times a second
      const d = Math.min(Math.round(o.d), RU.duelMax(h, o.k, t)); if (!(d > 0)) return;
      U.hp[to] = Math.max(1, U.hp[to] - d);
      pub({ t: 'ph', a: id, b: to, d, hp: U.hp[to] }, ar);
      if (U.hp[to] <= 1) end(U, id, 'won');
    } else if (o.t === 'dx') { const U = duels.get(id); if (U) end(U, id === U.a ? U.b : U.a, 'gave up'); }
  }
  function onPresence(id) { seen.set(id, clock()); }
  // every tick: a duel ends when someone leaves, goes to another area or walks far off, or after T seconds (a draw)
  function tick() {
    const t = clock();
    for (const [id, q] of asks) if (t - q.t > 30) asks.delete(id);
    for (const [id, s] of seen) if (t - s > 30 && !duels.has(id)) seen.delete(id);
    for (const U of new Set(duels.values())) {
      const A = players.get(U.a), B = players.get(U.b), gone = id => !players.get(id) || !heroOf(id) || t - (seen.get(id) || 0) > 6 || players.get(id).a !== U.ar;
      if (gone(U.a) || gone(U.b)) { end(U, gone(U.a) && gone(U.b) ? null : gone(U.a) ? U.b : U.a, 'left'); continue; }
      if (hyp(A.x - B.x, A.z - B.z) > D.FAR) { end(U, null, 'apart'); continue; }
      if (t - U.go > D.T) end(U, null, 'time');
    }
  }
  return { onMsg, onPresence, tick, drop: id => { const U = duels.get(id); if (U) end(U, id === U.a ? U.b : U.a, 'left'); asks.delete(id); seen.delete(id); }, count: () => new Set(duels.values()).size };
};
