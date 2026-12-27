// The ruins corner's shipped model files (story 163). RUINS_DIR points the tests at another folder's files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { readGlb } from './helpers/glb.mjs';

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
  assert.ok(stone.bytes + ground.bytes <= 1.1e6, `${stone.bytes + ground.bytes} bytes`);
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
