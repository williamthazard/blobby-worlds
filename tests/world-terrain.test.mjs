// Story 020 tests: GDD world-terrain.md, Core Rules 1-3 and Acceptance Criteria 1, 2, 3 and 23.
// Loaders: MATH = world.js alone (pure math, no chunks); REGIONS = regions.js + world.js (archipelago-v1's
// real land); FULL = world-math.test.mjs's loadFullWorldWithMocks on a mock THREE (chunks, scatter).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';

const WORLD_URL = new URL('../world.js', import.meta.url);
const REGIONS_URL = new URL('../regions.js', import.meta.url);
const NEW_API = 'activatePlace, deactivatePlace, registerGenerator, chunks, chunkKey, trailWeightAt';

function loadMath(withRegions) {
  let code = fs.readFileSync(WORLD_URL, 'utf8');
  if (withRegions) code = fs.readFileSync(REGIONS_URL, 'utf8') + '\n' + code;
  const sandbox = { Math, Map, Set, Array, Float32Array, Uint16Array, console, __WORLD_MATH_ONLY__: true };
  vm.runInNewContext(
    code + '\nthis.__W = { heightAt, climateAt, surfaceAt, terrainNormalAt, getNearbyColliders, setTotemCollider, validatePlaceTerrain, groundIn, setColliderGroup,' + NEW_API + ' };',
    sandbox
  );
  return sandbox.__W;
}

// FULL: reuse the mock-THREE loader from world-math.test.mjs by slicing its source (that file runs its
// tests on import and exports nothing), and widen its export line with the new API. Every text it relies
// on is asserted, so a reorganised world-math.test.mjs fails here by name instead of loading garbage.
function loadFull(files = fs) {
  const src = fs.readFileSync(new URL('./world-math.test.mjs', import.meta.url), 'utf8');
  const from = src.indexOf('function makeMockThree');
  const to = src.indexOf("test('heightAt is deterministic");
  assert.ok(from >= 0 && to > from, 'world-math.test.mjs no longer has makeMockThree before its first heightAt test');
  const rewire = (s, a, b) => {
    assert.ok(s.includes(a), 'world-math.test.mjs no longer has: ' + a);
    return s.replace(a, b);
  };
  let body = rewire(src.slice(from, to), "new URL('../world.js', import.meta.url)", 'new URL(' + JSON.stringify(WORLD_URL.href) + ')');
  body = rewire(body, 'waterSpot, chunks };', 'waterSpot, chunks, buildWarmProps, groundIn, validatePlaceTerrain, ' + NEW_API + ' };');
  return new Function('fs', 'vm', 'URL', body + '\nreturn loadFullWorldWithMocks();')(files, vm, URL).W;
}

// Fixed pseudo-random points from an integer hash (no Math.random). Spread is +-span.
function points(n, span, seed) {
  const out = [];
  let s = seed >>> 0;
  const next = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return (s / 4294967296 - 0.5) * 2 * span;
  };
  for (let i = 0; i < n; i++) out.push([next(), next()]);
  return out;
}

// A controllable test generator: height is linear in position, climate follows x.
const GEN_A = {
  params: {},
  heightAt: (x, z) => x * 2 + z * 3 + 1,
  climateAt: (x, z, out) => {
    if (!out) out = { desert: 0, snow: 0, forest: 0, meadow: 0 };
    out.desert = 0.25;
    out.snow = 0.25;
    out.forest = 0.25;
    out.meadow = 0.25;
    return out;
  },
};
const GEN_B = { params: {}, heightAt: (x, z) => -x - z - 7, climateAt: GEN_A.climateAt };

function surfaceSnapshot(W, pts) {
  return pts.map(([x, z]) => W.surfaceAt(x, z));
}

// ---------- AC 1 (MATH) ----------

test('AC1 (math): active place A answers with its anchor applied; activating B switches to B', () => {
  const W = loadMath(false);
  W.registerGenerator('test-a', GEN_A);
  W.registerGenerator('test-b', GEN_B);
  W.activatePlace({ generator: 'test-a', anchor: { x: 10, z: -4 } });
  assert.equal(W.heightAt(1, 2), GEN_A.heightAt(11, -2));
  W.activatePlace({ generator: 'test-b', anchor: { x: 2, z: 5 } });
  assert.equal(W.heightAt(1, 2), GEN_B.heightAt(3, 7));
  W.activatePlace({ generator: 'test-a' });
  assert.equal(W.heightAt(1, 2), GEN_A.heightAt(1, 2), 'a missing anchor is (0, 0)');
});

test('AC1 (math): climateAt also reads the active generator at the anchored point', () => {
  const W = loadMath(false);
  let seen = null;
  W.registerGenerator('probe', {
    params: {},
    heightAt: () => 0,
    climateAt: (x, z, out) => { seen = [x, z]; return out; },
  });
  W.activatePlace({ generator: 'probe', anchor: { x: 3, z: 4 } });
  const out = { desert: 1, snow: 0, forest: 0, meadow: 0 };
  assert.equal(W.climateAt(1, 1, out), out, 'climateAt returns the out object');
  assert.deepEqual(seen, [4, 5]);
});

test('AC1 (math): heightAt, surfaceAt and getNearbyColliders take no place argument', () => {
  const W = loadMath(false);
  assert.equal(W.heightAt.length, 2);
  assert.equal(W.surfaceAt.length, 2);
  assert.equal(W.getNearbyColliders.length, 4);
});

test('AC1 (math): deactivatePlace restores the default; an unknown generator throws and changes nothing', () => {
  const W = loadMath(false);
  const before = W.heightAt(5, 6);
  W.registerGenerator('test-a', GEN_A);
  W.activatePlace({ generator: 'test-a', anchor: { x: 1, z: 1 } });
  assert.throws(() => W.activatePlace({ generator: 'nope' }));
  assert.equal(W.heightAt(0, 0), GEN_A.heightAt(1, 1), 'failed activation leaves the active place alone');
  W.deactivatePlace();
  W.deactivatePlace();
  assert.equal(W.heightAt(5, 6), before);
});

test("AC1 (math): a place's params reach its generator; a place without params gets an empty object", () => {
  const W = loadMath(false);
  W.registerGenerator('lift', {
    params: {},
    heightAt: (x, z, p) => p.lift,
    climateAt: (x, z, out, p) => { out.desert = p.lift; return out; },
  });
  W.activatePlace({ generator: 'lift', params: { lift: 7 } });
  assert.equal(W.heightAt(0, 0), 7);
  assert.equal(W.climateAt(0, 0, {}).desert, 7);
  W.activatePlace({ generator: 'lift', params: { lift: 9 } });
  assert.equal(W.heightAt(0, 0), 9, 'the new place replaces the old params');
  W.activatePlace({ generator: 'lift' });
  assert.equal(W.heightAt(0, 0), undefined, 'no params: the generator gets {}');
});

test('AC1 (math): activatePlace rejects ids that are not own registry entries and leaves the place as it was', () => {
  const W = loadMath(false);
  W.registerGenerator('test-a', GEN_A);
  W.activatePlace({ generator: 'test-a', anchor: { x: 1, z: 2 } });
  const bads = [null, {}, { generator: 'constructor' }, { generator: 'toString' }, { generator: '__proto__' },
    { generator: ['test-a'] }, { generator: 'nope' }];
  for (const bad of bads) {
    assert.throws(() => W.activatePlace(bad), /unknown generator/, JSON.stringify(bad));
    assert.equal(W.heightAt(0, 0), GEN_A.heightAt(1, 2), 'still test-a at (1, 2) after ' + JSON.stringify(bad));
  }
});

test('AC1 (math): registerGenerator replaces an entry; a place already active keeps the entry it started with', () => {
  const W = loadMath(false);
  W.registerGenerator('t', GEN_A);
  W.registerGenerator('t', GEN_B);
  W.activatePlace({ generator: 't' });
  assert.equal(W.heightAt(1, 2), GEN_B.heightAt(1, 2));
  W.registerGenerator('t', GEN_A);
  assert.equal(W.heightAt(1, 2), GEN_B.heightAt(1, 2), 'the active place is unchanged');
  W.activatePlace({ generator: 't' });
  assert.equal(W.heightAt(1, 2), GEN_A.heightAt(1, 2), 'activating again picks up the new entry');
});

const meadow = (out) => {
  if (!out) out = { desert: 0, snow: 0, forest: 0, meadow: 0 };
  out.desert = 0; out.snow = 0; out.forest = 0; out.meadow = 1;
  return out;
};
// Flat at 5, steep (slope 3) along x where generator x >= 1000 and along z where generator z >= 1000.
const GEN_SLOPE = {
  params: {},
  heightAt: (x, z) => 5 + (x >= 1000 ? (x - 1000) * 3 : 0) + (z >= 1000 ? (z - 1000) * 3 : 0),
  climateAt: (x, z, out) => meadow(out),
};
// Flat at 5; snowy where generator x >= 1000.
const GEN_COLD = {
  params: {},
  heightAt: () => 5,
  climateAt: (x, z, out) => { out = meadow(out); if (x >= 1000) { out.snow = 1; out.meadow = 0; } return out; },
};

test('AC1 (math): surfaceAt and terrainNormalAt read the active place through its anchor, on both axes', () => {
  const W = loadMath(false);
  W.registerGenerator('slope', GEN_SLOPE);
  W.registerGenerator('cold', GEN_COLD);
  W.activatePlace({ generator: 'slope' });
  assert.equal(W.surfaceAt(0, 0), 'grass', 'flat ground at the origin with no anchor');
  for (const anchor of [{ x: 1500, z: 0 }, { x: 0, z: 1500 }]) {
    W.activatePlace({ generator: 'slope', anchor });
    const n = W.terrainNormalAt(0, 0);
    assert.ok(Math.abs(n.y - 1 / Math.sqrt(10)) < 1e-9, 'slope 3 at the anchored point ' + JSON.stringify(anchor) + ': ' + JSON.stringify(n));
    assert.equal(W.surfaceAt(0, 0), 'stone', 'steep at ' + JSON.stringify(anchor));
  }
  W.activatePlace({ generator: 'cold', anchor: { x: 1500, z: 0 } });
  assert.equal(W.surfaceAt(0, 0), 'snow', 'climate is read at the anchored point');
  W.activatePlace({ generator: 'cold' });
  assert.equal(W.surfaceAt(0, 0), 'grass');
});

// ---------- AC 2 ----------

test('AC2 (math): the same 100 points in a different order give identical heightAt, climateAt, surfaceAt', () => {
  const W = loadMath(true);
  W.registerGenerator('test-a', GEN_A);
  const pts = points(100, 400, 7);
  for (const place of [{ generator: 'archipelago-v1', anchor: { x: 123.5, z: -77.25 } }, { generator: 'test-a' }]) {
    W.activatePlace(place);
    const first = pts.map(([x, z]) => [W.heightAt(x, z), W.climateAt(x, z, {}), W.surfaceAt(x, z)]);
    const second = new Array(pts.length);
    for (let i = pts.length - 1; i >= 0; i--) {
      const [x, z] = pts[i];
      second[i] = [W.heightAt(x, z), W.climateAt(x, z, {}), W.surfaceAt(x, z)];
    }
    assert.deepEqual(second, first);
  }
});

test('AC2 (full): neighbouring chunks agree exactly on the heights along their shared edge', () => {
  const W = loadFull();
  W.registerGenerator('test-a', GEN_A);
  W.activatePlace({ generator: 'test-a', anchor: { x: 5, z: 9 } });
  for (let i = 0; i < 80; i++) W.updateChunks(16, 16);
  const west = W.chunks.get(W.chunkKey(0, 0));
  const east = W.chunks.get(W.chunkKey(1, 0));
  const south = W.chunks.get(W.chunkKey(0, 1));
  assert.ok(west && east && south, 'three chunks are built');
  const col = 37; // 36 segments, 37 x 37 vertices
  const y = (c, ix, iz) => c.meshes[0].geometry.attributes.position.getY(iz * col + ix);
  for (let i = 0; i < col; i++) {
    assert.equal(y(west, 36, i) - y(east, 0, i), 0, 'x edge vertex ' + i);
    assert.equal(y(west, i, 36) - y(south, i, 0), 0, 'z edge vertex ' + i);
  }
  assert.equal(y(west, 36, 0), Math.fround(W.heightAt(16, -16)), 'edge vertex is the active place height');
});

test('AC2 (full): the same chunk scattered twice gives identical prop lists', () => {
  const W = loadFull();
  // Flat forest land, so scatter has something to place (archipelago-v1 around the origin is open sea).
  W.registerGenerator('test-forest', {
    params: {},
    heightAt: () => 3,
    climateAt: (x, z, out) => { out.desert = 0; out.snow = 0; out.forest = 1; out.meadow = 0; return out; },
  });
  W.activatePlace({ generator: 'test-forest', anchor: { x: 11, z: 5 } });
  const key = W.chunkKey(2, 3);
  const scatter = () => {
    W.chunks.delete(key);
    for (let i = 0; i < 80; i++) W.updateChunks(64, 96);
    return JSON.parse(JSON.stringify(W.chunks.get(key).colliders));
  };
  const a = scatter();
  const b = scatter();
  assert.ok(a.length > 0, 'the chunk has scatter colliders, so the comparison means something');
  assert.deepEqual(b, a);
});

// A varied test generator: heights and climate change everywhere, so every reader of them matters.
const GEN_WAVY = {
  params: {},
  heightAt: (x, z) => 4 + 3 * Math.sin(x * 0.11) + 2 * Math.cos(z * 0.07),
  climateAt: (x, z, out) => {
    if (!out) out = { desert: 0, snow: 0, forest: 0, meadow: 0 };
    const d = Math.max(0, Math.sin(x * 0.05));
    const f = (1 - d) * (0.5 + 0.5 * Math.cos(z * 0.06));
    out.desert = d; out.snow = 0; out.forest = f; out.meadow = 1 - d - f;
    return out;
  },
};
const WAVY_ANCHOR = { x: 7777.25, z: -3333.5 };
// The same field, already shifted by WAVY_ANCHOR, for use at anchor (0, 0).
const GEN_WAVY_SHIFTED = {
  params: {},
  heightAt: (x, z) => GEN_WAVY.heightAt(x + WAVY_ANCHOR.x, z + WAVY_ANCHOR.z),
  climateAt: (x, z, out) => GEN_WAVY.climateAt(x + WAVY_ANCHOR.x, z + WAVY_ANCHOR.z, out),
};

