// Story 036: World transitions & carried state AC 1, 14, 17, 19 (crossing state machine).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTransitions } from './helpers/transitions-harness.mjs';

const BUILT = ['a', 'b'];
const BUSY = ['Covering', 'Switching', 'Loading', 'Revealing'];
const FADE_MS = 400; // GDD fade_s

const load = () => loadTransitions().Transitions;
const ctx = (dead = false) => ({ dead, isBuilt: (id) => BUILT.includes(id) });
const go = (T, target, extra = {}, dead = false) =>
  T.trigger({ target, gatePos: { x: 1, z: 2 }, ...extra }, ctx(dead));

/** Steps an accepted crossing forward until it is in `name`. */
function advanceTo(T, name) {
  for (let i = 0; i < 10 && T.crossingState() !== name; i++) {
    if (T.crossingState() === 'Loading') T.loadDone();
    T.step(FADE_MS);
  }
  assert.equal(T.crossingState(), name);
}

function cross(T, target) {
  assert.equal(go(T, target), true);
  advanceTo(T, 'Idle');
}

function assertRejected(T, accept) {
  const before = [T.crossingState(), T.place()];
  assert.equal(accept(), false);
  assert.deepEqual([T.crossingState(), T.place()], before);
}

test('starts Idle in the hub and step does nothing there', () => {
  const T = load();
  T.step(10000);
  assert.equal(T.crossingState(), 'Idle');
  assert.equal(T.place(), 'hub');
});

test('AC 1: hub to A is accepted, A to B is rejected, only the hub is a target from A', () => {
  const T = load();
  cross(T, 'a');
  assert.equal(T.place(), 'a');
  assertRejected(T, () => go(T, 'b'));
  assert.equal(T.crossingState(), 'Idle');
  cross(T, 'hub');
  assert.equal(T.place(), 'hub');
});

test('the place changes on the step that leaves Switching', () => {
  const T = load();
  go(T, 'a');
  advanceTo(T, 'Switching');
  assert.equal(T.place(), 'hub');
  T.step(0);
  assert.equal(T.crossingState(), 'Loading');
  assert.equal(T.place(), 'a');
});

for (const name of BUSY) {
  test(`AC 17: a trigger during ${name} starts no second crossing`, () => {
    const T = load();
    go(T, 'a');
    advanceTo(T, name);
    assertRejected(T, () => go(T, 'b'));
    assertRejected(T, () => go(T, 'hub'));
    assertRejected(T, () => go(T, 'hub', { respawn: true }, true));
    advanceTo(T, 'Idle');
    assert.equal(T.place(), 'a');
  });
}

test('AC 17: a trigger a step before Idle is rejected, one as Idle returns is accepted', () => {
  const T = load();
  go(T, 'a');
  advanceTo(T, 'Revealing');
  T.step(FADE_MS - 1);
  assertRejected(T, () => go(T, 'hub'));
  T.step(1);
  assert.equal(go(T, 'hub'), true);
  assert.equal(T.crossingState(), 'Covering');
});

test('the target being the active place is rejected', () => {
  const T = load();
  assertRejected(T, () => go(T, 'hub'));
  cross(T, 'a');
  assertRejected(T, () => go(T, 'a'));
});

test('AC 19: an unbuilt or unknown world is rejected', () => {
  const T = load();
  assertRejected(T, () => go(T, 'nowhere'));
  assertRejected(T, () => T.trigger({ target: 'a' }, { dead: false, isBuilt: () => false }));
  assertRejected(T, () => T.trigger({ target: 'a' }, { dead: false, isBuilt: () => 'yes' }));
});

test('AC 19: dead starts no crossing without respawn', () => {
  const T = load();
  assertRejected(T, () => go(T, 'a', {}, true));
  cross(T, 'a');
  assertRejected(T, () => go(T, 'hub', {}, true));
});

test('AC 19: a respawn to the hub is accepted while dead', () => {
  const T = load();
  cross(T, 'a');
  assert.equal(go(T, 'hub', { respawn: true }, true), true);
  advanceTo(T, 'Idle');
  assert.equal(T.place(), 'hub');
});

test('a respawn that does not target the hub is rejected', () => {
  const T = load();
  assertRejected(T, () => go(T, 'a', { respawn: true }, true));
  assertRejected(T, () => go(T, 'a', { respawn: true }));
  assertRejected(T, () => go(T, 'hub', { respawn: true }, true)); // already there
});

test('a death during a crossing does not cancel it', () => {
  const T = load();
  go(T, 'a');
  T.step(100);
  assertRejected(T, () => go(T, 'hub', {}, true));
  advanceTo(T, 'Idle');
  assert.equal(T.place(), 'a');
});

test('Covering and Revealing last exactly 400 ms', () => {
  const T = load();
  go(T, 'a');
  T.step(FADE_MS - 1);
  assert.equal(T.crossingState(), 'Covering');
  T.step(1);
  assert.equal(T.crossingState(), 'Switching');
  advanceTo(T, 'Revealing');
  T.step(FADE_MS - 1);
  assert.equal(T.crossingState(), 'Revealing');
  T.step(1);
  assert.equal(T.crossingState(), 'Idle');
});

test('Loading waits for loadDone, and loadDone outside Loading does nothing', () => {
  const T = load();
  T.loadDone();
  go(T, 'a');
  T.loadDone();
  advanceTo(T, 'Switching');
  T.loadDone();
  T.step(0);
  T.step(10000);
  assert.equal(T.crossingState(), 'Loading');
  T.loadDone();
  assert.equal(T.crossingState(), 'Loading');
  T.step(0);
  assert.equal(T.crossingState(), 'Revealing');
});

test('a huge dt advances one state only', () => {
  const T = load();
  go(T, 'a');
  const seen = [];
  for (let i = 0; i < 4; i++) {
    T.loadDone();
    T.step(1e9);
    seen.push(T.crossingState());
  }
  assert.deepEqual(seen, ['Switching', 'Loading', 'Revealing', 'Idle']);
});

test('AC 14: quality applies at once when Idle', () => {
  const T = load();
  let runs = 0;
  T.applyQualityWhenIdle(() => runs++);
  assert.equal(runs, 1);
});

for (const name of BUSY) {
  test(`AC 14: quality requested during ${name} applies only after Idle, newest only, once`, () => {
    const T = load();
    go(T, 'a');
    advanceTo(T, name);
    const runs = [];
    T.applyQualityWhenIdle(() => runs.push('old'));
    T.applyQualityWhenIdle(() => runs.push(`new:${T.crossingState()}`));
    assert.deepEqual(runs, []);
    advanceTo(T, 'Idle');
    assert.deepEqual(runs, ['new:Idle']);
    cross(T, 'hub');
    assert.deepEqual(runs, ['new:Idle']);
  });
}

test('AC 14: a waiting apply may start a crossing and queue another', () => {
  const T = load();
  let later = 0;
  go(T, 'a');
  T.applyQualityWhenIdle(() => {
    assert.equal(go(T, 'hub'), true);
    T.applyQualityWhenIdle(() => later++);
  });
  advanceTo(T, 'Covering'); // still the first crossing
  advanceTo(T, 'Revealing');
  T.step(FADE_MS);
  assert.equal(T.crossingState(), 'Covering');
  assert.equal(later, 0);
  advanceTo(T, 'Idle');
  assert.equal(later, 1);
});
