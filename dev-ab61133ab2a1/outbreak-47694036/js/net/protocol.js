// Outbreak: wire protocol shared by server and client. Written by Claude (AI), Netcode Engineer.
// DOM-free and Node-free (only typed arrays), so it runs in the browser and in Node.
//
// Two kinds of frames:
//  - BINARY (hot path): input (client -> server, 30 Hz) and snap (server -> client, 20 Hz).
//    First byte is the type code. Little-endian.
//  - TEXT (JSON, rare): every other message. Field `t` is the type, keys are short.
//
// Client -> server (text)
//   {t:'h', n:name, tok?:reconnectToken, code?:roomCode, v:PROTOCOL_VERSION}   hello / join queue
//   {t:'p', c:clientTimeMs}                                                    ping
// Client -> server (binary)
//   input: u8 'I' | u32 seq | i16x3 move | i16x3 aim | i16 pitch*10000 | u8 flags(1 hasMove,2 hasAim,4 fire,8 dash,
//          16 jump,32 hasAimDist) | u16 aimDist*100 (1..90 u; omitted from the cmd when flag 32 is off)
//
// Server -> client (text)
//   {t:'l', st:'queue', n:humansInRoom, max, cd:secondsToStart|null, code|null, names:[..]}  lobby
//   {t:'w', v, ch:configHash, id, tok, room:{id, code}, seed, tick, ob:[[x,y,z,r]..],
//        ro:[[id,name,bot,team]..], cfg:{matchLength,tickRate,snapshotRate,...}, rec:bool}  welcome
//   {t:'r', ro:[[id,name,bot,team]..]}                                          roster changed
//   {t:'e', tick, w:winner, ws:winners, why:reason, tc:teamCounts,
//        st:[[id,name,team,origTeam,kills,infections,rescues,bot]..], next:secondsToQueue}  end
//   {t:'P', c:echoClientTime, k:serverTick}                                     pong
//   {t:'x', why:'reason'}                                                       error (then close)
// Server -> client (binary)
//   snap: u8 'S' | OWN block (recipient only, patched per client): u32 lastSeq, u16 dashT, u16 dashCd,
//         u16 jumpT, u16 jumpCd (all x10000 s), i8x3 dashDir, u8 jumpK, u8 zb, u8 zd1 (v4, 1/30 s) | u8 flags(1 full) | u32 tick | u32 playTick | u8 phase
//         | u8 winner(255 null) | u8 countdown*10 | u8 nTeams | u8 teamCounts[nTeams]
//         | u8 nPlayers | rows: u8 id, u8 team, u8 hp, i16x3 p, u8 face angle (v5, 256 steps in the tangent frame of p), u8 flags,
//           [i8 pitch/pitchMax*127 (~0.005 rad steps) unless infected (v5)], [u16 infectT ms if infected], [u8 jumpT ticks if airborne]
//         | u8 nNewProj | rows: u16 id, u8 team, u8 ageTicks, i16x3 p, u16 dir angle (v5, tangent frame of p), i16 h*500, i16 vh*500, i16 hs*250
//   v5 tangent frame (tanFrame): p = the DECODED unit position (q16, normalised), ref = |p.y| < 0.9 ? Y : X,
//   east = norm(ref x p), north = p x east; angle = atan2(v.north, v.east). Encoder and decoder build it from the same
//   quantised p, so both pick the same ref axis. Saves 2 B per player row and 4 B per new projectile (~1.5 KB/s, 9 Dec).
//         | u8 nGoneProj | u16 ids
//         | u8 nEvents | events (u8 type + fields, see EV)
//         | u16 nObj | rows: u16 objectId, u16 hp   (objects whose hp changed since the previous snap;
//           in a FULL snap: every damaged object)
// Projectiles are sent ONCE (when new) and then removed with a 'gone' id; the decoder extrapolates
// them along their great circle (exactly what the sim does), so the decoded snapshot still has the
// contract shape: players rows [id, team, hp, px,py,pz, fx,fy,fz, stateFlags, infectT, lastSeq, h, pitch]
// (h = jump height, pitch rad 3 decimals; lastSeq only filled for the recipient's own row, 0 otherwise) and projectile rows
// [id, team, px,py,pz, dx,dy,dz, h, vh, hs], plus obj:[[o, hp]]. The stream is stateful: OK because WebSocket is TCP (ordered,
// lossless); a 'full' snap resets the decoder (sent after (re)connect).
import { CONFIG } from '../config.js';
import { arcHeight, holdOn, glideOn } from '../jumparc.js';

