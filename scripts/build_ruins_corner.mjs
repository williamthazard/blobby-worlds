// Builds the ruins corner's models (stories 163, 164, 167): node scripts/build_ruins_corner.mjs [output folder]
// Writes ruins_stone.glb and ruins_ground.glb, each with the .glb.js copy a double-clicked page needs.
// ruins_plants.glb (the oak) is a finished model and isn't built here; only where the plants stand is.
// The oaks' shade (story 168) is worked out from the game's own copy of it, whatever the output folder.
// Places and heights come from the game's own code, so the ground can't drift away from heightAt.
// Needs cwebp and dwebp (brew install webp) and clang++, which runs bake_ruins_light.cpp for the shadows.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readGlb } from '../tests/helpers/glb.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.argv[2] || path.join(ROOT, 'assets/sd');
const SQUARE = { x0: 31, x1: 79, z0: -29, z1: 19 };
// the shadow sets, in the order of the picture's red, green and blue: [name, height, compass toward the light] (degrees)
const LIGHT_SETS = [['moon', 49, -127], ['low', 14, 62], ['high', 47, 58]];
// the design's switch_height (Quality profiles F2): from this height up the high-sun set shows
const SWITCH_HEIGHT = 24;
const BODIES = 256; // pixels each way of the hero's light picture, as bake_ruins_light.cpp writes it
// ---------- the plants (story 164), written into the ground file for the game; story 168 shades from the same oaks ----------
const FOG_HIDE_PX = 6; // the game leaves undrawn what lies beyond the fog and would be under this many pixels tall
// the soft patches under everyone (story 168, the design's patch_strength, patch_max_stretch and patch_gone_m)
const SOFT_PATCHES = { strength: 0.5, maxStretch: 2.5, goneM: 3.5 };
// [x, z, size, turn]: the three western oaks stand 5 m east of today's trees, so their shade falls in the square
const OAKS = [[74.5, 7.1, 0.75, 1.52], [39.8, 14.1, 1.01, 1.32], [74.4, -22.1, 0.75, 3.2], [38, -20, 1, 3.42], [50, 17, 0.85, 4.79], [39, 3.5, 0.9, 0]];
// berry bushes, [x, z, size, turn], one list is one drawn group; the last three are beyond the opening picture
const BUSHES = [[60.6, -0.9, 1.04, 1.67], [52.4, -12.5, 1.29, 6.07], [51, -14.8, 0.98, 0.46], [52, 0.4, 1.18, 4.05], [61.5, 8, 1.19, 4.37],
  [72.5, -5, 1.14, 3.4], [62.5, -16.5, 1.28, 5.96], [52.5, -18.5, 1.3, 6.21], [44, 17.6, 1.2, 4.48]].map((bush) => [bush]);
// flower patches, [x, z, radius, colour]; the first yellow one is 10 cm north of the story's place, out of a column's clear circle,
// and the second red one 50 cm north, so that its flowers stay 1 m from the walk
const PATCHES = [[60.3, -4, 1.3, 0xffd21e], [45.5, -11.5, 2, 0xffd21e], [57.4, -3.6, 1.1, 0xff4f6a], [47.5, 8.5, 1.6, 0xff4f6a],
  [55.3, -12.9, 1.2, 0xffffff], [63.5, 7.6, 1.6, 0xffffff], [59.6, -13.2, 1.4, 0x9a5cff], [51.5, 2.2, 1.7, 0x9a5cff], [62, 0.5, 1.5, 0x3f8cff]];

// ---------- the game's own ground ----------
const game = { console, Math, performance, __WORLD_MATH_ONLY__: true, location: { hash: '' } };
game.window = game;
vm.createContext(game);
for (const f of ['regions.js', 'worlddef.js', 'hub.js', 'world.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), game);
const heightAt = vm.runInContext('heightAt', game);

// ---------- shapes ----------
/** One draw call. Vertices are { p, n, uv, uv2, c }: place, direction, stone picture, light picture (0..1, never shared), linear colour. */
class Shape {
  constructor(name, material) { this.name = name; this.material = material; this.v = []; this.i = []; this.parts = []; this.seen = new Map(); }
  /** Names the triangles that `make` adds; the tests find each stone by this name. */
  part(name, make) { const from = this.i.length; make(); this.parts.push([name, from, this.i.length - from]); }
  vert(v) {
    const key = [...v.p, ...v.n, ...v.uv, ...v.uv2, ...v.c].map((x) => Math.round(x * 5000)).join();
    if (!this.seen.has(key)) { this.seen.set(key, this.v.length); this.v.push(v); }
    return this.seen.get(key);
  }
  tri(a, b, c) { this.i.push(this.vert(a), this.vert(b), this.vert(c)); }
}

// ---------- glTF ----------
/** Packs shapes' places into glTF nodes, meshes and buffers; writeGlb adds the materials. */
function geometry(shapes) {
  const views = []; const accessors = []; const chunks = []; const data = []; let size = 0;
  const view = (buf, extra = {}) => {
    const pad = (4 - (size % 4)) % 4;
    if (pad) { chunks.push(Buffer.alloc(pad)); size += pad; }
    views.push({ buffer: 0, byteOffset: size, byteLength: buf.length, ...extra });
    chunks.push(buf); data.push(buf); size += buf.length;
    return views.length - 1;
  };
  // every attribute gets its own view with a stride of 4 or 8 bytes, as WebGL likes it
  const attr = (list, type, componentType, stride, put, more = {}) => {
    const buf = Buffer.alloc(list.length * stride);
    list.forEach((x, k) => put(buf, k * stride, x));
    accessors.push({ bufferView: view(buf, { byteStride: stride, target: 34962 }), componentType, count: list.length, type, ...more });
    return accessors.length - 1;
  };
  const nodes = []; const meshes = [];
  for (const s of shapes) {
    const lo = [0, 1, 2].map((k) => Math.min(...s.v.map((v) => v.p[k])));
    const hi = [0, 1, 2].map((k) => Math.max(...s.v.map((v) => v.p[k])));
    const mid = lo.map((a, k) => (a + hi[k]) / 2);
    const half = Math.max(...lo.map((a, k) => (hi[k] - a) / 2)); // one scale for all axes keeps the normals right
    const q = (v, k) => Math.round((v.p[k] - mid[k]) / half * 32767);
    const s8 = (x) => Math.round(Math.max(-1, Math.min(1, x)) * 127);
    const u16 = (x) => Math.round(Math.max(0, Math.min(1, x)) * 65535);
    const u8 = (x) => Math.round(Math.max(0, Math.min(1, x)) * 255);
    const attributes = {
      POSITION: attr(s.v, 'VEC3', 5122, 8, (b, o, v) => { for (let k = 0; k < 3; k++) b.writeInt16LE(q(v, k), o + k * 2); },
        { normalized: true, min: [0, 1, 2].map((k) => Math.min(...s.v.map((v) => q(v, k)))), max: [0, 1, 2].map((k) => Math.max(...s.v.map((v) => q(v, k)))) }),
      NORMAL: attr(s.v, 'VEC3', 5120, 4, (b, o, v) => { for (let k = 0; k < 3; k++) b.writeInt8(s8(v.n[k]), o + k); }, { normalized: true }),
      TEXCOORD_0: attr(s.v, 'VEC2', 5123, 4, (b, o, v) => { b.writeUInt16LE(u16(v.uv[0]), o); b.writeUInt16LE(u16(v.uv[1]), o + 2); }, { normalized: true }),
    };
    if (s.material !== 'RuinsGround') {
      attributes.TEXCOORD_1 = attr(s.v, 'VEC2', 5123, 4, (b, o, v) => { b.writeUInt16LE(u16(v.uv2[0]), o); b.writeUInt16LE(u16(v.uv2[1]), o + 2); }, { normalized: true });
      attributes.COLOR_0 = attr(s.v, 'VEC3', 5121, 4, (b, o, v) => { for (let k = 0; k < 3; k++) b.writeUInt8(u8(v.c[k]), o + k); }, { normalized: true });
    }
    if (s.v.length > 65535) throw new Error(`${s.name}: ${s.v.length} vertices do not fit 16-bit indices`);
    const idx = Buffer.alloc(s.i.length * 2);
    s.i.forEach((x, k) => idx.writeUInt16LE(x, k * 2));
    accessors.push({ bufferView: view(idx, { target: 34963 }), componentType: 5123, count: s.i.length, type: 'SCALAR' });
    meshes.push({ name: s.name, extras: { parts: s.parts }, primitives: [{ attributes, indices: accessors.length - 1, material: 0 }] });
    nodes.push({ name: s.name, mesh: meshes.length - 1, translation: mid, scale: [half, half, half] });
    console.log(`${s.name}: ${s.i.length / 3} triangles, ${s.v.length} vertices, ${s.parts.length} parts`);
  }
  return { nodes, meshes, accessors, views, view, chunks, data };
}

/** Packs geometry, the file's one material with its pictures and the scene's extras into a .glb and its .glb.js copy. */
function writeGlb(key, { nodes, meshes, accessors, views, view, chunks }, materials, extras) {
  const images = []; const textures = []; const samplers = [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }];
  const texture = (webp, name) => {
    images.push({ name, mimeType: 'image/webp', bufferView: view(webp) });
    textures.push({ sampler: 0, extensions: { EXT_texture_webp: { source: images.length - 1 } } });
    return { index: textures.length - 1 };
  };
  // the light pictures stay inside their edges; GLTFLoader loads only pictures a material names
  const lightTexture = (png, name) => {
    images.push({ name, mimeType: 'image/png', bufferView: view(png) });
    textures.push({ sampler: 1, source: images.length - 1 });
    return { index: textures.length - 1 };
  };
  const json = {
    asset: { version: '2.0', generator: 'Blobby Worlds build_ruins_corner.mjs' },
    extensionsUsed: ['KHR_mesh_quantization', 'EXT_texture_webp'], extensionsRequired: ['KHR_mesh_quantization', 'EXT_texture_webp'],
    scene: 0, scenes: [{ name: key, nodes: nodes.map((_, k) => k), extras }], nodes, meshes, accessors,
    materials: materials.map((m) => {
      samplers[1] = { magFilter: 9729, minFilter: m.lightFilter, wrapS: 33071, wrapT: 33071 };
      return {
        name: m.name,
        pbrMetallicRoughness: {
          baseColorFactor: [...m.color, 1], baseColorTexture: texture(m.picture, `${m.name} colour`), metallicFactor: 0, roughnessFactor: m.roughness,
          // the hero's light, in a slot this material never shows: the game takes the picture out
          ...(m.bodies ? { metallicRoughnessTexture: lightTexture(m.bodies, `${m.name} bodies`) } : {}),
        },
        ...(m.relief ? { normalTexture: texture(m.relief, `${m.name} relief`) } : {}),
        // no emissiveFactor, so nothing glows: the game moves this picture to its own uniform
        emissiveTexture: lightTexture(m.shadows, `${m.name} shadows`),
        occlusionTexture: { ...lightTexture(m.sky, `${m.name} sky`), ...(m.skyUv ? { texCoord: m.skyUv } : {}) },
      };
    }),
    samplers, textures, images, bufferViews: views,
  };
  const packed = Buffer.concat(chunks);
  const bin = Buffer.concat([packed, Buffer.alloc((4 - (packed.length % 4)) % 4)]);
  json.buffers = [{ byteLength: bin.length }];
  extras.contentHash = createHash('sha256').update(bin).digest('hex'); // ties what was measured to exactly these stones and pictures
  let head = Buffer.from(JSON.stringify(json));
  head = Buffer.concat([head, Buffer.alloc((4 - (head.length % 4)) % 4, 0x20)]);
  const top = Buffer.alloc(12); top.writeUInt32LE(0x46546c67, 0); top.writeUInt32LE(2, 4); top.writeUInt32LE(28 + head.length + bin.length, 8);
  const part = (type, b) => { const h = Buffer.alloc(8); h.writeUInt32LE(b.length, 0); h.writeUInt32LE(type, 4); return Buffer.concat([h, b]); };
  const glb = Buffer.concat([top, part(0x4e4f534a, head), part(0x004e4942, bin)]);
  const put = (name, data) => { const f = path.join(OUT, name); fs.writeFileSync(`${f}.part`, data); fs.renameSync(`${f}.part`, f); };
  fs.mkdirSync(OUT, { recursive: true });
  put(`${key}.glb`, glb);
  put(`${key}.glb.js`, `(function(g){g.__ENV_GLB_B64__=g.__ENV_GLB_B64__||{};g.__ENV_GLB_B64__["${key}"]="${glb.toString('base64')}";})(typeof window!=="undefined"?window:globalThis);\n`);
  console.log(`${key}.glb: ${(glb.length / 1024).toFixed(0)} KB`);
}

/** Raw RGB bytes to a .webp picture. Needs cwebp (brew install webp). */
function webp(rgb, width, height, quality) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruins-'));
  const ppm = path.join(dir, 'a.ppm'); const out = path.join(dir, 'a.webp');
  fs.writeFileSync(ppm, Buffer.concat([Buffer.from(`P6\n${width} ${height}\n255\n`), Buffer.from(rgb)]));
  execFileSync('cwebp', ['-quiet', '-q', String(quality), '-m', '6', ppm, '-o', out]);
  const b = fs.readFileSync(out);
  fs.rmSync(dir, { recursive: true });
  return b;
}

