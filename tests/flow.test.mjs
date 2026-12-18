import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Loads flow.js the way game-integration.test.mjs loads the other classic scripts: a fresh realm,
// the source as a classic script, and the global Flow read back out. A document spy is passed in
// so the "cover is not looked up" test can see any DOM access; flow.js must not make one.
function loadFlow(document) {
  const code = fs.readFileSync(new URL('../flow.js', import.meta.url), 'utf8');
  const sandbox = { document };
  vm.runInNewContext(code + '\nthis.__Flow = Flow;', sandbox);
  return sandbox.__Flow;
}

// This module is strict (ES module), so a bare assignment to a getter-only property throws here.
function assignThrows(obj, key, value) {
  assert.throws(() => { obj[key] = value; }, TypeError);
}

// A fake loading cover: classList.contains reads the `booting` flag held by the test.
function fakeCover(initial) {
  const cover = {
    booting: initial,
    classList: { contains: (name) => name === 'booting' && cover.booting },
  };
  return cover;
}

test('phase: assignment throws and keeps Booting; setPhase reads Title, then Playing, then Booting again', () => {
  const Flow = loadFlow();
  const status = Flow.status;
  assert.equal(status.phase, 'Booting');
  assignThrows(status, 'phase', 'Playing');
  assert.equal(status.phase, 'Booting');
  Flow.setPhase('Title');
  assert.equal(status.phase, 'Title');
  Flow.setPhase('Playing');
  assert.equal(status.phase, 'Playing');
  assignThrows(status, 'phase', 'Title');
  assert.equal(status.phase, 'Playing');
  Flow.setPhase('Booting');
  assert.equal(status.phase, 'Booting');
});

test('starting: assignment throws and keeps false; setStarting reads true, then false again', () => {
  const Flow = loadFlow();
  const status = Flow.status;
  assert.equal(status.starting, false);
  assignThrows(status, 'starting', true);
  assert.equal(status.starting, false);
  Flow.setStarting(true);
  assert.equal(status.starting, true);
  Flow.setStarting(false);
  assert.equal(status.starting, false);
});

test('dead: assignment throws and keeps false; setDead reads true, then false again (unbound)', () => {
  const Flow = loadFlow();
  const status = Flow.status;
  assert.equal(status.dead, false);
  assignThrows(status, 'dead', true);
  assert.equal(status.dead, false);
  Flow.setDead(true);
  assert.equal(status.dead, true);
  Flow.setDead(false);
  assert.equal(status.dead, false);
});

test('paused: assignment throws and keeps false; setPaused reads true, then false again', () => {
  const Flow = loadFlow();
  const status = Flow.status;
  assert.equal(status.paused, false);
  assignThrows(status, 'paused', true);
  assert.equal(status.paused, false);
  Flow.setPaused(true);
  assert.equal(status.paused, true);
  Flow.setPaused(false);
  assert.equal(status.paused, false);
});

test('endingCard: assignment throws and keeps false; setEndingCard reads true, then false again', () => {
  const Flow = loadFlow();
  const status = Flow.status;
  assert.equal(status.endingCard, false);
  assignThrows(status, 'endingCard', true);
  assert.equal(status.endingCard, false);
  Flow.setEndingCard(true);
  assert.equal(status.endingCard, true);
  Flow.setEndingCard(false);
  assert.equal(status.endingCard, false);
});

test('contextLost: assignment throws and keeps false; setContextLost reads true, then false again', () => {
  const Flow = loadFlow();
  const status = Flow.status;
  assert.equal(status.contextLost, false);
  assignThrows(status, 'contextLost', true);
  assert.equal(status.contextLost, false);
  Flow.setContextLost(true);
  assert.equal(status.contextLost, true);
  Flow.setContextLost(false);
  assert.equal(status.contextLost, false);
});

test('loading: assignment throws and keeps its value (false with no cover bound)', () => {
  const Flow = loadFlow();
  const status = Flow.status;
  assert.equal(status.loading, false);
  assignThrows(status, 'loading', true);
  assert.equal(status.loading, false);
});

test('loading: true exactly while the bound cover has the booting class, flipping with it', () => {
  const Flow = loadFlow();
  const cover = fakeCover(true);
  Flow.bindLoadingCover(cover);
  assert.equal(Flow.status.loading, true);
  cover.booting = false;
  assert.equal(Flow.status.loading, false);
  cover.booting = true;
  assert.equal(Flow.status.loading, true);
});

test('loading: an unbound cover is never looked up (flow.js makes no DOM access)', () => {
  let lookups = 0;
  const Flow = loadFlow({ getElementById: () => { lookups++; return null; } });
  const status = Flow.status;
  for (const name of ['phase', 'starting', 'dead', 'paused', 'endingCard', 'contextLost', 'loading']) void status[name];
  Flow.setPhase('Title');
  Flow.setPaused(true);
  assert.equal(lookups, 0);
});

test('setPhase rejects an unknown name with RangeError and leaves phase unchanged', () => {
  const Flow = loadFlow();
  // Matched by name: the error is built in flow.js's realm, so instanceof RangeError would fail here.
  assert.throws(() => Flow.setPhase('Loading'), { name: 'RangeError' });
  assert.throws(() => Flow.setPhase('playing'), { name: 'RangeError' });
  assert.throws(() => Flow.setPhase(undefined), { name: 'RangeError' });
  assert.equal(Flow.status.phase, 'Booting');
});

