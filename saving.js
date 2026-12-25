// ============================================================
// saving.js - Saving: the child's progress, kept in this browser (GDD saving.md).
// Classic script: defines the global Saving. It stores the carried-state object as it is and hands it
// back at the next visit. It draws nothing, touches no three.js, and never throws into the game.
// Not built yet: save codes, and coming back inside a world (every save says `resume: "hub"`).
// ============================================================

const Saving = (() => {
  'use strict';

  const VERSION = 1; // the record's `v`
  const MAX_SEQ = Number.MAX_SAFE_INTEGER - 1; // 2^53 - 2: one more write must still be countable
  // One host serves many pages from one store, so every key starts with the game's name.
  const COPY_KEYS = ['blobby-worlds:save-0', 'blobby-worlds:save-1'];
  const BACKUP_KEY = 'blobby-worlds:save-backup';
  const PROBE_KEY = 'blobby-worlds:save-probe';
  const AUTOSAVE_S = 60; // autosave_s
  const TICK_S = 1.5; // saved_tick_s
  const DAMAGED_MAX = 65536; // characters kept of a text that cannot be read
  const UNSAFE_KEYS = ['__proto__', 'constructor', 'prototype'];

  let state = 'Booting'; // Booting, Title, Ready, Not saving, Locked (Rule 15)
  let reason = 'none'; // why it is Not saving: blocked, full, other, locked, adoption
  let noWrites = false; // a save that was never read, or never adopted, must not be replaced
  let inSession = false;
  let loaded = null; // the record this visit starts from
  let backup = null; // the old sky that can be put back
  let onNote = null;
  let readState = null; // returns the live carried-state object
  let pending = []; // triggers waiting for the end of the frame
  let clock = 0; // seconds of unpaused play
  let sinceWrite = 0;
  let tickUntil = 0;
  let hiddenSaved = false; // the write as the tab was hidden or closed already holds everything there is
  const noted = [];

  const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const isWhole = (v) => typeof v === 'number' && Number.isInteger(v);

  function note(id) {
    if (noted.indexOf(id) >= 0) return;
    noted.push(id);
    if (onNote) onNote(id);
  }

  function lock() {
    state = 'Locked';
    reason = 'locked';
    if (!inSession) note('newer');
  }

  function notSaving(why, err) {
    state = 'Not saving';
    reason = why;
    console.warn(`Saving: not saving (${why})`, err);
  }

  // Rule 9: a blocked store throws SecurityError, a full one QuotaExceededError (code 22 in old browsers).
  function storeFailed(err) {
    const name = err && err.name;
    if (name === 'SecurityError') notSaving('blocked', err);
    else if (name === 'QuotaExceededError' || (err && err.code === 22)) notSaving('full', err);
    else notSaving('other', err);
  }

  // ---------- Reading ----------

  /** One stored text as `{ record }`, `{ newer: true }`, or `{}` when it cannot be used (Rule 5). */
  function decode(text) {
    let r;
    try {
      r = JSON.parse(text, (key, value) => (UNSAFE_KEYS.indexOf(key) >= 0 ? undefined : value));
    } catch (err) {
      return {};
    }
    if (!isObj(r)) return {};
    if (isWhole(r.v) && r.v > VERSION) return { newer: true };
    const ok = r.v === VERSION && isWhole(r.seq) && r.seq >= 1 && r.seq <= MAX_SEQ &&
      typeof r.resume === 'string' && isObj(r.state);
    return ok ? { record: r } : {};
  }

  /** Both copies: their texts, whether one is from a newer game, and the newest good one. Throws if the store does. */
  function readCopies(store) {
    const texts = COPY_KEYS.map((key) => store.getItem(key));
    const read = texts.map((text) => (text === null ? {} : decode(text)));
    let newest = -1;
    read.forEach((c, i) => {
      if (c.record && (newest < 0 || c.record.seq > read[newest].record.seq)) newest = i;
    });
    return { texts, newer: read.some((c) => c.newer), newest, record: newest < 0 ? null : read[newest].record };
  }

  /** The old sky in the backup slot, or null. Throws if the store does, so a failed read never counts as empty. */
  function readBackup(store) {
    const text = store.getItem(BACKUP_KEY);
    try {
      const entry = text === null ? null : JSON.parse(text);
      return isObj(entry) && entry.kind === 'import' ? decode(JSON.stringify(entry.record)).record || null : null;
    } catch (err) {
      return null;
    }
  }

  /** How many totems a saved sky has lit. Counts only entries that make sense, and never throws. */
  function countLit(record) {
    const totems = record && isObj(record.state.totems) ? record.state.totems : {};
    return Object.keys(totems).reduce((sum, id) => {
      const t = totems[id];
      return sum + (isObj(t) && isWhole(t.lit) && t.lit >= 0 ? t.lit : 0);
    }, 0);
  }

  /**
   * Loads the newest good save, then checks that this browser can keep one. Call once, before Begin.
   * @param {function(string)} [tell] told once each: 'damaged', 'newer' (on the title), 'notSaving' (in play)
   */
  function boot(tell) {
    onNote = tell || null;
    let store;
    let copies;
    try {
      store = window.localStorage; // blocked stores throw here
      copies = readCopies(store);
    } catch (err) {
      noWrites = true;
      storeFailed(err);
      return;
    }
    if (copies.newer) { lock(); return; }
    loaded = copies.record;
    if (!loaded && copies.texts.some((text) => text !== null)) note('damaged');
    try {
      backup = readBackup(store);
      store.setItem(PROBE_KEY, 'ok');
      if (store.getItem(PROBE_KEY) !== 'ok') throw new Error('the store dropped a write');
      store.removeItem(PROBE_KEY);
      state = 'Title';
    } catch (err) {
      storeFailed(err);
    }
  }

  // ---------- Writing ----------

  // Rule 7: texts that cannot be read are kept for a developer, unless the slot holds the child's old sky.
  function keepDamaged(store, copies) {
    if (copies.record || copies.texts.every((text) => text === null) || readBackup(store)) return;
    const cut = (text) => (text && text.length > DAMAGED_MAX ? text.slice(0, DAMAGED_MAX) + '…[cut]' : text);
    try {
      store.setItem(BACKUP_KEY, JSON.stringify({ kind: 'damaged', copies: copies.texts.map(cut) }));
    } catch (err) { /* the child's progress comes first */ }
  }

  function put(store, key, text) {
    store.setItem(key, text);
    if (store.getItem(key) !== text) throw new Error('the store dropped a write');
  }

  // Puts a new record in the copy that is not the newest good one, so a write that goes wrong never costs that one.
  function putCopy(store, copies, resume, stateObj) {
    const seq = copies.record ? copies.record.seq + 1 : 1;
    if (seq > MAX_SEQ) throw new Error('no save number left');
    const key = COPY_KEYS[copies.record ? 1 - copies.newest : 0];
    put(store, key, JSON.stringify({ v: VERSION, seq, resume, state: stateObj }));
  }

  // One write covers every waiting trigger. Returns whether the live state is now stored.
  function write(tick) {
    pending = [];
    sinceWrite = 0;
    if (!inSession || noWrites || state === 'Locked') return false;
    try {
      const store = window.localStorage;
      const copies = readCopies(store);
      if (copies.newer) { lock(); return false; }
      keepDamaged(store, copies);
      putCopy(store, copies, 'hub', readState());
    } catch (err) {
      storeFailed(err);
      return false;
    }
    if (tick && state === 'Ready') tickUntil = clock + TICK_S; // the write that ends Not saving is quiet
    state = 'Ready';
    reason = 'none';
    return true;
  }

  /** Something worth saving happened: 'totem' or 'friend' (lost). Written at the end of this frame. */
  function signal(name) {
    if (!inSession) return;
    hiddenSaved = false;
    pending.push(name);
  }

  /** Call at the end of each frame of unpaused play, with the world's clamped step. */
  function frame(dt) {
    if (!inSession) return;
    hiddenSaved = false;
    if (dt > 0) { // false for NaN too
      clock += dt;
      sinceWrite += dt;
    }
    if (sinceWrite >= AUTOSAVE_S) pending.push('timer');
    // Rule 13: the saved tick is for a lit totem, but not on the frame a friend was lost.
    if (pending.length) write(pending.indexOf('totem') >= 0 && pending.indexOf('friend') < 0);
    // Told here, so never to a hidden tab.
    if (state === 'Locked') note('newer');
    if (state === 'Not saving') note('notSaving');
  }

  // Nothing was played since the tab-hidden write, and a good save still stands. A paused tab that was only
  // looked at must not cover what another tab saved since.
  function nothingNew() {
    if (!hiddenSaved) return false;
    try {
      return !!readCopies(window.localStorage).record;
    } catch (err) {
      return true; // no telling what is there, so leave it
    }
  }

  /** The tab was hidden: write now, because a hidden tab may never run again. */
  function hidden() {
    if (!nothingNew()) hiddenSaved = write(false);
  }

  /** The page is closing. Browsers send this before or after the hidden event, or alone: one write covers both. */
  function closing() {
    hidden();
  }

  // ---------- Starting ----------

  /** The state to start from, or null for a new game. Hearts and air are left out: the child comes back rested. */
  function loadedState() {
    if (!loaded) return null;
    const copy = Object.assign({}, loaded.state);
    delete copy.health;
    delete copy.air;
    return copy;
  }

  /** Play begins. `getState` returns the live carried-state object at each write. */
  function start(getState) {
    if (state === 'Booting' || inSession) return;
    inSession = true;
    readState = getState;
    if (state === 'Title') state = 'Ready';
    if (state === 'Not saving') note('notSaving');
  }

  /** The loaded sky could not be used: nothing is written this session, so the stored one stays as it is. */
  function adoptFailed(err) {
    if (state === 'Booting' || state === 'Locked') return;
    noWrites = true;
    notSaving('adoption', err);
  }

  // A title-screen choice that swaps the stored sky. `change` does the writing and returns the new record's parts.
  function replace(change) {
    try {
      const store = window.localStorage;
      const copies = readCopies(store);
      if (copies.newer) { lock(); return false; }
      const slot = readBackup(store);
      if ((copies.record && !same(copies.record, loaded)) || !same(slot, backup)) {
        // Another tab saved since this title was drawn, so the question named the wrong sky: ask again.
        loaded = copies.record || loaded;
        backup = slot;
        return false;
      }
      const next = change(store, copies);
      loaded = { v: VERSION, seq: 0, resume: next.resume, state: next.state };
    } catch (err) {
      storeFailed(err);
      return false;
    }
    tickUntil = clock + TICK_S; // seen when play starts
    return true;
  }

  const canRestore = () => state === 'Title' && !!backup;
  const canStartNew = () => state === 'Title' && !!loaded && !backup;

  /** "Start a new sky": the saved sky moves to the backup slot, then `defaults` is saved in its place. */
  function startNew(defaults) {
    if (!canStartNew()) return false;
    return replace((store, copies) => {
      const before = store.getItem(BACKUP_KEY);
      put(store, BACKUP_KEY, JSON.stringify({ kind: 'import', record: copies.record || loaded }));
      try {
        putCopy(store, copies, 'hub', defaults);
      } catch (err) {
        // The write may have landed before it failed: then the slot holds the only way back, and stays.
        if (same(readCopies(store).record, copies.record)) {
          if (before === null) store.removeItem(BACKUP_KEY); else store.setItem(BACKUP_KEY, before);
        }
        throw err;
      }
      return { resume: 'hub', state: defaults };
    });
  }

  /** "Put my old sky back": the backup is saved as the newest copy, then its slot is emptied. */
  function restoreOld() {
    if (!canRestore()) return false;
    return replace((store, copies) => {
      const old = backup;
      putCopy(store, copies, old.resume, old.state);
      backup = null;
      try { store.removeItem(BACKUP_KEY); } catch (err) { storeFailed(err); }
      return old;
    });
  }

  // Read-only: getters only, frozen, as Flow.status is.
  const status = Object.freeze({
    get state() { return state; },
    get notSavingReason() { return reason; },
    get canRestore() { return canRestore(); },
    get canStartNew() { return canStartNew(); },
    get currentLit() { return loaded ? countLit(loaded) : null; },
    get backupLit() { return backup ? countLit(backup) : null; },
    get showTick() { return inSession && clock < tickUntil; },
  });

  return {
    boot, loadedState, start, adoptFailed, startNew, restoreOld,
    signal, frame, hidden, closing, status,
  };
})();
