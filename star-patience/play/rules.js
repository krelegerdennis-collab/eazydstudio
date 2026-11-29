// Star Patience: Klondike-regels. Puur, zonder DOM, zodat Node het kan testen.
// Een kaart is { s: 'S'|'H'|'D'|'C', r: 1..13, up: bool }.
// Een stapel-adres is { t: 'stock'|'waste'|'found'|'tab', i }.
// De bovenste kaart van een stapel is het laatste element.

export const SUITS = ['S', 'H', 'D', 'C']; // vaste volgorde van de vier eindstapels
export const isRed = (s) => s === 'H' || s === 'D';
export const cardId = (c) => c.s + c.r;

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function newDeal(seed, drawCount = 1) {
  const rand = rng(seed);
  const deck = [];
  for (const s of SUITS) for (let r = 1; r <= 13; r++) deck.push({ s, r, up: false });
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const tableau = [[], [], [], [], [], [], []];
  let p = 0;
  for (let row = 0; row < 7; row++) for (let col = row; col < 7; col++) tableau[col].push(deck[p++]);
  for (const pile of tableau) pile[pile.length - 1].up = true;
  return { seed, drawCount, tableau, found: [[], [], [], []], stock: deck.slice(p), waste: [], moves: 0 };
}

export const clone = (st) => JSON.parse(JSON.stringify(st));

export function pile(st, ref) {
  switch (ref.t) {
    case 'stock': return st.stock;
    case 'waste': return st.waste;
    case 'found': return st.found[ref.i];
    case 'tab': return st.tableau[ref.i];
  }
  return null;
}

export const canOnFound = (card, f, i) => card.s === SUITS[i] && card.r === f.length + 1;

export function canOnTab(card, p) {
  if (!p.length) return card.r === 13;
  const top = p[p.length - 1];
  return top.up && isRed(top.s) !== isRed(card.s) && top.r === card.r + 1;
}

// Mag je de kaart op plek `index` (met alles erop) oppakken?
export function canPick(st, from, index) {
  const p = pile(st, from);
  if (!p || from.t === 'stock' || index < 0 || index >= p.length) return false;
  if (from.t !== 'tab' && index !== p.length - 1) return false;
  for (let k = index; k < p.length; k++) if (!p[k].up) return false;
  return true;
}

export function canMove(st, from, index, to) {
  if (!canPick(st, from, index)) return false;
  if (to.t === from.t && to.i === from.i) return false;
  const p = pile(st, from);
  const card = p[index];
  if (to.t === 'found') return p.length - index === 1 && canOnFound(card, st.found[to.i], to.i);
  if (to.t === 'tab') return canOnTab(card, st.tableau[to.i]);
  return false;
}

// Geeft een nieuwe toestand terug, of null als de zet niet mag.
export function move(st, from, index, to) {
  if (!canMove(st, from, index, to)) return null;
  const s = clone(st);
  const src = pile(s, from);
  pile(s, to).push(...src.splice(index));
  if (from.t === 'tab' && src.length) src[src.length - 1].up = true;
  s.moves++;
  return s;
}

// Kaart van de stapel pakken; is de stapel leeg, dan gaat de aflegstapel terug.
export function draw(st) {
  const s = clone(st);
  if (s.stock.length) {
    for (let k = 0; k < s.drawCount && s.stock.length; k++) {
      const c = s.stock.pop();
      c.up = true;
      s.waste.push(c);
    }
  } else if (s.waste.length) {
    s.stock = s.waste.reverse().map((c) => ({ ...c, up: false }));
    s.waste = [];
  } else return null;
  s.moves++;
  return s;
}

// Beste plek voor een getikte kaart: eerst de eindstapel, dan een tafelstapel met kaarten, dan een lege.
export function findBestMove(st, from, index) {
  if (!canPick(st, from, index)) return null;
  const n = pile(st, from).length - index;
  if (n === 1 && from.t !== 'found') {
    for (let i = 0; i < 4; i++) if (canMove(st, from, index, { t: 'found', i })) return { t: 'found', i };
  }
  const start = from.t === 'tab' ? from.i + 1 : 0;
  let empty = null;
  for (let k = 0; k < 7; k++) {
    const to = { t: 'tab', i: (start + k) % 7 };
    if (!canMove(st, from, index, to)) continue;
    if (st.tableau[to.i].length) return to;
    if (!empty) empty = to;
  }
  // Een koning die al onderop een stapel ligt, niet nutteloos naar een andere lege stapel schuiven.
  if (empty && !(from.t === 'tab' && index === 0)) return empty;
  return null;
}

