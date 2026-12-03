// Stardust Avenue (project folder: dead-avenue) — top-down zombie shooter (EazyD Studio). Three.js r170.
import * as THREE from 'three';
import { EffectComposer } from './lib/addons/postprocessing/EffectComposer.js';
import { RenderPass } from './lib/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from './lib/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from './lib/addons/postprocessing/OutputPass.js';
import { CARD, LINES, drawCards, lineCount } from './cards.js?v=3';
import { CHARS, ARMORY, MAPS, MAX_UP, upCost, upDmg, upMag, loadSave, storeSave, JACKETS, TRAILS, SUPPORTER_URL, checkCode } from './meta.js?v=9';
import { today, seedOf, seeded, dailyChar, scoreOf, nameOf, me, newName, submitRun, fetchBoard, boardHtml } from './board.js?v=1';

// ---------------------------------------------------------------- run config (character, map, loadout)
const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname), QS = new URLSearchParams(location.search), DEV = LOCAL && QS.has('dev');
const SAVE = loadSave();
{ // selection can also travel in the hash (#go=char,map,secondary) when storage is blocked
  const m = /^#go=([a-z]+),([a-z]+),([a-z]*)$/.exec(location.hash);
  const ok = m && CHARS[m[1]] && MAPS[m[2]] && (!MAPS[m[2]].unlock || SAVE.wins[MAPS[m[2]].unlock] || DEV) && (SAVE.chars[m[1]] || DEV) && (!m[3] || (SAVE.weapons[m[3]] && (SAVE.weapons[m[3]].own || DEV)));
  if (ok) SAVE.sel = { char: m[1], map: m[2], secondary: m[3] || null };
}
const selKey = () => JSON.stringify([SAVE.sel, SAVE.cos.jacket]);
const LOADED_SEL = selKey();
// daily run (#daily): Crimson Docks survival, the day's fighter, base pistol, no upgrades; the world and the
// card draws use a seed from the date, so everyone plays the same city today (board: board.js)
const DAY = today(), DAILY = location.hash === '#daily';
if (DAILY) Math.random = seeded(seedOf('stardust-' + DAY));
const MAP = DAILY ? MAPS.docks : MAPS[SAVE.sel.map], CHAR = CHARS[DAILY ? dailyChar(DAY) : SAVE.sel.char], TH = MAP.theme, MODE = MAP.mode;
const ULV = k => (DAILY || !SAVE.weapons[k] ? 0 : SAVE.weapons[k].lvl);
const MOON = MAP.world === 'moon';   // level 2: Lunar Gate (moon base after the rocket trip)
const STATION = MAP.world === 'station';   // level 3: Ring Station (derelict space station, alien hive)
const SPACE = MOON || STATION;       // alien worlds: aliens instead of Hollows, open arena spawning, run carry-over
const GOAL = STATION ? 3 : MOON ? 4 : 5;   // star cores on the avenue, beacons on the moon, airlocks on the station
const BOSS_NAME = STATION ? 'THE HIVE QUEEN' : MOON ? 'THE MOON WARDEN' : 'THE STARGAZER', BOSS_COL = STATION ? 0xff8a2a : MOON ? 0x3fd0ff : 0xff3d6a, BOSS_CSS = STATION ? '#ff8a2a' : MOON ? '#3fd0ff' : '#ff3d6a';
// a run that continues from Neon Avenue into level 2 (set on the win screen, kept for "Restart Run", cleared in the hub)
const CARRY = (() => { if (!SPACE || DAILY) return null; try { return JSON.parse(sessionStorage.getItem('stardust.carry') || 'null'); } catch (e) { return null; } })();
const RIFT_GOAL = 6;
const JACKET = (DEV && JACKETS[QS.get('jacket')]) || JACKETS[SAVE.cos.jacket] || JACKETS.standard, LOOK = { ...CHAR.look, ...(JACKET.look || {}) };
document.body.classList.add('mode-' + MODE);

// ---------------------------------------------------------------- helpers
const rand = (a, b) => a + Math.random() * (b - a);
const randi = (a, b) => Math.floor(rand(a, b + 1));
const pick = a => a[Math.floor(Math.random() * a.length)];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;
const $ = id => document.getElementById(id);
const angLerp = (a, b, t) => { let d = ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI; return a + d * t; };

// ---------------------------------------------------------------- constants
const Z_START = 14, Z_END = MAP.zEnd, ROAD = 7, CURB = 12.5;
const XW = MOON ? 40 : STATION ? 34 : CURB;   // half width of the playfield: a street, the open moon crater, or the station
const MISSION_TIME = MAP.time;
const GEAR_SPOTS = MODE === 'mission' && !SPACE ? [[-9.5, -38], [4.5, -84], [-3, -128], [10, -170], [-8.5, -213]] : [];
const EVAC = STATION ? { x: 0, z: -102 } : { x: 0, z: Z_END + (MOON ? 14 : 18) };   // station: the reactor start console
const SHIP = STATION ? { x: 24, z: -109 } : { x: EVAC.x + 4.6, z: EVAC.z - 3.5 };   // the starship on its launch pad (mission finale)
// station airlocks: hack console (beacon ring) + floor hatch that vents aliens into space once hacked
const AIRLOCKS = STATION ? [{ bx: -27, bz: -31, hx: -27, hz: -42 }, { bx: 27, bz: -67, hx: 27, hz: -79 }, { bx: -26, bz: -85, hx: -26, hz: -96 }] : [];
const BEACONS = MOON ? [[-25, -16], [28, -34], [-28, -68], [27, -74]] : AIRLOCKS.map(a => [a.bx, a.bz]);
const LANDED = STATION ? { x: -9, z: 3 } : { x: -6, z: 6 };   // the starship you arrived in, behind the start
const WEAPONS = {
  pistol:  { name: 'PULSE PISTOL', short: 'PULSE', dmg: 38, rate: 0.24, mag: 12, reserve: Infinity, pellets: 1, spread: 0.025, reload: 1.0, shake: 0.12, knock: 0.15, col: 0x9ff4ff, rune3: 'Pulses pierce +1 Hollow' },
  smg:     { name: 'COMET SMG', short: 'COMET', dmg: 21, rate: 0.075, mag: 32, reserve: 96, pellets: 1, spread: 0.075, reload: 1.4, shake: 0.07, knock: 0.07, col: 0xffb347, rune3: 'Comet rounds ignite Hollows' },
  shotgun: { name: 'NOVA SHOTGUN', short: 'NOVA', dmg: 24, rate: 0.85, mag: 6, reserve: 18, pellets: 8, spread: 0.2, reload: 1.8, shake: 0.4, knock: 0.45, col: 0xff5ad0, rune3: '+3 plasma pellets' },
  arc:     { name: 'ARC CASTER', short: 'ARC', dmg: 30, rate: 0.3, mag: 16, reserve: 64, pellets: 1, spread: 0.02, reload: 1.5, shake: 0.15, knock: 0.1, col: 0x9fdcff, arc: true, moon: true, rune3: 'Arcs jump to 2 more aliens' },
  grav:    { name: 'GRAVITON', short: 'GRAV', dmg: 140, rate: 0.95, mag: 3, reserve: 12, pellets: 1, spread: 0, reload: 2.0, shake: 0.35, knock: 0, col: 0xc46bff, orb: true, moon: true, rune3: 'Bigger collapse' },
  cutter:  { name: 'PLASMA CUTTER', short: 'CUTTER', dmg: 24, rate: 0.11, mag: 40, reserve: 120, pellets: 1, spread: 0.01, reload: 1.6, shake: 0.06, knock: 0.05, col: 0xff8a3a, cutter: true, station: true, rune3: 'Longer beam' },
  seeker:  { name: 'SEEKER SWARM', short: 'SEEKER', dmg: 46, rate: 0.75, mag: 6, reserve: 24, pellets: 3, spread: 0, reload: 1.9, shake: 0.2, knock: 0, col: 0x7dffb0, seeker: true, station: true, rune3: '+2 missiles per shot' },
  rail:    { name: 'RAIL LANCE', short: 'RAIL', dmg: 150, rate: 1.0, mag: 4, reserve: 12, pellets: 1, spread: 0.004, reload: 1.9, shake: 0.5, knock: 0.6, col: 0xe8ffff, rail: true, rune3: 'Kills burst into mini novas' },
};
const ORDER = ['pistol', 'smg', 'shotgun', 'rail', 'arc', 'grav', 'cutter', 'seeker'];   // arc + grav: moon weapons (Lunar Gate); cutter + seeker: station weapons
for (const k in WEAPONS) WEAPONS[k].key = k;
const RUNES = [0, 30, 90];   // weapon kills needed for rune I, II, III
const runeLvl = w => (P.wkills[w] >= RUNES[2] ? 3 : P.wkills[w] >= RUNES[1] ? 2 : 1);

// ---------------------------------------------------------------- renderer / scene
const canvas = $('c');
const IS_TOUCH = matchMedia('(pointer: coarse)').matches;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !IS_TOUCH, powerPreference: 'high-performance' });
const PR_MAX = Math.min(devicePixelRatio, IS_TOUCH ? 1.25 : 1.5);
renderer.setPixelRatio(PR_MAX);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.2;
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(TH.fog, MOON ? 0.0095 : STATION ? 0.008 : 0.014);
const camera = new THREE.PerspectiveCamera(40, 1, 0.5, 400);
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), IS_TOUCH ? 0.5 : 0.6, 0.35, 0.85);
composer.addPass(bloom);
composer.addPass(new OutputPass());
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(innerWidth, innerHeight);
  bloom.resolution.set(innerWidth / 2, innerHeight / 2);
  camera.aspect = innerWidth / innerHeight;
  camera.fov = camera.aspect < 0.8 ? 58 : 40;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

const hemi = new THREE.HemisphereLight(TH.hemi, 0x0a0c18, 0.85); scene.add(hemi);
const moon = new THREE.DirectionalLight(MOON ? 0xfff2dc : STATION ? 0xcfe0ff : 0xa9b8ff, MOON ? 1.9 : STATION ? 0.7 : 0.5);   // on the moon: a harsh white sun
moon.castShadow = true;
moon.shadow.mapSize.set(IS_TOUCH ? 1024 : 2048, IS_TOUCH ? 1024 : 2048);
Object.assign(moon.shadow.camera, { left: -32, right: 32, top: 32, bottom: -32, near: 1, far: 90 });
moon.shadow.bias = -0.0008;
scene.add(moon, moon.target);

// ---------------------------------------------------------------- textures
function canvasTex(w, h, draw, { repeat = false, srgb = true } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
function speckle(g, w, h, n, cols, smin, smax) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = pick(cols); g.globalAlpha = rand(0.05, 0.4);
    const s = rand(smin, smax); g.fillRect(Math.random() * w, Math.random() * h, s, s);
  }
  g.globalAlpha = 1;
}
const roadTex = canvasTex(256, 512, (g, w, h) => {
  g.fillStyle = '#26282d'; g.fillRect(0, 0, w, h);
  speckle(g, w, h, 4000, ['#1a1b1f', '#33363d', '#3d4047', '#141518'], 1, 4);
  for (let i = 0; i < 8; i++) { g.fillStyle = pick(['#1c1e22', '#2e3137']); g.globalAlpha = 0.55; g.fillRect(rand(0, w), rand(0, h), rand(20, 70), rand(20, 90)); }
  g.globalAlpha = 1; g.strokeStyle = '#111215'; g.lineWidth = 1.3;
  for (let i = 0; i < 12; i++) { let x = rand(0, w), y = rand(0, h); g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 7; k++) { x += rand(-14, 14); y += rand(-14, 14); g.lineTo(x, y); } g.stroke(); }
  g.fillStyle = '#d9d5c3'; g.globalAlpha = 0.8;
  g.fillRect(w / 2 - 6, 0, 3, h); g.fillRect(w / 2 + 3, 0, 3, h);
  g.fillRect(9, 0, 3, h); g.fillRect(w - 12, 0, 3, h);
  g.globalAlpha = 0.55; for (let y = 0; y < h; y += 64) { g.fillRect(w * 0.25 - 1, y, 3, 30); g.fillRect(w * 0.75 - 1, y, 3, 30); }
  g.globalAlpha = 1;
}, { repeat: true });
const walkTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#4b4e54'; g.fillRect(0, 0, w, h);
  speckle(g, w, h, 2500, ['#3a3d42', '#5b5e64', '#2f3135'], 1, 3);
  g.strokeStyle = '#2b2d31'; g.lineWidth = 2;
  for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64, h); g.stroke(); g.beginPath(); g.moveTo(0, i * 64); g.lineTo(w, i * 64); g.stroke(); }
}, { repeat: true });
// moon: grey regolith with small craters and rover tracks, metal deck plates instead of pavement
const moonGroundTex = MOON && canvasTex(512, 512, (g, w, h) => {
  g.fillStyle = '#55575d'; g.fillRect(0, 0, w, h);
  speckle(g, w, h, 6000, ['#44464b', '#64666c', '#6e7076', '#3a3c40'], 1, 3);
  for (let i = 0; i < 40; i++) {
    const x = rand(0, w), y = rand(0, h), r = rand(3, 20);
    g.fillStyle = 'rgba(30,31,36,.55)'; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(150,152,160,.45)'; g.lineWidth = 2; g.beginPath(); g.arc(x - 1, y - 1, r, Math.PI * 0.9, Math.PI * 1.9); g.stroke();
  }
  for (let i = 0; i < 30; i++) { g.fillStyle = `rgba(${pick(['40,42,48', '110,112,120'])},${rand(0.05, 0.14)})`; g.beginPath(); g.ellipse(rand(0, w), rand(0, h), rand(20, 90), rand(15, 60), rand(0, 3), 0, TAU); g.fill(); }
}, { repeat: true });
const moonDeckTex = MOON && canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#7a7e86'; g.fillRect(0, 0, w, h);
  speckle(g, w, h, 1800, ['#6a6e76', '#8a8e96', '#5c6068'], 1, 2);
  g.strokeStyle = '#3c3f45'; g.lineWidth = 3;
  for (let i = 0; i <= 2; i++) { g.beginPath(); g.moveTo(i * 128, 0); g.lineTo(i * 128, h); g.stroke(); g.beginPath(); g.moveTo(0, i * 128); g.lineTo(w, i * 128); g.stroke(); }
  g.fillStyle = '#4a4d54';
  for (let x = 0; x < 2; x++) for (let y = 0; y < 2; y++) for (const [bx, by] of [[10, 10], [118, 10], [10, 118], [118, 118]]) { g.beginPath(); g.arc(x * 128 + bx, y * 128 + by, 3, 0, TAU); g.fill(); }
  g.fillStyle = 'rgba(255,200,60,.55)'; for (let y = 0; y < h; y += 24) g.fillRect(w - 10, y, 10, 12);
}, { repeat: true });
const roofTex = canvasTex(128, 128, (g, w, h) => {
  g.fillStyle = '#23252b'; g.fillRect(0, 0, w, h);
  speckle(g, w, h, 1200, ['#1a1b1f', '#2f3239', '#3a3c42'], 1, 5);
}, { repeat: true });
function moonFacadeTex(wall) {   // habitat modules: panel seams, round portholes, a cyan service strip
  const lit = [];
  const map = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = wall; g.fillRect(0, 0, w, h);
    speckle(g, w, h, 900, ['#000', '#fff'], 1, 2);
    g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 2;
    for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * 64, 0); g.lineTo(i * 64, h); g.stroke(); }
    for (let fy = 0; fy < 2; fy++) {
      g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(0, fy * 128 + 120, w, 8);
      for (let bx = 0; bx < 4; bx++) {
        const on = Math.random() < 0.35; lit.push(on);
        g.fillStyle = '#3a3e46'; g.beginPath(); g.arc(bx * 64 + 32, fy * 128 + 56, 19, 0, TAU); g.fill();
        g.fillStyle = on ? '#5a7080' : '#0b0e14'; g.beginPath(); g.arc(bx * 64 + 32, fy * 128 + 56, 14, 0, TAU); g.fill();
      }
    }
  }, { repeat: true });
  const em = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    let i = 0;
    for (let fy = 0; fy < 2; fy++) {
      g.fillStyle = 'rgba(63,208,255,.55)'; g.fillRect(0, fy * 128 + 122, w, 3);
      for (let bx = 0; bx < 4; bx++) if (lit[i++]) { g.fillStyle = pick(['#9fe8ff', '#d8f4ff', '#ffe2b0', '#9fffd8']); g.beginPath(); g.arc(bx * 64 + 32, fy * 128 + 56, 14, 0, TAU); g.fill(); }
    }
  }, { repeat: true });
  return { map, em };
}
function facadeTex(wall) {
  if (MOON) return moonFacadeTex(wall);
  const lit = [];
  const map = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = wall; g.fillRect(0, 0, w, h);
    speckle(g, w, h, 1500, ['#000', '#fff', '#222'], 1, 3);
    for (let fy = 0; fy < 4; fy++) {
      g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(0, fy * 64 + 60, w, 4);
      for (let bx = 0; bx < 4; bx++) {
        const on = Math.random() < 0.22; lit.push(on);
        g.fillStyle = on ? '#6a5a3a' : '#0d1016'; g.fillRect(bx * 64 + 18, fy * 64 + 14, 28, 34);
        g.fillStyle = 'rgba(0,0,0,.4)'; g.fillRect(bx * 64 + 16, fy * 64 + 48, 32, 4);
      }
    }
  }, { repeat: true });
  const em = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    let i = 0;
    for (let fy = 0; fy < 4; fy++) for (let bx = 0; bx < 4; bx++) {
      if (lit[i++]) { g.fillStyle = pick(['#ffb45a', '#ffd38a', '#9fc8ff', '#ff9a6a']); g.fillRect(bx * 64 + 18, fy * 64 + 14, 28, 34); }
    }
  }, { repeat: true });
  return { map, em };
}
const FACADES = TH.facades.map(facadeTex);
const glowTex = canvasTex(128, 128, (g, w, h) => {
  const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
});
const bloodTexs = [0, 1, 2].map(() => canvasTex(128, 128, (g, w, h) => {
  const col = () => (SPACE ? `rgba(${randi(30, 60)},${randi(140, 190)},${randi(70, 100)},${rand(0.7, 0.9)})` : `rgba(${randi(70, 110)},${randi(0, 10)},${randi(24, 44)},${rand(0.75, 0.95)})`);   // aliens bleed green
  for (let i = 0; i < 9; i++) { g.fillStyle = col(); g.beginPath(); g.arc(64 + rand(-22, 22), 64 + rand(-22, 22), rand(10, 28), 0, TAU); g.fill(); }
  for (let i = 0; i < 26; i++) { const a = rand(0, TAU), r = rand(30, 60); g.fillStyle = col(); g.beginPath(); g.arc(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, rand(1.5, 5), 0, TAU); g.fill(); }
  for (let i = 0; i < 30; i++) { g.fillStyle = `rgba(80,220,255,${rand(0.4, 0.9)})`; g.fillRect(64 + rand(-30, 30), 64 + rand(-30, 30), 2, 2); }
}));
const emblemTex = canvasTex(128, 128, (g, w, h) => {
  g.translate(64, 64);
  g.strokeStyle = '#ffb347'; g.lineWidth = 7; g.beginPath(); g.ellipse(0, 6, 58, 17, -0.25, 0, TAU); g.stroke();
  const gr = g.createRadialGradient(-10, -12, 4, 0, 0, 40); gr.addColorStop(0, '#9ff4ff'); gr.addColorStop(1, '#147a9a');
  g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 38, 0, TAU); g.fill();
  g.strokeStyle = '#ffb347'; g.lineWidth = 7; g.beginPath(); g.ellipse(0, 6, 58, 17, -0.25, -0.1, Math.PI + 0.1); g.stroke();
  g.fillStyle = '#fff'; g.font = 'bold 38px Bahnschrift, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ED', 0, 2);
});
function neonTex(text, color) {
  return canvasTex(512, 128, (g, w, h) => {
    g.font = 'bold 72px Bahnschrift, Arial Narrow, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = color; g.shadowBlur = 26; g.fillStyle = color;
    g.fillText(text, w / 2, h / 2); g.shadowBlur = 10; g.fillText(text, w / 2, h / 2);
    g.shadowBlur = 0; g.fillStyle = '#fff'; g.globalAlpha = 0.55; g.fillText(text, w / 2, h / 2);
    // holo frame + scanlines
    g.globalAlpha = 0.5; g.strokeStyle = color; g.lineWidth = 3; g.strokeRect(6, 6, w - 12, h - 12);
    g.globalCompositeOperation = 'destination-out'; g.globalAlpha = 0.45;
    for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 1.5);
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
  });
}
// cosmic sky (equirectangular): synthwave horizon, aurora, stars, ringed planet (ED colours)
const skyTex = canvasTex(2048, 1024, (g, w, h) => {
  if (STATION) return drawStationSky(g, w, h);
  const gr = g.createLinearGradient(0, 0, 0, h);
  [0, 0.25, 0.4, 0.47, 0.498, 0.505].forEach((st, i) => gr.addColorStop(st, TH.sky[i])); gr.addColorStop(1, '#06040a');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 2600; i++) {
    const y = Math.pow(Math.random(), 1.6) * h * 0.47, a = rand(0.2, 1) * (1 - y / (h * 0.5));
    g.fillStyle = Math.random() < 0.15 ? `rgba(255,190,120,${a})` : Math.random() < 0.3 ? `rgba(120,230,255,${a})` : `rgba(255,255,255,${a})`;
    const s = Math.random() < 0.04 ? 2.4 : rand(0.7, 1.5); g.fillRect(rand(0, w), y, s, s);
  }
  g.globalCompositeOperation = 'lighter';
  if (!MOON) for (const [col, base, amp, f, ph] of [[TH.aurora[0], 0.22, 28, 0.004, 0], [TH.aurora[1], 0.27, 22, 0.006, 2], [TH.aurora[2], 0.18, 18, 0.003, 4]]) {
    for (let x = 0; x < w; x += 2) {
      const y = h * base + Math.sin(x * f + ph) * amp + Math.sin(x * f * 3.1 + ph) * amp * 0.3;
      const k = 0.5 + 0.5 * Math.sin(x * 0.0021 + ph * 1.7);
      for (let j = 0; j < 6; j++) { g.fillStyle = `rgba(${col},${0.045 * k * (1 - j / 6)})`; g.fillRect(x, y + j * 9, 2, 10); }
    }
  }
  // planet with ring, straight ahead (-z => u = 0.25), ~32 degrees up
  const px = w * 0.25, py = h * 0.32, r = MOON ? 150 : 104, sx = 1.18;
  const halo = g.createRadialGradient(px, py, r * 0.8, px, py, r * 2.4);
  halo.addColorStop(0, `rgba(${TH.halo},0.35)`); halo.addColorStop(1, `rgba(${TH.halo},0)`);
  g.fillStyle = halo; g.fillRect(px - r * 3, py - r * 3, r * 6, r * 6);
  g.globalCompositeOperation = 'source-over';
  const ring = (back) => {
    g.save(); g.translate(px, py); g.rotate(-0.32); g.scale(sx, 1);
    g.beginPath(); g.ellipse(0, 0, r * 1.9, r * 0.42, 0, back ? Math.PI : 0, back ? TAU : Math.PI);
    g.lineWidth = 14; g.strokeStyle = `rgba(${TH.ring},0.85)`; g.stroke();
    g.lineWidth = 5; g.strokeStyle = 'rgba(255,230,170,0.9)'; g.stroke();
    g.restore();
  };
  ring(true);
  g.save(); g.translate(px, py); g.scale(sx, 1);
  const body = g.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r);
  body.addColorStop(0, TH.planet[0]); body.addColorStop(0.45, TH.planet[1]); body.addColorStop(1, TH.planet[2]);
  g.fillStyle = body; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
  g.globalAlpha = 0.25; g.fillStyle = '#063048';
  for (let i = 0; i < 5; i++) { g.fillRect(-r, -r * 0.6 + i * r * 0.3, r * 2, r * 0.09); }
  g.globalAlpha = 1;
  const shade = g.createLinearGradient(-r, -r, r, r); shade.addColorStop(0.45, 'rgba(4,2,20,0)'); shade.addColorStop(1, 'rgba(4,2,20,0.85)');
  g.fillStyle = shade; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
  g.restore();
  ring(false);
  // orange sparkle like the ED logo
  const star = (x, y, s) => { g.fillStyle = '#ffb347'; g.beginPath(); g.moveTo(x, y - s); g.lineTo(x + s * 0.25, y - s * 0.25); g.lineTo(x + s, y); g.lineTo(x + s * 0.25, y + s * 0.25); g.lineTo(x, y + s); g.lineTo(x - s * 0.25, y + s * 0.25); g.lineTo(x - s, y); g.lineTo(x - s * 0.25, y - s * 0.25); g.fill(); };
  star(px + r * 1.9, py - r * 1.1, 22); star(px + r * 2.3, py - r * 0.75, 9); star(px - r * 2.2, py + r * 0.6, 7);
  // small moon on the other side
  if (!MOON) { g.fillStyle = '#d9c9ff'; g.beginPath(); g.arc(w * 0.62, h * 0.2, 26, 0, TAU); g.fill(); }
  if (MOON) { // grey lunar hills on the horizon instead of a city, plus a sharp milky way band
    for (let i = 0; i < 900; i++) { const x = rand(0, w), y = h * (0.12 + 0.1 * Math.sin(x / w * TAU)) + rand(-30, 30); g.fillStyle = `rgba(200,210,255,${rand(0.15, 0.6)})`; g.fillRect(x, y, 1.2, 1.2); }
    for (const [base, amp, col] of [[0.5, 46, '#1a1c22'], [0.5, 26, '#0c0d11']]) {
      g.fillStyle = col; g.beginPath(); g.moveTo(0, h * 0.52);
      for (let x = 0; x <= w; x += 8) g.lineTo(x, h * base - Math.abs(Math.sin(x * 0.006 + amp) * amp + Math.sin(x * 0.021) * amp * 0.3));
      g.lineTo(w, h * 0.52); g.fill();
    }
    return;
  }
  // city skyline all around the horizon
  for (let x = 0; x < w;) {
    const bw = rand(14, 44), bh = rand(8, 70) * (Math.random() < 0.1 ? 1.8 : 1);
    g.fillStyle = '#0b0614'; g.fillRect(x, h * 0.5 - bh, bw, bh + 2);
    for (let k = 0; k < bh / 6; k++) if (Math.random() < 0.35) { g.fillStyle = pick(['#ffb347', '#3fd0ff', '#ff5ad0', '#fff2c0']); g.globalAlpha = rand(0.3, 0.9); g.fillRect(x + rand(2, bw - 4), h * 0.5 - rand(4, bh), 2, 2); g.globalAlpha = 1; }
    x += bw + rand(0, 6);
  }
});
skyTex.mapping = THREE.EquirectangularReflectionMapping;
scene.background = skyTex;
scene.environment = skyTex;
scene.environmentIntensity = 0.5;
// puddle roughness for the wet road (dark = smooth = reflective)
const puddleTex = canvasTex(256, 512, (g, w, h) => {
  g.fillStyle = '#d8d8d8'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 14; i++) {
    const x = rand(0, w), y = rand(0, h), r = rand(18, 60);
    const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, '#202020'); gr.addColorStop(0.7, '#404040'); gr.addColorStop(1, 'rgba(216,216,216,0)');
    g.fillStyle = gr; g.save(); g.translate(x, y); g.scale(1, rand(1.2, 2.4)); g.translate(-x, -y); g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); g.restore();
  }
}, { repeat: true, srgb: false });

// ---------------------------------------------------------------- world data
const obstacles = [];               // axis-aligned boxes {x0,x1,z0,z1}
const lightSpots = [];              // candidates for the dynamic light pool
const fires = [];
function addBox(cx, cz, w, d, rot = 0) {
  const c = Math.abs(Math.cos(rot)), s = Math.abs(Math.sin(rot));
  const hw = (w * c + d * s) / 2, hd = (w * s + d * c) / 2;
  const o = { x0: cx - hw, x1: cx + hw, z0: cz - hd, z1: cz + hd };
  obstacles.push(o); return o;
}
function blocked(x, z, m = 0.6) {
  if (x < -XW + m || x > XW - m || z > Z_START - 2 || z < Z_END + 3) return true;
  for (const o of obstacles) if (x > o.x0 - m && x < o.x1 + m && z > o.z0 - m && z < o.z1 + m) return true;
  return false;
}
const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.05, ...o });
const addGlow = (color, size, x, y, z, opacity = 1) => {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity }));
  s.scale.set(size, size, 1); s.position.set(x, y, z); scene.add(s); return s;
};
const poolMat = c => new THREE.MeshBasicMaterial({ map: glowTex, color: c, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false });
function addPool(color, size, x, z, opacity = 0.3) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), poolMat(color));
  m.material.opacity = opacity; m.rotation.x = -Math.PI / 2; m.scale.set(size, size, 1); m.position.set(x, 0.05, z); scene.add(m); return m;
}

// ---------------------------------------------------------------- build the avenue
function buildStreet() {
  const L = Z_START - Z_END + 40, midZ = (Z_START + Z_END) / 2 - 10;
  const road = new THREE.Mesh(new THREE.PlaneGeometry(ROAD * 2, L), MOON ? mat(0xffffff, { map: moonGroundTex, roughness: 1 })
    : mat(0xffffff, { map: roadTex, roughness: 1, roughnessMap: puddleTex, metalness: 0.15, envMapIntensity: 2.2 }));
  (MOON ? moonGroundTex : roadTex).repeat.set(1, L / 28); puddleTex.repeat.set(1, L / 41);
  road.rotation.x = -Math.PI / 2; road.position.set(0, 0, midZ); road.receiveShadow = true; scene.add(road);
  for (const side of [-1, 1]) {
    const t = (MOON ? moonDeckTex : walkTex).clone(); t.needsUpdate = true; t.repeat.set(1, L / 5); if (MOON && side > 0) t.repeat.x = -1;
    const walk = new THREE.Mesh(new THREE.PlaneGeometry(CURB - ROAD + 0.2, L), mat(0xffffff, { map: t, ...(MOON ? { metalness: 0.4, roughness: 0.6 } : {}) }));
    walk.rotation.x = -Math.PI / 2; walk.position.set(side * (ROAD + (CURB - ROAD) / 2), 0.06, midZ); walk.receiveShadow = true; scene.add(walk);
    const curb = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.14, L), mat(0x77797e));
    curb.position.set(side * ROAD, 0.07, midZ); curb.receiveShadow = true; scene.add(curb);
  }
  // buildings
  for (const side of [-1, 1]) {
    let z = Z_START + 14;
    while (z > Z_END - 20) {
      const len = rand(10, 20), h = rand(9, 22), depth = 12;
      const f = pick(FACADES);
      const map = f.map.clone(), em = f.em.clone(); map.needsUpdate = em.needsUpdate = true;
      map.repeat.set(len / 16, h / 14); em.repeat.copy(map.repeat);
      const wall = mat(0xffffff, { map, emissive: 0xffffff, emissiveMap: em, emissiveIntensity: 1.4 });
      const rt = roofTex.clone(); rt.needsUpdate = true; rt.repeat.set(depth / 6, len / 6);
      const roof = mat(0xffffff, { map: rt });
      const b = new THREE.Mesh(new THREE.BoxGeometry(depth, h, len), [wall, wall, roof, roof, wall, wall]);
      b.position.set(side * (CURB + depth / 2), h / 2, z - len / 2); b.castShadow = b.receiveShadow = true; scene.add(b);
      if (MOON && Math.random() < 0.55) { // habitat dome on the roof
        const dome = new THREE.Mesh(new THREE.SphereGeometry(Math.min(len, depth) * 0.38, 18, 8, 0, TAU, 0, Math.PI / 2), domeMat);
        dome.position.set(b.position.x, h, b.position.z); scene.add(dome);
      }
      // storefront glow + neon blade sign
      if (Math.random() < 0.7) {
        const shopCol = pick([0xffb347, 0x3fd0ff, 0xff5ad0, 0x38ffc8, 0xc46bff, 0x3fd0ff]);
        const shop = new THREE.Mesh(new THREE.PlaneGeometry(len * 0.7, 2.6), new THREE.MeshBasicMaterial({ color: new THREE.Color(shopCol).multiplyScalar(0.16) }));
        shop.position.set(side * (CURB - 0.02), 1.5, z - len / 2); shop.rotation.y = -side * Math.PI / 2; scene.add(shop);
        lampPools.push(addPool(shopCol, 7, side * (CURB - 2.2), z - len / 2, 0.22));
        if (Math.random() < 0.75) {
          const [txt, col] = pick(MOON ? MOON_SIGNS : SIGNS);
          const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 0.9), new THREE.MeshBasicMaterial({ map: neonTex(txt, col), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
          sign.position.set(side * (CURB - 1.9), rand(3.6, 5.5), z - rand(1.5, len - 1.5)); scene.add(sign);
          const bracket = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.05, 0.08), mat(0x111111));
          bracket.position.copy(sign.position); bracket.position.z -= 0.06; scene.add(bracket);
          const sg = addGlow(col, 7, sign.position.x, sign.position.y, sign.position.z - 0.1, 0.35);
          holoSigns.push({ sign, sg, t: rand(0, 100), glitch: Math.random() < 0.35 });
          lightSpots.push({ pos: new THREE.Vector3(sign.position.x, sign.position.y - 1, sign.position.z + 1.5), color: new THREE.Color(col), intensity: 45, dist: 12, sign: true });
        }
      }
      z -= len + (Math.random() < 0.18 ? rand(3, 5) : 0);
    }
  }
  // street lamps + power lines
  const poleMat = mat(0x2a2c30, { metalness: 0.6, roughness: 0.5 });
  const tops = { '-1': [], '1': [] };
  let k = 0;
  for (let z = Z_START - 6; z > Z_END; z -= 13, k++) {
    const side = k % 2 ? 1 : -1, x = side * 9.3;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 7.4, 8), poleMat);
    pole.position.set(x, 3.7, z); pole.castShadow = true; scene.add(pole);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.1, 0.12), poleMat);
    arm.position.set(x - side * 1.15, 7.2, z); scene.add(arm);
    const gold = k % 3 === 0, lc = gold ? TH.lampB : TH.lampA;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.1, 0.3), new THREE.MeshBasicMaterial({ color: gold ? 0xffe2b0 : 0xd8f8ff }));
    head.position.set(x - side * 2.3, 7.1, z); scene.add(head);
    const ringL = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.03, 6, 24), new THREE.MeshBasicMaterial({ color: gold ? 0xffb347 : 0x3fd0ff }));
    ringL.rotation.x = Math.PI / 2; ringL.position.set(x - side * 2.3, 6.95, z); scene.add(ringL);
    addGlow(lc, 2.2, x - side * 2.3, 6.9, z, 0.5);
    lampPools.push(addPool(lc, 14, x - side * 2.3, z, gold ? 0.42 : 0.34));
    lightSpots.push({ pos: new THREE.Vector3(x - side * 2.3, 6.6, z), color: new THREE.Color(lc), intensity: 140, dist: 20, lamp: true });
    addBox(x, z, 0.35, 0.35);
    tops[side].push(new THREE.Vector3(x, 7.3, z));
  }
  if (MOON) return;   // no power lines on the moon
  const wireMat = new THREE.LineBasicMaterial({ color: 0x07080a });
  const pts = [];
  for (const s of ['-1', '1']) for (let i = 0; i < tops[s].length - 1; i++) pts.push(tops[s][i], tops[s][i + 1]);
  for (let i = 0; i < tops['-1'].length; i++) if (tops['1'][i] && i % 2 === 0) pts.push(tops['-1'][i], tops['1'][i]);
  const sag = [];
  for (let i = 0; i < pts.length; i += 2) {
    const a = pts[i], b = pts[i + 1];
    for (let j = 0; j < 8; j++) {
      const t0 = j / 8, t1 = (j + 1) / 8;
      const p0 = a.clone().lerp(b, t0); p0.y -= Math.sin(t0 * Math.PI) * 0.9;
      const p1 = a.clone().lerp(b, t1); p1.y -= Math.sin(t1 * Math.PI) * 0.9;
      sag.push(p0, p1, p0.clone().setY(p0.y + 0.25), p1.clone().setY(p1.y + 0.25));
    }
  }
  scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(sag), wireMat));
}
const SIGNS = [['STARDUST BAR', '#3fd0ff'], ['ORBIT CAFE', '#ffb347'], ['NOVA ARCADE', '#c46bff'], ['COMET NOODLES', '#ff5ad0'], ['ZERO-G GYM', '#3fd0ff'], ['LUNA MOTEL', '#ff5ad0'],
  ['CYBER CLINIC', '#38ffc8'], ['RING DINER', '#ffb347'], ['VOID TATTOO', '#c46bff'], ['24/7 FUEL', '#38ffc8'], ['HOLO PAWN', '#ffb347'], ['AURORA HOTEL', '#3fd0ff'], ['ED RECORDS', '#ffb347'], ['SYNTH LOUNGE', '#ff5ad0']];
const MOON_SIGNS = [['AIRLOCK 3', '#3fd0ff'], ['HYDROPONICS', '#38ffc8'], ['DOCK B', '#ffb347'], ['O2 STATION', '#3fd0ff'], ['LUNA LAB', '#c46bff'], ['MESS HALL', '#ffb347'],
  ['COMMS', '#38ffc8'], ['MED BAY', '#ff5ad0'], ['ED OUTPOST', '#ffb347'], ['LOW-G GYM', '#3fd0ff'], ['MOON MART', '#ff5ad0'], ['CREW DECK', '#9ff4ff'], ['CRATER CAFE', '#ffb347'], ['GATE CONTROL', '#38ffc8']];
const domeMat = new THREE.MeshStandardMaterial({ color: 0x9fd8ff, roughness: 0.1, metalness: 0.3, transparent: true, opacity: 0.35, emissive: 0x1a4060, emissiveIntensity: 0.6 });
const holoSigns = [], lampPools = [];

