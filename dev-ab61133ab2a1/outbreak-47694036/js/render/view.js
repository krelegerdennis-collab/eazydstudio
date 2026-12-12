// Outbreak render v2 (0.3): over-the-shoulder camera, destructible instanced world, 3D tracers, crosshair raycast.
// Written by Claude (AI), 5 Dec 2026.
//
//   const view = createView(canvas, { config: CONFIG });
//   view.setObjects(welcome.ob, welcome.seed);          // [[x,y,z,r,h,kindIndex,hp,maxHp]]
//   view.setRoster([{ id, name }]);                    // names for teammate labels
//   view.push(snapshot, performance.now());            // every server snapshot; handles snap.obj + objHit/objDestroyed events
//   view.loop((now) => {                               // rAF loop with optional fps cap
//     const frame = view.cameraFrame(input.pointer);   // applies mouse/stick look, returns the shared frame for input.sample
//     view.frame(now, myId, net.local);                // predicted local player {p, face, h}
//   });
//   view.crosshairInfo() -> { targetType: 'player'|'object'|'ground'|null, targetId, distance }
// v4 (blok G, fysica en wapens):
//   view.localShot(net.local, aimDist, team)  // instant muzzle flash + gun kick for the local player (the server 'shot' then skips the flash)
//   view.kick(rad)                             // camera recoil kick (springs back, no permanent pitch change)
//   projectiles: drawn at p*(R+h), extrapolated with hs (column 10), vh and weapons[team].gravity; own projectiles
//   without the interpolation delay; impacts (ground dust / object chips / body sparks) where a projectile ended,
//   'splash' events add a small shock ring.
import * as THREE from 'three';
import { loadModels } from '../models.js';
import { buildPlanet, buildStars, SKY, GROUND, BIOMES } from './planet.js';
import { createAtmos } from './atmos.js';
import { moodAt, addStep, MOOD, MOOD_U } from './mood.js';   // 8 Dec: sunset over the match, dusk, footprints
import { lavaErupt } from './lava.js';                        // 8 Dec: lava eruptions (fx only)
import { createPost } from './post.js';
import { createWorld, rayCylinder } from './world.js';
import { regionCenters, regionOf, regionWeights, REGION_BLEND } from '../regions.js';
import { terrainFor, ACTIVE, groundAt, SURF } from '../terrain.js';
import { muzzleAim, weaponFor, swarmTeam } from '../sim.js';
import { createActorKit, PlayerVis, createProjectiles, PLAYER_HEIGHT, ACTOR, TRACER, projStyle, ENEMY_OUTLINE, RIM, setRim } from './actors.js';
import { createFx } from './fx.js';
import { createZones } from './zones.js';                        // 8 Dec dash elements
import { createViewModel } from './viewmodel.js';
import { createOverlay } from './overlay.js';
import { get as getSetting } from './settings.js';

// Snapshot row layout (docs/sim-api.md)
const P_ID = 0, P_TEAM = 1, P_PX = 3, P_FX = 6, P_FLAGS = 9, P_INFT = 10, P_H = 12, P_PITCH = 13;
const J_ID = 0, J_TEAM = 1, J_PX = 2, J_DX = 5, J_H = 8, J_VH = 9, J_HS = 10;   // v4: column 10 = hs (optional)

/** stateFlags bits. ASSUMPTION until js/net/protocol.js fixes it: bit0 infected, bit1 invulnerable. */
export const FLAGS = { INFECTED: 1, INVULN: 2 };

/** Shoulder camera tuning (all in u / rad / 1/s). */
/** 8 Dec (Dennis: "3"): light + mood per region. Blended by the soft region weights where the camera is.
 *  fog colour/near/far (u; the sky's horizon takes the fog colour), sky glow, hemisphere sky/ground light, sun colour/intensity,
 *  figure rim light, heat shimmer (post). */
export const AMBIENCE = {
  on: true, speed: 1.5, shadow: 0.7,       // speed: 1/s blend when you walk into another region; shadow: 1 = fully dark
  biomes: {
    moss:   { fog: '#2e5a72', glow: '#7affe0', near: 11, far: 54, sky: '#b8f0ff', ground: '#203a48', sun: '#e8fff8', sunI: 2.1, rim: '#7dfff0', rimK: 0.45 },   // 8 Dec alien
    ice:    { fog: '#9fa4e6', glow: '#c8b8ff', near: 5,  far: 40, sky: '#e0e2ff', ground: '#5a5aa0', sun: '#f0f0ff', sunI: 2.0, rim: '#c8c0ff', rimK: 0.6 },
    lava:   { fog: '#6e2a48', glow: '#ff5a3a', near: 9,  far: 50, sky: '#ffb0a0', ground: '#7a2030', sun: '#ffcf9e', sunI: 2.2, rim: '#ff9a5a', rimK: 0.55, heat: 1 },
    desert: { fog: '#a0607a', glow: '#ff8ab0', near: 10, far: 56, sky: '#ffd8e8', ground: '#5a3048', sun: '#ffe8f0', sunI: 2.3, rim: '#ffb0d0', rimK: 0.45, heat: 0.25 },
    meadow: { fog: '#6a4aa8', glow: '#ff9bd8', near: 14, far: 62, sky: '#e4d0ff', ground: '#3a2a50', sun: '#fff0f8', sunI: 2.1, rim: '#d0a8ff', rimK: 0.5 },
  },
};

export const CAM = {
  back: 4.5,          // distance behind the shoulder pivot
  up: 1.6,            // pivot height above the feet
  right: 0.9,         // pivot offset to the right (over the right shoulder)
  fov: 70,
  zoomRate: 14,      // 1/s: how fast the S2 zoom eases in and out
  pitchMin: -1.05,    // look down limit
  pitchMax: 1.15,     // look up limit
  follow: 30,         // 1/s pivot follow rate (softens reconciliation snaps)
  liftFollow: 14,     // 1/s follow rate of the jump height
  snapDist: 4,        // u; larger jumps of the player snap the camera (respawn/teleport)
  minDist: 0.7,       // closest the camera gets when pulled in by an obstacle
  clearance: 0.3,     // u kept between the camera and an obstacle
  pushOut: 5,         // 1/s how fast the camera returns after an obstacle
  groundClear: 0.35,  // u the camera stays above the surface
  aimRange: 40,       // u past the pivot the crosshair ray looks for a target
  hideSelfDist: 1.2,  // hide the local model when the camera is closer than this
  shakeScale: 0.35,   // world shake amount (u) per unit of view.shake(amount)
  skyAim: 22,         // u past the pivot: virtual aim point on the crosshair ray when it hits nothing (~projectile range)
  kickRate: 30,       // (old spring, unused since 9 Dec)
  // 9 Dec S1: the kick snaps up fast and settles back calmly (target decays slowly, the camera follows it quickly)
  kickRise: 45, kickReturn: 6.5, kickGain: 1.25, kickMax: 0.09,   // 1/s, 1/s, peak / recoilPitch, rad cap (rapid fire)
};

const BUF = 32;      // snapshot buffer size

