// Outbreak: client entry. Glue between net (js/net/client.js), view (js/render/view.js),
// input (js/input.js) and HUD (js/hud.js). Written by Claude (AI), lead director, 5 Dec 2026.
// No game rules here: the server is the authority, the client predicts only its own movement.
import { CONFIG } from './config.js';
import { beaconInfo, createMatch, objectsForWelcome, kindIndex, swarmTeam, ufoPlan, homeMult } from './sim.js';
import { createClient } from './net/client.js';
import { createWebSocketTransport } from './net/transport.js';
import { serverUrl } from './net/endpoint.js';
import { createView } from './render/view.js';
import { createInput, IS_TOUCH } from './input.js';
import { createHud, PEACE_LINES, DEFAULT_SETTINGS, HINTS, makeCode } from './hud.js';
import { createAccount, apiBaseFrom, ERR_TEXT } from './account.js';
import { get as getSetting, set as setSetting, remove as removeSetting } from './render/settings.js';
import { createAudio } from './audio.js';
import { createWeaponClient } from './render/weapon.js';

const canvas = document.getElementById('c');
const hudEl = document.getElementById('ui');
const TICK_MS = 1000 / CONFIG.tickRate;

// blok C: ONE settings object (twbo.settings), owned here. Old duplicate keys (twbo.shadows / renderScale / fpsCap, written
// by the view) are migrated once and removed, so they can no longer drift apart. Must run before createView (it reads it).
let settings = { ...DEFAULT_SETTINGS, autoLevel: 0 };
{
  const stored = getSetting('settings', null) || {};
  for (const k of ['shadows', 'renderScale', 'fpsCap']) {
    const old = getSetting(k);
    if (old !== undefined) { if (stored[k] === undefined) stored[k] = old; removeSetting(k); }
  }
  if (stored.sensitivity === undefined && getSetting('mouseSens') !== undefined) stored.sensitivity = +getSetting('mouseSens');
  if (stored.invertY === undefined && getSetting('invertY') !== undefined) stored.invertY = !!getSetting('invertY');
  if (IS_TOUCH && stored.quality === undefined) { stored.quality = 'low'; if (stored.renderScale === undefined) stored.renderScale = 0.8; }   // 11 Dec mobile: phones start light
  settings = { ...settings, ...stored };
  setSetting('settings', settings);
}

const view = createView(canvas, { config: CONFIG, obstacles: [], seed: 1 });
const input = createInput(canvas);
const audio = createAudio();
// 8 Dec dash elements: popup + sound when you step into a field; a one-time hint explains your own field
const ZONE_CUE = {
  good: ['MOSS MANTLE', 'ICE GLIDE', 'EMBER GLOW', 'TAILWIND', 'NECTAR'],
  bad: ['SPORED!', 'FROZEN!', 'BURNING!', 'VORTEX!', 'POLLEN!'],
  hint: ['less damage for your team; enemies shoot wild', 'your team runs faster; enemies slow down', 'your team shoots faster; enemies burn',
    'your team dashes again sooner; enemies get pulled in', 'your team heals; enemies shoot slower'],
};
let zoneHintShown = false;
view.onZoneEnter = (race, good, p) => {
  view.popup((good ? ZONE_CUE.good : ZONE_CUE.bad)[race] || '', p, CONFIG.teamColors[race] || '#ffffff', 0.9);
  audio.play('zoneIn', { good });
  if (good && !zoneHintShown) { zoneHintShown = true; hud.hint('Your dash leaves a field!', 'Shift: ' + (ZONE_CUE.hint[race] || '') + '.'); }
};
const weapon = createWeaponClient(CONFIG);   // v4: client estimate of spread + trigger (crosshair, recoil, instant flash)
canvas.addEventListener('pointerdown', () => audio.unlock());
let net = null, myId = null, roster = new Map(), inGame = false, phase = 'lobby';
// UX fasen 1-4 (6 Dec): per-match stats for the end screen (client side, from events), streaks, hints, current room
let mstat = null, currentRoom = null, playSince = 0, lastHintAt = 0;
const newStats = () => ({ dmg: 0, streak: 0, best: 0, lastKo: 0, pickups: 0, pads: 0, races: 0 });
const hud = createHud(hudEl, {
  config: CONFIG,
  settings,
  onTutorialDone: () => setSetting('tutorialDone', true),
  onPlay: (name, code, mode) => { audio.unlock(); setSetting('name', name); playAs(name, code || undefined, mode); },   // 10 Dec: mode 'zero' = Patient Zero (private room)
  // accounts (6 Dec): js/account.js talks to the server API; the HUD only shows and asks
  onCreateAccount: async (name) => { const r = await acct.ensure(name); if (r.ok && !r.guest) { setSetting('name', acct.state.me.name); hud.showFriends('start'); return r; } return { errText: r.guest ? ERR_TEXT.offline : (ERR_TEXT[r.err] || r.err) }; },
  onFriendAdd: async (code) => { const r = await acct.addFriend(code); return { ...r, errText: ERR_TEXT[r.err] || r.err }; },
  onFriendRespond: (id, yes) => acct.respond(id, yes),
  onFriendRemove: (id) => acct.remove(id),
  onInviteFriend: (id) => inviteFriend(id),
  onJoinInvite: (inv) => { audio.unlock(); playAs(getSetting('name', '') || 'Player', inv.code); },
  onDismissInvite: (inv) => acct.dismissInvite(inv.from, inv.code),
  onTop: () => acct.top().then((list) => hud.showTop(list, acct.state.me && acct.state.me.id)),
  onRestoreKey: async (k) => { const r = await acct.restore(k); if (r.ok) setSetting('name', acct.state.me.name); return { ...r, errText: ERR_TEXT[r.err] || r.err }; },
  onLeave: () => { if (net) { const n = net; net = null; n.close(); } inGame = false; lobbyCode = null; hud.showStart({ lastName: getSetting('name', '') }); },
  onUiSound: (n) => audio.play(n),
  onMusicCue: (n) => { if (n === 'ufo') audio.musicStinger(); },   // 11 Dec: Suno UFO stinger
  onSettings: (changes, all) => {
    settings = { ...settings, ...all };
    if (changes.quality === 'auto') settings.autoLevel = 0;   // picking Auto again = measure again from the top
    setSetting('settings', settings); applySettings(changes);
  },
  onFullscreen: () => {
    const d = document;
    try { (d.fullscreenElement ? d.exitFullscreen() : d.documentElement.requestFullscreen()).catch(() => {}); } catch { /* not allowed */ }
  },
});
hud.showStart({ lastName: getSetting('name', '') });
const acct = createAccount({ apiBase: apiBaseFrom(serverUrl()), onChange: (st) => hud.setAccount(st, acct.key) });
acct.start();
let lobbyCode = null;   // room code of the forming room we are in (for invites)
/** PLAY / Join: make sure the account exists (and has this name), then connect. Offline API = play as guest. */
// 10 Dec brainstorm 6: perk cards (ids follow the sim: cmd.perk 1 damage | 2 fire rate | 3 max HP)
let perkPending = false;
function perkOpts() {
  const P = CONFIG.perks || {};
  return [{ name: 'Power', desc: '+' + Math.round((P.dmg || 0) * 100) + '% damage' }, { name: 'Rapid', desc: '+' + Math.round((P.fire || 0) * 100) + '% fire rate' }, { name: 'Tough', desc: '+' + (P.hp || 0) + ' max HP' }];
}
// 10 Dec brainstorm 5: C2 home turf notice: tip + chime when you walk into your own race's region (and it pays off)
const homeView = {};
let homeWas = false, homeT = 0;
function homeCheck(nowMs) {
  if (!(CONFIG.homeBiome && CONFIG.homeBiome.enabled) || nowMs - homeT < 250) return;
  homeT = nowMs;
  const me = net && net.local, w = net && net.welcome;
  if (!me || !me.p || !w || me.alive === false) { homeWas = false; return; }
  if (homeView.seed !== w.seed) { for (const k of Object.keys(homeView)) delete homeView[k]; homeView.seed = w.seed; }
  const on = homeMult(homeView, me.p, me.team, CONFIG) > 1;
  if (on && !homeWas) { hud.tip('HOME TURF: +' + Math.round((CONFIG.homeBiome.speedMult - 1) * 100) + '% speed', 2200); audio.play('homeOn'); }
  homeWas = on;
}
async function playAs(name, code, mode) {
  let r = { ok: true };
  try { r = await acct.ensure(name); } catch (e) { r = { ok: true }; }
  if (r.err) { hud.nameError(ERR_TEXT[r.err] || r.err); return; }
  const nm = (acct.state.me && acct.state.me.name) || name;
  setSetting('name', nm);
  join(nm, code, mode);
}
/** Invite a friend: into our current private room, or into a fresh room we open right now. */
function inviteFriend(id) {
  const code = lobbyCode || makeCode();
  acct.invite(id, code);
  if (code !== lobbyCode) { audio.unlock(); playAs(getSetting('name', '') || 'Player', code); }
}
// UI redesign 6 Dec: living menu background = a client-side world (fixed seed) with wandering figures near the tower
const MENU_SEED = 7;
let menuOb = null, menuFocus = null;
function enterMenu() {
  if (!menuOb) {
    try {
      menuOb = objectsForWelcome(createMatch({ seed: MENU_SEED, players: [], config: CONFIG }));
      const bk = kindIndex('beacon', CONFIG), b = menuOb.find((o) => o[5] === bk);
      if (b) {   // the group stands ~9 m from the tower, so it shows in the background
        const u = [b[0], b[1], b[2]], l = Math.hypot(...u), R = CONFIG.planet.radius;
        const t = [-u[2] / l, 0, u[0] / l], tl = Math.hypot(...t) || 1;
        menuFocus = u.map((x, i) => x / l * R + t[i] / tl * 9);
      }
    } catch (e) { console.warn('[menu] world', e); menuOb = []; }
  }
  view.setObjects(menuOb, MENU_SEED);
  view.setMenu(true, menuFocus);
}
enterMenu();
view.racePortraits().then((u) => hud.setRacePortraits(u)).catch((e) => console.warn('[menu] portraits', e));

