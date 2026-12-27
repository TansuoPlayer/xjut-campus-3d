import * as THREE from 'three';
import { bounds, campusWaterBodies } from './layout';

export interface SolidAABB {
  t: 0;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  h: number;
  base: number;
  tag: string;
  disabled?: boolean;
}

export interface SolidOBB {
  t: 1;
  cx: number;
  cz: number;
  hw: number;
  hd: number;
  c: number;
  s: number;
  h: number;
  base?: number;
  tag: string;
  disabled?: boolean;
}

export interface SolidPoly {
  t: 2;
  pts: Array<[number, number]>;
  h: number;
  base?: number;
  tag: string;
  disabled?: boolean;
}

export type SolidCollider = SolidAABB | SolidOBB | SolidPoly;

export interface StepsSurface {
  t: 'steps';
  x0: number;
  z0: number;
  axis: 'x' | 'z';
  dir: 1 | -1;
  ux?: number;
  uz?: number;
  n: number;
  rise: number;
  run: number;
  c0: number;
  c1: number;
  top: 'start' | 'end';
  tag: string;
}

export interface FlatSurface {
  t: 'flat';
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  pts?: Array<[number, number]>;
  h: number;
  tag: string;
}

export type WalkSurface = StepsSurface | FlatSurface;

export interface WaterZone {
  pts: Array<[number, number]>;
  tag: string;
}

export interface SafeSpot {
  x: number;
  z: number;
  name: string;
}

export interface CollisionSystem {
  solids: SolidCollider[];
  surfaces: WalkSurface[];
  waters: WaterZone[];
  addAABB: (minX: number, maxX: number, minZ: number, maxZ: number, h: number, tag?: string, base?: number) => void;
  addOBB: (cx: number, cz: number, hw: number, hd: number, rot: number, h: number, tag?: string) => void;
  addPoly: (pts: Array<[number, number]>, h: number, tag?: string) => void;
  addWater: (pts: Array<[number, number]>, tag?: string) => void;
  addSteps: (o: Omit<StepsSurface, 't' | 'top' | 'tag'> & { top?: 'start' | 'end'; tag?: string }) => void;
  addPlatform: (minX: number, maxX: number, minZ: number, maxZ: number, h: number, tag?: string) => void;
  addPlatformPoly: (pts: Array<[number, number]>, h: number, tag?: string) => void;
  addSafe: (x: number, z: number, name: string) => void;
  setSolidEnabled: (tag: string, enabled: boolean) => void;
  ground: (x: number, z: number, feet: number) => number;
  blocked: (x: number, z: number, r: number, feet: number) => { tag?: string } | null;
  waterHit: (x: number, z: number, r: number) => boolean;
  safe: (x: number, z: number, r?: number) => boolean;
  findSafe: (x: number, z: number, r?: number) => { x: number; z: number; fallback?: string } | null;
  sweep: (x: number, z: number, dx: number, dz: number, r: number, feet: number) => { x: number; z: number; hitX: boolean; hitZ: boolean };
  nearest: (x: number, z: number) => string | null;
  debug: (scene: THREE.Scene, on: boolean) => void;
  inBounds: (x: number, z: number) => boolean;
  counts: () => { solids: number; surfaces: number; waters: number; safes: number };
  safes: () => SafeSpot[];
  list: () => Array<{ t: number; tag: string; h: number }>;
  STEP_UP: number;
}

const STEP_UP = 0.55;
const BASE_G = 0.16;

