// The ruins corner's shipped model files (story 163). RUINS_DIR points the tests at another folder's files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { readGlb, readPng, fingerprint } from './helpers/glb.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = process.env.RUINS_DIR || path.join(ROOT, 'assets/sd');
const file = (name) => path.join(DIR, name);
const stone = readGlb(file('ruins_stone.glb'));
const ground = readGlb(file('ruins_ground.glb'));
const { solids } = stone.extras;

const game = { console, Math, performance, __WORLD_MATH_ONLY__: true, location: { hash: '' } };
game.window = game;
vm.createContext(game);
for (const f of ['regions.js', 'worlddef.js', 'hub.js', 'world.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), game);
const heightAt = vm.runInContext('heightAt', game);

const COLUMNS = [[54, -14], [54, -2], [60, -15], [60, -3], [66, -18], [66, -2], [74, -17], [74, -3]];
const BROKEN = ['54 -2', '66 -2'];

/** Every stone part with its triangles; a triangle is three corners { p, n, uv2 }. */
const parts = stone.meshes.flatMap((m) => m.parts.map(([name, from, count]) => {
  const corner = (i) => ({ p: m.position.slice(i * 3, i * 3 + 3), n: m.normal.slice(i * 3, i * 3 + 3), uv2: m.uv2.slice(i * 2, i * 2 + 2) });
  const tris = [];
  for (let k = from; k < from + count; k += 3) tris.push([0, 1, 2].map((j) => corner(m.index[k + j])));
  return { name, tris };
}));

/** Points spread over a triangle, at most `step` metres apart. */
function* spread([a, b, c], step) {
  const long = Math.max(...[[a, b], [b, c], [c, a]].map(([u, v]) => Math.hypot(u.p[0] - v.p[0], u.p[1] - v.p[1], u.p[2] - v.p[2])));
  const n = Math.max(1, Math.ceil(long / step));
  for (let i = 0; i <= n; i++) {
    for (let j = 0; i + j <= n; j++) yield [0, 1, 2].map((k) => a.p[k] + (b.p[k] - a.p[k]) * i / n + (c.p[k] - a.p[k]) * j / n);
  }
}
test('no triangle or corner direction in a column shaft points more than 45 degrees from straight out', () => {
  const limit = Math.cos(Math.PI / 4);
  for (const [x, z] of COLUMNS) {
    const shafts = parts.filter((s) => s.name === `shaft ${x} ${z}`);
    assert.ok(shafts.length, `shaft ${x} ${z} is missing`);
    let worst = 1;
    const look = (n, p) => {
      const out = [p[0] - x, p[2] - z];
      worst = Math.min(worst, (n[0] * out[0] + n[2] * out[1]) / (Math.hypot(...n) * Math.hypot(...out)));
    };
    for (const { tris } of shafts) {
      for (const [a, b, c] of tris) {
        const u = [0, 1, 2].map((k) => b.p[k] - a.p[k]); const v = [0, 1, 2].map((k) => c.p[k] - a.p[k]);
        look([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], [0, 1, 2].map((k) => (a.p[k] + b.p[k] + c.p[k]) / 3));
        for (const corner of [a, b, c]) look(corner.n, corner.p);
      }
    }
    assert.ok(worst >= limit, `shaft ${x} ${z}: ${(Math.acos(worst) * 180 / Math.PI).toFixed(0)} degrees`);
  }
});

test('every named stone of the contract is there', () => {
  const names = new Set(parts.filter((s) => s.tris.length).map((s) => s.name));
  const want = ['fallen shaft 1', 'fallen shaft 2', 'fallen shaft 3', 'fallen head', 'obelisk step 1', 'obelisk step 2', 'obelisk shaft', 'block 1', 'block 2', 'slab 1'];
  for (const [x, z] of COLUMNS) want.push(`foot ${x} ${z}`, `shaft ${x} ${z}`, `${BROKEN.includes(`${x} ${z}`) ? 'break' : 'head'} ${x} ${z}`);
  for (const name of want) assert.ok(names.has(name), `${name} is missing`);
  for (const start of ['arch ', 'lintel ']) assert.ok([...names].some((n) => n.startsWith(start)), `no ${start}part`);
});

// ---------- Rule 5: what you see is what is solid, seen from above ----------
const CELL = 0.05;
const X0 = 45; const Z0 = -24; const W = 660; const H = 580; // covers every stone that is solid
const cellOf = (x, z) => [Math.floor((x - X0) / CELL), Math.floor((z - Z0) / CELL)];

/**
 * Seen from above: 1 where stone stands between 5 cm and 4 m above the ground (outlines filled in),
 * and each cell's highest stone. The arch's span over the opening and the lintel are overhead, not solid.
 */
function footprint() {
  const grid = new Uint8Array(W * H); const highest = new Float32Array(W * H).fill(-Infinity);
  const soil = new Float32Array(W * H).fill(NaN); // heightAt once a cell: it is slow, and the points are many
  for (const { name, tris } of parts) {
    if (name.startsWith('lintel')) continue;
    const overhead = /^arch (ring|core)/.test(name) ? 2.9 : 4;
    for (const t of tris) {
      for (const p of spread(t, 0.04)) {
        const [i, j] = cellOf(p[0], p[2]); const k = j * W + i;
        if (p[1] > highest[k]) highest[k] = p[1];
        if (Number.isNaN(soil[k])) soil[k] = heightAt(X0 + (i + 0.5) * CELL, Z0 + (j + 0.5) * CELL);
        const above = p[1] - soil[k];
        if (above >= 0.05 && above <= overhead) grid[k] = 1;
      }
    }
  }
  const out = new Uint8Array(W * H); const todo = [0];
  out[0] = 1;
  while (todo.length) {
    const k = todo.pop(); const i = k % W; const j = (k - i) / W;
    for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
      const n = b * W + a;
      if (a >= 0 && b >= 0 && a < W && b < H && !out[n] && !grid[n]) { out[n] = 1; todo.push(n); }
    }
  }
  return { filled: out.map((o) => 1 - o), highest };
}
const { filled, highest } = footprint();

test('no solid shape reaches more than 0.15 m past the drawn stone', () => {
  const reach = 0.15 / CELL;
  const near = (i, j) => {
    for (let b = -Math.ceil(reach); b <= Math.ceil(reach); b++) {
      for (let a = -Math.ceil(reach); a <= Math.ceil(reach); a++) if (Math.hypot(a, b) <= reach + 0.75 && filled[(j + b) * W + i + a]) return true;
    }
    return false;
  };
  for (const [x, z, r] of solids) {
    for (let px = x - r; px <= x + r; px += CELL) {
      for (let pz = z - r; pz <= z + r; pz += CELL) {
        if (Math.hypot(px - x, pz - z) > r) continue;
        assert.ok(near(...cellOf(px, pz)), `solid at ${x}, ${z} r ${r} has no stone near ${px.toFixed(2)}, ${pz.toFixed(2)}`);
      }
    }
  }
});

/** The corners of the smallest rectangle round a square stone, and a quarter of its longer side. */
function squareCorners(points) {
  let best = null;
  for (let deg = 0; deg < 90; deg++) {
    const c = Math.cos(deg * Math.PI / 180); const s = Math.sin(deg * Math.PI / 180);
    let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, , z] of points) { const u = x * c + z * s; const v = z * c - x * s; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const area = (u1 - u0) * (v1 - v0);
    if (!best || area < best.area) best = { area, side: Math.max(u1 - u0, v1 - v0), corners: [[u0, v0], [u0, v1], [u1, v0], [u1, v1]].map(([u, v]) => [u * c - v * s, u * s + v * c]) };
  }
  return best.corners.map(([x, z]) => [x, z, best.side / 4]);
}

