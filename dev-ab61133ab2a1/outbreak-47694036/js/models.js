// Tiny World Builder: loads the TRELLIS models (models/<name>.glb) and sizes them for the planet.
// Written by Claude (AI). A missing file is fine: the game then keeps its placeholder shape.
import * as THREE from '../lib/three.module.min.js';
import { GLTFLoader } from '../lib/GLTFLoader.js';

// fit: 'w' = widest side becomes this size, 'h' = height becomes this size
export const SIZES = {
  house: ['w', 0.55], farm: ['w', 0.7], tower: ['h', 1.25], drill: ['h', 0.75], gift: ['w', 0.34], shield: ['w', 0.42],
  ship: ['w', 1.6], rival_ship: ['w', 1.6], rival_building: ['w', 0.5], rock: ['w', 0.55], moon: ['w', 0.8],
  hut_mossling: ['w', 0.6], hut_frostkin: ['w', 0.6], hut_emberfolk: ['w', 0.6], hut_drifters: ['w', 0.6], hut_tinies: ['w', 0.55],
  folk_mossling: ['h', 0.2], folk_frostkin: ['h', 0.2], folk_emberfolk: ['h', 0.2], folk_drifters: ['h', 0.2], folk_tinies: ['h', 0.2],
  weapon_spore: ['w', 1], weapon_frost: ['w', 1], weapon_ember: ['w', 1], weapon_dune: ['w', 1], weapon_petal: ['w', 1],
  tree: ['h', 0.45], ice_crystal: ['h', 0.35], lava_rock: ['w', 0.3], mushroom: ['h', 0.3], desert_plant: ['h', 0.35],
};

export const MODELS = new Map();          // name -> { scene, height }

function normalise(root, [fit, size]) {
  const box = new THREE.Box3().setFromObject(root);
  const dim = box.getSize(new THREE.Vector3());
  const s = size / (fit === 'h' ? dim.y : Math.max(dim.x, dim.z));
  const g = new THREE.Group();
  root.scale.setScalar(s);
  const c = box.getCenter(new THREE.Vector3());
  root.position.set(-c.x * s, -box.min.y * s, -c.z * s);   // centred, standing on y = 0
  root.traverse((o) => { if (o.isMesh) { o.castShadow = false; if (o.material) o.material.side = THREE.FrontSide; } });
  g.add(root);
  return { scene: g, height: dim.y * s };
}

// Outbreak (0.3) only needs the player models here: world objects (incl. the v3 huts hut_*) are loaded by
// js/render/world.js itself (models/<kind>.glb when listed in models/index.json, else a placeholder).
export const DEFAULT_MODELS = ['folk_mossling', 'folk_frostkin', 'folk_emberfolk', 'folk_drifters', 'folk_tinies'];

/** loadModels(names = DEFAULT_MODELS, onProgress): loads only the listed models that exist in models/index.json. */
export async function loadModels(wanted = DEFAULT_MODELS, onProgress) {
  if (typeof wanted === 'function') { onProgress = wanted; wanted = DEFAULT_MODELS; }
  const loader = new GLTFLoader();
  // models/index.json lists the models that exist (written by tools/trellis.sh)
  const have = await fetch('models/index.json').then((r) => (r.ok ? r.json() : [])).catch(() => []);
  const names = (wanted || DEFAULT_MODELS).filter((n) => SIZES[n] && have.includes(n) && !MODELS.has(n));
  let done = 0;
  await Promise.allSettled(names.map((n) => loader.loadAsync(`models/${n}.glb`).then((gltf) => {
    MODELS.set(n, normalise(gltf.scene, SIZES[n]));
  }).catch(() => {}).finally(() => { done++; onProgress && onProgress(done, names.length); })));
  const noRig = typeof location !== 'undefined' && new URLSearchParams(location.search).has('norig');   // ?norig: procedural only
  if (!noRig) try { await loadRigged(wanted, loader); } catch (e) { console.warn('rigged models skipped', e); }   // never break the game
  return MODELS.size;
}

// ---- rigged player models (Blender, tools/rig/rig_folk.py): models/rigged/<name>_rigged.glb, listed in
// models/rigged/index.json (only races whose rig passed the checks). Lead, 5 Dec 2026.
export const RIGGED = new Map();          // name -> { scene, height, clips }
async function loadRigged(wanted, loader) {
  // index.json: a list of names, or { races: [{ race: 'mossling', ... }] } (tools/rig/rig_all.py). Any problem = no rigs.
  const idx = await fetch('models/rigged/index.json').then((r) => (r.ok ? r.json() : [])).catch(() => []);
  const list = Array.isArray(idx) ? idx : Array.isArray(idx && idx.races) ? idx.races.map((r) => 'folk_' + r.race) : [];
  const names = (wanted || DEFAULT_MODELS).filter((n) => SIZES[n] && list.includes(n) && !RIGGED.has(n));
  await Promise.allSettled(names.map((n) => loader.loadAsync(`models/rigged/${n}_rigged.glb`).then((gltf) => {
    const m = normalise(gltf.scene, SIZES[n]);
    m.scene.traverse((o) => { if (o.isSkinnedMesh) o.frustumCulled = false; });   // bones move the mesh outside its bind box
    RIGGED.set(n, { ...m, clips: gltf.animations });
  }).catch(() => {})));
}

function parallelTraverse(a, b, cb) { cb(a, b); for (let i = 0; i < a.children.length; i++) parallelTraverse(a.children[i], b.children[i], cb); }
/** Deep clone that gives every SkinnedMesh its own skeleton bound to the CLONED bones (Object3D.clone shares them). */
export function cloneRigged(name) {
  const m = RIGGED.get(name);
  if (!m) return null;
  const src = new Map(), dst = new Map();
  const clone = m.scene.clone(true);
  parallelTraverse(m.scene, clone, (a, b) => { src.set(b, a); dst.set(a, b); });
  clone.traverse((node) => {
    if (!node.isSkinnedMesh) return;
    const s = src.get(node);
    node.skeleton = s.skeleton.clone();
    node.bindMatrix.copy(s.bindMatrix);
    node.skeleton.bones = s.skeleton.bones.map((b) => dst.get(b));
    node.bind(node.skeleton, node.bindMatrix);
  });
  return { obj: clone, clips: m.clips, height: m.height };
}

export function cloneModel(name) {
  const m = MODELS.get(name);
  return m ? m.scene.clone(true) : null;
}
export const modelHeight = (name) => (MODELS.get(name) ? MODELS.get(name).height : 0);
