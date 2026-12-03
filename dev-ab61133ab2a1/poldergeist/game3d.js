/* POLDERGEIST: ASCII look test.
   The moor is rendered as a real 3D scene (light, shadows, wind in the grass, water reflections),
   then a post-process shader turns every small screen cell into a glyph:
   brightness picks from a density ramp, edges pick | / - \ by direction, colour comes from the scene. */
import * as THREE from 'three';

const $ = s => document.querySelector(s);
const R = Math.random;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;

// ---------- noise ----------
function hash2(x, y) { const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return h - Math.floor(h); }
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x, y) => vnoise(x, y) * .5 + vnoise(x * 2.1, y * 2.1) * .25 + vnoise(x * 4.3, y * 4.3) * .125;

// ---------- world layout ----------
const SIZE = 96, WL = -0.32;
const PONDS = [{ x: -7, z: 3, r: 5.5 }, { x: 13, z: -9, r: 7 }, { x: -19, z: -17, r: 4.5 }, { x: 21, z: 15, r: 5.5 }, { x: -24, z: 20, r: 6 }];
function pondDepth(x, z) { let d = 0; for (const p of PONDS) { const k = Math.hypot(x - p.x, z - p.z) / p.r; if (k < 1.25) d = Math.max(d, (1.25 - k) / 1.25); } return d; }
function heightAt(x, z) { return fbm(x * .05 + 10, z * .05) * .7 - pondDepth(x, z) * 1.7; }
const blockers = []; // {x,z,r}

// ---------- renderer ----------
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x04070d);
scene.fog = new THREE.FogExp2(0x0c1218, 0.011);
const camera = new THREE.PerspectiveCamera(38, 1, .5, 120);
const mirrorCam = new THREE.PerspectiveCamera(38, 1, .5, 120);

let W = 0, H = 0, dpr = 1, cw = 7, ch = 10, cols = 1, rows = 1, cellAdj = 0;
const SX = 4, SY = 6; // scene pixels sampled per glyph cell
const rtScene = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: true, type: THREE.HalfFloatType });
const rtRefl = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: true, type: THREE.HalfFloatType });
const rtCells = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false, type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
let cellMat = null, glyphMat = null;
function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1); W = innerWidth; H = innerHeight;
  renderer.setPixelRatio(dpr); renderer.setSize(W, H);
  cw = clamp(Math.round(Math.min(W, H) * dpr / 96) + cellAdj, 5, 16); ch = Math.round(cw * 1.45);
  cols = Math.ceil(W * dpr / cw); rows = Math.ceil(H * dpr / ch);
  rtScene.setSize(cols * SX, rows * SY); rtRefl.setSize(Math.ceil(cols * SX / 2), Math.ceil(rows * SY / 2)); rtCells.setSize(cols, rows);
  camera.aspect = mirrorCam.aspect = (cols * cw) / (rows * ch); camera.updateProjectionMatrix(); mirrorCam.updateProjectionMatrix();
  if (glyphMat) {
    cellMat.uniforms.sres.value.set(cols * SX, rows * SY);
    glyphMat.uniforms.cres.value.set(cols, rows); glyphMat.uniforms.csz.value.set(cw, ch);
    glyphMat.uniforms.tFont.value.dispose(); glyphMat.uniforms.tFont.value = fontAtlas();
  }
}

// ---------- lights ----------
const hemi = new THREE.HemisphereLight(0x8fa6d8, 0x2a2014, 2.1); scene.add(hemi);
const moon = new THREE.DirectionalLight(0xb4c8f0, 2.4);
moon.castShadow = true; moon.shadow.mapSize.set(2048, 2048);
Object.assign(moon.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 1, far: 90 });
moon.shadow.bias = -0.0005; scene.add(moon, moon.target);
const lantern = new THREE.PointLight(0xffa850, 22, 15, 1.4); scene.add(lantern);

// ---------- ground ----------
{
  const g = new THREE.PlaneGeometry(SIZE, SIZE, 192, 192); g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position, cols = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), h = heightAt(x, z); pos.setY(i, h);
    const moss = fbm(x * .09 + 3, z * .09 - 7), wet = pondDepth(x, z);
    const c = new THREE.Color().setRGB(lerp(.028, .014, moss), lerp(.022, .04, moss), lerp(.014, .012, moss)).multiplyScalar(.22 * (1 - wet * .7));
    cols.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3)); g.computeVertexNormals();
  const ground = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }));
  ground.receiveShadow = true; ground.name = 'ground'; scene.add(ground);
  window.__ground = ground;
}

// ---------- grass (instanced, wind + pushed aside by the player) ----------
const uTime = { value: 0 }, uPlayer = { value: new THREE.Vector3() };
function bladeGeo(w) {
  const g = new THREE.BufferGeometry();
  const v = [-w, 0, 0, w, 0, 0, -w * .8, .33, 0, w * .8, .33, 0, -w * .45, .66, 0, w * .45, .66, 0, 0, 1, 0];
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(7).fill([0, 1, 0]).flat(), 3));
  g.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4, 4, 5, 6]);
  return g;
}
function grassMaterial() {
  const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  m.onBeforeCompile = sh => {
    sh.uniforms.uTime = uTime; sh.uniforms.uPlayer = uPlayer;
    sh.vertexShader = 'uniform float uTime; uniform vec3 uPlayer;\n' + sh.vertexShader.replace('#include <project_vertex>', `
      vec4 mvPosition = vec4(transformed, 1.0);
      mvPosition = instanceMatrix * mvPosition;
      float hh = position.y;
      #if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )
      vColor.rgb *= mix(.04, .85, hh * hh);
      #endif
      vec2 dd = mvPosition.xz - uPlayer.xz; float dl = length(dd);
      float push = smoothstep(1.9, 0.0, dl);
      mvPosition.xz += normalize(dd + 0.0001) * push * hh * 0.9;
      mvPosition.y -= push * hh * 0.35;
      float wv = sin(uTime * 1.7 + mvPosition.x * 0.35 + mvPosition.z * 0.2) * 0.22 + sin(uTime * 3.3 + mvPosition.x * 1.1 + mvPosition.z) * 0.06;
      mvPosition.x += wv * hh * hh; mvPosition.z += wv * 0.4 * hh * hh;
      mvPosition = modelViewMatrix * mvPosition;
      gl_Position = projectionMatrix * mvPosition;`);
    // light both sides of a blade like its front, so back faces don't turn grey-brown
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize(vNormal);');
  };
  return m;
}
function scatter(count, geo, test, setup) {
  const mesh = new THREE.InstancedMesh(geo, grassMaterial(), count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
  let n = 0;
  for (let t = 0; t < count * 4 && n < count; t++) {
    const x = (R() - .5) * (SIZE - 8), z = (R() - .5) * (SIZE - 8);
    if (!test(x, z)) continue;
    const o = setup(x, z, c);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), R() * Math.PI);
    p.set(x, heightAt(x, z) - .02, z); s.set(o.w, o.h, o.w);
    m.compose(p, q, s); mesh.setMatrixAt(n, m); mesh.setColorAt(n, c); n++;
  }
  mesh.count = n; mesh.receiveShadow = true; mesh.frustumCulled = false;
  scene.add(mesh); return mesh;
}
const grass = scatter(42000, bladeGeo(.06), (x, z) => pondDepth(x, z) < .05 && R() < .3 + fbm(x * .09 + 3, z * .09 - 7) * .9,
  (x, z, c) => { const k = R(); c.setRGB(lerp(.005, .05, k), lerp(.55, 1., k), lerp(.004, .03, k)); if (R() < .08) c.setRGB(.32, .62, .02); return { w: .8 + R() * .5, h: .55 + R() * .75 }; });
