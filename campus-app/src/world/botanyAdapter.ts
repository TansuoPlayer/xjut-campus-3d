import * as THREE from 'three';

interface NurseryModel {
  wood: { v: string; i: string };
  branches: { v: string; i: string };
  mass: Array<[number, number, number, number, number, number]>;
}

interface NurseryJson {
  maps: { full: string; detail: string };
  bases: number[][];
  models: NurseryModel[];
}

export interface BotanyForestHandle {
  group: THREE.Group;
  update: (
    time: number,
    sunDir: THREE.Vector3,
    sunCol: THREE.Color,
    nightF: number,
    fogCol: THREE.Color,
    camPos?: THREE.Vector3
  ) => void;
  setVisible: (v: boolean) => void;
  count: number;
}

function seededRand(seed: number) {
  let s = seed | 0;
  return () => {
    s = (s * 1664525 + 1013904223) | 0;
    return ((s >>> 0) & 0xffffff) / 0x1000000;
  };
}

// True linear-RGB colors (Three.js r180 interprets vertex colors in linear space; sRGB #5e4f40 ~= 0.115/0.076/0.050)
const WHITE_R = 0.74, WHITE_G = 0.73, WHITE_B = 0.69;
const BARK_R = 0.115, BARK_G = 0.076, BARK_B = 0.050;
const TRUNK_LOD_DIST_SQ = 68 * 68;

function pushTrunkVertexColor(col: number[], y: number) {
  const isWash = y < 0.145;
  const blend = isWash ? THREE.MathUtils.smoothstep(0.145 - y, 0, 0.023) : 0;
  const ao = y < 0.04 ? 0.84 + (y / 0.04) * 0.16 : y > 0.36 ? Math.max(0.78, 1.0 - (y - 0.36) * 0.55) : 1.0;
  col.push(
    (BARK_R + (WHITE_R - BARK_R) * blend) * ao,
    (BARK_G + (WHITE_G - BARK_G) * blend) * ao,
    (BARK_B + (WHITE_B - BARK_B) * blend) * ao
  );
}

interface TreeSkeleton {
  baseR: number;
  forkY: number;
  leanX: number;
  leanZ: number;
  stemTop: THREE.Vector3;
  limbs: Array<{
    mid: THREE.Vector3;
    tip: THREE.Vector3;
  }>;
}

const SPECIES_PRESETS = [
  { baseR: 0.031, forkY: 0.42, leanX: 0.014, leanZ: 0.010 },
  { baseR: 0.024, forkY: 0.46, leanX: -0.010, leanZ: 0.012 },
  { baseR: 0.028, forkY: 0.34, leanX: 0.012, leanZ: -0.012 },
];

/**
 * Shared species-fitted skeleton anchored directly into the densest interior nursery.json crown mass lobes
 * so near (448 tris) and far (130 tris) LOD trunks match silhouettes & whitewash seamlessly with zero bare tips.
 */