export function createView(canvas, { config, obstacles = [], seed = 1, flags = FLAGS } = {}) {
  const R = config.planet.radius;
  const interpMs = config.net.interpDelay * 1000;
  const TICK_MS = 1000 / config.tickRate;
  const EYE = config.player.eyeHeight != null ? config.player.eyeHeight : 1.25;
  const countdown = config.infection.countdown;
  const MUZZLE = config.player.muzzleHeight != null ? config.player.muzzleHeight : 0.8;
  const BODY_H = config.player.height || PLAYER_HEIGHT;
  const PITCH_MAX = config.weapon.pitchMax || 0.6;
  const BODY_R = config.player.radius;
  const COCOON_R = config.infection.cocoonRadius, COCOON_H = config.infection.cocoonHeight || 1.0;

  // ---- renderer / scene ----
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  // blok C: one source of truth = the 'settings' object that main.js stores (twbo.settings); the view only reads it
  // at start and never persists (Auto quality changes the scale per session without touching the user's choice).
  const stored = getSetting('settings', {}) || {};
  let renderScale = +stored.renderScale || 1;
  let fpsCap = +stored.fpsCap || 0;
  const applyPixelRatio = () => renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, 2) * renderScale);
  applyPixelRatio();
  const scene = new THREE.Scene();
  scene.background = SKY.zenith.clone();
  scene.fog = new THREE.Fog(SKY.horizon.getHex(), SKY.fogNear, SKY.fogFar);
  const camera = new THREE.PerspectiveCamera(CAM.fov, 1, 0.1, 1000);
  scene.add(new THREE.HemisphereLight(0xbfc8ff, 0x302040, 1.15));
  // camera-attached fill light (lead fix 0.3): a hemisphere light has a global up, which on a sphere
  // world leaves most of the planet lit from 'below'; this keeps what the camera looks at readable.
  const fill = new THREE.DirectionalLight(0xffffff, 1.3);
  fill.position.set(0.4, 0.8, 0.5); fill.target.position.set(0, 0, -1);
  camera.add(fill, fill.target); scene.add(camera);
  const sun = new THREE.DirectionalLight(0xfff2dd, 2.1);
  scene.add(sun, sun.target);
  // look upgrade (6 Dec, Dennis "Alles"): real sun shadows around the camera, sky + space + clouds + UFOs, bloom + grade
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  sun.shadow.mapSize.set(2048, 2048);
  const SH = 26;   // u half-size of the shadow box around the pivot
  Object.assign(sun.shadow.camera, { left: -SH, right: SH, top: SH, bottom: -SH, near: 1, far: 110 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
  sun.castShadow = true;
  sun.shadow.intensity = AMBIENCE.on ? AMBIENCE.shadow : 1;   // 8 Dec: softer (less black) shadows
  scene.add(buildStars(7));
  const atmos = createAtmos(scene, { R, config });
  const post = createPost(renderer);
  const GRADE = { moss: [0.95, 1.03, 1.06], ice: [0.97, 0.97, 1.1], lava: [1.12, 0.94, 0.92], desert: [1.08, 0.96, 1.0], meadow: [1.04, 0.97, 1.07] };   // 8 Dec alien
  // 8 Dec (Dennis: "3" = licht en sfeer per gebied): fog, sky/ground light, sun, rim light and heat follow the region
  const hemi = scene.children.find((o) => o.isHemisphereLight);
  const skyU = atmos.sky && atmos.sky.userData.U;
  const AMB0 = { glow: skyU ? skyU.uGlow.value.clone() : new THREE.Color(), fog: SKY.horizon.clone(), near: SKY.fogNear, far: SKY.fogFar, sky: hemi.color.clone(), ground: hemi.groundColor.clone(),
    sun: sun.color.clone(), sunI: sun.intensity, rim: new THREE.Color(...RIM.color), rimK: RIM.strength };
  const AMBC = {};
  for (const b of BIOMES) {
    const A = AMBIENCE.biomes[b] || {};
    AMBC[b] = { glow: new THREE.Color(A.glow || AMB0.glow), fog: new THREE.Color(A.fog || AMB0.fog), near: A.near ?? AMB0.near, far: A.far ?? AMB0.far, sky: new THREE.Color(A.sky || AMB0.sky),
      ground: new THREE.Color(A.ground || AMB0.ground), sun: new THREE.Color(A.sun || AMB0.sun), sunI: A.sunI ?? AMB0.sunI,
      rim: new THREE.Color(A.rim || AMB0.rim), rimK: A.rimK ?? AMB0.rimK, heat: A.heat || 0 };
  }
  const ambT = { glow: new THREE.Color(), fog: new THREE.Color(), sky: new THREE.Color(), ground: new THREE.Color(), sun: new THREE.Color(), rim: new THREE.Color() };
  const ambCur = { glow: AMB0.glow.clone(), fog: AMB0.fog.clone(), near: AMB0.near, far: AMB0.far, sky: AMB0.sky.clone(), ground: AMB0.ground.clone(), sun: AMB0.sun.clone(),
    sunI: AMB0.sunI, rim: AMB0.rim.clone(), rimK: AMB0.rimK, heat: 0 };
  let ambOn = AMBIENCE.on, ambSnap = true;
  function ambience(dt, nowS) {
    let near = 0, far = 0, sunI = 0, rimK = 0, heat = 0, wsum = 0;
    for (const k of ['glow', 'fog', 'sky', 'ground', 'sun', 'rim']) ambT[k].setRGB(0, 0, 0);
    if (ambOn) for (let i = 0; i < 5; i++) {
      const w = biomeW[i]; if (!(w > 0)) continue;
      const A = AMBC[BIOMES[i]]; wsum += w;
      ambT.glow.r += A.glow.r * w; ambT.glow.g += A.glow.g * w; ambT.glow.b += A.glow.b * w;
      ambT.fog.r += A.fog.r * w; ambT.fog.g += A.fog.g * w; ambT.fog.b += A.fog.b * w;
      ambT.sky.r += A.sky.r * w; ambT.sky.g += A.sky.g * w; ambT.sky.b += A.sky.b * w;
      ambT.ground.r += A.ground.r * w; ambT.ground.g += A.ground.g * w; ambT.ground.b += A.ground.b * w;
      ambT.sun.r += A.sun.r * w; ambT.sun.g += A.sun.g * w; ambT.sun.b += A.sun.b * w;
      ambT.rim.r += A.rim.r * w; ambT.rim.g += A.rim.g * w; ambT.rim.b += A.rim.b * w;
      near += A.near * w; far += A.far * w; sunI += A.sunI * w; rimK += A.rimK * w; heat += A.heat * w;
    }
    if (wsum < 1e-3) {   // off, or no regions yet: the old look
      for (const k of ['glow', 'fog', 'sky', 'ground', 'sun', 'rim']) ambT[k].copy(AMB0[k]);
      near = AMB0.near; far = AMB0.far; sunI = AMB0.sunI; rimK = AMB0.rimK; heat = 0;
    } else {
      const iw = 1 / wsum;
      for (const k of ['glow', 'fog', 'sky', 'ground', 'sun', 'rim']) ambT[k].multiplyScalar(iw);
      near *= iw; far *= iw; sunI *= iw; rimK *= iw; heat *= iw;
    }
    const a = ambSnap ? 1 : 1 - Math.exp(-AMBIENCE.speed * dt); ambSnap = false;
    for (const k of ['glow', 'fog', 'sky', 'ground', 'sun', 'rim']) ambCur[k].lerp(ambT[k], a);
    ambCur.near += (near - ambCur.near) * a; ambCur.far += (far - ambCur.far) * a; ambCur.sunI += (sunI - ambCur.sunI) * a;
    ambCur.rimK += (rimK - ambCur.rimK) * a; ambCur.heat += (heat - ambCur.heat) * a;
    if (!fogOverride) { scene.fog.color.copy(ambCur.fog); scene.fog.near = ambCur.near; scene.fog.far = ambCur.far; }
    if (skyU) { skyU.uHor.value.copy(ambCur.fog); skyU.uGlow.value.copy(ambCur.glow); }
    hemi.color.copy(ambCur.sky); hemi.groundColor.copy(ambCur.ground);
    sun.color.copy(ambCur.sun); sun.intensity = ambCur.sunI;
    { const nk = MOOD_U.uNight.value, sk = (sunTilt - MOOD.sunTilt[0]) / (MOOD.sunTilt[1] - MOOD.sunTilt[0]);   // 8 Dec: sunset
      sun.color.lerp(SUNSET, Math.max(0, sk) * 0.25 + nk * 0.3); sun.intensity *= 1 - MOOD.sunDim * nk; hemi.intensity = hemiI0 * (1 - MOOD.hemiDim * nk); }
    setRim(ambCur.rim, ambCur.rimK);
    post.heat(ambCur.heat, nowS);
  }
  let fogOverride = false;
  const SUNSET = new THREE.Color('#ff9a70'), hemiI0 = hemi.intensity, DUSK_GRADE = new THREE.Color(...MOOD.duskGrade), _duskC = new THREE.Color();
  const regW = [0, 0, 0, 0, 0], biomeW = [0, 0, 0, 0, 0], sunDir = new THREE.Vector3(), gradeT = new THREE.Color(1, 1, 1);
  /** Atmosphere + grade for this frame (pivotUp = where the camera is). */
  function lookFrame(dt, nowS) {
    sunDir.copy(sun.position).sub(sun.target.position).normalize();
    biomeW.fill(0);
    const rg = planet.regions;
    if (rg && rg.centers) {
      regionWeights([pivotUp.x, pivotUp.y, pivotUp.z], rg.centers, REGION_BLEND, regW);
      for (let i = 0; i < 5; i++) { const b = BIOMES.indexOf(rg.biomes[i]); if (b >= 0) biomeW[b] += regW[i] || 0; }
    }
    let r = 0, g = 0, b = 0;
    for (let i = 0; i < 5; i++) { const G = GRADE[BIOMES[i]]; r += G[0] * biomeW[i]; g += G[1] * biomeW[i]; b += G[2] * biomeW[i]; }
    if (r + g + b > 0) gradeT.setRGB(r, g, b); else gradeT.setRGB(1, 1, 1);
    if (MOOD_U.uNight.value > 0) gradeT.lerp(_duskC.copy(gradeT).multiply(DUSK_GRADE), MOOD_U.uNight.value);   // 8 Dec: dusk darkens the picture
    post.grade.lerp(gradeT, 1 - Math.exp(-2 * dt));
    ambience(dt, nowS);
    atmos.update(dt, nowS, camera, pivotUp, sunDir, biomeW);
  }
  const planet = buildPlanet(R, config);
  scene.add(planet);
  planet.children[0].receiveShadow = true;
  if (planet.children[1]) planet.children[1].receiveShadow = true;
  /** v3: region ground follows the match seed (same centres as the sim: js/regions.js). */
  function applyRegions(s, centers = null) {
    planet.setRegions(centers || regionCenters(s), {
      biomes: config.regions ? config.regions.map((r) => r.biome) : undefined,
      teamColors: config.teamColors, blend: REGION_BLEND, plazaRadius: config.town ? config.town.plazaRadius : 6,
    });
    // 6 Dec terrain: the same hills / rivers as the sim (js/terrain.js), only for the real region centres of this seed
    const T = centers ? null : terrainFor(s, config);
    if (T !== ACTIVE.t || !planet.terrainSet) { ACTIVE.t = T; planet.setTerrain(T); planet.terrainSet = true; }
    // 8 Dec: region centres per biome for footprints (moss/meadow), lava eruptions and the floating islands
    const cs = centers || regionCenters(s), bs = config.regions ? config.regions.map((r) => r.biome) : null;
    moodRegions.centers = cs; moodRegions.glowy = cs.map((_, i) => !bs || bs[i] === 'moss' || bs[i] === 'meadow');
    moodRegions.lava = cs.filter((_, i) => bs && bs[i] === 'lava');
    if (atmos.islands) atmos.islands.set(cs, bs ? bs.map((b) => Math.max(0, ['moss', 'ice', 'lava', 'desert', 'meadow'].indexOf(b))) : null);
  }
  const moodRegions = { centers: [], glowy: [], lava: [] };
  applyRegions(seed);
  const world = createWorld(scene, config);
  let onWhiz = null;   // 9 Dec S1: onWhiz(pan, closeness) near-miss zip
  let onUfoDrop = null, onStep = null, localSurf = 0, onImpact = null;   // onImpact(team, x, y, z, kind) 6 Dec elements   // onStep(surface, x, y, z, isLocal, kind 0 step / 1 landing / 2 impact)
  world.onAppear = (o, kind, u) => { if (kind === 'pu_ufo') { atmos.drop(u); if (onUfoDrop) onUfoDrop(u); } };   // 6 Dec: mid-match UFO drop
  if (obstacles && obstacles.length) world.setObjects(obstacles, seed);

  const kit = createActorKit(config);
  const proj = createProjectiles(kit, 512);   // v5: ~2x projectiles with the race weapons (stress avg ~250, max ~300)
  scene.add(proj.mesh);
  const fx = createFx(config);
  // 9 Dec S1 feedback pack (Dennis: "alles"): stronger muzzle flash, per-biome ground impacts, near-miss zip, suppression
  const FEEL = { muzzle: 1.4, sparks: 2, whizDist: 1.7, whizEnemyOnly: true };
  scene.add(fx.group);
  const zones = createZones(config, fx, scene, config.teamColors);   // 8 Dec dash elements
  const zoneP = [0, 0, 1];
  let onZoneEnter = null;            // (race, good) callback when the local player steps into a field
  const zoneSeen = new Set();        // fields the local player already got the cue for
  // 7 Dec first person (Dennis: "first person mode proberen maar dan wil ik ook het wapen zien")
  const vm = createViewModel(camera, kit, config);
  let fpOn = false, fpActive = false, fpYaw = 0, fpPitch0 = 0;
  const fpPrevFwd = new THREE.Vector3(0, 0, 1), vTip = new THREE.Vector3();
  let shadows = !!stored.shadows;   // no real-time shadows in this renderer (setShadows is a no-op; main stores the choice)
  const overlay = createOverlay(canvas);

  // ---- sizes ----
  let cssW = 1, cssH = 1;
  function resize() {
    const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
    if (w === cssW && h === cssH) return;
    cssW = w; cssH = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    post.setSize(w, h, renderer.getPixelRatio());
    atmos.resize(h * renderer.getPixelRatio(), camera.fov);
    overlay.place();
  }
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { cssW = -1; }) : null;
  if (ro) ro.observe(canvas); else addEventListener('resize', () => { cssW = -1; });
  resize();

  // ---- models (async; placeholders until loaded) ----
  let modelsReady = false;
  const ready = Promise.allSettled([
    loadModels([...config.teamModels, ...(config.weaponModels || [])]).then(() => { for (const v of pool) v.resetModels(); if (menu.walkers) for (const w of menu.walkers) w.v.resetModels(); }),   // menu figures too (6 Dec: they stayed placeholders)
    world.loadModels(),
    atmos.loadModels(),
  ]).then(() => { modelsReady = true; prewarm(); });

  /**
   * Draw every mesh once now (after loading), with everything hidden made visible, so shader compile/link,
   * texture upload, geometry upload and the driver's per-draw shader variants (ANGLE/D3D) all happen here,
   * not at first sight of a cocoon, shield, debris, effect or team model in the match (50-240 ms hitches).
   * Drawn through a 1x1 scissor, so it costs no fill; the next frame overwrites the canvas.
   */
  let warmed = 0, warmPending = false;
  function prewarm() {
    warmPending = false;
    const t0 = performance.now();
    const hidden = [], culled = [], counts = [];
    for (const v of pool) v.showAllForWarmup(true);
    scene.traverse((o) => {
      if (!o.visible) { hidden.push(o); o.visible = true; }
      if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; }
      if (o.isInstancedMesh && o.count === 0) { counts.push(o); o.count = 1; }
    });
    try {
      camera.updateMatrixWorld();
      renderer.compile(scene, camera);
      renderer.setScissorTest(true); renderer.setScissor(0, 0, 1, 1);
      renderer.render(scene, camera);
    } catch (e) { console.warn('prewarm', e); }
    renderer.setScissorTest(false);
    for (const o of hidden) o.visible = false;
    for (const o of culled) o.frustumCulled = true;
    for (const o of counts) o.count = 0;
    for (const v of pool) v.showAllForWarmup(false);
    warmed = performance.now() - t0;
  }

  // ---- snapshot buffer + clock ----
  const buf = [];                 // {snap, t (server ms), idx: Map id->row}; entries are recycled (no Map per snapshot)
  const spare = [];
  // render-time event queue (effects play when the interpolated view reaches the snapshot, in sync with the state)
  const EVQ = 256, evT = new Float64Array(EVQ), evRef = new Array(EVQ).fill(null);
  let evHead = 0, evTail = 0;
  let lastLocalId = null;
  let clockOffset = null;         // local ms - server ms (min-biased)
  const killerTeam = new Map();   // victim id -> killer team (from 'ko' events)
  const names = new Map();

  const teamN = new Int32Array(8);
  function push(snap, receivedAtMs) {
    if (!snap || !snap.players) return;
    const t = snap.time * 1000;
    const o = receivedAtMs - t;
    if (clockOffset === null || o < clockOffset) clockOffset = o;      // faster packet: jump down
    else clockOffset += (o - clockOffset) * 0.02;                       // slow drift up (lag spike tolerance)
    if (atmos.space) atmos.space.setMatchTime(snap.time, (config.match && config.match.length) || 300);   // 8 Dec: finale meteor shower (visual only)
    sunTilt = moodAt(snap.time, (config.match && config.match.length) || 300);   // 8 Dec: sunset + dusk (visual only)
    if (atmos.setLeader) {   // 8 Dec: aurora in the colour of the team with the most healthy players
      teamN.fill(0);
      for (let i = 0; i < snap.players.length; i++) { const r = snap.players[i]; if (!(r[P_FLAGS] & flags.INFECTED)) teamN[r[P_TEAM] % 8]++; }
      let best = -1, bn = 0, tie = false;
      for (let k = 0; k < 8; k++) { if (teamN[k] > bn) { bn = teamN[k]; best = k; tie = false; } else if (teamN[k] === bn && bn > 0) tie = true; }
      atmos.setLeader(best >= 0 && !tie && config.teamColors[best] ? config.teamColors[best] : null);
    }
    // object damage is applied on arrival (no interpolation needed); both paths are idempotent
    if (snap.obj) for (let i = 0; i < snap.obj.length; i++) world.hit(snap.obj[i][0], snap.obj[i][1]);
    if (buf.length && t <= buf[buf.length - 1].t) {
      if (t < buf[buf.length - 1].t - 2000) { while (buf.length) spare.push(buf.pop()); resetProjectiles(); }   // new match / time reset
      else return;                                                      // duplicate or out of order
    }
    const prev = buf.length ? buf[buf.length - 1] : null;
    const entry = buf.length >= BUF ? buf.shift() : (spare.pop() || { snap: null, t: 0, idx: new Map(), pids: new Set() });
    const idx = entry.idx;
    idx.clear();
    for (let i = 0; i < snap.players.length; i++) idx.set(snap.players[i][P_ID], snap.players[i]);
    const pids = entry.pids; pids.clear();
    const prows = snap.projectiles || NONE;
    for (let i = 0; i < prows.length; i++) { const id = prows[i][J_ID]; pids.add(id); if (!firstSeen.has(id)) firstSeen.set(id, t); }
    if (prev) projectileDeaths(prev, snap, t, pids);
    const evs = snap.events;
    if (evs) {
      shotsInSnap.clear();
      for (let i = 0; i < evs.length; i++) {
        const e = evs[i], ty = e.type;
        if (ty === 'splash') { const d = deaths.get(e.id); if (d) d.splash = true; continue; }
        if (ty === 'zone') { zones.add(e); continue; }                                       // 8 Dec dash elements
        if ((ty === 'converted' || ty === 'abduct') && e.from !== e.to) zones.drop(ty === 'converted' ? e.target : e.id);
        if (ty === 'gust') {
          const r = idx.get(e.id);
          if (r) { const l = Math.hypot(r[P_PX], r[P_PX + 1], r[P_PX + 2]) || 1, ux = r[P_PX] / l, uy = r[P_PX + 1] / l, uz = r[P_PX + 2] / l, h = R + groundAt(ux, uy, uz);
            fx.dust(ux * h, uy * h, uz * h, ux, uy, uz, true); fx.elementMuzzle(3, ux * (h + 0.6), uy * (h + 0.6), uz * (h + 0.6), ux, uy, uz); }
          continue;
        }
        let when = t;
        if (ty === 'shot') {
          // v5: one flash per shot, not per pellet (Dune Scatter: 6 'shot' events in one tick); burst shots that
          // arrive in one snapshot (Ember Burst) flash burstGap apart instead of all at once
          // (a volley is emitted in one tick, so its pellets are always in the same snapshot)
          const row = idx.get(e.owner), wp = weaponFor(row ? row[P_TEAM] : 0, config);
          const k = shotsInSnap.get(e.owner) || 0;      // raw 'shot' events of this owner in this snapshot so far
          shotsInSnap.set(e.owner, k + 1);
          const own = lastLocalId != null && e.owner === lastLocalId;
          if (own) { if (!ownIds.has(e.id)) takeGhost(); ownIds.add(e.id); }
          if (k % wp.pellets !== 0) continue;
          if (own && predictShots) continue;       // the flash already played on the click (view.localShot)
          when = t + Math.floor(k / wp.pellets) * wp.burstGap * 1000;
        }
        if (ty === 'ko') {
          const k = idx.get(e.by); killerTeam.set(e.target, k ? k[P_TEAM] : -1);
          // levendiger: cocoon plop in the killer's colour when the view reaches this snapshot
          if ((evTail + 1) % EVQ === evHead) evHead = (evHead + 1) % EVQ;
          evT[evTail] = when; evRef[evTail] = e; evTail = (evTail + 1) % EVQ;
        }
        else if (ty === 'objHit') world.hit(e.o, e.hp);
        else if (ty === 'objDestroyed') world.destroy(e.o);
        else if (ty === 'shot' || ty === 'hit' || ty === 'converted' || ty === 'rescued') {
          if (ty === 'rescued' || ty === 'converted') killerTeam.delete(e.target);
          // the local player is predicted (no interpolation delay): his shot / hit effects play right away
          if (lastLocalId != null && (ty === 'shot' ? e.owner : e.target) === lastLocalId && (ty === 'shot' || ty === 'hit')) { playEvent(e); continue; }
          if ((evTail + 1) % EVQ === evHead) evHead = (evHead + 1) % EVQ;          // full: drop the oldest
          evT[evTail] = when; evRef[evTail] = e; evTail = (evTail + 1) % EVQ;
        }
      }
    }
    entry.snap = snap; entry.t = t;
    buf.push(entry);
  }

  // ---- players ----
  const pool = [];                // PlayerVis list (for iteration without Map iterators)
  const visById = new Map();
  // 8 Dec perf (c3 laptop): a rigged figure is ~25k triangles and is drawn 3x (body, outline, shadow). Figures behind
  // the planet's horizon or past the fog are hidden for the render call only (game logic keeps root.visible = true).
  // Horizon test is conservative: the occluding sphere is R - CULL.groundMin (river beds dip below R).
  const CULL = { on: true, groundMin: 2.5, fogPad: 3 };
  const culled = []; let lastCull = 0;
  function cullFigures() {
    if (!CULL.on) return 0;
    const c = camera.position.length(), occ = R - CULL.groundMin;
    if (c <= occ) return 0;
    const aCam = Math.acos(occ / c), far = scene.fog ? scene.fog.far + CULL.fogPad : Infinity;
    let n = 0;
    for (let i = 0; i < pool.length; i++) {
      const v = pool[i];
      if (!v.root.visible || v.id === lastLocalId) continue;
      const pr = v.root.position.length(), top = pr + BODY_H + 1.5;   // +1.5: cocoon / shield / jump arc margin
      const cosA = v.root.position.dot(camera.position) / (pr * c || 1);
      const ang = Math.acos(Math.max(-1, Math.min(1, cosA)));
      const hidden = ang > aCam + Math.acos(Math.min(1, occ / top)) || camera.position.distanceTo(v.root.position) > far;
      if (hidden) { v.root.visible = false; culled[n++] = v; }
    }
    return n;
  }
  const freeVis = [];
  function newVis() { const v = new PlayerVis(kit, config); v.id = -1; v.lift = 0; v.root.visible = false; pool.push(v); scene.add(v.root); return v; }
  for (let i = 0; i < (config.maxPlayers || 20); i++) freeVis.push(newVis());   // built up front: no model clones mid-match
  const SKILL_COL = config.teamColors.map((c) => new THREE.Color(c));   // 10 Dec brainstorm 5

  // 10 Dec C3 race skills: lasting shapes (spore wall box, sand cloud dome) that fade out; small pool, no allocation per use
  const zoneGeo = { wall: new THREE.BoxGeometry(1, 1, 1), cloud: new THREE.SphereGeometry(1, 20, 12) };
  const skZones = [];
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(zoneGeo.wall, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    m.visible = false; m.renderOrder = 3; m.matrixAutoUpdate = false; scene.add(m); skZones.push({ m, t: 0, life: 1, peak: 0.3 });
  }
  const zR = new THREE.Vector3(), zU = new THREE.Vector3(), zF = new THREE.Vector3(), zP = new THREE.Vector3(), zM = new THREE.Matrix4(), zS = new THREE.Vector3();
  function zoneAdd(kind, pos, up, fwd, sx, sy, sz, color, life, peak) {
    let z = skZones[0];
    for (const q of skZones) if (q.t <= 0) { z = q; break; }
    zU.copy(up).normalize(); zF.copy(fwd).addScaledVector(zU, -fwd.dot(zU)).normalize(); zR.crossVectors(zU, zF);
    zM.makeBasis(zR, zU, zF); zM.scale(zS.set(sx, sy, sz)); zM.setPosition(pos);
    z.m.geometry = zoneGeo[kind]; z.m.matrix.copy(zM); z.m.material.color.copy(color);
    z.t = z.life = life; z.peak = peak; z.m.visible = true;
  }
  function skZonesUpdate(dt, nowS) {
    for (const z of skZones) {
      if (z.t <= 0) continue;
      z.t -= dt;
      if (z.t <= 0) { z.m.visible = false; continue; }
      const age = z.life - z.t, k = Math.min(1, age / 0.2, z.t / 0.6);
      z.m.material.opacity = z.peak * k * (0.85 + 0.15 * Math.sin(nowS * 9 + z.life));
    }
  }
  const DUNE_COL = new THREE.Color(0xd9b98a);   // 10 Dec C3 sand cloud
  const GLIDE_COL = new THREE.Color(0xdff6ff);   // 10 Dec brainstorm 5: air ring when the glide starts
  const origTeamOf = new Map();   // 10 Dec brainstorm 4: id -> start race (from the roster)
  function vis(id) {
    let v = visById.get(id);
    if (!v) { v = freeVis.pop() || newVis(); v.id = id; visById.set(id, v); }
    return v;
  }

  // ---- effects ----
  const fxCol = kit.teamColors;
  function upOf(v, out) { const p = v.root.position, l = p.length() || 1; return out.set(p.x / l, p.y / l, p.z / l); }
  const eUp = new THREE.Vector3(), eF = new THREE.Vector3();
  // v4 muzzle: sim.muzzleAim on a reused fake player (right = cross(face, up), muzzleForward/Right, muzzleHeight + jump)
  const maPl = { p: [0, 1, 0], face: [0, 0, 1], pitch: 0, aimDist: 30, jumpT: 0 }, maOut = {};
  const mzPos = [0, 0, 0], mzDir = [0, 0, 1];
  /** Muzzle world point + 3D shot direction (elevation toward the convergence point) into mzPos / mzDir. */
  function muzzleWorld(p, f, pitch, aimDist, lift) {
    const pl = Math.hypot(p[0], p[1], p[2]) || 1;
    const ux = p[0] / pl, uy = p[1] / pl, uz = p[2] / pl;
    const d = f[0] * ux + f[1] * uy + f[2] * uz;
    let fx0 = f[0] - ux * d, fy0 = f[1] - uy * d, fz0 = f[2] - uz * d;
    const fl = Math.hypot(fx0, fy0, fz0);
    if (fl < 1e-6) return false;
    maPl.p[0] = ux; maPl.p[1] = uy; maPl.p[2] = uz;
    maPl.face[0] = fx0 / fl; maPl.face[1] = fy0 / fl; maPl.face[2] = fz0 / fl;
    maPl.pitch = pitch || 0; maPl.aimDist = aimDist || 30; maPl.jumpT = 0;
    const a = muzzleAim(maPl, config, maOut);
    const rr = R + a.h + (lift || 0), m = a.p, ce = Math.cos(a.elev), se = Math.sin(a.elev);
    mzPos[0] = m[0] * rr; mzPos[1] = m[1] * rr; mzPos[2] = m[2] * rr;
    mzDir[0] = a.dir[0] * ce + m[0] * se; mzDir[1] = a.dir[1] * ce + m[1] * se; mzDir[2] = a.dir[2] * ce + m[2] * se;
    return true;
  }
  let predictShots = false;
  // 8 Dec (f3 lag feel): with 300 ms ping your own bullet only showed up ~330 ms after the click, already in mid-air.
  // Now a predicted bullet ('ghost', same muzzle + path as sim.fireShot, spread guessed) flies from the click on, and the
  // real own projectiles are drawn ahead by the input delay (ownLead ~ 1 ping) so they take over where the
  // ghost is. A ghost is removed when the server's own projectile arrives (FIFO), at the ground, at its lifetime,
  // or after ping + 250 ms (shot refused). GHOST.on = false restores the old behaviour.
  const GHOST = { on: true, maxLead: 400, extra: 250 };
  const ghosts = [];
  let ownLead = 0, pingMs = 0;
  const shotsInSnap = new Map();       // v5: owner -> 'shot' events in the snapshot being pushed (1 flash per volley)            // true once main.js calls localShot: server 'shot' events of the local player skip the flash
  function playEvent(e) {
    switch (e.type) {
      case 'shot': {
        const v = visById.get(e.owner);
        if (!v || !v.root.visible) return;
        v.shot();
        if (!muzzleWorld(v.p, v.f, v.pitch, 30, v.lift)) return;
        if (farFromCamera(mzPos[0], mzPos[1], mzPos[2])) return;
        const st = projStyle(v.team);
        fx.muzzle(mzPos[0], mzPos[1], mzPos[2], mzDir[0], mzDir[1], mzDir[2], fxCol[v.team] || fxCol[0], st.flash * FEEL.muzzle * 0.8, st.sparks + FEEL.sparks);
        fx.elementMuzzle(v.team, mzPos[0], mzPos[1], mzPos[2], mzDir[0], mzDir[1], mzDir[2]);
        return;
      }
      case 'hit': { const v = visById.get(e.target); if (v) v.hit(); return; }
      case 'converted': { const v = visById.get(e.target); if (v) v.convert(e.to); return; }
      case 'ko': {
        const v = visById.get(e.target);
        if (!v || !v.root.visible) return;
        upOf(v, eUp);
        const p = v.root.position, kt = killerTeam.has(e.target) ? killerTeam.get(e.target) : -1;
        if (farFromCamera(p.x, p.y, p.z)) return;
        fx.down(p.x + eUp.x * 0.6, p.y + eUp.y * 0.6, p.z + eUp.z * 0.6, eUp.x, eUp.y, eUp.z, fxCol[kt >= 0 ? kt : v.team] || fxCol[0]);
        return;
      }
      case 'rescued': {
        const v = visById.get(e.target);
        if (!v || !v.root.visible) return;
        v.rescued();
        upOf(v, eUp);
        const p = v.root.position;
        fx.rescue(p.x + eUp.x * 0.6, p.y + eUp.y * 0.6, p.z + eUp.z * 0.6, eUp.x, eUp.y, eUp.z, fxCol[v.team] || fxCol[0]);
        return;
      }
    }
  }
  // ---- v4 projectile ends: where a projectile vanished from the stream, replay its last ticks to find the impact ----
  const NONE = [];
  const ownIds = new Set();             // projectile ids of the local player (from 'shot' events): drawn without interp delay
  const firstSeen = new Map();          // projectile id -> server ms of its first snapshot (age -> tracer length)
  const deaths = new Map();             // projectile id -> death record (drawn until rec.t, then the impact plays)
  const pending = [], recPool = [];
  const rayHit = { t: 0 };
  function resetProjectiles() {
    zones.clear();   // 8 Dec dash elements
    ownIds.clear(); firstSeen.clear(); deaths.clear();
    while (pending.length) recPool.push(pending.pop());
    ghosts.length = 0;
  }
  function projectileDeaths(prev, snap, t, pids) {
    const rows = prev.snap.projectiles || NONE, players = snap.players;
    const dtT = 1 / config.tickRate;
    const n = Math.max(1, Math.min(8, Math.round((t - prev.t) / TICK_MS)));
    for (let i = 0; i < rows.length; i++) {
      const j = rows[i], id = j[J_ID];
      if (pids.has(id) || deaths.has(id)) continue;
      const team = j[J_TEAM], wp = weaponFor(team, config), sp = wp.projectileSpeed, g = wp.gravity;
      let px = j[J_PX], py = j[J_PX + 1], pz = j[J_PX + 2], dx = j[J_DX], dy = j[J_DX + 1], dz = j[J_DX + 2];
      let h = j[J_H] != null ? j[J_H] : MUZZLE, vh = j[J_VH] || 0;
      const hs = j[J_HS] != null ? j[J_HS] : Math.sqrt(Math.max(0, sp * sp - vh * vh));
      const fs = firstSeen.get(id);
      const age0 = fs != null ? (prev.t - fs) / 1000 : 0;
      let kind = 2, k = n, hx = 0, hy = 0, hz = 0, nx = 0, ny = 0, nz = 0, found = false;
      const ca = Math.cos(hs * dtT / R), sa = Math.sin(hs * dtT / R);
      for (let s = 1; s <= n && !found; s++) {
        const r0 = R + h, ox = px * r0, oy = py * r0, oz = pz * r0, h0 = h;
        vh -= g * dtT;                                           // sim order: gravity, then move
        const qx = px * ca + dx * sa, qy = py * ca + dy * sa, qz = pz * ca + dz * sa;
        dx = dx * ca - px * sa; dy = dy * ca - py * sa; dz = dz * ca - pz * sa;
        px = qx; py = qy; pz = qz;
        h += vh * dtT;
        const r1 = R + h, ex = px * r1, ey = py * r1, ez = pz * r1;
        k = s;
        const fl = ACTIVE.t ? ACTIVE.t.solid(px, py, pz) : 0;   // 6 Dec terrain: hills, water and lava stop shots
        if (h < fl) {                                            // ground: where the segment crosses the floor
          const f = Math.max(0, Math.min(1, (h0 - fl) / Math.max(1e-6, h0 - h)));
          hx = ox + (ex - ox) * f; hy = oy + (ey - oy) * f; hz = oz + (ez - oz) * f;
          const l = Math.hypot(hx, hy, hz), rf = R + fl; hx *= rf / l; hy *= rf / l; hz *= rf / l;
          nx = hx / rf; ny = hy / rf; nz = hz / rf; kind = 0; found = true; break;
        }
        const sx = ex - ox, sy = ey - oy, sz = ez - oz, sl = Math.hypot(sx, sy, sz) || 1;
        if (world.raycast(ox, oy, oz, sx / sl, sy / sl, sz / sl, 0, sl + 0.2, rayHit) >= 0) {
          const tt = Math.min(rayHit.t, sl);
          hx = ox + sx / sl * tt; hy = oy + sy / sl * tt; hz = oz + sz / sl * tt;
          nx = -sx / sl; ny = -sy / sl; nz = -sz / sl; kind = 1; found = true; break;
        }
        // players (snapshot rows): enemies hit bodies, team-mates hit cocoons
        const cosBody = Math.cos((BODY_R + 0.25) / R), cosCoc = Math.cos((COCOON_R + 0.25) / R);
        for (let q = 0; q < players.length; q++) {
          const r = players[q], inf = (r[P_FLAGS] & flags.INFECTED) !== 0;
          if (inf ? r[P_TEAM] !== team : r[P_TEAM] === team) continue;
          const c = px * r[P_PX] + py * r[P_PX + 1] + pz * r[P_PX + 2];
          const foot = (r[P_H] || 0) + groundAt(r[P_PX], r[P_PX + 1], r[P_PX + 2]);
          if (c > (inf ? cosCoc : cosBody) && h >= foot - 0.1 && h <= foot + (inf ? COCOON_H : BODY_H) + 0.1) {
            hx = ex; hy = ey; hz = ez; nx = -sx / sl; ny = -sy / sl; nz = -sz / sl; kind = 2; found = true; break;
          }
        }
        if (found) break;
        if (age0 + s * dtT >= wp.lifetime - 1e-6) { kind = -1; found = true; hx = ex; hy = ey; hz = ez; break; }
      }
      if (!found && age0 + n * dtT >= wp.lifetime - 1.5 * dtT) {  // lifetime ran out (first-seen age is +-1 tick): no impact
        kind = -1; found = true; const r1 = R + Math.max(0, h); hx = px * r1; hy = py * r1; hz = pz * r1;
      }
      if (!found) {                                              // not resolved (e.g. a cocoon we missed): sparks at the end point
        const r1 = R + Math.max(0, h); hx = px * r1; hy = py * r1; hz = pz * r1;
        nx = -dx; ny = -dy; nz = -dz; kind = 2;
      }
      const rec = recPool.pop() || { id: 0, t: 0, x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, kind: 0, team: 0, splash: false };
      rec.id = id; rec.t = prev.t + k * TICK_MS; rec.x = hx; rec.y = hy; rec.z = hz; rec.nx = nx; rec.ny = ny; rec.nz = nz;
      rec.kind = kind; rec.team = team; rec.splash = false;
      deaths.set(id, rec);
      if (pending.length >= 256) { const old = pending.shift(); deaths.delete(old.id); recPool.push(old); }
      pending.push(rec);
    }
  }
  const dustCols = new Map(), cDust = new THREE.Color(), cNeutral = new THREE.Color('#d8cfc0');
  function dustColor(x, y, z) {
    const rg = planet.regions;
    if (!rg || !rg.centers) return cNeutral;
    const l = Math.hypot(x, y, z) || 1;
    tmpP[0] = x / l; tmpP[1] = y / l; tmpP[2] = z / l;
    const b = rg.biomes[regionOf(tmpP, rg.centers)];
    let c = dustCols.get(b);
    if (!c) { c = new THREE.Color(GROUND[b] ? GROUND[b][2] : '#d8cfc0').lerp(cNeutral, 0.25); dustCols.set(b, c); }
    return c;
  }
  const tmpP = [0, 0, 0], lastImpact = [0, 0, 0, -1];
  /** 9 Dec S1: ground impact by region: moss dust, ice splinters, lava sparks, a sand puff, petals (existing fx only). */
  function biomeHit(x, y, z) {
    const rg = planet.regions;
    if (!rg || !rg.centers) return;
    const l = Math.hypot(x, y, z) || 1, ux = x / l, uy = y / l, uz = z / l;
    tmpP[0] = ux; tmpP[1] = uy; tmpP[2] = uz;
    const b = rg.biomes[regionOf(tmpP, rg.centers)];
    if (b === 'ice') fx.glint(x, y, z, ux, uy, uz);
    else if (b === 'lava') fx.embers(x, y, z, ux, uy, uz, 4);
    else if (b === 'meadow') fx.elementMuzzle(4, x, y, z, ux, uy, uz);
    else fx.impact(x, y, z, ux, uy, uz, 0, dustColor(x, y, z));   // moss: green-blue dust, desert: sand puff
  }
  const FX_FAR2 = 55 * 55;                                  // u^2: effects beyond this from the camera are skipped (fog)
  const farFromCamera = (x, y, z) => { const c = camera.position, dx = x - c.x, dy = y - c.y, dz = z - c.z; return dx * dx + dy * dy + dz * dz > FX_FAR2; };
  let impacts = 0;
  /** Play the impacts whose time has come (own projectiles on the own clock, the rest on the interpolated clock). */
  function drainImpacts(rt, rtOwn) {
    for (let i = 0; i < pending.length; i++) {
      const d = pending[i], own = ownIds.has(d.id);
      if (d.t > (own ? rtOwn : rt)) continue;
      lastImpact[0] = d.x; lastImpact[1] = d.y; lastImpact[2] = d.z; lastImpact[3] = d.kind; impacts++;
      const far = farFromCamera(d.x, d.y, d.z);                  // v5: no particles for impacts nobody can see
      if (d.kind >= 0 && !far && (own ? rtOwn : rt) - d.t < 1500) {
        const srf = d.kind === 0 && ACTIVE.t ? ACTIVE.t.surface(d.x, d.y, d.z) : 0;   // 6 Dec: fountain / shards / lava spray
        if (srf) { const l = Math.hypot(d.x, d.y, d.z) || 1; fx.surfaceHit(d.x, d.y, d.z, d.x / l, d.y / l, d.z / l, srf); if (onStep) onStep(srf, d.x, d.y, d.z, false, 2); }
        else if (d.team >= 0 && d.team < 5) fx.elementHit(d.team, d.x, d.y, d.z, d.nx, d.ny, d.nz, d.kind);   // 6 Dec: impact per element
        if (!srf && d.kind === 0) biomeHit(d.x, d.y, d.z);   // 9 Dec S1: plus what the ground is made of
        else {
          const col = d.kind === 0 ? dustColor(d.x, d.y, d.z) : fxCol[d.team] || fxCol[0];
          fx.impact(d.x, d.y, d.z, d.nx, d.ny, d.nz, d.kind, col);
        }
        if (onImpact && !srf) onImpact(d.team, d.x, d.y, d.z, d.kind);
      }
      if (d.splash && !far) {
        const l = Math.hypot(d.x, d.y, d.z) || 1, wp = weaponFor(d.team, config), r = Math.max(0.8, wp.splashRadius || 1.5);
        if (projStyle(d.team).splash === 'spores') fx.spores(d.x, d.y, d.z, d.x / l, d.y / l, d.z / l, fxCol[d.team] || fxCol[0], r);
        else fx.shock(d.x, d.y, d.z, d.x / l, d.y / l, d.z / l, fxCol[d.team] || fxCol[0], r);
      }
      deaths.delete(d.id); firstSeen.delete(d.id); ownIds.delete(d.id);
      pending[i] = pending[pending.length - 1]; pending.pop(); i--;
      recPool.push(d);
    }
  }

  function drainEvents(rt) {
    while (evHead !== evTail && evT[evHead] <= rt) {
      const e = evRef[evHead]; evRef[evHead] = null; evHead = (evHead + 1) % EVQ;
      playEvent(e);
    }
  }

  // ---- scratch (no allocations in the hot path) ----
  const vP = new THREE.Vector3(), vF = new THREE.Vector3(), vR = new THREE.Vector3(), vT = new THREE.Vector3();
  const m4 = new THREE.Matrix4();
  const pivotUp = new THREE.Vector3(0, 1, 0);        // smoothed unit vector under the camera pivot
  const camFwd = new THREE.Vector3(0, 0, -1);        // camera yaw: tangent at pivotUp, parallel-transported
  const camRight = new THREE.Vector3(1, 0, 0);
  const camDir = new THREE.Vector3(0, 0, -1);        // actual camera look direction (world)
  const pivot = new THREE.Vector3();
  const localP = new THREE.Vector3(0, 1, 0);         // rendered local player position (unit)
  const localFace = new THREE.Vector3(0, 0, 1);
  let camPitch = -0.12, camDist = CAM.back, camLift = 0, localLift = 0;
  let zoom = 1, zoomGoal = 1;   // 9 Dec S2 light zoom: magnification (1 = off), eased
  let fovAdd = 0, fovGoal = 0, fovHold = 0, dipY = 0;   // 6 Dec gamefeel: speed FOV kick (deg), landing camera dip (u)
  let kickX = 0, kickV = 0;                             // recoil spring (rad, rad/s) on top of camPitch, never permanent
  const aimDir = new THREE.Vector3(0, 0, -1);          // un-kicked look direction: the crosshair ray (aim stays exact during a kick)
  let haveCam = false, haveLocal = false;             // camera snaps to the local player the first time we see him
  let localVis = null;
  const frameOut = {
    up: [0, 1, 0], forward: [0, 0, -1], right: [1, 0, 0], camPitch: 0, radius: R,
    muzzleWorld: [0, R, 0], muzzleOffset: config.weapon.muzzleOffset, pitchMax: config.weapon.pitchMax,
    crosshairTarget: null, playerScreen: { x: 0, y: 0 }, cursorWorld: null, locked: false,
    lift: 0, eyeHeight: EYE,                           // v4: jump height of the local player and eye height (convergence)
  };
  const crossArr = [0, 0, 0];
  const cross = { targetType: null, targetId: -1, distance: 0, assistOn: false, assistYaw: 0, assistPitch: 0, assistDist: 0, enemyId: -1 };
  // 12 Dec mobile: touch aim help. Nearest enemy within ASSIST.cone of the crosshair (angle from the camera ray), so the
  // touch camera can be pulled onto him (input.js) and auto-fire knows an enemy is under the crosshair (main.js).
  const ASSIST = { cone: 0.22, range: 38 };
  const aCamUp = new THREE.Vector3(), aCamRt = new THREE.Vector3(), aTo = new THREE.Vector3();
  const rayOut = { t: 0 };
  const ndc = new THREE.Vector3(), ray = new THREE.Vector3(), scr = { x: 0, y: 0 };
  let localTeam = -1;
  const SUNW = new THREE.Vector3(0.45, 0.8, 0.4).normalize();

  /** Parallel transport: project the old forward onto the new tangent plane (no pole flip). */
  function transport(fwd, up) {
    fwd.addScaledVector(up, -fwd.dot(up));
    if (fwd.lengthSq() < 1e-8) {               // degenerate: pick any perpendicular
      fwd.set(0, 1, 0).addScaledVector(up, -up.y);
      if (fwd.lengthSq() < 1e-8) fwd.set(1, 0, 0).addScaledVector(up, -up.x);
    }
    fwd.normalize();
  }

  /** Orient a root at unit p facing f (tangent); Y = up, Z = face. */
  function place(root, px, py, pz, fx, fy, fz, lift = 0) {
    vP.set(px, py, pz).normalize();
    vF.set(fx, fy, fz).addScaledVector(vP, -(fx * vP.x + fy * vP.y + fz * vP.z));
    if (vF.lengthSq() < 1e-8) vF.copy(camFwd).addScaledVector(vP, -camFwd.dot(vP));
    vF.normalize();
    vR.crossVectors(vP, vF);
    m4.makeBasis(vR, vP, vF);
    root.quaternion.setFromRotationMatrix(m4);
    root.position.copy(vP).multiplyScalar(R + lift);
  }

  /** World -> CSS px. Returns false when behind the planet, behind the camera or off screen. */
  function project(px, py, pz, out, lift) {
    vT.set(px, py, pz);
    const l = vT.length();
    if (l < 1.5) vT.multiplyScalar((R + lift) / l);       // unit vector given
    ray.copy(vT).sub(camera.position);
    const len = ray.length(); ray.divideScalar(len);
    const b = camera.position.dot(ray), c = camera.position.lengthSq() - R * R * 0.998;
    const disc = b * b - c;
    if (disc > 0) { const tHit = -b - Math.sqrt(disc); if (tHit > 0 && tHit < len - 0.3) return false; }
    ndc.copy(vT).project(camera);
    if (ndc.z > 1 || ndc.x < -1.2 || ndc.x > 1.2 || ndc.y < -1.2 || ndc.y > 1.2) return false;
    out.x = (ndc.x * 0.5 + 0.5) * cssW; out.y = (-ndc.y * 0.5 + 0.5) * cssH;
    return true;
  }
  const projectPop = (p, out) => project(p[0], p[1], p[2], out, BODY_H + 0.5);

  // ---- juice ----
  let shakeAmp = 0, shakeDur = 0.25, shakeT = 0;
  function shake(amount = 0.3, duration = 0.25) {
    const current = shakeT > 0 ? shakeAmp * shakeT / shakeDur : 0;
    if (amount >= current) { shakeAmp = amount; shakeDur = Math.max(0.01, duration); shakeT = shakeDur; }
  }

  // ---- stats ----
  const ring = new Float32Array(2048), ringT = new Float64Array(2048);
  let head = 0, count = 0, lastNow = 0;
  const sortBuf = new Float32Array(2048);
  const statsObj = { fps: 0, low1: 0, frameMs: 0, samples: 0 };
  let statsAt = 0, statsCalcAt = -1e9;
  function computeStats(now) {
    let n = 0, sum = 0;
    for (let i = 0; i < count; i++) {
      const k = (head - 1 - i + ring.length) % ring.length;
      if (now - ringT[k] > 5000) break;
      sortBuf[n++] = ring[k]; sum += ring[k];
    }
    if (!n) return statsObj;
    const s = sortBuf.subarray(0, n); s.sort();
    const worst = Math.max(1, Math.floor(n / 100));
    let ws = 0; for (let i = n - worst; i < n; i++) ws += s[i];
    statsObj.fps = 1000 * n / sum; statsObj.low1 = 1000 * worst / ws; statsObj.frameMs = sum / n; statsObj.samples = n;
    return statsObj;
  }
  function onKey(e) {
    if (e.code === 'F3') { e.preventDefault(); overlay.f3 = !overlay.f3; }
  }
  addEventListener('keydown', onKey);

  // ---- camera ----
  function yawBy(a) {
    if (!a) return;
    camRight.crossVectors(camFwd, pivotUp);
    const c = Math.cos(a), s = Math.sin(a);
    camFwd.multiplyScalar(c).addScaledVector(camRight, s);
    transport(camFwd, pivotUp);
  }

  // c3 killcam (7 Dec): while you are a cocoon, the camera turns to whoever took you down (focusT seconds);
  // moving the mouse hands the camera back at once. The killer gets a name label in his race colour.
  let focusId = -1, focusT = 0;
  const _fT = new THREE.Vector3();
  function focusCamera(dt) {
    if (focusT <= 0) return;
    focusT -= dt;
    const v = visById.get(focusId);
    if (!v || !v.root.visible || !localVis || !localVis.infected) { focusT = 0; return; }
    _fT.set(v.p[0], v.p[1], v.p[2]).normalize();
    if (!tangentTo(pivotUp, _fT, vT)) return;
    const k = 1 - Math.exp(-5 * dt);
    camFwd.lerp(vT, k); transport(camFwd, pivotUp);
    const dist = Math.acos(Math.max(-1, Math.min(1, pivotUp.dot(_fT)))) * R;
    const want = Math.max(CAM.pitchMin, Math.min(CAM.pitchMax, -0.05 - 0.6 / Math.max(2, dist)));
    camPitch += (want - camPitch) * k;
  }
  function tangentTo(up, p, out) {   // unit tangent at up pointing toward p
    out.copy(p).addScaledVector(up, -up.dot(p));
    const l = out.length();
    if (l < 1e-6) return false;
    out.multiplyScalar(1 / l); return true;
  }

  function updateCamera(dt, nowS) {
    focusCamera(dt);
    if (haveLocal) {
      const jump = pivotUp.distanceTo(localP) * R;
      if (!haveCam || jump > CAM.snapDist) {
        pivotUp.copy(localP);
        camFwd.copy(localFace); transport(camFwd, pivotUp);   // look where the player faces after a teleport/respawn
        camLift = localLift; camDist = CAM.back;
        haveCam = true;
      } else {
        pivotUp.lerp(localP, 1 - Math.exp(-CAM.follow * (fpActive ? 3 : 1) * dt)).normalize();   // first person: tighter
        camLift += (localLift - camLift) * (1 - Math.exp(-CAM.liftFollow * dt));
      }
    }
    // 6 Dec gamefeel: FOV widens on dash / pad launch (held until landing when fovHold < 0), landing dips the camera
    if (fovHold > 0) fovHold = Math.max(0, fovHold - dt);
    if (fovHold === 0) fovGoal = 0;
    fovAdd += (fovGoal - fovAdd) * (1 - Math.exp(-(fovGoal > fovAdd ? 14 : 4) * dt));
    if (Math.abs(fovAdd) < 0.02 && fovGoal === 0) fovAdd = 0;
    zoom += (zoomGoal - zoom) * (1 - Math.exp(-CAM.zoomRate * dt)); if (Math.abs(zoom - zoomGoal) < 1e-3) zoom = zoomGoal;   // 9 Dec S2
    const fv0 = CAM.fov + fovAdd, fv = zoom === 1 ? fv0 : 2 * Math.atan(Math.tan(fv0 * Math.PI / 360) / zoom) * 180 / Math.PI;
    if (Math.abs(camera.fov - fv) > 0.01) { camera.fov = fv; camera.updateProjectionMatrix(); }
    dipY *= Math.exp(-7 * dt); if (dipY > -0.002) dipY = 0;
    transport(camFwd, pivotUp);
    camRight.crossVectors(camFwd, pivotUp);
    // recoil (9 Dec S1): kickV is the target, decaying calmly; kickX follows it fast (stable for any dt)
    if (kickX !== 0 || kickV !== 0) {
      kickV *= Math.exp(-CAM.kickReturn * dt);
      kickX += (kickV - kickX) * (1 - Math.exp(-CAM.kickRise * dt));
      if (Math.abs(kickX) < 1e-5 && Math.abs(kickV) < 1e-5) kickX = kickV = 0;
    }
    aimDir.copy(camFwd).multiplyScalar(Math.cos(camPitch)).addScaledVector(pivotUp, Math.sin(camPitch));
    const cp = Math.cos(camPitch + kickX), sp = Math.sin(camPitch + kickX);
    camDir.copy(camFwd).multiplyScalar(cp).addScaledVector(pivotUp, sp);
    if (fpActive) {                                          // 7 Dec first person: the camera is the eye
      pivot.copy(pivotUp).multiplyScalar(R + camLift + EYE + dipY);
      camera.position.copy(pivot);
      camDist = 0;
      if (shakeT > 0) {
        shakeT -= dt;
        const a = shakeAmp * Math.max(0, shakeT / shakeDur) * CAM.shakeScale * 0.35;
        camera.position.addScaledVector(camRight, a * Math.sin(nowS * 71.3)).addScaledVector(pivotUp, a * Math.sin(nowS * 53.9 + 1.7));
      }
      camera.up.copy(pivotUp);
      vT.copy(camera.position).addScaledVector(camDir, 12);
      camera.lookAt(vT);
      camera.updateMatrixWorld();
      camera.getWorldDirection(camDir);
      placeSun();
      return;
    }
    pivot.copy(pivotUp).multiplyScalar(R + camLift + dipY + CAM.up).addScaledVector(camRight, CAM.right);
    // light collision: pull in when an object is between pivot and camera, ease back out
    let want = CAM.back;
    const hit = world.raycast(pivot.x, pivot.y, pivot.z, -camDir.x, -camDir.y, -camDir.z, 0, want + CAM.clearance, rayOut);
    if (hit >= 0) want = Math.max(CAM.minDist, rayOut.t - CAM.clearance);
    if (ACTIVE.t) for (let t = 0.5; t <= want; t += 0.5) {   // 6 Dec terrain: a hill behind you
      const x = pivot.x - camDir.x * t, y = pivot.y - camDir.y * t, z = pivot.z - camDir.z * t;
      if (Math.hypot(x, y, z) < R + ACTIVE.t.solid(x, y, z) + CAM.groundClear) { want = Math.max(CAM.minDist, t - 0.35); break; }
    }
    camDist = want < camDist ? want : camDist + (want - camDist) * (1 - Math.exp(-CAM.pushOut * dt));
    camera.position.copy(pivot).addScaledVector(camDir, -camDist);
    const cl = camera.position.length();
    const cg = R + (ACTIVE.t ? ACTIVE.t.solid(camera.position.x, camera.position.y, camera.position.z) : 0) + CAM.groundClear;
    if (cl < cg) camera.position.multiplyScalar(cg / cl);
    if (shakeT > 0) {
      shakeT -= dt;
      const a = shakeAmp * Math.max(0, shakeT / shakeDur) * CAM.shakeScale;
      camera.position.addScaledVector(camRight, a * Math.sin(nowS * 71.3)).addScaledVector(pivotUp, a * Math.sin(nowS * 53.9 + 1.7));
    }
    camera.up.copy(pivotUp);
    vT.copy(pivot).addScaledVector(camDir, 12);
    camera.lookAt(vT);
    camera.updateMatrixWorld();
    camera.getWorldDirection(camDir);
    placeSun();
  }
  /** sun: mostly overhead wherever you are, from a fixed compass side so turning does not move the light */
  let sunTilt = MOOD.sunTilt[0];   // 8 Dec: the sun sets over the match (mood.js)
  function placeSun() {
    vT.copy(SUNW).addScaledVector(pivotUp, -SUNW.dot(pivotUp));
    if (vT.lengthSq() > 1e-6) vT.normalize().multiplyScalar(sunTilt);
    vT.add(pivotUp).normalize();
    sun.target.position.copy(pivotUp).multiplyScalar(R);
    sun.position.copy(sun.target.position).addScaledVector(vT, 50);
    sun.target.updateMatrixWorld();
  }
  // 6 Dec world viewer (dashboard, mobile): an outside controller places the camera; the view follows it with the
  // shadow box, culling, sky and region effects. fn(camera, dt) sets camera.position / up and looks.
  let freeCam = null;
  function freeFrame(dt) {
    freeCam(camera, dt);
    camera.updateMatrixWorld();
    pivotUp.copy(camera.position).normalize();
    camera.getWorldDirection(camDir);
    camFwd.copy(camDir); transport(camFwd, pivotUp);
    placeSun();
  }

  /** Crosshair: ray from the camera through the screen centre vs. players, objects and the planet. */
  function updateCrosshair(localId) {
    const o = camera.position, d = aimDir;
    const tmin = Math.max(0, (pivot.x - o.x) * d.x + (pivot.y - o.y) * d.y + (pivot.z - o.z) * d.z);
    let best = tmin + CAM.aimRange, type = null, id = -1;
    // planet
    if (ACTIVE.t) {                                          // 6 Dec terrain: march the hills (0.4 u steps, then bisect)
      const T = ACTIVE.t, below = (t) => { const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t; return Math.hypot(x, y, z) < R + T.solid(x, y, z); };
      let prev = tmin;
      for (let t = tmin + 0.4; t < best; t += 0.4) {
        if (below(t)) { let a = prev, z = t; for (let k = 0; k < 6; k++) { const m = (a + z) / 2; if (below(m)) z = m; else a = m; } best = z; type = 'ground'; break; }
        prev = t;
      }
    } else {
      const b = o.dot(d), c = o.lengthSq() - R * R, disc = b * b - c;
      if (disc > 0) { const t = -b - Math.sqrt(disc); if (t > tmin && t < best) { best = t; type = 'ground'; } }
    }
    // objects
    const oi = world.raycast(o.x, o.y, o.z, d.x, d.y, d.z, tmin, best, rayOut);
    if (oi >= 0) { best = rayOut.t; type = 'object'; id = oi; }
    // players
    for (let i = 0; i < pool.length; i++) {
      const v = pool[i];
      if (!v.root.visible || v.id === localId) continue;
      const p = v.root.position;
      const l = p.length();
      const r = v.infected ? COCOON_R : BODY_R, h = v.infected ? COCOON_H : BODY_H;
      const t = rayCylinder(o.x, o.y, o.z, d.x, d.y, d.z, p.x, p.y, p.z, p.x / l, p.y / l, p.z / l, r, h);
      if (t > tmin && t < best) { best = t; type = 'player'; id = v.id; }
    }
    // 12 Dec mobile: aim-help target (enemy closest to the crosshair direction, body centre)
    cross.assistOn = false; cross.enemyId = -1;
    let myTeam = -1;
    for (let i = 0; i < pool.length; i++) if (pool[i].id === localId) { myTeam = pool[i].team; break; }
    if (myTeam >= 0) {
      aCamUp.set(0, 1, 0).applyQuaternion(camera.quaternion); aCamRt.crossVectors(d, aCamUp).normalize();
      let bestA = ASSIST.cone;
      for (let i = 0; i < pool.length; i++) {
        const v = pool[i];
        if (!v.root.visible || v.id === localId || v.infected || v.team < 0 || v.team === myTeam) continue;
        const p = v.root.position, l = p.length();
        aTo.copy(p).addScaledVector(p, BODY_H * 0.5 / l).sub(o);
        const dist = aTo.length(), fwd = aTo.dot(d);
        if (fwd <= 0 || dist > tmin + ASSIST.range) continue;
        const ang = Math.acos(Math.min(1, fwd / dist));
        if (ang < bestA) {
          bestA = ang; cross.assistOn = true; cross.enemyId = v.id; cross.assistDist = dist;
          cross.assistYaw = Math.atan2(aTo.dot(aCamRt), fwd); cross.assistPitch = Math.atan2(aTo.dot(aCamUp), fwd);
        }
      }
    }
    const mx = localP.x * (R + localLift + MUZZLE), my = localP.y * (R + localLift + MUZZLE), mz = localP.z * (R + localLift + MUZZLE);
    frameOut.muzzleWorld[0] = mx; frameOut.muzzleWorld[1] = my; frameOut.muzzleWorld[2] = mz;
    if (type) {
      crossArr[0] = o.x + d.x * best; crossArr[1] = o.y + d.y * best; crossArr[2] = o.z + d.z * best;
      frameOut.crosshairTarget = crossArr;
      cross.distance = Math.hypot(crossArr[0] - mx, crossArr[1] - my, crossArr[2] - mz);
    } else {
      // v4: nothing under the crosshair (sky just above the close horizon of this small planet): aim at a virtual point
      // on the ray at about projectile range, so the shot follows the crosshair instead of diving into the ground
      const ts = tmin + CAM.skyAim;
      crossArr[0] = o.x + d.x * ts; crossArr[1] = o.y + d.y * ts; crossArr[2] = o.z + d.z * ts;
      frameOut.crosshairTarget = crossArr; cross.distance = 0;
    }
    frameOut.crosshairSky = !type;
    cross.targetType = type; cross.targetId = id;
  }

  // ---- v4 projectiles ----
  let pair0 = null, pair1 = null;
  function pickPair(t) {
    let i = buf.length - 1;
    while (i > 0 && buf[i - 1].t > t) i--;
    if (i === 0 && t < buf[0].t) pair0 = pair1 = buf[0];
    else if (t >= buf[buf.length - 1].t) pair0 = pair1 = buf[buf.length - 1];
    else { pair0 = buf[i - 1]; pair1 = buf[i]; }
  }
  function spawnGhosts(team, spread, lift) {
    const wp = weaponFor(team, config), sp = wp.projectileSpeed || 0;
    if (!(sp > 0)) return;
    const a = maOut, up = a.p, d = a.dir;
    const sx = up[1] * d[2] - up[2] * d[1], sy = up[2] * d[0] - up[0] * d[2], sz = up[0] * d[1] - up[1] * d[0];
    const sprd = Math.min(spread, wp.spreadMax > 0 ? wp.spreadMax : Infinity);
    for (let n = 0; n < (wp.pellets || 1); n++) {
      let yaw = 0, de = 0;
      if (sprd > 0) { const r = sprd * Math.sqrt(Math.random()), phi = 2 * Math.PI * Math.random(); yaw = r * Math.cos(phi); de = r * Math.sin(phi); }
      const cy = Math.cos(yaw), sy2 = Math.sin(yaw);
      let dx = d[0] * cy + sx * sy2, dy = d[1] * cy + sy * sy2, dz = d[2] * cy + sz * sy2;
      const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
      let e = a.elev + de; e = e > 1.3 ? 1.3 : e < -1.3 ? -1.3 : e;
      if (ghosts.length >= 48) ghosts.shift();
      ghosts.push({ t0: performance.now(), life: wp.lifetime || 1, row: [-1, team, up[0], up[1], up[2], dx, dy, dz, a.h + lift, sp * Math.sin(e), sp * Math.cos(e)] });
    }
  }
  // The server's own projectile replaces the oldest ghost that is about one ping old (the same shot). Younger ghosts
  // belong to later shots; ghosts that already ended (short-lived Dune pellets) leave nothing to replace.
  function takeGhost() {
    const now = performance.now(), minAge = pingMs - 120;
    for (let i = 0; i < ghosts.length; i++) {
      const age = now - ghosts[i].t0;
      if (age >= minAge) { if (GHOST.dbg) GHOST.dbg.push(['ghost', age]); ghosts.splice(i, 1); return; }
    }
  }
  function drawGhosts(nowMs) {
    const limit = pingMs + GHOST.extra;
    for (let i = 0; i < ghosts.length; i++) {
      const gh = ghosts[i], ms = nowMs - gh.t0, tau = ms / 1000, j = gh.row;
      const g = weaponFor(j[J_TEAM], config).gravity || 0;
      const h = j[J_H] + j[J_VH] * tau - 0.5 * g * tau * tau;
      if (ms > limit || tau > gh.life || h < 0.05) { ghosts.splice(i, 1); i--; continue; }
      drawProjectile(j, tau, 0, tau);
    }
  }
  function drawProjectiles(e0, e1, t, own) {
    const rows = e1.snap.projectiles || NONE;
    for (let i = 0; i < rows.length; i++) {
      const j = rows[i];
      if (ownIds.has(j[J_ID]) !== own) continue;
      if (e0 !== e1 && !e0.pids.has(j[J_ID]) && t < e1.t) continue;   // fired after e0: appears when the clock reaches it
      let tau = (t - e1.t) / 1000; const cap = own ? 0.5 : 0.25; if (tau > cap) tau = cap;
      if (own && GHOST.dbg && !GHOST.seen.has(j[J_ID])) { GHOST.seen.add(j[J_ID]); GHOST.dbg.push(['real', t - firstSeen.get(j[J_ID]), performance.now()]); }
      drawProjectile(j, tau, t);
    }
    if (e0 === e1) return;
    const rows0 = e0.snap.projectiles || NONE;                       // ended between e0 and e1: fly on until the impact
    for (let i = 0; i < rows0.length; i++) {
      const j = rows0[i], id = j[J_ID];
      if (e1.pids.has(id) || ownIds.has(id) !== own) continue;
      const d = deaths.get(id);
      if (!d || t >= d.t) continue;
      drawProjectile(j, (t - e0.t) / 1000, t);
    }
  }
  function drawProjectile(j, tau, t, age) {
    const team = j[J_TEAM], wp = weaponFor(team, config), sp = wp.projectileSpeed || 1, g = wp.gravity;
    const vh0 = j[J_VH] || 0, h0 = j[J_H] != null ? j[J_H] : MUZZLE;
    const hs = j[J_HS] != null ? j[J_HS] : Math.sqrt(Math.max(0, sp * sp - vh0 * vh0));
    let h = h0 + vh0 * tau - 0.5 * g * tau * tau; if (h < 0.02) h = 0.02;
    const vh = vh0 - g * tau;
    const ang = hs * tau / R, ca = Math.cos(ang), sa = Math.sin(ang);
    const px = j[J_PX], py = j[J_PX + 1], pz = j[J_PX + 2], dx = j[J_DX], dy = j[J_DX + 1], dz = j[J_DX + 2];
    const nx = px * ca + dx * sa, ny = py * ca + dy * sa, nz = pz * ca + dz * sa;
    const ex = dx * ca - px * sa, ey = dy * ca - py * sa, ez = dz * ca - pz * sa;
    const v = Math.hypot(hs, vh) || 1, kh = hs / v, kv = vh / v, rr = R + h;
    const fs = firstSeen.get(j[J_ID]);
    const maxLen = projStyle(team).len || TRACER.length, minLen = Math.min(0.35, maxLen);
    let len = age != null ? age * sp + minLen : fs != null ? (t - fs) / 1000 * sp + minLen : maxLen;        // tracer grows out of the muzzle (v5: max per weapon)
    if (len > maxLen) len = maxLen; else if (len < minLen) len = minLen;
    const ddx = ex * kh + nx * kv, ddy = ey * kh + ny * kv, ddz = ez * kh + nz * kv, hx = nx * rr, hy = ny * rr, hz = nz * rr;
    proj.add(hx, hy, hz, ddx, ddy, ddz, nx, ny, nz, team, len, j[J_ID]);
    if (onWhiz) nearMiss(j[J_ID], team, hx, hy, hz);   // 9 Dec S1: near-miss zip
    // 6 Dec "echte elementen": trail bits along the stretch flown this frame (near the camera, capped per frame)
    const st = projStyle(team);
    if (st.trail && trailBudget > 0 && Math.random() < st.trail * pdt * 1.6 && !nearFar(hx, hy, hz)) {
      trailBudget--;
      const back = Math.random() * Math.min(len, sp * pdt);
      fx.trail(team, hx - ddx * back, hy - ddy * back, hz - ddz * back, ddx, ddy, ddz, nx, ny, nz);
    }
  }
  // 9 Dec S1: an enemy projectile passing within FEEL.whizDist of the own head -> onWhiz(pan -1..1, closeness 0..1), once per projectile
  const whizzed = new Set();
  function nearMiss(id, team, x, y, z) {
    if (!localVis || localVis.infected || whizzed.has(id) || ownIds.has(id)) return;
    if (FEEL.whizEnemyOnly && team === localVis.team) return;
    const p = localVis.root.position, l = p.length() || 1, k = 1 / l;
    const qx = x - (p.x + p.x * k), qy = y - (p.y + p.y * k), qz = z - (p.z + p.z * k);   // from 1 u above the feet
    const d2 = qx * qx + qy * qy + qz * qz;
    if (d2 > FEEL.whizDist * FEEL.whizDist) return;
    if (whizzed.size > 500) whizzed.clear();
    whizzed.add(id);
    const c = camera.position, cx = x - c.x, cy = y - c.y, cz = z - c.z, cl = Math.hypot(cx, cy, cz) || 1;
    const pan = Math.max(-1, Math.min(1, (cx * camRight.x + cy * camRight.y + cz * camRight.z) / cl * 1.6));
    onWhiz(pan, 1 - Math.sqrt(d2) / FEEL.whizDist);
  }
  const TRAIL_BUDGET = 70, TRAIL_FAR2 = 38 * 38;
  let pdt = 1 / 60, trailBudget = TRAIL_BUDGET;
  const nearFar = (x, y, z) => { const c = camera.position, dx = x - c.x, dy = y - c.y, dz = z - c.z; return dx * dx + dy * dy + dz * dz > TRAIL_FAR2; };

  // ---- frame ----
  let frameNo = 0;
  // 7 Dec (Dennis: "op de pc haperen de poppetjes"): the prediction moves 30x per second; a 60-144 Hz screen showed
  // the own figure (and the camera that follows it) standing still between ticks and then jumping. Render the local
  // player between the previous and the newest predicted state instead (tickAlpha = fraction of the next tick).
  const lpPrev = [0, 1, 0], lpCur = [0, 1, 0], lpOut = [0, 1, 0], lfPrev = [0, 0, 1], lfCur = [0, 0, 1], lfOut = [0, 0, 1];
  let lpH0 = 0, lpH1 = 0, lpHave = false;
  const predS = { p: lpOut, face: lfOut, h: 0, pitch: null };
  function smoothPredicted(pr, tickAlpha) {
    const p = pr.p, f = pr.face, h = pr.h || 0;
    if (!lpHave || p[0] !== lpCur[0] || p[1] !== lpCur[1] || p[2] !== lpCur[2] || h !== lpH1) {
      const jump = !lpHave || p[0] * lpCur[0] + p[1] * lpCur[1] + p[2] * lpCur[2] < 0.995;   // respawn / teleport: no blend
      for (let c = 0; c < 3; c++) { lpPrev[c] = jump ? p[c] : lpCur[c]; lpCur[c] = p[c]; }
      lpH0 = jump ? h : lpH1; lpH1 = h;
      if (f) for (let c = 0; c < 3; c++) { lfPrev[c] = jump ? f[c] : lfCur[c]; lfCur[c] = f[c]; }
      lpHave = true;
    }
    const k = tickAlpha == null ? 1 : Math.max(0, Math.min(1, tickAlpha));
    let l = 0, lf = 0;
    for (let c = 0; c < 3; c++) { lpOut[c] = lpPrev[c] + (lpCur[c] - lpPrev[c]) * k; l += lpOut[c] * lpOut[c]; }
    l = Math.sqrt(l) || 1; for (let c = 0; c < 3; c++) lpOut[c] /= l;
    if (f) { for (let c = 0; c < 3; c++) { lfOut[c] = lfPrev[c] + (lfCur[c] - lfPrev[c]) * k; lf += lfOut[c] * lfOut[c]; } lf = Math.sqrt(lf) || 1; for (let c = 0; c < 3; c++) lfOut[c] /= lf; }
    predS.face = f ? lfOut : null;
    predS.h = pr.h != null ? lpH0 + (lpH1 - lpH0) * k : null;
    predS.pitch = pr.pitch;
    return predS;
  }

  function frame(nowMs, localId, predicted, tickAlpha) {
    resize();
    if (predicted && predicted.p) predicted = smoothPredicted(predicted, tickAlpha); else lpHave = false;
    const dtMs = lastNow ? Math.max(0, Math.min(250, nowMs - lastNow)) : 16.7;
    if (lastNow) { ring[head] = dtMs; ringT[head] = nowMs; head = (head + 1) % ring.length; if (count < ring.length) count++; }
    lastNow = nowMs;
    const dt = dtMs / 1000, nowS = nowMs / 1000;
    frameNo++;
    if (menu.on) { vm.update(dt, { on: false }); fpActive = false; menuFrame(dt, nowS); return; }

    // pick the two snapshots around the render time
    let s0 = null, s1 = null, alpha = 0, rt = 0;
    if (buf.length) {
      rt = nowMs - clockOffset - interpMs;
      let i = buf.length - 1;
      while (i > 0 && buf[i - 1].t > rt) i--;
      if (i === 0 && rt < buf[0].t) { s0 = s1 = buf[0]; alpha = 0; }
      else if (rt >= buf[buf.length - 1].t) { s0 = s1 = buf[buf.length - 1]; alpha = 0; }
      else { s0 = buf[i - 1]; s1 = buf[i]; alpha = (rt - s0.t) / Math.max(1, s1.t - s0.t); }
    }
    const newest = buf.length ? buf[buf.length - 1] : null;
    const localRow = newest ? newest.idx.get(localId) : null;
    if (localRow) localTeam = localRow[P_TEAM];
    lastLocalId = localId;
    if (s0) drainEvents(rt);

    // players
    localVis = null;
    const swarm = newest ? swarmTeam(newest.snap.teamCounts, config) : -1;   // A2 (8 Dec): the swarm glows
    if (s0) {
      const rows = s0.snap.players;
      for (let i = 0; i < rows.length; i++) {
        const a = rows[i], id = a[P_ID];
        const isLocal = id === localId;
        const b = s1.idx.get(id) || a;
        const d = isLocal && localRow ? localRow : a;             // discrete state
        const v = vis(id);
        const appeared = v.seen !== frameNo - 1;                 // not drawn last frame: joined / match start / respawn
        v.seen = frameNo;
        v.setTeam(d[P_TEAM]);
        v.swarm = d[P_TEAM] === swarm;
        { const o = origTeamOf.get(id); v.origTeam = o == null ? -1 : o; }   // 10 Dec brainstorm 4: clone remnant
        if (isLocal && predicted && predicted.p) {
          v.p[0] = predicted.p[0]; v.p[1] = predicted.p[1]; v.p[2] = predicted.p[2];
          const f = predicted.face;                               // face optional
          if (f) { v.f[0] = f[0]; v.f[1] = f[1]; v.f[2] = f[2]; }
          else { v.f[0] = d[P_FX]; v.f[1] = d[P_FX + 1]; v.f[2] = d[P_FX + 2]; }
        } else {
          // nlerp unit vectors; snap if the jump is large (teleport / respawn)
          const dp = a[P_PX] * b[P_PX] + a[P_PX + 1] * b[P_PX + 1] + a[P_PX + 2] * b[P_PX + 2];
          const k = dp < 0.995 ? 1 : alpha;
          for (let c = 0; c < 3; c++) {
            v.p[c] = a[P_PX + c] + (b[P_PX + c] - a[P_PX + c]) * k;
            v.f[c] = a[P_FX + c] + (b[P_FX + c] - a[P_FX + c]) * k;
          }
        }
        const fl = d[P_FLAGS] | 0;
        const infected = (fl & flags.INFECTED) !== 0;
        const invuln = (fl & flags.INVULN) !== 0;
        const prog = infected ? 1 - (d[P_INFT] || 0) / countdown : 0;   // ASSUMPTION: infectT counts down from countdown
        // aim pitch: snapshot column 13 (remote), camera pitch for yourself
        let pitch;
        if (isLocal) pitch = predicted && predicted.pitch != null ? predicted.pitch : Math.max(-PITCH_MAX, Math.min(PITCH_MAX, camPitch));
        else { const pa = a[P_PITCH] ?? 0, pb = b[P_PITCH] ?? pa; pitch = pa + (pb - pa) * alpha; }
        const popped = v.animate(dt, nowS, infected, prog, infected ? (killerTeam.has(id) ? killerTeam.get(id) : -1) : -1, invuln, pitch);
        if (invuln) kit.mat.shield.opacity = 0.16 + 0.14 * (0.5 + 0.5 * Math.sin(nowS * 12));
        // jump height: snapshot column 12; local player from prediction
        const jumpH = isLocal && predicted && predicted.h != null ? predicted.h
          : ((a[P_H] || 0) + ((b[P_H] || 0) - (a[P_H] || 0)) * alpha);
        const gnd = groundAt(v.p[0], v.p[1], v.p[2]);              // 6 Dec terrain: feet on the hills (wading in rivers)
        const lift = gnd + jumpH;
        v.lift = lift;
        v.locomote(dt, R, jumpH);
        // 6 Dec terrain feel: what the feet are in (water / ice / lava) picks the footstep effect and the idle effect
        const srf = ACTIVE.t && !infected && jumpH < 0.05 ? ACTIVE.t.surface(v.p[0], v.p[1], v.p[2]) : 0;
        if (v.stepEvt || srf) {
          const big = v.stepEvt === 2, stepped = !!v.stepEvt; v.stepEvt = 0;
          const fl2 = Math.hypot(v.p[0], v.p[1], v.p[2]) || 1, ux0 = v.p[0] / fl2, uy0 = v.p[1] / fl2, uz0 = v.p[2] / fl2;
          const top = srf === SURF.WATER || srf === SURF.LAVA ? ACTIVE.t.level : gnd;   // liquid surface or ground
          const gr = R + top + 0.06, gx = ux0 * gr, gy = uy0 * gr, gz = uz0 * gr;
          if (!infected && !farFromCamera(gx, gy, gz)) {
            if (stepped) {
              if (srf === SURF.WATER) fx.water(gx, gy, gz, ux0, uy0, uz0, big);
              else if (srf === SURF.ICE) { fx.glint(gx, gy, gz, ux0, uy0, uz0); if (big) fx.dust(gx, gy, gz, ux0, uy0, uz0, true); }
              else if (srf === SURF.LAVA) fx.embers(gx, gy, gz, ux0, uy0, uz0, big ? 8 : 3);
              else { fx.dust(gx, gy, gz, ux0, uy0, uz0, big); if ((isLocal || (gx - camera.position.x) ** 2 + (gy - camera.position.y) ** 2 + (gz - camera.position.z) ** 2 < MOOD.stepNear * MOOD.stepNear) && moodRegions.glowy[regionOf([ux0, uy0, uz0], moodRegions.centers)]) addStep(gx - ux0 * 0.06, gy - uy0 * 0.06, gz - uz0 * 0.06, nowS); }   // 8 Dec: glowing footprint
              if (onStep) onStep(srf, gx, gy, gz, isLocal, big ? 1 : 0);
            }
            v.fxT = (v.fxT || 0) - dt;
            if (srf && v.fxT <= 0) {                                    // continuous: ripples, glide glints, embers
              if (srf === SURF.WATER) { fx.ripple(gx, gy, gz, ux0, uy0, uz0, 0.7 + Math.random() * 0.4); v.fxT = 0.45; }
              else if (srf === SURF.ICE) { if (v.loco && v.loco.amp > 0.3) fx.glint(gx, gy, gz, ux0, uy0, uz0); v.fxT = 0.09; }
              else if (srf === SURF.LAVA) { fx.embers(gx, gy, gz, ux0, uy0, uz0, 2); v.fxT = 0.12; }
            }
          }
        }
        if (isLocal) localSurf = srf;
        if (isLocal && v.landAir) { dipY = Math.min(dipY, -Math.min(0.45, 0.06 + v.landAir * 0.22)); if (fovHold < 0) fovHold = 0; v.landAir = 0; }
        place(v.root, v.p[0], v.p[1], v.p[2], v.f[0], v.f[1], v.f[2], lift);
        v.root.visible = true;
        if (!infected && zones.count) { const pl = Math.hypot(v.p[0], v.p[1], v.p[2]) || 1; zoneP[0] = v.p[0] / pl; zoneP[1] = v.p[1] / pl; zoneP[2] = v.p[2] / pl; zones.ring(zoneP, d[P_TEAM]); }   // 9 Dec: buff/debuff ring
        // c3: enemy silhouette in race colour, growing with camera distance
        if (ENEMY_OUTLINE.on && !isLocal && localTeam >= 0 && d[P_TEAM] !== localTeam && !infected) {
          const dc = camera.position.distanceTo(v.root.position);
          v.setEnemyOutline(Math.max(0.35, Math.min(1, (dc - ENEMY_OUTLINE.near) / (ENEMY_OUTLINE.far - ENEMY_OUTLINE.near))));
        } else v.setEnemyOutline(0);
        if ((appeared && !infected) || popped) atmos.beam(v.p, config.teamColors[d[P_TEAM]] || '#ffffff');   // UFO beams you down
        if (popped) {                                             // cocoon split: pop in the new team colour
          const h = lift + 0.6;
          fx.split(vP.x * (R + h), vP.y * (R + h), vP.z * (R + h), vP.x, vP.y, vP.z, fxCol[v.glowTeam] || fxCol[0]);
          if (isLocal) shake(0.2, 0.2);
        }
        if (isLocal) {
          localP.set(v.p[0], v.p[1], v.p[2]).normalize(); localFace.set(v.f[0], v.f[1], v.f[2]);
          localLift = lift; haveLocal = true; localVis = v;
          // 8 Dec dash elements: cue once per field when you step in (own race = buff, other race = debuff)
          if (!infected && zones.count) {
            for (const z of zones.at([localP.x, localP.y, localP.z])) {
              const key = z.owner + ':' + z.a[0];
              if (zoneSeen.has(key)) continue;
              zoneSeen.add(key); if (zoneSeen.size > 64) zoneSeen.clear();
              if (onZoneEnter) onZoneEnter(z.team, z.team === d[P_TEAM], [localP.x, localP.y, localP.z]);
            }
          }
        }
      }
    }
    // hide players that are gone
    for (let i = 0; i < pool.length; i++) {
      const v = pool[i];
      if (v.seen !== frameNo && v.root.visible) { v.root.visible = false; overlay.hideLabel(v.id); }
    }

    // projectiles (v4): p*(R+h), extrapolated along the great circle with hs, height with vh and gravity.
    // Own projectiles run on the newest server clock (no interpolation delay), the rest on the interpolated clock.
    proj.begin(nowS); pdt = dt; trailBudget = TRAIL_BUDGET;
    if (s0) {
      const rtOwn = Math.max(rt, nowMs - clockOffset) + (GHOST.on ? ownLead : 0);
      drawProjectiles(s0, s1, rt, false);
      if (ownIds.size) { pickPair(rtOwn); drawProjectiles(pair0, pair1, rtOwn, true); }
      drainImpacts(rt, rtOwn);
    }
    if (ghosts.length) drawGhosts(performance.now());
    proj.end();
    fx.update(dt); skZonesUpdate(dt, nowS);   // 10 Dec C3 skill shapes
    zones.update(dt, farFromCamera);   // 8 Dec dash elements
    lavaErupt(dt, nowS, fx, ACTIVE.t, moodRegions.lava, R, farFromCamera);   // 8 Dec: lava eruptions (fx only)

    // camera + crosshair
    fpActive = fpOn && !freeCam && haveLocal && !!localVis && !localVis.infected && !localVis.splitting;
    if (freeCam) freeFrame(dt); else updateCamera(dt, nowS);
    if (localVis) localVis.root.visible = !fpActive && camDist > CAM.hideSelfDist;
    // first-person weapon: bob on the step clock, sway behind the mouse, landing dip, pulled back while dashing
    if (fpActive) {
      const c = Math.max(-1, Math.min(1, fpPrevFwd.dot(camFwd))), sgn = vT.crossVectors(fpPrevFwd, camFwd).dot(pivotUp) < 0 ? -1 : 1;
      const yr = dt > 0 ? sgn * Math.acos(c) / dt : 0, pr = dt > 0 ? (camPitch - fpPitch0) / dt : 0;
      fpYaw = yr;
      const L = localVis.loco;
      vm.update(dt, { on: true, team: localVis.team, phase: L.phase, amp: L.amp, yawRate: yr, pitchRate: pr, dip: dipY, speedK: fovAdd / 12 });
    } else vm.update(dt, { on: false });
    fpPrevFwd.copy(camFwd); fpPitch0 = camPitch;
    if (!freeCam) updateCrosshair(localId);
    world.update(dt, nowS, pivotUp, camera.position.length() - R);

    // input frame at the local player (yaw transported from the pivot onto the player's plane)
    vF.copy(camFwd); transport(vF, localP);
    vR.crossVectors(vF, localP);
    frameOut.up[0] = localP.x; frameOut.up[1] = localP.y; frameOut.up[2] = localP.z;
    frameOut.forward[0] = vF.x; frameOut.forward[1] = vF.y; frameOut.forward[2] = vF.z;
    frameOut.right[0] = vR.x; frameOut.right[1] = vR.y; frameOut.right[2] = vR.z;
    frameOut.camPitch = camPitch;
    frameOut.lift = localLift;
    if (project(localP.x, localP.y, localP.z, scr, localLift + MUZZLE)) { frameOut.playerScreen.x = scr.x; frameOut.playerScreen.y = scr.y; }

    // labels: teammates only (not yourself)
    for (let i = 0; i < pool.length; i++) {
      const v = pool[i];
      if (!v.root.visible) continue;
      if (focusT > 0 && v.id === focusId && v.id !== localId) {   // c3 killcam: name over the one who got you
        const name = names.get(v.id);
        if (name && project(v.p[0], v.p[1], v.p[2], scr, v.lift + BODY_H + 0.35)) overlay.showLabel(v.id, '▼ ' + name, config.teamColors[v.team], scr.x, scr.y);
        else overlay.hideLabel(v.id);
        continue;
      }
      if (v.id === localId || v.team !== localTeam || localTeam < 0) { overlay.hideLabel(v.id); continue; }
      const name = names.get(v.id);
      if (name && project(v.p[0], v.p[1], v.p[2], scr, v.lift + BODY_H + 0.35)) overlay.showLabel(v.id, name, config.teamColors[v.team], scr.x, scr.y);
      else overlay.hideLabel(v.id);
    }
    overlay.updatePops(dt, projectPop, scr);

    planet.setTime(nowS);
    lookFrame(dt, nowS);
    if (warmPending) prewarm();                       // new world meshes (welcome): warm them before their first real frame
    const nCull = cullFigures(); lastCull = nCull;
    post.render(scene, camera);
    for (let i = 0; i < nCull; i++) culled[i].root.visible = true;

    if (overlay.f3 && nowMs - statsAt > 250) {        // graph + text refresh 4x per second
      statsAt = nowMs;
      computeStats(nowMs);
      const inf = renderer.info.render;
      overlay.drawF3(ring, head, count, statsObj, `${inf.calls} calls ${(inf.triangles / 1000).toFixed(0)}k tris x${renderScale}`);
    }
  }

  /**
   * cameraFrame(pointer) -> shared frame object for input.sample (valid until the next call).
   * If pointer.takeLook exists (input.js v2) the mouse/stick look since the last call is applied to the camera here.
   */
  function cameraFrame(pointer) {
    if (pointer && pointer.takeLook) {
      const l = pointer.takeLook();
      if (focusT > 0 && (Math.abs(l.yaw) > 0.003 || Math.abs(l.pitch) > 0.003)) focusT = 0;   // c3: player takes over
      yawBy(l.yaw);
      camPitch = Math.max(CAM.pitchMin, Math.min(CAM.pitchMax, camPitch + l.pitch));
      frameOut.locked = !!pointer.locked;
      // keep the input frame in step with the yaw change of this frame
      vF.copy(camFwd); transport(vF, localP); vR.crossVectors(vF, localP);
      frameOut.forward[0] = vF.x; frameOut.forward[1] = vF.y; frameOut.forward[2] = vF.z;
      frameOut.right[0] = vR.x; frameOut.right[1] = vR.y; frameOut.right[2] = vR.z;
      frameOut.camPitch = camPitch;
    }
    return frameOut;
  }

  // ---- UI redesign 6 Dec: living menu background (orbiting camera, wandering figures of all races) ----
  const MENU = { walkers: 10, area: 6.5, speed: 2.1, orbit: 0.07, camDist: 11, camH: 3.4, lookH: 0.4, hopEvery: 16, shotEvery: 3.5 };   // 6 Dec: hops rarer (was 6), they walk now
  const menu = { on: false, ang: 0.6, walkers: null, U: new THREE.Vector3(0, 1, 0), F: new THREE.Vector3(0, 0, 1), Rt: new THREE.Vector3(1, 0, 0) };
  const mrand = (() => { let s = 12345; return () => ((s = (s * 1103515245 + 12345) >>> 0) / 4294967296); })();
  function menuWalker(i) {
    const v = new PlayerVis(kit, config); v.id = -100 - i; v.lift = 0; scene.add(v.root); v.setTeam(i % config.teamColors.length);
    const a = mrand() * Math.PI * 2, r = Math.sqrt(mrand()) * MENU.area;
    return { v, x: Math.cos(a) * r, z: Math.sin(a) * r, h: mrand() * Math.PI * 2, tx: 0, tz: 0, wait: mrand() * 2, hopT: -1, nextHop: 5 + mrand() * MENU.hopEvery, nextShot: 1 + mrand() * MENU.shotEvery };
  }
  function menuPick(w) { const a = mrand() * Math.PI * 2, r = Math.sqrt(mrand()) * MENU.area; w.tx = Math.cos(a) * r; w.tz = Math.sin(a) * r; }
  function menuTo(x, z, lift, out) {   // local plane -> unit position on the planet
    return out.copy(menu.U).multiplyScalar(R).addScaledVector(menu.Rt, x).addScaledVector(menu.F, z).normalize().multiplyScalar(1 + 0 * lift);
  }
  const mP = new THREE.Vector3(), mL = new THREE.Vector3();
  const MENU_LOOK = { cycle: 36, up: [0.5, 0.62], down: [0.88, 0.98] };
  function menuLookUp(t) {
    const ph = (t % MENU_LOOK.cycle) / MENU_LOOK.cycle, sm = (a, b, x) => { const k = Math.max(0, Math.min(1, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
    return sm(MENU_LOOK.up[0], MENU_LOOK.up[1], ph) * (1 - sm(MENU_LOOK.down[0], MENU_LOOK.down[1], ph));
  }
  function menuFrame(dt, nowS) {
    if (!menu.walkers) { menu.walkers = []; for (let i = 0; i < MENU.walkers; i++) { const w = menuWalker(i); menuPick(w); menu.walkers.push(w); } }
    for (const w of menu.walkers) {
      const v = w.v;
      if (w.wait > 0) { w.wait -= dt; }
      else {
        const dx = w.tx - w.x, dz = w.tz - w.z, d = Math.hypot(dx, dz);
        if (d < 0.4) { w.wait = 0.6 + mrand() * 2.2; menuPick(w); }
        else {
          const want = Math.atan2(dx, dz); let dh = want - w.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
          w.h += dh * (1 - Math.exp(-5 * dt));
          const s = MENU.speed * Math.min(1, d / 1.2);
          w.x += Math.sin(w.h) * s * dt; w.z += Math.cos(w.h) * s * dt;
        }
      }
      w.nextHop -= dt;
      if (w.nextHop <= 0 && w.hopT < 0) { w.hopT = 0; w.nextHop = 8 + mrand() * MENU.hopEvery; }
      let lift = 0;
      if (w.hopT >= 0) { w.hopT += dt; const T = 0.7; if (w.hopT >= T) w.hopT = -1; else lift = 1.4 * 4 * (w.hopT / T) * (1 - w.hopT / T); }
      w.nextShot -= dt;
      if (w.nextShot <= 0) { w.nextShot = 1.5 + mrand() * MENU.shotEvery; v.shot(); }
      menuTo(w.x, w.z, lift, mP);
      v.p[0] = mP.x; v.p[1] = mP.y; v.p[2] = mP.z;
      vT.copy(menu.Rt).multiplyScalar(Math.sin(w.h)).addScaledVector(menu.F, Math.cos(w.h));
      v.f[0] = vT.x; v.f[1] = vT.y; v.f[2] = vT.z;
      v.animate(dt, nowS, false, 0, -1, false, 0);
      v.lift = lift;
      v.locomote(dt, R, lift);
      v.stepEvt = 0;
      place(v.root, v.p[0], v.p[1], v.p[2], v.f[0], v.f[1], v.f[2], lift);
      v.root.visible = true;
    }
    // camera: slow orbit around the group, looking a little down at it
    menu.ang += dt * MENU.orbit;
    const ca = Math.cos(menu.ang), sa = Math.sin(menu.ang);
    vF.copy(menu.F).multiplyScalar(ca).addScaledVector(menu.Rt, sa);             // camera heading
    pivotUp.copy(menu.U); camFwd.copy(vF);
    camera.position.copy(menu.U).multiplyScalar(R + MENU.camH).addScaledVector(vF, -MENU.camDist);
    camera.up.copy(menu.U);
    const lu = menuLookUp(nowS);   // 8 Dec: every ~36 s the camera looks up at the sky show (the gas giant + space battle)
    vT.copy(menu.U).multiplyScalar(R + MENU.lookH).addScaledVector(vF, 2);
    if (lu > 0) {
      if (atmos.skyFocus) mL.copy(atmos.skyFocus).sub(camera.position).normalize(); else mL.set(0, 0, 0);
      if (mL.dot(menu.U) < 0.12 || mL.dot(vF) < -0.2) mL.copy(vF).addScaledVector(menu.U, 0.6).normalize();   // giant below the horizon / behind: look up ahead
      mL.multiplyScalar(40).add(camera.position);
      vT.lerp(mL, lu);
    }
    camera.lookAt(vT);
    if (menu.whaleDue && atmos.space) { menu.whaleDue = false; atmos.space.whale(); }
    camera.updateMatrixWorld();
    vT.copy(SUNW).addScaledVector(pivotUp, -SUNW.dot(pivotUp));
    if (vT.lengthSq() > 1e-6) vT.normalize().multiplyScalar(0.6);
    vT.add(pivotUp).normalize();
    sun.target.position.copy(pivotUp).multiplyScalar(R);
    sun.position.copy(sun.target.position).addScaledVector(vT, 50);
    sun.target.updateMatrixWorld();
    fx.update(dt);
    world.update(dt, nowS, pivotUp, MENU.camH);
    overlay.updatePops(dt, projectPop, scr);
    planet.setTime(nowS);
    lookFrame(dt, nowS);
    if (warmPending) prewarm();
    post.render(scene, camera);
  }
  function setMenu(on, focus) {
    on = !!on;
    if (focus) {
      menu.U.set(focus[0], focus[1], focus[2]).normalize();
      menu.F.set(0, 1, 0).addScaledVector(menu.U, -menu.U.y);
      if (menu.F.lengthSq() < 1e-6) menu.F.set(1, 0, 0).addScaledVector(menu.U, -menu.U.x);
      menu.F.normalize(); menu.Rt.crossVectors(menu.U, menu.F);
    }
    if (on === menu.on) return;
    menu.on = on;
    if (on) {
      moodAt(-1, 0); sunTilt = MOOD.sunTilt[0]; menu.whaleDue = true;   // 8 Dec: menu = daytime, the whale swims by on opening
      if (atmos.setLeader) atmos.setLeader(null);
      if (atmos.space) atmos.space.setMatchTime(-1, 300);
      haveCam = haveLocal = false; clockOffset = null; killerTeam.clear(); resetProjectiles(); kickX = kickV = 0; fovAdd = fovGoal = fovHold = dipY = 0; zoom = zoomGoal = 1; for (const v of visById.values()) { v.wear = 0; v.wearOut = false; v.odT = 0; }
      while (buf.length) spare.push(buf.pop());
      while (evHead !== evTail) { evRef[evHead] = null; evHead = (evHead + 1) % EVQ; }
      fx.clear();
      for (const v of pool) { v.root.visible = false; overlay.hideLabel(v.id); }
    } else if (menu.walkers) {
      for (const w of menu.walkers) w.v.root.visible = false;
    }
  }
  /** Portraits of the five races (transparent PNG data URLs) for the landing cards. */
  async function racePortraits(size = 200) {
    await ready;
    const ps = new THREE.Scene();
    ps.add(new THREE.HemisphereLight(0xdfe4ff, 0x40305a, 1.6));
    const key = new THREE.DirectionalLight(0xffffff, 2.4); key.position.set(1.5, 2.5, 3); ps.add(key);
    const H = kit.height;
    const pc = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    pc.position.set(0, H * 0.6, H * 2.35); pc.lookAt(0, H * 0.48, 0);
    const rt = new THREE.WebGLRenderTarget(size, size, { samples: 4 });
    rt.texture.colorSpace = THREE.SRGBColorSpace;
    const px = new Uint8Array(size * size * 4);
    const cv = document.createElement('canvas'); cv.width = cv.height = size;
    const c2 = cv.getContext('2d'), img = c2.createImageData(size, size);
    const prevClear = renderer.getClearColor(new THREE.Color()), prevAlpha = renderer.getClearAlpha();
    const out = [];
    for (let t = 0; t < config.teamColors.length; t++) {
      const v = new PlayerVis(kit, config); v.setTeam(t);
      v.animate(0.016, 0, false, 0, -1, false, 0);
      v.root.rotation.y = -0.45; ps.add(v.root);
      renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear();
      renderer.render(ps, pc);
      renderer.readRenderTargetPixels(rt, 0, 0, size, size, px);
      for (let y = 0; y < size; y++) img.data.set(px.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4);
      c2.putImageData(img, 0, 0);
      out.push(cv.toDataURL('image/png'));
      ps.remove(v.root);
    }
    renderer.setRenderTarget(null); renderer.setClearColor(prevClear, prevAlpha);
    rt.dispose();
    return out;
  }

  // ---- loop with optional fps cap ----
  let raf = 0, nextAt = 0;
  function loop(cb) {
    const tick = (now) => {
      raf = requestAnimationFrame(tick);
      if (fpsCap > 0) {
        const step = 1000 / fpsCap;
        if (now < nextAt - 1) return;
        nextAt = Math.max(nextAt + step, now - step);
      }
      cb(now);
    };
    raf = requestAnimationFrame(tick);
  }

  return {
    push, frame, cameraFrame, loop, shake,
    setMenu, racePortraits, get menuOn() { return menu.on; },
    /** v4: camera recoil kick of `rad` (9 Dec: snaps up in ~50 ms, settles back in ~0.4 s; aim is not moved). */
    /** 9 Dec S2: zoom target (1 = off, 1.3 light, 2 Frost Rifle); eased. Camera only: aim, spread and speed stay the same. */
    setZoom(z) { zoomGoal = Math.max(1, Math.min(3, +z || 1)); },
    get zoom() { return zoom; },
    kick(rad) { if (rad > 0) kickV = Math.min(CAM.kickMax, kickV + rad * CAM.kickGain); },
    /** 6 Dec gamefeel: widen the view by deg for secs (secs < 0: until you land). */
    fovKick(deg, secs) { fovGoal = Math.max(fovGoal, deg); fovHold = secs < 0 ? -1 : Math.max(fovHold, secs); },
    /** Currently kicked FOV in degrees (for the speed-lines overlay). */
    get fovBoost() { return fovAdd; },
    /** 6 Dec gamefeel: 0 normal .. 1 near death. */
    mood(k) { post.mood(k); },
    get kickPitch() { return kickX; },
    /**
     * v4: the local player fired (client estimate, see js/render/weapon.js): muzzle flash at sim.muzzleAim right now,
     * gun + body recoil. From then on the server's 'shot' events of the local player do not flash again.
     * me = net.local ({p, face, pitch, h}); aimDist = the sent convergence distance.
     */
    localShot(me, aimDist, team, spread) {
      predictShots = true;
      if (!me || !me.p || !me.face) return;
      const v = lastLocalId != null ? visById.get(lastLocalId) : null;
      if (v) v.shot();
      const tm = team != null && team >= 0 ? team : (v ? v.team : 0), st = projStyle(tm);
      if (GHOST.on && muzzleWorld(me.p, me.face, me.pitch, aimDist, me.h || 0)) spawnGhosts(tm, spread || 0, me.h || 0);
      if (fpActive && vm.on) {                               // 7 Dec first person: flash at the gun in view
        vm.shot(); vm.tip(vTip);
        fx.muzzle(vTip.x, vTip.y, vTip.z, camDir.x, camDir.y, camDir.z, fxCol[tm] || fxCol[0], st.flash * FEEL.muzzle * 0.55, st.sparks + FEEL.sparks);
        fx.elementMuzzle(tm, vTip.x, vTip.y, vTip.z, camDir.x, camDir.y, camDir.z);
        return;
      }
      if (!muzzleWorld(me.p, me.face, me.pitch, aimDist, me.h || 0)) return;
      fx.muzzle(mzPos[0], mzPos[1], mzPos[2], mzDir[0], mzDir[1], mzDir[2], fxCol[tm] || fxCol[0], st.flash * FEEL.muzzle * 0.8, st.sparks + FEEL.sparks);
      fx.elementMuzzle(tm, mzPos[0], mzPos[1], mzPos[2], mzDir[0], mzDir[1], mzDir[2]);
    },
    /** 8 Dec lag feel: round trip in ms (net.stats.pingMs). The server clock estimate already trails by one way and the
     *  shot reaches the server one way after the click, so own projectiles are drawn ahead by ~1 ping. */
    setPing(ms) { pingMs = +ms || 0; ownLead = Math.max(0, Math.min(GHOST.maxLead, pingMs - 25)); },   // -25: measured at 300 ms ping, the real bullet then lines up with the ghost
    get ghosts() { return ghosts.length; },
    ghostCfg: GHOST,
    /** v4 debug: { projectiles drawn, pending impacts, own ids } */
    projInfo() { return { drawn: proj.count, pending: pending.length, own: ownIds.size, seen: firstSeen.size, impacts, lastImpact: lastImpact.slice() }; },
    /** popup(text, p, color?, dur?) — p: unit vector (sim position) or world point. */
    popup(text, p, color, dur, kind) { overlay.popup(text, p, color, dur, kind); },
    /** A1 (8 Dec): the abduction UFO over unit point p for dur s; beamHome(p, team): a small UFO beams a clone down at home. */
    ufoArrive(p, dur) { atmos.abduct(p, dur); },
    beamHome(p, team) { atmos.beam(p, config.teamColors[team] || '#ffffff'); },
    /** 8 Dec dash elements: fields on the ground; onZoneEnter(fn(race, good, p)) = cue when the local player steps in. */
    zones,
    set onZoneEnter(fn) { onZoneEnter = typeof fn === 'function' ? fn : null; },
    /** B1 (8 Dec): SAVED blast at unit point p in the team colour, radius u; small camera shake when close. */
    savedBlast(p, team, radius) {
      const l = Math.hypot(p[0], p[1], p[2]) || 1, ux = p[0] / l, uy = p[1] / l, uz = p[2] / l;
      const h = R + groundAt(ux, uy, uz) + 0.6;
      fx.blast(ux * h, uy * h, uz * h, ux, uy, uz, fxCol[team] || fxCol[0], radius);
      if (haveLocal && Math.acos(Math.max(-1, Math.min(1, localP.x * ux + localP.y * uy + localP.z * uz))) * R < radius * 2.5) shake(0.25, 0.2);
    },
    /** stats() -> { fps, low1, frameMs, samples } over the last 5 s (recomputed at most 4x per second). */
    stats(now = performance.now()) {
      if (now - statsCalcAt > 250) { statsCalcAt = now; computeStats(now); }
      return statsObj;
    },
    /** Shadows: this renderer has no real-time shadows (toon look + footprint discs), so this only stores the choice. */
    setShadows(on) { shadows = !!on; },
    get shadows() { return shadows; },
    /** ms the shader/texture pre-warm took after loading (0 = not yet). */
    get warmupMs() { return warmed; },
    fx,
    setRoster(list) { names.clear(); origTeamOf.clear(); for (const p of list || []) { names.set(p.id, p.name); if (p.team != null) origTeamOf.set(p.id, p.team); } },   // 10 Dec: roster team = origTeam
    /** setObjects(rows [[x,y,z,r,h,kindIndex,hp,maxHp]] or [{p,r,h?,kind?,hp?,maxHp?}], seed) */
    setObjects(list, s = seed) { seed = s; applyRegions(s); world.setObjects(list, s); warmPending = modelsReady; },
    /** Override the region centres (tests); default = regionCenters(seed). */
    setRegions(centers) { applyRegions(seed, centers); },
    get regions() { return planet.regions; },
    /** v1 name, kept so old callers work (same as setObjects). */
    setObstacles(list, s = seed) { seed = s; applyRegions(s); world.setObjects(list, s); warmPending = modelsReady; },
    objHit(o, hp) { world.hit(o, hp); },
    objDestroyed(o) { world.destroy(o); },
    crosshairInfo() { return cross; },
    /** c3 killcam: turn the camera to player id for secs (only while you are a cocoon; mouse movement cancels). */
    focusOn(id, secs = 3) { focusId = id; focusT = secs; },
    /** Point the camera yaw along a world direction (e.g. on spawn). */
    setCameraForward(dir, pitch) {
      camFwd.set(dir[0], dir[1], dir[2]); transport(camFwd, pivotUp);
      if (pitch != null) camPitch = Math.max(CAM.pitchMin, Math.min(CAM.pitchMax, pitch));
    },
    /** 8 Dec perf: figures skipped by the horizon / fog cull in the last frame. */
    get culled() { return lastCull; },
    renderInfo() { const r = renderer.info.render; return { calls: r.calls, triangles: r.triangles, programs: renderer.info.programs ? renderer.info.programs.length : 0 }; },
    setRenderScale(s) { const v = Math.min(2, Math.max(0.25, +s || 1)); if (v === renderScale) return; renderScale = v; applyPixelRatio(); cssW = -1; },
    setFpsCap(n) { fpsCap = Math.max(0, n | 0); },
    /** blok C: effect detail 0.25..1 (particle counts; Auto/Low quality). */
    setFxDetail(k) {
      fx.setDetail(k); atmos.setDetail(k); zones.setDetail(k);
      post.bloom = k > 0.6;                 // Low quality: no glow
      sun.castShadow = k > 0.9;             // shadows only on the top step (Auto drops them first when the fps is low)
    },
    /** Look upgrade switches (debug / screenshots): { post, bloom, shadows }. */
    setLook(o = {}) {
      if (o.post != null) post.enabled = !!o.post; if (o.bloom != null) post.bloom = !!o.bloom; if (o.shadows != null) sun.castShadow = !!o.shadows;
      if (o.cull != null) CULL.on = !!o.cull;   // 8 Dec perf: figures behind the horizon / in the fog skip the render
      if (o.ambience != null) { ambOn = !!o.ambience; ambSnap = true; sun.shadow.intensity = ambOn ? AMBIENCE.shadow : 1; }   // 8 Dec: region light + fog
    },
    atmos,
    /** World viewer: fixed fog distances (u) while flying; no arguments = the game's fog again (region ambience). */
    setFog(near, far) {
      const o = near != null;
      if (o) { scene.fog.near = near; scene.fog.far = far ?? SKY.fogFar; }
      if (o !== fogOverride) ambSnap = true;
      fogOverride = o;
    },
    /** World viewer: fn(camera, dt) places the camera every frame (null = normal shoulder camera). */
    setFreeCam(fn) { freeCam = fn || null; },
    /** (unitPos) called when the mid-match UFO crate comes down (main shows a notice). */
    set onUfoDrop(f) { onUfoDrop = f; },
    /** 6 Dec terrain feel: footsteps / landings / bullet impacts on water, ice, lava (for sounds). */
    set onStep(f) { onStep = f; },
    /** 7 Dec: first-person camera with the weapon in view (falls back to third person while a cocoon). */
    set firstPerson(b) { fpOn = !!b; },
    get firstPerson() { return fpOn; },
    get firstPersonActive() { return fpActive; },
    /** 6 Dec elements: every visible projectile impact (team = weapon, kind 0 ground / 1 object / 2 body), for sounds. */
    set onImpact(f) { onImpact = f; },
    /** 9 Dec S1: onWhiz(pan -1..1, closeness 0..1): an enemy projectile just passed close by the local player. */
    set onWhiz(f) { onWhiz = f; },
    /** 10 Dec brainstorm 1: player id is in overdrive for dur s (pulsing race glow + aura). */
    /** 10 Dec brainstorm 5: F4 glide after a jump pad (wings until landing + a puff of wind). */
    glide(id) { const v = vis(id); v.glide(); const p = v.root.position, l = p.length() || 1; fx.shock(p.x, p.y, p.z, p.x / l, p.y / l, p.z / l, GLIDE_COL, 1.1); },
    /** 10 Dec brainstorm 5: C3 race skill used by player id (team = race): a burst in the race style at the player. */
    skill(id, team, pAt, life) {
      const v = visById.get(id); if (!v) return;
      const p = v.root.position, l = p.length() || 1, nx = p.x / l, ny = p.y / l, nz = p.z / l;
      const t = team != null ? team : Math.max(0, v.team), c = SKILL_COL[t] || SKILL_COL[0];
      const RS = config.raceSkill || {};
      if (t === 0) {   // spore wall: wall.dist in front, across the facing, wall.width x wall.height x 2 radius
        const W = RS.wall || { dist: 2.5, width: 5, radius: 0.8, height: 2.2, life: 4 };
        zU.set(nx, ny, nz); zF.set(v.f[0], v.f[1], v.f[2]);
        zP.copy(p).addScaledVector(zF.addScaledVector(zU, -zF.dot(zU)).normalize(), W.dist).addScaledVector(zU, W.height / 2);
        zoneAdd('wall', zP, zU.clone(), zF.clone(), W.width, W.height, W.radius * 2, c, life || W.life, 0.4);
        const q = zP; fx.spores(q.x, q.y, q.z, nx, ny, nz, c, W.width / 2);
      }
      else if (t === 2) fx.blast(p.x, p.y, p.z, nx, ny, nz, c, (RS.heat && RS.heat.radius) || 3.5);      // heat burst
      else if (t === 3) {   // sand cloud: a low dome of cloud.radius round p for cloud.life s
        const C = RS.cloud || { radius: 4, life: 5 };
        const q = pAt ? zP.set(pAt[0], pAt[1], pAt[2]).normalize().multiplyScalar(p.length()) : zP.copy(p);
        zU.set(nx, ny, nz); zF.set(v.f[0], v.f[1], v.f[2]);
        zoneAdd('cloud', q, zU.clone(), zF.clone(), C.radius, C.radius * 0.45, C.radius, DUNE_COL, life || C.life, 0.3);
        fx.dust(q.x, q.y, q.z, nx, ny, nz, true); fx.shock(q.x, q.y, q.z, nx, ny, nz, c, C.radius);
      }
      else { fx.shock(p.x, p.y, p.z, nx, ny, nz, c, 1.8); if (t === 1) fx.glint(p.x, p.y, p.z, nx, ny, nz); }      // ice slide / swarm dash
      v.glowTeam = t; v.glowT = v.glowDur = 0.5;
    },
    overdrive(id, dur) { const v = vis(id); v.odT = v.odDur = Math.max(0.1, +dur || 5); },
    /** 10 Dec brainstorm 2: Final Clash cocoon wear: used = rescues used (cracks), out = no rescue left (red cracks). */
    cocoonWear(id, used, out) { const v = vis(id); v.wear = Math.max(0, used | 0); v.wearOut = !!out; },
    /** What the local player stands in: 0 ground, 1 water, 2 ice, 3 lava (js/terrain.js SURF). */
    get localSurface() { return localSurf; },
    get renderScale() { return renderScale; },
    get fpsCap() { return fpsCap; },
    get f3() { return overlay.f3; }, set f3(v) { overlay.f3 = v; },
    get modelsReady() { return modelsReady; },
    get camPitch() { return camPitch; },
    ready,
    clear() {
      haveCam = haveLocal = false; clockOffset = null; killerTeam.clear(); resetProjectiles(); kickX = kickV = 0; fovAdd = fovGoal = fovHold = dipY = 0; zoom = zoomGoal = 1; for (const v of visById.values()) { v.wear = 0; v.wearOut = false; v.odT = 0; }
      while (buf.length) spare.push(buf.pop());
      while (evHead !== evTail) { evRef[evHead] = null; evHead = (evHead + 1) % EVQ; }
      fx.clear();
      for (const v of pool) { v.root.visible = false; overlay.hideLabel(v.id); }
    },
    renderer, scene, camera, world, planet, CAM,
    dispose() {
      cancelAnimationFrame(raf); removeEventListener('keydown', onKey); if (ro) ro.disconnect();
      overlay.dispose(); renderer.dispose();
    },
  };
}
