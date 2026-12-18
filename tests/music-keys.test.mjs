import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Loads music-keys.js the way audio.test.mjs loads audio.js (classic script in a fresh realm).
function loadMusicKeys() {
  const code = fs.readFileSync(new URL('../music-keys.js', import.meta.url), 'utf8');
  const sandbox = {};
  vm.runInNewContext(code + '\nthis.__K = { keySteps, validKeys, keyCollection, keyTonic, pitchInKey, MUSIC_KEY_CONFIG };', sandbox);
  return sandbox.__K;
}

const K = loadMusicKeys();
const HOME = '8B';
// Copies a vm-realm array into this realm so deepEqual works.
const plain = (arr) => [...arr];
const sorted = (arr) => [...arr].sort();
const cents = (c, hz) => hz * Math.pow(2, c / 1200);

test('F1 steps: 8B to 8B is 0 and 8B to 8A is 1', () => {
  assert.equal(K.keySteps('8B', '8B'), 0);
  assert.equal(K.keySteps('8B', '8A'), 1);
});

test('F1 steps: 8B to 6B is 2 and 8B to 7A is 2', () => {
  assert.equal(K.keySteps('8B', '6B'), 2);
  assert.equal(K.keySteps('8B', '7A'), 2);
});

test('F1 steps: 12B against 1B is 1 (wraps the circle)', () => {
  assert.equal(K.keySteps('12B', '1B'), 1);
});

test('F1 steps: 8B to 2A is 7', () => {
  assert.equal(K.keySteps('8B', '2A'), 7);
});

test('F1 valid keys: 3 besides home at maxSteps 1', () => {
  assert.equal(K.validKeys(HOME, 1).length, 3);
});

test('F1 valid keys: 7 besides home at maxSteps 2, exactly the story set', () => {
  const keys = plain(K.validKeys(HOME, 2));
  assert.equal(keys.length, 7);
  assert.deepEqual(sorted(keys), sorted(['7B', '9B', '8A', '6B', '10B', '7A', '9A']));
});

test('F1 valid keys: 11 besides home at maxSteps 3, exactly the story set', () => {
  const keys = plain(K.validKeys(HOME, 3));
  assert.equal(keys.length, 11);
  assert.deepEqual(sorted(keys), sorted(['7B', '9B', '8A', '6B', '10B', '7A', '9A', '5B', '11B', '6A', '10A']));
});

test('F1 valid keys: home is never in its own list', () => {
  assert.equal(plain(K.validKeys(HOME, 3)).includes(HOME), false);
  assert.equal(plain(K.validKeys(HOME, 1)).includes(HOME), false);
});

test('F1 valid keys: the configured defaults give the same 11 keys', () => {
  assert.equal(K.validKeys().length, 11);
  assert.equal(K.MUSIC_KEY_CONFIG.key_max_steps, 3);
});

test('F2 tonic: 9B is 7, 7B is 5, 10B is 2, 6B is 10, 8B is 0', () => {
  assert.equal(K.keyTonic('9B'), 7);
  assert.equal(K.keyTonic('7B'), 5);
  assert.equal(K.keyTonic('10B'), 2);
  assert.equal(K.keyTonic('6B'), 10);
  assert.equal(K.keyTonic('8B'), 0);
});

test('F2 collection: 7A has the same collection as 7B', () => {
  assert.deepEqual(sorted(plain(K.keyCollection('7A'))), sorted(plain(K.keyCollection('7B'))));
  assert.equal(K.keyCollection('7B').length, 7);
});

test('F2 collection: 9B is G major (7 9 11 0 2 4 6)', () => {
  assert.deepEqual(plain(K.keyCollection('9B')).sort((a, b) => a - b), [0, 2, 4, 6, 7, 9, 11]);
});

test('F2 pitch: 392.00 Hz passes in 9B and 349.23 Hz fails (F4 is not in G major)', () => {
  assert.equal(K.pitchInKey(392.00, '9B', 3), true);
  assert.equal(K.pitchInKey(349.23, '9B', 3), false);
});

test('F2 pitch: 2.9 cents sharp of 392.00 passes and 3.1 cents sharp fails at tolerance 3', () => {
  assert.equal(K.pitchInKey(cents(2.9, 392.00), '9B', 3), true);
  assert.equal(K.pitchInKey(cents(3.1, 392.00), '9B', 3), false);
});