const reeds = scatter(5000, bladeGeo(.035), (x, z) => { const d = pondDepth(x, z); return d > 0 && d < .45; },
  (x, z, c) => { c.setRGB(.4, .48, .2); return { w: 1, h: 1.1 + R() * .9 }; });

// ---------- props ----------
const lam = col => new THREE.MeshLambertMaterial({ color: col });
function addTree(x, z) {
  const g = new THREE.Group(), y = heightAt(x, z), bark = lam(0x2a2018);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(.12, .3, 4.2, 6), bark); trunk.position.y = 2.1; g.add(trunk);
  for (let k = 0; k < 5; k++) {
    const br = new THREE.Mesh(new THREE.CylinderGeometry(.03, .09, 1.6 + R(), 4), bark);
    const a = R() * Math.PI * 2; br.position.set(Math.cos(a) * .4, 2.6 + R() * 1.4, Math.sin(a) * .4);
    br.rotation.set(Math.sin(a) * .9, 0, -Math.cos(a) * .9); g.add(br);
  }
  g.position.set(x, y, z); g.rotation.y = R() * 6; g.traverse(o => { o.castShadow = true; });
  scene.add(g); blockers.push({ x, z, r: .5 });
}
function addDolmen(x, z, rot) {
  const g = new THREE.Group(), st = lam(0x6a6a62);
  for (const dx of [-1.1, 1.1]) { const b = new THREE.Mesh(new THREE.BoxGeometry(.7, 1.5, .9), st); b.position.set(dx, .7, 0); b.rotation.z = (R() - .5) * .15; g.add(b); }
  const cap = new THREE.Mesh(new THREE.BoxGeometry(3.2, .55, 1.4), st); cap.position.y = 1.65; cap.rotation.z = .06; g.add(cap);
  g.position.set(x, heightAt(x, z), z); g.rotation.y = rot; g.traverse(o => { o.castShadow = true; o.receiveShadow = true; });
  scene.add(g); blockers.push({ x, z, r: 1.8 });
}
function addRuin() {
  const st = lam(0x5a5850);
  for (let i = -22; i <= 22; i += 2.1) {
    const h = 1 + fbm(i * .3, 1) * 5 + (Math.abs(i) < 3 ? 3 : 0);
    const b = new THREE.Mesh(new THREE.BoxGeometry(2, h, 1.6), st); b.position.set(i, heightAt(i, -32) + h / 2, -32 + Math.sin(i) * .3);
    b.castShadow = b.receiveShadow = true; scene.add(b);
  }
  for (let x = -22; x <= 22; x += 1) blockers.push({ x, z: -32, r: 1.1 });
}
[[-12, -6], [4, 9], [17, 3], [-2, -19], [26, -4], [-28, 4], [9, 24], [-15, 14], [30, 26], [-31, -26], [2, -28], [24, -22]].forEach(([x, z]) => addTree(x, z));
addDolmen(6, -2, .4); addDolmen(-16, -4, -.8); addRuin();

