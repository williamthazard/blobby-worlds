import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { readGlb, readPng } from './helpers/glb.mjs';

function makeMockThree() {
  class Vector2 {
    constructor(x = 0, y = 0) { this.x = x; this.y = y; }
    set(x, y) { this.x = x; this.y = y; return this; }
    setScalar(v) { this.x = v; this.y = v; return this; }
  }
  class Vector3 {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
    setY(y) { this.y = y; return this; }
    setScalar(s) { this.x = this.y = this.z = s; return this; }
    copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
    clone() { return new Vector3(this.x, this.y, this.z); }
    addScaledVector(v, s) { this.x += v.x * s; this.y += v.y * s; this.z += v.z * s; return this; }
    subVectors(a, b) { this.x = a.x - b.x; this.y = a.y - b.y; this.z = a.z - b.z; return this; }
    crossVectors(a, b) {
      this.x = a.y * b.z - a.z * b.y;
      this.y = a.z * b.x - a.x * b.z;
      this.z = a.x * b.y - a.y * b.x;
      return this;
    }
    lengthSq() { return this.x * this.x + this.y * this.y + this.z * this.z; }
    normalize() {
      const l = Math.hypot(this.x, this.y, this.z) || 1;
      this.x /= l; this.y /= l; this.z /= l;
      return this;
    }
    applyAxisAngle(axis, angle) {
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      const t = 1 - c;
      const x = this.x, y = this.y, z = this.z;
      const ax = axis.x, ay = axis.y, az = axis.z;
      const dot = ax * x + ay * y + az * z;
      this.x = x * c + (ay * z - az * y) * s + ax * dot * t;
      this.y = y * c + (az * x - ax * z) * s + ay * dot * t;
      this.z = z * c + (ax * y - ay * x) * s + az * dot * t;
      return this;
    }
    lerp(v, a) {
      this.x += (v.x - this.x) * a;
      this.y += (v.y - this.y) * a;
      this.z += (v.z - this.z) * a;
      return this;
    }
    distanceTo(v) {
      return Math.hypot(this.x - v.x, this.y - v.y, this.z - v.z);
    }
    dot(v) { return this.x * v.x + this.y * v.y + this.z * v.z; }
    project() {
      this.x = 0;
      this.y = 0;
      this.z = 0.5;
      return this;
    }
  }
  class Euler {
    constructor(x = 0, y = 0, z = 0, order = 'XYZ') {
      this.x = x; this.y = y; this.z = z; this.order = order;
    }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  }
  class Quaternion {
    constructor(x = 0, y = 0, z = 0, w = 1) {
      this.x = x; this.y = y; this.z = z; this.w = w;
    }
    set(x, y, z, w) { this.x = x; this.y = y; this.z = z; this.w = w; return this; }
    copy(q) { this.x = q.x; this.y = q.y; this.z = q.z; this.w = q.w; return this; }
    clone() { return new Quaternion(this.x, this.y, this.z, this.w); }
    identity() { this.x = 0; this.y = 0; this.z = 0; this.w = 1; return this; }
    setFromEuler() { return this; }
    setFromUnitVectors() { return this; }
    setFromAxisAngle(axis, angle) {
      const s = Math.sin(angle * 0.5);
      this.x = axis.x * s;
      this.y = axis.y * s;
      this.z = axis.z * s;
      this.w = Math.cos(angle * 0.5);
      return this;
    }
    multiply(q) {
      const ax = this.x, ay = this.y, az = this.z, aw = this.w;
      const bx = q.x, by = q.y, bz = q.z, bw = q.w;
      this.x = aw * bx + ax * bw + ay * bz - az * by;
      this.y = aw * by - ax * bz + ay * bw + az * bx;
      this.z = aw * bz + ax * by - ay * bx + az * bw;
      this.w = aw * bw - ax * bx - ay * by - az * bz;
      return this;
    }
    slerp(q, t) {
      this.x += (q.x - this.x) * t;
      this.y += (q.y - this.y) * t;
      this.z += (q.z - this.z) * t;
      this.w += (q.w - this.w) * t;
      return this;
    }
  }
  class Matrix4 {
    constructor() {
      this.elements = new Float32Array(16);
      this.elements[0] = this.elements[5] = this.elements[10] = this.elements[15] = 1;
    }
    compose(pos, quat, scale) {
      if (pos) {
        this.elements[12] = pos.x;
        this.elements[13] = pos.y;
        this.elements[14] = pos.z;
      }
      if (scale) {
        this.elements[0] = scale.x;
        this.elements[5] = scale.y;
        this.elements[10] = scale.z;
      }
      return this;
    }
    copy(m) { this.elements.set(m.elements); return this; }
    multiplyMatrices() { return this; }
    makeTranslation(x, y, z) {
      this.elements[12] = x; this.elements[13] = y; this.elements[14] = z;
      return this;
    }
    makeRotationX() { return this; }
    makeRotationY() { return this; }
    makeRotationZ() { return this; }
    makeScale(x, y, z) {
      this.elements[0] = x; this.elements[5] = y; this.elements[10] = z;
      return this;
    }
  }
  class Color {
    constructor(c = 0xffffff) { this.r = 1; this.g = 1; this.b = 1; this.set(c); }
    set(v) {
      if (typeof v === 'number') {
        this.r = ((v >> 16) & 255) / 255;
        this.g = ((v >> 8) & 255) / 255;
        this.b = (v & 255) / 255;
      } else if (v && typeof v === 'object' && 'r' in v) {
        this.r = v.r;
        this.g = v.g;
        this.b = v.b;
      }
      return this;
    }
    setHex(hex) { return this.set(hex); }
    setRGB(r, g, b) { this.r = r; this.g = g; this.b = b; return this; }
    copy(c) { this.r = c.r; this.g = c.g; this.b = c.b; return this; }
    clone() { return new Color().copy(this); }
    multiplyScalar(s) { this.r *= s; this.g *= s; this.b *= s; return this; }
    lerp(c, a) {
      this.r += (c.r - this.r) * a;
      this.g += (c.g - this.g) * a;
      this.b += (c.b - this.b) * a;
      return this;
    }
    lerpColors(a, b, t) {
      this.r = a.r + (b.r - a.r) * t;
      this.g = a.g + (b.g - a.g) * t;
      this.b = a.b + (b.b - a.b) * t;
      return this;
    }
    offsetHSL(_h, _s, l) {
      this.r = Math.max(0, Math.min(1, this.r + l));
      this.g = Math.max(0, Math.min(1, this.g + l));
      this.b = Math.max(0, Math.min(1, this.b + l));
      return this;
    }
    convertSRGBToLinear() { return this; }
  }
  class BufferAttribute {
    constructor(array, itemSize) {
      this.array = array;
      this.itemSize = itemSize;
      this.count = array.length / itemSize;
      this.needsUpdate = false;
      this.updateRange = { offset: 0, count: -1 };
    }
    setUsage() { return this; }
    getX(i) { return this.array[i * this.itemSize]; }
    getY(i) { return this.array[i * this.itemSize + 1]; }
    getZ(i) { return this.array[i * this.itemSize + 2]; }
    setXYZ(i, x, y, z) {
      const idx = i * this.itemSize;
      this.array[idx] = x;
      this.array[idx + 1] = y;
      this.array[idx + 2] = z;
    }
    setXY(i, x, y) {
      const idx = i * this.itemSize;
      this.array[idx] = x;
      this.array[idx + 1] = y;
    }
    setY(i, y) { this.array[i * this.itemSize + 1] = y; }
  }
  let nextUuid = 1; // real three gives every geometry and material a uuid
  class BufferGeometry {
    constructor(kind = 'buffer') {
      this.uuid = 'geo-' + nextUuid++;
      this.kind = kind;
      this.attributes = {};
      this.index = null;
      this.disposed = false;
    }
    setAttribute(name, attr) { this.attributes[name] = attr; return this; }
    setIndex(idx) {
      this.index = Array.isArray(idx) ? new BufferAttribute(new Uint16Array(idx), 1) : idx;
      return this;
    }
    setDrawRange() { return this; }
    rotateX(angle) {
      const pos = this.attributes.position;
      if (!pos) return this;
      const c = Math.cos(angle);
      const s = Math.sin(angle);
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        const z = pos.getZ(i);
        pos.array[i * 3 + 1] = y * c - z * s;
        pos.array[i * 3 + 2] = y * s + z * c;
      }
      return this;
    }
    rotateY() { return this; }
    rotateZ() { return this; }
    applyMatrix4() { return this; }
    computeBoundingSphere() {
      const p = this.attributes.position;
      let r = 0;
      for (let i = 0; i < p.count; i++) r = Math.max(r, Math.hypot(p.getX(i), p.getY(i), p.getZ(i)));
      this.boundingSphere = new Sphere(new Vector3(), r);
    }
    translate(tx = 0, ty = 0, tz = 0) {
      const pos = this.attributes.position;
      if (!pos) return this;
      for (let i = 0; i < pos.count; i++) {
        pos.array[i * 3] += tx;
        pos.array[i * 3 + 1] += ty;
        pos.array[i * 3 + 2] += tz;
      }
      return this;
    }
    scale(sx = 1, sy = 1, sz = 1) {
      const pos = this.attributes.position;
      if (!pos) return this;
      for (let i = 0; i < pos.count; i++) {
        pos.array[i * 3] *= sx;
        pos.array[i * 3 + 1] *= sy;
        pos.array[i * 3 + 2] *= sz;
      }
      return this;
    }
    computeVertexNormals() {
      const pos = this.attributes.position;
      if (pos && !this.attributes.normal) {
        const n = new Float32Array(pos.count * 3);
        for (let i = 0; i < pos.count; i++) n[i * 3 + 1] = 1;
        this.attributes.normal = new BufferAttribute(n, 3);
      }
      return this;
    }
    toNonIndexed() { return this; }
    clone() {
      const g = new BufferGeometry(this.kind);
      for (const k in this.attributes) {
        const a = this.attributes[k];
        g.attributes[k] = new BufferAttribute(new a.array.constructor(a.array), a.itemSize);
      }
      if (this.index) {
        g.index = new BufferAttribute(new this.index.array.constructor(this.index.array), this.index.itemSize);
      }
      return g;
    }
    dispose() { this.disposed = true; }
  }
  class PlaneGeometry extends BufferGeometry {
    constructor(width = 1, height = 1, wSeg = 1, hSeg = 1) {
      super('plane');
      const cols = wSeg + 1;
      const rows = hSeg + 1;
      const count = cols * rows;
      const pos = new Float32Array(count * 3);
      const norm = new Float32Array(count * 3);
      const uv = new Float32Array(count * 2);
      const indices = [];
      let p = 0;
      let u = 0;
      for (let iy = 0; iy < rows; iy++) {
        const v = iy / hSeg;
        const y = (0.5 - v) * height;
        for (let ix = 0; ix < cols; ix++) {
          const s = ix / wSeg;
          const x = (s - 0.5) * width;
          pos[p] = x; pos[p + 1] = y; pos[p + 2] = 0;
          norm[p + 2] = 1;
          uv[u] = s; uv[u + 1] = 1 - v;
          p += 3; u += 2;
        }
      }
      for (let iy = 0; iy < hSeg; iy++) {
        for (let ix = 0; ix < wSeg; ix++) {
          const a = ix + cols * iy;
          const b = ix + cols * (iy + 1);
          const c = ix + 1 + cols * (iy + 1);
          const d = ix + 1 + cols * iy;
          indices.push(a, b, d, b, c, d);
        }
      }
      this.setAttribute('position', new BufferAttribute(pos, 3));
      this.setAttribute('normal', new BufferAttribute(norm, 3));
      this.setAttribute('uv', new BufferAttribute(uv, 2));
      this.setIndex(indices);
    }
  }
  class RadialGeometry extends BufferGeometry {
    constructor(kind, seg = 8, rings = 4, height = 1) {
      super(kind);
      const cols = seg + 1;
      const rows = rings + 1;
      const count = cols * rows;
      const pos = new Float32Array(count * 3);
      const norm = new Float32Array(count * 3);
      const uv = new Float32Array(count * 2);
      const indices = [];
      let p = 0;
      let u = 0;
      for (let iy = 0; iy < rows; iy++) {
        const v = iy / rings;
        const y = (v - 0.5) * height;
        for (let ix = 0; ix < cols; ix++) {
          const a = (ix / seg) * Math.PI * 2;
          pos[p] = Math.cos(a) * 0.5;
          pos[p + 1] = y;
          pos[p + 2] = Math.sin(a) * 0.5;
          norm[p] = Math.cos(a);
          norm[p + 2] = Math.sin(a);
          uv[u] = ix / seg;
          uv[u + 1] = v;
          p += 3; u += 2;
        }
      }
      for (let iy = 0; iy < rings; iy++) {
        for (let ix = 0; ix < seg; ix++) {
          const a = ix + cols * iy;
          const b = ix + cols * (iy + 1);
          const c = ix + 1 + cols * (iy + 1);
          const d = ix + 1 + cols * iy;
          indices.push(a, b, d, b, c, d);
        }
      }
      this.setAttribute('position', new BufferAttribute(pos, 3));
      this.setAttribute('normal', new BufferAttribute(norm, 3));
      this.setAttribute('uv', new BufferAttribute(uv, 2));
      this.setIndex(indices);
    }
  }
  class CylinderGeometry extends RadialGeometry {
    constructor(_rt = 1, _rb = 1, h = 1, radSeg = 8, hSeg = 1) { super('cylinder', radSeg, hSeg, h); }
  }
  class ConeGeometry extends RadialGeometry {
    constructor(_r = 1, h = 1, radSeg = 8, hSeg = 1) { super('cone', radSeg, hSeg, h); }
  }
  class SphereGeometry extends RadialGeometry {
    constructor(r = 1, wSeg = 8, hSeg = 6) { super('sphere', wSeg, hSeg, r * 2); }
  }
  class IcosahedronGeometry extends RadialGeometry {
    constructor(r = 1, detail = 1) { super('icosahedron', 6 + detail * 4, 3 + detail * 2, r * 2); }
  }
  class BoxGeometry extends RadialGeometry {
    constructor() { super('box', 4, 2, 1); }
  }
  class TorusGeometry extends RadialGeometry {
    constructor() { super('torus', 6, 3, 1); }
  }
  class OctahedronGeometry extends RadialGeometry {
    constructor() { super('octahedron', 4, 2, 1); }
  }
  class DodecahedronGeometry extends RadialGeometry {
    constructor() { super('dodecahedron', 5, 3, 1); }
  }
  class RingGeometry extends RadialGeometry {
    constructor() { super('ring', 6, 1, 0); }
  }
  class Object3D {
    constructor() {
      this.children = [];
      this.parent = null;
      this.position = new Vector3();
      this.rotation = new Euler();
      this.quaternion = new Quaternion();
      this.scale = new Vector3(1, 1, 1);
      this.matrix = new Matrix4();
      this.userData = {};
      this.visible = true;
      this.castShadow = false;
      this.receiveShadow = false;
      this.frustumCulled = true;
      this.layers = { mask: 1 };
    }
    get matrixWorld() { return new Matrix4().compose(this.position, null, null); } // no parents, turns or sizes
    getObjectByName(name) {
      let found;
      this.traverse((o) => { if (o.name === name) found ||= o; });
      return found;
    }
    traverseVisible(fn) {
      if (!this.visible) return;
      fn(this);
      for (const c of this.children) c.traverseVisible(fn);
    }
    add(...items) {
      for (const c of items) {
        if (!c) continue;
        c.parent = this;
        this.children.push(c);
      }
      return this;
    }
    remove(item) {
      const idx = this.children.indexOf(item);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        item.parent = null;
      }
    }
    traverse(fn) {
      fn(this);
      for (let i = 0; i < this.children.length; i++) {
        this.children[i].traverse(fn);
      }
    }
    updateMatrix() { this.matrix.compose(this.position, this.quaternion, this.scale); }
    updateMatrixWorld() {}
    lookAt() {}
    rotateX() {}
    getWorldDirection(v) { return v.set(0, 0, 1); }
  }
  class Scene extends Object3D {
    constructor() {
      super();
      this.addCalls = 0;
      this.background = null;
      this.fog = null;
      this.environment = null;
    }
    add(...items) {
      this.addCalls += items.length;
      return super.add(...items);
    }
  }
  class Mat {
    constructor(opts = {}) {
      this.uuid = 'mat-' + nextUuid++;
      this.color = new Color(opts.color !== undefined ? opts.color : 0xffffff);
      this.emissive = new Color(opts.emissive !== undefined ? opts.emissive : 0x000000);
      this.emissiveIntensity = opts.emissiveIntensity !== undefined ? opts.emissiveIntensity : 1;
      Object.assign(this, opts);
      this.color = new Color(opts.color !== undefined ? opts.color : 0xffffff);
      this.emissive = new Color(opts.emissive !== undefined ? opts.emissive : 0x000000);
    }
    clone() { return new Mat({ ...this }); }
    dispose() {}
  }
  class InstancedMesh extends Object3D {
    constructor(geometry, material, count) {
      super();
      this.type = 'InstancedMesh';
      this.isInstancedMesh = true;
      this.geometry = geometry;
      this.material = material;
      this.count = count;
      this.instanceMatrix = new BufferAttribute(new Float32Array(count * 16), 16);
      this.instanceColor = null;
    }
    setMatrixAt(i, m) {
      this.instanceMatrix.array.set(m.elements, i * 16);
    }
    setColorAt(i, c) {
      if (!this.instanceColor) {
        this.instanceColor = new BufferAttribute(new Float32Array(this.count * 3), 3);
      }
      this.instanceColor.array[i * 3] = c.r;
      this.instanceColor.array[i * 3 + 1] = c.g;
      this.instanceColor.array[i * 3 + 2] = c.b;
    }
  }
  class Mesh extends Object3D {
    constructor(g, m) { super(); this.type = 'Mesh'; this.geometry = g; this.material = m; }
  }
  class LOD extends Object3D {
    constructor() { super(); this.levels = []; }
    addLevel(object, distance) { this.levels.push({ object, distance }); this.add(object); }
  }
  class Sphere {
    constructor(center = new Vector3(), radius = 0) { this.center = center; this.radius = radius; }
    copy(s) { this.center.copy(s.center); this.radius = s.radius; return this; }
    applyMatrix4(m) { this.center.x += m.elements[12]; this.center.y += m.elements[13]; this.center.z += m.elements[14]; return this; }
  }
  class Box3 {}
  class Float32BufferAttribute extends BufferAttribute {
    constructor(array, itemSize) { super(new Float32Array(array), itemSize); }
  }
  class Points extends Object3D {
    constructor(g, m) { super(); this.geometry = g; this.material = m; }
  }
  class LineSegments extends Object3D {
    constructor(g, m) { super(); this.geometry = g; this.material = m; }
  }
  class Sprite extends Object3D {
    constructor(m) { super(); this.material = m; }
  }
  class PointLight extends Object3D {
    constructor(c, i, d) { super(); this.isPointLight = true; this.color = c; this.intensity = i; this.distance = d; }
  }
  class AmbientLight extends Object3D {
    constructor(c, i = 1) { super(); this.isAmbientLight = true; this.color = new Color(c); this.intensity = i; }
  }
  class HemisphereLight extends Object3D {
    constructor(sky, gnd, i = 1) {
      super();
      this.isHemisphereLight = true;
      this.color = new Color(sky);
      this.groundColor = new Color(gnd);
      this.intensity = i;
    }
  }
  class OrthographicCamera extends Object3D {
    constructor() {
      super();
      this.left = -1; this.right = 1; this.top = 1; this.bottom = -1; this.near = 0.5; this.far = 500;
    }
    updateProjectionMatrix() {}
  }
  class DirectionalLight extends Object3D {
    constructor(c, i = 1) {
      super();
      this.isDirectionalLight = true;
      this.color = new Color(c);
      this.intensity = i;
      this.target = new Object3D();
      this.shadow = {
        mapSize: new Vector2(512, 512),
        camera: new OrthographicCamera(),
        bias: 0,
        normalBias: 0,
        map: { disposed: false, dispose() { this.disposed = true; } },
      };
    }
  }
  class PerspectiveCamera extends Object3D {
    constructor(fov = 60, aspect = 1, near = 0.1, far = 600) {
      super();
      this.fov = fov; this.aspect = aspect; this.near = near; this.far = far;
    }
    updateProjectionMatrix() {}
  }
  class CanvasTexture {
    constructor(canvas) { this.canvas = canvas; this.needsUpdate = false; }
  }
  class DataTexture {
    constructor(data, w, h) { this.data = data; this.width = w; this.height = h; this.needsUpdate = false; }
  }
  class Fog {
    constructor(color, near, far) { this.color = new Color(color); this.near = near; this.far = far; }
  }
  class WebGLRenderer {
    constructor(opts = {}) {
      this.opts = opts;
      this.domElement = {
        tagName: 'CANVAS',
        listeners: {},
        addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); },
        removeEventListener() {},
      };
      this.shadowMap = { enabled: false, type: null };
      this.capabilities = { maxTextureSize: 4096, getMaxAnisotropy: () => 4 };
      this.info = { programs: [] };
      this._pixelRatio = 1;
    }
    setSize() {}
    setPixelRatio(r) { this._pixelRatio = r; }
    getPixelRatio() { return this._pixelRatio; }
    compile() {}
    render() {}
  }
  class PMREMGenerator {
    constructor() {}
    fromScene() { return { texture: {}, dispose() {} }; }
    dispose() {}
  }

  return {
    Vector2,
    Vector3,
    Euler,
    Quaternion,
    Matrix4,
    Color,
    BufferAttribute,
    BufferGeometry,
    Object3D,
    Group: Object3D,
    Scene,
    Mesh,
    InstancedMesh,
    LOD,
    Sphere,
    Box3,
    Float32BufferAttribute,
    InstancedBufferAttribute: BufferAttribute,
    MeshLambertMaterial: Mat,
    MirroredRepeatWrapping: 1002,
    Points,
    LineSegments,
    Sprite,
    PointLight,
    HemisphereLight,
    AmbientLight,
    DirectionalLight,
    PerspectiveCamera,
    OrthographicCamera,
    CanvasTexture,
    DataTexture,
    Fog,
    WebGLRenderer,
    PMREMGenerator,
    DoubleSide: 2,
    BackSide: 1,
    AdditiveBlending: 2,
    sRGBEncoding: 3001,
    LinearEncoding: 3000,
    ClampToEdgeWrapping: 1001,
    RepeatWrapping: 1000,
    ACESFilmicToneMapping: 4,
    PCFSoftShadowMap: 2,
    MathUtils: {
      clamp: (v, a, b) => Math.max(a, Math.min(b, v)),
      smoothstep: (x, a, b) => {
        const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
        return t * t * (3 - 2 * t);
      },
    },
    MeshStandardMaterial: Mat,
    MeshBasicMaterial: Mat,
    ShaderMaterial: Mat,
    PointsMaterial: Mat,
    LineBasicMaterial: Mat,
    SpriteMaterial: Mat,
    SphereGeometry,
    CylinderGeometry,
    ConeGeometry,
    BoxGeometry,
    TorusGeometry,
    OctahedronGeometry,
    IcosahedronGeometry,
    DodecahedronGeometry,
    PlaneGeometry,
    RingGeometry,
    CircleGeometry: RingGeometry,
  };
}

function makeMockDocument({ withCanvas = false } = {}) {
  const elements = new Map();
  const makeEl = (id) => {
    const classes = new Set();
    const listeners = {};
    const el = {
      id,
      textContent: '',
      style: {},
      classList: {
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        toggle: (c, force) => {
          if (force === undefined) {
            if (classes.has(c)) classes.delete(c);
            else classes.add(c);
          } else if (force) classes.add(c);
          else classes.delete(c);
          return classes.has(c);
        },
        contains: (c) => classes.has(c),
      },
      addEventListener: (ev, fn, opts) => {
        (listeners[ev] ||= []).push({ fn, opts });
      },
      removeEventListener: (ev, fn) => {
        if (!listeners[ev]) return;
        listeners[ev] = listeners[ev].filter(entry => entry.fn !== fn);
      },
      dispatchEvent: (evObj) => {
        const list = (listeners[evObj.type] || []).slice();
        for (const entry of list) entry.fn(evObj);
      },
      getListeners: (ev) => listeners[ev] || [],
      after: (child) => { elements.set(child.id, child); },
      getBoundingClientRect: () => el._rect || { left: 20, top: 400, width: 120, height: 120 },
      click: (extra) => {
        for (const entry of (listeners.click || [])) entry.fn({ target: el, ...extra });
      },
    };
    elements.set(id, el);
    return el;
  };
  for (const id of [
    'starCount', 'friendCount', 'litCount', 'airWrap', 'airFill',
    'questBar', 'questText', 'toast', 'overlay', 'playBtn',
    'soundBtn', 'qualityBtn', 'lockReticle', 'letterboxTop', 'letterboxBot',
  ]) {
    makeEl(id);
  }
  const bodyClasses = new Set();
  const docListeners = {};
  const doc = {
    elements,
    head: { appendChild() {} },
    body: {
      appendChild() {},
      classList: {
        toggle: (c, force) => {
          if (force === undefined) {
            if (bodyClasses.has(c)) bodyClasses.delete(c);
            else bodyClasses.add(c);
          } else if (force) bodyClasses.add(c);
          else bodyClasses.delete(c);
          return bodyClasses.has(c);
        },
        contains: (c) => bodyClasses.has(c),
      },
    },
    getElementById: (id) => elements.get(id) || makeEl(id),
    addEventListener: (ev, fn, opts) => {
      (docListeners[ev] ||= []).push({ fn, opts });
    },
    removeEventListener: (ev, fn) => {
      if (!docListeners[ev]) return;
      docListeners[ev] = docListeners[ev].filter(entry => entry.fn !== fn);
    },
    dispatchEvent: (evObj) => {
      const list = (docListeners[evObj.type] || []).slice();
      for (const entry of list) entry.fn(evObj);
    },
    getListeners: (ev) => docListeners[ev] || [],
  };
  if (withCanvas) {
    doc.createElement = (tag) => {
      if (tag !== 'canvas') return { tagName: tag };
      const canvas = {
        width: 0,
        height: 0,
        _data: null,
        getContext(type) {
          if (type === 'webgl' || type === 'experimental-webgl') {
            // Minimal WebGL probe stub for world.js low-end device detection
            return {
              getExtension: (name) => (name === 'WEBGL_debug_renderer_info'
                ? { UNMASKED_RENDERER_WEBGL: 37446, UNMASKED_VENDOR_WEBGL: 37445 }
                : null),
              getParameter: (p) => (p === 37446
                ? (doc._gpuRenderer || 'ANGLE (PowerVR SGX)')
                : p === 37445 ? 'Google Inc.' : ''),
            };
          }
          return {
            font: '',
            fillStyle: '',
            strokeStyle: '',
            lineWidth: 1,
            lineCap: 'butt',
            textAlign: '',
            textBaseline: '',
            shadowColor: '',
            shadowBlur: 0,
            createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
            putImageData: (img) => { canvas._data = img.data; },
            createRadialGradient: () => ({ addColorStop() {} }),
            clearRect() {},
            fillRect() {},
            fillText() {},
            beginPath() {},
            closePath() {},
            moveTo() {},
            lineTo() {},
            quadraticCurveTo() {},
            arc() {},
            ellipse() {},
            stroke() {},
            fill() {},
            save() {},
            restore() {},
            translate() {},
            rotate() {},
            scale() {},
          };
        },
      };
      return canvas;
    };
  }
  return doc;
}

function loadGameHarness({ hash = '', fullWorld = false, userAgent = '', gpuRenderer = '', patchesFile = true, beforeRun } = {}) {
  const THREE = makeMockThree();
  const doc = makeMockDocument({ withCanvas: fullWorld, gpuRenderer });
  doc._gpuRenderer = gpuRenderer;
  const rafQueue = [];

  const audioCode = fs.readFileSync(new URL('../audio.js', import.meta.url), 'utf8');
  const texturesCode = fullWorld ? fs.readFileSync(new URL('../textures.js', import.meta.url), 'utf8') : null;
  const shadersCode = fullWorld ? fs.readFileSync(new URL('../shaders.js', import.meta.url), 'utf8') : null;
  const envCode = fs.readFileSync(new URL('../env.js', import.meta.url), 'utf8');
  const regionsCode = fs.readFileSync(new URL('../regions.js', import.meta.url), 'utf8');
  const worldCode = fullWorld ? fs.readFileSync(new URL('../world.js', import.meta.url), 'utf8') : null;
  const modelsCode = fs.readFileSync(new URL('../models.js', import.meta.url), 'utf8');
  const rigCode = fs.readFileSync(new URL('../rig.js', import.meta.url), 'utf8');
  const physicsCode = fs.readFileSync(new URL('../physics.js', import.meta.url), 'utf8');
  const animalsCode = fs.readFileSync(new URL('../animals.js', import.meta.url), 'utf8');
  const enemiesCode = fs.readFileSync(new URL('../enemies.js', import.meta.url), 'utf8');
  const flowCode = fs.readFileSync(new URL('../flow.js', import.meta.url), 'utf8');
  const transitionsCode = fs.readFileSync(new URL('../transitions.js', import.meta.url), 'utf8');
  const gameCode = fs.readFileSync(new URL('../game.js', import.meta.url), 'utf8');

  const makeAudioParam = () => ({
    value: 0,
    setValueAtTime: () => {},
    linearRampToValueAtTime: () => {},
    exponentialRampToValueAtTime: () => {},
    setTargetAtTime: () => {},
  });
  const winListeners = {};
  const windowObj = {
    innerHeight: 720,
    addEventListener: (ev, fn, opts) => {
      (winListeners[ev] ||= []).push({ fn, opts });
    },
    removeEventListener: (ev, fn) => {
      if (!winListeners[ev]) return;
      winListeners[ev] = winListeners[ev].filter(entry => entry.fn !== fn);
    },
    dispatchEvent: (evObj) => {
      const list = (winListeners[evObj.type] || []).slice();
      for (const entry of list) entry.fn(evObj);
    },
    getListeners: (ev) => winListeners[ev] || [],
    AudioContext: function () {
      return {
        currentTime: 0,
        sampleRate: 44100,
        destination: {},
        resume: () => {},
        createGain: () => ({ gain: makeAudioParam(), connect: () => {} }),
        createBiquadFilter: () => ({ type: 'lowpass', frequency: makeAudioParam(), Q: makeAudioParam(), connect: () => {} }),
        createOscillator: () => ({ type: 'sine', frequency: makeAudioParam(), detune: makeAudioParam(), connect: () => {}, start: () => {}, stop: () => {} }),
        createBuffer: (_c, l) => ({ getChannelData: () => new Float32Array(l) }),
        createBufferSource: () => ({ buffer: null, connect: () => {}, start: () => {}, stop: () => {} }),
      };
    },
  };

  let quality = 'high';
  let skyProgress = 0;
  let totemCol = null;
  let colliders = [];
  const mockScene = fullWorld ? null : new THREE.Scene();
  const mockCamera = fullWorld ? null : new THREE.PerspectiveCamera();
  const mockRenderer = fullWorld ? null : new THREE.WebGLRenderer();

  // The game's Math with fixed dice: every load deals the same numbers in the same order, so no test passes or fails by luck.
  let roll = 12345;
  const fixedMath = Object.create(Math, {
    random: { value: () => (roll = (Math.imul(roll, 1664525) + 1013904223) >>> 0) / 2 ** 32 },
  });

  const sandbox = {
    Math: fixedMath,
    Number,
    Array,
    Object,
    Map,
    Set,
    WeakSet,
    WeakMap,
    Float32Array,
    Uint16Array,
    Uint8Array,
    Uint8ClampedArray,
    Int32Array,
    console,
    performance: { now: () => 1000 },
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 1,
    requestAnimationFrame: (fn) => { rafQueue.push(fn); return rafQueue.length; },
    addEventListener: windowObj.addEventListener,
    removeEventListener: windowObj.removeEventListener,
    innerWidth: 1280,
    innerHeight: 720,
    devicePixelRatio: 2,
    location: { hash },
    document: doc,
    window: windowObj,
    THREE,
  };

  if (!fullWorld) {
    Object.assign(sandbox, {
      Textures: { sets: {} },
      Shaders: {
        MAX_TRAMPLERS: 16,
        uniforms: {
          uClothMotion: {
            value: {
              x: 0, y: 0, z: 0, w: 0.25,
              set(x, y, z, w) { this.x = x; this.y = y; this.z = z; this.w = w; },
            },
          },
        },
        tramplers: Array.from({ length: 16 }, () => ({ x: 0, y: -999, z: 0, w: 0 })),
        setTrampler(i, x, y, z, r) {
          if (i >= 0 && i < 16) {
            this.tramplers[i].x = x;
            this.tramplers[i].y = y;
            this.tramplers[i].z = z;
            this.tramplers[i].w = r;
          }
        },
        clearTramplersFrom(start) {
          for (let i = Math.max(0, start | 0); i < 16; i++) {
            this.tramplers[i].x = 0;
            this.tramplers[i].y = -999;
            this.tramplers[i].z = 0;
            this.tramplers[i].w = 0;
          }
        },
        setClothMotion(s, v, r, w) {
          this.uniforms.uClothMotion.value.set(s || 0, v || 0, r || 0, w !== undefined ? w : 0.25);
        },
        setCelestial() {},
        setWind() {},
        waterHeightAt: () => 0,
        createGlowSprite: () => new THREE.Sprite(new THREE.SpriteMaterial()),
        createStarfieldMaterial: () => new THREE.ShaderMaterial({ uniforms: { uStarAlpha: { value: 1 } } }),
        createCloudMaterial: () => new THREE.ShaderMaterial({ uniforms: {} }),
      },
      WATER_Y: 0,
      AT_RUINS_CORNER: hash === '#ruins' || hash === '#ruins-today', // world.js works this out
      DAY_SKY_MAX_LIT: 8,
      heightAt: () => 2.0,
      terrainNormalAt: (_x, _z, out) => {
        const o = out || {};
        o.x = 0; o.y = 1; o.z = 0;
        return o;
      },
      surfaceAt: () => 'grass',
      setTotemCollider: (x, z, r) => { totemCol = { x, z, r }; },
      clearTotemCollider: () => { totemCol = null; },
      getNearbyColliders: (x, z, rad, out) => {
        const arr = out || [];
        arr.length = 0;
        for (const c of colliders) {
          if (Math.hypot(c.x - x, c.z - z) <= rad + c.r) arr.push(c);
        }
        if (totemCol && Math.hypot(totemCol.x - x, totemCol.z - z) <= rad + totemCol.r) {
          arr.push(totemCol);
        }
        return arr;
      },
      landSpot: (px, pz, minD, maxD) => ({ x: px + (minD + maxD) * 0.5, z: pz, h: 2.0 }),
      waterSpot: (px, pz, minD, maxD) => ({ x: px + (minD + maxD) * 0.5, z: pz, h: -4.0 }),
      constellationNameFor: (n) => 'Constellation ' + n,
      addConstellation: () => {},
      setQuality: (m) => { quality = (m === 'balanced' || m === 'fast') ? m : 'high'; return quality; },
      getQuality: () => quality,
      getViewRadius: () => 3,
      isChunkCulled: () => false,
      updateChunkCulling: () => {},
      setSkyProgress: (lit) => { skyProgress = lit; },
      updateChunks: () => false,
      updateEnvironment: () => {},
      propsLoaded: true,
      buildWarmProps: () => () => {},
      scene: mockScene,
      camera: mockCamera,
      renderer: mockRenderer,
    });
  }

  sandbox.navigator = { userAgent };
  sandbox.globalThis = sandbox;
  if (beforeRun) beforeRun(sandbox, doc);

  const chunksToRun = fullWorld
    ? [
      audioCode, texturesCode, shadersCode, envCode,
      fs.readFileSync(new URL('../ruins-meadow.js', import.meta.url), 'utf8'),
      fs.readFileSync(new URL('../ruins-corner.js', import.meta.url), 'utf8'),
      patchesFile ? fs.readFileSync(new URL('../soft-patches.js', import.meta.url), 'utf8') : '',
      regionsCode, worldCode,
      modelsCode, rigCode, physicsCode, animalsCode, enemiesCode, flowCode, transitionsCode, gameCode,
    ]
    : [
      audioCode, envCode, regionsCode,
      'var worldLandmarks = Regions.buildWorldLandmarks(scene, heightAt, terrainNormalAt, Textures);',
      modelsCode, rigCode, physicsCode, animalsCode, enemiesCode, flowCode, transitionsCode, gameCode,
    ];

  vm.runInNewContext(chunksToRun.join('\n'), sandbox);

  const dbg = sandbox.window.__GAME_DEBUG__ || sandbox.__GAME_DEBUG__;
  return {
    sandbox,
    dbg,
    doc,
    win: windowObj,
    scene: fullWorld ? dbg.scene : mockScene,
    THREE,
    rafQueue,
    getTotemCol: () => totemCol,
    setColliders: (c) => { colliders = c; },
    getQualityState: () => (fullWorld ? dbg.getQuality() : quality),
    getSkyProgress: () => skyProgress,
  };
}

test('two loads of the game play the same ten seconds: same Gloom, creatures, cocoons and stars in the same places', () => {
  const play = () => {
    const { dbg, rafQueue } = loadGameHarness({ hash: '#test' });
    for (let i = 1; i <= 250; i++) rafQueue[rafQueue.length - 1](1000 + i * 40);
    const where = ({ mesh, position }) => { const p = (mesh || {}).position || position; return [p.x, p.y, p.z]; };
    return JSON.stringify({ glooms: dbg.glooms.map(where), wild: dbg.wild.map(where), cocoons: dbg.cocoons.map(where), pickups: dbg.pickups.map(where) });
  };
  const first = play();
  assert.ok(JSON.parse(first).glooms.length && JSON.parse(first).wild.length, 'the ten seconds must hold Gloom and creatures to compare');
  assert.ok(first === play(), 'a second load must repeat the first exactly');
});

