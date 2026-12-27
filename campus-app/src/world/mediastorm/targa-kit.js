// Lightweight outdoor-lit Targa Sheet/coat builder adapted from mediastorm showcar.js + stagecraft.js
// Keeps the exact hand-sculpted multi-station loft geometry while rendering natively under NeutralToneMapping & outdoor sky!
import { T, V, TAU } from './kit.js';

const right = V(1, 0, 0);
const up = V(0, 1, 0);
const ahead = V(0, 0, -1);
const v1 = V();
const v2 = V();
const v3 = V();
const cache = new Map();

export function ink(hex, style = 0, choice = 0, scale = 1, detail = 0) {
  const c = hex?.isColor ? hex : new T.Color(hex);
  return [c.r, c.g, c.b, style, choice, scale, detail];
}

const paint = (v) => {
  if (Array.isArray(v)) return v;
  if (!cache.has(v)) cache.set(v, ink(v));
  return cache.get(v);
};

export const coat = (color, metal = 0.04, rough = 0.65, style = 0, glow = 0) =>
  ink(color, metal, rough, glow, style);
export const pitch = coat(0x0d1013, 0.067, 0.713);
export const trim = coat(0x303239, 0.118, 0.493);
export const seal = coat(0x16171a, 0.012, 0.82);
export const alloy = coat(0xa5a6a5, 0.863, 0.232);
export const fibre = coat(0x2f3134, 0.064, 0.854, 2);
export const lens = coat(0x333c40, 0.742, 0.087);
export const laminate = coat(0x31454a, 0.514, 0.063, 4);

const unit = [V(1, 0, 0), V(0, 1, 0), V(0, 0, 1)];
const asVec = (p) => (p.isVector3 ? p : V(...p));