function makeCar(x, z, rot, { van = false, burning = false, color } = {}) {
  const g = new THREE.Group();
  const body = mat(color ?? pick([0x8a9aa6, 0x6c7a70, 0x9a8f7a, 0x5a6470, 0x7a4a40, 0xb8b8b0, 0x40506a]), { roughness: 0.45, metalness: 0.4 });
  const glass = mat(0x0b0f16, { roughness: 0.15, metalness: 0.6 });
  const W = van ? 2.15 : 1.85, Lh = van ? 5.2 : 4.4;
  const lower = new THREE.Mesh(new THREE.BoxGeometry(W, van ? 1.0 : 0.75, Lh), body); lower.position.y = van ? 0.85 : 0.6;
  const cab = new THREE.Mesh(new THREE.BoxGeometry(W * 0.94, van ? 1.15 : 0.62, van ? Lh * 0.78 : 2.2), [body, body, body, body, glass, glass]);
  cab.position.set(0, van ? 1.9 : 1.28, van ? -0.45 : -0.15);
  g.add(lower, cab);
  const wg = new THREE.CylinderGeometry(0.36, 0.36, 0.26, 12); wg.rotateZ(Math.PI / 2);
  const wm = mat(0x101010);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const w = new THREE.Mesh(wg, wm); w.position.set(sx * W / 2, 0.36, sz * Lh * 0.32); g.add(w); }
  const tail = new THREE.Mesh(new THREE.BoxGeometry(W * 0.9, 0.12, 0.05), new THREE.MeshBasicMaterial({ color: 0x5a0508 })); tail.position.set(0, van ? 1.0 : 0.75, Lh / 2 + 0.01); g.add(tail);
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  g.position.set(x, 0, z); g.rotation.y = rot; scene.add(g);
  addBox(x, z, W, Lh, rot);
  if (burning) addFire(x + Math.sin(rot) * Lh * 0.3, van ? 2.2 : 1.2, z + Math.cos(rot) * Lh * 0.3, 1.3);
  return g;
}
function addFire(x, y, z, s = 1) {
  const outer = addGlow(0xff5a1a, 4.5 * s, x, y + 0.6 * s, z, 0.7);
  const inner = addGlow(0xffc040, 2.2 * s, x, y + 0.4 * s, z, 0.9);
  const flames = [];
  for (let i = 0; i < 5; i++) flames.push(addGlow(0xff8a2a, 1.2 * s, x + rand(-0.4, 0.4) * s, y + rand(0, 1) * s, z + rand(-0.4, 0.4) * s, 0.8));
  const pool = addPool(0xff6a2a, 9 * s, x, z, 0.28);
  const spot = { pos: new THREE.Vector3(x, y + 1.2, z), color: new THREE.Color(0xff7a30), intensity: 90 * s, dist: 16, flicker: true };
  lightSpots.push(spot);
  fires.push({ outer, inner, flames, pool, spot, x, y, z, s, t: rand(0, 10) });
}

function buildProps() {
  // hero van near the start, like the reference shot
  makeCar(-3.6, -14, 0.28, { van: true, color: MOON ? 0xe8ecf2 : 0xb9c2b0 });
  makeHoverCar(5.4, -6, -0.08, { glow: 0x3fd0ff });
  makeCar(-5.8, -44, 0.05, { burning: !MOON, color: MOON ? 0xd8dde6 : undefined });
  if (MOON) buildShip(LANDED, false);
  for (const [x, z, s] of CRATERS) buildCrater(x, z, s);
  const keepClear = [[0, 0, 7], [EVAC.x, EVAC.z, 7], [SHIP.x, SHIP.z, 6], ...GEAR_SPOTS.map(([x, z]) => [x, z, 3]), ...BEACONS.map(([x, z]) => [x, z, 5]), ...CRATERS.map(([x, z]) => [x, z, 5])];
  const clear = (x, z, r = 3.5) => keepClear.every(([cx, cz, cr]) => Math.hypot(x - cx, z - cz) > cr + r);
  for (let z = -40; z > Z_END + 22; z -= rand(8, 14)) {
    if (Math.random() < 0.25) continue;
    const parked = Math.random() < 0.55;
    const side = Math.random() < 0.5 ? -1 : 1;
    const x = parked ? side * 5.5 : rand(-4.2, 4.2);
    const rot = parked ? rand(-0.08, 0.08) + (Math.random() < 0.5 ? 0 : Math.PI) : rand(-0.9, 0.9);
    if (!clear(x, z)) continue;
    if (Math.random() < 0.4) makeHoverCar(x, z, rot);
    else makeCar(x, z, rot, MOON ? { van: Math.random() < 0.35, color: pick([0xe8ecf2, 0xd8dde6, 0xc8ccd4, 0xf0c060]) } : { van: Math.random() < 0.15, burning: Math.random() < 0.18 });
  }
  // burning barrels + trees + barriers
  const barrelMat = MOON ? mat(0xe8ecf2, { metalness: 0.3, roughness: 0.4 }) : mat(0x5a3a22, { metalness: 0.5, roughness: 0.6 });
  const capMat = new THREE.MeshBasicMaterial({ color: 0x3fd0ff });
  for (let i = 0; i < 16; i++) {
    const side = Math.random() < 0.5 ? -1 : 1, x = side * rand(8, 11.5), z = rand(Z_END + 10, Z_START - 10);
    if (blocked(x, z, 0.6) || !clear(x, z, 2)) continue;
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.95, 12), barrelMat); b.position.set(x, 0.48, z); b.castShadow = true; scene.add(b);
    addBox(x, z, 0.7, 0.7);
    if (MOON) { b.scale.set(0.8, 1.5, 0.8); b.position.y = 0.72; const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.16, 10), capMat); cap.position.set(x, 1.5, z); scene.add(cap); }   // oxygen tank
    else if (Math.random() < 0.6) addFire(x, 1.0, z, 0.6);
  }
  const trunkMat = mat(0x2a2018), leafMat = mat(0x3a1e22, { roughness: 1 });
  for (let i = 0; i < 14; i++) {
    const side = Math.random() < 0.5 ? -1 : 1, x = side * rand(10.3, 11.4), z = rand(Z_END + 10, Z_START - 8);
    if (blocked(x, z, 1.2)) continue;
    if (MOON) { buildAntenna(x, z, side); continue; }
    const t = new THREE.Group();
    const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 4, 6), trunkMat); tr.position.y = 2; t.add(tr);
    for (let j = 0; j < 6; j++) { const l = new THREE.Mesh(new THREE.IcosahedronGeometry(rand(0.6, 1.1), 0), leafMat); l.position.set(rand(-1, 1), rand(3.5, 5), rand(-1, 1)); t.add(l); }
    t.traverse(o => { if (o.isMesh) o.castShadow = true; }); t.position.set(x, 0, z); scene.add(t);
    addBox(x, z, 0.4, 0.4);
  }
  const stripe = canvasTex(64, 16, (g) => { for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#d8d8d8' : '#c8301e'; g.fillRect(i * 8, 0, 8, 16); } });
  const barMat = mat(0xffffff, { map: stripe });
  for (let i = 0; i < 22; i++) {
    const x = rand(-11.5, 11.5), z = rand(Z_END + 8, Z_START - 12);
    if (blocked(x, z, 0.8) || !clear(x, z, 2)) continue;
    const g = new THREE.Group();
    const board = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.25, 0.05), barMat); board.position.y = 0.85; g.add(board);
    for (const s of [-1, 1]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1, 0.5), mat(0xcfcfcf)); leg.position.set(s * 0.6, 0.5, 0); leg.rotation.x = 0.25; g.add(leg); }
    g.position.set(x, 0, z); g.rotation.y = rand(-0.6, 0.6); if (Math.random() < 0.3) { g.rotation.z = Math.PI / 2; g.position.y = 0.05; }
    g.traverse(o => { if (o.isMesh) o.castShadow = true; }); scene.add(g);
  }
  // end barricades
  for (const zEnd of [Z_START - 1, Z_END + 2]) {
    for (let x = -12; x <= 12; x += 2.2) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(2, rand(1, 1.6), 1), mat(pick([0x3a3d44, 0x55473a, 0x2d3036])));
      b.position.set(x, 0.6, zEnd + rand(-0.4, 0.4)); b.rotation.y = rand(-0.3, 0.3); b.castShadow = true; scene.add(b);
    }
  }
  // instanced debris
  const dummy = new THREE.Object3D();
  function scatter(geom, material, count, place) {
    const im = new THREE.InstancedMesh(geom, material, count);
    for (let i = 0; i < count; i++) { place(dummy); dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix); }
    im.receiveShadow = true; scene.add(im); return im;
  }
  const spot = () => {
    const r = Math.random();
    if (r < 0.55) { const s = Math.random() < 0.5 ? -1 : 1; return [s * rand(7.3, 12.2), rand(Z_END, Z_START)]; }
    const s = Math.random() < 0.5 ? -1 : 1; return [s * (ROAD - Math.abs(rand(-3.5, 3.5)) * Math.random()), rand(Z_END, Z_START)];
  };
  scatter(new THREE.BoxGeometry(0.7, 0.04, 0.5), mat(MOON ? 0x9a9ea6 : 0x8a6a48, MOON ? { metalness: 0.5, roughness: 0.5 } : {}), MOON ? 160 : 420, d => { const [x, z] = spot(); d.position.set(x, 0.09, z); d.rotation.set(rand(-0.1, 0.1), rand(0, TAU), rand(-0.1, 0.1)); d.scale.setScalar(rand(0.6, 1.4)); });
  if (!MOON) scatter(new THREE.PlaneGeometry(0.3, 0.4).rotateX(-Math.PI / 2), mat(0xc9c4b4, { side: THREE.DoubleSide }), 500, d => { const [x, z] = spot(); d.position.set(x, 0.08, z); d.rotation.set(0, rand(0, TAU), 0); d.scale.setScalar(rand(0.6, 1.3)); });
  scatter(new THREE.DodecahedronGeometry(0.22, 0), mat(MOON ? 0x6a6c72 : 0x5c5a56), MOON ? 700 : 380, d => { const [x, z] = spot(); d.position.set(x, 0.06, z); d.rotation.set(rand(0, 3), rand(0, 3), 0); d.scale.set(rand(0.5, 1.6), rand(0.3, 0.8), rand(0.5, 1.6)); });
  scatter(MOON ? new THREE.DodecahedronGeometry(0.45, 0) : new THREE.SphereGeometry(0.4, 7, 5), mat(MOON ? 0x55575d : 0x0d0e10, { roughness: MOON ? 1 : 0.3 }), 70, d => { const s = Math.random() < 0.5 ? -1 : 1; d.position.set(s * rand(11, 12.3), 0.25, rand(Z_END, Z_START)); d.scale.set(rand(0.8, 1.3), rand(0.6, 0.9), rand(0.8, 1.2)); });
  scatter(new THREE.ConeGeometry(0.18, 0.55, 8), mat(0xff6a1a, { roughness: 0.6 }), 40, d => { const [x, z] = spot(); d.position.set(x, 0.28, z); d.rotation.set(0, 0, Math.random() < 0.4 ? Math.PI / 2 : 0); if (d.rotation.z) d.position.y = 0.18; });
}

// ---------------------------------------------------------------- level 2: the open moon crater
const mareTex = canvasTex(128, 128, (g, w, h) => {
  const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64); gr.addColorStop(0, 'rgba(18,19,24,0.55)'); gr.addColorStop(0.7, 'rgba(18,19,24,0.3)'); gr.addColorStop(1, 'rgba(18,19,24,0)');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
});
const solarTex = canvasTex(128, 128, (g, w, h) => {
  g.fillStyle = '#0c1a3a'; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#5a7ab8'; g.lineWidth = 2;
  for (let i = 0; i <= 8; i++) { g.beginPath(); g.moveTo(i * 16, 0); g.lineTo(i * 16, h); g.stroke(); g.beginPath(); g.moveTo(0, i * 16); g.lineTo(w, i * 16); g.stroke(); }
  const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, 'rgba(160,200,255,.35)'); gr.addColorStop(0.5, 'rgba(160,200,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
});
function buildRover(x, z, rot) {   // open six-wheeled moon buggy with a dish and a solar wing
  const g = new THREE.Group(), frame = mat(0xd8dde6, { metalness: 0.5, roughness: 0.4 }), dark = mat(0x2a2d34, { roughness: 0.9 }), gold = mat(0xc89a40, { metalness: 0.8, roughness: 0.3 });
  const deck = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.18, 3.2), frame); deck.position.y = 0.75; g.add(deck);
  const foil = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.35, 0.9), gold); foil.position.set(0, 1.0, -1.0); g.add(foil);
  for (const sx of [-0.4, 0.4]) { const seat = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), dark); seat.position.set(sx, 1.05, 0.3); g.add(seat); }
  const wg = new THREE.CylinderGeometry(0.42, 0.42, 0.32, 14); wg.rotateZ(Math.PI / 2);
  for (const sx of [-1, 1]) for (const sz of [-1.1, 0, 1.1]) { const w = new THREE.Mesh(wg, dark); w.position.set(sx * 1.0, 0.42, sz); g.add(w); }
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.2, 6), frame); mast.position.set(0.6, 1.4, 1.2); g.add(mast);
  const dish = new THREE.Mesh(new THREE.SphereGeometry(0.4, 12, 5, 0, TAU, 0, 1.1), frame); dish.material = frame.clone(); dish.material.side = THREE.DoubleSide; dish.position.set(0.6, 2.05, 1.2); dish.rotation.x = -0.8; g.add(dish);
  const wing = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.04, 1.1), mat(0xffffff, { map: solarTex, roughness: 0.25, metalness: 0.6 })); wing.position.set(0, 1.35, -1.6); wing.rotation.x = 0.3; g.add(wing);
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.1, 0.06), new THREE.MeshBasicMaterial({ color: 0xd8f8ff })); lamp.position.set(0, 0.8, 1.62); g.add(lamp);
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  g.position.set(x, 0, z); g.rotation.y = rot; scene.add(g);
  addBox(x, z, 2.2, 3.4, rot);
}
function buildLander(x, z, rot) {   // old four-legged lunar lander with gold foil
  const g = new THREE.Group(), gold = mat(0xc89a40, { metalness: 0.8, roughness: 0.35 }), grey = mat(0xb8bec8, { metalness: 0.5, roughness: 0.4 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 1.1, 8), gold); body.position.y = 1.5; g.add(body);
  const cab = new THREE.Mesh(new THREE.DodecahedronGeometry(0.95, 0), grey); cab.position.y = 2.6; cab.scale.y = 0.8; g.add(cab);
  const win = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.3, 0.05), new THREE.MeshBasicMaterial({ color: 0x9fe8ff })); win.position.set(0, 2.7, 0.82); g.add(win);
  for (let i = 0; i < 4; i++) {
    const a = i / 4 * TAU + Math.PI / 4;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.0, 6), grey); leg.position.set(Math.sin(a) * 1.5, 0.9, Math.cos(a) * 1.5); leg.rotation.set(Math.cos(a) * 0.5, 0, -Math.sin(a) * 0.5); g.add(leg);
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.35, 0.08, 10), grey); foot.position.set(Math.sin(a) * 1.95, 0.04, Math.cos(a) * 1.95); g.add(foot);
  }
  const nozzle = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.6, 10, 1, true), mat(0x2a2d34)); nozzle.position.y = 0.75; g.add(nozzle);
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  g.position.set(x, 0, z); g.rotation.y = rot; scene.add(g);
  addBox(x, z, 2.6, 2.6);
}
// ---------------------------------------------------------------- moon gadgets: jump pads, oxygen tanks, defense turrets, med bay
const pads = [], tanks = [], turrets = [];
const MEDBAY = { x: STATION ? -10.5 : 26, z: STATION ? -79.5 : -85, r: 2.2, charge: 100, glow: null, cross: null };
const hazardMat = new THREE.MeshBasicMaterial({ color: 0xff8a2a });
const seen = {};
function hint(key, text, col) { if (seen[key]) return; seen[key] = true; popup(text, col); }
function buildGadgets(padList = [[0, -14], [14, -28], [-14, -60], [30, -60], [-2, -86], [-26, 4]], turretList = [[-16, -24.5, -19.5, -23.5], [12, -1, 12, -4.5], [20, -47, 23.5, -46]]) {
  // jump pads: low gravity launches you ~12 m, landing sends out a shockwave
  for (const [x, z] of padList) {
    const g = new THREE.Group(); g.position.set(x, 0, z); scene.add(g);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.5, 0.18, 24), mat(0x3a3e48, { metalness: 0.6, roughness: 0.4 })); base.position.y = 0.09; base.receiveShadow = true; g.add(base);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.07, 6, 36), new THREE.MeshBasicMaterial({ color: 0xffb347 })); ring.rotation.x = Math.PI / 2; ring.position.y = 0.2; g.add(ring);
    const core = new THREE.Mesh(new THREE.CircleGeometry(0.8, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false })); core.position.y = 0.2; g.add(core);
    const glow = addGlow(0xffb347, 3, x, 0.6, z, 0.4);
    lightSpots.push({ pos: new THREE.Vector3(x, 1.5, z), color: new THREE.Color(0xffb347), intensity: 35, dist: 9 });
    pads.push({ x, z, ring, core, glow, cd: 0 });
  }
  // defense turrets: stand at the console for a moment and the turret fires on its own for 25 s
  const metal = mat(0x8a8f99, { metalness: 0.7, roughness: 0.35 });
  for (const [cx, cz, tx, tz] of turretList) {
    const con = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.0, 0.45), metal); con.position.set(cx, 0.5, cz); con.castShadow = true; scene.add(con);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.35), new THREE.MeshBasicMaterial({ color: 0x3fd0ff })); screen.position.set(cx, 1.08, cz + 0.05); screen.rotation.x = -1.0; scene.add(screen);
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.45, 1.6, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x3fd0ff, transparent: true, opacity: 0.6, depthWrite: false })); ring.position.set(cx, 0.06, cz); scene.add(ring);
    addBox(cx, cz, 0.7, 0.45);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.7, 0.9, 12), metal); base.position.set(tx, 0.45, tz); base.castShadow = true; scene.add(base);
    const head = new THREE.Group(); head.position.set(tx, 1.15, tz); scene.add(head);
    const hb = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.45, 0.8), mat(0xc8ccd4, { metalness: 0.5, roughness: 0.4 })); head.add(hb);
    for (const sx of [-0.16, 0.16]) { const br = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.9, 8), metal); br.rotation.x = Math.PI / 2; br.position.set(sx, 0, 0.75); head.add(br); }
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), new THREE.MeshBasicMaterial({ color: 0x3fd0ff })); eye.position.set(0, 0.12, 0.41); head.add(eye);
    head.traverse(o => { if (o.isMesh) o.castShadow = true; });
    addBox(tx, tz, 1.2, 1.2);
    turrets.push({ cx, cz, x: tx, z: tz, head, screen, ring, eye, prog: 0, active: 0, cd: 0, fireT: 0 });
  }
  // med bay: a healing ring in front of the MED BAY dome, with a charge that refills
  const pad = new THREE.Mesh(new THREE.CircleGeometry(MEDBAY.r, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x3dff8a, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false })); pad.position.set(MEDBAY.x, 0.05, MEDBAY.z); scene.add(pad);
  const crossMat = new THREE.MeshBasicMaterial({ color: 0x3dff8a });
  const cross = new THREE.Group(); cross.add(new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.28, 0.08), crossMat), new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.9, 0.08), crossMat));
  cross.position.set(MEDBAY.x, 2.2, MEDBAY.z); scene.add(cross);
  MEDBAY.pad = pad; MEDBAY.cross = cross; MEDBAY.glow = addGlow(0x3dff8a, 3, MEDBAY.x, 2.2, MEDBAY.z, 0.5);
  lightSpots.push({ pos: new THREE.Vector3(MEDBAY.x, 2, MEDBAY.z), color: new THREE.Color(0x3dff8a), intensity: 40, dist: 9 });
}
function blowTank(tk) {
  if (tk.dead) return; tk.dead = true;
  tk.meshes.forEach(m => scene.remove(m));
  const i = obstacles.indexOf(tk.box); if (i >= 0) obstacles.splice(i, 1);
  G.blasts.push({ t: 0.1, x: tk.x, z: tk.z, r: 4.3, dmg: 170, col: 0x9fe8ff, big: true, hurtsPlayer: 14 });
  stardust(tk.x, 1, tk.z, 30, 5, 2, [0.7, 0.9, 1]);
}
function startJump(pad) {
  const dir = P.lastMove || [Math.sin(P.aim), Math.cos(P.aim)];
  let tx = pad.x, tz = pad.z;
  for (let d = 13; d >= 6; d -= 1) { const x = pad.x + dir[0] * d, z = pad.z + dir[1] * d; if (!blocked(x, z, 0.8)) { tx = x; tz = z; break; } }
  P.jump = { t: 0, T: 0.95, x0: P.x, z0: P.z, x1: tx, z1: tz }; P.invT = Math.max(P.invT, 1.2);
  pad.cd = 1.2; Sfx.dash(); ringFx(pad.x, pad.z, 2, 0xffb347); stardust(pad.x, 0.4, pad.z, 24, 4, 1, [1, 0.75, 0.35]);
}
function updateGadgets(dt) {
  // jump pads
  for (const p of pads) {
    p.cd = Math.max(0, p.cd - dt);
    p.ring.rotation.z += dt * 2; p.core.material.opacity = p.cd > 0 ? 0.15 : 0.45 + Math.sin(G.t * 6 + p.x) * 0.2;
    const d = Math.hypot(P.x - p.x, P.z - p.z);
    if (d < 6) hint('pad', 'JUMP PAD · STEP ON IT', '#ffb347');
    if (!P.jump && !P.dead && p.cd <= 0 && d < 1.2) startJump(p);
  }
  if (P.jump) {
    const J = P.jump; J.t += dt; const k = Math.min(1, J.t / J.T);
    P.x = lerp(J.x0, J.x1, k); P.z = lerp(J.z0, J.z1, k);
    pm.root.position.set(P.x, Math.sin(k * Math.PI) * 4.2, P.z); pm.root.rotation.y = P.aim; pm.body.rotation.x = -0.3 * Math.sin(k * Math.PI);
    if (Math.random() < dt * 30) stardust(P.x, pm.root.position.y + 0.5, P.z, 1, 0.3, 0.2, [1, 0.8, 0.4]);
    if (k >= 1) { P.jump = null; pm.body.rotation.x = 0; novaBlast({ x: P.x, z: P.z, r: 3.6, dmg: 70, col: 0xffb347 }); Sfx.impact(); }
  }
  // oxygen tanks: hint when near
  for (const tk of tanks) if (!tk.dead && Math.hypot(P.x - tk.x, P.z - tk.z) < 9 && zombies.length) { hint('tank', STATION ? 'SHOOT THE COOLANT CANISTERS' : 'SHOOT THE OXYGEN TANKS', '#ff8a2a'); break; }
  // defense turrets
  for (const t of turrets) {
    const inside = !P.dead && Math.hypot(P.x - t.cx, P.z - t.cz) < 1.6;
    if (Math.hypot(P.x - t.cx, P.z - t.cz) < 7) hint('turret', 'TURRET CONSOLE · STAND IN THE RING', '#3fd0ff');
    if (t.active > 0) {
      t.active -= dt; t.fireT -= dt;
      let best = null, bd = 16;
      for (const zb of zombies) { if (zb.dead) continue; const d = Math.hypot(zb.x - t.x, zb.z - t.z); if (d < bd) { bd = d; best = zb; } }
      if (best) {
        const a = Math.atan2(best.x - t.x, best.z - t.z); t.head.rotation.y = angLerp(t.head.rotation.y, a, 0.3);
        if (t.fireT <= 0) { t.fireT = 0.2; tracer(t.x + Math.sin(a) * 1.1, t.z + Math.cos(a) * 1.1, best.x, best.z, 0x9fdcff, 0.07); best.lastHit = null; damageZombie(best, 34, Math.sin(a), Math.cos(a), 0.15); }
      } else t.head.rotation.y += dt;
      if (t.active <= 0) { t.cd = 40; popText('TURRET OFFLINE', t.x, t.z, '#ff6a6a', true); }
    } else if (t.cd > 0) t.cd -= dt;
    else {
      t.prog = inside ? Math.min(1, t.prog + dt / 1.4) : Math.max(0, t.prog - dt);
      if (t.prog >= 1) { t.prog = 0; t.active = 25; popup('TURRET ONLINE · 25 S', '#3fd0ff'); Sfx.level(); ringFx(t.x, t.z, 3, 0x3fd0ff); }
    }
    const col = t.active > 0 ? 0x3dff8a : t.cd > 0 ? 0xff4a4a : 0x3fd0ff;
    t.screen.material.color.setHex(col); t.ring.material.color.setHex(col); t.eye.material.color.setHex(col);
    t.ring.material.opacity = t.active > 0 || t.cd > 0 ? 0.35 : 0.4 + t.prog * 0.6;
  }
  // med bay
  const inMed = !P.dead && Math.hypot(P.x - MEDBAY.x, P.z - MEDBAY.z) < MEDBAY.r;
  if (Math.hypot(P.x - MEDBAY.x, P.z - MEDBAY.z) < 8 && P.hp < P.maxHp) hint('med', 'MED BAY · STAND IN THE GREEN RING', '#3dff8a');
  if (inMed && P.hp < P.maxHp && MEDBAY.charge > 0) {
    const h = Math.min(14 * dt, P.maxHp - P.hp, MEDBAY.charge); P.hp += h; MEDBAY.charge -= h;
    if (Math.random() < dt * 6) stardust(P.x + rand(-0.5, 0.5), 0.3, P.z + rand(-0.5, 0.5), 2, 2, 0.3, [0.3, 1, 0.55]);
  } else MEDBAY.charge = Math.min(100, MEDBAY.charge + dt * 2.5);
  const mk = MEDBAY.charge / 100;
  MEDBAY.cross.rotation.y += dt * 1.5; MEDBAY.glow.material.opacity = 0.15 + mk * 0.5; MEDBAY.pad.material.opacity = 0.08 + mk * 0.25;
}
function buildMoon() {
  const midZ = (Z_START + Z_END) / 2, RX = XW + 4, RZ = (Z_START - Z_END) / 2 + 4;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(260, 280), mat(0xffffff, { map: moonGroundTex, roughness: 1 }));
  moonGroundTex.repeat.set(260 / 24, 280 / 24);
  ground.rotation.x = -Math.PI / 2; ground.position.set(0, 0, midZ); ground.receiveShadow = true; scene.add(ground);
  const mareMat = new THREE.MeshBasicMaterial({ map: mareTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 });
  for (let i = 0; i < 22; i++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mareMat); m.scale.set(rand(12, 34), 1, rand(10, 30)); m.rotation.y = rand(0, 3); m.position.set(rand(-60, 60), 0.02, rand(Z_END - 20, Z_START + 20)); scene.add(m); }
  const rockMat = mat(0x6a6c74, { roughness: 1, flatShading: true }), darkRock = mat(0x4a4c54, { roughness: 1, flatShading: true });
  // crater rim all around the playfield: you are inside a big impact crater
  for (let a = 0; a < TAU; a += 0.045) {
    for (let row = 0; row < 3; row++) {
      const s = rand(2.5, 5) + row * 2.5, k = 1 + row * 0.09 + rand(0, 0.04);
      const m = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), row ? darkRock : rockMat);
      m.position.set(Math.cos(a) * RX * k + rand(-1.5, 1.5), s * rand(0.1, 0.35) + row * 1.5, midZ + Math.sin(a) * RZ * k + rand(-1.5, 1.5));
      m.scale.y = rand(0.45, 0.8) + row * 0.15; m.rotation.set(rand(0, 3), rand(0, 3), rand(0, 3)); m.castShadow = row === 0; m.receiveShadow = true; scene.add(m);
    }
  }
  // far mountains
  const mtn = mat(0x3c3e46, { roughness: 1, flatShading: true });
  for (let i = 0; i < 26; i++) {
    const a = i / 26 * TAU + rand(-0.1, 0.1), d = rand(105, 150), h = rand(14, 38);
    const m = new THREE.Mesh(new THREE.ConeGeometry(rand(20, 40), h, 7), mtn); m.position.set(Math.cos(a) * d, h / 2 - 1, midZ + Math.sin(a) * d * 1.05); m.rotation.y = rand(0, 3); scene.add(m);
  }
  for (const [x, z, s] of CRATERS) {   // impact craters: a dark bowl with a broken rock rim, no crystals
    const R = 5.5 * s, sc = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mareMat); sc.scale.set(R * 2.6, 1, R * 2.6); sc.position.set(x, 0.03, z); scene.add(sc);
    for (let i = 0; i < 22; i++) {
      if (i % 7 === 3) continue;
      const a = i / 22 * TAU, rs = rand(0.8, 1.4) * s, rx = x + Math.cos(a) * R, rz = z + Math.sin(a) * R;
      const m = new THREE.Mesh(new THREE.DodecahedronGeometry(rs, 0), i % 2 ? rockMat : darkRock); m.position.set(rx, rs * 0.3, rz); m.scale.y = 0.55; m.rotation.set(rand(0, 3), rand(0, 3), 0); m.castShadow = m.receiveShadow = true; scene.add(m);
      addBox(rx, rz, rs * 1.3, rs * 1.3);
    }
  }
  buildShip(LANDED, false);
  const keepClear = [[0, 0, 8], [EVAC.x, EVAC.z, 9], [SHIP.x, SHIP.z, 7], [LANDED.x, LANDED.z, 5], ...BEACONS.map(([x, z]) => [x, z, 6]), ...CRATERS.map(([x, z]) => [x, z, 6])];
  const clear = (x, z, r = 3) => keepClear.every(([cx, cz, cr]) => Math.hypot(x - cx, z - cz) > cr + r) && !blocked(x, z, r * 0.5);
  const spotIn = () => [rand(-XW + 3, XW - 3), rand(Z_END + 6, Z_START - 4)];
  buildGadgets(); keepClear.push(...pads.map(p => [p.x, p.z, 2.5]), ...turrets.map(t => [t.cx, t.cz, 4]), [MEDBAY.x, MEDBAY.z, 3]);
  // the base: white domes with a lit window band, joined by tubes
  const shell = mat(0x9ea4ae, { roughness: 0.7, metalness: 0.25 }), tube = mat(0xbfc5cf, { roughness: 0.5, metalness: 0.3 });
  const bandMat = new THREE.MeshBasicMaterial({ color: 0x9fe8ff });
  const DOMES = [[-16, -32, 5.5], [-6, -38, 3.6], [-22, -44, 4], [18, -6, 4.2], [24, -14, 3], [20, -54, 4.6], [-30, -88, 4], [26, -92, 3.4]];
  const SIGNS_AT = MOON_SIGNS.slice();
  DOMES.forEach(([x, z, r], i) => {
    const d = new THREE.Mesh(new THREE.SphereGeometry(r, 28, 12, 0, TAU, 0, Math.PI / 2), shell); d.position.set(x, 0, z); d.castShadow = d.receiveShadow = true; scene.add(d);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 0.97, 0.12, 6, 48), bandMat); ring.rotation.x = Math.PI / 2; ring.position.set(x, r * 0.25, z); scene.add(ring);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(r * 0.35, 16, 6, 0, TAU, 0, Math.PI / 2), domeMat); cap.position.set(x, r * 0.93, z); scene.add(cap);
    const [txt, col] = SIGNS_AT[i % SIGNS_AT.length];
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.8), new THREE.MeshBasicMaterial({ map: neonTex(txt, col), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    sign.position.set(x, r * 0.55 + 0.6, z + r * 0.88); sign.rotation.x = -0.35; scene.add(sign);
    holoSigns.push({ sign, sg: addGlow(col, 6, sign.position.x, sign.position.y, sign.position.z + 0.2, 0.3), t: rand(0, 100), glitch: Math.random() < 0.3 });
    lampPools.push(addPool(col, r * 2.6, x, z + r + 1.2, 0.3));
    lightSpots.push({ pos: new THREE.Vector3(x, 2.5, z + r + 1.5), color: new THREE.Color(col), intensity: 30, dist: 12, sign: true });
    addBox(x, z, r * 1.55, r * 1.55);
    keepClear.push([x, z, r + 2]);
  });
  for (const [a, b] of [[0, 1], [0, 2], [3, 4]]) {
    const [x0, z0, r0] = DOMES[a], [x1, z1, r1] = DOMES[b], dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz);
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, len, 14), tube); t.rotation.z = Math.PI / 2; t.rotation.y = -Math.atan2(dz, dx);
    t.position.set((x0 + x1) / 2, 0.9, (z0 + z1) / 2); t.castShadow = true; scene.add(t);
    addBox((x0 + x1) / 2, (z0 + z1) / 2, len - r0 - r1 + 1, 1.8, -Math.atan2(dz, dx));
  }
  // solar panel fields
  const panelMat = mat(0xffffff, { map: solarTex, roughness: 0.25, metalness: 0.6, emissive: 0x0a1630 }), postMat = mat(0x8a8f99, { metalness: 0.6, roughness: 0.4 });
  for (const [px, pz] of [[2, -24], [-34, -30], [36, -100], [-6, -70]]) {
    for (let row = 0; row < 3; row++) {
      const z = pz - row * 3.6;
      for (let i = 0; i < 4; i++) {
        const x = px - 3.6 + i * 2.4;
        const p = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.06, 1.5), panelMat); p.position.set(x, 1.3, z); p.rotation.x = -0.55; p.castShadow = true; scene.add(p);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.3, 6), postMat); post.position.set(x, 0.65, z); scene.add(post);
      }
      addBox(px, z, 9.6, 1.2);
    }
    keepClear.push([px, pz - 3.6, 7]);
  }
  // light on the moon: low beacon pods around the base, no street lamps
  const podMat = mat(0x8a8f99, { metalness: 0.6, roughness: 0.4 });
  for (const [x, z] of [[-10, -12], [12, -36], [-24, -58], [10, -62], [-14, -100], [16, -102], [34, -30], [-36, -72], [0, -28], [24, 6], [-34, -22], [30, -86]]) {
    if (!clear(x, z, 1)) continue;
    const col = pick([0x3fd0ff, 0x3fd0ff, 0x38ffc8, 0xffb347]);
    {   // low beacon pod
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, 0.5, 10), podMat); pod.position.set(x, 0.25, z); pod.castShadow = true; scene.add(pod);
      const top = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 6, 0, TAU, 0, Math.PI / 2), new THREE.MeshBasicMaterial({ color: col })); top.position.set(x, 0.5, z); scene.add(top);
      addGlow(col, 2, x, 0.7, z, 0.6);
      lightSpots.push({ pos: new THREE.Vector3(x, 1.5, z), color: new THREE.Color(col), intensity: 55, dist: 13, lamp: true });
    }
    lampPools.push(addPool(col, 11, x, z, 0.28));
    addBox(x, z, 0.9, 0.9);
  }
  // rovers, hover shuttles, antennas, oxygen tanks
  let placed = 0;
  for (let k = 0; k < 80 && placed < 6; k++) { const [x, z] = spotIn(); if (!clear(x, z, 3.5)) continue; placed++; buildRover(x, z, rand(0, TAU)); keepClear.push([x, z, 3]); }
  placed = 0;
  for (let k = 0; k < 80 && placed < 3; k++) { const [x, z] = spotIn(); if (!clear(x, z, 4)) continue; placed++; buildLander(x, z, rand(0, TAU)); keepClear.push([x, z, 4]); }
  placed = 0;
  for (let k = 0; k < 80 && placed < 8; k++) { const [x, z] = spotIn(); if (!clear(x, z, 1.5)) continue; placed++; buildAntenna(x, z, Math.random() < 0.5 ? -1 : 1); }
  const tankMat = mat(0xe8ecf2, { metalness: 0.3, roughness: 0.4 }), capMat = new THREE.MeshBasicMaterial({ color: 0x3fd0ff });
  placed = 0;
  for (let k = 0; k < 160 && placed < 22; k++) {
    const [x, z] = spotIn(); if (!clear(x, z, 1.2)) continue; placed++;
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 1.4, 12), tankMat); b.position.set(x, 0.7, z); b.castShadow = true; scene.add(b);
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.14, 10), capMat); c.position.set(x, 1.45, z); scene.add(c);
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.12, 12), hazardMat); stripe.position.set(x, 0.95, z); scene.add(stripe);
    tanks.push({ x, z, meshes: [b, c, stripe], box: addBox(x, z, 0.65, 0.65), isTank: true, dead: false });
  }
  // boulders as cover, and small rock craters (a ring of rocks you can fight inside)
  placed = 0;
  for (let k = 0; k < 200 && placed < 34; k++) {
    const [x, z] = spotIn(), s = rand(0.6, 1.7); if (!clear(x, z, s + 1)) continue; placed++;
    const m = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), Math.random() < 0.5 ? rockMat : darkRock);
    m.position.set(x, s * 0.35, z); m.scale.y = rand(0.55, 0.9); m.rotation.set(rand(0, 3), rand(0, 3), 0); m.castShadow = m.receiveShadow = true; scene.add(m);
    addBox(x, z, s * 1.5, s * 1.5);
  }
  placed = 0;
  for (let k = 0; k < 120 && placed < 6; k++) {
    const [x, z] = spotIn(), R = rand(3.5, 5); if (!clear(x, z, R + 1.5)) continue; placed++;
    const sc = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mareMat); sc.scale.set(R * 2.4, 1, R * 2.4); sc.position.set(x, 0.03, z); scene.add(sc);
    for (let i = 0; i < 14; i++) {
      if (i % 5 === 2) continue;   // gaps to walk through
      const a = i / 14 * TAU, s = rand(0.5, 0.9), rx = x + Math.cos(a) * R, rz = z + Math.sin(a) * R;
      const m = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), rockMat); m.position.set(rx, s * 0.3, rz); m.scale.y = 0.6; m.rotation.set(rand(0, 3), rand(0, 3), 0); m.castShadow = true; scene.add(m);
      addBox(rx, rz, s * 1.3, s * 1.3);
    }
    keepClear.push([x, z, R + 1]);
  }
  // footprints of the landing: a lit path of pad lights from the landed ship
  for (let i = 0; i < 6; i++) addGlow(0x3fd0ff, 0.9, LANDED.x + 3 + i * 0.2, 0.2, LANDED.z - 4 - i * 2.2, 0.7);
  // small rocks everywhere
  const dummy = new THREE.Object3D();
  const im = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.22, 0), mat(0x6a6c72, { flatShading: true }), 1400);
  for (let i = 0; i < 1400; i++) { dummy.position.set(rand(-XW - 6, XW + 6), 0.05, rand(Z_END - 6, Z_START + 6)); dummy.rotation.set(rand(0, 3), rand(0, 3), 0); dummy.scale.set(rand(0.4, 1.6), rand(0.3, 0.7), rand(0.4, 1.6)); dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix); }
  im.receiveShadow = true; scene.add(im);
}

// ---------------------------------------------------------------- level 3: Ring Station
// rooms and corridors as rectangles [x0, x1, z0, z1] (z0 < z1); the hull is every grid cell close to a floor cell,
// beyond that there is only space (the ring planet shows through gaps and open airlock hatches)
const ST_ROOMS = STATION ? [
  { r: [-16, 16, -12, 12], name: 'DOCKING BAY', col: 0x3fd0ff, sign: 8 },
  { r: [-3, 3, -28, -12] },
  { r: [-12, 12, -48, -28], name: 'CENTRAL HUB', col: 0x9f7dff, sign: 7 },
  { r: [-22, -12, -40, -34] },
  { r: [-32, -22, -48, -26], name: 'AIRLOCK W1', col: 0xff8a2a, sign: 0, hatch: 0 },
  { r: [-3, 3, -64, -48] },
  { r: [-14, 14, -82, -64], name: 'BIO LAB', col: 0x3dff8a, sign: 8 },
  { r: [14, 22, -76, -70] },
  { r: [22, 32, -84, -62], name: 'AIRLOCK E2', col: 0xff8a2a, sign: 0, hatch: 1 },
  { r: [16, 22, -4, 2] },
  { r: [22, 32, -20, 6], name: 'CARGO HOLD', col: 0xffb347, sign: 0 },
  { r: [25, 29, -62, -20] },
  { r: [-29, -25, -80, -48] },
  { r: [-25, -14, -76, -70] },
  { r: [-3, 3, -98, -82] },
  { r: [-20, -3, -93, -87] },
  { r: [-32, -20, -102, -80], name: 'AIRLOCK W3', col: 0xff8a2a, sign: 2, hatch: 2 },
  { r: [-16, 16, -120, -98], name: 'REACTOR CORE', col: 0xff5ad0, sign: -8 },
  { r: [16, 18, -114, -106] },
  { r: [18, 30, -118, -100], name: 'LAUNCH BAY', col: 0x38ffc8, sign: 0 },
] : [];
const SC = 2, SX0 = -38, SZ0 = 18, SNX = 38, SNZ = 74, WALL_H = 2.2;
const stFloor = [];   // [j][i]: true where a room or corridor covers the cell
for (let j = 0; j < SNZ; j++) {
  stFloor.push([]);
  for (let i = 0; i < SNX; i++) {
    const cx = SX0 + i * SC + 1, cz = SZ0 - j * SC - 1;
    stFloor[j].push(ST_ROOMS.some(({ r }) => cx > r[0] && cx < r[1] && cz > r[2] && cz < r[3]));
  }
}
const stIsFloor = (i, j) => j >= 0 && j < SNZ && i >= 0 && i < SNX && stFloor[j][i];
const stFloorAt = (x, z) => stIsFloor(Math.floor((x - SX0) / SC), Math.floor((SZ0 - z) / SC));
const VENTS = STATION ? [[-13, -9], [13, 9], [13, -9], [-13, 9], [-10, -30], [10, -30], [10, -46], [-30, -27], [-24, -46], [-12, -66], [12, -81], [0, -80],
  [30, -83], [24, -83], [30, 5], [24, -18], [27, -30], [27, -52], [-27, -55], [-27, -72], [-30, -81], [-21, -101], [-14, -100], [14, -100], [-14, -119], [14, -119], [0, -119], [28, -102], [28, -117]] : [];
