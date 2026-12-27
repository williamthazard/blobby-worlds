import fs from 'node:fs';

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
