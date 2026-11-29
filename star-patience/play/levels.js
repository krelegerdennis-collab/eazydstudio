// Sterrenreis: eindeloos veel levels, gemaakt uit het levelnummer. Puur, zonder DOM.
// Elk level is een vaste, winbare pot: een seed uit een winbare lijst plus een "variant"
// (kleuren verwisselen, bij Sterrenpieken ook alle waarden een stap opschuiven). Een variant
// verandert hoe de pot eruitziet, niet of hij te winnen is.
import * as R from './rules.js';
import * as P from './peaks.js';
import * as F from './freecell.js';
import { WINNABLE } from './winnable.js';
import { WINNABLE_PEAKS } from './winnable_peaks.js';
import { WINNABLE_FREECELL } from './winnable_freecell.js';
import { EASY_K1, EASY_PEAKS } from './levels_data.js';

export const WORLD_SIZE = 15;

// Echte nevels (vrij te gebruiken namen); na de laatste begint de rij opnieuw met een volgnummer.
export const NEBULAE = [
  { nl: 'Orionnevel', en: 'Orion Nebula', hue: 205 },
  { nl: 'Lagunenevel', en: 'Lagoon Nebula', hue: 320 },
  { nl: 'Krabnevel', en: 'Crab Nebula', hue: 25 },
  { nl: 'Adelaarsnevel', en: 'Eagle Nebula', hue: 160 },
  { nl: 'Rozetnevel', en: 'Rosette Nebula', hue: 345 },
  { nl: 'Trifidnevel', en: 'Trifid Nebula', hue: 270 },
  { nl: 'Kattenoognevel', en: "Cat's Eye Nebula", hue: 180 },
  { nl: 'Ringnevel', en: 'Ring Nebula', hue: 45 },
  { nl: 'Helixnevel', en: 'Helix Nebula', hue: 190 },
  { nl: 'Carinanevel', en: 'Carina Nebula', hue: 15 },
  { nl: 'Sluiernevel', en: 'Veil Nebula', hue: 230 },
  { nl: 'Paardenkopnevel', en: 'Horsehead Nebula', hue: 300 },
];

export function hash(n, salt) {
  let h = 2166136261;
  const s = salt + ':' + n;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h ^= h >>> 15;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  return h >>> 0;
}

export function world(n) {
  const w = Math.floor((n - 1) / WORLD_SIZE);
  const neb = NEBULAE[w % NEBULAE.length];
  return { index: w + 1, nl: neb.nl, en: neb.en, hue: neb.hue, round: Math.floor(w / NEBULAE.length) + 1, first: w * WORLD_SIZE + 1, last: (w + 1) * WORLD_SIZE };
}

// Welke spelvorm? Eerst rustig Klassiek, dan komen Sterrenpieken, 3 kaarten en FreeCell erbij.
// Modi: 'k1' (Klassiek, 1 kaart), 'k3' (Klassiek, 3 kaarten), 'peaks', 'freecell'.
export function modeOf(n) {
  if (n <= 7) return 'k1';
  if (n === 8) return 'peaks';
  if (n <= 30) return n % 3 === 2 ? 'peaks' : 'k1';
  if (n === 31) return 'k3';
  if (n <= 45) return ['k3', 'k1', 'peaks'][n % 3];
  if (n === 46) return 'freecell';
  const h = hash(n, 'mode') % 100;
  return h < 35 ? 'k1' : h < 65 ? 'peaks' : h < 80 ? 'k3' : 'freecell';
}

// Het eerste level waarin een spelvorm voorkomt (daar krijg je de uitleg).
export const FIRST_OF = { k1: 1, peaks: 8, k3: 31, freecell: 46 };

const VARIANTS = { k1: 8, k3: 8, freecell: 8, peaks: 24 * 13 };

// Welke lijst met potten? De eerste 30 levels gebruiken de makkelijke potten.
function listOf(n, mode) {
  if (mode === 'k1') return n <= 30 ? ['k1e', EASY_K1] : ['k1', WINNABLE[1]];
  if (mode === 'peaks') return n <= 30 ? ['pe', EASY_PEAKS] : ['p', WINNABLE_PEAKS];
  if (mode === 'k3') return ['k3', WINNABLE[3]];
  return ['f', WINNABLE_FREECELL];
}

// Het hoeveelste level met dezelfde lijst is dit? (bijgehouden, zodat het snel blijft bij hoge levels)
const ordCache = { upTo: 0, count: {}, ord: [0] };
function ordinal(n) {
  while (ordCache.upTo < n) {
    const k = ++ordCache.upTo;
    const key = listOf(k, modeOf(k))[0];
    ordCache.count[key] = (ordCache.count[key] || 0) + 1;
    ordCache.ord[k] = ordCache.count[key];
  }
  return ordCache.ord[n];
}