export const PROTOCOL_VERSION = 8; // v8 (10 Dec): K1 overdrive: input +1 byte (flags2, bit 1 = Q), own block +1 byte (charge 0..200,
// 255 = active). Before that:
// v7 (9 Dec): shooting S3/S5/S6: events hit-with-head (16), suppress (17), pierce (18). Before that:
// v6 (9 Dec): jump arc F1/F2/F3: own block +1 byte jumpRel (ticks), airborne player rows +1 byte
//   release tick when cfg.jump.hold is on (not for pad jumps). Before that: v5 (9 Dec): face as u8 angle, projectile dir as u16 angle, no pitch byte for infected players
// v4 (8 Dec): dash elements: own block +2 bytes (field buff / frost ticks), events zone (14) + gust (15)
// v3 (0.8): own block +1 byte jumpK, player flag 32 = pad jump (height from cfg.pads)
// v2 // v2 (0.7): hs sent *250 (max 131 u/s; Frost is 75 u/s), was *500 (max 65.5)
export const T_INPUT = 0x49; // 'I'
export const T_SNAP = 0x53;  // 'S'
const PHASES = ['countdown', 'play', 'ended'];
const PHASE_CODE = { countdown: 0, play: 1, ended: 2 };
export const SNAP_OWN_OFFSET = 1; // server patches the recipient's own block here
const OWN_BYTES = 20;
const MAG_RESEND = 0.002; // rad of aim-magnet steering after which a shot is sent again (0.7)

// Event type codes
const EV = { shot: 1, hit: 2, ko: 3, cocoonHit: 4, rescued: 5, converted: 6, win: 7, jump: 8, objHit: 9, objDestroyed: 10,
  lastStand: 11, splash: 13, zone: 14, gust: 15, suppress: 17, pierce: 18 };
const EV_HIT_HEAD = 16;     // v7: hit {head:true}
const EV_RESCUED_AUTO = 12; // rescued {by:null, auto:true}
const EV_JSON = 255;        // any other / future event: u16 length + UTF-8 JSON (never lost)
const _te = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
const _td = typeof TextDecoder !== 'undefined' ? new TextDecoder() : null;
const IN_BYTES = 27;       // v8: +u8 flags2 at 26 (bit 1 = overdrive)
const IN_BYTES_V7 = 26;      // c1 (7 Dec): +u32 view tick x4 at 22 (lag compensation); 22-byte frames still decode
const IN_BYTES_OLD = 22;
const WIN_REASON = ['oneColour', 'time', 'survivors'];   // 'survivors' (10 Dec): mode Patient Zero

const r4 = (x) => Math.round(x * 1e4) / 1e4;
const q16 = (x) => Math.max(-32767, Math.min(32767, Math.round((Number.isFinite(x) ? x : 0) * 32767)));
const q8 = (x) => Math.max(-127, Math.min(127, Math.round((Number.isFinite(x) ? x : 0) * 127)));
const u8 = (x) => Math.max(0, Math.min(255, Math.round(Number.isFinite(x) ? x : 0)));
const id8 = (x) => (x === null || x === undefined ? 255 : (x & 0xff));
const unId8 = (x) => (x === 255 ? null : x);

/** Deterministic short hash of a config object (FNV-1a over stable JSON). Client compares with welcome.ch. */
export function configHash(cfg = CONFIG) {
  const stable = (o) => {
    if (Array.isArray(o)) return '[' + o.map(stable).join(',') + ']';
    if (o && typeof o === 'object') return '{' + Object.keys(o).sort().map((k) => JSON.stringify(k) + ':' + stable(o[k])).join(',') + '}';
    return JSON.stringify(o);
  };
  const s = stable(cfg);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
}

// ------------------------------------------------------------------ text messages

export function encodeText(obj) { return JSON.stringify(obj); }

/** Parse a text frame. Returns an object with string `t` or null. */
export function decodeText(str, maxBytes = CONFIG.net.maxMessageBytes) {
  if (typeof str !== 'string' || str.length > maxBytes) return null;
  try {
    const m = JSON.parse(str);
    if (!m || typeof m !== 'object' || Array.isArray(m) || typeof m.t !== 'string') return null;
    return m;
  } catch { return null; }
}

// ------------------------------------------------------------------ input (client -> server)

const _inBuf = new ArrayBuffer(IN_BYTES);
const _inView = new DataView(_inBuf);

