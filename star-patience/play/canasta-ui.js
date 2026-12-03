// Canasta-tafel: een eigen scherm bovenop de rest. Regels en computer staan in canasta.js.
// game.js roept initCanasta(...) één keer aan en openCanasta() om te spelen.
import * as C from './canasta.js?v=2';

const SAVE = 'starpatience.canasta.v1';
const SAVE_LVL = 'starpatience.canasta.level.v1'; // lopend level van de Canasta-reis (los van vrij spelen)
const RANK = [null, 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SYM = { S: '♠︎', H: '♥︎', D: '♦︎', C: '♣︎' };
const WORD = {
  nl: [null, 'azen', 'tweeën', 'drieën', 'vieren', 'vijven', 'zessen', 'zevens', 'achten', 'negens', 'tienen', 'boeren', 'vrouwen', 'heren'],
  en: [null, 'ace', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'jack', 'queen', 'king'],
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const $ = (id) => document.getElementById(id);

let D; // afhankelijkheden uit game.js
let st = null;
let opts = { level: 'normal', target: 5000 };
let sel = new Set(); // geselecteerde kaarten in de hand
let busy = false;
let turnHist = []; // voor Terug binnen je eigen beurt
let hintIds = new Set();
let hintTarget = null;
let msgT;
let lvMode = false; // true = level van de Canasta-reis
const PREFS = 'starpatience.canasta.prefs.v1'; // tempo van de computer en trillen (geldt voor vrij spelen én levels)
let prefs = { speed: 'calm', vib: true };
let boom = null; // net gemaakte canasta: { p, r, t }
let fresh = null; // combinatie waar de computer net iets op legde: { r, t }
let bannerT;

const calm = () => prefs.speed === 'calm';
const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
function vib(pattern) {
  if (!prefs.vib || !navigator.vibrate) return;
  try {
    navigator.vibrate(pattern);
  } catch {}
}

const word = (r) => WORD[D.LANG][r] || '';

function save() {
  if (lvMode) D.store.set(SAVE_LVL, { st });
  else D.store.set(SAVE, { st, opts });
}
// Loopt er een level n? (voor het levelvenster op de kaart)
export function levelInProgress(n) {
  const d = D.store.get(SAVE_LVL);
  return !!(d && d.st && d.st.level === n && d.st.started && (d.st.phase === 'draw' || d.st.phase === 'play'));
}
function load() {
  const d = D.store.get(SAVE);
  if (d && d.opts) opts = { ...opts, ...d.opts };
  if (d && d.st && d.st.mode === 'canasta') st = d.st;
}

// ---------- kaarten tekenen ----------
function cardHTML(c, extra = '') {
  if (c.r === 0) return `<div class="ccard joker ${extra}" data-id="${c.id}"><b>★</b><span>JOKER</span></div>`;
  const red = c.s === 'H' || c.s === 'D';
  return `<div class="ccard ${red ? 'red' : 'black'} ${extra}" data-id="${c.id}" data-suit="${c.s}"><b>${RANK[c.r]}</b><i>${SYM[c.s]}</i><em>${SYM[c.s]}</em></div>`;
}
const backHTML = (extra = '') => `<div class="ccard back ${extra}"></div>`;

function meldHTML(m, mine) {
  const can = C.isCanasta(m);
  const now = Date.now();
  const fx =
    (boom && boom.p === (mine ? 0 : 1) && boom.r === m.r && now - boom.t < 1500 ? ' boom' : '') +
    (!mine && fresh && fresh.r === m.r && now - fresh.t < 1600 ? ' fresh' : '');
  const nat = C.isNaturalCanasta(m);
  const show = m.cards.slice(-4);
  const wild = m.cards.filter(C.isWild).length;
  return (
    `<button class="meld${can ? (nat ? ' canasta nat' : ' canasta') : ''}${mine ? ' mine' : ''}${hintTarget === m.r && mine ? ' hint' : ''}${fx}" data-r="${m.r}" ${mine ? '' : 'tabindex="-1"'}>` +
    `<span class="mstack">${show.map((c) => cardHTML(c, 'mini')).join('')}</span>` +
    `<span class="mcount">${m.cards.length}${wild ? `<small>${wild}★</small>` : ''}</span>` +
    `</button>`
  );
}

function layoutSize() {
  const el = $('canasta');
  const W = el.clientWidth, H = el.clientHeight;
  const n = st.hands[0].length;
  const perRow = Math.min(n, W < 520 ? 11 : 16);
  // Op een tablet mogen de kaarten flink groter; de hoogte van het scherm begrenst ze.
  const cw = Math.max(36, Math.min(112, H * 0.125, (W - 24) / (perRow * 0.56 + 0.44)));
  el.style.setProperty('--hw', cw + 'px');
  el.style.setProperty('--mw', Math.max(26, Math.min(56, W / 14, H * 0.062)) + 'px');
}

function render() {
  if (!st) return;
  const T = D.T.cn;
  layoutSize();
  // Punten tijdens het spelen: wat ieder nu op tafel heeft deze ronde (combinaties, canasta-bonus, rode drieën).
  const live = (p) => {
    const r = C.roundScore(st, p);
    return r.melded + r.bonus + r.red3;
  };
  const playing = st.phase === 'draw' || st.phase === 'play';
  $('cnMe').textContent = playing ? live(0) : st.scores[0];
  $('cnAi').textContent = playing ? live(1) : st.scores[1];
  $('cnRound').textContent = lvMode
    ? D.T.levelN(st.level) + ' · ' + T.goals[st.goal]
    : (st.round > 1 ? T.total(st.scores[0], st.scores[1]) + ' · ' : '') + T.round(st.round) + ' · ' + T.to(st.target);
  const handPts = C.sum(st.hands[0]);
  $('cnHandPts').textContent = playing
    ? T.handPts(handPts) + (C.hasMelded(st, 0) ? '' : ' · ' + T.firstNeed)
    : '';
  // tegenstander
  const oh = st.hands[1].length;
  $('cnOppHand').innerHTML = Array.from({ length: Math.min(oh, 18) }, () => backHTML('mini')).join('') + `<span class="hcount">${oh}</span>`;
  $('cnOppRed3').innerHTML = st.red3[1].map((c) => cardHTML(c, 'mini')).join('');
  $('cnOppMelds').innerHTML = [...st.melds[1]].sort((a, b) => a.r - b.r).map((m) => meldHTML(m, false)).join('');
  // stapels
  const tp = C.top(st);
  $('cnStock').innerHTML = (st.stock.length ? backHTML() : '<div class="ccard empty"></div>') + `<span class="pcount">${st.stock.length}</span>`;
  $('cnPile').innerHTML =
    (tp ? cardHTML(tp) : '<div class="ccard empty"></div>') +
    `<span class="pcount">${st.pile.length}</span>` +
    (C.pileFrozen(st) ? `<span class="frozen">❄ ${T.frozen}</span>` : '');
  $('cnStock').classList.toggle('hint', hintTarget === 'stock');
  $('cnPile').classList.toggle('hint', hintTarget === 'pile');
  // eigen tafel
  $('cnMyRed3').innerHTML = st.red3[0].map((c) => cardHTML(c, 'mini')).join('');
  $('cnMyMelds').innerHTML = [...st.melds[0]].sort((a, b) => a.r - b.r).map((m) => meldHTML(m, true)).join('');
  // hand
  const last = new Set(st.turn === 0 ? st.last || [] : []);
  $('cnHand').innerHTML = st.hands[0]
    .map((c) => cardHTML(c, (sel.has(c.id) ? 'sel ' : '') + (hintIds.has(c.id) ? 'hint ' : '') + (last.has(c.id) ? 'new' : '')))
    .join('');
  // knoppen
  const mine = st.turn === 0 && !busy;
  const play = mine && st.phase === 'play';
  $('cnMeldBtn').disabled = !play;
  $('cnDiscardBtn').disabled = !play;
  $('cnHintBtn').disabled = !mine || !(st.phase === 'draw' || st.phase === 'play');
  $('cnUndoBtn').disabled = !play || !turnHist.length;
  const short = play ? C.firstMeldShort(st, 0) : 0;
  $('cnTakeBack').hidden = !(short && !st.took);
  const hinting = hintTarget != null || hintIds.size > 0;
  if (st.phase === 'draw' && mine && !hinting) msg(T.yourDraw, 0);
  else if (play && short && !hinting) msg(T.short(short), 0);
  fitHeight();
}

// Past de tafel niet (veel kaarten in de hand, veel combinaties)? Dan worden de kaarten stapje voor stapje kleiner.
function fitHeight() {
  const el = $('canasta');
  const mine = el.querySelector('.cn-mine');
  let hw = parseFloat(el.style.getPropertyValue('--hw'));
  let mw = parseFloat(el.style.getPropertyValue('--mw'));
  for (let i = 0; i < 12; i++) {
    const over = el.scrollHeight - el.clientHeight + Math.max(0, mine.scrollHeight - mine.clientHeight);
    if (over <= 1 || hw <= 36) break;
    hw = Math.max(36, hw * 0.92);
    mw = Math.max(26, mw * 0.95);
    el.style.setProperty('--hw', hw + 'px');
    el.style.setProperty('--mw', mw + 'px');
  }
}

// ---------- vliegende kaarten ----------
// Voor het tekenen de plek van elke kaart onthouden; daarna vliegt elke kaart van zijn oude plek
// (of van de stapel, de aflegstapel of de hand van de computer) naar zijn nieuwe plek.
function snap() {
  const m = new Map();
  $('canasta').querySelectorAll('[data-id]').forEach((el) => m.set(el.dataset.id, el.getBoundingClientRect()));
  m.set('@stock', $('cnStock').getBoundingClientRect());
  m.set('@pile', $('cnPile').getBoundingClientRect());
  m.set('@opp', $('cnOppHand').getBoundingClientRect());
  return m;
}
function sourceOf(el, b, src) {
  if (el.closest('#cnHand') || el.closest('#cnMyRed3')) return b.get(src === 'pile' ? '@pile' : '@stock');
  if (el.closest('#cnOppRed3')) return b.get('@stock');
  if (el.closest('#cnPile') || el.closest('#cnOppMelds')) return b.get('@opp');
  if (el.closest('#cnMyMelds')) return b.get('@pile');
  return null;
}
function fly(b, src, dur) {
  if (!b || reduce()) return;
  $('canasta').querySelectorAll('[data-id]').forEach((el) => {
    const r = b.get(el.dataset.id) || sourceOf(el, b, src);
    if (!r || !r.width) return;
    const t = el.getBoundingClientRect();
    if (!t.width) return;
    const dx = r.left - t.left, dy = r.top - t.top, sc = r.width / t.width;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(sc - 1) < 0.02) return;
    el.animate([{ offset: 0, transform: `translate(${dx}px, ${dy}px) scale(${sc})` }], { duration: dur, easing: 'cubic-bezier(.25,.8,.3,1)' });
  });
}
// Dichte kaarten die naar de hand van de computer vliegen (die kaarten zie je zelf niet).
function ghosts(fromR, n, dur) {
  if (reduce() || !fromR || !fromR.width) return;
  const toR = $('cnOppHand').getBoundingClientRect();
  for (let i = 0; i < Math.min(n, 3); i++) {
    const g = document.createElement('div');
    g.className = 'ccard back cn-ghost';
    Object.assign(g.style, { left: fromR.left + 'px', top: fromR.top + 'px', width: fromR.width + 'px', height: fromR.height + 'px' });
    document.body.appendChild(g);
    const sc = Math.max(0.2, toR.height / fromR.height);
    const dx = toR.left + toR.width / 2 - fromR.left - (fromR.width * sc) / 2, dy = toR.top - fromR.top;
    const a = g.animate(
      [{ transform: 'none', opacity: 1 }, { transform: `translate(${dx}px, ${dy}px) scale(${sc})`, opacity: 0.3 }],
      { duration: dur, delay: i * 120, easing: 'cubic-bezier(.4,0,.3,1)', fill: 'both' },
    );
    a.onfinish = () => g.remove();
  }
}
// Tekenen met vliegende kaarten.
function show(src = null, dur = 360) {
  const b = canastaOpen() ? snap() : null;
  render();
  fly(b, src, dur);
  return b;
}

// ---------- canasta! ----------
const canR = (s, p) => new Set(s.melds[p].filter(C.isCanasta).map((m) => m.r));
function checkCanasta(prev, p) {
  const old = canR(prev, p);
  const m = st.melds[p].find((x) => C.isCanasta(x) && !old.has(x.r));
  if (m) celebrate(p, m);
}
function celebrate(p, m) {
  const T = D.T.cn;
  boom = { p, r: m.r, t: Date.now() };
  const el = $(p ? 'cnOppMelds' : 'cnMyMelds').querySelector(`.meld[data-r="${m.r}"]`);
  if (el) el.classList.add('boom');
  const nat = C.isNaturalCanasta(m);
  const b = $('cnBanner');
  b.innerHTML = p ? `<b>${T.aiCanasta}</b>` : `<b>${nat ? T.canastaNat : T.canastaBig}</b><span>${T.canastaPts(nat ? 500 : 300)}</span>`;
  b.className = 'cn-banner' + (p ? ' ai' : '');
  b.hidden = false;
  void b.offsetWidth;
  b.classList.add('show');
  clearTimeout(bannerT);
  bannerT = setTimeout(() => (b.hidden = true), p ? 1900 : 2500);
  if (p) D.sfx.up(8);
  else {
    D.sfx.canasta();
    vib([40, 60, 140]);
  }
}

function msg(text, ms = 3500) {
  const el = $('cnMsg');
  el.textContent = text;
  clearTimeout(msgT);
  if (ms) msgT = setTimeout(() => {
    if (st && st.turn === 0 && st.phase === 'play') el.textContent = D.T.cn.yourPlay;
  }, ms);
}

function clearHint() {
  hintIds = new Set();
  hintTarget = null;
}

// ---------- jouw acties ----------
function commit(ns, keepHist = false, src = null) {
  if (!ns) return false;
  if (st.turn === 0 && st.phase === 'play' && !keepHist) turnHist.push(JSON.stringify(st));
  const prev = st;
  st = ns;
  sel = new Set();
  clearHint();
  save();
  show(src);
  checkCanasta(prev, 0);
  if (st.turn === 0 && st.phase === 'play' && !C.firstMeldShort(st, 0)) msg(D.T.cn.yourPlay, 0);
  after();
  return true;
}

function pileWhy() {
  const T = D.T.cn;
  const t = C.top(st);
  if (!t) return T.pileNo;
  if (C.isBlack3(t)) return T.pileWhy.black3;
  if (C.isWild(t)) return T.pileWhy.wild;
  const nat = st.hands[0].filter((c) => c.r === t.r).length;
  if (C.frozenFor(st, 0) && nat < 2) return C.pileFrozen(st) ? T.pileWhy.frozen(word(t.r)) : T.pileWhy.need(word(t.r));
  if (nat < 2 && !C.meldOf(st, 0, t.r)) return T.pileWhy.need(word(t.r));
  if (!C.hasMelded(st, 0)) return T.pileWhy.first;
  return T.pileWhy.few;
}

function onStock() {
  if (busy || st.turn !== 0 || st.phase !== 'draw') return;
  D.sfx.draw();
  st.started = true;
  commit(C.drawStock(st), true, 'stock');
  turnHist = [];
  if (st.phase === 'play') msg(D.T.cn.yourPlay, 0);
}
function onPile() {
  if (busy || st.turn !== 0 || st.phase !== 'draw') return;
  const ns = C.takePile(st);
  if (!ns) {
    D.sfx.bad();
    msg(pileWhy(), 5000);
    return;
  }
  D.sfx.up(5);
  ns.started = true;
  vib(30);
  commit(ns, true, 'pile');
  turnHist = [];
  msg(D.T.cn.yourPlay, 0);
}
function explainFail(cards) {
  const T = D.T.cn;
  if (cards.some(C.isBlack3)) return T.black3;
  const left = st.hands[0].length - cards.length;
  const r = C.rankOf(cards);
  if (r != null && left <= 1) {
    const own = C.meldOf(st, 0, r);
    const all = own ? [...own.cards, ...cards] : cards;
    if (C.validMeld(r, all)) return T.keepTwo;
  }
  return T.badMeld;
}
function onMeld() {
  if (busy || st.turn !== 0 || st.phase !== 'play') return;
  const ids = [...sel];
  if (!ids.length) return msg(D.T.cn.selectFirst);
  const cards = ids.map((id) => st.hands[0].find((c) => c.id === id));
  const r = C.rankOf(cards);
  // alleen wildcards geselecteerd: bij de grootste combinatie die nog ruimte heeft
  let ns = r == null ? null : C.meld(st, ids);
  if (r == null && cards.every(C.isWild)) {
    const m = [...st.melds[0]].filter((x) => x.cards.filter(C.isWild).length + ids.length <= 3).sort((a, b) => b.cards.length - a.cards.length)[0];
    if (m) ns = C.addTo(st, m.r, ids);
  }
  if (!ns) {
    D.sfx.bad();
    return msg(explainFail(cards), 6000);
  }
  D.sfx.place();
  vib(25);
  commit(ns);
}
function onMeldTap(r) {
  if (busy || st.turn !== 0 || st.phase !== 'play') return;
  const ids = [...sel];
  if (!ids.length) return msg(D.T.cn.selectFirst);
  const ns = C.addTo(st, r, ids);
  if (!ns) {
    D.sfx.bad();
    return msg(explainFail(ids.map((id) => st.hands[0].find((c) => c.id === id))), 6000);
  }
  D.sfx.up(Math.min(8, C.meldOf(ns, 0, r) ? C.meldOf(ns, 0, r).cards.length : 7));
  vib(25);
  commit(ns);
}
function onDiscard() {
  if (busy || st.turn !== 0 || st.phase !== 'play') return;
  const T = D.T.cn;
  if (sel.size !== 1) return msg(T.selectOne);
  const short = C.firstMeldShort(st, 0);
  if (short) return msg(T.short(short), 6000);
  const id = [...sel][0];
  const ns = C.discard(st, id);
  if (!ns) {
    D.sfx.bad();
    return msg(T.noOut, 5000);
  }
  D.sfx.place();
  vib(20);
  turnHist = [];
  commit(ns, true);
}
function onUndo() {
  if (busy || !turnHist.length) return;
  st = JSON.parse(turnHist.pop());
  sel = new Set();
  clearHint();
  D.sfx.place();
  save();
  show();
}
function onTakeBack() {
  const ns = C.undoTurnMelds(st);
  if (!ns) return;
  turnHist = [];
  st = ns;
  sel = new Set();
  save();
  show();
  msg(D.T.cn.yourPlay, 0);
}
function onHint() {
  if (busy || st.turn !== 0) return;
  const T = D.T.cn;
  const h = C.hint(st);
  clearHint();
  if (!h) return;
  if (h.t === 'draw') {
    hintTarget = 'stock';
    msg(T.hints.draw, 4000);
  } else if (h.t === 'pile') {
    hintTarget = 'pile';
    msg(T.hints.pile(word(h.r), h.n), 5000);
  } else if (h.t === 'meld') {
    h.ids.forEach((id) => hintIds.add(id));
    const r = C.rankOf(h.ids.map((id) => st.hands[0].find((c) => c.id === id)));
    msg((h.first ? T.hints.first : T.hints.meld)(word(r)), 5000);
    sel = new Set(h.ids);
  } else if (h.t === 'add') {
    h.ids.forEach((id) => hintIds.add(id));
    hintTarget = h.r;
    sel = new Set(h.ids);
    msg(T.hints.add(word(h.r)), 5000);
  } else if (h.t === 'discard') {
    hintIds.add(h.id);
    sel = new Set([h.id]);
    msg(T.hints.discard, 5000);
  } else if (h.t === 'short') msg(T.hints.short(h.n), 6000);
  render();
}

// ---------- beurt van de computer ----------
async function aiPlay() {
  if (busy || !st || st.turn !== 1 || !(st.phase === 'draw')) return;
  busy = true;
  const T = D.T.cn;
  render();
  msg(T.aiThinks, 0);
  await sleep(calm() ? 1100 : 700);
  const acts = C.aiTurn(st, lvMode ? st.ai : opts.level);
  const dur = calm() ? 620 : 380;
  for (const a of acts) {
    let ns = null;
    let toOpp = 0; // dichte kaarten naar de computer
    if (a.t === 'draw') {
      ns = C.drawStock(st);
      msg(T.aiDraw, 0);
      D.sfx.draw();
      toOpp = 2;
    } else if (a.t === 'pile') {
      msg(T.aiPile(st.pile.length), 0);
      toOpp = st.pile.length;
      ns = C.takePile(st);
      D.sfx.up(5);
    } else if (a.t === 'meld' || a.t === 'add') {
      const r = a.t === 'meld' ? C.rankOf(a.ids.map((id) => st.hands[1].find((c) => c.id === id)).filter(Boolean)) : a.r;
      ns = a.t === 'meld' ? C.meld(st, a.ids) : C.addTo(st, a.r, a.ids);
      msg(r == null ? T.aiMeld : (a.t === 'meld' ? T.aiMeldR : T.aiAddR)(a.ids.length, word(r)), 0);
      fresh = r == null ? null : { r, t: Date.now() };
      D.sfx.place();
    } else if (a.t === 'discard') {
      const c = st.hands[1].find((x) => x.id === a.id);
      ns = C.discard(st, a.id);
      msg(c ? T.aiDiscardC(T.cardName(c.r, c.s)) : T.aiDiscard, 0);
      D.sfx.place();
    }
    if (!ns) break;
    const prev = st;
    st = ns;
    save();
    const b = show(null, dur);
    if (toOpp && b) ghosts(b.get(a.t === 'pile' ? '@pile' : '@stock'), toOpp, dur);
    checkCanasta(prev, 1);
    await sleep(calm() ? (a.t === 'discard' ? 1200 : 1600) : a.t === 'discard' ? 500 : 750);
    if (st.phase === 'roundover' || st.phase === 'gameover') break;
  }
  busy = false;
  turnHist = [];
  render();
  after();
}

function after() {
  if (st.phase === 'roundover' || st.phase === 'gameover') return showRound();
  if (st.turn === 1) setTimeout(aiPlay, 300);
}

// ---------- einde van een ronde en van het spel ----------
function showRound() {
  const T = D.T.cn;
  const [a, b] = st.roundResult;
  const cell = (x) => (x > 0 ? '+' + x : x);
  const rows = [
    [a.melded, b.melded],
    [a.bonus, b.bonus],
    [a.red3, b.red3],
    [a.out, b.out],
    [-a.hand, -b.hand],
    [a.total, b.total],
    [st.scores[0], st.scores[1]],
  ];
  $('cnRoundTitle').textContent = st.phase === 'gameover' ? (st.winner === 0 ? T.youWin : T.aiWins) : T.roundTitle(st.round);
  $('cnRoundWho').textContent = st.wentOut >= 0 ? T.wentOut(st.wentOut === 0 ? T.you : T.ai) : T.stockEmpty;
  $('cnRoundTable').innerHTML =
    `<tr><th></th><th>${T.you}</th><th>${T.ai}</th></tr>` +
    rows.map((r, i) => `<tr class="${i >= 5 ? 'tot' : ''}"><td>${T.rows[i]}</td><td>${i === 6 ? r[0] : cell(r[0])}</td><td>${i === 6 ? r[1] : cell(r[1])}</td></tr>`).join('');
  // de totalen tellen op
  [...$('cnRoundTable').querySelectorAll('tr.tot')].forEach((tr, k) => {
    const row = rows[5 + k];
    [...tr.querySelectorAll('td')].slice(1).forEach((td, j) => countUp(td, row[j], k === 0 ? cell : (x) => x));
  });
  $('cnCheer').hidden = true;
  $('cnNextRound').hidden = lvMode || st.phase === 'gameover';
  $('cnNewGame2').hidden = lvMode || st.phase !== 'gameover';
  $('cnRoundGain').textContent = '';
  for (const id of ['cnLvStars', 'cnLvGoal', 'cnLvNext', 'cnLvRetry']) $(id).hidden = !lvMode;
  if (lvMode) {
    const res = C.levelResult(st);
    $('cnRoundTitle').textContent = res.met ? D.T.levelWon(st.level) : T.levelFail;
    $('cnLvStars').innerHTML = [1, 2, 3].map((k) => (k <= res.stars ? '<span>★</span>' : '<span><i>★</i></span>')).join('');
    $('cnLvStars').hidden = !res.met;
    $('cnLvGoal').textContent = (res.met ? '✓ ' : '✗ ') + T.goals[st.goal];
    $('cnLvNext').hidden = !res.met;
    if (!st.rewarded) {
      st.rewarded = true;
      const out = D.onLevel(st.level, res);
      st.gain = out.gain;
      st.extra = out.extra;
      save();
    }
    $('cnRoundGain').textContent = '';
    if (st.gain) countUp($('cnRoundGain'), st.gain, D.T.dustGain, 1100, 500);
    if (res.met) for (let k = 0; k < res.stars; k++) setTimeout(() => D.sfx.star(), 700 + k * 250);
    else cheer(st.goal === 'win' ? res.ai - res.me + 1 : st.goal === 'points' ? C.POINTS_GOAL - res.me : 0);
    $('cnRoundWho').textContent = (st.wentOut >= 0 ? T.wentOut(st.wentOut === 0 ? T.you : T.ai) : T.stockEmpty) + (st.extra ? ' · ' + st.extra : '');
    if (res.met) D.sfx.win();
    $('cnDlgRound').hidden = false;
    return;
  }
  // beloningen (één keer per ronde)
  if (!st.rewarded) {
    st.rewarded = true;
    const myCanastas = st.melds[0].filter(C.isCanasta).length;
    const gain = D.onRound({ canastas: myCanastas, won: st.phase === 'gameover' && st.winner === 0, over: st.phase === 'gameover' });
    st.gain = gain;
    save();
  }
  if (st.gain) countUp($('cnRoundGain'), st.gain, D.T.dustGain, 1100, 500);
  if (st.phase === 'gameover' && st.winner === 0) D.sfx.win();
  if (st.phase === 'gameover' && st.winner === 1) cheer(st.scores[1] - st.scores[0] + 1);
  $('cnDlgRound').hidden = false;
}

// Getal dat rustig optelt (bv. de punten na een ronde).
function countUp(el, to, fmt = (x) => x, ms = 900, delay = 0) {
  if (reduce() || !to) {
    el.textContent = fmt(to);
    return;
  }
  el.textContent = fmt(0);
  const go = () => {
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / ms);
      el.textContent = fmt(Math.round(to * (1 - (1 - k) ** 3)));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  if (delay) setTimeout(go, delay);
  else go();
}
// Niet gehaald of verloren: een vriendelijk woordje (bijna? dan hoeveel punten).
function cheer(short) {
  const T = D.T.cn;
  $('cnCheer').textContent = short > 0 && short <= 600 ? T.almost(short) : T.tryAgain;
  $('cnCheer').hidden = false;
}

function newGame() {
  st = C.newGame((Math.random() * 2 ** 31) >>> 0, { target: opts.target });
  sel = new Set();
  turnHist = [];
  clearHint();
  save();
  $('cnDlgRound').hidden = true;
  $('cnDlgMenu').hidden = true;
  D.sfx.deal();
  render();
  after();
}

// ---------- menu ----------
function openMenu() {
  const T = D.T.cn;
  // In een level kies je geen niveau of puntental: dat hoort bij het level.
  document.querySelectorAll('#cnDlgMenu .opt.free').forEach((el) => (el.hidden = lvMode));
  document.querySelectorAll('#cnSpeed button').forEach((b) => {
    b.textContent = T.speeds[b.dataset.v];
    b.classList.toggle('on', b.dataset.v === prefs.speed);
  });
  document.querySelectorAll('#cnVib button').forEach((b) => {
    b.textContent = T.vibs[b.dataset.v];
    b.classList.toggle('on', (b.dataset.v === 'on') === prefs.vib);
  });
  $('cnVibOpt').hidden = !navigator.vibrate;
  $('cnMenuNew').textContent = lvMode ? D.T.retry : T.newGame;
  document.querySelectorAll('#cnLevels button').forEach((b) => {
    b.textContent = T.levels[b.dataset.v];
    b.classList.toggle('on', b.dataset.v === opts.level);
  });
  document.querySelectorAll('#cnTargets button').forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === opts.target));
  $('cnDlgMenu').hidden = false;
}
function openRules() {
  const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  $('cnRulesBody').innerHTML = D.T.cn.rulesText.map(([h, p]) => `<h3>${esc(h)}</h3><p>${esc(p)}</p>`).join('');
  $('cnDlgRules').hidden = false;
}

