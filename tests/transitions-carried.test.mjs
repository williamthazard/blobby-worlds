import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTransitions, plain } from './helpers/transitions-harness.mjs';

// Story 018: World transitions & carried state AC 48, AC 44, AC 51.
const CTX = { worldIds: ['w1', 'w2'], gateStates: ['comingSoon', 'sealed', 'open', 'lit'] };
const lit = { total: 3, lit: 3 };
const DEFAULTS = (h) => ({
  stars: 0, piles: {}, friends: [], totems: {}, secrets: {}, breathRelic: false,
  health: h.maxHp, air: h.airMax, lastSeen: {}, cards: { worlds: [], final: false },
});

test('AC 48: the boot object deep-equals the defaults and is what carried() returns', () => {
  const h = loadTransitions();
  const T = h.Transitions;
  assert.deepEqual(plain(T.carried()), DEFAULTS(h));
  assert.equal(T.carried(), T.carried());
  assert.deepEqual(plain(T.carried()), plain(T.defaults()));
  assert.notEqual(T.defaults(), T.defaults());
});

test('AC 48: after startSession the installed object is what carried() returns, not the boot object, not handed', () => {
  const T = loadTransitions().Transitions;
  const boot = T.carried();
  const handed = { stars: 4 };
  const installed = T.startSession(handed, CTX);
  assert.equal(T.carried(), installed);
  assert.notEqual(installed, boot);
  assert.notEqual(installed, handed);
  assert.equal(installed.stars, 4);
});

// True when x is only JSON data: null, a bool, a finite number, a string, or plain arrays and objects of those.
function isPlainData(x) {
  if (x === null || typeof x === 'boolean' || typeof x === 'string') return true;
  if (typeof x === 'number') return isFinite(x);
  if (Array.isArray(x)) return x.every(isPlainData);
  if (Object.prototype.toString.call(x) !== '[object Object]') return false;
  const proto = Object.getPrototypeOf(x);
  if (proto !== null && Object.getPrototypeOf(proto) !== null) return false; // only a realm's Object.prototype
  return Object.keys(x).every((k) => isPlainData(x[k]));
}

test('AC 48: the boot object and an installed object are plain data that survive a JSON round trip', () => {
  const T = loadTransitions().Transitions;
  assert.ok(isPlainData(T.carried()), 'boot object');
  const fn = () => 1;
  const installed = T.startSession({
    stars: 3, piles: { hub: { x: 1, count: 2 } }, friends: [{ n: 1, f: fn }], totems: { w1: { total: 3, lit: 3, f: fn } },
    secrets: { w1: { d: new Date(0) } }, breathRelic: true, lastSeen: { w1: 'lit' }, cards: { worlds: ['w1'], final: false },
  }, CTX);
  assert.ok(isPlainData(installed), 'installed object');
  assert.equal(JSON.stringify(JSON.parse(JSON.stringify(installed))), JSON.stringify(installed));
  const cyc = [{ n: 1 }];
  cyc.push(cyc);
  const fromCycle = T.startSession({ friends: cyc, stars: 2 }, CTX);
  assert.ok(isPlainData(fromCycle), 'a cycle never reaches the live object');
  assert.deepEqual(plain(fromCycle.friends), []);
  assert.equal(fromCycle.stars, 2);
});

test('AC 48: every valid block is carried over, and nothing is shared with the handed object', () => {
  const T = loadTransitions().Transitions;
  const handed = {
    piles: { hub: { x: 1, count: 2 } }, friends: [{ n: 1 }], totems: { w1: { total: 3, lit: 3 } },
    secrets: { w1: { a: 1 } }, breathRelic: true, lastSeen: { w1: 'lit' }, cards: { worlds: ['w1'], final: false },
  };
  const out = T.startSession(handed, CTX);
  ['piles', 'friends', 'totems', 'secrets', 'lastSeen', 'cards'].forEach((k) => {
    assert.deepEqual(plain(out[k]), handed[k], `${k} is carried over`);
    assert.notEqual(out[k], handed[k], `${k} is a copy`);
  });
  assert.equal(out.breathRelic, true);
  assert.notEqual(out.friends[0], handed.friends[0]);
  assert.notEqual(out.totems.w1, handed.totems.w1);
});