test('index.html fixes typo, loads scripts in exact order, and includes upgraded HUD & Z-target elements', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.ok(!html.includes("they\\'ll"), 'must fix escaped they\\\'ll typo');
  assert.ok(html.includes("they'll"), "must contain proper they'll contraction");
  assert.ok(html.includes('backdrop-filter: blur(8px)'), 'HUD pills should use backdrop-filter blur');
  assert.ok(html.includes('id="qualityBtn"'), 'must include #qualityBtn');
  assert.ok(html.includes('Quality: High'), 'must label #qualityBtn Quality: High initially');
  assert.ok(html.includes('id="soundBtn"'), 'must include #soundBtn');
  assert.ok(html.includes('id="lockReticle"'), 'must include #lockReticle');
  assert.ok(html.includes('id="letterboxTop"'), 'must include #letterboxTop');
  assert.ok(html.includes('id="letterboxBot"'), 'must include #letterboxBot');
  assert.ok(html.includes('id="controlsBtn"'), 'must include #controlsBtn in HUD');
  assert.ok(html.includes('id="controlsPanel"'), 'must include toggleable #controlsPanel');
  assert.ok(html.includes('id="heartsHud"'), 'must include #heartsHud for 6 hearts');
  assert.ok(html.includes('id="topHudBar"'), 'must wrap top HUD in responsive #topHudBar container');
  assert.ok(html.includes('id="statusRow"'), 'must stack hearts & air meter cleanly in flow inside #statusRow');
  assert.ok(html.includes('id="touchControls"') && html.includes('id="touchJoyBase"') && html.includes('id="touchToggleBtn"'), 'must include responsive mobile touch controls & toggle');
  assert.ok(html.includes('viewport-fit=cover'), 'viewport meta must include viewport-fit=cover for mobile notches');
  assert.ok(html.includes('id="aimReticle"'), 'must include manual #aimReticle crosshair');
  assert.ok(html.includes('id="damageFlash"'), 'must include #damageFlash vignette');
  assert.ok(html.includes('id="deathOverlay"'), 'must include #deathOverlay respawn screen');
  assert.ok(html.includes('z-active'), 'must include .z-active letterbox state');
  assert.ok(html.includes('Shift'), 'controls must document Shift sprint');
  assert.ok(html.includes('C / X') || html.includes('C or X'), 'controls must document C/X directional roll');
  assert.ok(html.includes('Tab') && html.includes('Right-Click'), 'controls must document Tab / Right-Click lock-on');

  const scripts = [...html.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(scripts, [
    'home.js', // before the others: it puts the window's size right
    'vendor/three.min.js',
    'vendor/GLTFLoader.js',
    'vendor/SkeletonUtils.js',
    'music-keys.js',
    'audio.js',
    'textures.js',
    'shaders.js',
    'env.js',
    'ruins-meadow.js', // story 164
    'ruins-corner.js', // story 163
    'soft-patches.js', // story 168
    'regions.js',
    'worlddef.js',
    'hub.js',
    'world.js',
    'models.js',
    'rig.js',
    'physics.js',
    'animals.js',
    'enemies.js',
    'flow.js',
    'transitions.js',
    'game.js',
  ]);
  assert.ok(scripts.every(u => !/^https?:/.test(u)), 'no remote scripts');
  const three = fs.readFileSync(new URL('../vendor/three.min.js', import.meta.url), 'utf8');
  assert.ok(three.includes('const e="128"'), 'vendored three.js must be r128');

  // Players see "Lock-on", never "Z-Target" (comments may keep the old term)
  const visible = html.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '');
  assert.ok(!/z-?target/i.test(visible), 'no Z-Target in player-visible text');
  assert.ok(html.includes('<span class="ctrlDesc">Lock-on</span>'), 'controls row reads Lock-on');
  assert.ok(html.includes('Lock-on: Tab / Right-Click'), 'start screen line reads Lock-on');
  assert.ok(html.includes('aria-label="Toggle lock-on"'), 'touch Lock button label reads Toggle lock-on');
});

test('game.js exposes window.__GAME_DEBUG__, wires Physics/Models, and toggles quality button', () => {
  const { dbg, doc, getQualityState } = loadGameHarness({ hash: '#test' });
  assert.ok(dbg, 'window.__GAME_DEBUG__ must be defined');
  for (const key of [
    'P', 'Physics', 'Models', 'Shaders', 'Textures', 'Env', 'scene', 'camera', 'renderer',
    'glooms', 'cocoons', 'pickups', 'wild', 'followers', 'getTotem',
    'heightAt', 'terrainNormalAt', 'getNearbyColliders', 'setQuality',
    'getViewRadius', 'isChunkCulled', 'updateChunkCulling',
    'perfWatchdog', 'stepQualityDown',
    'setSkyProgress', 'lightTotem', 'shoot', 'spawnGloom', 'spawnCocoon',
  ]) {
    assert.ok(key in dbg, `debug handle must expose ${key}`);
  }
  assert.ok(dbg.player.userData.pelvis, 'player must be created via Models.makePlayer()');
  assert.ok(dbg.wish.mesh.userData.wings && dbg.wish.mesh.userData.halo, 'wish must be created via Models.makeWish()');

  const qBtn = doc.getElementById('qualityBtn');
  // 3-tier cycle: High -> Balanced -> Fast -> High
  qBtn.click();
  assert.equal(getQualityState(), 'balanced');
  assert.equal(qBtn.textContent, 'Quality: Balanced');
  qBtn.click();
  assert.equal(getQualityState(), 'fast');
  assert.equal(qBtn.textContent, 'Quality: Fast');
  qBtn.click();
  assert.equal(getQualityState(), 'high');
  assert.equal(qBtn.textContent, 'Quality: High');
});

test('pooled particle system uses 320 particles and 80 bubbles with zero runtime scene.add or Material allocations', () => {
  const { dbg, scene, rafQueue } = loadGameHarness({ hash: '#test' });
  const instanced = scene.children.filter(c => c.count === 320 || c.count === 80);
  assert.equal(instanced.length, 2, 'should add exactly two InstancedMeshes (320 particles + 80 bubbles)');

  const pMesh = instanced.find(c => c.count === 320);
  const bMesh = instanced.find(c => c.count === 80);
  pMesh.instanceMatrix.needsUpdate = false;
  if (pMesh.instanceColor) pMesh.instanceColor.needsUpdate = false;
  bMesh.instanceMatrix.needsUpdate = false;
  if (bMesh.instanceColor) bMesh.instanceColor.needsUpdate = false;

  // Idle frame with zero active particles should not flag dirty buffers
  rafQueue[0](1016);
  assert.equal(pMesh.instanceMatrix.needsUpdate, false, 'idle frame should not upload particle matrix');
  assert.equal(bMesh.instanceMatrix.needsUpdate, false, 'idle frame should not upload bubble matrix');

  const addsBefore = scene.addCalls;
  dbg.burst(dbg.P.x, dbg.P.y + 1, dbg.P.z, 0xffd93b, 12, false);
  dbg.dustBurst(dbg.P.x, dbg.P.y, dbg.P.z, 5, 'sand');
  dbg.splashBurst(dbg.P.x, 0, dbg.P.z, 6);
  dbg.burst(dbg.P.x, dbg.P.y + 1, dbg.P.z, 0xff8fb0, 4, true);
  assert.equal(scene.addCalls, addsBefore, 'burst/dustBurst/splashBurst must not call scene.add()');

  rafQueue[rafQueue.length - 1](1032);
  assert.equal(pMesh.instanceMatrix.needsUpdate, true, 'active particles should upload instanceMatrix');
  assert.equal(bMesh.instanceMatrix.needsUpdate, true, 'active bubbles should upload instanceMatrix');
});

test('Gloomblob combat applies knockback impulse, spawns bouncing star drops, and respects roll invulnT', () => {
  const { dbg, rafQueue, doc } = loadGameHarness({ hash: '#test' });
  dbg.spawnGloom();
  assert.ok(dbg.glooms.length >= 1, 'should spawn gloom');
  const g = dbg.glooms[0];
  g.mesh.position.set(dbg.P.x, dbg.P.y, dbg.P.z + 5);
  dbg.P.facing = 0;

  // First hit applies knockback impulse & recoil flash (3 HP -> 2 HP)
  dbg.Physics.toggleLockOn();
  dbg.shoot();
  for (let i = 0; i < 12; i++) rafQueue[rafQueue.length - 1](1050 + i * 20);
  assert.equal(g.hp, 2, 'first Star Bolt hit reduces 3 HP gloom to 2');
  assert.ok(Math.hypot(g.kx, g.kz) > 0.5 || g.ky > 0, 'hitGloom should apply knockback impulse');

  // Second and third hits defeat gloom and spawn bouncing star pickups
  for (let shot = 0; shot < 2; shot++) {
    rafQueue[rafQueue.length - 1](1350 + shot * 450);
    rafQueue[rafQueue.length - 1](1400 + shot * 450);
    g.mesh.position.set(dbg.P.x, dbg.P.y, dbg.P.z + 5);
    dbg.shoot();
    for (let i = 0; i < 14; i++) rafQueue[rafQueue.length - 1](1425 + shot * 450 + i * 20);
  }
  const pickupsBefore = 0;
  for (let i = 0; i < 12; i++) rafQueue[rafQueue.length - 1](2300 + i * 25);
  assert.equal(dbg.glooms.includes(g), false, '3 Star Bolt hits should defeat 3 HP gloom');
  assert.ok(dbg.pickups.length >= pickupsBefore + 2, 'defeating gloom should spawn 2-3 star pickups');
  const dropped = dbg.pickups.filter(p => p.userData.kind === 'star');
  assert.ok(dropped.some(p => p.userData.bouncing === true || p.userData.bounces >= 1), 'dropped stars should bounce');
  dbg.Physics.clearLockOn();

  // Collect a dropped star so Starkeeper carries >= 1 star
  const starPickup = dropped[0];
  starPickup.userData.bouncing = false;
  starPickup.userData.baseY = dbg.P.y + 0.8;
  starPickup.position.set(dbg.P.x, dbg.P.y + 0.8, dbg.P.z);
  rafQueue[rafQueue.length - 1](2050);
  assert.ok(Number(doc.getElementById('starCount').textContent) >= 1, 'player should collect dropped star');

  // Dodge-roll invulnerability prevents star theft even right on top of gloom
  dbg.spawnGloom();
  const g2 = dbg.glooms[dbg.glooms.length - 1];
  g2.mesh.position.set(dbg.P.x, dbg.P.y, dbg.P.z + 0.5);
  dbg.P.invulnT = 0.35;
  const starsBeforeInvuln = Number(doc.getElementById('starCount').textContent);
  rafQueue[rafQueue.length - 1](2100);
  assert.equal(g2.stolen, false, 'invulnT > 0 should block gloom star theft');
  assert.equal(Number(doc.getElementById('starCount').textContent), starsBeforeInvuln, 'star count unchanged during roll invuln');
});

test('Z-target updates HUD reticle + letterbox, sends Wish overhead, and Totem manages collider', () => {
  const { dbg, rafQueue, doc, getTotemCol } = loadGameHarness({ hash: '#test' });
  const totem = dbg.getTotem();
  assert.ok(totem, 'beginGame should spawn totem');
  assert.ok(getTotemCol() && Math.abs(getTotemCol().r - 1.15) < 0.01, 'totem should register 1.15 collider');

  dbg.spawnGloom();
  const g = dbg.glooms[0];
  g.mesh.position.set(dbg.P.x, dbg.P.y, dbg.P.z + 6);
  dbg.Physics.toggleLockOn();
  assert.ok(dbg.Physics.lockTarget, 'lockTarget should engage');

  for (let i = 0; i < 25; i++) rafQueue[rafQueue.length - 1](1050 + i * 30);
  assert.equal(doc.body.classList.contains('z-active'), true, 'body should have z-active class when locked');
  assert.equal(doc.getElementById('lockReticle').style.opacity, '1', 'lock reticle should be visible');
  assert.ok(doc.getElementById('lockReticle').style.transform.includes('translate3d'), 'reticle uses translate3d');
  assert.ok(dbg.wish.mesh.position.y > g.mesh.position.y + 1.2, 'Wish should arc above locked target');

  dbg.lightTotem();
  assert.equal(getTotemCol(), null, 'lightTotem should clear totem collider');
});

test('wild critters and followers resolve solid prop colliders and hot loops avoid Vector3 allocations', () => {
  const { dbg, rafQueue, setColliders } = loadGameHarness({ hash: '#test' });
  const gameSrc = fs.readFileSync(new URL('../game.js', import.meta.url), 'utf8');
  const hotLoopStart = gameSrc.indexOf('function updateWish');
  assert.ok(hotLoopStart >= 0, 'updateWish must exist');
  const hotSection = gameSrc.slice(hotLoopStart);
  assert.ok(!hotSection.includes('new THREE.Vector3'), 'hot update functions must not allocate new THREE.Vector3');

  // Place a rock collider and ensure follower is pushed outside it (no hollow guard)
  setColliders([{ x: dbg.P.x + 2.0, z: dbg.P.z, r: 0.9 }]);
  dbg.spawnCocoon();
  assert.ok(dbg.cocoons.length >= 1, 'spawnCocoon should create a cocoon');
  const cc = dbg.cocoons[0];
  cc.mesh.position.set(dbg.P.x, 2, dbg.P.z + 2.2);
  dbg.P.facing = 0;
  dbg.meleeAttack();
  assert.ok(dbg.followers.length > 0, 'popping cocoon must deterministically create a follower');
  const f = dbg.followers[0];
  f.mesh.position.set(dbg.P.x + 2.1, 2, dbg.P.z + 0.05);
  rafQueue[rafQueue.length - 1](1500);
  rafQueue[rafQueue.length - 1](1550);
  const distToRock = Math.hypot(f.mesh.position.x - (dbg.P.x + 2.0), f.mesh.position.z - dbg.P.z);
  // Small critters (beetle/kiwi) use colRadius 0.34 + rock radius 0.90 = 1.24 push-out
  assert.ok(distToRock >= 1.22, `follower should be pushed outside rock collider, got dist=${distToRock}`);

  // Verify wild critter resolves solid prop collider during movement
  for (let i = 0; i < 4; i++) rafQueue[rafQueue.length - 1](1550 + i * 30);
  assert.ok(dbg.wild.length > 0, 'wild critters should spawn during update');
  const w = dbg.wild[0];
  w.state = 'wander';
  w.turnT = 5;
  w.dir = 0;
  const wx = dbg.P.x + 12.0;
  const wz = dbg.P.z + 12.0;
  setColliders([{ x: wx, z: wz, r: 0.9 }]);
  w.mesh.position.set(wx, 2, wz - 0.15);
  rafQueue[rafQueue.length - 1](1700);
  const wildDist = Math.hypot(w.mesh.position.x - wx, w.mesh.position.z - wz);
  assert.ok(wildDist >= 1.22, `wild critter should be pushed outside rock collider, got dist=${wildDist}`);
});

test('lightTotem enforces cooldown without double-spawning and stops spawning at 8/8 lit', () => {
  const { dbg, scene, rafQueue } = loadGameHarness({ hash: '#test' });
  const countTotemsInScene = () =>
    scene.children.filter(c => c.userData && c.userData.crystal && c.userData.ringA).length;

  assert.equal(countTotemsInScene(), 1, 'initial scene should have exactly 1 totem');

  // Light totems 1..7 and verify immediate frames respect cooldown and never leave >1 totem in scene
  for (let n = 1; n < 8; n++) {
    dbg.lightTotem();
    assert.equal(dbg.getTotem() === null, true, `totem should be null during cooldown after lighting #${n}`);
    assert.equal(countTotemsInScene(), 0, 'no orphaned totem should remain in scene');
    // Step 2 frames (<0.25s) -> still in cooldown
    rafQueue[rafQueue.length - 1](1000 + n * 500 + 30);
    assert.equal(dbg.getTotem() === null, true, 'totem should wait for 0.25s cooldown before respawning');
    // Step past 0.25s -> exactly 1 new totem spawns
    for (let k = 1; k <= 8; k++) rafQueue[rafQueue.length - 1](1000 + n * 500 + 30 + k * 40);
    assert.equal(dbg.getTotem() !== null, true, `totem #${n + 1} should respawn after cooldown`);
    assert.equal(countTotemsInScene(), 1, `scene must contain exactly 1 totem (not 2) on #${n + 1}`);
  }

  // Light 8th totem -> 8/8 complete, totem must NOT respawn even after many frames
  dbg.lightTotem();
  assert.equal(dbg.getTotem() === null, true);
  for (let k = 1; k <= 20; k++) rafQueue[rafQueue.length - 1](6000 + k * 40);
  assert.equal(dbg.getTotem() === null, true, 'totem must not respawn once lit >= 8');
  assert.equal(countTotemsInScene(), 0, 'scene must have 0 totems at 8/8');
});

test('ending card stays hidden until 8/8, then shows once with stats and dismisses cleanly', () => {
  const { dbg, doc, rafQueue } = loadGameHarness({ hash: '#test' });
  const overlay = doc.getElementById('endOverlay');
  const stats = doc.getElementById('endStats');

  for (let n = 1; n < 8; n++) {
    dbg.lightTotem();
    rafQueue[rafQueue.length - 1](1000 + n * 500 + 30);
    for (let k = 1; k <= 8; k++) rafQueue[rafQueue.length - 1](1000 + n * 500 + 30 + k * 40);
  }
  assert.equal(overlay.classList.contains('show'), false, 'no ending card after 7 lights');
  assert.equal(dbg.isEndingShown(), false);

  dbg.lightTotem(); // 8th totem; the 2.5 s timer is a no-op stub in this harness
  assert.equal(dbg.isEndingShown(), false, 'card waits for the 2.5 s timer');

  dbg.showEnding(); // stands in for the timer firing
  assert.equal(overlay.classList.contains('show'), true, 'ending card shows at 8/8');
  assert.equal(overlay.inert, false, 'shown card is interactive');
  assert.match(stats.textContent, /^Friends \d+ · Secrets 0\/6 · Time \d+:\d{2}$/, 'stats line format');

  dbg.hideEnding();
  assert.equal(overlay.classList.contains('show'), false, 'dismiss hides the card');
  assert.equal(overlay.inert, true, 'hidden card is inert');
  assert.equal(Number(doc.getElementById('litCount').textContent), 8, 'lit stays 8 after dismiss');

  dbg.showEnding(); // a second trigger must not re-show it
  assert.equal(overlay.classList.contains('show'), false, 'ending card never shows twice');
  assert.equal(dbg.isEndingShown(), false);
});

test('a key held when the ending card opens is dropped, so it is not stuck after the card closes', () => {
  const { dbg, win } = loadGameHarness({ hash: '#test' });
  win.dispatchEvent({ type: 'keydown', code: 'KeyW', key: 'w', repeat: false, preventDefault() {} });
  assert.equal(dbg.Physics.keys.KeyW, true, 'W is held before the card');
  dbg.showEnding(); // the card swallows the keyup that would release W
  assert.ok(!dbg.Physics.keys.KeyW, 'opening the card drops held keys');
});

test('magnetized uphill stars never stall above player head and Controls HUD panel toggles cleanly', () => {
  const { dbg, doc, rafQueue } = loadGameHarness({ hash: '#test' });

  // Place a fallen star 2.4 units ABOVE the player (simulating uphill spawn while player stepped downhill)
  const star = dbg.Models.makeStarPickup();
  star.position.set(dbg.P.x + 1.2, dbg.P.y + 3.2, dbg.P.z);
  star.userData = { kind: 'star', baseY: dbg.P.y + 3.2, bouncing: false, vx: 0, vy: 0, vz: 0, bounces: 0, age: 1 };
  dbg.scene.add(star);
  dbg.pickups.push(star);

  const starsBefore = Number(doc.getElementById('starCount').textContent);
  for (let k = 1; k <= 30; k++) rafQueue[rafQueue.length - 1](1000 + k * 30);
  assert.equal(dbg.pickups.includes(star), false, 'uphill magnetized star must zip cleanly into player and collect (never stall overhead)');
  assert.ok(Number(doc.getElementById('starCount').textContent) >= starsBefore + 1, 'star count should increment');

  // Toggle Controls reminder panel via button click
  const cBtn = doc.getElementById('controlsBtn');
  const panel = doc.getElementById('controlsPanel');
  assert.equal(panel.classList.contains('open'), false, 'controlsPanel starts closed');
  cBtn.click();
  assert.equal(panel.classList.contains('open'), true, 'clicking Controls button opens controlsPanel');
  cBtn.click();
  assert.equal(panel.classList.contains('open'), false, 'clicking Controls button again closes controlsPanel');
});

test('melee combos, player health/respawn, and mortal fighting companions work end-to-end', () => {
  const { dbg, doc, rafQueue } = loadGameHarness({ hash: '#test' });

  // 1. Player starts at 12 half-hearts (6 full hearts); Gloomblobs start at 3 HP
  assert.equal(dbg.P.hp, 12, 'player starts with 12 half-hearts (6 hearts)');
  dbg.spawnGloom();
  const g = dbg.glooms[0];
  assert.equal(g.hp, 3, 'gloomblobs should have 3 HP for combo combat');
  g.mesh.position.set(dbg.P.x, dbg.P.y, dbg.P.z + 2.1);
  dbg.P.facing = 0;

  // Melee combo hit reduces gloom HP
  assert.equal(typeof dbg.meleeAttack, 'function', 'debug handle should expose meleeAttack');
  dbg.meleeAttack();
  assert.equal(g.hp, 2, 'first melee hit deals 1 dmg to gloomblob');

  // 2. Companions actively defend player (attack gloom, NEVER dig random stars) and can take damage & die
  dbg.spawnCocoon();
  const cc = dbg.cocoons[0];
  cc.mesh.position.set(dbg.P.x, dbg.P.y, dbg.P.z + 2.0);
  dbg.P.facing = 0;
  for (let k = 0; k < 10; k++) rafQueue[rafQueue.length - 1](1050 + k * 40);
  dbg.meleeAttack(); // pop cocoon via melee!
  assert.ok(dbg.followers.length >= 1, 'melee attack pops cocoon and adds companion');
  const ally = dbg.followers[0];
  assert.ok(ally.stats && ally.hp === ally.maxHp && ally.maxHp >= 3 && ally.maxHp <= 7,
    `companion starts at full species-balanced HP (3-7), got ${ally.hp}/${ally.maxHp}`);
  assert.equal(ally.findT, undefined, 'companions must NOT have random star-digging findT timer');
  assert.ok(typeof ally.displayName === 'string' && ally.displayName.includes(' the '), `companion should have unique individual displayName, got ${ally.displayName}`);

  // Position ally right next to gloom -> ally damages gloom
  g.mesh.position.set(dbg.P.x + 2.0, dbg.P.y, dbg.P.z + 2.0);
  ally.mesh.position.set(dbg.P.x + 1.5, dbg.P.y, dbg.P.z + 2.0);
  ally.atkCooldown = 0;
  const gHpBefore = g.hp;
  for (let k = 0; k < 15; k++) rafQueue[rafQueue.length - 1](1600 + k * 40);
  assert.ok(g.hp < gHpBefore || !dbg.glooms.includes(g), 'fighting companion should damage nearby gloom');

  // Companion takes mitigated damage and dies at 0 HP, updating Friends count
  assert.equal(typeof dbg.damageCompanion, 'function', 'debug handle should expose damageCompanion');
  dbg.damageCompanion(ally, ally.maxHp * 3);
  assert.equal(dbg.followers.includes(ally), false, 'companion at 0 HP must die and leave parade');
  assert.equal(Number(doc.getElementById('friendCount').textContent), dbg.followers.length);

  // 3. Player damage -> death at 0 HP -> respawn with full 12 HP & surviving friends regrouped
  dbg.spawnCocoon();
  dbg.cocoons[dbg.cocoons.length - 1].mesh.position.set(dbg.P.x, dbg.P.y, dbg.P.z + 1.8);
  dbg.P.facing = 0;
  for (let k = 0; k < 12; k++) rafQueue[rafQueue.length - 1](2400 + k * 40);
  dbg.meleeAttack();
  assert.ok(dbg.followers.length >= 1, 'have a surviving friend before death');
  dbg.followers[0].mesh.position.set(dbg.P.x + 40, dbg.P.y, dbg.P.z + 40);

  dbg.damagePlayer(12, 'test');
  assert.equal(dbg.P.dead, true, 'reaching 0 HP triggers dead state');
  assert.equal(doc.getElementById('deathOverlay').classList.contains('show'), true, 'death overlay appears');
  // Advance past 2.0s respawn timer
  for (let k = 0; k < 60; k++) rafQueue[rafQueue.length - 1](3000 + k * 45);
  assert.equal(dbg.P.dead, false, 'player should respawn after 2.0s');
  assert.equal(dbg.P.hp, 12, 'respawn restores full 12 HP');
  const distFriend = Math.hypot(dbg.followers[0].mesh.position.x - dbg.P.x, dbg.followers[0].mesh.position.z - dbg.P.z);
  assert.ok(distFriend < 8, `surviving friend must rejoin player on respawn, dist=${distFriend}`);
});

test('3-step Star-Shot sequence and Melee<->Shot hybrid combos fire distinct projectiles and pierce/explode', () => {
  const { dbg, rafQueue } = loadGameHarness({ hash: '#test' });
  dbg.P.onGround = true;
  dbg.P.facing = 0;
  let now = 5000;
  const tick = (n, step = 40) => {
    for (let k = 0; k < n; k++) {
      now += step;
      rafQueue[rafQueue.length - 1](now);
    }
  };
  const clearBolts = () => {
    while (dbg.bolts.length) {
      const b = dbg.bolts.pop();
      dbg.scene.remove(b.mesh);
    }
  };

  // 1. F -> F -> F sequential Star-Shot combo: 1 bolt -> 2 twin bolts -> 1 exploding Star-Orb
  clearBolts();
  assert.equal(dbg.shoot(), 1);
  assert.equal(dbg.bolts.length, 1, 'F step 1 spawns 1 star bolt');
  tick(8, 35); // past 0.22s cooldown, well inside 0.80s chain window
  clearBolts();
  assert.equal(dbg.shoot(), 2);
  assert.equal(dbg.bolts.length, 2, 'F -> F step 2 spawns 2 Twin Starlight Bolts');
  tick(8, 35);
  clearBolts();
  assert.equal(dbg.shoot(), 3);
  assert.equal(dbg.bolts.length, 1, 'F -> F -> F step 3 spawns 1 Grand Star-Orb');
  assert.ok(dbg.bolts[0].explodeRadius >= 3.0 && dbg.bolts[0].dmg === 2, 'Grand Star-Orb deals 2 heavy AoE dmg');

  // 2. Click -> F => 3-Bolt Star-Fan Scatter
  tick(14, 35);
  clearBolts();
  dbg.P.meleeT = 0; dbg.P.meleeStep = 0; dbg.P.comboWindowT = 0;
  dbg.meleeAttack();
  assert.equal(dbg.shoot(), 'fan');
  assert.equal(dbg.bolts.length, 3, 'Click -> F spawns 3-bolt Star-Fan Scatter');

  // 3. Click -> Click -> F => Piercing Comet Lance (pierces straight through two lined-up glooms!)
  tick(12, 35);
  clearBolts();
  dbg.P.meleeT = 0; dbg.P.meleeStep = 0; dbg.P.comboWindowT = 0;
  dbg.meleeAttack();
  dbg.P.meleeT = 0;
  dbg.meleeAttack();
  assert.equal(dbg.shoot(), 'comet');
  assert.equal(dbg.bolts.length, 1);
  assert.equal(dbg.bolts[0].pierce, true, 'Piercing Comet must have pierce=true');
  assert.equal(dbg.bolts[0].dmg, 2, 'Piercing Comet deals 2 heavy dmg');

  // 4. Click x3 -> F => 6-Bolt 360° Constellation Nova
  tick(14, 35);
  clearBolts();
  dbg.P.meleeT = 0; dbg.P.meleeStep = 2; dbg.P.comboWindowT = 0.5;
  dbg.meleeAttack(); // Hit 3 Spin
  assert.equal(dbg.shoot(), 'nova');
  assert.equal(dbg.bolts.length, 6, 'Click x3 -> F spawns 6-bolt 360° Constellation Nova');
});

test('pooled sand & snow footprints use zero runtime scene.add, persist on dry ground, and wash away under shoreline waves', () => {
  const { dbg, sandbox, scene, rafQueue } = loadGameHarness({ hash: '#test' });
  let waveY = -0.2;
  sandbox.Shaders.waterHeightAt = () => waveY;
  sandbox.heightAt = (x) => (x < 0 ? 0.12 : 2.5);

  assert.ok(dbg.footprintPool && dbg.footprintPool.capacity === 240, 'footprint pool should pre-allocate 240 slots');
  assert.equal(typeof dbg.stampFootprint, 'function');

  const addsBefore = scene.addCalls;
  // Stamp 1 shoreline wet-sand print (x=-5, y=0.12), 1 high dry-sand print (x=5, y=2.5), and 1 snow print (x=10, y=2.5)
  assert.equal(dbg.stampFootprint(-5, 0.12, 0, 0.4, 'sand', -1, 1.0), true);
  assert.equal(dbg.stampFootprint(5, 2.5, 0, 0.4, 'sand', 1, 1.0), true);
  assert.equal(dbg.stampFootprint(10, 2.5, 0, 0.4, 'snow', -1, 1.0), true);
  assert.equal(dbg.stampFootprint(12, 2.5, 0, 0.4, 'grass', 1, 1.0), false, 'grass should not stamp footprints');
  assert.equal(scene.addCalls, addsBefore, 'stampFootprint must NEVER call scene.add() at runtime');

  const activeSlots = () => dbg.footprintPool.slots.filter(s => s.active);
  assert.equal(activeSlots().length, 3, 'should have 3 active footprints');

  // With tide low (waveY = -0.2 < 0.12 - 0.14), all 3 prints stay intact after 0.5s
  let now = 2000;
  for (let i = 0; i < 12; i++) {
    now += 40;
    rafQueue[rafQueue.length - 1](now);
  }
  assert.equal(activeSlots().length, 3, 'all 3 footprints should persist when wave stays below shoreline print');

  // Shoreline wave rolls in (waveY = 0.25 >= 0.12 - 0.14) -> washes away the shoreline sand print cleanly!
  waveY = 0.25;
  for (let i = 0; i < 25; i++) {
    now += 40;
    rafQueue[rafQueue.length - 1](now);
  }
  const remaining = activeSlots();
  assert.equal(remaining.length, 2, 'shoreline wave must wash away the low sand footprint');
  assert.ok(remaining.every(s => s.x > 0), 'only high dry-sand and snow footprints should remain after wave washes shoreline');
});

test('updateGrassTramplers feeds nearby companions, wild critters, and gloomblobs into uTramplers', () => {
  const { dbg, sandbox, rafQueue } = loadGameHarness({ hash: '#test' });
  dbg.spawnGloom();
  const g = dbg.glooms[0];
  g.mesh.position.set(dbg.P.x + 3.5, dbg.P.y, dbg.P.z + 2.0);

  dbg.spawnCocoon();
  const cc = dbg.cocoons[0];
  cc.mesh.position.set(dbg.P.x, dbg.P.y, dbg.P.z + 2.0);
  dbg.P.facing = 0;
  dbg.meleeAttack(); // pop cocoon -> spawns a follower
  assert.ok(dbg.followers.length >= 1);
  const f = dbg.followers[0];
  f.mesh.position.set(dbg.P.x - 2.5, dbg.P.y, dbg.P.z + 1.5);

  // Step past melee hit-stop freeze frame onto a full simulation frame
  rafQueue[rafQueue.length - 1](1500);
  rafQueue[rafQueue.length - 1](1540);
  const active = sandbox.Shaders.tramplers.filter(t => t.w > 0);
  assert.ok(active.length >= 2, `Expected follower + gloomblob + wish/wild in uTramplers, got ${active.length}`);
  assert.ok(
    active.some(t => Math.hypot(t.x - g.mesh.position.x, t.z - g.mesh.position.z) < 0.8 && t.w >= 1.5),
    'Nearby Gloomblob must appear in grass trampler uniforms'
  );
  assert.ok(
    active.some(t => Math.hypot(t.x - f.mesh.position.x, t.z - f.mesh.position.z) < 0.8 && t.w >= 0.9),
    'Nearby companion must appear in grass trampler uniforms'
  );
  // Unused trailing slots must be cleared to w = 0
  for (let i = active.length; i < 16; i++) {
    assert.equal(sandbox.Shaders.tramplers[i].w, 0, `Unused trampler slot ${i} must have radius 0`);
  }
});

test('Region transitions, Tidecaller Pearl relic claiming, Secret Star Shrines, and guided Sunken City Totem work end-to-end', () => {
  const { dbg, sandbox, doc, rafQueue } = loadGameHarness({ hash: '#test' });
  let now = 2000;
  const tick = (n = 2, step = 40) => {
    for (let i = 0; i < n; i++) {
      now += step;
      rafQueue[rafQueue.length - 1](now);
    }
  };

  // 1. Starts in Star Sanctuary with 16 aquatic critters patrolling the Sunken City reef
  assert.equal(dbg.getCurrentRegion().id, 'sanctuary');
  assert.equal(dbg.aquaticCritters.length, 16, 'Should spawn 16 aquatic critters in the Sunken Underwater City');

  // 2. Stepping into Whispering Deep Forest triggers region banner & updates HUD pill
  dbg.P.x = 62;
  dbg.P.z = -78;
  tick(2);
  assert.equal(dbg.getCurrentRegion().id, 'whisperingForest');
  assert.equal(doc.getElementById('regionPill').textContent, 'Whispering Deep Forest');
  assert.equal(doc.getElementById('regionBanner').classList.contains('show'), true);

  // 3. Walking up to Tidecaller's Pearl pedestal claims breathing relic & shows aqua HUD badge
  const ro = dbg.worldLandmarks.relicObj;
  assert.equal(dbg.P.hasBreathRelic, false);
  dbg.P.x = ro.x;
  dbg.P.y = ro.y;
  dbg.P.z = ro.z;
  tick(2);
  assert.equal(dbg.P.hasBreathRelic, true, 'Approaching Tidecaller Pearl pedestal must claim breathing relic');
  assert.equal(ro.claimed, true);
  assert.equal(ro.pearlMesh.visible, false);
  assert.equal(doc.getElementById('relicBadge').style.display, 'inline-block');

  // 4. Discovering an off-path Secret Star Shrine grants +5 Stars, full HP, and increments Secrets 1/6
  const sec0 = dbg.worldLandmarks.secretObjs[0];
  dbg.P.hp = 6;
  const starsBefore = Number(doc.getElementById('starCount').textContent);
  dbg.P.x = sec0.x;
  dbg.P.y = sec0.y;
  dbg.P.z = sec0.z;
  tick(2);
  assert.equal(sec0.discovered, true, 'Approaching Secret Star Shrine must mark it discovered');
  assert.equal(dbg.getSecretsFound(), 1);
  assert.equal(Number(doc.getElementById('secretCount').textContent), 1);
  assert.equal(dbg.P.hp, dbg.P.maxHp, 'Secret Shrine discovery must restore full hearts');
  assert.ok(Number(doc.getElementById('starCount').textContent) >= starsBefore + 5, 'Secret Shrine must award +5 stars');

  // 5. Guided 8-Totem route places Totem #5 underwater at the Sunken Star-Temple!
  for (let k = 0; k < 4; k++) {
    dbg.lightTotem();
    tick(10, 40);
  }
  const t5 = dbg.getTotem();
  assert.ok(t5 && t5.underwater === true, 'Totem #5 must spawn underwater in the Sunken Underwater City');
  assert.equal(t5.x, dbg.Regions.TOTEM_ROUTE[4].x);
  assert.equal(t5.z, dbg.Regions.TOTEM_ROUTE[4].z);
});

