// Outbreak render: first-person weapon in view (viewmodel). Written by Claude (AI), 7 Dec 2026.
// Dennis: "kunnen we first person mode proberen maar dan wil ik ook het wapen zien".
//
//   const vm = createViewModel(camera, kit, config);   // a group on the camera (camera must be in the scene)
//   vm.update(dt, { on, team, phase, amp, yawRate, pitchRate, dip, speedK })   // every frame
//   vm.shot()                                           // recoil kick
//   vm.tip(out)                                         // world position of the muzzle (for flashes), returns out
//
// The gun is the race's own weapon model (the same TRELLIS gun the figures hold; the code gun until it is loaded),
// held by a fist + forearm stub in the race colour, bottom right. It bobs on the step clock, sways a little behind
// the mouse, kicks back on every shot and drops slightly on landing.
import * as THREE from 'three';
import { gunTemplate, holdFor, GUN_LEN } from './actors.js';
import { toon } from './planet.js';

export const VM = {
  muzzle: [0.29, -0.27, -1.05],  // camera space: where the muzzle sits (right, down, forward)
  yaw: 0.07,                      // rad: the barrel points a little inward, towards the crosshair
  pitch: 0.035,                   // rad: and a little up
  scale: 0.85,                    // base size (GUN_LEN 0.46 u long)
  bob: [0.011, 0.008],            // u side / up bob at full walk
  sway: 0.035,                    // rad per (rad/s) of turning, lags behind the mouse
  swayMax: 0.09,
  kick: [0.07, 0.2],              // u back, rad up per shot
  kickRate: 22,                   // 1/s critically damped spring
};

export function createViewModel(camera, kit, config) {
  const group = new THREE.Group(); group.name = 'viewmodel'; group.visible = false;
  camera.add(group);
  const holder = new THREE.Group();               // origin = muzzle; the template's barrel runs along -Z from +Z muzzle
  holder.rotation.set(VM.pitch, Math.PI + VM.yaw, 0);   // turn the gun around: muzzle points into the screen (-Z)
  group.add(holder);
  const guns = [], arms = [];
  let team = -1;
  const handGeo = new THREE.SphereGeometry(0.055, 14, 10); handGeo.scale(1, 0.9, 1.25);
  const armGeo = new THREE.CylinderGeometry(0.042, 0.055, 0.42, 12); armGeo.translate(0, -0.21, 0);

  function build(t) {
    const tpl = gunTemplate(config, t);
    const glb = !!tpl;
    if (guns[t] && guns[t].userData.glb === glb) return;
    if (guns[t]) holder.remove(guns[t]);
    let g;
    if (tpl) g = tpl.clone(true);
    else { g = new THREE.Mesh(kit.geo.guns[t], kit.mat.gun); g.scale.setScalar(1 / 1.35); }
    g.userData.glb = glb;
    g.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; o.frustumCulled = false; } });
    const h = holdFor(config, t);
    const k = VM.scale * Math.max(1, Math.min(1.5, 1 + 0.25 * (((h && h.scale) || 1.3) - 1.3)));   // long rifles read longer
    g.scale.multiplyScalar(k); g.userData.len = GUN_LEN * k;
    holder.add(g); guns[t] = g;
    if (!arms[t]) {                                   // fist at the grip + forearm going out of the screen, race colour
      const mat = toon(kit.teamColors[t].clone().lerp(new THREE.Color(1, 1, 1), 0.15));
      const a = new THREE.Group();
      const fist = new THREE.Mesh(handGeo, mat); a.add(fist);
      const arm = new THREE.Mesh(armGeo, mat); arm.rotation.set(0.75, 0, -0.75); a.add(arm);
      for (const m of [fist, arm]) { m.castShadow = false; m.frustumCulled = false; }
      holder.add(a); arms[t] = a;
    }
    const L = g.userData.len, grip = ((h && h.grip) || 0.6) * L;
    arms[t].position.set(0, -0.045, -grip);             // template space: barrel along -Z from the muzzle (0)
  }
  function setTeam(t) {
    if (t < 0) return;
    build(t);                                         // (re)build when the GLB gun became available
    if (t === team) return;
    team = t;
    for (let i = 0; i < guns.length; i++) if (guns[i]) guns[i].visible = i === t;
    for (let i = 0; i < arms.length; i++) if (arms[i]) arms[i].visible = i === t;
  }

  let kx = 0, kv = 0, sx = 0, sy = 0, wasOn = false;
  return {
    group,
    get on() { return group.visible; },
    shot() { kv += VM.kickRate * Math.E; },
    /** world position of the muzzle */
    tip(out) { holder.updateWorldMatrix(true, false); return out.setFromMatrixPosition(holder.matrixWorld); },
    update(dt, s) {
      group.visible = !!s.on;
      if (!s.on) { wasOn = false; return; }
      setTeam(s.team);
      if (!wasOn) { kx = kv = sx = sy = 0; wasOn = true; }
      // recoil: critically damped spring (peak ~45 ms)
      if (kx !== 0 || kv !== 0) {
        const w = VM.kickRate, e = Math.exp(-w * dt), c = kv + w * kx;
        kx = (kx + c * dt) * e; kv = (kv - w * c * dt) * e;
        if (Math.abs(kx) < 1e-4 && Math.abs(kv) < 1e-3) kx = kv = 0;
      }
      const k = 1 - Math.exp(-10 * dt);
      sx += (Math.max(-VM.swayMax, Math.min(VM.swayMax, -s.yawRate * VM.sway)) - sx) * k;
      sy += (Math.max(-VM.swayMax, Math.min(VM.swayMax, s.pitchRate * VM.sway)) - sy) * k;
      const a = Math.min(1, s.amp || 0), ph = s.phase || 0;
      const bx = VM.bob[0] * a * Math.sin(ph), by = VM.bob[1] * a * Math.cos(2 * ph);
      const back = Math.min(1, s.speedK || 0) * 0.05;
      holder.position.set(VM.muzzle[0] + bx + sx * 0.4, VM.muzzle[1] + by + (s.dip || 0) * 0.35 - sy * 0.3, VM.muzzle[2] + VM.kick[0] * kx + back);
      holder.rotation.set(VM.pitch + VM.kick[1] * kx + sy, Math.PI + VM.yaw + sx, -sx * 0.6);
    },
  };
}