// ---------- openen en sluiten ----------
// Level van de Canasta-reis spelen (restart = opnieuw beginnen).
export function openCanastaLevel(n, restart = false) {
  lvMode = true;
  const d = D.store.get(SAVE_LVL);
  st = !restart && d && d.st && d.st.level === n && d.st.phase !== 'gameover' ? d.st : C.newLevel(n);
  sel = new Set();
  turnHist = [];
  clearHint();
  save();
  ['cnDlgRound', 'cnDlgMenu'].forEach((id) => ($(id).hidden = true));
  $('canasta').hidden = false;
  D.hideMain(true);
  D.sfx.deal();
  render();
  if (st.phase === 'gameover') showRound();
  else after();
  if (!D.store.get('starpatience.tip.canasta.v1')) {
    D.store.set('starpatience.tip.canasta.v1', '1');
    openRules();
  }
}

export function openCanasta() {
  lvMode = false;
  load();
  $('canasta').hidden = false;
  D.hideMain(true);
  if (!st || st.phase === 'gameover') newGame();
  else {
    render();
    if (st.phase === 'roundover') showRound();
    else after();
  }
  if (!D.store.get('starpatience.tip.canasta.v1')) {
    D.store.set('starpatience.tip.canasta.v1', '1');
    openRules();
  }
}
function closeCanasta() {
  $('canasta').hidden = true;
  D.hideMain(false);
  D.onBack();
}
export const canastaOpen = () => !$('canasta').hidden;

