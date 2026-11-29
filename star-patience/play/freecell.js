// FreeCell: acht stapels, alle kaarten open, vier vrije cellen en vier eindstapels.
// Zelfde soort functies als rules.js, zodat game.js beide op dezelfde manier kan gebruiken.
// Toestand: { mode: 'freecell', seed, tableau: [8 stapels], cells: [4 kaarten of null], found: [4], moves }
// Stapel-adressen: { t: 'tab', i: 0..7 }, { t: 'cell', i: 0..3 }, { t: 'found', i: 0..3 }.
import { SUITS, isRed, rng, canOnFound, cardId } from './rules.js';

export function newFreecell(seed) {
  const rand = rng(seed ^ 0xfc11);
  const deck = [];
  for (const s of SUITS) for (let r = 1; r <= 13; r++) deck.push({ s, r, up: true });
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const tableau = [[], [], [], [], [], [], [], []];
  deck.forEach((c, k) => tableau[k % 8].push(c));
  return { mode: 'freecell', seed, tableau, cells: [null, null, null, null], found: [[], [], [], []], moves: 0 };
}

const clone = (st) => JSON.parse(JSON.stringify(st));

// Een cel is een "stapel" van 0 of 1 kaart.
export function pile(st, ref) {
  if (ref.t === 'tab') return st.tableau[ref.i];
  if (ref.t === 'found') return st.found[ref.i];
  if (ref.t === 'cell') return st.cells[ref.i] ? [st.cells[ref.i]] : [];
  return [];
}

const fits = (card, onto) => isRed(card.s) !== isRed(onto.s) && onto.r === card.r + 1;

// Liggen de kaarten vanaf `index` als nette reeks (afwisselend rood-zwart, steeds één lager)?
function isRun(p, index) {
  for (let k = index + 1; k < p.length; k++) if (!fits(p[k], p[k - 1])) return false;
  return true;
}

export const freeCells = (st) => st.cells.filter((c) => !c).length;
const emptyCols = (st) => st.tableau.filter((p) => !p.length).length;

// Hoeveel kaarten mag je in één keer verplaatsen? (zoals met losse zetten via lege cellen en stapels)
export function maxMove(st, toEmpty) {
  return (freeCells(st) + 1) * 2 ** Math.max(0, emptyCols(st) - (toEmpty ? 1 : 0));
}

export function canPick(st, from, index) {
  const p = pile(st, from);
  if (index < 0 || index >= p.length) return false;
  if (from.t === 'found') return false; // eindstapels blijven liggen
  if (from.t === 'cell') return index === 0;
  return isRun(p, index);
}

export function canMove(st, from, index, to) {
  if (!canPick(st, from, index)) return false;
  if (to.t === from.t && to.i === from.i) return false;
  const p = pile(st, from);
  const card = p[index];
  const n = p.length - index;
  if (to.t === 'found') return n === 1 && canOnFound(card, st.found[to.i], to.i);
  if (to.t === 'cell') return n === 1 && !st.cells[to.i];
  if (to.t === 'tab') {
    const q = st.tableau[to.i];
    if (!q.length) return n <= maxMove(st, true);
    return fits(card, q[q.length - 1]) && n <= maxMove(st, false);
  }
  return false;
}

export function move(st, from, index, to) {
  if (!canMove(st, from, index, to)) return null;
  const s = clone(st);
  let cards;
  if (from.t === 'cell') {
    cards = [s.cells[from.i]];
    s.cells[from.i] = null;
  } else cards = pile(s, from).splice(index);
  if (to.t === 'cell') s.cells[to.i] = cards[0];
  else pile(s, to).push(...cards);
  s.moves++;
  return s;
}

export const draw = () => null; // geen stapel in FreeCell

// Beste plek voor een getikte kaart: eindstapel, dan een stapel met kaarten, dan een lege stapel, dan een cel.
export function findBestMove(st, from, index) {
  if (!canPick(st, from, index)) return null;
  const n = pile(st, from).length - index;
  if (n === 1) for (let i = 0; i < 4; i++) if (canMove(st, from, index, { t: 'found', i })) return { t: 'found', i };
  const start = from.t === 'tab' ? from.i + 1 : 0;
  let empty = null;
  for (let k = 0; k < 8; k++) {
    const to = { t: 'tab', i: (start + k) % 8 };
    if (!canMove(st, from, index, to)) continue;
    if (st.tableau[to.i].length) return to;
    if (!empty) empty = to;
  }
  if (empty && !(from.t === 'tab' && index === 0)) return empty;
  if (n === 1 && from.t === 'tab') for (let i = 0; i < 4; i++) if (!st.cells[i]) return { t: 'cell', i };
  return null;
}

