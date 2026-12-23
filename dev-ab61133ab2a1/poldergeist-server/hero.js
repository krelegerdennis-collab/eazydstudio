// POLDERGEIST heroes: the server keeps every online hero (level, XP, gold, bag, gear, chest, potions,
// talents, quests) and is the only one who changes them. The game asks ('act'), the server checks the
// rules (rules.mjs, the same file the game uses) and sends back the hero. Loot is rolled here, per player.
// Heroes live in DATA/saves/<secret code>.json, the same files as the old cloud saves, marked srv: 1.
'use strict';
const fs = require('fs'), path = require('path');

module.exports = function startHeroes({ RU, aedes, TOP, DATA, players, allowNew, importUntil, nodes = [], people = {}, devKeys = new Set(), respawn = () => {} }) {
  const R = Math.random, hyp = Math.hypot;
  const send = (id, o) => aedes.publish({ cmd: 'publish', topic: TOP + 'u/' + id, payload: Buffer.from(JSON.stringify(o)), qos: 0, retain: false, dup: false }, () => {});
  const heroes = new Map();   // code -> { h, code, dirty, ids: Set, drops: Map, stock, stockLvl, stockT }
  const sessions = new Map(); // player id -> hero record
  const MK = require('./market')({ RU, DATA, onExpire: L => { for (const [pid, S] of sessions) if (tag(S.code) === L.sid) send(pid, { t: 'mkn', m: `${L.it.name} was not sold in time: it waits in your mail at the Market Board` }); } }); // the Market Board: offers and mailboxes (DATA/market.json)
  setInterval(() => { try { MK.tick(clock()); } catch (e) { console.log('market tick failed', e.message); } }, 60000).unref(); /* offers past their time go back to the mailbox */
  const fileOf = code => path.join(DATA, 'saves', code + '.json');
  const okCode = c => /^[a-z0-9]{16,40}$/.test(c || '');
  const clock = () => Date.now() / 1000;

  // ---- checking what a game sends us (old saves, imports)
  const cleanName = t => String(t || '').replace(/[^A-Za-z0-9 '\-À-ſ]/g, '').trim().slice(0, 14);
  const CLS = Object.keys(RU.CLASS_START), KINDS = ['drowned', 'ghost', 'witte', 'veenlijk', 'giant', 'turfgraver', 'nekker', 'klok', 'king', 'poacher', 'hart', 'barrowking', 'basiliskqueen', 'wyvernlord', 'wyrmling', 'fenwyvern', 'cultist', 'flamecaller'];
  const int = (v, lo, hi, d = lo) => Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : d;
  function cleanItem(it) {
    if (!it || typeof it !== 'object' || !RU.SLOT_KEYS.includes(it.slot)) return null;
    if (it.em !== undefined || it.rar === 5) return null; // ember gear is only ever bought on the server (a hero it keeps is never cleaned here): never imported
    const CS = RU.CLASS_SETS.find(S => S.id === it.set); // a class-set piece is rebuilt from the rules
    if (CS) return RU.classSetPiece(null, CS.cls, CS.t, it.slot, int(it.id, 1, 1e9, 1), int(it.up, 0, RU.FORGE_MAX, 0));
    const stats = {};
    for (const k of Object.keys(it.stats || {})) if (RU.STAT_KEYS.includes(k) && Number.isFinite(it.stats[k]) && it.stats[k] > 0) stats[k] = RU.FLAGS.includes(k) ? 1 : Math.min(400, Math.round(it.stats[k]));
    const o = { id: int(it.id, 1, 1e9, 1), name: RU.renameItem({ name: String(it.name || 'Item') }).name.slice(0, 60), slot: it.slot, g: String(it.g || '?').slice(0, 2), rar: int(it.rar, 0, 4), ilvl: int(it.ilvl, 1, RU.MAXLV, 1), stats };
    if (RU.SETS.some(S => S.id === it.set)) o.set = it.set;
    // a Forge step (1-15): the stats come again from the stats before the Forge (bs), never from the imported stats
    const up = int(it.up, 0, RU.FORGE_MAX, 0), bs = {};
    if (up && it.bs && typeof it.bs === 'object') for (const k of Object.keys(it.bs)) if (RU.STAT_KEYS.includes(k) && Number.isFinite(it.bs[k]) && it.bs[k] > 0) bs[k] = RU.FLAGS.includes(k) ? 1 : Math.min(400, Math.round(it.bs[k]));
    if (up && Object.keys(bs).length) { const u = RU.upgradeItem({ ...o, stats: bs }, up); for (const k in u.stats) u.stats[k] = Math.min(400, u.stats[k]); return u; }
    return o;
  }
  // the chest holds exactly stashN slots (an old save: 24); an item past the end moves to a free slot, never lost
  function fitStash(h) {
    const n = RU.stashSize(h.stashN), old = Array.isArray(h.stash) ? h.stash : [], st = Array.from({ length: n }, (_, i) => old[i] || null);
    for (const it of old.slice(n)) if (it) { const f = st.indexOf(null); if (f >= 0) st[f] = it; else st.push(it); }
    let m = n; while (m < st.length) m += RU.STASH_ADD; while (st.length < m) st.push(null); /* more items than slots: enough room for all, in whole steps */
    h.stash = st; h.stashN = m;
  }
  // houses (rules.js HOMES): known areas only, a level of 1 to HOME_MAX, a start time not in the future, nothing more in store than it holds
  function cleanHomes(o) {
    const out = {}, t = clock(); if (!o || typeof o !== 'object') return out;
    for (const a of RU.HOME_IDS) { const v = o[a], lv = v && typeof v === 'object' ? int(v.lv, 0, RU.HOME_MAX) : 0; if (!lv) continue;
      const r = RU.homeRate(a, lv), got = {}; for (const m in r) { const g = v.got && v.got[m]; if (Number.isFinite(g) && g > 0) got[m] = Math.min(g, r[m] * RU.HOME_FULL); }
      out[a] = { lv, t: Number.isFinite(v.t) ? Math.min(v.t, t) : t, got }; }
    return out;
  }
  const cleanRoads = r => Array.isArray(r) ? [...new Set(r.filter(a => typeof a === 'string' && Object.hasOwn(RU.ROAD_LV, a)))].slice(0, RU.ROADS_MAX) : [];
  const cleanList = (a, n) => Array.from({ length: n }, (_, i) => Array.isArray(a) ? cleanItem(a[i]) : null);
  function cleanHero(d) {
    const lvl = int(d.lvl, 1, RU.MAXLV, 1), h = fresh(d.name, d.cls);
    Object.assign(h, { lvl, xp: int(d.xp, 0, RU.xpNeed(lvl) - 1), gold: int(d.gold, 0, 1e7), kills: int(d.kills, 0, 1e7), tut: int(d.tut, 0, 99, 9), bag: cleanList(d.bag, RU.BAG_N), stashN: RU.stashSize(d.stashN), gear: {} });
    h.stash = Array.isArray(d.stash) ? d.stash.slice(0, RU.stashSize(1e9)).map(cleanItem) : []; fitStash(h); // every imported chest item stays (up to the biggest chest)
    for (const s of RU.SLOT_KEYS) { const it = cleanItem(d.gear && d.gear[s]); if (!it || it.slot !== s) continue; if (!RU.wearBlock(it, h.cls, lvl)) h.gear[s] = it; else { const f = h.bag.indexOf(null); if (f >= 0) h.bag[f] = it; } }
    for (const k of ['hp1', 'hp2', 'mp', 'ret']) h.pots[k] = int(d.pots && d.pots[k], 0, 99);
    let spent = 0; for (const k of RU.TALENT_IDS) { const r = int(d.tal && d.tal[k], 0, 5); if (r) { h.tal[k] = r; spent += r; } } if (spent > lvl - 1) h.tal = {};
    const q = d.quest || {};
    h.quest = { state: ['none', 'active', 'done'].includes(q.state) && KINDS.includes(q.kind) ? q.state : 'none', kind: KINDS.includes(q.kind) ? q.kind : null, need: int(q.need, 0, 50), have: int(q.have, 0, 50), done: int(q.done, 0, 1e6), gold: int(q.gold, 0, 5000), xp: int(q.xp, 0, 1e6), offer: null };
    const s = d.story || {};
    h.story = { i: int(s.i, 0, RU.STORY.length), state: ['none', 'active', 'done'].includes(s.state) ? s.state : 'none', have: int(s.have, 0, 50) };
    for (const k of RU.SKILL_IDS) { const v = int(d.sk && d.sk[k], 0, RU.SKILL_XP_MAX); if (v) h.sk[k] = v; }
    for (const k of RU.MAT_IDS) { const v = int(d.mats && d.mats[k], 0, RU.MAT_MAX); if (v && k !== 'ember' && k !== 'ward') h.mats[k] = v; } // embers only come from kills the server saw (h.embers stays 0), Wardstones from the Reeve
    h.buffs = cleanBuffs(d.buffs);
    h.dmgv = d.dmgv === 1 ? 1 : 0; RU.migrateHero(h); // a save from before rules 18: its damage stats drop to the new curve, once
    h.forgev = d.forgev === 1 ? 1 : 0; RU.forgeMigrate(h); // a save from before the Forge: class-set +1/+2/+3 become +2/+3/+5, once
    // tasks from people in the wild: a moved hero keeps only the ones already paid (so they can't be paid twice)
    for (const [k, T] of Object.entries(d.tq && typeof d.tq === 'object' ? d.tq : {})) if (/^-?\d{1,2}_-?\d{1,2}:\d+$/.test(k) && T && T.s === 'paid' && Object.keys(h.tq).length < 200) h.tq[k] = { s: 'paid', have: 0, kind: KINDS.includes(T.kind) ? T.kind : 'nekker', need: 0 };
    keep(h, d);
    h.itemId = 1 + Math.max(0, ...[...h.bag, ...h.stash, ...Object.values(h.gear)].filter(Boolean).map(it => it.id));
    return h;
  }
  // buffs: when each one ends (seconds since 1970); never more than BUFF_T from now
  function cleanBuffs(b) { const o = {}, t = clock(); for (const k of RU.BUFF_IDS) { const v = b && b[k]; if (Number.isFinite(v) && v > t) o[k] = Math.min(v, t + RU.BUFF_T); } return o; }
  function keep(h, d, any) { // harmless things only the game knows: where you stand, the tutorial, your portal
    if (Number.isFinite(d.x) && Number.isFinite(d.z) && Math.abs(d.x) < 3000 && Math.abs(d.z) < 3000) { h.x = d.x; h.z = d.z; }
    if (Number.isFinite(d.tut)) h.tut = int(d.tut, 0, 99);
    const ar = v => typeof v === 'string' && /^-?\d{1,2}_-?\d{1,2}$/.test(v) ? v : '0_0';
    if (d.ar !== undefined && (any || RU.roadOpen(h.roads, ar(d.ar)))) h.ar = ar(d.ar); // never an area whose road the hero has not opened
    h.portal = d.portal && Number.isFinite(d.portal.x) && Number.isFinite(d.portal.z) && (any || RU.roadOpen(h.roads, ar(d.portal.ar))) ? { x: d.portal.x, z: d.portal.z, ar: ar(d.portal.ar) } : null;
  }
  function fresh(name, cls) {
    const c = CLS.includes(cls) ? cls : 'turf', st = RU.CLASS_START[c];
    return { srv: 1, name: cleanName(name) || 'Wat', cls: c, lvl: 1, xp: 0, gold: 0, kills: 0, tut: 0, itemId: 3, bag: Array(RU.BAG_N).fill(null), stashN: RU.STASH_N, stash: Array(RU.STASH_N).fill(null),
      gear: { weapon: { id: 1, name: st.name, slot: 'weapon', g: st.g, rar: 0, ilvl: 1, stats: { ...st.stats } }, offhand: { id: 2, name: 'Lantern', slot: 'offhand', g: 'ò', rar: 0, ilvl: 1, stats: { fire: 5 } } },
      pots: { hp1: 3, hp2: 0, mp: 1, ret: 1 }, tal: {}, quest: { state: 'none', kind: null, need: 0, have: 0, done: 0, offer: null }, story: { i: 0, state: 'none', have: 0 }, tq: {}, sk: {}, mats: {}, buffs: {}, embers: 0, roads: [], homes: {}, x: 0, z: 5, portal: null, dmgv: 1, forgev: 1 };
  }

  // ---- saving
  function write(H) {
    try { const f = fileOf(H.code), tmp = f + '.h.tmp'; fs.writeFileSync(tmp, JSON.stringify(H.h)); fs.renameSync(tmp, f); H.dirty = false; } catch (e) { console.log('hero save failed', e.message); }
  }
  setInterval(() => { for (const H of heroes.values()) { if (H.dirty) write(H); if (!H.ids.size && clock() - H.seen > 600) heroes.delete(H.code); } }, 10000).unref();
  const flushAll = () => { for (const H of heroes.values()) if (H.dirty) write(H); };

  // ---- the rules on a hero
  const goldFind = h => Object.values(h.gear).reduce((a, it) => a + (it && it.stats.gold || 0), 0);
  const newItem = (H, rar, ilvl) => RU.makeItem(R, rar, ilvl, H.h.itemId++);
  function gainXp(h, n) { if (h.lvl >= RU.MAXLV) return; h.xp += n; while (h.xp >= RU.xpNeed(h.lvl) && h.lvl < RU.MAXLV) { h.xp -= RU.xpNeed(h.lvl); h.lvl++; } }
  function questKill(h, kind, elite) {
    const S0 = RU.STORY[h.story.i];
    if (S0 && h.story.state === 'active' && (kind === S0.kind || (S0.kind === 'elite' && elite))) { h.story.have++; if (h.story.have >= S0.need) h.story.state = 'done'; }
    if (h.quest.state === 'active' && kind === h.quest.kind) { h.quest.have++; if (h.quest.have >= h.quest.need) h.quest.state = 'done'; }
    for (const T of Object.values(h.tq || {})) if (T.s === 'active' && T.kind === kind) { T.have++; if (T.have >= T.need) T.s = 'done'; }
  }
  let dropId = 1;
  function addDrops(H, x, z, list) {
    const out = [], t = clock();
    for (const d of list) {
      const id = dropId++, it = d.cset ? RU.classSetPiece(R, H.h.cls, d.cset, null, H.h.itemId++) : d.rar !== undefined ? newItem(H, d.rar, d.ilvl) : null, D = { id, x, z, t, gold: it ? 0 : d.gold, it };
      H.drops.set(id, D); out.push({ d: id, x: +x.toFixed(1), z: +z.toFixed(1), rar: it ? it.rar : -1, gold: D.gold, it });
    }
    for (const [k, D] of H.drops) if (t - D.t > 600) H.drops.delete(k);
    return out;
  }
  // skills: XP per skill, materials in the pouch
  function skillXp(h, sk, n) { h.sk ||= {}; h.sk[sk] = Math.min(RU.SKILL_XP_MAX, (h.sk[sk] || 0) + RU.skillGain(sk, h.cls, n)); }
  const addMats = (h, got) => { h.mats ||= {}; for (const m in got) h.mats[m] = Math.min(RU.MAT_MAX, (h.mats[m] || 0) + got[m]); };
  const heroMsg = H => ({ t: 'hero', h: H.h, stock: H.stock, now: clock(), ...(H.dev ? { dev: 1 } : {}) }); // now: so a game with a wrong clock can still time its buffs
  const sendHero = H => { for (const id of H.ids) send(id, heroMsg(H)); };
  const changed = H => { H.dirty = true; H.seen = clock(); sendHero(H); };

  // a monster died: everyone who earned it gets XP, quest progress and their own loot
  function onKill(ids, m) {
    for (const id of ids) {
      const H = sessions.get(id); if (!H) continue;
      if (!H.dev && !RU.roadOpen(H.h.roads, m.a || '0_0')) continue; // an area whose road this hero never opened gives nothing (a developer's test hero goes anywhere)
      const h = H.h, xp = RU.killXp(h.lvl, m.lv, m.xp);
      h.kills++; gainXp(h, xp); questKill(h, m.kind, m.elite);
      const ds = addDrops(H, m.x, m.z, RU.lootRoll(R, { lv: m.lv, elite: m.elite || m.kind === 'hart', boss: m.boss, big: m.big, king: m.kind === 'king', hero: h.lvl }, goldFind(h)));
      // in the Wild Marches: Brimstone Embers into the pouch, by the Wild level where it fell (a boss: five times as many; never past MAT_MAX)
      const em = Math.max(0, Math.min(RU.emberDrop(RU.wildAt(m.a, m.x), m.boss), RU.MAT_MAX - ((h.mats && h.mats.ember) || 0)));
      if (em) addMats(h, { ember: em });
      send(id, { t: 'kill', c: m.c, j: m.j, name: m.name, kind: m.kind, elite: m.elite ? 1 : 0, xp, ds, ...(em ? { em } : {}) });
      changed(H);
    }
  }

  // ---- a game says hello with its secret code: bind it to its hero
  function hello(id, o, ip) {
    if (!okCode(o.tok)) return send(id, { t: 'herr', m: 'bad code' });
    let H = heroes.get(o.tok);
    if (!H || o.fresh) {
      let file = null; try { file = JSON.parse(fs.readFileSync(fileOf(o.tok), 'utf8')); } catch (e) {}
      const s = o.save && typeof o.save === 'object' ? o.save : null;
      let h;
      // after the move window a hero the server did not keep (a browser or cloud save with progress) is left alone: the player chooses in the game (keep it offline, or start over in the realm)
      const plain = !o.fresh && !(file && file.srv) && clock() * 1000 >= importUntil ? [s, file].find(x => x && typeof x === 'object' && (Number(x.lvl) > 1 || Number(x.gold) > 0)) : null;
      if (plain) return send(id, { t: 'herr', m: 'offline', lvl: int(Number(plain.lvl), 1, RU.MAXLV, 1), name: cleanName(plain.name) });
      if (!file && !allowNew(ip)) return send(id, { t: 'herr', m: 'Too many new heroes from here today; playing without the server for now.' });
      if (o.fresh) h = fresh(o.fresh.name, o.fresh.cls); // "start over": the player confirmed it in the game
      else if (file && file.srv) { h = file; fitStash(h); RU.forgeMigrate(h); for (const it of [...(h.bag || []), ...(h.stash || []), ...Object.values(h.gear || {})]) RU.renameItem(it); /* old item names (LEGACY_NAMES) get their new name; a second time changes nothing */ h.sk ||= {}; h.mats ||= {}; h.tq ||= {}; h.buffs = cleanBuffs(h.buffs); h.embers = int(h.embers, 0, RU.EMBER_MAX, 0); RU.migrateHero(h); if (h.mats.ember !== undefined) { const e = int(h.mats.ember, 0, RU.MAT_MAX, 0); if (e) h.mats.ember = e; else delete h.mats.ember; } }
      else if (s && clock() * 1000 < importUntil) h = cleanHero(s); // the one-time move of an existing hero
      else if (file && clock() * 1000 < importUntil) h = cleanHero(file); // an old cloud save moves over the same way, only while the move is open
      else { const o = s || file || {}; h = fresh(o.name, o.cls); } // after that only a hero without progress gets here (see plain above): a new hero, with its name and class
      h.homes = cleanHomes(h.homes); h.roads = cleanRoads(h.roads); if (!RU.roadOpen(h.roads, h.ar || '0_0')) { h.ar = '0_0'; h.x = 4; h.z = 4.5; } if (h.portal && !RU.roadOpen(h.roads, h.portal.ar)) h.portal = null; // toll roads: a hero only stands in an area it opened
      h.srv = 1; h.xp = Math.max(0, Math.min(Number.isFinite(h.xp) ? h.xp : 0, RU.xpNeed(h.lvl) - 1)); // never more XP than the level holds (the curve can change)
      if (H) { H.h = h; H.drops.clear(); H.stock = []; H.stockLvl = 0; } else { H = { code: o.tok, h, ids: new Set(), drops: new Map(), nodes: new Map(), stock: [], stockLvl: 0, stockT: -1e9 }; heroes.set(o.tok, H); }
      write(H);
    }
    const old = sessions.get(id); if (old && old !== H) { old.ids.delete(id); const T = trades.get(id); if (T) trEnd(T, 'They changed hero.'); } // another hero on this connection: an open trade ends
    sessions.set(id, H); H.ids.add(id); H.seen = clock();
    // a developer's key (DEV_KEYS on the server, never in the game): this hero gets the test tools while it plays with it
    const dev = typeof o.dev === 'string' && devKeys.has(o.dev); if (dev && !H.dev) console.log('dev tools on for', H.h.name); H.dev = dev;
    send(id, heroMsg(H));
    try { MK.tick(clock()); const B = MK.peek(tag(H.code)); if (B.g || B.n) send(id, { t: 'mkn', m: `The Market Board holds ${B.g} gold${B.n ? ` and ${B.n} item${B.n > 1 ? 's' : ''}` : ''} for you` }); } catch (e) { console.log('market peek failed', e.message); } /* sold while you were away */
  }
  function bye(id) { const T = trades.get(id); if (T) trEnd(T, 'They left.'); trAsks.delete(id); for (const [k, q] of trAsks) if (q.to === id) trAsks.delete(k); const H = sessions.get(id); if (!H) return; sessions.delete(id); H.ids.delete(id); if (H.dirty) write(H); }
  function forget(code) { const H = heroes.get(code); if (!H) return; for (const id of H.ids) { const T = trades.get(id); if (T) trEnd(T, 'They left.'); sessions.delete(id); send(id, { t: 'herr', m: 'gone' }); } heroes.delete(code); }

  // ---- trading: two heroes the server keeps, both in Millbrook and within TRADE.R m, each put up to TRADE.N bag items and gold.
  // Both lock, then both accept; then the server swaps everything at once (both still have it, both have room), or nothing.
  // A change to an offer unlocks both sides. Every swap goes in DATA/trades.log (a short hash of each code, names, items, gold).
  //   from a player (act 'tr'): v ask {to} · yes {to} · no {to} · set {is: bag indexes, g} · lock · ok · x (stop)
  //   to a player: tr {s: 'ask', from, name} · tr {s: 'open', ...} the state of the trade · tr {s: 'end', why} · tr {s: 'done'}
  const TR = RU.TRADE, trades = new Map(), trAsks = new Map(); // player id -> trade (both ids point at the same one) · asker id -> { to, t }
  const inTownP = P => !!P && (P.a || '0_0') === '0_0' && hyp(P.x, P.z) < 40;
  const tag = code => require('crypto').createHash('sha256').update(code).digest('hex').slice(0, 12);
  // what travels to another player's screen: no <>& in any text, no " in the name (the icon glyph may be a ", the game escapes it)
  const safeItem = it => it && typeof it === 'object' ? JSON.parse(JSON.stringify(it), (k, v) => typeof v === 'string' ? v.replace(k === 'name' ? /[<>&"]/g : /[<>&]/g, '') : v) : null;
  function trWhyNot(a, b) {
    const A = players.get(a), B = players.get(b), Ha = sessions.get(a), Hb = sessions.get(b);
    if (!A || !B || a === b) return 'They are not here.';
    if (!Ha || !Hb) return 'Trading needs both heroes kept by the realm.';
    if (Ha === Hb) return 'That is your own hero.';
    if (!inTownP(A) || !inTownP(B)) return 'Trade in Millbrook, both of you.';
    if (hyp(A.x - B.x, A.z - B.z) > TR.R) return 'Walk closer to trade.';
    return null;
  }
  function trView(T, id) {
    const side = k => { const S = T.o[k]; return { it: S.ref.map(safeItem), g: S.g, lock: !!T.lock[k], ok: !!T.ok[k] }; }; // the offered items themselves, never what a slot holds now
    const other = id === T.a ? T.b : T.a;
    return { t: 'tr', s: 'open', with: other, name: sessions.get(other).h.name, me: { ...side(id), is: T.o[id].is }, them: side(other) };
  }
  const trPush = T => { if (!sessions.has(T.a) || !sessions.has(T.b)) return trEnd(T, 'They left.'); send(T.a, trView(T, T.a)); send(T.b, trView(T, T.b)); };
  function trEnd(T, why, s = 'end') { if (T.over) return; T.over = true; trades.delete(T.a); trades.delete(T.b); for (const k of [T.a, T.b]) send(k, { t: 'tr', s, why }); }
  function trCommit(T) {
    const no = trWhyNot(T.a, T.b); if (no) return trEnd(T, no);
    const S = [T.a, T.b].map(k => ({ k, H: sessions.get(k), O: T.o[k] }));
    for (const s of S) {
      if (s.O.is.some((i, n) => s.H.h.bag[i] !== s.O.ref[n])) return trEnd(T, 'Something in the trade changed. Nothing was traded.');
      if (s.H.h.gold < s.O.g) return trEnd(T, 'Not enough gold. Nothing was traded.');
    }
    for (const [s, r] of [[S[0], S[1]], [S[1], S[0]]]) if (s.H.h.bag.filter(x => !x).length + s.O.is.length < r.O.is.length) return trEnd(T, `${s.H.h.name}'s bag is too full. Nothing was traded.`);
    const out = S.map(s => s.O.is.map(i => s.H.h.bag[i]));
    S.forEach((s, n) => { for (const i of s.O.is) s.H.h.bag[i] = null; s.H.h.gold -= s.O.g; });
    S.forEach((s, n) => { const r = S[1 - n], got = out[1 - n]; s.H.h.gold += r.O.g; for (const it of got) { const f = s.H.h.bag.indexOf(null); s.H.h.bag[f] = { ...safeItem(it), id: s.H.h.itemId++ }; } });
    for (const s of S) { s.H.dirty = true; write(s.H); s.H.seen = clock(); sendHero(s.H); } // dirty first: a write that fails is tried again by the 10 s saver
    try { fs.appendFileSync(path.join(DATA, 'trades.log'), JSON.stringify({ t: new Date().toISOString(), a: tag(S[0].H.code), an: S[0].H.h.name, b: tag(S[1].H.code), bn: S[1].H.h.name, ia: out[0], ga: S[0].O.g, ib: out[1], gb: S[1].O.g }) + '\n'); } catch (e) { console.log('trade log failed', e.message); }
    trEnd(T, null, 'done'); for (const s of S) trTouch(s.H); // another trade of the same hero (a second tab) sees the change and unlocks
  }
  // any change to a trading hero (equip, sell, stash, Forge, a purchase…): offered items that left their slot drop out of the offer,
  // and both sides are unlocked again, so nobody accepts a trade they have not seen since
  function trTouch(H) {
    for (const T of new Set(trades.values())) {
      let hit = false;
      for (const k of [T.a, T.b]) { if (sessions.get(k) !== H) continue; hit = true; const S = T.o[k], keep = S.is.map((i, n) => H.h.bag[i] === S.ref[n]);
        T.o[k] = { is: S.is.filter((_, n) => keep[n]), ref: S.ref.filter((_, n) => keep[n]), g: Math.min(S.g, Math.max(0, H.h.gold)) }; }
      if (hit) { T.lock = Object.create(null); T.ok = Object.create(null); T.t = clock(); trPush(T); }
    }
  }
  function trAct(id, H, o) {
    const h = H.h, T = trades.get(id), t = clock(), tell = m => send(id, { t: 'herr', m });
    if (o.v === 'ask' && typeof o.to === 'string') {
      const q = trAsks.get(id); if (q && t - q.t < 3) return;
      if (T || trades.has(o.to)) return tell('One of you is already trading.');
      const no = trWhyNot(id, o.to); if (no) return tell(no);
      trAsks.set(id, { to: o.to, t }); send(o.to, { t: 'tr', s: 'ask', from: id, name: h.name }); tell(`You offer ${sessions.get(o.to).h.name} a trade.`);
    } else if (o.v === 'no' && typeof o.to === 'string') { const q = trAsks.get(o.to); if (q && q.to === id) { trAsks.delete(o.to); send(o.to, { t: 'herr', m: `${h.name} does not want to trade.` }); } }
    else if (o.v === 'yes' && typeof o.to === 'string') {
      const q = trAsks.get(o.to); if (!q || q.to !== id || t - q.t > TR.ASK) return tell('That offer is no longer open.');
      trAsks.delete(o.to); if (T || trades.has(o.to)) return tell('One of you is already trading.');
      const no = trWhyNot(o.to, id); if (no) return tell(no);
      const N = { a: o.to, b: id, o: Object.assign(Object.create(null), { [o.to]: { is: [], ref: [], g: 0 }, [id]: { is: [], ref: [], g: 0 } }), lock: Object.create(null), ok: Object.create(null), t }; // no prototype: a player id like __proto__ is just a key
      trades.set(o.to, N); trades.set(id, N); trPush(N);
    } else if (!T) return;
    else if (o.v === 'set') {
      const is = Array.isArray(o.is) ? o.is : [], g = Number.isInteger(o.g) ? o.g : -1;
      if (is.length > TR.N || new Set(is).size !== is.length || is.some(i => !Number.isInteger(i) || !h.bag[i]) || g < 0 || g > h.gold) return trPush(T);
      T.o[id] = { is: [...is], ref: is.map(i => h.bag[i]), g }; T.lock = Object.create(null); T.ok = Object.create(null); T.t = t; trPush(T);
    } else if (o.v === 'lock') { T.lock[id] = true; T.t = t; trPush(T); }
    else if (o.v === 'ok') { if (!T.lock[T.a] || !T.lock[T.b]) return trPush(T); T.ok[id] = true; T.t = t; if (T.ok[T.a] && T.ok[T.b]) trCommit(T); else trPush(T); }
    else if (o.v === 'x') trEnd(T, `${h.name} stopped the trade.`);
  }
  setInterval(() => { // walked away, left town, gone quiet: the trade ends, nothing changes
    for (const T of new Set(trades.values())) { const A = players.get(T.a), B = players.get(T.b);
      if (!A || !B || !sessions.has(T.a) || !sessions.has(T.b)) trEnd(T, 'They left.');
      else if (!inTownP(A) || !inTownP(B) || hyp(A.x - B.x, A.z - B.z) > TR.R + 2) trEnd(T, 'You walked apart. Nothing was traded.');
      else if (clock() - T.t > TR.IDLE) trEnd(T, 'The trade timed out. Nothing was traded.'); }
  }, 1000).unref();

  // ---- everything a player can do to their hero
  function act(id, o) {
    const H = sessions.get(id); if (!H) return;
    const h = H.h, P = players.get(id), inTown = P && (P.a || '0_0') === '0_0' && hyp(P.x, P.z) < 40, no = m => { send(id, { t: 'herr', m }); sendHero(H); };
    const i = Number.isInteger(o.i) ? o.i : -1, free = () => h.bag.indexOf(null);
    if ((o.a === 'gather' || o.a === 'tq' || o.a === 'pick') && !H.dev && !RU.roadOpen(h.roads, (P && P.a) || '0_0')) return no('This road is not open to you');
    if (o.a === 'tr') return trAct(id, H, o); // trading: nothing changes until both accept (trCommit)
    switch (o.a) {
      case 'equip': { const it = h.bag[i]; if (!it) return no(); const w = RU.wearBlock(it, h.cls, h.lvl); if (w) return no(w === 'class' ? 'Another class wears that' : `You need level ${it.req} for that`); const old = h.gear[it.slot] || null; h.gear[it.slot] = it; h.bag[i] = old; break; }
      case 'unequip': { if (!RU.SLOT_KEYS.includes(o.s)) return no(); const it = h.gear[o.s]; if (!it) return no(); const f = free(); if (f < 0) return no('Your bag is full'); h.bag[f] = it; delete h.gear[o.s]; break; }
      case 'sell': { const it = h.bag[i]; if (!it) return no(); h.gold += RU.itemValue(it); h.bag[i] = null; break; }
      case 'junk': h.bag.forEach((it, k) => { if (it && it.rar === 0 && !it.up) { h.gold += RU.itemValue(it); h.bag[k] = null; } }); break;
      case 'put': { if (!inTown) return no(); const it = h.bag[i], k = h.stash.indexOf(null); if (!it || k < 0) return no(); h.stash[k] = it; h.bag[i] = null; break; }
      case 'stashbuy': { const p = RU.STASH_BUY[(h.stashN - RU.STASH_N) / RU.STASH_ADD]; if (!inTown || p === undefined || h.gold < p) return no(p === undefined ? 'The chest is as big as it gets' : inTown ? `You need ${p} gold` : undefined); h.gold -= p; h.stashN += RU.STASH_ADD; h.stash.push(...Array(RU.STASH_ADD).fill(null)); break; }
      case 'take': { if (!inTown) return no(); const it = h.stash[i], f = free(); if (!it || f < 0) return no(); h.bag[f] = it; h.stash[i] = null; break; }
      case 'buy': { const p = RU.POTS.find(p => p.id === o.k); if (!inTown || !p || h.gold < p.price(h.lvl)) return no(); h.gold -= p.price(h.lvl); h.pots[p.id]++; break; }
      case 'shop': if (!inTown) return no(); if (h.lvl !== H.stockLvl || clock() - H.stockT > RU.SHOP_TIME) { H.stock = RU.restockItems(R, h.lvl, () => h.itemId++); H.stockLvl = h.lvl; H.stockT = clock(); } break;
      case 'buyi': { const it = H.stock[i], f = free(); if (!inTown || !it || h.gold < RU.priceOf(it) || f < 0) return no(); h.gold -= RU.priceOf(it); h.bag[f] = it; H.stock[i] = null; break; }
      case 'buyset': { // a class-set piece from the class shop you stand by, at its fixed price (more for another class), from the tier's level
        const S = RU.CLASS_SETS.find(S => S.id === o.k), f = free(), it = S && RU.classSetPiece(null, S.cls, S.t, o.s, h.itemId), C = S && RU.CSET_SHOPS.find(C => C.cls === S.cls), cost = S && RU.setPrice(S.t, S.cls, h.cls);
        if (!C || !inTown || !RU.csetNear(S.cls, P.x, P.z)) return no(C ? 'Stand by the ' + C.n : undefined);
        if (!it || h.lvl < S.req || h.gold < cost || f < 0) return no(f < 0 ? 'Your bag is full' : undefined);
        h.itemId++; h.gold -= cost; h.bag[f] = it; break;
      }
      case 'learn': { const spent = Object.values(h.tal).reduce((a, b) => a + b, 0); if (!RU.TALENT_IDS.includes(o.k) || spent >= h.lvl - 1 || (h.tal[o.k] || 0) >= 5) return no(); h.tal[o.k] = (h.tal[o.k] || 0) + 1; break; }
      case 'drink': if (!['hp1', 'hp2', 'mp'].includes(o.k) || !h.pots[o.k]) return no(); h.pots[o.k]--; break;
      case 'ret': if (!h.pots.ret) return no(); h.pots.ret--; break;
      case 'offer': if (!inTown) return no(); if (h.quest.state === 'none' && !h.quest.offer) h.quest.offer = RU.bountyOffer(R, h.lvl); break;
      case 'q': {
        if (!inTown && o.v !== 'drop') return no();
        if (o.v === 'accept' && h.quest.state === 'none' && h.quest.offer) Object.assign(h.quest, h.quest.offer, { state: 'active', have: 0, offer: null });
        else if (o.v === 'drop' && h.quest.state === 'active') { h.quest.state = 'none'; h.quest.offer = null; }
        else if (o.v === 'turnin' && h.quest.state === 'done') {
          h.gold += h.quest.gold; h.quest.done++; h.quest.state = 'none'; h.quest.offer = null;
          const rar = RU.bountyItem(R); if (rar > 0) send(id, { t: 'gift', ds: addDrops(H, P.x, P.z, [{ rar, ilvl: h.lvl }]) });
          gainXp(h, h.quest.xp);
        } else return no();
        break;
      }
      case 's': {
        const S0 = RU.STORY[h.story.i]; if (!inTown || !S0) return no();
        if (o.v === 'accept' && h.story.state === 'none' && h.lvl >= S0.lv) { h.story.state = 'active'; h.story.have = 0; }
        else if (o.v === 'turnin' && h.story.state === 'done') {
          h.gold += S0.gold; send(id, { t: 'gift', ds: addDrops(H, P.x, P.z, [{ rar: S0.rar, ilvl: h.lvl }]) });
          const xp = Math.round(RU.xpNeed(h.lvl) * .6); h.story.i++; h.story.state = 'none'; h.story.have = 0; gainXp(h, xp);
        } else return no();
        break;
      }
      case 'tq': { // a task from someone out in the wild (world.json: areas[a].npcs); you stand by them
        const a = (P && P.a) || '0_0', N = (people[a] || []).find(N => N.id === o.k), Q = N && N.quest, key = a + ':' + o.k;
        if (!Q || !P || hyp(P.x - N.x, P.z - N.z) > 10) return no();
        h.tq ||= {}; const T = h.tq[key], open = Object.values(h.tq).filter(T => T.s === 'active' || T.s === 'done').length;
        if (o.v === 'accept' && !T && h.lvl >= Q.lv && open < 5) h.tq[key] = { s: 'active', have: 0, kind: Q.kind, need: Q.need };
        else if (o.v === 'turnin' && T && T.s === 'done') {
          T.s = 'paid'; h.gold += Q.gold; send(id, { t: 'gift', ds: addDrops(H, P.x, P.z, [{ rar: Math.max(0, Math.min(3, Q.rar | 0)), ilvl: h.lvl }]) });
          gainXp(h, Math.round(RU.xpNeed(h.lvl) * .5));
        } else return no();
        break;
      }
      case 'pick': {
        const D = H.drops.get(o.d); if (!D) return no();
        if (!P || hyp(P.x - D.x, P.z - D.z) > 12) return no('Too far away');
        if (D.it) { const f = free(); if (f < 0) return no('Your bag is full'); h.bag[f] = D.it; } else h.gold += D.gold;
        H.drops.delete(o.d); break;
      }
      case 'gather': { // work a gathering spot: you stand by it, have the level, it is not used up, and you took the time
        const n = Number.isInteger(o.n) ? o.n : -1, a = (P && P.a) || '0_0', N = (nodes[a] || [])[n], T = N && RU.NODE_TYPES[N[0]]; if (!T || T.fire) return no();
        if (!P || hyp(P.x - N[1], P.z - N[2]) > 6) return no('Too far away');
        if (RU.skillLv(h.sk && h.sk[T.sk]) < T.lv) return no(`You need ${RU.SKILLS[T.sk].n} level ${T.lv}`);
        const t = clock(), nk = a === '0_0' ? n : a + ':' + n, U = H.nodes.get(nk) || { u: T.uses, back: 0 }; if (U.u <= 0 && t >= U.back) U.u = T.uses;
        if (U.u <= 0) return no('It needs time to grow back');
        if (t - (H.gatherT || 0) < T.t * .8) return no();
        H.gatherT = t; U.u--; if (U.u <= 0) U.back = t + T.back; H.nodes.set(nk, U);
        const got = RU.gatherRoll(R, N[0]); addMats(h, got); skillXp(h, T.sk, T.xp);
        send(id, { t: 'got', n, got, sk: T.sk, xp: RU.skillGain(T.sk, h.cls, T.xp) }); break;
      }
      case 'craft': { // brew a draught or forge goods, in town; cook at a fire (several at once, some may burn)
        const C = RU.RECIPES.find(C => C.id === o.k), L = C && RU.skillLv(h.sk && h.sk[C.sk]); if (!C || L < C.lv) return no();
        h.mats ||= {};
        if (C.at === 'fire') {
          const a = (P && P.a) || '0_0'; if (!P || !(nodes[a] || []).some(N => RU.isFire(N[0]) && hyp(P.x - N[1], P.z - N[2]) <= 9)) return no('Stand by a cooking fire'); // a little slack: the position we know lags behind
          const t = clock(); if (t - (H.cookT || 0) < .5) return no();
          let n = Math.min(RU.COOK_MAX, Number.isInteger(o.n) && o.n > 0 ? o.n : 1), ok = 0, burnt = 0; H.cookT = t;
          while (n-- > 0 && RU.hasMats(h.mats, C.need) && (h.mats[C.mat] || 0) < RU.MAT_MAX) { RU.takeMats(h.mats, C.need); if (R() < RU.burnChance(L, C.lv)) burnt++; else { ok++; h.mats[C.mat] = (h.mats[C.mat] || 0) + 1; skillXp(h, 'cook', C.xp); } }
          if (!ok && !burnt) return no();
          send(id, { t: 'cooked', k: C.id, ok, burnt }); break;
        }
        if (!inTown || !RU.hasMats(h.mats, C.need) || (C.pot && h.pots[C.pot] + C.n > 99) || (C.mat && (h.mats[C.mat] || 0) + C.n > RU.MAT_MAX)) return no();
        RU.takeMats(h.mats, C.need); if (C.pot) h.pots[C.pot] += C.n; if (C.mat) h.mats[C.mat] = (h.mats[C.mat] || 0) + C.n; if (C.gold) h.gold += C.gold; skillXp(h, C.sk, C.xp); break;
      }
      case 'use': { // eat cooked fish (healing over time, in the game) or drink a draught that makes you stronger for BUFF_T seconds
        const M = RU.MATS[o.k]; if (!M || !(M.food || M.buff) || !(h.mats && h.mats[o.k] > 0)) return no();
        const t = clock(); if (M.food) { if (t - (H.eatT || 0) < RU.EAT_CD * .5) return no(); H.eatT = t; }
        if (--h.mats[o.k] <= 0) delete h.mats[o.k]; if (M.buff) { h.buffs ||= {}; for (const b of M.buff) h.buffs[b] = t + RU.BUFF_T; }
        break;
      }
      case 'upgrade': { // the Forge: smith an item (bag index i, or worn slot s) one step up; the server rolls
        const it = o.s ? (RU.SLOT_KEYS.includes(o.s) ? h.gear[o.s] : null) : h.bag[i], F = it && RU.forgeNeed(it);
        if (!inTown) return no('Stand by the blacksmith in Millbrook');
        if (!F) return no(it ? 'That is at +' + RU.FORGE_MAX + ' already' : undefined);
        if (RU.skillLv(h.sk && h.sk.smith) < F.lv) return no('You need Smithing level ' + F.lv);
        h.mats ||= {}; if (!RU.hasMats(h.mats, F.need)) return no('You do not have the ore');
        if (h.gold < F.gold) return no('You need ' + F.gold + ' gold');
        const ward = !!o.ward && F.n >= RU.FORGE_BREAK && (h.mats.ward || 0) > 0;
        RU.takeMats(h.mats, F.need); h.gold -= F.gold; skillXp(h, 'smith', F.xp);
        const ok = R() < RU.forgeChance(F.n), broke = !ok && F.n >= RU.FORGE_BREAK && !ward;
        if (ok) { const nu = RU.upgradeItem(it, F.n); if (o.s) h.gear[o.s] = nu; else h.bag[i] = nu; }
        else if (broke) { if (o.s) delete h.gear[o.s]; else h.bag[i] = null; }
        else if (ward && F.n >= RU.FORGE_BREAK) { if (--h.mats.ward <= 0) delete h.mats.ward; }
        send(id, { t: 'forged', n: F.n, ok: ok ? 1 : 0, broke: broke ? 1 : 0, ward: !ok && ward ? 1 : 0, name: it.name, xp: RU.skillGain('smith', h.cls, F.xp) }); break;
      }
      case 'salvage': { // the smith takes an item from the bag apart into Forge ore (o.sure: the player said yes, needed for rare and up and forged items)
        const it = h.bag[i]; if (!inTown) return no('Stand by the blacksmith in Millbrook'); if (!it) return no();
        if (RU.salvageAsk(it) && !o.sure) return no('Confirm first');
        const got = RU.salvageGet(it); h.mats ||= {};
        if (Object.entries(got).some(([m, n]) => (h.mats[m] || 0) + n > RU.MAT_MAX)) return no('Your pouch is full');
        h.bag[i] = null; addMats(h, got); send(id, { t: 'salvaged', name: it.name, got }); break;
      }
      case 'reeve': case 'buyember': case 'buyward': { // the Reeve (world.json: a person with shop 'embers'), never in the Wild Marches; you stand by him
        const a = (P && P.a) || '0_0';
        if (!P || RU.WILD.AREAS.includes(a) || !(people[a] || []).some(N => N.shop === 'embers' && hyp(P.x - N.x, P.z - N.z) <= RU.REEVE_R)) return no('Stand by the Reeve');
        if (o.a === 'reeve') { // hand in every carried ember: they are stored (and safe) from now on
          const n = Math.min((h.mats && h.mats.ember) || 0, RU.EMBER_MAX - (h.embers || 0)); if (n <= 0) return no((h.mats && h.mats.ember) ? 'The Reeve cannot keep more embers' : 'You carry no embers');
          h.embers = (h.embers || 0) + n; if ((h.mats.ember -= n) <= 0) delete h.mats.ember; break;
        }
        if (o.a === 'buyward') { // a Wardstone for WARD_COST stored embers, into the materials pouch
          if ((h.embers || 0) < RU.WARD_COST) return no('Not enough stored embers');
          h.mats ||= {}; if ((h.mats.ward || 0) >= RU.MAT_MAX) return no();
          h.embers -= RU.WARD_COST; h.mats.ward = (h.mats.ward || 0) + 1; break;
        }
        const E = RU.EMBER_ITEMS.find(E => E.k === o.k), f = free(); if (!E) return no();
        if (E.cls && E.cls !== h.cls) return no('Another class wears that');
        if ((h.embers || 0) < E.cost) return no('Not enough stored embers');
        if (f < 0) return no('Your bag is full');
        h.embers -= E.cost; h.bag[f] = RU.emberItem(E.k, h.lvl, h.itemId++); break;
      }
      case 'dev': { // test tools, only for a hero played with a developer's key; every use goes in the server log
        if (!H.dev) return no();
        const n = Number.isFinite(o.n) ? Math.round(o.n) : 0;
        console.log('dev', h.name, o.v, n);
        if (o.v === 'lvl') { h.lvl = Math.max(1, Math.min(RU.MAXLV, n)); h.xp = 0; if (Object.values(h.tal).reduce((a, b) => a + b, 0) > h.lvl - 1) h.tal = {}; for (const s of RU.SLOT_KEYS) { const it = h.gear[s], f = free(); if (it && RU.wearBlock(it, h.cls, h.lvl) && f >= 0) { h.bag[f] = it; delete h.gear[s]; } } } // gear above the new level goes into the bag (while there is room)
        else if (o.v === 'gold') h.gold = Math.max(0, Math.min(1e7, h.gold + n));
        else if (o.v === 'item' || o.v === 'cset') { const f = free(); if (f < 0) return no('Your bag is full'); h.bag[f] = o.v === 'cset' ? RU.classSetDrop(R, h.cls, h.lvl, h.itemId++) : newItem(H, Math.max(0, Math.min(4, n)), h.lvl); }
        else if (o.v === 'sk') { const L = Math.max(1, Math.min(RU.SKILL_MAX, n)); h.sk = {}; if (L > 1) for (const k of RU.SKILL_IDS) h.sk[k] = RU.skillXpAt(L); }
        else if (o.v === 'mats') addMats(h, Object.fromEntries(RU.MAT_IDS.map(k => [k, 25])));
        else if (o.v === 'pots') for (const k of ['hp1', 'hp2', 'mp', 'ret']) h.pots[k] = 20;
        else if (o.v === 'embers') h.embers = Math.min(RU.EMBER_MAX, (h.embers || 0) + 50);
        else if (o.v === 'hours') for (const a in h.homes || {}) h.homes[a].t -= Math.max(0, Math.min(48, n)) * 3600; /* the houses fill as if n hours went by */
        else if (o.v === 'respawn') { H.nodes.clear(); respawn((P && P.a) || '0_0'); } // your gathering spots grow back, the camps of this area wake again
        else return no();
        break;
      }
      case 'mk': { // the Market Board (market.js, rules MARKET_*), only standing by it in Millbrook. An item always leaves where it was first: the hero is
        // written before the board when it offers (a crash loses an offer, never makes two), the board before the hero when it sells or hands out mail
        if (!inTown || !RU.marketNear(P.x, P.z)) return no('Stand by the Market Board');
        const sid = tag(H.code), now = clock(), v = o.v;
        try {
          MK.tick(now);
          if (v === 'see') return send(id, MK.view(sid, o.f, now));
          if (v === 'list') {
            const it = h.bag[i], p = o.p; if (!it) return no();
            if (!Number.isInteger(p) || p < 1 || p > RU.MARKET_MAX) return no('Ask 1 to 10,000,000 gold');
            if (MK.mine(sid).length >= RU.MARKET_N) return no(`You already have ${RU.MARKET_N} items on the board`);
            if (MK.peek(sid).n >= RU.MARKET_MAIL) return no('Pick up your mail at the board first');
            const fee = RU.marketFee(p); if (h.gold < fee) return no(`Offering it costs ${fee} gold`);
            h.gold -= fee; h.bag[i] = null; H.dirty = true; write(H);
            try { MK.list(sid, h.name, safeItem(it), p, now); } catch (e) { h.gold += fee; h.bag[i] = it; write(H); throw e; } /* the board could not keep it: the hero gets it back */
          } else if (v === 'buy') {
            const L = Number.isInteger(o.k) ? MK.get(o.k) : null, f = free();
            if (!L) return no('That offer is gone: someone bought it, or it was taken back');
            if (L.sid === sid) return no('That is your own offer');
            if (L.p !== o.p) return no('The price is not what you saw');
            if (h.gold < L.p) return no('Not enough gold');
            if (f < 0) return no('Your bag is full');
            const got = MK.sold(L, sid); h.gold -= L.p; h.bag[f] = { ...safeItem(L.it), id: h.itemId++ }; H.dirty = true; write(H);
            for (const [pid, S] of sessions) if (S !== H && tag(S.code) === L.sid) send(pid, { t: 'mkn', m: `${L.it.name} sold on the Market Board: ${got} gold waits for you there` });
          } else if (v === 'back') {
            const L = Number.isInteger(o.k) ? MK.get(o.k) : null; if (!L || L.sid !== sid) return no('That offer is gone'); MK.back(L);
          } else if (v === 'mail') {
            const got = MK.collect(sid, h.bag.filter(x => !x).length), full = MK.peek(sid).n > 0;
            if (full) send(id, { t: 'mkn', m: 'Your bag is full: the rest of your mail waits on the board' });
            if (!got.g && !got.its.length) return send(id, MK.view(sid, o.f, now)); /* nothing picked up: no hero to write or send */
            h.gold += got.g; for (const it of got.its) h.bag[free()] = { ...safeItem(it), id: h.itemId++ }; H.dirty = true; write(H);
          } else return;
        } catch (e) { console.log('market failed', e.message); return no('The Market Board is closed for a moment'); }
        send(id, MK.view(sid, o.f, now)); break;
      }
      case 'road': { // the toll-keeper by a gate opens the road to area o.to for good (from the area you stand in, next to it on the map)
        const to = typeof o.to === 'string' ? o.to : '', w = P ? RU.roadWhyNot(h.roads, P.a || '0_0', to, h.lvl, h.gold) : 'Stand by the toll-keeper'; if (w) return no(w);
        h.gold -= RU.roadCost(to); (h.roads ||= []).push(to); break;
      }
      case 'home': { // the resident of the area you stand in builds your house there, or makes it a level bigger (rules.js HOMES); you stand by them
        const a = (P && P.a) || '0_0', Q = RU.HOMES[a];
        if (!P || !Q || hyp(P.x - Q.x, P.z - Q.z) > RU.HOME_R) return no(Q ? `Stand by ${Q.who}` : 'Nobody here builds a house');
        h.homes ||= {}; h.mats ||= {}; const w = RU.homeWhyNot(h.homes, h.roads, a, h.gold, h.mats); if (w) return no(w);
        const L = RU.homeLv(h.homes, a), N = Q.lv[L], t = clock();
        h.gold -= N.gold; RU.takeMats(h.mats, N.need); h.homes[a] = { lv: L + 1, t, got: L ? RU.homeStore(a, h.homes[a], t, true) : {} }; break; /* what waited stays in store */
      }
      case 'collect': { // the Storehouse in Millbrook: what your houses sent, as much as the pouch holds (the rest stays in store)
        if (!inTown) return no('The Storehouse is in Millbrook');
        const t = clock(), got = {}, after = {}; h.mats ||= {};
        for (const a of Object.keys(h.homes || {})) { const s = RU.homeStore(a, h.homes[a], t, true), left = {};
          for (const m in s) { const n = Math.max(0, Math.min(Math.floor(s[m]), RU.MAT_MAX - (h.mats[m] || 0) - (got[m] || 0))); if (n) got[m] = (got[m] || 0) + n; const r = Math.floor((s[m] - n) * 1000) / 1000; if (r > 0) left[m] = r; }
          after[a] = left; }
        if (!Object.keys(got).length) return no(Object.values(after).some(L => Object.values(L).some(v => v >= 1)) ? 'Your pouch is full' : 'Nothing has come in yet');
        for (const a in after) { h.homes[a].t = t; h.homes[a].got = after[a]; }
        addMats(h, got); send(id, { t: 'homegot', got }); break;
      }
      case 'keep': keep(h, o, H.dev); H.dirty = true; H.seen = clock(); return; // no need to echo
      default: return;
    }
    changed(H); if (trades.size) trTouch(H);
  }

  const heroOf = id => { const H = sessions.get(id); return H ? H.h : null; }; // the hero a player plays, to check their hits
  const isDev = id => { const H = sessions.get(id); return !!(H && H.dev); };
  return { hello, act, bye, forget, onKill, flushAll, heroOf, isDev, owns: code => heroes.has(code), count: () => heroes.size, market: MK };
};
