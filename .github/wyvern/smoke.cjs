// Wyvern Me Crazy smoke test: a real (headless) browser starts the game offline and plays the first seconds.
// BASE = where the repo is served (default http://localhost:8080). CHROME = optional browser path (uses puppeteer-core then).
let puppeteer; try { puppeteer = require('puppeteer'); } catch (e) { puppeteer = require('puppeteer-core'); }
const BASE = process.env.BASE || 'http://localhost:8080';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fails = [];
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) fails.push(msg); };

// average brightness (0-255) of the middle of the screen, from a real screenshot
async function seen(p) {
  const png = await p.screenshot({ encoding: 'base64' });
  return p.evaluate(async src => { const im = new Image(); im.src = 'data:image/png;base64,' + src; await im.decode();
    const c = document.createElement('canvas'); c.width = 80; c.height = 60; const g = c.getContext('2d');
    g.drawImage(im, im.width * .3, im.height * .25, im.width * .4, im.height * .4, 0, 0, 80, 60);
    const d = g.getImageData(0, 0, 80, 60).data; let t = 0; for (let i = 0; i < d.length; i += 4) t += (d[i] + d[i + 1] + d[i + 2]) / 3; return t / (d.length / 4); }, png);
}

async function open(b, phone) {
  const p = await b.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|fly\.dev|WebSocket/.test(m.text())) errs.push(m.text()); });
  if (phone) await p.emulate(puppeteer.KnownDevices['Pixel 5']); else await p.setViewport({ width: 900, height: 560 }); // small: software rendering in CI is slow
  return { p, errs };
}

// open the menu and press Begin. The click runs after the call returns: building the world on a slow software-GPU runner
// can block the page for minutes, and a call that waits on the click itself then times out. If the game has not started
// after 120 s, try once more in a fresh tab; a real start bug fails both times. Returns the tab and the try that worked (0 = none).
async function begin(b, phone, url) {
  let t;
  for (let n = 1; n <= 2; n++) {
    t = await open(b, phone);
    try {
      await t.p.goto(url); await t.p.evaluate(() => localStorage.clear());
      await t.p.goto(url);
      await t.p.waitForSelector('#st-new', { visible: true, timeout: 90000 }); await sleep(800);
      if (phone) await t.p.tap('#st-new');
      else await t.p.evaluate(() => { setTimeout(() => document.querySelector('#st-new').click(), 0); });
      await t.p.waitForFunction(() => window.__v3 && !document.body.classList.contains('menu'), { timeout: 120000, polling: 1000 });
      return { ...t, n };
    } catch (e) {
      console.log(`note start try ${n} did not finish: ${e.message}`);
      if (n === 1) await Promise.race([t.p.close().catch(() => {}), sleep(10000)]);
    }
  }
  return { ...t, n: 0 };
}

