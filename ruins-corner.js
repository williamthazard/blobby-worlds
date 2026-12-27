// The ruins corner's new stone and ground (story 163), at #ruins only.
// Today's corner is built first; both model files then load behind the title card and are swapped in
// together, before the shaders are made ready. If they can't be, today's corner simply stays.
const RuinsCorner = (() => {
  // #ruins-today is the same spot with today's stones, so AT_RUINS_CORNER can't be used here.
  const active = typeof location !== 'undefined' && location.hash === '#ruins';
  const SQUARE = { x0: 31, x1: 79, z0: -29, z1: 19 };
  const KEYS = ['ruins_stone', 'ruins_ground'];
  const scenes = {};
  let state = 'off'; // 'off' -> 'loading' -> 'swapped' or 'gone'
  let circles = [];

  const meshesOf = (root) => {
    const out = [];
    root.traverse((o) => { if (o.isMesh) out.push(o); });
    return out;
  };

  const isWhole = (key, scene) => {
    const meshes = scene ? meshesOf(scene) : [];
    if (!meshes.length) return false;
    if (key === 'ruins_ground') return !!(meshes[0].material && meshes[0].material.map);
    return [scene.userData.solids, scene.userData.clear].every((list) => Array.isArray(list) && list.every(Array.isArray));
  };

  /** Keeps today's corner for good, with one console line. Does nothing once that is settled. */
  function giveUp(why, err) {
    if (state !== 'loading') return;
    state = 'gone';
    for (const key of KEYS) delete scenes[key];
    console.error(`Ruins corner: ${why}; today's corner stays`, err || '');
  }

  /** Starts both files at #ruins; anywhere else does nothing. `deps` as Env.preloadAll takes them. */
  function load(deps) {
    if (!active || state !== 'off') return;
    state = 'loading';
    for (const key of KEYS) {
      Env.loadGltf(key, 'sd', deps, (gltf) => {
        if (state !== 'loading') return;
        if (!isWhole(key, gltf && gltf.scene)) giveUp(`${key} is broken`);
        else scenes[key] = gltf.scene;
      }, (err) => giveUp(`${key} did not load`, err));
    }
  }

  /** True while the boot should still wait. */
  const pending = () => state === 'loading';

  /**
   * Swaps the corner in one go, if both files are there. `world` is { scene, landmarks, textures, rebuildChunks }.
   * Call only before the shaders are made ready: the new materials must be compiled with the rest.
   */
  function trySwap(world) {
    if (state !== 'loading' || !KEYS.every((key) => scenes[key])) return;
    const stone = scenes.ruins_stone;
    const ground = scenes.ruins_ground;
    for (const mesh of meshesOf(ground)) {
      const mat = Shaders.createTerrainMaterial(world.textures, { lite: true });
      mat.map = mesh.material.map;
      mat.vertexColors = false;
      mesh.material = mat;
    }
    for (const mesh of meshesOf(stone).concat(meshesOf(ground))) {
      mesh.castShadow = false;
      mesh.receiveShadow = false;
    }
    world.landmarks.swapCornerRuins(stone.userData.solids);
    world.scene.add(stone, ground);
    circles = stone.userData.clear;
    state = 'swapped';
    world.rebuildChunks();
  }

  /** The square he is held inside, or null while today's corner stands. */
  const bounds = () => (state === 'swapped' ? SQUARE : null);

  /** True if a plant or loose rock with its middle here is left out. */
  const clears = (x, z) => state === 'swapped' && circles.some((c) => Math.hypot(x - c[0], z - c[1]) <= c[2]);

  /** Takes the cleared plants and rocks out of one chunk's lists, with their solid shapes. */
  function clearPlants(byType, colliders) {
    if (state !== 'swapped') return;
    for (const type in byType) {
      const list = byType[type];
      for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i];
        if (!clears(p.x, p.z)) continue;
        list.splice(i, 1);
        const reach = (type === 'fallenLog' ? 0.92 * p.s : 0) + 1e-6; // a log is three shapes in a row
        for (let j = colliders.length - 1; j >= 0; j--) {
          if (Math.hypot(colliders[j].x - p.x, colliders[j].z - p.z) <= reach) colliders.splice(j, 1);
        }
      }
    }
  }

  /**
   * Cuts the square out of one chunk's ground: the nearest grid line moves onto each edge (with height,
   * normal and colour of the new place), then the triangles inside are left out. (ox, oz) is the chunk's middle.
   */
  function cutGround(geo, ox, oz, step, heightAt, colorAt) {
    if (state !== 'swapped') return;
    const pos = geo.attributes.position;
    const normal = geo.attributes.normal;
    const color = geo.attributes.color;
    const snap = (v, a, b) => (Math.abs(v - a) <= step / 2 ? a : Math.abs(v - b) <= step / 2 ? b : v);
    const col = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) + ox;
      const z = pos.getZ(i) + oz;
      const sx = snap(x, SQUARE.x0, SQUARE.x1);
      const sz = snap(z, SQUARE.z0, SQUARE.z1);
      if (sx === x && sz === z) continue;
      const h = heightAt(sx, sz);
      pos.setXYZ(i, sx - ox, h, sz - oz);
      const nx = (heightAt(sx - step, sz) - heightAt(sx + step, sz)) / (2 * step);
      const nz = (heightAt(sx, sz - step) - heightAt(sx, sz + step)) / (2 * step);
      const len = Math.hypot(nx, 1, nz);
      normal.setXYZ(i, nx / len, 1 / len, nz / len);
      colorAt(sx, sz, h, col);
      color.setXYZ(i, col.r, col.g, col.b);
    }
    const index = geo.index.array;
    const kept = [];
    for (let t = 0; t < index.length; t += 3) {
      const a = index[t];
      const b = index[t + 1];
      const c = index[t + 2];
      const x = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3 + ox;
      const z = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3 + oz;
      if (!(x > SQUARE.x0 && x < SQUARE.x1 && z > SQUARE.z0 && z < SQUARE.z1)) kept.push(a, b, c);
    }
    if (kept.length < index.length) geo.setIndex(kept);
  }

  return { load, pending, trySwap, giveUp, bounds, clears, clearPlants, cutGround };
})();
