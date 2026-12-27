import * as THREE from 'three';
import { attachPbrSet } from '../engine/pbrLibrary';
import { attachCleanGlassDepth } from '../engine/realMaterials';
import { attachRoadPavementShader, createRoadPavementUniforms } from '../engine/roadPavement';
import { attachWorldDetailPbr } from '../engine/worldDetailPbr';
import {
  attachTurfMacroVariation,
  createHotanTerrainTex,
  createStylizedPavingTex,
  createStylizedPlasterTex,
} from '../engine/stylizedTextures';
import {
  box,
  buildRibbonMarkingsGeos,
  buildRibbonStripGeo,
  createStylePalette,
  mergeGeos,
} from './buildings/architecturalKit';
import { buildCanteenBuilding } from './buildings/canteen';
import { buildDormDistrict } from './buildings/dorms';
import { buildExteriorDistricts } from './buildings/exteriorDistricts';
import { buildHongyiBuilding } from './buildings/hongyi';
import { buildKunlunEye } from './buildings/kunlunEye';
import { buildLibraryBuilding } from './buildings/library';
import { buildLixueBuilding } from './buildings/lixue';
import { buildNorthGate } from './buildings/northGate';
import { buildPlannedGhostDistrict } from './buildings/plannedGhost';
import { buildSportsComplex } from './buildings/sportsComplex';
import { buildTeachingBlock } from './buildings/teachingBlocks';
import { buildUtilityBlocks } from './buildings/utilityBlocks';
import {
  buildings,
  campusWaterBodies,
  EAST_DORM_SW_CURVE_PTS,
  EAST_DORM_SW_CURVE_W,
  isOnAnyRoad,
  landmarks,
  NE_CURVE_PTS,
  NE_CURVE_W,
  NORTH_GATE_ARC_PTS,
  NORTH_GATE_ARC_W,
  roads,
  WEST_SOUTH_CURVE_PTS,
  WEST_SOUTH_CURVE_W,
} from './layout';
import type { CampusContext } from './types';

export { box, mergeGeos };

export interface SharedMaterials {
  trim: THREE.MeshStandardMaterial;
  wall: THREE.MeshStandardMaterial;
  plinth: THREE.MeshStandardMaterial;
  roof: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
  rail: THREE.MeshStandardMaterial;
  accent: THREE.MeshStandardMaterial;
  band: THREE.MeshStandardMaterial;
  redBand: THREE.MeshStandardMaterial;
  solar: THREE.MeshStandardMaterial;
  dark: THREE.MeshStandardMaterial;
  bronze: THREE.MeshStandardMaterial;
  stone: THREE.MeshStandardMaterial;
  green: THREE.MeshStandardMaterial;
  path: THREE.MeshStandardMaterial;
}