const NESTS = STATION ? [[9, -44], [-9, -45], [27, -42], [10, -79], [-27, -63], [29, 3], [-29, -100], [-12, -117], [12, -117]] : [];
// emergency doors at corridor mouths: [x, z, axis the door spans]
const DOORS = STATION ? [[0, -27.7, 'x'], [0, -63.7, 'x'], [-12.3, -37, 'z'], [21.7, -73, 'z'], [0, -97.7, 'x'], [21.7, -1, 'z'], [-14.3, -73, 'z'], [-19.7, -90, 'z']]
  .map(([x, z, ax]) => ({ x, z, ax, closed: 0, cd: 0, k: 1, prog: 0 })) : [];
const nests = [], reactor = {};
const stFloorTex = STATION && canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#1e2432'; g.fillRect(0, 0, w, h);
  speckle(g, w, h, 2200, ['#252c3c', '#181d28', '#2c3446'], 1, 2);
  g.fillStyle = 'rgba(140,160,190,.08)'; for (let y = 8; y < h; y += 12) for (let x = (y / 12 % 2) * 6 + 4; x < w; x += 12) g.fillRect(x, y, 4, 2);
  g.strokeStyle = '#0b0e15'; g.lineWidth = 4;
  for (let i = 0; i <= 2; i++) { g.beginPath(); g.moveTo(i * 128, 0); g.lineTo(i * 128, h); g.stroke(); g.beginPath(); g.moveTo(0, i * 128); g.lineTo(w, i * 128); g.stroke(); }
  g.strokeStyle = 'rgba(120,140,170,.2)'; g.lineWidth = 1;
  for (let x = 0; x < 2; x++) for (let y = 0; y < 2; y++) g.strokeRect(x * 128 + 10, y * 128 + 10, 108, 108);
  g.fillStyle = '#3a4256';
  for (let x = 0; x < 2; x++) for (let y = 0; y < 2; y++) for (const [bx, by] of [[16, 16], [112, 16], [16, 112], [112, 112]]) { g.beginPath(); g.arc(x * 128 + bx, y * 128 + by, 3, 0, TAU); g.fill(); }
}, { repeat: true });
const stWallTex = STATION && canvasTex(64, 128, (g, w, h) => {
  const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#343c50'); gr.addColorStop(1, '#1a1f2a'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
  g.fillStyle = '#0e1118'; g.fillRect(0, 14, w, 4); g.fillRect(0, h - 22, w, 22);
  g.fillStyle = 'rgba(255,170,60,.7)'; for (let x = 0; x < w; x += 16) g.fillRect(x, h - 14, 8, 5);
  g.fillStyle = '#7ae8ff'; g.fillRect(0, 20, w, 3);
});
const stGlowTex = STATION && canvasTex(64, 128, (g, w, h) => { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); g.fillStyle = '#3fd0ff'; g.fillRect(0, 20, w, 3); g.fillStyle = '#ff8a2a'; for (let x = 0; x < w; x += 16) g.fillRect(x, h - 14, 8, 5); });
const hazardTex = STATION && canvasTex(64, 64, (g, w, h) => {
  g.fillStyle = '#16181e'; g.fillRect(0, 0, w, h); g.fillStyle = '#ffb31a';
  for (let k = -64; k < 64; k += 16) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 8, 0); g.lineTo(k + 8 + 64, 64); g.lineTo(k + 64, 64); g.fill(); }
}, { repeat: true });
const ventTex = STATION && canvasTex(64, 64, (g, w, h) => {
  g.fillStyle = '#2a3040'; g.fillRect(0, 0, w, h); g.fillStyle = '#05070a'; for (let y = 8; y < h - 6; y += 8) g.fillRect(6, y, w - 12, 4);
  g.strokeStyle = '#4a5468'; g.lineWidth = 3; g.strokeRect(2, 2, w - 4, h - 4);
});
// space all around: stars in every direction and the ring planet below, straight ahead (seen ~58 degrees down)
function drawStationSky(g, w, h) {
  g.fillStyle = '#010208'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 26; i++) {
    const x = rand(0, w), y = rand(0, h), r = rand(60, 220), c = pick(['40,60,140', '90,40,140', '20,90,120']);
    const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(${c},0.14)`); gr.addColorStop(1, `rgba(${c},0)`); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 6000; i++) {
    const a = rand(0.2, 1); g.fillStyle = Math.random() < 0.12 ? `rgba(255,190,120,${a})` : Math.random() < 0.3 ? `rgba(120,230,255,${a})` : `rgba(255,255,255,${a})`;
    const s = Math.random() < 0.03 ? 2.4 : rand(0.6, 1.4); g.fillRect(rand(0, w), rand(0, h), s, s);
  }
  const px = w * 0.25, py = h * 0.8, r = 120, sx = 1.9;
  const halo = g.createRadialGradient(px, py, r * 0.8, px, py, r * 2.6);
  halo.addColorStop(0, `rgba(${TH.halo},0.35)`); halo.addColorStop(1, `rgba(${TH.halo},0)`);
  g.save(); g.translate(px, py); g.scale(sx, 1); g.translate(-px, -py); g.fillStyle = halo; g.fillRect(px - r * 3, py - r * 3, r * 6, r * 6); g.restore();
  const ring = back => {
    g.save(); g.translate(px, py); g.scale(sx, 1); g.rotate(-0.25);
    g.beginPath(); g.ellipse(0, 0, r * 1.9, r * 0.5, 0, back ? Math.PI : 0, back ? TAU : Math.PI);
    g.lineWidth = 16; g.strokeStyle = `rgba(${TH.ring},0.85)`; g.stroke(); g.lineWidth = 5; g.strokeStyle = 'rgba(255,230,170,0.9)'; g.stroke();
    g.restore();
  };
  ring(true);
  g.save(); g.translate(px, py); g.scale(sx, 1);
  const body = g.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r);
  body.addColorStop(0, TH.planet[0]); body.addColorStop(0.45, TH.planet[1]); body.addColorStop(1, TH.planet[2]);
  g.fillStyle = body; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
  g.globalAlpha = 0.22; g.fillStyle = '#063048'; for (let i = 0; i < 6; i++) g.fillRect(-r, -r * 0.7 + i * r * 0.27, r * 2, r * 0.08);
  g.globalAlpha = 1;
  const shade = g.createLinearGradient(-r, -r, r, r); shade.addColorStop(0.45, 'rgba(4,2,20,0)'); shade.addColorStop(1, 'rgba(4,2,20,0.85)');
  g.fillStyle = shade; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill();
  g.restore();
  ring(false);
}
function stFloorPlane(x0, x1, z0, z1, tint) {
  if (x1 - x0 < 0.01 || z1 - z0 < 0.01) return;
  const t = stFloorTex.clone(); t.needsUpdate = true; t.repeat.set((x1 - x0) / 4, (z1 - z0) / 4);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), mat(tint, { map: t, metalness: 0.45, roughness: 0.55 }));
  m.rotation.x = -Math.PI / 2; m.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2); m.receiveShadow = true; scene.add(m);
}
function stRandomSpot(m = 1.5, named = true) {
  const rooms = ST_ROOMS.filter(o => !named || o.name);
  const tot = rooms.reduce((a, o) => a + (o.r[1] - o.r[0]) * (o.r[3] - o.r[2]), 0);
  let k = Math.random() * tot;
  for (const o of rooms) { const [x0, x1, z0, z1] = o.r; k -= (x1 - x0) * (z1 - z0); if (k <= 0) return [rand(x0 + m, x1 - m), rand(z0 + m, z1 - m)]; }
  return [0, 0];
}
const eggMat = new THREE.MeshStandardMaterial({ color: 0x2a1030, emissive: 0xff6a1a, emissiveIntensity: 0.45, roughness: 0.3 });
function buildNest(x, z) {
  const g = new THREE.Group(); g.position.set(x, 0, z); scene.add(g);
  const slime = addPool(0x7dff5a, 4, x, z, 0.2);
  for (let i = 0; i < 6; i++) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(rand(0.28, 0.4), 12, 10), eggMat); const a = i / 6 * TAU + rand(-0.3, 0.3), r = i ? rand(0.4, 0.62) : 0;
    e.position.set(Math.cos(a) * r, 0.32, Math.sin(a) * r); e.scale.y = 1.35; e.rotation.z = rand(-0.3, 0.3); e.castShadow = true; g.add(e);
  }
  const ns = { x, z, g, slime, hp: 260 * threat(), t: rand(2, 6), dead: false, isNest: true, box: addBox(x, z, 1.3, 1.3), ph: rand(0, TAU), hitT: 0 };
  ns.maxHp = ns.hp; nests.push(ns); return ns;
}
function damageNest(ns, d) {
  if (ns.dead) return;
  ns.hp -= d; ns.hitT = 0.1; burst(ns.x, 0.6, ns.z, 0, 0, 4, [0.4, 1, 0.3], 3); Sfx.hit();
  if (ns.hp <= 0) {
    ns.dead = true; scene.remove(ns.g); ns.slime.material.opacity = 0.07;
    const i = obstacles.indexOf(ns.box); if (i >= 0) obstacles.splice(i, 1);
    popText('NEST DESTROYED', ns.x, ns.z, '#7dff5a'); stardust(ns.x, 0.8, ns.z, 40, 3, 2, [0.5, 1, 0.4]); Sfx.impact(); addDecal(ns.x, ns.z, 2.8);
    dropMotes(ns.x, ns.z, 14, 4, 2); if (Math.random() < 0.5) addPickup(Math.random() < 0.5 ? 'ammo' : 'med', ns.x + 1, ns.z);
  }
}
function buildHatch(al) {
  const { hx, hz } = al, frame = new THREE.MeshStandardMaterial({ map: hazardTex, roughness: 0.6, metalness: 0.3 });
  for (const [x, z, w, d] of [[hx, hz - 2.2, 4.8, 0.4], [hx, hz + 2.2, 4.8, 0.4], [hx - 2.2, hz, 0.4, 4], [hx + 2.2, hz, 0.4, 4]]) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, 0.06, d), frame); b.position.set(x, 0.03, z); b.receiveShadow = true; scene.add(b);
  }
  const panelMat = mat(0x3a4256, { metalness: 0.6, roughness: 0.4 });
  al.panels = [-1, 1].map(s => {
    const p = new THREE.Group(); p.position.set(hx + s, 0.05, hz); scene.add(p);
    const slab = new THREE.Mesh(new THREE.BoxGeometry(2, 0.08, 4), panelMat); slab.receiveShadow = true; p.add(slab);
    const stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 4).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: hazardTex })); stripe.position.set(-s * 0.7, 0.05, 0); p.add(stripe);
    return p;
  });
  al.lamp = { pos: new THREE.Vector3(hx, 1.6, hz), color: new THREE.Color(0xff3d2a), intensity: 0, dist: 11, flicker: true }; lightSpots.push(al.lamp);
  al.k = 0; al.open = 0; al.cd = 0; al.prog = 0;
}
function buildDoor(dr) {
  const along = dr.ax === 'x', slabMat = mat(0x4a5266, { metalness: 0.6, roughness: 0.4 });
  dr.halves = [-1, 1].map(s => {
    const g = new THREE.Group(); scene.add(g);
    const slab = new THREE.Mesh(along ? new THREE.BoxGeometry(3, 2.1, 0.5) : new THREE.BoxGeometry(0.5, 2.1, 3), slabMat); slab.position.y = 1.05; slab.castShadow = true; g.add(slab);
    if (along) { const st = new THREE.Mesh(new THREE.PlaneGeometry(3, 0.4), new THREE.MeshBasicMaterial({ map: hazardTex })); st.position.set(0, 0.5, 0.26); g.add(st); }
    const top = new THREE.Mesh(along ? new THREE.BoxGeometry(3, 0.06, 0.52) : new THREE.BoxGeometry(0.52, 0.06, 3), new THREE.MeshBasicMaterial({ color: 0x3dff8a })); top.position.y = 2.12; g.add(top);
    return { g, s, top };
  });
  dr.pads = (along ? [[dr.x + 1.8, dr.z + 2.6], [dr.x - 1.8, dr.z - 2.9]] : [[dr.x + 2.9, dr.z + 1.8], [dr.x - 2.9, dr.z - 1.8]]).map(([x, z]) => {
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.75, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.8, depthWrite: false }));
    ring.position.set(x, 0.04, z); scene.add(ring);
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.4, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.3, depthWrite: false })); dot.position.set(x, 0.04, z); scene.add(dot);
    return { x, z, ring, dot };
  });
  dr.lamp = { pos: new THREE.Vector3(dr.x, 2, dr.z), color: new THREE.Color(0xff3d3d), intensity: 0, dist: 8 }; lightSpots.push(dr.lamp);
  placeDoor(dr);
}
function placeDoor(dr) {
  for (const h of dr.halves) {
    const off = h.s * (1.5 + dr.k * 3.1);
    h.g.position.set(dr.ax === 'x' ? dr.x + off : dr.x, 0, dr.ax === 'x' ? dr.z : dr.z + off);
  }
}
function buildStation() {
  // floors (airlock rooms get a 4x4 hole for the hatch)
  for (const o of ST_ROOMS) {
    const [x0, x1, z0, z1] = o.r, tint = o.name ? 0xffffff : 0xd8e0f0;
    if (o.hatch === undefined) { stFloorPlane(x0, x1, z0, z1, tint); continue; }
    const { hx, hz } = AIRLOCKS[o.hatch];
    stFloorPlane(x0, x1, z0, hz - 2, tint); stFloorPlane(x0, x1, hz + 2, z1, tint);
    stFloorPlane(x0, hx - 2, hz - 2, hz + 2, tint); stFloorPlane(hx + 2, x1, hz - 2, hz + 2, tint);
  }
  // hull: grid cells near a floor cell, merged into big boxes
  const solid = [], used = [];
  for (let j = 0; j < SNZ; j++) {
    solid.push([]); used.push([]);
    for (let i = 0; i < SNX; i++) {
      let near = false;
      if (!stFloor[j][i]) for (let b = -2; b <= 2 && !near; b++) for (let a = -2; a <= 2; a++) if (stIsFloor(i + a, j + b)) { near = true; break; }
      solid[j].push(near); used[j].push(false);
    }
  }
  const sideMat = new THREE.MeshStandardMaterial({ map: stWallTex, emissive: 0xffffff, emissiveMap: stGlowTex, emissiveIntensity: 0.9, metalness: 0.4, roughness: 0.6 });
  const topMat = mat(0x151a25, { metalness: 0.5, roughness: 0.6 });
  const hullMats = [sideMat, sideMat, topMat, topMat, sideMat, sideMat];
  const tops = [];
  for (let j = 0; j < SNZ; j++) for (let i = 0; i < SNX; i++) {
    if (!solid[j][i] || used[j][i]) continue;
    let i2 = i; while (i2 + 1 < SNX && solid[j][i2 + 1] && !used[j][i2 + 1]) i2++;
    let j2 = j; for (;;) { const n = j2 + 1; if (n >= SNZ) break; let ok = true; for (let a = i; a <= i2; a++) if (!solid[n][a] || used[n][a]) { ok = false; break; } if (!ok) break; j2 = n; }
    for (let b = j; b <= j2; b++) for (let a = i; a <= i2; a++) used[b][a] = true;
    const x0 = SX0 + i * SC, x1 = SX0 + (i2 + 1) * SC, z1 = SZ0 - j * SC, z0 = SZ0 - (j2 + 1) * SC;
    const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, WALL_H, z1 - z0), hullMats); m.position.set((x0 + x1) / 2, WALL_H / 2, (z0 + z1) / 2);
    m.castShadow = m.receiveShadow = true; scene.add(m);
    addBox((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0);
    tops.push([x0, x1, z0, z1]);
  }
  // glowing trim where floor meets hull, at the top of the wall and on the floor
  const edges = [];
  for (let j = 0; j < SNZ; j++) for (let i = 0; i < SNX; i++) {
    if (!stFloor[j][i]) continue;
    const cx = SX0 + i * SC + 1, cz = SZ0 - j * SC - 1;
    if (!stIsFloor(i - 1, j)) edges.push([cx - 1, cz, 1]); if (!stIsFloor(i + 1, j)) edges.push([cx + 1, cz, 1]);
    if (!stIsFloor(i, j - 1)) edges.push([cx, cz + 1, 0]); if (!stIsFloor(i, j + 1)) edges.push([cx, cz - 1, 0]);
  }
  const dummy = new THREE.Object3D();
  const trim = new THREE.InstancedMesh(new THREE.BoxGeometry(SC, 0.05, 0.07), new THREE.MeshBasicMaterial({ color: 0x3fd0ff }), edges.length);
  const kick = new THREE.InstancedMesh(new THREE.BoxGeometry(SC, 0.02, 0.1), new THREE.MeshBasicMaterial({ color: 0xff8a2a }), edges.length);
  edges.forEach(([x, z, rot], n) => {
    dummy.rotation.set(0, rot ? Math.PI / 2 : 0, 0);
    dummy.position.set(x, WALL_H + 0.02, z); dummy.updateMatrix(); trim.setMatrixAt(n, dummy.matrix);
    dummy.position.set(x, 0.02, z); dummy.updateMatrix(); kick.setMatrixAt(n, dummy.matrix);
  });
  scene.add(trim, kick);
  // hull detail: vents, pipes and boxes on top of the hull, a few red blinkers
  const det = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat(0x242a3a, { metalness: 0.6, roughness: 0.5 }), 340);
  for (let n = 0; n < 340; n++) {
    const [x0, x1, z0, z1] = pick(tops), long = Math.random() < 0.3;
    dummy.rotation.set(0, Math.random() < 0.5 ? 0 : Math.PI / 2, 0);
    dummy.scale.set(long ? rand(2, 5) : rand(0.4, 1.4), rand(0.15, 0.5), long ? 0.25 : rand(0.4, 1.4));
    dummy.position.set(rand(x0 + 0.4, x1 - 0.4), WALL_H + dummy.scale.y / 2, rand(z0 + 0.4, z1 - 0.4)); dummy.updateMatrix(); det.setMatrixAt(n, dummy.matrix);
  }
  det.castShadow = true; scene.add(det);
  const blink = new THREE.InstancedMesh(new THREE.SphereGeometry(0.08, 6, 4), new THREE.MeshBasicMaterial({ color: 0xff3d4a }), 60);
  for (let n = 0; n < 60; n++) { const [x0, x1, z0, z1] = pick(tops); dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(1); dummy.position.set(rand(x0, x1), WALL_H + 0.1, rand(z0, z1)); dummy.updateMatrix(); blink.setMatrixAt(n, dummy.matrix); }
  scene.add(blink);
  // lights and room signs
  for (const o of ST_ROOMS) {
    const [x0, x1, z0, z1] = o.r, w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    if (o.name) {
      const nx = Math.max(1, Math.round(w / 12)), nz = Math.max(1, Math.round(d / 12));
      for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) {
        const x = x0 + w * (a + 0.5) / nx, z = z0 + d * (b + 0.5) / nz;
        lightSpots.push({ pos: new THREE.Vector3(x, 3, z), color: new THREE.Color(o.col), intensity: 38, dist: 15, lamp: true });
        lampPools.push(addPool(o.col, 10, x, z, 0.16));
      }
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 1.1), new THREE.MeshBasicMaterial({ map: neonTex(o.name, hex(o.col)), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      sign.position.set(cx + o.sign, WALL_H + 0.9, z0 - 0.6); sign.rotation.x = -0.55; scene.add(sign);
      holoSigns.push({ sign, sg: addGlow(o.col, 5, sign.position.x, sign.position.y, sign.position.z + 0.3, 0.25), t: rand(0, 100), glitch: Math.random() < 0.3 });
    } else {
      const long = Math.max(w, d), n = Math.max(1, Math.round(long / 9));
      for (let k = 0; k < n; k++) {
        const x = w > d ? x0 + w * (k + 0.5) / n : cx, z = w > d ? cz : z0 + d * (k + 0.5) / n;
        lightSpots.push({ pos: new THREE.Vector3(x, 2.6, z), color: new THREE.Color(0x9fdcff), intensity: 24, dist: 10, lamp: true });
        lampPools.push(addPool(0x9fdcff, 6, x, z, 0.12));
      }
    }
  }
  // docking bay: the starship you arrived in, cargo lines on the floor
  buildShip(LANDED, false);
  const lineMat = new THREE.MeshBasicMaterial({ map: hazardTex });
  for (const [x, z, w, d] of [[-9, 8.6, 9, 0.35], [-9, -2.6, 9, 0.35], [-13.6, 3, 0.35, 11], [-4.4, 3, 0.35, 11]]) { const l = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), lineMat); l.position.set(x, 0.02, z); scene.add(l); }
  const keepClear = [[0, 2, 9], [LANDED.x, LANDED.z, 5], [EVAC.x, EVAC.z, 4], [SHIP.x, SHIP.z, 5], [0, -111, 5],
    ...AIRLOCKS.flatMap(a => [[a.bx, a.bz, BEACON_R + 1], [a.hx, a.hz, 3.4]]), ...DOORS.map(d => [d.x, d.z, 4.2]), ...VENTS.map(([x, z]) => [x, z, 1.2]), ...NESTS.map(([x, z]) => [x, z, 2])];
  const clear = (x, z, r) => keepClear.every(([cx, cz, cr]) => Math.hypot(x - cx, z - cz) > cr + r) && !blocked(x, z, r);
  // reactor core: a tall glowing column with spinning rings, and the start console in front of it
  {
    const x = 0, z = -111, g = new THREE.Group(); g.position.set(x, 0, z); scene.add(g);
    const metal = mat(0x4a5266, { metalness: 0.7, roughness: 0.35 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(3.3, 3.6, 0.7, 32), metal); base.position.y = 0.35; base.castShadow = base.receiveShadow = true; g.add(base);
    reactor.mat = new THREE.MeshStandardMaterial({ color: 0x401030, emissive: 0xff5ad0, emissiveIntensity: 0.6, roughness: 0.2, transparent: true, opacity: 0.9 });
    const core = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 4.4, 24), reactor.mat); core.position.y = 2.9; g.add(core);
    reactor.rings = [1.4, 2.6, 3.8].map((y, i) => { const r = new THREE.Mesh(new THREE.TorusGeometry(2 + i * 0.15, 0.1, 8, 40), new THREE.MeshBasicMaterial({ color: 0xff5ad0 })); r.position.y = y; r.rotation.x = Math.PI / 2; g.add(r); return r; });
    for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + 0.4, p = new THREE.Mesh(new THREE.BoxGeometry(0.5, 4.6, 0.5), metal); p.position.set(Math.cos(a) * 2.9, 2.3, Math.sin(a) * 2.9); p.castShadow = true; g.add(p); }
    reactor.glow = addGlow(0xff5ad0, 7, x, 3, z, 0.5);
    reactor.spot = { pos: new THREE.Vector3(x, 4, z), color: new THREE.Color(0xff5ad0), intensity: 70, dist: 20 }; lightSpots.push(reactor.spot);
    addBox(x, z, 6.6, 6.6);
    const con = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1, 0.6), metal); con.position.set(EVAC.x, 0.5, EVAC.z - 3); con.castShadow = true; scene.add(con);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.5), new THREE.MeshBasicMaterial({ color: 0x3dff8a })); scr.position.set(EVAC.x, 1.08, EVAC.z - 2.68); scr.rotation.x = -0.9; scene.add(scr); reactor.screen = scr;
    addBox(EVAC.x, EVAC.z - 3, 1.4, 0.6);
  }
  // bio lab: glass tubes with sleeping specimens
  const glass = new THREE.MeshStandardMaterial({ color: 0x5fffb0, emissive: 0x1a8a50, emissiveIntensity: 0.6, transparent: true, opacity: 0.32, roughness: 0.05, metalness: 0.2 });
  const tubeMetal = mat(0x5a6276, { metalness: 0.7, roughness: 0.35 }), spec = mat(0x2a3a30);
  for (const [x, z] of [[-7, -70], [7, -70.5], [-7, -76.5], [7, -76]]) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.05, 0.35, 20), tubeMetal); b.position.set(x, 0.17, z); scene.add(b);
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 2.3, 20, 1, true), glass); t.position.set(x, 1.5, z); scene.add(t);
    const cap = b.clone(); cap.position.y = 2.75; scene.add(cap);
    const s = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.7, 4, 8), spec); s.position.set(x, 1.4, z); s.rotation.z = 0.2; scene.add(s);
    const hd = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), spec); hd.scale.set(1.2, 1.5, 1.1); hd.position.set(x + 0.12, 2.0, z); scene.add(hd);
    addGlow(0x3dff8a, 3, x, 1.5, z, 0.35); addBox(x, z, 1.8, 1.8);
  }
  // nests, vents, hatches, doors, gadgets
  for (const [x, z] of NESTS) buildNest(x, z);
  const ventMat = new THREE.MeshStandardMaterial({ map: ventTex, metalness: 0.5, roughness: 0.5 });
  for (const [x, z] of VENTS) { const v = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5).rotateX(-Math.PI / 2), ventMat); v.position.set(x, 0.015, z); v.receiveShadow = true; scene.add(v); addGlow(0x7dff5a, 1.4, x, 0.2, z, 0.25); }
  AIRLOCKS.forEach(buildHatch);
  DOORS.forEach(buildDoor);
  buildGadgets([], [[8, -31.5, 10, -34], [10, -66.5, 12, -69], [-11, -101, -13, -104.5]]);
  keepClear.push(...turrets.flatMap(t => [[t.cx, t.cz, 2], [t.x, t.z, 1.5]]), [MEDBAY.x, MEDBAY.z, 3], ...FIELDS.map(f => [f.x, f.z, 1.5]));
  for (const [, x, z] of STATION_PICKUPS) keepClear.push([x, z, 1.2]);
  // coolant canisters (explode like the moon's oxygen tanks) and cargo crates as cover
  const tankMat = mat(0xd8dde6, { metalness: 0.4, roughness: 0.35 }), capMat = new THREE.MeshBasicMaterial({ color: 0xff8a2a });
  let placed = 0;
  for (let k = 0; k < 300 && placed < 16; k++) {
    const [x, z] = stRandomSpot(1.4); if (!clear(x, z, 1)) continue; placed++;
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 1.4, 12), tankMat); b.position.set(x, 0.7, z); b.castShadow = true; scene.add(b);
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.14, 10), capMat); c.position.set(x, 1.45, z); scene.add(c);
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.12, 12), hazardMat); stripe.position.set(x, 0.95, z); scene.add(stripe);
    tanks.push({ x, z, meshes: [b, c, stripe], box: addBox(x, z, 0.65, 0.65), isTank: true, dead: false });
    keepClear.push([x, z, 1]);
  }
  const crateMats = [0x5a4a32, 0x3a4a5a, 0x4a3a3a, 0x3a4a3a].map(c => mat(c, { metalness: 0.3, roughness: 0.6 }));
  placed = 0;
  for (let k = 0; k < 400 && placed < 34; k++) {
    const [x, z] = stRandomSpot(2), s = rand(0.9, 1.5); if (!clear(x, z, s + 0.6)) continue; placed++;
    const hgt = s * rand(0.7, 1);
    const c = new THREE.Mesh(new THREE.BoxGeometry(s, hgt, s), pick(crateMats)); c.position.set(x, hgt / 2, z); c.castShadow = c.receiveShadow = true; scene.add(c);
    const band = new THREE.Mesh(new THREE.BoxGeometry(s + 0.02, 0.12, s + 0.02), lineMat); band.position.set(x, hgt * 0.7, z); scene.add(band);
    if (Math.random() < 0.3) { const c2 = new THREE.Mesh(new THREE.BoxGeometry(s * 0.6, s * 0.5, s * 0.6), pick(crateMats)); c2.position.set(x + rand(-0.1, 0.1), hgt + s * 0.25, z); c2.rotation.y = rand(0, 1); c2.castShadow = true; scene.add(c2); }
    addBox(x, z, s, s); keepClear.push([x, z, s + 0.5]);
  }
}
const STATION_PICKUPS = STATION ? [['weapon', 10, -6, { weapon: 'smg' }], ['weapon', -5, -42, { weapon: 'cutter' }], ['weapon', 4, -79, { weapon: 'seeker' }], ['weapon', 28, -14, { weapon: 'shotgun' }], ['weapon', -27, -70, { weapon: 'rail' }],
  ['nade', -30, -45], ['nade', 30, -64], ['nade', -6, -105], ['med', 6, -46], ['med', 27, -28], ['med', -23, -99], ['med', 9, -106], ['med', 24, -103]] : [];
function openVent(al) {
  al.open = 2.8; al.prog = 0; al.box = addBox(al.hx, al.hz, 4, 4);
  popup('AIRLOCK VENTING', '#ff8a2a'); Sfx.alarm(); G.shake = Math.max(G.shake, 0.45); buzz(120);
}
function updateStation(dt) {
  // airlocks: once hacked, stand in the ring and the floor hatch blows every alien nearby out into space
  AIRLOCKS.forEach((al, i) => {
    const b = beacons[i];
    if (b.done) {
      al.cd = Math.max(0, al.cd - dt);
      const inRing = !P.dead && Math.hypot(P.x - b.x, P.z - b.z) < BEACON_R;
      if (al.open > 0) {
        al.open -= dt;
        for (const zb of [...zombies]) {
          if (zb.dead || zb.type === 'boss') continue;
          const dx = al.hx - zb.x, dz = al.hz - zb.z, d = Math.hypot(dx, dz) || 1e-3;
          if (d > 17) continue;
          const sp = 3 + 12 * (1 - d / 18);
          zb.x += dx / d * sp * dt; zb.z += dz / d * sp * dt; resolveCircle(zb, zb.r); zb.state = 'chase';
          if (Math.hypot(al.hx - zb.x, al.hz - zb.z) < 2.75) {
            zb.lastHit = null; popText('SPACED', zb.x, zb.z, '#ff8a2a', true);
            killZombie(zb, dx / d, dz / d); const c = corpses.indexOf(zb); if (c >= 0) corpses.splice(c, 1); disposeHumanoid(zb.h);
          }
        }
        const pd = Math.hypot(al.hx - P.x, al.hz - P.z);
        if (pd < 15 && pd > 0.1 && !P.dead) { P.x += (al.hx - P.x) / pd * 2.4 * dt; P.z += (al.hz - P.z) / pd * 2.4 * dt; resolveCircle(P, 0.4); }
        for (let k = 0; k < 4; k++) { const a = rand(0, TAU), r = rand(3, 12), x = al.hx + Math.cos(a) * r, z = al.hz + Math.sin(a) * r; burst(x, rand(0.2, 1.4), z, -Math.cos(a), -Math.sin(a), 1, [0.85, 0.92, 1], 10); }
        G.shake = Math.max(G.shake, 0.12);
        if (al.open <= 0) { const o = obstacles.indexOf(al.box); if (o >= 0) obstacles.splice(o, 1); al.cd = 30; popText('AIRLOCK SEALED', al.hx, al.hz, '#3fd0ff'); }
      } else if (al.cd <= 0) {
        if (inRing) { hint('vent', 'STAND IN THE RING TO VENT ALIENS INTO SPACE', '#ff8a2a'); al.prog += dt / 0.9; if (al.prog >= 1) openVent(al); }
        else al.prog = 0;
      }
      const col = al.open > 0 ? 0xff3d2a : al.cd > 0 ? 0x2a6a4a : 0xffb347;
      b.ring.material.color.setHex(col); b.fill.material.color.setHex(col); b.fill.scale.setScalar(al.open > 0 ? 1 : al.cd > 0 ? Math.max(0.01, 1 - al.cd / 30) : Math.max(0.15, al.prog));
    }
    al.k = lerp(al.k, al.open > 0 ? 1 : 0, Math.min(1, dt * 6));
    al.panels[0].position.x = al.hx - 1 - al.k * 2.1; al.panels[1].position.x = al.hx + 1 + al.k * 2.1;
    al.lamp.intensity = al.open > 0 ? 90 : 0;
  });
  // emergency doors: stand on a lock pad and the door seals for 12 s
  for (const dr of DOORS) {
    if (dr.closed > 0) {
      dr.closed -= dt;
      if (dr.closed <= 0) { const o = obstacles.indexOf(dr.box); if (o >= 0) obstacles.splice(o, 1); dr.cd = 14; Sfx.power(false); }
    } else {
      dr.cd = Math.max(0, dr.cd - dt);
      const on = !P.dead && dr.pads.some(p => Math.hypot(P.x - p.x, P.z - p.z) < 0.85);
      if (dr.pads.some(p => Math.hypot(P.x - p.x, P.z - p.z) < 5)) hint('door', 'LOCK PAD · STAND ON IT TO SEAL THE DOOR', '#ffb347');
      dr.prog = on && dr.cd <= 0 ? dr.prog + dt : 0;
      if (dr.prog >= 0.5) {
        dr.prog = 0; dr.closed = 12;
        dr.box = dr.ax === 'x' ? addBox(dr.x, dr.z, 6, 0.5) : addBox(dr.x, dr.z, 0.5, 6);
        popText('DOOR SEALED', dr.x, dr.z, '#ff6a6a'); Sfx.impact(); G.shake = Math.max(G.shake, 0.2);
      }
    }
    dr.k = lerp(dr.k, dr.closed > 0 ? 0 : 1, Math.min(1, dt * 7)); placeDoor(dr);
    const col = dr.closed > 0 ? 0xff3d3d : dr.cd > 0 ? 0x555a66 : 0x3dff8a;
    for (const h of dr.halves) h.top.material.color.setHex(col);
    for (const p of dr.pads) { const c = dr.closed > 0 || dr.cd > 0 ? 0x555a66 : 0xffb347; p.ring.material.color.setHex(c); p.dot.material.color.setHex(c); p.dot.material.opacity = 0.25 + dr.prog * 1.2; }
    dr.lamp.intensity = dr.closed > 0 ? 40 : 0;
  }
  // nests: lay new aliens while you are close
  for (const ns of nests) {
    if (ns.dead) continue;
    ns.ph += dt * 2.2; ns.hitT -= dt; ns.g.scale.setScalar(1 + Math.sin(ns.ph) * 0.05 + (ns.hitT > 0 ? 0.08 : 0));
    const d = Math.hypot(P.x - ns.x, P.z - ns.z);
    if (d < 9) hint('nest', 'HIVE NEST · SHOOT IT BEFORE IT HATCHES MORE', '#7dff5a');
    if (d < 22 && G.state === 'play' && alive() < maxAlive()) {
      ns.t -= dt;
      if (ns.t <= 0) {
        ns.t = rand(5, 8) - Math.min(tier(), 3) * 0.6;
        const a = Math.atan2(P.x - ns.x, P.z - ns.z), x = ns.x + Math.sin(a) * 1.3, z = ns.z + Math.cos(a) * 1.3;
        if (!blocked(x, z, 0.4)) { spawnZombie(x, z, Math.random() < 0.25 ? 'runner' : 'walker', true); burst(x, 0.6, z, 0, 0, 10, [0.4, 1, 0.3], 3); }
      }
    }
  }
  // reactor: idles, then roars to life when you start it
  reactor.k = lerp(reactor.k || 0.25, G.finale ? 1 : 0.25, Math.min(1, dt * 1.5));
  reactor.rings.forEach((r, i) => { r.rotation.z += dt * (0.4 + reactor.k * 3) * (i % 2 ? -1 : 1); r.position.y = [1.4, 2.6, 3.8][i] + Math.sin(G.t * 2 + i) * 0.1 * reactor.k; });
  reactor.mat.emissiveIntensity = 0.4 + reactor.k * 1.8 + Math.sin(G.t * 8) * 0.1 * reactor.k;
  reactor.glow.material.opacity = 0.25 + reactor.k * 0.6; reactor.spot.intensity = 40 + reactor.k * 80;
  reactor.screen.material.color.setHex(G.gears >= GOAL && !G.finale && Math.sin(G.t * 8) < 0 ? 0x0a3a1a : 0x3dff8a);
  if (fieldAt(P.x, P.z)) hint('zerog', 'ZERO-G · ALIENS DRIFT SLOWLY HERE', '#9f8aff');
}
// Seeker Swarm: small missiles that curve toward the nearest alien and pop
const seekers = [], seekerGeo = new THREE.ConeGeometry(0.08, 0.38, 6).rotateX(Math.PI / 2), seekerMat = new THREE.MeshBasicMaterial({ color: 0xc8ffe0 });
function launchSeeker(x, z, a, dmg) {
  const m = new THREE.Mesh(seekerGeo, seekerMat); m.position.set(x, 1.2, z); scene.add(m);
  seekers.push({ m, x, z, a, t: 0, dmg, tgt: null });
}
function seekerPop(s) {
  ringFx(s.x, s.z, 1.9, 0x7dffb0); stardust(s.x, 1, s.z, 10, 2, 1.5, [0.5, 1, 0.7]); burst(s.x, 1, s.z, 0, 0, 6, [0.6, 1, 0.7], 4);
  for (const tk of tanks) if (!tk.dead && Math.hypot(tk.x - s.x, tk.z - s.z) < 2.3) blowTank(tk);
  for (const ns of nests) if (!ns.dead && Math.hypot(ns.x - s.x, ns.z - s.z) < 2.6) damageNest(ns, s.dmg);
  for (const zb of [...zombies]) {
    const dx = zb.x - s.x, dz = zb.z - s.z, d = Math.hypot(dx, dz);
    if (d < 1.9 + zb.r) { zb.lastHit = 'seeker'; damageZombie(zb, s.dmg * (d < 0.8 ? 1 : 0.7), dx / (d || 1), dz / (d || 1), 0.3); }
  }
}
function clearSeekers() { for (const s of seekers) scene.remove(s.m); seekers.length = 0; }
function updateSeekers(dt) {
  for (let i = seekers.length - 1; i >= 0; i--) {
    const s = seekers[i]; s.t += dt;
    if (!s.tgt || s.tgt.dead) {
      s.tgt = null; let bd = 1e9;
      for (const zb of zombies) {   // the alien closest to where this missile already points, spread over different aliens
        if (zb.dead) continue; const dx = zb.x - s.x, dz = zb.z - s.z, d = Math.hypot(dx, dz); if (d > 15) continue;
        const off = Math.abs(angLerp(s.a, Math.atan2(dx, dz), 1) - s.a), score = d * (1 + off * 1.5) + (seekers.some(o => o !== s && o.tgt === zb) ? 8 : 0);
        if (off < 1.6 && score < bd) { bd = score; s.tgt = zb; }
      }
    }
    if (s.t > 0.1 && s.tgt) s.a = angLerp(s.a, Math.atan2(s.tgt.x - s.x, s.tgt.z - s.z), Math.min(1, dt * 8));
    s.x += Math.sin(s.a) * 16 * dt; s.z += Math.cos(s.a) * 16 * dt;
    s.m.position.set(s.x, 1.2, s.z); s.m.rotation.y = s.a;
    if (Math.random() < 0.8) stardust(s.x, 1.2, s.z, 1, 0.2, 0.1, [0.5, 1, 0.7]);
    const hit = zombies.some(zb => !zb.dead && Math.hypot(zb.x - s.x, zb.z - s.z) < zb.r + 0.3) || nests.some(ns => !ns.dead && Math.hypot(ns.x - s.x, ns.z - s.z) < 1);
    if (hit || s.t > 1.8 || blocked(s.x, s.z, 0.05)) { seekerPop(s); scene.remove(s.m); seekers.splice(i, 1); }
  }
}

// ---------------------------------------------------------------- cosmic world dressing
const hovers = [], skyCars = [], crystals = [], streaks = [];
const CRATERS = (MOON ? [[9, -16, 1.1], [-8, -50, 1], [12, -82, 1.05], [-34, -8, 0.9], [36, -50, 0.9]] : [[2.5, -32, 1.15], [-2, -150, 1]]).filter(c => c[1] > Z_END + 24);
const antMat = mat(0xc8ccd4, { metalness: 0.6, roughness: 0.4 }), blinkMat = new THREE.MeshBasicMaterial({ color: 0xff3d4a });
function buildAntenna(x, z, side) {   // moon: comms antennas instead of trees
  const g = new THREE.Group();
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 4.2, 6), antMat); mast.position.y = 2.1; g.add(mast);
  const dish = new THREE.Mesh(new THREE.SphereGeometry(0.75, 14, 6, 0, TAU, 0, 1.1), antMat); dish.material.side = THREE.DoubleSide;
  dish.position.set(-side * 0.3, 3.6, 0); dish.rotation.z = side * 0.9; g.add(dish);
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 4), blinkMat); tip.position.y = 4.3; g.add(tip);
  g.traverse(o => { if (o.isMesh) o.castShadow = true; }); g.position.set(x, 0, z); scene.add(g);
  addBox(x, z, 0.4, 0.4);
}
function makeHoverCar(x, z, rot, { color, glow } = {}) {
  const g = new THREE.Group(), inner = new THREE.Group(); g.add(inner);
  const body = mat(color ?? pick([0x1d2233, 0x2a2140, 0x3a3f4f, 0xd8dde6, 0x16303a]), { roughness: 0.3, metalness: 0.7 });
  const glass = mat(0x061018, { roughness: 0.1, metalness: 0.8, emissive: 0x0a2230 });
  const gc = glow ?? pick([0x3fd0ff, 0xff5ad0, 0xffb347, 0x38ffc8]);
  const hull = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.42, 4.6), body); hull.position.y = 0.35;
  const nose = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.3, 1.1), body); nose.position.set(0, 0.3, 2.6); nose.rotation.x = 0.25;
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.45, 2.0), glass); canopy.position.set(0, 0.75, -0.2);
  const strip = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.05, 4.65), new THREE.MeshBasicMaterial({ color: gc })); strip.position.y = 0.18;
  const tail = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.08, 0.06), new THREE.MeshBasicMaterial({ color: 0xff2a55 })); tail.position.set(0, 0.45, -2.31);
  const head = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.06, 0.06), new THREE.MeshBasicMaterial({ color: 0xd8f8ff })); head.position.set(0, 0.38, 3.12);
  inner.add(hull, nose, canopy, strip, tail, head);
  inner.traverse(o => { if (o.isMesh && o.material !== strip.material) { o.castShadow = true; o.receiveShadow = true; } });
  g.position.set(x, 0, z); g.rotation.y = rot; scene.add(g);
  const under = addPool(gc, 6.5, x, z, 0.5);
  addBox(x, z, 1.9, 5, rot);
  lightSpots.push({ pos: new THREE.Vector3(x, 0.6, z), color: new THREE.Color(gc), intensity: 18, dist: 7 });
  hovers.push({ inner, under, t: rand(0, 10) });
  return g;
}
const crystalMat = new THREE.MeshStandardMaterial({ color: 0x0a2a3a, emissive: 0x3fd0ff, emissiveIntensity: 1.1, roughness: 0.2, metalness: 0.3, flatShading: true });
const scorchTex = canvasTex(128, 128, (g, w, h) => {
  const gr = g.createRadialGradient(64, 64, 6, 64, 64, 64); gr.addColorStop(0, 'rgba(10,6,16,0.95)'); gr.addColorStop(0.6, 'rgba(20,10,30,0.7)'); gr.addColorStop(1, 'rgba(20,10,30,0)');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 40; i++) { const a = rand(0, TAU), r = rand(10, 56); g.fillStyle = `rgba(63,208,255,${rand(0.2, 0.7)})`; g.fillRect(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, 2, 2); }
});
function buildCrater(x, z, s) {
  const sc = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: scorchTex, transparent: true, depthWrite: false, emissive: 0xffffff, emissiveMap: scorchTex, emissiveIntensity: 0.25, polygonOffset: true, polygonOffsetFactor: -1 }));
  sc.scale.set(11 * s, 1, 11 * s); sc.position.set(x, 0.065, z); sc.receiveShadow = true; scene.add(sc);
  const rock = mat(0x2a2630, { roughness: 0.9 });
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * TAU + rand(-0.1, 0.1), r = rand(2.6, 3.4) * s;
    const m = new THREE.Mesh(new THREE.DodecahedronGeometry(rand(0.4, 0.8) * s, 0), rock);
    m.position.set(x + Math.cos(a) * r, rand(0, 0.25), z + Math.sin(a) * r); m.rotation.set(rand(0, 3), rand(0, 3), 0); m.scale.y = rand(0.4, 0.8);
    m.castShadow = m.receiveShadow = true; scene.add(m);
  }
  const cl = new THREE.Group();
  for (let i = 0; i < 7; i++) {
    const c = new THREE.Mesh(new THREE.OctahedronGeometry(rand(0.35, 0.6) * s, 0), crystalMat);
    c.scale.y = rand(2.2, 3.6); c.position.set(rand(-0.7, 0.7) * s, c.scale.y * 0.35 * s, rand(-0.7, 0.7) * s);
    c.rotation.set(rand(-0.5, 0.5), rand(0, 3), rand(-0.5, 0.5)); c.castShadow = true; cl.add(c);
  }
  cl.position.set(x, 0, z); scene.add(cl);
  const glow = addGlow(0x3fd0ff, 6 * s, x, 1.6, z, 0.3);
  addPool(0x3fd0ff, 12 * s, x, z, 0.4);
  const spot = { pos: new THREE.Vector3(x, 2.5, z), color: new THREE.Color(0x5fe0ff), intensity: 70 * s, dist: 16, flicker: true };
  lightSpots.push(spot);
  addBox(x, z, 2.2 * s, 2.2 * s);
  crystals.push({ x, z, s, glow, cl, t: rand(0, 10) });
}
const trailTex = canvasTex(256, 32, (g, w, h) => {
  const gr = g.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.85, 'rgba(255,255,255,0.8)'); gr.addColorStop(1, 'rgba(255,255,255,1)');
  g.fillStyle = gr; g.fillRect(0, h * 0.3, w, h * 0.4);
});
function buildSkyTraffic() {
  for (let i = 0; i < 7; i++) {
    const g = new THREE.Group();
    const dir = i % 2 ? 1 : -1;
    const hull = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.35, 3.2), mat(pick([0x1d2233, 0x2a2140, 0x16303a]), { roughness: 0.3, metalness: 0.7 }));
    g.add(hull);
    const front = addGlow(0xd8f8ff, 1.6, 0, 0, 0, 0.9); scene.remove(front); front.position.set(0, 0, 1.7); g.add(front);
    const back = addGlow(dir > 0 ? 0xff5ad0 : 0xff2a55, 1.4, 0, 0, 0, 0.9); scene.remove(back); back.position.set(0, 0, -1.7); g.add(back);
    const trail = new THREE.Mesh(new THREE.PlaneGeometry(9, 0.5).rotateX(-Math.PI / 2).rotateY(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: trailTex, color: dir > 0 ? 0xff5ad0 : 0x3fd0ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.6 }));
    trail.position.z = -6.2; g.add(trail);
    g.rotation.y = dir > 0 ? 0 : Math.PI;
    scene.add(g);
    skyCars.push({ g, dir, x: dir > 0 ? rand(8.5, 11) : -rand(8.5, 11), y: rand(8.5, 10.5), z: rand(-60, 30), speed: rand(16, 30) });
  }
}
function spawnStreak(focus) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(14, 0.6).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: trailTex, color: pick([0xffb347, 0x9ff4ff, 0xffffff]), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 }));
  const a = rand(-0.6, 0.6) + (Math.random() < 0.5 ? 0 : Math.PI);
  m.rotation.y = -a;
  const sx = Math.cos(a), sz = Math.sin(a);
  m.position.set(focus.x - sx * 30, 22, focus.z - 8 + rand(-10, 6) - sz * 30);
  scene.add(m);
  streaks.push({ m, vx: sx * 60, vz: sz * 60, t: 0 });
}
// ambient stardust + additive sparks (kills, crystals)
const DN = 260;
const dGeo = new THREE.BufferGeometry(), dPos = new Float32Array(DN * 3), dCol = new Float32Array(DN * 3), dSeed = new Float32Array(DN);
for (let i = 0; i < DN; i++) {
  dPos[i * 3] = rand(-22, 22); dPos[i * 3 + 1] = rand(0.3, 9); dPos[i * 3 + 2] = rand(-30, 20); dSeed[i] = rand(0, 100);
  const c = Math.random() < 0.6 ? [0.25, 0.8, 1] : [1, 0.7, 0.3]; const k = rand(0.4, 1);
  dCol[i * 3] = c[0] * k; dCol[i * 3 + 1] = c[1] * k; dCol[i * 3 + 2] = c[2] * k;
}
dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3)); dGeo.setAttribute('color', new THREE.BufferAttribute(dCol, 3));
const dust = new THREE.Points(dGeo, new THREE.PointsMaterial({ size: 0.11, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
dust.frustumCulled = false; scene.add(dust);
const SN = 500;
const sGeo = new THREE.BufferGeometry(), sPos = new Float32Array(SN * 3), sCol = new Float32Array(SN * 3), sBase = new Float32Array(SN * 3), sVel = new Float32Array(SN * 3), sLife = new Float32Array(SN), sMax = new Float32Array(SN);
for (let i = 0; i < SN; i++) sPos[i * 3 + 1] = -50;
sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3)); sGeo.setAttribute('color', new THREE.BufferAttribute(sCol, 3));
const sparks = new THREE.Points(sGeo, new THREE.PointsMaterial({ size: 0.16, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
sparks.frustumCulled = false; scene.add(sparks);
let sI = 0;
function stardust(x, y, z, n, up = 2.5, spread = 2, col = null) {
  for (let k = 0; k < n; k++) {
    const i = sI++ % SN;
    sPos[i * 3] = x + rand(-0.3, 0.3); sPos[i * 3 + 1] = y + rand(-0.3, 0.3); sPos[i * 3 + 2] = z + rand(-0.3, 0.3);
    sVel[i * 3] = rand(-spread, spread); sVel[i * 3 + 1] = rand(0.5, up); sVel[i * 3 + 2] = rand(-spread, spread);
    const c = col || (Math.random() < 0.65 ? [0.3, 0.85, 1] : [1, 0.72, 0.3]);
    sBase[i * 3] = c[0]; sBase[i * 3 + 1] = c[1]; sBase[i * 3 + 2] = c[2];
    sLife[i] = sMax[i] = rand(0.6, 1.4);
  }
}
let streakT = 3;
function updateCosmic(dt, focus) {
  for (let i = 0; i < DN; i++) {
    let x = dPos[i * 3], y = dPos[i * 3 + 1], z = dPos[i * 3 + 2];
    y += dt * 0.25; x += Math.sin(G.t * 0.5 + dSeed[i]) * dt * 0.3;
    if (y > 9) y = 0.3;
    if (x - focus.x > 22) x -= 44; else if (x - focus.x < -22) x += 44;
    if (z - focus.z > 20) z -= 50; else if (z - focus.z < -30) z += 50;
    dPos[i * 3] = x; dPos[i * 3 + 1] = y; dPos[i * 3 + 2] = z;
  }
  dGeo.attributes.position.needsUpdate = true;
  for (let i = 0; i < SN; i++) {
    if (sLife[i] <= 0) continue;
    sLife[i] -= dt;
    sVel[i * 3] *= 0.97; sVel[i * 3 + 2] *= 0.97; sVel[i * 3 + 1] = sVel[i * 3 + 1] * 0.98 + dt * 0.4;
    sPos[i * 3] += sVel[i * 3] * dt; sPos[i * 3 + 1] += sVel[i * 3 + 1] * dt; sPos[i * 3 + 2] += sVel[i * 3 + 2] * dt;
    const k = Math.max(0, sLife[i] / sMax[i]) * (0.7 + 0.3 * Math.sin(G.t * 20 + i));
    sCol[i * 3] = sBase[i * 3] * k; sCol[i * 3 + 1] = sBase[i * 3 + 1] * k; sCol[i * 3 + 2] = sBase[i * 3 + 2] * k;
    if (sLife[i] <= 0) sPos[i * 3 + 1] = -50;
  }
  sGeo.attributes.position.needsUpdate = true; sGeo.attributes.color.needsUpdate = true;
  for (const h of hovers) { h.t += dt; h.inner.position.y = 0.55 + Math.sin(h.t * 1.6) * 0.08; h.inner.rotation.z = Math.sin(h.t * 0.9) * 0.03; h.under.material.opacity = 0.42 + Math.sin(h.t * 1.6) * 0.08; }
  for (const c of skyCars) {
    c.z += c.dir * -c.speed * dt;
    if (c.dir > 0 && c.z < focus.z - 70) c.z = focus.z + 40; if (c.dir < 0 && c.z > focus.z + 40) c.z = focus.z - 70;
    c.g.position.set(c.x, c.y, c.z); c.g.rotation.y = c.dir > 0 ? Math.PI : 0;
  }
  for (const c of crystals) {
    c.t += dt; c.glow.material.opacity = 0.26 + Math.sin(c.t * 2.2) * 0.08;
    if (Math.random() < dt * 6 && Math.abs(c.z - focus.z) < 40) stardust(c.x + rand(-1, 1), 0.5, c.z + rand(-1, 1), 1, 1.6, 0.4);
  }
  for (const hs of holoSigns) {
    hs.t += dt;
    let o = 0.92 + Math.sin(hs.t * 3) * 0.05;
    if (hs.glitch && Math.sin(hs.t * 0.7) > 0.93) o = Math.random() < 0.5 ? 0.15 : 1;
    hs.sign.material.opacity = o; hs.sg.material.opacity = 0.3 * o;
  }
  streakT -= dt; if (streakT <= 0) { streakT = rand(3, 7); spawnStreak(focus); }
  for (let i = streaks.length - 1; i >= 0; i--) {
    const s = streaks[i]; s.t += dt;
    s.m.position.x += s.vx * dt; s.m.position.z += s.vz * dt;
    s.m.material.opacity = Math.min(1, s.t * 4) * Math.max(0, 1 - s.t);
    if (s.t > 1) { scene.remove(s.m); s.m.material.dispose(); streaks.splice(i, 1); }
  }
}

// ---------------------------------------------------------------- dynamic light pool
const POOL = 9;
const pool = [];
for (let i = 0; i < POOL; i++) { const l = new THREE.PointLight(0xffffff, 0, 10, 2); scene.add(l); pool.push(l); }
function updateLights(focus, t) {
  const sorted = lightSpots.map(s => [s, (s.pos.x - focus.x) ** 2 + (s.pos.z - focus.z) ** 2]).sort((a, b) => a[1] - b[1]);
  for (let i = 0; i < POOL; i++) {
    const l = pool[i], e = sorted[i];
    if (!e) { l.intensity = 0; continue; }
    const s = e[0];
    l.position.copy(s.pos); l.color.copy(s.color); l.distance = s.dist;
    let k = s.intensity;
    if (s.flicker) k *= 0.75 + Math.sin(t * 13 + s.pos.x) * 0.12 + Math.sin(t * 31 + s.pos.z) * 0.1;
    if (s.off) k = 0;
    if (G.blackout > 0 && (s.lamp || s.sign)) k *= 0.03;
    l.intensity = k;
  }
}

// ---------------------------------------------------------------- characters
const HG = {
  leg: new THREE.BoxGeometry(0.18, 0.82, 0.2).translate(0, -0.41, 0),
  torso: new THREE.BoxGeometry(0.5, 0.68, 0.28).translate(0, 0.34, 0),
  arm: new THREE.BoxGeometry(0.13, 0.64, 0.14).translate(0, -0.32, 0),
  head: new THREE.BoxGeometry(0.26, 0.3, 0.27).translate(0, 0.15, 0),
};
function makeHumanoid({ skin, shirt, pants, scale = 1 }) {
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const mSkin = mat(skin), mShirt = mat(shirt), mPants = mat(pants);
  const hips = new THREE.Group(); hips.position.y = 0.84; body.add(hips);
  const legL = new THREE.Mesh(HG.leg, mPants), legR = new THREE.Mesh(HG.leg, mPants);
  legL.position.x = -0.13; legR.position.x = 0.13; hips.add(legL, legR);
  const torso = new THREE.Group(); hips.add(torso);
  torso.add(new THREE.Mesh(HG.torso, mShirt));
  const armL = new THREE.Mesh(HG.arm, mShirt), armR = new THREE.Mesh(HG.arm, mShirt);
  armL.position.set(-0.33, 0.62, 0); armR.position.set(0.33, 0.62, 0); torso.add(armL, armR);
  const hand = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.12), mSkin);
  hand.position.y = -0.66; armL.add(hand); const hand2 = hand.clone(); armR.add(hand2);
  const head = new THREE.Mesh(HG.head, mSkin); head.position.y = 0.7; torso.add(head);
  root.traverse(o => { if (o.isMesh) o.castShadow = true; });
  root.scale.setScalar(scale);
  return { root, body, hips, torso, legL, legR, armL, armR, head, mats: [mSkin, mShirt, mPants] };
}
function disposeHumanoid(h) { scene.remove(h.root); h.mats.forEach(m => m.dispose()); }

// player
const P = {};
const pm = makeHumanoid({ skin: 0xc89f7d, shirt: LOOK.shirt, pants: LOOK.pants });
if (JACKET.glow) { pm.mats[1].emissive.setHex(JACKET.glow); pm.mats[1].emissiveIntensity = 0.35; pm.mats[1].metalness = 0.5; pm.mats[1].roughness = 0.45; }
const gun = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 0.55), mat(0x15161a, { metalness: 0.7, roughness: 0.4 }));
gun.position.set(0.1, 0.6, 0.62); pm.torso.add(gun);
const gunStrip = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.03, 0.4), new THREE.MeshBasicMaterial({ color: 0x3fd0ff })); gunStrip.position.set(0.1, 0.68, 0.6); pm.torso.add(gunStrip);
const hair = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.1, 0.31), mat(LOOK.hair)); hair.position.y = 0.3; pm.head.add(hair);
const streakHair = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.11, 0.32), mat(LOOK.streak, { emissive: LOOK.streak, emissiveIntensity: 0.35 })); streakHair.position.set(0.09, 0.31, 0); pm.head.add(streakHair);
const emblem = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.38), new THREE.MeshBasicMaterial({ map: emblemTex, transparent: true }));
emblem.position.set(0, 0.42, -0.146); emblem.rotation.y = Math.PI; pm.torso.add(emblem);
const goldMat = new THREE.MeshStandardMaterial({ color: 0xffb347, emissive: 0xff9a2a, emissiveIntensity: 0.8, metalness: 0.8, roughness: 0.3 });
for (const sx of [-1, 1]) { const sh = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.04, 0.2), goldMat); sh.position.set(sx * 0.33, 0.69, 0); pm.torso.add(sh); }
const marker = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), new THREE.MeshBasicMaterial({ color: LOOK.accent, fog: false }));
marker.scale.y = 1.5; marker.position.y = 2.5; pm.root.add(marker);
scene.add(pm.root);
const flashlight = new THREE.SpotLight(0xe8f6ff, 160, 24, 0.5, 0.55, 1.6);
flashlight.position.set(0, 1.5, 0.2); pm.root.add(flashlight);
flashlight.target.position.set(0, 0, 9); pm.root.add(flashlight.target);
const muzzleLight = new THREE.PointLight(0x7fe0ff, 0, 9, 2); scene.add(muzzleLight);
const muzzleFlash = addGlow(0x9ff4ff, 1.4, 0, -10, 0, 1);

// ---------------------------------------------------------------- zombies
const ZSKIN = [0x7d8a6a, 0x8c8f7a, 0x6f7d6b, 0x9a8f80, 0x7a7f86], ZSHIRT = [0x3b4a5a, 0x5a3b3b, 0x4a4a3a, 0x2f3a2f, 0x6b5a4a, 0x8a8a8a, 0x6a2f3a], ZPANTS = [0x2a2f3a, 0x3a3328, 0x1f2328, 0x3a3a40];
const zombies = [], corpses = [];
const ZTYPES = {
  boss:    STATION ? { skin: 0x4a2a5a, shirt: 0x14081e, hp: 3900, speed: 1.5, dmg: 38, r: 1.15 } : MOON ? { skin: 0x9ac8f0, shirt: 0x1a1a3a, hp: 3700, speed: 1.65, dmg: 36, r: 1.1 } : { skin: 0x3a3050, shirt: 0x140a26, hp: 3200, speed: 1.55, dmg: 34, r: 1.1 },
  spitter: { skin: 0x6f9a7a, shirt: 0x24403a, hp: 70, speed: 1.6, dmg: 8, r: 0.38 },
  bomber:  { skin: 0x9a7f9a, shirt: 0x5a2a4a, hp: 60, speed: 1.5, dmg: 0, r: 0.5 },
  rift:    { skin: 0x5a4a7a, shirt: 0x1a1030, hp: 90, speed: 1.7, dmg: 14, r: 0.38 },
  drone:   { skin: 0x888c96, shirt: 0x2a2d36, hp: 55, speed: 2.6, dmg: 0, r: 0.42 },   // station: broken security drones
};
function spawnZombie(x, z, type = 'walker', chase = true) {
  const brute = type === 'brute', runner = type === 'runner', zt = ZTYPES[type];
  const SK = STATION ? HIVE_SKIN : ALIEN_SKIN, SU = STATION ? HIVE_SUIT : ALIEN_SUIT;
  const h = SPACE ? makeHumanoid({ skin: type === 'boss' || type === 'drone' ? zt.skin : pick(SK), shirt: type === 'boss' || type === 'drone' ? zt.shirt : runner ? 0x5a1a4a : pick(SU), pants: pick(SU), scale: type === 'boss' ? 2.6 : brute ? 1.4 : rand(0.85, 1.0) })
    : makeHumanoid({ skin: zt ? zt.skin : pick(ZSKIN), shirt: zt ? zt.shirt : runner ? 0x7a1a20 : pick(ZSHIRT), pants: pick(ZPANTS), scale: type === 'boss' ? 2.6 : brute ? 1.35 : rand(0.92, 1.05) });
  h.root.position.set(x, 0, z); scene.add(h.root);
  if (type === 'drone') addDroneBody(h); else addHollowDetails(h, type);
  const zb = {
    h, x, z, type, r: zt ? zt.r : brute ? 0.55 : 0.38,
    hp: (zt ? zt.hp : brute ? 420 : runner ? 70 : 100) * threat(),
    speed: zt ? zt.speed * rand(0.9, 1.1) : brute ? 1.45 : runner ? rand(3.8, 4.5) : rand(1.3, 2.3),
    dmg: (zt ? zt.dmg : brute ? 32 : runner ? 10 : 14) * (1 + (threat() - 1) * 0.5), atkRate: brute ? 1.3 : 0.9,
    slamCd: 4, volleyCd: 3, slamT: 0,
    shootT: rand(1, 2.5), blinkT: rand(2, 4), fuse: 0,
    state: chase ? 'chase' : 'idle', aggro: rand(12, 17),
    ph: rand(0, TAU), atkT: 0.5, flash: 0, wanderA: rand(0, TAU), wanderT: 0,
    stuckT: 0, side: 1, sideT: 0, attacking: false, groanT: rand(2, 8), face: rand(0, TAU),
  };
  zb.maxHp = zb.hp;
  zombies.push(zb); return zb;
}
const eyeGeo = new THREE.BoxGeometry(0.06, 0.035, 0.02), crackGeo = new THREE.BoxGeometry(0.04, 0.3, 0.02);
const hollowGlow = new THREE.MeshBasicMaterial({ color: 0x5fe8ff }), streakGlow = new THREE.MeshBasicMaterial({ color: 0xff5ad0 });
const spitGlow = new THREE.MeshBasicMaterial({ color: 0x7dffb0 }), riftGlow = new THREE.MeshBasicMaterial({ color: 0xc46bff });
const sacMat = new THREE.MeshStandardMaterial({ color: 0x1a4030, emissive: 0x3dff9a, emissiveIntensity: 1.3, roughness: 0.3 });
const pustMat = new THREE.MeshStandardMaterial({ color: 0x401030, emissive: 0xff5ad0, emissiveIntensity: 1.5, roughness: 0.3 });
// level 2: aliens instead of Hollows. Big domed heads, huge dark eyes with a glow, antennae, slim suits.
const ALIEN_SKIN = [0x8ee89a, 0x7ad8c8, 0xb89ae8, 0x9ac8f0, 0xa8e070], ALIEN_SUIT = [0x24304a, 0x34244a, 0x1f3a3a, 0x2a2a3a];
const alienEyeGeo = new THREE.SphereGeometry(0.075, 10, 8), alienEyeMat = new THREE.MeshStandardMaterial({ color: 0x05060a, roughness: 0.1, metalness: 0.6 });
const antGeo = new THREE.CylinderGeometry(0.012, 0.016, 0.3, 5), antTipGeo = new THREE.SphereGeometry(0.04, 8, 6);
// level 3: hive aliens. Dark chitin, orange eyes, a spiked carapace on the back.
const HIVE_SKIN = [0x5a3a6a, 0x3a5a4a, 0x6a4a3a, 0x4a3a5e, 0x5e5a3a], HIVE_SUIT = [0x14121a, 0x1a1420, 0x10161a, 0x1c1418];
const hiveGlow = new THREE.MeshBasicMaterial({ color: 0xff8a2a }), chitinMat = new THREE.MeshStandardMaterial({ color: 0x1a1222, roughness: 0.3, metalness: 0.4 });
const spikeGeo = new THREE.ConeGeometry(0.05, 0.22, 5);
function addAlienDetails(h, type) {
  const glow = type === 'runner' ? streakGlow : type === 'spitter' ? spitGlow : type === 'rift' || type === 'boss' ? riftGlow : type === 'bomber' ? streakGlow : STATION ? hiveGlow : hollowGlow;
  h.head.scale.set(1.3, 1.55, 1.2);
  for (const sx of [-1, 1]) {
    const e = new THREE.Mesh(alienEyeGeo, alienEyeMat); e.scale.set(1.25, 0.75, 0.5); e.position.set(sx * 0.068, 0.15, 0.13); e.rotation.z = sx * 0.45; h.head.add(e);
    const p = new THREE.Mesh(new THREE.SphereGeometry(0.02, 6, 4), glow); p.position.set(sx * 0.072, 0.155, 0.17); h.head.add(p);
    const a = new THREE.Mesh(antGeo, h.mats[0]); a.position.set(sx * 0.07, 0.38, 0); a.rotation.z = -sx * 0.4; h.head.add(a);
    const t = new THREE.Mesh(antTipGeo, glow); t.position.set(sx * 0.13, 0.52, 0); h.head.add(t);
  }
  h.torso.children[0].scale.set(0.8, 1, 0.85);   // slimmer body
  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.05, 0.26), glow); belt.position.y = 0.06; h.torso.add(belt);
  if (type === 'spitter') { const sac = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), sacMat); sac.position.set(0, 0.5, -0.15); h.torso.add(sac); }
  if (type === 'bomber') { h.torso.children[0].scale.set(1.5, 1.05, 1.7); for (let i = 0; i < 5; i++) { const pu = new THREE.Mesh(new THREE.SphereGeometry(rand(0.07, 0.12), 8, 6), pustMat); const a = rand(0, TAU); pu.position.set(Math.cos(a) * 0.35, rand(0.15, 0.6), Math.sin(a) * 0.24); h.torso.add(pu); } }
  if (type === 'brute') { for (const sx of [-1, 1]) { const pad = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.3), h.mats[1]); pad.position.set(sx * 0.34, 0.68, 0); h.torso.add(pad); } }
  if (STATION) {   // hive carapace: a row of back spikes
    for (let i = 0; i < 4; i++) { const sp = new THREE.Mesh(spikeGeo, chitinMat); sp.position.set(0, 0.62 - i * 0.14, -0.16); sp.rotation.x = -1.1; h.torso.add(sp); }
  }
  if (type === 'boss' && STATION) {   // the Hive Queen: a big glowing egg sac behind her, a crown of spikes, an orange core
    const sac = new THREE.Mesh(new THREE.SphereGeometry(0.34, 16, 12), new THREE.MeshStandardMaterial({ color: 0x2a1030, emissive: 0xff6a1a, emissiveIntensity: 0.7, roughness: 0.3 }));
    sac.scale.set(1, 0.85, 1.7); sac.position.set(0, 0.05, -0.55); h.torso.add(sac);
    for (let i = 0; i < 7; i++) { const sp = new THREE.Mesh(spikeGeo, chitinMat); const a = (i - 3) * 0.42; sp.position.set(Math.sin(a) * 0.17, 0.38 + Math.cos(a) * 0.05, -0.02); sp.rotation.z = -a; sp.scale.setScalar(1.3); h.head.add(sp); }
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), new THREE.MeshStandardMaterial({ color: 0x3a1000, emissive: BOSS_COL, emissiveIntensity: 2.4 }));
    core.position.set(0, 0.4, 0.15); h.torso.add(core);
  } else if (type === 'boss') {   // the Moon Warden: a crest of fins and a glowing chest core
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), new THREE.MeshStandardMaterial({ color: 0x10203a, emissive: BOSS_COL, emissiveIntensity: 2.4 }));
    core.position.set(0, 0.4, 0.15); h.torso.add(core);
    for (let i = 0; i < 5; i++) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.18 + (2 - Math.abs(i - 2)) * 0.05, 0.12), h.mats[1]); f.position.set((i - 2) * 0.06, 0.36, -0.04); h.head.add(f); }
  }
}
// broken security drone: hidden humanoid body, a hovering disc with a red eye and two thrusters
const droneHullMat = new THREE.MeshStandardMaterial({ color: 0x8a909c, metalness: 0.7, roughness: 0.35 }), droneEyeMat = new THREE.MeshBasicMaterial({ color: 0xff3d3d });
function addDroneBody(h) {
  h.body.visible = false;
  const d = new THREE.Group(); d.position.y = 1.5; h.root.add(d); h.drone = d;
  const hull = new THREE.Mesh(new THREE.SphereGeometry(0.36, 16, 10), h.mats[0]); hull.scale.y = 0.55; d.add(hull);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.05, 6, 24), droneHullMat); rim.rotation.x = Math.PI / 2; d.add(rim);
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), droneEyeMat); eye.position.set(0, 0, 0.32); d.add(eye); h.droneEye = eye;
  for (const sx of [-1, 1]) { const th = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 0.2, 8), droneHullMat); th.position.set(sx * 0.42, -0.08, -0.05); d.add(th); }
  const gl = addGlow(0xff3d3d, 1.2, 0, 0, 0.3, 0.7); scene.remove(gl); d.add(gl); h.droneGlow = gl;
  d.traverse(o => { if (o.isMesh) o.castShadow = true; });
}
function addHollowDetails(h, type) {
  if (SPACE) return addAlienDetails(h, type);
  const m = type === 'runner' ? streakGlow : type === 'spitter' ? spitGlow : type === 'rift' ? riftGlow : type === 'bomber' ? streakGlow : hollowGlow;
  for (const sx of [-1, 1]) { const e = new THREE.Mesh(eyeGeo, m); e.position.set(sx * 0.065, 0.17, 0.14); h.head.add(e); }
  const torso = h.torso.children[0];
  for (let i = 0; i < 3; i++) {
    const c = new THREE.Mesh(crackGeo, m); const back = Math.random() < 0.5;
    c.position.set(rand(-0.18, 0.18), rand(0.2, 0.5), back ? -0.145 : 0.145); c.rotation.z = rand(-0.8, 0.8); c.scale.y = rand(0.5, 1.2); torso.add(c);
  }
  if (type === 'spitter') {
    for (let i = 0; i < 3; i++) { const sac = new THREE.Mesh(new THREE.SphereGeometry(rand(0.1, 0.16), 10, 8), sacMat); sac.position.set(rand(-0.15, 0.15), rand(0.45, 0.7), -0.17); h.torso.add(sac); }
    const throat = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), sacMat); throat.position.set(0, 0.02, 0.1); h.head.add(throat);
  }
  if (type === 'bomber') {
    h.torso.children[0].scale.set(1.6, 1.05, 1.9);
    for (let i = 0; i < 7; i++) { const pu = new THREE.Mesh(new THREE.SphereGeometry(rand(0.07, 0.13), 8, 6), pustMat); const a = rand(0, TAU); pu.position.set(Math.cos(a) * 0.4, rand(0.15, 0.6), Math.sin(a) * 0.27); h.torso.add(pu); }
  }
  if (type === 'rift') {
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.025, 6, 20), riftGlow); halo.position.y = 0.42; halo.rotation.x = Math.PI / 2; h.head.add(halo);
  }
  if (type === 'boss') {
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), new THREE.MeshStandardMaterial({ color: 0x401020, emissive: BOSS_COL, emissiveIntensity: 2.2, flatShading: true }));
    core.position.set(0, 0.4, 0.16); core.scale.y = 1.4; h.torso.add(core);
    for (let i = 0; i < 5; i++) { const sp = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.22, 5), crystalMat); const a = (i - 2) * 0.5; sp.position.set(Math.sin(a) * 0.16, 0.36 + Math.cos(a) * 0.06, 0); sp.rotation.z = -a; h.head.add(sp); }
  }
  if (type === 'brute' || type === 'boss') {
    for (let i = 0; i < 5; i++) {
      const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.1, 0), crystalMat); c.scale.y = rand(2, 3.5);
      c.position.set(rand(-0.2, 0.2), rand(0.35, 0.75), -0.2); c.rotation.x = -0.6; h.torso.add(c);
    }
  }
}
function alive() { return zombies.length; }
function removeZombie(zb) { const i = zombies.indexOf(zb); if (i >= 0) zombies.splice(i, 1); }

// ---------------------------------------------------------------- pickups
const pickups = [];
const gearMat = mat(0x9fb6c8, { metalness: 0.8, roughness: 0.3, emissive: 0x2aa8ff, emissiveIntensity: 0.7 });
function gearMesh() {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.1, 8, 20), gearMat));
  for (let i = 0; i < 8; i++) { const a = i / 8 * TAU, t = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.16, 0.14), gearMat); t.position.set(Math.cos(a) * 0.42, Math.sin(a) * 0.42, 0); t.rotation.z = a; g.add(t); }
  return g;
}
const beamGeo = new THREE.CylinderGeometry(0.45, 0.45, 9, 16, 1, true);
function addPickup(type, x, z, extra = {}) {
  let mesh, glowCol;
  const g = new THREE.Group();
  if (type === 'gear') { mesh = gearMesh(); glowCol = 0x3fd0ff; }
  else if (type === 'weapon') {
    mesh = new THREE.Group();
    const crate = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.5, 0.6), mat(0x3a4a2a, { emissive: 0x223311 }));
    const strip = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.08, 0.62), new THREE.MeshBasicMaterial({ color: 0xffd23f }));
    mesh.add(crate, strip); glowCol = 0xffd23f;
  } else if (type === 'ammo') { mesh = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.28, 0.3), mat(0x9a8a2a, { emissive: 0x443a00 })); glowCol = 0xffd23f; }
  else if (type === 'supply') {
    mesh = new THREE.Group();
    const crate = new THREE.Mesh(new THREE.BoxGeometry(1, 0.7, 1), mat(0x2a3a4a, { metalness: 0.6, roughness: 0.4, emissive: 0x0a2030 }));
    const band = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.1, 1.02), new THREE.MeshBasicMaterial({ color: 0x3fd0ff }));
    mesh.add(crate, band); glowCol = 0x3fd0ff;
  }
  else if (type === 'nade') { mesh = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 8), mat(0x1a0d2a, { emissive: 0xb36bff, emissiveIntensity: 1.2 })); const r = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.03, 6, 20), new THREE.MeshBasicMaterial({ color: 0xc46bff })); r.rotation.x = 1.2; mesh.add(r); glowCol = 0xb36bff; }
  else { mesh = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.3, 0.32), mat(0xeeeeee, { emissive: 0x330000 })); const c = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.08, 0.08), new THREE.MeshBasicMaterial({ color: 0xff2020 })); mesh.add(c); glowCol = 0xff4040; }
  mesh.position.y = type === 'weapon' || type === 'supply' ? 0.4 : 0.9; g.add(mesh);
  const ring = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), poolMat(glowCol)); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.06; ring.scale.setScalar(type === 'gear' ? 3.5 : 1.8); ring.material.opacity = 0.5; g.add(ring);
  let beam = null;
  if (type === 'gear' || type === 'weapon' || type === 'supply') {
    beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: glowCol, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false }));
    beam.position.y = 4.5; g.add(beam);
  }
  g.position.set(x, 0, z); scene.add(g);
  const p = { type, x, z, g, mesh, taken: false, ...extra };
  if (type === 'gear') { p.spot = { pos: new THREE.Vector3(x, 2, z), color: new THREE.Color(glowCol), intensity: 35, dist: 9 }; lightSpots.push(p.spot); }
  pickups.push(p); return p;
}
function setTaken(p, v) { p.taken = v; p.g.visible = !v; if (p.spot) p.spot.off = v; }

// evac
const evac = { ship: null, flame: null, engine: null, ring: null, flare: null, spot: null };
function buildShip(pos = SHIP, keep = true) {   // keep = the launch ship of the finale (else: decor)
  const pad = new THREE.Group(); pad.position.set(pos.x, 0, pos.z); scene.add(pad);
  const deck = new THREE.Mesh(new THREE.CylinderGeometry(3.3, 3.5, 0.22, 40), mat(0x1a1d2a, { metalness: 0.6, roughness: 0.4 }));
  deck.position.y = 0.11; deck.receiveShadow = true; pad.add(deck);
  const gold = new THREE.MeshBasicMaterial({ color: 0xffb347 });
  for (const [r, w] of [[3.05, 0.07], [1.9, 0.04]]) { const ring = new THREE.Mesh(new THREE.TorusGeometry(r, w, 6, 64), gold); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.24; pad.add(ring); }
  for (let i = 0; i < 8; i++) { const a = i / 8 * TAU, l = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshBasicMaterial({ color: 0x9ff4ff })); l.position.set(Math.sin(a) * 3.05, 0.32, Math.cos(a) * 3.05); pad.add(l); }
  addBox(pos.x, pos.z, 2.6, 2.6);
  // the ship: white hull, cyan nose, the EazyD gold ring around its middle
  const sh = new THREE.Group(); sh.position.y = 0.22; pad.add(sh); if (keep) evac.ship = sh;
  const hull = mat(0xdfe6f2, { metalness: 0.5, roughness: 0.35 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.15, 4.2, 20), hull); body.position.y = 3.0; sh.add(body);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.85, 2.0, 20), mat(0x2bb5d8, { emissive: 0x0a4a60, emissiveIntensity: 1, metalness: 0.4, roughness: 0.3 })); nose.position.y = 6.1; sh.add(nose);
  const band = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.12, 10, 48), mat(0xffb347, { emissive: 0xffb347, emissiveIntensity: 0.8 })); band.position.y = 3.7; band.rotation.x = Math.PI / 2 - 0.28; sh.add(band);
  for (let i = 0; i < 3; i++) {
    const a = i / 3 * TAU + 0.5;
    const w = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), new THREE.MeshBasicMaterial({ color: 0x9ff4ff })); w.position.set(Math.sin(a) * 0.86, 4.5, Math.cos(a) * 0.86); sh.add(w);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.7, 1.2), mat(0x2a1460, { emissive: 0x5a2ad0, emissiveIntensity: 0.5 }));
    fin.position.set(Math.sin(a + 1) * 1.2, 1.5, Math.cos(a + 1) * 1.2); fin.rotation.y = a + 1; sh.add(fin);
  }
  const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.85, 0.6, 16), mat(0x2a2d38, { metalness: 0.7, roughness: 0.4 })); bell.position.y = 0.6; sh.add(bell);
  sh.traverse(o => { if (o.isMesh) o.castShadow = true; });
  if (!keep) return;
  evac.flame = new THREE.Mesh(new THREE.ConeGeometry(0.7, 2.6, 16, 1, true), new THREE.MeshBasicMaterial({ color: 0xffc070, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
  evac.flame.rotation.x = Math.PI; evac.flame.position.y = -0.9; evac.flame.visible = false; sh.add(evac.flame);
  evac.engine = addGlow(0xffb347, 3, pos.x, 0.5, pos.z, 0);
}
function resetShip() {
  if (!evac.ship) return;
  evac.ship.position.y = 0.22; evac.flame.visible = false; evac.engine.material.opacity = 0; evac.engine.position.y = 0.5; evac.engine.scale.setScalar(3);
  pm.root.visible = true;
}
function readyLaunch() {
  G.launch = { phase: 'ready', t: 0 };
  popup('BOARD THE STARSHIP', '#38ffc8'); Sfx.level();
}
function updateLaunch(dt) {
  const L = G.launch; if (!L || !evac.ship) return;
  L.t += dt;
  if (L.phase === 'ready') {
    evac.engine.material.opacity = 0.35 + Math.sin(G.t * 6) * 0.2;
    if (Math.hypot(P.x - SHIP.x, P.z - SHIP.z) < 4.2) {
      L.phase = 'lift'; L.t = 0; P.invT = 99; P.dashT = 0; pm.root.visible = false;
      popup('LIFT OFF', '#ffb347'); Sfx.roar(); G.shake = 0.5; buzz(150);
      shockwave(14, 9999); stardust(SHIP.x, 1, SHIP.z, 80, 3, 3);
    }
    return;
  }
  const y = 0.22 + Math.max(0, L.t - 0.7) ** 2 * 3.4;
  evac.ship.position.y = y;
  evac.flame.visible = true; evac.flame.scale.set(1, 1 + Math.random() * 0.4 + Math.min(L.t, 2), 1);
  evac.engine.material.opacity = 1; evac.engine.position.y = y + 0.3; evac.engine.scale.setScalar(4 + L.t * 2.5);
  G.shake = Math.max(G.shake, L.t < 0.7 ? 0.3 : 0.12);
  if (Math.random() < dt * 40) stardust(SHIP.x + rand(-0.8, 0.8), y + 0.2, SHIP.z + rand(-0.8, 0.8), 3, 1, 3);
  P.x = SHIP.x; P.z = SHIP.z + 2;
  if (L.t > 3.4 && G.winT <= 0) G.winT = 0.05;
}
function buildEvac() {
  buildShip();
  evac.ring = addPool(0x3dff8a, 8, EVAC.x, EVAC.z, 0.0);
  evac.flare = addGlow(0x3dff8a, 2.5, EVAC.x - 1.5, 0.4, EVAC.z + 1, 0);
  evac.spot = { pos: new THREE.Vector3(EVAC.x, 2, EVAC.z), color: new THREE.Color(0x3dff8a), intensity: 80, dist: 16, off: true, flicker: true };
  lightSpots.push(evac.spot);
}

// ---------------------------------------------------------------- moon beacons: stand in the ring to power one up
const beacons = [], BEACON_R = 3.4, BEACON_TIME = 11;
const beaconFillGeo = new THREE.CircleGeometry(BEACON_R, 48).rotateX(-Math.PI / 2), beaconRingGeo = new THREE.RingGeometry(BEACON_R - 0.18, BEACON_R, 64).rotateX(-Math.PI / 2);
function buildBeacon(x, z) {
  const g = new THREE.Group(); g.position.set(x, 0, z); scene.add(g);
  const metal = mat(0x8a8f99, { metalness: 0.7, roughness: 0.35 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.9, 0.5, 12), metal); base.position.y = 0.25; g.add(base);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, STATION ? 1.6 : 3, 8), metal); mast.position.y = STATION ? 1.1 : 2; g.add(mast);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.36, 16, 10), new THREE.MeshStandardMaterial({ color: 0x0a2a3a, emissive: 0x3fd0ff, emissiveIntensity: 0.25 }));
  head.position.y = STATION ? 2.1 : 3.8; g.add(head);
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.7, 0.04, 6, 32), new THREE.MeshBasicMaterial({ color: 0x3fd0ff, transparent: true, opacity: 0.4 })); halo.position.y = STATION ? 2.1 : 3.8; halo.rotation.x = Math.PI / 2; g.add(halo);
  base.castShadow = mast.castShadow = head.castShadow = true;
  const ring = new THREE.Mesh(beaconRingGeo, new THREE.MeshBasicMaterial({ color: 0x3fd0ff, transparent: true, opacity: 0.7, depthWrite: false })); ring.position.y = 0.08; g.add(ring);
  const fill = new THREE.Mesh(beaconFillGeo, new THREE.MeshBasicMaterial({ color: 0x3fd0ff, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false })); fill.position.y = 0.07; fill.scale.setScalar(0.01); g.add(fill);
  const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: 0x3dff8a, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false }));
  beam.scale.set(0.8, 6, 0.8); beam.position.y = 27; beam.visible = false; g.add(beam);
  const spot = { pos: new THREE.Vector3(x, 3, z), color: new THREE.Color(0x3fd0ff), intensity: 40, dist: 10 }; lightSpots.push(spot);
  addBox(x, z, 1.4, 1.4);
  beacons.push({ x, z, g, head, halo, ring, fill, beam, spot, prog: 0, done: false, waveT: 0 });
}
function setBeacon(b, done) {
  b.done = done; b.prog = done ? 1 : 0; b.beam.visible = done;
  const c = done ? 0x3dff8a : 0x3fd0ff;
  b.ring.material.color.setHex(c); b.fill.material.color.setHex(c); b.halo.material.color.setHex(c); b.head.material.emissive.setHex(c); b.spot.color.setHex(c);
  b.fill.scale.setScalar(done ? 1 : 0.01); b.head.material.emissiveIntensity = done ? 2 : 0.25;
}
function updateBeacons(dt) {
  G.beaconIn = null;
  for (const b of beacons) {
    b.halo.rotation.z += dt * (b.done ? 2 : 0.6 + b.prog * 4); b.head.rotation.y += dt * (b.done ? 2.5 : 0.5);
    if (b.done) { b.beam.material.opacity = 0.16 + Math.sin(G.t * 3 + b.x) * 0.05; continue; }
    const inside = !P.dead && G.state === 'play' && Math.hypot(P.x - b.x, P.z - b.z) < BEACON_R;
    if (inside) {
      G.beaconIn = b;
      b.prog = Math.min(1, b.prog + dt / BEACON_TIME);
      b.waveT -= dt;
      if (b.waveT <= 0) { b.waveT = 3.2; spawnGroup(2 + G.gears, 0.5); }   // the hum draws the Hollows in
      if (Math.random() < dt * 8) stardust(b.x + rand(-1, 1), 0.3, b.z + rand(-1, 1), 2, 3, 0.5);
    } else b.prog = Math.max(0, b.prog - dt / 30);
    b.fill.scale.setScalar(Math.max(0.01, b.prog));
    b.head.material.emissiveIntensity = 0.25 + b.prog * 1.6;
    b.ring.material.opacity = inside ? 0.6 + Math.sin(G.t * 10) * 0.3 : 0.7;
    if (b.prog >= 1) completeBeacon(b);
  }
}
function completeBeacon(b) {
  setBeacon(b, true); G.gears++; Sfx.level(); G.shake = 0.3;
  ringFx(b.x, b.z, BEACON_R * 1.6, 0x3dff8a); stardust(b.x, 3.8, b.z, 40, 4, 2, [0.3, 1, 0.6]);
  if (pk('bandit')) { G.time += 30 * pk('bandit'); popText('+30s', P.x, P.z, '#c46bff'); }
  if (STATION) { const al = AIRLOCKS[beacons.indexOf(b)]; if (al) al.cd = 1.5; }
  if (G.gears >= GOAL) { popup(STATION ? 'ALL AIRLOCKS HACKED · START THE REACTOR' : 'ALL BEACONS ONLINE · REACH THE LAUNCH PAD', '#3dff8a'); updateEvac(); }
  else popup(STATION ? `AIRLOCK ${G.gears}/${GOAL} HACKED · CHECKPOINT` : `BEACON ${G.gears}/${GOAL} ONLINE · CHECKPOINT`, '#3dff8a');
  spawnGroup(3 + G.gears, 0.6);
  saveCheckpoint();
}

// ---------------------------------------------------------------- effects
const decals = [];
const decalGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const decalMats = bloodTexs.map(t => new THREE.MeshStandardMaterial({ map: t, transparent: true, depthWrite: false, roughness: 0.25, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -2 }));
let decalN = 0;
function addDecal(x, z, size) {
  let d;
  if (decals.length < 260) { d = new THREE.Mesh(decalGeo, pick(decalMats)); d.receiveShadow = true; scene.add(d); decals.push(d); }
  else d = decals[decalN % decals.length];
  decalN++;
  d.position.set(x, 0.07 + (decalN % 40) * 0.0004, z); d.rotation.y = rand(0, TAU); d.scale.set(size * rand(0.8, 1.2), 1, size * rand(0.8, 1.2));
}
// particles
const PN = 500;
const pGeo = new THREE.BufferGeometry();
const pPos = new Float32Array(PN * 3), pCol = new Float32Array(PN * 3), pVel = new Float32Array(PN * 3), pLife = new Float32Array(PN);
pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3)); pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
const parts = new THREE.Points(pGeo, new THREE.PointsMaterial({ size: 0.13, vertexColors: true }));
parts.frustumCulled = false; scene.add(parts);
let pI = 0;
for (let i = 0; i < PN; i++) pPos[i * 3 + 1] = -50;
function burst(x, y, z, dx, dz, n, col, spd = 4) {
  for (let k = 0; k < n; k++) {
    const i = pI++ % PN;
    pPos[i * 3] = x; pPos[i * 3 + 1] = y; pPos[i * 3 + 2] = z;
    pVel[i * 3] = dx * spd * rand(0.3, 1.2) + rand(-1.5, 1.5); pVel[i * 3 + 1] = rand(0.5, 3.5); pVel[i * 3 + 2] = dz * spd * rand(0.3, 1.2) + rand(-1.5, 1.5);
    pCol[i * 3] = col[0] * rand(0.7, 1); pCol[i * 3 + 1] = col[1]; pCol[i * 3 + 2] = col[2];
    pLife[i] = rand(0.3, 0.7);
  }
}
function updateParticles(dt) {
  for (let i = 0; i < PN; i++) {
    if (pLife[i] <= 0) continue;
    pLife[i] -= dt;
    pVel[i * 3 + 1] -= 14 * dt;
    pPos[i * 3] += pVel[i * 3] * dt; pPos[i * 3 + 1] += pVel[i * 3 + 1] * dt; pPos[i * 3 + 2] += pVel[i * 3 + 2] * dt;
    if (pPos[i * 3 + 1] < 0.08) { pPos[i * 3 + 1] = 0.08; pVel[i * 3] *= 0.3; pVel[i * 3 + 2] *= 0.3; pVel[i * 3 + 1] = 0; }
    if (pLife[i] <= 0) pPos[i * 3 + 1] = -50;
  }
  pGeo.attributes.position.needsUpdate = true; pGeo.attributes.color.needsUpdate = true;
}
// tracers
const tracers = [];
for (let i = 0; i < 24; i++) {
  const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
  const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0x9ff4ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  l.frustumCulled = false; scene.add(l); tracers.push({ l, t: 0 });
}
let trI = 0;
function tracer(x0, z0, x1, z1, col = 0x9ff4ff, life = 0.06) {
  const tr = tracers[trI++ % tracers.length];
  const a = tr.l.geometry.attributes.position;
  a.setXYZ(0, x0, 1.3, z0); a.setXYZ(1, x1, 1.2, z1); a.needsUpdate = true;
  tr.t = life; tr.max = life; tr.l.material.opacity = 0.9; tr.l.material.color.setHex(col);
}
const beams = [];
const beamMat = new THREE.MeshBasicMaterial({ color: 0xe8ffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
function railBeam(x0, z0, x1, z1) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const g = new THREE.Group();
  const core = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, len), beamMat.clone());
  const halo = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, len), beamMat.clone()); halo.material.color.setHex(0x3fd0ff); halo.material.opacity = 0.35;
  g.add(core, halo); g.position.set((x0 + x1) / 2, 1.25, (z0 + z1) / 2); g.rotation.y = Math.atan2(x1 - x0, z1 - z0);
  scene.add(g); beams.push({ g, t: 0.3 });
  for (let k = 0; k < len; k += 1.5) stardust(x0 + (x1 - x0) * k / len, 1.25, z0 + (z1 - z0) * k / len, 1, 1, 0.6);
}
function updateBeams(dt) {
  for (let i = beams.length - 1; i >= 0; i--) {
    const b = beams[i]; b.t -= dt;
    const k = Math.max(0, b.t / 0.3);
    b.g.children[0].material.opacity = k; b.g.children[1].material.opacity = k * 0.35; b.g.scale.x = b.g.scale.y = 0.4 + k * 0.6;
    if (b.t <= 0) { scene.remove(b.g); b.g.children.forEach(c => { c.geometry.dispose(); c.material.dispose(); }); beams.splice(i, 1); }
  }
}

// ---------------------------------------------------------------- audio (synthesised)
const Sfx = {
  ctx: null,
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.out = this.ctx.createGain(); this.out.gain.value = 0.55; this.out.connect(this.ctx.destination);
      const n = this.ctx.sampleRate * 1.5; this.nb = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
      const d = this.nb.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      // ambient wind + drone
      const src = this.ctx.createBufferSource(); src.buffer = this.nb; src.loop = true;
      const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 380; bp.Q.value = 0.6;
      const g = this.ctx.createGain(); g.gain.value = 0.05; src.connect(bp).connect(g).connect(this.out); src.start();
      const o = this.ctx.createOscillator(); o.frequency.value = 49; const og = this.ctx.createGain(); og.gain.value = 0.035; o.connect(og).connect(this.out); o.start();
    } catch (e) { this.ctx = null; }
  },
  noise(dur, freq, vol, type = 'lowpass', q = 0.8) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime;
    const s = c.createBufferSource(); s.buffer = this.nb; const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f).connect(g).connect(this.out); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  },
  tone(f0, f1, dur, vol, type = 'sine') {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.out); o.start(t); o.stop(t + dur + 0.05);
  },
  shot(w) {
    if (w === 'shotgun') { this.noise(0.4, 1400, 0.7); this.tone(420, 60, 0.3, 0.35, 'sawtooth'); this.tone(90, 40, 0.25, 0.4, 'sine'); }
    else if (w === 'smg') { this.noise(0.07, 3200, 0.35); this.tone(1200, 300, 0.06, 0.18, 'square'); }
    else if (w === 'arc') { this.tone(2400, 600, 0.12, 0.22, 'sawtooth'); this.noise(0.12, 6000, 0.35, 'highpass'); }
    else if (w === 'grav') { this.tone(140, 40, 0.45, 0.45, 'sine'); this.tone(600, 120, 0.25, 0.15, 'triangle'); }
    else if (w === 'cutter') { this.tone(700, 260, 0.07, 0.12, 'sawtooth'); this.noise(0.06, 2600, 0.2, 'bandpass'); }
    else if (w === 'seeker') { this.tone(500, 1500, 0.2, 0.16, 'square'); this.noise(0.25, 1800, 0.3, 'bandpass'); }
    else if (w === 'rail') { this.tone(200, 2400, 0.12, 0.25, 'sawtooth'); this.noise(0.5, 4000, 0.5, 'highpass'); this.tone(80, 30, 0.6, 0.6, 'sine'); }
    else { this.noise(0.14, 2200, 0.45); this.tone(900, 180, 0.1, 0.3, 'square'); }
  },
  nadeThrow() { this.tone(300, 700, 0.2, 0.12, 'triangle'); },
  // procedural synthwave loop: 4 bars (Am F C G), bass 8ths, arp 16ths, kick/snare/hat
  intensity: 0,
  startMusic() {
    if (!this.ctx || this.musicOn) return;
    this.musicOn = true; this.mg = this.ctx.createGain(); this.mg.gain.value = 0.5; this.mg.connect(this.out);
    this.mStep = 0; this.mNext = this.ctx.currentTime + 0.1;
    this.mTimer = setInterval(() => { while (this.mNext < this.ctx.currentTime + 0.3) { this.mNote(this.mStep++, this.mNext); this.mNext += 60 / 108 / 4; } }, 80);
  },
  stopMusic() { if (!this.musicOn) return; this.musicOn = false; clearInterval(this.mTimer); this.mg.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1); },
  mVoice(type, f, t, dur, vol, cut) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain(), fl = c.createBiquadFilter();
    o.type = type; o.frequency.setValueAtTime(f, t); fl.type = 'lowpass'; fl.frequency.setValueAtTime(cut, t); fl.frequency.exponentialRampToValueAtTime(Math.max(80, cut * 0.3), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(fl).connect(g).connect(this.mg); o.start(t); o.stop(t + dur + 0.02);
  },
  mNoise(t, dur, vol, type, freq) {
    const c = this.ctx, s = c.createBufferSource(); s.buffer = this.nb; const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f).connect(g).connect(this.mg); s.start(t, Math.random()); s.stop(t + dur + 0.02);
  },
  mNote(i, t) {
    const st = i % 16, bar = Math.floor(i / 16) % 4, root = [55, 43.65, 65.41, 49][bar], k = this.intensity;
    const third = bar === 0 ? 1.189 : 1.26;
    if (st % 2 === 0) this.mVoice('sawtooth', root * (st % 8 === 6 ? 2 : 1) * 2, t, 0.2, 0.2, 500 + k * 500);
    this.mVoice('square', root * 8 * [1, third, 1.498, 2, 1.498, third][(i * 1) % 6], t, 0.12, 0.035 + k * 0.05, 1400 + k * 2200);
    if (st === 0) this.mVoice('sawtooth', root * 4 * third, t, 1.6, 0.05, 900);
    if (st % 4 === 0) { const c = this.ctx, o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.12); g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18); o.connect(g).connect(this.mg); o.start(t); o.stop(t + 0.2); }
    if (st % 8 === 4) this.mNoise(t, 0.16, 0.16 + k * 0.1, 'bandpass', 1800);
    if (st % 2 === 1 || k > 0.5) this.mNoise(t, 0.04, 0.05, 'highpass', 7000);
  },
  spit() { this.noise(0.2, 700, 0.25, 'bandpass', 2); this.tone(300, 120, 0.15, 0.1, 'sine'); },
  fuse() { this.tone(400, 1600, 0.8, 0.15, 'square'); },
  blink() { this.tone(1600, 300, 0.18, 0.12, 'sine'); },
  alarm() { [0, 0.3, 0.6].forEach(d => setTimeout(() => this.tone(880, 660, 0.22, 0.14, 'square'), d * 1000)); },
  impact() { this.noise(0.6, 500, 0.8); this.tone(90, 30, 0.5, 0.5, 'sine'); },
  power(off) { this.tone(off ? 400 : 60, off ? 40 : 400, 0.8, 0.3, 'sawtooth'); },
  hum() { this.tone(60, 40, 1.5, 0.35, 'sawtooth'); this.tone(120, 30, 1.5, 0.2, 'sine'); },
  groan(vol = 0.12) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime, dur = rand(0.7, 1.3);
    const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(rand(70, 110), t); o.frequency.linearRampToValueAtTime(rand(50, 80), t + dur);
    const lfo = c.createOscillator(); lfo.frequency.value = rand(5, 9); const lg = c.createGain(); lg.gain.value = 8; lfo.connect(lg).connect(o.frequency);
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 520;
    const g = c.createGain(); g.gain.setValueAtTime(0.001, t); g.gain.linearRampToValueAtTime(vol, t + 0.15); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(f).connect(g).connect(this.out); o.start(t); lfo.start(t); o.stop(t + dur + 0.05); lfo.stop(t + dur + 0.05);
  },
  hit() { this.noise(0.08, 500, 0.35, 'lowpass'); },
  hurt() { this.tone(220, 90, 0.2, 0.3, 'sawtooth'); this.noise(0.15, 300, 0.4); },
  pickup() { this.tone(660, 990, 0.12, 0.2, 'square'); setTimeout(() => this.tone(990, 1480, 0.15, 0.18, 'square'), 90); },
  click() { this.tone(1200, 800, 0.04, 0.12, 'square'); },
  reload() { this.tone(400, 300, 0.05, 0.15, 'square'); setTimeout(() => this.tone(500, 700, 0.05, 0.15, 'square'), 250); },
  level() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.tone(f, f, 0.18, 0.18, 'triangle'), i * 90)); },
  boom(big) { this.noise(big ? 0.9 : 0.6, 380, big ? 1 : 0.7); this.tone(big ? 90 : 120, 30, 0.5, 0.5, 'sine'); },
  zap() { this.tone(1800, 600, 0.08, 0.1, 'square'); },
  mote() { if (this.moteT > (this.ctx?.currentTime ?? 0)) return; this.moteT = (this.ctx?.currentTime ?? 0) + 0.04; this.tone(rand(1500, 2100), 2400, 0.05, 0.04, 'sine'); },
  ready() { this.tone(440, 880, 0.3, 0.2, 'triangle'); setTimeout(() => this.tone(660, 1320, 0.35, 0.18, 'triangle'), 120); },
  dash() { this.noise(0.22, 2400, 0.35, 'bandpass', 1.5); this.tone(900, 2400, 0.14, 0.12, 'sine'); },
  roar() {
    if (!this.ctx) return;
    this.tone(160, 38, 1.4, 0.8, 'sawtooth'); this.tone(80, 30, 1.6, 0.7, 'sine'); this.noise(1.2, 600, 0.9);
    [261.6, 329.6, 392, 523.2].forEach((f, i) => setTimeout(() => this.tone(f, f, 1.2, 0.12, 'sawtooth'), 120 + i * 30));
  },
  card() { this.tone(880, 1320, 0.12, 0.15, 'triangle'); setTimeout(() => this.tone(1320, 1760, 0.2, 0.12, 'triangle'), 80); },
  constellation() { [659, 880, 1046, 1318, 1760].forEach((f, i) => setTimeout(() => this.tone(f, f * 1.01, 0.4, 0.12, 'sine'), i * 120)); },
};

// ---------------------------------------------------------------- input
const keys = {};
const mouse = { x: innerWidth / 2, y: innerHeight / 2, down: false };
const touch = { on: false, move: null, aim: null };
addEventListener('keydown', e => {
  if (e.target && e.target.tagName === 'INPUT') return;
  keys[e.code] = true;
  if (G.state === 'play') {
    if (e.code === 'KeyR') startReload();
    if (e.code === 'Digit1') switchTo('pistol'); if (e.code === 'Digit2') switchTo('smg'); if (e.code === 'Digit3') switchTo('shotgun'); if (e.code === 'Digit4') switchTo('rail'); if (e.code === 'Digit5') switchTo('arc'); if (e.code === 'Digit6') switchTo('grav'); if (e.code === 'Digit7') switchTo('cutter'); if (e.code === 'Digit8') switchTo('seeker');
    if (e.code === 'KeyG') throwNade();
    if (e.code === 'KeyQ') cycleWeapon(1);
    if (e.code === 'Space') { e.preventDefault(); starDash(); }
    if (e.code === 'KeyF') lionRoar();
  }
  if (G.state === 'cards') {
    const i = { Digit1: 0, Digit2: 1, Digit3: 2, Numpad1: 0, Numpad2: 1, Numpad3: 2 }[e.code];
    if (i !== undefined) chooseCard(i);
    if (e.code === 'KeyR') rerollCards();
  }
  if (e.code === 'KeyM') { SAVE.music = !SAVE.music; storeSave(SAVE); if (SAVE.music) Sfx.startMusic(); else Sfx.stopMusic(); }
  if (e.code === 'Escape' || e.code === 'KeyP') { if (G.state === 'play') pause(); else if (G.state === 'pause') resume(); }
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; mouse.down = false; if (G.state === 'play' && !G.noPause) pause(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && G.state === 'play' && !G.noPause) pause(); });
canvas.addEventListener('mousemove', e => { mouse.x = e.clientX; mouse.y = e.clientY; });
canvas.addEventListener('mousedown', e => { if (e.button === 0) mouse.down = true; Sfx.init(); });
addEventListener('mouseup', e => { if (e.button === 0) mouse.down = false; });
canvas.addEventListener('wheel', e => { if (G.state === 'play') cycleWeapon(e.deltaY > 0 ? 1 : -1); }, { passive: true });
canvas.addEventListener('contextmenu', e => e.preventDefault());
const stickL = $('stickL'), stickR = $('stickR');
function touchMode() { touch.on = true; document.body.classList.add('touch'); $('sticks').classList.remove('hidden'); }
if (IS_TOUCH) touchMode();
function setStick(el, s) {
  if (!s) { el.classList.remove('on'); return; }
  el.classList.add('on'); el.style.left = s.sx + 'px'; el.style.top = s.sy + 'px';
  let dx = s.x - s.sx, dy = s.y - s.sy; const d = Math.hypot(dx, dy);
  if (d > 50) { dx *= 50 / d; dy *= 50 / d; }
  el.firstElementChild.style.transform = `translate(${dx}px,${dy}px)`;
}
// a stick's centre follows the thumb once it slides past the rim, so the thumb never runs out of room
function follow(s) {
  const dx = s.x - s.sx, dy = s.y - s.sy, d = Math.hypot(dx, dy);
  if (d > 80) { s.sx = s.x - dx / d * 80; s.sy = s.y - dy / d * 80; }
}
const FS_OK = !!(document.documentElement.requestFullscreen && document.fullscreenEnabled);
function goFullscreen() {
  if (!FS_OK || document.fullscreenElement) return;
  document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(() => {
    try { screen.orientation.lock('landscape').catch(() => {}); } catch (e) {}
  }).catch(() => {});
}
function buzz(ms) { if (IS_TOUCH && navigator.vibrate) try { navigator.vibrate(ms); } catch (e) {} }
canvas.addEventListener('touchstart', e => {
  e.preventDefault(); Sfx.init();
  if (!touch.on) touchMode();
  for (const t of e.changedTouches) {
    const s = { id: t.identifier, sx: t.clientX, sy: t.clientY, x: t.clientX, y: t.clientY };
    if (t.clientX < innerWidth / 2 && !touch.move) touch.move = s; else if (!touch.aim) touch.aim = s;
  }
  setStick(stickL, touch.move); setStick(stickR, touch.aim);
}, { passive: false });
canvas.addEventListener('touchmove', e => {
  e.preventDefault();
  for (const t of e.changedTouches) for (const s of [touch.move, touch.aim]) if (s && s.id === t.identifier) { s.x = t.clientX; s.y = t.clientY; follow(s); }
  setStick(stickL, touch.move); setStick(stickR, touch.aim);
}, { passive: false });
const endTouch = e => {
  for (const t of e.changedTouches) {
    if (touch.move && touch.move.id === t.identifier) touch.move = null;
    if (touch.aim && touch.aim.id === t.identifier) touch.aim = null;
  }
  setStick(stickL, touch.move); setStick(stickR, touch.aim);
};
canvas.addEventListener('touchend', endTouch); canvas.addEventListener('touchcancel', endTouch);
$('weapon').addEventListener('click', () => { if (G.state === 'play') cycleWeapon(1); });
$('pauseBtn').addEventListener('click', () => { if (G.state === 'play') pause(); });
$('fsBtn').classList.toggle('hidden', !FS_OK);
$('fsBtn').addEventListener('click', () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else goFullscreen(); });
for (const [id, fn] of [['abDash', () => starDash()], ['abRoar', () => lionRoar()], ['abNade', () => throwNade()]]) {
  $(id).addEventListener('touchstart', e => { e.preventDefault(); e.stopPropagation(); fn(); }, { passive: false });
  $(id).addEventListener('mousedown', e => { e.stopPropagation(); fn(); });
}
const cross = $('cross');

// ---------------------------------------------------------------- game state
const G = { state: 'title', time: MISSION_TIME, gears: 0, kills: 0, spawnT: 4, shake: 0, hurt: 0, cp: null, t: 0, popupT: 0, deadT: 0,
  pendingCards: 0, slowT: 0, rerolls: 1 + (SAVE.supporter && !DAILY ? 1 : 0), novaKills: 0, blasts: [], shockCd: 0, hand: [], roar: 0, roarSlow: 0, flash: 0,
  finale: false, launch: null, sealed: 0, boss: null, winT: 0, riftT: 3, wave: 1, banked: false, nadeT: 0, bossSpawned: false };
const ROAR_NEED = 220;
function resetPlayer() {
  Object.assign(P, { x: 0, z: 2, hp: CHAR.hp, maxHp: CHAR.hp, stamina: 100, lvl: 1, xp: 0, aim: Math.PI, owned: ['pistol'], cur: 'pistol',
    ammo: { pistol: { mag: 12, reserve: Infinity }, smg: { mag: 0, reserve: 0 }, shotgun: { mag: 0, reserve: 0 }, rail: { mag: 0, reserve: 0 }, arc: { mag: 0, reserve: 0 }, grav: { mag: 0, reserve: 0 }, cutter: { mag: 0, reserve: 0 }, seeker: { mag: 0, reserve: 0 } },
    wkills: { pistol: 0, smg: 0, shotgun: 0, rail: 0, arc: 0, grav: 0, cutter: 0, seeker: 0 }, nades: CHAR.nades, aimX: 0, aimZ: -10,
    fireT: 0, reloadT: 0, walk: 0, dead: false, perks: {}, bonus: [], secondUsed: false, invT: 0, dashT: 0, dashCharges: 1, dashCd: 0, dashDir: [0, -1] });
  pm.body.rotation.set(0, 0, 0); pm.body.position.y = 0;
  P.ammo.pistol.mag = Math.round(WEAPONS.pistol.mag * upMag(ULV('pistol')));
  const sec = DAILY ? null : SAVE.sel.secondary;
  if (sec && WEAPONS[sec]) { P.owned.push(sec); P.ammo[sec] = { mag: Math.round(WEAPONS[sec].mag * upMag(ULV(sec))), reserve: WEAPONS[sec].reserve }; }
}
const xpNeed = () => 150 + (P.lvl - 1) * 110;
const elapsed = () => MISSION_TIME - G.time;
const tier = () => (MODE === 'mission' ? G.gears + (G.finale ? 1 : 0) : MODE === 'rifts' ? G.sealed : Math.floor(elapsed() / 70));
const threat = () => 1 + elapsed() / 60 * (MODE === 'survival' ? 0.2 : 0.09) + tier() * 0.1;
const kb = zb => (zb.type === 'boss' ? 0 : zb.type === 'brute' ? 0.3 : 1);
// ---------------------------------------------------------------- star card stats
const pk = id => P.perks[id] || 0;
const hasBonus = line => P.bonus.includes(line);
const stat = {
  dmg: () => (1 + 0.15 * pk('hollow')) * (1 + 0.2 * (runeLvl(P.cur) - 1)) * upDmg(ULV(P.cur)),
  rate: w => w.rate / ((1 + 0.12 * pk('trigger')) * (1 + 0.15 * (runeLvl(P.cur) - 1))),
  reload: w => w.reload * Math.pow(0.75, pk('hands')),
  mag: w => Math.round(w.mag * (1 + 0.3 * pk('pockets')) * upMag(ULV(w.key))),
  speed: () => (1 + 0.1 * pk('fleet')) * CHAR.speed,
  pellets: (key, w) => w.pellets + (key === 'shotgun' ? 3 * pk('buckshot') + (runeLvl('shotgun') >= 3 ? 3 : 0) : 0),
  crit: () => 0.1 * pk('headhunt'),
  taken: () => (hasBonus('aegis') ? 0.8 : 1) * CHAR.taken,
  pickR: () => 1.4,
  magnet: () => (hasBonus('polaris') ? 6.4 : 3.2),
  roarGain: () => (hasBonus('leo') ? 2 : 1) * CHAR.roarGain,
  drop: () => Math.pow(1.5, pk('scavenger')),
};
function saveCheckpoint() {
  P.secondUsed = false;
  G.cp = structuredClone({ x: P.x, z: P.z, hp: Math.max(P.hp, P.maxHp * 0.6), maxHp: P.maxHp, lvl: P.lvl, xp: P.xp, owned: P.owned, cur: P.cur, ammo: P.ammo, gears: G.gears, time: G.time, kills: G.kills,
    perks: P.perks, bonus: P.bonus, rerolls: G.rerolls, novaKills: G.novaKills, roar: G.roar, wkills: P.wkills, nades: P.nades, finale: G.finale, sealed: G.sealed });
  G.cpTaken = pickups.map(p => p.taken);
  G.cpBeacons = beacons.map(b => b.done);
}
function loadCheckpoint() {
  const c = structuredClone(G.cp);
  Object.assign(P, { x: c.x, z: c.z, hp: c.hp, maxHp: c.maxHp, lvl: c.lvl, xp: c.xp, owned: c.owned, cur: c.cur, ammo: c.ammo, stamina: 100, fireT: 0, reloadT: 0, dead: false,
    perks: c.perks, bonus: c.bonus, secondUsed: false, invT: 1, dashT: 0, dashCharges: maxDash(), dashCd: 0, jump: null });
  pm.body.rotation.x = 0;
  G.roar = c.roar || 0; P.wkills = c.wkills; P.nades = c.nades; clearNades(); clearSeekers();
  clearMotes();
  G.gears = c.gears; G.time = c.time; G.kills = c.kills; G.rerolls = c.rerolls; G.novaKills = c.novaKills; G.pendingCards = 0; G.slowT = 0;
  G.finale = !!c.finale; G.sealed = c.sealed || 0; G.boss = null; G.winT = 0; G.bossSpawned = false; G.launch = null; resetShip();
  for (let i = pickups.length - 1; i >= 0; i--) {
    if (i >= G.cpTaken.length) { scene.remove(pickups[i].g); pickups.splice(i, 1); }
    else setTaken(pickups[i], G.cpTaken[i]);
  }
  beacons.forEach((b, i) => setBeacon(b, !!(G.cpBeacons || [])[i]));
  while (zombies.length) { const z = zombies.pop(); disposeHumanoid(z.h); }
  pm.body.rotation.set(0, 0, 0); pm.body.position.y = 0;
  G.spawnT = 3; G.hurt = 0;
  resetEvents();
  if (G.finale) spawnBoss();
  updateEvac();
}

// ---------------------------------------------------------------- weapons
function switchTo(w) { if (!P.owned.includes(w) || P.cur === w) return; P.cur = w; P.reloadT = 0; P.fireT = 0.2; Sfx.click(); }
function cycleWeapon(d) { const i = P.owned.indexOf(P.cur); switchTo(P.owned[(i + d + P.owned.length) % P.owned.length]); }
function startReload() {
  const w = WEAPONS[P.cur], a = P.ammo[P.cur];
  if (P.reloadT > 0 || a.mag >= stat.mag(w) || a.reserve <= 0) return;
  P.reloadT = stat.reload(w); Sfx.reload();
}
function finishReload() {
  const w = WEAPONS[P.cur], a = P.ammo[P.cur];
  const n = Math.min(stat.mag(w) - a.mag, a.reserve); a.mag += n; a.reserve -= n;
}
function rayAABB(ox, oz, dx, dz, o) {
  let tmin = -Infinity, tmax = Infinity;
  if (Math.abs(dx) < 1e-9) { if (ox < o.x0 || ox > o.x1) return Infinity; } else { let a = (o.x0 - ox) / dx, b = (o.x1 - ox) / dx; if (a > b) [a, b] = [b, a]; tmin = Math.max(tmin, a); tmax = Math.min(tmax, b); }
  if (Math.abs(dz) < 1e-9) { if (oz < o.z0 || oz > o.z1) return Infinity; } else { let a = (o.z0 - oz) / dz, b = (o.z1 - oz) / dz; if (a > b) [a, b] = [b, a]; tmin = Math.max(tmin, a); tmax = Math.min(tmax, b); }
  if (tmax < tmin || tmin <= 0) return Infinity;
  return tmin;
}
function rayCircle(ox, oz, dx, dz, cx, cz, r) {
  const fx = ox - cx, fz = oz - cz, b = fx * dx + fz * dz, c = fx * fx + fz * fz - r * r, disc = b * b - c;
  if (disc < 0) return Infinity;
  const s = Math.sqrt(disc); let t = -b - s; if (t < 0) t = -b + s;
  return t >= 0 ? t : Infinity;
}
function shoot() {
  const w = WEAPONS[P.cur], a = P.ammo[P.cur];
  a.mag--; P.fireT = stat.rate(w);
  const sx = Math.sin(P.aim), sz = Math.cos(P.aim);
  const mx = P.x + sx * 0.9 + Math.cos(P.aim) * 0.1, mz = P.z + sz * 0.9 - Math.sin(P.aim) * 0.1;
  const rl = runeLvl(P.cur);
  const pellets = stat.pellets(P.cur, w), dm = stat.dmg(), maxHits = w.rail || w.cutter ? 99 : 1 + pk('pierce') + (P.cur === 'pistol' && rl >= 3 ? 1 : 0);
  if (w.orb) launchOrb(mx, mz, sx, sz, w.dmg * dm, rl);
  else if (w.seeker) { const n = pellets + (rl >= 3 ? 2 : 0); for (let k = 0; k < n; k++) launchSeeker(mx, mz, P.aim + (k - (n - 1) / 2) * 0.32, w.dmg * dm); }
  else for (let k = 0; k < pellets; k++) {
    const ang = P.aim + rand(-w.spread, w.spread), dx = Math.sin(ang), dz = Math.cos(ang);
    let wall = w.cutter ? (rl >= 3 ? 11 : 8) : 42, wallHit = false;
    for (const o of obstacles) { const t = rayAABB(P.x, P.z, dx, dz, o); if (t < wall) { wall = t; wallHit = true; } }
    const hits = [];
    for (const zb of zombies) { if (zb.dead) continue; const t = rayCircle(P.x, P.z, dx, dz, zb.x, zb.z, zb.r + 0.05); if (t < wall) hits.push([t, zb]); }
    for (const rf of rifts) { const t = rayCircle(P.x, P.z, dx, dz, rf.x, rf.z, 1.1); if (t < wall) hits.push([t, rf]); }
    for (const tk of tanks) { if (tk.dead) continue; const t = rayCircle(P.x, P.z, dx, dz, tk.x, tk.z, 0.42); if (t < wall + 0.2) hits.push([t, tk]); }
    for (const ns of nests) { if (ns.dead) continue; const t = rayCircle(P.x, P.z, dx, dz, ns.x, ns.z, 0.85); if (t < wall + 0.2) hits.push([t, ns]); }
    hits.sort((a, b) => a[0] - b[0]);
    const n = Math.min(hits.length, maxHits);
    const end = n === maxHits ? hits[n - 1][0] : wall;
    if (w.rail) railBeam(mx, mz, P.x + dx * end, P.z + dz * end);
    else tracer(mx, mz, P.x + dx * end, P.z + dz * end, w.col, P.cur === 'smg' || w.cutter ? 0.1 : 0.06);
    if (w.cutter) stardust(P.x + dx * end, 1.1, P.z + dz * end, 1, 0.6, 0.3, [1, 0.6, 0.25]);
    for (let i = 0; i < n; i++) {
      const [t, zb] = hits[i];
      let d = w.dmg * dm * (t > 18 && !w.rail ? 0.7 : 1) * (i && !w.rail && !w.cutter ? 0.8 : 1);
      if (zb.isRift) { damageRift(zb, d); continue; }
      if (zb.isTank) { blowTank(zb); continue; }
      if (zb.isNest) { damageNest(zb, d); continue; }
      zb.lastHit = P.cur;
      const crit = Math.random() < stat.crit();
      if (crit) { d *= 3; stardust(zb.x, 1.6, zb.z, 8, 3, 1); popText('CRIT', zb.x, zb.z, '#ffb347'); }
      if (pk('incend') || (P.cur === 'smg' && rl >= 3)) zb.burn = 3;
      if (P.cur === 'rail' && rl >= 3) zb.railMark = true;
      damageZombie(zb, d, dx, dz, w.knock);
      if (w.arc && i === 0) chainArc(zb, d * 0.6, rl >= 3 ? 5 : 3);
    }
    if (n < maxHits && wallHit) burst(P.x + dx * wall, 1.1, P.z + dz * wall, -dx, -dz, 4, [1, 0.8, 0.4], 2);
  }
  muzzleLight.position.set(mx, 1.4, mz); muzzleLight.intensity = 60;
  muzzleFlash.position.set(mx, 1.3, mz); muzzleFlash.material.opacity = 1; muzzleFlash.scale.setScalar(P.cur === 'shotgun' || w.rail ? 2.2 : 1.4);
  muzzleFlash.material.color.setHex(w.col); muzzleLight.color.setHex(w.col);
  G.shake = Math.max(G.shake, w.shake);
  Sfx.shot(P.cur);
  for (const zb of zombies) if (zb.state === 'idle' && Math.hypot(zb.x - P.x, zb.z - P.z) < 26) zb.state = 'chase';
  if (a.mag === 0) startReload();
}
// Arc Caster: the bolt jumps from alien to alien
function chainArc(from, dmg, jumps) {
  const hit = new Set([from]); let cur = from;
  for (let j = 0; j < jumps; j++) {
    let best = null, bd = 7;
    for (const zb of zombies) { if (zb.dead || hit.has(zb)) continue; const d = Math.hypot(zb.x - cur.x, zb.z - cur.z); if (d < bd) { bd = d; best = zb; } }
    if (!best) break;
    tracer(cur.x, cur.z, best.x, best.z, 0x9fdcff, 0.14); hit.add(best);
    best.lastHit = 'arc'; stardust(best.x, 1.2, best.z, 3, 1.5, 0.5, [0.6, 0.85, 1]);
    damageZombie(best, dmg, 0, 0, 0.05); cur = best;
  }
}
// Graviton: a slow orb that collapses into a short gravity well and bursts
const gravOrbMat = new THREE.MeshBasicMaterial({ color: 0xe0b0ff });
function launchOrb(x, z, dx, dz, dmg, rl) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.28, 14, 10), gravOrbMat); m.position.set(x, 1.2, z);
  const gl = addGlow(0xc46bff, 2.2, 0, 0, 0, 0.9); scene.remove(gl); m.add(gl); scene.add(m);
  nades.push({ m, x, y: 1.2, z, vx: dx * 19, vz: dz * 19, phase: 'orb', t: 0, T: 0.75, dmg, r: rl >= 3 ? 4.6 : 3.6, weapon: 'grav' });
}
function damageZombie(zb, dmg, dx, dz, knock, quiet = false) {
  if (zb.dead) return;
  if (quiet) { zb.hp -= dmg; if (zb.hp <= 0) killZombie(zb, dx || rand(-1, 1), dz || rand(-1, 1)); return; }
  zb.hp -= dmg; zb.flash = 0.08; zb.state = 'chase';
  zb.x += dx * knock * kb(zb); zb.z += dz * knock * kb(zb);
  zb.dn = (zb.dn || 0) + dmg;
  burst(zb.x, 1.25, zb.z, dx, dz, 6, [0.45, 0.02, 0.16]);
  stardust(zb.x, 1.2, zb.z, 2, 1.5, 1.2);
  if (Math.random() < 0.35) addDecal(zb.x + dx * rand(0.4, 1.5), zb.z + dz * rand(0.4, 1.5), rand(0.5, 1.0));
  Sfx.hit();
  if (zb.hp <= 0) killZombie(zb, dx, dz);
}
function killZombie(zb, dx, dz) {
  removeZombie(zb);
  zb.dead = true; zb.deadT = 0;
  zb.h.root.rotation.y = Math.atan2(-dx, -dz);
  zb.h.root.position.x += dx * 0.4; zb.h.root.position.z += dz * 0.4;
  zb.h.mats.forEach(m => m.emissive.setHex(0));
  if (zb.h.drone) { zb.h.drone.position.y = 0.25; zb.h.drone.rotation.set(0.5, 0, 1.1); zb.h.droneEye.visible = zb.h.droneGlow.visible = false; burst(zb.x, 1.4, zb.z, 0, 0, 12, [1, 0.6, 0.2], 5); }
  corpses.push(zb);
  if (corpses.length > 45) disposeHumanoid(corpses.shift().h);
  setTimeout(() => addDecal(zb.h.root.position.x + dx * 0.6, zb.h.root.position.z + dz * 0.6, rand(1.8, 2.6)), 350);
  burst(zb.x, 1.0, zb.z, dx, dz, 10, [0.4, 0.02, 0.16], 5);
  stardust(zb.x, 1.0, zb.z, zb.type === 'brute' ? 40 : 16);
  G.kills++;
  const wk = zb.lastHit;
  if (wk && P.wkills[wk] !== undefined) {
    const before = runeLvl(wk); P.wkills[wk]++;
    const after = runeLvl(wk);
    if (after > before) { popup(`${WEAPONS[wk].name} · RUNE ${'I'.repeat(after)}`, '#ffb347'); Sfx.ready(); stardust(P.x, 1.4, P.z, 30, 3, 2); if (after === 3) setTimeout(() => popup(WEAPONS[wk].rune3.toUpperCase(), '#ffb347'), 1200); }
  }
  if (zb.railMark) G.blasts.push({ x: zb.x, z: zb.z, r: 2.2, dmg: 50, col: 0x3fd0ff, t: 0.05 });
  if (zb.type === 'boss') {
    G.boss = null; if (zb.warn) { scene.remove(zb.warn); zb.warn = null; }
    dropMotes(zb.x, zb.z, 60, 4, 5); G.roarSlow = 1; G.flash = 1; G.shake = 1; Sfx.roar();
    ringFx(zb.x, zb.z, 12, 0xff3d6a); stardust(zb.x, 2, zb.z, 160, 7, 8);
    if (MODE === 'mission') readyLaunch(); else popup(BOSS_NAME.slice(4) + ' DOWN', '#ffb347');
  }
  if (zb.type === 'bomber' && !zb.blown) { zb.blown = true; G.blasts.push({ x: zb.x, z: zb.z, r: 3, dmg: 90, col: 0xff5ad0, t: 0.1, hurtsPlayer: 28 }); }
  if (Math.random() < (zb.type === 'brute' ? 0.5 : 0.03)) addPickup('nade', zb.x + rand(-0.5, 0.5), zb.z + rand(-0.5, 0.5));
  if (pk('vampire')) P.hp = Math.min(P.maxHp, P.hp + 2 * pk('vampire'));
  if (pk('adrenal')) P.stamina = Math.min(100, P.stamina + 10 * pk('adrenal'));
  if (pk('volatile') && Math.random() < 0.15 * pk('volatile')) G.blasts.push({ x: zb.x, z: zb.z, r: 3.2, dmg: 70, col: 0xff5ad0, t: 0.12 });
  if (hasBonus('nova') && ++G.novaKills % 10 === 0) G.blasts.push({ x: zb.x, z: zb.z, r: 4.5, dmg: 110, col: 0xffb347, t: 0.12, big: true });
  dropMotes(zb.x, zb.z, zb.type === 'brute' ? 12 : zb.type === 'runner' ? 6 : 5, zb.type === 'brute' ? 5 : 3, 2);
  const r = Math.random(), dm = stat.drop();
  if (P.owned.length > 1 && r < 0.14 * dm) addPickup('ammo', zb.x, zb.z);
  else if (r > 1 - 0.05 * dm || (zb.type === 'brute' && r > 0.5)) addPickup('med', zb.x, zb.z);
}
function gainXp(n) {
  P.xp += n;
  while (P.xp >= xpNeed()) {
    P.xp -= xpNeed(); P.lvl++; P.hp = P.maxHp;
    G.pendingCards++; G.slowT = Math.max(G.slowT, 0.55);
    popup(`LEVEL UP · LV.${P.lvl}`, '#ffb347'); Sfx.level(); stardust(P.x, 1.2, P.z, 40, 4, 2.5);
  }
}
function hurtPlayer(dmg) {
  if (P.dead || P.invT > 0) return;
  P.hp -= dmg * stat.taken(); G.hurt = 1; G.shake = Math.max(G.shake, 0.35); Sfx.hurt(); buzz(35);
  burst(P.x, 1.2, P.z, rand(-1, 1), rand(-1, 1), 6, [0.6, 0.02, 0.03]);
  if (Math.random() < 0.5) addDecal(P.x + rand(-0.5, 0.5), P.z + rand(-0.5, 0.5), rand(0.4, 0.8));
  if (pk('shock') && G.shockCd <= 0) { G.shockCd = 8; shockwave(4.5, 25); }
  if (P.hp <= 0 && pk('second') && !P.secondUsed) {
    P.secondUsed = true; P.hp = Math.round(P.maxHp * 0.3); P.invT = 1.5; shockwave(5, 40);
    popup('SECOND WIND', '#38ffc8'); Sfx.level(); return;
  }
  if (P.hp <= 0) { P.hp = 0; die('YOU DIED', 'The avenue claimed another one.'); }
}
// ---------------------------------------------------------------- stardust XP motes (magnet)
const MN = 400;
const mGeo = new THREE.BufferGeometry(), mPos = new Float32Array(MN * 3), mCol = new Float32Array(MN * 3);
for (let i = 0; i < MN; i++) mPos[i * 3 + 1] = -50;
mGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3)); mGeo.setAttribute('color', new THREE.BufferAttribute(mCol, 3));
const moteTex = canvasTex(32, 32, (g) => { const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, '#fff'); gr.addColorStop(0.35, 'rgba(255,255,255,.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 32, 32); });
const moteMesh = new THREE.Points(mGeo, new THREE.PointsMaterial({ size: 0.42, map: moteTex, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
moteMesh.frustumCulled = false; scene.add(moteMesh);
const motes = [];
function dropMotes(x, z, n, val, spread) {
  for (let i = 0; i < n; i++) {
    if (motes.length >= MN) { gainMote(motes.shift().val); }
    const a = rand(0, TAU), sp = rand(1.5, 4) * spread / 2;
    const gold = Math.random() < 0.35;
    motes.push({ x, y: 1, z, vx: Math.cos(a) * sp, vy: rand(3, 6), vz: Math.sin(a) * sp, val, life: 28, pull: false, ph: rand(0, TAU), c: gold ? [1, 0.72, 0.3] : [0.35, 0.88, 1] });
  }
}
function gainMote(val) {
  gainXp(val);
  if (G.roar < ROAR_NEED) { G.roar = Math.min(ROAR_NEED, G.roar + val * stat.roarGain()); if (G.roar >= ROAR_NEED) { popup('LION ROAR READY · F', '#ffb347'); Sfx.ready(); } }
}
function clearMotes() { motes.length = 0; }
function updateMotes(dt) {
  const mr = stat.magnet();
  for (let i = motes.length - 1; i >= 0; i--) {
    const m = motes[i];
    m.life -= dt;
    const dx = P.x - m.x, dz = P.z - m.z, d = Math.hypot(dx, dz);
    if (!m.pull && d < mr && !P.dead) m.pull = true;
    if (m.pull) {
      const sp = 9 + (mr - Math.min(d, mr)) * 4;
      m.vx = lerp(m.vx, dx / (d || 1) * sp, Math.min(1, dt * 8)); m.vz = lerp(m.vz, dz / (d || 1) * sp, Math.min(1, dt * 8));
      m.vy = lerp(m.vy, (1.1 - m.y) * 6, Math.min(1, dt * 8));
      if (d < 0.55) { gainMote(m.val); motes.splice(i, 1); Sfx.mote(); continue; }
    } else {
      m.vy -= 14 * dt; m.vx *= Math.pow(0.15, dt); m.vz *= Math.pow(0.15, dt);
      if (m.y < 0.45) { m.y = 0.45; m.vy = Math.abs(m.vy) * 0.3; }
    }
    m.x += m.vx * dt; m.y += m.vy * dt; m.z += m.vz * dt;
    if (m.life <= 0) motes.splice(i, 1);
  }
  for (let i = 0; i < MN; i++) {
    const m = motes[i];
    if (!m) { mPos[i * 3 + 1] = -50; continue; }
    const tw = 0.75 + 0.25 * Math.sin(G.t * 8 + m.ph), fade = Math.min(1, m.life / 3);
    mPos[i * 3] = m.x; mPos[i * 3 + 1] = m.y + (m.pull ? 0 : Math.sin(G.t * 3 + m.ph) * 0.08); mPos[i * 3 + 2] = m.z;
    mCol[i * 3] = m.c[0] * tw * fade; mCol[i * 3 + 1] = m.c[1] * tw * fade; mCol[i * 3 + 2] = m.c[2] * tw * fade;
  }
  mGeo.attributes.position.needsUpdate = true; mGeo.attributes.color.needsUpdate = true;
}

// ---------------------------------------------------------------- Gravity Grenade
const nades = [];
const swirlTex = canvasTex(256, 256, (g) => {
  g.translate(128, 128);
  for (let arm = 0; arm < 4; arm++) for (let i = 0; i < 90; i++) {
    const t = i / 90, a = arm * Math.PI / 2 + t * 5, r = t * 120;
    g.fillStyle = `rgba(${180 + t * 60},${90 + t * 60},255,${(1 - t) * 0.6})`;
    g.beginPath(); g.arc(Math.cos(a) * r, Math.sin(a) * r, 6 * (1 - t) + 2, 0, TAU); g.fill();
  }
});
const nadeGeo = new THREE.SphereGeometry(0.18, 12, 8), nadeMat = mat(0x1a0d2a, { emissive: 0xb36bff, emissiveIntensity: 1.4 });
const coreMat = new THREE.MeshBasicMaterial({ color: 0x050008 });
function throwNade() {
  if (G.state !== 'play' || P.dead || P.nades <= 0) return;
  P.nades--; Sfx.nadeThrow();
  let tx = P.aimX, tz = P.aimZ;
  if (touch.on || Math.hypot(tx - P.x, tz - P.z) < 1) { tx = P.x + Math.sin(P.aim) * 9; tz = P.z + Math.cos(P.aim) * 9; }
  let dx = tx - P.x, dz = tz - P.z; const d = Math.hypot(dx, dz) || 1;
  if (d > 14) { tx = P.x + dx / d * 14; tz = P.z + dz / d * 14; }
  const T = 0.6, y0 = 1.4;
  const m = new THREE.Mesh(nadeGeo, nadeMat); m.position.set(P.x, y0, P.z); scene.add(m);
  nades.push({ m, x: P.x, y: y0, z: P.z, vx: (tx - P.x) / T, vz: (tz - P.z) / T, vy: (-y0 + 10 * T * T) / T, phase: 'fly', t: 0 });
}
function startPull(n) {
        n.phase = 'pull'; n.T = n.T || 1.6; n.t = n.T; n.y = 0.6; Sfx.hum();
        const fx = new THREE.Group();
        const disc = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: swirlTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
        disc.scale.setScalar(n.r ? n.r * 2.6 : 12); disc.position.y = 0.12; fx.add(disc);
        const core = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 12), coreMat); core.position.y = 0.9; fx.add(core);
        const halo = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.06, 8, 32), new THREE.MeshBasicMaterial({ color: 0xc46bff })); halo.position.y = 0.9; halo.rotation.x = Math.PI / 2; fx.add(halo);
        fx.position.set(n.x, 0, n.z); scene.add(fx); n.fx = fx; n.disc = disc; n.core = core; n.halo = halo;
        scene.remove(n.m);
        n.spot = { pos: new THREE.Vector3(n.x, 2, n.z), color: new THREE.Color(0xb36bff), intensity: 90, dist: 12, flicker: true };
        lightSpots.push(n.spot);
}
function clearNades() { for (const n of nades) { scene.remove(n.m); if (n.fx) scene.remove(n.fx); } nades.length = 0; }
function updateNades(dt) {
  for (let i = nades.length - 1; i >= 0; i--) {
    const n = nades[i];
    if (n.phase === 'orb') {
      n.t += dt; n.x += n.vx * dt; n.z += n.vz * dt; n.m.position.set(n.x, 1.2, n.z);
      if (Math.random() < 0.6) stardust(n.x, 1.2, n.z, 1, 0.2, 0.1, [0.8, 0.5, 1]);
      const touchAlien = zombies.some(zb => !zb.dead && Math.hypot(zb.x - n.x, zb.z - n.z) < zb.r + 0.45);
      if (touchAlien || n.t > 0.95 || blocked(n.x, n.z, 0.1)) { n.t = 0; startPull(n); }
      continue;
    }
    if (n.phase === 'fly') {
      n.vy -= 20 * dt; n.x += n.vx * dt; n.y += n.vy * dt; n.z += n.vz * dt;
      n.m.position.set(n.x, n.y, n.z); n.m.rotation.x += dt * 10;
      if (Math.random() < 0.5) stardust(n.x, n.y, n.z, 1, 0.3, 0.2);
      if (n.y <= 0.25) startPull(n);
    } else {
      n.t -= dt;
      const k = 1 - n.t / n.T;
      n.disc.rotation.y -= dt * 4; n.disc.material.opacity = 0.5 + k * 0.5;
      n.core.scale.setScalar(0.6 + k * 0.9); n.halo.scale.setScalar(0.8 + Math.sin(G.t * 20) * 0.08 + k * 0.6); n.halo.rotation.z += dt * 6;
      for (let j = 0; j < 3; j++) { const a = rand(0, TAU), r = rand(3, 6.5); stardust(n.x + Math.cos(a) * r, rand(0.3, 1.5), n.z + Math.sin(a) * r, 1, 0.2, 0); }
      for (const zb of [...zombies]) {
        const dx = n.x - zb.x, dz = n.z - zb.z, d = Math.hypot(dx, dz);
        if (d < (n.r ? n.r * 1.5 : 6.5) && d > 0.3) {
          if (n.weapon) zb.lastHit = n.weapon;
          const sp = zb.type === 'boss' ? 0 : (zb.type === 'brute' ? 2 : 5) * (1.2 - d / 6.5) + 1;
          zb.x += dx / d * sp * dt; zb.z += dz / d * sp * dt; resolveCircle(zb, zb.r); zb.state = 'chase';
          damageZombie(zb, 28 * dt * stat.dmg(), 0, 0, 0, true);
        }
      }
      if (n.t <= 0) {
        scene.remove(n.fx); n.fx.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material !== coreMat) o.material.dispose(); });
        const si = lightSpots.indexOf(n.spot); if (si >= 0) lightSpots.splice(si, 1);
        novaBlast({ x: n.x, z: n.z, r: n.r || 4.2, dmg: n.dmg || 130, col: 0xb36bff, big: true });
        nades.splice(i, 1);
      }
    }
  }
}

// ---------------------------------------------------------------- enemy projectiles + bombers
const orbs = [];
const orbMat = new THREE.SpriteMaterial({ map: glowTex, color: 0x7dffb0, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
const boltMat = new THREE.SpriteMaterial({ map: glowTex, color: 0xff4a3a, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
function spitOrb(x, z, dx, dz, mt = orbMat) {
  const s = new THREE.Sprite(mt); s.scale.setScalar(0.9); s.position.set(x, 1.4, z); scene.add(s);
  orbs.push({ s, x, z, vx: dx * 8, vz: dz * 8, t: 3 }); Sfx.spit();
}
function updateOrbs(dt) {
  for (let i = orbs.length - 1; i >= 0; i--) {
    const o = orbs[i]; o.t -= dt; o.x += o.vx * dt; o.z += o.vz * dt;
    o.s.position.set(o.x, 1.3 + Math.sin(o.t * 12) * 0.08, o.z);
    if (Math.random() < 0.6) stardust(o.x, 1.3, o.z, 1, 0.3, 0.2, [0.45, 1, 0.65]);
    let gone = o.t <= 0 || blocked(o.x, o.z, 0);
    if (!gone && Math.hypot(P.x - o.x, P.z - o.z) < 0.65) { hurtPlayer(12); gone = true; }
    if (gone) { stardust(o.x, 1.2, o.z, 10, 2, 1.5, [0.45, 1, 0.65]); scene.remove(o.s); orbs.splice(i, 1); }
  }
}
function bomberBlast(zb) {
  zb.blown = true; removeZombie(zb); disposeHumanoid(zb.h);
  addDecal(zb.x, zb.z, 2.6); G.kills++;
  novaBlast({ x: zb.x, z: zb.z, r: 3, dmg: 90, col: 0xff5ad0, hurtsPlayer: 28 });
  dropMotes(zb.x, zb.z, 5, 3, 2);
}
const spdNowTrail = zb => !zb.attacking && zb.state === 'chase' && Math.random() < 0.5;

// ---------------------------------------------------------------- gravity fields (fixed map zones)
const FIELDS = STATION ? [{ x: 0, z: -38, r: 6.5 }, { x: 27, z: -7, r: 4.5 }] : [[5.5, -48], [-4, -95], [5, -140], [-2, -186]].filter(f => f[1] > Z_END + 16 && (MODE !== 'mission' || f[1] < -60)).map(([x, z]) => ({ x, z, r: 4.2 }));
const fieldAt = (x, z) => FIELDS.some(f => (x - f.x) ** 2 + (z - f.z) ** 2 < f.r * f.r);
const fieldTex = canvasTex(256, 256, (g) => {
  g.translate(128, 128);
  for (let k = 0; k < 5; k++) { g.strokeStyle = `rgba(150,140,255,${0.5 - k * 0.08})`; g.lineWidth = 3; g.setLineDash([12, 10]); g.beginPath(); g.arc(0, 0, 120 - k * 22, 0, TAU); g.stroke(); }
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, 128); gr.addColorStop(0, 'rgba(120,110,255,.35)'); gr.addColorStop(1, 'rgba(120,110,255,0)'); g.fillStyle = gr; g.fillRect(-128, -128, 256, 256);
});
const floaters = [];
for (const f of FIELDS) {
  const disc = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: fieldTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  disc.scale.setScalar(f.r * 2); disc.position.set(f.x, 0.09, f.z); scene.add(disc); f.disc = disc;
  lightSpots.push({ pos: new THREE.Vector3(f.x, 1.5, f.z), color: new THREE.Color(0x8a7aff), intensity: 30, dist: 9 });
  for (let i = 0; i < 14; i++) {
    const a = rand(0, TAU), r = rand(0.5, f.r - 0.4);
    const m = new THREE.Mesh(pick([new THREE.BoxGeometry(0.4, 0.04, 0.3), new THREE.DodecahedronGeometry(0.14, 0), new THREE.ConeGeometry(0.12, 0.35, 6)]), mat(pick(STATION ? [0x5a6276, 0x3a4256, 0xff8a2a, 0xc8ccd4] : [0x8a6a48, 0x5c5a56, 0xff6a1a, 0xc9c4b4])));
    m.position.set(f.x + Math.cos(a) * r, 0.5, f.z + Math.sin(a) * r); scene.add(m);
    floaters.push({ m, base: rand(0.4, 2.2), ph: rand(0, TAU), spin: rand(-1, 1) });
  }
}
function updateFields(dt) {
  for (const f of FIELDS) f.disc.rotation.y += dt * 0.3;
  for (const fl of floaters) { fl.m.position.y = fl.base + Math.sin(G.t * 0.9 + fl.ph) * 0.35; fl.m.rotation.x += dt * fl.spin; fl.m.rotation.y += dt * fl.spin * 0.7; }
}

// ---------------------------------------------------------------- map events: meteor shower, blackout, rifts, supply drop
const meteors = [], rifts = [];
const warnMat = new THREE.MeshBasicMaterial({ color: 0xff3d3d, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
function resetEvents() {
  G.eventT = MODE === 'survival' ? 35 : 55; G.lastEvent = ''; G.blackout = 0; G.meteorT = 0; G.riftT = 3;
  hemi.intensity = 0.85; for (const lp of lampPools) lp.visible = true; for (const hs of holoSigns) hs.sign.visible = hs.sg.visible = true;
  for (const m of meteors) { scene.remove(m.warn); scene.remove(m.rock); } meteors.length = 0;
  for (const r of rifts) closeRift(r, false); rifts.length = 0;
  for (const o of orbs) scene.remove(o.s); orbs.length = 0;
}
function startEvent(kind) {
  G.lastEvent = kind;
  if (kind === 'meteor') { G.meteorT = 9; popup('METEOR SHOWER', '#ff6a3d'); Sfx.alarm(); }
  if (kind === 'blackout') { G.blackout = 16; popup('BLACKOUT', '#c46bff'); Sfx.power(true); }
  if (kind === 'rift') spawnRift();
  if (kind === 'supply') supplyDrop();
}
function updateEvents(dt) {
  G.eventT -= dt;
  if (G.eventT <= 0 && (tier() >= 1 || MODE !== 'mission')) {
    G.eventT = MODE === 'survival' ? rand(40, 60) : rand(60, 90);
    const opts = ['meteor', 'blackout', 'rift', 'supply'].filter(k => k !== G.lastEvent && !(k === 'rift' && MODE === 'rifts') && !(STATION && (k === 'meteor' || k === 'rift')));
    startEvent(pick(opts));
  }
  // meteor shower
  if (G.meteorT > 0) {
    G.meteorT -= dt;
    if (Math.random() < dt * 2.6) {
      const a = rand(0, TAU), r = rand(1, 11), x = clamp(P.x + Math.cos(a) * r, -11.5, 11.5), z = P.z + Math.sin(a) * r - 2;
      const warn = new THREE.Mesh(new THREE.RingGeometry(0.2, 2.5, 32).rotateX(-Math.PI / 2), warnMat.clone()); warn.position.set(x, 0.1, z); scene.add(warn);
      const rock = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xff8a3d, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      rock.scale.setScalar(1.6); scene.add(rock);
      meteors.push({ x, z, t: 1.3, warn, rock, sx: x + 10, sz: z - 6 });
    }
  }
  for (let i = meteors.length - 1; i >= 0; i--) {
    const m = meteors[i]; m.t -= dt;
    const k = 1 - m.t / 1.3;
    m.warn.material.opacity = 0.3 + 0.4 * Math.abs(Math.sin(G.t * 12)); m.warn.scale.setScalar(1.15 - k * 0.15);
    m.rock.position.set(lerp(m.sx, m.x, k), lerp(24, 0.5, k), lerp(m.sz, m.z, k));
    if (Math.random() < 0.7) stardust(m.rock.position.x, m.rock.position.y, m.rock.position.z, 1, 0.2, 0.2, [1, 0.5, 0.2]);
    if (m.t <= 0) {
      scene.remove(m.warn); m.warn.material.dispose(); scene.remove(m.rock); m.rock.material.dispose(); meteors.splice(i, 1);
      Sfx.impact(); addDecal(m.x, m.z, 2.2);
      novaBlast({ x: m.x, z: m.z, r: 2.5, dmg: 120, col: 0xff6a2a, hurtsPlayer: 30 });
    }
  }
  // blackout
  if (G.blackout > 0) {
    G.blackout -= dt;
    const dark = G.blackout > 0;
    hemi.intensity = dark ? 0.3 : 0.85;
    for (const lp of lampPools) lp.visible = !dark;
    for (const hs of holoSigns) hs.sign.visible = hs.sg.visible = !dark || Math.random() < 0.02;
    if (!dark) { popup('POWER RESTORED', '#3fd0ff'); Sfx.power(false); }
  }
  // rifts
  for (const rf of rifts) {
    rf.t += dt; rf.spawnT -= dt;
    rf.disc.rotation.z += dt * 3; rf.ring.rotation.z -= dt * 2; rf.ring.scale.setScalar(1 + Math.sin(rf.t * 5) * 0.06);
    if (rf.spawnT <= 0 && rf.left > 0 && zombies.length < 40) {
      rf.spawnT = 2.6; rf.left--;
      spawnZombie(rf.x + rand(-0.6, 0.6), rf.z + 0.8, pickType(), true);
      stardust(rf.x, 1.2, rf.z, 14, 2, 1.5, [0.8, 0.45, 1]);
    }
    if (Math.random() < dt * 20) stardust(rf.x + rand(-1, 1), rand(0.3, 2.2), rf.z, 1, 0.5, 0.3, [0.8, 0.45, 1]);
  }
}
function spawnRift(hunt = false) {
  for (let k = 0; k < 30; k++) {
    const x = rand(-8, 8);
    const z = hunt ? clamp(P.z + (Math.random() < 0.5 ? -1 : 1) * rand(22, 46), Z_END + 12, Z_START - 12) : P.z - rand(13, 20);
    if (blocked(x, z, 1.5) || (hunt && Math.abs(z - P.z) < 15)) continue;
    const g = new THREE.Group();
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1.1, 32), new THREE.MeshBasicMaterial({ map: swirlTex, color: 0xd9a0ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.08, 8, 40), new THREE.MeshBasicMaterial({ color: 0xc46bff }));
    const core = new THREE.Mesh(new THREE.CircleGeometry(0.75, 24), new THREE.MeshBasicMaterial({ color: 0x08020f, side: THREE.DoubleSide }));
    g.add(core, disc, ring); g.position.set(x, 1.6, z); g.rotation.x = -0.6; scene.add(g);
    const spot = { pos: new THREE.Vector3(x, 2, z), color: new THREE.Color(0xc46bff), intensity: 90, dist: 14, flicker: true };
    lightSpots.push(spot);
    const pool = addPool(0xc46bff, 6, x, z, 0.4);
    rifts.push({ isRift: true, x, z, hp: hunt ? 380 + G.sealed * 130 : 320, g, disc, ring, spot, pool, t: 0, spawnT: 1, left: hunt ? 999 : 8, hunt });
    popup(hunt ? `RIFT ${G.sealed + 1}/${RIFT_GOAL} · SEAL IT` : 'A RIFT IS OPENING · SHOOT IT', '#c46bff'); Sfx.alarm();
    return;
  }
}
function damageRift(rf, d) {
  rf.hp -= d; stardust(rf.x, 1.6, rf.z, 3, 2, 1.5, [0.8, 0.45, 1]); Sfx.hit();
  rf.ring.material.color.setHex(0xffffff); setTimeout(() => rf.ring.material.color.setHex(0xc46bff), 60);
  if (rf.hp <= 0) closeRift(rf, true);
}
function closeRift(rf, reward) {
  const i = rifts.indexOf(rf); if (i >= 0) rifts.splice(i, 1);
  scene.remove(rf.g); scene.remove(rf.pool);
  const si = lightSpots.indexOf(rf.spot); if (si >= 0) lightSpots.splice(si, 1);
  if (!reward) return;
  novaBlast({ x: rf.x, z: rf.z, r: 4, dmg: 150, col: 0xc46bff, big: true });
  dropMotes(rf.x, rf.z, 20, 4, 3);
  P.nades = Math.min(5, P.nades + 1);
  if (rf.hunt) {
    G.sealed++; P.hp = Math.min(P.maxHp, P.hp + 25);
    popup(`RIFT SEALED ${G.sealed}/${RIFT_GOAL} · CHECKPOINT`, '#c46bff');
    if (G.sealed >= RIFT_GOAL) G.winT = 1.8; else saveCheckpoint();
  } else { G.rerolls++; popup('RIFT SEALED · +1 GRENADE · +1 REROLL', '#c46bff'); }
}
function supplyDrop() {
  let x = 0, z = P.z - 11;
  if (SPACE) x = P.x;
  for (let k = 0; k < 12 && blocked(x, z, 1); k++) { x = SPACE ? clamp(P.x + rand(-8, 8), -XW + 3, XW - 3) : rand(-8, 8); z = P.z - rand(8, 14); }
  const ship = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.7, 6), mat(0x2a2f40, { metalness: 0.7, roughness: 0.3 })); ship.add(hull);
  for (const sx of [-1, 1]) { const e = addGlow(0x3fd0ff, 2.2, 0, 0, 0, 0.9); scene.remove(e); e.position.set(sx * 1.2, 0, -3.1); ship.add(e); }
  ship.position.set(x - 30, 13, z); ship.rotation.y = Math.PI / 2; scene.add(ship);
  popup('SUPPLY DROP INCOMING', '#3fd0ff'); Sfx.ready();
  G.supply = { ship, x, z, t: 0, dropped: false };
}
function updateSupply(dt) {
  const s = G.supply; if (!s) return;
  s.t += dt; s.ship.position.x = -30 + s.t * 20;
  if (!s.dropped && s.ship.position.x >= s.x) {
    s.dropped = true;
    const p = addPickup('supply', s.x, s.z); p.g.position.y = 12; p.fall = true;
  }
  if (s.ship.position.x > 40) { scene.remove(s.ship); G.supply = null; }
}

// ---------------------------------------------------------------- Star Dash
const DASH_CD = CHAR.dashCd;
const maxDash = () => (hasBonus('comet') ? 2 : 1);
const ghosts = [];
const ghostMat = new THREE.MeshBasicMaterial({ color: 0x5fe8ff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false });
const ghostGeo = new THREE.CapsuleGeometry(0.3, 1.1, 4, 8);
let ghostT = 0;
function ghostFx() {
  ghostT -= 1; if (ghostT > 0) return; ghostT = 2;
  const m = new THREE.Mesh(ghostGeo, ghostMat.clone()); m.position.set(P.x, 0.9, P.z); scene.add(m); ghosts.push({ m, t: 0.3 });
}
function starDash() {
  if (G.state !== 'play' || P.dead || P.dashT > 0 || P.dashCharges <= 0) return;
  P.dashCharges--; if (P.dashCd <= 0) P.dashCd = DASH_CD;
  P.dashDir = P.lastMove || [Math.sin(P.aim), Math.cos(P.aim)];
  P.dashT = MOON ? 0.21 : 0.16; P.invT = Math.max(P.invT, 0.3);   // low gravity on the moon: ~30% further
  ringFx(P.x, P.z, 1.6, 0x3fd0ff); Sfx.dash(); stardust(P.x, 1, P.z, 14, 2, 2);
}

// ---------------------------------------------------------------- Lion Roar
const lionTex = canvasTex(512, 512, (g, w, h) => {
  g.translate(256, 256);
  const col = 'rgba(255,190,90,1)';
  g.strokeStyle = col; g.fillStyle = col; g.lineCap = 'round'; g.lineJoin = 'round';
  for (let i = 0; i < 28; i++) { // sun rays / mane
    const a = i / 28 * TAU, r0 = 120, r1 = i % 2 ? 200 : 245;
    g.beginPath(); g.moveTo(Math.cos(a - 0.07) * r0, Math.sin(a - 0.07) * r0); g.lineTo(Math.cos(a) * r1, Math.sin(a) * r1); g.lineTo(Math.cos(a + 0.07) * r0, Math.sin(a + 0.07) * r0); g.fill();
  }
  g.lineWidth = 9; g.beginPath(); g.arc(0, 8, 112, 0, TAU); g.stroke();
  g.lineWidth = 8;
  g.beginPath(); g.moveTo(-70, -95); g.lineTo(-88, -128); g.lineTo(-45, -108); g.stroke(); // ears
  g.beginPath(); g.moveTo(70, -95); g.lineTo(88, -128); g.lineTo(45, -108); g.stroke();
  g.beginPath(); g.moveTo(-62, -22); g.lineTo(-22, -10); g.moveTo(62, -22); g.lineTo(22, -10); g.stroke(); // brows/eyes
  g.beginPath(); g.ellipse(-40, -6, 14, 6, 0.25, 0, TAU); g.ellipse(40, -6, 14, 6, -0.25, 0, TAU); g.fill();
  g.beginPath(); g.moveTo(-18, 10); g.lineTo(0, 50); g.lineTo(18, 10); g.stroke(); // nose bridge
  g.beginPath(); g.moveTo(-22, 52); g.lineTo(22, 52); g.lineTo(0, 66); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(0, 66); g.lineTo(0, 78); g.moveTo(-36, 92); g.quadraticCurveTo(0, 74, 36, 92); g.stroke(); // mouth
  g.lineWidth = 4; for (const sx of [-1, 1]) for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(sx * 30, 64 + k * 8); g.lineTo(sx * 74, 56 + k * 14); g.stroke(); }
});
const lionMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: lionTex, color: 0xffc070, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
lionMesh.position.y = 0.4; scene.add(lionMesh);
const lionGlow = addGlow(0xffb347, 1, 0, -20, 0, 0);
const roarLight = new THREE.PointLight(0xffb347, 0, 30, 1.5); scene.add(roarLight);
let roarT = 1;
function lionRoar() {
  if (G.state !== 'play' || P.dead || G.roar < ROAR_NEED) return;
  G.roar = 0; G.roarSlow = 0.7; roarT = 0; G.flash = 1; P.invT = Math.max(P.invT, 1);
  lionMesh.position.x = P.x; lionMesh.position.z = P.z; lionGlow.position.set(P.x, 2, P.z);
  roarLight.position.set(P.x, 3, P.z); roarLight.intensity = 400;
  ringFx(P.x, P.z, CHAR.roarR, 0xffb347); setTimeout(() => ringFx(P.x, P.z, 7, 0xffe0a0), 90);
  stardust(P.x, 1, P.z, 140, 6, 8); G.shake = 0.8; Sfx.roar();
  for (const zb of [...zombies]) {
    const dx = zb.x - P.x, dz = zb.z - P.z, d = Math.hypot(dx, dz) || 1;
    if (d < CHAR.roarR) {
      const push = zb.type === 'boss' ? 0 : (CHAR.roarR - d) * 0.45;
      zb.x += dx / d * push; zb.z += dz / d * push; resolveCircle(zb, zb.r);
      zb.state = 'chase';
      damageZombie(zb, 160 * stat.dmg(), dx / d, dz / d, 0.5);
    }
  }
}
function updateRoarFx(dt) {
  if (roarT < 1) {
    roarT = Math.min(1, roarT + dt / 1.1);
    const e = 1 - Math.pow(1 - roarT, 3);
    lionMesh.scale.setScalar(3 + e * 15); lionMesh.material.opacity = roarT < 0.15 ? roarT / 0.15 : (1 - roarT) * 1.1;
    lionGlow.scale.setScalar(4 + e * 18); lionGlow.material.opacity = (1 - roarT) * 0.35;
  } else { lionMesh.material.opacity = 0; lionGlow.material.opacity = 0; }
  roarLight.intensity *= Math.pow(0.02, dt);
  G.flash = Math.max(0, G.flash - dt * 2.5); $('flash').style.opacity = G.flash * 0.55;
  for (let i = ghosts.length - 1; i >= 0; i--) { const gh = ghosts[i]; gh.t -= dt; gh.m.material.opacity = Math.max(0, gh.t / 0.3) * 0.5; if (gh.t <= 0) { scene.remove(gh.m); gh.m.material.dispose(); ghosts.splice(i, 1); } }
  goldMat.emissiveIntensity = 0.8 + Math.min(1, G.roar / ROAR_NEED) * (G.roar >= ROAR_NEED ? 1.6 + Math.sin(G.t * 6) * 0.8 : 0.6);
}

// ---------------------------------------------------------------- card effects: blasts, shockwave, burn, drones
const rings = [];
for (let i = 0; i < 8; i++) {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  m.position.y = 0.3; scene.add(m); rings.push({ m, t: 1, r: 1 });
}
let ringI = 0;
function ringFx(x, z, r, col) { const g = rings[ringI++ % rings.length]; g.m.position.x = x; g.m.position.z = z; g.m.material.color.setHex(col); g.t = 0; g.r = r; }
function updateRings(dt) {
  for (const g of rings) {
    if (g.t >= 1) { g.m.material.opacity = 0; continue; }
    g.t = Math.min(1, g.t + dt * 2.2);
    const e = 1 - Math.pow(1 - g.t, 3);
    g.m.scale.setScalar(0.2 + e * g.r); g.m.material.opacity = (1 - g.t) * 0.9;
  }
  blastLight.intensity *= Math.pow(0.002, dt);
}
const blastLight = new THREE.PointLight(0xff5ad0, 0, 14, 2); scene.add(blastLight);
function novaBlast(b) {
  if (b.hurtsPlayer && Math.hypot(P.x - b.x, P.z - b.z) < b.r + 0.3) hurtPlayer(b.hurtsPlayer);
  ringFx(b.x, b.z, b.r, b.col); stardust(b.x, 0.8, b.z, b.big ? 60 : 35, 4, 4);
  blastLight.position.set(b.x, 2, b.z); blastLight.color.setHex(b.col); blastLight.intensity = b.big ? 160 : 100;
  G.shake = Math.max(G.shake, b.big ? 0.45 : 0.25); Sfx.boom(b.big);
  for (const tk of tanks) if (!tk.dead && Math.hypot(tk.x - b.x, tk.z - b.z) < b.r + 0.4) blowTank(tk);   // chain reaction
  for (const ns of nests) if (!ns.dead && Math.hypot(ns.x - b.x, ns.z - b.z) < b.r + 0.8) damageNest(ns, b.dmg);
  for (const zb of [...zombies]) {
    const dx = zb.x - b.x, dz = zb.z - b.z, d = Math.hypot(dx, dz);
    if (d < b.r + zb.r) damageZombie(zb, b.dmg * stat.dmg(), dx / (d || 1), dz / (d || 1), 1.2);
  }
}
function updateBlasts(dt) {
  for (let i = G.blasts.length - 1; i >= 0; i--) {
    const b = G.blasts[i]; b.t -= dt;
    if (b.t <= 0) { G.blasts.splice(i, 1); novaBlast(b); }
  }
}
function shockwave(r, dmg) {
  ringFx(P.x, P.z, r, 0x38ffc8); stardust(P.x, 0.8, P.z, 30, 3, 5); G.shake = Math.max(G.shake, 0.3); Sfx.boom(false);
  for (const zb of [...zombies]) {
    const dx = zb.x - P.x, dz = zb.z - P.z, d = Math.hypot(dx, dz) || 1;
    if (d < r) { zb.x += dx / d * 2.5; zb.z += dz / d * 2.5; resolveCircle(zb, zb.r); damageZombie(zb, dmg, dx / d, dz / d, 0); }
  }
}
const drones = [];
const droneMat = new THREE.MeshStandardMaterial({ color: 0x332211, emissive: 0xffb347, emissiveIntensity: 1.4, metalness: 0.8, roughness: 0.3 });
function updateDrones(dt) {
  while (drones.length < pk('turret') + CHAR.drones) {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), droneMat));
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.025, 6, 24), new THREE.MeshBasicMaterial({ color: 0x3fd0ff })); ring.rotation.x = Math.PI / 2.5; g.add(ring);
    scene.add(g); drones.push({ g, t: 0.5 + drones.length * 0.7, a: drones.length * Math.PI });
  }
  while (drones.length > pk('turret') + CHAR.drones) scene.remove(drones.pop().g);
  for (const d of drones) {
    d.a += dt * 1.6;
    const x = P.x + Math.cos(d.a) * 1.3, z = P.z + Math.sin(d.a) * 1.3;
    d.g.position.set(x, 2.1 + Math.sin(G.t * 3 + d.a) * 0.1, z); d.g.rotation.y += dt * 3;
    d.t -= dt; if (d.t > 0 || P.dead) continue;
    let best = 14, tgt = null;
    for (const zb of zombies) { const dd = Math.hypot(zb.x - x, zb.z - z); if (dd < best && zb.state === 'chase') { best = dd; tgt = zb; } }
    if (!tgt) { d.t = 0.2; continue; }
    const dx = (tgt.x - x) / best, dz = (tgt.z - z) / best;
    let blockedShot = false; for (const o of obstacles) if (rayAABB(x, z, dx, dz, o) < best) { blockedShot = true; break; }
    if (blockedShot) { d.t = 0.2; continue; }
    d.t = 1.5; tracer(x, z, tgt.x, tgt.z); Sfx.zap();
    damageZombie(tgt, 30 * stat.dmg(), dx, dz, 0.1);
  }
}
let ptN = 0;
function popText(text, x, z, color, small = false) {
  if (small && ptN > 16) return;
  ptN++; setTimeout(() => ptN--, 700);
  const v = new THREE.Vector3(x + (small ? rand(-0.4, 0.4) : 0), 2, z).project(camera);
  const el = document.createElement('div'); el.className = small ? 'ptext sm' : 'ptext'; el.textContent = text; el.style.color = color;
  el.style.left = ((v.x + 1) / 2 * innerWidth) + 'px'; el.style.top = ((1 - v.y) / 2 * innerHeight) + 'px';
  document.body.appendChild(el); setTimeout(() => el.remove(), 700);
}

// ---------------------------------------------------------------- flow
function popup(text, color = '#fff') {
  const el = $('popup'); el.textContent = text; el.style.color = color; el.style.opacity = 1; G.popupT = 2.2;
}
function show(id) { for (const s of ['title', 'hub', 'pause', 'dead', 'win', 'cards']) $(s).classList.toggle('hidden', s !== id); }
// ---------------------------------------------------------------- star cards UI
const LINE_STARS = {
  leo: [[10, 40], [30, 18], [55, 22], [72, 44], [52, 60]],
  comet: [[12, 58], [34, 44], [54, 32], [76, 14]],
  aegis: [[42, 8], [70, 26], [62, 60], [22, 60], [14, 26]],
  polaris: [[42, 6], [42, 34], [16, 46], [68, 46], [42, 66]],
  nova: [[42, 36], [42, 6], [72, 36], [42, 66], [12, 36]],
};
function starSvg(line, w = 84, h = 72, lit = 99) {
  const pts = LINE_STARS[line], col = LINES[line].color;
  const path = pts.map((p, i) => (i ? 'L' : 'M') + p[0] + ' ' + p[1]).join(' ');
  const dots = pts.map((p, i) => `<circle cx="${p[0]}" cy="${p[1]}" r="${i < lit ? 3.6 : 2.4}" fill="${i < lit ? col : 'rgba(255,255,255,.35)'}"/>`).join('');
  return `<svg viewBox="0 0 84 72" width="${w}" height="${h}"><path d="${path}" fill="none" stroke="${col}" stroke-width="1.4" stroke-opacity=".55"/>${dots}</svg>`;
}
function linesHtml() {
  return Object.entries(LINES).map(([k, L]) => {
    const n = Math.min(3, lineCount(P.perks, k)), on = hasBonus(k);
    return `<div class="lineTag${on ? ' on' : ''}" style="--lc:${L.color}"><b>${L.name}</b><span>${'●'.repeat(n)}${'○'.repeat(3 - n)}</span></div>`;
  }).join('');
}
function openCards() {
  G.hand = drawCards(P.perks, P.owned);
  if (!G.hand.length) { G.pendingCards = 0; P.hp = P.maxHp; return; }
  G.state = 'cards'; mouse.down = false;
  renderCards(); show('cards'); Sfx.card();
}
function renderCards() {
  $('cardsTitle').textContent = `LEVEL ${P.lvl} · CHOOSE A STAR CARD`;
  $('hand').innerHTML = G.hand.map((c, i) => {
    const have = pk(c.id), L = LINES[c.line];
    const pips = Array.from({ length: c.max }, (_, j) => j < have ? '●' : j === have ? '<i>●</i>' : '○').join('');
    return `<button class="card r-${c.rarity}" data-i="${i}" style="--lc:${L.color};--d:${i * 0.08}s">
      <span class="ckey">${i + 1}</span><span class="crar">${c.rarity.toUpperCase()}</span>
      <div class="cicon">${starSvg(c.line)}</div>
      <div class="cline">${L.name}</div>
      <h3>${c.name}</h3><p>${c.text}</p>
      <div class="pips">${pips}</div>
    </button>`;
  }).join('');
  $('hand').querySelectorAll('.card').forEach(b => b.addEventListener('click', () => chooseCard(+b.dataset.i)));
  $('lines').innerHTML = linesHtml();
  $('rerollBtn').textContent = `Reroll (${G.rerolls})`;
  $('rerollBtn').disabled = G.rerolls <= 0;
}
function rerollCards() {
  if (G.state !== 'cards' || G.rerolls <= 0) return;
  G.rerolls--; G.hand = drawCards(P.perks, P.owned); renderCards(); Sfx.click();
}
function chooseCard(i) {
  if (G.state !== 'cards' || !G.hand[i]) return;
  const c = G.hand[i];
  P.perks[c.id] = pk(c.id) + 1;
  if (c.id === 'skin') { P.maxHp += 25; P.hp += 25; }
  G.pendingCards--; P.invT = 1;
  show(null); G.state = 'play';
  const line = c.line;
  if (lineCount(P.perks, line) >= 3 && !hasBonus(line)) { P.bonus.push(line); showConstellation(line); }
  else { Sfx.card(); popup(c.name.toUpperCase(), LINES[c.line].color); }
  if (G.pendingCards > 0) G.slowT = 0.25;
}
function showConstellation(line) {
  const L = LINES[line], el = $('constel');
  el.style.setProperty('--lc', L.color);
  el.innerHTML = `${starSvg(line, 220, 188)}<h2>${L.name} · ${L.bonus}</h2><p>${L.bonusText}</p>`;
  el.classList.remove('hidden', 'play'); void el.offsetWidth; el.classList.add('play');
  Sfx.constellation(); stardust(P.x, 1.5, P.z, 60, 5, 3);
  clearTimeout(G.constelT); G.constelT = setTimeout(() => el.classList.add('hidden'), 2600);
}
$('rerollBtn').addEventListener('click', rerollCards);
function start() {
  Sfx.init(); if ((G.state === 'title' || G.state === 'hub')) G.blend = 1; G.state = 'play'; show(null); $('hud').classList.remove('hidden');
  popup(DAILY ? 'DAILY RUN · SURVIVE' : STATION ? (CARRY ? 'DOCKED · HACK 3 AIRLOCKS' : 'RING STATION · HACK 3 AIRLOCKS') : MOON ? (CARRY ? 'TOUCHDOWN · POWER 4 BEACONS' : 'LUNAR GATE · POWER 4 BEACONS') : MODE === 'mission' ? 'FIND 5 STAR CORES' : MODE === 'rifts' ? `SEAL ${RIFT_GOAL} RIFTS` : 'SURVIVE', '#3fd0ff');
  if (SAVE.music) Sfx.startMusic();
}
function bankDust(won) {
  if (G.banked) return G.bankedDust;
  G.banked = true;
  let d = G.kills + tier() * 20 + (won ? 150 : 0) + (MODE === 'survival' ? Math.floor(elapsed() / 6) : 0);
  d = Math.round(d * SUP_DUST());
  SAVE.dust += d; SAVE.runs++;
  if (won && !DAILY) { SAVE.wins[SAVE.sel.map] = (SAVE.wins[SAVE.sel.map] || 0) + 1; const t = Math.floor(elapsed()); if (MODE !== 'survival' && (!SAVE.best[SAVE.sel.map] || t < SAVE.best[SAVE.sel.map])) SAVE.best[SAVE.sel.map] = t; }
  storeSave(SAVE); G.bankedDust = d;
  return d;
}
const SUP_DUST = () => (SAVE.supporter ? 1.1 : 1);   // Supporter Pack: +10% stardust and +1 reroll, no combat power
const previewDust = () => Math.round((G.kills + tier() * 20 + (MODE === 'survival' ? Math.floor(elapsed() / 6) : 0)) * SUP_DUST());
function startFinale() {
  G.finale = true; saveCheckpoint(); spawnBoss();
  for (let i = 0; i < 2; i++) spawnGroup(5);
}
function spawnBoss() {
  let x = STATION ? -9 : MODE === 'mission' ? EVAC.x - 3 : clamp(P.x + 8, -9, 9), z = STATION ? -114 : MODE === 'mission' ? EVAC.z - 10 : clamp(P.z - 14, Z_END + 6, Z_START - 6);
  for (let k = 0; k < 12 && blocked(x, z, 1.3); k++) { x = rand(-8, 8); z = clamp(z + 1, Z_END + 5, Z_START - 5); }
  G.boss = spawnZombie(x, z, 'boss', true);
  popup(BOSS_NAME, BOSS_CSS); Sfx.roar(); G.shake = 0.6; ringFx(x, z, 6, BOSS_COL);
}
const slamMat = new THREE.MeshBasicMaterial({ color: 0xff3d6a, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
function bossAI(zb, dt, d, dx, dz) {
  zb.slamCd -= dt; zb.volleyCd -= dt;
  if (zb.slamT > 0) {
    zb.slamT -= dt; zb.warn.material.opacity = 0.25 + 0.4 * Math.abs(Math.sin(G.t * 14));
    zb.h.armL.rotation.x = zb.h.armR.rotation.x = -3;
    if (zb.slamT <= 0) {
      scene.remove(zb.warn); zb.warn.material.dispose(); zb.warn = null;
      Sfx.impact(); G.shake = Math.max(G.shake, 0.7); ringFx(zb.x, zb.z, 7, 0xff3d6a); stardust(zb.x, 0.5, zb.z, 50, 4, 7, [1, 0.3, 0.45]);
      if (Math.hypot(P.x - zb.x, P.z - zb.z) < 7) hurtPlayer(38);
    }
    return true;
  }
  if (zb.slamCd <= 0 && d < 8.5) {
    zb.slamCd = 5.5; zb.slamT = 1.15; Sfx.fuse();
    zb.warn = new THREE.Mesh(new THREE.RingGeometry(0.3, 7, 48).rotateX(-Math.PI / 2), slamMat.clone()); zb.warn.position.set(zb.x, 0.11, zb.z); scene.add(zb.warn);
    return true;
  }
  if (zb.volleyCd <= 0) {
    zb.volleyCd = zb.hp < zb.maxHp * 0.5 ? 4 : 6;
    const base = Math.atan2(dx, dz);
    for (let i = 0; i < 9; i++) { const a = base + (i - 4) * 0.22; spitOrb(zb.x + Math.sin(a) * 1.4, zb.z + Math.cos(a) * 1.4, Math.sin(a), Math.cos(a)); }
  }
  if (STATION && !zb.laid && zb.hp < zb.maxHp * 0.75) {   // the Hive Queen lays fresh nests around her
    zb.laid = true; popup('THE HIVE QUEEN LAYS EGGS', BOSS_CSS); Sfx.alarm();
    for (let k = 0; k < 2; k++) { const a = rand(0, TAU), x = zb.x + Math.cos(a) * 4.5, z = zb.z + Math.sin(a) * 4.5; if (!blocked(x, z, 1)) buildNest(x, z); }
  }
  if (!zb.summoned && zb.hp < zb.maxHp * 0.5) {
    zb.summoned = true; popup(`${BOSS_NAME} CALLS THE ${SPACE ? 'SWARM' : 'HOLLOWS'}`, BOSS_CSS); Sfx.alarm();
    if (MOON) startEvent('meteor');   // the Warden pulls rocks down from the sky
    if (STATION) startEvent('blackout');   // the Queen cuts the station lights
    for (let i = 0; i < 7; i++) { const a = i / 7 * TAU, x = zb.x + Math.cos(a) * 3.5, z = zb.z + Math.sin(a) * 3.5; if (!blocked(x, z, 0.5)) spawnZombie(x, z, pickType(), true); }
  }
  return false;
}
function updateMode(dt) {
  if (MODE === 'survival') {
    const w = tier() + 1;
    if (w !== G.wave) { G.wave = w; popup(`WAVE ${w}`, '#ff6a3d'); Sfx.alarm(); spawnGroup(4 + w); spawnGroup(3 + w); }
    if (!G.bossSpawned && G.time < 150) { G.bossSpawned = true; spawnBoss(); }
  } else if (MODE === 'rifts') {
    if (!rifts.length && G.sealed < RIFT_GOAL && G.winT <= 0) { G.riftT -= dt; if (G.riftT <= 0) { G.riftT = 2.5; spawnRift(true); } }
  }
  if (CHAR.nadeRegen && P.nades < 5) { G.nadeT += dt; if (G.nadeT >= CHAR.nadeRegen) { G.nadeT = 0; P.nades++; popText('+GRENADE', P.x, P.z, '#c46bff'); } }
  Sfx.intensity = Math.min(1, zombies.length / 28) * 0.7 + (G.boss ? 0.3 : 0);
}
function pause() { G.state = 'pause'; show('pause'); mouse.down = false; }
function resume() { G.state = 'play'; show(null); }
function die(title, sub) {
  P.dead = true; G.state = 'dying'; G.deadT = 0; mouse.down = false;
  $('deadTitle').textContent = title; $('deadSub').textContent = sub;
  $('deadDust').textContent = `✦ ${previewDust()} stardust if you leave now`;
  if (DAILY) dailyEnd(false, 'deadBoard');
}
function dailyEnd(won, id) {
  const secs = Math.min(Math.floor(elapsed()), MISSION_TIME), kills = G.kills, score = scoreOf(kills, secs, won);
  const p = me(SAVE), best = p.best[DAY] || 0, el = $(id);
  if (score > best) p.best[DAY] = score;
  storeSave(SAVE);
  const head = extra => `<h4>DAILY RUN · SCORE ${score}${extra}</h4>`;
  el.classList.remove('hidden'); el.innerHTML = head(best && score > best ? ' · NEW BEST' : '') + '<p class="bmsg">Sending to the board…</p>';
  submitRun(SAVE, DAY, kills, secs, won).then(d => { el.innerHTML = head(d.you ? ` · RANK ${d.you.rank}` : '') + boardHtml(d, nameOf(p.name)); });
}
const NEXT_MAP = { avenue: 'moon', moon: 'station' };   // after a win: fly on to the next level with this run
function win() {
  G.state = 'win'; show('win'); mouse.down = false;
  const t = Math.floor(elapsed()), d = bankDust(true);
  $('winSub').textContent = `${MAP.name} · ${MAP.modeName} COMPLETE`;
  $('winTitle').textContent = MODE === 'survival' ? 'SURVIVED' : MODE === 'rifts' ? 'RIFTS SEALED' : STATION ? 'STATION SECURED' : MOON ? 'MOON CLEARED' : 'EVACUATED';
  $('winStats').innerHTML = `${G.kills} kills · LV.${P.lvl} · ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}<br><b class="dust">+${d} ✦ stardust</b>`
    + (STATION ? '<br><small>The starship flies on into deep space. More levels are coming.</small>' : '');
  // after Neon Avenue: fly on to level 2 with this run's fighter, level, cards and weapons
  const next = !DAILY && NEXT_MAP[SAVE.sel.map];
  $('nextBtn').classList.toggle('hidden', !next);
  if (next) { $('nextBtn').textContent = `FLY ON · ${MAPS[next].modeName}`; $('nextBtn').dataset.next = next; }
  if (next) try { sessionStorage.setItem('stardust.carry', JSON.stringify({ maxHp: P.maxHp, lvl: P.lvl, xp: P.xp, owned: P.owned, cur: P.cur, ammo: P.ammo,
    perks: P.perks, bonus: P.bonus, rerolls: G.rerolls, novaKills: G.novaKills, roar: G.roar, wkills: P.wkills, nades: P.nades })); } catch (e) {}
  Sfx.constellation();
  if (DAILY) dailyEnd(true, 'winBoard');
}
const goHash = () => 'go=' + [SAVE.sel.char, SAVE.sel.map, SAVE.sel.secondary || ''].join(',');
function restart() { if (G.state !== 'title' && G.state !== 'hub') bankDust(false); try { location.hash = DAILY ? 'daily' : goHash(); } catch (e) {} location.reload(); }
function toHub() { bankDust(false); try { sessionStorage.removeItem('stardust.carry'); } catch (e) {} try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {} location.reload(); }
document.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', () => {
  Sfx.init(); const a = b.dataset.act;
  if (a === 'resume') resume();
  if (a === 'retry') { loadCheckpoint(); resume(); popup('CHECKPOINT', '#3fd0ff'); }
  if (a === 'restart') restart();
  if (a === 'hub') toHub();
}));
// install as an app (Android/desktop Chrome offer this; on iPhone it is Share > Add to Home Screen)
let installEvt = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('installBtn').classList.remove('hidden'); });
$('installBtn').addEventListener('click', () => { if (!installEvt) return; installEvt.prompt(); installEvt.userChoice.finally(() => { installEvt = null; $('installBtn').classList.add('hidden'); }); });
$('nextBtn').addEventListener('click', () => {
  Sfx.init(); SAVE.sel.map = $('nextBtn').dataset.next || 'moon'; storeSave(SAVE);
  try { location.hash = goHash(); } catch (e) {} location.reload();
});
$('startBtn').addEventListener('click', () => { Sfx.init(); if (IS_TOUCH) goFullscreen(); openHub(); });
// ---------------------------------------------------------------- hub: character, armory, map
const hex = n => '#' + n.toString(16).padStart(6, '0');
const mapLocked = k => !!MAPS[k].unlock && !SAVE.wins[MAPS[k].unlock] && !DEV;
let hubBoard = null;
function openHub() {
  G.state = 'hub'; me(SAVE); storeSave(SAVE); hubBoard = null; renderHub(); show('hub');
  fetchBoard(SAVE, DAY).then(d => { hubBoard = d; renderDaily(); });
}
function renderDaily() {
  const c = CHARS[dailyChar(DAY)], best = me(SAVE).best[DAY], my = nameOf(me(SAVE).name);
  $('hubDaily').innerHTML = `<button class="hcard daily" data-daily="1" style="--lc:#ffb347"><em>TODAY · ${DAY} (UTC)</em><b>DAILY RUN</b>
    <p>The same city and the same card draws for everyone today. ${c.name} with a basic Pulse Pistol, no upgrades. Survive 8:00 on ${MAPS.docks.name}.</p>
    <span class="tag">${best ? `YOUR BEST TODAY · ${best}` : 'SCORE = KILLS ×10 + SECONDS ×5 + 1000 FOR SURVIVING'}</span></button>
    <div class="dboard"><h4>TODAY'S TOP 10 <small>you play as <b>${my}</b></small> <button id="nameBtn" class="mini">new name</button></h4>${hubBoard ? boardHtml(hubBoard, my) : '<p class="bmsg">Loading today\'s board…</p>'}</div>`;
}
function renderHub() {
  renderDaily();
  $('hubDust').textContent = SAVE.dust;
  $('hubChars').innerHTML = Object.entries(CHARS).map(([k, c]) => {
    const own = SAVE.chars[k], sel = SAVE.sel.char === k;
    return `<button class="hcard${sel ? ' sel' : ''}${own ? '' : ' locked'}" data-char="${k}" style="--lc:${hex(c.look.accent)}"><em>${c.title}</em><b>${c.name}</b><p>${c.text}</p><span class="tag">${own ? (sel ? 'SELECTED' : 'SELECT') : '✦ ' + c.cost}</span></button>`;
  }).join('');
  $('hubArms').innerHTML = ORDER.filter(k => SAVE.weapons[k]).map(k => {
    const a = SAVE.weapons[k], w = WEAPONS[k], eq = SAVE.sel.secondary === k;
    let btns;
    if (!a.own) btns = `<button data-buy="${k}">UNLOCK ✦ ${ARMORY[k].cost}</button>`;
    else btns = (a.lvl < MAX_UP ? `<button data-up="${k}">UPGRADE ✦ ${upCost(k, a.lvl)}</button>` : '<button disabled>MAX</button>')
      + (k === 'pistol' ? '<button disabled>SIDEARM</button>' : `<button data-eq="${k}" class="${eq ? 'on' : ''}">${eq ? 'EQUIPPED' : 'EQUIP'}</button>`);
    return `<div class="arow${a.own ? '' : ' locked'}" style="--lc:${hex(w.col)}"><div class="ainfo"><b>${w.name}</b><span class="pips">${'●'.repeat(a.lvl)}${'○'.repeat(MAX_UP - a.lvl)}</span><small>${a.own ? `+${a.lvl * 10}% damage · +${a.lvl * 6}% magazine` : 'Locked · can still be found in crates'}</small></div><div class="abtns">${btns}</div></div>`;
  }).join('');
  $('hubMaps').innerHTML = Object.entries(MAPS).map(([k, m]) => {
    const b = SAVE.best[k], lock = mapLocked(k);
    return `<button class="hcard map${SAVE.sel.map === k ? ' sel' : ''}${lock ? ' locked' : ''}" data-map="${k}" style="--lc:${hex(m.theme.lampA)}"><em>${m.modeName}</em><b>${m.name}</b><p>${m.text}</p><span class="tag">${lock ? `🔒 WIN ${MAPS[m.unlock].name} TO UNLOCK` : SAVE.wins[k] ? `CLEARED ×${SAVE.wins[k]}${b ? ` · BEST ${Math.floor(b / 60)}:${String(b % 60).padStart(2, '0')}` : ''}` : 'NOT CLEARED'}</span></button>`;
  }).join('');
  $('musicBtn').textContent = SAVE.music ? 'MUSIC ON' : 'MUSIC OFF';
  const tagFor = (it, own, sel) => sel ? 'EQUIPPED' : own ? 'EQUIP' : it.supporter ? 'SUPPORTER PACK' : '✦ ' + it.cost;
  $('hubStyle').innerHTML = Object.entries(JACKETS).map(([k, j]) => {
    const own = !j.supporter || SAVE.supporter, sel = SAVE.cos.jacket === k;
    return `<button class="hcard sm${sel ? ' sel' : ''}${own ? '' : ' locked'}" data-jacket="${k}" style="--lc:${hex((j.look || CHAR.look).accent)}"><em>JACKET</em><b>${j.name}</b><p>${j.text}</p><span class="tag">${tagFor(j, own, sel)}</span></button>`;
  }).join('') + Object.entries(TRAILS).map(([k, t]) => {
    const own = t.supporter ? SAVE.supporter : t.cost ? SAVE.trails[k] : true, sel = SAVE.cos.trail === k;
    const c = t.col ? `rgb(${t.col.map(v => Math.round(v * 255)).join(',')})` : '#8a93a8';
    return `<button class="hcard sm${sel ? ' sel' : ''}${own ? '' : ' locked'}" data-trail="${k}" style="--lc:${c}"><em>TRAIL</em><b>${t.name}</b><p>${t.text}</p><span class="tag">${tagFor(t, own, sel)}</span></button>`;
  }).join('');
  $('supBox').classList.toggle('owned', SAVE.supporter);
  $('supState').textContent = SAVE.supporter ? '★ SUPPORTER · +10% stardust · +1 reroll · thank you!' : 'Supporter Pack: 2 jackets, 2 trails, +10% stardust and +1 card reroll per run.';
  $('supLink').classList.toggle('hidden', !SUPPORTER_URL || SAVE.supporter); if (SUPPORTER_URL) $('supLink').href = SUPPORTER_URL;
  $('supBadge').classList.toggle('hidden', !SAVE.supporter);
}
function supNudge() { Sfx.click(); const el = $('supBox'); el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
async function redeem() {
  const msg = $('codeMsg'), val = $('codeIn').value;
  if (SAVE.supporter) { msg.textContent = 'Already unlocked.'; return; }
  let ok = false;
  try { ok = await checkCode(val); } catch (e) { ok = false; }
  if (!ok) { msg.textContent = 'That code is not valid.'; msg.className = 'bad'; Sfx.click(); return; }
  SAVE.supporter = true; const saved = storeSave(SAVE);
  msg.textContent = saved ? 'Supporter Pack unlocked!' : 'Unlocked for this session (this browser blocks saving).'; msg.className = 'good';
  $('codeIn').value = ''; Sfx.constellation(); renderHub();
}
$('codeIn').addEventListener('keydown', e => { if (e.key === 'Enter') redeem(); });
function spend(cost) { if (SAVE.dust < cost) { Sfx.click(); $('hubDust').parentElement.classList.remove('shake'); void $('hubDust').offsetWidth; $('hubDust').parentElement.classList.add('shake'); return false; } SAVE.dust -= cost; Sfx.pickup(); return true; }
$('hub').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  const d = b.dataset;
  if (d.char) { if (SAVE.chars[d.char]) { SAVE.sel.char = d.char; Sfx.click(); } else if (spend(CHARS[d.char].cost)) { SAVE.chars[d.char] = true; SAVE.sel.char = d.char; } }
  else if (d.daily) { storeSave(SAVE); try { location.hash = 'daily'; } catch (err) {} location.reload(); return; }
  else if (b.id === 'nameBtn') { newName(SAVE); Sfx.click(); }
  else if (d.map) { if (mapLocked(d.map)) { Sfx.click(); return; } SAVE.sel.map = d.map; Sfx.click(); }
  else if (d.buy) { if (spend(ARMORY[d.buy].cost)) { SAVE.weapons[d.buy].own = true; if (!SAVE.sel.secondary) SAVE.sel.secondary = d.buy; } }
  else if (d.up) { const a = SAVE.weapons[d.up]; if (a.lvl < MAX_UP && spend(upCost(d.up, a.lvl))) a.lvl++; }
  else if (d.eq) { SAVE.sel.secondary = SAVE.sel.secondary === d.eq ? null : d.eq; Sfx.click(); }
  else if (d.jacket) { const j = JACKETS[d.jacket]; if (!j.supporter || SAVE.supporter) { SAVE.cos.jacket = d.jacket; Sfx.click(); } else { supNudge(); return; } }
  else if (d.trail) {
    const t = TRAILS[d.trail];
    if (t.supporter && !SAVE.supporter) { supNudge(); return; }
    if (t.cost && !SAVE.trails[d.trail]) { if (!spend(t.cost)) return; SAVE.trails[d.trail] = true; }
    SAVE.cos.trail = d.trail; Sfx.click();
  }
  else if (b.id === 'codeBtn') { redeem(); return; }
  else if (b.id === 'musicBtn') { SAVE.music = !SAVE.music; Sfx.click(); }
  else if (b.id === 'hubGo') {
    storeSave(SAVE);
    if (selKey() === LOADED_SEL) start();
    else { try { location.hash = goHash(); } catch (err) {} location.reload(); }
    return;
  } else return;
  storeSave(SAVE); renderHub();
});
function updateEvac() {
  if (MODE !== 'mission') return;
  const on = G.gears >= GOAL;
  evac.ring.material.opacity = on ? 0.6 : 0; evac.flare.material.opacity = on ? 1 : 0; evac.spot.off = !on;
}

// ---------------------------------------------------------------- update
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.2), hitPt = new THREE.Vector3();
function resolveCircle(p, r) {
  for (const o of obstacles) {
    if (p.x < o.x0 - r || p.x > o.x1 + r || p.z < o.z0 - r || p.z > o.z1 + r) continue;
    const cx = clamp(p.x, o.x0, o.x1), cz = clamp(p.z, o.z0, o.z1);
    const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    if (d2 > 1e-6) { const d = Math.sqrt(d2); p.x = cx + dx / d * r; p.z = cz + dz / d * r; }
    else {
      const l = p.x - o.x0, rr = o.x1 - p.x, t = p.z - o.z0, b = o.z1 - p.z, m = Math.min(l, rr, t, b);
      if (m === l) p.x = o.x0 - r; else if (m === rr) p.x = o.x1 + r; else if (m === t) p.z = o.z0 - r; else p.z = o.z1 + r;
    }
  }
  p.x = clamp(p.x, -XW + r, XW - r); p.z = clamp(p.z, Z_END + 3, Z_START - 2);
}
function animLegs(h, ph, amt) {
  h.legL.rotation.x = Math.sin(ph) * 0.6 * amt; h.legR.rotation.x = -Math.sin(ph) * 0.6 * amt;
}
// touch: snap the aim to the enemy closest to the stick direction (within ~22 degrees and 20 m)
function aimAssist(a) {
  let best = 0.38, out = a;
  for (const zb of zombies) {
    if (zb.dead) continue;
    const dx = zb.x - P.x, dz = zb.z - P.z, d = Math.hypot(dx, dz);
    if (d > 20 || d < 0.3) continue;
    let da = Math.abs(Math.atan2(dx, dz) - a); if (da > Math.PI) da = TAU - da;
    const score = da + d * 0.008;
    if (score < best) { best = score; out = Math.atan2(dx, dz); }
  }
  return out;
}
function updatePlayer(dt) {
  let mx = 0, mz = 0;
  if (keys.KeyW || keys.ArrowUp) mz -= 1; if (keys.KeyS || keys.ArrowDown) mz += 1;
  if (keys.KeyA || keys.ArrowLeft) mx -= 1; if (keys.KeyD || keys.ArrowRight) mx += 1;
  if (touch.move) { mx += clamp((touch.move.x - touch.move.sx) / 50, -1, 1); mz += clamp((touch.move.y - touch.move.sy) / 50, -1, 1); }
  let len = Math.hypot(mx, mz); if (len > 1) { mx /= len; mz /= len; len = 1; }
  const sprint = (keys.ShiftLeft || keys.ShiftRight || (touch.move && Math.hypot(touch.move.x - touch.move.sx, touch.move.y - touch.move.sy) > 64)) && P.stamina > 1 && len > 0.2;
  const spd = (sprint ? 7.2 : 4.6) * stat.speed() * (fieldAt(P.x, P.z) ? 0.8 : 1);
  P.stamina = sprint ? Math.max(0, P.stamina - dt * 30 * Math.pow(0.7, pk('adrenal'))) : Math.min(100, P.stamina + dt * 16);
  P.lastMove = len > 0.2 ? [mx / len, mz / len] : null;
  const trail = (DEV && TRAILS[QS.get('trail')]) || TRAILS[SAVE.cos.trail];
  if (trail && trail.col && len > 0.2 && Math.random() < dt * 28) stardust(P.x - mx * 0.3, rand(0.15, 0.7), P.z - mz * 0.3, 1, 0.5, 0.25, trail.col);
  if (P.dashT > 0) {
    const step = Math.min(P.dashT, dt); P.dashT -= dt;
    P.x += P.dashDir[0] * 34 * step; P.z += P.dashDir[1] * 34 * step; resolveCircle(P, 0.4);
    stardust(P.x, rand(0.5, 1.6), P.z, 4, 0.8, 0.6);
    ghostFx();
  } else { P.x += mx * spd * dt; P.z += mz * spd * dt; resolveCircle(P, 0.4); }
  if (P.dashCharges < maxDash()) { P.dashCd -= dt; if (P.dashCd <= 0) { P.dashCharges++; P.dashCd = P.dashCharges < maxDash() ? DASH_CD : 0; } }
  // aim
  let firing = false;
  if (touch.on) {
    if (touch.aim) {
      const dx = touch.aim.x - touch.aim.sx, dy = touch.aim.y - touch.aim.sy;
      if (Math.hypot(dx, dy) > 14) { P.aim = aimAssist(Math.atan2(dx, dy)); firing = true; }
    } else if (len > 0.2) P.aim = angLerp(P.aim, Math.atan2(mx, mz), 0.2);
  } else {
    ndc.set(mouse.x / innerWidth * 2 - 1, -(mouse.y / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    if (ray.ray.intersectPlane(aimPlane, hitPt)) { P.aim = Math.atan2(hitPt.x - P.x, hitPt.z - P.z); P.aimX = hitPt.x; P.aimZ = hitPt.z; }
    firing = mouse.down;
  }
  pm.root.position.set(P.x, fieldAt(P.x, P.z) ? 0.45 + Math.sin(G.t * 2) * 0.2 : 0, P.z); pm.root.rotation.y = P.aim;
  P.walk += len * spd * dt * 1.6;
  animLegs(pm, P.walk, len);
  pm.armR.rotation.x = -1.5; pm.armL.rotation.x = -1.35; pm.armL.rotation.z = 0.35;
  const recoil = Math.max(0, P.fireT / WEAPONS[P.cur].rate - 0.5);
  pm.torso.rotation.x = -recoil * 0.15;
  if (P.reloadT > 0) { pm.armL.rotation.x = -0.6; pm.torso.rotation.x = 0.1; }
  marker.position.y = 2.5 + Math.sin(G.t * 4) * 0.08; marker.rotation.y += 0.05;
  pm.body.visible = P.invT <= 0 || Math.sin(G.t * 40) > -0.3;
  // shooting
  P.fireT -= dt;
  if (P.reloadT > 0) { P.reloadT -= dt; if (P.reloadT <= 0) { P.reloadT = 0; finishReload(); } }
  if (firing && P.fireT <= 0 && P.reloadT <= 0) {
    if (P.ammo[P.cur].mag > 0) shoot();
    else if (P.ammo[P.cur].reserve > 0) startReload();
    else { Sfx.click(); P.fireT = 0.3; if (P.cur !== 'pistol') switchTo('pistol'); }
  }
}
function updateZombies(dt) {
  for (let i = zombies.length - 1; i >= 0; i--) {
    const zb = zombies[i];
    if (!zb || zb.dead) continue; // a shockwave/blast during this loop can remove several
    if (zb.dn && (zb.dnT = (zb.dnT || 0) - dt) <= 0) { popText(String(Math.round(zb.dn)), zb.x, zb.z, zb.dn > 120 ? '#ffb347' : '#eaf6ff', true); zb.dn = 0; zb.dnT = 0.2; }
    if (zb.burn > 0) {
      zb.burn -= dt; zb.burnTick = (zb.burnTick || 0) - dt;
      if (Math.random() < dt * 14) stardust(zb.x, rand(0.6, 1.6), zb.z, 1, 1.5, 0.3);
      if (zb.burnTick <= 0) { zb.burnTick = 0.5; damageZombie(zb, 6 * stat.dmg(), 0, 0, 0, true); if (zb.dead) continue; }
    }
    const dx = P.x - zb.x, dz = P.z - zb.z, d = Math.hypot(dx, dz) || 1e-3;
    if (zb.z - P.z > 40 || (zb.state === 'chase' && d > 75)) { removeZombie(zb); disposeHumanoid(zb.h); continue; }
    let vx = 0, vz = 0;
    if (zb.state === 'idle') {
      zb.wanderT -= dt; if (zb.wanderT <= 0) { zb.wanderA = rand(0, TAU); zb.wanderT = rand(2, 5); }
      vx = Math.sin(zb.wanderA) * 0.35; vz = Math.cos(zb.wanderA) * 0.35;
      if (d < zb.aggro) { zb.state = 'chase'; if (d < 22) Sfx.groan(0.1); }
    } else if (!P.dead) {
      vx = dx / d * zb.speed; vz = dz / d * zb.speed;
      if (zb.sideT > 0) { zb.sideT -= dt; vx += -dz / d * zb.side * zb.speed; vz += dx / d * zb.side * zb.speed; }
      if (zb.type === 'spitter' || zb.type === 'drone') {
        if (d < 7) { vx = -vx; vz = -vz; } else if (d < 10.5) { vx = -dz / d * zb.speed * 0.6 * zb.side; vz = dx / d * zb.speed * 0.6 * zb.side; }
        zb.shootT -= dt;
        if (zb.shootT <= 0 && d < 15) { zb.shootT = rand(2, 2.8); spitOrb(zb.x, zb.z, dx / d, dz / d, zb.type === 'drone' ? boltMat : orbMat); }
      } else if (zb.type === 'bomber') {
        if (zb.fuse > 0) {
          vx = vz = 0; zb.fuse -= dt;
          zb.h.root.scale.setScalar(1 + (0.8 - zb.fuse) * 0.6 + Math.sin(G.t * 40) * 0.04);
          if (zb.fuse <= 0) { bomberBlast(zb); continue; }
        } else if (d < 2.3) { zb.fuse = 0.8; Sfx.fuse(); }
      } else if (zb.type === 'boss') {
        if (bossAI(zb, dt, d, dx, dz)) { vx = 0; vz = 0; }
      } else if (zb.type === 'rift') {
        zb.blinkT -= dt;
        if (zb.blinkT <= 0 && d > 5.5) {
          zb.blinkT = rand(3, 4.5);
          const a = Math.atan2(-dx, -dz) + rand(-0.8, 0.8), r = rand(3, 4);
          const nx = P.x + Math.sin(a) * r, nz = P.z + Math.cos(a) * r;
          if (!blocked(nx, nz, 0.5)) {
            ringFx(zb.x, zb.z, 1.4, 0xc46bff); stardust(zb.x, 1, zb.z, 16, 2, 1.5, [0.8, 0.45, 1]);
            zb.x = nx; zb.z = nz; ringFx(nx, nz, 1.4, 0xc46bff); stardust(nx, 1, nz, 16, 2, 1.5, [0.8, 0.45, 1]); Sfx.blink();
          }
        }
      }
    }
    const slow = (fieldAt(zb.x, zb.z) ? 0.5 : 1) * (G.blackout > 0 ? 1.3 : 1);
    vx *= slow; vz *= slow;
    for (const o of zombies) {
      if (o === zb) continue;
      const ex = zb.x - o.x, ez = zb.z - o.z, e2 = ex * ex + ez * ez, rr = zb.r + o.r;
      if (e2 < rr * rr && e2 > 1e-6) { const e = Math.sqrt(e2), push = (rr - e) * 4; vx += ex / e * push; vz += ez / e * push; }
    }
    const reach = zb.r + 0.75;
    zb.attacking = zb.state === 'chase' && !P.dead && d < reach && zb.type !== 'bomber' && zb.type !== 'spitter' && zb.type !== 'drone';
    if (zb.attacking) {
      vx *= 0.1; vz *= 0.1;
      zb.atkT -= dt;
      if (zb.atkT <= 0) { zb.atkT = zb.atkRate; hurtPlayer(zb.dmg); }
    } else zb.atkT = Math.min(zb.atkT + dt, 0.45);
    const px = zb.x, pz = zb.z;
    zb.x += vx * dt; zb.z += vz * dt; resolveCircle(zb, zb.r);
    const moved = Math.hypot(zb.x - px, zb.z - pz), want = Math.hypot(vx, vz) * dt;
    if (zb.state === 'chase' && !zb.attacking && want > 0.001 && moved < want * 0.35) {
      zb.stuckT += dt; if (zb.stuckT > 0.35) { zb.side = Math.random() < 0.5 ? -1 : 1; zb.sideT = 1.1; zb.stuckT = 0; }
    } else zb.stuckT = Math.max(0, zb.stuckT - dt);
    // visuals
    const h = zb.h;
    const targetFace = zb.attacking || zb.state === 'chase' ? Math.atan2(dx, dz) : Math.atan2(vx, vz);
    zb.face = angLerp(zb.face, targetFace, Math.min(1, dt * 6));
    h.root.position.set(zb.x, fieldAt(zb.x, zb.z) ? 0.5 + Math.sin(G.t * 2 + i) * 0.25 : 0, zb.z); h.root.rotation.y = zb.face;
    if (h.drone) { h.drone.position.y = 1.5 + Math.sin(G.t * 3 + i) * 0.12; h.drone.rotation.z = Math.sin(G.t * 2 + i) * 0.15; }
    if (zb.type === 'runner' && spdNowTrail(zb)) stardust(zb.x, rand(0.6, 1.5), zb.z, 1, 0.3, 0.2, [1, 0.35, 0.8]);
    const spdNow = moved / Math.max(dt, 1e-4);
    zb.ph += dt * (1.5 + spdNow * 2.2);
    animLegs(h, zb.ph, Math.min(1, spdNow / 1.5 + 0.2));
    h.hips.position.y = 0.84 + Math.abs(Math.sin(zb.ph)) * 0.04;
    h.torso.rotation.x = zb.type === 'runner' ? 0.45 : zb.type === 'spitter' ? 0.55 : 0.22;
    h.torso.rotation.z = Math.sin(zb.ph * 0.5) * 0.1;
    h.head.rotation.z = Math.sin(zb.ph * 0.5 + 1) * 0.25;
    if (zb.attacking) { const s = Math.sin(G.t * 12); h.armL.rotation.x = -1.7 + s * 0.6; h.armR.rotation.x = -1.7 - s * 0.6; }
    else { h.armL.rotation.x = -1.35 + Math.sin(zb.ph) * 0.15; h.armR.rotation.x = -1.25 - Math.sin(zb.ph) * 0.15; }
    h.armL.rotation.z = -0.1; h.armR.rotation.z = 0.1;
    if (zb.flash > 0) zb.flash -= dt;
    const em = zb.flash > 0 ? 0x661010 : zb.burn > 0 ? (Math.sin(G.t * 30 + i) > 0 ? 0x7a3a00 : 0x3a1800) : 0;
    if (em !== zb.em) { zb.em = em; h.mats.forEach(m => m.emissive.setHex(em)); }
    zb.groanT -= dt; if (zb.groanT <= 0) { zb.groanT = rand(4, 10); if (d < 20) Sfx.groan(0.11 * (1 - d / 22)); }
  }
  for (const c of corpses) {
    if (c.deadT >= 1) continue;
    c.deadT += dt / 0.45; const t = Math.min(1, c.deadT);
    c.h.body.rotation.x = -Math.PI / 2 * (t * t); c.h.body.position.y = 0.14 * t;
  }
}
function maxAlive() { return Math.min(48, 16 + tier() * 6); }
function pickType() {
  const r = Math.random(), r2 = Math.random();
  if (STATION && r2 < 0.08 + Math.min(tier(), 3) * 0.03) return 'drone';
  if (!STATION && tier() >= 3 && r2 < 0.1) return 'rift';
  if (tier() >= 2 && r2 < 0.22) return 'bomber';
  if (tier() >= 1 && r2 < 0.34) return 'spitter';
  if (tier() >= 4 && r < 0.12) return 'brute';
  if (tier() >= 2 && r < 0.3) return 'runner';
  if (tier() >= 1 && r < 0.14) return 'runner';
  return 'walker';
}
// station: aliens crawl out of floor vents 11-30 m away
function stationSpawn(n) {
  const cand = VENTS.filter(([x, z]) => { const d = Math.hypot(x - P.x, z - P.z); return d > 11 && d < 30; });
  if (!cand.length) return;
  const [vx, vz] = pick(cand);
  burst(vx, 0.3, vz, 0, 0, 12, [0.4, 1, 0.3], 4); stardust(vx, 0.4, vz, 8, 2, 0.8, [0.5, 1, 0.4]);
  for (let i = 0; i < n; i++) { const x = vx + rand(-1.4, 1.4), z = vz + rand(-1.4, 1.4); if (!blocked(x, z, 0.45)) spawnZombie(x, z, pickType(), true); }
}
function spawnGroup(n, ahead = 0.75) {
  if (STATION) return stationSpawn(n);
  for (let tries = 0; tries < 12; tries++) {
    let cz = Math.random() < ahead ? P.z - rand(26, 40) : P.z + rand(20, 27), cx = rand(-11, 11);
    if (MODE !== 'mission' || G.finale || SPACE) { // arenas: from any direction
      const a = rand(0, TAU), R = rand(15, 25);
      cx = clamp(P.x + Math.cos(a) * R, -XW + 1, XW - 1); cz = P.z + Math.sin(a) * R;
      if (Math.hypot(cx - P.x, cz - P.z) < 12) continue;
    }
    if (cz > Z_START - 3 || cz < Z_END + 4 || blocked(cx, cz, 0.8)) continue;
    for (let i = 0; i < n; i++) {
      const x = cx + rand(-2.5, 2.5), z = cz + rand(-2.5, 2.5);
      if (!blocked(x, z, 0.5)) spawnZombie(x, z, pickType(), true);
    }
    return;
  }
}
function updateSpawner(dt) {
  G.spawnT -= dt;
  if (G.spawnT <= 0) {
    G.spawnT = Math.max(0.9, 3.4 - tier() * 0.45) * rand(0.8, 1.2);
    if (alive() < maxAlive()) spawnGroup(randi(3, 4 + (tier() >> 1)));
  }
}
function updatePickups(dt) {
  for (const p of pickups) {
    if (p.taken) continue;
    if (p.fall) { p.g.position.y = Math.max(0, p.g.position.y - dt * 8); if (p.g.position.y <= 0) { p.fall = false; ringFx(p.x, p.z, 2.5, 0x3fd0ff); stardust(p.x, 0.5, p.z, 30, 2, 3); Sfx.impact(); } continue; }
    p.mesh.rotation.y += dt * 2; if (p.type === 'gear') p.mesh.position.y = 1 + Math.sin(G.t * 3) * 0.15;
    if (Math.hypot(P.x - p.x, P.z - p.z) > stat.pickR()) continue;
    if (p.type === 'gear') {
      setTaken(p, true); G.gears++; Sfx.pickup();
      if (pk('bandit')) { G.time += 30 * pk('bandit'); popText('+30s', P.x, P.z, '#c46bff'); }
      if (G.gears >= GOAL) { popup('ALL CORES · REACH THE LAUNCH POINT', '#3dff8a'); updateEvac(); }
      else popup(`STAR CORE ${G.gears}/${GOAL} · CHECKPOINT`, '#3fd0ff');
      spawnGroup(3 + G.gears, 0.6); spawnGroup(2 + G.gears, 0.4);
      saveCheckpoint();
    } else if (p.type === 'weapon') {
      setTaken(p, true); Sfx.pickup();
      if (!P.owned.includes(p.weapon)) P.owned.push(p.weapon);
      P.owned.sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
      const w = WEAPONS[p.weapon]; P.ammo[p.weapon].mag = stat.mag(w); P.ammo[p.weapon].reserve += w.reserve;
      P.cur = p.weapon; P.reloadT = 0;
      popup(`${w.name} ACQUIRED`, '#ffd23f');
    } else if (p.type === 'ammo') {
      setTaken(p, true); Sfx.click();
      if (P.owned.includes('smg')) P.ammo.smg.reserve += 32;
      if (P.owned.includes('shotgun')) P.ammo.shotgun.reserve += 6;
      if (P.owned.includes('rail')) P.ammo.rail.reserve += 2;
      if (P.owned.includes('arc')) P.ammo.arc.reserve += 16;
      if (P.owned.includes('grav')) P.ammo.grav.reserve += 2;
      if (P.owned.includes('cutter')) P.ammo.cutter.reserve += 40;
      if (P.owned.includes('seeker')) P.ammo.seeker.reserve += 6;
      popup('+AMMO', '#ffd23f');
    } else if (p.type === 'supply') {
      setTaken(p, true); Sfx.pickup();
      const missing = ORDER.filter(k => !P.owned.includes(k) && (SPACE || !WEAPONS[k].moon) && (STATION || !WEAPONS[k].station));
      if (missing.length && Math.random() < 0.6) {
        const wk = pick(missing); P.owned.push(wk); P.owned.sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
        const w = WEAPONS[wk]; P.ammo[wk].mag = stat.mag(w); P.ammo[wk].reserve += w.reserve; P.cur = wk; P.reloadT = 0;
        popup(`SUPPLY · ${w.name}`, '#3fd0ff');
      } else if (Math.random() < 0.5) { G.pendingCards++; popup('SUPPLY · EXTRA STAR CARD', '#ffb347'); }
      else { P.nades = Math.min(5, P.nades + 2); for (const k of P.owned) if (k !== 'pistol') P.ammo[k].reserve += WEAPONS[k].mag * 2; popup('SUPPLY · +2 GRENADES · AMMO', '#3fd0ff'); }
    } else if (p.type === 'nade' && P.nades < 5) {
      setTaken(p, true); Sfx.pickup(); P.nades++; popup('+GRAVITY GRENADE', '#c46bff');
    } else if (p.type === 'med' && P.hp < P.maxHp) {
      setTaken(p, true); Sfx.pickup(); P.hp = Math.min(P.maxHp, P.hp + 35); popup('+35 HP', '#ff6060');
    }
  }
  if (MODE === 'mission' && G.gears >= GOAL && !G.finale && Math.hypot(P.x - EVAC.x, P.z - EVAC.z) < 3.5) startFinale();
}
function updateFx(dt) {
  updateParticles(dt);
  for (const tr of tracers) if (tr.t > 0) { tr.t -= dt; tr.l.material.opacity = Math.max(0, tr.t / (tr.max || 0.06)) * 0.9; }
  muzzleLight.intensity *= Math.pow(0.0005, dt); muzzleFlash.material.opacity *= Math.pow(0.00001, dt);
  for (const f of fires) {
    f.t += dt;
    const k = 0.8 + Math.sin(f.t * 11) * 0.1 + Math.sin(f.t * 27) * 0.08;
    f.outer.scale.setScalar(4.5 * f.s * k); f.inner.scale.setScalar(2.2 * f.s * (1.6 - k * 0.6));
    f.flames.forEach((fl, i) => { const ph = (f.t * 1.4 + i / f.flames.length) % 1; fl.position.y = f.y + ph * 1.8 * f.s; fl.material.opacity = (1 - ph) * 0.8; fl.scale.setScalar((1.3 - ph * 0.8) * f.s); });
    f.pool.material.opacity = 0.22 * k;
  }
  if (G.gears >= GOAL) { evac.flare.scale.setScalar(2.5 + Math.sin(G.t * 9) * 0.5); evac.ring.scale.setScalar(8 + Math.sin(G.t * 3) * 0.8); }
  G.hurt = Math.max(0, G.hurt - dt * 2.5); $('hurt').style.opacity = Math.max(G.hurt, P.hp < P.maxHp * 0.3 ? 0.35 + Math.sin(G.t * 5) * 0.15 : 0);
  if (G.popupT > 0) { G.popupT -= dt; if (G.popupT < 0.6) $('popup').style.opacity = Math.max(0, G.popupT / 0.6); }
}
const camPos = new THREE.Vector3(0, 24, 15), camLook = new THREE.Vector3();
function updateCamera(dt, snap = false) {
  const lead = touch.on ? 1.5 : 3;
  const tx = P.x * (SPACE ? 1 : 0.75) + Math.sin(P.aim) * lead, tz = P.z + Math.cos(P.aim) * lead - 2;
  const k = snap ? 1 : 1 - Math.pow(0.02, dt);
  const portrait = camera.aspect < 0.8;
  const lift = G.launch && G.launch.phase === 'lift' && evac.ship ? evac.ship.position.y : 0;
  camLook.x = lerp(camLook.x, tx, k); camLook.z = lerp(camLook.z, tz, k); camLook.y = lift * 0.75;
  const zoom = !portrait && innerHeight < 500 ? 0.8 : 1;   // phones held sideways: closer camera, bigger fighters
  camPos.set(camLook.x, (portrait ? 27 : 30 * zoom) + lift * 0.75, camLook.z + (portrait ? 11 : 19 * zoom));
  // cinematic title shot: low in the street, looking up at the ringed planet
  titlePos.set(Math.sin(G.t * 0.12) * 2.2, 2.6 + Math.sin(G.t * 0.2) * 0.3, P.z + 7);
  titleLook.set(Math.sin(G.t * 0.1) * 1.5, portrait ? 11 : 9.5, P.z - 40);
  if ((G.state === 'title' || G.state === 'hub')) { camera.position.copy(titlePos); camera.lookAt(titleLook); return moonFollow(); }
  if (G.blend > 0) {
    G.blend = Math.max(0, G.blend - dt / 1.6);
    const b = G.blend * G.blend * (3 - 2 * G.blend);
    camera.position.lerpVectors(camPos, titlePos, b); tmpLook.lerpVectors(camLook, titleLook, b);
    camera.lookAt(tmpLook); return moonFollow();
  }
  camera.position.copy(camPos);
  if (G.shake > 0) { camera.position.x += rand(-1, 1) * G.shake; camera.position.z += rand(-1, 1) * G.shake; G.shake = Math.max(0, G.shake - dt * 1.8); }
  camera.lookAt(camLook);
  moonFollow();
}
const titlePos = new THREE.Vector3(), titleLook = new THREE.Vector3(), tmpLook = new THREE.Vector3();
function moonFollow() {
  moon.position.set(P.x - 14, 30, P.z + 8); moon.target.position.set(P.x, 0, P.z - 6);
}
let hudCache = {};
function setText(id, v) { if (hudCache[id] !== v) { hudCache[id] = v; $(id).textContent = v; } }
function updateHUD() {
  const dashFrac = P.dashCharges >= maxDash() ? 1 : P.dashCharges > 0 ? 1 : 1 - P.dashCd / DASH_CD;
  $('dashFill').style.height = (dashFrac * 100) + '%';
  $('abDash').classList.toggle('ready', P.dashCharges > 0);
  setText('dashPips', maxDash() > 1 ? '●'.repeat(P.dashCharges) + '○'.repeat(maxDash() - P.dashCharges) : '');
  $('roarFill').style.height = Math.min(100, G.roar / ROAR_NEED * 100) + '%';
  $('abRoar').classList.toggle('ready', G.roar >= ROAR_NEED);
  $('hpFill').style.width = (P.hp / P.maxHp * 100) + '%';
  $('stFill').style.width = P.stamina + '%';
  $('xpFill').style.width = (P.xp / xpNeed() * 100) + '%';
  setText('lvl', `LV.${P.lvl}`);
  const lh = linesHtml(); if (hudCache.lines !== lh) { hudCache.lines = lh; $('hudLines').innerHTML = lh; }
  const s = Math.ceil(G.time); setText('timer', `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
  $('timer').classList.toggle('low', G.time < 60);
  setText('obj', MODE === 'survival' ? 'Survive' : MODE === 'rifts' ? 'Seal the rifts' : G.finale ? (G.launch ? 'Board the starship' : (STATION ? 'Defeat the Hive Queen' : MOON ? 'Defeat the Moon Warden' : 'Defeat the Stargazer')) : G.gears >= GOAL ? (STATION ? 'Start the reactor' : MOON ? 'Reach the launch pad' : 'Reach the launch point')
    : G.beaconIn ? `${STATION ? 'Hacking' : 'Hold the ring'} · ${Math.floor(G.beaconIn.prog * 100)}%` : STATION ? 'Hack the airlocks' : MOON ? 'Power the beacons' : 'Find the star cores');
  setText('gearTxt', MODE === 'survival' ? `WAVE ${G.wave}` : MODE === 'rifts' ? `${G.sealed}/${RIFT_GOAL}` : `${G.gears}/${GOAL}`);
  $('gears').classList.toggle('full', MODE === 'mission' && G.gears >= GOAL);
  $('bossBar').classList.toggle('hidden', !G.boss);
  if (G.boss) $('bossFill').style.width = Math.max(0, G.boss.hp / G.boss.maxHp * 100) + '%';
  const w = WEAPONS[P.cur], a = P.ammo[P.cur];
  setText('wname', P.reloadT > 0 ? 'RELOADING' : w.name);
  const rl = runeLvl(P.cur), nextK = RUNES[rl] ?? null;
  const runes = `<b>${'ᚱ'.repeat(rl)}</b>${'ᚱ'.repeat(3 - rl)}`;
  if (hudCache.runes !== runes) { hudCache.runes = runes; $('runes').innerHTML = runes; }
  $('runeFill').style.width = (nextK === null ? 100 : ((P.wkills[P.cur] - RUNES[rl - 1]) / (nextK - RUNES[rl - 1]) * 100)) + '%';
  setText('nadeCount', String(P.nades)); $('abNade').classList.toggle('ready', P.nades > 0);
  setText('ammo', `${a.mag} / ${a.reserve === Infinity ? '∞' : a.reserve}`);
  $('ammo').classList.toggle('empty', a.mag === 0);
  const slots = ORDER.map((k, i) => P.owned.includes(k) ? `<span class="${k === P.cur ? 'on' : ''}">${i + 1} ${WEAPONS[k].short}</span>` : '').join('');
  if (hudCache.slots !== slots) { hudCache.slots = slots; $('slots').innerHTML = slots; }
  setText('kills', `${G.kills} KILLS`);
  // crosshair + objective arrow
  cross.style.display = !touch.on && G.state === 'play' ? 'block' : 'none';
  cross.style.left = mouse.x + 'px'; cross.style.top = mouse.y + 'px';
  let tgt = null, best = Infinity;
  if (MODE === 'rifts') tgt = rifts[0] || null;
  else if (G.finale) tgt = G.launch ? SHIP : G.boss;
  else if (G.gears >= GOAL) tgt = EVAC;
  else if (SPACE) { for (const b of beacons) if (!b.done) { const d = Math.hypot(b.x - P.x, b.z - P.z); if (d < best) { best = d; tgt = b; } } if (G.beaconIn) tgt = null; }
  else for (const p of pickups) if (p.type === 'gear' && !p.taken) { const d = Math.hypot(p.x - P.x, p.z - P.z); if (d < best) { best = d; tgt = p; } }
  const arrow = $('arrow');
  if (tgt) {
    const v = new THREE.Vector3(tgt.x, 1, tgt.z).project(camera);
    const on = v.z < 1 && Math.abs(v.x) < 0.88 && Math.abs(v.y) < 0.8;
    if (on) arrow.style.display = 'none';
    else {
      let ax = v.x, ay = v.y; if (v.z > 1) { ax = -ax; ay = -ay; }
      const m = Math.max(Math.abs(ax) / 0.85, Math.abs(ay) / 0.72, 1e-3); ax /= m; ay /= m;
      arrow.style.display = 'block';
      arrow.style.left = ((ax + 1) / 2 * innerWidth) + 'px'; arrow.style.top = ((1 - ay) / 2 * innerHeight) + 'px';
      arrow.firstElementChild.style.transform = `rotate(${Math.atan2(ax, ay)}rad)`;
      setText('arrowTxt', `${Math.round(Math.hypot(tgt.x - P.x, tgt.z - P.z))} m`);
    }
  } else arrow.style.display = 'none';
}