test('hearts are only absorbed when needed, heal injured companions when player is full, companions leave sand/snow footprints, and region switches music', () => {
  const { dbg, sandbox, rafQueue } = loadGameHarness({ hash: '#test' });
  let now = 3000;
  const tick = (n = 2, step = 40) => {
    for (let i = 0; i < n; i++) {
      now += step;
      rafQueue[rafQueue.length - 1](now);
    }
  };

  // 1. Spawn a heart right on top of full-health Starkeeper -> must NOT be wasted!
  dbg.P.hp = dbg.P.maxHp;
  const heart = dbg.Models.makeHeartPickup();
  heart.position.set(dbg.P.x, dbg.P.y + 0.8, dbg.P.z);
  heart.userData = { kind: 'heart', baseY: dbg.P.y + 0.8, bouncing: false, vx: 0, vy: 0, vz: 0, bounces: 0, age: 1 };
  dbg.scene.add(heart);
  dbg.pickups.push(heart);
  tick(4);
  assert.equal(dbg.pickups.includes(heart), true, 'Full-health Starkeeper must NOT absorb/waste a dropped heart');

  // 2. Spawn an injured companion -> companion attracts & absorbs the spare heart to heal!
  dbg.spawnCocoon();
  const cc = dbg.cocoons[dbg.cocoons.length - 1];
  cc.mesh.position.set(dbg.P.x, dbg.P.y, dbg.P.z + 2.0);
  dbg.P.facing = 0;
  dbg.meleeAttack();
  tick(3);
  assert.ok(dbg.followers.length >= 1, 'Should have a companion');
  const ally = dbg.followers[0];
  ally.hp = 1; // injured!
  ally.mesh.position.set(dbg.P.x + 0.5, dbg.P.y, dbg.P.z);
  heart.position.set(dbg.P.x + 0.5, dbg.P.y + 0.6, dbg.P.z);
  tick(3);
  assert.equal(dbg.pickups.includes(heart), false, 'Injured companion should absorb spare heart when Starkeeper is full');
  assert.equal(ally.hp, Math.min(ally.maxHp, 3), 'Absorbing spare heart should restore +2 companion health (clamped to maxHp)');

  // 3. When Starkeeper IS hurt, Starkeeper absorbs a heart and heals!
  dbg.P.hp = 8;
  const heart2 = dbg.Models.makeHeartPickup();
  heart2.position.set(dbg.P.x, dbg.P.y + 0.8, dbg.P.z);
  heart2.userData = { kind: 'heart', baseY: dbg.P.y + 0.8, bouncing: false, vx: 0, vy: 0, vz: 0, bounces: 0, age: 1 };
  dbg.scene.add(heart2);
  dbg.pickups.push(heart2);
  tick(3);
  assert.equal(dbg.pickups.includes(heart2), false, 'Hurt Starkeeper should absorb heart');
  assert.equal(dbg.P.hp, 10, 'Heart should heal Starkeeper by +2 half-hearts');

  // 3b. Heart pickups cap at <= 12 active and expire cleanly after 32s so long sessions never carpet the world!
  dbg.P.hp = dbg.P.maxHp;
  ally.hp = ally.maxHp;
  for (let hi = 0; hi < 18; hi++) {
    sandbox.spawnHeartDrop(dbg.P.x + 8 + hi * 0.2, dbg.P.y, dbg.P.z + 8);
  }
  const activeHearts = dbg.pickups.filter(p => p.userData && p.userData.kind === 'heart');
  assert.ok(activeHearts.length <= 12, `Active heart drops must be capped at <= 12, got ${activeHearts.length}`);
  activeHearts[0].userData.age = 33;
  const expiredHeart = activeHearts[0];
  tick(2);
  assert.equal(dbg.pickups.includes(expiredHeart), false, 'Heart pickup older than 32s must expire cleanly');

  // 4. Companions walking on snow/sand leave crisp distance-synced footprints (all grounded body plans!)
  sandbox.surfaceAt = () => 'snow';
  const printsBefore = dbg.footprintPool.slots.filter(s => s.active).length;
  ally.mesh.position.set(dbg.P.x + 4.5, dbg.P.y, dbg.P.z + 4.5);
  tick(14, 35);
  const printsAfter = dbg.footprintPool.slots.filter(s => s.active).length;
  assert.ok(printsAfter > printsBefore, `Moving companion on snow must stamp footprints (${printsBefore} -> ${printsAfter})`);

  // 5. Crossing into Canyon Oasis switches Sound active region soundtrack to canyonOasis!
  dbg.P.x = -86;
  dbg.P.z = -14;
  tick(2);
  assert.notEqual(dbg.Sound.getRegion(), 'canyonOasis', 'The soundtrack must not follow a region the player has only just entered (story 009 hold-off)');
  tick(135); // 40 ms frames: past the 5 s MUSIC_HOLD_SECONDS
  assert.equal(dbg.Sound.getRegion(), 'canyonOasis', 'Staying in Canyon Oasis must switch generative soundtrack region');

  // 6. Firing a Star Bolt while facing AWAY from camera aim immediately turns Starkeeper toward shot AND spawns bolt at Staff-Lantern tip ahead!
  dbg.Physics.clearLockOn();
  dbg.P.meleeT = 0;
  dbg.P.comboWindowT = 0;
  dbg.P.x = 0;
  dbg.P.z = 0;
  dbg.P.y = dbg.heightAt(0, 0);
  dbg.P.facing = Math.PI; // facing -Z (away from camera look direction)
  dbg.player.rotation.y = Math.PI;
  dbg.camera.position.set(0, dbg.P.y + 3, -10);
  dbg.camera.lookAt(0, dbg.P.y + 2, 20);
  const boltsBefore = dbg.bolts.length;
  const shotRes = dbg.shoot();
  assert.ok(shotRes, 'shoot() should fire a Star Bolt');
  assert.equal(dbg.bolts.length, boltsBefore + 1, 'shoot() must spawn a bolt');
  const firedBolt = dbg.bolts[dbg.bolts.length - 1];
  assert.ok(Math.abs(dbg.Physics.wrapAngle(dbg.P.facing - 0)) < 0.25, `shoot() must turn P.facing toward +Z aim, got ${dbg.P.facing}`);
  assert.ok(Math.abs(dbg.Physics.wrapAngle(dbg.player.rotation.y - 0)) < 0.25, `shoot() must orient player mesh toward +Z aim on frame 0, got ${dbg.player.rotation.y}`);
  assert.ok(firedBolt.mesh.position.z > dbg.P.z + 0.85, `Star Bolt must launch ahead of Starkeeper from Staff-Lantern tip, got dz=${(firedBolt.mesh.position.z - dbg.P.z).toFixed(2)}`);
  assert.ok(firedBolt.mesh.position.y > dbg.P.y + 1.32, `Star Bolt must launch at raised Staff-Lantern tip height, got dy=${(firedBolt.mesh.position.y - dbg.P.y).toFixed(2)}`);

  // 7. CharacterRig attaches cleanly on debugHandle & live GLB staff-tip world pos drives shoot() muzzle!
  assert.ok(dbg.CharacterRig && typeof dbg.CharacterRig.attachToPlayer === 'function', 'debugHandle must expose CharacterRig');
  assert.ok(dbg.player.userData.glbRig, 'player must have glbRig controller attached');
  let rigUpdated = false;
  let smileCalled = false;
  const origGlbRig = dbg.player.userData.glbRig;
  dbg.player.userData.glbRig = {
    ready: true,
    update() { rigUpdated = true; },
    getStaffTipWorldPos(out) { return out.set(dbg.P.x + 0.45, dbg.P.y + 1.92, dbg.P.z + 1.55); },
    triggerEmote(name) { if (name === 'smile') smileCalled = true; },
  };
  tick(6, 50);
  assert.equal(rigUpdated, true, 'physics.js must delegate player animation to ready glbRig.update()');
  const shot2 = dbg.shoot();
  assert.ok(shot2, 'shoot() should fire with ready glbRig');
  const liveBolt = dbg.bolts[dbg.bolts.length - 1];
  assert.ok(Math.abs(liveBolt.mesh.position.y - (dbg.P.y + 1.92)) < 0.15, `GLB ready shoot() must launch bolt from live staff tip y=${dbg.P.y + 1.92}, got ${liveBolt.mesh.position.y}`);
  assert.ok(Math.abs(liveBolt.mesh.position.z - (dbg.P.z + 1.55)) < 0.25, `GLB ready shoot() must launch bolt from live staff tip z=${dbg.P.z + 1.55}, got ${liveBolt.mesh.position.z}`);
  dbg.lightTotem();
  assert.equal(smileCalled, true, 'Lighting a Star Totem must trigger Starkeeper smile facial emote');
  dbg.player.userData.glbRig = origGlbRig;
});

test('Companions actively defend themselves when attacked even far away from Starkeeper (not just when Starkeeper is near)', () => {
  const { dbg, rafQueue } = loadGameHarness({ hash: '#test' });
  let now = 2000;
  const tick = (n = 1, step = 40) => {
    for (let i = 0; i < n; i++) {
      now += step;
      rafQueue[rafQueue.length - 1](now);
    }
  };

  // Start cleanly with 1 companion far away (24u) from Starkeeper (outside the 14u player-escort radius!)
  dbg.glooms.length = 0;
  dbg.cocoons.length = 0;
  dbg.followers.length = 0;
  dbg.P.x = 0;
  dbg.P.z = 0;
  dbg.P.y = dbg.heightAt(0, 0);

  // Free a companion via cocoon crack
  dbg.spawnCocoon();
  const cc = dbg.cocoons[0];
  cc.mesh.position.set(0, dbg.P.y, 1.8);
  dbg.P.facing = 0;
  dbg.meleeAttack();
  tick(3);
  assert.ok(dbg.followers.length >= 1, 'Should have freed a companion');

  const ally = dbg.followers[0];
  ally.mesh.position.set(24, dbg.heightAt(24, 0), 0);
  ally.atkCooldown = 0;
  ally.hp = 3;

  // Spawn a Gloomblob directly attacking this distant companion (24u from Starkeeper!)
  dbg.spawnGloom();
  const g = dbg.glooms[0];
  g.mesh.position.set(25.4, dbg.heightAt(25.4, 0), 0);
  g.hp = 3;
  g.state = 'lunge';
  g.targetAlly = ally;
  const gloomHpBefore = g.hp;

  // Gloom lands a hit on the companion -> companion MUST record attacker and immediately fight back!
  dbg.damageCompanion(ally, 1, -3, 0, g);
  assert.equal(ally.attacker, g, 'damageCompanion must record attacking gloom for self-defense');
  tick(18, 40);
  assert.ok(g.hp < gloomHpBefore || !dbg.glooms.includes(g),
    `Attacked companion 24u away from Starkeeper must fight back and damage gloom (hp ${gloomHpBefore} -> ${g.hp})`);
});

test('Live pooled 3D staff ribbon trail activates per combo step with zero runtime scene.add allocations', () => {
  const { dbg } = loadGameHarness({ hash: '#test' });
  dbg.glooms.length = 0;
  dbg.cocoons.length = 0;

  assert.ok(dbg.staffTrail, 'window.__GAME_DEBUG__.staffTrail must be exposed');
  assert.equal(dbg.staffTrail.active, false);

  const addsBefore = dbg.scene.addCalls;
  assert.equal(dbg.meleeAttack(), true);
  assert.equal(dbg.staffTrail.active, true, 'Hit 1 must activate live pooled staff ribbon trail');
  assert.equal(dbg.staffTrail.colorHex, 0x5ef8e8, 'Hit 1 trail must use crisp celestial sea-teal');
  assert.equal(dbg.scene.addCalls, addsBefore, 'Triggering staff trail must perform ZERO scene.add calls');

  for (let i = 0; i < 5; i++) dbg.updateCombatVfx(0.025);
  assert.ok(dbg.staffTrail.sampleCount >= 4, `Staff trail must accumulate live samples, got ${dbg.staffTrail.sampleCount}`);

  // Chain into Hit 2 (cyan) -> Hit 3 Spin360 (blazing gold + wide 0.75 star-disc!)
  dbg.P.meleeT = 0;
  dbg.P.comboWindowT = 0.4;
  assert.equal(dbg.meleeAttack(), true);
  assert.equal(dbg.staffTrail.colorHex, 0x92f6ff, 'Hit 2 trail must use bright sky-cyan');
  for (let i = 0; i < 4; i++) dbg.updateCombatVfx(0.025);

  dbg.P.meleeT = 0;
  dbg.P.comboWindowT = 0.4;
  assert.equal(dbg.meleeAttack(), true);
  assert.equal(dbg.staffTrail.colorHex, 0xffd242, 'Hit 3 Spin360 trail must use blazing solar gold');
  assert.ok(dbg.staffTrail.widthFrac >= 0.70, `Hit 3 Spin360 must widen trail for massive helicopter star-disc, got ${dbg.staffTrail.widthFrac}`);
  for (let i = 0; i < 4; i++) dbg.updateCombatVfx(0.025);
  assert.equal(dbg.scene.addCalls, addsBefore, 'Updating staff trail across combo must perform ZERO scene.add calls');

  // After combo ends and fades out, trail hides cleanly
  dbg.P.meleeT = 0;
  dbg.P.meleeStep = 0;
  for (let i = 0; i < 15; i++) dbg.updateCombatVfx(0.03);
  assert.equal(dbg.staffTrail.active, false, 'Staff trail must deactivate cleanly after fade');
});

test('Animals module wiring: Timber Wolf, Starlight Manta, 16-reef ecosystem, rare 6-HP companions, and celebrations', () => {
  const { dbg, rafQueue } = loadGameHarness({ hash: '#test' });

  // 1. Debug handle exposes Animals, LAND, AQUA, and WATER_Y
  assert.ok(dbg.Animals && typeof dbg.Animals.updateWild === 'function', 'window.__GAME_DEBUG__.Animals must be wired');
  assert.ok(Array.isArray(dbg.LAND), 'debugHandle must expose LAND');
  assert.ok(Array.isArray(dbg.AQUA), 'debugHandle must expose AQUA');
  assert.equal(typeof dbg.WATER_Y, 'number', 'debugHandle must expose WATER_Y');

  // 2. Rosters include Timber Wolf (replacing Woodland Cub) and Starlight Manta
  assert.ok(dbg.LAND.some(s => s.name === 'Timber Wolf' && s.archetype === 'wolf'), 'LAND must contain Timber Wolf');
  assert.equal(dbg.LAND.some(s => s.name === 'Woodland Cub'), false, 'LAND must replace Woodland Cub with Timber Wolf');
  assert.ok(dbg.AQUA.some(s => s.name === 'Starlight Manta' && s.archetype === 'manta'), 'AQUA must contain Starlight Manta');

  // 3. Wish and 16 aquatic reef critters attach AnimalRig + physics states
  assert.ok(dbg.wish.mesh.userData.animalRig, 'Wish must attach an animalRig');
  assert.ok(dbg.wish.phys, 'Wish must carry a physics state');
  assert.equal(dbg.aquaticCritters.length, 16, 'Sunken City must spawn 16 aquatic critters');
  assert.ok(dbg.aquaticCritters.some(c => c.species && c.species.name === 'Starlight Manta'), 'Aquatic reef must include Starlight Manta');
  assert.ok(dbg.aquaticCritters.some(c => c.species && c.species.name === 'Moon Jelly'), 'Aquatic reef must include Moon Jelly');
  assert.ok(dbg.aquaticCritters.every(c => c.phys && c.mesh.userData.animalRig), 'Every aquatic critter must have phys and animalRig');

  // 4. Wild spawn attaches animalRig + phys
  dbg.spawnWild();
  assert.ok(dbg.wild.length >= 1, 'spawnWild must add wild critter');
  assert.ok(dbg.wild[0].phys && dbg.wild[0].mesh.userData.animalRig, 'Wild critter must attach animalRig and phys');

  // 5. Rare companion gets boosted maxHp (>= 6), hurt one-shot on damageCompanion, and celebrates on lightTotem + Secret Shrine
  const rareSp = dbg.Animals.RARE_SPECIES[0];
  dbg.addFollower(dbg.P.x + 1.5, dbg.P.y, dbg.P.z + 1.5, null, rareSp);
  const rareAlly = dbg.followers[dbg.followers.length - 1];
  assert.ok(rareAlly.maxHp >= 6 && rareAlly.maxHp <= 8, `Rare companion must have boosted maxHp (6-8), got ${rareAlly.maxHp}`);
  assert.equal(rareAlly.hp, rareAlly.maxHp, 'Rare companion must start at full HP');
  assert.ok(rareAlly.stats && rareAlly.stats.def >= 0.24, 'Rare Celestial Stag must carry rolled top-tier vanguard stats');
  assert.ok(rareAlly.phys && rareAlly.mesh.userData.animalRig, 'Companion must attach animalRig and phys');

  const hitOneShots = [];
  const origTrigger = rareAlly.mesh.userData.animalRig.triggerOneShot;
  rareAlly.mesh.userData.animalRig.triggerOneShot = (name, dur) => {
    hitOneShots.push({ name, dur });
    return origTrigger(name, dur);
  };
  dbg.damageCompanion(rareAlly, 1);
  assert.ok(hitOneShots.some(c => c.name === 'hit'), 'damageCompanion must trigger animalRig hit one-shot');

  // Reset grounded state then lightTotem -> celebrates with positive hop vy > 3.5!
  rareAlly.phys.vy = 0;
  rareAlly.phys.onGround = true;
  dbg.lightTotem();
  assert.ok(rareAlly.phys.vy > 3.5, `lightTotem must celebrate followers with positive hop vy > 3.5, got ${rareAlly.phys.vy}`);

  // Secret Star Shrine discovery also triggers celebration hop
  rareAlly.phys.vy = 0;
  rareAlly.phys.onGround = true;
  const sec0 = dbg.worldLandmarks.secretObjs[0];
  dbg.P.x = sec0.x;
  dbg.P.y = sec0.y;
  dbg.P.z = sec0.z;
  rafQueue[rafQueue.length - 1](2100);
  assert.equal(sec0.discovered, true);
  assert.ok(rareAlly.phys.vy > 3.5, `Secret Shrine discovery must celebrate followers with positive hop vy > 3.5, got ${rareAlly.phys.vy}`);
});

test('Enemies module wiring: threat escalation, pooled telegraph rings, proportional grass tramplers, and lazy Sunken City Stalkers', () => {
  const { dbg, sandbox, scene, rafQueue } = loadGameHarness({ hash: '#test' });

  // 1. Debug handle wires Enemies & initUnderwaterEnemies, and pre-allocates 4 TelegraphRings at startup
  assert.ok(dbg.Enemies && typeof dbg.Enemies.updateGlooms === 'function', 'window.__GAME_DEBUG__.Enemies must be wired');
  assert.equal(typeof dbg.initUnderwaterEnemies, 'function', 'debugHandle must expose initUnderwaterEnemies');
  const telegraphRings = scene.children.filter(c => c.name === 'TelegraphRing');
  assert.equal(telegraphRings.length, 4, 'startup must pre-allocate 4 pooled TelegraphRings on scene');
  assert.ok(telegraphRings.every(r => r.visible === false), 'pooled TelegraphRings must start hidden');

  // 2. Solo Sanctuary spawnGloom() stays Tier 1 Classic Gloomblob (3 HP) and zero Stalkers exist at startup
  dbg.glooms.length = 0;
  const soloClassic = dbg.spawnGloom();
  assert.ok(soloClassic, 'spawnGloom() should return spawned enemy state');
  assert.equal(soloClassic.tierKey, 'classic', 'solo Sanctuary spawnGloom() must spawn classic Gloomblob');
  assert.equal(soloClassic.hp, 3);
  assert.equal(soloClassic.maxHp, 3);
  assert.equal(dbg.glooms.filter(g => g.underwater).length, 0, 'underwater Stalkers must NOT clutter dbg.glooms at Sanctuary startup');

  // 3. With 6 followers & outer coordinates, all escalating Shadow Beast tiers spawn cleanly
  dbg.glooms.length = 0;
  for (let i = 0; i < 6; i++) {
    dbg.addFollower(dbg.P.x + 1 + i * 0.4, dbg.P.y, dbg.P.z + 1, null, dbg.LAND[0]);
  }
  dbg.P.x = 70;
  dbg.P.z = -12;

  const behemoth = dbg.spawnGloom('behemoth');
  assert.ok(behemoth && behemoth.tierKey === 'behemoth', 'spawnGloom("behemoth") must spawn Eclipse Behemoth');
  assert.ok(behemoth.maxHp >= 15, `Behemoth with 6 followers must scale HP >= 15, got ${behemoth.maxHp}`);

  const knight = dbg.spawnGloom('knight');
  assert.ok(knight && knight.tierKey === 'knight' && knight.maxHp === 10, 'spawnGloom("knight") must spawn 10-HP Dread Knight');

  const imp = dbg.spawnGloom('imp');
  assert.ok(imp && imp.tierKey === 'imp' && imp.maxHp === 8, 'spawnGloom("imp") must spawn 8-HP Cinder Imp');

  const puglin = dbg.spawnGloom('puglin');
  assert.ok(puglin && puglin.tierKey === 'puglin' && puglin.maxHp === 5, 'spawnGloom("puglin") must spawn 5-HP Shadow Puglin');

  // 4. Pooled telegraph ring activates during Behemoth windup with ZERO runtime scene.addCalls
  behemoth.mesh.position.set(dbg.P.x, dbg.P.y, dbg.P.z + 2.5);
  behemoth.state = 'windup';
  behemoth.stateT = 0.45;
  knight.mesh.position.set(dbg.P.x + 2.5, dbg.P.y, dbg.P.z + 2.0);
  knight.state = 'windup';
  knight.stateT = 0.35;
  imp.mesh.position.set(dbg.P.x - 2.5, dbg.P.y, dbg.P.z + 2.0);
  puglin.mesh.position.set(dbg.P.x + 2.0, dbg.P.y, dbg.P.z - 2.5);

  // Check proportional grass tramplers: Behemoth > Knight > Imp > Classic
  dbg.updateGrassTramplers();
  const activeTramplers = sandbox.Shaders.tramplers.filter(t => t.w > 0);
  const trFor = (enemy) => activeTramplers.find(
    t => Math.hypot(t.x - enemy.mesh.position.x, t.z - enemy.mesh.position.z) < 0.2
  );
  const behTr = trFor(behemoth);
  const kntTr = trFor(knight);
  const impTr = trFor(imp);
  assert.ok(behTr && kntTr && impTr, 'Shadow Beasts must register in grass tramplers');
  assert.ok(behTr.w > kntTr.w && kntTr.w > impTr.w, `Grass trampler radii must scale behemoth (${behTr.w}) > knight (${kntTr.w}) > imp (${impTr.w})`);

  // Settle ambient star/wild/cocoon pools in 4 warmup ticks, then verify windup telegraph rings do ZERO scene.addCalls
  for (let w = 0; w < 4; w++) rafQueue[rafQueue.length - 1](1320 + w * 40);
  behemoth.mesh.position.set(dbg.P.x, dbg.P.y, dbg.P.z + 2.5);
  behemoth.state = 'windup';
  behemoth.stateT = 0.45;
  knight.mesh.position.set(dbg.P.x + 2.5, dbg.P.y, dbg.P.z + 2.0);
  knight.state = 'windup';
  knight.stateT = 0.35;
  while (dbg.glooms.filter(g => !g.underwater).length < 6) {
    dbg.spawnGloom('classic');
  }
  const addsBeforeTick = scene.addCalls;
  rafQueue[rafQueue.length - 1](1500);
  assert.equal(scene.addCalls, addsBeforeTick, 'updateGlooms with winding-up Behemoth/Knight must perform ZERO scene.addCalls for telegraph rings');
  assert.equal(scene.children.filter(c => c.name === 'TelegraphRing').length, 4, 'TelegraphRing pool size must remain exactly 4');
  assert.ok(telegraphRings.some(r => r.visible === true), 'pooled TelegraphRing must become visible during Behemoth/Knight windup');

  // 5. Approaching Sunken City (P.z = 55) lazily spawns 2 underwater Abyssal Stalkers cleanly & idempotently
  dbg.glooms.length = 0;
  dbg.P.x = -14;
  dbg.P.z = 55;
  rafQueue[rafQueue.length - 1](1600);
  const stalkers = dbg.glooms.filter(g => g.underwater === true && g.tierKey === 'stalker');
  assert.equal(stalkers.length, 2, 'approaching Sunken City (P.z = 55) must lazily spawn 2 underwater Abyssal Stalkers');

  // Subsequent ticks and explicit debugHandle call must remain idempotent (still 2 stalkers)
  dbg.initUnderwaterEnemies();
  rafQueue[rafQueue.length - 1](1650);
  const stalkersAfter = dbg.glooms.filter(g => g.underwater === true && g.tierKey === 'stalker');
  assert.equal(stalkersAfter.length, 2, 'lazy Sunken City Stalker init must be idempotent');
});

test('Individualized companion stats, defense mitigation, tank aggro pull, aerial shockwave evasion, and under-the-hood UX', () => {
  const { dbg, doc, rafQueue } = loadGameHarness({ hash: '#test' });

  // 1. Wild spawn rolls individualized stats & befriending preserves them on the new follower
  dbg.wild.length = 0;
  dbg.spawnWild();
  assert.equal(dbg.wild.length, 1);
  const w = dbg.wild[0];
  assert.ok(w.stats && typeof w.stats.atk === 'number' && typeof w.stats.def === 'number', 'Wild animal must roll individualized stats');
  assert.ok(w.stats.spd >= dbg.Animals.CHASE_SPEED_MIN && w.stats.spd <= dbg.Animals.CHASE_SPEED_MAX,
    `Wild animal speed ${w.stats.spd} must remain within chase-friendly bounds`);

  const rolledStats = w.stats;
  w.mesh.position.set(dbg.P.x + 1.4, dbg.P.y, dbg.P.z);
  w.state = 'calmTrust';
  w.trustT = 2.18;
  rafQueue[rafQueue.length - 1](1200);
  const befriended = dbg.followers[dbg.followers.length - 1];
  assert.ok(befriended, 'Befriending wild animal must add follower');
  assert.equal(befriended.stats, rolledStats, 'Befriended companion must preserve exact rolled individual stats from wild');

  // Toast stays purely organic/story-driven with ZERO stat numbers or spreadsheets
  const toastText = doc.getElementById('toast').textContent || '';
  assert.equal(/\b(HP|ATK|DEF|SPD|DPS)\b/i.test(toastText), false, `Toast must keep stats purely under the hood: "${toastText}"`);

  // 2. Tank (Berry Beetle) mitigates damage & knockback much better than striker (Ember Drake)
  dbg.followers.length = 0;
  const beetleSp = dbg.LAND.find(s => s.name === 'Berry Beetle');
  const drakeSp = dbg.LAND.find(s => s.name === 'Ember Drake');
  const owlSp = dbg.LAND.find(s => s.name === 'Golden Owl');
  dbg.addFollower(dbg.P.x + 2.0, dbg.P.y, dbg.P.z, null, beetleSp);
  dbg.addFollower(dbg.P.x - 2.0, dbg.P.y, dbg.P.z, null, drakeSp);
  const beetle = dbg.followers[0];
  const drake = dbg.followers[1];

  const beetleHp0 = beetle.hp;
  const drakeHp0 = drake.hp;
  dbg.damageCompanion(beetle, 2, 10, 0);
  dbg.damageCompanion(drake, 2, 10, 0);
  const beetleLoss = beetleHp0 - beetle.hp;
  const drakeLoss = drakeHp0 - drake.hp;
  assert.ok(beetleLoss < drakeLoss - 0.4, `Berry Beetle tank loss (${beetleLoss}) must be far less than Ember Drake loss (${drakeLoss})`);
  assert.ok(beetle.kx < drake.kx * 0.7, `Berry Beetle tank knockback (${beetle.kx}) must be well below Ember Drake (${drake.kx})`);

  // 3. Tank front-line aggro pull: enemy prefers Berry Beetle over an equidistant Ember Drake
  dbg.glooms.length = 0;
  dbg.P.x = 0; dbg.P.z = -18; // keep Starkeeper out of close-range tie
  dbg.spawnGloom('classic');
  const g = dbg.glooms[0];
  g.mesh.position.set(0, dbg.heightAt(0, 0), 0);
  g.state = 'windup';
  g.stateT = 0.01;
  beetle.mesh.position.set(4.0, dbg.heightAt(4, 0), 0);
  drake.mesh.position.set(-3.6, dbg.heightAt(-3.6, 0), 0); // slightly closer than beetle, yet beetle's 1.65u aggroPull wins!
  rafQueue[rafQueue.length - 1](1400);
  assert.equal(g.targetAlly, beetle, 'Berry Beetle tank must draw enemy aggro ahead of nearby striker');

  // 4. Aerial companion soaring high naturally evades Eclipse Behemoth ground shockwave
  dbg.addFollower(0, dbg.heightAt(0, 0) + 2.0, 2.0, null, owlSp);
  const owl = dbg.followers[2];
  owl.hurtInvulnT = 0;
  beetle.hurtInvulnT = 0;
  const owlHpBefore = owl.hp;
  const beetleHpBefore = beetle.hp;

  dbg.glooms.length = 0;
  dbg.spawnGloom('behemoth');
  const beh = dbg.glooms[0];
  const by = dbg.heightAt(0, 0);
  beh.mesh.position.set(0, by, 0);
  beh.state = 'lunge';
  beh.stateT = 0.08;
  beh.attackDidHit = false;
  owl.mesh.position.set(0, by + 2.1, 2.0); // soaring 2.1u above Behemoth slam
  beetle.mesh.position.set(0, by, 2.0);    // grounded inside 4.8u slam
  rafQueue[rafQueue.length - 1](1440);
  assert.equal(owl.hp, owlHpBefore, 'High-hovering aerial Owl must evade ground Behemoth shockwave');
  assert.ok(beetle.hp < beetleHpBefore, 'Grounded tank inside Behemoth shockwave must take the hit');
});

test('Sub-Project 4 Env wiring: moonlit night -> sunlit day -> live cycle, zero steady-state scene.addCalls, Gerstner buoyancy, and Balanced quality', () => {
  const { dbg, rafQueue } = loadGameHarness({ hash: '#test', fullWorld: true });
  let now = 1000;
  const tick = (n = 1, step = 40) => {
    for (let i = 0; i < n; i++) {
      now += step;
      rafQueue[rafQueue.length - 1](now);
    }
  };

  // 1. Env is wired on window.__GAME_DEBUG__ and initialized by world.js
  assert.ok(dbg.Env && typeof dbg.Env.update === 'function', 'window.__GAME_DEBUG__.Env must be wired');
  assert.ok(dbg.Env.getSceneRig(), 'world.js must initialize Env scene rig on startup');
  assert.ok(dbg.Shaders && dbg.Shaders.uniforms && dbg.Shaders.uniforms.uClothMotion, 'real Shaders uniforms must be active');

  // Wrap Env.update without altering behavior to verify active regionId handoff from game.js -> world.js -> Env
  const origEnvUpdate = dbg.Env.update;
  const seenRegionIds = [];
  dbg.Env.update = (dt, t, ctx) => {
    if (ctx && ctx.regionId) seenRegionIds.push(ctx.regionId);
    return origEnvUpdate(dt, t, ctx);
  };

  // 2. At lit = 0 (Starlit Moonlit Night): moon overhead, nightFactor > 0.8, warm Staff-Lantern bright
  const cel0 = dbg.Env.getCelestialState();
  assert.ok(cel0.nightFactor > 0.8, `At lit=0 nightFactor must exceed 0.8, got ${cel0.nightFactor}`);
  assert.ok(cel0.moonDir.y > 0.4, `At lit=0 moonDir.y must exceed 0.4, got ${cel0.moonDir.y}`);
  tick(2, 40);
  assert.ok(dbg.Shaders.uniforms.uNightFactor.value > 0.8, 'Shaders uNightFactor must sync > 0.8 at night');
  assert.ok(dbg.player.userData.staffLight.intensity > 1.0, `Staff-Lantern must glow warmly at night, got ${dbg.player.userData.staffLight.intensity}`);

  // 3. Light all 8 totems (0/8 -> 8/8 Sunlit Day): zero daytime white square stars, gentle Staff-Lantern
  for (let i = 0; i < 8; i++) {
    dbg.lightTotem();
    tick(10, 40);
  }
  const celDay = dbg.Env.getCelestialState();
  assert.ok(celDay.nightFactor < 0.05, `At 8/8 sunlit day nightFactor must be < 0.05, got ${celDay.nightFactor}`);
  assert.equal(celDay.starAlpha, 0, 'At 8/8 sunlit day starAlpha must be strictly 0 (zero daytime stars)');
  assert.equal(dbg.Env.getSceneRig().stars.visible, false, 'Env starfield mesh must hide during daytime');
  assert.ok(dbg.Shaders.uniforms.uNightFactor.value < 0.05, 'Shaders uNightFactor must sync < 0.05 in daytime');
  assert.ok(dbg.player.userData.staffLight.intensity < 0.45, `Staff-Lantern must dim gently in daylight, got ${dbg.player.userData.staffLight.intensity}`);

  // 4. Steady-state post-8/8 frames: zero scene.addCalls, live cycle advances, cloak wind tracks Env.getWindGust()
  // Warm up ambient spawn pools first, then assert steady-state ticks add 0 objects to scene
  while (dbg.glooms.filter(g => !g.underwater).length < 6) dbg.spawnGloom('classic');
  tick(8, 40);
  const addsBefore = dbg.scene.addCalls;
  const cycleBefore = dbg.Env.getCelestialState().cycleTime;
  tick(30, 40);
  assert.equal(dbg.scene.addCalls - addsBefore, 0, 'Steady-state post-8/8 frames must produce ZERO scene.addCalls');
  assert.ok(dbg.Env.getCelestialState().cycleTime > cycleBefore, 'Post-8/8 live day/night cycle must advance');

  const expectedGust = dbg.Env.getWindGust();
  assert.ok(expectedGust >= 0.25 && expectedGust <= 1.15, `Env.getWindGust() out of bounds: ${expectedGust}`);
  assert.ok(
    Math.abs(dbg.Shaders.uniforms.uClothMotion.value.w - expectedGust) < 1e-6,
    `Starkeeper cloak wind (${dbg.Shaders.uniforms.uClothMotion.value.w}) must match Env.getWindGust() (${expectedGust})`
  );
  assert.ok(
    Math.abs(dbg.Shaders.uniforms.uWindVec.value.z - expectedGust) < 1e-6,
    `Shaders uWindVec.z (${dbg.Shaders.uniforms.uWindVec.value.z}) must match Env.getWindGust() (${expectedGust})`
  );

  // 5. Region transition passes active regionId into updateEnvironment -> Env.update
  dbg.P.x = 62;
  dbg.P.z = -78;
  dbg.P.y = dbg.heightAt(62, -78) + 0.1;
  tick(2, 40);
  assert.equal(dbg.getCurrentRegion().id, 'whisperingForest');
  assert.ok(seenRegionIds.includes('whisperingForest'), `updateEnvironment must pass active regionId to Env.update, saw [${seenRegionIds.join(', ')}]`);

  // 6. Post-8/8 live cycle night restores Staff-Lantern glow automatically
  dbg.Env.update = (dt, t, ctx) => origEnvUpdate(dt, t, { ...ctx, cycleTime: 360 });
  tick(2, 40);
  assert.ok(dbg.Env.getCelestialState().nightFactor > 0.8, 'Post-8/8 midnight must raise nightFactor > 0.8');
  assert.ok(dbg.player.userData.staffLight.intensity > 1.0, `Staff-Lantern must glow warmly again during post-8/8 live night, got ${dbg.player.userData.staffLight.intensity}`);

  // 7. Gerstner wave height & ocean swimming buoyancy
  const w1 = dbg.Shaders.waterHeightAt(12, 55, 1.5);
  const w2 = dbg.Shaders.waterHeightAt(12, 55, 2.7);
  assert.ok(Math.abs(w1) < 0.25 && Math.abs(w2) < 0.25 && Math.abs(w1 - w2) > 0.001, 'Gerstner waterHeightAt must vary smoothly over time');
  dbg.P.x = -14;
  dbg.P.z = 55;
  dbg.P.y = dbg.WATER_Y - 0.6;
  dbg.P.vy = 0;
  tick(4, 40);
  assert.equal(dbg.P.swimming, true, 'Starkeeper in Sunken Bay ocean must enter buoyant swimming state');

  // 8. Quality toggling scales both Env and World water tile resolution cleanly
  const waterTilesBefore = dbg.scene.children.filter(c => c.geometry && c.geometry.attributes && c.geometry.attributes.aBedHeight);
  assert.ok(waterTilesBefore.length > 0, 'World must contain water tile meshes');
  assert.equal(waterTilesBefore[0].geometry.attributes.position.count, 25 * 25, 'High quality water tiles use 24x24 grid (625 verts)');

  dbg.setQuality('balanced');
  assert.equal(dbg.getQuality(), 'balanced');
  assert.equal(dbg.Env.getQuality(), 'balanced');
  const waterTilesBalanced = dbg.scene.children.filter(c => c.geometry && c.geometry.attributes && c.geometry.attributes.aBedHeight);
  assert.equal(waterTilesBalanced[0].geometry.attributes.position.count, 17 * 17, 'Balanced quality water tiles shrink to 16x16 grid (289 verts)');

  dbg.setQuality('high');
  assert.equal(dbg.getQuality(), 'high');
  assert.equal(dbg.Env.getQuality(), 'high');
  const waterTilesHigh = dbg.scene.children.filter(c => c.geometry && c.geometry.attributes && c.geometry.attributes.aBedHeight);
  assert.equal(waterTilesHigh[0].geometry.attributes.position.count, 25 * 25, 'Restoring High quality restores 24x24 water grid (625 verts)');
});

test('index.html locks mobile zoom via viewport & touch-action rules while keeping modals scrollable', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const viewportMatch = html.match(/<meta\s+name="viewport"\s+content="([^"]+)"/i);
  assert.ok(viewportMatch, 'viewport meta tag must exist');
  const vp = viewportMatch[1];
  assert.ok(vp.includes('maximum-scale=1'), `viewport must include maximum-scale=1, got "${vp}"`);
  assert.ok(vp.includes('user-scalable=no'), `viewport must include user-scalable=no, got "${vp}"`);
  assert.ok(vp.includes('viewport-fit=cover'), `viewport must include viewport-fit=cover, got "${vp}"`);

  const extractBlock = (selector) => {
    const idx = html.indexOf(`${selector} {`);
    assert.ok(idx >= 0, `CSS block for "${selector}" must exist`);
    const end = html.indexOf('}', idx);
    return html.slice(idx, end);
  };

  const htmlBodyCss = extractBlock('html, body');
  assert.ok(htmlBodyCss.includes('touch-action: none'), 'html, body must set touch-action: none');

  for (const sel of ['#controlsPanel', '#overlay']) {
    const css = extractBlock(sel);
    assert.ok(css.includes('touch-action: pan-y'), `${sel} must keep touch-action: pan-y so modals stay scrollable`);
  }

  for (const sel of ['#touchControls', '#touchJoyBase', '#touchActions', '.touchBtn']) {
    const css = extractBlock(sel);
    assert.ok(css.includes('touch-action: none'), `${sel} must set touch-action: none`);
    assert.ok(css.includes('user-select: none'), `${sel} must set user-select: none`);
    assert.ok(css.includes('-webkit-touch-callout: none'), `${sel} must set -webkit-touch-callout: none`);
  }
});

/** Sends a touch on the world as a browser does, to the canvas and then the window. down: the fingers on the screen, each [id, x, y]. */
function touchWorld(h, type, down, changed = down) {
  const list = (fingers) => fingers.map(([identifier, clientX, clientY]) => ({ identifier, clientX, clientY }));
  const canvas = h.dbg.renderer.domElement;
  const e = { type, target: canvas, touches: list(down), changedTouches: list(changed), prevented: false, preventDefault() { e.prevented = true; } };
  for (const fn of canvas.listeners[type] || []) fn(e);
  h.win.dispatchEvent(e);
  return e;
}