test('AC 48: each defaults() call is independent, down to the inner blocks', () => {
  const T = loadTransitions().Transitions;
  const a = T.defaults();
  a.piles.hub = { count: 1 };
  a.cards.worlds.push('w1');
  a.friends.push({});
  const b = T.defaults();
  assert.deepEqual(plain(b.piles), {});
  assert.deepEqual(plain(b.cards.worlds), []);
  assert.deepEqual(plain(b.friends), []);
});

test('AC 44: stars -5, unknown totem id, no health or air -> repaired with exactly one warning', () => {
  const h = loadTransitions();
  const out = h.Transitions.startSession({ stars: -5, totems: { w1: lit, nope: lit } }, CTX);
  assert.equal(out.stars, 0);
  assert.deepEqual(Object.keys(out.totems), ['w1']);
  assert.equal(out.health, h.maxHp);
  assert.equal(out.air, h.airMax);
  assert.equal(h.warnings.length, 1);
  assert.equal(h.Transitions.carried(), out);
});

test('AC 44: a clean object logs no warning and a second check changes nothing', () => {
  const h = loadTransitions();
  const out = h.Transitions.startSession({ stars: 3, health: 5, air: 7.5 }, CTX);
  assert.equal(h.warnings.length, 0);
  const before = plain(out);
  h.Transitions.check(out, CTX);
  assert.deepEqual(plain(out), before);
  assert.equal(h.warnings.length, 0);
});

test('AC 44: health above max clamps, below 0 goes to 0, non-whole air is kept; 0 is clean', () => {
  const h = loadTransitions();
  assert.equal(h.Transitions.startSession({ health: 99, air: 7.5 }, CTX).health, h.maxHp);
  assert.equal(h.Transitions.carried().air, 7.5);
  assert.equal(h.Transitions.startSession({ health: -1 }, CTX).health, 0);
  const warned = h.warnings.length;
  const zero = h.Transitions.startSession({ health: 0, air: 0 }, CTX);
  assert.equal(zero.health, 0);
  assert.equal(zero.air, 0);
  assert.equal(h.warnings.length, warned, 'health and air of 0 are valid, not repaired');
});

test('AC 44: stars that are not a whole number of 0 or more are repaired', () => {
  const h = loadTransitions();
  assert.equal(h.Transitions.startSession({ stars: 2.7 }, CTX).stars, 2);
  [NaN, Infinity, -Infinity, '4', null, -1, -0.5].forEach((bad) => {
    const o = { stars: bad, health: 5, air: 5 };
    h.Transitions.check(o, CTX);
    assert.equal(o.stars, 0, `stars ${String(bad)} -> 0`);
  });
});

test('AC 44: a totems lit that is not a whole number of 0 or more becomes 0, with one warning; the total is kept', () => {
  [-4, '9', 2.5, NaN, Infinity, null, undefined].forEach((bad) => {
    const h = loadTransitions();
    const o = { ...plain(h.Transitions.defaults()), totems: { w1: { total: 8, lit: bad }, w2: { total: 8, lit: 9 } } };
    h.Transitions.check(o, CTX);
    assert.deepEqual(plain(o.totems), { w1: { total: 8, lit: 0 }, w2: { total: 8, lit: 9 } }, `lit ${String(bad)} -> 0, a stale 9 of 8 is kept`);
    assert.equal(h.warnings.length, 1, `lit ${String(bad)}`);
    h.Transitions.check(o, CTX);
    assert.equal(h.warnings.length, 1, 'a second check changes nothing');
  });
});

test('AC 44: a totems entry that is not an object is dropped', () => {
  const h = loadTransitions();
  const out = h.Transitions.startSession({ totems: { w1: 5, w2: lit } }, CTX);
  assert.deepEqual(plain(out.totems), { w2: lit });
  assert.equal(h.warnings.length, 1);
});

test('check returns the very object it was given', () => {
  const T = loadTransitions().Transitions;
  const clean = { stars: 1, health: 5, air: 5 };
  const dirty = { stars: -1 };
  assert.equal(T.check(clean, CTX), clean);
  assert.equal(T.check(dirty, CTX), dirty);
});

test('check: a pile whose count is not finite is dropped, even under the hub', () => {
  const T = loadTransitions().Transitions;
  const o = { stars: 1, piles: { hub: { count: Infinity }, w1: { count: 2 } }, health: 5, air: 5 };
  T.check(o, CTX);
  assert.deepEqual(plain(o.piles), { w1: { count: 2 } });
  assert.equal(o.stars, 1);
});

