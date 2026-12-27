import * as THREE from 'three';
import { canvasTex } from '../../engine/stylizedTextures';
import { attachWorldDetailPbr } from '../../engine/worldDetailPbr';
import type { StandardBuildingDef } from '../layout';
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

function createCanteenBlueLedTex(): THREE.CanvasTexture {
  return canvasTex(1024, 512, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, h);
    gr.addColorStop(0, '#1ab5ff');
    gr.addColorStop(0.55, '#0da5f0');
    gr.addColorStop(1, '#1282d6');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);

    g.fillStyle = 'rgba(255, 255, 255, 0.14)';
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(w * 0.42, 0);
    g.lineTo(w * 0.18, h);
    g.lineTo(0, h);
    g.closePath();
    g.fill();

    g.strokeStyle = 'rgba(220, 248, 255, 0.72)';
    g.lineWidth = 6;
    g.beginPath();
    g.arc(250, 270, 145, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = '#084e88';
    g.fillRect(190, 155, 118, 224);
    g.fillStyle = '#8ce2ff';
    g.fillRect(202, 175, 94, 184);

    g.fillStyle = 'rgba(240, 252, 255, 0.94)';
    g.font = 'bold 34px "KaiTi", "STKaiti", serif';
    g.textAlign = 'left';
    g.fillText('新疆工业学院', 100, 62);

    g.fillStyle = '#07365e';
    g.font = 'bold 72px "Microsoft YaHei", sans-serif';
    g.fillText('提高安全意识', 470, 232);
    g.fillText('警惕诈骗套路', 470, 336);
  });
}

function createCanteenTileTex(ch: string): THREE.CanvasTexture {
  return canvasTex(160, 160, (g) => {
    g.fillStyle = '#a83c2a';
    g.fillRect(0, 0, 160, 160);
    g.strokeStyle = '#df9a72';
    g.lineWidth = 8;
    g.strokeRect(8, 8, 144, 144);
    g.fillStyle = '#fff3de';
    g.font = 'bold 94px "KaiTi", "STKaiti", serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(ch, 80, 84);
  });
}

function createMartSignTex(): THREE.CanvasTexture {
  return canvasTex(256, 64, (g) => {
    g.fillStyle = '#185c54';
    g.fillRect(0, 0, 256, 64);
    g.fillStyle = '#f4f8f8';
    g.font = 'bold 34px "Microsoft YaHei", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('校园超市  MART', 128, 34);
  });
}

function createRampArrowTex(dirSign: -1 | 1): THREE.CanvasTexture {
  return canvasTex(256, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#f4f7fa';
    if (dirSign < 0) {
      // Point West (-X)
      g.fillRect(92, h * 0.36, 134, h * 0.28);
      g.beginPath();
      g.moveTo(24, h * 0.5);
      g.lineTo(106, h * 0.14);
      g.lineTo(106, h * 0.86);
      g.closePath();
      g.fill();
    } else {
      // Point East (+X)
      g.fillRect(30, h * 0.36, 134, h * 0.28);
      g.beginPath();
      g.moveTo(232, h * 0.5);
      g.lineTo(150, h * 0.14);
      g.lineTo(150, h * 0.86);
      g.closePath();
      g.fill();
    }
  });
}

