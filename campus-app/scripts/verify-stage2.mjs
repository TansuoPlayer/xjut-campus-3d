import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { normalizeHour, shortestHourDelta, stepHourDamp } from '../src/engine/timeMath.ts';
import { resolveLabelCollisions } from '../src/gameplay/labelLayout.ts';
import { computeLegJoints, LIMB_EULER_ORDER } from '../src/world/crowdMath.ts';
import { buildKunlunRange } from '../src/world/kunlunRange.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const DIST = path.join(ROOT, 'dist');
const PUB_ASSETS = path.join(ROOT, 'public', 'assets');
const DIST_ASSETS = path.join(DIST, 'assets');

// 1. Time-of-day math & 2.5s damping convergence assertions
assert.equal(normalizeHour(-2), 22);
assert.equal(normalizeHour(25.5), 1.5);
assert.equal(shortestHourDelta(22, 2), 4);
assert.equal(shortestHourDelta(2, 22), -4);

let curH = 12.5;
const targetH = 18.0;
const dt = 1 / 60;
for (let i = 0; i < 150; i++) {
  curH = stepHourDamp(curH, targetH, dt, 1.85).hour;
}
const errAt2500ms = Math.abs(shortestHourDelta(curH, targetH));
assert.ok(errAt2500ms < 0.08, `Expected >=98.5% convergence in 2.5s, got residual ${errAt2500ms}`);
for (let i = 0; i < 120; i++) {
  curH = stepHourDamp(curH, targetH, dt, 1.85).hour;
}
assert.equal(curH, targetH, 'Expected full settle onto target hour');

// Check default crisp morning dawn hour 7.2 wiring in source
const skySrc = fs.readFileSync(path.join(ROOT, 'src/engine/stylizedSky.ts'), 'utf8');
const hudSrc = fs.readFileSync(path.join(ROOT, 'src/ui/hud.ts'), 'utf8');
assert.match(skySrc, /let hour = 7\.2;/, 'Default sky hour must be 7.2 (morning dawn)');
assert.match(hudSrc, /aria-checked="true" data-sky="dawn"/, 'HUD must highlight dawn (清晨) by default');

// 2. Label AABB collision avoidance assertions
const candidates = [
  { id: 1, x: 400, y: 300, w: 68, h: 24, dist: 120, priority: 2 }, // Hero landmark (wins)
  { id: 2, x: 420, y: 305, w: 96, h: 24, dist: 80, priority: 1 }, // Nearer but non-hero, overlaps id=1 -> must drop
  { id: 3, x: 700, y: 350, w: 80, h: 24, dist: 140, priority: 2 }, // Clear hero
  { id: 4, x: 725, y: 348, w: 72, h: 24, dist: 180, priority: 2 }, // Hero overlapping closer Hero id=3 -> must drop
  { id: 5, x: 960, y: 420, w: 110, h: 24, dist: 150, priority: 1 }, // Clear secondary
  { id: 6, x: 10, y: 12, w: 80, h: 24, dist: 50, priority: 2 }, // Out of top-left bounds -> must reject
  { id: 7, x: 1435, y: 500, w: 80, h: 24, dist: 50, priority: 2 }, // Out of right edge -> must reject
];
const visible = resolveLabelCollisions(candidates, 1440, 900, 8, 6);
assert.equal(visible.has(1), true, 'Hero id=1 must stay visible');
assert.equal(visible.has(2), false, 'Overlapping non-hero id=2 must be hidden');
assert.equal(visible.has(3), true, 'Closer hero id=3 must stay visible');
assert.equal(visible.has(4), false, 'Farther overlapping hero id=4 must be hidden');
assert.equal(visible.has(5), true, 'Non-overlapping secondary id=5 must stay visible');
assert.equal(visible.has(6), false, 'Clipped top-left label id=6 must be rejected');
assert.equal(visible.has(7), false, 'Clipped right label id=7 must be rejected');

// Verify no pairwise AABB overlap across accepted set
const acceptedBoxes = candidates
  .filter((c) => visible.has(c.id))
  .map((c) => ({ minX: c.x - c.w / 2 - 4, maxX: c.x + c.w / 2 + 4, minY: c.y - c.h - 3, maxY: c.y + 3 }));
for (let i = 0; i < acceptedBoxes.length; i++) {
  for (let j = i + 1; j < acceptedBoxes.length; j++) {
    const a = acceptedBoxes[i];
    const b = acceptedBoxes[j];
    const hit = a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;
    assert.equal(hit, false, 'Accepted labels must never overlap');
  }
}

// 3. Pedestrian limb YXZ kinematics across all 8 headings (including East/West)
const THIGH = 0.45;
const SHIN = 0.45;
const thighObj = new THREE.Object3D();
const shinObj = new THREE.Object3D();
thighObj.rotation.order = LIMB_EULER_ORDER;
shinObj.rotation.order = LIMB_EULER_ORDER;

let maxLimbErr = 0;
for (let hi = 0; hi < 8; hi++) {
  const ry = (hi * Math.PI) / 4;
  for (const [aTh, knee] of [
    [0.32, 0.48],
    [-0.28, 0.22],
    [1.35, 1.35],
  ]) {
    const ox = 12.3;
    const oz = -45.6;
    const hipY = 1.08;
    const j = computeLegJoints(ox, oz, hipY, ry, aTh, knee, THIGH, SHIN);

    thighObj.position.set(ox, hipY, oz);
    thighObj.rotation.set(j.thighRx, ry, 0);
    thighObj.updateMatrixWorld(true);
    const kneeTip = new THREE.Vector3(0, -THIGH, 0).applyMatrix4(thighObj.matrixWorld);
    maxLimbErr = Math.max(maxLimbErr, kneeTip.distanceTo(new THREE.Vector3(j.kx, j.ky, j.kz)));

    shinObj.position.set(j.kx, j.ky, j.kz);
    shinObj.rotation.set(j.shinRx, ry, 0);
    shinObj.updateMatrixWorld(true);
    const ankleTip = new THREE.Vector3(0, -SHIN, 0).applyMatrix4(shinObj.matrixWorld);
    maxLimbErr = Math.max(maxLimbErr, ankleTip.distanceTo(new THREE.Vector3(j.fx, j.fy, j.fz)));
  }
}
assert.ok(maxLimbErr < 1e-5, `Expected limb continuity error < 1e-5m, got ${maxLimbErr}`);