// Every typed array a built chunk holds, labelled, plus its colliders.
function chunkArrays(W, key) {
  const c = W.chunks.get(key);
  assert.ok(c, 'chunk ' + key + ' is built');
  const out = [['colliders', JSON.stringify(c.colliders)]];
  c.meshes.forEach((m, i) => {
    for (const [name, attr] of Object.entries(m.geometry.attributes)) out.push(['mesh ' + i + ' ' + name, attr.array]);
    if (m.instanceMatrix) out.push(['mesh ' + i + ' instanceMatrix', m.instanceMatrix.array]);
    if (m.instanceColor) out.push(['mesh ' + i + ' instanceColor', m.instanceColor.array]);
  });
  return out;
}

test('AC1 (full): a generator at an anchor builds exactly what the pre-shifted generator builds at (0, 0)', () => {
  // Every reader of height and climate in the chunk builder (ground heights, normals and colours, grass and
  // flower placement and their climate gates, scatter, colliders), the totem and landSpot must see the anchor.
  const build = (gen, anchor) => {
    const W = loadFull();
    W.registerGenerator('wavy', gen);
    W.activatePlace({ generator: 'wavy', anchor });
    for (let i = 0; i < 80; i++) W.updateChunks(16, 16);
    W.setTotemCollider(3, 4);
    return W;
  };
  const A = build(GEN_WAVY, WAVY_ANCHOR);
  const B = build(GEN_WAVY_SHIFTED, undefined);
  let instanced = 0;
  for (const [cx, cz] of [[0, 0], [1, 0], [0, 1], [-1, -1]]) {
    const a = chunkArrays(A, A.chunkKey(cx, cz));
    const b = chunkArrays(B, B.chunkKey(cx, cz));
    assert.deepEqual(a.map(([label]) => label), b.map(([label]) => label), 'chunk ' + cx + ',' + cz + ' has the same parts');
    for (let i = 0; i < a.length; i++) {
      const [label, x] = a[i];
      const y = b[i][1];
      if (label.endsWith('instanceMatrix')) instanced++;
      if (typeof x === 'string') { assert.equal(x, y, cx + ',' + cz + ' ' + label); continue; }
      assert.equal(x.length, y.length, cx + ',' + cz + ' ' + label + ' length');
      for (let j = 0; j < x.length; j++) {
        if (!Object.is(x[j], y[j])) assert.fail(cx + ',' + cz + ' ' + label + '[' + j + ']: ' + x[j] + ' vs ' + y[j]);
      }
    }
  }
  assert.ok(instanced > 8, 'grass, flowers and scatter were built, so the comparison means something');
  const near = (W) => JSON.stringify(W.getNearbyColliders(3, 4, 2, []));
  assert.equal(near(A), near(B), 'the totem stands on the anchored ground');
  // spotAround picks its points with Math.random, so check the height it reports at whatever point it picked.
  const spot = A.landSpot(0, 0, 5, 40, -Infinity);
  assert.ok(Object.is(spot.h, GEN_WAVY.heightAt(spot.x + WAVY_ANCHOR.x, spot.z + WAVY_ANCHOR.z)), 'landSpot reports the anchored height');
});

// ---------- AC 3 (REGIONS: real archipelago-v1 land) ----------

test('AC3 (regions): archipelago-v1 heightAt is finite at 1,000 points within 100,000 of the anchor', () => {
  const W = loadMath(true);
  const anchor = { x: 40000, z: -25000 };
  W.activatePlace({ generator: 'archipelago-v1', anchor });
  for (const [x, z] of points(1000, 100000 / Math.SQRT2, 99)) {
    assert.ok(Number.isFinite(W.heightAt(x, z)), 'heightAt(' + x + ', ' + z + ')');
  }
});

// ---------- AC 23 ----------

test('AC23 (math): archipelago-v1 at anchor (0, 0) equals the default with no place active', () => {
  const W = loadMath(true);
  const pts = points(100, 600, 21);
  const heights = pts.map(([x, z]) => W.heightAt(x, z));
  const climates = pts.map(([x, z]) => W.climateAt(x, z, {}));
  const surfaces = surfaceSnapshot(W, pts);
  W.activatePlace({ generator: 'archipelago-v1' });
  assert.deepEqual(pts.map(([x, z]) => W.heightAt(x, z)), heights);
  assert.deepEqual(pts.map(([x, z]) => W.climateAt(x, z, {})), climates);
  assert.deepEqual(surfaceSnapshot(W, pts), surfaces);
});

// Today's map, captured from world.js as it was before this story (game commit af1cfac), with and without
// regions.js. Each row: [x, z, height, desert, snow, forest, meadow, surface]. (0, 0) is the Sanctuary dais
// and (68, -10) Sunlit Ruins.
const TODAY = {"plain":[[0,0,-12.6,1,0,0,0,"water"],[68,-10,-10.794419226608976,0.9752033233305726,0,0,0.02479667666942742,"water"],[3.5,-2.25,-12.592999630209182,1,0,0,0,"water"],[123.4,-56.7,-6.6984401995298715,0,0,0,1,"water"],[-300,410,10.030372782001603,0,0.38730433784687474,0,0.6126956621531252,"stone"],[2000,-1500,3.0701765379668835,1,0,0,0,"sand"],[-1234.5,-987.25,-2.7355084948259862,0,0,1,0,"water"],[5000,5000,29.706755554335057,0,1,0,0,"snow"],[99999.5,-12345.25,19.241410088463628,0,0.9102917851221107,0.08970821487788927,0,"stone"],[-40000,25000,-1.1654816263559038,1,0,0,0,"water"]],"regions":[[0,0,6.199825917953463,0.004925694955930537,0.0002605069841883037,0.0002667962868795382,0.9945470017730016,"grass"],[68,-10,5.201044087836547,0,0,0.017813872384429164,0.9821861276155708,"grass"],[3.5,-2.25,6.199634411620246,0.0034064274581899756,0.00025169191052135424,0.0004982807494800708,0.9958435998818086,"grass"],[123.4,-56.7,1.1663659399544426,0,0,0.03683211401114148,0.9631678859888585,"sand"],[-300,410,10.030372782001603,0,0.38730433784687474,0,0.6126956621531252,"stone"],[2000,-1500,3.0701765379668835,1,0,0,0,"sand"],[-1234.5,-987.25,-2.7355084948259862,0,0,1,0,"water"],[5000,5000,29.706755554335057,0,1,0,0,"snow"],[99999.5,-12345.25,19.241410088463628,0,0.9102917851221107,0.08970821487788927,0,"stone"],[-40000,25000,-1.1654816263559038,1,0,0,0,"water"]]};

test("AC23 (math): archipelago-v1 is still today's map, exactly, by default and when active, with and without Regions", () => {
  for (const [key, withRegions] of [['plain', false], ['regions', true]]) {
    const W = loadMath(withRegions);
    for (const active of [false, true]) {
      if (active) W.activatePlace({ generator: 'archipelago-v1', anchor: { x: 0, z: 0 } });
      for (const [x, z, h, desert, snow, forest, meadow, surface] of TODAY[key]) {
        const at = key + ' (' + x + ', ' + z + ') ' + (active ? 'active' : 'default');
        assert.ok(Object.is(W.heightAt(x, z), h), at + ': height ' + W.heightAt(x, z) + ', was ' + h);
        const c = W.climateAt(x, z);
        assert.deepEqual([c.desert, c.snow, c.forest, c.meadow], [desert, snow, forest, meadow], at + ': climate');
        assert.equal(W.surfaceAt(x, z), surface, at + ': surface');
      }
    }
  }
});

test('AC23 (regression): physics, world-math and regions suites pass unchanged', () => {
  const dir = new URL('.', import.meta.url).pathname;
  // A child `node --test` that inherits this run's NODE_TEST_CONTEXT reports nothing and exits 0 whatever its
  // tests do, so the child gets an environment without it, a fixed reporter, and a time limit.
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const files = ['physics', 'world-math', 'regions'].map((n) => dir + n + '.test.mjs');
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...files], { encoding: 'utf8', env, timeout: 120000 });
  const count = (name) => Number((r.stdout.match(new RegExp('^# ' + name + ' (\\d+)$', 'm')) || [])[1]);
  assert.equal(r.error, undefined, 'the child finished in time');
  assert.equal(count('fail'), 0, r.stdout.slice(-1500));
  assert.ok(count('pass') > 0, 'the child ran tests: ' + r.stdout.slice(-500));
  assert.equal(r.status, 0);
});

// ---------- Story 026: validatePlaceTerrain (AC 10) ----------

// TGEN: height = params.base + params.slope * x. Climate is GEN_A's (snow 0.25), so: water under 0.15, sand under
// 1.55, grass up to 6.5, stone from 6.5 to 13.5, snow above 13.5. Slope is capped at 0.5, so it is never steep.
const TGEN = {
  params: { base: [-5, 20], slope: [0, 0.5] },
  heightAt: (x, z, p) => p.base + p.slope * x,
  climateAt: GEN_A.climateAt,
};

function loadV() {
  const W = loadMath(false);
  W.registerGenerator('tgen', TGEN);
  return W;
}

// A passing place record; `terr` overrides terrain fields, `over` overrides record fields.
function rec(terr = {}, over = {}) {
  return {
    id: 'p', kind: 'world', built: true,
    terrain: { generator: 'tgen', params: { base: 3, slope: 0 }, spawn: { x: 0, z: 0 }, ...terr },
    ...over,
  };
}

const landmark = (colliders, extra = {}) => ({ id: 'ridge', x: 0, z: 0, clear: 1, colliders, ...extra });
const goodCollider = { dx: 1, dz: 1, r: 2, top: 3 };
const withCollider = (c) => rec({ landmarks: [landmark([{ ...goodCollider, ...c }])] });
const trailOf = (points) => Array.from({ length: points }, (_, i) => [i, 0]);

// One error, exactly: field, id and the text the design says it names.
function expectOne(W, record, field, names, label) {
  const errs = W.validatePlaceTerrain(record);
  assert.equal(errs.length, 1, label + ': ' + JSON.stringify([...errs]));
  assert.equal(errs[0].field, field, label + ': field');
  assert.equal(errs[0].id, 'p', label + ': id');
  assert.ok(errs[0].message.includes(field), label + ': message names the field: ' + errs[0].message);
  assert.ok(errs[0].message.includes(names), label + ': message names ' + names + ': ' + errs[0].message);
}

test('AC10 (place level): each broken place is turned away once, naming its field', () => {
  const W = loadV();
  const rows = [
    ['unknown generator', rec({ generator: 'nope' }), 'terrain.generator', 'nope'],
    ['param out of range', rec({ params: { base: 21, slope: 0 } }), 'terrain.params.base', 'from -5 to 20, found 21'],
    ['missing param', rec({ params: { base: 3 } }), 'terrain.params.slope', 'found undefined'],
    ['extra param', rec({ params: { base: 3, slope: 0, wind: 1 } }), 'terrain.params.wind', 'wind'],
    ['NaN anchor', rec({ anchor: { x: NaN, z: 0 } }), 'terrain.anchor', 'NaN'],
    ['non-dry spawn', rec({ params: { base: 0.5, slope: 0 } }), 'terrain.spawn', 'not dry'],
    ['duplicate landmark id', rec({ landmarks: [{ id: 'a', x: 0, z: 0, clear: 1 }, { id: 'a', x: 1, z: 1, clear: 1 }] }), 'a id', 'a'],
    ['landmark clear 0', rec({ landmarks: [{ id: 'a', x: 0, z: 0, clear: 0 }] }), 'a clear', '0'],
    ['introAt not a landmark', rec({ landmarks: [{ id: 'a', x: 0, z: 0, clear: 1 }] }, { mechanic: { introAt: 'zzz' } }), 'mechanic.introAt', 'zzz'],
    ...[0, -1, NaN, Infinity].map((v) => ['landmark grassClear ' + v, rec({ landmarks: [{ id: 'a', x: 0, z: 0, clear: 1, grassClear: v }] }), 'a grassClear', String(v)]),
    ['1-point trail', rec({ trails: [[[0, 0]]] }), 'terrain.trails[0]', '2 points'],
    ['65 trail segments', rec({ trails: [trailOf(66)] }), 'terrain.trails', '65'],
    ['terrain not an object', rec({}, { terrain: 5 }), 'terrain', '5'],
    ['params not an object', rec({ params: 5 }), 'terrain.params', '5'],
    ['spawn missing', rec({ spawn: undefined }), 'terrain.spawn', 'finite'],
    ['landmark without id', rec({ landmarks: [{ x: 0, z: 0, clear: 1 }] }), 'terrain.landmarks[0]', 'id'],
    ['landmark x not finite', rec({ landmarks: [{ id: 'a', x: Infinity, z: 0, clear: 1 }] }), 'a x', 'Infinity'],
    ['landmarks not a list', rec({ landmarks: {} }), 'terrain.landmarks', 'list'],
    ['colliders not a list', rec({ landmarks: [landmark({})] }), 'ridge colliders', 'list'],
    ['collider not an object', rec({ landmarks: [landmark([5])] }), 'ridge colliders[0]', 'object'],
    ['trails not a list', rec({ trails: 5 }), 'terrain.trails', 'list'],
    ['trail point not a pair of numbers', rec({ trails: [[[0, 0], [1, 'x']]] }), 'terrain.trails[0]', 'finite'],
    ['trail point of three', rec({ trails: [[[0, 0], [1, 1, 1]]] }), 'terrain.trails[0]', 'pair'],
    ['trail is text', rec({ trails: ['ab'] }), 'terrain.trails[0]', '2 points'],
    ['trail is null', rec({ trails: [null] }), 'terrain.trails[0]', '2 points'],
    ['65 trails of one segment', rec({ trails: Array.from({ length: 65 }, () => trailOf(2)) }), 'terrain.trails', '65'],
    ['generator named like a built-in', rec({ generator: 'toString' }), 'terrain.generator', 'toString'],
    ['generator in a list', rec({ generator: ['tgen'] }), 'terrain.generator', 'tgen'],
    ['extra param named like a built-in', rec({ params: { base: 3, slope: 0, constructor: 1 } }), 'terrain.params.constructor', 'constructor'],
    ['terrain null', rec({}, { terrain: null }), 'terrain', 'null'],
    ['terrain a list', rec({}, { terrain: [] }), 'terrain', 'object'],
    ['params null', rec({ params: null }), 'terrain.params', 'null'],
    ['params a list', rec({ params: [] }), 'terrain.params', 'object'],
    ['anchor null', rec({ anchor: null }), 'terrain.anchor', 'null'],
    ['spawn null', rec({ spawn: null }), 'terrain.spawn', 'finite'],
    ['landmark null', rec({ landmarks: [null] }), 'terrain.landmarks[0]', 'id'],
    ['landmark a number', rec({ landmarks: [5] }), 'terrain.landmarks[0]', 'id'],
    ['landmark with an empty id', rec({ landmarks: [{ id: '', x: 0, z: 0, clear: 1 }] }), 'terrain.landmarks[0]', 'id'],
    ['one id on three landmarks, reported once', rec({ landmarks: [landmark(), landmark(), landmark()] }), 'ridge id', 'more than one'],
    ['introAt a number', rec({ landmarks: [{ id: '5', x: 0, z: 0, clear: 1 }] }, { mechanic: { introAt: 5 } }), 'mechanic.introAt', '5'],
    ['introAt null', rec({}, { mechanic: { introAt: null } }), 'mechanic.introAt', 'null'],
  ];
  for (const [label, record, field, names] of rows) expectOne(W, record, field, names, label);
  // Params are read from the record itself, never from its prototype.
  const inherited = rec({ params: Object.create({ base: 3, slope: 0 }) });
  assert.deepEqual([...W.validatePlaceTerrain(inherited)].map((e) => e.field), ['terrain.params.base', 'terrain.params.slope']);
});

