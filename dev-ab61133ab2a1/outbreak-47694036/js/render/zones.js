// Outbreak render: dash-element fields (8 Dec, Dennis go; 9 Dec VFX upgrade "alles"). Written by Claude (AI).
// A field is a capsule from dash start (a) to dash end (b) on the ground, in the maker's race colour. Per field:
//   fill    terrain-following capsule (5 rings from the centre line to the rim) with an element shader:
//           0 Thallans moss that grows out from the dash line + veins | 1 Glacians ice facets + glints
//           2 Pyrrhi glowing cracks on charred ground                 | 3 Driftani sand spiral turning to the centre (pull)
//           4 Tinies honeycomb shimmer
//           shared: glowing rim, a bright sweep from start to end on spawn, a noisy dissolve with a hot edge at the end
//   curtain low wall on the rim, shape per element: mushroom caps / ice spikes / flame tongues / blowing sand / rising
//           pollen (hidden on low fx detail)
//   funnel  Driftani only: a small twisting dust devil in the middle
// Particles (fx.trail + spores/glints/embers/dust) still rise from the field. Pakket C: ring(p, team) puts a ring at the
// feet of a player standing in a field: own team colour = buff, red = debuff (view.js calls it per visible player).
// Driven only by 'zone' events (same in practice and online).
//
//   const zones = createZones(config, fx, scene, teamColors);
//   zones.add(ev)          // ev = {type:'zone', id, team, a, b}
//   zones.drop(id)         // maker changed race
//   zones.ring(p, team)    // per frame, per visible player (unit p): ring if p is in a field
//   zones.update(dt, far)  // far(x,y,z) -> true skips particles
//   zones.at(p)            // fields (list of {owner, team, a, b}) that contain unit point p
//   zones.setDetail(k)     // fx detail 0.25..1 (curtain + dust devil off below 0.6)
//   zones.clear()
import * as THREE from 'three';
import { groundAt } from '../terrain.js';
import { inZone } from '../sim.js';

const MAX = 24;                         // fields at once
const SEG = 14, SIDE = 8;               // outline points per half circle / per straight side
const NV = 2 * SEG + 2 * SIDE;          // outline points
const RINGS = [0, 0.3, 0.6, 0.85, 1];   // centre line -> rim
const CURTAIN_H = 1.0;                  // u
const LIFT = 0.1;                       // u above the ground
const DEBUFF = new THREE.Color('#ff3b3b'), WHITE = new THREE.Color(1, 1, 1);

const NOISE = /* glsl */`
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + 1.0), f.x), f.y); }
float fbm(vec2 p){ return vn(p) * 0.55 + vn(p * 2.03 + 7.1) * 0.3 + vn(p * 4.1 + 3.3) * 0.15; }
vec2 vor(vec2 p){ vec2 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(float(x), float(y));
    vec2 o = vec2(h21(i + g), h21(i + g + 19.3)); float d = length(g + o - f);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
  return vec2(d1, d2 - d1); }
`;
const COMMON_U = /* glsl */`
uniform vec3 uCol; uniform float uT, uLife, uEl, uTime;
`;

const FILL_VS = /* glsl */`
attribute vec4 aL; varying vec4 vL;
void main(){ vL = aL; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FILL_FS = /* glsl */`
${COMMON_U}
varying vec4 vL;
${NOISE}
vec4 hexc(vec2 uv){ vec2 r = vec2(1.0, 1.732), h = r * 0.5; vec2 a = mod(uv, r) - h, b = mod(uv - h, r) - h;
  vec2 gv = dot(a, a) < dot(b, b) ? a : b; return vec4(gv, uv - gv); }
