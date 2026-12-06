// Outbreak: which game server does the client talk to? Written by Claude (AI), Netcode Engineer.
//   import { serverUrl } from './net/endpoint.js';  const url = serverUrl();
// Order (first match wins):
//   1. ?server=ws://host:port/ws  (or wss://) in the page URL: for tests. Only ws:/wss: URLs are accepted.
//   2. <meta name="outbreak-server" content="wss://..."> in index.html: tools/build_itch.py writes this
//      into the itch.io build (DEFAULT_REMOTE).
//   3. Page served from itch.io (*.itch.zone / *.itch.io) or from file://: DEFAULT_REMOTE.
//   4. Otherwise same-origin: ws(s)://<this host>/ws (local dev: node server/server.js serves the client).
export const DEFAULT_REMOTE = 'wss://outbreak-server.fly.dev/ws';

function validWs(u) {
  try {
    const x = new URL(u);
    return (x.protocol === 'ws:' || x.protocol === 'wss:') ? x.href : null;
  } catch { return null; }
}

/** Resolve the WebSocket URL. `loc` and `doc` are injectable for tests (default: window.location / document). */
export function serverUrl(loc = (typeof location !== 'undefined' ? location : null), doc = (typeof document !== 'undefined' ? document : null)) {
  if (!loc) return DEFAULT_REMOTE;
  const q = new URLSearchParams(loc.search || '').get('server');
  if (q) { const v = validWs(q); if (v) return v; console.warn('[net] ignored invalid ?server=', q); }
  const meta = doc && doc.querySelector ? doc.querySelector('meta[name="outbreak-server"]') : null;
  if (meta && meta.content) { const v = validWs(meta.content); if (v) return v; }
  const host = (loc.hostname || '').toLowerCase();
  if (loc.protocol === 'file:' || host.endsWith('.itch.zone') || host.endsWith('.itch.io') || host === 'itch.io') return DEFAULT_REMOTE;
  return `${loc.protocol === 'https:' ? 'wss' : 'ws'}://${loc.host}/ws`;
}
