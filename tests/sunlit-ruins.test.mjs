// Sunlit Ruins tests (GDD sunlit-ruins.md). Story 131: the land, meadow-isle-v1 (Rule 1, F1, AC 1 and 2).
// Story 134: the fourteen stone roads (further down, with a third vm context of its own).
// Story 131 uses two vm contexts, as in places.test.mjs: one for the records (music-keys.js, worlddef.js,
// hub.js, places.js), one for the land (regions.js, world.js, sunlit-ruins.js).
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

test("Story 139 F7: the shipped current is inside its ranges, beats the relic's swim and never touches the beach", () => {
  const R = load(['regions.js', 'world.js', 'sunlit-ruins.js'], 'SunlitRuins').SunlitRuins.RULES;
  assert.ok(Object.isFrozen(R));
  assert.ok(R.sea_edge_m >= 230 && R.sea_edge_m <= 280, `sea_edge_m ${R.sea_edge_m}`);
  assert.ok(R.sea_edge_m >= P.radius + P.wobble + 22, `sea_edge_m ${R.sea_edge_m}`);
  assert.ok(R.current_gain >= 0.3 && R.current_gain <= 1, `current_gain ${R.current_gain}`);
  assert.ok(R.current_max > 8.75 && R.current_max >= 9 && R.current_max <= 12, `current_max ${R.current_max}`);
  assert.equal(R.soft_landing_m, 3);
  assert.equal(R.sea_edge_m + R.pull_felt / R.current_gain, 236, 'foam, sound and line go by 236 m');
});

test('Nothing opens early: the shipped record is not built and its gate still reads Coming soon', () => {
  assert.equal(RUINS.built, false);
  assert.equal(HG.gateState('sunlit-ruins', PLACES, {}, new Set(), {}), 'comingSoon');
});

// ---------- Story 134: the fourteen stone roads (GDD Rules 3, 5, 6, 7, F2, F3, F5) ----------
// A third context, loaded as the game loads it: the record with its roads, the real land, solid shapes
// and mover. Every expected number below is typed from the design, never read from SunlitRuins.

const G = vm.createContext({
  console, __WORLD_MATH_ONLY__: true, performance: { now: () => 0 }, Shaders: { waterHeightAt: () => 0 },
});
vm.runInContext('const Math = globalThis.Math;\n' + [
  'vendor/three.min.js', 'music-keys.js', 'worlddef.js', 'places.js', 'hub.js', 'regions.js', 'world.js', 'sunlit-ruins.js', 'physics.js',
].map(src).join('\n') + `
camera = new THREE.PerspectiveCamera(); // world.js declares it
this.G = { heightAt, activatePlace, getNearbyColliders, setColliderGroup, validatePlaceTerrain, WorldDef, PLACES, Physics, THREE, SunlitRuins };`, G);
const game = G.G;
const Ph = game.Physics;
const P1 = Ph.P;
const ISLAND = game.PLACES.find((r) => r.id === 'sunlit-ruins');
const MERGED = clone(ISLAND);
const H = (p) => game.heightAt(p.x, p.z);
game.activatePlace(ISLAND.terrain); // H reads the island's land from here on

// Rule 6: name, stair x and z, direction x and z, stones.
const TABLE = [
  ['first-stone', -10, 150, 1, 0, 1], ['colonnade-walk', -14, 124, 0, -1, 2], ['garden-walk', 44, 100, 1, 0.3, 3],
  ['south-walk', -46, 92, -1, 0.5, 3], ['east-arcade', 28, 14, 1, -0.2, 3], ['west-arcade', -30, -8, -1, 0, 3],
  ['high-road', 20, -54, 0.6, -0.8, 4], ['long-road', -20, -58, -0.6, -0.8, 5], ['shore-road', 120, -34, 0.3, -1, 4],
  ['star-walk', -112, -56, -0.5, -0.9, 4], ['moon-road', 86, -104, -0.6, -0.8, 4], ['cliff-walk', 132, 44, 0.1, 1, 5],
  ['hidden-road', -96, 36, -1, 0.35, 2], ['lost-road', -78, -134, 1, -0.1, 3],
];
const TOTEMS = [[14, 132], [-124, 88], [96, 46], [76, -28], [4, -156]];
const SECRETS = [[152, 0], [86, 132], [112, -118], [-84, 134], [-156, -16]];
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const range = (from, to, step) => Array.from({ length: Math.floor((to - from) / step + 1e-9) + 1 }, (_, i) => from + i * step);

// Every solid shape of a landmark list at its place in the world.
const shapesOf = (landmarks) => landmarks.flatMap((l) => (l.colliders || []).map((c) => ({ ...c, id: l.id, x: l.x + c.dx, z: l.z + c.dz })));

const ROADS = TABLE.map(([name, x, z, dx, dz, n]) => {
  const len = Math.hypot(dx, dz);
  const ux = dx / len;
  const uz = dz / len;
  const spans = name === 'first-stone' ? 1 : n + 1;
  const marks = MERGED.terrain.landmarks.filter((l) => l.id.startsWith(`${name}/`) || l.id === name);
  const shapes = shapesOf(marks);
  const stairMark = marks.find((l) => l.id === `${name}/stair`);
  const stairShapes = shapes.filter((c) => c.id === `${name}/stair`);
  const stair = stairShapes.find((c) => dist(c, stairMark) < 0.01);
  const steps = stairShapes.filter((c) => c !== stair).sort((a, b) => a.topY - b.topY);
  return {
    name, n, spans, x, z, ux, uz, end: 6 * spans, marks, shapes, stair, steps, top: stair.topY,
    at: (t, s = 0) => ({ x: x + ux * t - uz * s, z: z + uz * t + ux * s }),
    along: (p) => (p.x - x) * ux + (p.z - z) * uz,
  };
});
const ALL = ROADS.flatMap((r) => r.shapes);
const inGroup = (road, kind, i) => road.shapes.filter((c) => c.group === `${road.name}/${kind}-${i}`);

test('AC 7: the record has 14 roads, 46 stones and 59 beams, each stone and beam in its own group', () => {
  assert.equal(ROADS.length, 14);
  const groups = new Set(ALL.map((c) => c.group).filter(Boolean));
  const count = (kind) => [...groups].filter((g) => g.includes(`/${kind}-`)).length;
  assert.deepEqual([count('stone'), count('asleep'), count('beam')], [46, 46, 59]);
  for (const r of ROADS) {
    for (let i = 1; i <= r.n; i++) {
      const column = inGroup(r, 'stone', i);
      assert.equal(column.length, 1, `${r.name} stone ${i}`);
      assert.ok(dist(column[0], r.at(6 * i)) < 1e-9, `${r.name} stone ${i} is not at ${6 * i} m`);
    }
    for (let b = 1; b <= r.spans; b++) {
      const discs = inGroup(r, 'beam', b);
      assert.equal(discs.length, 5, `${r.name} beam ${b}`);
      discs.forEach((c, j) => assert.ok(dist(c, r.at(6 * b - 5.4 + 1.2 * j)) < 1e-9, `${r.name} beam ${b} disc ${j + 1}`));
    }
  }
});

test('Rules 6 and 7: each road names what it leads to and the totem that keeps it awake, and five totems stand on the grass', () => {
  assert.deepEqual(clone(game.SunlitRuins.ROADS).map((r) => `${r.name}: ${r.leadsTo}, ${r.keptBy}`), [
    'first-stone: lookout, first-light', 'colonnade-walk: colonnade, colonnade', 'garden-walk: garden, garden',
    'south-walk: south, south', 'east-arcade: east, east', 'west-arcade: west, west', 'high-road: high, high',
    'long-road: long, long', 'shore-road: shore, shore', 'star-walk: star, star', 'moon-road: moon, moon',
    'cliff-walk: cliff, cliff', 'hidden-road: mossy-cache, west-shore', 'lost-road: secret, north-point',
  ]);
  assert.deepEqual(clone(game.SunlitRuins.GRASS_TOTEMS), {
    'first-light': { x: 14, z: 132 }, 'west-shore': { x: -124, z: 88 }, grove: { x: 96, z: 46 },
    'middle-field': { x: 76, z: -28 }, 'north-point': { x: 4, z: -156 },
  });
});

test('layOut: its stones, beams and ledges stand where the solid shapes do, and name groups that exist', () => {
  const laid = clone(game.SunlitRuins.layOut((x, z) => game.heightAt(x, z)));
  laid.forEach((road, k) => {
    const r = ROADS[k];
    assert.deepEqual([road.name, road.stones.length, road.beams.length], [r.name, r.n, r.spans]);
    for (const s of road.stones) {
      const column = r.shapes.find((c) => c.group === s.group);
      assert.ok(dist(column, s) < 1e-9 && r.shapes.some((c) => c.group === s.asleep), `${r.name} stone ${s.n}`);
      assert.ok(Math.abs(s.ground - H(s)) < 1e-9 && Math.abs(s.ground + s.length - r.top) < 1e-9, `${r.name} stone ${s.n} length`);
    }
    for (const b of road.beams) {
      assert.ok(dist(b.from, r.at(6 * b.n - 6)) < 1e-9 && dist(b.to, r.at(6 * b.n)) < 1e-9, `${r.name} beam ${b.n}`);
      assert.ok(r.shapes.some((c) => c.group === b.group), `${r.name} beam ${b.n} group`);
    }
    if (road.ledge) assert.ok(dist(road.ledge, r.at(r.end)) < 1e-9, `${r.name} ledge`);
    else assert.equal(r.name, 'first-stone');
  });
});

test('An island record on another land keeps its own landmarks', () => {
  const sandbox = { console, __WORLD_MATH_ONLY__: true };
  vm.runInNewContext(src('world.js') + `
const PLACES = [{ id: 'sunlit-ruins', terrain: { generator: 'archipelago-v1', landmarks: [{ id: 'a', x: 0, z: 0, clear: 1 }] } }];
` + src('sunlit-ruins.js') + '\nthis.ids = PLACES[0].terrain.landmarks.map((l) => l.id).join();', sandbox);
  assert.equal(sandbox.ids, 'a');
});

