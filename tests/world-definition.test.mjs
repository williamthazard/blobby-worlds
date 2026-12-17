import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Loads worlddef.js into a fresh context the way tests/regions.test.mjs does.
// If worlddef.js stops defining WorldDef, the ReferenceError fails this whole file.
function loadWorldDef() {
  const code = fs.readFileSync(new URL('../worlddef.js', import.meta.url), 'utf8');
  const sandbox = { Math, Number, Array, Object, Set, console };
  vm.runInNewContext(code + '\nthis.__WorldDef = WorldDef;', sandbox);
  return sandbox.__WorldDef;
}

const WorldDef = loadWorldDef();

const PALETTE = {
  ground: 0x6b8f3a,
  stone: 0x9a8f7c,
  foliage: 0x3f7a2e,
  water: 0x2a6f8f,
  path: 0xb08a5a,
  accent: 0xe8b43c,
};

const SKY = {
  night: { top: 0x1b2a4a, middle: 0x2c3e66, horizon: 0x3a4d75, sun: 0x6d7fa8, hemi: 0x2a3a5c },
  dawn: { top: 0x8fa8c8, middle: 0xf2b880, horizon: 0xffc27a, sun: 0xffb070, hemi: 0xb8a890 },
  day: { top: 0x6fb4e8, middle: 0x9fd4f2, horizon: 0xcfe9f7, sun: 0xfff2d6, hemi: 0xc8d8e8 },
  moon: 0xc8d4f0,
  curve: { top: 1, middle: 1, horizon: 1 },
};

const FOG = {
  curve: 1,
  high: { nearBase: 42, nearOpen: 10, farBase: 124, farOpen: 46 },
  balanced: { nearBase: 42, nearOpen: 10, farBase: 124, farOpen: 46 }, // = High in QUALITY_SETTINGS (story 014)
  fast: { nearBase: 26, nearOpen: 6, farBase: 78, farOpen: 20 },
};

// Complete valid hub record (Sanctuary style). Key 8B is the hub's neutral home key.
const HUB = {
  id: 'hub',
  kind: 'hub',
  name: 'Star Sanctuary',
  subtitle: 'Ancient Hilltop of the First Lantern',
  built: true,
  key: '8B',
  palette: PALETTE,
  sky: SKY,
  fog: FOG,
  motif: ['lantern-ring'],
  terrain: {},
  gates: [],
};

// Complete valid world record (Sunlit Ruins style). Key 9B is a placeholder value.
const WORLD = {
  id: 'sunlit-ruins',
  kind: 'world',
  name: 'Sunlit Ruins',
  subtitle: 'Meadow Colonnades & Sun-Dial Obelisk',
  built: true,
  opensAfter: null,
  key: '9B',
  palette: PALETTE,
  sky: SKY,
  fog: FOG,
  motif: ['colonnade', 'obelisk'],
  mechanic: { verb: 'align-sundial', params: {}, introAt: 'obelisk' },
  terrain: {},
  totems: { total: 8 },
  ambience: {},
};

const clone = (v) => structuredClone(v);
const fieldsOf = (result) => result.errors.map((e) => e.field);

test('WorldDef global exposes check, SCHEMA and the six palette slots', () => {
  assert.equal(typeof WorldDef.check, 'function');
  assert.equal(typeof WorldDef.SCHEMA, 'object');
  // Spread into this realm's Array first: deepEqual would compare prototypes across the vm realm.
  assert.deepEqual([...WorldDef.PALETTE_SLOTS], ['ground', 'stone', 'foliage', 'water', 'path', 'accent']);
});

test('AC 1: two records sharing an id are rejected, naming the id', () => {
  const r = WorldDef.check([clone(HUB), clone(WORLD), clone(WORLD)]);
  assert.equal(r.ok, false);
  const dup = r.errors.find((e) => e.field === 'id');
  assert.ok(dup, 'expected an error on the id field');
  assert.equal(dup.id, 'sunlit-ruins');
  assert.match(dup.message, /sunlit-ruins/);
});