// ---------- small maths ----------
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => mul(a, 1 / (Math.hypot(...a) || 1));
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const hash = (a, b = 0, c = 0) => { let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1442695041); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** Value noise, 0..1; repeats every `px` cells in x. */
function noise(x, y, seed = 0, px = 1 << 20) {
  const i = Math.floor(x); const j = Math.floor(y); const u = smooth(0, 1, x - i); const v = smooth(0, 1, y - j);
  const h = (a, b) => hash(((a % px) + px) % px, b, seed);
  return lerp(lerp(h(i, j), h(i + 1, j), u), lerp(h(i, j + 1), h(i + 1, j + 1), u), v);
}
let seed = 0;
const rnd = () => hash(++seed, 7, 3);
const between = (a, b) => a + (b - a) * rnd();

// ---------- the stone picture: its fields, in pixels (8 apart, so they don't bleed at a distance) ----------
const PIC = 1024;
const PXM = 200; // pixels a metre of the plain field
const PLAIN = { x: 0, y: 0, w: 1024, h: 504 };
const SHAFT = { x: 0, y: 512, w: 1024, h: 248 };
const CIRCLE = { x: 0, y: 768, w: 256, h: 256 };
const MOONS = { x: 264, y: 768, w: 760, h: 112 };
const LEAVES = { x: 264, y: 888, w: 760, h: 136 };
const CIRCLE_M = 1.95; // metres the circle's square covers on the stone
const at = (f, u, v) => [(f.x + 0.5 + clamp(u) * (f.w - 1)) / PIC, (f.y + 0.5 + clamp(v) * (f.h - 1)) / PIC];

// ---------- collecting stones ----------
const solids = []; // [x, z, radius, top, he can stand on it]
const clear = []; // [x, z, radius]: no plant stands here
const slabs = []; // [x, z, half x, half z, yaw]: the ground picture darkens its rim
let charts = 0;
const WHITE = [1, 1, 1];
const DARK = [0.4, 0.34, 0.27];
function stoneShape(name) {
  const s = new Shape(name, 'RuinsStone');
  s.raw = []; // triangles wait here until the light picture's places are known
  s.named = (part, make) => { const from = s.raw.length; make(); s.parts.push([part, from * 3, (s.raw.length - from) * 3]); };
  return s;
}
/** A triangle, wound to face the way its corners point. Corners: { p, n, uv, c, q: [metres in its chart] }. */
function tri(shape, chart, a, b, c) {
  const g = cross(sub(b.p, a.p), sub(c.p, a.p));
  if (Math.hypot(...g) < 1e-6) return;
  const [B, C] = dot(g, add(add(a.n, b.n), c.n)) < 0 ? [c, b] : [b, c];
  shape.raw.push({ chart, v: [a, B, C] });
}
/** Soil and a little moss at the foot, paler where a stone faces the sky. */
function colour(p, n, tint, k) {
  const above = p[1] - heightAt(p[0], p[2]);
  const soil = 1 - smooth(0.05, 0.55, above + 0.35 * (noise(p[0] * 3, p[2] * 3 + p[1], 5) - 0.5));
  let c = [tint[0] * k, tint[1] * k, tint[2] * k];
  if (n[1] > 0.6) c = mul(c, 1.07);
  c = [c[0] * lerp(1, 0.8, soil), c[1] * lerp(1, 0.73, soil), c[2] * lerp(1, 0.62, soil)];
  const moss = soil * smooth(0.45, 0.75, noise(p[0] * 2.2 + p[1], p[2] * 2.2, 9)) + 0.6 * smooth(0.7, 0.85, noise(p[0] * 1.6, p[2] * 1.6 + p[1] * 2, 11)) * smooth(0.6, 0.9, n[1]);
  // gentle: a strong patch shows the big triangles of a square foot
  return [lerp(c[0], c[0] * 0.76, moss), lerp(c[1], c[1] * 0.94, moss), lerp(c[2], c[2] * 0.58, moss)].map((x) => clamp(x));
}
/** A stone's own colour: lighter or darker, warmer or greyer than its neighbours. */
function tint() {
  const l = between(0.78, 0.93); const w = rnd() - 0.5;
  return [l * (1 + 0.09 * w), l, l * (1 - 0.16 * w)];
}
/** Place and directions: local (x, y, z) stands at o + x*X + y*Y + z*Z. */
const frame = (o, yaw = 0) => ({ o, x: [Math.cos(yaw), 0, -Math.sin(yaw)], y: [0, 1, 0], z: [Math.sin(yaw), 0, Math.cos(yaw)] });
const world = (f, p) => add(f.o, add(mul(f.x, p[0]), add(mul(f.y, p[1]), mul(f.z, p[2]))));

/**
 * A stone with six faces and wide soft bevels. corners[i] are world places, bit 0 of i = x side, bit 1 = y, bit 2 = z.
 * Faces 0..5 are -x +x -y +y -z +z. A face not in `show` is a joint: only its dark rim is drawn.
 * opt: { b: bevel or (corner) => bevel, show: [faces], tint, paint(colour, place, normal), pic(face, p, u, v) -> [u,v] of the stone picture or null }
 */
function hex(shape, corners, opt = {}) {
  const { b = 0.045, show = [0, 1, 3, 4, 5] } = opt;
  const own = opt.tint || tint();
  const mid = mul(corners.reduce(add), 1 / 8);
  const faces = [0, 1, 2, 3, 4, 5].map((f) => {
    const a = f >> 1; const s = f & 1;
    const cs = corners.filter((_, i) => ((i >> a) & 1) === s);
    let n = norm(cross(sub(cs[3], cs[0]), sub(cs[2], cs[1])));
    const centre = mul(cs.reduce(add), 0.25);
    if (dot(n, sub(centre, mid)) < 0) n = mul(n, -1);
    const up = Math.abs(n[1]) > 0.7 ? [0, 0, -1] : [0, 1, 0];
    const right = norm(cross(up, n)); const top = cross(n, right);
    const us = cs.map((p) => dot(p, right)); const vs = cs.map((p) => dot(p, top));
    const u0 = Math.min(...us); const v1 = Math.max(...vs);
    const w = Math.max(...us) - u0; const h = v1 - Math.min(...vs);
    const scale = Math.min(PXM, (PLAIN.w - 2) / Math.max(w, 1e-3), (PLAIN.h - 2) / Math.max(h, 1e-3));
    const off = [rnd() * Math.max(0, PLAIN.w - w * scale - 1), rnd() * Math.max(0, PLAIN.h - h * scale - 1)];
    return { n, right, top, u0, v1, scale, off, chart: charts++ };
  });
  const point = (i, a) => {
    let p = corners[i];
    for (let k2 = 0; k2 < 3; k2++) if (k2 !== a) p = add(p, mul(norm(sub(corners[i ^ (1 << k2)], corners[i])), Math.min(typeof b === 'function' ? b(i) : b, Math.hypot(...sub(corners[i ^ (1 << k2)], corners[i])) / 3)));
    return p;
  };
  const shown = (f) => show.includes(f);
  const vert = (i, a, onto) => {
    const f = a * 2 + ((i >> a) & 1); const F = faces[onto];
    const p = point(i, a);
    const u = dot(p, F.right) - F.u0; const v = F.v1 - dot(p, F.top);
    const uv = (opt.pic && opt.pic(onto, p)) || [(F.off[0] + u * F.scale) / PIC, (F.off[1] + v * F.scale) / PIC];
    const joint = !shown(f);
    const upper = !joint && (i & 2) && a !== 1 ? 1.09 : 1;
    const c = colour(p, faces[f].n, own, joint ? 0.5 : upper);
    return { p, n: faces[f].n, uv, q: [dot(p, F.right), -dot(p, F.top)], c: opt.paint ? opt.paint(c, p, faces[f].n) : c };
  };
  const quad = (list, onto) => {
    const v = list.map(([i, a]) => vert(i, a, onto));
    tri(shape, faces[onto].chart, v[0], v[1], v[2]); tri(shape, faces[onto].chart, v[0], v[2], v[3]);
  };
  for (const f of show) {
    const a = f >> 1; const [p, q] = [0, 1, 2].filter((x) => x !== a); const s = (f & 1) << a;
    quad([[s, a], [s | (1 << p), a], [s | (1 << p) | (1 << q), a], [s | (1 << q), a]], f);
  }
  if (!b) return;
  for (let c = 0; c < 3; c++) {
    const [p, q] = [0, 1, 2].filter((x) => x !== c);
    for (let s = 0; s < 4; s++) {
      const i = ((s & 1) << p) | ((s >> 1) << q);
      const fp = p * 2 + (s & 1); const fq = q * 2 + (s >> 1);
      if (shown(fp) || shown(fq)) quad([[i, p], [i | (1 << c), p], [i | (1 << c), q], [i, q]], shown(fp) ? fp : fq);
    }
  }
  for (let i = 0; i < 8; i++) {
    const onto = [0, 1, 2].map((a) => a * 2 + ((i >> a) & 1)).find(shown);
    if (onto !== undefined) tri(shape, faces[onto].chart, vert(i, 0, onto), vert(i, 1, onto), vert(i, 2, onto));
  }
}
/** A box in a frame, its corners moved a little. half = [x, y, z] half sizes. */
function box(shape, f, c, half, opt = {}) {
  const j = opt.jit === undefined ? 0.014 : opt.jit;
  hex(shape, [0, 1, 2, 3, 4, 5, 6, 7].map((i) => world(f, [0, 1, 2].map((a) => c[a] + ((i >> a) & 1 ? half[a] : -half[a]) + between(-j, j)))), opt);
}

/**
 * A turned stone round the frame's y axis: rings[j] = { y, r: (k) => radius, lift: (k) => y added, k: brightness }.
 * n columns; a column in `crease` keeps a hard fold. uv(column, ring, side, place) gives the stone picture's place.
 * Returns the drawn places, ring by ring.
 */