/** Encode a cmd {seq, move?, aim?, pitch?, aimDist?, fire?, dash?, jump?, vt?} into a fresh 26-byte Uint8Array. */
export function encodeInput(cmd) {
  const v = _inView;
  v.setUint8(0, T_INPUT);
  v.setUint32(1, (cmd.seq >>> 0), true);
  let flags = 0;
  let m = cmd.move;
  if (m && m.length === 3) {
    flags |= 1;
    const l = Math.hypot(m[0], m[1], m[2]);
    const k = l > 1 ? 1 / l : 1;
    v.setInt16(5, q16(m[0] * k), true); v.setInt16(7, q16(m[1] * k), true); v.setInt16(9, q16(m[2] * k), true);
  } else { v.setInt16(5, 0, true); v.setInt16(7, 0, true); v.setInt16(9, 0, true); }
  const a = cmd.aim;
  if (a && a.length === 3) {
    const l = Math.hypot(a[0], a[1], a[2]);
    if (l > 1e-9) {
      flags |= 2;
      v.setInt16(11, q16(a[0] / l), true); v.setInt16(13, q16(a[1] / l), true); v.setInt16(15, q16(a[2] / l), true);
    }
  }
  if (!(flags & 2)) { v.setInt16(11, 0, true); v.setInt16(13, 0, true); v.setInt16(15, 0, true); }
  if (cmd.fire) flags |= 4;
  if (cmd.dash) flags |= 8;
  if (cmd.jump) flags |= 16;
  if (cmd.assist === false) flags |= 128;   // c1: aim assist off
  const pit = Number.isFinite(cmd.pitch) ? cmd.pitch : 0;
  v.setInt16(17, Math.max(-32767, Math.min(32767, Math.round(pit * 10000))), true);
  if (Number.isFinite(cmd.aimDist)) {
    flags |= 32;
    v.setUint16(20, Math.round(Math.max(1, Math.min(90, cmd.aimDist)) * 100), true);
  } else v.setUint16(20, 0, true);
  if (Number.isFinite(cmd.vt) && cmd.vt > 0) {
    flags |= 64;
    v.setUint32(22, Math.min(0xffffffff, Math.round(cmd.vt * 4)), true);
  } else v.setUint32(22, 0, true);
  v.setUint8(19, flags);
  v.setUint8(26, (cmd.od ? 1 : 0) | ((cmd.perk >= 1 && cmd.perk <= 3 ? cmd.perk : 0) << 1) | (cmd.skill ? 8 : 0));   // v8 flags2: od, perk (bits 1-2), race skill
  return new Uint8Array(_inBuf.slice(0));
}

/** Decode an input frame into a cmd (or null when malformed). Run sim.validateCmd on it as well. */
export function decodeInput(bytes) {
  const b = toU8(bytes);
  if (!b || (b.length !== IN_BYTES && b.length !== IN_BYTES_V7 && b.length !== IN_BYTES_OLD) || b[0] !== T_INPUT) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const flags = v.getUint8(19);
  const cmd = { seq: v.getUint32(1, true), pitch: v.getInt16(17, true) / 10000, fire: !!(flags & 4), dash: !!(flags & 8), jump: !!(flags & 16) };
  if (flags & 1) cmd.move = [v.getInt16(5, true) / 32767, v.getInt16(7, true) / 32767, v.getInt16(9, true) / 32767];
  if (flags & 2) cmd.aim = [v.getInt16(11, true) / 32767, v.getInt16(13, true) / 32767, v.getInt16(15, true) / 32767];
  if (flags & 32) cmd.aimDist = v.getUint16(20, true) / 100;
  if (flags & 128) cmd.assist = false;
  if (b.length >= IN_BYTES) { const f2 = v.getUint8(26); if (f2 & 1) cmd.od = true; if ((f2 >> 1) & 3) cmd.perk = (f2 >> 1) & 3; if (f2 & 8) cmd.skill = true; }   // v8
  if ((flags & 64) && b.length >= IN_BYTES_V7) cmd.vt = v.getUint32(22, true) / 4;   // tick the client showed the others at
  return cmd;
}

/** Apply the same quantisation the wire does (client prediction uses this so it matches the server). */
export function quantizeCmd(cmd) {
  return decodeInput(encodeInput(cmd));
}

function toU8(x) {
  if (x instanceof Uint8Array) return x;
  if (x instanceof ArrayBuffer) return new Uint8Array(x);
  if (ArrayBuffer.isView(x)) return new Uint8Array(x.buffer, x.byteOffset, x.byteLength);
  if (Array.isArray(x)) { // ws may hand fragmented frames as Buffer[]
    let n = 0; for (const p of x) n += p.length;
    const out = new Uint8Array(n); let o = 0;
    for (const p of x) { out.set(p, o); o += p.length; }
    return out;
  }
  return null;
}
export { toU8 };

// ------------------------------------------------------------------ snapshot encoder (server)

class Writer {
  constructor(n = 16384) { this.buf = new Uint8Array(n); this.v = new DataView(this.buf.buffer); this.o = 0; }
  need(n) {
    if (this.o + n <= this.buf.length) return;
    const nb = new Uint8Array(Math.max(this.buf.length * 2, this.o + n));
    nb.set(this.buf); this.buf = nb; this.v = new DataView(nb.buffer);
  }
  u8(x) { this.need(1); this.v.setUint8(this.o, x); this.o += 1; }
  i8(x) { this.need(1); this.v.setInt8(this.o, x); this.o += 1; }
  u16(x) { this.need(2); this.v.setUint16(this.o, x, true); this.o += 2; }
  i16(x) { this.need(2); this.v.setInt16(this.o, x, true); this.o += 2; }
  u32(x) { this.need(4); this.v.setUint32(this.o, x >>> 0, true); this.o += 4; }
  bytes() { return this.buf.slice(0, this.o); }
}

/**
 * Server-side snapshot encoder for one room. Call encode() once per snapshot tick; it returns
 * {delta, full()} where delta is for clients that are in sync and full() (lazy) for clients that
 * just (re)connected. Patch the recipient's lastSeq with patchLastSeq().
 */