export const isWon = (st) => st.found.every((f) => f.length === 13);

const allUp = (st) => st.tableau.every((p) => p.every((c) => c.up));

// Eén stap van automatisch afmaken: een kaart naar een eindstapel, anders een kaart pakken.
export function autoStep(st) {
  const froms = [{ t: 'waste' }, ...st.tableau.map((_, i) => ({ t: 'tab', i }))];
  for (const from of froms) {
    const p = pile(st, from);
    if (!p.length) continue;
    for (let i = 0; i < 4; i++) {
      const to = { t: 'found', i };
      if (canMove(st, from, p.length - 1, to)) return { from, index: p.length - 1, to };
    }
  }
  // Bij 3 kaarten: een kaart van de aflegstapel op tafel leggen schuift de drietallen op.
  if (st.drawCount > 1 && st.waste.length) {
    const index = st.waste.length - 1;
    for (let i = 0; i < 7; i++) {
      const to = { t: 'tab', i };
      if (st.tableau[i].length && canMove(st, { t: 'waste' }, index, to)) return { from: { t: 'waste' }, index, to };
    }
  }
  if (st.stock.length || st.waste.length) return { draw: true };
  return null;
}

export const applyStep = (st, step) => (step.draw ? draw(st) : move(st, step.from, step.index, step.to));

// Stappen om de pot automatisch af te maken, of null als dat (nog) niet zeker lukt.
// Bij 1 kaart lukt het altijd zodra alle tafelkaarten open liggen; bij 3 kaarten kan een
// kaart onbereikbaar blijven, dus spelen we het eerst na.
export function autoPlan(st) {
  if (isWon(st) || !allUp(st)) return null;
  const steps = [];
  let s = st;
  let idle = 0;
  for (let n = 0; n < 3000; n++) {
    if (isWon(s)) return steps;
    const step = autoStep(s);
    if (!step) return null;
    if (step.draw) {
      if (++idle > (s.stock.length + s.waste.length) * 2 + 4) return null;
    } else idle = 0;
    steps.push(step);
    s = applyStep(s, step);
  }
  return null;
}
export const canAutoComplete = (st) => !!autoPlan(st);

// Een tip voor de speler: { from, index, to }, { draw: true } of null (geen zetten meer).
export function findHint(st) {
  const tabs = st.tableau.map((_, i) => ({ t: 'tab', i }));
  // 1. een kaart naar de eindstapel
  for (const from of [{ t: 'waste' }, ...tabs]) {
    const p = pile(st, from);
    if (!p.length) continue;
    for (let i = 0; i < 4; i++) {
      const to = { t: 'found', i };
      if (canMove(st, from, p.length - 1, to)) return { from, index: p.length - 1, to };
    }
  }
  // 2. een reeks verplaatsen zodat er een dichte kaart vrijkomt (liefst op een kaart, anders een koning naar een lege plek)
  let toEmpty = null;
  for (const from of tabs) {
    const p = pile(st, from);
    const index = p.findIndex((c) => c.up);
    if (index <= 0) continue;
    for (const to of tabs) {
      if (!canMove(st, from, index, to)) continue;
      if (st.tableau[to.i].length) return { from, index, to };
      if (!toEmpty) toEmpty = { from, index, to };
    }
  }
  if (toEmpty) return toEmpty;
  // 3. de aflegstapel naar de tafel
  if (st.waste.length) {
    const index = st.waste.length - 1;
    const to = findBestMove(st, { t: 'waste' }, index);
    if (to) return { from: { t: 'waste' }, index, to };
  }
  // 4. een kaart pakken, als er binnen één rondje door de stapel iets bruikbaars bovenkomt
  let s = st;
  const rounds = st.stock.length + st.waste.length + 2;
  for (let k = 0; k < rounds; k++) {
    s = draw(s);
    if (!s) break;
    if (s.waste.length && findBestMove(s, { t: 'waste' }, s.waste.length - 1)) return { draw: true };
  }
  return null;
}