test('AC 1: zero hubs is rejected', () => {
  const r = WorldDef.check([clone(WORLD)]);
  assert.equal(r.ok, false);
  assert.match(r.errors.map((e) => e.message).join('\n'), /found 0/);
});

test('AC 1: two hubs is rejected', () => {
  const second = clone(HUB);
  const r = WorldDef.check([clone(HUB), second, clone(WORLD)]);
  assert.equal(r.ok, false);
  assert.match(r.errors.map((e) => e.message).join('\n'), /found 2/);
});

test('AC 1: a kind world record whose id is hub is rejected, naming the id', () => {
  const badWorld = { ...clone(WORLD), id: 'hub' };
  const r = WorldDef.check([clone(HUB), badWorld]);
  assert.equal(r.ok, false);
  const e = r.errors.find((x) => x.field === 'id');
  assert.ok(e, 'expected an error on the id field');
  assert.match(e.message, /"hub"/);
});

test('AC 1: a kind hub record with any id other than hub is rejected, naming the id', () => {
  const badHub = { ...clone(HUB), id: 'star-sanctuary' };
  const r = WorldDef.check([badHub, clone(WORLD)]);
  assert.equal(r.ok, false);
  const e = r.errors.find((x) => x.field === 'id');
  assert.ok(e, 'expected an error on the id field');
  assert.match(e.message, /star-sanctuary/);
});

test('AC 1: the kind hub record with id hub passes', () => {
  // errors comes from the vm realm, so compare length rather than deepEqual on arrays.
  const r = WorldDef.check([clone(HUB), clone(WORLD)]);
  assert.equal(r.ok, true);
  assert.equal(r.errors.length, 0);
});

test('AC 2: an unknown field foo is rejected, naming foo', () => {
  const r = WorldDef.check([clone(HUB), { ...clone(WORLD), foo: 1 }]);
  assert.equal(r.ok, false);
  const e = r.errors.find((x) => x.field === 'foo');
  assert.ok(e, 'expected an error on the foo field');
  assert.match(e.message, /foo/);
});

test('AC 2: a palette missing any one slot is rejected, naming that slot', () => {
  for (const slot of ['ground', 'stone', 'foliage', 'water', 'path', 'accent']) {
    const palette = clone(PALETTE);
    delete palette[slot];
    const r = WorldDef.check([clone(HUB), { ...clone(WORLD), palette }]);
    assert.equal(r.ok, false, `missing ${slot} should fail`);
    const e = r.errors.find((x) => x.field === `palette.${slot}`);
    assert.ok(e, `expected an error naming ${slot}`);
    assert.match(e.message, new RegExp(slot));
  }
});

test('AC 2: a palette with a seventh slot is rejected, naming the slot', () => {
  const palette = { ...clone(PALETTE), wood: 0x7a5230 };
  const r = WorldDef.check([clone(HUB), { ...clone(WORLD), palette }]);
  assert.equal(r.ok, false);
  const e = r.errors.find((x) => x.field === 'palette.wood');
  assert.ok(e, 'expected an error naming the seventh slot');
  assert.match(e.message, /wood/);
});

test('AC 3: fogType, shadows, lightCount and defines are each rejected citing rule 3', () => {
  for (const f of ['fogType', 'shadows', 'lightCount', 'defines']) {
    const r = WorldDef.check([clone(HUB), { ...clone(WORLD), [f]: 1 }]);
    assert.equal(r.ok, false, `${f} should fail`);
    const e = r.errors.find((x) => x.field === f);
    assert.ok(e, `expected an error naming ${f}`);
    assert.match(e.message, /rule 3/, `${f} message should cite rule 3`);
  }
});