test('no stone sticks out more than 0.15 m past its solid shape, except near the corners of square stones', () => {
  const corners = parts.filter((s) => /^(foot |block |arch post|arch wall|arch circle|fallen head)/.test(s.name))
    .flatMap((s) => squareCorners(s.tris.flat().map((v) => v.p)));
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      if (!filled[j * W + i]) continue;
      const x = X0 + (i + 0.5) * CELL; const z = Z0 + (j + 0.5) * CELL;
      if (solids.some(([sx, sz, r]) => Math.hypot(x - sx, z - sz) - r <= 0.15 + CELL / 2)) continue;
      assert.ok(corners.some(([cx, cz, q]) => Math.hypot(x - cx, z - cz) <= q), `stone at ${x.toFixed(2)}, ${z.toFixed(2)} is not solid`);
    }
  }
});

test('each solid top is level with the drawn top to within 0.15 m', () => {
  const obelisk = solids.filter(([x, z]) => x === 70 && z === -10).sort((a, b) => a[2] - b[2]);
  for (const solid of solids) {
    const [x, z, r, top, stand] = solid;
    const isObelisk = x === 70 && z === -10;
    if (!stand && !(isObelisk && top === Math.max(...obelisk.map((s) => s[3])))) continue;
    // the obelisk's shapes sit one inside another: each is judged half way across the ring it alone covers
    const k = obelisk.indexOf(solid);
    const mid = isObelisk && stand && k > 0 ? (r + obelisk[k - 1][2]) / 2 : null;
    const within = mid === null ? (d) => d <= (isObelisk ? r : Math.min(r, 0.45)) : (d) => Math.abs(d - mid) < 0.02;
    let high = -Infinity;
    const [i0, j0] = cellOf(x - r, z - r); const n = Math.ceil(2 * r / CELL) + 1;
    for (let j = j0; j <= j0 + n; j++) {
      for (let i = i0; i <= i0 + n; i++) if (highest[j * W + i] > high && within(Math.hypot(X0 + (i + 0.5) * CELL - x, Z0 + (j + 0.5) * CELL - z))) high = highest[j * W + i];
    }
    assert.ok(Math.abs(high - top) <= 0.15, `solid at ${x}, ${z} r ${r}: top ${top.toFixed(2)}, stone ${high.toFixed(2)}`);
  }
});

