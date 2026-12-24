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
const NEW_API = 'activatePlace, deactivatePlace, registerGenerator, chunks, chunkKey';

function loadMath(withRegions) {
  let code = fs.readFileSync(WORLD_URL, 'utf8');
  if (withRegions) code = fs.readFileSync(REGIONS_URL, 'utf8') + '\n' + code;
  const sandbox = { Math, Map, Set, Array, Float32Array, Uint16Array, console, __WORLD_MATH_ONLY__: true };
  vm.runInNewContext(
    code + '\nthis.__W = { heightAt, climateAt, surfaceAt, terrainNormalAt, getNearbyColliders, validatePlaceTerrain, ' + NEW_API + ' };',
    sandbox
  );
  return sandbox.__W;
}

// FULL: reuse the mock-THREE loader from world-math.test.mjs by slicing its source (that file runs its
// tests on import and exports nothing), and widen its export line with the new API. Every text it relies
// on is asserted, so a reorganised world-math.test.mjs fails here by name instead of loading garbage.
function loadFull() {
  const src = fs.readFileSync(new URL('./world-math.test.mjs', import.meta.url), 'utf8');
  const from = src.indexOf('function makeMockThree');
  const to = src.indexOf("test('heightAt is deterministic");
  assert.ok(from >= 0 && to > from, 'world-math.test.mjs no longer has makeMockThree before its first heightAt test');
  const rewire = (s, a, b) => {
    assert.ok(s.includes(a), 'world-math.test.mjs no longer has: ' + a);
    return s.replace(a, b);
  };
  let body = rewire(src.slice(from, to), "new URL('../world.js', import.meta.url)", 'new URL(' + JSON.stringify(WORLD_URL.href) + ')');
  body = rewire(body, 'waterSpot, chunks };', 'waterSpot, chunks, ' + NEW_API + ' };');
  return new Function('fs', 'vm', 'URL', body + '\nreturn loadFullWorldWithMocks();')(fs, vm, URL).W;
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