test('AC10 (both levels): text, null or true is never taken for a number, in any numeric field', () => {
  const W = loadV();
  const fields = {
    'terrain.params.base': (v) => rec({ params: { base: v, slope: 0 } }),
    'terrain.params.slope': (v) => rec({ params: { base: 3, slope: v } }),
    'terrain.anchor': (v, k) => rec({ anchor: { x: 0, z: 0, [k]: v } }),
    'terrain.spawn': (v, k) => rec({ spawn: { x: 0, z: 0, [k]: v } }),
    'ridge x': (v) => rec({ landmarks: [landmark([], { x: v })] }),
    'ridge z': (v) => rec({ landmarks: [landmark([], { z: v })] }),
    'ridge clear': (v) => rec({ landmarks: [landmark([], { clear: v })] }),
    'ridge grassClear': (v) => rec({ landmarks: [landmark([], { grassClear: v })] }),
    'ridge colliders[0].r': (v) => withCollider({ r: v }),
    'ridge colliders[0].dx': (v) => withCollider({ dx: v }),
    'ridge colliders[0].dz': (v) => withCollider({ dz: v }),
    'ridge colliders[0].top': (v) => withCollider({ top: v }),
    'ridge colliders[0].topY': (v) => withCollider({ top: undefined, topY: v }),
    'terrain.trails[0]': (v, k) => rec({ trails: [[k === 'x' ? [v, 0] : [0, v], [1, 1]]] }),
  };
  for (const [field, make] of Object.entries(fields)) {
    for (const v of ['5', null, true]) for (const k of ['x', 'z']) expectOne(W, make(v, k), field, field, `${field} ${k} = ${JSON.stringify(v)}`);
  }
});

test('AC10 (collider level): each collider fault names the landmark id and the field', () => {
  const W = loadV();
  const rows = [
    ['r -1', { r: -1 }, 'ridge colliders[0].r', '-1'],
    ['r 0', { r: 0 }, 'ridge colliders[0].r', '0'],
    ['r Infinity', { r: Infinity }, 'ridge colliders[0].r', 'Infinity'],
    ['dx NaN', { dx: NaN }, 'ridge colliders[0].dx', 'NaN'],
    ['dz Infinity', { dz: Infinity }, 'ridge colliders[0].dz', 'Infinity'],
    ['dz -Infinity', { dz: -Infinity }, 'ridge colliders[0].dz', '-Infinity'],
    ['top NaN', { top: NaN }, 'ridge colliders[0].top', 'NaN'],
    ['topY Infinity', { top: undefined, topY: Infinity }, 'ridge colliders[0].topY', 'Infinity'],
    ['topY -Infinity', { top: undefined, topY: -Infinity }, 'ridge colliders[0].topY', '-Infinity'],
    ['both top and topY', { topY: 5 }, 'ridge colliders[0].top', 'both'],
    ['neither top nor topY', { top: undefined }, 'ridge colliders[0].top', 'neither'],
    ['bad base', { base: 'ground' }, 'ridge colliders[0].base', 'ground'],
    ['pad without standable', { pad: true }, 'ridge colliders[0].pad', 'standable'],
    ['pad with standable false', { pad: true, standable: false }, 'ridge colliders[0].pad', 'standable'],
    ['pad with standable 1', { pad: true, standable: 1 }, 'ridge colliders[0].pad', 'standable'],
    // physics.js skips the wall for any truthy pad, so these would be neither wall nor floor.
    ['pad 1 without standable', { pad: 1 }, 'ridge colliders[0].pad', 'standable'],
    ['pad "yes" without standable', { pad: 'yes' }, 'ridge colliders[0].pad', 'standable'],
    ['top null still counts as given', { top: null, topY: 5 }, 'ridge colliders[0].top', 'both'],
  ];
  for (const [label, c, field, names] of rows) expectOne(W, withCollider(c), field, names, label);
  // The collider index is in the field.
  const second = rec({ landmarks: [landmark([goodCollider, { ...goodCollider, r: 0 }])] });
  expectOne(W, second, 'ridge colliders[1].r', '0', 'second collider');
});

test('AC10 (passes): valid places and boundary values return []', () => {
  const W = loadV();
  const aboveZero = 1e-9;
  const rows = [
    ['valid place', rec()],
    ['params at min base and slope 0.5 (spawn at x 20)', rec({ params: { base: -5, slope: 0.5 }, spawn: { x: 20, z: 0 } })],
    ['slope at min 0', rec({ params: { base: 3, slope: 0 } })],
    ['params at max', rec({ params: { base: 20, slope: 0.5 }, spawn: { x: -30, z: 0 } })],
    ['exactly 64 segments', rec({ trails: [trailOf(33), trailOf(33)] })],
    ['r just above 0', withCollider({ r: aboveZero })],
    ['clear just above 0', rec({ landmarks: [{ id: 'a', x: 0, z: 0, clear: aboveZero }] })],
    ['grassClear just above 0', rec({ landmarks: [{ id: 'a', x: 0, z: 0, clear: 1, grassClear: aboveZero }] })],
    ['height just above 0.9', rec({ params: { base: 0.9 + aboveZero, slope: 0 } })],
    ['dry sand', rec({ params: { base: 1, slope: 0 } })],
    ['base own', withCollider({ base: 'own' })],
    ['base landmark', withCollider({ base: 'landmark' })],
    ['pad with standable', withCollider({ pad: true, standable: true })],
    ['topY without top', withCollider({ top: undefined, topY: 4 })],
    ['no anchor', rec({ anchor: undefined })],
    ['anchor given', rec({ anchor: { x: 5, z: -5 } })],
    ['no landmarks', rec({ landmarks: undefined })],
    ['no trails', rec({ trails: undefined })],
    ['a trail of 2 points', rec({ trails: [trailOf(2)] })],
    ['ids that differ only in case', rec({ landmarks: [{ id: 'a', x: 0, z: 0, clear: 1 }, { id: 'A', x: 1, z: 1, clear: 1 }] })],
    ['introAt a landmark', rec({ landmarks: [{ id: 'a', x: 0, z: 0, clear: 1 }] }, { mechanic: { introAt: 'a' } })],
    ['mechanic without introAt', rec({}, { mechanic: { verb: 'x' } })],
  ];
  for (const [label, record] of rows) {
    assert.deepEqual([...W.validatePlaceTerrain(record)], [], label);
  }
});

test('AC10 (fails at the edge): 65 segments over two trails, height 0.9, stone and snow', () => {
  const W = loadV();
  expectOne(W, rec({ trails: [trailOf(33), trailOf(34)] }), 'terrain.trails', '65', '65 over two trails');
  expectOne(W, rec({ params: { base: 0.9, slope: 0 } }), 'terrain.spawn', 'not dry', 'height exactly 0.9');
  expectOne(W, rec({ params: { base: 8, slope: 0 } }), 'terrain.spawn', 'stone', 'dry height, stone');
  expectOne(W, rec({ params: { base: 15, slope: 0 } }), 'terrain.spawn', 'snow', 'dry height, snow');
  expectOne(W, rec({ params: { base: -5, slope: 0 } }), 'terrain.spawn', 'water', 'water');
});

test('AC10: a record with several faults reports all of them', () => {
  const W = loadV();
  const record = rec({
    params: { base: 99, slope: 0, wind: 1 },
    anchor: { x: 0, z: NaN },
    landmarks: [{ id: 'a', x: 0, z: 0, clear: 0 }, { id: 'a', x: 0, z: 0, clear: 1, colliders: [{ r: -1, dx: 0, dz: 0, top: 1 }] }],
    trails: [[[0, 0]]],
  }, { mechanic: { introAt: 'zzz' } });
  const fields = [...W.validatePlaceTerrain(record)].map((e) => e.field).sort();
  assert.deepEqual(fields, [
    'a clear', 'a colliders[0].r', 'a id', 'mechanic.introAt',
    'terrain.anchor', 'terrain.params.base', 'terrain.params.wind', 'terrain.trails[0]',
  ].sort());
});

test('AC10: an unbuilt record with a broken terrain returns []', () => {
  const W = loadV();
  assert.deepEqual([...W.validatePlaceTerrain(rec({ generator: 'nope' }, { built: false }))], []);
  assert.deepEqual([...W.validatePlaceTerrain(rec({}, { built: undefined, terrain: 5 }))], []);
});

test('AC10: the active place, anchor and params are the same after validating, even when a generator throws', () => {
  const W = loadV();
  W.registerGenerator('boom', { params: {}, heightAt() { throw new Error('boom'); }, climateAt: GEN_A.climateAt });
  // The probe's height uses x, z and both params, so losing any part of the active place shows.
  W.registerGenerator('probe', { ...TGEN, heightAt: (x, z, p) => p.base + p.slope * x + 0.25 * z });
  W.activatePlace({ generator: 'probe', anchor: { x: 10, z: 4 }, params: { base: 7, slope: 0.5 } });
  const probe = () => [W.heightAt(2, 3), W.surfaceAt(2, 3)];
  const before = probe();
  assert.equal(before[0], 14.75);
  W.validatePlaceTerrain(rec({ anchor: { x: 50, z: 50 } }));
  assert.deepEqual(probe(), before, 'after a passing record');
  W.validatePlaceTerrain(rec({ params: { base: 0.5, slope: 0 } }));
  assert.deepEqual(probe(), before, 'after a wet spawn');
  W.validatePlaceTerrain(rec({ generator: 'nope', params: 5, anchor: 5, landmarks: 5 }));
  assert.deepEqual(probe(), before, 'after a broken record');
  assert.throws(() => W.validatePlaceTerrain(rec({ generator: 'boom', params: {} })), /boom/);
  assert.deepEqual(probe(), before, 'after a generator that throws');
});

test('AC10: the record is not modified, and a deep-frozen record validates the same', () => {
  const W = loadV();
  const deepFreeze = (o) => {
    if (o && typeof o === 'object') Object.values(o).forEach(deepFreeze);
    return Object.freeze(o);
  };
  const make = () => rec({
    params: { base: 99, slope: 0 },
    landmarks: [landmark([{ ...goodCollider, r: 0 }])],
    trails: [trailOf(2)],
  }, { mechanic: { introAt: 'zzz' } });
  const record = make();
  const copy = JSON.stringify(record);
  const plain = JSON.parse(JSON.stringify([...W.validatePlaceTerrain(record)]));
  assert.equal(JSON.stringify(record), copy);
  assert.ok(plain.length >= 3);
  const frozen = JSON.parse(JSON.stringify([...W.validatePlaceTerrain(deepFreeze(make()))]));
  assert.deepEqual(frozen, plain);
});

test("AC10: today's own land (archipelago-v1 with Regions, spawn at (0, 0)) passes", () => {
  const W = loadMath(true);
  // (0, 0) is the Sanctuary dais: grass at height 6.2 with regions loaded (TODAY.regions above).
  const record = { id: 'today', kind: 'world', built: true, terrain: { generator: 'archipelago-v1', spawn: { x: 0, z: 0 } } };
  assert.deepEqual([...W.validatePlaceTerrain(record)], []);
});

// ---------- Story 030: landmark shapes come from the active place's data ----------

// Land that rises along x, so the height at a landmark and under one of its shapes differ.
const GEN_RISE = { params: {}, heightAt: (x) => 3 + 0.1 * x, climateAt: GEN_A.climateAt };
const PEAK = (colliders) => ({ generator: 'rise', landmarks: [{ id: 'peak', x: 100, z: 0, clear: 1, colliders }] });
const plain = (v) => JSON.parse(JSON.stringify(v));

function onSlope(W, colliders) {
  W.registerGenerator('rise', GEN_RISE);
  W.activatePlace(PEAK(colliders));
  return W;
}

// Story 030, AC 25: found at 12 <= 12.2, not at 12.3 > 12.2, with no chunks.
test('Story 030 AC25: a landmark shape is returned at distance 12 and not at 12.3 with no chunks built', () => {
  const W = onSlope(loadMath(false), [{ dx: 0, dz: 0, r: 11.2, top: 5 }]);
  const hit = W.getNearbyColliders(88, 0, 1, []);
  assert.deepEqual(plain(hit), [{ x: 100, z: 0, r: 11.2, topY: GEN_RISE.heightAt(100) + 5, standable: false, pad: false }]);
  assert.equal(W.getNearbyColliders(87.7, 0, 1, []).length, 0);
});

