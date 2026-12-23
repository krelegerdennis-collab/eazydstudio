// Wyvern Me Crazy: fast checks that every pull request must pass (run from the repo root: node .github/wyvern/check.mjs)
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const DEV = 'dev-ab61133ab2a1/poldergeist', PLAY = 'poldergeist/play', SRV = 'dev-ab61133ab2a1/poldergeist-server';
const fails = [];
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) fails.push(msg); };
const read = f => readFileSync(f);
const text = f => readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const walk = d => readdirSync(d).flatMap(n => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p).map(x => join(n, x)) : [n]; });

// 1. the game and server code parses
for (const f of [`${PLAY}/game3d.js`, `${PLAY}/models.js`, `${PLAY}/rules.js`, `${SRV}/hero.js`, `${SRV}/duel.js`, `${SRV}/server.js`, `${SRV}/world.js`, `${SRV}/rules.mjs`]) {
  let err = '';
  try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); } catch (e) { err = String(e.stderr || e.message).split('\n').slice(0, 4).join(' '); }
  ok(!err, `syntax ${f}${err ? ': ' + err : ''}`);
}

// every server file another one loads is copied into the server image
{ const cp = (text(`${SRV}/Dockerfile`).match(/^COPY (?!package)(.+) \.\/$/m) || [, ''])[1].split(' ');
  const need = new Set(['server.js']); for (const f of ['server.js', 'world.js', 'hero.js', 'duel.js']) for (const m of text(`${SRV}/${f}`).matchAll(/(?:require|import)\('\.\/([\w.]+?)(?:\.js)?'\)/g)) need.add(/\.\w+$/.test(m[1]) ? m[1] : m[1] + '.js');
  const miss = [...need].filter(f => !cp.includes(f)); ok(!miss.length, `server image has every server file${miss.length ? ': missing ' + miss.join(', ') : ''}`); }

// 2. client and server share one rules file
ok(text(`${PLAY}/rules.js`) === text(`${SRV}/rules.mjs`), 'rules.js (game) equals rules.mjs (server)');
// the Tourney Field's duel rings: the server's list (DUEL_RINGS) matches the duel marks of the tiles the game loads
{ const m = /export const DUEL_RINGS = (\{.*\});/.exec(text(`${DEV}/rules.js`)), RINGS = m ? new Function('return ' + m[1])() : null, FAR = +(/FAR: (\d+)/.exec(text(`${DEV}/rules.js`)) || [])[1];
  ok(!!RINGS, 'rules.js has DUEL_RINGS');
  const tiles = readdirSync(`${DEV}/tiles`).filter(t => existsSync(`${DEV}/tiles/${t}/tile.json`)), seen = {};
  for (const t of tiles) { const ms = (JSON.parse(text(`${DEV}/tiles/${t}/tile.json`)).marks || []).filter(k => k.duel === true); if (ms.length) seen[t] = ms.map(k => [k.x, k.z, k.r]); }
  const want = Object.fromEntries(Object.entries(RINGS || {}).map(([t, L]) => [t, L.map(([x, z]) => [x, z, FAR / 2])]));
  const key = o => JSON.stringify(Object.keys(o).sort().map(t => [t, o[t].map(v => v.join(',')).sort()]));
  ok(key(seen) === key(want), `duel rings in the tiles match DUEL_RINGS (${Object.values(seen).flat().length} rings, r = DUEL.FAR / 2)`); }
// the Wild Marches: ember gear keys are their names with dashes (the art tools derive them that way); every WILD area is a tile the server knows, its zones say the Wild levels wildAt gives at its west and east edge,
// and every Reeve (a tile person with shop 'embers') stands outside the Marches and is in the server's world.json at the same spot
{ const RU = await import('../../' + DEV + '/rules.js'), W = JSON.parse(text(`${SRV}/world.json`)), tiles = readdirSync(`${DEV}/tiles`).filter(t => existsSync(`${DEV}/tiles/${t}/tile.json`));
  ok(RU.EMBER_ITEMS.every(E => E.k === E.n.toLowerCase().replace(/'/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')), 'every ember item key is its name with dashes');
  const miss = RU.WILD.AREAS.filter(t => !tiles.includes(t) || !(W.areas || {})[t]); ok(!miss.length, `every WILD area is a tile in world.json${miss.length ? ': missing ' + miss.join(', ') : ''}`);
  const bad = RU.WILD.AREAS.filter(t => tiles.includes(t)).filter(t => { const w = [RU.wildAt(t, -180), RU.wildAt(t, 180)]; return !(JSON.parse(text(`${DEV}/tiles/${t}/tile.json`)).zones || []).every(Z => Array.isArray(Z.wild) && Z.wild[0] === w[0] && Z.wild[1] === w[1]); });
  ok(!bad.length, `the zones of the WILD tiles match wildAt${bad.length ? ': ' + bad.join(', ') : ''}`);
  const reeves = tiles.flatMap(t => (JSON.parse(text(`${DEV}/tiles/${t}/tile.json`)).npcs || []).filter(n => n.shop === 'embers').map(n => ({ t, ...n })));
  ok(reeves.length > 0 && reeves.every(n => !RU.WILD.AREAS.includes(n.t) && !RU.wildAt(n.t, n.x)), `every Reeve stands outside the Wild Marches (${reeves.map(n => n.t).join(', ') || 'none'})`);
  const lost = reeves.filter(n => !((W.areas || {})[n.t] && (W.areas[n.t].npcs || []).some(N => N.shop === 'embers' && N.id === n.id && Math.hypot(N.x - n.x, N.z - n.z) < .01)));
  ok(!lost.length, `world.json knows every Reeve${lost.length ? ': run tools/world-dump.js (' + lost.map(n => n.t).join(', ') + ')' : ''}`); }

// 3. the dev copy and the live copy of the game are the same (index.html aside: the live one is a redirect)
const devFiles = walk(DEV).filter(f => f !== 'index.html').sort(), playFiles = walk(PLAY).filter(f => f !== 'index.html').sort();
ok(JSON.stringify(devFiles) === JSON.stringify(playFiles), `same file list in ${DEV} and ${PLAY}`);
for (const f of devFiles) if (existsSync(join(PLAY, f))) {
  const a = read(join(DEV, f)), b = read(join(PLAY, f));
  const same = /\.(js|mjs|json|html|css|txt)$/.test(f) ? text(join(DEV, f)) === text(join(PLAY, f)) : a.equals(b);
  if (!same) ok(false, `dev and live differ: ${f}`);
}
ok(true, `${devFiles.length} game files compared`);