function applySettings(s) {
  if (s.renderScale != null || s.quality != null) applyQuality();
  if (s.fpsCap != null) view.setFpsCap(+s.fpsCap || 0);
  if (s.volume != null) audio.setVolume(+s.volume);
  if (s.muted != null) audio.setMuted(!!s.muted);
  if (s.musicVolume != null) audio.setMusicVolume(+s.musicVolume);   // 11 Dec music
  if (s.musicMuted != null) audio.setMusicMuted(!!s.musicMuted);
  if (s.sensitivity != null) input.setSensitivity(+s.sensitivity);
  if (s.invertY != null) input.setInvertY(!!s.invertY);
  if (s.shadows != null && view.setShadows) view.setShadows(!!s.shadows);
  if (s.firstPerson != null) view.firstPerson = !!s.firstPerson;   // 7 Dec first person
}
// 7 Dec: V toggles first / third person (saved like the other settings)
addEventListener('keydown', (e) => {
  if (e.code !== 'KeyV' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target, tag = t && t.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return;
  if (!(net && inGame)) return;
  settings.firstPerson = !settings.firstPerson; setSetting('settings', settings);
  applySettings({ firstPerson: settings.firstPerson });
});

// ---- blok C: quality Auto / Hoog / Laag ----
// Auto: in the first ~10 s of every match the fps is measured in windows of 2.5 s (after 1.5 s settling). A window
// under AUTO_MIN_FPS lowers one step: render scale x1 -> x0.85 -> x0.7 and effects 100% -> 75% -> 50% particles.
// Steps only go down; the level is remembered (settings.autoLevel) so a weak laptop starts low next time.
// Laag = the lowest step, Hoog = never lower. The user's render-scale slider stays the base (x its factor).
// 8 Dec (c3 laptop): after the first ~11 s Auto keeps watching the whole match in 5 s windows (drops when < 40 fps),
// and a 4th step (x0.55, effects 40%) exists for very weak laptops. Laag = step 2 (x0.7, no shadows / glow), as before.
const AUTO_SCALE = [1, 0.85, 0.7, 0.55], AUTO_FX = [1, 0.75, 0.5, 0.4], AUTO_MIN_FPS = 45, AUTO_LATE_FPS = 40, LOW_LEVEL = 2;
const AUTO_SETTLE = 1500, AUTO_WIN = 2500, AUTO_SPAN = 11500, AUTO_LATE_WIN = 5000;
const quality = { level: 0, log: [], match: null };
function qualityLevel() {
  const q = settings.quality || 'auto';
  return q === 'low' ? LOW_LEVEL : q === 'high' ? 0 : Math.max(0, Math.min(AUTO_SCALE.length - 1, settings.autoLevel | 0));
}
function applyQuality() {
  const lvl = qualityLevel(), base = +settings.renderScale || 1;
  quality.level = lvl;
  view.setRenderScale(base * AUTO_SCALE[lvl]);
  if (view.setFxDetail) view.setFxDetail(AUTO_FX[lvl]);
  qualityInfo();
}
function qualityInfo(fps) {
  const q = settings.quality || 'auto';
  const sc = 'scale ' + (view.renderScale).toFixed(2) + 'x, effects ' + Math.round(AUTO_FX[quality.level] * 100) + '%';
  hud.setQualityInfo(q === 'auto' ? 'Auto' + (fps != null ? ' (' + Math.round(fps) + ' fps measured)' : '') + ': ' + sc : sc);
}
/** Called every frame while a match is on screen. */
function qualityFrame(now) {
  if ((settings.quality || 'auto') !== 'auto') return;
  if (phase !== 'play') { quality.match = null; return; }
  let m = quality.match;
  if (!m) m = quality.match = { start: now, winAt: now + AUTO_SETTLE, frames: 0, bad: 0 };
  const late = now - m.start > AUTO_SPAN;   // after the start window: keep watching, longer windows, lower bar
  if (document.hidden || (view.fpsCap > 0 && view.fpsCap < 50)) { m.winAt = now + 500; m.frames = 0; return; }   // throttled tab / capped: no verdict
  if (now < m.winAt) return;
  m.frames++;
  const span = now - m.winAt;
  if (span < (late ? AUTO_LATE_WIN : AUTO_WIN)) return;
  const fps = (m.frames - 1) * 1000 / span;
  const before = quality.level;
  let lowered = false;
  // below ~10 fps the browser is throttling the tab (hidden pane, background window): no verdict (lead, 5 Dec)
  // late in the match one bad window is not enough (a hitch, alt-tab): two 5 s windows in a row must be slow
  const slow = fps < (late ? AUTO_LATE_FPS : AUTO_MIN_FPS) && fps >= 10;
  m.bad = slow ? (m.bad || 0) + 1 : 0;
  if (slow && (!late || m.bad >= 2) && before < AUTO_SCALE.length - 1) {
    m.bad = 0;
    settings.autoLevel = before + 1; setSetting('settings', settings); applyQuality(); lowered = true;
  }
  quality.log.push({ t: Math.round((now - m.start) / 100) / 10, fps: Math.round(fps * 10) / 10, level: before, to: quality.level });
  if (quality.log.length > 40) quality.log.shift();
  console.info('[quality] ' + fps.toFixed(1) + ' fps at level ' + before + (lowered ? ' -> ' + quality.level + ' (scale ' + view.renderScale.toFixed(2) + ')' : ''));
  qualityInfo(fps);
  m.winAt = now + (lowered ? 800 : 0); m.frames = 0;   // after a change: let the new resolution settle first
}

applySettings(settings);   // after the quality constants (TDZ)

const nameOf = (id) => (roster.get(id) || {}).name || `#${id}`;
// id -> player row, built once per snapshot into one reused Map (no players.find per call)
const rowIndex = new Map();
let rowIndexSnap = null;
function rowOf(snap, id) {
  if (!snap || !snap.players) return null;
  if (snap !== rowIndexSnap) {
    rowIndexSnap = snap; rowIndex.clear();
    for (const r of snap.players) if (!rowIndex.has(r[0])) rowIndex.set(r[0], r);
  }
  return rowIndex.get(id) || null;
}

function setRoster(ro) {
  roster = new Map(ro.map(([id, name, bot, team]) => [id, { id, name, bot: !!bot, team }]));
  view.setRoster([...roster.values()].map(({ id, name, team }) => ({ id, name, team })));   // 10 Dec: team = origTeam (clone remnant)
}

// 8 Dec (f3 lag feel): dev switch ?lag=150 delays every message 150 ms each way (300 ms ping) to feel a far server.
// Without ?lag the default WebSocket transport is used unchanged (undefined = client.js default).
function devLagTransport() {
  const ms = +new URLSearchParams(location.search).get('lag') || 0;
  if (!(ms > 0)) return undefined;
  return () => {
    const t = createWebSocketTransport();
    const wrap = { onOpen: () => {}, onMessage: () => {}, onClose: () => {},
      get open() { return t.open; }, get bytesIn() { return t.bytesIn; }, get bytesOut() { return t.bytesOut; },
      connect(u) {
        t.onOpen = () => wrap.onOpen(); t.onClose = (i) => setTimeout(() => wrap.onClose(i), ms);
        t.onMessage = (d) => setTimeout(() => wrap.onMessage(d), ms); t.connect(u); return wrap;
      },
      send(d) { if (!t.open) return false; setTimeout(() => t.send(d), ms); return true; },
      close() { t.close(); },
    };
    console.info('[net] dev lag ' + ms + ' ms each way');
    return wrap;
  };
}
let roomMode;   // 10 Dec brainstorm 6: 'zero' = Patient Zero for a private room
function join(name, roomCode, mode) {
  roomMode = mode;
  if (net) net.close();
  const url = serverUrl(); // js/net/endpoint.js: ?server= > itch-build meta > itch/file default > same-origin
  const code = roomCode || new URLSearchParams(location.search).get('room') || undefined;
  lobbyCode = null;
  const client = net = createClient({
    url, name, code, account: acct.key || undefined, mode: code ? roomMode : undefined,   // 10 Dec brainstorm 6 (client.js sends it once the server knows it)
    transport: devLagTransport(),
    onRank: (k) => { hud.showRank(k); acct.refresh(); },
    onLobby: (m) => {
      lobbyCode = m.code || null;
      // practice world (lobby warm-up): keep playing, show the queue status in the practice bar
      if (net && net.inMatch && net.welcome && net.welcome.pr) { hud.practiceInfo({ humans: m.n, max: m.max, secondsLeft: m.cd, roomCode: m.code, full: m.st === 'server-full' }); return; }
      inGame = false; phase = 'lobby'; hud.showLobby({ humans: m.n, max: m.max, secondsLeft: m.cd, roomCode: m.code, names: m.names, tiers: m.tiers });
    },
    onWelcome: (w) => {
      myId = w.id;
      mstat = newStats(); currentRoom = code || null; playSince = 0; musicFinale = false; musicPractice = !!w.pr;
      view.clear(); weapon.reset();
      view.setObjects(w.ob, w.seed);
      if (net.local && net.local.face) view.setCameraForward(net.local.face, 0);
      setRoster(w.ro);
      // blok C: match length from the server (welcome.cfg.matchLength), not the local CONFIG
      hud.showGame({ myId, roster: [...roster.values()], matchLength: w.cfg && w.cfg.matchLength, practice: !!w.pr });
      // A1: the UFO time follows from the seed + match length (same rule as the server sim)
      const ml = (w.cfg && w.cfg.matchLength) || CONFIG.match.length;
      hud.setUfo(ufoPlan(w.seed, { ...CONFIG, match: { ...CONFIG.match, length: ml }, tickRate: (w.cfg && w.cfg.tickRate) || CONFIG.tickRate }));
      if (!getSetting('tutorialDone', false)) hud.armTutorial();
      if (w.mode === 'zero' && w.pz) setTimeout(() => hud.moment(w.pz.id === myId ? 'PATIENT ZERO: infect them all!' : 'PATIENT ZERO: survive together!', CONFIG.teamColors[w.id === w.pz.id ? w.pz.zero : w.pz.surv]), 1500);   // 10 Dec brainstorm 6
      inGame = true;
    },
    onRoster: (ro) => setRoster(ro),
    onSnapshot: (snap, recvMs) => {
      if (phase !== 'play' && snap.phase === 'play') playSince = performance.now();
      phase = snap.phase;
      trackHp(snap);
      view.push(snap, recvMs);
      const st = view.stats();
      hud.update(snap, { myId, ping: Math.round(net.stats.pingMs || 0), fps: Math.round(st.fps || 0) });
      view.setPing(net.stats.pingMs || 0);
    },
    onEvent: (ev, snap) => juice(ev, snap),
    onEnd: (r) => {
      inGame = false; phase = 'ended'; musicHoldUntil = performance.now() + 4500;   // 11 Dec: let the win/lose jingle breathe
      const mine = (r.st || []).find((s) => s[0] === myId) || [];
      const myTeam = net.local ? net.local.team : -1;
      audio.play((r.ws && r.ws.length ? r.ws : [r.w]).includes(myTeam) ? 'win' : 'lose');
      hud.showEnd({ winner: r.w, winners: r.ws || [], reason: r.why, teamCounts: r.tc,
        me: { kills: mine[4] || 0, infections: mine[5] || 0, rescues: mine[6] || 0, ...endExtras(mine[4] || 0, mine[6] || 0) }, nextInSeconds: r.next,
        scoreboard: (r.st || []).map((x) => ({ name: x[1], team: x[2], kills: x[4] || 0, infections: x[5] || 0, rescues: x[6] || 0, me: x[0] === myId }))
          .sort((a, b) => (b.kills + b.infections + b.rescues) - (a.kills + a.infections + a.rescues)) });
    },
    onClose: () => { if (net !== client) return; inGame = false; hud.showStart({ lastName: getSetting('name', '') }); },
    onError: (m) => console.warn('server:', m && m.why),
  });
  net.connect();
}

// ---- music (11 Dec): which Suno loop should play now (audio.music ignores repeats, so this runs every frame)
let musicFinale = false, musicPractice = false, musicHoldUntil = 0;
function musicTick(now) {
  if (performance.now() < musicHoldUntil) { audio.music(null, { fade: 0.6 }); return; }
  if (!(net && inGame) || musicPractice) { audio.music('menu', { fade: 2 }); return; }
  if (musicFinale) audio.music('finale', { fade: 2.5, delay: 1.2 });   // after the Final Clash boom + horns
  else audio.music('match', { fade: 1.5 });
}

// ---- juice: hit shake, SPLIT! popups, the peace speech bubble ----
let lastSpeech = 0;
// position of a sound relative to the local player: distance (u) and stereo pan from the camera frame
const sndOpt = { pan: 0, dist: 0 };
function spatial(p) {
  sndOpt.pan = 0; sndOpt.dist = 0;
  const me = net && net.local;
  if (!p || !me || !me.p) return sndOpt;
  const q = me.p, d = Math.max(-1, Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2]));
  sndOpt.dist = Math.acos(d) * CONFIG.planet.radius;
  const f = lastFrame;
  if (f && sndOpt.dist > 0.5) {
    const tx = p[0] - q[0] * d, ty = p[1] - q[1] * d, tz = p[2] - q[2] * d;
    const x = tx * f.right[0] + ty * f.right[1] + tz * f.right[2], y = tx * f.forward[0] + ty * f.forward[1] + tz * f.forward[2];
    sndOpt.pan = Math.max(-1, Math.min(1, x / (Math.hypot(x, y) || 1)));
  }
  return sndOpt;
}
/** blok C: bearing (rad, 0 = camera forward, + = right) from the local player to unit position p, or null. */
function bearingTo(p) {
  const me = net && net.local, f = lastFrame;
  if (!p || !me || !me.p || !f) return null;
  const q = me.p, d = p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const tx = p[0] - q[0] * d, ty = p[1] - q[1] * d, tz = p[2] - q[2] * d;
  const x = tx * f.right[0] + ty * f.right[1] + tz * f.right[2], y = tx * f.forward[0] + ty * f.forward[1] + tz * f.forward[2];
  return Math.hypot(x, y) < 1e-6 ? null : Math.atan2(x, y);
}
const dmgIds = [];
// levendiger (6 Dec): damage numbers over enemies you hit. hp before this snapshot comes from the previous snapshot's rows
// (onSnapshot runs before the events); pellets / bursts in one snapshot add up to one number per target.
let hpPrev = new Map(), hpNow = new Map();
const hpChain = new Map(), dmgAcc = new Map();
let dmgFlushQueued = false;
function trackHp(snap) {
  const t = hpPrev; hpPrev = hpNow; hpNow = t; hpNow.clear(); hpChain.clear();
  for (const r of snap.players) hpNow.set(r[0], r[2]);
}
function flushDamage() {
  dmgFlushQueued = false;
  for (const [id, d] of dmgAcc) {
    const r = rowOf(net && net.latest, id);
    if (r && d >= 0.5) view.popup(String(Math.round(d)), [r[3], r[4], r[5]], d >= 30 ? '#ffd84a' : '#ffffff', 0.65, 'dmg');
  }
  dmgAcc.clear();
}
function noteDamage(ev) {
  const before = hpChain.has(ev.target) ? hpChain.get(ev.target) : hpPrev.has(ev.target) ? hpPrev.get(ev.target) : CONFIG.player.hp;
  hpChain.set(ev.target, ev.hp);
  const d = before - ev.hp;
  if (d > 0) { dmgAcc.set(ev.target, (dmgAcc.get(ev.target) || 0) + d); if (mstat) mstat.dmg += d; }
  if (!dmgFlushQueued) { dmgFlushQueued = true; queueMicrotask(flushDamage); }
}
const posOf = (snap, id) => { const r = rowOf(snap, id); return r ? [r[3], r[4], r[5]] : null; };
function sounds(ev, snap) {
  switch (ev.type) {
    case 'shot': {
      const r = rowOf(snap, ev.owner), weapon = r ? r[1] : undefined;
      if (ev.owner === myId) audio.play('shoot', { weapon, id: ev.owner });
      else { const o = spatial(posOf(snap, ev.owner)); audio.play('shootFar', { weapon, id: ev.owner, pan: o.pan, dist: o.dist }); }
      break;
    }
    case 'splash': audio.play('splash', spatial(posOf(snap, ev.by))); break;
    case 'hit': if (ev.by === myId) audio.play(ev.head ? 'headHit' : 'hit'); else if (ev.target === myId) audio.play('hurt'); break;   // 9 Dec S1: head hit
    case 'suppress': if (ev.id === myId && performance.now() - lastWhiz > 400) hud.suppress((ev.k != null ? ev.k : 0.6) * (quality.level >= 3 ? 0.5 : 1)); break;   // server event; skipped if the client zip already pulsed   // 9 Dec S1: server suppression (name agreed with the mechanics session)
    case 'ko': audio.play('ko', spatial(posOf(snap, ev.target))); audio.play('cocoon', spatial(posOf(snap, ev.target))); break;
    case 'converted': audio.play(ev.target === myId ? 'converted' : 'split', ev.target === myId ? undefined : spatial(posOf(snap, ev.target))); break;
    case 'rescued': audio.play('rescued', spatial(posOf(snap, ev.target))); break;
    case 'lastStand': {
      const me = net && net.local, r = rowOf(snap, ev.id);
      if (ev.id === myId || (me && r && r[1] === me.team)) audio.play('lastStand');
      break;
    }
    case 'objHit': { const o = net.objects && net.objects[ev.o]; audio.play('objHit', spatial(o && o.p)); break; }
    case 'objDestroyed': { const o = net.objects && net.objects[ev.o]; audio.play('objDestroyed', spatial(o && o.p)); break; }
    case 'jump': if (ev.id === myId) audio.play(ev.pad ? 'go' : 'jump'); break;
    case 'pickup': if (ev.id === myId) { audio.play('rescued'); if (ev.what === 'ufo') hud.hint('UFO crate!', 'Full health, shield and rapid fire for 12 seconds.'); } break;   // v7: reuse a bright sound until we have our own
    case 'beacon': audio.play('lastStand'); break;
    case 'bounty': if (ev.id === myId) audio.play('rescued'); break;   // A2: swarm bounty (+HP)
    case 'ufoArrive': audio.play('lastStand'); break;                                 // A1
    case 'savedBlast': audio.play('savedBlast', spatial(posOf(snap, ev.id))); break;  // B1
    case 'zone': audio.play('zone', { race: ev.team, ...spatial(posOf(snap, ev.id)) }); break;   // 8 Dec dash elements
    case 'gust': audio.play('gust', spatial(posOf(snap, ev.id))); break;
    case 'abduct': audio.play(ev.id === myId ? 'converted' : 'rescued', ev.id === myId ? undefined : spatial(posOf(snap, ev.id))); break;
    default: break;
  }
}

