import * as THREE from 'three';
import { canvasTex, createRealisticTurfTex, createRubberTrackTex } from '../../engine/stylizedTextures';
import type { CampusContext } from '../types';
import {
  EAST_OUTER_ROAD_PTS,
  EAST_OUTER_ROAD_W,
  NORTH_CANAL_EAST_PTS,
  NORTH_CANAL_W,
  NORTH_CANAL_WEST_PTS,
  SE_CURVE_PTS,
  SE_CURVE_W,
} from '../layout';
import type { SharedMaterials } from '../buildings';
import {
  addMergedMesh,
  addParapetRoof,
  addRoofMepPack,
  attachNightWindowRhythm,
  box,
  buildRibbonMarkingsGeos,
  buildRibbonStripGeo,
  createAshlarPbrSet,
  type StylePalette,
} from './architecturalKit';
import { buildSatelliteSurroundings } from './satelliteSurroundings';

interface ExtBlockSpec {
  id: string;
  cx: number;
  cz: number;
  w: number;
  d: number;
  h: number;
  wallColor: number;
  floors: number;
  roofTint?: number;
  name: string;
}

/**
 * 0_0 HD native exterior districts (zero fictional filler):
 * - North opposite row & east exterior utility
 * - Split West Schools: 和田县第三小学 (north, former FIELD_W2) + 和田县实验中学 (south) with external dashed labels
 * - Under-construction 万达广场（在建） north/NE of Library (X[-344..-158], Z[-402..-273])
 * - East dry earth/scrub strip (NO blue EAST_CANAL!) & North dry concrete drainage ditch (NO blue NORTH_CANAL!)
 */
const EXTERIOR_BLOCKS: ExtBlockSpec[] = [
  // East exterior utility (North-west block rebuilt explicitly as 万达西侧综合商业与厂房建筑群 below)
  { id: 'EXT_SE_UTIL', cx: 919, cz: 239, w: 25, d: 22, h: 6.8, wallColor: 0xdadce0, floors: 2, name: '东南配套用房' },
];

