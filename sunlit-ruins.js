// ============================================================
// sunlit-ruins.js - the island's own file. Its land, 'meadow-isle-v1': a meadow island in the
// sea (GDD sunlit-ruins.md, Rule 1 and F1; values in places.js), and its 14 stone roads
// (Rules 3, 5, 6 and 7, F2, F3 and F5; values below), laid out as landmarks and solid shapes.
// Classic script: defines the one global SunlitRuins. Loads after places.js (PLACES, whose island
// record gets the landmarks) and world.js (noise2, smoothstep, registerGenerator), and before
// game.js, which checks the place records.
// ============================================================

const SunlitRuins = (() => {
  'use strict';

  // Sizes in metres, with the design's ranges.
  const SIZES = {
    road_clear_m: 3.2, // 2.8-4.0 (F2): least height of a road above the ground
    stair_step_m: 1.5, // 1.0-1.9 (F2): tallest step
    stair_radius_m: 1.0, // 0.7-1.2 (F2): each step and the stair's top
    stair_gap_m: 1.5, // 1.2-1.8 (F2): middle to middle of two steps
    ledge_radius_m: 2.2, // 1.6-2.6 (F2)
    post_gap_m: 6.0, // 5.5-6.4 (F3): from post to post
    lie_height_m: 0.9, // 0.6-1.0 (F3): a sleeping stone's top above the ground under it
    lie_radius_m: 0.7, // fixed: each low circle of a sleeping stone
    lie_spacing_m: 1.1, // fixed: most between two of those circles
    column_radius_m: 0.7, // fixed (F5)
    disc_radius_m: 0.9, // fixed (F5): a beam's floor discs
    disc_count: 5, // fixed (F5): discs in one beam
    disc_spacing_m: 1.2, // fixed (F5): middle to middle of two discs
    road_half_width_m: 0.9, // fixed (F2): ground this far each side is "under the road"
    clear_m: 3.5, // fixed: nothing grows this close to a stair top, column or ledge
  };

  // Rule 6: stair position (x, z), direction (dx, dz), sleeping stones, what the road leads to and the
  // totem that keeps it awake. first-stone has no ledge.
  const ROADS = [
    { name: 'first-stone', x: -10, z: 150, dx: 1, dz: 0, stones: 1, leadsTo: 'lookout', keptBy: 'first-light' },
    { name: 'colonnade-walk', x: -14, z: 124, dx: 0, dz: -1, stones: 2, leadsTo: 'colonnade', keptBy: 'colonnade' },
    { name: 'garden-walk', x: 44, z: 100, dx: 1, dz: 0.3, stones: 3, leadsTo: 'garden', keptBy: 'garden' },
    { name: 'south-walk', x: -46, z: 92, dx: -1, dz: 0.5, stones: 3, leadsTo: 'south', keptBy: 'south' },
    { name: 'east-arcade', x: 28, z: 14, dx: 1, dz: -0.2, stones: 3, leadsTo: 'east', keptBy: 'east' },
    { name: 'west-arcade', x: -30, z: -8, dx: -1, dz: 0, stones: 3, leadsTo: 'west', keptBy: 'west' },
    { name: 'high-road', x: 20, z: -54, dx: 0.6, dz: -0.8, stones: 4, leadsTo: 'high', keptBy: 'high' },
    { name: 'long-road', x: -20, z: -58, dx: -0.6, dz: -0.8, stones: 5, leadsTo: 'long', keptBy: 'long' },
    { name: 'shore-road', x: 120, z: -34, dx: 0.3, dz: -1, stones: 4, leadsTo: 'shore', keptBy: 'shore' },
    { name: 'star-walk', x: -112, z: -56, dx: -0.5, dz: -0.9, stones: 4, leadsTo: 'star', keptBy: 'star' },
    { name: 'moon-road', x: 86, z: -104, dx: -0.6, dz: -0.8, stones: 4, leadsTo: 'moon', keptBy: 'moon' },
    { name: 'cliff-walk', x: 132, z: 44, dx: 0.1, dz: 1, stones: 5, leadsTo: 'cliff', keptBy: 'cliff' },
    { name: 'hidden-road', x: -96, z: 36, dx: -1, dz: 0.35, stones: 2, leadsTo: 'mossy-cache', keptBy: 'west-shore' },
    { name: 'lost-road', x: -78, z: -134, dx: 1, dz: -0.1, stones: 3, leadsTo: 'secret', keptBy: 'north-point' },
  ];

  // Rule 7: the totems that stand on the grass.
  const GRASS_TOTEMS = {
    'first-light': { x: 14, z: 132 },
    'west-shore': { x: -124, z: 88 },
    grove: { x: 96, z: 46 },
    'middle-field': { x: 76, z: -28 },
    'north-point': { x: 4, z: -156 },
  };

  // The unit circle in 16 steps, for sampling the ground under a round shape.
  const RING = Array.from({ length: 16 }, (_, i) => [Math.cos((i * Math.PI) / 8), Math.sin((i * Math.PI) / 8)]);
  const lowestOnRim = (groundAt, p, r) => Math.min(...RING.map(([c, s]) => groundAt(p.x + c * r, p.z + s * r)));

  // A road's unit direction, and the point t metres along it from the stair and s metres to one side.
  function lineOf(road) {
    const length = Math.hypot(road.dx, road.dz);
    const ux = road.dx / length;
    const uz = road.dz / length;
    return { ux, uz, at: (t, s = 0) => ({ x: road.x + ux * t - uz * s, z: road.z + uz * t + ux * s }) };
  }

  // F2: the highest ground under the road (its width from the stair to `end`, and all of the ledge)
  // plus road_clear_m. Sampled every 0.5 m: finer costs start-up time in every game.
  function roadTop(groundAt, line, end, hasLedge) {
    let high = -Infinity;
    const look = (p) => { high = Math.max(high, groundAt(p.x, p.z)); };
    const half = SIZES.road_half_width_m;
    for (let t = 0; t <= end; t += 0.5) {
      for (const s of [-half, 0, half]) look(line.at(t, s));
    }
    if (hasLedge) {
      const middle = line.at(end);
      look(middle);
      for (const r of [SIZES.ledge_radius_m / 2, SIZES.ledge_radius_m]) {
        for (const [c, s] of RING) look({ x: middle.x + c * r, z: middle.z + s * r });
      }
    }
    return high + SIZES.road_clear_m;
  }

  // The steps below a stair's top, lowest first, running back from the road.
  function stairSteps(groundAt, line, top) {
    let count = 1;
    let foot;
    for (;;) {
      foot = lowestOnRim(groundAt, line.at(-SIZES.stair_gap_m * count), SIZES.stair_radius_m);
      // the climb is measured from the lowest step's foot, not the stair: the ground behind can fall away
      // (8 steps is far more than any road needs, and ends the search on any ground)
      if ((top - foot) / (count + 1) <= SIZES.stair_step_m || count === 8) break;
      count++;
    }
    const rise = (top - foot) / (count + 1);
    return Array.from({ length: count }, (_, i) => ({ ...line.at(-SIZES.stair_gap_m * (count - i)), topY: foot + rise * (i + 1) }));
  }

  // A solid shape at `p` as a collider of landmark `l`; `more` adds pad, group and on.
  const shape = (l, p, r, topY, more) => ({ dx: p.x - l.x, dz: p.z - l.z, r, topY, standable: true, ...more });

  function landmarkAt(id, p) {
    return { id, x: p.x, z: p.z, clear: SIZES.clear_m, colliders: [] };
  }

  // The floor discs of one beam, centred in its post_gap_m; off until the road wakes.
  function beamDiscs(l, line, beam, top) {
    const middle = (beam.n - 0.5) * SIZES.post_gap_m;
    return Array.from({ length: SIZES.disc_count }, (_, j) => {
      const t = middle + (j - (SIZES.disc_count - 1) / 2) * SIZES.disc_spacing_m;
      return shape(l, line.at(t), SIZES.disc_radius_m, top, { pad: true, group: beam.group, on: false });
    });
  }

  // F3: a sleeping stone is a row of low circles from its column's base back toward the stair.
  function sleepingRow(groundAt, l, line, stone) {
    const r = SIZES.lie_radius_m;
    const span = stone.length - 2 * r;
    const count = Math.max(2, Math.ceil(span / SIZES.lie_spacing_m) + 1);
    return Array.from({ length: count }, (_, j) => {
      const p = line.at(stone.n * SIZES.post_gap_m - r - (span * j) / (count - 1));
      return shape(l, p, r, groundAt(p.x, p.z) + SIZES.lie_height_m, { group: stone.asleep, on: true });
    });
  }

  function layStone(groundAt, road, line, top, n) {
    const p = line.at(n * SIZES.post_gap_m);
    const ground = groundAt(p.x, p.z);
    return { n, ...p, ground, length: top - ground, asleep: `${road.name}/asleep-${n}`, group: `${road.name}/stone-${n}` };
  }

  // One landmark per stair top (with its steps), column (with its sleeping row and the beam that ends
  // at it) and ledge (with the last beam).
  function roadLandmarks(groundAt, line, road) {
    const { name, top, stair, stones, beams, ledge } = road;
    const stairMark = landmarkAt(`${name}/stair`, stair);
    for (const p of [stair, ...stair.steps]) {
      stairMark.colliders.push(shape(stairMark, p, SIZES.stair_radius_m, p === stair ? top : p.topY));
    }
    const marks = [stairMark];
    for (const stone of stones) {
      // the record's introAt names the first stone's column 'first-stone'
      const l = landmarkAt(name === 'first-stone' ? name : `${name}/stone-${stone.n}`, stone);
      l.colliders.push(shape(l, stone, SIZES.column_radius_m, top, { group: stone.group, on: false }),
        ...sleepingRow(groundAt, l, line, stone), ...beamDiscs(l, line, beams[stone.n - 1], top));
      marks.push(l);
    }
    if (ledge) {
      const l = landmarkAt(`${name}/ledge`, ledge);
      l.colliders.push(shape(l, ledge, ledge.radius, top), ...beamDiscs(l, line, beams[beams.length - 1], top));
      marks.push(l);
    }
    return marks;
  }

  function layRoad(groundAt, road) {
    const line = lineOf(road);
    const hasLedge = road.name !== 'first-stone';
    const beamCount = road.stones + (hasLedge ? 1 : 0);
    const end = SIZES.post_gap_m * beamCount;
    const top = roadTop(groundAt, line, end, hasLedge);
    const laid = {
      name: road.name,
      leadsTo: road.leadsTo,
      keptBy: road.keptBy,
      dir: { x: line.ux, z: line.uz },
      top,
      stair: { x: road.x, z: road.z, steps: stairSteps(groundAt, line, top) },
      stones: Array.from({ length: road.stones }, (_, i) => layStone(groundAt, road, line, top, i + 1)),
      beams: Array.from({ length: beamCount }, (_, i) => ({
        n: i + 1,
        from: line.at(SIZES.post_gap_m * i),
        to: line.at(SIZES.post_gap_m * (i + 1)),
        length: SIZES.post_gap_m,
        group: `${road.name}/beam-${i + 1}`,
      })),
      ledge: hasLedge ? { ...line.at(end), radius: SIZES.ledge_radius_m } : null,
    };
    laid.landmarks = roadLandmarks(groundAt, line, laid);
    return laid;
  }

  /**
   * The 14 roads laid out on the land `groundAt(x, z)` (a height). Returns one new object per road:
   * { name, leadsTo, keptBy, dir: {x, z}, top, stair: {x, z, steps: [{x, z, topY}], lowest first},
   * stones: [{n, x, z, ground, length, asleep, group}], beams: [{n, from, to, length, group}],
   * ledge: {x, z, radius} or null, landmarks }. `asleep` and `group` name solid-shape groups: the
   * sleeping row starts on; the standing column and every beam start off. `landmarks` are ready for a
   * terrain block, with their solid shapes.
   * Example: layOut((x, z) => 4.5)[0].top // 7.7
   */
  function layOut(groundAt) {
    return ROADS.map((road) => layRoad(groundAt, road));
  }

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

  // Puts the roads into the island's record. The game's own heightAt still answers for today's map at
  // this point, so the island's is called here.
  if (typeof PLACES !== 'undefined') {
    const record = PLACES.find((r) => r.terrain && r.terrain.generator === 'meadow-isle-v1');
    if (record) {
      const { params, anchor = { x: 0, z: 0 } } = record.terrain;
      const groundAt = (x, z) => heightAt(x + anchor.x, z + anchor.z, params);
      record.terrain.landmarks = layOut(groundAt).flatMap((road) => road.landmarks);
    }
  }

  return Object.freeze({ ROADS, GRASS_TOTEMS, layOut });
})();
