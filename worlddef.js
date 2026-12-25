// ============================================================
// worlddef.js - World Definition: the place record schema and
// its pure boot check. Data checking only; it never touches the
// renderer, lights, shadow map, scene environment, fog or materials.
// Load after music-keys.js: check() calls its keySteps and MUSIC_KEY_CONFIG.
// ============================================================

const WorldDef = (() => {
  'use strict';

  // The closed whitelist of record fields. Owner blocks hold fields defined
  // by the system that reads them; `gates` is hub-only.
  const SCHEMA = {
    core: ['id', 'kind', 'name', 'subtitle', 'built', 'opensAfter', 'key', 'palette', 'sky', 'fog', 'motif', 'mechanic'],
    owners: ['terrain', 'totems', 'ambience'],
    hubOnly: ['gates'],
  };

  // The six palette slots, exactly. Fog colour is not a slot.
  const PALETTE_SLOTS = ['ground', 'stone', 'foliage', 'water', 'path', 'accent'];

  // Sky stops and the colour fields each stop holds (GDD: top, middle, horizon,
  // then the sun and hemisphere light tints). `curve` is an exponent, not a colour.
  const SKY_STOPS = ['night', 'dawn', 'day'];
  const STOP_FIELDS = ['top', 'middle', 'horizon', 'sun', 'hemi'];
  const SKY_CURVE_BANDS = ['top', 'middle', 'horizon'];

  // AC 22: fields that belong to only one kind. A hub may not carry WORLD_ONLY;
  // a world may not carry SCHEMA.hubOnly (gates).
  const WORLD_ONLY = ['opensAfter', 'mechanic'];

  // Rule 3: fields that would change the lit-shader signature. Kept out of SCHEMA.
  const FORBIDDEN = ['fogType', 'shadows', 'lightCount', 'defines'];

  // Fog (GDD F2): three quality levels, each with four distance numbers, and one
  // exponent at the top of the block. AC 21 sets the curve bound.
  const FOG_QUALITIES = ['high', 'balanced', 'fast'];
  const FOG_LEVEL_FIELDS = ['nearBase', 'nearOpen', 'farBase', 'farOpen'];

  // The exponent bound, shared by fog.curve (AC 21) and every sky.curve band (AC 13).
  const CURVE_MIN = 0.5;
  const CURVE_MAX = 3;

  function isRecord(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
  }

  function hasOwn(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  const ALLOWED = new Set([...SCHEMA.core, ...SCHEMA.owners, ...SCHEMA.hubOnly]);

  // Rule 1: unique ids; the hub is named `hub` and no world is.
  function checkId(r, i, id, seen, err) {
    if (id === null) return err(null, 'id', `record ${i} has no id`);
    if (seen.has(id)) err(id, 'id', `duplicate id "${id}"`);
    seen.add(id);
    if (r.kind === 'hub' && id !== 'hub') err(id, 'id', `hub record must have id "hub", not "${id}"`);
    if (r.kind === 'world' && id === 'hub') err(id, 'id', 'a world may not use the id "hub" (rule 1)');
  }

  // Rules 2 and 3: a closed whitelist, and no shader-signature field.
  function checkFields(r, id, err) {
    for (const f of Object.keys(r)) {
      if (FORBIDDEN.includes(f)) {
        err(id, f, `field "${f}" would change the lit-shader signature and is not allowed (rule 3)`);
      } else if (!ALLOWED.has(f)) {
        err(id, f, `unknown field "${f}"`);
      }
    }
  }

  // Exactly the six palette slots, each present.
  function checkPalette(p, id, err) {
    if (!isRecord(p)) return err(id, 'palette', 'palette must be an object with the six slots');
    for (const s of PALETTE_SLOTS) {
      if (!hasOwn(p, s)) err(id, `palette.${s}`, `palette is missing slot "${s}"`);
    }
    for (const s of Object.keys(p)) {
      if (!PALETTE_SLOTS.includes(s)) err(id, `palette.${s}`, `palette has extra slot "${s}"`);
    }
  }

  /**
   * A colour is a whole number 0..0xFFFFFF (0xRRGGBB, as world.js and env.js
   * hold them). Strings, null, NaN, undefined, fractions and out-of-range
   * numbers are not colours.
   */
  function isColour(v) {
    return Number.isInteger(v) && v >= 0 && v <= 0xFFFFFF;
  }

  // Describes a bad value for a message without calling String() on it,
  // which could throw for objects with no prototype or for symbols.
  function show(v) {
    if (v === null) return 'null';
    if (typeof v === 'number') return String(v);
    if (typeof v === 'string') return JSON.stringify(v);
    return typeof v;
  }

  function colourAt(v, path, id, err) {
    if (!isColour(v)) err(id, path, `${path} must be a whole number 0 to 0xFFFFFF, not ${show(v)} (rule 4)`);
  }

  // AC 19: every colour location. A missing palette slot is already reported
  // by checkPalette, so only present slots are checked here. A missing sky,
  // stop or moon is skipped (no presence check yet); a sky or stop that is
  // present must be an object, and a present stop must carry all five colours.
  function checkColours(r, id, err) {
    if (isRecord(r.palette)) {
      for (const s of PALETTE_SLOTS) {
        if (hasOwn(r.palette, s)) colourAt(r.palette[s], `palette.${s}`, id, err);
      }
    }
    if (!hasOwn(r, 'sky')) return;
    const sky = r.sky;
    if (!isRecord(sky)) return err(id, 'sky', `sky must be an object of stops, not ${show(sky)} (rule 4)`);
    for (const stop of SKY_STOPS) {
      if (!hasOwn(sky, stop)) continue;
      const s = sky[stop];
      if (!isRecord(s)) { err(id, `sky.${stop}`, `sky.${stop} must be an object of colours, not ${show(s)} (rule 4)`); continue; }
      for (const k of STOP_FIELDS) colourAt(s[k], `sky.${stop}.${k}`, id, err);
    }
    if (hasOwn(sky, 'moon')) colourAt(sky.moon, 'sky.moon', id, err);
  }

  // An array, or an object whose prototype is Object.prototype or null. Compared
  // by chain length, not identity, so objects from another realm still count.
  function isPlainShape(v) {
    if (Array.isArray(v)) return true;
    const p = Object.getPrototypeOf(v);
    return p === null || Object.getPrototypeOf(p) === null;
  }

  // AC 4 / rule 4: records hold plain values only. A function anywhere, nested
  // too, is rejected, and so is any Map, Date, class instance or symbol key.
  // A loop with its own stack, not recursion, so no depth can overflow and throw;
  // `seen` stops a cyclic or shared reference from looping forever.
  function checkPlainValues(r, id, err) {
    const seen = new Set();
    const stack = [[r, '']];
    while (stack.length) {
      const [v, path] = stack.pop();
      const where = path || 'record';
      if (typeof v === 'function') {
        err(id, where, `"${where}" is a function; records hold plain values only (rule 4)`);
      } else if (v !== null && typeof v === 'object' && !seen.has(v)) {
        seen.add(v);
        if (!isPlainShape(v) || Object.getOwnPropertySymbols(v).length) {
          err(id, where, `"${where}" is not a plain object or list (a Map, class instance or symbol key); records hold plain values only (rule 4)`);
          continue;
        }
        for (const k of Object.getOwnPropertyNames(v)) {
          stack.push([v[k], Array.isArray(v) ? `${path}[${k}]` : (path ? `${path}.${k}` : k)]);
        }
      }
    }
  }

  // AC 22: a hub may not carry world-only fields; a world may not carry hub-only ones.
  function checkKindFields(r, id, err) {
    const banned = r.kind === 'hub' ? WORLD_ONLY : r.kind === 'world' ? SCHEMA.hubOnly : [];
    for (const f of banned) {
      if (hasOwn(r, f)) err(id, f, `a ${r.kind} record may not carry "${f}" (kind and field mismatch)`);
    }
  }

  // A number field must be present and finite. Returns it, or undefined once it is
  // reported, so the caller skips the rules that need a value.
  function numberValue(v, path, id, err) {
    if (v === undefined) { err(id, path, `${path} is missing`); return undefined; }
    if (!Number.isFinite(v)) { err(id, path, `${path} must be a finite number, not ${show(v)}`); return undefined; }
    return v;
  }

  // AC 21 (fog.curve) and AC 13 (sky.curve bands): an exponent from 0.5 to 3 inclusive.
  function checkCurve(curve, path, id, err) {
    const c = numberValue(curve, path, id, err);
    if (c !== undefined && (c < CURVE_MIN || c > CURVE_MAX)) {
      err(id, path, `${path} must be from ${CURVE_MIN} to ${CURVE_MAX}, not ${show(c)}`);
    }
  }

  // AC 14: near stays below far at both ends, and no open is negative. Each
  // offending field gets its own error. Runs only on a complete level.
  function checkFogOrder(v, q, id, err) {
    const at = (k) => `fog.${q}.${k}`;
    const endMsg = `near end (nearBase + nearOpen) must stay below far end (farBase + farOpen)`;
    if (v.nearBase >= v.farBase) {
      err(id, at('nearBase'), `${at('nearBase')} must stay below ${at('farBase')}`);
      err(id, at('farBase'), `${at('farBase')} must stay above ${at('nearBase')}`);
    }
    const nearEnd = v.nearBase + v.nearOpen;
    const farEnd = v.farBase + v.farOpen;
    // Two finite numbers can add up to Infinity; fogAt would then hand THREE.Fog an infinite far.
    if (!Number.isFinite(nearEnd)) err(id, at('nearOpen'), `${at('nearOpen')}: near end (nearBase + nearOpen) is too large`);
    if (!Number.isFinite(farEnd)) err(id, at('farOpen'), `${at('farOpen')}: far end (farBase + farOpen) is too large`);
    // An infinite end is already reported; comparing it would only repeat the error.
    if (Number.isFinite(nearEnd) && Number.isFinite(farEnd) && nearEnd >= farEnd) {
      err(id, at('nearOpen'), `${at('nearOpen')}: ${endMsg}`);
      err(id, at('farOpen'), `${at('farOpen')}: ${endMsg}`);
    }
    for (const k of ['nearOpen', 'farOpen']) {
      if (v[k] < 0) err(id, at(k), `${at(k)} must not be negative`);
    }
  }

  // One quality level: all four numbers must be present, then the ordering rule runs.
  function checkFogLevel(fog, q, id, err) {
    const level = isRecord(fog[q]) ? fog[q] : {};
    const v = {};
    let complete = true;
    for (const k of FOG_LEVEL_FIELDS) {
      v[k] = numberValue(level[k], `fog.${q}.${k}`, id, err);
      if (v[k] === undefined) complete = false;
    }
    if (complete) checkFogOrder(v, q, id, err);
  }

  // Story 014: the fog block. A missing or non-object block is read as empty, so
  // every value is reported missing by its exact path. Colours are not checked here.
  function checkFog(r, id, err) {
    const fog = isRecord(r.fog) ? r.fog : {};
    checkCurve(fog.curve, 'fog.curve', id, err);
    for (const q of FOG_QUALITIES) checkFogLevel(fog, q, id, err);
  }

  // AC 13: a sky with a curve must carry { top, middle, horizon }, each an exponent from
  // 0.5 to 3. A sky with no curve is not reported (no presence check yet, as checkColours).
  function checkSkyCurve(r, id, err) {
    if (!isRecord(r.sky) || !hasOwn(r.sky, 'curve')) return;
    const curve = r.sky.curve;
    // A function or a non-plain object (a Map, a class instance) is already reported by
    // checkPlainValues (rule 4); one message per bad field.
    if (typeof curve === 'function' || (isRecord(curve) && !isPlainShape(curve))) return;
    if (!isRecord(curve)) return err(id, 'sky.curve', `sky.curve must be an object with top, middle and horizon, not ${show(curve)}`);
    for (const band of SKY_CURVE_BANDS) checkCurve(curve[band], `sky.curve.${band}`, id, err);
  }

  /**
   * Fog distances at progress p for one quality level (GDD F2):
   * base + open * p^curve, for near and far. Returns { near, far } as plain
   * unrounded floats. Returns null when quality is not high, balanced or fast,
   * or when p is not a number from 0 to 1. Call it on a fog block check() passed.
   */
  function fogAt(fog, quality, p) {
    if (!FOG_QUALITIES.includes(quality) || typeof p !== 'number' || !(p >= 0 && p <= 1)) return null;
    const f = fog[quality];
    const e = Math.pow(p, fog.curve);
    return { near: f.nearBase + f.nearOpen * e, far: f.farBase + f.farOpen * e };
  }

  /**
   * Progress p (GDD progress guard, AC 12): lit / total, clamped to 0..1. Returns 0
   * when total is not a finite number above 0 (Infinity included), or when lit is not
   * a number (NaN included). Never returns NaN.
   */
  function progress(lit, total) {
    if (!Number.isFinite(total) || total <= 0) return 0;
    if (typeof lit !== 'number' || Number.isNaN(lit)) return 0;
    return Math.min(1, Math.max(0, lit / total));
  }

  /**
   * Rule 6 / Frozen (AC 6): deep-freezes the records in place and returns them. Writes to
   * any nested field, arrays included, then change nothing (and throw in strict code).
   */
  function freeze(records) {
    // `seen`, not Object.isFrozen, ends the walk: a shallow-frozen object can still hold
    // writable children, and check() lets shared or cyclic references through.
    const seen = new Set();
    (function walk(v) {
      if (v === null || typeof v !== 'object' || seen.has(v)) return;
      seen.add(v);
      Object.freeze(v);
      Object.getOwnPropertyNames(v).forEach((k) => walk(v[k]));
    })(records);
    return records;
  }

  /** Rule 12: a world is finished when total > 0 and lit >= total; lit above total still counts. */
  function isFinished(lit, total) {
    return typeof lit === 'number' && typeof total === 'number' && total > 0 && lit >= total;
  }

  /**
   * AC 20: 'open' or 'sealed' for `world`'s gate. `records` is the record list (the
   * opensAfter world's totems.total lives there); `carried` is the carried state (its
   * lit lives in carried.totems[id].lit). A first world (opensAfter null) reads open.
   * A predecessor with no record or no carried entry is not finished, so sealed. An unbuilt
   * predecessor keeps the gate sealed whatever its lit (rule 7).
   */
  function gateState(world, records, carried) {
    if (world.opensAfter === null) return 'open';
    const prev = records.find((r) => r.id === world.opensAfter);
    const entry = carried.totems[world.opensAfter];
    return prev && prev.built && prev.totems && entry && isFinished(entry.lit, prev.totems.total) ? 'open' : 'sealed';
  }

  // A number from lo to hi inclusive; NaN and non-numbers are not.
  const inRange = (v, lo, hi) => typeof v === 'number' && v >= lo && v <= hi;
  // Every sky stop present as an object. check() does not require them yet (see checkColours).
  const hasStops = (s) => isRecord(s) && SKY_STOPS.every((n) => isRecord(s[n]));

  /**
   * One sky band at progress p with exponent k (GDD F1, AC 13). q = p^k. While 2q is at
   * or below 1 each colour is lerped from night to dawn at t = 2q; otherwise from dawn to
   * day at t = 2q - 1. `stops` is a record's sky object (night, dawn, day), read, never
   * changed. Returns a plain object { top, middle, horizon, sun, hemisphere, q } with the
   * colours as 0xRRGGBB numbers, or null when k is not a number from 0.5 to 3, p is not
   * a number from 0 to 1, or a stop is missing. Call it once per band with that band's k;
   * sun and hemisphere come from the middle band's call. Call it on a sky check() passed.
   */
  function skyBand(stops, k, p) {
    if (!inRange(k, CURVE_MIN, CURVE_MAX) || !inRange(p, 0, 1) || !hasStops(stops)) return null;
    const q = Math.pow(p, k);
    const dawnSide = 2 * q <= 1;
    const from = dawnSide ? stops.night : stops.dawn;
    const to = dawnSide ? stops.dawn : stops.day;
    const t = dawnSide ? 2 * q : 2 * q - 1;
    // Each 8-bit channel is lerped and rounded, so t = 0 and t = 1 give the stop exactly.
    const mix = (field) => {
      let out = 0;
      for (const shift of [16, 8, 0]) {
        const a = (from[field] >> shift) & 255;
        const b = (to[field] >> shift) & 255;
        out = out * 256 + Math.round(a + (b - a) * t);
      }
      return out;
    };
    return { top: mix('top'), middle: mix('middle'), horizon: mix('horizon'), sun: mix('sun'), hemisphere: mix('hemi'), q };
  }

  // Rules 7 and 8 (AC 7, AC 8, AC 24): the chain and the keys. Worlds only, except
  // the key format, which every record has. The hub is the first record of kind hub.
  const idOf = (r) => (typeof r.id === 'string' ? r.id : null);
  const names = (ids) => ids.map(show).join(', ');
  // Rule 8: a key is a string 1A to 12B. keySteps (music-keys.js) owns that format,
  // so a key is readable exactly when keySteps(key, key) is not NaN.
  const readableKey = (k) => !Number.isNaN(keySteps(k, k));

  // AC 8 / Rule 8: a key must be 1A to 12B. A missing key is reported here, once.
  function checkKeyShape(r, id, err) {
    if (!hasOwn(r, 'key')) return err(id, 'key', 'key is missing (rule 8)');
    if (!readableKey(r.key)) err(id, 'key', `key must be 1A to 12B, not ${show(r.key)} (rule 8)`);
  }

  // Worlds by string id; the first wins (a duplicate id is already reported by checkId).
  function worldsById(worlds) {
    const byId = new Map();
    for (const w of worlds) {
      const id = idOf(w);
      if (id !== null && !byId.has(id)) byId.set(id, w);
    }
    return byId;
  }

  // AC 7 / Rule 7: a loop of opensAfter links. Walks forward from each world with a
  // visited set, so no walk recurses or repeats. Each cycle is reported once, under
  // its smallest id, so the report does not depend on record order.
  function checkCycles(next, err) {
    const done = new Set();
    for (const start of next.keys()) {
      const path = [];
      const at = new Map();
      let cur = start;
      while (next.has(cur) && !done.has(cur) && !at.has(cur)) {
        at.set(cur, path.length);
        path.push(cur);
        cur = next.get(cur);
      }
      if (at.has(cur)) {
        // Start the loop at its smallest id, so the message does not depend on record order.
        const loop = path.slice(at.get(cur));
        const low = loop.indexOf(loop.reduce((a, b) => (b < a ? b : a)));
        const ring = [...loop.slice(low), ...loop.slice(0, low), loop[low]];
        err(ring[0], 'opensAfter', `opensAfter forms a cycle: ${ring.join(' -> ')} (rule 7)`, true);
      }
      for (const p of path) done.add(p);
    }
  }

  // Appends value to the list kept under key.
  function addTo(map, key, value) {
    const list = map.get(key);
    if (list) list.push(value);
    else map.set(key, [value]);
  }

  // One error per group of two or more ids, under the smallest id, ids sorted.
  function reportShared(groups, field, say, err) {
    for (const [shared, ids] of groups) {
      if (ids.length < 2) continue;
      ids.sort();
      err(ids[0], field, say(ids, shared), true);
    }
  }

  // Rule 7: sorts each world's link. Not a string, or naming no world: reported and left
  // out. A valid link goes into next (for the cycle walk) and openers (for shared links).
  function chainLinks(byId, err) {
    const next = new Map();
    const openers = new Map();
    for (const [id, w] of byId) {
      const link = w.opensAfter;
      if (link === null) continue;
      if (typeof link !== 'string') err(id, 'opensAfter', `opensAfter must be a world id or null, not ${show(link)} (rule 7)`);
      else if (!byId.has(link)) err(id, 'opensAfter', `world ${show(id)} opens after ${show(link)}, which names no world (rule 7)`);
      else { next.set(id, link); addTo(openers, link, id); }
    }
    return { next, openers };
  }

  // AC 7 / Rule 7: the chain over worlds: exactly one first world, no bad or shared
  // link, no cycle. Shared links are one error per group.
  function checkChain(worlds, err) {
    if (worlds.length === 0) return;
    const firsts = worlds.filter((w) => w.opensAfter === null).map(idOf).sort();
    if (firsts.length !== 1) {
      const found = firsts.length ? `: ${names(firsts)}` : '';
      err(null, 'opensAfter', `exactly one world must have opensAfter null (the first world); found ${firsts.length}${found} (rule 7)`);
    }
    const { next, openers } = chainLinks(worldsById(worlds), err);
    reportShared(openers, 'opensAfter', (ids, target) => `worlds ${names(ids)} all open after ${show(target)} (rule 7)`, err);
    checkCycles(next, err);
  }

  // AC 8 / Rule 8: world keys are pairwise distinct (the hub may share one). One error
  // per key, naming every world that has it. Unreadable keys are left to checkKeyShape.
  function checkKeyDistinct(worlds, err) {
    const byKey = new Map();
    for (const w of worlds) {
      if (readableKey(w.key)) addTo(byKey, w.key, idOf(w));
    }
    reportShared(byKey, 'key', (ids, key) => `worlds ${names(ids)} share key ${show(key)} (rule 8)`, err);
  }

  // Music AC 17 / Rule 8: a world key more than key_max_steps Camelot steps from the hub
  // key is rejected. The limit is read from MUSIC_KEY_CONFIG. Skipped with no hub, or
  // when the hub key is unreadable (already reported); an unreadable world key is skipped.
  function checkKeyNearHub(hub, worlds, err) {
    if (!hub || !readableKey(hub.key)) return;
    const max = MUSIC_KEY_CONFIG.key_max_steps;
    for (const w of worlds) {
      if (!readableKey(w.key)) continue;
      const steps = keySteps(hub.key, w.key);
      if (steps > max) err(idOf(w), 'key', `world ${show(idOf(w))} key ${show(w.key)} is ${steps} steps from the hub key ${show(hub.key)}; the limit is ${max} (rule 8)`);
    }
  }

  // AC 24 / Rule 7 Edge Case: a built world that opens after an unbuilt one is allowed,
  // but warned: its gate stays sealed and the world cannot be reached.
  function checkUnbuiltLinks(worlds, warn) {
    const byId = worldsById(worlds);
    for (const w of worlds) {
      if (w.built !== true || typeof w.opensAfter !== 'string') continue;
      const target = byId.get(w.opensAfter);
      if (target && target.built === false) {
        warn(idOf(w), 'opensAfter', `world ${show(idOf(w))} is built but opens after unbuilt world ${show(w.opensAfter)}; its gate stays sealed and it cannot be reached (rule 7)`);
      }
    }
  }

  /**
   * The verb registry (GDD "Verb registry", rule 9): verbId -> { paramName: [min, max] }.
   * At MVP it holds only wake-stone (Sunlit Ruins, story 129). Frozen all the way down, so a
   * caller cannot widen a range at run time. Ids and numbers only, never code.
   */
  const verbRegistry = Object.freeze({
    'wake-stone': Object.freeze({
      wake_rise_s: Object.freeze([0.5, 2.0]),
      beam_slide_s: Object.freeze([0.3, 1.5]),
    }),
  });

  // Rule 9: a world's mechanic is a known verb plus params inside that verb's ranges.
  // introAt is not checked here (story 026). A hub carrying mechanic is checkKindFields' job.
  function checkMechanic(r, id, registry, err) {
    if (r.kind !== 'world' || r.mechanic === undefined) return;
    const m = r.mechanic;
    if (!isRecord(m)) return err(id, 'mechanic', `mechanic must be an object, not ${show(m)} (rule 9)`);
    const known = typeof m.verb === 'string' && hasOwn(registry, m.verb);
    if (!known) err(id, 'mechanic.verb', `mechanic.verb ${show(m.verb)} is not in the verb registry (rule 9)`);
    if (!isRecord(m.params)) return err(id, 'mechanic.params', `mechanic.params must be an object, not ${show(m.params)} (rule 9)`);
    if (known) checkParams(registry[m.verb], m, id, err);
  }

  // Rule 9: every declared param present and inside [min, max] inclusive; no undeclared param.
  function checkParams(spec, m, id, err) {
    for (const name of Object.keys(m.params)) {
      if (!hasOwn(spec, name)) err(id, `mechanic.params.${name}`, `mechanic.params.${name} is not a parameter of verb ${show(m.verb)} (rule 9)`);
    }
    for (const name of Object.keys(spec)) {
      const [lo, hi] = spec[name];
      const v = hasOwn(m.params, name) ? m.params[name] : undefined;
      if (!Number.isFinite(v) || v < lo || v > hi) {
        err(id, `mechanic.params.${name}`, `mechanic.params.${name} must be a number from ${lo} to ${hi}, not ${show(v)} (rule 9)`);
      }
    }
  }

  // Rule 10: core fields every record needs. Left out: id, kind, key, palette, fog and
  // opensAfter, which checkId, the kind check, checkKeyShape, checkPalette, checkFog and
  // chainLinks already report. An undefined value counts as missing.
  const NEEDED_CORE = ['name', 'subtitle', 'built', 'sky', 'motif'];

  function checkCorePresence(r, id, err) {
    const needed = r.kind === 'world' ? [...NEEDED_CORE, 'mechanic'] : r.kind === 'hub' ? NEEDED_CORE : [];
    for (const f of needed) {
      if (r[f] === undefined) err(id, f, `${f} is missing (rule 10)`);
    }
    if (r.built !== undefined && typeof r.built !== 'boolean') err(id, 'built', `built must be true or false, not ${show(r.built)} (rule 10)`);
  }

  // Rule 10: the blocks a built record of each kind must carry. ambience is never required,
  // and a hub's totems is not (GDD Open Question 10).
  const BUILT_BLOCKS = { world: ['terrain', 'totems'], hub: ['terrain', 'gates'] };
  const absent = (v) => v === undefined || v === null;

  // Rule 10, built records only: the blocks the kind needs. Only presence is checked, and
  // for a world a whole totems.total above 0 (AC 23); inner fields belong to other systems.
  function checkBuiltBlocks(r, id, err) {
    if (r.built !== true || !hasOwn(BUILT_BLOCKS, r.kind)) return;
    for (const b of BUILT_BLOCKS[r.kind]) {
      if (absent(r[b])) err(id, b, `built ${r.kind} ${show(id)} is missing its ${b} block (rule 10)`);
    }
    if (r.kind === 'world') checkTotemsTotal(r.totems, id, err);
  }

  // AC 23: a built world's totems.total must be a whole number above 0: with 0 it can never be
  // finished, and a gate draws one pip each. A missing block is already reported as missing.
  function checkTotemsTotal(totems, id, err) {
    if (absent(totems)) return;
    const total = isRecord(totems) ? totems.total : undefined;
    if (!Number.isInteger(total) || total <= 0) {
      err(id, 'totems.total', `built world ${show(id)} needs a whole totems.total above 0, not ${show(total)} (rule 10)`);
    }
  }

  // Every per-record check, in one place so check() stays short.
  function checkRecord(r, i, seen, registry, err) {
    const id = idOf(r);
    checkId(r, i, id, seen, err);
    checkFields(r, id, err);
    checkPalette(r.palette, id, err);
    checkPlainValues(r, id, err);
    checkKindFields(r, id, err);
    checkColours(r, id, err);
    checkSkyCurve(r, id, err);
    checkFog(r, id, err);
    checkKeyShape(r, id, err);
    checkMechanic(r, id, registry, err);
    checkCorePresence(r, id, err);
    checkBuiltBlocks(r, id, err);
  }

  /**
   * Checks a list of place records. Pure: no side effects, no throws for
   * any plain-data record (a getter or Proxy that throws is not plain data).
   * The verb list is reviewed code, not record data: each entry must map param names
   * to [min, max]; a malformed entry can throw.
   * Returns { ok, errors, warnings }. Each error and each warning is
   * { id, field, message }, and id is null when no record id applies. An error also has
   * `clash`, true when it is between worlds (a shared key or opensAfter, a loop) and id is
   * only the first of those it names. `ok` is true
   * when there are no errors; warnings never make it false (AC 24: a built world
   * opening after an unbuilt one is warned, not rejected). The chain and key checks
   * (rules 7 and 8) run over the world records; the hub is the first kind hub record.
   * fog.curve and, when a sky has one, sky.curve.top, .middle and .horizon must each be
   * a number from 0.5 to 3 (AC 21, AC 13).
   * `opts.verbRegistry` is the verb table rule 9 checks mechanics against; when it is absent
   * or falsy, WorldDef.verbRegistry is used.
   * Rules 9 and 10: a world's mechanic names a known verb with params inside its ranges; every
   * record carries its core fields; a built record carries its blocks, and a built world has
   * a whole totems.total above 0.
   *
   * Example:
   *   const r = WorldDef.check([hubRecord, worldRecord]);
   *   if (!r.ok) console.warn(r.errors);
   */
  function check(records, opts) {
    const registry = (opts && opts.verbRegistry) || verbRegistry;
    const errors = [];
    const warnings = [];
    const err = (id, field, message, clash = false) => { errors.push({ id, field, message, clash }); };
    const warn = (id, field, message) => { warnings.push({ id, field, message }); };
    if (!Array.isArray(records)) {
      err(null, 'records', 'records must be an array');
      return { ok: false, errors, warnings: [] };
    }
    const seen = new Set();
    let hubs = 0;
    records.forEach((r, i) => {
      if (!isRecord(r)) return err(null, null, `record ${i} is not an object`);
      if (r.kind === 'hub') hubs++;
      else if (r.kind !== 'world') err(idOf(r), 'kind', 'kind must be "hub" or "world"');
      checkRecord(r, i, seen, registry, err);
    });
    if (hubs !== 1) err(null, 'kind', `exactly one hub record is required; found ${hubs}`);
    const worlds = records.filter((r) => isRecord(r) && r.kind === 'world');
    const hub = records.find((r) => isRecord(r) && r.kind === 'hub');
    checkChain(worlds, err);
    checkKeyDistinct(worlds, err);
    checkKeyNearHub(hub, worlds, err);
    checkUnbuiltLinks(worlds, warn);
    return { ok: errors.length === 0, errors, warnings };
  }

  // One error as a log or throw line: record id, field and reason.
  const errorLine = (e) => `${e.id === null ? '(no id)' : e.id} ${e.field}: ${e.message}`;

  // A world the result can carry: a string id that is not "hub", since no gate can name that.
  const isGateable = (r) => isRecord(r) && r.kind === 'world' && typeof r.id === 'string' && r.id !== 'hub';

  // Rule 11: the hub's gate entries for one world id (an entry names its world in `world`).
  const gatesOf = (hub, id) => (Array.isArray(hub.gates) ? hub.gates : []).filter((g) => isRecord(g) && g.world === id);

  // Rule 11 / AC 25: a built world that passed the check needs a gate entry, else the hub fails.
  function missingGates(hub, worlds, failing) {
    return worlds
      .filter((w) => w.built === true && !failing.has(w.id) && gatesOf(hub, w.id).length === 0)
      .map((w) => ({ id: hub.id, field: 'gates', message: `built world "${w.id}" has no entry in the hub's gates (rule 11)` }));
  }

  // The one record an error is about, or null: no id applies, or worlds clash with each other.
  const culprit = (e) => (e.clash ? null : e.id);

  // Shipped build: one console.error per failing world id, one in all for errors with no culprit.
  function logErrors(errors) {
    const byId = new Map();
    for (const e of errors) addTo(byId, culprit(e), e);
    for (const [id, list] of byId) {
      console.error(`World definition: ${id === null ? 'errors on no single record' : `"${id}"`}: ${list.map(errorLine).join('; ')}`);
    }
  }

  // Story 034: the hub without its dropped entries, or their landmarks (one a kept gate names stays).
  function withoutGates(hub, kept) {
    const named = (list) => new Set(list.map((g) => g && g.landmark));
    const stays = named(kept);
    const gone = named(hub.gates.filter((g) => !kept.includes(g)));
    const out = { ...hub, gates: kept };
    if (Array.isArray(hub.terrain.landmarks)) {
      out.terrain = { ...hub.terrain, landmarks: hub.terrain.landmarks.filter((l) => !gone.has(l.id) || stays.has(l.id)) };
    }
    return out;
  }

  /**
   * Boot step (Rule 11, AC 11, AC 25). `opts` is { dev, verbRegistry?, checkPlace?, checkGates? };
   * check() reads verbRegistry. checkPlace(record) returns a list of { id, field, message } (the
   * land check, world.js validatePlaceTerrain) and is called once per object record. Its errors
   * count like check()'s own, under that record's id.
   * checkGates(hub, worlds) returns { kept, dropped, rejected } (hub.js validateGates) and is called
   * once, when a built hub passes its own checks; `worlds` carry their effective `built`. A rejected
   * entry fails the hub. A dropped one is logged under its world, which does not count as failing,
   * and the returned hub is a new record without that entry and its landmark.
   * The hub fails when check() over the hub records alone is not ok, or when a built, passing
   * world has no gate entry in the hub's gates. dev: any error throws one Error naming every
   * record id, field and reason. Shipped, hub failing: one console.error and
   * { records: null, reload: <plain message> }. Shipped, hub fine: { records, reload: null };
   * a failing world (its id carries an error) is a frozen shallow copy with built false and
   * keeps its gate; one console.error per world id with an error, one for all others. Worlds
   * that only clash with each other are not failing: they stay built.
   * Passing records are deep-frozen in place; the caller's failing records are unchanged.
   * Anything that is not a hub or a gateable world is left out of `records`.
   *
   * Example:
   *   const r = WorldDef.boot(PLACES, { dev: false, checkPlace: validatePlaceTerrain });
   *   if (r.reload) showMessage(r.reload); else startWith(r.records);
   */
  function boot(records, opts) {
    const list = Array.isArray(records) ? records : [];
    const hubs = list.filter((r) => isRecord(r) && r.kind === 'hub');
    const full = check(records, opts);
    const hubCheck = check(Array.isArray(records) ? hubs : records, opts);
    if (opts && opts.checkPlace) {
      for (const r of list.filter(isRecord)) {
        // idOf: a record without a string id must not log or fail as "undefined"
        const land = opts.checkPlace(r).map((e) => ({ ...e, id: idOf(r) }));
        full.errors.push(...land);
        if (r.kind === 'hub') hubCheck.errors.push(...land);
      }
    }
    const hubOk = hubCheck.errors.length === 0;
    const failing = new Set(full.errors.map(culprit).filter((id) => id !== null));
    const worlds = list.filter(isGateable);
    const gateErrors = hubOk ? missingGates(hubs[0], worlds, failing) : [];
    const demoted = new Map(worlds.filter((w) => failing.has(w.id)).map((w) => [w, Object.freeze({ ...w, built: false })]));
    let hub = hubs[0];
    let dropped = [];
    if (hubOk && opts && opts.checkGates && hub.built === true) {
      const gates = opts.checkGates(hub, worlds.map((w) => demoted.get(w) || w));
      gateErrors.push(...gates.rejected.map((g) => ({ id: hub.id, field: 'gates', message: g.message })));
      dropped = gates.dropped.map((g) => ({ id: g.world, field: 'gates', message: g.message }));
      if (dropped.length) hub = withoutGates(hub, gates.kept);
    }
    const all = [...full.errors, ...gateErrors, ...dropped];
    if (opts && opts.dev) {
      if (all.length) throw new Error(`World definition check failed: ${all.map(errorLine).join('; ')}`);
    } else if (!hubOk || gateErrors.length) {
      console.error(`World definition: the hub failed: ${[...hubCheck.errors, ...gateErrors].map(errorLine).join('; ')}`);
      return { records: null, reload: 'Could not load the game. Please reload the page.' };
    } else {
      logErrors(all);
    }
    const out = list
      .filter((r) => r === hubs[0] || isGateable(r))
      .map((r) => demoted.get(r) || freeze(r === hubs[0] ? hub : r));
    return { records: Object.freeze(out), reload: null };
  }

  /**
   * AC 27: the only record data the hub reads for a world's gate: name, motif, total, built,
   * opensAfter and gates (the hub's entries for this world). No subtitle: a gate shows no
   * words. total is totems.total when finite, else 0 (an unbuilt world may carry no totems).
   */
  function gateView(world, hub) {
    const total = world.totems && world.totems.total;
    return {
      name: world.name,
      motif: world.motif,
      total: Number.isFinite(total) ? total : 0,
      built: world.built,
      opensAfter: world.opensAfter,
      gates: gatesOf(hub, world.id),
    };
  }

  return {
    SCHEMA,
    PALETTE_SLOTS,
    check,
    boot,
    gateView,
    verbRegistry,
    fogAt,
    progress,
    skyBand,
    freeze,
    isFinished,
    gateState,
  };
})();