test('AC 3: the schema object contains no shader-signature name', () => {
  const banned = new Set([
    'fogtype', 'fogmode', 'fog type', 'shadows', 'shadow', 'shadowmode', 'shadowmap',
    'castshadow', 'lightcount', 'lights', 'defines', 'materialdefines', 'shaderdefines',
  ]);
  const names = [];
  const walk = (v) => {
    if (typeof v === 'string') names.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') {
      for (const [k, val] of Object.entries(v)) { names.push(k); walk(val); }
    }
  };
  walk(WorldDef.SCHEMA);
  assert.ok(names.includes('gates') && names.includes('fog'), 'walk must visit the schema');
  const hits = names.filter((n) => banned.has(n.toLowerCase()));
  assert.deepEqual(hits, []);
});

test('an empty record list is rejected, not passed', () => {
  const r = WorldDef.check([]);
  assert.equal(r.ok, false);
  assert.equal(r.errors.length > 0, true);
});

test('a non-object record is reported without throwing', () => {
  const bad = [null, 42, 'hub', [], clone(HUB)];
  let r;
  assert.doesNotThrow(() => { r = WorldDef.check(bad); });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => /record 0 is not an object/.test(e.message)));
  assert.doesNotThrow(() => WorldDef.check(null));
});

// Story 013: plain values only, real colours only, kind and field mismatch.

// Deep copy of `base` with the value at a dotted path replaced (e.g. 'sky.day.top').
function recordWith(base, path, value) {
  const r = clone(base);
  const keys = path.split('.');
  const last = keys.pop();
  keys.reduce((o, k) => o[k], r)[last] = value;
  return r;
}

const BAD_COLOURS = ['red', '#5c8438', null, NaN, undefined, 1.5, '12', 0x1000000, -1];
const PALETTE_PATHS = ['ground', 'stone', 'foliage', 'water', 'path', 'accent'].map((s) => `palette.${s}`);
const STOPS = ['night', 'dawn', 'day'];
const STOP_COLOUR_PATHS = STOPS.flatMap((s) => ['top', 'middle', 'horizon'].map((k) => `sky.${s}.${k}`));
const TINT_PATHS = STOPS.flatMap((s) => ['sun', 'hemi'].map((k) => `sky.${s}.${k}`));
const MOON_PATHS = ['sky.moon'];
const ALL_COLOUR_PATHS = [...PALETTE_PATHS, ...STOP_COLOUR_PATHS, ...TINT_PATHS, ...MOON_PATHS];

test('AC 4: a function at a top-level field is rejected, naming the field', () => {
  const r = WorldDef.check([clone(HUB), recordWith(WORLD, 'name', () => 'Ruins')]);
  assert.equal(r.ok, false);
  const e = r.errors.find((x) => x.field === 'name');
  assert.ok(e, 'expected an error naming name');
  assert.match(e.message, /function/);
});

test('AC 4: a function nested in a record is rejected, naming the full path', () => {
  const nested = WorldDef.check([clone(HUB), recordWith(WORLD, 'terrain.deep', { fn: () => 1 })]);
  assert.equal(nested.ok, false);
  assert.ok(nested.errors.find((x) => x.field === 'terrain.deep.fn'), 'expected terrain.deep.fn');

  const inList = WorldDef.check([clone(HUB), recordWith(WORLD, 'motif', ['colonnade', () => 1])]);
  assert.equal(inList.ok, false);
  assert.ok(inList.errors.find((x) => x.field === 'motif[1]'), 'expected motif[1]');
});

test('AC 4: a function in a hub sky colour slot is rejected, naming that field', () => {
  const r = WorldDef.check([recordWith(HUB, 'sky.day.sun', () => 1), clone(WORLD)]);
  assert.equal(r.ok, false);
  assert.ok(r.errors.find((x) => x.field === 'sky.day.sun'), 'expected sky.day.sun');
});

test('AC 4: a cyclic record is checked without looping forever', () => {
  const cyc = clone(WORLD);
  cyc.self = cyc;
  let r;
  assert.doesNotThrow(() => { r = WorldDef.check([clone(HUB), cyc]); });
  assert.equal(r.ok, false);
});