test('a new property cannot be added to status', () => {
  const Flow = loadFlow();
  const status = Flow.status;
  assert.throws(() => { status.extra = 1; }, TypeError);
  assert.equal('extra' in status, false);
});

test('dead reads through to the bound physics object; setDead writes it', () => {
  const Flow = loadFlow();
  const P = { dead: false };
  Flow.bindDead(P);
  P.dead = true;
  assert.equal(Flow.status.dead, true);
  Flow.setDead(false);
  assert.equal(P.dead, false);
  assert.equal(Flow.status.dead, false);
  Flow.setDead(true);
  assert.equal(P.dead, true);
});

test('booleans are stored as booleans: every flag setter coerces with !!', () => {
  const Flow = loadFlow();
  const setters = { starting: 'setStarting', dead: 'setDead', paused: 'setPaused', endingCard: 'setEndingCard', contextLost: 'setContextLost' };
  for (const [name, setter] of Object.entries(setters)) {
    Flow[setter](1);
    assert.equal(Flow.status[name], true, `${setter}(1)`);
    Flow[setter]('');
    assert.equal(Flow.status[name], false, `${setter}('')`);
  }
  const P = { dead: false };
  Flow.bindDead(P);
  Flow.setDead('yes');
  assert.equal(P.dead, true, 'setDead writes a boolean into the bound physics object');
  P.dead = 1;
  assert.equal(Flow.status.dead, true, 'dead reads a boolean even if the physics flag is not one');
});

test('each setter changes only its own property, whatever the others hold', () => {
  const names = ['phase', 'starting', 'dead', 'paused', 'endingCard', 'contextLost', 'loading'];
  const calls = [
    ['phase', (Flow, on) => Flow.setPhase(on ? 'Playing' : 'Title')],
    ['starting', (Flow, on) => Flow.setStarting(on)],
    ['dead', (Flow, on) => Flow.setDead(on)],
    ['paused', (Flow, on) => Flow.setPaused(on)],
    ['endingCard', (Flow, on) => Flow.setEndingCard(on)],
    ['contextLost', (Flow, on) => Flow.setContextLost(on)],
  ];
  // Run once with every other flag off and once with every other flag on (cover up), so a setter
  // that also resets or sets a neighbour shows in one of the two.
  for (const others of [false, true]) {
    for (const [own, call] of calls) {
      const Flow = loadFlow();
      Flow.bindLoadingCover(fakeCover(others));
      for (const [, c] of calls) c(Flow, others); // every flag, its own included, starts at `others`
      const snapshot = () => Object.fromEntries(names.map((n) => [n, Flow.status[n]]));
      const before = snapshot();
      call(Flow, !others);
      const after = snapshot();
      for (const n of names) if (n !== own) assert.equal(after[n], before[n], `${own}'s setter must not change ${n} (others ${others})`);
      assert.notEqual(after[own], before[own], `${own}'s setter changes ${own}`);
    }
  }
});

test('Flow itself is frozen: status and the setters cannot be swapped', () => {
  const Flow = loadFlow();
  const status = Flow.status;
  assert.throws(() => { Flow.status = { phase: 'Playing' }; }, TypeError);
  assert.throws(() => { Flow.setPaused = () => {}; }, TypeError);
  assert.equal(Flow.status, status);
  assert.equal(Flow.status.phase, 'Booting');
});

test('setPhase leaves the starting latch alone (Rule 4 clears it, not the phase change)', () => {
  const Flow = loadFlow();
  Flow.setStarting(true);
  for (const name of ['Title', 'Playing', 'Booting']) {
    Flow.setPhase(name);
    assert.equal(Flow.status.starting, true, `after setPhase('${name}')`);
  }
});

test('loading: unbinding the cover makes loading read false', () => {
  const Flow = loadFlow();
  Flow.bindLoadingCover(fakeCover(true));
  assert.equal(Flow.status.loading, true);
  Flow.bindLoadingCover(null);
  assert.equal(Flow.status.loading, false);
  Flow.bindLoadingCover(undefined);
  assert.equal(Flow.status.loading, false);
});

test('loading: assignment throws and keeps true while the cover is up', () => {
  const Flow = loadFlow();
  Flow.bindLoadingCover(fakeCover(true));
  assert.equal(Flow.status.loading, true);
  assignThrows(Flow.status, 'loading', false);
  assert.equal(Flow.status.loading, true);
});

test('Flow exposes exactly the status object, the two binds and the six setters', () => {
  const Flow = loadFlow();
  assert.deepEqual(Object.keys(Flow).sort(), [
    'bindDead', 'bindLoadingCover', 'setContextLost', 'setDead', 'setEndingCard',
    'setPaused', 'setPhase', 'setStarting', 'status',
  ]);
});

test('status has no setters: every property is a getter only', () => {
  const Flow = loadFlow();
  const names = Object.getOwnPropertyNames(Flow.status).sort();
  assert.deepEqual(names, ['contextLost', 'dead', 'endingCard', 'loading', 'paused', 'phase', 'starting']);
  for (const name of names) {
    const desc = Object.getOwnPropertyDescriptor(Flow.status, name);
    assert.equal(desc.set, undefined, `${name} must have no setter`);
    assert.equal(typeof desc.get, 'function', `${name} must be a getter`);
  }
});
