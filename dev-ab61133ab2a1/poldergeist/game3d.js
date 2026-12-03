/* POLDERGEIST: ASCII look test.
   A haunted polder is rendered as a real 3D scene (moonlight, shadows, wind in the grass, water
   reflections, spell lights), then a post-process turns every small screen cell into a glyph:
   thin lines become | / - \ along their direction, surfaces become a density ramp, particles
   become sparks (* + % #), and each glyph keeps the muted colour of what is under it. */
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
function pondDepth(x, z) { let d = 0; for (const p of PONDS) { const a = Math.atan2(z - p.z, x - p.x), rr = p.r * (1 + Math.sin(a * 3 + p.x) * .22 + Math.sin(a * 5 + p.z) * .12 + Math.sin(a * 9 + p.r) * .05); const k = Math.hypot(x - p.x, z - p.z) / rr; if (k < 1.25) d = Math.max(d, (1.25 - k) / 1.25); } return d; }
function heightAt(x, z) { return fbm(x * .05 + 10, z * .05) * .7 - pondDepth(x, z) * 1.7; }
const pathZ = x => Math.sin(x * .07) * 7 + Math.sin(x * .19 + 1) * 2 + 1;
const pathD = (x, z) => Math.abs(z - pathZ(x));
const blockers = []; // {x,z,r}

// ---------- renderer ----------
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.domElement.id = 'gl'; document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x020306);
scene.fog = new THREE.FogExp2(0x0c1118, 0.008);
const camera = new THREE.PerspectiveCamera(38, 1, .5, 120);
const mirrorCam = new THREE.PerspectiveCamera(38, 1, .5, 120);

let W = 0, H = 0, dpr = 1, cw = 7, ch = 10, cols = 1, rows = 1, cellAdj = 0;
const SX = 4, SY = 6; // scene pixels sampled per glyph cell
const rtScene = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: true, type: THREE.HalfFloatType });
const rtRefl = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: true, type: THREE.HalfFloatType });
const rtSpark = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false, type: THREE.HalfFloatType });
const rtEnt = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: true });
const entMat = new THREE.MeshBasicMaterial({ color: 0xff0000 }), heroMat = new THREE.MeshBasicMaterial({ color: 0x00ff00 });
const markEntity = g => g.traverse(o => o.layers.enable(2));
const rtCells = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false, type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
let cellMat = null, glyphMat = null;
function resize() {
  dpr = Math.min(2, window.devicePixelRatio || 1); W = innerWidth; H = innerHeight;
  renderer.setPixelRatio(dpr); renderer.setSize(W, H);
  cw = clamp(Math.round(Math.min(W, H) * dpr / 135) + cellAdj, 4, 16); ch = Math.round(cw * 1.45);
  cols = Math.ceil(W * dpr / cw); rows = Math.ceil(H * dpr / ch);
  rtScene.setSize(cols * SX, rows * SY); rtSpark.setSize(cols * SX, rows * SY); rtEnt.setSize(cols * SX, rows * SY); rtRefl.setSize(Math.ceil(cols * SX / 2), Math.ceil(rows * SY / 2)); rtCells.setSize(cols, rows);
  camera.aspect = mirrorCam.aspect = (cols * cw) / (rows * ch); camera.updateProjectionMatrix(); mirrorCam.updateProjectionMatrix();
  if (glyphMat) {
    cellMat.uniforms.sres.value.set(cols * SX, rows * SY);
    glyphMat.uniforms.cres.value.set(cols, rows); glyphMat.uniforms.csz.value.set(cw, ch);
    glyphMat.uniforms.tFont.value.dispose(); glyphMat.uniforms.tFont.value = fontAtlas();
  }
}

// ---------- lights ----------
const hemi = new THREE.HemisphereLight(0x7a8cae, 0x2a2418, 2.6); scene.add(hemi);
const moon = new THREE.DirectionalLight(0xa8bcdc, 3.2);
moon.castShadow = true; moon.shadow.mapSize.set(2048, 2048);
Object.assign(moon.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 1, far: 90 });
moon.shadow.bias = -0.0005; scene.add(moon, moon.target);
const lantern = new THREE.PointLight(0xffa050, 19, 15, 1.35); scene.add(lantern);

// ---------- ground ----------
{
  const g = new THREE.PlaneGeometry(SIZE, SIZE, 192, 192); g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position, cols = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), h = heightAt(x, z); pos.setY(i, h);
    const moss = fbm(x * .09 + 3, z * .09 - 7), wet = pondDepth(x, z), sp = .6 + vnoise(x * 1.7, z * 1.7) * .5 + hash2(x * 3.1, z * 2.7) * .35;
    const c = new THREE.Color().setRGB(lerp(.05, .035, moss), lerp(.05, .07, moss), lerp(.04, .035, moss)).multiplyScalar(sp * (1 - wet * .8));
    const pd = pathD(x, z);
    if (pd < 2.2) { const k = clamp((2.2 - pd) / .8, 0, 1), g = .09 + hash2(x * 5.3, z * 4.9) * .09; c.lerp(new THREE.Color(g, g * .96, g * .9), k); }
    cols.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3)); g.computeVertexNormals();
  const ground = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }));
  ground.receiveShadow = true; ground.name = 'ground'; scene.add(ground);
  window.__ground = ground;
}

// ---------- grass (instanced, wind + pushed aside by the player) ----------
const uTime = { value: 0 }, uPlayer = { value: new THREE.Vector3() };
const uFlat = { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, 0, -99)) }; let flatI = 0;
function flattenGrass(x, z, r) { uFlat.value[flatI++ % 8].set(x, z, r, now); }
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
    sh.uniforms.uTime = uTime; sh.uniforms.uPlayer = uPlayer; sh.uniforms.uFlat = uFlat;
    sh.vertexShader = 'uniform float uTime; uniform vec3 uPlayer; uniform vec4 uFlat[8];\n' + sh.vertexShader.replace('#include <project_vertex>', `
      vec4 mvPosition = vec4(transformed, 1.0);
      mvPosition = instanceMatrix * mvPosition;
      float hh = position.y;
      #if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )
      vColor.rgb *= mix(.18, 1.2, hh * hh);
      #endif
      vec2 dd = mvPosition.xz - uPlayer.xz; float dl = length(dd);
      float push = smoothstep(1.9, 0.0, dl);
      mvPosition.xz += normalize(dd + 0.0001) * push * hh * 0.9;
      mvPosition.y -= push * hh * 0.35;
      for (int k = 0; k < 8; k++) {
        vec4 f = uFlat[k]; float age = uTime - f.w; if (age < 0. || age > 3.) continue;
        vec2 fd = mvPosition.xz - f.xy; float fl = length(fd);
        float k2 = smoothstep(f.z, f.z * .3, fl) * (age < .12 ? age / .12 : 1. - smoothstep(1.2, 3., age));
        mvPosition.xz += normalize(fd + .0001) * k2 * hh * 1.1; mvPosition.y -= k2 * hh * .75;
      }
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
const grass = scatter(52000, bladeGeo(.055), (x, z) => pondDepth(x, z) < .05 && pathD(x, z) > 1.6 + R() * .8 && R() < .35 + fbm(x * .09 + 3, z * .09 - 7) * .9,
  (x, z, c) => { const k = R(); c.setRGB(lerp(.07, .15, k), lerp(.24, .42, k), lerp(.05, .09, k)); if (R() < .12) c.setRGB(.28, .27, .12); return { w: .8 + R() * .5, h: .45 + R() * .7 }; });
const reeds = scatter(5000, bladeGeo(.035), (x, z) => { const d = pondDepth(x, z); return d > 0 && d < .45; },
  (x, z, c) => { c.setRGB(.3, .32, .16); return { w: 1, h: 1.1 + R() * .9 }; });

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
function addGrave(x, z) {
  const g = new THREE.Group(), st = lam(0x5a626c), h = .8 + R() * .6;
  const slab = new THREE.Mesh(new THREE.BoxGeometry(.62, h, .16), st); slab.position.y = h / 2; g.add(slab);
  const top = new THREE.Mesh(new THREE.CylinderGeometry(.31, .31, .16, 12, 1, false, 0, Math.PI), st); top.rotation.set(Math.PI / 2, 0, Math.PI / 2); top.position.y = h; g.add(top);
  g.position.set(x, heightAt(x, z) - .05, z); g.rotation.set((R() - .5) * .25, (R() - .5) * .5, (R() - .5) * .25);
  g.traverse(o => { o.castShadow = o.receiveShadow = true; }); scene.add(g); blockers.push({ x, z, r: .4 });
}
function addBoulder(x, z, s) {
  const geo = new THREE.IcosahedronGeometry(1, 1), pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) { const k = .75 + hash2(pos.getX(i) * 7 + x, pos.getZ(i) * 7 + z) * .45; pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k * .7, pos.getZ(i) * k); }
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0x4e5258, flatShading: true }));
  m.scale.setScalar(s); m.position.set(x, heightAt(x, z) + s * .15, z); m.rotation.y = R() * 6;
  m.castShadow = m.receiveShadow = true; scene.add(m); blockers.push({ x, z, r: s * .9 });
}
for (let k = 0; k < 14; k++) { const x = -9 + (k % 5) * 1.7 + (R() - .5) * .5, z = -13 - Math.floor(k / 5) * 1.9 + (R() - .5) * .5; if (pathD(x, z) > 2) addGrave(x, z); }
for (let k = 0; k < 30; k++) { const x = (R() - .5) * 80, z = (R() - .5) * 80; if (pondDepth(x, z) < .1 && Math.hypot(x, z - 6) > 5) addBoulder(x, z, .35 + R() * R() * 1.4); }

// ---------- water with planar reflection ----------
const reflMatrix = new THREE.Matrix4();
const FOAM_N = 256, foamData = new Uint8Array(FOAM_N * FOAM_N * 4);
for (let j = 0; j < FOAM_N; j++) for (let i = 0; i < FOAM_N; i++) {
  const x = (i / (FOAM_N - 1) - .5) * SIZE, z = (j / (FOAM_N - 1) - .5) * SIZE, h = heightAt(x, z);
  const v = pondDepth(x, z) > 0 ? clamp(1 - Math.abs(h - WL) / .16, 0, 1) : 0;
  foamData[(j * FOAM_N + i) * 4] = v * 255; foamData[(j * FOAM_N + i) * 4 + 3] = 255;
}
const foamTex = new THREE.DataTexture(foamData, FOAM_N, FOAM_N); foamTex.magFilter = foamTex.minFilter = THREE.LinearFilter; foamTex.needsUpdate = true;
const waterMat = new THREE.ShaderMaterial({
  uniforms: { tRefl: { value: rtRefl.texture }, tFoam: { value: foamTex }, size: { value: SIZE }, tm: { value: reflMatrix }, uTime, base: { value: new THREE.Color().setRGB(.012, .028, .07) } },
  vertexShader: `uniform mat4 tm; varying vec4 vR; varying vec3 vW;
    void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; vR = tm * w; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: `uniform sampler2D tRefl, tFoam; uniform float uTime, size; uniform vec3 base; varying vec4 vR; varying vec3 vW;
    void main(){
      vec2 uv = vR.xy / vR.w;
      vec2 rip = vec2(sin(vW.z*2.3 + uTime*1.4) + sin(vW.x*3.1 - uTime*1.1), cos(vW.x*2.7 + uTime*1.2)) * 0.006;
      vec3 r = texture2D(tRefl, uv + rip).rgb;
      float ph = vW.z * 2.2 + sin(vW.x * .8 + uTime * .5) * 1.3 + sin(vW.x * 2.3 - uTime * .7) * .3 - uTime * 1.1;
      float line = pow(1. - abs(sin(ph)), 10.);
      float patchy = smoothstep(.15, .75, sin(vW.x * 1.1 + uTime * .3 + vW.z * .4) * sin(vW.z * .7 - uTime * .25 + vW.x * .3) * .5 + .5);
      float fm = texture2D(tFoam, vW.xz / size + .5).r;
      float churn = .55 + .45 * sin(vW.x * 5.1 + vW.z * 3.7 + uTime * 2.3) * sin(vW.z * 4.3 - uTime * 1.7);
      float foam = smoothstep(.25, .9, fm * churn * 1.4);
      gl_FragColor = vec4(base + r * 0.8 + vec3(.35, .45, .6) * line * patchy * .55 + vec3(.01, .02, .05) * (.6 + .4 * sin(vW.x * 3. + vW.z * 2. + uTime)) + vec3(.75, .82, .9) * foam * .8, 1.0);
    }`
});
const waters = PONDS.map(p => { const m = new THREE.Mesh(new THREE.CircleGeometry(p.r * 1.7, 64), waterMat); m.rotation.x = -Math.PI / 2; m.position.set(p.x, WL, p.z); scene.add(m); return m; });