// ---------------------------------------------------------------- init + loop
if (MOON) buildMoon(); else if (STATION) buildStation(); else { buildStreet(); buildProps(); } if (MODE === 'mission') buildEvac(); if (!SPACE) buildSkyTraffic();
GEAR_SPOTS.forEach(([x, z]) => { const p = addPickup('gear', x, z); });
BEACONS.forEach(([x, z]) => buildBeacon(x, z));
for (const [t, x, z, extra] of STATION ? STATION_PICKUPS : MOON ? [['weapon', -4, -18, { weapon: 'arc' }], ['weapon', 10, -48, { weapon: 'grav' }], ['weapon', -10, -86, { weapon: 'rail' }],
  ['nade', 12, -20], ['nade', -34, -44], ['med', 2, -48], ['med', 33, -12], ['med', -22, -92], ['med', 14, -92]]
  : [['weapon', 9.5, -58, { weapon: 'smg' }], ['weapon', -10, -150, { weapon: 'shotgun' }], ['weapon', 9, -198, { weapon: 'rail' }],
  ['nade', -9, -70], ['nade', 8.5, -160], ['med', 9, -105], ['med', -9.5, -190], ['med', -9.5, -30]]) {
  if (z > Z_END + 6) addPickup(t, x, z, extra || {});
}
resetPlayer();
if (CARRY) { // arriving from Neon Avenue: same level, cards and weapons, full health
  const c = CARRY;
  Object.assign(P, { maxHp: c.maxHp, hp: c.maxHp, lvl: c.lvl, xp: c.xp, owned: c.owned, cur: c.cur, ammo: c.ammo, perks: c.perks, bonus: c.bonus, wkills: c.wkills, nades: Math.max(c.nades, CHAR.nades) });
  for (const k in P.ammo) if (P.ammo[k].reserve === null) P.ammo[k].reserve = Infinity;   // JSON turns Infinity into null
  for (const k of ORDER) { P.ammo[k] = P.ammo[k] || { mag: 0, reserve: 0 }; if (P.wkills[k] === undefined) P.wkills[k] = 0; }
  P.dashCharges = maxDash(); G.rerolls = c.rerolls; G.novaKills = c.novaKills; G.roar = c.roar || 0;
}
document.querySelector('#bossBar span').textContent = BOSS_NAME;
resetEvents();
if (STATION) for (let i = 0; i < 60; i++) { const [x, z] = stRandomSpot(1.2, false); if (!blocked(x, z, 0.6) && Math.hypot(x, z - 2) > 20) spawnZombie(x, z, Math.random() < 0.12 ? 'drone' : 'walker', false); }
else for (let i = 0; i < (MOON ? 44 : Math.round(34 * (Z_START - Z_END) / 276)); i++) {
  const z = rand(MOON ? -6 : -22, Z_END + 15), x = rand(-XW + 2, XW - 2);
  if (!blocked(x, z, 0.6) && Math.hypot(x, z) > 16) spawnZombie(x, z, 'walker', false);
}
saveCheckpoint();
updateCamera(0, true);
if (location.hash.startsWith('#go') || DAILY) { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {} start(); }

