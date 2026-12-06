// Outbreak v4 (blok G) client weapon: low-poly gun per race (code only, no assets) and the client-side
// estimate of the sim's spread / fire cooldown (crosshair size, recoil kick, instant local muzzle flash).
// Written by Claude (AI), render & input engineer, 5 Dec 2026.
//
//   const guns = buildGunGeometries(config)         // [BufferGeometry x teams], vertex coloured, muzzle tip at the origin,
//                                                   // barrel along -Z (the gun group sits ON the sim muzzle point)
//   const wc = createWeaponClient(config)
//   const shots = wc.tick(cmd, me, phase)           // once per 30 Hz input tick, AFTER net.sendInput (me = net.local)
//   wc.spread                                       // estimated spread cone (rad), same formula as sim.js
import * as THREE from 'three';
import { weaponFor } from '../sim.js';

// ---------------------------------------------------------------- gun models

/** Gun tuning (u). The muzzle tip is at the origin, the gun extends back along -Z. */
export const GUN = {
  scale: 1.35,   // the round race models are ~0.55 u wide: a bigger gun reads from the shoulder camera
  yaw: 0.38,     // rad: the gun body angles out to the right (the tip stays ON the sim muzzle, it points a bit inward)
};

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();

/** Merge [geometry, color, x,y,z, rx,ry,rz, sx,sy,sz] parts into one non-indexed geometry with a color attribute. */
function mergeParts(parts) {
  const pos = [], nor = [], col = [];
  const c = new THREE.Color(), nm = new THREE.Matrix3();
  for (const [g0, color, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1] of parts) {
    const g = g0.index ? g0.toNonIndexed() : g0.clone();
    _e.set(rx, ry, rz); _q.setFromEuler(_e); _s.set(sx, sy, sz); _p.set(x, y, z);
    _m.compose(_p, _q, _s);
    g.applyMatrix4(_m);
    nm.getNormalMatrix(_m);
    c.set(color);
    const pa = g.attributes.position.array, na = g.attributes.normal.array;
    for (let i = 0; i < pa.length; i += 3) {
      pos.push(pa[i], pa[i + 1], pa[i + 2]); nor.push(na[i], na[i + 1], na[i + 2]);
      col.push(c.r, c.g, c.b);
    }
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}

const HALF = Math.PI / 2;
/** One builder per race (index = team): Spore, Frost, Ember, Dune, Petal Blaster. Shapes only differ a little (block H brings real differences). */
const BUILDERS = [
  // 0 Spore Blaster (Thallans, moss): round organic body, glowing spore bulb on top
  (cyl, box, sph, ico, oct, team) => [
    [cyl(0.05, 0.06, 0.26, 7), '#2f5a2a', 0, 0, -0.13, HALF],
    [cyl(0.065, 0.065, 0.04, 8), team, 0, 0, -0.02, HALF],
    [sph(0.12, 8, 6), '#4f8a3c', 0, -0.01, -0.34, 0, 0, 0, 1, 0.9, 1.25],
    [sph(0.075, 8, 6), '#c8f07a', 0, 0.1, -0.3],
    [box(0.06, 0.16, 0.08), '#2b3a22', 0, -0.13, -0.38, -0.25],
  ],
  // 1 Frost Blaster (Glacians, ice): angular pale body, ice crystal under the barrel
  (cyl, box, sph, ico, oct, team) => [
    [cyl(0.04, 0.05, 0.3, 6), '#e8f6ff', 0, 0, -0.15, HALF],
    [box(0.1, 0.12, 0.26), '#8db6de', 0, 0, -0.38],
    [oct(0.07), '#bfe6ff', 0, -0.07, -0.16, 0, 0, 0, 0.7, 0.7, 2.4],
    [cyl(0.055, 0.055, 0.035, 6), team, 0, 0, -0.02, HALF],
    [box(0.06, 0.15, 0.07), '#4a6d93', 0, -0.13, -0.42, -0.2],
  ],
  // 2 Ember Blaster (Pyrrhi, lava): chunky dark body with glowing fins, short wide barrel
  (cyl, box, sph, ico, oct, team) => [
    [cyl(0.065, 0.07, 0.2, 8), '#3a2c30', 0, 0, -0.1, HALF],
    [cyl(0.075, 0.075, 0.04, 8), '#ff6a1a', 0, 0, -0.03, HALF],
    [box(0.15, 0.14, 0.28), '#433540', 0, 0, -0.34],
    [box(0.02, 0.07, 0.18), '#ff8a2a', 0.045, 0.1, -0.34],
    [box(0.02, 0.07, 0.18), '#ff8a2a', -0.045, 0.1, -0.34],
    [box(0.07, 0.15, 0.08), '#241c26', 0, -0.14, -0.4, -0.25],
  ],
  // 3 Dune Blaster (Driftani, desert): long thin barrel, sand body, scope on top
  (cyl, box, sph, ico, oct, team) => [
    [cyl(0.032, 0.04, 0.42, 6), '#a87444', 0, 0, -0.21, HALF],
    [cyl(0.05, 0.05, 0.035, 6), team, 0, 0, -0.02, HALF],
    [box(0.09, 0.11, 0.24), '#e2bf7c', 0, 0, -0.46],
    [cyl(0.03, 0.03, 0.18, 6), '#5a3d24', 0, 0.09, -0.42, HALF],
    [box(0.06, 0.15, 0.07), '#7a5434', 0, -0.13, -0.5, -0.25],
  ],
  // 4 Petal Blaster (Tinies, meadow): short barrel with a ring of petals around the muzzle
  (cyl, box, sph, ico, oct, team) => {
    const parts = [
      [cyl(0.04, 0.05, 0.2, 7), '#7fbf5a', 0, 0, -0.12, HALF],
      [sph(0.1, 8, 6), '#f4e6ff', 0, 0, -0.3, 0, 0, 0, 1, 0.95, 1.2],
      [box(0.06, 0.14, 0.07), '#68b552', 0, -0.12, -0.34, -0.25],
      [sph(0.035, 6, 4), '#fff09a', 0, 0, -0.03],
    ];
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      parts.push([sph(0.045, 6, 4), '#ffb0d0', Math.cos(a) * 0.06, Math.sin(a) * 0.06, -0.04, 0, 0, a, 1.5, 0.8, 0.45]);
    }
    return parts;
  },
];

