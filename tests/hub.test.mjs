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
