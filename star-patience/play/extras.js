// Extra's rond het spel: dagelijkse beloning, dagdoelen, sterrenregen, stickers, hulpjes,
// seizoenen en begroeting. Puur, zonder DOM; alles werkt op het meta-object uit meta.js.
import { dayKey, prevDay, addDust } from './meta.js';
import { SUITS, canOnFound } from './rules.js';

const hashStr = (s) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

// ---------- hulpjes ----------
// peek = Kijkje (dichte kaarten even zien), magic = Toverstaf (volgende kaart naar de eindstapel),
// joker = Joker (Sterrenpieken: één kaart past altijd), keep = Reeksbewaker (Sterrenpieken: reeks blijft bij de stapel).
export const BOOSTERS = ['peek', 'magic', 'joker', 'keep'];
export const BOOST_COST = 30;
export const BOOST_FOR = { klondike: ['peek', 'magic'], freecell: ['magic'], peaks: ['peek', 'joker', 'keep'] };

export const boosters = (m) => ({ peek: 0, magic: 0, joker: 0, keep: 0, ...(m.boosters || {}) });
export const giveBooster = (m, id, n = 1) => ({ ...m, boosters: { ...boosters(m), [id]: boosters(m)[id] + n } });
export function useBooster(m, id) {
  const b = boosters(m);
  if (b[id] > 0) return { ...m, boosters: { ...b, [id]: b[id] - 1 } };
  if (m.dust >= BOOST_COST) return { ...m, dust: m.dust - BOOST_COST };
  return null;
}

// Toverstaf: de laagste kaart die een eindstapel nodig heeft, gaat er meteen heen, waar hij ook ligt.
// Werkt op Klassiek en FreeCell. Geeft een nieuwe toestand of null.
export function magic(st) {
  const s = JSON.parse(JSON.stringify(st));
  let best = null;
  const consider = (c, where) => {
    const i = SUITS.indexOf(c.s);
    if (!canOnFound(c, s.found[i], i)) return;
    if (!best || c.r < best.c.r) best = { c, i, where };
  };
  (s.tableau || []).forEach((p, pi) => p.forEach((c, k) => consider(c, { t: 'tab', pi, k })));
  (s.stock || []).forEach((c, k) => consider(c, { t: 'stock', k }));
  (s.waste || []).forEach((c, k) => consider(c, { t: 'waste', k }));
  (s.cells || []).forEach((c, k) => c && consider(c, { t: 'cell', k }));
  if (!best) return null;
  const w = best.where;
  if (w.t === 'tab') {
    const p = s.tableau[w.pi];
    p.splice(w.k, 1);
    // Wat erboven lag, schuift omlaag. Een dichte kaart bovenop draait om; open kaarten op een dichte kaart ook.
    if (p.length) p[p.length - 1].up = true;
    for (let k = 1; k < p.length; k++) if (p[k - 1].up) p[k].up = true;
  } else if (w.t === 'stock') s.stock.splice(w.k, 1);
  else if (w.t === 'waste') s.waste.splice(w.k, 1);
  else s.cells[w.k] = null;
  best.c.up = true;
  s.found[best.i].push(best.c);
  s.moves++;
  return s;
}

// ---------- dagelijkse beloning (7 dagen op rij, daarna opnieuw) ----------
export const REWARDS = [
  { dust: 20 },
  { boost: 'peek' },
  { dust: 30 },
  { boost: 'magic' },
  { dust: 40 },
  { boost: 'joker' },
  { dust: 100, boost: 'magic', boost2: 'keep' },
];
export function rewardStatus(m, key = dayKey()) {
  const r = m.reward || {};
  const claimed = r.last === key;
  const next = claimed ? r.day : r.last === prevDay(key) ? (r.day % 7) + 1 : 1;
  return { claimed, day: next };
}
export function claimReward(m, key = dayKey()) {
  const s = rewardStatus(m, key);
  if (s.claimed) return null;
  const rw = REWARDS[s.day - 1];
  let out = { ...m, reward: { last: key, day: s.day } };
  if (rw.dust) out = addDust(out, rw.dust);
  if (rw.boost) out = giveBooster(out, rw.boost);
  if (rw.boost2) out = giveBooster(out, rw.boost2);
  return { meta: out, day: s.day, reward: rw };
}

// ---------- sterrenregen: in het weekend dubbel sterrenstof ----------
export const isShower = (d = new Date()) => d.getDay() === 0 || d.getDay() === 6;

