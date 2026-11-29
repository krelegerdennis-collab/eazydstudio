// Sterrenpieken: drie pieken van kaarten. Tik een vrije kaart die één hoger of lager is dan de open
// kaart (aas en koning sluiten op elkaar aan). Puur, zonder DOM, zodat Node het kan testen.
// Toestand: { mode: 'peaks', seed, peaks: [28 kaarten of null], stock: [], waste: [], moves, streak, best, dust }
import { SUITS, rng, cardId } from './rules.js';

export const ROWS = [3, 6, 9, 10]; // rij 0 = toppen
export const ROW_START = [0, 3, 9, 18];
export const N = 28;

export function rowOf(i) {
  return i >= 18 ? 3 : i >= 9 ? 2 : i >= 3 ? 1 : 0;
}

// Welke kaarten liggen op kaart i (in de rij eronder, die dichter bij de speler ligt)?
export function coveredBy(i) {
  const r = rowOf(i);
  const p = i - ROW_START[r];
  if (r === 3) return [];
  if (r === 2) return [18 + p, 18 + p + 1];
  if (r === 1) return [9 + p + Math.floor(p / 2), 9 + p + Math.floor(p / 2) + 1];
  return [3 + 2 * p, 3 + 2 * p + 1];
}
const COVER = Array.from({ length: N }, (_, i) => coveredBy(i));

export const isFree = (st, i) => !!st.peaks[i] && COVER[i].every((j) => !st.peaks[j]);

export function newPeaks(seed) {
  const rand = rng(seed ^ 0x5eed);
  const deck = [];
  for (const s of SUITS) for (let r = 1; r <= 13; r++) deck.push({ s, r, up: false });
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const peaks = deck.slice(0, N);
  const stock = deck.slice(N);
  const first = stock.pop();
  first.up = true;
  const st = { mode: 'peaks', seed, peaks, stock, waste: [first], moves: 0, streak: 0, best: 0, dust: 0 };
  flipFree(st);
  return st;
}

function flipFree(st) {
  st.peaks.forEach((c, i) => {
    if (c) c.up = isFree(st, i);
  });
}

const clone = (st) => JSON.parse(JSON.stringify(st));

export function fits(a, b) {
  const d = Math.abs(a.r - b.r);
  return d === 1 || d === 12;
}

// wild = Joker (hulpje): de kaart past altijd.
export const canPlay = (st, i, wild = false) => isFree(st, i) && (wild || fits(st.peaks[i], st.waste[st.waste.length - 1]));

// Sterrenstof per kaart: 1, en vanaf een reeks van 5 kaarten 2.
// Een top die weg is geeft 5, alles leeg geeft 25.
export function play(st, i, wild = false) {
  if (!canPlay(st, i, wild)) return null;
  const s = clone(st);
  const c = s.peaks[i];
  s.peaks[i] = null;
  c.up = true;
  s.waste.push(c);
  s.streak++;
  s.best = Math.max(s.best, s.streak);
  s.dust += s.streak >= 5 ? 2 : 1;
  if (i < 3) s.dust += 5;
  if (isWon(s)) s.dust += 25;
  s.moves++;
  flipFree(s);
  return s;
}

export function draw(st) {
  if (!st.stock.length) return null;
  const s = clone(st);
  const c = s.stock.pop();
  c.up = true;
  s.waste.push(c);
  // Reeksbewaker (hulpje): één keer pakken zonder dat de reeks stopt.
  if (s.keepStreak) s.keepStreak = false;
  else s.streak = 0;
  s.moves++;
  return s;
}

export const isWon = (st) => st.peaks.every((c) => !c);
export const playable = (st) => st.peaks.map((_, i) => i).filter((i) => canPlay(st, i));
export const isStuck = (st) => !isWon(st) && !st.stock.length && !playable(st).length;

// Tip: een speelbare kaart (de onderste eerst, die maakt het meest vrij), anders de stapel.
export function findHint(st) {
  const p = playable(st);
  if (p.length) return { i: p[p.length - 1] };
  if (st.stock.length) return { draw: true };
  return null;
}

// Oplosser: zoekt of alle pieken leeg kunnen. Geeft de stappen terug ({ i } of { draw: true }) of null.
export function solve(st, { limit = 200000 } = {}) {
  const seen = new Set();
  let nodes = 0;
  const path = [];
  function rec(s) {
    if (isWon(s)) return true;
    let mask = 0;
    s.peaks.forEach((c, i) => {
      if (c) mask |= 1 << i;
    });
    const key = mask + ':' + s.stock.length + ':' + cardId(s.waste[s.waste.length - 1]);
    if (seen.has(key)) return false;
    seen.add(key);
    if (++nodes > limit) throw new Error('limit');
    const opts = playable(s);
    for (const i of opts.reverse()) {
      path.push({ i });
      if (rec(play(s, i))) return true;
      path.pop();
    }
    if (s.stock.length) {
      path.push({ draw: true });
      if (rec(draw(s))) return true;
      path.pop();
    }
    return false;
  }
  try {
    return rec(st) ? path.slice() : null;
  } catch {
    return null;
  }
}

export const applyStep = (st, step) => (step.draw ? draw(st) : play(st, step.i));
