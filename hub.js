'use strict';
// Sanctuary hub & gates, Rules 4, 5 and 9, F1, F2, F5, Visual requirements
// (design/gdd/sanctuary-hub-gates.md). Stories 023, 024, 037 (state), 034 (gate data check),
// 066 (gate meshes) and 067 (gate labels).
// THREE is touched only inside functions, so the state functions load without it.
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

  /** Rule 5: the plain words for the gate of `worldId`, never drawn on screen. Arguments as in gateState. */
  function gateLabel(worldId, records, totems, failedWorlds, rest, cooldownS) {
    const state = gateState(worldId, records, totems, failedWorlds, rest, cooldownS);
    const w = records.find((r) => r.id === worldId);
    if (state === 'open') return `Open. ${w.name}.`;
    if (state === 'lit') return `Lit. ${w.name}, all stars found.`;
    if (state === 'sealed') {
      const pre = records.find((r) => r.id === w.opensAfter);
      const { total, filled } = pipsFor(pre, totems);
      return total ? `Sealed. Light ${pre.name} first, ${filled} of ${total}.` : 'Sealed. Not ready yet.';
    }
    // A world that failed the start check is kept as not built, and its name may be bad.
    return typeof w.name === 'string' && w.name ? `${w.name}. Not ready yet.` : 'Not ready yet.';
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

  // ---------- Story 034: which gate entries stand (Edge Cases: Gate data) ----------

  /** Gate placement limits, in metres: the design's plaza_r, hub_gate_max_m, ring and gate_rearm_margin_m. */
  const GATE_LIMITS = Object.freeze({
    plazaR: 7.6, hubGateMaxM: 40, ring: 2, ringMin: 1.5, ringMax: 4, gateRearmMarginM: 1, spokeStepMaxM: 8,
  });

  const SLACK = 1e-9; // decimal metres do not subtract exactly; a distance on a limit is valid

  /**
   * Judges the hub's gate `entries`. `records` are the place records (only kind 'world' count; `built`
   * is the effective flag), `spawn` is { x, z }, `isDry(x, z)` says if a ring centre is dry ground.
   * Returns { kept, dropped, rejected }: `kept` holds the good entries in order; `dropped` and
   * `rejected` hold { world, message } per bad one, `rejected` when its world is built (the hub
   * cannot load). Changes nothing.
   */
  function validateGates(entries, records, spawn, isDry) {
    if (!Array.isArray(entries)) return { kept: [], dropped: [], rejected: [{ world: null, message: 'gates must be a list' }] };
    const worldOf = (g) => (g && typeof g.world === 'string' ? g.world : null);
    const recordOf = (g) => records.find((r) => r.kind === 'world' && worldOf(g) !== null && r.id === worldOf(g));
    const ringOf = (g) => (g.ring === undefined ? GATE_LIMITS.ring : g.ring);
    const show = (v) => (typeof v === 'string' ? JSON.stringify(v) : v !== null && typeof v === 'object' ? 'an object' : String(v));
    const isPoint = (p) => Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]);

    function spokeFault(spoke) {
      if (!Array.isArray(spoke) || spoke.length < 2) return 'spoke needs at least 2 points';
      for (let i = 0; i < spoke.length; i++) { // not every(): it skips holes
        if (!isPoint(spoke[i])) return `spoke point ${i} must be a pair of finite numbers`;
        if (i === 0) continue;
        const step = Math.hypot(spoke[i][0] - spoke[i - 1][0], spoke[i][1] - spoke[i - 1][1]);
        if (!(step <= GATE_LIMITS.spokeStepMaxM + SLACK)) {
          return `spoke points ${i - 1} and ${i} are ${step.toFixed(3)} m apart, at most ${GATE_LIMITS.spokeStepMaxM}`;
        }
      }
      return null;
    }

    // The first fault of one entry on its own, or null.
    function fault(g) {
      if (!recordOf(g)) return 'names no world record';
      if (entries.filter((e) => worldOf(e) === g.world).length > 1) return 'the world is listed more than once';
      for (const k of ['x', 'z']) if (!Number.isFinite(g[k])) return `${k} must be a finite number, found ${show(g[k])}`;
      const ring = ringOf(g);
      if (!(Number.isFinite(ring) && ring >= GATE_LIMITS.ringMin && ring <= GATE_LIMITS.ringMax)) {
        return `ring must be a number from ${GATE_LIMITS.ringMin} to ${GATE_LIMITS.ringMax}, found ${show(ring)}`;
      }
      const d = Math.hypot(g.x - spawn.x, g.z - spawn.z);
      const min = GATE_LIMITS.plazaR + ring;
      if (!(d >= min - SLACK && d <= GATE_LIMITS.hubGateMaxM + SLACK)) {
        return `${d.toFixed(3)} m from spawn, must be from ${min} to ${GATE_LIMITS.hubGateMaxM}`;
      }
      return spokeFault(g.spoke) || (isDry(g.x, g.z) ? null : `ring centre ${g.x}, ${g.z} is not dry ground`);
    }

    const bad = new Map(); // entry index -> reason
    const good = [];
    entries.forEach((g, i) => {
      const why = fault(g);
      if (why) bad.set(i, why);
      else good.push(i);
    });
    // Every pair of good entries is judged before anything is dropped, so list order never matters.
    for (let a = 0; a < good.length; a++) {
      for (let b = a + 1; b < good.length; b++) {
        const g = entries[good[a]];
        const h = entries[good[b]];
        const d = Math.hypot(g.x - h.x, g.z - h.z);
        const need = ringOf(g) + ringOf(h) + 2 * GATE_LIMITS.gateRearmMarginM;
        if (d >= need - SLACK) continue;
        const gBuilt = recordOf(g).built === true;
        const hBuilt = recordOf(h).built === true;
        const near = (other) => `${d.toFixed(3)} m from the gate for "${other.world}", needs at least ${need}`;
        // One built, one not: only the unbuilt one goes.
        if (!gBuilt || hBuilt) bad.set(good[a], near(h));
        if (!hBuilt || gBuilt) bad.set(good[b], near(g));
      }
    }

    const kept = [];
    const dropped = [];
    const rejected = [];
    entries.forEach((g, i) => {
      if (!bad.has(i)) return kept.push(g);
      const world = worldOf(g);
      const record = recordOf(g);
      const name = world === null ? `entry ${i}` : `for "${world}"`;
      (record && record.built === true ? rejected : dropped).push({ world, message: `gate ${name}: ${bad.get(i)}` });
    });
    return { kept, dropped, rejected };
  }

  // ---------- Story 066: how the gates look ----------

  /** Emblem emissive intensity per look. A Resting gate warms from `comingSoon` to its normal value. */
  const LOOK_BRIGHTNESS = Object.freeze({ comingSoon: 0.18, sealed: 0.75, open: 0.75, lit: 1.1 });

  /** Metres, gate-local: the posts stand at x = ±postX. The hub's colliders in places.js match. */
  const GATE_SHAPE = Object.freeze({ postX: 1.95, postWidth: 0.78 });

  const SINK = 0.3; // posts and door reach into the ground, so uneven land shows no gap
  const POST_H = 3.3;
  const CAP_H = 0.28;
  const BEAM_W = 5.4;
  const BEAM_H = 0.62;
  const BEAM_D = 0.95;
  const BEAM_Y = POST_H + CAP_H; // beam underside, and the top of the door
  const SEAM = 0.1; // the groove between the closed leaves
  const LEAF_D = 0.24;
  const HINGE_X = GATE_SHAPE.postX - GATE_SHAPE.postWidth / 2;
  const LEAF_W = HINGE_X - SEAM / 2;
  const OPEN_ANGLE = 1.75; // radians: swung back past square, clear of the doorway
  const PIP_STEP = 0.55;

  /**
   * Emblem brightness of a gate in `state`. `normalState` and `rest` (seconds) count only while
   * Resting: a missing, negative or NaN rest is 0.
   */
  function emblemBrightness(state, normalState, rest, cooldownS = 60) {
    if (state !== 'resting') return LOOK_BRIGHTNESS[state];
    const share = rest > 0 ? Math.min(rest / cooldownS, 1) : 0;
    const from = LOOK_BRIGHTNESS.comingSoon;
    return from + (LOOK_BRIGHTNESS[normalState] - from) * share;
  }

  /** rotation.y that turns a gate's front (local +z) back along the last step of its spoke. */
  function gateYaw(spoke) {
    const [ax, az] = spoke[spoke.length - 2];
    const [bx, bz] = spoke[spoke.length - 1];
    return Math.atan2(ax - bx, az - bz);
  }

  // One geometry from many (position, normal, uv), so one draw call.
  function merge(parts) {
    const flat = parts.map((g) => (g.index ? g.toNonIndexed() : g));
    const out = new THREE.BufferGeometry();
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]]) {
      const data = new Float32Array(flat.reduce((n, g) => n + g.attributes[name].array.length, 0));
      let at = 0;
      for (const g of flat) {
        data.set(g.attributes[name].array, at);
        at += g.attributes[name].array.length;
      }
      out.setAttribute(name, new THREE.BufferAttribute(data, size));
    }
    return out;
  }

  // Metres per repeat of the stone picture. Circles are carved into it: from a block's middle, 2.7 m
  // leaves 0.39 m clear each way, just enough for a post.
  const STONE_M = 2.7;

  // A stone block centred at (x, y, z). UVs in metres from its middle, so every face shows
  // courses at one scale instead of one stretched picture.
  function block(w, h, d, x, y, z) {
    const g = new THREE.BoxGeometry(w, h, d);
    const { position: p, normal: n, uv } = g.attributes;
    for (let i = 0; i < p.count; i++) {
      const side = Math.abs(n.getX(i)) > 0.5;
      const flatTop = Math.abs(n.getY(i)) > 0.5;
      uv.setXY(i, (side ? p.getZ(i) : p.getX(i)) / STONE_M, (flatTop ? p.getZ(i) : p.getY(i)) / STONE_M);
    }
    return g.translate(x, y, z);
  }

  // Standard material, colours converted as regions.js makeMat does.
  function standard(opts) {
    const m = new THREE.MeshStandardMaterial(opts);
    m.color.convertSRGBToLinear();
    m.emissive.convertSRGBToLinear();
    return m;
  }

  function stone(sets, color) {
    const opts = { color, roughness: 0.86, metalness: 0.04 };
    for (const k of ['map', 'normalMap', 'roughnessMap']) if (sets.stone && sets.stone[k]) opts[k] = sets.stone[k];
    return standard(opts);
  }

  // Half sun: a bar, a half ring on it, a pointer and five rays. `y` is the beam's top.
  function halfSun(y) {
    const hub = y + 0.14;
    const parts = [
      new THREE.BoxGeometry(1.9, 0.14, 0.26).translate(0, y + 0.07, 0),
      new THREE.TorusGeometry(0.85, 0.07, 6, 24, Math.PI).translate(0, hub, 0),
      new THREE.ConeGeometry(0.2, 0.72, 4).translate(0, hub + 0.36, 0),
    ];
    for (let deg = 30; deg <= 150; deg += 30) {
      const a = (deg * Math.PI) / 180;
      parts.push(new THREE.BoxGeometry(0.09, 0.24, 0.2).rotateZ(a - Math.PI / 2)
        .translate(Math.cos(a) * 1.06, hub + Math.sin(a) * 1.06, 0));
    }
    return parts;
  }

  const EMBLEMS = new Map([['colonnade', halfSun]]); // by motif id
  const diamond = (y) => [new THREE.OctahedronGeometry(0.6).translate(0, y + 0.6, 0)];

  // A world whose record failed the start check keeps its gate (Coming soon), so its fields may be bad.
  const accentOf = (r) => (r && r.palette && r.palette.accent) || 0xffffff;

  function emblemMesh(motif, accent) {
    const key = Array.isArray(motif) && motif.find((m) => EMBLEMS.has(m));
    const material = standard({ color: 0x46536e, emissive: accent, roughness: 0.7, metalness: 0 });
    return new THREE.Mesh(merge((EMBLEMS.get(key) || diamond)(BEAM_Y + BEAM_H)), material);
  }

  // Where pip i of `total` sits, and its size: a row on the beam, or a circle on the door.
  function pipSpot(kind, total, i) {
    if (kind === 'ring') {
      const r = 1.15;
      const a = (i / total) * Math.PI * 2; // from the top, clockwise
      const scale = Math.min(1, (Math.PI * 2 * r) / (total * 0.5));
      return { x: Math.sin(a) * r, y: 1.8 + Math.cos(a) * r, z: LEAF_D / 2 + 0.05, scale };
    }
    const scale = Math.min(1, (BEAM_W - 0.2) / ((total - 1) * PIP_STEP + 0.4));
    return { x: (i - (total - 1) / 2) * PIP_STEP * scale, y: BEAM_Y + BEAM_H / 2, z: BEAM_D / 2 + 0.05, scale };
  }

  // All the marks in two meshes, lit and unlit; the draw range picks which of each shows.
  function pipMeshes(pre, accent) {
    const { kind, total } = pipsFor(pre, {});
    if (!total) return null;
    const make = (shape, material) => {
      const geo = merge(Array.from({ length: total }, (_, i) => {
        const s = pipSpot(kind, total, i);
        return shape().scale(s.scale, s.scale, s.scale).translate(s.x, s.y, s.z);
      }));
      const mesh = new THREE.Mesh(geo, material);
      mesh.userData.perMark = geo.attributes.position.count / total;
      return mesh;
    };
    return {
      total,
      onDoor: kind === 'ring',
      lit: make(() => new THREE.OctahedronGeometry(0.2),
        standard({ color: accent, emissive: accent, emissiveIntensity: 1.1, roughness: 0.5, metalness: 0 })),
      unlit: make(() => new THREE.TorusGeometry(0.155, 0.045, 6, 14),
        standard({ color: 0x1c2030, roughness: 0.9, metalness: 0 })),
    };
  }

  function buildGate(entry, view, records, sets, createGlow) {
    const accent = accentOf(records.find((r) => r.id === entry.world));
    const group = new THREE.Group();
    const add = (mesh, shadows) => {
      if (shadows) mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
      return mesh;
    };

    const parts = [block(BEAM_W, BEAM_H, BEAM_D, 0, BEAM_Y + BEAM_H / 2, 0)];
    for (const x of [-GATE_SHAPE.postX, GATE_SHAPE.postX]) {
      const w = GATE_SHAPE.postWidth;
      parts.push(
        block(w, POST_H + SINK, w, x, (POST_H - SINK) / 2, 0),
        block(1.05, 0.35 + SINK, 1.05, x, (0.35 - SINK) / 2, 0),
        block(1.05, CAP_H, 1.05, x, POST_H + CAP_H / 2, 0));
    }
    const stoneMesh = add(new THREE.Mesh(merge(parts), stone(sets, 0xc9c4b8)), true);

    const doorMat = stone(sets, 0x8d939c); // cooler and darker than the frame, so the door stands out from it
    // Each leaf's origin is its hinge, so opening is one rotation.
    const leaves = [1, -1].map((side) => {
      const h = BEAM_Y + SINK;
      const y = (BEAM_Y - SINK) / 2;
      // Each leaf shows the whole stone picture, twice over its height: a pair of carved doors. In
      // metres, as block does, the courses run across both leaves and it reads as a wall.
      const slab = new THREE.BoxGeometry(LEAF_W, h, LEAF_D).translate((side * LEAF_W) / 2, y, 0);
      const { uv } = slab.attributes;
      for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * 2);
      const slabs = [slab];
      // One leaf carries a thin lip behind the seam, so the land behind never shows through it.
      if (side === 1) slabs.push(block(SEAM, h, 0.04, LEAF_W + SEAM / 2, y, 0.02 - LEAF_D / 2));
      const leaf = add(new THREE.Mesh(merge(slabs), doorMat), true);
      leaf.position.x = -side * HINGE_X;
      return leaf;
    });

    const own = add(emblemMesh(view.motif, accent));
    let required = null;
    let pre;
    let pips = null;
    if (view.opensAfter !== null) {
      pre = records.find((r) => r.id === view.opensAfter);
      const preAccent = accentOf(pre);
      required = add(emblemMesh(pre && pre.motif, preAccent));
      pips = pipMeshes(pre, preAccent);
      if (pips) {
        for (const marks of [pips.lit, pips.unlit]) {
          add(marks);
          if (!pips.onDoor) continue;
          leaves[0].add(marks); // carried by a door half, so clearView hides them with it
          marks.position.x = HINGE_X;
        }
      }
    }

    const glow = add(createGlow(accent, 1, 0, true));
    glow.position.set(0, 1.7, 0);

    // A ring of light following the opening, just in front of the caps.
    const frameParts = [new THREE.BoxGeometry(HINGE_X * 2, 0.08, 0.08).translate(0, BEAM_Y - 0.04, 0.55)];
    for (const x of [-HINGE_X + 0.04, HINGE_X - 0.04]) {
      frameParts.push(new THREE.BoxGeometry(0.08, BEAM_Y, 0.08).translate(x, BEAM_Y / 2, 0.55));
    }
    const frame = add(new THREE.Mesh(merge(frameParts),
      standard({ color: 0x1c2030, emissive: accent, emissiveIntensity: 0.8, roughness: 0.7, metalness: 0 })));

    return { id: entry.world, pre, group, stone: stoneMesh, leaves, own, required, pips, glow, frame, state: null, filled: 0, label: '', heard: '' };
  }

  /**
   * Builds every hub gate, with the meshes of all five looks, and adds one group per gate to
   * `scene`. Call once at start, before the boot warm, then showGates. `records` are the checked
   * place records; `createGlow` is Shaders.createGlowSprite. Returns the list for showGates.
   */
  function buildGates(scene, records, heightAt, textureSets, createGlow) {
    const hub = records.find((r) => r.kind === 'hub');
    const gates = [];
    for (const world of records) {
      if (world === hub) continue;
      const view = WorldDef.gateView(world, hub);
      for (const entry of view.gates) {
        const gate = buildGate(entry, view, records, textureSets, createGlow);
        gate.group.position.set(entry.x, heightAt(entry.x, entry.z), entry.z);
        gate.group.rotation.y = gateYaw(entry.spoke);
        scene.add(gate.group);
        gates.push(gate);
      }
    }
    return gates;
  }

  function applyLook(gate, state, filled) {
    gate.state = state;
    gate.filled = filled;
    const open = state === 'open' || state === 'lit';
    const sealed = state === 'sealed';
    gate.leaves[0].rotation.y = open ? OPEN_ANGLE : 0;
    gate.leaves[1].rotation.y = open ? -OPEN_ANGLE : 0;
    gate.own.visible = !sealed;
    if (gate.required) gate.required.visible = sealed;
    if (gate.pips) {
      const { total, lit, unlit } = gate.pips;
      lit.visible = sealed && filled > 0;
      unlit.visible = sealed && filled < total;
      lit.geometry.setDrawRange(0, filled * lit.userData.perMark);
      unlit.geometry.setDrawRange(filled * unlit.userData.perMark, (total - filled) * unlit.userData.perMark);
    }
    gate.glow.visible = open;
    const size = state === 'lit' ? 3.8 : 2.6;
    gate.glow.scale.set(size, size, 1);
    gate.glow.material.opacity = state === 'lit' ? 0.6 : 0.35;
    gate.frame.visible = state === 'lit';
  }

  /** Call each frame of play: shows each gate's current look. Arguments as in gateState. */
  function showGates(gates, records, totems, failedWorlds) {
    for (const gate of gates) {
      const state = gateState(gate.id, records, totems, failedWorlds, rest);
      const filled = state === 'sealed' ? pipsFor(gate.pre, totems).filled : 0;
      const changed = state !== gate.state || filled !== gate.filled;
      if (changed) {
        applyLook(gate, state, filled);
        gate.label = gateLabel(gate.id, records, totems, failedWorlds, rest);
      }
      if (!changed && state !== 'resting') continue;
      const normal = state === 'resting' ? gateState(gate.id, records, totems) : state;
      const emblem = state === 'sealed' ? gate.required : gate.own;
      emblem.material.emissiveIntensity = emblemBrightness(state, normal, rest[gate.id]);
    }
  }

  /**
   * Call each frame after the camera moves. A closed door is not solid, so it hides itself while it
   * stands between the camera (`eye`) and the `player` (both { x, z }): walking through never loses them.
   */
  function clearView(gates, eye, player) {
    for (const gate of gates) {
      const { x, z } = gate.group.position;
      const s = Math.sin(gate.group.rotation.y);
      const c = Math.cos(gate.group.rotation.y);
      // Gate-local: metres in front of the door, then where the line of sight crosses its plane.
      const eyeFront = (eye.x - x) * s + (eye.z - z) * c;
      const playerFront = (player.x - x) * s + (player.z - z) * c;
      let between = false;
      if (gate.state !== 'open' && gate.state !== 'lit' && eyeFront * playerFront < 0) {
        const eyeAcross = (eye.x - x) * c - (eye.z - z) * s;
        const playerAcross = (player.x - x) * c - (player.z - z) * s;
        const at = eyeAcross + ((playerAcross - eyeAcross) * eyeFront) / (eyeFront - playerFront);
        between = Math.abs(at) < GATE_SHAPE.postX;
      }
      for (const leaf of gate.leaves) leaf.visible = !between;
    }
  }

  /**
   * Call each frame after showGates. `say(label)` once when the `player` ({ x, z }) comes within
   * `infoM` metres of a gate along the ground, again if its label changes while they stay, and
   * `say('')` once when they leave, so the same words are read again next time.
   * gate.heard is the label said on this visit, '' for none.
   */
  function announceGates(gates, player, say, infoM = 6) {
    let words = null;
    for (const gate of gates) {
      const { x, z } = gate.group.position;
      if (Math.hypot(player.x - x, player.z - z) <= infoM) {
        if (gate.heard === gate.label) continue;
        gate.heard = gate.label;
        words = gate.label;
      } else if (gate.heard) {
        gate.heard = '';
        if (words === null) words = ''; // never over another gate's label
      }
    }
    if (words !== null) say(words);
  }

  return Object.freeze({
    gateState, pipsFor, gateLabel, nextGate, rests, join, hubTick, GATE_LIMITS, validateGates,
    LOOK_BRIGHTNESS, GATE_SHAPE, emblemBrightness, gateYaw, buildGates, showGates, clearView, announceGates,
  });
})();