export class SnapEncoder {
  constructor() { this.sent = new Map(); this.w = new Writer(); }   // id -> pr.mag when last sent

  /** objChanges = takeObjChanges(state) (call it ONCE per snapshot). */
  encode(state, events, playerFlags, objChanges = []) {
    const cur = new Map();
    for (const pr of state.projectiles) cur.set(pr.id, pr.mag || 0);
    // new shots, plus shots the aim magnet steered since we last sent them (the decoder restarts from the re-sent row)
    const fresh = state.projectiles.filter((pr) => !this.sent.has(pr.id) || (pr.mag || 0) - this.sent.get(pr.id) > MAG_RESEND);
    const gone = [];
    for (const id of this.sent.keys()) if (!cur.has(id)) gone.push(id);
    for (const pr of state.projectiles) if (this.sent.has(pr.id) && !fresh.includes(pr)) cur.set(pr.id, this.sent.get(pr.id));
    this.sent = cur;
    const delta = this._write(state, events, playerFlags, fresh, gone, false, objChanges);
    let fullBuf = null;
    const damaged = () => state.obstacles.filter((o) => o.hp < o.maxHp).map((o) => [o.id, o.hp]);
    return { delta, full: () => (fullBuf ||= this._write(state, events, playerFlags, state.projectiles, [], true, damaged())) };
  }

  _write(state, events, playerFlags, newProj, gone, full, objs) {
    const cfg = state.config || CONFIG;
    const w = this.w; w.o = 0;
    w.u8(T_SNAP); for (let i = 0; i < OWN_BYTES; i++) w.u8(0);
    w.u8((full ? 1 : 0) | (state.fc > 0 ? 2 : 0));   // bit 2 (10 Dec): Final Clash is on (client: team speed clamp)
    w.u32(state.tick); w.u32(state.playTick || 0);
    w.u8(PHASE_CODE[state.phase] ?? 0); w.u8(id8(state.winner)); w.u8(u8((state.countdownT || 0) * 10));
    w.u8(state.teamCounts.length); for (const c of state.teamCounts) w.u8(u8(c));
    w.u8(state.players.length);
    for (const pl of state.players) {
      const f = playerFlags(pl);
      w.u8(id8(pl.id)); w.u8(u8(pl.team)); w.u8(u8(pl.hp));
      w.i16(q16(pl.p[0])); w.i16(q16(pl.p[1])); w.i16(q16(pl.p[2]));
      w.u8(encAngle(qUnit(pl.p), pl.face, 256));
      w.u8(f);
      if (!(f & 1)) w.i8(qPitch(pl.pitch, cfg));
      if (f & 1) w.u16(Math.max(0, Math.min(65535, Math.round(pl.infectT * 1000))));
      if (f & 16) w.u8(u8(pl.jumpT * cfg.tickRate));
      if ((f & 16) && !(f & 32) && holdOn(cfg)) w.u8(u8((pl.jumpRel || 0) * cfg.tickRate));   // v6
      if ((f & 16) && (f & 32) && glideOn(cfg)) w.u8(u8((pl.jumpRel || 0) * cfg.tickRate));   // F4 pad glide (only when switched on)
    }
    const np = Math.min(255, newProj.length);
    w.u8(np);
    for (let i = 0; i < np; i++) {
      const pr = newProj[i];
      w.u16(pr.id & 0xffff); w.u8(u8(pr.team)); w.u8(u8(pr.t * cfg.tickRate));
      w.i16(q16(pr.p[0])); w.i16(q16(pr.p[1])); w.i16(q16(pr.p[2]));
      w.u16(encAngle(qUnit(pr.p), pr.dir, 65536));
      w.i16(q500(pr.h)); w.i16(q500(pr.vh)); w.i16(q250(pr.hs));
    }
    const ng = Math.min(255, gone.length);
    w.u8(ng); for (let i = 0; i < ng; i++) w.u16(gone[i] & 0xffff);
    const ne = Math.min(255, events.length);
    w.u8(ne);
    for (let i = 0; i < ne; i++) {
      const e = events[i];
      let code = EV[e.type] || EV_JSON;
      if (code === 5 && e.auto) code = EV_RESCUED_AUTO;
      if (code === 2 && e.head) code = EV_HIT_HEAD;
      if (code === EV_JSON && !_te) continue;
      w.u8(code);
      switch (code) {
        case 1: w.u16(e.id & 0xffff); w.u8(id8(e.owner)); break;
        case 2: case EV_HIT_HEAD: w.u8(id8(e.target)); w.u8(id8(e.by)); w.u8(u8(e.hp)); break;
        case 17: w.u8(id8(e.id)); w.u8(id8(e.by)); w.u8(u8((e.k || 0) * 100)); break;
        case 18: w.u16(e.id & 0xffff); w.u16(e.o & 0xffff); w.u8(id8(e.by)); break;
        case 3: case 5: w.u8(id8(e.target)); w.u8(id8(e.by)); break;
        case 8: w.u8(id8(e.id)); break;
        case 9: w.u16(e.o & 0xffff); w.u16(hp16(e.hp)); w.u8(id8(e.by)); break;
        case 10: w.u16(e.o & 0xffff); w.u8(id8(e.by)); break;
        case 13: w.u16(e.id & 0xffff); w.u8(id8(e.by)); break;
        case 14: w.u8(id8(e.id)); w.u8(u8(e.team));
          w.i16(q16(e.a[0])); w.i16(q16(e.a[1])); w.i16(q16(e.a[2])); w.i16(q16(e.b[0])); w.i16(q16(e.b[1])); w.i16(q16(e.b[2])); break;
        case 15: w.u8(id8(e.id)); w.u8(id8(e.by)); break;
        case 11: w.u8(id8(e.id)); w.u16(Math.max(0, Math.min(65535, Math.round((e.t || 0) * 1000)))); break;
        case EV_RESCUED_AUTO: w.u8(id8(e.target)); break;
        case EV_JSON: {
          const bytes = _te.encode(JSON.stringify(e));
          const n = Math.min(65535, bytes.length);
          w.u16(n); w.need(n); w.buf.set(bytes.subarray(0, n), w.o); w.o += n;
          break;
        }
        case 4: w.u8(id8(e.target)); w.u8(id8(e.by)); w.u8(u8(e.hits)); break;
        case 6: w.u8(id8(e.target)); w.u8(id8(e.from)); w.u8(id8(e.to)); w.u8(id8(e.by)); break;
        case 7: {
          const teams = e.teams || [e.team];
          w.u8(id8(e.team)); w.u8(Math.max(0, WIN_REASON.indexOf(e.reason)));
          w.u8(teams.length); for (const t of teams) w.u8(id8(t));
          break;
        }
        default: break;
      }
    }
    const no = Math.min(65535, objs.length);
    w.u16(no);
    for (let i = 0; i < no; i++) { w.u16(objs[i][0] & 0xffff); w.u16(hp16(objs[i][1])); }
    return w.bytes();
  }
}

