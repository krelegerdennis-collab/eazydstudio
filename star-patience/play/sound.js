// Geluid uit code (WebAudio), geen geluidsbestanden. Zacht en kort: een kaartspel voor rustige potjes.
let ctx = null;
let master = null;
let on = true;
let noiseBuf = null;

export function setOn(v) {
  on = !!v;
}

function ac() {
  if (!on) return null;
  if (!ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ctx = new C();
    master = ctx.createGain();
    master.gain.value = 0.55;
    master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

// Browsers starten geluid pas na een tik of klik.
export function unlock() {
  ac();
}

function tone(freq, at, dur, { type = 'sine', vol = 0.15, attack = 0.004 } = {}) {
  const c = ac();
  if (!c) return;
  const t = c.currentTime + at;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function noise(at, dur, { vol = 0.2, freq = 2000, q = 1, to = null } = {}) {
  const c = ac();
  if (!c) return;
  const t = c.currentTime + at;
  const s = c.createBufferSource();
  s.buffer = noiseBuf;
  const f = c.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.setValueAtTime(freq, t);
  if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
  f.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(master);
  s.start(t, Math.random() * 0.3);
  s.stop(t + dur + 0.02);
}

// Pentatonische toonladder: elke stap klinkt goed na de vorige.
const PENTA = [523.25, 587.33, 659.25, 783.99, 880.0];
const note = (n) => PENTA[n % 5] * 2 ** Math.floor(n / 5);

export const sfx = {
  // kaart neergelegd op tafel
  place() {
    noise(0, 0.07, { vol: 0.28, freq: 1600, q: 0.7 });
    tone(180, 0, 0.06, { type: 'triangle', vol: 0.05 });
  },
  // dichte kaart draait om
  flip() {
    noise(0.07, 0.05, { vol: 0.16, freq: 3800, q: 1.2 });
  },
  // kaart van de stapel
  draw() {
    noise(0, 0.13, { vol: 0.2, freq: 1200, to: 4200, q: 0.9 });
  },
  // kaart naar een eindstapel of een reeks in Sterrenpieken: stijgt mee
  up(n) {
    const f = note(Math.max(0, n - 1));
    noise(0, 0.05, { vol: 0.18, freq: 2200, q: 0.8 });
    tone(f, 0.01, 0.45, { vol: 0.11 });
    tone(f * 2, 0.01, 0.25, { vol: 0.03 });
  },
  // mag niet
  bad() {
    tone(150, 0, 0.14, { type: 'triangle', vol: 0.1 });
  },
  deal() {
    for (let k = 0; k < 7; k++) noise(k * 0.07, 0.05, { vol: 0.14, freq: 1700 + k * 80, q: 0.8 });
  },
  win() {
    [0, 2, 4, 5, 7, 10].forEach((n, k) => tone(note(n), k * 0.11, 0.9, { vol: 0.12 }));
    tone(note(10) * 2, 0.7, 1.4, { vol: 0.05 });
  },
  // een canasta: een klein feestakkoord met een glinster erachter
  canasta() {
    [0, 2, 4, 5, 7].forEach((n, k) => tone(note(n + 3), k * 0.08, 0.8, { vol: 0.1 }));
    tone(note(12), 0.42, 1.3, { vol: 0.08 });
    tone(note(14), 0.48, 1.2, { vol: 0.05 });
    noise(0.35, 0.6, { vol: 0.08, freq: 6000, to: 9000, q: 0.7 });
  },
  star() {
    [12, 14, 17].forEach((n, k) => tone(note(n), k * 0.07, 0.6, { vol: 0.07 }));
  },
};