float hexd(vec2 p){ p = abs(p); return max(dot(p, normalize(vec2(1.0, 1.732))), p.x); }
void main(){
  vec2 p = vL.xy; float edge = vL.z, s = vL.w, t = uT;
  float dis = clamp(1.0 - (uLife - t) / 0.7, 0.0, 1.0);            // dissolve over the last 0.7 s
  float n = fbm(p * 1.7 + 3.0);
  float cut = dis * 1.08;
  if (n < cut) discard;
  vec3 c = uCol, col; float a;
  if (uEl < 0.5) {                                                  // Thallans: moss grows out from the dash line
    float grow = clamp(t / 0.6, 0.0, 1.0), b = fbm(p * 2.2 + vec2(0.0, uTime * 0.05));
    float cover = smoothstep(1.0 - grow, 1.0 - grow + 0.2, edge + b * 0.45);
    vec2 vv = vor(p * 2.0 + (vec2(fbm(p * 1.6), fbm(p * 1.6 + 4.7)) - 0.5) * 1.6);   // warped: organic, not a grid
    float vein = smoothstep(0.05, 0.0, vv.y) * smoothstep(0.35, 0.6, fbm(p * 3.0 + 9.0));
    float clump = smoothstep(0.45, 0.75, fbm(p * 3.4 + 2.0));
    float spot = smoothstep(0.16, 0.06, vv.x) * step(0.55, fbm(p * 1.2 + 11.0)) * (0.6 + 0.4 * sin(uTime * 4.0 + b * 20.0));
    col = mix(vec3(0.03, 0.11, 0.04), c * 0.75, b * 0.45 + clump * 0.35) + vec3(0.6, 1.0, 0.3) * vein * 0.6 + vec3(0.9, 1.0, 0.55) * spot;
    a = (0.68 + 0.2 * clump + 0.25 * vein + 0.3 * spot) * cover;
  } else if (uEl < 1.5) {                                           // Glacians: ice facets + glints
    float e = smoothstep(0.07, 0.0, vor(p * 1.8).y);
    float gl = pow(h21(floor(p * 6.0) + floor(uTime * 3.0)), 40.0) * 1.6;
    col = mix(c * 0.75, vec3(0.85, 0.95, 1.0), 0.3 + 0.55 * e) + gl; a = 0.3 + 0.45 * e + gl * 0.5;
  } else if (uEl < 2.5) {                                           // Pyrrhi: glowing cracks on charred ground
    vec2 w = p * 1.1 + (vec2(fbm(p * 1.3), fbm(p * 1.3 + 5.2)) - 0.5) * 1.4;   // jagged cracks
    float vy = vor(w).y, cr = smoothstep(0.14, 0.0, vy), halo = smoothstep(0.5, 0.0, vy);
    float fl = 0.75 + 0.25 * sin(uTime * 11.0 + p.x * 3.0) * sin(uTime * 7.3 + p.y * 2.0);
    vec3 hot = mix(vec3(1.0, 0.3, 0.03), vec3(1.0, 0.9, 0.45), cr);
    col = mix(vec3(0.08, 0.03, 0.02) + vec3(0.5, 0.12, 0.02) * halo * fl, hot * fl * 1.8, cr);
    a = 0.62 + 0.38 * cr;
  } else if (uEl < 3.5) {                                           // Driftani: sand spiral turning to the centre
    float r = length(p), an = atan(p.y, p.x);
    float sp = sin(an * 3.0 + log(r + 0.3) * 6.0 + uTime * 6.0);
    float st = smoothstep(0.2, 1.0, sp) * (0.6 + 0.4 * fbm(p * 3.0 + uTime));
    col = mix(c * 0.55, c * 1.35 + vec3(0.2, 0.15, 0.05), st); a = 0.28 + 0.45 * st;
  } else {                                                          // Tinies: honeycomb shimmer
    vec4 hc = hexc(p * 1.7); float he = smoothstep(0.4, 0.5, hexd(hc.xy));
    float sh = 0.5 + 0.5 * sin(uTime * 3.0 + hc.z * 1.3 + hc.w * 0.7);
    col = mix(c * 0.7, vec3(1.0, 0.85, 0.35), he * 0.8) + vec3(1.0, 0.8, 0.3) * sh * 0.25 * (1.0 - he);
    a = 0.3 + 0.4 * he + 0.12 * sh;
  }
  float rim = smoothstep(0.25, 0.0, edge) * (0.8 + 0.2 * sin(uTime * 9.0 + s * 12.0));
  col += c * rim * 1.1 + rim * 0.25; a += rim * 0.55;
  float sw = t < 0.4 ? smoothstep(0.14, 0.0, abs(s - t / 0.3)) : 0.0;   // spawn sweep start -> end
  col += vec3(1.0) * sw; a += sw * 0.8;
  float de = dis > 0.0 ? smoothstep(cut + 0.08, cut, n) : 0.0;          // hot dissolve edge
  col += c * 1.6 * de + de * 0.3; a += de;
  a *= clamp(t / 0.12, 0.0, 1.0);
  gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
}`;

const CURT_VS = /* glsl */`
attribute vec2 aC; varying vec2 vC;
void main(){ vC = aC; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const CURT_FS = /* glsl */`
${COMMON_U}
varying vec2 vC;
${NOISE}
void main(){
  float x = vC.x, v = vC.y, t = uT;
  float dis = clamp(1.0 - (uLife - t) / 0.7, 0.0, 1.0);
  if (fbm(vec2(x * 1.5, v * 2.0)) < dis * 1.08) discard;
  float grow = clamp(t / 0.35, 0.0, 1.0);
  vec3 c = uCol, col; float a;
  if (uEl < 0.5) {                                                  // mushroom caps
    float cell = fract(x * 1.3), id = floor(x * 1.3);
    float hg = (0.32 + 0.4 * h21(vec2(id, 3.0))) * grow;
    float stem = step(abs(cell - 0.5), 0.09) * step(v, hg * 0.75);
    float cap = step(length(vec2((cell - 0.5) * 1.6, (v - hg * 0.75) / max(hg * 0.4, 0.01))), 0.55) * step(hg * 0.6, v);
    if (stem + cap < 0.5) discard;
    float dots = step(0.82, h21(floor(vec2(cell * 7.0, v * 14.0) + id)));
    col = cap > 0.5 ? mix(c * 1.1, vec3(1.0, 0.97, 0.85), dots) : vec3(0.8, 0.85, 0.7); a = 0.95;
  } else if (uEl < 1.5) {                                           // ice spikes
    float cell = fract(x * 2.2), id = floor(x * 2.2);
    float hg = (0.25 + 0.55 * h21(vec2(id, 1.0))) * grow;
    float tri = hg * (1.0 - abs(cell - 0.5) * 2.0);
    if (v > tri) discard;
    float k = v / max(tri, 0.01);
    col = mix(c, vec3(0.9, 0.97, 1.0), 0.35 + 0.5 * k) ; a = 0.85 - 0.25 * k;
  } else if (uEl < 2.5) {                                           // flame tongues
    float n = fbm(vec2(x * 2.2, v * 1.6 - uTime * 2.6));
    float hg = (0.35 + 0.6 * n) * grow;
    if (v > hg) discard;
    float heat = 1.0 - v / max(hg, 0.01);
    col = mix(vec3(1.0, 0.22, 0.02), vec3(1.0, 0.92, 0.5), heat) * 1.8; a = 0.95 * smoothstep(0.0, 0.12, hg - v) * (0.65 + 0.35 * heat);
  } else if (uEl < 3.5) {                                           // blowing sand along the rim
    float st = sin(x * 3.0 - uTime * 8.0 + v * 4.0) * 0.5 + 0.5;
    a = smoothstep(0.35, 1.0, st) * pow(1.0 - v, 1.5) * 0.65 * grow * (0.6 + 0.4 * fbm(vec2(x * 2.0 - uTime * 3.0, v * 3.0)));
    col = c * 1.3 + 0.1;
    if (a < 0.02) discard;
  } else {                                                          // rising pollen + soft glow
    vec2 g = vec2(x * 3.0, v * 3.0 - uTime * 1.2);
    float dt = smoothstep(0.16, 0.0, length(fract(g) - 0.5)) * step(0.7, h21(floor(g)));
    float glow = pow(1.0 - v, 2.0) * 0.35;
    col = mix(c * 1.2, vec3(1.0, 0.92, 0.5), dt); a = (glow + dt * 0.85) * grow;
    if (a < 0.02) discard;
  }
  a *= clamp(t / 0.12, 0.0, 1.0);
  gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
}`;

const FUN_VS = /* glsl */`
varying vec2 vU;
void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FUN_FS = /* glsl */`
${COMMON_U}
varying vec2 vU;
${NOISE}
void main(){
  float s = sin(vU.x * 6.2832 * 3.0 + vU.y * 7.0 - uTime * 11.0) * 0.5 + 0.5;
  float a = smoothstep(0.3, 1.0, s) * (0.4 + 0.6 * fbm(vec2(vU.x * 8.0, vU.y * 3.0 - uTime * 2.0)));
  a *= smoothstep(0.0, 0.15, vU.y) * smoothstep(1.0, 0.55, vU.y) * 0.55;
  float rem = uLife - uT; a *= clamp(uT / 0.3, 0.0, 1.0) * clamp(rem / 0.6, 0.0, 1.0);
  if (a < 0.02) discard;
  gl_FragColor = vec4(uCol * 1.25 + 0.12, a);
}`;

export function createZones(config, fx, scene, teamColors) {
  const R = config.planet.radius, E = config.dashElement || {};
  const group = new THREE.Group(); group.name = 'dashZones';
  scene.add(group);
  const uTime = { value: 0 };
  let detail = 1;

  // index buffers (shared layout)
  const fillIdx = [];
  for (let k = 0; k < RINGS.length - 1; k++) for (let i = 0; i < NV; i++) {
    const j = (i + 1) % NV, a0 = k * NV + i, a1 = k * NV + j, b0 = (k + 1) * NV + i, b1 = (k + 1) * NV + j;
    fillIdx.push(a0, b0, a1, a1, b0, b1);
  }
  const curtIdx = [];
  for (let i = 0; i < NV; i++) { const b0 = i * 2, b1 = (i + 1) * 2; curtIdx.push(b0, b1, b0 + 1, b1, b1 + 1, b0 + 1); }
  const funGeo = new THREE.CylinderGeometry(1.1, 0.3, 2.2, 20, 4, true); funGeo.translate(0, 1.1, 0);

  function mat(vs, fs, additive) {
    return new THREE.ShaderMaterial({
      uniforms: { uCol: { value: new THREE.Color() }, uT: { value: 0 }, uLife: { value: 3 }, uEl: { value: 0 }, uTime },
      vertexShader: vs, fragmentShader: fs, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
  }
  const slots = [];
  for (let s = 0; s < MAX; s++) {
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(RINGS.length * NV * 3), 3));
    fg.setAttribute('aL', new THREE.BufferAttribute(new Float32Array(RINGS.length * NV * 4), 4));
    fg.setIndex(fillIdx);
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.BufferAttribute(new Float32Array((NV + 1) * 2 * 3), 3));
    cg.setAttribute('aC', new THREE.BufferAttribute(new Float32Array((NV + 1) * 2 * 2), 2));
    cg.setIndex(curtIdx);
    const fill = new THREE.Mesh(fg, mat(FILL_VS, FILL_FS, false));
    const curt = new THREE.Mesh(cg, mat(CURT_VS, CURT_FS, false));
    const fun = new THREE.Mesh(funGeo, mat(FUN_VS, FUN_FS, true));
    for (const m of [fill, curt, fun]) { m.frustumCulled = false; m.visible = false; group.add(m); }
    fill.renderOrder = 2; curt.renderOrder = 3; fun.renderOrder = 4;
    slots.push({ fill, curt, fun, on: false, owner: null, team: 0, a: null, b: null, t: 0, emitT: 0, mid: [0, 0, 1], seed: s });
  }

  // Pakket C: rings at the feet of players in a field
  const RING_MAX = 32;
  const ringGeo = new THREE.RingGeometry(0.5, 0.68, 28); ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const rings = new THREE.InstancedMesh(ringGeo, ringMat, RING_MAX);
  rings.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  rings.setColorAt(0, new THREE.Color()); rings.count = 0; rings.frustumCulled = false; rings.renderOrder = 5;
  group.add(rings);
  let ringN = 0;
  const rq = new THREE.Quaternion(), rs = new THREE.Vector3(), rpos = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), rm = new THREE.Matrix4();
  const rcol = new THREE.Color();

  const up = new THREE.Vector3(), dir = new THREE.Vector3(), side = new THREE.Vector3(), q = new THREE.Vector3();
  /** world point on the ground (+lift) for local (x along dir, y along side) around the unit point m; q = unit normal */
  function ground(m, x, y, lift, out) {
    q.set(m.x * R + dir.x * x + side.x * y, m.y * R + dir.y * x + side.y * y, m.z * R + dir.z * x + side.z * y).normalize();
    const h = R + groundAt(q.x, q.y, q.z) + lift;
    out.set(q.x * h, q.y * h, q.z * h);
    return out;
  }
  // outline point i -> local [ox, oy] and its centre-line point [cx, 0]
  const OL = [];
  function outline(half, r) {
    OL.length = 0;
    for (let k = 0; k < SEG; k++) { const an = -Math.PI / 2 + Math.PI * k / (SEG - 1); OL.push([half + Math.cos(an) * r, Math.sin(an) * r, half]); }
    for (let k = 1; k <= SIDE; k++) { const x = half - 2 * half * k / (SIDE + 1); OL.push([x, r, x]); }
    for (let k = 0; k < SEG; k++) { const an = Math.PI / 2 + Math.PI * k / (SEG - 1); OL.push([-half + Math.cos(an) * r, Math.sin(an) * r, -half]); }
    for (let k = 1; k <= SIDE; k++) { const x = -half + 2 * half * k / (SIDE + 1); OL.push([x, -r, x]); }
  }
  const tmp = new THREE.Vector3(), mv = new THREE.Vector3();
  function build(sl) {
    const a = sl.a, b = sl.b;
    mv.set(a[0] + b[0], a[1] + b[1], a[2] + b[2]).normalize();
    sl.mid[0] = mv.x; sl.mid[1] = mv.y; sl.mid[2] = mv.z;
    up.copy(mv);
    dir.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const half = dir.length() * R / 2;
    dir.addScaledVector(up, -dir.dot(up));
    if (dir.lengthSq() < 1e-12) { dir.set(1, 0, 0); if (Math.abs(up.x) > 0.9) dir.set(0, 1, 0); dir.addScaledVector(up, -dir.dot(up)); }
    dir.normalize(); side.crossVectors(up, dir);
    const r = E.radius || 2, len = 2 * (half + r);
    outline(half, r);
    const fp = sl.fill.geometry.attributes.position, fl = sl.fill.geometry.attributes.aL;
    for (let k = 0; k < RINGS.length; k++) {
      const sk = RINGS[k];
      for (let i = 0; i < NV; i++) {
        const o = OL[i], lx = o[2] + (o[0] - o[2]) * sk, ly = o[1] * sk;
        ground(mv, lx, ly, LIFT + 0.01 * k, tmp);
        fp.setXYZ(k * NV + i, tmp.x, tmp.y, tmp.z);
        fl.setXYZW(k * NV + i, lx, ly, 1 - sk, (lx + half + r) / len);
      }
    }
    fp.needsUpdate = true; fl.needsUpdate = true;
    // curtain: bottom + top per outline point, closed loop (first point repeated), x = arc length in u
    const cp = sl.curt.geometry.attributes.position, cc = sl.curt.geometry.attributes.aC;
    let arc = 0, px = 0, py = 0;
    for (let i = 0; i <= NV; i++) {
      const o = OL[i % NV];
      if (i > 0) arc += Math.hypot(o[0] - px, o[1] - py);
      px = o[0]; py = o[1];
      ground(mv, o[0], o[1], LIFT, tmp);
      cp.setXYZ(i * 2, tmp.x, tmp.y, tmp.z);
      cp.setXYZ(i * 2 + 1, tmp.x + q.x * CURTAIN_H, tmp.y + q.y * CURTAIN_H, tmp.z + q.z * CURTAIN_H);
      cc.setXY(i * 2, arc, 0); cc.setXY(i * 2 + 1, arc, 1);
    }
    cp.needsUpdate = true; cc.needsUpdate = true;
    // dust devil (Driftani) in the middle
    ground(mv, 0, 0, 0, tmp);
    sl.fun.position.copy(tmp); sl.fun.quaternion.setFromUnitVectors(Y, up);
    const col = teamColors[sl.team] || '#ffffff';
    for (const m of [sl.fill, sl.curt, sl.fun]) {
      const u = m.material.uniforms; u.uCol.value.set(col); u.uEl.value = sl.team; u.uLife.value = E.life || 3; u.uT.value = 0;
    }
  }
  function show(sl, on) {
    sl.fill.visible = on;
    sl.curt.visible = on && detail >= 0.6;
    sl.fun.visible = on && detail >= 0.6 && sl.team === 3;
  }
  function add(ev) {
    if (!ev || !ev.a || !ev.b) return;
    drop(ev.id);
    let sl = slots.find((s) => !s.on);
    if (!sl) { sl = slots.reduce((m, s) => (s.t > m.t ? s : m), slots[0]); }   // all busy: reuse the oldest
    sl.on = true; sl.owner = ev.id; sl.team = ev.team | 0; sl.a = ev.a; sl.b = ev.b; sl.t = 0; sl.emitT = 0;
    build(sl);
    show(sl, true);
    // spawn burst along the path
    for (const p of [ev.a, sl.mid, ev.b]) {
      const h = R + groundAt(p[0], p[1], p[2]) + 0.3;
      fx.elementMuzzle(sl.team, p[0] * h, p[1] * h, p[2] * h, p[0], p[1], p[2]);
    }
  }
  function drop(id) {
    for (const sl of slots) if (sl.on && sl.owner === id) { sl.on = false; show(sl, false); }
  }
  /** Pakket C: ring at the feet of a player (unit p, team) if p is in one or more fields. Enemy field wins (red). */
  function ring(p, team) {
    if (ringN >= RING_MAX) return;
    let good = false, bad = false;
    for (const sl of slots) if (sl.on && sl.t < (E.life || 3) - 0.3 && inZone(sl, p, config)) { if (sl.team === team) good = true; else bad = true; }
    if (!good && !bad) return;
    const h = R + groundAt(p[0], p[1], p[2]) + LIFT + 0.04;
    rs.set(p[0], p[1], p[2]).normalize();
    rpos.set(rs.x * h, rs.y * h, rs.z * h);
    rq.setFromUnitVectors(Y, rs);
    const pulse = 1 + 0.08 * Math.sin(uTime.value * 8 + ringN);
    rm.compose(rpos, rq, tmp.set(pulse, 1, pulse));
    rings.setMatrixAt(ringN, rm);
    if (bad) rcol.copy(DEBUFF).multiplyScalar(0.8 + 0.4 * (0.5 + 0.5 * Math.sin(uTime.value * 12)));
    else rcol.set(teamColors[team] || '#ffffff').lerp(WHITE, 0.15);
    rings.setColorAt(ringN, rcol);
    ringN++;
  }
  function update(dt, far) {
    const life = E.life || 3, r = E.radius || 2;
    uTime.value = (uTime.value + dt) % 1000;
    // rings pushed this frame -> draw, then start counting again for the next frame
    rings.count = ringN;
    if (ringN) { rings.instanceMatrix.needsUpdate = true; if (rings.instanceColor) rings.instanceColor.needsUpdate = true; }
    ringN = 0;
    for (const sl of slots) {
      if (!sl.on) continue;
      sl.t += dt;
      if (sl.t >= life) { sl.on = false; show(sl, false); continue; }
      sl.fill.material.uniforms.uT.value = sl.t; sl.curt.material.uniforms.uT.value = sl.t; sl.fun.material.uniforms.uT.value = sl.t;
      sl.emitT -= dt;
      if (sl.emitT > 0) continue;
      sl.emitT = 0.07;
      const m = sl.mid, h0 = R + groundAt(m[0], m[1], m[2]);
      if (far && far(m[0] * h0, m[1] * h0, m[2] * h0)) continue;
      // element bit at a random point inside the capsule, drifting up
      const u = Math.random(), a = sl.a, b = sl.b;
      mv.set(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u).normalize();
      up.copy(mv); dir.set(1, 0, 0); if (Math.abs(up.x) > 0.9) dir.set(0, 1, 0);
      dir.addScaledVector(up, -dir.dot(up)).normalize(); side.crossVectors(up, dir);
      const ang = Math.random() * Math.PI * 2, rr = r * Math.sqrt(Math.random()) * 0.9;
      ground(mv, Math.cos(ang) * rr, Math.sin(ang) * rr, 0.15, tmp);
      fx.trail(sl.team, tmp.x, tmp.y, tmp.z, -up.x * 0.8, -up.y * 0.8, -up.z * 0.8, up.x, up.y, up.z);
      // element extra (fx scales these with its own detail)
      if (Math.random() < 0.35) {
        const nx = q.x, ny = q.y, nz = q.z;
        if (sl.team === 1) fx.glint(tmp.x, tmp.y, tmp.z, nx, ny, nz);
        else if (sl.team === 2) fx.embers(tmp.x, tmp.y, tmp.z, nx, ny, nz, 2);
        else if (sl.team === 3) fx.dust(tmp.x, tmp.y, tmp.z, nx, ny, nz, false);
      }
    }
  }
  function at(p) {
    const out = [];
    for (const sl of slots) if (sl.on && inZone(sl, p, config)) out.push(sl);
    return out;
  }
  function clear() { for (const sl of slots) { sl.on = false; show(sl, false); } ringN = 0; rings.count = 0; }
  function setDetail(k) { detail = Math.max(0.25, Math.min(1, +k || 1)); for (const sl of slots) if (sl.on) show(sl, true); }
  return { add, drop, ring, update, at, clear, setDetail, group, get count() { let n = 0; for (const s of slots) if (s.on) n++; return n; } };
}