export function buildCampusBuildings(ctx: CampusContext): SharedMaterials {
  const scene = ctx.scene;
  const group = new THREE.Group();
  group.name = 'procedural_campus_buildings_and_ground';
  scene.add(group);
  ctx.proceduralCampusGroup = group;
  // Shared wet-reflection uniforms created BEFORE style palette so both plazaStone & roadMat react identically
  const roadWetUniforms = {
    uRoadWet: { value: 0.0 },
    uHorizonCol: { value: new THREE.Color('#f4a261') },
    uSunDir: { value: new THREE.Vector3(-0.85, 0.16, 0.34).normalize() },
  };
  ctx.roadWetUniforms = roadWetUniforms;
  // Shared reflective asphalt road material initialized BEFORE utility/exterior/satellite builders
  // so Gym south SE_CURVE, east outer road, and satellite roads all receive wet Fresnel & planar reflections!
  const roadPavementUniforms = createRoadPavementUniforms(roadWetUniforms);
  const roadMat = attachRoadPavementShader(
    attachPbrSet(
      new THREE.MeshStandardMaterial({
        color: 0x9ea5ae,
        roughness: 0.88,
        metalness: 0.04,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      'asphalt',
      { repeatX: 22, repeatY: 22, useDiff: true, colorTint: 0x9ea5ae, normalScale: 0.56, roughness: 0.88 }
    ),
    roadPavementUniforms
  );
  ctx.roadMat = roadMat;
  ctx.roadPavementUniforms = roadPavementUniforms;
  const P = createStylePalette(ctx);
  const buildingGroups = new Map<string, THREE.Group>();
  ctx.buildingVisualGroups = buildingGroups;
  const makeBuildingGroup = (id: string): THREE.Group => {
    const existing = buildingGroups.get(id);
    if (existing) return existing;
    const bg = new THREE.Group();
    bg.name = `building_${id}`;
    group.add(bg);
    buildingGroups.set(id, bg);
    return bg;
  };

  const M: SharedMaterials = {
    trim: attachWorldDetailPbr(new THREE.MeshStandardMaterial({ color: 0xfbf9f4, roughness: 0.62 }), {
      preset: 'trim',
      tierGroup: 'full',
      worldScale: 0.78,
      normalStrength: 0.12,
      roughStrength: 0.20,
      albedoStrength: 0.0,
    }),
    wall: attachWorldDetailPbr(
      attachPbrSet(
        new THREE.MeshStandardMaterial({ color: 0xf2f4f6, map: createStylizedPlasterTex('#f2f4f6'), roughness: 0.72 }),
        'plaster',
        { repeatX: 4, repeatY: 4, useDiff: false, normalScale: 0.30, roughness: 0.72 }
      ),
      { preset: 'stucco', tierGroup: 'core', worldScale: 0.22, normalStrength: 0.44, roughStrength: 0.26, albedoStrength: 0.16 }
    ),
    plinth: attachWorldDetailPbr(
      attachPbrSet(
        new THREE.MeshStandardMaterial({ color: 0xa2a8ae, roughness: 0.82 }),
        'granite',
        { repeatX: 4, repeatY: 4, useDiff: true, colorTint: 0xa2a8ae, normalScale: 0.38, roughness: 0.82 }
      ),
      { preset: 'granite', tierGroup: 'core', worldScale: 0.34, normalStrength: 0.54, roughStrength: 0.30, albedoStrength: 0.22 }
    ),
    roof: attachPbrSet(
      new THREE.MeshStandardMaterial({ color: 0xc8cdd2, roughness: 0.84 }),
      'roof',
      { repeatX: 6, repeatY: 6, useDiff: true, colorTint: 0xc8cdd2, normalScale: 0.36, roughness: 0.84 }
    ),
    glass: attachCleanGlassDepth(
      new THREE.MeshStandardMaterial({
        color: 0x24465e,
        roughness: 0.06,
        metalness: 0.16,
        envMapIntensity: 1.12,
        transparent: true,
        opacity: 0.62,
      })
    ),
    rail: new THREE.MeshStandardMaterial({ color: 0xc4d0db, roughness: 0.25, metalness: 0.65 }),
    accent: attachWorldDetailPbr(new THREE.MeshStandardMaterial({ color: 0xc22b20, roughness: 0.55 }), {
      preset: 'trim',
      tierGroup: 'full',
      worldScale: 0.78,
      normalStrength: 0.12,
      roughStrength: 0.20,
      albedoStrength: 0.0,
    }),
    band: new THREE.MeshStandardMaterial({
      color: 0xe6ebf0,
      emissive: new THREE.Color(0xffcd78),
      emissiveIntensity: 0,
      roughness: 0.55,
    }),
    redBand: new THREE.MeshStandardMaterial({
      color: 0xc22b20,
      emissive: new THREE.Color(0xff422e),
      emissiveIntensity: 0,
      roughness: 0.55,
    }),
    solar: new THREE.MeshStandardMaterial({ color: 0x2a4563, roughness: 0.22, metalness: 0.55, envMapIntensity: 1.25 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x2c343f, roughness: 0.45, metalness: 0.35 }),
    bronze: attachWorldDetailPbr(
      new THREE.MeshStandardMaterial({ color: 0xc6963a, roughness: 0.38, metalness: 0.55, envMapIntensity: 1.3 }),
      { preset: 'trim', tierGroup: 'full', worldScale: 0.95, normalStrength: 0.10, roughStrength: 0.22, albedoStrength: 0.0 }
    ),
    stone: attachWorldDetailPbr(
      attachPbrSet(
        new THREE.MeshStandardMaterial({ color: 0xc8cdd2, roughness: 0.82 }),
        'granite',
        { repeatX: 6, repeatY: 6, useDiff: true, colorTint: 0xc8cdd2, normalScale: 0.36, roughness: 0.82 }
      ),
      { preset: 'granite', tierGroup: 'full', worldScale: 0.34, normalStrength: 0.52, roughStrength: 0.28, albedoStrength: 0.20 }
    ),
    green: attachTurfMacroVariation(
      attachPbrSet(
        new THREE.MeshStandardMaterial({ color: 0x5ca434, roughness: 0.93 }),
        'grass',
        { repeatX: 12, repeatY: 12, useDiff: true, colorTint: 0x5ca434, normalScale: 0.32, roughness: 0.93 }
      ),
      0.018
    ),
    path: attachWorldDetailPbr(new THREE.MeshStandardMaterial({ color: 0xe2dbd0, roughness: 0.92 }), {
      preset: 'paver',
      tierGroup: 'core',
      worldScale: 0.42,
      normalStrength: 0.58,
      roughStrength: 0.32,
      albedoStrength: 0.24,
    }),
  };
  ctx.grassMats.push(M.green);

  function night(mat: THREE.MeshStandardMaterial, i: number) {
    ctx.nightMats.push({ mat, night: i });
  }
  night(M.band, 1.75);
  night(M.redBand, 1.55);

  function addMesh(geos: THREE.BufferGeometry[], mat: THREE.Material, shadow = false): THREE.Mesh | null {
    if (!geos.length) return null;
    const m = new THREE.Mesh(mergeGeos(geos), mat);
    m.castShadow = shadow;
    m.receiveShadow = true;
    group.add(m);
    return m;
  }

  // Native 1:1 direct building calls (ZERO runInZoneSpace non-uniform scaling!)
  const dormDefs = buildings.filter((b) => b.kind === 'dorm');
  buildings.forEach((b) => {
    if (b.kind === 'dorm') return;
    const bGroup = makeBuildingGroup(b.id);
    if (b.kind === 'teaching') buildTeachingBlock(ctx, bGroup, b, P, M);
    else if (b.kind === 'lixue') buildLixueBuilding(ctx, bGroup, b, P, M);
    else if (b.kind === 'library') buildLibraryBuilding(ctx, bGroup, b, P, M);
    else if (b.kind === 'hongyi') buildHongyiBuilding(ctx, bGroup, b, P, M);
    else if (b.kind === 'canteen') buildCanteenBuilding(ctx, bGroup, b, P, M);
  });

  // 榴园宿舍群（A5–A7 北排日字形 + B3–B5 南排日字双合院，原生 1:1 实测 100m 间距）
  buildDormDistrict(ctx, makeBuildingGroup('DORM_DISTRICT'), P, M, dormDefs);

  // B7 后勤楼（3DGS 实测 11.4m 倒 L 形三层白顶建筑）+ 学校派出所（东北角 U 形院落）
  buildUtilityBlocks(ctx, group, P, M, makeBuildingGroup);

  // 东区体育中心（A8 78×78 + 东附属馆 36×55 + A9 (895,10,45°) + 南侧 3DGS 真实 8+4 片青色标准篮球/排球场）
  const gymDef = buildings.find((b) => b.id === 'A8');
  const poolDef = buildings.find((b) => b.id === 'A9');
  if (gymDef && gymDef.kind === 'gym' && poolDef && poolDef.kind === 'pool') {
    buildSportsComplex(ctx, makeBuildingGroup('SPORTS_COMPLEX'), gymDef, poolDef, P, M);
  }

  ctx.realMat?.registerReflective(M.glass, 1.05);
  // 北大门 + 北校徽区 + 中轴南延单旗杆台（原生 1:1，z = -204）
  buildNorthGate(ctx, makeBuildingGroup('GATE'), landmarks[0], P, M);

  // 昆仑之眼 + 中心双红环广场（原生 1:1，r = 46m）
  buildKunlunEye(ctx, makeBuildingGroup('EYE'), landmarks[1], P, M);

  // 未建与二期规划区虚影框架（默认隐藏，可在设置中开启）
  buildPlannedGhostDistrict(ctx, group);

  // 1:1 真实米制校外街区与连续带状水渠/外环路（仅保留 crop1/crop5/crop6 实景确认建筑）
  buildExteriorDistricts(ctx, group, P, M);

  // Architectural circular presentation disc (R=1560 around 1:1 campus center 250,60) lowered to y = -0.82m
  // underneath the campus pad so all 8 excavated ~50-58cm water basins sit cleanly sunken below grade!
  const DISC_CX = 250;
  const DISC_CZ = 60;
  const DISC_R = 2350;
  const hotanTex = createHotanTerrainTex();
  const groundMat = attachTurfMacroVariation(
    new THREE.MeshStandardMaterial({
      color: 0xdcccb0,
      map: hotanTex,
      roughness: 0.96,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: 2,
      polygonOffsetUnits: 2,
    }),
    0.0045
  );
  ctx.groundMat = groundMat;
  const discSideMat = new THREE.MeshStandardMaterial({ color: 0xcfd6de, roughness: 0.72, metalness: 0.08 });
  const discBotMat = new THREE.MeshStandardMaterial({ color: 0x263242, roughness: 0.9 });
  const discBody = new THREE.Mesh(
    new THREE.CylinderGeometry(DISC_R, DISC_R + 14, 34, 96, 1),
    [discSideMat, groundMat, discBotMat]
  );
  // Top face at -17.75 + 17 = -0.75m (25cm clear below -0.50m water basin floors)
  discBody.position.set(DISC_CX, -17.75, DISC_CZ);
  discBody.receiveShadow = true;
  discBody.frustumCulled = false;
  group.add(discBody);

  // Outer lawn collar at y = -0.01 (R=1560 circle with 1380 x 540 1:1 campus pad cutout)
  const PAVE_CX = 282;
  const PAVE_CZ = 62;
  const PAVE_W = 1380;
  const PAVE_D = 540;
  const collarShape = new THREE.Shape();
  collarShape.absarc(0, 0, DISC_R, 0, Math.PI * 2, false);
  const collarHole = new THREE.Path();
  const hDx = PAVE_CX - DISC_CX;
  const hDy = -(PAVE_CZ - DISC_CZ);
  const hW = PAVE_W / 2 - 0.5;
  const hD = PAVE_D / 2 - 0.5;
  collarHole.moveTo(hDx - hW, hDy - hD);
  collarHole.lineTo(hDx - hW, hDy + hD);
  collarHole.lineTo(hDx + hW, hDy + hD);
  collarHole.lineTo(hDx + hW, hDy - hD);
  collarHole.closePath();
  collarShape.holes.push(collarHole);
  const collarGeo = new THREE.ShapeGeometry(collarShape, 72);
  const cPos = collarGeo.attributes.position;
  const cUv = collarGeo.attributes.uv;
  for (let i = 0; i < cPos.count; i++) {
    cUv.setXY(i, (cPos.getX(i) + DISC_R) / (2 * DISC_R), (cPos.getY(i) + DISC_R) / (2 * DISC_R));
  }
  const outerDesertMat = attachTurfMacroVariation(
    new THREE.MeshStandardMaterial({
      color: 0xd8c6a6,
      map: hotanTex,
      roughness: 0.97,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: 2,
      polygonOffsetUnits: 2,
    }),
    0.004
  );
  const outerLawnCollar = new THREE.Mesh(collarGeo, outerDesertMat);
  outerLawnCollar.rotation.x = -Math.PI / 2;
  outerLawnCollar.position.set(DISC_CX, -0.01, DISC_CZ);
  outerLawnCollar.receiveShadow = true;
  outerLawnCollar.frustumCulled = false;
  group.add(outerLawnCollar);

  // Hide stark white circular coping ring so Hotan desert blends seamlessly to horizon fog
  const discCopingGeo = new THREE.TorusGeometry(DISC_R + 1, 3.2, 8, 128);
  discCopingGeo.rotateX(Math.PI / 2);
  discCopingGeo.scale(1, 0.46, 1);
  const discCoping = new THREE.Mesh(
    discCopingGeo,
    new THREE.MeshStandardMaterial({ color: 0xe6ebf0, roughness: 0.52, metalness: 0.14 })
  );
  discCoping.position.set(DISC_CX, -0.05, DISC_CZ);
  discCoping.frustumCulled = false;
  discCoping.visible = false;
  group.add(discCoping);

  const discPlinth = new THREE.Mesh(
    new THREE.CylinderGeometry(DISC_R + 22, DISC_R + 34, 14, 96, 1),
    new THREE.MeshStandardMaterial({ color: 0x3b495c, roughness: 0.82 })
  );
  discPlinth.position.set(DISC_CX, -31, DISC_CZ);
  discPlinth.frustumCulled = false;
  group.add(discPlinth);

  // Seamless arid Hotan desert horizon apron sharing toroidal hotanTex so zero saucer edge shows
  const desertSkirtGeo = new THREE.RingGeometry(DISC_R - 24, 6200, 96);
  desertSkirtGeo.rotateX(-Math.PI / 2);
  const desertSkirt = new THREE.Mesh(
    desertSkirtGeo,
    new THREE.MeshStandardMaterial({ color: 0xd0be9f, map: hotanTex, roughness: 0.98, metalness: 0.0, fog: true })
  );
  desertSkirt.position.set(DISC_CX, -0.06, DISC_CZ);
  desertSkirt.receiveShadow = true;
  desertSkirt.frustumCulled = false;
  group.add(desertSkirt);

  // Helper to punch water body holes cleanly in a ShapeGeometry pad (shape X = wx - cx, shape Y = -(wz - cz))
  const makeHolePath = (pts: Array<[number, number]>, cx: number, cz: number, shrink = 1.0): THREE.Path => {
    let scx = 0;
    let scz = 0;
    for (const [wx, wz] of pts) {
      scx += wx;
      scz += wz;
    }
    scx /= pts.length;
    scz /= pts.length;
    const mapped: Array<[number, number]> = pts.map(([wx, wz]) => [
      scx + (wx - scx) * shrink - cx,
      -(scz + (wz - scz) * shrink - cz),
    ]);
    let area = 0;
    for (let i = 0; i < mapped.length; i++) {
      const a = mapped[i];
      const b = mapped[(i + 1) % mapped.length];
      area += a[0] * b[1] - b[0] * a[1];
    }
    if (area > 0) mapped.reverse();
    const path = new THREE.Path();
    mapped.forEach(([px, py], idx) => {
      if (idx === 0) path.moveTo(px, py);
      else path.lineTo(px, py);
    });
    path.closePath();
    return path;
  };

  const campusPave = createStylizedPavingTex();
  const paveShape = new THREE.Shape();
  paveShape.moveTo(-PAVE_W / 2, -PAVE_D / 2);
  paveShape.lineTo(PAVE_W / 2, -PAVE_D / 2);
  paveShape.lineTo(PAVE_W / 2, PAVE_D / 2);
  paveShape.lineTo(-PAVE_W / 2, PAVE_D / 2);
  paveShape.closePath();
  for (const wb of campusWaterBodies) {
    paveShape.holes.push(makeHolePath(wb.pts, PAVE_CX, PAVE_CZ, 1.005));
  }
  // Cut exact opening for A10 south sunken underground garage ramp (X[241..272.5], Z[114..119])
  paveShape.holes.push(
    makeHolePath(
      [
        [241.0, 114.0],
        [272.5, 114.0],
        [272.5, 119.0],
        [241.0, 119.0],
      ],
      PAVE_CX,
      PAVE_CZ,
      1.0
    )
  );
  // Cut exact opening for Hongyi NE sunken underground garage ramp (X[269.4..276.6], Z[-142.0..-124.5])
  paveShape.holes.push(
    makeHolePath(
      [
        [269.4, -142.0],
        [276.6, -142.0],
        [276.6, -124.5],
        [269.4, -124.5],
      ],
      PAVE_CX,
      PAVE_CZ,
      1.0
    )
  );
  const paveGeo = new THREE.ShapeGeometry(paveShape, 1);
  const pPos = paveGeo.attributes.position;
  const pUv = paveGeo.attributes.uv;
  for (let i = 0; i < pPos.count; i++) {
    pUv.setXY(i, (pPos.getX(i) + PAVE_W / 2) / PAVE_W, (pPos.getY(i) + PAVE_D / 2) / PAVE_D);
  }
  const pave = new THREE.Mesh(
    paveGeo,
    new THREE.MeshStandardMaterial({
      map: campusPave.map,
      roughnessMap: campusPave.roughnessMap,
      normalMap: campusPave.normalMap,
      normalScale: new THREE.Vector2(0.42, 0.42),
      roughness: 0.94,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    })
  );
  pave.rotation.x = -Math.PI / 2;
  pave.position.set(PAVE_CX, 0.015, PAVE_CZ);
  pave.receiveShadow = true;
  pave.frustumCulled = false;
  group.add(pave);

  const subtractGaps = (a0: number, a1: number, gaps: Array<[number, number]>): Array<[number, number]> => {
    const sorted = gaps
      .map(([g0, g1]): [number, number] => [Math.max(a0, g0), Math.min(a1, g1)])
      .filter(([g0, g1]) => g1 > g0 + 0.1)
      .sort((u, v) => u[0] - v[0]);
    const out: Array<[number, number]> = [];
    let cur = a0;
    for (const [g0, g1] of sorted) {
      if (g0 > cur + 0.1) out.push([cur, g0]);
      cur = Math.max(cur, g1);
    }
    if (cur < a1 - 0.1) out.push([cur, a1]);
    return out;
  };

  const roadGeos: THREE.BufferGeometry[] = [];
  const walkGeos: THREE.BufferGeometry[] = [];
  const dashGeos: THREE.BufferGeometry[] = [];
  const edgeGeos: THREE.BufferGeometry[] = [];
  const yellowLineGeos: THREE.BufferGeometry[] = [];
  const addLaneArrow = (ax: number, az: number, dirSign: 1 | -1) => {
    dashGeos.push(box(2.6, 0.02, 0.26, ax, 0.225, az));
    const headA = box(0.95, 0.02, 0.22);
    headA.rotateY(0.56 * dirSign);
    headA.translate(ax + dirSign * 1.15, 0.225, az - 0.26);
    const headB = box(0.95, 0.02, 0.22);
    headB.rotateY(-0.56 * dirSign);
    headB.translate(ax + dirSign * 1.15, 0.225, az + 0.26);
    dashGeos.push(headA, headB);
  };
  roads.forEach((r) => {
    const w = r.dir === 'h' ? r.len : r.w;
    const d = r.dir === 'h' ? r.w : r.len;
    const swExtra = r.w < 8 ? 3.4 : 4.4;
    const ry = r.dir === 'v' ? 0.1015 : 0.1;
    roadGeos.push(box(w, 0.2, d, r.x, ry, r.z));
    walkGeos.push(box(w + (r.dir === 'h' ? 0 : swExtra), 0.12, d + (r.dir === 'h' ? swExtra : 0), r.x, 0.06, r.z));

    const s0 = (r.dir === 'h' ? r.x : r.z) - r.len / 2;
    const s1 = s0 + r.len;
    const dashGaps: Array<[number, number]> = [];
    const edgeMinGaps: Array<[number, number]> = [];
    const edgeMaxGaps: Array<[number, number]> = [];

    if (r.dir === 'h') {
      roads.forEach((o) => {
        if (o.dir !== 'v') return;
        const oz0 = o.z - o.len / 2;
        const oz1 = o.z + o.len / 2;
        if (oz0 > r.z + r.w / 2 + 1.0 || oz1 < r.z - r.w / 2 - 1.0) return;
        const g0 = o.x - o.w / 2 - 0.55;
        const g1 = o.x + o.w / 2 + 0.55;
        dashGaps.push([g0, g1]);
        if (oz0 < r.z - 0.5) edgeMinGaps.push([g0, g1]);
        if (oz1 > r.z + 0.5) edgeMaxGaps.push([g0, g1]);
      });
      if (Math.abs(r.z - -257) < 0.2) {
        edgeMinGaps.push([-344, -326], [-163, -147], [-133, -121], [196, 220]);
        edgeMaxGaps.push([-122, 120], [858, 886]);
        dashGaps.push([858, 886]);
      }
      if (Math.abs(r.z - -176) < 0.2) {
        dashGaps.push([858, 886]);
        edgeMaxGaps.push([858, 886]);
      }
      if (Math.abs(r.z - -18.5) < 0.2 || Math.abs(r.z - 12.5) < 0.2) {
        dashGaps.push([612, 626]);
      }
    } else {
      roads.forEach((o) => {
        if (o.dir !== 'h') return;
        const ox0 = o.x - o.len / 2;
        const ox1 = o.x + o.len / 2;
        if (ox0 > r.x + r.w / 2 + 1.0 || ox1 < r.x - r.w / 2 - 1.0) return;
        const g0 = o.z - o.w / 2 - 0.55;
        const g1 = o.z + o.w / 2 + 0.55;
        dashGaps.push([g0, g1]);
        if (ox0 < r.x - 0.5) edgeMinGaps.push([g0, g1]);
        if (ox1 > r.x + 0.5) edgeMaxGaps.push([g0, g1]);
      });
      if (Math.abs(r.x + 28) < 0.2 || Math.abs(r.x - 26) < 0.2) {
        dashGaps.push([-196, -182]);
        edgeMinGaps.push([-196, -182]);
        edgeMaxGaps.push([-196, -182]);
      }
    }

    if (r.dir === 'h' && r.lanes === 4) {
      // Double solid yellow centerline along the entire 4-lane East-West arterial (z = -261, width 30m)
      yellowLineGeos.push(box(r.len, 0.02, 0.22, r.x, 0.225, r.z - 0.35));
      yellowLineGeos.push(box(r.len, 0.02, 0.22, r.x, 0.225, r.z + 0.35));
      const n = Math.floor(r.len / 10);
      for (let i = 0; i < n; i++) {
        const ws = r.x - r.len / 2 + i * 10 + 5;
        if (dashGaps.some(([g0, g1]) => ws + 1.8 > g0 && ws - 1.8 < g1)) continue;
        // White dashed lane dividers splitting westbound (2 lanes) & eastbound (2 lanes)
        dashGeos.push(box(3.8, 0.02, 0.2, ws, 0.224, r.z - 7.2));
        dashGeos.push(box(3.8, 0.02, 0.2, ws, 0.224, r.z + 7.2));
      }
      for (let ax = s0 + 36; ax <= s1 - 36; ax += 72) {
        if (dashGaps.some(([g0, g1]) => ax + 3 > g0 && ax - 3 < g1)) continue;
        addLaneArrow(ax, r.z - 10.6, -1);
        addLaneArrow(ax, r.z - 3.8, -1);
        addLaneArrow(ax, r.z + 3.8, 1);
        addLaneArrow(ax, r.z + 10.6, 1);
      }
    } else {
      const n = Math.floor(r.len / 8);
      for (let i = 0; i < n; i++) {
        const t = -r.len / 2 + i * 8 + 4;
        const ws = (r.dir === 'h' ? r.x : r.z) + t;
        const inGap = dashGaps.some(([g0, g1]) => ws + 1.6 > g0 && ws - 1.6 < g1);
        if (inGap) continue;
        if (r.dir === 'h') dashGeos.push(box(3, 0.02, 0.18, ws, 0.224, r.z));
        else dashGeos.push(box(0.18, 0.02, 3, r.x, 0.224, ws));
      }
    }

    if (r.dir === 'h') {
      subtractGaps(s0, s1, edgeMinGaps).forEach(([a, b]) =>
        edgeGeos.push(box(b - a, 0.02, 0.15, (a + b) / 2, 0.224, r.z - r.w / 2 + 0.4))
      );
      subtractGaps(s0, s1, edgeMaxGaps).forEach(([a, b]) =>
        edgeGeos.push(box(b - a, 0.02, 0.15, (a + b) / 2, 0.224, r.z + r.w / 2 - 0.4))
      );
    } else {
      subtractGaps(s0, s1, edgeMinGaps).forEach(([a, b]) =>
        edgeGeos.push(box(0.15, 0.02, b - a, r.x - r.w / 2 + 0.4, 0.224, (a + b) / 2))
      );
      subtractGaps(s0, s1, edgeMaxGaps).forEach(([a, b]) =>
        edgeGeos.push(box(0.15, 0.02, b - a, r.x + r.w / 2 - 0.4, 0.224, (a + b) / 2))
      );
    }
  });

  // Rounded junction aprons at straight H/V intersections and straight-to-curve joins (eliminates harsh blocky overlaps)
  const addJunctionFillet = (jx: number, jz: number, radius: number, yTop = 0.201) => {
    const roadCap = new THREE.CylinderGeometry(radius, radius, 0.2, 20);
    roadCap.translate(jx, yTop - 0.1, jz);
    roadGeos.push(roadCap);
    const walkCap = new THREE.CylinderGeometry(radius + 2.4, radius + 2.4, 0.12, 20);
    walkCap.translate(jx, 0.06, jz);
    walkGeos.push(walkCap);
  };
  for (const hRoad of roads) {
    if (hRoad.dir !== 'h') continue;
    const hx0 = hRoad.x - hRoad.len / 2;
    const hx1 = hRoad.x + hRoad.len / 2;
    for (const vRoad of roads) {
      if (vRoad.dir !== 'v') continue;
      const vz0 = vRoad.z - vRoad.len / 2;
      const vz1 = vRoad.z + vRoad.len / 2;
      if (vRoad.x >= hx0 - 1 && vRoad.x <= hx1 + 1 && hRoad.z >= vz0 - 1 && hRoad.z <= vz1 + 1) {
        const r = Math.min(11.5, Math.max(hRoad.w, vRoad.w) * 0.56);
        addJunctionFillet(vRoad.x, hRoad.z, r, 0.201);
      }
    }
  }
  // Straight-to-curve junction fillets for seamless transitions
  const curveJoins: Array<[number, number, number]> = [
    [-210, 168, 7.6],
    [-195, 219, 7.4],
    [-181, 255, 6.4],
    [-110, 314, 7.8],
    [619.5, 214, 7.6],
    [580, 262, 11.2],
    [534, 314, 7.8],
    [619.5, 7.0, 7.4],
    [872, -176, 8.2],
    [872, -242, 9.2],
    [956, 120, 7.8],
    [-28, -197.5, 5.4],
    [26, -197.5, 5.4],
    [-175, 280, 9.8],
    [-125, -242, 8.5],
    [122, -242, 8.5],
  ];
  for (const [jx, jz, jr] of curveJoins) {
    addJunctionFillet(jx, jz, jr, 0.201);
  }

  // Smooth continuous ribbon curved campus roads (zero Z-fighting via polygonOffset + subtle vertical separation)
  const pushRibbonRoad = (
    pts: Array<[number, number]>,
    width: number,
    segs: number,
    yTop: number,
    opts?: Parameters<typeof buildRibbonMarkingsGeos>[4]
  ) => {
    walkGeos.push(buildRibbonStripGeo(pts, width + 4.2, yTop - 0.08, 0.12, segs));
    roadGeos.push(buildRibbonStripGeo(pts, width, yTop, 0.2, segs));
    const mk = buildRibbonMarkingsGeos(pts, width, yTop + 0.025, segs, opts);
    edgeGeos.push(...mk.edges);
    dashGeos.push(...mk.dashes);
  };
  pushRibbonRoad(NE_CURVE_PTS, NE_CURVE_W, 56, 0.202);
  pushRibbonRoad(WEST_SOUTH_CURVE_PTS, WEST_SOUTH_CURVE_W, 28, 0.202);
  pushRibbonRoad(EAST_DORM_SW_CURVE_PTS, EAST_DORM_SW_CURVE_W, 28, 0.202);
  pushRibbonRoad(NORTH_GATE_ARC_PTS, NORTH_GATE_ARC_W, 64, 0.202, {
    skipCenterDash: (mx, mz) => mz <= -238 || Math.abs(mx + 28) < 5.5 || Math.abs(mx - 26) < 5.5,
    skipEdge: (mx, mz, sd) => mz <= -238 || (sd > 0 && (Math.abs(mx + 28) < 5.5 || Math.abs(mx - 26) < 5.5)),
  });

  // A9 游泳馆正北实景停车场基底（0_0 roi11 exact: X[897..940], Z[-156..-66], 43×90m）+ 西北唯一短接入道
  walkGeos.push(box(48, 0.12, 96, 918.5, 0.06, -111));
  roadGeos.push(box(43, 0.2, 90, 918.5, 0.1, -111));
  walkGeos.push(box(64, 0.13, 12, 910, 0.065, -49));
  // 西北唯一接入通道 (Z=-150, 连接实测 NE_CURVE (875,-150) 至停车场西缘 X=897)
  walkGeos.push(box(25, 0.12, 11.8, 886.5, 0.06, -150));
  roadGeos.push(box(25, 0.2, 8.6, 886.5, 0.1, -150));

  const walkMat = attachPbrSet(
    new THREE.MeshStandardMaterial({
      color: 0xc6cbd0,
      roughness: 0.84,
      polygonOffset: true,
      polygonOffsetFactor: 2,
      polygonOffsetUnits: 2,
    }),
    'granite',
    { repeatX: 14, repeatY: 14, useDiff: true, colorTint: 0xc6cbd0, normalScale: 0.32, roughness: 0.84 }
  );
  // Reuse shared reflective roadMat initialized at top of buildCampusBuildings
  // Draw sidewalks BEFORE asphalt roads, markings last with polygonOffset for zero Z-fighting at all altitudes
  addMesh(walkGeos, walkMat);
  addMesh(roadGeos, roadMat);
  addMesh(
    dashGeos,
    new THREE.MeshStandardMaterial({
      color: 0xf4f7fa,
      roughness: 0.55,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    })
  );
  addMesh(
    edgeGeos,
    new THREE.MeshStandardMaterial({
      color: 0xe3e7ec,
      roughness: 0.58,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    })
  );
  addMesh(
    yellowLineGeos,
    new THREE.MeshStandardMaterial({
      color: 0xebb838,
      roughness: 0.52,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    })
  );

  ctx.labels.push({ name: '相思湖', x: 442, y: 8, z: 244 });
  ctx.labels.push({ name: '西运动场', x: -320, y: 10, z: 118 });
  ctx.labels.push({ name: '东运动场', x: 705, y: 10, z: 136.5 });

  (
    [
      [0, -220, '北大门外'],
      [0, -32, '中轴南'],
      [-210, -93, '图书馆东道路'],
      [182, 72, '食堂西廊前'],
      [298, -7, '宿舍西道'],
      [825, 165, '体育馆南'],
      [402, 196, '湖北岸'],
    ] as const
  ).forEach((s) => ctx.collide.addSafe(s[0], s[1], s[2]));

  const grassGeos: THREE.BufferGeometry[] = [];
  // 停车场东缘封闭绿化缓冲带 + 独立深绿矮绿篱（严禁东侧直出，对齐 roi11 实景）
  grassGeos.push(box(9.0, 0.26, 94, 945.2, 0.13, -111));
  addMesh(
    [box(2.4, 1.35, 92, 941.8, 0.675, -111)],
    P.hedgeGreen
  );
  const promWalkGeos: THREE.BufferGeometry[] = [];
  landmarks.forEach((lm) => {
    if ((lm.kind === 'grass' || lm.kind === 'field') && lm.w && lm.d) {
      grassGeos.push(box(lm.w + 16, 0.08, lm.d + 16, lm.x, 0.04, lm.z));
    }
  });
  grassGeos.push(box(200, 0.08, 42, 0, 0.04, 194));
  // Full 0_0 Xiangsi Lake shoreline lawn surround (covers main basin + west basin + NW/SW arms, zero water clip!)
  {
    const lCx = 398;
    const lCz = 242;
    const lgShape = new THREE.Shape();
    lgShape.moveTo(-188, -62);
    lgShape.lineTo(188, -62);
    lgShape.lineTo(188, 62);
    lgShape.lineTo(-188, 62);
    lgShape.closePath();
    campusWaterBodies.slice(0, 3).forEach((wb) => {
      lgShape.holes.push(makeHolePath(wb.pts, lCx, lCz, 1.008));
    });
    const lgGeo = new THREE.ShapeGeometry(lgShape, 1);
    const lPos = lgGeo.attributes.position;
    const lUv = lgGeo.attributes.uv;
    for (let i = 0; i < lPos.count; i++) {
      lUv.setXY(i, (lPos.getX(i) + 188) / 16, (lPos.getY(i) + 62) / 16);
    }
    const lakeGrassMesh = new THREE.Mesh(lgGeo, M.green);
    lakeGrassMesh.rotation.x = -Math.PI / 2;
    lakeGrassMesh.position.set(lCx, 0.055, lCz);
    lakeGrassMesh.receiveShadow = true;
    group.add(lakeGrassMesh);
  }
  // 教学楼南侧近路绿植带（靠近 z=168 道路北侧）
  const lowHedgeGeos: THREE.BufferGeometry[] = [];
  for (const gxCenter of [-78, 78]) {
    promWalkGeos.push(box(112, 0.22, 16.0, gxCenter, 0.11, 146));
    grassGeos.push(box(110, 0.26, 14.0, gxCenter, 0.13, 146));
    lowHedgeGeos.push(box(108, 0.68, 1.0, gxCenter, 0.46, 140));
    lowHedgeGeos.push(box(108, 0.68, 1.0, gxCenter, 0.46, 152));
    for (let tx = gxCenter - 46; tx <= gxCenter + 46; tx += 15.5) {
      ctx.extraTrees.push([tx, 142, 1.02]);
      ctx.extraTrees.push([tx + 7.2, 150, 0.96]);
    }
  }
  addMesh(lowHedgeGeos, M.green);
  // 教学楼核心区无车行马路：A1–B1 与 A2–B2 中间绿地与双排步行大道（止于 x=±132，零侵占 x=139 道路）
  for (const [x0, x1] of [
    [-132, -52],
    [52, 132],
  ] as const) {
    const pw = x1 - x0;
    const pcx = (x0 + x1) / 2;
    promWalkGeos.push(box(pw, 0.14, 34, pcx, 0.07, 0));
    grassGeos.push(box(pw - 8, 0.22, 14.0, pcx, 0.11, 0));
    for (let tx = x0 + 8; tx <= x1 - 8; tx += 14) {
      ctx.extraTrees.push([tx, -10.5, 1.02]);
      ctx.extraTrees.push([tx, 10.5, 1.02]);
    }
  }
  // 宿舍双大道中央绿化带（0_0 exact: Z=-3.0, 仅在 Alley 1 X[394..416] 断开，Alley 2 X=514 连续！）
  for (const [mx0, mx1] of [
    [148, 286],
    [313, 394],
    [416, 610],
  ] as const) {
    const mw = mx1 - mx0;
    const mcx = (mx0 + mx1) / 2;
    promWalkGeos.push(box(mw, 0.2, 18.8, mcx, 0.1, -3.0));
    grassGeos.push(box(mw - 2.4, 0.25, 16.2, mcx, 0.125, -3.0));
    for (let tx = mx0 + 10; tx <= mx1 - 10; tx += 16) {
      ctx.extraTrees.push([tx, -3.0, 1.02]);
    }
  }
  addMesh(promWalkGeos, M.stone);
  // 全校建筑周圈贴墙绿化带与灌木（Requirement #21，留出主要出入口/坡道/台阶）
  const foundShrubGeos: THREE.BufferGeometry[] = [];
  const addFoundStrip = (cx: number, cz: number, w: number, d: number, gapSide?: 'N' | 'S' | 'E' | 'W') => {
    const sw = 2.6;
    const h = 0.62;
    if (gapSide !== 'N') foundShrubGeos.push(box(w - 6, h, sw, cx, h / 2, cz - d / 2 - sw / 2 - 0.6));
    if (gapSide !== 'S') foundShrubGeos.push(box(w - 6, h, sw, cx, h / 2, cz + d / 2 + sw / 2 + 0.6));
    if (gapSide !== 'W') foundShrubGeos.push(box(sw, h, d - 6, cx - w / 2 - sw / 2 - 0.6, h / 2, cz));
    if (gapSide !== 'E') foundShrubGeos.push(box(sw, h, d - 6, cx + w / 2 + sw / 2 + 0.6, h / 2, cz));
  };
  buildings.forEach((b) => {
    if (b.kind === 'teaching' || b.id === 'A10') {
      // Teaching quad & A10/A11 manage their own exact 1:1 courtyards, lawns, and alley edges
      return;
    } else if (b.id === 'HONGYI') {
      addFoundStrip(b.x, b.z, b.w ?? 92, b.d ?? 58, 'S');
    } else if (b.id === 'A3') {
      addFoundStrip(b.x, b.z, b.w ?? 111, b.d ?? 74, 'N');
    } else if (b.id === 'A4') {
      // Library has 4-sided grand stairs and its own north garden beds
      return;
    } else if (b.id === 'B7') {
      foundShrubGeos.push(box(48, 0.58, 2.2, -287, 0.29, 244.8));
      foundShrubGeos.push(box(2.2, 0.58, 22, -314.2, 0.29, 255));
    }
  });
  addMesh(foundShrubGeos, M.green);

  // 1:1 连续闭合周圈围栏（北围栏焊接至北大门外柱 ±50.3..+45.4 及单座 A14 门墩；东围墙改为 0_0 实测斜线！）
  const fenceGeos: THREE.BufferGeometry[] = [];
  const pierGeos: THREE.BufferGeometry[] = [];
  const hedgeGeos: THREE.BufferGeometry[] = [];
  const FX0 = -396;
  const FZ0 = -193.8;

  function fenceSide(horiz: boolean, fixed: number, a0: number, a1: number, gaps: Array<[number, number]>) {
    const segs: Array<[number, number]> = [];
    let cur = a0;
    gaps.forEach((gp) => {
      if (gp[0] > cur) segs.push([cur, gp[0]]);
      cur = gp[1];
    });
    if (cur < a1) segs.push([cur, a1]);
    segs.forEach((sg) => {
      const L0 = sg[1] - sg[0];
      const mid = (sg[0] + sg[1]) / 2;
      const bx = (l: number, h: number, t: number, y: number, off: number) => {
        if (horiz) fenceGeos.push(box(l, h, t, mid, y, fixed + off));
        else fenceGeos.push(box(t, h, l, fixed + off, y, mid));
      };
      bx(L0, 0.5, 0.3, 0.25, 0);
      bx(L0, 0.08, 0.1, 1.15, 0);
      bx(L0, 0.08, 0.1, 1.95, 0);
      for (let t = sg[0] + 0.3; t < sg[1]; t += 0.75) {
        if (horiz) fenceGeos.push(box(0.06, 1.7, 0.06, t, 1.2, fixed));
        else fenceGeos.push(box(0.06, 1.7, 0.06, fixed, 1.2, t));
      }
      for (let p = sg[0]; p <= sg[1]; p += 60) {
        if (horiz) pierGeos.push(box(1, 2.3, 1, p, 1.15, fixed));
        else pierGeos.push(box(1, 2.3, 1, fixed, 1.15, p));
      }
      if (horiz) hedgeGeos.push(box(L0, 0.8, 0.7, mid, 0.4, fixed + (fixed < 0 ? 1.4 : -1.4)));
      else hedgeGeos.push(box(0.7, 0.8, L0, fixed + (fixed < 0 ? 1.4 : -1.4), 0.4, mid));
      // Solid perimeter fence collider respecting all open gate gaps
      if (horiz) ctx.collide.addAABB(sg[0], sg[1], fixed - 0.35, fixed + 0.35, 2.3, '校园围墙');
      else ctx.collide.addAABB(fixed - 0.35, fixed + 0.35, sg[0], sg[1], 2.3, '校园围墙');
    });
  }

  function fenceSeg(x0: number, z0: number, x1: number, z1: number) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 0.2) return;
    const mx = (x0 + x1) / 2;
    const mz = (z0 + z1) / 2;
    const ang = -Math.atan2(z1 - z0, x1 - x0);
    const addBar = (h: number, t: number, y: number) => {
      const g0 = box(len, h, t);
      g0.rotateY(ang);
      g0.translate(mx, y, mz);
      fenceGeos.push(g0);
    };
    addBar(0.5, 0.3, 0.25);
    addBar(0.08, 0.1, 1.15);
    addBar(0.08, 0.1, 1.95);
    const steps = Math.max(1, Math.floor(len / 0.9));
    for (let i = 1; i < steps; i++) {
      const u = i / steps;
      fenceGeos.push(box(0.06, 1.7, 0.06, x0 + (x1 - x0) * u, 1.2, z0 + (z1 - z0) * u));
    }
    const piers = Math.max(1, Math.floor(len / 50));
    for (let i = 0; i <= piers; i++) {
      const u = i / piers;
      pierGeos.push(box(1, 2.3, 1, x0 + (x1 - x0) * u, 1.15, z0 + (z1 - z0) * u));
    }
    const hg = box(len, 0.8, 0.7);
    hg.rotateY(ang);
    hg.translate(mx - Math.sin(ang) * 1.3, 0.4, mz - Math.cos(ang) * 1.3);
    hedgeGeos.push(hg);
    // Stepped AABB colliders along angled perimeter wall segments
    const colSteps = Math.max(1, Math.ceil(len / 12));
    for (let ci = 0; ci < colSteps; ci++) {
      const u0 = ci / colSteps;
      const u1 = (ci + 1) / colSteps;
      const ax = x0 + (x1 - x0) * u0;
      const az = z0 + (z1 - z0) * u0;
      const bx = x0 + (x1 - x0) * u1;
      const bz = z0 + (z1 - z0) * u1;
      ctx.collide.addAABB(Math.min(ax, bx) - 0.35, Math.max(ax, bx) + 0.35, Math.min(az, bz) - 0.35, Math.max(az, bz) + 0.35, 2.3, '校园围墙');
    }
  }

  // North fence welded to North Gate piers [-50.3, +45.4], A14 [856, 883], and Police compound [970.5, 1023.5]
  fenceSide(true, FZ0, FX0, 1058, [
    [-50.3, 45.4],
    [856.0, 883.0],
    [950.0, 1028.5],
  ]);
  fenceSeg(856.0, FZ0, 856.0, -204.5);
  fenceSeg(883.0, FZ0, 883.0, -204.5);
  // South fence wraps cleanly around B7_SW_UTIL compound (X[-374..-332], Z[288..344]) and stays south of Inner South Perimeter Road!
  const southFencePts: Array<[number, number]> = [
    [FX0, 346.0],
    [-330.0, 346.0],
    [-330.0, 326.5],
    [615, 326.5],
    [615, 293.0],
    [925, 289.0],
  ];
  for (let i = 0; i < southFencePts.length - 1; i++) {
    fenceSeg(southFencePts[i][0], southFencePts[i][1], southFencePts[i + 1][0], southFencePts[i + 1][1]);
  }
  // West perimeter fence along X=-396 with wide open passage Z[266..292] linking the B7 south road directly to the Primary/Middle School road
  fenceSide(false, FX0, FZ0, 346.0, [[266, 292]]);
  // Diagonal East Perimeter Fence (0_0 roi12 exact, closing flush at SE corner [925, 289])
  const eastFencePts: Array<[number, number]> = [
    [1058, -191.5],
    [1028.5, -80],
    [1008.0, 0],
    [988.0, 80],
    [968.0, 160],
    [945.0, 250],
    [925.0, 289],
  ];
  for (let i = 0; i < eastFencePts.length - 1; i++) {
    fenceSeg(eastFencePts[i][0], eastFencePts[i][1], eastFencePts[i + 1][0], eastFencePts[i + 1][1]);
  }
  addMesh(fenceGeos, M.dark);
  addMesh(pierGeos, M.stone);
  addMesh(hedgeGeos, M.green);
  const FX1 = 925;
  const FZ_SOUTH_W = 326.5;
  const FZ_SOUTH_E = 289;

  [
    [FX0, FZ0],
    [FX1, FZ0],
    [FX0, FZ_SOUTH_W],
    [FX1, FZ_SOUTH_E],
  ].forEach((c) => {
    const lm = new THREE.Mesh(
      new THREE.SphereGeometry(0.35, 8, 6),
      new THREE.MeshStandardMaterial({ color: 0xfff2cc, emissive: new THREE.Color(0xffd9a0), emissiveIntensity: 0 })
    );
    lm.position.set(c[0], 2.6, c[1]);
    group.add(lm);
    night(lm.material, 2.2);
    ctx.extraTrees.push([c[0] + (c[0] < 0 ? 4 : -4), c[1] + (c[1] < 0 ? 4 : -4), 1.2]);
  });
  for (let px = FX0 + 24; px < FX1; px += 24) {
    ctx.extraTrees.push([px, FZ0 + 5, 1]);
    const southTreeZ = px < 615 ? FZ_SOUTH_W + 4.5 : FZ_SOUTH_E + 4.5;
    if (!isOnAnyRoad(px, southTreeZ, 2.5)) ctx.extraTrees.push([px, southTreeZ, 1]);
  }
  for (let pz = FZ0 + 24; pz < FZ_SOUTH_E; pz += 24) {
    if (!isOnAnyRoad(FX0 + 5, pz, 2.5)) ctx.extraTrees.push([FX0 + 5, pz, 1]);
    ctx.extraTrees.push([FX1 - 5, pz, 1]);
  }

  // 球场细节 / 乒乓台 / 公告栏 / 公交亭 / 路牌 / 莲叶芦苇
  const detailGeos: THREE.BufferGeometry[] = [];
  const paintGeos: THREE.BufferGeometry[] = [];
  const whiteGeos: THREE.BufferGeometry[] = [];
  const reedGeos: THREE.BufferGeometry[] = [];

  // Two clean information boards positioned beside flag-plaza lawn curbs (clear of Z=-122 pedestrian walkway!)
  [
    [-15.8, -114],
    [15.8, -114],
  ].forEach((c) => {
    detailGeos.push(box(4, 2.4, 0.2, c[0], 1.5, c[1]));
    detailGeos.push(box(0.15, 1.5, 0.15, c[0] - 1.8, 0.75, c[1]));
    detailGeos.push(box(0.15, 1.5, 0.15, c[0] + 1.8, 0.75, c[1]));
    whiteGeos.push(box(3.6, 1.8, 0.06, c[0], 1.6, c[1] + 0.12));
    ctx.collide.addAABB(c[0] - 2.1, c[0] + 2.1, c[1] - 0.35, c[1] + 0.35, 2.7, '旗台公告栏');
  });

  for (let bo = -24; bo <= 24; bo += 6) {
    const bol = new THREE.CylinderGeometry(0.12, 0.12, 0.8, 8);
    bol.translate(bo, 0.4, -62);
    detailGeos.push(bol);
  }
  roads.forEach((r) => {
    for (let t = -r.len / 2 + 30; t < r.len / 2; t += 60) {
      const mh = new THREE.CylinderGeometry(0.5, 0.5, 0.01, 12);
      if (r.dir === 'h') mh.translate(r.x + t, 0.205, r.z);
      else mh.translate(r.x, 0.205, r.z + t);
      detailGeos.push(mh);
    }
  });
  for (let q = 0; q < 4; q++) {
    detailGeos.push(box(0.06, 1, 0.06, 210 + q * 4, 0.5, 128));
    detailGeos.push(box(0.06, 1, 0.06, 210 + q * 4, 0.5, 132));
    detailGeos.push(box(0.05, 0.06, 4, 210 + q * 4, 0.95, 130));
  }

  campusWaterBodies[0].pts.forEach((p, i) => {
    if (i % 2) return;
    const rx = p[0];
    const rz = p[1];
    for (let k = 0; k < 3; k++) {
      const rd = new THREE.ConeGeometry(0.06, 1.4, 5);
      rd.translate(rx + k * 0.3 - 0.3, 0.7, rz + (k % 2) * 0.3);
      reedGeos.push(rd);
    }
    if (i % 6 === 0) {
      const lo = new THREE.CircleGeometry(0.5, 8);
      lo.rotateX(-Math.PI / 2);
      lo.translate(rx - 2, 0.12, rz - 2);
      reedGeos.push(lo);
    }
  });

  addMesh(detailGeos, new THREE.MeshStandardMaterial({ color: 0x4d5662, roughness: 0.65, metalness: 0.3 }));
  addMesh(paintGeos, new THREE.MeshStandardMaterial({ color: 0x357ca1, roughness: 0.75 }));
  addMesh(whiteGeos, new THREE.MeshStandardMaterial({ color: 0xf0f4f8, roughness: 0.58 }));
  addMesh(reedGeos, new THREE.MeshStandardMaterial({ color: 0x62a04f, roughness: 0.92 }));
  addMesh(grassGeos, M.green);

  return M;
}