test('AC 19: a bad value in any palette slot is rejected, naming that slot', () => {
  for (const path of PALETTE_PATHS) {
    for (const bad of BAD_COLOURS) {
      const r = WorldDef.check([clone(HUB), recordWith(WORLD, path, bad)]);
      assert.equal(r.ok, false, `${path} = ${String(bad)} should fail`);
      const e = r.errors.find((x) => x.field === path);
      assert.ok(e, `expected an error naming ${path} for ${String(bad)}`);
    }
  }
});

test('AC 19: a bad value in any sky stop top, middle or horizon is rejected, naming that field', () => {
  for (const path of STOP_COLOUR_PATHS) {
    for (const bad of BAD_COLOURS) {
      const r = WorldDef.check([clone(HUB), recordWith(WORLD, path, bad)]);
      assert.equal(r.ok, false, `${path} = ${String(bad)} should fail`);
      assert.ok(r.errors.find((x) => x.field === path), `expected an error naming ${path}`);
    }
  }
});

test('AC 19: a bad value in any sun or hemisphere tint is rejected, naming that field', () => {
  for (const path of TINT_PATHS) {
    for (const bad of BAD_COLOURS) {
      const r = WorldDef.check([clone(HUB), recordWith(WORLD, path, bad)]);
      assert.equal(r.ok, false, `${path} = ${String(bad)} should fail`);
      assert.ok(r.errors.find((x) => x.field === path), `expected an error naming ${path}`);
    }
  }
});

test('AC 19: a bad value in the moon colour is rejected, naming sky.moon', () => {
  for (const bad of BAD_COLOURS) {
    const r = WorldDef.check([clone(HUB), recordWith(WORLD, 'sky.moon', bad)]);
    assert.equal(r.ok, false, `moon = ${String(bad)} should fail`);
    assert.ok(r.errors.find((x) => x.field === 'sky.moon'), 'expected an error naming sky.moon');
  }
});

test('AC 19: a bad sky colour in a hub record is rejected, naming the field', () => {
  const r = WorldDef.check([recordWith(HUB, 'sky.day.top', '#87ceeb'), clone(WORLD)]);
  assert.equal(r.ok, false);
  assert.ok(r.errors.find((x) => x.field === 'sky.day.top'), 'expected sky.day.top');
});

test('AC 19: 0x000000 and 0xFFFFFF pass in every colour location', () => {
  for (const path of ALL_COLOUR_PATHS) {
    for (const edge of [0x000000, 0xFFFFFF]) {
      const r = WorldDef.check([clone(HUB), recordWith(WORLD, path, edge)]);
      assert.equal(r.ok, true, `${path} = ${edge} should pass`);
      assert.equal(r.errors.length, 0);
    }
  }
});

test('AC 19: a missing optional sky or moon is skipped without throwing', () => {
  const noMoon = clone(WORLD);
  delete noMoon.sky.moon;
  const noSky = clone(WORLD);
  delete noSky.sky;
  for (const rec of [noMoon, noSky]) {
    let r;
    assert.doesNotThrow(() => { r = WorldDef.check([clone(HUB), rec]); });
    assert.equal(r.errors.some((x) => /^sky/.test(x.field)), false, 'no colour error for a missing optional section');
  }
});

test('AC 19: odd sky, stop or palette values are rejected, naming the field, without throwing', () => {
  const empty = Object.create(null);
  const odd = [null, 5, 'x', [], empty, () => 1, undefined];
  for (const v of odd) {
    for (const path of ['sky', 'sky.day', 'palette']) {
      let r;
      assert.doesNotThrow(() => { r = WorldDef.check([clone(HUB), recordWith(WORLD, path, v)]); }, `${path} = ${typeof v}`);
      // An empty sky object has no stops, and missing stops are not checked yet (no presence check).
      if (path === 'sky' && v === empty) continue;
      assert.equal(r.ok, false, `${path} = ${typeof v} should be rejected`);
      assert.ok(r.errors.some((e) => e.field === path || e.field.startsWith(`${path}.`)), `${path} = ${typeof v} should name ${path}`);
    }
  }
});

