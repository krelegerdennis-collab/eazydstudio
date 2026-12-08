// Outbreak floating islands: one slowly turning rock island high above each region, its top in the region's colour and
// glowing crystals hanging below. Written by Claude (AI), 8 Dec 2026 (Dennis: "go" on gimmick 6). Visual only.
import * as THREE from 'three';

export const ISLANDS = {
  alt: 34,          // u above the surface (clouds 15-21, UFOs 21-28)
  offset: 0.2,      // rad from the region centre (not right above the plaza)
  size: [4.5, 6.5], // radius range (u)
  spin: 0.03,       // rad/s
  bob: 0.6,         // u
  // per biome (moss, ice, lava, desert, meadow): top colour, crystal glow colour
  top: ['#3fae8a', '#b9c8ff', '#5a2a3a', '#d58ab8', '#8a5ad6'],
  glow: ['#5fffd0', '#c79cff', '#ff7a2a', '#ff8ae0', '#e0a0ff'],
  rock: '#7a68a8',
};

const hash = (i, k) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };

function islandGeo(seed) {
  // flattened icosphere: the top half squashed flat, the bottom half pulled into a jagged cone
  const g = new THREE.IcosahedronGeometry(1, 2), p = g.attributes.position, col = [];
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = 0.85 + 0.3 * hash(Math.round(x * 50) + Math.round(z * 37) * 7 + seed, Math.round(y * 41));
    if (y > 0) { y = 0.15 + y * 0.12; x *= n; z *= n; }
    else { const k = 1 + y * 0.85; x *= k * n; z *= k * n; y = y * 1.6 * (0.8 + 0.4 * n); }
    p.setXYZ(i, x, y, z);
    col.push(y > 0.1 ? 1 : 0, 0, 0);   // r channel = top flag, read below
  }
  g.setAttribute('aTop', new THREE.Float32BufferAttribute(col.filter((_, j) => j % 3 === 0), 1));
  g.computeVertexNormals();
  return g;
}

/** Islands in group (a THREE.Group in world space); set(centers, biomes) places them for a world. */
export function createIslands(group, R) {
  const root = new THREE.Group(); root.name = 'islands'; group.add(root);
  const crystalGeo = new THREE.OctahedronGeometry(1, 0);
  const items = [];
  let enabled = true;
  function clear() { for (const it of items) { root.remove(it.pivot); it.mesh.geometry.dispose(); it.mesh.material.dispose(); it.cry.material.dispose(); } items.length = 0; }
  function set(centers, biomes) {
    clear();
    if (!centers) return;
    centers.forEach((c, i) => {
      const b = Math.max(0, Math.min(4, biomes ? biomes[i] : i));
      const up = new THREE.Vector3(c[0], c[1], c[2]).normalize();
      const side = new THREE.Vector3(0, 1, 0).cross(up); if (side.lengthSq() < 1e-4) side.set(1, 0, 0); side.normalize();
      up.applyAxisAngle(side, ISLANDS.offset).normalize();
      const size = ISLANDS.size[0] + hash(i, 3) * (ISLANDS.size[1] - ISLANDS.size[0]);
      const mat = new THREE.MeshLambertMaterial({ color: ISLANDS.rock, flatShading: true, emissive: new THREE.Color(ISLANDS.glow[b]).multiplyScalar(0.12) });
      const topC = new THREE.Color(ISLANDS.top[b]);
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uTop = { value: topC };
        sh.vertexShader = 'attribute float aTop; varying float vTop;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vTop = aTop;');
        sh.fragmentShader = 'uniform vec3 uTop; varying float vTop;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb = mix(diffuseColor.rgb, uTop * 1.3, step(0.5, vTop));');
      };
      mat.customProgramCacheKey = () => 'twbo-island';
      const mesh = new THREE.Mesh(islandGeo(i * 13), mat);
      mesh.scale.setScalar(size);
      // crystals hanging below: one additive glow material per island
      const cry = new THREE.InstancedMesh(crystalGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(ISLANDS.glow[b]).multiplyScalar(1.6), toneMapped: false }), 7);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), t = new THREE.Vector3();
      for (let k = 0; k < 7; k++) {
        // hanging from the underside: on the cone surface (radius shrinks towards the tip), the first one at the tip
        const a = hash(i, 10 + k) * 6.283, yy = k === 0 ? -1.55 : -0.15 - hash(i, 30 + k) * 0.9, r = k === 0 ? 0 : (1 + yy / 1.6 * 0.85) * 0.95;
        const l = size * (k === 0 ? 0.5 : 0.22 + hash(i, 40 + k) * 0.2);
        t.set(Math.cos(a) * r * size, yy * size - l * 0.6, Math.sin(a) * r * size);
        s.set(l * 0.3, l, l * 0.3);
        q.setFromAxisAngle(new THREE.Vector3(hash(i, 50 + k) - 0.5, 0, hash(i, 60 + k) - 0.5).normalize(), 0.3 * hash(i, 70 + k));
        cry.setMatrixAt(k, m4.compose(t, q, s));
      }
      const spinner = new THREE.Group(); spinner.add(mesh, cry);
      const pivot = new THREE.Group(); pivot.add(spinner);
      pivot.position.copy(up).multiplyScalar(R + ISLANDS.alt);
      pivot.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
      root.add(pivot);
      items.push({ pivot, spinner, mesh, cry, up, ph: hash(i, 90) * 6.283 });
    });
  }
  function update(t) {
    if (!enabled) return;
    for (const it of items) {
      it.spinner.rotation.y = t * ISLANDS.spin + it.ph;
      it.spinner.position.y = Math.sin(t * 0.35 + it.ph) * ISLANDS.bob;
    }
  }
  return { root, set, update, setEnabled(on) { enabled = on; root.visible = on; } };
}
