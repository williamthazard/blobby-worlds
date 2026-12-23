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