test('the fallen column, both obelisk steps and the low column are solid; the arch and the lintel leave room below', () => {
  const inside = (x, z) => solids.some(([sx, sz, r]) => Math.hypot(x - sx, z - sz) <= r);
  for (let t = 0.05; t <= 0.9; t += 0.02) assert.ok(inside(58.35 - 4.3 * t, 0.55 - 5.3 * t), `fallen column not solid at ${t.toFixed(2)}`);
  for (const r of [3.3, 2.2]) for (let a = 0; a < 6.3; a += 0.2) assert.ok(inside(70 + r * Math.sin(a), -10 + r * Math.cos(a)), `obelisk step not solid at radius ${r}`);
  const low = solids.find(([x, z]) => x === 54 && z === -2);
  assert.ok(low && low[3] - heightAt(54, -2) < 2, 'the low column is solid only as high as it is drawn');
  for (let x = 49.3; x <= 50.7; x += 0.1) for (let z = -7.6; z <= -4.4; z += 0.1) assert.ok(!inside(x, z), `solid in the arch's opening at ${x.toFixed(1)}, ${z.toFixed(1)}`);
  for (let t = 0.16; t <= 0.84; t += 0.02) assert.ok(!inside(60 + 6 * t, -15 - 3 * t), `solid under the lintel at ${t.toFixed(2)}`);
});

test('the ground is within 5 cm of heightAt everywhere and ends exactly on the square', () => {
  const [mesh] = ground.meshes;
  const [, from, count] = mesh.parts.find(([n]) => n === 'ground');
  const seen = new Uint8Array(193 * 193);
  const lo = [Infinity, Infinity]; const hi = [-Infinity, -Infinity];
  for (let k = from; k < from + count; k += 3) {
    const [a, b, c] = [0, 1, 2].map((j) => mesh.position.slice(mesh.index[k + j] * 3, mesh.index[k + j] * 3 + 3));
    for (const p of [a, b, c]) { lo[0] = Math.min(lo[0], p[0]); lo[1] = Math.min(lo[1], p[2]); hi[0] = Math.max(hi[0], p[0]); hi[1] = Math.max(hi[1], p[2]); }
    const det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
    for (let i = Math.ceil((Math.min(a[0], b[0], c[0]) - 31) * 4 - 0.01); i <= (Math.max(a[0], b[0], c[0]) - 31) * 4 + 0.01; i++) {
      for (let j = Math.ceil((Math.min(a[2], b[2], c[2]) + 29) * 4 - 0.01); j <= (Math.max(a[2], b[2], c[2]) + 29) * 4 + 0.01; j++) {
        const x = 31 + i / 4; const z = -29 + j / 4;
        const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / det;
        const v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / det;
        if (u < -0.01 || v < -0.01 || u + v > 1.01) continue;
        const y = u * a[1] + v * b[1] + (1 - u - v) * c[1];
        assert.ok(Math.abs(y - heightAt(x, z)) <= 0.05, `ground at ${x}, ${z} is ${(y - heightAt(x, z)).toFixed(3)} m off`);
        seen[j * 193 + i] = 1;
      }
    }
  }
  assert.equal(seen.reduce((s, v) => s + v, 0), 193 * 193, 'the ground has holes');
  for (const [got, want] of [[lo[0], 31], [lo[1], -29], [hi[0], 79], [hi[1], 19]]) assert.ok(Math.abs(got - want) < 0.001, `edge ${got} instead of ${want}`);
});