const qPitch = (x, cfg) => { const m = cfg.weapon.pitchMax || 0; return m > 0 ? q8((Number.isFinite(x) ? x : 0) / m) : 0; };
const nrm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; a[0] /= l; a[1] /= l; a[2] /= l; return a; };
// v5: unit position exactly as the decoder sees it (q16, then normalised), so encoder and decoder share the tangent frame.
const qUnit = (p) => nrm([q16(p[0]) / 32767, q16(p[1]) / 32767, q16(p[2]) / 32767]);
function tanFrame(p) {
  const rx = Math.abs(p[1]) < 0.9 ? 0 : 1, ry = 1 - rx;       // ref = Y, or X near the poles of Y
  const e = nrm([ry * p[2], -rx * p[2], rx * p[1] - ry * p[0]]); // ref x p
  const n = [p[1] * e[2] - p[2] * e[1], p[2] * e[0] - p[0] * e[2], p[0] * e[1] - p[1] * e[0]];   // p x e
  return [e, n];
}
const TAU = Math.PI * 2;
/** Angle of tangent vector v at decoded unit position pq, as an integer 0..steps-1. */
function encAngle(pq, v, steps) {
  const [e, n] = tanFrame(pq);
  const a = Math.atan2(v[0] * n[0] + v[1] * n[1] + v[2] * n[2], v[0] * e[0] + v[1] * e[1] + v[2] * e[2]);
  return ((Math.round(a / TAU * steps) % steps) + steps) % steps;
}
function decAngle(pq, k, steps) {
  const [e, n] = tanFrame(pq); const a = k / steps * TAU, c = Math.cos(a), s = Math.sin(a);
  return nrm([c * e[0] + s * n[0], c * e[1] + s * n[1], c * e[2] + s * n[2]]);
}
export { tanFrame, encAngle, decAngle, qUnit };
const q250 = (x) => Math.max(-32767, Math.min(32767, Math.round((Number.isFinite(x) ? x : 0) * 250)));
const q500 = (x) => Math.max(-32767, Math.min(32767, Math.round((Number.isFinite(x) ? x : 0) * 500)));
const q1k = (x) => Math.max(-32767, Math.min(32767, Math.round((Number.isFinite(x) ? x : 0) * 1000)));
const hp16 = (x) => Math.max(0, Math.min(65535, Math.round(Number.isFinite(x) ? x : 0)));
const t16 = (x) => Math.max(0, Math.min(65535, Math.round((x || 0) * 10000)));