// 4. /wyvern/ is the dev page plus its <base> line; the old address redirects there
const dev = text(`${DEV}/index.html`).split('\n'), wy = text('wyvern/index.html').split('\n');
const bi = wy.findIndex(l => l.includes('<base href="../poldergeist/play/">'));
ok(bi > 0, 'wyvern/index.html has <base href="../poldergeist/play/">');
ok(bi > 0 && wy.filter((l, i) => i !== bi && i !== bi - 1).join('\n') === dev.join('\n'), 'wyvern/index.html = dev index.html + base lines');
const old = text(`${PLAY}/index.html`);
ok(/location\.replace\('\.\.\/\.\.\/wyvern\/'/.test(old), 'poldergeist/play/ redirects to /wyvern/');

// 5. things that must never be in the public site
const tracked = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n').filter(f => /\.(html|js|mjs|json|md|txt|xml)$/.test(f) && !f.startsWith('.github/'));
const bad = [[/hello@eazydstudio\.com/, 'hello@eazydstudio.com (this mailbox does not exist)'], [/discord(app)?\.com\/api\/webhooks\//, 'a Discord webhook URL']];
for (const [re, what] of bad) { const hit = tracked.filter(f => existsSync(f) && re.test(readFileSync(f, 'utf8'))); ok(!hit.length, `no ${what}${hit.length ? ' in ' + hit.join(', ') : ''}`); }
ok(!tracked.some(f => /(^|\/)HANDOFF/i.test(f)), 'no HANDOFF files');

// 6. item icons: icons.json matches the atlas; items without an icon only give a note (they show their old glyph)
{
  let J = null; try { J = JSON.parse(text(`${PLAY}/icons/icons.json`)); } catch (e) { /* reported below */ }
  ok(!!J && J.cols > 0 && J.rows > 0 && J.cell > 0 && J.keys && typeof J.keys === 'object', 'icons/icons.json is valid');
  if (J) {
    const png = read(`${PLAY}/icons/icons.png`), w = png.readUInt32BE(16), h = png.readUInt32BE(20);
    ok(w === J.cols * J.cell && h === J.rows * J.cell, `icon atlas is ${J.cols}x${J.rows} cells of ${J.cell}px (${w}x${h})`);
    ok(Object.values(J.keys).every(i => Number.isInteger(i) && i >= 0 && i < J.cols * J.rows), 'every icon index fits in the atlas');
    const RU = await import('../../' + PLAY + '/rules.js'), slug = s => s.toLowerCase().replace(/'/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    const want = [...RU.BASES.map(B => slug(B.n)), ...Object.values(RU.CLASS_START).map(S => slug(S.name)), ...RU.LEGENDARIES.map(L => slug(L.n)), ...RU.SETS.flatMap(S => S.pieces.map(P => slug(P.n))),
      ...RU.CLASS_SETS.flatMap(S => S.pieces.map(P => `cs_${S.id}_${P.slot}`)), ...RU.POTS.map(P => 'pot_' + P.id), ...RU.MAT_IDS.map(m => 'mat_' + m), ...RU.EMBER_ITEMS.map(E => slug(E.n))];
    const miss = want.filter(k => !(k in J.keys));
    console.log(`note ${want.length - miss.length}/${want.length} items have an icon${miss.length ? '; no icon yet (old glyph): ' + miss.join(', ') : ''}`);
  }
}

// 7. damage balance: the best rolled gear (Man-at-Arms, Might, Spade and Gut 5) kills a normal monster of its level in a Smash or two, never in one plain hit;
// new items keep at most one damage affix, only on the damage slots; the item migration never raises a stat
{ const RU = await import(new URL(`../../${DEV}/rules.js`, import.meta.url));
  let s = 7; const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (const L of [10, 30, 50]) { const best = {};
    for (let i = 0; i < 3000; i++) for (const rar of [2, 3, 4]) { const it = RU.makeItem(R, rar, L, i), st = it.stats, w = (st.dmg || 0) * 3 + (st.dmgPct || 0) + (st.fire || 0) * .5; if (!best[it.slot] || w > best[it.slot].w) best[it.slot] = { w, it }; }
    const h = { cls: 'turf', lvl: L, tal: { spade: 5, gut: 5 }, buffs: { might: Infinity }, gear: Object.fromEntries(Object.entries(best).map(([k, v]) => [k, v.it])) };
    const hit = RU.dmgOf(RU.HIT.melee.hi, RU.hitStats(h, 1e12), L, false, 5) * RU.MELEE_MUL.turf, mon = 40 * (1 + (L - 1) * .32);
    ok(hit < mon && hit * RU.FIN_MUL < 1.7 * mon, `balance L${L}: best-gear hit ${(hit / mon).toFixed(2)}x, Smash ${(hit * RU.FIN_MUL / mon).toFixed(2)}x a normal monster (under 1x and 1.7x)`); }
  let bad = 0, rose = 0;
  for (let i = 0; i < 5000; i++) { const it = RU.makeItem(R, i % 3, 1 + i % 50, i), dk = Object.keys(it.stats).filter(k => RU.DMG_KEYS.includes(k) && !RU.BASES.some(B => B.slot === it.slot && B.imp[k]));
    if (dk.length > 1 || (dk.length && !RU.DMG_SLOTS.includes(it.slot))) bad++;
    const old = { ...it, stats: { ...it.stats, dmgPct: 300, fire: 300, dmg: 300 } }, was = { ...old.stats }; RU.migrateItem(old); for (const k in old.stats) if (old.stats[k] > was[k]) rose++; }
  ok(!bad, `new items: at most one damage affix, only on ${RU.DMG_SLOTS.join('/')}${bad ? ` (${bad} break it)` : ''}`);
  ok(!rose, `item migration never raises a stat${rose ? ` (${rose} rose)` : ''}`);
  // ember gear bought before the new curve (percent stats on ilvlScale) lands on what the Reeve sells now
  let off = 0; for (const E of RU.EMBER_ITEMS) for (const L of [1, 10, 30, 50]) { const now = RU.emberItem(E.k, L, 1), old = { ...now, stats: { ...now.stats } };
    for (const k of RU.PCT_KEYS) if (E.stats[k]) old.stats[k] = Math.max(1, Math.round(E.stats[k] * RU.ilvlScale(L)));
    RU.migrateItem(old); for (const k in now.stats) if (old.stats[k] !== now.stats[k]) off++; }
  ok(!off, `old ember gear migrates to the new ember gear${off ? ` (${off} stats differ)` : ''}`); }

// 8. a player without a server hero (looseHero) never hits harder than a real hero in the reference gear; in a duel the server cuts every hit to
// DUEL.HIT of the other's duel HP and all hits in any second to DUEL.SEC (the real duel.js, each class at level 50 spamming every hit it has)
{ const RU = await import(new URL(`../../${SRV}/rules.mjs`, import.meta.url)), startDuels = createRequire(import.meta.url)(`../../${SRV}/duel.js`);
  let worse = 0; for (const c of ['turf', 'herb', 'poach']) for (let lv = 1; lv <= 50; lv++) { const L = RU.looseHero(c, lv), B = { cls: c, lvl: lv, tal: { spade: 5, gut: 5, after: 5, kaars: 5 }, buffs: { might: Infinity }, gear: RU.BEST_GEAR(c, lv) };
    for (const k in RU.HIT) if (RU.hitAllowed(L, k) && RU.hitMax(L, k, 1e12) > RU.hitMax(B, k, 1e12)) worse++; }
  ok(!worse, `looseHero never above a real hero in the reference gear${worse ? ` (${worse} hits above)` : ''}`);
  const now0 = Date.now; let T = 1e6; Date.now = () => T * 1000;
  try { for (const c of ['turf', 'herb', 'poach']) {
    const H = { A: { cls: c, lvl: 50, tal: { spade: 5, gut: 5, after: 5, kaars: 5 }, buffs: { might: Infinity }, gear: RU.BEST_GEAR(c, 50) }, B: { cls: 'herb', lvl: 50, tal: {}, buffs: {}, gear: {} } }, hits = [];
    const players = new Map([['A', { a: '0_0', x: 0, z: 0 }], ['B', { a: '0_0', x: 3, z: 0 }]]), S = startDuels({ RU, players, heroes: { heroOf: id => H[id] }, pub: o => { if (o.t === 'ph') hits.push([T, o.d]); } });
    S.onPresence('A'); S.onPresence('B'); S.onMsg('A', { t: 'dq', to: 'B' }, '0_0'); S.onMsg('B', { t: 'da', to: 'A' }, '0_0'); T += RU.DUEL.GO + .01;
    for (let i = 0; i < 90; i++) { T += 1 / 30; S.onPresence('A'); S.onPresence('B'); for (const k in RU.HIT) if (RU.hitAllowed(H.A, k)) S.onMsg('A', { t: 'pd', to: 'B', k, d: 1e9 }, '0_0'); }
    const mx = RU.duelHp(H.B), big = Math.max(0, ...hits.map(h => h[1])), sec = Math.max(0, ...hits.map(h => hits.filter(x => x[0] > h[0] - 1 && x[0] <= h[0]).reduce((n, x) => n + x[1], 0)));
    ok(hits.length > 0 && big <= mx * RU.DUEL.HIT && sec <= mx * RU.DUEL.SEC, `duel caps (${c} at level 50 on a bare level-50 Alchemist): biggest hit ${big} of ${mx}, worst second ${sec}`); }
  } finally { Date.now = now0; } }

// 9. bosses: every boss kind has its own life in the rules (BOSS_HP), game and server spawn it with monHp, and both cut a hit on a boss to BOSS_HIT
{ const RU = await import(new URL(`../../${SRV}/rules.mjs`, import.meta.url)), W = JSON.parse(text(`${SRV}/world.json`));
  const miss = Object.entries(W.kinds).filter(([k, K]) => K.boss && !(RU.BOSS_HP[k] > 0)).map(([k]) => k); ok(!miss.length, `every boss kind has BOSS_HP${miss.length ? ': missing ' + miss.join(', ') : ''}`);
  ok(/RU\.monHp\(/.test(text(`${DEV}/game3d.js`)) && /RU\.monHp\(/.test(text(`${SRV}/world.js`)), 'game and server spawn monsters with monHp');
  ok(/RU\.bossHitCap\(/.test(text(`${DEV}/game3d.js`)) && /RU\.bossHitCap\(/.test(text(`${SRV}/world.js`)), 'game and server cut a hit on a boss to bossHitCap'); }

// 10. gold and the class shops: set prices, GOLD_MUL on loot and item values; the real hero.js sells a set piece only by the shop of that class,
// not above your level, and for CSET_OTHER more to another class; Wubbe and the shop panel no longer use the old price list
{ const RU = await import(new URL(`../../${SRV}/rules.mjs`, import.meta.url)), startHeroes = createRequire(import.meta.url)(`../../${SRV}/hero.js`);
  ok(RU.SET_PRICE.join() === '150,1500,5000' && RU.GOLD_MUL === .25, `set prices ${RU.SET_PRICE.join('/')}, GOLD_MUL ${RU.GOLD_MUL}`);
  ok(RU.itemValue({ cs: 1, t: 2 }) === Math.round(1500 / 4 * .25) && RU.itemValue({ rar: 0, stats: { armor: 7 } }) === Math.round(12 * .25), 'itemValue is a quarter (a set piece and a common item)');
  let g = 0, s = 1; const R = () => (s = (s * 16807) % 2147483647) / 2147483647; for (let i = 0; i < 20000; i++) for (const d of RU.lootRoll(R, { lv: 10 }, 0)) g += d.gold || 0;
  let z = 0; for (let i = 0; i < 20000; i++) for (const d of RU.lootRoll(R, { lv: 1 }, 0)) if (d.gold !== undefined && d.gold < 1) z++;
  ok(!z, `no gold drop below 1 on 20,000 level-1 kills (${z})`);
  ok(g / 20000 > 3 && g / 20000 < 4.2, `gold per plain level-10 kill: ${(g / 20000).toFixed(2)} (about 14 before GOLD_MUL)`);
  ok(RU.CSET_SHOPS.map(S => S.cls).sort().join() === 'herb,poach,turf' && RU.CSET_SHOPS.every(S => RU.csetNear(S.cls, ...RU.csetPos(S))), 'one class shop per class, each where csetNear finds it');
  const tmp = (await import('node:fs')).mkdtempSync(join((await import('node:os')).tmpdir(), 'wyv-')); (await import('node:fs')).mkdirSync(join(tmp, 'saves'));
  const out = [], players = new Map(), HS = startHeroes({ RU, aedes: { publish: (m, cb) => { out.push(JSON.parse(m.payload)); cb && cb(); } }, TOP: 't/', DATA: tmp, players, allowNew: () => true, importUntil: 0 });
  const buy = (cls, lvl, gold, set, at) => { const id = 'p' + Math.random(), tok = 'a'.repeat(20) + Math.floor(Math.random() * 1e9); players.set(id, at); HS.hello(id, { tok, fresh: { name: 'Tester', cls } }, '127.0.0.1');
    const h = HS.heroOf(id); h.lvl = lvl; h.gold = gold; out.length = 0; HS.act(id, { a: 'buyset', k: set, s: 'head' }); const err = out.find(m => m.t === 'herr');
    return { paid: gold - h.gold, got: h.bag.some(it => it && it.set === set), err: err && err.m }; };
  const at = cls => { const [x, z] = RU.csetPos(RU.CSET_SHOPS.find(S => S.cls === cls)); return { a: '0_0', x: x * .9, z: z * .9 }; };
  for (const S of RU.CSET_SHOPS) { const T1 = RU.CLASS_SETS.find(C => C.cls === S.cls && C.t === 1), r = buy(S.cls, 5, 1000, T1.id, at(S.cls));
    ok(r.got && r.paid === 150, `${S.n}: a ${S.cls} buys tier 1 for 150 (paid ${r.paid})`); }
  const T2 = RU.CLASS_SETS.find(C => C.cls === 'turf' && C.t === 2), T1h = RU.CLASS_SETS.find(C => C.cls === 'herb' && C.t === 1);
  let r = buy('turf', 5, 99999, T2.id, at('turf')); ok(!r.got && r.paid === 0, `tier 2 is refused below level ${T2.req}`);
  r = buy('turf', 5, 1000, T1h.id, at('herb')); ok(r.got && r.paid === Math.round(150 * RU.CSET_OTHER), `another class pays +25% (paid ${r.paid})`);
  r = buy('herb', 5, 1000, T1h.id, at('turf')); ok(!r.got && r.paid === 0 && /Alchemist/.test(r.err || ''), `a set is only sold by its own shop (${r.err})`);
  r = buy('herb', 5, 1000, T1h.id, { a: '0_0', x: 0, z: 0 }); ok(!r.got && r.paid === 0, 'not from the well in the middle of the plaza');
  r = buy('herb', 5, 1000, T1h.id, { ...at('herb'), a: '0_1' }); ok(!r.got && r.paid === 0, 'not in another area at the same spot');
  (await import('node:fs')).rmSync(tmp, { recursive: true, force: true });
  ok(!/SET_PRICE/.test(text(`${DEV}/game3d.js`)) && !/SET_PRICE/.test(text(`${SRV}/hero.js`)), 'game and server price sets with setPrice only'); }

// 11. the XP curve: below level 20 as before; from 20 each level costs 8% more per level above 19. Counted in kills of a monster of your own level
// (monster XP grows 40% a level), the road to 20 stays the same and the road to 50 about doubles; a saved hero with more XP than its level holds is cut
{ const RU = await import(new URL(`../../${SRV}/rules.mjs`, import.meta.url)), startHeroes = createRequire(import.meta.url)(`../../${SRV}/hero.js`), fs = await import('node:fs');
  const old = l => Math.round(100 * l ** 1.5 + 60), bad = [];
  for (let l = 1; l < 50; l++) { const want = l < 20 ? old(l) : Math.round((100 * l ** 1.5 + 60) * (1 + (l - 19) * .08)); if (RU.xpNeed(l) !== want) bad.push(l); }
  ok(!bad.length && RU.xpNeed(30) / old(30) > 1.87 && RU.xpNeed(30) / old(30) < 1.89 && RU.xpNeed(49) / old(49) > 3.39 && RU.xpNeed(49) / old(49) < 3.41, `xpNeed table 1-49${bad.length ? ': wrong at ' + bad.join(', ') : ''} (level 30 x${(RU.xpNeed(30) / old(30)).toFixed(2)}, level 49 x${(RU.xpNeed(49) / old(49)).toFixed(2)})`);
  const kills = (f, to) => { let s = 0; for (let l = 1; l < to; l++) s += f(l) / (1 + (l - 1) * .4); return s; }, r20 = kills(RU.xpNeed, 20) / kills(old, 20), r30 = kills(RU.xpNeed, 30) / kills(old, 30), r50 = kills(RU.xpNeed, 50) / kills(old, 50);
  ok(r20 === 1 && r30 > 1.19 && r30 < 1.25 && r50 > 1.99 && r50 < 2.07, `kills to level 20 x${r20.toFixed(2)}, to 30 x${r30.toFixed(2)}, to 50 x${r50.toFixed(2)} (plan: x1.00, about x1.25, about x2.03)`);
  const tmp = fs.mkdtempSync(join((await import('node:os')).tmpdir(), 'wyv-')), tok = 'b'.repeat(24); fs.mkdirSync(join(tmp, 'saves'));
  const mk = () => startHeroes({ RU, aedes: { publish: (m, cb) => cb && cb() }, TOP: 't/', DATA: tmp, players: new Map(), allowNew: () => true, importUntil: 0 }), HS = mk();
  HS.hello('p1', { tok, fresh: { name: 'Tester', cls: 'herb' } }, '127.0.0.1'); fs.writeFileSync(join(tmp, 'saves', tok + '.json'), JSON.stringify({ ...HS.heroOf('p1'), lvl: 30, xp: 10 ** 7 }));
  const HS2 = mk(); HS2.hello('p2', { tok }, '127.0.0.1'); const h2 = HS2.heroOf('p2');
  ok(h2 && h2.lvl === 30 && h2.xp === RU.xpNeed(30) - 1, `a saved hero with too much XP loads cut to xpNeed - 1 (level ${h2 && h2.lvl}, XP ${h2 && h2.xp})`);
  fs.rmSync(tmp, { recursive: true, force: true }); }

// 12. the Forge: every item +1 to +15 (7% a step), ore per rarity, the chance table, destroyed from +10 unless a Wardstone guards it.
// The real hero.js rolls: 10,000 attempts per step from +6 land within 2.5% of the table (5 standard deviations: no chance failures); old class-set +1/+2/+3 become +2/+3/+5 once
{ const RU = await import(new URL(`../../${SRV}/rules.mjs`, import.meta.url)), startHeroes = createRequire(import.meta.url)(`../../${SRV}/hero.js`), fs = await import('node:fs');
  let s = 7; const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
  let ore = 0; for (let n = 1; n <= 15; n++) ore += Math.ceil(1.5 * n);
  const com = RU.makeItem(R, 0, 10, 1), cs1 = RU.classSetPiece(null, 'turf', 1, 'head', 2, 0), emb = RU.upgradeItem(RU.emberItem('ember-charm', 30, 3), 14);
  ok(ore === 184 && JSON.stringify(RU.forgeNeed(com).need) === '{"peat":2}' && RU.forgeNeed(cs1).lv === 20 && JSON.stringify(RU.forgeNeed(cs1).need) === '{"blackiron":2,"starmetal":1}'
    && RU.forgeNeed(emb).lv === 30 && JSON.stringify(RU.forgeNeed(emb).need) === '{"starmetal":23,"ember":8}' && RU.forgeNeed(RU.upgradeItem(com, 15)) === null, `Forge costs: ${ore} core ore from +0 to +15, set and ember extras, nothing past +15`);
  ok([1, 2, 3, 4, 5].every(n => RU.forgeChance(n) === 1) && RU.FORGE_CHANCE.slice(6).join() === '0.85,0.75,0.65,0.55,0.5,0.45,0.4,0.35,0.3,0.25', 'Forge chance table: +1 to +5 always, +6 85% down to +15 25%');
  const bad = [];
  for (const it of [com, RU.makeItem(R, 1, 20, 4), RU.makeItem(R, 2, 30, 5), RU.makeItem(R, 3, 40, 6), RU.makeItem(R, 4, 20, 7), RU.emberItem('ember-charm', 30, 8)]) {
    let u = it; for (let n = 1; n <= 15; n++) u = RU.upgradeItem(u, n);
    const d = RU.upgradeItem(it, 15); if (JSON.stringify(u.stats) !== JSON.stringify(d.stats) || !/ \+15$/.test(u.name) || / \+\d+ \+/.test(u.name)) bad.push(it.name + ' (steps)');
    for (const n of [5, 10, 15]) { const x = RU.upgradeItem(it, n); for (const k in it.stats) if (x.stats[k] !== (RU.FLAGS.includes(k) ? 1 : Math.max(1, Math.round(it.stats[k] * (1 + n * .07))))) bad.push(`${it.name} +${n} ${k}`); }
    if (JSON.stringify(RU.upgradeItem(d, 0).stats) !== JSON.stringify(it.stats)) bad.push(it.name + ' (back to +0)'); }
  const c15 = RU.upgradeItem(cs1, 15); if (c15.stats.armor !== Math.round(cs1.stats.armor * 2.05) || c15.name !== cs1.name + ' +15') bad.push('class set +15');
  ok(!bad.length, `stats at +5/+10/+15 are 1.35/1.70/2.05x the stats before the Forge, for every rarity, never stacked${bad.length ? ': ' + bad.slice(0, 4).join('; ') : ''}`);
  const old = { bag: [RU.classSetPiece(null, 'turf', 1, 'head', 9, 1), RU.classSetPiece(null, 'turf', 1, 'chest', 10, 2)], stash: [], gear: { feet: RU.classSetPiece(null, 'turf', 1, 'feet', 11, 3) } };
  RU.forgeMigrate(old); const once = old.bag.map(it => it.up).join() + ',' + old.gear.feet.up; RU.forgeMigrate(old);
  ok(once === '2,3,5' && old.bag.map(it => it.up).join() + ',' + old.gear.feet.up === '2,3,5', `old class-set +1/+2/+3 become ${once}, and only once`);
  const tmp = fs.mkdtempSync(join((await import('node:os')).tmpdir(), 'wyv-')); fs.mkdirSync(join(tmp, 'saves'));
  const out = [], players = new Map(), HS = startHeroes({ RU, aedes: { publish: (m, cb) => { const o = JSON.parse(m.payload); if (o.t !== 'hero') out.push(o); cb && cb(); } }, TOP: 't/', DATA: tmp, players, allowNew: () => true, importUntil: 0, people: { '0_0': [{ shop: 'embers', x: 0, z: 5 }] } });
  HS.hello('f1', { tok: 'c'.repeat(24), fresh: { name: 'Tester', cls: 'turf' } }, '127.0.0.1'); players.set('f1', { a: '0_0', x: 0, z: 5 }); const h = HS.heroOf('f1');
  h.sk.smith = RU.SKILL_XP_MAX; const base = RU.makeItem(R, 0, 10, 77);
  const tryAt = (n, ward) => { h.bag[0] = RU.upgradeItem(base, n - 1); h.mats.peat = 999; h.gold = 1e6; if (ward) h.mats.ward = 5; out.length = 0; HS.act('f1', { a: 'upgrade', i: 0, ...(ward ? { ward: 1 } : {}) }); return out.find(m => m.t === 'forged'); };
  const off = [], brokeEarly = [];
  for (let n = 6; n <= 15; n++) { let k = 0, br = 0; for (let j = 0; j < 10000; j++) { const r = tryAt(n); if (r.ok) k++; if (r.broke) br++; if (r.broke && (h.bag[0] || r.ok)) brokeEarly.push(n); }
    if (Math.abs(k / 10000 - RU.forgeChance(n)) > .025) off.push(`+${n} ${(k / 100).toFixed(1)}%`); if (n < 10 && br) brokeEarly.push(n); if (n >= 10 && br !== 10000 - k) brokeEarly.push(n); }
  ok(!off.length && !brokeEarly.length, `server Forge: 10,000 attempts per step +6 to +15 within 2.5% of the table, destroyed only from +10${off.length ? ': ' + off.join(', ') : ''}${brokeEarly.length ? ' broke at ' + brokeEarly.slice(0, 3).join(',') : ''}`);
  let wb = 0, wu = 0; for (let j = 0; j < 2000; j++) { const r = tryAt(15, true); if (r.broke || !h.bag[0]) wb++; if (!r.ok) { if (h.mats.ward !== 4 || !r.ward) wu++; } else if (h.mats.ward !== 5) wu++; }
  ok(!wb && !wu, `with a Wardstone nothing breaks at +15 (${wb}), and the stone is used only when the attempt fails (${wu} wrong)`);
  const refuse = [], tryNo = (why, prep) => { h.bag[0] = RU.upgradeItem(base, 2); h.mats.peat = 999; h.gold = 1e6; h.sk.smith = RU.SKILL_XP_MAX; players.set('f1', { a: '0_0', x: 0, z: 5 }); prep(); out.length = 0; HS.act('f1', { a: 'upgrade', i: 0 }); if (out.some(m => m.t === 'forged') || h.bag[0].up !== 2) refuse.push(why); };
  tryNo('out of town', () => players.set('f1', { a: '0_0', x: 60, z: 0 })); tryNo('another area', () => players.set('f1', { a: '1_0', x: 0, z: 5 }));
  tryNo('no ore', () => { delete h.mats.peat; }); tryNo('no gold', () => { h.gold = 0; h.bag[0] = RU.upgradeItem(RU.makeItem(R, 2, 40, 78), 2); });
  tryNo('low Smithing', () => { h.sk.smith = 0; h.bag[0] = RU.upgradeItem(RU.makeItem(R, 2, 40, 79), 2); });
  h.bag[0] = RU.upgradeItem(base, 15); out.length = 0; HS.act('f1', { a: 'upgrade', i: 0 }); if (out.some(m => m.t === 'forged')) refuse.push('past +15');
  ok(!refuse.length, `the server refuses a Forge attempt out of town, in another area, without ore, gold or Smithing, and past +15${refuse.length ? ': not ' + refuse.join(', ') : ''}`);
  h.embers = 70; h.mats.ward = 0; delete h.mats.ward; HS.act('f1', { a: 'buyward' }); const w1 = h.mats.ward, e1 = h.embers; HS.act('f1', { a: 'buyward' });
  ok(w1 === 1 && e1 === 10 && h.mats.ward === 1 && h.embers === 10, `the Reeve sells a Wardstone for ${RU.WARD_COST} stored embers (ward ${w1}, embers left ${e1}), not without them`);
  const tok = 'd'.repeat(24); fs.writeFileSync(join(tmp, 'saves', tok + '.json'), JSON.stringify({ name: 'Old', cls: 'turf', lvl: 10, xp: 0, gold: 0, kills: 0, bag: [RU.classSetPiece(null, 'turf', 1, 'head', 5, 3)], gear: {}, stash: [], mats: { ward: 9 }, dmgv: 1 }));
  const HSo = startHeroes({ RU, aedes: { publish: (m, cb) => cb && cb() }, TOP: 't/', DATA: tmp, players: new Map(), allowNew: () => true, importUntil: Infinity }); /* an old cloud save only moves over while the move is open */
  HSo.hello('f2', { tok, import: 1 }, '127.0.0.1'); const h3 = HSo.heroOf('f2');
  const coat = RU.emberItem('reeves-coat', 30, 12), coat15 = RU.upgradeItem(coat, 15);
  ok(coat.stats.pvpDef > 0 && coat15.stats.pvpDef === coat.stats.pvpDef && coat15.stats.armor > coat.stats.armor, `the Forge leaves hero-against-hero stats alone (pvpDef ${coat.stats.pvpDef} at +0 and +15)`);
  h.bag[0] = RU.upgradeItem(RU.makeItem(R, 0, 10, 80), 3); h.bag[1] = RU.makeItem(R, 0, 10, 81); HS.act('f1', { a: 'junk' });
  ok(h.bag[0] && h.bag[0].up === 3 && !h.bag[1], 'selling junk keeps a forged common item');
  ok(h3 && h3.bag[0] && h3.bag[0].up === 5 && !(h3.mats && h3.mats.ward), `an old save loads: its class-set +3 is +${h3 && h3.bag[0] && h3.bag[0].up}, its Wardstones are not taken over`);
  fs.rmSync(tmp, { recursive: true, force: true }); }

// 13. Salvage and the Scroll of Return: what each rarity gives back (plus 25% of the core ore in a forged item), and the real hero.js
// refuses salvage out of town, for an empty slot, for rare and up or forged items without a yes, and when the pouch is full; the scroll costs 10 + 3 x level
{ const RU = await import(new URL(`../../${SRV}/rules.mjs`, import.meta.url)), startHeroes = createRequire(import.meta.url)(`../../${SRV}/hero.js`), fs = await import('node:fs');
  let s = 11; const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const com = RU.makeItem(R, 0, 10, 1), mag = RU.makeItem(R, 1, 10, 2), rare = RU.makeItem(R, 2, 10, 3), leg = RU.makeItem(R, 3, 10, 4), cs = RU.classSetPiece(null, 'turf', 1, 'head', 5, 0), emb = RU.emberItem('ember-charm', 30, 6);
  const J = it => JSON.stringify(RU.salvageGet(it));
  const base = [J(com), J(mag), J(rare), J(leg), J(cs), J(emb)].join(' ');
  ok(base === '{"peat":1} {"iron":1} {"blackiron":2} {"starmetal":1} {"blackiron":2} {"starmetal":1,"ember":5}', `salvage by rarity (a tier-1 class-set piece gives Black Iron): ${base}`);
  const cs2 = J(RU.classSetPiece(null, 'herb', 2, 'head', 6, 0)), cs3 = J(RU.classSetPiece(null, 'poach', 3, 'chest', 7, 0)), cs1u = J(RU.upgradeItem(cs, 6));
  ok(cs2 === '{"starmetal":1}' && cs3 === '{"starmetal":1}' && cs1u === '{"blackiron":10}', `class-set salvage: tier 2 ${cs2}, tier 3 ${cs3} keep Starmetal; tier 1 at +6 ${cs1u} (2 + 25% of the 33 Black Iron put in)`);
  const c10 = J(RU.upgradeItem(com, 10)), c15 = J(RU.upgradeItem(com, 15)), e5 = J(RU.upgradeItem(emb, 5)), c1 = J(RU.upgradeItem(com, 1));
  ok(c10 === '{"peat":22}' && c15 === '{"peat":47}' && e5 === '{"starmetal":7,"ember":5}' && c1 === '{"peat":1}', `forged items give the base plus 25% of the core ore put in, rounded down (+15 common: 1 + 46): common +1 ${c1}, +10 ${c10}, +15 ${c15}, ember +5 ${e5}`);
  const ret = RU.POTS.find(p => p.id === 'ret');
  ok(ret.price(1) === 13 && ret.price(20) === 70 && ret.price(50) === 160, `Scroll of Return: ${ret.price(1)} / ${ret.price(20)} / ${ret.price(50)} gold at level 1 / 20 / 50`);
  const tmp = fs.mkdtempSync(join((await import('node:os')).tmpdir(), 'wyv-')); fs.mkdirSync(join(tmp, 'saves'));
  const out = [], players = new Map(), HS = startHeroes({ RU, aedes: { publish: (m, cb) => { const o = JSON.parse(m.payload); if (o.t !== 'hero') out.push(o); cb && cb(); } }, TOP: 't/', DATA: tmp, players, allowNew: () => true, importUntil: 0 });
  HS.hello('s1', { tok: 'e'.repeat(24), fresh: { name: 'Salvor', cls: 'turf' } }, '127.0.0.1'); players.set('s1', { a: '0_0', x: 0, z: 5 }); const h = HS.heroOf('s1');
  const act = (i, sure) => { out.length = 0; HS.act('s1', { a: 'salvage', i, ...(sure ? { sure: 1 } : {}) }); return out.find(m => m.t === 'salvaged'); };
  const bad = [];
  h.bag[0] = RU.upgradeItem(com, 10); h.mats = {}; let r = act(0); if (r || !h.bag[0]) bad.push('forged common without a yes'); r = act(0, true); if (!r || h.bag[0] || h.mats.peat !== 22) bad.push('common +10');
  h.bag[4] = com; r = act(4); if (!r || h.bag[4] || h.mats.peat !== 23) bad.push('plain common needs no yes');
  if (act(0)) bad.push('empty slot');
  h.bag[1] = rare; if (act(1) || !h.bag[1]) bad.push('rare without a yes'); r = act(1, true); if (!r || h.bag[1] || h.mats.blackiron !== 2) bad.push('rare with a yes');
  h.bag[2] = com; players.set('s1', { a: '0_0', x: 60, z: 0 }); if (act(2) || !h.bag[2]) bad.push('out of town'); players.set('s1', { a: '1_0', x: 0, z: 5 }); if (act(2) || !h.bag[2]) bad.push('another area');
  players.set('s1', { a: '0_0', x: 0, z: 5 }); h.mats.peat = RU.MAT_MAX; if (act(2) || !h.bag[2] || h.mats.peat !== RU.MAT_MAX) bad.push('full pouch');
  h.mats.peat = 0; h.bag[3] = emb; r = act(3, true); if (!r || h.mats.starmetal !== 1 || h.mats.ember !== 5) bad.push('ember');
  ok(!bad.length, `server salvage: gives the ore, refuses an empty slot, rare and up or forged without a yes (a plain common needs none), out of town, another area and a full pouch${bad.length ? ': wrong for ' + bad.join(', ') : ''}`);
  h.gold = 1000; h.lvl = 20; const g0 = h.gold, p0 = h.pots.ret; HS.act('s1', { a: 'buy', k: 'ret' });
  ok(h.gold === g0 - 70 && h.pots.ret === p0 + 1, `the server sells a Scroll of Return for ${g0 - h.gold} gold at level 20`);
  fs.rmSync(tmp, { recursive: true, force: true }); }

// 14. tasks out in the wild: every tile person with a quest is in world.json at the same spot with the same task, asks for a kind the
// server counts (hero.js KINDS); every area from monster level 30 has at least one, whose monster lives in that area and who stands clear of the camps
{ const W = JSON.parse(text(`${SRV}/world.json`)), tiles = readdirSync(`${DEV}/tiles`).filter(t => existsSync(`${DEV}/tiles/${t}/tile.json`));
  const KINDS = JSON.parse(text(`${SRV}/hero.js`).match(/KINDS = (\[[^\]]*\])/)[1].replace(/'/g, '"')), bad = [], noQ = [];
  for (const t of tiles) {
    const A = (W.areas || {})[t]; if (!A) continue;
    const Q = (JSON.parse(text(`${DEV}/tiles/${t}/tile.json`)).npcs || []).filter(n => n.quest), lv = A.camps.filter(c => !c.dun).map(c => c.lv), hi = lv.length && Math.min(...lv) >= 30;
    for (const n of Q) {
      const N = (A.npcs || []).find(N => N.id === n.id), q = n.quest, here = A.camps.some(c => c.kinds.includes(q.kind));
      const near = Math.min(...A.camps.filter(c => !c.dun).map(c => Math.hypot(c.x - n.x, c.z - n.z)));
      if (!N || !N.quest || Math.hypot(N.x - n.x, N.z - n.z) > .01 || ['kind', 'need', 'lv', 'gold', 'rar'].some(k => N.quest[k] !== q[k])) bad.push(`${t}:${n.id} not in world.json as in the tile`);
      if (!KINDS.includes(q.kind)) bad.push(`${t}:${n.id} asks for ${q.kind}, which the server does not count`);
      if (hi && !here) bad.push(`${t}:${n.id} asks for ${q.kind}, which does not live in ${t}`);
      if (hi && near < 25) bad.push(`${t}:${n.id} stands ${near.toFixed(0)} m from a camp`);
      if (!(q.need > 0 && q.need <= 50 && q.lv > 0 && q.gold > 0 && q.rar >= 0 && q.rar <= 3 && q.t && q.text && q.done)) bad.push(`${t}:${n.id} has an incomplete task`);
    }
    if (hi && !Q.length) noQ.push(t);
  }
  ok(!bad.length && !noQ.length, `tasks in the wild: ${tiles.reduce((s, t) => s + (JSON.parse(text(`${DEV}/tiles/${t}/tile.json`)).npcs || []).filter(n => n.quest).length, 0)} quest people match world.json, and ask for a kind the server counts; every area from monster level 30 has one, for a monster of that area, 25 m or more from a camp${bad.length ? ': ' + bad.join('; ') : ''}${noQ.length ? '; no task in ' + noQ.join(', ') : ''}`); }

// 15. trading (the real hero.js): 1,000 random trades between heroes A, B and C (A also in a second tab, A2). Between the locks and
// the last accept the other side may equip, sell, junk, forge or salvage the offered item, put it in the stash, spend the offered
// gold, walk apart, leave town, stop, change the offer, drop the connection, or wait for the 1 s timer. After every trade: what each
// side got is exactly what they were shown, nobody has less than 0 gold, the items and gold over all heroes are what they were just
// before the last accept (nothing made, nothing lost), and every item id is used once per hero. A trade outside Millbrook, too far
// apart or into a full bag swaps nothing; names are made safe; trades.log has one line per swap and never a secret code
{ const RU = await import(new URL(`../../${SRV}/rules.mjs`, import.meta.url)), startHeroes = createRequire(import.meta.url)(`../../${SRV}/hero.js`), fs = await import('node:fs');
  const tmp = fs.mkdtempSync(join((await import('node:os')).tmpdir(), 'wyv-')); fs.mkdirSync(join(tmp, 'saves'));
  const out = [], players = new Map(), HS = startHeroes({ RU, aedes: { publish: (m, cb) => { out.push([m.topic, JSON.parse(m.payload)]); cb && cb(); } }, TOP: 't/', DATA: tmp, players, allowNew: () => true, importUntil: 0 });
  const TOK = { A: 'a'.repeat(24), B: 'b'.repeat(24), C: 'c'.repeat(24) };
  for (const [k, nm, cls] of [['A', 'Anna', 'turf'], ['B', 'Bram', 'brander'], ['C', 'Cor', 'poach']]) HS.hello(k, { tok: TOK[k], fresh: { name: nm, cls } }, '127.0.0.1');
  let s = 7; const R = () => (s = (s * 16807) % 2147483647) / 2147483647, ri = n => Math.floor(R() * n), wait = ms => new Promise(r => setTimeout(r, ms));
  const heroes = ['A', 'B', 'C'].map(k => HS.heroOf(k));
  for (const h of heroes) { h.gold = 20000; h.mats = { peat: 900, iron: 900, blackiron: 900, starmetal: 900 }; h.sk = { smith: RU.SKILL_XP_MAX }; for (let k = 0; k < 18; k++) h.bag[k] = RU.makeItem(R, ri(4), 10 + ri(20), h.itemId++); }
  HS.hello('A2', { tok: TOK.A }, '127.0.0.1'); // a second tab of A's hero
  const at = (x, z, a = '0_0') => ({ a, x, z }), stand = () => { players.set('A', at(0, 5)); players.set('A2', at(1, 5)); players.set('B', at(3, 5)); players.set('C', at(4, 6)); };
  const clean = it => JSON.parse(JSON.stringify(it), (k, v) => typeof v === 'string' ? v.replace(k === 'name' ? /[<>&"]/g : /[<>&]/g, '') : v);
  const sig = it => { const { id, ...r } = clean(it); return JSON.stringify(r); };
  const items = () => heroes.flatMap(h => [...h.bag, ...h.stash, ...Object.values(h.gear)].filter(Boolean)), state = () => [items().map(sig).sort().join('|'), heroes.reduce((n, h) => n + h.gold, 0)].join('#');
  const act = (id, o) => HS.act(id, { a: 'tr', ...o }), shown = id => { const m = out.filter(([t, o]) => t === 't/u/' + id && o.t === 'tr' && o.s === 'open').pop(); return m ? m[1].them.it.map(sig).sort().join('|') : ''; };
  const pick = h => { const own = h.bag.map((x, i) => x ? i : -1).filter(i => i >= 0), n = ri(RU.TRADE.N + 2), is = []; while (is.length < n && own.length) is.push(own.splice(ri(own.length), 1)[0]); if (R() < .05) is.push(23); return is; };
  let done = 0; const bad = [];
  for (let n = 0; n < 1000 && !bad.length; n++) {
    stand(); out.length = 0; const pair = R() < .2 ? ['A2', 'C'] : R() < .5 ? ['A', 'B'] : ['B', 'A'], [x, y] = pair, hx = HS.heroOf(x), hy = HS.heroOf(y);
    const side = R() < .15 && x !== 'A2'; if (side) { act('A2', { v: 'ask', to: 'C' }); act('C', { v: 'yes', to: 'A2' }); act('A2', { v: 'set', is: pick(hx === HS.heroOf('A2') ? hx : HS.heroOf('A2')), g: ri(500) }); act('A2', { v: 'lock' }); act('C', { v: 'lock' }); } // the same hero in a second trade at once
    act(x, { v: 'ask', to: y }); act(y, { v: R() < .05 ? 'no' : 'yes', to: x });
    for (let k = 0; k < 1 + ri(3); k++) { act(x, { v: 'set', is: pick(hx), g: ri(R() < .1 ? 99999 : 2000) }); act(y, { v: 'set', is: pick(hy), g: ri(2000) }); }
    act(x, { v: 'lock' }); act(y, { v: 'lock' }); act(x, { v: 'ok' });
    const off = (out.filter(([t, o]) => t === 't/u/' + x && o.s === 'open').pop() || [, { me: { is: [] } }])[1].me.is, i0 = off.length ? off[ri(off.length)] : 0, r = R();
    let touched = false; const snap = () => JSON.stringify([hx.bag.map(t => t && t.id), hx.stash.map(t => t && t.id), Object.values(hx.gear).map(t => t && t.id), hx.gold]);
    const hact = o => { const s0 = snap(); HS.act(x, o); if (snap() !== s0) touched = true; }; // an action that really changed the hero must stop the swap
    if (r < .06) hact({ a: 'put', i: i0 });
    else if (r < .12) hact({ a: 'equip', i: i0 });
    else if (r < .18) { hact({ a: 'sell', i: i0 }); if (R() < .5) hact({ a: 'take', i: hx.stash.findIndex(Boolean) }); } // sold, and the slot may fill again
    else if (r < .22) hact({ a: 'junk' });
    else if (r < .27) hact({ a: 'upgrade', i: i0 });
    else if (r < .31) hact({ a: 'salvage', i: i0, sure: 1 });
    else if (r < .36) { for (let k = 0; k < 4000 && hx.gold >= 60; k++) hact({ a: 'buy', k: 'hp1' }); } // spend the gold, offered or not
    else if (r < .39) { players.set(y, at(30, 5)); await wait(1100); }   // walked apart: the timer ends it
    else if (r < .41) players.set(y, at(0, 5, '1_0'));                    // left town
    else if (r < .44) act(y, { v: 'x' });                                 // stopped
    else if (r < .47) act(x, { v: 'set', is: [], g: 0 });                 // changed the offer after locking
    else if (r < .50) { HS.bye(y); HS.hello(y, { tok: TOK[y.slice(0, 1)] }, '127.0.0.1'); stand(); } // lost the connection
    else if (r < .53) players.set(y, at(0, 5 + RU.TRADE.R + 1));          // just out of reach, before the timer runs
    else if (r < .56) { const pre = shown(y).split('|'); hact({ a: 'equip', i: i0 }); act(x, { v: 'ok' }); const now = shown(y); // bait: show something better in the slot, then swap back
      if (now && now.split('|').some(q => !pre.includes(q))) bad.push(`trade ${n}: the other side was shown an item that was never offered`); hact({ a: 'equip', i: i0 }); }
    else if (r < .59) hx.gold = 0;                                        // gold lost outside a trade action (no unlock): the swap must still not pay it
    else if (r < .62 && off.length) { const pre = shown(y).split('|'); hx.bag[i0] = { ...RU.makeItem(R, 3, 40, hx.itemId++), name: 'Swapped In' }; act(x, { v: 'ok' }); // the slot changed outside a trade action
      if (shown(y).split('|').some(q => !pre.includes(q))) bad.push(`trade ${n}: the other side was shown an item that was never offered`); }
    const must = touched || (r >= .36 && r < .53); // the hero changed, the offer changed, or the two may no longer trade
    const before = state(), sx = shown(x), sy = shown(y), bx = new Set([...hx.bag]), by = new Set([...hy.bag]);
    out.length = 0; act(y, { v: 'ok' }); if (side) act('C', { v: 'ok' }), act('A2', { v: 'ok' });
    const ok = out.some(([t, o]) => o.t === 'tr' && o.s === 'done' && (t === 't/u/' + x || t === 't/u/' + y));
    if (ok && must) bad.push(`trade ${n}: swapped after a change that must stop it (case ${r.toFixed(2)})`);
    done += out.filter(([t, o]) => o.t === 'tr' && o.s === 'done').length / 2; // each swap tells both sides
    if (ok) {
      const gotX = hx.bag.filter(it => it && !bx.has(it)).map(sig).sort().join('|'), gotY = hy.bag.filter(it => it && !by.has(it)).map(sig).sort().join('|');
      if (!side && (gotX !== sx || gotY !== sy)) bad.push(`trade ${n}: what one side got is not what they were shown`);
      if (state() !== before) bad.push(`trade ${n}: the items or gold over all heroes changed`);
    } else if (!side && state() !== before) bad.push(`trade ${n}: no trade, yet the items or gold changed`);
    { const v = out.filter(([t, o]) => t === 't/u/' + y && o.t === 'tr' && o.s === 'open').pop(); if (v && !ok && must && v[1].me.lock && v[1].them.lock && r >= .36) bad.push(`trade ${n}: still locked on both sides after a change`); }
    if (heroes.some(h => h.gold < 0)) bad.push(`trade ${n}: a hero has less than 0 gold`);
    for (const h of heroes) { const l = [...h.bag, ...h.stash, ...Object.values(h.gear)].filter(Boolean).map(it => it.id); if (l.length !== new Set(l).size) { bad.push(`trade ${n}: an item id twice in one hero`); break; } }
    for (const k of ['A', 'A2', 'B', 'C']) act(k, { v: 'x' });
    if (R() < .3) { stand(); HS.act(x, { a: 'take', i: hx.stash.findIndex(Boolean) }); }
    for (const h of heroes) { h.gold = Math.max(h.gold, 3000); if (h.bag.filter(Boolean).length < 6) for (let k = 0; k < 4; k++) { const f = h.bag.indexOf(null); if (f >= 0) h.bag[f] = RU.makeItem(R, ri(4), 15, h.itemId++); } }
  }
  // the plain cases: out of town, too far, full bag; and a name that must arrive safe
  const [A, B] = heroes, tryOnce = (setup, label) => { stand(); setup(); out.length = 0; const ga = A.gold; act('A', { v: 'ask', to: 'B' }); act('B', { v: 'yes', to: 'A' }); act('A', { v: 'set', is: [A.bag.findIndex(Boolean)], g: 10 }); act('A', { v: 'lock' }); act('B', { v: 'lock' }); act('A', { v: 'ok' }); act('B', { v: 'ok' }); const ok = out.some(([t, o]) => o.s === 'done'); act('A', { v: 'x' }); if (ok || A.gold !== ga) bad.push(label); };
  tryOnce(() => { players.set('A', at(0, 5, '1_0')); }, 'traded outside Millbrook');
  tryOnce(() => { players.set('B', at(0, 5 + RU.TRADE.R + 1)); }, 'traded too far apart');
  const keepB = [...B.bag]; tryOnce(() => { for (let k = 0; k < RU.BAG_N; k++) B.bag[k] ||= RU.makeItem(R, 0, 5, B.itemId++); }, 'traded into a full bag'); B.bag.splice(0, RU.BAG_N, ...keepB);
  { stand(); const k = A.bag.findIndex(Boolean); A.bag[k] = { ...A.bag[k], name: 'Bad <img src=x onerror=alert(1)>', g: '"' }; out.length = 0; const nB = B.bag.filter(Boolean).length; act('A', { v: 'ask', to: 'B' }); act('B', { v: 'yes', to: 'A' }); act('A', { v: 'set', is: [k], g: 0 }); act('A', { v: 'lock' }); act('B', { v: 'lock' }); act('A', { v: 'ok' }); act('B', { v: 'ok' }); done++;
    const got = B.bag.filter(Boolean); if (got.length !== nB + 1 || got.some(it => /[<>]/.test(it.name))) bad.push('an unsafe name reached the other hero');
    if (out.some(([t, o]) => t === 't/u/B' && o.t === 'tr' && o.s === 'open' && o.them.it.some(it => it && /[<>]/.test(it.name)))) bad.push('an unsafe name reached the other trade window'); if (!got.some(it => it.g === '"')) bad.push('the icon glyph " was lost'); }
  const log = fs.existsSync(join(tmp, 'trades.log')) ? fs.readFileSync(join(tmp, 'trades.log'), 'utf8').trim().split('\n') : [];
  if (log.length !== done) bad.push(`trades.log has ${log.length} lines for ${done} trades`);
  if (log.some(l => Object.values(TOK).some(t => l.includes(t)))) bad.push('trades.log holds a secret code');
  ok(!bad.length && done > 250, `trading: ${done} of 1,000 random trades went through (with equip, sell, junk, Forge, salvage, stash, spending, walking apart, a dropped connection and a second tab in between); each side got exactly what it was shown, nobody below 0 gold, nothing made or lost, no id twice, nothing swapped out of town, too far apart or into a full bag, safe names, one log line per trade without the codes${bad.length ? ': ' + bad.slice(0, 3).join('; ') : ''}`);
  fs.rmSync(tmp, { recursive: true, force: true }); }
// 16. a bigger Storage Chest (the real hero.js): 24 more slots up to 4 times for STASH_BUY gold, only in Millbrook; too little
// gold or a fifth step is refused and costs nothing; an old save (no stashN) keeps 24 slots; items in slot 25 and up are still
// there after the server writes the hero and loads it again; a save with a wrong stashN or too many items loses no item
{ const RU = await import(new URL(`../../${SRV}/rules.mjs`, import.meta.url)), startHeroes = createRequire(import.meta.url)(`../../${SRV}/hero.js`), fs = await import('node:fs');
  const tmp = fs.mkdtempSync(join((await import('node:os')).tmpdir(), 'wyv-')); fs.mkdirSync(join(tmp, 'saves'));
  const players = new Map(), mk = () => startHeroes({ RU, aedes: { publish: (m, cb) => cb && cb() }, TOP: 't/', DATA: tmp, players, allowNew: () => true, importUntil: 0 });
  const HS = mk(), tok = 'd'.repeat(24), bad = []; let s = 11; const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
  HS.hello('D', { tok, fresh: { name: 'Dirk', cls: 'turf' } }, '127.0.0.1'); const h = HS.heroOf('D');
  if (h.stashN !== RU.STASH_N || h.stash.length !== RU.STASH_N) bad.push('a new hero does not start with 24 slots');
  players.set('D', { a: '0_0', x: 0, z: 5 }); h.gold = 4999; HS.act('D', { a: 'stashbuy' });
  if (h.stashN !== 24 || h.gold !== 4999) bad.push('bought room with too little gold');
  players.set('D', { a: '1_0', x: 0, z: 5 }); h.gold = 99999; HS.act('D', { a: 'stashbuy' });
  if (h.stashN !== 24 || h.gold !== 99999) bad.push('bought room outside Millbrook');
  players.set('D', { a: '0_0', x: 0, z: 5 }); h.gold = 75000; const paid = [];
  for (let k = 0; k < 5; k++) { const g0 = h.gold; HS.act('D', { a: 'stashbuy' }); paid.push(g0 - h.gold); }
  if (paid.join() !== [...RU.STASH_BUY, 0].join() || h.stashN !== 120 || h.stash.length !== 120) bad.push(`the four steps cost ${paid.join('/')} and give ${h.stashN} slots`);
  for (const k of [0, 24, 47, 100, 119]) h.stash[k] = RU.makeItem(R, 2, 20, h.itemId++);
  const ids = h.stash.map(it => it && it.id); h.dirty = true; HS.flushAll(); HS.bye('D');
  const H2 = mk(); H2.hello('E', { tok }, '127.0.0.1'); const h2 = H2.heroOf('E');
  if (!h2 || h2.stashN !== 120 || h2.stash.map(it => it && it.id).join() !== ids.join()) bad.push('items in slot 25 and up are gone after the server loads the hero again');
  // an old save (from before this rule): no stashN, 24 slots, its first item
  const old = JSON.parse(fs.readFileSync(join(tmp, 'saves', fs.readdirSync(join(tmp, 'saves'))[0]), 'utf8')); delete old.stashN; old.stash = old.stash.slice(0, 24);
  const tok2 = 'e'.repeat(24); H2.hello('F', { tok: tok2, fresh: { name: 'Fem', cls: 'turf' } }, '127.0.0.1'); H2.flushAll(); H2.bye('F');
  const f2 = fs.readdirSync(join(tmp, 'saves')).find(n => !fs.readFileSync(join(tmp, 'saves', n), 'utf8').includes('"Dirk"'));
  fs.writeFileSync(join(tmp, 'saves', f2), JSON.stringify({ ...old, name: 'Fem' }));
  const H3 = mk(); H3.hello('F', { tok: tok2 }, '127.0.0.1'); const h3 = H3.heroOf('F');
  if (!h3 || h3.stashN !== 24 || h3.stash.length !== 24 || !h3.stash[0] || h3.stash[0].id !== old.stash[0].id) bad.push('an old save does not keep 24 slots and its items');
  // a bad save: stashN says 24 but 30 slots hold items; and stashN 9999: no item is lost, no free room is made up
  const many = Array.from({ length: 30 }, () => RU.makeItem(R, 1, 10, 1)).map((it, i) => ({ ...it, id: 500 + i }));
  fs.writeFileSync(join(tmp, 'saves', f2), JSON.stringify({ ...old, name: 'Fem', stashN: 24, stash: many }));
  const H4 = mk(); H4.hello('G', { tok: tok2 }, '127.0.0.1'); const h4 = H4.heroOf('G');
  if (!h4 || h4.stash.filter(Boolean).length !== 30 || h4.stashN !== h4.stash.length || h4.stashN !== 48) bad.push(`a save with too many chest items: ${h4 && h4.stash.filter(Boolean).length} items in ${h4 && h4.stashN} slots`);
  fs.writeFileSync(join(tmp, 'saves', f2), JSON.stringify({ ...old, name: 'Fem', stashN: 9999 }));
  const H5 = mk(); H5.hello('K', { tok: tok2 }, '127.0.0.1'); const h5 = H5.heroOf('K');
  if (!h5 || h5.stashN !== 120 || h5.stash.length !== 120) bad.push('a save with stashN 9999 is not capped at 120');
  // the one-time import of a hero from a save in the browser: an item in chest slot 31 of a 48-slot chest stays; 30 items with stashN 24 all stay
  { const HI = startHeroes({ RU, aedes: { publish: (m, cb) => cb && cb() }, TOP: 't/', DATA: tmp, players, allowNew: () => true, importUntil: Date.now() + 3600e3 });
    const st = Array(48).fill(null); st[30] = { ...RU.makeItem(R, 2, 10, 1), id: 77 }; HI.hello('I1', { tok: 'f'.repeat(24), save: { name: 'Imp', cls: 'turf', lvl: 5, stashN: 48, stash: st } }, '127.0.0.1');
    const hi = HI.heroOf('I1'); if (!hi || hi.stashN !== 48 || !hi.stash[30]) bad.push('an imported chest item in slot 31 was lost');
    const many = Array.from({ length: 30 }, (_, i) => ({ ...RU.makeItem(R, 1, 10, 1), id: 300 + i })); HI.hello('I2', { tok: 'g'.repeat(24), save: { name: 'Imp', cls: 'turf', lvl: 5, stashN: 24, stash: many } }, '127.0.0.1');
    const hj = HI.heroOf('I2'); if (!hj || hj.stash.filter(Boolean).length !== 30 || hj.stashN !== 48 || hj.stash.length !== 48) bad.push('an import with more chest items than slots lost items or did not get whole steps'); }
  if (RU.stashSize(undefined) !== 24 || RU.stashSize(48) !== 48 || RU.stashSize(50) !== 48 || RU.stashSize(-5) !== 24 || RU.stashSize('x') !== 24) bad.push('stashSize');
  ok(!bad.length, `a bigger chest: 4 steps of ${RU.STASH_ADD} slots for ${RU.STASH_BUY.join('/')} gold (24 -> 120), refused with too little gold, outside Millbrook or past 120; an old save keeps 24; items in slot 25+ survive a reload; a bad save loses no item${bad.length ? ': ' + bad.join('; ') : ''}`);
  fs.rmSync(tmp, { recursive: true, force: true }); }
// 17. trading edge cases (the real hero.js): a player whose id is __proto__ never counts as locked without locking; a swap of
// hero A unlocks a second trade A has open in another tab
{ const RU = await import(new URL(`../../${SRV}/rules.mjs`, import.meta.url)), startHeroes = createRequire(import.meta.url)(`../../${SRV}/hero.js`), fs = await import('node:fs');
  const tmp = fs.mkdtempSync(join((await import('node:os')).tmpdir(), 'wyv-')); fs.mkdirSync(join(tmp, 'saves'));
  const out = [], players = new Map(), HS = startHeroes({ RU, aedes: { publish: (m, cb) => { out.push([m.topic, JSON.parse(m.payload)]); cb && cb(); } }, TOP: 't/', DATA: tmp, players, allowNew: () => true, importUntil: 0 });
  const bad = []; let s = 5; const R = () => (s = (s * 16807) % 2147483647) / 2147483647, act = (id, o) => HS.act(id, { a: 'tr', ...o });
  for (const [id, k, nm] of [['__proto__', 'p', 'Pim'], ['B', 'b', 'Bas'], ['A', 'a', 'Ada'], ['C', 'c', 'Cas']]) { HS.hello(id, { tok: k.repeat(24), fresh: { name: nm, cls: 'turf' } }, '127.0.0.1'); const h = HS.heroOf(id); h.gold = 1000; h.bag[0] = RU.makeItem(R, 1, 10, h.itemId++); players.set(id, { a: '0_0', x: 0, z: 5 }); }
  HS.hello('A2', { tok: 'a'.repeat(24) }, '127.0.0.1'); players.set('A2', { a: '0_0', x: 0, z: 5 });
  const P = HS.heroOf('__proto__'), B = HS.heroOf('B'); act('__proto__', { v: 'ask', to: 'B' }); act('B', { v: 'yes', to: '__proto__' }); act('__proto__', { v: 'set', is: [0], g: 0 });
  act('B', { v: 'lock' }); act('__proto__', { v: 'ok' }); act('B', { v: 'ok' });
  if (!P.bag[0] || B.bag.filter(Boolean).length !== 1) bad.push('a player with id __proto__ traded without locking');
  act('B', { v: 'x' }); out.length = 0; // the same without any offer change (a change makes new lock maps)
  act('__proto__', { v: 'ask', to: 'B' }); act('B', { v: 'yes', to: '__proto__' }); act('B', { v: 'lock' }); act('__proto__', { v: 'ok' }); act('B', { v: 'ok' });
  if (out.some(([t, o]) => o.t === 'tr' && o.s === 'done')) bad.push('a trade with __proto__ finished while that side never locked'); act('B', { v: 'x' });
  out.length = 0; act('__proto__', { v: 'ask', to: 'B' }); act('B', { v: 'yes', to: '__proto__' }); act('__proto__', { v: 'lock' }); act('B', { v: 'lock' }); act('B', { v: 'ok' }); // both locked, only B accepts
  if (out.some(([t, o]) => o.t === 'tr' && o.s === 'done')) bad.push('a trade with __proto__ finished while that side never accepted'); act('B', { v: 'x' });
  out.length = 0; act('__proto__', { v: 'ask', to: 'B' }); act('B', { v: 'yes', to: '__proto__' }); act('__proto__', { v: 'lock' }); act('B', { v: 'lock' }); HS.act('__proto__', { a: 'buy', k: 'hp1' }); act('B', { v: 'lock' }); act('B', { v: 'ok' }); act('__proto__', { v: 'ok' }); // a hero change (trTouch) unlocks both; only B locks again
  if (out.some(([t, o]) => o.t === 'tr' && o.s === 'done')) bad.push('a trade with __proto__ finished after a change unlocked it'); act('B', { v: 'x' });
  act('A2', { v: 'ask', to: 'C' }); act('C', { v: 'yes', to: 'A2' }); act('A2', { v: 'lock' }); act('C', { v: 'lock' });
  act('A', { v: 'ask', to: 'B' }); act('B', { v: 'yes', to: 'A' }); act('A', { v: 'set', is: [0], g: 10 }); act('A', { v: 'lock' }); act('B', { v: 'lock' }); act('A', { v: 'ok' }); out.length = 0; act('B', { v: 'ok' });
  const done = out.some(([t, o]) => t === 't/u/B' && o.s === 'done'), v = out.filter(([t, o]) => t === 't/u/C' && o.t === 'tr' && o.s === 'open').pop();
  if (!done) bad.push('the plain trade A-B did not go through'); if (!v || v[1].me.lock || v[1].them.lock) bad.push('a swap of A left the other trade of A (second tab) locked');
  ok(!bad.length, `trading edge cases: an id __proto__ never counts as locked, a swap unlocks another trade of the same hero${bad.length ? ': ' + bad.join('; ') : ''}`);
  fs.rmSync(tmp, { recursive: true, force: true }); }
// 18. toll roads: ROAD_LV is the lowest monster level of every area in world.json (a town: 1) and every tile but Millbrook has one;
// the real hero.js opens a road only from an open area next to it, from level ROAD_LV - ROAD_UNDER, for roadCost gold, once; an area
// whose road is closed gives no kill rewards and no gathering; an old hero standing in a closed area wakes in Millbrook, its portal there gone
{ const RU = await import(new URL(`../../${SRV}/rules.mjs`, import.meta.url)), startHeroes = createRequire(import.meta.url)(`../../${SRV}/hero.js`), fs = await import('node:fs');
  const W = JSON.parse(text(`${SRV}/world.json`)).areas, bad = [];
  for (const [a, A] of Object.entries(W)) { const L = (A.camps || []).map(c => c.lv), want = L.length ? Math.min(...L) : 1; if (RU.ROAD_LV[a] !== want) bad.push(`${a}: ROAD_LV ${RU.ROAD_LV[a]}, world.json ${want}`); }
  for (const a of Object.keys(RU.ROAD_LV)) if (!W[a]) bad.push(`${a} is not in world.json`);
  for (const t of readdirSync(`${DEV}/tiles`)) if (t !== '0_0' && existsSync(`${DEV}/tiles/${t}/tile.json`) && !Object.hasOwn(RU.ROAD_LV, t)) bad.push(`tile ${t} has no road`);
  ok(!bad.length, `every area has its road level (the lowest monster level there)${bad.length ? ': ' + bad.join('; ') : ''}`);
  const tmp = fs.mkdtempSync(join((await import('node:os')).tmpdir(), 'wyv-')); fs.mkdirSync(join(tmp, 'saves'));
  const out = [], players = new Map(), HS = startHeroes({ RU, aedes: { publish: (m, cb) => { const o = JSON.parse(m.payload); if (o.t !== 'hero') out.push(o); cb && cb(); } }, TOP: 't/', DATA: tmp, players, allowNew: () => true, importUntil: 0 });
  HS.hello('r1', { tok: 'r'.repeat(24), fresh: { name: 'Tolly', cls: 'turf' } }, '127.0.0.1'); players.set('r1', { a: '0_0', x: 150, z: 15 }); const h = HS.heroOf('r1'), B = [];
  const road = (to, a = '0_0') => { players.get('r1').a = a; out.length = 0; HS.act('r1', { a: 'road', to }); return out.find(m => m.t === 'herr'); };
  if (!Array.isArray(h.roads) || h.roads.length) B.push('a new hero starts with roads open');
  h.gold = 149; if (!road('0_-1') || h.roads.length || h.gold !== 149) B.push('too little gold');
  h.gold = 1000; if (road('0_-1') || !h.roads.includes('0_-1') || h.gold !== 1000 - RU.roadCost('0_-1')) B.push('the first road');
  if (!road('0_-1') || h.roads.length !== 1) B.push('the same road twice');
  h.gold = 1e5; if (!road('1_-1', '0_0') || h.roads.includes('1_-1')) B.push('an area not next to the one you stand in');
  h.lvl = RU.ROAD_LV['1_-1'] - RU.ROAD_UNDER - 1; if (!road('1_-1', '0_-1') || h.roads.includes('1_-1')) B.push('below the level');
  h.lvl += 1; const g0 = h.gold; if (road('1_-1', '0_-1') || !h.roads.includes('1_-1') || h.gold !== g0 - RU.roadCost('1_-1')) B.push('a road from an opened area at the level');
  if (!road('2_-1', '0_1') || !road('9_9', '0_0') || !road('__proto__', '0_0')) B.push('from a closed area or to no area');
  const k0 = h.kills; HS.onKill(['r1'], { c: 0, a: '1_0', j: 0, kind: 'nekker', lv: 15, xp: 50, x: 0, z: 0 }); if (h.kills !== k0) B.push('a kill in a closed area counted');
  HS.onKill(['r1'], { c: 0, a: '1_-1', j: 0, kind: 'nekker', lv: 15, xp: 50, x: 0, z: 0 }); if (h.kills !== k0 + 1) B.push('a kill in an opened area did not count');
  players.get('r1').a = '1_0'; out.length = 0; HS.act('r1', { a: 'gather', n: 0 }); if (!out.some(m => m.t === 'herr' && /not open/.test(m.m))) B.push('gathering in a closed area');
  HS.act('r1', { a: 'keep', ar: '1_0', x: 1, z: 1 }); if (h.ar === '1_0') B.push('keep moved the hero into a closed area');
  HS.act('r1', { a: 'keep', ar: '1_-1', x: 1, z: 1 }); if (h.ar !== '1_-1') B.push('keep in an opened area');
  // an old hero (saved before the toll roads) in Greywood with a portal there: back on Millbrook's plaza, no portal, no roads
  fs.writeFileSync(join(tmp, 'saves', 'o'.repeat(24) + '.json'), JSON.stringify({ ...h, roads: undefined, ar: '-1_0', x: 99, z: 99, portal: { x: 1, z: 2, ar: '-1_0' } }));
  HS.hello('r2', { tok: 'o'.repeat(24) }, '127.0.0.1'); const o = HS.heroOf('r2');
  if (!o || o.ar !== '0_0' || o.x !== 4 || o.portal || !Array.isArray(o.roads) || o.roads.length) B.push('an old hero in a closed area');
  ok(!B.length, `server toll roads: first road ${RU.roadCost('0_-1')} gold, Greywood ${RU.roadCost('-1_0')}, Castle Wyvernrest ${RU.roadCost('3_2')}; refused without gold, twice, not next door, below the level, from a closed area; closed areas give no kills or gathering${B.length ? ': wrong for ' + B.join(', ') : ''}`);
  fs.rmSync(tmp, { recursive: true, force: true }); }
// 19. a save written from outside (PUT /save/<code>) can never pass for a hero the server keeps: a body that marks itself srv,
// a code the server holds, or a file already marked srv is refused; a plain cloud save still goes through; server.js asks the guard
{ const { saveRefused } = createRequire(import.meta.url)(`../../${SRV}/saveguard.js`), B = [], RU = await import(new URL(`../../${SRV}/rules.mjs`, import.meta.url)), fs = await import('node:fs'), os = await import('node:os');
  const forged = JSON.stringify({ srv: 1, name: 'Cheat', cls: 'turf', lvl: 50, gold: 9999999, roads: ['-1_0', '3_2'] }), plain = JSON.stringify({ name: 'Wat', cls: 'turf', lvl: 3, gold: 40 });
  if (saveRefused(false, null, forged) !== 409) B.push('a new save that marks itself srv');
  if (saveRefused(false, null, JSON.stringify({ srv: 0, lvl: 1 })) !== 409) B.push('a save with srv: 0');
  if (saveRefused(false, plain, forged) !== 409) B.push('an old plain save overwritten with srv');
  if (saveRefused(true, null, plain) !== 409) B.push('a code the server holds');
  if (saveRefused(false, JSON.stringify({ srv: 1, lvl: 9 }), plain) !== 409) B.push('a file marked srv');
  if (saveRefused(false, null, plain) !== 0 || saveRefused(false, plain, plain) !== 0) B.push('a plain cloud save is refused');
  if (saveRefused(false, null, '[1]') !== 400 || saveRefused(false, null, '{"lvl":"x"}') !== 400 || saveRefused(false, null, 'nope') !== 400) B.push('a broken body');
  const sv = text(`${SRV}/server.js`), put = sv.slice(sv.indexOf("req.method === 'PUT'"), sv.indexOf("req.method === 'DELETE'"));
  if (!/saveRefused\([^\n]*, body\)[\s\S]*fs\.writeFile\(/.test(put)) B.push('server.js does not ask the guard before it writes');
  if (/saveData = \(\) => \(\{[^\n]*\bsrv\b/.test(text(`${DEV}/game3d.js`))) B.push('the game sends srv in its cloud save');
  { const g = text(`${DEV}/game3d.js`); /* every other panel that opens #pinv first asks askOpen(), so the realm's offline question is never replaced */
    for (const m of g.matchAll(/el\.dataset\.k = '(\w+)'/g)) { if (m[1] === 'offline') continue; const fn = g.lastIndexOf('\nfunction ', m.index); if (!g.slice(fn, m.index).includes('askOpen()')) B.push(`the ${m[1]} panel can replace the offline question`); }
    { const f = g.slice(g.indexOf('function tollNote('), g.indexOf('let roadT = Infinity')); /* the toll news is a panel of its own, and only counts as read once its button is pressed */
      if (!f.includes("el.id = 'tollnote'") || !/closest\('button'\)[^\n]*return; seen\(\); el\.remove\(\)/.test(f) || (f.match(/seen\(\)/g) || []).length !== 2) B.push('the toll news no longer stays until the player reads it'); }
    for (const m of g.matchAll(/\$\('#pinv'\)\.style\.display = 'none'/g)) { const ln = g.slice(g.lastIndexOf('\n', m.index), g.indexOf('\n', m.index)); if (!ln.includes("'offline'")) B.push('#pinv is hidden without sparing the offline question: ' + ln.trim().slice(0, 60)); } }
  { const tmp = fs.mkdtempSync(join(os.tmpdir(), 'wyv-')); fs.mkdirSync(join(tmp, 'saves'));
    const out = [], mk = until => createRequire(import.meta.url)(`../../${SRV}/hero.js`)({ RU, aedes: { publish: (m, cb) => { out.push(JSON.parse(m.payload)); cb && cb(); } }, TOP: 't/', DATA: tmp, players: new Map(), allowNew: () => true, importUntil: until });
    const cheat = { name: 'Cheat', cls: 'turf', lvl: 50, gold: 9999999, roads: ['3_2'] }, t1 = 'p'.repeat(24), t2 = 'q'.repeat(24), t3 = 'r'.repeat(24), t4 = 's'.repeat(24), f = t => join(tmp, 'saves', t + '.json');
    if (saveRefused(false, null, JSON.stringify(cheat)) !== 0) B.push('the plain cheat save is not even written (test setup)');
    fs.writeFileSync(f(t1), JSON.stringify(cheat)); fs.writeFileSync(f(t2), JSON.stringify(cheat));
    const after = mk(0); out.length = 0; after.hello('g1', { tok: t1 }, '127.0.0.1');
    if (after.heroOf('g1') || !out.some(m => m.t === 'herr' && m.m === 'offline' && m.lvl === 50 && m.name === 'Cheat') || JSON.parse(fs.readFileSync(f(t1), 'utf8')).srv) B.push('after the move window a plain file with progress is not left alone with an "offline" answer');
    out.length = 0; after.hello('g3', { tok: t3, save: { name: 'Off', cls: 'turf', lvl: 20, gold: 5000 } }, '127.0.0.1');
    if (after.heroOf('g3') || !out.some(m => m.m === 'offline') || fs.existsSync(f(t3))) B.push('after the move window a browser save with progress becomes a hero or a file');
    after.hello('g1', { tok: t1, fresh: { name: 'Cheat', cls: 'turf' } }, '127.0.0.1'); const a = after.heroOf('g1');
    if (!a || a.lvl !== 1 || a.gold !== 0 || a.roads.length || !JSON.parse(fs.readFileSync(f(t1), 'utf8')).srv) B.push(`"start over" after the offline answer gives lvl ${a && a.lvl}, gold ${a && a.gold}`);
    after.hello('g4', { tok: t4, save: { name: 'Newbie', cls: 'turf', lvl: 1, gold: 0 } }, '127.0.0.1'); const n4 = after.heroOf('g4');
    if (!n4 || n4.lvl !== 1 || n4.name !== 'Newbie') B.push('a new player without progress gets no hero after the move window');
    const during = mk(Infinity); during.hello('g2', { tok: t2 }, '127.0.0.1'); const d = during.heroOf('g2');
    if (!d || d.lvl !== 50) B.push('while the move is open an old cloud save still moves over');
    fs.rmSync(tmp, { recursive: true, force: true }); }
  ok(!B.length, `save guard: a forged srv save (level 50, 9,999,999 gold, roads) is refused; a plain cloud save goes through; after the move window a hero the server did not keep is left alone (the player chooses: keep it offline or start over at level 1)${B.length ? ': ' + B.join('; ') : ''}`); }
// 20. the Trade tab: the game listens on TOP + 'trade' and posts at most once per TRADE_GAP (10 s); server.js relays that channel only
// for the sender's own id, at most once per 9.5 s and up to 2,500 bytes, and quietly drops the rest. A linked item from another player
// (linkItem, the game's own function) keeps no markup in its name, no unknown set, class or stat, and a class-set or ember piece is
// rebuilt from the rules whatever stats the message claims
{ const RU = await import(new URL(`../../${SRV}/rules.mjs`, import.meta.url)), g = text(`${DEV}/game3d.js`), sv = text(`${SRV}/server.js`), B = [];
  if (!/c\.subscribe\(\[[^\]]*TOP \+ 'trade'/.test(g)) B.push('the game does not subscribe to the Trade channel');
  if (!/const TRADE_GAP = 10\b/.test(g) || !/NET\.c\.publish\(TOP \+ 'trade', msg\)/.test(g)) B.push('the game posts offers without the 10 s gap');
  if (!/t === TOP \+ 'trade' \? 'trade'/.test(sv) || !/trade: 2500 \}, TRADE_MS = 9500/.test(sv)) B.push('server.js does not relay the Trade channel with its limits');
  if (!/kind === 'trade'\) \{[^\n]*o\.id !== meOf\(client\) \|\| now - \(r\.trade \|\| 0\) < TRADE_MS\) packet\.topic = TOP \+ 'void'; else r\.trade = now;/.test(sv)) B.push('server.js does not drop a fast or forged Trade offer');
  const s0 = g.indexOf('function linkItem('), src = g.slice(s0, g.indexOf('\n}\n', s0) + 2);
  const linkItem = new Function('RU', 'CLASSES', src + '\nreturn linkItem;')(RU, Object.fromEntries(Object.keys(RU.CLASS_START).map(k => [k, {}])));
  const evil = linkItem({ name: '<img src=x onerror=alert(1)>"&Blade', slot: 'weapon', g: '<b>', rar: 9, ilvl: 1e9, set: '__proto__', cls: '__proto__', req: -5, stats: { dmg: 1e9, constructor: 5, __proto__: { hp: 3 }, crit: -4, speed: 'x' } });
  if (!evil || /[<>"&]/.test(evil.name) || evil.set || evil.cls || evil.rar !== 4 || evil.ilvl !== RU.MAXLV || evil.stats.dmg !== 400 || Object.keys(evil.stats).join() !== 'dmg' || evil.req !== 1) B.push('a hostile item is not cleaned: ' + JSON.stringify(evil));
  if (linkItem({ name: 'x', slot: 'toString' }) || linkItem(null) || linkItem('[Sword]') || linkItem({ slot: 'ring', em: 'nope' })) B.push('a link without a real slot or ember key is kept');
  const CS = RU.CLASS_SETS[0], P = CS.pieces[0], cs = linkItem({ name: 'Fake', slot: P.slot, set: CS.id, rar: 0, stats: { dmg: 400 }, up: 3 }), real = RU.classSetPiece(null, CS.cls, CS.t, P.slot, 0, 3);
  if (JSON.stringify(cs) !== JSON.stringify(real)) B.push('a class-set link is not rebuilt from the rules');
  const E = RU.EMBER_ITEMS[0], em = linkItem({ name: 'Fake', slot: E.slot, em: E.k, ilvl: 20, stats: { hp: 400 } });
  if (JSON.stringify(em) !== JSON.stringify(RU.emberItem(E.k, 20, 0))) B.push('an ember link is not rebuilt from the rules');
  const f = linkItem({ name: 'Sharp Gravedigger +5', slot: 'weapon', g: '/', rar: 2, ilvl: 12, up: 5, stats: { dmg: 400 }, bs: { dmg: 10 } });
  if (!f || f.up !== 5 || f.name !== 'Sharp Gravedigger +5' || f.stats.dmg !== RU.upgradeItem({ name: 'x', stats: { dmg: 10 } }, 5).stats.dmg) B.push('a forged link is not rebuilt from its stats before the Forge: ' + JSON.stringify(f));
  ok(!B.length, `Trade tab: own channel with a 10 s gap (server: own id, 9.5 s, 2,500 bytes, the rest dropped); a linked item is cleaned (markup, unknown set/class/stat, caps) and class-set, ember and forged links are rebuilt from the rules${B.length ? ': ' + B.join('; ') : ''}`); }
// 21. Morvrax's own moves (the real world.js on its own clock, one hero at level 48): a Charge only past rush.min m, a Leap only past leap.min m and
// never past the leash, a Gust only with a hero at gust.min-gust.max m, every mark at least 1 s, never two new moves within BOSS_GAP s.
// A bot that keeps 22 m away (within 26 m of his home, so he does not turn back on his leash) is reached (in slam reach, or caught by a Charge or Leap) within 10 s every time; a bot that steps out of every
// mark (and rolls, 4.5 m with .38 s of dodge, where walking is not enough) is never hit or drawn in. At half his life he roars once, runs at
// rage.speed and waits rage.cd as long; home and whole again he is calm. The game has the same numbers and handles every new message; only the server may send a boss's moves.
{ const RU = await import(new URL(`../../${SRV}/rules.mjs`, import.meta.url)), W = JSON.parse(text(`${SRV}/world.json`)), K = W.kinds.morvrax, fs = await import('node:fs');
  const startWorld = createRequire(import.meta.url)(`../../${SRV}/world.js`), B = [], g3 = text(`${DEV}/game3d.js`);
  const area = Object.keys(W.areas).find(a => W.areas[a].camps.some(c => c.boss && c.kinds.includes('morvrax'))), home = W.areas[area].camps.find(c => c.boss && c.kinds.includes('morvrax'));
  const tmp = fs.mkdtempSync(join((await import('node:os')).tmpdir(), 'wyv-')); fs.mkdirSync(join(tmp, 'saves'));
  let T = 0; const msgs = [], on = {}, aedes = { publish: (m, cb) => { const o = JSON.parse(m.payload); if (['ru', 'lp', 'gu', 'rg', 'sl'].includes(o.t)) msgs.push({ T, o, hx: H.x, hz: H.z }); cb && cb(); }, on: (ev, f) => { on[ev] = f; } };
  const S = startWorld(aedes, 't/', { RU, DATA: tmp, manual: true, clock: () => T, allowNew: () => true, importUntil: 0 });
  const H = { x: home.x + 12, z: home.z, roll: -9, ifr: -9 }, hyp = Math.hypot, SPD = 4.4;
  const seen = () => on.publish({ topic: 't/p/hero', payload: Buffer.from(JSON.stringify({ x: H.x, z: H.z, ar: area, l: 48, c: 'turf' })) }, { id: 'pg_hero' });
  const boss = () => { for (const c of S.camps) if (c.a === area && c.active && c.boss) return c.members[0]; return null; };
  const walk = (tx, tz, dt) => { const dx = tx - H.x, dz = tz - H.z, d = hyp(dx, dz); if (d > 1e-3) { const s = Math.min(d, SPD * dt); H.x += dx / d * s; H.z += dz / d * s; } };
  // a hit as the game checks it (rushAt, leapAt, gustAt), from the messages: returns what landed on the hero this tick
  const live = []; let hits = 0, pulls = 0, reachT = 0, worst = 0;
  const run = (secs, brain) => { for (let i = 0; i < secs * 10; i++) { const n0 = msgs.length; T += .1; seen(); S.tick();
    for (const m of msgs.slice(n0)) if (m.o.t !== 'sl') live.push({ ...m, done: false });
    brain(.1);
    for (const m of live) { if (m.done) continue; const o = m.o, t = T - m.T;
      if (o.t === 'ru' && t >= o.wd) { const u = Math.min(1, (t - o.wd) / o.u); if (RU.inRush(o, H.x, H.z, o.l * u)) { m.done = true; if (T > H.ifr) { hits++; m.hit = 1; } } if (u >= 1) m.done = true; }
      else if (o.t === 'lp' && t >= o.wd) { m.done = true; if (hyp(H.x - o.x1, H.z - o.z1) < o.r && T > H.ifr) { hits++; m.hit = 1; } }
      else if (o.t === 'gu' && t >= o.wd) { m.done = true; if (hyp(H.x - o.x, H.z - o.z) < o.r && T > H.ifr) pulls++; } } } };
  // 1. the kite bot: keeps 22 m from him, circling his home
  run(300, dt => { const e = boss(); if (!e) return; const dx = H.x - e.x, dz = H.z - e.z, d = hyp(dx, dz) || 1;
    if (d <= 20 || live.some(m => m.hit === 1) || e.state !== 'chase') { if (e.state === 'chase') worst = Math.max(worst, T - reachT); reachT = T; for (const m of live) if (m.hit === 1) m.hit = 2; } // (going home on his leash is no chase)
    let tx = e.x + dx / d * 22, tz = e.z + dz / d * 22; const ox = tx - home.x, oz = tz - home.z, od = hyp(ox, oz) || 1; if (od > 26) { tx = home.x + ox / od * 26; tz = home.z + oz / od * 26; } // it stays within 26 m of his home, so he never turns back
    walk(tx - oz / od * 6, tz + ox / od * 6, dt); });
  const kite = msgs.filter(m => m.o.t !== 'sl'), N = k => kite.filter(m => m.o.t === k).length;
  // 2. the dodge bot: by turns 24 m and 10 m from him, steps out of every mark (and rolls when walking is not enough)
  live.length = 0; hits = 0; pulls = 0; const n1 = msgs.length;
  run(300, dt => { const e = boss(); if (!e) return; const dx = H.x - e.x, dz = H.z - e.z, d = hyp(dx, dz) || 1, far = (T % 40) < 20 ? 24 : 10; // 20 s at 24 m, 20 s at 10 m
    let tx = e.x + dx / d * far, tz = e.z + dz / d * far; { const ox = tx - home.x, oz = tz - home.z, od = hyp(ox, oz) || 1; if (od > 26) { tx = home.x + ox / od * 26; tz = home.z + oz / od * 26; } }
    for (const m of live) { const o = m.o, t = T - m.T; if (m.done || t > o.wd + (o.u || 0)) continue;
      if (o.t === 'ru') { const sd = Math.sign((H.x - o.x) * Math.cos(o.a) - (H.z - o.z) * Math.sin(o.a)) || 1; tx = H.x + Math.cos(o.a) * sd * 9; tz = H.z - Math.sin(o.a) * sd * 9; }
      else if (o.t === 'lp') { const dx = H.x - o.x1, dz = H.z - o.z1, d = hyp(dx, dz) || 1; tx = H.x + dx / d * 9; tz = H.z + dz / d * 9; if (d < o.r + 1 && o.wd - t < .5 && T > H.roll) { H.roll = T + .9; H.ifr = T + .38; H.x += dx / d * 4.5; H.z += dz / d * 4.5; } }
      else if (o.t === 'gu' && o.wd - t < .25 && T > H.roll) { H.roll = T + .9; H.ifr = T + .38; } }
    walk(tx, tz, dt); });
  const dodge = msgs.slice(n1).filter(m => m.o.t !== 'sl'), dHits = hits, dPulls = pulls;
  const all = kite.concat(dodge), dur = o => o.t === 'ru' ? o.wd + o.u : o.t === 'lp' ? o.wd + .4 : o.wd + .3;
  for (const m of all) { const o = m.o, d = hyp(m.hx - o.x, m.hz - o.z);
    if (o.t === 'ru' && !(d > K.rush.min)) B.push(`a Charge at ${d.toFixed(1)} m`);
    if (o.t === 'lp' && !(d > K.leap.min)) B.push(`a Leap at ${d.toFixed(1)} m`);
    if (o.t === 'gu' && !(d >= K.gust.min && d <= K.gust.max)) B.push(`a Gust at ${d.toFixed(1)} m`);
    if (o.t === 'lp' && hyp(o.x1 - home.x, o.z1 - home.z) > RU.BOSS_LEASH) B.push(`a Leap lands ${hyp(o.x1 - home.x, o.z1 - home.z).toFixed(1)} m from home`);
    if (o.t === 'ru' && hyp(o.x + Math.sin(o.a) * o.l - home.x, o.z + Math.cos(o.a) * o.l - home.z) > RU.BOSS_LEASH) B.push('a Charge runs past the leash');
    if (o.t !== 'rg' && !(o.wd >= 1)) B.push(`a ${o.t} marked for ${o.wd} s`); }
  for (const L of [kite, dodge]) for (let i = 1; i < L.length; i++) if (L[i].o.t !== 'rg' && L[i - 1].o.t !== 'rg' && L[i].T - L[i - 1].T < dur(L[i - 1].o) + RU.BOSS_GAP - 1e-6) B.push(`${L[i].o.t} ${(L[i].T - L[i - 1].T).toFixed(1)} s after ${L[i - 1].o.t}`);
  if (N('ru') < 3 || N('lp') < 2 || N('gu') < 2) B.push(`too few moves for the kite bot (${N('ru')} Charges, ${N('lp')} Leaps, ${N('gu')} Gusts)`);
  if (worst > 10) B.push(`the kite bot went ${worst.toFixed(1)} s unreached`);
  if (dHits || dPulls) B.push(`the dodge bot was hit ${dHits} times and drawn in ${dPulls} times`);
  // 3. rage
  const e = boss(); let rage = 0;
  if (!e) B.push('no Morvrax after the fights'); else {
    e.hp = e.maxHp * .45; const n2 = msgs.length; run(20, dt => walk(e.x + 15, e.z, dt)); rage = msgs.slice(n2).filter(m => m.o.t === 'rg').length;
    if (rage !== 1 || e.speed !== K.rage.speed || RU.bossCdK(K, e) !== K.rage.cd) B.push(`rage: ${rage} roars, speed ${e.speed}, waits x${RU.bossCdK(K, e)}`);
    const r = msgs.slice(n2).find(m => m.o.t === 'ru'); if (r && Math.abs(e.rushT - r.T - K.rush.every * K.rage.cd) > .11 && e.rushT - r.T < K.rush.every * K.rage.cd - .11) B.push('an enraged Charge waits its full time');
    run(90, dt => walk(home.x + 60, home.z, dt)); if (e.rage || e.hp !== e.maxHp || e.speed !== K.speed) B.push(`home again: rage ${e.rage}, life ${Math.round(e.hp)}/${e.maxHp}, speed ${e.speed}`); }
  // 4. the game: the same numbers in its KINDS, and a handler for every new message
  for (const k of ['rush', 'leap', 'gust', 'rage']) { const m = g3.match(new RegExp(`morvrax: \\{[\\s\\S]*?\\n\\s+look:`)), want = JSON.stringify(K[k]); if (!m) { B.push('game3d.js has no Morvrax'); break; }
    const got = m[0].match(new RegExp(`\\b${k}: (\\{[^}]*\\})`)); let o = null; try { o = got && Function('return ' + got[1])(); } catch (x) {} if (!o || JSON.stringify(o) !== want) B.push(`the game's ${k} is not world.json's`); }
  for (const t of ['ru', 'lp', 'gu', 'rg']) if (!g3.includes(`o.t === '${t}'`)) B.push(`the game ignores '${t}'`);
  const so = text(`${SRV}/server.js`).match(/const SERVER_ONLY = new Set\(\[([^\]]*)\]/); for (const t of ['cn', 'fp', 'ru', 'lp', 'gu', 'rg']) if (!so || !so[1].includes(`'${t}'`)) B.push(`a player may send '${t}' (server.js SERVER_ONLY)`);
  fs.rmSync(tmp, { recursive: true, force: true });
  ok(!B.length, `Morvrax's moves (kite bot: ${N('ru')} Charges, ${N('lp')} Leaps, ${N('gu')} Gusts in 300 s, longest unreached ${worst.toFixed(1)} s; dodge bot: ${dodge.length} moves, ${dHits} hits, ${dPulls} pulls; ${rage} roar at half life)${B.length ? ': ' + [...new Set(B)].slice(0, 6).join('; ') : ''}`); }
// 22. the Market Board (the real hero.js and market.js): offering costs marketFee and needs the board, a price of 1 to MARKET_MAX and at
// most MARKET_N offers; a buyer pays the price, the seller's mailbox gets it less marketTax; two buyers of one offer: only the first gets it;
// taken back or past MARKET_H hours: the item waits in the mailbox; an offline seller hears of the sale when they come back and picks it up
// at the board; a board file that cannot be written changes nothing; 600 random actions over three heroes make no item and no gold (gold only
// leaves as fees and taxes); the board outlives a restart; broken offers in market.json are left out (the file kept aside); no secret code in its files
{ const RU = await import(new URL(`../../${SRV}/rules.mjs`, import.meta.url)), startHeroes = createRequire(import.meta.url)(`../../${SRV}/hero.js`), fs = await import('node:fs'), B = [];
  const tmp = fs.mkdtempSync(join((await import('node:os')).tmpdir(), 'wyv-')); fs.mkdirSync(join(tmp, 'saves'));
  const out = [], players = new Map(), mk = () => startHeroes({ RU, aedes: { publish: (m, cb) => { out.push([m.topic, JSON.parse(m.payload)]); cb && cb(); } }, TOP: 't/', DATA: tmp, players, allowNew: () => true, importUntil: 0 });
  let HS = mk(); const TOK = { A: 'm'.repeat(24), B: 'n'.repeat(24), C: 'o'.repeat(24) };
  for (const [k, nm, cls] of [['A', 'Anna', 'turf'], ['B', 'Bram', 'herb'], ['C', 'Cor', 'poach']]) HS.hello(k, { tok: TOK[k], fresh: { name: nm, cls } }, '127.0.0.1');
  let s = 11; const R = () => (s = (s * 16807) % 2147483647) / 2147483647, ri = n => Math.floor(R() * n);
  const H = k => HS.heroOf(k), bx = Math.cos(RU.MARKET_A * Math.PI / 180) * RU.CSET_D, bz = Math.sin(RU.MARKET_A * Math.PI / 180) * RU.CSET_D;
  for (const k of 'ABC') { const h = H(k); h.gold = 30000; for (let n = 0; n < 12; n++) h.bag[n] = RU.makeItem(R, ri(5), 5 + ri(30), h.itemId++); players.set(k, { a: '0_0', x: bx + 1, z: bz }); }
  const act = (k, o) => HS.act(k, { a: 'mk', ...o }), last = k => { const m = out.filter(([t, o]) => t === 't/u/' + k && o.t === 'mkt').pop(); return m && m[1]; }, err = k => { const m = out.filter(([t, o]) => t === 't/u/' + k && o.t === 'herr').pop(); return m ? m[1].m : ''; };
  const sig = it => { const { id, ...r } = it; return JSON.stringify(r); }, M = () => HS.market.all();
  const ledger = () => { const its = [...'ABC'].flatMap(k => [...H(k).bag, ...H(k).stash, ...Object.values(H(k).gear)].filter(Boolean)), m = M(); return { its: [...its, ...m.ls.map(L => L.it), ...Object.values(m.mail).flatMap(x => x.its)].map(sig).sort().join('|'), g: [...'ABC'].reduce((n, k) => n + H(k).gold, 0) + Object.values(m.mail).reduce((n, x) => n + x.g, 0) }; };
  let L0 = ledger(), burnt = 0;
  // the board only where it stands; bad prices cost nothing
  players.set('C', { a: '0_0', x: 30, z: 0 }); act('C', { v: 'list', i: 0, p: 100 }); if (!/Stand by the Market Board/.test(err('C')) || M().ls.length) B.push('an offer away from the board');
  players.set('C', { a: '0_0', x: bx + 1, z: bz });
  for (const p of [0, -5, 1.5, '50', RU.MARKET_MAX + 1, null]) act('A', { v: 'list', i: 0, p });
  if (M().ls.length || H('A').gold !== 30000) B.push('a bad price was taken or cost gold');
  // A offers 5, a sixth is refused
  const offered = []; for (let n = 0; n < 6; n++) { offered.push(sig(H('A').bag[n])); act('A', { v: 'list', i: n, p: 1000 * (n + 1) }); }
  const fees = [1, 2, 3, 4, 5].reduce((a, n) => a + RU.marketFee(1000 * n), 0); burnt += fees;
  if (M().ls.length !== 5 || H('A').gold !== 30000 - fees || !H('A').bag[5] || H('A').bag[0]) B.push(`five offers and their fees: ${M().ls.length} offers, gold ${H('A').gold}`);
  if (RU.marketFee(1000) !== 10 || RU.marketFee(50000) !== 500 || RU.marketTax(1000) !== 50 || RU.marketTax(999) !== 50) B.push('fee or tax sums');
  // B sees them, buys one; C tries the same offer at the same time and gets nothing
  act('B', { v: 'see', f: { s: '', r: -1 } }); const seen = last('B'); if (!seen || seen.list.length !== 5 || seen.list[0].p !== 1000 || seen.list.some(x => x.n !== 'Anna')) B.push('the board does not show the offers cheapest first');
  const k1 = seen.list[0].k; act('B', { v: 'buy', k: k1, p: 999 }); if (!/price/.test(err('B'))) B.push('a buy at another price');
  act('B', { v: 'buy', k: k1, p: 1000 }); act('C', { v: 'buy', k: k1, p: 1000 }); burnt += RU.marketTax(1000);
  if (H('B').gold !== 29000 || H('C').gold !== 30000 || !/gone/.test(err('C')) || !H('B').bag.some(it => it && sig(it) === offered[0])) B.push('two buyers of one offer');
  if (M().mail[HS.market.all() && Object.keys(M().mail)[0]]?.g !== 950) B.push('the seller\'s mailbox does not get the price less 5%');
  act('A', { v: 'buy', k: M().ls[0].k ?? M().ls[0].id, p: M().ls[0].p }); if (!/own/.test(err('A'))) B.push('buying your own offer');
  // take back one, let one run out of time
  act('A', { v: 'back', k: M().ls.find(L => L.p === 2000).id }); HS.market.tick(Date.now() / 1000 + RU.MARKET_H * 3600 + 5);
  if (M().ls.length || Object.values(M().mail)[0].its.length !== 4) B.push('taken back and timed-out offers do not wait in the mailbox');
  // A leaves; B buys A's new offer while A is away; A comes back and hears of it, then picks it all up
  act('A', { v: 'list', i: 10, p: 3000 }); burnt += RU.marketFee(3000); HS.bye('A'); const kA = M().ls[0].id;
  act('B', { v: 'buy', k: kA, p: 3000 }); burnt += RU.marketTax(3000); out.length = 0;
  HS.hello('A', { tok: TOK.A }, '127.0.0.1'); const note = out.find(([t, o]) => t === 't/u/A' && o.t === 'mkn');
  if (!note || !/3800 gold and 4 items/.test(note[1].m)) B.push('an offline seller is not told at login: ' + (note && note[1].m));
  const gA = H('A').gold; act('A', { v: 'mail' }); if (H('A').gold !== gA + 950 + 2850 || Object.keys(M().mail).length) B.push('picking up the mail');
  const l1 = ledger(); if (l1.its !== L0.its || l1.g !== L0.g - burnt) B.push(`after the walk-through: items ${l1.its === L0.its}, gold ${l1.g} vs ${L0.g - burnt}`);
  // an offer that runs out while its seller is online: they hear of it; mail with a full bag: what does not fit waits, and they hear that too
  { act('C', { v: 'list', i: 1, p: 50 }); burnt += RU.marketFee(50); out.length = 0; HS.market.tick(Date.now() / 1000 + RU.MARKET_H * 3600 + 5);
    if (!out.some(([t, o]) => t === 't/u/C' && o.t === 'mkn' && /not sold in time/.test(o.m))) B.push('an online seller hears nothing when an offer runs out');
    const keep = H('C').bag.slice(); for (let k = 0; k < RU.BAG_N; k++) if (!H('C').bag[k]) H('C').bag[k] = RU.makeItem(R, 0, 5, H('C').itemId++); const extra = H('C').bag.map((x, k) => keep[k] ? null : x);
    out.length = 0; act('C', { v: 'mail' }); if (!out.some(([t, o]) => t === 't/u/C' && o.t === 'mkn' && /bag is full/.test(o.m)) || HS.market.peek(Object.keys(M().mail).find(k => M().mail[k].its.length) || '').n !== 1) B.push('mail with a full bag');
    H('C').bag.forEach((x, k) => { if (extra[k] && x === extra[k]) H('C').bag[k] = null; }); L0 = { ...L0, its: ledger().its }; act('C', { v: 'mail' }); L0 = { ...L0, its: ledger().its }; }
  // picking up an empty mailbox writes and sends no hero; an item level outside 1..MAXLV is still found by a search (as the nearest end)
  { out.length = 0; const st = fs.statSync(join(tmp, 'market.json')).mtimeMs; act('B', { v: 'mail' });
    if (out.some(([t, o]) => t === 't/u/B' && o.t === 'hero') || !out.some(([t, o]) => t === 't/u/B' && o.t === 'mkt') || fs.statSync(join(tmp, 'market.json')).mtimeMs !== st) B.push('an empty pickup writes or sends the hero');
    const lo = H('B').bag.findIndex(Boolean), hi = H('B').bag.findIndex((x, k) => x && k > lo); H('B').bag[lo].ilvl = 0; H('B').bag[hi].ilvl = 99;
    act('B', { v: 'list', i: lo, p: 20 }); act('B', { v: 'list', i: hi, p: 21 }); burnt += 2 * RU.marketFee(20);
    act('A', { v: 'see', f: { s: '', r: -1, lo: 1, hi: RU.MAXLV, u: 0 } }); const fnd = last('A').list.filter(L => L.p === 20 || L.p === 21).length;
    act('A', { v: 'see', f: { s: '', r: -1, lo: 1, hi: 10, u: 0 } }); const lowF = last('A').list.some(L => L.p === 20), hiOut = !last('A').list.some(L => L.p === 21);
    if (fnd !== 2 || !lowF || !hiOut) B.push(`items at level 0 and 99 on the board: ${fnd} found`);
    for (const L of M().ls.filter(L => L.p === 20 || L.p === 21)) act('B', { v: 'back', k: L.id }); act('B', { v: 'mail' }); L0 = { ...L0, its: ledger().its }; }
  // the board's file cannot be written (a folder in the way of market.json.tmp): offering, buying, taking back and picking up change nothing at all
  { act('A', { v: 'list', i: 11, p: 500 }); burnt += RU.marketFee(500); act('C', { v: 'list', i: 0, p: 300 }); burnt += RU.marketFee(300); fs.mkdirSync(join(tmp, 'market.json.tmp'));
    const g0 = ledger(), snap = JSON.stringify(M()), hA = JSON.stringify(H('A')), hB = JSON.stringify(H('B')), kA = M().ls.find(L => L.p === 500).id;
    act('B', { v: 'buy', k: kA, p: 500 }); act('A', { v: 'back', k: kA }); act('B', { v: 'list', i: 3, p: 900 }); let threw = false; try { HS.market.tick(Date.now() / 1000 + RU.MARKET_H * 3600 + 5); } catch (e) { threw = true; } if (!threw) B.push('a tick that cannot write says nothing');
    const gB = H('B').gold; act('A', { v: 'mail' });
    if (JSON.stringify(M()) !== snap || JSON.stringify(H('A')) !== hA || JSON.stringify(H('B')) !== hB || ledger().g !== g0.g || ledger().its !== g0.its || !/closed/.test(err('B'))) B.push('a board that cannot be written still changed something');
    fs.rmdirSync(join(tmp, 'market.json.tmp')); }
  // 600 random actions: nothing made, gold leaves only as fees and taxes, ids stay one per hero
  for (let n = 0; n < 600 && !B.length; n++) {
    const k = 'ABC'[ri(3)], v = ['see', 'list', 'list', 'buy', 'buy', 'back', 'mail', 'tick'][ri(8)], h = H(k), g0 = [...'ABC'].reduce((a, q) => a + H(q).gold, 0) + Object.values(M().mail).reduce((a, x) => a + x.g, 0);
    if (R() < .03) { HS.bye(k); HS.hello(k, { tok: TOK[k] }, '127.0.0.1'); }
    if (v === 'tick') HS.market.tick(Date.now() / 1000 + (R() < .5 ? 0 : RU.MARKET_H * 3600 + 5));
    else if (v === 'list') { const i = ri(26) - 1, p = R() < .1 ? ri(3) - 1 : 1 + ri(40000); act(k, { v, i, p }); }
    else if (v === 'buy' || v === 'back') { const L = M().ls[ri(M().ls.length + 1)]; act(k, { v, k: L ? L.id : 999999, p: L ? (R() < .1 ? L.p + 1 : L.p) : 5 }); }
    else act(k, { v, f: { s: 'ring', r: ri(6) - 1, lo: 1, hi: 50, u: 0 } });
    const g1 = [...'ABC'].reduce((a, q) => a + H(q).gold, 0) + Object.values(M().mail).reduce((a, x) => a + x.g, 0);
    if (g1 > g0) B.push(`gold made by ${v}`);
    burnt += g0 - g1;
    for (const q of 'ABC') { const ids = [...H(q).bag, ...H(q).stash, ...Object.values(H(q).gear)].filter(Boolean).map(it => it.id); if (new Set(ids).size !== ids.length) B.push(`${q} has an item id twice after ${v}`); }
  }
  const l2 = ledger(); if (l2.its !== L0.its || l2.g !== L0.g - burnt) B.push(`after 600 random actions: items ${l2.its === L0.its}, gold ${l2.g} vs ${L0.g - burnt}`);
  // the board outlives a restart; a broken market.json is moved aside, never overwritten
  HS.flushAll(); const before = JSON.stringify(M()); HS = mk(); if (JSON.stringify(HS.market.all()) !== before) B.push('the board is not the same after a restart');
  if (/m{24}|n{24}|o{24}/.test(fs.readFileSync(join(tmp, 'market.json'), 'utf8'))) B.push('market.json holds a secret code');
  { const j = JSON.parse(fs.readFileSync(join(tmp, 'market.json'), 'utf8')), n0 = j.ls.length; j.ls.push({ id: 'x' }, { id: 99999, sid: 'zz', it: null, p: 5, t1: 9e9 }); fs.writeFileSync(join(tmp, 'market.json'), JSON.stringify(j)); HS = mk();
    if (HS.market.all().ls.length !== n0 || !fs.readdirSync(tmp).some(f => f.startsWith('market.json.bad-'))) B.push('broken offers in market.json are not left out with the file kept aside');
    for (const f of fs.readdirSync(tmp)) if (f.startsWith('market.json.bad-')) fs.rmSync(join(tmp, f)); }
  fs.writeFileSync(join(tmp, 'market.json'), '{broken'); HS = mk(); if (HS.market.all().ls.length || !fs.readdirSync(tmp).some(f => f.startsWith('market.json.bad-'))) B.push('a broken market.json is not moved aside');
  const logN = fs.readFileSync(join(tmp, 'market.log'), 'utf8').trim().split('\n').length; if (logN < 10 || /m{24}|n{24}|o{24}/.test(fs.readFileSync(join(tmp, 'market.log'), 'utf8') + fs.readFileSync(join(tmp, 'market.json.' + fs.readdirSync(tmp).find(f => f.startsWith('market.json.bad-')).slice(12)), 'utf8'))) B.push('market.log is missing or holds a secret code');
  fs.rmSync(tmp, { recursive: true, force: true });
  ok(!B.length, `Market Board: fee ${RU.marketFee(1000)} on 1,000 gold, 5 offers each, tax 5%, first buyer wins, back and timed out to the mailbox, an offline seller told at login, 600 random actions make nothing (${burnt} gold left as fees and taxes), the board outlives a restart${B.length ? ': ' + B.join('; ') : ''}`); }
// 23. homes and the Storehouse: every resident lives in an area with a road, stands clear of the camps and of their house, and asks more for
// each level; the real hero.js builds only by the resident, with the road open, for the gold and the materials, one level at a time;
// the store fills by the hour up to HOME_FULL hours and keeps what waited when the house grows; the Storehouse gives it out only in Millbrook,
// as much as the pouch holds, and collecting every quarter hour loses nothing; a forged save gets no houses it did not pay for
{ const RU = await import(new URL(`../../${SRV}/rules.mjs`, import.meta.url)), startHeroes = createRequire(import.meta.url)(`../../${SRV}/hero.js`), fs = await import('node:fs'), os = await import('node:os');
  const W = JSON.parse(text(`${SRV}/world.json`)).areas, bad = [];
  for (const [a, Q] of Object.entries(RU.HOMES)) {
    if (!Object.hasOwn(RU.ROAD_LV, a) || !W[a]) bad.push(`${a} has no road`);
    if (Q.lv.length !== RU.HOME_MAX || Q.tale.length !== RU.HOME_MAX + 1) bad.push(`${a}: ${Q.lv.length} levels, ${Q.tale.length} tales`);
    Q.lv.forEach((N, i) => { const P = Q.lv[i - 1]; if (!(N.gold > 0) || Object.keys(N.need).some(m => !RU.MATS[m]) || Object.keys(N.rate).some(m => !RU.MATS[m]) || (P && (N.gold <= P.gold || Object.entries(P.rate).some(([m, r]) => (N.rate[m] || 0) < r) || Object.values(N.rate).reduce((x, y) => x + y) <= Object.values(P.rate).reduce((x, y) => x + y)))) bad.push(`${a} level ${i + 1}`); });
    const near = Math.min(...(W[a] && W[a].camps || []).map(c => Math.hypot(c.x - Q.x, c.z - Q.z))); if (near < 40) bad.push(`${Q.who} stands ${near.toFixed(0)} m from a camp`);
    if (Object.hasOwn(RU.CLASS_START, Q.kind) || Object.hasOwn(JSON.parse(text(`${SRV}/world.json`)).kinds || {}, Q.kind)) bad.push(`${Q.who}: kind ${Q.kind} is a class or monster id (the public wiki refuses it)`);
    const [hx, hz] = Q.house; if (Math.abs(Q.x - hx) < 5.9 + 1 && Math.abs(Q.z - hz) < 2.4 + 1) bad.push(`${Q.who} stands in her house`);
    for (const P of JSON.parse(text(`${DEV}/tiles/${a}/tile.json`)).props || []) if (Math.abs(P.x - hx) < 7.5 && Math.abs(P.z - hz) < 4.5 || Math.hypot(P.x - Q.x, P.z - Q.z) < 2) bad.push(`a ${P.t} (prop ${P.id}) stands in the house or on ${Q.who}`); }
  const g = text(`${DEV}/game3d.js`); if (!/NPCS\.push\(\{ id: 'res', res: AREA/.test(g) || !/id: 'pakhuis'/.test(g) || !/const HOME_BOX = \{/.test(g)) bad.push('the game has no resident, Storehouse or house box');
  if (!/NPC_EAT\.t = performance\.now\(\); if \(NPC_EAT\.down\.size\) NPC_EAT\.wait = true;/.test(g) || !/npc\.addEventListener\('click', ev => \{ if \(NPC_EAT\.wait && ev\.timeStamp - NPC_EAT\.t < 3000 \|\| ev\.timeStamp <= NPC_EAT\.until \|\| ev\.timeStamp - NPC_EAT\.t < 400\)[^\n]*\}, true\);/.test(g)) bad.push('a tap that opens a panel can press a paid button under the finger (npcGuard)');
  for (const [a, Q] of Object.entries(RU.HOMES)) if (!new RegExp(`(\\{ |\\n  )${Q.kind}: \\[\\[`).test(g.slice(g.indexOf('const HOME_BOX = {'))) || !g.includes(`kind === '${Q.kind}'`) && Q.kind !== 'cottage') bad.push(`${Q.who}: the game has no ${Q.kind} house or boxes`);
  if (!/function collide\(o, r\) \{[\s\S]{0,300}b\.r === undefined/.test(g)) bad.push('collide() does not stop a hero at a box (house, shed)');
  ok(!bad.length, `homes: ${Object.values(RU.HOMES).map(Q => Q.who).join(', ')}, ${RU.HOME_MAX} levels each, dearer and bigger every level, clear of the camps and of the trees and props of the tile${bad.length ? ': ' + bad.join('; ') : ''}`);
  const tmp = fs.mkdtempSync(join(os.tmpdir(), 'wyv-')); fs.mkdirSync(join(tmp, 'saves'));
  const out = [], players = new Map(), HS = startHeroes({ RU, aedes: { publish: (m, cb) => { const o = JSON.parse(m.payload); if (o.t !== 'hero') out.push(o); cb && cb(); } }, TOP: 't/', DATA: tmp, players, allowNew: () => true, importUntil: 0 });
  const A = '-1_0', Q = RU.HOMES[A], B = [], tok = 'w'.repeat(24);
  HS.hello('w1', { tok, fresh: { name: 'Wenna', cls: 'herb' } }, '127.0.0.1'); const h = HS.heroOf('w1'), P = { a: A, x: Q.x + 1, z: Q.z }; players.set('w1', P);
  const act = o => { out.length = 0; HS.act('w1', o); return out.find(m => m.t === 'herr'); }, H = () => h.homes[A], ago = hrs => { H().t -= hrs * 3600; };
  if (!h.homes || Object.keys(h.homes).length) B.push('a new hero has houses');
  h.gold = 1e6; if (!act({ a: 'home' }) || Object.keys(h.homes).length) B.push('built without the road');
  h.roads.push(A); P.x = Q.x + RU.HOME_R + 1; if (!act({ a: 'home' }) || H()) B.push('built away from the resident');
  P.x = Q.x + 1; P.a = '0_1'; h.roads.push('0_1'); if (!act({ a: 'home' }) || H()) B.push('built in another area'); P.a = A;
  h.gold = Q.lv[0].gold - 1; if (!act({ a: 'home' }) || H() || h.gold !== Q.lv[0].gold - 1) B.push('built without the gold');
  h.gold = 1e6; if (act({ a: 'home' }) || !H() || H().lv !== 1 || h.gold !== 1e6 - Q.lv[0].gold) B.push('the first level');
  if (!act({ a: 'home' }) || H().lv !== 1) B.push('level 2 without its materials');
  ago(2.5); const s1 = RU.homeStore(A, H(), Date.now() / 1000); if (s1.marigold !== 2) B.push(`2.5 hours at level 1 hold ${s1.marigold} marigold`);
  if (!act({ a: 'collect' })) B.push('collected out of town');
  P.a = '0_0'; P.x = 4; P.z = 4; const m0 = h.mats.marigold || 0; if (act({ a: 'collect' }) || h.mats.marigold !== m0 + 2 || !out.some(m => m.t === 'homegot' && m.got.marigold === 2)) B.push('the first collect');
  if (!act({ a: 'collect' }) || h.mats.marigold !== m0 + 2) B.push('collected twice');
  ago(.5); if (act({ a: 'collect' }) || h.mats.marigold !== m0 + 3) B.push('the half hour left over was lost');
  ago(99); if (RU.homeStore(A, H(), Date.now() / 1000).marigold !== Q.lv[0].rate.marigold * RU.HOME_FULL) B.push('the store holds more than its hours');
  h.mats.marigold = RU.MAT_MAX; if (act({ a: 'collect' }) !== undefined && (h.mats.marigold !== RU.MAT_MAX || RU.homeStore(A, H(), Date.now() / 1000).marigold !== 20)) B.push('a full pouch lost the store');
  h.mats.marigold = 0; P.a = A; P.x = Q.x; P.z = Q.z; h.mats.silverleaf = 10; const w0 = RU.homeStore(A, H(), Date.now() / 1000, true).marigold;
  if (act({ a: 'home' }) || H().lv !== 2 || h.mats.silverleaf || Math.abs(RU.homeStore(A, H(), Date.now() / 1000, true).marigold - w0) > .01) B.push('level 2 kept what waited and took the silverleaf');
  for (let L = 2; L < RU.HOME_MAX; L++) { h.mats = { silverleaf: 99, nightshade: 99 }; if (act({ a: 'home' }) || H().lv !== L + 1) B.push(`level ${L + 1}`); }
  h.mats = { silverleaf: 99, nightshade: 99 }; const gl = h.gold; if (!act({ a: 'home' }) || H().lv !== RU.HOME_MAX || h.gold !== gl) B.push('beyond the last level');
  P.a = '0_0'; P.x = 4; P.z = 4; act({ a: 'collect' }); h.mats = {}; let got = 0; for (let k = 0; k < 40; k++) { ago(.25); act({ a: 'collect' }); } got = h.mats.nightshade || 0;
  if (got < 9 || got > 10) B.push(`ten hours collected every quarter hour gave ${got} nightshade (1 an hour)`);
  if (!act({ a: 'dev', v: 'hours', n: 10 }) || RU.homeStore(A, H(), Date.now() / 1000).nightshade) B.push('the hours tool without a dev key');
  // a second resident: the miner's road, his price, his ore, and the Storehouse gives out both houses at once
  { const M = '2_1', Q2 = RU.HOMES[M]; if (Q2) { P.a = M; P.x = Q2.x; P.z = Q2.z; h.gold = Q2.lv[0].gold; h.mats = {}; h.roads = h.roads.filter(r => r !== M);
      if (!act({ a: 'home' }) || h.homes[M]) B.push('the miner built without the road'); h.roads.push(M);
      { const e = act({ a: 'home' }); if (e || !h.homes[M] || h.gold !== 0) B.push('the miner\'s first level: ' + (e && e.m)); } h.mats.blackiron = 10; h.gold = 1e7;
      for (let L = 1; L < RU.HOME_MAX && h.homes[M]; L++) { h.mats = { blackiron: 99, starmetal: 99 }; if (act({ a: 'home' }) || h.homes[M].lv !== L + 1) B.push(`miner level ${L + 1}`); }
      if (h.homes[M]) h.homes[M].t -= 20 * 3600; h.homes[A].t -= 20 * 3600; P.a = '0_0'; P.x = 4; P.z = 4; h.mats = {};
      if (act({ a: 'collect' }) || h.mats.starmetal !== 20 || h.mats.iron !== 80 || h.mats.blackiron !== 40 || h.mats.nightshade !== 20) B.push('one collect for both houses: ' + JSON.stringify(h.mats)); } }
  // a forged file: a house above the top, a start in the future, a store far too full, an unknown area
  HS.forget(tok); const f = join(tmp, 'saves', tok + '.json'), F = JSON.parse(fs.readFileSync(f, 'utf8'));
  F.homes = { [A]: { lv: 99, t: Date.now() / 1000 + 1e6, got: { nightshade: 9999, gold: 5 } }, '9_9': { lv: 3, t: 0 }, __proto__x: 1 }; fs.writeFileSync(f, JSON.stringify(F));
  HS.hello('w2', { tok }, '127.0.0.1'); const h2 = HS.heroOf('w2'), H2 = h2.homes[A];
  if (Object.keys(h2.homes).length !== 1 || H2.lv !== RU.HOME_MAX || H2.t > Date.now() / 1000 + 1 || H2.got.nightshade > RU.HOME_FULL || H2.got.gold) B.push('a forged file kept its houses: ' + JSON.stringify(h2.homes));
  const imp = startHeroes({ RU, aedes: { publish: (m, cb) => cb && cb() }, TOP: 't/', DATA: tmp, players: new Map(), allowNew: () => true, importUntil: Infinity });
  imp.hello('w3', { tok: 'x'.repeat(24), save: { name: 'Mover', cls: 'turf', lvl: 20, gold: 10, homes: { [A]: { lv: 5, t: 0 } } } }, '127.0.0.1');
  if (Object.keys(imp.heroOf('w3').homes || {}).length) B.push('a moved browser save brought houses');
  ok(!B.length, `server homes: ${Q.who} builds for ${Q.lv.map(N => N.gold).join('/')} gold; only by her, with the road open, with the gold and materials, up to level ${RU.HOME_MAX}; the store holds ${RU.HOME_FULL} hours and survives a full pouch and a bigger house; collected only in Millbrook, a quarter hour at a time loses nothing; a forged save is cut back${B.length ? ': wrong for ' + B.join(', ') : ''}`);
  fs.rmSync(tmp, { recursive: true, force: true }); }
// 24. the Wyvern Herald's cult: a Wyvern Cultist is exactly as strong as a Wolf-Man and a Flamecaller as a Hedge Hag (also ranged, and drifting as she does), in the game and in
// world.json; the server counts both; a cult camp holds only the cult and its wyverns, never a kind a villager of its tile asks for, and a tile
// gives the cult at most 15% of its monsters (plus one camp); the bounty asks for Cultists from level 10, when there is a camp at most level 11
{ const W = JSON.parse(text(`${SRV}/world.json`)), K = W.kinds, B = [], RU = await import(new URL(`../../${SRV}/rules.mjs`, import.meta.url));
  const HK = JSON.parse(text(`${SRV}/hero.js`).match(/KINDS = (\[[^\]]*\])/)[1].replace(/'/g, '"'));
  const same = (a, b, f) => f.every(k => JSON.stringify(K[a][k]) === JSON.stringify(K[b][k]));
  if (!K.cultist || !K.flamecaller) B.push('world.json lacks the cult kinds');
  else { const F = ['hp', 'dmg', 'speed', 'aggro', 'xp', 'ranged', 'big', 'boss'];
    if (!same('cultist', 'nekker', F)) B.push('a Cultist is not a Wolf-Man in strength'); if (!same('flamecaller', 'witte', F) || !K.flamecaller.ranged || !K.flamecaller.drift) B.push('a Flamecaller is not a Hedge Hag in strength or movement'); }
  for (const k of ['cultist', 'flamecaller']) if (!HK.includes(k)) B.push(`hero.js does not count ${k}`);
  if (!/ghost: kind === 'ghost' \|\| kind === 'witte' \|\| !!W\.kinds\[kind\]\.drift/.test(text(`${SRV}/world.js`)) || !/ghost = e\.ghost \|\| e\.drift/.test(text(`${DEV}/game3d.js`))) B.push('game or server does not move a drifting kind as a Hedge Hag');
  const CULT = ['cultist', 'flamecaller'], OK = [...CULT, 'wyrmling', 'fenwyvern', 'wyvern'], low = [];
  for (const t of readdirSync(`${DEV}/tiles`).filter(t => existsSync(`${DEV}/tiles/${t}/tile.json`))) {
    const T = JSON.parse(text(`${DEV}/tiles/${t}/tile.json`)), asked = (T.npcs || []).filter(n => n.quest).map(n => n.quest.kind), camps = (T.camps || []).filter(c => !c.boss);
    const cc = camps.filter(c => c.kinds.some(k => CULT.includes(k))), n = camps.reduce((s, c) => s + c.kinds.length, 0), f = cc.reduce((s, c) => s + c.kinds.filter(k => CULT.includes(k)).length, 0);
    for (const c of cc) { if (!c.kinds.every(k => OK.includes(k))) B.push(`${t}: a cult camp holds ${c.kinds.join('+')}`); if (c.kinds.some(k => asked.includes(k))) B.push(`${t}: a cult camp holds a kind its villager asks for`); }
    if (f > Math.round(n * .15) + Math.max(0, ...cc.map(c => c.kinds.length))) B.push(`${t}: ${f} of ${n} monsters follow the cult`);
    for (const c of cc) if (c.kinds.includes('cultist')) low.push(c.lv);
  }
  const asks = new Set(); for (let i = 0; i < 400; i++) { const r = (i * 7919 % 400) / 400; asks.add(RU.bountyOffer(() => r, 10).kind); asks.add(RU.bountyOffer(() => r, 9).kind === 'cultist' ? 'nine' : ''); }
  if (!asks.has('cultist') || asks.has('nine')) B.push('the bounty does not ask for Cultists from level 10 only');
  if (!low.length || Math.min(...low) > 11) B.push(`the lowest Cultist camp is level ${Math.min(...low)}`);
  const all = [W, ...Object.values(W.areas || {})].flatMap(A => A.camps.filter(c => !c.boss).flatMap(c => c.kinds)), fo = all.filter(k => [...CULT, 'poacher'].includes(k)).length;
  ok(!B.length, `the Herald's cult: Cultist = Wolf-Man, Flamecaller = Hedge Hag (ranged), the server counts both, cult camps hold only the cult and its wyverns and no asked kind, at most 15% a tile; bounty from level 10 (lowest camp level ${Math.min(...low)}); followers ${fo} of ${all.length} monsters (${(100 * fo / all.length).toFixed(1)}%)${B.length ? ': ' + B.join('; ') : ''}`);
}
console.log(fails.length ? `\n${fails.length} check(s) failed` : '\nall checks passed');
process.exit(fails.length ? 1 : 0);