/** [BufferGeometry per team]: vertex-coloured low-poly guns (muzzle tip at the origin, barrel along -Z). */
export function buildGunGeometries(config) {
  const cyl = (rt, rb, h, n) => new THREE.CylinderGeometry(rt, rb, h, n, 1);
  const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
  const sph = (r, w, h) => new THREE.SphereGeometry(r, w, h);
  const ico = (r) => new THREE.IcosahedronGeometry(r, 0);
  const oct = (r) => new THREE.OctahedronGeometry(r, 0);
  const n = (config.teamColors || []).length || 5;
  const out = [];
  for (let t = 0; t < n; t++) {
    // CylinderGeometry is along Y; rotation.x = +90 deg turns it along Z (the part's z is its centre)
    const build = BUILDERS[t % BUILDERS.length];
    out.push(mergeParts(build(cyl, box, sph, ico, oct, config.teamColors[t] || '#ffffff')));
  }
  return out;
}

// ---------------------------------------------------------------- client weapon estimate

/**
 * Mirrors sim.step for the local player only: spread (base + move + air, jump to base, recover at spreadRecover,
 * +spreadPerShot per shot up to spreadMax) and the trigger (fireCooldown, burst). Used for the crosshair size,
 * the recoil kick and the instant local muzzle flash. The server stays the authority for the real projectiles.
 */
export function createWeaponClient(config) {
  const dt = 1 / config.tickRate;
  const jumpCfg = config.jump;
  const st = { spread: 0, fireCd: 0, burstLeft: 0, burstT: 0, team: -1 };

  function shot(wp) {
    if (wp.spreadPerShot > 0) st.spread = Math.min(wp.spreadMax > 0 ? wp.spreadMax : Infinity, st.spread + wp.spreadPerShot);
  }

  /**
   * One 30 Hz tick. cmd = the sent cmd ({move, fire, dash}); me = predicted local player
   * ({team, alive, jumpT, dashT}, after net.sendInput predicted this tick). Returns the number of shots fired now.
   */
  function tick(cmd, me, phase = 'play') {
    if (!me || phase !== 'play') return 0;
    if (me.team !== st.team) { st.team = me.team; st.spread = 0; }     // conversion: the sim resets spread
    st.fireCd = Math.max(0, st.fireCd - dt);
    const wp = weaponFor(me.team, config);
    if (me.alive === false) { st.burstLeft = 0; st.burstT = 0; return 0; }
    // section 1: spread from this tick's movement / dash / jump
    let moveLen = 0;
    if (cmd && cmd.move) moveLen = Math.min(1, Math.hypot(cmd.move[0], cmd.move[1], cmd.move[2]));
    let base = wp.spreadBase + wp.spreadMove * (me.dashT > 0 ? 1 : moveLen) + (me.jumpT > 0 ? wp.spreadAir : 0);
    if (wp.spreadMax > 0 && base > wp.spreadMax) base = wp.spreadMax;
    st.spread = st.spread <= base ? base : Math.max(base, st.spread - wp.spreadRecover * dt);
    // section 3: firing
    const canShoot = !(me.jumpT > 0 && jumpCfg && !jumpCfg.canShootInAir);   // same rule as sim.step
    let shots = 0;
    if (st.burstLeft > 0) {
      st.burstT -= dt;
      while (st.burstLeft > 0 && st.burstT <= 1e-9) {
        if (canShoot) { shot(wp); shots++; }
        st.burstLeft--; st.burstT += wp.burstGap;
      }
      return shots;
    }
    if (!cmd || !cmd.fire || st.fireCd > 0 || !canShoot) return 0;
    st.fireCd = Math.max(wp.fireCooldown, (wp.burst - 1) * wp.burstGap + dt);
    shot(wp); shots++;
    st.burstLeft = wp.burst - 1; st.burstT = wp.burstGap;
    while (st.burstLeft > 0 && st.burstT <= 1e-9) { shot(wp); shots++; st.burstLeft--; st.burstT += wp.burstGap; }
    return shots;
  }

  return {
    tick,
    get spread() { return st.spread; },
    get fireCd() { return st.fireCd; },
    weapon(team) { return weaponFor(team, config); },
    reset() { st.spread = 0; st.fireCd = 0; st.burstLeft = 0; st.burstT = 0; st.team = -1; },
  };
}
