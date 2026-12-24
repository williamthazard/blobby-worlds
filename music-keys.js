// Key maths for the music system: GDD music.md, F1 (key distance) and F2 (key collection and pitch check).
// Classic script: defines globals only. Pure data and maths: no audio, no three.js, no DOM. worlddef.js calls it.

// Tunable values from music.md (hub home key, key_max_steps, key_cents_tol). Read by callers as defaults.
const MUSIC_KEY_CONFIG = Object.freeze({
  hub_home_key: '8B',
  key_max_steps: 3,
  key_cents_tol: 3,
});

// Scale degrees of the major collection (F2). Fixed theory, not a tunable.
const MAJOR_SCALE_OFFSETS = Object.freeze([0, 2, 4, 5, 7, 9, 11]);

/**
 * Index 0..23 for a key string like '8B' (number 1-12, letter A or B), or -1 if unparseable.
 * Index = 2*(number-1) + (letter is B ? 1 : 0); number = (index >> 1) + 1, letter B = index & 1.
 */
function keyIndex(key) {
  if (typeof key !== 'string') return -1;
  const m = /^(1[0-2]|[1-9])([AB])$/.exec(key);
  return m ? (Number(m[1]) - 1) * 2 + (m[2] === 'B' ? 1 : 0) : -1;
}

/**
 * F1: Camelot steps between keys a and b (0 to 7).
 * steps = min(|na - nb|, 12 - |na - nb|) + (1 if the letters differ). Returns NaN if either key is unparseable.
 */
function keySteps(a, b) {
  const ia = keyIndex(a);
  const ib = keyIndex(b);
  if (ia < 0 || ib < 0) return NaN;
  const d = Math.abs((ia >> 1) - (ib >> 1));
  return Math.min(d, 12 - d) + ((ia & 1) !== (ib & 1) ? 1 : 0);
}

/**
 * F1: every key of the 24 except home whose keySteps from home is at most maxSteps, in Camelot order (1A, 1B, 2A, ...).
 * Returns [] if home is unparseable.
 */
function validKeys(home = MUSIC_KEY_CONFIG.hub_home_key, maxSteps = MUSIC_KEY_CONFIG.key_max_steps) {
  const out = [];
  const homeIndex = keyIndex(home);
  if (homeIndex < 0) return out;
  for (let i = 0; i < 24; i++) {
    if (i === homeIndex) continue;
    const key = String((i >> 1) + 1) + ((i & 1) ? 'B' : 'A');
    if (keySteps(home, key) <= maxSteps) out.push(key);
  }
  return out;
}

/**
 * F2: tonic pitch class (0 = C) of a key: tonic(n) = ((n - 8) * 7) mod 12, with a positive mod.
 * Letter is ignored. Returns NaN if the key is unparseable.
 */
function keyTonic(key) {
  const i = keyIndex(key);
  if (i < 0) return NaN;
  const n = (i >> 1) + 1;
  return ((((n - 8) * 7) % 12) + 12) % 12;
}

/**
 * F2: the 7 pitch classes (0-11) of a key's collection; A and B keys share one.
 * Returns [] if the key is unparseable.
 */
function keyCollection(key) {
  const t = keyTonic(key);
  if (Number.isNaN(t)) return [];
  return MAJOR_SCALE_OFFSETS.map((o) => (t + o) % 12);
}

/**
 * F2: true if hz is in tune with equal temperament, within centsTol cents, and its pitch class is in the key's collection.
 * The range 30..4000 Hz is tested first, so 0 Hz, NaN and non-numbers never reach log2. Unparseable key: false.
 */
function pitchInKey(hz, key, centsTol = MUSIC_KEY_CONFIG.key_cents_tol) {
  if (typeof hz !== 'number' || !(hz >= 30 && hz <= 4000)) return false;
  const t = keyTonic(key);
  if (Number.isNaN(t)) return false;
  const m = 69 + 12 * Math.log2(hz / 440);
  const r = Math.round(m);
  const degree = (((r - t) % 12) + 12) % 12; // in the collection iff this is a scale offset
  return Math.abs(m - r) * 100 <= centsTol && MAJOR_SCALE_OFFSETS.includes(degree);
}