test('F2 range: 27.5 Hz (A0) fails on range alone; its octave up passes', () => {
  assert.equal(K.pitchInKey(27.5, '9B', 3), false);
  assert.equal(K.pitchInKey(27.5 * 2, '9B', 3), true);
});

test('F2 range: 4186.01 Hz (C8) fails on range alone; its octave down passes', () => {
  assert.equal(K.pitchInKey(4186.01, '9B', 3), false);
  assert.equal(K.pitchInKey(4186.01 / 2, '9B', 3), true);
});

test('F2 range: 0 Hz, NaN, a string, null and undefined return false without throwing', () => {
  assert.equal(K.pitchInKey(0, '9B', 3), false);
  assert.equal(K.pitchInKey(NaN, '9B', 3), false);
  assert.equal(K.pitchInKey('392', '9B', 3), false);
  assert.equal(K.pitchInKey(null, '9B', 3), false);
  assert.equal(K.pitchInKey(undefined, '9B', 3), false);
});

test('F2 range boundaries: exactly 30 Hz and exactly 4000 Hz are inside the range', () => {
  // Both sit nearest B (30 Hz is 49 cents flat of B0, 4000 Hz 21 cents sharp of B7); B is in G major,
  // so with a 50-cent tolerance only the range could fail them.
  assert.equal(K.pitchInKey(30, '9B', 50), true);
  assert.equal(K.pitchInKey(4000, '9B', 50), true);
  assert.equal(K.pitchInKey(29.99, '9B', 50), false);
  assert.equal(K.pitchInKey(4000.01, '9B', 50), false);
});

test('F2 pitch: 2.9 cents flat of 392.00 passes and 3.1 cents flat fails at tolerance 3', () => {
  assert.equal(K.pitchInKey(cents(-2.9, 392.00), '9B', 3), true);
  assert.equal(K.pitchInKey(cents(-3.1, 392.00), '9B', 3), false);
});

test('F2 pitch: without a tolerance argument the configured 3 cents applies', () => {
  assert.equal(K.pitchInKey(cents(2.9, 392.00), '9B'), true);
  assert.equal(K.pitchInKey(cents(3.1, 392.00), '9B'), false);
});

test('F2 range is tested first: 0 Hz and 5000 Hz never reach Math.log2', () => {
  let calls = 0;
  const spyMath = Object.create(Math);
  spyMath.log2 = (x) => { calls += 1; return Math.log2(x); };
  const sandbox = { Math: spyMath };
  vm.runInNewContext(fs.readFileSync(new URL('../music-keys.js', import.meta.url), 'utf8') + '\nthis.__p = pitchInKey;', sandbox);
  assert.equal(sandbox.__p(0, '9B', 3), false);
  assert.equal(sandbox.__p(5000, '9B', 3), false);
  assert.equal(calls, 0);
  sandbox.__p(392, '9B', 3);
  assert.equal(calls, 1, 'the spy is wired: an in-range pitch does reach log2');
});

test('F1 valid keys: a home other than 8B gives its own neighbours', () => {
  assert.deepEqual(sorted(plain(K.validKeys('9B', 2))), sorted(['7B', '8A', '8B', '9A', '10A', '10B', '11B']));
});

test('F1 valid keys: with no arguments they are the 8B list at 3 steps', () => {
  assert.deepEqual(plain(K.validKeys()), plain(K.validKeys('8B', 3)));
});

test('F1 valid keys: listed in Camelot order (number, then A before B)', () => {
  assert.deepEqual(plain(K.validKeys('8B', 2)), ['6B', '7A', '7B', '8A', '9A', '9B', '10B']);
});

test('unreadable keys: keySteps is NaN, collection and valid keys are empty, a pitch fails', () => {
  assert.ok(Number.isNaN(K.keySteps('x', '8B')));
  assert.ok(Number.isNaN(K.keySteps('8B', '13B')));
  assert.equal(K.keyCollection('13B').length, 0);
  assert.equal(K.validKeys('0B', 3).length, 0);
  assert.equal(K.pitchInKey(392.00, '8b', 3), false);
});

test('constants: one frozen object holds hub_home_key 8B, key_max_steps 3, key_cents_tol 3', () => {
  assert.equal(Object.isFrozen(K.MUSIC_KEY_CONFIG), true);
  assert.equal(K.MUSIC_KEY_CONFIG.hub_home_key, '8B');
  assert.equal(K.MUSIC_KEY_CONFIG.key_max_steps, 3);
  assert.equal(K.MUSIC_KEY_CONFIG.key_cents_tol, 3);
});