const gcd = (a, b) => (b ? gcd(b, a % b) : a);

// Elk level krijgt een eigen combinatie van pot en variant: een vaste door elkaar gehusselde volgorde
// (a·k + b mod N) loopt alle N combinaties langs voordat er één terugkomt.
export function levelSpec(n) {
  const mode = modeOf(n);
  const [key, list] = listOf(n, mode);
  const N = list.length * VARIANTS[mode];
  let a = (hash(0, key + ':a') % N) | 1;
  while (gcd(a, N) !== 1) a += 2;
  const b = hash(0, key + ':b') % N;
  const k = (((ordinal(n) - 1) % N) * a + b) % N;
  return { n, mode, seed: list[k % list.length], variant: Math.floor(k / list.length) };
}

// Kleuren verwisselen zonder iets aan het spel te veranderen: rood blijft samen, zwart blijft samen.
export function colorMap(v) {
  const m = { S: 'S', H: 'H', D: 'D', C: 'C' };
  if (v & 1) [m.H, m.D] = ['D', 'H'];
  if (v & 2) [m.S, m.C] = ['C', 'S'];
  if (v & 4) return { S: m.H, C: m.D, H: m.S, D: m.C };
  return m;
}
const PERMS = (() => {
  const out = [];
  const go = (rest, acc) => (rest.length ? rest.forEach((x, i) => go([...rest.slice(0, i), ...rest.slice(i + 1)], [...acc, x])) : out.push(acc));
  go(['S', 'H', 'D', 'C'], []);
  return out;
})();

export function relabel(st, mode, v) {
  let suit, shift = 0;
  if (mode === 'peaks') {
    const p = PERMS[v % 24];
    suit = { S: p[0], H: p[1], D: p[2], C: p[3] };
    shift = Math.floor(v / 24) % 13;
  } else suit = colorMap(v);
  const fix = (c) => {
    if (!c) return;
    c.s = suit[c.s];
    c.r = ((c.r - 1 + shift) % 13) + 1;
  };
  for (const key of ['tableau', 'found']) if (st[key]) st[key].forEach((p) => p.forEach(fix));
  for (const key of ['stock', 'waste', 'peaks', 'cells']) if (st[key]) st[key].forEach(fix);
  return st;
}

export function dealLevel(n) {
  const spec = levelSpec(n);
  const st =
    spec.mode === 'peaks' ? P.newPeaks(spec.seed) :
    spec.mode === 'freecell' ? F.newFreecell(spec.seed) :
    R.newDeal(spec.seed, spec.mode === 'k3' ? 3 : 1);
  relabel(st, spec.mode, spec.variant);
  if (spec.mode === 'peaks') st.peaks.forEach((c, i) => c && (c.up = P.isFree(st, i)));
  st.level = n;
  st.levelMode = spec.mode;
  return st;
}

// ---------- voortgang ----------
// cur = het hoogste level dat open is. stars = één cijfer (0-3) per level, als tekst: kort te bewaren.
export const newProgress = () => ({ cur: 1, stars: '' });
export const loadProgress = (raw) => ({ cur: Math.max(1, (raw && raw.cur) | 0) || 1, stars: (raw && typeof raw.stars === 'string' && raw.stars) || '' });
export const starsOf = (pr, n) => Number(pr.stars[n - 1] || 0);
export const isOpen = (pr, n) => n >= 1 && n <= pr.cur;
export const totalStars = (pr) => [...pr.stars].reduce((a, c) => a + Number(c), 0);

// 3 sterren: zonder Tip, Terug of hulpje. 2: zonder Tip. 1: gewonnen.
export const starsFor = (st) => (st.usedHint ? 1 : st.usedUndo || st.usedBoost ? 2 : 3);

// Sterrenstof: 10 voor de eerste keer winnen, 5 per ster (bij opnieuw spelen alleen voor nieuwe sterren),
// en 50 extra als je met dit level voor het eerst een wereld uitspeelt.
export function complete(pr, n, stars) {
  const old = starsOf(pr, n);
  const nw = Math.max(old, stars);
  const s = pr.stars.padEnd(n, '0');
  const first = old === 0;
  const worldDone = first && n % WORLD_SIZE === 0;
  const gain = (first ? 10 : 0) + 5 * (nw - old) + (worldDone ? 50 : 0);
  return {
    pr: { cur: Math.max(pr.cur, n + 1), stars: s.slice(0, n - 1) + nw + s.slice(n) },
    gain,
    first,
    worldDone,
    stars: nw,
  };
}