const clock = new THREE.Clock();
// adaptive quality: when a run stays under ~42 fps, lower the render resolution step by step, then drop bloom
const Q = { acc: 0, n: 0, lvl: 0 };
function adaptQuality(raw) {
  if (G.state !== 'play' || raw > 0.5) { Q.acc = Q.n = 0; return; }
  Q.acc += raw; Q.n++;
  if (Q.acc < 2.5) return;
  const fps = Q.n / Q.acc; Q.acc = Q.n = 0;
  if (fps < 42 && Q.lvl < 4) { Q.lvl++; applyQuality(); }
}
function applyQuality() {
  renderer.setPixelRatio(Math.max(0.6, PR_MAX - Math.min(Q.lvl, 3) * 0.2));
  bloom.enabled = Q.lvl < 4;
  resize();
}
function frame() {
  requestAnimationFrame(frame);
  const raw = clock.getDelta();
  adaptQuality(raw);
  tick(Math.min(raw, 0.05));
}
function tick(dt) {
  G.t += dt;
  if (G.state === 'play' && G.roarSlow > 0) { G.roarSlow -= dt; dt *= 0.3; }
  if (G.state === 'play') {
    if (G.slowT > 0) { G.slowT -= dt; dt *= 0.25; if (G.slowT <= 0 && G.pendingCards > 0) openCards(); }
    else if (G.pendingCards > 0) openCards();
  }
  if (G.state === 'play') {
    G.time -= dt;
    if (G.time <= 0) { G.time = 0; if (MODE === 'survival') win(); else die('TIME UP', 'The city went dark.'); }
    if (G.winT > 0) { G.winT -= dt; if (G.winT <= 0) win(); }
    updateMode(dt);
    P.invT = Math.max(0, P.invT - dt); G.shockCd = Math.max(0, G.shockCd - dt);
    if ((!G.launch || G.launch.phase !== 'lift') && !P.jump) updatePlayer(dt); if (SPACE) updateGadgets(dt); if (STATION) updateStation(dt); updateSeekers(dt); updateLaunch(dt); updateZombies(dt); updateSpawner(dt); updatePickups(dt); updateBeacons(dt); updateDrones(dt); updateBlasts(dt); updateMotes(dt); updateNades(dt); updateBeams(dt); updateEvents(dt); updateOrbs(dt); updateSupply(dt);
  } else if (G.state === 'dying') {
    G.deadT += dt; const t = Math.min(1, G.deadT / 0.6);
    pm.body.rotation.x = -Math.PI / 2 * t * t; pm.body.position.y = 0.14 * t;
    updateZombies(dt);
    if (G.deadT > 1.4) { G.state = 'dead'; show('dead'); }
  } else if ((G.state === 'title' || G.state === 'hub')) {
    P.aim += dt * 0.3; pm.root.rotation.y = P.aim;
  }
  if (G.state !== 'pause' && G.state !== 'cards') { updateFx(dt); updateCosmic(dt, camLook); updateRings(dt); updateRoarFx(dt); updateFields(dt); }
  updateCamera(dt);
  updateLights(camLook, G.t);
  if (G.state !== 'title') updateHUD();
  if (!G.noRender) composer.render();
}
frame();
// debug/test hook: step the simulation without requestAnimationFrame
// test bot: perfect aim, simple kiting. Used to gauge difficulty (see tools/README in PLANNING.md).
function botStep() {
  let near = null, nd = 1e9, fx = 0, fz = 0, close = 0;
  for (const zb of zombies) {
    const d = Math.hypot(zb.x - P.x, zb.z - P.z);
    if (zb.state === 'chase' && d < nd) { nd = d; near = zb; }
    if (d < 7) { fx += (P.x - zb.x) / (d * d + 0.1); fz += (P.z - zb.z) / (d * d + 0.1); if (d < 5) close++; }
  }
  for (const o of orbs) { const d = Math.hypot(o.x - P.x, o.z - P.z); if (d < 4) { fx += -o.vz / 8 / (d + 0.3); fz += o.vx / 8 / (d + 0.3); } }
  for (const m of meteors) { const d = Math.hypot(m.x - P.x, m.z - P.z); if (d < 3.5) { fx += (P.x - m.x) / (d + 0.1) * 2; fz += (P.z - m.z) / (d + 0.1) * 2; } }
  if (G.boss && G.boss.slamT > 0) { const d = Math.hypot(G.boss.x - P.x, G.boss.z - P.z); if (d < 8) { fx += (P.x - G.boss.x) / (d + 0.1) * 3; fz += (P.z - G.boss.z) / (d + 0.1) * 3; } }
  let tgt = null;
  if (MODE === 'rifts') tgt = rifts[0]; else if (MODE === 'mission') tgt = G.finale ? (G.launch ? SHIP : null) : G.gears >= GOAL ? EVAC : SPACE ? beacons.find(b => !b.done) : pickups.find(p => p.type === 'gear' && !p.taken);
  let gx = 0, gz = 0;
  if (tgt) { const d = Math.hypot(tgt.x - P.x, tgt.z - P.z) || 1; const want = tgt.isRift ? 7 : 0; if (d > want) { gx = (tgt.x - P.x) / d; gz = (tgt.z - P.z) / d; } }
  fx -= P.x * 0.01; if (MODE !== 'mission') fz += ((Z_START + Z_END) / 2 - P.z) * 0.002;
  const k = close >= 3 ? 3 : 1;
  const mx = gx * 0.5 + fx * k, mz = gz * 0.5 + fz * k;
  keys.KeyA = mx < -0.05; keys.KeyD = mx > 0.05; keys.KeyW = mz < -0.05; keys.KeyS = mz > 0.05; keys.ShiftLeft = close >= 4;
  const aim = tgt && tgt.isRift && nd > 5 && Math.hypot(tgt.x - P.x, tgt.z - P.z) < 16 ? tgt : near || (tgt && tgt.isRift ? tgt : null);
  if (aim) { const v = new THREE.Vector3(aim.x, 1.2, aim.z).project(camera); mouse.x = (v.x + 1) / 2 * innerWidth; mouse.y = (1 - v.y) / 2 * innerHeight; }
  mouse.down = !!aim && Math.hypot(aim.x - P.x, aim.z - P.z) < 20;
  if (nd < 1.6) starDash();
  if (G.roar >= ROAR_NEED && close >= 5) lionRoar();
  if (close >= 6 && P.nades > 0 && near) { P.aimX = near.x; P.aimZ = near.z; throwNade(); }
  const best = ['rail', 'shotgun', 'smg'].find(w => P.owned.includes(w) && P.ammo[w].mag + P.ammo[w].reserve > 0);
  if (best && P.cur !== best && P.reloadT <= 0 && (best !== 'rail' || close < 2)) switchTo(best);
  if (G.state === 'cards') chooseCard(0);
}
if (LOCAL) window.__game = { start, pickType, renderer, tick, Sfx, lionRoar, runShot, show, damageZombie, SHIP, evac, readyLaunch, beacons, pads, tanks, turrets, MEDBAY, EVAC, loadCheckpoint, win, MOON, STATION, CARRY, nests, DOORS, AIRLOCKS, seekers, reactor, stFloorAt, openVent, VENTS, Q, applyQuality, aimAssist, touch, botStep, SAVE, MODE, spawnBoss, startFinale, openHub, storeSave, startEvent, rifts, orbs, meteors, FIELDS, fieldAt, G, P, zombies, pickups, corpses, spawnZombie, keys, mouse, gainXp, chooseCard, rerollCards, CARD, motes, starDash, lionRoar, ROAR_NEED, throwNade, nades, runeLvl, WEAPONS, obstacles, aimAt(x, z) { const v = new THREE.Vector3(x, 1.2, z).project(camera); mouse.x = (v.x + 1) / 2 * innerWidth; mouse.y = (1 - v.y) / 2 * innerHeight; }, step(n = 60, dt = 1 / 60) { for (let i = 0; i < n; i++) tick(dt); } };

