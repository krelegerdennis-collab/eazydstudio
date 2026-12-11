// Procedural audio for Tiny World Builder: Outbreak. Web Audio only, no samples.
// Everything fails silently when Web Audio is unavailable.

const MAX_VOICES = 24;
const LOW_PRIO_CUTOFF = 16;           // above this many voices, low-priority sounds are dropped
const MAX_DIST = 40;                  // silent beyond this (world units)
const LOW_PRIO = new Set(['shootFar', 'splash', 'objHit', 'uiHover', 'speech', 'hit', 'stepWater', 'stepIce', 'sizzle', 'impSpore', 'impIce', 'impFire', 'impSand', 'impPetal']);
// minimum seconds between two plays of the same name (anti-stacking)
const MIN_GAP = {
  shoot: 0.07, shootFar: 0.04, hit: 0.05, hurt: 0.1, ko: 0.06, cocoon: 0.08, split: 0.1,
  splash: 0.05, objHit: 0.035, objDestroyed: 0.08, jump: 0.08, dash: 0.12, speech: 0.2, uiHover: 0.06, uiClick: 0.04,
  lastStand: 1.0,
  stepWater: 0.12, stepIce: 0.1, sizzle: 0.35, heartbeat: 0.5, tick: 0.5, tickHi: 0.5,   // 6 Dec gamefeel
  killConfirm: 0.2,          // c1: only you hear it, when YOUR shot took someone down
  whiz: 0.06, headHit: 0.05, // 9 Dec S1: near-miss zip, head-hit ping
  odOn: 0.3, odReady: 1.0, clash: 2.0, crack: 0.08, glide: 0.4, skill: 0.15, perk: 0.2, homeOn: 1.0,   // 10 Dec brainstorm
  savedBlast: 0.15,          // B1 (8 Dec): rescued cocoon bursts open
  zone: 0.08, gust: 0.12, zoneIn: 0.6,   // 8 Dec dash elements
  impSpore: 0.06, impIce: 0.08, impFire: 0.05, impSand: 0.09, impPetal: 0.05,   // 6 Dec elements
};
const DEFAULT_GAP = 0.03;
// per-weapon (team index) min gap between shots: [near, far]. Shotgun gap dedupes the 5-6 pellet events of one shot.
const WEAPON_GAP = [[0.1, 0.06], [0.2, 0.1], [0.04, 0.03], [0.14, 0.12], [0.03, 0.04]];

