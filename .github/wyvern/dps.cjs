// Not part of CI (needs a GPU Chrome and 3 minutes). Run from the repo root: node .github/wyvern/dps.cjs . <out dir> [seconds] [turf|herb|poach|all] [level] (CHROME=path to chrome)
// sustained DPS per class: level 50, best rolled gear for that class, a damage talent build, real mana; 60 s on one pinned monster that cannot die
const pp = require('puppeteer-core'), http = require('http'), fs = require('fs'), path = require('path'), { pathToFileURL } = require('url');
const ROOT = process.argv[2], OUT = process.argv[3], SECS = +(process.argv[4] || 60), ONLY = process.argv[5] === 'all' ? '' : process.argv[5], LV = Math.max(1, Math.min(50, +(process.argv[6] || 50))); fs.mkdirSync(OUT, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.css': 'text/css', '.bin': 'application/octet-stream' };
const web = http.createServer((q, r) => { let p = decodeURIComponent(q.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); r.end(d); }); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
// the damage talents, filled in this order with the points a hero of that level has (one per level after the first)
const TAL_ORDER = ['spade', 'gut', 'twin', 'wild', 'kaars', 'after', 'eye', 'pierce', 'well', 'wide'], TAL = {};
for (let n = LV - 1, i = 0; n > 0 && i < TAL_ORDER.length; i++) { TAL[TAL_ORDER[i]] = Math.min(5, n); n -= TAL[TAL_ORDER[i]]; }
const NAMES = { turf: 'Man-at-Arms', herb: 'Alchemist', poach: 'Poacher' };
web.listen(0, '127.0.0.1', async () => {
  const RU = await import(pathToFileURL(path.join(ROOT, 'dev-ab61133ab2a1/poldergeist/rules.js')).href);
  const bestGear = (cls, L) => RU.BEST_GEAR(cls, L); // the reference gear in the rules (looseHero uses it too)
  const U = `http://127.0.0.1:${web.address().port}/dev-ab61133ab2a1/poldergeist/?offline=1&area=0_0`, res = {};
  const b = await pp.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', protocolTimeout: 600000, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const cls of ONLY ? [ONLY] : ['turf', 'herb', 'poach']) {
    const r = res[cls] = {}, p = await b.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message.slice(0, 150)));
    try {
      await p.setViewport({ width: 1280, height: 800 }); await p.goto(U);
      await p.evaluate(() => { localStorage.clear(); localStorage.setItem('pg.save2', JSON.stringify({ fresh: true, name: 'Bot', cls: 'turf' })); localStorage.setItem('pg.online', '0'); });
      await p.goto(U); await p.waitForFunction(() => [...document.querySelectorAll('button')].some(x => x.textContent.trim() === 'Begin'), { timeout: 120000, polling: 500 });
      await p.evaluate(n => { const bs = [...document.querySelectorAll('button')]; bs.find(x => x.textContent.includes(n) && x.textContent.length > 20).click(); const cb = [...document.querySelectorAll('input[type=checkbox]')].find(c => /online/i.test(c.parentElement.textContent)); if (cb && cb.checked) cb.click(); bs.find(x => x.textContent.trim() === 'Begin').click(); }, NAMES[cls]);
      await p.waitForFunction(() => { try { const d = JSON.parse(localStorage.getItem('pg.save2')); return d && !d.fresh && Array.isArray(d.bag); } catch (e) { return false; } }, { timeout: 120000, polling: 1000 });
      const gear = bestGear(cls, LV);
      await p.evaluate((G, T, L) => { const d = JSON.parse(localStorage.getItem('pg.save2')); d.lvl = L; d.xp = 0; d.gear = G; d.tal = T; d.dmgv = 1; d.tut = 9; localStorage.setItem('pg.save2', JSON.stringify(d)); }, gear, TAL, LV);
      await p.goto(U); await p.waitForFunction(() => [...document.querySelectorAll('button')].some(x => /^Continue/.test(x.textContent.trim()) && x.offsetParent), { timeout: 120000, polling: 500 });
      await p.evaluate(() => [...document.querySelectorAll('button')].find(x => /^Continue/.test(x.textContent.trim()) && x.offsetParent).click());
      await p.waitForFunction(() => window.__v3 && window.__v3.hasChar && window.__v3.player.h, { timeout: 120000, polling: 1000 }); await sleep(4000);
      r.cls = await p.evaluate(() => window.__v3.cls); r.lvl = await p.evaluate(() => window.__v3.lvl); r.stats = await p.evaluate(() => { const s = window.__v3.stats; return { dmg: s.dmg, dmgPct: s.dmgPct, fire: s.fire, crit: s.crit, mp: window.__v3.player.maxMp }; });
      // the dummy: the nearest living monster, pinned in an open spot, cannot die or hurt; everything else sent far away
      r.out = await p.evaluate(async SECS => { const V = window.__v3, P = V.player;
        const live = V.enemies.filter(e => !e.dead && e.rise >= 1); if (!live.length) return { err: 'no monster' };
        const e = live.sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z))[0];
        for (const o of V.enemies) if (o !== e) { o.hp = 0; o.dead = true; }
        const X = e.x, Z = e.z; e.maxHp = e.hp = 1e9; e.dmg = [0, 0];
        V.teleport(X + 2.5, Z); await new Promise(r => setTimeout(r, 1500));
        let dealt = 0, last = e.hp, casts = {}, mp0 = P.mp, t0 = performance.now(), frames0 = V.info.render.frame;
        const CL = { turf: [0, 1, 3], herb: [0, 1, 3], poach: [0, 1, 2, 3] }[V.cls];
        await new Promise(done => { const iv = setInterval(() => {
          if (e.hp < last) dealt += last - e.hp; e.hp = 1e9; last = e.hp; e.x = X; e.z = Z; e.dead = false;
          P.hp = P.maxHp; const d = Math.hypot(P.x - X, P.z - Z); if (d > 3.2) V.teleport(X + 2.5, Z);
          P.face = Math.atan2(X - P.x, Z - P.z); V.aim = e;
          for (const k of CL) { const before = P.mp; V.useSkill(k); if (P.mp < before) casts[k] = (casts[k] || 0) + 1; }
          if (V.cls === 'poach') V.basicShot([X - P.x, Z - P.z].map(v => v / (Math.hypot(X - P.x, Z - P.z) || 1))); // the free knife throw (it has its own cooldown)
          V.swing();
          if (performance.now() - t0 > SECS * 1000) { clearInterval(iv); done(); } }, 50); });
        await new Promise(r => setTimeout(r, 1500)); if (e.hp < last) dealt += last - e.hp;
        const secs = (performance.now() - t0) / 1000;
        return { dps: Math.round(dealt / secs), dealt, secs: +secs.toFixed(1), casts, fps: Math.round((V.info.render.frame - frames0) / secs), kind: e.kind, monLv: e.lv };
      }, SECS);
      await p.screenshot({ path: path.join(OUT, cls + '.png') });
    } catch (e) { r.FAIL = e.stack.slice(0, 300); }
    r.errs = errs.slice(0, 4); await p.close();
  }
  await b.close(); web.close(); console.log(JSON.stringify(res, null, 1));
});
