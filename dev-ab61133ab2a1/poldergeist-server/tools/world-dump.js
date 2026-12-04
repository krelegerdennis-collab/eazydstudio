// Writes world.json (the game's camps, monster kinds, trees, dungeon walls and gathering spots) for the server:
// Millbrook at the top level, every other area (a map tile in poldergeist/tiles/<id>/) under `areas`.
// Run after changing the map, camps or monster stats in game3d.js, or after publishing tiles; then redeploy the server:
//   serve the site (python -m http.server 8000 in the site folder), then
//   npm i --no-save puppeteer-core && node tools/world-dump.js [game url] [out file]
// Until the server has the new world.json the game notices the difference and shares monsters among players itself.
const puppeteer = require('puppeteer-core'), fs = require('fs'), path = require('path');
(async () => {
  const url = process.argv[2] || 'http://localhost:8000/poldergeist/play/', out = process.argv[3] || path.join(__dirname, '..', 'world.json');
  const tiles = path.join(__dirname, '..', '..', 'poldergeist', 'tiles');
  const ids = fs.existsSync(tiles) ? fs.readdirSync(tiles).filter(d => /^-?\d{1,2}_-?\d{1,2}$/.test(d) && d !== '0_0') : [];
  const b = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--enable-gpu', '--ignore-gpu-blocklist'] });
  const dump = async ar => {
    const p = await b.newPage(); p.on('pageerror', e => console.log('ERR', ar, e.message));
    await p.goto(url + (url.includes('?') ? '&' : '?') + 'offline&area=' + ar);
    await p.waitForFunction(() => window.__v3 && __v3.worldDump, { timeout: 60000 });
    const d = await p.evaluate(() => __v3.worldDump()); await p.close();
    if (d.ar !== ar) throw new Error(`area ${ar} did not load (got ${d.ar})`);
    console.log(ar, 'v', d.v, 'camps', d.camps.length, 'blockers', d.blockers.length, 'nodes', d.nodes.length);
    return d;
  };
  const main = await dump('0_0'); delete main.ar; delete main.npcs; main.areas = {}; // (Millbrook's villagers have no tile tasks)
  for (const id of ids) { const d = await dump(id); main.areas[id] = { v: d.v, edge: d.edge, camps: d.camps, blockers: d.blockers, nodes: d.nodes, ...(d.npcs.length ? { npcs: d.npcs } : {}), ...(d.duns.length ? { duns: d.duns } : {}) }; }
  fs.writeFileSync(out, JSON.stringify(main));
  console.log('written', out, JSON.stringify(main).length, 'bytes');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
