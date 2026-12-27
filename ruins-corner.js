// The ruins corner's new stone and ground (story 163), at #ruins only.
// Today's corner is built first; both model files then load behind the title card and are swapped in
// together, before the shaders are made ready. If they can't be, today's corner simply stays.
// Their shadows and sky shade were worked out in advance (story 167, Quality profiles F2).
const RuinsCorner = (() => {
  // #ruins-today is the same spot with today's stones, so AT_RUINS_CORNER can't be used here.
  const active = typeof location !== 'undefined' && location.hash === '#ruins';
  const SQUARE = { x0: 31, x1: 79, z0: -29, z1: 19 };
  const KEYS = ['ruins_stone', 'ruins_ground'];
  const scenes = {};
  let state = 'off'; // 'off' -> 'loading' -> 'swapped' or 'gone'
  let circles = [];
  let switchHeight; // F2's switch_height, from the stone file: from here up the sun's shadows are the high set
  let bodies; // for each place in the square, how much of each set's light reaches a person standing there
  const SETS = ['moon', 'low', 'high']; // red, green and blue of the stored shadow picture
  const shown = { value: [1, 0, 0] }; // one uniform for stone and ground: which of the three shows
  const SUN_READ = 'getDirectionalDirectLightIrradiance( directionalLight, geometry, directLight );';
  const LIGHTS = '#include <lights_fragment_begin>';

  const meshesOf = (root) => {
    const out = [];
    root.traverse((o) => { if (o.isMesh) out.push(o); });
    return out;
  };

  const isWhole = (key, scene) => {
    const meshes = scene ? meshesOf(scene) : [];
    if (!meshes.length) return false;
    // Both stored light pictures: the sky shade (aoMap) and the three shadow sets (emissiveMap).
    if (!meshes.every((m) => m.material && m.material.aoMap && m.material.emissiveMap)) return false;
    // The bodies picture comes as the ground's metallicRoughness texture, which the loader puts in roughnessMap.
    if (key === 'ruins_ground') return !!(meshes[0].material.map && meshes[0].material.roughnessMap);
    if (!Number.isFinite(scene.userData.light && scene.userData.light.switchHeight)) return false;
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
   * Multiplies the sun's or moon's light by the shown set of `picture`, read at `uv`, as the GLSL float `name`.
   * In the directional-light loop only, so lamps light as before.
   */
  function dimSun(shader, name, sampler, picture, uv) {
    const chunk = THREE.ShaderChunk.lights_fragment_begin; // copied, never edited: every shader reads it
    if (!chunk.includes(SUN_READ) || !shader.fragmentShader.includes(LIGHTS)) throw new Error('Ruins corner: three.js light loop not found');
    shader.uniforms[sampler] = { value: picture };
    shader.uniforms.uShownSet = shown;
    shader.fragmentShader = `uniform sampler2D ${sampler};\nuniform vec3 uShownSet;\n` + shader.fragmentShader.replace(LIGHTS,
      `float ${name} = dot( texture2D( ${sampler}, ${uv} ).rgb, uShownSet );\n` +
      chunk.replace(SUN_READ, `${SUN_READ}\n\t\tdirectLight.color *= ${name};`));
  }

  /**
   * Makes `mat` take the light stored in the file's material `from`: the sky shade as three.js's own aoMap,
   * the shown shadow set in the directional-light loop only, so lamps light the stone as before.
   */
  function takeLight(mat, from, key) {
    const sets = from.emissiveMap;
    mat.aoMap = from.aoMap;
    mat.emissiveMap = null; // or the shadow picture would glow
    const before = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader, renderer) => {
      if (before) before.call(mat, shader, renderer);
      dimSun(shader, 'storedShadow', 'uStoredShadows', sets, 'vUv2');
    };
    mat.customProgramCacheKey = () => key;
  }

  /**
   * After the swap, every MeshStandardMaterial under the `player` object takes the sun's or moon's light only as far as
   * the bodies picture says at its mesh's own place; lamps light it as before. Otherwise does nothing.
   * Call once, before the shaders are made ready.
   */
  function shadeHero(player) {
    if (state !== 'swapped') return;
    // A Set: many meshes share one material, and it must be changed only once.
    const mats = new Set();
    player.traverse((o) => { if (o.material && o.material.isMeshStandardMaterial) mats.add(o.material); });
    const corner = `vec2( ${SQUARE.x0.toFixed(1)}, ${SQUARE.z0.toFixed(1)} )`;
    const size = `vec2( ${(SQUARE.x1 - SQUARE.x0).toFixed(1)}, ${(SQUARE.z1 - SQUARE.z0).toFixed(1)} )`;
    for (const mat of mats) {
      const before = mat.onBeforeCompile;
      const key = mat.customProgramCacheKey(); // read first: three.js's own key is the text of onBeforeCompile
      mat.onBeforeCompile = (shader, renderer) => {
        before.call(mat, shader, renderer);
        // Right after main() opens: the cloth hooks replace some of three.js's #include lines.
        shader.vertexShader = 'varying vec2 vBodiesUv;\n' + shader.vertexShader.replace('void main() {',
          `void main() {\n\tvBodiesUv = ( modelMatrix[ 3 ].xz - ${corner} ) / ${size};`);
        dimSun(shader, 'bodyLight', 'uBodies', bodies, 'vBodiesUv');
        shader.fragmentShader = 'varying vec2 vBodiesUv;\n' + shader.fragmentShader;
      };
      mat.customProgramCacheKey = () => `${key}|ruins_bodies`;
    }
  }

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
      bodies = mesh.material.roughnessMap;
      takeLight(mat, mesh.material, 'ruins_ground_lit');
      mesh.material = mat;
    }
    // A Set: the loader shares one material between stone meshes, and it must be changed only once.
    for (const mat of new Set(meshesOf(stone).map((m) => m.material))) takeLight(mat, mat, 'ruins_stone_lit');
    for (const mesh of meshesOf(stone).concat(meshesOf(ground))) {
      mesh.castShadow = false;
      mesh.receiveShadow = false;
    }
    world.landmarks.swapCornerRuins(stone.userData.solids);
    world.scene.add(stone, ground);
    circles = stone.userData.clear;
    switchHeight = stone.userData.light.switchHeight;
    state = 'swapped';
    world.rebuildChunks();
  }

  /** Which shadow set shows (F2): 'moon', 'low' or 'high', for a light `height` degrees up; `moon` if the moon gives it. */
  const setFor = (height, moon) => (moon ? 'moon' : height >= switchHeight ? 'high' : 'low');

  /** Shows the set that belongs to the sky `cel` (Env's state); the moon gives the light while the sun is below the horizon. */
  function followSky(cel) {
    if (!active) return;
    const set = setFor(Math.asin(cel.shadowDir.y) * 180 / Math.PI, cel.sunDir.y < 0);
    for (let i = 0; i < SETS.length; i++) shown.value[i] = +(SETS[i] === set);
  }

  /** The set that shows now. */
  const shownSet = () => SETS[shown.value.indexOf(1)];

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

  return { load, pending, trySwap, giveUp, shadeHero, setFor, followSky, shownSet, bounds, clears, clearPlants, cutGround };
})();