// ---------- water with planar reflection ----------
const reflMatrix = new THREE.Matrix4();
const waterMat = new THREE.ShaderMaterial({
  uniforms: { tRefl: { value: rtRefl.texture }, tm: { value: reflMatrix }, uTime, base: { value: new THREE.Color(0x01030a) } },
  vertexShader: `uniform mat4 tm; varying vec4 vR; varying vec3 vW;
    void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; vR = tm * w; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: `uniform sampler2D tRefl; uniform float uTime; uniform vec3 base; varying vec4 vR; varying vec3 vW;
    void main(){
      vec2 uv = vR.xy / vR.w;
      vec2 rip = vec2(sin(vW.z*2.3 + uTime*1.4) + sin(vW.x*3.1 - uTime*1.1), cos(vW.x*2.7 + uTime*1.2)) * 0.006;
      vec3 r = texture2D(tRefl, uv + rip).rgb;
      float ph = vW.z * 2.2 + sin(vW.x * .8 + uTime * .5) * 1.3 + sin(vW.x * 2.3 - uTime * .7) * .3 - uTime * 1.1;
      float line = pow(1. - abs(sin(ph)), 16.);
      float patchy = smoothstep(.15, .75, sin(vW.x * 1.1 + uTime * .3 + vW.z * .4) * sin(vW.z * .7 - uTime * .25 + vW.x * .3) * .5 + .5);
      gl_FragColor = vec4(base + r * 0.9 + vec3(.45, .6, .75) * line * patchy * .55, 1.0);
    }`
});
const waters = PONDS.map(p => { const m = new THREE.Mesh(new THREE.CircleGeometry(p.r * 1.15, 48), waterMat); m.rotation.x = -Math.PI / 2; m.position.set(p.x, WL, p.z); scene.add(m); return m; });

// ---------- characters ----------
function humanoid(o) {
  const g = new THREE.Group(), mats = [];
  const M = c => { const m = lam(c); m.emissive.set(c).multiplyScalar(o.glow ?? .22); m.userData.base = m.emissive.clone(); mats.push(m); return m; };
  const box = (w, h, d, c) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), M(c));
  const hips = new THREE.Group(); hips.position.y = .9; g.add(hips);
  const torso = box(.52, .66, .32, o.coat); torso.position.y = .36; hips.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(.18, 10, 8), M(o.skin)); head.position.y = .88; hips.add(head);
  if (o.hat === 'cap') { const h = new THREE.Mesh(new THREE.CylinderGeometry(.2, .21, .1, 10), M(o.hatCol)); h.position.y = 1.03; hips.add(h); const brim = box(.22, .03, .14, o.hatCol); brim.position.set(0, .99, .2); hips.add(brim); }
  const limb = (x, y, w, h, c) => { const p = new THREE.Group(); p.position.set(x, y, 0); const m = box(w, h, w + .02, c); m.position.y = -h / 2; p.add(m); return p; };
  const legL = limb(-.14, 0, .17, .9, o.legs), legR = limb(.14, 0, .17, .9, o.legs);
  const armL = limb(-.34, .64, .13, .62, o.coat), armR = limb(.34, .64, .13, .62, o.coat);
  hips.add(legL, legR, armL, armR);
  if (o.spade) {
    const sp = new THREE.Group(), wood = M(0x6a4a2a), iron = M(0xb0a890);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, 1.3, 5), wood); handle.position.y = -.25; sp.add(handle);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(.24, .32, .03), iron); blade.position.y = -1.0; sp.add(blade);
    sp.position.set(0, -.58, .05); sp.rotation.x = .25; armR.add(sp); g.userData.spade = sp;
  }
  if (o.lantern) {
    const lb = new THREE.Mesh(new THREE.BoxGeometry(.14, .2, .14), new THREE.MeshBasicMaterial({ color: 0xffc070 }));
    lb.position.set(0, -.72, .08); armL.add(lb); g.userData.lantern = lb;
  }
  if (o.hunch) { torso.rotation.x = .35; head.position.z = .18; armL.rotation.x = armR.rotation.x = -.9; }
  g.traverse(m => { m.castShadow = true; });
  g.scale.setScalar(o.scale || 1);
  return { g, hips, legL, legR, armL, armR, torso, mats, phase: 0, hunch: !!o.hunch };
}
// Polderspook: a floating sheet ghost with a wavy hem and hollow eyes
function ghostMesh() {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const prof = [];
  for (let k = 0; k <= 10; k++) { const a = k / 10 * Math.PI / 2; prof.push(new THREE.Vector2(Math.sin(a) * .46 + .0001, 1.25 - (1 - Math.cos(a)) * .5)); }
  prof.push(new THREE.Vector2(.5, .4), new THREE.Vector2(.6, 0));
  const geo = new THREE.LatheGeometry(prof, 24), pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) if (pos.getY(i) < .02) pos.setY(i, Math.sin(Math.atan2(pos.getZ(i), pos.getX(i)) * 7) * .1);
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ color: 0xe4f4ff, emissive: 0x8fc8ff, transparent: true, opacity: .82, side: THREE.DoubleSide, depthWrite: false });
  mat.emissive.multiplyScalar(.75); mat.userData.base = mat.emissive.clone();
  body.add(new THREE.Mesh(geo, mat));
  const dark = new THREE.MeshBasicMaterial({ color: 0x000000 });
  for (const sx of [-.15, .15]) { const eye = new THREE.Mesh(new THREE.SphereGeometry(.085, 8, 6), dark); eye.scale.set(1, 1.4, .5); eye.position.set(sx, .98, .41); body.add(eye); }
  const mouth = new THREE.Mesh(new THREE.SphereGeometry(.07, 8, 6), dark); mouth.scale.set(1, 1.5, .5); mouth.position.set(0, .74, .45); body.add(mouth);
  g.scale.setScalar(1.3);
  return { g, body, mats: [mat], ghost: true, phase: R() * 6 };
}
function animate(h, speed, dt, attackK) {
  if (h.ghost) {
    h.phase += dt * 3;
    h.body.position.y = .35 + Math.sin(h.phase) * .15;
    h.body.rotation.z = Math.sin(h.phase * .7) * .12;
    h.body.rotation.x = .25 + attackK * .5;
    const sq = 1 + Math.sin(h.phase * 2) * .04 + attackK * .25; h.body.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
    h.mats[0].opacity = .55 + Math.sin(h.phase * 1.7) * .2 + Math.sin(h.phase * 6.1) * .07;
    return;
  }
  h.phase += speed * dt * 2.6;
  const s = Math.sin(h.phase) * Math.min(1, speed / 2);
  h.legL.rotation.x = s * .7; h.legR.rotation.x = -s * .7;
  const baseArm = h.hunch ? -.9 : 0;
  h.armL.rotation.x = baseArm - s * .5;
  h.armR.rotation.x = attackK > 0 ? lerp(.7, -2.4, Math.sin(attackK * Math.PI)) : baseArm + s * .5;
  h.hips.position.y = .9 + Math.abs(Math.cos(h.phase)) * .05 * Math.min(1, speed / 2);
}
function flash(h, k) { for (const m of h.mats) m.emissive.copy(m.userData.base).add(new THREE.Color(k, k * .9, k * .8)); }

const player = { x: 0, z: 6, vx: 0, vz: 0, face: 0, hp: 120, maxHp: 120, mp: 60, maxMp: 60, swingT: -9, swingHit: false, cd: { bolt: 0, sweep: 0 }, dead: false, name: 'Geert' };
player.h = humanoid({ skin: 0xffd0a8, coat: 0xe8e0c8, legs: 0x5a78b0, hat: 'cap', hatCol: 0xc83a2a, spade: true, lantern: true, glow: .75, scale: 1.3 });
// pale ring under the player so he is easy to find in the grass
const pRing = new THREE.Mesh(new THREE.RingGeometry(.85, 1.0, 48), new THREE.MeshBasicMaterial({ color: 0xfff2d0, transparent: true, opacity: .8, depthWrite: false, side: THREE.DoubleSide }));
pRing.rotation.x = -Math.PI / 2; scene.add(pRing);
scene.add(player.h.g);

const enemies = [];
function spawnEnemy(kind, x, z, rising) {
  const giant = kind === 'giant', ghost = kind === 'ghost';
  const h = ghost ? ghostMesh() : humanoid(giant ? { skin: 0xa8a898, coat: 0x7a7a6c, legs: 0x5a5a50, scale: 2.3, glow: .3 } : { skin: 0xc8f0c0, coat: 0x4a7a60, legs: 0x34503e, hunch: true, glow: .45 });
  scene.add(h.g);
  const e = { kind, x, z, h, hp: giant ? 220 : ghost ? 26 : 34, maxHp: giant ? 220 : ghost ? 26 : 34, speed: giant ? 1.2 : ghost ? 2.4 : 1.7, r: giant ? .9 : ghost ? .45 : .4, cd: 0, slamCd: 2, rise: rising ? 0 : 1, flash: 0, dead: 0, name: giant ? 'Hunebed Giant' : ghost ? 'Polderspook' : 'Drowned One', face: 0, atkT: -9, kx: 0, kz: 0 };
  e.label = document.createElement('div'); e.label.className = 'lbl' + (giant ? ' boss' : ''); e.label.innerHTML = `${e.name}<div class="hb"><i></i></div>`;
  $('#labels').appendChild(e.label);
  enemies.push(e); return e;
}
function spawnWave() {
  for (let k = 0; k < 7; k++) { const p = PONDS[k % PONDS.length], a = R() * 6.28; spawnEnemy('drowned', p.x + Math.cos(a) * p.r * .5, p.z + Math.sin(a) * p.r * .5, true); }
  spawnEnemy('giant', 8, -14, false);
  for (let k = 0; k < 5; k++) { const a = R() * 6.28, r = 9 + R() * 9; spawnEnemy('ghost', clamp(player.x + Math.cos(a) * r, -40, 40), clamp(player.z + Math.sin(a) * r, -40, 40), true); }
}
spawnWave();

// ---------- wisps ----------
const wisps = [];
for (let k = 0; k < 3; k++) {
  const l = new THREE.PointLight(0x8affc8, 5, 9, 1.5);
  const m = new THREE.Mesh(new THREE.SphereGeometry(.09, 8, 6), new THREE.MeshBasicMaterial({ color: 0xcfffe8 }));
  l.add(m); scene.add(l);
  const p = PONDS[k + 1]; wisps.push({ l, x: p.x, z: p.z, vx: 0, vz: 0, t: 0, ph: R() * 6 });
}

// ---------- particles ----------
const MAXP = 4000;
const pGeo = new THREE.BufferGeometry();
const pPos = new Float32Array(MAXP * 3), pCol = new Float32Array(MAXP * 3), pSize = new Float32Array(MAXP);
pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
pGeo.setAttribute('size', new THREE.BufferAttribute(pSize, 1));
const pMat = new THREE.ShaderMaterial({
  uniforms: { scale: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true,
  vertexShader: `attribute float size; varying vec3 vC; uniform float scale;
    void main(){ vC = color; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * scale / -mv.z; gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `varying vec3 vC; void main(){ float d = length(gl_PointCoord - .5); float a = smoothstep(.5, .0, d); gl_FragColor = vec4(vC * a * 2.0, a); }`
});
const pts = new THREE.Points(pGeo, pMat); pts.frustumCulled = false; scene.add(pts);
const parts = [];
function emit(x, y, z, o) {
  const n = o.n || 1;
  for (let k = 0; k < n && parts.length < MAXP; k++) {
    const a = R() * Math.PI * 2, e = (R() - .3) * Math.PI, sp = (o.speed || 2) * (.4 + R() * .8);
    parts.push({ x, y, z, vx: Math.cos(a) * Math.cos(e) * sp + (o.vx || 0), vy: Math.sin(e) * sp * (o.up ?? 1) + (o.vy || 0), vz: Math.sin(a) * Math.cos(e) * sp + (o.vz || 0),
      t: 0, life: o.life * (.6 + R() * .6), c: o.color, size: o.size * (.6 + R() * .8), grav: o.grav || 0, drag: o.drag ?? 2 });
  }
}

// ---------- telegraphs / rings ----------
const rings = [];
function ring(x, z, r, color, dur, grow) {
  const m = new THREE.Mesh(new THREE.RingGeometry(r * .92, r, 64), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .9, side: THREE.DoubleSide, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.set(x, heightAt(x, z) + .08, z); scene.add(m);
  rings.push({ m, t: 0, dur, grow: grow || 0, r });
}

// ---------- projectiles ----------
const bolts = [];
const boltLight = new THREE.PointLight(0x9affd0, 0, 7, 1.5); scene.add(boltLight);

// ---------- ASCII passes ----------
// pass 1 (one fragment per glyph cell): look at the 4x6 scene pixels under the cell and decide
//   - nothing lit            -> empty
//   - a thin bright line     -> | / - \ ~ ( )  along the line's own direction (structure tensor)
//   - a filled lit surface   -> density ramp . : - = c o O Q @
// pass 2 (full screen): stamp the chosen glyph from a pixel-exact font atlas in the cell's colour.
const GLYPHS = [' ', '.', ':', ';', 'c', 'o', 'O', '0', 'Q', '@', '|', '/', '\\', '~', '(', ')', '-'];
function fontAtlas() {
  const c = document.createElement('canvas'); c.width = cw * GLYPHS.length; c.height = ch;
  const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#fff'; g.font = `${Math.round(ch * .86)}px "DejaVu Sans Mono", Menlo, Consolas, monospace`; g.textAlign = 'center'; g.textBaseline = 'middle';
  GLYPHS.forEach((t, i) => g.fillText(t, i * cw + cw / 2, ch / 2 + ch * .04));
  const t = new THREE.CanvasTexture(c); t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false;
  return t;
}
cellMat = new THREE.ShaderMaterial({
  uniforms: { tScene: { value: rtScene.texture }, sres: { value: new THREE.Vector2(1, 1) }, uTime },
  vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `
    uniform sampler2D tScene; uniform vec2 sres; uniform float uTime;
    vec3 srgb(vec3 c){ return pow(max(c, 0.0), vec3(1.0/2.2)); }
    float lum(vec3 c){ return dot(c, vec3(.299,.587,.114)); }
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec2 cid = floor(gl_FragCoord.xy);
      vec3 csum = vec3(0.); float lsum = 0., mx = 0., mn = 9.;
      for (int j = 0; j < ${SY}; j++) for (int i = 0; i < ${SX}; i++) {
        vec3 c = srgb(texture2D(tScene, (cid * vec2(${SX}., ${SY}.) + vec2(float(i), float(j)) + .5) / sres).rgb);
        float l = lum(c); csum += c; lsum += l; mx = max(mx, l); mn = min(mn, l);
      }
      float N = ${SX * SY}.;
      vec3 mc = csum / N; float ml = lsum / N;
      float sw = 0., sx = 0., sy = 0., sxx = 0., syy = 0., sxy = 0., cov = 0.; vec3 wc = vec3(0.);
      for (int j = 0; j < ${SY}; j++) for (int i = 0; i < ${SX}; i++) {
        vec3 c = srgb(texture2D(tScene, (cid * vec2(${SX}., ${SY}.) + vec2(float(i), float(j)) + .5) / sres).rgb);
        float l = lum(c), w = max(l - ml - .015, 0.);
        float x = float(i) - ${(SX - 1) / 2}, y = float(j) - ${(SY - 1) / 2};
        sw += w; sx += w * x; sy += w * y; sxx += w * x * x; syy += w * y * y; sxy += w * x * y; wc += w * c;
        cov += step(.0001, w);
      }
      float gi = 0.; vec3 col = vec3(0.);
      float contrast = mx - mn;
      if (mx > .075) {
        float cx = 0., cy = 0., aniso = 0., th = 0.;
        if (sw > 1e-4) {
          cx = sx / sw; cy = sy / sw;
          float Cxx = sxx / sw - cx * cx, Cyy = syy / sw - cy * cy, Cxy = sxy / sw - cx * cy;
          aniso = sqrt((Cxx - Cyy) * (Cxx - Cyy) + 4. * Cxy * Cxy) / (Cxx + Cyy + 1e-4);
          th = .5 * atan(2. * Cxy, Cxx - Cyy);
        }
        float h = hash(cid);
        if (contrast > .1 && aniso > .42 && cov / N < .62) {
          vec3 bc = wc / sw;
          float d = degrees(th);
          bool blue = bc.b > bc.g * 1.05;
          if (abs(d) < 22.5) gi = aniso < .7 ? 4. : ((blue || h < .3) ? 13. : 16.);
          else if (d >= 22.5 && d < 67.5) gi = 11.;
          else if (d <= -22.5 && d > -67.5) gi = 12.;
          else gi = (blue && h < .5) ? (cx < 0. ? 14. : 15.) : 10.;
          float m = max(bc.r, max(bc.g, bc.b));
          col = bc / max(m, .02); col = max(mix(vec3(dot(col, vec3(.333))), col, 1.35), 0.) * clamp(mx * 2.2 + .55, 0., 1.);
        } else {
          float b = clamp((ml - .08) * 1.9, 0., .999);
          gi = b < .02 ? 1. : 1. + floor(b * 9.);
          if (ml < .1) gi = mx > .3 ? 1. : 0.;
          float m = max(mc.r, max(mc.g, mc.b));
          col = mc / max(m, .02) * clamp(ml * 1.8 + .3, 0., 1.);
        }
      }
      gl_FragColor = vec4(col, gi);
    }`,
  depthTest: false, depthWrite: false
});
glyphMat = new THREE.ShaderMaterial({
  uniforms: { tCells: { value: rtCells.texture }, tFont: { value: null }, cres: { value: new THREE.Vector2(1, 1) }, csz: { value: new THREE.Vector2(7, 10) }, n: { value: GLYPHS.length } },
  vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `
    uniform sampler2D tCells, tFont; uniform vec2 cres, csz; uniform float n;
    void main(){
      vec2 f = gl_FragCoord.xy, cid = floor(f / csz);
      vec4 d = texture2D(tCells, (cid + .5) / cres);
      vec2 lc = (f - cid * csz) / csz;
      float m = texture2D(tFont, vec2((floor(d.a + .5) + lc.x) / n, lc.y)).r;
      gl_FragColor = vec4(d.rgb * m, 1.0);
    }`,
  depthTest: false, depthWrite: false
});
glyphMat.uniforms.tFont.value = fontAtlas();
const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const cellScene = new THREE.Scene(); cellScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), cellMat));
const glyphScene = new THREE.Scene(); glyphScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), glyphMat));
let asciiOn = true;
resize(); addEventListener('resize', resize);