test('Mobile touch joystick & action buttons prevent zoom, survive 360 turns & multi-touch, and apply console speed curve', () => {
  const h = loadGameHarness({ hash: '#test' });
  const { dbg, doc, win, rafQueue } = h;
  doc.body.classList.toggle('touch-ui', true);
  assert.equal(typeof dbg.evalTouchJoy, 'function', 'game.js must expose evalTouchJoy helper on debugHandle');

  // 1. Verify console-grade joystick speed curve & sprint hysteresis
  const out = { ox: 0, oy: 0, nx: 0, ny: 0, outMag: 0, rawMag: 0, sprinting: false };
  const maxR = 50;

  // Deadzone (< 0.12)
  dbg.evalTouchJoy(0, -5, maxR, false, out);
  assert.equal(out.outMag, 0, 'rawMag=0.10 must fall in deadzone');
  assert.equal(out.sprinting, false);

  // Walk zone (0.12 <= rawMag < 0.34 -> 0.38..0.68)
  dbg.evalTouchJoy(0, -11.5, maxR, false, out); // rawMag = 0.23
  assert.ok(out.outMag > 0.50 && out.outMag < 0.56, `rawMag=0.23 should output ~0.53 walk speed, got ${out.outMag}`);
  assert.equal(out.sprinting, false);

  // Full run achieved cleanly by rawMag = 0.56 (comfortable thumb hold!)
  dbg.evalTouchJoy(0, -28, maxR, false, out); // rawMag = 0.56
  assert.ok(Math.abs(out.outMag - 1.0) < 1e-6, `rawMag=0.56 must hit full 1.0 run output, got ${out.outMag}`);
  assert.equal(out.sprinting, false);

  // Sprint hysteresis ring: enter at >= 0.88, stay at >= 0.75, exit < 0.75
  dbg.evalTouchJoy(0, -44, maxR, false, out); // rawMag = 0.88
  assert.equal(out.sprinting, true, 'rawMag >= 0.88 must enter sprinting');
  assert.equal(out.outMag, 1.0);
  dbg.evalTouchJoy(0, -40, maxR, true, out); // rawMag = 0.80 while already sprinting
  assert.equal(out.sprinting, true, 'rawMag = 0.80 must hold sprint via hysteresis');
  dbg.evalTouchJoy(0, -37, maxR, true, out); // rawMag = 0.74
  assert.equal(out.sprinting, false, 'rawMag < 0.75 must cleanly exit sprint');

  // Sliding past the visual circle clamps knob offset at maxR while holding full sprint!
  dbg.evalTouchJoy(0, -90, maxR, false, out); // rawMag = 1.80
  assert.ok(Math.abs(Math.hypot(out.ox, out.oy) - maxR) < 1e-5, 'visual knob must clamp to maxR');
  assert.equal(out.outMag, 1.0);
  assert.equal(out.sprinting, true);

  // 2. Non-passive touchstart / window touchmove / touchend + iOS gesture/dblclick zoom guards
  const joyBase = doc.getElementById('touchJoyBase');
  const joyKnob = doc.getElementById('touchJoyKnob');
  const touchControlsEl = doc.getElementById('touchControls');
  const strikeBtn = doc.getElementById('touchStrike');

  const winTouchMoveListeners = win.getListeners('touchmove');
  assert.ok(winTouchMoveListeners.some(l => l.opts && l.opts.passive === false), 'window must register { passive: false } touchmove listener for joystick');

  const strikeTouchStartListeners = strikeBtn.getListeners('touchstart');
  assert.ok(strikeTouchStartListeners.length > 0 && strikeTouchStartListeners[0].opts && strikeTouchStartListeners[0].opts.passive === false, 'touch button must register { passive: false } touchstart listener');

  // iOS gesturestart/gesturechange & dblclick guards
  let gStartPrevented = false;
  let gChangePrevented = false;
  let dblPrevented = false;
  doc.dispatchEvent({ type: 'gesturestart', preventDefault() { gStartPrevented = true; } });
  doc.dispatchEvent({ type: 'gesturechange', preventDefault() { gChangePrevented = true; } });
  strikeBtn.dispatchEvent({ type: 'dblclick', preventDefault() { dblPrevented = true; }, stopPropagation() {} });
  assert.equal(gStartPrevented, true, 'gesturestart must call preventDefault');
  assert.equal(gChangePrevented, true, 'gesturechange must call preventDefault');
  assert.equal(dblPrevented, true, 'touch button dblclick must call preventDefault');

  let tcDblPrevented = false;
  touchControlsEl.dispatchEvent({ type: 'dblclick', preventDefault() { tcDblPrevented = true; }, stopPropagation() {} });
  assert.equal(tcDblPrevented, true, '#touchControls dblclick must call preventDefault');

  // The thumb lands at (80, 460), so the stick is centred there (joyMaxR = 50.4)
  assert.equal(touchWorld(h, 'touchstart', [[10, 80, 460]]).prevented, true);
  assert.equal(joyBase.classList.contains('active'), true);

  // Move joystick to comfortable run ring (clientY: 432 -> dy=-28, rawMag=0.556 -> full 1.0 run, sprinting=false)
  let now = 2000;
  win.dispatchEvent({
    type: 'touchmove',
    touches: [{ identifier: 10, clientX: 80, clientY: 432 }],
    changedTouches: [{ identifier: 10, clientX: 80, clientY: 432 }],
    preventDefault() {},
  });
  for (let i = 0; i < 6; i++) {
    now += 35;
    rafQueue[rafQueue.length - 1](now);
  }
  assert.equal(dbg.P.sprinting, false, 'Comfortable run hold (~56%) must run at full speed without sprinting');
  assert.ok(dbg.P.vz > 5.0, `Comfortable run hold must achieve full desktop run speed, got vz=${dbg.P.vz}`);

  // While holding joystick (id=10), rapid double-tap Strike (id=11 then id=12) advances combo without zooming or dropping joystick!
  dbg.glooms.length = 0;
  let tap1Prevented = false;
  let tap2Prevented = false;
  strikeBtn.dispatchEvent({
    type: 'touchstart',
    touches: [
      { identifier: 10, clientX: 80, clientY: 432 },
      { identifier: 11, clientX: 900, clientY: 500 },
    ],
    changedTouches: [{ identifier: 11, clientX: 900, clientY: 500 }],
    preventDefault() { tap1Prevented = true; },
    stopPropagation() {},
  });
  assert.equal(tap1Prevented, true);
  assert.equal(dbg.P.meleeStep, 1, 'First Strike tap must start combo step 1');
  strikeBtn.dispatchEvent({
    type: 'touchend',
    touches: [{ identifier: 10, clientX: 80, clientY: 432 }],
    changedTouches: [{ identifier: 11, clientX: 900, clientY: 500 }],
    preventDefault() {},
  });
  // Unrelated touchend must NOT drop joystick!
  win.dispatchEvent({
    type: 'touchend',
    touches: [{ identifier: 10, clientX: 80, clientY: 432 }],
    changedTouches: [{ identifier: 11, clientX: 900, clientY: 500 }],
  });
  assert.equal(joyBase.classList.contains('active'), true, 'Releasing Strike button must NOT release held joystick');

  dbg.P.meleeT = 0;
  dbg.P.comboWindowT = 0.4;
  strikeBtn.dispatchEvent({
    type: 'touchstart',
    touches: [
      { identifier: 10, clientX: 80, clientY: 432 },
      { identifier: 12, clientX: 900, clientY: 500 },
    ],
    changedTouches: [{ identifier: 12, clientX: 900, clientY: 500 }],
    preventDefault() { tap2Prevented = true; },
    stopPropagation() {},
  });
  assert.equal(tap2Prevented, true);
  assert.equal(dbg.P.meleeStep, 2, 'Rapid second Strike tap must chain into combo step 2');
  strikeBtn.dispatchEvent({
    type: 'touchend',
    touches: [{ identifier: 10, clientX: 80, clientY: 432 }],
    changedTouches: [{ identifier: 12, clientX: 900, clientY: 500 }],
    preventDefault() {},
  });

  // Slide well outside the 120px circle (80px above center) on window touchmove -> sprints forward
  let joyMovePrevented = false;
  win.dispatchEvent({
    type: 'touchmove',
    touches: [{ identifier: 10, clientX: 80, clientY: 380 }],
    changedTouches: [{ identifier: 10, clientX: 80, clientY: 380 }],
    preventDefault() { joyMovePrevented = true; },
  });
  assert.equal(joyMovePrevented, true, 'joystick window touchmove must call preventDefault');
  for (let i = 0; i < 24; i++) {
    now += 35;
    rafQueue[rafQueue.length - 1](now);
  }
  assert.equal(dbg.P.sprinting, true, 'Thumb pushed outside joystick ring must engage sprint');
  assert.ok(dbg.P.vz > 7.5, `Forward sprint must move player along +Z, got vz=${dbg.P.vz}`);

  // 360 degree turning while holding joystick outside visual ring (right -> down -> left)
  const sweepPoints = [
    { x: 160, y: 460, expectVxNeg: true },  // +X stick (right) -> -X world (facing +Z, right is -X)
    { x: 80,  y: 540, expectVzNeg: true },  // +Y stick (down)  -> -Z world
    { x: 0,   y: 460, expectVxPos: true },  // -X stick (left)  -> +X world
  ];
  for (const pt of sweepPoints) {
    win.dispatchEvent({
      type: 'touchmove',
      touches: [{ identifier: 10, clientX: pt.x, clientY: pt.y }],
      changedTouches: [{ identifier: 10, clientX: pt.x, clientY: pt.y }],
      preventDefault() {},
    });
    for (let i = 0; i < 10; i++) {
      now += 35;
      rafQueue[rafQueue.length - 1](now);
    }
    assert.equal(dbg.P.sprinting, true, '360 sweep outside ring must stay sprinting without dropping');
    if (pt.expectVxNeg) assert.ok(dbg.P.vx < -5, `Expected -X velocity on right stick, got vx=${dbg.P.vx}`);
    if (pt.expectVzNeg) assert.ok(dbg.P.vz < -5, `Expected -Z velocity on down stick, got vz=${dbg.P.vz}`);
    if (pt.expectVxPos) assert.ok(dbg.P.vx > 5, `Expected +X velocity on left stick, got vx=${dbg.P.vx}`);
  }

  // Release joystick finger id=10 -> resets cleanly
  win.dispatchEvent({
    type: 'touchend',
    touches: [],
    changedTouches: [{ identifier: 10, clientX: 0, clientY: 460 }],
  });
  assert.equal(joyBase.classList.contains('active'), false);
  assert.equal(joyKnob.style.transform, 'translate3d(0px, 0px, 0)');
});

test('Natural offscreen creature spawning keeps enemies & wild critters out of front camera cone when started', () => {
  const { dbg } = loadGameHarness({ hash: '#test' });
  const gameSrc = fs.readFileSync(new URL('../game.js', import.meta.url), 'utf8');
  assert.ok(!gameSrc.slice(gameSrc.indexOf('function offscreenLandSpot')).includes('new THREE.Vector3'),
    'offscreenLandSpot must reuse module-scope _camFwd without new THREE.Vector3');

  // Orient camera looking straight along +Z
  dbg.P.x = 0;
  dbg.P.z = 0;
  dbg.P.facing = 0;
  dbg.camera.getWorldDirection = (out) => out.set(0, -0.2, 0.98).normalize();

  // 1. spawnGloom spawns offscreen [22..46] (or farFrontR >= 54) and biases g.dir within +-55 deg toward player
  dbg.glooms.length = 0;
  for (let i = 0; i < 20; i++) {
    const g = dbg.spawnGloom('classic');
    assert.ok(g, 'spawnGloom must return spawned gloom');
    const dx = g.mesh.position.x - dbg.P.x;
    const dz = g.mesh.position.z - dbg.P.z;
    const dist = Math.hypot(dx, dz);
    assert.ok(dist >= 22, `Started spawnGloom must spawn >= 22u away, got ${dist}`);
    const dot = (dx / dist) * 0 + (dz / dist) * 1;
    if (dist < 54) {
      assert.ok(dot <= 0.30 + 1e-6, `spawnGloom within fog radius (${dist}) must stay out of front FOV cone (dot=${dot})`);
    }
    const toPlayerYaw = Math.atan2(dbg.P.x - g.mesh.position.x, dbg.P.z - g.mesh.position.z);
    const diff = dbg.Physics.wrapAngle(g.dir - toPlayerYaw);
    assert.ok(Math.abs(diff) <= (55 * Math.PI) / 180 + 1e-5, `spawnGloom initial dir must bias within +-55deg toward player, got ${(diff * 180 / Math.PI).toFixed(1)}deg`);
  }

  // 2. spawnWild when started=true spawns offscreen [20..46] (or farFrontR >= 50)
  dbg.wild.length = 0;
  for (let i = 0; i < 20; i++) {
    dbg.spawnWild();
  }
  assert.equal(dbg.wild.length, 20, 'spawnWild must spawn 20 wild critters');
  for (const w of dbg.wild) {
    const dx = w.mesh.position.x - dbg.P.x;
    const dz = w.mesh.position.z - dbg.P.z;
    const dist = Math.hypot(dx, dz);
    assert.ok(dist >= 20, `Started spawnWild must spawn >= 20u away, got ${dist}`);
    const dot = (dx / dist) * 0 + (dz / dist) * 1;
    if (dist < 50) {
      assert.ok(dot <= 0.30 + 1e-6, `spawnWild within fog radius (${dist}) must stay out of front FOV cone (dot=${dot})`);
    }
  }

  // 3. respawnPlayer uses updated concentric ring spacing (rad = 2.65 + ring * 1.95)
  dbg.followers.length = 0;
  for (let i = 0; i < 7; i++) dbg.addFollower(1, dbg.P.y, 1, null, dbg.LAND[0]);
  dbg.respawnPlayer();
  const ring0Dist = Math.hypot(dbg.followers[0].mesh.position.x - dbg.P.x, dbg.followers[0].mesh.position.z - dbg.P.z);
  const ring1Dist = Math.hypot(dbg.followers[6].mesh.position.x - dbg.P.x, dbg.followers[6].mesh.position.z - dbg.P.z);
  assert.ok(Math.abs(ring0Dist - 2.65) < 0.05, `respawnPlayer ring 0 radius must be 2.65, got ${ring0Dist}`);
  assert.ok(Math.abs(ring1Dist - 4.60) < 0.05, `respawnPlayer ring 1 radius must be 4.60 (2.65+1.95), got ${ring1Dist}`);

  // 4. Pre-start (!started) spawnWild keeps landSpot(P.x, P.z, 10, 40, 0.6) so opening vista is populated
  const pre = loadGameHarness({ hash: '' });
  pre.dbg.wild.length = 0;
  pre.dbg.spawnWild();
  assert.equal(pre.dbg.wild.length, 1);
  const preDist = Math.hypot(pre.dbg.wild[0].mesh.position.x - pre.dbg.P.x, pre.dbg.wild[0].mesh.position.z - pre.dbg.P.z);
  assert.ok(preDist >= 10 && preDist <= 40, `Pre-start spawnWild must use [10..40] opening ring, got ${preDist}`);
});


test('ChromeOS devices boot with antialias off, start in Fast tier, and set body.low-fx', () => {
  const { dbg, doc } = loadGameHarness({
    fullWorld: true,
    userAgent: 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  });
  assert.ok(dbg, 'debug handle must exist on full-world CrOS boot');
  assert.equal(dbg.renderer.opts.antialias, false, 'CrOS boot must disable MSAA');
  assert.equal(dbg.getQuality(), 'fast', 'CrOS boot must start in the Fast tier');
  assert.equal(dbg.getViewRadius(), 1, 'CrOS boot must stream a 3x3 chunk grid');
  assert.ok(doc.body.classList.contains('low-fx'), 'Fast tier must set body.low-fx for CSS blur drop');

  // Manual cycle from Fast wraps to High and clears low-fx
  const applied = dbg.setQuality('high');
  assert.equal(applied, 'high');
  assert.ok(!doc.body.classList.contains('low-fx'), 'High tier must clear body.low-fx');
});

test('Software GPUs (SwiftShader) boot with antialias off into Fast tier', () => {
  const { dbg } = loadGameHarness({
    fullWorld: true,
    gpuRenderer: 'Google SwiftShader (llvmpipe)',
  });
  assert.equal(dbg.renderer.opts.antialias, false, 'software GPU boot must disable MSAA');
  assert.equal(dbg.getQuality(), 'fast', 'software GPU boot must start in Fast tier');
});

test('Normal GPUs keep MSAA and boot in High tier', () => {
  const { dbg } = loadGameHarness({ fullWorld: true });
  assert.equal(dbg.renderer.opts.antialias, true, 'default boot must keep antialias on');
  assert.equal(dbg.getQuality(), 'high');
});

test('FPS watchdog steps quality High -> Balanced -> Fast after 3s under 16 FPS', () => {
  const { dbg } = loadGameHarness({ hash: '#test' });
  const wd = dbg.perfWatchdog;
  assert.ok(wd && typeof wd.tick === 'function', 'perfWatchdog must be exposed on debug handle');
  wd.enabled = true;
  wd.reset();
  dbg.setQuality('high');

  // Three consecutive 1s windows at ~1 FPS trip the step-down
  assert.equal(wd.tick(1.0), null, 'first low window only arms the streak');
  assert.equal(wd.tick(1.0), null, 'second low window still under the 3s threshold');
  assert.equal(wd.tick(1.0), 'balanced', 'third low second must step down to Balanced');

  // 10s cooldown blocks immediate further step-downs
  for (let i = 0; i < 9; i++) {
    assert.equal(wd.tick(1.0), null, 'cooldown must suppress step-downs');
  }
  assert.equal(wd.tick(1.0), 'fast', 'after cooldown, sustained low FPS must reach Fast');

  // Already at Fast: no further step-down
  assert.equal(wd.tick(1.0), null, 'Fast is the floor; watchdog must not step past it');

  // Healthy framerate resets the streak and never steps down
  wd.reset();
  dbg.setQuality('high');
  for (let i = 0; i < 5; i++) {
    assert.equal(wd.tick(1 / 60), null, '60 FPS windows must never trip the watchdog');
  }
  assert.equal(dbg.getQuality(), 'high');

  // Watchdog can be disabled entirely
  wd.enabled = false;
  assert.equal(wd.tick(1.0), null, 'disabled watchdog must be inert');
  wd.enabled = true;
  assert.equal(dbg.stepQualityDown(), 'balanced', 'stepQualityDown must force one tier down');
});

test('real game loop feeds the FPS watchdog true frame times, so slow devices step down', () => {
  const run = (fps, seconds, startMs = 1000) => {
    const { dbg, rafQueue, getQualityState } = loadGameHarness({ hash: '#test' });
    dbg.setQuality('high');
    let t = startMs;
    for (let i = 0; i < fps * seconds; i++) {
      t += 1000 / fps;
      rafQueue[rafQueue.length - 1](t);
    }
    return { dbg, rafQueue, getQualityState, t };
  };

  assert.equal(run(10, 5).getQualityState(), 'balanced', '10 FPS for 5s must drop High one tier');
  assert.equal(run(30, 10).getQualityState(), 'high', '30 FPS must never drop quality');
  assert.equal(run(20, 10).getQualityState(), 'high', '20 FPS is above the threshold');

  // The title screen does not count: loading stutter must not cost quality
  const title = loadGameHarness();
  title.dbg.setQuality('high');
  for (let i = 1; i <= 50; i++) title.rafQueue[title.rafQueue.length - 1](1000 + i * 100);
  assert.equal(title.getQualityState(), 'high', 'title screen must not trigger the watchdog');

  // A long gap (hidden tab, laptop sleep) is one slow window, not three in a row
  const gap = run(60, 2);
  for (let g = 0, t = gap.t; g < 3; g++) {
    t += 20000;
    gap.rafQueue[gap.rafQueue.length - 1](t);
    for (let i = 0; i < 120; i++) gap.rafQueue[gap.rafQueue.length - 1](t += 1000 / 60);
  }
  assert.equal(gap.getQualityState(), 'high', 'a resumed tab must not lose quality');
});

test('lighting a totem keeps the point-light count constant, so no shader recompiles', () => {
  const { dbg, rafQueue, scene } = loadGameHarness({ hash: '#test' });
  const pointLights = () => {
    let n = 0;
    scene.traverse((o) => { if (o.isPointLight) n++; });
    return n;
  };
  const before = pointLights();
  assert.ok(dbg.getTotem(), 'a totem must exist after Begin');
  assert.ok(before > 0, 'the totem carries a point light');

  dbg.lightTotem();
  assert.equal(dbg.getTotem(), null);
  assert.equal(pointLights(), before, 'removing the lit totem must not change the light count');

  for (let i = 1; i <= 30; i++) rafQueue[rafQueue.length - 1](1000 + i * 16);
  assert.ok(dbg.getTotem(), 'the next totem spawns after the cooldown');
  assert.equal(pointLights(), before, 'the next totem must not change the light count either');

  for (let k = 0; k < 7; k++) {
    dbg.lightTotem();
    for (let i = 1; i <= 30; i++) rafQueue[rafQueue.length - 1](2000 + k * 1000 + i * 16);
  }
  assert.equal(pointLights(), before, 'after all 8 totems the light count is unchanged');
});

test('ChromeOS boots pick the low-end profile once: no totem or pearl lights, lite ground, no environment map', () => {
  const cros = 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
  const lightsUnder = (o) => { let n = 0; o.traverse((c) => { if (c.isPointLight) n++; }); return n; };
  const terrainKeys = (scene) => { const k = new Set(); scene.traverse((o) => { const m = o.material; if (m && typeof m.customProgramCacheKey === 'function' && /terrain/.test(String(m.customProgramCacheKey()))) k.add(m.customProgramCacheKey()); }); return [...k]; };

  const low = loadGameHarness({ fullWorld: true, userAgent: cros, hash: '#test' });
  assert.equal(low.dbg.getQuality(), 'fast');
  assert.equal(lightsUnder(low.dbg.getTotem().mesh), 0, 'low-end totems carry no point light');
  assert.ok(!low.dbg.worldLandmarks || !low.dbg.worldLandmarks.relicObj || low.dbg.worldLandmarks.relicObj.pearlLight === null, 'no pearl light');
  for (const k of terrainKeys(low.scene)) assert.equal(k, 'terrain_pbr_v2_lite');
  assert.ok(!low.scene.environment, 'no environment map on a low-end boot');
  const fill = low.scene.children.find((o) => o.isAmbientLight);
  const hemi = low.scene.children.find((o) => o.isHemisphereLight);
  assert.ok(fill && hemi, 'an ambient fill stands in for the missing environment light');
  low.dbg.setSkyProgress(4);
  assert.ok(Math.abs(fill.intensity - hemi.intensity * 2) < 1e-9, 'the fill follows the sky light');

  const sunL = low.scene.children.find((o) => o.isDirectionalLight);
  assert.equal(sunL.castShadow, true, 'the shadow flag is compiled in from boot, so going up to High never recompiles');
  assert.equal(low.dbg.renderer.shadowMap.autoUpdate, false, 'Fast still skips the shadow pass');
  assert.ok(sunL.shadow.bias > 1, 'and every lookup returns lit before sampling');
  const lowLights = lightsUnder(low.scene);
  low.dbg.setQuality('high');
  low.dbg.setQuality('fast');
  low.dbg.lightTotem();
  assert.equal(lightsUnder(low.scene), lowLights, 'switching tiers or lighting a totem never changes the light count');
  assert.equal(sunL.castShadow, true, 'the shadow flag never toggles');

  const normal = loadGameHarness({ fullWorld: true, hash: '#test' });
  assert.equal(normal.dbg.getQuality(), 'high');
  assert.equal(lightsUnder(normal.dbg.getTotem().mesh), 1, 'other devices keep the totem light');
  for (const k of terrainKeys(normal.scene)) assert.equal(k, 'terrain_pbr_v2', 'other devices keep the full ground shader');
  assert.ok(!normal.scene.children.some((o) => o.isAmbientLight), 'other devices get no ambient fill');
});

test('first-person view (V) keeps the point-light count constant, so no shader recompiles', () => {
  const { dbg, scene, win } = loadGameHarness({ hash: '#test' });
  const visibleLights = () => {
    let n = 0;
    const walk = (o) => { if (o.visible === false) return; if (o.isPointLight) n++; (o.children || []).forEach(walk); };
    walk(scene);
    return n;
  };
  const pressV = () => win.dispatchEvent({ type: 'keydown', code: 'KeyV', key: 'v', repeat: false, preventDefault() {} });
  const before = visibleLights();
  assert.ok(dbg.player.userData.staffLight, 'the lantern light exists');

  pressV();
  assert.equal(dbg.player.visible, false, 'first person hides the player');
  assert.equal(visibleLights(), before, 'hiding the player must not change the visible light count');
  pressV();
  assert.equal(dbg.player.visible, true);
  assert.equal(visibleLights(), before);
});

// ---------- Pause feature (game.js setPaused; P / Esc / Pause & Resume buttons) ----------
const pressKey = (win, code, key) => win.dispatchEvent({ type: 'keydown', code, key, repeat: false, preventDefault() {} });

test('P toggles pause and shows the Paused overlay; P again resumes', () => {
  const { dbg, win, doc } = loadGameHarness({ hash: '#test' });
  const overlay = doc.getElementById('pauseOverlay');
  assert.equal(dbg.isPaused(), false, 'starts unpaused');
  pressKey(win, 'KeyP', 'p');
  assert.equal(dbg.isPaused(), true, 'P pauses a started game');
  assert.equal(overlay.classList.contains('show'), true, 'the Paused overlay shows');
  pressKey(win, 'KeyP', 'p');
  assert.equal(dbg.isPaused(), false, 'P again resumes');
  assert.equal(overlay.classList.contains('show'), false, 'the overlay hides on resume');
});

test('a paused frame does not move the player; the first frame after resume does', () => {
  const { dbg, win, rafQueue } = loadGameHarness({ hash: '#test' });
  let t = 1000;
  const frame = () => rafQueue[rafQueue.length - 1](t += 1000 / 60);
  pressKey(win, 'KeyP', 'p');
  dbg.P.y = 30; // airborne, so gravity moves it while unpaused
  for (let i = 0; i < 30; i++) frame();
  assert.equal(dbg.P.y, 30, 'a paused world does not advance');
  pressKey(win, 'KeyP', 'p');
  frame();
  assert.ok(dbg.P.y < 30, 'play resumes and gravity acts again');
});

test('Escape with the controls panel open only closes the panel and does not pause', () => {
  const { dbg, win, doc } = loadGameHarness({ hash: '#test' });
  pressKey(win, 'KeyH', 'h');
  assert.equal(doc.getElementById('controlsPanel').classList.contains('open'), true, 'H opens the panel');
  pressKey(win, 'Escape', 'Escape');
  assert.equal(doc.getElementById('controlsPanel').classList.contains('open'), false, 'Escape closes the panel');
  assert.equal(dbg.isPaused(), false, 'that Escape must not pause');
  pressKey(win, 'Escape', 'Escape');
  assert.equal(dbg.isPaused(), true, 'Escape with the panel closed pauses');
});

test('pausing before the game has started does nothing', () => {
  const { dbg, win } = loadGameHarness({ hash: '' });
  pressKey(win, 'KeyP', 'p');
  assert.equal(dbg.isPaused(), false, 'setPaused is a no-op before Begin');
});

test('mouse wheel zoom is ignored while paused and works again after resume', () => {
  const { dbg, win } = loadGameHarness({ hash: '#test' });
  pressKey(win, 'KeyP', 'p');
  const paused0 = dbg.Physics.camDist;
  win.dispatchEvent({ type: 'wheel', deltaY: 100, preventDefault() {} });
  assert.equal(dbg.Physics.camDist, paused0, 'wheel must not zoom while paused');
  pressKey(win, 'KeyP', 'p');
  win.dispatchEvent({ type: 'wheel', deltaY: 100, preventDefault() {} });
  assert.notEqual(dbg.Physics.camDist, paused0, 'wheel zooms again after resume');
});

// ---------- Mouse capture (story-006) ----------
function lockHarness() {
  const h = loadGameHarness({ hash: '#test' });
  const canvas = h.dbg.renderer.domElement;
  const log = { requests: 0, exits: 0, rejectRequest: false };
  h.doc.pointerLockElement = null;
  canvas.requestPointerLock = () => { log.requests++; h.doc.pointerLockElement = canvas; return log.rejectRequest ? Promise.reject(new Error('no')) : undefined; };
  h.doc.exitPointerLock = () => { log.exits++; h.doc.pointerLockElement = null; };
  const changed = () => h.doc.dispatchEvent({ type: 'pointerlockchange' });
  const mouse = (type, button = 0, pointerType = 'mouse') => {
    for (const t of type === 'mousedown' ? ['pointerdown', 'mousedown'] : [type]) {
      for (const fn of (canvas.listeners[t] || [])) fn({ button, pointerType, clientX: 10, clientY: 10, preventDefault() {} });
    }
  };
  return { ...h, canvas, log, changed, mouse };
}

test('Esc that frees the cursor does not pause, in either event order; Esc with a free cursor still pauses', () => {
  const a = lockHarness();
  a.mouse('mousedown'); // captures
  assert.equal(a.log.requests, 1);
  a.doc.pointerLockElement = null; a.changed(); // lock released first
  pressKey(a.win, 'Escape', 'Escape');
  assert.equal(a.dbg.isPaused(), false, 'change-then-keydown: keeps running');
  pressKey(a.win, 'Escape', 'Escape');
  assert.equal(a.dbg.isPaused(), true, 'the next Esc pauses as today');
  const b = lockHarness();
  b.mouse('mousedown');
  pressKey(b.win, 'Escape', 'Escape'); // keydown while still locked
  assert.equal(b.dbg.isPaused(), false, 'keydown-then-change: keeps running');
});

test('the capturing click does not strike; the next locked click does; pause frees the cursor; a rejected lock is swallowed', () => {
  const h = lockHarness();
  h.log.rejectRequest = true;
  let strikes = 0;
  h.dbg.Physics.startMelee = () => { strikes++; return 0; };
  const click = () => { h.mouse('mousedown'); h.win.dispatchEvent({ type: 'mouseup', button: 0 }); };
  click();
  assert.equal(h.log.requests, 1, 'a click on the free world requests the lock');
  assert.equal(strikes, 0, 'the capturing click does not strike');
  h.doc.pointerLockElement = h.canvas; // lock granted
  click();
  assert.equal(strikes, 1, 'the next click strikes');
  pressKey(h.win, 'KeyP', 'p');
  assert.equal(h.log.exits, 1, 'pause releases the cursor');
  assert.equal(h.dbg.isPaused(), true);
});

test('Begin and Resume clicks request the lock; touch-type clicks never do; mouse-type does even with touch-ui', () => {
  const h = lockHarness();
  h.doc.getElementById('playBtn').click({ pointerType: 'mouse' });
  assert.equal(h.log.requests, 1, 'Begin captures');
  pressKey(h.win, 'KeyP', 'p');
  h.doc.getElementById('resumeBtn').click({ pointerType: 'mouse' });
  assert.equal(h.log.requests, 2, 'Resume captures');
  assert.equal(h.dbg.isPaused(), false);
  const t = lockHarness();
  t.doc.getElementById('playBtn').click({ pointerType: 'touch' });
  t.mouse('mousedown', 0, 'touch');
  assert.equal(t.log.requests, 0, 'taps never lock');
  t.doc.body.classList.toggle('touch-ui', true);
  t.mouse('mousedown', 0, 'mouse');
  assert.equal(t.log.requests, 1, 'a mouse click captures even with touch-ui on');
});

test('a free click strikes when the lock is refused; the click that captures does not', () => {
  const h = lockHarness();
  let strikes = 0;
  h.dbg.Physics.startMelee = () => { strikes++; return 0; };
  const click = () => { h.mouse('mousedown'); h.win.dispatchEvent({ type: 'mouseup', button: 0 }); };
  h.canvas.requestPointerLock = () => { h.log.requests++; return Promise.reject(new Error('no')); };
  click();
  assert.equal(strikes, 1, 'refused lock: the click strikes');
  delete h.canvas.requestPointerLock;
  click();
  assert.equal(strikes, 2, 'no requestPointerLock: the click strikes');
  h.canvas.requestPointerLock = () => { h.doc.pointerLockElement = h.canvas; };
  click();
  assert.equal(strikes, 2, 'the click that captured does not strike');
});

test('booting compiles every distinct object behind the title, one new shader per frame, then offers Begin', () => {
  // Arrange: the title loop (no #test hash), the overlay as index.html ships it
  const { dbg, doc, scene, sandbox, rafQueue } = loadGameHarness();
  const overlay = doc.getElementById('overlay');
  overlay.classList.add('booting');
  const renderer = dbg.renderer;
  const compiled = [];
  renderer.compile = (view) => view.traverse((o) => { compiled.push(o); renderer.info.programs.push({}); });
  let renders = 0;
  renderer.render = () => { renders++; };
  let constellations = 0;
  sandbox.addConstellation = () => { constellations++; };
  let t = 1000;
  const frame = () => { t += 16; rafQueue[rafQueue.length - 1](t); };
  const rigs = () => {
    const out = [];
    scene.traverse((o) => { const u = o.userData; const r = u && (u.enemyRig || u.animalRig || u.glbRig); if (r) out.push(r); });
    return out;
  };

  // Act 1: the first title frame makes the warm creatures; their models settle
  frame();
  assert.ok(rigs().length > 0, 'one hidden creature of every kind is built while booting');
  assert.equal(dbg.getTotem(), null, 'nothing is compiled before the models settle');
  for (const r of rigs()) r.ready = true;
  frame();

  // Assert: the first sky is set before anything compiles, so its lights are the lights of play
  assert.ok(dbg.getTotem(), 'the first totem (and its light) exists before the warm compiles');
  assert.equal(constellations, 1);
  assert.equal(compiled.length, 0);

  // Act 2: compile frames until Begin is offered
  let frames = 0;
  while (overlay.classList.contains('booting') && frames < 5000) {
    const before = compiled.length;
    frame();
    frames++;
    if (overlay.classList.contains('booting')) assert.equal(compiled.length - before, 1, 'at most one new shader links per title frame');
  }

  // Assert: everything was compiled once, the shadow pass drawn once, the examples removed
  assert.ok(!overlay.classList.contains('booting'), 'Begin is offered when the warm is done');
  assert.ok(compiled.length > 10, 'the warm compiles the whole scene, object by object');
  assert.equal(new Set(compiled).size, compiled.length, 'each distinct object compiles once');
  assert.equal(renders, 1, 'one hidden full draw links the shadow-depth shaders');
  assert.equal(rigs().filter((r) => r.enemyRig || r.tier).length, 0, 'warm enemies leave the scene');
  assert.equal(dbg.glooms.length + dbg.wild.length + dbg.followers.length, 0, 'warm creatures never join the game');

  // Act 3: Begin keeps the totem and does not add a second first constellation
  const totem = dbg.getTotem();
  doc.getElementById('playBtn').click();
  assert.equal(dbg.getTotem(), totem);
  assert.equal(constellations, 1);
});

test('Game flow status (Rule 1): Booting while the cover is up, Title when the warm ends, Playing after Begin; dead follows P.dead', () => {
  // Arrange: the title loop (no #test hash), the overlay as index.html ships it
  const { dbg, doc, scene, rafQueue } = loadGameHarness();
  const overlay = doc.getElementById('overlay');
  overlay.classList.add('booting');
  const flow = dbg.flow;
  let t = 1000;
  const frame = () => { t += 16; rafQueue[rafQueue.length - 1](t); };
  const settleRigs = () => scene.traverse((o) => {
    const u = o.userData;
    const r = u && (u.enemyRig || u.animalRig || u.glbRig);
    if (r) r.ready = true;
  });

  // Assert: booting, with the loading cover up
  assert.equal(flow.phase, 'Booting');
  assert.equal(flow.loading, true);

  // Act 1: run the boot warm to its end
  frame();
  settleRigs();
  for (let i = 0; i < 5000 && overlay.classList.contains('booting'); i++) frame();

  // Assert: Title, the cover's booting class is gone, not yet playing
  assert.ok(!overlay.classList.contains('booting'), 'the warm ends');
  assert.equal(flow.phase, 'Title');
  assert.equal(flow.loading, false);
  assert.equal(dbg.isPaused(), false);

  // Act 2: Begin
  doc.getElementById('playBtn').click();

  // Assert: Playing, and the status object is the one game.js reads
  assert.equal(flow.phase, 'Playing');
  dbg.setPaused(true);
  assert.equal(flow.paused, true);
  dbg.setPaused(false);
  assert.equal(flow.paused, false);

  // Assert: dead reads the physics flag through the status object
  assert.equal(flow.dead, false);
  dbg.P.dead = true;
  assert.equal(flow.dead, true);
  dbg.P.dead = false;
  assert.equal(flow.dead, false);
});

test('booting ends when a model never loads: after the load limit the warm runs and Begin is offered', () => {
  // Arrange: in this harness no GLB loader exists, so creature and player rigs never settle
  const { dbg, doc, sandbox, rafQueue } = loadGameHarness();
  const overlay = doc.getElementById('overlay');
  overlay.classList.add('booting');
  const errors = [];
  sandbox.console = { ...console, error: (...a) => errors.push(a.map(String).join(' ')) };
  let t = 1000;
  const frame = () => { t += 100; rafQueue[rafQueue.length - 1](t); };

  // Act 1: 9.5 s of visible title time, inside boot_load_timeout_s (10 s)
  for (let i = 0; i < 95; i++) frame();

  // Assert: still waiting for the models
  assert.ok(overlay.classList.contains('booting'), 'Booting waits for models inside the load limit');
  assert.equal(dbg.getTotem(), null);

  // Act 2: past the limit
  for (let i = 0; i < 600 && overlay.classList.contains('booting'); i++) frame();

  // Assert: Booting always ends, warmed with what is built, and says which wait ran out
  assert.ok(!overlay.classList.contains('booting'), 'Begin is offered after the load limit');
  assert.ok(dbg.getTotem(), 'the warm still ran');
  assert.equal(errors.filter((e) => /models still loading/.test(e)).length, 1, 'one error names the missing wait');
});

