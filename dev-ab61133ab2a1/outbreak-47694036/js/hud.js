// HUD + menus for Tiny World Builder: Outbreak. Creates its own DOM inside a container element.
// Usage: createHud(el, { config, onPlay(name, roomCode|null), onSettings(changes, all), onFullscreen(), onLeave(), onUiSound(name) });
// onUiSound names: uiClick, uiHover, countdown, go.
// blok C: opts.settings (stored values for the settings panel), opts.onTutorialDone(); showGame({..., matchLength});
//   damageFrom(id, bearing) / damageIds() / damageAim(id, bearing); armTutorial(); tutorialSignal('moved'|'shot'); setQualityInfo(text).
// Loads css/hud.css itself (relative to this file). update() only touches the DOM when a value changed.
// Accounts (6 Dec): setAccount(state), nameError(text), showFriends(), showTop(list), showRank(k); callbacks
//   onFriendAdd(code)->Promise, onFriendRespond(id,yes), onFriendRemove(id), onInviteFriend(id), onJoinInvite(inv),
//   onDismissInvite(inv), onTop(), onRestoreKey(key)->Promise, onCreateAccount(name)->Promise.
import { TIERS, matchBreakdown, tierInfo, UNRANKED, SEASON } from './ranks.js';

// 10 Dec brainstorm 3: short control tips (loading screen + match start). E only when the race skill exists.
export function tipLines(config) {
  const t = ['Hold SPACE to jump higher'];
  if (config.overdrive && config.overdrive.enabled) t.push('Q = Overdrive (when the bar is full)');
  if (config.raceSkill && config.raceSkill.enabled) t.push('E = race skill');
  return t;
}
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
export const DEFAULT_SETTINGS = { sensitivity: 1, invertY: false, volume: 0.8, muted: false, musicVolume: 0.6, musicMuted: false, renderScale: 1, shadows: false, fpsCap: 0, quality: 'auto', firstPerson: false, aimAssist: true, minimap: true };
// blok C: first-match tutorial (non-blocking card). [title, text, advance-on signal or null, auto-advance s]
const TUTORIAL = [
  ...(typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? [   // 11 Dec mobile: touch texts
    ['Move and aim', 'Left thumb = move (the stick appears where you touch). Drag on the right = look. JUMP and DASH are on the right.', 'moved', 12],
    ['Shoot', 'Hold FIRE to shoot; drag from FIRE to aim while shooting. Every race has its own weapon.', 'shot', 12],
  ] : [
    ['Move and aim', 'Click the screen. WASD = move, mouse = aim, Space = jump.', 'moved', 12],
    ['Shoot', 'Left mouse button = shoot. Every race has its own weapon.', 'shot', 12],
  ]),
  ['Cocoon and clone', 'Take an enemy down: they become a cocoon and after 5 s a clone of your race. We come in peace (probably).', null, 9],
  ['Rescue', 'Teammate in a cocoon (! on the radar)? Shoot the cocoon and they get back up.', null, 9],
];
// UX fase 1 (6 Dec): one line per race weapon, for the race card, the lobby overview and the conversion card.
export const RACE_INFO = [
  'Lobbed shot with a spore cloud. The arc is worked out for you: just put the crosshair on your target.',
  'One heavy, fast shot. Long reload: aim well.',
  'Burst of 3 fireballs. Strong at short range.',
  'Spread of 6 pellets. Deadly up close, weak from afar.',
  'Rapid fire. Hold the button and keep moving.',
];
// UX fase 1: one-time hints the first time you come near something ([title, text]); main decides when.
export const HINTS = {
  pickup: ['Power-up', 'Walk over it: shield (less damage), rapid fire or +HP. Comes back after 25 s.'],
  pad: ['Jump pad', 'Step on it and you fly far away. Handy to escape or to reach the tower.'],
  beacon: ['The tower', 'Stand by the tower with your race to capture it. Whoever holds it does +10% damage.'],
  base: ['Your base', 'Your race starts here. The walls and the base cannot break: good cover.'],
  rescue: ['Rescue', 'A teammate in a cocoon (! on the radar)? Shoot the cocoon and they get back up.'],
};
const ROOM_WORDS = ['ZORP', 'BLIP', 'GLOB', 'FLUX', 'NOVA', 'WOBL', 'SPLO', 'TINY', 'BOOP', 'GRUB', 'ZAPP', 'MOCH'];
const store = {
  get(k, d) { try { const v = localStorage.getItem('twb.' + k); return v == null ? d : v; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('twb.' + k, v); } catch (e) { /* private mode */ } },
};
const cleanCode = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 12);
export const makeCode = () => ROOM_WORDS[Math.floor(Math.random() * ROOM_WORDS.length)] + '-' + (10 + Math.floor(Math.random() * 90));
const KEYS = [['Mouse', 'look / aim'], ['WASD', 'move'], ['LMB', 'shoot'], ['Space', 'jump'], ['Shift', 'dash'], ['Q', 'overdrive'], ['Esc', 'free mouse'], ['V', 'first / third person'], ['F3', 'ping / fps'], ['Gamepad', 'left stick move, right stick look, RT shoot, A jump, B dash']];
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

  // ================= start (UI redesign 6 Dec: landing with PLAY left, friends right, races below) =================
  const sStart = screens.start = el('div', 'hud-screen hud-landing hidden', null, root);
  const lWrap = el('div', 'hud-land', null, sStart);
  const lLeft = el('div', 'hud-land-left', null, lWrap);
  const logoEl = el('h1', 'hud-title huge hud-logo', 'OUTBREAK', lLeft);
  const sub = el('div', 'hud-sub', null, lLeft);
  sub.append('We come in peace ', el('i', '', '(probably)'));
  el('div', 'hud-pitch', config.maxPlayers + ' players, ' + nTeams + ' alien races, one tiny planet. Whoever you take down joins your race.', lLeft);
  // account badge (6 Dec): tier, points, wins/losses; hidden until the account is known
  const prof = el('button', 'hud-prof hud-glass hidden', null, lLeft);
  prof.title = 'Your rank: open the leaderboard';
  const profTier = el('i', 'tier', '', prof);
  const profTxt = el('span', '', '', prof);
  prof.onclick = () => cb('onTop');
  const nameIn = el('input', 'hud-input hud-name', null, lLeft);
  nameIn.type = 'text'; nameIn.maxLength = config.lobby.nameMaxLength; nameIn.placeholder = 'Your name'; nameIn.autocomplete = 'off'; nameIn.spellcheck = false;
  nameIn.setAttribute('aria-label', 'Your name');
  nameIn.value = store.get('name', '').slice(0, config.lobby.nameMaxLength);
  const nameErr = el('div', 'hud-nameerr hidden', '', lLeft);
  nameIn.addEventListener('input', () => nameErr.classList.add('hidden'));
  const playBtn = el('button', 'hud-btn primary main hud-play', 'Play', lLeft);
  el('div', 'hud-meta hud-playnote', 'You warm up on the planet while the match fills up.', lLeft);
  const curName = () => nameIn.value.trim() || 'Player';
  const doPlay = () => { store.set('name', nameIn.value.trim()); cb('onPlay', curName(), null); };
  playBtn.onclick = doPlay;
  const typing = (e) => e.stopPropagation();
  nameIn.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') doPlay(); });
  nameIn.addEventListener('keyup', typing);
  const row = el('div', 'hud-row hud-land-tools', null, lLeft);
  const helpBtn = el('button', 'hud-btn', 'How to play', row); helpBtn.onclick = () => api.showHelp();
  const setBtn = el('button', 'hud-btn', 'Settings', row); setBtn.onclick = () => api.showSettings(settings, 'start');
  const fsBtn = el('button', 'hud-btn', 'Fullscreen', row); fsBtn.onclick = () => cb('onFullscreen');

  const lRight = el('div', 'hud-land-right', null, lWrap);
  const friends = el('div', 'hud-friends hud-glass', null, lRight);
  const fHead = el('div', 'hud-fhead', null, friends);
  el('h3', '', 'Play with friends', fHead);
  const fAll = el('button', 'hud-btn small hud-fbtn', 'Friends', fHead);
  const fBadge = el('i', 'hud-badge hidden', '', fAll);
  fAll.onclick = () => api.showFriends();
  const fOnline = el('div', 'hud-fonline hidden', null, friends);
  el('div', 'hud-meta', 'Create a room, send the link and land in the same team.', friends);
  const invite = el('div', 'hud-invite hidden', '', friends);
  const frow = el('div', 'hud-row hud-joinrow', null, friends);
  const roomIn = el('input', 'hud-input small', null, frow);
  roomIn.type = 'text'; roomIn.maxLength = 12; roomIn.placeholder = 'ROOM CODE'; roomIn.autocomplete = 'off'; roomIn.spellcheck = false;
  roomIn.setAttribute('aria-label', 'Room code');
  roomIn.value = cleanCode(store.get('room', ''));
  const joinBtn = el('button', 'hud-btn main', 'Join', frow);
  const orEl = el('div', 'hud-or', 'or', friends);
  const makeBtn = el('button', 'hud-btn main hud-make', 'Create room', friends);
  // 10 Dec brainstorm 6: game mode for a private room (only when the server offers Patient Zero)
  const pzOn = !!(config.patientZero && config.patientZero.enabled);
  const modeRow = el('label', 'hud-moderow' + (pzOn ? '' : ' hidden'), null, friends);
  const modeBox = el('input', '', null, modeRow); modeBox.type = 'checkbox';
  el('span', '', 'Patient Zero: one player starts infected, everyone else in one race', modeRow);
  modeBox.checked = pzOn && store.get('mode', '') === 'zero';
  modeBox.onchange = () => store.set('mode', modeBox.checked ? 'zero' : '');
  const roomMode = () => (pzOn && modeBox.checked ? 'zero' : undefined);
  const madeBox = el('div', 'hud-codebox hud-made hidden', null, friends);
  el('div', 'hud-meta', 'Your room', madeBox);
  const madeCode = el('div', 'hud-code', '', madeBox);
  const madeLink = el('div', 'hud-link', '', madeBox);
  const madeBtns = el('div', 'hud-row', null, madeBox);
  const shareUrl = (code) => { try { const u = new URL(location.href); u.hash = ''; u.searchParams.set('room', code); return u.href; } catch (e) { return code; } };
  madeBtns.append(copyButton(() => shareUrl(cleanCode(roomIn.value)), 'Copy link'), copyButton(() => cleanCode(roomIn.value), 'Copy code'));
  if (navigator.share) {
    const sh = el('button', 'hud-btn small', 'Share', madeBtns);
    sh.onclick = () => { const c = cleanCode(roomIn.value); navigator.share({ title: 'OUTBREAK', text: 'Join my OUTBREAK room ' + c, url: shareUrl(c) }).catch(() => {}); };
  }
  el('div', 'hud-meta', 'Friends open the link or type the code. Then everyone clicks Join.', madeBox);
  void orEl;
  const doJoin = () => {
    const code = cleanCode(roomIn.value);
    // blok C: a code without letters/digits ('---') would silently land in the public queue
    if (!/[A-Z0-9]/.test(code)) { roomIn.focus(); roomIn.classList.remove('shake'); void roomIn.offsetWidth; roomIn.classList.add('shake'); return; }
    store.set('name', nameIn.value.trim()); store.set('room', code); cb('onPlay', curName(), code, roomMode());
  };
  joinBtn.onclick = doJoin;
  const showMade = (c) => { roomIn.value = c; madeCode.textContent = c; madeLink.textContent = shareUrl(c); madeBox.classList.remove('hidden'); makeBtn.classList.add('hidden'); orEl.classList.add('hidden'); joinBtn.classList.add('primary'); store.set('room', c); };
  makeBtn.onclick = () => showMade(makeCode());
  roomIn.addEventListener('input', () => { const c = cleanCode(roomIn.value); if (roomIn.value !== c) roomIn.value = c; });
  roomIn.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') doJoin(); });
  roomIn.addEventListener('keyup', typing);

  // the five races: portrait (rendered by the view, see setRacePortraits), name, weapon, one line
  const landRaces = el('div', 'hud-land-races', null, sStart);
  const racePics = [];
  for (let t = 0; t < nTeams; t++) {
    const c = el('div', 'hud-racecard hud-glass', null, landRaces);
    c.style.setProperty('--c', colors[t]); c.style.setProperty('--d', (0.25 + t * 0.07).toFixed(2) + 's');
    const pic = el('div', 'pic', null, c); el('span', 'ini', names[t][0], pic); racePics.push(pic);
    el('b', '', names[t], c);
    el('span', 'w', (config.weapons && config.weapons[t] && config.weapons[t].name) || '', c);
    el('span', 'd', RACE_INFO[t] || '', c);
  }

  // 12 Dec: UI art (Nano Banana, assets/ui/*.webp, picked in tools/ui_dashboard.html). Every piece switches on only
  // when its file loads; a missing file keeps the CSS look. Loaded once on the start screen, nothing per frame.
  const ART = new URL('../assets/ui/', import.meta.url).href;
  // assets/ui/index.json (written by tools/ui_server.py) lists what exists, so missing pieces cause no 404s
  const artIndex = fetch(ART + 'index.json').then((r) => (r.ok ? r.json() : [])).catch(() => []);
  const artLoad = (file) => artIndex.then((have) => (have.includes(file.replace('.webp', '')) ? new Promise((ok) => {
    const im = new Image(); im.onload = () => ok(im.src); im.onerror = () => ok(null); im.src = ART + file;
  }) : null));
  artLoad('logo.webp').then((src) => {
    if (!src) return;
    logoEl.textContent = ''; logoEl.classList.add('img'); logoEl.setAttribute('aria-label', 'OUTBREAK');
    const i = el('img', 'hud-logoimg', null, logoEl); i.src = src; i.alt = 'OUTBREAK'; i.draggable = false;
  });
  artLoad('keyart.webp').then((src) => { if (src) { sStart.style.setProperty('--keyart', 'url("' + src + '")'); sStart.classList.add('art-keyart'); } });
  artLoad('play_button.webp').then((src) => { if (src) { sStart.style.setProperty('--playart', 'url("' + src + '")'); sStart.classList.add('art-play'); } });
  artLoad('panel_frame.webp').then((src) => { if (src) { sStart.style.setProperty('--panelart', 'url("' + src + '")'); sStart.classList.add('art-panel'); } });
  // race emblems only when all five exist (four of five looks unfinished)
  Promise.all(names.map((n) => artLoad('emblem_' + n.toLowerCase() + '.webp'))).then((srcs) => {
    if (srcs.some((s) => !s)) return;
    landRaces.querySelectorAll('.hud-racecard').forEach((c, t) => { const i = el('img', 'hud-emblem', null, c); i.src = srcs[t]; i.alt = ''; i.draggable = false; });
  });
  // 12 Dec art batch 2: perk icons, rank badges, weapon icons (small, loaded now), end-screen art (loaded when needed)
  const art = {};   // id -> url of a loaded picture
  const WEAPON_ART = ['weapon_spore', 'weapon_frost', 'weapon_ember', 'weapon_dune', 'weapon_petal'];   // by race index
  const TIER_ART = ['tier_bronze', 'tier_silver', 'tier_gold', 'tier_plague', 'tier_outbreak'];          // by TIERS index
  const artReady = Promise.all(['perk_dmg', 'perk_fire', 'perk_hp', ...TIER_ART, ...WEAPON_ART].map((id) => artLoad(id + '.webp').then((src) => { if (src) art[id] = src; })));
  const artImg = (id, cls, parent, first) => {   // small inline picture, or nothing when the file is missing
    if (!art[id]) return null;
    const i = document.createElement('img'); i.className = cls; i.src = art[id]; i.alt = ''; i.draggable = false;
    first ? parent.prepend(i) : parent.appendChild(i);
    return i;
  };
  const tierPaint = (i, t) => {   // rank badge picture on top of the coloured mark (the mark stays as fallback)
    const id = TIER_ART[t];
    if (id && art[id]) { i.classList.add('img'); i.style.backgroundImage = 'url("' + art[id] + '")'; } else { i.classList.remove('img'); i.style.backgroundImage = ''; }
  };
  artReady.then(() => {
    landRaces.querySelectorAll('.hud-racecard .w').forEach((w, t) => artImg(WEAPON_ART[t], 'hud-wicon', w, true));
    root.querySelectorAll('i.tier').forEach((i) => { const m = /\bt(\d)\b/.exec(i.className); if (m) tierPaint(i, +m[1]); });
  });

  // ================= how to play =================
  const sHelp = screens.help = el('div', 'hud-screen hidden', null, root);
  const hPanel = el('div', 'hud-panel hud-help', null, sHelp);
  el('h2', '', 'How to play', hPanel);
  const hSteps = el('div', 'hud-steps', null, hPanel);
  TUTORIAL.forEach(([t, d], i) => { const s = el('div', 'hud-step', null, hSteps); el('i', '', String(i + 1), s); el('b', '', t, s); el('span', '', d, s); });
  for (const k of ['beacon', 'pad', 'pickup']) { const s = el('div', 'hud-step', null, hSteps); el('i', '', '+', s); el('b', '', HINTS[k][0], s); el('span', '', HINTS[k][1], s); }
  el('h3', '', 'Controls', hPanel);
  const hk = el('div', 'hud-keys', null, hPanel);
  for (const [k, v] of KEYS) { el('b', '', k, hk); el('span', '', v, hk); }
  const hBack = el('button', 'hud-btn', 'Back', hPanel);
  const closeHelp = () => { if (sHelp.classList.contains('hidden')) return; sHelp.classList.add('hidden'); screens.start.classList.remove('hidden'); };
  hBack.onclick = closeHelp;
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !sHelp.classList.contains('hidden')) { e.stopPropagation(); closeHelp(); } }, true);

  // ================= friends (6 Dec) =================
  const sFr = screens.friends = el('div', 'hud-screen hidden', null, root);
  const frP = el('div', 'hud-panel hud-frpanel', null, sFr);
  el('h2', '', 'Friends', frP);
  const frNoAcc = el('div', 'hud-frnoacc', null, frP);
  el('div', 'hud-meta', 'Pick a name to get your own friend code. No e-mail, no password.', frNoAcc);
  const frNoRow = el('div', 'hud-row', null, frNoAcc);
  const frMake = el('button', 'hud-btn primary small', 'Create my account', frNoRow);
  const frBody = el('div', 'hud-frbody', null, frP);
  const frCodeRow = el('div', 'hud-frcode', null, frBody);
  el('span', 'hud-meta', 'Your friend code', frCodeRow);
  const frCode = el('b', 'hud-code', '', frCodeRow);
  frCodeRow.append(copyButton(() => frCode.textContent, 'Copy'));
  const frAddRow = el('div', 'hud-row', null, frBody);
  const frAddIn = el('input', 'hud-input small', null, frAddRow);
  frAddIn.type = 'text'; frAddIn.maxLength = 12; frAddIn.placeholder = 'FRIEND CODE'; frAddIn.autocomplete = 'off'; frAddIn.spellcheck = false;
  frAddIn.setAttribute('aria-label', 'Friend code');
  const frAddBtn = el('button', 'hud-btn main', 'Add', frAddRow);
  const frMsg = el('div', 'hud-meta hud-frmsg', '', frBody);
  const frReqH = el('h3', 'hidden', 'Requests', frBody);
  const frReq = el('div', 'hud-frlist', null, frBody);
  const frListH = el('h3', '', 'Your friends', frBody);
  const frList = el('div', 'hud-frlist', null, frBody);
  const frOut = el('div', 'hud-meta', '', frBody);
  const frKey = el('details', 'hud-frkey', null, frP);
  el('summary', '', 'Account key (play on another device)', frKey);
  el('div', 'hud-meta', 'This key IS your account. Keep it secret. Paste it on another device to log in there.', frKey);
  const frKeyRow = el('div', 'hud-row', null, frKey);
  let accKey = '';
  frKeyRow.append(copyButton(() => accKey, 'Copy my key'));
  const frKeyIn = el('input', 'hud-input small hud-keyin', null, frKeyRow);
  frKeyIn.type = 'password'; frKeyIn.placeholder = 'Paste a key'; frKeyIn.autocomplete = 'off'; frKeyIn.setAttribute('aria-label', 'Account key');
  const frKeyBtn = el('button', 'hud-btn small', 'Use key', frKeyRow);
  const frKeyMsg = el('div', 'hud-meta', '', frKey);
  const frBack = el('button', 'hud-btn', 'Back', frP);
  for (const i of [frAddIn, frKeyIn]) { i.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') (i === frAddIn ? frAddBtn : frKeyBtn).click(); }); i.addEventListener('keyup', typing); }
  frAddIn.addEventListener('input', () => { const c = cleanCode(frAddIn.value); if (frAddIn.value !== c) frAddIn.value = c; });
  frAddBtn.onclick = async () => {
    const c = cleanCode(frAddIn.value); if (!/[A-Z0-9]/.test(c)) { frAddIn.focus(); return; }
    frAddBtn.disabled = true; frMsg.textContent = '…';
    const r = (opts.onFriendAdd ? await opts.onFriendAdd(c) : null) || {};
    frAddBtn.disabled = false;
    frMsg.textContent = r.ok ? (r.accepted ? 'You and ' + r.name + ' are now friends!' : 'Request sent to ' + r.name + '.') : (r.errText || 'That did not work.');
    if (r.ok) frAddIn.value = '';
  };
  frMake.onclick = async () => {
    frMake.disabled = true;
    const r = (opts.onCreateAccount ? await opts.onCreateAccount(curName()) : null) || {};
    frMake.disabled = false;
    if (!r.ok) { api.showStart(); api.nameError(r.errText || 'Pick a name first.'); }
  };
  frKeyBtn.onclick = async () => {
    const k = frKeyIn.value.trim(); if (!k) return;
    const r = (opts.onRestoreKey ? await opts.onRestoreKey(k) : null) || {};
    frKeyMsg.textContent = r.ok ? 'Logged in. Welcome back!' : (r.errText || 'That key does not work.');
    if (r.ok) frKeyIn.value = '';
  };
  let frFrom = 'start';
  const closeFr = () => { if (sFr.classList.contains('hidden')) return; sFr.classList.add('hidden'); (screens[frFrom] || screens.start).classList.remove('hidden'); };
  frBack.onclick = closeFr;

  // ================= leaderboard (6 Dec) =================
  const sTop = screens.top = el('div', 'hud-screen hidden', null, root);
  const topP = el('div', 'hud-panel hud-toppanel', null, sTop);
  el('h2', '', 'Leaderboard', topP);
  el('div', 'hud-season', SEASON.name + ' · play ' + SEASON.placement + ' placement matches to get your rank badge', topP);
  const topTiers = el('div', 'hud-tiers', null, topP);
  TIERS.forEach((t) => { const d = el('span', '', null, topTiers); const i = el('i', 'tier', '', d); i.style.background = t.color; d.append(t.name + ' ' + t.min + '+'); });
  const topTable = el('table', 'hud-board hud-topboard', null, topP);
  const topMe = el('div', 'hud-meta', '', topP);
  el('div', 'hud-meta', 'Points only count in public matches. They follow the place of the race you STARTED in: 1st +25, 2nd +10, 3rd 0, 4th -5, 5th -10. Still in your start race at the end +5, or your new race wins +3. +1 per player you take down (max 5, bots do not count), +1 per rescue (max 3). Leaving early -15.', topP);
  const topBack = el('button', 'hud-btn', 'Back', topP);
  topBack.onclick = () => { sTop.classList.add('hidden'); screens.start.classList.remove('hidden'); };
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!sFr.classList.contains('hidden')) { e.stopPropagation(); closeFr(); }
    else if (!sTop.classList.contains('hidden')) { e.stopPropagation(); topBack.click(); }
  }, true);

  // ================= invite toasts (6 Dec): on the start screen and in the lobby =================
  const toasts = el('div', 'hud-toasts', null, root);
  let accState = null, toastKey = '';
  // 8 Dec ranked: the tier mark is a small badge; UNRANKED (still in placement) is a grey ring, guests (-1) get none
  const tierDot = (t, parent) => {
    const i = el('i', 'tier', '', parent); const T = TIERS[t] || null;
    if (T) { i.style.background = T.color; i.style.color = T.color; i.title = T.name; i.classList.add('t' + t); tierPaint(i, t); }
    else if (t === UNRANKED) { i.classList.add('unr'); i.title = 'Unranked (placement)'; }
    else i.classList.add('none');
    return i;
  };
  const STATUS = { match: 'In a match', lobby: 'In the lobby', menu: 'In the menu', offline: 'Offline' };
  function friendRow(f, parent, withInvite) {
    const r = el('div', 'hud-frrow st-' + f.status, null, parent);
    el('i', 'dot', '', r);
    tierDot(f.tier, r);
    el('b', '', f.name, r);
    el('span', 'st', STATUS[f.status] || '', r);
    if (withInvite && (f.status === 'menu' || f.status === 'lobby')) {
      const b = el('button', 'hud-btn small', 'Invite', r);
      b.onclick = () => { cb('onInviteFriend', f.id); b.textContent = 'Invited!'; b.disabled = true; };
    }
    return r;
  }
  function renderToasts() {
    const inv = (accState && accState.invites) || [];
    const key = inv.map((i) => i.from + ':' + i.code).join(',') + (screens.game.classList.contains('hidden') ? '' : 'g');
    if (key === toastKey) return;
    toastKey = key; toasts.textContent = '';
    if (!screens.game.classList.contains('hidden')) return;   // never over a running match
    for (const i of inv) {
      const t = el('div', 'hud-toast hud-glass', null, toasts);
      const tx = el('span', '', null, t); el('b', '', i.name, tx); tx.append(' invites you to room ' + i.code);
      const j = el('button', 'hud-btn small primary', 'Join', t);
      j.onclick = () => { cb('onDismissInvite', i); cb('onJoinInvite', i); };
      const x = el('button', 'hud-btn small', '×', t); x.title = 'Ignore';
      x.onclick = () => cb('onDismissInvite', i);
    }
  }

  function copyButton(getText, label = 'Copy') {
    const b = el('button', 'hud-btn small', label);
    b.onclick = async () => {
      const t = getText(); if (!t) return;
      let ok = false;
      try { await navigator.clipboard.writeText(t); ok = true; } catch (e) {
        try { const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); ok = document.execCommand('copy'); ta.remove(); } catch (e2) { /* ignore */ }
      }
      b.textContent = ok ? 'Copied!' : 'Copy it yourself';
      setTimeout(() => { b.textContent = label; }, 1500);
    };
    return b;
  }

  // ================= lobby =================
  const sLobby = screens.lobby = el('div', 'hud-screen hud-lobbyscreen hidden', null, root);
  const lCard = el('div', 'hud-lobbycard hud-glass', null, sLobby);
  el('h1', 'hud-title', 'Finding players\u2026', lCard);
  const RING_C = 2 * Math.PI * 44;
  const ringWrap = el('div', 'hud-ring', null, lCard);
  ringWrap.innerHTML = '<svg viewBox="0 0 100 100"><circle class="bg" cx="50" cy="50" r="44"/><circle class="fg" cx="50" cy="50" r="44" stroke-dasharray="' + RING_C.toFixed(1) + '" stroke-dashoffset="0"/></svg>';
  const ringFg = ringWrap.querySelector('.fg');
  const ringNum = el('b', '', '', ringWrap);
  let ringTotal = 0;
  const lobbyCount = el('div', 'hud-big', '', lCard);
  const lobbyInfo = el('div', 'hud-meta', '', lCard);
  const lobbyNames = el('div', 'hud-names', null, lCard);
  const lobbyCodeBox = el('div', 'hud-codebox hud-lobbycode hidden', null, lCard);
  el('div', 'hud-meta', 'Room code: share it with your friends', lobbyCodeBox);
  const lobbyCode = el('div', 'hud-code', '', lobbyCodeBox);
  const lobbyCodeBtns = el('div', 'hud-row', null, lobbyCodeBox);
  lobbyCodeBtns.append(copyButton(() => shareUrl(lobbyCode.textContent), 'Copy link'), copyButton(() => lobbyCode.textContent, 'Copy code'));
  const lobbyInv = el('div', 'hud-lobbyinv hidden', null, lCard);
  el('div', 'hud-meta', 'Invite a friend', lobbyInv);
  const lobbyInvList = el('div', 'hud-frlist', null, lobbyInv);
  let lobbyRoom = null;
  const lobbyPeace = el('div', 'hud-sub', '', lCard);
  const lobbyTip = el('div', 'hud-lobbytip', '', lCard);   // 10 Dec brainstorm 3: rotating control tip while waiting
  let lobbyTipI = Math.floor(Math.random() * 3), lobbyTipT = 0;
  // UX fase 1: while you wait, the five races and their weapons (you get one at the start)
  const lobbyRaces = el('div', 'hud-races', null, sLobby);
  el('div', 'hud-meta', 'You get a race at the start. Whoever goes down becomes a clone of the race that hit them.', lobbyRaces);
  for (let t = 0; t < nTeams; t++) {
    const r = el('div', 'hud-race-row', null, lobbyRaces);
    const n = el('b', '', names[t], r); n.style.color = colors[t];
    el('span', 'w', (config.weapons && config.weapons[t] && config.weapons[t].name) || '', r);
    el('span', 'd', RACE_INFO[t] || '', r);
  }
  // blok C (QA): there was no way out of the lobby except reloading
  const lobbyBack = el('button', 'hud-btn small', 'Back', lCard);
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
  const ufoEl = el('div', 'hud-grace hud-ufo hidden', '', top);   // A1 (8 Dec): UFO INCOMING countdown
  let ufoPlanNow = null, ufoTeamNow = -1;
  const graceEl = el('div', 'hud-grace hidden', '', top);   // 8 Dec (Dennis: grace 30 s akkoord): safe-start strip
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
  // 10 Dec brainstorm 1: drawn overdrive bar (replaces the 10 text blocks); fills, glows READY, drains while active
  const odWrap = el('div', 'hud-od hidden', null, me);
  const odFill = el('div', 'hud-odfill', null, odWrap);
  const odTxt = el('div', 'hud-odtxt', 'OVERDRIVE', odWrap);
  let odState = '', odT0 = 0;
  // 10 Dec C3: race skill badge 'E' with a cooldown sweep (counted down from the own raceSkill event)
  const skEl = el('div', 'hud-skill hidden', null, me);
  const skKey = el('b', 'hud-skillkey', 'E', skEl);
  const skTxt = el('span', 'hud-skilltxt', 'RACE SKILL READY', skEl);
  let skReadyAt = 0, skDur = 12, skShown = '';
  void skKey;
  const buffEl = el('div', 'hud-buffs', '', me);   // v7: active power-ups
  const tipEl = el('div', 'hud-tip hidden', '', game);   // 10 Dec brainstorm 3: control tip at match start
  // 10 Dec brainstorm 6: K3 perk picker: 3 cards, pick with 1/2/3 or the d-pad; the game keeps running
  const perkEl = el('div', 'hud-perks hidden', null, game);
  const perkHead = el('div', 'hud-perkhead', 'PICK A PERK', perkEl);
  const perkRow = el('div', 'hud-perkrow', null, perkEl);
  const perkCards = [0, 1, 2].map((i) => { const c = el('div', 'hud-perk', null, perkRow); el('b', 'hud-perkkey', String(i + 1), c); const pi = el('img', 'hud-perkicon hidden', null, c); pi.alt = ''; pi.draggable = false; el('div', 'hud-perkname', '', c); el('div', 'hud-perkdesc', '', c); return c; });
  const perkPad = el('div', 'hud-perkpad', 'Keys 1 / 2 / 3 · gamepad d-pad ◀ ▲ ▶', perkEl);
  void perkHead; void perkPad;
  let tipTimer = 0;
  const feed = el('div', 'hud-feed', null, game);
  const netEl = el('div', 'hud-net', '', game);
  const countEl = el('div', 'hud-count hidden', '', game);
  const infect = el('div', 'hud-infect hidden', null, game);
  const infA = el('div', 'a', 'You are a cocoon', infect);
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
  const burnEl = el('div', 'hud-burn', null, game);     // 6 Dec gamefeel: standing in lava
  const speedEl = el('div', 'hud-speed', null, game);   // 6 Dec gamefeel: speed lines on dash / pad launch
  let speedShown = -1;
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
  const tutNext = el('button', 'hud-btn small', 'Next', tutRow);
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
  const supp = el('div', 'hud-supp hidden', null, game);   // 9 Dec S1: suppression (near misses): the screen edge darkens and shivers
  let suppK = 0, suppT = 0;
  const lockHint = el('div', 'hud-lockhint hidden', 'Click to aim (Esc = free mouse)', game);

  // radar strip (below the team bar)
  const radarEl = el('div', 'hud-radar hidden', null, top);
  // v7: beacon line (owner, capture progress, direction + distance)
  const objEl = el('div', 'hud-obj hidden', null, top);
  const objTxt = el('span', 'hud-obj-txt', '', objEl);
  const objBar = el('div', 'hud-obj-bar', null, objEl);
  const objFill = el('div', 'hud-obj-fill', null, objBar);
  const goalEl = el('div', 'hud-goal hidden', '', top);
  // practice (lobby warm-up): bar with the queue status instead of the match timer
  const pracEl = el('div', 'hud-practice hidden', null, game);
  const pracRing = el('i', 'hud-pring', '', pracEl);
  const pracA = el('b', '', 'PRACTICE', pracEl);
  const pracB = el('span', '', '', pracEl);
  let pracTotal = 0;
  let practice = false;        // UX fase 3: what your team needs now
  el('div', 'hud-radar-mid', null, radarEl);
  const rNodes = [];
  const edgeL = el('div', 'hud-radar-edge l hidden', '\u25C0', radarEl);
  const edgeR = el('div', 'hud-radar-edge r hidden', '\u25B6', radarEl);
  const rDist = el('div', 'hud-radar-dist', '', radarEl);
  let rLast = '';
  // 10 Dec minimap (Dennis: 'minimap is nodig'): round, bottom right, turns with your view (up = ahead),
  // MM_RANGE m around you. Same visibility as the radar strip: all allies, enemies within range, the swarm.
  const MM_RANGE = 40;
  const mmEl = el('div', 'hud-mm hidden', null, game);
  const mmCv = document.createElement('canvas'); mmEl.appendChild(mmCv);
  const mmCtx = mmCv.getContext('2d');

  // ================= end =================
  const sEnd = screens.end = el('div', 'hud-screen hud-endscreen hidden', null, root);
  const endTitle = el('h1', 'hud-title', '', sEnd);
  const endReason = el('div', 'hud-sub', '', sEnd);
  const endBar = el('div', 'hud-endbar', null, sEnd);
  const endStats = el('div', 'hud-stats', null, sEnd);
  const endRank = el('div', 'hud-rankbox hidden', null, sEnd);   // 6 Dec: points of this match
  const endTitleMe = el('div', 'hud-endme', '', sEnd);          // UX fase 4: your title + highlights
  const endHigh = el('div', 'hud-high', null, sEnd);
  const endBoard = el('table', 'hud-board', null, sEnd);
  const endNext = el('div', 'hud-meta', '', sEnd);
  const endRoom = el('div', 'hud-meta', '', sEnd);
  const leaveBtn = el('button', 'hud-btn main', 'Back to menu', sEnd);
  leaveBtn.onclick = () => cb('onLeave');

  // ================= settings =================
  const sSet = screens.settings = el('div', 'hud-screen hidden', null, root);
  const panel = el('div', 'hud-panel', null, sSet);
  el('h2', '', 'Settings', panel);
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
  field('Mouse sensitivity', 'sensitivity', rng(0.2, 3, 0.05), (v) => v.toFixed(2) + 'x');
  const invIn = document.createElement('input'); invIn.type = 'checkbox';
  field('Invert Y', 'invertY', invIn);
  field('Volume', 'volume', rng(0, 1, 0.05), (v) => Math.round(v * 100) + '%');
  const muteIn = document.createElement('input'); muteIn.type = 'checkbox';
  field('Mute sound', 'muted', muteIn);
  field('Music', 'musicVolume', rng(0, 1, 0.05), (v) => Math.round(v * 100) + '%');   // 11 Dec: Suno music
  const musicOff = document.createElement('input'); musicOff.type = 'checkbox';
  field('Music off', 'musicMuted', musicOff);
  const fpIn = document.createElement('input'); fpIn.type = 'checkbox';   // 7 Dec first person
  field('First person (V)', 'firstPerson', fpIn);
  const aaIn = document.createElement('input'); aaIn.type = 'checkbox';   // c1: off = your shots fly straight (no magnet)
  field('Aim assist', 'aimAssist', aaIn);
  const mmIn = document.createElement('input'); mmIn.type = 'checkbox';   // 10 Dec minimap
  field('Minimap', 'minimap', mmIn);
  // blok C: Auto lowers the render scale (and effects) itself when the first ~10 s of a match run below ~45 fps
  const qSel = document.createElement('select'); qSel.dataset.str = '1';
  for (const [v, t] of [['auto', 'Auto'], ['high', 'High'], ['low', 'Low']]) { const o = document.createElement('option'); o.value = v; o.textContent = t; qSel.appendChild(o); }
  field('Quality', 'quality', qSel);
  const qInfo = el('div', 'hud-meta hud-qinfo', '', panel);
  field('Render scale', 'renderScale', rng(0.5, 1.5, 0.05), (v) => v.toFixed(2) + 'x');
  // 'Schaduwen' removed: the toon renderer has no real-time shadows, so the toggle did nothing (lead, 5 Dec).
  const fpsSel = document.createElement('select');
  for (const [v, t] of [[0, 'Off'], [60, '60'], [144, '144']]) { const o = document.createElement('option'); o.value = v; o.textContent = t; fpsSel.appendChild(o); }
  field('FPS-limiet', 'fpsCap', fpsSel);
  el('div', 'hud-meta', 'Tip: F3 shows ping and fps in game.', panel);
  el('h3', '', 'Controls (read only)', panel);
  const k2 = el('div', 'hud-keys', null, panel);
  for (const [k, v] of KEYS.slice(0, 8)) { el('b', '', k, k2); el('span', '', v, k2); }
  const back = el('button', 'hud-btn', 'Back', panel);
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

  function hideAll() { gameOn = false; mmEl.classList.add('hidden'); xh.classList.add('hidden'); lockHint.classList.add('hidden'); for (const k of Object.keys(screens)) screens[k].classList.add('hidden'); }
  function setText(node, key, txt) { if (cache[key] !== txt) { cache[key] = txt; node.textContent = txt; } }

  let xhFar = false;
  let pointerLocked = true, gameOn = false, xhSpread = 0, xhTimer = 0, xhType = '', xhTeam = -1;
  function retrigger(node, cls) { node.classList.remove('hidden', cls); void node.offsetWidth; node.classList.add(cls); }
  function lockUi() { lockHint.classList.toggle('hidden', !(gameOn && !pointerLocked)); }

  function odBar(buffs) {   // 10 Dec brainstorm 1
    const has = !!(buffs && buffs.od != null);
    const st = !has ? '' : buffs.odOn ? 'on' : buffs.od >= 1 - 1e-6 ? 'ready' : 'fill';
    if (st !== odState) {
      if (st === 'on') odT0 = performance.now();
      if (st === 'ready' && odState === 'fill') cb('onUiSound', 'odReady');
      odState = st;
      odWrap.classList.toggle('hidden', !has);
      odWrap.classList.toggle('ready', st === 'ready'); odWrap.classList.toggle('on', st === 'on');
      odTxt.textContent = st === 'on' ? 'OVERDRIVE!' : st === 'ready' ? 'OVERDRIVE READY · Q' : 'OVERDRIVE';
    }
    if (!has) return;
    const dur = (config.overdrive && config.overdrive.duration) || 5;
    const k = st === 'on' ? Math.max(0, 1 - (performance.now() - odT0) / 1000 / dur) : Math.min(1, buffs.od);
    const w = Math.round(k * 200) / 2;
    if (cache.odW !== w) { cache.odW = w; odFill.style.width = w + '%'; }
    const c = colors[cache.myTeam >= 0 ? cache.myTeam : 0];
    if (cache.odC !== c) { cache.odC = c; odWrap.style.setProperty('--odc', c); }
  }
  function showTip(text, ms) {
    tipEl.textContent = text; tipEl.classList.remove('hidden', 'fade'); clearTimeout(tipTimer);
    tipTimer = setTimeout(() => tipEl.classList.add('fade'), ms || 4500);
  }
  function banner(text, color, small) {
    const b = el('div', 'hud-banner' + (small ? ' small' : ''), text, banners);
    if (color) b.style.color = color;
    setTimeout(() => b.remove(), 1700);
    while (banners.children.length > 3) banners.firstChild.remove();
  }
  function feedAdd(parts) {
    const line = el('div', 'hud-feedline', null, feed);
    for (const [t, c, img] of parts) {
      if (img) { const i = el('img', 'hud-feedicon', null, line); i.src = img; i.alt = ''; continue; }
      const s = el('span', '', t, line); if (c) s.style.color = c;
    }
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
    tutStep.textContent = 'How to play ' + (i + 1) + '/' + TUTORIAL.length;
    tutTitle.textContent = t; tutText.textContent = txt;
    tutNext.textContent = i === TUTORIAL.length - 1 ? 'Done' : 'Next';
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
      hideAll(); screens.start.classList.remove('hidden'); ringTotal = 0;
      if (tutI >= 0 || tutArmed) tutEnd(false);
      if (lastName != null && lastName !== '') nameIn.value = String(lastName).slice(0, config.lobby.nameMaxLength);
      if (lastRoom != null && lastRoom !== '') roomIn.value = cleanCode(lastRoom);
      // invited by a share link (?room=CODE): prefill and point at Join
      let inv = ''; try { inv = cleanCode(new URLSearchParams(location.search).get('room') || ''); } catch (e) { /* ignore */ }
      if (inv) { roomIn.value = inv; invite.textContent = 'You were invited to room ' + inv + '. Click Join!'; invite.classList.remove('hidden'); joinBtn.classList.add('primary'); }
      setTimeout(() => nameIn.focus(), 0);
      renderToasts();
    },
    showHelp() { hideAll(); sHelp.classList.remove('hidden'); setTimeout(() => hBack.focus(), 0); },
    /** Account state from js/account.js: {me, friends, incoming, outgoing, invites, online} (+ key). */
    setAccount(st, key) {
      accState = st || null; if (key !== undefined) accKey = key || '';
      const me = st && st.me;
      prof.classList.toggle('hidden', !me);
      if (me) {
        const T = tierInfo(me.tier);
        profTier.className = 'tier'; profTier.style.background = ''; profTier.style.color = '';
        if (me.tier === UNRANKED) profTier.classList.add('unr'); else { profTier.style.background = T.color; profTier.style.color = T.color; profTier.classList.add('t' + me.tier); tierPaint(profTier, me.tier); }
        profTxt.textContent = '';
        el('b', '', me.name, profTxt);
        const rk = me.tier === UNRANKED ? 'Placement ' + (me.pm | 0) + '/' + (me.po || SEASON.placement) : T.name + ' ' + me.points + ' pts';
        profTxt.append(' • ' + rk + ' • ' + me.wins + 'W ' + me.losses + 'L');
        if (document.activeElement !== nameIn && !nameIn.value.trim()) nameIn.value = me.name;
      }
      frNoAcc.classList.toggle('hidden', !!me); frBody.classList.toggle('hidden', !me);
      frCode.textContent = me ? me.code : '';
      const fr = (st && st.friends) || [], inc = (st && st.incoming) || [], out = (st && st.outgoing) || [];
      fBadge.textContent = String(inc.length); fBadge.classList.toggle('hidden', !inc.length);
      // requests
      frReq.textContent = ''; frReqH.classList.toggle('hidden', !inc.length);
      for (const q of inc) {
        const r = el('div', 'hud-frrow', null, frReq); tierDot(q.tier, r); el('b', '', q.name, r); el('span', 'st', 'wants to be friends', r);
        const y = el('button', 'hud-btn small primary', 'Accept', r); y.onclick = () => cb('onFriendRespond', q.id, true);
        const n = el('button', 'hud-btn small', 'No', r); n.onclick = () => cb('onFriendRespond', q.id, false);
      }
      frList.textContent = '';
      if (!fr.length) el('div', 'hud-meta', 'No friends yet. Send your code to a friend, or add theirs above.', frList);
      for (const f of fr) {
        const r = friendRow(f, frList, true);
        const x = el('button', 'hud-btn small hud-x', '×', r); x.title = 'Remove friend';
        x.onclick = () => { if (x.dataset.sure) cb('onFriendRemove', f.id); else { x.dataset.sure = '1'; x.textContent = 'Remove?'; } };
      }
      frListH.textContent = 'Your friends' + (fr.length ? ' (' + fr.filter((f) => f.status !== 'offline').length + ' online)' : '');
      frOut.textContent = out.length ? 'Waiting for: ' + out.map((o) => o.name).join(', ') : '';
      // landing: friends online (max 4)
      const on = fr.filter((f) => f.status !== 'offline').slice(0, 4);
      fOnline.textContent = ''; fOnline.classList.toggle('hidden', !on.length);
      for (const f of on) friendRow(f, fOnline, true);
      // lobby: invite list (only in a room with a code)
      lobbyInvList.textContent = '';
      const canInv = fr.filter((f) => f.status === 'menu');
      lobbyInv.classList.toggle('hidden', !(lobbyRoom && canInv.length));
      for (const f of canInv.slice(0, 4)) friendRow(f, lobbyInvList, true);
      renderToasts();
    },
    nameError(text) { nameErr.textContent = text || ''; nameErr.classList.toggle('hidden', !text); if (text) { nameIn.focus(); nameIn.classList.remove('shake'); void nameIn.offsetWidth; nameIn.classList.add('shake'); } },
    showFriends(from) {
      frFrom = from || (screens.lobby.classList.contains('hidden') ? 'start' : 'lobby');
      hideAll(); sFr.classList.remove('hidden'); frMsg.textContent = ''; frKeyMsg.textContent = '';
      setTimeout(() => (accState && accState.me ? frAddIn : frMake).focus(), 0);
    },
    showTop(list = [], meId = null) {
      hideAll(); sTop.classList.remove('hidden');
      topTable.textContent = '';
      const hd = el('tr', '', null, topTable);
      for (const h of ['#', 'Name', 'Points', 'Wins', 'Matches']) el('th', '', h, hd);
      if (!list.length) { const tr = el('tr', '', null, topTable); const td = el('td', '', 'Nobody has finished placement in ' + SEASON.name + ' yet. Be the first!', tr); td.colSpan = 5; }
      for (const r of list) {
        const tr = el('tr', r.id === meId ? 'me' : '', null, topTable);
        el('td', '', String(r.rank), tr);
        const n = el('td', 'nm', null, tr); tierDot(r.tier, n); n.append(r.name);
        el('td', '', String(r.points), tr); el('td', '', String(r.wins), tr); el('td', '', String(r.matches), tr);
      }
      const me = accState && accState.me;
      topMe.textContent = !me ? 'Play a public match to get on the board.'
        : me.tier === UNRANKED ? 'You: placement ' + (me.pm | 0) + '/' + (me.po || SEASON.placement) + ', ' + me.points + ' points so far. After placement you get your badge and a spot on the board.'
        : 'You: ' + me.points + ' points (' + tierInfo(me.tier).name + '), best ' + me.best + ', ' + me.kills + ' players taken down.';
      setTimeout(() => topBack.focus(), 0);
    },
    /** Ranked result {d, pts, tier, tn, up, win, hk, sr, pl, rs} from the server, shown on the end screen. */
    showRank(k) {
      if (!k) return;
      endRank.textContent = ''; endRank.className = 'hud-rankbox' + (k.d >= 0 ? ' plus' : ' minus') + (k.up ? ' up' : '');
      const T = tierInfo(k.tier);
      endRank.style.setProperty('--tc', T.color);
      el('b', 'd', (k.d >= 0 ? '+' : '') + k.d, endRank);
      const t = el('span', '', null, endRank); tierDot(k.tier, t);
      t.append(k.tier === UNRANKED ? 'Placement ' + (k.pm | 0) + '/' + SEASON.placement + ' • ' + k.pts + ' points' : T.name + ' • ' + k.pts + ' points');
      // 7 Dec: breakdown by the place of your start race (+ stay / new-race win, takedowns, rescues)
      const sg = (v) => (v >= 0 ? '+' : '') + v;
      const parts = k.pl != null
        ? matchBreakdown({ place: k.pl, stayed: !!k.sr, win: !!k.win, humanKills: k.hk, rescues: k.rs }).map(([t, v]) => t + ' ' + sg(v))
        : [k.win ? 'win ' + (k.sr ? '+30' : '+25') : 'loss -10'].concat(k.hk ? [k.hk + ' takedown' + (k.hk > 1 ? 's' : '') + ' +' + k.hk] : []);
      // 8 Dec: after the last placement match your points are raised to what your hidden skill rating says
      if (k.np && k.pl != null) {
        const base = matchBreakdown({ place: k.pl, stayed: !!k.sr, win: !!k.win, humanKills: k.hk, rescues: k.rs }).reduce((a, [, v]) => a + v, 0);
        if (k.d - base > 0) parts.push('Placement bonus ' + sg(k.d - base));
      }
      el('span', 'why', parts.join(', '), endRank);
      if (k.np) el('i', 'upi', 'Placement done! Your rank: ' + T.name, endRank);
      else if (k.up) el('i', 'upi', 'Rank up! You reached ' + T.name, endRank);
    },
    /** UI redesign: portraits of the five races (data URLs, rendered by the view). */
    setRacePortraits(urls) {
      (urls || []).forEach((u, t) => { const p = racePics[t]; if (!p || !u) return; p.style.backgroundImage = 'url(' + u + ')'; p.classList.add('has'); });
    },
    showLobby({ humans = 1, max = config.maxPlayers, secondsLeft = 0, roomCode, names: nm, tiers } = {}) {
      const wasHidden = screens.lobby.classList.contains('hidden');
      hideAll(); screens.lobby.classList.remove('hidden');
      if (lobbyRoom !== (roomCode || null)) { lobbyRoom = roomCode || null; if (accState) api.setAccount(accState); }
      if (wasHidden) { toastKey = '?'; renderToasts(); }
      const bots = Math.max(0, max - humans);
      lobbyCount.textContent = humans + ' / ' + max + (humans === 1 ? ' human' : ' humans');
      const s = Math.max(0, Math.ceil(secondsLeft));
      lobbyInfo.textContent = humans + (humans === 1 ? ' human' : ' humans') + ' + ' + bots + (bots === 1 ? ' bot' : ' bots') + ' \u2022 starts in ' + s + ' s';
      if (secondsLeft > ringTotal) ringTotal = secondsLeft;
      ringNum.textContent = String(s);
      ringFg.setAttribute('stroke-dashoffset', (RING_C * (1 - (ringTotal > 0 ? Math.max(0, secondsLeft) / ringTotal : 0))).toFixed(1));
      lobbyCodeBox.classList.toggle('hidden', !roomCode);
      if (roomCode) lobbyCode.textContent = roomCode;
      const key = Array.isArray(nm) ? nm.join('\u0001') + '|' + (tiers || []).join(',') : '';
      if (key !== lobbyKey) {
        lobbyKey = key; lobbyNames.textContent = '';
        if (Array.isArray(nm)) nm.forEach((n, i) => { const c = el('span', 'hud-chip', null, lobbyNames); const t = tiers && tiers[i]; if (t >= 0 || t === UNRANKED) tierDot(t, c); c.append(String(n)); });
      }
      if (!lobbyPeace.textContent) lobbyPeace.textContent = PEACE_LINES[Math.floor(Math.random() * PEACE_LINES.length)];
      { const tl = tipLines(config), now = performance.now();
        if (!lobbyTip.textContent || now - lobbyTipT > 4000) { lobbyTipT = now; lobbyTipI = (lobbyTipI + 1) % tl.length; lobbyTip.textContent = 'TIP: ' + tl[lobbyTipI]; } }
    },
    showGame({ myId, roster = [], matchLength: ml, practice: pr = false } = {}) {
      hideAll(); game.classList.remove('hidden');
      toastKey = '?'; renderToasts();   // invites never cover a running match
      practice = !!pr; pracTotal = 0; pracRing.textContent = ''; pracEl.classList.toggle('hidden', !practice); game.classList.toggle('practice', practice);
      if (practice) pracB.textContent = 'Warm up while the match fills up';
      matchLength = +ml > 0 ? +ml : config.match.length;
      for (const d of dmgPool) { d.until = 0; d.node.classList.add('hidden'); }
      cache.infBar = -1; cache.infBy = '';
      gameOn = true; xh.classList.remove('hidden'); radarEl.classList.add('hidden'); lockUi();
      nameOfStatic.clear(); for (const r of roster) nameOfStatic.set(r.id, r.name);
      teamOf.clear(); feed.textContent = ''; feedLines = []; banners.textContent = '';
      for (const k of ['colors', 'timer', 'count', 'inf', 'net', 'grace']) cache[k] = '';
      cache.graceOn = false; graceEl.classList.add('hidden');
      cache.ufo = ''; ufoEl.classList.add('hidden'); ufoTeamNow = -1;
      cache.lastMin = false; cache.lowHp = false; cache.goal = null; lowEl.classList.remove('on'); game.classList.remove('lastmin');
      card.classList.add('hidden'); hintEl.classList.add('hidden'); goalEl.classList.add('hidden'); infHelp.textContent = '';
      cache.phase = ''; cache.seg.fill(-1); cache.myTeam = -1; cache.hp = -1; cache.mine = -2; cache.out.fill(null);
      lobbyPeace.textContent = ''; lobbyTip.textContent = '';
      odState = '?'; cache.odW = -1; cache.odC = ''; odWrap.classList.add('hidden'); perkEl.classList.add('hidden'); skReadyAt = 0; skShown = ''; skEl.classList.add('hidden');
      { const tl = tipLines(config); let i = 0; clearTimeout(tipTimer); tipEl.classList.add('hidden');
        const next = () => { if (!gameOn || i >= tl.length) return; showTip('TIP: ' + tl[i++], 3800); tipTimer = setTimeout(next, 4600); };
        tipTimer = setTimeout(next, practice ? 1500 : 2500); }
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
      setText(colorsEl, 'colors', alive + '/' + nTeams + ' races left');
      const rem = matchLength - (snap.time || 0);
      const low = snap.phase === 'play' && rem <= 60;   // UX fase 3: red timer from the last minute (was 30 s)
      if (!practice && snap.phase === 'play' && rem <= 60 && rem > 55 && !cache.lastMin) {
        cache.lastMin = true;
        banner('LAST MINUTE!', '#ff5a4a');
        game.classList.remove('lastmin'); void game.offsetWidth; game.classList.add('lastmin');
        cb('onUiSound', 'lastStand');
      }
      setText(timerEl, 'timer', practice ? 'PRACTICE' : snap.phase === 'countdown' ? fmtTime(matchLength) : fmtTime(rem));
      if (low !== cache.low) { cache.low = low; timerEl.classList.toggle('low', low); }
      // 6 Dec gamefeel: last 30 s, faster pulse + a tick every second (higher in the last 10)
      const fin = !practice && snap.phase === 'play' && rem <= 30 && rem > 0;
      if (fin !== cache.fin) { cache.fin = fin; timerEl.classList.toggle('final', fin); }
      // 8 Dec safe start: in the first balance.graceTime s a KO never converts; show it, and say when it ends
      const graceT = (config.balance && config.balance.graceTime) || 0;
      const graceOn = !practice && graceT > 0 && snap.phase === 'play' && (snap.time || 0) < graceT;
      if (graceOn !== cache.graceOn) {
        if (cache.graceOn && !graceOn && snap.phase === 'play') banner('CONVERSIONS ARE ON!', '#ff5ad1');
        cache.graceOn = graceOn; graceEl.classList.toggle('hidden', !graceOn);
      }
      if (graceOn) setText(graceEl, 'grace', 'SAFE START ' + Math.ceil(graceT - (snap.time || 0)) + ' s · KOs get back up in their own race');
      // A1 (8 Dec): UFO INCOMING (warn s ahead), then 'UFO over the X' while it beams clones home
      const up = ufoPlanNow, ut = snap.time || 0;
      const uMode = !practice && up && snap.phase === 'play' ? (ut >= up.warnAt && ut < up.at ? 'warn' : ut >= up.at && ut < up.beamAt ? 'hover' : '') : '';
      if (uMode !== cache.ufo) {
        if (uMode === 'warn') { banner('UFO INCOMING!', '#b68cff'); cb('onUiSound', 'lastStand'); cb('onMusicCue', 'ufo'); }
        cache.ufo = uMode; ufoEl.classList.toggle('hidden', !uMode);
      }
      if (uMode === 'warn') setText(ufoEl, 'ufoT', 'UFO INCOMING ' + Math.ceil(up.at - ut) + ' s · it takes clones of the biggest race home');
      else if (uMode === 'hover') setText(ufoEl, 'ufoT', ufoTeamNow >= 0 ? 'UFO over the ' + config.teamNames[ufoTeamNow] + ': clones are beamed home!' : 'UFO is scanning...');
      if (fin) { const sec = Math.ceil(rem); if (sec !== cache.tickS) { cache.tickS = sec; cb('onUiSound', sec <= 10 ? 'tickHi' : 'tick'); } }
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
        const wasCount = !!cache.count;
        cache.count = cnt;
        countEl.style.setProperty('--cc', colors[myTeam] || '#fff');
        if (cnt) { countEl.classList.remove('hidden', 'go'); countEl.textContent = cnt; countEl.classList.remove('pop'); void countEl.offsetWidth; countEl.classList.add('pop'); cb('onUiSound', 'countdown'); }
        else if (wasCount && snap.phase === 'play') {   // UI redesign: GO! after 3-2-1
          countEl.textContent = 'GO!'; countEl.classList.remove('hidden', 'pop', 'go'); void countEl.offsetWidth; countEl.classList.add('go');
          clearTimeout(countEl._t); countEl._t = setTimeout(() => { if (!cache.count) countEl.classList.add('hidden'); }, 800);
        } else countEl.classList.add('hidden');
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
        if (infected !== cache.tintOn) { cache.tintOn = infected; tint.classList.toggle('on', infected); infect.classList.toggle('hidden', !infected); tut.classList.toggle('away', infected); if (!infected) infBy.textContent = '';
          cache.infGrace = infected && !!cache.graceOn; cache.inf = ''; }
        if (infected) {
          // blok C: "Je bent een cocon — je team kan je redden (5 s)" with a draining bar
          const cd = config.infection.countdown || 5, left = Math.max(0, Math.min(cd, +mine[10] || 0));
          const t = String(Math.ceil(left));
          if (t !== cache.inf) { cache.inf = t; infB.textContent = cache.infGrace ? 'Safe start: you get back up in your own race (' + t + ' s)' : 'Your team can rescue you (' + t + ' s)'; }
          const w = Math.round(left / cd * 1000) / 10;
          if (w !== cache.infBar) { cache.infBar = w; infFill.style.width = w + '%'; }
        }
      }
      const net = (ping != null ? Math.round(ping) + ' ms' : '- ms') + '  ' + (fps != null ? Math.round(fps) + ' fps' : '');
      setText(netEl, 'net', net);
    },
    event(ev, { myId, nameOf, hpOf } = {}) {
      const nm = (id) => (nameOf && nameOf(id)) || nameOfStatic.get(id) || ('#' + id);
      const col = (id) => colors[teamOf.get(id)] || '#fff';
      if (!gameOn && (ev.type === 'hit' || ev.type === 'cocoonHit' || ev.type === 'objDestroyed')) return;
      if (ev.type === 'ko' && ev.by === myId && ev.target !== myId) {
        // blok C: KO marker (bigger, gold) + banner; the 'hit' of the same tick came first and is overridden here
        hm.classList.remove('cocoon', 'head'); hm.classList.add('ko'); retrigger(hm, 'pop');
        banner('You cocooned ' + nm(ev.target) + '!', col(ev.target), true);
      }
      if (ev.type === 'ko' && ev.target === myId) {
        // c3 killcam card: who, with what, and how much HP they had left
        let t = '';
        if (ev.by != null && ev.by !== myId) {
          const kt = teamOf.get(ev.by), wn = kt != null && config.weapons && config.weapons[kt] ? config.weapons[kt].name : '';
          const hp = hpOf ? hpOf(ev.by) : null;
          t = 'Cocooned by ' + nm(ev.by) + (wn ? ' · ' + wn : '') + (hp != null ? ' · ' + Math.max(1, Math.round(hp)) + ' HP left' : '');
        }
        infBy.textContent = t;
        if (ev.by != null) infBy.style.color = col(ev.by);
      }
      if (ev.type === 'hit' && ev.by === myId) {
        hm.classList.remove('cocoon', 'ko'); hm.classList.toggle('head', !!ev.head); retrigger(hm, 'pop');   // 9 Dec S1: head hit = own marker
      } else if (ev.type === 'cocoonHit' && ev.by === myId) {
        hm.classList.remove('ko', 'head'); hm.classList.add('cocoon'); retrigger(hm, 'pop');
      } else if (ev.type === 'objDestroyed' && ev.by === myId) {
        retrigger(kx, 'pop');
      } else if (ev.type === 'ko') {
        const wIcon = art[WEAPON_ART[teamOf.get(ev.by)]];   // 12 Dec: weapon of the shooter's race instead of 'downs'
        feedAdd(wIcon ? [[nm(ev.by), col(ev.by)], [null, null, wIcon], [nm(ev.target), col(ev.target)]] : [[nm(ev.by), col(ev.by)], [' downs ', null], [nm(ev.target), col(ev.target)]]);
      } else if (ev.type === 'converted') {
        const c = colors[ev.to];
        teamOf.set(ev.target, ev.to);
        feedAdd([[nm(ev.target), c], [' is now ' + names[ev.to], c]]);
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
        feedAdd([[names[ev.team], c], [' capture the tower!', c]]);
        banner(ev.team === myTeam ? 'Tower captured! +' + Math.round((config.beacon.damageBonus || 0) * 100) + '% damage' : names[ev.team] + ' hold the tower', c, true);
      } else if (ev.type === 'pickup') {
        if (ev.id === myId) banner(ev.what === 'shield' ? 'SCHILD!' : ev.what === 'rapid' ? 'SNELVUUR!' : '+' + (config.pickups.heal || 0) + ' HP', ev.what === 'shield' ? '#5ab8ff' : ev.what === 'rapid' ? '#ffb43a' : '#5fe07a', true);
      } else if (ev.type === 'rescued') {
        if (ev.by == null) feedAdd([[nm(ev.target), col(ev.target)], [' is back up', null]]);
        else feedAdd([[nm(ev.by), col(ev.by)], [' rescues ', null], [nm(ev.target), col(ev.target)]]);
        if (ev.target === myId) banner('Rescued!', '#b6ff7a');
        else if (ev.by === myId) banner('Rescue! +1', '#b6ff7a', true);
      }
    },
    showEnd({ winner, winners, reason, teamCounts = [], me: m = {}, nextInSeconds, scoreboard } = {}) {
      hideAll(); screens.end.classList.remove('hidden');
      if (tutI >= 0) tutEnd(false);   // interrupted: it comes back next match
      const ws = winners && winners.length ? winners : (winner != null && winner >= 0 ? [winner] : []);
      endTitle.textContent = ws.length === 0 ? 'Draw' : ws.length > 1 ? ws.map((t) => names[t]).join(' & ') + ' win!' : names[ws[0]] + ' win!';
      endTitle.style.cssText = '';
      if (ws.length === 1) { endTitle.style.background = 'none'; endTitle.style.webkitTextFillColor = colors[ws[0]]; endTitle.style.color = colors[ws[0]]; endTitle.style.filter = 'drop-shadow(0 0 .25em ' + colors[ws[0]] + '88) drop-shadow(0 4px 10px #000a)'; }
      sEnd.classList.remove('art-end');   // 12 Dec: victory art of the winning race (loaded now, the screen works without it)
      if (ws.length === 1 && names[ws[0]]) {
        const want = ws[0];
        artLoad('end_' + names[want].toLowerCase() + '.webp').then((src) => { if (src && !sEnd.classList.contains('hidden')) { sEnd.style.setProperty('--endart', 'url("' + src + '")'); sEnd.classList.add('art-end'); } });
      }
      endReason.textContent = ({ oneColour: 'The whole planet is one colour!', time: 'Time up: biggest race wins' })[reason] || (reason || '');
      endBar.textContent = '';
      const tot = teamCounts.reduce((a, b) => a + b, 0) || 1;
      teamCounts.forEach((c, t) => { if (!c) return; const d = el('div', '', names[t] + ' ' + c, endBar); d.style.background = colors[t]; d.style.width = (c / tot * 100) + '%'; });
      endStats.textContent = '';
      for (const [k, label] of [['kills', 'Kills'], ['infections', 'Infections'], ['rescues', 'Rescues']]) {
        const d = el('div', '', label, endStats); const b = el('b', '', String(m[k] | 0)); d.prepend(b);
      }
      endBoard.textContent = '';
      if (Array.isArray(scoreboard) && scoreboard.length) {
        const hd = el('tr', '', null, endBoard);
        for (const h of ['#', 'Name', 'Race', 'Kills', 'Infections', 'Rescues']) el('th', '', h, hd);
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
        if (h.record) el('i', '', 'New record!', d);
      }
      endRank.textContent = ''; endRank.className = 'hud-rankbox';
      endRank.classList.toggle('hidden', !m.ranked && !m.room);
      if (m.room) el('span', 'why', 'Private room: no points. Public matches count for your rank.', endRank);
      else if (m.ranked) el('span', 'why', 'Counting points\u2026', endRank);
      endRoom.textContent = m.room ? 'You stay in room ' + m.room + ' with your friends: the next match starts by itself.' : 'The next match starts by itself. Stay here or go back to the menu.';
      api.setEndCountdown(nextInSeconds);
      setTimeout(() => leaveBtn.focus(), 0);
    },
    setEndCountdown(n) { endNext.textContent = n != null ? 'Next match in ' + Math.max(0, Math.ceil(n)) + ' s' : ''; },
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
        const own = b.owner >= 0 ? names[b.owner] + ' (+' + Math.round((config.beacon.damageBonus || 0) * 100) + '% damage)' : 'neutral';
        const txt = 'Tower: ' + own + '  ' + arrow + ' ' + Math.round(b.dist) + ' m';
        if (cache.obj !== txt) { cache.obj = txt; objTxt.textContent = txt; objEl.classList.remove('hidden'); objTxt.style.color = b.owner >= 0 ? colors[b.owner] : '#fff'; }
        const w = b.cap >= 0 ? Math.round(b.progress * 100) : 0;
        if (cache.objW !== w || cache.objC !== b.cap) { cache.objW = w; cache.objC = b.cap; objFill.style.width = w + '%'; objFill.style.background = b.cap >= 0 ? colors[b.cap] : 'transparent'; objBar.classList.toggle('hidden', !(w > 0)); }
      }
      // 10 Dec K1: overdrive bar as text (10 blocks), 'Q' when full
      odBar(buffs);
      if (config.raceSkill && config.raceSkill.enabled) {
        const left = Math.max(0, (skReadyAt - performance.now()) / 1000), st = left > 0 ? 'cd' + Math.ceil(left) : 'ready';
        if (st !== skShown) { skShown = st; skEl.classList.remove('hidden'); skEl.classList.toggle('ready', left <= 0); skTxt.textContent = left > 0 ? 'RACE SKILL ' + Math.ceil(left) + ' s' : 'RACE SKILL READY'; }
        skEl.style.setProperty('--skk', (left > 0 ? 1 - left / skDur : 1).toFixed(3));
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
      for (const m of list) if (m.swarm && !enemies.includes(m)) enemies.push(m);   // A2: the swarm shows at any distance
      for (const m of enemies) if (!nearest || m.dist < nearest.dist) nearest = m;
      const show = [];
      for (const m of list) if (m.ally) show.push(m);
      for (const m of enemies) show.push(m);
      for (const m of show) {
        if (n >= RADAR_MAX) break;
        let b = m.bearing; b = Math.atan2(Math.sin(b), Math.cos(b));
        if (Math.abs(b) > RADAR_HALF) { if (b > 0) eR = true; else eL = true; if (!(m.infected && m.ally) && !m.swarm) continue; }
        let nd = rNodes[n];
        if (!nd) { nd = rNodes[n] = el('div', 'hud-rm', null, radarEl); }
        const side = Math.abs(b) > RADAR_HALF;
        const x = side ? (b > 0 ? 100 : 0) : 50 + (b / RADAR_HALF) * 50;
        nd.style.left = x.toFixed(1) + '%';
        const c = colors[m.team] || '#fff';
        if (nd._c !== c) { nd._c = c; nd.style.background = c; }
        const cls = 'hud-rm' + (m.ally ? ' ally' : ' enemy') + (m.infected ? ' inf' : '') + (m === nearest ? ' near' : '') + (side ? ' edge' : '') + (m.swarm ? ' swarm' : '');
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
    /** 10 Dec minimap: list = radarList() entries (bearing rad, 0 = ahead, + = right; dist m), beacon = beaconHud() or null. */
    minimap(list, beacon) {
      const on = gameOn && settings.minimap !== false && !!list;
      mmEl.classList.toggle('hidden', !on);
      if (!on) return;
      const css = mmEl.clientWidth || 160, dpr = Math.min(2, window.devicePixelRatio || 1), W = Math.round(css * dpr);
      if (mmCv.width !== W || mmCv.height !== W) { mmCv.width = W; mmCv.height = W; }
      const c = mmCtx, h = W / 2, r = h - 3 * dpr, k = r / MM_RANGE;
      c.clearRect(0, 0, W, W);
      c.fillStyle = '#0a0f1a99'; c.beginPath(); c.arc(h, h, r, 0, 6.2832); c.fill();
      c.strokeStyle = '#ffffff22'; c.lineWidth = dpr;
      c.beginPath(); c.arc(h, h, r * 0.5, 0, 6.2832); c.stroke();
      c.beginPath(); c.moveTo(h, h - r); c.lineTo(h, h + r); c.moveTo(h - r, h); c.lineTo(h + r, h); c.stroke();
      c.strokeStyle = '#ffffff55'; c.lineWidth = 1.5 * dpr; c.beginPath(); c.arc(h, h, r, 0, 6.2832); c.stroke();
      const pos = (b, d, clamp) => {
        let rr = d * k;
        if (rr > r - 4 * dpr) { if (!clamp) return null; rr = r - 4 * dpr; }
        return [h + Math.sin(b) * rr, h - Math.cos(b) * rr];
      };
      if (beacon && beacon.bearing != null) {   // v7 beacon: diamond in the owner's colour, on the edge when far
        const q = pos(beacon.bearing, beacon.dist, true), s = 5 * dpr;
        c.fillStyle = beacon.owner >= 0 ? (colors[beacon.owner] || '#fff') : '#ddd'; c.strokeStyle = '#000a'; c.lineWidth = dpr;
        c.beginPath(); c.moveTo(q[0], q[1] - s); c.lineTo(q[0] + s, q[1]); c.lineTo(q[0], q[1] + s); c.lineTo(q[0] - s, q[1]); c.closePath(); c.fill(); c.stroke();
      }
      for (const m of list) {
        const ally = m.ally, far = m.dist * k > r - 4 * dpr;
        if (!ally && !m.swarm && far) continue;              // enemies only within range (the swarm always)
        const q = pos(m.bearing, m.dist, true);
        const rad = (far ? 2.5 : ally ? 3.5 : 3.2) * dpr;
        c.globalAlpha = far ? 0.6 : 1;
        c.fillStyle = colors[m.team] || '#fff';
        c.beginPath(); c.arc(q[0], q[1], rad, 0, 6.2832); c.fill();
        c.lineWidth = 1.2 * dpr; c.strokeStyle = ally ? '#fff' : '#000c'; c.stroke();
        if (m.infected && ally) { c.fillStyle = '#fff'; c.font = `900 ${Math.round(10 * dpr)}px sans-serif`; c.textAlign = 'center'; c.fillText('!', q[0], q[1] - rad - 1.5 * dpr); }
      }
      c.globalAlpha = 1;
      c.fillStyle = '#fff'; c.strokeStyle = '#000'; c.lineWidth = dpr;   // me: arrow pointing up (= ahead)
      const s = 6 * dpr; c.beginPath(); c.moveTo(h, h - s); c.lineTo(h + s * 0.7, h + s * 0.7); c.lineTo(h, h + s * 0.3); c.lineTo(h - s * 0.7, h + s * 0.7); c.closePath(); c.fill(); c.stroke();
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
    /** 9 Dec S1: suppression pulse, k 0..1 (a near miss or the server's suppression event); quick repeats add up a little. */
    suppress(k) {
      if (!gameOn) return;
      const now = performance.now() / 1000;
      suppK = Math.min(1, Math.max(+k || 0, suppK * Math.exp(-(now - suppT) * 2) + (+k || 0) * 0.4)); suppT = now;
      supp.style.setProperty('--sk', suppK.toFixed(2));
      retrigger(supp, 'pop');
    },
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
      cardKick.textContent = converted ? 'You are now' : 'You are';
      cardName.textContent = names[team]; cardName.style.color = colors[team];
      cardWeapon.textContent = (config.weapons && config.weapons[team] && config.weapons[team].name) || '';
      artImg(WEAPON_ART[team], 'hud-wicon', cardWeapon, true);   // 12 Dec: weapon picture before the name
      cardLine.textContent = (converted ? 'New weapon! ' : '') + (RACE_INFO[team] || '');
      card.style.setProperty('--c', colors[team]);
      clearTimeout(cardTimer);
      retrigger(card, 'in');
      cardTimer = setTimeout(() => card.classList.add('hidden'), converted ? 3200 : 3800);
    },
    /** 6 Dec gamefeel: red/orange burning edge while in lava. */
    burn(on) { burnEl.classList.toggle('on', !!on); },
    /** 6 Dec gamefeel: speed lines, 0..1. */
    speed(k) {
      k = Math.round(Math.max(0, Math.min(1, k)) * 20) / 20;
      if (k !== speedShown) { speedShown = k; speedEl.style.opacity = k; speedEl.classList.toggle('on', k > 0); }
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
      const t = dist == null ? 'No teammate nearby' : dist < 4 ? 'A teammate is right next to you!' : 'Nearest teammate: ' + Math.round(dist) + ' m';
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
    /** Practice world: queue status (humans, max, secondsLeft, roomCode, full). */
    practiceInfo({ humans = 1, max = config.maxPlayers, secondsLeft = 0, roomCode, full } = {}) {
      if (!practice) return;
      const s = Math.max(0, Math.ceil(secondsLeft));
      if (secondsLeft > pracTotal) pracTotal = secondsLeft;
      pracRing.textContent = full ? '\u2026' : String(s);
      pracRing.style.setProperty('--p', (pracTotal > 0 ? Math.max(0, secondsLeft) / pracTotal : 0).toFixed(3));
      const t = (full ? 'Server busy: the match starts when a slot is free' : 'Match in ' + s + ' s') + '  •  ' + humans + '/' + max + (humans === 1 ? ' player' : ' players') + (roomCode ? '  •  room ' + roomCode : '') + '  •  targets do not shoot back';
      if (pracB.textContent !== t) pracB.textContent = t;
    },
    /** UX fase 3: a big moment banner (streaks). */
    /** A1: the match's UFO plan (sim ufoPlan) and, once it arrives, the race it hovers over. */
    setUfo(plan) { ufoPlanNow = plan || null; },
    setUfoTeam(t) { ufoTeamNow = t; },
    /** 10 Dec brainstorm 2: Final Clash: big red banner + a red pulse on the screen edge. */
    clash(sub) {
      if (!gameOn) return;
      for (const b of [...banners.querySelectorAll('.hud-banner')]) b.remove();
      const b = el('div', 'hud-banner hud-clash', 'FINAL CLASH', banners);
      if (sub) el('div', 'hud-clashsub', sub, b);
      setTimeout(() => b.remove(), 3200);
      game.classList.remove('clash'); void game.offsetWidth; game.classList.add('clash');
    },
    /** 10 Dec brainstorm 6: show the perk choice (opts = [{name, desc}] x3), or hide it (null). */
    perkOffer(opts, round) {
      if (!opts) { perkEl.classList.add('hidden'); return; }
      if (!gameOn) return;
      perkHead.textContent = 'PICK A PERK' + (round ? ' · ' + round : '');
      const PERK_ART = { Power: 'perk_dmg', Rapid: 'perk_fire', Tough: 'perk_hp' };   // 12 Dec: names from main.js perkOpts()
      for (let i = 0; i < 3; i++) {
        const c = perkCards[i], o = opts[i] || {};
        c.querySelector('.hud-perkname').textContent = o.name || ''; c.querySelector('.hud-perkdesc').textContent = o.desc || ''; c.classList.remove('picked');
        const pi = c.querySelector('.hud-perkicon'), src = art[PERK_ART[o.name] || ['perk_dmg', 'perk_fire', 'perk_hp'][i]];
        if (src) { pi.src = src; pi.classList.remove('hidden'); } else pi.classList.add('hidden');
      }
      perkEl.classList.remove('hidden', 'done'); void perkEl.offsetWidth;
    },
    /** 10 Dec brainstorm 6: the server took perk k (0..2): flash that card, then close. */
    perkPicked(k) {
      if (perkEl.classList.contains('hidden')) return;
      const c = perkCards[k]; if (c) c.classList.add('picked');
      perkEl.classList.add('done'); setTimeout(() => perkEl.classList.add('hidden'), 700);
    },
    /** 10 Dec C3: own race skill used: start the cooldown sweep (s). */
    skillUsed(cd) { skDur = Math.max(0.5, +cd || 12); skReadyAt = performance.now() + skDur * 1000; skShown = ''; },
    /** 10 Dec brainstorm 3: one control tip, bottom centre. */
    tip(text, ms) { if (gameOn) showTip(text, ms); },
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
