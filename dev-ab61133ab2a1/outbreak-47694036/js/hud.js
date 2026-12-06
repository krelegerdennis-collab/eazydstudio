// HUD + menus for Tiny World Builder: Outbreak. Creates its own DOM inside a container element.
// Usage: createHud(el, { config, onPlay(name, roomCode|null), onSettings(changes, all), onFullscreen(), onLeave(), onUiSound(name) });
// onUiSound names: uiClick, uiHover, countdown, go.
// blok C: opts.settings (stored values for the settings panel), opts.onTutorialDone(); showGame({..., matchLength});
//   damageFrom(id, bearing) / damageIds() / damageAim(id, bearing); armTutorial(); tutorialSignal('moved'|'shot'); setQualityInfo(text).
// Loads css/hud.css itself (relative to this file). update() only touches the DOM when a value changed.

export const PEACE_LINES = [
  'We come in peace.',
  'We come in peace (probably).',
  "Don't worry. Just a tiny infection.",
  'This will only hurt a little.',
  'Welcome to the team!',
  'We mean no harm. Mostly.',
  "Take me to your leader. Oh wait, that's you.",
  'Peace and love. And colour.',
  "It's not a bug, it's a feature.",
  'No hard feelings. Maybe a few.',
  'Take a deep breath. Now hold it forever.',
];

// blok C: the HUD shows these until main passes the stored ones (opts.settings / showSettings); main owns storage.
export const DEFAULT_SETTINGS = { sensitivity: 1, invertY: false, volume: 0.8, muted: false, renderScale: 1, shadows: false, fpsCap: 0, quality: 'auto' };
// blok C: first-match tutorial (non-blocking card). [title, text, advance-on signal or null, auto-advance s]
const TUTORIAL = [
  ['Lopen en richten', 'Klik in het beeld. WASD = lopen, muis = richten, Spatie = springen.', 'moved', 12],
  ['Schieten', 'Linkermuisknop = schieten. Elk ras heeft zijn eigen wapen.', 'shot', 12],
  ['Cocon en klonen', 'Schiet een vijand neer: hij wordt een cocon en na 5 s een kloon van jouw ras. We come in peace (probably).', null, 9],
  ['Redden', 'Teamgenoot in een cocon (! op de radar)? Schiet op de cocon en hij staat weer op.', null, 9],
];
// UX fase 1 (6 Dec): one line per race weapon, for the race card, the lobby overview and the conversion card.
export const RACE_INFO = [
  'Boogschot met een sporenwolk. De boog wordt voor je berekend: zet het vizier gewoon op je doel.',
  'E\u00e9n zwaar, snel schot. Lang herladen: richt goed.',
  'Salvo van 3 vuurballen. Sterk op korte afstand.',
  'Hagel van 6 korrels. Dodelijk dichtbij, zwak van ver.',
  'Snelvuur. Houd de knop ingedrukt en blijf bewegen.',
];
// UX fase 1: one-time hints the first time you come near something ([title, text]); main decides when.
export const HINTS = {
  pickup: ['Power-up', 'Loop erover: schild (minder schade), snelvuur of +HP. Komt na 25 s terug.'],
  pad: ['Springkussen', 'Stap erop en je vliegt ver weg. Handig om te vluchten of de toren te halen.'],
  beacon: ['De toren', 'Sta met je ras bij de toren om hem te veroveren. Wie hem heeft, doet +10% schade.'],
  base: ['Jouw basis', 'Hier start je ras. De muurtjes en de basis gaan niet stuk: goede dekking.'],
  rescue: ['Redden', 'Een teamgenoot in een cocon (! op de radar)? Schiet op de cocon en hij staat weer op.'],
};
const ROOM_WORDS = ['ZORP', 'BLIP', 'GLOB', 'FLUX', 'NOVA', 'WOBL', 'SPLO', 'TINY', 'BOOP', 'GRUB', 'ZAPP', 'MOCH'];
const store = {
  get(k, d) { try { const v = localStorage.getItem('twb.' + k); return v == null ? d : v; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('twb.' + k, v); } catch (e) { /* private mode */ } },
};
const cleanCode = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 12);
const makeCode = () => ROOM_WORDS[Math.floor(Math.random() * ROOM_WORDS.length)] + '-' + (10 + Math.floor(Math.random() * 90));
const KEYS = [['Muis', 'rondkijken / richten'], ['WASD', 'lopen'], ['LMB', 'schieten'], ['Spatie', 'springen'], ['Shift', 'dash'], ['Esc', 'muis vrij'], ['F3', 'ping / fps'], ['Gamepad', 'linkerstick lopen, rechterstick kijken, RT schieten, A springen, B dash']];
const RADAR_MAX = 25, RADAR_ENEMIES = 6, RADAR_HALF = Math.PI / 2;
const FEED_MAX = 5, FEED_LIFE = 5000;

function el(tag, cls, text, parent) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  if (parent) parent.appendChild(e);
  return e;
}
const fmtTime = (s) => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