test('Transitions and its default gate states are frozen', () => {
  const T = loadTransitions().Transitions;
  assert.ok(Object.isFrozen(T), 'Transitions');
  assert.ok(Object.isFrozen(T.GATE_STATES), 'GATE_STATES');
  assert.throws(() => { 'use strict'; T.GATE_STATES.push('evil'); }, (e) => e.name === 'TypeError');
  const o = { lastSeen: { w1: 'evil' }, health: 5, air: 5 };
  T.check(o, CTX);
  assert.deepEqual(plain(o.lastSeen), {}, 'no new gate state got in');
});

test('AC 44: a field whose getter throws takes its default with one warning, and the session still starts', () => {
  const h = loadTransitions();
  const handed = { breathRelic: true };
  Object.defineProperty(handed, 'stars', { enumerable: true, get() { throw new Error('boom'); } });
  const out = h.Transitions.startSession(handed, CTX);
  assert.equal(out.stars, 0);
  assert.equal(out.breathRelic, true);
  assert.equal(h.Transitions.carried(), out);
  assert.equal(h.warnings.length, 1);
});

test('AC 44: each single repair logs exactly one warning', () => {
  const cases = [
    ['stars -5', { stars: -5 }],
    ['stars 2.7', { stars: 2.7 }],
    ['friends not a list', { friends: {} }],
    ['breathRelic not a bool', { breathRelic: 'yes' }],
    ['unknown totem id', { totems: { nope: { total: 1, lit: 1 } } }],
    ['unknown secrets id', { secrets: { nope: {} } }],
    ['null pile', { piles: { hub: null } }],
    ['bad lastSeen value', { lastSeen: { w1: 'bogus' } }],
    ['duplicate card world', { totems: { w1: lit }, cards: { worlds: ['w1', 'w1'], final: false } }],
    ['card worlds not a list', { cards: { worlds: 'a', final: false } }],
    ['card final not a bool', { cards: { worlds: [], final: 'b' } }],
    ['air above max', { air: 999 }],
    ['health below 0', { health: -1 }],
    ['air below 0', { air: -2 }],
    ['stars above the safe whole-number range', { stars: 1e308 }],
    ['a value that cannot be copied (BigInt)', { stars: 7n }],
    ['a value that cannot be copied (a cycle)', (() => { const a = {}; a.self = a; return { piles: a }; })()],
    ['a cycle inside a kept list', (() => { const a = [{ n: 1 }]; a.push(a); return { friends: a }; })()],
    ['an uncopyable value and a repair together', { stars: 7n, health: -1 }],
  ];
  cases.forEach(([name, handed]) => {
    const h = loadTransitions();
    h.Transitions.startSession(handed, CTX);
    assert.equal(h.warnings.length, 1, name);
  });
});

test('AC 44: a new game installs exactly the defaults', () => {
  const h = loadTransitions();
  [null, undefined, 5, 'x', []].forEach((handed) => {
    assert.deepEqual(plain(h.Transitions.startSession(handed, CTX)), DEFAULTS(h));
  });
  assert.equal(h.warnings.length, 0);
});

test('AC 44: an inherited field is not installed', () => {
  const T = loadTransitions().Transitions;
  assert.equal(T.startSession(Object.create({ stars: 9 }), CTX).stars, 0);
});

test('AC 44: a __proto__ own key does not change any prototype', () => {
  const T = loadTransitions().Transitions;
  const handed = JSON.parse('{"__proto__":{"x":1},"stars":1,"totems":{"__proto__":{"y":2}}}');
  const out = T.startSession(handed, CTX);
  const plainProto = Object.getPrototypeOf(T.defaults());
  assert.equal(Object.getPrototypeOf(out), plainProto, 'the installed object keeps the plain-object prototype');
  assert.equal(Object.getPrototypeOf(out.totems), plainProto, 'inner blocks keep it too');
  assert.equal(plainProto.x, undefined, 'the realm Object.prototype gained nothing');
  assert.equal(plainProto.y, undefined);
  assert.equal(out.x, undefined);
  assert.equal(out.totems.y, undefined);
  assert.equal(out.stars, 1);
});