function lathe(shape, f, rings, n, { crease = () => false, uv, own = tint(), cap = [], groove = 1 } = {}) {
  const P = rings.map((ring) => Array.from({ length: n + 1 }, (_, k) => {
    const t = (k % n) / n * 2 * Math.PI; const r = ring.r(k % n);
    return world(f, [Math.sin(t) * r, ring.y + (ring.lift ? ring.lift(k % n) : 0), Math.cos(t) * r]);
  }));
  const face = P.slice(0, -1).map((row, j) => Array.from({ length: n }, (_, k) => {
    let g = norm(cross(sub(P[j + 1][k + 1], row[k]), sub(P[j + 1][k], row[k + 1])));
    const t = (k + 0.5) / n * 2 * Math.PI;
    if (dot(g, sub(world(f, [Math.sin(t), 0, Math.cos(t)]), f.o)) < 0) g = mul(g, -1);
    return g;
  }));
  const normal = (j, k, s) => {
    let sum = [0, 0, 0];
    for (const jj of [j - 1, j]) if (face[jj]) for (const ss of crease(k % n) ? [s] : [(k + n - 1) % n, k % n]) sum = add(sum, face[jj][ss]);
    return norm(sum);
  };
  const chart = charts++;
  const along = [0];
  for (let j = 1; j < rings.length; j++) along.push(along[j - 1] + Math.hypot(rings[j].y - rings[j - 1].y, rings[j].r(0) - rings[j - 1].r(0)));
  const R = Math.max(...rings.map((ring) => ring.r(0)));
  const vert = (j, k, s) => {
    const nn = normal(j, k, s);
    const k2 = (rings[j].k === undefined ? 1 : rings[j].k) * (crease(k % n) ? groove : 1);
    return { p: P[j][k], n: nn, uv: uv(k, j, s, P[j][k]), q: [k / n * 2 * Math.PI * R, -along[j]], c: colour(P[j][k], nn, own, k2) };
  };
  for (let j = 0; j < rings.length - 1; j++) {
    for (let s = 0; s < n; s++) {
      tri(shape, chart, vert(j, s, s), vert(j, s + 1, s), vert(j + 1, s + 1, s));
      tri(shape, chart, vert(j, s, s), vert(j + 1, s + 1, s), vert(j + 1, s, s));
    }
  }
  for (const end of cap) lid(shape, f, P[end ? rings.length - 1 : 0], end, own);
  return P;
}
/** Closes a turned stone: a fan over the ring, its middle a little uneven. end 1 = upper, 0 = lower. */
function lid(shape, f, ring, end, own) {
  const chart = charts++;
  const n = ring.length - 1;
  const out = mul(f.y, end ? 1 : -1);
  const mid = add(mul(ring.slice(0, n).reduce(add), 1 / n), mul(out, between(-0.03, 0.05)));
  const inner = ring.map((p, k) => add(add(mid, mul(sub(p, mid), 0.55)), mul(out, 0.16 * (noise(k % n / 3, chart, 4) - 0.6))));
  const u0 = rnd() * (PLAIN.w - 360); const v0 = rnd() * (PLAIN.h - 360);
  const vert = (p, nn) => {
    const d = sub(p, mid); const q = [dot(d, f.x), dot(d, f.z)];
    return { p, n: nn, uv: [(u0 + 170 + q[0] * PXM) / PIC, (v0 + 170 + q[1] * PXM) / PIC], q, c: colour(p, nn, own, 0.9) };
  };
  const flat = (a, b, c) => {
    let g = norm(cross(sub(b, a), sub(c, a))); if (dot(g, out) < 0) g = mul(g, -1);
    const nn = norm(add(mul(g, 3), out));
    tri(shape, chart, vert(a, nn), vert(b, nn), vert(c, nn));
  };
  for (let k = 0; k < n; k++) { flat(ring[k], ring[k + 1], inner[k + 1]); flat(ring[k], inner[k + 1], inner[k]); flat(inner[k], inner[k + 1], mid); }
}

// ---------- column pieces ----------
const GROOVES = 16;
const DRUM_CIRCLE_M = 1.12; // metres the circle's square covers on a fallen drum: the drum is as long, so its joints are the picture's edges
const shaftR = (t) => lerp(0.682, 0.628, t) + 0.016 * Math.sin(Math.PI * t);
/**
 * One drum of a shaft, lo..hi up the frame's axis. t0, t1 = where on the whole shaft (for taper).
 * broken: [lower, upper] ragged ends. circle: smooth, with the large carved circle looking along that direction.
 */
function drum(shape, name, f, lo, hi, t0, t1, { broken = [0, 0], circle = null, scale = 1, breaks = '', rim = 0.04 } = {}) {
  const n = GROOVES * 2; const own = tint();
  const depth = 0.045;
  // the side that bears the circle is smooth: k = a column, or a side's middle (k + 0.5)
  const carved = (k) => circle && dot(world(f, [Math.sin(k / n * 2 * Math.PI), 0, Math.cos(k / n * 2 * Math.PI)]), circle) - dot(f.o, circle) > 0.55;
  const h = hi - lo; const mid = (lo + hi) / 2;
  const ragged = (end, amount) => { const s = ++seed; return (k) => amount * (noise(k / n * 7, s, 2, 7) - 0.5) * 2 * (end ? 1 : -1); };
  const rings = [];
  const ring = (y, inset, extra = {}) => {
    const t = lerp(t0, t1, (y - lo) / h);
    rings.push({ y, r: (k) => (shaftR(t) - (k % 2 && !carved(k) ? depth : 0)) * scale - inset, ...extra });
  };
  // a fallen length's ragged ends draw in more, so its solid fits them
  if (broken[0]) { const l = ragged(false, 0.14); ring(lo, rim, { lift: l, k: 0.95 }); ring(lo + 0.16, 0, { lift: (k) => l(k) * 0.4 }); } else { ring(lo, 0.028, { k: 0.48 }); ring(lo + 0.045, 0); }
  ring(mid + 0.001, 0);
  if (broken[1]) { const l = ragged(true, 0.14); ring(hi - 0.24, 0, { lift: (k) => l(k) * 0.4 }); ring(hi, rim, { lift: l, k: 1.05 }); } else { ring(hi - 0.045, 0); ring(hi, 0.028, { k: 0.48 }); }
  const centre = world(f, [0, mid, 0]);
  const rise = circle ? norm(cross(circle, f.y)) : null;
  const upv = rise && (rise[1] < 0 ? mul(rise, -1) : rise);
  const shift = (seed % 5) / 5;
  let drawn;
  shape.named(name, () => {
    drawn = lathe(shape, f, rings, n, {
      own, crease: (k) => k % 2 === 1 && !carved(k), groove: 0.83,
      uv: (k, j, s, p) => {
        const y = rings[j].y;
        if (carved(s + 0.5)) {
          const d = sub(p, centre);
          const right = norm(cross(upv, circle));
          return at(CIRCLE, 0.5 + dot(d, right) / DRUM_CIRCLE_M, 0.5 - dot(d, upv) / DRUM_CIRCLE_M);
        }
        return [k / n, (SHAFT.y + 2 + (1 - clamp((y - lo) / h)) * (SHAFT.h - 5) * clamp(h / 1.4 + shift * 0.1)) / PIC];
      },
    });
  });
  // a flat broken end has its own name, so the shaft's direction rule does not count it
  if (broken[0]) shape.named(`${breaks} a`, () => lid(shape, f, drawn[0], 0, own));
  if (broken[1]) shape.named(broken[0] ? `${breaks} b` : breaks, () => lid(shape, f, drawn[drawn.length - 1], 1, own));
}
/** The leafy head of a column, 0.66 high from the frame's origin, under a wide flat stone. */
function capital(shape, f) {
  const n = 20; const own = tint();
  const leaf = (k, a) => (k % 2 ? 0 : a);
  const rings = [[0, 0.63, 0, 0.55], [0.05, 0.68, 0, 0.9], [0.1, 0.65, 0, 0.8], [0.3, 0.7, 0.05, 1], [0.4, 0.8, 0.055, 1.06], [0.46, 0.73, 0.02, 0.8]]
    .map(([y, r, a, k]) => ({ y, r: (c) => r + leaf(c, a), k }));
  lathe(shape, f, rings, n, { own, uv: (k, j, s) => at(LEAVES, ((s % 10) + (k - s)) / 10, 1 - rings[j].y / 0.46) });
  lid(shape, f, Array.from({ length: n + 1 }, (_, k) => world(f, [Math.sin(k / n * 2 * Math.PI) * 0.63, 0, Math.cos(k / n * 2 * Math.PI) * 0.63])), 0, mul(own, 0.7));
  box(shape, f, [0, 0.555, 0], [0.82, 0.105, 0.82], { b: 0.05, show: [0, 1, 2, 3, 4, 5], tint: own });
}
/** A thin dark disc in the joint between two drums, like old mortar, so no light shows through. */
function mortar(shape, f, y, r = 0.65) {
  const uv = at(PLAIN, 0.5, 0.5);
  for (const side of [1, -1]) {
    const chart = charts++;
    const vert = (t, rr) => { const p = world(f, [Math.sin(t) * rr, y, Math.cos(t) * rr]); return { p, n: mul(f.y, side), uv, q: [Math.sin(t) * rr, Math.cos(t) * rr], c: colour(p, [0, 0, 0], DARK, 1) }; };
    for (let k = 0; k < GROOVES; k++) tri(shape, chart, vert(0, 0), vert(k / GROOVES * 2 * Math.PI, r), vert((k + 1) / GROOVES * 2 * Math.PI, r));
  }
}
/** A column: square foot, round base, grooved drums, and its head or a broken end. */
function column(x, z, height, yaw, broken) {
  const y = heightAt(x, z); const f = frame([x, y, z], yaw); const id = `${x} ${z}`;
  columns.named(`foot ${id}`, () => {
    box(columns, f, [0, 0.025, 0], [0.76, 0.2, 0.76], { b: 0.05, jit: 0.008 });
    const own = tint();
    lathe(columns, f, [[0.2, 0.74, 0.7], [0.29, 0.78, 1], [0.38, 0.73, 1], [0.45, 0.665, 0.55], [0.53, 0.73, 1], [0.6, 0.72, 1], [0.68, 0.655, 0.55]].map(([h, r, k]) => ({ y: h, r: () => r, k })), 18,
      { own, uv: (k, j) => [k / 18, (SHAFT.y + SHAFT.h - 8 - j * 14) / PIC] });
  });
  const top = broken ? height : height - 0.66; const bottom = 0.66;
  const cuts = [bottom];
  while (top - cuts[cuts.length - 1] > 1.65) cuts.push(cuts[cuts.length - 1] + between(0.98, 1.38));
  if (top - cuts[cuts.length - 1] > 1.4) cuts.push((cuts[cuts.length - 1] + top) / 2);
  cuts.push(top);
  const whole = broken ? 4.4 : top - bottom;
  for (let i = 0; i + 1 < cuts.length; i++) {
    const g = frame([x + between(-0.012, 0.012), y, z + between(-0.012, 0.012)], yaw + between(-0.09, 0.09));
    const last = i + 2 === cuts.length;
    drum(columns, `shaft ${id}`, g, cuts[i] - (i ? 0.008 : 0), cuts[i + 1], (cuts[i] - bottom) / whole, (cuts[i + 1] - bottom) / whole,
      { broken: [0, broken && last ? 1 : 0], breaks: `break ${id}` });
  }
  columns.named(`mortar ${id}`, () => cuts.slice(0, -1).forEach((h, i) => mortar(columns, f, i ? h - 0.002 : h + 0.012)));
  if (!broken) columns.named(`head ${id}`, () => capital(columns, frame([x, y + top, z], yaw + between(-0.02, 0.02))));
  solids.push([x, z, 0.72, y + height, 1]); clear.push([x, z, 1]);
}

