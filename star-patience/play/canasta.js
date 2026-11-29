// Canasta voor twee: jij tegen de computer. Klassieke regels met de huisregels van Dennis' moeder:
// eerste uitlegging altijd minstens 50 punten, uitgaan mag al na 1 canasta.
// Puur, zonder DOM, zodat Node het kan testen. Spelers: 0 = jij, 1 = de computer.
//
// Kaart: { id, s: 'S'|'H'|'D'|'C'|'J', r: 0 (joker) | 1 (aas) ... 13 }
// Toestand: { mode: 'canasta', seed, stock, pile, hands: [[], []], melds: [[], []], red3: [[], []],
//   turn, phase: 'draw'|'play'|'roundover'|'gameover', drawn, scores: [0, 0], round, target,
//   turnStart: [aantal combinaties aan het begin van de beurt], took: bool, last: [laatste meldingen] }
// Combinatie: { r, cards: [] }  (r = waarde van de combinatie; wildcards tellen mee als die waarde)
import { rng } from './rules.js';

export const MIN_FIRST = 50; // eerste uitlegging
export const CANASTAS_TO_GO_OUT = 1;
export const HAND = 15;

export const isWild = (c) => c.r === 0 || c.r === 2;
export const isRed3 = (c) => c.r === 3 && (c.s === 'H' || c.s === 'D');
export const isBlack3 = (c) => c.r === 3 && (c.s === 'S' || c.s === 'C');
export const isNatural = (c) => !isWild(c);

export function value(c) {
  if (c.r === 0) return 50;
  if (c.r === 2 || c.r === 1) return 20;
  if (c.r >= 8) return 10;
  return 5; // 3 t/m 7 (rode drieën tellen apart)
}
export const sum = (cards) => cards.reduce((a, c) => a + value(c), 0);

// Sorteervolgorde in de hand: drieën, 4..K, aas, tweeën, jokers.
export const sortKey = (c) => (c.r === 0 ? 99 : c.r === 2 ? 98 : c.r === 1 ? 14 : c.r) * 10 + 'SHDCJ'.indexOf(c.s);
export const sortHand = (h) => h.sort((a, b) => sortKey(a) - sortKey(b));

export function newDeck() {
  const d = [];
  for (const k of ['a', 'b']) {
    for (const s of ['S', 'H', 'D', 'C']) for (let r = 1; r <= 13; r++) d.push({ id: s + r + k, s, r });
    d.push({ id: 'J' + k + '1', s: 'J', r: 0 }, { id: 'J' + k + '2', s: 'J', r: 0 });
  }
  return d;
}

const clone = (st) => JSON.parse(JSON.stringify(st));

// ---------- delen ----------
export function newGame(seed, { target = 5000 } = {}) {
  return dealRound({ mode: 'canasta', seed, scores: [0, 0], round: 0, target, history: [] });
}

export function dealRound(prev) {
  const rand = rng((prev.seed ^ 0xca5a) + prev.round * 7919);
  const deck = newDeck();
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const st = {
    ...prev,
    round: prev.round + 1,
    stock: deck,
    pile: [],
    hands: [[], []],
    melds: [[], []],
    red3: [[], []],
    turn: (prev.round % 2), // om de beurt begint iemand anders
    phase: 'draw',
    drawn: 0,
    took: false,
    turnStart: [0, 0],
    wentOut: -1,
    last: [],
  };
  for (let k = 0; k < HAND; k++) for (const p of [0, 1]) st.hands[p].push(st.stock.pop());
  for (const p of [0, 1]) fixRed3(st, p);
  // eerste kaart op de aflegstapel; een wildcard of rode drie bevriest hem, dan nog een kaart erop
  for (;;) {
    const c = st.stock.pop();
    st.pile.push(c);
    if (!isWild(c) && !isRed3(c)) break;
  }
  sortHand(st.hands[0]);
  sortHand(st.hands[1]);
  return st;
}

