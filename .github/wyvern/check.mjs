// Wyvern Me Crazy: fast checks that every pull request must pass (run from the repo root: node .github/wyvern/check.mjs)
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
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

console.log(fails.length ? `\n${fails.length} check(s) failed` : '\nall checks passed');
process.exit(fails.length ? 1 : 0);