const arch = stoneShape('stone_arch');
const columns = stoneShape('stone_columns');
const fallen = stoneShape('stone_fallen');
const obelisk = stoneShape('stone_obelisk');
const path_ = stoneShape('stone_path');

// ---------- columns and lintel ----------
const CUT = Math.min(heightAt(60, -15) + 5.55, heightAt(66, -18) + 5.95);
for (const [x, z, h, yaw, broken] of [[54, -14, 4.95, 0.12], [54, -2, 1.8, 0.5, true], [60, -15, CUT - heightAt(60, -15), 0.46], [60, -3, 5.15, 0.35],
  [66, -18, CUT - heightAt(66, -18), 0.46], [66, -2, 2.75, -0.3, true], [74, -17, 5.15, -0.15], [74, -3, 5.55, 0.22]]) column(x, z, h, yaw, broken);
{
  const f = frame([63, CUT, -16.5], Math.atan2(3, 6));
  let from = -3.8;
  [2.55, 2.45, 2.6].forEach((len, i) => {
    columns.named(`lintel ${i + 1}`, () => box(columns, f, [from + len / 2, 0.325, 0], [len / 2 - 0.006, 0.325, 0.575], { b: 0.055, show: [0, 1, 2, 3, 4, 5], jit: 0.02 }));
    from += len;
  });
}

// ---------- the arch: local x = through the wall, z = along it ----------
{
  const base = heightAt(50, -6); const f = frame([50, base, -6]);
  const VC = 3.1; const R0 = 1.95; const R1 = 2.55; const W = 3.25;
  const ALL = [0, 1, 2, 3, 4, 5];
  const faceZ = (sd) => (sd > 0 ? 5 : 4); // the post's outer end
  for (const sd of [-1, 1]) {
    const c = sd * 2.6;
    arch.named(`arch post ${sd > 0 ? 'b' : 'a'}`, () => {
      box(arch, f, [0, 0.03, c], [0.76, 0.28, 0.78], { b: 0.06 });
      let y = 0.31;
      for (let k = 0; k < 5; k++) {
        const h = 0.505; const cy = y + h / 2;
        if ((k + (sd > 0)) % 2) {
          const cut = between(-0.18, 0.18);
          box(arch, f, [0, cy, c + (-0.65 + cut) / 2], [0.62, h / 2 - 0.001, (cut + 0.65) / 2 - 0.001], { show: [0, 1, sd < 0 ? 4 : 5, ...(sd > 0 ? [4] : [])] });
          box(arch, f, [0, cy, c + (0.65 + cut) / 2], [0.62, h / 2 - 0.001, (0.65 - cut) / 2 - 0.001], { show: [0, 1, sd > 0 ? 5 : 4, ...(sd < 0 ? [5] : [])] });
        } else {
          box(arch, f, [-0.312, cy, c], [0.308, h / 2 - 0.001, 0.65], { show: [0, 4, 5] });
          box(arch, f, [0.312, cy, c], [0.308, h / 2 - 0.001, 0.65], { show: [1, 4, 5] });
        }
        y += h;
      }
      box(arch, f, [0, 2.968, c], [0.73, 0.132, 0.755], { b: 0.055, show: ALL });
    });
    // two courses above the post, their inner ends cut by the arch ring
    arch.named(`arch wall ${sd > 0 ? 'b' : 'a'}`, () => {
      for (let k = 0; k < 2; k++) {
        const y0 = VC + k * 0.51; const y1 = y0 + 0.51;
        const zin = (y) => Math.sqrt(Math.max(0, (R1 + 0.012) ** 2 - (y - VC) ** 2));
        const pieces = k ? [[null, 2.72], [2.72, W]] : [[null, W]];
        for (const [a, b] of pieces) {
          hex(arch, [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
            const y = i & 2 ? y1 - 0.001 : y0 + 0.001;
            const z = i & 4 ? (sd > 0 ? b - 0.001 : -(a === null ? zin(y) : a + 0.001)) : (sd > 0 ? (a === null ? zin(y) : a + 0.001) : -(b - 0.001));
            return world(f, [(i & 1 ? 0.595 : -0.595) + between(-0.012, 0.012), y, z]);
          }), { b: 0.038, show: b === W ? [0, 1, faceZ(sd)] : [0, 1] });
        }
      }
    });
    // the upper corner: one carved stone on both faces, round the large circle
    arch.named(`arch circle ${sd > 0 ? 'b' : 'a'}`, () => panel(arch, f, sd, 0.6));
  }
  function panel(shape, fr, sd, x) {
    const y0 = VC + 1.02; const y1 = 5.646; const own = tint(); const b = 0.045;
    const centre = [2.28, 4.88];
    const low = (z) => Math.max(y0, VC + Math.sqrt(Math.max(0, (R1 + 0.015) ** 2 - z * z)));
    const zs = [0.5, 0.8, 1.1, centre[0] - CIRCLE_M / 2, 1.6, 1.9, 2.2, 2.5, 2.8, 3.02, W];
    const line = zs.map((z) => [z, Math.min(low(z), y1 - 0.02), y1]);
    const inner = line.map(([z, a, c], i) => [clamp(z, zs[0] + b, W - b), a + Math.min(b, (c - a) / 3), c - Math.min(b, (c - a) / 3), i]);
    const u0 = rnd() * 300; const v0 = rnd() * 100;
    for (const side of [-1, 1]) {
      const chart = charts++;
      const n = [side, 0, 0];
      const v = (z, y, px, k, carved) => {
        const p = world(fr, [side * px, y, sd * z]);
        const uv = carved ? at(CIRCLE, 0.5 + side * -(sd * (z - centre[0])) / CIRCLE_M, 0.5 - (y - centre[1]) / CIRCLE_M)
          : [(u0 + z * PXM) / PIC, (v0 + (6 - y) * PXM) / PIC];
        return { p, n, uv, q: [-side * sd * z, -y], c: colour(p, n, own, k) };
      };
      const quad = (A, B, C, D) => { tri(shape, chart, A, B, C); tri(shape, chart, A, C, D); };
      for (let i = 0; i + 1 < zs.length; i++) {
        const [p, q] = [inner[i], inner[i + 1]]; const carved = zs[i] >= centre[0] - CIRCLE_M / 2 - 1e-6;
        quad(v(p[0], p[1], x, 1, carved), v(q[0], q[1], x, 1, carved), v(q[0], q[2], x, 1.04, carved), v(p[0], p[2], x, 1.04, carved));
      }
      // the bevel round it
      const out = x - b;
      for (let i = 0; i + 1 < zs.length; i++) {
        for (const [e, k] of [[1, 0.55], [2, 0.8]]) {
          quad(v(inner[i][0], inner[i][e], x, 1), v(inner[i + 1][0], inner[i + 1][e], x, 1), v(line[i + 1][0], line[i + 1][e], out, k), v(line[i][0], line[i][e], out, k));
        }
      }
      for (const [i, k] of [[0, 0.55], [zs.length - 1, 0.85]]) quad(v(inner[i][0], inner[i][1], x, 1), v(inner[i][0], inner[i][2], x, 1), v(line[i][0], line[i][2], out, k), v(line[i][0], line[i][1], out, k));
    }
    // the wall's end
    const end = sd > 0 ? 5 : 4;
    hex(shape, [0, 1, 2, 3, 4, 5, 6, 7].map((i) => world(fr, [(i & 1 ? 1 : -1) * (x - b), i & 2 ? y1 : y0, sd * (i & 4 ? (sd > 0 ? W : W - 0.02) : (sd > 0 ? W - 0.02 : W))])), { b: 0, show: [end], tint: own });
  }
  // the ring: thirteen wedge stones, the keystone standing a little proud
  arch.named('arch ring', () => {
    const N = 13;
    for (let k = 0; k < N; k++) {
      const key = k === 6; const half = Math.PI / N / 2; const a = ((k + 0.5) / N - 0.5) * Math.PI;
      const r0 = R0 + (key ? -0.04 : between(-0.008, 0.008)); const r1 = key ? R1 + 0.13 : R1;
      const x = (key ? 0.69 : 0.645) + between(-0.012, 0.012);
      hex(arch, [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
        const r = i & 2 ? r1 : r0; const t = a + (i & 4 ? half - 0.0005 : -half + 0.0005);
        return world(f, [i & 1 ? x : -x, VC + r * Math.cos(t), r * Math.sin(t)]);
      }), { b: 0.04, show: key ? ALL : [0, 1, 2, 3], tint: tint().map((c) => Math.min(1, c * 1.04)) });
    }
  });
  // dark stone behind the joints, so no light shows through
  arch.named('arch core', () => {
    for (const sd of [-1, 1]) box(arch, f, [0, 1.55, sd * 2.6], [0.56, 1.5, 0.6], { b: 0, jit: 0, show: [0, 1, 4, 5], tint: DARK });
    const n = 16; const edge = 3.21;
    for (let k = 0; k < n; k++) {
      const z = (i) => -edge + (k + i) * 2 * edge / n;
      const y = (zz) => Math.min(5.6, VC + Math.sqrt(Math.max(0, (R0 + 0.12) ** 2 - zz * zz)));
      hex(arch, [0, 1, 2, 3, 4, 5, 6, 7].map((i) => world(f, [i & 1 ? 0.554 : -0.554, i & 2 ? 5.66 : y(z(i >> 2)), z(i >> 2)])), { b: 0, show: [0, 1, 2, ...(k ? [] : [4]), ...(k < n - 1 ? [] : [5])], tint: DARK });
    }
  });
  // the row of small moons, and the cornice with one stone missing
  arch.named('arch frieze', () => {
    const len = 2 * (W + 0.02) / 3;
    for (let k = 0; k < 3; k++) {
      const z0 = -W - 0.02 + k * len;
      box(arch, f, [0, 5.85, z0 + len / 2], [0.635, 0.198, len / 2 - 0.005], {
        b: 0.028, show: ALL, jit: 0.008,
        pic: (face, p) => face < 2 && at(MOONS, (p[2] - f.o[2] - z0) / len * 0.66 + k * 0.17, (base + 6.048 - p[1]) / 0.396),
      });
    }
  });
  arch.named('arch cornice', () => {
    const len = (2 * W + 0.08) / 6;
    for (let k = 1; k < 6; k++) box(arch, f, [0, 6.225, -W - 0.04 + (k + 0.5) * len], [0.73, 0.176, len / 2 - 0.006], { b: 0.05, show: ALL, jit: 0.02 });
  });
  for (const sd of [-1, 1]) { clear.push([50, -6 + sd * 2.6, 1.05]); }
}

for (const z of [-8.6, -3.4]) solids.push([50, z, 0.74, drawnTop(arch, 50, z, 0.74), 1]);

