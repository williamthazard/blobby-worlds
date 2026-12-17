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
  balanced: { nearBase: 34, nearOpen: 8, farBase: 100, farOpen: 38 },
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