test('the stored average colour is within 10 of #897350 and was measured on exactly these stones and pictures', () => {
  // The builder measures it (Node can't read .webp); the fingerprint covers every place, paint and picture in the file.
  assert.equal(stone.extras.contentHash, createHash('sha256').update(stone.bin).digest('hex'));
  stone.extras.average.forEach((v, i) => assert.ok(Math.abs(v - [0x89, 0x73, 0x50][i]) <= 10, `channel ${i} is ${v}`));
  assert.deepEqual(stone.json.materials[0].pbrMetallicRoughness.baseColorFactor, [1, 1, 1, 1]);
});

test('the files are small enough and each .glb.js holds exactly its .glb', () => {
  assert.ok(stone.bytes + ground.bytes <= 1.5e6, `${stone.bytes + ground.bytes} bytes`);
  for (const key of ['ruins_stone', 'ruins_ground']) {
    const window = {};
    vm.runInNewContext(fs.readFileSync(file(`${key}.glb.js`), 'utf8'), { window });
    assert.ok(Buffer.from(window.__ENV_GLB_B64__[key], 'base64').equals(fs.readFileSync(file(`${key}.glb`))), `${key}.glb.js differs`);
  }
});

test('stone and ground take at most 40 draw calls and 40,000 triangles', () => {
  const meshes = [...stone.meshes, ...ground.meshes];
  const triangles = meshes.reduce((s, m) => s + m.index.length / 3, 0);
  assert.ok(meshes.length <= 40 && triangles <= 40000, `${meshes.length} draw calls, ${triangles} triangles`);
});

test('each surface has its own place in the light picture, inside 0..1', () => {
  const N = 2048; const used = new Uint8Array(N * N); let twice = 0; let all = 0;
  for (const { tris } of parts) {
    for (const t of tris) {
      const [a, b, c] = t.map((v) => v.uv2.map((x) => x * N));
      for (const v of t) assert.ok(v.uv2.every((x) => x >= 0 && x <= 1));
      const det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
      if (Math.abs(det) < 1e-6) continue;
      for (let x = Math.floor(Math.min(a[0], b[0], c[0])); x <= Math.max(a[0], b[0], c[0]); x++) {
        for (let y = Math.floor(Math.min(a[1], b[1], c[1])); y <= Math.max(a[1], b[1], c[1]); y++) {
          const u = ((b[1] - c[1]) * (x + 0.5 - c[0]) + (c[0] - b[0]) * (y + 0.5 - c[1])) / det;
          const v = ((c[1] - a[1]) * (x + 0.5 - c[0]) + (a[0] - c[0]) * (y + 0.5 - c[1])) / det;
          if (u < 0.02 || v < 0.02 || u + v > 0.98) continue;
          all++; if (used[y * N + x]) twice++; used[y * N + x] = 1;
        }
      }
    }
  }
  assert.ok(all > 100000 && twice <= all / 1000, `${twice} of ${all} texels are shared`);
});

