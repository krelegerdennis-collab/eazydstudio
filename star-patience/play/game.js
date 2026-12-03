// Star Patience: tafel, kaarten, slepen en tikken, tip, ongedaan maken, afmaken, winst, opties, bewaren.
// Drie spelvormen op dezelfde tafel: Klassiek (rules.js), Sterrenpieken (peaks.js) en FreeCell (freecell.js).
// Sterrenreis (levels.js): eindeloos veel levels op een kaart. Sterrenstof en sterrenbeelden: meta.js.
import * as R from './rules.js?v=3';
import * as P from './peaks.js?v=2';
import * as F from './freecell.js?v=1';
import * as Lv from './levels.js?v=2';
import * as X from './extras.js?v=2';
import { initCanasta, openCanasta, openCanastaLevel, levelInProgress, _cn } from './canasta-ui.js?v=9';
import * as CN from './canasta.js?v=2';
import * as M from './meta.js?v=3';
import * as Sound from './sound.js?v=2';
import { T, LANG, SETTINGS_KEY } from './lang.js?v=9';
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
let prog = Lv.loadProgress(store_.get(LEVEL_KEY)); // Patience-reis
const CLEVEL_KEY = 'starpatience.clevels.v1';
let cprog = Lv.loadProgress(store_.get(CLEVEL_KEY)); // Canasta-reis (hoofdkaart)
// Twee reizen op dezelfde kaart; Canasta is de hoofdreis.
const isCJ = () => settings.journey !== 'patience';
const JP = () => (isCJ() ? cprog : prog);
// Voor stickers en mijlpalen telt de verste reis.
const bestProg = () => (cprog.cur > prog.cur ? cprog : prog);
const els = new Map();
const slots = {};
const isPeaks = () => st && st.mode === 'peaks';
const isFree = () => st && st.mode === 'freecell';
const RU = () => (isFree() ? F : R); // Klassiek en FreeCell hebben dezelfde soort functies
const kindOf = (s) => (s.mode === 'peaks' ? 'p' : s.mode === 'freecell' ? 'f' : 'k');
const modeKey = (s) => (s.mode === 'peaks' ? 'peaks' : s.mode === 'freecell' ? 'freecell' : 'klondike');

