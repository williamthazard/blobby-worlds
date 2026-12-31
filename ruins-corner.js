// The ruins corner's new stone, ground (story 163) and plants (story 164), at #ruins only.
// Today's corner is built first; the three model files then load behind the title card and are swapped in
// together, before the shaders are made ready. If they can't be, today's corner simply stays.
// The stone's and ground's shadows and sky shade were worked out in advance (story 167, Quality profiles F2).
// ruins-meadow.js makes the plants.
const RuinsCorner = (() => {
  // #ruins-today is the same spot with today's stones, so AT_RUINS_CORNER can't be used here.
  const active = typeof location !== 'undefined' && location.hash === '#ruins';
  const SQUARE = { x0: 31, x1: 79, z0: -29, z1: 19 };
  const KEYS = ['ruins_stone', 'ruins_ground', 'ruins_plants'];
  const PLANT_MESHES = ['oak_near_bark', 'oak_near_leaf', 'oak_far_bark', 'oak_far_leaf'];
  const KEEP = ['rock', 'boulderRock', 'runeStone', 'lilypad']; // inside the square these stay unless a stone stands there
  const FOG_LOOK_FRAMES = 15; // one full look for things lost in the fog is spread over this many pictures
  const FOG_BIG_M = 40; // a radius from which something is never left out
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

  const PATCH_NUMBERS = ['strength', 'maxStretch', 'goneM']; // the soft patches', kept with the ground (story 168)

  /** True if `list` is a list of rows of at least `n` numbers. */
  const rows = (list, n) => Array.isArray(list) && list.every((row) => Array.isArray(row) && row.length >= n && row.every(Number.isFinite));
  const groups = (list, n) => Array.isArray(list) && list.every((group) => rows(group, n));
  const plantsWhole = (p) => !!p && rows(p.oaks, 4) && groups(p.bushes, 4) && rows(p.patches, 4) && groups(p.edgeFlowers, 5);

  const isWhole = (key, scene) => {
    const meshes = scene ? meshesOf(scene) : [];
    if (!meshes.length) return false;
    if (key === 'ruins_plants') return PLANT_MESHES.every((name) => meshes.some((m) => m.name === name && m.material && m.material.map));
    // Both stored light pictures: the sky shade (aoMap) and the three shadow sets (emissiveMap).
    if (!meshes.every((m) => m.material && m.material.aoMap && m.material.emissiveMap)) return false;
    // The bodies picture comes as the ground's metallicRoughness texture, which the loader puts in roughnessMap.
    if (key === 'ruins_ground') {
      const patch = scene.userData.softPatches;
      return !!(meshes[0].material.map && meshes[0].material.roughnessMap) && Number.isFinite(scene.userData.fogHidePx) &&
        !!patch && PATCH_NUMBERS.every((key) => Number.isFinite(patch[key]) && patch[key] > 0) && plantsWhole(scene.userData.plants);
    }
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

  /** Starts the three files at #ruins; anywhere else does nothing. `deps` as Env.preloadAll takes them. */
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

  // The materials already dealt with. Not marked in userData: a clone copies that but loses the change.
  const shaded = new WeakSet();

  function shade(root, animal) {
    if (state !== 'swapped') return;
    // A model still on its way leaves its owner sunlit: only the parts built in code would darken.
    const rig = root.userData.glbRig || root.userData.animalRig;
    const late = !!rig && !rig.ready && !rig.failed;
    if (late && animal) return;
    // A Set: many meshes share one material, and it must be changed only once.
    const mats = new Set();
    root.traverse((o) => { if (o.material && o.material.isMeshStandardMaterial && !shaded.has(o.material)) mats.add(o.material); });
    const corner = `vec2( ${SQUARE.x0.toFixed(1)}, ${SQUARE.z0.toFixed(1)} )`;
    const size = `vec2( ${(SQUARE.x1 - SQUARE.x0).toFixed(1)}, ${(SQUARE.z1 - SQUARE.z0).toFixed(1)} )`;
    for (const mat of mats) {
      shaded.add(mat);
      if (late) continue; // his stay sunlit also where an animal shares one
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
   * After the swap, every MeshStandardMaterial under the `player` object takes the sun's or moon's light only as far as
   * the bodies picture says at its mesh's own place; lamps light it as before. Otherwise does nothing.
   * Call once, before the shaders are made ready and before shadeAnimal: what he shares with an animal is his.
   */
  const shadeHero = (player) => shade(player, false);

  /**
   * The same for a friend, a wild animal or Wish. Past the square the picture gives its outermost pixels, which are fully
   * lit. Call before the shaders are made ready, and again for each animal that appears later. Never for a Gloom: nearly
   * black, it would lose its shape.
   */
  const shadeAnimal = (mesh) => shade(mesh, true);

  /**
   * Swaps the corner in one go, if all the files are there. `world` is { scene, landmarks, textures, rebuildChunks }.
   * Call only before the shaders are made ready: the new materials must be compiled with the rest.
   */
  function trySwap(world) {
    if (state !== 'loading' || !KEYS.every((key) => scenes[key])) return;
    const stone = scenes.ruins_stone;
    const ground = scenes.ruins_ground;
    let oakSolids;
    try {
      // First, while nothing has been changed yet: it reads the ground's pictures through a canvas, which can fail.
      const paint = meshesOf(ground)[0].material;
      oakSolids = RuinsMeadow.build({
        scene: world.scene, square: SQUARE, pictures: { colour: paint.map.image, shadows: paint.emissiveMap.image, sky: paint.aoMap.image },
        circles: stone.userData.clear, plants: ground.userData.plants, shown, file: scenes.ruins_plants,
      });
    } catch (err) {
      giveUp('the plants could not be made', err);
      return;
    }
    fogHidePx = ground.userData.fogHidePx;
    worldScene = world.scene;
    for (const mesh of meshesOf(ground)) {
      const mat = Shaders.createTerrainMaterial(world.textures, { lite: true, matte: true });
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
    world.landmarks.swapCornerRuins(stone.userData.solids.concat(oakSolids));
    world.scene.add(stone, ground);
    parts = { square: SQUARE, ground, stone, bodies, shown, settings: ground.userData.softPatches };
    circles = stone.userData.clear;
    switchHeight = stone.userData.light.switchHeight;
    state = 'swapped';
    world.rebuildChunks();
  }

  let parts = null;
  /** What SoftPatches.make() needs beside the scene, once the corner is swapped in; null before. */
  const patchParts = () => parts;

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

  const inCircle = (x, z) => circles.some((c) => Math.hypot(x - c[0], z - c[1]) <= c[2]);
  const inSquare = (x, z) => x >= SQUARE.x0 && x <= SQUARE.x1 && z >= SQUARE.z0 && z <= SQUARE.z1;

  /**
   * Takes today's plants in the square and the rocks under new stone out of one chunk's lists, with their solid shapes.
   * Rocks, glowing stones and lilypads elsewhere in the square stay.
   */
  function clearPlants(byType, colliders) {
    if (state !== 'swapped') return;
    for (const type in byType) {
      const list = byType[type];
      const stays = KEEP.includes(type);
      for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i];
        if (!(inCircle(p.x, p.z) || (!stays && inSquare(p.x, p.z)))) continue;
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

  // ---------- drawing less (story 164) ----------
  let fogHidePx, worldScene;
  const found = []; // the meshes and sprites of the look in progress
  let next = 0; // the next of them to look at
  let share = 0; // how many a picture
  let ball; // the sphere in hand, made once
  const gather = (o) => {
    if ((o.isMesh || o.isSprite) && !o.isInstancedMesh && o.geometry) found.push(o);
  };

  /** Leaves `o` out of the picture while it lies wholly past the fog's end and is only a few pixels tall. */
  function lookAt(o, camera, pixelsPerMetreAt1m) {
    const g = o.geometry;
    if (!g.boundingSphere) g.computeBoundingSphere();
    if (!ball) ball = new THREE.Sphere();
    ball.copy(g.boundingSphere).applyMatrix4(o.matrixWorld);
    const d = ball.center.distanceTo(camera.position);
    const lost = o.material.fog !== false && ball.radius < FOG_BIG_M && d - ball.radius > worldScene.fog.far &&
      2 * ball.radius / d * pixelsPerMetreAt1m < fogHidePx;
    o.layers.mask = lost ? 0 : 1; // not .visible, which other code sets
  }

  /** Call before each picture, after the chunks are culled: thins far grass and leaves out what the fog hides. */
  function beforePicture(camera) {
    if (state !== 'swapped') return;
    RuinsMeadow.update(camera);
    if (next >= found.length) {
      found.length = 0;
      next = 0;
      worldScene.traverseVisible(gather);
      share = Math.ceil(found.length / FOG_LOOK_FRAMES);
    }
    const scale = window.innerHeight / (2 * Math.tan(camera.fov * Math.PI / 360));
    for (const end = Math.min(found.length, next + share); next < end; next++) lookAt(found[next], camera, scale);
  }

  return { load, pending, trySwap, giveUp, shadeHero, shadeAnimal, patchParts, setFor, followSky, shownSet, bounds, clearPlants, cutGround, beforePicture };
})();