// Rode drieën gaan meteen op tafel en worden vervangen.
function fixRed3(st, p) {
  let found = true;
  while (found) {
    found = false;
    const h = st.hands[p];
    for (let i = 0; i < h.length; i++) {
      if (isRed3(h[i])) {
        st.red3[p].push(h.splice(i, 1)[0]);
        if (st.stock.length) h.push(st.stock.pop());
        found = true;
        break;
      }
    }
  }
}

// ---------- combinaties ----------
// Is dit een geldige (nieuwe of aangevulde) combinatie van waarde r?
// Minstens 2 echte kaarten, hoogstens 3 wildcards, alle echte kaarten van waarde r.
// Zwarte drieën: alleen bij uitgaan en zonder wildcards (dat controleert meld()).
export function validMeld(r, cards) {
  if (cards.length < 3) return false;
  if (r === 0 || r === 2) return false;
  const nat = cards.filter(isNatural);
  const wild = cards.length - nat.length;
  if (nat.some((c) => c.r !== r)) return false;
  if (nat.length < 2 || wild > 3) return false;
  if (r === 3) return wild === 0 && nat.every(isBlack3);
  return true;
}
export const isCanasta = (m) => m.cards.length >= 7;
export const isNaturalCanasta = (m) => isCanasta(m) && m.cards.every(isNatural);
export const canastas = (st, p) => st.melds[p].filter(isCanasta).length;
export const hasMelded = (st, p) => st.melds[p].length > 0;
export const meldOf = (st, p, r) => st.melds[p].find((m) => m.r === r);

// Welke waarde heeft een groep kaarten als combinatie? (de waarde van de echte kaarten)
export function rankOf(cards) {
  const nat = cards.filter(isNatural);
  if (!nat.length) return null;
  return nat.every((c) => c.r === nat[0].r) ? nat[0].r : null;
}

// Is de aflegstapel bevroren? (er ligt een wildcard of rode drie in, of de speler heeft nog niet uitgelegd)
export const pileFrozen = (st) => st.pile.some((c) => isWild(c) || isRed3(c));
export const frozenFor = (st, p) => pileFrozen(st) || !hasMelded(st, p);
export const top = (st) => st.pile[st.pile.length - 1];

// Waarde van de combinaties die deze beurt nieuw zijn gemaakt (voor de eerste uitlegging).
export function turnMeldValue(st, p) {
  return st.melds[p].reduce((a, m) => a + sum(m.cards), 0);
}
const needsFirst = (st, p) => st.turnStart[p] === 0;

// Mag de speler uitgaan? (minstens 1 canasta, of genoeg canasta's na deze zet)
export const mayGoOut = (st, p) => canastas(st, p) >= CANASTAS_TO_GO_OUT;

// ---------- beurt: pakken ----------
export function drawStock(st) {
  if (st.phase !== 'draw') return null;
  if (!st.stock.length) return endRound(clone(st), -1);
  const s = clone(st);
  const p = s.turn;
  s.last = [];
  for (let k = 0; k < 2 && s.stock.length; k++) {
    const c = s.stock.pop();
    s.hands[p].push(c);
    s.last.push(c.id);
  }
  fixRed3(s, p);
  sortHand(s.hands[p]);
  s.phase = 'play';
  s.took = false;
  return s;
}

