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
    code + '\nthis.__W = { heightAt, climateAt, surfaceAt, terrainNormalAt, getNearbyColliders, ' + NEW_API + ' };',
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
