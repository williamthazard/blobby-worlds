import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Story 129 tests: places.js (the hub and Sunlit Ruins records) against the shipped
// WorldDef check, verb registry and skyBand; the hub gate against the real land.
// Two vm contexts, as in hub.test.mjs and world-terrain.test.mjs: one for music-keys.js,
// worlddef.js, hub.js and places.js, one for regions.js + world.js (their top-level names
// would collide in one script).

const src = (name) => fs.readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

function loadRecords() {
  const code = ['music-keys.js', 'worlddef.js', 'hub.js', 'places.js'].map(src).join('\n');
  const sandbox = { Math, Number, Array, Object, Set, console };
  vm.runInNewContext(code + '\nthis.__all = { WorldDef, HubGates, PLACES };', sandbox);
  return sandbox.__all;
}

function loadTerrain() {
  const code = src('regions.js') + '\n' + src('world.js');
  const sandbox = { Math, Map, Set, Array, Float32Array, Uint16Array, console, __WORLD_MATH_ONLY__: true };
  vm.runInNewContext(code + '\nthis.__W = { heightAt, surfaceAt, validatePlaceTerrain, activatePlace, deactivatePlace };', sandbox);
  return sandbox.__W;
}

const { WorldDef: WD, HubGates: HG, PLACES: VM_PLACES } = loadRecords();

// The gates built with the vendored three.js (geometry needs no canvas), on flat ground.
function buildRealGates() {
  const code = ['vendor/three.min.js', 'music-keys.js', 'worlddef.js', 'hub.js', 'places.js'].map(src).join('\n');
  const sandbox = { console };
  vm.runInNewContext(code + `
this.scene = new THREE.Scene();
this.gates = HubGates.buildGates(this.scene, PLACES, () => 0, {}, () => new THREE.Sprite());`, sandbox);
  return sandbox;
}
const T = loadTerrain();
// JSON round-trip: vm-realm arrays and objects would fail deepStrictEqual.
const PLACES = JSON.parse(JSON.stringify(VM_PLACES));
const HUB = PLACES.find((r) => r.kind === 'hub');
const RUINS = PLACES.find((r) => r.id === 'sunlit-ruins');
const clone = (v) => JSON.parse(JSON.stringify(v));

// The Sunlit Ruins record with its mechanic params replaced, for the registry range tests.
const withParams = (params) => ({ ...clone(RUINS), mechanic: { verb: 'wake-stone', params, introAt: 'first-stone' } });
const BASE = { wake_rise_s: 1.0, beam_slide_s: 0.6 };

