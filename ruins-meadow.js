// The ruins corner's plants (story 164), at #ruins only: grass tufts, flowers, oaks and berry bushes.
// RuinsCorner builds them once, while it swaps the corner in; heights come from heightAt, places from the ground file.
const RuinsMeadow = (() => {
  const CELL = 8; // metres a grass square spans; flowers share squares twice as wide, for fewer draw calls
  const RING = 8; // metres of grass past the corner's square, thinning out
  const TUFTS_PER_M2 = 9;
  const BLADES = 7;
  const BLADE_WIDE = 1.35;
  const TUFT_WIDE = 1.25;
  const SMALL_PER_M2 = 11 / 9; // tries; only those in a flowery spot of the noise grow
  const SMALL_COLOURS = [0xfff4d0, 0xffe066, 0x7eb8ff, 0xc292ff, 0xff8474];
  const PATCH_PER_M2 = 14;
  const PATCH_GRASS = 0.6; // how tall the grass stands inside a patch
  const TRAIL_MAX = 0.5; // no tuft or small flower where the worn path is stronger than this
  const PATCH_TRAIL_MAX = 0.1;
  const NEAR = 11, MID = 20, FAR_KEEP = 0.22; // metres: all tufts up to NEAR, this share of them from MID on
  const FADE = 21, END = 33; // metres: plants shrink away between these
  const OAK_FAR_M = 24; // the light oak from here on
  const OAK_TRUNK_R = 0.48, OAK_TALL = 9; // metres at size 1
  const CHUNK_OAK_SCALE = 1.1; // today's oaks outside, drawn as the new one
  const BUSH_TINT = [0.96, 1.02, 0.92]; // as today's bushes
  const CROWN_DARK = 0.45; // a crown's colour at its bottom, 1 at its top: gives the trees volume

  let squares = []; // { m, ranks, x0, x1, z0, z1 }
  let oak = null; // { bark, leaf, near: [bark, leaf shapes], far: [...] }

  const rng = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  /** Metres from (x, z) out of the square; 0 inside it. */
  const past = (sq, x, z) => Math.hypot(Math.max(sq.x0 - x, 0, x - sq.x1), Math.max(sq.z0 - z, 0, z - sq.z1));
  const trail = (x, z) => (Regions.getTrailWeight ? Regions.getTrailWeight(x, z) : 0);

  /** A picture's pixels, read once through a canvas. */
  function pixels(img) {
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    return { d: ctx.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height };
  }

  /** The ground's own colour, stored shadows and sky shade at (x, z); its pictures cover the square exactly. */
  function groundReader(pictures, square) {
    const colour = pixels(pictures.colour);
    const shadows = pixels(pictures.shadows);
    const sky = pixels(pictures.sky);
    const at = (pic, x, z) => {
      const px = Math.min(pic.w - 1, Math.max(0, (x - square.x0) / (square.x1 - square.x0) * pic.w | 0));
      const py = Math.min(pic.h - 1, Math.max(0, (z - square.z0) / (square.z1 - square.z0) * pic.h | 0));
      const i = (py * pic.w + px) * 4;
      return [pic.d[i] / 255, pic.d[i + 1] / 255, pic.d[i + 2] / 255];
    };
    return {
      colour: (x, z) => at(colour, x, z),
      // path, stone foot or bare earth in the ground's own picture grows nothing
      green: (c) => c[1] >= c[0] * 1.15,
      lit: (x, z) => at(shadows, x, z),
      sky: (x, z) => at(sky, x, z)[0], // one grey channel
    };
  }

  // Lambert, so today's lights and fog apply by themselves.
  function tuftMaterial(shown) {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    mat.customProgramCacheKey = () => 'ruins_meadow';
    mat.onBeforeCompile = (shader) => {
      const u = Shaders.uniforms;
      Object.assign(shader.uniforms, {
        uTime: u.uTime, uPlayerPos: u.uPlayerPos, uCloudOffset: u.uCloudOffset, uSunDir: u.uSunDir, uNightFactor: u.uNightFactor, uShownSet: shown,
      });
      const SUN = 'getDirectionalDirectLightIrradiance( directionalLights[ i ], geometry, directLight );';
      const light = THREE.ShaderChunk.lights_lambert_vertex; // copied, never edited: every shader reads it
      if (!light.includes(SUN)) throw new Error('Ruins meadow: three.js light loop not found');
      shader.vertexShader = 'attribute vec4 aShade;\nuniform vec3 uShownSet, uPlayerPos, uSunDir;\nuniform float uTime, uNightFactor;\nuniform vec2 uCloudOffset;\n' + shader.vertexShader
        // a negative colour is the shape's own (stem, leaf, flower middle); any other takes the plant's colour
        .replace('#include <color_vertex>', 'vColor = color.r < 0.0 ? -color : color * instanceColor;')
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3( 0.0, 1.0, 0.0 );')
        .replace('#include <begin_vertex>', `vec3 transformed = position;
vec3 root = instanceMatrix[ 3 ].xyz;
float d = length( ( viewMatrix * vec4( root, 1.0 ) ).xyz );
float keep = mix( 1.0, ${FAR_KEEP.toFixed(3)}, smoothstep( ${NEAR.toFixed(1)}, ${MID.toFixed(1)}, d ) );
float size = clamp( ( keep * 1.12 - aShade.w ) * 8.0, 0.0, 1.0 ) * ( 1.0 - smoothstep( ${FADE.toFixed(1)}, ${END.toFixed(1)}, d ) );
transformed.xz *= min( inversesqrt( keep ), 1.8 );
transformed *= size;
float h2 = position.y * position.y;
transformed.x += h2 * 0.5 * sin( uTime * 1.7 + root.x * 0.6 + root.z * 0.4 ) * size;
vec2 away = root.xz - uPlayerPos.xz;
float pd = length( away );
float push = ( 1.0 - smoothstep( 0.15, 1.2, pd ) ) * step( abs( root.y - uPlayerPos.y ), 2.0 ) * position.y;
vec2 local = vec2( dot( away / max( pd, 0.01 ), normalize( instanceMatrix[ 0 ].xz ) ), dot( away / max( pd, 0.01 ), normalize( instanceMatrix[ 2 ].xz ) ) );
transformed.xz += local * push * 1.2;
transformed.y -= push * 0.35;`)
        .replace('#include <lights_lambert_vertex>', light.replace(SUN, `${SUN}\n\t\tdirectLight.color *= dot( aShade.rgb, uShownSet );`) + `
#ifdef DOUBLE_SIDED
vLightBack = vLightFront; vIndirectBack = vIndirectFront; // a blade is lit like the ground from both sides
#endif
vec2 cs = ( root.xz - uCloudOffset ) * 0.016;
float cl = smoothstep( 0.46, 0.84, ( sin( cs.x * 1.7 + cos( cs.y * 1.3 + 0.8 ) ) * 0.5 + 0.5 ) * 0.62 + ( sin( cs.x * 3.1 - cs.y * 2.4 + 1.9 ) * 0.5 + 0.5 ) * 0.38 );
vColor.rgb *= 1.0 - cl * 0.23 * ( 1.0 - clamp( uNightFactor, 0.0, 1.0 ) * 0.78 ) * smoothstep( 0.02, 0.25, uSunDir.y );`);
    };
    return mat;
  }

  function geometry(P, C, I) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(P.map((v, i) => +(i % 3 === 1)), 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    if (I) g.setIndex(I);
    return g;
  }

  function tuftShape() {
    const r = rng(17), P = [], C = [];
    for (let k = 0; k < BLADES; k++) {
      const a = r() * 6.28, q = 0.16 * Math.sqrt(r()), x = Math.cos(a) * q, z = Math.sin(a) * q;
      const h = (0.12 + 0.2 * r()) * (1 + 0.5 * (r() < 0.2)), w = (0.012 + 0.011 * r()) * BLADE_WIDE;
      const b = r() * 6.28, lean = h * (0.15 + 0.45 * r()), c = Math.cos(b), s = Math.sin(b), g = 0.85 + 0.3 * r();
      P.push(x - s * w, 0, z + c * w, x + s * w, 0, z - c * w, x + c * lean, h, z + s * lean);
      C.push(0.62 * g, 0.62 * g, 0.62 * g, 0.62 * g, 0.62 * g, 0.62 * g, 1.6 * g, 1.5 * g, 1.2 * g);
    }
    return geometry(P, C, null);
  }

  /** A five-petal flower, about 9 cm across on a 24 cm stem before scaling; `inner` shades the petals' roots. */
  function flowerShape(inner, mid, leaves) {
    const P = [], C = [], I = [], rad = 0.011, len = 0.032, wid = 0.03, cup = 0.45, stem = 0.24;
    const add = (p, c) => { P.push(...p); C.push(...c); return P.length / 3 - 1; };
    const own = (r, g, b) => [-r * r, -g * g, -b * b]; // the shape's own colour, linear
    const grey = (v) => [v, v, v];
    for (let k = 0; k < 3; k++) {
      const a = k * 2.094, x = Math.cos(a) * 0.004, z = Math.sin(a) * 0.004;
      add([x, 0, z], own(0.3, 0.45, 0.15));
      add([x * 0.7 + 0.012, stem, z * 0.7], own(0.4, 0.58, 0.2));
    }
    for (let k = 0; k < 3; k++) { const a = k * 2, b = ((k + 1) % 3) * 2; I.push(a, b, a + 1, b, b + 1, a + 1); }
    for (let k = 0; k < 5; k++) {
      const a = k / 5 * 6.2832, c = Math.cos(a), s = Math.sin(a);
      const at = (r, w, y) => [0.012 + c * r - s * w, stem + y, s * r + c * w];
      const i0 = add(at(rad * 0.5, -wid * 0.28, 0.002), grey(inner));
      add(at(rad * 0.5, wid * 0.28, 0.002), grey(inner));
      add(at(rad + len * 0.62, -wid * 0.5, len * cup * 0.7), grey(mid));
      add(at(rad + len * 0.62, wid * 0.5, len * cup * 0.7), grey(mid));
      add(at(rad + len, 0, len * cup), grey(1));
      I.push(i0, i0 + 1, i0 + 2, i0 + 1, i0 + 3, i0 + 2, i0 + 2, i0 + 3, i0 + 4);
    }
    const top = add([0.012, stem + rad * 0.75, 0], own(0.95, 0.72, 0.1)), e0 = P.length / 3;
    for (let k = 0; k < 6; k++) add([0.012 + Math.cos(k * 1.047) * rad, stem + 0.003, Math.sin(k * 1.047) * rad], own(0.8, 0.55, 0.08));
    for (let k = 0; k < 6; k++) I.push(top, e0 + (k + 1) % 6, e0 + k);
    for (let k = 0; k < leaves; k++) {
      const a = k / leaves * 6.2832 + 0.5, c = Math.cos(a), s = Math.sin(a);
      const at = (r, w, y) => [c * r - s * w, y, s * r + c * w];
      // darker than the grass, so they read against it
      const i0 = add(at(0.002, 0, 0.02), own(0.1, 0.22, 0.07));
      add(at(0.032, -0.017, 0.11), own(0.16, 0.34, 0.1));
      add(at(0.068, 0, 0.13 + 0.025 * k), own(0.3, 0.52, 0.16));
      add(at(0.032, 0.017, 0.11), own(0.16, 0.34, 0.1));
      I.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
    }
    return geometry(P, C, I);
  }

  /**
   * One square's plants: the shared shape, its own sphere, instances in rank order so that `count` thins evenly.
   * items are { m: matrix, col, rank, lit }.
   */
  function addSquare(group, base, mat, items, box) {
    if (!items.length) return;
    const g = new THREE.BufferGeometry();
    for (const k in base.attributes) g.setAttribute(k, base.attributes[k]);
    g.setIndex(base.index);
    items.sort((a, b) => a.rank - b.rank);
    const shade = new Float32Array(items.length * 4);
    const ranks = new Float32Array(items.length);
    let lo = Infinity, hi = -Infinity;
    items.forEach((it, i) => {
      shade.set([it.lit[0], it.lit[1], it.lit[2], it.rank], i * 4);
      ranks[i] = it.rank;
      lo = Math.min(lo, it.m.elements[13]);
      hi = Math.max(hi, it.m.elements[13]);
    });
    g.setAttribute('aShade', new THREE.InstancedBufferAttribute(shade, 4));
    // the margins hold the widest, tallest, wind-bent plant
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3((box.x0 + box.x1) / 2, (lo + hi) / 2 + 0.3, (box.z0 + box.z1) / 2),
      Math.hypot((box.x1 - box.x0) / 2 + 0.7, (hi - lo) / 2 + 0.65, (box.z1 - box.z0) / 2 + 0.7));
    const m = new THREE.InstancedMesh(g, mat, items.length);
    items.forEach((it, i) => { m.setMatrixAt(i, it.m); m.setColorAt(i, it.col); });
    m.frustumCulled = true; // r128 switches culling off for instanced meshes; the sphere above holds them all
    group.add(m);
    squares.push({ m, ranks, ...box });
  }

  const boxOf = (items) => {
    const box = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
    for (const it of items) {
      box.x0 = Math.min(box.x0, it.m.elements[12]); box.x1 = Math.max(box.x1, it.m.elements[12]);
      box.z0 = Math.min(box.z0, it.m.elements[14]); box.z1 = Math.max(box.z1, it.m.elements[14]);
    }
    return box;
  };

  const UP = () => new THREE.Vector3(0, 1, 0);
  const plant = (x, z, q, sx, sy) => new THREE.Matrix4().compose(new THREE.Vector3(x, heightAt(x, z) - 0.03, z), q, new THREE.Vector3(sx, sy, sx));
  const linear = (hex) => new THREE.Color(hex).convertSRGBToLinear();

  /** Grass tufts and the small flowers among them, over the square and thinning out past it. */
  function grass(group, ground, square, inStone, patches, mat) {
    // shorter grass where a patch grows, so its heads and leaves show
    const inPatch = (x, z) => patches.some((p) => Math.hypot(x - p[0], z - p[1]) < p[2]);
    const tuft = tuftShape(), small = flowerShape(0.7, 1, 0), q = new THREE.Quaternion(), Y = UP(), col = new THREE.Color();
    const x0 = square.x0 - RING, z0 = square.z0 - RING;
    const nx = Math.ceil((square.x1 - square.x0 + 2 * RING) / CELL), nz = Math.ceil((square.z1 - square.z0 + 2 * RING) / CELL);
    const n = Math.round(CELL * Math.sqrt(TUFTS_PER_M2));
    const beds = new Map();
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const box = { x0: x0 + i * CELL, x1: x0 + (i + 1) * CELL, z0: z0 + j * CELL, z1: z0 + (j + 1) * CELL };
      const r = rng(1000 + i * 97 + j * 13), tufts = [];
      const bedKey = `${i >> 1},${j >> 1}`;
      if (!beds.has(bedKey)) beds.set(bedKey, { items: [], box: { x0: box.x0, x1: box.x0 + 2 * CELL, z0: box.z0, z1: box.z0 + 2 * CELL } });
      for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
        const x = box.x0 + (a + r()) * CELL / n, z = box.z0 + (b + r()) * CELL / n;
        const yaw = r() * 6.28, rank = r(), keep = r(), hr = r(), out = past(square, x, z);
        let lit = [1, 1, 1];
        if (inStone(x, z) || trail(x, z) > TRAIL_MAX) continue;
        if (out === 0) {
          const c = ground.colour(x, z);
          if (!ground.green(c)) continue;
          // a tuft has no sky picture of its own, so the ground's goes into its colour
          col.setRGB(c[0], c[1], c[2]).convertSRGBToLinear().multiplyScalar(ground.sky(x, z));
          lit = ground.lit(x, z);
        } else {
          if (out > RING || keep < out / RING) continue;
          const h = heightAt(x, z);
          if (h < 2 || h > 12.5) continue;
          terrainColor(x, z, h, col);
        }
        const tall = (0.7 + noise2(x * 0.42, z * 0.42) + 0.2 * hr) * (inPatch(x, z) ? PATCH_GRASS : 1);
        tufts.push({ m: plant(x, z, q.setFromAxisAngle(Y, yaw), TUFT_WIDE, tall), col: col.clone(), rank, lit });
      }
      for (let k = 0; k < SMALL_PER_M2 * CELL * CELL; k++) {
        const x = box.x0 + r() * CELL, z = box.z0 + r() * CELL;
        const yaw = r() * 6.28, u = 1.9 + 0.9 * r(), tall = 0.8 + 0.6 * r(), rank = r();
        if (past(square, x, z) > 0 || noise2(x * 0.3 + 19, z * 0.3 + 7) < 0.62 || inStone(x, z) || trail(x, z) > TRAIL_MAX) continue;
        if (!ground.green(ground.colour(x, z))) continue;
        const hex = SMALL_COLOURS[noise2(x * 0.11 + 5, z * 0.11 + 31) * 17 % SMALL_COLOURS.length | 0];
        beds.get(bedKey).items.push({ m: plant(x, z, q.setFromAxisAngle(Y, yaw), u, u * tall), col: linear(hex), rank, lit: ground.lit(x, z) });
      }
      addSquare(group, tuft, mat, tufts, box);
    }
    for (const bed of beds.values()) addSquare(group, small, mat, bed.items, bed.box);
  }

  /** The listed flower patches and the flowers at the edge stones' feet; rank 0, so they never thin out. */
  function listedFlowers(group, ground, square, inStone, plants, mat) {
    const clump = flowerShape(0.4, 0.82, 3);
    const q = new THREE.Quaternion(), turn = new THREE.Euler(0, 0, 0, 'YXZ'), Y = UP(), r = rng(4242);
    for (const [px, pz, radius, hex] of plants.patches) {
      const items = [];
      for (let i = 0; i < radius * radius * PATCH_PER_M2; i++) {
        // closer together in the middle, loose at the rim
        const a = r() * 6.28, out = Math.pow(r(), 0.75), x = px + Math.cos(a) * radius * out, z = pz + Math.sin(a) * radius * out;
        const wide = 3.6 + 1.6 * r(); // heads 0.31 to 0.45 m across
        const tall = (0.62 - 0.22 * out + 0.16 * (r() - 0.5)) / 0.24; // heads 0.32 to 0.7 m up, highest in the middle
        turn.set((r() - 0.5) * 0.7, r() * 6.28, (r() - 0.5) * 0.7);
        const tone = 0.78 + 0.34 * r();
        if (inStone(x, z) || trail(x, z) > PATCH_TRAIL_MAX || (past(square, x, z) === 0 && !ground.green(ground.colour(x, z)))) continue;
        items.push({ m: plant(x, z, q.setFromEuler(turn), wide, tall), col: linear(hex).multiplyScalar(tone), rank: 0, lit: ground.lit(x, z) });
      }
      addSquare(group, clump, mat, items, boxOf(items));
    }
    for (const side of plants.edgeFlowers) {
      // drawn like the patches' flowers; outside the square, where no shadows are stored: fully lit
      const items = side.map(([x, z, wide, yaw, hex]) => {
        const tall = (0.3 + 0.25 * r()) / 0.24; // heads 0.3 to 0.55 m up
        turn.set((r() - 0.5) * 0.7, yaw, (r() - 0.5) * 0.7);
        return { m: plant(x, z, q.setFromEuler(turn), wide, tall), col: linear(hex).multiplyScalar(0.78 + 0.34 * r()), rank: 0, lit: [1, 1, 1] };
      });
      addSquare(group, clump, mat, items, boxOf(items));
    }
  }

  function oakKit(file) {
    const part = (name) => file.getObjectByName(name);
    const barkMap = part('oak_near_bark').material.map;
    barkMap.wrapS = barkMap.wrapT = THREE.MirroredRepeatWrapping;
    const bark = new THREE.MeshLambertMaterial({ map: barkMap, vertexColors: true });
    bark.color.setRGB(0.84, 0.65, 0.46);
    bark.customProgramCacheKey = () => 'ruins_bark';
    const leaf = new THREE.MeshLambertMaterial({ map: part('oak_near_leaf').material.map, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.42 });
    leaf.color.setRGB(2.04, 2.0, 1.7);
    leaf.customProgramCacheKey = () => 'ruins_leaf';
    leaf.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace('#include <lights_lambert_vertex>',
        '#include <lights_lambert_vertex>\n#ifdef DOUBLE_SIDED\nvLightBack = vLightFront; vIndirectBack = vIndirectFront;\n#endif');
    };
    for (const lod of ['near', 'far']) {
      const { position, color } = part(`oak_${lod}_leaf`).geometry.attributes;
      let low = Infinity, high = -Infinity;
      for (let i = 0; i < position.count; i++) {
        low = Math.min(low, position.getY(i));
        high = Math.max(high, position.getY(i));
      }
      // getX and setXYZ work in the file's own whole numbers, so a plain factor is right for them too
      for (let i = 0; i < color.count; i++) {
        const k = CROWN_DARK + (1 - CROWN_DARK) * (position.getY(i) - low) / (high - low);
        color.setXYZ(i, color.getX(i) * k, color.getY(i) * k, color.getZ(i) * k);
      }
    }
    const shapes = (lod) => [part(`oak_${lod}_bark`).geometry, part(`oak_${lod}_leaf`).geometry];
    return { bark, leaf, near: shapes('near'), far: shapes('far') };
  }

  /** The square's own oaks; returns their solid shapes, each with its crown for the camera. */
  function squareOaks(group, list) {
    return list.map(([x, z, size, turn]) => {
      const lod = new THREE.LOD();
      [oak.near, oak.far].forEach(([barkShape, leafShape], i) => {
        const level = new THREE.Group();
        level.add(new THREE.Mesh(barkShape, oak.bark), new THREE.Mesh(leafShape, oak.leaf));
        lod.addLevel(level, i * OAK_FAR_M);
      });
      const h = heightAt(x, z);
      lod.position.set(x, h - 0.05, z);
      lod.scale.setScalar(size);
      lod.rotation.y = turn;
      group.add(lod);
      const tall = OAK_TALL * size;
      return [x, z, OAK_TRUNK_R * size, h + tall, false, canopyOf('oak', h, tall)];
    });
  }

  /**
   * Draws one chunk's oaks (today's places) as the light oak: one bark and one leaf mesh, added to `scene` and `meshes`.
   * Their shapes are shared, so nothing is left to dispose; like today's trees they are hidden with their chunk.
   */
  function chunkOaks(scene, list, meshes) {
    const at = new THREE.Object3D();
    [oak.bark, oak.leaf].forEach((mat, part) => {
      const m = new THREE.InstancedMesh(oak.far[part], mat, list.length);
      list.forEach((p, i) => {
        at.position.set(p.x, p.y, p.z);
        at.rotation.y = hash2(p.x, p.z) * 6.28;
        at.scale.setScalar(p.s * CHUNK_OAK_SCALE);
        at.updateMatrix();
        m.setMatrixAt(i, at.matrix);
      });
      m.frustumCulled = false;
      scene.add(m);
      meshes.push(m);
    });
  }

  /** Once the bush model is in: each part gets a sphere that holds its bushes, so three.js can cull it. */
  function settleBushes(first) {
    if (!first.userData.glbSwapped) return;
    const at = new THREE.Matrix4(), one = new THREE.Sphere(), box = new THREE.Box3(), part = new THREE.Box3();
    for (const sub of [first, ...(first.userData.swappedParts || [])]) {
      const base = sub.geometry;
      const g = new THREE.BufferGeometry(); // its own: today's bushes share the model's shape
      for (const k in base.attributes) g.setAttribute(k, base.attributes[k]);
      g.setIndex(base.index);
      if (!base.boundingSphere) base.computeBoundingSphere();
      box.makeEmpty();
      for (let i = 0; i < sub.count; i++) {
        sub.getMatrixAt(i, at);
        box.union(one.copy(base.boundingSphere).applyMatrix4(at).getBoundingBox(part));
      }
      g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      sub.geometry = g;
      sub.frustumCulled = true;
    }
  }

  /** Today's berry bush, model and material, one mesh a list of [x, z, size, turn]. */
  function bushes(group, lists) {
    const none = new THREE.BufferGeometry();
    none.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(9), 3));
    const hidden = new THREE.MeshBasicMaterial({ visible: false }); // nothing shows until the model is in
    const tint = new THREE.Color(...BUSH_TINT);
    const at = new THREE.Object3D();
    for (const list of lists) {
      const m = new THREE.InstancedMesh(none, hidden, list.length);
      list.forEach(([x, z, size, turn], i) => {
        at.position.set(x, heightAt(x, z) - 0.04, z);
        at.rotation.y = turn;
        at.scale.setScalar(size);
        at.updateMatrix();
        m.setMatrixAt(i, at.matrix);
        m.setColorAt(i, tint);
      });
      group.add(m);
      Env.registerInstancedSwap('bush_berry', m, { parent: group, THREE });
      // Env tells ready-listeners just before it swaps the waiting meshes, so settle one tick later.
      if (m.userData.glbSwapped) settleBushes(m);
      else Env.onPropReady('bush_berry', () => Promise.resolve().then(() => settleBushes(m)));
    }
  }

  /**
   * Makes all the corner's plants and adds them to `scene` in one go; returns the oaks' solid shapes.
   * pictures: the ground's { colour, shadows, sky } images, which cover `square` exactly; circles: [x, z, r] that stay bare;
   * plants: the ground file's places; shown: the uniform that picks the shadow set; file: the plants model's scene.
   * Throws, with nothing added, if the pictures can't be read.
   */
  function build({ scene, square, pictures, circles, plants, shown, file }) {
    const ground = groundReader(pictures, square);
    const inStone = (x, z) => circles.some((c) => Math.hypot(x - c[0], z - c[1]) <= c[2]);
    const group = new THREE.Group();
    const mat = tuftMaterial(shown);
    squares = [];
    grass(group, ground, square, inStone, plants.patches, mat);
    listedFlowers(group, ground, square, inStone, plants, mat);
    oak = oakKit(file);
    const solids = squareOaks(group, plants.oaks);
    bushes(group, plants.bushes);
    scene.add(group);
    return solids;
  }

  /** Call before each picture: squares out of reach aren't drawn, and far ones draw fewer plants. */
  function update(camera) {
    const p = camera.position;
    for (let i = 0; i < squares.length; i++) {
      const sq = squares[i];
      const d = Math.hypot(Math.max(sq.x0 - p.x, 0, p.x - sq.x1), Math.max(sq.z0 - p.z, 0, p.z - sq.z1));
      sq.m.visible = d < END;
      if (!sq.m.visible) continue;
      const t = Math.min(1, Math.max(0, (d - NEAR) / (MID - NEAR)));
      const keep = 1.12 * (1 + (FAR_KEEP - 1) * t * t * (3 - 2 * t)); // the shader shrinks every higher rank to nothing
      let lo = 0, hi = sq.ranks.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (sq.ranks[mid] < keep) lo = mid + 1;
        else hi = mid;
      }
      sq.m.count = lo;
    }
  }

  return { build, update, chunkOaks };
})();