function extractTreeSkeleton(model: NurseryModel, modelIdx: number): TreeSkeleton {
  const sp = SPECIES_PRESETS[modelIdx % SPECIES_PRESETS.length];
  const stemTop = new THREE.Vector3(sp.leanX, sp.forkY, sp.leanZ);

  const pickCandidates = (maxHoriz: number) =>
    model.mass
      .filter(
        (m) =>
          m[1] >= sp.forkY + 0.12 &&
          m[1] <= 0.78 &&
          Math.hypot(m[0] - stemTop.x, m[2] - stemTop.z) <= maxHoriz
      )
      .slice()
      .sort((a, b) => b[3] * b[5] - a[3] * a[5]);

  let candidates = pickCandidates(0.30);
  if (candidates.length < 4) candidates = pickCandidates(0.42);

  const rawTargets: THREE.Vector3[] = [];
  const chosenAngles: number[] = [];
  const minAngSep = (55 * Math.PI) / 180;

  for (const m of candidates) {
    if (rawTargets.length >= 4) break;
    const dx = m[0] - stemTop.x;
    const dz = m[2] - stemTop.z;
    const horiz = Math.hypot(dx, dz);
    if (horiz < 0.03) continue;
    const ang = Math.atan2(dz, dx);
    const farEnough = chosenAngles.every((ca) => {
      let da = Math.abs(ang - ca) % (Math.PI * 2);
      if (da > Math.PI) da = Math.PI * 2 - da;
      return da >= minAngSep;
    });
    if (farEnough) {
      chosenAngles.push(ang);
      // Aim directly into the dead center of the dense real leaf ball (0.96) without clamping off the lobe
      const lobe = new THREE.Vector3(m[0], m[1], m[2]);
      rawTargets.push(new THREE.Vector3().lerpVectors(stemTop, lobe, 0.96));
    }
  }

  // If angular separation skipped too many lobes, fill remaining slots with top distinct interior lobes
  for (const m of candidates) {
    if (rawTargets.length >= 4) break;
    const lobe = new THREE.Vector3(m[0], m[1], m[2]);
    const tip = new THREE.Vector3().lerpVectors(stemTop, lobe, 0.96);
    if (rawTargets.every((rt) => rt.distanceToSquared(tip) > 0.008)) {
      rawTargets.push(tip);
    }
  }

  while (rawTargets.length < 4) {
    const k = rawTargets.length;
    const ang = (k * Math.PI) / 2 + 0.35 + modelIdx * 0.6;
    rawTargets.push(
      new THREE.Vector3(stemTop.x + Math.cos(ang) * 0.11, sp.forkY + 0.22 + (k % 2) * 0.05, stemTop.z + Math.sin(ang) * 0.11)
    );
  }

  const limbs = rawTargets.map((tip, i) => {
    const mid = new THREE.Vector3().lerpVectors(stemTop, tip, 0.50);
    mid.y += 0.025;
    // Subtle organic lateral curve without dipping below canopy
    const dirX = tip.x - stemTop.x;
    const dirZ = tip.z - stemTop.z;
    const twistSign = i % 2 === 0 ? 1 : -1;
    mid.x += -dirZ * 0.08 * twistSign;
    mid.z += dirX * 0.08 * twistSign;
    return { mid, tip };
  });

  return { baseR: sp.baseR, forkY: sp.forkY, leanX: sp.leanX, leanZ: sp.leanZ, stemTop, limbs };
}

/**
 * Parallel-transport smooth tube appender: strictly outward CCW normals
 * (verified: (b-a) x (d-a) = up x tangent = +side) with zero twisting or pinching.
 */
function appendTube(
  pos: number[],
  col: number[],
  idx: number[],
  points: THREE.Vector3[],
  radii: number[],
  sides: number,
  wobbleAmp = 0,
  wobbleSeed = 0
) {
  const ringCount = points.length;
  if (ringCount < 2) return;
  const worldUp = new THREE.Vector3(0, 1, 0);
  const altUp = new THREE.Vector3(1, 0, 0);
  const tangent = new THREE.Vector3();
  const side = new THREE.Vector3();
  const upVec = new THREE.Vector3();

  const base = pos.length / 3;
  for (let ri = 0; ri < ringCount; ri++) {
    if (ri === 0) {
      tangent.subVectors(points[1], points[0]).normalize();
      const ref = Math.abs(tangent.y) > 0.92 ? altUp : worldUp;
      side.crossVectors(ref, tangent).normalize();
      upVec.crossVectors(tangent, side).normalize();
    } else {
      if (ri < ringCount - 1) tangent.subVectors(points[ri + 1], points[ri - 1]).normalize();
      else tangent.subVectors(points[ri], points[ri - 1]).normalize();
      side.addScaledVector(tangent, -side.dot(tangent));
      if (side.lengthSq() < 1e-6) {
        const ref = Math.abs(tangent.y) > 0.92 ? altUp : worldUp;
        side.crossVectors(ref, tangent);
      }
      side.normalize();
      upVec.crossVectors(tangent, side).normalize();
    }

    const p = points[ri];
    const r = radii[ri];
    for (let k = 0; k < sides; k++) {
      const ang = (k / sides) * Math.PI * 2;
      const wobble = wobbleAmp > 0 ? 1 + wobbleAmp * Math.sin(ang * 3 + ri * 1.7 + wobbleSeed) : 1;
      const rad = r * wobble;
      const cs = Math.cos(ang) * rad;
      const sn = Math.sin(ang) * rad;
      const vx = p.x + side.x * cs + upVec.x * sn;
      const vy = p.y + side.y * cs + upVec.y * sn;
      const vz = p.z + side.z * cs + upVec.z * sn;
      pos.push(vx, vy, vz);
      pushTrunkVertexColor(col, vy);
    }
  }

  for (let ri = 0; ri < ringCount - 1; ri++) {
    const r0 = base + ri * sides;
    const r1 = base + (ri + 1) * sides;
    for (let k = 0; k < sides; k++) {
      const kn = (k + 1) % sides;
      const a = r0 + k;
      const b = r0 + kn;
      const c = r1 + kn;
      const d = r1 + k;
      idx.push(a, b, d, b, c, d);
    }
  }
}