// ---------- characters ----------
function humanoid(o) {
  const g = new THREE.Group(), mats = [];
  const M = (c, extra) => { const m = new THREE.MeshLambertMaterial(Object.assign({ color: c }, extra)); m.emissive.set(c).multiplyScalar(o.glow ?? .08); m.userData.base = m.emissive.clone(); mats.push(m); return m; };
  const cap = (r, l, c) => new THREE.Mesh(new THREE.CapsuleGeometry(r, l, 3, 8), M(c));
  const hips = new THREE.Group(); hips.position.y = .95; g.add(hips);
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(.19, .24, .62, 9), M(o.coat)); torso.position.y = .33; hips.add(torso);
  const chest = new THREE.Mesh(new THREE.SphereGeometry(.24, 10, 8), M(o.coat)); chest.scale.set(1, .7, .75); chest.position.y = .58; hips.add(chest);
  if (o.skirt !== false) { const sk = new THREE.Mesh(new THREE.CylinderGeometry(.25, .38, .6, 10, 1, true), M(o.coat2 ?? o.coat, { side: THREE.DoubleSide })); sk.position.y = -.22; hips.add(sk); }
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(.25, .25, .07, 10), M(0x2a2018)); belt.position.y = .06; hips.add(belt);
  const neck = new THREE.Group(); neck.position.y = .74; hips.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(.14, 10, 8), M(o.skin)); head.scale.set(.92, 1.08, 1); head.position.y = .13; neck.add(head);
  if (o.hood) { const hood = new THREE.Mesh(new THREE.SphereGeometry(.19, 12, 8, 0, Math.PI * 2, 0, Math.PI * .64), M(o.hood)); hood.position.set(0, .15, -.025); hood.rotation.x = -.25; neck.add(hood);
    const drape = new THREE.Mesh(new THREE.CylinderGeometry(.17, .27, .22, 10, 1, true), M(o.hood, { side: THREE.DoubleSide })); drape.position.y = -.02; neck.add(drape); }
  for (const sx of [-1, 1]) { const sh = new THREE.Mesh(new THREE.SphereGeometry(.1, 8, 6), M(o.shoulder ?? o.coat)); sh.scale.set(1.2, .8, 1.1); sh.position.set(sx * .25, .62, 0); hips.add(sh); }
  const limb = (x, y, r, l, c, c2) => { const p = new THREE.Group(); p.position.set(x, y, 0); const m = cap(r, l, c); m.position.y = -l / 2 - r * .5; p.add(m);
    if (c2 !== undefined) { const f = cap(r * 1.1, .08, c2); f.position.set(0, -l - r * 1.2, .04); f.rotation.x = Math.PI / 2; p.add(f); } return p; };
  const legL = limb(-.11, 0, .075, .7, o.legs, o.boots ?? 0x1a1510), legR = limb(.11, 0, .075, .7, o.legs, o.boots ?? 0x1a1510);
  const armL = limb(-.29, .62, .058, .5, o.sleeve ?? o.coat), armR = limb(.29, .62, .058, .5, o.sleeve ?? o.coat);
  hips.add(legL, legR, armL, armR);
  let cape = null;
  if (o.cape) { cape = new THREE.Mesh(new THREE.PlaneGeometry(.5, 1.15, 1, 4), M(o.cape, { side: THREE.DoubleSide })); cape.geometry.translate(0, -.57, 0); cape.position.set(0, .66, -.2); cape.rotation.x = .12; hips.add(cape); }
  if (o.spade) {
    const sp = new THREE.Group(), wood = M(0x4a3420), iron = M(0x8a8a86);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(.025, .025, 1.3, 5), wood); handle.position.y = -.25; sp.add(handle);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(.22, .32, .025), iron); blade.position.y = -1.0; sp.add(blade);
    sp.position.set(0, -.55, .05); sp.rotation.x = .25; armR.add(sp); g.userData.spade = sp;
  }
  if (o.lantern) {
    const lb = new THREE.Mesh(new THREE.CylinderGeometry(.06, .07, .17, 6), new THREE.MeshBasicMaterial({ color: 0xffc070 }));
    lb.position.set(0, -.66, .08); armL.add(lb); g.userData.lantern = lb;
  }
  if (o.hunch) { torso.rotation.x = .35; chest.position.z = .1; neck.position.z = .2; neck.position.y = .66; armL.rotation.x = armR.rotation.x = -.9; }
  g.traverse(m => { m.castShadow = true; });
  g.scale.setScalar(o.scale || 1);
  return { g, hips, legL, legR, armL, armR, torso, cape, mats, phase: 0, hunch: !!o.hunch };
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
  h.hips.position.y = .95 + Math.abs(Math.cos(h.phase)) * .05 * Math.min(1, speed / 2);
  if (h.cape) h.cape.rotation.x = .12 + Math.min(1, speed / 3) * .55 + Math.sin(h.phase * 2) * .06;
}
function flash(h, k) { for (const m of h.mats) m.emissive.copy(m.userData.base).add(new THREE.Color(k, k * .9, k * .8)); }

const player = { iframe: 0, roll: 0, rollX: 0, rollZ: 0, x: 0, z: 6, vx: 0, vz: 0, face: 0, hp: 120, maxHp: 120, mp: 60, maxMp: 60, swingT: -9, swingHit: false, cd: { bolt: 0, sweep: 0, roll: 0 }, dead: false, name: 'Geert' };
player.h = humanoid({ skin: 0xc8a488, coat: 0x6a5c4a, coat2: 0x4e4436, hood: 0x3a3e46, shoulder: 0x7a7468, sleeve: 0x5a4e40, legs: 0x3a3228, cape: 0x8a2a22, spade: true, lantern: true, glow: .35, scale: 1.4 });
// pale ring under the player so he is easy to find in the grass
const pRing = new THREE.Mesh(new THREE.RingGeometry(.8, .88, 48), new THREE.MeshBasicMaterial({ color: 0xd8e0e8, transparent: true, opacity: .3, depthWrite: false, side: THREE.DoubleSide }));
pRing.rotation.x = -Math.PI / 2; scene.add(pRing);
scene.add(player.h.g); player.h.g.traverse(o => o.layers.enable(3));