export class Faces {
  constructor() {
    this.size = 0;
    this.capacity = 1024;
    this.vertices = new Float32Array(this.capacity * 15);
    this.index = [];
  }
  vertex(p, n, u, v, skin) {
    if (this.size === this.capacity) {
      this.capacity *= 2;
      const b = new Float32Array(this.capacity * 15);
      b.set(this.vertices);
      this.vertices = b;
    }
    const a = this.vertices;
    const i = this.size * 15;
    a[i] = p.x;
    a[i + 1] = p.y;
    a[i + 2] = p.z;
    a[i + 3] = n.x;
    a[i + 4] = n.y;
    a[i + 5] = n.z;
    a[i + 6] = u;
    a[i + 7] = v;
    for (let k = 0; k < 7; k++) a[i + 8 + k] = skin[k];
    return this.size++;
  }
  face(a, b, c, d, skin, width = a.distanceTo(b), height = b.distanceTo(c), normal = null, u0 = 0, v0 = 0) {
    const n = normal || v3.crossVectors(v1.subVectors(b, a), v2.subVectors(d, a)).normalize();
    const s = paint(skin);
    const i = this.vertex(a, n, u0, v0, s);
    this.vertex(b, n, u0 + width, v0, s);
    this.vertex(c, n, u0 + width, v0 + height, s);
    this.vertex(d, n, u0, v0 + height, s);
    this.index.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  tri(a, b, c, skin, normal = null) {
    const n = normal || v3.crossVectors(v1.subVectors(b, a), v2.subVectors(c, a)).normalize();
    const s = paint(skin);
    const i = this.vertex(a, n, 0, 0, s);
    this.vertex(b, n, a.distanceTo(b), 0, s);
    this.vertex(c, n, 0, a.distanceTo(c), s);
    this.index.push(i, i + 1, i + 2);
  }
  box(p, w, h, l, skin, r = right, u = up, f = ahead, caps = 63) {
    const corner = (x, y, z) =>
      p.clone().addScaledVector(r, x * w * 0.5).addScaledVector(u, y * h * 0.5).addScaledVector(f, z * l * 0.5);
    const A = corner(-1, -1, -1), B = corner(1, -1, -1), C = corner(1, 1, -1), D = corner(-1, 1, -1);
    const E = corner(-1, -1, 1), F = corner(1, -1, 1), G = corner(1, 1, 1), H = corner(-1, 1, 1);
    if (caps & 1) this.face(A, B, C, D, skin, w, h);
    if (caps & 2) this.face(F, E, H, G, skin, w, h);
    if (caps & 4) this.face(B, F, G, C, skin, l, h);
    if (caps & 8) this.face(E, A, D, H, skin, l, h);
    if (caps & 16) this.face(D, C, G, H, skin, w, l);
    if (caps & 32) this.face(E, F, B, A, skin, w, l);
  }
  block(x, y, z, w, h, l, skin, caps = 31) {
    this.box(V(x, y, z), w, h, l, skin, right, up, ahead, caps);
  }
  beam(a, b, w, h, skin, axis = up, caps = 63) {
    const f = V().subVectors(b, a);
    const len = f.length();
    if (len < 1e-6) return;
    f.multiplyScalar(1 / len);
    const r = V().crossVectors(f, Math.abs(f.dot(axis)) < 0.999 ? axis : ahead).normalize();
    const u = V().crossVectors(r, f);
    this.box(V().addVectors(a, b).multiplyScalar(0.5), w, h, len, skin, r, u, f, caps);
  }
  rod(a, b, r, skin, n = 8, r2 = r) {
    const f = V().subVectors(b, a);
    const len = f.length();
    if (len < 1e-6) return;
    f.multiplyScalar(1 / len);
    const rx = V().crossVectors(f, Math.abs(f.x) < 0.98 ? unit[0] : unit[1]).normalize();
    const ry = V().crossVectors(f, rx);
    const s = paint(skin);
    const start = this.size;
    for (let j = 0; j <= n; j++) {
      const ang = (j * TAU) / n;
      const cx = Math.cos(ang), cy = Math.sin(ang);
      const norm = rx.clone().multiplyScalar(cx).addScaledVector(ry, cy).normalize();
      this.vertex(a.clone().addScaledVector(norm, r), norm, j / n, 0, s);
      this.vertex(b.clone().addScaledVector(norm, r2), norm, j / n, len, s);
    }
    for (let j = 0; j < n; j++) {
      const k = start + j * 2;
      this.index.push(k, k + 1, k + 3, k, k + 3, k + 2);
    }
  }
  geometry() {
    // Enforce 100% consistent winding-to-normal parity on ALL triangles (loft, strip, panel, face, tri)
    // so DoubleSide never flips gl_FrontFacing normals downward on mirrored s=-1 halves!
    const v = this.vertices;
    const idx = this.index;
    for (let ii = 0; ii < idx.length; ii += 3) {
      const i0 = idx[ii], i1 = idx[ii + 1], i2 = idx[ii + 2];
      const a = i0 * 15, b = i1 * 15, c = i2 * 15;
      const ux = v[b] - v[a], uy = v[b + 1] - v[a + 1], uz = v[b + 2] - v[a + 2];
      const wx = v[c] - v[a], wy = v[c + 1] - v[a + 1], wz = v[c + 2] - v[a + 2];
      const fx = uy * wz - uz * wy;
      const fy = uz * wx - ux * wz;
      const fz = ux * wy - uy * wx;
      const nx = v[a + 3] + v[b + 3] + v[c + 3];
      const ny = v[a + 4] + v[b + 4] + v[c + 4];
      const nz = v[a + 5] + v[b + 5] + v[c + 5];
      if (fx * nx + fy * ny + fz * nz < 0) {
        idx[ii + 1] = i2;
        idx[ii + 2] = i1;
      }
    }
    const buf = new T.InterleavedBuffer(this.vertices.subarray(0, this.size * 15), 15);
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.InterleavedBufferAttribute(buf, 3, 0));
    g.setAttribute('normal', new T.InterleavedBufferAttribute(buf, 3, 3));
    g.setAttribute('uv', new T.InterleavedBufferAttribute(buf, 2, 6));
    g.setAttribute('color', new T.InterleavedBufferAttribute(buf, 3, 8));
    g.setAttribute('part', new T.InterleavedBufferAttribute(buf, 4, 11));
    g.setIndex(idx);
    g.computeBoundingSphere();
    return g;
  }
}