// ---------- HUD ----------
function frameHTML(name, hp, maxHp, mp, maxMp, lv) {
  const bar = (v, m) => `<div class="bar"><i style="width:${clamp(v / m, 0, 1) * 100}%"></i></div>`;
  return `<div class="pf"><div class="nm">${name}</div><div class="row"><span>HP</span>${bar(hp, maxHp)}<b>${Math.ceil(hp)}/${maxHp}</b></div><div class="row"><span>MP</span>${bar(mp, maxMp)}<b>${Math.floor(mp)}/${maxMp}</b></div>${lv ? `<div class="row"><span>LV</span>${lv}</div>` : ''}</div>`;
}
const pLabel = document.createElement('div'); pLabel.className = 'lbl'; $('#labels').appendChild(pLabel);
let kills = 0, toastT = 0;
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 2200); }
const v3 = new THREE.Vector3();
function project(x, y, z) { v3.set(x, y, z).project(camera); return { x: (v3.x + 1) / 2 * W, y: (1 - v3.y) / 2 * H, vis: v3.z < 1 }; }
const dmgs = [];
function dmgText(x, y, z, txt, col) { const el = document.createElement('div'); el.className = 'dmg'; el.textContent = txt; el.style.color = col || '#fff'; $('#labels').appendChild(el); dmgs.push({ el, x, y, z, t: 0 }); }