test('quality changes from the button and the step-down wait for a crossing to end', () => {
  // Arrange
  const { dbg, doc } = loadGameHarness({ hash: '#test' });
  const T = dbg.Transitions;
  const btn = doc.getElementById('qualityBtn');
  const toastEl = doc.getElementById('toast');
  const ctx = { dead: false, isBuilt: () => true };
  const start = (target) => assert.equal(T.trigger({ target, gatePos: { x: 0, z: 0 } }, ctx), true);
  const finish = () => {
    for (let i = 0; i < 10 && T.crossingState() !== 'Idle'; i++) { T.loadDone(); T.step(400); }
    assert.equal(T.crossingState(), 'Idle');
  };

  // Button: waits, then applies at Idle
  start('a');
  btn.click();
  assert.equal(dbg.getQuality(), 'high');
  assert.equal(btn.textContent, 'Quality: High');
  finish();
  assert.equal(dbg.getQuality(), 'balanced');
  assert.equal(btn.textContent, 'Quality: Balanced');

  // Step-down: waits, then applies at Idle
  start('hub');
  const toastBefore = toastEl.textContent;
  assert.equal(dbg.stepQualityDown(), null);
  assert.equal(dbg.getQuality(), 'balanced');
  assert.equal(btn.textContent, 'Quality: Balanced');
  assert.equal(toastEl.textContent, toastBefore);
  finish();
  assert.equal(dbg.getQuality(), 'fast');
  assert.equal(btn.textContent, 'Quality: Fast');
  assert.match(toastEl.textContent, /Dropping to Quality: Fast/);

  // Both act at once when Idle
  btn.click();
  assert.equal(dbg.getQuality(), 'high');
  assert.equal(btn.textContent, 'Quality: High');
  assert.equal(dbg.stepQualityDown(), 'balanced');
  assert.equal(btn.textContent, 'Quality: Balanced');
});

// ---------- Story 161: Measure ----------
// A made-up walk on the mock's flat ground, well away from the landmarks' colliders (the corner's own is story 162).
const testWalk = () => ({ points: [[40, 40], [60, 40], [60, 60], [40, 60]], dist: 8, pitch: 0.2 });

/** The game at a test address with a page that can make and keep elements; Begin already pressed. */
function loadTimed({ hash = '#timing', walk = null, begin = true, fullWorld = false, userAgent = '', patchesFile, beforeRun } = {}) {
  const page = { made: 0, writes: 0, blurs: 0 };
  const h = loadGameHarness({
    hash,
    fullWorld,
    userAgent,
    patchesFile,
    beforeRun: (sandbox, doc) => {
      const makeCanvas = doc.createElement; // the full world draws its textures on these
      doc.createElement = (tag) => {
        if (tag === 'canvas' && makeCanvas) return makeCanvas(tag);
        const el = doc.getElementById(`made${page.made++}`);
        let text = '';
        Object.defineProperty(el, 'textContent', { get: () => text, set: (v) => { page.writes++; text = String(v); } });
        el.blur = () => { page.blurs++; };
        el.setAttribute = (k, v) => { el[k] = v; };
        return el;
      };
      doc.getElementById('topControls').appendChild = (child) => { doc.elements.set(child.id, child); };
      if (beforeRun) beforeRun(sandbox, doc);
    },
  });
  if (walk) h.dbg.timingWalks[hash] = walk;
  h.dbg.renderer.info = { render: { calls: 10, triangles: 100 } };
  h.page = page;
  h.now = 1000;
  h.frame = (ms = 50) => { h.now += ms; h.rafQueue[h.rafQueue.length - 1](h.now); };
  h.frames = (n, ms) => { for (let i = 0; i < n; i++) h.frame(ms); };
  h.btn = () => h.doc.elements.get('timingBtn');
  h.result = () => h.doc.elements.get('timingPanel').textContent;
  /** Runs frames until the panel shows; returns how many it took. */
  h.finish = (ms = 50) => {
    let n = 0;
    while (!h.result() && n < 5000) { h.frame(ms); n++; }
    assert.ok(h.result(), 'the measurement must end');
    return n;
  };
  h.spot = () => [h.dbg.P.x, h.dbg.P.z];
  if (begin) {
    h.doc.getElementById('playBtn').click();
    h.frames(3);
  }
  return h;
}

/** Walks the made-up loop to the end, lets him settle, and returns where he stands. */
function walkToTheEnd(h, ms = 50) {
  h.btn().click();
  h.finish(ms);
  h.frames(40);
  return h.spot();
}
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const touchAt = (x, y) => ({ type: 'touchstart', touches: [{ identifier: 7, clientX: x, clientY: y }], changedTouches: [{ identifier: 7, clientX: x, clientY: y }], preventDefault() {}, stopPropagation() {} });
const releaseKey = (win, code) => win.dispatchEvent({ type: 'keyup', code, preventDefault() {} });

test('Story 161: 855 of 900 frames on time gives 95, and 34 ms is the last time that counts as on time', () => {
  const { dbg } = loadGameHarness();
  const read = (times) => {
    const tally = dbg.makeFrameTally();
    for (const ms of times) dbg.addFrameToTally(tally, ms, 0, 0);
    return dbg.readFrameTally(tally);
  };
  assert.equal(read([...Array(855).fill(20), ...Array(45).fill(60)]).share, 95);
  assert.equal(read([33.3]).share, 100);
  assert.equal(read([34]).share, 100);
  assert.equal(read([34.1]).share, 0);
  assert.equal(read([50]).share, 0);
  const short = read([10, 20, 60]);
  assert.equal(short.average, 30);
  assert.equal(short.slowest, 60);
});

test('Story 161: a share of 94.96 reads 94.9, and no frames at all give no share', () => {
  const { dbg } = loadGameHarness();
  const tally = dbg.makeFrameTally();
  assert.equal(dbg.readFrameTally(tally).share, null);
  assert.equal(dbg.readFrameTally(tally).average, null);
  for (let i = 0; i < 10000; i++) dbg.addFrameToTally(tally, i < 9496 ? 20 : 60, 0, 0);
  assert.equal(dbg.readFrameTally(tally).share, 94.9);
});

test('Story 161: Measure at #timing shows 30 s of play with the worst picture counts, and keeps it until pressed again', () => {
  const h = loadTimed();
  h.btn().click();
  assert.equal(h.btn().textContent, 'Measuring…');
  h.dbg.renderer.info.render = { calls: 300, triangles: 45000 };
  h.frame(100); // one late frame; the game moves 0.05 s in it
  h.dbg.renderer.info.render = { calls: 10, triangles: 100 };
  const n = 1 + h.finish(30);
  assert.equal(n, 1000, '0.05 s and then 999 frames of 0.03 s');
  assert.equal(h.result(), [
    '#timing · High',
    'On time: 99.9% of frames',
    'Frame: average 30.1 ms, slowest 100.0 ms',
    'Most in one picture: 300 draw calls, 45,000 triangles',
  ].join('\n'));
  assert.equal(h.btn().textContent, 'Measure');
  const shown = h.result();
  h.frames(20);
  assert.equal(h.result(), shown, 'the panel stays');
  h.btn().click();
  assert.equal(h.result(), '', 'the next press takes it away');
});

test('Story 161: 30 s are 30 s of play, so frames of 100 ms take as many as frames of 50 ms', () => {
  for (const ms of [50, 100]) {
    const h = loadTimed();
    h.btn().click();
    assert.equal(h.finish(ms), 600, `${ms} ms frames`);
  }
});

test('Story 161: the first line names both qualities when the game lowered it on the way', () => {
  const h = loadTimed();
  h.btn().click();
  h.frames(10);
  h.dbg.setQuality('balanced');
  h.finish();
  assert.equal(h.result().split('\n')[0], '#timing · High → Balanced');
});

test('Story 161: the first line names the address the game was opened at, even when it is edited later', () => {
  const h = loadTimed();
  h.sandbox.location.hash = '#ruins'; // no hashchange is sent here, so the page has not reloaded yet
  h.btn().click();
  h.finish();
  assert.equal(h.result().split('\n')[0], '#timing · High');
});

test('Story 161: a press during a measurement, while paused, before Begin or with no hearts does nothing', () => {
  const early = loadTimed({ begin: false });
  early.btn().click();
  assert.equal(early.btn().textContent, 'Measure', 'before Begin');
  assert.equal(early.page.blurs, 1, 'the button keeps no focus');

  const paused = loadTimed();
  paused.dbg.setPaused(true);
  paused.btn().click();
  assert.equal(paused.btn().textContent, 'Measure', 'while paused');

  const dead = loadTimed();
  dead.dbg.damagePlayer(99, 'test');
  dead.btn().click();
  assert.equal(dead.btn().textContent, 'Measure', 'with no hearts');

  const twice = loadTimed();
  twice.btn().click();
  twice.frames(300);
  twice.btn().click();
  assert.equal(twice.btn().textContent, 'Measuring…');
  assert.equal(twice.finish(), 300, 'the second press did not start again');
  assert.equal(twice.page.blurs, 2);
});

test('Story 161: time paused or in a hidden tab is left out, with the long gap before the next picture', () => {
  const h = loadTimed();
  h.btn().click();
  h.frames(100);
  h.dbg.setPaused(true);
  h.frames(50, 500);
  h.dbg.setPaused(false);
  h.frame(60000);
  h.frames(99);
  h.doc.hidden = true;
  h.doc.dispatchEvent({ type: 'visibilitychange' });
  h.doc.hidden = false;
  h.dbg.setPaused(false);
  h.frame(90000); // the first picture after a hidden tab, which drew nothing meanwhile
  assert.equal(h.finish(), 399);
  assert.match(h.result(), /average 50\.0 ms, slowest 50\.0 ms/);
});

test('Story 161: the walk passes the same points in order and ends at the same spot at 60, 20 and 10 pictures a second', () => {
  const ends = [];
  for (const ms of [1000 / 60, 50, 100]) {
    const walk = testWalk();
    const h = loadTimed({ walk });
    h.btn().click();
    assert.ok(apart(h.spot(), walk.points[0]) < 1e-9, 'he goes to the start');
    const visits = [];
    while (!h.result()) {
      h.frame(ms);
      const at = walk.points.findIndex((p) => apart(h.spot(), p) < 3);
      if (at >= 0 && at !== visits[visits.length - 1]) visits.push(at);
    }
    assert.equal(visits.join(), '0,1,2,3,0,1,2,3,0', `order at ${ms} ms`);
    h.frames(40);
    ends.push(h.spot());
  }
  assert.ok(apart(ends[0], ends[1]) <= 0.5 && apart(ends[0], ends[2]) <= 0.5 && apart(ends[1], ends[2]) <= 0.5, JSON.stringify(ends));
});

test('Story 161: the 30 s begin only when the ground around the start is built', () => {
  const walk = testWalk();
  const h = loadTimed({ walk });
  let pieces = 10;
  h.sandbox.updateChunks = () => pieces-- > 0;
  h.btn().click();
  h.frames(10);
  assert.ok(apart(h.spot(), walk.points[0]) < 0.01, 'he stands at the start while the ground is built');
  assert.equal(h.finish(), 601, 'one picture that finds nothing missing, then 600');
});

test('Story 161: a walk started in the middle of a roll or a jump ends at the same spot', () => {
  const clean = walkToTheEnd(loadTimed({ walk: testWalk() }));
  for (const [code, busy] of [['KeyC', (P) => P.rollT > 0], ['Space', (P) => !P.onGround]]) {
    const h = loadTimed({ walk: testWalk() });
    pressKey(h.win, 'KeyW', 'w');
    h.frames(3);
    pressKey(h.win, code, code);
    h.frames(3);
    assert.ok(busy(h.dbg.P), `${code} is under way`);
    h.btn().click();
    assert.ok(h.dbg.P.onGround && h.dbg.P.rollT === 0 && h.dbg.P.vy === 0, `${code} is not carried over`);
    h.finish();
    h.frames(40);
    assert.ok(apart(h.spot(), clean) <= 0.5, `${code}: ${apart(h.spot(), clean)} m apart`);
  }
});

test('Story 161: keys, mouse, wheel, touch stick and touch buttons move neither him nor the camera on a walk', () => {
  const run = (meddle) => {
    const walk = testWalk();
    const h = loadTimed({ walk });
    if (meddle) pressKey(h.win, 'KeyA', 'a'); // held before the walk
    h.btn().click();
    h.frames(100);
    const { P, Physics, bolts, glooms } = h.dbg;
    glooms[0].mesh.position.set(P.x + Math.sin(Physics.camYaw) * 5, P.y + 0.5, P.z + Math.cos(Physics.camYaw) * 5); // something to lock on to
    if (meddle) {
      // Compared at once: the walk sets the camera again at the next picture, which would hide a leak.
      const view = () => [Physics.camYaw, Physics.camPitch, Physics.camDist, !!Physics.lockTarget].join();
      const before = view();
      for (const code of ['KeyA', 'KeyS', 'KeyE', 'Space', 'KeyC', 'KeyF', 'KeyV', 'Tab']) pressKey(h.win, code, code);
      assert.equal(view(), before, 'keys');
      h.win.dispatchEvent({ type: 'wheel', deltaY: 500 });
      assert.equal(view(), before, 'wheel');
      h.doc.pointerLockElement = h.dbg.renderer.domElement;
      h.win.dispatchEvent({ type: 'mousemove', movementX: 150, movementY: 90 });
      assert.equal(view(), before, 'mouse');
      h.doc.body.classList.toggle('touch-ui', true);
      touchWorld(h, 'touchstart', [[7, 130, 460]]);
      touchWorld(h, 'touchmove', [[7, 130, 420]]);
      touchWorld(h, 'touchstart', [[7, 130, 420], [8, 900, 200]], [[8, 900, 200]]);
      touchWorld(h, 'touchmove', [[7, 130, 420], [8, 960, 230]]);
      assert.equal(view(), before, 'touch');
      assert.ok(!h.doc.getElementById('touchJoyBase').classList.contains('active'), 'no stick appears');
    }
    for (const id of ['touchJump', 'touchRoll', 'touchStrike', 'touchStar', 'touchLock']) {
      if (meddle) h.doc.getElementById(id).dispatchEvent(touchAt(0, 0));
      h.frame(); // one at a time: pressed together, one move hides another
      assert.ok(P.onGround && !P.jumpPrepT && !P.rollT && !P.meleeT && !P.castT && !bolts.length && !Physics.lockTarget, id);
    }
    h.frames(100);
    return { h, seen: JSON.stringify([P.x, P.z, P.jumpPrepT, P.rollT, P.meleeT, bolts.length, Physics.firstPerson, Physics.camYaw, Physics.camPitch, Physics.camDist]) };
  };
  const quiet = run(false);
  const busy = run(true);
  assert.equal(busy.seen, quiet.seen);
  assert.equal(busy.h.dbg.Physics.camDist, 8);
  assert.equal(busy.h.dbg.Physics.camPitch, 0.2);
});

test('Story 161: a walk leaves first person and lock-on, and the hero can be seen', () => {
  const h = loadTimed({ walk: testWalk() });
  pressKey(h.win, 'KeyV', 'v');
  h.dbg.Physics.lockTarget = { kind: 'gloom', mesh: { parent: {}, position: { x: 0, y: 2, z: 0 } } };
  assert.equal(h.dbg.player.visible, false);
  h.btn().click();
  assert.equal(h.dbg.Physics.firstPerson, false);
  assert.ok(h.dbg.Physics.lockTarget === null, 'lock-on is left');
  assert.equal(h.dbg.player.visible, true);
});

test('Story 161: the camera looks along the route from behind him, the same on a slow and a fast computer', () => {
  const yaws = [1000 / 60, 100].map((ms) => {
    const h = loadTimed({ walk: testWalk() });
    h.btn().click();
    h.frames(Math.round(9 / Math.min(ms / 1000, 0.05)), ms); // 9 s of play: 49.5 m, on the third side
    return h.dbg.Physics.camYaw;
  });
  assert.ok(Math.abs(yaws[0] - yaws[1]) < 0.02, `yaws ${yaws}`);
  assert.ok(Math.abs(yaws[0] - -Math.PI / 2) < 0.02, `looks towards -x, got ${yaws[0]}`);
});

test('Story 161: the first picture measured is the same wherever Measure was pressed', () => {
  // The camera glides after him in play; gliding in from afar would count pictures of other places.
  const firstView = (x, z) => {
    const h = loadTimed({ walk: testWalk() });
    h.dbg.P.x = x;
    h.dbg.P.z = z;
    h.frames(40);
    h.btn().click();
    h.frame();
    const { x: cx, y: cy, z: cz } = h.dbg.camera.position;
    return [cx, cy, cz];
  };
  const near = firstView(40, 40);
  const far = firstView(-120, 90);
  assert.ok(near.every((v, i) => Math.abs(v - far[i]) < 0.01), `${near} and ${far}`);
});

test('Story 161: after the walk he stands still and the keys steer him again', () => {
  const h = loadTimed({ walk: testWalk() });
  const end = walkToTheEnd(h);
  h.frames(20);
  assert.ok(apart(h.spot(), end) < 0.01, 'he stands still');
  pressKey(h.win, 'KeyW', 'w');
  h.frames(20);
  releaseKey(h.win, 'KeyW');
  assert.ok(apart(h.spot(), end) > 1, 'W moves him');
});

test('Story 161: at #timing there is no walk and the person plays as usual', () => {
  const h = loadTimed();
  h.btn().click();
  const from = h.spot();
  pressKey(h.win, 'KeyW', 'w');
  h.frames(20);
  assert.ok(apart(h.spot(), from) > 1);
  assert.equal(h.dbg.damagePlayer(1, 'fall'), true);
});

test('Story 161: nothing hurts him on a walk, and afterwards it does again', () => {
  const h = loadTimed({ walk: testWalk() });
  h.btn().click();
  for (const source of ['gloom', 'fall', 'drown']) assert.equal(h.dbg.damagePlayer(2, source, 5, 5), false, source);
  assert.equal(h.dbg.P.hp, h.dbg.P.maxHp);
  h.finish();
  assert.equal(h.dbg.damagePlayer(2, 'fall'), true);
});

test('Story 161: pausing in the middle of a walk works, and he carries on to the same end', () => {
  const clean = walkToTheEnd(loadTimed({ walk: testWalk() }));
  const h = loadTimed({ walk: testWalk() });
  h.btn().click();
  h.frames(200);
  h.dbg.setPaused(true);
  const stopped = h.spot();
  h.frames(100);
  assert.ok(apart(h.spot(), stopped) === 0, 'paused');
  h.dbg.setPaused(false);
  h.finish();
  h.frames(40);
  assert.ok(apart(h.spot(), clean) <= 0.5);
});

test('Story 161: a walk makes no element and changes no text while it runs', () => {
  const h = loadTimed({ walk: testWalk() });
  h.btn().click();
  const { made, writes } = h.page;
  h.frames(599);
  assert.equal(h.page.made, made);
  assert.equal(h.page.writes, writes);
});

test('Story 161: at any other address there is no button and nothing is measured', () => {
  for (const hash of ['', '#test', '#Timing', '#timing2']) {
    const h = loadTimed({ hash, begin: false });
    assert.equal(h.doc.elements.has('timingBtn'), false, `${hash}: no button`);
    assert.equal(h.doc.elements.has('timingPanel'), false, `${hash}: no panel`);
  }
  for (const hash of ['#timing', '#ruins', '#ruins-today']) {
    assert.equal(loadTimed({ hash, begin: false }).btn().textContent, 'Measure', hash);
  }
});

test('Story 161: #timing reads and writes nothing kept on the device', () => {
  const used = [];
  const h = loadTimed({
    beforeRun: (sandbox) => {
      for (const name of ['localStorage', 'sessionStorage']) {
        sandbox[name] = new Proxy({}, {
          get: (_t, key) => { used.push(`${name}.${String(key)}`); return () => null; },
          set: (_t, key) => { used.push(`${name}.${String(key)}`); return true; },
        });
        sandbox.window[name] = sandbox[name];
      }
    },
  });
  h.btn().click();
  h.finish();
  assert.equal(used.join(), '');
});

// ---------- Story 162: the ruins corner's test addresses ----------
const CORNER = ['#ruins', '#ruins-today'];
const inGame = (h, code) => vm.runInContext(code, h.sandbox); // reads what the game's own code sees
const skyBtn = (h) => h.doc.elements.get('testSkyBtn');
/** For beforeRun: notes in `used` every touch of what the device keeps, from the first script on. */
const trapStorage = (used) => (sandbox, doc) => {
  Object.defineProperty(doc, 'cookie', { get: () => { used.push('cookie read'); return ''; }, set: () => { used.push('cookie write'); } });
  for (const name of ['localStorage', 'sessionStorage', 'indexedDB', 'caches']) {
    sandbox[name] = new Proxy({}, {
      get: (_t, key) => { used.push(`${name}.${String(key)}`); return () => null; },
      set: (_t, key) => { used.push(`${name}.${String(key)}`); return true; },
    });
    sandbox.window[name] = sandbox[name];
  }
};

test('Story 162: only the two exact endings are the ruins corner, and no address at all is not', () => {
  const worldCode = fs.readFileSync(new URL('../world.js', import.meta.url), 'utf8');
  const atCorner = (place) => vm.runInNewContext(`${worldCode}\nAT_RUINS_CORNER`, { __WORLD_MATH_ONLY__: true, console, ...place });
  for (const hash of CORNER) assert.equal(atCorner({ location: { hash } }), true, hash);
  for (const hash of ['', '#', '#test', '#timing', '#RUINS', '#Ruins-today', '#ruin', '#ruins-', '#ruins-todayx', '#xruins']) {
    assert.equal(atCorner({ location: { hash } }), false, `'${hash}'`);
  }
  assert.equal(atCorner({}), false, 'the Node tests have no location');
});

test('Story 162: at both addresses he starts on the path facing the arch, under the name Sunlit Ruins', () => {
  for (const hash of CORNER) {
    const h = loadTimed({ hash });
    const { P, Physics, player } = h.dbg;
    assert.ok(apart(h.spot(), [57, -8.6]) <= 0.5, `${hash}: at ${h.spot()}`);
    assert.ok(apart([player.position.x, player.position.z], [57, -8.6]) <= 0.5, `${hash}: the model too`);
    const toArch = Math.atan2(50 - P.x, -6 - P.z);
    for (const [who, yaw] of [['hero', P.facing], ['camera', Physics.camYaw]]) {
      assert.ok(Math.abs(Math.atan2(Math.sin(yaw - toArch), Math.cos(yaw - toArch))) < 5 * Math.PI / 180, `${hash}: ${who} ${yaw}`);
    }
    assert.equal(Physics.camDist, 10.5);
    assert.equal(Physics.camPitch, 0.05);
    assert.equal(h.doc.getElementById('regionPill').textContent, 'Sunlit Ruins', hash);
  }
});

test('Story 162: after losing all hearts he wakes at the corner again', () => {
  for (const hash of CORNER) {
    const h = loadTimed({ hash });
    h.dbg.P.x = 10;
    h.dbg.P.z = 20;
    h.dbg.damagePlayer(99, 'test');
    h.dbg.respawnPlayer();
    assert.ok(apart(h.spot(), [57, -8.6]) < 1e-9, `${hash}: woke at ${h.spot()}`);
  }
});

test('Story 162: an ordinary computer gets everything the Chromebook start chooses', () => {
  for (const hash of CORNER) {
    const used = [];
    const h = loadTimed({ hash, fullWorld: true, begin: false, beforeRun: trapStorage(used) });
    assert.equal(used.join(), '', `${hash}: no script reads what the device keeps while the page loads`);
    assert.equal(inGame(h, 'lowEndBoot'), true, hash);
    assert.equal(h.dbg.getQuality(), 'fast', hash);
    assert.equal(h.dbg.renderer.opts.antialias, false, hash);
    assert.equal(h.doc.getElementById('qualityBtn').hidden, true, `${hash}: no way to leave Fast`);
    for (let i = 0; i < 9; i++) skyBtn(h).click();
    assert.equal(h.dbg.getQuality(), 'fast', `${hash}: the sky button raises nothing`);
  }
});

test('Story 162: Gloom are counted from the hilltop, by the game and by the enemies', () => {
  for (const hash of CORNER) {
    const h = loadTimed({ hash });
    const usual = loadTimed({ hash: '#timing' });
    for (const g of [h, usual]) {
      g.dbg.P.x = 57;
      g.dbg.P.z = -8.6;
    }
    assert.equal(inGame(h, '[home.x, home.z].join()'), '0,2.5', `${hash}: game.js counts from here`);
    assert.equal(inGame(h, '[_enemyCtx.getSanctuary().x, _enemyCtx.getSanctuary().z].join()'), '0,2.5', `${hash}: enemies.js counts from here`);
    assert.equal(inGame(h, 'gloomTargetCount()'), inGame(usual, 'gloomTargetCount()'), hash);
  }
});

test('Story 162: the sky button steps from 0 to 8 lit and back to 0, adds no star picture and changes no count', () => {
  for (const hash of CORNER) {
    let pictures = 0;
    const h = loadTimed({ hash });
    h.sandbox.addConstellation = () => { pictures++; };
    const counts = () => inGame(h, '[stars, lit, totem.x, totem.z, totem.need].join()');
    const before = counts();
    assert.equal(skyBtn(h).textContent, 'Test sky: 0 of 8');
    assert.equal(h.getSkyProgress(), 0, 'the page opens at 0');
    for (const step of [1, 2, 3, 4, 5, 6, 7, 8, 0]) {
      skyBtn(h).click();
      h.frames(5);
      assert.equal(h.getSkyProgress(), step, `${hash}: step ${step}`);
      assert.equal(skyBtn(h).textContent, `Test sky: ${step} of 8`);
      assert.equal(counts(), before, `${hash}: counts at step ${step}`);
    }
    assert.equal(h.page.blurs, 9, 'the button keeps no focus');
    assert.equal(pictures, 0);
  }
});

test('Story 162: the sky button does nothing while a measurement runs, and works again after it', () => {
  const h = loadTimed({ hash: '#ruins' });
  h.btn().click();
  skyBtn(h).click();
  assert.equal(h.getSkyProgress(), 0);
  assert.equal(skyBtn(h).textContent, 'Test sky: 0 of 8');
  h.finish();
  skyBtn(h).click();
  assert.equal(h.getSkyProgress(), 1);
});

test('Story 162: at 8 lit the light does not move in five minutes, while in the normal game it does', () => {
  const lightAfterFiveMinutes = (hash) => {
    const h = loadTimed({ hash, fullWorld: true, begin: false });
    const sun = h.scene.children.find((o) => o.isDirectionalLight);
    const run = (seconds) => inGame(h, `for (let t = 0; t < ${seconds}; t += 0.05) updateEnvironment(10, 0, 0, t, 0.05, '');`);
    const light = () => [sun.position.x, sun.position.y, sun.position.z, sun.intensity].map((v) => v.toFixed(3)).join();
    h.dbg.setSkyProgress(8);
    run(0.05);
    const before = light();
    run(300);
    return { before, after: light() };
  };
  const { before, after } = lightAfterFiveMinutes('#ruins-today'); // one full world per case: each takes seconds
  assert.equal(after, before);
  const normal = lightAfterFiveMinutes('');
  assert.notEqual(normal.after, normal.before);
});

test('Story 162: the examples compiled before Begin hold one piece of water, taken away with the rest', () => {
  const h = loadTimed({ hash: '#ruins', fullWorld: true, begin: false });
  const water = () => {
    const found = [];
    h.scene.traverse((o) => { if (o.geometry && o.geometry.attributes && o.geometry.attributes.aBedHeight) found.push(o); });
    return found;
  };
  const before = water().length;
  const remove = inGame(h, 'buildWarmProps(0, 0, 0)');
  const added = water();
  assert.equal(added.length, before + 1);
  const example = added[added.length - 1];
  inGame(h, 'for (let i = 0; i < 9; i++) updateChunks(0, 90)'); // the sea: a real piece to compare with
  const real = water().find((o) => !added.includes(o));
  assert.ok(real && example.material === real.material, "drawn with the water's own material");
  let freed = 0;
  example.geometry.dispose = () => { freed++; };
  remove();
  assert.ok(!water().includes(example), 'removed');
  assert.equal(freed, 1, 'its geometry is freed');
});

test('Story 162: standing on the first totem with 5 or 50 stars lights nothing and says nothing', () => {
  const stand = (hash, stars) => {
    const h = loadTimed({ hash });
    inGame(h, `stars = ${stars}; P.x = totem.x; P.z = totem.z; P.y = totem.y === undefined ? P.y : totem.y;`);
    const before = inGame(h, '[stars, lit, totem.need].join()');
    h.frames(20);
    return { before, after: inGame(h, '[stars, lit, totem && totem.need].join()'), toast: h.doc.getElementById('toast').textContent };
  };
  for (const stars of [5, 50]) {
    for (const hash of CORNER) {
      const corner = stand(hash, stars);
      assert.equal(corner.after, corner.before, `${hash}, ${stars} stars`);
      assert.doesNotMatch(corner.toast, /totem/i);
    }
  }
  // the same stand elsewhere does react, so the above is not an empty check
  assert.match(stand('#timing', 0).toast, /totem craves/);
  const lit = stand('#timing', 50);
  assert.notEqual(lit.after, lit.before);
});

test('Story 162: at the corner Wish never asks for a totem, which cannot be lit there', () => {
  const wishes = (hash) => {
    const h = loadTimed({ hash });
    const seen = [];
    for (let i = 0; i < 10; i++) {
      seen.push(inGame(h, 'quest.type'));
      inGame(h, 'for (let stage = questStage; questStage === stage;) questEvent(quest.type)');
    }
    return seen;
  };
  for (const hash of CORNER) assert.ok(!wishes(hash).includes('totem'), hash);
  assert.ok(wishes('#timing').includes('totem'), 'elsewhere it does');
});

test('Story 162: storage is not touched at any test address, through play, pause and waking', () => {
  for (const hash of ['#timing', ...CORNER]) {
    const used = [];
    const h = loadTimed({ hash, beforeRun: trapStorage(used) });
    pressKey(h.win, 'KeyW', 'w');
    h.frames(20);
    releaseKey(h.win, 'KeyW');
    h.dbg.setPaused(true);
    h.frames(3);
    h.dbg.setPaused(false);
    h.dbg.damagePlayer(99, 'test');
    h.frames(200);
    assert.equal(h.dbg.P.dead, false, `${hash}: he woke`);
    if (skyBtn(h)) skyBtn(h).click();
    assert.equal(used.join(), '', hash);
    inGame(h, "localStorage.setItem('probe', '1')");
    assert.equal(used.join(), 'localStorage.setItem', 'the trap notices a touch');
  }
});

test('Story 162: both addresses walk the same loop with the same camera, clear of the totem and the landmark', () => {
  const h = loadTimed({ hash: '#ruins', begin: false });
  const walk = h.dbg.timingWalks['#ruins'];
  assert.ok(walk === h.dbg.timingWalks['#ruins-today'], 'one walk for both');
  assert.equal(walk.dist, 9);
  assert.equal(walk.pitch, 0.05);
  assert.equal(walk.points.length, 13);
  assert.ok(apart(walk.points[0], h.spot()) < 1e-9, 'it starts where he does');
  let length = 0;
  walk.points.forEach((a, i) => {
    const b = walk.points[(i + 1) % walk.points.length];
    length += apart(a, b);
    for (let k = 0; k <= 50; k++) {
      const p = [a[0] + (b[0] - a[0]) * k / 50, a[1] + (b[1] - a[1]) * k / 50];
      assert.ok(p[0] >= 31 && p[0] <= 79 && p[1] >= -29 && p[1] <= 19, `outside at ${p}`);
      assert.ok(apart(p, [70, -10]) > 3.6 && apart(p, [46, -6]) > 3, `too close at ${p}`);
    }
  });
  assert.ok(Math.abs(length - 82.5) < 0.1, `${length} m`);
});

test('Story 162: going to or from a test address reloads the page once, other endings do not', () => {
  const reloads = (from, to) => {
    const h = loadTimed({ hash: from, begin: false });
    let n = 0;
    h.sandbox.location.reload = () => { n++; };
    h.sandbox.location.hash = to;
    h.win.dispatchEvent({ type: 'hashchange' });
    return n;
  };
  for (const [from, to] of [['', '#ruins'], ['', '#ruins-today'], ['', '#timing'], ['#ruins', '#ruins-today'], ['#ruins-today', ''], ['#timing', '#test'], ['#test', '#ruins']]) {
    assert.equal(reloads(from, to), 1, `'${from}' to '${to}'`);
  }
  for (const [from, to] of [['', '#test'], ['#test', ''], ['', '#RUINS'], ['#x', '#ruins-todayx']]) {
    assert.equal(reloads(from, to), 0, `'${from}' to '${to}'`);
  }
});

test('Story 162: without the two endings the game starts on the hilltop in High, with no sky button', () => {
  for (const [hash, fullWorld] of [['', true], ['#ruins-todayx', false], ['#test', false], ['#RUINS', false]]) {
    const h = loadTimed({ hash, fullWorld, begin: false });
    assert.equal(skyBtn(h), undefined, `'${hash}'`);
    assert.equal(h.doc.getElementById('regionPill').textContent, 'Star Sanctuary', `'${hash}'`);
    assert.ok(!h.doc.getElementById('qualityBtn').hidden, `'${hash}': the Quality button shows`);
    assert.equal(h.dbg.getQuality(), 'high', `'${hash}'`);
    assert.ok(apart(h.spot(), [0, 2.5]) < 1e-9, `'${hash}': at ${h.spot()}`);
  }
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /#ruins\b|#timing\b/); // no link and no text names them (#timingBtn is only a style)
});

// ---------- On-screen fixes: the stick under the thumb, Wish's words, where he wakes ----------
/** The game with touch controls on, and what the stick shows: [seen, left, top]. */
function loadTouch() {
  const h = loadTimed();
  h.doc.body.classList.toggle('touch-ui', true);
  h.base = h.doc.getElementById('touchJoyBase');
  h.stick = () => [h.base.classList.contains('active'), h.base.style.left, h.base.style.top];
  return h;
}

test('the stick appears under the thumb, follows a long drag, and goes when the thumb lifts', () => {
  const h = loadTouch();
  assert.equal(h.stick()[0], false, 'nothing is drawn before the first touch');
  touchWorld(h, 'touchstart', [[1, 300, 500]]);
  assert.deepEqual(h.stick(), [true, '240.0px', '440.0px'], 'centred on the thumb');
  touchWorld(h, 'touchmove', [[1, 300, 470]]);
  h.frames(10);
  assert.deepEqual(h.stick().slice(1), ['240.0px', '440.0px'], 'a short push leaves it in place');
  assert.ok(Math.hypot(h.dbg.P.vx, h.dbg.P.vz) > 5, 'and he runs');
  touchWorld(h, 'touchmove', [[1, 300, 400]]);
  assert.deepEqual(h.stick().slice(1), ['240.0px', '390.4px'], 'a long drag pulls it along');
  h.frames(10);
  assert.equal(h.dbg.P.sprinting, true);
  touchWorld(h, 'touchend', [], [[1, 300, 400]]);
  assert.equal(h.stick()[0], false, 'gone');
  h.frames(40);
  assert.ok(Math.hypot(h.dbg.P.vx, h.dbg.P.vz) < 0.1, 'he stops');
  touchWorld(h, 'touchstart', [[2, 100, 650]]);
  assert.deepEqual(h.stick(), [true, '40.0px', '590.0px'], 'the next thumb gets it at its own place');
  touchWorld(h, 'touchcancel', [], [[2, 100, 650]]);
  assert.equal(h.stick()[0], false, 'a cancelled touch lets go too');
});

test('only the lower left of a touch screen is the stick; anywhere else a finger turns the camera', () => {
  const drag = (h, x, y) => { // from there 40 px to the right
    const yaw = h.dbg.Physics.camYaw;
    touchWorld(h, 'touchstart', [[1, x, y]]);
    const stick = h.stick()[0];
    touchWorld(h, 'touchmove', [[1, x + 40, y]]);
    touchWorld(h, 'touchend', [], [[1, x + 40, y]]);
    return { stick, turned: h.dbg.Physics.camYaw !== yaw };
  };
  const h = loadTouch(); // the page is 1280 x 720: 45% of the width, 60% of the height
  for (const [x, y] of [[0, 719], [576, 288], [80, 460]]) assert.deepEqual(drag(h, x, y), { stick: true, turned: false }, `${x},${y}`);
  for (const [x, y] of [[577, 460], [80, 287], [900, 600]]) assert.deepEqual(drag(h, x, y), { stick: false, turned: true }, `${x},${y}`);
  h.doc.body.classList.toggle('touch-ui', false);
  assert.deepEqual(drag(h, 80, 460), { stick: false, turned: true }, 'touch controls off');
});

test('with one thumb on the stick, another finger turns the camera wherever it lands, and lifting it stops nothing', () => {
  for (const [x, y] of [[900, 300], [200, 600]]) {
    const h = loadTouch();
    touchWorld(h, 'touchstart', [[1, 300, 500]]);
    touchWorld(h, 'touchmove', [[1, 300, 460]]);
    const before = [h.dbg.Physics.camYaw, h.dbg.Physics.camDist];
    touchWorld(h, 'touchstart', [[1, 300, 460], [2, x, y]], [[2, x, y]]);
    touchWorld(h, 'touchmove', [[1, 300, 460], [2, x + 40, y]], [[2, x + 40, y]]);
    assert.notEqual(h.dbg.Physics.camYaw, before[0], `${x},${y}: turned`);
    assert.equal(h.dbg.Physics.camDist, before[1], 'not a pinch');
    touchWorld(h, 'touchend', [[1, 300, 460]], [[2, x + 40, y]]);
    assert.equal(h.stick()[0], true);
    h.frames(10);
    assert.ok(Math.hypot(h.dbg.P.vx, h.dbg.P.vz) > 5, 'he still runs');
  }
});