function juice(ev, snap) {
  hud.event(ev, { myId, nameOf, hpOf: (id) => { const r = rowOf(snap, id); return r ? r[2] : null; } });
  sounds(ev, snap);
  uxEvent(ev, snap);
  if (ev.type === 'hit' && ev.target === myId) {
    view.shake(0.32, 0.22);   // levendiger: was 0.25
    if (ev.by != null && ev.by !== myId) hud.damageFrom(ev.by, bearingTo(posOf(snap, ev.by)));   // blok C
  }
  if (ev.type === 'hit') {
    if (ev.by === myId && ev.target !== myId) { noteDamage(ev); view.shake(0.06, 0.08); }
    else hpChain.set(ev.target, ev.hp);
  }
  if (ev.type === 'ko' && ev.by === myId) view.shake(0.32, 0.22);   // levendiger: was 0.15
  if (ev.type === 'ko' && ev.by === myId && ev.target !== myId) audio.play('killConfirm');   // c1: server-confirmed kill
  // 6 Dec gamefeel: phone buzz + speed kick
  if (ev.type === 'hit' && ev.target === myId && ev.by !== myId) buzz(25);
  if (ev.type === 'ko' && ev.target === myId) buzz([60, 40, 120]);
  if (ev.type === 'ko' && ev.target === myId && ev.by != null && ev.by !== myId) view.focusOn(ev.by, 3);   // c3 killcam
  if (ev.type === 'jump' && ev.id === myId && ev.pad) { view.fovKick(14, -1); buzz(35); }
  if (ev.type === 'savedBlast') { const r = rowOf(snap, ev.id); if (r) { view.savedBlast([r[3], r[4], r[5]], r[1], CONFIG.savedBlast.radius); view.popup('SAVED!', [r[3], r[4], r[5]], '#b6ff7a', 1.0); } }   // B1
  // 10 Dec Final Clash: banner, UFO countdown off, and per KO how many rescues the cocoon has left
  // 10 Dec K1 overdrive / K2 evolution
  if (ev.type === 'overdrive') {
    const r = rowOf(snap, ev.id);
    if (r) { view.savedBlast([r[3], r[4], r[5]], r[1], 1.6); view.popup('OVERDRIVE', [r[3], r[4], r[5]], CONFIG.teamColors[r[1]], 1.0); audio.play('odOn', ev.id === myId ? undefined : spatial([r[3], r[4], r[5]])); }
    view.overdrive(ev.id, CONFIG.overdrive.duration);   // 10 Dec brainstorm 1: glow + aura for the whole duration
    if (ev.id === myId) { view.fovKick(8, -1); buzz(40); }
    if (ev.id === myId) hud.moment('OVERDRIVE! +' + Math.round((CONFIG.overdrive.damageMult - 1) * 100) + '% damage', CONFIG.teamColors[r ? r[1] : 0]);
  }
  // 10 Dec brainstorm 5/6: race skill, perk choice (all only when the server sends them)
  if (ev.type === 'raceSkill' || ev.type === 'skill') { view.skill(ev.id, ev.team, ev.p, ev.t); if (ev.id === myId) hud.skillUsed((CONFIG.raceSkill && CONFIG.raceSkill.cooldown) || 12); const r = rowOf(snap, ev.id); if (r) audio.play('skill', ev.id === myId ? undefined : spatial([r[3], r[4], r[5]])); }
  if (ev.type === 'perkOffer' && CONFIG.perks && CONFIG.perks.enabled && net.local && net.local.alive !== false) { perkPending = true; hud.perkOffer(perkOpts(), ev.n); input.touch.showPerks(true); audio.play('odReady'); }
  if (ev.type === 'perk' && ev.id === myId) { perkPending = false; hud.perkPicked(ev.k); input.touch.showPerks(false); audio.play('perk'); }
  if (ev.type === 'perkLost' && ev.id === myId) { if (perkPending) { perkPending = false; hud.perkOffer(null); input.touch.showPerks(false); } hud.tip('New race: your perks are gone', 2600); }
  if (ev.type === 'wallHit') audio.play('objHit');   // C3: a spore wall stopped a bullet (the impact itself shows as a hit spark)
  if (ev.type === 'glide') { view.glide(ev.id); if (ev.id === myId) audio.play('glide'); }   // 10 Dec brainstorm 5 (F4, only when switched on)
  if (ev.type === 'evolve') {
    const mine = net.local && net.local.team === ev.team;
    hud.moment((mine ? 'YOUR RACE EVOLVES' : CONFIG.teamNames[ev.team] + ' evolve') + ' · level ' + ev.level + (mine ? ': more damage, faster fire' : ''), CONFIG.teamColors[ev.team]);
    if (mine) audio.play('rescued');
  }
  if (ev.type === 'finalClash') { hud.clash(ev.left >= 0 ? 'Every cocoon can be rescued ' + ev.left + 'x more' : ''); audio.play('clash'); musicFinale = true; view.shake(0.4, 0.5); buzz([80, 60, 160]); }   // 10 Dec brainstorm 2
  if (ev.type === 'ufoCancel') hud.setUfo(null);
  if (ev.type === 'cocoonWear') {   // 10 Dec brainstorm 2: real cracks on the cocoon instead of the text (red = no rescue left)
    const r = rowOf(snap, ev.id);
    view.cocoonWear(ev.id, ev.max - ev.left, ev.left <= 0);
    if (r && ev.max - ev.left > 0) audio.play('crack', ev.id === myId ? undefined : spatial([r[3], r[4], r[5]]));
    if (ev.id === myId && ev.left <= 0) hud.tip('Your cocoon is cracked through: no more rescues', 3000);
  }
  if (ev.type === 'ufoArrive') { view.ufoArrive(ev.p, ev.t || 3); hud.setUfoTeam(ev.team); if (ev.ids && ev.ids.includes(myId)) hud.moment('THE UFO PICKS YOU!', '#b68cff'); }   // A1
  if (ev.type === 'abduct') {
    const r = rowOf(snap, ev.id);
    if (r) { view.beamHome([r[3], r[4], r[5]], ev.to); view.popup('HOME!', [r[3], r[4], r[5]], CONFIG.teamColors[ev.to], 1.2); }
    if (ev.id === myId) hud.moment('BEAMED HOME: you are ' + CONFIG.teamNames[ev.to] + ' again!', CONFIG.teamColors[ev.to]);
  }
  if (ev.type === 'bounty' && ev.id === myId) { const r = rowOf(snap, myId); if (r) view.popup('+' + CONFIG.swarm.bountyHp + ' HP', [r[3], r[4], r[5]], '#7dff9a', 0.9); }   // A2
  if (ev.type === 'converted') {
    const r = rowOf(snap, ev.target);
    if (r) view.popup('SPLIT!', [r[3], r[4], r[5]], CONFIG.teamColors[ev.to]);
    if (ev.by === myId && performance.now() - lastSpeech > 4000) {
      lastSpeech = performance.now();
      const f = view.cameraFrame(input.pointer);
      if (f.playerScreen) { hud.speech(PEACE_LINES[(ev.target * 7 + ev.to) % PEACE_LINES.length], f.playerScreen); audio.play('speech'); }
    }
  }
}

