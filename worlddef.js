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

  // Rule 3: fields that would change the lit-shader signature. Kept out of SCHEMA.
  const FORBIDDEN = ['fogType', 'shadows', 'lightCount', 'defines'];

  function isRecord(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
  }

  function hasOwn(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  /**
   * Checks a list of place records. Pure: no side effects, no throws for
   * any input. Returns { ok, errors }, where each error is
   * { id, field, message } and id is null when no record id applies.
   * `opts` is reserved for story 025 (dev throw vs shipped demotion); unused here.
   *
   * Example:
   *   const r = WorldDef.check([hubRecord, worldRecord]);
   *   if (!r.ok) console.warn(r.errors);
   */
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
    });
    if (hubs !== 1) err(null, 'kind', `exactly one hub record is required; found ${hubs}`);
    return { ok: errors.length === 0, errors };
  }

  return {
    SCHEMA,
    PALETTE_SLOTS,
    check,
  };
})();
