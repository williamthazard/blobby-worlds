// ============================================================
// sunlit-ruins.js - the island's own file. Its land, 'meadow-isle-v1': a meadow island in the
// sea (GDD sunlit-ruins.md, Rule 1 and F1). The values live in places.js.
// Classic script: defines no globals. Loads after world.js (noise2, smoothstep,
// registerGenerator) and before game.js, which checks the place records.
// ============================================================

(() => {
  'use strict';

  /**
   * F1: land height at (x, z). `p` is the record's terrain.params. The avenue runs from the middle
   * to (0, p.avenue); on it, hills and shoreline wobble fade out. Allocates nothing.
   * Example: activatePlace(record.terrain); heightAt(0, 166) // p.land, on the avenue
   */
  function heightAt(x, z, p) {
    const along = Math.min(p.avenue, Math.max(0, z));
    const rough = smoothstep(p.flat, p.flat + 16, Math.hypot(x, z - along)); // 1 - f
    const r = Math.hypot(x, z) + (noise2(0.02 * x + 11, 0.02 * z - 5) - 0.5) * 2 * p.wobble * rough;
    const top = p.land + (noise2(0.022 * x + 3, 0.022 * z + 7) - 0.5) * 2 * p.hills * rough;
    return top + (-p.sea - top) * smoothstep(p.radius - 22, p.radius + 22, r);
  }

  /**
   * Meadow everywhere, written into `out` (a new object if omitted). Returns `out`. It never reads
   * the Regions overlay, which is today's map.
   * Example: activatePlace(record.terrain); climateAt(0, 166, out) // out.meadow === 1
   */
  function climateAt(x, z, out) {
    if (!out) out = { desert: 0, snow: 0, forest: 0, meadow: 0 };
    out.desert = 0;
    out.snow = 0;
    out.forest = 0;
    out.meadow = 1;
    return out;
  }

  registerGenerator('meadow-isle-v1', {
    params: {
      radius: [80, 240],
      avenue: [60, 220],
      land: [2, 8],
      hills: [0, 5],
      wobble: [0, 20],
      sea: [4, 16],
      flat: [6, 24],
    },
    heightAt,
    climateAt,
  });
})();