test('An island record with an anchor gets its roads laid on the land that anchor shows', () => {
  const sandbox = { console, __WORLD_MATH_ONLY__: true };
  vm.runInNewContext(src('places.js') + src('world.js') + `
const island = PLACES.find((r) => r.id === 'sunlit-ruins').terrain;
island.anchor = { x: 50, z: -20 };
` + src('sunlit-ruins.js') + '\nactivatePlace(island);\nthis.island = island;\nthis.heightAt = heightAt;', sandbox);
  const asleep = shapesOf(clone(sandbox.island.landmarks)).filter((c) => c.group?.includes('/asleep-'));
  assert.ok(asleep.length > 46, `only ${asleep.length} shapes`);
  for (const c of asleep) assert.ok(Math.abs(c.topY - sandbox.heightAt(c.x, c.z) - 0.9) < 1e-9, `${c.group} is off the ground`);
});

test('AC 7: every road is level, 3.2 m above the highest ground under it, between 7.12 and 10.05', () => {
  for (const r of ROADS) {
    let high = -Infinity;
    const look = (p) => { high = Math.max(high, H(p)); };
    for (const t of range(0, r.end, 0.1)) for (const s of range(-0.9, 0.9, 0.1)) look(r.at(t, s));
    if (r.spans > r.n) {
      const m = r.at(r.end);
      for (const x of range(-2.2, 2.2, 0.1)) {
        for (const z of range(-2.2, 2.2, 0.1)) if (Math.hypot(x, z) <= 2.2) look({ x: m.x + x, z: m.z + z });
      }
      for (let a = 0; a < 6.3; a += 0.05) look({ x: m.x + 2.2 * Math.cos(a), z: m.z + 2.2 * Math.sin(a) });
    }
    assert.ok(Math.abs(r.top - (high + 3.2)) <= 0.005, `${r.name}: top ${r.top}, want ${high + 3.2}`);
    assert.ok(r.top >= 7.115 && r.top <= 10.055, `${r.name}: top ${r.top}`);
    for (const c of r.shapes) {
      if (!c.group?.includes('/asleep-') && !r.steps.includes(c)) assert.equal(c.topY, r.top, `${r.name} is not level`);
    }
  }
});

test('AC 7: every stair step, from the lowest grass at its foot to the top, is at most 1.5 m, running back 1.5 m apart', () => {
  for (const r of ROADS) {
    assert.equal(r.steps.length, ['moon-road', 'east-arcade'].includes(r.name) ? 3 : 2, `${r.name} steps`);
    let foot = H(r.steps[0]);
    for (const k of range(0.05, 1, 0.05)) {
      for (let a = 0; a < 6.3; a += 0.05) foot = Math.min(foot, H({ x: r.steps[0].x + k * Math.cos(a), z: r.steps[0].z + k * Math.sin(a) }));
    }
    const heights = [foot, ...r.steps.map((c) => c.topY), r.top];
    for (let i = 1; i < heights.length; i++) {
      const rise = heights[i] - heights[i - 1];
      assert.ok(rise > 0 && rise <= 1.5, `${r.name}: rise ${rise}`);
    }
    r.steps.forEach((c, i) => assert.ok(dist(c, r.at(-1.5 * (r.steps.length - i))) < 1e-9, `${r.name} step ${i}`));
  }
});

test('F3 and Rule 3: every sleeping stone lies back from its base as long as its column, 0.9 high, a gap of at most 3.2 m', () => {
  for (const r of ROADS) {
    for (let i = 1; i <= r.n; i++) {
      const length = r.top - H(r.at(6 * i));
      const row = inGroup(r, 'asleep', i);
      const back = row.map((c) => 6 * i - r.along(c)).sort((a, b) => a - b);
      const label = `${r.name} stone ${i}`;
      assert.ok(Math.abs(back[0] - 0.7) < 1e-9 && Math.abs(back.at(-1) - (length - 0.7)) < 1e-9, `${label} ends`);
      for (let j = 1; j < back.length; j++) assert.ok(back[j] - back[j - 1] <= 1.1 + 1e-9, `${label} spacing`);
      for (const c of row) assert.ok(c.r === 0.7 && Math.abs(c.topY - H(c) - 0.9) < 1e-9, `${label} height`);
      assert.ok(6 - length <= 3.2, `${label}: gap ${6 - length}`);
    }
  }
});

test('Shapes: awake roads are 295 beam discs, 46 columns, 30 steps, 14 stair tops and 13 ledges; only sleeping stones start on', (t) => {
  const asleep = ALL.filter((c) => c.group?.includes('/asleep-'));
  const awake = ALL.filter((c) => !asleep.includes(c));
  assert.equal(awake.filter((c) => c.pad && c.r === 0.9).length, 295);
  assert.equal(awake.filter((c) => c.r === 0.7 && c.group?.includes('/stone-')).length, 46);
  assert.equal(ROADS.reduce((a, r) => a + r.steps.length, 0), 30);
  assert.equal(awake.filter((c) => c.r === 1 && !c.group).length, 44); // 30 steps and 14 stair tops
  assert.equal(awake.filter((c) => c.r === 2.2 && !c.group).length, 13);
  assert.equal(awake.length, 398);
  for (const c of ALL) {
    assert.ok(c.standable, c.id);
    assert.equal(c.group ? c.on : undefined, c.group ? c.group.includes('/asleep-') : undefined, `${c.group} start`);
  }
  t.diagnostic(`shapes: ${awake.length} awake, ${asleep.length} sleeping, ${ALL.length} in all; tops ${Math.min(...ROADS.map((r) => r.top)).toFixed(3)} to ${Math.max(...ROADS.map((r) => r.top)).toFixed(3)}; tallest step ${Math.max(...ROADS.map((r) => r.top - r.steps.at(-1).topY)).toFixed(3)}`);
});

test('Landmarks: 88, the 73 of the roads clear 3.5 with no grassClear, first-stone still at (-4, 150), accepted by the start check', () => {
  const marks = MERGED.terrain.landmarks;
  assert.equal(marks.length, 88);
  assert.equal(new Set(marks.map((l) => l.id)).size, 88);
  const dead = marks.filter((l) => l.id.startsWith('dead-ruins/'));
  assert.equal(dead.length, 14);
  for (const l of dead) assert.ok(l.clear === 2.5 && l.grassClear === 1.5, l.id);
  const obelisk = marks.at(-1);
  assert.deepEqual([obelisk.id, obelisk.x, obelisk.z, obelisk.clear, obelisk.grassClear], ['obelisk', 0, 0, 9, 3.6]);
  const posts = marks.filter((l) => l !== obelisk && !dead.includes(l));
  assert.equal(posts.length, 73);
  for (const l of posts) assert.ok(l.clear === 3.5 && l.grassClear === undefined, l.id);
  const first = marks.find((l) => l.id === 'first-stone');
  assert.deepEqual([first.x, first.z, first.clear], [-4, 150, 3.5]);
  const copy = { ...clone(MERGED), built: true };
  assert.deepEqual(clone(game.validatePlaceTerrain(copy)), []);
  assert.deepEqual(clone(game.WorldDef.check([clone(game.PLACES.find((r) => r.kind === 'hub')), copy]).errors), []);
});

test('No crossings: no road\'s shapes touch another road, a totem on the grass or a secret', () => {
  const others = [...TOTEMS, ...SECRETS].map(([x, z]) => ({ x, z }));
  for (const [i, r] of ROADS.entries()) {
    for (const c of r.shapes) {
      for (const p of others) assert.ok(dist(c, p) > c.r + 0.9, `${c.id} is on ${p.x}, ${p.z}`);
      for (const o of ROADS.slice(i + 1)) {
        for (const d of o.shapes) if (dist(c, d) <= c.r + d.r) assert.fail(`${c.id} crosses ${d.id}`);
      }
    }
  }
});

// Distance from p to the nearest point of a path.
function toPath(p, pts) {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
    const abx = bx - ax, abz = bz - az;
    const k = Math.min(1, Math.max(0, ((p.x - ax) * abx + (p.z - az) * abz) / (abx * abx + abz * abz)));
    best = Math.min(best, Math.hypot(p.x - ax - abx * k, p.z - az - abz * k));
  }
  return best;
}
const TRAILS = MERGED.terrain.trails;

test('Paths: every path joins up with the avenue, in at most 64 segments on a copy marked built', () => {
  assert.deepEqual(TRAILS[0], [[0, 174], [0, 0]]);
  const touches = (a, b) => a.some(([x, z]) => toPath({ x, z }, b) < 0.01) || b.some(([x, z]) => toPath({ x, z }, a) < 0.01);
  const joined = new Set([TRAILS[0]]);
  for (let pass = 0; pass < TRAILS.length; pass++) {
    for (const path of TRAILS) if ([...joined].some((other) => touches(path, other))) joined.add(path);
  }
  assert.equal(joined.size, TRAILS.length);
  assert.ok(TRAILS.reduce((a, p) => a + p.length - 1, 0) <= 64);
  const copy = { ...clone(MERGED), built: true };
  assert.deepEqual(clone(game.validatePlaceTerrain(copy)), []);
});

test('Paths: the start check refuses 65 segments', () => {
  const copy = { ...clone(MERGED), built: true };
  const have = TRAILS.reduce((a, p) => a + p.length - 1, 0);
  copy.terrain.trails.push(Array.from({ length: 65 - have + 1 }, (_, i) => [i, 0]));
  assert.deepEqual([...game.validatePlaceTerrain(copy)].map((e) => e.field), ['terrain.trails']);
});

test('Paths: a path reaches every totem on the grass', () => {
  for (const [x, z] of TOTEMS) assert.ok(TRAILS.some((p) => toPath({ x, z }, p) < 0.5), `no path to ${x}, ${z}`);
});