// ---- main loop: render every frame, input at a fixed 30 Hz ----
let acc = 0, last = 0, lastFrame = null, shownSpread = 0;
const ZOOM = { light: 1.3, frost: 2, sensExp: 0.85 };   // 9 Dec S2: magnification; look speed = (1/zoom)^sensExp (a bit faster than 1:1 feels right)
// 12 Dec mobile (Dennis: 'mikken en lopen tegelijk maakt het onspeelbaar'): touch fires by itself when an enemy is
// within TOUCH_AUTOFIRE.cone (rad from the crosshair) and range (u from the camera); the FIRE button still works.
const TOUCH_AUTOFIRE = { cone: 0.09, range: 34 };
let touchAutoFire = false;
const IDLE = { move: [0, 0, 0], aim: [0, 0, 1], pitch: 0, aimDist: 30, fire: false, dash: false, jump: false };
view.loop((now) => {
  const frame = view.cameraFrame(input.pointer);
  lastFrame = frame;
  const dtMs = last ? Math.min(250, now - last) : 0;
  acc += dtMs;
  last = now;
  while (acc >= TICK_MS) {
    acc -= TICK_MS;
    if (net && inGame && net.inMatch) {
      // v4: input.sample turns the crosshair hit into pitch + aimDist (convergence, docs/sim-api.md v4)
      const cmd = phase === 'play' ? input.sample(frame, net.local ? net.local.team : -1) : IDLE;   // v5: team -> gravity compensation
      if (touchAutoFire && phase === 'play' && cmd !== IDLE) cmd.fire = true;   // 12 Dec mobile: auto-fire on an enemy in the crosshair
      if (hud.setOutOfRange) hud.setOutOfRange(!!cmd.outOfRange);
      if (phase === 'play' && cmd.move && Math.hypot(cmd.move[0], cmd.move[1], cmd.move[2]) > 0.3) hud.tutorialSignal('moved');
      net.sendInput({ move: cmd.move, aim: cmd.aim, pitch: cmd.pitch || 0, fire: cmd.fire, dash: cmd.dash, jump: cmd.jump, od: !!cmd.od, perk: cmd.perk || 0, skill: !!cmd.skill, aimDist: cmd.aimDist, assist: settings.aimAssist !== false });   // 8 Dec: back on for mouse too (Dennis 7 Dec: 'mikhulp ook op pc standaard aan'; reconfirmed 8 Dec)
      // same trigger / spread rules as the sim, on the predicted local player: flash, kick and crosshair react at once
      const me = net.local;
      const shots = weapon.tick(cmd, me, phase);
      if (shots > 0 && me) {
        const wp = weapon.weapon(me.team);
        view.localShot(me, cmd.aimDist, me.team, weapon.spread);
        view.kick(wp.recoilPitch * shots);
        hud.fired();
        hud.tutorialSignal('shot');
      }
    }
  }
  // crosshair opens with the estimated spread (smoothed a little so a shot reads as a quick bloom)
  const target = net && inGame && phase === 'play' && net.local && net.local.alive !== false ? weapon.spread : 0;
  shownSpread += (target - shownSpread) * (1 - Math.exp(-dtMs / 40));
  hud.setSpread(shownSpread, view.zoom === 1 ? view.CAM.fov : 2 * Math.atan(Math.tan(view.CAM.fov * Math.PI / 360) / view.zoom) * 180 / Math.PI);   // 9 Dec S2: crosshair follows the zoom
  const wantMenu = !inGame && (!net || phase !== 'ended');
  musicTick(now);
  if (wantMenu !== view.menuOn) { if (wantMenu) enterMenu(); else view.setMenu(false); }
  view.frame(now, myId, net && inGame ? net.local : null, acc / TICK_MS);   // 7 Dec: tick fraction -> smooth own figure
  // pointer lock only while playing; HUD feedback for the crosshair and the radar strip
  const playing = !!(net && inGame && phase === 'play');
  {   // 9 Dec S2 light zoom (Dennis: "alles"): right mouse / LT, camera only (no spread / speed / server change)
    const me = net && net.local, on = playing && me && me.alive !== false && input.zoomHeld;
    homeCheck(performance.now());   // 10 Dec brainstorm 5: home turf notice
    view.setZoom(on ? (weapon.weapon(me.team).name === 'Frost Rifle' ? ZOOM.frost : ZOOM.light) : 1);
    input.setLookScale(Math.pow(1 / view.zoom, ZOOM.sensExp));
  }
  if (input.lockEnabled !== playing) input.lockEnabled = playing;
  input.touch.setActive(playing);   // 11 Dec mobile: on-screen stick + buttons only while playing
  feel(now, dtMs, playing);
  hud.setPointerLocked(!!input.locked);
  if (net && inGame) qualityFrame(now);
  if (playing && net.latest && hud.damageIds(dmgIds).length) for (const id of dmgIds) hud.damageAim(id, bearingTo(posOf(net.latest, id)));
  if (playing) {
    const ci = view.crosshairInfo();
    input.setTouchAssist(IS_TOUCH ? ci : null);   // 12 Dec mobile aim help
    touchAutoFire = IS_TOUCH && ci.assistOn && Math.hypot(ci.assistYaw, ci.assistPitch) < TOUCH_AUTOFIRE.cone && ci.assistDist < TOUCH_AUTOFIRE.range;
    let team;
    if (ci.targetType === 'player' && net.latest) { const r = rowOf(net.latest, ci.targetId); team = r ? r[1] : undefined; }
    hud.setCrosshairTarget({ targetType: ci.targetType, team });
    if (now - lastRadar > 100) { lastRadar = now; const rl = radarList(frame); hud.radar(rl); const bh = beaconHud(frame); hud.minimap(rl, bh); hud.objective(bh, buffsOf()); uxTick(frame, bh, now); }
    // UX fase 2: reload ring for weapons with a noticeable cooldown
    const me = net.local;
    if (me && me.team >= 0) {
      const wp = weapon.weapon(me.team), cd = Math.max(wp.fireCooldown, (wp.burst - 1) * wp.burstGap);
      hud.setReload(cd >= 0.4 ? weapon.fireCd / cd : null);
    }
  } else hud.setReload(null);
});

