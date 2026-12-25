import test from 'node:test';
import assert from 'node:assert/strict';
import { BACKUP, COPY_0, COPY_1, copyText, makeStore, storeError, visit } from './helpers/saving-harness.mjs';

// saving.js runs in its own vm realm: copy to plain data before deepEqual.
const plain = (v) => JSON.parse(JSON.stringify(v));
const HUGE = Number.MAX_SAFE_INTEGER;

test('AC 1: a new game and one trigger store one record, equal to the live object, and nothing else', () => {
  const store = makeStore();
  const live = { stars: 7, friends: [{ species: 'Moss Lynx', name: 'Fern the Moss Lynx' }], health: 3, air: 9 };
  const h = visit(store, { live });
  assert.deepEqual(store.all(), {}, 'nothing is written until a trigger');
  h.Saving.signal('totem');
  h.Saving.frame(0.05);
  assert.deepEqual([...store.data.keys()], [COPY_0]);
  assert.deepEqual(store.read(COPY_0), { v: 1, seq: 1, resume: 'hub', state: live });
});

test('AC 2: a write goes to the copy that is not the newest good one', () => {
  const cases = [
    ['newest in 0', copyText(7), copyText(6), COPY_1, 8],
    ['newest in 1', copyText(6), copyText(7), COPY_0, 8],
    ['a tie counts copy 0 as newest', copyText(5), copyText(5), COPY_1, 6],
    ['copy 1 unreadable', copyText(5), '{"v":1,', COPY_1, 6],
    ['no copy', null, null, COPY_0, 1],
  ];
  for (const [name, c0, c1, target, seq] of cases) {
    const store = makeStore(c0 ? { [COPY_0]: c0, [COPY_1]: c1 } : {});
    const other = target === COPY_0 ? COPY_1 : COPY_0;
    const kept = store.data.get(other);
    visit(store).Saving.hidden();
    assert.equal(store.read(target).seq, seq, name);
    assert.equal(store.data.get(other), kept, `${name}: the other copy is untouched`);
  }
});

test('AC 2, 38: a copy with a bad seq, v or shape is never loaded', () => {
  const bad = [
    ...[0, -1, 1.5, null, '3', HUGE].map((seq) => ({ seq })),
    ...[0, -1, 1.5, '1', null].map((v) => ({ v })),
    { resume: 4 }, { state: [] }, { state: null },
  ];
  for (const more of bad) {
    const h = visit(makeStore({ [COPY_0]: copyText(9, 8, more), [COPY_1]: copyText(1, 2) }), { begin: false });
    assert.equal(h.status.state, 'Title', JSON.stringify(more));
    assert.equal(h.status.currentLit, 2, JSON.stringify(more));
  }
  const last = visit(makeStore({ [COPY_0]: copyText(HUGE - 1) }));
  last.Saving.hidden();
  assert.equal(last.status.state, 'Not saving', 'no seq is left to count up to');
});

test('AC 7, 10, 23: the newest copy is handed over as stored, without health and air', () => {
  const state = { stars: -5, totems: { nowhere: { lit: 2 } }, playSec: 90, health: 1, air: 0.5 };
  const h = visit(makeStore({ [COPY_0]: copyText(3), [COPY_1]: copyText(4, 0, { state }) }), { begin: false });
  assert.deepEqual(plain(h.Saving.loadedState()), { stars: -5, totems: { nowhere: { lit: 2 } }, playSec: 90 });
  assert.equal(visit(makeStore(), { begin: false }).Saving.loadedState(), null, 'no copy is a new game');
});

test('AC 6: nothing is written on the title screen', () => {
  const store = makeStore({ [COPY_0]: copyText(3, 3) });
  const h = visit(store, { begin: false });
  h.Saving.signal('totem');
  h.play(120);
  h.Saving.hidden();
  h.Saving.closing();
  assert.deepEqual(store.sets, []);
  h.begin();
  h.play(59);
  assert.deepEqual(store.sets, [], 'the timer starts with the session');
});

test('AC 18, 33: the timer writes after 60 s of play, any write restarts it, and one frame makes one write', () => {
  const store = makeStore();
  const h = visit(store);
  h.play(55);
  h.Saving.signal('friend');
  h.Saving.signal('totem');
  h.play(0.05);
  assert.equal(store.sets.length, 1);
  h.play(59.5);
  h.Saving.frame(NaN);
  h.Saving.frame(-1);
  assert.equal(store.sets.length, 1);
  h.play(1);
  assert.equal(store.sets.length, 2);
});