// Story 030, AC 25: top, base own and an absolute topY.
test('Story 030 AC25: top is measured at the landmark, base own under the shape, and topY is taken as given', () => {
  const W = onSlope(loadMath(false), [
    { dx: 3, dz: 0, r: 1, top: 2 },
    { dx: 3, dz: 0, r: 1, top: 2, base: 'own', standable: true, pad: true },
    { dx: 3, dz: 0, r: 1, topY: 1.15 },
  ]);
  const got = W.getNearbyColliders(103, 0, 1, []);
  assert.deepEqual([...got].map((c) => c.topY), [GEN_RISE.heightAt(100) + 2, GEN_RISE.heightAt(103) + 2, 1.15]);
  assert.deepEqual([...got].map((c) => [c.x, c.standable, c.pad]), [[103, false, false], [103, true, true], [103, false, false]]);
});

// GDD Rule 5: positions are place-local, heights come from the anchored land, topY 0 is sea level, a touch counts.
test('Story 030 AC25: an anchored place stands its shapes on the anchored land, and a shape that only touches is returned', () => {
  const W = loadMath(false);
  W.registerGenerator('rise', GEN_RISE);
  const colliders = [{ dx: 3, dz: 0, r: 11, top: 2 }, { dx: 3, dz: 0, r: 11, top: 2, base: 'own' }, { dx: 3, dz: 0, r: 11, topY: 0 }];
  W.activatePlace({ ...PEAK(colliders), anchor: { x: 50, z: -20 } });
  const got = [...W.getNearbyColliders(91, 0, 1, [])]; // 12 away, exactly r + radius
  assert.deepEqual(got.map((c) => [c.x, c.z, c.topY]), [[103, 0, GEN_RISE.heightAt(150) + 2], [103, 0, GEN_RISE.heightAt(153) + 2], [103, 0, 0]]);
});

// Story 030, AC 25: the shape does not stream out with the chunks.
test('Story 030 AC25: after 49 chunks are built and all disposed, the same one record is still returned', () => {
  const W = onSlope(loadFull(), [{ dx: 0, dz: 0, r: 11.2, top: 5 }]);
  const before = W.getNearbyColliders(88, 0, 1, []);
  for (let i = 0; i < 80; i++) W.updateChunks(100, 0);
  assert.equal(W.chunks.size, 49);
  const oldKeys = [...W.chunks.keys()];
  for (let i = 0; i < 80; i++) W.updateChunks(100000, 0);
  assert.deepEqual(oldKeys.filter((k) => W.chunks.has(k)), []);
  const after = W.getNearbyColliders(88, 0, 1, []);
  assert.equal(after.length, 1);
  assert.equal(after[0], before[0]);
});

// Story 030, AC 22: finite queries and exactly the landmark and totem records with no chunks; scatter once built.
test('Story 030 AC22: with no chunks the landmark and totem records are returned, and scatter too once the chunk builds', () => {
  const W = loadFull();
  W.registerGenerator('test-forest', {
    params: {},
    heightAt: () => 3,
    climateAt: (x, z, out) => { if (!out) out = {}; out.desert = 0; out.snow = 0; out.forest = 1; out.meadow = 0; return out; },
  });
  W.activatePlace({ generator: 'test-forest', landmarks: [{ id: 'a', x: 64, z: 96, clear: 1, colliders: [{ dx: 0, dz: 0, r: 1, top: 2 }] }] });
  W.setTotemCollider(65.5, 96);
  assert.equal(W.chunks.size, 0);
  assert.ok(Number.isFinite(W.heightAt(64, 96)));
  assert.ok(['water', 'stone', 'snow', 'sand', 'grass'].includes(W.surfaceAt(64, 96)));
  const bare = W.getNearbyColliders(64, 96, 1, []);
  assert.deepEqual([...bare].map((c) => [c.x, c.z, c.r]).sort(), [[64, 96, 1], [65.5, 96, 0.9]]);
  for (let i = 0; i < 80; i++) W.updateChunks(64, 96);
  const full = W.getNearbyColliders(64, 96, 16, []);
  assert.ok(bare.every((c) => full.includes(c)));
  assert.ok(full.length > 2, 'scatter records came too: ' + full.length);
});

// Story 030, AC 25 edges: chunk borders, and which shapes are there as places come and go.
test('Story 030 AC25: a shape on a chunk border is found from both sides', () => {
  const W = loadMath(false);
  W.activatePlace({ generator: 'archipelago-v1', landmarks: [{ id: 'a', x: 16, z: 16, clear: 1, colliders: [{ dx: 0, dz: 0, r: 0.5, topY: 1 }] }] });
  for (const [x, z] of [[15.6, 16], [16.4, 16], [16, 15.6], [16, 16.4]]) {
    assert.equal(W.getNearbyColliders(x, z, 0.1, []).length, 1, x + ', ' + z);
  }
});

test('Story 030 AC25: no place gives no shapes, a second place replaces the first and deactivating removes them', () => {
  const W = loadMath(false);
  const all = () => [...W.getNearbyColliders(0, 0, 1000, [])].map((c) => c.x);
  const place = (x) => ({ generator: 'archipelago-v1', landmarks: [{ id: 'a', x, z: 0, clear: 1, colliders: [{ dx: 0, dz: 0, r: 1, topY: 1 }] }] });
  assert.deepEqual(all(), []);
  W.activatePlace(place(5));
  assert.deepEqual(all(), [5]);
  W.activatePlace(place(9));
  assert.deepEqual(all(), [9]);
  W.activatePlace({ generator: 'archipelago-v1' });
  assert.deepEqual(all(), [], 'a place without landmarks has none');
  W.activatePlace(place(5));
  W.deactivatePlace();
  assert.deepEqual(all(), []);
});

test('Story 030 AC25: a deep-frozen place activates and is left unchanged', () => {
  const W = loadMath(false);
  const deepFreeze = (o) => {
    if (o && typeof o === 'object') Object.values(o).forEach(deepFreeze);
    return Object.freeze(o);
  };
  W.registerGenerator('rise', GEN_RISE);
  const place = deepFreeze(PEAK([{ dx: 0, dz: 0, r: 1, top: 2 }]));
  const copy = JSON.stringify(place);
  W.activatePlace(place);
  assert.equal(W.getNearbyColliders(100, 0, 1, []).length, 1);
  assert.equal(JSON.stringify(place), copy);
});

// Story 030, note "Trap": judging the spawn must not read or disturb landmark shapes.
test('Story 030 trap: a hub with broken landmarks is reported by field and nothing throws', () => {
  const W = loadV();
  const rows = [
    ['nope', 'terrain.landmarks'],
    [[null], 'terrain.landmarks[0]'],
    [[landmark([null])], 'ridge colliders[0]'],
    [[landmark('nope')], 'ridge colliders'],
  ];
  for (const [landmarks, field] of rows) expectOne(W, rec({ landmarks }, { kind: 'hub' }), field, field, field);
});

test('Story 030 trap: validating a record leaves the active shapes as they were, also when a generator throws', () => {
  const W = loadV();
  W.registerGenerator('boom', { params: {}, heightAt() { throw new Error('boom'); }, climateAt: GEN_A.climateAt });
  W.activatePlace(rec({ landmarks: [landmark([goodCollider])] }).terrain);
  const before = [...W.getNearbyColliders(1, 1, 1, [])];
  assert.equal(before.length, 1);
  const same = (label) => {
    const now = [...W.getNearbyColliders(1, 1, 1, [])];
    assert.equal(now.length, 1, label);
    assert.equal(now[0], before[0], label);
  };
  W.validatePlaceTerrain(rec({ landmarks: [landmark([{ ...goodCollider, dx: 9 }])] }));
  same('after a passing record');
  assert.throws(() => W.validatePlaceTerrain(rec({ generator: 'boom', params: {} })), /boom/);
  same('after a generator that throws');
});

// Story 030, AC 25 port: every shape regions.js made before this story, [x, z, r, topY, standable, pad] in call
// order, recorded from the game at that time. Never regenerate these from the current code.
const BEFORE_030 = [
  [0, 0, 7.35, 6.269826, 1, 1], [0, 0, 4.65, 6.299826, 1, 1], [-3.6, -7.8, 0.68, 11.269826, 1, 0],
  [3.6, -7.8, 0.68, 11.269826, 1, 0], [-4.8, -11, 0.85, 7.611575, 1, 0], [4.8, -11, 0.85, 7.667765, 1, 0],
  [50, -9.1, 0.68, 9.326903, 1, 0], [50, -2.9, 0.68, 9.326903, 1, 0], [54, -14, 0.68, 10.503617, 1, 0],
  [54, -2, 0.68, 8.996972, 1, 0], [60, -15, 0.68, 11.004218, 1, 0], [60, -3, 0.68, 10.506054, 1, 0],
  [66, -18, 0.68, 11.448168, 1, 0], [66, -2, 0.68, 8.141737, 1, 0], [74, -17, 0.68, 10.677818, 1, 0],
  [74, -3, 0.68, 11.021892, 1, 0], [70, -10, 3.6, 6.080403, 1, 0], [70, -10, 1.35, 19.430403, 0, 0],
  [64.030014, -76.456775, 1.15, 15.8, 0, 0], [60.03591, -76.3737, 1.15, 15.8, 0, 0], [60.063532, -79.659094, 1.15, 15.8, 0, 0],
  [64.055674, -79.508875, 1.15, 15.8, 0, 0], [52.5, -72.5, 0.68, 8.888695, 1, 0], [65.5, -66.5, 0.68, 8.960791, 1, 0],
  [36, 60, 1.85, 1.15, 1, 0], [34, 63.2, 1.85, 1.15, 1, 0], [32, 66.4, 1.85, 1.15, 1, 0],
  [30, 69.6, 1.85, 1.15, 1, 0], [28, 72.8, 1.85, 1.15, 1, 0], [26, 76, 1.85, 1.15, 1, 0],
  [64, 70, 4.4, 12.03374, 1, 0], [61, 68.8, 0.68, 17.40374, 1, 0], [67, 71.2, 0.68, 17.40374, 1, 0],
  [64, 70, 0.85, 13.33374, 1, 0], [-66, -23.5, 2.3, 14.636966, 0, 0], [-66, -4.5, 2.3, 14.636966, 0, 0],
  [-88, -19.5, 1.45, 12.81894, 0, 0], [-88, -8.5, 1.45, 12.81894, 0, 0], [-78.5, -19.8, 0.52, 7.755525, 0, 0],
  [-69.6, -18.5, 0.52, 7.650134, 0, 0], [-80.8, -9.2, 0.52, 7.259502, 0, 0], [-70, -9, 0.52, 7.652653, 0, 0],
  [-73, -19.8, 0.62, 5.778322, 0, 0], [-74.2, -8.2, 0.62, 4.941592, 0, 0], [-81.2, -18.6, 0.62, 7.107652, 0, 0],
  [-60, -76, 2, 16.873205, 1, 0], [-61.25, -77.75, 2, 17.929777, 1, 0], [-62.5, -79.5, 2, 18.949418, 1, 0],
  [-63.75, -81.25, 2, 19.646619, 1, 0], [-65, -83, 2, 19.668418, 1, 0], [-54.5, -75.5, 0.68, 16.267623, 1, 0],
  [-63.5, -70.5, 0.68, 17.1899, 1, 0], [-61.8, -84.2, 0.68, 24.126181, 1, 0], [-73, -82, 0.68, 24.084348, 1, 0],
  [-68, -88, 4.8, 20.15, 1, 0], [-68, -88, 1.5, 36.6, 0, 0], [-19.5, 62, 0.68, -3.973514, 1, 0],
  [-8.5, 62, 0.68, -4.022051, 1, 0], [-19.5, 68, 0.68, -4.532598, 1, 0], [-8.5, 68, 0.68, -4.514481, 1, 0],
  [-19.5, 74, 0.68, -4.353492, 1, 0], [-8.5, 74, 0.68, -4.302058, 1, 0], [-19.5, 80, 0.68, -4.409077, 1, 0],
  [-8.5, 80, 0.68, -4.367983, 1, 0], [-19.5, 86, 0.68, -4.617451, 1, 0], [-8.5, 86, 0.68, -4.615116, 1, 0],
  [-24, 72, 0.68, -8.317657, 1, 0], [-4, 76, 0.68, -8.701776, 1, 0], [-25, 84, 0.68, -8.066103, 1, 0],
  [-3, 88, 0.68, -8.575384, 1, 0], [-14, 94, 11.2, -10.45, 1, 0], [-14, 94, 8.4, -9.35, 1, 0],
  [-14, 94, 5.8, -8.35, 1, 0], [-14, 97.6, 0.92, -6.9, 1, 0], [-6.8, 94, 0.62, -3.7, 1, 0],
  [-8.908831, 99.091169, 0.62, -3.7, 1, 0], [-14, 101.2, 0.62, -3.7, 1, 0], [-19.091169, 99.091169, 0.62, -3.7, 1, 0],
  [-21.2, 94, 0.62, -3.7, 1, 0], [-19.091169, 88.908831, 0.62, -3.7, 1, 0], [-14, 86.8, 0.62, -3.7, 1, 0],
  [-8.908831, 88.908831, 0.62, -3.7, 1, 0], [82, 4, 0.95, 6.401005, 1, 0], [78, -94, 0.95, 7.755886, 1, 0],
  [74, 52, 0.95, 6.663817, 1, 0], [-98, -28, 0.95, 12.266448, 1, 0], [-48, -78, 0.95, 12.92, 1, 0],
  [-32, 92, 0.95, -9.96778, 1, 0],
];