test('AC 44: no "__proto__" key survives at any depth inside a kept block', () => {
  const T = loadTransitions().Transitions;
  const handed = JSON.parse('{"cards":{"__proto__":{"x":1},"worlds":[],"final":false},'
    + '"secrets":{"w1":{"__proto__":{"y":1},"a":1}},"totems":{"w1":{"__proto__":{"z":1},"total":3,"lit":1}},'
    + '"piles":{"hub":{"__proto__":{"q":1},"count":2}},"friends":[{"__proto__":{"r":1},"n":1}]}');
  const out = T.startSession(handed, CTX);
  const own = (o) => Object.prototype.hasOwnProperty.call(o, '__proto__');
  [out.cards, out.secrets.w1, out.totems.w1, out.piles.hub, out.friends[0]].forEach((block, i) => {
    assert.equal(own(block), false, `block ${i} keeps no __proto__ key`);
  });
  assert.equal(Object.assign({}, out.cards).x, undefined, 'copying a block cannot change a prototype');
  assert.deepEqual(plain(out.secrets.w1), { a: 1 });
  assert.equal(out.piles.hub.count, 2);
});

test('AC 44: piles that overflow stars stay a whole number, and a second check changes nothing', () => {
  const h = loadTransitions();
  const o = { stars: 1e15, piles: { g1: { count: 1e308 }, g2: { count: 1e308 } }, health: 5, air: 5 };
  h.Transitions.check(o, CTX);
  assert.equal(o.stars, Number.MAX_SAFE_INTEGER);
  assert.deepEqual(plain(o.piles), {});
  assert.equal(h.warnings.length, 1);
  h.Transitions.check(o, CTX);
  assert.equal(o.stars, Number.MAX_SAFE_INTEGER);
  assert.equal(h.warnings.length, 1, 'the second check logs nothing');
});

test('AC 44: a field present but undefined is treated as missing and takes its default silently', () => {
  const h = loadTransitions();
  const out = h.Transitions.startSession({ stars: undefined, health: undefined }, CTX);
  assert.equal(out.stars, 0);
  assert.equal(out.health, h.maxHp);
  assert.equal(h.warnings.length, 0);
});

test('AC 44: stars 2 and a pile of 3 under an unknown place -> stars 5, entry gone, second check leaves 5', () => {
  const h = loadTransitions();
  const out = h.Transitions.startSession({ stars: 2, piles: { ghost: { x: 1, count: 3 }, hub: { x: 0, count: 1 } } }, CTX);
  assert.equal(out.stars, 5);
  assert.deepEqual(Object.keys(out.piles), ['hub']);
  assert.equal(h.warnings.length, 1);
  h.Transitions.check(out, CTX);
  assert.equal(out.stars, 5);
  assert.equal(h.warnings.length, 1);
});

test('AC 44: piles with counts 0, 2.5, -1, "3" and a missing count are each dropped and add nothing', () => {
  const h = loadTransitions();
  const piles = { hub: { count: 0 }, w1: { count: 2.5 }, w2: { count: -1 }, a: { count: '3' }, b: {}, c: 7, d: null };
  const out = h.Transitions.startSession({ stars: 1, piles }, CTX);
  assert.deepEqual(plain(out.piles), {});
  assert.equal(out.stars, 1);
});

test('AC 51: no lastSeen and no cards -> defaults', () => {
  const T = loadTransitions().Transitions;
  const out = T.startSession({ stars: 1 }, CTX);
  assert.deepEqual(plain(out.lastSeen), {});
  assert.deepEqual(plain(out.cards), { worlds: [], final: false });
});

test('AC 51: unknown ids, bad gate values, unfinished and duplicate worlds are dropped; valid kept in order', () => {
  const h = loadTransitions();
  const out = h.Transitions.startSession({
    totems: { w1: lit, w2: lit, w3: { total: 3, lit: 1 } },
    lastSeen: { w1: 'lit', zzz: 'open', w2: 'bogus' },
    cards: { worlds: ['w2', 'nope', 'w3', 'w1', 'w2'], final: false },
  }, { worldIds: ['w1', 'w2', 'w3'], gateStates: CTX.gateStates });
  assert.deepEqual(plain(out.lastSeen), { w1: 'lit' });
  assert.deepEqual(plain(out.cards), { worlds: ['w2', 'w1'], final: false });
  assert.equal(h.warnings.length, 1);
});