const enemies = [];
function spawnEnemy(kind, x, z, rising) {
  const giant = kind === 'giant', ghost = kind === 'ghost';
  const h = ghost ? ghostMesh() : humanoid(giant ? { skin: 0x7a7870, coat: 0x6a685e, coat2: 0x55534a, shoulder: 0x84826f, legs: 0x5a5850, boots: 0x4a483f, scale: 2.4, glow: .1 } : { skin: 0x8aa494, coat: 0x2c3a33, coat2: 0x223029, hood: 0x26302b, legs: 0x26302b, hunch: true, glow: .2 });
  scene.add(h.g); markEntity(h.g);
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
const pts = new THREE.Points(pGeo, pMat); pts.frustumCulled = false; pts.layers.set(1); scene.add(pts); camera.layers.enable(1);
const parts = [];
function emit(x, y, z, o) {
  const n = o.n || 1;
  for (let k = 0; k < n && parts.length < MAXP; k++) {
    const a = R() * Math.PI * 2, e = (R() - .3) * Math.PI, sp = (o.speed || 2) * (.4 + R() * .8);
    parts.push({ x, y, z, vx: Math.cos(a) * Math.cos(e) * sp + (o.vx || 0), vy: Math.sin(e) * sp * (o.up ?? 1) + (o.vy || 0), vz: Math.sin(a) * Math.cos(e) * sp + (o.vz || 0),
      t: 0, life: o.life * (.6 + R() * .6), c: o.color, size: o.size * (.6 + R() * .8), grav: o.grav || 0, drag: o.drag ?? 2 });
  }
}

// ---------- soul orbs: drop on kill, fly to the player, restore HP/MP ----------
const orbs = [];
function dropOrbs(x, z, n) { for (let k = 0; k < n; k++) { const a = R() * 6.28, sp = 2 + R() * 3; orbs.push({ x, y: 1, z, vx: Math.cos(a) * sp, vy: 3 + R() * 2, vz: Math.sin(a) * sp, t: 0, mana: R() < .5 }); } }
function updateOrbs(dt) {
  for (let i = orbs.length - 1; i >= 0; i--) {
    const o = orbs[i]; o.t += dt;
    if (o.t < .45) { o.vy -= 9 * dt; o.x += o.vx * dt; o.y = Math.max(.4, o.y + o.vy * dt); o.z += o.vz * dt; o.vx *= .96; o.vz *= .96; }
    else { const dx = player.x - o.x, dy = 1.2 - o.y, dz = player.z - o.z, d = Math.hypot(dx, dy, dz), sp = 6 + o.t * 14; o.x += dx / d * sp * dt; o.y += dy / d * sp * dt; o.z += dz / d * sp * dt;
      if (d < .5) { SFX.orb(); if (o.mana) player.mp = Math.min(player.maxMp, player.mp + 4); else player.hp = Math.min(player.maxHp, player.hp + 3); emit(player.x, 1.2, player.z, { n: 6, color: o.mana ? [.5, .7, 1] : [1, .45, .4], size: 10, life: .3, speed: 2 }); orbs.splice(i, 1); continue; } }
    emit(o.x, o.y, o.z, { n: 1, color: o.mana ? [.45, .65, 1] : [1, .4, .35], size: 12, life: .25, speed: .2 });
  }
}

// ---------- corpses & scorch marks: remains that linger on the ground, then sink away ----------
const remains = [];
function addCorpse(e) {
  const giant = e.kind === 'giant', g = new THREE.Group(), col = giant ? 0x5a5850 : 0x2c3a33;
  const mat = new THREE.MeshLambertMaterial({ color: col, transparent: true, opacity: 1 });
  const n = giant ? 9 : 4;
  for (let k = 0; k < n; k++) {
    const m = new THREE.Mesh(giant ? new THREE.DodecahedronGeometry(.3 + R() * .35, 0) : new THREE.CapsuleGeometry(.09, .35 + R() * .3, 2, 6), mat);
    m.position.set((R() - .5) * (giant ? 2.4 : .9), .1, (R() - .5) * (giant ? 2.4 : .9)); m.rotation.set(Math.PI / 2 + (R() - .5), R() * 6, 0);
    m.castShadow = m.receiveShadow = true; g.add(m);
  }
  const pool = new THREE.Mesh(new THREE.CircleGeometry(giant ? 1.8 : .8, 20), new THREE.MeshBasicMaterial({ color: giant ? 0x1a1814 : 0x0c1a14, transparent: true, opacity: .8, depthWrite: false }));
  pool.rotation.x = -Math.PI / 2; pool.position.y = .03; g.add(pool);
  g.position.set(e.x, heightAt(e.x, e.z), e.z); scene.add(g);
  remains.push({ g, mats: [mat, pool.material], t: 0, life: giant ? 25 : 12 });
}
function scorch(x, z) {
  const m = new THREE.Mesh(new THREE.CircleGeometry(.9 + R() * .4, 16), new THREE.MeshBasicMaterial({ color: 0x050302, transparent: true, opacity: .85, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.set(x, Math.max(heightAt(x, z), WL) + .04, z); scene.add(m);
  const ember = new THREE.PointLight(0xff5a10, 4, 3, 2); ember.position.set(x, .4, z); scene.add(ember);
  remains.push({ g: m, mats: [m.material], t: 0, life: 6, ember, ex: x, ez: z });
}
function updateRemains(dt) {
  for (let i = remains.length - 1; i >= 0; i--) {
    const r = remains[i]; r.t += dt; const k = r.t / r.life;
    if (r.ember) { r.ember.intensity = Math.max(0, 4 * (1 - r.t / 2.5)) * (.8 + R() * .4); if (r.t < 2.5 && R() < dt * 8) emit(r.ex + (R() - .5), .2, r.ez + (R() - .5), { n: 1, color: [1, .4, .1], size: 7, life: .8, speed: .2, vy: .6 }); }
    if (k > .7) { const f = 1 - (k - .7) / .3; r.mats.forEach(m => m.opacity = Math.max(0, f) * (m.userData.o ??= m.opacity)); if (!r.ember) r.g.position.y -= dt * .15; }
    if (k >= 1) { scene.remove(r.g); if (r.ember) scene.remove(r.ember); remains.splice(i, 1); }
  }
}

// ---------- loot: drops with a light beam in its rarity colour, walk over / click to pick up ----------
const RARITY = [
  { n: 'Common', c: 0xd8d8d0, css: '#d8d8d0', glyph: [.85, .85, .8] },
  { n: 'Magic', c: 0x5a8aff, css: '#6a9aff', glyph: [.4, .6, 1] },
  { n: 'Rare', c: 0xffd84a, css: '#ffd84a', glyph: [1, .85, .3] },
  { n: 'Legendary', c: 0xff8a20, css: '#ff9a3a', glyph: [1, .55, .15] },
];
// ---------- items: slots, affixes, legendaries ----------
const SLOTS = { weapon: 'Weapon', offhand: 'Off-hand', head: 'Head', chest: 'Chest', feet: 'Feet', amulet: 'Amulet', ring: 'Ring' };
const BASES = [
  { n: 'Peat Spade', slot: 'weapon', g: '/', imp: { dmg: [4, 7] } },
  { n: 'Turf Cutter', slot: 'weapon', g: '\\', imp: { dmg: [5, 9] } },
  { n: 'Iron Flail', slot: 'weapon', g: '%', imp: { dmg: [6, 10] } },
  { n: 'Lantern', slot: 'offhand', g: 'ò', imp: { fire: [6, 12] } },
  { n: 'Dyke Shield', slot: 'offhand', g: ']', imp: { armor: [6, 12] } },
  { n: 'Wool Hood', slot: 'head', g: '^', imp: { armor: [3, 6] } },
  { n: 'Iron Kettle Hat', slot: 'head', g: 'n', imp: { armor: [5, 9] } },
  { n: 'Oilskin Coat', slot: 'chest', g: '[', imp: { armor: [6, 11] } },
  { n: 'Peat-cutter\'s Smock', slot: 'chest', g: '#', imp: { hp: [10, 18] } },
  { n: 'Clogs', slot: 'feet', g: 'u', imp: { speed: [3, 6] } },
  { n: 'Bone Charm', slot: 'amulet', g: '"', imp: { mp: [8, 15] } },
  { n: 'Moonwort Ring', slot: 'ring', g: 'o', imp: { crit: [2, 4] } },
];
const AFFIX = [
  { k: 'dmg', pre: 'Brutal', min: 3, max: 9 },
  { k: 'dmgPct', pre: 'Savage', min: 8, max: 25 },
  { k: 'fire', pre: 'Wisp-lit', min: 8, max: 25 },
  { k: 'hp', pre: 'Sturdy', min: 10, max: 35 },
  { k: 'mp', pre: 'Whispering', min: 8, max: 25 },
  { k: 'armor', pre: 'Peat-bound', min: 4, max: 14 },
  { k: 'crit', pre: 'Keen', min: 2, max: 8 },
  { k: 'speed', pre: 'Swift', min: 4, max: 12 },
  { k: 'regen', pre: 'Mossy', min: 1, max: 4 },
  { k: 'leech', pre: 'Drowned', min: 1, max: 4 },
  { k: 'gold', pre: 'Greedy', min: 10, max: 40 },
];
const SUFFIX = { dmg: 'of Breaking', dmgPct: 'of Slaughter', fire: 'of the Wisp', hp: 'of the Dyke', mp: 'of Whispers', armor: 'of the Peat', crit: 'of the Heron', speed: 'of the Wind', regen: 'of Moss', leech: 'of the Drowned', gold: 'of Greed' };
const STAT_TXT = { dmg: v => `+${v} Damage`, dmgPct: v => `+${v}% Damage`, fire: v => `+${v}% Fire Damage`, hp: v => `+${v} Life`, mp: v => `+${v} Mana`, armor: v => `+${v} Armour`,
  crit: v => `+${v}% Critical Chance`, speed: v => `+${v}% Movement Speed`, regen: v => `+${v} Life per Second`, leech: v => `${v}% Life Steal`, gold: v => `+${v}% Gold Found`, burn: () => 'Hits set enemies on fire', nova: () => 'Kills release a ghost-fire nova', thorns: () => 'Melee attackers take 12 damage' };
const LEGENDARIES = [
  { n: 'De Veenkoning\'s Crown', slot: 'head', g: 'W', stats: { armor: 14, hp: 40, crit: 6, nova: 1 } },
  { n: 'Lantern of the Last Dyke', slot: 'offhand', g: 'ò', stats: { fire: 45, mp: 20, burn: 1 } },
  { n: 'Witte Wief\'s Veil', slot: 'chest', g: '[', stats: { armor: 16, speed: 12, regen: 4, thorns: 1 } },
  { n: 'Spade of the First Cut', slot: 'weapon', g: '/', stats: { dmg: 14, dmgPct: 30, leech: 4 } },
];
const ri = (a, b) => a + Math.floor(R() * (b - a + 1));
let itemId = 1;
function makeItem(rar, ilvl = lvl) {
  if (rar === 3) { const L = LEGENDARIES[Math.floor(R() * LEGENDARIES.length)]; return { id: itemId++, name: L.n, slot: L.slot, g: L.g, rar, ilvl, stats: { ...L.stats } }; }
  const B = BASES[Math.floor(R() * BASES.length)], stats = {}, sc = 1 + (ilvl - 10) * .06;
  for (const k in B.imp) stats[k] = Math.round(ri(...B.imp[k]) * sc);
  const n = rar === 0 ? 0 : rar === 1 ? ri(1, 2) : ri(3, 4), pool = AFFIX.slice().sort(() => R() - .5).slice(0, n);
  for (const a of pool) stats[a.k] = (stats[a.k] || 0) + Math.max(1, Math.round(ri(a.min, a.max) * sc));
  let name = B.n;
  if (rar === 1) name = `${pool[0].pre} ${B.n}${pool[1] ? ' ' + SUFFIX[pool[1].k] : ''}`;
  if (rar === 2) { const A = ['Grim', 'Bog', 'Mist', 'Dread', 'Hollow', 'Night', 'Dyke', 'Ghost'], Z = ['bane', 'whisper', 'call', 'grip', 'song', 'ward', 'mark', 'fall']; name = `${A[ri(0, 7)]}${Z[ri(0, 7)]} ${B.n}`; }
  return { id: itemId++, name, slot: B.slot, g: B.g, rar, ilvl, stats };
}
const itemValue = it => Math.round((5 + Object.values(it.stats).reduce((a, b) => a + b, 0)) * [1, 2.5, 5, 12][it.rar]);
const drops = [];
let gold = 0;
function dropLoot(e) {
  const giant = e.kind === 'giant', n = giant ? 4 : R() < .55 ? 1 : 0;
  if (R() < .6) spawnDrop(e.x, e.z, -1, Math.floor(((giant ? 40 : 3) + R() * (giant ? 40 : 8)) * (1 + stats.gold / 100)));
  for (let k = 0; k < n; k++) {
    const r = R(), rar = giant ? (k === 0 ? 3 : r < .5 ? 2 : 1) : r < .03 ? 3 : r < .12 ? 2 : r < .38 ? 1 : 0;
    spawnDrop(e.x, e.z, rar, 0, makeItem(rar));
  }
}
function spawnDrop(x, z, rar, goldAmt, it) {
  const name = it && it.name;
  const isGold = rar < 0, info = isGold ? { c: 0xffd060, css: '#ffd060', glyph: [1, .8, .3] } : RARITY[rar];
  const g = new THREE.Group();
  const item = new THREE.Mesh(isGold ? new THREE.CylinderGeometry(.13, .13, .05, 10) : new THREE.OctahedronGeometry(.17, 0), new THREE.MeshLambertMaterial({ color: info.c, emissive: info.c, emissiveIntensity: .5 }));
  item.castShadow = true; g.add(item);
  let beam = null, light = null;
  if (!isGold && rar >= 1) {
    beam = new THREE.Mesh(new THREE.CylinderGeometry(.05, .2, 7, 8, 1, true), new THREE.MeshBasicMaterial({ color: info.c, transparent: true, opacity: .55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    beam.position.y = 3.5; g.add(beam);
    light = new THREE.PointLight(info.c, rar === 3 ? 9 : 5, 5, 1.6); light.position.y = .6; g.add(light);
  }
  const a = R() * 6.28, sp = 1.5 + R() * 2;
  const d = { g, item, beam, light, x, z, vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, y: 1.2, vy: 4.5, t: 0, rar, gold: goldAmt, name, it, info, landed: false };
  g.position.set(x, heightAt(x, z) + 1.2, z); scene.add(g);
  if (name) { d.label = document.createElement('div'); d.label.className = 'lbl loot'; d.label.style.color = info.css; d.label.textContent = name; $('#labels').appendChild(d.label); }
  drops.push(d);
}
function pickUp(d, i) {
  if (d.it && bag.filter(Boolean).length >= BAG_N) { if (!d.fullT || now - d.fullT > 3) { d.fullT = now; toast('Your bag is full (I)'); } return; }
  scene.remove(d.g); if (d.label) d.label.remove(); drops.splice(i, 1);
  if (d.it) { bag[bag.indexOf(null)] = d.it; renderInv(); save(); $('#invbtn').classList.add('new'); }
  if (d.rar < 0) { gold += d.gold; save(); log(`You pick up ${d.gold} gold.`, 'loot'); dmgText(player.x, 2.6, player.z, '+' + d.gold + 'g', '#ffd060'); SFX.orb(); }
  else { log(`You pick up ${d.name}.`, 'loot'); toastLoot(d); SFX.pickup(); buzz(15); emit(d.x, .8, d.z, { n: 30, color: d.info.glyph, size: 14, life: .6, speed: 3 }); }
}
function toastLoot(d) { const el = $('#lootmsg'); el.textContent = `${RARITY[d.rar].n}: ${d.name}` + (better(d.it) ? '  ▲' : ''); el.style.color = d.info.css; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
function updateDrops(dt) {
  for (let i = drops.length - 1; i >= 0; i--) {
    const d = drops[i]; d.t += dt;
    const gy = Math.max(heightAt(d.x, d.z), WL);
    if (!d.landed) {
      d.vy -= 14 * dt; d.x += d.vx * dt; d.z += d.vz * dt; d.y += d.vy * dt;
      if (d.y <= .25) { d.y = .25; d.landed = true; emit(d.x, gy + .2, d.z, { n: 10, color: d.info.glyph, size: 10, life: .4, speed: 2, up: .5 }); if (d.rar >= 1) SFX.loot(d.rar); }
    }
    d.g.position.set(d.x, gy + d.y + (d.landed ? Math.sin(now * 3 + i) * .06 : 0), d.z);
    d.item.rotation.y += dt * 2.2; d.item.rotation.x = d.rar < 0 ? Math.PI / 2 : 0;
    if (d.beam) d.beam.material.opacity = (.35 + Math.sin(now * 4 + i) * .15) * Math.min(1, d.t * 2);
    if (d.landed && d.rar >= 1 && R() < dt * (d.rar * 3)) emit(d.x + (R() - .5) * .4, gy + .3, d.z + (R() - .5) * .4, { n: 1, color: d.info.glyph, size: 8, life: 1.2, speed: .1, vy: 1.4 + d.rar * .4, drag: 0 });
    const pd = Math.hypot(d.x - player.x, d.z - player.z);
    if (d.landed && !player.dead && pd < (d.rar < 0 ? 1.6 : 1.1)) { pickUp(d, i); continue; }
    if (d.rar < 0 && d.landed && pd < 4) { d.x += (player.x - d.x) * dt * 3; d.z += (player.z - d.z) * dt * 3; }
    if (d.label) { const p = project(d.x, gy + .9, d.z); d.label.style.left = p.x + 'px'; d.label.style.top = p.y + 'px'; d.label.style.display = p.vis && pd < 20 ? '' : 'none'; }
  }
}

// ---------- character stats from level + equipment ----------
const BAG_N = 24, bag = Array(BAG_N).fill(null), gear = {};
const stats = { dmg: 0, dmgPct: 0, fire: 0, hp: 0, mp: 0, armor: 0, crit: 0, speed: 0, regen: 0, leech: 0, gold: 0, burn: 0, nova: 0, thorns: 0 };
function recalc() {
  for (const k in stats) stats[k] = 0;
  for (const s in gear) if (gear[s]) for (const k in gear[s].stats) stats[k] += gear[s].stats[k];
  const hpFrac = player.maxHp ? player.hp / player.maxHp : 1, mpFrac = player.maxMp ? player.mp / player.maxMp : 1;
  player.maxHp = 120 + (lvl - 11) * 10 + stats.hp; player.maxMp = 60 + (lvl - 11) * 4 + stats.mp;
  player.hp = Math.max(1, Math.round(player.maxHp * hpFrac)); player.mp = player.maxMp * mpFrac;
}
const dmgRoll = (lo, hi, fire) => Math.round((ri(lo, hi) + stats.dmg) * (1 + stats.dmgPct / 100) * (fire ? 1 + stats.fire / 100 : 1));
const reduce = d => Math.max(1, Math.round(d * 100 / (100 + stats.armor * 2.5)));
const better = it => { if (!it) return false; const cur = gear[it.slot]; return !cur || score(it) > score(cur); };
const score = it => Object.entries(it.stats).reduce((a, [k, v]) => a + v * ({ dmg: 3, dmgPct: 1.2, fire: .8, hp: .6, mp: .4, armor: 1, crit: 2.5, speed: 1.5, regen: 4, leech: 5, gold: .3 }[k] ?? 30), 0);

function tipHTML(it, cmp) {
  const st = Object.entries(it.stats).map(([k, v]) => `<div class="st">${STAT_TXT[k](v)}</div>`).join('');
  return `<div class="tn" style="color:${RARITY[it.rar].css}">${it.name}</div><div class="tt">${RARITY[it.rar].n} ${SLOTS[it.slot]} · item level ${it.ilvl}</div>${st}` +
    `<div class="tv">Sells for ${itemValue(it)} gold</div>` + (cmp ? `<div class="tc">Equipped: <span style="color:${RARITY[cmp.rar].css}">${cmp.name}</span></div>` : '');
}
function slotHTML(it, where, i) {
  if (!it) return `<div class="is empty" data-w="${where}" data-i="${i}">${where === 'gear' ? `<span class="sl">${SLOTS[i]}</span>` : ''}</div>`;
  const up = where === 'bag' && better(it) ? '<b class="up">▲</b>' : '';
  return `<div class="is r${it.rar}" data-w="${where}" data-i="${i}"><span class="g" style="color:${RARITY[it.rar].css}">${it.g}</span>${up}</div>`;
}
function renderInv() {
  const el = $('#inv'); if (!el) return;
  $('#gear').innerHTML = Object.keys(SLOTS).map(s => slotHTML(gear[s], 'gear', s)).join('');
  $('#bag').innerHTML = bag.map((it, i) => slotHTML(it, 'bag', i)).join('');
  $('#cstats').innerHTML = [
    ['Level', lvl], ['Life', `${Math.ceil(player.hp)} / ${player.maxHp}`], ['Mana', `${Math.floor(player.mp)} / ${player.maxMp}`],
    ['Spade', `${Math.round((12 + stats.dmg) * (1 + stats.dmgPct / 100))}–${Math.round((19 + stats.dmg) * (1 + stats.dmgPct / 100))}`],
    ['Lijkkaars', `${Math.round((16 + stats.dmg) * (1 + stats.dmgPct / 100) * (1 + stats.fire / 100))}–${Math.round((23 + stats.dmg) * (1 + stats.dmgPct / 100) * (1 + stats.fire / 100))}`],
    ['Armour', `${stats.armor} (−${Math.round(100 - 10000 / (100 + stats.armor * 2.5))}% dmg)`], ['Critical', `${15 + stats.crit}%`], ['Speed', `+${stats.speed}%`],
    ['Regen', `${2 + stats.regen}/s`], ['Life steal', `${stats.leech}%`], ['Gold', gold],
  ].map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('');
}
function equip(i) {
  const it = bag[i]; if (!it) return;
  const old = gear[it.slot]; gear[it.slot] = it; bag[i] = old || null;
  recalc(); renderInv(); save(); SFX.pickup(); log(`You equip ${it.name}.`, 'sys'); hideTip(); applyLook();
}
function unequip(s) { const it = gear[s]; if (!it) return; const fi = bag.indexOf(null); if (fi < 0) { toast('Your bag is full'); return; } bag[fi] = it; delete gear[s]; recalc(); renderInv(); save(); hideTip(); applyLook(); }
function sell(i) { const it = bag[i]; if (!it) return; gold += itemValue(it); bag[i] = null; log(`You salvage ${it.name} for ${itemValue(it)} gold.`, 'loot'); SFX.orb(); renderInv(); save(); hideTip(); }
function sellJunk() { let n = 0, g = 0; bag.forEach((it, i) => { if (it && it.rar === 0) { g += itemValue(it); bag[i] = null; n++; } }); gold += g; if (n) { log(`You salvage ${n} common items for ${g} gold.`, 'loot'); SFX.orb(); } renderInv(); save(); }
function showTip(it, x, y, where) {
  const t = $('#tip'); t.innerHTML = tipHTML(it, where === 'bag' ? gear[it.slot] : null) + `<div class="th">${where === 'bag' ? 'Click: equip · Right-click: salvage' : 'Click: take off'}</div>`;
  t.style.display = 'block'; const r = t.getBoundingClientRect();
  t.style.left = clamp(x + 14, 4, innerWidth - r.width - 4) + 'px'; t.style.top = clamp(y - r.height / 2, 4, innerHeight - r.height - 4) + 'px';
}
function hideTip() { $('#tip').style.display = 'none'; }
function toggleInv(force) { const el = $('#inv'), on = force ?? el.style.display !== 'grid'; el.style.display = on ? 'grid' : 'none'; if (on) { renderInv(); $('#invbtn').classList.remove('new'); } else hideTip(); }
// the hero's look follows the gear: legendary items tint the cape, an equipped lantern burns brighter
function applyLook() {
  const capeCol = gear.chest && gear.chest.rar === 3 ? 0xd8e0e8 : gear.weapon && gear.weapon.rar >= 2 ? 0x8a6a1a : 0x8a2a22;
  if (player.h.cape) { player.h.cape.material.color.set(capeCol); player.h.cape.material.userData.base.copy(new THREE.Color(capeCol).multiplyScalar(.35)); player.h.cape.material.emissive.copy(player.h.cape.material.userData.base); }
}
// save to this browser
function save() { try { localStorage.setItem('pg.save1', JSON.stringify({ lvl, xp, gold, kills, bag, gear, itemId })); } catch (e) {} }
function load() {
  try { const d = JSON.parse(localStorage.getItem('pg.save1')); if (!d) return false;
    lvl = d.lvl; xp = d.xp; gold = d.gold; kills = d.kills; itemId = d.itemId || 1; d.bag.forEach((it, i) => bag[i] = it); Object.assign(gear, d.gear); return true;
  } catch (e) { return false; }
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
const boltLights = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xff8a30, 0, 10, 1.3); scene.add(l); return l; });
const boom = new THREE.PointLight(0xffa040, 0, 14, 1.2); scene.add(boom); let boomT = 0;

// ---------- ASCII passes ----------
// pass 1 (one fragment per glyph cell): look at the 4x6 scene pixels under the cell and decide
//   - nothing lit            -> empty
//   - a thin bright line     -> | / - \ ~ ( )  along the line's own direction (structure tensor)
//   - a filled lit surface   -> density ramp . : - = c o O Q @
// pass 2 (full screen): stamp the chosen glyph from a pixel-exact font atlas in the cell's colour.
const GLYPHS = [' ', '.', ':', ';', 'c', 'o', 'O', '0', 'Q', '@', '|', '/', '\\', '~', '(', ')', '-', '*', '+', '%', '#', 'x', 'o'];
function fontAtlas() {
  const c = document.createElement('canvas'); c.width = cw * GLYPHS.length; c.height = ch;
  const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#fff'; g.font = `${Math.round(ch * .86)}px "DejaVu Sans Mono", Menlo, Consolas, monospace`; g.textAlign = 'center'; g.textBaseline = 'middle';
  GLYPHS.forEach((t, i) => g.fillText(t, i * cw + cw / 2, ch / 2 + ch * .04));
  const t = new THREE.CanvasTexture(c); t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false;
  return t;
}
cellMat = new THREE.ShaderMaterial({
  uniforms: { tScene: { value: rtScene.texture }, tSpark: { value: rtSpark.texture }, tEnt: { value: rtEnt.texture }, sres: { value: new THREE.Vector2(1, 1) }, uTime },
  vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `
    uniform sampler2D tScene, tSpark, tEnt; uniform vec2 sres; uniform float uTime;
    vec3 srgb(vec3 c){ return pow(max(c, 0.0), vec3(1.0/1.85)); }
    float lum(vec3 c){ return dot(c, vec3(.299,.587,.114)); }
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec2 cid = floor(gl_FragCoord.xy);
      vec3 csum = vec3(0.), spc = vec3(0.); float lsum = 0., mx = 0., mn = 9., spk = 0., ent = 0., hero = 0.;
      for (int j = 0; j < ${SY}; j++) for (int i = 0; i < ${SX}; i++) {
        vec3 c = srgb(texture2D(tScene, (cid * vec2(${SX}., ${SY}.) + vec2(float(i), float(j)) + .5) / sres).rgb);
        float l = lum(c); csum += c; lsum += l; mx = max(mx, l); mn = min(mn, l);
        vec3 sp = texture2D(tSpark, (cid * vec2(${SX}., ${SY}.) + vec2(float(i), float(j)) + .5) / sres).rgb;
        spc += sp; spk = max(spk, lum(sp));
        vec4 em = texture2D(tEnt, (cid * vec2(${SX}., ${SY}.) + vec2(float(i), float(j)) + .5) / sres); ent += em.r; hero += em.g;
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
      if (mx > .035) {
        float cx = 0., cy = 0., aniso = 0., th = 0.;
        if (sw > 1e-4) {
          cx = sx / sw; cy = sy / sw;
          float Cxx = sxx / sw - cx * cx, Cyy = syy / sw - cy * cy, Cxy = sxy / sw - cx * cy;
          aniso = sqrt((Cxx - Cyy) * (Cxx - Cyy) + 4. * Cxy * Cxy) / (Cxx + Cyy + 1e-4);
          th = .5 * atan(2. * Cxy, Cxx - Cyy);
        }
        float h = hash(cid);
        if (contrast > .06 && aniso > .4 && cov / N < .62) {
          vec3 bc = wc / sw;
          float d = degrees(th);
          bool blue = bc.b > bc.g * 1.05;
          if (abs(d) < 22.5) gi = aniso < .7 ? 4. : ((blue || h < .3) ? 13. : 16.);
          else if (d >= 22.5 && d < 67.5) gi = 11.;
          else if (d <= -22.5 && d > -67.5) gi = 12.;
          else gi = (blue && h < .5) ? (cx < 0. ? 14. : 15.) : 10.;
          col = bc * 2.1 + .02;
        } else {
          float b = clamp((ml - .03) * 1.25, 0., .999);
          gi = 1. + floor(b * 9.);
          col = mc * 2.5 + .02;
        }
        col = max(mix(vec3(lum(col)), col, 1.2), 0.);
      }
      // characters: always drawn as solid, bright glyphs so they stand out from the grass texture
      ent /= N;
      if (ent > .1) {
        float b = clamp(ml * 1.8 + .5, 0., .999);
        gi = max(5., 1. + floor(b * 9.));
        vec3 hc = mc / max(max(mc.r, max(mc.g, mc.b)), .001);
        col = mix(vec3(1.), hc, .75) * clamp(ml * 2. + .62, .62, 1.);
      }
      // the hero: dense bright glyphs in warm cream/red, readable at any zoom
      hero /= N;
      if (hero > .06) {
        float b = clamp(ml * 1.6 + .55, 0., .999);
        gi = max(6., 1. + floor(b * 9.));
        vec3 hc = mc / max(max(mc.r, max(mc.g, mc.b)), .001);
        col = mix(vec3(1., .93, .8), hc, .45) * clamp(ml * 1.5 + .8, .8, 1.);
      }
      // particles become flickering spark glyphs in their own bright colour
      if (spk > .16) {
        float hs = hash(cid + floor(uTime * 9.) * 7.31);
        gi = 17. + floor(hs * 6.);
        vec3 sc = spc / max(max(spc.r, max(spc.g, spc.b)), .001);
        col = sc * clamp(spk * 1.5 + .25, 0., 1.);
      }
      gl_FragColor = vec4(col, gi);
    }`,
  depthTest: false, depthWrite: false
});
glyphMat = new THREE.ShaderMaterial({
  uniforms: { tCells: { value: rtCells.texture }, tFont: { value: null }, cres: { value: new THREE.Vector2(1, 1) }, csz: { value: new THREE.Vector2(7, 10) }, n: { value: GLYPHS.length }, paper: { value: 1 } },
  vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `
    uniform sampler2D tCells, tFont; uniform vec2 cres, csz; uniform float n, paper;
    void main(){
      vec2 f = gl_FragCoord.xy, cid = floor(f / csz);
      vec4 d = texture2D(tCells, (cid + .5) / cres);
      vec2 lc = (f - cid * csz) / csz;
      float m = texture2D(tFont, vec2((floor(d.a + .5) + lc.x) / n, lc.y)).r;
      if (paper > .5) {
        // ink on paper: lit features become ink marks in their own (darkened) hue, dark areas stay white
        vec3 c = d.rgb; float L = dot(c, vec3(.299, .587, .114));
        vec3 hue = c / max(max(c.r, max(c.g, c.b)), .001);
        vec3 ink = mix(vec3(.1), hue * .48, clamp(L * 3., .3, 1.));
        float a = m * clamp(L * 3.2 + .3, 0., 1.);
        gl_FragColor = vec4(mix(vec3(.965, .955, .93), ink, a), 1.0);
      } else gl_FragColor = vec4(d.rgb * m, 1.0);
    }`,
  depthTest: false, depthWrite: false
});
glyphMat.uniforms.tFont.value = fontAtlas();
const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const cellScene = new THREE.Scene(); cellScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), cellMat));
const glyphScene = new THREE.Scene(); glyphScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), glyphMat));
let asciiOn = true; const bgCol = scene.background;
resize(); addEventListener('resize', resize);