// ---------- the fallen column ----------
const A = [58.35, 0.55]; const B = [54.05, -4.75];
const LONG = Math.hypot(B[0] - A[0], B[1] - A[1]);
const along = [(B[0] - A[0]) / LONG, (B[1] - A[1]) / LONG];
{
  const lieAt = (s, turn, tip = 0) => {
    const c = Math.cos(turn); const sn = Math.sin(turn);
    const d = norm([along[0] * c - along[1] * sn, tip, along[0] * sn + along[1] * c]);
    const x = norm(cross(d, [0, 1, 0]));
    const px = A[0] + along[0] * s; const pz = A[1] + along[1] * s;
    return { o: [px, heightAt(px, pz) + 0.55, pz], x, y: d, z: cross(x, d) };
  };
  const side = norm([-along[1], 0, along[0]]);
  const toPath = side[2] < 0 ? side : mul(side, -1);
  // three broken lengths: [turn, where its drums meet, the drum with a circle]
  [[0.02, [0, 0.62, 0.62 + DRUM_CIRCLE_M, 2.15], 1], [-0.035, [2.27, 3.02, 3.82]], [0.02, [3.92, 5.42 - DRUM_CIRCLE_M, 5.42, 5.95], 1]].forEach(([turn, cuts, bears], i) => {
    const m = (cuts[0] + cuts[cuts.length - 1]) / 2;
    for (let d = 0; d + 1 < cuts.length; d++) {
      const g = lieAt(m, turn); const r = between(-0.06, 0.06); // each drum a hair turned round its own axis
      [g.x, g.z] = [add(mul(g.x, Math.cos(r)), mul(g.z, -Math.sin(r))), add(mul(g.z, Math.cos(r)), mul(g.x, Math.sin(r)))];
      const last = d + 2 === cuts.length;
      drum(fallen, `fallen shaft ${i + 1}`, g, cuts[d] - m - (d ? 0.008 : 0), cuts[d + 1] - m, cuts[d] / 6, cuts[d + 1] / 6,
        { broken: [d ? 0 : 1, last ? 1 : 0], breaks: `fallen break ${i + 1}${d ? 'b' : 'a'}`, scale: 1.04, circle: d === bears ? toPath : null, rim: 0.05 });
    }
    fallen.named(`fallen mortar ${i + 1}`, () => cuts.slice(1, -1).forEach((h) => mortar(fallen, lieAt(m, turn), h - m - 0.002, 0.68)));
  });
  const head = lieAt(6.12, 0.17, -0.07);
  head.o[1] += 0.12;
  fallen.named('fallen head', () => capital(fallen, head));
}

// ---------- the obelisk ----------
{
  const y = heightAt(70, -10);
  const step = (name, n, r0, r1, from, to, inner) => obelisk.named(name, () => {
    for (let k = 0; k < n; k++) {
      hex(obelisk, [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
        const t = (k + (i >> 2)) / n * 2 * Math.PI; const r = i & 1 ? (i & 2 ? r1 : r0) : inner;
        return [70 + Math.sin(t) * r, y + (i & 2 ? to : from), -10 + Math.cos(t) * r];
      }), { b: 0.055, show: [1, 3] });
    }
  });
  step('obelisk step 1', 12, 3.9, 3.4, -0.12, 0.85, 2.3);
  step('obelisk step 2', 8, 2.7, 2.3, 0.72, 1.32, 0.9);
  obelisk.named('obelisk shaft', () => {
    const lo = 0.65; const hi = 14.15; const r = (h) => lerp(1.35, 0.55, (h - lo) / (hi - lo));
    let h = lo;
    const f = frame([70, y, -10]);
    for (let k = 0; k < 9; k++) {
      const to = k === 8 ? hi : h + (hi - lo) / 9 * between(0.85, 1.15);
      const rings = [[h - 0.006, r(h) - 0.035, 0.5], [h + 0.05, r(h + 0.05), 1], [to - 0.05, r(to - 0.05), 1.05], [to, r(to) - 0.035, 0.5]]
        .map(([yy, rr, kk]) => ({ y: yy, r: () => rr, k: kk }));
      const u = rnd() * 3; const v = rnd();
      lathe(obelisk, f, rings, 6, {
        crease: () => true, cap: k === 8 ? [1] : [],
        // each side takes its own window of the plain field
        uv: (kk, j, s) => [((u + s * 1.7) % 4 * 220 + (kk - s) * r(h) * PXM) / PIC, (4 + v * (PLAIN.h - 8 - 1.75 * PXM) + (to - rings[j].y) * PXM * Math.min(1, 1.6 / (to - h))) / PIC],
      });
      h = to;
    }
  });
  // short stacks, so each step's sloping side is solid about as high as it is drawn
  solids.push([70, -10, 3.77, y + 0.3, 1], [70, -10, 3.6, y + 0.6, 1], [70, -10, 3.42, y + 0.85, 1], [70, -10, 2.58, y + 1.08, 1], [70, -10, 2.38, y + 1.32, 1],
    [70, -10, 1.23, y + 2.6, 0], [70, -10, 1.13, y + 14.15, 0]);
  clear.push([70, -10, 4.05]);
}

// ---------- loose stones and worn paving ----------
/** The highest drawn point of a shape's triangles within r of (x, z), seen from above. */
function drawnTop(shape, x, z, r) {
  let top = -Infinity;
  for (const { v } of shape.raw) {
    for (const w of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5], [1 / 3, 1 / 3, 1 / 3]]) {
      const p = [0, 1, 2].map((a) => v[0].p[a] * w[0] + v[1].p[a] * w[1] + v[2].p[a] * w[2]);
      if (p[1] > top && Math.hypot(p[0] - x, p[2] - z) < r) top = p[1];
    }
  }
  return top;
}
{
  const block = (name, x, z, half, yaw, roll, r) => {
    const g = frame([x, heightAt(x, z), z], yaw);
    g.x = norm(add(g.x, [0, roll, 0])); g.y = norm(cross(g.z, g.x));
    path_.named(name, () => box(path_, g, [0, half[1] - 0.09, 0], half, { b: 0.06, show: [0, 1, 3, 4, 5], jit: 0.018 }));
    solids.push([x, z, r, drawnTop(path_, x, z, r), 1]); clear.push([x, z, r + 0.25]);
  };
  block('block 1', 51.75, -10.75, [0.58, 0.19, 0.53], 0.75, 0.05, 0.64);
  block('block 2', 57.7, -12.9, [0.42, 0.24, 0.33], 0.5, -0.06, 0.43);

  // every slab follows the ground and stands less than 5 cm out of it
  const slab = (x, z, hx, hz, yaw) => {
    const f = frame([x, 0, z], yaw);
    path_.named(`slab ${slabs.length + 1}`, () => hex(path_, [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
      const p = world(f, [(i & 1 ? hx : -hx) * between(0.8, 1.08), 0, (i & 4 ? hz : -hz) * between(0.8, 1.08)]);
      return [p[0], heightAt(p[0], p[2]) + (i & 2 ? 0.045 : -0.12), p[2]];
    }), { b: 0.04, show: [0, 1, 3, 4, 5], tint: tint().map((c, k) => c * [0.74, 0.86, 0.96][k]) }));
    slabs.push([x, z, hx, hz, yaw]); clear.push([x, z, Math.max(hx, hz)]);
  };
  slab(50, -5.04, 0.55, 0.88, 0.02); slab(50, -6.94, 0.52, 0.86, -0.015);
  seed = 1000; // its own row of numbers, so a change to another stone never moves the paving
  for (let k = 0; k < 34; k++) {
    const x = 45.5 + 19 * (k + 0.6 * rnd()) / 34; const z = -6 - (x - 46) * 0.1667 + between(-1.4, 1.4); const s = between(0.32, 0.56);
    if (Math.abs(x - 50) < 1.2) continue;
    slab(x, z, s, s * between(0.62, 0.92), 0.16 + between(-0.4, 0.4) + (rnd() < 0.3 ? 0.8 : 0));
  }
}
// the fallen column's solids follow what is drawn
for (const s of [0.55, 1.3, 2.05, 2.8, 3.55, 4.3, 5.05, 5.7, 6.18]) {
  const x = A[0] + along[0] * s; const z = A[1] + along[1] * s;
  solids.push([x, z, s > 6 ? 0.72 : 0.7, drawnTop(fallen, x, z, 0.35), 1]); clear.push([x, z, 0.95]);
}

// one small round each side of its near end: the big rounds are too round for those corners
for (const side of [-0.33, 0.33]) {
  const x = A[0] + along[0] * 0.36 - along[1] * side; const z = A[1] + along[1] * 0.36 + along[0] * side;
  solids.push([x, z, 0.4, drawnTop(fallen, x, z, 0.3), 1]);
}

// ---------- the edge (story 164): a broken line of old half-sunk stones just outside the square ----------
// Not in `shapes`: these stones cast no stored shadow and all read one fully lit spot of the light picture.
const EDGE_SIDES = ['north', 'east', 'south', 'west'];
const EDGE_OUT = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // away from the square, a side
const edgeStones = EDGE_SIDES.map((side) => stoneShape(`stone_edge_${side}`));
const edgeBushes = EDGE_SIDES.map(() => []);
const edgeFlowers = EDGE_SIDES.map(() => []);
const FLOWER_COLOURS = [0xffffff, 0xffd21e, 0x3f8cff, 0x9a5cff, 0xff4f6a];
/** The place `t` metres along a side (clockwise from the north-west corner) and `out` metres outside it. */
const edgeAt = (side, t, out) => [[SQUARE.x0 + t, SQUARE.z0 - out], [SQUARE.x1 + out, SQUARE.z0 + t], [SQUARE.x1 - t, SQUARE.z1 + out], [SQUARE.x0 - out, SQUARE.z1 - t]][side];
/**
 * A worn squared block (the ruins' own hex), named once for all its pieces. A piece: a, b = half length and half
 * width; high, foot = its top and its underside over the ground; gap = its nearest corner's distance outside the
 * square; turn, tip, roll in radians; end = which end (-1, 1) is broken: slant = how far that end's top breaks
 * back, bite = one of its top corners is knocked off.
 */
