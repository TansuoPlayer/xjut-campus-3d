import * as THREE from 'three';
import type { CampusContext } from '../types';
import type { SharedMaterials } from '../buildings';
import { addMergedMesh, box, buildRibbonStripGeo } from './architecturalKit';

interface InstItem {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  ry?: number;
}

/**
 * Georeferenced ~1.5km urban, rural & oasis surroundings aligned to local DXF satellite survey
 * (1798261490_0_0.png, shifted +18m E / +38m S to match campus origin (0,0)).
 *
 * Uses pure InstancedMesh buckets with castShadow=false & receiveShadow=false for far blocks
 * so the entire 3km × 2.6km urban ring costs only ~14 draw calls and 0 shadow-map triangles.
 */
export function buildSatelliteSurroundings(
  ctx: CampusContext,
  parent: THREE.Object3D,
  M: SharedMaterials
) {
  const grp = new THREE.Group();
  grp.name = 'satellite_surroundings_1_5km';
  parent.add(grp);

  let seed = 20261226;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  // Strict protection guard so ZERO satellite blocks overlap campus core, Wanda, Dingsheng, two west schools, or main roads
  const inProtectedZone = (x: number, z: number, hw = 8, hd = 8): boolean => {
    // Campus core + perimeter roads
    if (x + hw > -415 && x - hw < 980 && z + hd > -278 && z - hd < 350) return true;
    // Existing 昆田万达 (west of North Gate)
    if (x + hw > -380 && x - hw < -135 && z + hd > -435 && z - hd < -260) return true;
    // Existing 鼎盛商业城 / North Gate opposite frontage
    if (x + hw > -155 && x - hw < 195 && z + hd > -415 && z - hd < -260) return true;
    // Existing 和田县第三小学 + 和田县实验中学
    if (x + hw > -715 && x - hw < -390 && z + hd > 50 && z - hd < 725) return true;
    // Planned-ghost Phase 1/2/3 reserve parcels (ZERO overlap with ghost wireframes!)
    if (x + hw > -508 && x - hw < -410 && z + hd > -148 && z - hd < -52) return true; // B10 大学生活动中心
    if (x + hw > 962 && x - hw < 1030 && z + hd > -120 && z - hd < -64) return true;   // E3 数据中心
    if (x + hw > -156 && x - hw < 776 && z + hd > 340 && z - hd < 712) return true;   // C1-C15 + C13 南侧二/三期规划区
    // Major surrounding road corridors
    if (z + hd > -287 && z - hd < -235) return true; // Main N boulevard z=-261
    if (x + hw > -748 && x - hw < -696 && z > -480) return true; // Western Blvd x=-722
    if (x + hw > -1052 && x - hw < -1022 && z > -1300 && z < 810) return true; // Mid-West x=-1037
    if (x + hw > -1465 && x - hw < -1429 && z > -290) return true; // Far-West x=-1447
    if (x + hw > 1129 && x - hw < 1177 && z < -245) return true; // Eastern Arterial x=1153
    if (x < -20 && z + hd > 768 && z - hd < 808) return true; // Southern Ave z=788
    if (x < -395 && z + hd > 262 && z - hd < 294) return true; // Separating school road z=278
    if (x < -405 && z + hd > 8 && z - hd < 38) return true; // West mid E-W street z=23
    if (x < 225 && z + hd > -472 && z - hd < -452) return true; // North village road z=-462
    if (x < 225 && z + hd > -797 && z - hd < -777) return true; // Far-north grid road z=-787
    return false;
  };

  // Diagonal 阿卡吾斯坦干渠 coordinates declared upfront so pushBuilding/pushPoplar never hit TDZ
  const canalPts: Array<[number, number]> = [
    [1670, -1260],
    [1468, -262],
    [1168, 188],
    [918, 588],
    [418, 1280],
  ];
  const distToCanal = (px: number, pz: number): number => {
    let best = 1e9;
    for (let i = 0; i < canalPts.length - 1; i++) {
      const [ax, az] = canalPts[i];
      const [bx, bz] = canalPts[i + 1];
      const abx = bx - ax;
      const abz = bz - az;
      const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / (abx * abx + abz * abz)));
      const d = Math.hypot(px - (ax + t * abx), pz - (az + t * abz));
      if (d < best) best = d;
    }
    return best;
  };

  // Buckets for InstancedMesh rendering
  const wallLight: InstItem[] = [];
  const wallWarm: InstItem[] = [];
  const wallMud: InstItem[] = [];
  const roofGrey: InstItem[] = [];
  const roofBlue: InstItem[] = [];
  const roofDark: InstItem[] = [];
  const roofGreenhouse: InstItem[] = [];
  const winBands: InstItem[] = [];
  const yardWalls: InstItem[] = [];
  const greenPads: Array<{ item: InstItem; col: THREE.Color }> = [];
  const poplarCrowns: Array<{ item: InstItem; col: THREE.Color }> = [];
  const poplarTrunks: InstItem[] = [];

  const pushBuilding = (
    bucket: InstItem[],
    roofBucket: InstItem[],
    x: number,
    z: number,
    w: number,
    d: number,
    h: number,
    opts?: { ry?: number; floors?: number; bypassGuard?: boolean; addWindows?: boolean }
  ) => {
    if (!opts?.bypassGuard && inProtectedZone(x, z, w * 0.52, d * 0.52)) return;
    if (!opts?.bypassGuard && distToCanal(x, z) < Math.max(w, d) * 0.62 + 12.5) return;
    const ry = opts?.ry ?? 0;
    bucket.push({ x, y: h * 0.5, z, sx: w, sy: h, sz: d, ry });
    roofBucket.push({ x, y: h + 0.22, z, sx: w + 0.55, sy: 0.44, sz: d + 0.55, ry });
    if (opts?.addWindows && h >= 6.8 && ry === 0) {
      const floors = opts.floors ?? Math.max(2, Math.round(h / 3.4));
      const fh = h / floors;
      const winH = Math.min(1.55, fh * 0.44);
      for (let fl = 1; fl < floors; fl++) {
        const wy = fl * fh + fh * 0.14;
        winBands.push({ x, y: wy, z: z + d * 0.5 + 0.08, sx: Math.max(2, w - 2.4), sy: winH, sz: 0.16 });
        winBands.push({ x, y: wy, z: z - d * 0.5 - 0.08, sx: Math.max(2, w - 2.4), sy: winH, sz: 0.16 });
      }
    }
  };

  const pushPoplar = (x: number, z: number, hScale = 1.0, autumn = false) => {
    if (distToCanal(x, z) < 9.5) return;
    const th = (4.2 + rnd() * 2.2) * hScale;
    const ch = (8.5 + rnd() * 4.2) * hScale;
    const cr = (2.1 + rnd() * 0.9) * hScale;
    poplarTrunks.push({ x, y: th * 0.5, z, sx: 0.42 * hScale, sy: th, sz: 0.42 * hScale });
    const hue = autumn ? 0.11 + rnd() * 0.03 : 0.26 + rnd() * 0.05;
    const sat = autumn ? 0.44 : 0.30 + rnd() * 0.10;
    const lit = 0.27 + rnd() * 0.08;
    poplarCrowns.push({
      item: { x, y: th + ch * 0.42, z, sx: cr, sy: ch * 0.55, sz: cr },
      col: new THREE.Color().setHSL(hue, sat, lit),
    });
  };

  // =========================================================================
  // 1. Satellite-Aligned Surrounding Road Grid (y=0.14, cleanly below campus 0.20)
  // =========================================================================
  const roadGeos: THREE.BufferGeometry[] = [];
  const stripeGeos: THREE.BufferGeometry[] = [];
  const medianGeos: THREE.BufferGeometry[] = [];

  const addRoadSeg = (cx: number, cz: number, w: number, l: number, isNS: boolean, divided = false, stripeDash = true) => {
    roadGeos.push(box(isNS ? w : l, 0.14, isNS ? l : w, cx, 0.07, cz));
    if (divided) {
      medianGeos.push(box(isNS ? 4.2 : l, 0.22, isNS ? l : 4.2, cx, 0.11, cz));
    } else if (stripeDash) {
      const span = l;
      for (let off = -span * 0.48; off <= span * 0.48; off += 18) {
        if (isNS) stripeGeos.push(box(0.24, 0.025, 6.0, cx, 0.155, cz + off));
        else stripeGeos.push(box(6.0, 0.025, 0.24, cx + off, 0.155, cz));
      }
    }
  };

  // Major Western Boulevard X=-722 (divided dual-carriageway south of z=-261 + local connector north)
  addRoadSeg(-722, 532, 36, 1574, true, true);
  addRoadSeg(-722, -368, 15, 190, true, false, false);
  for (let tz = -225; tz <= 1260; tz += 26) {
    if (Math.abs(tz - 23) < 20 || Math.abs(tz - 278) < 20 || Math.abs(tz - 788) < 26) continue;
    pushPoplar(-722, tz, 0.92, rnd() < 0.2);
  }
  // Mid-West N-S Street X=-1037 & Far-West N-S Avenue X=-1447
  addRoadSeg(-1037, -242, 20, 2075, true, false);
  addRoadSeg(-1447, 529, 24, 1580, true, false);
  // West E-W Streets: Z=+23, Z=+278 extension, Southern Avenue Z=+788
  addRoadSeg(-938, 23, 20, 1045, false, false);
  addRoadSeg(-1040, 278, 22, 840, false, false);
  addRoadSeg(-748, 788, 30, 1425, false, true);
  for (let tx = -1420; tx <= -80; tx += 30) {
    if (Math.abs(tx + 722) < 28 || Math.abs(tx + 1037) < 20) continue;
    pushPoplar(tx, 788, 0.88, rnd() < 0.18);
  }
  // North village roads Z=-462 & Z=-787
  addRoadSeg(-630, -462, 13, 1700, false, false, false);
  addRoadSeg(-630, -787, 13, 1700, false, false, false);
  // Eastern N-S Arterial X=+1153 sweeping into Main Northern Boulevard
  addRoadSeg(1153, -782, 34, 1034, true, true);
  const eastSweepPts: Array<[number, number]> = [
    [1153, -295],
    [1144, -274],
    [1118, -263],
    [1070, -261],
  ];
  roadGeos.push(buildRibbonStripGeo(eastSweepPts, 32, 0.145, 0.145, 16));

  // Diagonal 阿卡吾斯坦干渠 (raised dirt embankment banks along SE oasis edge)
  const canalBankGeo = buildRibbonStripGeo(canalPts, 21, 0.14, 0.14, 32);
  const canalGeo = buildRibbonStripGeo(canalPts, 10.5, 0.19, 0.19, 32);
  for (let i = 0; i < canalPts.length - 1; i++) {
    const [ax, ay] = canalPts[i];
    const [bx, by] = canalPts[i + 1];
    const dist = Math.hypot(bx - ax, by - ay);
    const nx = -(by - ay) / dist;
    const ny = (bx - ax) / dist;
    const steps = Math.floor(dist / 28);
    for (let s = 0; s <= steps; s++) {
      const f = s / Math.max(1, steps);
      const px = THREE.MathUtils.lerp(ax, bx, f);
      const pz = THREE.MathUtils.lerp(ay, by, f);
      if (inProtectedZone(px, pz, 14, 14)) continue;
      // Offset poplars cleanly onto the outer earth levees (13.5m from centerline, well outside 5.25m water edge!)
      if (distToCanal(px + nx * 13.5, pz + ny * 13.5) >= 11.5) {
        pushPoplar(px + nx * 13.5, pz + ny * 13.5, 1.05, rnd() < 0.25);
      }
      if (distToCanal(px - nx * 13.5, pz - ny * 13.5) >= 11.5) {
        pushPoplar(px - nx * 13.5, pz - ny * 13.5, 0.95, rnd() < 0.22);
      }
    }
  }

  // =========================================================================
  // 2. Existing Built-Up Compounds Mapped from Satellite Orthophoto
  // =========================================================================

  // 2a. 和康新村安置区 (X[-145..+205, Z[-1250..-480]], 1-2 story courtyard grid)
  for (let gx = -125; gx <= 190; gx += 36) {
    for (let gz = -1220; gz <= -500; gz += 40) {
      if (Math.abs(gz + 787) < 18) continue;
      const w = 15 + rnd() * 5;
      const d = 11 + rnd() * 3.5;
      const h = 4.2 + rnd() * 2.4;
      const isBlue = rnd() < 0.12;
      pushBuilding(rnd() < 0.55 ? wallWarm : wallLight, isBlue ? roofBlue : roofGrey, gx, gz, w, d, h);
      // Simple low courtyard wall
      yardWalls.push({ x: gx, y: 1.05, z: gz + d * 0.5 + 7.5, sx: w + 6, sy: 2.1, sz: 0.45 });
    }
  }

  // 2b. 北侧蓝顶大棚/仓储 (X[-655..-415, Z[-445..-298]])
  pushBuilding(wallLight, roofBlue, -535, -372, 155, 56, 10.2);
  yardWalls.push({ x: -535, y: 1.3, z: -302, sx: 215, sy: 2.6, sz: 0.5 });

  // 2c. 北侧蓝/灰顶院落 (X[-385..-175, Z[-765..-485]], 2-4 story neat slabs)
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 3; col++) {
      const bx = -355 + col * 74;
      const bz = -525 - row * 68;
      const isBlue = row < 2;
      const h = 8.4 + rnd() * 4.4;
      pushBuilding(wallLight, isBlue ? roofBlue : roofGrey, bx, bz, 48, 18, h, { addWindows: true, floors: isBlue ? 3 : 4 });
    }
  }

  // 2d. 成片农业温室大棚阵列 (X[-1000..-425, Z[-1250..-485]], silvery-white sheds)
  for (let col = 0; col < 5; col++) {
    const cx = -955 + col * 116;
    for (let gz = -505; gz >= -1230; gz -= 24) {
      if (Math.abs(gz + 787) < 16) continue;
      roofGreenhouse.push({ x: cx, y: 1.7, z: gz, sx: 92, sy: 3.4, sz: 8.5 });
    }
  }

  // 2e. 和安新村远西北安置区 (X[-1460..-1065, Z[-1250..-485]]) + 前街小院落
  for (let gx = -1430; gx <= -1090; gx += 38) {
    for (let gz = -1220; gz <= -505; gz += 42) {
      if (Math.abs(gz + 787) < 18) continue;
      const w = 16 + rnd() * 4;
      const d = 12 + rnd() * 3;
      const h = 4.2 + rnd() * 2.2;
      pushBuilding(rnd() < 0.6 ? wallWarm : wallLight, rnd() < 0.14 ? roofBlue : roofGrey, gx, gz, w, d, h);
    }
  }
  pushBuilding(wallLight, roofGrey, -1355, -372, 46, 22, 7.6, { addWindows: true, floors: 2 });
  pushBuilding(wallWarm, roofGrey, -1298, -378, 30, 18, 6.2);

  // 2f. 东北路边仓储点 (X[1295..1465, Z[-405..-292]])
  for (let i = 0; i < 4; i++) {
    pushBuilding(wallLight, i % 2 === 0 ? roofBlue : roofGrey, 1320 + i * 42, -346 + (i % 2) * 14, 30, 18, 6.5);
  }

  // 2g. 西侧商业文化院落 (X[-1015..-760, Z[300..470]]) + 深灰顶场馆 (Z[510..620])
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 3; c++) {
      pushBuilding(wallWarm, roofDark, -975 + c * 80, 345 + r * 72, 54, 24, 9.5 + rnd() * 3.2, { addWindows: true, floors: 3 });
    }
  }
  pushBuilding(wallLight, roofDark, -950, 565, 96, 68, 11.2, { addWindows: true, floors: 3 });

  // 2h. 远西政务/文化建筑群 (X[-1410..-1070, Z[80..240]]) + 远西城市公园 (Z[305..760])
  pushBuilding(wallLight, roofGrey, -1240, 148, 132, 34, 17.5, { addWindows: true, floors: 5 });
  pushBuilding(wallLight, roofGrey, -1336, 186, 38, 56, 13.8, { addWindows: true, floors: 4 });
  pushBuilding(wallLight, roofGrey, -1144, 186, 38, 56, 13.8, { addWindows: true, floors: 4 });
  greenPads.push({ item: { x: -1240, y: 0.05, z: 530, sx: 330, sy: 0.1, sz: 440 }, col: new THREE.Color(0x6c8759) });
  for (let i = 0; i < 42; i++) {
    pushPoplar(-1390 + rnd() * 300, 325 + rnd() * 410, 0.95 + rnd() * 0.4, rnd() < 0.28);
  }

  // 2i. 西南独立院落 (X[-950..-755, Z[1045..1255]])
  pushBuilding(wallLight, roofGrey, -852, 1110, 112, 26, 10.5, { addWindows: true, floors: 3 });
  pushBuilding(wallLight, roofGrey, -892, 1185, 36, 66, 9.2);
  pushBuilding(wallLight, roofGrey, -812, 1185, 36, 66, 9.2);

  // 2j. 东/东南绿洲农田拼块 & 琼铁热克村聚落 (自然低饱和绿洲色调，绝不荧光)
  const cropPalette = [0x677e4e, 0x768955, 0x89845c, 0x5c7346, 0x7e7251];
  for (let gx = 1040; gx <= 2020; gx += 130) {
    for (let gz = -220; gz <= 1220; gz += 125) {
      // Keep north-east desert scrub slightly open outside canal
      if (gz < 180 && gx < 1380) continue;
      const col = new THREE.Color(cropPalette[Math.floor(rnd() * cropPalette.length)]);
      greenPads.push({
        item: { x: gx + (rnd() - 0.5) * 12, y: 0.04, z: gz + (rnd() - 0.5) * 12, sx: 108 + rnd() * 16, sy: 0.08, sz: 102 + rnd() * 16 },
        col,
      });
      if (gz >= 380 && rnd() < 0.45) {
        // Traditional village courtyard dwellings with low mud-brick courtyard walls
        for (let k = 0; k < 3; k++) {
          const hx = gx + (rnd() - 0.5) * 62;
          const hz = gz + (rnd() - 0.5) * 58;
          if (distToCanal(hx, hz) < 22) continue;
          const hw = 16 + rnd() * 8;
          const hd = 12 + rnd() * 6;
          pushBuilding(wallMud, rnd() < 0.14 ? roofBlue : roofGrey, hx, hz, hw, hd, 4.0 + rnd() * 2.4);
          yardWalls.push({ x: hx, y: 1.0, z: hz + hd * 0.5 + 4.8, sx: hw + 4, sy: 2.0, sz: 0.45 });
        }
      }
      if (rnd() < 0.65) {
        pushPoplar(gx - 52, gz + (rnd() - 0.5) * 40, 0.9, rnd() < 0.2);
        pushPoplar(gx + 52, gz + (rnd() - 0.5) * 40, 0.85, rnd() < 0.2);
      }
    }
  }
  // 琼铁热克村六组 (campus south-east rural belt; outer village preserved, only cells inside south planned ghost are clipped)
  for (let gx = 240; gx <= 940; gx += 76) {
    for (let gz = 690; gz <= 1220; gz += 78) {
      if (gz < 760 - (gx - 220) * 0.32) continue;
      if (inProtectedZone(gx, gz, 34, 34)) continue;
      greenPads.push({
        item: { x: gx, y: 0.04, z: gz, sx: 64, sy: 0.08, sz: 62 },
        col: new THREE.Color(cropPalette[Math.floor(rnd() * cropPalette.length)]),
      });
      pushBuilding(wallMud, rnd() < 0.15 ? roofBlue : roofGrey, gx + (rnd() - 0.5) * 18, gz + (rnd() - 0.5) * 18, 16 + rnd() * 6, 12 + rnd() * 5, 4.2 + rnd() * 2.0);
      pushPoplar(gx + 26, gz - 20, 0.88, rnd() < 0.25);
    }
  }
  // Village school/committee cluster around (1580, 920)
  pushBuilding(wallLight, roofGrey, 1580, 920, 58, 18, 10.6, { addWindows: true, floors: 3 });

  // =========================================================================
  // 3. Light Tasteful Infill for 1+ Year Old Vacant/Under-Construction Plots
  //    (Low-to-mid-rise 3–6 stories, harmonious neutral facades, never overpowering campus)
  // =========================================================================

  // NW Plot A (trimmed strictly west of B10 大学生活动中心 X[-508..-410])
  greenPads.push({ item: { x: -600, y: 0.045, z: -115, sx: 152, sy: 0.09, sz: 208 }, col: new THREE.Color(0x6d845c) });
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 2; c++) {
      pushBuilding(wallLight, roofGrey, -640 + c * 78, -168 + r * 102, 54, 17, 15.8 + (c % 2) * 3.0, { addWindows: true, floors: 5 });
    }
  }
  for (let c = 0; c < 2; c++) pushPoplar(-648 + c * 92, -118, 0.9, false);

  // Mid-West Plot C (X[-1015..-760, Z[52..252]])
  greenPads.push({ item: { x: -888, y: 0.045, z: 152, sx: 245, sy: 0.09, sz: 192 }, col: new THREE.Color(0x70855f) });
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 3; c++) {
      pushBuilding(wallWarm, roofGrey, -965 + c * 78, 98 + r * 108, 50, 17, 14.5 + r * 2.8, { addWindows: true, floors: 4 + r });
    }
  }

  // Far-NW Plot B (X[-1410..-760, Z[-225..+4]])
  for (let c = 0; c < 4; c++) {
    const bx = -1325 + c * 158;
    pushBuilding(c % 2 === 0 ? wallLight : wallWarm, roofGrey, bx, -172, 92, 22, 13.5 + (c % 2) * 3.2, { addWindows: true, floors: 4 });
    pushBuilding(wallLight, roofGrey, bx, -64, 78, 20, 11.8, { addWindows: true, floors: 4 });
  }

  // SW Urban Lot D (X[-1015..-760, Z[635..755]])
  for (let c = 0; c < 3; c++) {
    pushBuilding(wallLight, roofGrey, -968 + c * 80, 696, 54, 22, 13.0, { addWindows: true, floors: 4 });
  }

  // Immediate Campus-South West Parcel (trimmed strictly west of C1-C4 X[-156..776])
  greenPads.push({ item: { x: -274, y: 0.045, z: 575, sx: 192, sy: 0.09, sz: 345 }, col: new THREE.Color(0x748862) });
  for (let r = 0; r < 3; r++) {
    for (const bx of [-318, -226]) {
      pushBuilding(wallLight, roofGrey, bx, 455 + r * 108, 62, 18, 15.2 + (r === 1 ? 3.0 : 0), { addWindows: true, floors: 5 });
    }
  }
  for (let x = -355; x <= -180; x += 42) pushPoplar(x, 385, 0.88, rnd() < 0.25);

  // NE Boulevard Frontage (X[+265..+1090, Z[-470..-295]], calm low-rise pavilions + shelterbelts)
  for (let bx = 310; bx <= 1040; bx += 142) {
    pushBuilding(bx % 2 === 0 ? wallWarm : wallLight, roofGrey, bx, -365, 68, 24, 9.2 + (bx % 3) * 1.4, { addWindows: true, floors: 3 });
    pushPoplar(bx - 52, -315, 0.9, rnd() < 0.22);
    pushPoplar(bx + 52, -315, 0.9, rnd() < 0.22);
  }

  // =========================================================================
  // 4. Commit Ultra-Lean InstancedMeshes (0 shadow cost on outer city!)
  // =========================================================================
  const unitBox = box(1, 1, 1, 0, 0, 0);
  const unitCyl = new THREE.CylinderGeometry(0.45, 0.58, 1, 6);
  const unitCrown = new THREE.DodecahedronGeometry(1, 0);
  const dummy = new THREE.Object3D();

  const buildInst = (geo: THREE.BufferGeometry, mat: THREE.Material, items: InstItem[]) => {
    if (!items.length) return;
    const im = new THREE.InstancedMesh(geo, mat, items.length);
    im.castShadow = false;
    im.receiveShadow = false;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(0, it.ry ?? 0, 0);
      dummy.scale.set(it.sx, it.sy, it.sz);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    }
    im.instanceMatrix.needsUpdate = true;
    grp.add(im);
  };

  const buildColoredInst = (geo: THREE.BufferGeometry, mat: THREE.Material, items: Array<{ item: InstItem; col: THREE.Color }>) => {
    if (!items.length) return;
    const im = new THREE.InstancedMesh(geo, mat, items.length);
    im.castShadow = false;
    im.receiveShadow = false;
    for (let i = 0; i < items.length; i++) {
      const it = items[i].item;
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(0, it.ry ?? 0, 0);
      dummy.scale.set(it.sx, it.sy, it.sz);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
      im.setColorAt(i, items[i].col);
    }
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    grp.add(im);
  };

  const wallLightMat = new THREE.MeshStandardMaterial({ color: 0xd6d8db, roughness: 0.86, metalness: 0.0 });
  const wallWarmMat = new THREE.MeshStandardMaterial({ color: 0xd8cec0, roughness: 0.88, metalness: 0.0 });
  const wallMudMat = new THREE.MeshStandardMaterial({ color: 0xc2ab8e, roughness: 0.92, metalness: 0.0 });
  const roofGreyMat = new THREE.MeshStandardMaterial({ color: 0x8e9399, roughness: 0.88, metalness: 0.05 });
  const roofBlueMat = new THREE.MeshStandardMaterial({ color: 0x3b6fa0, roughness: 0.62, metalness: 0.18 });
  const roofDarkMat = new THREE.MeshStandardMaterial({ color: 0x4c5158, roughness: 0.78, metalness: 0.12 });
  const roofGhMat = new THREE.MeshStandardMaterial({ color: 0xd8dee2, roughness: 0.42, metalness: 0.25 });
  const winBandMat = new THREE.MeshStandardMaterial({
    color: 0x364d63,
    roughness: 0.32,
    metalness: 0.35,
    emissive: new THREE.Color(0xffdfa6),
    emissiveIntensity: 0,
  });
  ctx.nightMats.push({ mat: winBandMat, night: 0.45 });
  const yardMat = new THREE.MeshStandardMaterial({ color: 0xbcb6ad, roughness: 0.90 });
  const greenPadMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b5846, roughness: 0.94 });
  const crownMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, flatShading: true });

  buildInst(unitBox, wallLightMat, wallLight);
  buildInst(unitBox, wallWarmMat, wallWarm);
  buildInst(unitBox, wallMudMat, wallMud);
  buildInst(unitBox, roofGreyMat, roofGrey);
  buildInst(unitBox, roofBlueMat, roofBlue);
  buildInst(unitBox, roofDarkMat, roofDark);
  buildInst(unitBox, roofGhMat, roofGreenhouse);
  buildInst(unitBox, winBandMat, winBands);
  buildInst(unitBox, yardMat, yardWalls);
  buildColoredInst(unitBox, greenPadMat, greenPads);
  buildInst(unitCyl, trunkMat, poplarTrunks);
  buildColoredInst(unitCrown, crownMat, poplarCrowns);

  const satRoadCanvas = document.createElement('canvas');
  satRoadCanvas.width = 128;
  satRoadCanvas.height = 128;
  const srCtx = satRoadCanvas.getContext('2d')!;
  srCtx.fillStyle = '#6c7078';
  srCtx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 650; i++) {
    const v = 96 + ((i * 37) % 28);
    srCtx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
    srCtx.fillRect((i * 73) % 128, (i * 41) % 128, 2, 2);
  }
  const satRoadTex = new THREE.CanvasTexture(satRoadCanvas);
  satRoadTex.wrapS = THREE.RepeatWrapping;
  satRoadTex.wrapT = THREE.RepeatWrapping;
  satRoadTex.repeat.set(36, 36);
  satRoadTex.colorSpace = THREE.SRGBColorSpace;
  addMergedMesh(grp, roadGeos, ctx.roadMat ?? new THREE.MeshStandardMaterial({ color: 0xffffff, map: satRoadTex, roughness: 0.90, metalness: 0.0 }), false, false);
  addMergedMesh(grp, stripeGeos, new THREE.MeshStandardMaterial({ color: 0xe6e8ec, roughness: 0.72 }), false, false);
  addMergedMesh(grp, medianGeos, new THREE.MeshStandardMaterial({ color: 0x607a4e, roughness: 0.94 }), false, false);
  const canalBankMesh = new THREE.Mesh(canalBankGeo, new THREE.MeshStandardMaterial({ color: 0x9c8b70, roughness: 0.96 }));
  canalBankMesh.receiveShadow = false;
  grp.add(canalBankMesh);
  const canalMesh = new THREE.Mesh(canalGeo, new THREE.MeshStandardMaterial({ color: 0x2e5b68, roughness: 0.36, metalness: 0.14 }));
  canalMesh.receiveShadow = false;
  grp.add(canalMesh);
  void M;
}