// ---------- HUD ----------
function frameHTML(name, hp, maxHp, mp, maxMp, lv) {
  const bar = (v, m, c) => `<div class="bar ${c}"><i style="width:${clamp(v / m, 0, 1) * 100}%"></i></div>`;
  return `<div class="pf box"><div class="nm">${name}</div><div class="row"><span>HP</span>${bar(hp, maxHp, '')}<b>${Math.ceil(hp)}/${maxHp}</b></div><div class="row"><span>MP</span>${bar(mp, maxMp, 'mp')}<b>${Math.floor(mp)}/${maxMp}</b></div>${lv ? `<div class="row"><span>LV</span>${lv}</div>` : ''}</div>`;
}
const mmc = $('#mm canvas'), mmx = mmc.getContext('2d');
function minimap() {
  const Wm = mmc.width, Hm = mmc.height, S = 3.2;
  const tx = x => Wm / 2 + (x - player.x) * S, tz = z => Hm / 2 + (z - player.z) * S;
  mmx.fillStyle = paper ? '#eeebe2' : '#050607'; mmx.fillRect(0, 0, Wm, Hm);
  mmx.strokeStyle = paper ? '#c8bea8' : '#3a3830'; mmx.lineWidth = 5; mmx.beginPath();
  for (let x = -48; x <= 48; x += 2) { const X = tx(x), Z = tz(pathZ(x)); x === -48 ? mmx.moveTo(X, Z) : mmx.lineTo(X, Z); } mmx.stroke();
  mmx.fillStyle = paper ? '#9fb4cc' : '#0d1a2a'; for (const p of PONDS) { mmx.beginPath(); mmx.arc(tx(p.x), tz(p.z), p.r * .85 * S, 0, 7); mmx.fill(); }
  mmx.fillStyle = paper ? '#8a867a' : '#4a4a44'; for (const b of blockers) if (b.r < 1.5) mmx.fillRect(tx(b.x) - 1.5, tz(b.z) - 1.5, 3, 3);
  for (const e of enemies) { if (e.dead) continue; mmx.fillStyle = e.kind === 'ghost' ? (paper ? '#3a7ab8' : '#9fd0ff') : e.kind === 'giant' ? (paper ? '#a06a10' : '#e8c060') : (paper ? '#b02a2a' : '#d05050'); mmx.fillRect(tx(e.x) - 2, tz(e.z) - 2, 4, 4); }
  mmx.save(); mmx.translate(Wm / 2, Hm / 2); mmx.rotate(-player.face + Math.PI); mmx.fillStyle = paper ? '#111' : '#fff';
  mmx.beginPath(); mmx.moveTo(0, -6); mmx.lineTo(4, 4); mmx.lineTo(-4, 4); mmx.fill(); mmx.restore();
}
const pLabel = document.createElement('div'); pLabel.className = 'lbl me'; $('#labels').appendChild(pLabel);
let kills = 0, toastT = 0, xp = 0, lvl = 11;
const xpNeed = () => 400 + lvl * 60;
function log(msg, cls) { const el = document.createElement('div'); el.textContent = msg; if (cls) el.className = cls; const L = $('#log'); L.appendChild(el); while (L.children.length > 12) L.firstChild.remove(); }
function gainXp(n) { xp += n; while (xp >= xpNeed()) { xp -= xpNeed(); lvl++; toast('Level up! You are now level ' + lvl); SFX.level(); buzz([30, 30, 30]); log('You reached level ' + lvl + '.', 'sys'); recalc(); player.hp = player.maxHp; player.mp = player.maxMp; renderInv(); } save(); }
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 2200); }
const v3 = new THREE.Vector3();
function project(x, y, z) { v3.set(x, y, z).project(camera); return { x: (v3.x + 1) / 2 * W, y: (1 - v3.y) / 2 * H, vis: v3.z < 1 }; }
const dmgs = [];
function dmgText(x, y, z, txt, col, big) { const el = document.createElement('div'); el.className = 'dmg' + (big ? ' crit' : ''); el.textContent = txt; el.style.color = col || '#fff'; $('#labels').appendChild(el); dmgs.push({ el, x, y, z, t: 0, dx: (R() - .5) * 1.2 }); }