// Mag de speler de aflegstapel pakken, en met welke kaarten uit de hand? Geeft een plan of null.
// plan = { use: [kaart-ids uit de hand voor de combinatie met de bovenste kaart], extra: [[ids], ...] (extra combinaties voor de 50) }
export function pilePlan(st, p = st.turn) {
  if (st.phase !== 'draw' || !st.pile.length) return null;
  const t = top(st);
  if (isWild(t) || isBlack3(t) || isRed3(t)) return null;
  const hand = st.hands[p];
  const nat = hand.filter((c) => c.r === t.r);
  const wild = hand.filter(isWild);
  const own = meldOf(st, p, t.r);
  let use = null;
  if (frozenFor(st, p)) {
    if (nat.length >= 2) use = nat.slice(0, 2);
  } else if (own && !(t.r === 3)) {
    use = []; // past op een eigen combinatie
  } else if (nat.length >= 2) use = nat.slice(0, 2);
  else if (nat.length === 1 && wild.length && t.r !== 3) use = [nat[0], wild[0]];
  if (!use) return null;
  if (t.r === 3) return null; // zwarte drieën niet via de stapel (die zijn hierboven al uitgesloten)
  const plan = { use: use.map((c) => c.id), extra: [] };
  if (needsFirst(st, p)) {
    // Eerste uitlegging: bovenste kaart + kaarten uit de hand moeten samen minstens 50 zijn.
    let total = sum([t, ...use]);
    const used = new Set(plan.use);
    // eerst meer kaarten van dezelfde waarde erbij
    for (const c of nat) if (total < MIN_FIRST && !used.has(c.id)) { plan.use.push(c.id); used.add(c.id); total += value(c); }
    // dan andere combinaties uit de hand
    for (const g of bestGroups(hand.filter((c) => !used.has(c.id)), st, p)) {
      if (total >= MIN_FIRST) break;
      plan.extra.push(g.map((c) => c.id));
      g.forEach((c) => used.add(c.id));
      total += sum(g);
    }
    // wildcards bijleggen als het nog niet genoeg is (hoogstens tot de grens per combinatie)
    let mainWild = plan.use.map((id) => hand.find((c) => c.id === id)).filter(isWild).length;
    for (const c of wild) {
      if (total >= MIN_FIRST) break;
      if (used.has(c.id) || mainWild >= 3) continue;
      const mainNat = 1 + plan.use.map((id) => hand.find((c) => c.id === id)).filter(isNatural).length;
      if (mainWild + 1 > 3 || mainNat < 2) continue;
      plan.use.push(c.id);
      used.add(c.id);
      mainWild++;
      total += value(c);
    }
    if (total < MIN_FIRST) return null;
  }
  // Na het pakken moet je nog kunnen afleggen: zonder canasta houd je minstens 2 kaarten over.
  const usedN = plan.use.length + plan.extra.reduce((a, g) => a + g.length, 0);
  const left = hand.length - usedN + st.pile.length - 1;
  const mainLen = (own ? own.cards.length : 0) + 1 + plan.use.length;
  const canOut = canastas(st, p) >= CANASTAS_TO_GO_OUT || mainLen >= 7;
  if (left < (canOut ? 1 : 2)) return null;
  return plan;
}

export function takePile(st) {
  const plan = pilePlan(st);
  if (!plan) return null;
  const s = clone(st);
  const p = s.turn;
  const t = s.pile.pop();
  const take = (ids) => ids.map((id) => s.hands[p].splice(s.hands[p].findIndex((c) => c.id === id), 1)[0]);
  const main = [t, ...take(plan.use)];
  const own = meldOf(s, p, t.r);
  if (own) own.cards.push(...main);
  else s.melds[p].push({ r: t.r, cards: main });
  for (const g of plan.extra) {
    const cards = take(g);
    s.melds[p].push({ r: rankOf(cards), cards });
  }
  s.last = s.pile.map((c) => c.id);
  s.hands[p].push(...s.pile);
  s.pile = [];
  fixRed3(s, p);
  sortHand(s.hands[p]);
  s.phase = 'play';
  s.took = true;
  return s;
}