export function buildCanteenBuilding(
  ctx: CampusContext,
  group: THREE.Object3D,
  b: StandardBuildingDef,
  P: StylePalette,
  M: SharedMaterials
) {
  // Exact 1:1 native 0_0 3DGS coordinates (ZERO legacy 162..206 hardcoding!)
  const wX0 = 190.0;
  const xSplit = 222.0; // West dining 32m | East grey kitchen 21.5m
  const eX1 = 243.5;
  const wZN = 30.8;
  const wZS = 104.0;
  const eZN = 28.5;
  const eZS = 106.5;
  const wH = 17.0; // West dining 3F main roof deck
  const eH = 17.3; // East kitchen roof deck
  const fh1 = 5.2; // Tall ground floor dining/vestibule datum

  const sandGeos: THREE.BufferGeometry[] = [];
  const greyGeos: THREE.BufferGeometry[] = [];
  const stairConcGeos: THREE.BufferGeometry[] = [];
  const drumGeos: THREE.BufferGeometry[] = [];
  const copingGeos: THREE.BufferGeometry[] = [];
  const roofGeos: THREE.BufferGeometry[] = [];
  const darkGlassGeos: THREE.BufferGeometry[] = [];
  const glowGlassGeos: THREE.BufferGeometry[] = [];
  const mullionGeos: THREE.BufferGeometry[] = [];
  const solarGeos: THREE.BufferGeometry[] = [];
  const plazaGeos: THREE.BufferGeometry[] = [];
  const grassGeos: THREE.BufferGeometry[] = [];
  const shrubGeos: THREE.BufferGeometry[] = [];
  const yellowRailGeos: THREE.BufferGeometry[] = [];
  const whiteTentGeos: THREE.BufferGeometry[] = [];
  const redSignGeos: THREE.BufferGeometry[] = [];
  const greenBoxGeos: THREE.BufferGeometry[] = [];

  // =========================================================================
  // 1. A10 East 3.5F Kitchen / Rear Service Volume (X: 222.0..243.5, Z: 28.5..106.5)
  // =========================================================================
  const eW = eX1 - xSplit; // 21.5m
  const eCx = (xSplit + eX1) / 2;
  // Main recessed core leaving south 3F exterior staircase recess X[220..240], Z[101.8..106.5]
  const eMainZS = 101.8;
  const eMainD = eMainZS - eZN;
  const eMainCz = (eZN + eMainZS) / 2;
  greyGeos.push(box(eW - 1.4, eH - 0.2, eMainD - 1.4, eCx, (eH - 0.2) / 2, eMainCz));
  greyGeos.push(box(eW, 0.8, eMainD, eCx, eH - 0.4, eMainCz));
  greyGeos.push(box(eW - 0.16, fh1, eMainD - 0.16, eCx, fh1 / 2, eMainCz));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      greyGeos.push(box(2.2, eH, 2.2, eCx + sx * (eW / 2 - 1.1), eH / 2, eMainCz + sz * (eMainD / 2 - 1.1)));
    }
  }
  addParapetRoof(eCx, eMainCz, eW, eMainD, eH, { parapet: greyGeos, roof: roofGeos, coping: copingGeos }, { parapetH: 1.3 });

  // North 4F penthouse/stair volume (X[222..243.5], Z[28.5..38.0], Y=21.5m)
  greyGeos.push(box(eW, 4.2, 9.5, eCx, eH + 2.1, 33.25));
  addParapetRoof(eCx, 33.25, eW, 9.5, 21.5, { parapet: greyGeos, roof: roofGeos, coping: copingGeos }, { parapetH: 0.65 });
  // South 4F penthouse/stair volume over open stair bay (X[223..243.5], Z[97.5..105.5], Y=21.8m)
  greyGeos.push(box(20.5, 4.5, 8.0, 233.25, eH + 2.25, 101.5));
  addParapetRoof(233.25, 101.5, 20.5, 8.0, 21.8, { parapet: greyGeos, roof: roofGeos, coping: copingGeos }, { parapetH: 0.65 });
  // Two U/C-shaped rooftop exhaust/HVAC penthouses with vent louvers & exhaust mushroom hoods
  for (const rz of [57, 84]) {
    greyGeos.push(box(8.5, 2.2, 12.0, 231.5, eH + 1.1, rz));
    copingGeos.push(box(8.8, 0.16, 12.3, 231.5, eH + 2.25, rz));
    mullionGeos.push(box(0.14, 1.05, 6.4, 235.8, eH + 1.1, rz));
    mullionGeos.push(box(0.14, 1.05, 6.4, 227.2, eH + 1.1, rz));
    for (const hz of [rz - 3.2, rz + 3.2]) {
      greyGeos.push(box(1.4, 0.72, 1.4, 231.5, eH + 2.66, hz));
      copingGeos.push(box(1.85, 0.14, 1.85, 231.5, eH + 3.06, hz));
    }
  }

  // East face 12 vertical window bays (2F & 3F) + SE loading dock canopy
  for (const [wy0, wy1] of [
    [6.6, 10.6],
    [11.8, 15.8],
  ] as const) {
    greyGeos.push(box(0.65, 1.2, eMainD - 2.0, eX1 - 0.325, wy1 + 0.6, eMainCz));
    buildRecessedWindowWall(
      { cx: eX1, cz: eMainCz + 1.5, normal: 'E', spanW: 54, y0: wy0, y1: wy1, bays: 12, recess: 0.42, pierW: 0.85 },
      { glass: glowGlassGeos, mullion: mullionGeos, piers: greyGeos }
    );
  }
  // SE low unloading canopy (X[243.5..246.0], Z[93..98]) + recessed service roll-up door
  copingGeos.push(box(2.6, 0.18, 5.2, 244.8, 3.2, 95.5));
  mullionGeos.push(box(0.16, 3.2, 0.16, 245.9, 1.6, 93.2));
  mullionGeos.push(box(0.16, 3.2, 0.16, 245.9, 1.6, 97.8));
  mullionGeos.push(box(0.18, 2.85, 3.6, 243.54, 1.45, 95.5));
  copingGeos.push(box(0.22, 0.14, 3.8, 243.54, 2.92, 95.5));

  // South stair-bay recessed corridor windows (2F & 3F) so East service wing glows softly at night
  for (const [wy0, wy1] of [
    [6.6, 10.2],
    [11.8, 15.4],
  ] as const) {
    buildRecessedWindowWall(
      { cx: 231.0, cz: eMainZS, normal: 'S', spanW: 15.5, y0: wy0, y1: wy1, bays: 4, recess: 0.34, pierW: 0.6 },
      { glass: glowGlassGeos, mullion: mullionGeos, piers: greyGeos }
    );
  }
  // North grey wall narrow vertical slit windows centered at X=232 (2F & 3F)
  for (const [wy0, wy1] of [
    [6.8, 10.8],
    [12.0, 16.0],
  ] as const) {
    buildRecessedWindowWall(
      { cx: 232, cz: eZN, normal: 'N', spanW: 1.6, y0: wy0, y1: wy1, bays: 1, recess: 0.36, mullionW: 0.1 },
      { glass: glowGlassGeos, mullion: mullionGeos }
    );
  }

  // Grand 3-story open exterior concrete switchback staircase on SOUTH side (X[220..243.5], Z[101.8..106.5])
  // Thick east shear wall pier (X[240.0..243.5]) + cantilevered beam roof with 5 exposed ribs at Y=16.8m
  greyGeos.push(box(3.5, eH, 4.7, 241.75, eH / 2, 104.15));
  greyGeos.push(box(23.5, 0.72, 4.9, 231.75, 16.9, 104.2));
  for (let bx = 221.2; bx <= 239.2; bx += 4.5) {
    stairConcGeos.push(box(0.65, 1.05, 4.7, bx, 16.05, 104.1));
  }
  // West slender support column at edge of stair recess
  greyGeos.push(box(0.8, 16.6, 0.8, 220.4, 8.3, 106.0));
  // Concrete switchback stair flights (thick 0.52m waist slab + vertical balusters!)
  const addStairFlight = (xStart: number, yStart: number, xEnd: number, yEnd: number, z: number, width: number) => {
    const dx = xEnd - xStart;
    const dy = yEnd - yStart;
    const len = Math.hypot(dx, dy);
    const ang = Math.atan2(dy, dx);
    const fl = box(len, 0.52, width);
    fl.rotateZ(ang);
    fl.translate((xStart + xEnd) / 2, (yStart + yEnd) / 2, z);
    stairConcGeos.push(fl);
    // Outer black steel handrail bar + vertical balusters anchored straight into waist slab
    const rail = box(len, 0.1, 0.08);
    rail.rotateZ(ang);
    rail.translate((xStart + xEnd) / 2, (yStart + yEnd) / 2 + 1.05, z + width / 2 - 0.1);
    mullionGeos.push(rail);
    for (let k = 0; k <= 6; k++) {
      const u = k / 6;
      const px = xStart + dx * u;
      const py = yStart + dy * u;
      mullionGeos.push(box(0.06, 1.05, 0.06, px, py + 0.55, z + width / 2 - 0.1));
    }
  };
  addStairFlight(237.2, 0.25, 223.4, 5.4, 104.9, 1.9);
  stairConcGeos.push(box(2.5, 0.44, 4.0, 222.35, 5.4, 104.0)); // 2F landing strictly inside X=220.8 column
  addStairFlight(223.4, 5.4, 237.2, 10.6, 103.0, 1.9);
  stairConcGeos.push(box(2.7, 0.44, 4.0, 238.55, 10.6, 104.0)); // 3F landing
  addStairFlight(237.2, 10.6, 223.4, 15.6, 104.9, 1.9);
  stairConcGeos.push(box(2.5, 0.44, 4.0, 222.35, 15.6, 104.0)); // upper gallery landing
  mullionGeos.push(box(2.5, 0.08, 0.08, 222.35, 6.5, 105.9));
  mullionGeos.push(box(2.5, 0.08, 0.08, 222.35, 11.7, 105.9));
  darkGlassGeos.push(box(3.2, 2.66, 0.16, 228.0, 1.33, 101.86)); // 1F rear stair bay door

  // =========================================================================
  // 2. A10 West 3F Dining Volume (Warm Sand Upper + Slate-Grey 1F Base)
  // =========================================================================
  // ---- 2A. North Bay (X: 190.0..222.0, Z: 30.8..46.0) ----
  const nbW = 32.0;
  const nbD = 15.2;
  const nbCx = 206.0;
  const nbCz = 38.4;
  // Split 1F solid base around ONE unified wide hollow North recessed portico (X[192.4..214.0], Z[30.8..34.8])
  // West closed corner pier (X[190.0..192.4]) | Back recessed wall (X[192.4..214.0], Z[34.8..46.0]) | East 1F flank (X[214.0..222.0])
  const porticoX0 = 192.4;
  const porticoX1 = 214.0;
  const porticoZBack = 34.8;
  const porticoFloorY = 0.42;
  greyGeos.push(box(porticoX0 - wX0, fh1, nbD, (wX0 + porticoX0) / 2, fh1 / 2, nbCz)); // West solid 90° corner pier
  greyGeos.push(box(porticoX1 - porticoX0, fh1, 46.0 - porticoZBack, (porticoX0 + porticoX1) / 2, fh1 / 2, (porticoZBack + 46.0) / 2)); // Back inner wall
  greyGeos.push(box(xSplit - porticoX1, fh1, nbD, (porticoX1 + xSplit) / 2, fh1 / 2, nbCz)); // East solid 1F flank
  // Raised stone-tiled floor slab spanning the entire shared portico (flush with north entry steps top y=0.42)
  plazaGeos.push(box(porticoX1 - porticoX0 + 0.04, porticoFloorY, porticoZBack - wZN + 0.04, (porticoX0 + porticoX1) / 2, porticoFloorY / 2, (wZN + porticoZBack) / 2));
  // Crisp dark-steel soffit header fascia & vertical reveal jambs framing the wide open north portico
  mullionGeos.push(box(porticoX1 - porticoX0 + 0.04, 0.18, 0.20, (porticoX0 + porticoX1) / 2, fh1 - 0.09, wZN + 0.10));
  mullionGeos.push(box(0.16, fh1 - porticoFloorY, 0.20, porticoX0 + 0.08, (fh1 + porticoFloorY) / 2, wZN + 0.10));
  mullionGeos.push(box(0.16, fh1 - porticoFloorY, 0.20, porticoX1 - 0.08, (fh1 + porticoFloorY) / 2, wZN + 0.10));
  // NW louver exhaust vents
  mullionGeos.push(box(0.18, 0.9, 1.6, wX0 - 0.04, 3.8, 32.6));
  mullionGeos.push(box(0.18, 0.9, 1.6, wX0 - 0.04, 3.8, 35.0));
  // 2F–3F recessed core + spandrels + parapet
  sandGeos.push(box(nbW - 1.4, wH - fh1 - 0.2, nbD - 1.4, nbCx, fh1 + 0.06 + (wH - fh1 - 0.2) / 2, nbCz));
  sandGeos.push(box(nbW, 0.9, nbD, nbCx, wH - 0.45, nbCz));
  sandGeos.push(box(nbW - 0.2, 1.15, nbD - 0.2, nbCx, 11.0, nbCz));
  sandGeos.push(box(1.6, wH - fh1, nbD, wX0 + 0.8, fh1 + (wH - fh1) / 2, nbCz)); // Solid west LED wall
  sandGeos.push(box(2.2, wH - fh1, 2.2, wX0 + 1.1, fh1 + (wH - fh1) / 2, wZN + 1.1));
  addParapetRoof(nbCx, nbCz, nbW, nbD, wH, { parapet: sandGeos, roof: roofGeos, coping: copingGeos }, { parapetH: 0.8 });

  // North facade: 10 vertical windows (2F & 3F)
  for (const [wy0, wy1] of [
    [6.1, 10.2],
    [11.7, 15.8],
  ] as const) {
    buildRecessedWindowWall(
      { cx: nbCx + 0.5, cz: wZN, normal: 'N', spanW: nbW - 4.4, y0: wy0, y1: wy1, bays: 10, recess: 0.44, pierW: 0.72 },
      { glass: glowGlassGeos, mullion: mullionGeos, piers: sandGeos }
    );
  }
  // West inner wall of shared portico (X=192.4, facing EAST +X): double-leaf small glass door (2.4m × 2.65m)
  const smDoorZ = 32.8;
  darkGlassGeos.push(box(0.14, 2.55, 2.28, porticoX0 + 0.08, porticoFloorY + 1.32, smDoorZ));
  mullionGeos.push(box(0.22, 0.14, 2.48, porticoX0 + 0.10, porticoFloorY + 2.64, smDoorZ));
  mullionGeos.push(box(0.22, 0.11, 2.48, porticoX0 + 0.10, porticoFloorY + 2.08, smDoorZ));
  mullionGeos.push(box(0.22, 2.66, 0.12, porticoX0 + 0.10, porticoFloorY + 1.33, smDoorZ - 1.18));
  mullionGeos.push(box(0.22, 2.66, 0.12, porticoX0 + 0.10, porticoFloorY + 1.33, smDoorZ + 1.18));
  mullionGeos.push(box(0.22, 2.56, 0.09, porticoX0 + 0.10, porticoFloorY + 1.32, smDoorZ));
  copingGeos.push(box(0.05, 0.62, 0.05, porticoX0 + 0.24, porticoFloorY + 1.12, smDoorZ - 0.18));
  copingGeos.push(box(0.05, 0.62, 0.05, porticoX0 + 0.24, porticoFloorY + 1.12, smDoorZ + 0.18));

  // South inner wall of shared portico (Z=34.8, facing NORTH -Z): ENLARGED main glazed entrance (8.4m × 3.55m, NO canopy!)
  const mainDoorX = 204.0;
  const mainDoorW = 8.4;
  const mainDoorH = 3.55;
  darkGlassGeos.push(box(mainDoorW - 0.2, mainDoorH - 0.16, 0.16, mainDoorX, porticoFloorY + mainDoorH / 2, porticoZBack - 0.09));
  mullionGeos.push(box(mainDoorW + 0.24, 0.20, 0.30, mainDoorX, porticoFloorY + mainDoorH, porticoZBack - 0.11)); // Head frame
  mullionGeos.push(box(mainDoorW + 0.08, 0.13, 0.26, mainDoorX, porticoFloorY + 2.62, porticoZBack - 0.11)); // Transom bar
  for (let bi = 0; bi <= 4; bi++) {
    const mx = mainDoorX - mainDoorW / 2 + (bi * mainDoorW) / 4;
    mullionGeos.push(box(bi === 0 || bi === 4 ? 0.20 : 0.12, mainDoorH + 0.06, 0.30, mx, porticoFloorY + mainDoorH / 2, porticoZBack - 0.11));
  }
  copingGeos.push(box(0.06, 0.88, 0.06, mainDoorX - 0.26, porticoFloorY + 1.38, porticoZBack - 0.26)); // Twin stainless pull bars
  copingGeos.push(box(0.06, 0.88, 0.06, mainDoorX + 0.26, porticoFloorY + 1.38, porticoZBack - 0.26));

  // Wide shallow 3-step north entry stairs spanning the entire open portico front (X[192.6..213.8], rise 0 -> 0.42m, NO canopy!)
  const stepW = porticoX1 - porticoX0 - 0.4;
  const stepCx = (porticoX0 + porticoX1) / 2;
  for (let st = 0; st < 3; st++) {
    stairConcGeos.push(box(stepW, 0.14 * (st + 1), 0.50, stepCx, 0.07 * (st + 1), wZN - 1.25 + st * 0.50));
  }
  stairConcGeos.push(box(0.24, 0.50, 1.56, porticoX0 + 0.10, 0.25, wZN - 0.78));
  stairConcGeos.push(box(0.24, 0.50, 1.56, porticoX1 - 0.10, 0.25, wZN - 0.78));
  ctx.collide.addSteps({
    x0: 0,
    z0: wZN - 1.50,
    axis: 'z',
    dir: 1,
    n: 3,
    rise: 0.14,
    run: 0.50,
    c0: porticoX0 + 0.25,
    c1: porticoX1 - 0.25,
    top: 'end',
    tag: '食堂北门廊宽阶',
  });
  ctx.collide.addPlatform(porticoX0, porticoX1, wZN, porticoZBack, porticoFloorY, '食堂北门廊');

  // Giant North-Bay Sky-Blue LED Screen (X=189.7, Z[33.0..44.5], Y[5.6..15.2])
  const ledTex = createCanteenBlueLedTex();
  const ledMat = new THREE.MeshStandardMaterial({
    map: ledTex,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: ledTex,
    emissiveIntensity: 0.72,
    roughness: 0.38,
  });
  ctx.nightMats.push({ mat: ledMat, night: 1.5 });
  const ledBezel = new THREE.Mesh(box(0.36, 10.1, 12.1, wX0 - 0.18, 10.4, 38.75), P.mullion);
  ledBezel.castShadow = true;
  group.add(ledBezel);
  const ledScreen = new THREE.Mesh(new THREE.PlaneGeometry(11.5, 9.6), ledMat);
  ledScreen.rotation.y = -Math.PI / 2;
  ledScreen.position.set(wX0 - 0.38, 10.4, 38.75);
  group.add(ledScreen);

  // ---- 2B. Center Recess / Vestibule & Red Drum (Z: 46.0..67.5) ----
  const cenCz = 56.75;
  const cenD = 21.5;
  // Recessed 1F grey vestibule wall at X=195.0 (27m deep back to xSplit=222)
  greyGeos.push(box(27.0, fh1, cenD, 208.5, fh1 / 2, cenCz));
  // Twin double-glass main doors centered + 3 narrow glazed sidelights each side
  darkGlassGeos.push(box(0.26, 3.3, 6.2, 194.9, 1.7, cenCz));
  mullionGeos.push(box(0.18, 3.4, 0.16, 194.82, 1.72, cenCz));
  mullionGeos.push(box(0.22, 0.12, 6.32, 194.82, 2.75, cenCz));
  copingGeos.push(box(0.06, 0.72, 0.10, 194.70, 1.22, cenCz - 0.24));
  copingGeos.push(box(0.06, 0.72, 0.10, 194.70, 1.22, cenCz + 0.24));
  for (const side of [-1, 1]) {
    for (let si = 0; si < 3; si++) {
      darkGlassGeos.push(box(0.22, 3.1, 1.25, 194.9, 1.65, cenCz + side * (4.4 + si * 1.9)));
      mullionGeos.push(box(0.18, 3.2, 0.12, 194.84, 1.65, cenCz + side * (4.4 + si * 1.9)));
    }
    // White entry planter pots flanking doors
    whiteTentGeos.push(box(1.1, 0.72, 1.1, 193.2, 0.44, cenCz + side * 4.8));
    shrubGeos.push(box(0.95, 0.85, 0.95, 193.2, 1.05, cenCz + side * 4.8));
  }
  // Continuous 1F cream fascia canopy beam (X[190.4..195.0], Y[3.9..5.5]) + drip-edge coping trim
  sandGeos.push(box(4.6, 1.6, cenD + 0.6, 192.7, 4.7, cenCz));
  copingGeos.push(box(4.78, 0.14, cenD + 0.74, 192.7, 5.56, cenCz));
  copingGeos.push(box(0.18, 0.10, cenD + 0.72, 190.38, 3.92, cenCz));
  greyGeos.push(box(27.0, 1.6, cenD, 208.5, 4.7, cenCz));
  // Rear 2F–3F cream dining volume wrapping East side of drum (X[206..222])
  sandGeos.push(box(16.0, wH - 5.5, cenD, 214.0, 5.5 + (wH - 5.5) / 2, cenCz));

  // Four embossed backlit square tiles: 榴 园 食 光
  ['榴', '园', '食', '光'].forEach((ch, ci) => {
    const tz = cenCz - 4.5 + ci * 3.0;
    const tTex = createCanteenTileTex(ch);
    const tileMat = attachWorldDetailPbr(
      new THREE.MeshStandardMaterial({
        map: tTex,
        roughness: 0.42,
        emissive: new THREE.Color(0xffb466),
        emissiveMap: tTex,
        emissiveIntensity: 0,
      }),
      { preset: 'stucco', tierGroup: 'full', worldScale: 0.90, normalStrength: 0.20, roughStrength: 0.16, albedoStrength: 0.06 }
    );
    ctx.nightMats.push({ mat: tileMat, night: 1.05 });
    const tile = new THREE.Mesh(new THREE.BoxGeometry(0.20, 1.24, 1.24), tileMat);
    tile.position.set(190.30, 4.72, tz);
    tile.castShadow = true;
    group.add(tile);
  });

  // Giant Terracotta Red Drum / Hollow Crown Ring (center (202.5, 56.8), R=11.0m exact!)
  const drumX = 202.5;
  const drumZ = 56.8;
  const drumR = 11.0;
  const drumY0 = 5.5;
  const drumDeckY = 17.2;
  const drumTopY = 20.4;
  const drumBody = new THREE.CylinderGeometry(drumR, drumR, drumDeckY - drumY0, 56);
  drumBody.translate(drumX, (drumY0 + drumDeckY) / 2, drumZ);
  drumGeos.push(drumBody);

  // Solid hollow crown parapet ring (红环, Y = 17.2..20.4m) via ExtrudeGeometry
  const crownShape = new THREE.Shape();
  crownShape.absarc(0, 0, drumR, 0, Math.PI * 2, false);
  const crownHole = new THREE.Path();
  crownHole.absarc(0, 0, drumR - 0.78, 0, Math.PI * 2, true);
  crownShape.holes.push(crownHole);
  const crownRing = new THREE.ExtrudeGeometry(crownShape, {
    depth: drumTopY - drumDeckY,
    bevelEnabled: false,
    curveSegments: 56,
  });
  crownRing.rotateX(-Math.PI / 2);
  crownRing.translate(drumX, drumDeckY, drumZ);
  drumGeos.push(crownRing);

  const ringCap = new THREE.ShapeGeometry(crownShape, 56);
  ringCap.rotateX(-Math.PI / 2);
  ringCap.translate(drumX, drumTopY + 0.02, drumZ);
  copingGeos.push(ringCap);

  // Recessed interior circular deck at Y=17.25m + brick-red north interior stair/MEP box
  const drumDeck = new THREE.CircleGeometry(drumR - 0.74, 48);
  drumDeck.rotateX(-Math.PI / 2);
  drumDeck.translate(drumX, drumDeckY + 0.05, drumZ);
  greyGeos.push(drumDeck);
  drumGeos.push(box(7.4, 3.0, 3.8, 202.0, drumDeckY + 1.5, 49.4));
  copingGeos.push(box(7.6, 0.14, 4.0, 202.0, drumDeckY + 3.06, 49.4));

  // Two tiers × 12 curved vertical slit windows around exposed West ~176° arc
  const slitGlassTrs: InstTransform[] = [];
  const slitMullTrs: InstTransform[] = [];
  const slitCount = 12;
  const angStart = Math.PI * 0.51;
  const angEnd = Math.PI * 1.49;
  for (let i = 0; i < slitCount; i++) {
    const a = angStart + (i / (slitCount - 1)) * (angEnd - angStart);
    const sx = drumX + Math.cos(a) * (drumR + 0.04);
    const sz = drumZ + Math.sin(a) * (drumR + 0.04);
    const rotY = Math.atan2(Math.cos(a), Math.sin(a));
    for (const sy of [8.75, 13.95]) {
      slitGlassTrs.push([sx, sy, sz, 0, rotY, 0, 0.92, 3.7, 0.16]);
      slitMullTrs.push([sx, sy, sz, 0, rotY, 0, 1.0, 0.14, 0.20]);
    }
  }
  group.add(instG(box(1, 1, 1, 0, 0, 0), P.nightWindowGlass, slitGlassTrs));
  group.add(instG(box(1, 1, 1, 0, 0, 0), P.mullion, slitMullTrs));

  // ---- 2C. South Bay (X: 190.5..222.0, Z: 67.5..104.0) ----
  const sbX0 = 190.5;
  const sbW = xSplit - sbX0; // 31.5m
  const sbCx = (sbX0 + xSplit) / 2;
  const sbZ0 = 67.5;
  const sbD = wZS - sbZ0; // 36.5m
  const sbCz = (sbZ0 + wZS) / 2;
  const arcadeDepth = 4.0;

  sandGeos.push(box(sbW - 1.4, wH - fh1 - 0.2, sbD - 1.4, sbCx, fh1 + 0.06 + (wH - fh1 - 0.2) / 2, sbCz));
  sandGeos.push(box(sbW, 0.95, sbD, sbCx, wH - 0.475, sbCz));
  sandGeos.push(box(sbW - 0.2, 1.0, sbD - 0.2, sbCx, fh1 + 0.56, sbCz));
  sandGeos.push(box(sbW - 0.2, 1.25, sbD - 0.2, sbCx, 11.1, sbCz));
  sandGeos.push(box(2.2, wH - fh1, 2.8, sbX0 + 1.1, fh1 + (wH - fh1) / 2, wZS - 1.4));
  sandGeos.push(box(2.0, wH - fh1, 2.2, sbX0 + 1.0, fh1 + (wH - fh1) / 2, sbZ0 + 1.1));
  addParapetRoof(sbCx, sbCz, sbW, sbD, wH, { parapet: sandGeos, roof: roofGeos, coping: copingGeos }, { parapetH: 0.82 });

  // Recessed 1F colonnade storefront wall + 6 square grey columns along X=191.4
  greyGeos.push(box(sbW - arcadeDepth, fh1, sbD, sbCx + arcadeDepth / 2, fh1 / 2, sbCz));
  buildRecessedWindowWall(
    { cx: sbX0 + arcadeDepth, cz: 82.0, normal: 'W', spanW: 25.0, y0: 0.4, y1: 3.9, bays: 8, recess: 0.28 },
    { glass: darkGlassGeos, mullion: mullionGeos }
  );
  const colTrs: InstTransform[] = [];
  for (let ci = 0; ci < 6; ci++) {
    const colZ = 70.5 + ci * 4.8;
    colTrs.push([191.4, fh1 / 2, colZ, 0, 0, 0, 0.72, fh1, 0.72]);
    // Tiny red T-sign mounted on column west face
    redSignGeos.push(box(0.08, 0.42, 0.36, 191.0, 2.6, colZ));
    ctx.collide.addAABB(191.0, 191.8, colZ - 0.38, colZ + 0.38, fh1, '食堂外廊方柱');
  }
  group.add(instG(box(1, 1, 1, 0, 0, 0), P.slateGrey, colTrs));

  // SW Corner Enclosed Convenience Store (`校园超市`, X[191.0..203.0], Z[96.0..104.0]) with crisp storefront mullions
  greyGeos.push(box(12.0, fh1, 8.0, 197.0, fh1 / 2, 100.0));
  darkGlassGeos.push(box(0.18, 3.40, 6.72, 190.91, 1.88, 100.0));
  darkGlassGeos.push(box(10.12, 3.40, 0.18, 196.8, 1.88, 104.07));
  mullionGeos.push(box(0.28, 0.14, 6.9, 190.92, 3.66, 100.0));
  mullionGeos.push(box(0.28, 0.12, 6.9, 190.92, 2.55, 100.0));
  for (const mz of [96.65, 98.85, 101.15, 103.35]) {
    mullionGeos.push(box(0.28, 3.55, 0.10, 190.92, 1.92, mz));
  }
  mullionGeos.push(box(10.3, 0.14, 0.28, 196.8, 3.66, 104.05));
  mullionGeos.push(box(10.3, 0.12, 0.28, 196.8, 2.55, 104.05));
  for (const mx of [191.7, 194.25, 196.8, 199.35, 201.9]) {
    mullionGeos.push(box(0.10, 3.55, 0.28, mx, 1.92, 104.05));
  }
  const martTex = createMartSignTex();
  const martMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({
      map: martTex,
      roughness: 0.42,
      emissive: new THREE.Color(0x98ffe2),
      emissiveMap: martTex,
      emissiveIntensity: 0,
    }),
    { preset: 'trim', tierGroup: 'full', worldScale: 0.85, normalStrength: 0.08, roughStrength: 0.16, albedoStrength: 0.0 }
  );
  ctx.nightMats.push({ mat: martMat, night: 0.95 });
  const martWest = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 1.15), martMat);
  martWest.rotation.y = -Math.PI / 2;
  martWest.position.set(190.82, 4.35, 100.0);
  group.add(martWest);
  const martSouth = new THREE.Mesh(new THREE.PlaneGeometry(9.2, 1.15), martMat);
  martSouth.position.set(196.8, 4.35, 104.14);
  group.add(martSouth);

  // West face 10 vertical windows × 2 floors (2F & 3F)
  for (const [wy0, wy1] of [
    [6.3, 10.4],
    [11.8, 15.8],
  ] as const) {
    buildRecessedWindowWall(
      { cx: sbX0, cz: sbCz, normal: 'W', spanW: sbD - 4.4, y0: wy0, y1: wy1, bays: 10, recess: 0.44, pierW: 0.78 },
      { glass: glowGlassGeos, mullion: mullionGeos, piers: sandGeos }
    );
  }
  // South face 7 vertical windows × 2 floors + black steel rear canopy door
  for (const [wy0, wy1] of [
    [6.3, 10.4],
    [11.8, 15.8],
  ] as const) {
    buildRecessedWindowWall(
      { cx: sbCx - 1.0, cz: wZS, normal: 'S', spanW: sbW - 5.4, y0: wy0, y1: wy1, bays: 7, recess: 0.44, pierW: 0.85 },
      { glass: glowGlassGeos, mullion: mullionGeos, piers: sandGeos }
    );
  }
  copingGeos.push(box(7.8, 0.22, 2.8, 211.0, 3.8, wZS + 1.4));
  for (const sx of [207.4, 214.6]) {
    const strut = box(0.08, 0.08, 2.4);
    strut.rotateX(0.45);
    strut.translate(sx, 4.35, wZS + 1.15);
    mullionGeos.push(strut);
  }
  darkGlassGeos.push(box(3.72, 2.74, 0.16, 211.0, 1.49, wZS + 0.04));
  mullionGeos.push(box(3.96, 0.14, 0.28, 211.0, 2.94, wZS + 0.07));
  mullionGeos.push(box(0.12, 2.8, 0.28, 211.0, 1.5, wZS + 0.07));

  // SE roof heat-pump / HVAC units (6 units at X[213..221], Z[97..102])
  for (let hi = 0; hi < 6; hi++) {
    const ux = 213.6 + (hi % 3) * 2.8;
    const uz = 98.2 + Math.floor(hi / 3) * 2.4;
    greyGeos.push(box(2.0, 1.8, 1.5, ux, wH + 0.9, uz));
    copingGeos.push(box(2.1, 0.14, 1.6, ux, wH + 1.85, uz));
  }
  // South-tilted solar collector arrays on North & South west roofs (rotate around origin BEFORE translating!)
  for (let si = 0; si < 6; si++) {
    const sx2 = 196 + si * 3.8;
    solarGeos.push(box(2.7, 0.14, 2.1).rotateX(0.38).translate(sx2, wH + 1.05, 38.0));
    solarGeos.push(box(2.7, 0.14, 2.1).rotateX(0.38).translate(sx2, wH + 1.05, 76.0));
    solarGeos.push(box(2.7, 0.14, 2.1).rotateX(0.38).translate(sx2, wH + 1.05, 86.0));
  }

  // =========================================================================
  // 3. Independent East Neighbor `A11 锅炉房` (X: 255.0..271.0, Z: 27.5..85.5)
  //    + Enclosed 11.5m Alley (X: 243.5..255.0) + South Equipment Yard (Z: 85.5..105.5)
  // =========================================================================
  // North 1F low wing (Z: 27.5..51.5, h = 5.7m)
  greyGeos.push(box(15.6, 5.5, 24.0, 263.0, 2.75, 39.5));
  addParapetRoof(263.0, 39.5, 16.0, 24.0, 5.7, { parapet: greyGeos, roof: roofGeos, coping: copingGeos }, { parapetH: 0.45 });
  // South 2F taller boiler hall (Z: 51.5..85.5, h = 8.5m) + twin rooftop exhaust stacks
  greyGeos.push(box(15.8, 8.3, 34.0, 263.0, 4.15, 68.5));
  addParapetRoof(263.0, 68.5, 16.0, 34.0, 8.5, { parapet: greyGeos, roof: roofGeos, coping: copingGeos }, { parapetH: 0.55 });
  for (const sz of [61.0, 74.0]) {
    greyGeos.push(new THREE.CylinderGeometry(0.55, 0.62, 2.6, 12).translate(263.0, 9.9, sz));
    copingGeos.push(new THREE.CylinderGeometry(0.76, 0.76, 0.16, 12).translate(263.0, 11.26, sz));
  }
  // Raised west parapet strip along X[255..257]
  greyGeos.push(box(1.8, 0.9, 34.0, 255.9, 9.15, 68.5));
  // East narrow vertical window rows on A11
  buildRecessedWindowWall(
    { cx: 271.0, cz: 39.5, normal: 'E', spanW: 18.0, y0: 1.5, y1: 4.5, bays: 5, recess: 0.28, pierW: 0.8 },
    { glass: glowGlassGeos, mullion: mullionGeos, piers: greyGeos }
  );
  for (const [wy0, wy1] of [
    [1.6, 4.2],
    [5.0, 7.6],
  ] as const) {
    buildRecessedWindowWall(
      { cx: 271.0, cz: 68.5, normal: 'E', spanW: 26.0, y0: wy0, y1: wy1, bays: 7, recess: 0.28, pierW: 0.8 },
      { glass: glowGlassGeos, mullion: mullionGeos, piers: greyGeos }
    );
  }
  // Alley north wall (3.8m) + taller 5.4m south & east service-yard enclosing walls
  // East N-S wall (X=270.85, Z[85.5..105.5]) features a carved walkable doorway (Z[96.4..101.6], y=0..3.3m) with continuous suspended wall above!
  greyGeos.push(box(12.2, 3.8, 0.55, 249.25, 1.9, 27.6));
  greyGeos.push(box(27.8, 5.4, 0.55, 257.4, 2.7, 105.4));
  copingGeos.push(box(28.0, 0.16, 0.72, 257.4, 5.46, 105.4));
  // East N-S wall north pier (Z[85.5..94.2]) + south pier (Z[99.4..105.5]) + suspended lintel wall (Z[94.2..99.4], y=3.3..5.4m)
  // Positioned cleanly north of the 6-post cyan canopy (Z[101.0..104.0]) with zero overlap!
  greyGeos.push(box(0.55, 5.4, 8.7, 270.85, 2.7, 89.85));
  greyGeos.push(box(0.55, 5.4, 6.1, 270.85, 2.7, 102.45));
  greyGeos.push(box(0.55, 2.1, 5.2, 270.85, 4.35, 96.8));
  copingGeos.push(box(0.72, 0.16, 20.2, 270.85, 5.46, 95.5));
  // Dark steel doorway reveal frame, deep soffit trim & threshold slab on the suspended East wall portal
  mullionGeos.push(box(0.68, 0.16, 5.32, 270.85, 3.24, 96.8));
  mullionGeos.push(box(0.68, 3.30, 0.16, 270.85, 1.65, 94.22));
  mullionGeos.push(box(0.68, 3.30, 0.16, 270.85, 1.65, 99.38));
  stairConcGeos.push(box(1.15, 0.12, 5.2, 270.85, 0.06, 96.8));
  // Small guard/utility box inside north alley wall
  greyGeos.push(box(7.8, 3.4, 3.2, 249.2, 1.7, 30.6));
  // Open paved alley floor (yTop=0.10)
  plazaGeos.push(box(12.0, 0.1, 77.6, 249.25, 0.05, 66.5));
  plazaGeos.push(box(16.0, 0.1, 20.0, 263.0, 0.05, 95.5));

  // East cyan-blue glass shed / canopy (X: 273.5..286.0, Z: 101.0..104.0, h=3.5m)
  const iceGlassMat = new THREE.MeshStandardMaterial({
    color: 0x4b94ba,
    roughness: 0.08,
    metalness: 0.16,
    envMapIntensity: 1.05,
    transparent: true,
    opacity: 0.56,
    side: THREE.DoubleSide,
  });
  ctx.realMat?.registerReflective(iceGlassMat, 1.05);
  for (const sx of [274.2, 279.8, 285.3]) {
    mullionGeos.push(box(0.18, 3.4, 0.18, sx, 1.7, 101.3));
    mullionGeos.push(box(0.18, 3.4, 0.18, sx, 1.7, 103.7));
  }
  const eastShedRoof = new THREE.Mesh(box(12.6, 0.12, 3.2, 279.75, 3.5, 102.5), iceGlassMat);
  group.add(eastShedRoof);
  mullionGeos.push(box(12.8, 0.14, 0.16, 279.75, 3.45, 101.0));
  mullionGeos.push(box(12.8, 0.14, 0.16, 279.75, 3.45, 104.0));

  // =========================================================================
  // 4. South Underground Garage Ramp (100% 0_0 DSM exact: EAST HIGH -> WEST LOW!)
  //    Main straight bay: X[241.0..272.5], Z[114.0..119.0] + NW curved portal X[236.5..241.0]
  // =========================================================================
  const rXLow = 241.0;
  const rXHigh = 272.5;
  const rLen = rXHigh - rXLow; // 31.5m
  const rMidX = (rXLow + rXHigh) / 2;
  const rCz = 116.5;
  const rW = 5.0; // Z[114.0..119.0]

  // Ground-level East approach driveway linking East Ring Road (X=298) flush into X=272.5!
  const apprMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({ color: 0x4b515a, roughness: 0.86, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
    { preset: 'paver', tierGroup: 'core', worldScale: 0.40, normalStrength: 0.34, roughStrength: 0.24, albedoStrength: 0.12 }
  );
  const approachMesh = new THREE.Mesh(box(20.5, 0.16, 7.2, 282.5, 0.08, rCz), apprMat);
  approachMesh.receiveShadow = true;
  group.add(approachMesh);

  // Sloped asphalt ramp slab descending visibly inside cut-out campus pad: EAST (+0.14) -> WEST (-0.68)
  const deckAng = Math.atan2(0.82, rLen);
  const rampFloorGeo = box(rLen + 0.6, 0.22, rW);
  rampFloorGeo.rotateZ(deckAng);
  rampFloorGeo.translate(rMidX, -0.38, rCz);
  const rampFloor = new THREE.Mesh(rampFloorGeo, apprMat);
  rampFloor.receiveShadow = true;
  group.add(rampFloor);

  // Continuous double yellow centerline along flat East approach driveway & down the sunken ramp
  const yCenterMat = new THREE.MeshBasicMaterial({ color: 0xf2c038, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
  const yDashGeos: THREE.BufferGeometry[] = [];
  yDashGeos.push(box(19.5, 0.03, 0.16, 282.2, 0.19, rCz - 0.16));
  yDashGeos.push(box(19.5, 0.03, 0.16, 282.2, 0.19, rCz + 0.16));
  yDashGeos.push(box(rLen, 0.03, 0.16).rotateZ(deckAng).translate(rMidX, -0.22, rCz - 0.16));
  yDashGeos.push(box(rLen, 0.03, 0.16).rotateZ(deckAng).translate(rMidX, -0.22, rCz + 0.16));
  addMergedMesh(group, yDashGeos, yCenterMat, false, false);

  const inArrowMat = new THREE.MeshBasicMaterial({ map: createRampArrowTex(-1), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
  const outArrowMat = new THREE.MeshBasicMaterial({ map: createRampArrowTex(1), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
  // Bidirectional white arrows on flat East driveway apron (North lane IN <- W | South lane OUT -> E)
  for (const ax of [276.5, 284.5]) {
    const fIn = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 1.4), inArrowMat);
    fIn.rotation.x = -Math.PI / 2;
    fIn.position.set(ax, 0.20, rCz - 1.35);
    group.add(fIn);
    const fOut = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 1.4), outArrowMat);
    fOut.rotation.x = -Math.PI / 2;
    fOut.position.set(ax, 0.20, rCz + 1.35);
    group.add(fOut);
  }
  for (const ax of [266.0, 256.0, 246.0]) {
    const u = (ax - rXLow) / rLen;
    const ay = -0.68 + u * 0.82 + 0.17;
    const aIn = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.4), inArrowMat);
    aIn.rotation.x = -Math.PI / 2;
    aIn.rotation.y = deckAng;
    aIn.position.set(ax, ay, rCz - 1.25);
    group.add(aIn);
    const aOut = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.4), outArrowMat);
    aOut.rotation.x = -Math.PI / 2;
    aOut.rotation.y = deckAng;
    aOut.position.set(ax, ay, rCz + 1.25);
    group.add(aOut);
  }

  // Solid concrete side retaining walls flanking the sunken ramp (low crest Y=0.82m above grade)
  stairConcGeos.push(box(rLen + 0.4, 3.8, 0.42, rMidX, -1.08, rCz - rW / 2 - 0.21));
  stairConcGeos.push(box(rLen + 0.4, 3.8, 0.42, rMidX, -1.08, rCz + rW / 2 + 0.21));
  // Concrete headwall portal frame at WEST underground mouth (strictly flush <= 1.7m, zero protruding black box!)
  stairConcGeos.push(box(1.1, 2.2, rW + 1.2, 240.5, 0.72, rCz));
  const darkRecessMat = new THREE.MeshBasicMaterial({ color: 0x161b24 });
  group.add(new THREE.Mesh(box(0.2, 2.0, rW - 0.3, 241.06, -0.45, rCz), darkRecessMat));

  // Single continuous translucent ice-blue sloping glass canopy: Y=+4.60m HIGH at EAST -> Y=+1.65m LOW at WEST!
  const canopySteps = 11;
  const cLowY = 1.65;
  const cHighY = 4.60;
  const canopyAng = Math.atan2(cHighY - cLowY, rLen);
  const cMidY = (cLowY + cHighY) / 2;
  const canopyRoofGeo = box(rLen + 0.8, 0.14, rW + 0.96);
  canopyRoofGeo.rotateZ(canopyAng);
  canopyRoofGeo.translate(rMidX, cMidY, rCz);
  const canopyRoofMesh = new THREE.Mesh(canopyRoofGeo, iceGlassMat);
  canopyRoofMesh.castShadow = false;
  group.add(canopyRoofMesh);

  for (let i = 0; i <= canopySteps; i++) {
    const u = i / canopySteps;
    const fx = rXLow + u * rLen;
    const fy = cLowY + u * (cHighY - cLowY);
    mullionGeos.push(box(0.18, Math.max(0.8, fy - 0.72), 0.18, fx, 0.72 + (fy - 0.72) / 2, rCz - rW / 2 - 0.21));
    mullionGeos.push(box(0.18, Math.max(0.8, fy - 0.72), 0.18, fx, 0.72 + (fy - 0.72) / 2, rCz + rW / 2 + 0.21));
    mullionGeos.push(box(0.22, 0.22, rW + 1.0, fx, fy - 0.08, rCz));
  }
  // Clear entrance lintel height-bar frame at EAST ground mouth (X=272.5, Y=4.52m)
  copingGeos.push(box(0.36, 0.38, rW + 1.0, 272.5, 4.52, rCz));

  // =========================================================================
  // 5. West Striped Plaza, Ornamental Planters, Yellow-Fenced Transformer & 6 South Tents
  // =========================================================================
  // Striped grey stone west plaza (X[146.5..190.0], Z[24.0..112.0], yTop=0.10)
  plazaGeos.push(box(43.5, 0.1, 88.0, 168.25, 0.05, 68.0));
  for (let sz = 30; sz <= 104; sz += 12) {
    greyGeos.push(box(41.0, 0.02, 1.1, 168.2, 0.105, sz));
  }
  // Ornamental geometric lawns in front of plaza (subtle ambient green tint keeps them from turning black at night)
  grassGeos.push(box(12.0, 0.2, 14.0, 176.5, 0.10, 38.0));
  grassGeos.push(box(12.0, 0.2, 18.0, 176.5, 0.10, 79.0));
  shrubGeos.push(box(10.0, 0.52, 11.5, 176.5, 0.36, 38.0));
  shrubGeos.push(box(10.0, 0.52, 15.5, 176.5, 0.36, 79.0));
  // Subtle night ground-bounce fill on turf & plaza hedges so west planters stay deep olive instead of pitch black
  const plazaTurfMat = P.turfGreen.clone();
  plazaTurfMat.emissive = new THREE.Color(0x1f3a18);
  plazaTurfMat.emissiveIntensity = 0;
  ctx.nightMats.push({ mat: plazaTurfMat, night: 0.85 });
  const plazaHedgeMat = P.hedgeGreen.clone();
  plazaHedgeMat.emissive = new THREE.Color(0x173012);
  plazaHedgeMat.emissiveIntensity = 0;
  ctx.nightMats.push({ mat: plazaHedgeMat, night: 0.85 });
  // Real yellow-fenced green electrical transformer box (X[173..177], Z[47..51])
  greenBoxGeos.push(box(2.4, 2.0, 2.4, 175.0, 1.1, 49.0));
  for (const [fx, fz, fw, fd] of [
    [175.0, 47.0, 4.0, 0.12],
    [175.0, 51.0, 4.0, 0.12],
    [173.0, 49.0, 0.12, 4.0],
    [177.0, 49.0, 0.12, 4.0],
  ] as const) {
    yellowRailGeos.push(box(fw, 0.1, fd, fx, 1.1, fz));
    yellowRailGeos.push(box(fw, 0.1, fd, fx, 0.6, fz));
  }
  for (const [px, pz] of [
    [173, 47],
    [177, 47],
    [173, 51],
    [177, 51],
  ] as const) {
    yellowRailGeos.push(box(0.14, 1.2, 0.14, px, 0.6, pz));
  }
  // North paved walkway + south garden walkway (yTop=0.10)
  plazaGeos.push(box(86.0, 0.1, 10.5, 230.0, 0.05, 23.0));
  plazaGeos.push(box(54.0, 0.1, 7.5, 217.0, 0.05, 108.5));

  // 6 Cream Peak-Roofed Camping Tents in South Garden (X=198..220.5, Z=114.2)
  for (let ti = 0; ti < 6; ti++) {
    const tx = 198.0 + ti * 4.5;
    const tz = 114.2;
    const roof = new THREE.ConeGeometry(2.05, 1.35, 4);
    roof.rotateY(Math.PI / 4);
    roof.translate(tx, 2.38, tz);
    whiteTentGeos.push(roof);
    for (const [ox, oz] of [
      [-1.3, -1.3],
      [1.3, -1.3],
      [-1.3, 1.3],
      [1.3, 1.3],
    ] as const) {
      mullionGeos.push(box(0.08, 1.85, 0.08, tx + ox, 0.925, tz + oz));
    }
  }

  // Merge all static batches cleanly
  const sandMesh = addMergedMesh(group, sandGeos, P.warmSand, true)!;
  addMergedMesh(group, greyGeos, P.slateGrey, true);
  addMergedMesh(group, stairConcGeos, P.lightGranite, true);
  addMergedMesh(group, drumGeos, P.terracotta, true);
  addMergedMesh(group, copingGeos, P.metalCoping, true);
  addMergedMesh(group, roofGeos, P.roofMembrane, true);
  addMergedMesh(group, darkGlassGeos, P.darkGlass, false);
  addMergedMesh(group, glowGlassGeos, P.nightWindowGlass, false);
  addMergedMesh(group, mullionGeos, P.mullion, false);
  addMergedMesh(group, solarGeos, M.solar, true);
  addMergedMesh(group, plazaGeos, P.plazaStone, false);
  addMergedMesh(group, grassGeos, plazaTurfMat, false);
  addMergedMesh(group, shrubGeos, plazaHedgeMat, true);
  addMergedMesh(
    group,
    yellowRailGeos,
    attachWorldDetailPbr(
      new THREE.MeshStandardMaterial({ color: 0xe6b822, roughness: 0.45 }),
      { preset: 'trim', tierGroup: 'full', worldScale: 0.80, normalStrength: 0.10, roughStrength: 0.18, albedoStrength: 0.0 }
    ),
    true
  );
  addMergedMesh(group, whiteTentGeos, P.whiteConcrete, true);
  addMergedMesh(group, redSignGeos, P.crimsonSign, false);
  addMergedMesh(
    group,
    greenBoxGeos,
    attachWorldDetailPbr(
      new THREE.MeshStandardMaterial({ color: 0x2d6b47, roughness: 0.6 }),
      { preset: 'trim', tierGroup: 'full', worldScale: 0.72, normalStrength: 0.14, roughStrength: 0.22, albedoStrength: 0.06 }
    ),
    true
  );

  group.add(buildContactAOApron(53.5, 78.0, 1.2, 216.75, 67.5, P.aoSkirt, 0.035));
  group.add(buildContactAOApron(16.0, 58.0, 1.0, 263.0, 56.5, P.aoSkirt, 0.035));

  // Precise colliders & blockers (leave recessed West colonnade open!)
  ctx.collide.addAABB(xSplit, eX1, eZN, eZS, eH, `${b.name}东区`);
  // Split North Bay collider around unified wide recessed portico (X[192.4..214.0], Z[30.8..34.8])
  ctx.collide.addAABB(wX0, porticoX0, wZN, 46.0, wH, `${b.name}北翼西墙`);
  ctx.collide.addAABB(porticoX0, porticoX1, porticoZBack, 46.0, wH, `${b.name}北翼门廊后`);
  ctx.collide.addAABB(porticoX1, xSplit, wZN, 46.0, wH, `${b.name}北翼东段`);
  ctx.collide.addAABB(194.5, xSplit, 46.0, 67.5, wH, `${b.name}门厅`);
  ctx.collide.addAABB(194.5, xSplit, 67.5, wZS, wH, `${b.name}南翼`);
  ctx.collide.addAABB(191.0, 203.0, 96.0, wZS, fh1, '食堂校园超市');
  ctx.collide.addAABB(255.0, 271.0, 27.5, 85.5, 8.5, 'A11锅炉房');
  // Service yard perimeter walls only (leave East doorway Z[94.4..99.2] open to walk through!)
  ctx.collide.addAABB(243.5, 271.2, 105.1, 105.7, 5.4, 'A11设备院南墙');
  ctx.collide.addAABB(270.55, 271.15, 85.5, 94.2, 5.4, 'A11设备院东墙北');
  ctx.collide.addAABB(270.55, 271.15, 99.4, 105.5, 5.4, 'A11设备院东墙南');
  ctx.collide.addAABB(236.5, 272.5, 111.0, 119.0, 4.4, '食堂地下车库坡道');

  ctx.blockers.push({ minX: 255.0, maxX: 271.0, minZ: 27.5, maxZ: 105.5, h: 8.5 });
  ctx.blockers.push({ minX: 243.5, maxX: 255.0, minZ: 27.5, maxZ: 105.5, h: 3.8 });
  ctx.blockers.push({ minX: 236.5, maxX: 272.5, minZ: 111.0, maxZ: 119.0, h: 4.4 });
  ctx.blockers.push({ minX: 196.0, maxX: 223.0, minZ: 112.0, maxZ: 117.0, h: 3.0 });

  ctx.labels.push({ name: 'A11 锅炉房', x: 263.0, y: 11.5, z: 56.5 });

  registerBuilding(
    ctx,
    group,
    sandMesh,
    {
      name: b.name,
      tag: '3F · 校园主餐厅',
      desc: '校园主餐厅，西侧红鼓与 LED 大屏，南侧三层敞开式室外大楼梯与地下车库坡道。',
    },
    b.x,
    b.z,
    b.w,
    b.d,
    drumTopY,
    drumTopY + 3.0,
    true
  );
}
