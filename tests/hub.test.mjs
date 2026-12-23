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