// ---------- sound: everything synthesized with WebAudio, no sound files ----------
const SFX = (() => {
  let ac = null, master = null, noiseBuf = null, muted = false, last = {};
  try { muted = localStorage.getItem('pg.mute') === '1'; } catch (e) {}
  function init() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    ac = new AC(); master = ac.createGain(); master.gain.value = muted ? 0 : .55;
    const comp = ac.createDynamicsCompressor(); master.connect(comp); comp.connect(ac.destination);
    noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    ambience();
  }
  const env = (g, t, a, peak, dec) => { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec); };
  function tone(type, f0, f1, dur, vol, at = 0, dest = master) {
    if (!ac || muted) return;
    const t = ac.currentTime + at, o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    env(g, t, .005, vol, dur); o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + .05);
  }
  function noise(fType, f0, f1, q, dur, vol, at = 0, dest = master) {
    if (!ac || muted) return;
    const t = ac.currentTime + at, n = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    n.buffer = noiseBuf; n.playbackRate.value = .7 + Math.random() * .6; f.type = fType; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    env(g, t, .006, vol, dur); n.connect(f); f.connect(g); g.connect(dest); n.start(t, Math.random() * .5); n.stop(t + dur + .05);
  }
  function ambience() {
    // low wind over the polder + a distant drone
    const n = ac.createBufferSource(); n.buffer = noiseBuf; n.loop = true;
    const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 380; const g = ac.createGain(); g.gain.value = .05;
    const lfo = ac.createOscillator(), lg = ac.createGain(); lfo.frequency.value = .08; lg.gain.value = 180; lfo.connect(lg); lg.connect(f.frequency); lfo.start();
    n.connect(f); f.connect(g); g.connect(master); n.start();
    const o = ac.createOscillator(), og = ac.createGain(); o.type = 'sine'; o.frequency.value = 55; og.gain.value = .025; o.connect(og); og.connect(master); o.start();
  }
  const ok = (k, gap) => { if (!ac || muted) return false; const t = performance.now(); if (last[k] && t - last[k] < gap) return false; last[k] = t; return true; };
  return {
    init,
    toggle() { muted = !muted; if (master) master.gain.value = muted ? 0 : .55; try { localStorage.setItem('pg.mute', muted ? '1' : '0'); } catch (e) {} return muted; },
    get muted() { return muted; },
    swing() { if (ok('sw', 60)) noise('bandpass', 900, 2600, 1.2, .16, .25); },
    hit(crit) { if (!ok('hit', 25)) return; tone('sine', crit ? 150 : 120, 45, .14, .6); noise('lowpass', 1800, 300, .7, .08, .35); if (crit) tone('square', 900, 1400, .08, .08, .01); },
    fire() { if (ok('fi', 50)) { noise('bandpass', 400, 1600, .8, .28, .3); tone('sawtooth', 220, 440, .2, .05); } },
    boom() { if (ok('bo', 40)) { noise('lowpass', 1400, 90, .6, .5, .55); tone('sine', 90, 35, .4, .5); } },
    sweep() { noise('bandpass', 300, 2000, .7, .3, .35); tone('triangle', 160, 60, .3, .3); },
    hurt() { if (ok('hu', 80)) { tone('sawtooth', 140, 70, .18, .18); noise('lowpass', 900, 200, .7, .12, .3); } },
    slam() { tone('sine', 70, 25, .9, .9); noise('lowpass', 600, 40, .5, .9, .7); },
    die(kind) { if (!ok('die' + kind, 40)) return; if (kind === 'ghost') { tone('sine', 900, 1800, .5, .12); tone('sine', 600, 1200, .6, .08, .05); } else { noise('lowpass', 800, 100, .6, .45, .4); tone('sine', 110, 40, .4, .3); } },
    orb() { if (ok('orb', 35)) tone('sine', 880 + Math.random() * 300, 1500, .09, .06); },
    loot(rar) { const base = [520, 660, 780, 990][rar]; [0, .07, .14, .21].slice(0, rar + 2).forEach((d, i) => tone('triangle', base * [1, 1.25, 1.5, 2][i], base * [1, 1.25, 1.5, 2][i], .25, .1, d)); },
    pickup() { tone('square', 660, 990, .08, .05); tone('square', 990, 1320, .08, .04, .06); },
    dodge() { noise('highpass', 3000, 900, .8, .2, .2); },
    level() { [523, 659, 784, 1046].forEach((f, i) => tone('triangle', f, f, .35, .12, i * .09)); },
    rise() { if (ok('ri', 300)) noise('lowpass', 200, 700, 1, .7, .12); },
  };
})();
const buzz = ms => { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) {} };
addEventListener('pointerdown', () => SFX.init(), { once: false, capture: true });
addEventListener('keydown', () => SFX.init(), { capture: true });

