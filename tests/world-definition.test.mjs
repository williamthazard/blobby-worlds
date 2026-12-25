import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Loads music-keys.js then worlddef.js into one fresh context, as index.html does
// (worlddef.js reads keySteps and MUSIC_KEY_CONFIG as bare globals). The optional
// musicSource replaces music-keys.js, to test that the step limit is read from config.
// If worlddef.js stops defining WorldDef, the ReferenceError fails this whole file.
function loadWorldDef(musicSource) {
  const music = musicSource ?? fs.readFileSync(new URL('../music-keys.js', import.meta.url), 'utf8');
  const code = fs.readFileSync(new URL('../worlddef.js', import.meta.url), 'utf8');
  const sandbox = { Math, Number, Array, Object, Set, console };
  vm.runInNewContext(music + '\n' + code + '\nthis.__WorldDef = WorldDef;', sandbox);
  return sandbox.__WorldDef;
}

const RawWorldDef = loadWorldDef();

// The shipped registry holds only wake-stone, so the shared WorldDef binding injects a test registry by
// default: the fixture WORLD names "align-sundial" and "test-verb" is the AC 9 verb.
// A test passes its own opts.verbRegistry to override; RawWorldDef is the untouched module.
const TEST_VERBS = { 'align-sundial': {}, 'test-verb': { strength: [1, 5] } };
const WorldDef = { ...RawWorldDef, check: (records, opts) => RawWorldDef.check(records, { verbRegistry: TEST_VERBS, ...opts }) };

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
    assert.equal(r.errors.some((x) => /^sky\./.test(x.field)), false, 'no colour error for a missing optional section (a missing sky itself is rule 10)');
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
    const e = r.errors.find((x) => x.field === 'fog.curve');
    assert.ok(e, `expected fog.curve for ${String(bad)}`);
    if (typeof bad === 'number' && Number.isFinite(bad)) assert.match(e.message, /fog\.curve must be from 0\.5 to 3, not /);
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

// Story 016: the chain (AC 7), the keys (AC 8, Music AC 17) and the unbuilt-link warning (AC 24).
// Hub key 8B. Keys used below: 9B (1 step), 8A (1), 7B (1), 6B (2), 6A (3), 5B (3), 5A (4), 4B (4).

// A world record with its own id, link and key (the fixture WORLD is key 9B, opensAfter null).
const worldAt = (id, opensAfter, key = '9B', extra = {}) => ({ ...clone(WORLD), id, opensAfter, key, ...extra });
const fieldErrors = (r, field) => r.errors.filter((e) => e.field === field);
const musicSource = () => fs.readFileSync(new URL('../music-keys.js', import.meta.url), 'utf8');

test('AC 7: a two-world cycle behind a first world is rejected with one cycle error', () => {
  const r = WorldDef.check([clone(HUB), worldAt('first', null), worldAt('a', 'b', '7B'), worldAt('b', 'a', '6B')]);
  assert.equal(r.ok, false);
  const chain = fieldErrors(r, 'opensAfter');
  assert.equal(chain.length, 1, 'one cycle, one error');
  assert.match(chain[0].message, /cycle/);
  assert.match(chain[0].message, /a -> b -> a/);
});

test('AC 7: a world that opens after itself is a cycle, one error', () => {
  const r = WorldDef.check([clone(HUB), worldAt('first', null), worldAt('s', 's', '7B')]);
  assert.equal(r.ok, false);
  const chain = fieldErrors(r, 'opensAfter');
  assert.equal(chain.length, 1);
  assert.equal(chain[0].id, 's');
  assert.match(chain[0].message, /s -> s/);
});

test('AC 7: a three-world cycle is rejected with one cycle error', () => {
  const r = WorldDef.check([clone(HUB), worldAt('first', null), worldAt('a', 'b', '7B'), worldAt('b', 'c', '6B'), worldAt('c', 'a', '6A')]);
  assert.equal(r.ok, false);
  const chain = fieldErrors(r, 'opensAfter');
  assert.equal(chain.length, 1);
  assert.match(chain[0].message, /cycle/);
  assert.match(chain[0].message, /a -> b -> c -> a/);
});

test('AC 7: two worlds opening after the same world are rejected, one error naming both', () => {
  const r = WorldDef.check([clone(HUB), worldAt('first', null), worldAt('a', 'first', '7B'), worldAt('b', 'first', '6B')]);
  assert.equal(r.ok, false);
  const chain = fieldErrors(r, 'opensAfter');
  assert.equal(chain.length, 1);
  assert.match(chain[0].message, /"a"/);
  assert.match(chain[0].message, /"b"/);
});

test('AC 7: a dangling opensAfter id is rejected, naming both ids', () => {
  const r = WorldDef.check([clone(HUB), worldAt('first', null), worldAt('a', 'nowhere', '7B')]);
  assert.equal(r.ok, false);
  const e = fieldErrors(r, 'opensAfter');
  assert.equal(e.length, 1);
  assert.equal(e[0].id, 'a');
  assert.match(e[0].message, /"a"/);
  assert.match(e[0].message, /"nowhere"/);
});

test('AC 7: an opensAfter naming the hub is dangling, since the hub is not a world', () => {
  const r = WorldDef.check([clone(HUB), worldAt('first', null), worldAt('a', 'hub', '7B')]);
  assert.equal(r.ok, false);
  assert.ok(fieldErrors(r, 'opensAfter').some((e) => /"hub"/.test(e.message)));
});

test('AC 7: zero first worlds is rejected, saying found 0', () => {
  const r = WorldDef.check([clone(HUB), worldAt('a', 'b', '7B'), worldAt('b', 'a', '6B')]);
  assert.equal(r.ok, false);
  assert.ok(fieldErrors(r, 'opensAfter').some((e) => /found 0/.test(e.message)));
});

test('AC 7: two first worlds are rejected, saying found 2 and naming both', () => {
  const r = WorldDef.check([clone(HUB), worldAt('x', null, '9B'), worldAt('y', null, '7B')]);
  assert.equal(r.ok, false);
  const e = fieldErrors(r, 'opensAfter');
  assert.equal(e.length, 1);
  assert.match(e[0].message, /found 2/);
  assert.match(e[0].message, /"x"/);
  assert.match(e[0].message, /"y"/);
});

test('AC 7: a valid chain given in shuffled order passes', () => {
  const r = WorldDef.check([
    clone(HUB),
    worldAt('d', 'c', '6B'),
    worldAt('b', 'a', '8A'),
    worldAt('a', null, '9B'),
    worldAt('c', 'b', '7B'),
  ]);
  assert.equal(r.ok, true);
  assert.equal(r.errors.length, 0);
});

test('AC 7: a single world with opensAfter null passes', () => {
  const r = WorldDef.check([clone(HUB), worldAt('only', null, '9B')]);
  assert.equal(r.ok, true);
  assert.equal(r.errors.length, 0);
});

test('AC 7: an opensAfter that is a number, an object or an array is rejected without throwing', () => {
  for (const bad of [42, {}, ['first'], Object.create(null)]) {
    let r;
    assert.doesNotThrow(() => { r = WorldDef.check([clone(HUB), worldAt('first', null), worldAt('a', bad, '7B')]); });
    assert.equal(r.ok, false);
    const e = fieldErrors(r, 'opensAfter');
    assert.equal(e.length, 1);
    assert.equal(e[0].id, 'a');
  }
});

test('AC 7: a 200-world chain given in reverse order passes with no stack problems', () => {
  const worlds = [];
  for (let i = 0; i < 200; i++) worlds.push(worldAt(`w${i}`, i === 0 ? null : `w${i - 1}`, '9B'));
  worlds.reverse();
  let r;
  assert.doesNotThrow(() => { r = WorldDef.check([clone(HUB), ...worlds]); });
  // 200 worlds cannot all have distinct keys within 3 steps of 8B, so only the chain is asserted.
  assert.equal(fieldErrors(r, 'opensAfter').length, 0);
});

test('AC 7: a cycle in a 200-world chain is one cycle error, found without recursion', () => {
  const worlds = [];
  for (let i = 0; i < 200; i++) worlds.push(worldAt(`w${i}`, i === 0 ? 'w199' : `w${i - 1}`, '9B'));
  let r;
  assert.doesNotThrow(() => { r = WorldDef.check([clone(HUB), ...worlds.reverse()]); });
  const cycles = fieldErrors(r, 'opensAfter').filter((e) => /cycle/.test(e.message));
  assert.equal(cycles.length, 1);
});

test('AC 8: keys 13A, 0B and 1C are each rejected, naming the field key', () => {
  for (const bad of ['13A', '0B', '1C']) {
    const r = WorldDef.check([clone(HUB), worldAt('w', null, bad)]);
    assert.equal(r.ok, false, `${bad} should fail`);
    const e = fieldErrors(r, 'key');
    assert.equal(e.length, 1, `${bad}: one key error, not a duplicate`);
    assert.equal(e[0].id, 'w');
    assert.match(e[0].message, /1A to 12B/);
  }
});

test('AC 8: a key that is not a string is rejected under field key, without throwing', () => {
  for (const bad of [5, null, undefined, ['8B'], {}]) {
    let r;
    // Set key directly: worldAt's default parameter would turn undefined into 9B.
    assert.doesNotThrow(() => { r = WorldDef.check([clone(HUB), { ...worldAt('w', null), key: bad }]); }, `key = ${typeof bad}`);
    assert.equal(r.ok, false);
    assert.equal(fieldErrors(r, 'key').length, 1);
  }
});