test('Paths: a path ends within 1.5 m of the rim of every stair\'s lowest step', () => {
  const ends = TRAILS.flatMap((p) => [p[0], p.at(-1)]).map(([x, z]) => ({ x, z }));
  for (const r of ROADS) {
    const rim = Math.min(...ends.map((p) => dist(p, r.steps[0]))) - 1;
    assert.ok(rim >= 0 && rim <= 1.5, `${r.name}: the nearest path ends ${rim.toFixed(3)} m from the step's rim`);
  }
});

test('Paths: no path runs under a sleeping stone, column or ledge', () => {
  const low = ALL.filter((c) => c.group?.includes('/asleep-') || c.group?.includes('/stone-') || c.r === 2.2);
  for (const c of low) {
    for (const path of TRAILS) assert.ok(toPath(c, path) > c.r, `a path runs under ${c.id}`);
  }
});

// ---------- the real mover ----------

Ph.init(null, { isStarted: () => true, onFallDamage: () => {} });
const node = () => {
  const v = () => new game.THREE.Object3D();
  const body = v();
  body.userData = Object.fromEntries(['pelvis', 'torso', 'headGroup', 'thighL', 'thighR', 'kneeL', 'kneeR', 'ankleL',
    'ankleR', 'armL', 'armR', 'elbowL', 'elbowR', 'staffPivot', 'staffHalo'].map((n) => [n, v()]));
  body.userData.capeSegs = [v(), v(), v()];
  return body;
};
const BODY = node();
let clock = 0;

// One frame, walking toward (dx, dz); (0, 0) stands still.
function step(dx, dz, jump = false, dt = 1 / 60) {
  const moving = Math.hypot(dx, dz) > 1e-6;
  if (moving) Ph.camYaw = Math.atan2(dx, dz);
  Ph.setTouchMove(0, moving ? -1 : 0, false);
  Ph.setTouchJump(jump);
  clock += dt;
  Ph.updatePlayer(dt, clock, BODY, null);
}
const toward = (p, jump, dt) => step(p.x - P1.x, p.z - P1.z, jump, dt);
function put(p, y = H(p)) {
  Ph.clearInput();
  Object.assign(P1, { x: p.x, z: p.z, y, vx: 0, vz: 0, vy: 0, onGround: true, jumpBufT: 0, coyoteT: 0, jumpPrepT: 0, swimming: false, meleeT: 0, rollT: 0, sprintBlend: 0, hp: 6, dead: false });
  for (let i = 0; i < 3; i++) step(0, 0);
}
// Makes the island active afresh, with one road awake if given.
function wake(road, terrain = ISLAND.terrain) {
  game.activatePlace(terrain);
  if (!road) return;
  for (let i = 1; i <= road.n; i++) {
    game.setColliderGroup(`${road.name}/stone-${i}`, true);
    game.setColliderGroup(`${road.name}/asleep-${i}`, false);
  }
  for (let b = 1; b <= road.spans; b++) game.setColliderGroup(`${road.name}/beam-${b}`, true);
}

test('AC 8: walking each awake road at the centre and 0.8 m either side never drops below its top', () => {
  for (const r of ROADS) {
    wake(r);
    for (const s of [-0.8, 0, 0.8]) {
      put(r.at(0, s), r.top);
      let low = Infinity;
      for (let i = 0; i < 900 && r.along(P1) < r.end - 0.3; i++) {
        toward(r.at(Math.max(r.along(P1) + 1.5, 2), s));
        low = Math.min(low, P1.y);
      }
      assert.ok(r.along(P1) >= r.end - 0.3, `${r.name} at ${s}: stopped at ${r.along(P1)}`);
      assert.ok(low >= r.top - 0.001, `${r.name} at ${s}: dropped to ${low}, top ${r.top}`);
    }
  }
});

test('F5: every 10 cm along every awake road, at the centre and 0.8 m either side, there is no hole', () => {
  const near = [];
  for (const r of ROADS) {
    wake(r);
    for (const t of range(0, r.end, 0.1)) {
      for (const s of [-0.8, 0, 0.8]) {
        const p = r.at(t, s);
        game.getNearbyColliders(p.x, p.z, 1.32, near);
        const held = Ph.getSupportHeight(p.x, p.z, r.top, H(p), near, 0);
        if (held < r.top) assert.fail(`hole in ${r.name} at ${t.toFixed(1)} m, ${s}`);
      }
    }
  }
});

// Walks at each goal in turn, pressing jump and holding it when stopped, as a child would.
function climb(r, turn) {
  const goals = [...r.steps, r.stair];
  const dx = -r.ux * Math.cos(turn) + r.uz * Math.sin(turn);
  const dz = -r.uz * Math.cos(turn) - r.ux * Math.sin(turn);
  put({ x: goals[0].x + dx * 3.2, z: goals[0].z + dz * 3.2 });
  let k = 0, still = 0, held = 0, x = P1.x, z = P1.z;
  for (let i = 0; i < 1100; i++) {
    const g = goals[k];
    toward(g, held > 0);
    held--;
    still = Math.hypot(P1.x - x, P1.z - z) < 0.02 ? still + 1 : 0;
    x = P1.x;
    z = P1.z;
    if (P1.onGround && P1.y > g.topY - 0.05) {
      k++;
      still = 0;
      if (k === goals.length) return true;
      continue;
    }
    if (P1.onGround && P1.y < goals[0].topY - 0.1) k = 0;
    if (P1.onGround && still > 2 && held <= -5) {
      held = 20;
      still = 0;
    }
  }
  return false;
}

test('AC 9: with walk and jump only, the player gets from the grass to the top of every stair', () => {
  wake(null);
  for (const r of ROADS) {
    for (const turn of [0, 0.8, -0.8]) assert.ok(climb(r, turn), `${r.name}, turned ${turn}`);
  }
});

// Walks off the side of a shape and presses jump `k` frames after leaving the ground.
function jumpsLate(r, c, k, dt) {
  put(c, c.topY);
  let gone = 0;
  for (let i = 0; i < 200; i++) {
    step(-r.uz, r.ux, gone >= k, dt);
    if (P1.vy > 5) return true;
    if (!P1.onGround) gone++;
    else if (gone) return false;
    if (gone > k + 1) return false;
  }
  return false;
}
// Falls onto a shape from 1 m, pressing jump on one frame (`at`). Returns the frame it took off or landed.
function fall(c, at, dt) {
  put(c, c.topY + 1);
  Object.assign(P1, { onGround: false, vy: 0, coyoteT: 0 });
  for (let i = 1; i < 200; i++) {
    step(0, 0, i === at, dt);
    if (P1.vy > 5) return { jumped: true, frame: i };
    if (P1.onGround && P1.y > c.topY - 0.01) return { jumped: false, frame: i };
  }
  return { jumped: false, frame: 0 };
}

test('Game Feel: a jump 0.12 s late or early works at the edge of every stair, post, beam and ledge', () => {
  for (const r of ROADS) {
    wake(r);
    const edges = {
      step: r.steps[0], stair: r.stair, column: inGroup(r, 'stone', 1)[0], beam: inGroup(r, 'beam', 1)[0],
      ledge: r.shapes.find((c) => c.r === 2.2),
    };
    for (const [kind, c] of Object.entries(edges)) {
      if (!c) continue; // first-stone has no ledge
      for (const [fps, frames] of [[60, 7], [30, 3]]) {
        const landed = fall(c, 0, 1 / fps).frame;
        for (let k = 1; k <= frames; k++) {
          assert.ok(jumpsLate(r, c, k, 1 / fps), `${r.name} ${kind}: ${k} frames late at ${fps}`);
          assert.ok(fall(c, landed - k, 1 / fps).jumped, `${r.name} ${kind}: ${k} frames early at ${fps}`);
        }
      }
    }
  }
});

test('Room beside a totem: with a 0.9 m totem in the middle of a ledge, the player walks all round it without dropping', () => {
  for (const r of ROADS.filter((road) => road.spans > road.n)) {
    const terrain = clone(MERGED.terrain);
    const mark = terrain.landmarks.find((l) => l.id === `${r.name}/ledge`);
    mark.colliders.push({ dx: 0, dz: 0, r: 0.9, topY: r.top + 3.6, standable: true });
    wake(r, terrain);
    const wide = (1.32 + 2.2 + 0.273) / 2; // between the totem (with the player's 0.42) and the ledge's edge
    put(r.at(r.end + wide), r.top + 0.02);
    for (let i = 0; i < 40; i++) step(0, 0);
    let angle = Math.atan2(P1.z - mark.z, P1.x - mark.x);
    let turned = 0, low = P1.y;
    for (let i = 0; i < 700 && turned < 6.3; i++) {
      toward({ x: mark.x + Math.cos(angle + 0.5) * wide, z: mark.z + Math.sin(angle + 0.5) * wide });
      const next = Math.atan2(P1.z - mark.z, P1.x - mark.x);
      turned += Math.atan2(Math.sin(next - angle), Math.cos(next - angle));
      angle = next;
      low = Math.min(low, P1.y);
    }
    assert.ok(turned >= 6.3, `${r.name}: only turned ${turned}`);
    assert.ok(low >= r.top - 0.05, `${r.name}: dropped to ${low}`);
  }
});

test('Hopping on: from the grass the player hops onto every sleeping stone from both sides, and walks its length', () => {
  wake(null);
  for (const r of ROADS) {
    for (let i = 1; i <= r.n; i++) {
      const length = r.top - H(r.at(6 * i));
      const goal = r.at(6 * i - length / 2);
      for (const side of [-3, 3]) {
        put(r.at(6 * i - length / 2, side));
        let held = 0, on = false;
        for (let f = 0; f < 240 && !on; f++) {
          const d = dist(goal, P1);
          if (P1.onGround && d < 1.6 && held < -20 && P1.y < H(P1) + 0.2) held = 20;
          if (d > 0.1) toward(goal, held > 0);
          else step(0, 0);
          held--;
          on = P1.onGround && P1.y > H(P1) + 0.75 && dist(goal, P1) < 0.4;
        }
        assert.ok(on, `${r.name} stone ${i} from ${side}`);
      }
      const start = r.at(6 * i - length + 0.3);
      put(start, H(start) + 1);
      let lowest = Infinity;
      for (let f = 0; f < 200 && r.along(P1) < 6 * i - 0.3; f++) {
        toward(r.at(r.along(P1) + 1.5));
        lowest = Math.min(lowest, P1.y - H(P1));
      }
      assert.ok(r.along(P1) >= 6 * i - 0.3 && lowest >= 0.6, `${r.name} stone ${i}: ${r.along(P1)}, ${lowest}`);
    }
  }
});