// ---------- dagdoelen ----------
// Elke dag drie doelen, voor iedereen dezelfde (gekozen uit de datum).
export const GOAL_TYPES = {
  levels: { target: 3 }, // speel 3 levels uit
  stars3: { target: 2 }, // haal 2 keer 3 sterren
  wins: { target: 5 }, // win 5 potten (alles telt)
  peaks: { target: 2 }, // win 2 keer Sterrenpieken
  freecell: { target: 1 }, // win een FreeCell
  streak: { target: 8 }, // reeks van 8 in Sterrenpieken
  nohint: { target: 2 }, // win 2 potten zonder Tip
  daily: { target: 1 }, // win de pot van de dag
  canasta: { target: 1 }, // maak een canasta
};
export const GOALS_BONUS = 60;

export function todayGoals(m, key = dayKey()) {
  if (m.goals && m.goals.key === key) return m.goals;
  const ids = Object.keys(GOAL_TYPES);
  const pick = [];
  let k = 0;
  while (pick.length < 3) {
    const id = ids[hashStr(key + ':' + k++) % ids.length];
    if (!pick.includes(id)) pick.push(id);
  }
  return { key, list: pick.map((id) => ({ id, target: GOAL_TYPES[id].target, n: 0 })), bonus: false };
}

// Werk de doelen bij na een gebeurtenis. ev = { win, kind: 'k'|'p'|'f', level, stars, daily, noHint, streak }
// Geeft { meta, done: [ids die nu klaar zijn], bonus: true als alle drie net klaar zijn }.
export function goalEvent(m, ev, key = dayKey()) {
  const g = todayGoals(m, key);
  const list = g.list.map((x) => ({ ...x }));
  const done = [];
  const bump = (id, v = 1, max = false) => {
    const x = list.find((y) => y.id === id);
    if (!x || x.n >= x.target) return;
    x.n = max ? Math.max(x.n, v) : x.n + v;
    if (x.n >= x.target) {
      x.n = x.target;
      done.push(id);
    }
  };
  if (ev.win) {
    bump('wins');
    if (ev.level) bump('levels');
    if (ev.level && ev.stars === 3) bump('stars3');
    if (ev.kind === 'p') bump('peaks');
    if (ev.kind === 'f') bump('freecell');
    if (ev.noHint) bump('nohint');
    if (ev.daily) bump('daily');
  }
  if (ev.streak) bump('streak', ev.streak, true);
  if (ev.canasta) bump('canasta', ev.canasta);
  let out = { ...m, goals: { key, list, bonus: g.bonus } };
  let bonus = false;
  if (!g.bonus && list.every((x) => x.n >= x.target)) {
    out = addDust({ ...out, goals: { ...out.goals, bonus: true } }, GOALS_BONUS);
    out = giveBooster(out, BOOSTERS[hashStr(key) % BOOSTERS.length]);
    bonus = true;
  }
  return { meta: out, done, bonus };
}