export const isWon = (st) => st.found.every((f) => f.length === 13);

const tops = (st) => [...st.cells.map((_, i) => ({ t: 'cell', i })), ...st.tableau.map((_, i) => ({ t: 'tab', i }))];

export function autoStep(st) {
  for (const from of tops(st)) {
    const p = pile(st, from);
    if (!p.length) continue;
    for (let i = 0; i < 4; i++) {
      const to = { t: 'found', i };
      if (canMove(st, from, p.length - 1, to)) return { from, index: p.length - 1, to };
    }
  }
  return null;
}

export const applyStep = (st, step) => (step.draw ? null : move(st, step.from, step.index, step.to));

// Stappen om af te maken als alleen nog kaarten naar de eindstapels hoeven, anders null.
export function autoPlan(st) {
  if (isWon(st)) return null;
  const steps = [];
  let s = st;
  while (!isWon(s)) {
    const step = autoStep(s);
    if (!step) return null;
    steps.push(step);
    s = applyStep(s, step);
  }
  return steps;
}
export const canAutoComplete = (st) => !!autoPlan(st);

// Tip: naar de eindstapel, een reeks op een kaart (die iets vrijmaakt), een cel leegmaken,
// een reeks naar een lege stapel, en anders een kaart in een vrije cel.
export function findHint(st) {
  for (const from of tops(st)) {
    const p = pile(st, from);
    if (!p.length) continue;
    for (let i = 0; i < 4; i++) {
      const to = { t: 'found', i };
      if (canMove(st, from, p.length - 1, to)) return { from, index: p.length - 1, to };
    }
  }
  const tabs = st.tableau.map((_, i) => ({ t: 'tab', i }));
  const runStart = (p) => {
    let k = p.length - 1;
    while (k > 0 && fits(p[k], p[k - 1])) k--;
    return k;
  };
  // reeks op een andere kaart; liefst één die een stapel leeg maakt of een lagere kaart vrijmaakt
  let fallback = null;
  for (const from of tabs) {
    const p = pile(st, from);
    if (!p.length) continue;
    for (let index = runStart(p); index < p.length; index++) {
      for (const to of tabs) {
        if (!st.tableau[to.i].length || !canMove(st, from, index, to)) continue;
        if (index === runStart(p)) return { from, index, to };
        if (!fallback) fallback = { from, index, to };
      }
    }
  }
  if (fallback) return fallback;
  for (let i = 0; i < 4; i++) {
    if (!st.cells[i]) continue;
    const from = { t: 'cell', i };
    for (const to of tabs) if (canMove(st, from, 0, to)) return { from, index: 0, to };
  }
  for (const from of tabs) {
    const p = pile(st, from);
    const index = runStart(p);
    if (!p.length || index === 0) continue;
    for (const to of tabs) if (!st.tableau[to.i].length && canMove(st, from, index, to)) return { from, index, to };
  }
  const cell = st.cells.findIndex((c) => !c);
  if (cell >= 0) {
    // de bovenste kaart van de stapel met de laagste kaart erin
    let best = null, low = 99;
    tabs.forEach((from) => {
      const p = pile(st, from);
      if (!p.length) return;
      const m = Math.min(...p.map((c) => c.r));
      if (m < low) {
        low = m;
        best = from;
      }
    });
    if (best) return { from: best, index: pile(st, best).length - 1, to: { t: 'cell', i: cell } };
  }
  return null;
}

// ---------- oplosser (offline en voor de tests) ----------
// Best-first zoeken met losse zetten van één kaart; veilige zetten naar de eindstapel gaan vanzelf.
// Geeft winnende stappen (voor applyStep) of null.
const enc = (c) => SUITS.indexOf(c.s) * 13 + (c.r - 1);
const sOf = (n) => (n / 13) | 0;
const rOf = (n) => n % 13;
const redN = (n) => sOf(n) === 1 || sOf(n) === 2;
const fitsN = (n, onto) => redN(n) !== redN(onto) && rOf(onto) === rOf(n) + 1;