// radar: bearing of every player relative to the camera yaw (computed on the sphere's tangent plane)
let lastRadar = 0;
const radarOut = [], radarPool = [];   // pooled marker objects: no new objects/arrays per player per call
/** v7: beacon line for the HUD (owner/capture from the beacon object's hp code, bearing + distance from me). */
let beaconIdx = -2;
function beaconHud(f) {
  const objs = net && net.objects, me = net && net.local;
  if (!objs || !me || !me.p) return null;
  if (beaconIdx === -2 || !objs[beaconIdx] || objs[beaconIdx].kind !== 'beacon') beaconIdx = objs.findIndex((o) => o.kind === 'beacon');
  const o = objs[beaconIdx];
  if (!o) return null;
  const inf = beaconInfo(o.hp), p = me.p, q = o.p;
  const d = Math.max(-1, Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2]));
  const tx = q[0] - p[0] * d, ty = q[1] - p[1] * d, tz = q[2] - p[2] * d;
  const bearing = Math.hypot(tx, ty, tz) < 1e-9 ? null : Math.atan2(tx * f.right[0] + ty * f.right[1] + tz * f.right[2], tx * f.forward[0] + ty * f.forward[1] + tz * f.forward[2]);
  return { ...inf, bearing, dist: Math.acos(d) * CONFIG.planet.radius };
}
function buffsOf() {
  const r = net && net.latest && rowOf(net.latest, myId);
  const own = net.latest.own, odCfg = CONFIG.overdrive && CONFIG.overdrive.enabled;   // 10 Dec K1: overdrive bar
  return r ? { shield: (r[9] & 64) !== 0, rapid: (r[9] & 128) !== 0, od: odCfg && own ? own.od : null, odOn: !!(odCfg && own && own.odOn) } : null;
}
function radarList(f) {
  radarOut.length = 0;
  const me = net.local, snap = net.latest;
  if (!me || !me.p || !snap) return radarOut;
  const R = CONFIG.planet.radius, p = me.p, fw = f.forward, rt = f.right;
  const swarm = swarmTeam(snap.teamCounts, CONFIG);   // A2: swarm members always on the radar (any distance)
  for (const r of snap.players) {
    if (r[0] === myId) continue;
    const qx = r[3], qy = r[4], qz = r[5];
    const d = Math.max(-1, Math.min(1, p[0] * qx + p[1] * qy + p[2] * qz));
    const dist = Math.acos(d) * R;
    // direction toward q in my tangent plane
    const tx = qx - p[0] * d, ty = qy - p[1] * d, tz = qz - p[2] * d;
    const bearing = Math.atan2(tx * rt[0] + ty * rt[1] + tz * rt[2], tx * fw[0] + ty * fw[1] + tz * fw[2]);
    const m = radarPool[radarOut.length] || (radarPool[radarOut.length] = { id: 0, team: 0, bearing: 0, dist: 0, ally: false, infected: false, swarm: false });
    m.id = r[0]; m.team = r[1]; m.bearing = bearing; m.dist = dist; m.ally = r[1] === me.team; m.infected = (r[9] & 1) !== 0;
    m.swarm = r[1] === swarm && r[1] !== me.team && !m.infected;
    radarOut.push(m);
  }
  return radarOut;
}