test('AC 22: a hub carrying opensAfter or mechanic is rejected, naming the field', () => {
  for (const f of ['opensAfter', 'mechanic']) {
    const hub = clone(HUB);
    hub[f] = f === 'opensAfter' ? null : { verb: 'align-sundial', params: {}, introAt: 'obelisk' };
    const r = WorldDef.check([hub, clone(WORLD)]);
    assert.equal(r.ok, false, `hub carrying ${f} should fail`);
    const e = r.errors.find((x) => x.field === f);
    assert.ok(e, `expected an error naming ${f}`);
    assert.match(e.message, /hub/);
  }
});

test('AC 22: a world carrying gates is rejected, naming the field', () => {
  const r = WorldDef.check([clone(HUB), recordWith(WORLD, 'gates', [])]);
  assert.equal(r.ok, false);
  const e = r.errors.find((x) => x.field === 'gates');
  assert.ok(e, 'expected an error naming gates');
  assert.match(e.message, /world/);
});

test('AC 4: a very deeply nested record is checked without throwing, and a deep function is still found', () => {
  let deep = {};
  for (let i = 0; i < 50000; i++) deep = { c: deep };
  let r;
  assert.doesNotThrow(() => { r = WorldDef.check([clone(HUB), { ...clone(WORLD), terrain: deep }]); });
  assert.equal(r.ok, true);
  let inner = { fn() {} };
  for (let i = 0; i < 50000; i++) inner = { c: inner };
  r = WorldDef.check([clone(HUB), { ...clone(WORLD), terrain: inner }]);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => /is a function/.test(e.message)));
});

test('AC 4: a Map, Date, class instance, symbol key or hidden function is rejected, naming the path', () => {
  class Thing { m() {} }
  const hidden = Object.defineProperty({}, 'h', { value: () => 1, enumerable: false });
  const cases = [
    ['terrain.m', { m: new Map([['x', () => 1]]) }],
    ['terrain.d', { d: new Date(0) }],
    ['terrain.t', { t: new Thing() }],
    ['terrain.s', { s: { [Symbol('k')]: 1 } }],
    ['terrain.h.h', { h: hidden }],
  ];
  for (const [field, terrain] of cases) {
    const r = WorldDef.check([clone(HUB), { ...clone(WORLD), terrain }]);
    assert.equal(r.ok, false, `${field} should be rejected`);
    assert.ok(r.errors.some((e) => e.field === field && /rule 4/.test(e.message)), `expected an error naming ${field}`);
  }
});

test('AC 4: plain objects with no prototype still pass', () => {
  const terrain = Object.assign(Object.create(null), { a: 1, b: [1, 2] });
  const r = WorldDef.check([clone(HUB), { ...clone(WORLD), terrain }]);
  assert.equal(r.ok, true);
});

// Story 014: fog fill-in, ordering, curve bound and fogAt.

// Deep copy of `base` with the key at a dotted path removed (e.g. 'fog.fast.nearBase').
function withoutPath(base, path) {
  const r = clone(base);
  const keys = path.split('.');
  const last = keys.pop();
  delete keys.reduce((o, k) => o[k], r)[last];
  return r;
}

const FOG_QUALITIES = ['high', 'balanced', 'fast'];
const FOG_LEAVES = ['nearBase', 'nearOpen', 'farBase', 'farOpen'];
const FOG_PATHS = FOG_QUALITIES.flatMap((q) => FOG_LEAVES.map((k) => `fog.${q}.${k}`));

// Replaces one fog level in a clone of WORLD and checks the pair.
function checkFogLevel(q, level) {
  return WorldDef.check([clone(HUB), recordWith(WORLD, `fog.${q}`, level)]);
}

test('AC 5: each of the twelve fog values missing is rejected, naming that field', () => {
  assert.equal(FOG_PATHS.length, 12);
  for (const path of FOG_PATHS) {
    const r = WorldDef.check([clone(HUB), withoutPath(WORLD, path)]);
    assert.equal(r.ok, false, `${path} missing should fail`);
    assert.ok(r.errors.find((e) => e.field === path), `expected an error naming ${path}`);
  }
});