test('AC 16: only a lit totem shows the saved tick, for 1.5 s of play', () => {
  const h = visit(makeStore());
  h.Saving.signal('totem');
  h.play(0.05);
  assert.equal(h.status.showTick, true);
  h.play(1.4);
  assert.equal(h.status.showTick, true);
  h.play(0.2);
  assert.equal(h.status.showTick, false);
  h.Saving.signal('totem');
  h.Saving.signal('friend');
  h.play(0.05);
  assert.equal(h.status.showTick, false, 'a tick would celebrate the lost friend');
  h.play(60);
  h.Saving.hidden();
  assert.equal(h.status.showTick, false);
});

test('AC 43: hiding then closing the tab writes once, and twice when something happened between', () => {
  const store = makeStore();
  const h = visit(store);
  h.Saving.hidden();
  h.Saving.closing();
  assert.equal(store.sets.length, 1);
  h.play(0.05);
  h.Saving.hidden();
  h.Saving.signal('totem');
  h.Saving.closing();
  assert.equal(store.sets.length, 3);
  h.play(0.05);
  h.Saving.closing();
  assert.equal(store.sets.length, 4, 'a browser that skips the hidden event still saves');
  h.Saving.hidden();
  assert.equal(store.sets.length, 4, 'a browser that sends it last saves once');
});

test('AC 22: the last tab to play wins, but a paused tab that was only looked at writes nothing', () => {
  const store = makeStore({ [COPY_0]: copyText(7, 3) });
  const old = visit(store, { live: { totems: { hub: { lit: 3 } } } });
  old.Saving.hidden();
  const newer = visit(store, { live: { totems: { hub: { lit: 6 } } } });
  newer.Saving.hidden();
  const after = store.all();
  old.Saving.hidden();
  const { getItem } = store;
  store.getItem = (key) => { store.getItem = getItem; throw storeError('other'); };
  old.Saving.hidden();
  old.Saving.closing();
  assert.deepEqual(store.all(), after, 'nor when one look at the store fails');
  old.play(0.05);
  old.Saving.hidden();
  assert.equal(store.read(COPY_1).seq, 10);
  assert.equal(store.read(COPY_1).state.totems.hub.lit, 3);
});

test('AC 9, 49, 56: texts that cannot be read are kept aside, but never in place of the old sky', () => {
  const long = 'x'.repeat(100000);
  const store = makeStore({ [COPY_0]: 'garbage', [COPY_1]: long });
  const h = visit(store);
  assert.deepEqual(h.notes, ['damaged']);
  assert.equal(h.Saving.loadedState(), null);
  h.Saving.hidden();
  const kept = store.data.get(BACKUP);
  assert.deepEqual(JSON.parse(kept), { kind: 'damaged', copies: ['garbage', long.slice(0, 65536) + '…[cut]'] });
  assert.equal(store.read(COPY_0).seq, 1);
  h.play(200);
  assert.equal(store.data.get(BACKUP), kept);

  const old = JSON.stringify({ kind: 'import', record: JSON.parse(copyText(2, 5)) });
  const both = makeStore({ [COPY_0]: 'garbage', [BACKUP]: old });
  const h2 = visit(both, { begin: false });
  assert.equal(h2.status.canRestore, true);
  h2.begin();
  h2.Saving.hidden();
  assert.equal(both.data.get(BACKUP), old);
});

test('AC 15, 39: a save from a newer game is never written over, at boot or in play', () => {
  const newer = copyText(9, 6, { v: 2 });
  for (const copies of [{ [COPY_0]: newer, [COPY_1]: copyText(3) }, { [COPY_0]: copyText(3), [COPY_1]: newer }]) {
    const store = makeStore(copies);
    const h = visit(store);
    h.Saving.signal('totem');
    h.play(130);
    h.Saving.hidden();
    h.Saving.closing();
    assert.equal(h.Saving.startNew({}) || h.Saving.restoreOld(), false);
    assert.equal(h.status.state, 'Locked');
    assert.deepEqual(h.notes, ['newer']);
    assert.equal(h.Saving.loadedState(), null);
    assert.deepEqual(store.all(), copies);
  }
  const store = makeStore({ [COPY_0]: copyText(3) });
  const h = visit(store);
  store.data.set(COPY_1, newer);
  h.Saving.hidden();
  assert.equal(h.status.state, 'Locked');
  assert.equal(store.data.get(COPY_1), newer);
  assert.deepEqual(h.notes, [], 'not to a hidden tab');
  h.play(0.05);
  assert.deepEqual(h.notes, ['newer']);
});