test('two fingers outside the stick still zoom', () => {
  const h = loadTouch();
  const before = h.dbg.Physics.camDist;
  touchWorld(h, 'touchstart', [[1, 500, 150], [2, 700, 150]]);
  touchWorld(h, 'touchmove', [[1, 450, 150], [2, 750, 150]]);
  assert.ok(h.dbg.Physics.camDist < before - 1);
  assert.equal(h.stick()[0], false);
});

test('the page draws the stick only under a thumb, and lets touches through it', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const css = html.replace(/\/\*[\s\S]*?\*\//g, '');
  const rule = (name) => css.slice(css.indexOf(`${name} {`), css.indexOf('}', css.indexOf(`${name} {`)));
  assert.match(rule('#touchJoyBase'), /opacity:\s*0;/);
  assert.match(rule('#touchJoyBase'), /pointer-events:\s*none;/);
  const seen = [...css.matchAll(/([^{}]*#touchJoyBase[^{}]*)\{([^{}]*)\}/g)].filter(([, , body]) => /opacity:\s*(?!0;)\S/.test(body)).map(([, names]) => names.trim());
  assert.deepEqual(seen, ['#touchJoyBase.active'], 'the only state that shows it');
  assert.match(html, /<div id="touchJoyBase" role/, 'and it does not start in that state');
});

// ---------- Wish's words stay clear of the hero ----------
test("Wish's words sit along the bottom at every screen size, and an upright phone's buttons leave them two lines", () => {
  const css = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''); // without comments
  const phone = css.slice(css.indexOf('@media (max-width: 640px)'), css.indexOf('@media (max-width: 480px)'));
  const rules = (text, id) => [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, names]) => names.trim().endsWith(id)).map(([, , body]) => body);
  const bottoms = (text, id) => rules(text, id).map((body) => /bottom:\s*max\((\d+)px/.exec(body)).filter(Boolean).map((m) => +m[1]);
  assert.ok(bottoms(css, '#questBar').length >= 4, 'mouse, lock-on, upright phone and sideways phone');
  for (const px of bottoms(css, '#questBar')) assert.ok(px <= 32, `${px}px up: higher than the lock-on bar needs, so toward the hero`);
  for (const body of rules(css, '#questBar')) assert.doesNotMatch(body, /left:\s*50%/, 'half the width makes twice the lines');
  const top = bottoms(phone, '#questBar')[0] + 48; // two lines at the phone's text size
  assert.ok(bottoms(phone, '#touchActions')[0] >= top, 'the buttons stand on the words');
});

test("on an upright phone messages and a place's name hang below the top bar, however many lines its buttons take", () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const bar = html.slice(html.indexOf('<header id="topHudBar">'), html.indexOf('</header>'));
  for (const id of ['toast', 'regionBanner']) assert.ok(bar.includes(`<div id="${id}"`), `${id} is inside the bar, so 100% is the bar's height`);
  const upright = html.slice(html.indexOf('@media (max-width: 767px) and (orientation: portrait)'));
  const rules = [...upright.slice(0, upright.indexOf('\n  }\n')).matchAll(/([^{}]+)\{([^{}]*)\}/g)].slice(0, 2);
  assert.match(rules[0][1], /#topHudBar #toast, #topHudBar #regionBanner/);
  assert.match(rules[0][2], /position:\s*absolute;\s*top:\s*calc\(100% \+ \d+px\);/);
  assert.match(rules[1][1], /#topHudBar #regionBanner/);
  assert.match(rules[1][2], /top:\s*calc\(100% \+ \d+px \+ 4rem\);/, 'under a message of two lines');
});

test("on every other screen a place's name sits under a message of two lines, not on it", () => {
  const css = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const top = (text, id) => { // { px: where it starts, notch: the same under a notch, rem: how far below that }
    const body = text.slice(text.indexOf(`${id} {`), text.indexOf('}', text.indexOf(`${id} {`)));
    const m = /top:\s*(?:calc\()?max\((\d+)px, (?:calc\()?var\(--safe-top\) \+ (\d+)px\)+(?: \+ ([\d.]+)rem\))?;/.exec(body);
    assert.ok(m, `${id}: ${body}`);
    return { px: +m[1], notch: +m[2], rem: +(m[3] || 0) };
  };
  const short = css.slice(css.indexOf('@media (max-height: 540px)'));
  for (const [screen, text, twoLines] of [['wide', css, 66], ['sideways phone', short, 58]]) { // heights measured in Chrome at the usual text size
    const message = top(text, '#toast');
    const name = top(text, '#regionBanner');
    assert.deepEqual([name.px, name.notch], [message.px, message.notch], `${screen}: both start from the same line`);
    assert.ok(name.rem * 16 > twoLines, `${screen}: ${name.rem * 16}px down, a message takes ${twoLines}px`);
  }
  assert.match(short.slice(short.indexOf('#regionBanner {')).split('}')[0], /display:\s*flex;[\s\S]*inline-size:\s*max-content;/, 'on one line there, clear of the hero');
});

test('losing all hearts at the ruins corner says "back to safety", and everywhere else names the Star Sanctuary', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /<p id="deathLine">Wish guides you back to the Star Sanctuary&hellip;<\/p>/);
  for (const [hash, line, message] of [['#ruins', 'Wish guides you back to safety…', 'Wish guided you back to safety.'], ['#ruins-today', 'Wish guides you back to safety…', 'Wish guided you back to safety.'],
    ['#timing', '', 'Wish guided you back to the Star Sanctuary.']]) {
    const h = loadTimed({ hash });
    assert.equal(h.doc.getElementById('deathLine').textContent || '', line, `${hash}: the page's own words are left alone unless he wakes elsewhere`);
    h.dbg.damagePlayer(99, 'test');
    h.dbg.respawnPlayer();
    assert.equal(h.doc.getElementById('toast').textContent, message, hash);
  }
});

// ---------- Story 163: the ruins corner's new stone and ground, swapped in behind the title ----------
const SQ = { x0: 31, x1: 79, z0: -29, z1: 19 };
const inSquare = (x, z) => x >= SQ.x0 && x <= SQ.x1 && z >= SQ.z0 && z <= SQ.z1;

/**
 * Made-up ground pictures, 1 pixel a metre over the square: green but for a brown patch,
 * and lit in all three sets but for one patch the low sun doesn't reach.
 */
const BROWN = { x0: 38, x1: 46, z0: 6, z1: 14 };
const SHADE = { x0: 64, x1: 72, z0: 8, z1: 16 };
const DIM = { x0: 52, x1: 60, z0: 6, z1: 14 };
const within = (b, x, z) => x >= b.x0 && x < b.x1 && z >= b.z0 && z < b.z1;
function madeUpPicture(at) {
  const data = new Uint8ClampedArray(48 * 48 * 4);
  for (let i = 0; i < 48 * 48; i++) data.set(at(SQ.x0 + (i % 48) + 0.5, SQ.z0 + Math.floor(i / 48) + 0.5), i * 4);
  return { width: 48, height: 48, data };
}
const PICTURES = {
  colour: madeUpPicture((x, z) => (within(BROWN, x, z) ? [130, 100, 60, 255] : [70, 130, 50, 255])),
  shadows: madeUpPicture((x, z) => [255, within(SHADE, x, z) ? 0 : 255, 255, 255]),
  // the sky shade: open everywhere but for one patch that sees less of the sky
  sky: madeUpPicture((x, z) => [within(DIM, x, z) ? 102 : 255, 0, 0, 255]),
};

/** A stand-in for what GLTFLoader hands over, made from the shipped file, so the tests follow the real one. */
function shippedScene(THREE, key) {
  const file = readGlb(new URL(`../assets/sd/${key}.glb`, import.meta.url));
  const scene = new THREE.Group();
  Object.assign(scene.userData, file.extras);
  for (const m of file.meshes) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(m.position), 3));
    geo.setIndex(new THREE.BufferAttribute(new Uint32Array(m.index), 1)); // the soft patches read the drawn heights
    const material = new THREE.MeshStandardMaterial({ name: m.material.name, map: { of: key } });
    if (m.material.occlusionTexture) material.aoMap = { of: key, slot: 'sky' };
    if (m.material.emissiveTexture) material.emissiveMap = { of: key, slot: 'shadows' };
    if (m.material.pbrMetallicRoughness.metallicRoughnessTexture) material.roughnessMap = { of: key, slot: 'bodies' };
    if (key === 'ruins_ground') {
      material.map.image = PICTURES.colour;
      material.emissiveMap.image = PICTURES.shadows;
      if (material.aoMap) material.aoMap.image = PICTURES.sky;
      if (material.roughnessMap) material.roughnessMap.image = PICTURES.shadows; // the stored light at a body
    }
    if (key === 'ruins_plants') geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(m.color), 3));
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = m.name;
    mesh.isMesh = true;
    mesh.castShadow = mesh.receiveShadow = true; // so the game has to switch them off
    scene.add(mesh);
  }
  return scene;
}

/**
 * The full game, still on its title, with a fake loader for the corner's files (today's other models fail at once, as without a loader).
 * answer(key) is 'now', 'error', 'broken', 'hold' (deliver later with h.deliver()) or 'no <slot>' (that light picture left out).
 * switchHeight, if given, replaces the one the files carry; with patchesFile false soft-patches.js could not be fetched.
 */
function loadCorner({ hash = '#ruins', answer = () => 'now', protocol, clearToo = [], switchHeight, patchesFile } = {}) {
  const asked = [];
  const held = [];
  const lines = [];
  let THREE;
  const h = loadTimed({
    hash,
    fullWorld: true,
    begin: false,
    patchesFile,
    beforeRun: (sandbox, doc) => {
      THREE = sandbox.THREE;
      // The grass reads the ground's pictures back through a canvas.
      const create = doc.createElement;
      doc.createElement = (tag) => {
        const el = create(tag);
        if (tag !== 'canvas') return el;
        const context = el.getContext;
        el.getContext = (type) => {
          const ctx = context(type);
          let drawn;
          ctx.drawImage = (img) => { drawn = img; };
          ctx.getImageData = () => ({ data: drawn.data });
          return ctx;
        };
        return el;
      };
      // The stand-in has one class for every material: give the standard one what three.js r128 gives it.
      THREE.MeshStandardMaterial = class extends THREE.MeshStandardMaterial {
        constructor(opts) { super(opts); this.isMeshStandardMaterial = true; }
        onBeforeCompile() {}
        customProgramCacheKey() { return this.onBeforeCompile.toString(); }
      };
      const say = (...a) => lines.push(a.map(String).join(' '));
      sandbox.console = { log() {}, warn: say, error: say };
      sandbox.atob = atob;
      if (protocol) sandbox.location.protocol = protocol;
      const reply = (key, ok, no) => {
        const how = answer(key);
        const send = () => {
          const scene = how === 'broken' ? new THREE.Group() : shippedScene(THREE, key);
          if (scene.userData.clear) scene.userData.clear = [...scene.userData.clear, ...clearToo];
          if (switchHeight !== undefined) scene.userData.light = { ...scene.userData.light, switchHeight };
          if (how.startsWith('no ')) scene.traverse((o) => { if (o.isMesh) o.material[how.slice(3)] = null; });
          ok({ scene });
        };
        if (how === 'error') no(new Error('404'));
        else if (how === 'hold') held.push(send);
        else send();
      };
      THREE.GLTFLoader = class {
        load(url, ok, _progress, no) {
          if (!url.includes('/sd/')) return no(new Error('no such file here'));
          asked.push(url);
          reply(url.match(/(\w+)\.glb$/)[1], ok, no);
        }
        parse(_buffer, path, ok, no) { reply(this.key, ok, no); }
      };
      // A double-clicked page: each file is a script that fills window.__ENV_GLB_B64__.
      doc.head.appendChild = (sc) => {
        if (!sc.src.includes('/sd/')) return sc.onerror();
        asked.push(sc.src);
        const key = sc.src.match(/(\w+)\.glb\.js$/)[1];
        (sandbox.window.__ENV_GLB_B64__ ||= {})[key] = 'AAAA';
        const parse = THREE.GLTFLoader.prototype.parse;
        THREE.GLTFLoader.prototype.parse = function (b, p, ok, no) { this.key = key; return parse.call(this, b, p, ok, no); };
        sc.onload();
        THREE.GLTFLoader.prototype.parse = parse;
      };
    },
  });
  // The loader has its requests by now; taken away, so the creatures made at the boot ask it for nothing.
  delete h.sandbox.THREE.GLTFLoader;
  // world.js culls, and then thins the grass and applies the fog rule, only for a camera with matrices; these see everything.
  const seeAll = new Float32Array(16);
  seeAll[15] = 1;
  h.dbg.camera.projectionMatrix = { elements: seeAll };
  h.dbg.camera.matrixWorldInverse = { elements: seeAll };
  h.dbg.renderer.info.programs = [];
  h.asked = asked;
  /** What the console got, without the hero rig's own note that this stand-in page has no model for him. */
  h.said = () => lines.filter((line) => !line.startsWith('[CharacterRig]'));
  h.deliver = () => held.splice(0).forEach((send) => send());
  h.booting = () => h.doc.getElementById('overlay').classList.contains('booting');
  h.doc.getElementById('overlay').classList.add('booting');
  /** Title frames until Begin is offered (or `most` of them). */
  // On this stand-in page the creatures' models never settle by themselves, so they are settled by hand.
  h.boot = (most = 600) => {
    for (let i = 0; i < most && h.booting(); i++) {
      h.scene.traverse((o) => { const u = o.userData; const r = u && (u.glbRig || u.enemyRig || u.animalRig); if (r) r.ready = true; });
      h.frame();
    }
  };
  h.begin = () => { h.doc.getElementById('playBtn').click(); h.frames(3); };
  return h;
}

const objects = (h) => { const out = []; h.scene.traverse((o) => out.push(o)); return out; };
const lightCount = (h) => objects(h).filter((o) => /Light$/.test(o.constructor.name)).length;
const newMeshes = (h) => objects(h).filter((o) => o.isMesh);
const groundChunks = (h) => objects(h).filter((o) => o.geometry && o.geometry.kind === 'plane' && o.geometry.attributes.color);
const builtColliders = (h) => inGame(h, 'getNearbyColliders(55, -5, 45, [])').filter((c) => inSquare(c.x, c.z));
/** Today's ruins still standing: their model holders, lintel and obelisk stones. */
const oldStones = (h) => h.dbg.worldLandmarks.group.children.filter((c) => {
  const { x, z } = c.position;
  if (!inSquare(x, z)) return false;
  return /^ruin_/.test(c.userData.propKey || '') || (x === 63 && z === -16.5) || (x === 70 && z === -10 && c.geometry && c.geometry.kind === 'cylinder');
});

/** Every triangle of today's ground, in world metres. */
function groundTriangles(h) {
  const out = [];
  for (const m of groundChunks(h)) {
    const p = m.geometry.attributes.position;
    const index = m.geometry.index.array;
    for (let t = 0; t < index.length; t += 3) {
      out.push([0, 1, 2].map((k) => [p.getX(index[t + k]) + m.position.x, p.getZ(index[t + k]) + m.position.z]));
    }
  }
  return out;
}

/** Today's ground: nothing inside the square, nothing missing around it, and its edge exactly on the square's. */
function assertCut(h, when) {
  const triangles = groundTriangles(h);
  const covered = (x, z) => triangles.some((t) => {
    const side = [0, 1, 2].map((k) => (t[(k + 1) % 3][0] - t[k][0]) * (z - t[k][1]) - (t[(k + 1) % 3][1] - t[k][1]) * (x - t[k][0]));
    return side.every((s) => s >= -1e-6) || side.every((s) => s <= 1e-6);
  });
  for (const t of triangles) {
    const x = (t[0][0] + t[1][0] + t[2][0]) / 3;
    const z = (t[0][1] + t[1][1] + t[2][1]) / 3;
    assert.ok(!(x > SQ.x0 && x < SQ.x1 && z > SQ.z0 && z < SQ.z1), `${when}: ground drawn at ${x}, ${z}`);
  }
  for (let along = 0.03; along < 48; along += 3.1) {
    for (const off of [0.02, 0.5, 1.3, 6]) {
      for (const [x, z] of [[SQ.x0 - off, SQ.z0 + along], [SQ.x1 + off, SQ.z0 + along], [SQ.x0 + along, SQ.z0 - off], [SQ.x0 + along, SQ.z1 + off]]) {
        assert.ok(covered(x, z), `${when}: hole at ${x}, ${z}`);
      }
    }
  }
  const corners = new Set(triangles.flat().map((p) => p.join()));
  for (const corner of ['31,-29', '31,19', '79,-29', '79,19']) assert.ok(corners.has(corner), `${when}: no corner of the ground at ${corner}`);
}

const fileExtras = (key) => readGlb(new URL(`../assets/sd/${key}.glb`, import.meta.url)).extras;

/**
 * Builds the loaded chunks again and returns what world.js had picked for them before the corner cleared anything,
 * as [type, x, z]: today's plants.
 */
function chunkItems(h) {
  inGame(h, `(() => {
    if (!globalThis.__wrapped) {
      const clear = RuinsCorner.clearPlants;
      RuinsCorner.clearPlants = (byType, colliders) => {
        for (const type in byType) for (const p of byType[type]) globalThis.__items.push([type, p.x, p.z]);
        clear(byType, colliders);
      };
      globalThis.__wrapped = true;
    }
    globalThis.__items = [];
    rebuildChunks();
  })()`);
  return Array.from(h.sandbox.__items, (item) => Array.from(item));
}
const spotKey = (x, z) => `${Math.fround(x)},${Math.fround(z)}`;
/** Every instance of the meshes in `meshes`, as { x, y, z, matrix as text }. */
const instancesOf = (meshes) => meshes.flatMap((m) => Array.from({ length: m.count }, (_, i) => {
  const e = m.instanceMatrix.array.subarray(i * 16, i * 16 + 16);
  return { x: e[12], y: e[13], z: e[14], text: e.join() };
}));
const keyOf = (o) => (o.material && o.material.customProgramCacheKey ? o.material.customProgramCacheKey() : '');
/** Today's grass and flowers are the only things planted 3 and 2 cm into the ground. */
const isTodaysGrass = (h, p) => [0.03, 0.02].some((d) => Math.abs(p.y - (h.sandbox.heightAt(p.x, p.z) - d)) < 1e-4);

test('Story 163: at #ruins the boot waits for every file, swaps the whole corner before the warm-up, and leaves no light or shadow changed', () => {
  // Arrange: the files are asked for and held back
  const h = loadCorner({ answer: () => 'hold' });
  let compiledNew = null;
  h.dbg.renderer.compile = () => { if (compiledNew === null) compiledNew = newMeshes(h).length; };
  assert.deepEqual(h.asked, ['./assets/sd/ruins_stone.glb', './assets/sd/ruins_ground.glb', './assets/sd/ruins_plants.glb']);
  h.boot(40);
  assert.ok(h.booting(), 'the boot waits for the corner');
  assert.equal(compiledNew, null, 'and nothing is compiled yet');
  assert.ok(oldStones(h).length >= 13, 'today’s corner is built meanwhile');
  const lights = lightCount(h);

  // Act
  h.deliver();
  h.boot();

  // Assert
  assert.ok(!h.booting());
  const meshes = newMeshes(h);
  assert.ok(meshes.length >= 2 && compiledNew === meshes.length, 'swapped before the first shader was made ready');
  for (const m of meshes) assert.ok(m.castShadow === false && m.receiveShadow === false, `${m.name} takes part in live shadows`);
  const ground = meshes.find((m) => m.name === 'ground');
  assert.equal(ground.material.map.of, 'ruins_ground', 'the file’s picture');
  assert.equal(ground.material.vertexColors, false);
  assert.equal(ground.material.customProgramCacheKey(), 'ruins_ground_lit', 'today’s ground material, with the stored light');
  assert.equal(meshes.find((m) => m.name !== 'ground').material.name, 'RuinsStone', 'the stone keeps the file’s material');
  assert.equal(oldStones(h).length, 0, 'removed, not hidden');

  const landmarkSolids = inGame(h, 'Regions.getNearbyColliders(55, -5, 45, [])').filter((c) => inSquare(c.x, c.z));
  const want = fileExtras('ruins_stone').solids.concat(fileExtras('ruins_ground').plants.oaks
    .map(([x, z, size]) => [x, z, 0.48 * size, h.sandbox.heightAt(x, z) + 9 * size, 0]));
  assert.equal(JSON.stringify(landmarkSolids.map((c) => [c.x, c.z, c.r, c.topY, c.standable ? 1 : 0])), JSON.stringify(want));

  const gold = h.dbg.worldLandmarks.animated.filter((a) => a.mesh.position.x === 70 && a.mesh.position.z === -10);
  assert.equal(gold.length, 5, 'two collars, the crystal and two rings');
  for (const a of gold) assert.ok(a.mesh.parent === h.dbg.worldLandmarks.group, 'still in the scene');
  const turns = () => gold.filter((a) => a.kind !== 'pulse').map((a) => a.mesh.rotation.y);
  const before = turns();
  h.begin();
  h.frames(10);
  turns().forEach((angle, i) => assert.notEqual(angle, before[i], 'it still turns'));
  assert.equal(lightCount(h), lights);
  assert.deepEqual(h.said(), []);

  // the ground, also after he has walked 100 m away and back
  assertCut(h, 'at the swap');
  inGame(h, 'for (let i = 0; i < 40; i++) updateChunks(155, 95)');
  assert.ok(groundChunks(h).every((m) => m.position.x > 79), 'the corner’s chunks were thrown away');
  inGame(h, 'for (let i = 0; i < 40; i++) updateChunks(57, -8.6)');
  assertCut(h, 'walked away and back');
});

test('Story 163: of today’s plants only those outside the square and its rocks, glowing stones and lilypads stay (story 164), the ground keeps its height, and story 162’s walk runs at both addresses', () => {
  const clear = fileExtras('ruins_stone').clear;
  const cleared = (x, z) => clear.some((c) => Math.hypot(x - c[0], z - c[1]) <= c[2]);
  const KEEP = ['rock', 'boulderRock', 'runeStone', 'lilypad'];
  const look = (hash, clearToo) => {
    const h = loadCorner({ hash, clearToo });
    h.boot();
    inGame(h, 'for (let i = 0; i < 40; i++) updateChunks(57, -8.6)');
    const items = chunkItems(h);
    // Everything planted but the corner's own meadow, bushes and oaks, which have tests of their own.
    const meadow = new Set(objects(h).filter((o) => o.geometry && o.geometry.attributes.aShade).map((o) => o.parent));
    const plants = instancesOf(objects(h).filter((o) => o.isInstancedMesh && !meadow.has(o.parent) && !/^ruins_(bark|leaf)$/.test(keyOf(o))));
    const heights = inGame(h, `(() => { const a = []; for (let x = 31; x <= 79; x += 0.25) for (let z = -29; z <= 19; z += 0.25) a.push(heightAt(x, z)); return a.join(); })()`);
    // Array.from: a list made inside the game is not strictly equal to one made here
    const chunkSolids = Array.from(builtColliders(h)).filter((c) => !inGame(h, 'Regions.getNearbyColliders(55, -5, 45, [])').includes(c))
      .filter((c) => c.x !== 46 || c.z !== -6) // the first totem is no plant: it stays
      .map((c) => [c.x, c.z, c.r, c.topY]);
    // the walk, watched every frame
    h.begin();
    let caught = 0;
    let nearest = Infinity;
    h.dbg.P.hurtInvulnT = 0;
    const hp = h.dbg.P.hp;
    h.btn().click();
    for (let n = 0; !h.result() && n < 5000; n++) {
      h.frame();
      const { P } = h.dbg;
      const cam = h.dbg.camera.position;
      nearest = Math.min(nearest, Math.hypot(cam.x - P.x, cam.z - P.z) / Math.cos(0.05));
      for (const c of builtColliders(h)) if (c.topY > P.y + 0.18 && Math.hypot(c.x - P.x, c.z - P.z) < c.r + 0.4) caught++;
    }
    assert.ok(h.result(), `${hash}: the walk ends`);
    h.frames(40);
    assert.equal(caught, 0, `${hash}: he caught on something`);
    assert.equal(h.dbg.P.hp, hp, `${hash}: hearts`);
    assert.ok(nearest >= 8.5, `${hash}: the camera came to ${nearest}`);
    return { h, items, plants, heights, chunkSolids, spot: h.spot() };
  };
  const today = look('#ruins-today');
  const typesAt = new Map();
  for (const [type, x, z] of today.items) typesAt.set(spotKey(x, z), type);
  // One more circle, over a solid rock of today's, so a kept plant is surely in the way whatever the file says.
  const extra = today.chunkSolids.find((c) => !cleared(c[0], c[1]) && KEEP.includes(typesAt.get(spotKey(c[0], c[1]))));
  const more = [[extra[0], extra[1], 0.3]];
  clear.push(...more);
  const now = look('#ruins', more);

  assert.deepEqual(today.h.asked, [], 'nothing is fetched at another address');
  assert.equal(newMeshes(today.h).length, 0);
  assert.ok(walkWest(today.h) < 30, `he walks out of the square freely, to ${today.h.dbg.P.x}`);
  assert.ok(oldStones(today.h).length >= 13, 'today’s ruins stand');
  assert.ok(groundTriangles(today.h).some((t) => t.every((p) => p[0] > 40 && p[0] < 70 && p[1] > -20 && p[1] < 10)), 'and today’s ground is whole');
  assert.ok(now.heights === today.heights, 'heightAt differs between the addresses');

  const stays = (x, z) => {
    const type = typesAt.get(spotKey(x, z));
    return type !== 'tree' && !cleared(x, z) && (!inSquare(x, z) || KEEP.includes(type));
  };
  // grass and flowers go everywhere; trees outside the square are drawn as new oaks
  const want = today.plants.filter((p) => (typesAt.has(spotKey(p.x, p.z)) ? stays(p.x, p.z) : !isTodaysGrass(today.h, p)));
  assert.ok(today.plants.filter((p) => isTodaysGrass(today.h, p)).length > 1000, 'today’s grass is there to take away');
  assert.ok(want.some((p) => typesAt.has(spotKey(p.x, p.z)) && inSquare(p.x, p.z)), 'something of today’s stays in the square');
  const texts = (list) => list.map((p) => p.text).sort();
  assert.ok(texts(now.plants).join(';') === texts(want).join(';'), `today’s plants: ${now.plants.length} stand, ${want.length} should`);
  const solidStays = (c) => stays(c[0], c[1]);
  assert.ok(today.chunkSolids.some(solidStays) && !today.chunkSolids.every(solidStays), 'some of today’s solid shapes go, some stay');
  assert.deepEqual(now.chunkSolids.map(String).sort(), today.chunkSolids.filter(solidStays).map(String).sort());
  assert.ok(apart(now.spot, today.spot) <= 0.5, `the walks end at ${now.spot} and ${today.spot}`);
});

/** Walks west from 1 m inside the square's edge at x = 31; returns where he is after 30 frames. */
function walkWest(h) {
  h.dbg.Physics.placeHero(32, -5);
  h.dbg.Physics.setCamera(-Math.PI / 2, 0.05, 10);
  h.dbg.P.facing = -Math.PI / 2;
  pressKey(h.win, 'KeyW', 'w');
  h.frames(30);
  releaseKey(h.win, 'KeyW');
  return h.dbg.P.x;
}

/** Walks, rolls, jumps, slams and is thrown at each side and corner from 2 m inside; returns how far past the square he got. */
function pushAtEveryEdge(h) {
  const { P, Physics } = h.dbg;
  const got = [];
  const free = (x, z, dx, dz) => [0, 0.5, 1, 1.5, 2, 2.5, 3].every((d) => !builtColliders(h).some((c) => Math.hypot(c.x - x - dx * d, c.z - z - dz * d) < c.r + 0.6));
  for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [-1, 1], [1, -1], [1, 1]]) {
    let x = dx < 0 ? 33 : dx > 0 ? 77 : 55;
    let z = dz < 0 ? -27 : dz > 0 ? 17 : -5;
    while (!free(x, z, dx, dz)) { if (dx) z -= 0.7; else x -= 0.7; assert.ok(z > -27 && x > 33, 'a clear run to the edge'); }
    const past = () => Math.max(dx < 0 ? SQ.x0 - P.x : dx > 0 ? P.x - SQ.x1 : -Infinity, dz < 0 ? SQ.z0 - P.z : dz > 0 ? P.z - SQ.z1 : -Infinity);
    for (const how of ['walk', 'roll', 'jump', 'slam', 'thrown']) {
      Physics.placeHero(x, z);
      P.facing = Math.atan2(dx, dz);
      Physics.setCamera(P.facing, 0.05, 10);
      pressKey(h.win, 'KeyW', 'w');
      let furthest = -Infinity;
      for (let n = 0; n < 40; n++) {
        if (how === 'roll' && n === 1) pressKey(h.win, 'KeyC', 'c');
        if (how === 'jump' && n === 1) pressKey(h.win, 'Space', ' ');
        if (how === 'slam' && n === 1) { P.plunging = true; P.onGround = false; P.y += 2; P.vx = dx * 14; P.vz = dz * 14; }
        if (how === 'thrown' && n === 1) { P.vx = dx * 40; P.vz = dz * 40; P.vy = 6; P.onGround = false; }
        h.frame();
        P.hp = P.maxHp;
        furthest = Math.max(furthest, past());
      }
      releaseKey(h.win, 'KeyW'); releaseKey(h.win, 'KeyC'); releaseKey(h.win, 'Space');
      got.push([`${how} ${dx},${dz}`, furthest]);
    }
  }
  return got;
}

test('Story 163: a double-clicked #ruins page reads the .glb.js copies, and nothing takes him out of the square there', () => {
  const h = loadCorner({ protocol: 'file:' });
  h.boot();
  assert.deepEqual(h.asked, ['./assets/sd/ruins_stone.glb.js', './assets/sd/ruins_ground.glb.js', './assets/sd/ruins_plants.glb.js']);
  assert.equal(oldStones(h).length, 0);
  h.begin();
  for (const [what, past] of pushAtEveryEdge(h)) assert.ok(past <= 1e-9 && past > -0.05, `${what}: ${past} past the edge (it must reach it and stop)`);
});

test('Story 163: a model file with damaged contents is turned down before anything is swapped', () => {
  const source = fs.readFileSync(new URL('../ruins-corner.js', import.meta.url), 'utf8');
  const scene = (userData, material) => ({ userData, traverse(see) { see({ isMesh: true, material }); } });
  const lit = { aoMap: {}, emissiveMap: {} };
  const light = { switchHeight: 24 };
  const ground = { map: {}, roughnessMap: {}, ...lit };
  const plants = { oaks: [[50, 0, 1, 0]], bushes: [[[52, 0, 1, 0]]], patches: [[54, 0, 1, 0xffd21e]], edgeFlowers: [[[56, 0, 1, 0, 0xffd21e]]] };
  const softPatches = { strength: 0.5, maxStretch: 2.5, goneM: 3.5 };
  const described = (extras) => scene({ fogHidePx: 6, softPatches, plants, ...extras }, ground);
  const oakFile = (names, material = { map: {} }) => ({ userData: {}, traverse(see) { for (const name of names) see({ isMesh: true, name, material }); } });
  const OAK = ['oak_near_bark', 'oak_near_leaf', 'oak_far_bark', 'oak_far_leaf'];
  const whole = { ruins_stone: scene({ solids: [[50, -6, 1, 2, 1]], clear: [[50, -6, 1]], light }, lit), ruins_ground: described({}), ruins_plants: oakFile(OAK) };
  const damaged = {
    'a solid that is no list': { ruins_stone: scene({ solids: [null], clear: [], light }, lit) },
    'a clear circle that is no list': { ruins_stone: scene({ solids: [], clear: [7], light }, lit) },
    'no list of solids': { ruins_stone: scene({ clear: [], light }, lit) },
    'a ground without its picture': { ruins_ground: scene({}, { ...ground, map: null }) },
    'a stone without its shadows': { ruins_stone: scene({ solids: [], clear: [], light }, { aoMap: {} }) },
    'a ground without its sky shade': { ruins_ground: scene({}, { ...ground, aoMap: null }) },
    'a ground without its bodies picture': { ruins_ground: scene({}, { ...ground, roughnessMap: null }) },
    'a stone without a light description': { ruins_stone: scene({ solids: [], clear: [] }, lit) },
    'a stone without its switch height': { ruins_stone: scene({ solids: [], clear: [], light: {} }, lit) },
    'a switch height that is no number': { ruins_stone: scene({ solids: [], clear: [], light: { switchHeight: '24' } }, lit) },
    'nothing at all': { ruins_stone: null },
    // story 164
    'an oak without one of its four meshes': { ruins_plants: oakFile(OAK.slice(1)) },
    'an oak without its pictures': { ruins_plants: oakFile(OAK, {}) },
    'a ground without the fog rule’s number': { ruins_ground: described({ fogHidePx: undefined }) },
    // story 168
    'a ground without the soft patches’ numbers': { ruins_ground: described({ softPatches: undefined }) },
    'a soft patch number left out': { ruins_ground: described({ softPatches: { strength: 0.5, maxStretch: 2.5 } }) },
    'a soft patch number that is nothing': { ruins_ground: described({ softPatches: { ...softPatches, goneM: 0 } }) },
    'a soft patch number that is no number': { ruins_ground: described({ softPatches: { ...softPatches, strength: '0.5' } }) },
    'a ground without plant places': { ruins_ground: described({ plants: undefined }) },
    'an oak place cut short': { ruins_ground: described({ plants: { ...plants, oaks: [[50, 0, 1]] } }) },
    'a bush group that is no list': { ruins_ground: described({ plants: { ...plants, bushes: [7] } }) },
    'a patch without its colour': { ruins_ground: described({ plants: { ...plants, patches: [[54, 0, 1]] } }) },
    'an edge flower without its colour': { ruins_ground: described({ plants: { ...plants, edgeFlowers: [[[56, 0, 1, 0]]] } }) },
  };
  for (const [name, files] of Object.entries({ whole: {}, ...damaged })) {
    const lines = [];
    const context = vm.createContext({
      location: { hash: '#ruins' },
      console: { error: (line) => lines.push(line) },
      Env: { loadGltf: (key, _dir, _deps, ok) => ok({ scene: { ...whole, ...files }[key] }) },
    });
    vm.runInContext(`${source}; RuinsCorner.load({});`, context);
    assert.equal(vm.runInContext('RuinsCorner.pending()', context), name === 'whole', name);
    assert.equal(lines.length, name === 'whole' ? 0 : 1, `${name}: ${lines.join(' | ')}`);
  }
});