// ---------- combat ----------
let shake = 0;
function hurtEnemy(e, d, kb) {
  if (e.dead) return;
  e.hp -= d; e.flash = .12; dmgText(e.x, 2.4 * (e.kind === 'giant' ? 1.9 : 1), e.z, d, d > 20 ? '#ffd84a' : '#fff');
  emit(e.x, 1.1, e.z, { n: 10, color: [.6, .9, .6], size: 14, life: .5, speed: 3 });
  if (kb && e.kind !== 'giant') { e.kx += kb.x; e.kz += kb.z; }
  if (e.hp <= 0) {
    e.dead = .001; kills++;
    emit(e.x, 1, e.z, { n: e.kind === 'giant' ? 260 : 70, color: e.kind === 'giant' ? [1, .8, .4] : [.5, 1, .7], size: 22, life: 1.1, speed: e.kind === 'giant' ? 6 : 4 });
    if (e.kind === 'giant') { shake = .6; toast('The Hunebed Giant crumbles'); }
  }
}
function hurtPlayer(d, src) {
  if (player.dead) return;
  player.hp -= d; flash(player.h, .9); setTimeout(() => flash(player.h, 0), 120); shake = Math.max(shake, .25);
  dmgText(player.x, 2.3, player.z, '-' + d, '#ff6a6a');
  if (player.hp <= 0) { player.dead = true; toast('Drowned by ' + src + '. Rising again…'); emit(player.x, 1, player.z, { n: 120, color: [1, .5, .3], size: 20, life: 1.2, speed: 3 });
    setTimeout(() => { player.dead = false; player.hp = player.maxHp; player.x = 0; player.z = 6; }, 2200); }
}
function swing() {
  if (player.dead || now - player.swingT < .45) return;
  player.swingT = now; player.swingHit = false;
}
function nearestEnemy(maxD) { let best = null, bd = maxD; for (const e of enemies) { if (e.dead || e.rise < 1) continue; const d = Math.hypot(e.x - player.x, e.z - player.z); if (d < bd) { bd = d; best = e; } } return best; }
function castBolt() {
  if (player.dead || now < player.cd.bolt || player.mp < 6) return;
  player.cd.bolt = now + .5; player.mp -= 6;
  const t = aimEnemy || nearestEnemy(16);
  const dir = t ? new THREE.Vector2(t.x - player.x, t.z - player.z).normalize() : new THREE.Vector2(Math.sin(player.face), Math.cos(player.face));
  player.face = Math.atan2(dir.x, dir.y);
  bolts.push({ x: player.x + dir.x * .6, y: 1.5, z: player.z + dir.y * .6, vx: dir.x * 11, vz: dir.y * 11, t: 0, target: t });
}
function sweep() {
  if (player.dead || now < player.cd.sweep || player.mp < 15) return;
  player.cd.sweep = now + 2.5; player.mp -= 15; player.swingT = now; player.swingHit = true; shake = .3;
  ring(player.x, player.z, .5, 0xffcf7a, .45, 7);
  for (let k = 0; k < 90; k++) { const a = k / 90 * Math.PI * 2; emit(player.x + Math.cos(a) * .6, .5, player.z + Math.sin(a) * .6, { n: 1, color: [1, .75, .35], size: 18, life: .45, speed: .1, vx: Math.cos(a) * 7, vz: Math.sin(a) * 7, vy: .5, drag: 3 }); }
  for (const e of enemies) { if (e.dead || e.rise < 1) continue; const dx = e.x - player.x, dz = e.z - player.z, d = Math.hypot(dx, dz); if (d < 3.2 + e.r) hurtEnemy(e, 22 + Math.floor(R() * 10), { x: dx / d * 3, z: dz / d * 3 }); }
}