// ---------------------------------------------------------------- dev: posed screenshots (?dev&shot=name on localhost, used by tools/make_shots.py)
function runShot(name) {
  G.noPause = true; G.noRender = true;
  const sim = n => { for (let i = 0; i < n; i++) { if (G.state === 'cards') chooseCard(0); botStep(); tick(1 / 30); P.hp = P.maxHp; } };
  const pose = () => { keys.KeyW = keys.KeyA = keys.KeyS = keys.KeyD = keys.ShiftLeft = false; mouse.down = false; P.invT = 0; pm.body.visible = true; };
  const loadout = () => { P.owned = [...ORDER]; for (const k of ORDER) if (k !== 'pistol') P.ammo[k] = { mag: stat.mag(WEAPONS[k]), reserve: WEAPONS[k].reserve }; P.perks = { hollow: 2, trigger: 1, skin: 1, pierce: 1, turret: 1 }; P.bonus = ['leo']; P.lvl = 6; P.wkills.pistol = 40; };
  if (name === 'hero' || name === 'cover') {
    G.state = 'title'; show(null); $('hud').classList.add('hidden'); cross.style.display = 'none'; $('arrow').style.display = 'none'; $('popup').style.display = 'none';
    for (let i = 0; i < 90; i++) tick(1 / 30);
    if (name === 'cover') {
      const el = document.createElement('div'); el.id = 'shotText';
      el.innerHTML = '<small>STARDUST AVENUE</small><b>SUPPORTER PACK</b><span>2 JACKETS · 2 TRAILS · +10% STARDUST · +1 REROLL</span>';
      document.body.appendChild(el);
    }
  } else if (name === 'hub') {
    SAVE.dust = 1240; SAVE.weapons.smg.own = true; SAVE.weapons.pistol.lvl = 2; SAVE.sel.secondary = 'smg'; SAVE.chars.vega = true; openHub();
  } else {
    if (G.state !== 'play') start();
    G.blend = 0; loadout();
    if (name === 'boss') { P.x = EVAC.x; P.z = EVAC.z + 9; G.gears = GOAL; updateEvac(); sim(20); startFinale(); sim(150); }
    else if (name === 'rift') { sim(200); const rf = rifts[0]; if (rf) { P.x = clamp(rf.x + 2, -9, 9); P.z = rf.z + 9; rf.hp = 9e9; sim(160); } }
    else sim(name === 'cards' ? 500 : 780);
    if (name === 'combat' || name === 'docks') { for (let i = 0; i < 9; i++) spawnZombie(P.x + rand(-6, 6), P.z - rand(3, 8), pickType(), true); G.roar = ROAR_NEED; sim(12); lionRoar(); for (let i = 0; i < 9; i++) tick(1 / 30); }
    if (name === 'cards') { G.pendingCards = 1; G.slowT = 0; openCards(); }
    pose();
  }
  G.noRender = false; tick(0.001);
  if (name !== 'cards' && name !== 'hub' && name !== 'hero' && name !== 'cover') G.state = 'pause';
  document.title = 'shot-ready';
}
if (DEV && QS.get('shot')) runShot(QS.get('shot'));