test('Story 163: a missing, broken or late file leaves all of today’s corner, one console line, and the game open', () => {
  const cases = {
    missing: (key) => (key === 'ruins_stone' ? 'now' : 'error'),
    broken: (key) => (key === 'ruins_stone' ? 'broken' : 'now'),
    late: () => 'hold',
    'stone without its shadows (story 167)': (key) => (key === 'ruins_stone' ? 'no emissiveMap' : 'now'),
    'ground without its sky shade (story 167)': (key) => (key === 'ruins_ground' ? 'no aoMap' : 'now'),
    'ground without its bodies picture (story 167)': (key) => (key === 'ruins_ground' ? 'no roughnessMap' : 'now'),
  };
  for (const [name, answer] of Object.entries(cases)) {
    const h = loadCorner({ answer });
    const lights = lightCount(h);
    h.boot();
    assert.ok(!h.booting(), `${name}: the game opens`);
    h.deliver(); // too late by now: never swap during play
    h.begin();
    h.frames(20);
    assert.equal(h.said().length, 1, `${name}: ${h.said().join(' | ')}`);
    assert.match(h.said()[0], /^Ruins corner: .*today's corner stays/, name);
    assert.equal(newMeshes(h).length, 0, name);
    assert.ok(oldStones(h).length >= 13, name);
    assert.equal(lightCount(h), lights, name);
    assert.ok(groundTriangles(h).some((t) => t.every((p) => p[0] > 40 && p[0] < 70 && p[1] > -20 && p[1] < 10)), `${name}: ground cut`);
    assert.ok(walkWest(h) < 30, `${name}: no edge, he walked to ${h.dbg.P.x}`);
  }
});

test('Story 165: a measurement at #ruins says so when the new look did not load, and at #ruins-today it never does', () => {
  const firstLine = (opts) => {
    const h = loadCorner(opts);
    h.boot();
    h.begin();
    h.btn().click();
    h.finish();
    return h.result().split('\n')[0];
  };
  assert.equal(firstLine({}), '#ruins · Fast');
  assert.equal(firstLine({ answer: () => 'hold' }), '#ruins · Fast · OLD LOOK, reload the page');
  assert.equal(firstLine({ hash: '#ruins-today' }), '#ruins-today · Fast');
});

// ---------- Story 167: the corner takes its stored light, one shadow set at a time (Quality profiles F2) ----------
const SKY_SETS = ['moon', 'moon', 'low', 'low', 'low', 'high', 'high', 'high', 'high']; // at 0 to 8 lit
const SUN_LINE = 'getDirectionalDirectLightIrradiance( directionalLight, geometry, directLight );';

/** A #ruins game with the corner swapped in, and the uniform its stone reads to pick a shadow set. */
function litCorner() {
  const h = loadCorner();
  h.boot();
  h.sandbox.THREE.ShaderChunk = { lights_fragment_begin: SUN_LINE };
  const shader = { uniforms: {}, vertexShader: '', fragmentShader: '#include <lights_fragment_begin>' };
  newMeshes(h).find((o) => o.material.name === 'RuinsStone').material.onBeforeCompile(shader);
  h.shownValue = () => Array.from(shader.uniforms.uShownSet.value);
  h.shown = () => inGame(h, 'RuinsCorner.shownSet()');
  return h;
}

/** The one value the uniform should hold while `set` shows: red moon, green low sun, blue high sun. */
const channelOf = (set) => ['moon', 'low', 'high'].map((s) => +(s === set));

test('Story 167: F2 picks moon, low or high, and the game’s nine sky steps show the sets in that order', () => {
  const h = litCorner();
  const setFor = (height, moon) => inGame(h, `RuinsCorner.setFor(${height}, ${moon})`);
  assert.equal(setFor(23.999, false), 'low');
  assert.equal(setFor(24, false), 'high');
  for (const height of [7, 23.999, 24, 54]) assert.equal(setFor(height, true), 'moon', `the moon at ${height}`);
  const seen = SKY_SETS.map((_, lit) => { h.dbg.setSkyProgress(lit); return h.shown(); });
  assert.deepEqual(seen, SKY_SETS);
  const today = loadCorner({ hash: '#ruins-today' });
  today.boot();
  today.dbg.setSkyProgress(8);
  assert.equal(inGame(today, 'RuinsCorner.shownSet()'), 'moon', 'untouched at another address');
});

test('Story 167: at every sky step the shown set was made for the compass direction of the game’s own light', () => {
  const made = readGlb(new URL('../assets/sd/ruins_stone.glb', import.meta.url)).extras.light.sets;
  const h = litCorner();
  const sun = objects(h).find((o) => o.constructor.name === 'DirectionalLight');
  for (let lit = 0; lit <= 8; lit++) {
    h.dbg.setSkyProgress(lit);
    const [, , compass] = made.find(([name]) => name === h.shown());
    const light = Math.atan2(sun.position.x - sun.target.position.x, sun.position.z - sun.target.position.z) * 180 / Math.PI;
    const off = Math.abs(((light - compass) % 360 + 540) % 360 - 180);
    assert.ok(off <= 15, `${lit} lit: the light stands at ${light}, the ${h.shown()} set was made for ${compass}`);
  }
});

test('Story 167: the shadows change in the same call as the sky, also from the sky button', () => {
  const h = litCorner();
  for (const lit of [2, 0, 5, 4, 8]) {
    h.dbg.setSkyProgress(lit);
    assert.equal(h.shown(), SKY_SETS[lit], `${lit} lit`);
    assert.deepEqual(h.shownValue(), channelOf(SKY_SETS[lit]), `${lit} lit`);
  }
  h.dbg.setSkyProgress(0);
  h.begin();
  for (let lit = 1; lit <= 8; lit++) {
    skyBtn(h).click(); // no frame between the tap and the look
    assert.equal(skyBtn(h).textContent, `Test sky: ${lit} of 8`);
    assert.deepEqual(h.shownValue(), channelOf(SKY_SETS[lit]), `tapped to ${lit} lit`);
  }
});

/**
 * The corner swapped in by the real vendor/three.min.js, shaders.js and both corner scripts (no page needed),
 * on flat made-up ground. unreadable: the ground's pictures can't be read back.
 * bushes: their places, a list a drawn group; bushLate: their model comes only when `bushArrives` is called.
 */
function realMaterials({ unreadable = false, bushes = [], bushLate = false } = {}) {
  const read = (name) => fs.readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
  const lines = [];
  const context = vm.createContext({ location: { hash: '#ruins' }, console: { error: (line) => lines.push(line), warn() {} }, unreadable, lines, bushes, bushLate });
  vm.runInContext(read('vendor/three.min.js'), context);
  vm.runInContext(`${read('shaders.js')}
    ${read('ruins-meadow.js')}
    ${read('ruins-corner.js')}
    const heightAt = () => 5, noise2 = () => 0.7, hash2 = () => 0.5, canopyOf = () => ({});
    const terrainColor = (x, z, h, out) => out.setRGB(0.2, 0.4, 0.1);
    const Regions = { getTrailWeight: () => 0 };
    const window = { innerHeight: 720 };
    const document = { createElement: () => ({ getContext: () => ({
      drawImage(img) { this.img = img; },
      getImageData() { if (unreadable) throw new Error('tainted'); return { data: this.img.data }; },
    }) }) };
    const green = { width: 1, height: 1, data: [70, 130, 50, 255] };
    const files = {};
    for (const key of ['ruins_stone', 'ruins_ground']) {
      const material = new THREE.MeshStandardMaterial({ map: new THREE.Texture(), aoMap: new THREE.Texture(), emissiveMap: new THREE.Texture() });
      if (key === 'ruins_ground') material.roughnessMap = new THREE.Texture();
      const scene = new THREE.Group();
      Object.assign(scene.userData, { solids: [], clear: [], light: { switchHeight: 24 } });
      scene.add(new THREE.Mesh(new THREE.BufferGeometry(), material));
      files[key] = { scene, material, sets: material.emissiveMap, sky: material.aoMap };
    }
    files.ruins_ground.material.map.image = files.ruins_ground.material.emissiveMap.image = green;
    files.ruins_ground.material.aoMap.image = { width: 1, height: 1, data: [255, 255, 255, 255] };
    Object.assign(files.ruins_ground.scene.userData, { fogHidePx: 6, softPatches: { strength: 0.5, maxStretch: 2.5, goneM: 3.5 },
      plants: { oaks: [[50, 0, 1, 0]], bushes, patches: [], edgeFlowers: [] } });
    files.ruins_plants = { scene: new THREE.Group() };
    for (const name of ['oak_near_bark', 'oak_near_leaf', 'oak_far_bark', 'oak_far_leaf']) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map: new THREE.Texture() }));
      // packed as the real file's colours are: whole numbers, four bytes a corner, interleaved
      const bytes = new THREE.InterleavedBuffer(new Uint8Array(mesh.geometry.attributes.position.count * 4).fill(200), 4);
      mesh.geometry.setAttribute('color', new THREE.InterleavedBufferAttribute(bytes, 3, 0, true));
      mesh.name = name;
      files.ruins_plants.scene.add(mesh);
    }
    // The bush model is two parts. As in env.js, one that comes late tells its listeners first and then fills the waiting meshes.
    const bushShapes = [new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new THREE.BoxGeometry(0.2, 0.2, 0.2).translate(0, 0.9, 0)];
    const listeners = [], waiting = [];
    const fill = (mesh) => {
      const berries = new THREE.InstancedMesh(bushShapes[1], mesh.material, mesh.count);
      berries.instanceMatrix.copy(mesh.instanceMatrix);
      mesh.parent.add(berries);
      mesh.geometry = bushShapes[0];
      mesh.frustumCulled = berries.frustumCulled = false;
      Object.assign(mesh.userData, { glbSwapped: 'bush_berry', swappedParts: [berries] });
    };
    const bushArrives = () => { listeners.forEach((tell) => tell()); waiting.forEach(fill); };
    const Env = {
      loadGltf: (key, dir, deps, ok) => ok(files[key]),
      registerInstancedSwap: (key, mesh) => { if (bushLate) waiting.push(mesh); else fill(mesh); },
      onPropReady: (key, tell) => listeners.push(tell),
    };
    const bodies = files.ruins_ground.scene.children[0].material.roughnessMap;
    const world = new THREE.Scene();
    world.fog = new THREE.Fog(0xffffff, 10, 60);
    let ruinsSwaps = 0;
    RuinsCorner.load({});
    RuinsCorner.trySwap({ scene: world, landmarks: { swapCornerRuins() { ruinsSwaps++; } }, textures: null, rebuildChunks() {} });
    var out = {
      THREE,
      Shaders,
      RuinsCorner,
      world,
      lines,
      ruinsSwaps,
      bushShapes,
      bushArrives,
      shadeHero: RuinsCorner.shadeHero,
      shadeAnimal: RuinsCorner.shadeAnimal,
      stone: { ...files.ruins_stone, material: files.ruins_stone.scene.children[0].material },
      ground: { ...files.ruins_ground, bodies, material: files.ruins_ground.scene.children[0].material },
    };`, context);
  return context.out;
}

test('Story 167: the stored shadow dims only the sun’s or moon’s light, the sky shade is three.js’s own, and each shader has its own key', () => {
  const { THREE, stone, ground } = realMaterials();
  const chunk = THREE.ShaderChunk.lights_fragment_begin;
  const { physical } = THREE.ShaderLib;
  for (const [name, { material, sets, sky }] of Object.entries({ stone, ground })) {
    const shader = { uniforms: {}, vertexShader: physical.vertexShader, fragmentShader: physical.fragmentShader };
    material.onBeforeCompile(shader);
    const text = shader.fragmentShader;

    const at = text.indexOf('directLight.color *= storedShadow;');
    assert.ok(at > 0 && at === text.lastIndexOf('directLight.color *= storedShadow;'), `${name}: multiplied once`);
    assert.equal(text.split('storedShadow').length, 3, `${name}: declared, used once, nothing else`);
    const loop = text.slice(text.lastIndexOf('#pragma unroll_loop_start', at), text.indexOf('#pragma unroll_loop_end', at));
    assert.ok(/i < NUM_DIR_LIGHTS;/.test(loop) && !/NUM_(POINT|SPOT)_LIGHTS/.test(loop), `${name}: inside the directional loop`);
    assert.ok(loop.indexOf(SUN_LINE) >= 0 && loop.indexOf(SUN_LINE) < loop.indexOf('directLight.color *= storedShadow;'), `${name}: after the light is read`);
    assert.ok(text.includes(chunk.replace(SUN_LINE, `${SUN_LINE}\n\t\tdirectLight.color *= storedShadow;`)), `${name}: the rest of three.js’s text is as it was`);
    assert.ok(text.indexOf('float storedShadow = dot( texture2D( uStoredShadows, vUv2 ).rgb, uShownSet );') < at, `${name}: sampled once, before the lights`);
    assert.ok(text.includes('uniform sampler2D uStoredShadows;') && text.includes('uniform vec3 uShownSet;'), name);

    assert.ok(shader.uniforms.uStoredShadows.value === sets, `${name}: its own three sets`);
    assert.ok(material.aoMap === sky, `${name}: its own sky shade`);
    assert.ok(material.emissiveMap === null, `${name}: nothing glows`);
    assert.equal(!!shader.uniforms.uDetailMap, name === 'ground', `${name}: the terrain shader still runs`);
    assert.throws(() => material.onBeforeCompile({ uniforms: {}, vertexShader: '', fragmentShader: '' }), /light loop not found/);
  }
  assert.equal(stone.material.customProgramCacheKey(), 'ruins_stone_lit');
  assert.equal(ground.material.customProgramCacheKey(), 'ruins_ground_lit');
  assert.ok(THREE.ShaderChunk.lights_fragment_begin === chunk, 'three.js’s own chunk is unchanged');
});

test('Story 167: with another switch height in the files the game changes from the low to the high set there, not at 24°', () => {
  const h = loadCorner({ switchHeight: 30 });
  h.boot();
  const setFor = (height) => inGame(h, `RuinsCorner.setFor(${height}, false)`);
  assert.equal(setFor(24), 'low');
  assert.equal(setFor(29.999), 'low');
  assert.equal(setFor(30), 'high');
  h.dbg.setSkyProgress(5); // the sun stands 29.3° up
  assert.equal(inGame(h, 'RuinsCorner.shownSet()'), 'low');
});

test('Story 167: the hero’s materials take only the sun’s or moon’s light by where they stand, and keep their own hook, key and look', () => {
  const { THREE, Shaders, shadeHero, stone, ground } = realMaterials();
  const chunk = THREE.ShaderChunk.lights_fragment_begin;
  const { physical } = THREE.ShaderLib;
  const make = () => new THREE.MeshStandardMaterial({ color: 0xf0c248, map: new THREE.Texture(), roughness: 0.3, metalness: 0.8 });
  const mats = {
    plain: make(),
    coat: Shaders.patchClothFlow(make(), { tag: 'coat' }),
    scarf: Shaders.patchClothFlow(make(), { tag: 'scarf', goldHem: true }),
  };
  const glow = new THREE.MeshBasicMaterial();
  const player = new THREE.Group();
  for (const material of [...Object.values(mats), mats.plain, glow]) player.add(new THREE.Mesh(new THREE.BufferGeometry(), material));

  const compile = (material) => {
    const shader = { uniforms: {}, vertexShader: physical.vertexShader, fragmentShader: physical.fragmentShader };
    material.onBeforeCompile(shader);
    return shader;
  };
  const look = (m) => [m.map, m.normalMap, m.aoMap, m.emissiveMap, m.roughnessMap, m.metalnessMap, m.color.getHex(), m.emissive.getHex(), m.roughness, m.metalness, m.side, m.version];
  const before = Object.values(mats).map((m) => ({ key: m.customProgramCacheKey(), shader: compile(m), look: look(m) }));
  assert.equal(new Set(before.map((b) => b.key)).size, 3, 'three different keys to begin with');
  const glowHook = glow.onBeforeCompile;

  shadeHero(player);

  const keys = [];
  Object.entries(mats).forEach(([name, material], i) => {
    const old = before[i];
    const shader = compile(material);
    const mine = 'vBodiesUv = ( modelMatrix[ 3 ].xz - vec2( 31.0, -29.0 ) ) / vec2( 48.0, 48.0 );';
    // apart from the added lines, the text is what the material's own hook made
    assert.ok(shader.vertexShader === 'varying vec2 vBodiesUv;\n' + old.shader.vertexShader.replace('void main() {', `void main() {\n\t${mine}`), `${name}: the mesh’s own place, right after main() opens`);
    const patched = chunk.replace(SUN_LINE, `${SUN_LINE}\n\t\tdirectLight.color *= bodyLight;`);
    assert.ok(shader.fragmentShader === 'varying vec2 vBodiesUv;\nuniform sampler2D uBodies;\nuniform vec3 uShownSet;\n' + old.shader.fragmentShader.replace('#include <lights_fragment_begin>',
      'float bodyLight = dot( texture2D( uBodies, vBodiesUv ).rgb, uShownSet );\n' + patched), `${name}: only the light loop changed`);
    const text = shader.fragmentShader;
    const at = text.indexOf('directLight.color *= bodyLight;');
    assert.equal(text.split('directLight.color *= bodyLight;').length, 2, `${name}: multiplied once`);
    const loop = text.slice(text.lastIndexOf('#pragma unroll_loop_start', at), text.indexOf('#pragma unroll_loop_end', at));
    assert.ok(/i < NUM_DIR_LIGHTS;/.test(loop) && !/NUM_(POINT|SPOT)_LIGHTS/.test(loop), `${name}: inside the directional loop`);
    assert.ok(loop.indexOf(SUN_LINE) >= 0 && loop.indexOf(SUN_LINE) < loop.indexOf('directLight.color *= bodyLight;'), `${name}: after the light is read`);
    assert.ok(shader.uniforms.uBodies.value === ground.bodies, `${name}: the ground file’s bodies picture`);
    for (const uniform in old.shader.uniforms) assert.ok(uniform in shader.uniforms, `${name}: ${uniform} of its own hook`);
    assert.ok(shader.uniforms.uShownSet === compile(stone.material).uniforms.uShownSet, `${name}: the set the stone shows`);
    assert.deepEqual(look(material), old.look, `${name}: its look`);
    const key = material.customProgramCacheKey();
    assert.ok(key.startsWith(old.key) && key !== old.key, `${name}: the old key and more`);
    keys.push(key);
  });
  assert.equal(new Set(keys).size, 3, 'materials with different keys still have different keys');
  assert.ok(!keys.includes('ruins_stone_lit') && !keys.includes('ruins_ground_lit'));
  assert.ok(glow.onBeforeCompile === glowHook, 'a material that takes no light is left alone');
  assert.ok(THREE.ShaderChunk.lights_fragment_begin === chunk, 'three.js’s own chunk is unchanged');
});

test('Story 167: at #ruins every standard material of the hero is shaded once before the first compile, and none anywhere else', () => {
  const cases = [['#ruins', () => 'now', true], ['#ruins-today', () => 'now', false], ['', () => 'now', false],
    ['#ruins', (key) => (key === 'ruins_ground' ? 'error' : 'now'), false],
    // his own model comes after the wait: all of him stays sunlit, not only its half
    ['#ruins', () => 'now', false, true]];
  for (const [hash, answer, shaded, lateModel] of cases) {
    const h = loadCorner({ hash, answer });
    if (lateModel) inGame(h, "Object.defineProperties(player.userData.glbRig, { ready: { get: () => false, set() {} }, failed: { get: () => false } })");
    const mats = Array.from(inGame(h, `(() => { const s = new Set(); player.traverse((o) => { if (o.material && o.material.isMeshStandardMaterial) s.add(o.material); }); return [...s]; })()`));
    const times = () => mats.map((m) => String(m.customProgramCacheKey()).split('ruins_bodies').length - 1);
    let atCompile = null;
    h.dbg.renderer.compile = () => { atCompile ||= times(); };
    h.boot();
    assert.ok(mats.length > 10, `${hash}: the hero has ${mats.length} standard materials`);
    assert.ok(atCompile, `${hash}: something was compiled`);
    const want = mats.map(() => +shaded);
    assert.deepEqual(atCompile, want, `${hash}: at the first compile`);
    assert.deepEqual(times(), want, `${hash}: after the boot`);
    if (lateModel) assert.ok(inGame(h, 'RuinsCorner.bounds()'), 'the corner itself was swapped in');
  }
});

// ---------- Story 164: the corner's grass, flowers, oaks and bushes, and drawing less ----------
// Checks that change nothing lasting share one boot: each boot takes seconds.
const OPEN_CIRCLE = [70, 5, 3]; // one more bare circle, over open meadow
const once = (make) => { let made; return () => (made ||= make()); };
const chunksAround = (h, x, z) => inGame(h, `for (let i = 0; i < 40; i++) updateChunks(${x}, ${z})`);

/** #ruins, swapped and begun; `atFirstCompile` holds what was in the scene when the first shader was made ready. */
const corner164 = once(() => {
  const h = loadCorner({ clearToo: [OPEN_CIRCLE] });
  h.dbg.renderer.compile = () => {
    const { P } = h.dbg;
    const atHim = (o) => !!o.isInstancedMesh && o.instanceMatrix.array[12] === Math.fround(P.x) && o.instanceMatrix.array[14] === Math.fround(P.z);
    h.atFirstCompile ||= objects(h).filter(keyOf).map((o) => ({ key: keyOf(o), example: atHim(o) }));
  };
  h.boot();
  h.begin();
  chunksAround(h, 57, -8.6);
  return h;
});
const today164 = once(() => {
  const h = loadCorner({ hash: '#ruins-today' });
  h.boot();
  h.begin();
  chunksAround(h, 57, -8.6);
  return h;
});

/** The meadow's squares: every mesh of tufts or flowers, with where its plants stand. */
const squaresOf = (h) => objects(h).filter((o) => o.geometry && o.geometry.attributes.aShade).map((mesh) => {
  const shade = mesh.geometry.attributes.aShade.array;
  const plants = Array.from({ length: mesh.instanceMatrix.count }, (_, i) => {
    const e = mesh.instanceMatrix.array.subarray(i * 16, i * 16 + 16);
    return { x: e[12], y: e[13], z: e[14], wide: e[0], tall: e[5], lit: Array.from(shade.subarray(i * 4, i * 4 + 3)), rank: shade[i * 4 + 3] };
  });
  return { mesh, plants, tufts: !mesh.geometry.index };
});

/** A small mesh far out in the fog: whether the game still draws it after a few dozen pictures. */
function farMeshIsDrawn(h) {
  const probe = new h.THREE.Mesh(new h.THREE.SphereGeometry(0.5), new h.THREE.MeshBasicMaterial());
  probe.isMesh = true;
  probe.position.set(3000, 0, 3000);
  h.scene.add(probe);
  h.frames(40);
  h.scene.remove(probe);
  return probe.layers.mask !== 0;
}

test('Story 164: every grass square has a sphere that holds its plants at full height, is culled by it, and is there once after walking away and back', () => {
  const h = corner164();
  const squares = squaresOf(h);
  assert.ok(squares.filter((s) => s.tufts).length > 40, `${squares.length} squares`);
  for (const { mesh, plants } of squares) {
    const { center, radius } = mesh.geometry.boundingSphere;
    const shape = mesh.geometry.attributes.position;
    let tall = 0;
    let wide = 0;
    for (let i = 0; i < shape.count; i++) {
      tall = Math.max(tall, shape.getY(i));
      wide = Math.max(wide, Math.hypot(shape.getX(i), shape.getZ(i)));
    }
    assert.equal(mesh.frustumCulled, true);
    for (const p of plants) {
      const out = Math.hypot(p.x - center.x, p.z - center.z) + wide * p.wide * 1.8; // far tufts are drawn up to 1.8 times wider
      for (const y of [p.y, p.y + tall * p.tall]) assert.ok(Math.hypot(out, y - center.y) <= radius, `a plant at ${p.x}, ${p.z} sticks out of its square’s sphere`);
    }
  }
  chunksAround(h, 155, 95);
  chunksAround(h, 57, -8.6);
  const after = squaresOf(h);
  assert.equal(after.length, squares.length);
  const meshes = new Set(after.map((s) => s.mesh));
  assert.ok(meshes.size === squares.length && squares.every((s) => meshes.has(s.mesh)), 'the same squares, each once');
});

test('Story 164: a square beyond 33 m is not drawn, and a nearer one draws every tuft that would still show', () => {
  const h = corner164();
  const squares = squaresOf(h);
  const cam = h.dbg.camera.position;
  let gone = 0;
  let thinned = 0;
  for (const [x, z] of [[55, -5], [57, 6], [25, -5], [100, -5], [-20, -5], [55, 50]]) {
    cam.set(x, 8, z);
    inGame(h, 'updateChunkCulling(camera)');
    for (const { mesh, plants, tufts } of squares) {
      if (tufts) {
        // grass squares are 8 m, on a grid that starts 8 m outside the corner
        const x0 = 23 + 8 * Math.floor((plants[0].x - 23) / 8);
        const z0 = -37 + 8 * Math.floor((plants[0].z + 37) / 8);
        if (Math.hypot(Math.max(x0 - x, 0, x - x0 - 8), Math.max(z0 - z, 0, z - z0 - 8)) > 33) {
          assert.equal(mesh.visible, false, `from ${x}, ${z}: the square at ${x0}, ${z0}`);
          gone++;
        }
      }
      plants.forEach((p, i) => {
        const d = Math.hypot(p.x - x, p.y - 8, p.z - z);
        const near = Math.min(1, Math.max(0, (d - 11) / 9));
        const keep = 1 - 0.78 * near * near * (3 - 2 * near); // all up to 11 m, 22% from 20 m
        if (d < 33 && keep * 1.12 > p.rank) assert.ok(mesh.visible && i < mesh.count, `from ${x}, ${z}: the plant at ${p.x}, ${p.z} is missing`);
      });
      if (mesh.visible && mesh.count < plants.length) thinned++;
    }
  }
  assert.ok(gone > 0 && thinned > 0, `${gone} squares out of reach, ${thinned} thinned`);
});

test('Story 164: no tuft or small flower stands on the path, in a bare circle or on brown ground, and each takes the three shadow sets from where it stands', () => {
  const h = corner164();
  const trail = inGame(h, 'Regions.getTrailWeight');
  const circles = fileExtras('ruins_stone').clear.concat([OPEN_CIRCLE]);
  // listed and edge flowers never thin out (rank 0); these are the tufts and the small flowers
  const thinning = squaresOf(h).flatMap((s) => s.plants.filter((p) => p.rank > 0).map((p) => ({ ...p, tufts: s.tufts })));
  assert.ok(thinning.filter((p) => p.tufts).length > 10000 && thinning.filter((p) => !p.tufts).length > 100, 'tufts and small flowers');
  let shaded = 0;
  for (const p of thinning) {
    const at = `at ${p.x}, ${p.z}`;
    assert.ok(trail(p.x, p.z) <= 0.5001, `${at}: on the path`);
    assert.ok(!circles.some((c) => Math.hypot(p.x - c[0], p.z - c[1]) < c[2] - 0.001), `${at}: in a bare circle`);
    assert.ok(!within(BROWN, p.x, p.z), `${at}: on brown ground`);
    if (!inSquare(p.x, p.z)) continue;
    if (within(SHADE, p.x, p.z)) shaded++;
    assert.deepEqual(p.lit, within(SHADE, p.x, p.z) ? [1, 0, 1] : [1, 1, 1], `${at}: its light`);
  }
  assert.ok(shaded > 100, `${shaded} in the shade`);
  const about = (b) => thinning.some((p) => !within(b, p.x, p.z) && within({ x0: b.x0 - 2, x1: b.x1 + 2, z0: b.z0 - 2, z1: b.z1 + 2 }, p.x, p.z));
  assert.ok(about(BROWN), 'grass grows right up to the brown patch');
});

test('Story 164: two starts put every plant in the same place', () => {
  const places = () => {
    const out = [];
    realMaterials().world.traverse((o) => { if (o.isInstancedMesh) out.push(Array.from(o.instanceMatrix.array).join()); });
    return out;
  };
  const first = places();
  assert.ok(first.length > 40);
  assert.ok(first.join(';') === places().join(';'), 'a second start must plant exactly as the first');
});

test('Story 164: flowers stand at every listed patch and edge place, a bush at every listed place, and six oaks with a near and a far version', () => {
  const h = corner164();
  const { oaks, bushes, patches, edgeFlowers } = fileExtras('ruins_ground').plants;
  const squares = squaresOf(h);
  const meadow = squares[0].mesh.parent;
  const spots = (places) => places.map(([x, z]) => spotKey(x, z)).sort();

  const listed = squares.flatMap((s) => s.plants.filter((p) => p.rank === 0)); // the ones that never thin out
  for (const [x, z, radius] of patches) {
    const stand = listed.filter((p) => Math.hypot(p.x - x, p.z - z) <= radius + 0.001).length;
    assert.ok(stand >= 7 * radius * radius, `${stand} flowers in the patch at ${x}, ${z}`); // half of the 14 a square metre it tries
  }
  const outside = listed.filter((p) => !inSquare(p.x, p.z)).map((p) => [p.x, p.z]);
  assert.ok(edgeFlowers.every((side) => side.length > 0), 'every side has flowers');
  assert.deepEqual(spots(outside), spots(edgeFlowers.flat()));

  const drawn = instancesOf(objects(h).filter((o) => o.isInstancedMesh && o.parent === meadow && !o.geometry.attributes.aShade));
  assert.deepEqual(spots(drawn.map((p) => [p.x, p.z])), spots(bushes.flat()));

  const trees = meadow.children.filter((o) => o.levels);
  assert.deepEqual(spots(trees.map((o) => [o.position.x, o.position.z])), spots(oaks));
  const corners = (level) => level.object.children.map((o) => o.geometry.attributes.position.count);
  for (const { levels } of trees) {
    assert.deepEqual(levels.map((level) => level.distance), [0, 24]);
    const [near, far] = levels.map(corners);
    assert.ok(near.length === 2 && far.length === 2 && near.every((n, i) => n > 2 * far[i]), `near ${near}, far ${far}`);
  }
});

test('Story 164: once the bush model is in, early or late, each of its parts is culled by a sphere that holds all its bushes', async () => {
  const places = [[[31, -31, 1.2, 0], [55, -30, 0.8, 1], [79, -31, 1, 2]], [[60, 0, 1, 3]]];
  for (const bushLate of [false, true]) {
    const { THREE, world, bushShapes, bushArrives } = realMaterials({ bushes: places, bushLate });
    if (bushLate) {
      bushArrives();
      await null; // the game settles them one tick later
    }
    const own = bushShapes.map((shape) => shape.attributes.position);
    const parts = [];
    world.traverse((o) => { if (o.isInstancedMesh && own.includes(o.geometry.attributes.position)) parts.push(o); });
    assert.equal(parts.length, 4, 'two parts for each of the two groups');
    const at = new THREE.Matrix4();
    const corner = new THREE.Vector3();
    for (const part of parts) {
      assert.equal(part.frustumCulled, true, `late: ${bushLate}`);
      const { attributes: { position }, boundingSphere } = part.geometry;
      for (let i = 0; i < part.count; i++) {
        part.getMatrixAt(i, at);
        for (let k = 0; k < position.count; k++) {
          const out = corner.fromBufferAttribute(position, k).applyMatrix4(at).distanceTo(boundingSphere.center) - boundingSphere.radius;
          assert.ok(out <= 1e-4, `late: ${bushLate}: bush ${i} sticks ${out.toFixed(2)} m out of its sphere`);
        }
      }
    }
    assert.ok(parts.every((part) => !bushShapes.includes(part.geometry)), 'the model’s own shape, which other bushes use, keeps its sphere');
  }
});

test('Story 164: the six oaks are solid and keep the camera out, today’s four trees in the square are gone, and the walk is clear', () => {
  const h = corner164();
  const landmarks = inGame(h, 'Regions.getNearbyColliders(55, -5, 45, [])');
  const points = h.dbg.timingWalks['#ruins'].points;
  const { oaks } = fileExtras('ruins_ground').plants;
  assert.equal(oaks.length, 6);
  const solids = oaks.map(([x, z]) => landmarks.find((c) => c.x === x && c.z === z));
  solids.forEach((c, i) => {
    assert.ok(c, `the oak at ${oaks[i]} is not solid`);
    points.forEach(([ax, az], k) => {
      const [bx, bz] = points[(k + 1) % points.length];
      const t = Math.min(1, Math.max(0, ((c.x - ax) * (bx - ax) + (c.z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
      assert.ok(Math.hypot(ax + t * (bx - ax) - c.x, az + t * (bz - az) - c.z) > c.r + 0.4, `the walk runs into the oak at ${oaks[i]}`);
    });
    assert.ok(c.r > 0.3 && c.r < 0.7, `the oak at ${oaks[i]}: a trunk ${c.r} thick`);
    assert.ok(c.canopyR > 1 && c.canopyY0 > h.sandbox.heightAt(c.x, c.z) && c.canopyCone === false, `the oak at ${oaks[i]}: a crown`);
  });
  const trees = chunkItems(h).filter(([type, x, z]) => type === 'tree' && inSquare(x, z));
  assert.equal(trees.length, 4, 'today’s trees in the square');
  const chunkSolids = Array.from(builtColliders(h)).filter((c) => !landmarks.includes(c));
  for (const [, x, z] of trees) assert.ok(!chunkSolids.some((c) => c.x === x && c.z === z), `today’s tree at ${x}, ${z} is still solid`);
});

test('Story 164: today’s oaks outside the square are drawn as the new one, with today’s solid shapes, also after walking away and back', () => {
  const h = corner164();
  const today = today164();
  chunksAround(h, 155, 95);
  chunksAround(h, 57, -8.6);
  const drawn = (key) => instancesOf(objects(h).filter((o) => o.isInstancedMesh && keyOf(o) === key)).map((p) => spotKey(p.x, p.z)).sort();
  const bark = drawn('ruins_bark');
  const leaf = drawn('ruins_leaf');
  const items = chunkItems(h); // every loaded chunk, built once more
  const trees = items.filter(([type, x, z]) => type === 'tree' && !inSquare(x, z));
  const want = trees.map(([, x, z]) => spotKey(x, z)).sort();
  assert.ok(want.length > 10, `${want.length} oaks`);
  assert.deepEqual(bark, want);
  assert.deepEqual(leaf, want);
  assert.deepEqual(drawn('ruins_bark'), want, 'and none twice after a rebuild');
  const solid = (game, x, z) => JSON.stringify(game.sandbox.getNearbyColliders(x, z, 0.01, []).filter((c) => c.x === x && c.z === z));
  for (const [, x, z] of trees) {
    const was = solid(today, x, z);
    assert.ok(was !== '[]' && solid(h, x, z) === was, `the oak at ${x}, ${z}: ${solid(h, x, z)} for ${was}`);
  }
});

test('Story 164: what the fog hides and is only a few pixels tall is left out of the picture, and nothing else', () => {
  const { THREE, RuinsCorner, world } = realMaterials(); // the fog ends at 60 m
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 20000);
  const basic = (opts) => new THREE.MeshBasicMaterial(opts);
  const at = (object, d) => { object.position.z = -d; world.add(object); return object; };
  const ball = (r, d, opts) => at(new THREE.Mesh(new THREE.SphereGeometry(r), basic(opts)), d);
  const lost = { 'a small far mesh': ball(0.5, 200), 'a small far sprite': at(new THREE.Sprite(new THREE.SpriteMaterial()), 300) };
  const left = {
    'a large one, however far': ball(41, 10000),
    'a near one, however small': ball(0.01, 10),
    'one half in the fog': ball(0.2, 60.1),
    'one still 6 pixels tall': ball(2, 200),
    'an instanced one': at(new THREE.InstancedMesh(new THREE.SphereGeometry(0.5), basic(), 1), 200),
    'one the fog does not touch': ball(0.5, 200, { fog: false }),
    'a light': at(new THREE.PointLight(), 200),
  };
  const pictures = () => { world.updateMatrixWorld(); camera.updateMatrixWorld(); for (let i = 0; i < 40; i++) RuinsCorner.beforePicture(camera); };
  pictures();
  for (const [name, o] of Object.entries(lost)) assert.ok(o.layers.mask === 0 && o.visible, `${name} is drawn`);
  for (const [name, o] of Object.entries(left)) assert.equal(o.layers.mask, 1, `${name} is left out`);
  camera.position.z = -190;
  pictures();
  assert.equal(lost['a small far mesh'].layers.mask, 1, 'drawn again from close by');
});

test('Story 164: with the plants file missing, broken or late, or the ground’s pictures unreadable, today’s grass, trees and ground stay and nothing is left out', () => {
  const today = today164();
  const planted = (h) => instancesOf(objects(h).filter((o) => o.isInstancedMesh)).map((p) => p.text).sort().join(';');
  const reference = planted(today);
  assert.ok(instancesOf(objects(today).filter((o) => o.isInstancedMesh)).filter((p) => isTodaysGrass(today, p)).length > 1000, 'today’s grass is there to compare');
  assert.equal(farMeshIsDrawn(corner164()), false, 'the same far mesh is left out at #ruins');
  const cases = { missing: 'error', broken: 'broken', late: 'hold' };
  for (const [name, how] of Object.entries(cases)) {
    const h = loadCorner({ answer: (key) => (key === 'ruins_plants' ? how : 'now') });
    h.boot();
    h.deliver(); // too late by now
    h.begin();
    chunksAround(h, 57, -8.6);
    assert.equal(h.said().length, 1, `${name}: ${h.said().join(' | ')}`);
    assert.ok(planted(h) === reference, `${name}: today’s grass, flowers and trees`);
    assert.ok(groundChunks(h).every((m) => keyOf(m) === 'terrain_pbr_v2_lite'), `${name}: today’s ground material`);
    assert.equal(newMeshes(h).length, 0, name);
    assert.ok(farMeshIsDrawn(h), `${name}: the fog rule is off`);
  }
  const unreadable = realMaterials({ unreadable: true });
  assert.equal(unreadable.lines.length, 1, unreadable.lines.join(' | '));
  assert.ok(unreadable.world.children.length === 0 && unreadable.ruinsSwaps === 0 && unreadable.RuinsCorner.bounds() === null, 'nothing was changed');
});

test('Story 164: at #ruins-today, #timing and the normal game no corner file is asked for, and grass, trees, ground material and layers are today’s', () => {
  for (const hash of ['#ruins-today', '#timing', '']) {
    const h = hash === '#ruins-today' ? today164() : loadCorner({ hash });
    if (hash !== '#ruins-today') chunksAround(h, 0, 0);
    h.frames(40);
    assert.deepEqual(h.asked, [], hash);
    assert.equal(squaresOf(h).length, 0, hash);
    assert.ok(!objects(h).some((o) => /^ruins_|matte/.test(keyOf(o))), `${hash}: something of the corner’s`);
    const chunks = instancesOf(objects(h).filter((o) => o.isInstancedMesh));
    assert.ok(chunks.filter((p) => isTodaysGrass(h, p)).length > 1000, `${hash}: today’s grass`);
    const spots = new Set(chunks.map((p) => spotKey(p.x, p.z)));
    const trees = chunkItems(h).filter(([type]) => type === 'tree');
    assert.ok(trees.length > 0 && trees.every(([, x, z]) => spots.has(spotKey(x, z))), `${hash}: today’s trees`);
    assert.ok(groundChunks(h).every((m) => /^terrain_pbr_v2(_lite)?$/.test(keyOf(m))), `${hash}: today’s ground material`);
    assert.ok(objects(h).every((o) => o.layers.mask === 1), `${hash}: layers`);
  }
});

test('Story 164: grass, bark, leaf and the new ground each have their own shader key and are in the scene at the first compile', () => {
  const h = corner164();
  for (const key of ['ruins_meadow', 'ruins_bark', 'ruins_leaf', 'ruins_stone_lit', 'ruins_ground_lit', 'terrain_pbr_v2_lite_matte']) {
    assert.ok(h.atFirstCompile.some((o) => o.key === key), `${key} is not there at the first compile`);
  }
  // Chunks built during play draw instanced oaks, a shader of their own: the boot's example oak where he stands
  // has it made, whether or not a chunk loaded by then holds an oak.
  for (const key of ['ruins_bark', 'ruins_leaf']) assert.ok(h.atFirstCompile.some((o) => o.key === key && o.example), `no example of instanced ${key}`);
  assert.ok(groundChunks(h).every((m) => keyOf(m) === 'terrain_pbr_v2_lite_matte'), 'every chunk around takes the new ground material');
});

test('Story 164: the grass shader builds from three.js’s own, and the mirror shine is out of the new ground’s text only', () => {
  const { THREE, Shaders, world, stone, ground } = realMaterials();
  const compile = (material, lib = THREE.ShaderLib.physical) => {
    const shader = { uniforms: {}, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader };
    material.onBeforeCompile(shader);
    return shader;
  };
  const mats = new Map();
  world.traverse((o) => { if (o.material) mats.set(o.material.customProgramCacheKey(), o.material); });
  const grass = compile(mats.get('ruins_meadow'), THREE.ShaderLib.lambert);
  assert.ok(grass.vertexShader.includes('directLight.color *= dot( aShade.rgb, uShownSet );'), 'the stored shadows dim the grass');
  assert.ok(grass.uniforms.uShownSet === compile(stone.material).uniforms.uShownSet, 'the set the stone shows');
  assert.ok(mats.has('ruins_bark') && mats.has('ruins_leaf'));

  const END = '#include <lights_fragment_end>';
  const NO_SHINE = 'reflectedLight.directSpecular = vec3( 0.0 );';
  const plain = compile(Shaders.createTerrainMaterial(null, { lite: true })).fragmentShader;
  const matte = compile(Shaders.createTerrainMaterial(null, { lite: true, matte: true })).fragmentShader;
  assert.ok(!plain.includes(NO_SHINE));
  assert.ok(matte === plain.replace(END, `${END}\n${NO_SHINE}`), 'only that line differs');
  assert.ok(compile(ground.material).fragmentShader.includes(NO_SHINE), 'the square’s ground has no shine');
  assert.ok(!compile(stone.material).fragmentShader.includes(NO_SHINE), 'the stone keeps its shine');
});

// ---------- Story 168: animals in the shade, darker crowns, darker tufts ----------
/** One mesh a material, under one group: a hero or an animal as shadeHero and shadeAnimal see one. */
const body = (THREE, ...materials) => new THREE.Group().add(...materials.map((m) => new THREE.Mesh(new THREE.BufferGeometry(), m)));
const compiled = (THREE, material) => {
  const { physical } = THREE.ShaderLib;
  const shader = { uniforms: {}, vertexShader: physical.vertexShader, fragmentShader: physical.fragmentShader };
  material.onBeforeCompile(shader);
  return shader;
};

test('Story 168: an animal in a column’s stored shadow has under 0.2 of the sun’s or moon’s light, and all of it outside the square', () => {
  const { THREE, shadeHero, shadeAnimal, ground } = realMaterials();
  const [mine, his] = [new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial()];
  shadeHero(body(THREE, his));
  shadeAnimal(body(THREE, mine));
  const shader = compiled(THREE, mine);
  // one shader for all of them: nothing more to compile
  assert.equal(mine.customProgramCacheKey(), his.customProgramCacheKey());
  assert.ok(shader.fragmentShader === compiled(THREE, his).fragmentShader && shader.vertexShader === compiled(THREE, his).vertexShader);

  // Where the shader reads the picture, and what it makes of the value there.
  assert.ok(shader.vertexShader.includes('vBodiesUv = ( modelMatrix[ 3 ].xz - vec2( 31.0, -29.0 ) ) / vec2( 48.0, 48.0 );'));
  assert.ok(shader.uniforms.uBodies.value === ground.bodies);
  assert.ok(shader.fragmentShader.includes('directLight.color *= bodyLight;'));

  // The shipped bodies picture, beside the column at (60, -3) and clear of every solid.
  const file = readGlb(new URL('../assets/sd/ruins_ground.glb', import.meta.url));
  const { width, height, channels, data } = readPng(file.picture('RuinsGround bodies'));
  const solids = fileExtras('ruins_stone').solids;
  // Outside the square the picture gives its outermost pixels, not its other side: those are fully lit.
  const { textures, samplers, materials } = file.json;
  const wrap = samplers[textures[materials[0].pbrMetallicRoughness.metallicRoughnessTexture.index].sampler];
  assert.deepEqual([wrap.wrapS, wrap.wrapT], [33071, 33071], 'clamped to its edge');
  for (let k = 0; k < width; k++) {
    for (const at of [k, (height - 1) * width + k, k * width, k * width + width - 1]) {
      for (let c = 0; c < 3; c++) assert.ok(data[at * channels + c] >= 250, `outermost pixel ${at}, channel ${c}: ${data[at * channels + c]}`);
    }
  }
  for (const [channel, set] of ['moon', 'low', 'high'].entries()) {
    let darkest = [1];
    for (let x = 55; x <= 65; x += 0.25) {
      for (let z = -8; z <= 2; z += 0.25) {
        if (solids.some((c) => Math.hypot(x - c[0], z - c[1]) <= c[2])) continue;
        const px = Math.floor((x - SQ.x0) / 48 * width);
        const py = Math.floor((z - SQ.z0) / 48 * height);
        const value = data[(py * width + px) * channels + channel] / 255;
        if (value < darkest[0]) darkest = [value, x, z];
      }
    }
    assert.ok(darkest[0] < 0.2, `${set}: ${darkest[0]} of the light in the column’s shadow, at ${darkest[1]}, ${darkest[2]}`);
  }
});

test('Story 168: a copy of an animal’s changed material is changed again, and a model still on its way leaves its owner sunlit', () => {
  const { THREE, shadeHero, shadeAnimal } = realMaterials();
  const times = (m) => m.customProgramCacheKey().split('ruins_bodies').length - 1;
  const make = () => new THREE.MeshStandardMaterial();

  const first = make();
  shadeAnimal(body(THREE, first));
  const copy = first.clone();
  assert.equal(times(copy), 0, 'a clone loses the change');
  shadeAnimal(body(THREE, first, copy));
  assert.deepEqual([times(first), times(copy)], [1, 1]);
  assert.ok(compiled(THREE, copy).uniforms.uBodies, 'the copy reads the bodies picture');

  const [shared, rest, own] = [make(), make(), make()];
  const hero = body(THREE, shared, rest);
  hero.userData.glbRig = { ready: false };
  shadeHero(hero);
  shadeAnimal(body(THREE, shared, own));
  assert.deepEqual([times(shared), times(rest), times(own)], [0, 0, 1], 'what a late hero shares stays sunlit with him');

  const late = make();
  const animal = body(THREE, late);
  animal.userData.animalRig = { ready: false, failed: false };
  shadeAnimal(animal);
  assert.equal(times(late), 0, 'a late animal is not half shaded');
  animal.userData.animalRig.failed = true;
  shadeAnimal(animal);
  assert.equal(times(late), 1, 'its stand-in is what will be drawn');
});

test('Story 168: at #ruins friends, wild animals and Wish are shaded before the first compile and when they appear later, and no Gloom is; elsewhere none', () => {
  for (const hash of ['#ruins', '#ruins-today', '#timing', '']) {
    const corner = hash === '#ruins';
    const h = loadCorner({ hash });
    // As in a real page, a creature made from now on settles at once: here on its stand-in, as no model arrives.
    h.sandbox.THREE.GLTFLoader = class { load(url, ok, _progress, no) { no(new Error('no such file here')); } };
    h.sandbox.THREE.SkeletonUtils = { clone() {} }; // without it a creature never says whether its model is coming
    const standards = (roots) => roots.flatMap((root) => {
      const out = [];
      root.traverse((o) => { if (o.material && o.material.isMeshStandardMaterial) out.push(o.material); });
      return out;
    });
    const shadedOnes = (mats) => mats.filter((m) => String(m.customProgramCacheKey()).includes('ruins_bodies')).length;
    let atCompile;
    h.dbg.renderer.compile = () => {
      if (atCompile) return;
      const animals = h.scene.children.filter((o) => o.userData.animalRig);
      const mats = standards(animals);
      const gloom = standards(h.scene.children.filter((o) => o.userData.eyeMat));
      atCompile = { animals: animals.length, mats: mats.length, shaded: shadedOnes(mats), gloom: gloom.length, shadedGloom: shadedOnes(gloom) };
    };
    h.boot();
    h.begin();
    assert.ok(atCompile.animals > 10 && atCompile.mats > 20 && atCompile.gloom > 5, `${hash}: ${JSON.stringify(atCompile)}`);
    assert.equal(atCompile.shaded, corner ? atCompile.mats : 0, `${hash}: at the first compile`);
    assert.equal(atCompile.shadedGloom, 0, `${hash}: a ready-made Gloom`);

    // Animals of one kind share materials, shaded at the boot; give each newcomer one of its own as well.
    const { makeCritter } = h.dbg.Models;
    h.dbg.Models.makeCritter = (...args) => {
      const mesh = makeCritter.apply(h.dbg.Models, args);
      mesh.add(new h.THREE.Mesh(new h.THREE.BufferGeometry(), new h.sandbox.THREE.MeshStandardMaterial()));
      return mesh;
    };
    h.dbg.addFollower(h.dbg.P.x + 1, h.dbg.P.y, h.dbg.P.z, null, h.dbg.Animals.RARE_SPECIES[0]);
    h.dbg.spawnWild();
    h.dbg.spawnGloom();
    const later = [h.dbg.wish.mesh, h.dbg.followers.at(-1).mesh, h.dbg.wild.at(-1).mesh];
    for (const [i, mesh] of later.entries()) {
      const mats = standards([mesh]);
      assert.ok(mats.length > 0, `${hash}: animal ${i} has materials`);
      assert.equal(shadedOnes(mats), corner ? mats.length : 0, `${hash}: ${['Wish', 'the new friend', 'the new wild animal'][i]}`);
    }
    const gloom = standards([h.dbg.glooms.at(-1).mesh]);
    assert.ok(gloom.length > 0 && shadedOnes(gloom) === 0, `${hash}: a new Gloom keeps today’s materials`);
  }
});

test('Story 168: each oak’s crown is 0.45 as bright at its bottom as at its top, near and far, and the bark is as it was', () => {
  const { world } = realMaterials();
  const meshes = [];
  world.traverse((o) => { if (o.isMesh && /^ruins_(leaf|bark)$/.test(o.material.customProgramCacheKey())) meshes.push(o); });
  assert.equal(meshes.length, 4, 'bark and leaf, near and far');
  for (const { material, geometry } of meshes) {
    const { position, color } = geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      // the made-up crown is a box, every colour 200: its corners are its very bottom and top
      const bottom = material.customProgramCacheKey() === 'ruins_leaf' && position.getY(i) < 0;
      for (const v of [color.getX(i), color.getY(i), color.getZ(i)]) assert.equal(v, bottom ? 90 : 200, `corner ${i}`);
    }
  }
});

test('Story 168: a tuft on ground that sees less of the sky is as much darker than one on open ground', () => {
  const h = corner164();
  const tufts = squaresOf(h).filter((s) => s.tufts).flatMap((s) => s.plants.map((p, i) => ({ ...p, red: s.mesh.instanceColor.array[i * 3] })));
  const inside = tufts.filter((p) => inSquare(p.x, p.z));
  const dim = inside.filter((p) => within(DIM, p.x, p.z));
  const open = inside.filter((p) => !within(DIM, p.x, p.z));
  assert.ok(dim.length > 100 && open.length > 1000, `${dim.length} tufts under the patch, ${open.length} in the open`);
  for (const p of dim) assert.ok(Math.abs(p.red - open[0].red * 0.4) < 0.001, `at ${p.x}, ${p.z}: ${p.red} of ${open[0].red}`);
});

// ---------- Story 168: the soft patches under moving things ----------
const PATCH_POINTS = 49; // 7 x 7 to a patch, the middle one in the middle
const PATCH_CORNERS = 216; // drawn for one patch

/** The drawn height of `triangles` (nine numbers each) at (x, z), the highest there is; -Infinity where there is none. */
function drawnAt(triangles, x, z) {
  let best = -Infinity;
  for (const [ax, ay, az, bx, by, bz, cx, cy, cz] of triangles) {
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(d) < 1e-6) continue;
    const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
    const v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
    if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) best = Math.max(best, u * ay + v * by + (1 - u - v) * cy);
  }
  return best;
}
const trianglesOf = (m) => Array.from({ length: m.index.length / 3 }, (_, t) =>
  [0, 1, 2].flatMap((k) => m.position.slice(m.index[t * 3 + k] * 3, m.index[t * 3 + k] * 3 + 3)));

/**
 * SoftPatches alone with the real three.js, on the shipped ground and stones, packed as the real page holds them
 * (whole numbers, with the node's place and size). `light` is the stored light at every body, per set;
 * `fog` is [near, far] and `strength` stands in for the ground file's own.
 */
function patches({ light = [255, 255, 255], set = [0, 0, 1], fog = null, strength = fileExtras('ruins_ground').softPatches.strength } = {}) {
  const read = (name) => fs.readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
  const context = vm.createContext({ console });
  vm.runInContext(read('vendor/three.min.js'), context);
  vm.runInContext(`const WATER_Y = 0; var land = 5; const heightAt = () => land;
    var inView = true, asked = []; const sphereInView = (...sphere) => { asked.push(sphere); return inView; };
    const document = { createElement: () => ({ getContext: () => ({
      createRadialGradient: () => ({ addColorStop() {} }), fillRect() {},
      drawImage(img) { this.img = img; }, getImageData() { return { data: this.img.data }; },
    }) }) };
    ${read('soft-patches.js')}
    var out = { THREE, SoftPatches };`, context);
  const { THREE, SoftPatches } = context.out;
  const triangles = [];
  const load = (key) => {
    const root = new THREE.Group();
    const mid = [55, 8, -5];
    for (const m of readGlb(new URL(`../assets/sd/${key}.glb`, import.meta.url)).meshes) {
      for (const t of trianglesOf(m)) triangles.push(t);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(Int16Array.from(m.position, (v, i) => Math.round((v - mid[i % 3]) / 32 * 32767)), 3, true));
      geo.setIndex(new THREE.BufferAttribute(Uint32Array.from(m.index), 1));
      const mesh = new THREE.Mesh(geo);
      mesh.position.set(...mid);
      mesh.scale.setScalar(32);
      root.add(mesh);
    }
    return root;
  };
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x000000, 0.6));
  if (fog) scene.fog = new THREE.Fog(0xffffff, ...fog);
  const ground = load('ruins_ground');
  const groundOnly = triangles.slice();
  const stone = load('ruins_stone');
  SoftPatches.make({
    scene, square: SQ, ground, stone, shown: { value: set },
    bodies: { image: { width: 1, height: 1, data: [...light, 255] } },
    settings: { ...fileExtras('ruins_ground').softPatches, strength },
  });
  const sun = new THREE.DirectionalLight(0xffffff, 1);
  const camera = new THREE.PerspectiveCamera();
  const mesh = scene.getObjectByName('soft_patches');
  const a = mesh.geometry.attributes;
  /** One picture, `seconds` after the last: the sun `height` degrees up towards +x, then the bodies; hands back each drawn patch's points. A body with a `who` is remembered from picture to picture. */
  const draw = (bodies, height = 47, seconds = 1 / 60) => {
    sun.position.set(Math.cos(height * Math.PI / 180) * 75, Math.sin(height * Math.PI / 180) * 75, 0);
    camera.position.set(55, 12, 5);
    assert.ok(SoftPatches.begin(camera, sun, seconds), 'made');
    for (const b of bodies) SoftPatches.add(b.x, b.y, b.z, 0.48, 1, b.who);
    SoftPatches.end();
    return Array.from({ length: mesh.geometry.drawRange.count / PATCH_CORNERS }, (_, n) => Array.from({ length: PATCH_POINTS }, (_, i) => {
      const k = n * PATCH_POINTS + i;
      return { x: a.position.getX(k), y: a.position.getY(k), z: a.position.getZ(k), alpha: a.color.getW(k), dark: a.color.getW(k) * (1 - a.color.getX(k)) };
    }));
  };
  /** As draw(), with the land past the square at `height`: below 0 it is a lake's bed. */
  const drawOnLand = (height, bodies) => {
    vm.runInContext(`land = ${height}`, context);
    return draw(bodies);
  };
  const body = (x, z, up = 0) => ({ x, y: drawnAt(triangles, x, z) + up, z });
  return { THREE, SoftPatches, scene, mesh, draw, drawOnLand, body, triangles, groundOnly, view: context };
}
const onGround = once(() => patches());
const middle = (patch) => patch[24];
/** A patch's length (away from the light) and width. */
const sizeOf = (patch) => [Math.hypot(patch[45].x - patch[3].x, patch[45].z - patch[3].z), Math.hypot(patch[27].x - patch[21].x, patch[27].z - patch[21].z)];
/** True where nothing of stone stands within 3 m. */
function openGround(p, x, z) {
  for (let dx = -3; dx <= 3; dx += 0.5) {
    for (let dz = -3; dz <= 3; dz += 0.5) {
      if (drawnAt(p.triangles, x + dx, z + dz) - drawnAt(p.groundOnly, x + dx, z + dz) > 0.001) return false;
    }
  }
  return true;
}

