// ============================================================
// places.js - the shipped place records: the hub and Sunlit Ruins
// (story 129; GDD world-definition.md, sunlit-ruins.md, sanctuary-hub-gates.md).
// Classic script: defines the global PLACES only. Plain data: no functions, no logic.
// Not in index.html yet; story 130 loads it and calls WorldDef.boot.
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
    terrain: { generator: 'archipelago-v1', spawn: { x: 0, z: 2.5 } },
    gates: [
      { world: 'sunlit-ruins', x: 25.4, z: -3.1, spoke: [[7.6, 0.8], [13.5, -0.5], [19.5, -1.8], [25.4, -3.1]] },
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
    mechanic: { verb: 'wake-stone', params: { wake_rise_s: 1.0, beam_slide_s: 0.6 }, introAt: 'first-stone' },
  },
];
