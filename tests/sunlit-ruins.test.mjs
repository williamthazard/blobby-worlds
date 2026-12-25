// Story 131 tests: the Sunlit Ruins land, meadow-isle-v1 (GDD sunlit-ruins.md, Rule 1, F1, AC 1 and 2).
// Two vm contexts, as in places.test.mjs: one for the records (music-keys.js, worlddef.js, hub.js,
// places.js), one for the land (regions.js, world.js, sunlit-ruins.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src = (name) => fs.readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

function load(files, exports) {
  const sandbox = { Math, Map, Set, Array, Object, Number, Float32Array, Uint16Array, console, __WORLD_MATH_ONLY__: true };
  vm.runInNewContext(files.map(src).join('\n') + `\nthis.__all = { ${exports} };`, sandbox);
  return sandbox.__all;
}
const TERRAIN_API = 'heightAt, climateAt, surfaceAt, groundIn, validatePlaceTerrain, activatePlace';

const { WorldDef: WD, HubGates: HG, PLACES: VM_PLACES } =
  load(['music-keys.js', 'worlddef.js', 'hub.js', 'places.js'], 'WorldDef, HubGates, PLACES');
const T = load(['regions.js', 'world.js', 'sunlit-ruins.js'], TERRAIN_API);
// JSON round-trip: vm-realm arrays and objects would fail deepStrictEqual.
const clone = (v) => JSON.parse(JSON.stringify(v));
const PLACES = clone(VM_PLACES);
const RUINS = PLACES.find((r) => r.id === 'sunlit-ruins');
const P = RUINS.terrain.params;

// The island is the active place for every test in this file (node runs each file in its own process).
T.activatePlace(RUINS.terrain);

// A copy of the shipped record marked built, with one change made to it.
function builtCopy(change = () => {}) {
  const copy = clone(RUINS);
  copy.built = true;
  change(copy);
  return copy;
}
const fieldsOf = (record) => [...T.validatePlaceTerrain(record)].map((e) => e.field);

// Every point of a 2 m grid out to 250 m.
function sample(fn) {
  for (let x = -250; x <= 250; x += 2) {
    for (let z = -250; z <= 250; z += 2) fn(x, z, T.heightAt(x, z));
  }
}

test('AC 1: sampled every 2 m out to 250 m, every height is between -9.0 and 7.0', () => {
  let low = Infinity, high = -Infinity;
  sample((x, z, h) => {
    assert.ok(Number.isFinite(h), `height at ${x},${z} is ${h}`);
    low = Math.min(low, h);
    high = Math.max(high, h);
  });
  assert.ok(low >= -9.0, `lowest ${low}`);
  assert.ok(high <= 7.0, `highest ${high}`);
});

test('AC 1: no height within 165 m of the middle is below 2.0', () => {
  let low = Infinity;
  sample((x, z, h) => {
    if (Math.hypot(x, z) <= 165) low = Math.min(low, h);
  });
  assert.ok(low >= 2.0, `lowest ${low}`);
});

test('AC 1: arrival (0, 166) and the home gate (0, 174) are both 4.5 and read grass', () => {
  for (const z of [166, 174]) {
    assert.equal(T.heightAt(0, z), 4.5, `height at z ${z}`);
    assert.equal(T.surfaceAt(0, z), 'grass', `surface at z ${z}`);
  }
});

// These heights are worked out from the design's formula apart from the code; never copy them from a run.
function assertHeights(terrain, fixed) {
  for (const [x, z, want] of fixed) {
    const got = T.groundIn(terrain, x, z).height;
    assert.ok(Math.abs(got - want) <= 0.001, `at ${x},${z}: ${got}, want ${want}`);
  }
}

test('F1: the height at nine fixed points matches the design within 0.001', () => {
  assertHeights(RUINS.terrain, [
    [60, 40, 5.402], [-90, 70, 4.871], [22, 100, 4.287], [10, 190, 1.938], [130, -130, 6.235], [-185, 20, 2.138],
    [0, -20, 4.185], [0, -100, 4.908], [24, 196, -4.338], // the avenue stops at the obelisk, and at its south end
  ]);
});