// ================= 6 Dec gamefeel (Claude): terrain, speed, tension, phone buzz =================
// Dennis: "Meer foefjes voor gamefeel?" -> B, C, D, E. All client-side.
const TOUCH = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
/** E: short vibration on touch phones (Android; iOS has no navigator.vibrate). Respects mute. */
function buzz(pattern) {
  if (!TOUCH || !navigator.vibrate || settings.muted) return;
  try { navigator.vibrate(pattern); } catch (e) { /* not allowed before a tap */ }
}
const STEP_SND = [null, 'stepWater', 'stepIce', 'sizzle'];
view.onStep = (srf, x, y, z, isLocal, kind) => {   // B: footsteps / landings / bullet impacts on water, ice, lava
  const n = STEP_SND[srf];
  if (!n || !net || !inGame) return;
  if (isLocal) { audio.play(n, { gain: kind === 1 ? 1 : 0.55, pitch: kind === 1 ? 0.8 : 1 }); return; }
  const l = Math.hypot(x, y, z) || 1, o = spatial([x / l, y / l, z / l]);
  if (o.dist < 14) audio.play(n, { pan: o.pan, dist: o.dist, gain: kind === 2 ? 0.8 : 0.4 });
};
const IMP_SND = ['impSpore', 'impIce', 'impFire', 'impSand', 'impPetal'];
// 9 Dec S1: an enemy projectile zipped past close by: a zip in that ear + a suppression pulse
let lastWhiz = -1e9;
view.onWhiz = (pan, k) => { lastWhiz = performance.now(); audio.play('whiz', { pan, gain: 0.45 + 0.55 * k }); hud.suppress((0.3 + 0.5 * k) * (quality.level >= 3 ? 0.5 : 1)); };   // lowest quality: a lighter pulse
view.onImpact = (team, x, y, z, kind) => {   // 6 Dec "echte elementen": impact sound per element
  const n = IMP_SND[team];
  if (!n || !net || !inGame) return;
  const l = Math.hypot(x, y, z) || 1, o = spatial([x / l, y / l, z / l]);
  if (o.dist < 24) audio.play(n, { pan: o.pan, dist: o.dist, gain: kind === 2 ? 0.85 : 0.6 });
};
const gf = { dash: 0, lava: false, lavaT: 0, beatT: 0, mood: 0, burnHint: false };
function feel(now, dtMs, playing) {
  const dt = dtMs / 1000, me = net && net.local;
  const row = me && net.latest ? rowOf(net.latest, myId) : null;
  const alive = !!(playing && me && me.alive !== false && !(row && (row[9] & 1)));
  // C: dash widens the view for a moment; speed lines follow the FOV kick
  const dashT = alive ? me.dashT || 0 : 0;
  if (dashT > 0 && gf.dash <= 0) view.fovKick(9, 0.3);
  gf.dash = dashT;
  hud.speed(playing ? Math.max(0, (view.fovBoost - 3) / 9) : 0);
  // B: lava edge, hint once, hiss
  const lava = alive && view.localSurface === 3;
  if (lava !== gf.lava) {
    gf.lava = lava; hud.burn(lava);
    if (lava) { buzz(15); gf.lavaT = 0; if (!gf.burnHint) { gf.burnHint = true; hud.hint("You're burning!", 'Lava hurts (never below 1 HP). Get out!'); } }
  }
  if (lava && (gf.lavaT -= dt) <= 0) { gf.lavaT = 0.45; audio.play('sizzle', { gain: 0.8 }); }
  // D: low HP heartbeat + greyer, darker picture
  const hp = alive ? me.hp : CONFIG.player.hp;
  const low = alive && hp > 0 && hp <= 30;
  if (low && (gf.beatT -= dt) <= 0) { gf.beatT = hp <= 15 ? 0.68 : 0.9; audio.play('heartbeat'); }
  if (!low) gf.beatT = 0;
  const want = low ? 0.35 + 0.65 * (1 - hp / 30) : 0;
  gf.mood += (want - gf.mood) * (1 - Math.exp(-4 * dt));
  if (gf.mood < 0.005 && want === 0) gf.mood = 0;
  view.mood(gf.mood);
}