function edgeStone(side, name, ...pieces) {
  const shape = edgeStones[side];
  shape.named(name, () => pieces.forEach(({ t, gap, a, b, high, foot, turn = 0, tip = 0, roll = 0, end = 1, slant = 0, bite = false }) => {
    const bitten = rnd() < 0.5 ? 0 : 1;
    const local = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
      const [sx, up, sz] = [i & 1 ? 1 : -1, i & 2, i >> 2];
      const p = [sx * a + between(-0.045, 0.045), up ? high + between(-0.04, 0.03) : foot, (sz ? b : -b) + between(-0.035, 0.035)];
      if (up && sx === end && slant) { p[0] -= end * Math.min(a * 0.7, slant * (sz === bitten ? 1.3 : 0.7)); p[1] -= between(0.03, 0.12); }
      if (up && sx === end && sz === bitten && bite) { p[0] -= end * between(0.08, 0.18); p[1] -= between(0.13, 0.22); p[2] *= 0.75; }
      return p;
    });
    // tipped and rolled, then turned along its side
    const turned = frame([0, 0, 0], (side % 2 ? Math.PI / 2 : 0) + turn);
    const places = local.map(([x, y, z]) => {
      const [y1, z1] = [y * Math.cos(tip) - z * Math.sin(tip), y * Math.sin(tip) + z * Math.cos(tip)];
      return world(turned, [x * Math.cos(roll) - y1 * Math.sin(roll), x * Math.sin(roll) + y1 * Math.cos(roll), z1]);
    });
    // moved out until its nearest corner is `gap` outside, and up or down until its top is `high`
    const [ox, oz] = EDGE_OUT[side]; const [bx, bz] = edgeAt(side, t, 0);
    const push = gap - Math.min(...places.map((p) => p[0] * ox + p[2] * oz));
    const [cx, cz] = [bx + ox * push, bz + oz * push];
    const lift = heightAt(cx, cz) + high - Math.max(...places.map((p) => p[1]));
    const bevels = places.map(() => between(0.04, 0.07));
    // older and greyer than the standing ruins, so they stand out of the bright grass
    const own = tint().map((c, k) => c * [0.76, 0.77, 0.8][k]);
    hex(shape, places.map((p) => [p[0] + cx, p[1] + lift, p[2] + cz]), { b: (i) => bevels[i], tint: own, paint: mossed });
  }));
}
/** The edge stones' thicker moss: over the tops, and in patches down the sides. */
function mossed(c, p, n) {
  const moss = smooth(0.42, 0.6, noise(p[0] * 1.9 + p[1] * 2, p[2] * 1.9, 201)) * (n[1] > 0.6 ? 1 : 0.7);
  return c.map((x, k) => x * lerp(1, [0.36, 0.66, 0.24][k], moss));
}
{
  seed = 5000; // its own row of numbers, so the edge never moves another stone
  const trail = vm.runInContext('Regions.getTrailWeight', game);
  const onPath = (side, t, out) => trail(...edgeAt(side, t, out)) > 0.1;
  const count = [0, 0, 0, 0];
  let laid = 0;
  const stone = (side, at) => edgeStone(side, `edge ${EDGE_SIDES[side]} ${++count[side]}`, at);
  // round all four sides in one go, so no gap grows at a corner: stretches of 2 to 5 m, gaps of 1.5 to 4 m
  for (let s = between(0, 1.5), k = 0; s < 191; k++) {
    const end = Math.min(191.5, s + between(2, 5));
    const hex = FLOWER_COLOURS[rnd() * FLOWER_COLOURS.length | 0];
    const bushy = k % 3 === 1;
    for (let t = s; t < end - 0.3;) {
      const side = Math.floor(t / 48); const along = t - side * 48;
      if (bushy) {
        const size = between(0.75, 1.15); const [x, z] = edgeAt(side, along + 0.5 * size, between(0.9, 1.5));
        if (trail(x, z) <= 0.1) edgeBushes[side].push([x, z, size, between(0, 6.28)].map((v) => +v.toFixed(2)));
        t += size * between(1.1, 1.5);
        continue;
      }
      const long = between(0.7, 1.55); const mid = along + long / 2;
      const fallen = rnd() < 0.2; // toppled, in front of its neighbours or behind them
      // a stone that would reach the path is left out: the blocks lie there
      if (![-long / 2, 0, long / 2].some((d) => onPath(side, mid + d, 0.9))) {
        const doubled = ++laid % 4 === 2; // every fourth carries a second, smaller one, turned a little
        const at = { t: mid, gap: between(0.55, 0.85), a: long / 2, b: between(0.27, 0.36), high: doubled ? between(0.6, 0.66) : between(0.62, 0.75),
          foot: -between(0.11, 0.24), turn: between(-0.3, 0.3), tip: between(-0.08, 0.08), roll: between(-0.08, 0.08),
          end: rnd() < 0.5 ? -1 : 1, slant: rnd() < 0.14 ? between(0.2, 0.34) : 0, bite: rnd() < 0.22 };
        stone(side, at);
        if (doubled) {
          stone(side, { t: mid + between(-0.15, 0.15) * long, gap: at.gap + between(0.02, 0.14), a: at.a * between(0.55, 0.75), b: at.b * between(0.7, 0.85),
            high: at.high + between(0.26, 0.34), foot: at.high - 0.09, turn: at.turn + between(0.2, 0.45) * (rnd() < 0.5 ? -1 : 1), roll: between(-0.05, 0.05),
            end: -at.end, bite: rnd() < 0.5 });
        }
        if (fallen) {
          const front = rnd() < 0.3;
          stone(side, { t: mid + between(-0.4, 0.4), gap: front ? 0.45 : between(1.45, 1.9), a: between(0.28, 0.48), b: between(0.19, 0.26),
            high: between(0.45, 0.58), foot: -between(0.15, 0.24), turn: between(-1.5, 1.5), tip: between(-0.3, 0.3), roll: between(0.25, 0.5) * (rnd() < 0.5 ? -1 : 1),
            end: rnd() < 0.5 ? -1 : 1, bite: rnd() < 0.5 });
        }
      }
      t += long + between(-0.04, 0.16);
    }
    // flowers in small groups at the stones' feet and between the bushes: [x, z, size, turn, colour]
    for (let g = bushy || rnd() < 0.45 ? 2 : 1; g > 0; g--) {
      const t = between(s, end); const out = rnd() < 0.75 ? between(0.3, 0.55) : between(1.3, 1.8);
      for (let i = 3 + (rnd() * 3 | 0); i > 0; i--) {
        const at = (t + between(-0.4, 0.4) + 192) % 192; const side = Math.floor(at / 48);
        const [x, z] = edgeAt(side, at - side * 48, out + between(-0.2, 0.2));
        if (trail(x, z) <= 0.1) edgeFlowers[side].push([+x.toFixed(2), +z.toFixed(2), +between(3.6, 5.2).toFixed(2), +between(0, 6.28).toFixed(2), hex]);
      }
    }
    s = end + between(1.5, 4);
  }
  // across the path where it leaves in the west: a fallen lintel, cracked in two, and a smaller block leaning on its end (z -6.5 to -1.5)
  const west = (z) => SQUARE.z1 - z; // metres along the west side
  edgeStone(3, 'edge block 1', { t: west(-5.5), gap: 0.5, a: 1.2, b: 0.4, high: 0.72, foot: -0.14, turn: 0.04, end: 1, slant: 0.16 },
    { t: west(-3.42), gap: 0.56, a: 0.73, b: 0.39, high: 0.58, foot: -0.16, turn: -0.13, roll: -0.06, end: 1, bite: true });
  edgeStone(3, 'edge block 2', { t: west(-2.15), gap: 0.62, a: 0.72, b: 0.34, high: 0.88, foot: -0.12, turn: -0.22, roll: 0.27, end: 1, bite: true });
  console.log(`edge: ${count.join(' ')} stones, ${edgeBushes.map((l) => l.length).join(' ')} bushes, ${edgeFlowers.map((l) => l.length).join(' ')} flowers`);
}

// ---------- the light picture's places ----------
/** Gives every chart its own rectangle of the square 0..1, all at one scale. */
function packCharts(shapes) {
  const boxes = new Map();
  for (const s of shapes) {
    for (const { chart, v } of s.raw) {
      const b = boxes.get(chart) || boxes.set(chart, [1e9, 1e9, -1e9, -1e9]).get(chart);
      for (const { q } of v) { b[0] = Math.min(b[0], q[0]); b[1] = Math.min(b[1], q[1]); b[2] = Math.max(b[2], q[0]); b[3] = Math.max(b[3], q[1]); }
    }
  }
  const gap = 4 / 1024; // 2 pixels at 512, so the halved sky shade doesn't bleed either
  const order = [...boxes.values()].sort((a, b) => (b[3] - b[1]) - (a[3] - a[1]));
  const fits = (scale) => {
    let x = gap; let y = gap; let row = 0;
    for (const b of order) {
      const w = (b[2] - b[0]) * scale; const h = (b[3] - b[1]) * scale;
      if (x + w + gap > 1) { x = gap; y += row + gap; row = 0; }
      if (w + 2 * gap > 1 || y + h + gap > 1) return false;
      b[4] = x; b[5] = y; x += w + gap; row = Math.max(row, h);
    }
    return true;
  };
  let lo = 0; let hi = 1;
  for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (fits(m)) lo = m; else hi = m; }
  fits(lo);
  console.log(`light picture: ${boxes.size} places, ${(lo * 1024).toFixed(0)} pixels a metre at 1024`);
  for (const s of shapes) {
    for (const { chart, v } of s.raw) {
      const b = boxes.get(chart);
      for (const w of v) w.uv2 = [b[4] + (w.q[0] - b[0]) * lo, b[5] + (w.q[1] - b[1]) * lo]; // the light program reads it too
      s.tri(...v.map((w) => ({ p: w.p, n: w.n, uv: w.uv, uv2: w.uv2, c: w.c })));
    }
  }
}
const shapes = [arch, columns, fallen, obelisk, path_];
packCharts(shapes);

// ---------- painting the stone picture ----------
/** Height (metres) and colour (sRGB) of the picture's pixel. */
function paint(x, y) {
  const fbm = (s, seedN) => noise(x / s, y / s, seedN, 1024 / s) * 0.6 + noise(x / s * 2, y / s * 2, seedN + 1, 2048 / s) * 0.3 + noise(x / s * 4, y / s * 4, seedN + 2, 4096 / s) * 0.1;
  const patch = fbm(128, 21); const warm = fbm(64, 31); const grain = noise(x / 4, y / 4, 41, 256) - 0.5; const soft = fbm(32, 51);
  let c = [178, 150, 107];
  const mix = (to, t) => { c = c.map((a, i) => lerp(a, to[i], clamp(t))); };
  mix([196, 146, 88], smooth(0.52, 0.75, warm) * 0.75);
  mix([158, 148, 124], smooth(0.52, 0.72, patch) * 0.8);
  mix([202, 182, 142], smooth(0.55, 0.78, fbm(64, 61)) * 0.6);
  const pit = smooth(0.74, 0.86, noise(x / 8, y / 8, 71, 128));
  const crackAt = Math.abs(noise(x / 128 + fbm(32, 81) * 0.5, y / 128, 83, 8) - 0.5);
  const crack = smooth(0.022, 0.006, crackAt) * smooth(0.55, 0.7, fbm(128, 85));
  let h = 0.014 * (soft - 0.5) + 0.02 * (fbm(128, 87) - 0.5) + 0.0025 * grain - 0.007 * pit - 0.008 * crack;
  let shade = 1 + 0.22 * (soft - 0.5) + 0.06 * grain - 0.09 * pit - 0.2 * crack;
  if (y >= SHAFT.y && y < SHAFT.y + SHAFT.h) {
    // weak and broad: strong thin streaks make a fallen length look like a log
    const streak = noise(x / 32, y / 96, 91, 32);
    mix([150, 126, 92], smooth(0.55, 0.85, streak) * 0.3);
    shade *= 1 + 0.08 * (noise(x / 8, y / 64, 93, 128) - 0.5);
  }
  if (x < CIRCLE.w && y >= CIRCLE.y) {
    const dx = x - 127.5; const dy = y - CIRCLE.y - 127.5; const r = Math.hypot(dx, dy);
    const ring = (at_, w) => smooth(w + 2.5, w - 1.5, Math.abs(r - at_));
    const ray = (a, b, len, wide) => smooth(1.5, -1.5, Math.abs(b) - wide * (1 - Math.abs(a) / len));
    const d = Math.SQRT1_2;
    const star = Math.max(ray(dx, dy, 74, 17), ray(dy, dx, 74, 17), ray((dx + dy) * d, (dx - dy) * d, 46, 12), ray((dx - dy) * d, (dx + dy) * d, 46, 12), smooth(15, 12, r));
    const groove = Math.max(ring(112, 6), ring(84, 4));
    h += 0.035 * star - 0.035 * groove;
    shade *= 1 - 0.42 * groove + 0.16 * star - 0.12 * smooth(84, 70, r) * (1 - star);
  }
  if (x >= MOONS.x && y >= MOONS.y && y < MOONS.y + MOONS.h) {
    const u = x - MOONS.x; const v = y - MOONS.y - 56; const k = Math.floor(u / 152); const cu = u - k * 152 - 62;
    const r = Math.hypot(cu, v);
    const disc = smooth(45, 42, r);
    // full, three quarters, half, crescent, and a thin one: a second circle takes the dark part away
    const bite = [999, 54, 33, 19, 9][k % 5];
    const moon = smooth(35, 32, r) * (k % 5 === 0 ? 1 : k % 5 === 2 ? smooth(-2, 2, cu) : smooth(32, 35, Math.hypot(cu + bite, v)));
    const sx = u - k * 152 - 134;
    const star = Math.max(smooth(1.5, -1.5, Math.abs(sx) - 8 * (1 - Math.abs(v) / 24)), smooth(1.5, -1.5, Math.abs(v) - 8 * (1 - Math.abs(sx) / 16)));
    const lines = smooth(3.5, 1.5, Math.abs(Math.abs(v) - 51));
    h += -0.02 * disc + 0.035 * moon + 0.015 * star - 0.012 * lines;
    shade *= 1 - 0.3 * disc + 0.5 * moon + 0.14 * star - 0.25 * lines;
  }
  if (x >= LEAVES.x && y >= LEAVES.y) {
    const u = ((x - LEAVES.x) % 152) - 76; const v = (y - LEAVES.y) / LEAVES.h; // 0 top of a leaf
    const wide = 66 * Math.pow(Math.sin(Math.PI * clamp(v * 0.62 + 0.12)), 0.8) * (1 + 0.07 * Math.sin(v * 38));
    const leaf = smooth(3, -3, Math.abs(u) - wide) * smooth(0.04, 0.09, v);
    const rib = smooth(5, 2, Math.abs(u)) * leaf;
    const veins = smooth(0.12, 0.04, Math.abs(((v * 5 + Math.abs(u) / 48) % 1) - 0.5)) * leaf * smooth(6, 14, Math.abs(u));
    h += 0.03 * leaf - 0.02 * rib - 0.008 * veins - 0.012 * leaf * smooth(wide * 0.5, 0, Math.abs(u));
    shade *= lerp(0.66, 1.08, leaf) - 0.18 * rib - 0.1 * veins;
  }
  return [h, c.map((a) => a * shade)];
}
const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toSrgb = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const heights = new Float32Array(PIC * PIC);
const paints = new Float32Array(PIC * PIC * 3);
for (let y = 0; y < PIC; y++) for (let x = 0; x < PIC; x++) { const [h, c] = paint(x, y); heights[y * PIC + x] = h; paints.set(c.map((a) => toLinear(clamp(a / 255))), (y * PIC + x) * 3); }
const relief = Buffer.alloc(PIC * PIC * 3);
for (let y = 0; y < PIC; y++) {
  for (let x = 0; x < PIC; x++) {
    const H = (i, j) => heights[clamp(j, 0, PIC - 1) * PIC + ((i + PIC) % PIC)];
    // green is up in the picture, which is down the rows
    const n = norm([-(H(x + 1, y) - H(x - 1, y)) * PXM / 2, (H(x, y + 1) - H(x, y - 1)) * PXM / 2, 1]);
    relief.set(n.map((a) => Math.round(a * 127.5 + 127.5)), (y * PIC + x) * 3);
  }
}