test('AC 5: a fog value that is not a finite number is rejected, naming the field', () => {
  for (const bad of ['20', null, NaN, Infinity, true]) {
    const r = WorldDef.check([clone(HUB), recordWith(WORLD, 'fog.fast.farOpen', bad)]);
    assert.equal(r.ok, false, `farOpen = ${String(bad)} should fail`);
    assert.ok(r.errors.find((e) => e.field === 'fog.fast.farOpen'), `expected fog.fast.farOpen for ${String(bad)}`);
  }
});

test('AC 5: a record with no fog block is rejected without throwing, naming fog.curve and each level value', () => {
  let r;
  assert.doesNotThrow(() => { r = WorldDef.check([clone(HUB), withoutPath(WORLD, 'fog')]); });
  assert.equal(r.ok, false);
  const fields = fieldsOf(r);
  assert.ok(fields.includes('fog.curve'), 'expected fog.curve');
  for (const path of FOG_PATHS) assert.ok(fields.includes(path), `expected ${path}`);
  assert.doesNotThrow(() => WorldDef.check([withoutPath(HUB, 'fog'), clone(WORLD)]));
});

test('AC 5: with all three quality levels filled the fog block passes', () => {
  const r = WorldDef.check([clone(HUB), clone(WORLD)]);
  assert.equal(r.ok, true);
  assert.equal(r.errors.length, 0);
});

test('AC 14: fogAt on High with Sunlit Ruins values gives near 42, 47, 52 and far 124, 147, 170', () => {
  const near = [0, 0.5, 1].map((p) => WorldDef.fogAt(FOG, 'high', p).near);
  const far = [0, 0.5, 1].map((p) => WorldDef.fogAt(FOG, 'high', p).far);
  assert.deepEqual([...near], [42, 47, 52]);
  assert.deepEqual([...far], [124, 147, 170]);
});

test('AC 14: fogAt on Fast with Sunlit Ruins values gives near 26, 29, 32 and far 78, 88, 98', () => {
  const near = [0, 0.5, 1].map((p) => WorldDef.fogAt(FOG, 'fast', p).near);
  const far = [0, 0.5, 1].map((p) => WorldDef.fogAt(FOG, 'fast', p).far);
  assert.deepEqual([...near], [26, 29, 32]);
  assert.deepEqual([...far], [78, 88, 98]);
});

test('AC 14: fogAt honours a non-1 curve (curve 2 at p 0.5 uses p squared)', () => {
  const fog = { ...clone(FOG), curve: 2 };
  const at = WorldDef.fogAt(fog, 'high', 0.5);
  assert.equal(at.near, 44.5);
  assert.equal(at.far, 135.5);
});

test('AC 14: fogAt returns null for an unknown quality name or p outside 0 to 1', () => {
  assert.equal(WorldDef.fogAt(FOG, 'medium', 0.5), null);
  assert.equal(WorldDef.fogAt(FOG, 'curve', 0.5), null);
  for (const p of [-0.1, 1.5, NaN]) assert.equal(WorldDef.fogAt(FOG, 'high', p), null, `p = ${String(p)}`);
});

test('AC 14: nearBase at or above farBase is rejected, naming both base fields', () => {
  for (const [nearBase, farBase] of [[130, 124], [124, 124]]) {
    for (const q of FOG_QUALITIES) {
      const level = { ...clone(FOG.high), nearBase, farBase };
      const r = checkFogLevel(q, level);
      assert.equal(r.ok, false, `${q} nearBase ${nearBase} vs farBase ${farBase} should fail`);
      assert.ok(r.errors.find((e) => e.field === `fog.${q}.nearBase`), `expected fog.${q}.nearBase`);
      assert.ok(r.errors.find((e) => e.field === `fog.${q}.farBase`), `expected fog.${q}.farBase`);
    }
  }
});