test("Story 030 AC25 port: the hub's shapes match all 88 recorded before the story, in the same order", () => {
  const code = ['regions.js', 'world.js', 'places.js'].map((f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8')).join('\n');
  const sandbox = { Math, Map, Set, Array, Float32Array, Uint16Array, console, __WORLD_MATH_ONLY__: true };
  vm.runInNewContext(code + "\nactivatePlace(PLACES.find((r) => r.kind === 'hub').terrain);\nthis.__got = getNearbyColliders(0, 0, 1000, []);", sandbox);
  const got = [...sandbox.__got];
  assert.equal(BEFORE_030.length, 88);
  assert.equal(got.length, 90); // story 066's two gate posts come after the recorded ones
  const matches = (c, [x, z, r, topY, standable, pad]) =>
    Math.abs(c.x - x) <= 0.001 && Math.abs(c.z - z) <= 0.001 && Math.abs(c.r - r) <= 0.001 &&
    Math.abs(c.topY - topY) <= 0.001 && c.standable === !!standable && c.pad === !!pad;
  const unused = new Set(got);
  for (const row of BEFORE_030) {
    const hit = [...unused].find((c) => matches(c, row));
    assert.ok(hit, 'no shape for ' + row);
    unused.delete(hit);
  }
  BEFORE_030.forEach((row, i) => assert.ok(matches(got[i], row), 'shape ' + i + ' is ' + JSON.stringify(got[i]) + ', was ' + row));
});

// ---------- Story 027: ground kinds, slope and the touch rule (GDD Rule 5, Formulas: Surface slope) ----------

// height is a number or (x, z) => number; climate overrides meadow's weights.
const land = (height, climate = {}) => ({
  params: {},
  heightAt: typeof height === 'function' ? height : () => height,
  climateAt: (x, z, out) => Object.assign(meadow(out), climate),
});
const rampX = (h, g) => (x) => h + g * x;
const rampZ = (h, g) => (x, z) => h + g * z;

function on(generator) {
  const W = loadMath(false);
  W.registerGenerator('t', generator);
  W.activatePlace({ generator: 't' });
  return W;
}

// rows of [name, height, climate, expected], each read at (0, 0).
function readsAs(rows) {
  for (const [name, height, climate, expected] of rows) {
    assert.equal(on(land(height, climate)).surfaceAt(0, 0), expected, name);
  }
}

test('Story 027 AC4: height 0.149 is water, 0.15 and 1.0 are sand', () => {
  readsAs([
    ['height 0.149', 0.149, {}, 'water'],
    ['height 0.15', 0.15, {}, 'sand'],
    ['height 1.0', 1.0, {}, 'sand'],
  ]);
});

test('Story 027 AC5: flat and ramp land read grass, snow, sand and stone', () => {
  readsAs([
    ['flat 5 meadow', 5, {}, 'grass'],
    ['flat 14', 14, {}, 'snow'],
    ['flat 1.5', 1.5, {}, 'sand'],
    ['height 7, snow 0.25', 7, { snow: 0.25 }, 'stone'],
    ['ramp 0.8286 (n.y 0.770)', rampX(3, 0.8286), {}, 'stone'],
    ['ramp 0.7762 (n.y 0.790)', rampX(3, 0.7762), {}, 'grass'],
  ]);
});

test('Story 027 AC5: every height, climate and slope limit holds on both sides', () => {
  readsAs([
    ['height 1.54', 1.54, {}, 'sand'],
    ['height 1.55', 1.55, {}, 'grass'],
    ['height 13.5', 13.5, {}, 'grass'],
    ['height 13.51', 13.51, {}, 'snow'],
    ['snow 0.55', 5, { snow: 0.55 }, 'grass'],
    ['snow 0.56', 5, { snow: 0.56 }, 'snow'],
    ['desert 0.45', 5, { desert: 0.45 }, 'grass'],
    ['desert 0.46', 5, { desert: 0.46 }, 'sand'],
    ['high stone at height 6.5', 6.5, { snow: 0.25 }, 'grass'],
    ['high stone at height 6.51', 6.51, { snow: 0.25 }, 'stone'],
    ['high stone at snow 0.2', 7, { snow: 0.2 }, 'grass'],
    ['high stone at snow 0.21', 7, { snow: 0.21 }, 'stone'],
    ['slope 0.802 along x', rampX(3, 0.802), {}, 'grass'],
    ['slope 0.8025 along x', rampX(3, 0.8025), {}, 'stone'],
    ['slope 0.802 along z', rampZ(3, 0.802), {}, 'grass'],
    ['slope 0.8025 along z', rampZ(3, 0.8025), {}, 'stone'],
  ]);
});

test('Story 027 AC5: the rules apply in order water, stone, snow, sand, high stone', () => {
  readsAs([
    ['snow beats sand', 1, { snow: 0.6 }, 'snow'],
    ['sand beats high stone', 7, { snow: 0.25, desert: 0.5 }, 'sand'],
    ['steep beats snow', rampX(20, 3), {}, 'stone'],
    ['water beats steep', rampX(0.1, 3), {}, 'water'],
    ['exactly 0.15 and steep', rampX(0.15, 3), {}, 'stone'],
  ]);
});

// One solid shape of radius 1 at (10, 0), from each of the three places getNearbyColliders searches.
const TOUCH_SOURCES = [
  ['chunk scatter', (W) => W.chunks.set(W.chunkKey(0, 0), { colliders: [{ x: 10, z: 0, r: 1, topY: 1 }] })],
  ['totem', (W) => W.setTotemCollider(10, 0, 1)],
  ['landmark', (W) => W.activatePlace({ generator: 'archipelago-v1', landmarks: [{ x: 10, z: 0, colliders: [{ dx: 0, dz: 0, r: 1, topY: 1 }] }] })],
];

test('Story 027 AC5: a collider at (10, 0) radius 1 is returned from 8.5 and not 8.3, and on an exact touch', () => {
  for (const [name, add] of TOUCH_SOURCES) {
    const W = loadMath(false);
    add(W);
    assert.equal(W.getNearbyColliders(8.5, 0, 0.6).length, 1, name + ': 1.5 <= 1.6');
    assert.equal(W.getNearbyColliders(8.3, 0, 0.6).length, 0, name + ': 1.7 > 1.6');
    assert.equal(W.getNearbyColliders(8.5, 0, 0.5).length, 1, name + ': exactly radius + r');
    assert.equal(W.getNearbyColliders(10, 1.5, 0.5).length, 1, name + ': exactly radius + r, along z');
    assert.equal(W.getNearbyColliders(10, 1.7, 0.6).length, 0, name + ': 1.7 > 1.6, along z');
  }
});

test('Story 027 AC16: flat ground has n.y 1 and a gradient of 0.8 gives 0.781', () => {
  assert.equal(on(land(5)).terrainNormalAt(0, 0).y, 1);
  for (const [name, height] of [['along x', rampX(3, 0.8)], ['along z', rampZ(3, 0.8)]]) {
    const y = on(land(height)).terrainNormalAt(0, 0).y;
    assert.ok(Math.abs(y - 0.781) <= 0.001, name + ': ' + y);
  }
});

test('Story 027 AC16: the slope is read from samples exactly 0.15 to each side', () => {
  const normal = (height) => on(land(height)).terrainNormalAt(0, 0);
  assert.equal(normal((x, z) => 3 + 100 * (Math.max(0, x - 0.15) + Math.max(0, z - 0.15))).y, 1, 'steep just past 0.15');
  // A rise starting 0.001 inside the sample: dh = 0.1 over 0.3, so n = normalize(-1/3, 1, -1/3).
  const n = normal((x, z) => 3 + 100 * (Math.max(0, x - 0.149) + Math.max(0, z - 0.149)));
  const len = Math.hypot(1 / 3, 1, 1 / 3);
  for (const [axis, want] of [['x', -1 / 3 / len], ['y', 1 / len], ['z', -1 / 3 / len]]) {
    assert.ok(Math.abs(n[axis] - want) < 1e-9, 'n.' + axis + ' is ' + n[axis] + ', wanted ' + want);
  }
});

// ---------- Story 034: groundIn, the shared dry-ground test ----------

const flatLand = (height) => ({ params: {}, heightAt: () => height, climateAt: (x, z, out) => meadow(out) });

test('Story 034: groundIn reads grass and sand above 0.9 as dry, and 0.9 exactly, sea and snow as not', () => {
  const W = loadMath(false);
  for (const [height, surface, dry] of [[5, 'grass', true], [-1, 'water', false], [0.9, 'sand', false], [0.901, 'sand', true], [14, 'snow', false]]) {
    W.registerGenerator('flat', flatLand(height));

    const g = W.groundIn({ generator: 'flat' }, 0, 0);

    assert.deepEqual([g.height, g.surface, g.dry], [height, surface, dry]);
  }
});

test("Story 034: groundIn reads the land at the block's anchor", () => {
  const W = loadMath(false);
  W.registerGenerator('test-a', GEN_A);

  const g = W.groundIn({ generator: 'test-a', anchor: { x: 10, z: -4 } }, 1, 2);

  assert.equal(g.height, GEN_A.heightAt(11, -2));
});

test('Story 034: groundIn puts the active place and its shapes back, also when the generator throws', () => {
  const W = loadMath(false);
  W.registerGenerator('home', flatLand(3));
  W.registerGenerator('other', flatLand(7));
  W.registerGenerator('broken', { params: {}, heightAt: () => { throw new Error('boom'); }, climateAt: GEN_A.climateAt });
  W.activatePlace({ generator: 'home', landmarks: [{ x: 4, z: 0, colliders: [{ dx: 0, dz: 0, r: 1, top: 2 }] }] });
  const check = () => {
    assert.equal(W.heightAt(0, 0), 3);
    assert.equal(W.getNearbyColliders(4, 0, 2, []).length, 1);
  };

  W.groundIn({ generator: 'other' }, 0, 0);
  check();
  assert.throws(() => W.groundIn({ generator: 'broken' }, 0, 0), /boom/);
  check();
});

// ---------- Story 133: solid shapes switch on and off by group (GDD world-terrain, Core Rule 5) ----------

// One shape per entry, told apart by its x: extra = {group, on}.
const post = (x, extra = {}) => ({ dx: x, dz: 0, r: 1, topY: 5, ...extra });
const groupPlace = (colliders) => ({ generator: 'archipelago-v1', landmarks: [{ id: 'a', x: 0, z: 0, clear: 1, colliders }] });
const MIXED = () => groupPlace([post(1), post(2, { group: 'a' }), post(3, { group: 'b' }), post(4, { group: 'a', on: true }), post(5)]);
const found = (W) => [...W.getNearbyColliders(0, 0, 1000, [])];
const xs = (W) => found(W).map((c) => c.x);

test('Story 133 Rule 5: switching group a off hides exactly its shapes, and on again brings back the same records in order', () => {
  const W = loadMath(false);
  W.activatePlace(MIXED());
  const start = found(W);
  const answers = JSON.stringify(start);

  W.setColliderGroup('a', false);
  assert.deepEqual(xs(W), [1, 3, 5]);

  W.setColliderGroup('a', true);
  const after = found(W);
  assert.equal(after.length, start.length);
  after.forEach((c, i) => assert.equal(c, start[i]));
  assert.equal(JSON.stringify(after), answers);
});

test('Story 133 Rule 5: a group whose data starts it off is off as soon as the place is active', () => {
  const W = loadMath(false);
  W.activatePlace(groupPlace([post(1), post(2, { group: 'a', on: false }), post(3, { group: 'a', on: false })]));
  assert.deepEqual(xs(W), [1]);
  W.setColliderGroup('a', true);
  assert.deepEqual(xs(W), [1, 2, 3]);
});

test('Story 133 Rule 5: leaving and entering again puts every group back to its starting state', () => {
  const W = loadMath(false);
  const place = groupPlace([post(1, { group: 'a' }), post(2, { group: 'b', on: false })]);
  const leaves = [() => W.deactivatePlace(), () => W.activatePlace(MIXED()), () => {}]; // the last one starts the same place again in place
  for (const leave of leaves) {
    W.activatePlace(place);
    W.setColliderGroup('a', false);
    W.setColliderGroup('b', true);
    leave();
    W.activatePlace(place);
    assert.deepEqual(xs(W), [1]);
  }
});

test('Story 133 Rule 5: switching a group off twice, then two groups one after the other, hides just those', () => {
  const W = loadMath(false);
  W.activatePlace(MIXED());
  W.setColliderGroup('a', false);
  W.setColliderGroup('a', false);
  assert.deepEqual(xs(W), [1, 3, 5]);
  W.setColliderGroup('b', false);
  assert.deepEqual(xs(W), [1, 5]);
  W.setColliderGroup('a', true);
  W.setColliderGroup('b', true);
  assert.deepEqual(xs(W), [1, 2, 3, 4, 5]);
  W.setColliderGroup('a', undefined); // counts as off, and the group can still be switched back on
  assert.deepEqual(xs(W), [1, 3, 5]);
  W.setColliderGroup('a', true);
  assert.deepEqual(xs(W), [1, 2, 3, 4, 5]);
});

test('Story 133: switching a group the place does not have changes nothing and does not throw', () => {
  const W = loadMath(false);
  W.setColliderGroup('a', false); // no place
  W.activatePlace(MIXED());
  const before = JSON.stringify(found(W));
  for (const name of ['nope', '__proto__', undefined]) W.setColliderGroup(name, false);
  assert.equal(JSON.stringify(found(W)), before);
});

test('Story 133: a shape with no group has exactly the fields it has today', () => {
  const W = loadMath(false);
  W.activatePlace(MIXED());
  W.setColliderGroup('a', false);
  assert.deepEqual(Object.keys(found(W)[0]), ['x', 'z', 'r', 'topY', 'standable', 'pad']);
});

test('Story 133 totems: one on the grass and two on ledges each answer with their own topY, and all three in one query', () => {
  const W = loadMath(false);
  W.registerGenerator('flat', flatLand(3));
  const totem = (dx, height) => ({ dx, dz: 0, r: 0.9, standable: true, ...height });
  W.activatePlace({ generator: 'flat', landmarks: [{ id: 't', x: 0, z: 0, clear: 1, colliders: [totem(0, { top: 3.6 }), totem(10, { topY: 10.7 }), totem(20, { topY: 13.5 })] }] });
  const tops = (x, radius) => [...W.getNearbyColliders(x, 0, radius, [])].map((c) => c.topY);
  assert.deepEqual([tops(0, 1), tops(10, 1), tops(20, 1)], [[3 + 3.6], [10.7], [13.5]]);
  assert.deepEqual(tops(10, 10), [3 + 3.6, 10.7, 13.5]);
});

test("Story 133 totems: the hub's single totem slot is unaffected by switching groups", () => {
  const W = loadMath(false);
  W.activatePlace(MIXED());
  W.setTotemCollider(50, 0);
  const slot = found(W).find((c) => c.x === 50);
  W.setColliderGroup('a', false);
  W.setColliderGroup('b', false);
  assert.ok(found(W).includes(slot));
  W.setTotemCollider(60, 0);
  assert.deepEqual(xs(W), [60, 1, 5]);
});

test('Story 133 boot check: a bad group, a bad on or an on with no group is rejected once, naming the field', () => {
  const W = loadV();
  const rows = [
    [{ group: '' }, 'group'], [{ group: 7 }, 'group'], [{ group: null }, 'group'], [{ group: 7, on: false }, 'group'],
    [{ group: 'a', on: 'yes' }, 'on'], [{ group: 'a', on: 0 }, 'on'], [{ group: 'a', on: null }, 'on'], [{ on: 1 }, 'on'],
    [{ on: false }, 'on'], [{ on: true }, 'on'],
  ];
  for (const [fields, name] of rows) {
    const field = 'ridge colliders[0].' + name;
    expectOne(W, withCollider(fields), field, field, JSON.stringify(fields));
  }
  // Two shapes with the same bad group are two mistakes, not also a group that starts two ways.
  const both = rec({ landmarks: [landmark([{ ...goodCollider, group: 7 }, { ...goodCollider, group: 7, on: false }])] });
  assert.deepEqual([...W.validatePlaceTerrain(both)].map((e) => e.field), ['ridge colliders[0].group', 'ridge colliders[1].group']);
});

test('Story 133 boot check: shapes of one group that start differently are rejected once, on the first that differs', () => {
  const W = loadV();
  const a = (on) => ({ ...goodCollider, group: 'a', ...(on === undefined ? {} : { on }) });
  const one = rec({ landmarks: [landmark([a(), a(false), a(false)])] });
  expectOne(W, one, 'ridge colliders[1].on', '"a"', 'one landmark');
  const two = rec({ landmarks: [landmark([a(false)]), landmark([goodCollider, a(true)], { id: 'spur' })] });
  expectOne(W, two, 'spur colliders[1].on', '"a"', 'two landmarks');
});

test('Story 133 boot check: matching groups pass, and names such as __proto__ work like any other', () => {
  const W = loadV();
  for (const group of ['a', '__proto__', 'constructor']) {
    const shape = (extra) => ({ ...goodCollider, group, ...extra });
    assert.deepEqual([...W.validatePlaceTerrain(rec({ landmarks: [landmark([shape(), shape({ on: true })])] }))], [], group);
    expectOne(W, rec({ landmarks: [landmark([shape({ on: false }), shape()])] }), 'ridge colliders[1].on', group, group);
    W.activatePlace(groupPlace([post(1), post(2, { group })]));
    W.setColliderGroup(group, false);
    assert.deepEqual(xs(W), [1], group);
  }
});

test('Story 133: a switched-off group stays off after groundIn and after the boot check', () => {
  const W = loadV();
  W.activatePlace(MIXED());
  W.setColliderGroup('a', false);
  W.groundIn(rec().terrain, 0, 0);
  assert.deepEqual(xs(W), [1, 3, 5]);
  assert.deepEqual([...W.validatePlaceTerrain(rec())], []);
  assert.deepEqual(xs(W), [1, 3, 5]);
});

test('Story 133: a deep-frozen place with groups activates, switches and is left unchanged', () => {
  const W = loadMath(false);
  const deepFreeze = (o) => {
    if (o && typeof o === 'object') Object.values(o).forEach(deepFreeze);
    return Object.freeze(o);
  };
  const place = deepFreeze(MIXED());
  const copy = JSON.stringify(place);
  W.activatePlace(place);
  W.setColliderGroup('a', false);
  assert.deepEqual(xs(W), [1, 3, 5]);
  assert.equal(JSON.stringify(place), copy);
});

// ---------- Story 125: plants and rocks keep off paths and clearings (GDD Rule 7, Trail weight, Scatter pick) ----------

const PATH_EDGE = 2.98; // the path weight is 0.28 at 2.9805

// Flat or sloped test land with one climate everywhere.
const kindLand = (heightAt, weights) => ({
  params: {},
  heightAt,
  climateAt: (x, z, out) => Object.assign(out || {}, { desert: 0, snow: 0, forest: 0, meadow: 0 }, weights),
});

// buildWarmProps makes one of every prop in this order; a pair is a trunk (no name, several kinds share it)
// and a canopy, so the canopy (or the lone mesh) names the kind.
const WARM_ORDER = [null, 'tree', null, 'birch', null, 'pine', null, 'pineSnow', null, 'willow', null, 'palm',
  'cactus', 'bush', 'rock', 'boulderRock', 'fallenLog', 'stump', 'lilypad', 'runeStone', 'kelp', 'fern', 'reed'];
const KINDS = WARM_ORDER.filter(Boolean);

// The full game world on 'fast' quality, and a way to build one chunk and read what stands on it.
function scatterLab() {
  const W = loadFull();
  W.setQuality('fast');
  const added = [];
  const add = W.scene.add.bind(W.scene);
  W.scene.add = (...o) => { added.push(...o); return add(...o); };
  const remove = W.buildWarmProps(0, 0, 0);
  W.scene.add = add;
  const warm = added.filter((m) => m.isInstancedMesh);
  assert.equal(warm.length, WARM_ORDER.length, 'the warm props are still one of each, in the known order');
  const kindOf = new Map(warm.map((m, i) => [m.geometry, WARM_ORDER[i]]).filter(([, kind]) => kind));
  remove();
  const positions = (mesh) => {
    const a = mesh.instanceMatrix.array;
    return Array.from({ length: mesh.count }, (_, i) => ({ x: a[i * 16 + 12], z: a[i * 16 + 14] }));
  };
  const build = (cx, cz) => {
    W.chunks.clear();
    W.updateChunks(cx * 32, cz * 32);
    const chunk = W.chunks.get(W.chunkKey(cx, cz));
    assert.ok(chunk, 'chunk ' + cx + ',' + cz + ' was built');
    const things = [];
    for (const m of chunk.meshes) {
      if (!m.isInstancedMesh || chunk.grassMeshes.includes(m) || !kindOf.has(m.geometry)) continue;
      for (const p of positions(m)) things.push({ kind: kindOf.get(m.geometry), ...p });
    }
    return {
      things,
      trees: chunk.colliders.filter((c) => !c.standable),
      colliders: chunk.colliders,
      grass: chunk.grassMeshes.flatMap(positions),
      ground: chunk.meshes.find((m) => !m.isInstancedMesh && m.geometry.attributes.color),
    };
  };
  return { W, build };
}

const CHUNKS = [];
for (let cx = 2; cx < 17; cx++) for (let cz = 2; cz < 7; cz++) CHUNKS.push([cx, cz]);

// Paths 5 apart over the whole of chunk (cx, cz): every point of it is within 2.5 of one.
const pathsOver = (cx, cz) => Array.from({ length: 9 }, (_, i) =>
  [[cx * 32 - 22, cz * 32 - 20 + i * 5], [cx * 32 + 22, cz * 32 - 20 + i * 5]]);
const clearingOver = (cx, cz) => [{ id: 'all', x: cx * 32, z: cz * 32, clear: 40 }];

// Lands that between them grow all 17 kinds.
const LANDS = [
  ['dry forest', () => 5, { forest: 1 }, ['pine', 'fern', 'bush', 'rock', 'stump', 'fallenLog', 'runeStone']],
  ['meadow', () => 5, { meadow: 1 }, ['tree', 'birch', 'bush', 'fern']],
  ['desert', () => 5, { desert: 1 }, ['cactus', 'boulderRock']],
  ['snow', () => 5, { snow: 1 }, ['pineSnow']],
  ['warm shore', () => 2, { desert: 1 }, ['palm']],
  ['lush shore', () => 2, { meadow: 1 }, ['willow']],
  ['reed shore', () => 0.3, { meadow: 1 }, ['reed']],
  ['lilypad water', () => -1, { meadow: 1 }, ['lilypad']],
  ['kelp water', () => -5, { meadow: 1 }, ['kelp']],
];

test('Story 125: all 17 kinds stand on bare land, and none where a path or a clearing covers the chunk', () => {
  const { W, build } = scatterLab();
  const seen = new Set();
  for (const [name, height, weights, kinds] of LANDS) {
    W.registerGenerator(name, kindLand(height, weights));
    const found = new Set();
    for (const [cx, cz] of CHUNKS.slice(0, 12)) {
      const at = name + ' ' + cx + ',' + cz;
      W.activatePlace({ generator: name });
      for (const t of build(cx, cz).things) found.add(t.kind);
      W.activatePlace({ generator: name, trails: pathsOver(cx, cz) });
      assert.deepEqual(build(cx, cz).things, [], at + ' under paths');
      W.activatePlace({ generator: name, landmarks: clearingOver(cx, cz) });
      assert.deepEqual(build(cx, cz).things, [], at + ' in a clearing');
    }
    for (const kind of kinds) assert.ok(found.has(kind), name + ' grows ' + kind + ' on bare land');
    for (const kind of kinds) seen.add(kind);
  }
  assert.deepEqual([...seen].sort(), [...KINDS].sort());
});

test('Story 125 AC7: nothing stands within 2.98 of a path or inside a clearing of 8, no tree under n.y 0.78, nothing under 0.70', () => {
  const { W, build } = scatterLab();
  W.registerGenerator('hills', kindLand((x) => 9 + 3 * Math.sin(0.4 * x), { forest: 0.7, meadow: 0.3 }));
  const paths = (cx, cz) => [-12, -4, 4, 12].map((dz) => [[cx * 32 - 22, cz * 32 + dz], [cx * 32 + 22, cz * 32 + dz]]);
  const posts = (cx, cz) => [-16, 16].map((dx) => ({ id: 'post' + dx, x: cx * 32 + dx, z: cz * 32, clear: 8 }));
  const toPath = (t, cz) => Math.min(...[-12, -4, 4, 12].map((dz) => Math.abs(t.z - cz * 32 - dz)));
  const toPost = (t, cx, cz) => Math.min(...posts(cx, cz).map((p) => Math.hypot(t.x - p.x, t.z - p.z)));
  const ny = (t) => W.terrainNormalAt(t.x, t.z).y;
  const tally = { bareOnPath: 0, bareInClearing: 0, besidePath: 0, besideClearing: 0, steepRock: 0, gentleTree: 0 };
  const beside = new Set();

  for (const [cx, cz] of CHUNKS) {
    W.activatePlace({ generator: 'hills' });
    for (const t of build(cx, cz).things) {
      if (toPath(t, cz) < PATH_EDGE) tally.bareOnPath++;
      if (toPost(t, cx, cz) < 8) tally.bareInClearing++;
      if ((t.kind === 'rock' || t.kind === 'boulderRock') && ny(t) < 0.78) tally.steepRock++;
    }
    W.activatePlace({ generator: 'hills', trails: paths(cx, cz), landmarks: posts(cx, cz) });
    const { things, trees } = build(cx, cz);
    for (const t of things) {
      const at = t.kind + ' at ' + t.x + ', ' + t.z;
      assert.ok(toPath(t, cz) > PATH_EDGE, at + ' is ' + toPath(t, cz) + ' from a path');
      assert.ok(toPost(t, cx, cz) >= 8 - 1e-4, at + ' is inside the clearing');
      assert.ok(ny(t) >= 0.70 - 1e-4, at + ' stands on n.y ' + ny(t));
      if (toPath(t, cz) < 3.1) { tally.besidePath++; beside.add(t.kind); }
      if (toPost(t, cx, cz) < 9) tally.besideClearing++;
    }
    for (const t of trees) {
      assert.ok(ny(t) >= 0.78, 'tree at ' + t.x + ', ' + t.z + ' stands on n.y ' + ny(t));
      if (ny(t) < 0.82) tally.gentleTree++;
    }
  }
  for (const [what, n] of Object.entries(tally)) assert.ok(n > 0, 'the test reaches ' + what);
  assert.ok(beside.has('fern') && beside.has('pine'), 'ferns and pines stand right up to the path edge');
});

test('Story 125 AC7: no tree or cactus of any kind stands under n.y 0.78', () => {
  const { W, build } = scatterLab();
  const lands = [['tree', 5, { meadow: 1 }], ['cactus', 5, { desert: 1 }], ['pineSnow', 5, { snow: 1 }],
    ['palm', 2, { desert: 1 }], ['willow', 2, { meadow: 1 }]];
  for (const [kind, high, weights] of lands) {
    W.registerGenerator('rolling ' + kind, kindLand((x) => high + Math.sin(x), weights));
    W.activatePlace({ generator: 'rolling ' + kind });
    let steepest = 1;
    for (const [cx, cz] of CHUNKS) {
      for (const t of build(cx, cz).things) {
        if (t.kind === kind) steepest = Math.min(steepest, W.terrainNormalAt(t.x, t.z).y);
      }
    }
    assert.ok(steepest >= 0.78 && steepest < 0.82, kind + ': the steepest stands on n.y ' + steepest);
  }
});

test('Story 125 AC7: the fern beside a tree is tested at its own spot, and only the fern is left out', () => {
  const { W, build } = scatterLab();
  W.registerGenerator('flat', kindLand(() => 5, { forest: 1 }));
  W.registerGenerator('ridges', kindLand((x) => 9 + 1.5 * Math.sin(0.8 * x), { forest: 1 }));
  // 16 small clearings per chunk, so many trees stand at the edge of one.
  const clearings = (cx, cz) => Array.from({ length: 16 }, (_, i) =>
    ({ id: 'c' + i, x: cx * 32 - 12 + 8 * (i % 4), z: cz * 32 - 12 + 8 * Math.floor(i / 4), clear: 3 }));
  let alone = 0;

  for (const [cx, cz] of CHUNKS) {
    W.activatePlace({ generator: 'flat', landmarks: clearings(cx, cz) });
    const { things } = build(cx, cz);
    for (const t of things) {
      for (const c of clearings(cx, cz)) assert.ok(Math.hypot(t.x - c.x, t.z - c.z) >= 3 - 1e-4, t.kind + ' at ' + t.x + ', ' + t.z + ' is inside a clearing');
    }
    // Full forest plants a fern within 1.2 of every pine, so a pine with none nearby kept its place without it.
    const ferns = things.filter((t) => t.kind === 'fern');
    alone += things.filter((t) => t.kind === 'pine' && !ferns.some((f) => Math.hypot(f.x - t.x, f.z - t.z) < 1.2)).length;
    W.activatePlace({ generator: 'ridges' });
    for (const t of build(cx, cz).things) {
      const y = W.terrainNormalAt(t.x, t.z).y;
      assert.ok(y >= 0.70 - 1e-4, t.kind + ' at ' + t.x + ', ' + t.z + ' stands on n.y ' + y);
    }
  }
  assert.ok(alone > 0, 'some pines stand without their fern');
});

test('Story 125 AC7: reeds, lilypads and kelp stand in sloped water, never under n.y 0.70', () => {
  const { W, build } = scatterLab();
  const rows = [
    ['reed', (x) => 0.1 + 0.45 * Math.sin(2.67 * x)],
    ['lilypad', (x) => -1 + 0.6 * Math.sin(2 * x)],
    ['kelp', (x) => -8 + 3 * Math.sin(0.4 * x)],
  ];
  for (const [kind, height] of rows) {
    W.registerGenerator(kind, kindLand(height, { meadow: 1 }));
    W.activatePlace({ generator: kind });
    let count = 0;
    for (const [cx, cz] of CHUNKS.slice(0, 12)) {
      for (const t of build(cx, cz).things) {
        if (t.kind !== kind) continue;
        count++;
        const y = W.terrainNormalAt(t.x, t.z).y;
        assert.ok(y >= 0.70 - 1e-4, kind + ' at ' + t.x + ', ' + t.z + ' stands on n.y ' + y);
      }
    }
    assert.ok(count > 0, kind + ' stands somewhere on its sloped water');
  }
});

test('Story 125 AC17: path weight is 1 at 1.45, 0.5 at 2.625, 0 at 3.8 and 4, and 0.28 at 2.98', () => {
  const W = loadMath(false);
  W.activatePlace({ generator: 'archipelago-v1', trails: [[[0, 0], [100, 0]]] });

  for (const [d, w, within] of [[0, 1, 0], [1.45, 1, 1e-12], [2.625, 0.5, 1e-12], [2.98, 0.28, 0.01], [3.8, 0, 1e-12], [4, 0, 0], [4.001, 0, 0]]) {
    for (const side of [d, -d]) {
      const got = W.trailWeightAt(50, side);
      assert.ok(Math.abs(got - w) <= within, 'd = ' + side + ' gives ' + got);
    }
  }
});

test('Story 125 AC18: a full forest over 400 chunks of dry flat land averages 8.96 pines a chunk within 15%', () => {
  const { W, build } = scatterLab();
  W.registerGenerator('full-forest', kindLand(() => 5, { forest: 1 }));
  W.activatePlace({ generator: 'full-forest' });
  let pines = 0;

  for (let cx = 0; cx < 20; cx++) {
    for (let cz = 0; cz < 20; cz++) pines += build(cx, cz).things.filter((t) => t.kind === 'pine').length;
  }

  const mean = pines / 400;
  assert.ok(Math.abs(mean - 8.96) <= 8.96 * 0.15, 'mean pines per chunk is ' + mean);
});

// The real hub record on the real land.
function loadHub() {
  const code = ['regions.js', 'world.js', 'places.js'].map((f) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8')).join('\n');
  const sandbox = { Math, Map, Set, Array, Float32Array, Uint16Array, console, __WORLD_MATH_ONLY__: true };
  vm.runInNewContext(code + '\nthis.__W = { activatePlace, trailWeightAt, validatePlaceTerrain, hub: PLACES.find((r) => r.id === "hub") };', sandbox);
  return sandbox.__W;
}

test("Story 125: the hub's eight paths weigh the same as before the story and pass the 64-segment check", () => {
  const W = loadHub();
  const trails = W.hub.terrain.trails;
  W.activatePlace(W.hub.terrain);

  for (const [x, z, w] of [[64, -12, 0.3715], [55, -72, 0.5819], [61.5, 65, 0.6768], [41.5, 61, 0.5953], [-8.5, 38.5, 0.4233],
    [-78, -11.5, 0.5795], [-65.5, -78.5, 0.4243], [24, 3.5, 0.6497], [-30, 20, 0]]) {
    assert.ok(Math.abs(W.trailWeightAt(x, z) - w) <= 0.001, x + ', ' + z + ' weighs ' + W.trailWeightAt(x, z));
  }
  assert.ok(W.trailWeightAt(26, -3) > 0.85, 'the Sunlit Ruins footpath');
  assert.equal(W.trailWeightAt(130, 130), 0, 'far from every path');
  assert.equal(trails.length, 8);
  assert.equal(trails.reduce((n, t) => n + t.length - 1, 0), 27);
  const length = trails.reduce((sum, t) => sum + t.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - t[i][0], p[1] - t[i][1]), 0), 0);
  assert.ok(Math.abs(length - 523.944) < 0.001, 'length ' + length);
  assert.deepEqual([...W.validatePlaceTerrain(W.hub)], []);
});

test('Story 125: a place with no paths weighs 0 everywhere, and a path far past 135 m still counts', () => {
  const W = loadMath(false);
  W.activatePlace({ generator: 'archipelago-v1' });
  for (const [x, z] of [[0, 0], ...points(200, 500, 7)]) assert.equal(W.trailWeightAt(x, z), 0);

  W.activatePlace({ generator: 'archipelago-v1', trails: [[[400, 300], [420, 300]]] });

  assert.equal(W.trailWeightAt(410, 300), 1);
});

test('Story 125: the box around the paths changes no weight, out to 4 past every end and side', () => {
  const W = loadMath(false);
  W.activatePlace({ generator: 'archipelago-v1', trails: [[[-10, -5], [10, 5]], [[20, 8], [20, 8]]] });
  const toSegment = (x, z, ax, az, bx, bz) => {
    const len = (bx - ax) ** 2 + (bz - az) ** 2;
    const k = len ? Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / len)) : 0;
    return Math.hypot(x - ax - (bx - ax) * k, z - az - (bz - az) * k);
  };
  let painted = 0;

  for (let x = -16; x <= 26; x += 0.5) {
    for (let z = -11; z <= 14; z += 0.5) {
      const d = Math.min(toSegment(x, z, -10, -5, 10, 5), toSegment(x, z, 20, 8, 20, 8));
      const k = Math.min(1, Math.max(0, (3.8 - d) / 2.35));
      assert.ok(Math.abs(W.trailWeightAt(x, z) - k * k * (3 - 2 * k)) < 1e-9, x + ', ' + z);
      if (k > 0) painted++;
    }
  }
  assert.ok(painted > 0);
  for (const [x, z] of [[-13.7, -5], [23.7, 8], [-10, -8.7], [20, 11.7]]) assert.ok(W.trailWeightAt(x, z) > 0, x + ', ' + z);
});

