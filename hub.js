'use strict';
// Sanctuary hub & gates, Rule 4 + F1 (design/gdd/sanctuary-hub-gates.md). Stories 023 and 037: no rendering.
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

  return Object.freeze({ gateState, rests, join, hubTick });
})();
