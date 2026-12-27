import * as THREE from 'three';
import { canvasTex } from '../../engine/stylizedTextures';
import type { TeachingBuildingDef } from '../layout';
import type { CampusContext } from '../types';
import {
  addMergedMesh,
  addParapetRoof,
  box,
  buildContactAOApron,
  buildRecessedWindowWall,
  instG,
  type InstTransform,
  registerBuilding,
  type StylePalette,
} from './architecturalKit';
import type { SharedMaterials } from '../buildings';

const COLLEGE_EN_MAP: Record<string, string> = {
  '新能源与矿业学院': 'SCHOOL OF NEW ENERGY AND MINING',
  '自然资源科技学院': 'SCHOOL OF NATURAL RESOURCES TECHNOLOGY',
  '机电与自动化工程学院': 'SCHOOL OF MECHATRONICS AND AUTOMATION',
  '大数据与信息化工程学院': 'SCHOOL OF BIG DATA AND INFORMATICS',
  '建筑与土木工程学院': 'SCHOOL OF ARCHITECTURE AND CIVIL ENG.',
  '水利水电学院': 'SCHOOL OF WATER RESOURCES & HYDROPOWER',
  '材料与化学工程学院': 'SCHOOL OF MATERIALS AND CHEMICAL ENG.',
  '经济与管理学院': 'SCHOOL OF ECONOMICS AND MANAGEMENT',
};

