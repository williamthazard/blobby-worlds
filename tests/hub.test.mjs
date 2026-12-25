import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { loadTransitions } from './helpers/transitions-harness.mjs';

// Loads music-keys.js, worlddef.js, then hub.js into one fresh context, as index.html does.
function load() {
  const src = ['../music-keys.js', '../worlddef.js', '../hub.js']
    .map((f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n');
  const sandbox = { Math, Number, Array, Object, Set, console };
  vm.runInNewContext(src + '\nthis.__H = HubGates;', sandbox);
  return sandbox.__H;
}
const { gateState } = load();

const rec = (id, opensAfter, built, total) => ({ id, opensAfter, built, ...(total === undefined ? {} : { totems: { total } }) });
const W1 = rec('W1', null, true, 8);
const W2 = rec('W2', 'W1', true, 8);
const W3 = rec('W3', 'W2', false);
const RECORDS = [W1, W2, W3];
const t = (o) => Object.fromEntries(Object.entries(o).map(([k, lit]) => [k, { total: 8, lit }]));
const states = (records, totems) => records.map((r) => gateState(r.id, records, totems, new Set(), {}));

test('AC 1: W1 lit 0,7,8,9 gives W1 Open,Open,Lit,Lit; W2 Sealed,Sealed,Open,Open; W3 Coming soon', () => {
  const rows = [0, 7, 8, 9].map((n) => states(RECORDS, t({ W1: n, W2: 0 })));
  assert.deepEqual(rows.map((r) => r[0]), ['open', 'open', 'lit', 'lit']);
  assert.deepEqual(rows.map((r) => r[1]), ['sealed', 'sealed', 'open', 'open']);
  assert.deepEqual(rows.map((r) => r[2]), Array(4).fill('comingSoon'));
});

test('AC 2: W2 lit 8 with W1 lit 3 (stale save) reads Sealed, not Lit', () => {
  assert.equal(gateState('W2', RECORDS, t({ W1: 3, W2: 8 })), 'sealed');
});

test('AC 2: a built world after an unbuilt predecessor stays Sealed at any lit, even with the predecessor at 8 of 8', () => {
  const records = [W1, W2, rec('W3', 'W2', false, 8), rec('W4', 'W3', true, 8)];
  for (const n of [0, 7, 8, 9]) {
    assert.equal(gateState('W4', records, t({ W3: 8, W4: n }), new Set(), {}), 'sealed');
  }
});

test('AC 4: the first world reads Open at lit 0, with and without a totems entry', () => {
  assert.equal(gateState('W1', RECORDS, t({ W1: 0 })), 'open');
  assert.equal(gateState('W1', RECORDS, {}), 'open');
});

test('AC 29: from a carried state with totems set and no sky system loaded, every gate matches F1', () => {
  // load() puts only music-keys, worlddef and hub in the context, so reading any sky global would throw.
  const { Transitions } = loadTransitions();
  const { totems } = Transitions.startSession({ totems: t({ W1: 8, W2: 3 }) }, { worldIds: ['W1', 'W2', 'W3'] });
  assert.equal(totems.W2.lit, 3, 'the session kept the totems it was handed');
  assert.deepEqual(states(RECORDS, totems), ['lit', 'open', 'comingSoon']);
});

test("the record's total decides, not the carried copy", () => {
  const totems = { W1: { total: 3, lit: 3 } }; // the record says 8
  assert.deepEqual(states(RECORDS, totems), ['open', 'sealed', 'comingSoon']);
});

test('every state returned is a Transitions.GATE_STATES name', () => {
  const { Transitions } = loadTransitions();
  for (const n of [0, 7, 8, 9]) for (const s of states(RECORDS, t({ W1: n }))) assert.ok(Transitions.GATE_STATES.includes(s), s);
});

test('edge: negative lit is not finished', () => {
  assert.deepEqual(states(RECORDS, t({ W1: -5, W2: -1 })), ['open', 'sealed', 'comingSoon']);
});

test('edge: a missing lit entry counts as lit 0', () => {
  assert.deepEqual(states(RECORDS, {}), ['open', 'sealed', 'comingSoon']);
  // Total 1 pins the default at 0: a default of 1 would read as finished.
  assert.deepEqual(states([rec('A', null, true, 1), rec('B', 'A', true, 1)], {}), ['open', 'sealed']);
});

test('edge: opensAfter naming a world that does not exist reads Sealed', () => {
  const records = [W1, rec('W9', 'nope', true, 8)];
  assert.equal(gateState('W9', records, t({ W9: 8 })), 'sealed');
});

// Story 037: Resting. Each test loads its own HubGates, because rest is module state.
const ctx = (failedWorlds, o = {}) => ({ place: 'hub', phase: 'Playing', paused: false, loading: false,
  contextLost: false, dead: false, hidden: false, covered: false, failedWorlds, ...o });
const failing = (...ids) => {
  const h = load();
  const failed = new Set(ids);
  ids.forEach((id) => h.join(id));
  const state = (id, lit = 3, cooldownS) => h.gateState(id, RECORDS, t({ W1: lit }), failed, h.rests(), cooldownS);
  const tick = (dt, o) => h.hubTick(dt, ctx(failed, o));
  return { h, failed, state, tick, rests: () => ({ ...h.rests() }) };
};

test('AC 3: a failed W1 at lit 8 reads Resting and W2 Open; at lit 3, W1 Resting and W2 Sealed', () => {
  const { state } = failing('W1');
  assert.deepEqual([state('W1', 8), state('W2', 8)], ['resting', 'open']);
  assert.deepEqual([state('W1', 3), state('W2', 3)], ['resting', 'sealed']);
});

test('AC 12c: rest 59.9 is Resting and exactly 60 is not, for an Open and a Lit world', () => {
  for (const [lit, after] of [[3, 'open'], [8, 'lit']]) {
    const at = (s) => gateState('W1', RECORDS, t({ W1: lit }), new Set(['W1']), { W1: s });
    assert.deepEqual([at(59.9), at(59.999), at(60)], ['resting', 'resting', after]);
  }
});

test('AC 12c: a joined world has rest 0 and opens after 60 s of hub play time', () => {
  const { state, tick, rests } = failing('W1');
  assert.deepEqual(rests(), { W1: 0 });
  tick(59.9);
  assert.equal(state('W1'), 'resting');
  tick(0.1);
  assert.equal(state('W1'), 'open');
});

test('AC 12c: each stopping condition on its own adds nothing', () => {
  const stops = [{ place: 'W2' }, { phase: 'Title' }, { paused: true }, { loading: true },
    { contextLost: true }, { dead: true }, { hidden: true }, { covered: true }];
  for (const stop of stops) {
    const { tick, rests } = failing('W1');
    tick(10, stop);
    assert.deepEqual(rests(), { W1: 0 }, JSON.stringify(stop));
  }
});

test('AC 12c: 30 s in the hub, 5 min in W2, then 30 s more turns a finished W1 Lit', () => {
  const { state, tick } = failing('W1');
  tick(30);
  tick(300, { place: 'W2' });
  assert.deepEqual([state('W1', 8), state('W2', 8)], ['resting', 'open']);
  tick(30);
  assert.equal(state('W1', 8), 'lit');
});

test('AC 12c: join during a rest starts a fresh 60 s', () => {
  const { h, state, tick, rests } = failing('W1');
  tick(45);
  h.join('W1');
  assert.deepEqual(rests(), { W1: 0 });
  tick(59.9);
  assert.equal(state('W1'), 'resting');
  tick(0.1);
  assert.equal(state('W1'), 'open');
});

test('AC 12c: leaving and rejoining the set between ticks, with join, gives rest 0', () => {
  const { h, failed, tick, rests } = failing('W1');
  tick(45);
  failed.delete('W1');
  failed.add('W1');
  h.join('W1');
  assert.deepEqual(rests(), { W1: 0 });
});

test('a world dropped from the set loses its rest, even on a frame that does not count', () => {
  const { failed, tick, rests } = failing('W1', 'W2');
  tick(20);
  failed.delete('W1');
  tick(5, { paused: true });
  assert.deepEqual(rests(), { W2: 20 });
});

test('worlds that leave the set while the player is away all lose their rest', () => {
  const { failed, tick, rests } = failing('W1', 'W2');
  tick(20);
  failed.clear();
  tick(5, { place: 'W2' });
  assert.deepEqual(rests(), {});
});

test('rests() is the live object, and HubGates is frozen', () => {
  const h = load();
  const live = h.rests();
  h.join('W1');
  assert.equal(live.W1, 0);
  assert.ok(Object.isFrozen(h));
});

test('AC 14a: a death in the hub at rest 20 s keeps 20 s after the respawn', () => {
  const { tick, rests } = failing('W1');
  tick(20);
  tick(5, { dead: true });
  tick(0);
  assert.deepEqual(rests(), { W1: 20 });
  tick(10);
  assert.deepEqual(rests(), { W1: 30 }, 'and it goes on counting');
});

test('edge: a negative, zero or NaN dt adds nothing', () => {
  const { tick, rests } = failing('W1');
  tick(20);
  for (const dt of [-5, 0, NaN]) tick(dt);
  assert.deepEqual(rests(), { W1: 20 });
});

test('edge: a failed unbuilt world reads Resting, then Coming soon', () => {
  const { state, tick } = failing('W3');
  assert.equal(state('W3'), 'resting');
  tick(60);
  assert.equal(state('W3'), 'comingSoon');
});

test('edge: a failed world never joined counts from 0', () => {
  const { failed, state, tick, rests } = failing();
  failed.add('W1');
  assert.equal(state('W1'), 'resting');
  tick(10);
  assert.deepEqual(rests(), { W1: 10 });
});

test('two failed worlds keep separate times', () => {
  const { h, failed, state, tick, rests } = failing('W1');
  tick(40);
  failed.add('W2');
  h.join('W2');
  tick(20);
  assert.deepEqual(rests(), { W1: 60, W2: 20 });
  assert.deepEqual([state('W1', 8), state('W2', 8)], ['lit', 'resting']);
});

test('a custom cooldown decides when Resting ends', () => {
  const { state, tick } = failing('W1');
  tick(20);
  assert.equal(state('W1', 3, 20), 'open');
  assert.equal(state('W1', 3, 300), 'resting');
  tick(280);
  assert.equal(state('W1', 3, 300), 'open');
});

test('omitting failedWorlds reads as no failed worlds', () => {
  assert.equal(gateState('W1', RECORDS, t({ W1: 8 })), 'lit');
});

// Story 024: sealed gate pips (F2) and the next gate (F5).
const { pipsFor } = load();
const pips = (total, lit, ...max) => ({ ...pipsFor(rec('P', null, true, total), { P: { total, lit } }, ...max) });
const shape = (kind, total, filled) => ({ kind, total, filled, fraction: total ? filled / total : 0 });
const EMBLEM = shape('emblem', 0, 0);

test('AC 5: 8 of 8 pips with 3 lit, 12 pips at total 12, one ring at 4/13 above it', () => {
  assert.deepEqual(pips(8, 3), shape('pips', 8, 3));
  assert.deepEqual(pips(12, 5), shape('pips', 12, 5));
  assert.deepEqual(pips(13, 4), shape('ring', 13, 4));
  assert.equal(pips(13, 4).fraction, 4 / 13);
});

test('AC 5: lit 9 of 8 is all lit, lit -1 is 0 lit', () => {
  assert.deepEqual(pips(8, 9), shape('pips', 8, 8));
  assert.deepEqual(pips(8, -1), shape('pips', 8, 0));
});

test('AC 5: an unbuilt or missing predecessor, or total 0, draws the emblem only', () => {
  for (const pre of [rec('P', null, false, 0), rec('P', null, false, 8), rec('P', null, true, 0),
    rec('P', null, true), rec('P', null, true, -1), { id: 'P', built: true, totems: {} }, undefined]) {
    assert.deepEqual({ ...pipsFor(pre, { P: { total: 8, lit: 3 } }) }, EMBLEM, JSON.stringify(pre));
  }
});

test('pips: total 1 is one pip, and a custom pipsMax moves the ring', () => {
  assert.deepEqual(pips(1, 1), shape('pips', 1, 1));
  assert.deepEqual(pips(5, 2, 4), shape('ring', 5, 2));
  assert.deepEqual(pips(16, 2, 16), shape('pips', 16, 2));
});

test("pips: the record's total wins over the carried one", () => {
  const got = { ...pipsFor(rec('P', null, true, 8), { P: { total: 20, lit: 10 } }) };
  assert.deepEqual(got, shape('pips', 8, 8));
});

test('pips: a lit that is missing, text, null or NaN counts as 0', () => {
  const pre = rec('P', null, true, 8);
  for (const totems of [{}, { P: {} }, { P: { lit: '3' } }, { P: { lit: null } }, { P: { lit: NaN } }]) {
    assert.deepEqual({ ...pipsFor(pre, totems) }, shape('pips', 8, 0));
  }
});

// nextGate runs inside vm with a timeout, so an unbounded chain walk fails instead of hanging.
const NEXT_SRC = ['../music-keys.js', '../worlddef.js', '../hub.js']
  .map((f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n');
const next = (records, totems, { failed = [], rest = {}, cooldownS } = {}) => {
  const sandbox = { records, totems, failed, rest, cooldownS };
  vm.runInNewContext(NEXT_SRC + '\nthis.out = HubGates.nextGate(records, totems, new Set(failed), rest, cooldownS);',
    sandbox, { timeout: 1000 });
  return sandbox.out;
};
const SEVEN = [1, 2, 3, 4, 5, 6, 7].map((n) => rec(`W${n}`, n === 1 ? null : `W${n - 1}`, true, 8));
const allLit = (records) => t(Object.fromEntries(records.map((r) => [r.id, 8])));

test('AC 16: W1 Lit, W2 Open, W3 Sealed gives W2; none when W2 is Resting', () => {
  const records = [W1, W2, rec('W3', 'W2', true, 8)];
  assert.equal(next(records, t({ W1: 8 })), 'W2');
  assert.equal(next(records, t({ W1: 8 }), { failed: ['W2'], rest: { W2: 0 } }), null);
});

test('AC 16: none when all seven are Lit, and none when no world is built', () => {
  assert.equal(next(SEVEN, allLit(SEVEN)), null);
  assert.equal(next(SEVEN.map((r) => ({ ...r, built: false })), {}), null);
});

test('next gate: W2 again once its resting time has run out', () => {
  const o = { failed: ['W2'], rest: { W2: 60 } };
  assert.equal(next(RECORDS, t({ W1: 8 }), o), 'W2');
  assert.equal(next(RECORDS, t({ W1: 8 }), { ...o, cooldownS: 90 }), null);
});

test('next gate: the hub record is never returned', () => {
  const hub = { id: 'hub', kind: 'hub', built: true };
  assert.equal(next([hub, ...RECORDS], t({ W1: 3 })), 'W1');
  assert.equal(next([hub, ...RECORDS], t({ W1: 8, W2: 8 })), null);
  assert.equal(next([{ ...hub, opensAfter: null }], {}), null, 'even a hub that would read Open');
});

test('next gate: seven worlds out of chain order, smallest chain index wins', () => {
  // Stale save: W1 and W4 finished, W6 finished, so W2, W5 and W7 all read Open.
  const records = [6, 4, 2, 0, 5, 3, 1].map((i) => SEVEN[i]);
  assert.equal(next(records, t({ W1: 8, W4: 8, W6: 8 })), 'W2');
});

test('next gate: a tie goes to the first in the records list', () => {
  const shared = [W1, rec('A', 'W1', true, 8), rec('B', 'W1', true, 8)];
  assert.equal(next(shared, t({ W1: 8 })), 'A');
  assert.equal(next([...shared].reverse(), t({ W1: 8 })), 'B');
  const firsts = [rec('A', null, true, 8), rec('B', null, true, 8)];
  assert.equal(next(firsts, {}), 'A');
  assert.equal(next([...firsts].reverse(), {}), 'B');
});

test('next gate: a loop ends, and an Open world outside it comes first', () => {
  const loop = [rec('A', 'B', true, 8), rec('B', 'A', true, 8)];
  assert.equal(next(loop, t({ B: 8 })), 'A'); // old save: A reads Open
  assert.equal(next([...loop, rec('C', null, true, 8)], t({ B: 8 })), 'C');
  const upToW7 = { ...allLit(SEVEN.slice(0, 6)), ...t({ B: 8 }) };
  assert.equal(next([...loop, ...SEVEN], upToW7), 'W7', 'even the last world of a full chain');
});

test('next gate: a chain that breaks at a missing record counts the steps up to the break', () => {
  const broken = [rec('B', 'A', true, 8), rec('A', 'gone', true, 8)]; // B reads Open, 2 steps back
  assert.equal(next([...broken, rec('C', null, true, 8)], t({ A: 8 })), 'C');
  assert.equal(next([...SEVEN.slice(0, 4), ...broken], t({ W1: 8, W2: 8, W3: 8, A: 8 })), 'B');
});

// Story 066: the gates' looks, built with the vendored three.js (geometry needs no canvas).
const GATE_SRC = ['../vendor/three.min.js', '../music-keys.js', '../worlddef.js', '../hub.js']
  .map((f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n');
const PRE_ACCENT = 0xff8800;
const OWN_ACCENT = 0x9abcf5;

// Gate world G opens after P. P's motif is the half sun, G's is unknown (the fallback shape).
function gateScene({ total = 8, built = true, opensAfter = 'P', broken = {}, spoke = [[0, 0], [5, 0]] } = {}) {
  const [x, z] = spoke[spoke.length - 1];
  const records = [
    { id: 'hub', kind: 'hub', gates: [{ world: 'G', x, z, spoke }] },
    { id: 'P', name: 'Pine Vale', kind: 'world', built: true, opensAfter: null, motif: ['colonnade'], totems: { total }, palette: { accent: PRE_ACCENT } },
    { id: 'G', name: 'Glow Cave', kind: 'world', built, opensAfter, motif: ['nope'], totems: { total: 8 }, palette: { accent: OWN_ACCENT }, ...broken },
  ];
  const sandbox = { console };
  vm.runInNewContext(GATE_SRC + `
const records = ${JSON.stringify(records)};
this.H = HubGates;
this.records = records;
this.scene = new THREE.Scene();
this.gates = HubGates.buildGates(this.scene, records, () => 2, {}, () => new THREE.Sprite(new THREE.SpriteMaterial()));
this.linear = (hex) => new THREE.Color(hex).convertSRGBToLinear().getHex();`, sandbox);
  const { H, gates, linear } = sandbox;
  const failed = new Set();
  const show = (lit = {}) => H.showGates(gates, sandbox.records, t(lit), failed);
  const tick = (dt, o) => H.hubTick(dt, ctx(failed, o));
  return { H, gate: gates[0], scene: sandbox.scene, linear, failed, show, tick };
}
const marks = (mesh) => (mesh.visible ? mesh.geometry.drawRange.count / mesh.userData.perMark : 0);
const doorOpen = (gate) => gate.leaves.every((l) => l.rotation.y !== 0);

test('AC 27: resting brightness is Coming soon at 0, halfway at 30, normal at 60 and beyond', () => {
  const { H } = gateScene();
  const { comingSoon, open, lit } = H.LOOK_BRIGHTNESS;
  for (const [normal, end] of [['open', open], ['lit', lit]]) {
    const at = (rest) => H.emblemBrightness('resting', normal, rest, 60);
    assert.equal(at(0), comingSoon);
    assert.ok(Math.abs(at(30) - (comingSoon + end) / 2) < 1e-12);
    assert.equal(at(60), end);
    assert.equal(at(600), end);
    let last = at(0);
    for (let rest = 0.5; rest <= 70; rest += 0.5) {
      assert.ok(at(rest) >= last, `never falls at ${rest}`);
      last = at(rest);
    }
    for (const bad of [-5, NaN, undefined]) assert.equal(at(bad), comingSoon, String(bad));
  }
  for (const state of ['comingSoon', 'sealed', 'open', 'lit']) assert.equal(H.emblemBrightness(state, state), H.LOOK_BRIGHTNESS[state]);
});

test('AC 27: a resting gate warms as hub time passes, holds when it does not, and ends Open', () => {
  const { H, gate, failed, show, tick } = gateScene({ opensAfter: null });
  const glow = () => gate.own.material.emissiveIntensity;
  failed.add('G');
  H.join('G');
  show();
  assert.equal(glow(), H.LOOK_BRIGHTNESS.comingSoon);
  assert.equal(doorOpen(gate), false);
  tick(30);
  show();
  const half = glow();
  assert.ok(half > H.LOOK_BRIGHTNESS.comingSoon && half < H.LOOK_BRIGHTNESS.open);
  for (const stop of [{ paused: true }, { dead: true }, { place: 'W2' }]) {
    tick(10, stop);
    show();
    assert.equal(glow(), half, JSON.stringify(stop));
  }
  tick(30);
  show();
  assert.equal(glow(), H.LOOK_BRIGHTNESS.open);
  assert.equal(doorOpen(gate), true);
});

test('AC 27: a resting gate whose stars are all found warms towards the Lit brightness', () => {
  const { H, gate, failed, show, tick } = gateScene({ opensAfter: null });
  const { comingSoon, lit } = H.LOOK_BRIGHTNESS;
  failed.add('G');
  H.join('G');
  tick(30);
  show({ G: 8 });
  assert.equal(gate.state, 'resting');
  assert.ok(Math.abs(gate.own.material.emissiveIntensity - (comingSoon + lit) / 2) < 1e-12);
});

test("Sealed shows the required world's emblem, 3 of 8 pips lit, and a closed door", () => {
  const { H, gate, linear, show } = gateScene();
  show({ P: 3 });
  assert.equal(gate.state, 'sealed');
  assert.deepEqual([gate.required.visible, gate.own.visible], [true, false]);
  assert.equal(gate.required.material.emissive.getHex(), linear(PRE_ACCENT));
  assert.equal(gate.required.material.emissiveIntensity, H.LOOK_BRIGHTNESS.sealed);
  assert.notEqual(gate.required.geometry.attributes.position.count, gate.own.geometry.attributes.position.count);
  assert.deepEqual([marks(gate.pips.lit), marks(gate.pips.unlit)], [3, 5]);
  assert.equal(gate.pips.unlit.geometry.drawRange.start, 3 * gate.pips.unlit.userData.perMark);
  assert.equal(doorOpen(gate), false);
  assert.equal(gate.glow.visible, false);
  show({ P: 4 });
  assert.deepEqual([marks(gate.pips.lit), marks(gate.pips.unlit)], [4, 4], 'follows the count');
});

test('12 pips fit on the beam; above 12 the marks ring the door instead', () => {
  const box = (total) => {
    const { gate, show } = gateScene({ total });
    show({ P: 5 });
    assert.deepEqual([marks(gate.pips.lit), marks(gate.pips.unlit)], [5, total - 5]);
    gate.pips.unlit.geometry.computeBoundingBox();
    return gate.pips.unlit.geometry.boundingBox;
  };
  const row = box(12);
  assert.ok(row.max.x <= 2.7 && row.min.y > 3.58, 'on the beam');
  const ring = box(13);
  assert.ok(ring.max.y < 3.58 && ring.min.y < 1.5 && ring.max.x < 1.56, 'on the door');
});

test('a world with a broken palette or motif still gets its Coming soon gate, with the fallback emblem', () => {
  for (const broken of [{ palette: undefined }, { palette: 'blue' }, { palette: {} }, { motif: 'colonnade' }, { motif: undefined }]) {
    const { gate, show } = gateScene({ built: false, opensAfter: null, broken });
    show();
    assert.equal(gate.state, 'comingSoon', JSON.stringify(broken));
    assert.equal(gate.own.geometry.attributes.position.count, gateScene().gate.own.geometry.attributes.position.count);
  }
});

test('the closed door is two halves with a seam, and nothing shows through it', () => {
  const { gate, show } = gateScene({ built: false, opensAfter: null });
  show();
  // Each leaf's own span across the doorway, in gate metres: the slab in front, and the lip behind the seam.
  const spans = gate.leaves.map((leaf) => {
    const p = leaf.geometry.attributes.position;
    const xs = (front) => Array.from({ length: p.count }, (_, i) => i).filter((i) => !front || p.getZ(i) > 0.1).map((i) => p.getX(i) + leaf.position.x);
    return { front: [Math.min(...xs(true)), Math.max(...xs(true))], all: [Math.min(...xs(false)), Math.max(...xs(false))] };
  });
  const [left, right] = spans;
  const seam = right.front[0] - left.front[1];
  assert.ok(seam > 0.05 && seam < 0.15, `seam ${seam}`);
  assert.ok(left.all[1] >= right.all[0] - 1e-6, 'the lip closes the seam');
});

test("the gate's posts and beam show no slice of the circles in the stone picture", () => {
  const { gate } = gateScene();
  const frame = gate.group.children.find((o) => o.castShadow && !gate.leaves.includes(o));
  const { normal, uv } = frame.geometry.attributes;
  const CIRCLE = 0.354; // genStone in textures.js: the outer circle, as a share of the picture, round its middle
  // How far the span from lo to hi is from the middle of the nearest picture (0.5, 1.5, ...).
  const miss = (lo, hi) => (Math.floor(hi - 0.5) >= lo - 0.5 ? 0 : Math.min(lo - 0.5 - Math.floor(lo - 0.5), Math.ceil(hi - 0.5) - (hi - 0.5)));
  let upright = 0;
  for (let face = 0; face < uv.count; face += 6) { // a box face is two triangles
    if (Math.abs(normal.getY(face)) > 0.5) continue;
    upright++;
    const at = [0, 1, 2, 3, 4, 5].map((i) => [uv.getX(face + i), uv.getY(face + i)]);
    const [u, v] = [0, 1].map((k) => miss(Math.min(...at.map((p) => p[k])), Math.max(...at.map((p) => p[k]))));
    assert.ok(Math.hypot(u, v) > CIRCLE, `face ${face / 6}: ${Math.hypot(u, v).toFixed(3)} from the middle of the picture`);
  }
  assert.equal(upright, 28, 'four sides of the beam, and of the post, foot and cap on each side');
});

test('a closed door hides itself only while it stands between the camera and the player', () => {
  // The gate stands at (5, 0) and faces -x, so its doorway runs along z.
  const { H, gate, show } = gateScene({ built: false, opensAfter: null });
  show();
  const doorShown = (eye, player) => {
    H.clearView([gate], { x: eye[0], z: eye[1] }, { x: player[0], z: player[1] });
    assert.equal(gate.leaves[0].visible, gate.leaves[1].visible);
    return gate.leaves[0].visible;
  };
  assert.equal(doorShown([-6, 0], [3, 0]), true, 'player in front, camera behind them');
  assert.equal(doorShown([-4, 0], [7, 0]), false, 'player walked through');
  assert.equal(doorShown([14, 1], [3, -1]), false, 'camera on the far side, player in front');
  assert.equal(doorShown([-4, 0], [7, 12]), true, 'the line of sight passes beside the gate');
  assert.equal(doorShown([6, 0], [17, 0]), true, 'camera came through too');
  assert.equal(doorShown([5, 0], [5, 0]), true, 'both in the doorway');

  const open = gateScene({ opensAfter: null });
  open.show();
  open.H.clearView([open.gate], { x: -4, z: 0 }, { x: 7, z: 0 });
  assert.equal(open.gate.leaves[0].visible, true, 'an open door is already out of the way');
});

test('a closed door hides itself at an angled gate too', () => {
  // The gate stands at (3, 4) and faces (-0.6, -0.8). Points are [metres in front, metres across].
  const { H, gate, show } = gateScene({ built: false, opensAfter: null, spoke: [[0, 0], [3, 4]] });
  show();
  const at = ([front, across]) => ({ x: 3 - 0.6 * front - 0.8 * across, z: 4 - 0.8 * front + 0.6 * across });
  for (const [eye, player, shown] of [
    [[8, 1], [-3, -1], false], // crosses 0.5 m from the middle
    [[8, -6], [-3, 4], false], // crosses 1.3 m from the middle
    [[8, 1], [-3, 6], true], // passes 4.6 m to the side
    [[8, -9], [-3, -1], true], // passes 3.2 m to the other side
    [[6, 5], [2, -4], true], // both in front
    [[-2, 5], [-7, -4], true], // both behind
  ]) {
    H.clearView([gate], at(eye), at(player));
    assert.equal(gate.leaves[0].visible, shown, `camera ${eye}, player ${player}`);
  }
});

test('a circle of pips hides with the door it sits on; a row on the beam stays', () => {
  const shown = (o) => !o || (o.visible && shown(o.parent));
  for (const [total, onDoor] of [[16, true], [8, false]]) {
    const { H, gate, scene, show } = gateScene({ total });
    show({ P: 5 });
    scene.updateMatrixWorld(true);
    const { lit, unlit } = gate.pips;
    const middle = lit.localToWorld(lit.position.clone().set(0, 0, 0));
    assert.ok(Math.hypot(middle.x - 5, middle.z) < 1e-9, 'centred on the gate');
    H.clearView([gate], { x: -6, z: 0 }, { x: 3, z: 0 });
    assert.deepEqual([shown(lit), shown(unlit)], [true, true], `${total}: player in front`);
    H.clearView([gate], { x: -4, z: 0 }, { x: 7, z: 0 });
    assert.deepEqual([shown(lit), shown(unlit)], [!onDoor, !onDoor], `${total}: player behind`);
  }
});

test('Open, Lit and Coming soon: own emblem, no pips, door and glow to match', () => {
  const looks = (opts, lit) => {
    const { gate, linear, show } = gateScene(opts);
    show(lit);
    assert.equal(gate.own.visible, true);
    assert.equal(gate.own.material.emissive.getHex(), linear(OWN_ACCENT));
    if (gate.pips) assert.deepEqual([gate.pips.lit.visible, gate.pips.unlit.visible], [false, false]);
    return [gate.state, doorOpen(gate), gate.glow.visible, gate.frame.visible];
  };
  assert.deepEqual(looks({ built: false }, {}), ['comingSoon', false, false, false]);
  assert.deepEqual(looks({ opensAfter: null }, {}), ['open', true, true, false]);
  assert.deepEqual(looks({}, { P: 8, G: 8 }), ['lit', true, true, true]);
});

// Story 067: the words for each gate, and when they are said.
const { gateLabel, announceGates } = load();
const named = (name, ...args) => ({ name, ...rec(...args) });
const NAMED = [named('Sunlit Ruins', 'W1', null, true, 8), named('Deep Forest', 'W2', 'W1', true, 8),
  named('Cloud Isle', 'W3', 'W2', false)];
const label = (id, totems, { records = NAMED, failed = [], rest = {} } = {}) =>
  gateLabel(id, records, totems, new Set(failed), rest);

test('AC 12a: each of the five states has its Rule 5 string', () => {
  assert.equal(label('W1', {}), 'Open. Sunlit Ruins.');
  assert.equal(label('W1', t({ W1: 8 })), 'Lit. Sunlit Ruins, all stars found.');
  assert.equal(label('W2', t({ W1: 3 })), 'Sealed. Light Sunlit Ruins first, 3 of 8.');
  assert.equal(label('W3', {}), 'Cloud Isle. Not ready yet.');
  assert.equal(label('W1', {}, { failed: ['W1'] }), 'Sunlit Ruins. Not ready yet.');
});

test("AC 12a: Sealed says the required world's own total", () => {
  const records = [named('Sunlit Ruins', 'W1', null, true, 12), ...NAMED.slice(1)];
  assert.equal(label('W2', { W1: { total: 12, lit: 5 } }, { records }), 'Sealed. Light Sunlit Ruins first, 5 of 12.');
});

test('AC 12a: an unbuilt or missing required world gives "Sealed. Not ready yet."', () => {
  const after = (pre) => [...NAMED, named('Far Shore', 'W4', pre, true, 8)];
  for (const pre of ['W3', 'gone']) {
    assert.equal(label('W4', {}, { records: after(pre) }), 'Sealed. Not ready yet.', pre);
  }
});

test('a built world resting with stars already found says only that it is not ready', () => {
  assert.equal(label('W1', t({ W1: 8 }), { failed: ['W1'], rest: { W1: 30 } }), 'Sunlit Ruins. Not ready yet.');
});

test('a world with a missing or non-text name says "Not ready yet."', () => {
  for (const name of [undefined, 7, '']) {
    assert.equal(label('X', {}, { records: [{ ...rec('X', null, false), name }] }), 'Not ready yet.', String(name));
  }
});

const spot = (label, x = 0) => ({ group: { position: { x, z: 0 } }, label, heard: '' });
function listener(gates) {
  const said = [];
  const at = (x, z = 0) => announceGates(gates, { x, z }, (words) => said.push(words));
  return { said, at };
}

test('AC 12: 6.0 m along the ground counts as near, and just outside does not', () => {
  for (const [x, z, words] of [[6, 0, ['A']], [0, -6, ['A']], [6.001, 0, []], [4.3, 4.3, []]]) {
    const { said, at } = listener([spot('A')]);
    at(x, z);
    assert.deepEqual(said, words, `${x}, ${z}`);
  }
});

test('AC 12: said once while the player stays, emptied once on leaving, said once on return', () => {
  const { said, at } = listener([spot('A')]);
  at(20);
  assert.deepEqual(said, [], 'no gate in range');
  at(5);
  for (let i = 0; i < 60; i++) at(3);
  assert.deepEqual(said, ['A']);
  at(7);
  at(8);
  assert.deepEqual(said, ['A', '']);
  at(5);
  at(5);
  assert.deepEqual(said, ['A', '', 'A']);
});

test('AC 12: the player has left as soon as they are past 6.0 m', () => {
  const { said, at } = listener([spot('A')]);
  at(6);
  at(6.001);
  at(6);
  assert.deepEqual(said, ['A', '', 'A']);
});

test('leaving one gate as another is entered ends with the new label, in either list order', () => {
  for (const flip of [false, true]) {
    const gates = [spot('A', 0), spot('B', 20)];
    const { said, at } = listener(flip ? [...gates].reverse() : gates);
    at(0);
    at(20);
    assert.deepEqual(said, ['A', 'B']);
  }
});

test('Rule 5: a state change while near says the new label once', () => {
  const { gate, show } = gateScene();
  const { said, at } = listener([gate]);
  const frames = (lit) => {
    for (let i = 0; i < 3; i++) {
      show(lit);
      at(5);
    }
  };
  frames({ P: 3 });
  frames({ P: 4 });
  frames({ P: 8 });
  assert.deepEqual(said, ['Sealed. Light Pine Vale first, 3 of 8.', 'Sealed. Light Pine Vale first, 4 of 8.',
    'Open. Glow Cave.']);
});

test('leaving on the very frame the words change still empties the area', () => {
  const { gate, show } = gateScene();
  const { said, at } = listener([gate]);
  show({ P: 3 });
  at(5);
  show({ P: 4 });
  at(-1.5); // 6.5 m from the gate
  assert.deepEqual(said, ['Sealed. Light Pine Vale first, 3 of 8.', '']);
});

test('a state change that keeps the same words is not said again', () => {
  const { H, gate, failed, show } = gateScene({ built: false, opensAfter: null });
  const { said, at } = listener([gate]);
  show();
  at(5);
  failed.add('G');
  H.join('G');
  show();
  at(5);
  assert.equal(gate.state, 'resting');
  assert.deepEqual(said, ['Glow Cave. Not ready yet.']);
});

test('Rule 5: a resting gate says it is not ready, then its new label once when the rest ends', () => {
  const { H, gate, failed, show, tick } = gateScene({ opensAfter: null });
  const { said, at } = listener([gate]);
  failed.add('G');
  H.join('G');
  for (let second = 0; second < 62; second++) {
    show();
    at(5);
    tick(1);
  }
  assert.deepEqual(said, ['Glow Cave. Not ready yet.', 'Open. Glow Cave.']);
});

test('a Coming soon gate is four visible meshes, placed on the land facing back along its spoke', () => {
  const { gate, scene, show } = gateScene({ built: false, opensAfter: null });
  show();
  assert.equal(gate.group.children.filter((c) => c.visible).length, 4);
  assert.equal(scene.children[0], gate.group);
  assert.deepEqual([gate.group.position.x, gate.group.position.y, gate.group.position.z], [5, 2, 0]);
  assert.equal(gate.group.rotation.y, -Math.PI / 2);
});

// ---------- Story 034: validateGates ----------

const { validateGates } = load();
const SPAWN = { x: 0, z: 0 };
const world = (id, built = false) => ({ id, kind: 'world', built });
const entry = (id, x, z = 0, extra = {}) => ({ world: id, x, z, spoke: [[0, 0], [1, 0]], ...extra });
const worldsOf = (list) => [...list].map((e) => e.world).sort();
// Judges `entries` with each id in `builtIds` built; results as sorted world ids.
function judge(entries, builtIds = [], spawn = SPAWN, isDry = () => true) {
  const records = ['a', 'b', 'c'].map((id) => world(id, builtIds.includes(id)));
  const out = validateGates(entries, records, spawn, isDry);
  return { kept: worldsOf(out.kept), dropped: worldsOf(out.dropped), rejected: worldsOf(out.rejected) };
}
const only = (kept = [], dropped = [], rejected = []) => ({ kept, dropped, rejected });

test('Story 034 AC17: an unbuilt gate is valid from 9.6 to 40 m from spawn and dropped outside', () => {
  for (const at of [(d) => entry('a', d), (d) => entry('a', 0, d)]) { // along x, then along z
    for (const d of [9.6, 40]) assert.deepEqual(judge([at(d)]), only(['a']), String(d));
    for (const d of [9.59, 40.01]) assert.deepEqual(judge([at(d)]), only([], ['a']), String(d));
  }
});

test('Story 034 AC17: a gate with a ring of 3.0 is valid from 10.6 m from spawn', () => {
  assert.deepEqual(judge([entry('a', 10.6, 0, { ring: 3 })]), only(['a']));
  assert.deepEqual(judge([entry('a', 10.59, 0, { ring: 3 })]), only([], ['a']));
});

test('Story 034 AC17: the same entry for a built world is rejected, not dropped', () => {
  for (const x of [9.59, 40.01]) assert.deepEqual(judge([entry('a', x)], ['a']), only([], [], ['a']), String(x));
});

test('Story 034 AC17: the distance is measured from spawn, not from the origin', () => {
  assert.deepEqual(judge([entry('a', 110)], [], { x: 100, z: 0 }), only(['a']));
  assert.deepEqual(judge([entry('a', 10)], [], { x: 100, z: 0 }), only([], ['a']));
  assert.deepEqual(judge([entry('a', 0, 110)], [], { x: 0, z: 100 }), only(['a']));
});

test('Story 034 AC17: a wet ring centre is bad, judged at the gate\'s own x and z', () => {
  const asked = [];
  const wet = (x, z) => { asked.push([x, z]); return false; };
  assert.deepEqual(judge([entry('a', 20, 3)], [], SPAWN, wet), only([], ['a']));
  assert.deepEqual(judge([entry('a', 20, 3)], ['a'], SPAWN, wet), only([], [], ['a']));
  assert.deepEqual(asked, [[20, 3], [20, 3]]);
});

test('Story 034 AC18: two gates 6.0 m apart stand, 5.9 m apart do not', () => {
  assert.deepEqual(judge([entry('a', 20), entry('b', 26)]), only(['a', 'b']));
  assert.deepEqual(judge([entry('a', 10.4), entry('b', 16.4)]), only(['a', 'b']), '16.4 - 10.4 is 5.999999999999998');
  assert.deepEqual(judge([entry('a', 20), entry('b', 25.9)]), only([], ['a', 'b']));
  assert.deepEqual(judge([entry('a', 20), entry('b', 20, 6)]), only(['a', 'b']), 'along z');
  assert.deepEqual(judge([entry('a', 20), entry('b', 20, 5.9)]), only([], ['a', 'b']), 'along z');
});

test('Story 034 AC18: with a ring of 3.0, 6.9 m apart is too close and 7.0 m is not', () => {
  const wide = entry('a', 20, 0, { ring: 3 });
  assert.deepEqual(judge([wide, entry('b', 27)]), only(['a', 'b']));
  assert.deepEqual(judge([wide, entry('b', 26.9)]), only([], ['a', 'b']));
  assert.deepEqual(judge([entry('b', 26.9), wide]), only([], ['a', 'b']), 'the wide gate listed second');
});

test('Story 034 AC18: a close pair loses the unbuilt one, both unbuilt, or rejects both built', () => {
  const pair = [entry('a', 20), entry('b', 25.9)];
  assert.deepEqual(judge(pair, ['a']), only(['a'], ['b']));
  assert.deepEqual(judge(pair, ['b']), only(['b'], ['a']));
  assert.deepEqual(judge(pair), only([], ['a', 'b']));
  assert.deepEqual(judge(pair, ['a', 'b']), only([], [], ['a', 'b']));
});

test('Story 034 AC18: a built A keeps its gate and B and C are dropped in every list order', () => {
  const a = entry('a', 20);
  const b = entry('b', 25.5, Math.sqrt(5.9 ** 2 - 5.5 ** 2));
  const c = entry('c', 31);
  for (const list of [[a, b, c], [a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]]) {
    assert.deepEqual(judge(list, ['a']), only(['a'], ['b', 'c']), list.map((e) => e.world).join(''));
  }
});

test('Story 034 AC18: a spoke needs 2 points, at most 8 m apart, all pairs of numbers', () => {
  const spoke = (s) => judge([entry('a', 20, 0, { spoke: s })]);
  assert.deepEqual(spoke([[0, 0], [8, 0]]), only(['a']));
  for (const s of [[[0, 0]], undefined, 'x', [[0, 0], [8.01, 0]], [[0, 0], [0, 8.01]], [[0, 0], [1, 0], [10, 0]], [[0, 0], , [1, 0]],
    [[0, 0], [NaN, 0]], [[0, 0], [1, null]], [[0, 0], ['1', 0]], [[0, 0], [1]]]) {
    assert.deepEqual(spoke(s), only([], ['a']), JSON.stringify(s));
  }
});

test('Story 034: a world listed twice has no valid entry, in either order', () => {
  const good = entry('a', 20);
  const bad = entry('a', 500);
  for (const list of [[good, bad], [bad, good]]) {
    assert.deepEqual(judge(list), only([], ['a', 'a']));
    assert.deepEqual(judge(list, ['a']), only([], [], ['a', 'a']));
  }
});

test('Story 034: an entry naming no world record is always dropped', () => {
  const records = [world('a', true), { id: 'hub', kind: 'hub', built: true }];
  const list = [entry('nowhere', 20), entry('hub', 30), null, 'a'];
  const out = validateGates(list, records, SPAWN, () => true);
  assert.deepEqual([...out.dropped].map((d) => d.world), ['nowhere', 'hub', null, null]);
  assert.equal(out.kept.length + out.rejected.length, 0);
});

test('Story 034: a position or ring that is not a number never passes', () => {
  for (const key of ['x', 'z', 'ring']) {
    for (const v of [NaN, null, '20', '2', Infinity]) {
      assert.deepEqual(judge([entry('a', 20, 0, { [key]: v })]), only([], ['a']), `${key} ${v}`);
    }
  }
  for (const key of ['x', 'z']) {
    const e = entry('a', 20);
    delete e[key];
    assert.deepEqual(judge([e]), only([], ['a']), `missing ${key}`);
  }
});

test('Story 034: a ring from 1.5 to 4 m is valid', () => {
  for (const ring of [1.5, 4]) assert.deepEqual(judge([entry('a', 20, 0, { ring })]), only(['a']), String(ring));
  for (const ring of [1.49, 4.01]) assert.deepEqual(judge([entry('a', 20, 0, { ring })]), only([], ['a']), String(ring));
});

test('Story 034: a bad entry never drops a good neighbour', () => {
  assert.deepEqual(judge([entry('a', 20), entry('b', 21, 0, { spoke: [] })]), only(['a'], ['b']));
});

test('Story 034: gates that are not a list are rejected', () => {
  for (const gates of [undefined, 'x', {}]) {
    const out = validateGates(gates, [], SPAWN, () => true);
    assert.equal(JSON.stringify(out), '{"kept":[],"dropped":[],"rejected":[{"world":null,"message":"gates must be a list"}]}');
  }
});

test('Story 034: the check changes nothing and keeps the same entry objects in order', () => {
  const list = [entry('b', 30), entry('a', 20), entry('c', 500)];
  const records = [world('a'), world('b'), world('c')];
  const before = JSON.stringify([list, records]);
  const out = validateGates(list, records, SPAWN, () => true);
  assert.equal(out.kept.length, 2);
  assert.equal(out.kept[0], list[0]);
  assert.equal(out.kept[1], list[1]);
  assert.match(out.dropped[0].message, /"c".*500/);
  assert.equal(JSON.stringify([list, records]), before);
});