// ---------- input ----------
const keys = new Set(); let moveTarget = null, chase = null, aimEnemy = null, mouseDown = false;
addEventListener('keydown', e => {
  if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  keys.add(e.code);
  if (e.code === 'Space') swing();
  if (e.code === 'Digit1') castBolt();
  if (e.code === 'Digit2') sweep();
  if (e.code === 'Tab') toggleAscii();
  if (e.code === 'BracketLeft') { cellAdj--; resize(); }
  if (e.code === 'BracketRight') { cellAdj++; resize(); }
});
addEventListener('keyup', e => keys.delete(e.code));
// zoom: mouse wheel, - / = keys, or pinch
let zoom = 1, zoomT = 1;
const setZoom = z => { zoomT = clamp(z, .55, 1.6); };
addEventListener('wheel', e => { e.preventDefault(); setZoom(zoomT * (e.deltaY > 0 ? 1.1 : 1 / 1.1)); }, { passive: false });
addEventListener('keydown', e => { if (e.code === 'Minus') setZoom(zoomT * 1.15); if (e.code === 'Equal') setZoom(zoomT / 1.15); });
const touches = new Map(); let pinch0 = 0, pinchZ = 1;
addEventListener('pointerdown', e => { if (e.pointerType !== 'touch') return; touches.set(e.pointerId, e); if (touches.size === 2) { const [a, b] = [...touches.values()]; pinch0 = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); pinchZ = zoomT; } });
addEventListener('pointermove', e => { if (!touches.has(e.pointerId)) return; touches.set(e.pointerId, e); if (touches.size === 2 && pinch0) { const [a, b] = [...touches.values()]; setZoom(pinchZ * pinch0 / Math.max(20, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY))); moveTarget = null; } });
const tEnd = e => { touches.delete(e.pointerId); if (touches.size < 2) pinch0 = 0; };
addEventListener('pointerup', tEnd); addEventListener('pointercancel', tEnd);
addEventListener('blur', () => keys.clear());
function toggleAscii() { asciiOn = !asciiOn; toast(asciiOn ? 'ASCII on' : 'ASCII off: the 3D scene underneath'); }
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
function pick(ev) {
  ndc.set(ev.clientX / W * 2 - 1, -(ev.clientY / H) * 2 + 1); ray.setFromCamera(ndc, camera);
  for (const e of enemies) { if (e.dead || e.rise < 1) continue; if (ray.intersectObject(e.h.g, true).length) return { e }; }
  const hit = ray.intersectObject(window.__ground, false)[0];
  return hit ? { p: hit.point } : null;
}
const cv = renderer.domElement;
cv.addEventListener('pointerdown', ev => { mouseDown = true; cv.setPointerCapture(ev.pointerId); const p = pick(ev); if (!p) return; if (p.e) { chase = p.e; moveTarget = null; } else { chase = null; moveTarget = p.p; } });
cv.addEventListener('pointermove', ev => { const p = pick(ev); aimEnemy = p && p.e ? p.e : null; if (mouseDown && p && p.p && !chase) moveTarget = p.p; });
const up = () => { mouseDown = false; }; cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
cv.addEventListener('contextmenu', e => e.preventDefault());
document.querySelectorAll('#bar [data-a]').forEach(b => b.addEventListener('pointerdown', ev => { ev.preventDefault(); ({ swing, bolt: castBolt, sweep, ascii: toggleAscii })[b.dataset.a](); }));