// 4. Kunlun rolling mountain geometry sanity + front-facing normal assertions
const kGroup = new THREE.Group();
buildKunlunRange(kGroup);
assert.equal(kGroup.children.length, 3, 'Kunlun range must produce 3 ridge meshes');
let kTris = 0;
let nySum = 0;
let nzSum = 0;
let nSampleCount = 0;
for (const child of kGroup.children) {
  const g = /** @type {THREE.Mesh} */ (child).geometry;
  kTris += g.index ? g.index.count / 3 : 0;
  const arr = g.attributes.position.array;
  const nArr = g.attributes.normal.array;
  for (let i = 0; i < arr.length; i++) {
    assert.ok(Number.isFinite(arr[i]), 'Kunlun geometry must contain no NaN/Inf vertices');
  }
  // Center front slope vertices (middle arc segs around PI/2, rows j=1,2 facing campus north -Z and up +Y)
  const rows = 7;
  const segs = 112;
  for (let si = Math.floor(segs * 0.45); si <= Math.floor(segs * 0.55); si++) {
    for (const j of [1, 2]) {
      const vi = si * rows + j;
      nySum += nArr[vi * 3 + 1];
      nzSum += nArr[vi * 3 + 2];
      nSampleCount++;
    }
  }
}
const avgNy = nySum / nSampleCount;
const avgNz = nzSum / nSampleCount;
assert.ok(avgNy > 0.25 && avgNz < -0.1, `Expected front-facing Kunlun slopes (+Y, -Z), got ny=${avgNy.toFixed(3)}, nz=${avgNz.toFixed(3)}`);
assert.ok(kTris > 1000 && kTris < 15000, `Unexpected Kunlun triangle count: ${kTris}`);

// 5. Static dist/ zero-CDN & CC0 asset audit
assert.ok(fs.existsSync(path.join(DIST, 'index.html')), 'dist/index.html missing — run npm run build first');
const html = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
assert.ok(!/https?:\/\//i.test(html), 'dist/index.html must contain zero external URLs');
assert.match(html, /\.\/assets\//, 'dist/index.html must use relative ./assets/ base');

const appBundles = fs
  .readdirSync(DIST_ASSETS)
  .filter((f) => f.startsWith('index-') && f.endsWith('.js'));
assert.ok(appBundles.length >= 1, 'Expected built app JS bundle in dist/assets');
for (const bf of appBundles) {
  const js = fs.readFileSync(path.join(DIST_ASSETS, bf), 'utf8');
  assert.ok(!/https?:\/\//i.test(js), `App bundle ${bf} must contain zero external HTTP/CDN URLs`);
}

// Deleted old rogue avatar check
assert.equal(fs.existsSync(path.join(PUB_ASSETS, 'avatar-rogue.glb')), false, 'Old avatar-rogue.glb must be deleted from public/assets');
assert.equal(fs.existsSync(path.join(DIST_ASSETS, 'avatar-rogue.glb')), false, 'Old avatar-rogue.glb must not remain in dist/assets');

// Extracted CC0 GLBs & emblem favicon check
assert.ok(fs.existsSync(path.join(DIST, 'favicon.png')), 'Missing crisp circular emblem favicon.png in dist/');
const requiredAssets = [
  'student-hoodie.glb',
  'student-anims.glb',
  'student-casual-w.glb',
  'student-anims-w.glb',
  'props/rock-boulder.glb',
  'props/rock-cluster.glb',
  'props/rock-stream.glb',
  'vehicles/sedan.glb',
  'vehicles/sedan-sports.glb',
  'vehicles/suv.glb',
  'vehicles/hatchback-sports.glb',
  'vehicles/van.glb',
  'vehicles/Textures/colormap.png',
];
const assetReport = requiredAssets.map((rel) => {
  const p = path.join(DIST_ASSETS, rel);
  assert.ok(fs.existsSync(p), `Missing required asset in dist/assets: ${rel}`);
  return { file: rel, kb: +(fs.statSync(p).size / 1024).toFixed(1) };
});

const bundleSizes = fs
  .readdirSync(DIST_ASSETS)
  .filter((f) => f.endsWith('.js') || f.endsWith('.css'))
  .map((f) => ({ file: f, kb: +(fs.statSync(path.join(DIST_ASSETS, f)).size / 1024).toFixed(1) }));

console.log('STAGE2_VERIFY_OK');
console.log(
  JSON.stringify(
    {
      dampingErrAt2500ms: +errAt2500ms.toFixed(5),
      visibleLabelsCount: visible.size,
      maxLimbErrorMeters: +maxLimbErr.toExponential(2),
      kunlunDrawCalls: kGroup.children.length,
      kunlunTriangles: kTris,
      kunlunFrontNormalAvg: { ny: +avgNy.toFixed(3), nz: +avgNz.toFixed(3) },
      zeroCdnAppBundles: appBundles,
      assets: assetReport,
      bundles: bundleSizes,
    },
    null,
    2
  )
);