// ---------- beurt: uitleggen, aanleggen, afleggen ----------
// Nieuwe combinatie van kaart-ids uit de hand. Bestaat er al een combinatie van die waarde, dan gaat het erbij.
export function meld(st, ids) {
  if (st.phase !== 'play') return null;
  const s = clone(st);
  const p = s.turn;
  const cards = ids.map((id) => s.hands[p].find((c) => c.id === id));
  if (cards.some((c) => !c)) return null;
  const r = rankOf(cards);
  if (r == null) return null;
  const own = meldOf(s, p, r);
  const all = own ? [...own.cards, ...cards] : cards;
  if (!validMeld(r, all)) return null;
  if (r === 3) {
    // zwarte drieën alleen als je daarmee uitgaat
    if (s.hands[p].length - cards.length !== 0 || !mayGoOut(s, p)) return null;
  }
  // Zonder uit te kunnen gaan moet je na het uitleggen nog 2 kaarten hebben: één om af te leggen, één die blijft.
  const left = s.hands[p].length - cards.length;
  if (left <= 1 && !mayGoOutAfter(s, p, r, all)) return null;
  for (const c of cards) s.hands[p].splice(s.hands[p].indexOf(c), 1);
  if (own) own.cards = all;
  else s.melds[p].push({ r, cards: all });
  if (s.hands[p].length === 0) return finishOut(s, p);
  return s;
}
function mayGoOutAfter(s, p, r, all) {
  const n = s.melds[p].filter((m) => m.r !== r && isCanasta(m)).length + (all.length >= 7 ? 1 : 0);
  return n >= CANASTAS_TO_GO_OUT && (!needsFirst(s, p) || turnMeldValueAfter(s, p, r, all) >= MIN_FIRST);
}
function turnMeldValueAfter(s, p, r, all) {
  return s.melds[p].filter((m) => m.r !== r).reduce((a, m) => a + sum(m.cards), 0) + sum(all);
}

// Kaarten bij een bestaande eigen combinatie leggen.
export function addTo(st, r, ids) {
  if (st.phase !== 'play' || !ids.length) return null;
  const own = meldOf(st, st.turn, r);
  if (!own) return null;
  const cards = ids.map((id) => st.hands[st.turn].find((c) => c.id === id));
  if (cards.some((c) => !c) || cards.some((c) => isNatural(c) && c.r !== r)) return null;
  return cards.some(isNatural) ? meld(st, ids) : addWildOnly(st, r, ids);
}
function addWildOnly(st, r, ids) {
  // alleen wildcards erbij (rankOf geeft dan null)
  const s = clone(st);
  const p = s.turn;
  const own = meldOf(s, p, r);
  const cards = ids.map((id) => s.hands[p].find((c) => c.id === id));
  if (!own || cards.some((c) => !c || !isWild(c))) return null;
  const all = [...own.cards, ...cards];
  if (!validMeld(r, all)) return null;
  const left = s.hands[p].length - cards.length;
  if (left <= 1 && !mayGoOutAfter(s, p, r, all)) return null;
  for (const c of cards) s.hands[p].splice(s.hands[p].indexOf(c), 1);
  own.cards = all;
  if (s.hands[p].length === 0) return finishOut(s, p);
  return s;
}

// Mag de speler zijn beurt nu afsluiten? (eerste uitlegging moet 50 zijn)
export function firstMeldShort(st, p = st.turn) {
  if (!needsFirst(st, p) || !hasMelded(st, p)) return 0;
  const v = turnMeldValue(st, p);
  return v >= MIN_FIRST ? 0 : MIN_FIRST - v;
}

// Combinaties van deze beurt terugnemen (als de eerste uitlegging te laag is).
export function undoTurnMelds(st) {
  const p = st.turn;
  if (!needsFirst(st, p) || st.took) return null;
  const s = clone(st);
  for (const m of s.melds[p]) s.hands[p].push(...m.cards);
  s.melds[p] = [];
  sortHand(s.hands[p]);
  return s;
}

export function discard(st, id) {
  if (st.phase !== 'play') return null;
  const s = clone(st);
  const p = s.turn;
  if (firstMeldShort(s, p)) return null;
  const i = s.hands[p].findIndex((c) => c.id === id);
  if (i < 0) return null;
  if (s.hands[p].length === 1 && !mayGoOut(s, p)) return null; // laatste kaart afleggen = uitgaan
  const c = s.hands[p].splice(i, 1)[0];
  s.pile.push(c);
  if (s.hands[p].length === 0) return finishOut(s, p);
  return nextTurn(s);
}

