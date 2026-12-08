// Outbreak space chaos in the backdrop: comets, shooting stars, far explosions and a small space battle near the gas giant.
// Written by Claude (AI), 8 Dec 2026. Dennis: "meer chaos in de ruimte op de achtergrond" -> go. Visual only (no sim / net).
//
//   const space = createSpaceFx(parent, { battleAt })   // battleAt: world position of the gas giant (the fight is in front of it)
//   space.update(dt, t, camera, up)                     // up = camera's planet up (spawns land in the visible sky)
//   space.setDetail(d)                                  // quality step 0.4..1: 1 = all, 0.75 = no battle + fewer events, <= 0.5 = off
//   space.setMatchTime(t, len)                          // match clock (s): the last 30 s = finale meteor shower
//   space.whale()                                       // send the space whale now (debug / screenshots)
//
// One instanced mesh of camera-facing quads (one draw call, additive, depth-tested so the planet hides it).
// Kept dim and small on purpose: it must never outshine the crosshair, the enemies or the shots.
import * as THREE from 'three';

export const SPACE = {
  dist: 560,                       // u from the planet centre (inside the sky dome, behind the stars' near edge)
  comets: 3, cometSpeed: 0.006,    // rad/s along their great circle
  shootEvery: [2.5, 6],            // s between shooting stars
  boomEvery: [3.5, 8],             // s between far explosions
  battle: true, ships: 6,          // ships per side
  laserEvery: [0.12, 0.35],        // s between laser bolts
  bright: 1,                       // overall brightness (0..1.5)
  // 8 Dec gimmicks (Dennis: "go" on space whale + finale)
  whaleFirst: [20, 40], whaleEvery: [70, 120], whaleTime: 34, whaleLen: 230, whaleSpeed: 0.02,   // s / u / rad/s
  finale: 30, meteorEvery: [0.22, 0.55],   // s before the end: fireballs streak down and hit the horizon
};

const MAX = 48;
const T_COMET = 0, T_STREAK = 1, T_BOOM = 2, T_SHIP = 3, T_WHALE = 4;