function createCollegeWallSignTex(cnName: string, enName?: string, glowPass = false): THREE.CanvasTexture {
  const en = enName ?? COLLEGE_EN_MAP[cnName] ?? 'XINJIANG INSTITUTE OF TECHNOLOGY';
  return canvasTex(320, 1024, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    if (glowPass) {
      // Soft blue-violet backlit halo pass for nighttime legibility (matching 05-NT-自然资源学院夜)
      g.shadowColor = '#3f6fff';
      g.shadowBlur = 24;
      g.fillStyle = '#e8f4ff';
      g.strokeStyle = '#c8dcff';
    } else {
      // High-contrast deep navy daytime typography (matching 05-F-新能源学院白天)
      g.fillStyle = '#092666';
      g.strokeStyle = '#092666';
    }
    // Circular XJUT emblem badge at top
    g.lineWidth = glowPass ? 10 : 11;
    g.beginPath();
    g.arc(w / 2, 104, 64, 0, Math.PI * 2);
    g.stroke();
    g.lineWidth = 6;
    g.beginPath();
    g.arc(w / 2, 104, 42, 0, Math.PI * 2);
    g.stroke();
    g.font = 'bold 30px serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('XJUT', w / 2, 106);

    // Subtle vertical divider between English (left) and bold Chinese (right)
    g.fillRect(w * 0.34, 206, 3, h - 256);

    // Vertical rotated English column on left
    g.save();
    g.translate(w * 0.21, 214);
    g.rotate(Math.PI / 2);
    g.font = 'bold 28px "Arial", sans-serif';
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillText(en, 0, 0);
    g.restore();

    // Bold vertical Chinese characters on right
    const count = Math.max(1, cnName.length);
    const topY = 236;
    const spanY = h - 294;
    const fontSize = Math.min(82, Math.floor((spanY / Math.max(count - 0.12, 1)) * 0.94));
    g.font = `bold ${fontSize}px "Microsoft YaHei", "KaiTi", "STKaiti", sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const step = count > 1 ? spanY / (count - 1) : 0;
    for (let i = 0; i < count; i++) {
      const cy = topY + i * step;
      if (glowPass) {
        g.fillText(cnName[i], w * 0.66, cy);
        g.fillText(cnName[i], w * 0.66, cy);
      } else {
        g.fillText(cnName[i], w * 0.66, cy);
      }
    }
  });
}

function addLedPerimeter(
  arr: THREE.BufferGeometry[],
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  y: number,
  off = 0.24,
  secW = 0.24,
  secH = 0.20
) {
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  const w = Math.abs(x1 - x0) + off * 2 + secW;
  const d = Math.abs(z1 - z0) + off * 2 + secW;
  arr.push(box(w, secH, secW, cx, y, Math.min(z0, z1) - off));
  arr.push(box(w, secH, secW, cx, y, Math.max(z0, z1) + off));
  arr.push(box(secW, secH, Math.max(0.2, d - secW), Math.min(x0, x1) - off, y, cz));
  arr.push(box(secW, secH, Math.max(0.2, d - secW), Math.max(x0, x1) + off, y, cz));
}

function addWingVolume(
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  h: number,
  fh: number,
  batches: {
    white: THREE.BufferGeometry[];
    slate: THREE.BufferGeometry[];
    roof: THREE.BufferGeometry[];
    coping: THREE.BufferGeometry[];
    mullion: THREE.BufferGeometry[];
  },
  opts: { parapetH?: number; inset?: number; baseTopGap?: number; skip1FNorthEast?: boolean } = {}
) {
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const minZ = Math.min(z0, z1);
  const maxZ = Math.max(z0, z1);
  const w = maxX - minX;
  const d = maxZ - minZ;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const inset = opts.inset ?? 1.4;
  const gap = opts.baseTopGap ?? 0.06;
  const coreH = Math.max(0.4, h - fh - gap - 0.2);

  // 1F dark slate core + subtle plinth & shadow reveal band below 2F white spandrel
  if (opts.skip1FNorthEast && d > 14 && w > 8) {
    // True L-shaped 1F recessed overhang under NE corner (matching B2 05-NT-自然资源学院夜)
    const cutZ = minZ + 9.5;
    const remD = maxZ - cutZ;
    const remCz = (cutZ + maxZ) / 2;
    batches.slate.push(box(Math.max(0.4, w - inset + 0.05), fh - gap, remD, cx, (fh - gap) / 2, remCz));
    batches.slate.push(box(Math.max(0.4, w - 3.6), fh - gap, 9.5, cx - 1.8, (fh - gap) / 2, minZ + 4.75));
    batches.slate.push(box(w + 0.08, 0.32, remD + 0.08, cx, 0.16, remCz));
    batches.slate.push(box(w - 0.16, 0.22, remD - 0.16, cx, fh - 0.17, remCz));
    // Slender corner support column carrying cantilevered 2F corner
    batches.slate.push(box(0.68, fh - gap, 0.68, maxX - 0.52, (fh - gap) / 2, minZ + 0.52));
  } else {
    batches.slate.push(box(Math.max(0.4, w - inset + 0.05), fh - gap, Math.max(0.4, d - inset + 0.05), cx, (fh - gap) / 2, cz));
    batches.slate.push(box(w + 0.08, 0.32, d + 0.08, cx, 0.16, cz));
    batches.slate.push(box(w - 0.16, 0.22, d - 0.16, cx, fh - 0.17, cz));
  }
  batches.mullion.push(box(w - 0.52, 0.1, d - 0.52, cx, fh, cz));

  // Upper off-white recessed core + 2F bottom spandrel + roof slab & parapet
  batches.white.push(box(Math.max(0.4, w - inset), coreH, Math.max(0.4, d - inset), cx, fh + gap + coreH / 2, cz));
  batches.white.push(box(w - 0.14, 0.72, d - 0.14, cx, fh + gap + 0.36, cz));
  batches.white.push(box(w, 0.85, d, cx, h - 0.425, cz));
  addParapetRoof(
    cx,
    cz,
    w,
    d,
    h,
    { parapet: batches.white, roof: batches.roof, coping: batches.coping },
    { parapetH: opts.parapetH ?? 0.78 }
  );

  // Crisp 2.0m corner piers preventing thin gaps at recessed bay ends
  const pw = Math.min(2.0, w * 0.22);
  const pd = Math.min(2.0, d * 0.22);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const px = cx + sx * (w / 2 - pw / 2);
      const pz = cz + sz * (d / 2 - pd / 2);
      if (!(opts.skip1FNorthEast && sx === 1 && sz === -1)) {
        batches.slate.push(box(pw, fh - gap, pd, px, (fh - gap) / 2, pz));
      }
      batches.white.push(box(pw, h - fh - gap, pd, px, fh + gap + (h - fh - gap) / 2, pz));
    }
  }
}

export function buildTeachingBlock(
  ctx: CampusContext,
  group: THREE.Object3D,
  b: TeachingBuildingDef,
  P: StylePalette,
  _M: SharedMaterials
) {
  const whiteGeos: THREE.BufferGeometry[] = [];
  const slateGeos: THREE.BufferGeometry[] = [];
  const glowGlassGeos: THREE.BufferGeometry[] = [];
  const stairGlassGeos: THREE.BufferGeometry[] = [];
  const mullionGeos: THREE.BufferGeometry[] = [];
  const copingGeos: THREE.BufferGeometry[] = [];
  const roofGeos: THREE.BufferGeometry[] = [];
  const canopyGeos: THREE.BufferGeometry[] = [];
  const ledGeos: THREE.BufferGeometry[] = [];
  const plazaGeos: THREE.BufferGeometry[] = [];
  const grassGeos: THREE.BufferGeometry[] = [];
  const shrubGeos: THREE.BufferGeometry[] = [];

  const batches = { white: whiteGeos, slate: slateGeos, roof: roofGeos, coping: copingGeos, mullion: mullionGeos };

  const isWest = b.high.x < 0;
  const isNorth = b.z < 0;
  const isB1 = b.id === 'B1';
  const sx = isWest ? -1 : 1; // Outward X sign from X=0
  const axisSign = isWest ? 1 : -1; // Toward X=0
  const sz = isNorth ? -1 : 1; // Outward Z sign from Z=0 (North=-1, South=+1)
  const innerZSign = isNorth ? 1 : -1; // Toward Z=0

  // Helper mapping unsigned quadrant |X|,|Z| offsets into world space
  const wx = (absX: number) => sx * absX;
  const wz = (absZ: number) => sz * absZ;
  const span = (a: number, c: number): [number, number] => [Math.min(a, c), Math.max(a, c)];

  // =========================================================================
  // 1. 5F Main Teaching High Bar: |X| ∈ [29, 119] (90m), Z exact per 0_0 DSM
  //    A1/A2: Z ∈ [-112, -92] (20m) | B1/B2: Z ∈ [92, 113] (21m)
  // =========================================================================
  const pH = b.high;
  const hX0 = Math.min(wx(29), wx(119));
  const hX1 = Math.max(wx(29), wx(119));
  const hZInner = wz(92);
  const hZOuter = isNorth ? -112 : 113;
  const hZMin = Math.min(hZInner, hZOuter);
  const hZMax = Math.max(hZInner, hZOuter);
  const hCx = (hX0 + hX1) / 2;
  const hCz = (hZMin + hZMax) / 2;
  const hW = hX1 - hX0; // 90m
  const hD = hZMax - hZMin; // 20m (N) / 21m (S)
  const hF = pH.floors; // 5
  const fh = pH.floorH; // 4.1
  const hY = pH.h; // 20.5

  // Main upper picking core (recessed 0.7m per side, starts cleanly above 1F slate reveal)
  const mainCore = new THREE.Mesh(
    box(hW - 1.4, hY - fh - 0.26, hD - 1.4, hCx, fh + 0.06 + (hY - fh - 0.26) / 2, hCz),
    P.whitePanel
  );
  mainCore.castShadow = true;
  mainCore.receiveShadow = true;
  group.add(mainCore);

  // 1F dark slate plinth & shadow reveal
  slateGeos.push(box(hW - 1.35, fh - 0.06, hD - 1.35, hCx, (fh - 0.06) / 2, hCz));
  slateGeos.push(box(hW + 0.1, 0.34, hD + 0.1, hCx, 0.17, hCz));
  slateGeos.push(box(hW - 0.16, 0.24, hD - 0.16, hCx, fh - 0.18, hCz));
  mullionGeos.push(box(hW - 0.55, 0.1, hD - 0.55, hCx, fh, hCz));

  // Roof deck + parapet + coping + continuous warm-white LED roofline strip
  whiteGeos.push(box(hW, 0.95, hD, hCx, hY - 0.475, hCz));
  addParapetRoof(hCx, hCz, hW, hD, hY, { parapet: whiteGeos, roof: roofGeos, coping: copingGeos }, { parapetH: 0.92 });
  addLedPerimeter(ledGeos, hX0, hX1, hZMin, hZMax, hY + 0.94, 0.24, 0.24, 0.20);

  // Central axis-facing 1.5m step-out block (|X| ∈ [27.5, 29], |Z| ∈ [97, 106])
  const [soX0, soX1] = span(wx(27.5), wx(29.2));
  const [soZ0, soZ1] = span(wz(97), wz(106));
  const soCx = (soX0 + soX1) / 2;
  const soCz = (soZ0 + soZ1) / 2;
  slateGeos.push(box(soX1 - soX0, fh - 0.06, soZ1 - soZ0, soCx, (fh - 0.06) / 2, soCz));
  whiteGeos.push(box(soX1 - soX0, hY - fh - 0.06, soZ1 - soZ0, soCx, fh + 0.06 + (hY - fh - 0.06) / 2, soCz));
  copingGeos.push(box(soX1 - soX0 + 0.2, 0.16, soZ1 - soZ0 + 0.2, soCx, hY + 0.96, soCz));

  // Rooftop MEP & stair penthouses matching 0_0 orthophoto
  const [farBoxX0, farBoxX1] = span(wx(110), wx(118));
  const [farBoxZ0, farBoxZ1] = span(wz(104), wz(111));
  whiteGeos.push(box(farBoxX1 - farBoxX0, 2.3, farBoxZ1 - farBoxZ0, (farBoxX0 + farBoxX1) / 2, hY + 1.15, (farBoxZ0 + farBoxZ1) / 2));
  roofGeos.push(box(farBoxX1 - farBoxX0 - 0.4, 0.12, farBoxZ1 - farBoxZ0 - 0.4, (farBoxX0 + farBoxX1) / 2, hY + 2.34, (farBoxZ0 + farBoxZ1) / 2));

  const [cenBoxX0, cenBoxX1] = span(wx(69), wx(77));
  const [cenBoxZ0, cenBoxZ1] = span(wz(94), wz(103));
  whiteGeos.push(box(cenBoxX1 - cenBoxX0, 2.7, cenBoxZ1 - cenBoxZ0, (cenBoxX0 + cenBoxX1) / 2, hY + 1.35, (cenBoxZ0 + cenBoxZ1) / 2));
  roofGeos.push(box(cenBoxX1 - cenBoxX0 - 0.4, 0.12, cenBoxZ1 - cenBoxZ0 - 0.4, (cenBoxX0 + cenBoxX1) / 2, hY + 2.74, (cenBoxZ0 + cenBoxZ1) / 2));

  // Two E-W rooftop louver/MEP strips (|X| 81..112 and 41..65, |Z| 97..102) with crisp vent hoods & AC louver slats
  for (const [a, c] of [
    [81, 112],
    [41, 65],
  ] as const) {
    const [lx0, lx1] = span(wx(a), wx(c));
    const [lz0, lz1] = span(wz(97), wz(102));
    const lCx = (lx0 + lx1) / 2;
    const lCz = (lz0 + lz1) / 2;
    const lLen = lx1 - lx0;
    const lDep = lz1 - lz0;
    slateGeos.push(box(lLen, 1.35, lDep, lCx, hY + 0.68, lCz));
    copingGeos.push(box(lLen + 0.16, 0.14, lDep + 0.16, lCx, hY + 1.42, lCz));
    mullionGeos.push(box(lLen - 1.2, 0.12, 0.14, lCx, hY + 0.92, lCz + sz * (lDep / 2 + 0.05)));
    mullionGeos.push(box(lLen - 1.2, 0.12, 0.14, lCx, hY + 0.50, lCz + sz * (lDep / 2 + 0.05)));
    for (const offFrac of [-0.3, 0.3]) {
      slateGeos.push(box(1.15, 0.58, 1.15, lCx + offFrac * lLen, hY + 1.78, lCz));
      copingGeos.push(box(1.45, 0.12, 1.45, lCx + offFrac * lLen, hY + 2.12, lCz));
    }
  }

  // Solid architectural end shear walls (wide 11.5m blind wall toward axis X=0, 3.8m outer end)
  const axisEndW = 11.5; // |X| 29..40.5
  const outerEndW = 3.8; // |X| 115.2..119
  const axisEndCx = wx(29 + axisEndW / 2);
  const outerEndCx = wx(119 - outerEndW / 2);
  for (const [ex, ew] of [
    [axisEndCx, axisEndW],
    [outerEndCx, outerEndW],
  ] as const) {
    slateGeos.push(box(ew, fh - 0.06, hD, ex, (fh - 0.06) / 2, hCz));
    whiteGeos.push(box(ew, hY - fh - 0.06, hD, ex, fh + 0.06 + (hY - fh - 0.06) / 2, hCz));
  }

  // Horizontal white floor spandrel bands (2F–5F)
  whiteGeos.push(box(hW - 0.16, 0.78, hD - 0.16, hCx, fh + 0.45, hCz));
  for (let fl = 2; fl < hF; fl++) {
    whiteGeos.push(box(hW - 0.16, 1.18, hD - 0.16, hCx, fl * fh + 0.24, hCz));
  }

  // Protruding dark charcoal-grey stairwell glass core on OUTER N/S facade (|X| ≈ 73.5, width 9.2m)
  const stairW = 9.2;
  const stairCx = wx(73.5);
  const stairProj = isNorth ? 2.0 : 1.5;
  const stairTopY = hY + 1.45;
  const outerNorm: 'N' | 'S' = isNorth ? 'N' : 'S';
  const innerNorm: 'N' | 'S' = isNorth ? 'S' : 'N';
  const stairFaceZ = hZOuter + sz * stairProj;
  // Projecting side cheeks + top parapet cap + vertical pilasters (hollow front frame)
  slateGeos.push(box(0.85, stairTopY, stairProj + 0.6, stairCx - stairW / 2 - 0.425, stairTopY / 2, hZOuter + sz * (stairProj / 2)));
  slateGeos.push(box(0.85, stairTopY, stairProj + 0.6, stairCx + stairW / 2 + 0.425, stairTopY / 2, hZOuter + sz * (stairProj / 2)));
  slateGeos.push(box(stairW + 1.7, 1.55, stairProj + 0.8, stairCx, stairTopY - 0.775, hZOuter + sz * (stairProj / 2)));
  slateGeos.push(box(stairW + 1.7, 0.46, stairProj + 0.6, stairCx, fh + 0.22, hZOuter + sz * (stairProj / 2)));
  copingGeos.push(box(stairW + 1.9, 0.14, stairProj + 0.9, stairCx, stairTopY + 0.07, hZOuter + sz * (stairProj / 2)));
  // Raised rooftop LED segment across protruding stairwell head
  ledGeos.push(box(stairW + 2.1, 0.20, 0.24, stairCx, stairTopY + 0.06, stairFaceZ + sz * 0.24));
  // 2F–5F recessed 3-pane blue-green glass curtain wall inside dark frame + flush 1F entry doors
  buildRecessedWindowWall(
    { cx: stairCx, cz: stairFaceZ, normal: outerNorm, spanW: stairW, y0: fh + 0.45, y1: hY - 0.1, bays: 3, recess: 0.45, mullionW: 0.12 },
    { glass: stairGlassGeos, mullion: mullionGeos }
  );
  buildRecessedWindowWall(
    { cx: stairCx, cz: stairFaceZ, normal: outerNorm, spanW: stairW - 1.2, y0: 0.12, y1: fh - 0.22, bays: 3, recess: 0.4, mullionW: 0.14 },
    { glass: stairGlassGeos, mullion: mullionGeos }
  );
  // Inner facade stairwell curtain wall (flush dark frame, no canopy)
  buildRecessedWindowWall(
    { cx: stairCx, cz: hZInner, normal: innerNorm, spanW: stairW - 0.8, y0: fh + 0.45, y1: hY - 0.75, bays: 3, recess: 0.36, mullionW: 0.11 },
    { glass: stairGlassGeos, mullion: mullionGeos }
  );

  // Full-height narrow dark-blue glass vertical accent slit next to axis blind wall (|X| ≈ 41.2)
  const slotX = wx(41.2);
  for (const fz of [hZOuter, hZInner]) {
    const sg = fz === hZOuter ? sz : innerZSign;
    stairGlassGeos.push(box(0.86, hY - fh - 0.45, 0.22, slotX, fh + (hY - fh) / 2, fz + sg * 0.03));
  }

  // Exact punched vertical window column counts: 10 columns axis-side (|X| 42.5..68.0) & 15 columns outer-side (|X| 79.0..115.2)
  const [axWin0, axWin1] = span(wx(42.5), wx(68.0));
  const [outWin0, outWin1] = span(wx(79.0), wx(115.2));
  const axWinCx = (axWin0 + axWin1) / 2;
  const axWinSpan = axWin1 - axWin0; // 25.5m -> 10 bays
  const outWinCx = (outWin0 + outWin1) / 2;
  const outWinSpan = outWin1 - outWin0; // 36.2m -> 15 bays

  for (let fl = 0; fl < hF; fl++) {
    const y0 = fl === 0 ? 0.42 : fl * fh + 0.86;
    const y1 = fl === 0 ? fh - 0.28 : (fl + 1) * fh - 0.36;
    const piersOut = fl === 0 ? slateGeos : whiteGeos;
    for (const [norm, fz] of [
      [outerNorm, hZOuter],
      [innerNorm, hZInner],
    ] as const) {
      buildRecessedWindowWall(
        { cx: axWinCx, cz: fz, normal: norm, spanW: axWinSpan, y0, y1, bays: 10, recess: 0.44, pierW: fl === 0 ? 0.65 : 0.82 },
        { glass: glowGlassGeos, mullion: mullionGeos, piers: piersOut }
      );
      buildRecessedWindowWall(
        { cx: outWinCx, cz: fz, normal: norm, spanW: outWinSpan, y0, y1, bays: 15, recess: 0.44, pierW: fl === 0 ? 0.62 : 0.78 },
        { glass: glowGlassGeos, mullion: mullionGeos, piers: piersOut }
      );
    }
  }

  // Axis-facing gable (|X| = 29): A1/A2 have dark vertical slit + 2 cols paired windows; B1/B2 have 6 cols punched square windows
  const axisGableX = wx(29);
  const axisNorm: 'E' | 'W' = isWest ? 'E' : 'W';
  if (isNorth) {
    // Tall 4-story vertical glass strip near outer edge + 2 cols × 4 floors small paired windows
    const slitZ = hZOuter - sz * 3.4;
    stairGlassGeos.push(box(0.24, hY - fh - 0.8, 1.35, axisGableX + axisSign * 0.05, fh + (hY - fh - 0.4) / 2, slitZ));
    for (let fl = 1; fl < hF; fl++) {
      buildRecessedWindowWall(
        { cx: axisGableX, cz: hCz - sz * 2.2, normal: axisNorm, spanW: 6.2, y0: fl * fh + 1.0, y1: (fl + 1) * fh - 0.55, bays: 2, recess: 0.38, pierW: 0.9 },
        { glass: glowGlassGeos, mullion: mullionGeos, piers: whiteGeos }
      );
    }
    // 1F glazed lobby end doorway at |X|=29 facing central N-S axis
    stairGlassGeos.push(box(0.22, 3.2, 5.2, axisGableX + axisSign * 0.04, 1.65, hZInner - sz * 3.8));
    mullionGeos.push(box(0.24, 3.2, 0.12, axisGableX + axisSign * 0.06, 1.65, hZInner - sz * 3.8));
    mullionGeos.push(box(0.26, 0.14, 5.36, axisGableX + axisSign * 0.06, 3.26, hZInner - sz * 3.8));
    canopyGeos.push(box(2.4, 0.24, 6.4, axisGableX + axisSign * 1.2, 3.65, hZInner - sz * 3.8));
    copingGeos.push(box(2.52, 0.10, 6.56, axisGableX + axisSign * 1.24, 3.80, hZInner - sz * 3.8));
    for (const rOff of [-2.8, 2.8]) {
      const rod = box(2.1, 0.06, 0.06);
      rod.rotateZ(axisSign * -0.42);
      rod.translate(axisGableX + axisSign * 1.05, 4.18, hZInner - sz * 3.8 + rOff);
      mullionGeos.push(rod);
    }
  } else {
    for (let fl = 1; fl < hF; fl++) {
      buildRecessedWindowWall(
        { cx: axisGableX, cz: hCz, normal: axisNorm, spanW: hD - 5.2, y0: fl * fh + 1.0, y1: (fl + 1) * fh - 0.55, bays: 6, recess: 0.38, pierW: 0.82 },
        { glass: glowGlassGeos, mullion: mullionGeos, piers: whiteGeos }
      );
    }
  }

  // Far gable (|X| = 119): 5 columns punched vertical windows on 2F–5F
  const farGableX = wx(119);
  const farNorm: 'E' | 'W' = isWest ? 'W' : 'E';
  for (let fl = 1; fl < hF; fl++) {
    buildRecessedWindowWall(
      { cx: farGableX, cz: hCz, normal: farNorm, spanW: hD - 5.0, y0: fl * fh + 0.88, y1: (fl + 1) * fh - 0.38, bays: 5, recess: 0.42, pierW: 0.95 },
      { glass: glowGlassGeos, mullion: mullionGeos, piers: whiteGeos }
    );
  }

  // =========================================================================
  // 2. Gap & Bridge Strip (|Z| ∈ [82, 92], 10m deep):
  //    - Inner 2F Connector Bridge (|X| ∈ [31, 56])
  //    - Outer 1F Ground Corridor at far edge (|X| ∈ [110, 119], leaving |X| 56..110 open!)
  // =========================================================================
  const lH = b.low.h; // 9.2m
  const lFh = b.low.floorH; // 4.5m
  const [brX0, brX1] = span(wx(31), wx(56));
  const [brZ0, brZ1] = span(wz(82), wz(92));
  addWingVolume(brX0, brX1, brZ0, brZ1, lH, lFh, batches, { parapetH: 0.72 });
  // Windows along bridge outer axis face
  buildRecessedWindowWall(
    { cx: wx(31), cz: (brZ0 + brZ1) / 2, normal: axisNorm, spanW: 7.4, y0: lFh + 0.72, y1: lH - 0.82, bays: 2, recess: 0.36, pierW: 0.65 },
    { glass: glowGlassGeos, mullion: mullionGeos, piers: whiteGeos }
  );

  // Far outer 1F link corridor (|X| ∈ [110, 119], |Z| ∈ [82, 92], h=4.3m)
  const [fcX0, fcX1] = span(wx(110), wx(119));
  slateGeos.push(box(fcX1 - fcX0, 4.1, 10.0, (fcX0 + fcX1) / 2, 2.05, (brZ0 + brZ1) / 2));
  whiteGeos.push(box(fcX1 - fcX0 + 0.16, 0.42, 10.16, (fcX0 + fcX1) / 2, 4.15, (brZ0 + brZ1) / 2));
  roofGeos.push(box(fcX1 - fcX0 - 0.4, 0.12, 9.6, (fcX0 + fcX1) / 2, 4.4, (brZ0 + brZ1) / 2));

  // =========================================================================
  // 3. Inner 2F 4-Skylight Wing: |X| ∈ [31, 56] (25m), |Z| ∈ [70, 82] (12m)
  // =========================================================================
  const [skZ0, skZ1] = span(wz(70), wz(82));
  addWingVolume(brX0, brX1, skZ0, skZ1, lH, lFh, batches, { parapetH: 0.76 });
  addLedPerimeter(ledGeos, brX0, brX1, Math.min(skZ0, brZ0), Math.max(skZ1, brZ1), lH + 0.78, 0.24, 0.22, 0.18);
  // 4 rectangular E-W white skylight monitors lined up at |X| ∈ [34, 53], |Z| ∈ [75, 81]
  for (let i = 0; i < 4; i++) {
    const mx = wx(36.3 + i * 4.8);
    const mz = wz(78.0);
    whiteGeos.push(box(3.3, 1.35, 5.2, mx, lH + 0.72, mz));
    copingGeos.push(box(3.6, 0.16, 5.5, mx, lH + 1.44, mz));
    stairGlassGeos.push(box(3.0, 0.72, 0.12, mx, lH + 0.85, mz + innerZSign * 2.62));
  }
  // Recessed windows & plaza-facing entrance canopy on 4-skylight wing
  const skPlazaZ = wz(70);
  buildRecessedWindowWall(
    { cx: (brX0 + brX1) / 2, cz: skPlazaZ, normal: innerNorm, spanW: 20.5, y0: lFh + 0.72, y1: lH - 0.82, bays: 6, recess: 0.4, pierW: 0.72 },
    { glass: glowGlassGeos, mullion: mullionGeos, piers: whiteGeos }
  );
  buildRecessedWindowWall(
    { cx: wx(31), cz: (skZ0 + skZ1) / 2, normal: axisNorm, spanW: 8.2, y0: lFh + 0.72, y1: lH - 0.82, bays: 3, recess: 0.36, pierW: 0.65 },
    { glass: glowGlassGeos, mullion: mullionGeos, piers: whiteGeos }
  );
  stairGlassGeos.push(box(5.6, 3.25, 0.22, wx(44), 1.68, skPlazaZ + innerZSign * 0.05));
  mullionGeos.push(box(0.12, 3.25, 0.26, wx(44), 1.68, skPlazaZ + innerZSign * 0.07));
  mullionGeos.push(box(5.76, 0.14, 0.26, wx(44), 3.30, skPlazaZ + innerZSign * 0.07));
  canopyGeos.push(box(7.2, 0.26, 2.8, wx(44), 3.72, skPlazaZ + innerZSign * 1.4));
  copingGeos.push(box(7.36, 0.10, 2.94, wx(44), 3.88, skPlazaZ + innerZSign * 1.44));
  mullionGeos.push(box(0.16, 3.72, 0.16, wx(44) - 3.2, 1.86, skPlazaZ + innerZSign * 2.58));
  mullionGeos.push(box(0.16, 3.72, 0.16, wx(44) + 3.2, 1.86, skPlazaZ + innerZSign * 2.58));

  // =========================================================================
  // 4. Main 2F Courtyard Ring: |X| ∈ [56, 119] (63m)
  //    A1/A2: Z ∈ [-82, -29] (53m) | B1/B2: Z ∈ [30, 82] (52m)
  //    + Projecting inner corner porch (|X| ∈ [56, 75], extends 4m toward Z=0!)
  // =========================================================================
  const pL = b.low;
  const rXOuter = wx(119);
  const rXInner = wx(56);
  const rXMin = Math.min(rXOuter, rXInner);
  const rXMax = Math.max(rXOuter, rXInner);
  const rZHigh = wz(82);
  const rZPlaza = isNorth ? -29 : 30;
  const rZMin = Math.min(rZHigh, rZPlaza);
  const rZMax = Math.max(rZHigh, rZPlaza);
  const rDepth = rZMax - rZMin; // 53m (N) / 52m (S)
  const rCz = (rZMin + rZMax) / 2;
  pL._z = rCz;

  const lowPickTarget = new THREE.Object3D();
  let lowPickMesh: THREE.Mesh;

  if (isB1) {
    // ---- B1 (SW) Asymmetric Filled Laboratory Block + Raised West Bay + 8×7m Lightwell ----
    // Raised West bay: X[-119, -95], Z[30, 82], h = 11.8m (2.6m taller stepped parapet)
    const wbH = 11.8;
    addWingVolume(-119, -95, 30, 82, wbH, lFh, batches, { parapetH: 0.92 });
    addLedPerimeter(ledGeos, -119, -95, 30, 82, wbH + 0.94, 0.24, 0.22, 0.18);
    // East 2F lab slab surrounding tiny 8×7m lightwell X[-93..-85], Z[56..63]
    addWingVolume(-95, -56, 30, 56, lH, lFh, batches);
    addWingVolume(-95, -56, 63, 82, lH, lFh, batches);
    addWingVolume(-95, -93, 56, 63, lH, lFh, batches, { inset: 0.6 });
    addWingVolume(-85, -56, 56, 63, lH, lFh, batches);
    // Small roof MEP boxes near NE corner & lightwell + coping rims & AC louver units
    whiteGeos.push(box(10.5, 2.2, 6.2, -67.5, lH + 1.1, 31.8));
    roofGeos.push(box(10.1, 0.12, 5.8, -67.5, lH + 2.26, 31.8));
    copingGeos.push(box(10.74, 0.14, 6.44, -67.5, lH + 2.34, 31.8));
    mullionGeos.push(box(5.4, 0.85, 0.14, -67.5, lH + 1.15, 34.94));
    whiteGeos.push(box(6.8, 1.9, 9.2, -80.5, lH + 0.95, 51.0));
    roofGeos.push(box(6.4, 0.12, 8.8, -80.5, lH + 1.96, 51.0));
    copingGeos.push(box(7.04, 0.14, 9.44, -80.5, lH + 2.04, 51.0));
    for (const uz of [45.0, 50.5]) {
      slateGeos.push(box(2.1, 1.05, 1.5, -108.5, 11.8 + 0.60, uz));
      copingGeos.push(box(2.26, 0.12, 1.66, -108.5, 11.8 + 1.18, uz));
    }
    addLedPerimeter(ledGeos, -95, -56, 30, 82, lH + 0.80, 0.24, 0.22, 0.18);

    // Punched window facades on B1 outer walls
    for (let fl = 0; fl < 2; fl++) {
      const y0 = fl === 0 ? 0.42 : lFh + 0.72;
      const y1 = fl === 0 ? lFh - 0.24 : lH - 0.85;
      const piers = fl === 0 ? slateGeos : whiteGeos;
      buildRecessedWindowWall({ cx: -119, cz: 56, normal: 'W', spanW: 46, y0, y1: fl === 1 ? wbH - 0.95 : y1, bays: 12, recess: 0.42, pierW: 0.85 }, { glass: glowGlassGeos, mullion: mullionGeos, piers });
      buildRecessedWindowWall({ cx: -87.5, cz: 30, normal: 'N', spanW: 54, y0, y1, bays: 13, recess: 0.42, pierW: 0.85 }, { glass: glowGlassGeos, mullion: mullionGeos, piers });
      buildRecessedWindowWall({ cx: -56, cz: 50, normal: 'E', spanW: 34, y0, y1, bays: 9, recess: 0.42, pierW: 0.8 }, { glass: glowGlassGeos, mullion: mullionGeos, piers });
      buildRecessedWindowWall({ cx: -87.5, cz: 82, normal: 'S', spanW: 54, y0, y1, bays: 12, recess: 0.42, pierW: 0.85 }, { glass: glowGlassGeos, mullion: mullionGeos, piers });
    }
    // B1 raised West bay high clerestory ribbon facing East
    buildRecessedWindowWall(
      { cx: -95, cz: 56, normal: 'E', spanW: 46, y0: lH + 0.55, y1: wbH - 0.55, bays: 10, recess: 0.28, pierW: 0.7 },
      { glass: glowGlassGeos, mullion: mullionGeos, piers: whiteGeos }
    );
    // Lightwell courtyard stone base
    plazaGeos.push(box(8.4, 0.1, 7.4, -89, 0.05, 59.5));

    lowPickMesh = new THREE.Mesh(box(61, lH - 1, 50, -87.5, lH / 2, 56), P.whitePanel);
    lowPickMesh.visible = false;
    group.add(lowPickMesh);
    void lowPickTarget;

    // Exact colliders (leave tiny lightwell unobstructed)
    ctx.collide.addAABB(-119, -95, 30, 82, wbH, `${pL.name}西高翼`);
    ctx.collide.addAABB(-95, -56, 30, 56, lH, `${pL.name}北翼`);
    ctx.collide.addAABB(-95, -56, 63, 82, lH, `${pL.name}南翼`);
    ctx.collide.addAABB(-85, -56, 56, 63, lH, `${pL.name}东翼`);
  } else {
    // ---- A1 / A2 / B2 True Hollow "口" Courtyard Ring (17×29m open court!) ----
    const [outLegX0, outLegX1] = span(wx(100), wx(119)); // 19m outer leg
    const [inLegX0, inLegX1] = span(wx(56), wx(83));    // 27m inner leg
    const [ctX0, ctX1] = span(wx(83), wx(100));         // 17m hollow X span
    const [hiLegZ0, hiLegZ1] = span(wz(69), wz(82));    // 13m high-bar side leg
    const [plLegZ0, plLegZ1] = span(rZPlaza, wz(40));   // 11m (N) / 10m (S) plaza side leg
    const [ctZ0, ctZ1] = span(wz(40), wz(69));          // 29m hollow Z span

    addWingVolume(outLegX0, outLegX1, rZMin, rZMax, lH, lFh, batches, { skip1FNorthEast: b.id === 'B2' });
    addWingVolume(inLegX0, inLegX1, rZMin, rZMax, lH, lFh, batches);
    addWingVolume(ctX0, ctX1, hiLegZ0, hiLegZ1, lH, lFh, batches);
    addWingVolume(ctX0, ctX1, plLegZ0, plLegZ1, lH, lFh, batches);
    addLedPerimeter(ledGeos, rXMin, rXMax, rZMin, rZMax, lH + 0.80, 0.24, 0.22, 0.18);

    // Outer perimeter punched window rhythm on all 4 exterior faces
    for (let fl = 0; fl < 2; fl++) {
      const y0 = fl === 0 ? 0.42 : lFh + 0.72;
      const y1 = fl === 0 ? lFh - 0.24 : lH - 0.85;
      const piers = fl === 0 ? slateGeos : whiteGeos;
      // Keep corner sign wall solid white on 2F exterior face near NE/NW corner (no window behind sign!)
      if (b.id === 'B2') {
        buildRecessedWindowWall({ cx: rXOuter, cz: 60.5, normal: farNorm, spanW: 40, y0, y1, bays: 9, recess: 0.42, pierW: 0.85 }, { glass: glowGlassGeos, mullion: mullionGeos, piers });
      } else {
        buildRecessedWindowWall({ cx: rXOuter, cz: rCz, normal: farNorm, spanW: rDepth - 6, y0, y1, bays: 12, recess: 0.42, pierW: 0.85 }, { glass: glowGlassGeos, mullion: mullionGeos, piers });
      }
      buildRecessedWindowWall({ cx: rXInner, cz: rCz - innerZSign * 11, normal: axisNorm, spanW: rDepth - 22, y0, y1, bays: 8, recess: 0.42, pierW: 0.8 }, { glass: glowGlassGeos, mullion: mullionGeos, piers });
      buildRecessedWindowWall({ cx: (rXMin + rXMax) / 2, cz: rZPlaza, normal: innerNorm, spanW: 56, y0, y1, bays: 13, recess: 0.42, pierW: 0.85 }, { glass: glowGlassGeos, mullion: mullionGeos, piers });
      buildRecessedWindowWall({ cx: (rXMin + rXMax) / 2, cz: rZHigh, normal: outerNorm, spanW: 56, y0, y1, bays: 13, recess: 0.42, pierW: 0.85 }, { glass: glowGlassGeos, mullion: mullionGeos, piers });
    }
    // Courtyard INTERIOR punched windows looking into the 17×29m hollow garden!
    for (let fl = 0; fl < 2; fl++) {
      const y0 = fl === 0 ? 0.5 : lFh + 0.72;
      const y1 = fl === 0 ? lFh - 0.28 : lH - 0.85;
      const piers = fl === 0 ? slateGeos : whiteGeos;
      const ctCx = (ctX0 + ctX1) / 2;
      const ctCz = (ctZ0 + ctZ1) / 2;
      buildRecessedWindowWall({ cx: wx(83), cz: ctCz, normal: farNorm, spanW: 24, y0, y1, bays: 6, recess: 0.34, pierW: 0.7 }, { glass: glowGlassGeos, mullion: mullionGeos, piers });
      buildRecessedWindowWall({ cx: wx(100), cz: ctCz, normal: axisNorm, spanW: 24, y0, y1, bays: 6, recess: 0.34, pierW: 0.7 }, { glass: glowGlassGeos, mullion: mullionGeos, piers });
      buildRecessedWindowWall({ cx: ctCx, cz: wz(40), normal: outerNorm, spanW: 13, y0, y1, bays: 4, recess: 0.34, pierW: 0.65 }, { glass: glowGlassGeos, mullion: mullionGeos, piers });
      buildRecessedWindowWall({ cx: ctCx, cz: wz(69), normal: innerNorm, spanW: 13, y0, y1, bays: 4, recess: 0.34, pierW: 0.65 }, { glass: glowGlassGeos, mullion: mullionGeos, piers });
    }

    // Courtyard ground hardscape (yTop=0.10) + twin low grass/shrub beds (zero tall canopy trees)
    const ctCx = (ctX0 + ctX1) / 2;
    const ctCz = (ctZ0 + ctZ1) / 2;
    plazaGeos.push(box(17.4, 0.1, 29.4, ctCx, 0.05, ctCz));
    grassGeos.push(box(5.6, 0.18, 9.5, ctCx - 3.9, 0.09, ctCz - 6.2));
    grassGeos.push(box(5.6, 0.18, 9.5, ctCx + 3.9, 0.09, ctCz + 6.2));
    shrubGeos.push(box(4.8, 0.56, 8.6, ctCx - 3.9, 0.36, ctCz - 6.2));
    shrubGeos.push(box(4.8, 0.56, 8.6, ctCx + 3.9, 0.36, ctCz + 6.2));

    // B2 real photo NE corner recessed 1F glazed vestibule + East entrance canopy & paved landing shifted clear South of NE sign!
    if (b.id === 'B2') {
      stairGlassGeos.push(box(0.24, 3.6, 8.2, 116.2, 1.9, 34.8));
      stairGlassGeos.push(box(2.4, 3.6, 0.24, 117.4, 1.9, 39.2));
      stairGlassGeos.push(box(0.24, 3.4, 6.2, 119.04, 1.75, 45.8));
      mullionGeos.push(box(0.26, 3.4, 0.12, 119.08, 1.75, 45.8));
      mullionGeos.push(box(0.26, 0.14, 6.36, 119.08, 3.46, 45.8));
      canopyGeos.push(box(2.4, 0.24, 7.6, 120.2, 3.72, 45.8));
      copingGeos.push(box(2.56, 0.10, 7.78, 120.24, 3.88, 45.8));
      mullionGeos.push(box(0.16, 3.72, 0.16, 121.24, 1.86, 42.3));
      mullionGeos.push(box(0.16, 3.72, 0.16, 121.24, 1.86, 49.3));
      plazaGeos.push(box(5.6, 0.10, 8.8, 121.8, 0.05, 45.8));
      for (let st = 0; st < 2; st++) {
        slateGeos.push(box(1.1, 0.14 * (st + 1), 7.2, 120.5 - st * 0.9, 0.07 * (st + 1), 45.8));
      }
    }

    lowPickMesh = new THREE.Mesh(box(61, lH - 1, 50, b.low.x, lH / 2, rCz), P.whitePanel);
    lowPickMesh.visible = false;
    group.add(lowPickMesh);

    // 4-leg hollow collision AABBs so pedestrians/player can walk cleanly inside the courtyard!
    ctx.collide.addAABB(outLegX0, outLegX1, rZMin, rZMax, lH, `${pL.name}外翼`);
    ctx.collide.addAABB(inLegX0, inLegX1, rZMin, rZMax, lH, `${pL.name}内翼`);
    ctx.collide.addAABB(ctX0, ctX1, hiLegZ0, hiLegZ1, lH, `${pL.name}横翼`);
    ctx.collide.addAABB(ctX0, ctX1, plLegZ0, plLegZ1, lH, `${pL.name}前翼`);
  }

  // Projecting inner 2F columned corner porch (all 4 blocks: |X| ∈ [56, 75], extends 4m toward Z=0!)
  const [cpX0, cpX1] = span(wx(56), wx(75));
  const cpZTip = isNorth ? -25 : 26;
  const [cpZ0, cpZ1] = span(rZPlaza, cpZTip);
  const cpCx = (cpX0 + cpX1) / 2;
  const cpCz = (cpZ0 + cpZ1) / 2;
  const cpW = cpX1 - cpX0; // 19m
  const cpD = cpZ1 - cpZ0; // 4m
  whiteGeos.push(box(cpW, lH - lFh, cpD, cpCx, lFh + (lH - lFh) / 2, cpCz));
  addParapetRoof(cpCx, cpCz, cpW, cpD, lH, { parapet: whiteGeos, roof: roofGeos, coping: copingGeos }, { parapetH: 0.72 });
  // Corner glass wraps on cantilevered 2F box
  stairGlassGeos.push(box(cpW - 2.6, 3.0, 0.22, cpCx, lFh + 2.25, cpZTip + innerZSign * 0.04));
  stairGlassGeos.push(box(0.22, 3.0, cpD - 0.6, wx(56) + axisSign * 0.04, lFh + 2.25, cpCz));
  // 3 freestanding square white columns supporting the cantilevered 2F corner over open 1F porch + stone plinth shoes
  const porchColTrs: InstTransform[] = [];
  for (const cxAbs of [57.2, 65.5, 73.8]) {
    porchColTrs.push([wx(cxAbs), lFh / 2, cpZTip - innerZSign * 0.7, 0, 0, 0, 0.65, lFh, 0.65]);
    slateGeos.push(box(0.84, 0.28, 0.84, wx(cxAbs), 0.14, cpZTip - innerZSign * 0.7));
    ctx.collide.addAABB(wx(cxAbs) - 0.35, wx(cxAbs) + 0.35, cpZTip - innerZSign * 0.7 - 0.35, cpZTip - innerZSign * 0.7 + 0.35, lFh, `${pL.name}柱廊方柱`);
  }
  group.add(instG(box(1, 1, 1, 0, 0, 0), P.whitePanel, porchColTrs));
  // Glazed 1F lobby door + projecting dark canopy + fascia coping, recessed soffit & pull bars + 3 granite steps
  const entCx = wx(81);
  stairGlassGeos.push(box(7.8, 3.3, 0.24, entCx, 1.72, rZPlaza + innerZSign * 0.05));
  mullionGeos.push(box(0.14, 3.3, 0.28, entCx, 1.72, rZPlaza + innerZSign * 0.07));
  mullionGeos.push(box(0.14, 3.3, 0.28, entCx - 2.3, 1.72, rZPlaza + innerZSign * 0.07));
  mullionGeos.push(box(0.14, 3.3, 0.28, entCx + 2.3, 1.72, rZPlaza + innerZSign * 0.07));
  mullionGeos.push(box(7.96, 0.14, 0.28, entCx, 3.36, rZPlaza + innerZSign * 0.07));
  copingGeos.push(box(0.06, 0.78, 0.12, entCx - 0.22, 1.24, rZPlaza + innerZSign * 0.20));
  copingGeos.push(box(0.06, 0.78, 0.12, entCx + 0.22, 1.24, rZPlaza + innerZSign * 0.20));
  canopyGeos.push(box(10.6, 0.28, 3.1, entCx, 3.85, rZPlaza + innerZSign * 1.55));
  copingGeos.push(box(10.82, 0.10, 3.26, entCx, 4.02, rZPlaza + innerZSign * 1.58));
  slateGeos.push(box(9.8, 0.06, 2.75, entCx, 3.69, rZPlaza + innerZSign * 1.5));
  whiteGeos.push(box(0.28, 3.85, 0.28, entCx - 4.7, 1.925, rZPlaza + innerZSign * 2.85));
  whiteGeos.push(box(0.28, 3.85, 0.28, entCx + 4.7, 1.925, rZPlaza + innerZSign * 2.85));
  slateGeos.push(box(0.46, 0.24, 0.46, entCx - 4.7, 0.12, rZPlaza + innerZSign * 2.85));
  slateGeos.push(box(0.46, 0.24, 0.46, entCx + 4.7, 0.12, rZPlaza + innerZSign * 2.85));
  for (let st = 0; st < 3; st++) {
    slateGeos.push(box(9.8, 0.14 * (st + 1), 0.95, entCx, 0.07 * (st + 1), rZPlaza + innerZSign * (2.6 + st * 0.95)));
  }
  ctx.collide.addSteps({
    x0: 0,
    z0: rZPlaza + innerZSign * 2.6,
    axis: 'z',
    dir: innerZSign > 0 ? 1 : -1,
    n: 3,
    rise: 0.14,
    run: 0.95,
    c0: entCx - 4.9,
    c1: entCx + 4.9,
    top: 'end',
    tag: `${pL.name}主入口台阶`,
  });

  // =========================================================================
  // 5. Direct-on-Wall Vertical College Signs (Crisp Deep-Navy Day + Backlit Cool-White/Blue-Violet Night!)
  // =========================================================================
  const addDualCollegeSign = (
    cnName: string,
    w: number,
    h: number,
    px: number,
    py: number,
    pz: number,
    rotY: number
  ) => {
    const dayTex = createCollegeWallSignTex(cnName, undefined, false);
    const nightTex = createCollegeWallSignTex(cnName, undefined, true);
    dayTex.anisotropy = 8;
    nightTex.anisotropy = 8;
    const dayMat = new THREE.MeshBasicMaterial({
      map: dayTex,
      transparent: true,
      alphaTest: 0.14,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const glowMat = new THREE.MeshStandardMaterial({
      map: nightTex,
      color: new THREE.Color(0x000000),
      transparent: true,
      depthWrite: false,
      emissive: new THREE.Color(0x98bfff),
      emissiveMap: nightTex,
      emissiveIntensity: 0,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    ctx.nightMats.push({ mat: glowMat, night: 2.35 });
    const dayMesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), dayMat);
    dayMesh.rotation.y = rotY;
    dayMesh.position.set(px, py, pz);
    group.add(dayMesh);
    const nX = Math.sin(rotY) * 0.03;
    const nZ = Math.cos(rotY) * 0.03;
    const glowMesh = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.04, h * 1.02), glowMat);
    glowMesh.rotation.y = rotY;
    glowMesh.position.set(px + nX, py, pz + nZ);
    group.add(glowMesh);
  };
  // Mount on OUTER main facade blind axis-end shear wall (A1/A2 -> face NORTH; B1/B2 -> face SOUTH!)
  addDualCollegeSign(pH.name, 3.8, 12.1, wx(34.8), fh + (hY - fh) * 0.52, hZOuter + sz * 0.10, isNorth ? Math.PI : 0);

  // Secondary vertical college sign fitted strictly inside 2F solid white corner wall (bottom y=5.20 > 4.56 soffit!)
  addDualCollegeSign(
    pL.name,
    1.85,
    3.9,
    rXOuter + sx * 0.10,
    7.20,
    rZPlaza + innerZSign * (-4.5),
    isWest ? -Math.PI / 2 : Math.PI / 2
  );

  // =========================================================================
  // 6. Site-Matched Foundation Planting & North Forecourt Zigzag Plazas
  // =========================================================================
  // Tight foundation shrub beds leaving entrances, stairs, open 10m gap & B2 east door (Z=41..50.5) clear
  const farEdgeShrubX = rXOuter + sx * 1.9;
  if (b.id === 'B2') {
    shrubGeos.push(box(2.2, 0.58, 28, farEdgeShrubX, 0.29, 65.5));
  } else {
    shrubGeos.push(box(2.2, 0.58, rDepth - 14, farEdgeShrubX, 0.29, rCz));
  }
  shrubGeos.push(box(28, 0.58, 2.2, wx(102), 0.29, rZPlaza - innerZSign * 1.8));
  shrubGeos.push(box(32, 0.58, 2.2, wx(98), 0.29, hZOuter + sz * 1.9));
  // Paved promenade aprons (yTop=0.10, strictly below walk=0.12 & road=0.20)
  if (isNorth) {
    // North forecourt between North Ring (Z=-176) and A1/A2 (Z=-112): clean walkway + triangular lawn beds
    plazaGeos.push(box(92, 0.10, 42, wx(74), 0.05, -135));
    grassGeos.push(box(36, 0.18, 13, wx(52), 0.09, -147));
    grassGeos.push(box(36, 0.18, 13, wx(96), 0.09, -147));
    shrubGeos.push(box(32, 0.52, 1.8, wx(52), 0.34, -141));
    shrubGeos.push(box(32, 0.52, 1.8, wx(96), 0.34, -141));
  } else {
    plazaGeos.push(box(92, 0.10, 22, wx(74), 0.05, 125));
  }

  // Merge all static batches cleanly
  addMergedMesh(group, whiteGeos, P.whitePanel, true);
  addMergedMesh(group, slateGeos, P.slateGrey, true);
  addMergedMesh(group, glowGlassGeos, P.nightWindowGlass, false);
  addMergedMesh(group, stairGlassGeos, P.darkGlass, false);
  addMergedMesh(group, mullionGeos, P.mullion, false);
  addMergedMesh(group, copingGeos, P.metalCoping, true);
  addMergedMesh(group, roofGeos, P.roofMembrane, false);
  addMergedMesh(group, canopyGeos, P.metalCoping, true);
  addMergedMesh(group, ledGeos, P.warmLedStrip, false);
  addMergedMesh(group, plazaGeos, P.plazaStone, false);
  addMergedMesh(group, grassGeos, P.turfGreen, false);
  addMergedMesh(group, shrubGeos, P.hedgeGreen, true);

  group.add(buildContactAOApron(hW, hD, 1.2, hCx, hCz, P.aoSkirt, 0.035));
  group.add(buildContactAOApron(63, rDepth, 1.0, b.low.x, rCz, P.aoSkirt, 0.035));

  // Register colliders & labels (high bar + protruding stairwell + low ring + 4-skylight wing + bridge + outer 1F link)
  ctx.collide.addAABB(brX0, brX1, Math.min(skZ0, brZ0), Math.max(skZ1, brZ1), lH, `${pL.name}天窗连廊翼`);
  ctx.collide.addAABB(fcX0, fcX1, brZ0, brZ1, 4.3, `${pL.name}外连廊`);
  ctx.blockers.push({ minX: hX0, maxX: hX1, minZ: Math.min(hZMin, stairFaceZ), maxZ: Math.max(hZMax, stairFaceZ), h: hY });
  ctx.blockers.push({ minX: rXMin, maxX: rXMax, minZ: rZMin, maxZ: rZMax, h: lH });
  ctx.blockers.push({ minX: brX0, maxX: brX1, minZ: Math.min(skZ0, brZ0), maxZ: Math.max(skZ1, brZ1), h: lH });
  ctx.blockers.push({ minX: fcX0, maxX: fcX1, minZ: brZ0, maxZ: brZ1, h: 4.3 });

  registerBuilding(
    ctx,
    group,
    mainCore,
    {
      name: pH.name,
      tag: `${hF}F · 教学科研`,
      desc: `${hF} 层院系主教学实验楼，含实验室、研习室与凸出楼梯核心。`,
    },
    hCx,
    hCz,
    hW,
    hD,
    hY,
    hY + 3.2,
    false
  );
  registerBuilding(
    ctx,
    group,
    lowPickMesh,
    {
      name: pL.name,
      tag: isB1 ? '2F–3F · 实验裙楼' : '2F · 学院中庭裙楼',
      desc: isB1
        ? '非对称西抬高实验裙楼，配四天窗连廊与方形采光天井。'
        : '围合口字形中庭的二层教学裙楼，配四天窗连廊与柱廊角厅。',
    },
    b.low.x,
    rCz,
    63,
    rDepth,
    lH,
    lH + 3.0,
    true
  );
}
