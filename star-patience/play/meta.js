// Sterrenstof en sterrenbeelden: de blijvende voortgang. Puur, zonder DOM.
// Sterrenbeelden zijn echte sterrenbeelden (vrij te gebruiken), vereenvoudigd getekend in een vak van 100×100.

export const STAR_COST = 20;

export const CONSTELLATIONS = [
  {
    id: 'lyra',
    name: { nl: 'Lier', en: 'Lyra' },
    stars: [[50, 12], [40, 42], [62, 46], [34, 84], [57, 88]],
    lines: [[0, 1], [0, 2], [1, 2], [1, 3], [2, 4], [3, 4]],
  },
  {
    id: 'cassiopeia',
    name: { nl: 'Cassiopeia', en: 'Cassiopeia' },
    stars: [[8, 38], [28, 70], [50, 44], [72, 74], [92, 32]],
    lines: [[0, 1], [1, 2], [2, 3], [3, 4]],
  },
  {
    id: 'cygnus',
    name: { nl: 'Zwaan', en: 'Cygnus' },
    stars: [[50, 8], [50, 38], [50, 62], [50, 92], [16, 32], [84, 46]],
    lines: [[0, 1], [1, 2], [2, 3], [4, 1], [1, 5]],
  },
  {
    id: 'ursa',
    name: { nl: 'Grote Beer', en: 'Big Dipper' },
    stars: [[6, 30], [24, 24], [40, 34], [55, 46], [60, 78], [86, 80], [90, 50]],
    lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 3]],
  },
  {
    id: 'orion',
    name: { nl: 'Orion', en: 'Orion' },
    stars: [[50, 6], [28, 22], [74, 24], [42, 52], [52, 54], [62, 56], [28, 92], [78, 88]],
    lines: [[0, 1], [0, 2], [1, 3], [2, 5], [3, 4], [4, 5], [3, 6], [5, 7]],
  },
  // Na de eerste vijf: nog tien echte sterrenbeelden (vereenvoudigd getekend).
  {
    id: 'leo',
    hue: 40,
    name: { nl: 'Leeuw', en: 'Leo' },
    stars: [[30, 40], [22, 26], [30, 12], [44, 16], [46, 30], [42, 48], [72, 52], [92, 66], [70, 74]],
    lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [5, 6], [6, 7], [7, 8], [8, 5]],
  },
  {
    id: 'scorpius',
    hue: 5,
    name: { nl: 'Schorpioen', en: 'Scorpius' },
    stars: [[8, 18], [16, 10], [22, 26], [34, 34], [44, 44], [50, 60], [56, 76], [70, 86], [86, 82], [92, 70]],
    lines: [[0, 2], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 9]],
  },
  {
    id: 'gemini',
    hue: 55,
    name: { nl: 'Tweelingen', en: 'Gemini' },
    stars: [[30, 8], [62, 12], [28, 40], [60, 44], [24, 72], [56, 78], [14, 90], [74, 92]],
    lines: [[0, 2], [2, 4], [4, 6], [1, 3], [3, 5], [5, 7], [2, 3]],
  },
  {
    id: 'taurus',
    hue: 15,
    name: { nl: 'Stier', en: 'Taurus' },
    stars: [[50, 56], [40, 46], [32, 38], [10, 12], [60, 48], [70, 40], [90, 14], [56, 66]],
    lines: [[0, 1], [1, 2], [2, 3], [0, 4], [4, 5], [5, 6], [0, 7]],
  },
  {
    id: 'ursaminor',
    hue: 210,
    name: { nl: 'Kleine Beer', en: 'Little Dipper' },
    stars: [[90, 12], [74, 22], [60, 34], [48, 48], [26, 52], [22, 74], [44, 70]],
    lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 3]],
  },
  {
    id: 'pegasus',
    hue: 240,
    name: { nl: 'Pegasus', en: 'Pegasus' },
    stars: [[30, 30], [70, 30], [70, 70], [30, 70], [10, 16], [88, 84], [96, 60]],
    lines: [[0, 1], [1, 2], [2, 3], [3, 0], [0, 4], [2, 5], [2, 6]],
  },
  {
    id: 'andromeda',
    hue: 290,
    name: { nl: 'Andromeda', en: 'Andromeda' },
    stars: [[10, 70], [34, 58], [58, 44], [86, 30], [44, 34], [52, 18]],
    lines: [[0, 1], [1, 2], [2, 3], [1, 4], [4, 5]],
  },
  {
    id: 'aquila',
    hue: 175,
    name: { nl: 'Arend', en: 'Aquila' },
    stars: [[50, 10], [50, 36], [42, 30], [58, 42], [20, 52], [80, 30], [50, 88]],
    lines: [[0, 1], [2, 1], [1, 3], [1, 4], [1, 5], [1, 6]],
  },
  {
    id: 'corona',
    hue: 330,
    name: { nl: 'Noorderkroon', en: 'Corona Borealis' },
    stars: [[10, 40], [24, 62], [42, 72], [60, 70], [76, 58], [90, 38], [52, 76]],
    lines: [[0, 1], [1, 2], [2, 6], [6, 3], [3, 4], [4, 5]],
  },
  {
    id: 'sagittarius',
    hue: 100,
    name: { nl: 'Boogschutter', en: 'Sagittarius' },
    stars: [[20, 60], [40, 56], [44, 78], [24, 82], [48, 36], [64, 46], [70, 66], [86, 30]],
    lines: [[0, 1], [1, 2], [2, 3], [3, 0], [1, 4], [4, 5], [5, 1], [5, 6], [6, 2], [5, 7]],
  },
];

