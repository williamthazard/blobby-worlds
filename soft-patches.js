// Soft dark patches on the ground under moving things, for places with no live shadows (Quality profiles Rule 13,
// story 168). All of them are one ready-made mesh, rewritten each picture, that multiplies the ground.
const SoftPatches = (() => {
  const POOL = 32; // patches at once; bodies added after that go without
  const N = 7; // points along each side of a patch
  const V = N * N;
  const RES = 8; // drawn heights kept per metre
  const LIFT = 0.12; // above ground and slabs: lower, and the meadow's bright blades stand in front
  const STONE_LIFT = 0.07; // above a stone's top
  const WALL = 0.3; // a surface this far above the feet is a wall, not something to lie on
  const EDGE = 0.35; // a point this far below the feet is past the edge of the stone under them
  const STEP = 0.1; // stone heights further apart than this aren't one surface
  const CRACK = 3; // a gap up to this many kept heights wide between two stones is a crack: feet bridge it
  const FULL_M = 0.1; // up to this high off the ground a patch keeps its full strength
  const SLIDE = 0.35; // how much of the extra length moves away from the light, so it stays under the feet
  const FADE_S = 0.1; // a patch that changes to another surface fades out for this long, and in again for as long
  const SHADE_KEEPS = 0.35; // where a stored shadow already takes the light, only a faint patch is left
  const WARM = [1.1, 0.97, 0.85];
  const PACKED = { Int8Array: 127, Uint8Array: 255, Int16Array: 32767, Uint16Array: 65535 };

  let mesh, pos, col, square, shown, settings, bodies, ground, stone, view, fog, wide, deep;
  let n = 0;
  let picture = 0, fade = 1; // how many so far, and how much of a patch comes or goes in this one
  const lying = new WeakMap(); // by body: the height its patch lies at, and the share of it that shows
  let sx = 0, sz = 1, stretch = 1; // the way the patches reach, and how long for their width
  const sky = []; // the lights that fill a shadow
  const tint = [1, 1, 1]; // on flat ground, how much of the light a full shadow leaves

  /** Calls see(x, y, z, i) for each corner of `m`: its place in the world and its number. */
  function corners(m, see) {
    const p = m.geometry.attributes.position;
    // r128 hands back the raw whole numbers of a packed model
    const unit = p.normalized ? 1 / PACKED[(p.data || p).array.constructor.name] : 1;
    const e = m.matrixWorld.elements;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) * unit, y = p.getY(i) * unit, z = p.getZ(i) * unit;
      see(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14], i);
    }
  }

  /** The drawn height of everything under `root` at each grid point, the highest there is; NaN where there is nothing. */
  function heights(root) {
    const grid = new Float32Array(wide * deep).fill(NaN);
    root.updateMatrixWorld(true);
    root.traverse((m) => {
      if (!m.isMesh) return;
      const at = new Float64Array(m.geometry.attributes.position.count * 3);
      corners(m, (x, y, z, i) => { at[i * 3] = (x - square.x0) * RES; at[i * 3 + 1] = y; at[i * 3 + 2] = (z - square.z0) * RES; });
      const index = m.geometry.index;
      const count = index ? index.count : at.length / 3;
      for (let t = 0; t < count; t += 3) {
        const a = 3 * (index ? index.getX(t) : t), b = 3 * (index ? index.getX(t + 1) : t + 1), c = 3 * (index ? index.getX(t + 2) : t + 2);
        const d = (at[b + 2] - at[c + 2]) * (at[a] - at[c]) + (at[c] - at[b]) * (at[a + 2] - at[c + 2]);
        if (Math.abs(d) < 1e-6) continue; // seen edge-on from above
        const j1 = Math.min(deep - 1, Math.floor(Math.max(at[a + 2], at[b + 2], at[c + 2]) + 0.01));
        const i1 = Math.min(wide - 1, Math.floor(Math.max(at[a], at[b], at[c]) + 0.01));
        for (let j = Math.max(0, Math.ceil(Math.min(at[a + 2], at[b + 2], at[c + 2]) - 0.01)); j <= j1; j++) {
          for (let i = Math.max(0, Math.ceil(Math.min(at[a], at[b], at[c]) - 0.01)); i <= i1; i++) {
            const u = ((at[b + 2] - at[c + 2]) * (i - at[c]) + (at[c] - at[b]) * (j - at[c + 2])) / d;
            const v = ((at[c + 2] - at[a + 2]) * (i - at[c]) + (at[a] - at[c]) * (j - at[c + 2])) / d;
            if (u < -0.001 || v < -0.001 || u + v > 1.001) continue;
            const y = u * at[a + 1] + v * at[b + 1] + (1 - u - v) * at[c + 1];
            if (!(grid[j * wide + i] >= y)) grid[j * wide + i] = y;
          }
        }
      }
    });
    return grid;
  }

  /**
   * Fills the cracks between stones, as high as the lower side: a patch would drop into them for a moment. A wider gap
   * stays open all the way across: filled only in its middle, it would lift a patch there for a moment.
   */
  function closeCracks() {
    const drawn = stone.slice();
    // The highest point of each stretch of CRACK + 1 that holds k, and the lowest of those.
    const closed = (k, by) => {
      let least = Infinity;
      for (let from = -CRACK; from <= 0 && least > -Infinity; from++) {
        let top = -Infinity;
        for (let i = from; i <= from + CRACK; i++) if (drawn[k + by * i] > top) top = drawn[k + by * i];
        if (top < least) least = top;
      }
      return least;
    };
    for (let j = 0; j < deep; j++) {
      for (let i = CRACK; i < wide - CRACK; i++) {
        const k = j * wide + i;
        const top = Math.max(closed(k, 1), closed(k, wide));
        if (top > ground[k] + WALL && !(drawn[k] > top - STEP)) stone[k] = top;
      }
    }
  }

  /** `grid` at (x, z), read between its points where they are one surface; NaN where there is nothing. */
  function read(grid, x, z) {
    const fx = (x - square.x0) * RES, fz = (z - square.z0) * RES;
    if (fx < 0 || fz < 0 || fx > wide - 1 || fz > deep - 1) return NaN;
    const i = Math.min(wide - 2, fx | 0), j = Math.min(deep - 2, fz | 0), k = j * wide + i;
    const u = fx - i, v = fz - j;
    const a = grid[k], b = grid[k + 1], c = grid[k + wide], d = grid[k + wide + 1];
    // false also when one is NaN
    if (grid === ground || (Math.abs(a - b) < STEP && Math.abs(a - c) < STEP && Math.abs(a - d) < STEP)) {
      return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
    }
    return grid[Math.round(fz) * wide + Math.round(fx)];
  }

  /** The drawn ground at (x, z); past the square there is only the land's own height. */
  function groundAt(x, z) {
    const y = read(ground, x, z);
    return y === y ? y : heightAt(x, z);
  }

  /** The ground, or the stone or slab that lies higher there. */
  function topAt(x, z) {
    const low = groundAt(x, z), t = read(stone, x, z);
    return t > low ? t : low;
  }

  /** The share of the shown light that reaches a body at (x, z) past the stored shadows. */
  function lightAt(x, z) {
    const u = (x - square.x0) / (square.x1 - square.x0), v = (z - square.z0) / (square.z1 - square.z0);
    if (!(u >= 0 && u < 1 && v >= 0 && v < 1)) return 1;
    const k = ((v * bodies.height | 0) * bodies.width + (u * bodies.width | 0)) * 4;
    const set = shown.value;
    return (bodies.data[k] * set[0] + bodies.data[k + 1] * set[1] + bodies.data[k + 2] * set[2]) / 255;
  }

  /** The round soft picture, and the mesh that multiplies the ground by the colour of each of its points. */
  function makeMesh() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const g = canvas.getContext('2d');
    const soft = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    for (const [at, a] of [[0, 1], [0.45, 0.8], [0.75, 0.3], [1, 0]]) soft.addColorStop(at, `rgba(255,255,255,${a})`);
    g.fillStyle = soft;
    g.fillRect(0, 0, 64, 64);

    const geo = new THREE.BufferGeometry();
    pos = new THREE.BufferAttribute(new Float32Array(POOL * V * 3), 3).setUsage(THREE.DynamicDrawUsage);
    col = new THREE.BufferAttribute(new Float32Array(POOL * V * 4), 4).setUsage(THREE.DynamicDrawUsage);
    const uv = new Float32Array(POOL * V * 2);
    const index = [];
    for (let k = 0; k < POOL * V; k++) {
      const i = k % N, j = (k / N | 0) % N;
      uv[k * 2] = i / (N - 1);
      uv[k * 2 + 1] = j / (N - 1);
      if (i < N - 1 && j < N - 1) index.push(k, k + N, k + 1, k + 1, k + N, k + N + 1);
    }
    geo.setAttribute('position', pos);
    geo.setAttribute('color', col);
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(index);
    geo.setDrawRange(0, 0);
    // ground * mix(1, colour, alpha), with no shader of our own. No fog: a patch fades with its distance in add().
    const material = new THREE.MeshBasicMaterial({
      map: new THREE.CanvasTexture(canvas), vertexColors: true, transparent: true, depthWrite: false, fog: false, toneMapped: false,
      premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, side: THREE.DoubleSide,
    });
    const out = new THREE.Mesh(geo, material);
    out.name = 'soft_patches';
    out.frustumCulled = false;
    out.renderOrder = -1; // under water and glows
    return out;
  }

  /**
   * Call once, after the scene has its lights and before the shaders are made ready. `square` is { x0, x1, z0, z1 };
   * `ground` and `stone` are the drawn objects lying in it; `bodies` the picture of the stored light at a body
   * (red, green, blue for the three sets) and `shown` the uniform that picks the set; `settings` is
   * { strength, maxStretch, goneM }.
   */
  function make(world) {
    ({ square, shown, settings } = world);
    wide = (square.x1 - square.x0) * RES + 1;
    deep = (square.z1 - square.z0) * RES + 1;
    ground = heights(world.ground);
    stone = heights(world.stone);
    closeCracks();
    const image = world.bodies.image;
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const g = canvas.getContext('2d');
    g.drawImage(image, 0, 0);
    bodies = { width: image.width, height: image.height, data: g.getImageData(0, 0, image.width, image.height).data };
    sky.length = 0;
    world.scene.traverse((o) => { if (o.isHemisphereLight || o.isAmbientLight) sky.push(o); });
    fog = world.scene.fog;
    mesh = makeMesh();
    world.scene.add(mesh);
  }

  /** Starts a picture, `seconds` after the last: `light` is the sun's or moon's DirectionalLight. False until make() has run. */
  function begin(camera, light, seconds) {
    if (!mesh) return false;
    picture++;
    fade = seconds / FADE_S;
    view = camera.position;
    n = 0;
    const x = light.position.x - light.target.position.x;
    const y = light.position.y - light.target.position.y;
    const z = light.position.z - light.target.position.z;
    const flat = Math.hypot(x, z) || 1;
    const height = y / (Math.hypot(x, y, z) || 1);
    sx = -x / flat;
    sz = -z / flat;
    stretch = Math.max(1, Math.min(settings.maxStretch, 1 / height));
    let r = 0, g = 0, b = 0;
    for (let i = 0; i < sky.length; i++) {
      const c = sky[i].color, k = sky[i].intensity;
      r += c.r * k;
      g += c.g * k;
      b += c.b * k;
    }
    const s = light.intensity * Math.max(0, height), c = light.color;
    tint[0] = r / (r + c.r * s || 1);
    tint[1] = g / (g + c.g * s || 1);
    tint[2] = b / (b + c.b * s || 1);
    return true;
  }

  /**
   * Where the patch of `who` lies, now that `foot` is the surface under it. Along the side of a stone that changes from
   * picture to picture: the patch stays where it was and fades, and moves only once nothing of it shows.
   */
  function settle(who, foot) {
    let at = lying.get(who);
    if (!at) lying.set(who, at = { foot, shows: 1, picture });
    if (at.picture < picture - 1) at.shows = 0; // not drawn in the last picture: nothing to fade
    if (Math.abs(foot - at.foot) > WALL && at.shows > 0) {
      at.shows = Math.max(0, at.shows - fade);
    } else {
      at.foot = foot;
      at.shows = Math.min(1, at.shows + fade);
    }
    at.picture = picture;
    return at;
  }

  /**
   * One body, feet at (x, y, z), `radius` half as wide as it is; `strength` 1 for a body that touches the ground.
   * `who` is the same object for this body in every picture. A stone's top up to `reach` metres above the feet still
   * carries it; under a higher one the patch lies on the ground.
   */
  function add(x, y, z, radius, strength, who, reach = 0.15) {
    if (!mesh || n >= POOL) return;
    if (!sphereInView(x, y, z, settings.goneM + 1.5 * radius * stretch)) return; // room for the whole patch
    const far = Math.hypot(x - view.x, z - view.z);
    const clear = fog ? 1 - Math.min(1, Math.max(0, (far - fog.near) / (fog.far - fog.near))) : 1;
    let foot = topAt(x, z);
    if (foot > y + reach) foot = groundAt(x, z); // he is under it or beside it, not on it
    const low = groundAt(x, z);
    if (foot < WATER_Y - 0.05) return;
    if (who) {
      const at = settle(who, foot);
      foot = at.foot;
      strength *= at.shows;
    }
    const gap = Math.max(0, y - foot);
    let a = strength * clear * (1 - Math.min(1, Math.max(0, (gap - FULL_M) / (settings.goneM - FULL_M))));
    if (a <= 0.02) return;
    const light = lightAt(x, z);
    a *= SHADE_KEEPS + (1 - SHADE_KEEPS) * light;
    const stays = 1 - settings.strength; // of the light's full shadow
    const red = stays * WARM[0] * (1 - light + tint[0] * light);
    const green = stays * WARM[1] * (1 - light + tint[1] * light);
    const blue = stays * WARM[2] * (1 - light + tint[2] * light);
    const long = radius * stretch;
    const off = (long - radius) * SLIDE;
    const onStone = foot - low > WALL;
    const P = pos.array, C = col.array;
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const across = (i / (N - 1) * 2 - 1) * radius, along = (j / (N - 1) * 2 - 1) * long + off;
        const px = x + sz * across + sx * along, pz = z - sx * across + sz * along;
        let h = topAt(px, pz), shows = a;
        if (onStone) {
          // flat at the feet: draped over a round or jointed top it would break into shards
          if (h < foot - EDGE) shows = 0; // past the stone's edge
          h = (h > foot && h <= foot + WALL ? h : foot) + STONE_LIFT;
        } else {
          if (h > foot + WALL) h = groundAt(px, pz); // never up a wall
          h += LIFT;
          if (h > foot + 0.4) shows = 0; // a steep bank: none of it shows above the feet
        }
        const k = n * V + j * N + i;
        P[k * 3] = px;
        P[k * 3 + 1] = h;
        P[k * 3 + 2] = pz;
        C[k * 4] = red;
        C[k * 4 + 1] = green;
        C[k * 4 + 2] = blue;
        C[k * 4 + 3] = shows;
      }
    }
    n++;
  }

  /** Draws the bodies added since begin(), and no others. */
  function end() {
    if (!mesh) return;
    mesh.geometry.setDrawRange(0, n * (N - 1) * (N - 1) * 6);
    pos.updateRange.count = n * V * 3;
    col.updateRange.count = n * V * 4;
    pos.needsUpdate = col.needsUpdate = true;
  }

  /**
   * Half the width of the solid meshes under `root`, mean of its two ways, in root's own size (times root.scale for
   * the drawn one); 0 if it has none. See-through parts (glows) and hidden ones don't count. Reads every corner: measure once.
   */
  function halfWidth(root) {
    root.updateMatrixWorld(true);
    const e = root.matrixWorld.elements;
    const xx = e[0] * e[0] + e[1] * e[1] + e[2] * e[2];
    const zz = e[8] * e[8] + e[9] * e[9] + e[10] * e[10];
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    root.traverseVisible((m) => {
      if (!m.isMesh || m.material.transparent || !m.geometry.attributes.position) return;
      corners(m, (x, y, z) => {
        const dx = x - e[12], dy = y - e[13], dz = z - e[14];
        const lx = (e[0] * dx + e[1] * dy + e[2] * dz) / xx, lz = (e[8] * dx + e[9] * dy + e[10] * dz) / zz;
        x0 = Math.min(x0, lx);
        x1 = Math.max(x1, lx);
        z0 = Math.min(z0, lz);
        z1 = Math.max(z1, lz);
      });
    });
    return x1 >= x0 ? 0.25 * (x1 - x0 + z1 - z0) : 0;
  }

  return { make, begin, add, end, halfWidth };
})();