const VERT = /* glsl */`
attribute vec3 aPos; attribute vec3 aAxis; attribute vec3 aCol; attribute vec4 aP;   // aP: type, width, age 0..1, intensity
varying vec2 vUv; varying vec3 vCol; varying vec4 vP;
void main() {
  vUv = position.xy; vCol = aCol; vP = aP;
  vec3 toCam = normalize(cameraPosition - aPos);
  vec3 ax = aAxis; float len = length(ax);
  vec3 a = len > 1e-4 ? ax / len : normalize(cross(toCam, vec3(0.31, 0.83, 0.47)));
  vec3 side = normalize(cross(a, toCam));
  float hw = aP.y, hl = len > 1e-4 ? len : aP.y;
  if (len <= 1e-4) a = normalize(cross(side, toCam));        // round sprites: a square facing the camera
  vec3 w = aPos + a * position.x * hl + side * position.y * hw;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

const FRAG = /* glsl */`
uniform float uBright, uT;
varying vec2 vUv; varying vec3 vCol; varying vec4 vP;
void main() {
  float type = vP.x, age = vP.z, k = vP.w;
  vec2 q = vUv; vec3 c = vec3(0.0);
  if (type < 0.5) {                       // comet: head at x = 0.8, tail to x = -1 (blue ion tail + warm dust tail)
    float hx = q.x - 0.8;
    float head = exp(-(hx * hx * 60.0 + q.y * q.y * 30.0));
    float tl = clamp((0.8 - q.x) / 1.8, 0.0, 1.0);
    float wid = 0.12 + tl * 0.6;
    float tail = exp(-q.y * q.y / (wid * wid) * 2.0) * (1.0 - tl) * step(q.x, 0.8);
    float dust = exp(-pow(q.y + tl * tl * 0.35, 2.0) / (wid * wid) * 3.0) * (1.0 - tl) * step(q.x, 0.8);
    c = vec3(1.0, 0.95, 0.85) * head * 1.6 + vCol * tail * 0.45 + vec3(1.0, 0.7, 0.45) * dust * 0.25;
  } else if (type < 1.5) {                // streak (shooting star / laser bolt): bright head, thin tapering tail
    float t = (q.x + 1.0) * 0.5;          // 0 tail .. 1 head
    float core = exp(-q.y * q.y * 18.0) * t * t;
    c = vCol * core * 1.4 + vec3(1.0) * exp(-q.y * q.y * 80.0) * pow(t, 6.0) * 0.8;
  } else if (type < 2.5) {                // explosion: flash, expanding shock ring, lumpy afterglow
    float r = length(q), an = atan(q.y, q.x);
    float flash = exp(-r * r * 30.0) * pow(1.0 - age, 6.0) * 3.0;
    float rr = 0.15 + age * 0.75;
    float ring = exp(-pow((r - rr) * 14.0, 2.0)) * (1.0 - age) * (0.75 + 0.25 * sin(an * 7.0 + age * 4.0));
    float lump = 0.6 + 0.4 * sin(an * 5.0 + 1.3) * sin(an * 3.0 - 0.7);
    float glow = exp(-r * r / (0.05 + age * 0.25)) * lump * (1.0 - age) * (1.0 - age);
    // debris: thin rays flying out behind the shock front
    float rays = pow(max(0.0, sin(an * 9.0 + 2.0) * sin(an * 5.0 - 1.0)), 6.0) * smoothstep(rr + 0.05, rr * 0.4, r) * smoothstep(0.0, 0.1, r) * (1.0 - age);
    c = vec3(1.0, 0.9, 0.7) * flash + vCol * ring * 0.9 + mix(vCol, vec3(0.6, 0.2, 0.8), age) * glow * 0.8 + mix(vec3(1.0, 0.8, 0.5), vCol, age) * rays * 0.7;
  } else if (type < 3.5) {                // ship: tiny glowing dot
    float r = length(q);
    c = vCol * exp(-r * r * 9.0) * 1.2;
  } else {                                // space whale (x: -1 tail .. 1 head, y: belly/back), ghostly and glowing
    float x = q.x, sw = uT * 1.4;
    float y = q.y - sin(sw - x * 2.2) * 0.07 * (1.0 - x) * 0.6;           // the body undulates, most at the tail
    float bx = (x - 0.12) / 0.86;
    float rb = 0.5 * pow(max(0.0, 1.0 - bx * bx), 0.6) * (1.0 + 0.12 * smoothstep(0.3, 0.9, x));   // body: round head, thin stalk
    float stalk = 0.09 * smoothstep(-0.95, -0.6, x);
    float r = max(rb, stalk);
    float fy = y - sin(sw) * 0.2 * smoothstep(-0.75, -1.0, x);              // flukes flap up and down
    float fx = clamp((-0.74 - x) / 0.24, 0.0, 1.0);   // 0 at the root of the tail .. 1 at the tip
    float fl = step(x, -0.74) * step(-1.0, x) * smoothstep(0.12, 0.0, abs(abs(fy) - fx * 0.42) - 0.06 * (1.0 - fx));
    float fin = smoothstep(0.08, 0.0, abs(x - 0.3 + y * 0.7)) * step(y, -0.2) * step(-0.62, y);   // pectoral fin
    float d = abs(y) - r;
    float body = smoothstep(0.03, -0.03, d);
    float rim = exp(-d * d * 900.0) * step(-0.01, x + 0.9);
    float shape = max(body, max(fl, fin * 0.8));
    // glowing spots along the back, a belly line, one eye
    vec2 g = vec2(x * 9.0, y * 9.0); vec2 gi = floor(g);
    float spot = step(0.55, fract(sin(dot(gi, vec2(12.9898, 78.233))) * 43758.5453)) * (1.0 - smoothstep(0.15, 0.32, length(fract(g) - 0.5)));
    float belly = exp(-pow((y + r * 0.55) * 30.0, 2.0)) * body;
    float eye = exp(-(pow((x - 0.78) * 30.0, 2.0) + pow((y - 0.07) * 30.0, 2.0)));
    vec3 deep = vec3(0.12, 0.1, 0.35), glo = vCol;
    c = deep * shape * 0.9 + glo * rim * 1.1 + glo * spot * body * (0.6 + 0.4 * sin(uT * 2.0 + gi.x)) * 0.9
      + vec3(0.6, 1.0, 1.0) * belly * 0.35 + vec3(1.0) * eye * 1.2 + glo * fl * 0.35;
  }
  gl_FragColor = vec4(c * k * uBright, 1.0);
}`;

const rnd = (a, b) => a + Math.random() * (b - a);
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _u = new THREE.Vector3(), _tg = new THREE.Vector3();
function anyPerp(a, out) { out.set(Math.abs(a.x) < 0.9 ? 1 : 0, Math.abs(a.x) < 0.9 ? 0 : 1, 0); return out.cross(a).normalize(); }
/** Random direction in the visible sky around up: elevation between e0 and e1 (rad). */
function skyDir(up, e0, e1, out) {
  const t1 = anyPerp(up, _u), t2 = _w.crossVectors(up, t1);
  const az = Math.random() * Math.PI * 2, el = rnd(e0, e1);
  return out.copy(up).multiplyScalar(Math.sin(el))
    .addScaledVector(t1, Math.cos(el) * Math.cos(az)).addScaledVector(t2, Math.cos(el) * Math.sin(az)).normalize();
}

export function createSpaceFx(parent, { battleAt = null } = {}) {
  const quad = new THREE.PlaneGeometry(2, 2);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index; geo.setAttribute('position', quad.attributes.position);
  const A = {
    aPos: new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3),
    aAxis: new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3),
    aCol: new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3),
    aP: new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4),
  };
  for (const k in A) { A[k].setUsage(THREE.DynamicDrawUsage); geo.setAttribute(k, A[k]); }
  geo.instanceCount = 0;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uBright: { value: SPACE.bright }, uT: { value: 0 } }, vertexShader: VERT, fragmentShader: FRAG,
    transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false; mesh.renderOrder = -7.5; mesh.name = 'spacefx';
  parent.add(mesh);

  let detail = 1, n = 0;
  const D = SPACE.dist;
  function put(pos, axis, col, type, width, age, k) {
    if (n >= MAX) return;
    A.aPos.setXYZ(n, pos.x, pos.y, pos.z);
    if (axis) A.aAxis.setXYZ(n, axis.x, axis.y, axis.z); else A.aAxis.setXYZ(n, 0, 0, 0);
    A.aCol.setXYZ(n, col.r, col.g, col.b);
    A.aP.setXYZW(n, type, width, age, k);
    n++;
  }

  // comets: world-fixed great circles (they turn with the planet like the stars)
  const comets = [];
  const COMET_COL = ['#7fd4ff', '#b3a2ff', '#8affd8'];
  for (let i = 0; i < SPACE.comets; i++) {
    const nrm = new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize();
    const a = anyPerp(nrm, new THREE.Vector3()), b = new THREE.Vector3().crossVectors(nrm, a);
    comets.push({ a, b, ph: Math.random() * Math.PI * 2, sp: SPACE.cometSpeed * rnd(0.7, 1.3) * (i % 2 ? -1 : 1), col: new THREE.Color(COMET_COL[i % 3]), len: rnd(70, 105) });
  }
  // short-lived events (shooting stars, explosions, laser bolts)
  const events = [];
  let nextShoot = rnd(1, 3), nextBoom = rnd(1.5, 4), nextLaser = 0;
  const BOOM_COL = ['#ff8a3a', '#ff5a7a', '#9a7aff', '#5ad0ff'];

  // battle: two fleets circling a point in front of the gas giant, firing bolts at each other
  const bc = battleAt ? battleAt.clone().normalize().multiplyScalar(D * 0.92) : new THREE.Vector3(-0.55, 0.38, -0.6).normalize().multiplyScalar(D);
  const bx = anyPerp(bc.clone().normalize(), new THREE.Vector3()), by = new THREE.Vector3().crossVectors(bc.clone().normalize(), bx);
  const FLEET = [new THREE.Color('#ff6a4a'), new THREE.Color('#5ae0ff')];
  const ships = [];
  for (let s = 0; s < 2; s++) for (let i = 0; i < SPACE.ships; i++) {
    ships.push({ side: s, ph: Math.random() * 6.283, r: rnd(10, 26), sp: rnd(0.2, 0.5) * (s ? -1 : 1), off: rnd(-12, 12), dead: 0, p: new THREE.Vector3() });
  }

  // 8 Dec: the space whale swims along a great circle through the visible sky now and then
  const whale = { on: false, t: 0, next: rnd(SPACE.whaleFirst[0], SPACE.whaleFirst[1]), a: new THREE.Vector3(), b: new THREE.Vector3(), col: new THREE.Color('#7af0ff') };
  const WHALE_COL = ['#7af0ff', '#c08aff', '#8affc8'];
  function startWhale(up) {
    const p = skyDir(up, 0.45, 0.9, new THREE.Vector3());
    const dir = anyPerp(p, new THREE.Vector3()).applyAxisAngle(p, Math.random() * 6.283);
    // start behind, so the middle of the crossing is the chosen point
    const back = -SPACE.whaleSpeed * SPACE.whaleTime * 0.5;
    whale.a.copy(p).multiplyScalar(Math.cos(back)).addScaledVector(dir, Math.sin(back));
    whale.b.copy(dir).multiplyScalar(Math.cos(back)).addScaledVector(p, -Math.sin(back));
    whale.col.set(WHALE_COL[(Math.random() * 3) | 0]);
    whale.on = true; whale.t = 0;
  }
  let finaleK = 0, nextMeteor = 0, wantWhale = false;

  function update(dt, t, camera, up) {
    n = 0;
    mat.uniforms.uT.value = t % 1000;
    if (detail <= 0.5) { geo.instanceCount = 0; mesh.visible = false; return; }
    mesh.visible = true;
    const full = detail > 0.9;
    // comets
    const nc = full ? comets.length : Math.min(2, comets.length);
    for (let i = 0; i < nc; i++) {
      const c = comets[i], ang = c.ph + t * c.sp;
      _v.copy(c.a).multiplyScalar(Math.cos(ang)).addScaledVector(c.b, Math.sin(ang)).multiplyScalar(D);
      // direction of motion = tangent; tail points back along the path
      const tg = _tg.copy(c.a).multiplyScalar(-Math.sin(ang)).addScaledVector(c.b, Math.cos(ang)).multiplyScalar(Math.sign(c.sp) * c.len);
      _w.copy(_v).addScaledVector(tg, -0.8);   // centre of the quad sits behind the head (head at x = 0.8)
      put(_w, tg, c.col, T_COMET, c.len * 0.22, 0, 1);
    }
    // space whale
    if (wantWhale || (!whale.on && (whale.next -= dt) <= 0)) { wantWhale = false; startWhale(up); }
    if (whale.on) {
      whale.t += dt;
      const ang = whale.t * SPACE.whaleSpeed;
      _v.copy(whale.a).multiplyScalar(Math.cos(ang)).addScaledVector(whale.b, Math.sin(ang)).multiplyScalar(D * 0.85);
      _tg.copy(whale.b).multiplyScalar(Math.cos(ang)).addScaledVector(whale.a, -Math.sin(ang)).multiplyScalar(SPACE.whaleLen * 0.5);
      const fade = Math.min(1, whale.t / 4) * Math.min(1, (SPACE.whaleTime - whale.t) / 4);
      put(_v, _tg, whale.col, T_WHALE, SPACE.whaleLen * 0.5 * 0.62, 0, 0.85 * Math.max(0, fade));
      if (whale.t >= SPACE.whaleTime) { whale.on = false; whale.next = rnd(SPACE.whaleEvery[0], SPACE.whaleEvery[1]); }
    }
    // 8 Dec finale: fireballs streak down to the horizon and flash where they hit
    if (finaleK > 0 && (nextMeteor -= dt) <= 0) {
      nextMeteor = rnd(SPACE.meteorEvery[0], SPACE.meteorEvery[1]) / finaleK * (full ? 1 : 1.8);
      const p = skyDir(up, 0.3, 0.62, new THREE.Vector3()).multiplyScalar(D * 0.8);
      const tg = anyPerp(up, new THREE.Vector3()).applyAxisAngle(up, Math.random() * 6.283);
      const v = tg.multiplyScalar(0.55).addScaledVector(up, -0.85).normalize().multiplyScalar(rnd(220, 300));
      events.push({ type: T_STREAK, p, v, life: rnd(1.0, 1.4), age: 0, len: rnd(60, 90), w: 7, col: new THREE.Color(Math.random() < 0.7 ? '#ff6a1a' : '#ffb040'), k: 2.2, impact: true });
    }
    // spawn events in the visible sky
    const slow = full ? 1 : 1.6;
    if ((nextShoot -= dt) <= 0) {
      nextShoot = rnd(SPACE.shootEvery[0], SPACE.shootEvery[1]) * slow;
      const p = skyDir(up, 0.35, 1.2, new THREE.Vector3()).multiplyScalar(D * 0.8);
      const dir = anyPerp(p.clone().normalize(), new THREE.Vector3()).applyAxisAngle(p.clone().normalize(), Math.random() * 6.283);
      events.push({ type: T_STREAK, p, v: dir.multiplyScalar(rnd(160, 240)), life: rnd(0.5, 0.9), age: 0, len: rnd(18, 30), w: 0.9, col: new THREE.Color('#e8f0ff'), k: 0.9 });
    }
    if ((nextBoom -= dt) <= 0) {
      nextBoom = rnd(SPACE.boomEvery[0], SPACE.boomEvery[1]) * slow;
      const p = skyDir(up, 0.3, 1.1, new THREE.Vector3()).multiplyScalar(D);
      events.push({ type: T_BOOM, p, v: null, life: rnd(2.4, 3.4), age: 0, w: rnd(36, 58), col: new THREE.Color(BOOM_COL[(Math.random() * 4) | 0]), k: 0.8 });
    }
    // battle
    if (full && SPACE.battle) {
      for (const s of ships) {
        if (s.dead > 0) { s.dead -= dt; continue; }
        const a = s.ph + t * s.sp, side = s.side ? 1 : -1;
        s.p.copy(bc).addScaledVector(bx, side * 26 + Math.cos(a) * s.r).addScaledVector(by, s.off + Math.sin(a) * s.r * 0.6);
        put(s.p, null, FLEET[s.side], T_SHIP, 3.4, 0, 1);
      }
      if ((nextLaser -= dt) <= 0) {
        nextLaser = rnd(SPACE.laserEvery[0], SPACE.laserEvery[1]);
        const alive = ships.filter((s) => s.dead <= 0);
        const from = alive[(Math.random() * alive.length) | 0];
        const foes = from ? alive.filter((s) => s.side !== from.side) : [];
        if (foes.length) {
          const to = foes[(Math.random() * foes.length) | 0];
          const d = to.p.clone().sub(from.p), L = d.length();
          events.push({ type: T_STREAK, p: from.p.clone(), v: d.multiplyScalar(1 / 0.45), life: 0.45, age: 0, len: Math.min(16, L * 0.35), w: 1.6, col: FLEET[from.side], k: 1, hit: to });
        }
      }
    }
    // events: move, draw, expire
    for (let i = events.length - 1; i >= 0; i--) {
      const e = events[i];
      e.age += dt;
      if (e.age >= e.life) {
        if (e.impact) events.push({ type: T_BOOM, p: e.p.clone(), v: null, life: 1.6, age: 0, w: rnd(60, 95), col: new THREE.Color('#ff7a3a'), k: 1 });
        if (e.hit && Math.random() < 0.12 && e.hit.dead <= 0) {   // a bolt sometimes takes a ship out
          e.hit.dead = rnd(2, 4);
          events.push({ type: T_BOOM, p: e.hit.p.clone(), v: null, life: 1.6, age: 0, w: 11, col: new THREE.Color('#ffb070'), k: 1 });
        }
        events.splice(i, 1); continue;
      }
      const a = e.age / e.life;
      if (e.type === T_STREAK) {
        e.p.addScaledVector(e.v, dt);
        _v.copy(e.v).normalize().multiplyScalar(e.len);
        _w.copy(e.p).addScaledVector(_v, -1);
        const fade = Math.min(1, a * 6) * (1 - a * a);
        put(_w, _v, e.col, T_STREAK, e.w, a, e.k * fade);
      } else {
        put(e.p, null, e.col, T_BOOM, e.w, a, e.k);
      }
    }
    if (events.length > 44) events.splice(0, events.length - 44);
    geo.instanceCount = n;
    for (const k in A) A[k].needsUpdate = true;
  }

  return {
    mesh, update,
    setDetail(d) { detail = d; },
    /** Match clock (s since start) and length: the last SPACE.finale s ramp up the meteor shower. */
    setMatchTime(t, len) {
      finaleK = len > 0 && t < len + 1 ? Math.max(0, Math.min(1, (t - (len - SPACE.finale)) / 5)) : 0;
    },
    whale() { wantWhale = true; },
    get finale() { return finaleK; },
    get count() { return n; },
    get events() { return events; },   // debug / screenshots
    get comets() { return comets; },
  };
}