/** Copy a snapshot buffer and write the recipient's own block (lastSeq + movement timers) into it. */
export function patchOwn(buf, pl) {
  const out = buf.slice(0);
  if (!pl) return out;
  const v = new DataView(out.buffer, out.byteOffset, out.byteLength);
  let o = SNAP_OWN_OFFSET;
  v.setUint32(o, pl.lastSeq >>> 0, true); o += 4;
  v.setUint16(o, t16(pl.dashT), true); o += 2;
  v.setUint16(o, t16(pl.dashCd), true); o += 2;
  v.setUint16(o, t16(pl.jumpT), true); o += 2;
  v.setUint16(o, t16(pl.jumpCd), true); o += 2;
  const d = pl.dashDir || [0, 0, 0];
  v.setInt8(o, q8(d[0])); v.setInt8(o + 1, q8(d[1])); v.setInt8(o + 2, q8(d[2])); o += 3;
  v.setUint8(o, pl.jumpK === 1 ? 1 : 0); o += 1;   // v3
  const tk = (x) => Math.max(0, Math.min(255, Math.ceil((x || 0) * 30 - 1e-6)));   // v4: field timers in 1/30 s
  v.setUint8(o, tk(pl.zb)); v.setUint8(o + 1, tk(pl.zd ? pl.zd[1] : 0));
  v.setUint8(o + 2, Math.max(0, Math.min(255, Math.round((pl.jumpRel || 0) * 30))));   // v6: jump release tick (0 = held)
  v.setUint8(o + 3, pl.odT > 0 ? 255 : Math.max(0, Math.min(200, Math.floor((pl.od || 0) * 200 + 1e-6))));   // v8: overdrive charge
  return out;
}

// ------------------------------------------------------------------ snapshot decoder (client)

/**
 * Stateful snapshot decoder (one per connection). decode(bytes, myId) returns the contract shape
 * { tick, time, phase, winner, teamCounts, countdownT, lastSeq, full,
 *   own:{lastSeq, dashT, dashCd, jumpT, jumpCd, dashDir},
 *   players:[[id, team, hp, px,py,pz, fx,fy,fz, stateFlags, infectT, lastSeq, h, pitch]],
 *   projectiles:[[id, team, px,py,pz, dx,dy,dz, h, vh, hs]], obj:[[o, hp]], events:[...] }  or null when malformed.
 * moveAlongTo is injected (from js/sphere.js) to keep this file free of sim imports.
 */
export class SnapDecoder {
  constructor(cfg = CONFIG, moveAlongTo) {
    this.cfg = cfg; this.moveAlongTo = moveAlongTo; this.proj = new Map();
  }
  reset() { this.proj.clear(); }

