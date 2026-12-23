'use strict';
// Sanctuary hub & gates, Rule 4 + F1 (design/gdd/sanctuary-hub-gates.md). Story 023: pure gate state, no rendering.
const HubGates = (() => {
  /**
   * F1 gate state of `worldId`: 'comingSoon', 'sealed', 'lit' or 'open'. Tested in that order.
   * `records` is the World definition record list (record.totems.total); `totems` is the carried
   * { [worldId]: { total, lit } } (a world with no entry has lit 0).
   * `failedWorlds` and `rest` are not read yet: Resting arrives with story 037.
   */
  function gateState(worldId, records, totems, failedWorlds, rest) {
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

  return Object.freeze({ gateState });
})();
