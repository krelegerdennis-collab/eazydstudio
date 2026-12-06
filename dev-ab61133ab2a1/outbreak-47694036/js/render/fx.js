// Outbreak render: pooled particle effects (clone split pop, rescue burst, heal sparkles, muzzle flashes, shock rings).
// Written by Claude (AI), 5 Dec 2026. Three InstancedMeshes = 3 draw calls; no allocations after creation.
//
//   const fx = createFx(config);  scene.add(fx.group);
//   fx.split(x,y,z, nx,ny,nz, color)    // cell-division pop at a cocoon (world point + unit up)
//   fx.rescue(x,y,z, nx,ny,nz, color)   // cocoon bursts + heal sparkles
//   fx.muzzle(x,y,z, dx,dy,dz, color)   // short flash + 3 sparks along the shot direction
//   fx.impact(x,y,z, nx,ny,nz, kind, color) // v4 bullet impact: 0 ground dust (color = ground), 1 object chips+sparks, 2 body sparks (team color)
//   fx.shock(x,y,z, nx,ny,nz, color, radius) // v4 small shock ring (splash)
//   fx.spores(x,y,z, nx,ny,nz, color, radius) // v5 Spore Lobber splash: drifting green spore cloud + ring
//   fx.muzzle(x,y,z, dx,dy,dz, color, size?, sparks?) // v5: flash size and spark count per weapon
//   fx.dust(x,y,z, nx,ny,nz, big)        // levendiger (6 Dec): footstep puff (big = landing ring of puffs)
//   fx.down(x,y,z, nx,ny,nz, color)      // levendiger: plop when a player goes down into a cocoon (killer's colour)
//   fx.update(dt)                       // once per frame
import * as THREE from 'three';

export const FX = {
  solidMax: 384,      // chunky toon bits (cocoon shell, impact chips)
  glowMax: 768,       // additive bits (pop, sparkles, sparks, muzzle flash, impacts, spore clouds); v5: ~2x projectiles
  ringMax: 16,        // additive shock rings
  gravity: 9,         // u/s^2 towards the planet centre for falling bits
};

const WHITE = new THREE.Color(1, 1, 1);
const HEAL = new THREE.Color('#b8ffcf');
const DUST = new THREE.Color('#e9e2d2');