// ---------- stickers (verzamelboek) ----------
// ctx = { stats: {k,p,f}, prog: {cur, stars}, meta, totalStars, bestPeaksStreak }
const wins = (c) => c.stats.k.won + c.stats.p.won + c.stats.f.won;
export const STICKERS = [
  { id: 'win1', icon: '🂡', test: (c) => wins(c) >= 1 },
  { id: 'win10', icon: '✦', test: (c) => wins(c) >= 10 },
  { id: 'win100', icon: '✶', test: (c) => wins(c) >= 100 },
  { id: 'win1000', icon: '✺', test: (c) => wins(c) >= 1000 },
  { id: 'lv10', icon: '①', test: (c) => c.prog.cur > 10 },
  { id: 'lv50', icon: '⑤', test: (c) => c.prog.cur > 50 },
  { id: 'lv100', icon: '💯', test: (c) => c.prog.cur > 100 },
  { id: 'lv250', icon: '🌙', test: (c) => c.prog.cur > 250 },
  { id: 'lv500', icon: '🌟', test: (c) => c.prog.cur > 500 },
  { id: 'lv1000', icon: '🌌', test: (c) => c.prog.cur > 1000 },
  { id: 'lv2000', icon: '🚀', test: (c) => c.prog.cur > 2000 },
  { id: 'stars100', icon: '⭐', test: (c) => c.totalStars >= 100 },
  { id: 'stars1000', icon: '🌠', test: (c) => c.totalStars >= 1000 },
  { id: 'freecell', icon: '❖', test: (c) => c.stats.f.won >= 1 },
  { id: 'peaks10', icon: '▲', test: (c) => (c.bestPeaksStreak || 0) >= 10 },
  { id: 'peaks20', icon: '⛰', test: (c) => (c.bestPeaksStreak || 0) >= 20 },
  { id: 'daily7', icon: '☀', test: (c) => ((c.meta.daily && c.meta.daily.best) || 0) >= 7 },
  { id: 'daily30', icon: '🌞', test: (c) => ((c.meta.daily && c.meta.daily.best) || 0) >= 30 },
  { id: 'dust1000', icon: '✧', test: (c) => (c.meta.earned || 0) >= 1000 },
  { id: 'dust10000', icon: '💫', test: (c) => (c.meta.earned || 0) >= 10000 },
  { id: 'goals', icon: '🎯', test: (c) => (c.meta.goalDays || 0) >= 1 },
  { id: 'goals30', icon: '🏆', test: (c) => (c.meta.goalDays || 0) >= 30 },
  { id: 'canasta1', icon: '🂮', test: (c) => ((c.stats.c && c.stats.c.won) || 0) >= 1 },
  { id: 'canasta10', icon: '👑', test: (c) => ((c.stats.c && c.stats.c.won) || 0) >= 10 },
];
// Nieuwe stickers toevoegen aan meta.ach; geeft { meta, fresh: [stickers] }.
export function checkStickers(m, ctx, key = dayKey()) {
  const ach = { ...(m.ach || {}) };
  const fresh = [];
  for (const s of STICKERS) {
    if (!ach[s.id] && s.test({ ...ctx, meta: m })) {
      ach[s.id] = key;
      fresh.push(s);
    }
  }
  return { meta: fresh.length ? { ...m, ach } : m, fresh };
}

// ---------- mijlpalen: speciale kaartruggen ----------
export const MILESTONES = [
  { level: 100, back: 'gold' },
  { level: 500, back: 'aurora' },
  { level: 1000, back: 'galaxy' },
  { level: 2000, back: 'comet' },
];
export const milestoneBacks = (prog) => MILESTONES.filter((x) => prog.cur > x.level).map((x) => x.back);

// ---------- levels met iets extra's ----------
// Baaslevel: het laatste level van elke wereld. Schatkist: elk 10e level. Doel: om de 5 levels vanaf 25.
export const isBoss = (n) => n % 15 === 0;
export const hasChest = (n) => n % 10 === 0 && !isBoss(n);
export function goalOf(n) {
  if (n < 25 || n % 5 !== 0 || isBoss(n) || hasChest(n)) return null;
  return (n / 5) % 2 ? 'nohint' : 'noundo';
}
export const goalMet = (goal, st) => !goal || (goal === 'nohint' ? !st.usedHint && !st.usedBoost : !st.usedUndo);

// Inhoud van een schatkist of baasbeloning (vast per level).
export function chestOf(n) {
  const h = hashStr('chest:' + n);
  if (isBoss(n)) return { boost: BOOSTERS[h % 4], boost2: BOOSTERS[(h >> 3) % 4] };
  return h % 3 === 0 ? { dust: 40 } : { boost: BOOSTERS[h % 4] };
}
export function openChest(m, n) {
  const c = chestOf(n);
  let out = m;
  if (c.dust) out = addDust(out, c.dust);
  if (c.boost) out = giveBooster(out, c.boost);
  if (c.boost2) out = giveBooster(out, c.boost2);
  return { meta: out, chest: c };
}

// ---------- seizoenen en begroeting ----------
// Datumgebonden sfeer. Pasen volgt de echte paasdatum (algoritme van Meeus).
function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(y, month - 1, day, 12);
}
export function season(d = new Date()) {
  const m = d.getMonth() + 1, day = d.getDate();
  if (m === 12 || (m === 1 && day <= 6)) return 'winter'; // kerst en oud & nieuw
  if (m === 4 && day === 27) return 'kingsday';
  const e = easter(d.getFullYear());
  const diff = Math.round((new Date(d.getFullYear(), m - 1, day, 12) - e) / 86400000);
  if (diff >= -3 && diff <= 1) return 'easter';
  if (m === 10 || m === 11) return 'autumn';
  if (m >= 3 && m <= 5) return 'spring';
  if (m >= 6 && m <= 8) return 'summer';
  return 'none';
}
export const partOfDay = (d = new Date()) => (d.getHours() < 6 ? 'night' : d.getHours() < 12 ? 'morning' : d.getHours() < 18 ? 'afternoon' : 'evening');

export { easter as _easter };
