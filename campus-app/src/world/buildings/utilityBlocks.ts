import * as THREE from 'three';
import { canvasTex } from '../../engine/stylizedTextures';
import { attachWorldDetailPbr } from '../../engine/worldDetailPbr';
import type { CampusContext } from '../types';
import {
  addMergedMesh,
  addParapetRoof,
  addRoofMepPack,
  box,
  buildContactAOApron,
  buildRecessedWindowWall,
  registerBuilding,
  type StylePalette,
} from './architecturalKit';
import type { SharedMaterials } from '../buildings';
import { getRealisticCourtAssets, pushRealisticHoop } from './courtFixtures';

/**
 * Native 1:1 0_0 3DGS-exact utility & security buildings:
 * - `B7 后勤楼`: inverted-L 3F white roof (N bar X[-312.6..-257.7], Z[246.7..262.7]; E wing X[-273.1..-257.9], Z[260.1..274.3])
 * - `学校派出所`: L-shape white compound (N wing X[970.7..1022.6], Z[-205.5..-191.1]; W wing X[971.4..981.7], Z[-188.8..-145.5]) + east parked cars + south blue court
 * - `A14 北校门2`: single authoritative gatehouse at Z=-204 (duplicate removed from buildings.ts)
 */
export function buildUtilityBlocks(
  ctx: CampusContext,
  rootGroup: THREE.Group,
  P: StylePalette,
  _M: SharedMaterials,
  makeGroup?: (id: string) => THREE.Group
) {
  // ---- 1. B7 后勤楼 (0_0 exact inverted-L 3F white roof, h = 11.4m) ----
  {
    const group = makeGroup ? makeGroup('B7') : rootGroup;
    const whiteGeos: THREE.BufferGeometry[] = [];
    const slateGeos: THREE.BufferGeometry[] = [];
    const plinthGeos: THREE.BufferGeometry[] = [];
    const glassGeos: THREE.BufferGeometry[] = [];
    const mullionGeos: THREE.BufferGeometry[] = [];
    const copingGeos: THREE.BufferGeometry[] = [];
    const roofGeos: THREE.BufferGeometry[] = [];
    const mepGeos: THREE.BufferGeometry[] = [];
    const louverGeos: THREE.BufferGeometry[] = [];
    const plazaGeos: THREE.BufferGeometry[] = [];
    const steelGeos: THREE.BufferGeometry[] = [];
    const h = 11.4;
    const fh = 3.8;
    const pushAcUnit = (
      ax: number,
      ay: number,
      az: number,
      normal: 'N' | 'S' | 'E' | 'W'
    ) => {
      const horiz = normal === 'N' || normal === 'S';
      const sg = normal === 'S' || normal === 'E' ? 1 : -1;
      const pushLocal = (
        arr: THREE.BufferGeometry[],
        g: THREE.BufferGeometry,
        lu: number,
        ly: number,
        ln: number
      ) => {
        if (!horiz) {
          g.rotateY(normal === 'E' ? Math.PI / 2 : -Math.PI / 2);
          g.translate(ax + sg * ln, ay + ly, az + lu);
        } else {
          if (normal === 'N') g.rotateY(Math.PI);
          g.translate(ax + lu, ay + ly, az + sg * ln);
        }
        arr.push(g);
      };
      // Powder-coated outer casing + raised front frame lip + right-side valve service cover
      pushLocal(whiteGeos, box(0.96, 0.70, 0.42), 0, 0, 0);
      pushLocal(copingGeos, box(0.98, 0.04, 0.44), 0, 0.36, 0);
      pushLocal(mepGeos, box(0.24, 0.62, 0.04), 0.33, 0, 0.215);
      // Recessed circular fan shroud + outer dark ring + 3 horizontal safety louver bars + center hub
      pushLocal(louverGeos, new THREE.CylinderGeometry(0.24, 0.24, 0.04, 14).rotateX(Math.PI / 2), -0.11, 0.01, 0.205);
      for (const ly of [-0.11, 0.01, 0.13]) {
        pushLocal(mepGeos, box(0.46, 0.026, 0.025), -0.11, ly, 0.232);
      }
      pushLocal(steelGeos, new THREE.CylinderGeometry(0.06, 0.06, 0.03, 10).rotateX(Math.PI / 2), -0.11, 0.01, 0.235);
      // Twin L-shaped bottom steel wall-mounting brackets anchored deep into masonry core
      for (const bu of [-0.34, 0.34]) {
        pushLocal(copingGeos, box(0.055, 0.045, 0.68), bu, -0.37, -0.12);
        pushLocal(copingGeos, box(0.07, 0.26, 0.04), bu, -0.49, -0.22);
      }
      // Slim vertical insulated refrigerant conduit pipe dropping & returning into wall
      pushLocal(whiteGeos, new THREE.CylinderGeometry(0.032, 0.032, 0.56, 8), 0.48, -0.22, -0.02);
      pushLocal(whiteGeos, box(0.06, 0.06, 0.46), 0.48, -0.50, -0.22);
      pushLocal(copingGeos, box(0.09, 0.05, 0.09), 0.48, -0.18, -0.02);
    };
    const pushOfficeWindowTrim = (opts: {
      cx: number;
      cz: number;
      normal: 'N' | 'S' | 'E' | 'W';
      spanW: number;
      y0: number;
      y1: number;
      bays: number;
      recess?: number;
      pierW?: number;
    }) => {
      const horiz = opts.normal === 'N' || opts.normal === 'S';
      const sg = opts.normal === 'S' || opts.normal === 'E' ? 1 : -1;
      const rec = opts.recess ?? 0.38;
      const step = opts.spanW / opts.bays;
      const hWin = opts.y1 - opts.y0;
      const yTransom = opts.y0 + hWin * 0.68;
      const offGlass = -sg * (rec - 0.11);
      const offSill = sg * 0.04;
      const addOriented = (arr: THREE.BufferGeometry[], u: number, y: number, off: number, wA: number, hh: number, dN: number) => {
        if (horiz) arr.push(box(wA, hh, dN, opts.cx + u, y, opts.cz + off));
        else arr.push(box(dN, hh, wA, opts.cx + off, y, opts.cz + u));
      };
      // Continuous projecting anodized-aluminum drip sill across window run
      addOriented(mepGeos, 0, opts.y0 - 0.02, offSill, opts.spanW + 0.14, 0.07, 0.22);
      for (let i = 0; i < opts.bays; i++) {
        const uMid = -opts.spanW / 2 + (i + 0.5) * step;
        const innerW = Math.max(0.6, step - (opts.pierW ?? 0.7));
        // Horizontal transom bar + center vertical mullion dividing each bay into 2x2 office panes
        addOriented(mepGeos, uMid, yTransom, offGlass, innerW, 0.075, 0.10);
        addOriented(mepGeos, uMid, (opts.y0 + opts.y1) * 0.5, offGlass, 0.065, hWin - 0.08, 0.10);
      }
    };
    const utilMepMat = attachWorldDetailPbr(
      new THREE.MeshStandardMaterial({ color: 0x9fa8b2, roughness: 0.56, metalness: 0.34 }),
      { preset: 'trim', tierGroup: 'full', worldScale: 0.72, normalStrength: 0.16, roughStrength: 0.22, albedoStrength: 0.08 }
    );
    const utilLouverMat = attachWorldDetailPbr(
      new THREE.MeshStandardMaterial({ color: 0x5c6875, roughness: 0.48, metalness: 0.42 }),
      { preset: 'trim', tierGroup: 'full', worldScale: 0.85, normalStrength: 0.22, roughStrength: 0.22, albedoStrength: 0.08 }
    );
    const utilSteelMat = new THREE.MeshStandardMaterial({ color: 0xd0d6de, metalness: 0.8, roughness: 0.25 });

    // North E-W bar: x ∈ [-312.2, -257.8] (54.4m), z ∈ [246.8, 262.6] (15.8m)
    const nbW = 54.4;
    const nbD = 15.8;
    const nbCx = -285.0;
    const nbCz = 254.7;
    const nb = new THREE.Mesh(box(nbW - 1.0, h - 0.2, nbD - 1.0, nbCx, (h - 0.2) / 2, nbCz), P.whitePanel);
    nb.castShadow = true;
    nb.receiveShadow = true;
    group.add(nb);
    slateGeos.push(box(nbW + 0.1, 0.55, nbD + 0.1, nbCx, 0.275, nbCz));
    plinthGeos.push(box(nbW + 0.22, 0.38, nbD + 0.22, nbCx, 0.19, nbCz));
    whiteGeos.push(box(nbW, 0.78, nbD, nbCx, h - 0.39, nbCz));
    addParapetRoof(nbCx, nbCz, nbW, nbD, h, { parapet: whiteGeos, roof: roofGeos, coping: copingGeos }, { parapetH: 0.72 });
    addRoofMepPack(-294, nbCz, 28, 12, h + 0.14, { body: mepGeos, frame: copingGeos });
    // NE raised stairhead penthouse (0_0 exact X[-273.1..-257.8], Z[246.6..253.5]) + rooftop exhaust vent cowls
    whiteGeos.push(box(15.3, 2.4, 6.9, -265.45, h + 1.2, 250.05));
    addParapetRoof(-265.45, 250.05, 15.3, 6.9, h + 2.4, { parapet: whiteGeos, roof: roofGeos, coping: copingGeos }, { parapetH: 0.45 });
    for (const vx of [-269.0, -262.0]) {
      mepGeos.push(box(1.1, 0.65, 1.1, vx, h + 2.86, 250.05));
      copingGeos.push(box(1.42, 0.14, 1.42, vx, h + 3.24, 250.05));
    }
    // South entry porch canopy (0_0 exact X[-286.5..-280.0], Z[262.5..264.8]) + recessed glazed double doors & steps
    whiteGeos.push(box(6.5, 0.36, 2.3, -283.25, 3.6, 263.65));
    copingGeos.push(box(6.7, 0.12, 2.45, -283.25, 3.84, 263.65));
    slateGeos.push(box(5.8, 0.06, 1.9, -283.25, 3.39, 263.55));
    whiteGeos.push(box(0.32, 3.6, 0.32, -286.2, 1.8, 264.55));
    whiteGeos.push(box(0.32, 3.6, 0.32, -280.3, 1.8, 264.55));
    plinthGeos.push(box(0.50, 0.28, 0.50, -286.2, 0.14, 264.55));
    plinthGeos.push(box(0.50, 0.28, 0.50, -280.3, 0.14, 264.55));
    slateGeos.push(box(4.2, 2.95, 0.24, -283.25, 1.48, 262.52));
    glassGeos.push(box(2.9, 2.65, 0.12, -283.25, 1.48, 262.64));
    mullionGeos.push(box(3.06, 0.14, 0.18, -283.25, 2.82, 262.66));
    mullionGeos.push(box(0.12, 2.65, 0.18, -283.25, 1.48, 262.66));
    steelGeos.push(box(0.06, 0.65, 0.08, -283.48, 1.22, 262.74));
    steelGeos.push(box(0.06, 0.65, 0.08, -283.02, 1.22, 262.74));
    plinthGeos.push(box(5.4, 0.28, 0.9, -283.25, 0.14, 263.0));
    plinthGeos.push(box(5.9, 0.16, 0.9, -283.25, 0.08, 263.85));
    // Exterior AC outdoor units with fan shroud grilles, louvers, L-brackets & refrigerant conduit pipes
    for (const ax of [-306.5, -292.0, -276.0]) {
      pushAcUnit(ax, 4.35, 246.44, 'N');
      pushAcUnit(ax, 4.35, 262.96, 'S');
    }

    // East N-S wing: x ∈ [-273.1, -257.9] (15.2m), z ∈ [262.7, 274.3] (11.6m)
    const ewW = 15.2;
    const ewD = 11.6;
    const ewCx = -265.5;
    const ewCz = 268.5;
    whiteGeos.push(box(ewW - 1.6, h - 0.2, ewD - 1.4, ewCx, (h - 0.2) / 2, ewCz));
    slateGeos.push(box(ewW + 0.1, 0.55, ewD + 0.1, ewCx, 0.275, ewCz));
    plinthGeos.push(box(ewW + 0.22, 0.38, ewD + 0.22, ewCx, 0.19, ewCz));
    whiteGeos.push(box(ewW, 0.78, ewD, ewCx, h - 0.39, ewCz));
    addParapetRoof(ewCx, ewCz, ewW, ewD, h, { parapet: whiteGeos, roof: roofGeos, coping: copingGeos }, { parapetH: 0.72 });

    for (let fl = 0; fl < 3; fl++) {
      const y0 = fl * fh + (fl === 0 ? 0.55 : 0.78);
      const y1 = (fl + 1) * fh - 0.55;
      const b7Runs: Array<Parameters<typeof pushOfficeWindowTrim>[0]> = [
        { cx: nbCx, cz: 246.8, normal: 'N', spanW: 48, y0, y1, bays: 11, recess: 0.38, pierW: 0.7 },
        { cx: -293, cz: 262.6, normal: 'S', spanW: 34, y0, y1, bays: 8, recess: 0.38, pierW: 0.7 },
        { cx: -257.8, cz: 260.5, normal: 'E', spanW: 24, y0, y1, bays: 6, recess: 0.38, pierW: 0.7 },
        { cx: -312.2, cz: nbCz, normal: 'W', spanW: 13.0, y0, y1, bays: 3, recess: 0.38, pierW: 0.65 },
        { cx: -273.1, cz: ewCz, normal: 'W', spanW: 8.5, y0, y1, bays: 2, recess: 0.36, pierW: 0.6 },
        { cx: ewCx, cz: 274.3, normal: 'S', spanW: 12, y0, y1, bays: 3, recess: 0.38, pierW: 0.65 },
      ];
      for (const wr of b7Runs) {
        buildRecessedWindowWall(wr, { glass: glassGeos, mullion: mullionGeos, piers: whiteGeos });
        pushOfficeWindowTrim(wr);
      }
    }
    // SW yard + North driveway + East paved rectangular terrace (roi03e: X[-205..-196], Z[245..261])
    plazaGeos.push(box(38, 0.14, 14, -293, 0.07, 269));
    plazaGeos.push(box(16, 0.16, 24, -288, 0.08, 235));
    plazaGeos.push(box(9.5, 0.14, 16.5, -200.5, 0.07, 253));
    addMergedMesh(group, whiteGeos, P.whitePanel, true, true);
    addMergedMesh(group, slateGeos, P.slateGrey, true, true);
    addMergedMesh(group, plinthGeos, P.darkGranite, true, true);
    addMergedMesh(group, glassGeos, P.nightWindowGlass, false, false);
    addMergedMesh(group, mullionGeos, P.mullion, false, false);
    addMergedMesh(group, copingGeos, P.metalCoping, true, true);
    addMergedMesh(group, roofGeos, P.roofMembrane, false, true);
    addMergedMesh(group, mepGeos, utilMepMat, true, true);
    addMergedMesh(group, louverGeos, utilLouverMat, false, true);
    addMergedMesh(group, steelGeos, utilSteelMat, false, false);
    addMergedMesh(group, plazaGeos, P.plazaStone, false, true);
    group.add(buildContactAOApron(nbW, 27.6, 1.4, nbCx, 260.5, P.aoSkirt, 0.03));

    ctx.collide.addAABB(-273.1, -257.9, 262.7, 274.3, h, '后勤楼东翼');
    registerBuilding(
      ctx,
      group,
      nb,
      { name: '后勤楼', tag: 'B7 · 3F 综合保障', desc: '西区倒 L 形三层后勤保障楼。' },
      nbCx,
      nbCz,
      nbW,
      nbD,
      h,
      h + 3.2,
      false
    );
  }

  // ---- 1B. B7 后勤楼西南侧围合设备/配电院落 (0_0 gap2 verified: X[-374..-332], Z[288..344]) ----
  {
    const subGrp = makeGroup ? makeGroup('B7_SW_UTIL') : rootGroup;
    const whiteGeos: THREE.BufferGeometry[] = [];
    const darkGeos: THREE.BufferGeometry[] = [];
    const roofGeos: THREE.BufferGeometry[] = [];
    const mepGeos: THREE.BufferGeometry[] = [];
    const yardGeos: THREE.BufferGeometry[] = [];
    const louverGeos: THREE.BufferGeometry[] = [];
    const plinthGeos: THREE.BufferGeometry[] = [];
    const glassGeos: THREE.BufferGeometry[] = [];

    // Paved concrete yard (X[-374..-332], Z[288..344])
    yardGeos.push(box(42.0, 0.12, 56.0, -353.0, 0.06, 316.0));
    // Low perimeter compound walls (h=2.2m), west wall leaves 10m driveway gate opening Z[304..314]
    whiteGeos.push(box(42.0, 2.2, 0.34, -353.0, 1.1, 288.0)); // North wall
    whiteGeos.push(box(0.34, 2.2, 56.0, -332.0, 1.1, 316.0)); // East wall
    whiteGeos.push(box(42.0, 2.2, 0.34, -353.0, 1.1, 344.0)); // South wall
    whiteGeos.push(box(0.34, 2.2, 16.0, -374.0, 1.1, 296.0)); // West north segment
    whiteGeos.push(box(0.34, 2.2, 30.0, -374.0, 1.1, 329.0)); // West south segment
    // Wall cap copings & gate piers
    darkGeos.push(box(42.2, 0.14, 0.46, -353.0, 2.27, 288.0));
    darkGeos.push(box(0.46, 0.14, 56.2, -332.0, 2.27, 316.0));
    darkGeos.push(box(42.2, 0.14, 0.46, -353.0, 2.27, 344.0));
    darkGeos.push(box(0.46, 0.14, 16.2, -374.0, 2.27, 296.0));
    darkGeos.push(box(0.46, 0.14, 30.2, -374.0, 2.27, 329.0));
    whiteGeos.push(box(0.85, 2.7, 0.85, -374.0, 1.35, 304.0));
    whiteGeos.push(box(0.85, 2.7, 0.85, -374.0, 1.35, 314.0));

    // Main substation / utility building (X[-366..-348], Z[314..339], 18m×25m, h=8.3m)
    const uX = -357.0;
    const uZ = 326.5;
    const uW = 18.0;
    const uD = 25.0;
    const uH = 8.3;
    whiteGeos.push(box(uW, uH, uD, uX, uH / 2, uZ));
    darkGeos.push(box(uW + 0.16, 0.48, uD + 0.16, uX, 0.24, uZ));
    addParapetRoof(uX, uZ, uW, uD, uH, { parapet: whiteGeos, roof: roofGeos, coping: darkGeos }, { parapetH: 0.65 });
    addRoofMepPack(uX, uZ - 2.0, 9.0, 11.0, uH + 0.14, { body: mepGeos, frame: darkGeos });
    // Industrial louvered vents & dark steel service doors on west/north/east walls
    for (const lz of [319.5, 326.5, 333.5]) {
      louverGeos.push(box(0.24, 1.7, 3.4, uX - uW / 2 - 0.08, 5.4, lz));
      louverGeos.push(box(0.24, 1.7, 3.4, uX + uW / 2 + 0.08, 5.4, lz));
    }
    darkGeos.push(box(0.24, 3.2, 2.8, uX - uW / 2 - 0.08, 1.6, 321.5)); // West main roll door
    darkGeos.push(box(1.4, 0.14, 3.4, uX - uW / 2 - 0.72, 3.36, 321.5)); // West roll door rain canopy
    darkGeos.push(box(2.6, 2.8, 0.24, uX, 1.4, uZ - uD / 2 - 0.08)); // North service door
    darkGeos.push(box(3.2, 0.14, 1.4, uX, 2.98, uZ - uD / 2 - 0.72)); // North service door rain canopy
    louverGeos.push(box(8.0, 1.6, 0.24, uX, 5.4, uZ + uD / 2 + 0.08));
    for (const vz of [uZ - 4.5, uZ + 4.5]) {
      mepGeos.push(box(1.1, 0.65, 1.1, uX + 4.2, uH + 0.56, vz));
      darkGeos.push(box(1.42, 0.14, 1.42, uX + 4.2, uH + 0.94, vz));
    }

    // Two box-type substation cabins along east wall: X[-341..-335], Z[324..331] & Z[335..342]
    for (const bz of [327.5, 338.5]) {
      whiteGeos.push(box(6.0, 3.6, 7.0, -338.0, 1.8, bz));
      plinthGeos.push(box(6.24, 0.34, 7.24, -338.0, 0.17, bz));
      darkGeos.push(box(6.36, 0.22, 7.36, -338.0, 3.71, bz));
      darkGeos.push(box(0.20, 2.2, 1.6, -341.06, 1.1, bz));
      louverGeos.push(box(0.20, 0.9, 2.8, -341.06, 2.6, bz));
      ctx.collide.addAABB(-341.0, -335.0, bz - 3.5, bz + 3.5, 3.8, '后勤西南箱式配电房');
    }

    // Guard / utility cabin tucked just south of West Gate road edge (shifted south 4.6m to avoid z=281 road!)
    whiteGeos.push(box(11.0, 3.4, 5.0, -337.5, 1.7, 290.8));
    plinthGeos.push(box(11.24, 0.32, 5.24, -337.5, 0.16, 290.8));
    darkGeos.push(box(11.36, 0.22, 5.36, -337.5, 3.51, 290.8));
    darkGeos.push(box(1.5, 2.2, 0.20, -337.5, 1.1, 293.36));
    darkGeos.push(box(2.2, 0.12, 1.1, -337.5, 2.38, 293.85));
    glassGeos.push(box(3.0, 1.25, 0.16, -340.5, 1.85, 293.34));
    glassGeos.push(box(3.0, 1.25, 0.16, -334.5, 1.85, 293.34));

    addMergedMesh(subGrp, whiteGeos, P.whitePanel, true, true);
    addMergedMesh(subGrp, plinthGeos, P.darkGranite, true, true);
    addMergedMesh(subGrp, darkGeos, P.metalCoping, true, true);
    addMergedMesh(subGrp, roofGeos, P.roofMembrane, false, true);
    addMergedMesh(subGrp, glassGeos, P.nightWindowGlass, false, false);
    addMergedMesh(
      subGrp,
      mepGeos,
      attachWorldDetailPbr(
        new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.56, metalness: 0.34 }),
        { preset: 'trim', tierGroup: 'full', worldScale: 0.72, normalStrength: 0.16, roughStrength: 0.22, albedoStrength: 0.08 }
      ),
      true,
      true
    );
    addMergedMesh(
      subGrp,
      louverGeos,
      attachWorldDetailPbr(
        new THREE.MeshStandardMaterial({ color: 0x5c6875, roughness: 0.48, metalness: 0.42 }),
        { preset: 'trim', tierGroup: 'full', worldScale: 0.85, normalStrength: 0.22, roughStrength: 0.22, albedoStrength: 0.08 }
      ),
      false,
      true
    );
    addMergedMesh(subGrp, yardGeos, P.plazaStone, false, true);

    ctx.collide.addAABB(-366.0, -348.0, 314.0, 339.0, uH, '后勤西南配电设备楼');
    ctx.collide.addAABB(-343.0, -332.0, 288.3, 293.3, 3.6, '后勤西南值班设备房');
    ctx.blockers.push({ minX: -366.0, maxX: -348.0, minZ: 314.0, maxZ: 339.0, h: uH });
  }

  // ---- 2. 学校派出所 (0_0 roi11 refined inverted-L/Γ compound + West/South doors + SW vehicle gate) ----
  {
    const group = makeGroup ? makeGroup('POLICE') : rootGroup;
    const whiteGeos: THREE.BufferGeometry[] = [];
    const slateGeos: THREE.BufferGeometry[] = [];
    const plinthGeos: THREE.BufferGeometry[] = [];
    const copingGeos: THREE.BufferGeometry[] = [];
    const roofGeos: THREE.BufferGeometry[] = [];
    const glassGeos: THREE.BufferGeometry[] = [];
    const mullionGeos: THREE.BufferGeometry[] = [];
    const plazaGeos: THREE.BufferGeometry[] = [];
    const fenceGeos: THREE.BufferGeometry[] = [];
    const carBodyGeos: THREE.BufferGeometry[] = [];
    const steelGeos: THREE.BufferGeometry[] = [];
    const mepGeos: THREE.BufferGeometry[] = [];
    const louverGeos: THREE.BufferGeometry[] = [];
    const redGeos: THREE.BufferGeometry[] = [];
    const ledGeos: THREE.BufferGeometry[] = [];
    const ph = 10.2;

    // North block: X[971..1023] (52m), Z[-206..-195] (11m)
    const pMain = new THREE.Mesh(box(51.0, ph - 0.2, 10.0, 997.0, (ph - 0.2) / 2, -200.5), P.whitePanel);
    pMain.castShadow = true;
    pMain.receiveShadow = true;
    group.add(pMain);
    slateGeos.push(box(52.1, 0.55, 11.1, 997.0, 0.275, -200.5));
    plinthGeos.push(box(52.28, 0.36, 11.28, 997.0, 0.18, -200.5));
    addParapetRoof(997.0, -200.5, 52.0, 11.0, ph, { parapet: whiteGeos, roof: roofGeos, coping: copingGeos }, { parapetH: 0.7 });
    // Rooftop exhaust vents & AC outdoor units with fan shroud grilles, brackets & piping
    for (const vx of [986.0, 1004.0, 1012.0]) {
      mepGeos.push(box(1.6, 0.95, 1.3, vx, ph + 0.62, -200.5));
      copingGeos.push(box(1.86, 0.14, 1.56, vx, ph + 1.15, -200.5));
      whiteGeos.push(box(0.94, 0.68, 0.42, vx, 3.85, -206.34));
      louverGeos.push(new THREE.CylinderGeometry(0.23, 0.23, 0.04, 12).rotateX(Math.PI / 2).translate(vx - 0.1, 3.85, -206.56));
      mepGeos.push(box(0.46, 0.03, 0.03, vx - 0.1, 3.85, -206.59));
      copingGeos.push(box(0.06, 0.05, 0.64, vx - 0.32, 3.49, -206.2));
      copingGeos.push(box(0.06, 0.05, 0.64, vx + 0.32, 3.49, -206.2));
      whiteGeos.push(box(0.06, 0.50, 0.06, vx + 0.48, 3.65, -206.34));
    }

    // West connecting neck (slightly inset): X[973..981] (8m), Z[-195..-178] (17m, h=9.8)
    whiteGeos.push(box(7.2, 9.6, 16.4, 977.0, 4.8, -186.5));
    slateGeos.push(box(8.1, 0.55, 17.1, 977.0, 0.275, -186.5));
    plinthGeos.push(box(8.26, 0.36, 17.26, 977.0, 0.18, -186.5));
    addParapetRoof(977.0, -186.5, 8.0, 17.0, 9.8, { parapet: whiteGeos, roof: roofGeos, coping: copingGeos }, { parapetH: 0.65 });

    // SW wing: X[972..983] (11m), Z[-178..-150] (28m, h=10.2)
    whiteGeos.push(box(10.2, ph - 0.2, 27.2, 977.5, (ph - 0.2) / 2, -164.0));
    slateGeos.push(box(11.1, 0.55, 28.1, 977.5, 0.275, -164.0));
    plinthGeos.push(box(11.26, 0.36, 28.26, 977.5, 0.18, -164.0));
    addParapetRoof(977.5, -164.0, 11.0, 28.0, ph, { parapet: whiteGeos, roof: roofGeos, coping: copingGeos }, { parapetH: 0.7 });
    for (const az of [-170.0, -158.0]) {
      whiteGeos.push(box(0.42, 0.68, 0.94, 983.34, 3.85, az));
      louverGeos.push(new THREE.CylinderGeometry(0.23, 0.23, 0.04, 12).rotateZ(Math.PI / 2).translate(983.56, 3.85, az - 0.1));
      mepGeos.push(box(0.03, 0.03, 0.46, 983.59, 3.85, az - 0.1));
      copingGeos.push(box(0.64, 0.05, 0.06, 983.2, 3.49, az - 0.32));
      copingGeos.push(box(0.64, 0.05, 0.06, 983.2, 3.49, az + 0.32));
      whiteGeos.push(box(0.06, 0.50, 0.06, 983.34, 3.65, az + 0.48));
    }

    for (let fl = 0; fl < 3; fl++) {
      const y0 = fl * 3.4 + (fl === 0 ? 0.68 : 0.65);
      const y1 = (fl + 1) * 3.4 - 0.55;
      buildRecessedWindowWall({ cx: 997.0, cz: -206.0, normal: 'N', spanW: 46, y0, y1, bays: 10, recess: 0.3, pierW: 0.65 }, { glass: glassGeos, mullion: mullionGeos, piers: whiteGeos });
      if (fl === 0) {
        // Leave X=994..1002 clear around South Courtyard Reception Hall entrance (X=998) so zero pier bisects the door!
        buildRecessedWindowWall({ cx: 988.5, cz: -195.0, normal: 'S', spanW: 9.0, y0, y1, bays: 2, recess: 0.3, pierW: 0.65 }, { glass: glassGeos, mullion: mullionGeos, piers: whiteGeos });
        buildRecessedWindowWall({ cx: 1012.5, cz: -195.0, normal: 'S', spanW: 19.0, y0, y1, bays: 4, recess: 0.3, pierW: 0.65 }, { glass: glassGeos, mullion: mullionGeos, piers: whiteGeos });
      } else {
        buildRecessedWindowWall({ cx: 1003.5, cz: -195.0, normal: 'S', spanW: 38, y0, y1, bays: 8, recess: 0.3, pierW: 0.65 }, { glass: glassGeos, mullion: mullionGeos, piers: whiteGeos });
      }
      buildRecessedWindowWall({ cx: 972.0, cz: -164.0, normal: 'W', spanW: 24, y0, y1, bays: 5, recess: 0.3, pierW: 0.65 }, { glass: glassGeos, mullion: mullionGeos, piers: whiteGeos });
      buildRecessedWindowWall({ cx: 983.0, cz: -164.0, normal: 'E', spanW: 24, y0, y1, bays: 5, recess: 0.3, pierW: 0.65 }, { glass: glassGeos, mullion: mullionGeos, piers: whiteGeos });
      if (fl >= 1) {
        buildRecessedWindowWall({ cx: 973.0, cz: -186.5, normal: 'W', spanW: 13.5, y0, y1, bays: 3, recess: 0.28, pierW: 0.55 }, { glass: glassGeos, mullion: mullionGeos, piers: whiteGeos });
      }
      buildRecessedWindowWall({ cx: 977.5, cz: -150.0, normal: 'S', spanW: 7.4, y0, y1, bays: 2, recess: 0.25, pierW: 0.55 }, { glass: glassGeos, mullion: mullionGeos, piers: whiteGeos });
    }

    // West Main Entrance (flush with neck west wall X=973.40, grounded at grade y=0!)
    slateGeos.push(box(0.28, 3.0, 4.4, 973.32, 1.5, -188.0)); // dark vestibule backing embedded in wall
    glassGeos.push(box(0.14, 2.75, 2.9, 973.22, 1.45, -188.0)); // double glass door leaf grounded on step
    mullionGeos.push(box(0.18, 2.82, 0.12, 973.2, 1.48, -188.0)); // center seam mullion
    mullionGeos.push(box(0.18, 2.82, 0.14, 973.2, 1.48, -189.45));
    mullionGeos.push(box(0.18, 2.82, 0.14, 973.2, 1.48, -186.55));
    steelGeos.push(box(0.08, 0.65, 0.06, 973.12, 1.18, -188.24)); // stainless handles
    steelGeos.push(box(0.08, 0.65, 0.06, 973.12, 1.18, -187.76));
    ledGeos.push(box(0.16, 0.12, 2.6, 973.18, 2.95, -188.0)); // warm foyer LED
    // 2 solid grounded low granite entry steps raised cleanly above plaza brick y=0.14 (top=0.30 / 0.20, zero Z-fighting!)
    plazaGeos.push(box(0.88, 0.30, 5.4, 972.85, 0.15, -188.0));
    plazaGeos.push(box(0.88, 0.20, 6.0, 971.97, 0.10, -188.0));
    // Entrance canopy embedded into wall (X=969.30..973.60) + grounded twin columns + flush fascia signboard ABOVE coping
    whiteGeos.push(box(4.3, 0.72, 8.8, 971.45, 3.88, -188.0));
    copingGeos.push(box(4.5, 0.18, 9.0, 971.45, 4.30, -188.0));
    slateGeos.push(box(3.8, 0.06, 8.1, 971.45, 3.50, -188.0));
    whiteGeos.push(box(0.42, 3.88, 0.42, 969.65, 1.94, -191.7));
    whiteGeos.push(box(0.42, 3.88, 0.42, 969.65, 1.94, -184.3));
    plinthGeos.push(box(0.60, 0.28, 0.60, 969.65, 0.14, -191.7));
    plinthGeos.push(box(0.60, 0.28, 0.60, 969.65, 0.14, -184.3));
    whiteGeos.push(box(0.24, 1.50, 6.95, 969.32, 5.14, -188.0));
    const ledBoxMat = new THREE.MeshStandardMaterial({ color: 0x0c4ba8, emissive: new THREE.Color(0x1f7aff), emissiveIntensity: 0.75 });
    const ledBoxW = new THREE.Mesh(box(0.26, 0.56, 0.34), ledBoxMat);
    ledBoxW.position.set(969.52, 2.95, -191.95);
    group.add(ledBoxW);
    const ledRedTip = new THREE.Mesh(box(0.26, 0.20, 0.34), new THREE.MeshStandardMaterial({ color: 0xd92822, emissive: new THREE.Color(0xff3030), emissiveIntensity: 0.85 }));
    ledRedTip.position.set(969.52, 3.33, -191.95);
    group.add(ledRedTip);
    const signTex = canvasTex(512, 128, (g) => {
      g.fillStyle = '#0d3e8a';
      g.fillRect(0, 0, 512, 128);
      g.strokeStyle = '#e5ebf5';
      g.lineWidth = 6;
      g.strokeRect(6, 6, 500, 116);
      g.fillStyle = '#ffffff';
      g.font = 'bold 54px "Microsoft YaHei", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('学校派出所 · 24H', 256, 52);
      g.font = 'bold 20px Arial, sans-serif';
      g.fillStyle = '#a8c8f5';
      g.fillText('CAMPUS POLICE STATION', 256, 98);
    });
    const signM = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 1.42), new THREE.MeshBasicMaterial({ map: signTex }));
    signM.rotation.y = -Math.PI / 2;
    signM.position.set(969.18, 5.14, -188.0);
    group.add(signM);
    // West paved entry apron connecting cleanly to East Inner Road (X=961.5)
    plazaGeos.push(box(12.0, 0.14, 18.0, 967.0, 0.07, -188.0));

    // South Courtyard Reception Hall Entrance (flush with North block south wall Z=-195.50, grounded at y=0!)
    slateGeos.push(box(4.2, 3.0, 0.28, 998.0, 1.5, -195.44));
    glassGeos.push(box(2.8, 2.75, 0.14, 998.0, 1.45, -195.34));
    mullionGeos.push(box(0.12, 2.82, 0.18, 998.0, 1.48, -195.34));
    steelGeos.push(box(0.06, 0.65, 0.08, 997.76, 1.18, -195.24));
    steelGeos.push(box(0.06, 0.65, 0.08, 998.24, 1.18, -195.24));
    ledGeos.push(box(2.6, 0.12, 0.16, 998.0, 2.95, -195.32));
    // 2 solid grounded low granite entry steps raised cleanly above plaza brick (top=0.30 / 0.20, zero Z-fighting!)
    plazaGeos.push(box(5.4, 0.30, 0.88, 998.0, 0.15, -194.96));
    plazaGeos.push(box(5.8, 0.20, 0.88, 998.0, 0.10, -194.08));
    // South canopy embedded into wall (Z=-195.60..-192.20) + grounded columns + signboard mounted cleanly ABOVE coping beam
    whiteGeos.push(box(7.8, 0.68, 3.4, 998.0, 3.72, -193.9));
    copingGeos.push(box(8.0, 0.16, 3.6, 998.0, 4.12, -193.9));
    slateGeos.push(box(7.2, 0.06, 2.9, 998.0, 3.36, -193.9));
    whiteGeos.push(box(0.36, 3.72, 0.36, 994.45, 1.86, -192.45));
    whiteGeos.push(box(0.36, 3.72, 0.36, 1001.55, 1.86, -192.45));
    plinthGeos.push(box(0.54, 0.28, 0.54, 994.45, 0.14, -192.45));
    plinthGeos.push(box(0.54, 0.28, 0.54, 1001.55, 0.14, -192.45));
    whiteGeos.push(box(5.96, 1.14, 0.22, 998.0, 4.78, -192.28));
    const recTex = canvasTex(512, 96, (g) => {
      g.fillStyle = '#0d3e8a';
      g.fillRect(0, 0, 512, 96);
      g.strokeStyle = '#e5ebf5';
      g.lineWidth = 4;
      g.strokeRect(4, 4, 504, 88);
      g.fillStyle = '#ffffff';
      g.font = 'bold 46px "Microsoft YaHei", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('接警大厅 · 110', 256, 49);
    });
    const recSign = new THREE.Mesh(new THREE.PlaneGeometry(5.8, 1.05), new THREE.MeshBasicMaterial({ map: recTex }));
    recSign.position.set(998.0, 4.78, -192.15);
    group.add(recSign);

    // Inner east courtyard apron + 4 detailed patrol/service vehicles (roi11: X[1002..1024])
    plazaGeos.push(box(64, 0.1, 84, 995, 0.05, -163));
    const patrolBlueGeos: THREE.BufferGeometry[] = [];
    const patrolWheelGeos: THREE.BufferGeometry[] = [];
    const patrolLightGeos: THREE.BufferGeometry[] = [];
    [-181, -173, -165, -157].forEach((cz) => {
      const cx = 1012.0;
      carBodyGeos.push(box(4.6, 0.86, 2.0, cx, 0.72, cz));
      carBodyGeos.push(box(2.35, 0.64, 1.78, cx - 0.15, 1.38, cz));
      patrolBlueGeos.push(box(4.64, 0.24, 2.04, cx, 0.68, cz));
      glassGeos.push(box(2.15, 0.48, 1.82, cx - 0.15, 1.38, cz));
      patrolLightGeos.push(box(0.32, 0.16, 1.05, cx - 0.1, 1.78, cz));
      for (const [wx, wz] of [[-1.4, -0.95], [-1.4, 0.95], [1.4, -0.95], [1.4, 0.95]]) {
        patrolWheelGeos.push(new THREE.CylinderGeometry(0.34, 0.34, 0.26, 10).rotateX(Math.PI / 2).translate(cx + wx, 0.34, cz + wz));
      }
    });

    // SW Courtyard Vehicle Gate Opening (Z[-150..-140]) with twin piers, barrier arm & guard booth
    for (const gpz of [-149.2, -140.8]) {
      whiteGeos.push(box(1.1, 2.8, 1.1, 964.0, 1.4, gpz));
      copingGeos.push(box(1.3, 0.2, 1.3, 964.0, 2.9, gpz));
    }
    copingGeos.push(box(0.42, 1.15, 0.42, 964.0, 0.575, -148.2));
    for (let si = 0; si < 6; si++) {
      (si % 2 === 0 ? redGeos : whiteGeos).push(box(0.1, 0.13, 1.1, 964.0, 1.04, -147.2 + si * 1.12));
    }
    whiteGeos.push(box(2.4, 2.6, 2.4, 965.8, 1.3, -138.2));
    copingGeos.push(box(2.7, 0.2, 2.7, 965.8, 2.7, -138.2));
    glassGeos.push(box(2.5, 1.05, 1.5, 965.8, 1.58, -138.2));

    // South blue basketball/activity court with crisp white markings, hoops & low fence (roi11: X[973.2..1026.2], Z[-142.6..-123.1])
    const blueCourtTex = canvasTex(512, 256, (g2) => {
      g2.fillStyle = '#24669c';
      g2.fillRect(0, 0, 512, 256);
      g2.strokeStyle = '#f4f7fa';
      g2.lineWidth = 6;
      g2.strokeRect(20, 20, 472, 216);
      g2.beginPath();
      g2.moveTo(256, 20); g2.lineTo(256, 236);
      g2.stroke();
      g2.beginPath();
      g2.arc(256, 128, 34, 0, Math.PI * 2);
      g2.stroke();
      g2.strokeRect(20, 82, 78, 92);
      g2.strokeRect(414, 82, 78, 92);
      g2.beginPath(); g2.arc(54, 128, 72, -0.42 * Math.PI, 0.42 * Math.PI); g2.stroke();
      g2.beginPath(); g2.arc(458, 128, 72, 0.58 * Math.PI, 1.42 * Math.PI); g2.stroke();
    });
    const blueCourt = new THREE.Mesh(
      new THREE.PlaneGeometry(53, 19.5),
      new THREE.MeshStandardMaterial({ map: blueCourtTex, roughness: 0.78, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
    );
    blueCourt.rotation.x = -Math.PI / 2;
    blueCourt.position.set(999.7, 0.14, -132.85);
    blueCourt.receiveShadow = true;
    group.add(blueCourt);
    const polPostGeos: THREE.BufferGeometry[] = [];
    const polBoardGeos: THREE.BufferGeometry[] = [];
    const polRimGeos: THREE.BufferGeometry[] = [];
    const polNetGeos: THREE.BufferGeometry[] = [];
    const polAssets = getRealisticCourtAssets();
    pushRealisticHoop({ post: polPostGeos, board: polBoardGeos, rim: polRimGeos, hoopNet: polNetGeos }, 973.8, -132.85, 'x', 1);
    pushRealisticHoop({ post: polPostGeos, board: polBoardGeos, rim: polRimGeos, hoopNet: polNetGeos }, 1025.6, -132.85, 'x', -1);
    addMergedMesh(group, polPostGeos, polAssets.postMat, true, false);
    addMergedMesh(group, polBoardGeos, polAssets.boardMat, true, false);
    addMergedMesh(group, polRimGeos, polAssets.rimMat, true, false);
    addMergedMesh(group, polNetGeos, polAssets.hoopNetMat, false, false);
    // West compound fence X=962 broken across West main entrance (Z[-198..-178]) & SW vehicle gate (Z[-150..-140]), closed East/South walls at X=1028.5, Z=-121
    fenceGeos.push(box(0.28, 2.1, 8.0, 962, 1.05, -202.0));
    fenceGeos.push(box(0.28, 2.1, 28.0, 962, 1.05, -164.0));
    fenceGeos.push(box(0.28, 2.1, 19.0, 962, 1.05, -130.5));
    fenceGeos.push(box(66.8, 2.1, 0.28, 995.25, 1.05, -121.0));
    fenceGeos.push(box(0.28, 2.1, 85.4, 1028.5, 1.05, -163.5));
    fenceGeos.push(box(6.0, 2.1, 0.28, 1025.5, 1.05, -206.0));
    // Closed 4-sided blue basketball court mesh enclosure (leaving 2.6m west entry gap)
    fenceGeos.push(box(53.4, 2.8, 0.14, 999.7, 1.4, -143.0));
    fenceGeos.push(box(53.4, 2.8, 0.14, 999.7, 1.4, -122.7));
    fenceGeos.push(box(0.14, 2.8, 20.44, 1026.3, 1.4, -132.85));
    fenceGeos.push(box(0.14, 2.8, 14.2, 973.1, 1.4, -130.0));
    // Asphalt driveway apron unified with campus roadMat connecting East Inner Road (X=961.5) cleanly through SW vehicle gate
    const swApron = new THREE.Mesh(
      new THREE.PlaneGeometry(12.2, 8.6),
      ctx.roadMat ?? new THREE.MeshStandardMaterial({ color: 0x6c7078, roughness: 0.88, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
    );
    swApron.rotation.x = -Math.PI / 2;
    swApron.position.set(967.2, 0.195, -145.0);
    swApron.receiveShadow = true;
    group.add(swApron);

    addMergedMesh(group, whiteGeos, P.whitePanel, true, true);
    addMergedMesh(group, slateGeos, P.slateGrey, true, true);
    addMergedMesh(group, plinthGeos, P.darkGranite, true, true);
    addMergedMesh(group, copingGeos, P.metalCoping, true, true);
    addMergedMesh(group, roofGeos, P.roofMembrane, false, true);
    addMergedMesh(group, glassGeos, P.nightWindowGlass, false, false);
    addMergedMesh(group, mullionGeos, P.mullion, false, false);
    addMergedMesh(
      group,
      mepGeos,
      attachWorldDetailPbr(
        new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.56, metalness: 0.34 }),
        { preset: 'trim', tierGroup: 'full', worldScale: 0.72, normalStrength: 0.16, roughStrength: 0.22, albedoStrength: 0.08 }
      ),
      true,
      true
    );
    addMergedMesh(
      group,
      louverGeos,
      attachWorldDetailPbr(
        new THREE.MeshStandardMaterial({ color: 0x5c6875, roughness: 0.48, metalness: 0.42 }),
        { preset: 'trim', tierGroup: 'full', worldScale: 0.85, normalStrength: 0.22, roughStrength: 0.22, albedoStrength: 0.08 }
      ),
      false,
      true
    );
    addMergedMesh(group, plazaGeos, P.plazaStone, false, true);
    addMergedMesh(group, fenceGeos, P.metalCoping, true, true);
    addMergedMesh(group, steelGeos, new THREE.MeshStandardMaterial({ color: 0xd0d6de, metalness: 0.8, roughness: 0.25 }), false, false);
    addMergedMesh(group, redGeos, new THREE.MeshStandardMaterial({ color: 0xc92822, roughness: 0.48 }), true, false);
    addMergedMesh(group, ledGeos, P.warmLedStrip, false, false);
    addMergedMesh(group, carBodyGeos, new THREE.MeshStandardMaterial({ color: 0xf4f7fb, roughness: 0.32, metalness: 0.2 }), true, true);
    addMergedMesh(group, patrolBlueGeos, new THREE.MeshStandardMaterial({ color: 0x0f4996, roughness: 0.35 }), true, false);
    addMergedMesh(group, patrolWheelGeos, new THREE.MeshStandardMaterial({ color: 0x1a1f26, roughness: 0.88 }), true, false);
    addMergedMesh(group, patrolLightGeos, new THREE.MeshStandardMaterial({ color: 0xe62c2c, emissive: new THREE.Color(0x2874ff), emissiveIntensity: 0.85 }), false, false);
    ctx.collide.addAABB(973.0, 981.0, -195.0, -178.0, 9.8, '学校派出所西颈廊');
    ctx.collide.addAABB(972.0, 983.0, -178.0, -150.0, ph, '学校派出所西南翼');
    ctx.blockers.push({ minX: 971.0, maxX: 1023.0, minZ: -206.0, maxZ: -195.0, h: ph });
    ctx.blockers.push({ minX: 973.0, maxX: 981.0, minZ: -195.0, maxZ: -178.0, h: 9.8 });
    ctx.blockers.push({ minX: 972.0, maxX: 983.0, minZ: -178.0, maxZ: -150.0, h: ph });
    registerBuilding(
      ctx,
      group,
      pMain,
      { name: '学校派出所', tag: '24H 警务服务', desc: '东北角倒 L 形警务站，含西向主入口、南院接警大厅与西南车行闸门。' },
      997.0,
      -200.5,
      52.0,
      11.0,
      ph,
      ph + 3.2,
      false
    );
  }

  // ---- 3. A14 北校门2 — SINGLE authoritative gate at 0_0 roi11 X[855..883], Z[-206..-203] ----
  {
    const gateGrp = makeGroup ? makeGroup('A14_GATE') : rootGroup;
    const gWhite: THREE.BufferGeometry[] = [];
    const gDark: THREE.BufferGeometry[] = [];
    const gRed: THREE.BufferGeometry[] = [];
    const gPave: THREE.BufferGeometry[] = [];
    // Twin piers + overhead white canopy fascia spanning X[855..883], Z[-206..-203]
    for (const px of [856.5, 882.5]) {
      gWhite.push(box(3.0, 6.2, 3.2, px, 3.1, -204.5));
      gDark.push(box(3.4, 0.35, 3.6, px, 6.35, -204.5));
      gDark.push(box(3.2, 0.55, 3.4, px, 0.275, -204.5));
    }
    gWhite.push(box(29.0, 1.4, 3.8, 869.5, 6.5, -204.5));
    gDark.push(box(29.4, 0.24, 4.2, 869.5, 7.28, -204.5));
    // Guard booth tucked cleanly west inside pier + glazing & plinth shoes
    gWhite.push(box(3.2, 2.9, 3.8, 860.4, 1.45, -203.2));
    gDark.push(box(3.6, 0.24, 4.2, 860.4, 3.0, -203.2));
    gDark.push(box(3.4, 0.30, 4.0, 860.4, 0.15, -203.2));
    gDark.push(box(2.2, 1.15, 0.14, 860.4, 1.75, -205.12));
    gDark.push(box(2.2, 1.15, 0.14, 860.4, 1.75, -201.28));
    // Red-white vehicle barrier arm
    for (let si = 0; si < 11; si++) {
      (si % 2 === 0 ? gRed : gWhite).push(box(1.5, 0.14, 0.1, 863.2 + si * 1.6, 1.05, -204.5));
    }
    gDark.push(box(0.45, 1.15, 0.45, 862.5, 0.575, -204.5));
    // Culvert road deck spanning dry north drainage ditch (Z[-238..-187]) with zero overlap
    gPave.push(box(28, 0.2, 54, 872, 0.1, -214));
    addMergedMesh(gateGrp, gWhite, P.whitePanel, true, true);
    addMergedMesh(gateGrp, gDark, P.metalCoping, true, true);
    addMergedMesh(gateGrp, gRed, new THREE.MeshStandardMaterial({ color: 0xc92822, roughness: 0.48 }), true, false);
    addMergedMesh(gateGrp, gPave, P.plazaStone, false, true);

    const ng2Tex = canvasTex(512, 64, (g2, w0, h0) => {
      g2.fillStyle = '#184e94';
      g2.fillRect(0, 0, w0, h0);
      g2.fillStyle = '#ffffff';
      g2.font = 'bold 34px "Microsoft YaHei", sans-serif';
      g2.textAlign = 'center';
      g2.textBaseline = 'middle';
      g2.fillText('新疆工业学院 · 北校门2', w0 / 2, h0 / 2 + 1);
    });
    ng2Tex.colorSpace = THREE.SRGBColorSpace;
    const ng2SignMat = new THREE.MeshBasicMaterial({ map: ng2Tex });
    const ng2SignN = new THREE.Mesh(new THREE.PlaneGeometry(14.5, 1.25), ng2SignMat);
    ng2SignN.rotation.y = Math.PI;
    ng2SignN.position.set(869.5, 6.5, -206.46);
    gateGrp.add(ng2SignN);
    const ng2SignS = new THREE.Mesh(new THREE.PlaneGeometry(14.5, 1.25), ng2SignMat);
    ng2SignS.position.set(869.5, 6.5, -202.54);
    gateGrp.add(ng2SignS);

    ctx.collide.addAABB(855.0, 862.2, -206.2, -201.3, 6.4, 'A14北校门2西墩');
    ctx.collide.addAABB(881.0, 884.0, -206.2, -202.8, 6.4, 'A14北校门2东墩');
    ctx.labels.push({ name: 'A14 北校门2', x: 870, y: 10.0, z: -204.5 });
  }

  // ---- 4. 东运动场 / Cluster B 东南角独立设备/换热站院落 (0_0 gap4 verified: X[902..932], Z[232..263]) ----
  {
    const stGrp = makeGroup ? makeGroup('EAST_SE_STATION') : rootGroup;
    const whiteGeos: THREE.BufferGeometry[] = [];
    const darkGeos: THREE.BufferGeometry[] = [];
    const roofGeos: THREE.BufferGeometry[] = [];
    const mepGeos: THREE.BufferGeometry[] = [];
    const louverGeos: THREE.BufferGeometry[] = [];
    const yardGeos: THREE.BufferGeometry[] = [];

    // Square compound pad (X[902..932], Z[232..263])
    yardGeos.push(box(30.0, 0.12, 31.0, 917.0, 0.06, 247.5));
    // Dedicated curved paved asphalt service spur branching SE from SE_CURVE (886, 220) to (906, 238)
    const spurAsphaltGeos: THREE.BufferGeometry[] = [];
    const spurCurbGeos: THREE.BufferGeometry[] = [];
    const spurCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(881, 0.14, 219),
      new THREE.Vector3(893, 0.14, 225),
      new THREE.Vector3(906, 0.14, 235.5),
    ]);
    const spurSegs = 14;
    const spurHalfW = 2.6;
    for (let i = 0; i < spurSegs; i++) {
      const p0 = spurCurve.getPoint(i / spurSegs);
      const p1 = spurCurve.getPoint((i + 1) / spurSegs);
      const dx = p1.x - p0.x;
      const dz = p1.z - p0.z;
      const ang = Math.atan2(dx, dz);
      const len = Math.hypot(dx, dz) + 0.55;
      const mx = (p0.x + p1.x) * 0.5;
      const mz = (p0.z + p1.z) * 0.5;
      const seg = box(spurHalfW * 2, 0.13, len);
      seg.rotateY(ang);
      seg.translate(mx, 0.145, mz);
      spurAsphaltGeos.push(seg);
      for (const side of [-1, 1]) {
        const curb = box(0.28, 0.16, len);
        curb.translate(side * (spurHalfW + 0.14), 0.165, 0);
        curb.rotateY(ang);
        curb.translate(mx, 0, mz);
        spurCurbGeos.push(curb);
      }
    }
    addMergedMesh(
      stGrp,
      spurAsphaltGeos,
      attachWorldDetailPbr(
        new THREE.MeshStandardMaterial({ color: 0x3b414a, roughness: 0.86, metalness: 0.04 }),
        { preset: 'paver', tierGroup: 'core', worldScale: 0.42, normalStrength: 0.30, roughStrength: 0.22, albedoStrength: 0.10 }
      ),
      false,
      true
    );
    addMergedMesh(
      stGrp,
      spurCurbGeos,
      attachWorldDetailPbr(
        new THREE.MeshStandardMaterial({ color: 0xd0d4da, roughness: 0.82 }),
        { preset: 'granite', tierGroup: 'core', worldScale: 0.45, normalStrength: 0.40, roughStrength: 0.24, albedoStrength: 0.14 }
      ),
      false,
      true
    );

    // Low perimeter wall (h=2.1m), leaving NW entrance open (X[902..910] along Z=232)
    whiteGeos.push(box(22.0, 2.1, 0.32, 921.0, 1.05, 232.0)); // North east segment
    whiteGeos.push(box(0.32, 2.1, 31.0, 932.0, 1.05, 247.5)); // East wall
    whiteGeos.push(box(30.0, 2.1, 0.32, 917.0, 1.05, 263.0)); // South wall
    whiteGeos.push(box(0.32, 2.1, 21.0, 902.0, 1.05, 252.5)); // West south segment
    darkGeos.push(box(22.2, 0.14, 0.44, 921.0, 2.17, 232.0));
    darkGeos.push(box(0.44, 0.14, 31.2, 932.0, 2.17, 247.5));
    darkGeos.push(box(30.2, 0.14, 0.44, 917.0, 2.17, 263.0));
    darkGeos.push(box(0.44, 0.14, 21.2, 902.0, 2.17, 252.5));

    // Main station building (X[907..927], Z[236..249], 20m×13m, h=6.2m)
    const mX = 917.0;
    const mZ = 242.5;
    const mW = 20.0;
    const mD = 13.0;
    const mH = 6.2;
    whiteGeos.push(box(mW, mH, mD, mX, mH / 2, mZ));
    darkGeos.push(box(mW + 0.16, 0.42, mD + 0.16, mX, 0.21, mZ));
    addParapetRoof(mX, mZ, mW, mD, mH, { parapet: whiteGeos, roof: roofGeos, coping: darkGeos }, { parapetH: 0.56 });
    addRoofMepPack(mX + 1.5, mZ, 8.0, 5.5, mH + 0.14, { body: mepGeos, frame: darkGeos });
    louverGeos.push(box(8.4, 1.4, 0.22, mX + 1.5, 4.1, mZ - mD / 2 - 0.08));
    louverGeos.push(box(8.4, 1.4, 0.22, mX, 4.1, mZ + mD / 2 + 0.08));
    darkGeos.push(box(2.4, 2.9, 0.22, mX - 6.2, 1.45, mZ - mD / 2 - 0.08)); // NW steel entry door
    darkGeos.push(box(3.0, 0.14, 1.25, mX - 6.2, 3.04, mZ - mD / 2 - 0.64)); // NW entry rain canopy
    for (const ex of [mX - 4.0, mX + 4.0]) {
      mepGeos.push(new THREE.CylinderGeometry(0.42, 0.48, 1.8, 10).translate(ex, mH + 1.0, mZ + 2.2));
      darkGeos.push(new THREE.CylinderGeometry(0.62, 0.62, 0.12, 10).translate(ex, mH + 1.94, mZ + 2.2));
    }

    // South annex block (X[910..925], Z[254..260], 15m×6m, h=5.0m)
    const aX = 917.5;
    const aZ = 257.0;
    const aW = 15.0;
    const aD = 6.0;
    const aH = 5.0;
    whiteGeos.push(box(aW, aH, aD, aX, aH / 2, aZ));
    darkGeos.push(box(aW + 0.14, 0.36, aD + 0.14, aX, 0.18, aZ));
    addParapetRoof(aX, aZ, aW, aD, aH, { parapet: whiteGeos, roof: roofGeos, coping: darkGeos }, { parapetH: 0.48 });
    louverGeos.push(box(5.2, 1.1, 0.20, aX, 3.2, aZ - aD / 2 - 0.08));
    darkGeos.push(box(1.8, 2.4, 0.20, aX - 4.6, 1.2, aZ - aD / 2 - 0.08));
    darkGeos.push(box(2.3, 0.12, 1.0, aX - 4.6, 2.54, aZ - aD / 2 - 0.52));

    addMergedMesh(stGrp, whiteGeos, P.whitePanel, true, true);
    addMergedMesh(stGrp, darkGeos, P.metalCoping, true, true);
    addMergedMesh(stGrp, roofGeos, P.roofMembrane, false, true);
    addMergedMesh(
      stGrp,
      mepGeos,
      attachWorldDetailPbr(
        new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.56, metalness: 0.34 }),
        { preset: 'trim', tierGroup: 'full', worldScale: 0.72, normalStrength: 0.16, roughStrength: 0.22, albedoStrength: 0.08 }
      ),
      true,
      true
    );
    addMergedMesh(
      stGrp,
      louverGeos,
      attachWorldDetailPbr(
        new THREE.MeshStandardMaterial({ color: 0x5c6875, roughness: 0.48, metalness: 0.42 }),
        { preset: 'trim', tierGroup: 'full', worldScale: 0.85, normalStrength: 0.22, roughStrength: 0.22, albedoStrength: 0.08 }
      ),
      false,
      true
    );
    addMergedMesh(stGrp, yardGeos, P.plazaStone, false, true);

    ctx.collide.addAABB(907.0, 927.0, 236.0, 249.0, mH, '东南角设备换热站');
    ctx.collide.addAABB(910.0, 925.0, 254.0, 260.0, aH, '东南角设备站附楼');
    ctx.blockers.push({ minX: 907.0, maxX: 927.0, minZ: 236.0, maxZ: 249.0, h: mH });
  }
}