const PATH_PLACE = { generator: 'archipelago-v1', trails: [[[0, 0], [20, 0]]] };

test('Story 125: paths go with their place, to a place without any and on deactivatePlace', () => {
  const W = loadMath(false);
  for (const leave of [() => W.activatePlace({ generator: 'archipelago-v1' }), () => W.deactivatePlace()]) {
    W.activatePlace(PATH_PLACE);
    assert.equal(W.trailWeightAt(10, 0), 1);

    leave();

    assert.equal(W.trailWeightAt(10, 0), 0);
  }
});

test('Story 125: an anchor does not move the paths', () => {
  const W = loadMath(false);

  W.activatePlace({ ...PATH_PLACE, anchor: { x: 100, z: 50 } });

  assert.equal(W.trailWeightAt(10, 0), 1);
  assert.equal(W.trailWeightAt(-90, -50), 0);
});

test('Story 125: clearings go with their place, and an anchor does not move them', () => {
  const { W, build } = scatterLab();
  W.registerGenerator('flat', kindLand(() => 5, { forest: 1 }));

  W.activatePlace({ generator: 'flat', anchor: { x: 100, z: 50 }, landmarks: clearingOver(2, 2) });
  assert.deepEqual(build(2, 2).things, [], 'the clearing covers the chunk, anchor or not');

  W.activatePlace({ generator: 'flat', anchor: { x: 100, z: 50 } });
  assert.ok(build(2, 2).things.length > 0, 'the next place has no clearing there');
});