export function createHud(container, opts = {}) {
  const config = opts.config;
  const colors = config.teamColors, names = config.teamNames, nTeams = colors.length;
  const cb = (k, ...a) => { try { opts[k] && opts[k](...a); } catch (e) { console.error('[hud]', k, e); } };

  // css
  if (!document.querySelector('link[data-twb-hud]')) {
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = new URL('../css/hud.css', import.meta.url).href; l.dataset.twbHud = '1';
    document.head.appendChild(l);
  }

  const root = el('div', 'twb-hud', null, container);
  let settings = { ...DEFAULT_SETTINGS, ...(opts.settings || {}) };
  let matchLength = config.match.length;   // blok C: replaced by the server value (welcome.cfg.matchLength) in showGame
  let overlayBack = null; // where settings returns to
  const screens = {};

  const nameOfStatic = new Map(); // id -> name, from roster
  const teamOf = new Map(); // id -> team, from snapshots
  let myTeam = 0, lastSnap = null;

  // ================= start =================
  const sStart = screens.start = el('div', 'hud-screen hidden', null, root);
  el('h1', 'hud-title huge', 'OUTBREAK', sStart);
  el('div', 'hud-kicker', 'Tiny World Builder', sStart);
  const sub = el('div', 'hud-sub', null, sStart);
  sub.append('We come in peace ', el('i', '', '(probably)'));
  const nameIn = el('input', 'hud-input', null, sStart);
  nameIn.type = 'text'; nameIn.maxLength = config.lobby.nameMaxLength; nameIn.placeholder = 'Jouw naam'; nameIn.autocomplete = 'off'; nameIn.spellcheck = false;
  nameIn.setAttribute('aria-label', 'Jouw naam');
  nameIn.value = store.get('name', '').slice(0, config.lobby.nameMaxLength);
  const playBtn = el('button', 'hud-btn primary main', 'Spelen', sStart);
  const curName = () => nameIn.value.trim() || 'Speler';
  const doPlay = () => { store.set('name', nameIn.value.trim()); cb('onPlay', curName(), null); };
  playBtn.onclick = doPlay;
  const typing = (e) => e.stopPropagation();
  nameIn.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') doPlay(); });
  nameIn.addEventListener('keyup', typing);

  const friends = el('div', 'hud-friends', null, sStart);
  el('h3', '', 'Speel met vrienden', friends);
  const frow = el('div', 'hud-row', null, friends);
  const roomIn = el('input', 'hud-input small', null, frow);
  roomIn.type = 'text'; roomIn.maxLength = 12; roomIn.placeholder = 'KAMERCODE'; roomIn.autocomplete = 'off'; roomIn.spellcheck = false;
  roomIn.setAttribute('aria-label', 'Kamercode');
  roomIn.value = cleanCode(store.get('room', ''));
  const joinBtn = el('button', 'hud-btn main', 'Doe mee', frow);
  const makeBtn = el('button', 'hud-btn main', 'Maak kamer', frow);
  const madeBox = el('div', 'hud-codebox hidden', null, friends);
  const madeCode = el('div', 'hud-code', '', madeBox);
  const madeCopy = copyButton(() => roomIn.value);
  madeBox.append(madeCopy);
  el('div', 'hud-meta', 'Stuur de code naar je vrienden en klik op Doe mee.', madeBox);
  const doJoin = () => {
    const code = cleanCode(roomIn.value);
    // blok C: a code without letters/digits ('---') would silently land in the public queue
    if (!/[A-Z0-9]/.test(code)) { roomIn.focus(); roomIn.classList.remove('shake'); void roomIn.offsetWidth; roomIn.classList.add('shake'); return; }
    store.set('name', nameIn.value.trim()); store.set('room', code); cb('onPlay', curName(), code);
  };
  joinBtn.onclick = doJoin;
  makeBtn.onclick = () => {
    const c = makeCode(); roomIn.value = c; madeCode.textContent = c; madeBox.classList.remove('hidden'); store.set('room', c);
  };
  roomIn.addEventListener('input', () => { const c = cleanCode(roomIn.value); if (roomIn.value !== c) roomIn.value = c; });
  roomIn.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') doJoin(); });
  roomIn.addEventListener('keyup', typing);

  const keys = el('div', 'hud-keys chips', null, sStart);
  for (const [k, v] of KEYS.slice(0, 7)) { const c = el('span', 'hud-chip', null, keys); el('b', '', k, c); c.append(' ' + v); }
  const row = el('div', 'hud-row', null, sStart);
  const fsBtn = el('button', 'hud-btn', 'Volledig scherm', row); fsBtn.onclick = () => cb('onFullscreen');
  const setBtn = el('button', 'hud-btn', 'Instellingen', row); setBtn.onclick = () => api.showSettings(settings, 'start');

  function copyButton(getText) {
    const b = el('button', 'hud-btn small', 'Kopieer');
    b.onclick = async () => {
      const t = getText(); if (!t) return;
      let ok = false;
      try { await navigator.clipboard.writeText(t); ok = true; } catch (e) {
        try { const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); ok = document.execCommand('copy'); ta.remove(); } catch (e2) { /* ignore */ }
      }
      b.textContent = ok ? 'Gekopieerd!' : 'Kopieer zelf';
      setTimeout(() => { b.textContent = 'Kopieer'; }, 1500);
    };
    return b;
  }

  // ================= lobby =================
  const sLobby = screens.lobby = el('div', 'hud-screen hidden', null, root);
  el('h1', 'hud-title', 'Zoeken naar spelers\u2026', sLobby);
  el('div', 'hud-spin', null, sLobby);
  const lobbyCount = el('div', 'hud-big', '', sLobby);
  const lobbyInfo = el('div', 'hud-meta', '', sLobby);
  const lobbyCodeBox = el('div', 'hud-codebox hidden', null, sLobby);
  el('div', 'hud-meta', 'Kamercode: deel deze code met je vrienden', lobbyCodeBox);
  const lobbyCode = el('div', 'hud-code', '', lobbyCodeBox);
  lobbyCodeBox.append(copyButton(() => lobbyCode.textContent));
  const lobbyNames = el('div', 'hud-names', null, sLobby);
  const lobbyPeace = el('div', 'hud-sub', '', sLobby);
  // UX fase 1: while you wait, the five races and their weapons (you get one at the start)
  const lobbyRaces = el('div', 'hud-races', null, sLobby);
  el('div', 'hud-meta', 'Je krijgt een ras bij de start. Wie neergaat, wordt een kloon van het ras dat hem raakte.', lobbyRaces);
  for (let t = 0; t < nTeams; t++) {
    const r = el('div', 'hud-race-row', null, lobbyRaces);
    const n = el('b', '', names[t], r); n.style.color = colors[t];
    el('span', 'w', (config.weapons && config.weapons[t] && config.weapons[t].name) || '', r);
    el('span', 'd', RACE_INFO[t] || '', r);
  }
  // blok C (QA): there was no way out of the lobby except reloading
  const lobbyBack = el('button', 'hud-btn small', 'Terug', sLobby);
  lobbyBack.onclick = () => cb('onLeave');
  let lobbyKey = '';

  // ================= game =================
  const game = screens.game = el('div', 'hud-game hidden', null, root);
  const tint = el('div', 'hud-tint', null, game);
  const top = el('div', 'hud-top', null, game);
  const topline = el('div', 'hud-topline', null, top);
  const colorsEl = el('div', 'hud-colors', '', topline);
  const timerEl = el('div', 'hud-timer', '', topline);
  const bar = el('div', 'hud-teambar', null, top);
  const segs = [], legs = [];
  const legend = el('div', 'hud-legend', null, top);
  for (let t = 0; t < nTeams; t++) {
    const s = el('div', 'hud-seg', null, bar); s.style.background = colors[t]; segs.push(s);
    const l = el('span', '', names[t], legend); l.style.color = colors[t]; legs.push(l);
  }
  const me = el('div', 'hud-me', null, game);
  const raceEl = el('div', 'hud-race', '', me);
  const weaponEl = el('span', 'hud-weapon', '', raceEl.parentNode);   // v5: weapon name of the own race (CONFIG.weapons[team].name)
  me.insertBefore(weaponEl, raceEl.nextSibling);
  const hpWrap = el('div', 'hud-hpwrap', null, me);
  const hpFill = el('div', 'hud-hpfill', null, hpWrap);
  const hpTxt = el('div', 'hud-hptxt', '', hpWrap);
  const buffEl = el('div', 'hud-buffs', '', me);   // v7: active power-ups
  const feed = el('div', 'hud-feed', null, game);
  const netEl = el('div', 'hud-net', '', game);
  const countEl = el('div', 'hud-count hidden', '', game);
  const infect = el('div', 'hud-infect hidden', null, game);
  const infA = el('div', 'a', 'Je bent een cocon', infect);
  const infB = el('div', 'b', '', infect);
  const infBar = el('div', 'hud-infbar', null, infect);
  const infFill = el('div', 'hud-infbar-fill', null, infBar);
  const infBy = el('div', 'c', '', infect);
  const infHelp = el('div', 'd', '', infect);       // UX fase 1: nearest teammate who can rescue you
  const banners = el('div', 'hud-banners', null, game);
  // UX fase 1: race card (match start + conversion), one-time hint card
  const card = el('div', 'hud-card hidden', null, game);
  const cardKick = el('div', 'k', '', card);
  const cardName = el('div', 'n', '', card);
  const cardWeapon = el('div', 'w', '', card);
  const cardLine = el('div', 'l', '', card);
  let cardTimer = 0;
  const hintEl = el('div', 'hud-hint hidden', null, game);
  const hintTitle = el('div', 't', '', hintEl);
  const hintText = el('div', 'x', '', hintEl);
  let hintTimer = 0;
  // UX fase 2: hurt edge (shooter colour) + low-HP pulse
  const hurtEl = el('div', 'hud-hurt', null, game);
  const lowEl = el('div', 'hud-lowhp', null, game);
  // blok C: damage direction (arcs on a ring around the crosshair, pointing at the shooter), pooled
  const dmgRing = el('div', 'hud-dmg', null, game);
  const dmgPool = [];   // { node, id, until }
  const DMG_LIFE = 1100, DMG_MAX = 4;
  // blok C: first-match tutorial card (bottom centre, does not block input)
  const tut = el('div', 'hud-tut hidden', null, game);
  const tutStep = el('div', 'hud-tut-step', '', tut);
  const tutTitle = el('div', 'hud-tut-title', '', tut);
  const tutText = el('div', 'hud-tut-text', '', tut);
  const tutRow = el('div', 'hud-tut-row', null, tut);
  const tutNext = el('button', 'hud-btn small', 'Volgende', tutRow);
  const tutStop = el('button', 'hud-btn small ghost', 'Niet meer tonen', tutRow);
  let tutI = -1, tutArmed = false, tutTimer = 0;

  // crosshair (screen centre)
  const xh = el('div', 'hud-xh hidden', null, game);
  for (const c of ['t', 'b', 'l', 'r']) el('i', 'hud-xh-' + c, null, xh);
  el('b', 'hud-xh-dot', null, xh);
  const reloadEl = el('div', 'hud-reload hidden', null, xh);   // UX fase 2: ring that fills until you can shoot again
  let reloadShown = -1;
  const hm = el('div', 'hud-hitm hidden', null, game);
  for (const c of ['a', 'b', 'c', 'd']) el('i', c, null, hm);
  const kx = el('div', 'hud-killx hidden', '\u2715', game);
  const lockHint = el('div', 'hud-lockhint hidden', 'Klik om te richten (Esc = muis vrij)', game);

  // radar strip (below the team bar)
  const radarEl = el('div', 'hud-radar hidden', null, top);
  // v7: beacon line (owner, capture progress, direction + distance)
  const objEl = el('div', 'hud-obj hidden', null, top);
  const objTxt = el('span', 'hud-obj-txt', '', objEl);
  const objBar = el('div', 'hud-obj-bar', null, objEl);
  const objFill = el('div', 'hud-obj-fill', null, objBar);
  const goalEl = el('div', 'hud-goal hidden', '', top);        // UX fase 3: what your team needs now
  el('div', 'hud-radar-mid', null, radarEl);
  const rNodes = [];
  const edgeL = el('div', 'hud-radar-edge l hidden', '\u25C0', radarEl);
  const edgeR = el('div', 'hud-radar-edge r hidden', '\u25B6', radarEl);
  const rDist = el('div', 'hud-radar-dist', '', radarEl);
  let rLast = '';

  // ================= end =================
  const sEnd = screens.end = el('div', 'hud-screen hidden', null, root);
  const endTitle = el('h1', 'hud-title', '', sEnd);
  const endReason = el('div', 'hud-sub', '', sEnd);
  const endBar = el('div', 'hud-endbar', null, sEnd);
  const endStats = el('div', 'hud-stats', null, sEnd);
  const endTitleMe = el('div', 'hud-endme', '', sEnd);          // UX fase 4: your title + highlights
  const endHigh = el('div', 'hud-high', null, sEnd);
  const endBoard = el('table', 'hud-board', null, sEnd);
  const endNext = el('div', 'hud-meta', '', sEnd);
  const endRoom = el('div', 'hud-meta', '', sEnd);
  const leaveBtn = el('button', 'hud-btn main', 'Terug naar menu', sEnd);
  leaveBtn.onclick = () => cb('onLeave');

  // ================= settings =================
  const sSet = screens.settings = el('div', 'hud-screen hidden', null, root);
  const panel = el('div', 'hud-panel', null, sSet);
  el('h2', '', 'Instellingen', panel);
  const fields = {};
  function field(label, key, input, fmt) {
    const f = el('label', 'hud-field', null, panel); el('span', '', label, f);
    const w = el('span', '', null, f); w.appendChild(input);
    let out = null; if (fmt) { out = el('output', '', '', w); }
    const emit = () => {
      let v;
      if (input.type === 'checkbox') v = input.checked;
      else if (input.type === 'range') v = parseFloat(input.value);
      else if (input.dataset.str) v = input.value;
      else v = parseInt(input.value, 10);
      if (settings[key] === v && out == null) return;
      settings[key] = v; if (out) out.textContent = fmt(v);
      cb('onSettings', { [key]: v }, { ...settings });
    };
    input.addEventListener('input', emit); input.addEventListener('change', emit);
    fields[key] = { input, out, fmt };
  }
  const rng = (min, max, step) => { const i = document.createElement('input'); i.type = 'range'; i.min = min; i.max = max; i.step = step; return i; };
  field('Muisgevoeligheid', 'sensitivity', rng(0.2, 3, 0.05), (v) => v.toFixed(2) + 'x');
  const invIn = document.createElement('input'); invIn.type = 'checkbox';
  field('Y omkeren', 'invertY', invIn);
  field('Volume', 'volume', rng(0, 1, 0.05), (v) => Math.round(v * 100) + '%');
  const muteIn = document.createElement('input'); muteIn.type = 'checkbox';
  field('Geluid uit (mute)', 'muted', muteIn);
  // blok C: Auto lowers the render scale (and effects) itself when the first ~10 s of a match run below ~45 fps
  const qSel = document.createElement('select'); qSel.dataset.str = '1';
  for (const [v, t] of [['auto', 'Auto'], ['high', 'Hoog'], ['low', 'Laag']]) { const o = document.createElement('option'); o.value = v; o.textContent = t; qSel.appendChild(o); }
  field('Kwaliteit', 'quality', qSel);
  const qInfo = el('div', 'hud-meta hud-qinfo', '', panel);
  field('Render-schaal', 'renderScale', rng(0.5, 1.5, 0.05), (v) => v.toFixed(2) + 'x');
  // 'Schaduwen' removed: the toon renderer has no real-time shadows, so the toggle did nothing (lead, 5 Dec).
  const fpsSel = document.createElement('select');
  for (const [v, t] of [[0, 'Uit'], [60, '60'], [144, '144']]) { const o = document.createElement('option'); o.value = v; o.textContent = t; fpsSel.appendChild(o); }
  field('FPS-limiet', 'fpsCap', fpsSel);
  el('div', 'hud-meta', 'Tip: F3 toont ping en fps in het spel.', panel);
  el('h3', '', 'Toetsen (alleen lezen)', panel);
  const k2 = el('div', 'hud-keys', null, panel);
  for (const [k, v] of KEYS.slice(0, 7)) { el('b', '', k, k2); el('span', '', v, k2); }
  const back = el('button', 'hud-btn', 'Terug', panel);
  const closeSettings = () => { if (sSet.classList.contains('hidden')) return; sSet.classList.add('hidden'); if (overlayBack) screens[overlayBack].classList.remove('hidden'); };
  back.onclick = closeSettings;
  sSet.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') closeSettings(); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !sSet.classList.contains('hidden')) { e.stopPropagation(); closeSettings(); } }, true);

  // ui sounds: one delegated listener each
  root.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('button')) cb('onUiSound', 'uiClick'); });
  root.addEventListener('mouseover', (e) => {
    const b = e.target.closest && e.target.closest('button.main');
    if (b && !(e.relatedTarget && b.contains(e.relatedTarget))) cb('onUiSound', 'uiHover');
  });

  function syncSettings() {
    for (const [k, f] of Object.entries(fields)) {
      const v = settings[k];
      if (f.input.type === 'checkbox') f.input.checked = !!v; else f.input.value = String(v);
      if (f.out) f.out.textContent = f.fmt(v);
    }
  }

  // ================= state =================
  const cache = { phase: '', colors: '', timer: '', seg: new Array(nTeams).fill(-1), myTeam: -1, hp: -1, count: '', inf: '', net: '', tintOn: false, low: false, mine: -2, out: new Array(nTeams).fill(null) };
  let feedLines = [], lastStandBanner = 0;

  function hideAll() { gameOn = false; xh.classList.add('hidden'); lockHint.classList.add('hidden'); for (const k of Object.keys(screens)) screens[k].classList.add('hidden'); }
  function setText(node, key, txt) { if (cache[key] !== txt) { cache[key] = txt; node.textContent = txt; } }

  let xhFar = false;
  let pointerLocked = true, gameOn = false, xhSpread = 0, xhTimer = 0, xhType = '', xhTeam = -1;
  function retrigger(node, cls) { node.classList.remove('hidden', cls); void node.offsetWidth; node.classList.add(cls); }
  function lockUi() { lockHint.classList.toggle('hidden', !(gameOn && !pointerLocked)); }

  function banner(text, color, small) {
    const b = el('div', 'hud-banner' + (small ? ' small' : ''), text, banners);
    if (color) b.style.color = color;
    setTimeout(() => b.remove(), 1700);
    while (banners.children.length > 3) banners.firstChild.remove();
  }
  function feedAdd(parts) {
    const line = el('div', 'hud-feedline', null, feed);
    for (const [t, c] of parts) { const s = el('span', '', t, line); if (c) s.style.color = c; }
    feedLines.push(line);
    while (feedLines.length > FEED_MAX) feedLines.shift().remove();
    setTimeout(() => line.classList.add('fade'), FEED_LIFE);
    setTimeout(() => { line.remove(); feedLines = feedLines.filter((l) => l !== line); }, FEED_LIFE + 700);
  }

  // ---- blok C: tutorial ----
  function tutShow(i) {
    clearTimeout(tutTimer);
    if (i >= TUTORIAL.length) { tutEnd(true); return; }
    tutI = i;
    const [t, txt, , secs] = TUTORIAL[i];
    tutStep.textContent = 'Uitleg ' + (i + 1) + '/' + TUTORIAL.length;
    tutTitle.textContent = t; tutText.textContent = txt;
    tutNext.textContent = i === TUTORIAL.length - 1 ? 'Klaar' : 'Volgende';
    tut.classList.remove('hidden'); tut.classList.remove('in'); void tut.offsetWidth; tut.classList.add('in');
    tutTimer = setTimeout(() => tutShow(i + 1), secs * 1000);
  }
  function tutEnd(done) {
    clearTimeout(tutTimer); tutTimer = 0;
    const wasOn = tutI >= 0;
    tutI = -1; tutArmed = false; tut.classList.add('hidden');
    if (done && wasOn) cb('onTutorialDone');
  }
  tutNext.onclick = () => { if (tutI >= 0) tutShow(tutI + 1); };
  tutStop.onclick = () => tutEnd(true);

  // ---- blok C: damage direction ----
  function dmgPlace(d, bearing) {
    d.bearing = bearing;
    d.node.style.transform = 'rotate(' + (bearing * 180 / Math.PI).toFixed(1) + 'deg)';
  }

  const api = {
    showStart({ lastName, lastRoom } = {}) {
      hideAll(); screens.start.classList.remove('hidden');
      if (tutI >= 0 || tutArmed) tutEnd(false);
      if (lastName != null && lastName !== '') nameIn.value = String(lastName).slice(0, config.lobby.nameMaxLength);
      if (lastRoom != null && lastRoom !== '') roomIn.value = cleanCode(lastRoom);
      setTimeout(() => nameIn.focus(), 0);
    },
    showLobby({ humans = 1, max = config.maxPlayers, secondsLeft = 0, roomCode, names: nm } = {}) {
      hideAll(); screens.lobby.classList.remove('hidden');
      const bots = Math.max(0, max - humans);
      lobbyCount.textContent = humans + ' / ' + max + (humans === 1 ? ' mens' : ' mensen');
      const s = Math.max(0, Math.ceil(secondsLeft));
      lobbyInfo.textContent = humans + (humans === 1 ? ' mens' : ' mensen') + ' + ' + bots + (bots === 1 ? ' bot' : ' bots') + ' \u2022 start over ' + s + ' s';
      lobbyCodeBox.classList.toggle('hidden', !roomCode);
      if (roomCode) lobbyCode.textContent = roomCode;
      const key = Array.isArray(nm) ? nm.join('\u0001') : '';
      if (key !== lobbyKey) {
        lobbyKey = key; lobbyNames.textContent = '';
        if (Array.isArray(nm)) for (const n of nm) el('span', 'hud-chip', String(n), lobbyNames);
      }
      if (!lobbyPeace.textContent) lobbyPeace.textContent = PEACE_LINES[Math.floor(Math.random() * PEACE_LINES.length)];
    },
    showGame({ myId, roster = [], matchLength: ml } = {}) {
      hideAll(); game.classList.remove('hidden');
      matchLength = +ml > 0 ? +ml : config.match.length;
      for (const d of dmgPool) { d.until = 0; d.node.classList.add('hidden'); }
      cache.infBar = -1; cache.infBy = '';
      gameOn = true; xh.classList.remove('hidden'); radarEl.classList.add('hidden'); lockUi();
      nameOfStatic.clear(); for (const r of roster) nameOfStatic.set(r.id, r.name);
      teamOf.clear(); feed.textContent = ''; feedLines = []; banners.textContent = '';
      for (const k of ['colors', 'timer', 'count', 'inf', 'net']) cache[k] = '';
      cache.lastMin = false; cache.lowHp = false; cache.goal = null; lowEl.classList.remove('on'); game.classList.remove('lastmin');
      card.classList.add('hidden'); hintEl.classList.add('hidden'); goalEl.classList.add('hidden'); infHelp.textContent = '';
      cache.phase = ''; cache.seg.fill(-1); cache.myTeam = -1; cache.hp = -1; cache.mine = -2; cache.out.fill(null);
      lobbyPeace.textContent = '';
      this._myId = myId;
    },
    update(snap, { myId, ping, fps } = {}) {
      if (!snap) return; lastSnap = snap;
      let mine = null;
      for (const p of snap.players) { teamOf.set(p[0], p[1]); if (p[0] === myId) mine = p; }
      const counts = snap.teamCounts || [];
      let total = 0, alive = 0;
      for (let t = 0; t < nTeams; t++) { total += counts[t] | 0; if ((counts[t] | 0) > 0) alive++; }
      total = total || 1;
      setText(colorsEl, 'colors', alive + '/' + nTeams + ' rassen over');
      const rem = matchLength - (snap.time || 0);
      const low = snap.phase === 'play' && rem <= 60;   // UX fase 3: red timer from the last minute (was 30 s)
      if (snap.phase === 'play' && rem <= 60 && rem > 55 && !cache.lastMin) {
        cache.lastMin = true;
        banner('LAATSTE MINUUT!', '#ff5a4a');
        game.classList.remove('lastmin'); void game.offsetWidth; game.classList.add('lastmin');
        cb('onUiSound', 'lastStand');
      }
      setText(timerEl, 'timer', snap.phase === 'countdown' ? fmtTime(matchLength) : fmtTime(rem));
      if (low !== cache.low) { cache.low = low; timerEl.classList.toggle('low', low); }
      if (mine) myTeam = mine[1];
      const myT = mine ? mine[1] : -1;
      for (let t = 0; t < nTeams; t++) {
        const c = counts[t] | 0;
        if (cache.seg[t] !== c) {
          cache.seg[t] = c;
          segs[t].style.width = (c / total * 100).toFixed(2) + '%';
          segs[t].textContent = c > 0 ? c : '';
          const out = c === 0; if (cache.out[t] !== out) { cache.out[t] = out; legs[t].classList.toggle('out', out); }
        }
      }
      if (cache.mine !== myT) {
        cache.mine = myT;
        for (let t = 0; t < nTeams; t++) { segs[t].classList.toggle('mine', t === myT); legs[t].classList.toggle('mine', t === myT); }
      }
      if (cache.phase === 'countdown' && snap.phase === 'play') cb('onUiSound', 'go');
      if (tutArmed && tutI < 0 && snap.phase === 'play' && card.classList.contains('hidden')) { tutArmed = false; tutShow(0); }   // after the race card
      cache.phase = snap.phase;
      // countdown
      let cnt = '';
      if (snap.phase === 'countdown') {
        const left = (snap.countdownT != null ? snap.countdownT : (snap.time < 0 ? -snap.time : config.spawn.freezeCountdown));
        cnt = String(Math.max(1, Math.ceil(left)));
      }
      if (cnt !== cache.count) {
        cache.count = cnt; countEl.classList.toggle('hidden', !cnt); countEl.textContent = cnt;
        if (cnt) { countEl.classList.remove('pop'); void countEl.offsetWidth; countEl.classList.add('pop'); cb('onUiSound', 'countdown'); }
      }
      // me
      if (mine) {
        if (cache.myTeam !== myT) {
          if (cache.myTeam === -1 && myT >= 0) api.raceCard(myT, false);   // UX fase 1: first sight of your race this match
          cache.myTeam = myT; raceEl.textContent = names[myT]; raceEl.style.color = colors[myT];
          weaponEl.textContent = (config.weapons && config.weapons[myT] && config.weapons[myT].name) || ''; hpFill.style.background = colors[myT];
        }
        const hp = Math.max(0, Math.round(mine[2]));
        const lowHp = hp > 0 && hp <= 30 && (mine[9] & 1) === 0;
        if (lowHp !== cache.lowHp) { cache.lowHp = lowHp; lowEl.classList.toggle('on', lowHp); }
        if (cache.hp !== hp) { cache.hp = hp; hpFill.style.width = Math.min(100, hp / config.player.hp * 100) + '%'; hpTxt.textContent = hp; }
        const infected = (mine[9] & 1) !== 0;
        if (infected !== cache.tintOn) { cache.tintOn = infected; tint.classList.toggle('on', infected); infect.classList.toggle('hidden', !infected); tut.classList.toggle('away', infected); if (!infected) infBy.textContent = ''; }
        if (infected) {
          // blok C: "Je bent een cocon — je team kan je redden (5 s)" with a draining bar
          const cd = config.infection.countdown || 5, left = Math.max(0, Math.min(cd, +mine[10] || 0));
          const t = String(Math.ceil(left));
          if (t !== cache.inf) { cache.inf = t; infB.textContent = 'Je team kan je redden (' + t + ' s)'; }
          const w = Math.round(left / cd * 1000) / 10;
          if (w !== cache.infBar) { cache.infBar = w; infFill.style.width = w + '%'; }
        }
      }
      const net = (ping != null ? Math.round(ping) + ' ms' : '- ms') + '  ' + (fps != null ? Math.round(fps) + ' fps' : '');
      setText(netEl, 'net', net);
    },
    event(ev, { myId, nameOf } = {}) {
      const nm = (id) => (nameOf && nameOf(id)) || nameOfStatic.get(id) || ('#' + id);
      const col = (id) => colors[teamOf.get(id)] || '#fff';
      if (!gameOn && (ev.type === 'hit' || ev.type === 'cocoonHit' || ev.type === 'objDestroyed')) return;
      if (ev.type === 'ko' && ev.by === myId && ev.target !== myId) {
        // blok C: KO marker (bigger, gold) + banner; the 'hit' of the same tick came first and is overridden here
        hm.classList.remove('cocoon'); hm.classList.add('ko'); retrigger(hm, 'pop');
        banner('Je hebt ' + nm(ev.target) + ' gecocond!', col(ev.target), true);
      }
      if (ev.type === 'ko' && ev.target === myId) {
        infBy.textContent = ev.by != null && ev.by !== myId ? 'Gecocond door ' + nm(ev.by) : '';
        if (ev.by != null) infBy.style.color = col(ev.by);
      }
      if (ev.type === 'hit' && ev.by === myId) {
        hm.classList.remove('cocoon', 'ko'); retrigger(hm, 'pop');
      } else if (ev.type === 'cocoonHit' && ev.by === myId) {
        hm.classList.remove('ko'); hm.classList.add('cocoon'); retrigger(hm, 'pop');
      } else if (ev.type === 'objDestroyed' && ev.by === myId) {
        retrigger(kx, 'pop');
      } else if (ev.type === 'ko') {
        feedAdd([[nm(ev.by), col(ev.by)], [' schiet ', null], [nm(ev.target), col(ev.target)], [' neer', null]]);
      } else if (ev.type === 'converted') {
        const c = colors[ev.to];
        teamOf.set(ev.target, ev.to);
        feedAdd([[nm(ev.target), c], [' is nu ' + names[ev.to], c]]);
        if (ev.target === myId) api.raceCard(ev.to, true);
        else if (ev.by === myId) banner('SPLIT!', c);
      } else if (ev.type === 'lastStand') {
        const t = teamOf.get(ev.id), mineT = teamOf.get(myId);
        if (ev.id === myId || (t != null && t === mineT)) {
          const c = colors[t] || '#fff';
          const now = Date.now();   // several teammates get it at once: one banner
          if (now - lastStandBanner > 1500) { lastStandBanner = now; banner('LAST STAND!', c); }
          feedAdd([[nm(ev.id), c], [' LAST STAND!', c]]);
        }
      } else if (ev.type === 'beacon') {
        const c = colors[ev.team] || '#fff';
        feedAdd([[names[ev.team], c], [' veroveren de toren!', c]]);
        banner(ev.team === myTeam ? 'Toren veroverd! +' + Math.round((config.beacon.damageBonus || 0) * 100) + '% schade' : names[ev.team] + ' hebben de toren', c, true);
      } else if (ev.type === 'pickup') {
        if (ev.id === myId) banner(ev.what === 'shield' ? 'SCHILD!' : ev.what === 'rapid' ? 'SNELVUUR!' : '+' + (config.pickups.heal || 0) + ' HP', ev.what === 'shield' ? '#5ab8ff' : ev.what === 'rapid' ? '#ffb43a' : '#5fe07a', true);
      } else if (ev.type === 'rescued') {
        if (ev.by == null) feedAdd([[nm(ev.target), col(ev.target)], [' staat weer op', null]]);
        else feedAdd([[nm(ev.by), col(ev.by)], [' redt ', null], [nm(ev.target), col(ev.target)]]);
        if (ev.target === myId) banner('Gered!', '#b6ff7a');
        else if (ev.by === myId) banner('Gered! +1', '#b6ff7a', true);
      }
    },
    showEnd({ winner, winners, reason, teamCounts = [], me: m = {}, nextInSeconds, scoreboard } = {}) {
      hideAll(); screens.end.classList.remove('hidden');
      if (tutI >= 0) tutEnd(false);   // interrupted: it comes back next match
      const ws = winners && winners.length ? winners : (winner != null && winner >= 0 ? [winner] : []);
      endTitle.textContent = ws.length === 0 ? 'Gelijkspel' : ws.length > 1 ? ws.map((t) => names[t]).join(' & ') + ' winnen!' : names[ws[0]] + ' winnen!';
      endTitle.style.cssText = '';
      if (ws.length === 1) { endTitle.style.background = 'none'; endTitle.style.webkitTextFillColor = colors[ws[0]]; endTitle.style.color = colors[ws[0]]; endTitle.style.filter = 'drop-shadow(0 0 .25em ' + colors[ws[0]] + '88) drop-shadow(0 4px 10px #000a)'; }
      endReason.textContent = ({ oneColour: 'Hele planeet \u00e9\u00e9n kleur!', time: 'Tijd op: grootste ras wint' })[reason] || (reason || '');
      endBar.textContent = '';
      const tot = teamCounts.reduce((a, b) => a + b, 0) || 1;
      teamCounts.forEach((c, t) => { if (!c) return; const d = el('div', '', names[t] + ' ' + c, endBar); d.style.background = colors[t]; d.style.width = (c / tot * 100) + '%'; });
      endStats.textContent = '';
      for (const [k, label] of [['kills', 'Kills'], ['infections', 'Infecties'], ['rescues', 'Reddingen']]) {
        const d = el('div', '', label, endStats); const b = el('b', '', String(m[k] | 0)); d.prepend(b);
      }
      endBoard.textContent = '';
      if (Array.isArray(scoreboard) && scoreboard.length) {
        const hd = el('tr', '', null, endBoard);
        for (const h of ['#', 'Naam', 'Ras', 'Kills', 'Infecties', 'Reddingen']) el('th', '', h, hd);
        let rows = scoreboard.slice(0, 5).map((r, i) => [r, i + 1]);
        if (!rows.some(([r]) => r.me)) { const i = scoreboard.findIndex((r) => r.me); if (i >= 5) rows.push([scoreboard[i], i + 1]); }
        for (const [r, rank] of rows) {
          const tr = el('tr', r.me ? 'me' : '', null, endBoard);
          el('td', '', String(rank), tr); el('td', 'nm', String(r.name), tr);
          const rc = el('td', '', names[r.team] || '', tr); rc.style.color = colors[r.team] || '#fff';
          el('td', '', String(r.kills | 0), tr); el('td', '', String(r.infections | 0), tr); el('td', '', String(r.rescues | 0), tr);
        }
      }
      // UX fase 4: your title, highlights and records
      endTitleMe.textContent = m.title || '';
      endHigh.textContent = '';
      for (const h of (m.highlights || [])) {
        const d = el('div', 'hud-hi' + (h.record ? ' rec' : ''), null, endHigh);
        el('b', '', h.value, d); el('span', '', h.label, d);
        if (h.record) el('i', '', 'Nieuw record!', d);
      }
      endRoom.textContent = m.room ? 'Je blijft in kamer ' + m.room + ' met je vrienden: het volgende potje start vanzelf.' : 'Het volgende potje start vanzelf. Blijf hier staan of ga terug naar het menu.';
      api.setEndCountdown(nextInSeconds);
      setTimeout(() => leaveBtn.focus(), 0);
    },
    setEndCountdown(n) { endNext.textContent = n != null ? 'Volgende potje over ' + Math.max(0, Math.ceil(n)) + ' s' : ''; },
    showSettings(current, from) {
      settings = { ...DEFAULT_SETTINGS, ...settings, ...(current || {}) };
      syncSettings();
      overlayBack = from || null;
      if (from) screens[from].classList.add('hidden');
      sSet.classList.remove('hidden');
    },
    hide() { hideAll(); },
    fired() { if (gameOn) retrigger(xh, 'fire'); },
    /**
     * v4: crosshair opens with the weapon spread. rad = spread cone (rad), fovDeg = vertical camera fov.
     * The four ticks move out by tan(rad) / tan(fov/2) * half the viewport height (px); writes only on a visible change.
     */
    setSpread(rad, fovDeg = 70) {
      const h = innerHeight;                     // the HUD covers the viewport (no layout read per frame)
      const px = Math.max(0, Math.tan(Math.max(0, +rad || 0)) / Math.tan((fovDeg * Math.PI / 180) / 2) * h / 2);
      if (Math.abs(px - xhSpread) < 0.3) return;
      xhSpread = px;
      xh.style.setProperty('--sp', px.toFixed(1) + 'px');
    },
    /** v5: the point under the crosshair is out of reach for the own weapon (lob too far / beyond pitchMax): grey, smaller crosshair. */
    setOutOfRange(v) { v = !!v; if (v === xhFar) return; xhFar = v; xh.classList.toggle('far', v); },
    setPointerLocked(v) { pointerLocked = !!v; lockUi(); },
    setCrosshairTarget(t) {
      const type = t && t.targetType || null;
      const team = type === 'player' && t.team != null && t.team !== myTeam ? t.team : -1;
      const key = (type || '') + team;
      if (key === xhType) return; xhType = key;
      xh.classList.toggle('on-obj', type === 'object');
      xh.classList.toggle('on-enemy', team >= 0);
      xh.style.setProperty('--xh', team >= 0 ? colors[team] : '#fff');
    },
    // list: [{id, team, bearing(rad, 0 ahead, + right), dist, ally, infected}]
    /** v7: beacon {owner, cap, progress, bearing, dist} (or null) and own buffs {shield, rapid}. */
    objective(b, buffs) {
      if (!gameOn) return;
      if (!b) { if (cache.obj !== '') { cache.obj = ''; objEl.classList.add('hidden'); } }
      else {
        const arrow = b.bearing == null ? '' : Math.abs(b.bearing) < 0.35 ? '▲' : b.bearing > 0 ? '▶' : '◀';
        const own = b.owner >= 0 ? names[b.owner] + ' (+' + Math.round((config.beacon.damageBonus || 0) * 100) + '% schade)' : 'neutraal';
        const txt = 'Toren: ' + own + '  ' + arrow + ' ' + Math.round(b.dist) + ' m';
        if (cache.obj !== txt) { cache.obj = txt; objTxt.textContent = txt; objEl.classList.remove('hidden'); objTxt.style.color = b.owner >= 0 ? colors[b.owner] : '#fff'; }
        const w = b.cap >= 0 ? Math.round(b.progress * 100) : 0;
        if (cache.objW !== w || cache.objC !== b.cap) { cache.objW = w; cache.objC = b.cap; objFill.style.width = w + '%'; objFill.style.background = b.cap >= 0 ? colors[b.cap] : 'transparent'; objBar.classList.toggle('hidden', !(w > 0)); }
      }
      const bt = (buffs && buffs.shield ? 'SCHILD ' : '') + (buffs && buffs.rapid ? 'SNELVUUR' : '');
      setText(buffEl, 'buffs', bt.trim());
    },
    radar(list) {
      if (!gameOn) return;
      if (!list || !list.length) { if (rLast !== '') { rLast = ''; radarEl.classList.add('hidden'); } return; }
      radarEl.classList.remove('hidden'); rLast = 'x';
      let en = 0, nearest = null, n = 0, eL = false, eR = false;
      // pick the nearest RADAR_ENEMIES enemies without sorting allocations: mark by threshold
      let enemies = [];
      for (const m of list) if (!m.ally) enemies.push(m);
      if (enemies.length > RADAR_ENEMIES) { enemies.sort((a, b) => a.dist - b.dist); enemies.length = RADAR_ENEMIES; }
      for (const m of enemies) if (!nearest || m.dist < nearest.dist) nearest = m;
      const show = [];
      for (const m of list) if (m.ally) show.push(m);
      for (const m of enemies) show.push(m);
      for (const m of show) {
        if (n >= RADAR_MAX) break;
        let b = m.bearing; b = Math.atan2(Math.sin(b), Math.cos(b));
        if (Math.abs(b) > RADAR_HALF) { if (b > 0) eR = true; else eL = true; if (!(m.infected && m.ally)) continue; }
        let nd = rNodes[n];
        if (!nd) { nd = rNodes[n] = el('div', 'hud-rm', null, radarEl); }
        const side = Math.abs(b) > RADAR_HALF;
        const x = side ? (b > 0 ? 100 : 0) : 50 + (b / RADAR_HALF) * 50;
        nd.style.left = x.toFixed(1) + '%';
        const c = colors[m.team] || '#fff';
        if (nd._c !== c) { nd._c = c; nd.style.background = c; }
        const cls = 'hud-rm' + (m.ally ? ' ally' : ' enemy') + (m.infected ? ' inf' : '') + (m === nearest ? ' near' : '') + (side ? ' edge' : '');
        if (nd._k !== cls) { nd._k = cls; nd.className = cls; }
        if (nd._t !== (m.infected && m.ally ? '!' : '')) { nd._t = m.infected && m.ally ? '!' : ''; nd.textContent = nd._t; }
        nd.style.display = '';
        n++;
      }
      for (let i = n; i < rNodes.length; i++) if (rNodes[i].style.display !== 'none') rNodes[i].style.display = 'none';
      edgeL.classList.toggle('hidden', !eL); edgeR.classList.toggle('hidden', !eR);
      const dt = nearest ? Math.round(nearest.dist) + ' m' : '';
      if (rDist.textContent !== dt) rDist.textContent = dt;
    },
    speech(text, xy) {
      const b = el('div', 'hud-bubble', text, root);
      const x = xy ? (xy.x != null ? xy.x : xy[0]) : innerWidth / 2, y = xy ? (xy.y != null ? xy.y : xy[1]) : innerHeight / 2;
      const r = container.getBoundingClientRect();
      b.style.left = (x - r.left) + 'px'; b.style.top = (y - r.top) + 'px';
      setTimeout(() => b.remove(), 2050);
    },
    /**
     * blok C: you were hit by `id`; bearing = direction of the shooter (rad, 0 = ahead, + = right) or null (unknown).
     * One arc per shooter (refreshed on repeat hits), max DMG_MAX at once, fades after ~1 s.
     */
    damageFrom(id, bearing) {
      if (!gameOn || bearing == null || !Number.isFinite(bearing)) return;
      const now = performance.now();
      let d = dmgPool.find((x) => x.id === id && x.until > now) || dmgPool.find((x) => x.until <= now);
      if (!d) {
        if (dmgPool.length < DMG_MAX) { d = { node: el('div', 'hud-dmg-arc hidden', null, dmgRing), id: null, until: 0, bearing: 0 }; dmgPool.push(d); }
        else d = dmgPool.reduce((a, b) => (a.until < b.until ? a : b));
      }
      d.id = id; d.until = now + DMG_LIFE;
      dmgPlace(d, bearing);
      retrigger(d.node, 'pop');
    },
    /** blok C: ids with a visible damage arc (main re-aims them while you turn). */
    damageIds(out = []) { out.length = 0; const now = performance.now(); for (const d of dmgPool) if (d.until > now && d.id != null) out.push(d.id); return out; },
    /** blok C: re-aim the arc of shooter id (bearing as in damageFrom). */
    damageAim(id, bearing) { const now = performance.now(); for (const d of dmgPool) if (d.id === id && d.until > now && Number.isFinite(bearing)) dmgPlace(d, bearing); },
    /** UX fase 1: big race card (start of the match, or converted = you became this race). */
    raceCard(team, converted) {
      if (!gameOn || !(team >= 0)) return;
      cardKick.textContent = converted ? 'Je bent nu' : 'Jij bent';
      cardName.textContent = names[team]; cardName.style.color = colors[team];
      cardWeapon.textContent = (config.weapons && config.weapons[team] && config.weapons[team].name) || '';
      cardLine.textContent = (converted ? 'Nieuw wapen! ' : '') + (RACE_INFO[team] || '');
      card.style.setProperty('--c', colors[team]);
      clearTimeout(cardTimer);
      retrigger(card, 'in');
      cardTimer = setTimeout(() => card.classList.add('hidden'), converted ? 3200 : 3800);
    },
    /** UX fase 1: one-time hint (main remembers which were shown). */
    hint(title, text) {
      if (!gameOn) return;
      hintTitle.textContent = title; hintText.textContent = text;
      clearTimeout(hintTimer);
      retrigger(hintEl, 'in');
      hintTimer = setTimeout(() => hintEl.classList.add('hidden'), 6500);
    },
    /** UX fase 1: in the cocoon: distance of the nearest teammate (null = nobody close). */
    cocoonHelp(dist) {
      const t = dist == null ? 'Geen teamgenoot in de buurt' : dist < 4 ? 'Een teamgenoot staat naast je!' : 'Dichtstbijzijnde teamgenoot: ' + Math.round(dist) + ' m';
      if (infHelp.textContent !== t) infHelp.textContent = t;
    },
    /** UX fase 2: reload ring, frac 0 = ready .. 1 = just fired; null hides it (fast weapons). */
    setReload(frac) {
      const v = frac == null || frac <= 0.001 ? 0 : Math.round(Math.min(1, frac) * 40) / 40;
      if (v === reloadShown) return;
      reloadShown = v;
      reloadEl.classList.toggle('hidden', v === 0);
      reloadEl.style.setProperty('--r', (1 - v).toFixed(3));
    },
    /** UX fase 2: screen edge flash in the shooter's colour when you are hit. */
    hurt(color) {
      hurtEl.style.setProperty('--hc', color || '#ff3b3b');
      retrigger(hurtEl, 'on');
    },
    /** UX fase 3: one line with what your team needs now (null hides). */
    goal(text, color) {
      const k = text ? text + '|' + (color || '') : '';
      if (cache.goal === k) return; cache.goal = k;
      goalEl.classList.toggle('hidden', !text);
      if (text) { goalEl.textContent = text; goalEl.style.color = color || '#fff'; }
    },
    /** UX fase 3: a big moment banner (streaks). */
    moment(text, color) { if (!gameOn) return; for (const b of [...banners.querySelectorAll('.hud-banner.small')]) b.remove(); banner(text, color); },   // the streak replaces the KO line
    /** blok C: arm the first-match tutorial; it starts when the match goes to 'play'. */
    armTutorial() { if (tutI < 0) tutArmed = true; },
    /** blok C: progress signals from the game: 'moved' | 'shot'. */
    tutorialSignal(sig) { if (tutI >= 0 && TUTORIAL[tutI][2] === sig) tutShow(tutI + 1); },
    get tutorialStep() { return tutI; },
    /** blok C: line under the quality select (what Auto measured / chose). */
    setQualityInfo(text) { if (qInfo.textContent !== (text || '')) qInfo.textContent = text || ''; },
    destroy() { root.remove(); },
  };
  return api;
}