// ---------- statistieken ----------
const newStat = () => ({ played: 0, won: 0, best: 0, streak: 0, bestStreak: 0 });
let stats = { k: newStat(), p: newStat(), f: newStat(), c: newStat() };
function loadStats(raw) {
  const s = { k: newStat(), p: newStat(), f: newStat(), c: newStat() };
  if (!raw) return s;
  for (const k of ['k', 'p', 'f', 'c']) if (raw[k]) Object.assign(s[k], raw[k]);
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
const DEFAULTS = { journey: 'canasta', draw: 1, winnable: true, big: false, four: false, lefty: false, sound: true, lang: 'nl', mode: 'klondike', theme: 'night', seasons: true, dim: false, auto: false, pause: true, name: '' };
let settings = { ...DEFAULTS, ...(store_.get(SETTINGS_KEY) || {}) };
settings.lang = LANG;
const saveSettings = () => store_.set(SETTINGS_KEY, settings);
function applySettings() {
  document.body.classList.toggle('big', !!settings.big);
  document.body.classList.toggle('four', !!settings.four);
  document.body.classList.toggle('dim', !!settings.dim);
  document.body.classList.toggle('lefty', !!settings.lefty);
  document.documentElement.lang = LANG;
  Sound.setOn(settings.sound);
  renderSeason();
}

// Seizoenssfeer: vallende vlokjes, bloesem of blaadjes (uit te zetten in Opties).
const SEASON_GLYPH = { winter: '❄', spring: '🌸', easter: '🌼', autumn: '🍂', summer: '✨', kingsday: '🧡' };
function renderSeason() {
  const el = $('season');
  const sz = X.season();
  document.body.classList.toggle('kingsday', settings.seasons && sz === 'kingsday');
  const g = settings.seasons ? SEASON_GLYPH[sz] : null;
  if (!g) {
    el.innerHTML = '';
    return;
  }
  const rand = R.rng(7);
  let h = '';
  for (let k = 0; k < 14; k++) {
    const dur = 9 + rand() * 10;
    h += `<span style="left:${(rand() * 100).toFixed(1)}%;font-size:${(10 + rand() * 12).toFixed(0)}px;animation-duration:${dur.toFixed(1)}s;animation-delay:-${(rand() * dur).toFixed(1)}s;--dx:${(rand() * 120 - 60).toFixed(0)}px;--rot:${(rand() * 720 - 360).toFixed(0)}deg">${g}</span>`;
  }
  el.innerHTML = h;
}
const sfx = Sound.sfx;
// Kaartruggen: kleuren als CSS-variabelen op body. Mijlpaal-ruggen komen uit de levelvoortgang.
const allBacks = () => [...M.BACKS, ...X.MILESTONES.map((x) => x.back)];
const openBacks = () => [...M.unlocked(meta), ...X.milestoneBacks(bestProg())];
const backStyle = (b) => Object.entries(M.backVars(b)).map(([k, v]) => `${k}:${v}`).join(';');
function applyBack() {
  M.BACKS.forEach((b) => document.body.classList.remove('bk-' + b));
  for (const [k, v] of Object.entries(M.backVars(meta.back))) document.body.style.setProperty(k, v);
}
const saveMeta = () => store_.set(META_KEY, meta);
const saveProg = () => store_.set(LEVEL_KEY, prog);
const saveCProg = () => store_.set(CLEVEL_KEY, cprog);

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
  const TH = {
    night: ['#0b1230', '#101a4a', 'rgba(63,224,255,0.10)', 'rgba(255,154,60,0.08)', 'rgba(150,90,255,0.08)'],
    dawn: ['#2a1b4a', '#6a3a5a', 'rgba(255,170,120,0.22)', 'rgba(255,120,150,0.16)', 'rgba(255,220,150,0.14)'],
    ocean: ['#062a3a', '#0a4a5a', 'rgba(60,220,255,0.16)', 'rgba(40,140,200,0.14)', 'rgba(120,255,220,0.10)'],
    garden: ['#0d2a1a', '#1a3a22', 'rgba(140,255,160,0.12)', 'rgba(255,220,120,0.10)', 'rgba(200,255,160,0.08)'],
  }[settings.theme] || null;
  const th = TH || ['#0b1230', '#101a4a', 'rgba(63,224,255,0.10)', 'rgba(255,154,60,0.08)', 'rgba(150,90,255,0.08)'];
  const bg = g.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, th[0]);
  bg.addColorStop(1, th[1]);
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  const neb = (x, y, r, col) => {
    const n = g.createRadialGradient(x, y, 0, x, y, r);
    n.addColorStop(0, col);
    n.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = n;
    g.fillRect(0, 0, w, h);
  };
  neb(w * 0.15, h * 0.2, Math.max(w, h) * 0.5, th[2]);
  neb(w * 0.85, h * 0.75, Math.max(w, h) * 0.55, th[3]);
  neb(w * 0.6, h * 0.1, Math.max(w, h) * 0.35, th[4]);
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
function commit(ns, auto = false) {
  clearHint();
  history.push(JSON.stringify(st));
  if (!st.counted) {
    ns.counted = true;
    stats[kindOf(ns)].played++;
  }
  const prevStreak = isPeaks() ? st.streak || 0 : 0;
  st = ns;
  store();
  render();
  trackPlay();
  if (isPeaks() && st.streak > prevStreak) {
    bestPeaksStreak = Math.max(bestPeaksStreak, st.streak);
    if (st.streak >= 5) goal({ streak: st.streak });
  }
  if (!auto) scheduleAuto();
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
  const used = st.usedHint, boost = st.usedBoost;
  st = JSON.parse(history.pop());
  // Terug, Tip en hulpjes tellen mee (sterren, doelen), ook als je ze daarna ongedaan maakt.
  st.usedUndo = true;
  if (used) st.usedHint = true;
  if (boost) st.usedBoost = true;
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
  if (!st.usedHint) {
    st.usedHint = true; // in een level: hoogstens 1 ster; bij vrij spelen telt het voor het dagdoel "zonder Tip"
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
  // Doel-level niet gehaald: wel gewonnen, maar het level telt nog niet.
  const lvGoal = st.level ? X.goalOf(st.level) : null;
  if (st.level && !X.goalMet(lvGoal, st)) st.goalFailed = true;
  st.done = true;
  const sk = stats[kindOf(st)];
  sk.won++;
  sk.best = sk.best ? Math.min(sk.best, st.moves) : st.moves;
  sk.streak++;
  sk.bestStreak = Math.max(sk.bestStreak, sk.streak);
  let gain = 0;
  const milestonesBefore = X.milestoneBacks(bestProg());
  if (st.level && !st.goalFailed) {
    const r = Lv.complete(prog, st.level, Lv.starsFor(st));
    if (r.first) walkFrom = { cj: false, n: st.level };
    prog = r.pr;
    saveProg();
    gain = r.gain;
    st.levelStars = Lv.starsFor(st);
    st.worldDone = r.worldDone;
    meta = M.addDust(meta, gain);
    if (r.first && (X.hasChest(st.level) || X.isBoss(st.level))) {
      const c = X.openChest(meta, st.level);
      meta = c.meta;
      st.chest = c.chest;
    }
    saveMeta();
  } else if (st.level) {
    // doel niet gehaald: geen voortgang, geen stof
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
  // Sterrenregen: in het weekend dubbel sterrenstof.
  if (gain && X.isShower()) {
    meta = M.addDust(meta, gain);
    gain *= 2;
    saveMeta();
  }
  if (!st.goalFailed) {
    goal({ win: true, kind: kindOf(st), level: st.level, stars: st.levelStars, daily: !!st.daily, noHint: !st.usedHint && !st.hintSeen });
  }
  const fresh = X.milestoneBacks(bestProg()).filter((b) => !milestonesBefore.includes(b));
  if (fresh.length) {
    meta = { ...meta, back: fresh[fresh.length - 1] };
    saveMeta();
    applyBack();
    setTimeout(() => toast(T.milestone(M.MILESTONE_NAMES[fresh[fresh.length - 1]][LANG]), 4500), 2500);
  }
  stickers();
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
  const failed = !!st.goalFailed;
  $('winTitle').textContent = failed ? T.won : lvl ? T.levelWon(st.level) : T.won;
  $('winStars').hidden = !lvl || failed;
  $('winExtra').hidden = !(failed || st.chest);
  if (failed) $('winExtra').textContent = T.goalFailed;
  else if (st.chest) $('winExtra').textContent = (X.isBoss(st.level) ? T.bossGot : T.chestGot)(rewardText(st.chest));
  if (lvl) $('winStars').innerHTML = starRow(st.levelStars || 1, true);
  if (lvl && !failed) for (let k = 0; k < (st.levelStars || 1); k++) setTimeout(() => sfx.star(), 500 + k * 250);
  $('winWorld').hidden = !(lvl && st.worldDone);
  if (lvl && st.worldDone) {
    const w = Lv.world(st.level);
    $('winWorld').textContent = T.worldDone(w[LANG]);
  }
  $('winMoves').textContent = T.wonMoves(st.moves);
  $('winDust').textContent = '';
  if (st.gain) countUp($('winDust'), st.gain, T.dustGain);
  $('winDaily').textContent = st.dailyStreak ? T.dailyWon(st.dailyStreak) : '';
  $('winDaily').hidden = !st.dailyStreak;
  const sk = stats[kindOf(st)];
  $('winStats').textContent = lvl ? '' : T.stats(sk.won, sk.played);
  for (const id of ['btnToStars', 'btnAgain']) $(id).hidden = lvl;
  $('btnToMap').hidden = !lvl;
  $('btnNext').hidden = !lvl || failed;
  $('btnRetry').hidden = !failed;
  $('btnShare').hidden = !st.daily;
  $('dlgWin').hidden = false;
  updateBar(); // niet render(): dan vliegen de kaarten terug op tafel
}

// Getal dat rustig optelt (sterrenstof na een gewonnen pot).
function countUp(el, to, fmt, ms = 1000, delay = 400) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return void (el.textContent = fmt(to));
  el.textContent = fmt(0);
  setTimeout(() => {
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / ms);
      el.textContent = fmt(Math.round(to * (1 - (1 - k) ** 3)));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }, delay);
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
    const ns = P.play(st, d.peak, !!st.joker);
    if (ns && st.joker) ns.joker = false;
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
const mapMax = () => JP().cur + 20;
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
  const doneTo = Math.min(nHi, JP().cur);
  h += `<svg class="path" style="top:${yTop}px;height:${yBot - yTop + 1}px">`;
  if (doneTo > nLo) h += `<path class="done" d="${seg(nLo, doneTo)}"/>`;
  if (nHi > Math.max(nLo, doneTo)) h += `<path class="todo" d="${seg(Math.max(nLo, doneTo), nHi)}"/>`;
  h += '</svg>';
  for (let n = nLo; n <= nHi; n++) {
    const wd = Lv.world(n);
    if (n === wd.first) {
      h += `<div class="world" style="top:${nodeY(n) + STEP / 2}px;--h:${wd.hue}">${T.worldName(wd.index, wd[LANG], wd.round)}</div>`;
    }
    const open = Lv.isOpen(JP(), n);
    const cur = n === JP().cur;
    const stars = Lv.starsOf(JP(), n);
    const cls = (!open ? 'locked' : cur ? 'cur' : 'done') + (X.isBoss(n) ? ' boss' : '');
    const badge = X.isBoss(n) ? '👑' : X.hasChest(n) && !stars ? '🎁' : X.goalOf(n) ? '🎯' : '';
    h +=
      `<button class="node ${cls}" data-n="${n}" style="left:${nodeX(n, w).toFixed(1)}px;top:${nodeY(n)}px;--h:${wd.hue}">` +
      `${n}${open ? `<span class="md">${isCJ() ? '♣' : MODE_ICON[Lv.modeOf(n)]}</span>` : ''}${badge ? `<span class="bd">${badge}</span>` : ''}` +
      (open && !cur ? `<span class="st">${starRow(stars, false)}</span>` : '') +
      (cur ? '<span class="pawn">✦</span>' : '') +
      '</button>';
  }
  inner.innerHTML = h;
  $('mapStars').textContent = Lv.totalStars(JP());
  $('btnJourney').textContent = T.journey[isCJ() ? 'patience' : 'canasta'];
  $('mapGreet').textContent = T.greet[X.partOfDay()](settings.name.trim());
  $('mapDays').textContent = T.daysRow(playDays);
  $('mapDays').hidden = playDays < 2 || shotMode;
  const g = X.todayGoals(meta);
  $('btnGoals').textContent = T.goalsBtn(g.list.filter((x) => x.n >= x.target).length);
  $('btnGift').classList.toggle('ready', !X.rewardStatus(meta).claimed);
  $('mapShower').hidden = !X.isShower() || shotMode;
  $('mapDustN').textContent = meta.dust;
  $('btnPlayLevel').textContent = T.playLevel(JP().cur);
  const resumable = !isCJ() && st && !st.done && st.moves > 0 && !(isPeaks() && P.isStuck(st));
  $('btnResume').hidden = !resumable;
}
function scheduleMap() {
  if (!mapRaf) mapRaf = requestAnimationFrame(renderMap);
}
// Dagen op rij gespeeld (telt bij het openen van het spel).
const DAYS_KEY = 'starpatience.days.v1';
const playDays = (() => {
  const today = M.dayKey();
  const d = store_.get(DAYS_KEY) || {};
  const n = d.last === today ? d.n || 1 : d.last === M.prevDay(today) ? (d.n || 1) + 1 : 1;
  store_.set(DAYS_KEY, { last: today, n });
  return n;
})();