export function createAudio() {
  let ctx = null, master = null, bus = null, failed = false;
  let volume = 0.8, muted = false;
  let whiteBuf = null, pinkBuf = null;
  let voices = [];
  const lastPlay = Object.create(null);
  let listener = null;
  let dropped = 0, played = 0;

  const rnd = (a, b) => a + Math.random() * (b - a);

  function init() {
    if (ctx || failed) return;
    try {
      const AC = (typeof window !== 'undefined') && (window.AudioContext || window.webkitAudioContext);
      if (!AC) { failed = true; return; }
      ctx = new AC({ latencyHint: 'interactive' });
      // bus -> compressor -> soft clip -> master -> out
      bus = ctx.createGain();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16; comp.knee.value = 18; comp.ratio.value = 12;
      comp.attack.value = 0.003; comp.release.value = 0.2;
      const shaper = ctx.createWaveShaper();
      const n = 1024, curve = new Float32Array(n);
      for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; curve[i] = Math.tanh(x * 1.2) / Math.tanh(1.2); }
      shaper.curve = curve;
      master = ctx.createGain();
      master.gain.value = muted ? 0 : volume;
      bus.connect(comp); comp.connect(shaper); shaper.connect(master); master.connect(ctx.destination);
      // noise buffers, built once
      const len = ctx.sampleRate | 0;
      whiteBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      pinkBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const w = whiteBuf.getChannelData(0), p = pinkBuf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < len; i++) {
        const x = Math.random() * 2 - 1; w[i] = x;
        b0 = 0.99765 * b0 + x * 0.099046; b1 = 0.963 * b1 + x * 0.2965164; b2 = 0.57 * b2 + x * 1.0526913;
        p[i] = (b0 + b1 + b2 + x * 0.1848) * 0.25;
      }
    } catch (e) { failed = true; ctx = null; }
  }

  function unlock() {
    try {
      init();
      if (ctx && ctx.state !== 'running') { const r = ctx.resume(); if (r && r.catch) r.catch(() => {}); }
    } catch (e) { /* silent */ }
  }

  function applyMaster() {
    if (!master) return;
    try { master.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, 0.015); } catch (e) {}
  }
  function setVolume(v) { volume = Math.max(0, Math.min(1, +v || 0)); applyMaster(); }
  function setMuted(m) { muted = !!m; applyMaster(); }
  function setListener(l) { listener = l || null; } // reserved; dist/pan are supplied by the caller

  // ---- voice helpers -------------------------------------------------------
  function mkVoice(t, p, out) { return { t, p, out, srcs: [], end: t, nodes: [] }; }

  function env(g, t0, dur, peak, atk) {
    atk = Math.min(atk, dur * 0.5);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(Math.max(peak, 0.0002), t0 + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  }

  // oscillator with pitch glide, envelope, optional filter / vibrato
  function osc(v, type, f0, f1, t0, dur, peak, o = {}) {
    const p = v.p, o1 = ctx.createOscillator(), g = ctx.createGain();
    o1.type = type;
    o1.frequency.setValueAtTime(f0 * p, t0);
    if (f1 && f1 !== f0) o1.frequency.exponentialRampToValueAtTime(Math.max(20, f1 * p), t0 + dur);
    env(g, t0, dur, peak, o.atk === undefined ? 0.004 : o.atk);
    let tail = o1;
    if (o.lp || o.bp) {
      const f = ctx.createBiquadFilter(); f.type = o.lp ? 'lowpass' : 'bandpass';
      f.frequency.value = (o.lp || o.bp) * p; f.Q.value = o.q || 0.7;
      tail.connect(f); tail = f; v.nodes.push(f);
    }
    tail.connect(g); g.connect(v.out);
    if (o.vib) {
      const l = ctx.createOscillator(), lg = ctx.createGain();
      l.frequency.value = o.vib[0]; lg.gain.value = o.vib[1] * p;
      l.connect(lg); lg.connect(o1.frequency); l.start(t0); l.stop(t0 + dur + 0.05); v.srcs.push(l);
    }
    o1.start(t0); o1.stop(t0 + dur + 0.05); v.srcs.push(o1); v.nodes.push(g);
    v.end = Math.max(v.end, t0 + dur + 0.05);
  }

  // filtered noise burst with filter sweep
  function noise(v, t0, dur, peak, ftype, fa, fb, q = 1, pink = false) {
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = pink ? pinkBuf : whiteBuf; s.loop = true;
    f.type = ftype; f.Q.value = q;
    f.frequency.setValueAtTime(fa, t0);
    if (fb && fb !== fa) f.frequency.exponentialRampToValueAtTime(fb, t0 + dur);
    env(g, t0, dur, peak, Math.min(0.01, dur * 0.3));
    s.connect(f); f.connect(g); g.connect(v.out);
    s.start(t0, Math.random() * 0.8, dur + 0.05); v.srcs.push(s); v.nodes.push(f, g);
    v.end = Math.max(v.end, t0 + dur + 0.05);
  }

  // ---- weapon shot sounds, indexed by team/weapon (0 spore, 1 ice, 2 fire, 3 scrap, 4 buzz)
  const W = [
    (v, t) => { // spore thrower: wet plop / thwump
      const r = rnd(0.93, 1.08);
      osc(v, 'sine', 230 * r, 85, t, 0.17, 0.42);
      osc(v, 'sine', 380 * r, 760 * r, t + 0.03, 0.07, 0.18);
      noise(v, t, 0.1, 0.12, 'lowpass', 1100, 300, 0.8, true);
    },
    (v, t) => { // ice gun: clear crystal tsjing
      const r = rnd(0.97, 1.04);
      osc(v, 'sine', 2637 * r, 2637 * r, t, 0.3, 0.2, { atk: 0.002 });
      osc(v, 'sine', 3951 * r, 3900 * r, t, 0.22, 0.13, { atk: 0.002 });
      osc(v, 'triangle', 5300 * r, 5300 * r, t, 0.12, 0.05, { atk: 0.002 });
      noise(v, t, 0.02, 0.1, 'highpass', 6000, 6000);
    },
    (v, t) => { // fire burst: one crackly fwip (call once per shot)
      const r = rnd(0.9, 1.15);
      noise(v, t, 0.06, 0.6, 'bandpass', 3200 * r, 1100, 1.2);
      osc(v, 'sawtooth', 950 * r, 300, t, 0.06, 0.2, { lp: 3000 });
      noise(v, t + 0.01, 0.015, 0.25, 'highpass', 5000, 5000);
    },
    (v, t) => { // scrap shotgun: raw metal krrak
      const r = rnd(0.92, 1.1);
      noise(v, t, 0.1, 0.45, 'bandpass', 1900 * r, 550, 0.9);
      noise(v, t, 0.03, 0.25, 'highpass', 3500, 3500);
      osc(v, 'square', 190 * r, 80, t, 0.09, 0.2, { lp: 900 });
      osc(v, 'sine', 1150 * r, 900, t + 0.01, 0.12, 0.06);
    },
    (v, t) => { // buzzer: short insect bzzt
      const r = rnd(0.95, 1.1);
      osc(v, 'sawtooth', 1800 * r, 2300 * r, t, 0.05, 0.4, { bp: 2600, q: 2, vib: [70, 250] });
      osc(v, 'square', 900 * r, 1100 * r, t, 0.04, 0.1, { lp: 3000 });
    },
  ];

  // ---- sound definitions: (v, t, opts) -------------------------------------
  const S = {
    // ---- 6 Dec gamefeel: terrain steps, lava, heartbeat, last-30-seconds tick ----
    stepWater(v, t) {          // soft slosh
      const r = rnd(0.85, 1.15);
      noise(v, t, 0.16, 0.16, 'bandpass', 900 * r, 380, 1.4, true);
      osc(v, 'sine', 300 * r, 620 * r, t + 0.02, 0.07, 0.08);
    },
    stepIce(v, t) {            // little glassy scrape
      const r = rnd(0.9, 1.12);
      noise(v, t, 0.07, 0.1, 'highpass', 4200 * r, 6500, 0.7);
      osc(v, 'sine', 2900 * r, 2700 * r, t, 0.08, 0.035, { atk: 0.002 });
    },
    sizzle(v, t) {             // lava hiss
      noise(v, t, 0.32, 0.16, 'highpass', 2600, 5200, 0.6);
      noise(v, t + 0.02, 0.2, 0.1, 'bandpass', 1400, 900, 1.5, true);
    },
    heartbeat(v, t) {          // lub-dub
      osc(v, 'sine', 62, 44, t, 0.12, 0.5, { atk: 0.008 });
      osc(v, 'sine', 70, 48, t + 0.17, 0.1, 0.34, { atk: 0.008 });
    },
    // ---- 6 Dec "echte elementen": impact per element ----
    impSpore(v, t) {           // wet squelch
      const r = rnd(0.85, 1.15);
      noise(v, t, 0.13, 0.22, 'lowpass', 900 * r, 220, 1.2, true);
      osc(v, 'sine', 190 * r, 70, t, 0.12, 0.22);
    },
    impIce(v, t) {             // glassy clink + crunch
      const r = rnd(0.92, 1.1);
      osc(v, 'sine', 3300 * r, 3200 * r, t, 0.16, 0.08, { atk: 0.001 });
      osc(v, 'sine', 4700 * r, 4600 * r, t + 0.012, 0.11, 0.05, { atk: 0.001 });
      noise(v, t, 0.06, 0.16, 'highpass', 3500, 5000, 0.8);
    },
    impFire(v, t) {            // small whoomp
      const r = rnd(0.88, 1.12);
      noise(v, t, 0.2, 0.22, 'bandpass', 1100 * r, 280, 0.9, true);
      osc(v, 'sine', 130 * r, 55, t, 0.16, 0.2);
    },
    impSand(v, t) { noise(v, t, 0.08, 0.14, 'bandpass', 2600 * rnd(0.9, 1.15), 1200, 1.1); },   // dry sand tick
    impPetal(v, t) {           // soft pluck
      const r = rnd(0.9, 1.15);
      osc(v, 'triangle', 1250 * r, 1650 * r, t, 0.07, 0.09, { lp: 4000 });
      noise(v, t, 0.04, 0.05, 'highpass', 4500, 4500);
    },
    tick(v, t) { osc(v, 'square', 1250, 1250, t, 0.03, 0.08, { lp: 4000, atk: 0.001 }); },
    tickHi(v, t) { osc(v, 'square', 1850, 1850, t, 0.035, 0.11, { lp: 5000, atk: 0.001 }); osc(v, 'sine', 925, 925, t, 0.05, 0.06); },
    splash(v, t) {
      noise(v, t, 0.12, 0.2, 'bandpass', 1300, 450, 1.2, true);
      osc(v, 'sine', 480, 1100, t, 0.06, 0.2);
    },
    shoot(v, t, o) {
      if (o && W[o.weapon]) return W[o.weapon](v, t);
      const r = rnd(0.93, 1.08);
      osc(v, 'square', 1500 * r, 480 * r, t, 0.11, 0.16, { lp: 5000 });
      osc(v, 'sine', 320 * r, 110, t, 0.12, 0.3);
      noise(v, t, 0.025, 0.12, 'highpass', 4000, 4000);
    },
    shootFar(v, t, o) {
      if (o && W[o.weapon]) return W[o.weapon](v, t);
      const r = rnd(0.85, 1.15);
      osc(v, 'sawtooth', 900 * r, 380 * r, t, 0.09, 0.09, { lp: 1800 });
      osc(v, 'sine', 250 * r, 100, t, 0.09, 0.12);
    },
    killConfirm(v, t) {   // 9 Dec S1 "dunk": a deep round thud with a wooden knock on top, then one short bright note
      osc(v, 'sine', 150, 46, t, 0.22, 0.75, { atk: 0.002 });
      osc(v, 'triangle', 560, 240, t, 0.06, 0.2, { lp: 2200, atk: 0.001 });
      noise(v, t, 0.05, 0.22, 'lowpass', 700, 220, 0.9, true);
      osc(v, 'triangle', 1480, 1480, t + 0.09, 0.1, 0.12, { lp: 7000 });
    },
    odOn(v, t) {          // 10 Dec brainstorm 1: overdrive on: a power-up whoosh rising into a buzzing saw chord
      noise(v, t, 0.45, 0.28, 'bandpass', 300, 3800, 1.4);
      osc(v, 'sawtooth', 110, 220, t, 0.5, 0.22, { lp: 2400, atk: 0.05 });
      osc(v, 'sawtooth', 165, 330, t + 0.02, 0.5, 0.16, { lp: 2400, atk: 0.05 });
      osc(v, 'square', 440, 440, t + 0.42, 0.18, 0.1, { lp: 3200 });
      osc(v, 'square', 660, 660, t + 0.42, 0.22, 0.08, { lp: 3200 });
      osc(v, 'sine', 70, 40, t + 0.4, 0.3, 0.5);
    },
    odReady(v, t) {       // 10 Dec brainstorm 1: bar full: three quick rising glassy notes
      osc(v, 'triangle', 880, 880, t, 0.09, 0.16, { lp: 8000 });
      osc(v, 'triangle', 1175, 1175, t + 0.08, 0.09, 0.16, { lp: 8000 });
      osc(v, 'triangle', 1568, 1568, t + 0.16, 0.22, 0.18, { lp: 8000 });
      osc(v, 'sine', 3136, 3136, t + 0.16, 0.18, 0.04);
    },
    clash(v, t) {         // 10 Dec brainstorm 2: FINAL CLASH: deep boom + two descending alarm horns + a crash
      osc(v, 'sine', 90, 30, t, 0.9, 0.9, { atk: 0.003 });
      noise(v, t, 0.6, 0.45, 'lowpass', 1800, 120, 0.8, true);
      osc(v, 'sawtooth', 392, 330, t + 0.05, 0.42, 0.16, { lp: 1800, atk: 0.02 });
      osc(v, 'sawtooth', 294, 247, t + 0.05, 0.42, 0.16, { lp: 1800, atk: 0.02 });
      osc(v, 'sawtooth', 392, 294, t + 0.52, 0.6, 0.16, { lp: 1600, atk: 0.02 });
      osc(v, 'sawtooth', 294, 196, t + 0.52, 0.6, 0.16, { lp: 1600, atk: 0.02 });
      noise(v, t + 0.5, 0.35, 0.18, 'highpass', 3000, 3000);
    },
    skill(v, t) {         // 10 Dec brainstorm 5: race skill: a punchy pop with a bright sweep
      osc(v, 'sine', 180, 60, t, 0.18, 0.55, { atk: 0.002 });
      noise(v, t, 0.25, 0.3, 'bandpass', 900, 4200, 1.2);
      osc(v, 'triangle', 600, 1400, t + 0.02, 0.16, 0.1, { lp: 6000 });
    },
    perk(v, t) {          // 10 Dec brainstorm 6: perk taken: a short rising major arpeggio
      osc(v, 'triangle', 660, 660, t, 0.08, 0.16, { lp: 7000 });
      osc(v, 'triangle', 830, 830, t + 0.07, 0.08, 0.16, { lp: 7000 });
      osc(v, 'triangle', 990, 990, t + 0.14, 0.18, 0.18, { lp: 7000 });
    },
    homeOn(v, t) {        // 10 Dec brainstorm 5: entering your home turf: a warm two-note chime
      osc(v, 'sine', 523, 523, t, 0.3, 0.12, { atk: 0.01 });
      osc(v, 'sine', 784, 784, t + 0.1, 0.4, 0.12, { atk: 0.01 });
    },
    glide(v, t) {         // 10 Dec brainstorm 5: wings open: a soft airy swoosh with a light rising whistle
      noise(v, t, 0.5, 0.2, 'bandpass', 700, 2400, 0.9);
      osc(v, 'sine', 520, 980, t + 0.05, 0.4, 0.06, { atk: 0.08 });
    },
    crack(v, t) {         // 10 Dec brainstorm 2: cocoon cracks: a dry snap with a glassy tick
      noise(v, t, 0.07, 0.4, 'bandpass', 2600, 900, 2.5);
      osc(v, 'square', 1900, 700, t, 0.05, 0.1, { lp: 5000, atk: 0.001 });
      noise(v, t + 0.06, 0.05, 0.18, 'highpass', 5000, 5000);
    },
    whiz(v, t) {          // 9 Dec S1: a projectile zips past the ear: a fast falling hiss + a thin pitch drop (doppler)
      const r = rnd(0.9, 1.12);
      noise(v, t, 0.16, 0.24, 'bandpass', 5200 * r, 1300 * r, 3.2);
      osc(v, 'sine', 2300 * r, 760 * r, t + 0.01, 0.13, 0.07, { atk: 0.02 });
    },
    headHit(v, t) {       // 9 Dec S1: a crisp high double ping for a head hit
      osc(v, 'square', 3000, 2700, t, 0.035, 0.12, { lp: 7000, atk: 0.001 });
      osc(v, 'sine', 4200, 4100, t + 0.035, 0.07, 0.14);
      noise(v, t, 0.02, 0.1, 'highpass', 6000, 6000);
    },
    hit(v, t) {
      osc(v, 'square', 2400, 1900, t, 0.04, 0.16, { lp: 6000 });
      osc(v, 'sine', 3600, 3000, t, 0.05, 0.12);
      noise(v, t, 0.02, 0.1, 'highpass', 5000, 5000);
    },
    hurt(v, t) {
      osc(v, 'sine', 170, 55, t, 0.2, 0.55);
      osc(v, 'triangle', 300, 90, t, 0.1, 0.18, { lp: 900 });
      noise(v, t, 0.1, 0.2, 'lowpass', 500, 150, 0.8, true);
    },
    ko(v, t) {
      osc(v, 'sine', 720, 180, t, 0.2, 0.4);
      osc(v, 'sine', 260, 650, t + 0.12, 0.1, 0.25);
      noise(v, t, 0.08, 0.1, 'bandpass', 900, 300, 2, true);
    },
    cocoon(v, t) {
      osc(v, 'sine', 210, 170, t, 0.45, 0.32, { atk: 0.05, vib: [14, 40] });
      osc(v, 'triangle', 420, 340, t, 0.4, 0.1, { atk: 0.05, vib: [14, 70], lp: 1200 });
    },
    split(v, t) {
      [0, 0.09, 0.18].forEach((d, i) => osc(v, 'sine', 180 + i * 40, 520 + i * 90, t + d, 0.11, 0.3));
      [880, 1175, 1568, 2093].forEach((f, i) => osc(v, 'triangle', f, f * 1.01, t + 0.16 + i * 0.06, 0.2, 0.1));
      noise(v, t + 0.05, 0.25, 0.05, 'bandpass', 1500, 3500, 3, true);
    },
    rescued(v, t) {
      osc(v, 'sine', 300, 950, t, 0.07, 0.35);
      osc(v, 'triangle', 988, 988, t + 0.08, 0.45, 0.2);
      osc(v, 'triangle', 1480, 1480, t + 0.17, 0.55, 0.18);
      osc(v, 'sine', 1976, 1976, t + 0.17, 0.5, 0.06);
    },
    zone(v, t, o) {     // 8 Dec dash elements: a field appears (o.race 0 moss poof, 1 frost crackle, 2 ember hiss, 3 sand rush, 4 petal chimes)
      const r = o ? o.race : 0;
      if (r === 0) { noise(v, t, 0.3, 0.22, 'lowpass', 900, 300, 0.8, true); osc(v, 'sine', 220, 140, t, 0.2, 0.2, { atk: 0.02 }); }
      else if (r === 1) { for (let i = 0; i < 4; i++) osc(v, 'triangle', rnd(2200, 3400), rnd(2000, 3000), t + i * 0.04, 0.06, 0.08); noise(v, t, 0.2, 0.12, 'highpass', 5000, 3000); }
      else if (r === 2) { noise(v, t, 0.45, 0.22, 'highpass', 2500, 6000, 0.7, true); osc(v, 'sawtooth', 110, 70, t, 0.25, 0.08, { lp: 600 }); }
      else if (r === 3) { noise(v, t, 0.4, 0.28, 'bandpass', 600, 2400, 1.1, true); }
      else { [1568, 2093, 2637].forEach((f, i) => osc(v, 'triangle', f, f, t + i * 0.05, 0.25, 0.09)); noise(v, t, 0.15, 0.05, 'highpass', 6000, 6000); }
    },
    gust(v, t) {        // 8 Dec: Driftani sand gust shoves you away
      noise(v, t, 0.35, 0.35, 'bandpass', 400, 2600, 1.3, true);
      osc(v, 'sine', 140, 60, t, 0.2, 0.3);
    },
    zoneIn(v, t, o) {   // 8 Dec: you enter a field (good = soft rising, bad = low warble)
      if (o && o.good) { osc(v, 'sine', 660, 990, t, 0.18, 0.12); osc(v, 'triangle', 1320, 1320, t + 0.06, 0.2, 0.05); }
      else { osc(v, 'sawtooth', 220, 150, t, 0.25, 0.08, { lp: 800, vib: [12, 20] }); }
    },
    savedBlast(v, t) {  // B1 (8 Dec): deep whump + bright crack + airy whoosh outward
      osc(v, 'sine', 160, 45, t, 0.35, 0.5, { atk: 0.003 });
      noise(v, t, 0.12, 0.3, 'bandpass', 2400, 600, 1.2);
      noise(v, t + 0.03, 0.4, 0.14, 'bandpass', 500, 3000, 1.5, true);
      osc(v, 'triangle', 660, 1320, t + 0.05, 0.18, 0.12);
    },
    lastStand(v, t) {   // shield up: low swell + rising fifth stab
      osc(v, 'sawtooth', 110, 220, t, 0.5, 0.18, { lp: 900, atk: 0.04 });
      osc(v, 'square', 440, 440, t + 0.06, 0.16, 0.08, { lp: 2200 });
      osc(v, 'square', 660, 660, t + 0.2, 0.4, 0.09, { lp: 2400 });
      osc(v, 'sine', 1320, 1320, t + 0.2, 0.45, 0.08, { vib: [9, 18] });
    },
    converted(v, t) {
      osc(v, 'sawtooth', 900, 180, t, 0.65, 0.2, { lp: 1600, vib: [16, 70], atk: 0.02 });
      osc(v, 'sine', 450, 90, t, 0.65, 0.25, { vib: [16, 30] });
    },
    objHit(v, t) {
      const k = rnd(0.9, 1.15);
      noise(v, t, 0.06, 0.35, 'bandpass', 700 * k, 350 * k, 2.5);
      osc(v, 'sine', 200 * k, 95, t, 0.09, 0.35);
    },
    objDestroyed(v, t) {
      noise(v, t, 0.6, 0.5, 'lowpass', 3200, 250, 0.8);
      osc(v, 'sine', 100, 38, t, 0.45, 0.6);
      for (let i = 0; i < 5; i++) noise(v, t + 0.06 + i * rnd(0.05, 0.09), 0.04, 0.2, 'bandpass', rnd(600, 2200), 400, 3);
    },
    jump(v, t) { osc(v, 'sine', 230, 620, t, 0.16, 0.3, { vib: [22, 25] }); osc(v, 'triangle', 460, 1100, t, 0.12, 0.06); },
    dash(v, t) { noise(v, t, 0.28, 0.35, 'bandpass', 350, 3200, 1.4, true); },
    countdown(v, t) { osc(v, 'sine', 660, 660, t, 0.18, 0.35, { atk: 0.01 }); osc(v, 'square', 660, 660, t, 0.15, 0.05, { lp: 1800 }); },
    go(v, t) { osc(v, 'sine', 990, 990, t, 0.4, 0.38, { atk: 0.01 }); osc(v, 'square', 990, 990, t, 0.3, 0.06, { lp: 2500 }); osc(v, 'sine', 1980, 1980, t, 0.3, 0.1); },
    win(v, t) {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        const d = i * 0.13, last = i === 3, L = last ? 0.55 : 0.2;
        osc(v, 'triangle', f, f, t + d, L, 0.28); osc(v, 'square', f, f, t + d, L, 0.05, { lp: 2500 });
      });
      osc(v, 'sine', 1568, 1568, t + 0.39, 0.5, 0.08);
    },
    lose(v, t) {
      [440, 392, 349.23, 261.63].forEach((f, i) => {
        const d = i * 0.2, L = i === 3 ? 0.7 : 0.25;
        osc(v, 'sawtooth', f, f * 0.97, t + d, L, 0.16, { lp: 1200 }); osc(v, 'sine', f / 2, f / 2, t + d, L, 0.2);
      });
    },
    uiClick(v, t) { osc(v, 'sine', 1300, 800, t, 0.05, 0.2); osc(v, 'triangle', 2600, 1600, t, 0.03, 0.05); },
    uiHover(v, t) { osc(v, 'sine', 1900, 1900, t, 0.025, 0.05); },
    speech(v, t) {
      let d = 0;
      const n = 4 + ((Math.random() * 3) | 0);
      for (let i = 0; i < n; i++) {
        const L = rnd(0.05, 0.09), f = rnd(180, 340), fm = rnd(500, 1800);
        osc(v, 'sawtooth', f, f * rnd(0.8, 1.3), t + d, L, 0.22, { bp: fm, q: 6, atk: 0.008 });
        d += L + rnd(0.01, 0.04);
      }
    },
  };

  // ---- play ----------------------------------------------------------------
  function killVoice(v) {
    try {
      v.out.gain.cancelScheduledValues(ctx.currentTime);
      v.out.gain.setTargetAtTime(0, ctx.currentTime, 0.01);
      const stopAt = ctx.currentTime + 0.06;
      for (const s of v.srcs) { try { s.stop(stopAt); } catch (e) {} }
    } catch (e) {}
  }

  function play(name, opts = {}) {
    const { pan = 0, dist = 0, pitch = 1, gain = 1, weapon, id } = opts;
    if (muted || failed) return;
    try {
      const def = S[name];
      if (!def) return;
      if (!ctx) return;                      // not unlocked yet
      if (ctx.state !== 'running') { ctx.resume && ctx.resume().catch(() => {}); if (ctx.state !== 'running') return; }
      if (!(dist < MAX_DIST)) return;
      const now = ctx.currentTime;
      const isShot = (name === 'shoot' || name === 'shootFar') && W[weapon];
      let gap = MIN_GAP[name] === undefined ? DEFAULT_GAP : MIN_GAP[name];
      if (isShot) gap = WEAPON_GAP[weapon][name === 'shoot' ? 0 : 1];
      // key: per name (+weapon, +shooter id when given, so pellets of one shot dedupe per shooter)
      const key = isShot ? name + weapon + (id !== undefined ? '#' + id : '') : name;
      if (lastPlay[key] !== undefined && now - lastPlay[key] < gap) { dropped++; return; }
      voices = voices.filter(v => v.end > now);
      if (voices.length >= LOW_PRIO_CUTOFF && LOW_PRIO.has(name)) { dropped++; return; }
      lastPlay[key] = now;
      while (voices.length >= MAX_VOICES) killVoice(voices.shift());   // steal oldest

      const q = Math.max(0, 1 - dist / MAX_DIST);
      const att = (1 / (1 + dist * 0.12)) * q;              // smooth to silence at MAX_DIST
      const out = ctx.createGain();
      out.gain.value = Math.max(0, gain) * att;
      let head = out;
      if (ctx.createStereoPanner) {
        const sp = ctx.createStereoPanner(); sp.pan.value = Math.max(-1, Math.min(1, +pan || 0));
        out.connect(sp); head = sp;
      }
      if (isShot && name === 'shootFar') { // distant shots: duller
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200;
        head.connect(lp); head = lp; out.gain.value *= 0.6;
      }
      head.connect(bus);
      const v = mkVoice(now + 0.005, Math.max(0.1, +pitch || 1), out);
      def(v, v.t, opts);
      voices.push(v); played++;
      setTimeout(() => { try { out.disconnect(); head.disconnect(); } catch (e) {} }, Math.max(100, (v.end - now) * 1000 + 150));
    } catch (e) { /* never throw into the game loop */ }
  }

  // ---- music (11 Dec): Suno loops from audio/music/, own bus straight to the output (not through the
  // SFX compressor). Volume and mute are separate from the SFX volume; the global mute silences both.
  // Only the playing track (and the one fading in) stays decoded, to keep memory low.
  const MUSIC_DIR = 'audio/music/';
  const MUSIC_LEVEL = 0.55;                               // music sits under the effects
  const MUSIC_LOOP = { menu: true, match: true, finale: true, ufo: false };
  const MUSIC_FILE = { menu: 'menu', match: 'match', finale: 'clash', ufo: 'ufo' };
  let musicVol = 0.6, musicMuted = false, mGain = null, mDuck = null, mWant = null, mCur = null;
  const mBuf = Object.create(null), mLoad = Object.create(null);
  let mExt = null;
  const musicLevel = () => (muted || musicMuted ? 0 : musicVol * MUSIC_LEVEL);
  function musicExt() {
    if (mExt) return mExt;
    try { const a = new Audio(); mExt = a.canPlayType && a.canPlayType('audio/ogg; codecs="vorbis"') ? '.ogg' : '.mp3'; } catch (e) { mExt = '.mp3'; }
    return mExt;
  }
  function musicBus() {
    if (!ctx || mGain) return !!mGain;
    try {
      mGain = ctx.createGain(); mGain.gain.value = musicLevel();
      mDuck = ctx.createGain(); mDuck.gain.value = 1;
      mDuck.connect(mGain); mGain.connect(ctx.destination);
    } catch (e) { mGain = null; }
    return !!mGain;
  }
  function applyMusic() { if (mGain) try { mGain.gain.setTargetAtTime(musicLevel(), ctx.currentTime, 0.08); } catch (e) {} }
  function loadMusic(name) {
    if (mBuf[name]) return Promise.resolve(mBuf[name]);
    if (mLoad[name]) return mLoad[name];
    if (!ctx || typeof fetch === 'undefined') return Promise.resolve(null);
    mLoad[name] = fetch(MUSIC_DIR + MUSIC_FILE[name] + musicExt())
      .then((r) => { if (!r.ok) throw new Error('http ' + r.status); return r.arrayBuffer(); })
      .then((a) => new Promise((res, rej) => ctx.decodeAudioData(a, res, rej)))
      .then((b) => { mBuf[name] = b; delete mLoad[name]; return b; })
      .catch((e) => { delete mLoad[name]; console.warn('[music]', name, e && e.message); return null; });
    return mLoad[name];
  }
  function startTrack(name, fade, delay) {
    const b = mBuf[name];
    if (!b || !musicBus()) return;
    const t = ctx.currentTime + (delay || 0);
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = b; src.loop = true;
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(1, t + Math.max(0.05, fade));
    src.connect(g); g.connect(mDuck); src.start(t);
    mCur = { name, src, g };
  }
  function fadeOutCur(fade) {
    if (!mCur) return;
    const c = mCur; mCur = null;
    try {
      const t = ctx.currentTime;
      c.g.gain.cancelScheduledValues(t); c.g.gain.setValueAtTime(Math.max(0.0001, c.g.gain.value), t);
      c.g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.05, fade));
      c.src.stop(t + fade + 0.05);
    } catch (e) {}
    // free the decoded track once it is silent (unless it is wanted again meanwhile)
    setTimeout(() => { if (!(mCur && mCur.name === c.name) && mWant !== c.name) delete mBuf[c.name]; }, (fade + 0.3) * 1000);
  }
  // music(name | null, { fade, delay }): crossfade to a looping track; same name = no-op. Safe to call every frame.
  function music(name, o = {}) {
    if (name && !MUSIC_LOOP[name]) return;
    const fade = o.fade == null ? 1.5 : o.fade, delay = o.delay || 0;
    if (name === mWant) return;
    mWant = name || null;
    if (!ctx || failed) return;                           // unlock() starts mWant later
    if (!mWant) { fadeOutCur(fade); return; }
    loadMusic(mWant).then(() => {
      if (mWant !== name || (mCur && mCur.name === name)) return;
      fadeOutCur(fade); startTrack(name, fade, delay);
    });
  }
  // one-shot UFO cue: ducks the loop for its length
  function musicStinger() {
    if (!ctx || failed || muted || musicMuted || !musicBus()) return;
    loadMusic('ufo').then((b) => {
      if (!b) return;
      try {
        const t = ctx.currentTime, src = ctx.createBufferSource();
        src.buffer = b; src.connect(mGain); src.start(t);
        mDuck.gain.cancelScheduledValues(t); mDuck.gain.setTargetAtTime(0.3, t, 0.25);
        mDuck.gain.setTargetAtTime(1, t + b.duration - 1.5, 0.6);
      } catch (e) {}
    });
  }
  function resumeMusic() {
    if (!ctx || !mWant || (mCur && mCur.name === mWant)) return;
    const w = mWant; mWant = null; music(w, { fade: 1.2 });
  }
  function setMusicVolume(v) { musicVol = Math.max(0, Math.min(1, +v || 0)); applyMusic(); }
  function setMusicMuted(m) { musicMuted = !!m; applyMusic(); }

  return {
    unlock() { unlock(); resumeMusic(); }, setVolume, setMuted(m) { setMuted(m); applyMusic(); }, play, setListener,
    music, musicStinger, setMusicVolume, setMusicMuted,
    get musicTrack() { return mCur ? mCur.name : null; },
    get muted() { return muted; },
    get volume() { return volume; },
    names: Object.keys(S),
    get state() { return ctx ? ctx.state : (failed ? 'unavailable' : 'idle'); },
    stats() { return { state: ctx ? ctx.state : 'idle', voices: voices.length, played, dropped }; },
  };
}
