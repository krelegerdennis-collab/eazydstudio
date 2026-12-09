// Jump arc (9 Dec, F1/F2/F3): ONE pure, deterministic height function shared by the sim, the client
// prediction, the snapshot decoder and the bots. No state, no imports.
//
//   F1 cfg.jump.gravity (u/s^2, 0/undefined = legacy parabola from duration + peakHeight):
//      one planet gravity; the air time of a normal jump AND of a jump pad follows from it.
//   F2 cfg.jump.hang {enabled, time, riseMult, fallMult}: rise at gravity*riseMult (fast), stand still at
//      the top for `time` seconds, fall at gravity*fallMult (slower). Velocity is 0 at both ends of the
//      hang, so the curve stays smooth.
//   F3 cfg.jump.hold {enabled, minHeight, maxHeight}: holding the jump button until the top gives
//      maxHeight; letting go earlier brakes the rise (a stronger "cut" gravity until the top). Releasing on
//      the first possible tick gives minHeight. `rel` = seconds after takeoff at which the button was
//      released (0 = still held / held to the top). Pads ignore it.
//
// jumpArc(cfg, pad, rel) -> { peak, dur, at(t) -> height, window(h) -> [tLow, tHigh] | null }

/** True when the gravity model (F1) is on for this config. */
export function gravityOn(cfg) { return !!(cfg && cfg.jump && cfg.jump.gravity > 0); }
/** True when hold-to-jump-higher (F3) is on (needs the gravity model). */
export function holdOn(cfg) { return gravityOn(cfg) && !!(cfg.jump.hold && cfg.jump.hold.enabled); }

// One solver, no allocation: fills the scratch record S (hot path: feetOf runs per bullet and player).
const S = { legacy: false, v0: 0, gu: 0, gd: 0, gc: 0, th: 0, rel: 0, hr: 0, vr: 0, ta: 0, peak: 0, dur: 0, cut: false };
function solve(cfg, pad, rel) {
  const Jc = cfg && cfg.jump, J = pad && cfg.pads ? cfg.pads : Jc;
  if (!J) return false;
  if (!(Jc && Jc.gravity > 0)) { S.legacy = true; S.dur = J.duration; S.peak = J.peakHeight; S.ta = J.duration / 2; return true; }
  S.legacy = false;
  const g = Jc.gravity, H = Jc.hang && Jc.hang.enabled ? Jc.hang : null;
  const gu = g * (H ? H.riseMult : 1), gd = g * (H ? H.fallMult : 1), th = H ? H.time : 0;
  const V = !pad && Jc.hold && Jc.hold.enabled ? Jc.hold : null;
  const full = V ? V.maxHeight : J.peakHeight;
  const v0 = Math.sqrt(2 * gu * full), tUp = v0 / gu;
  // rise: up to `rel` at gu, then (released early) at the cut gravity gc
  let ta = tUp, peak = full, cut = false, hr = 0, vr = 0, gc = gu;
  if (V && rel > 0 && rel < tUp - 1e-9) {
    const t1 = 2 / (cfg.tickRate || 30);                       // earliest possible release (takeoff tick + 1)
    const h1 = v0 * t1 - gu * t1 * t1 / 2, v1 = v0 - gu * t1;
    gc = V.minHeight > h1 + 1e-6 ? Math.max(gu, v1 * v1 / (2 * (V.minHeight - h1))) : gu * 50;
    hr = v0 * rel - gu * rel * rel / 2; vr = v0 - gu * rel;
    ta = rel + vr / gc; peak = hr + vr * vr / (2 * gc); cut = true;
  }
  S.v0 = v0; S.gu = gu; S.gd = gd; S.gc = gc; S.th = th; S.rel = rel; S.hr = hr; S.vr = vr; S.ta = ta; S.peak = peak; S.cut = cut;
  S.dur = ta + th + Math.sqrt(2 * peak / gd);
  return true;
}
function heightOf(a, t) {
  if (!(t > 0) || !(a.dur > 0) || t >= a.dur) return 0;
  if (a.legacy) { const u = t / a.dur; return 4 * a.peak * u * (1 - u); }
  if (t <= a.ta) {
    if (!a.cut || t <= a.rel) return a.v0 * t - a.gu * t * t / 2;
    const x = t - a.rel; return a.hr + a.vr * x - a.gc * x * x / 2;
  }
  if (t <= a.ta + a.th) return a.peak;
  const x = t - a.ta - a.th; return Math.max(0, a.peak - a.gd * x * x / 2);
}

/**
 * The arc of one jump as an object (bots, tests). pad = launched by a jump pad (cfg.pads.peakHeight),
 * rel = release time (s since takeoff, 0 = not released). Returns null when jumping is not configured.
 */
export function jumpArc(cfg, pad = false, rel = 0) {
  if (!solve(cfg, pad, rel)) return null;
  const a = { ...S };
  return {
    peak: a.peak, dur: a.dur, tUp: a.ta,
    at(t) { return heightOf(a, t); },
    /** Times [tLow, tHigh] (s since takeoff) between which the feet are above h, or null. */
    window(h) {
      if (!(a.dur > 0) || !(a.peak > h)) return null;
      const hh = Math.max(0, h);
      if (a.legacy) {
        const u0 = (1 - Math.sqrt(1 - Math.min(0.999, hh / a.peak))) / 2;
        return [u0 * a.dur, (1 - u0) * a.dur];
      }
      let lo;
      if (a.cut && hh > a.hr) lo = a.rel + (a.vr - Math.sqrt(Math.max(0, a.vr * a.vr - 2 * a.gc * (hh - a.hr)))) / a.gc;
      else lo = (a.v0 - Math.sqrt(Math.max(0, a.v0 * a.v0 - 2 * a.gu * hh))) / a.gu;
      return [lo, a.ta + a.th + Math.sqrt(2 * (a.peak - hh) / a.gd)];
    },
  };
}

/** Height (u) at t seconds since takeoff. */
export function arcHeight(t, cfg, pad = false, rel = 0) {
  if (!(t > 0) || !solve(cfg, pad, rel)) return 0;
  return heightOf(S, t);
}
/** Air time (s) of the jump. */
export function arcDuration(cfg, pad = false, rel = 0) {
  return solve(cfg, pad, rel) ? S.dur : 0;
}