export class Sheet extends Faces {
  piece() {}
  polygon(points, material, n) {
    const p = points.map(asVec);
    for (let i = 1; i < p.length - 1; i++) this.tri(p[0], p[i], p[i + 1], material, n);
  }
  panel(points, material, hint, lip = 0.005) {
    const p = points.map(asVec);
    const len = p.length;
    let n = V();
    for (let i = 1; i < len - 1; i++) {
      n.crossVectors(p[i].clone().sub(p[0]), p[i + 1].clone().sub(p[0]));
      if (n.lengthSq() > 1e-12) break;
    }
    if (n.lengthSq() < 1e-12) return;
    n.normalize();
    if (hint && n.dot(asVec(hint)) < 0) {
      n.negate();
      p.reverse();
    }
    if (!lip) {
      this.polygon(p, material, n);
      return;
    }
    const outside = p.map((a, i) => p[(i + 1) % len].clone().sub(a).normalize().cross(n).normalize());
    const edge = (a, i, k) => {
      const r = outside[(i + len - 1) % len].clone().add(outside[i]);
      const den = Math.max(0.426, r.dot(outside[i]));
      return a.clone().addScaledVector(r, (-lip * k) / den);
    };
    const shoulder = p.map((a, i) => edge(a, i, 0.92));
    const corners = p.map((a, i) => edge(a, i, 0.189).addScaledVector(n, -lip * 0.251));
    this.polygon(shoulder, material, n);
    for (let i = 0; i < len; i++) {
      const j = (i + 1) % len;
      const a = p[i].clone().addScaledVector(n, -lip * 1.045);
      const b = p[j].clone().addScaledVector(n, -lip * 1.045);
      const flat = outside[i];
      const mid = flat.clone().lerp(n, 0.54).normalize();
      const start = this.size;
      const end = (v, t, z, q) => {
        this.vertex(v, t, 0, q, material);
        this.vertex(z, t, 1, q, material);
      };
      end(shoulder[i], n, shoulder[j], 0);
      end(corners[i], mid, corners[j], 0.5);
      end(a, flat, b, 1);
      for (let k = start; k < start + 4; k += 2) this.index.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  }
  loft(n, m, surface, material) {
    const at = (x, y) => asVec(surface(Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))));
    const h = 0.004;
    const startVert = this.size;
    const startIdx = this.index.length;
    for (let j = 0; j <= m; j++) {
      for (let i = 0; i <= n; i++) {
        const x = i / n;
        const y = j / m;
        const pt = at(x, y);
        const a = at(x + h, y).sub(at(x - h, y));
        const b = at(x, y + h).sub(at(x, y - h));
        const norm = a.cross(b);
        if (norm.lengthSq() > 1e-18) norm.normalize();
        else norm.set(0, 1, 0);
        const k = this.vertex(pt, norm, x, y, material);
        if (j && i) this.index.push(k - n - 2, k - n - 1, k, k - n - 2, k, k - 1);
      }
    }
    // Recompute smooth area-weighted vertex normals directly from the loft mesh triangles so zero
    // vertex ever falls back to (0, 1, 0) on vertical doors, rocker panels, or front bumper lips!
    const v = this.vertices;
    const vCount = this.size - startVert;
    const acc = new Float32Array(vCount * 3);
    for (let ii = startIdx; ii < this.index.length; ii += 3) {
      const i0 = this.index[ii], i1 = this.index[ii + 1], i2 = this.index[ii + 2];
      const a0 = i0 * 15, b0 = i1 * 15, c0 = i2 * 15;
      const ux = v[b0] - v[a0], uy = v[b0 + 1] - v[a0 + 1], uz = v[b0 + 2] - v[a0 + 2];
      const wx = v[c0] - v[a0], wy = v[c0 + 1] - v[a0 + 1], wz = v[c0 + 2] - v[a0 + 2];
      const fx = uy * wz - uz * wy;
      const fy = uz * wx - ux * wz;
      const fz = ux * wy - uy * wx;
      for (const idxV of [i0, i1, i2]) {
        const l = (idxV - startVert) * 3;
        acc[l] += fx;
        acc[l + 1] += fy;
        acc[l + 2] += fz;
      }
    }
    let dotSum = 0;
    let cnt = 0;
    for (let lv = 0; lv < vCount; lv++) {
      const ax = acc[lv * 3], ay = acc[lv * 3 + 1], az = acc[lv * 3 + 2];
      const len = Math.hypot(ax, ay, az);
      const o = (startVert + lv) * 15;
      if (len > 1e-12) {
        v[o + 3] = ax / len;
        v[o + 4] = ay / len;
        v[o + 5] = az / len;
      }
      const px = v[o], py = v[o + 1] - 0.42, pz = v[o + 2];
      dotSum += v[o + 3] * px + v[o + 4] * py + v[o + 5] * pz;
      cnt++;
    }
    if (cnt > 0 && dotSum < 0) {
      for (let vi = startVert; vi < this.size; vi++) {
        const o = vi * 15;
        v[o + 3] = -v[o + 3];
        v[o + 4] = -v[o + 4];
        v[o + 5] = -v[o + 5];
      }
    }
  }
  strip(a, b, material) {
    for (let i = 1; i < a.length; i++) {
      this.face(asVec(a[i - 1]), asVec(a[i]), asVec(b[i]), asVec(b[i - 1]), material);
    }
  }
  line(points, r, material, width = 0, axis) {
    const list = points.map(asVec);
    for (let i = 1; i < list.length; i++) {
      if (width > 0) this.beam(list[i - 1], list[i], width, 2 * r, material, axis);
      else this.rod(list[i - 1], list[i], r, material, 8);
    }
  }
  button(start, end, r, material, n = 14, r2 = r) {
    const a = asVec(start), b = asVec(end);
    const f = V().subVectors(b, a).normalize();
    const x = f.clone().cross(Math.abs(f.x) < 0.98 ? unit[0] : unit[1]).normalize();
    const y = f.clone().cross(x);
    const face = [];
    for (let j = 0; j < n; j++) {
      const t = (j * TAU) / n;
      face.push(b.clone().addScaledVector(x, Math.cos(t) * r2).addScaledVector(y, Math.sin(t) * r2));
    }
    this.rod(a, b, r, material, n, r2);
    this.polygon(face, material, f);
  }
  bolster(rows, mat, segments = 3) {
    let prev;
    const loops = [];
    for (const [y, w, d, x, z, k] of rows) {
      const t = Math.min(w, d, k);
      const loop = [];
      for (let i = 0; i < 4; i++) {
        for (let j = 0; j <= segments; j++) {
          const a = ((i + j / segments) * Math.PI) / 2;
          const dx = i === 0 || i === 3 ? 1 : -1;
          const dz = i < 2 ? 1 : -1;
          loop.push(V(x + dx * (w - t) + t * Math.cos(a), y, z + dz * (d - t) + t * Math.sin(a)));
        }
      }
      if (prev) this.strip([...prev, prev[0]], [...loop, loop[0]], mat);
      loops.push(loop);
      prev = loop;
    }
    this.polygon(loops[0], mat);
    this.polygon(prev.slice().reverse(), mat);
  }
}