// Terrain of the hub is active only while `fn` runs, then the default land is back.
function onHubLand(fn) {
  T.activatePlace(HUB.terrain);
  try {
    return fn();
  } finally {
    T.deactivatePlace();
  }
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const isDry = (x, z) => {
  const h = T.heightAt(x, z);
  const s = T.surfaceAt(x, z);
  return h > 0.9 && (s === 'grass' || s === 'sand');
};

// The shipped sky values, written out from PAL_SKY in env.js so the test does not read them back from the record.
const NIGHT = { top: 0x050918, middle: 0x0d1732, horizon: 0x1a284a, sun: 0x7ea6e4, hemisphere: 0x2e4875 };
const DAWN = { top: 0x1c356e, middle: 0x745882, horizon: 0xdf8f6b, sun: 0xffac60, hemisphere: 0x9e8eb0 };
const DAY = { top: 0x3680cc, middle: 0x78b8e2, horizon: 0xc4e2ec, sun: 0xfff1cc, hemisphere: 0xa6d2f2 };

// One sky curve per band, as the GDD's F1 says; returns plain values in this realm.
function skyAt(p) {
  const c = RUINS.sky.curve;
  const top = WD.skyBand(RUINS.sky, c.top, p);
  const mid = WD.skyBand(RUINS.sky, c.middle, p);
  const hor = WD.skyBand(RUINS.sky, c.horizon, p);
  return {
    top: top.top, middle: mid.middle, horizon: hor.horizon,
    sun: mid.sun, hemisphere: mid.hemisphere,
    qTop: top.q, qHorizon: hor.q,
  };
}

test('AC 2 (first half): the shipped PLACES pass the boot check with the shipped verb registry, with no errors or warnings', () => {
  assert.equal(PLACES.length, 2);
  assert.deepEqual(PLACES.map((r) => r.id), ['hub', 'sunlit-ruins']);
  // The real objects, not the JSON copy, which would silently drop a function or undefined.
  const r = WD.check(VM_PLACES);
  assert.equal(r.ok, true);
  assert.equal(r.errors.length, 0);
  assert.equal(r.warnings.length, 0);
});

test('Registry: the shipped verb registry is frozen and holds only wake-stone with its two ranges', () => {
  assert.deepEqual([...Object.keys(WD.verbRegistry)], ['wake-stone']);
  assert.equal(Object.isFrozen(WD.verbRegistry), true);
  assert.equal(Object.isFrozen(WD.verbRegistry['wake-stone']), true);
  for (const range of Object.values(WD.verbRegistry['wake-stone'])) assert.equal(Object.isFrozen(range), true);
  assert.deepEqual(JSON.parse(JSON.stringify(WD.verbRegistry)), {
    'wake-stone': { wake_rise_s: [0.5, 2], beam_slide_s: [0.3, 1.5] },
  });
});

test('Registry: wake_rise_s 0.49 and 2.01 are Rejected naming the field; 0.5 and 2.0 pass', () => {
  for (const bad of [0.49, 2.01]) {
    const r = WD.check([clone(HUB), withParams({ ...BASE, wake_rise_s: bad })]);
    assert.equal(r.ok, false, `wake_rise_s ${bad}`);
    assert.ok(r.errors.some((e) => e.field === 'mechanic.params.wake_rise_s'), `field named for ${bad}`);
  }
  for (const good of [0.5, 2.0]) {
    assert.equal(WD.check([clone(HUB), withParams({ ...BASE, wake_rise_s: good })]).ok, true, `wake_rise_s ${good}`);
  }
});

test('Registry: beam_slide_s 0.29 and 1.51 are Rejected naming the field; 0.3 and 1.5 pass', () => {
  for (const bad of [0.29, 1.51]) {
    const r = WD.check([clone(HUB), withParams({ ...BASE, beam_slide_s: bad })]);
    assert.equal(r.ok, false, `beam_slide_s ${bad}`);
    assert.ok(r.errors.some((e) => e.field === 'mechanic.params.beam_slide_s'), `field named for ${bad}`);
  }
  for (const good of [0.3, 1.5]) {
    assert.equal(WD.check([clone(HUB), withParams({ ...BASE, beam_slide_s: good })]).ok, true, `beam_slide_s ${good}`);
  }
});

test('Registry: an unknown parameter on wake-stone is Rejected naming the field', () => {
  const r = WD.check([clone(HUB), withParams({ ...BASE, extra: 1 })]);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.field === 'mechanic.params.extra'));
});

test('Hub gate: exactly one gate, for sunlit-ruins, with only the fields the story sets', () => {
  assert.equal(HUB.gates.length, 1);
  const g = HUB.gates[0];
  assert.equal(g.world, 'sunlit-ruins');
  // No `ring` (its default applies).
  assert.deepEqual(Object.keys(g).sort(), ['landmark', 'spoke', 'world', 'x', 'z']);
  const mark = HUB.terrain.landmarks.find((l) => l.id === g.landmark);
  assert.equal(g.landmark, 'sunlit-gate');
  assert.deepEqual([mark.x, mark.z], [g.x, g.z]);
});

test('Story 066: the gate posts drawn by hub.js stand on their colliders, and the doorway is open', () => {
  const g = HUB.gates[0];
  const { postX, postWidth } = HG.GATE_SHAPE;
  const yaw = HG.gateYaw(VM_PLACES[0].gates[0].spoke);
  const marks = HUB.terrain.landmarks.find((l) => l.id === g.landmark).colliders;
  assert.equal(marks.length, 2);
  for (const side of [1, -1]) {
    // three's rotation.y takes local (x, 0, 0) to (x cos, 0, -x sin).
    const at = { x: g.x + side * postX * Math.cos(yaw), z: g.z - side * postX * Math.sin(yaw) };
    const hit = marks.find((c) => dist({ x: g.x + c.dx, z: g.z + c.dz }, at) <= 0.05);
    assert.ok(hit && hit.r >= postWidth / 2, `post ${side}`);
  }

  // The meshes themselves: the stone near the ground (posts and bases) is centred on the post offset.
  const { gates, scene } = buildRealGates();
  const p = gates[0].stone.geometry.attributes.position;
  for (const side of [1, -1]) {
    const xs = [];
    for (let i = 0; i < p.count; i++) if (p.getY(i) < 1 && p.getX(i) * side > 0) xs.push(p.getX(i));
    assert.ok(Math.abs((Math.min(...xs) + Math.max(...xs)) / 2 - side * postX) < 1e-5);
  }
  assert.deepEqual([scene.children[0].position.x, scene.children[0].position.z], [g.x, g.z]);

  // Every shape of the hub leaves 1 m clear around the middle of the doorway.
  for (const l of HUB.terrain.landmarks) {
    for (const c of l.colliders) assert.ok(dist({ x: l.x + c.dx, z: l.z + c.dz }, g) - c.r >= 1, l.id);
  }
});