function nextTurn(s) {
  s.turnStart[s.turn] = s.melds[s.turn].length;
  s.turn = 1 - s.turn;
  s.turnStart[s.turn] = s.melds[s.turn].length;
  s.phase = 'draw';
  s.took = false;
  s.last = [];
  if (!s.stock.length && !pilePlan(s)) return endRound(s, -1);
  return s;
}

function finishOut(s, p) {
  // uitgaan in één keer (zonder eerder uitgelegd te hebben) = verborgen uitgaan
  s.concealed = s.turnStart[p] === 0;
  return endRound(s, p);
}

// ---------- telling ----------
export function roundScore(st, p) {
  const melded = st.melds[p].reduce((a, m) => a + sum(m.cards), 0);
  const bonus = st.melds[p].reduce((a, m) => a + (isCanasta(m) ? (isNaturalCanasta(m) ? 500 : 300) : 0), 0);
  const r3 = st.red3[p].length === 4 ? 800 : st.red3[p].length * 100;
  const red3 = hasMelded(st, p) ? r3 : -r3; // zonder combinaties tellen rode drieën tegen
  const out = st.wentOut === p ? (st.concealed ? 200 : 100) : 0;
  const hand = sum(st.hands[p]);
  return { melded, bonus, red3, out, hand, total: melded + bonus + red3 + out - hand };
}

function endRound(s, outPlayer) {
  s.wentOut = outPlayer;
  const r = [roundScore(s, 0), roundScore(s, 1)];
  s.roundResult = r;
  s.scores = [s.scores[0] + r[0].total, s.scores[1] + r[1].total];
  s.history = [...(s.history || []), [r[0].total, r[1].total]];
  // Een level is één ronde; een gewoon spel gaat door tot het doel (5000 of 2500).
  s.phase = s.single || s.scores.some((x) => x >= s.target) ? 'gameover' : 'roundover';
  if (s.phase === 'gameover') s.winner = s.scores[0] > s.scores[1] || (!s.single && s.scores[0] === s.scores[1]) ? 0 : 1;
  return s;
}

export const nextRound = (st) => (st.phase === 'roundover' ? dealRound(st) : null);

// ---------- hulpfuncties voor de computer en de tip ----------
// Groepen echte kaarten van dezelfde waarde (3+), duurste eerst; geen drieën.
export function bestGroups(hand, st, p) {
  const by = {};
  for (const c of hand) if (isNatural(c) && c.r !== 3) (by[c.r] = by[c.r] || []).push(c);
  return Object.values(by)
    .filter((g) => g.length >= 3 && !meldOf(st, p, g[0].r))
    .sort((a, b) => sum(b) - sum(a));
}

// ---------- de computer ----------
// level: 'easy' | 'normal' | 'hard'. Geeft een lijst acties: { t: 'draw'|'pile'|'meld'|'add'|'discard', ids, r, id }.
export function aiTurn(st, level = 'normal') {
  const p = st.turn;
  const acts = [];
  let s = st;
  const apply = (a, ns) => {
    if (!ns) return false;
    acts.push(a);
    s = ns;
    return true;
  };
  // 1. pakken: de stapel als dat kan en de moeite waard is
  const plan = pilePlan(s, p);
  const worth = plan && (s.pile.length >= 3 || level !== 'easy');
  if (!(worth && apply({ t: 'pile' }, takePile(s)))) apply({ t: 'draw' }, drawStock(s));
  if (s.phase !== 'play') return acts;
  // 2. uitleggen
  for (let guard = 0; guard < 30 && s.phase === 'play'; guard++) {
    const step = aiMeldStep(s, p, level);
    if (!step || !apply(step.a, step.ns)) break;
  }
  if (s.phase !== 'play') return acts;
  if (firstMeldShort(s, p)) {
    const back = undoTurnMelds(s);
    if (back) {
      // terugnemen is geen echte actie: begin opnieuw zonder combinaties
      acts.length = acts.findIndex((a) => a.t === 'meld' || a.t === 'add');
      s = back;
    }
  }
  // 3. afleggen
  const id = aiDiscard(s, p, level);
  apply({ t: 'discard', id }, discard(s, id));
  return acts;
}

