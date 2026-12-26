import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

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
    }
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
      this.frustumCulled = false; // as in r128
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
  class Sphere {
    constructor(center, radius) { this.center = center; this.radius = radius; }
  }
  class Frustum {
    setFromProjectionMatrix() { return this; }
    intersectsSphere() { return true; }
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
    Points,
    LineSegments,
    Sprite,
    PointLight,
    HemisphereLight,
    AmbientLight,
    DirectionalLight,
    PerspectiveCamera,
    Sphere,
    Frustum,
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
      remove: () => { el.removed = true; },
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
      children: [],
      appendChild(child) { this.children.push(child); },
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
      if (tag !== 'canvas') return { tagName: tag, style: {}, setAttribute(name, value) { this[name] = value; } };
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

const PLACES_CODE = fs.readFileSync(new URL('../places.js', import.meta.url), 'utf8');

// The real land check, from world.js's maths-only half: no textures and no scene, so starts stay quick.
const LAND = { Math, Map, Set, Array, Float32Array, Uint16Array, console, __WORLD_MATH_ONLY__: true };
vm.runInNewContext(
  ['../regions.js', '../world.js'].map((f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n') +
  '\nthis.check = validatePlaceTerrain; this.groundIn = groundIn;', LAND);

// placesCode: the places.js source to run, or null for a page where it did not load.
// errors: give an array to collect console.error lines instead of printing them.
// A start that game.js stops by throwing comes back as `stop`, only when expectStop is set.
function loadGameHarness({ hash = '', fullWorld = false, userAgent = '', gpuRenderer = '', placesCode = PLACES_CODE, errors = null, expectStop = false } = {}) {
  const THREE = makeMockThree();
  const doc = makeMockDocument({ withCanvas: fullWorld || expectStop, gpuRenderer });
  doc._gpuRenderer = gpuRenderer;
  doc.getElementById('overlay').classList.add('booting'); // as in index.html: it hides Begin
  const rafQueue = [];

  const audioCode = fs.readFileSync(new URL('../audio.js', import.meta.url), 'utf8');
  const texturesCode = fullWorld ? fs.readFileSync(new URL('../textures.js', import.meta.url), 'utf8') : null;
  const shadersCode = fullWorld ? fs.readFileSync(new URL('../shaders.js', import.meta.url), 'utf8') : null;
  const envCode = fs.readFileSync(new URL('../env.js', import.meta.url), 'utf8');
  const regionsCode = fs.readFileSync(new URL('../regions.js', import.meta.url), 'utf8');
  const musicKeysCode = fs.readFileSync(new URL('../music-keys.js', import.meta.url), 'utf8');
  const worldDefCode = fs.readFileSync(new URL('../worlddef.js', import.meta.url), 'utf8');
  const hubCode = fs.readFileSync(new URL('../hub.js', import.meta.url), 'utf8');
  const placeCodes = [musicKeysCode, worldDefCode, placesCode ?? '', hubCode];
  const worldCode = fullWorld ? fs.readFileSync(new URL('../world.js', import.meta.url), 'utf8') : null;
  const sunlitCode = fullWorld ? fs.readFileSync(new URL('../sunlit-ruins.js', import.meta.url), 'utf8') : null;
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
  let activated = null;
  const mockScene = fullWorld ? null : new THREE.Scene();
  const mockCamera = fullWorld ? null : new THREE.PerspectiveCamera();
  const mockRenderer = fullWorld ? null : new THREE.WebGLRenderer();

  const sandbox = {
    Math,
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
    console: errors ? { ...console, error: (...a) => errors.push(a.join(' ')) } : console,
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
      ON_ISLAND: false,
      DAY_SKY_MAX_LIT: 8,
      heightAt: () => 2.0,
      validatePlaceTerrain: LAND.check,
      groundIn: LAND.groundIn,
      activatePlace: (terrain) => { activated = terrain; },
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

  const chunksToRun = fullWorld
    ? [
      audioCode, texturesCode, shadersCode, envCode, regionsCode, ...placeCodes, worldCode, sunlitCode,
      modelsCode, rigCode, physicsCode, animalsCode, enemiesCode, flowCode, transitionsCode, gameCode,
    ]
    : [
      audioCode, envCode, regionsCode, ...placeCodes,
      'var worldLandmarks = Regions.buildWorldLandmarks(scene, heightAt, terrainNormalAt, Textures);',
      modelsCode, rigCode, physicsCode, animalsCode, enemiesCode, flowCode, transitionsCode, gameCode,
    ];

  try {
    // A vm global is looked up through the sandbox object each time; a const is not, and the texture noise uses Math millions of times.
    vm.runInNewContext('const Math = globalThis.Math;\n' + chunksToRun.join('\n'), sandbox);
  } catch (stop) {
    if (!expectStop) throw stop;
    return { doc, rafQueue, stop };
  }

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
    getActivated: () => activated,
    setColliders: (c) => { colliders = c; },
    getQualityState: () => (fullWorld ? dbg.getQuality() : quality),
    getSkyProgress: () => skyProgress,
  };
}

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
    'vendor/three.min.js',
    'vendor/GLTFLoader.js',
    'vendor/SkeletonUtils.js',
    'music-keys.js',
    'audio.js',
    'textures.js',
    'shaders.js',
    'env.js',
    'regions.js',
    'worlddef.js',
    'places.js',
    'hub.js',
    'world.js',
    'sunlit-ruins.js',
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

// ---- Story 130: the game checks its places when it starts ----

const HUB_IN_THE_SEA = PLACES_CODE + '\nPLACES[0].terrain.spawn = { x: 140, z: 0 };';
// Sunlit Ruins given everything a built world needs, with its spawn in the sea.
const BUILT_WORLD_IN_THE_SEA = PLACES_CODE + `
Object.assign(PLACES[1], {
  built: true,
  totems: { total: 8 },
  ambience: {},
  terrain: { generator: 'archipelago-v1', spawn: { x: 140, z: 0 }, landmarks: [{ id: 'first-stone', x: 39, z: -3.1, clear: 3 }] },
});`;

// Address '#test' is the development build; any other address is the shipped one.
function startPage(placesCode, opts = {}) {
  const errors = [];
  const game = loadGameHarness({ placesCode, errors, expectStop: true, ...opts });
  const alerts = game.doc.body.children.filter((c) => c.role === 'alert');
  return { ...game, errors, alerts };
}

function assertStoppedWithReloadLine({ stop, alerts, errors, doc, rafQueue }) {
  assert.ok(stop, 'game.js stopped');
  assert.doesNotMatch(stop.message, /spawn|terrain|bogus/, 'the throw names no field');
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].textContent, 'Could not load the game. Please reload the page.');
  assert.match(alerts[0].style.cssText, /position:fixed.*z-index:2147483647/);
  assert.equal(doc.getElementById('bootNote').removed, true, 'Waking the sky is gone');
  assert.equal(doc.getElementById('overlay').classList.contains('booting'), true, 'Begin stays hidden');
  assert.equal(doc.getElementById('playBtn').getListeners('click').length, 0, 'Begin cannot start');
  assert.equal(rafQueue.length, 0, 'no frame loop, so no world is shown');
  assert.equal(errors.length, 1, errors.join('\n'));
}

test('shipped records: the page starts with no console error and no reload line', () => {
  const run = startPage(PLACES_CODE, { fullWorld: true });

  assert.equal(run.stop, undefined);
  assert.deepEqual(run.errors, []);
  assert.equal(run.alerts.length, 0);
  assert.notEqual(run.doc.getElementById('bootNote').removed, true);
  assert.ok(run.rafQueue.length > 0, 'the frame loop started');
  // Story 034: the start check drops nothing that ships.
  assert.equal(vm.runInContext('hubGates.length', run.sandbox), 1);
  assert.equal(run.dbg.getNearbyColliders(0, 0, 200, []).length, 90);
});

// Story 030, note "Switched on at start": the hub's terrain is active once game.js has started.
test('Story 030 start: after game.js starts, all 90 hub shapes are found', () => {
  const { dbg } = loadGameHarness({ fullWorld: true });
  const found = dbg.getNearbyColliders(0, 0, 200, []);
  const shapes = vm.runInNewContext(PLACES_CODE + '\nPLACES[0].terrain.landmarks', {})
    .flatMap((l) => l.colliders.map((c) => [l.x + c.dx, l.z + c.dz, c.r]));
  assert.equal(shapes.length, 90);
  for (const [x, z, r] of shapes) {
    assert.ok(found.some((c) => Math.abs(c.x - x) < 1e-6 && Math.abs(c.z - z) < 1e-6 && c.r === r), 'missing shape at ' + x + ', ' + z);
  }
});

test('Story 030 start: game.js activates the terrain of the hub record that boot returned, not the PLACES global', () => {
  const marked = PLACES_CODE + `
const realBoot = WorldDef.boot;
WorldDef.boot = (records, opts) => {
  const r = realBoot(records, opts);
  return { ...r, records: r.records.map((x) => (x.kind === 'hub' ? { ...x, terrain: { ...x.terrain, fromBoot: true } } : x)) };
};`;
  const { getActivated } = loadGameHarness({ placesCode: marked });
  assert.equal(getActivated()?.fromBoot, true);
});

test('index.html hides Begin until the game is ready', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /<div id="overlay" class="booting">/);
  assert.match(html, /#overlay\.booting #playBtn,[^{}]*\{\s*display: none;/);
});

test('hub spawn in the sea, shipped: one reload line, one log line naming terrain.spawn, nothing else starts', () => {
  const run = startPage(HUB_IN_THE_SEA);

  assertStoppedWithReloadLine(run);
  assert.match(run.errors[0], /hub terrain\.spawn: .*not dry/);
});

test('hub spawn in the sea, development build: the start throws naming terrain.spawn', () => {
  const run = startPage(HUB_IN_THE_SEA, { hash: '#test' });

  assert.match(run.stop.message, /hub terrain\.spawn/);
  assert.equal(run.alerts.length, 0);
  assert.equal(run.rafQueue.length, 0);
});

test('built world spawn in the sea, shipped: one log line naming terrain.spawn and the hub still loads', () => {
  const run = startPage(BUILT_WORLD_IN_THE_SEA);

  assert.equal(run.stop, undefined);
  assert.equal(run.alerts.length, 0);
  assert.equal(run.errors.length, 1, run.errors.join('\n'));
  assert.match(run.errors[0], /"sunlit-ruins": sunlit-ruins terrain\.spawn: .*not dry/);
  assert.equal(vm.runInContext('hubGates[0].state', run.sandbox), 'comingSoon', 'it counts as not built');
});

test('built world spawn in the sea, development build: the start throws naming terrain.spawn', () => {
  const run = startPage(BUILT_WORLD_IN_THE_SEA, { hash: '#test' });

  assert.match(run.stop.message, /sunlit-ruins terrain\.spawn/);
});

test('a record fault and a land fault on the hub: one reload line and one log line naming both', () => {
  const run = startPage(HUB_IN_THE_SEA + '\nPLACES[0].bogus = 1;');

  assertStoppedWithReloadLine(run);
  assert.match(run.errors[0], /hub bogus: .*hub terrain\.spawn: /);
});