test('the test walk stays clear of every solid', () => {
  const source = fs.readFileSync(path.join(ROOT, 'game.js'), 'utf8');
  const start = JSON.parse(source.match(/const RUINS_START = (\{[^}]*\})/)[1].replace(/(\w+):/g, '"$1":'));
  const list = source.match(/const RUINS_WALK = \{\s*points: \[([\s\S]*?)\],\s*dist/)[1].replace('[RUINS_START.x, RUINS_START.z]', `[${start.x}, ${start.z}]`);
  const points = JSON.parse(`[${list.replace(/,\s*$/, '')}]`);
  points.forEach(([ax, az], k) => {
    const [bx, bz] = points[(k + 1) % points.length];
    for (const [x, z, r] of solids) {
      const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
      const gap = Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t) - r;
      assert.ok(gap >= 0.57, `walk leg ${k} passes ${gap.toFixed(2)} m from the solid at ${x}, ${z}`);
    }
  });
});

// ---------- the light worked out in advance (story 167) ----------
const LIGHT = [['RuinsStone', stone], ['RuinsGround', ground]].map(([name, glb]) => ({ name, glb, shadows: `${name} shadows`, sky: `${name} sky` }));

test('Story 167: each set\'s shadow lies on the side of a column away from its light', () => {
  const { width, data } = readPng(ground.picture('RuinsGround shadows'));
  const at = (x, z, set) => data[(Math.floor((z + 29) / 48 * width) * width + Math.floor((x - 31) / 48 * width)) * 3 + set];
  const { sets } = stone.extras.light;
  assert.deepEqual(sets.map(([name]) => name), ['moon', 'low', 'high']);
  for (const [x, z] of [[60, -3], [66, -18], [66, -2]]) {
    const half = (solids.find(([sx, sz]) => sx === x && sz === z)[3] - heightAt(x, z)) / 2;
    sets.forEach(([name, , compass], set) => {
      const [dx, dz] = [Math.sin(compass * Math.PI / 180) * half, Math.cos(compass * Math.PI / 180) * half];
      const [toward, away] = [at(x + dx, z + dz, set), at(x - dx, z - dz, set)];
      assert.ok(toward - away >= 128, `${name} at ${x}, ${z}: ${toward} toward the light, ${away} away`);
    });
  }
});

test('Story 167: the ground\'s shade has faded out at the square\'s edge', () => {
  for (const name of ['RuinsGround shadows', 'RuinsGround sky', 'RuinsGround bodies']) {
    const { width, channels, data } = readPng(ground.picture(name));
    for (let j = 0; j < width; j++) {
      for (let i = 0; i < width; i++) {
        const inside = Math.min(i + 0.5, width - i - 0.5, j + 0.5, width - j - 0.5) / width * 48;
        if (inside > 1.5) continue;
        const least = i && j && i < width - 1 && j < width - 1 ? 120 : 250;
        for (let c = 0; c < channels; c++) {
          const v = data[(j * width + i) * channels + c];
          if (v < least) assert.fail(`${name}: ${v} at ${i}, ${j}, ${inside.toFixed(2)} m inside the edge`);
        }
      }
    }
  }
});

test('Story 167: the light in both files belongs to the shipped shapes', () => {
  const shape = fingerprint(stone, ground);
  for (const { name, glb } of LIGHT) assert.equal(glb.extras.light.shape, shape, name);
  assert.deepEqual(ground.extras.light.sets, stone.extras.light.sets);
});

