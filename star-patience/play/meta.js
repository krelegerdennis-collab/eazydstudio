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
];

// Elke volle constellatie geeft een kaartrug. 'classic' heb je altijd.
export const BACKS = ['classic', ...CONSTELLATIONS.map((c) => c.id)];

export const newMeta = () => ({ dust: 0, earned: 0, lit: {}, back: 'classic' });

export function loadMeta(raw) {
  const m = { ...newMeta(), ...(raw || {}) };
  m.lit = { ...(raw && raw.lit) };
  m.daily = { ...(raw && raw.daily) };
  if (!BACKS.includes(m.back)) m.back = 'classic';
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

export function chooseBack(m, back) {
  return unlocked(m).includes(back) ? { ...m, back } : m;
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