test('places.js missing or blocked, shipped: the reload line shows instead of a blank page', () => {
  const run = startPage(null);

  assertStoppedWithReloadLine(run);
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

test('Mobile touch joystick & action buttons prevent zoom, survive 360 turns & multi-touch, and apply console speed curve', () => {
  const { dbg, doc, win, rafQueue } = loadGameHarness({ hash: '#test' });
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

  const joyTouchStartListeners = joyBase.getListeners('touchstart');
  assert.ok(joyTouchStartListeners.length > 0, '#touchJoyBase must register direct touchstart listener');
  assert.equal(joyTouchStartListeners[0].opts && joyTouchStartListeners[0].opts.passive, false, 'joystick touchstart must be { passive: false }');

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

  // Start joystick touch (center of rect {left:20, top:400, width:120, height:120} is (80, 460), joyMaxR = 50.4)
  let joyStartPrevented = false;
  joyBase.dispatchEvent({
    type: 'touchstart',
    touches: [{ identifier: 10, clientX: 80, clientY: 460 }],
    changedTouches: [{ identifier: 10, clientX: 80, clientY: 460 }],
    preventDefault() { joyStartPrevented = true; },
    stopPropagation() {},
  });
  assert.equal(joyStartPrevented, true);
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

  // Pointer events with pointerType === 'touch' must be ignored so they never conflict with touch* handlers
  joyBase.dispatchEvent({
    type: 'pointerdown',
    pointerType: 'touch',
    pointerId: 55,
    clientX: 80,
    clientY: 380,
    preventDefault() {},
    stopPropagation() {},
  });
  assert.equal(joyBase.classList.contains('active'), false, 'pointerdown with pointerType==="touch" must be ignored');

  // Desktop mouse pointerdown still works for non-touch testing!
  joyBase.dispatchEvent({
    type: 'pointerdown',
    pointerType: 'mouse',
    pointerId: 1,
    clientX: 80,
    clientY: 380,
    preventDefault() {},
    stopPropagation() {},
  });
  assert.equal(joyBase.classList.contains('active'), true, 'pointerdown with pointerType==="mouse" must still work');
  win.dispatchEvent({ type: 'pointerup', pointerType: 'mouse', pointerId: 1 });
  assert.equal(joyBase.classList.contains('active'), false);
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
  assert.ok(dbg.getTotem() === null, 'the lit totem is gone'); // assert.equal would print the whole scene on a failure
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

// Story 066: the hub's gates in the real loop. Top-level consts of game.js are read inside its own context.
function gateHarness(opts = {}) {
  const h = loadGameHarness({ hash: '#test', ...opts });
  const { failedWorlds, hubGates, HubGates, camera } = vm.runInContext('({ failedWorlds, hubGates, HubGates, camera })', h.sandbox);
  let t = 1000;
  const frame = (sec = 1 / 60) => h.rafQueue[h.rafQueue.length - 1](t += sec * 1000);
  frame(); // the first frame sets the clock
  return { ...h, frame, failedWorlds, camera, gate: hubGates[0], rest: () => HubGates.rests()['sunlit-ruins'] };
}

test('Story 066: the game loop runs the rest clock and shows the gate, and holds it while dead or hidden', () => {
  const { dbg, doc, frame, failedWorlds, gate, rest } = gateHarness();
  assert.equal(gate.state, 'comingSoon');
  failedWorlds.add('sunlit-ruins');
  for (let i = 0; i < 30; i++) frame(1);
  assert.equal(gate.state, 'resting');
  assert.ok(Math.abs(rest() - 30) < 1e-6, `rest ${rest()}`);
  dbg.P.dead = true;
  frame(1);
  dbg.P.dead = false;
  doc.hidden = true;
  frame(1);
  doc.hidden = false;
  assert.ok(Math.abs(rest() - 30) < 1e-6, `held at ${rest()}`);
  for (let i = 0; i < 31; i++) frame(1);
  assert.equal(gate.state, 'comingSoon', 'the rest ends by itself');
});

test('Story 066: the gate shows the records the start check returned, not the PLACES global', () => {
  // A world that fails the check is marked not built only in the returned records.
  const { gate } = gateHarness({ placesCode: PLACES_CODE + `
const realBoot = WorldDef.boot;
WorldDef.boot = (records, opts) => {
  const r = realBoot(records, opts);
  return { ...r, records: r.records.map((x) => (x.id === 'sunlit-ruins' ? { ...x, built: true, totems: { total: 8 } } : x)) };
};` });
  assert.equal(gate.state, 'open');
});

test('Story 066: the game loop hides the closed door while it stands between the camera and the player', () => {
  const { dbg, frame, camera, gate } = gateHarness();
  const { P } = dbg;
  assert.equal(gate.leaves[0].visible, true);
  const dx = camera.position.x - P.x;
  const dz = camera.position.z - P.z;
  P.x = gate.group.position.x - dx / 2; // the gate half way between the two
  P.z = gate.group.position.z - dz / 2;
  camera.position.x = P.x + dx;
  camera.position.z = P.z + dz;
  frame();
  assert.equal(gate.leaves[0].visible, false);
  P.x += dx; // the player on the camera's side
  P.z += dz;
  camera.position.x += dx;
  camera.position.z += dz;
  frame();
  assert.equal(gate.leaves[0].visible, true);
});

test('Story 067: walking up to the gate puts its words in the spoken area once, and leaving empties it', () => {
  const { dbg, doc, frame, gate } = gateHarness();
  const { P } = dbg;
  const writes = [];
  Object.defineProperty(doc.getElementById('gateInfo'), 'textContent', {
    set: (v) => writes.push(v),
    get: () => writes.at(-1) ?? '',
  });
  const stand = (metres) => { // in front of the door
    P.x = gate.group.position.x + Math.sin(gate.group.rotation.y) * metres;
    P.z = gate.group.position.z + Math.cos(gate.group.rotation.y) * metres;
    for (let i = 0; i < 10; i++) frame();
  };
  stand(12);
  assert.deepEqual(writes, []);
  stand(3);
  assert.deepEqual(writes, ['Sunlit Ruins. Not ready yet.']);
  stand(12);
  stand(3);
  assert.deepEqual(writes, ['Sunlit Ruins. Not ready yet.', '', 'Sunlit Ruins. Not ready yet.']);
});

test('Story 067: index.html has the polite spoken area the game writes to', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /<div id="gateInfo" aria-live="polite"><\/div>/);
  const [css] = html.match(/#gateInfo \{[^}]*\}/);
  assert.match(css, /clip-path/);
  assert.doesNotMatch(css, /display|visibility/, 'screen readers skip a hidden area');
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
  assert.ok(dbg.getTotem() === null, 'nothing is compiled before the models settle');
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
  assert.ok(dbg.getTotem() === totem, 'the same totem');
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
  assert.ok(dbg.getTotem() === null, 'no totem yet');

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

// ---------- Story 034: gates are only placed where a child can walk to them ----------

const SHIPPED_HUB = vm.runInNewContext(PLACES_CODE + '\nPLACES[0]', {});
const gateCount = (run) => vm.runInContext('hubGates.length', run.sandbox);
const BAD_SPOKES = {
  '1-point': 'PLACES[0].gates[0].spoke = [[26.6, 2.3]];',
  missing: 'delete PLACES[0].gates[0].spoke;',
};
// No ground within 40 m of the shipped spawn is wet, so the hub is anchored where x = 36 is sea.
const GATE_IN_THE_SEA = 'PLACES[0].terrain.anchor = { x: 105, z: 0 }; PLACES[0].gates[0].x = 36; PLACES[0].gates[0].z = 2.5;';
// Sunlit Ruins given everything a built world needs, on dry land.
const BUILT_RUINS = PLACES_CODE + `
Object.assign(PLACES[1], {
  built: true,
  totems: { total: 8 },
  ambience: {},
  terrain: { generator: 'archipelago-v1', spawn: { x: 0, z: 2.5 }, landmarks: [{ id: 'first-stone', x: 39, z: -3.1, clear: 3 }] },
});
`;

function assertGateDropped(run, reason) {
  assert.equal(run.stop, undefined);
  assert.equal(run.alerts.length, 0);
  assert.equal(run.errors.length, 1, run.errors.join('\n'));
  assert.match(run.errors[0], reason);
  assert.equal(gateCount(run), 0);
}

test('Story 034 start: a 1-point spoke drops the gate and leaves none of its solid posts', () => {
  const run = startPage(PLACES_CODE + '\n' + BAD_SPOKES['1-point'], { fullWorld: true });

  assertGateDropped(run, /"sunlit-ruins".*spoke needs at least 2 points/);
  assert.equal(run.dbg.getNearbyColliders(26.6, 2.3, 3, []).length, 0);
});

test('Story 034 start: a missing spoke no longer stops the game', () => {
  const run = startPage(PLACES_CODE + '\n' + BAD_SPOKES.missing);

  assertGateDropped(run, /"sunlit-ruins".*spoke needs at least 2 points/);
});

test('Story 034 start: a gate is measured from the spawn point, not the middle of the map', () => {
  const run = startPage(PLACES_CODE + '\nPLACES[0].gates[0].x = 0; PLACES[0].gates[0].z = 12;');

  assertGateDropped(run, /"sunlit-ruins".*9\.500 m from spawn/);
});

test('Story 034 start: a gate in the sea is dropped', () => {
  const run = startPage(PLACES_CODE + '\n' + GATE_IN_THE_SEA);

  assertGateDropped(run, /"sunlit-ruins".*is not dry ground/);
});

test('Story 034 start: a gate on snow is dropped, however high it stands', () => {
  // With the hub anchored here the spawn is on grass and the gate on snow, 12.8 m up.
  const run = startPage(PLACES_CODE + '\nPLACES[0].terrain.anchor = { x: -100, z: -70 };');

  assertGateDropped(run, /"sunlit-ruins".*is not dry ground/);
});

test('Story 034 start: a built world with a bad gate shows the reload line', () => {
  for (const fault of Object.values(BAD_SPOKES)) {
    assertStoppedWithReloadLine(startPage(BUILT_RUINS + fault));
  }
});

test('Story 034 start: the development build throws naming the world with the bad gate', () => {
  for (const places of [PLACES_CODE + '\n', BUILT_RUINS]) {
    const run = startPage(places + BAD_SPOKES.missing, { hash: '#test' });

    assert.match(run.stop.message, /gate for "sunlit-ruins"/);
    assert.equal(run.rafQueue.length, 0);
  }
});

test('Story 034 start: a built world that fails its own check loses its bad gate and the hub loads', () => {
  const run = startPage(BUILT_WORLD_IN_THE_SEA + '\n' + BAD_SPOKES.missing);

  assertGateDropped(run, /"sunlit-ruins".*not dry.*spoke needs/);
});

test('Story 034 AC19: every shipped gate is at most 5.8 s from spawn at 7 m/s in a straight line', () => {
  const { spawn } = SHIPPED_HUB.terrain;
  for (const g of SHIPPED_HUB.gates) {
    assert.ok(Math.hypot(g.x - spawn.x, g.z - spawn.z) / 7.0 <= 5.8, g.world);
  }
});

test('Story 034 AC19: the player holding W from spawn is inside every shipped ring within 5.8 s', () => {
  const { spawn } = SHIPPED_HUB.terrain;
  for (const gate of SHIPPED_HUB.gates) {
    const run = loadGameHarness({ hash: '#test', fullWorld: true });
    const { Ph, P } = vm.runInContext('({ Ph: Physics, P: Physics.P })', run.sandbox);
    let t = 1000;
    const frame = () => run.rafQueue[run.rafQueue.length - 1](t += 1000 / 60);
    frame(); // the first frame sets the clock
    P.x = spawn.x; P.z = spawn.z; P.vx = P.vz = 0;
    Ph.firstPerson = true;
    Ph.keys.KeyW = true;

    let reached = false;
    for (let i = 0; i < 5.8 * 60 && !reached; i++) {
      P.facing = Math.atan2(gate.x - P.x, gate.z - P.z);
      frame();
      reached = Math.hypot(P.x - gate.x, P.z - gate.z) <= (gate.ring ?? 2);
    }

    assert.ok(reached, `${gate.world}: stopped at ${P.x.toFixed(2)}, ${P.z.toFixed(2)}`);
  }
});

// ---- Story 132: the address ending in #island starts the game on the island ----

// The whole game at `hash`. play() clicks Begin; frame(n) runs n frames at 60 a second; `get` reads a game global;
// `errors` collects what the game prints with console.error. `placesCode` stands in for places.js.
function boot132(hash = '#island', placesCode = PLACES_CODE) {
  const errors = [];
  const run = loadGameHarness({ fullWorld: true, hash, placesCode, errors });
  const get = (code) => vm.runInContext(code, run.sandbox);
  let t = 1000;
  const frame = (n = 1) => {
    for (let i = 0; i < n; i++) {
      run.dbg.P.hurtInvulnT = 9; // no Gloom may interrupt a test
      run.rafQueue[run.rafQueue.length - 1](t += 1000 / 60);
    }
  };
  const play = () => run.doc.getElementById('playBtn').click();
  const text = (id) => run.doc.getElementById(id).textContent;
  return { ...run, get, frame, play, text, errors };
}

const shapeKey132 = (c) => `${c.x},${c.z},${c.r}`;
const near132 = (run, x, z, radius) => [...run.dbg.getNearbyColliders(x, z, radius, [])].map(shapeKey132);

// Every collider of chunk (cx, cz), built afresh.
function chunk132(run, cx, cz) {
  const { chunks, chunkKey, updateChunks } = run.get('({ chunks, chunkKey, updateChunks })');
  chunks.clear();
  updateChunks(cx * 32, cz * 32);
  return chunks.get(chunkKey(cx, cz)).colliders;
}

// A palm trunk is the one scatter shape 8.4 m tall for every 0.4 m of radius.
const isPalm132 = (run, c) => !c.standable && Math.abs((c.topY - run.dbg.heightAt(c.x, c.z)) / c.r - 21) < 1e-6;

test('Story 132 AC1: #island starts the player at (0, 166) on the ground, player and camera facing the middle', () => {
  const run = boot132();
  const { P, Physics, camera, player } = run.dbg;

  assert.deepEqual([P.x, P.z], [0, 166]);
  assert.equal(run.dbg.heightAt(0, 166), 4.5, 'the island is the active land');
  assert.equal(P.y, 4.5);
  const toMiddle = Math.atan2(0 - P.x, 0 - P.z);
  assert.equal(P.facing, toMiddle);
  assert.equal(Physics.camYaw, toMiddle);
  assert.equal(player.rotation.y, toMiddle);

  // already in place before the first frame: behind the player on the sea side, above the ground
  const eye = { x: camera.position.x, y: camera.position.y, z: camera.position.z };
  assert.ok(eye.z > P.z + 9 && eye.z < P.z + 12 && Math.abs(eye.x) < 0.01, `camera at ${eye.x}, ${eye.z}`);
  assert.ok(eye.y > run.dbg.heightAt(eye.x, eye.z) + 0.5, `camera height ${eye.y}`);

  run.play();
  run.frame(30);
  const c = camera.position;
  assert.ok(Math.hypot(c.x - eye.x, c.y - eye.y, c.z - eye.z) < 1, 'no swoop');
});

test('Story 132 AC1: the player walks from arrival and swims off the south shore', () => {
  const run = boot132();
  const { P, Physics } = run.dbg;
  run.play();
  run.frame();
  Physics.firstPerson = true;
  P.facing = 0; // out to sea
  Physics.keys.KeyW = true;

  run.frame(120);
  assert.ok(P.z > 172 && !P.swimming, `walking: z ${P.z}`);
  run.frame(600);
  assert.ok(P.swimming && P.z > 200, `swimming: z ${P.z}, ${P.swimming}`);
  assert.deepEqual(run.errors, []);
});

test('Story 132 AC2: no hub meshes, hub shapes, gates or gate words on the island', () => {
  const hubShapes = new Set(near132(boot132(''), 0, 0, 200));
  assert.equal(hubShapes.size, 90);

  const run = boot132();
  // not assert.equal: a failure would print the whole scene and fill the memory
  assert.ok(run.dbg.worldLandmarks === null, "today's landmarks were built");
  assert.equal(run.get('hubGates.length'), 0);
  assert.equal(run.get('hubCtx.place'), 'sunlit-ruins', 'the gates\' clock stands still away from the hub');
  run.play();
  for (const [x, z] of [[0, 0], [50, -6], [-14, 94], [26.6, 2.3]]) {
    assert.deepEqual(near132(run, x, z, 40).filter((k) => hubShapes.has(k)), [], `hub shapes near ${x}, ${z}`);
    run.dbg.P.x = x;
    run.dbg.P.z = z;
    run.frame(3);
    assert.equal(run.text('gateInfo'), '');
  }
});

test('Story 132 AC2: no totem, secrets, sea creatures or underwater Gloom on the island', () => {
  const run = boot132();
  run.get('globalThis.sea = 0; Enemies.initUnderwaterEnemies = () => { sea++; };');
  run.play();
  run.frame(120); // past arrival, where z > 40 starts the underwater Gloom in the hub
  run.dbg.initUnderwaterEnemies();

  assert.equal(run.get('sea'), 0);
  assert.ok(run.dbg.getTotem() === null, 'a totem stands on the island');
  assert.equal(near132(run, 0, 0, 400).filter((k) => k.endsWith(',1.15')).length, 0, 'no totem collider');
  assert.equal(run.dbg.aquaticCritters.length, 0);
  for (const { x, z } of run.get('Regions.SECRETS')) { // stand where each of today's secrets is
    Object.assign(run.dbg.P, { x, z, y: run.dbg.heightAt(x, z) });
    run.frame();
  }
  assert.equal(run.dbg.getSecretsFound(), 0);
});

test('Story 132 AC2: the island is one region, "Sunlit Ruins", from the first frame to far out at sea', () => {
  const run = boot132();
  run.get('globalThis.asked = 0; globalThis.songs = []; Regions.regionAt = () => { asked++; return { id: "wilds", name: "Wilds" }; };'
    + ' const set = Sound.setRegion; Sound.setRegion = (id) => { songs.push(id); return set.call(Sound, id); };');
  const island = run.dbg.getCurrentRegion();
  assert.deepEqual({ ...island }, { id: 'sunlitRuins', name: 'Sunlit Ruins', subtitle: 'Meadow Colonnades & Sun-Dial Obelisk' });
  assert.equal(run.text('regionPill'), 'Sunlit Ruins');
  assert.equal(run.text('regionBannerTitle'), 'Sunlit Ruins');
  assert.equal(run.text('regionBannerSub'), 'Meadow Colonnades & Sun-Dial Obelisk');

  run.play();
  assert.equal(run.get('songs[0]'), 'sunlitRuins');
  // arrival, the middle, four shores, out at sea
  for (const [x, z] of [[0, 166], [0, 0], [0, 200], [0, -200], [200, 0], [-200, 0], [260, 260]]) {
    run.dbg.P.x = x;
    run.dbg.P.z = z;
    run.frame(2);
    assert.equal(run.dbg.getCurrentRegion(), island, `${x}, ${z}`);
  }
  assert.equal(run.text('regionPill'), 'Sunlit Ruins');
  assert.equal(run.get('asked'), 0, "today's map is never asked");
});

test('Story 132 AC2: Gloom kinds on the island are picked for sunlitRuins, without asking today\'s map', () => {
  const run = boot132();
  run.get('globalThis.ids = []; globalThis.asked = 0; Regions.regionAt = () => { asked++; return { id: "wilds" }; };'
    + ' const pick = Enemies.pickEnemyTier; Enemies.pickEnemyTier = (t, r, o) => { ids.push(o.regionId); return pick(t, r, o); };');
  run.play();
  run.dbg.spawnGloom();

  const ids = [...run.get('ids')];
  assert.ok(ids.length > 0);
  assert.deepEqual([...new Set(ids)], ['sunlitRuins']);
  assert.equal(run.get('asked'), 0);
});

test('Story 132 AC2: Wish never asks for a totem on the island and keeps giving tasks', () => {
  const tasks = (hash) => {
    const run = boot132(hash);
    run.play();
    const seen = [];
    for (let i = 0; i < 12; i++) {
      seen.push(run.get('quest.type'));
      run.get('for (let q = quest; quest === q;) questEvent(q.type);');
    }
    return seen;
  };

  const island = tasks('#island');
  assert.ok(!island.includes('totem'), island.join());
  assert.equal(island[4], 'stars', 'the fifth task starts the round again');
  assert.equal(tasks('')[4], 'totem', 'the hub still asks');
});

test('Story 132 AC2: losing all hearts names no other place and returns the player to (0, 166)', () => {
  const run = boot132();
  const { P } = run.dbg;
  run.play();
  P.x = 30;
  P.z = 40;
  run.dbg.respawnPlayer();

  assert.equal(run.text('deathLine'), 'Wish guides you back to safety…');
  assert.equal(run.text('toast'), 'Wish guided you back to safety.');
  assert.deepEqual([P.x, P.z], [0, 166]);
  run.dbg.addFollower(P.x + 1, P.y, P.z, null, run.dbg.LAND[0]);
  run.dbg.respawnPlayer();
  assert.equal(run.text('toast'), 'Wish guided you back to safety — your friends rallied to your side!');

  const hub = boot132('');
  hub.play();
  hub.dbg.respawnPlayer();
  assert.equal(hub.text('toast'), 'Wish guided you back to the Star Sanctuary.');
  assert.equal(hub.text('deathLine'), '', 'the hub leaves index.html\'s line alone');
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /<p id="deathLine">Wish guides you back to the Star Sanctuary&hellip;<\/p>/);
});

test('Story 132 AC4: a dirt path runs along the avenue and no tree or rock stands on it', () => {
  const run = boot132();
  const trail = run.get('trailWeightAt');
  for (const z of [166, 90, 10]) assert.equal(trail(0, z), 1, `z ${z}`);
  assert.equal(trail(10, 90), 0);
  const pieces = run.get('PLACES').find((r) => r.id === 'sunlit-ruins').terrain.trails
    .flatMap((p) => p.slice(1).map((b, i) => [p[i], b]));
  const away = (x, z) => pieces.every(([[ax, az], [bx, bz]]) => {
    const abx = bx - ax, abz = bz - az;
    const k = Math.min(1, Math.max(0, ((x - ax) * abx + (z - az) * abz) / (abx * abx + abz * abz)));
    return Math.hypot(x - ax - abx * k, z - az - abz * k) >= 4;
  });
  for (let x = -200; x <= 200; x += 5) {
    for (let z = -200; z <= 200; z += 5) {
      if (away(x, z)) assert.equal(trail(x, z), 0, `no path here: ${x}, ${z}`);
    }
  }

  let seen = 0;
  for (let cz = 0; cz <= 5; cz++) {
    for (const c of chunk132(run, 0, cz)) {
      seen++;
      if (c.z >= 10 && c.z <= 174) assert.ok(Math.abs(c.x) > 2.9, `on the path at ${c.x}, ${c.z}`);
    }
  }
  assert.ok(seen > 0, 'trees and rocks do grow beside the avenue');
});

test('Story 132 AC2: no palm grows anywhere on the island', () => {
  const hub = boot132('');
  assert.ok(chunk132(hub, -2, 0).some((c) => isPalm132(hub, c)), 'the check finds the hub\'s oasis palms');

  const run = boot132();
  let shapes = 0;
  for (let cx = -7; cx <= 7; cx++) {
    for (let cz = -7; cz <= 7; cz++) {
      for (const c of chunk132(run, cx, cz)) {
        shapes++;
        assert.ok(!isPalm132(run, c), `palm at ${c.x}, ${c.z}`);
      }
    }
  }
  assert.ok(shapes > 100);
});

test('Story 132 AC3: any other address starts the hub as before, with the shipped record unbuilt', () => {
  for (const hash of ['', '#islands']) {
    const run = boot132(hash);
    assert.deepEqual([run.dbg.P.x, run.dbg.P.z], [0, 2.5], hash);
    assert.deepEqual([run.dbg.P.facing, run.dbg.Physics.camYaw], [0, 0], 'player and camera as before');
    assert.equal(run.dbg.aquaticCritters.length, 16);
    run.get('globalThis.sea = 0; Enemies.initUnderwaterEnemies = () => { sea++; };');
    run.dbg.initUnderwaterEnemies();
    assert.equal(run.get('sea'), 1, 'the underwater Gloom still come');
    assert.equal(near132(run, 0, 0, 200).length, 90);
    assert.equal(run.get('hubGates.length'), 1);
    assert.equal(run.get('hubCtx.place'), 'hub');
    assert.equal(run.get('PLACES[1].built'), false);
    run.play();
    assert.ok(run.dbg.getTotem());
    let lights = 0;
    run.scene.traverse((o) => { if (o.isPointLight) lights++; });
    assert.equal(lights, 3, 'point lights as before the story');
  }
  assert.equal(boot132().get('PLACES[1].built'), false, '#island builds a copy');
  assert.doesNotMatch(fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8'), /#island/);
});

test('Story 132 AC3: a fault in the island\'s record stops #island naming the field, and not the normal game', () => {
  const inTheSea = PLACES_CODE + '\nPLACES[1].terrain.spawn = { x: 0, z: 400 };';

  const island = startPage(inTheSea, { hash: '#island', fullWorld: true });
  assert.match(island.stop.message, /sunlit-ruins.*terrain\.spawn/);
  assert.equal(island.rafQueue.length, 0);

  const normal = startPage(inTheSea, { fullWorld: true });
  assert.equal(normal.stop, undefined);
  assert.ok(normal.rafQueue.length > 0);
});

// ---- Story 135: a sleeping stone wakes when the staff reaches it ----

// The island, playing. past() is a spot `d` metres beyond a stone's base, on the far side from the
// stone, so `d` is the distance to its nearest point.
function island135(placesCode) {
  const run = boot132('#island', placesCode);
  run.play();
  run.frame(5);
  const { dbg } = run;
  const stones = run.get('sleepingStones');
  const stone = (road, n = 1) => stones.stones.find((s) => s.road === road && s.n === n);
  const past = (s, d) => ({ x: s.x + s.ux * d, z: s.z + s.uz * d });
  const put = (p, facing = 0) => {
    Object.assign(dbg.P, { x: p.x, z: p.z, y: dbg.heightAt(p.x, p.z), vx: 0, vy: 0, vz: 0, onGround: true, swimming: false, sprintBlend: 0, facing });
  };
  // Gloom and cocoons appear at random places: one in the way would take the hit too, and shake the camera
  const calm = () => {
    dbg.glooms.length = 0;
    dbg.cocoons.length = 0;
  };
  // waits out the last swing and its combo, then swings from `p`
  const swing = (p) => {
    run.frame(90);
    calm();
    put(p);
    assert.equal(dbg.meleeAttack(), true);
  };
  return { ...run, stones, stone, past, put, calm, swing };
}

test('Story 135 AC 4: a real swing wakes a stone from 3.1 m and not from 3.3 m, shaking and stopping nothing', () => {
  const run = island135();
  let shakes = 0;
  run.dbg.Physics.addCameraShake = () => { shakes++; };
  // first-stone: stair (-10, 150), its column 6 m east
  const s = run.stone('first-stone');
  run.swing({ x: -0.7, z: 150 });
  assert.equal(s.state, 'asleep', '3.3 m');
  run.swing({ x: -0.9, z: 150 });
  assert.equal(s.state, 'rising', '3.1 m');
  assert.equal(run.get('hitStopT'), 0);
  assert.equal(shakes, 0);
  run.frame();
  assert.ok(s.angle < 90, `angle ${s.angle} on the first frame`);
  run.frame(61);
  assert.equal(s.state, 'awake', 'the record\'s 1.0 s');
  const column = run.dbg.getNearbyColliders(s.x, s.z, 0.1, []).filter((c) => c.group === 'first-stone/stone-1');
  assert.equal(column.length, 1, 'the woken stone is solid in the game');
});

test('Story 135 AC 4: a swing that hits a Gloom and reaches a stone does both, and the stone moves while the game is stopped', () => {
  const run = island135();
  const { dbg } = run;
  const s = run.stone('garden-walk');
  run.frame(90);
  run.calm();
  run.put(run.past(s, 3));
  dbg.spawnGloom();
  const g = dbg.glooms[0];
  g.mesh.position.set(dbg.P.x, dbg.P.y, dbg.P.z + 2);
  const hp = g.hp;
  assert.equal(dbg.meleeAttack(), true);
  assert.ok(g.hp < hp, `Gloom health ${g.hp}`);
  assert.ok(run.get('hitStopT') > 0, 'stopped');
  run.frame();
  // F4 by hand at 1/60 s and 2/60 s: at its own speed, neither held nor doubled
  assert.ok(Math.abs(s.angle - 89.9258) < 0.001, `angle ${s.angle} after one frame`);
  assert.ok(run.get('hitStopT') > 0, 'still stopped');
  run.frame();
  assert.ok(Math.abs(s.angle - 89.7067) < 0.001, `angle ${s.angle} after two frames`);
});

// ---- Story 139: the sea carries you home, and falls never hurt ----

const SEA_LINE = 'The sea carries you home.';

// The island, with its own clock for messages and every swell written down.
function sea139() {
  const run = island135();
  const timers = [];
  let now = 1000;
  run.sandbox.performance = { now: () => now };
  run.sandbox.setTimeout = (fn, ms) => timers.push({ fn, at: now + ms });
  run.sandbox.clearTimeout = (id) => { if (timers[id - 1]) timers[id - 1].fn = null; };
  const frame = (n = 1) => {
    for (let i = 0; i < n; i++) {
      run.calm();
      run.frame();
      now += 1000 / 60;
      for (const t of timers) {
        if (t.fn && t.at <= now) {
          const { fn } = t;
          t.fn = null;
          fn();
        }
      }
    }
  };
  // a chance message, such as a rare animal nearby, would cover the one being tested
  const toast = run.get('toast');
  run.sandbox.toast = (text, ...rest) => { if (/^(The sea|Another message)/.test(text)) toast(text, ...rest); };
  run.get('_animalCtx').toast = run.get('_enemyCtx').toast = run.sandbox.toast; // these two hold the real one
  const swells = [];
  run.get('Sound').seaSwell = (strength) => swells.push({ strength, at: run.get('time') });
  // floating at the surface, `d` metres south of the middle
  const float = (d) => Object.assign(run.dbg.P, { x: 0, z: d, y: -1.4, vx: 0, vy: 0, vz: 0, onGround: false, swimming: true });
  const shown = () => {
    const el = run.doc.getElementById('toast');
    return el.classList.contains('show') ? el.textContent : '';
  };
  const foam = () => run.get('seaFoam.mesh');
  // how far from the middle each line is that can be seen
  const lines = () => {
    const a = foam().instanceMatrix.array;
    const out = [];
    for (let i = 0; i < foam().count; i++) {
      if (foam().visible && a[i * 16 + 10] > 0) out.push({ i, r: Math.hypot(a[i * 16 + 12], a[i * 16 + 14]) });
    }
    return out;
  };
  return { ...run, frame, rawFrame: run.frame, swells, float, shown, foam, lines };
}

test('Story 139 AC 19: the same 10 m fall costs nothing on the island and hearts in the hub', () => {
  const [island, hub] = ['#island', ''].map((hash) => {
    const run = boot132(hash);
    run.play();
    run.frame(5);
    const { P } = run.dbg;
    const hp = P.hp;
    Object.assign(P, { y: P.y + 10, vy: 0, onGround: false });
    run.frame(120);
    assert.ok(P.onGround, `landed at ${P.y}`);
    return hp - P.hp;
  });
  assert.equal(island, 0);
  assert.ok(hub > 0, `hub lost ${hub}`);
});

test('Story 139: the current carries the player home and moves neither a Gloom nor a friend', () => {
  const run = sea139();
  const { dbg } = run;
  // Both stand past the edge, between the middle and the player: what follows the player goes outward,
  // and only the current could take it toward the middle (4.5 m in half a second).
  run.calm();
  // the Gloom is made while the player is on land: it needs land near the player to appear
  let spawned = null;
  for (let i = 0; i < 50 && !spawned; i++) spawned = dbg.spawnGloom();
  assert.ok(spawned, 'a Gloom appeared');
  const gloom = dbg.glooms[dbg.glooms.length - 1];
  run.float(330);
  run.get('addFollower')(3, -1.4, 290);
  const friend = dbg.followers[0];
  gloom.mesh.position.set(-3, -1.4, 290);
  run.rawFrame(30);
  assert.ok(dbg.P.z < 326, `player at ${dbg.P.z}`);
  assert.ok(gloom.mesh.position.z > 289, `Gloom at ${gloom.mesh.position.z}`);
  assert.ok(friend.mesh.position.z > 289, `friend at ${friend.mesh.position.z}`);
});

test('Story 139: the line shows as the current first catches, at most once in 20 s, for 3 s, and is read out', () => {
  const run = sea139();
  const said = run.doc.getElementById('gateInfo');
  run.float(235.9);
  run.frame();
  assert.ok(run.shown() !== SEA_LINE, 'nothing before 236 m');
  run.float(236.2);
  run.frame();
  assert.equal(run.shown(), SEA_LINE);
  assert.equal(said.textContent, SEA_LINE);
  run.frame(170); // 2.85 s
  assert.equal(run.shown(), SEA_LINE);
  run.frame(20); // 3.18 s
  assert.equal(run.shown(), '');
  assert.equal(said.textContent, '', 'cleared, so the same words are read again');

  run.float(100);
  run.frame(1002);
  run.float(240);
  run.frame(); // 19.9 s
  assert.equal(run.shown(), '', 'a second pull within 20 s says nothing');
  for (let i = 0; i < 120; i++) { // held out there, to 21.9 s
    run.float(240);
    run.frame();
  }
  assert.equal(run.shown(), '', 'nor does the same pull later on');
  run.float(100);
  run.frame();
  run.float(240);
  run.frame();
  assert.equal(run.shown(), SEA_LINE);
  assert.equal(said.textContent, SEA_LINE);

  run.frame(400);
  run.get('toast')('Another message.');
  run.frame(150); // 2.5 s
  assert.equal(run.shown(), 'Another message.');
  run.frame(12); // 2.7 s
  assert.equal(run.shown(), '', 'other messages still go after 2.6 s');
});

test('Story 139: swells are 4 s apart, also for a swimmer crossing the 236 m line again and again', () => {
  const run = sea139();
  for (let i = 0; i < 120; i++) {
    run.float(i % 2 ? 235.8 : 236.3);
    run.frame(5);
  }
  assert.ok(run.swells.length >= 2 && run.swells.length <= 3, `${run.swells.length} swells in 10 s`);
  for (let i = 1; i < run.swells.length; i++) {
    const gap = run.swells[i].at - run.swells[i - 1].at;
    assert.ok(gap >= 4 && gap < 4.2, `${gap} s apart`);
  }
  assert.ok(run.swells[0].strength > 0 && run.swells[0].strength <= 1);

  run.swells.length = 0;
  run.float(100);
  run.frame(300);
  assert.equal(run.swells.length, 0);
  run.float(253);
  run.frame();
  assert.equal(run.swells.length, 1, 'as soon as it pulls');
  assert.equal(run.swells[0].strength, 1);
});

test('Story 139: foam shows only while the current pulls, drifts toward shore and is halved on Fast', () => {
  const run = sea139();
  run.frame(60);
  assert.equal(run.foam().visible, false);
  run.float(236);
  run.frame(60);
  assert.equal(run.foam().visible, false, 'not at 236 m or inside');

  run.float(245);
  run.frame(20);
  const first = run.lines();
  run.frame();
  const next = new Map(run.lines().map((l) => [l.i, l.r]));
  assert.ok(first.length > 12, `${first.length} lines`);
  assert.ok(first.every((l) => !next.has(l.i) || next.get(l.i) < l.r), 'each nearer the shore');
  let nearest = Infinity;
  for (let i = 0; i < 300; i++) {
    run.float(237);
    run.frame();
    for (const l of run.lines()) nearest = Math.min(nearest, l.r);
  }
  assert.ok(nearest > 235, `a line at ${nearest} m`);

  run.get('setQuality')('fast');
  run.float(245);
  run.frame(120);
  assert.ok(run.lines().length > 0 && run.lines().every((l) => l.i < 12), `${run.lines().length} lines`);

  run.float(100);
  run.frame(61);
  assert.equal(run.foam().visible, false, 'gone within 1 s');

  const foam = run.foam();
  const set = foam.setMatrixAt.bind(foam);
  let writes = 0;
  foam.setMatrixAt = (i, m) => { writes++; set(i, m); };
  run.frame();
  assert.ok(writes === 0, `${writes} matrices rewritten with nobody at sea`);
});

test('Story 139: the foam compiles nothing the bubbles have not, and adds no light', () => {
  const run = sea139();
  const lights = () => {
    let n = 0;
    run.scene.traverse((o) => { if (/Light$/.test(o.constructor.name)) n++; });
    return n;
  };
  const before = lights();
  assert.ok(before > 0, 'the lights are counted');
  run.float(245);
  run.frame(30);
  const foam = run.foam();
  const bubbles = run.get('bubblePool.mesh');
  assert.ok(run.scene.children.includes(foam));
  for (const key of ['type', 'transparent', 'side', 'map', 'fog', 'vertexColors']) {
    assert.ok(foam.material[key] === bubbles.material[key], `${key}: ${foam.material[key]}`);
  }
  assert.ok(foam.material.opacity < 1 && foam.instanceColor && bubbles.instanceColor);
  assert.equal(lights(), before);
});

test('Story 139: the island has no pearl past 235 m, and the hub keeps its pearls', () => {
  const run = sea139();
  const pearls = () => run.dbg.pickups.filter((p) => p.userData.kind === 'pearl');
  run.float(235);
  for (let i = 0; i < 200; i++) run.get('spawnPickup')('pearl');
  assert.ok(pearls().length > 20, `${pearls().length} pearls`);
  const had = pearls().length;
  run.float(250); // and with the player past the edge
  for (let i = 0; i < 200; i++) run.get('spawnPickup')('pearl');
  assert.ok(pearls().length > had, 'some still come');
  assert.ok(pearls().every((p) => Math.hypot(p.position.x, p.position.z) <= 235), 'all within reach');

  const hub = boot132('');
  const count = () => hub.dbg.pickups.filter((p) => p.userData.kind === 'pearl').length;
  // 300 m out, every spot 6 to 30 m from the player is past 235 m
  const height = hub.get('heightAt');
  const far = Array.from({ length: 16 }, (_, i) => ({ x: Math.sin(i * Math.PI / 8) * 300, z: Math.cos(i * Math.PI / 8) * 300 }))
    .find((p) => height(p.x, p.z) < -1.6);
  assert.ok(far, 'deep water 300 m out in the hub');
  Object.assign(hub.dbg.P, far);
  const before = count();
  for (let i = 0; i < 50; i++) hub.get('spawnPickup')('pearl');
  assert.ok(count() > before, 'pearls appeared');
  assert.ok(hub.dbg.pickups.some((p) => p.userData.kind === 'pearl' && Math.hypot(p.position.x, p.position.z) > 235), 'past 235 m');
});

test('Story 139: a soft landing on grass puffs grass and petals, half as many on Fast', () => {
  const run = sea139();
  const spawn = run.get('spawnPooled');
  const colours = [];
  run.sandbox.spawnPooled = (...a) => { colours.push(a[4]); spawn(...a); };
  const land = (quality, surface) => {
    run.get('setQuality')(quality);
    colours.length = 0;
    run.get('softLanding')(0, 3, 0, 8, surface);
    return [...colours];
  };
  const high = land('high', 'grass');
  const fast = land('fast', 'grass');
  assert.deepEqual([high.length, fast.length], [12, 6]);
  for (const puff of [high, fast]) {
    assert.ok(puff.some((c) => c === 0x338011 || c === 0x61ab1d), 'grass');
    assert.ok(puff.some((c) => c !== 0x338011 && c !== 0x61ab1d), 'petals');
  }
  assert.deepEqual(land('high', 'sand'), Array(8).fill(0xe6d49c), "today's sand dust");
  assert.deepEqual(land('fast', 'sand'), Array(4).fill(0xe6d49c), 'half of it on Fast');
  assert.deepEqual(land('high', 'stone'), Array(8).fill(0xb5afa8), "today's stone dust");

  // and a real fall reaches it
  run.put({ x: 0, z: 166 });
  Object.assign(run.dbg.P, { y: run.dbg.P.y + 5, onGround: false });
  colours.length = 0;
  run.frame(90);
  assert.ok(run.dbg.P.onGround && colours.includes(0xffbe22), 'petals after a 5 m drop in play');
});

test('Story 135 AC 4: a Star Bolt fired through a sleeping stone wakes nothing', () => {
  const run = island135();
  const { dbg } = run;
  const s = run.stone('south-walk');
  // across the stone's middle, from 2 m to one side
  const mid = run.past(s, -s.length / 2);
  run.put({ x: mid.x - s.uz * 2, z: mid.z + s.ux * 2 });
  run.calm();
  assert.ok(dbg.shoot(), 'fired');
  const bolt = dbg.bolts[0];
  bolt.mesh.position.set(dbg.P.x, dbg.heightAt(mid.x, mid.z) + 0.5, dbg.P.z);
  Object.assign(bolt, { vx: s.uz * 12, vy: 0, vz: -s.ux * 12, gravity: 0 });
  let within = false;
  for (let i = 0; i < 30; i++) {
    run.frame();
    const at = bolt.mesh.position;
    within = within || Math.hypot(at.x - mid.x, at.z - mid.z) <= 0.7;
  }
  assert.ok(within, 'the bolt passed through the stone');
  assert.equal(run.stones.stones.filter((t) => t.state !== 'asleep').length, 0);
});

test('Story 135 Slam: a slam wakes a stone 4.7 m from where it lands and not one 4.9 m away', () => {
  const run = island135();
  const slam = run.get('handlePlungeImpact');
  const s = run.stone('west-arcade');
  const far = run.past(s, 4.9);
  slam(far.x, run.dbg.heightAt(far.x, far.z), far.z);
  assert.equal(s.state, 'asleep', '4.9 m');
  const close = run.past(s, 4.7);
  slam(close.x, run.dbg.heightAt(close.x, close.z), close.z);
  assert.equal(s.state, 'rising', '4.7 m');
});

test('Story 135 Slam: a jump and an attack in the air wakes a stone on landing, not on the press', () => {
  const run = island135();
  const { dbg } = run;
  const s = run.stone('first-stone');
  run.put({ x: -3, z: 150 }, 0); // 1 m from the stone, slamming sideways
  run.frame(5);
  dbg.Physics.keys.Space = true;
  run.frame(15);
  dbg.Physics.keys.Space = false;
  assert.ok(!dbg.P.onGround && dbg.P.y > dbg.heightAt(dbg.P.x, dbg.P.z) + 0.22, 'in the air');
  assert.equal(dbg.meleeAttack(), true);
  assert.equal(s.state, 'asleep', 'at the press');
  let frames = 0;
  while (s.state === 'asleep' && frames < 120) { run.frame(); frames++; }
  assert.equal(s.state, 'rising');
  assert.ok(frames > 5 && dbg.P.onGround, `woke after ${frames} frames`);
});

test('Story 135 Sprint attack: a stone out of reach at the start wakes once the player is within 3.5 m', () => {
  const run = island135();
  const { dbg } = run;
  const s = run.stone('first-stone');
  run.calm();
  run.put({ x: s.x + 6, z: s.z }, -Math.PI / 2); // 6 m east of the base, charging west
  Object.assign(dbg.P, { vx: -11, sprintBlend: 1 });
  assert.equal(dbg.meleeAttack(), true);
  assert.equal(run.get('slideHitT'), 0.44, 'a sprint attack');
  assert.equal(s.state, 'asleep', 'at the start');
  let frames = 0;
  while (s.state === 'asleep' && frames < 40) { run.frame(); frames++; }
  assert.equal(s.state, 'rising');
  const reach = Math.hypot(dbg.P.x - s.x, dbg.P.z - s.z);
  assert.ok(reach <= 3.5 && reach > 3.3, `woke at ${reach} m after ${frames} frames`);
});

test('Story 135 Sprint attack: at the press it wakes a stone from 4.3 m and not from 4.5 m, its own reach', () => {
  const run = island135();
  const { dbg } = run;
  for (const [road, d, state] of [['garden-walk', 4.5, 'asleep'], ['west-arcade', 4.3, 'rising']]) {
    const s = run.stone(road);
    run.frame(90);
    run.calm();
    run.put(run.past(s, d), Math.atan2(-s.ux, -s.uz));
    Object.assign(dbg.P, { vx: -s.ux * 11, vz: -s.uz * 11, sprintBlend: 1 });
    assert.equal(dbg.meleeAttack(), true);
    assert.equal(run.get('slideHitT'), 0.44, 'a sprint attack');
    assert.equal(s.state, state, `${d} m`);
  }
});

test('Story 135 AC 11: paused, or with the tab hidden, a rising stone waits and is awake 0.5 s after resuming', () => {
  const run = island135();
  const { doc } = run;
  const click = (id) => doc.getElementById(id).click();
  const hide = () => {
    doc.hidden = true;
    doc.dispatchEvent({ type: 'visibilitychange' });
  };
  for (const [road, stop] of [['east-arcade', () => click('pauseBtn')], ['high-road', hide]]) {
    const s = run.stone(road);
    run.swing(run.past(s, 3));
    run.frame(30);
    const held = s.angle;
    stop();
    run.frame(600);
    assert.equal(s.angle, held, `${road}: held`);
    doc.hidden = false;
    click('resumeBtn');
    run.frame(28);
    assert.equal(s.state, 'rising', `${road}: just before`);
    run.frame(4);
    assert.equal(s.state, 'awake', `${road}: 0.5 s after`);
  }
});

test('Story 135 Times are data: the game takes both times from the record', () => {
  const quick = PLACES_CODE.replace('wake_rise_s: 1.0, beam_slide_s: 0.6', 'wake_rise_s: 0.5, beam_slide_s: 0.3');
  assert.notEqual(quick, PLACES_CODE);
  const run = island135(quick);
  const s = run.stone('first-stone');
  const beam = run.stones.beams.find((b) => b.road === 'first-stone');
  run.swing(run.past(s, 3));
  run.frame(29);
  assert.equal(s.state, 'rising', 'just before 0.5 s');
  run.frame(2);
  assert.equal(s.state, 'awake', '0.5 s');
  run.frame(16);
  assert.equal(beam.state, 'sliding', 'just before 0.8 s');
  run.frame(2);
  assert.equal(beam.state, 'across', '0.8 s');
});

test('Story 135 Only on the island: in the hub a swing and a slam at an island stone wake nothing', () => {
  const run = boot132('');
  const { dbg } = run;
  run.play();
  run.frame(5);
  assert.ok(run.get('sleepingStones') === null, 'no stones in the hub');
  Object.assign(dbg.P, { x: -0.9, z: 150, y: dbg.heightAt(-0.9, 150), onGround: true, swimming: false });
  assert.equal(dbg.meleeAttack(), true);
  run.get('handlePlungeImpact')(-0.9, dbg.P.y, 150);
  run.frame(30);
  assert.equal(run.errors.length, 0);
});

// ---- Story 137: the island's stones are drawn ----

const QUALITIES = ['high', 'balanced', 'fast'];
const stoneName137 = /\/(stones|beams|stair)$|^dead-ruins$|^obelisk\//;
const all137 = (run, keep) => {
  const out = [];
  run.get('scene').traverse((o) => { if (keep(o)) out.push(o); });
  return out;
};
const matrices137 = (run) => all137(run, (o) => /\/(stones|beams)$/.test(o.name)).map((m) => m.instanceMatrix.array.join()).join(';');

test('Story 137 Draw at start: the 45 stone meshes are in the scene before Begin, and the hub has none', () => {
  const island = boot132('#island');
  assert.equal(all137(island, (o) => stoneName137.test(o.name)).length, 45);
  const hub = boot132('');
  assert.ok(hub.get('ruins') === null, 'no drawing in the hub');
  assert.equal(all137(hub, (o) => stoneName137.test(o.name)).length, 0);
  assert.equal(hub.get('_landmarkShapes.filter((c) => c.canopyR !== undefined).length'), 0);
});

test('Story 137 AC 12: at every quality no tree, rock, grass tuft or flower stands within 3.5 m of any of the 73 posts', () => {
  const run = boot132('#island');
  const posts = run.get('roads.flatMap((r) => [r.stair, ...r.stones, ...(r.ledge ? [r.ledge] : [])].map((p) => [p.x, p.z]))');
  assert.equal(posts.length, 73);
  const cells = new Set();
  for (const [x, z] of posts) {
    for (const dx of [-3.5, 3.5]) {
      for (const dz of [-3.5, 3.5]) cells.add(`${Math.floor((x + dx + 16) / 32)},${Math.floor((z + dz + 16) / 32)}`);
    }
  }
  const { chunks, chunkKey } = run.get('({ chunks, chunkKey })');
  for (const quality of QUALITIES) {
    run.dbg.setQuality(quality);
    let plants = 0;
    for (const cell of cells) {
      const [cx, cz] = cell.split(',').map(Number);
      const solid = chunk132(run, cx, cz);
      const at = solid.map((c) => [c.x, c.z]);
      for (const mesh of chunks.get(chunkKey(cx, cz)).meshes.filter((m) => m.isInstancedMesh)) {
        const a = mesh.instanceMatrix.array;
        for (let i = 0; i < mesh.count; i++) at.push([a[i * 16 + 12], a[i * 16 + 14]]);
      }
      plants += at.length;
      for (const [x, z] of at) {
        for (const [px, pz] of posts) {
          if (Math.hypot(x - px, z - pz) < 3.5) assert.fail(`${quality}: ${x}, ${z} is by the post at ${px}, ${pz}`);
        }
      }
    }
    assert.ok(plants > 1000, `${quality}: ${plants} plants and rocks elsewhere`);
  }
});

test('Story 137 AC 26: at every quality waking all 46 stones changes no light, material or shadow setting', () => {
  for (const quality of QUALITIES) {
    const run = island135();
    run.dbg.setQuality(quality);
    // creatures appear at random and bring their own materials: take each out of the scene as it comes
    const scene = run.get('scene');
    const frames = (n) => {
      for (let i = 0; i < n; i++) {
        run.frame();
        for (const list of [run.dbg.glooms, run.dbg.cocoons]) {
          for (const k of list) scene.remove(k.mesh);
          list.length = 0;
        }
      }
    };
    frames(90); // every chunk around the player is built
    const meshes = all137(run, (o) => o.isInstancedMesh || o.type === 'Mesh');
    const state = () => [
      all137(run, (o) => /Light/.test(o.constructor.name)).length,
      new Set(all137(run, (o) => o.material).map((o) => o.material)).size,
      meshes.map((m) => +m.castShadow).join(''),
    ].join(' ');
    const before = state();
    run.stones.strike(0, 0, 1000);
    frames(30);
    assert.ok(run.stones.rising && state() === before, `${quality}: changed while the stones rise`);
    frames(90);
    assert.equal(run.stones.stones.filter((s) => s.state === 'awake').length, 46);
    assert.equal(state(), before, `${quality}: lights, materials or shadows changed`);
  }
});

test('Story 137 Edge cases: a drop to Fast half way through a rise keeps every stone, beam and matrix', () => {
  const run = island135();
  const state = () => [...run.stones.stones, ...run.stones.beams].map((s) => `${s.state} ${s.angle} ${s.slide}`).join() + matrices137(run);
  run.stones.strike(0, 0, 1000);
  run.frame(30);
  assert.ok(run.stones.stones.every((s) => s.state === 'rising'), 'half way through the rise');
  const before = state();
  run.dbg.setQuality('fast');
  assert.ok(state() === before, 'the drop changed a stone');
  run.frame(60);
  assert.ok(run.stones.stones.every((s) => s.state === 'awake'), 'and they finish rising');
});

test('Story 137 Dust and sparks: a waking stone gets 6 dust and 8 moon-blue sparks and each end of a landing beam 4 dust, half of each on Fast', () => {
  const run = island135();
  const s = run.stone('first-stone');
  let dust = 0;
  let sparks = 0;
  const here = (x, z) => Math.hypot(x - s.x, z - s.z) < 0.01;
  run.sandbox.dustBurst = (x, y, z, count, surface) => { if (here(x, z) && surface === 'stone') dust += count; };
  run.sandbox.burst = (x, y, z, color, count) => { if (here(x, z) && color === 0x9abcf5) sparks += count; };
  for (const [quality, wanted] of [['high', '6 8'], ['fast', '3 4']]) {
    run.dbg.setQuality(quality);
    Object.assign(s, { state: 'asleep', angle: 90 });
    run.frame(2);
    dust = sparks = 0;
    run.stones.strike(s.x, s.z, 0.5);
    run.frame(70);
    assert.equal(`${dust} ${sparks}`, wanted, quality);
  }
  const beam = run.stones.beams.find((b) => b.road === 'first-stone');
  const ends = [];
  run.sandbox.dustBurst = (x, y, z, count) => { if (z === 150) ends.push(`${x} ${count}`); };
  for (const [quality, count] of [['high', 4], ['fast', 2]]) {
    run.dbg.setQuality(quality);
    Object.assign(beam, { state: 'down', slide: 0 });
    run.frame(1);
    ends.length = 0;
    beam.state = 'across';
    run.frame(1);
    assert.equal(ends.join(), `-10 ${count},-4 ${count}`, `${quality}: one puff at each end`);
  }
});

test('Story 137 Hit stop: a rising stone is still drawn moving while a hit holds the game', () => {
  const run = island135();
  run.stones.strike(run.stone('first-stone').x, 150, 0.5);
  run.frame(2);
  const before = matrices137(run);
  vm.runInContext('hitStopT = 1', run.sandbox);
  run.frame(3);
  assert.ok(run.get('hitStopT') > 0, 'still stopped');
  assert.ok(matrices137(run) !== before, 'the stone did not move');
});

test('Story 137 AC 31: behind each of the 13 ledges and 14 stair tops the camera comes closer than the stone', () => {
  const run = island135();
  const { dbg } = run;
  const spots = run.get(`roads.flatMap((r, i) => {
    const side = -Math.sign(SunlitRuins.ROADS[i].side); // away from the dead ruins
    const stair = { id: r.name + ' stair', from: r.stair, x: r.stair.x - r.dir.z * side * 4, z: r.stair.z + r.dir.x * side * 4 };
    return r.ledge ? [stair, { id: r.name + ' ledge', from: r.ledge, x: r.ledge.x + r.dir.x * 5.2, z: r.ledge.z + r.dir.z * 5.2 }] : [stair];
  })`);
  assert.equal(spots.length, 27);
  for (const p of spots) {
    run.calm();
    run.put(p);
    dbg.Physics.camYaw = Math.atan2(p.x - p.from.x, p.z - p.from.z);
    run.frame(90);
    const c = run.get('camera').position;
    const distance = Math.hypot(c.x - dbg.P.x, c.z - dbg.P.z);
    assert.ok(distance < 3, `${p.id}: the camera is ${distance} m from the player`);
  }
});

// The road `name` awake, and what a jump near it does: 60 frames of `move` with the jump held, starting `side` metres beside
// the middle of beam n. Returns the highest the hat got while under or in the beam, the highest the feet got and the longest move in one frame.
function jump137(run, name, n, side, move, along = 0) {
  const { dbg } = run;
  const at = run.get(`(() => { const r = roads.find((q) => q.name === '${name}'), b = r.beams[${n - 1}];
    return { x: (b.from.x + b.to.x) / 2, z: (b.from.z + b.to.z) / 2, ux: r.dir.x, uz: r.dir.z, top: r.top }; })()`);
  const off = () => {
    const x = dbg.P.x - at.x, z = dbg.P.z - at.z;
    return { across: Math.abs(-x * at.uz + z * at.ux), along: Math.abs(x * at.ux + z * at.uz) };
  };
  run.calm();
  run.put({ x: at.x + at.ux * along - at.uz * side, z: at.z + at.uz * along + at.ux * side });
  dbg.Physics.camYaw = Math.atan2(at.uz, -at.ux); // so that forward is across the beam, from the side the player stands on
  run.frame(5);
  const start = dbg.P.y;
  let hat = -Infinity, feet = -Infinity, inside = 0, step = 0, held = 0;
  dbg.Physics.setTouchMove(0, move ? -1 : 0, move === 'sprint');
  if (move) run.frame(4);
  dbg.Physics.setTouchJump(true);
  for (let i = 0; i < 60; i++) {
    const { x, z } = dbg.P;
    run.frame();
    run.calm();
    step = Math.max(step, Math.hypot(dbg.P.x - x, dbg.P.z - z));
    feet = Math.max(feet, dbg.P.y);
    const o = off();
    if (o.across < 0.88 && o.along < 3) {
      hat = Math.max(hat, dbg.P.y + 2.13);
      if (Math.abs(dbg.P.y + 2.15 - (at.top - 0.4)) < 0.003) held++;
      if (dbg.P.y + 2.13 > at.top - 0.4 + 0.03 && dbg.P.y < at.top - 0.2) inside++;
    }
  }
  dbg.Physics.setTouchJump(false);
  dbg.Physics.setTouchMove(0, 0, false);
  run.frame(30);
  return { start, hat, feet, inside, step, held, top: at.top, under: at.top - 0.4, end: dbg.P.y, off: off() };
}

test('Story 137 Beams: a jump from below stops at the underside, from the middle or the side, walking or sprinting, and falls back', () => {
  const run = island135();
  run.stones.strike(0, 0, 1000);
  run.frame(150);
  let tried = 0;
  for (const [name, n] of [['first-stone', 1], ['garden-walk', 2], ['west-arcade', 4], ['long-road', 3]]) {
    for (const [side, move] of [[0, ''], [0.6, ''], [-0.8, ''], [2, 'walk'], [3, 'walk'], [2.5, 'sprint'], [4, 'sprint']]) {
      const j = jump137(run, name, n, side, move);
      const id = `${name} beam ${n}, from ${side} m, ${move || 'standing'}`;
      assert.equal(j.inside, 0, `${id}: ${j.inside} frames with the hat inside the beam`);
      assert.ok(j.feet > j.start + 0.3, `${id}: no jump at all`);
      assert.ok(j.step < 0.3, `${id}: thrown ${j.step} m in one frame`);
      assert.ok(j.held <= 2, `${id}: hangs under the beam for ${j.held} frames`);
      assert.ok(j.end < j.under, `${id}: ends on the grass, not on the beam`);
      if (!move) assert.ok(j.hat > j.under - 0.15 && j.feet < j.start + 1.6, `${id}: the hat reaches the underside and no more: ${j.hat}, ${j.under}`);
      tried++;
    }
  }
  assert.equal(tried, 28);
});

test('Story 137 Beams: they stop nobody who walks under them, stands on them, jumps on them or steps off their side', () => {
  const run = island135();
  const { dbg } = run;
  run.stones.strike(0, 0, 1000);
  run.frame(150);
  const beam = run.get(`roads.find((r) => r.name === 'garden-walk')`);
  const mid = { x: (beam.beams[1].from.x + beam.beams[1].to.x) / 2, z: (beam.beams[1].from.z + beam.beams[1].to.z) / 2 };
  const across = { x: -beam.dir.z, z: beam.dir.x };
  const go = (from, frames, jump) => {
    run.calm();
    dbg.Physics.camYaw = Math.atan2(-across.x, -across.z);
    dbg.Physics.setTouchMove(0, -1, false);
    dbg.Physics.setTouchJump(!!jump);
    for (let i = 0; i < frames; i++) { run.frame(); run.calm(); }
    dbg.Physics.setTouchMove(0, 0, false);
    dbg.Physics.setTouchJump(false);
    return (dbg.P.x - mid.x) * across.x + (dbg.P.z - mid.z) * across.z;
  };
  run.put({ x: mid.x + across.x * 3, z: mid.z + across.z * 3 });
  assert.ok(go(0, 70) < -2, 'walks straight under');
  run.put(mid);
  dbg.P.y = beam.top;
  run.frame(30);
  assert.ok(Math.abs(dbg.P.y - beam.top) < 0.01 && dbg.P.onGround, 'stands on top');
  dbg.Physics.setTouchJump(true);
  let high = 0;
  for (let i = 0; i < 60; i++) { run.frame(); run.calm(); high = Math.max(high, dbg.P.y); }
  dbg.Physics.setTouchJump(false);
  assert.ok(high > beam.top + 1.9, `a full jump on top: ${high - beam.top}`);
  assert.ok(Math.abs(dbg.P.y - beam.top) < 0.01, 'and back on top');
  let last = 0;
  for (let i = 0; i < 90; i++) { // off the side: down to the grass, never thrown
    const now = go(0, 1);
    assert.ok(Math.abs(now - last) < 0.35, `frame ${i}: thrown ${now - last} m sideways`);
    last = now;
  }
  assert.ok(last < -1.5 && dbg.P.y < beam.top - 2.5, 'steps off the side to the grass');
});

test('Story 137 Beams: on slow frames too, no jump from the side slips the hat into a beam', () => {
  const run = island135();
  const { dbg } = run;
  run.stones.strike(0, 0, 1000);
  run.frame(150);
  const at = run.get(`(() => { const r = roads.find((q) => q.name === 'garden-walk'), b = r.beams[1];
    return { x: (b.from.x + b.to.x) / 2, z: (b.from.z + b.to.z) / 2, ux: r.dir.x, uz: r.dir.z, top: r.top }; })()`);
  const under = at.top - 0.4;
  for (let mm = -40; mm <= 60; mm += 5) { // the hat so far above the underside, just out of the beam's reach, rising towards it
    run.calm();
    run.put({ x: at.x - at.uz * 1.45, z: at.z + at.ux * 1.45 });
    Object.assign(dbg.P, { y: under - 2.15 + mm / 1000, vx: at.uz * 11.2, vz: -at.ux * 11.2, vy: 6, onGround: false });
    for (let i = 1; i <= 6; i++) {
      dbg.Physics.updatePlayer(0.05, 100 + i * 0.05, dbg.player, []);
      const across = Math.abs(-(dbg.P.x - at.x) * at.uz + (dbg.P.z - at.z) * at.ux);
      assert.ok(across > 0.9 || dbg.P.y + 2.15 < under + 0.03, `from ${mm} mm: ${dbg.P.y + 2.15 - under} m inside in frame ${i}`);
    }
  }
});

test('Story 137 In view: in every frame the stones are told where the player\'s feet are', () => {
  const run = island135();
  const shader = { uniforms: {}, fragmentShader: '' };
  all137(run, (o) => o.name === 'dead-ruins')[0].material.onBeforeCompile(shader);
  for (const p of [{ x: 20, z: 150 }, { x: -46, z: 80 }]) {
    run.calm();
    run.put(p);
    run.frame();
    const { x, y, z } = shader.uniforms.uFeet.value;
    assert.ok(Math.hypot(x - p.x, y - run.dbg.heightAt(p.x, p.z), z - p.z) < 0.01, `${x}, ${y}, ${z}`);
  }
  run.dbg.Physics.firstPerson = true; // through their own eyes there is nobody to show
  run.frame();
  assert.ok(shader.uniforms.uFeet.value.y > 1000, 'and nothing opens in first person');
});

test('Story 137 Beams: a beam that lands round a jumping player lets them fall out of it and never throws them', () => {
  const run = island135();
  const { dbg } = run;
  run.stones.strike(0, 0, 1000);
  run.frame(150);
  const at = run.get(`(() => { const r = roads.find((q) => q.name === 'garden-walk'), b = r.beams[1];
    return { x: (b.from.x + b.to.x) / 2, z: (b.from.z + b.to.z) / 2, ux: r.dir.x, uz: r.dir.z, top: r.top, group: b.group }; })()`);
  const solid = (on) => run.get(`setColliderGroup('${at.group}', ${on})`);
  for (const side of [0, 0.3, 0.9]) {
    for (const wait of [12, 20, 28]) { // on the way up, near the top, on the way down
      const id = `${side} m from its middle, ${wait} frames into the jump`;
      solid(false);
      run.put({ x: at.x - at.uz * side, z: at.z + at.ux * side });
      run.frame(5);
      const start = dbg.P.y;
      dbg.Physics.setTouchJump(true);
      let step = 0, high = 0;
      for (let i = 0; i < 70; i++) {
        if (i === wait) {
          solid(true);
          assert.ok(dbg.P.y + 2.15 > at.top - 0.4, `${id}: it lands round them`);
        }
        const { x, z } = dbg.P;
        run.calm();
        run.frame();
        step = Math.max(step, Math.hypot(dbg.P.x - x, dbg.P.z - z));
        high = Math.max(high, dbg.P.y - start);
      }
      dbg.Physics.setTouchJump(false);
      run.frame(30);
      assert.ok(step < 0.05, `${id}: thrown ${step} m in one frame`);
      assert.ok(high < 2.3 && Math.abs(dbg.P.y - start) < 0.1, `${id}: back on the grass`);
    }
  }
});

// ---- Story 136: waking a stone never hurts anyone ----

// How far a body's middle is from the line stone `s` takes as it rises.
const off136 = (s, p) => {
  const back = (s.x - p.x) * s.ux + (s.z - p.z) * s.uz;
  const a = Math.min(s.length - 0.7, Math.max(0, back));
  return Math.hypot(p.x - s.x + s.ux * a, p.z - s.z + s.uz * a);
};

// The island with harm counted and, so that only the easing can move them, nobody else walking by themselves.
function island136() {
  const run = island135();
  const harm = { calls: 0 };
  run.sandbox.damagePlayer = () => { harm.calls++; };
  run.sandbox.updateGlooms = run.sandbox.updateWild = run.sandbox.updateFollowers = () => {};
  run.frame(5);
  run.calm();
  run.dbg.wild.length = 0;
  run.dbg.followers.length = 0;
  const middle = (s) => ({ x: s.x - s.ux * (s.length / 2), z: s.z - s.uz * (s.length / 2) });
  const strike = (s) => run.stones.strike(middle(s).x, middle(s).z, 0);
  return { ...run, harm, middle, strike };
}

// Each makes one creature and returns its mesh, health and radius.
const CREATURES_136 = {
  'a friend': (run) => {
    run.dbg.addFollower(0, 0, 0);
    const f = run.dbg.followers.at(-1);
    return { mesh: f.mesh, hp: () => f.hp, radius: 0.5 };
  },
  'a wild animal': (run) => {
    for (let i = 0; i < 40 && !run.dbg.wild.length; i++) run.dbg.spawnWild();
    const w = run.dbg.wild[0];
    return { mesh: w.mesh, hp: () => w.hp, radius: 0.5 };
  },
  'a Gloom': (run) => {
    run.dbg.spawnGloom();
    const g = run.dbg.glooms.at(-1);
    g.tier = { ...g.tier, colRadius: undefined };
    return { mesh: g.mesh, hp: () => g.hp, radius: 0.65 };
  },
  'a Gloom of radius 1.25': (run) => {
    run.dbg.spawnGloom();
    const g = run.dbg.glooms.at(-1);
    g.tier = { ...g.tier, colRadius: 1.25 };
    return { mesh: g.mesh, hp: () => g.hp, radius: 1.25 };
  },
};

for (const who of ['the player', ...Object.keys(CREATURES_136)]) {
  for (const where of ['on a sleeping stone', 'at its base']) {
    test(`Story 136 AC 10: ${who} ${where} is eased out of the column's way and loses nothing`, () => {
      const run = island136();
      const { dbg } = run;
      const s = run.stone('garden-walk');
      const at = where === 'at its base' ? { x: s.x, z: s.z } : run.middle(s);
      const y = dbg.heightAt(at.x, at.z) + (where === 'at its base' ? 0 : 0.9);
      let pos = dbg.P, radius = 0.42, hp = () => dbg.P.hp;
      if (who === 'the player') {
        run.put(at);
        dbg.P.y = y;
      } else {
        const c = CREATURES_136[who](run);
        c.mesh.position.set(at.x, y, at.z);
        ({ radius, hp } = c);
        pos = c.mesh.position;
        run.put(run.past(s, 8));
      }
      const before = hp();
      run.strike(s);
      for (let f = 0; f < 90; f++) {
        const { x, z } = pos;
        run.frame();
        const step = Math.hypot(pos.x - x, pos.z - z);
        assert.ok(step <= 3.5 / 60 + 1e-6, `frame ${f}: stepped ${step}`);
      }
      assert.equal(s.state, 'awake');
      assert.ok(off136(s, pos) >= 0.7 + radius - 1e-6, `${off136(s, pos)} from its line`);
      assert.ok(hp() === before, `health ${hp()}, was ${before}`);
      assert.equal(run.harm.calls, 0);
      if (who === 'the player') assert.ok(dbg.player.position.x === dbg.P.x && dbg.player.position.z === dbg.P.z, 'drawn where they are');
    });
  }
}

test('Story 136 AC 9: from every post and stair top one first swing wakes the next stone and the player stays on top', () => {
  const run = island136();
  const { dbg, stones } = run;
  const roads = run.get('roads');
  const set = run.get('setColliderGroup');
  // stones up to `n` awake, the rest asleep, every beam down
  const reset = (road, n) => {
    for (const s of stones.stones) {
      if (s.road !== road.name) continue;
      const awake = s.n <= n;
      Object.assign(s, { state: awake ? 'awake' : 'asleep', angle: awake ? 0 : 90 });
      set(s.group, awake);
      set(s.asleep, !awake);
    }
    for (const b of stones.beams) {
      if (b.road !== road.name) continue;
      Object.assign(b, { state: 'down', slide: 0 });
      set(b.group, false);
    }
  };
  const failed = [];
  let swings = 0;
  for (const road of roads) {
    const { x, z } = road.stair;
    for (let post = 0; post < road.stones.length; post++) {
      const front = post ? 0.9 : 1.2;
      for (const along of [-0.3, 0, front]) {
        reset(road, post);
        stones.step(5);
        const t = 6 * post + along;
        const at = { x: x + road.dir.x * t, z: z + road.dir.z * t };
        run.put(at, Math.atan2(road.dir.x, road.dir.z));
        Object.assign(dbg.P, { y: road.top, meleeT: 0, meleeStep: 0, meleeBufT: 0, comboWindowT: 0, shotComboWindowT: 0, rollT: 0, rollCooldown: 0 });
        run.frame();
        run.calm();
        const next = run.stone(road.name, post + 1);
        assert.equal(dbg.meleeAttack(), true);
        const struck = next.state === 'rising';
        for (let f = 0; f < 60; f++) {
          run.calm();
          run.frame();
        }
        if (!struck || dbg.P.y !== road.top) failed.push(`${road.name} ${post} ${along}: ${struck ? 'fell' : 'no wake'}`);
        swings++;
      }
    }
  }
  assert.equal(swings, 138);
  assert.equal(failed.join('; '), '');
  assert.equal(run.harm.calls, 0);
});

test('Story 136: the player up on the post before a waking stone is not moved', () => {
  const run = island136();
  const { dbg } = run;
  const set = run.get('setColliderGroup');
  let posts = 0;
  for (const road of run.get('roads')) {
    for (let n = 1; n < road.stones.length; n++) {
      const post = run.stone(road.name, n);
      Object.assign(post, { state: 'awake', angle: 0 });
      set(post.group, true);
      set(post.asleep, false);
      const at = { x: post.x + post.ux * -0.9, z: post.z + post.uz * -0.9 }; // its edge nearest the next stone
      run.put(at);
      dbg.P.y = road.top;
      run.strike(run.stone(road.name, n + 1));
      for (let f = 0; f < 65; f++) {
        run.calm();
        run.frame();
      }
      assert.ok(Math.hypot(dbg.P.x - at.x, dbg.P.z - at.z) < 1e-9 && dbg.P.y === road.top, `${road.name} ${n}: moved`);
      posts++;
    }
  }
  assert.equal(posts, 32);
});

test('Story 136: easing goes on while a hit stops the game, and waits while it is paused', () => {
  const run = island136();
  const { dbg, doc } = run;
  const s = run.stone('garden-walk');
  run.put({ x: s.x, z: s.z });
  run.strike(s);
  const moved = () => {
    const { x, z } = dbg.P;
    run.frame();
    return Math.hypot(dbg.P.x - x, dbg.P.z - z);
  };
  run.get('hitStopT = 0.1');
  const held = moved();
  assert.ok(run.get('hitStopT') > 0, 'stopped');
  assert.ok(Math.abs(held - 3.5 / 60) < 1e-6, `eased ${held} in the stop`);
  assert.ok(dbg.player.position.x === dbg.P.x && dbg.player.position.z === dbg.P.z, 'drawn where they are');
  doc.getElementById('pauseBtn').click();
  assert.equal(moved(), 0, 'paused');
  doc.getElementById('resumeBtn').click();
  assert.ok(Math.abs(moved() - 3.5 / 60) < 1e-6, 'and goes on');
});

test('Story 136: a Gloom with no tier at the base of a stone is eased clear and the game goes on', () => {
  const run = island136();
  const c = CREATURES_136['a Gloom'](run);
  delete run.dbg.glooms.at(-1).tier; // as the plain Gloom made when enemies.js is missing
  const s = run.stone('garden-walk');
  c.mesh.position.set(s.x, run.dbg.heightAt(s.x, s.z), s.z);
  run.put(run.past(s, 8));
  run.strike(s);
  run.frame(90);
  assert.ok(off136(s, c.mesh.position) >= 0.7 + 0.65 - 1e-6, `${off136(s, c.mesh.position)} from its line`);
});

test('Story 136: creatures moving by themselves at a waking stone are clear of the column and nobody is hurt by it', () => {
  const run = island135();
  const { dbg } = run;
  const hurt = [];
  run.sandbox.damagePlayer = (_amount, source = 'gloom') => { if (source !== 'gloom') hurt.push(source); };
  for (const road of ['first-stone', 'garden-walk', 'long-road']) {
    const s = run.stone(road);
    run.calm();
    dbg.wild.length = 0;
    dbg.followers.length = 0;
    run.put({ x: s.x - s.uz * 5, z: s.z + s.ux * 5 });
    dbg.spawnGloom();
    dbg.addFollower(0, 0, 0);
    for (let i = 0; i < 40 && !dbg.wild.length; i++) dbg.spawnWild();
    const bodies = [['Gloom', dbg.glooms.at(-1)], ['friend', dbg.followers.at(-1)], ['wild animal', dbg.wild[0]]];
    for (const [, b] of bodies) b.mesh.position.set(s.x, dbg.heightAt(s.x, s.z), s.z);
    run.stones.strike(s.x - s.ux * (s.length / 2), s.z - s.uz * (s.length / 2), 0);
    for (let f = 1; s.state !== 'awake' && f < 90; f++) {
      run.frame();
      if (f < 36 || s.state !== 'rising') continue; // 0.6 s: by then even the biggest has been eased clear
      for (const [who, b] of bodies) {
        assert.ok(off136(s, b.mesh.position) >= 0.7 + 0.5 - 1e-6, `${road}, rising, frame ${f}: ${who} ${off136(s, b.mesh.position)} from its line`);
      }
    }
    assert.ok(s.state === 'awake', `${road}: ${s.state}`);
    for (let f = 0; f <= 15; f++) {
      if (f) run.frame();
      for (const [who, b] of bodies) {
        const off = Math.hypot(b.mesh.position.x - s.x, b.mesh.position.z - s.z);
        assert.ok(off >= 0.7 + 0.34 - 1e-6, `${road}, frame ${f}: ${who} ${off} from the column`);
      }
    }
  }
  assert.equal(hurt.join(), '');
});

test('Story 136: in the hub a swing on a high shape carries the player over its edge as before', () => {
  const run = boot132('');
  run.play();
  run.frame(5);
  const { dbg } = run;
  const rock = [...dbg.getNearbyColliders(0, 0, 200, [])]
    .find((c) => c.standable && !c.pad && c.r < 2 && c.topY - dbg.heightAt(c.x, c.z) > 0.8);
  assert.ok(rock, 'a high shape to stand on');
  dbg.glooms.length = 0;
  dbg.cocoons.length = 0;
  Object.assign(dbg.P, { x: rock.x, z: rock.z + rock.r, y: rock.topY, vx: 0, vy: 0, vz: 0, onGround: true, facing: 0, sprintBlend: 1 });
  dbg.P.vz = 11.2;
  assert.equal(dbg.meleeAttack(), true);
  run.frame(60);
  assert.ok(dbg.P.y < rock.topY - 0.5, `still at ${dbg.P.y}`);
});

test('Story 137 Game Feel: while playing, sleeping stones breathe and the dead ruins keep still', () => {
  const run = island135();
  const ruins = all137(run, (o) => o.name === 'dead-ruins')[0];
  const place = () => `${ruins.instanceMatrix.array.join()} ${ruins.position.x} ${ruins.position.y} ${ruins.position.z}`;
  const stones = matrices137(run);
  const still = place();
  run.frame(45);
  assert.ok(matrices137(run) !== stones, 'no stone in view moved in 0.75 s');
  assert.ok(place() === still, 'the dead ruins moved');
});

test('Story 132: the hub and the island keep the same lights, of every kind, at every quality', () => {
  for (const [hash, want] of [['', { HemisphereLight: 1, DirectionalLight: 1, PointLight: 3 }], ['#island', { HemisphereLight: 1, DirectionalLight: 1, PointLight: 1 }]]) {
    const run = boot132(hash);
    run.play();
    for (const quality of QUALITIES) {
      run.dbg.setQuality(quality);
      run.frame(10);
      const kinds = {};
      run.scene.traverse((o) => { if (/Light$/.test(o.constructor.name)) kinds[o.constructor.name] = (kinds[o.constructor.name] || 0) + 1; });
      assert.deepEqual(kinds, want, `${hash || 'hub'} on ${quality}`);
    }
  }
});

test('Story 132 AC1: nothing unseen holds the player back anywhere on the island or in the sea round it', () => {
  const run = island135();
  const held = [];
  let spots = 0;
  for (let out = 15; out <= 240; out += 15) {
    for (let turn = 0; turn < 24; turn++) {
      const p = { x: out * Math.sin((turn * Math.PI) / 12), z: out * Math.cos((turn * Math.PI) / 12) };
      run.put(p);
      run.calm();
      run.frame();
      if (near132(run, p.x, p.z, 1).length) continue; // something to see stands here
      spots++;
      if (Math.hypot(run.dbg.P.x - p.x, run.dbg.P.z - p.z) > 0.3) held.push(`${p.x.toFixed()}, ${p.z.toFixed()}`);
    }
  }
  assert.ok(spots > 250, `${spots} spots`);
  assert.equal(held.join('; '), '');
});