test('Hub gate: the centre is 9.6 m to 40 m from spawn, and on dry ground', () => {
  const g = HUB.gates[0];
  const d = dist(g, HUB.terrain.spawn);
  assert.ok(d >= 9.6 && d <= 40, `distance ${d}`);
  assert.equal(onHubLand(() => isDry(g.x, g.z)), true, 'centre is dry');
});

test('Hub gate: the spoke has at least 2 points, each dry, each at most 8 units from the next', () => {
  const spoke = HUB.gates[0].spoke;
  assert.ok(spoke.length >= 2, 'at least 2 points');
  onHubLand(() => {
    for (const [x, z] of spoke) assert.equal(isDry(x, z), true, `dry at ${x},${z}`);
  });
  for (let i = 1; i < spoke.length; i++) {
    const step = dist({ x: spoke[i - 1][0], z: spoke[i - 1][1] }, { x: spoke[i][0], z: spoke[i][1] });
    assert.ok(step <= 8, `step ${i} is ${step}`);
  }
});

test('Land and state: validatePlaceTerrain returns no errors for the hub, and the gate reads Coming soon with no progress', () => {
  assert.equal(T.validatePlaceTerrain(HUB).length, 0);
  assert.equal(HG.gateState('sunlit-ruins', PLACES, {}, new Set(), {}), 'comingSoon');
});

// Story 030, AC 25: the hub's solid shapes are place data. The clearings world.js keeps free of trees and rocks
// today, for Stories 125 and 127; any other landmark clears only its own largest shape.
const CLEARINGS = { 'star-sanctuary': 12, 'sun-dial-obelisk': 9, 'great-tree': 10, 'tidecallers-arch': 9, 'sun-gate': 10, 'summit-star-spire': 10 };
test("Story 030 AC25: the hub's landmarks have unique ids, today's clearings and 90 shapes in all", () => {
  const list = HUB.terrain.landmarks;
  assert.equal(new Set(list.map((l) => l.id)).size, list.length);
  for (const l of list) assert.equal(l.clear, CLEARINGS[l.id] ?? Math.max(...l.colliders.map((c) => c.r)), l.id);
  assert.equal(list.reduce((n, l) => n + l.colliders.length, 0), 90);
});

test('AC 24: at 0 lit the sky is exactly night, and at 16 lit exactly day', () => {
  const at0 = skyAt(WD.progress(0, 16));
  assert.deepEqual({ top: at0.top, middle: at0.middle, horizon: at0.horizon, sun: at0.sun, hemisphere: at0.hemisphere }, NIGHT);
  const at16 = skyAt(WD.progress(16, 16));
  assert.deepEqual({ top: at16.top, middle: at16.middle, horizon: at16.horizon, sun: at16.sun, hemisphere: at16.hemisphere }, DAY);
});

test('AC 24: at 8 lit the top is 71% from night to dawn, the middle is exactly dawn, the horizon 15% from dawn to day', () => {
  const at8 = skyAt(WD.progress(8, 16));
  assert.equal(WD.progress(8, 16), 0.5);
  assert.ok(Math.abs(at8.qTop - 0.354) <= 0.001, `top q ${at8.qTop}`);
  assert.ok(Math.abs(at8.qHorizon - 0.574) <= 0.001, `horizon q ${at8.qHorizon}`);
  // Worked out by hand per 8-bit channel: NIGHT.top to DAWN.top at 0.707, DAWN.horizon to DAY.horizon at 0.149.
  assert.equal(at8.top, 0x152855);
  assert.equal(at8.horizon, 0xdb9b7e);
  assert.equal(at8.middle, DAWN.middle);
  assert.equal(at8.sun, DAWN.sun);
  assert.equal(at8.hemisphere, DAWN.hemisphere);
});

test('Edge cases: every gate and spoke coordinate is a finite number', () => {
  for (const g of HUB.gates) {
    assert.ok(Number.isFinite(g.x) && Number.isFinite(g.z), 'gate centre');
    for (const [x, z] of g.spoke) assert.ok(Number.isFinite(x) && Number.isFinite(z), `spoke ${x},${z}`);
  }
});