test('Edge cases: asleep, no beam or standing column holds anyone up', () => {
  wake(null);
  for (const r of ROADS) {
    for (const t of range(1.5, r.end - 2.6, 1)) {
      put(r.at(t), r.top + 0.5);
      P1.onGround = false;
      for (let i = 0; i < 90; i++) step(0, 0);
      assert.ok(P1.y <= H(P1) + 1, `${r.name} holds at ${t} m`);
    }
  }
});

test('Edge cases: a jump from the grass under or beside an awake road never lands on it', () => {
  const near = [];
  let jumps = 0;
  for (const r of ROADS) {
    wake(r);
    for (const t of range(1, r.end, 2)) {
      for (const s of [0, 1.2]) {
        const p = r.at(t, s);
        game.getNearbyColliders(p.x, p.z, 0.42, near);
        if (near.some((c) => !c.pad)) continue;
        put(p);
        for (let i = 0; i < 70; i++) step(0, 0, true);
        jumps++;
        assert.ok(P1.y <= r.top - 0.5, `${r.name}: landed on top at ${t}, ${s}`);
      }
    }
  }
  assert.ok(jumps > 200, `only ${jumps} jumps`);
});

// ---------- Story 135: a sleeping stone wakes when the staff reaches it (Rules 3 to 5, F3, F4) ----------

game.activatePlace(ISLAND.terrain);
const LAID = game.SunlitRuins.layOut(game.heightAt);
const TIMES = { wake_rise_s: 1.0, beam_slide_s: 0.6 }; // the design's proposed times
const noGroups = () => {};
const rules = (times = TIMES, setGroup = noGroups) => game.SunlitRuins.createStones(LAID, times, setGroup);
const road135 = (name) => ROADS.find((r) => r.name === name);
const LONG = road135('long-road');
const stoneOf = (w, r, i) => w.stones.find((s) => s.road === r.name && s.n === i);
const beamOf = (w, r, i) => w.beams.find((b) => b.road === r.name && b.n === i);
// F3: stone i lies from the column's base back toward the stair, as long as the column is tall.
const lengthOf = (r, i) => r.top - H(r.at(6 * i));
// A strike of no reach at the stone's middle, so only that stone wakes.
function tap(w, r, i) {
  const p = r.at(6 * i - lengthOf(r, i) / 2);
  w.strike(p.x, p.z, 0);
}
const run = (w, frames, dt = 1 / 60) => { for (let i = 0; i < frames; i++) w.step(dt); };
const near = (got, want, what, within = 1e-9) => assert.ok(Math.abs(got - want) <= within, `${what}: ${got}, not ${want}`);

test('AC 4: a reach of 3.2 m wakes each of the 46 stones from 3.1 m on every side and not from 3.3 m', () => {
  const c = Math.SQRT1_2;
  let stones = 0;
  for (const r of ROADS) {
    for (let i = 1; i <= r.n; i++) {
      stones++;
      const length = lengthOf(r, i);
      const from = 6 * i - length; // the near end
      const spots = (d) => [
        [from - d, 0],
        [from + length / 2, 0.7 + d],
        [from + length / 2, -0.7 - d],
        [6 * i + d, 0],
        [from + 0.7 - (0.7 + d) * c, (0.7 + d) * c],
        [6 * i - 0.7 + (0.7 + d) * c, -(0.7 + d) * c],
      ];
      for (const [d, state] of [[3.1, 'rising'], [3.3, 'asleep']]) {
        spots(d).forEach(([t, s], k) => {
          const w = rules();
          const p = r.at(t, s);
          w.strike(p.x, p.z, 3.2);
          assert.equal(stoneOf(w, r, i).state, state, `${r.name} ${i}, side ${k}, ${d} m`);
        });
      }
    }
  }
  assert.equal(stones, 46);
  assert.equal(rules().stones.length, 46);
  assert.equal(rules().beams.length, 59);
});

// long-road with stone 1 awake, then stone 2 struck.
function neighbourAwake() {
  const w = rules();
  tap(w, LONG, 1);
  w.step(5);
  tap(w, LONG, 2);
  return w;
}

test('AC 5: 45 degrees at 0.5 s, awake at 1.0 s and the beam across at 1.6 s, in frames of 1/60 s', () => {
  const w = neighbourAwake();
  const s = stoneOf(w, LONG, 2);
  const b = beamOf(w, LONG, 2);
  run(w, 30);
  near(s.angle, 45, 'angle at 0.5 s', 2.3); // the steepest a frame's turn gets
  run(w, 29);
  assert.equal(s.state, 'rising', 'just before 1.0 s');
  run(w, 2);
  assert.equal(s.state, 'awake', 'within a frame of 1.0 s');
  run(w, 34);
  assert.notEqual(b.state, 'across', 'just before 1.6 s');
  run(w, 2);
  assert.equal(b.state, 'across', 'within a frame of 1.6 s');
});

test('AC 5: the same moments in one step each', () => {
  const w = neighbourAwake();
  const s = stoneOf(w, LONG, 2);
  const b = beamOf(w, LONG, 2);
  w.step(0.5);
  near(s.angle, 45, 'angle at 0.5 s');
  w.step(0.499);
  assert.equal(s.state, 'rising');
  w.step(0.002);
  assert.equal(s.state, 'awake');
  w.step(0.598);
  assert.equal(b.state, 'sliding');
  w.step(0.002);
  assert.equal(b.state, 'across');
});

test('AC 5: a second swing at 0.5 s changes nothing', () => {
  const trace = (again) => {
    const w = neighbourAwake();
    return Array.from({ length: 100 }, (_, f) => {
      if (f === 30 && again) tap(w, LONG, 2);
      w.step(1 / 60);
      const s = stoneOf(w, LONG, 2);
      const b = beamOf(w, LONG, 2);
      return `${s.state} ${s.angle} ${b.state} ${b.slide}`;
    });
  };
  const once = trace(false);
  const twice = trace(true);
  once.forEach((line, f) => assert.equal(twice[f], line, `frame ${f}`));
});

test('AC 6: long-road woken in three orders ends with the same 6 beams across, none moving before both ends are awake', () => {
  for (const order of [[1, 2, 3, 4, 5], [5, 4, 3, 2, 1], [3, 2, 4, 1, 5]]) {
    const w = rules();
    const stands = (i) => i === 0 || i === 6 || stoneOf(w, LONG, i).state === 'awake';
    for (let f = 0; f < 300; f++) {
      if (f % 24 === 0 && f / 24 < 5) tap(w, LONG, order[f / 24]); // 0.4 s apart: risings overlap
      w.step(1 / 60);
      for (let i = 1; i <= 6; i++) {
        if (beamOf(w, LONG, i).state !== 'down') assert.ok(stands(i - 1) && stands(i), `${order}: beam ${i} at frame ${f}`);
      }
    }
    const across = w.beams.filter((b) => b.state === 'across').map((b) => `${b.road} ${b.n}`);
    assert.equal(across.join(), [1, 2, 3, 4, 5, 6].map((i) => `long-road ${i}`).join(), `${order}`);
  }
});

test('Edge cases: first-stone has one beam, from the stair, and no second', () => {
  const r = road135('first-stone');
  const w = rules();
  tap(w, r, 1);
  w.step(5);
  assert.equal(w.beams.filter((b) => b.road === r.name).length, 1);
  assert.equal(beamOf(w, r, 1).state, 'across');
});

test('F4: the angle is 75.9375 degrees at 0.25 s and 14.0625 at 0.75 s', () => {
  const w = rules();
  tap(w, LONG, 1);
  w.step(0.25);
  near(stoneOf(w, LONG, 1).angle, 75.9375, 'at 0.25 s');
  w.step(0.5);
  near(stoneOf(w, LONG, 1).angle, 14.0625, 'at 0.75 s');
});

test('A long step: one step past the rise and the slide ends awake and across with no time lost', () => {
  const w = rules();
  tap(w, LONG, 1);
  w.step(5);
  assert.equal(stoneOf(w, LONG, 1).state, 'awake');
  assert.equal(stoneOf(w, LONG, 1).angle, 0);
  assert.equal(beamOf(w, LONG, 1).state, 'across');

  const half = rules();
  tap(half, LONG, 1);
  half.step(1.3);
  assert.equal(stoneOf(half, LONG, 1).state, 'awake');
  assert.equal(beamOf(half, LONG, 1).state, 'sliding');
  near(beamOf(half, LONG, 1).slide, 0.5, 'slide at 1.3 s');
});

test('A long step: the beam between two neighbours starts when the later one stands', () => {
  const w = rules();
  tap(w, LONG, 1);
  w.step(0.4);
  tap(w, LONG, 2);
  w.step(0.99);
  assert.equal(beamOf(w, LONG, 2).state, 'down');
  w.step(0.02);
  near(beamOf(w, LONG, 2).slide, 0.01 / 0.6, 'slide just after 1.4 s');
});

test('Rule 5: a beam goes on sliding while another stone rises', () => {
  const w = rules();
  tap(w, LONG, 1);
  w.step(1.0);
  tap(w, LONG, 5);
  w.step(0.3);
  assert.equal(stoneOf(w, LONG, 5).state, 'rising');
  near(beamOf(w, LONG, 1).slide, 0.5, 'slide at 1.3 s');
});