test('Story 167: the stone is dark where it turns away from each light, and less sky reaches undersides and column feet', () => {
  /** The mean of one channel of a stone picture over the stone's corners whose direction `pick` accepts. */
  const mean = ({ width, channels, data }, channel, pick) => {
    let sum = 0; let count = 0;
    for (const { normal, uv2 } of stone.meshes) {
      for (let i = 0; i < normal.length / 3; i++) {
        if (!pick(normal[i * 3], normal[i * 3 + 1], normal[i * 3 + 2])) continue;
        sum += data[(Math.floor(uv2[i * 2 + 1] * width) * width + Math.floor(uv2[i * 2] * width)) * channels + channel]; count++;
      }
    }
    return sum / count;
  };
  const shadows = readPng(stone.picture('RuinsStone shadows'));
  stone.extras.light.sets.forEach(([name, height, compass], set) => {
    const [h, c] = [height * Math.PI / 180, compass * Math.PI / 180];
    const light = [Math.sin(c) * Math.cos(h), Math.sin(h), Math.cos(c) * Math.cos(h)];
    const away = mean(shadows, set, (x, y, z) => x * light[0] + y * light[1] + z * light[2] < -0.5);
    assert.ok(away <= 10, `${name}: ${away.toFixed(1)} on stone turned away from the light`);
  });
  const sky = readPng(stone.picture('RuinsStone sky'));
  const [under, top] = [mean(sky, 0, (x, y) => y < -0.5), mean(sky, 0, (x, y) => y > 0.5)];
  assert.ok(top - under >= 20, `sky on the stone: ${top.toFixed(1)} on tops, ${under.toFixed(1)} on undersides`);
  const { width, data } = readPng(ground.picture('RuinsGround sky'));
  for (const [x, z] of [[60, -3], [66, -18], [66, -2]]) {
    const r = solids.find(([sx, sz]) => sx === x && sz === z)[2];
    const ring = (d) => Array.from({ length: 16 }, (_, k) => data[Math.floor((z + Math.cos(k * Math.PI / 8) * d + 29) / 48 * width) * width + Math.floor((x + Math.sin(k * Math.PI / 8) * d - 31) / 48 * width)]).reduce((s, v) => s + v / 16, 0);
    assert.ok(ring(r + 3) - ring(r + 0.1) >= 60, `sky at ${x}, ${z}: ${ring(r + 0.1)} at the foot, ${ring(r + 3)} three metres out`);
  }
});

test('Story 167: the light pictures stay within their size', () => {
  const pictures = LIGHT.reduce((s, { glb, shadows, sky }) => s + glb.picture(shadows).length + glb.picture(sky).length, 0)
    + ground.picture('RuinsGround bodies').length;
  assert.ok(pictures <= 400000, `light pictures: ${pictures} bytes`);
});

test('Story 167: the light pictures are PNGs without alpha, in 32 steps, named in both slots of both files', () => {
  for (const { name, glb, shadows, sky } of LIGHT) {
    const { materials, textures, images, samplers } = glb.json;
    const [material] = materials; const isStone = name === 'RuinsStone';
    const slots = [[material.emissiveTexture, shadows, 1024, 3], [material.occlusionTexture, sky, 512, 1]];
    const unused = material.pbrMetallicRoughness.metallicRoughnessTexture;
    if (isStone) assert.equal(unused, undefined);
    else slots.push([unused, 'RuinsGround bodies', 256, 3]); // story 167: the hero's light
    for (const [slot, picture, size, channels] of slots) {
      const texture = textures[slot.index];
      assert.equal(images[texture.source].name, picture);
      assert.equal(images[texture.source].mimeType, 'image/png');
      // the stone's pieces take no mipmaps, which would mix neighbours
      assert.deepEqual(samplers[texture.sampler], { magFilter: 9729, minFilter: isStone ? 9729 : 9987, wrapS: 33071, wrapT: 33071 });
      const png = readPng(glb.picture(picture)); // throws on alpha
      assert.deepEqual([png.width, png.height, png.channels], [size, size, channels], picture);
      const steps = new Set(Array.from({ length: 32 }, (_, k) => Math.round(k * 255 / 31)));
      assert.ok(png.data.every((v) => steps.has(v)), `${picture} has values between the 32 steps`);
    }
    assert.equal(material.emissiveFactor, undefined);
    assert.equal(material.occlusionTexture.texCoord, isStone ? 1 : undefined);
  }
  const { data } = readPng(stone.picture('RuinsStone shadows'));
  for (const [a, b] of [[0, 1], [0, 2], [1, 2]]) {
    let differ = 0;
    for (let k = 0; k < data.length; k += 3) differ += data[k + a] !== data[k + b];
    assert.ok(differ > data.length / 30, `stone sets ${a} and ${b} differ in only ${differ} pixels`);
  }
});

// ---------- the hero in a stone's shadow (story 167) ----------
const bodies = readPng(ground.picture('RuinsGround bodies'));
const groundShadows = readPng(ground.picture('RuinsGround shadows'));
const stoneShadows = readPng(stone.picture('RuinsStone shadows'));
const SETS = stone.extras.light.sets;

/** One set of a picture over the ground's square at a place, 0..1, sampled smoothly as the game does. */
function lightAt({ width, data }, x, z, set) {
  const u = (x - 31) / 48 * width - 0.5; const v = (z + 29) / 48 * width - 0.5;
  const i = Math.floor(u); const j = Math.floor(v); const a = u - i; const b = v - j;
  const at = (c, r) => data[(r * width + c) * 3 + set] / 255;
  return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
}

