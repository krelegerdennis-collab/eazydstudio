// Outbreak client: account, friends, invites and leaderboard (talks to server/api.js). Written by Claude (AI), 6 Dec.
// The account key lives in localStorage ('outbreak.acc'). It is the only login: whoever has it, is you.
// Polls /api/me every 15 s while the page is visible, so friends' status and invites stay fresh.

const KEY = 'outbreak.acc';
const POLL_MS = 15000;

/** ws(s)://host/ws -> http(s)://host */
export function apiBaseFrom(wsUrl) {
  try { const u = new URL(wsUrl); return (u.protocol === 'wss:' ? 'https://' : 'http://') + u.host; } catch { return ''; }
}

export const ERR_TEXT = {
  'name-taken': 'That name is taken. Pick another one.',
  'bad-name': 'Pick a name of at least 2 letters.',
  'too-many-accounts': 'Too many new accounts from your network. Try again later.',
  'not-found': 'No player with that friend code.',
  self: 'That is your own code.',
  already: 'You are already friends.',
  pending: 'Request already sent.',
  limit: 'Your friends list is full.',
  'not-friends': 'You can only invite friends.',
  'no-account': 'That account key does not work.',
  offline: 'Cannot reach the server right now.',
};

export function createAccount({ apiBase, storage = (typeof localStorage !== 'undefined' ? localStorage : null), onChange = () => {} } = {}) {
  let key = null;
  try { key = storage && storage.getItem(KEY); } catch { /* blocked storage */ }
  let state = { me: null, friends: [], incoming: [], outgoing: [], invites: [], online: false };
  let timer = 0, busy = false;
  const dismissed = new Set();   // invites the player closed or used: hidden until they expire on the server

  async function call(method, path, body) {
    try {
      const r = await fetch(apiBase + path, { method, headers: { 'content-type': 'application/json', ...(key ? { authorization: 'Bearer ' + key } : {}) },
        body: body ? JSON.stringify(body) : undefined });
      const j = await r.json().catch(() => ({}));
      return { status: r.status, ...j };
    } catch { return { status: 0, err: 'offline' }; }
  }
  const save = (k) => { key = k; try { if (k) storage.setItem(KEY, k); else storage.removeItem(KEY); } catch { /* ignore */ } };
  const apply = (j) => {
    if (j && j.me) state = { me: j.me, friends: j.friends || [], incoming: j.incoming || [], outgoing: j.outgoing || [], invites: (j.invites || []).filter((i) => !dismissed.has(i.from + ':' + i.code)), online: true };
    onChange(state);
  };

  const acc = {
    get key() { return key; },
    get state() { return state; },
    /** Refresh from the server. A 401 means the key is gone (database reset): forget it. */
    async refresh() {
      if (!key || busy) { onChange(state); return state; }
      busy = true;
      const j = await call('GET', '/api/me');
      busy = false;
      if (j.status === 401) { save(null); state = { ...state, me: null, friends: [], incoming: [], outgoing: [], invites: [] }; }
      else if (j.status === 0 || j.status >= 500) state = { ...state, online: false };
      apply(j.me ? j : null);
      return state;
    },
    /** Make sure we have an account with this name. Returns {ok} or {err}. Offline: {ok, guest:true}. */
    async ensure(name) {
      if (!key) {
        const j = await call('POST', '/api/register', { name });
        if (j.status === 0 || j.status >= 500) return { ok: true, guest: true };
        if (j.err) return { err: j.err };
        save(j.key); apply(j); return { ok: true, created: true };
      }
      if (!state.me) await acc.refresh();
      if (!key) return acc.ensure(name);           // key was refused: start over
      if (state.me && name && name.toLowerCase() !== state.me.name.toLowerCase()) {
        const j = await call('POST', '/api/rename', { name });
        if (j.err && j.status) return { err: j.err };
        apply(j);
      }
      return { ok: true };
    },
    async addFriend(code) { const j = await call('POST', '/api/friend/add', { code }); acc.refresh(); return j; },
    async respond(id, yes) { const j = await call('POST', '/api/friend/respond', { id, accept: !!yes }); acc.refresh(); return j; },
    async remove(id) { const j = await call('POST', '/api/friend/remove', { id }); acc.refresh(); return j; },
    async invite(id, code) { return call('POST', '/api/invite', { to: id, code }); },
    async top() { const j = await call('GET', '/api/top'); return j.top || []; },
    /** Log in with a key from another device. */
    async restore(k) {
      const old = key; save(String(k || '').trim());
      const j = await call('GET', '/api/me');
      if (!j.me) { save(old); return { err: j.status === 0 ? 'offline' : 'no-account' }; }
      apply(j); return { ok: true };
    },
    dismissInvite(from, code) { dismissed.add(from + ':' + code); state = { ...state, invites: state.invites.filter((i) => !(i.from === from && i.code === code)) }; onChange(state); },
    start() {
      acc.refresh();
      clearInterval(timer);
      timer = setInterval(() => { if (typeof document === 'undefined' || document.visibilityState === 'visible') acc.refresh(); }, POLL_MS);
    },
  };
  return acc;
}