test('A long step: one step and 100 small ones end in the same numbers', () => {
  const after = (steps) => {
    const w = rules();
    tap(w, LONG, 1);
    w.step(0.4);
    tap(w, LONG, 2);
    run(w, steps, 1.3 / steps);
    return [1, 2].flatMap((i) => [stoneOf(w, LONG, i), beamOf(w, LONG, i)]);
  };
  const one = after(1);
  after(100).forEach((thing, k) => {
    assert.equal(thing.state, one[k].state, `thing ${k}`);
    near(thing.angle ?? thing.slide, one[k].angle ?? one[k].slide, `thing ${k}`);
  });
});

test('Times are data: other wake_rise_s and beam_slide_s move the moments', () => {
  for (const [rise, slide] of [[0.5, 0.3], [2.0, 1.5]]) {
    const w = rules({ wake_rise_s: rise, beam_slide_s: slide });
    const s = stoneOf(w, LONG, 1);
    const b = beamOf(w, LONG, 1);
    tap(w, LONG, 1);
    w.step(rise / 2);
    near(s.angle, 45, `${rise}: angle half way`);
    w.step(rise / 2 - 0.001);
    assert.equal(s.state, 'rising', `${rise}`);
    w.step(0.002);
    assert.equal(s.state, 'awake', `${rise}`);
    w.step(slide - 0.002);
    assert.equal(b.state, 'sliding', `${slide}`);
    w.step(0.002);
    assert.equal(b.state, 'across', `${slide}`);
  }
});

test('Solid shapes: the row goes at the strike, the column comes at awake and the discs at across', () => {
  game.activatePlace(ISLAND.terrain);
  const w = rules(TIMES, game.setColliderGroup);
  tap(w, LONG, 1);
  w.step(5);
  const solid = () => game.getNearbyColliders(0, 0, 400, []).filter((c) => c.group);
  const counts = () => solid().reduce((m, c) => m.set(c.group, (m.get(c.group) || 0) + 1), new Map());
  const before = counts();
  assert.ok(before.get('long-road/asleep-2') >= 2, 'the sleeping row is solid');
  const moving = ['long-road/asleep-2', 'long-road/stone-2', 'long-road/beam-2'];
  const check = (row, column, discs, when) => {
    const now = counts();
    assert.equal(now.get(moving[0]) || 0, row, `${when}: row`);
    assert.equal(now.get(moving[1]) || 0, column, `${when}: column`);
    assert.equal(now.get(moving[2]) || 0, discs, `${when}: discs`);
    for (const g of new Set([...before.keys(), ...now.keys()])) {
      if (!moving.includes(g)) assert.equal(now.get(g), before.get(g), `${when}: ${g}`);
    }
  };
  const row = before.get(moving[0]);
  check(row, 0, 0, 'asleep');
  tap(w, LONG, 2);
  check(0, 0, 0, 'struck');
  w.step(0.5);
  check(0, 0, 0, 'rising');
  w.step(0.6);
  check(0, 1, 0, 'awake');
  const column = solid().find((c) => c.group === moving[1]);
  near(column.r, 0.7, 'column radius');
  near(column.topY, LONG.top, 'column top');
  w.step(0.6);
  check(0, 1, 5, 'across');
  game.activatePlace(ISLAND.terrain);
});

test('Edge cases: one swing between two stones wakes both', () => {
  const w = rules();
  const p = LONG.at((6 + 12 - lengthOf(LONG, 2)) / 2);
  w.strike(p.x, p.z, 3.2);
  assert.equal(stoneOf(w, LONG, 1).state, 'rising');
  assert.equal(stoneOf(w, LONG, 2).state, 'rising');
});

test('Edge cases: a swing at an awake stone, and a step with nothing moving, change nothing', () => {
  let switched = 0;
  const w = rules(TIMES, () => { switched++; });
  w.step(5);
  assert.equal(switched, 0);
  tap(w, LONG, 1);
  w.step(5);
  const count = switched;
  tap(w, LONG, 1);
  w.step(5);
  assert.equal(switched, count);
  assert.equal(stoneOf(w, LONG, 1).state, 'awake');
  assert.equal(stoneOf(w, LONG, 1).angle, 0);
});

// ---------- Story 137: what is drawn (the real three.js, the real land) ----------
// Every place below is read from the matrices the meshes hold.

const THREE3 = game.THREE;
const PALETTE = ISLAND.palette;
const NAMES = TABLE.map((row) => row[0]);

// The island's stones drawn afresh, with their waking rules and every call of onWake and onLand.
function drawn(palette = PALETTE) {
  const roads = game.SunlitRuins.layOut(H2);
  const w = game.SunlitRuins.createStones(roads, TIMES, noGroups);
  const woke = [];
  const landed = [];
  const ruins = game.SunlitRuins.createRuins({ roads, sleeping: w, palette, groundAt: H2,
    onWake: (x, y, z) => woke.push({ x, y, z }), onLand: (x, y, z) => landed.push({ x, y, z }) });
  const mesh = (name) => ruins.group.children.find((m) => m.name === name);
  return { roads, w, ruins, mesh, woke, landed };
}
const H2 = (x, z) => game.heightAt(x, z);

// The world matrix of instance i.
function matrixOf(mesh, i) {
  mesh.updateMatrixWorld(true);
  return new THREE3.Matrix4().fromArray(mesh.instanceMatrix.array, i * 16).premultiply(mesh.matrixWorld);
}
// Every vertex of instance i, in the world.
function verts(mesh, i) {
  const m = matrixOf(mesh, i);
  const p = mesh.geometry.attributes.position;
  return Array.from({ length: p.count }, (_, v) => new THREE3.Vector3().fromBufferAttribute(p, v).applyMatrix4(m));
}

// A camera `back` metres behind a road's stair, looking along the road or away from it.
function cameraAt(road, back, toward) {
  const camera = new THREE3.PerspectiveCamera(60, 16 / 9, 0.1, 1000);
  const from = road.at(-back);
  const to = road.at(toward ? 0 : -back - 10);
  camera.position.set(from.x, road.top, from.z);
  camera.lookAt(to.x, road.top, to.z);
  camera.updateMatrixWorld(true);
  return camera;
}
const AWAY = cameraAt(ROADS[0], 500, false);
const HERO = { x: 0, y: 4.5, z: 166 }; // where the player's feet are

// Puts every stone and beam part way, `k` from 0 (asleep, down) to 1 (upright, across), and draws it.
function partWay(d, k, seconds = 0) {
  for (const s of d.w.stones) Object.assign(s, { state: 'rising', angle: 90 * (1 - k) });
  for (const b of d.w.beams) Object.assign(b, { state: 'sliding', slide: k });
  d.ruins.pose(seconds, AWAY, HERO);
}

test('AC 27, Rule 10: no road is ever lost from view: its sphere holds every vertex all through waking, with 1.5 m to spare at most', (t) => {
  const d = drawn();
  const far = NAMES.map(() => 0);
  const radii = [];
  const look = () => NAMES.forEach((name, r) => {
    for (const kind of ['stones', 'beams', 'stair']) {
      const mesh = d.mesh(`${name}/${kind}`);
      const sphere = mesh.geometry.boundingSphere;
      radii[r] = sphere.radius;
      for (let i = 0; i < mesh.count; i++) {
        for (const v of verts(mesh, i)) far[r] = Math.max(far[r], v.distanceTo(sphere.center));
      }
      assert.ok(far[r] <= sphere.radius, `${name}/${kind}: a vertex ${far[r]} m out, radius ${sphere.radius}`);
    }
  });
  for (let tenth = 0; tenth <= 10; tenth++) {
    partWay(d, tenth / 10);
    look();
  }
  for (let seconds = 0; seconds < 3; seconds += 0.25) {
    partWay(d, 0, seconds);
    look();
  }
  radii.forEach((radius, r) => assert.ok(radius <= far[r] + 1.5, `${NAMES[r]}: radius ${radius}, farthest ${far[r]}`));
  t.diagnostic(`sphere radii ${radii.map((r) => r.toFixed(1)).join(' ')}; largest spare ${Math.max(...radii.map((r, i) => r - far[i])).toFixed(3)}`);
  const triangles = (name) => ['stones', 'beams', 'stair'].reduce((a, k) => {
    const mesh = d.mesh(`${name}/${k}`);
    return a + (mesh.count * mesh.geometry.attributes.position.count) / 3;
  }, 0);
  t.diagnostic(`triangles a road ${NAMES.map(triangles).join(' ')}; dead ruins ${d.mesh('dead-ruins').geometry.attributes.position.count / 3}`);
  const each = (kind) => d.mesh(`long-road/${kind}`).geometry.attributes.position.count / 3;
  assert.ok(each('stones') <= 168 && each('beams') <= 12 && each('stair') <= 64);
  assert.ok(d.mesh('dead-ruins').geometry.attributes.position.count / 3 <= 14 * 150);
});

// How far (x, z) is from the plan of a beam, given its matrix.
function fromBeam(m, x, z) {
  const e = m.elements;
  const off = (ax, az, half) => {
    const len = Math.hypot(ax, az);
    return Math.max(0, Math.abs(((x - e[12]) * ax + (z - e[14]) * az) / len) - half * len);
  };
  return Math.hypot(off(e[0], e[2], 0.88), off(e[8], e[10], 3));
}