export function solve(st, { limit = 150000 } = {}) {
  const start = {
    cols: st.tableau.map((p) => p.map(enc)),
    cells: st.cells.map((c) => (c ? enc(c) : -1)),
    found: st.found.map((f) => f.length),
    path: null,
  };
  const rec = (s, step) => (s.path = { prev: s.path, step });
  const copy = (s) => ({ cols: s.cols.map((c) => c.slice()), cells: s.cells.slice(), found: s.found.slice(), path: s.path });
  const canF = (s, n) => s.found[sOf(n)] === rOf(n);
  function autoplay(s) {
    let changed = true;
    while (changed) {
      changed = false;
      const safe = (n) => {
        const r = rOf(n);
        if (r <= 1) return true;
        const opp = redN(n) ? [0, 3] : [1, 2];
        return s.found[opp[0]] >= r && s.found[opp[1]] >= r;
      };
      for (let i = 0; i < 4; i++) {
        const n = s.cells[i];
        if (n >= 0 && canF(s, n) && safe(n)) {
          rec(s, { from: { t: 'cell', i }, index: 0, to: { t: 'found', i: sOf(n) } });
          s.cells[i] = -1;
          s.found[sOf(n)]++;
          changed = true;
        }
      }
      s.cols.forEach((c, i) => {
        const n = c[c.length - 1];
        if (n !== undefined && canF(s, n) && safe(n)) {
          rec(s, { from: { t: 'tab', i }, index: c.length - 1, to: { t: 'found', i: sOf(n) } });
          c.pop();
          s.found[sOf(n)]++;
          changed = true;
        }
      });
    }
  }
  const key = (s) => s.cols.map((c) => c.join(',')).sort().join('|') + '#' + s.cells.filter((n) => n >= 0).sort((a, b) => a - b).join(',');
  function score(s) {
    let h = 0;
    for (const f of s.found) h += (13 - f) * 3;
    for (const c of s.cols) {
      let min = 99;
      for (const n of c) {
        if (rOf(n) > min) h += 1; // ligt op een lagere kaart
        min = Math.min(min, rOf(n));
      }
    }
    h += s.cells.filter((n) => n >= 0).length * 0.6;
    return h;
  }
  // binaire heap op score
  const heap = [];
  const push = (s) => {
    s.h = score(s);
    heap.push(s);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p].h <= heap[i].h) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && heap[l].h < heap[m].h) m = l;
        if (r < heap.length && heap[r].h < heap[m].h) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  autoplay(start);
  const seen = new Set();
  push(start);
  let nodes = 0;
  while (heap.length) {
    const s = pop();
    if (s.found.every((f) => f === 13)) {
      const out = [];
      for (let p = s.path; p; p = p.prev) out.push(p.step);
      return out.reverse();
    }
    const k = key(s);
    if (seen.has(k)) continue;
    seen.add(k);
    if (++nodes > limit) return null;
    const kid = (step, fn) => {
      const c = copy(s);
      rec(c, step);
      fn(c);
      autoplay(c);
      if (!seen.has(key(c))) push(c);
    };
    const freeCell = s.cells.indexOf(-1);
    s.cols.forEach((c, i) => {
      const n = c[c.length - 1];
      if (n === undefined) return;
      let toEmpty = false; // naar één lege stapel is genoeg
      const step = (to) => ({ from: { t: 'tab', i }, index: c.length - 1, to });
      if (canF(s, n)) kid(step({ t: 'found', i: sOf(n) }), (x) => { x.cols[i].pop(); x.found[sOf(n)]++; });
      s.cols.forEach((d, j) => {
        if (j === i) return;
        const onto = d[d.length - 1];
        if (onto === undefined) {
          if (c.length === 1 || toEmpty) return;
          toEmpty = true;
          kid(step({ t: 'tab', i: j }), (x) => x.cols[j].push(x.cols[i].pop()));
        } else if (fitsN(n, onto)) kid(step({ t: 'tab', i: j }), (x) => x.cols[j].push(x.cols[i].pop()));
      });
      if (freeCell >= 0) kid(step({ t: 'cell', i: freeCell }), (x) => (x.cells[freeCell] = x.cols[i].pop()));
    });
    s.cells.forEach((n, i) => {
      if (n < 0) return;
      const step = (to) => ({ from: { t: 'cell', i }, index: 0, to });
      if (canF(s, n)) kid(step({ t: 'found', i: sOf(n) }), (x) => { x.cells[i] = -1; x.found[sOf(n)]++; });
      let emptyCell = false;
      s.cols.forEach((d, j) => {
        const onto = d[d.length - 1];
        if (onto === undefined) {
          if (emptyCell) return;
          emptyCell = true;
          kid(step({ t: 'tab', i: j }), (x) => { x.cols[j].push(n); x.cells[i] = -1; });
        } else if (fitsN(n, onto)) kid(step({ t: 'tab', i: j }), (x) => { x.cols[j].push(n); x.cells[i] = -1; });
      });
    });
  }
  return null;
}

export { cardId };