// ================= UX fasen 1-4 (6 Dec, Claude) =================
const arrowOf = (b) => (b == null ? '' : Math.abs(b) < 0.35 ? '\u25B2' : b > 0 ? '\u25B6' : '\u25C0');
const hintsSeen = getSetting('hintsSeen', {}) || {};
function showHint(key) {
  if (hintsSeen[key] || !HINTS[key]) return false;
  hintsSeen[key] = true; setSetting('hintsSeen', hintsSeen);
  hud.hint(HINTS[key][0], HINTS[key][1]);
  lastHintAt = performance.now();
  return true;
}
let lastSwarm = -1;   // A2
/** Every 100 ms while playing: one-time hints, cocoon help, team goal line. */
function uxTick(f, bh, now) {
  const me = net && net.local, snap = net && net.latest, objs = net && net.objects;
  if (!me || !me.p || !snap) return;
  const R = CONFIG.planet.radius, p = me.p, myRow = rowOf(snap, myId), myTeam = me.team;
  const meInf = !!(myRow && (myRow[9] & 1));
  // hints: not in the first 5 s (race card), max one per 8 s
  if (objs && playSince && now - playSince > 5000 && now - lastHintAt > 8000 && !meInf) {
    const myBase = CONFIG.baseKinds && CONFIG.baseKinds[myTeam];
    for (const o of objs) {
      if (!o || !o.p) continue;
      const k = o.kind;
      const key = k && k.startsWith('pu_') ? 'pickup' : k === 'jump_pad' ? 'pad' : k === 'beacon' ? 'beacon' : k === myBase ? 'base' : null;
      if (!key || hintsSeen[key] || (key === 'pickup' && !(o.hp > 0))) continue;
      const d = Math.acos(Math.max(-1, Math.min(1, p[0] * o.p[0] + p[1] * o.p[1] + p[2] * o.p[2]))) * R;
      if (d < (key === 'beacon' ? 16 : key === 'base' ? 12 : 9) && showHint(key)) break;
    }
  }
  // allies: nearest standing one (cocoon help) and nearest one in a cocoon (goal)
  let nearAlly = null, nearCocoon = null, cocoonBearing = null;
  for (const m of radarOut) {
    if (!m.ally) continue;
    if (m.infected) { if (!nearCocoon || m.dist < nearCocoon.dist) { nearCocoon = m; cocoonBearing = m.bearing; } }
    else if (!nearAlly || m.dist < nearAlly.dist) nearAlly = m;
  }
  if (meInf) hud.cocoonHelp(nearAlly && nearAlly.dist < 40 ? nearAlly.dist : null);
  // team goal (one line, most urgent first)
  const tc = snap.teamCounts || [], mine = tc[myTeam] | 0, most = Math.max(...tc.map((x) => x | 0));
  const col = CONFIG.teamColors, nm = CONFIG.teamNames;
  // A2 (8 Dec): announce a new swarm once
  const swarmNow = swarmTeam(tc, CONFIG);
  if (swarmNow !== lastSwarm) {
    if (swarmNow >= 0 && phase === 'play') hud.moment(swarmNow === myTeam ? 'YOU ARE THE SWARM!' : nm[swarmNow].toUpperCase() + ' SWARM!', col[swarmNow]);
    lastSwarm = swarmNow;
  }
  let g = null, gc = '#fff';
  if (meInf) g = null;
  else if (nearCocoon && nearCocoon.dist < 25) { g = 'Rescue your teammate: shoot the cocoon ' + arrowOf(cocoonBearing) + ' ' + Math.round(nearCocoon.dist) + ' m'; gc = '#b6ff7a'; if (!hintsSeen.rescue && now - lastHintAt > 8000) showHint('rescue'); }
  else if (mine > 0 && mine <= 2 && most > mine) { g = 'Only ' + mine + ' of you left: stick together and rescue each other'; gc = '#ffb43a'; }
  else if (swarmNow >= 0 && swarmNow !== myTeam) { g = 'The ' + nm[swarmNow] + ' swarm is too big: KO one for +' + CONFIG.swarm.bountyHp + ' HP'; gc = col[swarmNow]; }   // A2
  else if (swarmNow >= 0 && swarmNow === myTeam) { g = 'You are the swarm: everyone hunts you. Stay together!'; gc = col[myTeam]; }
  else if (bh && bh.owner !== myTeam) { g = bh.owner >= 0 ? 'Take the tower back from the ' + nm[bh.owner] + ' ' + arrowOf(bh.bearing) + ' ' + Math.round(bh.dist) + ' m' : 'The tower is free: take it for +10% damage ' + arrowOf(bh.bearing) + ' ' + Math.round(bh.dist) + ' m'; gc = bh.owner >= 0 ? col[bh.owner] : '#ffffff'; }
  else if (bh && bh.owner === myTeam) { g = 'You hold the tower: take enemies down, they become ' + nm[myTeam]; gc = col[myTeam]; }
  hud.goal(g, gc);
}
/** Events -> streaks + match stats. */
function uxEvent(ev, snap) {
  if (!mstat) return;
  if (ev.type === 'ko' && ev.target === myId) mstat.streak = 0;
  if (ev.type === 'ko' && ev.by === myId && ev.target !== myId) {
    const now = performance.now();
    mstat.streak = now - mstat.lastKo < 12000 ? mstat.streak + 1 : 1;
    mstat.lastKo = now; mstat.best = Math.max(mstat.best, mstat.streak);
    const c = CONFIG.teamColors[net && net.local ? net.local.team : 0];
    if (mstat.streak === 2) hud.moment('DOUBLE!', c);
    else if (mstat.streak === 3) hud.moment('TRIPLE!', c);
    else if (mstat.streak >= 4) hud.moment('UNSTOPPABLE! x' + mstat.streak, c);
  }
  if (ev.type === 'hit' && ev.target === myId && ev.by != null && ev.by !== myId) {
    const r = rowOf(snap, ev.by); hud.hurt(r ? CONFIG.teamColors[r[1]] : null);
  }
  if (ev.type === 'pickup' && ev.id === myId) mstat.pickups++;
  if (ev.type === 'jump' && ev.pad && ev.id === myId) mstat.pads++;
  if (ev.type === 'converted' && ev.target === myId) mstat.races++;
}
/** End screen: title, 3 highlights, personal records (localStorage). */
function endExtras(kills, rescues) {
  const s = mstat || newStats(), dmg = Math.round(s.dmg);
  const rec = getSetting('records', {}) || {};
  const isRec = (k, v) => { const r = v > 0 && v > (rec[k] || 0); if (r) rec[k] = v; return r; };
  const all = [
    { k: 'dmg', value: String(dmg), label: 'damage dealt', n: dmg, record: isRec('dmg', dmg) },
    { k: 'kills', value: String(kills), label: 'cocooned', n: kills, record: isRec('kills', kills) },
    { k: 'rescues', value: String(rescues), label: 'rescued', n: rescues, record: isRec('rescues', rescues) },
    { k: 'best', value: String(s.best), label: 'best streak', n: s.best, record: isRec('best', s.best) },
    { k: 'pickups', value: String(s.pickups), label: 'power-ups', n: s.pickups, record: false },
    { k: 'races', value: String(s.races + 1), label: s.races ? 'races played' : 'race played', n: s.races, record: false },
  ];
  setSetting('records', rec);
  const pick = [all[0], all[1]];
  const third = rescues > 0 ? all[2] : s.best >= 2 ? all[3] : s.pickups > 0 ? all[4] : all[5];
  pick.push(third);
  for (const h of all) if (h.record && !pick.includes(h)) pick.push(h);
  const title = kills >= 5 ? 'Cocoon King' : rescues >= 2 ? 'Lifesaver' : dmg >= 300 ? 'Damage Machine' : s.best >= 3 ? 'On a Roll'
    : s.pickups >= 3 ? 'Collector' : s.races >= 2 ? 'Shapeshifter' : s.pads >= 3 ? 'Jump Pad Pilot' : 'Peaceful Visitor';
  return { title: 'Your title: ' + title, highlights: pick, room: currentRoom, ranked: !currentRoom && !!acct.key };
}

// test handle (devtools / automated checks only)
// 6 Dec: halfway through the match a UFO lowers one supply crate (sim: pu_ufo); tell everyone and point the way
view.onUfoDrop = (u) => {
  if (phase !== 'play') return;
  audio.play('lastStand');
  const me = net && net.local;
  let where = '';
  if (me && me.p) {
    const d = Math.acos(Math.max(-1, Math.min(1, me.p[0] * u[0] + me.p[1] * u[1] + me.p[2] * u[2]))) * CONFIG.planet.radius;
    where = ` It landed ${Math.round(d)} m from you: look for the beam.`;
  }
  hud.hint('UFO drop!', 'A supply crate is coming down. Grab it first: full health, shield and rapid fire.' + where);
};
window.__outbreak = { get net() { return net; }, view, hud, input, audio, weapon, get myId() { return myId; }, quality, get settings() { return settings; }, get stats() { return mstat; }, juice };