test('AC 31, Rule 5: each of the 59 beams lies low, rises clear of every column, stair and ledge, slides at one speed and ends on its discs', (t) => {
  const d = drawn();
  const solid = ROADS.flatMap((r) => [
    ...range(1, r.n, 1).map((i) => ({ ...r.at(6 * i), r: 0.72 })),
    ...[r.stair, ...r.steps].map((c) => ({ x: c.x, z: c.z, r: 1 })),
    ...(r.name === 'first-stone' ? [] : [{ ...r.at(r.end), r: 2.2 }]),
  ]);
  const paths = ROADS.map((r) => range(1, r.spans, 1).map(() => []));
  for (let k = 0; k <= 200; k++) {
    partWay(d, k / 200);
    ROADS.forEach((r, i) => paths[i].forEach((path, b) => path.push(matrixOf(d.mesh(`${r.name}/beams`), b))));
  }
  let highest = 0;
  let gap = Infinity;
  let tightest = '';
  const cuts = new Set();
  let beams = 0;
  ROADS.forEach((road, i) => paths[i].forEach((path, b) => {
    beams++;
    const id = `${road.name} beam ${b + 1}`;
    for (let u = -0.88; u <= 0.881; u += 0.22) {
      for (let v = -3; v <= 3.001; v += 0.25) {
        const p = new THREE3.Vector3(u, 0.2, v).applyMatrix4(path[0]);
        const above = p.y - H2(p.x, p.z);
        highest = Math.max(highest, above);
        assert.ok(above > 0 && above <= 0.35, `${id} at rest: ${above} m above the grass`);
      }
    }
    const at = path.map((m) => new THREE3.Vector3().setFromMatrixPosition(m));
    const turned = at.findIndex((p) => Math.hypot(p.x - at[0].x, p.z - at[0].z) > 1e-4);
    assert.ok(turned > 20, `${id} moves sideways at step ${turned}`);
    for (let k = turned; k <= 200; k++) assert.ok(at[k].y - at[200].y > -0.001 && at[k].y - at[200].y < 0.031, `${id} still rising at step ${k}`);
    const middle = Math.round((turned + 200) / 2);
    assert.ok(at[middle].y - at[200].y > 0.01, `${id} slides level with the beam before it, and would flicker`);
    for (let k = 0; k < turned; k++) {
      for (const c of solid) {
        const room = fromBeam(path[k], c.x, c.z) - c.r;
        if (room < gap) {
          gap = room;
          tightest = `${id} step ${k} against ${c.x.toFixed(1)}, ${c.z.toFixed(1)} (radius ${c.r})`;
        }
        if (room <= 0) cuts.add(id);
      }
    }
    const moves = range(1, 200, 1).map((k) => at[k].distanceTo(at[k - 1]));
    moves.forEach((step, k) => {
      if (Math.abs(k + 1 - turned) > 1) assert.ok(Math.abs(step / moves[0] - 1) <= 0.02, `${id} step ${k + 1}: ${step}, not ${moves[0]}`);
    });
    for (const u of [-0.88, 0.88]) {
      for (const v of [-3, 3]) near(new THREE3.Vector3(u, 0.2, v).applyMatrix4(path[200]).y, road.top, `${id} top`, 0.001);
    }
    for (const c of inGroup(road, 'beam', b + 1)) assert.ok(fromBeam(path[200], c.x, c.z) < 0.001, `${id} is off a disc`);
  }));
  assert.equal(beams, 59);
  t.diagnostic(`beams: highest at rest ${highest.toFixed(3)} m above the grass; smallest gap on the way up ${gap.toFixed(3)} m, ${tightest}`);
  assert.equal([...cuts].join(', '), '', 'beams that cut into a stone on the way up');
});

test('Game Feel: a sleeping stone lies 0.9 high back toward the stair, stands 1-3 cm under the road\'s top, and barely shifts its base', (t) => {
  const heights = [];
  const d = drawn();
  const measure = () => ROADS.map((r) => range(1, r.n, 1).map((i) => ({
    base: new THREE3.Vector3().setFromMatrixPosition(matrixOf(d.mesh(`${r.name}/stones`), i - 1)),
    verts: verts(d.mesh(`${r.name}/stones`), i - 1),
  })));
  const lying = measure();
  partWay(d, 1);
  const up = measure();
  ROADS.forEach((r, k) => lying[k].forEach(({ base, verts: low }, j) => {
    const id = `${r.name} stone ${j + 1}`;
    const post = r.at(6 * (j + 1));
    const length = lengthOf(r, j + 1);
    const back = (v) => -((v.x - post.x) * r.ux + (v.z - post.z) * r.uz);
    near(Math.max(...low.map(back)), length, `${id} reaches back`, 0.15); // its tilted end adds a little
    for (const end of [low.filter((v) => back(v) < 0.3), low.filter((v) => back(v) > length - 0.3)]) {
      heights.push({ id, high: Math.max(...end.map((v) => v.y - H2(v.x, v.z))) });
    }
    const under = r.top - Math.max(...up[k][j].verts.map((v) => v.y));
    assert.ok(under >= 0.01 && under <= 0.03, `${id} upright: ${under} m under the top`);
    near(Math.hypot(up[k][j].base.x - post.x, up[k][j].base.z - post.z), 0, `${id} upright on its base`, 0.001);
    assert.ok(base.distanceTo(up[k][j].base) < 0.35, `${id} base moves ${base.distanceTo(up[k][j].base)}`);
  }));
  const all = heights.map((h) => h.high);
  t.diagnostic(`sleeping ends stand ${Math.min(...all).toFixed(3)} to ${Math.max(...all).toFixed(3)} m above the ground`);
  const off = heights.filter((h) => Math.abs(h.high - 0.9) > 0.05).map((h) => `${h.id}: ${h.high.toFixed(3)}`);
  assert.equal(off.join(', '), '', 'ends further than 5 cm from 0.9 m');
});

test('Game Feel: a rising stone is drawn at the angle it has reached', () => {
  const d = drawn();
  const lean = (k) => {
    partWay(d, k);
    const up = new THREE3.Vector3().setFromMatrixColumn(matrixOf(d.mesh('long-road/stones'), 0), 1).normalize();
    return (Math.acos(up.y) * 180) / Math.PI;
  };
  for (const k of [0.25, 0.5, 0.75]) near(lean(k), 90 * (1 - k), `${k} of the way up`, 4); // the grass tilts it a little
});

test('Game Feel: a sleeping stone breathes 2 cm every 3 s, and an awake one not at all', () => {
  const d = drawn();
  const camera = cameraAt(LONG, 20, true);
  const stones = d.mesh('long-road/stones');
  const swing = () => {
    const ys = range(0, 3, 0.05).map((seconds) => {
      d.ruins.pose(seconds, camera, HERO);
      return stones.instanceMatrix.array[13];
    });
    return Math.max(...ys) - Math.min(...ys);
  };
  near(swing(), 0.02, 'asleep', 0.001);
  const at = (seconds) => {
    d.ruins.pose(seconds, camera, HERO);
    return stones.instanceMatrix.array[13];
  };
  near(at(3.4), at(0.4), 'one breath later');
  assert.ok(Math.abs(at(1.4) - at(0.4)) > 0.001, 'a third of a breath later it is elsewhere');
  near(at(0.4) + at(1.9), at(1) + at(2.5), 'half a breath is the other way', 1e-5);
  assert.ok(Math.abs(at(0.4) - at(1.9)) > 0.001, 'half a breath later it is elsewhere');
  Object.assign(stoneOf(d.w, LONG, 1), { state: 'awake', angle: 0 }); // the others still sleep
  d.ruins.pose(0, camera, HERO);
  near(swing(), 0, 'awake beside sleeping ones');
});

test('Level tops: every stair top and ledge is drawn 1-3 cm under its road\'s top, as wide as it is solid and down into the ground', () => {
  const d = drawn();
  for (const r of ROADS) {
    const mesh = d.mesh(`${r.name}/stair`);
    for (let i = r.steps.length; i < mesh.count; i++) {
      const under = r.top - Math.max(...verts(mesh, i).map((v) => v.y));
      assert.ok(under >= 0.01 && under <= 0.03, `${r.name} drum ${i}: ${under}`);
    }
    const solid = [...r.steps, r.stair, ...(r.name === 'first-stone' ? [] : [{ ...r.at(r.end), r: 2.2 }])];
    solid.forEach((c, i) => {
      const drum = verts(mesh, i);
      near(Math.max(...drum.map((v) => dist(v, c))), c.r || 1, `${r.name} drum ${i} is as wide as its solid shape`, 0.001);
      const foot = Math.min(...drum.map((v) => v.y));
      assert.ok(drum.every((v) => foot < H2(v.x, v.z)), `${r.name} drum ${i} ends above the ground`);
    });
    assert.equal(mesh.count, r.steps.length + (r.name === 'first-stone' ? 1 : 2), r.name);
  }
});

test('Costs nothing out of sight: no matrix is written for a road behind the camera, or once all is awake, yet a stone struck there stands', () => {
  const d = drawn();
  const stones = d.mesh('long-road/stones').instanceMatrix;
  let version = stones.version;
  d.ruins.pose(1, cameraAt(LONG, 60, false), HERO);
  assert.equal(stones.version, version, 'behind the camera');
  d.ruins.pose(2, cameraAt(LONG, 20, true), HERO);
  assert.ok(stones.version > version, 'in view');
  tap(d.w, LONG, 1);
  d.w.step(5);
  d.ruins.pose(3, cameraAt(LONG, 60, false), HERO);
  near(stones.array[5], lengthOf(LONG, 1) + 0.06, 'struck behind the camera, upright', 0.001);
  d.w.strike(0, 0, 1000);
  d.w.step(5);
  d.ruins.pose(4, AWAY, HERO);
  const versions = () => d.ruins.group.children.map((m) => m.instanceMatrix.version).join();
  version = versions();
  d.ruins.pose(5, cameraAt(LONG, 20, true), HERO);
  assert.equal(versions(), version, 'all awake');
});

test('Draw calls: one material, only instanced meshes, all shadowed and skipped out of view, three a road, one for the dead ruins and two for the obelisk', () => {
  const meshes = drawn().ruins.group.children;
  assert.equal(new Set(meshes.map((m) => m.material)).size, 1);
  for (const m of meshes) assert.ok(m.isInstancedMesh && m.castShadow && m.receiveShadow && m.frustumCulled, m.name);
  const wanted = [...NAMES.flatMap((n) => [`${n}/stones`, `${n}/beams`, `${n}/stair`]), 'dead-ruins', 'obelisk/base', 'obelisk/shaft'];
  assert.equal(meshes.map((m) => m.name).sort().join(), wanted.sort().join());
});