test('Story 125: groundIn and the start check leave the active paths and clearings as they were', () => {
  const { W, build } = scatterLab();
  W.registerGenerator('flat', kindLand(() => 5, { forest: 1 }));
  W.registerGenerator('boom', { params: {}, heightAt: () => { throw new Error('boom'); }, climateAt: GEN_A.climateAt });
  W.activatePlace({ generator: 'flat', trails: [[[0, 0], [20, 0]]], landmarks: clearingOver(2, 2) });
  const other = { generator: 'flat', spawn: { x: 0, z: 0 }, trails: [[[500, 500], [520, 500]]], landmarks: clearingOver(3, 3) };
  const same = (label) => {
    assert.equal(W.trailWeightAt(10, 0), 1, label);
    assert.equal(W.trailWeightAt(510, 500), 0, label);
    assert.deepEqual(build(2, 2).things, [], label);
    assert.ok(build(3, 3).things.length > 0, label);
  };

  W.groundIn(other, 0, 0);
  same('after groundIn');
  assert.deepEqual([...W.validatePlaceTerrain({ id: 'w', built: true, terrain: other })], []);
  same('after the start check');
  assert.throws(() => W.groundIn({ ...other, generator: 'boom' }, 0, 0), /boom/);
  same('after groundIn on a generator that throws');
});

test('Story 125: the start check reports a broken trails value by field, throws nothing and keeps the active paths', () => {
  const W = loadV();
  W.activatePlace(PATH_PLACE);

  expectOne(W, rec({ trails: 5 }), 'terrain.trails', 'list', 'trails is 5');
  expectOne(W, rec({ trails: [null] }), 'terrain.trails[0]', '2 points', 'trails is [null]');
  W.validatePlaceTerrain(rec({ trails: [[[500, 500], [520, 500]]] }));

  assert.equal(W.trailWeightAt(10, 0), 1);
  assert.equal(W.trailWeightAt(510, 500), 0);
});

test('Story 125: after deactivatePlace a chunk is built as if no clearing had ever been active', () => {
  const fresh = scatterLab();
  const used = scatterLab();
  used.W.activatePlace({ generator: 'archipelago-v1', landmarks: clearingOver(1, 1) });
  assert.deepEqual(used.build(1, 1).things, [], 'the clearing covers the chunk');

  used.W.deactivatePlace();

  const want = fresh.build(1, 1).things;
  assert.ok(want.length > 0, 'the default land has things on this chunk');
  assert.deepEqual(used.build(1, 1).things, want);
});

test('Story 125: the ground on a path is coloured, and no grass grows on it', () => {
  const { W, build } = scatterLab();
  W.registerGenerator('lawn', kindLand(() => 5, { meadow: 1 }));
  const z = 4 * 32;
  W.activatePlace({ generator: 'lawn' });
  const bare = build(4, 4);
  const before = bare.ground.geometry.attributes.color.array.slice();
  W.activatePlace({ generator: 'lawn', trails: [[[4 * 32 - 22, z], [4 * 32 + 22, z]]] });
  const path = build(4, 4);
  const pos = path.ground.geometry.attributes.position;
  const after = path.ground.geometry.attributes.color.array;

  let on = 0;
  for (let i = 0; i < pos.count; i++) {
    const d = Math.abs(pos.getZ(i) + path.ground.position.z - z);
    const changed = [0, 1, 2].some((k) => after[i * 3 + k] !== before[i * 3 + k]);
    if (d < 2) { on++; assert.ok(changed, 'vertex ' + i + ' on the path is coloured'); }
    if (d > 4) assert.ok(!changed, 'vertex ' + i + ' off the path is as before');
  }
  assert.ok(on > 0, 'the ground has vertices on the path');
  assert.ok(bare.grass.some((g) => Math.abs(g.z - z) < 2.5), 'grass grows there without the path');
  assert.ok(path.grass.length > 0, 'grass grows beside the path');
  for (const g of path.grass) assert.ok(Math.abs(g.z - z) > 2.5, 'grass at ' + g.x + ', ' + g.z);
});

test('Story 125: the same chunk with paths and clearings built twice gives identical prop lists', () => {
  const { W, build } = scatterLab();
  W.registerGenerator('flat', kindLand(() => 5, { forest: 0.6, meadow: 0.4 }));
  W.activatePlace({ generator: 'flat', trails: [[[64, 90], [110, 100]]], landmarks: [{ id: 'post', x: 96, z: 96, clear: 8 }] });
  const read = () => {
    const { things, colliders } = build(3, 3);
    return JSON.parse(JSON.stringify({ things, colliders }));
  };

  const first = read();

  assert.ok(first.things.length > 0);
  assert.deepEqual(read(), first);
});

test('Story 125: the deep-frozen hub activates and is left unchanged', () => {
  const W = loadHub();
  const deepFreeze = (o) => {
    if (o && typeof o === 'object') Object.values(o).forEach(deepFreeze);
    return Object.freeze(o);
  };
  const copy = JSON.stringify(W.hub);

  W.activatePlace(deepFreeze(W.hub).terrain);

  assert.equal(JSON.stringify(W.hub), copy);
});

// ---------- Story 127: grass and flowers respect clearings (GDD Rule 7, Grass and flowers) ----------

// Loads the real regions.js too, as the page does, without the landmark meshes the mock THREE cannot build.
const withRegions = {
  readFileSync: (url, enc) => (String(url).endsWith('/world.js')
    ? fs.readFileSync(REGIONS_URL, 'utf8') + '\nRegions.buildWorldLandmarks = undefined;\n' : '') + fs.readFileSync(url, enc),
};