export function initCanasta(deps) {
  D = deps;
  const T = D.T.cn;
  document.querySelectorAll('[data-tc]').forEach((el) => (el.textContent = T[el.dataset.tc])); // ook de vensters buiten het scherm
  $('cnBack').textContent = '← ' + D.T.map;
  $('cnHand').addEventListener('click', (e) => {
    const c = e.target.closest('.ccard');
    if (!c || busy || st.turn !== 0 || st.phase !== 'play') {
      if (c && st.phase === 'draw' && st.turn === 0) msg(T.yourDraw, 0);
      return;
    }
    const id = c.dataset.id;
    if (sel.has(id)) sel.delete(id);
    else sel.add(id);
    clearHint();
    render();
  });
  $('cnMyMelds').addEventListener('click', (e) => {
    const m = e.target.closest('.meld');
    if (m) onMeldTap(Number(m.dataset.r));
  });
  $('cnStock').onclick = onStock;
  $('cnPile').onclick = onPile;
  $('cnMeldBtn').onclick = onMeld;
  $('cnDiscardBtn').onclick = onDiscard;
  $('cnHintBtn').onclick = onHint;
  $('cnUndoBtn').onclick = onUndo;
  $('cnTakeBack').onclick = onTakeBack;
  $('cnBack').onclick = closeCanasta;
  $('cnMenu').onclick = openMenu;
  $('cnNextRound').onclick = () => {
    $('cnDlgRound').hidden = true;
    st = C.nextRound(st);
    turnHist = [];
    save();
    D.sfx.deal();
    render();
    after();
  };
  $('cnNewGame2').onclick = newGame;
  $('cnToMap').onclick = () => {
    $('cnDlgRound').hidden = true;
    closeCanasta();
  };
  $('cnMenuNew').onclick = () => {
    if (lvMode) return openCanastaLevel(st.level, true);
    if (!st || st.phase === 'gameover' || confirm(T.newConfirm)) newGame();
  };
  $('cnLvRetry').onclick = () => openCanastaLevel(st.level, true);
  $('cnLvNext').onclick = () => openCanastaLevel(st.level + 1, true);
  $('cnMenuRules').onclick = openRules;
  $('cnMenuDone').onclick = () => ($('cnDlgMenu').hidden = true);
  $('cnMenuMap').onclick = () => {
    $('cnDlgMenu').hidden = true;
    closeCanasta();
  };
  $('cnRulesDone').onclick = () => ($('cnDlgRules').hidden = true);
  $('cnLevels').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    opts.level = b.dataset.v;
    save();
    openMenu();
  });
  prefs = { ...prefs, ...(D.store.get(PREFS) || {}) };
  $('cnSpeed').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    prefs.speed = b.dataset.v;
    D.store.set(PREFS, prefs);
    openMenu();
  });
  $('cnVib').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    prefs.vib = b.dataset.v === 'on';
    D.store.set(PREFS, prefs);
    if (prefs.vib) vib(30);
    openMenu();
  });
  $('cnTargets').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    opts.target = Number(b.dataset.v);
    save();
    openMenu();
  });
  addEventListener('resize', () => canastaOpen() && render());
}

// voor tests in de browser (alleen localhost)
export const _cn = { get st() { return st; }, set st(v) { st = v; save(); render(); }, C, render, aiPlay, newGame, showRound, get opts() { return opts; } };