test('AC 51: lastSeen keeps the default gate states when the caller passes only world ids', () => {
  const T = loadTransitions().Transitions;
  const out = T.startSession({ lastSeen: { w1: 'lit', w2: 'bogus' } }, { worldIds: ['w1', 'w2'] });
  assert.deepEqual(plain(out.lastSeen), { w1: 'lit' });
  ['comingSoon', 'sealed', 'open', 'lit'].forEach((s) => {
    assert.deepEqual(plain(T.startSession({ lastSeen: { w1: s } }, { worldIds: ['w1'] }).lastSeen), { w1: s }, s);
  });
});

test('AC 51: a card world counts as finished only when its totems have total > 0 and lit >= total', () => {
  const T = loadTransitions().Transitions;
  const kept = (totems) => plain(T.startSession({ totems, cards: { worlds: ['w1'], final: false } }, CTX).cards.worlds);
  assert.deepEqual(kept({ w1: { total: 3, lit: 3 } }), ['w1'], 'lit = total');
  assert.deepEqual(kept({ w1: { total: 3, lit: 4 } }), ['w1'], 'a stale lit > total still counts');
  assert.deepEqual(kept({ w1: { total: 3, lit: 2 } }), [], 'unfinished');
  assert.deepEqual(kept({ w1: { total: 0, lit: 0 } }), [], 'total 0 is never finished');
  assert.deepEqual(kept({ w1: { total: -3, lit: -1 } }), [], 'a negative total is never finished');
  assert.deepEqual(kept({ w1: { total: '3', lit: 3 } }), [], 'a string total');
  assert.deepEqual(kept({ w1: { total: 3, lit: '3' } }), [], 'a string lit');
  assert.deepEqual(kept({ w1: 5 }), [], 'a totems entry that is not an object');
  assert.deepEqual(kept({}), [], 'no totems entry');
});

test('AC 51: totems are repaired before cards, so a card for a dropped totem is dropped too', () => {
  const T = loadTransitions().Transitions;
  const o = { totems: 'x', cards: { worlds: ['w1'], final: false } };
  T.check(o, CTX);
  assert.deepEqual(plain(o.totems), {});
  assert.deepEqual(plain(o.cards.worlds), []);
  const h = loadTransitions();
  const arr = { totems: Object.assign([], { w1: { total: 1, lit: 1 } }), cards: { worlds: ['w1'], final: false }, health: 5, air: 5 };
  h.Transitions.check(arr, CTX);
  assert.deepEqual(plain(arr.cards.worlds), [], 'a list of totems is not a totems map, even with a named entry');
  const after = plain(arr);
  h.Transitions.check(arr, CTX);
  assert.deepEqual(plain(arr), after, 'a second check changes nothing');
  assert.equal(h.warnings.length, 1);
});

test('AC 51: cards.final true with two world ids -> worlds empty', () => {
  const T = loadTransitions().Transitions;
  const out = T.startSession({ totems: { w1: lit, w2: lit }, cards: { worlds: ['w1', 'w2'], final: true } }, CTX);
  assert.deepEqual(plain(out.cards), { worlds: [], final: true });
});

test('AC 51: lastSeen a number and cards a list -> each takes its default', () => {
  const T = loadTransitions().Transitions;
  const out = T.startSession({ lastSeen: 7, cards: ['w1'] }, CTX);
  assert.deepEqual(plain(out.lastSeen), {});
  assert.deepEqual(plain(out.cards), { worlds: [], final: false });
});

test('AC 51: a new sky or an import lacking both blocks installs the same defaults', () => {
  const h = loadTransitions();
  const fromNew = plain(h.Transitions.startSession(null, CTX));
  const fromImport = plain(h.Transitions.startSession({ stars: 0 }, CTX));
  assert.deepEqual(fromImport, fromNew);
  assert.deepEqual(fromNew.cards, { worlds: [], final: false });
});

test('check: wrong-typed fields take defaults, and with no ctx no world is known', () => {
  const h = loadTransitions();
  const o = { stars: 'x', piles: 3, friends: {}, totems: [], secrets: 1, breathRelic: 'yes', health: 'a', air: NaN, lastSeen: { w1: 'lit' }, cards: { worlds: 'a', final: 'b' } };
  h.Transitions.check(o);
  assert.deepEqual(plain(o), { ...DEFAULTS(h) });
  assert.equal(h.warnings.length, 1);
  const named = { totems: { comingSoon: { total: 1, lit: 1 } }, health: 5, air: 5 };
  h.Transitions.check(named);
  assert.deepEqual(plain(named.totems), {}, 'a gate-state name is not a world id');
});