export function createFx(config) {
  const R = config.planet.radius;
  const group = new THREE.Group(); group.name = 'fx';
  let detail = 1;   // blok C: particle count factor (quality Auto/Low); flashes and rings always stay
  const cnt = (n) => (detail >= 1 ? n : Math.max(1, Math.round(n * detail)));

  function pool(geo, mat, max, order) {
    const m = new THREE.InstancedMesh(geo, mat, max);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.setColorAt(0, WHITE); m.instanceColor.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false; m.count = 0; m.renderOrder = order;
    group.add(m);
    const P = {
      mesh: m, max, n: 0, head: 0,
      pos: new Float32Array(max * 3), vel: new Float32Array(max * 3), up: new Float32Array(max * 3),
      life: new Float32Array(max), dur: new Float32Array(max), size: new Float32Array(max),
      grav: new Float32Array(max), drag: new Float32Array(max), stretch: new Float32Array(max),
      col: new Float32Array(max * 3), kind: new Uint8Array(max), alive: 0,
    };
    return P;
  }
  const solidMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending,
    depthWrite: false, toneMapped: false, fog: false });
  const ringMat = glowMat.clone(); ringMat.side = THREE.DoubleSide;
  const bitGeo = new THREE.IcosahedronGeometry(1, 0);
  const ringGeo = new THREE.RingGeometry(0.78, 1, 32); ringGeo.rotateX(-Math.PI / 2);
  const solid = pool(bitGeo, solidMat, FX.solidMax, 2);
  const glow = pool(bitGeo, glowMat, FX.glowMax, 4);
  const rings = pool(ringGeo, ringMat, FX.ringMax, 3);
  const all = [solid, glow, rings];

  // scratch
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3();
  const Y = new THREE.Vector3(0, 1, 0), c = new THREE.Color(), tx = new THREE.Vector3(), ty = new THREE.Vector3(), n3 = new THREE.Vector3();
  let seed = 1;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

  /** Tangent basis (tx, ty) around unit n. */
  function basis(nx, ny, nz) {
    n3.set(nx, ny, nz);
    tx.set(ny, -nx, 0); if (tx.lengthSq() < 1e-6) tx.set(0, nz, -ny); tx.normalize();
    ty.copy(n3).cross(tx);
  }

  function emit(P, x, y, z, vx, vy, vz, nx, ny, nz, life, size, col, grav, drag, kind = 0, stretch = 0) {
    const i = P.head; P.head = (P.head + 1) % P.max;
    if (P.life[i] <= 0) P.alive++;
    const o = i * 3;
    P.pos[o] = x; P.pos[o + 1] = y; P.pos[o + 2] = z;
    P.vel[o] = vx; P.vel[o + 1] = vy; P.vel[o + 2] = vz;
    P.up[o] = nx; P.up[o + 1] = ny; P.up[o + 2] = nz;
    P.life[i] = P.dur[i] = life; P.size[i] = size; P.grav[i] = grav; P.drag[i] = drag; P.kind[i] = kind; P.stretch[i] = stretch;
    P.col[o] = col.r; P.col[o + 1] = col.g; P.col[o + 2] = col.b;
  }

  /** Burst of n bits in a hemisphere around the up axis. */
  function burst(P, n, x, y, z, nx, ny, nz, col, speed, upSpeed, life, size, grav, drag, spread = 0.25, kind = 0) {
    basis(nx, ny, nz);
    n = cnt(n);
    for (let k = 0; k < n; k++) {
      const a = rnd() * Math.PI * 2, out = speed * (0.45 + rnd() * 0.75), upv = upSpeed * (0.4 + rnd() * 0.9);
      const ex = tx.x * Math.cos(a) + ty.x * Math.sin(a), ey = tx.y * Math.cos(a) + ty.y * Math.sin(a), ez = tx.z * Math.cos(a) + ty.z * Math.sin(a);
      const r0 = spread * rnd();
      emit(P, x + ex * r0, y + ey * r0, z + ez * r0, ex * out + nx * upv, ey * out + ny * upv, ez * out + nz * upv, nx, ny, nz,
        life * (0.7 + rnd() * 0.6), size * (0.6 + rnd() * 0.8), col, grav, drag, kind);
    }
  }

  function ring(x, y, z, nx, ny, nz, col, radius, life) {
    emit(rings, x, y, z, 0, 0, 0, nx, ny, nz, life, radius, col, 0, 0, 2);
  }

  const cA = new THREE.Color(), cB = new THREE.Color();
  /** Clone split: bright pop + chunky shell bits + shock ring, in the new team colour. (x,y,z) = cocoon centre. */
  function split(x, y, z, nx, ny, nz, color) {
    cA.copy(color).multiplyScalar(0.8);
    cB.copy(color).lerp(WHITE, 0.45).multiplyScalar(0.55);
    burst(glow, 26, x, y, z, nx, ny, nz, cA, 5.5, 3.5, 0.5, 0.13, 5, 2.2, 0.3);
    burst(glow, 8, x, y, z, nx, ny, nz, cB, 2.5, 6, 0.7, 0.1, 2, 1.5, 0.2);
    burst(solid, 18, x, y, z, nx, ny, nz, color, 4, 5, 0.8, 0.12, FX.gravity, 0.6, 0.35);
    emit(glow, x, y, z, 0, 0, 0, nx, ny, nz, 0.16, 0.9, cB, 0, 0, 1);        // core flash (kind 1: grows)
    const g = R + 0.08, l = Math.hypot(x, y, z);
    ring(x / l * g, y / l * g, z / l * g, nx, ny, nz, color, 2.2, 0.45);
  }

  /** Rescue: the cocoon bursts in the (old = own) team colour, then soft heal sparkles rise for ~1 s. */
  function rescue(x, y, z, nx, ny, nz, color) {
    cA.copy(color).lerp(WHITE, 0.3);
    burst(solid, 18, x, y, z, nx, ny, nz, color, 4.5, 4, 0.7, 0.13, FX.gravity, 0.6, 0.35);
    burst(glow, 18, x, y, z, nx, ny, nz, cA, 4, 2.5, 0.4, 0.13, 3, 2.5, 0.3);
    basis(nx, ny, nz);
    for (let k = 0, n = cnt(16); k < n; k++) {   // sparkles: start around the body, drift up slowly (kind 3 twinkles)
      const a = rnd() * Math.PI * 2, r0 = 0.25 + rnd() * 0.45, h0 = -0.4 + rnd() * 0.9;
      const ex = tx.x * Math.cos(a) + ty.x * Math.sin(a), ey = tx.y * Math.cos(a) + ty.y * Math.sin(a), ez = tx.z * Math.cos(a) + ty.z * Math.sin(a);
      emit(glow, x + ex * r0 + nx * h0, y + ey * r0 + ny * h0, z + ez * r0 + nz * h0, nx * 1.1 + ex * 0.2, ny * 1.1 + ey * 0.2, nz * 1.1 + ez * 0.2,
        nx, ny, nz, 0.6 + rnd() * 0.6, 0.07 + rnd() * 0.05, k & 1 ? HEAL : cA, 0, 0.5, 3);
    }
    const g = R + 0.08, l = Math.hypot(x, y, z);
    ring(x / l * g, y / l * g, z / l * g, nx, ny, nz, HEAL, 1.6, 0.4);
  }

  /** Muzzle flash at (x,y,z) shooting along unit (dx,dy,dz); size scales the flash, sparks = number of sparks. */
  function muzzle(x, y, z, dx, dy, dz, color, size = 1, sparks = 3) {
    cA.copy(color).lerp(WHITE, 0.55);
    emit(glow, x, y, z, dx * 2, dy * 2, dz * 2, dx, dy, dz, 0.07, 0.22 * size, cA, 0, 0, 4, 2.2);   // kind 4: stretched along dir
    for (let k = 0, n = sparks > 0 ? cnt(sparks) : 0; k < n; k++) {
      const sx = (rnd() - 0.5) * 3, sy = (rnd() - 0.5) * 3, sz = (rnd() - 0.5) * 3;
      emit(glow, x, y, z, dx * 9 + sx, dy * 9 + sy, dz * 9 + sz, dx, dy, dz, 0.1 + rnd() * 0.06, 0.045, cA, 0, 4, 0);
    }
  }

  const SPARK = new THREE.Color('#ffe2a8'), CHIP = new THREE.Color('#a99d8e');
  /**
   * v4 bullet impact at world point (x,y,z) with surface normal n. kind 0 = ground (dust in `color`),
   * 1 = object (chips + warm sparks), 2 = body/cocoon (sparks in `color`). ~10 pooled particles, no allocation.
   */
  function impact(x, y, z, nx, ny, nz, kind, color) {
    if (kind === 0) {
      cA.copy(color).lerp(WHITE, 0.25);
      burst(solid, 8, x, y, z, nx, ny, nz, color, 2.0, 2.8, 0.5, 0.06, FX.gravity, 1.2, 0.1);
      burst(glow, 4, x, y, z, nx, ny, nz, cA.multiplyScalar(0.35), 0.9, 1.3, 0.4, 0.2, 0, 3, 0.08);   // soft dust puff
      emit(glow, x, y, z, 0, 0, 0, nx, ny, nz, 0.11, 0.32, cB.copy(SPARK).multiplyScalar(0.7), 0, 0, 1);
    } else if (kind === 1) {
      burst(solid, 6, x, y, z, nx, ny, nz, CHIP, 2.6, 2.8, 0.55, 0.055, FX.gravity, 1, 0.06);
      burst(glow, 9, x, y, z, nx, ny, nz, SPARK, 6, 3, 0.22, 0.04, 6, 2, 0.05);
      emit(glow, x, y, z, 0, 0, 0, nx, ny, nz, 0.1, 0.36, cB.copy(SPARK).multiplyScalar(0.8), 0, 0, 1);
    } else {
      cA.copy(color).lerp(WHITE, 0.5);
      burst(glow, 12, x, y, z, nx, ny, nz, cA, 5, 2, 0.25, 0.05, 3, 2.5, 0.06);
      emit(glow, x, y, z, 0, 0, 0, nx, ny, nz, 0.1, 0.45, cA, 0, 0, 1);
    }
  }
  /** v4 small shock ring on the ground under (x,y,z) (splash). */
  function shock(x, y, z, nx, ny, nz, color, radius = 1.5) {
    const l = Math.hypot(x, y, z), g = Math.max(R + 0.08, l);
    ring(x / l * g, y / l * g, z / l * g, nx, ny, nz, color, radius, 0.3);
    cA.copy(color).lerp(WHITE, 0.4);
    emit(glow, x, y, z, 0, 0, 0, nx, ny, nz, 0.14, radius * 0.45, cA, 0, 0, 1);
  }

  const SPORE = new THREE.Color('#b8ff6a');
  /** v5 Spore Lobber splash: a soft green cloud of slowly rising, twinkling spores filling ~radius, plus a ring. */
  function spores(x, y, z, nx, ny, nz, color, radius = 2.5) {
    basis(nx, ny, nz);
    cA.copy(color).lerp(SPORE, 0.6);
    cB.copy(SPORE).lerp(WHITE, 0.3);
    for (let k = 0, n = cnt(18); k < n; k++) {
      const a = rnd() * Math.PI * 2, r0 = radius * Math.sqrt(rnd()) * 0.85, h0 = 0.1 + rnd() * 0.9;
      const ex = tx.x * Math.cos(a) + ty.x * Math.sin(a), ey = tx.y * Math.cos(a) + ty.y * Math.sin(a), ez = tx.z * Math.cos(a) + ty.z * Math.sin(a);
      const up = 0.25 + rnd() * 0.5, out = 0.3 + rnd() * 0.5;
      emit(glow, x + ex * r0 + nx * h0, y + ey * r0 + ny * h0, z + ez * r0 + nz * h0,
        ex * out + nx * up, ey * out + ny * up, ez * out + nz * up, nx, ny, nz,
        0.7 + rnd() * 0.6, 0.18 + rnd() * 0.22, k % 3 ? cA : cB, 0, 1.2, k % 3 ? 0 : 3);   // puffs fade, every 3rd twinkles
    }
    emit(glow, x, y, z, 0, 0, 0, nx, ny, nz, 0.22, radius * 0.55, cB, 0, 0, 1);            // core pop
    const l = Math.hypot(x, y, z), g = Math.max(R + 0.08, l);
    ring(x / l * g, y / l * g, z / l * g, nx, ny, nz, cA, radius, 0.45);
  }

  /** Footstep puff at a foot point (x,y,z on the ground, n = up); big = landing: a ring of puffs + a faint ring. */
  function dust(x, y, z, nx, ny, nz, big = false) {
    if (big) {
      burst(solid, 10, x, y, z, nx, ny, nz, DUST, 2.6, 0.9, 0.42, 0.09, 1.5, 3.5, 0.35);
      const l = Math.hypot(x, y, z), g = R + 0.06;
      ring(x / l * g, y / l * g, z / l * g, nx, ny, nz, cA.copy(DUST).multiplyScalar(0.35), 1.3, 0.3);
    } else burst(solid, 3, x, y, z, nx, ny, nz, DUST, 0.9, 0.7, 0.32, 0.065, 1.2, 4, 0.12);
  }
  /** A player goes down: cocoon plop in the killer's colour (bits + flash + ring). (x,y,z) = body centre. */
  function down(x, y, z, nx, ny, nz, color) {
    cA.copy(color).lerp(WHITE, 0.35);
    burst(glow, 16, x, y, z, nx, ny, nz, cA, 4.5, 3, 0.4, 0.1, 4, 2.5, 0.3);
    burst(solid, 10, x, y, z, nx, ny, nz, color, 3.2, 4, 0.6, 0.1, FX.gravity, 0.8, 0.3);
    emit(glow, x, y, z, 0, 0, 0, nx, ny, nz, 0.14, 0.8, cA, 0, 0, 1);
    const l = Math.hypot(x, y, z), g = R + 0.08;
    ring(x / l * g, y / l * g, z / l * g, nx, ny, nz, color, 1.8, 0.35);
  }

  function step(P, dt) {
    if (!P.alive) { P.mesh.count = 0; return; }
    const arr = P.mesh.instanceMatrix.array, carr = P.mesh.instanceColor.array;
    let out = 0, alive = 0;
    for (let i = 0; i < P.max; i++) {
      if (P.life[i] <= 0) continue;
      P.life[i] -= dt;
      if (P.life[i] <= 0) continue;
      alive++;
      const o = i * 3;
      let x = P.pos[o], y = P.pos[o + 1], z = P.pos[o + 2];
      const g = P.grav[i], dr = Math.exp(-P.drag[i] * dt);
      if (g) {
        const l = Math.hypot(x, y, z);
        P.vel[o] -= x / l * g * dt; P.vel[o + 1] -= y / l * g * dt; P.vel[o + 2] -= z / l * g * dt;
      }
      P.vel[o] *= dr; P.vel[o + 1] *= dr; P.vel[o + 2] *= dr;
      x += P.vel[o] * dt; y += P.vel[o + 1] * dt; z += P.vel[o + 2] * dt;
      if (g) {                                   // land on the ground and slide to a stop
        const l2 = Math.hypot(x, y, z), floor = R + P.size[i] * 0.6;
        if (l2 < floor) { const k = floor / l2; x *= k; y *= k; z *= k; P.vel[o] *= 0.5; P.vel[o + 1] *= 0.5; P.vel[o + 2] *= 0.5; }
      }
      P.pos[o] = x; P.pos[o + 1] = y; P.pos[o + 2] = z;
      const t = 1 - P.life[i] / P.dur[i];        // 0 -> 1 over the life
      const kind = P.kind[i];
      let sc = P.size[i], fade = 1;
      if (kind === 1) { sc *= 0.4 + 0.6 * t; fade = 1 - t; }                       // core flash: grow + fade
      else if (kind === 2) { sc *= 0.35 + 0.65 * (1 - (1 - t) * (1 - t)); fade = 1 - t; }   // ring: ease out
      else if (kind === 3) { sc *= Math.min(1, t * 5) * (1 - t); fade = 0.6 + 0.4 * Math.sin(t * 40 + i); }  // sparkle
      else if (kind === 4) { sc *= 1 - t * 0.5; fade = 1 - t; }
      else sc *= P.mesh.material.blending === THREE.AdditiveBlending ? 1 - t : Math.min(1, (1 - t) * 3);
      if (kind === 2 || kind === 4) {
        // oriented: ring lies in the tangent plane (local Y = up); muzzle flash stretched along local Y = dir
        v.set(P.up[o], P.up[o + 1], P.up[o + 2]);
        q.setFromUnitVectors(Y, v);
        if (kind === 2) s.set(sc, 1, sc); else s.set(sc, sc * P.stretch[i], sc);
      } else { q.identity(); s.set(sc, sc, sc); }
      m4.compose(v.set(x, y, z), q, s);
      m4.toArray(arr, out * 16);
      const f = P.mesh.material.blending === THREE.AdditiveBlending ? fade : 1;
      carr[out * 3] = P.col[o] * f; carr[out * 3 + 1] = P.col[o + 1] * f; carr[out * 3 + 2] = P.col[o + 2] * f;
      out++;
    }
    P.alive = alive;
    P.mesh.count = out;
    P.mesh.instanceMatrix.needsUpdate = true;
    P.mesh.instanceColor.needsUpdate = true;
  }

  return {
    group, split, rescue, muzzle, impact, shock, spores, dust, down,
    update(dt) { for (let i = 0; i < all.length; i++) step(all[i], dt); },
    clear() { for (const P of all) { P.life.fill(0); P.alive = 0; P.mesh.count = 0; } },
    get alive() { return solid.alive + glow.alive + rings.alive; },
    setDetail(k) { detail = Math.max(0.25, Math.min(1, +k || 1)); },
    get detail() { return detail; },
  };
}