test('AC 8: a missing key is reported once, under field key, as missing', () => {
  const r = WorldDef.check([clone(HUB), withoutPath(worldAt('w', null), 'key')]);
  assert.equal(r.ok, false);
  const e = fieldErrors(r, 'key');
  assert.equal(e.length, 1);
  assert.match(e[0].message, /missing/);
});

test('AC 8: a hub key that is not a string is rejected under field key, without throwing', () => {
  let r;
  assert.doesNotThrow(() => { r = WorldDef.check([recordWith(HUB, 'key', 13), clone(WORLD)]); });
  assert.equal(r.ok, false);
  assert.equal(fieldErrors(r, 'key').length, 1);
});

test('AC 8: two worlds with one key are rejected, naming both ids', () => {
  const r = WorldDef.check([clone(HUB), worldAt('a', null, '7B'), worldAt('b', 'a', '7B')]);
  assert.equal(r.ok, false);
  const e = fieldErrors(r, 'key');
  assert.equal(e.length, 1);
  assert.match(e[0].message, /"a"/);
  assert.match(e[0].message, /"b"/);
  assert.match(e[0].message, /7B/);
});

test('AC 8: three worlds with one key report one error naming all three', () => {
  const r = WorldDef.check([clone(HUB), worldAt('x', null, '7B'), worldAt('y', 'x', '7B'), worldAt('z', 'y', '7B')]);
  assert.equal(r.ok, false);
  const e = fieldErrors(r, 'key');
  assert.equal(e.length, 1, 'one error per key group, not per pair');
  for (const id of ['x', 'y', 'z']) assert.match(e[0].message, new RegExp(`"${id}"`));
});

test('AC 8: the hub and a world with the same key pass', () => {
  const r = WorldDef.check([clone(HUB), worldAt('w', null, '8B')]);
  assert.equal(r.ok, true);
  assert.equal(r.errors.length, 0);
});

test('AC 8: hub 8B with a world at 5A (4 steps) is rejected, naming the id and both keys', () => {
  const r = WorldDef.check([clone(HUB), worldAt('far', null, '5A')]);
  assert.equal(r.ok, false);
  const e = fieldErrors(r, 'key');
  assert.equal(e.length, 1);
  assert.equal(e[0].id, 'far');
  assert.match(e[0].message, /"far"/);
  assert.match(e[0].message, /"5A"/);
  assert.match(e[0].message, /"8B"/);
});

test('AC 8: hub 8B with a world at 5B (3 steps) passes', () => {
  const r = WorldDef.check([clone(HUB), worldAt('near', null, '5B')]);
  assert.equal(r.ok, true);
  assert.equal(r.errors.length, 0);
});

test('Music AC 17: a world key 4 steps from hub 8B (5A) fails the boot check', () => {
  const r = WorldDef.check([clone(HUB), worldAt('w', null, '5A')]);
  assert.equal(r.ok, false);
  assert.ok(fieldErrors(r, 'key').some((e) => e.id === 'w'));
});

test('AC 8 boundary: 3 steps passes and 4 fails, for a letter change and for none', () => {
  // 6A = 2 steps + letter change = 3 (pass); 5B = 3 (pass); 5A = 3 + letter = 4 (fail); 4B = 4 (fail).
  for (const [key, pass] of [['6A', true], ['5B', true], ['5A', false], ['4B', false]]) {
    const r = WorldDef.check([clone(HUB), worldAt('w', null, key)]);
    assert.equal(r.ok, pass, `${key} vs 8B`);
    assert.equal(fieldErrors(r, 'key').length === 0, pass, `${key} key error`);
  }
});

test('Music AC 17 config: the step limit is read from MUSIC_KEY_CONFIG, not written in worlddef.js', () => {
  const src = musicSource();
  assert.ok(src.includes('key_max_steps: 3'), 'fixture assumes the shipped limit of 3');
  const wider = loadWorldDef(src.replace('key_max_steps: 3', 'key_max_steps: 4'));
  assert.equal(wider.check([clone(HUB), worldAt('w', null, '5A')], { verbRegistry: TEST_VERBS }).ok, true, '5A passes when the limit is 4');
  assert.equal(WorldDef.check([clone(HUB), worldAt('w', null, '5A')]).ok, false, 'and fails at the shipped limit of 3');
});

test('AC 24: a built world opening after an unbuilt world passes with exactly one warning naming both ids', () => {
  const r = WorldDef.check([clone(HUB), worldAt('first', null, '9B', { built: false }), worldAt('second', 'first', '7B')]);
  assert.equal(r.ok, true);
  assert.equal(r.errors.length, 0);
  assert.equal(r.warnings.length, 1);
  assert.equal(r.warnings[0].id, 'second');
  assert.equal(r.warnings[0].field, 'opensAfter');
  assert.match(r.warnings[0].message, /"first"/);
  assert.match(r.warnings[0].message, /"second"/);
});

test('AC 24: a built world opening after a built world gives no warning', () => {
  const r = WorldDef.check([clone(HUB), worldAt('first', null, '9B'), worldAt('second', 'first', '7B')]);
  assert.equal(r.ok, true);
  assert.equal(r.warnings.length, 0);
});

test('AC 24: an unbuilt world takes part in the chain and key checks (shared link and shared key)', () => {
  const shared = WorldDef.check([clone(HUB), worldAt('u', null, '9B', { built: false }), worldAt('a', 'u', '7B'), worldAt('b', 'u', '6B')]);
  assert.equal(shared.ok, false);
  assert.equal(fieldErrors(shared, 'opensAfter').length, 1);
  const key = WorldDef.check([clone(HUB), worldAt('u', null, '7B', { built: false }), worldAt('b', 'u', '7B')]);
  assert.equal(key.ok, false);
  assert.equal(fieldErrors(key, 'key').length, 1);
});

test('all paths return a warnings array: early return, empty list and a normal pass', () => {
  const early = WorldDef.check('not a list');
  assert.equal(early.ok, false);
  assert.equal(early.warnings.length, 0);
  assert.equal(WorldDef.check([]).warnings.length, 0);
  assert.equal(WorldDef.check([clone(HUB), clone(WORLD)]).warnings.length, 0);
});

test('a world-free list still passes the chain checks (no worlds, nothing to say about the chain)', () => {
  const r = WorldDef.check([clone(HUB)]);
  assert.equal(r.ok, true);
  assert.equal(fieldErrors(r, 'opensAfter').length, 0);
});

// Code review of story 016: pin order independence and the exact behaviour the criteria name.

test('AC 7: one cycle gives the same id and message whatever the record order', () => {
  const two = [worldAt('a', 'b', '7B'), worldAt('b', 'a', '6B')];
  const three = [worldAt('c', 'a', '6A'), worldAt('b', 'c', '6B'), worldAt('a', 'b', '7B')];
  for (const [cycle, text] of [[two, 'a -> b -> a'], [three, 'a -> b -> c -> a']]) {
    for (const order of [cycle, [...cycle].reverse()]) {
      const chain = fieldErrors(WorldDef.check([clone(HUB), worldAt('first', null), ...order]), 'opensAfter');
      assert.equal(chain.length, 1);
      assert.equal(chain[0].id, 'a', 'the smallest id in the cycle');
      assert.equal(chain[0].message, `opensAfter forms a cycle: ${text} (rule 7)`);
    }
  }
});

