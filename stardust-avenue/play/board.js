// Daily run + online scoreboard (server: server/leaderboard, a Cloudflare Worker with D1).
// The board shows generated names only; the player's key is random and stays on this device.
export const BOARD_URL = 'https://stardust-avenue-leaderboard.eazydstudio.workers.dev';
// local test builds write under version 9999, so tests never reach the real board
export const RULES = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? '9999' : '1';   // bump when the daily rules change
export const FIRST = ["Swift","Brave","Cosmic","Golden","Silent","Wild","Lucky","Neon","Solar","Lunar","Turbo","Stellar","Rogue","Bright","Quiet","Mighty"];
export const SECOND = ["Comet","Lion","Nova","Orbit","Pilot","Ranger","Meteor","Nebula","Fox","Wolf","Hawk","Starborn","Drifter","Rocket","Phoenix","Voyager"];
export const DAILY_CHARS = ['leo', 'vega', 'atlas', 'nyx'];

export const today = () => new Date().toISOString().slice(0, 10);   // UTC, the same day for everyone
export function seedOf(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
export function seeded(seed) {   // mulberry32
  let s = seed | 0;
  return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
export const dailyChar = day => DAILY_CHARS[seedOf('stardust-char-' + day) % DAILY_CHARS.length];
export const scoreOf = (kills, secs, won) => kills * 10 + Math.floor(secs) * 5 + (won ? 1000 : 0);
export const nameOf = n => `${FIRST[n[0]]} ${SECOND[n[1]]} ${n[2]}`;

// crypto, not Math.random: Math.random is seeded during a daily run
const rnd = n => crypto.getRandomValues(new Uint32Array(1))[0] % n;
export function me(SAVE) {
  if (!SAVE.board || !/^[0-9a-f]{32}$/.test(SAVE.board.secret)) {
    const b = crypto.getRandomValues(new Uint8Array(16));
    SAVE.board = { secret: [...b].map(x => x.toString(16).padStart(2, '0')).join(''), name: [rnd(16), rnd(16), 1 + rnd(99)], best: {} };
  }
  SAVE.board.best = SAVE.board.best || {};
  return SAVE.board;
}
export function newName(SAVE) { me(SAVE).name = [rnd(16), rnd(16), 1 + rnd(99)]; }

async function call(path, opts) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 8000);
  try { const r = await fetch(BOARD_URL + path, { ...opts, signal: ctl.signal }); const d = await r.json(); return r.ok ? d : { error: d.error || 'server' }; }
  catch (e) { return { error: 'offline' }; }
  finally { clearTimeout(t); }
}
export function submitRun(SAVE, day, kills, secs, won) {
  const p = me(SAVE);
  return call('/v1/scores', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ day, version: RULES, secret: p.secret, name: p.name, kills, secs: Math.floor(secs), won }) });
}
export function fetchBoard(SAVE, day) {
  return call(`/v1/scores?day=${day}&version=${RULES}&player=${me(SAVE).secret}`);
}
// small HTML table for the hub and the end screens
export function boardHtml(d, myName) {
  if (!d || d.error) return `<p class="bmsg">${d && d.error === 'offline' ? 'Scoreboard offline. Try again later.' : 'Scoreboard not available right now.'}</p>`;
  if (!d.top.length) return '<p class="bmsg">No scores yet today. Be the first!</p>';
  const rows = d.top.map(r => `<li class="${r.name === myName ? 'me' : ''}"><span>${r.rank}</span><b>${r.name}</b><em>${r.won ? '★ ' : ''}${r.kills} kills · ${Math.floor(r.secs / 60)}:${String(r.secs % 60).padStart(2, '0')}</em><i>${r.score}</i></li>`).join('');
  const you = d.you && d.you.rank > d.top.length ? `<li class="me"><span>${d.you.rank}</span><b>${myName}</b><em></em><i>${d.you.score}</i></li>` : '';
  return `<ol class="blist">${rows}${you}</ol><p class="bmsg">${d.players} player${d.players === 1 ? '' : 's'} today</p>`;
}
