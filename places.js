// ============================================================
// places.js - the shipped place records: the hub and Sunlit Ruins
// (story 129; GDD world-definition.md, sunlit-ruins.md, sanctuary-hub-gates.md).
// Classic script: defines the global PLACES only. Plain data: no functions, no logic.
// game.js passes it to WorldDef.boot when the page starts.
// ============================================================

const PLACES = [
  {
    id: 'hub',
    kind: 'hub',
    name: 'Star Sanctuary',
    subtitle: 'Ancient Hilltop of the First Lantern',
    built: true,
    key: '8B',
    palette: { ground: 0x5c8438, stone: 0x7c7063, foliage: 0x2b552e, water: 0x183c4c, path: 0xb69c72, accent: 0xffcf64 },
    sky: {
      night: { top: 0x050918, middle: 0x0d1732, horizon: 0x1a284a, sun: 0x7ea6e4, hemi: 0x2e4875 },
      dawn: { top: 0x1c356e, middle: 0x745882, horizon: 0xdf8f6b, sun: 0xffac60, hemi: 0x9e8eb0 },
      day: { top: 0x3680cc, middle: 0x78b8e2, horizon: 0xc4e2ec, sun: 0xfff1cc, hemi: 0xa6d2f2 },
      moon: 0x9abcf5,
      curve: { top: 1, middle: 1, horizon: 1 },
    },
    fog: {
      curve: 1,
      high: { nearBase: 42, nearOpen: 10, farBase: 124, farOpen: 46 },
      balanced: { nearBase: 42, nearOpen: 10, farBase: 124, farOpen: 46 },
      fast: { nearBase: 26, nearOpen: 6, farBase: 78, farOpen: 20 },
    },
    motif: ['lantern-ring'],
    terrain: {
      generator: 'archipelago-v1',
      spawn: { x: 0, z: 2.5 },
      // The solid shapes of the buildings regions.js draws: keep the positions in step with its meshes.
      landmarks: [
        { id: 'star-sanctuary', x: 0, z: 0, clear: 12, grassClear: 7.8, colliders: [
          // dais
          { dx: 0, dz: 0, r: 7.35, top: 0.07, standable: true, pad: true },
          { dx: 0, dz: 0, r: 4.65, top: 0.1, standable: true, pad: true },
          // north arch posts
          { dx: -3.6, dz: -7.8, r: 0.68, top: 5.07, standable: true },
          { dx: 3.6, dz: -7.8, r: 0.68, top: 5.07, standable: true },
          // lantern pedestals
          { dx: -4.8, dz: -11, r: 0.85, top: 1.55, base: 'own', standable: true },
          { dx: 4.8, dz: -11, r: 0.85, top: 1.55, base: 'own', standable: true },
        ] },
        { id: 'ruins-gate', x: 50, z: -6, clear: 0.68, colliders: [
          { dx: 0, dz: -3.1, r: 0.68, top: 4, standable: true },
          { dx: 0, dz: 3.1, r: 0.68, top: 4, standable: true },
        ] },
        { id: 'sun-dial-obelisk', x: 70, z: -10, clear: 9, grassClear: 3.6, colliders: [
          // colonnade
          { dx: -16, dz: -4, r: 0.68, top: 5.27, base: 'own', standable: true },
          { dx: -16, dz: 8, r: 0.68, top: 3.87, base: 'own', standable: true },
          { dx: -10, dz: -5, r: 0.68, top: 5.87, base: 'own', standable: true },
          { dx: -10, dz: 7, r: 0.68, top: 5.47, base: 'own', standable: true },
          { dx: -4, dz: -8, r: 0.68, top: 6.27, base: 'own', standable: true },
          { dx: -4, dz: 8, r: 0.68, top: 3.07, base: 'own', standable: true },
          { dx: 4, dz: -7, r: 0.68, top: 5.47, base: 'own', standable: true },
          { dx: 4, dz: 7, r: 0.68, top: 5.87, base: 'own', standable: true },
          // obelisk
          { dx: 0, dz: 0, r: 3.6, top: 0.85, standable: true },
          { dx: 0, dz: 0, r: 1.35, top: 14.2 },
        ] },
        { id: 'great-tree', x: 62, z: -78, clear: 10, grassClear: 3.4, colliders: [
          // roots
          { dx: 2.030014, dz: 1.543225, r: 1.15, top: 8.6 },
          { dx: -1.96409, dz: 1.6263, r: 1.15, top: 8.6 },
          { dx: -1.936468, dz: -1.659094, r: 1.15, top: 8.6 },
          { dx: 2.055674, dz: -1.508875, r: 1.15, top: 8.6 },
          // waypoints
          { dx: -9.5, dz: 5.5, r: 0.68, top: 2.8, base: 'own', standable: true },
          { dx: 3.5, dz: 11.5, r: 0.68, top: 2.8, base: 'own', standable: true },
        ] },
        { id: 'wooden-pier', x: 36, z: 60, clear: 1.85, colliders: [
          // deck, over the water
          { dx: 0, dz: 0, r: 1.85, topY: 1.15, standable: true },
          { dx: -2, dz: 3.2, r: 1.85, topY: 1.15, standable: true },
          { dx: -4, dz: 6.4, r: 1.85, topY: 1.15, standable: true },
          { dx: -6, dz: 9.6, r: 1.85, topY: 1.15, standable: true },
          { dx: -8, dz: 12.8, r: 1.85, topY: 1.15, standable: true },
          { dx: -10, dz: 16, r: 1.85, topY: 1.15, standable: true },
        ] },
        { id: 'tidecallers-arch', x: 64, z: 70, clear: 9, grassClear: 4.4, colliders: [
          // base, arch posts, pearl pedestal
          { dx: 0, dz: 0, r: 4.4, top: 0.7, standable: true },
          { dx: -3, dz: -1.2, r: 0.68, top: 6.07, standable: true },
          { dx: 3, dz: 1.2, r: 0.68, top: 6.07, standable: true },
          { dx: 0, dz: 0, r: 0.85, top: 2, standable: true },
        ] },
        { id: 'canyon-arch', x: -66, z: -14, clear: 2.3, colliders: [
          { dx: 0, dz: -9.5, r: 2.3, top: 11 },
          { dx: 0, dz: 9.5, r: 2.3, top: 11 },
        ] },
        { id: 'sun-gate', x: -86, z: -14, clear: 10, colliders: [
          // posts
          { dx: -2, dz: -5.5, r: 1.45, top: 9.4 },
          { dx: -2, dz: 5.5, r: 1.45, top: 9.4 },
          // palms
          { dx: 7.5, dz: -5.8, r: 0.52, top: 6.02, base: 'own' },
          { dx: 16.4, dz: -4.5, r: 0.52, top: 5.67, base: 'own' },
          { dx: 5.2, dz: 4.8, r: 0.52, top: 6.16, base: 'own' },
          { dx: 16, dz: 5, r: 0.52, top: 5.53, base: 'own' },
          // willows
          { dx: 13, dz: -5.8, r: 0.62, top: 4.84, base: 'own' },
          { dx: 11.8, dz: 5.8, r: 0.62, top: 4.675, base: 'own' },
          { dx: 4.8, dz: -4.6, r: 0.62, top: 5.005, base: 'own' },
        ] },
        { id: 'summit-star-spire', x: -68, z: -88, clear: 10, colliders: [
          // stairs
          { dx: 8, dz: 12, r: 2, top: 0.4, base: 'own', standable: true },
          { dx: 6.75, dz: 10.25, r: 2, top: 0.4, base: 'own', standable: true },
          { dx: 5.5, dz: 8.5, r: 2, top: 0.4, base: 'own', standable: true },
          { dx: 4.25, dz: 6.75, r: 2, top: 0.4, base: 'own', standable: true },
          { dx: 3, dz: 5, r: 2, top: 0.4, base: 'own', standable: true },
          // waypoint pillars
          { dx: 13.5, dz: 12.5, r: 0.68, top: 3.1, base: 'own', standable: true },
          { dx: 4.5, dz: 17.5, r: 0.68, top: 2.7, base: 'own', standable: true },
          { dx: 6.2, dz: 3.8, r: 0.68, top: 4.8, base: 'own', standable: true },
          { dx: -5, dz: 6, r: 0.68, top: 5, base: 'own', standable: true },
          // spire
          { dx: 0, dz: 0, r: 4.8, top: 0.95, standable: true },
          { dx: 0, dz: 0, r: 1.5, top: 17.4 },
        ] },
        { id: 'sunken-star-temple', x: -14, z: 94, clear: 11.2, colliders: [
          // coral arch posts
          { dx: -5.5, dz: -32, r: 0.68, top: 6.87, base: 'own', standable: true },
          { dx: 5.5, dz: -32, r: 0.68, top: 6.87, base: 'own', standable: true },
          { dx: -5.5, dz: -26, r: 0.68, top: 6.87, base: 'own', standable: true },
          { dx: 5.5, dz: -26, r: 0.68, top: 6.87, base: 'own', standable: true },
          { dx: -5.5, dz: -20, r: 0.68, top: 6.87, base: 'own', standable: true },
          { dx: 5.5, dz: -20, r: 0.68, top: 6.87, base: 'own', standable: true },
          { dx: -5.5, dz: -14, r: 0.68, top: 6.87, base: 'own', standable: true },
          { dx: 5.5, dz: -14, r: 0.68, top: 6.87, base: 'own', standable: true },
          { dx: -5.5, dz: -8, r: 0.68, top: 6.87, base: 'own', standable: true },
          { dx: 5.5, dz: -8, r: 0.68, top: 6.87, base: 'own', standable: true },
          // broken columns
          { dx: -10, dz: -22, r: 0.68, top: 3.1, base: 'own', standable: true },
          { dx: 10, dz: -18, r: 0.68, top: 2.6, base: 'own', standable: true },
          { dx: -11, dz: -10, r: 0.68, top: 3.4, base: 'own', standable: true },
          { dx: 11, dz: -6, r: 0.68, top: 2.9, base: 'own', standable: true },
          // terraces
          { dx: 0, dz: 0, r: 11.2, top: 1.05, standable: true },
          { dx: 0, dz: 0, r: 8.4, top: 2.15, standable: true },
          { dx: 0, dz: 0, r: 5.8, top: 3.15, standable: true },
          // altar
          { dx: 0, dz: 3.6, r: 0.92, top: 4.6, standable: true },
          // ringed columns
          { dx: 7.2, dz: 0, r: 0.62, top: 7.8, standable: true },
          { dx: 5.09117, dz: 5.09117, r: 0.62, top: 7.8, standable: true },
          { dx: 0, dz: 7.2, r: 0.62, top: 7.8, standable: true },
          { dx: -5.09117, dz: 5.09117, r: 0.62, top: 7.8, standable: true },
          { dx: -7.2, dz: 0, r: 0.62, top: 7.8, standable: true },
          { dx: -5.09117, dz: -5.09117, r: 0.62, top: 7.8, standable: true },
          { dx: 0, dz: -7.2, r: 0.62, top: 7.8, standable: true },
          { dx: 5.09117, dz: -5.09117, r: 0.62, top: 7.8, standable: true },
        ] },
        // secret shrines
        { id: 'ruins-alcove', x: 82, z: 4, clear: 0.95, colliders: [{ dx: 0, dz: 0, r: 0.95, top: 1.52, standable: true }] },
        { id: 'forest-glade', x: 78, z: -94, clear: 0.95, colliders: [{ dx: 0, dz: 0, r: 0.95, top: 1.52, standable: true }] },
        { id: 'coast-grotto', x: 74, z: 52, clear: 0.95, colliders: [{ dx: 0, dz: 0, r: 0.95, top: 1.52, standable: true }] },
        { id: 'canyon-crown', x: -98, z: -28, clear: 0.95, colliders: [{ dx: 0, dz: 0, r: 0.95, top: 1.52, standable: true }] },
        { id: 'frost-tarn', x: -48, z: -78, clear: 0.95, colliders: [{ dx: 0, dz: 0, r: 0.95, top: 1.52, standable: true }] },
        { id: 'sunken-vault', x: -32, z: 92, clear: 0.95, colliders: [{ dx: 0, dz: 0, r: 0.95, top: 1.52, standable: true }] },
        // the Sunlit Ruins gate's posts, drawn by hub.js; the doorway between them is open ground
        { id: 'sunlit-gate', x: 26.6, z: 2.3, clear: 0.55, colliders: [
          { dx: -1.02, dz: 1.66, r: 0.55, top: 4.2, standable: true },
          { dx: 1.02, dz: -1.66, r: 0.55, top: 4.2, standable: true },
        ] },
      ],
      // Scenic winding dirt footpaths radiating from Star Sanctuary (0, 0)
      trails: [
        // East -> Sunlit Ruins
        [[0, 0], [18, -2], [38, -5], [56, -8], [70, -10]],
        // North-East -> Whispering Deep Forest
        [[0, 0], [18, -18], [36, -40], [50, -60], [62, -78]],
        // South-East -> Twilight Basalt Coast Cove, Pier & Tidecaller's Headland
        [[0, 0], [18, 16], [34, 38], [43, 56], [54, 62], [64, 70]],
        // Short spur to the weathered Lake Hylia wooden pier
        [[43, 56], [39, 60]],
        // South -> Sunken Bay sandy beach entry
        [[0, 0], [-4, 16], [-10, 32], [-12, 42]],
        // West -> Canyon Oasis arch & spring
        [[0, 0], [-22, -4], [-46, -9], [-66, -14], [-86, -14]],
        // North-West -> Frostpeak walkable alpine ascent
        [[0, 0], [-18, -22], [-38, -46], [-56, -68], [-68, -88]],
        // Short side path from the east path to the Sunlit Ruins gate
        [[19.5, -1.8], [23.2, 0.2], [26.6, 2.3]],
      ],
    },
    gates: [
      { world: 'sunlit-ruins', landmark: 'sunlit-gate', x: 26.6, z: 2.3, spoke: [[7.6, 0.8], [13.5, -0.5], [19.5, -1.8], [23.2, 0.2], [26.6, 2.3]] },
    ],
  },
  {
    id: 'sunlit-ruins',
    kind: 'world',
    name: 'Sunlit Ruins',
    subtitle: 'Meadow Colonnades & Sun-Dial Obelisk',
    built: false,
    opensAfter: null,
    key: '9B',
    palette: { ground: 0x5c8438, stone: 0x7c7063, foliage: 0x2b552e, water: 0x183c4c, path: 0xb69c72, accent: 0x9abcf5 },
    sky: {
      night: { top: 0x050918, middle: 0x0d1732, horizon: 0x1a284a, sun: 0x7ea6e4, hemi: 0x2e4875 },
      dawn: { top: 0x1c356e, middle: 0x745882, horizon: 0xdf8f6b, sun: 0xffac60, hemi: 0x9e8eb0 },
      day: { top: 0x3680cc, middle: 0x78b8e2, horizon: 0xc4e2ec, sun: 0xfff1cc, hemi: 0xa6d2f2 },
      moon: 0x9abcf5,
      curve: { top: 1.5, middle: 1.0, horizon: 0.8 },
    },
    fog: {
      curve: 1,
      high: { nearBase: 42, nearOpen: 10, farBase: 124, farOpen: 46 },
      balanced: { nearBase: 42, nearOpen: 10, farBase: 124, farOpen: 46 },
      fast: { nearBase: 26, nearOpen: 6, farBase: 78, farOpen: 20 },
    },
    motif: ['colonnade', 'obelisk'],
    terrain: {
      generator: 'meadow-isle-v1', // sunlit-ruins.js
      params: { radius: 200, avenue: 180, land: 4.5, hills: 2.5, wobble: 8, sea: 9, flat: 14 },
      spawn: { x: 0, z: 166 },
      // sunlit-ruins.js replaces this list with the stone roads' when the game starts
      landmarks: [
        { id: 'first-stone', x: -4, z: 150, clear: 3.5 },
      ],
      // dirt paths from the avenue to every stair and every totem on the grass (at most 64 pieces)
      trails: [
        [[0, 174], [0, 0]], // the avenue, from behind arrival to the middle
        [[0, 10], [9, 0], [0, -10], [-9, 0], [0, 10]], // round the obelisk
        [[0, 158], [-9, 156], [-14.8, 150.6]], // first-stone
        [[0, 137], [7, 133], [14, 132]], // first-light
        [[0, 134], [-8, 132.5], [-14, 129]], // colonnade-walk
        [[0, 106], [20, 100], [39, 98.5]], // garden-walk
        [[0, 98], [-22, 90], [-41.5, 89.8]], // south-walk
        [[0, 72], [34, 65], [68, 53], [96, 46], [114, 38], [131.5, 39]], // grove, then cliff-walk
        [[0, 60], [-28, 52], [-60, 38], [-91.4, 34.4]], // hidden-road
        [[-60, 38], [-82, 62], [-106, 82], [-124, 88]], // west-shore
        [[9, 0], [15, 10], [22, 15.2]], // east-arcade
        [[-9, 0], [-17, -7], [-25, -8]], // west-arcade
        [[-17, -7], [-40, -22], [-74, -32], [-97, -42], [-109.5, -51.5]], // star-walk
        [[0, -10], [4, -28], [17, -50]], // high-road
        [[4, -28], [-5, -40], [-17, -54]], // long-road
        [[-5, -40], [0, -78], [-3, -114], [4, -156]], // north-point
        [[-3, -114], [-34, -108], [-68, -118], [-85, -127], [-83, -133.5]], // lost-road
        [[9, 0], [30, -16], [54, -20], [76, -28]], // middle-field
        [[76, -28], [98, -23], [118.5, -29]], // shore-road
        [[76, -28], [90, -62], [90, -98.8]], // moon-road
      ],
    },
    totems: { total: 16 },
    mechanic: { verb: 'wake-stone', params: { wake_rise_s: 1.0, beam_slide_s: 0.6 }, introAt: 'first-stone' },
  },
];