test('Colours: they follow the palette, the band is paler than the stone and the dead ruins have none of it', () => {
  const colours = (mesh) => {
    const a = mesh.geometry.attributes.color.array;
    return new Set(range(0, a.length - 3, 3).map((i) => [a[i], a[i + 1], a[i + 2]].map((v) => v.toFixed(4)).join()));
  };
  const d = drawn();
  const [stone, band, ...more] = colours(d.mesh('long-road/stones'));
  assert.equal(more.length, 0);
  const light = (c) => c.split(',').reduce((a, v) => a + Number(v), 0);
  assert.ok(light(band) > light(stone), `band ${band}, stone ${stone}`);
  assert.ok(!colours(d.mesh('dead-ruins')).has(band), 'a dead ruin has the band');
  const red = drawn({ ...PALETTE, stone: 0xff0000 });
  assert.equal([...colours(red.mesh('long-road/stones'))][0], '1.0000,0.0000,0.0000');
});

test('Waking: onWake once at each of the 46 stones\' bases, onLand once at both ends of each of the 59 beams', () => {
  const d = drawn();
  d.w.strike(0, 0, 1000);
  for (let i = 0; i < 120; i++) {
    d.w.step(1 / 60);
    d.ruins.pose(i / 60, AWAY, HERO);
    assert.equal(d.woke.length, d.w.stones.filter((s) => s.state !== 'asleep').length, `frame ${i}: as each starts to rise`);
    assert.equal(d.landed.length, 2 * d.w.beams.filter((b) => b.state === 'across').length, `frame ${i}: as each lands`);
  }
  const key = (p) => [p.x, p.y, p.z].map((v) => v.toFixed(2)).join();
  const bases = ROADS.flatMap((r) => range(1, r.n, 1).map((i) => key({ ...r.at(6 * i), y: H2(r.at(6 * i).x, r.at(6 * i).z) })));
  const ends = ROADS.flatMap((r) => range(1, r.spans, 1).flatMap((b) => [6 * b - 6, 6 * b].map((m) => key({ ...r.at(m), y: r.top }))));
  assert.equal(d.woke.map(key).sort().join(';'), bases.sort().join(';'));
  assert.equal(d.landed.map(key).sort().join(';'), ends.sort().join(';'));
});

test('Waking: a stone rising by itself, then its beams sliding by themselves, are drawn moving in every frame', () => {
  const d = drawn();
  const first = road135('first-stone');
  const [stone] = d.w.stones.filter((s) => s.road === 'first-stone');
  const [beam] = d.w.beams.filter((b) => b.road === 'first-stone');
  const places = (part) => d.mesh(`first-stone/${part}`).instanceMatrix.array.join();
  const frames = { rising: 0, sliding: 0 };
  tap(d.w, first, 1);
  for (let i = 0; i < 120; i++) {
    const before = { stones: places('stones'), beams: places('beams') };
    d.w.step(1 / 60);
    d.ruins.pose(i / 60, AWAY, HERO);
    if (stone.state === 'rising') {
      frames.rising++;
      assert.ok(places('stones') !== before.stones, `frame ${i}: the stone was not drawn again`);
    }
    if (beam.state === 'sliding' && beam.slide > 0.001) { // it starts at 0, in the frame the stone stands
      frames.sliding++;
      assert.ok(places('beams') !== before.beams, `frame ${i}: the beams were not drawn again`);
    }
  }
  assert.ok(frames.rising > 50 && frames.sliding > 30, JSON.stringify(frames));
  assert.equal(beam.state, 'across');
});

test('The obelisk: its shaft leans 15 degrees to the west and reaches 13 to 15.5 m', () => {
  const shaft = drawn().mesh('obelisk/shaft');
  const e = matrixOf(shaft, 0).elements;
  assert.ok(e[4] < 0, 'it leans toward -x');
  near((Math.acos(e[5]) * 180) / Math.PI, 15, 'lean', 0.001);
  near(e[6], 0, 'no lean north or south');
  const high = Math.max(...verts(shaft, 0).map((v) => v.y)) - H2(0, 0);
  assert.ok(high >= 13 && high <= 15.5, `${high} m`);
  const solid = shapesOf([MERGED.terrain.landmarks.at(-1)]);
  assert.equal(solid.filter((c) => c.standable).length, 2, 'its two steps can be stood on, its shaft cannot');
  for (const v of [...verts(shaft, 0), ...verts(drawn().mesh('obelisk/base'), 0)]) {
    const y = v.y - H2(0, 0);
    if (y > 0.1 && y < 3) assert.ok(solid.some((c) => dist(c, v) <= c.r + 0.35 && c.topY >= v.y - 0.05), `open air in the stone at ${v.x}, ${y}, ${v.z}`);
  }
});

test('Dead ruins: 14 low groups beside the stairs, clear of paths, posts, totems and secrets, no two turned alike', () => {
  const marks = MERGED.terrain.landmarks.filter((l) => l.id.startsWith('dead-ruins/'));
  assert.equal(marks.length, 14);
  const posts = ROADS.flatMap((r) => range(0, r.spans, 1).map((i) => r.at(6 * i)));
  const others = [...TOTEMS, ...SECRETS].map(([x, z]) => ({ x, z }));
  const p = drawn().mesh('dead-ruins').geometry.attributes.position;
  const each = p.count / 14;
  const turns = [];
  marks.forEach((l, i) => {
    for (const path of TRAILS) assert.ok(toPath(l, path) >= 4, `${l.id}: ${toPath(l, path)} m from a path`);
    assert.ok(posts.every((q) => dist(l, q) >= 5.5), `${l.id} is near a post`);
    assert.ok(others.every((q) => dist(l, q) >= 6), `${l.id} is near a totem or secret`);
    near(dist(l, ROADS[i].at(0)), 6, `${l.id} from its stair`, 1e-6);
    const solid = shapesOf([l]);
    assert.equal(solid.length, 3, l.id);
    for (const c of solid) assert.ok(c.standable && H2(c.x, c.z) > 2 && c.topY - H2(c.x, c.z) <= 1.2, `${l.id} piece`);
    let x = 0;
    let z = 0;
    for (let v = i * each; v < (i + 1) * each; v++) {
      const own = solid.reduce((a, b) => (dist(a, { x: p.getX(v), z: p.getZ(v) }) < dist(b, { x: p.getX(v), z: p.getZ(v) }) ? a : b));
      assert.ok(p.getY(v) - H2(own.x, own.z) <= 1.2, `${l.id} is too tall`);
      assert.ok(dist(own, { x: p.getX(v), z: p.getZ(v) }) <= own.r + 0.2, `${l.id} is drawn away from its solid shape`);
      if (v < i * each + each / 3) { // the tall stump's vertices come first
        x += p.getX(v) - l.x;
        z += p.getZ(v) - l.z;
      }
    }
    turns.push(Math.atan2(z, x));
  });
  turns.sort((a, b) => a - b);
  turns.slice(1).forEach((a, i) => assert.ok(a - turns[i] > 0.05, `two groups turned alike: ${turns[i]}, ${a}`));
});

test('AC 31: only the 30 stair steps, 14 stair tops and 13 ledges keep the camera out', () => {
  game.activatePlace(ISLAND.terrain);
  const hiding = game.getNearbyColliders(0, 0, 500, []).filter((c) => c.canopyR !== undefined);
  assert.equal(hiding.length, 57);
  assert.equal(ISLAND.terrain.landmarks.flatMap((l) => l.colliders).filter((c) => c.canopyR !== undefined).length, 57, 'columns, switched off now, never do');
  for (const c of hiding) {
    assert.ok((c.r === 1 || c.r === 2.2) && c.canopyR === c.r && c.group === undefined, `${c.x}, ${c.z}`);
    near(c.canopyY0, H2(c.x, c.z) - 1, 'canopyY0');
  }
});

test('Keeping the player in view: every stone opens round the player, wherever they go, in one shader made at the start', () => {
  const d = drawn();
  const { material } = d.mesh('dead-ruins');
  const compile = () => {
    const shader = { uniforms: {}, vertexShader: '', fragmentShader: THREE3.ShaderLib.standard.fragmentShader };
    material.onBeforeCompile(shader);
    return shader;
  };
  const { uniforms, fragmentShader } = compile();
  assert.equal(fragmentShader.split('uniform vec3 uFeet;').length, 2);
  assert.equal(fragmentShader.split('discard;').length, 2, 'the opening is in the shader once');
  assert.ok(fragmentShader.indexOf('discard;') > fragmentShader.indexOf('void main'), 'and runs');
  assert.ok(fragmentShader === compile().fragmentShader, 'the same text every time');
  assert.ok(fragmentShader.includes('cameraPosition.y + toStone.y > uFeet.y + 0.1'), 'what they stand on stays whole');
  for (const p of [{ x: 3, y: 5, z: -7 }, { x: -60, y: 9.5, z: 12 }]) {
    d.ruins.pose(0, AWAY, p);
    assert.deepEqual({ ...uniforms.uFeet.value }, p, 'it follows the player');
  }
  d.ruins.pose(0, AWAY, null);
  assert.ok(uniforms.uFeet.value.y > 1000, 'with nobody to show, nothing is above their feet and nothing opens');
});

// ---------- Story 136: waking a stone never hurts anyone ----------

const EASE = game.SunlitRuins.RULES.ease_speed;
const RADII = [0.42, 0.5, 0.65, 1.25];

// Stone i of road r, struck. A body is placed by `along` (from the base, negative toward the stair) and
// `side`, on the grass unless `y` is given. off() is how far its middle is from the stone's line.
function struck136(r = LONG, i = 1) {
  wake(null);
  const w = rules();
  tap(w, r, i);
  const length = lengthOf(r, i);
  const body = (along, side, y) => {
    const p = r.at(6 * i + along, side);
    return { x: p.x, y: y ?? H(p), z: p.z };
  };
  const along = (p) => r.along(p) - 6 * i;
  const side = (p) => (p.z - r.z) * r.ux - (p.x - r.x) * r.uz;
  const off = (p) => Math.hypot(along(p) - Math.min(0, Math.max(0.7 - length, along(p))), side(p));
  const frame = (bodies, dt = 1 / 60) => {
    w.step(dt);
    for (const [p, radius] of bodies) w.easeAside(p, radius, dt);
  };
  return { w, r, i, length, body, along, side, off, frame };
}