// The full game world, and a way to build one chunk and read its grass, flowers and props.
function grassLab(quality = 'high', files) {
  const W = loadFull(files);
  W.setQuality(quality);
  // The mock matrix drops the turn, so keep it in an unused element to compare it too.
  const object3d = Object.getPrototypeOf(Object.getPrototypeOf(W.scene));
  const update = object3d.updateMatrix;
  object3d.updateMatrix = function () {
    update.call(this);
    this.matrix.elements[1] = this.rotation.y || 0;
  };
  const read = (mesh) => Array.from({ length: mesh.count }, (_, i) => {
    const m = mesh.instanceMatrix.array, c = mesh.instanceColor ? mesh.instanceColor.array : [];
    return { x: m[i * 16 + 12], y: m[i * 16 + 13], z: m[i * 16 + 14], turn: m[i * 16 + 1], sx: m[i * 16], sy: m[i * 16 + 5], colour: [...c.slice(i * 3, i * 3 + 3)] };
  });
  const build = (cx, cz) => {
    W.chunks.clear();
    W.updateChunks(cx * 32, cz * 32);
    const chunk = W.chunks.get(W.chunkKey(cx, cz));
    assert.ok(chunk, 'chunk ' + cx + ',' + cz + ' was built');
    const isGrass = (m) => m.material.name === 'grassShaderMat';
    // Grass and flowers share a material; the grass mesh is added first and has its own geometry.
    const [first, second] = chunk.grassMeshes;
    assert.ok(chunk.grassMeshes.every(isGrass));
    return {
      meshes: chunk.grassMeshes.length,
      grass: first ? read(first) : [],
      flowers: second ? read(second) : [],
      props: chunk.meshes.filter((m) => m.isInstancedMesh && !chunk.grassMeshes.includes(m)).flatMap(read),
    };
  };
  return { W, build };
}

const LAWN = kindLand(() => 5, { meadow: 1 });
const here = (list, p) => list.some((q) => q.x === p.x && q.z === p.z);

test('Story 127 AC31 limits: height, desert, snow and slope limits hold on both sides for grass and flowers', () => {
  const { W, build } = grassLab();
  // The high strip past the chunk's east edge makes it count as dry land without reaching any plant.
  const flat = (h, climate = {}) => kindLand((x) => (x >= 80 ? 5 : h), { meadow: 1, ...climate });
  const plane = (ny) => kindLand((x) => 6 + Math.sqrt(1 / (ny * ny) - 1) * (x - 64), { meadow: 1 });
  const rows = [
    // label, land, grass grows, flowers grow
    ['height 0.95', flat(0.95), false, false], ['height 0.96', flat(0.96), true, false],
    ['height 1.2', flat(1.2), true, false], ['height 1.21', flat(1.21), true, true],
    ['height 12.5', flat(12.5), true, true], ['height 12.51', flat(12.51), true, false],
    ['height 13.5', flat(13.5), true, false], ['height 13.51', flat(13.51), false, false],
    ['desert 0.45', flat(5, { desert: 0.45 }), true, true], ['desert 0.46', flat(5, { desert: 0.46 }), true, false],
    ['desert 0.55', flat(5, { desert: 0.55 }), true, false], ['desert 0.56', flat(5, { desert: 0.56 }), false, false],
    ['snow 0.55', flat(5, { snow: 0.55 }), true, true], ['snow 0.56', flat(5, { snow: 0.56 }), true, false],
    ['snow 0.68', flat(5, { snow: 0.68 }), true, false], ['snow 0.69', flat(5, { snow: 0.69 }), false, false],
    ['n.y 0.719', plane(0.719), false, false], ['n.y 0.721', plane(0.721), true, false],
    ['n.y 0.73', plane(0.73), true, false],
    ['n.y 0.839', plane(0.839), true, false], ['n.y 0.841', plane(0.841), true, true],
  ];
  for (const [label, land, grass, flowers] of rows) {
    W.registerGenerator(label, land);
    W.activatePlace({ generator: label });
    const got = build(2, 2);
    assert.equal(got.grass.length > 0, grass, 'grass at ' + label);
    assert.equal(got.flowers.length > 0, flowers, 'flowers at ' + label);
  }
});

test('Story 127 AC31 limits: a blade stands at path weight 0.40 and not at 0.41, a flower at 0.35 and not above', () => {
  const { W, build } = grassLab();
  W.registerGenerator('lawn', LAWN);
  W.activatePlace({ generator: 'lawn' });
  const bare = build(2, 2);
  for (const [kind, limit] of [['grass', 0.40], ['flowers', 0.35]]) {
    const p = bare[kind][0];
    for (const [w, stands] of [[limit - 0.0001, true], [limit + 0.0001, false], [limit + 0.01, false]]) {
      // The weight is smoothstep(3.8, 1.45, d); bisect for its k, then lay a path that far from the plant.
      let lo = 0, hi = 1;
      for (let i = 0; i < 50; i++) {
        const k = (lo + hi) / 2;
        if (k * k * (3 - 2 * k) < w) lo = k; else hi = k;
      }
      const z = p.z + 3.8 - 2.35 * lo;
      W.activatePlace({ generator: 'lawn', trails: [[[p.x - 10, z], [p.x + 10, z]]] });
      assert.ok(Math.abs(W.trailWeightAt(p.x, p.z) - w) < 0.00005, 'the path weighs ' + w);
      assert.equal(here(build(2, 2)[kind], p), stands, kind + ' at path weight ' + w);
    }
  }
});

const AROUND = [[0, 0], [0, 1], [1, 0], [1, 1]]; // the chunks round (20, 20), the first one over the origin

function aroundOf(build) {
  const all = { grass: [], flowers: [], props: [] };
  for (const [cx, cz] of AROUND) {
    const got = build(cx, cz);
    for (const k of Object.keys(all)) all[k].push(...got[k]);
  }
  return all;
}

const from = (x, z) => (p) => Math.hypot(p.x - x, p.z - z);

test('Story 127 AC31 clearings: grass and flowers keep out of a landmark and may grow at the origin', () => {
  const { W, build } = grassLab('high', withRegions);
  W.registerGenerator('lawn', kindLand(() => 5, { forest: 0.5, meadow: 0.5 }));
  W.activatePlace({ generator: 'lawn', landmarks: [{ id: 'a', x: 20, z: 20, clear: 6 }] });

  const got = aroundOf(build);

  for (const kind of ['grass', 'flowers']) {
    const d = got[kind].map(from(20, 20));
    assert.ok(d.every((v) => v >= 6 - 1e-4), 'no ' + kind + ' within 6');
    assert.ok(d.some((v) => v < 7), kind + ' just outside');
    assert.ok(got[kind].some((p) => from(0, 0)(p) < 7.8), kind + ' at the origin');
  }
});

test('Story 127 AC31 clearings: grassClear lets grass up to it, props keep clear, and each landmark is obeyed', () => {
  const { W, build } = grassLab();
  // A forest weight of 7 puts a pine on nearly every candidate spot, so a clearing that leaked would show.
  W.registerGenerator('lawn', kindLand(() => 5, { forest: 7 }));
  W.activatePlace({ generator: 'lawn' });
  const bare = aroundOf(build);
  assert.ok(bare.props.some((p) => from(20, 20)(p) < 6), 'props stand by a when bare');
  assert.ok(bare.props.some((p) => from(4, 4)(p) < 8), 'props stand by b when bare');
  W.activatePlace({ generator: 'lawn', landmarks: [{ id: 'a', x: 20, z: 20, clear: 6, grassClear: 3 }, { id: 'b', x: 4, z: 4, clear: 8 }] });

  const got = aroundOf(build);

  for (const kind of ['grass', 'flowers']) {
    const a = got[kind].map(from(20, 20));
    assert.ok(a.every((v) => v >= 3 - 1e-4), 'no ' + kind + ' within 3');
    assert.ok(a.some((v) => v < 4) && a.some((v) => v > 5 && v < 6), kind + ' grows from 3 to 6');
    const b = got[kind].map(from(4, 4));
    assert.ok(b.every((v) => v >= 8 - 1e-4) && b.some((v) => v < 9), kind + ' keeps the other clear');
  }
  assert.ok(got.props.every((p) => from(20, 20)(p) >= 6 - 1e-4 && from(4, 4)(p) >= 8 - 1e-4), 'props keep clear');
});

test('Story 127 AC31 clearings: the grass circles survive groundIn, the start check and an anchor, and go on deactivatePlace', () => {
  const { W, build } = grassLab();
  W.registerGenerator('lawn', LAWN);
  const place = { generator: 'lawn', landmarks: [{ id: 'a', x: 64, z: 64, clear: 12, grassClear: 5 }] };
  W.activatePlace(place);
  const want = build(2, 2).grass;
  assert.ok(want.every((p) => from(64, 64)(p) >= 5 - 1e-4) && want.some((p) => from(64, 64)(p) < 6));

  const other = { generator: 'lawn', spawn: { x: 0, z: 0 }, landmarks: [{ id: 'b', x: 64, z: 64, clear: 40 }] };
  W.groundIn(other, 0, 0);
  assert.deepEqual(build(2, 2).grass, want, 'after groundIn');
  assert.deepEqual([...W.validatePlaceTerrain({ id: 'w', built: true, terrain: other })], []);
  assert.deepEqual(build(2, 2).grass, want, 'after the start check');
  W.activatePlace({ ...place, anchor: { x: 100, z: 50 } });
  assert.deepEqual(build(2, 2).grass.map((p) => [p.x, p.z]), want.map((p) => [p.x, p.z]), 'anchored');

  const unused = grassLab();
  const dry = CHUNKS.find(([cx, cz]) => unused.build(cx, cz).grass.length > 0);
  assert.ok(dry, 'the default land has grass somewhere');
  W.activatePlace({ generator: 'archipelago-v1', landmarks: clearingOver(...dry) });
  assert.equal(build(...dry).grass.length, 0);
  W.deactivatePlace();
  assert.deepEqual(build(...dry).grass, unused.build(...dry).grass, 'after deactivatePlace');
});

test("Story 127 AC31 the hub: on High its four clearings hold 161, 234, 298 and 217 tufts, none inside a grassClear", () => {
  const { W, build } = grassLab('high', withRegions);
  const hub = loadHub().hub.terrain;
  W.activatePlace(hub);
  const rows = [['star-sanctuary', 7.8, 161], ['sun-dial-obelisk', 3.6, 234], ['great-tree', 3.4, 298], ['tidecallers-arch', 4.4, 217]];
  const counts = [];

  for (const [id, grassClear] of rows) {
    const l = hub.landmarks.find((m) => m.id === id);
    assert.equal(l.grassClear, grassClear, id);
    const at = (v) => Math.floor((v + 16) / 32);
    const grass = [], flowers = [];
    for (let cx = at(l.x - l.clear); cx <= at(l.x + l.clear); cx++) {
      for (let cz = at(l.z - l.clear); cz <= at(l.z + l.clear); cz++) {
        const got = build(cx, cz);
        grass.push(...got.grass);
        flowers.push(...got.flowers);
      }
    }
    assert.ok([...grass, ...flowers].every((p) => from(l.x, l.z)(p) >= grassClear - 1e-4), id + ' has a plant inside grassClear');
    counts.push(grass.filter((p) => from(l.x, l.z)(p) < l.clear).length);
  }

  assert.deepEqual(counts, rows.map((r) => r[2]));
});

test('Story 127 AC31 counts: water has no grass mesh, a rebuild is identical, and the caps hold at each quality', () => {
  for (const [quality, grid, cap] of [['high', 36, 72], ['balanced', 25, 36], ['fast', 14, 16]]) {
    const { W, build } = grassLab(quality);
    W.registerGenerator('sea', kindLand(() => -3, { meadow: 1 }));
    W.registerGenerator('lawn', LAWN);
    W.activatePlace({ generator: 'sea' });
    assert.equal(build(2, 2).meshes, 0, quality);

    W.activatePlace({ generator: 'lawn' });
    const first = build(2, 2);

    assert.equal(first.grass.length, grid * grid, quality + ' grass reaches its cap and no more');
    assert.equal(first.flowers.length, cap, quality + ' flowers reach their cap and no more');
    const again = build(2, 2);
    assert.deepEqual(again.grass, first.grass, quality);
    assert.deepEqual(again.flowers, first.flowers, quality);
  }
});

test('Paths: trailWeightAt gives the same numbers as checking every segment, and 0 with no paths', () => {
  const W = loadMath(false);
  // long pieces that cross many squares, short ones, a zero-length one and negative coordinates
  const trails = [
    [[-90, -70], [85, 60], [85, -40]], [[-60, 55], [70, -65]], [[0, 0], [0, 3]], [[20, 20], [20, 20]],
    [[-33, -5], [-33.5, -41], [12, -41]],
  ];
  const smooth = (a, b, v) => {
    const k = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return k * k * (3 - 2 * k);
  };
  const plain = (x, z) => {
    let best = Infinity;
    for (const pts of trails) {
      for (let i = 1; i < pts.length; i++) {
        const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
        const abx = bx - ax, abz = bz - az, len = abx * abx + abz * abz;
        const k = len > 1e-6 ? Math.min(1, Math.max(0, ((x - ax) * abx + (z - az) * abz) / len)) : 0;
        const dx = x - (ax + abx * k), dz = z - (az + abz * k);
        best = Math.min(best, dx * dx + dz * dz);
      }
    }
    return best > 16 ? 0 : smooth(3.8, 1.45, Math.sqrt(best));
  };
  W.activatePlace({ generator: 'archipelago-v1', trails });
  let wrong = 0, inside = 0;
  // the box is -94..89 by -74..64; this runs past every side and lands on every edge
  for (let x = -102; x <= 97; x += 0.5) {
    for (let z = -82; z <= 72; z += 0.5) {
      const want = plain(x, z);
      if (want > 0) inside++;
      if (W.trailWeightAt(x, z) !== want) wrong++;
    }
  }
  assert.equal(wrong, 0);
  assert.ok(inside > 1000, `only ${inside} points near a path`);
  W.activatePlace({ generator: 'archipelago-v1' });
  assert.equal(W.trailWeightAt(0, 0), 0);
});