function aiMeldStep(s, p, level) {
  const hand = s.hands[p];
  const first = needsFirst(s, p) && !hasMelded(s, p);
  if (first) {
    // alleen uitleggen als we de 50 halen met echte groepen (+ wildcards)
    const groups = bestGroups(hand, s, p);
    let total = 0;
    const pick = [];
    for (const g of groups) {
      pick.push(g);
      total += sum(g);
      if (total >= MIN_FIRST) break;
    }
    const wild = hand.filter(isWild);
    if (total < MIN_FIRST && pick.length) {
      // wildcards bij de eerste groep (hoogstens tot de grens)
      const extra = [];
      for (const w of wild) {
        if (total >= MIN_FIRST || extra.length >= Math.min(3, pick[0].length - 1)) break;
        extra.push(w);
        total += value(w);
      }
      if (total >= MIN_FIRST) pick[0] = [...pick[0], ...extra];
    }
    if (total < MIN_FIRST || !pick.length) return null;
    const keep = hand.length - pick.flat().length;
    if (keep < 1) return null;
    // leg ze één voor één (meld controleert alles)
    const g = pick[0];
    const ns = meld(s, g.map((c) => c.id));
    return ns ? { a: { t: 'meld', ids: g.map((c) => c.id) }, ns } : null;
  }
  // echte kaarten bij eigen combinaties
  for (const c of hand) {
    if (!isNatural(c) || c.r === 3) continue;
    const own = meldOf(s, p, c.r);
    if (own && hand.length > 1) {
      const ns = meld(s, [c.id]);
      if (ns) return { a: { t: 'add', r: c.r, ids: [c.id] }, ns };
    }
  }
  // nieuwe groepen van 3+
  for (const g of bestGroups(hand, s, p)) {
    if (hand.length - g.length < 1) continue;
    const ns = meld(s, g.map((c) => c.id));
    if (ns) return { a: { t: 'meld', ids: g.map((c) => c.id) }, ns };
  }
  // Wildcards: met de huisregel "uitgaan na 1 canasta" is een snelle canasta het sterkst.
  // Normaal en sterk leggen wildcards bij de grootste combinatie zodra die daarmee een canasta kan worden
  // (of al 4+ kaarten heeft); makkelijk spaart ze op.
  const wild = hand.filter(isWild);
  if (wild.length && hand.length > 1 && level !== 'easy') {
    const ms = [...s.melds[p]].filter((m) => !isCanasta(m)).sort((a, b) => b.cards.length - a.cards.length);
    for (const m of ms) {
      const need = 7 - m.cards.length;
      const room = 3 - m.cards.filter(isWild).length;
      if (room <= 0) continue;
      if (!(need <= Math.min(room, wild.length) || m.cards.length >= 4)) continue;
      const ns = addWildOnly(s, m.r, [wild[0].id]);
      if (ns) return { a: { t: 'add', r: m.r, ids: [wild[0].id] }, ns };
    }
  }
  // uitgaan met de laatste kaarten als dat kan
  if (mayGoOut(s, p) && hand.length <= 3) {
    for (const c of hand) {
      if (isNatural(c) && meldOf(s, p, c.r)) {
        const ns = meld(s, [c.id]);
        if (ns) return { a: { t: 'add', r: c.r, ids: [c.id] }, ns };
      }
    }
  }
  return null;
}