test('F1: with other values in the record the land follows every one of them', () => {
  const params = { radius: 150, avenue: 100, land: 6, hills: 4, wobble: 16, sea: 12, flat: 8 };
  assertHeights({ ...RUINS.terrain, params }, [
    [0, 50, 6], [12, 60, 6.216], [0, 125, 8.691], [60, -40, 7.36], [110, 105, -2.219], [-150, 10, -8.339], [220, 0, -12],
  ]);
});

// The last three are places where today's Regions overlay changes land or climate.
const POINTS = [[0, 0], [0, 166], [22, 100], [-185, 20], [240, 240], [70, -10], [-86, -14], [-68, -88]];

test('Climate: meadow is 1 and desert, snow and forest are 0, with or without an out object', () => {
  const meadow = { desert: 0, snow: 0, forest: 0, meadow: 1 };
  for (const [x, z] of POINTS) {
    const out = { desert: 9, snow: 9, forest: 9, meadow: 9 };
    assert.equal(T.climateAt(x, z, out), out);
    assert.deepEqual(out, meadow, `at ${x},${z}`);
    assert.deepEqual(clone(T.climateAt(x, z)), meadow, `no out at ${x},${z}`);
  }
});

test('Climate: land and climate stay the same with the Regions overlay taken away', () => {
  const bare = load(['world.js', 'sunlit-ruins.js'], TERRAIN_API);
  bare.activatePlace(RUINS.terrain);
  for (const [x, z] of POINTS) {
    assert.equal(bare.heightAt(x, z), T.heightAt(x, z), `height at ${x},${z}`);
    assert.deepEqual(clone(bare.climateAt(x, z)), clone(T.climateAt(x, z)), `climate at ${x},${z}`);
  }
});

test('AC 2: a copy marked built gets no errors from either half of the start check', () => {
  const copy = builtCopy();
  const hub = PLACES.find((r) => r.kind === 'hub');
  assert.deepEqual(clone(WD.check([hub, copy]).errors), []);
  assert.deepEqual(clone(T.validatePlaceTerrain(copy)), []);
});

test('AC 2: radius 241 is rejected naming radius', () => {
  assert.deepEqual(fieldsOf(builtCopy((c) => { c.terrain.params.radius = 241; })), ['terrain.params.radius']);
});

test('AC 2: a record with no avenue is rejected naming avenue', () => {
  assert.deepEqual(fieldsOf(builtCopy((c) => { delete c.terrain.params.avenue; })), ['terrain.params.avenue']);
});

test('Ranges: each F1 parameter passes at both ends of its range and is rejected just outside', () => {
  const ranges = {
    radius: [80, 240], avenue: [60, 220], land: [2, 8], hills: [0, 5], wobble: [0, 20], sea: [4, 16], flat: [6, 24],
  };
  assert.deepEqual(Object.keys(P).sort(), Object.keys(ranges).sort());
  for (const [name, [min, max]] of Object.entries(ranges)) {
    const field = `terrain.params.${name}`;
    for (const [value, rejected] of [[min, false], [max, false], [min - 0.01, true], [max + 0.01, true]]) {
      const fields = fieldsOf(builtCopy((c) => { c.terrain.params[name] = value; }));
      assert.equal(fields.includes(field), rejected, `${name} ${value}`);
    }
  }
});

test('Record: arrival is (0, 166), first-stone is at (-4, 150) with clear 3.5, and totems.total is 16', () => {
  assert.deepEqual(RUINS.terrain.spawn, { x: 0, z: 166 });
  const stone = RUINS.terrain.landmarks.find((l) => l.id === 'first-stone');
  assert.deepEqual(stone, { id: 'first-stone', x: -4, z: 150, clear: 3.5 });
  assert.equal(RUINS.totems.total, 16);
});

test("F1 boundaries: the shipped land - hills is at least 1.2 (no inland ponds) and radius at least 196 (dry home gate)", () => {
  assert.ok(P.land - P.hills >= 1.2);
  assert.ok(P.radius >= 196);
});

test('World & terrain Rule 2: two calls at the same point give the same height', () => {
  for (const [x, z] of POINTS) assert.equal(T.heightAt(x, z), T.heightAt(x, z), `at ${x},${z}`);
});

test('Nothing opens early: the shipped record is not built and its gate still reads Coming soon', () => {
  assert.equal(RUINS.built, false);
  assert.equal(HG.gateState('sunlit-ruins', PLACES, {}, new Set(), {}), 'comingSoon');
});