test('AC 14: near end at or past far end is rejected, naming the open fields', () => {
  const r = checkFogLevel('high', { ...clone(FOG.high), nearOpen: 200 });
  assert.equal(r.ok, false);
  assert.ok(r.errors.find((e) => e.field === 'fog.high.nearOpen'), 'expected fog.high.nearOpen');
  assert.ok(r.errors.find((e) => e.field === 'fog.high.farOpen'), 'expected fog.high.farOpen');
});

test('AC 14: a negative nearOpen is rejected, naming fog.high.nearOpen', () => {
  const r = checkFogLevel('high', { ...clone(FOG.high), nearOpen: -1 });
  assert.equal(r.ok, false);
  assert.ok(r.errors.find((e) => e.field === 'fog.high.nearOpen' && /negative/.test(e.message)));
});

test('AC 14: a negative farOpen is rejected, naming fog.high.farOpen', () => {
  const r = checkFogLevel('high', { ...clone(FOG.high), farOpen: -1 });
  assert.equal(r.ok, false);
  assert.ok(r.errors.find((e) => e.field === 'fog.high.farOpen' && /negative/.test(e.message)));
});

test('AC 14: near end exactly equal to far end is rejected, naming the open fields', () => {
  const r = checkFogLevel('high', { nearBase: 42, nearOpen: 10, farBase: 52, farOpen: 0 });
  assert.equal(r.ok, false);
  assert.ok(r.errors.find((e) => e.field === 'fog.high.nearOpen'), 'expected fog.high.nearOpen');
  assert.ok(r.errors.find((e) => e.field === 'fog.high.farOpen'), 'expected fog.high.farOpen');
});

test('AC 14: a zero open passes (only negative opens are rejected)', () => {
  for (const k of ['nearOpen', 'farOpen']) {
    const r = checkFogLevel('high', { ...clone(FOG.high), [k]: 0 });
    assert.equal(r.ok, true, `${k} = 0 should pass`);
  }
});

test('AC 14: near end past the far base but below the far end (40, 30, 60, 60) passes', () => {
  const r = checkFogLevel('high', { nearBase: 40, nearOpen: 30, farBase: 60, farOpen: 60 });
  assert.equal(r.ok, true);
  assert.equal(r.errors.length, 0);
});

test('AC 21: fog.curve of 0.49, 0, -1, 3.01, NaN, a string or null is rejected, naming fog.curve', () => {
  for (const bad of [0.49, 0, -1, 3.01, NaN, '1', null]) {
    const r = WorldDef.check([clone(HUB), recordWith(WORLD, 'fog.curve', bad)]);
    assert.equal(r.ok, false, `curve = ${String(bad)} should fail`);
    assert.ok(r.errors.find((e) => e.field === 'fog.curve'), `expected fog.curve for ${String(bad)}`);
  }
});

test('AC 21: fog.curve of 0.5 and 3 pass', () => {
  for (const edge of [0.5, 3]) {
    const r = WorldDef.check([clone(HUB), recordWith(WORLD, 'fog.curve', edge)]);
    assert.equal(r.ok, true, `curve = ${edge} should pass`);
    assert.equal(r.errors.length, 0);
  }
});

test('AC 14: a fog level whose far or near end overflows to Infinity is rejected', () => {
  const huge = { nearBase: 1, nearOpen: 0, farBase: 1e308, farOpen: 1e308 };
  let r = WorldDef.check([clone(HUB), recordWith(WORLD, 'fog.high', huge)]);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.field === 'fog.high.farOpen' && /too large/.test(e.message)));
  r = WorldDef.check([clone(HUB), recordWith(WORLD, 'fog.high', { nearBase: 1e308, nearOpen: 1e308, farBase: 1, farOpen: 1 })]);
  assert.ok(r.errors.some((e) => e.field === 'fog.high.nearOpen' && /too large/.test(e.message)));
});

test('AC 14: fogAt returns null for a p that is not a number', () => {
  for (const p of [null, '', [], false, true, '0.5', [0.5], undefined]) {
    assert.equal(WorldDef.fogAt(FOG, 'high', p), null, `p = ${JSON.stringify(p)}`);
  }
});