/** One set of the stone's own shadow picture at a light picture place, 0..1: 1 is in the sun. */
function stoneSun(uv2, set) {
  const { width, data } = stoneShadows;
  return data[(Math.floor(uv2[1] * width) * width + Math.floor(uv2[0] * width)) * 3 + set] / 255;
}

/** The highest upward face over (x, z) among the stones `named`: { y, uv2 }, or null. */
function topAt(named, x, z) {
  let best = null;
  for (const { name, tris } of parts) {
    if (!named.test(name)) continue;
    for (const [a, b, c] of tris) {
      if (Math.min(a.n[1], b.n[1], c.n[1]) < 0.7) continue;
      const det = (b.p[2] - c.p[2]) * (a.p[0] - c.p[0]) + (c.p[0] - b.p[0]) * (a.p[2] - c.p[2]);
      if (Math.abs(det) < 1e-9) continue;
      const u = ((b.p[2] - c.p[2]) * (x - c.p[0]) + (c.p[0] - b.p[0]) * (z - c.p[2])) / det;
      const v = ((c.p[2] - a.p[2]) * (x - c.p[0]) + (a.p[0] - c.p[0]) * (z - c.p[2])) / det;
      const w = 1 - u - v;
      if (u < 0 || v < 0 || w < 0) continue;
      const y = u * a.p[1] + v * b.p[1] + w * c.p[1];
      if (!best || y > best.y) best = { y, uv2: [0, 1].map((k) => u * a.uv2[k] + v * b.uv2[k] + w * c.uv2[k]) };
    }
  }
  return best;
}

// The most his light may change in 10 cm. A body is 0.7 m wide, so a straight shadow edge covers at most 0.18 of it
// in one such step; the picture's 32 steps and soft edges add a little.
const WALK_STEP = 0.25;

test('Story 167: walking across a column\'s shadow, the light on him falls under 0.2 and returns over 0.8 without a jump', () => {
  // 2 m down the shadow his whole body (0.3 to 1.9 m up) is behind the column if it is taller than 1.9 + 2 tan(height).
  // These four are, and none carries the lintel, whose own shade would lie along the walk.
  const BEHIND = 2;
  for (const [x, z] of [[54, -14], [60, -3], [74, -17], [74, -3]]) {
    const tall = solids.find(([sx, sz]) => sx === x && sz === z)[3] - heightAt(x, z);
    SETS.forEach(([name, height, compass], set) => {
      assert.ok(tall > 1.9 + BEHIND * Math.tan(height * Math.PI / 180), `column ${x}, ${z} is too low for ${name}`);
      const [tx, tz] = [Math.sin(compass * Math.PI / 180), Math.cos(compass * Math.PI / 180)]; // toward the light
      const walk = Array.from({ length: 51 }, (_, k) => {
        const side = (k - 25) / 10;
        return lightAt(bodies, x - tx * BEHIND + tz * side, z - tz * BEHIND - tx * side, set);
      });
      const darkest = walk.indexOf(Math.min(...walk));
      const where = `${name} behind ${x}, ${z}`;
      assert.ok(walk[darkest] < 0.2, `${where}: never under ${walk[darkest].toFixed(2)}`);
      const [before, after] = [Math.max(...walk.slice(0, darkest + 1)), Math.max(...walk.slice(darkest))];
      assert.ok(before > 0.8 && after > 0.8, `${where}: ${before.toFixed(2)} going in, ${after.toFixed(2)} coming out`);
      const jump = Math.max(...walk.slice(1).map((v, k) => Math.abs(v - walk[k])));
      assert.ok(jump <= WALK_STEP, `${where}: a jump of ${jump.toFixed(2)} in 10 cm`);
    });
  }
});

