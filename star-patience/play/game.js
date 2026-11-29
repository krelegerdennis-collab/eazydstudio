// Star Patience: tafel, kaarten, slepen en tikken, tip, ongedaan maken, afmaken, winst, opties, bewaren.
// Drie spelvormen op dezelfde tafel: Klassiek (rules.js), Sterrenpieken (peaks.js) en FreeCell (freecell.js).
// Sterrenreis (levels.js): eindeloos veel levels op een kaart. Sterrenstof en sterrenbeelden: meta.js.
import * as R from './rules.js?v=3';
import * as P from './peaks.js?v=1';
import * as F from './freecell.js?v=1';
import * as Lv from './levels.js?v=1';
import * as M from './meta.js?v=2';
import * as Sound from './sound.js?v=1';
import { T, LANG, SETTINGS_KEY } from './lang.js?v=5';
import { WINNABLE } from './winnable.js?v=1';
import { WINNABLE_PEAKS } from './winnable_peaks.js?v=1';
import { WINNABLE_FREECELL } from './winnable_freecell.js?v=1';

const SAVE_KEY = 'starpatience.save.v1';
const META_KEY = 'starpatience.meta.v1';
const LEVEL_KEY = 'starpatience.levels.v1';
const TIP_KEY = { klondike: 'starpatience.tip.v1', peaks: 'starpatience.tip.peaks.v1', freecell: 'starpatience.tip.freecell.v1' };
const IS_DEV = ['localhost', '127.0.0.1'].includes(location.hostname);
const RANKS = [null, 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SYM = { S: '♠︎', H: '♥︎', D: '♦︎', C: '♣︎' };

const $ = (id) => document.getElementById(id);
const board = $('board');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const store_ = {
  get(k) {
    try {
      return JSON.parse(localStorage.getItem(k));
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
    } catch {}
  },
};

let st;
let history = [];
let recent = []; // laatst gespeelde potten bij vrij spelen, om herhaling te vermijden
let L; // afmetingen van de tafel
let loc = {}; // kaart-id -> { ref, index }
let busy = false; // tijdens afmaken en winst-animatie
let autoCache = { st: null, ok: false };
let meta = M.loadMeta(store_.get(META_KEY));
let prog = Lv.loadProgress(store_.get(LEVEL_KEY));
const els = new Map();
const slots = {};
const isPeaks = () => st && st.mode === 'peaks';
const isFree = () => st && st.mode === 'freecell';
const RU = () => (isFree() ? F : R); // Klassiek en FreeCell hebben dezelfde soort functies
const kindOf = (s) => (s.mode === 'peaks' ? 'p' : s.mode === 'freecell' ? 'f' : 'k');
const modeKey = (s) => (s.mode === 'peaks' ? 'peaks' : s.mode === 'freecell' ? 'freecell' : 'klondike');

// ---------- statistieken ----------
const newStat = () => ({ played: 0, won: 0, best: 0, streak: 0, bestStreak: 0 });
let stats = { k: newStat(), p: newStat(), f: newStat() };
function loadStats(raw) {
  const s = { k: newStat(), p: newStat(), f: newStat() };
  if (!raw) return s;
  for (const k of ['k', 'p', 'f']) if (raw[k]) Object.assign(s[k], raw[k]);
  if (!raw.k && raw.played != null) Object.assign(s.k, { played: raw.played, won: raw.won || 0 }); // oude opslag (v0.1-v0.4)
  if (!raw.p && raw.pPlayed != null) Object.assign(s.p, { played: raw.pPlayed, won: raw.pWon || 0 });
  return s;
}
// Een begonnen pot die niet gewonnen wordt, breekt de reeks.
function breakStreak() {
  if (st && st.counted && !st.done && !st.lostCounted) {
    st.lostCounted = true;
    stats[kindOf(st)].streak = 0;
  }
}

// ---------- opties ----------
const DEFAULTS = { draw: 1, winnable: true, big: false, four: false, lefty: false, sound: true, lang: 'nl', mode: 'klondike' };
let settings = { ...DEFAULTS, ...(store_.get(SETTINGS_KEY) || {}) };
settings.lang = LANG;
const saveSettings = () => store_.set(SETTINGS_KEY, settings);
function applySettings() {
  document.body.classList.toggle('big', !!settings.big);
  document.body.classList.toggle('four', !!settings.four);
  document.documentElement.lang = LANG;
  Sound.setOn(settings.sound);
}
const sfx = Sound.sfx;
function applyBack() {
  M.BACKS.forEach((b) => document.body.classList.toggle('bk-' + b, meta.back === b));
}
const saveMeta = () => store_.set(META_KEY, meta);
const saveProg = () => store_.set(LEVEL_KEY, prog);

// ---------- teksten ----------
document.querySelectorAll('[data-t]').forEach((el) => {
  if (typeof T[el.dataset.t] === 'string') el.textContent = T[el.dataset.t];
});

// ---------- bewaren ----------
function store() {
  store_.set(SAVE_KEY, { st, history: history.slice(-200), stats, recent });
}
function restore() {
  const d = store_.get(SAVE_KEY);
  stats = loadStats(d && d.stats);
  if (d && d.st && (d.st.tableau || d.st.peaks)) {
    st = d.st;
    history = d.history || [];
    recent = (d.recent || []).filter((x) => typeof x === 'string');
    return true;
  }
  return false;
}

// ---------- sterrenhemel ----------
function drawSky() {
  const c = $('sky');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = innerWidth, h = innerHeight;
  c.width = w * dpr;
  c.height = h * dpr;
  const g = c.getContext('2d');
  g.scale(dpr, dpr);
  const bg = g.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#0b1230');
  bg.addColorStop(1, '#101a4a');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  const neb = (x, y, r, col) => {
    const n = g.createRadialGradient(x, y, 0, x, y, r);
    n.addColorStop(0, col);
    n.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = n;
    g.fillRect(0, 0, w, h);
  };
  neb(w * 0.15, h * 0.2, Math.max(w, h) * 0.5, 'rgba(63,224,255,0.10)');
  neb(w * 0.85, h * 0.75, Math.max(w, h) * 0.55, 'rgba(255,154,60,0.08)');
  neb(w * 0.6, h * 0.1, Math.max(w, h) * 0.35, 'rgba(150,90,255,0.08)');
  const rand = R.rng(2026);
  const n = Math.round((w * h) / 2600);
  for (let k = 0; k < n; k++) {
    const x = rand() * w, y = rand() * h, s = rand();
    g.fillStyle = s > 0.97 ? 'rgba(255,200,150,0.9)' : `rgba(220,235,255,${0.25 + s * 0.55})`;
    g.beginPath();
    g.arc(x, y, s > 0.94 ? 1.4 : 0.7, 0, Math.PI * 2);
    g.fill();
  }
}

// ---------- elementen ----------
function makeSlot(name, label, extra = '') {
  const el = document.createElement('div');
  el.className = 'slot ' + name.split(':')[0] + extra;
  el.textContent = label;
  board.appendChild(el);
  slots[name] = el;
}
function makeCards() {
  makeSlot('stock', '↻');
  makeSlot('waste', '');
  R.SUITS.forEach((s, i) => makeSlot('found:' + i, SYM[s], ' suit-' + s));
  for (let i = 0; i < 4; i++) makeSlot('cell:' + i, '');
  for (let i = 0; i < 8; i++) makeSlot('tab:' + i, '', i === 7 ? ' tab7' : '');
  for (const s of R.SUITS) {
    for (let r = 1; r <= 13; r++) {
      const el = document.createElement('div');
      el.className = `card ${R.isRed(s) ? 'red' : 'black'}${r > 10 ? ' court' : ''}`;
      el.dataset.id = s + r;
      el.dataset.suit = s;
      el.innerHTML =
        `<div class="inner"><div class="face"><div class="corner"><b>${RANKS[r]}</b><i>${SYM[s]}</i></div>` +
        `<div class="pip">${r > 10 ? RANKS[r] + SYM[s] : SYM[s]}</div></div><div class="back"></div></div>`;
      board.appendChild(el);
      els.set(s + r, el);
    }
  }
  const streak = document.createElement('div');
  streak.id = 'streak';
  streak.hidden = true;
  board.appendChild(streak);
}

// ---------- maten ----------
// Bovenste rij: Klassiek = stapel, aflegstapel en eindstapels; FreeCell = vier cellen en eindstapels.
// Met "stapel rechts" gespiegeld.
const stockCol = () => (settings.lefty ? 6 : 0);
const wasteCol = () => (settings.lefty ? 5 : 1);
const foundCol = (i) => (isFree() ? (settings.lefty ? i : 4 + i) : settings.lefty ? i : 3 + i);
const cellCol = (i) => (settings.lefty ? 4 + i : i);

function computeLayout() {
  const W = board.clientWidth, H = board.clientHeight;
  const cols = isFree() ? 8 : 7;
  const gap = settings.big ? Math.max(3, Math.min(10, W * 0.008)) : Math.max(4, Math.min(16, W * 0.014));
  const side = settings.big ? 4 : 8;
  let cw = (W - side * 2 - gap * (cols - 1)) / cols;
  // Pieken: tien kaarten naast elkaar, ze mogen elkaar overlappen (hoek blijft zichtbaar), dus iets groter.
  if (isPeaks()) cw = (W - side * 2) / (1 + 9 * 0.62);
  // FreeCell: stapels van 7 open kaarten; op een laag scherm (laptop) kleinere kaarten, zodat elke waarde zichtbaar blijft.
  if (isFree()) cw = Math.min(cw, (H - gap * 3) / (1.4 * 4.8));
  cw = Math.max(30, Math.min(cw, (H - gap * 3) / (1.4 * 3.3), settings.big ? 150 : 130));
  const ch = cw * 1.4;
  const left = (W - (cw * cols + gap * (cols - 1))) / 2;
  const top = Math.min(gap, 10);
  L = { W, H, gap, cw, ch, left, top, tabTop: top + ch + gap * 1.8 };

  // Sterrenpieken: onderste rij van 10 kaarten die elkaar een beetje overlappen.
  const s = Math.min(cw + gap, (W - side * 2 - cw) / 9);
  const rowStep = ch * 0.5;
  const pileY = top + 4 + rowStep * 3 + ch + Math.max(28, gap * 3);
  L.pk = { s, x0: (W - (9 * s + cw)) / 2, y0: top + 4, rowStep, pileY, stockX: W / 2 - cw - gap * 2, wasteX: W / 2 + gap * 2 };

  board.style.setProperty('--cw', cw + 'px');
  board.classList.toggle('peaks', isPeaks());
  board.classList.toggle('freecell', isFree());
  const place = (el, x, y) => (el.style.transform = `translate(${x}px, ${y}px)`);
  if (isPeaks()) place(slots.stock, L.pk.stockX, L.pk.pileY);
  else place(slots.stock, colX(stockCol()), top);
  place(slots.waste, colX(wasteCol()), top);
  for (let i = 0; i < 4; i++) place(slots['found:' + i], colX(foundCol(i)), top);
  for (let i = 0; i < 4; i++) place(slots['cell:' + i], colX(cellCol(i)), top);
  for (let i = 0; i < 8; i++) place(slots['tab:' + i], colX(i), L.tabTop);
  slots.waste.style.visibility = 'hidden';
}
const colX = (i) => L.left + i * (L.cw + L.gap);
const stockPos = () => (isPeaks() ? { x: L.pk.stockX, y: L.pk.pileY } : isFree() ? { x: L.W / 2 - L.cw / 2, y: L.tabTop } : { x: colX(stockCol()), y: L.top });

function peakPos(i) {
  const r = P.rowOf(i);
  const p = i - P.ROW_START[r];
  const off = r === 3 ? p : r === 2 ? p + 0.5 : r === 1 ? p + Math.floor(p / 2) + 1 : 3 * p + 1.5;
  return { x: L.pk.x0 + off * L.pk.s, y: L.pk.y0 + r * L.pk.rowStep, z: 10 + r * 20 + p };
}

function positions(ref, p) {
  if (ref.t === 'stock') return p.map(() => stockPos());
  if (ref.t === 'waste') {
    if (isPeaks()) return p.map(() => ({ x: L.pk.wasteX, y: L.pk.pileY }));
    // Bij 3 kaarten waaieren de bovenste drie uit, richting het midden van de tafel.
    const x0 = colX(wasteCol());
    const dir = settings.lefty ? -1 : 1;
    const fan = st.drawCount > 1 ? 3 : 1;
    const step = L.cw * 0.3;
    return p.map((_, k) => {
      const j = Math.max(0, k - (p.length - fan));
      return { x: x0 + dir * j * step, y: L.top };
    });
  }
  if (ref.t === 'found') return p.map(() => ({ x: colX(foundCol(ref.i)), y: L.top }));
  if (ref.t === 'cell') return p.map(() => ({ x: colX(cellCol(ref.i)), y: L.top }));
  // FreeCell heeft geen dichte kaarten en meer ruimte nodig per open kaart.
  let dDown = L.ch * 0.12, dUp = L.ch * (isFree() ? 0.38 : settings.big ? 0.36 : 0.3);
  let need = 0;
  for (let k = 0; k < p.length - 1; k++) need += p[k].up ? dUp : dDown;
  const avail = L.H - L.tabTop - L.ch - 6;
  if (need > avail && need > 0) {
    const f = avail / need;
    dDown *= f;
    dUp *= f;
  }
  const out = [];
  let y = L.tabTop;
  for (const c of p) {
    out.push({ x: colX(ref.i), y });
    y += c.up ? dUp : dDown;
  }
  return out;
}

const REFS = () =>
  isFree()
    ? [...[0, 1, 2, 3].map((i) => ({ t: 'cell', i })), ...[0, 1, 2, 3].map((i) => ({ t: 'found', i })), ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ t: 'tab', i }))]
    : [{ t: 'stock' }, { t: 'waste' }, ...[0, 1, 2, 3].map((i) => ({ t: 'found', i })), ...[0, 1, 2, 3, 4, 5, 6].map((i) => ({ t: 'tab', i }))];