// Welke kaart afleggen? Zwarte drie eerst (blokkeert de stapel), dan losse kaarten die de tegenstander
// niet kan gebruiken, goedkoop eerst. Wildcards alleen als het niet anders kan.
export function aiDiscard(s, p, level = 'normal') {
  const hand = s.hands[p];
  const opp = 1 - p;
  const count = {};
  for (const c of hand) count[c.r] = (count[c.r] || 0) + 1;
  let best = null, bestScore = -1e9;
  for (const c of hand) {
    let sc = 0;
    if (isWild(c)) sc -= 1000;
    if (isBlack3(c)) sc += 500;
    sc -= (count[c.r] || 0) * 40; // paren en groepen houden
    if (meldOf(s, p, c.r)) sc -= 80; // past bij eigen combinatie
    // sterk: een grote stapel bevriezen met een wildcard als je er genoeg hebt
    if (level === 'hard' && isWild(c) && s.pile.length >= 7 && !pileFrozen(s) && hasMelded(s, opp) && hand.filter(isWild).length >= 2) sc += 1100;
    if (level === 'hard' && s.pile.length >= 6 && s.pile.some((x) => x.r === c.r)) sc -= 30;
    sc -= value(c);
    if (sc > bestScore) {
      bestScore = sc;
      best = c;
    }
  }
  return best.id;
}

// ---------- tip voor de speler ----------
// Geeft { t: 'pile'|'draw'|'meld'|'add'|'discard'|'short', ids, r, id, n }.
export function hint(st) {
  const p = st.turn;
  if (st.phase === 'draw') {
    const plan = pilePlan(st, p);
    if (plan && st.pile.length >= 2) return { t: 'pile', r: top(st).r, n: st.pile.length };
    return { t: 'draw' };
  }
  if (st.phase !== 'play') return null;
  const short = firstMeldShort(st, p);
  const step = aiMeldStep(st, p, 'normal');
  if (step) return { ...step.a, ...(step.a.t === 'meld' && needsFirst(st, p) ? { first: true } : {}) };
  if (short) return { t: 'short', n: short };
  return { t: 'discard', id: aiDiscard(st, p, 'normal') };
}

// ---------- Canasta-reis: levels ----------
// Elk level is één ronde met een vaste deling (zelfde level = zelfde kaarten) en een doel.
// De computer begint makkelijk en wordt langzaam sterker; baaslevels (elk 15e) zijn een stap sterker.
const hashN = (n, salt) => {
  let h = 2166136261;
  const s = salt + ':' + n;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};
const isBossN = (n) => n % 15 === 0;
const isChestN = (n) => n % 10 === 0 && !isBossN(n);
const STEP_UP = { easy: 'normal', normal: 'hard', hard: 'hard' };

export function levelAi(n) {
  let ai = n <= 30 ? 'easy' : n <= 150 ? (n % 3 === 0 ? 'normal' : 'easy') : n % 2 ? 'easy' : 'normal';
  if (isBossN(n)) ai = STEP_UP[ai];
  return ai;
}
// Doelen: 'win' (meer punten dan de computer), 'canasta' (maak een canasta), 'out' (ga zelf uit), 'points' (minstens 1000).
export function levelGoal(n) {
  if (n <= 3) return 'canasta';
  if (isBossN(n) || isChestN(n) || n < 25 || n % 5 !== 0) return 'win';
  return ((n - 5) / 10) % 2 ? 'out' : 'points'; // 25 punten, 35 uitgaan, 55 punten…
}
export const STAR2 = 1200;
export const STAR3 = 2000;
export const POINTS_GOAL = 1000;

export function newLevel(n) {
  const st = newGame(hashN(n, 'canasta-level'), { target: Infinity });
  st.single = true;
  st.level = n;
  st.ai = levelAi(n);
  st.goal = levelGoal(n);
  return st;
}

// Na de ronde: is het doel gehaald, en hoeveel sterren?
export function levelResult(st) {
  const [me, ai] = st.roundResult.map((r) => r.total);
  const met =
    st.goal === 'canasta' ? st.melds[0].some(isCanasta) :
    st.goal === 'out' ? st.wentOut === 0 :
    st.goal === 'points' ? me >= POINTS_GOAL :
    me > ai;
  const stars = met ? 1 + (me >= STAR2 ? 1 : 0) + (me >= STAR3 ? 1 : 0) : 0;
  return { met, stars, me, ai };
}