  decode(bytes, myId = null) {
    const b = toU8(bytes);
    if (!b || b.length < 16 || b[0] !== T_SNAP) return null;
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let o = 1;
    try {
      const lastSeq = v.getUint32(o, true); o += 4;
      const own = { lastSeq, dashT: v.getUint16(o, true) / 1e4, dashCd: v.getUint16(o + 2, true) / 1e4,
        jumpT: v.getUint16(o + 4, true) / 1e4, jumpCd: v.getUint16(o + 6, true) / 1e4,
        dashDir: [v.getInt8(o + 8) / 127, v.getInt8(o + 9) / 127, v.getInt8(o + 10) / 127], jumpK: v.getUint8(o + 11) === 1 ? 1 : 0,
        zb: v.getUint8(o + 12) / 30, zd1: v.getUint8(o + 13) / 30,   // v4 dash elements
        jumpRel: v.getUint8(o + 14) / 30,   // v6
        od: v.getUint8(o + 15) === 255 ? 1 : v.getUint8(o + 15) / 200, odOn: v.getUint8(o + 15) === 255 };   // v8 overdrive
      o += 16;
      const fc = !!(v.getUint8(o) & 2);   // 10 Dec Final Clash
      const full = !!(v.getUint8(o) & 1); o += 1;
      const tick = v.getUint32(o, true); o += 4;
      const playTick = v.getUint32(o, true); o += 4;
      const phase = PHASES[v.getUint8(o)] || 'countdown'; o += 1;
      const winner = unId8(v.getUint8(o)); o += 1;
      const countdownT = v.getUint8(o) / 10; o += 1;
      const nT = v.getUint8(o); o += 1;
      const teamCounts = [];
      for (let i = 0; i < nT; i++) teamCounts.push(v.getUint8(o++));
      const nP = v.getUint8(o); o += 1;
      const players = [];
      for (let i = 0; i < nP; i++) {
        const id = v.getUint8(o), team = v.getUint8(o + 1), hp = v.getUint8(o + 2);
        let px = v.getInt16(o + 3, true) / 32767, py = v.getInt16(o + 5, true) / 32767, pz = v.getInt16(o + 7, true) / 32767;
        const pn = Math.hypot(px, py, pz) || 1; px /= pn; py /= pn; pz /= pn;
        const [fx, fy, fz] = decAngle([px, py, pz], v.getUint8(o + 9), 256);
        const flags = v.getUint8(o + 10); o += 11;
        let pitch = 0;
        if (!(flags & 1)) { pitch = Math.round(v.getInt8(o) / 127 * (this.cfg.weapon.pitchMax || 0) * 1000) / 1000; o += 1; }
        let infectT = 0;
        if (flags & 1) { infectT = v.getUint16(o, true) / 1000; o += 2; }
        let h = 0;
        if (flags & 16) {
          const jt = v.getUint8(o) / this.cfg.tickRate; o += 1;
          let rel = 0;
          if (!(flags & 32) && holdOn(this.cfg)) { rel = v.getUint8(o) / this.cfg.tickRate; o += 1; }   // v6
          if ((flags & 32) && glideOn(this.cfg)) { rel = v.getUint8(o) / this.cfg.tickRate; o += 1; }   // F4
          h = jumpH(jt, this.cfg, (flags & 32) !== 0, rel);
        }
        players.push([id, team, hp, r4(px), r4(py), r4(pz), r4(fx), r4(fy), r4(fz), flags, r4(infectT), id === myId ? lastSeq : 0, h, pitch]);
      }
      if (full) this.proj.clear();
      const nN = v.getUint8(o); o += 1;
      for (let i = 0; i < nN; i++) {
        const id = v.getUint16(o, true), team = v.getUint8(o + 2), age = v.getUint8(o + 3);
        const p = [v.getInt16(o + 4, true) / 32767, v.getInt16(o + 6, true) / 32767, v.getInt16(o + 8, true) / 32767];
        nrm(p);
        const d = decAngle(p, v.getUint16(o + 10, true), 65536);
        const h0 = v.getInt16(o + 12, true) / 500, vh = v.getInt16(o + 14, true) / 500, hs = v.getInt16(o + 16, true) / 250;
        o += 18;
        this.proj.set(id, { id, team, p0: p, d0: d, h0, vh, hs, tick0: tick, age0: age });
      }
      const nG = v.getUint8(o); o += 1;
      for (let i = 0; i < nG; i++) { this.proj.delete(v.getUint16(o, true)); o += 2; }
      const nE = v.getUint8(o); o += 1;
      const events = [];
      for (let i = 0; i < nE; i++) {
        const c = v.getUint8(o); o += 1;
        switch (c) {
          case 1: events.push({ type: 'shot', id: v.getUint16(o, true), owner: unId8(v.getUint8(o + 2)) }); o += 3; break;
          case 2: events.push({ type: 'hit', target: unId8(v.getUint8(o)), by: unId8(v.getUint8(o + 1)), hp: v.getUint8(o + 2) }); o += 3; break;
          case EV_HIT_HEAD: events.push({ type: 'hit', target: unId8(v.getUint8(o)), by: unId8(v.getUint8(o + 1)), hp: v.getUint8(o + 2), head: true }); o += 3; break;
          case 17: events.push({ type: 'suppress', id: unId8(v.getUint8(o)), by: unId8(v.getUint8(o + 1)), k: v.getUint8(o + 2) / 100 }); o += 3; break;
          case 18: events.push({ type: 'pierce', id: v.getUint16(o, true), o: v.getUint16(o + 2, true), by: unId8(v.getUint8(o + 4)) }); o += 5; break;
          case 3: events.push({ type: 'ko', target: unId8(v.getUint8(o)), by: unId8(v.getUint8(o + 1)) }); o += 2; break;
          case 8: events.push({ type: 'jump', id: unId8(v.getUint8(o)) }); o += 1; break;
          case 9: events.push({ type: 'objHit', o: v.getUint16(o, true), hp: v.getUint16(o + 2, true), by: unId8(v.getUint8(o + 4)) }); o += 5; break;
          case 13: events.push({ type: 'splash', id: v.getUint16(o, true), by: unId8(v.getUint8(o + 2)) }); o += 3; break;
          case 14: {
            const q = (k) => v.getInt16(o + k, true) / 32767;
            events.push({ type: 'zone', id: unId8(v.getUint8(o)), team: v.getUint8(o + 1), a: nrm([q(2), q(4), q(6)]), b: nrm([q(8), q(10), q(12)]) });
            o += 14; break;
          }
          case 15: events.push({ type: 'gust', id: unId8(v.getUint8(o)), by: unId8(v.getUint8(o + 1)) }); o += 2; break;
          case 11: events.push({ type: 'lastStand', id: unId8(v.getUint8(o)), t: v.getUint16(o + 1, true) / 1000 }); o += 3; break;
          case EV_RESCUED_AUTO: events.push({ type: 'rescued', target: unId8(v.getUint8(o)), by: null, auto: true }); o += 1; break;
          case EV_JSON: {
            const n = v.getUint16(o, true); o += 2;
            try { if (_td) events.push(JSON.parse(_td.decode(b.subarray(o, o + n)))); } catch { /* skip */ }
            o += n; break;
          }
          case 10: events.push({ type: 'objDestroyed', o: v.getUint16(o, true), by: unId8(v.getUint8(o + 2)) }); o += 3; break;
          case 5: events.push({ type: 'rescued', target: unId8(v.getUint8(o)), by: unId8(v.getUint8(o + 1)) }); o += 2; break;
          case 4: events.push({ type: 'cocoonHit', target: unId8(v.getUint8(o)), by: unId8(v.getUint8(o + 1)), hits: v.getUint8(o + 2) }); o += 3; break;
          case 6: events.push({ type: 'converted', target: unId8(v.getUint8(o)), from: v.getUint8(o + 1), to: v.getUint8(o + 2), by: unId8(v.getUint8(o + 3)) }); o += 4; break;
          case 7: {
            const team = unId8(v.getUint8(o)), reason = WIN_REASON[v.getUint8(o + 1)] || 'time', n = v.getUint8(o + 2);
            o += 3;
            const teams = []; for (let k = 0; k < n; k++) teams.push(v.getUint8(o++));
            const ev = { type: 'win', team, reason }; if (teams.length > 1) ev.teams = teams;
            events.push(ev); break;
          }
          default: break;
        }
      }
      const nO = v.getUint16(o, true); o += 2;
      const obj = [];
      for (let i = 0; i < nO; i++) { obj.push([v.getUint16(o, true), v.getUint16(o + 2, true)]); o += 4; }
      // Extrapolate projectiles to this tick exactly like the sim (v4): per tick first vh -= gravity*dt,
      // then move hs*dt along the great circle and vh*dt up. After k ticks:
      // h = h0 + k*dt*vh0 - g*dt^2*k(k+1)/2, vh = vh0 - g*dt*k. Gravity/lifetime from weapons[team].
      const cfg = this.cfg, R = cfg.planet.radius;
      const dtS = 1 / cfg.tickRate;
      const projectiles = [];
      const tp = [0, 0, 0], td = [0, 0, 0];
      for (const pr of this.proj.values()) {
        const dt = tick - pr.tick0;
        const W = (cfg.weapons && cfg.weapons[pr.team]) || null;
        const g = (W && W.gravity) || 0;
        const lifeTicks = Math.round(((W && W.lifetime) || cfg.weapon.projectileLifetime || 1) * cfg.tickRate);
        const hNow = pr.h0 + dt * dtS * pr.vh - g * dtS * dtS * dt * (dt + 1) / 2;
        const vhNow = pr.vh - g * dtS * dt;
        // The server's 'gone' list is authoritative; these are only safety nets (h is quantised, so a
        // projectile skimming the ground may compute slightly below the floor while the sim still has it).
        // 6 Dec terrain: the lowest floor is the liquid level (river beds are under water / lava / ice).
        const floor = cfg.terrain && cfg.terrain.enabled !== false ? Math.min(0, cfg.terrain.level) : 0;
        if (pr.age0 + dt >= lifeTicks + 2 || hNow < floor - 0.05) { this.proj.delete(pr.id); continue; }
        if (dt > 0 && this.moveAlongTo) this.moveAlongTo(pr.p0, pr.d0, pr.hs * dtS * dt, R, tp, td);
        else { tp[0] = pr.p0[0]; tp[1] = pr.p0[1]; tp[2] = pr.p0[2]; td[0] = pr.d0[0]; td[1] = pr.d0[1]; td[2] = pr.d0[2]; }
        projectiles.push([pr.id, pr.team, r4(tp[0]), r4(tp[1]), r4(tp[2]), r4(td[0]), r4(td[1]), r4(td[2]), r4(Math.max(floor, hNow)), r4(vhNow), r4(pr.hs)]);
      }
      return { tick, playTick, time: r4(playTick / cfg.tickRate), phase, winner, teamCounts, countdownT, lastSeq, own, full, fc, players, projectiles, obj, events };
    } catch {
      return null; // truncated frame
    }
  }
}