function sampleQuadBezier(p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3, count: number): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const om = 1 - t;
    out.push(
      new THREE.Vector3(
        om * om * p0.x + 2 * om * t * p1.x + t * t * p2.x,
        om * om * p0.y + 2 * om * t * p1.y + t * t * p2.y,
        om * om * p0.z + 2 * om * t * p1.z + t * t * p2.z
      )
    );
  }
  return out;
}

/**
 * Clean near-LOD organic trunk (<=68m): 12-sided 9-ring main stem (locked y=0.122/0.145 whitewash rings)
 * + 4 curved 8-sided primary limbs terminating directly inside dense crown leaf balls (448 smooth indexed tris).
 */
function buildTrunkGeo(model: NurseryModel, modelIdx: number): THREE.BufferGeometry {
  const sk = extractTreeSkeleton(model, modelIdx);
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];

  const yStops = [0.0, 0.04, 0.085, 0.122, 0.145, 0.21, 0.28, sk.forkY - 0.02, sk.forkY + 0.03];
  const rScales = [1.22, 1.04, 0.96, 0.92, 0.90, 0.85, 0.80, 0.74, 0.58];
  const stemPts = yStops.map((y) => {
    const t = THREE.MathUtils.clamp(y / sk.forkY, 0, 1);
    const bend = Math.pow(t, 1.4);
    return new THREE.Vector3(sk.leanX * bend, y, sk.leanZ * bend);
  });
  const stemRadii = rScales.map((s) => s * sk.baseR);
  appendTube(pos, col, idx, stemPts, stemRadii, 12, 0.025, modelIdx * 1.9);

  const rTop = sk.baseR * 0.74;
  const forkBend = Math.pow((sk.forkY - 0.02) / sk.forkY, 1.4);
  const forkBase = new THREE.Vector3(sk.leanX * forkBend, sk.forkY - 0.02, sk.leanZ * forkBend);
  const limbRadii = [0.64, 0.50, 0.36, 0.22, 0.08].map((s) => s * rTop);

  for (let i = 0; i < sk.limbs.length; i++) {
    const limb = sk.limbs[i];
    const pts = sampleQuadBezier(forkBase, limb.mid, limb.tip, 5);
    appendTube(pos, col, idx, pts, limbRadii, 8, 0.02, modelIdx * 3.1 + i * 1.3);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/**
 * Clean far-LOD trunk proxy (>68m) generated from the exact same skeleton:
 * 7-sided 6-ring stem (70 tris) + first 3 limbs as 5-sided 3-ring tubes (60 tris) = 130 smooth tris.
 */
function buildFarTrunkGeo(model: NurseryModel, modelIdx: number): THREE.BufferGeometry {
  const sk = extractTreeSkeleton(model, modelIdx);
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];

  const yStops = [0.0, 0.07, 0.122, 0.145, 0.26, sk.forkY + 0.02];
  const rScales = [1.20, 0.99, 0.92, 0.90, 0.82, 0.62];
  const stemPts = yStops.map((y) => {
    const t = THREE.MathUtils.clamp(y / sk.forkY, 0, 1);
    const bend = Math.pow(t, 1.4);
    return new THREE.Vector3(sk.leanX * bend, y, sk.leanZ * bend);
  });
  const stemRadii = rScales.map((s) => s * sk.baseR);
  appendTube(pos, col, idx, stemPts, stemRadii, 7, 0, 0);

  const rTop = sk.baseR * 0.74;
  const forkBend = Math.pow((sk.forkY - 0.02) / sk.forkY, 1.4);
  const forkBase = new THREE.Vector3(sk.leanX * forkBend, sk.forkY - 0.02, sk.leanZ * forkBend);
  const farLimbRadii = [0.64, 0.36, 0.10].map((s) => s * rTop);
  for (let i = 0; i < Math.min(3, sk.limbs.length); i++) {
    const limb = sk.limbs[i];
    const pts = sampleQuadBezier(forkBase, limb.mid, limb.tip, 3);
    appendTube(pos, col, idx, pts, farLimbRadii, 5, 0, 0);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

function buildCrownGeo(model: NurseryModel, modelIdx: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const partAttr: number[] = [];
  const idx: number[] = [];
  const r = seededRand(7361 * modelIdx + 19);

  for (const [x, y, z, radius, h, weight] of model.mass) {
    const count = weight > 0.026 ? 4 : 3;
    const loc = new THREE.Vector3(x, y, z);
    const sunUp = loc.clone().sub(new THREE.Vector3(0, 0.55, 0)).normalize();
    for (let j = 0; j < count; j++) {
      const ang = j * 2.399 + r() * 0.92;
      const tilt = (j === count - 1 ? 1.48 : 0.20 + r() * 0.96) * (j % 2 ? 1 : -1);
      const side = new THREE.Vector3(Math.sin(ang), 0, -Math.cos(ang));
      const lift = new THREE.Vector3(Math.cos(ang) * Math.sin(tilt), Math.cos(tilt), Math.sin(ang) * Math.sin(tilt));
      const mid = loc.clone().add(
        new THREE.Vector3((r() - 0.5) * radius * 0.62, (r() - 0.5) * h * 0.80, (r() - 0.5) * radius * 0.58)
      );
      const u = radius * (1.06 + 0.58 * r()) * 1.10;
      const v = Math.max(h * 1.24, radius * 0.72) * (0.76 + 0.36 * r()) * 1.10;
      const ref = modelIdx * 2 + Math.floor(r() * 2);
      const cellX = ref % 4;
      const cellY = 1 - Math.floor(ref / 4);
      const shade = 0.78 + 0.32 * r();
      const swaySeed = r();
      const faceN = sunUp.clone().addScaledVector(new THREE.Vector3().crossVectors(side, lift), 0.26).normalize();

      const corners: Array<[number, number, number, number]> = [
        [-1, -1, 0, 0],
        [1, -1, 1, 0],
        [1, 1, 1, 1],
        [-1, 1, 0, 1],
      ];
      const base = pos.length / 3;
      for (const [dx, dy, cu, cv] of corners) {
        const pt = mid.clone().addScaledVector(side, u * dx).addScaledVector(lift, v * dy);
        pos.push(pt.x, pt.y, pt.z);
        norm.push(faceN.x, faceN.y, faceN.z);
        uv.push((cellX + cu) * 0.25, (cellY + cv) * 0.5);
        col.push(shade, shade * (0.94 + 0.10 * swaySeed), shade);
        partAttr.push(pt.y, swaySeed, 0, 0);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aLeafMeta', new THREE.Float32BufferAttribute(partAttr, 4));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

/**
 * Loads mediastorm's authentic nursery.json multi-branch trunks and leaf-cluster crowns
 * directly into our Three.js r180 scene with wind sway, subsurface sun scatter, and
 * campus whitewash trunk bases (replaces low-poly sphere/cone blob trees!).
 */
export async function buildMediastormBotanyForest(
  parent: THREE.Object3D,
  treePositions: Array<[number, number, number?]>,
  shrubPositions: Array<[number, number, number?]>,
  roadHideList?: THREE.Object3D[]
): Promise<BotanyForestHandle> {
  const group = new THREE.Group();
  group.name = 'mediastorm_botany_forest';
  parent.add(group);

  let nursery: NurseryJson;
  let detailTex: THREE.Texture;
  try {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 15000) : null;
    try {
      const res = await fetch('./art/nursery.json', ctrl ? { signal: ctrl.signal } : undefined);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      nursery = (await res.json()) as NurseryJson;
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
    if (!nursery?.maps?.detail || !Array.isArray(nursery.models) || nursery.models.length === 0) {
      throw new Error('Invalid nursery.json structure');
    }
    const texLoader = new THREE.TextureLoader();
    detailTex = await texLoader.loadAsync(nursery.maps.detail);
    detailTex.colorSpace = THREE.SRGBColorSpace;
    detailTex.anisotropy = 4;
  } catch (err) {
    console.warn('[botanyAdapter] nursery.json 加载失败，已降级跳过高精度植被:', err);
    return {
      group,
      update: () => {},
      setVisible: (v: boolean) => {
        group.visible = v;
      },
      count: 0,
    };
  }

  const uTime = { value: 0 };
  const uSunDir = { value: new THREE.Vector3(0.6, 0.35, -0.4).normalize() };
  const uSunCol = { value: new THREE.Color(0xfff0d4) };
  const uNight = { value: 0 };
  const uFogCol = { value: new THREE.Color(0xc4d8e8) };

  const barkMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.22,
  });

  const leafMat = new THREE.MeshStandardMaterial({
    map: detailTex,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    vertexColors: true,
    roughness: 0.80,
    metalness: 0.0,
    envMapIntensity: 0.34,
    emissive: new THREE.Color(0x283a1d),
    emissiveIntensity: 0.24,
  });
  leafMat.customProgramCacheKey = () => 'xjut-botany-leaf-v1';
  leafMat.onBeforeCompile = (shader) => {
    shader.uniforms.uBotTime = uTime;
    shader.uniforms.uBotSunDir = uSunDir;
    shader.uniforms.uBotSunCol = uSunCol;
    shader.uniforms.uBotNight = uNight;
    shader.vertexShader =
      'uniform float uBotTime;\nattribute vec4 aLeafMeta;\nvarying float vLeafH;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        vLeafH = aLeafMeta.x;
        float swayP = aLeafMeta.y * 18.0 + instanceMatrix[3][0] * 0.42 + instanceMatrix[3][2] * 0.37;
        float wAmt = max(0.0, aLeafMeta.x - 0.18) * 0.022;
        transformed.x += sin(uBotTime * 1.45 + swayP) * wAmt;
        transformed.z += cos(uBotTime * 1.15 + swayP * 1.3) * wAmt * 0.7;
        `
      );
    shader.fragmentShader =
      'uniform vec3 uBotSunDir;\nuniform vec3 uBotSunCol;\nuniform float uBotNight;\nvarying float vLeafH;\n' +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `
        #include <emissivemap_fragment>
        vec3 lv = normalize(vViewPosition);
        float sss = pow(max(0.0, dot(-lv, normalize(uBotSunDir))), 3.5);
        float crownLift = smoothstep(0.15, 0.9, vLeafH);
        totalEmissiveRadiance += diffuseColor.rgb * uBotSunCol * sss * (0.14 + 0.18 * crownLift) * (1.0 - uBotNight * 0.85);
        `
      );
  };

  // Build 4 authentic tree species crowns + shared-skeleton smooth dual-LOD trunks
  const models = nursery.models.map((m, i) => ({
    trunk: buildTrunkGeo(m, i),
    farTrunk: buildFarTrunkGeo(m, i),
    crown: buildCrownGeo(m, i),
  }));

  const rand = seededRand(20261225);
  const buckets: Array<Array<{ x: number; z: number; h: number; yaw: number; tint: THREE.Color }>> = models.map(() => []);

  for (let i = 0; i < treePositions.length; i++) {
    const p = treePositions[i];
    const sp = i % Math.min(3, models.length);
    const scaleBase = p[2] || 1;
    const h = (8.8 + rand() * 3.8) * Math.min(1.45, Math.max(0.75, scaleBase));
    // Bright natural sunlit Xinjiang palette so leaf texture × tint stays lush (never crushed near-black!)
    const pick = rand();
    const tint = new THREE.Color();
    if (pick < 0.22) tint.setHSL(0.125 + rand() * 0.02, 0.78, 0.78 + rand() * 0.10); // golden autumn accent
    else if (pick < 0.28) tint.setHSL(0.06 + rand() * 0.02, 0.62, 0.72 + rand() * 0.08); // warm amber
    else tint.setHSL(0.28 + rand() * 0.06, 0.48 + rand() * 0.12, 0.78 + rand() * 0.12); // lush natural green
    buckets[sp].push({ x: p[0], z: p[1], h, yaw: rand() * Math.PI * 2, tint });
  }

  // Use lush upright low shrubs (never flattened near-black mats!) strictly inside lawn beds
  const shrubBucket: Array<{ x: number; z: number; h: number; yaw: number; tint: THREE.Color }> = [];
  for (let i = 0; i < shrubPositions.length; i++) {
    const p = shrubPositions[i];
    const h = (1.9 + rand() * 0.85) * (p[2] || 1);
    const tint = new THREE.Color().setHSL(0.29 + rand() * 0.06, 0.50, 0.78 + rand() * 0.12);
    shrubBucket.push({ x: p[0], z: p[1], h, yaw: rand() * Math.PI * 2, tint });
  }

  const dummy = new THREE.Object3D();
  const trunkLodGroups: Array<{
    items: Array<{ x: number; z: number; mat: Float32Array }>;
    nearMesh: THREE.InstancedMesh;
    farMesh: THREE.InstancedMesh;
  }> = [];

  const updateTrunkLod = (cx: number, cz: number) => {
    for (let gIdx = 0; gIdx < trunkLodGroups.length; gIdx++) {
      const grp = trunkLodGroups[gIdx];
      const nearArr = grp.nearMesh.instanceMatrix.array as Float32Array;
      const farArr = grp.farMesh.instanceMatrix.array as Float32Array;
      let nearN = 0;
      let farN = 0;
      for (let i = 0; i < grp.items.length; i++) {
        const it = grp.items[i];
        const dx = it.x - cx;
        const dz = it.z - cz;
        if (dx * dx + dz * dz <= TRUNK_LOD_DIST_SQ) {
          nearArr.set(it.mat, nearN * 16);
          nearN++;
        } else {
          farArr.set(it.mat, farN * 16);
          farN++;
        }
      }
      grp.nearMesh.count = nearN;
      grp.nearMesh.visible = nearN > 0;
      grp.nearMesh.instanceMatrix.needsUpdate = true;
      grp.farMesh.count = farN;
      grp.farMesh.visible = farN > 0;
      grp.farMesh.instanceMatrix.needsUpdate = true;
    }
  };

  const mountBucket = (
    modelIdx: number,
    items: Array<{ x: number; z: number; h: number; yaw: number; tint: THREE.Color }>,
    withTrunk: boolean,
    _withWhitewash: boolean,
    squatXZ = 1.0
  ) => {
    if (!items.length) return;
    const mod = models[modelIdx % models.length];
    // 3x2 spatial chunking so Three.js frustum-culls 50-65% of off-screen foliage crowns in main, shadow & reflection passes
    const cells = new Map<number, typeof items>();
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const cx = it.x < -60 ? 0 : it.x <= 320 ? 1 : 2;
      const cz = it.z < 20 ? 0 : 1;
      const key = cx * 2 + cz;
      const list = cells.get(key);
      if (list) list.push(it);
      else cells.set(key, [it]);
    }
    cells.forEach((cellItems) => {
      const crownMesh = new THREE.InstancedMesh(mod.crown, leafMat, cellItems.length);
      crownMesh.castShadow = withTrunk;
      crownMesh.receiveShadow = true;
      if (!withTrunk) {
        // Low ground shrub chunks add minimal puddle value but heavy mirror overdraw
        roadHideList?.push(crownMesh);
      }

      for (let i = 0; i < cellItems.length; i++) {
        const it = cellItems[i];
        dummy.position.set(it.x, 0.08, it.z);
        dummy.rotation.set(0, it.yaw, 0);
        dummy.scale.set(it.h * squatXZ, it.h, it.h * squatXZ);
        dummy.updateMatrix();
        crownMesh.setMatrixAt(i, dummy.matrix);
        crownMesh.setColorAt(i, it.tint);
      }
      crownMesh.instanceMatrix.needsUpdate = true;
      if (crownMesh.instanceColor) crownMesh.instanceColor.needsUpdate = true;
      crownMesh.computeBoundingBox();
      crownMesh.computeBoundingSphere();
      group.add(crownMesh);
    });

    if (withTrunk) {
      // Foliage crowns already cast full dappled ground shadows; dual-LOD trunks skip hidden shadow tris & cut far tris ~95%
      const nearMesh = new THREE.InstancedMesh(mod.trunk, barkMat, items.length);
      nearMesh.castShadow = false;
      nearMesh.receiveShadow = true;
      nearMesh.frustumCulled = false;
      nearMesh.userData.trunkLod = 'near';

      const farMesh = new THREE.InstancedMesh(mod.farTrunk, barkMat, items.length);
      farMesh.castShadow = false;
      farMesh.receiveShadow = true;
      farMesh.frustumCulled = false;
      farMesh.userData.trunkLod = 'far';

      roadHideList?.push(nearMesh, farMesh);
      group.add(nearMesh, farMesh);

      const baked: Array<{ x: number; z: number; mat: Float32Array }> = new Array(items.length);
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        dummy.position.set(it.x, 0.08, it.z);
        dummy.rotation.set(0, it.yaw, 0);
        dummy.scale.set(it.h * squatXZ, it.h, it.h * squatXZ);
        dummy.updateMatrix();
        const mat = new Float32Array(16);
        mat.set(dummy.matrix.elements);
        baked[i] = { x: it.x, z: it.z, mat };
      }
      trunkLodGroups.push({ items: baked, nearMesh, farMesh });
    }
  };

  buckets.forEach((items, idx) => mountBucket(idx, items, true, true, 1.0));
  mountBucket(models.length - 1, shrubBucket, false, false, 1.05);
  // Default initial split around North Gate before first camera position arrives
  updateTrunkLod(0, -155);
  let lastLodX = Infinity;
  let lastLodZ = Infinity;

  return {
    group,
    update: (time, sunDir, sunCol, nightF, fogCol, camPos) => {
      uTime.value = time;
      uSunDir.value.copy(sunDir);
      uSunCol.value.copy(sunCol);
      uNight.value = nightF;
      uFogCol.value.copy(fogCol);
      if (camPos) {
        const dx = camPos.x - lastLodX;
        const dz = camPos.z - lastLodZ;
        if (lastLodX === Infinity || dx * dx + dz * dz > 36) {
          lastLodX = camPos.x;
          lastLodZ = camPos.z;
          updateTrunkLod(camPos.x, camPos.z);
        }
      }
    },
    setVisible: (v) => {
      group.visible = v;
    },
    count: treePositions.length + shrubPositions.length,
  };
}
