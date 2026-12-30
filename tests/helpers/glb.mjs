import fs from 'node:fs';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';

const ARRAYS = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const SCALE = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

/**
 * Reads a .glb the way the game's loader does, for tests: places come back in world metres.
 * Example: const { extras, meshes } = readGlb(new URL('../assets/sd/ruins_stone.glb', import.meta.url));
 * Each mesh has name, material, parts [[name, first index, how many]], index, and position, normal, uv, uv2, color
 * as plain numbers (uv2 and color only when the file has them). `bin` is everything but the header: places, paint and pictures.
 */
export function readGlb(file) {
  const b = fs.readFileSync(file);
  const headLength = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + headLength).toString());
  const bin = b.subarray(28 + headLength);
  const read = (k) => {
    const a = json.accessors[k]; const v = json.bufferViews[a.bufferView];
    const T = ARRAYS[a.componentType]; const width = WIDTH[a.type]; const size = T.BYTES_PER_ELEMENT;
    const out = new Array(a.count * width);
    for (let i = 0; i < a.count; i++) {
      const at = v.byteOffset + (a.byteOffset || 0) + i * (v.byteStride || width * size);
      const row = new T(Uint8Array.from(bin.subarray(at, at + width * size)).buffer);
      for (let j = 0; j < width; j++) out[i * width + j] = a.normalized ? Math.max(-1, row[j] / SCALE[a.componentType]) : row[j];
    }
    return out;
  };
  const scene = json.scenes[json.scene || 0];
  const meshes = scene.nodes.map((n) => {
    const node = json.nodes[n]; const mesh = json.meshes[node.mesh]; const [prim] = mesh.primitives; const at = prim.attributes;
    const move = node.translation || [0, 0, 0]; const grow = node.scale || [1, 1, 1];
    return {
      name: node.name, material: json.materials[prim.material], parts: (mesh.extras || {}).parts || [], index: read(prim.indices),
      position: read(at.POSITION).map((x, i) => x * grow[i % 3] + move[i % 3]), normal: read(at.NORMAL), uv: read(at.TEXCOORD_0),
      uv2: at.TEXCOORD_1 === undefined ? null : read(at.TEXCOORD_1), color: at.COLOR_0 === undefined ? null : read(at.COLOR_0),
    };
  });
  const picture = (name) => { const v = json.bufferViews[json.images.find((i) => i.name === name).bufferView]; return bin.subarray(v.byteOffset, v.byteOffset + v.byteLength); };
  return { json, extras: scene.extras || {}, meshes, picture, bin, bytes: b.length };
}

/**
 * Reads an 8-bit grey or RGB .png that isn't interlaced, for tests; anything else (alpha too), or one cut short, throws.
 * Example: const { width, channels, data } = readPng(stone.picture('RuinsStone shadows')); // data[(y * width + x) * channels]
 */
export function readPng(b) {
  const chunks = [];
  for (let at = 8; at < b.length; at += 12 + b.readUInt32BE(at)) chunks.push([b.toString('latin1', at + 4, at + 8), b.subarray(at + 8, at + 8 + b.readUInt32BE(at))]);
  const head = chunks[0][1];
  const [width, height, depth, type, interlace] = [head.readUInt32BE(0), head.readUInt32BE(4), head[8], head[9], head[12]];
  if (depth !== 8 || (type !== 0 && type !== 2) || interlace || chunks.some(([name]) => name === 'tRNS')) throw new Error(`png: depth ${depth}, colour type ${type}, interlace ${interlace}, or see-through`);
  const channels = type ? 3 : 1; const row = width * channels;
  const raw = zlib.inflateSync(Buffer.concat(chunks.filter(([name]) => name === 'IDAT').map(([, body]) => body)));
  if (raw.length !== (row + 1) * height) throw new Error(`png: ${raw.length} bytes of rows, not ${(row + 1) * height}`);
  const data = new Uint8Array(row * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (row + 1)];
    if (filter > 4) throw new Error(`png: row ${y} has filter ${filter}`);
    for (let x = 0; x < row; x++) {
      const k = y * row + x;
      const a = x < channels ? 0 : data[k - channels]; const up = y ? data[k - row] : 0; const c = x < channels || !y ? 0 : data[k - row - channels];
      const [pa, pb, pc] = [Math.abs(up - c), Math.abs(a - c), Math.abs(a + up - 2 * c)];
      const guess = [0, a, up, (a + up) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? up : c][filter];
      data[k] = raw[y * (row + 1) + 1 + x] + guess;
    }
  }
  return { width, height, channels, data };
}

/**
 * The sha256 that ties stored light to shapes: over the stone's and the ground's nodes and the bytes behind each of their
 * accessors, then what shades as an oak (story 168): the oaks' places, the near oak's two meshes and the leaf picture.
 * Example: assert.equal(stone.extras.light.shape, fingerprint(stone, ground, plants)); // all three from readGlb
 */
export function fingerprint(stone, ground, plants) {
  const hash = createHash('sha256');
  for (const { json, bin } of [stone, ground]) {
    hash.update(JSON.stringify(json.nodes));
    for (const a of json.accessors) { const v = json.bufferViews[a.bufferView]; hash.update(bin.subarray(v.byteOffset, v.byteOffset + v.byteLength)); }
  }
  hash.update(JSON.stringify(ground.extras.plants.oaks));
  for (const m of plants.meshes.filter((mesh) => mesh.name.startsWith('oak_near_'))) hash.update(JSON.stringify([m.position, m.uv, m.index]));
  hash.update(plants.picture('RuinsLeaf colour'));
  return hash.digest('hex');
}
