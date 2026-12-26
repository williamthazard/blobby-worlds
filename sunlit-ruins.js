// ============================================================
// sunlit-ruins.js - the island's own file. Its land, 'meadow-isle-v1': a meadow island in the
// sea (GDD sunlit-ruins.md, Rule 1 and F1; values in places.js), and its 14 stone roads
// (Rules 3, 5, 6 and 7, F2, F3 and F5; values below), laid out as landmarks and solid shapes,
// the rules for waking their stones with the staff (Rules 3 to 5, F3 and F4), and the drawing of
// the stones, the dead ruins and the leaning obelisk (the GDD's look table).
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
    beam_width_m: 1.76, // fixed: a beam, across
    beam_thick_m: 0.4, // fixed
    beam_side_m: 2.0, // fixed: a down beam's middle, this far to the side of the road...
    beam_back_m: 2.0, // fixed: ...and this far back toward the stair, where no stone lies
    beam_rest_m: 0.06, // fixed: a down beam's top above the grass
    beam_over_m: 0.03, // fixed: a sliding beam rides this high, so it can't flicker against its neighbour
    level_gap_m: 0.02, // 0.01-0.03: other level tops sit this far under the beams', or they flicker
    column_sink_m: 0.08, // fixed: an upright column's foot under the grass
    step_sink_m: 0.8, // fixed: a step reaches this far under the ground at its middle
    breath_m: 0.02, // fixed: a sleeping stone, lowest to highest
    breath_s: 3, // fixed: one breath
    obelisk_tilt_deg: 15, // fixed (F8): toward the west
    obelisk_foot_m: 0.7, // fixed: the shaft's foot above the ground
    ruin_clear_m: 2.5, // fixed: no tree or rock this close to a group of dead ruins
    ruin_grass_clear_m: 1.5, // fixed: grass may grow up to it
    ruin_sink_m: 0.08, // fixed
  };

  // The island's kindnesses (GDD Rules 2 and 11, F7; Edge Cases for the last two). Ranges: sea_edge_m
  // 230-280, current_gain 0.3-1.0, current_max 9-12. Boundaries: current_max above 8.75 (the swim with
  // the breath relic), sea_edge_m at least radius + wobble + 22. swing_drop_m: a swing never carries the
  // player over a bigger drop. ease_speed: half walking speed, out of the way of a rising stone.
  const RULES = Object.freeze({
    sea_edge_m: 235,
    current_gain: 0.5,
    current_max: 9, // m/s
    soft_landing_m: 3, // a drop this far or more lands soft
    pull_felt: 0.5, // m/s (236 m): the foam, the sound and the line start past it
    line_gap_s: 20,
    line_show_s: 3,
    swell_every_s: 4,
    swing_drop_m: 0.5,
    ease_speed: 3.5, // m/s
  });

  // The foam's lines. `count` is halved on Fast.
  const FOAM = {
    count: 24, near_m: 2, far_m: 12, short_m: 1.5, long_m: 3.5, width_m: 0.09, bend_m: 0.25,
    life_s: 3, grow_s: 0.4, shrink_s: 0.8, drift: 1, lift_m: 0.06, colour: 0xf2fbff, opacity: 0.6,
  };

  // One group of dead ruins: the tall stump, the low stump and the fallen piece. (u, v) is from the
  // group's middle before its turn; `r` and `top` are each one's solid shape.
  const RUIN_PIECES = [
    { u: -1.19, v: 0.47, r: 0.68, top: 0.9 },
    { u: 0.51, v: 1.17, r: 0.66, top: 0.45 },
    { u: -0.59, v: -1.13, r: 0.62, top: 0.85 },
  ];
  const RUIN_TURN = 2.4; // radians between one group's turn and the next: no two look alike

  // Rule 6: stair position (x, z), direction (dx, dz), sleeping stones, what the road leads to and the
  // totem that keeps it awake. first-stone has no ledge. `side`: the dead ruins, metres from the stair.
  const ROADS = [
    { name: 'first-stone', x: -10, z: 150, dx: 1, dz: 0, stones: 1, side: -6, leadsTo: 'lookout', keptBy: 'first-light' },
    { name: 'colonnade-walk', x: -14, z: 124, dx: 0, dz: -1, stones: 2, side: 6, leadsTo: 'colonnade', keptBy: 'colonnade' },
    { name: 'garden-walk', x: 44, z: 100, dx: 1, dz: 0.3, stones: 3, side: 6, leadsTo: 'garden', keptBy: 'garden' },
    { name: 'south-walk', x: -46, z: 92, dx: -1, dz: 0.5, stones: 3, side: 6, leadsTo: 'south', keptBy: 'south' },
    { name: 'east-arcade', x: 28, z: 14, dx: 1, dz: -0.2, stones: 3, side: 6, leadsTo: 'east', keptBy: 'east' },
    { name: 'west-arcade', x: -30, z: -8, dx: -1, dz: 0, stones: 3, side: -6, leadsTo: 'west', keptBy: 'west' },
    { name: 'high-road', x: 20, z: -54, dx: 0.6, dz: -0.8, stones: 4, side: 6, leadsTo: 'high', keptBy: 'high' },
    { name: 'long-road', x: -20, z: -58, dx: -0.6, dz: -0.8, stones: 5, side: 6, leadsTo: 'long', keptBy: 'long' },
    { name: 'shore-road', x: 120, z: -34, dx: 0.3, dz: -1, stones: 4, side: 6, leadsTo: 'shore', keptBy: 'shore' },
    { name: 'star-walk', x: -112, z: -56, dx: -0.5, dz: -0.9, stones: 4, side: 6, leadsTo: 'star', keptBy: 'star' },
    { name: 'moon-road', x: 86, z: -104, dx: -0.6, dz: -0.8, stones: 4, side: 6, leadsTo: 'moon', keptBy: 'moon' },
    { name: 'cliff-walk', x: 132, z: 44, dx: 0.1, dz: 1, stones: 5, side: 6, leadsTo: 'cliff', keptBy: 'cliff' },
    { name: 'hidden-road', x: -96, z: 36, dx: -1, dz: 0.35, stones: 2, side: 6, leadsTo: 'mossy-cache', keptBy: 'west-shore' },
    { name: 'lost-road', x: -78, z: -134, dx: 1, dz: -0.1, stones: 3, side: 6, leadsTo: 'secret', keptBy: 'north-point' },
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
      return shape(l, line.at(t), SIZES.disc_radius_m, top, { pad: true, underY: top - SIZES.beam_thick_m, group: beam.group, on: false });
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
    // stairs and ledges hide the player as a tree's crown does, so the camera keeps out of them too
    const hides = (p, r) => ({ canopyR: r, canopyY0: groundAt(p.x, p.z) - 1 });
    for (const p of [stair, ...stair.steps]) {
      const r = SIZES.stair_radius_m;
      stairMark.colliders.push(shape(stairMark, p, r, p === stair ? top : p.topY, hides(p, r)));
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
      l.colliders.push(shape(l, ledge, ledge.radius, top, hides(ledge, ledge.radius)),
        ...beamDiscs(l, line, beams[beams.length - 1], top));
      marks.push(l);
    }
    return marks;
  }

  // The dead ruins beside one stair: where the three pieces stand, and their landmark.
  function layRuins(groundAt, line, road, index) {
    const middle = line.at(0, road.side);
    const turn = index * RUIN_TURN;
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const mark = { id: `dead-ruins/${road.name}`, ...middle, clear: SIZES.ruin_clear_m, grassClear: SIZES.ruin_grass_clear_m, colliders: [] };
    const pieces = RUIN_PIECES.map(({ u, v, r, top }) => {
      const p = { x: middle.x + u * c + v * s, z: middle.z - u * s + v * c }; // turned as three.js turns about y
      const ground = groundAt(p.x, p.z);
      mark.colliders.push(shape(mark, p, r, ground + top));
      return { ...p, ground };
    });
    return { ruins: { ...middle, turn, pieces }, mark };
  }

  // The leaning obelisk at the middle of the island: its two level steps, and its shaft, wide enough
  // to hold it both leaning and upright.
  function obeliskMark(groundAt) {
    const l = { id: 'obelisk', x: 0, z: 0, clear: 9, grassClear: 3.6, colliders: [] };
    const y = groundAt(0, 0);
    l.colliders.push(shape(l, l, 3.6, y + 0.85), shape(l, l, 2.5, y + 1.3),
      shape(l, { x: -0.35, z: 0 }, 1.75, y + 14, { standable: false }));
    return l;
  }

  function layRoad(groundAt, road, index) {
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
    const { ruins, mark } = layRuins(groundAt, line, road, index);
    laid.ruins = ruins;
    laid.landmarks = [...roadLandmarks(groundAt, line, laid), mark];
    return laid;
  }

  /**
   * The 14 roads laid out on the land `groundAt(x, z)` (a height). Returns one new object per road:
   * { name, leadsTo, keptBy, dir: {x, z}, top, stair: {x, z, steps: [{x, z, topY}], lowest first},
   * stones: [{n, x, z, ground, length, asleep, group}], beams: [{n, from, to, length, group}],
   * ledge: {x, z, radius} or null, ruins: {x, z, turn, pieces: [{x, z, ground}]}, landmarks }.
   * `asleep` and `group` name solid-shape groups: the sleeping row starts on; the standing column and
   * every beam start off. `landmarks` (the road's and its dead ruins') are ready for a terrain block,
   * with their solid shapes.
   * Example: layOut((x, z) => 4.5)[0].top // 7.7
   */
  function layOut(groundAt) {
    return ROADS.map((road, i) => layRoad(groundAt, road, i));
  }

  // F3: reach is to the outline of a fallen stone, not its middle line. It is a rounded bar of radius
  // lie_radius_m, `length` long, from the column's base back toward the stair: so the distance to the
  // line between the middles of its two end circles, less their radius.
  function outlineDistance(stone, x, z) {
    const r = SIZES.lie_radius_m;
    const back = (stone.x - x) * stone.ux + (stone.z - z) * stone.uz;
    const a = Math.min(stone.length - r, Math.max(r, back));
    return Math.hypot(x - stone.x + stone.ux * a, z - stone.z + stone.uz * a) - r;
  }

  // The stair and the ledge: ends of beams that always stand.
  const STANDING = Object.freeze({ state: 'awake', stoodAt: 0 });

  // One plain object per stone and per beam, in road order. Beam n runs from post n-1 to post n.
  function sleepers(roads) {
    const stones = [];
    const beams = [];
    for (const road of roads) {
      const own = road.stones.map(({ n, x, z, length, asleep, group }) => ({ road: road.name, n, state: 'asleep',
        angle: 90, x, z, ux: road.dir.x, uz: road.dir.z, length, top: road.top, asleep, group, struckAt: 0, stoodAt: 0 }));
      stones.push(...own);
      for (const { n, group } of road.beams) {
        beams.push({ road: road.name, n, state: 'down', slide: 0, group, from: own[n - 2] || STANDING, to: own[n - 1] || STANDING });
      }
    }
    return { stones, beams };
  }

  // Brings the rising stones up to `clock`. Returns whether any is still rising.
  function riseStones(stones, clock, rise, setGroup) {
    let rising = false;
    for (let i = 0; i < stones.length; i++) {
      const s = stones[i];
      if (s.state !== 'rising') continue;
      if (clock < s.stoodAt) {
        s.angle = 90 * (1 - smoothstep(0, rise, clock - s.struckAt)); // F4
        rising = true;
      } else {
        s.state = 'awake';
        s.angle = 0;
        setGroup(s.group, true);
      }
    }
    return rising;
  }

  // A beam starts when its later end stood up, which can be part way through a step. Returns whether
  // any is still sliding.
  function slideBeams(beams, clock, slideTime, setGroup) {
    let sliding = false;
    for (let i = 0; i < beams.length; i++) {
      const b = beams[i];
      if (b.state === 'across' || b.from.state !== 'awake' || b.to.state !== 'awake') continue;
      b.slide = Math.min(1, (clock - Math.max(b.from.stoodAt, b.to.stoodAt)) / slideTime);
      if (b.slide < 1) {
        b.state = 'sliding';
        sliding = true;
      } else {
        b.state = 'across';
        setGroup(b.group, true);
      }
    }
    return sliding;
  }

  // A point in a stone's own axes: metres along its road from the base (negative toward the stair) and
  // to one side of it.
  const alongOf = (s, p) => (p.x - s.x) * s.ux + (p.z - s.z) * s.uz;
  const sideOf = (s, p) => (p.z - s.z) * s.ux - (p.x - s.x) * s.uz;
  // How far `along` is past either end of the line a rising stone takes.
  const pastEnd = (s, along) => along - Math.min(0, Math.max(SIZES.lie_radius_m - s.length, along));
  const inWay = (s, p, reach) => Math.hypot(pastEnd(s, alongOf(s, p)), sideOf(s, p)) < reach - 1e-6;

  // Moves one body out of one rising stone's way. `was` is where it was a frame ago, `most` the furthest
  // it may be eased in this frame.
  function moveAside(s, pos, was, radius, most) {
    const high = s.top - 0.18; // as resolveColliders: from here up they are on the road
    const reach = SIZES.lie_radius_m + radius;
    if (pos.y >= high || !inWay(s, pos, reach)) return;
    let along = alongOf(s, pos);
    let side = sideOf(s, pos);
    const past = pastEnd(s, along);
    if (inWay(s, was, reach)) {
      const last = sideOf(s, was);
      const turn = last > 1e-6 ? 1 : -1; // the exact middle goes away from the beam, which rises on the + side
      const need = Math.sqrt(reach * reach - past * past);
      side = turn * Math.max(turn * side, Math.min(need, Math.abs(last) + most));
    } else {
      // came from outside: stopped at the edge, as at any solid shape
      const out = reach / Math.hypot(past, side) - 1;
      along += past * out;
      side += side * out;
    }
    pos.x = s.x + along * s.ux - side * s.uz;
    pos.z = s.z + along * s.uz + side * s.ux;
  }

  /**
   * The waking rules for the roads `layOut` returned, with nothing drawn. `times` holds wake_rise_s and
   * beam_slide_s in seconds; `setGroup(group, on)` switches a group of solid shapes. Returns
   * { stones, beams, strike(x, z, reach), step(dt), easeAside(pos, radius, dt), rising }.
   * stones: [{road, n, state: 'asleep' | 'rising' | 'awake', angle (degrees: 90 lying, 0 upright)}].
   * beams: [{road, n, state: 'down' | 'sliding' | 'across', slide (0 to 1)}].
   * strike wakes every sleeping stone within `reach` metres of (x, z) on the ground plan; step moves
   * time on by `dt` seconds. Neither makes garbage.
   * easeAside moves a body ({x, y, z}: P or a mesh position) of that radius out of the way of every rising
   * stone; call it once per body per frame, after everybody has moved, while `rising` is true.
   * Example: if (s.rising) s.easeAside(P, 0.42, dt);
   * Example: const s = createStones(layOut(heightAt), { wake_rise_s: 1, beam_slide_s: 0.6 }, setColliderGroup);
   * s.strike(-1, 150, 3.2); s.step(1); // s.stones[0].state === 'awake'
   */
  function createStones(roads, times, setGroup) {
    const { stones, beams } = sleepers(roads);
    let clock = 0; // runs only while something moves; every moment below is read off it
    let busy = false;
    let waking = false; // a stone is rising
    const seen = new Map(); // where each body was after its last easeAside

    function strike(x, z, reach) {
      for (let i = 0; i < stones.length; i++) {
        const s = stones[i];
        if (s.state !== 'asleep' || outlineDistance(s, x, z) > reach) continue;
        s.state = 'rising';
        s.struckAt = clock;
        s.stoodAt = clock + times.wake_rise_s;
        setGroup(s.asleep, false);
        busy = true;
        waking = true;
      }
    }

    function step(dt) {
      if (!busy) return;
      clock += dt;
      waking = riseStones(stones, clock, times.wake_rise_s, setGroup);
      if (!waking) seen.clear();
      busy = slideBeams(beams, clock, times.beam_slide_s, setGroup) || waking;
    }

    function easeAside(pos, radius, dt) {
      if (!waking) return;
      let was = seen.get(pos);
      if (!was) seen.set(pos, was = { x: pos.x, z: pos.z }); // before any stone moves it
      for (let i = 0; i < stones.length; i++) {
        if (stones[i].state === 'rising') moveAside(stones[i], pos, was, radius, RULES.ease_speed * dt);
      }
      was.x = pos.x;
      was.z = pos.z;
    }

    return { stones, beams, strike, step, easeAside, get rising() { return waking; } };
  }

  // ---------- drawing: shapes and material (Story 166 replaces only this part) ----------

  // A part with flat faces, each vertex coloured by colourOf(height, how far up its face looks).
  function paint(geo, colourOf) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.computeVertexNormals();
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const colors = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const c = colourOf(p.getY(i), n.getY(i));
      colors.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return g;
  }

  // Several painted parts as one shape.
  function join(parts) {
    const g = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'color']) {
      const all = new Float32Array(parts.reduce((sum, p) => sum + p.attributes[name].array.length, 0));
      let at = 0;
      for (const p of parts) {
        all.set(p.attributes[name].array, at);
        at += p.attributes[name].array.length;
      }
      g.setAttribute(name, new THREE.BufferAttribute(all, 3));
    }
    return g;
  }

  // The colours baked into the shapes, all from the record's palette.
  function stoneColours(palette) {
    const linear = (hex) => new THREE.Color(hex).convertSRGBToLinear();
    const stone = linear(palette.stone);
    return {
      stone,
      dark: stone.clone().multiplyScalar(0.8),
      moss: linear(palette.foliage).lerp(linear(palette.ground), 0.7),
      band: stone.clone().lerp(new THREE.Color(0xffffff), 0.6),
    };
  }

  // `open`: without its two ends, for a part whose ends nobody can see.
  const tube = (top, bottom, height, sides, y, colour, open = false) =>
    paint(new THREE.CylinderGeometry(top, bottom, height, sides, 1, open).translate(0, y, 0), () => colour);

  // A broken stump standing on y = 0, mossy on top and at its foot.
  function stumpShape(r, height, phase, moss, dark) {
    const g = new THREE.CylinderGeometry(r * 0.96, r, height, 9, 2).translate(0, height / 2, 0);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) <= height * 0.9) continue;
      const a = Math.atan2(p.getZ(i), p.getX(i));
      p.setY(i, height * (0.72 + 0.28 * Math.abs(Math.sin(a * 1.5 + phase))));
    }
    return paint(g, (y, up) => (up > 0.35 || y < 0.28 ? moss : dark));
  }

  // The three pieces of a group of dead ruins, in RUIN_PIECES order. None has the pale band.
  function ruinShapes({ moss, dark }) {
    const fallen = new THREE.CylinderGeometry(0.6, 0.63, 0.95, 9).rotateZ(Math.PI / 2).rotateY(0.5).translate(0, 0.34, 0);
    return [stumpShape(0.68, 1.15, 0.4, moss, dark), stumpShape(0.66, 0.6, 1.9, moss, dark),
      paint(fallen, (y, up) => (up > 0.3 ? moss : dark))];
  }

  // Opens a stone round the player wherever it is between them and the camera, so that they can always be
  // seen. `feet` is the player's place. Nothing below their feet opens: what they stand on stays whole.
  function openRoundPlayer(material, feet) {
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uFeet = { value: feet };
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uFeet;')
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
vec3 toStone = ( vec4( - vViewPosition, 0.0 ) * viewMatrix ).xyz; // from the camera, in the world
vec3 toPlayer = uFeet + vec3( 0.0, 1.1, 0.0 ) - cameraPosition;
float away = dot( toPlayer, toPlayer );
float part = dot( toStone, toPlayer ) / away; // 0 at the camera, 1 as far off as the player
bool nearer = dot( toStone.xz - toPlayer.xz, normalize( toPlayer.xz ) ) < -0.35; // on the level, than the player
if ( nearer && part > 0.0 && cameraPosition.y + toStone.y > uFeet.y + 0.1 ) {
  vec3 aside = toStone / part - toPlayer; // how far from the player's middle this point is seen
  vec3 up = vec3( 0.0, 1.0, 0.0 ) - toPlayer * ( toPlayer.y / away );
  aside -= up * clamp( dot( aside, up ) / dot( up, up ), -0.5, 0.5 );
  float grain = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
  if ( smoothstep( 0.6, 1.0, length( aside ) ) <= grain ) discard; // whole in the middle, grainy at the edge
}`);
    };
    return material;
  }

  // Columns are 1 m tall and drums 1 m in radius and depth: each instance scales them to its size.
  // Both are straight, as their solid shapes are: a taper would leave feet in the air or in the stone.
  function makeShapes(palette, feet) {
    const colours = stoneColours(palette);
    const { stone, dark, band } = colours;
    const r = SIZES.column_radius_m;
    const underside = (y, up) => (up < -0.5 ? dark : stone);
    return {
      material: openRoundPlayer(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0 }), feet),
      column: join([tube(r, r, 1, 14, 0.5, stone), tube(r + 0.02, r + 0.02, 0.13, 14, 0.74, band, true),
        tube(r + 0.005, r + 0.005, 0.03, 14, 0.86, band, true)]),
      beam: join([paint(new THREE.BoxGeometry(SIZES.beam_width_m, SIZES.beam_thick_m, SIZES.post_gap_m), underside)]),
      drum: join([tube(1, 1, 1, 16, -0.5, stone, true), // its underside is in the ground
        paint(new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2), () => stone)]),
      ruins: ruinShapes(colours),
      obeliskBase: join([tube(3.4, 3.9, 0.9, 12, 0.4, stone), tube(2.3, 2.7, 0.55, 8, 1.05, dark)]),
      obeliskShaft: join([tube(0.55, 1.35, 13.5, 6, 6.75, stone),
        paint(new THREE.ConeGeometry(0.55, 0.9, 6).translate(0, 13.95, 0), () => stone),
        tube(0.86, 0.96, 1.2, 6, 9.4, band), tube(0.8, 0.83, 0.25, 6, 10.5, band)]),
    };
  }

  // ---------- drawing: where each piece stands and how it moves ----------

  function stoneMesh(name, geo, material, count) {
    const mesh = new THREE.InstancedMesh(geo, material, count);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = true; // three.js r128 turns this off for instanced meshes; each has its own sphere here
    return mesh;
  }

  // Scratch for placing instances, made once: placing makes no garbage.
  function makeScratch() {
    return {
      m: new THREE.Matrix4(), q: new THREE.Quaternion(), turn: new THREE.Quaternion(), at: new THREE.Vector3(),
      size: new THREE.Vector3(), axis: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0),
      x: new THREE.Vector3(1, 0, 0), z: new THREE.Vector3(0, 0, 1),
    };
  }

  // The dead ruins never move: all groups baked into one shape, in world places.
  function deadRuins(roads, pieces) {
    const placed = [];
    for (const { ruins } of roads) {
      const c = Math.cos(ruins.turn);
      const s = Math.sin(ruins.turn);
      ruins.pieces.forEach((spot, j) => {
        const { position, normal, color } = pieces[j].attributes;
        const move = (from, x, y, z) => {
          const out = new Float32Array(from.array.length);
          for (let i = 0; i < from.array.length; i += 3) {
            const [u, h, v] = [from.array[i], from.array[i + 1], from.array[i + 2]];
            out.set([x + u * c + v * s, y + h, z - u * s + v * c], i);
          }
          return { array: out };
        };
        placed.push({ attributes: { position: move(position, spot.x, spot.ground - SIZES.ruin_sink_m, spot.z),
          normal: move(normal, 0, 0, 0), color } });
      });
    }
    return join(placed);
  }

  // Where a column stands, and the slope of the ground from its base back to its far end.
  function columnPlace(road, stone, groundAt) {
    const far = groundAt(stone.x - road.dir.x * stone.length, stone.z - road.dir.z * stone.length);
    return { ...stone, ux: road.dir.x, uz: road.dir.z, slope: (far - stone.ground) / stone.length };
  }

  // The column's direction at `angle` degrees: 0 upright, 90 lying back toward the stair.
  function columnAxis(p, angle, out) {
    const a = (angle * Math.PI) / 180;
    const flat = Math.sin(a);
    return out.set(-p.ux * flat, Math.cos(a) + p.slope * flat, -p.uz * flat).normalize();
  }

  function columnBase(p, angle) {
    const a = (angle * Math.PI) / 180;
    return p.ground - SIZES.column_sink_m * Math.cos(a) + (SIZES.lie_height_m - SIZES.lie_radius_m) * Math.sin(a);
  }

  function setColumn(mesh, i, p, angle, seconds, w) {
    const breath = (SIZES.breath_m / 2) * Math.sin((seconds * 2 * Math.PI) / SIZES.breath_s + p.n) * (angle / 90);
    w.q.setFromUnitVectors(w.up, columnAxis(p, angle, w.axis));
    w.size.set(1, p.length + SIZES.column_sink_m - SIZES.level_gap_m, 1);
    mesh.setMatrixAt(i, w.m.compose(w.at.set(p.x, columnBase(p, angle) + breath, p.z), w.q, w.size));
  }

  // A beam's two places. Down: beside and behind its span, along the slope of the grass. Across: level,
  // its top at the road's. (x, y, z) is its middle.
  function beamPlace(road, beam, groundAt) {
    const { x: ux, z: uz } = road.dir;
    const to = { x: (beam.from.x + beam.to.x) / 2, y: road.top - SIZES.beam_thick_m / 2, z: (beam.from.z + beam.to.z) / 2 };
    const x = to.x - uz * SIZES.beam_side_m - ux * SIZES.beam_back_m;
    const z = to.z + ux * SIZES.beam_side_m - uz * SIZES.beam_back_m;
    const half = SIZES.post_gap_m / 2;
    const wide = SIZES.beam_width_m / 2;
    const back = groundAt(x - ux * half, z - uz * half);
    const ahead = groundAt(x + ux * half, z + uz * half);
    const left = groundAt(x + uz * wide, z - ux * wide);
    const right = groundAt(x - uz * wide, z + ux * wide);
    const y = Math.max((back + ahead) / 2, groundAt(x, z)) + SIZES.beam_rest_m - SIZES.beam_thick_m / 2;
    const rise = to.y + SIZES.beam_over_m - y;
    return { from: { x, y, z }, to, rise, across: Math.hypot(SIZES.beam_side_m, SIZES.beam_back_m),
      yaw: Math.atan2(ux, uz), pitch: Math.atan2(ahead - back, 2 * half), roll: Math.atan2(right - left, 2 * wide) };
  }

  // At `slide` (0 to 1), at one even speed: straight up while it levels, then sideways and forward.
  // Writes the middle into `out` and returns how much of the slope is left.
  function beamAt(p, slide, out) {
    const gone = slide * (p.rise + p.across);
    const u = Math.min(1, gone / p.rise);
    const v = Math.max(0, (gone - p.rise) / p.across);
    out.set(p.from.x + (p.to.x - p.from.x) * v,
      v > 0 ? p.to.y + SIZES.beam_over_m * (1 - v) : p.from.y + p.rise * u,
      p.from.z + (p.to.z - p.from.z) * v);
    return 1 - u;
  }

  function setBeam(mesh, i, p, slide, w) {
    const tilt = beamAt(p, slide, w.at);
    w.q.setFromAxisAngle(w.up, p.yaw);
    w.q.multiply(w.turn.setFromAxisAngle(w.x, -p.pitch * tilt));
    w.q.multiply(w.turn.setFromAxisAngle(w.z, -p.roll * tilt));
    mesh.setMatrixAt(i, w.m.compose(w.at, w.q, w.size.set(1, 1, 1)));
  }

  // The stair's steps, its top and the ledge: drums that never move, each `deep` from its top down.
  function drumPlaces(road, groundAt) {
    const under = road.top - SIZES.level_gap_m;
    const drums = road.stair.steps.map((s) => ({ ...s, r: SIZES.stair_radius_m }));
    drums.push({ ...road.stair, topY: under, r: SIZES.stair_radius_m });
    if (road.ledge) drums.push({ ...road.ledge, topY: under, r: road.ledge.radius });
    for (const d of drums) d.deep = d.topY - groundAt(d.x, d.z) + SIZES.step_sink_m;
    return drums;
  }

  function setDrum(mesh, i, d, w) {
    w.q.setFromAxisAngle(w.up, 0);
    mesh.setMatrixAt(i, w.m.compose(w.at.set(d.x, d.topY, d.z), w.q, w.size.set(d.r, d.deep, d.r)));
  }

  // One sphere around every place the road's stones, beams and drums can take: balls {x, y, z, r} along
  // each one's way. three.js r128 looks only at a shape's own sphere, not at where its instances stand.
  function roadSphere(columns, beams, drums, w) {
    const balls = [];
    const ball = (x, y, z, r) => balls.push({ x, y, z, r });
    for (const p of columns) {
      const r = SIZES.column_radius_m + 0.15;
      const length = p.length + SIZES.column_sink_m;
      for (let angle = 0; angle <= 90; angle += 22.5) {
        const axis = columnAxis(p, angle, w.axis);
        const y = columnBase(p, angle);
        ball(p.x, y, p.z, r);
        ball(p.x + axis.x * length, y + axis.y * length, p.z + axis.z * length, r);
      }
    }
    for (const p of beams) {
      for (const slide of [0, p.rise / (p.rise + p.across), 1]) {
        const tilt = beamAt(p, slide, w.at);
        const half = SIZES.post_gap_m / 2;
        for (const end of [-half, half]) {
          ball(w.at.x + Math.sin(p.yaw) * end, w.at.y + Math.sin(p.pitch * tilt) * end, w.at.z + Math.cos(p.yaw) * end,
            SIZES.beam_width_m / 2 + 0.15);
        }
      }
    }
    for (const d of drums) {
      ball(d.x, d.topY, d.z, d.r);
      ball(d.x, d.topY - d.deep, d.z, d.r);
    }
    return around(balls);
  }

  function around(balls) {
    const middle = (k) => (Math.min(...balls.map((b) => b[k])) + Math.max(...balls.map((b) => b[k]))) / 2;
    const c = new THREE.Vector3(middle('x'), middle('y'), middle('z'));
    const radius = Math.max(...balls.map((b) => Math.hypot(b.x - c.x, b.y - c.y, b.z - c.z) + b.r));
    return new THREE.Sphere(c, radius);
  }

  // The same vertices (one copy on the graphics card) with a road's own sphere.
  function withSphere(geo, sphere) {
    const g = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'color']) g.setAttribute(name, geo.attributes[name]);
    g.boundingSphere = sphere;
    return g;
  }

  // A road's three meshes, and what `pose` needs to move them.
  function drawRoad(road, sleeping, shapes, groundAt, w) {
    const columns = road.stones.map((s) => columnPlace(road, s, groundAt));
    const beams = road.beams.map((b) => beamPlace(road, b, groundAt));
    const drums = drumPlaces(road, groundAt);
    const sphere = roadSphere(columns, beams, drums, w);
    const mesh = (kind, geo, count) => stoneMesh(`${road.name}/${kind}`, withSphere(geo, sphere), shapes.material, count);
    const found = (list, { group }) => list.find((k) => k.group === group);
    const drawn = {
      sphere,
      columns,
      beams,
      stones: road.stones.map((s) => found(sleeping.stones, s)),
      across: road.beams.map((b) => found(sleeping.beams, b)),
      stoneMesh: mesh('stones', shapes.column, columns.length),
      beamMesh: mesh('beams', shapes.beam, beams.length),
      stairMesh: mesh('stair', shapes.drum, drums.length),
    };
    drums.forEach((d, i) => setDrum(drawn.stairMesh, i, d, w));
    drawn.stoneStates = drawn.stones.map((s) => s.state);
    drawn.beamStates = drawn.across.map((b) => b.state);
    return drawn;
  }

  function writeStones(d, seconds, w) {
    for (let i = 0; i < d.stones.length; i++) setColumn(d.stoneMesh, i, d.columns[i], d.stones[i].angle, seconds, w);
    d.stoneMesh.instanceMatrix.needsUpdate = true;
  }

  function writeBeams(d, w) {
    for (let i = 0; i < d.across.length; i++) {
      const b = d.across[i];
      setBeam(d.beamMesh, i, d.beams[i], b.state === 'down' ? 0 : b.slide, w);
    }
    d.beamMesh.instanceMatrix.needsUpdate = true;
  }

  // Tells the game of each stone that has just woken. Returns whether any is rising, or changed since
  // the last call.
  function watchStones(d, onWake) {
    let moving = false;
    for (let i = 0; i < d.stones.length; i++) {
      const state = d.stones[i].state;
      const was = d.stoneStates[i];
      moving = moving || state === 'rising' || state !== was;
      if (was === 'asleep' && state !== 'asleep') onWake(d.columns[i].x, d.columns[i].ground, d.columns[i].z);
      d.stoneStates[i] = state;
    }
    return moving;
  }

  // The same for beams: tells the game, at both ends, of each that has just landed.
  function watchBeams(d, onLand) {
    let moving = false;
    for (let i = 0; i < d.across.length; i++) {
      const state = d.across[i].state;
      const was = d.beamStates[i];
      moving = moving || state === 'sliding' || state !== was;
      if (state === 'across' && was !== 'across') {
        const p = d.beams[i];
        const dx = Math.sin(p.yaw) * (SIZES.post_gap_m / 2);
        const dz = Math.cos(p.yaw) * (SIZES.post_gap_m / 2);
        const top = p.to.y + SIZES.beam_thick_m / 2;
        onLand(p.to.x - dx, top, p.to.z - dz);
        onLand(p.to.x + dx, top, p.to.z + dz);
      }
      d.beamStates[i] = state;
    }
    return moving;
  }

  function breathing(d) {
    for (let i = 0; i < d.stones.length; i++) {
      if (d.stones[i].state === 'asleep') return true;
    }
    return false;
  }

  // The obelisk is placed by each mesh's own position, so three.js leaves it out when out of sight.
  function obelisk(shapes, groundAt, w) {
    const y = groundAt(0, 0);
    const [base, shaft] = [['obelisk/base', shapes.obeliskBase], ['obelisk/shaft', shapes.obeliskShaft]].map(([name, geo]) => {
      const mesh = stoneMesh(name, geo, shapes.material, 1);
      mesh.setMatrixAt(0, w.m.makeTranslation(0, 0, 0));
      return mesh;
    });
    base.position.set(0, y, 0);
    shaft.position.set(0, y + SIZES.obelisk_foot_m, 0);
    shaft.rotation.set(0, 0, (SIZES.obelisk_tilt_deg * Math.PI) / 180); // toward -x, the player's left on arrival
    return [base, shaft];
  }

  /**
   * Draws the island's stones. `roads` is what `layOut` returned, `sleeping` what `createStones`
   * returned for them, `palette` the record's colours and `groundAt(x, z)` the land's height.
   * `onWake(x, y, z)` is called at the base of a stone as it starts to rise, and `onLand(x, y, z)` at
   * both ends of a beam as it lands. Returns { group, pose(seconds, camera, player) }: add `group` to the
   * scene, and call `pose` once a frame; `player` is { x, y, z }, the feet, or null in first person. It
   * moves only what moves or breathes in sight, opens the stones that would hide the player, and makes
   * no garbage.
   * Example: const ruins = createRuins({ roads, sleeping, palette, groundAt: heightAt, onWake, onLand });
   * scene.add(ruins.group); ruins.pose(time, camera, P);
   */
  function createRuins({ roads, sleeping, palette, groundAt, onWake, onLand }) {
    const feet = new THREE.Vector3();
    const shapes = makeShapes(palette, feet);
    const w = makeScratch();
    const group = new THREE.Group();
    const drawn = roads.map((road) => drawRoad(road, sleeping, shapes, groundAt, w));
    for (const d of drawn) {
      writeStones(d, 0, w);
      writeBeams(d, w);
      group.add(d.stoneMesh, d.beamMesh, d.stairMesh);
    }
    const dead = stoneMesh('dead-ruins', deadRuins(roads, shapes.ruins), shapes.material, 1);
    dead.setMatrixAt(0, w.m.makeTranslation(0, 0, 0));
    group.add(dead, ...obelisk(shapes, groundAt, w));
    const frustum = new THREE.Frustum();
    const view = new THREE.Matrix4();

    function pose(seconds, camera, player) {
      if (player) feet.set(player.x, player.y, player.z);
      else feet.y = 1e6; // no stone is above that, so none opens
      frustum.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      for (let i = 0; i < drawn.length; i++) {
        const d = drawn[i];
        const stonesMove = watchStones(d, onWake);
        if (watchBeams(d, onLand) || stonesMove) {
          writeStones(d, seconds, w);
          writeBeams(d, w);
        } else if (breathing(d) && frustum.intersectsSphere(d.sphere)) {
          writeStones(d, seconds, w);
        }
      }
    }

    return { group, pose };
  }

  /**
   * The foam of the sea current: thin curved lines on the water round the player, drifting toward
   * shore while the current pulls. Its material compiles to the bubbles' shader, so showing it for
   * the first time freezes nothing. step() makes no garbage.
   * Example: const foam = createFoam(Shaders.waterHeightAt); scene.add(foam.mesh);
   * foam.step(dt, time, P.x, P.z, P.seaPull, false);
   */
  function createFoam(waterHeightAt) {
    const geo = new THREE.PlaneGeometry(1, FOAM.width_m, 8, 1);
    const pos = geo.attributes.position.array;
    for (let i = 0; i < pos.length; i += 3) pos[i + 1] += FOAM.bend_m * (1 - 4 * pos[i] * pos[i]);
    geo.rotateX(-Math.PI / 2); // flat on the water, bulging toward local -z
    const mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: FOAM.opacity, depthWrite: false,
    }), FOAM.count);
    mesh.name = 'sea-foam';
    mesh.frustumCulled = false; // the lines follow the player, far from the mesh's own middle
    mesh.renderOrder = 1; // after the water, which would otherwise paint over it
    mesh.visible = false;
    const w = makeScratch();
    const tint = new THREE.Color(FOAM.colour);
    const lines = [];
    for (let i = 0; i < FOAM.count; i++) {
      lines.push({ x: 0, z: 0, length: 0, age: 0, left: 0 });
      mesh.setColorAt(i, tint);
    }

    function step(dt, time, px, pz, pull, fast) {
      const pulling = pull > RULES.pull_felt;
      if (!pulling && !mesh.visible) return; // nothing to draw: no matrices to rewrite or upload
      const most = fast ? FOAM.count / 2 : FOAM.count;
      const speed = pull + FOAM.drift;
      let alive = false;
      for (let i = 0; i < FOAM.count; i++) {
        const l = lines[i];
        const wanted = pulling && i < most;
        if (l.left <= 0 && wanted) {
          const angle = Math.random() * Math.PI * 2;
          const away = FOAM.near_m + Math.random() * (FOAM.far_m - FOAM.near_m);
          l.x = px + Math.cos(angle) * away;
          l.z = pz + Math.sin(angle) * away;
          l.length = FOAM.short_m + Math.random() * (FOAM.long_m - FOAM.short_m);
          l.age = 0;
          l.left = FOAM.life_s * (0.7 + Math.random() * 0.6);
        }
        let size = 0;
        if (l.left > 0) {
          const r = Math.hypot(l.x, l.z);
          l.age += dt;
          // shrinks away before it would cross the edge, and soon once nothing wants it
          l.left = Math.min(l.left - dt, (r - RULES.sea_edge_m) / speed - dt, wanted ? Infinity : FOAM.shrink_s);
          if (l.left > 0) {
            l.x -= (l.x / r) * speed * dt;
            l.z -= (l.z / r) * speed * dt;
            size = Math.min(1, l.age / FOAM.grow_s, l.left / FOAM.shrink_s);
            alive = true;
          }
        }
        w.q.setFromAxisAngle(w.up, Math.atan2(l.x, l.z)); // along the shore
        w.at.set(l.x, waterHeightAt(l.x, l.z, time) + FOAM.lift_m, l.z);
        mesh.setMatrixAt(i, w.m.compose(w.at, w.q, w.size.set(l.length * size, 1, size)));
      }
      mesh.visible = alive;
      mesh.instanceMatrix.needsUpdate = true;
    }

    return { mesh, step };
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
      record.terrain.landmarks = [...layOut(groundAt).flatMap((road) => road.landmarks), obeliskMark(groundAt)];
    }
  }

  return Object.freeze({ ROADS, GRASS_TOTEMS, RULES, layOut, createStones, createRuins, createFoam });
})();