export function createOutdoorTargaMaterial(glass = false) {
  if (!glass) {
    // Rich deep automotive Ferrari-crimson clearcoat with corrected smooth loft normals on BOTH halves
    const mat = new T.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.18,
      metalness: 0.05,
      clearcoat: 0.82,
      clearcoatRoughness: 0.06,
      envMapIntensity: 0.28,
      side: T.DoubleSide,
    });
    mat.customProgramCacheKey = () => 'xjut-targa-body-parity-v7';
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader =
        'attribute vec4 part;\nvarying vec4 vTargaPart;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvTargaPart = part;'
        );
      shader.fragmentShader =
        'varying vec4 vTargaPart;\n' +
        shader.fragmentShader
          .replace(
            '#include <color_fragment>',
            `
            #include <color_fragment>
            if (abs(vTargaPart.w - 3.0) < 0.6) {
              diffuseColor.rgb = vec3(clamp(diffuseColor.r * 1.18, 0.20, 0.72), 0.006, 0.008);
            }
            `
          )
          .replace(
            '#include <metalnessmap_fragment>',
            'float isRedPaint = step(2.5, vTargaPart.w) * step(vTargaPart.w, 3.5);\nfloat metalnessFactor = mix(clamp(vTargaPart.x * 0.35, 0.0, 0.62), 0.04, isRedPaint);'
          )
          .replace(
            '#include <roughnessmap_fragment>',
            'float isRedR = step(2.5, vTargaPart.w) * step(vTargaPart.w, 3.5);\nfloat roughnessFactor = mix(clamp(vTargaPart.y, 0.22, 1.0), 0.22, isRedR);'
          )
          .replace(
            '#include <emissivemap_fragment>',
            '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vTargaPart.z * 0.9;'
          );
    };
    return mat;
  }
  const mat = new T.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.06,
    metalness: 0.25,
    clearcoat: 0.85,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
    side: T.DoubleSide,
    envMapIntensity: 0.55,
  });
  mat.customProgramCacheKey = () => 'xjut-targa-glass-v4';
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'attribute vec4 part;\nvarying vec4 vTargaPart;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvTargaPart = part;'
      );
    shader.fragmentShader =
      'varying vec4 vTargaPart;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
        float tNv = clamp(abs(dot(normalize(vViewPosition), normal)), 0.0, 1.0);
        diffuseColor.a = clamp(0.32 + 0.42 * pow(1.0 - tNv, 2.4), 0.24, 0.78);
        #include <opaque_fragment>
        `
      );
  };
  return mat;
}