export function createCollisionSystem(): CollisionSystem {
  const solids: SolidCollider[] = [];
  const surfaces: WalkSurface[] = [];
  const waters: WaterZone[] = [];
  const safeList: SafeSpot[] = [];

  const addAABB = (minX: number, maxX: number, minZ: number, maxZ: number, h: number, tag = 'solid', base = 0) => {
    solids.push({ t: 0, minX, maxX, minZ, maxZ, h, base, tag });
  };
  const addOBB = (cx: number, cz: number, hw: number, hd: number, rot: number, h: number, tag = 'obb') => {
    solids.push({ t: 1, cx, cz, hw, hd, c: Math.cos(rot), s: Math.sin(rot), h, tag });
  };
  const addPoly = (pts: Array<[number, number]>, h: number, tag = 'poly') => {
    solids.push({ t: 2, pts, h, tag });
  };
  const addWater = (pts: Array<[number, number]>, tag = 'water') => {
    waters.push({ pts, tag });
  };
  const addSteps = (o: Omit<StepsSurface, 't' | 'top' | 'tag'> & { top?: 'start' | 'end'; tag?: string }) => {
    surfaces.push({
      t: 'steps',
      x0: o.x0,
      z0: o.z0,
      axis: o.axis,
      dir: o.dir,
      ux: o.ux,
      uz: o.uz,
      n: o.n,
      rise: o.rise,
      run: o.run,
      c0: o.c0,
      c1: o.c1,
      top: o.top || 'end',
      tag: o.tag || 'steps',
    });
  };
  const addPlatform = (minX: number, maxX: number, minZ: number, maxZ: number, h: number, tag = 'platform') => {
    surfaces.push({ t: 'flat', minX, maxX, minZ, maxZ, h, tag });
  };
  const addPlatformPoly = (pts: Array<[number, number]>, h: number, tag = 'platform') => {
    surfaces.push({ t: 'flat', minX: 0, maxX: 0, minZ: 0, maxZ: 0, pts, h, tag });
  };
  const addSafe = (x: number, z: number, name: string) => {
    safeList.push({ x, z, name });
  };
  const setSolidEnabled = (tag: string, enabled: boolean) => {
    for (let i = 0; i < solids.length; i++) {
      if (solids[i].tag === tag) solids[i].disabled = !enabled;
    }
  };

  function surfH(s: WalkSurface, x: number, z: number): number {
    if (s.t === 'flat') {
      if (s.pts) return polyHit(s.pts, x, z, 0) ? s.h : -1;
      return x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ ? s.h : -1;
    }
    let d: number;
    let cross: number;
    if (s.ux !== undefined && s.uz !== undefined) {
      const dx = x - s.x0;
      const dz = z - s.z0;
      d = dx * s.ux + dz * s.uz;
      cross = -dx * s.uz + dz * s.ux;
    } else {
      const along = s.axis === 'x' ? x : z;
      cross = s.axis === 'x' ? z : x;
      d = (along - (s.axis === 'x' ? s.x0 : s.z0)) * s.dir;
    }
    if (cross < s.c0 || cross > s.c1) return -1;
    if (d < 0 || d > s.n * s.run) return -1;
    const i = Math.min(s.n - 1, Math.floor(d / s.run));
    return s.top === 'start' ? (s.n - i) * s.rise : (i + 1) * s.rise;
  }

  function polyHit(pts: Array<[number, number]>, x: number, z: number, r: number): boolean {
    let inn = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i][0];
      const zi = pts[i][1];
      const xj = pts[j][0];
      const zj = pts[j][1];
      if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inn = !inn;
      const ex = xj - xi;
      const ez = zj - zi;
      const len2 = ex * ex + ez * ez;
      const t = len2 ? Math.max(0, Math.min(1, ((x - xi) * ex + (z - zi) * ez) / len2)) : 0;
      const px = xi + ex * t - x;
      const pz = zi + ez * t - z;
      if (px * px + pz * pz < r * r) return true;
    }
    return inn;
  }

  function inside(b: SolidCollider, x: number, z: number, r: number): boolean {
    if (b.t === 0) return x > b.minX - r && x < b.maxX + r && z > b.minZ - r && z < b.maxZ + r;
    if (b.t === 1) {
      const dx = x - b.cx;
      const dz = z - b.cz;
      const lx = dx * b.c + dz * b.s;
      const lz = -dx * b.s + dz * b.c;
      return lx > -b.hw - r && lx < b.hw + r && lz > -b.hd - r && lz < b.hd + r;
    }
    return polyHit(b.pts, x, z, r);
  }

  const ground = (x: number, z: number, feet: number): number => {
    let g = BASE_G;
    for (let i = 0; i < surfaces.length; i++) {
      const h = surfH(surfaces[i], x, z);
      if (h >= 0 && h <= feet + STEP_UP && h > g) g = h;
    }
    for (let j = 0; j < solids.length; j++) {
      const b = solids[j];
      if (b.disabled) continue;
      if (b.h <= feet + STEP_UP && (b.base || 0) <= feet + STEP_UP && inside(b, x, z, 0)) {
        g = Math.max(g, b.h);
      }
    }
    return g;
  };

  const waterHit = (x: number, z: number, r: number): boolean => {
    for (let i = 0; i < waters.length; i++) {
      if (polyHit(waters[i].pts, x, z, r)) return true;
    }
    return false;
  };

  const blocked = (x: number, z: number, r: number, feet: number): { tag?: string } | null => {
    for (let i = 0; i < solids.length; i++) {
      const b = solids[i];
      if (b.disabled) continue;
      if ((b.base || 0) > feet + 1.7) continue;
      if (b.h > feet + STEP_UP && inside(b, x, z, r)) return b;
    }
    for (let j = 0; j < surfaces.length; j++) {
      const h = surfH(surfaces[j], x, z);
      if (h > feet + STEP_UP) return surfaces[j];
    }
    // Walkable bridges and elevated boardwalks over water sit >= 0.35m above ground
    if (waterHit(x, z, r) && ground(x, z, feet) < 0.35) return { tag: 'water' };
    return null;
  };

  const inBounds = (x: number, z: number): boolean =>
    x >= bounds.minX && x <= bounds.maxX && z >= bounds.minZ && z <= bounds.maxZ;

  const safe = (x: number, z: number, r = 0.34): boolean => inBounds(x, z) && !blocked(x, z, r, 0);

  const findSafe = (x: number, z: number, r = 0.34) => {
    if (safe(x, z, r)) return { x, z };
    for (let rad = 2; rad <= 60; rad += 2) {
      for (let a = 0; a < 16; a++) {
        const ang = (a / 16) * Math.PI * 2;
        const nx = x + Math.cos(ang) * rad;
        const nz = z + Math.sin(ang) * rad;
        if (safe(nx, nz, r)) return { x: nx, z: nz };
      }
    }
    for (const s of safeList) {
      if (safe(s.x, s.z, r)) return { x: s.x, z: s.z, fallback: s.name };
    }
    return null;
  };

  const sweep = (x: number, z: number, dx: number, dz: number, r: number, feet: number) => {
    const dist = Math.hypot(dx, dz);
    const n = Math.max(1, Math.min(8, Math.ceil(dist / (r * 0.5))));
    const sx = dx / n;
    const sz = dz / n;
    let cx = x;
    let cz = z;
    let hitX = false;
    let hitZ = false;
    for (let i = 0; i < n; i++) {
      if (!blocked(cx + sx, cz, r, feet)) cx += sx;
      else hitX = true;
      if (!blocked(cx, cz + sz, r, feet)) cz += sz;
      else hitZ = true;
    }
    return { x: cx, z: cz, hitX, hitZ };
  };

  const nearest = (x: number, z: number): string | null => {
    let best: SolidCollider | null = null;
    let bd = 1e9;
    for (const b of solids) {
      const cx = b.t === 0 ? (b.minX + b.maxX) / 2 : b.t === 1 ? b.cx : b.pts[0][0];
      const cz = b.t === 0 ? (b.minZ + b.maxZ) / 2 : b.t === 1 ? b.cz : b.pts[0][1];
      const d = (cx - x) * (cx - x) + (cz - z) * (cz - z);
      if (d < bd) {
        bd = d;
        best = b;
      }
    }
    return best ? best.tag : null;
  };

  let dbg: THREE.Group | null = null;
  const debug = (scene: THREE.Scene, on: boolean) => {
    if (dbg) {
      scene.remove(dbg);
      dbg.traverse((o) => {
        if ((o as THREE.LineSegments).geometry) (o as THREE.LineSegments).geometry.dispose();
      });
      dbg = null;
    }
    if (!on) return;
    const grp = new THREE.Group();
    const mats = { solid: 0xff5040, obb: 0xff9020, poly: 0xff5040, steps: 0x40e070, flat: 0x40e070, water: 0x30a0ff, safe: 0xffff40 };
    const lines = (pts: Array<[number, number]>, y: number, color: number, close: boolean) => {
      const g = new THREE.BufferGeometry();
      const arr: number[] = [];
      for (let i = 0; i < pts.length; i++) {
        if (!close && i === pts.length - 1) break;
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        arr.push(a[0], y, a[1], b[0], y, b[1]);
      }
      g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
      grp.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color })));
    };
    solids.forEach((b) => {
      if (b.t === 0) lines([[b.minX, b.minZ], [b.maxX, b.minZ], [b.maxX, b.maxZ], [b.minX, b.maxZ]], b.h, mats.solid, true);
      else if (b.t === 1) {
        const p: Array<[number, number]> = [[-b.hw, -b.hd], [b.hw, -b.hd], [b.hw, b.hd], [-b.hw, b.hd]].map((q) => [
          b.cx + q[0] * b.c - q[1] * b.s,
          b.cz + q[0] * b.s + q[1] * b.c,
        ]);
        lines(p, b.h, mats.obb, true);
      } else lines(b.pts, b.h, mats.poly, true);
    });
    surfaces.forEach((s) => {
      if (s.t === 'flat') lines([[s.minX, s.minZ], [s.maxX, s.minZ], [s.maxX, s.maxZ], [s.minX, s.maxZ]], s.h, mats.flat, true);
      else {
        const w = s.axis === 'x' ? [s.x0, s.x0 + s.dir * s.n * s.run] : [s.c0, s.c1];
        const v = s.axis === 'x' ? [s.c0, s.c1] : [s.z0, s.z0 + s.dir * s.n * s.run];
        lines([[w[0], v[0]], [w[1], v[0]], [w[1], v[1]], [w[0], v[1]]], s.n * s.rise, mats.steps, true);
      }
    });
    waters.forEach((w) => lines(w.pts, 0.3, mats.water, true));
    safeList.forEach((s) => lines([[s.x - 1, s.z - 1], [s.x + 1, s.z - 1], [s.x + 1, s.z + 1], [s.x - 1, s.z + 1]], 0.4, mats.safe, true));
    scene.add(grp);
    dbg = grp;
  };

  for (const wb of campusWaterBodies) {
    if (wb.pts.length >= 3) {
      addWater(wb.pts, wb.tag || wb.id);
    }
  }

  return {
    solids,
    surfaces,
    waters,
    addAABB,
    addOBB,
    addPoly,
    addWater,
    addSteps,
    addPlatform,
    addPlatformPoly,
    addSafe,
    setSolidEnabled,
    ground,
    blocked,
    waterHit,
    safe,
    findSafe,
    sweep,
    nearest,
    debug,
    inBounds,
    counts: () => ({ solids: solids.length, surfaces: surfaces.length, waters: waters.length, safes: safeList.length }),
    safes: () => safeList.filter((s) => safe(s.x, s.z, 0.34)),
    list: () => solids.map((b) => ({ t: b.t, tag: b.tag, h: b.h })),
    STEP_UP,
  };
}
