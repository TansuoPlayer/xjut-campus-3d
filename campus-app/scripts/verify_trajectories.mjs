import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildings,
  campusWaterBodies,
  isOnAnyRoad,
  walkPaths,
} from '../src/world/layout.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const MODELS_DIR = path.join(ROOT, 'public', 'assets', 'models');
const ELEMENTS_SRC = fs.readFileSync(path.join(ROOT, 'src', 'world', 'elements.ts'), 'utf8');

function pointInPoly(px, pz, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i];
    const [xj, zj] = pts[j];
    const hit = zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi;
    if (hit) inside = !inside;
  }
  return inside;
}

function getBuildingAABBs() {
  const boxes = [];
  for (const b of buildings) {
    if (b.kind === 'teaching') {
      const sx = b.high.x < 0 ? -1 : 1;
      const sz = b.z < 0 ? -1 : 1;
      const hHalfD = b.high.d / 2;
      const lHalfD = b.low.d / 2;
      const lz = b.low.z ?? b.low._z ?? (b.low.south ? b.z + hHalfD + lHalfD + 10 : b.z - hHalfD - lHalfD - 10);
      boxes.push({
        id: `${b.id}-high`,
        minX: b.high.x - b.high.w / 2,
        maxX: b.high.x + b.high.w / 2,
        minZ: b.z - hHalfD,
        maxZ: b.z + hHalfD,
      });
      // Connector bridge + 4-skylight wing (|X| 31..56, |Z| 70..92)
      boxes.push({
        id: `${b.id}-link`,
        minX: Math.min(sx * 31, sx * 56),
        maxX: Math.max(sx * 31, sx * 56),
        minZ: Math.min(sz * 70, sz * 92),
        maxZ: Math.max(sz * 70, sz * 92),
      });
      boxes.push({
        id: `${b.id}-low`,
        minX: b.low.x - b.low.w / 2,
        maxX: b.low.x + b.low.w / 2,
        minZ: lz - lHalfD,
        maxZ: lz + lHalfD,
      });
    } else if (b.kind === 'canteen') {
      // A10 main building + A11 east boiler yard + south underground garage ramp
      boxes.push({
        id: b.id,
        minX: b.x - b.w / 2,
        maxX: b.x + b.w / 2,
        minZ: b.z - b.d / 2,
        maxZ: b.z + b.d / 2,
      });
      boxes.push({ id: 'A11-boiler', minX: 255.0, maxX: 271.0, minZ: 27.5, maxZ: 105.5 });
      boxes.push({ id: 'A10-garage-ramp', minX: 236.5, maxX: 272.5, minZ: 111.0, maxZ: 119.0 });
    } else if (b.kind === 'dorm' && b.court === 'E') {
      // Open-east E-shape: solid west spine + 3 horizontal wings (N, Mid, S)
      const xW = b.x - b.w / 2;
      const xE = b.x + b.w / 2;
      const zN = b.z - b.d / 2;
      const zS = b.z + b.d / 2;
      const barD = 18;
      boxes.push({ id: `${b.id}-west`, minX: xW, maxX: xW + 16, minZ: zN, maxZ: zS });
      boxes.push({ id: `${b.id}-n`, minX: xW, maxX: xE, minZ: zN, maxZ: zN + barD });
      boxes.push({ id: `${b.id}-mid`, minX: xW, maxX: xE, minZ: b.z - barD / 2, maxZ: b.z + barD / 2 });
      boxes.push({ id: `${b.id}-s`, minX: xW, maxX: xE, minZ: zS - barD, maxZ: zS });
    } else if (b.kind === 'pool' && b.diamond) {
      // Inscribed square approx for 45deg diamond
      const r = b.w * 0.5;
      boxes.push({ id: b.id, minX: b.x - r, maxX: b.x + r, minZ: b.z - r, maxZ: b.z + r });
    } else {
      boxes.push({
        id: b.id,
        minX: b.x - b.w / 2,
        maxX: b.x + b.w / 2,
        minZ: b.z - b.d / 2,
        maxZ: b.z + b.d / 2,
      });
    }
  }
  return boxes;
}

