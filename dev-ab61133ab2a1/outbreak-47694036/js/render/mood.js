// Outbreak match mood: the sun sets over the match and the last minute turns to dusk (everything alive glows brighter),
// plus glowing footprints in the moss and the meadow. Written by Claude (AI), 8 Dec 2026 (Dennis: "go" on 10+5+1+3+4+6).
// Visual only (no sim / net). Shared uniforms, read by js/render/planet.js and js/render/atmos.js, set by js/render/view.js.
import * as THREE from 'three';

export const MOOD = {
  sunTilt: [0.6, 1.5],       // sun tangent lean at the start / end of a match: elevation ~59 deg -> ~34 deg (lower = black backlit silhouettes)
  duskFrom: 60, duskTo: 10,  // s before the end: dusk fades in between these
  sunDim: 0.45,              // sun light lost at full dusk
  hemiDim: 0.4,              // sky light lost at full dusk
  duskGrade: [0.6, 0.52, 0.78], // colour grade multiplier at full dusk (darker, violet); glowing things are boosted to stand out
  steps: 32, stepLife: 5,    // footprints kept / seconds they glow
  stepNear: 14,              // only players this close to the camera (u) leave them, so the slots are not used up far away
};

export const MOOD_U = {
  uNight: { value: 0 },
  uSteps: { value: Array.from({ length: MOOD.steps }, () => new THREE.Vector4(0, 0, 0, -100)) },
  uStepsOn: { value: 1 },
};

const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Match clock -> sun lean (for placeSun) and dusk 0..1 (MOOD_U.uNight). t < 0 or past the end = daytime. */
export function moodAt(t, len) {
  if (!(t >= 0) || !(len > 0) || t > len + 1) { MOOD_U.uNight.value = 0; return MOOD.sunTilt[0]; }
  const p = sm(0, len, t);
  MOOD_U.uNight.value = sm(len - MOOD.duskFrom, len - MOOD.duskTo, t);
  return MOOD.sunTilt[0] + (MOOD.sunTilt[1] - MOOD.sunTilt[0]) * p;
}

let stepI = 0;
/** One footprint at world point (x,y,z) at shader time now (planet uTime). */
export function addStep(x, y, z, now) {
  MOOD_U.uSteps.value[stepI].set(x, y, z, now);
  stepI = (stepI + 1) % MOOD.steps;
}
/** Quality step 0.4..1: footprints off at <= 0.5. */
export function setMoodDetail(d) { MOOD_U.uStepsOn.value = d > 0.6 ? 1 : 0; }