test('AC 7: a world leading into a cycle is not named in the cycle', () => {
  const r = WorldDef.check([clone(HUB), worldAt('first', null), worldAt('b', 'c', '7B'), worldAt('c', 'd', '6B'), worldAt('d', 'c', '6A')]);
  const chain = fieldErrors(r, 'opensAfter').filter((e) => /cycle/.test(e.message));
  assert.equal(chain.length, 1);
  assert.equal(chain[0].id, 'c');
  assert.match(chain[0].message, /: c -> d -> c \(/);
});

test('AC 7: an opensAfter of undefined, 0 or an empty string is one error and not a first world', () => {
  for (const link of [undefined, 0, '']) {
    const chain = fieldErrors(WorldDef.check([clone(HUB), worldAt('first', null), worldAt('b', link, '7B')]), 'opensAfter');
    assert.equal(chain.length, 1, `opensAfter ${JSON.stringify(link)}`);
    assert.equal(chain[0].id, 'b');
    assert.doesNotMatch(chain[0].message, /found/);
  }
});

test('AC 7: a non-string opensAfter says it must be a world id or null', () => {
  const chain = fieldErrors(WorldDef.check([clone(HUB), worldAt('first', null), worldAt('b', 5, '7B')]), 'opensAfter');
  assert.equal(chain.length, 1);
  assert.match(chain[0].message, /must be a world id or null, not 5/);
});

test('AC 7: a single world with a dangling opensAfter is rejected', () => {
  const r = WorldDef.check([clone(HUB), worldAt('a', 'nowhere')]);
  assert.equal(r.ok, false);
  assert.ok(fieldErrors(r, 'opensAfter').some((e) => e.id === 'a' && /names no world/.test(e.message)));
  assert.ok(fieldErrors(r, 'opensAfter').some((e) => e.id === null && /found 0 \(rule 7\)/.test(e.message)));
});

test('AC 7: first worlds and shared links are reported under the smallest id, names sorted', () => {
  const firsts = fieldErrors(WorldDef.check([clone(HUB), worldAt('b', null, '7B'), worldAt('a', null)]), 'opensAfter');
  assert.match(firsts[0].message, /found 2: "a", "b" \(rule 7\)/);
  const shared = fieldErrors(WorldDef.check([clone(HUB), worldAt('first', null), worldAt('z', 'first', '7B'), worldAt('m', 'first', '6B')]), 'opensAfter');
  assert.equal(shared.length, 1);
  assert.equal(shared[0].id, 'm');
  assert.match(shared[0].message, /worlds "m", "z" all open after "first"/);
});

test('AC 7: with a duplicate id only the first copy is linked', () => {
  const r = WorldDef.check([clone(HUB), worldAt('a', null), worldAt('a', 'nowhere', '7B')]);
  assert.ok(r.errors.some((e) => e.field === 'id'));
  assert.equal(fieldErrors(r, 'opensAfter').length, 0, 'the second copy is not walked');
});

test('AC 8: a shared key is reported under the smallest id, names sorted', () => {
  const keys = fieldErrors(WorldDef.check([clone(HUB), worldAt('z', null, '7B'), worldAt('a', 'z', '7B')]), 'key');
  assert.equal(keys.length, 1);
  assert.equal(keys[0].id, 'a');
  assert.match(keys[0].message, /worlds "a", "z" share key "7B"/);
});

test('AC 8: two worlds with the same unreadable key get the shape error each, not a shared-key error', () => {
  const keys = fieldErrors(WorldDef.check([clone(HUB), worldAt('a', null, '13A'), worldAt('b', 'a', '13A')]), 'key');
  assert.equal(keys.length, 2);
  assert.ok(keys.every((e) => /must be 1A to 12B/.test(e.message)));
});

test('AC 8: a world listed before the hub is measured from the hub key', () => {
  const keys = fieldErrors(WorldDef.check([worldAt('a', null, '3A'), clone(HUB)]), 'key');
  assert.equal(keys.length, 1);
  assert.match(keys[0].message, /"3A" is 6 steps from the hub key "8B"/);
});

test('AC 8: with two hubs, distance is measured from the first hub', () => {
  const second = { ...clone(HUB), id: 'hub2', key: '3A' };
  const r = WorldDef.check([clone(HUB), second, worldAt('a', null, '9B')]);
  assert.ok(r.errors.some((e) => e.field === 'kind'), 'two hubs are rejected');
  assert.equal(fieldErrors(r, 'key').length, 0, '9B is 1 step from the first hub, 8B');
});

test('AC 7: a world whose id is not a string is not linked into the chain', () => {
  const r = WorldDef.check([clone(HUB), worldAt('a', null), worldAt(5, 'nowhere', '7B')]);
  assert.ok(r.errors.some((e) => e.field === 'id'), 'the bad id is reported');
  assert.equal(fieldErrors(r, 'opensAfter').length, 0, 'its link is not walked');
});

test('AC 24: the warning needs built exactly true on the world and exactly false on the one it opens after', () => {
  const sourceNotTrue = WorldDef.check([clone(HUB), worldAt('a', null, '9B', { built: false }), worldAt('b', 'a', '7B', { built: 'yes' })]);
  assert.equal(sourceNotTrue.warnings.length, 0, 'built "yes" is not built: true');
  const target = worldAt('a', null, '9B');
  delete target.built;
  const targetNotFalse = WorldDef.check([clone(HUB), target, worldAt('b', 'a', '7B')]);
  assert.equal(targetNotFalse.warnings.length, 0, 'a missing built is not built: false');
});

test('AC 24: an unbuilt world opening after an unbuilt or a built world gives no warning', () => {
  const afterUnbuilt = WorldDef.check([clone(HUB), worldAt('a', null, '9B', { built: false }), worldAt('b', 'a', '7B', { built: false })]);
  assert.equal(afterUnbuilt.warnings.length, 0);
  const afterBuilt = WorldDef.check([clone(HUB), worldAt('a', null, '9B'), worldAt('b', 'a', '7B', { built: false })]);
  assert.equal(afterBuilt.warnings.length, 0);
});

// Story 019: the progress guard (AC 12), the sky blend and its curve bound (AC 13), and
// reproduction of today's sky from env.js (AC 15).

// Loads env.js in a vm sandbox with a Color mock (r, g, b as 0..1 floats), as env.test.mjs does.
// A line is added inside the Env closure so PAL_SKY, which env.js does not export, can be read.
function loadEnvForSky() {
  class Color {
    constructor(hex = 0xffffff) { this.r = 1; this.g = 1; this.b = 1; this.set(hex); }
    set(v) {
      this.r = ((v >> 16) & 255) / 255;
      this.g = ((v >> 8) & 255) / 255;
      this.b = (v & 255) / 255;
      return this;
    }
  }
  const src = fs.readFileSync(new URL('../env.js', import.meta.url), 'utf8');
  const anchor = "  if (typeof window !== 'undefined') window.Env = api;";
  const code = src.replace(anchor, `  api.__PAL = PAL_SKY;\n${anchor}`);
  assert.notEqual(code, src, 'the PAL_SKY anchor line was not found in env.js');
  const sandbox = { THREE: { Color }, Math, console, location: { protocol: 'https:' } };
  sandbox.window = sandbox;
  vm.runInNewContext(code + '\nthis.__Env = Env;', sandbox);
  return sandbox.__Env;
}

// A colour as its 0xRRGGBB number, from a mock Color with 0..1 channels.
const hexOf = (c) => (Math.round(c.r * 255) << 16) | (Math.round(c.g * 255) << 8) | Math.round(c.b * 255);

// The five colours of a band, in the order skyBand returns them.
const bandColours = (b) => [b.top, b.middle, b.horizon, b.sun, b.hemisphere];
const stopColours = (s) => [s.top, s.middle, s.horizon, s.sun, s.hemi];

test('AC 12: total 0 gives p 0', () => {
  assert.equal(WorldDef.progress(0, 0), 0);
  assert.equal(WorldDef.progress(5, 0), 0);
});

test('AC 12: a non-number lit gives p 0', () => {
  for (const lit of [NaN, '3', undefined, null]) {
    assert.equal(WorldDef.progress(lit, 8), 0, `lit = ${String(lit)}`);
  }
});

test('AC 12: lit 9 of 8 gives 1, and lit 3 of 8 gives 0.375', () => {
  assert.equal(WorldDef.progress(9, 8), 1);
  assert.equal(WorldDef.progress(3, 8), 0.375);
});

test('AC 12: a total of NaN, a string, undefined, -3 or Infinity gives p 0, never NaN', () => {
  for (const total of [NaN, '8', undefined, -3, Infinity]) {
    const p = WorldDef.progress(3, total);
    assert.equal(p, 0, `total = ${String(total)}`);
    assert.ok(!Number.isNaN(p));
  }
});

test('AC 12: a negative lit gives p 0', () => {
  assert.equal(WorldDef.progress(-2, 8), 0);
});

test('AC 12: a fractional total still divides; a negative total gives 0 even with a negative lit', () => {
  assert.equal(WorldDef.progress(0.25, 0.5), 0.5);
  assert.equal(WorldDef.progress(-2, -3), 0);
  assert.equal(WorldDef.progress(Infinity, Infinity), 0, 'an infinite total gives 0, never NaN');
  assert.equal(WorldDef.progress(Infinity, 8), 1, 'an infinite lit is a number, clamped to 1');
});

test('AC 13: for k 0.5, 1, 2 and 3, p 0 gives exactly night and p 1 exactly day', () => {
  for (const k of [0.5, 1, 2, 3]) {
    assert.deepEqual(bandColours(WorldDef.skyBand(SKY, k, 0)), stopColours(SKY.night), `k = ${k}, p = 0`);
    assert.deepEqual(bandColours(WorldDef.skyBand(SKY, k, 1)), stopColours(SKY.day), `k = ${k}, p = 1`);
  }
});

test('AC 13: with k 1, p 0.5 gives exactly dawn', () => {
  assert.deepEqual(bandColours(WorldDef.skyBand(SKY, 1, 0.5)), stopColours(SKY.dawn));
});

test('AC 13: over 101 samples of p, q never decreases (k 0.5, 1 and 3)', () => {
  for (const k of [0.5, 1, 3]) {
    let prev = -1;
    for (let i = 0; i <= 100; i++) {
      const q = WorldDef.skyBand(SKY, k, i / 100).q;
      assert.ok(q >= prev, `k = ${k}, p = ${i / 100}: q ${q} fell below ${prev}`);
      prev = q;
    }
  }
});

test('AC 13: q is p to the power k', () => {
  assert.equal(WorldDef.skyBand(SKY, 2, 0.5).q, 0.25);
  assert.equal(WorldDef.skyBand(SKY, 0.5, 0.25).q, 0.5);
  assert.equal(WorldDef.skyBand(SKY, 1, 0.3).q, 0.3);
});

test('AC 13: between stops each 8-bit channel is lerped and rounded, per stop field', () => {
  const stop = (v) => ({ top: v, middle: v << 8, horizon: v << 16, sun: v, hemi: v << 8 });
  const stops = { night: stop(0), dawn: stop(3), day: stop(9) };
  // k 1, p 0.25: q 0.25, night to dawn at t 0.5 -> 1.5 rounds to 2.
  const low = WorldDef.skyBand(stops, 1, 0.25);
  assert.deepEqual(bandColours(low), [2, 2 << 8, 2 << 16, 2, 2 << 8]);
  // k 1, p 0.45: just below the split, still night to dawn at t 0.9 -> 2.7 rounds to 3
  // (from the dawn side it would be 3 + 6 * -0.1 = 2.4 -> 2).
  assert.equal(WorldDef.skyBand(stops, 1, 0.45).top, 3);
  // k 1, p 0.75: q 0.75, dawn to day at t 0.5 -> 6.
  const high = WorldDef.skyBand(stops, 1, 0.75);
  assert.deepEqual(bandColours(high), [6, 6 << 8, 6 << 16, 6, 6 << 8]);
});

test('AC 13: a sky missing a stop gives null at every p instead of throwing', () => {
  for (const gone of ['night', 'dawn', 'day']) {
    const sky = clone(SKY);
    delete sky[gone];
    for (const p of [0, 0.25, 0.5, 0.75, 1]) {
      assert.equal(WorldDef.skyBand(sky, 1, p), null, `no ${gone}, p = ${p}`);
    }
  }
  assert.equal(WorldDef.skyBand(null, 1, 0.5), null);
  assert.equal(WorldDef.skyBand({ ...SKY, dawn: null }, 1, 0.5), null);
});

test('AC 13: k of 0.49, 0, -1, 3.01, NaN, a string, null or missing gives null', () => {
  for (const bad of [0.49, 0, -1, 3.01, NaN, '1', null, undefined]) {
    assert.equal(WorldDef.skyBand(SKY, bad, 0.5), null, `k = ${String(bad)}`);
  }
});

test('AC 13: k of 0.5 and 3 do not give null', () => {
  for (const edge of [0.5, 3]) {
    assert.notEqual(WorldDef.skyBand(SKY, edge, 0.5), null, `k = ${edge}`);
  }
});

test('AC 13: p of -0.01, 1.01, NaN or a string gives null', () => {
  for (const bad of [-0.01, 1.0005, 1.01, NaN, '0.5']) {
    assert.equal(WorldDef.skyBand(SKY, 1, bad), null, `p = ${String(bad)}`);
  }
});

test('AC 13: skyBand returns plain numbers only, colours as whole 0xRRGGBB, and does not mutate its stops', () => {
  const before = structuredClone(SKY);
  const out = WorldDef.skyBand(SKY, 2, 0.3);
  assert.deepEqual(Object.keys(out), ['top', 'middle', 'horizon', 'sun', 'hemisphere', 'q']);
  assert.equal(Object.getPrototypeOf(Object.getPrototypeOf(out)), null, 'a plain object');
  for (const v of Object.values(out)) assert.equal(typeof v, 'number');
  for (const c of bandColours(out)) assert.ok(Number.isInteger(c) && c >= 0 && c <= 0xFFFFFF, `colour ${c}`);
  assert.deepEqual(SKY, before, 'stops must not change');
});

test('AC 13: check() rejects sky.curve.top, middle or horizon outside 0.5 to 3, naming the field', () => {
  for (const band of ['top', 'middle', 'horizon']) {
    for (const bad of [0.49, 0, -1, 3.01, NaN, '1']) {
      const field = `sky.curve.${band}`;
      const r = WorldDef.check([clone(HUB), recordWith(WORLD, field, bad)]);
      assert.equal(r.ok, false, `${field} = ${String(bad)} should fail`);
      assert.ok(r.errors.find((e) => e.field === field), `expected ${field} for ${String(bad)}`);
    }
  }
  const r = WorldDef.check([clone(HUB), recordWith(WORLD, 'sky.curve.top', 0.49)]);
  const e = r.errors.find((x) => x.field === 'sky.curve.top');
  assert.match(e.message, /sky\.curve\.top must be from 0\.5 to 3, not 0\.49/);
  assert.equal(r.errors.length, 1, 'one message for the one bad field');
});

test('AC 13: check() rejects a bad sky.curve on the hub record, naming the field', () => {
  const r = WorldDef.check([recordWith(HUB, 'sky.curve.horizon', 3.5), clone(WORLD)]);
  assert.equal(r.ok, false);
  assert.ok(r.errors.find((e) => e.field === 'sky.curve.horizon'));
});

test('AC 13: check() accepts sky.curve bands of 0.5 and 3', () => {
  for (const band of ['top', 'middle', 'horizon']) {
    for (const edge of [0.5, 3]) {
      const r = WorldDef.check([clone(HUB), recordWith(WORLD, `sky.curve.${band}`, edge)]);
      assert.equal(r.ok, true, `sky.curve.${band} = ${edge} should pass`);
      assert.equal(r.errors.length, 0);
    }
  }
});

test('AC 13: a sky.curve that is not an object, or lacks a band, is rejected', () => {
  for (const bad of [1, null, 'x', [1, 1, 1]]) {
    const r = WorldDef.check([clone(HUB), recordWith(WORLD, 'sky.curve', bad)]);
    assert.equal(r.ok, false, `sky.curve = ${JSON.stringify(bad)} should fail`);
    const e = r.errors.find((x) => x.field === 'sky.curve');
    assert.ok(e, `expected sky.curve for ${JSON.stringify(bad)}`);
    assert.match(e.message, /top, middle and horizon/);
  }
  const missing = recordWith(WORLD, 'sky.curve.middle', 1);
  delete missing.sky.curve.middle;
  const r = WorldDef.check([clone(HUB), missing]);
  assert.ok(r.errors.find((e) => e.field === 'sky.curve.middle' && /missing/.test(e.message)));
});

test('AC 13: a sky.curve set to undefined is rejected; a function or Map curve gets one message, from rule 4', () => {
  const undef = WorldDef.check([clone(HUB), recordWith(WORLD, 'sky.curve', undefined)]);
  const e = undef.errors.find((x) => x.field === 'sky.curve');
  assert.ok(e, 'an own curve of undefined is not the same as no curve');
  assert.match(e.message, /not undefined/);
  for (const [name, curve] of [['function', () => 1], ['Map', new Map([['top', 1]])]]) {
    const r = WorldDef.check([clone(HUB), recordWith(WORLD, 'sky.curve', curve)]);
    const onCurve = r.errors.filter((x) => x.field.startsWith('sky.curve'));
    assert.equal(onCurve.length, 1, `${name}: ${JSON.stringify(onCurve)}`);
    assert.match(onCurve[0].message, /rule 4/);
  }
});

test('AC 13: a sky with no curve is not reported, and the existing fixtures still pass', () => {
  const noCurve = clone(WORLD);
  delete noCurve.sky.curve;
  assert.equal(WorldDef.check([clone(HUB), noCurve]).ok, true);
  assert.equal(WorldDef.check([clone(HUB), clone(WORLD)]).ok, true);
});

test('AC 15: with Sunlit Ruins stops and k 1, lit 0 to 7 matches Env.computeCelestialState within 1/255 per channel', () => {
  const Env = loadEnvForSky();
  const P = Env.__PAL;
  const stops = {
    night: { top: hexOf(P.darkTop), middle: hexOf(P.darkMid), horizon: hexOf(P.darkBot), sun: hexOf(P.sunDark), hemi: hexOf(P.hemiSkyDark) },
    dawn: { top: hexOf(P.dawnTop), middle: hexOf(P.dawnMid), horizon: hexOf(P.dawnBot), sun: hexOf(P.sunDawn), hemi: hexOf(P.hemiSkyDawn) },
    day: { top: hexOf(P.dayTop), middle: hexOf(P.dayMid), horizon: hexOf(P.dayBot), sun: hexOf(P.sunDay), hemi: hexOf(P.hemiSkyDay) },
  };
  for (let lit = 0; lit <= 7; lit++) {
    const env = Env.computeCelestialState(lit);
    const band = WorldDef.skyBand(stops, 1, lit / 8);
    const pairs = [
      ['skyTop', env.skyTop, band.top],
      ['skyMid', env.skyMid, band.middle],
      ['skyBot', env.skyBot, band.horizon],
      ['hemiSky', env.hemiSky, band.hemisphere],
      ['sunColor', env.sunColor, band.sun],
    ];
    for (const [name, c, hex] of pairs) {
      const want = [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
      const got = [c.r, c.g, c.b];
      for (let i = 0; i < 3; i++) {
        assert.ok(Math.abs(got[i] * 255 - want[i]) <= 1, `lit ${lit} ${name} channel ${i}: env ${got[i] * 255} vs skyBand ${want[i]}`);
      }
    }
  }
});

// ---------- Story 021: verb registry (AC 9), built or unbuilt records (AC 10), totems (AC 23) ----------

// check() runs in the vm context, so its arrays have that realm's Array.prototype, and
// deepStrictEqual against a literal fails; spreading copies the fields into this realm.
const fieldsHere = (r) => [...fieldsOf(r)];
const withMechanic = (mechanic) => ({ ...clone(WORLD), mechanic });
const testVerb = (strength) => withMechanic({ verb: 'test-verb', params: { strength }, introAt: 'obelisk' });
const checkWorld = (w) => WorldDef.check([clone(HUB), w]);
const without = (rec, ...keys) => { const c = clone(rec); for (const k of keys) delete c[k]; return c; };
const SCHEMA_CORE = RawWorldDef.SCHEMA.core;
const show = (v) => (typeof v === 'string' ? JSON.stringify(v) : typeof v === 'object' ? JSON.stringify(v) : String(v));
const unbuilt = (rec) => ({ ...without(rec, 'terrain', 'totems', 'gates', 'ambience'), built: false });

test('Story 021: the shipped verb registry is frozen and holds only wake-stone, and an unlisted verb is Rejected by default', () => {
  assert.deepEqual([...Object.keys(RawWorldDef.verbRegistry)], ['wake-stone']);
  assert.equal(Object.isFrozen(RawWorldDef.verbRegistry), true);
  assert.equal(Object.isFrozen(RawWorldDef.verbRegistry['wake-stone']), true);
  const r = RawWorldDef.check([clone(HUB), clone(WORLD)]);
  assert.equal(r.ok, false);
  assert.deepEqual(fieldsHere(r), ['mechanic.verb']);
  assert.match(r.errors[0].message, /align-sundial/);
});

test('AC 9: an unknown verb id is Rejected naming mechanic.verb and the verb', () => {
  const r = checkWorld(withMechanic({ verb: 'fly', params: {}, introAt: 'x' }));
  assert.equal(r.ok, false);
  assert.deepEqual(fieldsHere(r), ['mechanic.verb']);
  assert.match(r.errors[0].message, /fly/);
});

test('AC 9: strength 0 and 6 are Rejected naming mechanic.params.strength; 1 and 5 pass', () => {
  for (const bad of [0, 6, 0.99, 5.01]) {
    const r = checkWorld(testVerb(bad));
    assert.equal(r.ok, false, `strength ${bad}`);
    assert.deepEqual(fieldsHere(r), ['mechanic.params.strength']);
    assert.match(r.errors[0].message, /1 to 5/);
  }
  for (const good of [1, 3, 5]) assert.equal(checkWorld(testVerb(good)).ok, true, `strength ${good}`);
});

test('AC 9: a missing declared param, an extra param and a non-number param are Rejected', () => {
  assert.deepEqual(fieldsHere(checkWorld(withMechanic({ verb: 'test-verb', params: {} }))), ['mechanic.params.strength']);
  assert.deepEqual(fieldsHere(checkWorld(withMechanic({ verb: 'test-verb', params: { strength: 2, extra: 1 } }))), ['mechanic.params.extra']);
  for (const bad of ['3', null, NaN, Infinity, -Infinity, {}, [], true, undefined]) {
    assert.deepEqual(fieldsHere(checkWorld(testVerb(bad))), ['mechanic.params.strength'], String(typeof bad));
  }
  // An extra param named like an Object.prototype member is still not a parameter of the verb.
  for (const name of ['toString', 'constructor', 'hasOwnProperty', '__proto__']) {
    const params = JSON.parse(`{"strength": 2, ${JSON.stringify(name)}: 1}`);
    assert.deepEqual(fieldsHere(checkWorld(withMechanic({ verb: 'test-verb', params }))), [`mechanic.params.${name}`], name);
  }
});

test('AC 9: prototype-chain verb ids are unknown, and odd mechanics never throw', () => {
  for (const verb of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', null, 5, {}, [], undefined, Object.create(null)]) {
    let r;
    assert.doesNotThrow(() => { r = checkWorld(withMechanic({ verb, params: {} })); });
    assert.deepEqual(fieldsHere(r), ['mechanic.verb'], `verb ${String(typeof verb)}`);
  }
  for (const m of [null, 5, 'x', [], () => 1]) {
    let r;
    assert.doesNotThrow(() => { r = checkWorld(withMechanic(m)); });
    assert.equal(r.ok, false);
    assert.ok(fieldsHere(r).includes('mechanic'), `mechanic ${typeof m}`);
  }
  for (const params of [null, 5, 'x', [], undefined]) {
    let r;
    assert.doesNotThrow(() => { r = checkWorld(withMechanic({ verb: 'test-verb', params })); });
    assert.deepEqual(fieldsHere(r), ['mechanic.params'], `params ${typeof params}`);
  }
});

test('AC 9: an unbuilt world is held to the verb list too (the check needs no owner block)', () => {
  const unbuiltWith = (mechanic) => ({ ...unbuilt(WORLD), mechanic });
  assert.equal(checkWorld(unbuiltWith({ verb: 'test-verb', params: { strength: 3 } })).ok, true);
  assert.deepEqual(fieldsHere(checkWorld(unbuiltWith({ verb: 'fly', params: {} }))), ['mechanic.verb']);
  assert.deepEqual(fieldsHere(checkWorld(unbuiltWith({ verb: 'test-verb', params: { strength: 6 } }))), ['mechanic.params.strength']);
});

test('AC 9: opts.verbRegistry replaces the default, and a hub mechanic is reported once, by the kind check', () => {
  const reg = { custom: { power: [0, 1] } };
  const w = withMechanic({ verb: 'custom', params: { power: 1 } });
  assert.equal(RawWorldDef.check([clone(HUB), w], { verbRegistry: reg }).ok, true);
  assert.equal(RawWorldDef.check([clone(HUB), w], {}).ok, false);
  const hub = { ...clone(HUB), mechanic: { verb: 'nope', params: {} } };
  assert.deepEqual(fieldsHere(WorldDef.check([hub, clone(WORLD)])), ['mechanic']);
});

test('AC 10: built false with every core field and no owner blocks passes, for a world and the hub', () => {
  assert.equal(WorldDef.check([unbuilt(HUB), unbuilt(WORLD)]).ok, true);
});

test('AC 10: the same records with built true are Rejected naming each missing block', () => {
  const noBlocks = (rec) => ({ ...unbuilt(rec), built: true });
  const r = WorldDef.check([noBlocks(HUB), noBlocks(WORLD)]);
  assert.equal(r.ok, false);
  assert.deepEqual([...r.errors.map((e) => `${e.id}:${e.field}`)], ['hub:terrain', 'hub:gates', 'sunlit-ruins:terrain', 'sunlit-ruins:totems']);
  for (const e of r.errors) assert.ok(e.message.includes(e.field), e.message);
});

test('AC 10: built false missing fog is Rejected', () => {
  const r = WorldDef.check([clone(HUB), without(unbuilt(WORLD), 'fog')]);
  assert.equal(r.ok, false);
  assert.ok(r.errors.length > 0 && fieldsHere(r).every((f) => f.startsWith('fog.')));
});

test('AC 10: a built world missing terrain or totems, and the built hub missing terrain or gates, name the block', () => {
  for (const block of ['terrain', 'totems']) {
    const r = checkWorld(without(WORLD, block));
    assert.deepEqual(fieldsHere(r), [block]);
    assert.equal(r.errors[0].id, 'sunlit-ruins');
  }
  for (const block of ['terrain', 'gates']) {
    const r = WorldDef.check([without(HUB, block), clone(WORLD)]);
    assert.deepEqual(fieldsHere(r), [block]);
    assert.equal(r.errors[0].id, 'hub');
  }
  assert.deepEqual(fieldsHere(checkWorld({ ...clone(WORLD), terrain: null })), ['terrain'], 'null counts as missing');
  // A missing totems block is reported once, as the block, with no second totems.total error.
  assert.deepEqual(fieldsHere(checkWorld({ ...clone(WORLD), totems: null })), ['totems'], 'null totems: the block only');
});

test('AC 10: ambience is never required, and a built hub needs no totems', () => {
  assert.equal(checkWorld(without(WORLD, 'ambience')).ok, true);
  assert.equal(WorldDef.check([without(HUB, 'ambience', 'totems'), clone(WORLD)]).ok, true);
});

test('AC 10: each core field removed in turn is Rejected, one error naming it (or every error on its own path)', () => {
  // These fields are reported by older checks, with their own shapes (fog by path, kind twice).
  const own = { fog: (f) => f.startsWith('fog.'), kind: (f) => f === 'kind', palette: (f) => f === 'palette', opensAfter: (f) => f === 'opensAfter' };
  for (const rec of [HUB, WORLD]) {
    const fields = Object.keys(rec).filter((k) => SCHEMA_CORE.includes(k));
    for (const f of fields) {
      const records = rec === HUB ? [without(HUB, f), clone(WORLD)] : [clone(HUB), without(WORLD, f)];
      const r = WorldDef.check(records);
      assert.equal(r.ok, false, `${rec.kind} without ${f}`);
      assert.ok(r.errors.length > 0);
      if (own[f]) {
        assert.ok(fieldsHere(r).every(own[f]), `${rec.kind} without ${f}: ${fieldsHere(r)}`);
      } else {
        assert.deepEqual(fieldsHere(r), [f], `${rec.kind} without ${f}`);
        if (!['id', 'key'].includes(f)) assert.match(r.errors[0].message, /is missing \(rule 10\)$/, `${rec.kind} without ${f}`);
      }
    }
  }
});

test('AC 10: built must be true or false; any other value is Rejected naming built', () => {
  // The record carries no blocks, so a truthy non-boolean must not count as built either.
  for (const bad of ['true', 'yes', 1, 0, null, {}, []]) {
    let r;
    assert.doesNotThrow(() => { r = checkWorld({ ...without(WORLD, 'terrain', 'totems'), built: bad }); });
    assert.deepEqual(fieldsHere(r), ['built'], `built ${show(bad)}`);
  }
});

test('AC 10: a record of an unknown kind gets the kind error, no missing-field errors, and still its other record checks', () => {
  const r = WorldDef.check([clone(HUB), clone(WORLD), { id: 'odd', kind: 'bogus' }]);
  assert.ok(r.errors.some((e) => e.id === 'odd' && e.field === 'kind'));
  assert.ok(!r.errors.some((e) => /\(rule 10\)/.test(e.message)), r.errors.map((e) => e.message).join('; '));
  // A bad built is a mistake whatever the kind, so it is still reported, once.
  const odd = WorldDef.check([clone(HUB), clone(WORLD), { id: 'odd', kind: 'bogus', built: 'yes' }]);
  assert.deepEqual([...odd.errors.filter((e) => /\(rule 10\)/.test(e.message)).map((e) => `${e.id}:${e.field}`)], ['odd:built']);
  // A duplicate id on a bad-kind record is still reported: the per-record checks run whatever the kind.
  const dup = WorldDef.check([clone(HUB), clone(WORLD), { ...clone(WORLD), kind: 'bogus' }]);
  assert.deepEqual(fieldsHere(dup).sort(), ['id', 'kind']);
  // A built record whose kind names an Object.prototype member is just an unknown kind, never a throw.
  for (const kind of ['constructor', 'toString', '__proto__']) {
    let k;
    assert.doesNotThrow(() => { k = WorldDef.check([clone(HUB), clone(WORLD), { ...clone(WORLD), id: 'odd', kind }]); }, kind);
    assert.ok(!k.errors.some((e) => /\(rule 10\)/.test(e.message)), kind);
  }
});

test('AC 23: a built world with totems.total 0 is Rejected naming the id and totems.total', () => {
  const r = checkWorld({ ...clone(WORLD), totems: { total: 0 } });
  assert.equal(r.ok, false);
  assert.equal(r.errors.length, 1);
  assert.equal(r.errors[0].id, 'sunlit-ruins');
  assert.equal(r.errors[0].field, 'totems.total');
  assert.match(r.errors[0].message, /sunlit-ruins/);
});

test('AC 23: the same world with built false passes, even with total 0', () => {
  assert.equal(checkWorld({ ...clone(WORLD), totems: { total: 0 }, built: false }).ok, true);
});

test('AC 23: total -1, NaN, Infinity, "8", not whole, missing, and totems not an object are Rejected on totems.total', () => {
  for (const totems of [{ total: -1 }, { total: 0.5 }, { total: 2.5 }, { total: NaN }, { total: Infinity }, { total: '8' }, { total: null }, {}, 5, 'x', [], true]) {
    let r;
    assert.doesNotThrow(() => { r = checkWorld({ ...clone(WORLD), totems }); });
    assert.deepEqual(fieldsHere(r), ['totems.total'], JSON.stringify(totems));
  }
  assert.equal(checkWorld({ ...clone(WORLD), totems: { total: 1 } }).ok, true, 'any whole number above 0 passes');
});

// Story 022: AC 6 (Frozen records) and AC 20 (finished worlds open the next gate).
test('AC 6: assigning to nested fields of a frozen record changes nothing, in sloppy and strict code', () => {
  const rec = WorldDef.freeze(clone({ ...WORLD, motif: ['colonnade', 'obelisk'], mechanic: { verb: 'x', params: { list: [{ n: 1 }] } } }));
  const prior = clone(rec);
  const sloppy = vm.runInNewContext(
    'r.name = "x"; r.palette.ground = 1; r.sky.dawn.top = 2; r.motif[0] = "z"; r.motif.length = 0; r.mechanic.params.list[0].n = 9; delete r.totems.total; r.added = 1; r',
    { r: rec });
  assert.deepStrictEqual(clone(sloppy), prior);
  for (const stmt of ['r.name = "x"', 'r.palette.ground = 1', 'r.sky.dawn.top = 2', 'r.motif[0] = "z"', 'r.motif.push("q")',
    'r.mechanic.params.list[0].n = 9', 'delete r.totems.total', 'r.added = 1']) {
    assert.throws(() => vm.runInNewContext('"use strict"; ' + stmt, { r: rec }), { name: 'TypeError' }, stmt); // vm-realm TypeError is not this realm's
  }
  assert.deepStrictEqual(clone(rec), prior);
  assert.equal(Object.isFrozen(rec.mechanic.params.list[0]), true);
});

test('AC 6: freeze reaches inside an already shallow-frozen object, and a cyclic record does not loop', () => {
  const rec = clone(WORLD);
  Object.freeze(rec); // top level frozen, palette still writable
  WorldDef.freeze(rec);
  vm.runInNewContext('r.palette.ground = 1', { r: rec });
  assert.deepStrictEqual(clone(rec.palette), clone(WORLD.palette));
  const loop = { a: { list: [] } };
  loop.a.list.push(loop);
  WorldDef.freeze(loop);
  assert.equal(Object.isFrozen(loop.a.list), true);
});

const A = { ...WORLD, id: 'a', totems: { total: 5 } };
const B = { ...WORLD, id: 'b', opensAfter: 'a' };
const gate = (lit, total = 5) => WorldDef.gateState(B, [{ ...A, totems: { total } }, B], { totems: { a: { total, lit } } });

test('AC 20: B reads sealed while A has lit < total, open at lit = total and at lit = total + 1', () => {
  assert.equal(gate(4), 'sealed');
  assert.equal(gate(5), 'open');
  assert.equal(gate(6), 'open');
});

test('AC 20 edges: lit 0 is sealed, total 1 opens at lit 1, lit far above total opens, total 0 never finishes', () => {
  assert.equal(gate(0), 'sealed');
  assert.equal(gate(0, 1), 'sealed');
  assert.equal(gate(1, 1), 'open');
  assert.equal(gate(1e9), 'open');
  assert.equal(WorldDef.isFinished(0, 0), false);
  assert.equal(WorldDef.isFinished(3, 0), false);
  assert.equal(gate(3, 0), 'sealed');
  assert.equal(WorldDef.isFinished(NaN, 5), false);
});

test('AC 20: a first world (opensAfter null) reads open, and a missing carried entry reads sealed', () => {
  assert.equal(WorldDef.gateState(A, [A], { totems: {} }), 'open');
  assert.equal(WorldDef.gateState(B, [A, B], { totems: {} }), 'sealed');
});

test('AC 20: the predecessor record\'s total decides, not the carried copy of total', () => {
  // A's record says 5; a carried entry from an older save says 3 with lit 3.
  assert.equal(WorldDef.gateState(B, [A, B], { totems: { a: { total: 3, lit: 3 } } }), 'sealed');
  // And the other way: carried says 9, record says 5, lit 5 is finished.
  assert.equal(WorldDef.gateState(B, [A, B], { totems: { a: { total: 9, lit: 5 } } }), 'open');
});

test('Rule 7: a world that opens after an unbuilt world stays sealed, even with every star of it lit', () => {
  assert.equal(WorldDef.gateState(B, [{ ...A, built: false }, B], { totems: { a: { total: 5, lit: 5 } } }), 'sealed');
});

// ---- Story 025: boot, the Coming soon fallback and gateView ----

// A fresh context with a spy console, so no global console is patched. Loads worlddef.js then hub.js.
function loadBoot() {
  const logs = [];
  const sandbox = { Math, Number, Array, Object, Set, console: { error: (...a) => logs.push(a.join(' ')) } };
  const src = ['../music-keys.js', '../worlddef.js', '../hub.js'].map((f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n');
  vm.runInNewContext(src + '\nthis.__W = WorldDef; this.__H = HubGates;', sandbox);
  const boot = (records, dev = false, checkPlace = undefined, checkGates = undefined) =>
    sandbox.__W.boot(records, { dev, verbRegistry: TEST_VERBS, checkPlace, checkGates });
  return { logs, boot, gateView: sandbox.__W.gateView, gateState: sandbox.__H.gateState, validateGates: sandbox.__H.validateGates };
}

const wd = (id, opensAfter, key, extra = {}) => ({ ...clone(WORLD), id, opensAfter, key, ...extra });
const hubOf = (...ids) => ({ ...clone(HUB), gates: ids.map((w) => ({ world: w })) });
const A3 = () => wd('a', null, '9B');
const B3 = () => wd('b', 'a', '10B');
const bad = (r, n = 1) => { for (let i = 0; i < n; i++) r['bogus' + i] = 1; return r; };
const plain = (v) => JSON.parse(JSON.stringify(v));
const thrownBy = (fn) => { try { fn(); } catch (e) { return e.message; } return null; };

test('AC 11: dev throws naming the field for a broken world, a broken hub and a missing gate entry; shipped does not throw', () => {
  const t = loadBoot();
  const world = hubOf('a', 'b');
  assert.match(thrownBy(() => t.boot([world, bad(A3()), B3()], true)), /a bogus0: unknown field/);
  assert.match(thrownBy(() => t.boot([{ ...hubOf('a'), bogusHub: 1 }, A3()], true)), /hub bogusHub: unknown field/);
  assert.match(thrownBy(() => t.boot([hubOf('a'), A3(), B3()], true)), /hub gates: .*"b"/);
  assert.match(thrownBy(() => t.boot([world, bad(A3()), bad(B3())], true)), /a bogus0:.*b bogus0:/, 'names every error');
  assert.equal(t.logs.length, 0);
  assert.doesNotThrow(() => t.boot([world, bad(A3()), B3()]));
  assert.doesNotThrow(() => t.boot([{ ...hubOf('a'), bogusHub: 1 }, A3()]));
  assert.doesNotThrow(() => t.boot([hubOf('a'), A3(), B3()]));
});

test('AC 11 and AC 25: shipped, a broken world is unbuilt, keeps its gate, reads comingSoon, next world is sealed, one log line', () => {
  const t = loadBoot();
  const input = [hubOf('a', 'b'), bad(A3()), B3()];
  const { records, reload } = t.boot(input);
  assert.equal(reload, null);
  assert.equal(t.logs.length, 1);
  assert.match(t.logs[0], /"a"/);
  const broken = records.find((r) => r.id === 'a');
  assert.equal(broken.built, false);
  assert.equal(Object.isFrozen(broken), true);
  assert.equal(Object.isFrozen(broken.palette), false, 'top level only: a deep freeze could throw on what check() rejected');
  assert.equal(t.gateState('a', records, {}), 'comingSoon');
  assert.equal(t.gateState('b', records, {}), 'sealed');
  assert.deepEqual(plain(records[0].gates), [{ world: 'a' }, { world: 'b' }]);
  assert.equal(input[1].built, true);
  assert.equal(Object.isFrozen(input[1]), false);
});

test('AC 11: shipped, a broken hub logs once, returns no records and the plain reload line', () => {
  const t = loadBoot();
  const out = t.boot([{ ...hubOf('a'), bogusHub: 1 }, A3()]);
  assert.equal(out.records, null);
  assert.equal(out.reload, 'Could not load the game. Please reload the page.');
  assert.equal(t.logs.length, 1);
});

test('AC 25: a built world with no gate entry fails the hub; an unbuilt or failing one with no entry does not', () => {
  const t = loadBoot();
  assert.equal(t.boot([hubOf('a'), A3(), B3()]).records, null);
  assert.match(t.logs[0], /gates.*"b"/, 'the log names the world with no gate');
  assert.notEqual(t.boot([hubOf('a'), A3(), wd('b', 'a', '10B', { built: false })]).records, null);
  t.logs.length = 0;
  const r = t.boot([hubOf('a'), A3(), bad(B3())]);
  assert.notEqual(r.records, null);
  assert.equal(r.records.find((x) => x.id === 'b').built, false);
  assert.equal(t.logs.length, 1, 'one logged error');
});

test('Boot: a broken world that is the only built one; every gate reads comingSoon and the game loads', () => {
  const t = loadBoot();
  const { records } = t.boot([hubOf('a'), bad(A3())]);
  assert.equal(t.gateState('a', records, {}), 'comingSoon');
});

test('Boot logs: three errors on one world log once; two broken worlds log twice; hub plus world logs once with no records', () => {
  let t = loadBoot();
  t.boot([hubOf('a'), bad(A3(), 3)]);
  assert.equal(t.logs.length, 1);
  assert.match(t.logs[0], /bogus0.*bogus1.*bogus2/, 'the one line holds all three');
  t = loadBoot();
  const two = t.boot([hubOf('a', 'b'), bad(A3()), bad(B3())]);
  assert.equal(t.logs.length, 2);
  assert.deepEqual(two.records.slice(1).map((r) => r.built), [false, false]);
  t = loadBoot();
  const out = t.boot([{ ...hubOf('a'), bogusHub: 1 }, bad(A3())]);
  assert.equal(t.logs.length, 1);
  assert.equal(out.records, null);
});

test('Boot: a world with the id "hub" does not fail the hub and is left out', () => {
  const t = loadBoot();
  const { records } = t.boot([hubOf('a'), A3(), wd('hub', 'a', '10B')]);
  assert.notEqual(records, null);
  assert.deepEqual(records.map((r) => r.id), ['hub', 'a']);
  assert.equal(records[0].built, true, 'the hub itself is not demoted');
});

test('Boot: a record of no known kind and a world with no string id are left out; the hub and the rest stay', () => {
  const t = loadBoot();
  const { records } = t.boot([hubOf('a'), A3(), { id: 'x', kind: 'foo' }, wd(42, 'a', '10B')]);
  assert.deepEqual(records.map((r) => r.id), ['hub', 'a']);
  assert.equal(records[1].built, true);
});

test('Boot: a warning demotes nobody: a built world after an unbuilt one stays built, logs nothing, and dev does not throw', () => {
  const t = loadBoot();
  const list = () => [hubOf('a', 'b'), wd('a', null, '9B', { built: false }), B3()];
  assert.equal(t.boot(list()).records[2].built, true);
  assert.equal(t.logs.length, 0);
  assert.doesNotThrow(() => t.boot(list(), true));
});

test('Boot: a broken world that is already unbuilt is copied too, so the caller record is never frozen', () => {
  const t = loadBoot();
  const w = bad(wd('a', null, '9B', { built: false }));
  assert.equal(t.boot([hubOf('a'), w]).records[1].built, false);
  assert.equal(Object.isFrozen(w), false);
});

test('Boot: two worlds with opensAfter null log once for no single world and both stay built', () => {
  const t = loadBoot();
  const { records } = t.boot([hubOf('a', 'b'), A3(), wd('b', null, '10B')]);
  assert.equal(t.logs.length, 1);
  assert.deepEqual(records.filter((r) => r.kind === 'world').map((r) => r.built), [true, true]);
  assert.throws(() => t.boot([hubOf('a', 'b'), A3(), wd('b', null, '10B')], true), /\(no id\) opensAfter/);
});

test('Boot: worlds that clash with each other (key, unlock step, loop) all stay built, log once together, and dev still throws', () => {
  const hub = () => hubOf('a', 'b', 'c');
  const clashes = {
    'a, the first world, and c share a key': [A3(), B3(), wd('c', 'b', '9B')],
    'b and c both open after a': [A3(), B3(), wd('c', 'a', '7B')],
    'b and c open after each other': [A3(), wd('b', 'c', '10B'), wd('c', 'b', '7B')],
  };
  for (const [name, worlds] of Object.entries(clashes)) {
    const t = loadBoot();
    const { records } = t.boot([hub(), ...clone(worlds)]);
    assert.deepEqual(records.slice(1).map((r) => r.built), [true, true, true], name);
    assert.equal(t.gateState('a', records, {}), 'open', name);
    assert.equal(t.logs.length, 1, name);
    assert.throws(() => t.boot([hub(), ...clone(worlds)], true), /rule [78]/, name);
  }
});

test('Boot: a clash does not hide a world that is broken itself: only that one is switched off', () => {
  const t = loadBoot();
  const { records } = t.boot([hubOf('a', 'b', 'c'), A3(), bad(B3()), wd('c', 'b', '9B')]);
  assert.deepEqual(records.slice(1).map((r) => r.built), [true, false, true]);
  assert.equal(t.logs.length, 2);
});

test('Boot: a broken world holding a typed array, a function and a cycle does not throw and the caller record is unchanged', () => {
  const t = loadBoot();
  const w = A3();
  w.totems.data = new Uint8Array(4);
  w.totems.fn = () => 1;
  w.totems.self = w.totems;
  const out = t.boot([hubOf('a'), w]);
  assert.equal(out.records.find((r) => r.id === 'a').built, false);
  assert.equal(w.built, true);
  assert.equal(Object.isFrozen(w), false);
  assert.equal(t.logs.length, 1);
});

test('Boot: a clean boot logs nothing and returns a frozen list of deep-frozen records in input order', () => {
  const t = loadBoot();
  const { records, reload } = t.boot([A3(), hubOf('a', 'b'), B3()]);
  assert.equal(reload, null);
  assert.equal(t.logs.length, 0);
  assert.deepEqual(records.map((r) => r.id), ['a', 'hub', 'b']);
  assert.equal(Object.isFrozen(records), true);
  assert.equal(Object.isFrozen(records[0].palette), true);
  assert.equal(Object.isFrozen(records[1].gates[0]), true);
});

test('Boot: records that is not an array, or has no hub, two hubs or a hub with the wrong id, fails the hub', () => {
  const t = loadBoot();
  assert.equal(t.boot('nope').records, null);
  assert.equal(t.boot([A3()]).records, null);
  assert.equal(t.boot([hubOf('a'), hubOf('a'), A3()]).records, null);
  assert.equal(t.boot([{ ...hubOf('a'), id: 'plaza' }, A3()]).records, null);
  assert.equal(t.logs.length, 4);
});

// ---- Story 130: boot's optional checkPlace ----

// A stand-in land check: the records with these ids are not dry. Its ids are the raw record.id, as world.js gives them.
const wetAt = (...ids) => (r) => (ids.includes(r.id) ? [{ id: r.id, field: 'terrain.spawn', message: 'terrain.spawn is not dry' }] : []);

test('checkPlace: one that finds nothing leaves records and logs as without it', () => {
  const plainBoot = loadBoot();
  const checked = loadBoot();
  const list = () => [hubOf('a', 'b'), A3(), bad(B3())];

  const without = plainBoot.boot(list());
  const withEmpty = checked.boot(list(), false, () => []);

  assert.deepEqual(plain(withEmpty), plain(without));
  assert.deepEqual(checked.logs, plainBoot.logs);
});

test('checkPlace: each object record is checked once and a list entry that is not an object never reaches it', () => {
  const t = loadBoot();
  const seen = [];

  t.boot([hubOf('a'), null, 'text', 7, [], A3()], false, (r) => { seen.push(r.id); return []; });

  assert.deepEqual(seen, ['hub', 'a']);
});

test('checkPlace: a hub fault is fatal, with one log line naming the field', () => {
  const t = loadBoot();

  const out = t.boot([hubOf('a'), A3()], false, wetAt('hub'));

  assert.equal(out.records, null);
  assert.equal(out.reload, 'Could not load the game. Please reload the page.');
  assert.equal(t.logs.length, 1);
  assert.match(t.logs[0], /hub failed: hub terrain\.spawn: /);
});

test('checkPlace: a built world fault makes only that world unbuilt, with one log line', () => {
  const t = loadBoot();

  const { records, reload } = t.boot([hubOf('a', 'b'), A3(), B3()], false, wetAt('a'));

  assert.equal(reload, null);
  assert.deepEqual(records.map((r) => r.built), [true, false, true]);
  assert.equal(t.logs.length, 1);
  assert.match(t.logs[0], /"a": a terrain\.spawn: /);
});

test('checkPlace: a world with a land fault needs no gate entry, so the hub still loads', () => {
  const t = loadBoot();

  const { records } = t.boot([hubOf('a'), A3(), B3()], false, wetAt('b'));

  assert.equal(records[2].built, false);
});

test('checkPlace: in a development build a hub fault and a world fault each throw naming the field', () => {
  const t = loadBoot();
  const list = () => [hubOf('a'), A3()];

  assert.match(thrownBy(() => t.boot(list(), true, wetAt('hub'))), /hub terrain\.spawn: /);
  assert.match(thrownBy(() => t.boot(list(), true, wetAt('a'))), /a terrain\.spawn: /);
});

test('checkPlace: a record fault and a land fault on one world give one log line', () => {
  const t = loadBoot();

  t.boot([hubOf('a'), bad(A3())], false, wetAt('a'));

  assert.equal(t.logs.length, 1);
  assert.match(t.logs[0], /bogus0.*terrain\.spawn/);
});

test('checkPlace: a fault on a record with no id is logged as (no id), never undefined', () => {
  const t = loadBoot();
  const { id, ...nameless } = hubOf('a');

  t.boot([nameless, A3()], false, wetAt(undefined));

  assert.equal(t.logs.length, 1);
  assert.match(t.logs[0], /\(no id\) terrain\.spawn/);
  assert.doesNotMatch(t.logs[0], /undefined/);
});

test('AC 27: gateView holds exactly name, motif, total, built, opensAfter and gates, and no subtitle', () => {
  const t = loadBoot();
  const hub = hubOf('a', 'b', 'a');
  const v = t.gateView(A3(), hub);
  assert.deepEqual(Object.keys(v).sort(), ['built', 'gates', 'motif', 'name', 'opensAfter', 'total']);
  assert.equal('subtitle' in v, false);
  assert.equal(v.total, 8);
  assert.deepEqual(plain(v.gates), [{ world: 'a' }, { world: 'a' }]);
  const unbuilt = { id: 'z', kind: 'world', name: 'Z', motif: ['m'], built: false, opensAfter: 'a' };
  assert.equal(t.gateView(unbuilt, hub).total, 0);
  // A demoted world and a hub whose entries nobody checks yet (story 034) can hold these.
  [Infinity, '5', null].forEach((total) => assert.equal(t.gateView({ ...unbuilt, totems: { total } }, hub).total, 0, String(total)));
  assert.equal(t.gateView(A3(), { gates: [null, { world: 'a' }] }).gates.length, 1);
  assert.equal(t.gateView(A3(), {}).gates.length, 0);
});

// ---------- Story 034: boot with the real gate check ----------

const GATE_SPAWN = { x: 0, z: 0 };
const gateAt = (id, x, extra = {}) => ({ world: id, x, z: 0, spoke: [[0, 0], [1, 0]], ...extra });
const hubWith = (gates, landmarks = []) => ({ ...clone(HUB), terrain: { spawn: GATE_SPAWN, landmarks }, gates });
const unbuiltB = () => wd('b', 'a', '10B', { built: false });
// loadBoot with the real HubGates.validateGates on flat dry land, as game.js wires it.
function gateBoot() {
  const t = loadBoot();
  const calls = [];
  const check = (hub, worlds) => {
    calls.push(hub.id);
    return t.validateGates(hub.gates, worlds, hub.terrain.spawn, () => true);
  };
  return { ...t, calls, run: (records, dev = false, checkPlace = undefined) => t.boot(records, dev, checkPlace, check) };
}
const hubGatesOf = (out) => plain(out.records[0].gates).map((g) => g.world);
const landmarkIds = (hub) => hub.terrain.landmarks.map((l) => l.id);

test('Story 034: a dropped gate and its landmark leave the returned hub, with one error naming the world', () => {
  const t = gateBoot();
  const hub = hubWith([gateAt('a', 20, { landmark: 'post-a' }), gateAt('b', 500, { landmark: 'post-b' })],
    [{ id: 'post-a' }, { id: 'post-b' }, { id: 'arch' }]);
  const before = plain(hub);

  const out = t.run([hub, A3(), unbuiltB()]);

  assert.equal(out.reload, null);
  assert.deepEqual(hubGatesOf(out), ['a']);
  assert.deepEqual(plain(landmarkIds(out.records[0])), ['post-a', 'arch']);
  assert.equal(Object.isFrozen(out.records[0].terrain.landmarks), true);
  assert.equal(t.logs.length, 1);
  assert.match(t.logs[0], /"b".*gates: gate for "b"/);
  assert.deepEqual(plain(hub), before);
});

test('Story 034: a hub with no landmark list still loses a bad gate', () => {
  const t = gateBoot();
  const hub = hubWith([gateAt('a', 20), gateAt('b', 500)]);
  delete hub.terrain.landmarks;

  const out = t.run([hub, A3(), unbuiltB()]);

  assert.equal(out.reload, null);
  assert.deepEqual(hubGatesOf(out), ['a']);
});

test('Story 034: a landmark that a kept gate also names stays', () => {
  const t = gateBoot();
  const hub = hubWith([gateAt('a', 20, { landmark: 'shared' }), gateAt('b', 500, { landmark: 'shared' })], [{ id: 'shared' }]);

  const out = t.run([hub, A3(), unbuiltB()]);

  assert.deepEqual(plain(landmarkIds(out.records[0])), ['shared']);
});

test('Story 034: a built world that fails its own check loses its bad gate, logs once and the hub loads', () => {
  const t = gateBoot();

  const out = t.run([hubWith([gateAt('a', 500)]), bad(A3())]);

  assert.equal(out.reload, null);
  assert.deepEqual(hubGatesOf(out), []);
  assert.equal(out.records[1].built, false);
  assert.equal(t.logs.length, 1);
});

test("Story 034: a built world's bad gate gives the reload result and one log naming it", () => {
  const t = gateBoot();

  const out = t.run([hubWith([gateAt('a', 500)]), A3()]);

  assert.equal(out.records, null);
  assert.equal(out.reload, 'Could not load the game. Please reload the page.');
  assert.equal(t.logs.length, 1);
  assert.match(t.logs[0], /hub gates: gate for "a"/);
});

test('Story 034: the development build throws for a bad gate, built or unbuilt', () => {
  const t = gateBoot();

  assert.match(thrownBy(() => t.run([hubWith([gateAt('a', 500)]), A3()], true)), /gate for "a"/);
  assert.match(thrownBy(() => t.run([hubWith([gateAt('a', 20), gateAt('b', 500)]), A3(), unbuiltB()], true)), /gate for "b"/);
});

test('Story 034: an unbuilt world with no gate entry logs nothing, and the same hub object comes back', () => {
  const t = gateBoot();
  const hub = hubWith([gateAt('a', 20)]);

  const out = t.run([hub, A3(), unbuiltB()]);

  assert.equal(out.records[0], hub);
  assert.equal(t.logs.length, 0);
  assert.deepEqual(t.calls, ['hub']);
});

test('Story 034: the gates are not checked when the hub record fails or is unbuilt', () => {
  const t = gateBoot();
  const hub = hubWith([gateAt('a', 500)]);

  t.run([hub, A3()], false, wetAt('hub'));
  t.run([{ ...hub, built: false }, A3()]);

  assert.deepEqual(t.calls, []);
});

test('Story 034 World definition AC26: the spacing rule holds through boot in both list orders', () => {
  const t = gateBoot();
  const pair = [gateAt('a', 20), gateAt('b', 25.9)];
  const b = () => wd('b', 'a', '10B');
  for (const gates of [pair, [...pair].reverse()]) {
    assert.deepEqual(hubGatesOf(t.run([hubWith(gates), A3(), unbuiltB()])), ['a'], 'one unbuilt');
    assert.deepEqual(hubGatesOf(t.run([hubWith(gates), wd('a', null, '9B', { built: false }), unbuiltB()])), [], 'both unbuilt');
    assert.equal(t.run([hubWith(gates), A3(), b()]).records, null, 'both built');
  }
});
