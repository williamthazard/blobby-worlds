'use strict';
// World transitions & carried state, Rule 7 + Edge Cases (design/gdd/world-transitions-carried-state.md).
// Story 018: the one live carried-state object, its defaults, the check, and the session-start install.
// Wiring game.js to read it is Story 035.
// Story 036 (Rules 1 and 14, States and Transitions: Crossing): the crossing state machine and its trigger checks.
const Transitions = (() => {
  // The hub's gate states (HubGates.gateState in hub.js) except Resting, which is session-only.
  const GATE_STATES = Object.freeze(['comingSoon', 'sealed', 'open', 'lit']);
  const FIELDS = ['stars', 'piles', 'friends', 'totems', 'secrets', 'breathRelic', 'health', 'air', 'lastSeen', 'cards'];

  const MAX_STARS = Number.MAX_SAFE_INTEGER; // keeps stars a whole number a later check leaves alone

  const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
  const isWhole = (v) => typeof v === 'number' && isFinite(v) && Math.floor(v) === v;
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  /** Rule 7 defaults as a NEW plain object; health and air are full at their owner's maxima (physics.js). */
  function defaults() {
    return {
      stars: 0, piles: {}, friends: [], totems: {}, secrets: {}, breathRelic: false,
      health: Physics.P.maxHp, air: Physics.AIR_MAX, lastSeen: {}, cards: { worlds: [], final: false },
    };
  }

  let live = defaults(); // boot object (AC 48): owners read this until a session starts

  /** The one live carried-state object; every owner and Saving read through this. */
  function carried() { return live; }

  function readCtx(ctx) {
    const c = isObj(ctx) ? ctx : {};
    return {
      ids: Array.isArray(c.worldIds) ? c.worldIds : [],
      gates: Array.isArray(c.gateStates) ? c.gateStates : GATE_STATES,
    };
  }

  // World definition Rule 12: numeric total > 0 and lit >= total (a stale lit > total still counts).
  function isFinished(totems, id) {
    const t = totems[id];
    return isObj(t) && typeof t.total === 'number' && t.total > 0 && typeof t.lit === 'number' && t.lit >= t.total;
  }

  // Each fix* helper repairs one field group in place and returns true when it changed anything.
  function fixStars(o) {
    const v = o.stars;
    if (typeof v !== 'number' || !isFinite(v) || v < 0) { o.stars = 0; return true; }
    if (v > MAX_STARS) { o.stars = MAX_STARS; return true; }
    if (!isWhole(v)) { o.stars = Math.floor(v); return true; }
    return false;
  }

  function fixPiles(o, ids) {
    if (!isObj(o.piles)) { o.piles = {}; return true; }
    let fixed = false;
    Object.keys(o.piles).forEach((place) => {
      const p = o.piles[place];
      const ok = isObj(p) && isWhole(p.count) && p.count >= 1;
      if (ok && (place === 'hub' || ids.indexOf(place) >= 0)) return;
      if (ok) o.stars = Math.min(o.stars + p.count, MAX_STARS); // keep the stars a repair would otherwise lose
      delete o.piles[place];
      fixed = true;
    });
    return fixed;
  }

  function fixSimple(o) {
    let fixed = false;
    if (!Array.isArray(o.friends)) { o.friends = []; fixed = true; }
    if (typeof o.breathRelic !== 'boolean') { o.breathRelic = false; fixed = true; }
    return fixed;
  }

  // Keep only entries under known world ids (and, when `valid` is given, with an accepted value).
  function dropEntries(map, ids, valid) {
    let fixed = false;
    Object.keys(map).forEach((k) => {
      if (ids.indexOf(k) >= 0 && (!valid || valid(map[k]))) return;
      delete map[k];
      fixed = true;
    });
    return fixed;
  }

  function fixByWorld(o, key, ids, valid) {
    if (!isObj(o[key])) { o[key] = {}; return true; }
    return dropEntries(o[key], ids, valid);
  }

  // Drops entries that are not objects; a lit that is not a whole number of 0 or more becomes 0,
  // as Saving counts it (saving.md Rule 11). A stale lit above total is kept (World definition Rule 12).
  function fixTotems(o, ids) {
    let fixed = fixByWorld(o, 'totems', ids, isObj);
    Object.keys(o.totems).forEach((id) => {
      const t = o.totems[id];
      if (isWhole(t.lit) && t.lit >= 0) return;
      t.lit = 0;
      fixed = true;
    });
    return fixed;
  }

  function fixVital(o, key, max) {
    const v = o[key];
    if (typeof v !== 'number' || !isFinite(v)) { o[key] = max; return true; }
    if (v > max) { o[key] = max; return true; }
    if (v < 0) { o[key] = 0; return true; }
    return false;
  }

  function fixCards(o, ids) {
    if (!isObj(o.cards)) { o.cards = { worlds: [], final: false }; return true; }
    const c = o.cards;
    let fixed = false;
    if (typeof c.final !== 'boolean') { c.final = false; fixed = true; }
    const before = Array.isArray(c.worlds) ? c.worlds : [];
    const kept = [];
    if (!c.final) {
      before.forEach((id) => {
        if (ids.indexOf(id) >= 0 && isFinished(o.totems, id) && kept.indexOf(id) < 0) kept.push(id);
      });
    }
    if (!Array.isArray(c.worlds) || kept.length !== before.length) fixed = true;
    c.worlds = kept;
    return fixed;
  }

  // Runs every fixer in order (totems before cards: cards read the repaired totems); true if any repaired.
  function repair(obj, ctx) {
    const c = readCtx(ctx);
    const fixes = [
      fixStars(obj), fixPiles(obj, c.ids), fixSimple(obj),
      fixTotems(obj, c.ids), fixByWorld(obj, 'secrets', c.ids),
      fixVital(obj, 'health', Physics.P.maxHp), fixVital(obj, 'air', Physics.AIR_MAX),
      fixByWorld(obj, 'lastSeen', c.ids, (v) => c.gates.indexOf(v) >= 0),
      fixCards(obj, c.ids),
    ];
    return fixes.indexOf(true) >= 0;
  }

  function warnRepaired() { console.warn('Carried state repaired: some fields were missing or invalid.'); }

  /**
   * Repairs `obj` in place per Rule 7's type table and the Edge Cases bullet; logs at most ONE
   * console.warn per call, and only when something was repaired. Idempotent. Returns obj.
   * @param {object} obj carried-state object; must be a plain object (startSession always passes one)
   * @param {{worldIds?: string[], gateStates?: string[]}} [ctx] known world ids (strings) and valid lastSeen values
   */
  function check(obj, ctx) {
    if (repair(obj, ctx)) warnRepaired();
    return obj;
  }

  // A JSON reviver: drops every "__proto__" key at any depth, so no stored key can change a prototype (Rule 7).
  const noProto = (k, v) => (k === '__proto__' ? undefined : v);

  const CANNOT = {}; // marks a field whose value cannot be read or copied as plain data

  // Deep-copies o[k] as plain data. undefined when it is missing (absent, or own but undefined);
  // CANNOT when reading or copying it fails (a getter that throws, a function, a cycle, a BigInt).
  function copyField(o, k) {
    try {
      if (!has(o, k) || o[k] === undefined) return undefined;
      return JSON.parse(JSON.stringify(o[k]), noProto);
    } catch (e) { return CANNOT; }
  }

  /**
   * Session start: copies the Rule 7 fields that are OWN properties of `handed` onto fresh defaults
   * (deep-copied, nothing shared), checks the result, installs it as the live object and returns it.
   * A null or non-object `handed` (a new game) installs plain defaults.
   * @param {object|null} handed loaded, imported or absent save object
   * @param {{worldIds?: string[], gateStates?: string[]}} [ctx]
   */
  function startSession(handed, ctx) {
    const fresh = defaults();
    let dropped = false; // a present value that cannot be copied as plain data takes its default
    if (isObj(handed)) {
      FIELDS.forEach((k) => {
        const v = copyField(handed, k);
        if (v === CANNOT) dropped = true;
        else if (v !== undefined) fresh[k] = v; // missing: takes its default silently
      });
    }
    const repaired = repair(fresh, ctx);
    if (dropped || repaired) warnRepaired();
    live = fresh;
    return live;
  }

  // ---------- Crossing state machine ----------
  // Idle -> Covering -> Switching -> Loading -> Revealing -> Idle. The sixth state, Failed, is story 051's.
  const FADE_MS = 400; // GDD Tuning Knobs: fade_s (0.4 s), for both Covering and Revealing

  let state = 'Idle';
  let active = 'hub';
  let target = null;
  let elapsed = 0;
  let loaded = false;
  let waitingApply = null;

  /** The current crossing state name, readable at any time. */
  function crossingState() { return state; }

  /** The active place id: 'hub' or a world id. */
  function place() { return active; }

  // Rule 1 (hub and spoke) and Edge Cases: re-entry, dead (Game flow's respawn excepted), unbuilt.
  function allowed(req, ctx) {
    const toHub = req.target === 'hub';
    if (state !== 'Idle' || req.target === active) return false;
    if (!toHub && (active !== 'hub' || req.respawn)) return false;
    if (ctx.dead && !req.respawn) return false;
    return toHub || ctx.isBuilt(req.target) === true;
  }

  /**
   * Starts a crossing if the checks pass; otherwise changes nothing.
   * @param {{target: string, gatePos: object, respawn?: boolean}} req
   * @param {{dead: boolean, isBuilt: (id: string) => boolean}} ctx
   * @returns {boolean} true when accepted (state is now Covering)
   */
  function trigger(req, ctx) {
    if (!allowed(req, ctx)) return false;
    target = req.target;
    elapsed = 0;
    state = 'Covering';
    return true;
  }

  function faded(dtMs) {
    elapsed += dtMs;
    return elapsed >= FADE_MS;
  }

  // The waiting slot is emptied before the call, so an apply may safely re-enter this module.
  function enterIdle() {
    state = 'Idle';
    const apply = waitingApply;
    waitingApply = null;
    if (apply) apply();
  }

  /**
   * Advances the crossing by at most one state. Does nothing in Idle.
   * @param {number} dtMs game time since the last call, in milliseconds
   */
  function step(dtMs) {
    if (state === 'Covering') {
      if (faded(dtMs)) state = 'Switching';
    } else if (state === 'Switching') {
      active = target;
      loaded = false;
      state = 'Loading';
    } else if (state === 'Loading') {
      if (loaded) { elapsed = 0; state = 'Revealing'; }
    } else if (state === 'Revealing') {
      if (faded(dtMs)) enterIdle();
    }
  }

  /** Reports the load finished; the next step leaves Loading. Ignored in any other state. */
  function loadDone() {
    if (state === 'Loading') loaded = true;
  }

  /**
   * Rule 14: runs `apply` now when Idle, otherwise once on the next return to Idle. Only the newest waits.
   * @param {() => void} apply
   */
  function applyQualityWhenIdle(apply) {
    if (state === 'Idle') apply();
    else waitingApply = apply;
  }

  // Frozen, like Flow, so no script can swap a function or add a valid gate state by accident.
  return Object.freeze({
    defaults, carried, check, startSession, GATE_STATES,
    crossingState, place, trigger, step, loadDone, applyQualityWhenIdle,
  });
})();