/** Jump height for jumpT seconds since takeoff (same parabola as sim.jumpHeight). */
export function jumpH(jumpT, cfg = CONFIG, pad = false, rel = 0) {
  return Math.round(arcHeight(jumpT, cfg, pad, rel) * 1e3) / 1e3;   // v6: one arc for everyone (js/jumparc.js)
}

// ------------------------------------------------------------------ names

const BAD_WORDS = ['kanker', 'nigger', 'nigga', 'neger', 'fuck', 'cunt', 'hitler', 'nazi', 'kut', 'hoer', 'faggot', 'retard', 'tyfus', 'tering', 'shit', 'bitch', 'whore', 'slut'];

/** Trim, strip control chars, cap length, mask bad words. Never returns an empty string. */
export function cleanName(raw, maxLen = CONFIG.lobby.nameMaxLength) {
  let s = typeof raw === 'string' ? raw : '';
  s = s.replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩<>]/g, '').replace(/\s+/g, ' ').trim();
  s = Array.from(s).slice(0, maxLen).join('').trim();
  const low = s.toLowerCase().replace(/[01345@$]/g, (c) => ({ 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', '@': 'a', $: 's' }[c]));
  const words = low.split(/[^a-z]+/);
  const squashed = low.replace(/[^a-z]/g, '');
  for (const w of BAD_WORDS) {
    // Short words only as a whole word (avoid 'Scunthorpe'); long ones also inside other text.
    if (w.length <= 4 ? words.includes(w) : squashed.includes(w)) return 'Player';
  }
  return s || 'Player';
}