// ---------- the colour: exactly #897350 over all the stone ----------
const WANT = [0x89, 0x73, 0x50];
/** Pixels of a .webp picture as raw RGB bytes. Needs dwebp. */
function rgbOf(picture) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruins-'));
  fs.writeFileSync(path.join(dir, 'a.webp'), picture);
  execFileSync('dwebp', ['-quiet', path.join(dir, 'a.webp'), '-ppm', '-o', path.join(dir, 'a.ppm')]);
  const b = fs.readFileSync(path.join(dir, 'a.ppm'));
  fs.rmSync(dir, { recursive: true });
  return b.subarray(b.length - PIC * PIC * 3);
}
/** Picture times vertex colour over every triangle's surface, in linear light, then as sRGB 0..255. */
function average(rgb) {
  const sum = [0, 0, 0]; let area = 0;
  const lut = Float32Array.from({ length: 256 }, (_, k) => toLinear(k / 255));
  for (const s of shapes) {
    for (const { v } of s.raw) {
      const a = Math.hypot(...cross(sub(v[1].p, v[0].p), sub(v[2].p, v[0].p))) / 2;
      const spots = 24;
      for (let k = 0; k < spots; k++) {
        let p = ((k + 0.5) * 0.7548776662) % 1; let q = ((k + 0.5) * 0.569840296) % 1;
        if (p + q > 1) { p = 1 - p; q = 1 - q; }
        const w = [1 - p - q, p, q];
        const uv = [0, 1].map((i) => v[0].uv[i] * w[0] + v[1].uv[i] * w[1] + v[2].uv[i] * w[2]);
        const o = ((((Math.floor(uv[1] * PIC) % PIC) + PIC) % PIC) * PIC + (((Math.floor(uv[0] * PIC) % PIC) + PIC) % PIC)) * 3;
        for (let i = 0; i < 3; i++) sum[i] += lut[rgb[o + i]] * (v[0].c[i] * w[0] + v[1].c[i] * w[1] + v[2].c[i] * w[2]) * a / spots;
      }
      area += a;
    }
  }
  return sum.map((x) => toSrgb(x / area) * 255);
}
const gain = [1, 1, 1];
let picture; let measured;
for (let pass = 0; pass < 3; pass++) {
  const rgb = Buffer.alloc(PIC * PIC * 3);
  for (let k = 0; k < rgb.length; k++) rgb[k] = Math.round(toSrgb(clamp(paints[k] * gain[k % 3])) * 255);
  picture = webp(rgb, PIC, PIC, 72);
  measured = average(rgbOf(picture));
  measured.forEach((m, i) => { gain[i] *= toLinear(WANT[i] / 255) / toLinear(m / 255); });
}
console.log('stone colour', measured.map((x) => x.toFixed(1)).join(' '));

// ---------- the ground and its picture ----------
const ground = new Shape('ground', 'RuinsGround');
const groundVert = (x, z, drop = 0) => {
  const n = norm([heightAt(x - 0.5, z) - heightAt(x + 0.5, z), 1, heightAt(x, z - 0.5) - heightAt(x, z + 0.5)]);
  return { p: [x, heightAt(x, z) - drop, z], n, uv: [(x - SQUARE.x0) / 48, (z - SQUARE.z0) / 48], uv2: [0, 0], c: WHITE };
};
ground.part('ground', () => {
  for (let x = SQUARE.x0; x < SQUARE.x1; x++) {
    for (let z = SQUARE.z0; z < SQUARE.z1; z++) {
      ground.tri(groundVert(x, z), groundVert(x, z + 1), groundVert(x + 1, z)); ground.tri(groundVert(x + 1, z), groundVert(x, z + 1), groundVert(x + 1, z + 1));
    }
  }
});
ground.part('skirt', () => {
  const { x0, x1, z0, z1 } = SQUARE;
  // round the square so that each piece faces outwards
  const round = [[x0, z0, x0, z1], [x0, z1, x1, z1], [x1, z1, x1, z0], [x1, z0, x0, z0]];
  for (const [ax, az, bx, bz] of round) {
    for (let k = 0; k < 48; k++) {
      const p = [lerp(ax, bx, k / 48), lerp(az, bz, k / 48)]; const q = [lerp(ax, bx, (k + 1) / 48), lerp(az, bz, (k + 1) / 48)];
      ground.tri(groundVert(...p), groundVert(...p, 0.15), groundVert(...q, 0.15)); ground.tri(groundVert(...p), groundVert(...q, 0.15), groundVert(...q));
    }
  }
});
function paintGround() {
  const hex3 = (v) => [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  const meadow = hex3(0x5c8438); const forest = hex3(0x2b552e); const dirt = hex3(0xb69c72);
  const trail = vm.runInContext('Regions.getTrailWeight', game); const climate = vm.runInContext('climateAt', game);
  // feet of stones, where soil lies: [x, z, radius]
  const feet = clear.filter((c) => c[0] !== 70).concat([[70, -10, 3.9]]);
  const rgb = Buffer.alloc(PIC * PIC * 3);
  for (let j = 0; j < PIC; j++) {
    for (let i = 0; i < PIC; i++) {
      const x = SQUARE.x0 + (i + 0.5) / PIC * 48; const z = SQUARE.z0 + (j + 0.5) / PIC * 48;
      const n = (s, k) => noise(x * s, z * s, k);
      const mix = (c, to, t) => c.map((a, q) => lerp(a, to[q], clamp(t)));
      const tw = trail(x, z);
      const green = mix(meadow, forest, climate(x, z, {}).forest);
      const plain = mix(green, dirt, tw > 0.01 ? tw * 0.86 : 0);
      let g = mix(green, [116, 152, 62], smooth(0.5, 0.8, n(0.23, 101)) * 0.55);
      g = mix(g, [70, 112, 50], smooth(0.52, 0.8, n(0.37, 103)) * 0.55);
      g = g.map((a) => a * (1 + 0.14 * (n(2.6, 105) - 0.5) + 0.1 * (n(8, 107) - 0.5)));
      // the path: ragged at its edge, paler where it is trodden
      const ragged = tw + 0.42 * (n(1.1, 111) - 0.5) + 0.22 * (n(3.6, 113) - 0.5) + 0.12 * (n(9, 115) - 0.5);
      const w = smooth(0.2, 0.42, ragged);
      let earth = mix([130, 106, 78], [164, 141, 108], smooth(0.62, 0.95, tw + 0.3 * (n(0.7, 117) - 0.5)));
      earth = mix(earth, [110, 90, 66], smooth(0.55, 0.8, n(0.9, 119)) * 0.6);
      earth = earth.map((a) => a * (1 + 0.14 * (n(3.1, 121) - 0.5) + 0.12 * (n(11, 123) - 0.5)));
      // small stones
      const cell = [Math.floor(x * 3.2), Math.floor(z * 3.2)];
      if (hash(cell[0], cell[1], 125) < 0.2) {
        const r = 0.14 + 0.2 * hash(cell[0], cell[1], 127);
        const d = Math.hypot(x * 3.2 - cell[0] - 0.5, (z * 3.2 - cell[1] - 0.5) * 1.35);
        earth = mix(earth, [104, 82, 56], smooth(r + 0.14, r, d) * 0.6);
        earth = mix(earth, [190, 170, 134], smooth(r, r - 0.08, d));
      }
      let c = mix(g, earth, w);
      c = mix(c, g.map((a) => a * 0.82), smooth(0.66, 0.8, n(2.3, 129)) * smooth(0.95, 0.4, ragged) * w); // tufts biting in
      let soil = 0;
      for (const [fx, fz, r] of feet) {
        const d = Math.hypot(x - fx, z - fz) - r * 0.8;
        if (d < 0.8) soil = Math.max(soil, smooth(0.6, 0, d + 0.5 * (n(2.4, 131) - 0.5)));
      }
      c = mix(c, [118, 94, 62], soil * 0.75);
      // a dark joint of soil and moss round every slab
      for (const [sx, sz, hx, hz, yaw] of slabs) {
        const dx = x - sx; const dz = z - sz;
        if (Math.abs(dx) > 1.4 || Math.abs(dz) > 1.4) continue;
        const out = Math.max(Math.abs(dx * Math.cos(yaw) - dz * Math.sin(yaw)) - hx, Math.abs(dx * Math.sin(yaw) + dz * Math.cos(yaw)) - hz) + 0.12 * (n(6, 133) - 0.5);
        c = mix(c, n(1.7, 135) > 0.5 ? [80, 92, 44] : [82, 64, 44], smooth(0.14, 0.02, out) * 0.8);
      }
      const inside = Math.min(x - SQUARE.x0, SQUARE.x1 - x, z - SQUARE.z0, SQUARE.z1 - z);
      c = mix(plain, c, smooth(2, 5, inside));
      rgb.set(c.map((a) => clamp(Math.round(a), 0, 255)), (j * PIC + i) * 3);
    }
  }
  return webp(rgb, PIC, PIC, 70);
}


// ---------- the light: shadows and sky shade, worked out by bake_ruins_light.cpp ----------
/** Raw pixels (1 channel grey, or 3 RGB) to a PNG, with whichever row filter packs smallest. */
function png(pixels, size, channels) {
  const chunk = (type, body) => {
    const out = Buffer.alloc(body.length + 12);
    out.writeUInt32BE(body.length, 0); out.write(type, 4); body.copy(out, 8);
    out.writeUInt32BE(zlib.crc32(out.subarray(4, body.length + 8)), body.length + 8);
    return out;
  };
  const row = size * channels;
  // none, left, up, average, Paeth
  const guess = [() => 0, (a) => a, (a, b) => b, (a, b) => (a + b) >> 1,
    (a, b, c) => { const [pa, pb, pc] = [Math.abs(b - c), Math.abs(a - c), Math.abs(a + b - 2 * c)]; return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }];
  const filtered = guess.map((g) => {
    const out = Buffer.alloc((row + 1) * size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < row; x++) {
        const k = y * row + x;
        const a = x < channels ? 0 : pixels[k - channels]; const b = y ? pixels[k - row] : 0; const c = x < channels || !y ? 0 : pixels[k - row - channels];
        out[y * (row + 1) + 1 + x] = pixels[k] - g(a, b, c);
      }
    }
    return out;
  });
  filtered.forEach((f, k) => { for (let y = 0; y < size; y++) f[y * (row + 1)] = k; });
  // and the usual mix: each row takes the filter with the smallest sum
  const cost = (f, y) => f.subarray(y * (row + 1) + 1, (y + 1) * (row + 1)).reduce((s, v) => s + (v < 128 ? v : 256 - v), 0);
  const mixed = Buffer.concat(Array.from({ length: size }, (_, y) => filtered.reduce((best, f) => (cost(f, y) < cost(best, y) ? f : best)).subarray(y * (row + 1), (y + 1) * (row + 1))));
  const packed = [...filtered, mixed].map((f) => zlib.deflateSync(f, { level: 9 })).reduce((best, b) => (b.length < best.length ? b : best));
  const head = Buffer.alloc(13); head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head[8] = 8; head[9] = channels === 3 ? 2 : 0;
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', head), chunk('IDAT', packed), chunk('IEND', Buffer.alloc(0))]);
}

