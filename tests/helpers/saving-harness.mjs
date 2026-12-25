import fs from 'node:fs';
import vm from 'node:vm';

export const COPY_0 = 'blobby-worlds:save-0';
export const COPY_1 = 'blobby-worlds:save-1';
export const BACKUP = 'blobby-worlds:save-backup';

/** An error as the browser's store throws it: kind is 'blocked', 'full' or 'other'. */
export function storeError(kind) {
  const names = { blocked: 'SecurityError', full: 'QuotaExceededError', other: 'Error' };
  return Object.assign(new Error(kind), { name: names[kind] });
}

/** A browser store that can be told to fail. `sets` lists the keys written, without the boot probe's. */
export function makeStore(initial = {}) {
  const data = new Map(Object.entries(initial));
  const store = {
    data,
    sets: [],
    throwOnRead: null, // an error kind
    throwOnWrite: null, // an error kind, or a function of the key returning one
    dropWrites: false,
    getItem(key) {
      if (store.throwOnRead) throw storeError(store.throwOnRead);
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, text) {
      if (!key.endsWith(':save-probe')) store.sets.push(key);
      const kind = typeof store.throwOnWrite === 'function' ? store.throwOnWrite(key) : store.throwOnWrite;
      if (kind) throw storeError(kind);
      if (!store.dropWrites) data.set(key, String(text));
    },
    removeItem(key) { data.delete(key); },
    read: (key) => JSON.parse(data.get(key)),
    all: () => Object.fromEntries(data),
  };
  return store;
}

/** A stored copy with `lit` totems. */
export function copyText(seq, lit = 0, more = {}) {
  return JSON.stringify({ v: 1, seq, resume: 'hub', state: { stars: 0, totems: { hub: { lit } } }, ...more });
}

/**
 * Loads saving.js into a fresh vm realm, as one visit to the page with this store.
 * `live` is the object the game would save. `play(s)` runs frames of 1/20 s.
 */
export function visit(store, { live = { stars: 1, friends: [], totems: { hub: { lit: 0 } } }, begin = true, blocked = false } = {}) {
  const code = fs.readFileSync(new URL('../../saving.js', import.meta.url), 'utf8');
  const window = blocked
    ? Object.defineProperty({}, 'localStorage', { get() { throw storeError('blocked'); } })
    : { localStorage: store };
  const sandbox = { window, console: { warn: () => {} } };
  vm.runInNewContext(code + '\nthis.__Saving = Saving;', sandbox);
  const Saving = sandbox.__Saving;
  const notes = [];
  Saving.boot((id) => notes.push(id));
  const h = {
    Saving, notes, live, status: Saving.status,
    begin: () => Saving.start(() => live),
    play: (seconds) => { for (let i = 0; i < Math.round(seconds * 20); i++) Saving.frame(0.05); },
  };
  if (begin) h.begin();
  return h;
}
