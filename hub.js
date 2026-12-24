'use strict';
// Sanctuary hub & gates, Rules 4 and 9, F1, F2, F5 (design/gdd/sanctuary-hub-gates.md).
// Stories 023, 024 and 037: no rendering.
const HubGates = (() => {
  const rest = {}; // { [worldId]: seconds of hub play time since it last failed }; session only, never saved
  let step = 0; // this tick's dt, for advance (module level so hubTick creates no closure)
  const advance = (id) => { rest[id] = (rest[id] || 0) + step; };

  /**
   * F1 gate state of `worldId`: 'resting', 'comingSoon', 'sealed', 'lit' or 'open'. Tested in that order.
   * `records` is the World definition record list (record.totems.total); `totems` is the carried
   * { [worldId]: { total, lit } } (a world with no entry has lit 0).
   * Resting: the world is in the `failedWorlds` Set (omitted means none) and its `rest` seconds
   * (no entry means 0) are below `cooldownS`.
   */
  function gateState(worldId, records, totems, failedWorlds, rest, cooldownS = 60) {
    if (failedWorlds && failedWorlds.has(worldId) && (rest[worldId] || 0) < cooldownS) return 'resting';
    const lit = (id) => (totems[id] ? totems[id].lit : 0);
    const finished = (r) => WorldDef.isFinished(lit(r.id), r.totems && r.totems.total);
    const w = records.find((r) => r.id === worldId);
    if (!w.built) return 'comingSoon';
    if (w.opensAfter !== null) {
      const pre = records.find((r) => r.id === w.opensAfter);
      if (!pre || !pre.built || !finished(pre)) return 'sealed';
    }
    return finished(w) ? 'lit' : 'open';
  }

  /**
   * F2 pips of a sealed gate. `pre` is the required world's full record (not WorldDef.gateView,
   * which has no id); `totems` as in gateState. Returns { kind, total, filled, fraction }, kind
   * 'pips', 'ring' (total above `pipsMax`) or 'emblem' (no record, unbuilt, or no stars).
   */
  function pipsFor(pre, totems, pipsMax = 12) {
    const total = pre && pre.built && pre.totems ? pre.totems.total : 0;
    if (!(total > 0)) return { kind: 'emblem', total: 0, filled: 0, fraction: 0 };
    const lit = totems[pre.id] && totems[pre.id].lit;
    const filled = typeof lit === 'number' && lit > 0 ? Math.min(lit, total) : 0; // NaN fails > 0
    return { kind: total <= pipsMax ? 'pips' : 'ring', total, filled, fraction: filled / total };
  }

  // opensAfter steps back to the first world. Bounded, so a looping world ends at records.length.
  function chainIndex(id, records) {
    let w = records.find((r) => r.id === id);
    let n = 0;
    for (; w && w.opensAfter !== null && n < records.length; n++) {
      const link = w.opensAfter;
      w = records.find((r) => r.id === link);
    }
    return n;
  }

  /**
   * F5: id of the Open world with the smallest chain index, or null if none is Open. A tie goes
   * to the first in `records`. Arguments as in gateState; the hub record is never returned.
   */
  function nextGate(records, totems, failedWorlds, rest, cooldownS) {
    let best = null;
    let bestIndex = Infinity;
    for (const r of records) {
      if (r.kind === 'hub' || gateState(r.id, records, totems, failedWorlds, rest, cooldownS) !== 'open') continue;
      const index = chainIndex(r.id, records);
      if (index < bestIndex) {
        best = r.id;
        bestIndex = index;
      }
    }
    return best;
  }

  /** The live rest object, to pass to gateState. */
  function rests() {
    return rest;
  }

  /** Call each time `worldId` joins failedWorlds: its rest starts again from 0. */
  function join(worldId) {
    rest[worldId] = 0;
  }

  /**
   * Advances rest by `dt` seconds on frames of hub play time (Rule 4). Every call first drops
   * worlds that left `ctx.failedWorlds`.
   * ctx = { place, phase, paused, loading, contextLost, dead, hidden, covered, failedWorlds }.
   */
  function hubTick(dt, ctx) {
    for (const id in rest) if (!ctx.failedWorlds.has(id)) delete rest[id];
    if (ctx.place !== 'hub' || ctx.phase !== 'Playing' || !(dt > 0)) return;
    if (ctx.paused || ctx.loading || ctx.contextLost || ctx.dead || ctx.hidden || ctx.covered) return;
    step = dt;
    ctx.failedWorlds.forEach(advance);
  }

  return Object.freeze({ gateState, pipsFor, nextGate, rests, join, hubTick });
})();
