// ============================================================
// worlddef.js - World Definition: the place record schema and
// its pure boot check. Data checking only; it never touches the
// renderer, lights, shadow map, scene environment, fog or materials.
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

  // AC 22: fields that belong to only one kind. A hub may not carry WORLD_ONLY;
  // a world may not carry SCHEMA.hubOnly (gates).
  const WORLD_ONLY = ['opensAfter', 'mechanic'];

  // Rule 3: fields that would change the lit-shader signature. Kept out of SCHEMA.
  const FORBIDDEN = ['fogType', 'shadows', 'lightCount', 'defines'];

  // Fog (GDD F2): three quality levels, each with four distance numbers, and one
  // exponent at the top of the block. AC 21 sets the curve bound.
  const FOG_QUALITIES = ['high', 'balanced', 'fast'];
  const FOG_LEVEL_FIELDS = ['nearBase', 'nearOpen', 'farBase', 'farOpen'];
  const FOG_CURVE_MIN = 0.5;
  const FOG_CURVE_MAX = 3;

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

  // A fog number must be present and finite. Returns it, or undefined once it is
  // reported, so the caller skips the ordering rule on an incomplete level.
  function fogValue(v, path, id, err) {
    if (v === undefined) { err(id, path, `${path} is missing`); return undefined; }
    if (!Number.isFinite(v)) { err(id, path, `${path} must be a finite number, not ${show(v)}`); return undefined; }
    return v;
  }

  // AC 21: fog.curve is an exponent from 0.5 to 3 inclusive.
  function checkFogCurve(curve, id, err) {
    const c = fogValue(curve, 'fog.curve', id, err);
    if (c !== undefined && (c < FOG_CURVE_MIN || c > FOG_CURVE_MAX)) {
      err(id, 'fog.curve', `fog.curve must be from 0.5 to 3, not ${show(c)}`);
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
      v[k] = fogValue(level[k], `fog.${q}.${k}`, id, err);
      if (v[k] === undefined) complete = false;
    }
    if (complete) checkFogOrder(v, q, id, err);
  }

  // Story 014: the fog block. A missing or non-object block is read as empty, so
  // every value is reported missing by its exact path. Colours are not checked here.
  function checkFog(r, id, err) {
    const fog = isRecord(r.fog) ? r.fog : {};
    checkFogCurve(fog.curve, id, err);
    for (const q of FOG_QUALITIES) checkFogLevel(fog, q, id, err);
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
   * Checks a list of place records. Pure: no side effects, no throws for
   * any plain-data input (a getter or Proxy that throws is not plain data).
   * Returns { ok, errors }, where each error is
   * { id, field, message } and id is null when no record id applies.
   * `opts` is reserved for story 025 (dev throw vs shipped demotion); unused here.
   *
   * Example:
   *   const r = WorldDef.check([hubRecord, worldRecord]);
   *   if (!r.ok) console.warn(r.errors);
   */
  function check(records, opts) {
    const errors = [];
    const err = (id, field, message) => { errors.push({ id, field, message }); };
    if (!Array.isArray(records)) {
      err(null, 'records', 'records must be an array');
      return { ok: false, errors };
    }
    const seen = new Set();
    let hubs = 0;
    records.forEach((r, i) => {
      if (!isRecord(r)) return err(null, null, `record ${i} is not an object`);
      const id = typeof r.id === 'string' ? r.id : null;
      if (r.kind === 'hub') hubs++;
      else if (r.kind !== 'world') err(id, 'kind', 'kind must be "hub" or "world"');
      checkId(r, i, id, seen, err);
      checkFields(r, id, err);
      checkPalette(r.palette, id, err);
      checkPlainValues(r, id, err);
      checkKindFields(r, id, err);
      checkColours(r, id, err);
      checkFog(r, id, err);
    });
    if (hubs !== 1) err(null, 'kind', `exactly one hub record is required; found ${hubs}`);
    return { ok: errors.length === 0, errors };
  }

  return {
    SCHEMA,
    PALETTE_SLOTS,
    check,
    fogAt,
  };
})();