// ---------- combat ----------
let shake = 0, hitstop = 0, slowmo = 0, combo = 0, comboT = 0, kick = { x: 0, z: 0 }, fov0 = 38, fovPunch = 0, vign = 0;
const isCrit = () => R() < .15 + stats.crit / 100;
function punchCam(dx, dz, k) { const l = Math.hypot(dx, dz) || 1; kick.x += dx / l * k; kick.z += dz / l * k; }
function hurtEnemy(e, d, kb, src) {
  if (e.dead) return;
  const crit = isCrit(); if (crit) d = Math.round(d * 1.8);
  hitstop = Math.max(hitstop, crit ? .09 : .045); shake = Math.max(shake, crit ? .35 : .15);
  combo++; comboT = 2.2; if (combo >= 3) { const c = $('#combo'); c.textContent = combo + ' HIT'; c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop'); }
  e.squash = .18; punchCam(e.x - player.x, e.z - player.z, crit ? .35 : .15); SFX.hit(crit); buzz(crit ? 25 : 12);
  flattenGrass(e.x, e.z, .9);
  log(`${src ? src + ' hits' : 'You hit'} ${e.name} for ${d} damage`, 'dmg-out');
  e.hp -= d; e.flash = .12;
  if (stats.leech) player.hp = Math.min(player.maxHp, player.hp + d * stats.leech / 100);
  if (stats.burn && src === 'Lijkkaars') e.burn = 3; dmgText(e.x, 2.4 * (e.kind === 'giant' ? 1.9 : 1), e.z, crit ? d + '!' : d, crit ? '#ffcf3a' : d > 20 ? '#ffe9a0' : '#fff', crit);
  if (crit) emit(e.x, 1.2, e.z, { n: 30, color: [1, .9, .4], size: 16, life: .45, speed: 6 });
  emit(e.x, 1.1, e.z, { n: 10, color: [.6, .9, .6], size: 14, life: .5, speed: 3 });
  if (kb && e.kind !== 'giant') { e.kx += kb.x; e.kz += kb.z; }
  if (e.hp <= 0) {
    e.dead = .001; kills++; if (kills % 5 === 0) save();
    emit(e.x, 1, e.z, { n: e.kind === 'giant' ? 260 : 70, color: e.kind === 'giant' ? [1, .8, .4] : [.5, 1, .7], size: 22, life: 1.1, speed: e.kind === 'giant' ? 6 : 4 });
    hitstop = Math.max(hitstop, .07); vign = Math.max(vign, .25);
    if (e.kind === 'giant') { shake = .9; slowmo = 1.2; vign = .8; toast('The Hunebed Giant crumbles'); }
    dropOrbs(e.x, e.z, e.kind === 'giant' ? 14 : 3);
    if (stats.nova) { const ex = e.x, ez = e.z; ring(ex, ez, .4, 0x9fd0ff, .5, 8); for (let k = 0; k < 50; k++) { const a = k / 50 * 6.28; emit(ex, .6, ez, { n: 1, color: [.6, .85, 1], size: 14, life: .5, speed: .1, vx: Math.cos(a) * 8, vz: Math.sin(a) * 8 }); } setTimeout(() => { for (const o of enemies) if (!o.dead && o !== e && Math.hypot(o.x - ex, o.z - ez) < 3.5) hurtEnemy(o, dmgRoll(10, 16), null, 'Ghost Nova'); }, 60); } SFX.die(e.kind); buzz(e.kind === 'giant' ? [60, 40, 120] : 30);
    if (e.kind !== 'ghost') addCorpse(e); dropLoot(e);
    const gx = e.kind === 'giant' ? 300 : e.kind === 'ghost' ? 45 : 35; log(`${e.name} is destroyed. +${gx} XP`, 'kill'); gainXp(gx);
  }
}
function hurtPlayer(d, src) {
  if (player.dead) return;
  if (now < player.iframe) { dmgText(player.x, 2.3, player.z, 'dodge', '#9fd0ff'); return; }
  d = reduce(d); SFX.hurt(); buzz(40);
  player.hp -= d; flash(player.h, .9); setTimeout(() => flash(player.h, 0), 120); shake = Math.max(shake, .3 + d / 60); hitstop = Math.max(hitstop, .04); vign = Math.max(vign, .5 + d / 50); combo = 0;
  dmgText(player.x, 2.3, player.z, '-' + d, '#ff6a6a'); log(`You take ${d} damage`, 'dmg-in');
  if (player.hp <= 0) { player.dead = true; toast('Drowned by ' + src + '. Rising again…'); emit(player.x, 1, player.z, { n: 120, color: [1, .5, .3], size: 20, life: 1.2, speed: 3 });
    setTimeout(() => { player.dead = false; player.hp = player.maxHp; player.x = 0; player.z = 6; }, 2200); }
}
function swing() {
  if (player.dead || now - player.swingT < .45) return;
  player.swingT = now; player.swingHit = false; SFX.swing();
}
function dodge() {
  if (player.dead || now < player.cd.roll) return;
  let dx = 0, dz = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) dz--; if (keys.has('KeyS') || keys.has('ArrowDown')) dz++;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) dx--; if (keys.has('KeyD') || keys.has('ArrowRight')) dx++;
  if (!dx && !dz && moveTarget) { dx = moveTarget.x - player.x; dz = moveTarget.z - player.z; }
  if (!dx && !dz) { dx = Math.sin(player.face); dz = Math.cos(player.face); }
  const l = Math.hypot(dx, dz); player.rollX = dx / l; player.rollZ = dz / l; player.face = Math.atan2(dx, dz);
  player.roll = .38; player.iframe = now + .42; player.cd.roll = now + .9; moveTarget = null; chase = null;
  SFX.dodge(); buzz(10);
  for (let k = 0; k < 14; k++) emit(player.x, .3, player.z, { n: 1, color: [.6, .6, .55], size: 12, life: .5, speed: 1.5, up: .3 });
}
function nearestEnemy(maxD) { let best = null, bd = maxD; for (const e of enemies) { if (e.dead || e.rise < 1) continue; const d = Math.hypot(e.x - player.x, e.z - player.z); if (d < bd) { bd = d; best = e; } } return best; }
function castBolt() {
  if (player.dead || now < player.cd.bolt || player.mp < 6) return;
  player.cd.bolt = now + .5; player.mp -= 6;
  const t = aimEnemy || nearestEnemy(16);
  const dir = t ? new THREE.Vector2(t.x - player.x, t.z - player.z).normalize() : new THREE.Vector2(Math.sin(player.face), Math.cos(player.face));
  player.face = Math.atan2(dir.x, dir.y);
  fovPunch = 1.2; punchCam(-dir.x, -dir.y, .15); SFX.fire();
  bolts.push({ x: player.x + dir.x * .6, y: 1.5, z: player.z + dir.y * .6, vx: dir.x * 11, vz: dir.y * 11, t: 0, target: t });
}
function sweep() {
  if (player.dead || now < player.cd.sweep || player.mp < 15) return;
  player.cd.sweep = now + 2.5; player.mp -= 15; player.swingT = now; player.swingHit = true; shake = .3;
  ring(player.x, player.z, .5, 0xffcf7a, .45, 7); fovPunch = 2.5; hitstop = .05; SFX.sweep(); buzz(20); flattenGrass(player.x, player.z, 3.6);
  for (let k = 0; k < 90; k++) { const a = k / 90 * Math.PI * 2; emit(player.x + Math.cos(a) * .6, .5, player.z + Math.sin(a) * .6, { n: 1, color: [1, .75, .35], size: 18, life: .45, speed: .1, vx: Math.cos(a) * 7, vz: Math.sin(a) * 7, vy: .5, drag: 3 }); }
  for (const e of enemies) { if (e.dead || e.rise < 1) continue; const dx = e.x - player.x, dz = e.z - player.z, d = Math.hypot(dx, dz); if (d < 3.2 + e.r) hurtEnemy(e, dmgRoll(22, 31), { x: dx / d * 3, z: dz / d * 3 }, 'Spade Sweep'); }
}