export function buildExteriorDistricts(
  ctx: CampusContext,
  parent: THREE.Object3D,
  _P: StylePalette,
  M: SharedMaterials
) {
  const grp = new THREE.Group();
  grp.name = 'exterior_districts_1to1';
  parent.add(grp);

  const wallLightGeos: THREE.BufferGeometry[] = [];
  const wallWarmGeos: THREE.BufferGeometry[] = [];
  const plinthGeos: THREE.BufferGeometry[] = [];
  const glassGeos: THREE.BufferGeometry[] = [];
  const frameGeos: THREE.BufferGeometry[] = [];
  const parapetGeos: THREE.BufferGeometry[] = [];
  const roofGeos: THREE.BufferGeometry[] = [];
  const blueRoofGeos: THREE.BufferGeometry[] = [];
  const copingGeos: THREE.BufferGeometry[] = [];
  const mepGeos: THREE.BufferGeometry[] = [];
  const plazaGeos: THREE.BufferGeometry[] = [];

  for (const b of EXTERIOR_BLOCKS) {
    const plinthH = Math.min(3.8, Math.max(2.6, b.h * 0.16));
    const bodyH = b.h - plinthH;
    plazaGeos.push(box(b.w + 8, 0.1, b.d + 8, b.cx, 0.05, b.cz));
    plinthGeos.push(box(b.w + 0.3, plinthH, b.d + 0.3, b.cx, plinthH / 2, b.cz));
    (b.wallColor >= 0xd60000 ? wallWarmGeos : wallLightGeos).push(box(b.w, bodyH, b.d, b.cx, plinthH + bodyH / 2, b.cz));
    if (b.floors >= 2) {
      const floorH = bodyH / Math.max(1, b.floors - 1);
      const bandH = Math.min(2.0, floorH * 0.54);
      for (let fl = 0; fl < b.floors - 1; fl++) {
        const wy = plinthH + fl * floorH + floorH * 0.54;
        glassGeos.push(
          box(b.w - 3.2, bandH, 0.18, b.cx, wy, b.cz - b.d / 2 - 0.06),
          box(b.w - 3.2, bandH, 0.18, b.cx, wy, b.cz + b.d / 2 + 0.06),
          box(0.18, bandH, b.d - 3.2, b.cx - b.w / 2 - 0.06, wy, b.cz),
          box(0.18, bandH, b.d - 3.2, b.cx + b.w / 2 + 0.06, wy, b.cz)
        );
      }
    }
    addParapetRoof(b.cx, b.cz, b.w, b.d, b.h, { parapet: parapetGeos, roof: b.roofTint ? blueRoofGeos : roofGeos, coping: copingGeos }, { parapetH: 0.85, parapetT: 0.45, copingH: 0.14 });
    if (b.h >= 12) addRoofMepPack(b.cx, b.cz, b.w, b.d, b.h + 0.14, { body: mepGeos, frame: frameGeos });
    ctx.collide.addAABB(b.cx - b.w / 2, b.cx + b.w / 2, b.cz - b.d / 2, b.cz + b.d / 2, b.h, b.name);
  }

  // =========================================================================
  // 1. 和田县第三小学 (0_0 roi02: X[-595..-395], Z[60..241], contains former FIELD_W2!)
  // =========================================================================
  {
    const priTrackMat = new THREE.MeshStandardMaterial({
      map: createRubberTrackTex(),
      color: 0xffffff,
      roughness: 0.92,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const priTurfMat = new THREE.MeshStandardMaterial({
      map: createRealisticTurfTex(),
      color: 0xffffff,
      roughness: 0.94,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const chalkMat = new THREE.MeshStandardMaterial({ color: 0xf6f5eb, roughness: 0.72, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    const fenceGeos: THREE.BufferGeometry[] = [];
    // School apron + perimeter wall (north Z=63, south Z=236, east X=-401 -> 5m gap from campus west fence X=-396)
    plazaGeos.push(box(194, 0.06, 178, -498, 0.03, 150));
    fenceGeos.push(box(194, 2.2, 0.3, -498, 1.1, 63));
    fenceGeos.push(box(194, 2.2, 0.3, -498, 1.1, 236));
    fenceGeos.push(box(0.45, 2.4, 173, -401, 1.2, 149.5));
    copingGeos.push(box(0.62, 0.16, 173.2, -401, 2.48, 149.5));
    for (let wz = 65; wz <= 234; wz += 16) {
      fenceGeos.push(box(0.68, 2.65, 0.68, -401, 1.325, wz));
      copingGeos.push(box(0.84, 0.16, 0.84, -401, 2.73, wz));
    }
    // Track X[-460..-408], Z[68..181] (52×113m) using capsule stadium Shape
    const trackOuter = new THREE.Shape();
    const tCx = -434;
    const tCz = 124.5;
    const tR = 26.0;
    const tHalf = 30.5;
    trackOuter.absarc(0, tHalf, tR, 0, Math.PI, false);
    trackOuter.absarc(0, -tHalf, tR, Math.PI, Math.PI * 2, false);
    trackOuter.closePath();
    const tGeo = new THREE.ShapeGeometry(trackOuter, 24);
    tGeo.rotateX(-Math.PI / 2);
    tGeo.translate(tCx, 0.11, tCz);
    const tMesh = new THREE.Mesh(tGeo, priTrackMat);
    tMesh.receiveShadow = true;
    grp.add(tMesh);

    const pitchMesh = new THREE.Mesh(box(32, 0.06, 90, tCx, 0.14, tCz), priTurfMat);
    pitchMesh.receiveShadow = true;
    grp.add(pitchMesh);
    const lineGeos: THREE.BufferGeometry[] = [
      box(28, 0.02, 0.18, tCx, 0.18, tCz - 42),
      box(28, 0.02, 0.18, tCx, 0.18, tCz + 42),
      box(28, 0.02, 0.18, tCx, 0.18, tCz),
      box(0.18, 0.02, 84, tCx - 14, 0.18, tCz),
      box(0.18, 0.02, 84, tCx + 14, 0.18, tCz),
      new THREE.RingGeometry(4.2, 4.4, 24).rotateX(-Math.PI / 2).translate(tCx, 0.185, tCz),
    ];
    addMergedMesh(grp, lineGeos, chalkMat, false, false);
    // West grandstand/canopy + south paved apron
    wallLightGeos.push(box(6.0, 4.4, 112, -466, 2.2, 121));
    plazaGeos.push(box(61, 0.09, 44, -435.5, 0.045, 204));
    // Primary school buildings (NW, Mid-W, main angled C/U, south gatehouse) + visible window bands
    [
      [-575.5, 80.5, 39, 19, 13.5],
      [-589, 123, 12, 22, 10.5],
      [-511, 234, 14, 6, 4.2],
    ].forEach(([cx, cz, w, d, h]) => {
      wallWarmGeos.push(box(w, h, d, cx, h / 2, cz));
      addParapetRoof(cx, cz, w, d, h, { parapet: parapetGeos, roof: roofGeos, coping: copingGeos }, { parapetH: 0.7 });
      if (h > 6) {
        for (let wy = 3.2; wy < h - 2.0; wy += 3.8) {
          glassGeos.push(box(w - 2.6, 1.7, 0.2, cx, wy, cz - d / 2 - 0.08), box(w - 2.6, 1.7, 0.2, cx, wy, cz + d / 2 + 0.08));
          glassGeos.push(box(0.2, 1.7, d - 2.6, cx - w / 2 - 0.08, wy, cz), box(0.2, 1.7, d - 2.6, cx + w / 2 + 0.08, wy, cz));
        }
      }
      ctx.collide.addAABB(cx - w / 2, cx + w / 2, cz - d / 2, cz + d / 2, h, '和田县第三小学');
    });
    // Main angled C/U classroom complex (roi02: X[-595..-491], Z[143..214])
    const pGrp = new THREE.Group();
    pGrp.position.set(-543, 0, 178);
    pGrp.rotation.y = -0.18;
    grp.add(pGrp);
    const puW: THREE.BufferGeometry[] = [
      box(86, 14.5, 20, 0, 7.25, -22),
      box(18, 14.5, 52, -34, 7.25, 6),
      box(14, 14.5, 48, 36, 7.25, 4),
    ];
    const puR: THREE.BufferGeometry[] = [];
    const puC: THREE.BufferGeometry[] = [];
    const puG: THREE.BufferGeometry[] = [];
    for (const wy of [3.4, 7.4, 11.4]) {
      puG.push(box(80, 1.8, 0.22, 0, wy, -32.1), box(80, 1.8, 0.22, 0, wy, -11.9));
      puG.push(box(0.22, 1.8, 46, -43.1, wy, 6), box(0.22, 1.8, 42, 43.1, wy, 4));
    }
    addParapetRoof(0, -22, 86, 20, 14.5, { parapet: puW, roof: puR, coping: puC });
    addParapetRoof(-34, 6, 18, 52, 14.5, { parapet: puW, roof: puR, coping: puC });
    addParapetRoof(36, 4, 14, 48, 14.5, { parapet: puW, roof: puR, coping: puC });
    addMergedMesh(pGrp, puW, new THREE.MeshStandardMaterial({ color: 0xe3dcd2, roughness: 0.78 }), true, true);
    addMergedMesh(pGrp, puR, M.roof, false, true);
    addMergedMesh(pGrp, puC, M.dark, false, true);
    addMergedMesh(pGrp, puG, new THREE.MeshStandardMaterial({ color: 0x3b5873, roughness: 0.16, metalness: 0.4 }), false, false);
    addMergedMesh(grp, fenceGeos, M.stone, true, true);
    ctx.collide.addOBB(-543, 178, 44, 34, -0.18, 14.5, '和田县第三小学教学楼');
    ctx.labels.push({ name: '和田县第三小学', x: -495, y: 22, z: 145, kind: 'external' });
  }

  // =========================================================================
  // 2. Separating E-W Public Road (Z[269..287]) + White Overpass ([-487..-476])
  // =========================================================================
  const extRoadGeos: THREE.BufferGeometry[] = [
    buildRibbonStripGeo(EAST_OUTER_ROAD_PTS, EAST_OUTER_ROAD_W, 0.2, 0.2, 48),
    buildRibbonStripGeo(SE_CURVE_PTS, SE_CURVE_W, 0.2, 0.2, 48),
    box(224, 0.2, 18, -508, 0.1, 278),
    // Tapered rounded west turnaround pad replacing abrupt squared-off dead-end in desert sand
    new THREE.CylinderGeometry(11.5, 11.8, 0.2, 24).translate(-620, 0.1, 278),
  ];
  const extWalkGeos: THREE.BufferGeometry[] = [
    buildRibbonStripGeo(EAST_OUTER_ROAD_PTS, EAST_OUTER_ROAD_W + 4.4, 0.12, 0.12, 48),
    buildRibbonStripGeo(SE_CURVE_PTS, SE_CURVE_W + 4.0, 0.12, 0.12, 48),
    box(224, 0.12, 24, -508, 0.06, 278),
    new THREE.CylinderGeometry(14.0, 14.4, 0.12, 24).translate(-620, 0.06, 278),
  ];
  // Green median islands + white pedestrian overpass across separating road + continuous dual side ramps & guardrails
  const extGreenGeos: THREE.BufferGeometry[] = [
    box(66, 0.2, 12, -437, 0.1, 259.5),
    box(21, 0.2, 45, -444.5, 0.1, 352.5),
  ];
  wallLightGeos.push(box(11, 1.4, 27, -481.5, 6.2, 277.5));
  wallLightGeos.push(box(11, 5.5, 2.2, -481.5, 2.75, 265.2));
  wallLightGeos.push(box(11, 5.5, 2.2, -481.5, 2.75, 289.8));
  // Main deck side guardrails (both W & E edges)
  frameGeos.push(box(0.24, 1.15, 27.4, -486.9, 7.45, 277.5));
  frameGeos.push(box(0.24, 1.15, 27.4, -476.1, 7.45, 277.5));
  // Continuous dual side access ramps & landings on BOTH East & West sides (N & S approaches) with tubular handrails
  for (const sgn of [-1, 1]) {
    const landZ = 277.5 + sgn * 14.5;
    wallLightGeos.push(box(16.5, 0.55, 4.2, -481.5, 6.1, landZ));
    frameGeos.push(box(16.5, 1.1, 0.20, -481.5, 7.1, landZ + sgn * 2.0));
    for (const sideX of [-1, 1]) {
      const rx = -481.5 + sideX * 9.8;
      const rampZ = landZ + sgn * 7.8;
      const ramp = box(3.4, 0.52, 14.2);
      ramp.rotateX(sgn * 0.42);
      ramp.translate(rx, 3.05, rampZ);
      wallLightGeos.push(ramp);
      // Support mid-piers under each ramp
      wallLightGeos.push(box(0.65, 3.2, 0.65, rx, 1.6, rampZ));
      // Twin dark steel guardrails along both sides of every ramp
      for (const edgeOff of [-1.62, 1.62]) {
        const rail = box(0.18, 1.12, 14.4);
        rail.rotateX(sgn * 0.42);
        rail.translate(rx + edgeOff, 3.85, rampZ);
        frameGeos.push(rail);
      }
    }
  }
  for (let si = 0; si < 6; si++) {
    glassGeos.push(box(6.4, 0.25, 2.6, -481.5, 7.02, 267.5 + si * 4.0));
  }

  // =========================================================================
  // 3. 和田县实验中学 (0_0 roi02: X[-595..-395], Z[308..395]) — 精细实景重建
  // =========================================================================
  {
    const midFenceGeos: THREE.BufferGeometry[] = [
      // North wall with main gate opening X[-572..-554], east end trimmed cleanly at X=-401
      box(22.5, 2.2, 0.34, -583.75, 1.1, 312),
      box(153.0, 2.2, 0.34, -477.5, 1.1, 312),
      // East, South, West perimeter walls (east X=-401 separated 5m from campus west fence X=-396!)
      box(0.34, 2.2, 164, -401, 1.1, 394.0),
      box(194, 2.2, 0.34, -498, 1.1, 476),
      box(0.34, 2.2, 164, -595, 1.1, 394.0),
      // Gate piers
      box(1.1, 3.3, 1.1, -572.5, 1.65, 312),
      box(1.1, 3.3, 1.1, -553.5, 1.65, 312),
    ];
    addMergedMesh(grp, midFenceGeos, M.stone, true, true);
    plazaGeos.push(box(194, 0.06, 86, -498, 0.03, 354.5));
    plazaGeos.push(box(194, 0.06, 80, -498, 0.03, 436.5)); // Full south schoolyard paved apron (zero bare desert void)
    extGreenGeos.push(box(96, 0.12, 54, -530, 0.06, 437.0)); // Landscaped green lawn inside west half of south yard

    // Main Entrance Gatehouse & School Signboard (X[-573..-554], Z[304..313])
    wallWarmGeos.push(box(6.4, 4.4, 7.2, -575.6, 2.2, 310.2));
    wallWarmGeos.push(box(6.4, 4.4, 7.2, -550.4, 2.2, 310.2));
    plinthGeos.push(box(21.6, 1.1, 4.2, -563.0, 5.1, 311.5));
    glassGeos.push(box(4.8, 1.8, 0.22, -575.6, 2.4, 306.5));
    glassGeos.push(box(4.8, 1.8, 0.22, -550.4, 2.4, 306.5));
    const midGateTex = canvasTex(512, 96, (gg, gw, gh) => {
      gg.fillStyle = '#183f73';
      gg.fillRect(0, 0, gw, gh);
      gg.strokeStyle = '#f2cf78';
      gg.lineWidth = 4;
      gg.strokeRect(5, 5, gw - 10, gh - 10);
      gg.fillStyle = '#f7e1a0';
      gg.font = 'bold 46px "Microsoft YaHei", sans-serif';
      gg.textAlign = 'center';
      gg.textBaseline = 'middle';
      gg.fillText('和田县实验中学', gw / 2, gh / 2 + 2);
    });
    midGateTex.colorSpace = THREE.SRGBColorSpace;
    const midGateSign = new THREE.Mesh(
      new THREE.PlaneGeometry(14.0, 2.2),
      new THREE.MeshStandardMaterial({ map: midGateTex, roughness: 0.42 })
    );
    midGateSign.position.set(-563.0, 5.15, 309.32);
    midGateSign.rotation.y = Math.PI;
    grp.add(midGateSign);

    // Entrance Plaza & Flagpole Cluster
    plazaGeos.push(box(44, 0.09, 20, -495.5, 0.045, 323));
    const flagMat = new THREE.MeshStandardMaterial({ color: 0xe3e7ed, metalness: 0.72, roughness: 0.28 });
    const midFlagGeos: THREE.BufferGeometry[] = [
      new THREE.CylinderGeometry(0.11, 0.16, 13.5, 10).translate(-495.5, 6.75, 321.5),
      box(4.2, 0.45, 3.2, -495.5, 0.22, 321.5),
    ];
    addMergedMesh(grp, midFlagGeos, flagMat, true, true);
    const midFlagCloth = new THREE.Mesh(
      new THREE.PlaneGeometry(2.6, 1.7),
      new THREE.MeshStandardMaterial({ color: 0xd92626, roughness: 0.75, side: THREE.DoubleSide })
    );
    midFlagCloth.position.set(-494.1, 12.2, 321.5);
    grp.add(midFlagCloth);

    // O-shaped hollow courtyard teaching building (X[-522..-469], Z[335..375], hollow [-506..-482, 346..362])
    const oH = 16.5;
    const midCourtGrass = new THREE.Mesh(
      box(22, 0.08, 14, -494.0, 0.08, 354.0),
      new THREE.MeshStandardMaterial({ color: 0x4b8744, roughness: 0.94 })
    );
    midCourtGrass.receiveShadow = true;
    grp.add(midCourtGrass);
    [
      [-495.5, 340.5, 53, 11],
      [-495.5, 368.5, 53, 13],
      [-514.0, 354.0, 16, 16],
      [-475.5, 354.0, 13, 16],
    ].forEach(([ox, oz, ow, od]) => {
      plinthGeos.push(box(ow + 0.3, 3.0, od + 0.3, ox, 1.5, oz));
      wallLightGeos.push(box(ow, oH, od, ox, oH / 2, oz));
      addParapetRoof(ox, oz, ow, od, oH, { parapet: parapetGeos, roof: roofGeos, coping: copingGeos }, { parapetH: 0.78, parapetT: 0.44, copingH: 0.14 });
      for (const wy of [4.6, 8.6, 12.6]) {
        glassGeos.push(box(ow - 2.6, 2.0, 0.28, ox, wy, oz - od / 2 - 0.12), box(ow - 2.6, 2.0, 0.28, ox, wy, oz + od / 2 + 0.12));
        glassGeos.push(box(0.28, 2.0, od - 2.6, ox - ow / 2 - 0.12, wy, oz), box(0.28, 2.0, od - 2.6, ox + ow / 2 + 0.12, wy, oz));
        // Architectural horizontal sunshade / spandrel ribs
        parapetGeos.push(box(ow + 0.35, 0.32, od + 0.35, ox, wy - 1.25, oz));
      }
      // Vertical pilasters along N/S facades
      for (let px = ox - ow / 2 + 4.5; px <= ox + ow / 2 - 4.0; px += 9.0) {
        parapetGeos.push(box(0.65, oH, 0.42, px, oH / 2, oz - od / 2 - 0.16));
        parapetGeos.push(box(0.65, oH, 0.42, px, oH / 2, oz + od / 2 + 0.16));
      }
      ctx.collide.addAABB(ox - ow / 2, ox + ow / 2, oz - od / 2, oz + od / 2, oH, '和田县实验中学');
    });
    // North Main Entrance Canopy on O-building
    plinthGeos.push(box(14, 0.65, 4.4, -495.5, 4.1, 333.2));
    frameGeos.push(box(0.45, 4.0, 0.45, -501.0, 2.0, 331.4));
    frameGeos.push(box(0.45, 4.0, 0.45, -490.0, 2.0, 331.4));
    addRoofMepPack(-495.5, 340.5, 22, 6, oH + 0.14, { body: mepGeos, frame: frameGeos });
    addRoofMepPack(-495.5, 368.5, 24, 7, oH + 0.14, { body: mepGeos, frame: frameGeos });

    // SW wing [-595..-562, 335..385] (dormitory/lab wing) with articulated balconies & window bands
    plinthGeos.push(box(33.4, 2.8, 50.4, -578.5, 1.4, 360));
    wallWarmGeos.push(box(33, 14.0, 50, -578.5, 7.0, 360));
    addParapetRoof(-578.5, 360, 33, 50, 14.0, { parapet: parapetGeos, roof: roofGeos, coping: copingGeos }, { parapetH: 0.72 });
    for (const wy of [3.8, 7.4, 11.0]) {
      glassGeos.push(box(30, 1.95, 0.28, -578.5, wy, 334.86), box(30, 1.95, 0.28, -578.5, wy, 385.14));
      glassGeos.push(box(0.28, 1.95, 46, -595.14, wy, 360), box(0.28, 1.95, 46, -561.86, wy, 360));
      parapetGeos.push(box(33.5, 0.3, 50.5, -578.5, wy - 1.18, 360));
    }
    addRoofMepPack(-578.5, 360, 18, 22, 14.14, { body: mepGeos, frame: frameGeos });
    ctx.collide.addAABB(-595, -562, 335, 385, 14.0, '和田县实验中学副楼');

    // East outdoor sports court inside middle school (shifted east to X[-438..-406] to clear NE gatehouse/aux X[-453..-440])
    const midCourtMat = new THREE.MeshStandardMaterial({ color: 0x2f6a99, roughness: 0.78, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const midCourtRedMat = new THREE.MeshStandardMaterial({ color: 0xa8473c, roughness: 0.82, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const midCourtBase = new THREE.Mesh(box(34, 0.08, 44, -422, 0.06, 357), midCourtRedMat);
    midCourtBase.receiveShadow = true;
    grp.add(midCourtBase);
    for (const czCourt of [345, 369]) {
      const cb = new THREE.Mesh(box(25, 0.08, 15, -422, 0.09, czCourt), midCourtMat);
      cb.receiveShadow = true;
      grp.add(cb);
    }

    // NE gatehouse / auxiliary building (0_0 gap3 verified: X[-453..-440], Z[335..343], 13m×8m, h=5.2m)
    plinthGeos.push(box(13.4, 1.2, 8.4, -446.5, 0.6, 339.0));
    wallLightGeos.push(box(13.0, 5.2, 8.0, -446.5, 2.6, 339.0));
    addParapetRoof(-446.5, 339.0, 13.0, 8.0, 5.2, { parapet: parapetGeos, roof: roofGeos, coping: copingGeos }, { parapetH: 0.45 });
    blueRoofGeos.push(box(10.6, 0.28, 3.0, -446.5, 3.85, 333.8)); // North blue-metal porch canopy
    frameGeos.push(box(0.28, 3.8, 0.28, -451.0, 1.9, 332.6), box(0.28, 3.8, 0.28, -442.0, 1.9, 332.6));
    glassGeos.push(box(9.6, 1.8, 0.22, -446.5, 2.6, 334.92), box(9.6, 1.8, 0.22, -446.5, 2.6, 343.08));
    ctx.collide.addAABB(-453.0, -440.0, 335.0, 343.0, 5.2, '和田县实验中学东北辅助楼');

    // Large southern rectangular school hall / complex (0_0 gap3 verified: X[-467..-430], Z[425..469], 37m×44m, h=10.2m)
    const sH = 10.2;
    const sCx = -448.5;
    const sCz = 447.0;
    const sW = 37.0;
    const sD = 44.0;
    plinthGeos.push(box(sW + 0.4, 2.4, sD + 0.4, sCx, 1.2, sCz));
    wallLightGeos.push(box(sW, sH, sD, sCx, sH / 2, sCz));
    addParapetRoof(sCx, sCz, sW, sD, sH, { parapet: parapetGeos, roof: roofGeos, coping: copingGeos }, { parapetH: 0.72, parapetT: 0.44, copingH: 0.14 });
    for (const wy of [3.2, 6.2, 8.8]) {
      glassGeos.push(box(sW - 3.2, 1.65, 0.26, sCx, wy, sCz - sD / 2 - 0.10), box(sW - 3.2, 1.65, 0.26, sCx, wy, sCz + sD / 2 + 0.10));
      glassGeos.push(box(0.26, 1.65, sD - 3.2, sCx - sW / 2 - 0.10, wy, sCz), box(0.26, 1.65, sD - 3.2, sCx + sW / 2 + 0.10, wy, sCz));
      parapetGeos.push(box(sW + 0.34, 0.28, sD + 0.34, sCx, wy - 0.98, sCz));
    }
    addRoofMepPack(sCx, sCz, 18, 22, sH + 0.14, { body: mepGeos, frame: frameGeos });
    ctx.collide.addAABB(-467.0, -430.0, 425.0, 469.0, sH, '和田县实验中学南区综合楼');

    // Campus greenery strips flanking main entrance
    extGreenGeos.push(box(28, 0.14, 14, -536, 0.07, 324));
    extGreenGeos.push(box(20, 0.14, 10, -456, 0.07, 323));
    ctx.labels.push({ name: '和田县实验中学', x: -495, y: 24, z: 355, kind: 'external' });
  }

  // =========================================================================
  // 4. 昆田万达（严格按原生 0_0 3DGS 点云与正射/DSM 实测重建: X[-343..-151], Z[-408..-275]）
  //    - 南侧 156m 已封顶商业主楼（H=24.2~24.6m，中央退台露台 H=13.6m + 27.6m 采光中庭 + S1/S5 圆弧凸角 + 鲜红招牌箱）
  //    - 北侧 8 栋金街商业群（N1 U形南圆弧凸角 + N5~N8 北界闭合并齐 Z=-408）+ 东北大弧翼裙楼（H=10.8m + 15.2m 东北楼梯堡垒）
  //    - 零塔吊、零绿网；南侧施工收尾前场含 9 座实测活动板房（东扩至 -155）+ 倾斜 -0.44rad 蓝顶棚 W4 + 西南橙红围挡折线
  // =========================================================================
  {
    const mallCladMat = new THREE.MeshStandardMaterial({ color: 0xd2d4d0, roughness: 0.72, metalness: 0.05 });
    const mallSalmonMat = new THREE.MeshStandardMaterial({ color: 0xc98f87, roughness: 0.68, metalness: 0.06 });
    const mallDarkTrimMat = new THREE.MeshStandardMaterial({ color: 0x38424e, roughness: 0.44, metalness: 0.48 });
    const mallGlassMat = attachNightWindowRhythm(
      new THREE.MeshStandardMaterial({
        color: 0x35536b,
        roughness: 0.18,
        metalness: 0.62,
        emissive: new THREE.Color(0xffe1a8),
        emissiveIntensity: 0.04,
      }),
      { cellW: 4.2, cellH: 3.6, warmMix: true }
    );
    ctx.nightMats.push({ mat: mallGlassMat, night: 0.88 });

    const jinJieWallMat = new THREE.MeshStandardMaterial({ color: 0xe6ddd2, roughness: 0.76, metalness: 0.04 });
    const jinJieAccentMat = new THREE.MeshStandardMaterial({ color: 0xc9b9a6, roughness: 0.72, metalness: 0.06 });
    const wandaRoofMat = new THREE.MeshStandardMaterial({ color: 0x62666b, roughness: 0.88, metalness: 0.05 });
    const skylightMat = attachNightWindowRhythm(
      new THREE.MeshStandardMaterial({
        color: 0x8bb6d4,
        roughness: 0.16,
        metalness: 0.42,
        emissive: new THREE.Color(0xffdfa0),
        emissiveIntensity: 0.06,
      }),
      { cellW: 5.0, cellH: 3.0, warmMix: true }
    );
    ctx.nightMats.push({ mat: skylightMat, night: 0.75 });

    const forecourtEarthMat = new THREE.MeshStandardMaterial({ color: 0x8a857c, roughness: 0.94, metalness: 0.02 });
    const forecourtPathMat = new THREE.MeshStandardMaterial({ color: 0xbec2c6, roughness: 0.88, metalness: 0.02 });
    const cabinWallMat = new THREE.MeshStandardMaterial({ color: 0xedf1f5, roughness: 0.66, metalness: 0.08 });
    const cabinRoofGreyMat = new THREE.MeshStandardMaterial({ color: 0xa6aab0, roughness: 0.72, metalness: 0.16 });
    const cabinRoofWhiteMat = new THREE.MeshStandardMaterial({ color: 0xcfd4da, roughness: 0.66, metalness: 0.14 });
    const blueShedRoofMat = new THREE.MeshStandardMaterial({ color: 0x3b7bb8, roughness: 0.48, metalness: 0.28 });
    const hoardPanelMat = new THREE.MeshStandardMaterial({ color: 0xe6ddd2, roughness: 0.70, metalness: 0.06 });
    const hoardAccentMat = new THREE.MeshStandardMaterial({ color: 0xd46936, roughness: 0.56, metalness: 0.14 });
    const redFasciaMat = new THREE.MeshStandardMaterial({
      color: 0xdc3c4c,
      roughness: 0.40,
      metalness: 0.12,
      emissive: new THREE.Color(0xb82230),
      emissiveIntensity: 0.16,
    });
    ctx.nightMats.push({ mat: redFasciaMat, night: 0.98 });

    const cladGeos: THREE.BufferGeometry[] = [];
    const salmonGeos: THREE.BufferGeometry[] = [];
    const trimGeos: THREE.BufferGeometry[] = [];
    const wGlassGeos: THREE.BufferGeometry[] = [];
    const jjWallGeos: THREE.BufferGeometry[] = [];
    const jjAccGeos: THREE.BufferGeometry[] = [];
    const wRoofGeos: THREE.BufferGeometry[] = [];
    const skyGeos: THREE.BufferGeometry[] = [];
    const earthGeos: THREE.BufferGeometry[] = [];
    const pathGeos: THREE.BufferGeometry[] = [];
    const cabWallGeos: THREE.BufferGeometry[] = [];
    const cabRoofGGeos: THREE.BufferGeometry[] = [];
    const cabRoofWGeos: THREE.BufferGeometry[] = [];
    const blueShedGeos: THREE.BufferGeometry[] = [];
    const hoardPGeos: THREE.BufferGeometry[] = [];
    const hoardAGeos: THREE.BufferGeometry[] = [];
    const redFGeos: THREE.BufferGeometry[] = [];

    // 1) 场地基座（严守 X[-343..-151], Z[-408..-275]，完全避开 X=-358/-140 支路与 Z=-257 北主干道）
    plazaGeos.push(box(192, 0.08, 92, -247, 0.04, -362)); // 北商业体+南主楼硬化基地 Z[-408..-316]
    earthGeos.push(box(192, 0.06, 41, -247, 0.03, -295.5)); // 南侧施工收尾前场 Z[-316..-275]
    // 前场纵横硬化车行/人行便道
    pathGeos.push(
      box(182, 0.08, 4.6, -247, 0.05, -311.5),
      box(16, 0.08, 38, -242, 0.05, -294),
      box(178, 0.08, 3.2, -247, 0.05, -277.5)
    );

    // 辅助函数：生成带女儿墙、商业窗带与挑檐的封顶商业体块
    const pushCommercialBlock = (
      cx: number,
      cz: number,
      w: number,
      d: number,
      h: number,
      floors: number,
      wallBucket: THREE.BufferGeometry[],
      accentBucket: THREE.BufferGeometry[],
      addMep: boolean
    ) => {
      wallBucket.push(box(w, h, d, cx, h * 0.5, cz));
      // 首层商业基座石材/深框
      trimGeos.push(box(w + 0.24, 0.46, d + 0.24, cx, 0.23, cz));
      const fh = h / floors;
      for (let fl = 0; fl < floors; fl++) {
        const wy = fl * fh + fh * 0.52;
        const bandH = fl === 0 ? Math.min(3.2, fh * 0.68) : Math.min(1.9, fh * 0.48);
        wGlassGeos.push(
          box(w - 2.4, bandH, 0.22, cx, wy, cz + d * 0.5 + 0.06),
          box(w - 2.4, bandH, 0.22, cx, wy, cz - d * 0.5 - 0.06),
          box(0.22, bandH, d - 2.4, cx - w * 0.5 - 0.06, wy, cz),
          box(0.22, bandH, d - 2.4, cx + w * 0.5 + 0.06, wy, cz)
        );
        // 水平挑檐线脚
        accentBucket.push(
          box(w + 0.46, 0.28, d + 0.46, cx, (fl + 1) * fh - 0.14, cz)
        );
      }
      // 屋顶女儿墙与压顶
      const pH = 1.05;
      const pT = 0.52;
      wallBucket.push(
        box(w + 0.2, pH, pT, cx, h + pH * 0.5, cz - d * 0.5 + pT * 0.5),
        box(w + 0.2, pH, pT, cx, h + pH * 0.5, cz + d * 0.5 - pT * 0.5),
        box(pT, pH, d - pT * 2, cx - w * 0.5 + pT * 0.5, h + pH * 0.5, cz),
        box(pT, pH, d - pT * 2, cx + w * 0.5 - pT * 0.5, h + pH * 0.5, cz)
      );
      trimGeos.push(
        box(w + 0.34, 0.16, pT + 0.12, cx, h + pH + 0.08, cz - d * 0.5 + pT * 0.5),
        box(w + 0.34, 0.16, pT + 0.12, cx, h + pH + 0.08, cz + d * 0.5 - pT * 0.5),
        box(pT + 0.12, 0.16, d, cx - w * 0.5 + pT * 0.5, h + pH + 0.08, cz),
        box(pT + 0.12, 0.16, d, cx + w * 0.5 - pT * 0.5, h + pH + 0.08, cz)
      );
      wRoofGeos.push(box(w - pT * 2, 0.18, d - pT * 2, cx, h + 0.09, cz));
      if (addMep) addRoofMepPack(cx, cz, w - 4, d - 4, h + 0.18, { body: mepGeos, frame: trimGeos });
      ctx.collide.addAABB(cx - w * 0.5, cx + w * 0.5, cz - d * 0.5, cz + d * 0.5, h + pH, '昆田万达');
    };

    // 2) 南侧 156m 已封顶商业主楼 (实测 X[-306..-162], Z[-348..-316], H=24.2~24.6m)
    //    2a. 西翼完整段 X[-300..-270], Z[-344..-318] (30×26×24.2m)
    pushCommercialBlock(-285, -331, 30, 26, 24.2, 5, cladGeos, salmonGeos, true);
    //    2b. 中部主脊段 X[-270..-188], Z[-346..-326] (82×20×24.6m)
    pushCommercialBlock(-229, -336, 82, 20, 24.6, 5, cladGeos, salmonGeos, true);
    //    2c. 东翼完整段 X[-188..-162.5], Z[-344..-318] (25.5×26×24.4m)
    pushCommercialBlock(-175.25, -331, 25.5, 26, 24.4, 5, cladGeos, salmonGeos, true);
    //    2d. 南侧中央退台商业露台与主入口裙房 X[-270..-188], Z[-326..-317.5] (82×8.5×13.6m)
    pushCommercialBlock(-229, -321.75, 82, 8.5, 13.6, 3, salmonGeos, cladGeos, false);
    //    主入口玻璃幕墙中庭立面 & 弧形大挑檐雨篷 (面向南侧市政大道)
    wGlassGeos.push(box(34, 12.2, 0.36, -229, 6.4, -317.3));
    trimGeos.push(
      box(36, 0.65, 4.4, -229, 6.2, -315.4),
      box(0.55, 6.2, 0.55, -245, 3.1, -313.8),
      box(0.55, 6.2, 0.55, -213, 3.1, -313.8)
    );
    //    屋顶中央采光中庭天窗脊 (实测 Z[-335..-326], H≈27.6m)
    trimGeos.push(box(32, 2.3, 6.8, -229, 25.75, -333));
    skyGeos.push(box(30.4, 0.65, 5.6, -229, 27.25, -333));
    //    S1 西端圆角 2F 船头凸角 (X[-307..-299], Z[-340..-320], H=10.8m) & S5 东端圆角 2F 船头凸角 (X[-160..-151])
    pushCommercialBlock(-303.25, -330, 6.5, 20, 10.8, 2, salmonGeos, trimGeos, false);
    pushCommercialBlock(-156.25, -330, 12.5, 20, 10.8, 2, salmonGeos, trimGeos, false);
    const pushBullnose = (bx: number, bz: number, rad: number, h: number, wallBucket: THREE.BufferGeometry[]) => {
      wallBucket.push(new THREE.CylinderGeometry(rad, rad, h, 20).translate(bx, h * 0.5, bz));
      trimGeos.push(
        new THREE.CylinderGeometry(rad + 0.25, rad + 0.25, 0.42, 20).translate(bx, h * 0.5, bz),
        new THREE.CylinderGeometry(rad + 0.30, rad + 0.30, 0.85, 20).translate(bx, h + 0.42, bz)
      );
      wGlassGeos.push(new THREE.CylinderGeometry(rad + 0.12, rad + 0.12, Math.min(2.6, h * 0.26), 20).translate(bx, h * 0.72, bz));
      wRoofGeos.push(new THREE.CylinderGeometry(rad - 0.15, rad - 0.15, 0.2, 20).translate(bx, h + 0.1, bz));
    };
    pushBullnose(-304.8, -321.5, 4.4, 10.8, salmonGeos); // S1 西南圆弧凸角
    pushBullnose(-154.8, -321.5, 4.6, 10.8, salmonGeos); // S5 东南圆弧凸角
    //    东南立面醒目朱红招牌箱 (实测 X[-187..-172], Z=-317.8, #dc3c4c)
    redFGeos.push(box(15.6, 4.2, 0.9, -179.5, 17.6, -317.6));

    // 3) 北侧金街商业群 (对照 0_0 正射图移除西北多余北排块；N5~N8 北界闭合并齐 Z=-408)
    const jinJieBlocks: Array<[number, number, number, number, number, number]> = [
      // 北排沿北界 3 栋 (N6~N8，北缘统一闭合至 Z=-408)
      [-288, -395.0, 28, 26, 21.2, 5],
      [-256, -395.0, 28, 26, 20.6, 5],
      [-220, -396.0, 32, 24, 20.2, 5],
      // 中排步行街 4 栋 (N1~N4)
      [-313, -369, 22, 34, 19.6, 4], // N1 西侧纵锚楼
      [-286, -373, 20, 14, 15.0, 3], // N2 中西小亭楼
      [-258, -365, 28, 26, 19.6, 4], // N3
      [-226, -365, 28, 26, 19.4, 4], // N4
    ];
    for (const [cx, cz, w, d, h, floors] of jinJieBlocks) {
      pushCommercialBlock(cx, cz, w, d, h, floors, jjWallGeos, jjAccGeos, h >= 19);
    }
    // N1 U形南端圆弧凸角 (H=19.6m)
    pushBullnose(-313, -352.0, 7.6, 19.6, jjWallGeos);
    ctx.collide.addAABB(-321, -305, -360, -344, 20.2, '昆田万达');

    //    南北商业连廊 (2 座玻璃连廊连接南主楼与北金街，Z=-349)
    for (const bx of [-254, -224]) {
      trimGeos.push(box(6.4, 0.5, 6.8, bx, 12.2, -349), box(6.4, 0.5, 6.8, bx, 16.4, -349));
      wGlassGeos.push(box(6.2, 3.8, 6.4, bx, 14.3, -349));
    }

    // 4) 东北大弧翼裙楼 (实测 X[-210..-160], Z[-408..-354], H=10.8m 弧形商业体 + 15.2m 东北楼梯堡垒)
    {
      const arcShape = new THREE.Shape();
      // Shape 在 XY 平面绘制，rotateX(-PI/2) 后 (x, y) -> (x, 0, -y)
      // 对应世界坐标 X[-210..-160], Z[-408..-354]（即 shapeY = -worldZ ∈ [354..408]）
      arcShape.moveTo(-210, 408);
      arcShape.lineTo(-174, 408);
      arcShape.quadraticCurveTo(-160, 406, -160, 386);
      arcShape.lineTo(-160, 366);
      arcShape.quadraticCurveTo(-162, 354, -182, 354);
      arcShape.lineTo(-210, 354);
      arcShape.closePath();
      // 内庭镂空（对齐 3DGS 正射 L/弧形周边商业带，消除实心大饼观感）
      const arcHole = new THREE.Path();
      arcHole.moveTo(-205, 395);
      arcHole.lineTo(-175, 395);
      arcHole.lineTo(-175, 366);
      arcHole.lineTo(-205, 366);
      arcHole.closePath();
      arcShape.holes.push(arcHole);

      const arcBodyGeo = new THREE.ExtrudeGeometry(arcShape, { depth: 10.8, bevelEnabled: false, curveSegments: 24 });
      arcBodyGeo.rotateX(-Math.PI / 2);
      const arcBodyMesh = new THREE.Mesh(arcBodyGeo, jinJieWallMat);
      arcBodyMesh.castShadow = true;
      arcBodyMesh.receiveShadow = true;
      grp.add(arcBodyMesh);

      // 东北大弧翼屋面压顶与局部中心缩放挑檐带（修复原世界原点 scale 偏移 Bug）
      const arcRoofGeo = new THREE.ExtrudeGeometry(arcShape, { depth: 0.45, bevelEnabled: false, curveSegments: 24 });
      arcRoofGeo.rotateX(-Math.PI / 2);
      arcRoofGeo.translate(0, 10.8, 0);
      const arcRoofMesh = new THREE.Mesh(arcRoofGeo, wandaRoofMat);
      arcRoofMesh.receiveShadow = true;
      grp.add(arcRoofMesh);

      const arcBandCx = -185;
      const arcBandCz = -381;
      const arcBand1Geo = new THREE.ExtrudeGeometry(arcShape, { depth: 0.36, bevelEnabled: false, curveSegments: 24 });
      arcBand1Geo.rotateX(-Math.PI / 2);
      arcBand1Geo.translate(-arcBandCx, 0, -arcBandCz);
      arcBand1Geo.scale(1.014, 1, 1.012);
      arcBand1Geo.translate(arcBandCx, 5.2, arcBandCz);
      const arcBand1 = new THREE.Mesh(arcBand1Geo, mallDarkTrimMat);
      grp.add(arcBand1);

      // 沿整座 NE 大弧翼外立面（含圆弧鼻部）挤出 1F/2F 连续弧面玻璃窗带
      const pushArcGlassBand = (depth: number, yBase: number) => {
        const gGeo = new THREE.ExtrudeGeometry(arcShape, { depth, bevelEnabled: false, curveSegments: 24 });
        gGeo.rotateX(-Math.PI / 2);
        gGeo.translate(-arcBandCx, 0, -arcBandCz);
        gGeo.scale(1.005, 1, 1.005);
        gGeo.translate(arcBandCx, yBase, arcBandCz);
        grp.add(new THREE.Mesh(gGeo, mallGlassMat));
      };
      pushArcGlassBand(3.1, 0.9);
      pushArcGlassBand(2.5, 6.3);

      // 东北楼梯堡垒 (X[-170..-164], Z[-383..-376], H=15.2m)
      pushCommercialBlock(-167, -379.5, 6.2, 7.2, 15.2, 3, jjWallGeos, trimGeos, false);

      ctx.collide.addAABB(-210, -160, -408, -354, 11.4, '昆田万达');
    }

    // 5) 南侧前场 9 座实测活动板房 (H≈2.8~3.1m，E1~E6 东缘齐平至 X=-155，避开 X=-140 支路)
    const cabins: Array<[number, number, number, number, number, boolean]> = [
      // [x0, x1, z0, z1, h, whiteRoof]
      [-168.0, -155.0, -290.0, -282.0, 3.1, false], // #1 东一排北 (E1)
      [-209.0, -196.0, -290.0, -282.0, 3.1, false], // #2 中东一排北 (E2)
      [-276.0, -263.0, -283.0, -275.8, 3.1, false], // #3 西一排南 (W1)
      [-189.0, -176.0, -281.0, -275.8, 3.0, true],  // #4 东中南 (E3)
      [-205.0, -189.0, -281.0, -275.8, 3.0, true],  // #5 中南 (E4)
      [-174.0, -155.0, -281.0, -275.8, 2.9, true],  // #6 东南 (E6)
      [-218.0, -210.0, -290.0, -282.0, 3.1, false], // #7 中排西 (E5)
      [-284.0, -275.0, -291.0, -283.0, 3.1, false], // #8 西北 (W2)
      [-283.0, -277.0, -281.0, -276.0, 2.8, true],  // #9 西中 (W3)
    ];
    for (const [x0, x1, z0, z1, h, whiteRoof] of cabins) {
      const cx = (x0 + x1) * 0.5;
      const cz = (z0 + z1) * 0.5;
      const w = x1 - x0;
      const d = z1 - z0;
      cabWallGeos.push(box(w, h, d, cx, h * 0.5, cz));
      (whiteRoof ? cabRoofWGeos : cabRoofGGeos).push(box(w + 0.36, 0.28, d + 0.36, cx, h + 0.14, cz));
      trimGeos.push(box(w + 0.16, 0.22, d + 0.16, cx, 0.11, cz));
      // 活动板房南向窗户
      const winCount = Math.max(1, Math.floor(w / 4.5));
      for (let wi = 0; wi < winCount; wi++) {
        const wx = x0 + ((wi + 0.5) / winCount) * w;
        wGlassGeos.push(box(1.5, 1.05, 0.14, wx, h * 0.56, z1 + 0.05));
      }
      ctx.collide.addAABB(x0 - 0.15, x1 + 0.15, z0 - 0.15, z1 + 0.15, h + 0.3, '昆田万达');
    }

    // 6) 1 座实测斜置天蓝顶棚 W4 (X[-270..-259], Z[-296..-288], 绕中心顺时针旋转 -0.44 rad ≈ 25° CW)
    {
      const shedGrp = new THREE.Group();
      shedGrp.position.set(-264.5, 0, -292);
      shedGrp.rotation.y = -0.44;
      const sw = 12.4;
      const sd = 6.8;
      for (const px of [-5.6, 0, 5.6]) {
        const cBack = new THREE.Mesh(box(0.24, 3.25, 0.24, px, 1.625, -3.1), mallDarkTrimMat);
        const cFront = new THREE.Mesh(box(0.24, 2.65, 0.24, px, 1.325, 3.1), mallDarkTrimMat);
        cBack.castShadow = true;
        cFront.castShadow = true;
        shedGrp.add(cBack, cFront);
      }
      const slopedRoof = new THREE.BoxGeometry(sw, 0.2, sd + 0.6);
      slopedRoof.rotateX(0.08);
      const roofMesh = new THREE.Mesh(slopedRoof, blueShedRoofMat);
      roofMesh.position.set(0, 3.04, 0);
      roofMesh.castShadow = true;
      roofMesh.receiveShadow = true;
      shedGrp.add(roofMesh);
      grp.add(shedGrp);
      ctx.collide.addAABB(-270.2, -258.8, -297.2, -286.8, 3.5, '昆田万达');
    }

    // 7) 实测西南橙红围挡折线 + 西侧门卫房 + 东侧米色挡墙
    const hH = 2.45;
    const hY = hH * 0.5;
    const pushHoardSeg = (x0: number, z0: number, x1: number, z1: number, accentOrange = true) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const ang = -Math.atan2(z1 - z0, x1 - x0);
      const mx = (x0 + x1) * 0.5;
      const mz = (z0 + z1) * 0.5;
      const pGeo = box(len, hH, 0.28);
      pGeo.rotateY(ang);
      pGeo.translate(mx, hY, mz);
      hoardPGeos.push(pGeo);
      if (accentOrange) {
        const aGeo = box(len + 0.08, 0.58, 0.34);
        aGeo.rotateY(ang);
        aGeo.translate(mx, hH - 0.34, mz);
        hoardAGeos.push(aGeo);
      }
    };
    // SW terracotta-orange hoarding polyline (-342,-326)->(-343,-289)->(-336,-275)->(-308,-275)
    pushHoardSeg(-342, -326, -343, -289, true);
    pushHoardSeg(-343, -289, -336, -275, true);
    pushHoardSeg(-336, -275, -308, -275, true);
    // 南侧延续围挡（留车辆大门 X[-250..-234]）
    pushHoardSeg(-308, -275, -250, -275, true);
    pushHoardSeg(-234, -275, -154, -275, true);
    // 东侧米色挡墙 X=-154, Z[-306..-292] + 东端南段围挡
    pushHoardSeg(-154, -306, -154, -292, false);
    pushHoardSeg(-154, -292, -154, -275, false);
    // 西侧小型门卫室
    cabWallGeos.push(box(3.8, 3.0, 4.4, -340.6, 1.5, -306));
    cabRoofGGeos.push(box(4.2, 0.26, 4.8, -340.6, 3.13, -306));
    // 施工大门立柱与横梁
    trimGeos.push(
      box(0.65, 4.8, 0.65, -250, 2.4, -275),
      box(0.65, 4.8, 0.65, -234, 2.4, -275),
      box(17.2, 0.95, 0.72, -242, 4.75, -275)
    );

    // 8) 沿路 4 组广场照明灯杆 (Z=-274.3，紧贴围挡外缘绿化带，不侵占 Z[-274..-240] 主干道)
    for (const lx of [-305, -272, -235, -198]) {
      trimGeos.push(
        box(0.26, 7.2, 0.26, lx, 3.6, -274.3),
        box(1.6, 0.22, 0.36, lx, 7.25, -274.0)
      );
    }

    // 9) 主楼招牌与门头横幅：统一显示「昆田万达」
    const wandaMainSignTex = canvasTex(768, 192, (gb, bw, bh) => {
      gb.fillStyle = '#b91f26';
      gb.fillRect(0, 0, bw, bh);
      gb.fillStyle = '#f3d17c';
      gb.fillRect(0, bh - 12, bw, 12);
      gb.fillStyle = '#ffffff';
      gb.font = 'bold 76px "Microsoft YaHei", "PingFang SC", sans-serif';
      gb.textAlign = 'center';
      gb.textBaseline = 'middle';
      gb.fillText('昆田万达', bw / 2, 74);
      gb.fillStyle = '#fde6a6';
      gb.font = 'bold 28px Arial, sans-serif';
      gb.fillText('WANDA PLAZA', bw / 2, 144);
    });
    wandaMainSignTex.colorSpace = THREE.SRGBColorSpace;
    const wandaMainSignMat = new THREE.MeshStandardMaterial({
      map: wandaMainSignTex,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: wandaMainSignTex,
      emissiveIntensity: 0.28,
      roughness: 0.32,
    });
    ctx.nightMats.push({ mat: wandaMainSignMat, night: 1.25 });

    // 主楼中央入口门头大招牌 + 东南鲜红招牌箱正面标识
    const mallCenterSign = new THREE.Mesh(new THREE.PlaneGeometry(24, 5.2), wandaMainSignMat);
    mallCenterSign.position.set(-229, 17.8, -325.45);
    grp.add(mallCenterSign);

    const mallSeSign = new THREE.Mesh(new THREE.PlaneGeometry(14.8, 3.7), wandaMainSignMat);
    mallSeSign.position.set(-179.5, 17.6, -317.08);
    grp.add(mallSeSign);

    const gateBanner = new THREE.Mesh(new THREE.PlaneGeometry(16.0, 2.2), wandaMainSignMat);
    gateBanner.position.set(-242, 4.8, -274.55);
    grp.add(gateBanner);

    addMergedMesh(grp, cladGeos, mallCladMat, true, true);
    addMergedMesh(grp, salmonGeos, mallSalmonMat, true, true);
    addMergedMesh(grp, trimGeos, mallDarkTrimMat, true, true);
    addMergedMesh(grp, wGlassGeos, mallGlassMat, false, true);
    addMergedMesh(grp, jjWallGeos, jinJieWallMat, true, true);
    addMergedMesh(grp, jjAccGeos, jinJieAccentMat, true, true);
    addMergedMesh(grp, wRoofGeos, wandaRoofMat, false, true);
    addMergedMesh(grp, skyGeos, skylightMat, false, true);
    addMergedMesh(grp, earthGeos, forecourtEarthMat, false, true);
    addMergedMesh(grp, pathGeos, forecourtPathMat, false, true);
    addMergedMesh(grp, cabWallGeos, cabinWallMat, true, true);
    addMergedMesh(grp, cabRoofGGeos, cabinRoofGreyMat, true, true);
    addMergedMesh(grp, cabRoofWGeos, cabinRoofWhiteMat, true, true);
    addMergedMesh(grp, blueShedGeos, blueShedRoofMat, true, true);
    addMergedMesh(grp, hoardPGeos, hoardPanelMat, true, true);
    addMergedMesh(grp, hoardAGeos, hoardAccentMat, true, true);
    addMergedMesh(grp, redFGeos, redFasciaMat, true, true);

    ctx.labels.push({ name: '昆田万达', x: -244.5, y: 34, z: -342, kind: 'external' });
  }

  // =========================================================================
  // 4A. 万达广场西侧综合商业与展馆建筑群（严格按 3DGS DSM 正射投影重建: X[-595..-405], Z[-402..-274]）
  // 实测体块:
  //   - 北侧大跨度连续商业/展馆厅 X[-595..-452], Z[-400..-350], H=11.4m
  //   - 东侧南北向高层 L 形主脊 X[-436..-410], Z[-402..-322], H=22.0m
  //   - 东南沿街高层商业裙楼 X[-475..-410], Z[-336..-322], H=22.0m
  //   - 西南沿街商办楼 X[-576..-478], Z[-336..-322], H=19.5m
  //   - 西南角塔楼 X[-595..-576], Z[-346..-322], H=24.0m
  // =========================================================================
  {
    const wIndGeos: THREE.BufferGeometry[] = [];
    const wIndRoofGeos: THREE.BufferGeometry[] = [];
    const wIndTrimGeos: THREE.BufferGeometry[] = [];
    // 场地铺装（含南侧开阔停车前场 Z[-322..-274]）
    plazaGeos.push(box(204, 0.08, 128, -500, 0.04, -338));

    const westBlocks: Array<[number, number, number, number, number, number, boolean]> = [
      // [x0, x1, z0, z1, h, floors, blueMetalRoof]
      [-595, -452, -400, -350, 11.4, 2, true],  // 北侧大跨度连续展馆/商贸厅
      [-436, -410, -402, -322, 22.0, 5, false], // 东侧高层主脊（紧邻万达西街）
      [-475, -436, -336, -322, 22.0, 5, false], // 东南沿街商业主楼
      [-576, -478, -336, -322, 19.5, 4, false], // 西南沿街商办楼
      [-595, -576, -346, -322, 24.0, 6, false], // 西南角塔楼
    ];
    for (const [x0, x1, z0, z1, bh, fl, isHall] of westBlocks) {
      const bx = (x0 + x1) * 0.5;
      const bz = (z0 + z1) * 0.5;
      const bw = x1 - x0;
      const bd = z1 - z0;
      plinthGeos.push(box(bw + 0.4, 3.6, bd + 0.4, bx, 1.8, bz));
      wIndGeos.push(box(bw, bh, bd, bx, bh / 2, bz));
      addParapetRoof(
        bx,
        bz,
        bw,
        bd,
        bh,
        { parapet: parapetGeos, roof: isHall ? wIndRoofGeos : roofGeos, coping: copingGeos },
        { parapetH: 0.8 }
      );
      for (let i = 1; i < fl; i++) {
        const wy = (bh / fl) * i + 0.9;
        glassGeos.push(box(bw - 3.2, 2.0, 0.22, bx, wy, z1 + 0.08));
        glassGeos.push(box(bw - 3.2, 2.0, 0.22, bx, wy, z0 - 0.08));
        glassGeos.push(box(0.22, 2.0, bd - 3.2, x0 - 0.08, wy, bz));
        glassGeos.push(box(0.22, 2.0, bd - 3.2, x1 + 0.08, wy, bz));
        wIndTrimGeos.push(box(bw + 0.36, 0.34, bd + 0.36, bx, wy - 1.18, bz));
      }
      addRoofMepPack(bx, bz, Math.min(24, bw * 0.3), Math.min(10, bd * 0.36), bh + 0.14, { body: mepGeos, frame: frameGeos });
      ctx.collide.addAABB(x0, x1, z0, z1, bh, '万达西侧商业综合体');
    }
    // 内院绿化（X[-576..-436], Z[-350..-336]）
    extGreenGeos.push(box(64, 0.14, 9, -508, 0.07, -343));
    addMergedMesh(grp, wIndGeos, new THREE.MeshStandardMaterial({ color: 0xd9dde2, roughness: 0.68 }), true, true);
    addMergedMesh(grp, wIndRoofGeos, new THREE.MeshStandardMaterial({ color: 0x3b5873, roughness: 0.6, metalness: 0.24 }), true, true);
    addMergedMesh(grp, wIndTrimGeos, new THREE.MeshStandardMaterial({ color: 0x526173, roughness: 0.46, metalness: 0.32 }), true, true);
  }

  // =========================================================================
  // 4B. 北大门正对面万达广场与北街建筑群 (1_0 3DGS exact: X[-120..+190], Z[-402..-274])
  // =========================================================================
  {
    const whiteWallGeos: THREE.BufferGeometry[] = [];
    const darkRoofGeos: THREE.BufferGeometry[] = [];
    const carBodyWandaGeos: THREE.BufferGeometry[] = [];
    const carCabWandaGeos: THREE.BufferGeometry[] = [];
    const stallLineGeos: THREE.BufferGeometry[] = [];
    const addBlock = (cx: number, cz: number, w: number, d: number, h: number, floors: number, targetWall: THREE.BufferGeometry[], darkRoof = true, tag = '北街建筑') => {
      plinthGeos.push(box(w + 0.3, Math.min(3.4, h * 0.25), d + 0.3, cx, Math.min(3.4, h * 0.25) / 2, cz));
      targetWall.push(box(w, h, d, cx, h / 2, cz));
      addParapetRoof(cx, cz, w, d, h, { parapet: parapetGeos, roof: darkRoof ? darkRoofGeos : roofGeos, coping: copingGeos }, { parapetH: 0.72, parapetT: 0.42, copingH: 0.14 });
      if (floors >= 2) {
        const fh = h / floors;
        for (let fl = 0; fl < floors; fl++) {
          const wy = fl * fh + fh * 0.54;
          const bh = Math.min(2.1, fh * 0.52);
          glassGeos.push(
            box(w - 2.4, bh, 0.2, cx, wy, cz + d / 2 + 0.08),
            box(w - 2.4, bh, 0.2, cx, wy, cz - d / 2 - 0.08),
            box(0.2, bh, d - 2.4, cx - w / 2 - 0.08, wy, cz),
            box(0.2, bh, d - 2.4, cx + w / 2 + 0.08, wy, cz)
          );
        }
      }
      ctx.collide.addAABB(cx - w / 2, cx + w / 2, cz - d / 2, cz + d / 2, h, tag);
    };

    // Sub-area A: Front U-shaped courtyard building + rear north bar + walled forecourt (X[-115..-26], Z[-402..-294])
    addBlock(-71, -351, 74, 14, 11.0, 3, wallLightGeos, true, '北街西院主楼');
    addBlock(-97, -338, 22, 12, 11.0, 3, wallLightGeos, true, '北街西院西翼');
    addBlock(-44, -338, 20, 12, 11.0, 3, wallLightGeos, true, '北街西院东翼');
    addBlock(-71, -393, 74, 18, 11.0, 3, wallLightGeos, true, '北街西院北楼');
    plazaGeos.push(box(90, 0.08, 38, -71, 0.04, -313));
    // White perimeter courtyard walls (gap at south gate X[-78..-64]) + low gatehouse strips
    whiteWallGeos.push(box(0.45, 2.4, 38, -115.5, 1.2, -313));
    whiteWallGeos.push(box(0.45, 2.4, 38, -26.5, 1.2, -313));
    whiteWallGeos.push(box(37.5, 2.4, 0.45, -96.75, 1.2, -294.2));
    whiteWallGeos.push(box(37.5, 2.4, 0.45, -45.25, 1.2, -294.2));
    addBlock(-95, -299, 28, 8, 4.2, 1, wallLightGeos, false, '北街西院门房');
    addBlock(-47, -299, 28, 8, 4.2, 1, wallLightGeos, false, '北街西院门房');

    // Sub-area B: Directly opposite North Gate center — paved apron + twin graded square plots + North commercial pavilion (X[-15..+108])
    plazaGeos.push(box(123, 0.08, 26, 46.5, 0.04, -287));
    plazaGeos.push(box(60, 0.06, 56, 16, 0.03, -328));
    plazaGeos.push(box(56, 0.06, 56, 78, 0.03, -328));
    whiteWallGeos.push(box(18, 0.16, 14, 17, 0.08, -334));
    whiteWallGeos.push(box(18, 0.16, 14, 78, 0.08, -334));
    addBlock(41, -381, 46, 18, 10.2, 3, wallWarmGeos, true, '北街中央商业楼');
    plazaGeos.push(box(16, 0.36, 3.6, 41, 3.5, -370.2));

    // Sub-area C: Tall Dingsheng Commercial Plaza (鼎盛商业城) opposite North Gate East Wing (X[+112..+190], Z[-402..-274])
    // Central 10F high-rise core (48×21m, h=38m) + flanking 8F shoulders (8×21m, h=29m)
    addBlock(146, -333.5, 48, 21, 38.0, 10, wallLightGeos, true, '鼎盛商业城主楼');
    addBlock(118, -333.5, 8, 21, 29.0, 8, wallLightGeos, true, '鼎盛商业城西翼');
    addBlock(174, -333.5, 8, 21, 29.0, 8, wallLightGeos, true, '鼎盛商业城东翼');
    addRoofMepPack(146, -333.5, 36, 14, 38.14, { body: mepGeos, frame: frameGeos });
    // Architectural horizontal spandrel accents across south high-rise facade (match upper tower width above 29m wings!)
    for (let fy = 4.2; fy < 36; fy += 3.8) {
      const spW = fy <= 28.5 ? 64.4 : 48.4;
      whiteWallGeos.push(box(spW, 0.38, 0.42, 146, fy, -322.85));
    }
    // Projecting South grand entrance podium canopy (X[130..156], Z[-323..-318], h=8m)
    plinthGeos.push(box(26, 8.0, 5.0, 143, 4.0, -320.5));
    glassGeos.push(box(22, 5.8, 0.25, 143, 3.2, -317.95));
    copingGeos.push(box(26.6, 0.35, 5.6, 143, 8.15, -320.5));
    // Illuminated 鼎盛商业城 · DINGSHENG PLAZA signage facing South (+Z) directly toward North Gate
    const dingshengTex = canvasTex(768, 160, (g2, w0, h0) => {
      g2.fillStyle = '#102e5c';
      g2.fillRect(0, 0, w0, h0);
      g2.fillStyle = '#c92a2a';
      g2.fillRect(0, h0 - 12, w0, 12);
      g2.strokeStyle = 'rgba(243,210,122,0.72)';
      g2.lineWidth = 4;
      g2.strokeRect(8, 8, w0 - 16, h0 - 28);
      g2.fillStyle = '#f3d27a';
      g2.font = 'bold 72px "Microsoft YaHei", "PingFang SC", sans-serif';
      g2.textAlign = 'center';
      g2.textBaseline = 'middle';
      g2.fillText('鼎盛商业城', w0 / 2, 62);
      g2.fillStyle = '#eef2f7';
      g2.font = 'bold 26px Arial, sans-serif';
      g2.fillText('DINGSHENG PLAZA', w0 / 2, 122);
    });
    dingshengTex.colorSpace = THREE.SRGBColorSpace;
    const dingshengSignMat = new THREE.MeshStandardMaterial({
      map: dingshengTex,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: dingshengTex,
      emissiveIntensity: 0.24,
      roughness: 0.38,
    });
    ctx.nightMats.push({ mat: dingshengSignMat, night: 1.15 });
    const dsCrownSign = new THREE.Mesh(new THREE.PlaneGeometry(24, 5.0), dingshengSignMat);
    dsCrownSign.position.set(146, 34.5, -322.65);
    grp.add(dsCrownSign);
    const dsCanopySign = new THREE.Mesh(new THREE.PlaneGeometry(14, 2.4), dingshengSignMat);
    dsCanopySign.position.set(143, 7.2, -317.78);
    grp.add(dsCanopySign);

    // Rear West 4F wing (12×58m, h=15m) & East 5F wing (12×58m, h=19m)
    addBlock(120, -373, 12, 58, 15.0, 4, wallLightGeos, true, '鼎盛商业城北西翼');
    addBlock(172, -373, 12, 58, 19.0, 5, wallLightGeos, true, '鼎盛商业城北东翼');

    // Front paved surface parking lot (X[112..186], Z[-318..-275]) with stall lines & 2 rows of parked cars
    plazaGeos.push(box(74, 0.09, 43, 149, 0.045, -296.5));
    for (let sx = 117; sx <= 181; sx += 5.3) {
      stallLineGeos.push(box(0.14, 0.03, 5.2, sx, 0.11, -308.0));
      stallLineGeos.push(box(0.14, 0.03, 5.2, sx, 0.11, -284.0));
    }
    for (const [rz, skipIdx] of [[-308.0, 4], [-284.0, 2]] as const) {
      for (let i = 0; i < 10; i++) {
        if (i === skipIdx || i === skipIdx + 5) continue;
        const cx = 120.0 + i * 5.6;
        carBodyWandaGeos.push(box(2.0, 0.85, 4.4, cx, 0.65, rz));
        carCabWandaGeos.push(box(1.76, 0.62, 2.2, cx, 1.32, rz));
        glassGeos.push(box(1.80, 0.44, 1.95, cx, 1.32, rz));
      }
    }

    addMergedMesh(grp, whiteWallGeos, new THREE.MeshStandardMaterial({ color: 0xebedf0, roughness: 0.72 }), true, true);
    addMergedMesh(grp, darkRoofGeos, new THREE.MeshStandardMaterial({ color: 0x454b52, roughness: 0.86 }), false, true);
    addMergedMesh(grp, stallLineGeos, new THREE.MeshStandardMaterial({ color: 0xf4f5f7, roughness: 0.8 }), false, false);
    addMergedMesh(grp, carBodyWandaGeos, new THREE.MeshStandardMaterial({ color: 0xcbd2da, roughness: 0.36, metalness: 0.25 }), true, true);
    addMergedMesh(grp, carCabWandaGeos, new THREE.MeshStandardMaterial({ color: 0xd9dee5, roughness: 0.34, metalness: 0.2 }), true, true);
    ctx.labels.push({ name: '鼎盛商业城', x: 146, y: 44, z: -333, kind: 'external' });
  }

  // =========================================================================
  // 5. Dry North Concrete Drainage Ditch (ZERO blue water!) & Dry East Scrub Strip (ZERO EAST_CANAL water!)
  // =========================================================================
  const dryDitchGeos: THREE.BufferGeometry[] = [
    buildRibbonStripGeo(NORTH_CANAL_WEST_PTS, NORTH_CANAL_W, -0.06, 0.22, 12),
    buildRibbonStripGeo(NORTH_CANAL_EAST_PTS, NORTH_CANAL_W, -0.06, 0.22, 12),
  ];
  const dryBermGeos: THREE.BufferGeometry[] = [
    buildRibbonStripGeo(NORTH_CANAL_WEST_PTS, NORTH_CANAL_W + 3.2, 0.08, 0.14, 12),
    buildRibbonStripGeo(NORTH_CANAL_EAST_PTS, NORTH_CANAL_W + 3.2, 0.08, 0.14, 12),
  ];
  // Sparse dry scrub soil strip west of EAST_OUTER_ROAD (matches 0_0 roi12 bare land RGB 95..106, 88..100, 82..97)
  const eastSoilMat = new THREE.MeshStandardMaterial({ color: 0x9b8c78, roughness: 0.96 });
  const eastSoilPts: Array<[number, number]> = [
    [1078, -220], [1062, -140], [1048, -60], [1032, 20], [1014, 100], [994, 180], [972, 260], [956, 310],
  ];
  const eastSoilMesh = new THREE.Mesh(buildRibbonStripGeo(eastSoilPts, 32, 0.03, 0.06, 28), eastSoilMat);
  eastSoilMesh.receiveShadow = true;
  grp.add(eastSoilMesh);

  const seMk = buildRibbonMarkingsGeos(SE_CURVE_PTS, SE_CURVE_W, 0.228, 48);
  const eoMk = buildRibbonMarkingsGeos(EAST_OUTER_ROAD_PTS, EAST_OUTER_ROAD_W, 0.228, 48);
  const westSepDashes: THREE.BufferGeometry[] = [];
  for (let wx = -610; wx <= -400; wx += 10) {
    westSepDashes.push(box(4.4, 0.025, 0.24, wx, 0.225, 278));
  }
  const extLineGeos: THREE.BufferGeometry[] = [...seMk.edges, ...seMk.dashes, ...eoMk.edges, ...eoMk.dashes, ...westSepDashes];

  const lightAsh = createAshlarPbrSet('#cfd5db', '#9ea6b0', 6, 4, 4, 3);
  const warmAsh = createAshlarPbrSet('#dcd5cb', '#b0a79c', 6, 4, 4, 3);
  const lightWallMat = new THREE.MeshStandardMaterial({ map: lightAsh.map, normalMap: lightAsh.normalMap, roughnessMap: lightAsh.roughnessMap, roughness: 0.78 });
  const warmWallMat = new THREE.MeshStandardMaterial({ map: warmAsh.map, normalMap: warmAsh.normalMap, roughnessMap: warmAsh.roughnessMap, roughness: 0.8 });
  const winMat = attachNightWindowRhythm(
    new THREE.MeshStandardMaterial({
      color: 0x3b5873,
      roughness: 0.14,
      metalness: 0.42,
      emissive: new THREE.Color(0xffdfa6),
      emissiveIntensity: 0,
      envMapIntensity: 0.58,
    }),
    { cellW: 4.5, cellH: 3.4, warmMix: true }
  );
  ctx.nightMats.push({ mat: winMat, night: 0.92 });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x4b5158, roughness: 0.48, metalness: 0.35 });
  const mepMat = new THREE.MeshStandardMaterial({ color: 0xaab1b9, roughness: 0.55, metalness: 0.35 });
  const blueRoofMat = new THREE.MeshStandardMaterial({ color: 0x2d4f6e, roughness: 0.62, metalness: 0.25 });
  const dryDitchMat = new THREE.MeshStandardMaterial({ color: 0x6f6b64, roughness: 0.95 });
  const dryBermMat = new THREE.MeshStandardMaterial({ color: 0x9b8f7a, roughness: 0.96 });
  const extWalkMat = M.stone.clone();
  extWalkMat.polygonOffset = true;
  extWalkMat.polygonOffsetFactor = 2;
  extWalkMat.polygonOffsetUnits = 2;

  addMergedMesh(grp, wallLightGeos, lightWallMat, true, true);
  addMergedMesh(grp, wallWarmGeos, warmWallMat, true, true);
  addMergedMesh(grp, plinthGeos, M.plinth, true, true);
  addMergedMesh(grp, glassGeos, winMat, false, true);
  addMergedMesh(grp, frameGeos, frameMat, true, true);
  addMergedMesh(grp, parapetGeos, M.trim, true, true);
  addMergedMesh(grp, roofGeos, M.roof, false, true);
  addMergedMesh(grp, blueRoofGeos, blueRoofMat, false, true);
  addMergedMesh(grp, copingGeos, M.dark, false, true);
  addMergedMesh(grp, mepGeos, mepMat, true, true);
  addMergedMesh(grp, plazaGeos, M.stone, false, true);
  addMergedMesh(grp, extGreenGeos, M.green, false, true);
  addMergedMesh(grp, extWalkGeos, extWalkMat, false, true);
  addMergedMesh(grp, extRoadGeos, ctx.roadMat ?? M.dark, false, true);
  addMergedMesh(grp, extLineGeos, new THREE.MeshStandardMaterial({ color: 0xf4f7fa, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), false, false);
  addMergedMesh(grp, dryBermGeos, dryBermMat, false, true);
  addMergedMesh(grp, dryDitchGeos, dryDitchMat, false, true);
  buildSatelliteSurroundings(ctx, grp, M);
}
