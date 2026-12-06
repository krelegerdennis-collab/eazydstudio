// Outbreak: transport abstraction. Written by Claude (AI), Netcode Engineer.
// A transport is a tiny object:
//   { connect(url), send(data /* string | Uint8Array */), close(),
//     onOpen: () => {}, onMessage: (data /* string | Uint8Array */) => {}, onClose: (info) => {},
//     get open(): boolean, bytesIn, bytesOut }
// The WebSocket version works in the browser (global WebSocket) and in Node (pass the `ws` package's
// WebSocket class as `WebSocketImpl`). Later a Steam (SteamNetworkingSockets) transport can implement
// the same interface without touching client.js.

export function createWebSocketTransport({ WebSocketImpl } = {}) {
  const WS = WebSocketImpl || (typeof WebSocket !== 'undefined' ? WebSocket : null);
  if (!WS) throw new Error('No WebSocket implementation available');
  let ws = null;
  const t = {
    onOpen: () => {},
    onMessage: () => {},
    onClose: () => {},
    bytesIn: 0,
    bytesOut: 0,
    get open() { return !!ws && ws.readyState === 1; },
    connect(url) {
      ws = new WS(url);
      ws.binaryType = 'arraybuffer';
      ws.onopen = () => t.onOpen();
      ws.onmessage = (ev) => {
        let d = ev.data;
        if (typeof d === 'string') { t.bytesIn += d.length; t.onMessage(d); return; }
        if (d instanceof ArrayBuffer) d = new Uint8Array(d);
        else if (ArrayBuffer.isView(d)) d = new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
        t.bytesIn += d.byteLength;
        t.onMessage(d);
      };
      ws.onclose = (ev) => { t.onClose({ code: ev.code, reason: ev.reason }); };
      ws.onerror = () => {}; // onclose follows
      return t;
    },
    send(data) {
      if (!ws || ws.readyState !== 1) return false;
      t.bytesOut += typeof data === 'string' ? data.length : data.byteLength;
      ws.send(data);
      return true;
    },
    close() { if (ws) { try { ws.close(); } catch { /* ignore */ } } },
  };
  return t;
}