// ---------- update ----------
let now = 0, last = performance.now(), fpsT = 0, frames = 0, fps = 0;
function collide(o, r) {
  for (const b of blockers) { const dx = o.x - b.x, dz = o.z - b.z, d = Math.hypot(dx, dz), m = b.r + r; if (d < m && d > 1e-4) { o.x = b.x + dx / d * m; o.z = b.z + dz / d * m; } }
  const lim = SIZE / 2 - 6; o.x = clamp(o.x, -lim, lim); o.z = clamp(o.z, -lim, lim);
}
function update(dt) {
  uTime.value = now;
  // player movement
  let mx = 0, mz = 0;
  if (!player.dead) {
    if (keys.has('KeyW') || keys.has('ArrowUp')) mz--; if (keys.has('KeyS') || keys.has('ArrowDown')) mz++;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) mx--; if (keys.has('KeyD') || keys.has('ArrowRight')) mx++;
    if (mx || mz) { moveTarget = null; chase = null; }
    if (chase) { if (chase.dead) chase = null; else { const dx = chase.x - player.x, dz = chase.z - player.z, d = Math.hypot(dx, dz); if (d > 1.5 + chase.r) { mx = dx / d; mz = dz / d; } else { player.face = Math.atan2(dx, dz); swing(); } } }
    else if (moveTarget) { const dx = moveTarget.x - player.x, dz = moveTarget.z - player.z, d = Math.hypot(dx, dz); if (d < .2) moveTarget = null; else { mx = dx / d; mz = dz / d; } }
  }
  const ml = Math.hypot(mx, mz), wet = heightAt(player.x, player.z) < WL;
  const spd = ml ? 4.4 * (wet ? .55 : 1) : 0;
  if (ml) { player.x += mx / ml * spd * dt; player.z += mz / ml * spd * dt; player.face = Math.atan2(mx, mz); if (wet && R() < dt * 14) emit(player.x, WL + .05, player.z, { n: 4, color: [.4, .6, .7], size: 10, life: .5, speed: 1.2, grav: 6 }); }
  collide(player, .4);
  const py = Math.max(heightAt(player.x, player.z), WL - .35);
  const hg = player.h.g; hg.position.set(player.x, py, player.z); hg.visible = !player.dead;
  hg.rotation.y = lerpAngle(hg.rotation.y, player.face, Math.min(1, dt * 14));
  const sk = (now - player.swingT) / .3;
  animate(player.h, spd, dt, sk >= 0 && sk < 1 ? sk : 0);
  if (sk > .45 && !player.swingHit && !player.dead) {
    player.swingHit = true;
    const fx = Math.sin(player.face), fz = Math.cos(player.face);
    for (const e of enemies) { if (e.dead || e.rise < 1) continue; const dx = e.x - player.x, dz = e.z - player.z, d = Math.hypot(dx, dz); if (d < 1.9 + e.r && (dx * fx + dz * fz) / (d || 1) > .2) hurtEnemy(e, 12 + Math.floor(R() * 8), { x: dx / d * 2, z: dz / d * 2 }); }
    emit(player.x + fx * 1.2, 1, player.z + fz * 1.2, { n: 14, color: [1, .85, .5], size: 12, life: .3, speed: 3 });
  }
  player.hp = Math.min(player.maxHp, player.hp + 2 * dt); player.mp = Math.min(player.maxMp, player.mp + 4 * dt);
  uPlayer.value.set(player.x, py, player.z);
  pRing.position.set(player.x, py + .06, player.z); pRing.visible = !player.dead; pRing.material.opacity = .6 + Math.sin(now * 3) * .2;
  const lw = player.h.g.userData.lantern.getWorldPosition(v3);
  lantern.position.set(lw.x, lw.y + .1, lw.z); lantern.intensity = player.dead ? 0 : 20 + Math.sin(now * 13) * 1.5 + R() * 2;
  // enemies
  for (let i = enemies.length - 1; i >= 0; i--) {
    const e = enemies[i], giant = e.kind === 'giant';
    if (e.dead) { e.dead += dt; if (e.h.ghost) { e.h.g.position.y += dt * 2; e.h.mats[0].opacity = Math.max(0, .6 - e.dead); e.h.g.scale.setScalar(1.3 + e.dead); } else { e.h.g.position.y -= dt * 1.2; e.h.g.rotation.z += dt * .8; } if (e.dead > 1.2) { scene.remove(e.h.g); e.label.remove(); enemies.splice(i, 1); } continue; }
    if (e.rise < 1) { e.rise = Math.min(1, e.rise + dt * .5); if (e.kind !== 'ghost' && R() < dt * 20) emit(e.x, WL, e.z, { n: 3, color: [.3, .5, .6], size: 10, life: .6, speed: 1.5, grav: 5 }); }
    const dx = player.x - e.x, dz = player.z - e.z, d = Math.hypot(dx, dz);
    let spd = 0;
    if (e.rise >= 1 && !player.dead && d < 16) {
      e.face = Math.atan2(dx, dz);
      if (giant && d < 3.4 && now > e.slamCd) {
        e.slamCd = now + 4.5; e.atkT = now + 1.1; ring(e.x, e.z, 3.2, 0xff5030, 1.1, 0); ring(e.x, e.z, 1.6, 0xff5030, 1.1, 0);
        const ex = e.x, ez = e.z;
        setTimeout(() => { if (e.dead) return; shake = .5; emit(ex, .3, ez, { n: 160, color: [.7, .65, .5], size: 18, life: .8, speed: 6, up: .4 }); if (Math.hypot(player.x - ex, player.z - ez) < 3.4) hurtPlayer(24, 'the Hunebed Giant'); }, 1100);
      } else if (d > 1.2 + e.r && now > e.atkT) spd = e.speed;
      else if (d <= 1.3 + e.r && now > e.cd && !giant) { e.cd = now + 1.3; e.atkT = now + .3; const gh = e.kind === 'ghost'; setTimeout(() => { if (!e.dead && Math.hypot(player.x - e.x, player.z - e.z) < 1.8 + e.r) { hurtPlayer(gh ? 5 + Math.floor(R() * 4) : 6 + Math.floor(R() * 4), gh ? 'a Polderspook' : 'a Drowned One'); if (gh) emit(player.x, 1.2, player.z, { n: 40, color: [.6, .85, 1], size: 14, life: .7, speed: 2.5 }); } }, 280); }
    }
    if (spd) { const wob = e.kind === 'ghost' ? Math.sin(now * 2.3 + e.h.phase) * .9 : 0; e.x += (dx / d - dz / d * wob) * spd * dt; e.z += (dz / d + dx / d * wob) * spd * dt; }
    e.x += e.kx * dt * 4; e.z += e.kz * dt * 4; e.kx *= Math.max(0, 1 - dt * 6); e.kz *= Math.max(0, 1 - dt * 6);
    if (e.kind !== 'ghost') collide(e, e.r);
    else if (R() < dt * 6) emit(e.x, 1 + R() * .6, e.z, { n: 1, color: [.55, .8, 1], size: 9, life: .9, speed: .3, vy: .4 });
    for (const o of enemies) if (o !== e && !o.dead) { const ox = e.x - o.x, oz = e.z - o.z, od = Math.hypot(ox, oz), m = e.r + o.r; if (od < m && od > 1e-4) { e.x += ox / od * (m - od) * .5; e.z += oz / od * (m - od) * .5; } }
    const ey = e.kind === 'ghost' ? Math.max(heightAt(e.x, e.z), WL) + .25 : Math.max(heightAt(e.x, e.z), WL - .4) - (1 - e.rise) * 2.2;
    e.h.g.position.set(e.x, ey, e.z); e.h.g.rotation.y = lerpAngle(e.h.g.rotation.y, e.face, Math.min(1, dt * 8));
    const ak = e.atkT > now - .35 && e.atkT < now + 1.2 ? clamp(1 - (e.atkT - now) / (giant ? 1.1 : .3), 0, 1) : 0;
    animate(e.h, spd, dt, ak);
    if (e.kind === 'ghost' && e.rise < 1) e.h.mats[0].opacity *= e.rise;
    if (e.flash > 0) { e.flash -= dt; flash(e.h, e.flash > 0 ? .9 : 0); }
  }
  if (!enemies.some(e => !e.dead) && !update.waveT) { update.waveT = now + 4; toast('The bog stirs again…'); }
  if (update.waveT && now > update.waveT) { update.waveT = 0; spawnWave(); }
  // wisps
  for (const w of wisps) {
    if (now > w.t) { const a = R() * 6.28; w.vx = Math.cos(a) * .9; w.vz = Math.sin(a) * .9; w.t = now + 2 + R() * 3; }
    const dx = player.x - w.x, dz = player.z - w.z, d = Math.hypot(dx, dz);
    if (d < 8 && d > 3) { w.vx += dx / d * dt * .6; w.vz += dz / d * dt * .6; }
    w.x += w.vx * dt; w.z += w.vz * dt;
    w.l.position.set(w.x, Math.max(heightAt(w.x, w.z), WL) + 1.2 + Math.sin(now * 2 + w.ph) * .25, w.z);
    w.l.intensity = 4 + Math.sin(now * 3 + w.ph) * 1.2;
    if (R() < dt * 8) emit(w.l.position.x, w.l.position.y, w.l.position.z, { n: 1, color: [.5, 1, .75], size: 8, life: 1, speed: .3, vy: .3 });
  }
  // bolts
  let bl = null;
  for (let i = bolts.length - 1; i >= 0; i--) {
    const b = bolts[i]; b.t += dt;
    if (b.target && !b.target.dead) { const dx = b.target.x - b.x, dz = b.target.z - b.z, d = Math.hypot(dx, dz); b.vx = lerp(b.vx, dx / d * 12, dt * 6); b.vz = lerp(b.vz, dz / d * 12, dt * 6); }
    b.x += b.vx * dt; b.z += b.vz * dt;
    emit(b.x, b.y, b.z, { n: 4, color: [.55, 1, .8], size: 16, life: .35, speed: .6 });
    let hit = b.t > 1.6;
    for (const e of enemies) { if (e.dead || e.rise < 1) continue; if (Math.hypot(e.x - b.x, e.z - b.z) < e.r + .4) { hurtEnemy(e, 16 + Math.floor(R() * 8), { x: b.vx * .15, z: b.vz * .15 }); hit = true; break; } }
    if (hit) { emit(b.x, b.y, b.z, { n: 50, color: [.6, 1, .85], size: 18, life: .6, speed: 4 }); bolts.splice(i, 1); } else bl = b;
  }
  if (bl) { boltLight.position.set(bl.x, bl.y, bl.z); boltLight.intensity = 8; } else boltLight.intensity = 0;
  // ambient spores
  if (R() < dt * 30) { const a = R() * 6.28, r = 2 + R() * 12; const x = player.x + Math.cos(a) * r, z = player.z + Math.sin(a) * r; emit(x, Math.max(heightAt(x, z), WL) + .3 + R() * 1.5, z, { n: 1, color: [.85, .95, .8], size: 5, life: 2.5, speed: .15, vy: .15, drag: 0 }); }
  // particles
  let n = 0;
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i]; p.t += dt; if (p.t > p.life) { parts[i] = parts[parts.length - 1]; parts.pop(); continue; }
    const f = Math.max(0, 1 - p.drag * dt); p.vx *= f; p.vz *= f; p.vy = p.vy * f - p.grav * dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
  }
  for (const p of parts) { const k = 1 - p.t / p.life; pPos[n * 3] = p.x; pPos[n * 3 + 1] = p.y; pPos[n * 3 + 2] = p.z; pCol[n * 3] = p.c[0] * k; pCol[n * 3 + 1] = p.c[1] * k; pCol[n * 3 + 2] = p.c[2] * k; pSize[n] = p.size; n++; }
  pGeo.setDrawRange(0, n); pGeo.attributes.position.needsUpdate = pGeo.attributes.color.needsUpdate = pGeo.attributes.size.needsUpdate = true;
  pMat.uniforms.scale.value = (asciiOn ? rows * SY : H * dpr) / 30;
  // rings
  for (let i = rings.length - 1; i >= 0; i--) { const r = rings[i]; r.t += dt; const k = r.t / r.dur; if (k >= 1) { scene.remove(r.m); rings.splice(i, 1); continue; } if (r.grow) r.m.scale.setScalar(1 + k * r.grow); r.m.material.opacity = r.grow ? 1 - k : .5 + Math.sin(now * 20) * .3 + k * .2; }
  // camera
  const cx = player.x + (R() - .5) * shake, cz = player.z + (R() - .5) * shake; shake = Math.max(0, shake - dt * 1.5);
  zoom = lerp(zoom, zoomT, Math.min(1, dt * 8));
  const CH = 25 * zoom, CB = 12.5 * zoom;
  camera.position.set(lerp(camera.position.x, cx, Math.min(1, dt * 5)), py + CH, lerp(camera.position.z, cz + CB, Math.min(1, dt * 5)));
  camera.lookAt(camera.position.x, py + .6, camera.position.z - CB);
  moon.position.set(player.x - 10, 22, player.z + 6); moon.target.position.set(player.x, 0, player.z);
}
function lerpAngle(a, b, t) { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return a + d * t; }