test('Story 167: walking close round a column or a post of the arch, the light on him never jumps', () => {
  // The posts are square and stick out past their round solid shapes: he may be under their edges, never on top.
  const tall = solids.filter(([x, z, , top, stands]) => stands && top - heightAt(x, z) > 4.2);
  assert.ok(tall.length >= 8, `${tall.length} columns and posts`);
  for (const [x, z, r] of tall) {
    SETS.forEach(([name], set) => {
      const round = r + 0.5; // his middle stops 0.42 m from a solid shape
      const steps = Math.ceil(2 * Math.PI * round * 10); // 10 cm each
      const walk = Array.from({ length: steps + 1 }, (_, k) => lightAt(bodies, x + round * Math.sin(k / steps * 2 * Math.PI), z + round * Math.cos(k / steps * 2 * Math.PI), set));
      const jump = Math.max(...walk.slice(1).map((v, k) => Math.abs(v - walk[k])));
      assert.ok(jump <= WALK_STEP, `${name}, round ${x}, ${z}: a jump of ${jump.toFixed(2)} in 10 cm`);
    });
  }
});

test('Story 167: on sunlit path slabs he stays sunlit, though the ground\'s own shadow picture is dark there', () => {
  const slabs = parts.filter((s) => /^slab \d+$/.test(s.name)).map(({ name, tris }) => {
    const top = tris.filter((t) => t.every((v) => v.n[1] > 0.9)).flat();
    const mean = (k) => top.reduce((s, v) => s + v.p[k] / top.length, 0);
    return { name, top, x: mean(0), z: mean(2) };
  });
  SETS.forEach(([set_name], set) => {
    // Not the slabs within 6 m of the 6 m arch: its span can shade his head while the slab under him is in the sun.
    const sunlit = slabs.filter((s) => Math.hypot(s.x - 50, s.z + 6) > 6 && s.top.every((v) => stoneSun(v.uv2, set) > 0.95));
    assert.ok(sunlit.length >= 3, `${set_name}: only ${sunlit.length} sunlit slabs`);
    for (const { name, x, z } of sunlit) {
      const [body, under] = [lightAt(bodies, x, z, set), lightAt(groundShadows, x, z, set)];
      assert.ok(body > 0.8, `${set_name}, ${name}: ${body.toFixed(2)} on him`);
      assert.ok(under < 0.2, `${set_name}, ${name}: the ground's picture is ${under.toFixed(2)}`);
    }
  });
});

test('Story 167: standing on the fallen column or an obelisk step in the sun, he isn\'t dark', () => {
  const fallen = Array.from({ length: 35 }, (_, k) => [58.35 - 4.3 * (0.05 + k / 40), 0.55 - 5.3 * (0.05 + k / 40)]);
  const ring = (r) => Array.from({ length: 36 }, (_, k) => [70 + r * Math.sin(k * Math.PI / 18), -10 + r * Math.cos(k * Math.PI / 18)]);
  // [stones he stands on, places on them]; 3.05 m and 1.8 m are the middles of what each step leaves free
  for (const [named, places] of [[/^fallen (shaft|head)/, fallen], [/^obelisk step 1$/, ring(3.05)], [/^obelisk step 2$/, ring(1.8)]]) {
    SETS.forEach(([name], set) => {
      // in the sun all round him: the stone under his middle and a body's radius off it
      const sunlit = places.filter(([x, z]) => [[0, 0], [0.35, 0], [-0.35, 0], [0, 0.35], [0, -0.35]].every(([dx, dz]) => {
        const top = topAt(named, x + dx, z + dz);
        return top ? stoneSun(top.uv2, set) > 0.95 : dx || dz;
      }));
      assert.ok(sunlit.length >= 1, `${name}: no sunlit place on ${named}`);
      for (const [x, z] of sunlit) {
        const body = lightAt(bodies, x, z, set);
        assert.ok(body > 0.8, `${name}, on ${named} at ${x.toFixed(1)}, ${z.toFixed(1)}: ${body.toFixed(2)}`);
      }
    });
  }
});

test('Story 167: both files carry the same light description, with a switch height between the two suns', () => {
  const { light } = stone.extras;
  assert.deepEqual(ground.extras.light, light);
  const height = (set) => light.sets.find(([name]) => name === set)[1];
  assert.ok(light.switchHeight > height('low') && light.switchHeight < height('high'), `switch at ${light.switchHeight}`);
  assert.ok(light.switchHeight >= 20 && light.switchHeight <= 29, `switch at ${light.switchHeight}, outside the design's 20 to 29`);
});