// Elke volle constellatie geeft een kaartrug. 'classic' heb je altijd.
export const BACKS = ['classic', ...CONSTELLATIONS.map((c) => c.id)];

// Kleuren van de kaartruggen. De eerste staan vast; voor de rest komt de kleur uit de tint (hue).
const FIXED = {
  classic: ['#1b2a78', '#0d1440', 'rgba(63,224,255,.35)', 'rgba(255,154,60,.9)', 'rgba(63,224,255,.55)'],
  lyra: ['#0f6d7a', '#062a3a', 'rgba(120,255,230,.4)', 'rgba(255,255,255,.9)', 'rgba(120,255,230,.6)'],
  cassiopeia: ['#5a2a9a', '#1d0d44', 'rgba(210,150,255,.4)', 'rgba(255,200,255,.95)', 'rgba(210,150,255,.6)'],
  cygnus: ['#1f6a4a', '#0a2a24', 'rgba(150,255,170,.35)', 'rgba(255,240,150,.95)', 'rgba(150,255,170,.55)'],
  ursa: ['#8a4a12', '#2a1406', 'rgba(255,190,90,.45)', 'rgba(255,255,255,.95)', 'rgba(255,190,90,.65)'],
  orion: ['#8a1d4a', '#2a0718', 'rgba(255,120,170,.4)', 'rgba(255,220,160,.95)', 'rgba(255,140,180,.6)'],
  // mijlpalen (levels 100, 500, 1000, 2000)
  gold: ['#b8860b', '#3a2604', 'rgba(255,215,0,.55)', 'rgba(255,255,255,.95)', 'rgba(255,215,0,.85)'],
  aurora: ['#1e8a6a', '#2a1060', 'rgba(120,255,200,.5)', 'rgba(255,180,255,.95)', 'rgba(140,255,210,.75)'],
  galaxy: ['#3a1a7a', '#05030f', 'rgba(255,120,255,.45)', 'rgba(140,220,255,.95)', 'rgba(200,160,255,.8)'],
  comet: ['#0a5a9a', '#020a1a', 'rgba(255,255,255,.5)', 'rgba(255,200,120,.95)', 'rgba(220,240,255,.85)'],
};
export const MILESTONE_NAMES = {
  gold: { nl: 'Goud (level 100)', en: 'Gold (level 100)' },
  aurora: { nl: 'Noorderlicht (level 500)', en: 'Aurora (level 500)' },
  galaxy: { nl: 'Melkweg (level 1000)', en: 'Galaxy (level 1000)' },
  comet: { nl: 'Komeet (level 2000)', en: 'Comet (level 2000)' },
};
export function backVars(id) {
  let c = FIXED[id];
  if (!c) {
    const h = (CONSTELLATIONS.find((x) => x.id === id) || {}).hue ?? 220;
    c = [`hsl(${h},60%,32%)`, `hsl(${h},70%,10%)`, `hsla(${h},90%,70%,.4)`, 'rgba(255,255,255,.92)', `hsla(${h},90%,72%,.6)`];
  }
  return { '--bk1': c[0], '--bk2': c[1], '--bk-glow': c[2], '--bk-star': c[3], '--bk-edge': c[4] };
}