// ---------- the oaks as the light program sees them (story 168) ----------
const plants = readGlb(path.join(ROOT, 'assets/sd/ruins_plants.glb'));
const nearOak = plants.meshes.filter((m) => m.name.startsWith('oak_near_'));
const LEAF_PICTURE = 'RuinsLeaf colour';

/** The see-through part of a .webp picture, one byte a pixel. Needs dwebp. */
function coverOf(picture) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruins-'));
  fs.writeFileSync(path.join(dir, 'a.webp'), picture);
  execFileSync('dwebp', ['-quiet', path.join(dir, 'a.webp'), '-pam', '-o', path.join(dir, 'a.pam')]);
  const b = fs.readFileSync(path.join(dir, 'a.pam'));
  fs.rmSync(dir, { recursive: true });
  return b.subarray(b.indexOf('ENDHDR\n') + 7).filter((_, k) => k % 4 === 3);
}

/**
 * The corners of every oak's triangles, [x, y, z, u, v, leaf], placed as squareOaks in ruins-meadow.js places them.
 * The near oak's trunk, and every second leaf card: all of them shade the ground nearly black.
 */
function oakCorners() {
  const corners = (mesh, leaf, keep) => {
    // a card is the triangles that share corners
    const up = new Map(); const find = (a) => { while (up.get(a) !== a) a = up.get(a); return a; };
    const tris = Array.from({ length: mesh.index.length / 3 }, (_, t) => mesh.index.slice(t * 3, t * 3 + 3));
    for (const tri of tris) {
      for (const i of tri) { if (!up.has(i)) up.set(i, i); up.set(find(i), find(tri[0])); }
    }
    const cards = new Map();
    for (const tri of tris) cards.set(find(tri[0]), [...(cards.get(find(tri[0])) || []), tri]);
    return [...cards.values()].filter((_, k) => keep(k)).flat(2).map((i) => [...mesh.position.slice(i * 3, i * 3 + 3), ...mesh.uv.slice(i * 2, i * 2 + 2), leaf]);
  };
  const [bark, leaf] = ['bark', 'leaf'].map((kind) => nearOak.find((m) => m.name === `oak_near_${kind}`));
  const oak = [...corners(bark, 0, () => true), ...corners(leaf, 1, (k) => k % 2 === 0)];
  return OAKS.flatMap(([x, z, size, turn]) => {
    const c = Math.cos(turn); const s = Math.sin(turn); const foot = heightAt(x, z) - 0.05;
    return oak.map(([px, py, pz, ...rest]) => [x + (c * px + s * pz) * size, foot + py * size, z + (c * pz - s * px) * size, ...rest]);
  });
}

const step = (v) => Math.round(Math.round(v * 31 / 255) * 255 / 31); // 32 steps pack far smaller and look the same

/** The land outside throws no shade in, so all the ground's light fades out over the square's last 3 m. */
function fade(raw, size) {
  for (let k = 0; k < raw.length; k++) {
    const i = k % size; const j = Math.floor(k / size) % size;
    const inside = Math.min(i + 0.5, size - i - 0.5, j + 0.5, size - j - 0.5) / size * 48;
    raw[k] = Math.round(255 - (255 - raw[k]) * smooth(0, 3, inside));
  }
}

/** The first three planes of `raw` as the red, green and blue of one picture. */
function sets(raw, size) {
  const rgb = Buffer.alloc(size * size * 3);
  for (let k = 0; k < rgb.length; k++) rgb[k] = step(raw[(k % 3) * size * size + Math.floor(k / 3)]);
  return png(rgb, size, 3);
}

/** Runs the light program over both surfaces: { stone, ground }, each { shadows, sky } as PNGs, the ground with `bodies` too. */
function bakeLight() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruins-'));
  const program = path.join(dir, 'bake');
  execFileSync('clang++', ['-O3', '-std=c++17', path.join(ROOT, 'scripts/bake_ruins_light.cpp'), '-o', program], { stdio: 'inherit', timeout: 60000 });
  const write = (name, corners) => fs.writeFileSync(path.join(dir, name), Buffer.from(new Float32Array(corners.flat()).buffer));
  write('stone.f32', shapes.flatMap((s) => s.raw.flatMap(({ chart, v }) => v.map((w) => [...w.p, ...w.n, ...w.uv2, chart]))));
  const [, from, count] = ground.parts.find(([name]) => name === 'ground'); // the skirt has no place of its own
  write('ground.f32', ground.i.slice(from, from + count).map((i) => { const w = ground.v[i]; return [...w.p, ...w.n, ...w.uv, 0]; }));
  write('solids.f32', solids.filter((s) => s[4]).map((s) => s.slice(0, 4)));
  write('oak.f32', oakCorners());
  fs.writeFileSync(path.join(dir, 'leaf.u8'), coverOf(plants.picture(LEAF_PICTURE)));
  execFileSync(program, [...['stone.f32', 'ground.f32', 'solids.f32', 'oak.f32', 'leaf.u8'].map((name) => path.join(dir, name)), dir, ...LIGHT_SETS.map(([, height, compass]) => `${height},${compass}`)],
    { stdio: 'inherit', timeout: 180000 });
  const planes = (name, count, size) => {
    const raw = fs.readFileSync(path.join(dir, name));
    if (raw.length !== count * size * size) throw new Error(`${name}: ${raw.length} bytes, not ${count} pictures of ${size}; the sizes here and in bake_ruins_light.cpp differ`);
    return raw;
  };
  const pictures = (surface) => {
    const raw = planes(`${surface}.raw`, 4, PIC);
    if (surface === 'ground') fade(raw, PIC);
    const half = PIC / 2; const sky = Buffer.alloc(half * half); const full = raw.subarray(3 * PIC * PIC);
    for (let k = 0; k < sky.length; k++) {
      const a = Math.floor(k / half) * 2 * PIC + (k % half) * 2;
      sky[k] = step((full[a] + full[a + 1] + full[a + PIC] + full[a + PIC + 1]) / 4);
    }
    // the edge stones' one place: full sun in all three sets and full sky, and the same all round it
    let lit;
    for (let y = 1; surface === 'stone' && !lit && y < PIC - 1; y++) {
      for (let x = 1; !lit && x < PIC - 1; x++) {
        const bright = [-1, 0, 1].every((dy) => [-1, 0, 1].every((dx) => [0, 1, 2].every((c) => step(raw[c * PIC * PIC + (y + dy) * PIC + x + dx]) >= 247)
          && sky[((y >> 1) + dy) * half + (x >> 1) + dx] >= 247));
        if (bright) lit = [(x + 0.5) / PIC, (y + 0.5) / PIC];
      }
    }
    if (surface === 'stone' && !lit) throw new Error('no fully lit place in the stone\'s light picture for the edge stones');
    return { shadows: sets(raw, PIC), sky: png(sky, half, 1), lit };
  };
  const light = { stone: pictures('stone'), ground: pictures('ground') };
  const bodies = planes('bodies.raw', 3, BODIES);
  fade(bodies, BODIES);
  light.ground.bodies = sets(bodies, BODIES);
  fs.rmSync(dir, { recursive: true });
  for (const [surface, p] of Object.entries(light)) console.log(`${surface} light: shadows ${p.shadows.length} bytes, sky ${p.sky.length} bytes`);
  console.log(`bodies light: ${light.ground.bodies.length} bytes`);
  return light;
}

const baked = bakeLight(); // first: the edge stones' place in the light picture is found in the result
for (const s of edgeStones) for (const { v } of s.raw) s.tri(...v.map((w) => ({ ...w, uv2: baked.stone.lit })));
const stoneGeometry = geometry([...shapes, ...edgeStones]);
const groundGeometry = geometry([ground]);
// the light belongs to one shape, the oaks' too: a rebuilt stone or a moved oak with old shadows fails a test
const shapeHash = createHash('sha256');
for (const { nodes, accessors, data } of [stoneGeometry, groundGeometry]) {
  shapeHash.update(JSON.stringify(nodes));
  for (const a of accessors) shapeHash.update(data[a.bufferView]);
}
shapeHash.update(JSON.stringify(OAKS));
for (const m of nearOak) shapeHash.update(JSON.stringify([m.position, m.uv, m.index]));
shapeHash.update(plants.picture(LEAF_PICTURE));
const light = { sets: LIGHT_SETS, switchHeight: SWITCH_HEIGHT, shape: shapeHash.digest('hex') };
// the stone's light pictures take no mipmaps, which would mix neighbouring pieces
writeGlb('ruins_stone', stoneGeometry, [{ name: 'RuinsStone', color: WHITE, roughness: 0.9, picture, relief: webp(relief, PIC, PIC, 70), ...baked.stone, lightFilter: 9729, skyUv: 1 }],
  { solids, clear, average: measured.map(Math.round), light });
writeGlb('ruins_ground', groundGeometry, [{ name: 'RuinsGround', color: WHITE, roughness: 0.86, picture: paintGround(), ...baked.ground, lightFilter: 9987 }], { light, fogHidePx: FOG_HIDE_PX, softPatches: SOFT_PATCHES, plants: { oaks: OAKS, bushes: [...BUSHES, ...edgeBushes], patches: PATCHES, edgeFlowers } });