test('Story 168: on flat ground at 0, 3 and 8 lit a patch’s middle is under the body or up to a third of its extra length away from the light', () => {
  const p = onGround();
  const at = p.body(50, 8);
  for (const height of [49, 14, 47]) {
    const [patch] = p.draw([at], height);
    const [long, wide] = sizeOf(patch);
    const away = at.x - middle(patch).x; // the sun stands towards +x
    assert.ok(away >= -1e-6 && away <= (long - wide) / 3 + 1e-6, `at ${height}°: ${away} of ${long - wide} more length`);
    assert.ok(Math.abs(middle(patch).z - at.z) < 1e-4, 'and not to a side');
  }
});

test('Story 168: every point of a patch lies 10 to 14 cm above the drawn ground, also on the steepest slope, and none more than 0.4 m above the feet', () => {
  const p = onGround();
  // the steepest triangle of open ground, well inside the square
  let steepest = { rise: 0 };
  for (const t of p.groundOnly) {
    const x = (t[0] + t[3] + t[6]) / 3, z = (t[2] + t[5] + t[8]) / 3;
    const rise = Math.max(t[1], t[4], t[7]) - Math.min(t[1], t[4], t[7]);
    if (rise > steepest.rise && x > 35 && x < 75 && z > -25 && z < 15 && openGround(p, x, z)) steepest = { x, z, rise };
  }
  assert.ok(steepest.rise > 0.05, `a slope to stand on: ${steepest.rise} m in one metre`);
  for (const [x, z] of [[50, 8], [steepest.x, steepest.z]]) {
    for (const height of [49, 14]) {
      const at = p.body(x, z);
      const [patch] = p.draw([at], height);
      for (const point of patch) {
        const above = point.y - drawnAt(p.groundOnly, point.x, point.z);
        assert.ok(above > 0.1 && above < 0.14, `at ${point.x}, ${point.z}: ${above} above the ground`);
        assert.ok(point.alpha === 0 || point.y - at.y <= 0.4, `${point.y - at.y} above the feet`);
      }
    }
  }
});

test('Story 168: beside the standing column at (60, -3) a patch never climbs it', () => {
  const p = onGround();
  for (const [x, z] of [[58.8, -3], [61.2, -3], [60, -1.8], [60, -4.2]]) {
    const at = { x, y: drawnAt(p.groundOnly, x, z), z };
    const [patch] = p.draw([at], 14);
    // the unseen points too: one high on the wall would pull its neighbours' darkness up with it
    for (const point of patch) assert.ok(point.y - at.y <= 0.4, `at ${point.x}, ${point.z}: ${point.y - at.y} above the feet`);
  }
});

test('Story 168: someone standing on a stone has a flat patch 7 cm above its top that ends at the stone’s edge', () => {
  const p = onGround();
  const at = p.body(56.11, -2.21); // on the fallen column
  assert.ok(at.y - drawnAt(p.groundOnly, at.x, at.z) > 0.8, 'he stands high up on it');
  const [patch] = p.draw([at]);
  assert.ok(Math.abs(middle(patch).y - at.y - 0.07) < 0.05 && middle(patch).alpha > 0, `${middle(patch).y - at.y} above his feet`);
  // clearly past it: nothing high within the 12.5 cm between two kept heights
  const past = patch.filter((point) => [-0.13, 0, 0.13].every((dx) => [-0.13, 0, 0.13].every((dz) => drawnAt(p.triangles, point.x + dx, point.z + dz) < at.y - 0.4)));
  assert.ok(past.length > 0, `${past.length} points past the column’s edge`);
  for (const point of past) assert.equal(point.alpha, 0, `nothing draped down the side at ${point.x}, ${point.z}`);
  for (const point of patch) assert.ok(point.alpha === 0 || Math.abs(point.y - at.y - 0.07) <= 0.3, `flat: ${point.y - at.y}`);
});

test('Story 168: along the top of the fallen column a patch never drops into the crack where two broken lengths meet', () => {
  const p = onGround();
  const lying = fileExtras('ruins_stone').solids.filter(([x, z, r]) => r <= 0.75 && x > 54 && x < 58.3 && z > -4.6 && z < 0.6);
  const topOf = (x, z) => Math.max(...lying.filter(([a, b, r]) => Math.hypot(a - x, b - z) <= r).map((c) => c[3])); // what holds him
  const [from, to] = [[57.53, -0.46], [55.17, -3.37]];
  const long = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const [ux, uz] = [(to[0] - from[0]) / long, (to[1] - from[1]) / long];
  for (const side of [-0.3, 0, 0.3]) {
    for (let d = 0; d <= long; d += 0.03) {
      const [x, z] = [from[0] + ux * d - uz * side, from[1] + uz * d + ux * side];
      const y = topOf(x, z);
      const [patch] = p.draw([{ x, y, z }]);
      assert.ok(middle(patch).alpha > 0.5 && middle(patch).y > y - 0.15, `${d.toFixed(2)} m along, ${side} m aside: ${(middle(patch).y - y).toFixed(2)} m from his feet`);
    }
  }
});

test('Story 168: over bare ground between stones a patch is held up only in a gap at most three kept heights wide, never at a point alone in a wider one', () => {
  const p = onGround();
  const inside = (triangles) => triangles.filter(([ax, , az, bx, , bz, cx, , cz]) => Math.max(ax, bx, cx) > 52 && Math.min(ax, bx, cx) < 60 && Math.max(az, bz, cz) > -7 && Math.min(az, bz, cz) < 3);
  const [all, bare] = [inside(p.triangles), inside(p.groundOnly)];
  const kept = 1 / 8; // patches keep eight heights a metre
  let held = 0;
  for (let x = 53; x <= 59; x += kept) {
    for (let z = -6; z <= 2; z += kept) {
      const low = drawnAt(bare, x, z);
      const [patch] = p.draw([{ x, y: low + 1.3, z }], 90); // straight under the light, so its middle is here
      const at = middle(patch).y - 0.07;
      if (at < low + 0.3 || drawnAt(all, x, z) > at - 0.1) continue; // on the ground, or on a stone that is there
      held++;
      const stoneWithin = (dx, dz) => [1, 2, 3].find((i) => drawnAt(all, x + dx * i * kept, z + dz * i * kept) > at - 0.01) || Infinity;
      const gap = Math.min(stoneWithin(1, 0) + stoneWithin(-1, 0), stoneWithin(0, 1) + stoneWithin(0, -1)) - 1;
      assert.ok(gap <= 3, `held ${(at - low).toFixed(2)} m up at ${x}, ${z}, where no crack that narrow is`);
    }
  }
  assert.ok(held > 0, 'the cracks are filled');
});

test('Story 168: when somebody leaps along the side of the fallen column the patch fades from one surface to the other, and never jumps', () => {
  const p = onGround();
  const seen = ([patch]) => (patch ? middle(patch) : { y: NaN, alpha: 0 }); // how high it lies and how strong it is in the middle
  // from picture to picture
  const leap = (who) => Array.from({ length: 30 }, (_, i) => {
    const [x, z] = [54.9 + i * 0.06, -4.6 + i * 0.055];
    return seen(p.draw([{ x, y: drawnAt(p.groundOnly, x, z) + 1.3, z, who }], 90));
  });
  const jumps = (pictures) => pictures.slice(1).filter((now, i) => Math.abs(now.y - pictures[i].y) > 0.3 && Math.max(now.alpha, pictures[i].alpha) > 0.2).length;
  assert.ok(jumps(leap()) >= 3, 'this way crosses the jagged side of the kept heights again and again');
  assert.equal(jumps(leap({})), 0);

  // stepping off the column for good: on the ground, at its full strength, within a third of a second
  const who = {};
  const [on, off] = [[56.11, -2.21], [58, -5]];
  const stand = ([x, z]) => seen(p.draw([{ ...p.body(x, z), who }]));
  const top = stand(on);
  let ground;
  for (let i = 0; i < 20; i++) ground = stand(off);
  assert.ok(top.alpha > 0.9 && ground.alpha > 0.9 && ground.y < top.y - 0.9, `${top.y} at ${top.alpha}, then ${ground.y} at ${ground.alpha}`);
});

test('Story 168: a patch’s fade takes as long at 20 pictures a second as at 60, never starts on a slope, and starts afresh for somebody who was out of view', () => {
  const p = patches(); // its own: the land changes
  const [column, grass] = [[56.11, -2.21], [58, -5]];
  const strengths = (who, [x, z], count, rate = 60) => Array.from({ length: count }, () => {
    const [patch] = p.draw([{ ...p.body(x, z), who }], 47, 1 / rate);
    return patch ? middle(patch).alpha : 0;
  });

  for (const rate of [20, 60]) {
    const who = {};
    strengths(who, column, 1, rate);
    const took = (strengths(who, grass, rate, rate).findIndex((alpha) => alpha > 0.9) + 1) / rate;
    assert.ok(Math.abs(took - 0.2) < 0.03, `a tenth of a second out and a tenth in, at ${rate} a second: ${took} s`);
  }

  const walker = {};
  for (let i = 0; i < 20; i++) {
    const y = 5 + Math.abs(i - 10) * 0.25; // down and up again, 0.25 m from picture to picture
    const [patch] = p.drawOnLand(y, [{ x: 85, y, z: 8, who: walker }]);
    assert.ok(patch && middle(patch).alpha > 0.9, `at full strength in picture ${i}`);
  }

  const who = {};
  strengths(who, column, 1);
  for (let i = 0; i < 3; i++) p.draw([]);
  const back = strengths(who, grass, 7);
  assert.ok(back[0] > 0 && back[6] > 0.9, `on the new ground from the first picture on: ${back}`);
});

test('Story 168: a patch has its full strength up to 0.1 m off the ground, less at 1.8 m and is gone at 3.5 m', () => {
  const p = onGround();
  const at = (up) => p.draw([p.body(50, 8, up)]);
  const full = middle(at(0)[0]).alpha;
  assert.ok(full > 0.9, `${full}`);
  assert.ok(Math.abs(middle(at(0.1)[0]).alpha - full) < 0.005, 'full at 0.1 m');
  const half = middle(at(1.8)[0]).alpha;
  assert.ok(half > 0.2 && half < 0.8, `less at 1.8 m: ${half}`);
  assert.ok(middle(at(3.3)[0]).alpha < half, 'less still higher up');
  assert.equal(at(3.5).length, 0, 'gone at 3.5 m');
});

test('Story 168: at the lowest light a patch is 2.5 times as long as wide, no more', () => {
  const p = onGround();
  const [long, wide] = sizeOf(p.draw([p.body(50, 8)], 1)[0]);
  assert.ok(Math.abs(long / wide - 2.5) < 0.001, `${long / wide}`);
  assert.ok(Math.abs(wide - 0.96) < 0.001, `as wide as the body: ${wide}`);
});

test('Story 168: where a stored shadow takes the light a patch is under half as strong as in the sun, in the set that shows', () => {
  const dark = (light) => {
    const p = patches({ light });
    return middle(p.draw([p.body(50, 8)])[0]).dark;
  };
  const sunlit = dark([0, 0, 255]); // shaded only in the two sets that don't show
  const shaded = dark([255, 255, 0]);
  assert.ok(shaded > 0 && shaded < sunlit / 2, `${shaded} in shadow, ${sunlit} in the sun`);
});

test('Story 168: a patch takes as much of a full shadow as the ground file’s strength says', () => {
  const leaves = (strength) => {
    const p = patches({ strength });
    const { dark, alpha } = middle(p.draw([p.body(50, 8)])[0]);
    return 1 - dark / alpha;
  };
  assert.ok(Math.abs(leaves(0.25) / leaves(0.5) - 1.5) < 0.001, 'three quarters of the light against half');
});

test('Story 168: a patch fades with its distance as the fog hides the ground, and is gone where the fog is full', () => {
  const far = Math.hypot(50 - 55, 8 - 5); // from the camera in draw()
  const at = (fog) => { const p = patches({ fog }); return p.draw([p.body(50, 8)]); };
  const full = middle(at([far + 1, far + 9])[0]).alpha;
  assert.ok(Math.abs(middle(at([0, far * 2])[0]).alpha - full / 2) < 0.005, 'half as strong halfway into the fog');
  assert.equal(at([0, far]).length, 0, 'none where the fog is full');
});

test('Story 168: with more bodies than patches the first 32 have one, all in one mesh, and no mesh or buffer is made from picture to picture', () => {
  const p = onGround();
  const bodies = Array.from({ length: 40 }, (_, i) => p.body(40 + i * 0.5, 8));
  const [positions, colours] = [p.mesh.geometry.attributes.position.array, p.mesh.geometry.attributes.color.array];
  const things = p.scene.children.length;
  let drawn;
  for (let i = 0; i < 5; i++) drawn = p.draw(bodies);
  assert.equal(drawn.length, 32);
  for (const [i, patch] of drawn.entries()) assert.ok(Math.abs(middle(patch).x - bodies[i].x) < 0.3, `patch ${i} is body ${i}’s`);
  assert.equal(p.scene.children.length, things, 'no new mesh');
  assert.ok(p.mesh.geometry.attributes.position.array === positions && p.mesh.geometry.attributes.color.array === colours, 'the same buffers');
  assert.equal(p.draw([]).length, 0, 'and none are left when there is nobody');
});

test('Story 168: someone in water has no patch, and one on the land past the square has', () => {
  const p = patches();
  assert.equal(p.drawOnLand(-0.35, [{ x: 90, y: 0, z: 0 }]).length, 0, 'none in water');
  assert.equal(p.drawOnLand(5, [{ x: 90, y: 5, z: 0 }]).length, 1, 'one on dry land');
});

test('Story 168: a body the camera does not see gets no patch, and the ball it is asked about holds the whole patch', () => {
  const p = patches();
  for (const height of [47, 1]) { // at 1 degree a patch is at its longest
    for (const up of [0, 3.4]) {
      p.view.asked.length = 0;
      const [patch] = p.draw([p.body(50, 8, up)], height);
      const [[x, y, z, r]] = p.view.asked;
      for (const point of patch) assert.ok(Math.hypot(point.x - x, point.y - y, point.z - z) <= r, `${point.x}, ${point.y}, ${point.z} is outside`);
    }
  }
  p.view.inView = false;
  assert.equal(p.draw([p.body(50, 8)]).length, 0);
});

test('Story 168: while Wish bobs over the fallen column its patch stays on the stone, and never blinks down to the ground', () => {
  const h = loadCorner();
  h.boot();
  h.begin();
  for (const key of ['updateGlooms', 'updateWild', 'updateFollowers', 'updateCocoons', 'updateWish']) h.sandbox[key] = () => {};
  const [x, z] = [56.11, -2.21];
  const top = drawnAt(readGlb(new URL('../assets/sd/ruins_stone.glb', import.meta.url)).meshes.flatMap(trianglesOf), x, z);
  const { position, color } = objects(h).find((o) => o.name === 'soft_patches').geometry.attributes;
  const his = PATCH_POINTS + 24; // the middle of the second patch: the hero has the first
  // as updateWish holds it: 1.45 m above the feet of a hero on the grass beside the column, 0.22 m up and down
  for (const bob of [-0.22, -0.11, 0, 0.11, 0.22]) {
    h.dbg.wish.mesh.position.set(x, h.sandbox.heightAt(55.4, -0.7) + 1.45 + bob, z);
    h.frames(20); // long enough to have moved to the ground, if that were its place
    assert.ok(Math.abs(position.getX(his) - x) < 0.2 && Math.abs(position.getZ(his) - z) < 0.2, 'this is Wish’s');
    assert.ok(Math.abs(position.getY(his) - top - 0.07) < 0.05, `${bob} m: ${(position.getY(his) - top).toFixed(2)} m from the column’s top`);
    assert.ok(color.array[his * 4 + 3] > 0.2, `${bob} m: it shows`);
  }
});

test('Story 168: at #ruins the hero, each friend, each wild animal, Wish, each Gloom and each cocoon has one patch, and whoever is hidden or gone has none', () => {
  const h = loadCorner();
  h.boot();
  h.begin();
  const { dbg } = h;
  for (const key of ['updateGlooms', 'updateWild', 'updateFollowers', 'updateCocoons', 'updateWish']) h.sandbox[key] = () => {};
  dbg.addFollower(dbg.P.x + 1, dbg.P.y, dbg.P.z, null, dbg.Animals.RARE_SPECIES[0]);
  dbg.spawnWild();
  dbg.spawnGloom();
  dbg.spawnCocoon();
  inGame(h, '(() => { const add = SoftPatches.add; SoftPatches.add = (x, y, z, r, s, who) => { globalThis.__bodies.push([x, z, r, s, who]); add(x, y, z, r, s, who); }; })()');
  const picture = () => { h.sandbox.__bodies = []; h.frames(1); return Array.from(h.sandbox.__bodies, (b) => Array.from(b)); };
  const everyone = () => [dbg.wish, ...dbg.glooms, ...dbg.wild, ...dbg.cocoons, ...dbg.followers];
  const places = (bodies) => bodies.map(([x, z]) => `${x},${z}`).sort();
  const his = () => `${dbg.P.x},${dbg.P.z}`;
  const spot = ({ mesh }) => `${mesh.position.x},${mesh.position.z}`;

  let bodies = picture();
  assert.ok(dbg.glooms.length && dbg.wild.length && dbg.cocoons.length && dbg.followers.length, 'one of each at least');
  assert.deepEqual(places(bodies), [his(), ...everyone().map(spot)].sort());
  assert.equal(bodies[0][2], 0.48, 'the hero first');
  assert.deepEqual(bodies[1].slice(2, 4), [0.3, 0.85], 'then Wish');
  const who = bodies.map((b) => b[4]);
  assert.ok(who.every(Boolean) && new Set(who).size === who.length, 'each is remembered as itself');
  assert.ok(picture().every((b, i) => b[4] === who[i]), 'and is the same one in the next picture');
  for (const [, , r] of bodies) assert.ok(r >= 0.3 && r <= 1.3, `radius ${r}`);

  const [hidden] = dbg.wild;
  hidden.mesh.visible = false;
  dbg.cocoons.length = 0;
  dbg.player.visible = false; // first person
  bodies = picture();
  assert.deepEqual(places(bodies), everyone().filter((e) => e !== hidden).map(spot).sort());
});

test('Story 168: a packed model that is turned, moved and drawn larger is measured in its own size, without its glows and the body it wore before', () => {
  const { THREE, SoftPatches } = onGround();
  const root = new THREE.Group();
  const geo = new THREE.BufferGeometry();
  // 1 m wide and 3 m long, as whole numbers with the size in the node
  geo.setAttribute('position', new THREE.BufferAttribute(Int16Array.from([-8192, 0, -24576, 8192, 0, 24576, 0, 8192, 0]), 3, true));
  const part = new THREE.Mesh(geo, new THREE.MeshStandardMaterial());
  part.scale.setScalar(2);
  const glow = new THREE.Mesh(new THREE.BoxGeometry(20, 20, 20), new THREE.MeshBasicMaterial({ transparent: true }));
  // the body it wore until its model arrived
  const before = new THREE.Group();
  before.add(new THREE.Mesh(new THREE.BoxGeometry(9, 9, 9), new THREE.MeshStandardMaterial()));
  before.visible = false;
  root.add(part, glow, before);
  root.position.set(50, 5, 8);
  root.rotation.y = 1.1;
  root.scale.setScalar(1.5);
  const half = SoftPatches.halfWidth(root);
  assert.ok(Math.abs(half - 1) < 0.001, `mean of 0.5 and 1.5 m: ${half}`);
});

test('Story 168: an animal’s patch is as wide as it is drawn, inside 0.3 to 0.8 m', () => {
  const h = loadCorner();
  h.boot();
  const { THREE } = h.sandbox;
  for (const [wide, size, want] of [[1, 1, 0.5], [1, 1.4, 0.7], [0.4, 1, 0.3], [8, 1, 0.8]]) {
    const mesh = new THREE.Group();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-wide / 2, 0, -wide / 2, wide / 2, 0, wide / 2, 0, 1, 0]), 3));
    const part = new THREE.Mesh(geo, { transparent: false });
    part.isMesh = true;
    mesh.add(part);
    mesh.scale.set(size, size, size);
    h.sandbox.__mesh = mesh;
    const got = inGame(h, 'patchRadius(__mesh, PATCH_ANIMAL_M)');
    assert.ok(Math.abs(got - want) < 1e-6, `${wide} m wide at size ${size}: ${got}`);
  }
});

test('Story 168: at #ruins-today, #timing, the normal game and a corner that did not load there are no patches', () => {
  for (const [hash, answer, lines = 0] of [['#ruins-today'], ['#timing'], [''], ['#ruins', () => 'error', 1]]) {
    const h = loadCorner({ hash, answer });
    h.boot();
    h.begin();
    assert.ok(!objects(h).some((o) => o.name === 'soft_patches'), hash);
    assert.equal(h.said().length, lines, h.said().join(' | '));
  }
});

test('Story 168: when soft-patches.js could not be fetched the corner still gets its shaders ready before Begin, and nobody has a patch', () => {
  const boot = (patchesFile) => {
    const h = loadCorner({ patchesFile });
    let ready = 0;
    h.dbg.renderer.compile = () => { ready++; };
    h.boot();
    h.begin();
    assert.deepEqual(h.said(), []);
    return { ready, patches: objects(h).filter((o) => o.name === 'soft_patches').length };
  };
  const [whole, without] = [boot(true), boot(false)];
  assert.equal(whole.patches, 1);
  assert.equal(without.patches, 0);
  assert.ok(whole.ready > 10 && without.ready === whole.ready - 1, `all but the patches: ${without.ready} of ${whole.ready}`);
});