export const newMeta = () => ({ dust: 0, earned: 0, lit: {}, back: 'classic' });

export function loadMeta(raw) {
  const m = { ...newMeta(), ...(raw || {}) };
  m.lit = { ...(raw && raw.lit) };
  m.daily = { ...(raw && raw.daily) };
  if (!BACKS.includes(m.back) && !FIXED[m.back]) m.back = 'classic';
  return m;
}

export const litCount = (m, c) => Math.min(m.lit[c.id] || 0, c.stars.length);
export const isDone = (m, c) => litCount(m, c) >= c.stars.length;

// Het sterrenbeeld waar je nu aan werkt (null als alles af is).
export const current = (m) => CONSTELLATIONS.find((c) => !isDone(m, c)) || null;

export function addDust(m, n) {
  return { ...m, dust: m.dust + n, earned: m.earned + n };
}

// Steek de volgende ster aan. Geeft { meta, done } terug, of null als het niet kan.
export function lightStar(m) {
  const c = current(m);
  if (!c || m.dust < STAR_COST) return null;
  const lit = { ...m.lit, [c.id]: litCount(m, c) + 1 };
  const meta = { ...m, dust: m.dust - STAR_COST, lit };
  return { meta, done: isDone(meta, c) ? c : null };
}

export const unlocked = (m) => BACKS.filter((b) => b === 'classic' || isDone(m, CONSTELLATIONS.find((c) => c.id === b)));

// extra = kaartruggen die je op een andere manier hebt verdiend (mijlpalen).
export function chooseBack(m, back, extra = []) {
  return unlocked(m).includes(back) || extra.includes(back) ? { ...m, back } : m;
}

// Sterrenstof voor een gewonnen klassieke pot.
export const klondikeDust = (drawCount) => (drawCount === 3 ? 60 : 40);

// ---------- Pot van de dag ----------
// Elke dag één vaste, winbare pot (Klassiek, 1 kaart) voor iedereen. Winnen geeft een bonus,
// en dagen op rij winnen bouwt een reeks op. Datums zijn lokale dagen als 'JJJJ-MM-DD'.
export const DAILY_BONUS = 50;

export const dayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function prevDay(key) {
  const [y, m, d] = key.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d - 1, 12)); // 12 uur: geen gedoe met zomertijd
}

// Vaste keuze uit de lijst met winbare seeds, afhankelijk van de datum.
export function dailySeed(key, list) {
  let h = 2166136261;
  for (const ch of key) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return list[(h >>> 0) % list.length];
}

export function dailyStatus(m, key) {
  const d = m.daily || {};
  const alive = d.last === key || d.last === prevDay(key);
  return { wonToday: d.last === key, streak: alive ? d.streak || 0 : 0, best: d.best || 0 };
}

// Bonus: 50, plus 10 per extra dag op rij (tot +50).
export const dailyBonus = (streak) => DAILY_BONUS + 10 * Math.min(Math.max(streak - 1, 0), 5);

export function winDaily(m, key) {
  const d = m.daily || {};
  if (d.last === key) return { meta: m, bonus: 0, streak: d.streak || 1 };
  const streak = d.last === prevDay(key) ? (d.streak || 0) + 1 : 1;
  const bonus = dailyBonus(streak);
  const meta = addDust({ ...m, daily: { last: key, streak, best: Math.max(d.best || 0, streak) } }, bonus);
  return { meta, bonus, streak };
}
