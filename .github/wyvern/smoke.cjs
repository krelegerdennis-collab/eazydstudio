// Wyvern Me Crazy smoke test: a real (headless) browser starts the game offline and plays the first seconds.
// BASE = where the repo is served (default http://localhost:8080). CHROME = optional browser path (uses puppeteer-core then).
let puppeteer; try { puppeteer = require('puppeteer'); } catch (e) { puppeteer = require('puppeteer-core'); }
const BASE = process.env.BASE || 'http://localhost:8080';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fails = [];
const ok = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) fails.push(msg); };

async function open(b, phone) {
  const p = await b.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|fly\.dev|WebSocket/.test(m.text())) errs.push(m.text()); });
  if (phone) await p.emulate(puppeteer.KnownDevices['Pixel 5']); else await p.setViewport({ width: 1200, height: 740 });
  return { p, errs };
}

(async () => {
  const b = await puppeteer.launch({
    headless: 'new', executablePath: process.env.CHROME || undefined,
    args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
  });
  try {
    // 1. the old address on a PC: redirect, menu, begin, first tip, help screen
    let { p, errs } = await open(b, false);
    await p.goto(`${BASE}/poldergeist/play/?offline`); await p.evaluate(() => localStorage.clear());
    await p.goto(`${BASE}/poldergeist/play/?offline`);
    await p.waitForSelector('#st-new', { visible: true, timeout: 90000 });
    ok(new URL(p.url()).pathname.endsWith('/wyvern/'), `old address lands on /wyvern/ (${p.url()})`);
    await sleep(800); await p.click('#st-new'); await sleep(5000);
    ok(await p.evaluate(() => !!window.__v3 && !document.body.classList.contains('menu')), 'game starts after Begin');
    ok(/^TIP 1\//.test(await p.evaluate(() => document.querySelector('#tut').innerText)), 'first tutorial tip shows');
    await p.keyboard.press('KeyH'); await sleep(400);
    ok(await p.evaluate(() => document.querySelectorAll('#help .hr').length) >= 10, 'help screen opens with H');
    await p.keyboard.press('KeyH');
    const pos = () => p.evaluate(() => document.querySelector('#stats').textContent.replace(/^.*·\s*/, ''));
    // software rendering in CI can run at a few frames per second: hold D until the hero has moved (max 8 s)
    const at0 = await pos(); let at1 = at0; await p.keyboard.down('KeyD');
    for (let i = 0; i < 16 && at1 === at0; i++) { await sleep(500); at1 = await pos(); }
    await p.keyboard.up('KeyD');
    const fps = await p.evaluate(() => document.querySelector('#stats').textContent.split('·')[0].trim());
    ok(/X -?\d+ Y -?\d+/.test(at1) && at1 !== at0, `the hero walks with D (${at0} -> ${at1}, ${fps})`);
    await p.keyboard.press('Tab'); await sleep(300);
    ok(await p.evaluate(() => !document.activeElement || !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)), 'Tab keeps you in the game (chat not focused)');
    ok(!errs.length, `no JS errors on PC${errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''}`);
    await p.close();

    // 2. a phone in Greywood
    ({ p, errs } = await open(b, true));
    await p.goto(`${BASE}/wyvern/?offline&area=-1_0`); await p.evaluate(() => localStorage.clear());
    await p.goto(`${BASE}/wyvern/?offline&area=-1_0`);
    await p.waitForSelector('#st-new', { visible: true, timeout: 90000 }); await sleep(800); await p.tap('#st-new'); await sleep(5000);
    const zone = await p.waitForFunction(() => /Greywood/.test(document.querySelector('#mm').innerText), { timeout: 20000 }).then(() => true, () => false);
    ok(zone, 'Greywood loads on a phone');
    ok(await p.evaluate(() => getComputedStyle(document.querySelector('#joy')).display !== 'none'), 'touch joystick shows on a phone');
    ok(!errs.length, `no JS errors on phone${errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''}`);
  } catch (e) { ok(false, 'smoke test crashed: ' + e.message); }
  await b.close();
  console.log(fails.length ? `\n${fails.length} check(s) failed` : '\nsmoke test passed');
  process.exit(fails.length ? 1 : 0);
})();