// ---------- tekenen ----------
function setCard(el, x, y, z, up) {
  const key = x.toFixed(1) + ',' + y.toFixed(1);
  el._z = z;
  if (el._pos !== key) {
    const first = el._pos === undefined;
    el._pos = key;
    el._x = x;
    el._y = y;
    el.style.transform = `translate(${x}px, ${y}px)`;
    if (!first) {
      el._fly = true;
      clearTimeout(el._t);
      el._t = setTimeout(() => {
        el._fly = false;
        el.style.zIndex = el._z;
      }, 340);
    }
  }
  el.style.zIndex = el._fly ? 2000 + z : z;
  el.classList.toggle('up', up);
}

function render() {
  loc = {};
  const put = (ref, p, zBase) => {
    const pos = positions(ref, p);
    p.forEach((c, k) => {
      const id = R.cardId(c);
      loc[id] = { ref, index: k };
      setCard(els.get(id), pos[k].x, pos[k].y, zBase + k, c.up);
    });
  };
  if (isPeaks()) {
    put({ t: 'stock' }, st.stock, 10);
    put({ t: 'waste' }, st.waste, 100);
    st.peaks.forEach((c, i) => {
      if (!c) return;
      const id = R.cardId(c);
      const pos = peakPos(i);
      loc[id] = { ref: { t: 'peak', i }, index: 0 };
      setCard(els.get(id), pos.x, pos.y, pos.z, c.up);
    });
  } else {
    for (const ref of REFS()) put(ref, RU().pile(st, ref), 10);
  }
  updateBar();
}