// Net een level gehaald? Dan loopt het sterretje op de kaart naar het volgende level.
let walkFrom = null; // { cj, n }
function walkStar(n) {
  const a = $('mapInner').querySelector(`.node[data-n="${n}"]`);
  const b = $('mapInner').querySelector(`.node[data-n="${n + 1}"]`);
  const pawn = b && b.querySelector('.pawn');
  if (!a || !pawn || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const ra = a.getBoundingClientRect(), rp = pawn.getBoundingClientRect();
  const x0 = ra.left + ra.width / 2, y0 = ra.top - 21;
  const dx = rp.left + rp.width / 2 - x0, dy = rp.top + rp.height / 2 - y0;
  pawn.style.opacity = '0';
  const w = document.createElement('div');
  w.className = 'walker';
  w.textContent = '✦';
  w.style.left = x0 + 'px';
  w.style.top = y0 + 'px';
  document.body.appendChild(w);
  const anim = w.animate(
    [
      { transform: 'translate(-50%, -50%) scale(1)' },
      { offset: 0.5, transform: `translate(calc(-50% + ${dx / 2}px), calc(-50% + ${dy / 2 - 60}px)) scale(1.6)` },
      { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(1)` },
    ],
    { duration: 1100, easing: 'ease-in-out' },
  );
  anim.onfinish = () => {
    w.remove();
    const p = $('mapInner').querySelector(`.node[data-n="${n + 1}"] .pawn`);
    if (p) {
      p.style.opacity = '';
      p.animate([{ transform: 'translateX(-50%) scale(1.8)' }, { transform: 'translateX(-50%) scale(1)' }], { duration: 400, easing: 'ease-out' });
    }
    sfx.star();
  };
}

function openMap(focus = JP().cur) {
  clearHint();
  ['dlgWin', 'dlgStuck', 'dlgNew'].forEach((d) => ($(d).hidden = true));
  $('map').hidden = false;
  $('app').style.visibility = 'hidden';
  const sc = $('mapScroll');
  $('mapInner').style.height = nodeY(1) + STEP + 'px'; // eerst de hoogte, dan kan er gescrold worden
  sc.scrollTop = nodeY(focus) - sc.clientHeight * 0.55;
  renderMap();
  if (walkFrom && walkFrom.cj === isCJ() && JP().cur === walkFrom.n + 1) setTimeout(walkStar, 450, walkFrom.n);
  walkFrom = null;
  if (!X.rewardStatus(meta).claimed && !shotMode) setTimeout(openReward, 400);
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
  if (!Lv.isOpen(JP(), n)) {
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
  if (isCJ()) {
    // Canasta-level: één ronde tegen de computer, met een doel
    $('lvMode').textContent = `${T.modeC} · ${T.cn.levelLabel}: ${T.cn.levels[CN.levelAi(n)]}`;
    $('lvStars').innerHTML = starRow(Lv.starsOf(cprog, n), false);
    const extra = [T.cn.goals[CN.levelGoal(n)]];
    if (X.isBoss(n)) extra.push(T.bossLevel);
    else if (X.hasChest(n) && !Lv.starsOf(cprog, n)) extra.push(T.chestLevel);
    $('lvExtra').innerHTML = extra.map((t) => `<span>${t}</span>`).join('');
    $('lvHow').textContent = T.cn.starsHow;
    const going = levelInProgress(n);
    $('btnLvPlay').textContent = going ? T.resume : T.play;
    $('btnLvRestart').hidden = !going;
    $('dlgLevel').hidden = false;
    return;
  }
  $('lvHow').textContent = T.starsHow;
  $('lvMode').textContent = T.modeNames[Lv.modeOf(n)];
  $('lvStars').innerHTML = starRow(Lv.starsOf(prog, n), false);
  const extra = [];
  if (X.goalOf(n)) extra.push(T.goalLevel[X.goalOf(n)]);
  if (X.isBoss(n)) extra.push(T.bossLevel);
  else if (X.hasChest(n) && !Lv.starsOf(prog, n)) extra.push(T.chestLevel);
  $('lvExtra').innerHTML = extra.map((t) => `<span>${t}</span>`).join('');
  const going = st && st.level === n && !st.done && st.moves > 0 && !(isPeaks() && P.isStuck(st));
  $('btnLvPlay').textContent = going ? T.resume : T.play;
  $('btnLvRestart').hidden = !going;
  $('dlgLevel').hidden = false;
}
$('btnLvPlay').onclick = () => {
  $('dlgLevel').hidden = true;
  if (isCJ()) return startCanastaLevel(lvN, false);
  if (st && st.level === lvN && !st.done && st.moves > 0 && !(isPeaks() && P.isStuck(st))) {
    closeMap();
    relayout();
  } else startLevel(lvN);
};
$('btnLvRestart').onclick = () => (isCJ() ? startCanastaLevel(lvN, true) : startLevel(lvN));
function startCanastaLevel(n, restart) {
  $('dlgLevel').hidden = true;
  $('map').hidden = true;
  openCanastaLevel(n, restart);
}
$('btnJourney').onclick = () => {
  settings.journey = isCJ() ? 'patience' : 'canasta';
  saveSettings();
  openMap();
};
$('btnLvCancel').onclick = () => ($('dlgLevel').hidden = true);
$('btnPlayLevel').onclick = () => openLevel(JP().cur);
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
  const open = openBacks();
  $('backs').innerHTML = allBacks().map((b) => {
    const name = b === 'classic' ? T.classicBack : M.MILESTONE_NAMES[b] ? M.MILESTONE_NAMES[b][LANG] : M.CONSTELLATIONS.find((x) => x.id === b).name[LANG];
    return `<button class="backchip${meta.back === b ? ' on' : ''}" data-back="${b}" ${open.includes(b) ? '' : 'disabled'}>` +
      `<div class="back" style="${backStyle(b)}"></div><span>${open.includes(b) ? name : '?'}</span></button>`;
  }).join('');
}
$('backs').addEventListener('click', (e) => {
  const b = e.target.closest('.backchip');
  if (!b || b.disabled) return;
  meta = M.chooseBack(meta, b.dataset.back, X.milestoneBacks(prog));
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
    stickers();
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
  const rows = ['k', 'p', 'f', 'c'].map((k) => {
    const s = stats[k];
    const pct = s.played ? Math.round((s.won / s.played) * 100) + '%' : '–';
    return `<tr><td>${T.statRows[k]}</td><td>${s.played}</td><td>${s.won}</td><td>${pct}</td><td>${s.best || '–'}</td><td>${s.streak} (${s.bestStreak})</td></tr>`;
  });
  $('statsTable').innerHTML = head + rows.join('');
  $('statLevel').textContent = `${T.journey.canasta}: ${T.statLevel(Math.max(1, cprog.cur), Lv.totalStars(cprog))} · ${T.journey.patience}: ${T.statLevel(Math.max(1, prog.cur), Lv.totalStars(prog))}`;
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
  $('inName').value = settings.name || '';
  document.querySelectorAll('.seg[data-key=theme] button').forEach((b) => (b.textContent = T.themes[b.dataset.v]));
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
  $('btnSetMap').hidden = mapOpen(); // vanaf de kaart hoeft dat niet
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
    if (key === 'theme') {
      settings.theme = b.dataset.v;
      saveSettings();
      drawSky();
      syncSettingsUI();
      return;
    }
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

$('inName').addEventListener('input', () => {
  settings.name = $('inName').value.slice(0, 24);
  saveSettings();
});

// ---------- dagelijks cadeau, dagdoelen, stickers ----------
const rewardText = (rw) =>
  [
    rw.dust && T.dustN(rw.dust),
    rw.boost && (rw.boost2 === rw.boost ? '2× ' : '') + T.boosterNames[rw.boost],
    rw.boost2 && rw.boost2 !== rw.boost && T.boosterNames[rw.boost2],
  ].filter(Boolean).join(' + ');
const REWARD_ICON = (rw) => (rw.boost ? BOOST_ICON[rw.boost] : '✦');
function openReward() {
  const s = X.rewardStatus(meta);
  if (s.claimed || busy || !$('dlgWin').hidden) return;
  $('rewardDays').innerHTML = X.REWARDS.map(
    (rw, i) => `<div class="day${i + 1 < s.day ? ' past' : ''}${i + 1 === s.day ? ' now' : ''}"><b>${REWARD_ICON(rw)}</b>${T.rewardDay(i + 1)}<br>${rw.dust ? rw.dust : T.boosterNames[rw.boost]}</div>`
  ).join('');
  $('dlgReward').hidden = false;
}
$('btnClaim').onclick = () => {
  const r = X.claimReward(meta);
  $('dlgReward').hidden = true;
  if (!r) return;
  meta = r.meta;
  saveMeta();
  sfx.star();
  popDust();
  toast(rewardText(r.reward), 3500);
  stickers();
  if (mapOpen()) renderMap();
  updateBar();
};
$('btnGift').onclick = () => (X.rewardStatus(meta).claimed ? toast(T.rewardSub) : openReward());

let bestPeaksStreak = 0;
function goal(ev) {
  const before = X.todayGoals(meta);
  const r = X.goalEvent(meta, ev);
  meta = r.meta;
  if (r.bonus) meta = { ...meta, goalDays: (meta.goalDays || 0) + 1 };
  saveMeta();
  for (const id of r.done) {
    const x = before.list.find((y) => y.id === id);
    setTimeout(() => toast(T.goalDone(T.goalText[id](x.target))), 1200);
  }
  if (r.bonus) setTimeout(() => toast(T.goalsBonus(X.GOALS_BONUS), 4500), 3000);
  if (r.done.length || r.bonus) {
    popDust();
    if (mapOpen()) renderMap();
  }
}
function openGoals() {
  const g = X.todayGoals(meta);
  $('goalsList').innerHTML = g.list
    .map((x) => {
      const done = x.n >= x.target;
      return `<div class="goal${done ? ' done' : ''}"><div class="gt"><span>${done ? '✓ ' : ''}${T.goalText[x.id](x.target)}</span><b>${x.n}/${x.target}</b></div><div class="bar"><i style="width:${(100 * x.n) / x.target}%"></i></div></div>`;
    })
    .join('');
  $('goalsBonus').textContent = g.bonus ? T.goalsBonus(X.GOALS_BONUS) : T.goalsBonusTodo(X.GOALS_BONUS);
  $('dlgGoals').hidden = false;
}
$('btnGoals').onclick = openGoals;
$('btnGoalsDone').onclick = () => ($('dlgGoals').hidden = true);

function stickers() {
  const r = X.checkStickers(meta, { stats, prog: bestProg(), totalStars: Lv.totalStars(prog) + Lv.totalStars(cprog), bestPeaksStreak });
  if (!r.fresh.length) return;
  meta = r.meta;
  saveMeta();
  r.fresh.forEach((s, k) => setTimeout(() => toast(T.stickerNew(s.icon + ' ' + T.stickerNames[s.id]), 3500), 1800 + k * 3600));
}
function openAlbum() {
  const ach = meta.ach || {};
  $('albumCount').textContent = T.albumCount(Object.keys(ach).length, X.STICKERS.length);
  $('albumGrid').innerHTML = X.STICKERS.map((s) => `<div class="sticker${ach[s.id] ? '' : ' locked'}"><b>${s.icon}</b>${T.stickerNames[s.id]}</div>`).join('');
  $('dlgAlbum').hidden = false;
}
$('btnAlbum').onclick = openAlbum;
$('btnAlbumDone').onclick = () => ($('dlgAlbum').hidden = true);

// ---------- pauze-herinnering na een uur spelen ----------
let playMs = 0, lastPlay = 0, pauseShown = false;
function trackPlay() {
  const now = Date.now();
  if (lastPlay && now - lastPlay < 120000) playMs += now - lastPlay;
  lastPlay = now;
  if (settings.pause && !pauseShown && playMs > 60 * 60000) {
    pauseShown = true;
    setTimeout(() => ($('dlgPause').hidden = false), 800);
  }
}
$('btnPauseOk').onclick = () => ($('dlgPause').hidden = true);

// ---------- vanzelf naar de eindstapels (optie) ----------
// Alleen veilige kaarten: azen en tweeën, of een kaart die geen enkele andere kaart meer nodig heeft.
let autoT;
function scheduleAuto() {
  clearTimeout(autoT);
  if (!settings.auto || isPeaks() || st.done) return;
  autoT = setTimeout(autoOne, 260);
}
function autoOne() {
  if (busy || !settings.auto || isPeaks() || st.done || drag) return;
  const safe = (c) => {
    if (c.r <= 2) return true;
    const red = R.isRed(c.s);
    return R.SUITS.every((s, i) => R.isRed(s) === red || st.found[i].length >= c.r - 1);
  };
  const froms = isFree() ? [...st.cells.map((_, i) => ({ t: 'cell', i })), ...st.tableau.map((_, i) => ({ t: 'tab', i }))] : [{ t: 'waste' }, ...st.tableau.map((_, i) => ({ t: 'tab', i }))];
  for (const from of froms) {
    const p = RU().pile(st, from);
    if (!p.length || !safe(p[p.length - 1])) continue;
    for (let i = 0; i < 4; i++) {
      const to = { t: 'found', i };
      if (!RU().canMove(st, from, p.length - 1, to)) continue;
      const ns = RU().move(st, from, p.length - 1, to);
      sfx.up(p[p.length - 1].r);
      commit(ns, true);
      if (!st.done) autoT = setTimeout(autoOne, 200);
      return;
    }
  }
}

// ---------- hulpjes ----------
const BOOST_ICON = { peek: '👁', magic: '🪄', joker: '🃏', keep: '🔗' };
function openBoost() {
  if (busy || st.done) return;
  const list = X.BOOST_FOR[modeKey(st)] || [];
  const have = X.boosters(meta);
  $('boostList').innerHTML = list.length
    ? list
        .map((id) => {
          const n = have[id];
          const can = n > 0 || meta.dust >= X.BOOST_COST;
          return `<div class="boost"><span class="bi">${BOOST_ICON[id]}</span><span class="bt"><b>${T.boosterNames[id]}</b><small>${T.boosterDesc[id]} ${n ? T.boostHave(n) : ''}</small></span>` +
            `<button class="btn hot" data-boost="${id}" ${can ? '' : 'disabled'}>${n ? T.boostUse : T.boostBuy(X.BOOST_COST)}</button></div>`;
        })
        .join('')
    : `<p>${T.boostNone}</p>`;
  $('dlgBoost').hidden = false;
}
$('boostList').addEventListener('click', (e) => {
  const b = e.target.closest('[data-boost]');
  if (!b) return;
  useBoost(b.dataset.boost);
});
function useBoost(id) {
  let ns = null;
  if (id === 'magic') {
    ns = X.magic(st);
    if (!ns) {
      toast(T.magicNone);
      return;
    }
  }
  const m2 = X.useBooster(meta, id);
  if (!m2) return;
  meta = m2;
  saveMeta();
  $('dlgBoost').hidden = true;
  st.usedBoost = true;
  sfx.star();
  if (id === 'peek') {
    const downs = [];
    if (isPeaks()) st.peaks.forEach((c) => c && !c.up && downs.push(c));
    else (st.tableau || []).forEach((p) => p.forEach((c) => !c.up && downs.push(c)));
    downs.forEach((c) => els.get(R.cardId(c)).classList.add('up'));
    setTimeout(render, 3000);
  } else if (id === 'magic') {
    ns.usedBoost = true;
    commit(ns);
  } else if (id === 'joker') {
    st.joker = true;
    toast(T.jokerOn);
  } else if (id === 'keep') {
    st.keepStreak = true;
    toast(T.keepOn);
  }
  store();
  updateBar();
}
$('btnBoost').onclick = openBoost;
$('btnBoostDone').onclick = () => ($('dlgBoost').hidden = true);

// ---------- de pot van de dag delen ----------
$('btnShare').onclick = async () => {
  const [y, m, d] = (st.daily || M.dayKey()).split('-').map(Number);
  const nice = new Date(y, m - 1, d).toLocaleDateString(LANG === 'en' ? 'en-GB' : 'nl-NL', { day: 'numeric', month: 'long' });
  const text = T.shareText(nice, st.moves);
  try {
    if (navigator.share) await navigator.share({ text });
    else {
      await navigator.clipboard.writeText(text);
      toast(T.copied);
    }
  } catch {}
};
$('btnRetry').onclick = () => startLevel(st.level);

// ---------- knoppen ----------
$('btnUndo').onclick = undo;
$('btnNew').onclick = () => openMap(st.level || prog.cur);
$('btnFinish').onclick = finish;
$('btnHint').onclick = showHint;
$('dustChip').onclick = openStars;
$('btnSet').onclick = openSettings;
$('btnSetMap').onclick = () => {
  $('dlgSet').hidden = true;
  openMap(st.level || prog.cur);
};
$('btnSetDone').onclick = () => {
  $('dlgSet').hidden = true;
  // Nog niets gespeeld? Dan geldt een andere keuze voor omdraaien meteen (bij vrij spelen).
  if (!mapOpen() && !st.level && !st.daily && !isPeaks() && !isFree() && settings.draw !== st.drawCount && st.moves === 0 && !st.done) newGame('klondike');
};
$('btnModeK').onclick = () => newGame('klondike');
$('btnModeD').onclick = () => newGame('daily');
$('btnModeP').onclick = () => newGame('peaks');
$('btnModeF').onclick = () => newGame('freecell');
$('btnModeC').onclick = () => {
  $('dlgNew').hidden = true;
  $('map').hidden = true;
  openCanasta();
};

// ---------- Canasta (eigen scherm, zie canasta-ui.js) ----------
initCanasta({
  T,
  LANG,
  sfx,
  store: store_,
  hideMain(on) {
    $('app').style.visibility = on ? 'hidden' : '';
    if (on) $('map').hidden = true;
  },
  onBack: () => openMap(),
  // Een Canasta-level is afgelopen: voortgang, sterrenstof, schatkist, doelen en stickers.
  onLevel(n, res) {
    const sc = stats.c;
    sc.played++;
    if (!res.met) {
      sc.streak = 0;
      store();
      return { gain: 0, extra: '' };
    }
    sc.won++;
    sc.streak++;
    sc.bestStreak = Math.max(sc.bestStreak, sc.streak);
    const before = X.milestoneBacks(bestProg());
    const r = Lv.complete(cprog, n, res.stars);
    if (r.first) walkFrom = { cj: true, n };
    cprog = r.pr;
    saveCProg();
    let gain = r.gain;
    let extra = '';
    if (r.first && (X.hasChest(n) || X.isBoss(n))) {
      const c = X.openChest(meta, n);
      meta = c.meta;
      extra = (X.isBoss(n) ? T.bossGot : T.chestGot)(rewardText(c.chest));
    }
    if (r.worldDone) extra += (extra ? ' · ' : '') + T.worldDone(Lv.world(n)[LANG]);
    if (gain && X.isShower()) gain *= 2;
    meta = M.addDust(meta, gain);
    const fresh = X.milestoneBacks(bestProg()).filter((b) => !before.includes(b));
    if (fresh.length) {
      meta = { ...meta, back: fresh[fresh.length - 1] };
      applyBack();
      setTimeout(() => toast(T.milestone(M.MILESTONE_NAMES[fresh[fresh.length - 1]][LANG]), 4500), 2500);
    }
    saveMeta();
    store();
    goal({ win: true, kind: 'c', level: n, stars: res.stars, noHint: false });
    stickers();
    popDust();
    return { gain, extra };
  },
  // Na elke ronde: sterrenstof voor canasta's (25 per stuk) en 100 voor een gewonnen spel.
  onRound({ canastas, won, over }) {
    let gain = canastas * 25 + (won ? 100 : 0);
    const sc = stats.c;
    if (over) {
      sc.played++;
      if (won) {
        sc.won++;
        sc.streak++;
        sc.bestStreak = Math.max(sc.bestStreak, sc.streak);
      } else sc.streak = 0;
    }
    if (gain && X.isShower()) gain *= 2;
    if (gain) meta = M.addDust(meta, gain);
    saveMeta();
    store();
    if (canastas) goal({ canasta: canastas });
    if (won) goal({ win: true, kind: 'c', noHint: false });
    stickers();
    popDust();
    return gain;
  },
});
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
const shotMode = IS_DEV && new URLSearchParams(location.search).has('shot');
// Zonder lopende pot begin je op de levelkaart.
applySettings();
applyBack();
drawSky();
makeCards();
stickers();
const q = new URLSearchParams(location.search);
const hadGame = restore();
if (IS_DEV && q.get('seed')) {
  const m = q.get('mode');
  newGame(m === 'peaks' || m === 'freecell' ? m : 'klondike', Number(q.get('seed')));
} else if (IS_DEV && q.get('level')) {
  startLevel(Number(q.get('level')));
} else if (hadGame) {
  relayout();
  // Canasta-reis is de hoofdkaart: dan begin je altijd op de kaart (een patience-pot blijft bewaard).
  if (isCJ() || st.done || st.moves === 0) openMap(isCJ() ? cprog.cur : st.level || prog.cur);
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
    get cprog() { return cprog; },
    set cprog(v) { cprog = v; saveCProg(); if (mapOpen()) openMap(); },
    set prog(v) { prog = v; saveProg(); if (mapOpen()) openMap(); },
    get stats() { return stats; },
    cn: _cn,
    X,
    useBoost,
    openGoals,
    openAlbum,
    openReward,
    set meta(v) { meta = v; saveMeta(); applyBack(); updateBar(); },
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
  // Beelden voor de site: geen datumgebonden dingen (seizoen, sterrenregen).
  settings.seasons = false;
  renderSeason();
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
  if (shot === 'stars' || shot === 'daily' || shot === 'map' || shot === 'cmap' || shot === 'canasta') {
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
  if (shot === 'map' || shot === 'cmap') {
    let pr = Lv.newProgress();
    for (let n = 1; n <= 23; n++) pr = Lv.complete(pr, n, [3, 3, 2, 3, 1, 3, 2][n % 7]).pr;
    settings.journey = shot === 'cmap' ? 'canasta' : 'patience';
    if (shot === 'cmap') cprog = pr;
    else prog = pr;
    openMap();
  }
  if (shot === 'canasta') {
    // Een Canasta-level halverwege: beide spelers hebben combinaties op tafel en jij bent aan de beurt.
    store_.set('starpatience.tip.canasta.v1', '1');
    let s = CN.newLevel(24);
    for (let k = 0; k < 400; k++) {
      const done = s.turn === 0 && s.phase === 'draw' && s.melds[0].length >= 3 && s.melds[1].length >= 2 && s.melds[0].some((m) => m.cards.length >= 5);
      if (done || s.phase === 'gameover') break;
      for (const x of CN.aiTurn(s, s.turn === 0 ? 'hard' : 'easy')) {
        const ns = x.t === 'draw' ? CN.drawStock(s) : x.t === 'pile' ? CN.takePile(s) : x.t === 'meld' ? CN.meld(s, x.ids) : x.t === 'add' ? CN.addTo(s, x.r, x.ids) : CN.discard(s, x.id);
        if (!ns) break;
        s = ns;
      }
    }
    s.started = true;
    store_.set('starpatience.canasta.level.v1', { st: s });
    openCanastaLevel(24, false);
  }
}