// ---------- render ----------
function renderReflection() {
  camera.updateMatrixWorld();
  mirrorCam.position.set(camera.position.x, 2 * WL - camera.position.y, camera.position.z);
  const look = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).add(camera.position);
  look.y = 2 * WL - look.y; mirrorCam.up.set(0, -1, 0); mirrorCam.lookAt(look);
  mirrorCam.projectionMatrix.copy(camera.projectionMatrix); mirrorCam.updateMatrixWorld();
  reflMatrix.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(mirrorCam.projectionMatrix).multiply(mirrorCam.matrixWorldInverse);
  for (const w of waters) w.visible = false; grass.visible = reeds.visible = false;
  renderer.setRenderTarget(rtRefl); renderer.render(scene, mirrorCam);
  for (const w of waters) w.visible = true; grass.visible = reeds.visible = true;
}
function hud() {
  $('#party').innerHTML = frameHTML(player.name, player.hp, player.maxHp, player.mp, player.maxMp, `<b style="margin-left:0">11 · ${kills} kills</b>`) +
    frameHTML('Moeder Aaltje', 244, 244, 556, 556) + frameHTML('Stroper Jelte', 186, 210, 33, 53);
  const pp = project(player.x, 2.25, player.z); pLabel.style.left = pp.x + 'px'; pLabel.style.top = pp.y + 'px'; pLabel.textContent = player.name; pLabel.style.display = player.dead ? 'none' : '';
  for (const e of enemies) {
    const p = project(e.x, e.kind === 'giant' ? 4.6 : 2.2, e.z);
    e.label.style.left = p.x + 'px'; e.label.style.top = p.y + 'px'; e.label.style.display = p.vis && !e.dead && e.rise > .8 && Math.hypot(e.x - player.x, e.z - player.z) < 18 ? '' : 'none';
    e.label.querySelector('i').style.width = Math.max(0, e.hp / e.maxHp * 100) + '%';
  }
  document.querySelectorAll('#bar [data-a="bolt"] .cd, #bar [data-a="sweep"] .cd').forEach(el => { const k = el.parentElement.dataset.a; const tot = k === 'bolt' ? .5 : 2.5; el.style.height = clamp((player.cd[k] - now) / tot, 0, 1) * 100 + '%'; });
  $('#stats').textContent = `FPS ${fps} · ${cols}×${rows} glyphs`;
}
// auto quality: on slow devices thin the grass, then drop the reflection pass, then shadows
let slow = 0, qLevel = 0, reflOn = true;
const grassFull = grass.count;
function autoQuality() {
  if (now < 3) return;
  slow = fps < 32 ? slow + 1 : Math.max(0, slow - 1);
  if (slow < 5 || qLevel >= 3) return;
  slow = 0; qLevel++;
  if (qLevel === 1) grass.count = Math.floor(grassFull * .55);
  if (qLevel === 2) { reflOn = false; renderer.setRenderTarget(rtRefl); renderer.clear(); }
  if (qLevel === 3) { grass.count = Math.floor(grassFull * .3); moon.castShadow = false; }
}
function frame() {
  const t = performance.now(), dt = Math.min(.05, (t - last) / 1000); last = t; now += dt;
  frames++; if (t - fpsT > 500) { fps = Math.round(frames * 1000 / (t - fpsT)); frames = 0; fpsT = t; autoQuality(); }
  update(dt);
  for (let i = dmgs.length - 1; i >= 0; i--) { const d = dmgs[i]; d.t += dt; if (d.t > .9) { d.el.remove(); dmgs.splice(i, 1); continue; } const p = project(d.x, d.y + d.t * 1.2, d.z); d.el.style.left = p.x + 'px'; d.el.style.top = p.y + 'px'; d.el.style.opacity = 1 - d.t * d.t; }
  if (reflOn) renderReflection();
  if (asciiOn) {
    renderer.setRenderTarget(rtScene); renderer.render(scene, camera);
    renderer.setRenderTarget(rtCells); renderer.render(cellScene, postCam);
    renderer.setRenderTarget(null); renderer.render(glyphScene, postCam);
  } else { renderer.setRenderTarget(null); renderer.render(scene, camera); }
  hud();
  requestAnimationFrame(frame);
}
camera.position.set(player.x, 25, player.z + 12.5);
toast('POLDERGEIST');
requestAnimationFrame(frame);
window.__v3 = { player, enemies, swing, castBolt, sweep, toggleAscii, get fps() { return fps; } };