function canFinish() {
  if (isPeaks()) return false;
  if (autoCache.st !== st) autoCache = { st, ok: RU().canAutoComplete(st) };
  return autoCache.ok;
}

function updateBar() {
  $('moves').textContent = st.moves;
  $('dust').textContent = meta.dust;
  $('logoText').textContent = st.level ? T.levelN(st.level) : st.daily ? T.modeD : 'Star Patience';
  $('btnUndo').disabled = busy || !history.length || !!st.done;
  const fin = !busy && canFinish();
  $('btnFinish').hidden = !fin;
  $('btnHint').hidden = fin;
  $('btnHint').disabled = busy || !!st.done;
  $('btnNew').disabled = busy;
  $('btnSet').disabled = busy;
  const sk = $('streak');
  if (isPeaks() && st.streak >= 2 && !st.done) {
    sk.textContent = T.streak(st.streak);
    sk.style.transform = `translate(${L.pk.wasteX}px, ${L.pk.pileY + L.ch + 8}px)`;
    sk.hidden = false;
  } else sk.hidden = true;
}

function popDust() {
  for (const id of ['dustChip', 'mapDust']) {
    const c = $(id);
    c.classList.remove('pop');
    void c.offsetWidth;
    c.classList.add('pop');
  }
}

// ---------- zetten ----------
function commit(ns) {
  clearHint();
  history.push(JSON.stringify(st));
  if (!st.counted) {
    ns.counted = true;
    stats[kindOf(ns)].played++;
  }
  st = ns;
  store();
  render();
  if (isPeaks()) {
    if (P.isWon(st)) win();
    else if (P.isStuck(st)) showStuck();
  } else if (RU().isWon(st)) win();
}

function tryMove(from, index, to) {
  const ns = RU().move(st, from, index, to);
  if (!ns) return false;
  const p = RU().pile(st, from);
  const card = p[index];
  const flips = from.t === 'tab' && index > 0 && !p[index - 1].up;
  if (to.t === 'found') sfx.up(card.r);
  else sfx.place();
  if (flips) sfx.flip();
  commit(ns);
  return true;
}

function doDraw() {
  const ns = isPeaks() ? P.draw(st) : RU().draw(st);
  if (!ns) return;
  sfx.draw();
  commit(ns);
}

function undo() {
  if (busy || !history.length || st.done) return;
  clearHint();
  $('dlgStuck').hidden = true;
  sfx.place();
  const used = st.usedHint;
  st = JSON.parse(history.pop());
  // Terug en Tip tellen voor de sterren van een level, ook als je ze daarna weer ongedaan maakt.
  if (st.level) {
    st.usedUndo = true;
    if (used) st.usedHint = true;
  }
  store();
  render();
}

function shake(ids) {
  sfx.bad();
  for (const id of ids) {
    els.get(id).animate(
      [{ translate: '0 0' }, { translate: '-7px 0' }, { translate: '6px 0' }, { translate: '-3px 0' }, { translate: '0 0' }],
      { duration: 260 }
    );
  }
}

