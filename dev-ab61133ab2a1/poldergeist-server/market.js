// The Market Board in Millbrook: what heroes offer, and the mailboxes. The rules (rules.mjs MARKET_*) and the checks on a hero
// are in hero.js; this file only keeps the board. A seller is known by a short hash of their secret code (sid), never the code.
// Everything lives in DATA/market.json, written at once after every change; every change also goes in DATA/market.log.
// A market.json that cannot be read is moved aside (market.json.bad-<time>), never overwritten.
'use strict';
const fs = require('fs'), path = require('path');

module.exports = function startMarket({ RU, DATA, onExpire = () => {} }) {
  const F = path.join(DATA, 'market.json'), LOG = path.join(DATA, 'market.log');
  let M = { next: 1, ls: [], mail: {} }, stuck = false;
  if (fs.existsSync(F)) {
    try { const j = JSON.parse(fs.readFileSync(F, 'utf8')); if (!j || !Array.isArray(j.ls) || !j.mail || typeof j.mail !== 'object') throw new Error('not a board');
      // an offer or a mailbox that is not whole is left out; the file as it was is kept aside (market.json.bad-<time>) so nothing is lost for good
      const okIt = it => it && typeof it === 'object' && RU.SLOT_KEYS.includes(it.slot) && typeof it.name === 'string';
      const ls = j.ls.filter(L => L && Number.isInteger(L.id) && typeof L.sid === 'string' && okIt(L.it) && Number.isFinite(L.p) && Number.isFinite(L.t1));
      const mail = Object.create(null); for (const [k, B] of Object.entries(j.mail)) if (B && Number.isFinite(B.g) && Array.isArray(B.its) && B.its.every(okIt)) mail[k] = B;
      if (ls.length !== j.ls.length || Object.keys(mail).length !== Object.keys(j.mail).length) { const bad = F + '.bad-' + Date.now(); fs.copyFileSync(F, bad); console.log('market.json had broken entries, the file as it was is in', bad); }
      M = { next: ls.reduce((a, L) => Math.max(a, L.id + 1), Math.max(1, Number.isInteger(j.next) ? j.next : 1)), ls, mail }; /* no spread: any number of offers */
    } catch (e) { const bad = F + '.bad-' + Date.now(); try { fs.renameSync(F, bad); } catch (e2) { stuck = true; } /* it could not be moved aside: the board stays closed rather than write over it */ console.log('market.json unreadable, moved to', bad, e.message); }
  }
  M.mail = Object.assign(Object.create(null), M.mail);
  const save = () => { if (stuck) throw new Error('market.json could not be moved aside'); const tmp = F + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(M)); fs.renameSync(tmp, F); };
  // a change happens whole or not at all: if the file cannot be written, the board goes back to how it was and the caller sees the error
  const commit = fn => { const was = JSON.stringify(M); try { const r = fn(); save(); return r; } catch (e) { const o = JSON.parse(was); M = { next: o.next, ls: o.ls, mail: Object.assign(Object.create(null), o.mail) }; throw e; } };
  const note = o => { try { fs.appendFileSync(LOG, JSON.stringify({ t: new Date().toISOString(), ...o }) + '\n'); } catch (e) { console.log('market log failed', e.message); } };
  const box = sid => M.mail[sid] || (M.mail[sid] = { g: 0, its: [] });
  const get = k => M.ls.find(L => L.id === k) || null;
  const mine = sid => M.ls.filter(L => L.sid === sid);
  const drop = L => { M.ls = M.ls.filter(x => x !== L); };
  // offers past their time go back to their seller's mailbox
  function tick(now) {
    const old = M.ls.filter(L => L.t1 <= now); if (!old.length) return 0;
    commit(() => { for (const L of old) { drop(L); box(L.sid).its.push(L.it); } });
    for (const L of old) { note({ a: 'expire', k: L.id, s: L.sid, it: L.it, p: L.p }); try { onExpire(L); } catch (e) {} } return old.length;
  }
  function list(sid, name, it, p, now) {
    const L = { id: M.next, sid, n: name, it, p, t0: now, t1: now + RU.MARKET_H * 3600 };
    commit(() => { M.ls.push(L); M.next++; }); note({ a: 'list', k: L.id, s: sid, n: name, it, p, fee: RU.marketFee(p) }); return L;
  }
  // a sale: the item leaves the board, the price less the tax goes to the seller's mailbox
  function sold(L, buyer) {
    const tax = RU.marketTax(L.p); commit(() => { drop(L); box(L.sid).g += L.p - tax; });
    note({ a: 'sold', k: L.id, s: L.sid, b: buyer, it: L.it, p: L.p, tax }); return L.p - tax;
  }
  function back(L) { commit(() => { drop(L); box(L.sid).its.push(L.it); }); note({ a: 'back', k: L.id, s: L.sid, it: L.it, p: L.p }); }
  // pick up the mailbox: all gold, and items while there is room (room = how many free bag slots)
  function collect(sid, room) {
    const B0 = M.mail[sid]; if (!B0) return { g: 0, its: [] };
    const out = { g: B0.g, its: B0.its.slice(0, Math.max(0, room)) }; if (!out.g && !out.its.length) return out; /* nothing to hand out: the file stays as it is */
    commit(() => { const B = M.mail[sid]; B.g = 0; B.its = B.its.slice(out.its.length); if (!B.its.length) delete M.mail[sid]; });
    if (out.g || out.its.length) note({ a: 'mail', s: sid, g: out.g, its: out.its }); return out;
  }
  const peek = sid => { const B = M.mail[sid]; return { g: B ? B.g : 0, n: B ? B.its.length : 0 }; };
  // the level an offer is found by: an item level outside 1..MAXLV counts as the nearest end, so every offer can be found
  const lvOf = it => Math.max(1, Math.min(RU.MAXLV, Math.round(Number(it.ilvl)) || 1));
  // what a hero sees at the board: others' offers that match the search (cheapest first, at most 40), their own offers and mailbox
  function view(sid, f, now) {
    f = f && typeof f === 'object' ? f : {};
    const s = RU.SLOT_KEYS.includes(f.s) ? f.s : '', r = Number.isInteger(f.r) ? f.r : -1, lo = Number.isFinite(f.lo) ? f.lo : 1, hi = Number.isFinite(f.hi) ? f.hi : RU.MAXLV, u = Number.isFinite(f.u) ? f.u : 0;
    const hit = M.ls.filter(L => L.sid !== sid && (!s || L.it.slot === s) && (r < 0 || L.it.rar === r) && lvOf(L.it) >= lo && lvOf(L.it) <= hi && (L.it.up || 0) >= u).sort((a, b) => a.p - b.p || a.id - b.id);
    const show = L => ({ k: L.id, it: L.it, p: L.p, n: L.n, left: Math.max(0, Math.round(L.t1 - now)) });
    return { t: 'mkt', list: hit.slice(0, 40).map(show), more: Math.max(0, hit.length - 40), mine: mine(sid).map(show), mail: peek(sid) };
  }
  return { tick, list, sold, back, collect, peek, view, get, mine, box, all: () => M };
};