const aabbs = getBuildingAABBs();

function hitBuilding(x, z, pad = 0) {
  for (const b of aabbs) {
    if (x > b.minX - pad && x < b.maxX + pad && z > b.minZ - pad && z < b.maxZ + pad) {
      return b.id;
    }
  }
  return null;
}

function hitWater(x, z) {
  for (const wb of campusWaterBodies) {
    if (pointInPoly(x, z, wb.pts)) return wb.id;
  }
  return null;
}

// 1. Pedestrian walkPaths waypoints check
const walkIssues = [];
for (const wp of walkPaths) {
  for (let i = 0; i < wp.pts.length; i++) {
    const [x, z] = wp.pts[i];
    const bHit = hitBuilding(x, z, 0);
    if (bHit) walkIssues.push({ type: 'building', path: wp.name, idx: i, x, z, target: bHit });
    const wHit = hitWater(x, z);
    if (wHit) walkIssues.push({ type: 'water', path: wp.name, idx: i, x, z, target: wHit });
    if (isOnAnyRoad(x, z, 0.0)) {
      walkIssues.push({ type: 'road', path: wp.name, idx: i, x, z, target: 'carriageway' });
    }
  }
}

// 2. Moving traffic routes check (parsed from src/world/elements.ts)
const routeBlockMatch = ELEMENTS_SRC.match(/const routes = \[([\s\S]*?)\];/);
assert.ok(routeBlockMatch, 'Could not locate `const routes = [...]` in elements.ts');
const routeRegex = /\{\s*ax:\s*'([hv])'\s*as const,\s*fix:\s*(-?[\d.]+),\s*dir:\s*(-?\d+),\s*a:\s*(-?[\d.]+),\s*b:\s*(-?[\d.]+)\s*\}/g;
const routes = [];
let rm;
while ((rm = routeRegex.exec(routeBlockMatch[1])) !== null) {
  routes.push({ ax: rm[1], fix: Number(rm[2]), dir: Number(rm[3]), a: Number(rm[4]), b: Number(rm[5]) });
}
assert.ok(routes.length >= 6, `Expected >=6 traffic routes, parsed ${routes.length}`);

const routeIssues = [];
routes.forEach((r, ri) => {
  const steps = Math.max(12, Math.ceil((r.b - r.a) / 5));
  for (let s = 0; s <= steps; s++) {
    const t = r.a + ((r.b - r.a) * s) / steps;
    const x = r.ax === 'h' ? t : r.fix;
    const z = r.ax === 'h' ? r.fix : t;
    const bHit = hitBuilding(x, z, 0.6);
    if (bHit) routeIssues.push({ type: 'building', route: ri, x, z, target: bHit });
    const wHit = hitWater(x, z);
    if (wHit) routeIssues.push({ type: 'water', route: ri, x, z, target: wHit });
  }
});

// 3. Parked car rows check (parsed from src/world/elements.ts)
const parkRegex = /parkRow\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(\d+)\s*,\s*'([hv])'\s*\)/g;
const parkIssues = [];
let parkCount = 0;
let pm;
while ((pm = parkRegex.exec(ELEMENTS_SRC)) !== null) {
  const cx = Number(pm[1]);
  const cz = Number(pm[2]);
  const n = Number(pm[3]);
  const dir = pm[4];
  for (let i = 0; i < n; i++) {
    parkCount++;
    const px = cx + (dir === 'h' ? i * 3 : 0);
    const pz = cz + (dir === 'h' ? 0 : i * 3);
    const bHit = hitBuilding(px, pz, 0.5);
    if (bHit) parkIssues.push({ type: 'building', px, pz, target: bHit });
    const wHit = hitWater(px, pz);
    if (wHit) parkIssues.push({ type: 'water', px, pz, target: wHit });
  }
}
assert.ok(parkCount >= 50, `Expected >=50 parking slots, parsed ${parkCount}`);

// 4. Unnamed west basins check + water polygon disjointness / self-intersection check
const unnamedBasinIssues = campusWaterBodies
  .filter((wb) => wb.id.startsWith('west-basin-'))
  .filter((wb) => wb.tag.trim().length > 0)
  .map((wb) => ({ id: wb.id, tag: wb.tag }));