// ---------- tip ----------
let hintT, toastT;
function clearHint() {
  clearTimeout(hintT);
  document.querySelectorAll('.hint').forEach((el) => el.classList.remove('hint'));
}
function toast(text, ms = 3200) {
  const el = $('toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => (el.hidden = true), ms);
}
const topEl = (p) => els.get(R.cardId(p[p.length - 1]));
function showHint() {
  if (busy || st.done) return;
  clearHint();
  const h = isPeaks() ? P.findHint(st) : RU().findHint(st);
  if (!h) {
    toast(T.noMoves);
    return;
  }
  if (st.level && !st.usedHint) {
    st.usedHint = true;
    store();
  }
  const mark = [];
  if (h.draw) {
    mark.push(st.stock.length ? topEl(st.stock) : slots.stock);
    toast(T.hintDraw);
  } else if (isPeaks()) {
    mark.push(els.get(R.cardId(st.peaks[h.i])), topEl(st.waste));
  } else {
    for (const c of RU().pile(st, h.from).slice(h.index)) mark.push(els.get(R.cardId(c)));
    const target = RU().pile(st, h.to);
    mark.push(target.length ? topEl(target) : slots[h.to.t + ':' + h.to.i]);
  }
  mark.forEach((el) => el.classList.add('hint'));
  hintT = setTimeout(clearHint, 2600);
}

// ---------- sterrenstof ----------
// Pieken (vrij spelen): het stof telt bij winst of als je een nieuwe pot begint, zodat Terug geen stof oplevert.
function creditPeaks() {
  if (!isPeaks() || st.credited || !st.dust) return 0;
  st.credited = true;
  meta = M.addDust(meta, st.dust);
  saveMeta();
  store();
  popDust();
  return st.dust;
}

// ---------- afmaken en winst ----------
async function finish() {
  if (busy || isPeaks()) return;
  const plan = RU().autoPlan(st);
  if (!plan) return;
  busy = true;
  clearHint();
  history.push(JSON.stringify(st));
  if (!st.counted) {
    st.counted = true;
    stats[kindOf(st)].played++;
  }
  render();
  for (const step of plan) {
    if (step.draw) sfx.draw();
    else sfx.up(RU().pile(st, step.from)[step.index].r);
    st = RU().applyStep(st, step);
    render();
    await sleep(step.draw ? 70 : 120);
  }
  busy = false;
  store();
  render();
  if (RU().isWon(st)) win();
}

async function win() {
  if (st.done) return;
  st.done = true;
  const sk = stats[kindOf(st)];
  sk.won++;
  sk.best = sk.best ? Math.min(sk.best, st.moves) : st.moves;
  sk.streak++;
  sk.bestStreak = Math.max(sk.bestStreak, sk.streak);
  let gain = 0;
  if (st.level) {
    const r = Lv.complete(prog, st.level, Lv.starsFor(st));
    prog = r.pr;
    saveProg();
    gain = r.gain;
    st.levelStars = Lv.starsFor(st);
    st.worldDone = r.worldDone;
    meta = M.addDust(meta, gain);
    saveMeta();
  } else if (isPeaks()) {
    gain = creditPeaks();
  } else {
    gain = isFree() ? 50 : M.klondikeDust(st.drawCount);
    meta = M.addDust(meta, gain);
    if (st.daily) {
      const r = M.winDaily(meta, st.daily);
      meta = r.meta;
      gain += r.bonus;
      st.dailyStreak = r.bonus ? r.streak : 0;
    }
    saveMeta();
  }
  // Vraag de browser de opslag niet op te ruimen: de voortgang is waardevol.
  try {
    navigator.storage?.persist?.();
  } catch {}
  st.gain = gain;
  store();
  busy = true;
  render();
  await sleep(450);
  sfx.win();
  // Vallende sterren: de kaarten schieten schuin van tafel.
  const order = [];
  if (isPeaks()) order.push(...[...st.waste].reverse(), ...st.stock);
  else for (let k = 12; k >= 0; k--) for (let i = 0; i < 4; i++) order.push(st.found[i][k]);
  const dir = settings.lefty ? 1 : -1;
  order.forEach((c, n) => {
    const el = els.get(R.cardId(c));
    setTimeout(() => {
      el.classList.add('shoot');
      el.style.zIndex = 3000 + n;
      const tx = el._x + dir * L.W * (0.5 + Math.random() * 0.7);
      const ty = L.H + L.ch * 2 + Math.random() * L.H * 0.4;
      el.style.transform = `translate(${tx}px, ${ty}px) rotate(${dir * (40 + Math.random() * 50)}deg)`;
      el._pos = 'gone';
    }, n * 40);
  });
  await sleep(order.length * 40 + 1100);
  popDust();
  showWin();
}

const starRow = (n, big) => (big ? [1, 2, 3].map((k) => (k <= n ? '<span>★</span>' : '<span><i>★</i></span>')).join('') : '★'.repeat(n) + `<i>${'★'.repeat(3 - n)}</i>`);

function showWin() {
  busy = false;
  const lvl = !!st.level;
  $('winTitle').textContent = lvl ? T.levelWon(st.level) : T.won;
  $('winStars').hidden = !lvl;
  if (lvl) $('winStars').innerHTML = starRow(st.levelStars || 1, true);
  $('winWorld').hidden = !(lvl && st.worldDone);
  if (lvl && st.worldDone) {
    const w = Lv.world(st.level);
    $('winWorld').textContent = T.worldDone(w[LANG]);
  }
  $('winMoves').textContent = T.wonMoves(st.moves);
  $('winDust').textContent = st.gain ? T.dustGain(st.gain) : '';
  $('winDaily').textContent = st.dailyStreak ? T.dailyWon(st.dailyStreak) : '';
  $('winDaily').hidden = !st.dailyStreak;
  const sk = stats[kindOf(st)];
  $('winStats').textContent = lvl ? '' : T.stats(sk.won, sk.played);
  for (const id of ['btnToStars', 'btnAgain']) $(id).hidden = lvl;
  for (const id of ['btnToMap', 'btnNext']) $(id).hidden = !lvl;
  $('dlgWin').hidden = false;
  updateBar(); // niet render(): dan vliegen de kaarten terug op tafel
}

function showStuck() {
  breakStreak();
  store();
  $('stuckText').textContent = st.level ? T.noMoves : T.stuckText(st.dust);
  $('btnStuckNew').hidden = !!st.level;
  $('btnStuckRetry').hidden = !st.level;
  $('dlgStuck').hidden = false;
}

// ---------- nieuwe pot ----------
function pickSeed(mode) {
  if (!settings.winnable) return (Math.random() * 2 ** 31) >>> 0;
  const tag = mode === 'peaks' ? 'p' : mode === 'freecell' ? 'f' : 'k' + settings.draw;
  const list = mode === 'peaks' ? WINNABLE_PEAKS : mode === 'freecell' ? WINNABLE_FREECELL : WINNABLE[settings.draw] || WINNABLE[1];
  const avoid = new Set(recent);
  const fresh = list.filter((s) => !avoid.has(tag + ':' + s));
  const pool = fresh.length ? fresh : list;
  const seed = pool[Math.floor(Math.random() * pool.length)];
  recent = [...recent, tag + ':' + seed].slice(-2000);
  return seed;
}

function leaveGame() {
  ['dlgWin', 'dlgNew', 'dlgStuck', 'dlgLevel'].forEach((d) => ($(d).hidden = true));
  clearHint();
  if (st) {
    creditPeaks();
    breakStreak();
  }
}

function startGame(ns) {
  st = ns;
  history = [];
  store();
  closeMap();
  computeLayout();
  deal();
  maybeTip();
}

function newGame(mode = settings.mode, seed) {
  leaveGame();
  const daily = mode === 'daily';
  if (daily) mode = 'klondike';
  settings.mode = mode;
  saveSettings();
  let ns;
  if (daily) {
    // Pot van de dag: altijd Klassiek met 1 kaart, voor iedereen dezelfde winbare pot.
    const key = M.dayKey();
    ns = R.newDeal(seed ?? M.dailySeed(key, WINNABLE[1]), 1);
    ns.daily = key;
    const [y, m, d] = key.split('-').map(Number);
    const nice = new Date(y, m - 1, d).toLocaleDateString(LANG === 'en' ? 'en-GB' : 'nl-NL', { day: 'numeric', month: 'long' });
    toast(T.dailyStart(nice));
  } else {
    const s = seed ?? pickSeed(mode);
    ns = mode === 'peaks' ? P.newPeaks(s) : mode === 'freecell' ? F.newFreecell(s) : R.newDeal(s, settings.draw);
  }
  startGame(ns);
}

function startLevel(n) {
  leaveGame();
  const ns = Lv.dealLevel(n);
  if (ns.mode === 'peaks') ns.credited = true; // levels geven hun eigen sterrenstof
  startGame(ns);
}

// Delen: alle kaarten beginnen dicht op de stapel en vliegen dan een voor een naar hun plek.
function deal() {
  board.classList.add('noanim');
  const sp = stockPos();
  for (const el of els.values()) {
    el.classList.remove('shoot', 'up', 'drag');
    el.style.transitionDelay = '';
    el._fly = false;
    el._pos = undefined;
    setCard(el, sp.x, sp.y, 1, false);
  }
  void board.offsetWidth;
  board.classList.remove('noanim');
  let n = 0;
  const delay = (c) => (els.get(R.cardId(c)).style.transitionDelay = `${n++ * 24}ms`);
  if (isPeaks()) {
    st.peaks.forEach(delay);
    delay(st.waste[0]);
  } else if (isFree()) {
    for (let row = 0; row < 7; row++) for (let col = 0; col < 8; col++) if (st.tableau[col][row]) delay(st.tableau[col][row]);
  } else {
    for (let row = 0; row < 7; row++) for (let col = row; col < 7; col++) delay(st.tableau[col][row]);
  }
  render();
  sfx.deal();
  setTimeout(() => {
    for (const el of els.values()) el.style.transitionDelay = '';
  }, n * 24 + 400);
}

function askNewGame() {
  if (busy) return;
  const inProgress = st.moves > 0 && !st.done && !(isPeaks() && P.isStuck(st));
  $('newWarn').hidden = !inProgress || isPeaks(); // pieken tellen niet als verloren: je stof blijft
  $('modeKSub').textContent = T.modeKSub(settings.draw);
  const ds = M.dailyStatus(meta, M.dayKey());
  $('modeDSub').textContent = ds.wonToday
    ? T.dailyDone(ds.streak)
    : ds.streak
      ? T.dailyStreak(ds.streak, M.klondikeDust(1) + M.dailyBonus(ds.streak + 1))
      : T.dailyNew(M.klondikeDust(1) + M.dailyBonus(1));
  $('btnModeD').classList.toggle('done', ds.wonToday);
  $('btnModeK').classList.toggle('cur', settings.mode === 'klondike');
  $('btnModeP').classList.toggle('cur', settings.mode === 'peaks');
  $('btnModeF').classList.toggle('cur', settings.mode === 'freecell');
  $('dlgNew').hidden = false;
}

function maybeTip() {
  const mode = modeKey(st);
  if (store_.get(TIP_KEY[mode])) return;
  $('tipText').textContent = mode === 'peaks' ? T.peaksTip : mode === 'freecell' ? T.freecellTip : T.tip;
  $('dlgTip').hidden = false;
  $('btnTip').onclick = () => {
    $('dlgTip').hidden = true;
    store_.set(TIP_KEY[mode], '1');
  };
}

// Opnieuw tekenen zonder animatie (na draaien van het scherm of een optie).
function relayout() {
  computeLayout();
  board.classList.add('noanim');
  render();
  void board.offsetWidth;
  board.classList.remove('noanim');
}

// ---------- invoer: tikken en slepen ----------
let drag = null;

board.addEventListener('pointerdown', (e) => {
  if (busy || drag) return;
  clearHint();
  const cardEl = e.target.closest('.card');
  if (!cardEl) {
    if (e.target.closest('.slot.stock')) drag = { stock: true };
    return;
  }
  const l = loc[cardEl.dataset.id];
  if (!l) return;
  if (l.ref.t === 'stock') {
    drag = { stock: true };
    return;
  }
  if (isPeaks()) {
    if (l.ref.t === 'peak') drag = { peak: l.ref.i, id: cardEl.dataset.id };
    return;
  }
  if (!RU().canPick(st, l.ref, l.index)) {
    shake([cardEl.dataset.id]);
    return;
  }
  const ids = RU().pile(st, l.ref).slice(l.index).map(R.cardId);
  drag = { ref: l.ref, index: l.index, ids, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, moved: false };
  try {
    board.setPointerCapture(e.pointerId);
  } catch {}
});

board.addEventListener('pointermove', (e) => {
  if (!drag || drag.stock || drag.peak !== undefined) return;
  drag.dx = e.clientX - drag.x0;
  drag.dy = e.clientY - drag.y0;
  if (!drag.moved) {
    if (Math.hypot(drag.dx, drag.dy) < 8) return;
    drag.moved = true;
    drag.ids.forEach((id, k) => {
      const el = els.get(id);
      el.classList.add('drag');
      el.style.zIndex = 5000 + k;
    });
  }
  for (const id of drag.ids) {
    const el = els.get(id);
    el.style.transform = `translate(${el._x + drag.dx}px, ${el._y + drag.dy}px)`;
  }
});

function endDrag(cancel) {
  const d = drag;
  drag = null;
  if (!d || (cancel && !d.moved)) return;
  if (d.stock) {
    doDraw();
    return;
  }
  if (d.peak !== undefined) {
    const ns = P.play(st, d.peak);
    if (ns) {
      sfx.up(ns.streak);
      commit(ns);
    } else shake([d.id]);
    return;
  }
  if (d.moved) {
    for (const id of d.ids) {
      const el = els.get(id);
      el.classList.remove('drag');
      el._pos = 'drag'; // dwingt een nieuwe plek bij render
    }
    const to = cancel ? null : dropTarget(d);
    if (!(to && tryMove(d.ref, d.index, to))) render();
    return;
  }
  const best = RU().findBestMove(st, d.ref, d.index);
  if (!(best && tryMove(d.ref, d.index, best))) shake(d.ids);
}

board.addEventListener('pointerup', () => endDrag(false));
board.addEventListener('pointercancel', () => endDrag(true));

// Waar laat je de kaart los? De geldige plek die het meest overlapt.
function dropTarget(d) {
  const first = els.get(d.ids[0]);
  const ax = first._x + d.dx, ay = first._y + d.dy;
  const overlap = (x, y, w, h) =>
    Math.max(0, Math.min(ax + L.cw, x + w) - Math.max(ax, x)) * Math.max(0, Math.min(ay + L.ch, y + h) - Math.max(ay, y));
  let best = null, bestA = 0;
  const consider = (to, x, y, w, h) => {
    const a = overlap(x, y, w, h);
    if (a > bestA && RU().canMove(st, d.ref, d.index, to)) {
      best = to;
      bestA = a;
    }
  };
  for (let i = 0; i < 4; i++) consider({ t: 'found', i }, colX(foundCol(i)), L.top, L.cw, L.ch);
  if (isFree()) for (let i = 0; i < 4; i++) consider({ t: 'cell', i }, colX(cellCol(i)), L.top, L.cw, L.ch);
  st.tableau.forEach((p, i) => {
    const pos = positions({ t: 'tab', i }, p);
    const bottom = (p.length ? pos[pos.length - 1].y : L.tabTop) + L.ch;
    consider({ t: 'tab', i }, colX(i), L.tabTop, L.cw, bottom - L.tabTop);
  });
  return best;
}

// ---------- Sterrenreis: de levelkaart ----------
// Level 1 onderaan, het pad loopt omhoog. Alleen de levels in beeld worden getekend,
// zodat de kaart ook bij level 5000 vlot blijft.
const STEP = 104;
const mapMax = () => prog.cur + 20;
const mapTopPad = 90;
const nodeY = (n) => (mapMax() - n) * STEP + mapTopPad;
function nodeX(n, w) {
  return w / 2 + Math.sin(n * 0.85) * w * 0.27 + Math.sin(n * 0.31) * w * 0.06;
}
const MODE_ICON = { k1: '1', k3: '3', peaks: '▲', freecell: '❖' };
let mapRaf = 0;
function renderMap() {
  mapRaf = 0;
  const sc = $('mapScroll');
  const inner = $('mapInner');
  const w = inner.clientWidth;
  const max = mapMax();
  inner.style.height = nodeY(1) + STEP + 'px';
  const top = sc.scrollTop, bot = top + sc.clientHeight;
  const nHi = Math.min(max, Math.ceil(max - (top - mapTopPad) / STEP) + 2);
  const nLo = Math.max(1, Math.floor(max - (bot - mapTopPad) / STEP) - 2);
  let h = '';
  // pad
  const yTop = nodeY(nHi), yBot = nodeY(nLo);
  const pt = (n) => `${nodeX(n, w).toFixed(1)},${(nodeY(n) - yTop).toFixed(1)}`;
  const seg = (a, b) => {
    let d = `M${pt(a)}`;
    for (let n = a + 1; n <= b; n++) d += ` L${pt(n)}`;
    return d;
  };
  const doneTo = Math.min(nHi, prog.cur);
  h += `<svg class="path" style="top:${yTop}px;height:${yBot - yTop + 1}px">`;
  if (doneTo > nLo) h += `<path class="done" d="${seg(nLo, doneTo)}"/>`;
  if (nHi > Math.max(nLo, doneTo)) h += `<path class="todo" d="${seg(Math.max(nLo, doneTo), nHi)}"/>`;
  h += '</svg>';
  for (let n = nLo; n <= nHi; n++) {
    const wd = Lv.world(n);
    if (n === wd.first) {
      h += `<div class="world" style="top:${nodeY(n) + STEP / 2}px;--h:${wd.hue}">${T.worldName(wd.index, wd[LANG], wd.round)}</div>`;
    }
    const open = Lv.isOpen(prog, n);
    const cur = n === prog.cur;
    const stars = Lv.starsOf(prog, n);
    const cls = !open ? 'locked' : cur ? 'cur' : 'done';
    h +=
      `<button class="node ${cls}" data-n="${n}" style="left:${nodeX(n, w).toFixed(1)}px;top:${nodeY(n)}px;--h:${wd.hue}">` +
      `${n}${open ? `<span class="md">${MODE_ICON[Lv.modeOf(n)]}</span>` : ''}` +
      (open && !cur ? `<span class="st">${starRow(stars, false)}</span>` : '') +
      (cur ? '<span class="pawn">✦</span>' : '') +
      '</button>';
  }
  inner.innerHTML = h;
  $('mapStars').textContent = Lv.totalStars(prog);
  $('mapDustN').textContent = meta.dust;
  $('btnPlayLevel').textContent = T.playLevel(prog.cur);
  const resumable = st && !st.done && st.moves > 0 && !(isPeaks() && P.isStuck(st));
  $('btnResume').hidden = !resumable;
}
function scheduleMap() {
  if (!mapRaf) mapRaf = requestAnimationFrame(renderMap);
}
function openMap(focus = prog.cur) {
  clearHint();
  ['dlgWin', 'dlgStuck', 'dlgNew'].forEach((d) => ($(d).hidden = true));
  $('map').hidden = false;
  $('app').style.visibility = 'hidden';
  const sc = $('mapScroll');
  $('mapInner').style.height = nodeY(1) + STEP + 'px'; // eerst de hoogte, dan kan er gescrold worden
  sc.scrollTop = nodeY(focus) - sc.clientHeight * 0.55;
  renderMap();
}
function closeMap() {
  $('map').hidden = true;
  $('app').style.visibility = '';
}
const mapOpen = () => !$('map').hidden;
$('mapScroll').addEventListener('scroll', scheduleMap, { passive: true });
$('mapInner').addEventListener('click', (e) => {
  const b = e.target.closest('.node');
  if (!b) return;
  const n = Number(b.dataset.n);
  if (!Lv.isOpen(prog, n)) {
    sfx.bad();
    toast(T.levelLocked);
    return;
  }
  openLevel(n);
});

// Levelvenster: spelvorm, sterren, spelen of verder spelen.
let lvN = 0;
function openLevel(n) {
  lvN = n;
  const wd = Lv.world(n);
  $('lvTitle').textContent = T.levelN(n);
  $('lvWorld').textContent = T.worldName(wd.index, wd[LANG], wd.round);
  $('lvMode').textContent = T.modeNames[Lv.modeOf(n)];
  $('lvStars').innerHTML = starRow(Lv.starsOf(prog, n), false);
  const going = st && st.level === n && !st.done && st.moves > 0 && !(isPeaks() && P.isStuck(st));
  $('btnLvPlay').textContent = going ? T.resume : T.play;
  $('btnLvRestart').hidden = !going;
  $('dlgLevel').hidden = false;
}
$('btnLvPlay').onclick = () => {
  $('dlgLevel').hidden = true;
  if (st && st.level === lvN && !st.done && st.moves > 0 && !(isPeaks() && P.isStuck(st))) {
    closeMap();
    relayout();
  } else startLevel(lvN);
};
$('btnLvRestart').onclick = () => startLevel(lvN);
$('btnLvCancel').onclick = () => ($('dlgLevel').hidden = true);
$('btnPlayLevel').onclick = () => openLevel(prog.cur);
$('btnResume').onclick = () => {
  closeMap();
  relayout();
};
$('btnFree').onclick = () => askNewGame();
$('mapDust').onclick = () => openStars();
$('btnMapSet').onclick = () => openSettings();

// ---------- sterrenscherm ----------
function renderStars(newStar = -1) {
  $('starsDust').textContent = meta.dust;
  const c = M.current(meta);
  const svg = $('constel');
  const show = c || M.CONSTELLATIONS[M.CONSTELLATIONS.length - 1];
  const lit = c ? M.litCount(meta, c) : show.stars.length;
  const isLit = (k) => k < lit;
  let h = '';
  for (const [a, b] of show.lines) {
    const [x1, y1] = show.stars[a], [x2, y2] = show.stars[b];
    h += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="${isLit(a) && isLit(b) ? 'lit' : ''}"/>`;
  }
  show.stars.forEach(([x, y], k) => {
    h += `<circle cx="${x}" cy="${y}" r="${isLit(k) ? 3.4 : 2.2}" class="${isLit(k) ? 'lit' : ''}${k === newStar ? ' new' : ''}"/>`;
  });
  svg.innerHTML = h;
  $('cName').textContent = c ? c.name[LANG] : T.allDone;
  $('cCount').textContent = c ? T.starsOf(lit, c.stars.length) : '';
  const btn = $('btnLight');
  btn.hidden = !c;
  btn.textContent = T.lightStar(M.STAR_COST);
  btn.disabled = !c || meta.dust < M.STAR_COST;
  $('cNeed').textContent = c && meta.dust < M.STAR_COST ? T.needDust(M.STAR_COST - meta.dust) : '';
  // kaartruggen
  const open = M.unlocked(meta);
  $('backs').innerHTML = M.BACKS.map((b) => {
    const name = b === 'classic' ? T.classicBack : M.CONSTELLATIONS.find((x) => x.id === b).name[LANG];
    return `<button class="backchip${meta.back === b ? ' on' : ''}" data-back="${b}" ${open.includes(b) ? '' : 'disabled'}>` +
      `<div class="back bk-${b}"></div><span>${open.includes(b) ? name : '?'}</span></button>`;
  }).join('');
}
$('backs').addEventListener('click', (e) => {
  const b = e.target.closest('.backchip');
  if (!b || b.disabled) return;
  meta = M.chooseBack(meta, b.dataset.back);
  saveMeta();
  applyBack();
  renderStars();
});
$('btnLight').onclick = () => {
  const c = M.current(meta);
  const r = M.lightStar(meta);
  if (!r) return;
  meta = r.meta;
  sfx.star();
  if (r.done) {
    meta = M.chooseBack(meta, r.done.id);
    applyBack();
    toast(T.backDone(r.done.name[LANG]), 4500);
  }
  saveMeta();
  renderStars(r.done ? -1 : M.litCount(meta, c) - 1);
  updateBar();
  if (mapOpen()) renderMap();
};
function openStars() {
  if (busy) return;
  renderStars();
  $('dlgStars').hidden = false;
}

// ---------- spelregels en statistieken ----------
function openRules() {
  const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  $('rulesBody').innerHTML = T.rulesText.map(([h, p]) => `<h3>${esc(h)}</h3><p>${esc(p)}</p>`).join('');
  $('dlgRules').hidden = false;
}
function openStats() {
  const head = `<tr><th></th>${T.statCols.map((c) => `<th>${c}</th>`).join('')}</tr>`;
  const rows = ['k', 'p', 'f'].map((k) => {
    const s = stats[k];
    const pct = s.played ? Math.round((s.won / s.played) * 100) + '%' : '–';
    return `<tr><td>${T.statRows[k]}</td><td>${s.played}</td><td>${s.won}</td><td>${pct}</td><td>${s.best || '–'}</td><td>${s.streak} (${s.bestStreak})</td></tr>`;
  });
  $('statsTable').innerHTML = head + rows.join('');
  $('statLevel').textContent = T.statLevel(Math.max(1, prog.cur), Lv.totalStars(prog));
  $('statDaily').textContent = T.statDaily((meta.daily && meta.daily.best) || 0);
  $('statDust').textContent = T.statDust(meta.earned || 0);
  $('dlgStats').hidden = false;
}
$('btnRules').onclick = openRules;
$('btnStats').onclick = openStats;
$('btnRulesDone').onclick = () => ($('dlgRules').hidden = true);
$('btnStatsDone').onclick = () => ($('dlgStats').hidden = true);

// ---------- optievenster ----------
function syncSettingsUI() {
  document.querySelectorAll('#dlgSet input[data-key]').forEach((el) => (el.checked = !!settings[el.dataset.key]));
  document.querySelectorAll('#dlgSet .seg').forEach((seg) => {
    seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', String(settings[seg.dataset.key]) === b.dataset.v));
  });
  $('drawNote').hidden = isPeaks() || isFree() || !!st.level || settings.draw === st.drawCount;
  syncInstall();
}
function openSettings() {
  if (busy) return;
  syncSettingsUI();
  $('dlgSet').hidden = false;
}

// ---------- installeren en offline ----------
let installPrompt = null;
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  syncInstall();
});
addEventListener('appinstalled', () => {
  installPrompt = null;
  syncInstall();
});
function syncInstall() {
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  $('btnInstall').hidden = standalone || !installPrompt;
  $('installSub').textContent = standalone ? T.installDone : installPrompt ? T.installSub : ios ? T.installIOS : T.installOther;
}
$('btnInstall').onclick = async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  try {
    await installPrompt.userChoice;
  } catch {}
  installPrompt = null;
  syncInstall();
};
if ('serviceWorker' in navigator && (!IS_DEV || new URLSearchParams(location.search).has('sw'))) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
document.querySelectorAll('#dlgSet input[data-key]').forEach((el) => {
  el.addEventListener('change', () => {
    settings[el.dataset.key] = el.checked;
    saveSettings();
    applySettings();
    relayout();
    if (mapOpen()) renderMap();
  });
});
document.querySelectorAll('#dlgSet .seg button').forEach((b) => {
  b.addEventListener('click', () => {
    const key = b.parentElement.dataset.key;
    if (key === 'draw') settings.draw = Number(b.dataset.v);
    if (key === 'lang') {
      if (settings.lang === b.dataset.v) return;
      settings.lang = b.dataset.v;
      saveSettings();
      const u = new URL(location.href);
      u.searchParams.delete('lang');
      location.replace(u);
      return;
    }
    saveSettings();
    syncSettingsUI();
  });
});

// ---------- knoppen ----------
$('btnUndo').onclick = undo;
$('btnNew').onclick = () => openMap(st.level || prog.cur);
$('btnFinish').onclick = finish;
$('btnHint').onclick = showHint;
$('dustChip').onclick = openStars;
$('btnSet').onclick = openSettings;
$('btnSetDone').onclick = () => {
  $('dlgSet').hidden = true;
  // Nog niets gespeeld? Dan geldt een andere keuze voor omdraaien meteen (bij vrij spelen).
  if (!mapOpen() && !st.level && !st.daily && !isPeaks() && !isFree() && settings.draw !== st.drawCount && st.moves === 0 && !st.done) newGame('klondike');
};
$('btnModeK').onclick = () => newGame('klondike');
$('btnModeD').onclick = () => newGame('daily');
$('btnModeP').onclick = () => newGame('peaks');
$('btnModeF').onclick = () => newGame('freecell');
$('btnNewCancel').onclick = () => ($('dlgNew').hidden = true);
$('btnAgain').onclick = () => newGame();
$('btnNext').onclick = () => startLevel(st.level + 1);
$('btnToMap').onclick = () => openMap(st.level || prog.cur);
$('btnToStars').onclick = () => {
  $('dlgWin').hidden = true;
  openStars();
};
$('btnStarsDone').onclick = () => {
  $('dlgStars').hidden = true;
  if (st.done && !mapOpen()) showWin();
};
$('btnStuckUndo').onclick = undo;
$('btnStuckNew').onclick = () => newGame('peaks');
$('btnStuckRetry').onclick = () => startLevel(st.level);
document.addEventListener('pointerdown', Sound.unlock, true);
addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'z') undo();
});

let resizeT;
addEventListener('resize', () => {
  clearTimeout(resizeT);
  resizeT = setTimeout(() => {
    drawSky();
    relayout();
    if (mapOpen()) renderMap();
  }, 80);
});

// ---------- start ----------
// Zonder lopende pot begin je op de levelkaart.
applySettings();
applyBack();
drawSky();
makeCards();
const q = new URLSearchParams(location.search);
const hadGame = restore();
if (IS_DEV && q.get('seed')) {
  const m = q.get('mode');
  newGame(m === 'peaks' || m === 'freecell' ? m : 'klondike', Number(q.get('seed')));
} else if (IS_DEV && q.get('level')) {
  startLevel(Number(q.get('level')));
} else if (hadGame) {
  relayout();
  if (st.done || st.moves === 0) openMap(st.level || prog.cur);
  else if (isPeaks() && P.isStuck(st)) showStuck();
  else maybeTip();
} else {
  st = Lv.dealLevel(prog.cur); // tafel klaarzetten achter de kaart
  computeLayout();
  render();
  openMap();
}

if (IS_DEV) {
  window.__game = {
    get st() { return st; },
    set st(v) { st = v; history = []; relayout(); },
    get meta() { return meta; },
    get prog() { return prog; },
    set prog(v) { prog = v; saveProg(); if (mapOpen()) openMap(); },
    get stats() { return stats; },
    settings,
    R,
    P,
    F,
    Lv,
    M,
    render,
    newGame,
    startLevel,
    openMap,
    addDust(n) {
      meta = M.addDust(meta, n);
      saveMeta();
      updateBar();
    },
    // Speelt de huidige pot uit met de oplosser (om winst te testen).
    async solve(ms = 90) {
      const path = isPeaks() ? P.solve(st) : isFree() ? F.solve(st) : null;
      if (!path) return false;
      for (const step of path) {
        commit((isPeaks() ? P : F).applyStep(st, step));
        await sleep(ms);
      }
      return true;
    },
    // Bijna gewonnen klassieke pot om afmaken en de winst-animatie te testen (houdt het levelnummer).
    nearWin() {
      const keep = { level: st.level, levelMode: st.levelMode, usedHint: st.usedHint, usedUndo: st.usedUndo };
      const s = R.newDeal(1, settings.draw);
      const all = [...s.tableau.flat(), ...s.stock];
      s.tableau = [[], [], [], [], [], [], []];
      s.found = R.SUITS.map((suit) => all.filter((c) => c.s === suit && c.r <= 10).sort((a, b) => a.r - b.r).map((c) => ({ ...c, up: true })));
      const rest = all.filter((c) => c.r > 10);
      let i = 0;
      for (const r of [13, 12, 11]) for (const c of rest.filter((c) => c.r === r)) s.tableau[i++ % 7].push({ ...c, up: true });
      s.stock = [];
      s.tableau = s.tableau.map((p) => {
        const keepRun = [p[0]];
        for (const c of p.slice(1)) {
          const top = keepRun[keepRun.length - 1];
          if (top.r === c.r + 1 && R.isRed(top.s) !== R.isRed(c.s)) keepRun.push(c);
          else s.stock.push({ ...c, up: false });
        }
        return keepRun;
      });
      st = Object.assign(s, keep.level ? keep : {});
      history = [];
      store();
      relayout();
    },
  };
}

// Schermmodus voor de beelden op de site (alleen localhost): ?shot=klondike|peaks|stars|daily|map|freecell
if (IS_DEV && q.get('shot')) {
  const shot = q.get('shot');
  for (const k of Object.values(TIP_KEY)) store_.set(k, '1');
  ['dlgTip', 'dlgWin', 'dlgStuck', 'toast'].forEach((id) => ($(id).hidden = true));
  closeMap();
  if (shot === 'peaks') {
    st = P.newPeaks(WINNABLE_PEAKS[3]);
    for (const step of P.solve(st).slice(0, 15)) st = P.applyStep(st, step);
  } else if (shot === 'freecell') {
    st = F.newFreecell(WINNABLE_FREECELL[5]);
    for (const step of F.solve(st).slice(0, 6)) st = F.applyStep(st, step);
  } else {
    st = R.newDeal(WINNABLE[1][7], 1);
    for (let k = 0; k < 22; k++) {
      const h = R.findHint(st);
      if (!h) break;
      st = R.applyStep(st, h);
    }
  }
  if (shot === 'stars' || shot === 'daily' || shot === 'map') {
    meta = M.addDust(M.newMeta(), 380);
    for (let k = 0; k < 8; k++) meta = M.lightStar(meta).meta;
    meta = M.chooseBack(meta, 'lyra');
    applyBack();
  }
  history = [];
  relayout();
  if (shot === 'stars') {
    renderStars();
    $('dlgStars').hidden = false;
  }
  if (shot === 'daily') askNewGame();
  if (shot === 'map') {
    let pr = Lv.newProgress();
    for (let n = 1; n <= 23; n++) pr = Lv.complete(pr, n, [3, 3, 2, 3, 1, 3, 2][n % 7]).pr;
    prog = pr;
    openMap();
  }
}