test('AC 11, 48: a store that fails is named, told once in play, and tried again at the next trigger', () => {
  for (const kind of ['blocked', 'full', 'other']) {
    const store = makeStore({ [COPY_0]: copyText(4, 3) });
    store.throwOnWrite = kind;
    const h = visit(store, { begin: false });
    assert.equal(h.status.notSavingReason, kind);
    assert.deepEqual(h.notes, [], 'not on the title screen');
    assert.equal(h.status.currentLit, 3, 'a save that can be read still loads');
    h.begin();
    h.Saving.hidden();
    h.Saving.hidden();
    assert.deepEqual(h.notes, ['notSaving']);
    assert.equal(store.sets.length, 2, 'one try for each trigger');
    assert.equal(store.data.get(COPY_0), copyText(4, 3));
    store.throwOnWrite = null;
    h.Saving.signal('totem');
    h.play(0.05);
    assert.equal(h.status.state, 'Ready');
    assert.equal(h.status.notSavingReason, 'none');
    assert.equal(h.status.showTick, false);
    assert.equal(store.read(COPY_1).seq, 5);
  }
  assert.equal(visit(null, { blocked: true }).status.notSavingReason, 'blocked');
});

test('Rule 9: a save that first fails as the tab is hidden is told when play goes on', () => {
  const store = makeStore();
  const h = visit(store);
  store.throwOnWrite = 'full';
  h.Saving.hidden();
  assert.deepEqual(h.notes, []);
  h.play(0.1);
  assert.deepEqual(h.notes, ['notSaving']);
});

test('AC 54: a store that drops writes is noticed, and stays Not saving until it keeps one', () => {
  const store = makeStore();
  const h = visit(store);
  store.dropWrites = true;
  h.Saving.hidden();
  h.Saving.hidden();
  assert.equal(h.status.state, 'Not saving');
  store.dropWrites = false;
  h.Saving.hidden();
  assert.equal(h.status.state, 'Ready');
});

test('AC 53, 60: a save that was never read, or could not be used, is never replaced', () => {
  const copies = { [COPY_0]: copyText(4, 3), [COPY_1]: copyText(3, 2) };
  const unread = makeStore(copies);
  unread.throwOnRead = 'other';
  const a = visit(unread);
  unread.throwOnRead = null;
  const unused = makeStore(copies);
  const b = visit(unused, { begin: false });
  b.Saving.adoptFailed(new Error('no such animal'));
  b.begin();
  assert.equal(b.status.notSavingReason, 'adoption');
  for (const [h, store] of [[a, unread], [b, unused]]) {
    h.Saving.signal('totem');
    h.play(61);
    h.Saving.hidden();
    h.Saving.closing();
    assert.equal(h.status.state, 'Not saving');
    assert.deepEqual(h.notes, ['notSaving']);
    assert.deepEqual(store.sets, []);
    assert.deepEqual(store.all(), copies);
  }
});

test('AC 50: keys that could change a prototype are dropped at every depth', () => {
  const state = '{"friends":[{"__proto__":{"x":1},"name":"Fern"}],"constructor":{"x":1},"prototype":1,"stars":2}';
  const h = visit(makeStore({ [COPY_0]: `{"v":1,"seq":1,"resume":"hub","state":${state}}` }), { begin: false });
  const got = h.Saving.loadedState();
  assert.equal(JSON.stringify(got), '{"friends":[{"name":"Fern"}],"stars":2}');
  assert.equal(got.friends[0].x, undefined);
});

test('AC 21: progress goes on when the store is wiped during play', () => {
  const store = makeStore({ [COPY_0]: copyText(8, 3) });
  const h = visit(store);
  store.data.clear();
  h.Saving.hidden();
  assert.equal(h.status.state, 'Ready');
  assert.equal(store.read(COPY_0).seq, 1);
  for (const leave of ['hidden', 'closing']) {
    store.data.clear();
    h.Saving[leave]();
    assert.equal(store.read(COPY_0).seq, 1, `${leave}: written again though nothing was played`);
  }
});

test('AC 59, 31: a new sky keeps the old one, which can be put back', () => {
  const store = makeStore({ [COPY_0]: copyText(7, 3) });
  const h = visit(store, { begin: false });
  assert.equal(h.status.canStartNew, true);
  assert.equal(h.Saving.startNew({ stars: 0, totems: {} }), true);
  assert.deepEqual(store.sets, [BACKUP, COPY_1], 'the old sky is safe before the new one is written');
  assert.deepEqual(store.read(BACKUP), { kind: 'import', record: JSON.parse(copyText(7, 3)) });
  assert.equal(store.read(COPY_1).seq, 8);
  assert.deepEqual(plain(h.Saving.loadedState()), { stars: 0, totems: {} });

  const again = visit(store, { begin: false });
  assert.deepEqual([again.status.canRestore, again.status.canStartNew], [true, false]);
  assert.deepEqual([again.status.currentLit, again.status.backupLit], [0, 3]);
  assert.equal(again.Saving.restoreOld(), true);
  assert.equal(store.data.has(BACKUP), false);
  const back = visit(store, { begin: false });
  assert.deepEqual([back.status.currentLit, back.status.canStartNew], [3, true]);
});