// ---------- input ----------
const keys = new Set(); let moveTarget = null, chase = null, aimEnemy = null, mouseDown = false;
addEventListener('keydown', e => {
  if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  keys.add(e.code);
  if (e.code === 'Space') swing();
  if (e.code === 'Digit1') castBolt();
  if (e.code === 'Digit2') sweep();
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') dodge();
  if (e.code === 'KeyM') toast(SFX.toggle() ? 'Sound off' : 'Sound on');
  if (e.code === 'KeyI' || e.code === 'KeyB') toggleInv();
  if (e.code === 'Escape') toggleInv(false);
  if (e.code === 'Tab') toggleAscii();
  if (e.code === 'KeyP') togglePaper();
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
let paper = false;
try { paper = localStorage.getItem('pg.paper2') === '1'; } catch (e) {}
function applyPaper() { glyphMat.uniforms.paper.value = paper ? 1 : 0; document.body.classList.toggle('paper', paper); }
function togglePaper() { paper = !paper; applyPaper(); try { localStorage.setItem('pg.paper2', paper ? '1' : '0'); } catch (e) {} toast(paper ? 'Paper mode' : 'Night mode'); }
applyPaper();
function toggleAscii() { asciiOn = !asciiOn; toast(asciiOn ? 'ASCII on' : 'ASCII off: the 3D scene underneath'); }
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
function pick(ev) {
  ndc.set(ev.clientX / W * 2 - 1, -(ev.clientY / H) * 2 + 1); ray.setFromCamera(ndc, camera);
  for (const e of enemies) { if (e.dead || e.rise < 1) continue; if (ray.intersectObject(e.h.g, true).length) return { e }; }
  for (const d of drops) if (d.landed && ray.intersectObject(d.g, true).length) return { p: new THREE.Vector3(d.x, 0, d.z) };
  const hit = ray.intersectObject(window.__ground, false)[0];
  return hit ? { p: hit.point } : null;
}
const cv = renderer.domElement;
cv.addEventListener('pointerdown', ev => { mouseDown = true; cv.setPointerCapture(ev.pointerId); const p = pick(ev); if (!p) return; if (p.e) { chase = p.e; moveTarget = null; } else { chase = null; moveTarget = p.p; } });
cv.addEventListener('pointermove', ev => { const p = pick(ev); aimEnemy = p && p.e ? p.e : null; if (mouseDown && p && p.p && !chase) moveTarget = p.p; });
const up = () => { mouseDown = false; }; cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
cv.addEventListener('contextmenu', e => e.preventDefault());
document.querySelectorAll('#hotbar [data-a], #menu [data-a]').forEach(b => b.addEventListener('pointerdown', ev => { ev.preventDefault(); ({ swing, bolt: castBolt, sweep, dodge, ascii: toggleAscii, paper: togglePaper, inv: () => toggleInv(), mute: () => { const m = SFX.toggle(); b.textContent = m ? '🔇' : '♪'; toast(m ? 'Sound off' : 'Sound on'); } })[b.dataset.a](); }));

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
  if (player.roll > 0) { player.roll -= dt; mx = player.rollX; mz = player.rollZ; }
  const ml = Math.hypot(mx, mz), wet = heightAt(player.x, player.z) < WL;
  const spd = player.roll > 0 ? 13 : ml ? 4.4 * (1 + stats.speed / 100) * (wet ? .55 : 1) : 0;
  if (ml) { player.x += mx / ml * spd * dt; player.z += mz / ml * spd * dt; player.face = Math.atan2(mx, mz); if (wet && R() < dt * 14) emit(player.x, WL + .05, player.z, { n: 4, color: [.4, .6, .7], size: 10, life: .5, speed: 1.2, grav: 6 }); }
  collide(player, .4);
  const py = Math.max(heightAt(player.x, player.z), WL - .35);
  const hg = player.h.g; hg.position.set(player.x, py, player.z); hg.visible = !player.dead;
  hg.rotation.y = lerpAngle(hg.rotation.y, player.face, Math.min(1, dt * 14));
  hg.rotation.x = player.roll > 0 ? (1 - player.roll / .38) * Math.PI * 2 : 0; if (player.roll > 0) hg.position.y += Math.sin((1 - player.roll / .38) * Math.PI) * .4;
  const sk = (now - player.swingT) / .3;
  animate(player.h, spd, dt, sk >= 0 && sk < 1 ? sk : 0);
  if (sk > .45 && !player.swingHit && !player.dead) {
    player.swingHit = true;
    const fx = Math.sin(player.face), fz = Math.cos(player.face);
    for (const e of enemies) { if (e.dead || e.rise < 1) continue; const dx = e.x - player.x, dz = e.z - player.z, d = Math.hypot(dx, dz); if (d < 1.9 + e.r && (dx * fx + dz * fz) / (d || 1) > .2) hurtEnemy(e, dmgRoll(12, 19), { x: dx / d * 2, z: dz / d * 2 }); }
    for (let k = -6; k <= 6; k++) { const a = player.face + k * .13, r = 1.5; emit(player.x + Math.sin(a) * r, 1.1 - Math.abs(k) * .03, player.z + Math.cos(a) * r, { n: 1, color: [1, .9, .7], size: 11, life: .18, speed: .3 }); }
    player.x += fx * .25; player.z += fz * .25;
  }
  player.hp = Math.min(player.maxHp, player.hp + (2 + stats.regen) * dt); player.mp = Math.min(player.maxMp, player.mp + 4 * dt);
  uPlayer.value.set(player.x, py, player.z);
  pRing.position.set(player.x, py + .06, player.z); pRing.visible = !player.dead; pRing.material.opacity = .22 + Math.sin(now * 3) * .06;
  const lw = player.h.g.userData.lantern.getWorldPosition(v3);
  lantern.position.set(lw.x, lw.y + .1, lw.z); lantern.intensity = player.dead ? 0 : 18 + Math.sin(now * 13) * 1.2 + R() * 1.5;
  // enemies
  for (let i = enemies.length - 1; i >= 0; i--) {
    const e = enemies[i], giant = e.kind === 'giant';
    if (e.dead) { e.dead += dt; if (e.h.ghost) { e.h.g.position.y += dt * 2; e.h.mats[0].opacity = Math.max(0, .6 - e.dead); e.h.g.scale.setScalar(1.3 + e.dead); } else { e.h.g.position.y -= dt * 1.2; e.h.g.rotation.z += dt * .8; } if (e.dead > 1.2) { scene.remove(e.h.g); e.label.remove(); enemies.splice(i, 1); } continue; }
    if (e.rise < 1) { if (e.rise === 0 && Math.hypot(e.x - player.x, e.z - player.z) < 14) SFX.rise(); e.rise = Math.min(1, e.rise + dt * .5); if (e.kind !== 'ghost' && R() < dt * 20) emit(e.x, WL, e.z, { n: 3, color: [.3, .5, .6], size: 10, life: .6, speed: 1.5, grav: 5 }); }
    const dx = player.x - e.x, dz = player.z - e.z, d = Math.hypot(dx, dz);
    let spd = 0;
    if (e.rise >= 1 && !player.dead && d < 16) {
      e.face = Math.atan2(dx, dz);
      if (giant && d < 3.4 && now > e.slamCd) {
        e.slamCd = now + 4.5; e.atkT = now + 1.1; ring(e.x, e.z, 3.2, 0xff5030, 1.1, 0); ring(e.x, e.z, 1.6, 0xff5030, 1.1, 0);
        const ex = e.x, ez = e.z;
        setTimeout(() => { if (e.dead) return; shake = .5; SFX.slam(); buzz(70); flattenGrass(ex, ez, 3.6); emit(ex, .3, ez, { n: 160, color: [.7, .65, .5], size: 18, life: .8, speed: 6, up: .4 }); if (Math.hypot(player.x - ex, player.z - ez) < 3.4) hurtPlayer(24, 'the Hunebed Giant'); }, 1100);
      } else if (d > 1.2 + e.r && now > e.atkT) spd = e.speed;
      else if (d <= 1.3 + e.r && now > e.cd && !giant) { e.cd = now + 1.3; e.atkT = now + .3; const gh = e.kind === 'ghost'; setTimeout(() => { if (!e.dead && Math.hypot(player.x - e.x, player.z - e.z) < 1.8 + e.r) { hurtPlayer(gh ? 5 + Math.floor(R() * 4) : 6 + Math.floor(R() * 4), gh ? 'a Polderspook' : 'a Drowned One'); if (stats.thorns) hurtEnemy(e, 12, null, 'Thorns'); if (gh) emit(player.x, 1.2, player.z, { n: 40, color: [.6, .85, 1], size: 14, life: .7, speed: 2.5 }); } }, 280); }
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
    if (e.squash > 0) { e.squash = Math.max(0, e.squash - dt); const q = e.squash / .18, base = e.kind === 'giant' ? 2.4 : e.kind === 'ghost' ? 1.3 : 1; e.h.g.scale.set(base * (1 + q * .22), base * (1 - q * .2), base * (1 + q * .22)); }
    if (e.kind === 'ghost' && e.rise < 1) e.h.mats[0].opacity *= e.rise;
    if (e.burn > 0) { e.burn -= dt; e.burnT = (e.burnT || 0) - dt; if (R() < dt * 25) emit(e.x + (R() - .5) * .6, .6 + R(), e.z + (R() - .5) * .6, { n: 1, color: [1, .5, .1], size: 10, life: .5, speed: .3, vy: 1.2 }); if (e.burnT <= 0) { e.burnT = .5; e.hp -= 4; dmgText(e.x, 2.2, e.z, 4, '#ff8a3a'); if (e.hp <= 0) hurtEnemy(e, 1, null, 'Burning'); } }
    if (e.flash > 0) { e.flash -= dt; flash(e.h, e.flash > 0 ? .9 : 0); }
  }
  if (!enemies.some(e => !e.dead) && !update.waveT) { update.waveT = now + 4; toast('The polder stirs again…'); log('The polder stirs again…', 'sys'); }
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
  for (let i = bolts.length - 1; i >= 0; i--) {
    const b = bolts[i]; b.t += dt;
    if (b.target && !b.target.dead) { const dx = b.target.x - b.x, dz = b.target.z - b.z, d = Math.hypot(dx, dz); b.vx = lerp(b.vx, dx / d * 12, dt * 6); b.vz = lerp(b.vz, dz / d * 12, dt * 6); }
    b.x += b.vx * dt; b.z += b.vz * dt;
    emit(b.x, b.y, b.z, { n: 5, color: [1, .55, .15], size: 15, life: .4, speed: .7 });
    if (R() < .5) emit(b.x, b.y, b.z, { n: 1, color: [1, .9, .5], size: 9, life: .7, speed: .2, grav: -1 });
    let hit = b.t > 1.6;
    for (const e of enemies) { if (e.dead || e.rise < 1) continue; if (Math.hypot(e.x - b.x, e.z - b.z) < e.r + .4) { hurtEnemy(e, dmgRoll(16, 23, true), { x: b.vx * .15, z: b.vz * .15 }, 'Lijkkaars'); hit = true; break; } }
    if (hit) { emit(b.x, b.y, b.z, { n: 70, color: [1, .6, .2], size: 18, life: .7, speed: 4.5 }); emit(b.x, b.y, b.z, { n: 25, color: [1, .9, .55], size: 12, life: 1, speed: 2, grav: -1.5 }); boom.position.set(b.x, b.y, b.z); boomT = .45; SFX.boom(); flattenGrass(b.x, b.z, 2.2); scorch(b.x, b.z); bolts.splice(i, 1); }
  }
  boltLights.forEach((l, k) => { const b = bolts[k]; if (b) { l.position.set(b.x, b.y, b.z); l.intensity = 18 + R() * 4; } else l.intensity = 0; });
  boomT = Math.max(0, boomT - dt); boom.intensity = boomT * 70;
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
  updateOrbs(dt); updateRemains(dt); updateDrops(dt);
  comboT -= dt; if (comboT <= 0 && combo) { combo = 0; }
  // camera
  kick.x *= Math.max(0, 1 - dt * 10); kick.z *= Math.max(0, 1 - dt * 10);
  const cx = player.x + (R() - .5) * shake + kick.x, cz = player.z + (R() - .5) * shake + kick.z; shake = Math.max(0, shake - dt * 1.8);
  fovPunch *= Math.max(0, 1 - dt * 8); const fv = fov0 - fovPunch; if (Math.abs(camera.fov - fv) > .01) { camera.fov = fv; camera.updateProjectionMatrix(); }
  vign = Math.max(0, vign - dt * 1.6); $('#vign').style.opacity = Math.max(vign, player.hp / player.maxHp < .3 ? .35 + Math.sin(now * 5) * .15 : 0);
  zoom = lerp(zoom, zoomT, Math.min(1, dt * 8));
  const CH = 27 * zoom, CB = 12 * zoom;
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
  $('#party').innerHTML = frameHTML(player.name, player.hp, player.maxHp, player.mp, player.maxMp, `<b style="margin-left:0;text-align:left">${lvl} · ${kills} kills · <span style="color:#e8c060">${gold}g</span></b>`) +
    frameHTML('Moeder Aaltje · 9', 244, 244, 556, 556) + frameHTML('Stroper Jelte · 10', 186, 210, 33, 53);
  $('#xpt').textContent = `LV ${lvl} · ${xp.toLocaleString('en')} / ${xpNeed().toLocaleString('en')} XP`;
  $('.xpbar i').style.width = xp / xpNeed() * 100 + '%';
  $('#coords').textContent = `X: ${Math.round(player.x)} Y: ${Math.round(player.z)}`;
  if (!hud.mt || now - hud.mt > .1) { hud.mt = now; minimap(); }
  const pp = project(player.x, -.2, player.z); pLabel.style.left = pp.x + 'px'; pLabel.style.top = pp.y + 'px'; pLabel.textContent = player.name; pLabel.style.display = player.dead ? 'none' : '';
  for (const e of enemies) {
    const p = project(e.x, e.kind === 'giant' ? 4.6 : 2.2, e.z);
    e.label.style.left = p.x + 'px'; e.label.style.top = p.y + 'px'; e.label.style.display = p.vis && !e.dead && e.rise > .8 && Math.hypot(e.x - player.x, e.z - player.z) < 18 ? '' : 'none';
    e.label.querySelector('i').style.width = Math.max(0, e.hp / e.maxHp * 100) + '%';
  }
  document.querySelectorAll('#hotbar [data-a="bolt"] .cd, #hotbar [data-a="sweep"] .cd, #hotbar [data-a="dodge"] .cd').forEach(el => { const k = el.parentElement.dataset.a === 'dodge' ? 'roll' : el.parentElement.dataset.a; const tot = k === 'bolt' ? .5 : k === 'roll' ? .9 : 2.5; el.style.height = clamp((player.cd[k] - now) / tot, 0, 1) * 100 + '%'; });
  $('#stats').textContent = `FPS ${fps} · frame ${(1000 / Math.max(1, fps)).toFixed(1)} ms · ${cols}×${rows}`;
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
  const t = performance.now(), raw = Math.min(.05, (t - last) / 1000); last = t;
  let dt = raw;
  if (hitstop > 0) { hitstop -= raw; dt = raw * .05; }
  if (slowmo > 0) { slowmo -= raw; dt *= .35 + .65 * (1 - Math.min(1, slowmo)); }
  now += dt;
  frames++; if (t - fpsT > 500) { fps = Math.round(frames * 1000 / (t - fpsT)); frames = 0; fpsT = t; autoQuality(); }
  update(dt);
  for (let i = dmgs.length - 1; i >= 0; i--) { const d = dmgs[i]; d.t += dt; if (d.t > .9) { d.el.remove(); dmgs.splice(i, 1); continue; } const p = project(d.x + d.dx * d.t, d.y + d.t * 2.2 - d.t * d.t * 1.8, d.z); const sc = d.t < .08 ? 1 + (.08 - d.t) * 14 : 1; d.el.style.left = p.x + 'px'; d.el.style.top = p.y + 'px'; d.el.style.opacity = 1 - Math.max(0, d.t - .5) * 2.5; d.el.style.transform = `translate(-50%,-50%) scale(${sc})`; }
  if (reflOn) renderReflection();
  if (asciiOn) {
    renderer.setRenderTarget(rtScene); renderer.render(scene, camera);
    camera.layers.set(1); scene.background = null; renderer.setClearColor(0x000000, 1);
    renderer.setRenderTarget(rtSpark); renderer.clear(); renderer.render(scene, camera);
    camera.layers.set(2); scene.overrideMaterial = entMat;
    renderer.setRenderTarget(rtEnt); renderer.clear(); renderer.render(scene, camera);
    camera.layers.set(3); scene.overrideMaterial = heroMat; renderer.autoClear = false; renderer.clearDepth(); renderer.render(scene, camera); renderer.autoClear = true;
    scene.overrideMaterial = null;
    camera.layers.set(0); camera.layers.enable(1); scene.background = bgCol;
    renderer.setRenderTarget(rtCells); renderer.render(cellScene, postCam);
    renderer.setRenderTarget(null); renderer.render(glyphScene, postCam);
  } else { renderer.setRenderTarget(null); renderer.render(scene, camera); }
  hud();
  requestAnimationFrame(frame);
}
camera.position.set(player.x, 27, player.z + 12);
toast('POLDERGEIST');
log('Welcome to Poldergeist. The polder remembers every name.', 'sys');
log('WASD or click to move. Click a monster or Space to swing.', 'sys');
log('1 Lijkkaars · 2 Spade Sweep · Shift: dodge · I: bag · M: sound · Tab: 3D view', 'sys');
requestAnimationFrame(frame);
// inventory events
{
  const inv = $('#inv');
  const hit = ev => ev.target.closest('.is');
  const itOf = el => el.dataset.w === 'bag' ? bag[+el.dataset.i] : gear[el.dataset.i];
  inv.addEventListener('pointermove', ev => { const el = hit(ev); const it = el && itOf(el); if (it) showTip(it, ev.clientX, ev.clientY, el.dataset.w); else hideTip(); });
  inv.addEventListener('pointerleave', hideTip);
  let lastTap = { el: null, t: 0 };
  inv.addEventListener('pointerdown', ev => {
    ev.stopPropagation(); const el = hit(ev); if (!el) { if (ev.target.dataset.a === 'junk') sellJunk(); if (ev.target.dataset.a === 'close') toggleInv(false); return; }
    const it = itOf(el); if (!it) return;
    if (ev.pointerType === 'touch') { // touch: first tap shows the tooltip, second tap acts
      if (lastTap.el !== el || performance.now() - lastTap.t > 1500) { lastTap = { el, t: performance.now() }; showTip(it, ev.clientX, ev.clientY, el.dataset.w); return; }
      lastTap = { el: null, t: 0 };
    }
    if (ev.button === 2) { if (el.dataset.w === 'bag') sell(+el.dataset.i); return; }
    el.dataset.w === 'bag' ? equip(+el.dataset.i) : unequip(el.dataset.i);
  });
  inv.addEventListener('contextmenu', e => e.preventDefault());
}
const fresh = !load();
if (fresh) { gear.weapon = { id: itemId++, name: 'Peat Spade', slot: 'weapon', g: '/', rar: 0, ilvl: 1, stats: { dmg: 2 } }; gear.offhand = { id: itemId++, name: 'Lantern', slot: 'offhand', g: 'ò', rar: 0, ilvl: 1, stats: { fire: 5 } }; }
recalc(); player.hp = player.maxHp; player.mp = player.maxMp; applyLook(); renderInv();
if (!fresh) log(`Welcome back. Level ${lvl}, ${gold} gold.`, 'sys');
window.__v3 = { player, bag, gear, stats, drops, makeItem, equip, toggleInv, spawnDrop, enemies, swing, castBolt, sweep, toggleAscii, togglePaper, get fps() { return fps; } };