(async () => {
  const b = await puppeteer.launch({
    headless: 'new', executablePath: process.env.CHROME || undefined, protocolTimeout: 150000,
    args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
  });
  try {
    // 1. the old address on a PC: redirect, menu, begin, first tip, help screen
    let { p, errs, n } = await begin(b, false, `${BASE}/poldergeist/play/?offline`);
    ok(new URL(p.url()).pathname.endsWith('/wyvern/'), `old address lands on /wyvern/ (${p.url()})`);
    ok(n > 0, `game starts after Begin${n === 2 ? ' (on the second try)' : ''}`);
    if (!n) throw new Error('the game did not start in two tries');
    await sleep(3000);
    ok(await p.evaluate(() => { const c = document.querySelector('#gl'); return c.width > 100 && c.height > 100; }), 'the 3D canvas has a real size');
    console.log('note', await p.evaluate(() => document.querySelector('#stats').textContent)); // fps, detail tier (hi/lo), triangles, draw calls
    ok(await seen(p) > 12, 'the 3D world is visible (screen not black)');
    ok(/^TIP 1\//.test(await p.evaluate(() => document.querySelector('#tut').innerText)), 'first tutorial tip shows');
    await p.keyboard.press('KeyH'); await sleep(400);
    ok(await p.evaluate(() => document.querySelectorAll('#help .hr').length) >= 10, 'help screen opens with H');
    { const bad = await p.evaluate(() => { const V = window.__v3, T = V.NPCS.filter(n => n.toll); return T.length ? T.filter(n => !V.ground.freeAt(n.x, n.z, .5) || V.ground.pondDepth(n.x, n.z) >= .05).map(n => `${n.role} (${n.x.toFixed(1)}, ${n.z.toFixed(1)})`) : ['no toll-keepers']; }); ok(!bad.length, `every toll-keeper in Millbrook stands on a free, dry spot${bad.length ? ': ' + bad.join('; ') : ''}`); }
    await p.keyboard.press('KeyH');
    const pos = () => p.evaluate(() => document.querySelector('#stats').textContent.replace(/^.*·\s*/, ''));
    // software rendering in CI can run at a few frames per second: hold D until the hero has moved (max 40 s)
    const at0 = await pos(); let at1 = at0; await p.keyboard.down('KeyD');
    for (let i = 0; i < 80 && at1 === at0; i++) { await sleep(500); at1 = await pos(); }
    await p.keyboard.up('KeyD');
    const fps = await p.evaluate(() => document.querySelector('#stats').textContent.split('·')[0].trim());
    ok(/X -?\d+ Y -?\d+/.test(at1) && at1 !== at0, `the hero walks with D (${at0} -> ${at1}, ${fps})`);
    await p.keyboard.press('Tab'); await sleep(300);
    ok(await p.evaluate(() => !document.activeElement || !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)), 'Tab keeps you in the game (chat not focused)');
    // item icons: the atlas loads, the hotbar and the bag show icons, the tooltip and the loot toast too
    ok(await p.waitForFunction(() => document.querySelector('.slot[data-a="hp"] .ico'), { timeout: 20000 }).then(() => true, () => false), 'item icons load (hotbar draught)');
    ok(await p.evaluate(() => { const V = window.__v3; V.bag[0] = { id: 9e6, name: 'Fierce Hunting Spade of Wealth', slot: 'weapon', g: '/', rar: 1, ilvl: 3, stats: { dmg: 4 } }; V.toggleInv(); const n = document.querySelectorAll('#bag .ico, #gear .ico').length; V.toggleInv(); return n >= 3; }), 'bag and gear show item icons');
    ok(await p.evaluate(() => { const V = window.__v3; V.toastLoot({ rar: 3, name: "King's Crown", info: { css: '#ff9a3a' }, it: { id: 9e6 + 1, name: "King's Crown", slot: 'head', g: 'W', rar: 3, ilvl: 20, stats: { armor: 14 } } });
      return !!document.querySelector('#lootmsg .ico') && /King's Crown/.test(document.querySelector('#lootmsg').textContent); }), 'loot toast shows the item icon');
    ok(await p.evaluate(async () => { const V = window.__v3; V.openNpc(V.NPCS.find(n => n.id === 'wubbe')); await new Promise(r => setTimeout(r, 300));
      const el = document.querySelector('#npc .row .ico'), b = el && el.getBoundingClientRect(); V.closeNpc(); return !!b && b.width > 20 && Math.abs(b.width - b.height) < 1; }), 'shop rows show square item icons');
    ok(!errs.length, `no JS errors on PC${errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''}`);
    await p.close();

    // 1b. the icon atlas fails to load: the game still starts and keeps the old glyphs
    ({ p, errs } = await open(b, false));
    const cdp = await p.createCDPSession(); await cdp.send('Network.enable'); await cdp.send('Network.setBlockedURLs', { urls: ['*/icons/icons.png'] });
    await p.goto(`${BASE}/wyvern/?offline`); await p.evaluate(() => localStorage.clear());
    await p.goto(`${BASE}/wyvern/?offline`);
    await p.waitForSelector('#st-new', { visible: true, timeout: 90000 }); await sleep(800); await p.evaluate(() => { setTimeout(() => document.querySelector('#st-new').click(), 0); });
    await p.waitForFunction(() => window.__v3 && !document.body.classList.contains('menu'), { timeout: 120000, polling: 1000 }).catch(() => {}); await sleep(1500);
    ok(await p.evaluate(() => !!window.__v3 && !document.body.classList.contains('menu') && !document.querySelector('.ico') && document.querySelector('.slot[data-a="hp"] .ic').textContent === '!'), 'without the icon atlas the game starts with the old glyphs');
    ok(!errs.filter(e => !/net::ERR_/.test(e)).length, `no JS errors without the atlas${errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''}`);
    await p.close();

    // 2. a phone in Greywood
    ({ p, errs, n } = await begin(b, true, `${BASE}/wyvern/?offline&area=-1_0`));
    ok(n > 0, `game starts on a phone after tapping Begin${n === 2 ? ' (on the second try)' : ''}`);
    if (!n) throw new Error('the game did not start on a phone in two tries');
    await sleep(1500);
    const zone = await p.waitForFunction(() => /Greywood/.test(document.querySelector('#mm').innerText), { timeout: 20000 }).then(() => true, () => false);
    ok(zone, 'Greywood loads on a phone');
    { const bad = await p.evaluate(() => { const V = window.__v3, T = V.NPCS.filter(n => n.toll); return T.length ? T.filter(n => !V.ground.freeAt(n.x, n.z, .5) || V.ground.pondDepth(n.x, n.z) >= .05).map(n => `${n.role} (${n.x.toFixed(1)}, ${n.z.toFixed(1)})`) : ['no toll-keepers']; }); ok(!bad.length, `every toll-keeper in Greywood stands on a free, dry spot${bad.length ? ': ' + bad.join('; ') : ''}`); }
    ok(await p.evaluate(() => getComputedStyle(document.querySelector('#joy')).display !== 'none'), 'touch joystick shows on a phone');
    ok(!errs.length, `no JS errors on phone${errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''}`);
  } catch (e) { ok(false, 'smoke test crashed: ' + e.message); }
  await b.close();
  console.log(fails.length ? `\n${fails.length} check(s) failed` : '\nsmoke test passed');
  process.exit(fails.length ? 1 : 0);
})();
