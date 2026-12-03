// Writes world.json (the game's camps, monster kinds, trees and dungeon walls) for the server.
// Run after changing the map, camps or monster stats in game3d.js, then redeploy the server:
//   serve the site (python -m http.server 8000 in the site folder), then
//   npm i --no-save puppeteer-core && node tools/world-dump.js [game url] [out file]
// Until the server has the new world.json the game notices the difference and shares monsters among players itself.
const puppeteer = require('puppeteer-core'), fs = require('fs');
(async () => {
  const b = await puppeteer.launch({ executablePath: process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--enable-gpu', '--ignore-gpu-blocklist'] });
  const p = await b.newPage(); p.on('pageerror', e => console.log('ERR', e.message));
  await p.goto(process.argv[2] || 'http://localhost:8000/poldergeist/play/?offline');
  await p.waitForFunction(() => window.__v3 && __v3.worldDump, { timeout: 30000 });
  const d = await p.evaluate(() => __v3.worldDump());
  fs.writeFileSync(process.argv[3] || require('path').join(__dirname, '..', 'world.json'), JSON.stringify(d));
  console.log('v', d.v, 'camps', d.camps.length, 'blockers', d.blockers.length, 'bytes', JSON.stringify(d).length);
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