function segsIntersect(a, b, c, d) {
  const cross = (o, p, q) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

const waterOverlapIssues = [];
for (let i = 0; i < campusWaterBodies.length; i++) {
  const wi = campusWaterBodies[i];
  for (let a = 0; a < wi.pts.length; a++) {
    const a0 = wi.pts[a];
    const a1 = wi.pts[(a + 1) % wi.pts.length];
    for (let b = a + 2; b < wi.pts.length; b++) {
      if (a === 0 && b === wi.pts.length - 1) continue;
      const b0 = wi.pts[b];
      const b1 = wi.pts[(b + 1) % wi.pts.length];
      if (segsIntersect(a0, a1, b0, b1)) {
        waterOverlapIssues.push({ type: 'self', id: wi.id, a, b });
      }
    }
  }
  for (let j = i + 1; j < campusWaterBodies.length; j++) {
    const wj = campusWaterBodies[j];
    let hit = false;
    for (let a = 0; a < wi.pts.length && !hit; a++) {
      const p = wi.pts[a];
      if (pointInPoly(p[0], p[1], wj.pts)) hit = true;
      for (let b = 0; b < wj.pts.length && !hit; b++) {
        if (segsIntersect(p, wi.pts[(a + 1) % wi.pts.length], wj.pts[b], wj.pts[(b + 1) % wj.pts.length])) {
          hit = true;
        }
      }
    }
    for (let b = 0; b < wj.pts.length && !hit; b++) {
      if (pointInPoly(wj.pts[b][0], wj.pts[b][1], wi.pts)) hit = true;
    }
    if (hit) waterOverlapIssues.push({ type: 'pair', a: wi.id, b: wj.id });
  }
}

// 5. Blender 5.3 hero .glb asset validation
const expectedGlbs = [
  'hero_pavilion.glb',
  'hero_arch_bridge.glb',
  'hero_kunlun_eye.glb',
  'hero_poplar_tree.glb',
  'hero_willow_tree.glb',
];
const glbReport = expectedGlbs.map((name) => {
  const full = path.join(MODELS_DIR, name);
  assert.ok(fs.existsSync(full), `Missing Blender GLB: ${full}`);
  const buf = fs.readFileSync(full);
  const magic = buf.subarray(0, 4).toString('ascii');
  const version = buf.readUInt32LE(4);
  const sizeKb = +(buf.length / 1024).toFixed(1);
  assert.equal(magic, 'glTF', `${name} invalid glTF magic: ${magic}`);
  assert.equal(version, 2, `${name} unexpected glTF version: ${version}`);
  assert.ok(buf.length < 1.5 * 1024 * 1024, `${name} exceeds 1.5 MB (${sizeKb} KB)`);
  return { name, kb: sizeKb, magic, version };
});

const summary = {
  walkPathsCount: walkPaths.length,
  walkWaypointsChecked: walkPaths.reduce((sum, wp) => sum + wp.pts.length, 0),
  walkIssuesCount: walkIssues.length,
  walkIssuesSample: walkIssues.slice(0, 20),
  routesCount: routes.length,
  routeIssuesCount: routeIssues.length,
  routeIssuesSample: routeIssues.slice(0, 20),
  parkSlotsChecked: parkCount,
  parkIssuesCount: parkIssues.length,
  parkIssuesSample: parkIssues.slice(0, 20),
  westBasinLabels: unnamedBasinIssues,
  waterOverlapIssuesCount: waterOverlapIssues.length,
  waterOverlapIssues,
  glbReport,
};
console.log(JSON.stringify(summary, null, 2));

if (
  walkIssues.length > 0 ||
  routeIssues.length > 0 ||
  parkIssues.length > 0 ||
  unnamedBasinIssues.length > 0 ||
  waterOverlapIssues.length > 0
) {
  console.error('TRAJECTORY_VERIFY_FAILED');
  process.exit(1);
}
console.log('TRAJECTORY_VERIFY_OK');