test('Rules 5, 11: a title left open while another tab played changes nothing, and asks again', () => {
  const sky = (lit) => ({ totems: { hub: { lit } } });
  const old = (lit) => JSON.stringify({ kind: 'import', record: JSON.parse(copyText(2, lit)) });
  const choose = (store, action, lit) => assert.equal(visit(store, { begin: false }).Saving[action](sky(lit)), true);
  const play = (store, lit) => visit(store, { live: sky(lit) }).Saving.hidden();
  const cases = [
    // stored before, the stale title's choice, what the other tab did, then lit now and lit in the backup slot
    ['the other tab started a new sky', { [COPY_0]: copyText(7, 6) }, 'startNew',
      (s) => { choose(s, 'startNew', 0); play(s, 1); }, 1, 6],
    ['the other tab put the old sky back', { [COPY_0]: copyText(7, 0), [BACKUP]: old(6) }, 'restoreOld',
      (s) => { choose(s, 'restoreOld'); play(s, 7); }, 7, null],
    ['the slot holds another sky by now', { [COPY_0]: copyText(7, 0), [BACKUP]: old(6) }, 'restoreOld',
      (s) => { choose(s, 'restoreOld'); play(s, 8); choose(s, 'startNew', 0); }, 0, 8],
    ['the other tab played on', { [COPY_0]: copyText(7, 0), [BACKUP]: old(1) }, 'restoreOld',
      (s) => play(s, 5), 5, 1],
  ];
  for (const [name, before, action, other, lit, backupLit] of cases) {
    const store = makeStore(before);
    const stale = visit(store, { begin: false });
    other(store);
    const after = store.all();
    assert.equal(stale.Saving[action](sky(0)), false, name);
    assert.deepEqual(store.all(), after, name);
    assert.deepEqual([stale.status.state, stale.status.currentLit, stale.status.backupLit], ['Title', lit, backupLit], name);
    if (stale.status.canRestore) assert.equal(stale.Saving.restoreOld(), true, `${name}: the second question is right`);
  }
});

test('Rule 11, AC 42: one store call that goes wrong never costs the old sky', () => {
  const start = () => {
    const store = makeStore({ [COPY_0]: copyText(7, 6) });
    return { store, h: visit(store, { begin: false }) };
  };
  const dropped = start();
  const { setItem } = dropped.store;
  dropped.store.setItem = (key, text) => { if (key !== BACKUP) setItem(key, text); };
  assert.equal(dropped.h.Saving.startNew({}), false, 'no new sky while the old one is not safe');
  assert.deepEqual(dropped.store.all(), { [COPY_0]: copyText(7, 6) });

  const late = start();
  let failed = false;
  late.store.getItem = (key) => {
    if (!failed && key === COPY_1 && late.store.data.has(COPY_1)) { failed = true; throw storeError('other'); }
    return late.store.data.has(key) ? late.store.data.get(key) : null;
  };
  assert.equal(late.h.Saving.startNew({}), false);
  assert.equal(failed, true);
  const next = visit(late.store, { begin: false });
  assert.deepEqual([next.status.canRestore, next.status.backupLit], [true, 6], 'the new sky was stored after all');
  assert.equal(next.Saving.restoreOld(), true);
  assert.equal(next.Saving.loadedState().totems.hub.lit, 6);
});

test('AC 42, 59: a new sky or an old one that cannot be written changes nothing', () => {
  const old = JSON.stringify({ kind: 'import', record: JSON.parse(copyText(2, 5)) });
  const cases = [
    ['startNew', { [COPY_0]: copyText(7, 3) }, () => 'full'],
    ['startNew', { [COPY_0]: copyText(7, 3) }, (key) => (key === COPY_1 ? 'full' : null)],
    ['restoreOld', { [COPY_0]: copyText(7, 3), [BACKUP]: old }, () => 'full'],
  ];
  for (const [action, before, throwOnWrite] of cases) {
    const store = makeStore(before);
    const h = visit(store, { begin: false });
    store.throwOnWrite = throwOnWrite;
    assert.equal(h.Saving[action]({}), false);
    assert.deepEqual(store.all(), before);
    assert.equal(h.status.state, 'Not saving');
    assert.equal(h.status.currentLit, 3, 'Continue still starts from the saved sky');
  }
});