test('Story 136: the two numbers ship, and a stone says whether it is rising', () => {
  const R = game.SunlitRuins.RULES;
  assert.deepEqual([R.swing_drop_m, R.ease_speed], [0.5, 3.5]);
  const w = rules();
  assert.equal(w.rising, false);
  tap(w, LONG, 1);
  assert.equal(w.rising, true);
  run(w, 61);
  assert.equal(w.rising, false);
});

for (const [radius, within] of [[0.42, 0.34], [1.25, 0.6]]) {
  test(`Story 136: a body of radius ${radius} in the exact middle goes to the same side every time, clear in ${within} s and never faster than ease_speed`, () => {
    let checked = 0;
    for (const r of ROADS) {
      const s = struck136(r, 1);
      const p = s.body(-s.length / 2, 0);
      let clearAt = Infinity;
      for (let f = 1; f <= 60; f++) {
        const was = { ...p };
        s.frame([[p, radius]]);
        const step = Math.hypot(p.x - was.x, p.z - was.z);
        assert.ok(step <= EASE / 60 + 1e-9, `${r.name}: stepped ${step}`);
        if (clearAt === Infinity && s.off(p) >= 0.7 + radius - 1e-6) clearAt = f / 60;
      }
      assert.ok(clearAt <= within, `${r.name}: clear after ${clearAt} s`);
      assert.ok(s.side(p) < 0, `${r.name}: side ${s.side(p)}, not away from the beam`);
      assert.ok(Math.abs(s.along(p) + s.length / 2) < 1e-9, `${r.name}: moved along the road`);
      checked++;
    }
    assert.equal(checked, 14);
  });
}

test('Story 136: a body off the middle goes to the nearer side, and one walking against it still gets out', () => {
  for (const side of [-0.3, 0.3]) {
    const s = struck136();
    const p = s.body(-2, side);
    for (let f = 0; f < 55; f++) { // still rising at the end
      s.frame([[p, 0.42]]);
      // 7 m/s back toward the middle, before the next frame's easing
      const back = -Math.sign(side) * 7 / 60;
      p.x -= s.r.uz * back;
      p.z += s.r.ux * back;
    }
    assert.ok(s.side(p) * Math.sign(side) >= 1.12 - 7 / 60 - 1e-6, `side ${s.side(p)}`);
  }
});

for (const fps of [60, 20]) {
  for (const speed of [7, 11.2]) {
    for (const [name, from, head] of [['from the side', [-2, 1.4], [0, -1]], ['head-on past the base', [1.4, 0], [-1, 0]]]) {
      test(`Story 136: going at ${speed} m/s ${name} into a rising stone at ${fps} fps stops at its edge`, () => {
        const s = struck136();
        const p = s.body(...from);
        s.w.easeAside(p, 0.42, 1 / fps); // seen outside as the stone is struck
        let least = Infinity;
        for (let f = 0; f < fps * 0.9; f++) {
          const d = speed / fps;
          p.x += (s.r.ux * head[0] - s.r.uz * head[1]) * d;
          p.z += (s.r.uz * head[0] + s.r.ux * head[1]) * d;
          s.frame([[p, 0.42]], 1 / fps);
          least = Math.min(least, s.off(p));
        }
        assert.ok(least >= 1.12 - 1e-6, `got to ${least}`);
        assert.ok(Math.abs(s.off(p) - 1.12) < 1e-6, `ended ${s.off(p)} from the line`);
      });
    }
  }
}

test('Story 136: feet up on the road are never moved, and nothing moves when no stone is rising', () => {
  const s = struck136();
  for (const y of [LONG.top, LONG.top - 0.18, LONG.top + 2]) {
    const p = s.body(-1, 0.1, y);
    const was = { ...p };
    for (let f = 0; f < 30; f++) s.frame([[p, 0.42]]);
    assert.deepEqual(p, was);
  }
  const still = rules();
  const p = { ...LONG.at(5, 0), y: 0 };
  const was = { ...p };
  still.easeAside(p, 0.42, 1 / 60);
  assert.deepEqual(p, was);
});

test('Story 136: a body falling in from the road above is eased, not shoved', () => {
  const s = struck136();
  const p = s.body(-1, 0.1, LONG.top + 0.5);
  s.frame([[p, 0.42]]);
  p.y = H(p);
  const was = { ...p };
  s.frame([[p, 0.42]]);
  const step = Math.hypot(p.x - was.x, p.z - was.z);
  assert.ok(step > 0 && step <= EASE / 60 + 1e-9, `stepped ${step}`);
});

test('Story 136: two bodies at one base both get clear', () => {
  const s = struck136();
  const player = s.body(0, -0.1);
  const gloom = s.body(0, 0.1);
  for (let f = 0; f < 50; f++) s.frame([[player, 0.42], [gloom, 1.25]]);
  assert.ok(s.off(player) >= 1.12 - 1e-6 && s.side(player) < 0, `player ${s.side(player)}`);
  assert.ok(s.off(gloom) >= 1.95 - 1e-6 && s.side(gloom) > 0, `gloom ${s.side(gloom)}`);
});

test('Story 136: a body in the way of two stones struck together is eased no faster than by one', () => {
  const cliff = road135('cliff-walk'); // its stone 5 lies right against the base of stone 4
  const s = struck136(cliff, 4);
  tap(s.w, cliff, 5);
  const p = s.body(0.7, 0.1); // between the two, in the way of both
  for (let f = 0; f < 55; f++) {
    const was = { ...p };
    s.frame([[p, 0.42]]);
    const step = Math.hypot(p.x - was.x, p.z - was.z);
    assert.ok(step <= EASE / 60 + 1e-9, `frame ${f}: stepped ${step}`);
  }
  assert.ok(s.off(p) >= 1.12 - 1e-6, `${s.off(p)} from its line`);
});

test('Story 136: easing goes the same metres a second at 20 frames a second as at 60', () => {
  const [fast, slow] = [60, 20].map((fps) => {
    const s = struck136();
    const p = s.body(-s.length / 2, 0);
    for (let f = 1; f <= fps; f++) {
      const was = { ...p };
      s.frame([[p, 1.25]], 1 / fps);
      if (f === 1) near(Math.hypot(p.x - was.x, p.z - was.z), EASE / fps, `step at ${fps} fps`);
      if (s.off(p) >= 1.95 - 1e-6) return f / fps;
    }
    return Infinity;
  });
  assert.ok(Math.abs(fast - slow) <= 1 / 20 + 1e-9, `clear after ${fast} s and ${slow} s`);
});

test('Story 136: a stone that is not rising moves nobody, asleep or awake', () => {
  const s = struck136(LONG, 1);
  run(s.w, 70);
  tap(s.w, LONG, 3);
  assert.equal(s.w.rising, true);
  const where = (k) => s.body(6 * (k - 1) - lengthOf(LONG, k) / 2, 0.1);
  for (const [k, state] of [[1, 'awake'], [2, 'asleep']]) {
    assert.equal(stoneOf(s.w, LONG, k).state, state);
    const p = where(k);
    const was = { ...p };
    for (let f = 0; f < 30; f++) s.frame([[p, 0.42]]);
    assert.deepEqual(p, was, `the ${state} stone moved it`);
  }
});

test('Story 136: somebody seen while one stone rose is still eased by the next, not put at its edge', () => {
  const s = struck136(LONG, 1);
  const p = s.body(-2, 5);
  for (let f = 0; f < 70; f++) s.frame([[p, 0.42]]);
  assert.equal(stoneOf(s.w, LONG, 1).state, 'awake');
  Object.assign(p, s.body(6, 0.1)); // walked to the base of stone 2
  tap(s.w, LONG, 2);
  const was = { ...p };
  s.frame([[p, 0.42]]);
  const step = Math.hypot(p.x - was.x, p.z - was.z);
  assert.ok(step > 0 && step <= EASE / 60 + 1e-9, `stepped ${step}`);
});

test('Story 136: on all 46 stones, on both sides, where a body ends up touches no other solid shape', () => {
  const near = [];
  let checked = 0;
  for (const r of ROADS) {
    for (let i = 1; i <= r.n; i++) {
      for (const radius of RADII) {
        for (const sign of [-1, 1]) {
          const s = struck136(r, i);
          for (const along of [-(s.length - 0.7), -s.length / 2, 0]) {
            const p = s.body(along, sign * 0.01);
            for (let f = 0; f < 40; f++) s.w.easeAside(p, radius, 1 / 60);
            assert.ok(s.off(p) >= 0.7 + radius - 1e-6, `${r.name} ${i}: still ${s.off(p)} off`);
            game.getNearbyColliders(p.x, p.z, radius, near);
            const hit = near.find((c) => !c.pad && c.group !== `${r.name}/asleep-${i}` && c.group !== `${r.name}/stone-${i}`
              && H(p) < c.topY - 0.18 && Math.hypot(p.x - c.x, p.z - c.z) < radius + c.r);
            assert.ok(!hit, `${r.name} ${i}, radius ${radius}, side ${sign}, ${along}: in ${hit?.group || hit?.id}`);
            checked++;
          }
        }
      }
    }
  }
  assert.equal(checked, 46 * 4 * 2 * 3);
});

test('Beams: each of the 295 floor discs has its underside 0.4 m down, with room to walk under in the hat (2.15 m)', (t) => {
  const discs = shapesOf(MERGED.terrain.landmarks).filter((c) => c.pad);
  assert.equal(discs.length, 295);
  let least = Infinity;
  for (const c of discs) {
    near(c.underY, c.topY - 0.4, 'underside');
    for (const r of [0, 0.66, 1.32]) { // as far out as the player's body touches it
      for (let k = 0; k < 16; k++) least = Math.min(least, c.underY - H2(c.x + r * Math.cos(k * Math.PI / 8), c.z + r * Math.sin(k * Math.PI / 8)));
    }
  }
  t.diagnostic(`least room under a beam ${least.toFixed(3)} m`);
  assert.ok(least > 2.3, `${least} m`);
});
