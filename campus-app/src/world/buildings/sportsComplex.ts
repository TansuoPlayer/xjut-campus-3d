import * as THREE from 'three';
import { canvasTex } from '../../engine/stylizedTextures';
import { attachWorldDetailPbr } from '../../engine/worldDetailPbr';
import type { StandardBuildingDef } from '../layout';
import type { CampusContext } from '../types';
import {
  addMergedMesh,
  attachNightWindowRhythm,
  box,
  buildContactAOApron,
  createAshlarTex,
  instG,
  mergeGeos,
  registerBuilding,
  type InstTransform,
  type StylePalette,
} from './architecturalKit';
import type { SharedMaterials } from '../buildings';
import { getRealisticCourtAssets, pushRealisticHoop } from './courtFixtures';

function createRoundedRectShape(w: number, d: number, r: number): THREE.Shape {
  const hw = w / 2;
  const hd = d / 2;
  const cr = Math.min(r, hw * 0.45, hd * 0.45);
  const s = new THREE.Shape();
  s.moveTo(-hw + cr, -hd);
  s.lineTo(hw - cr, -hd);
  s.absarc(hw - cr, -hd + cr, cr, -Math.PI / 2, 0, false);
  s.lineTo(hw, hd - cr);
  s.absarc(hw - cr, hd - cr, cr, 0, Math.PI / 2, false);
  s.lineTo(-hw + cr, hd);
  s.absarc(-hw + cr, hd - cr, cr, Math.PI / 2, Math.PI, false);
  s.lineTo(-hw, -hd + cr);
  s.absarc(-hw + cr, -hd + cr, cr, Math.PI, Math.PI * 1.5, false);
  return s;
}

function createRoundedBoxGeo(w: number, d: number, h: number, r: number, curveSegments = 10, innerInset = 0): THREE.BufferGeometry {
  const shape = createRoundedRectShape(w, d, r);
  if (innerInset > 0 && w - innerInset * 2 > 1 && d - innerInset * 2 > 1) {
    const ir = Math.max(0.25, r - innerInset);
    shape.holes.push(createRoundedRectShape(w - innerInset * 2, d - innerInset * 2, ir));
  }
  const geo = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, curveSegments });
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nor.getX(i));
    const ny = Math.abs(nor.getY(i));
    const nz = Math.abs(nor.getZ(i));
    if (ny > 0.72) uv.setXY(i, pos.getX(i) / 14, pos.getZ(i) / 14);
    else uv.setXY(i, (nx > nz ? pos.getZ(i) : pos.getX(i)) / 14, pos.getY(i) / 9);
  }
  uv.needsUpdate = true;
  return geo;
}

function createBlueSignTex(title: string, subtitle: string): THREE.CanvasTexture {
  return canvasTex(768, 224, (g) => {
    g.clearRect(0, 0, 768, 224);
    g.font = 'bold 92px "Microsoft YaHei", "PingFang SC", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.strokeStyle = 'rgba(248, 251, 255, 0.85)';
    g.lineWidth = 6;
    g.strokeText(title, 384, 82);
    g.fillStyle = '#184e94';
    g.fillText(title, 384, 82);
    // Crisp high-contrast navy backing pill + luminous silver-white English subtitle
    g.fillStyle = 'rgba(18, 56, 112, 0.92)';
    const pillW = Math.min(540, Math.max(300, subtitle.length * 31 + 56));
    const px = 384 - pillW / 2;
    g.beginPath();
    g.roundRect(px, 140, pillW, 56, 28);
    g.fill();
    g.strokeStyle = 'rgba(220, 238, 255, 0.72)';
    g.lineWidth = 2.5;
    g.stroke();
    g.font = 'bold 34px Arial, sans-serif';
    g.fillStyle = '#f0f6ff';
    g.fillText(subtitle, 384, 169);
  });
}

function createEntrancePlaqueTex(title: string, subtitle: string): THREE.CanvasTexture {
  return canvasTex(640, 112, (g) => {
    g.fillStyle = '#173e73';
    g.fillRect(0, 0, 640, 112);
    g.strokeStyle = 'rgba(216, 232, 250, 0.65)';
    g.lineWidth = 4;
    g.strokeRect(4, 4, 632, 104);
    g.fillStyle = '#f2f7ff';
    g.font = 'bold 42px "Microsoft YaHei", "PingFang SC", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(title, 320, 44);
    g.fillStyle = '#c8dff8';
    g.font = 'bold 19px Arial, sans-serif';
    g.fillText(subtitle, 320, 84);
  });
}

function createRedSloganTex(): THREE.CanvasTexture {
  return canvasTex(1400, 320, (g) => {
    g.clearRect(0, 0, 1400, 320);
    g.fillStyle = '#bd2b22';
    g.font = 'bold 104px "Microsoft YaHei", "PingFang SC", sans-serif';
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillText('把青春种在风沙里，', 56, 98);
    g.fillText('长出来的是担当！', 340, 222);
  });
}

function createLouverTex(): THREE.CanvasTexture {
  const t = canvasTex(256, 256, (g) => {
    // Deep recessed plenum behind crisp horizontal aluminum louver blades
    g.fillStyle = '#2c333d';
    g.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 16) {
      g.fillStyle = '#b4bdc8';
      g.fillRect(0, y, 256, 3);
      g.fillStyle = '#8b94a0';
      g.fillRect(0, y + 3, 256, 5);
      g.fillStyle = '#4e5662';
      g.fillRect(0, y + 8, 256, 2);
    }
    // Fine vertical mullion stiffening ribs dividing louver bays
    g.fillStyle = '#626b78';
    for (let x = 0; x < 256; x += 64) {
      g.fillRect(x, 0, 4, 256);
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(6, 1);
  return t;
}

export function createTealBasketballCourtTex(): THREE.CanvasTexture {
  return canvasTex(256, 512, (g) => {
    g.fillStyle = '#a13b34';
    g.fillRect(0, 0, 256, 512);
    g.fillStyle = '#2f8791';
    g.fillRect(10, 16, 236, 480);
    g.fillStyle = '#256d76';
    g.fillRect(88, 16, 80, 96);
    g.fillRect(88, 400, 80, 96);
    g.beginPath();
    g.arc(128, 256, 30, 0, Math.PI * 2);
    g.fill();

    g.strokeStyle = '#f6f8fa';
    g.lineWidth = 4;
    g.strokeRect(10, 16, 236, 480);
    g.beginPath();
    g.moveTo(10, 256);
    g.lineTo(246, 256);
    g.stroke();
    g.beginPath();
    g.arc(128, 256, 30, 0, Math.PI * 2);
    g.stroke();
    g.strokeRect(88, 16, 80, 96);
    g.strokeRect(88, 400, 80, 96);
    g.beginPath();
    g.arc(128, 56, 98, 0.14 * Math.PI, 0.86 * Math.PI);
    g.stroke();
    g.beginPath();
    g.arc(128, 456, 98, 1.14 * Math.PI, 1.86 * Math.PI);
    g.stroke();
  });
}

export function createTealVolleyballCourtTex(): THREE.CanvasTexture {
  return canvasTex(256, 512, (g) => {
    g.fillStyle = '#a13b34';
    g.fillRect(0, 0, 256, 512);
    g.fillStyle = '#2e8886';
    g.fillRect(20, 26, 216, 460);
    g.strokeStyle = '#f6f8fa';
    g.lineWidth = 4;
    g.strokeRect(20, 26, 216, 460);
    g.beginPath();
    g.moveTo(20, 256);
    g.lineTo(236, 256);
    g.stroke();
    g.beginPath();
    g.moveTo(20, 178);
    g.lineTo(236, 178);
    g.moveTo(20, 334);
    g.lineTo(236, 334);
    g.stroke();
  });
}

function buildSawtoothSkylightGeos(
  cx: number,
  cz: number,
  yBase: number,
  len: number,
  width: number,
  height: number,
  whiteOut: THREE.BufferGeometry[],
  glassOut: THREE.BufferGeometry[]
): void {
  whiteOut.push(box(len, 0.28, width, cx, yBase + 0.14, cz));
  const roof = box(len - 0.6, 0.24, width * 0.72);
  roof.rotateX(0.34);
  roof.translate(cx, yBase + height * 0.56, cz + width * 0.12);
  whiteOut.push(roof);
  whiteOut.push(box(0.45, height * 0.88, width * 0.86, cx - len / 2 + 0.25, yBase + height * 0.44, cz));
  whiteOut.push(box(0.45, height * 0.88, width * 0.86, cx + len / 2 - 0.25, yBase + height * 0.44, cz));
  const sk = box(len - 1.1, height * 0.84, 0.22);
  sk.rotateX(-0.22);
  sk.translate(cx, yBase + height * 0.46, cz - width * 0.3);
  glassOut.push(sk);
}

/**
 * Native 1:1 3DGS-exact East Sports Complex (crop5_east_sports.png + DSM, ZERO runInZoneSpace scaling):
 * - A8 Main Gymnasium:       (825, 105), 78×78m, h = 25.4m
 * - A8 East Training Annex:  (886, 100.5), 36×55m, h = 15.2m (4m joint at x∈[864,868])
 * - A9 Natatorium (Pool):    (895, 10), 55×54m, h = 16.8m, rotated 45° (corners N=-28, E=934, S=48, W=855)
 * - 2F Connecting Deck & Bridge (y = 4.6m) + 45° Grand Staircase
 * - Cluster B South Outdoor Courts (exact crop5 stepped perimeter fence x∈[752,888], z∈[155,260]):
 *   2 main rows × 4 = 8 full FIBA teal basketball courts (15×28m, 3.05m rims) + 2 east teal volleyball + 2 south teal volleyball courts
 */
export function buildSportsComplex(
  ctx: CampusContext,
  group: THREE.Group,
  gymDef: StandardBuildingDef,
  poolDef: StandardBuildingDef,
  P: StylePalette,
  M: SharedMaterials
): void {
  const sc = new THREE.Group();
  group.add(sc);

  const ashlarTex = createAshlarTex('#eef0f2', 'rgba(130, 134, 140, 0.14)', 4, 3);
  ashlarTex.wrapS = ashlarTex.wrapT = THREE.RepeatWrapping;
  ashlarTex.repeat.set(0.55, 0.65);
  const wallMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({ color: 0xf0f2f4, map: ashlarTex, roughness: 0.74 }),
    { preset: 'stucco', tierGroup: 'core', worldScale: 0.11, normalStrength: 0.22, roughStrength: 0.18, albedoStrength: 0.06 }
  );
  const podiumWallMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({ color: 0xbec3c9, roughness: 0.82 }),
    { preset: 'granite', tierGroup: 'core', worldScale: 0.34, normalStrength: 0.44, roughStrength: 0.26, albedoStrength: 0.16 }
  );
  const louverMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({ color: 0xa4acb6, map: createLouverTex(), roughness: 0.54, metalness: 0.32 }),
    { preset: 'trim', tierGroup: 'full', worldScale: 0.75, normalStrength: 0.16, roughStrength: 0.20, albedoStrength: 0.04 }
  );
  const aluMat = new THREE.MeshStandardMaterial({ color: 0xcad2dc, roughness: 0.30, metalness: 0.68, envMapIntensity: 0.95 });
  const glassLobbyMat = attachNightWindowRhythm(
    new THREE.MeshStandardMaterial({
      color: 0x223b52,
      roughness: 0.12,
      metalness: 0.45,
      envMapIntensity: 1.5,
      emissive: new THREE.Color(0xffd28a),
      emissiveIntensity: 0,
    }),
    { cellW: 4.5, cellH: 4.8, warmMix: true }
  );
  ctx.nightMats.push({ mat: glassLobbyMat, night: 0.78 });
  const skylightGlassMat = new THREE.MeshStandardMaterial({ color: 0x76b2d6, roughness: 0.14, metalness: 0.35, envMapIntensity: 1.35 });

  const trimGeos: THREE.BufferGeometry[] = [];
  const podiumGeos: THREE.BufferGeometry[] = [];
  const roofWhiteGeos: THREE.BufferGeometry[] = [];
  const roofMembraneGeos: THREE.BufferGeometry[] = [];
  const glassGeos: THREE.BufferGeometry[] = [];
  const railGeos: THREE.BufferGeometry[] = [];
  const railGlassGeos: THREE.BufferGeometry[] = [];
  const graniteGeos: THREE.BufferGeometry[] = [];
  const stepNosingGeos: THREE.BufferGeometry[] = [];
  const aluGeos: THREE.BufferGeometry[] = [];
  const mullionPosts: InstTransform[] = [];

  // ---- 1. Forecourt Plaza & Apron ----
  graniteGeos.push(box(144, 0.12, 132, 848, 0.06, 98));
  graniteGeos.push(box(102, 0.12, 92, 896, 0.06, 14));

  // ---- 2. A8 Main Gymnasium (0_0 exact 825.8, 108.0, 78.5×78.0m, h = 25.4m, r = 10m) ----
  const gymCx = gymDef.x;
  const gymCz = gymDef.z;
  const gymW = gymDef.w;
  const gymD = gymDef.d;
  const gymH = gymDef.h;
  sc.add(buildContactAOApron(gymW, gymD, 3.2, gymCx, gymCz, P.aoSkirt, 0.125));

  const gymBase = new THREE.Mesh(createRoundedBoxGeo(gymW - 3.6, gymD - 3.6, 6.2, 9.2), glassLobbyMat);
  gymBase.position.set(gymCx, 0.12, gymCz);
  gymBase.castShadow = true;
  gymBase.receiveShadow = true;
  sc.add(gymBase);

  const gymShell = new THREE.Mesh(createRoundedBoxGeo(gymW, gymD, gymH - 6.3, 10.0, 12), wallMat);
  gymShell.position.set(gymCx, 6.3, gymCz);
  gymShell.castShadow = true;
  gymShell.receiveShadow = true;
  sc.add(gymShell);

  const gymLowerLouver = new THREE.Mesh(createRoundedBoxGeo(gymW + 0.18, gymD + 0.18, 1.5, 10.08, 12, 0.4), louverMat);
  gymLowerLouver.position.set(gymCx, 7.1, gymCz);
  sc.add(gymLowerLouver);
  const gymUpperLouver = new THREE.Mesh(createRoundedBoxGeo(gymW + 0.18, gymD + 0.18, 1.6, 10.08, 12, 0.4), louverMat);
  gymUpperLouver.position.set(gymCx, 17.8, gymCz);
  sc.add(gymUpperLouver);
  const gymParapet = new THREE.Mesh(createRoundedBoxGeo(gymW + 0.25, gymD + 0.25, 0.9, 10.1, 12, 0.65), P.whiteConcrete);
  gymParapet.position.set(gymCx, gymH - 0.1, gymCz);
  sc.add(gymParapet);
  roofMembraneGeos.push(box(gymW - 6.0, 0.18, gymD - 6.0, gymCx, gymH + 0.06, gymCz));
  for (let k = -2; k <= 2; k++) {
    buildSawtoothSkylightGeos(gymCx, gymCz + k * 12.2, gymH + 0.15, 52, 4.4, 1.65, roofWhiteGeos, glassGeos);
  }
  // Compact rooftop exhaust vent hoods tucked beside sawtooth skylights on A8 main roof
  for (const [vx, vz] of [
    [gymCx - 29, gymCz - 18],
    [gymCx + 29, gymCz - 18],
    [gymCx - 29, gymCz + 18],
    [gymCx + 29, gymCz + 18],
  ] as const) {
    roofWhiteGeos.push(box(2.6, 1.05, 2.2, vx, gymH + 0.66, vz));
    railGeos.push(box(2.86, 0.16, 2.46, vx, gymH + 1.24, vz));
  }
  for (let i = -3; i <= 3; i++) {
    mullionPosts.push([gymCx + i * 9.5, 3.1, gymCz - gymD / 2 + 1.85, 0, 0, 0]);
    mullionPosts.push([gymCx + i * 9.5, 3.1, gymCz + gymD / 2 - 1.85, 0, 0, 0]);
  }
  // Thick architectural North & South lobby entrance canopies, clad columns w/ plinth shoes, brushed-aluminum door portals & signage
  for (const sd of [-1, 1] as const) {
    const eZ = gymCz + sd * (gymD / 2 - 1.8);
    // Thick architectural fascia slab + top drip coping + recessed soffit panel & LED strip
    trimGeos.push(box(16.6, 0.50, 4.6, gymCx, 4.48, eZ + sd * 2.25));
    railGeos.push(box(16.84, 0.10, 4.82, gymCx, 4.78, eZ + sd * 2.25));
    podiumGeos.push(box(15.8, 0.08, 4.0, gymCx, 4.21, eZ + sd * 2.15));
    const soffitLed = new THREE.Mesh(box(10.8, 0.06, 0.16, gymCx, 4.16, eZ + sd * 3.15), P.warmLedStrip);
    sc.add(soffitLed);
    // Sturdy clad columns seated on dark-granite plinth shoes
    for (const cxCol of [gymCx - 7.3, gymCx + 7.3]) {
      trimGeos.push(box(0.56, 3.90, 0.56, cxCol, 2.29, eZ + sd * 3.85));
      stepNosingGeos.push(box(0.76, 0.34, 0.76, cxCol, 0.25, eZ + sd * 3.85));
    }
    // Brushed-aluminum 4-bay glazed entrance portal frame, transom header, kickplate & twin pull handles
    aluGeos.push(box(10.6, 0.18, 0.26, gymCx, 3.55, eZ + sd * 0.08));
    aluGeos.push(box(10.6, 0.12, 0.24, gymCx, 2.75, eZ + sd * 0.08));
    aluGeos.push(box(10.6, 0.16, 0.24, gymCx, 0.20, eZ + sd * 0.08));
    for (const u of [-5.2, -2.6, 0, 2.6, 5.2]) {
      aluGeos.push(box(0.14, 3.44, 0.26, gymCx + u, 1.84, eZ + sd * 0.08));
    }
    // Vertical stainless pull handles on both central double-door leaves
    for (const hx of [-0.26, 0.26, -2.86, -2.34, 2.34, 2.86]) {
      aluGeos.push(box(0.055, 0.74, 0.10, gymCx + hx, 1.24, eZ + sd * 0.22));
    }
    // Crisp entrance signage plaque centered on canopy fascia
    const plaque = new THREE.Mesh(
      new THREE.PlaneGeometry(5.8, 1.02),
      new THREE.MeshBasicMaterial({
        map: createEntrancePlaqueTex(sd < 0 ? '体育馆主入口' : '体育馆南入口', sd < 0 ? 'MAIN ENTRANCE · A8' : 'SOUTH COURTS ENTRANCE'),
      })
    );
    if (sd < 0) plaque.rotation.y = Math.PI;
    plaque.position.set(gymCx, 4.92, eZ + sd * 4.58);
    sc.add(plaque);
    trimGeos.push(box(6.0, 1.14, 0.18, gymCx, 4.92, eZ + sd * 4.46));
  }
  // West upper-left staggered 2-line red slogan + south dark-tinted vertical glass slot & horizontal strip window
  const sloganPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(36, 7.2),
    new THREE.MeshBasicMaterial({ map: createRedSloganTex(), transparent: true })
  );
  sloganPlane.rotation.y = -Math.PI / 2;
  sloganPlane.position.set(gymCx - gymW / 2 - 0.14, 21.8, gymCz - 12.5);
  sc.add(sloganPlane);
  const darkSlotGlassMat = new THREE.MeshStandardMaterial({
    color: 0x1c2f42,
    roughness: 0.14,
    metalness: 0.48,
    envMapIntensity: 1.4,
  });
  const westSlot = new THREE.Mesh(box(0.26, 17.5, 2.4, gymCx - gymW / 2 - 0.04, 15.6, gymCz + 16.5), darkSlotGlassMat);
  const westStrip = new THREE.Mesh(box(0.26, 2.4, 18.0, gymCx - gymW / 2 - 0.04, 12.2, gymCz + 24.5), darkSlotGlassMat);
  sc.add(westSlot, westStrip);

  const gymSign = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 6.2),
    new THREE.MeshBasicMaterial({ map: createBlueSignTex('体育馆', 'GYMNASIUM'), transparent: true })
  );
  gymSign.rotation.y = Math.PI;
  gymSign.position.set(gymCx, 21.8, gymCz - gymD / 2 - 0.14);
  sc.add(gymSign);

  registerBuilding(
    ctx,
    group,
    gymShell,
    { name: gymDef.name, tag: 'A8 · 东区体育馆', desc: '综合体育馆与东侧训练附属馆，南邻户外青色球场群。' },
    gymCx,
    gymCz,
    gymW,
    gymD,
    gymH,
    gymH + 6.5,
    false
  );

  // ---- 3. A8 East Training Annex (0_0 exact 888.0, 99.0, 39×47m, h = 15.2m) + 1F Podium & SW Step ----
  const axCx = 888.0;
  const axCz = 99.0;
  const axW = 39.0;
  const axD = 47.0;
  const axH = 15.2;
  const annexShell = new THREE.Mesh(createRoundedBoxGeo(axW, axD, axH - 4.8, 3.8, 10), wallMat);
  annexShell.position.set(axCx, 4.8, axCz);
  annexShell.castShadow = true;
  annexShell.receiveShadow = true;
  sc.add(annexShell);
  const annexBase = new THREE.Mesh(createRoundedBoxGeo(axW - 2.4, axD - 2.4, 4.8, 3.4), glassLobbyMat);
  annexBase.position.set(axCx, 0.12, axCz);
  sc.add(annexBase);
  roofMembraneGeos.push(box(axW - 4.0, 0.16, axD - 4.0, axCx, axH + 0.05, axCz));
  for (const k of [-1.5, -0.5, 0.5, 1.5]) {
    buildSawtoothSkylightGeos(axCx, axCz + k * 10.0, axH + 0.13, 24, 3.4, 1.35, roofWhiteGeos, glassGeos);
  }
  // Annex rooftop ventilation cowls
  for (const vz of [axCz - 16, axCz + 16]) {
    roofWhiteGeos.push(box(2.2, 0.9, 1.8, axCx + 13.5, axH + 0.58, vz));
    railGeos.push(box(2.42, 0.14, 2.02, axCx + 13.5, axH + 1.08, vz));
  }
  // 1F extended podium X[865..908.5], Z[69..137] + SW podium step X[864..880], Z[137..145]
  podiumGeos.push(box(43.5, 4.8, 68.0, 886.75, 2.4, 103.0));
  podiumGeos.push(box(16.0, 4.8, 8.0, 872.0, 2.4, 141.0));
  // Connecting neck between A8 and East Annex
  podiumGeos.push(box(5.5, 9.2, 22, 866.0, 4.6, 98));
  ctx.collide.addAABB(865.0, 908.5, 69.0, 137.0, axH, '体育馆东训练馆');

  // ---- 4. A9 45°-Rotated Natatorium (0_0 exact cx=895.8, cz=11.0, 59.0×52.7m, h=16.8m, r=6.5m) ----
  const poolCx = poolDef.x;
  const poolCz = poolDef.z;
  const poolW = poolDef.w;
  const poolD = poolDef.d;
  const poolH = poolDef.h;
  const poolAngle = Math.PI / 4;
  const poolGroup = new THREE.Group();
  poolGroup.position.set(poolCx, 0, poolCz);
  poolGroup.rotation.y = poolAngle;
  sc.add(poolGroup);

  const poolBase = new THREE.Mesh(createRoundedBoxGeo(poolW - 3.6, poolD - 3.6, 4.8, 5.8), glassLobbyMat);
  poolBase.position.y = 0.12;
  poolBase.castShadow = true;
  poolGroup.add(poolBase);
  const poolTrim = new THREE.Mesh(createRoundedBoxGeo(poolW + 0.4, poolD + 0.4, 0.42, 6.5), podiumWallMat);
  poolTrim.position.y = 4.85;
  poolGroup.add(poolTrim);
  const poolShell = new THREE.Mesh(createRoundedBoxGeo(poolW, poolD, poolH - 5.1, 6.5, 12), wallMat);
  poolShell.position.y = 5.1;
  poolShell.castShadow = true;
  poolShell.receiveShadow = true;
  poolGroup.add(poolShell);
  const poolL1 = new THREE.Mesh(createRoundedBoxGeo(poolW + 0.16, poolD + 0.16, 1.25, 6.58, 12, 0.4), louverMat);
  poolL1.position.y = 6.0;
  poolGroup.add(poolL1);
  const poolL2 = new THREE.Mesh(createRoundedBoxGeo(poolW + 0.16, poolD + 0.16, 1.3, 6.58, 12, 0.4), louverMat);
  poolL2.position.y = 11.4;
  poolGroup.add(poolL2);
  const poolParapet = new THREE.Mesh(createRoundedBoxGeo(poolW + 0.24, poolD + 0.24, 0.72, 6.6, 12, 0.6), P.whiteConcrete);
  poolParapet.position.y = poolH - 0.1;
  poolGroup.add(poolParapet);
  const poolRoof = new THREE.Mesh(box(poolW - 4.8, 0.18, poolD - 4.8, 0, poolH + 0.06, 0), P.slateGrey);
  poolGroup.add(poolRoof);
  const pSkyW: THREE.BufferGeometry[] = [];
  const pSkyG: THREE.BufferGeometry[] = [];
  const pTrim: THREE.BufferGeometry[] = [];
  for (let k = -1; k <= 1; k++) {
    buildSawtoothSkylightGeos(0, k * 13.0, poolH + 0.15, 36, 3.8, 1.4, pSkyW, pSkyG);
  }
  // Natatorium dehumidification vent hoods & thick NW entrance canopy + clad columns + brushed-aluminum double doors
  const pAlu: THREE.BufferGeometry[] = [];
  for (const vx of [-21, 21]) {
    pSkyW.push(box(2.2, 0.95, 2.0, vx, poolH + 0.62, -19.5));
    pTrim.push(box(2.44, 0.14, 2.24, vx, poolH + 1.15, -19.5));
  }
  pSkyW.push(box(13.2, 0.44, 3.6, 0, 4.35, -poolD / 2 + 0.05));
  pTrim.push(box(13.44, 0.10, 3.80, 0, 4.62, -poolD / 2 + 0.05));
  pSkyW.push(box(0.50, 3.88, 0.50, -5.8, 2.26, -poolD / 2 - 1.25));
  pSkyW.push(box(0.50, 3.88, 0.50, 5.8, 2.26, -poolD / 2 - 1.25));
  pTrim.push(box(0.68, 0.30, 0.68, -5.8, 0.25, -poolD / 2 - 1.25));
  pTrim.push(box(0.68, 0.30, 0.68, 5.8, 0.25, -poolD / 2 - 1.25));
  pAlu.push(box(7.8, 0.16, 0.24, 0, 3.35, -poolD / 2 + 1.72));
  pAlu.push(box(7.8, 0.12, 0.22, 0, 2.60, -poolD / 2 + 1.72));
  for (const u of [-3.8, -1.9, 0, 1.9, 3.8]) {
    pAlu.push(box(0.13, 3.24, 0.24, u, 1.74, -poolD / 2 + 1.72));
  }
  pAlu.push(box(0.055, 0.70, 0.10, -0.24, 1.20, -poolD / 2 + 1.58));
  pAlu.push(box(0.055, 0.70, 0.10, 0.24, 1.20, -poolD / 2 + 1.58));
  const poolPlaque = new THREE.Mesh(
    new THREE.PlaneGeometry(5.2, 0.92),
    new THREE.MeshBasicMaterial({ map: createEntrancePlaqueTex('游泳馆入口', 'NATATORIUM · A9') })
  );
  poolPlaque.rotation.y = Math.PI;
  poolPlaque.position.set(0, 4.78, -poolD / 2 - 1.82);
  poolGroup.add(poolPlaque);
  addMergedMesh(poolGroup, pSkyW, P.whiteConcrete, true);
  addMergedMesh(poolGroup, pTrim, P.mullion, true);
  addMergedMesh(poolGroup, pAlu, aluMat, true);
  addMergedMesh(poolGroup, pSkyG, skylightGlassMat, false);

  const poolSign = new THREE.Mesh(
    new THREE.PlaneGeometry(20, 5.2),
    new THREE.MeshBasicMaterial({ map: createBlueSignTex('游泳馆', 'NATATORIUM'), transparent: true })
  );
  poolSign.rotation.y = Math.PI;
  poolSign.position.set(0, 15.1, -poolD / 2 - 0.16);
  poolGroup.add(poolSign);

  registerBuilding(
    ctx,
    group,
    poolShell,
    { name: poolDef.name, tag: 'A9 · 游泳馆', desc: '恒温游泳馆（45°菱形立面），二层连廊直通体育馆。' },
    poolCx,
    poolCz,
    poolW * 1.32,
    poolD * 1.32,
    poolH,
    poolH + 4.8,
    true
  );
  ctx.collide.addOBB(poolCx, poolCz, poolW / 2, poolD / 2, poolAngle, poolH, poolDef.name);

  // ---- 5. Elevated 2F Podium Terrace, Neck Bridge & RESTORED 45°-Aligned Monumental Grand Staircase (0_0 X[858..881], Z[31..56]) ----
  const deckY = 4.6;
  const SQ2 = Math.SQRT1_2;
  const poolToWorld = (lx: number, lz: number): [number, number] => [
    poolCx + (lx + lz) * SQ2,
    poolCz + (-lx + lz) * SQ2,
  ];
  const placePoolAligned = (geo: THREE.BufferGeometry, lx: number, ly: number, lz: number) => {
    geo.rotateY(Math.PI / 4);
    const [wx, wz] = poolToWorld(lx, lz);
    geo.translate(wx, ly, wz);
    return geo;
  };

  // Single unified expanded 2F podium terrace across A9 Natatorium's south & SE flanks (deckY = 4.6m, 0_0 roi10 + roi11)
  // Connects 45° grand staircase top (873.0,54.5)->(881.3,46.1) seamlessly to A8 NE (865,69) & A8 East Annex north face (908.5,69), staying clear of east road (X < 944)
  const terracePoly: Array<[number, number]> = [
    [865.0, 69.0],
    [865.0, 60.2],
    [873.0, 60.2],
    [873.0, 54.5],
    [881.3, 46.1],
    [893.6, 50.5],
    [927.0, 17.0],
    [936.0, 25.0],
    [914.0, 55.0],
    [908.5, 69.0],
  ];
  const makeDeckExtrude = (pts: Array<[number, number]>, depth: number, yBot: number) => {
    const sh = new THREE.Shape();
    pts.forEach(([px, pz], idx) => (idx === 0 ? sh.moveTo(px, -pz) : sh.lineTo(px, -pz)));
    sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false });
    g.rotateX(-Math.PI / 2);
    g.translate(0, yBot, 0);
    return g;
  };
  trimGeos.push(makeDeckExtrude(terracePoly, 0.56, deckY - 0.56));
  railGeos.push(makeDeckExtrude(terracePoly, 0.14, deckY - 0.60));
  graniteGeos.push(makeDeckExtrude(terracePoly, 0.05, deckY - 0.04));

  for (const [cxP, czP] of [
    [876, 56],
    [884, 52],
    [894, 54],
    [894, 65],
    [867, 67],
    [877, 67],
    [906, 65],
    [912, 54],
    [922, 41],
    [931, 27],
  ] as const) {
    podiumGeos.push(box(0.95, deckY - 0.4, 0.95, cxP, (deckY - 0.4) / 2, czP));
  }
  // Small NW pavilion (0_0 exact X[760.0..765.5], Z[59.0..69.0])
  trimGeos.push(box(5.5, 4.2, 10.0, 762.75, 2.1, 64.0));
  roofMembraneGeos.push(box(5.9, 0.22, 10.4, 762.75, 4.31, 64.0));
  ctx.collide.addAABB(760.0, 765.5, 59.0, 69.0, 4.2, '体育馆西北小亭');

  const addBalustrade = (x0: number, z0: number, x1: number, z1: number, yBase: number) => {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    const ang = -Math.atan2(dz, dx);
    const panel = box(len, 1.15, 0.08);
    panel.rotateY(ang);
    panel.translate((x0 + x1) / 2, yBase + 0.575, (z0 + z1) / 2);
    railGlassGeos.push(panel);
    const topRail = box(len + 0.1, 0.12, 0.14);
    topRail.rotateY(ang);
    topRail.translate((x0 + x1) / 2, yBase + 1.18, (z0 + z1) / 2);
    railGeos.push(topRail);
    const nPosts = Math.max(2, Math.round(len / 2.6) + 1);
    for (let i = 0; i < nPosts; i++) {
      const t = i / (nPosts - 1);
      railGeos.push(box(0.08, 1.18, 0.08, x0 + dx * t, yBase + 0.59, z0 + dz * t));
    }
  };
  // Glass balustrades along all open exterior edges (leaving 45° stair opening & Annex wall clear!)
  addBalustrade(865.2, 60.2, 873.0, 60.2, deckY);
  addBalustrade(865.2, 60.2, 865.2, 68.8, deckY);
  addBalustrade(873.0, 54.5, 873.0, 60.2, deckY);
  addBalustrade(927.0, 17.0, 935.8, 25.0, deckY);
  addBalustrade(935.8, 25.0, 913.8, 55.0, deckY);
  addBalustrade(913.8, 55.0, 908.4, 68.8, deckY);

  // Restored 45°-Aligned Monumental Outdoor Grand Staircase parallel to A9 SW facade
  // NW ground start (858..866, 39..31) -> SE top edge flush with bridgePoly (873.0,54.5)->(881.3,46.1)
  const stairN = 20;
  const stairRise = deckY / stairN;
  const stairRun = 1.08;
  const stairW = 11.8;
  const stairZ0Local = -7.0;
  const stairXLocal = -41.0;
  const stairLenZ = stairN * stairRun; // 21.6m

  for (let i = 0; i < stairN; i++) {
    const h = (i + 1) * stairRise;
    const lzMid = stairZ0Local + (i + 0.5) * stairRun;
    graniteGeos.push(placePoolAligned(box(stairW, h, stairRun + 0.04), stairXLocal, h / 2, lzMid));
    stepNosingGeos.push(
      placePoolAligned(box(stairW, 0.045, 0.12), stairXLocal, h + 0.01, stairZ0Local + i * stairRun + 0.08)
    );
  }
  const stairPitch = -Math.atan2(deckY, stairLenZ);
  const stairSlopeLen = Math.hypot(deckY, stairLenZ);
  const lzCenter = stairZ0Local + stairLenZ / 2;

  // Sloped stringer cheek walls flanking the 45° grand staircase
  for (const lxWall of [stairXLocal - (stairW / 2 + 0.35), stairXLocal + (stairW / 2 + 0.35)]) {
    const wallSlope = box(0.68, 1.35, stairSlopeLen + 1.0);
    wallSlope.rotateX(stairPitch);
    trimGeos.push(placePoolAligned(wallSlope, lxWall, deckY * 0.5 + 0.12, lzCenter));
  }
  // 3 brushed stainless steel stair handrails (sides + center divider, stanchions cleanly seated inside treads)
  for (const lxRail of [stairXLocal - 5.4, stairXLocal, stairXLocal + 5.4]) {
    const hr = box(0.08, 0.08, stairSlopeLen + 0.2);
    hr.rotateX(stairPitch);
    railGeos.push(placePoolAligned(hr, lxRail, deckY * 0.5 + 0.96, lzCenter));
    for (let s = 1; s <= 4; s++) {
      const f = s / 4;
      railGeos.push(placePoolAligned(box(0.06, 0.92, 0.06), lxRail, f * deckY + 0.46, stairZ0Local + f * stairLenZ));
    }
  }

  const [stairOriginX, stairOriginZ] = poolToWorld(stairXLocal, stairZ0Local);
  ctx.collide.addSteps({
    x0: stairOriginX,
    z0: stairOriginZ,
    axis: 'z',
    dir: 1,
    ux: SQ2,
    uz: SQ2,
    n: stairN,
    rise: stairRise,
    run: stairRun,
    c0: -5.8,
    c1: 5.8,
    top: 'end',
    tag: '体育馆室外大台阶',
  });
  ctx.collide.addPlatformPoly(terracePoly, deckY, '游泳馆南侧二层扩建平台');
  ctx.collide.addPlatform(865, 908.5, 60, 69, deckY, '体育连廊二层平台');
  for (const lxWall of [stairXLocal - (stairW / 2 + 0.35), stairXLocal + (stairW / 2 + 0.35)]) {
    const [wxC, wzC] = poolToWorld(lxWall, lzCenter);
    ctx.collide.addOBB(wxC, wzC, 0.4, stairLenZ / 2 + 0.3, -Math.PI / 4, deckY + 0.6, '大台阶侧挡墙');
  }

  // ---- 6. Cluster B — 0_0 roi10 EXACT: 8 full basketball + 4 stacked mini + 1 east + 2 south teal courts ----
  const courtRedMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({ color: 0x9e3b34, roughness: 0.86 }),
    { preset: 'paver', tierGroup: 'full', worldScale: 0.44, normalStrength: 0.28, roughStrength: 0.22, albedoStrength: 0.10 }
  );
  const apronShape = new THREE.Shape();
  const courtFencePoly: Array<[number, number]> = [
    [773, 156],
    [888, 156],
    [888, 198],
    [868, 198],
    [868, 229],
    [814, 229],
    [814, 258],
    [774, 258],
  ];
  courtFencePoly.forEach(([px, pz], i) => {
    if (i === 0) apronShape.moveTo(px, -pz);
    else apronShape.lineTo(px, -pz);
  });
  apronShape.closePath();
  const apronGeo = new THREE.ShapeGeometry(apronShape);
  apronGeo.rotateX(-Math.PI / 2);
  apronGeo.translate(0, 0.055, 0);
  const apronMesh = new THREE.Mesh(apronGeo, courtRedMat);
  apronMesh.receiveShadow = true;
  sc.add(apronMesh);

  const bballMat = new THREE.MeshStandardMaterial({ map: createTealBasketballCourtTex(), roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const vballMat = new THREE.MeshStandardMaterial({ map: createTealVolleyballCourtTex(), roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const hoopGeos: THREE.BufferGeometry[] = [];
  const hoopBackGeos: THREE.BufferGeometry[] = [];
  const rimGeos: THREE.BufferGeometry[] = [];
  const hoopNetGeos: THREE.BufferGeometry[] = [];
  const courtNetGeos: THREE.BufferGeometry[] = [];
  const netTapeGeos: THREE.BufferGeometry[] = [];
  const antennaGeos: THREE.BufferGeometry[] = [];
  const courtAssets = getRealisticCourtAssets();

  // 2 main rows × 4 FULL FIBA teal basketball courts (X[775..842], Z[165..194] & Z[197..226])
  const mainBballXs = [782.3, 799.8, 817.3, 834.6];
  for (const rowCz of [179.4, 211.5]) {
    for (const cx2 of mainBballXs) {
      const cp = new THREE.Mesh(new THREE.PlaneGeometry(15.0, 28.4), bballMat);
      cp.rotation.x = -Math.PI / 2;
      cp.position.set(cx2, 0.09, rowCz);
      cp.receiveShadow = true;
      sc.add(cp);
      for (const sd of [-1, 1] as const) {
        pushRealisticHoop(
          { post: hoopGeos, board: hoopBackGeos, rim: rimGeos, hoopNet: hoopNetGeos },
          cx2,
          rowCz + sd * 14.3,
          'z',
          (sd > 0 ? -1 : 1) as 1 | -1
        );
      }
    }
  }
  // 4 stacked mini badminton courts + 1 east tennis court (10.7x23.2) + 2 south volleyball courts (8.9x17.7)
  const vCourts: Array<[number, number, number, number, 'badminton' | 'tennis' | 'volleyball']> = [
    [848.3, 171.6, 6.0, 13.2, 'badminton'],
    [848.3, 189.4, 6.0, 13.0, 'badminton'],
    [858.8, 171.4, 6.0, 13.0, 'badminton'],
    [858.8, 189.2, 6.0, 13.0, 'badminton'],
    [872.85, 180.2, 10.7, 23.2, 'tennis'],
    [783.15, 242.45, 8.9, 17.7, 'volleyball'],
    [800.45, 242.45, 8.7, 17.7, 'volleyball'],
  ];
  for (const [vx, vz, vw, vd, kind] of vCourts) {
    const vp = new THREE.Mesh(new THREE.PlaneGeometry(vw, vd), vballMat);
    vp.rotation.x = -Math.PI / 2;
    vp.position.set(vx, 0.09, vz);
    vp.receiveShadow = true;
    sc.add(vp);
    const spanW = vw * 0.90;
    const postH = kind === 'tennis' ? 1.08 : kind === 'badminton' ? 1.58 : 2.32;
    const netH = kind === 'tennis' ? 0.98 : kind === 'badminton' ? 0.76 : 1.0;
    const netTopY = kind === 'tennis' ? 1.03 : kind === 'badminton' ? 1.55 : 2.24;
    hoopGeos.push(box(0.08, postH, 0.08, vx - spanW / 2, postH / 2, vz));
    hoopGeos.push(box(0.08, postH, 0.08, vx + spanW / 2, postH / 2, vz));
    // Tensioned diamond-weave net + crisp white top headband tape
    courtNetGeos.push(new THREE.PlaneGeometry(spanW, netH).translate(vx, netTopY - netH / 2, vz));
    netTapeGeos.push(box(spanW + 0.04, 0.06, 0.04, vx, netTopY, vz));
    if (kind === 'tennis') {
      netTapeGeos.push(box(0.06, netH, 0.05, vx, netTopY - netH / 2, vz)); // center tension strap
    } else if (kind === 'volleyball') {
      antennaGeos.push(box(0.03, 0.80, 0.03, vx - spanW * 0.44, netTopY + 0.35, vz));
      antennaGeos.push(box(0.03, 0.80, 0.03, vx + spanW * 0.44, netTopY + 0.35, vz));
    }
  }
  addMergedMesh(sc, hoopGeos, courtAssets.postMat, true);
  addMergedMesh(sc, hoopBackGeos, courtAssets.boardMat, true);
  addMergedMesh(sc, rimGeos, courtAssets.rimMat, true);
  addMergedMesh(sc, hoopNetGeos, courtAssets.hoopNetMat, false);
  addMergedMesh(sc, courtNetGeos, courtAssets.courtNetMat, false);
  addMergedMesh(sc, netTapeGeos, courtAssets.tapeMat, false);
  addMergedMesh(sc, antennaGeos, courtAssets.antennaMat, false);

  // Exact stepped chain-link perimeter fence around Cluster B courts (h = 4.0m, north entrance gap at x∈[808,818])
  const chainTex = canvasTex(64, 64, (g2) => {
    g2.clearRect(0, 0, 64, 64);
    g2.strokeStyle = 'rgba(34, 88, 60, 0.96)';
    g2.lineWidth = 3.8;
    for (let i = -64; i < 128; i += 8) {
      g2.beginPath();
      g2.moveTo(i, 0);
      g2.lineTo(i + 64, 64);
      g2.stroke();
      g2.beginPath();
      g2.moveTo(i + 64, 0);
      g2.lineTo(i, 64);
      g2.stroke();
    }
  });
  chainTex.wrapS = chainTex.wrapT = THREE.RepeatWrapping;
  const fenceMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({ color: 0x31664d, roughness: 0.65 }),
    { preset: 'trim', tierGroup: 'full', worldScale: 0.82, normalStrength: 0.10, roughStrength: 0.18, albedoStrength: 0.0 }
  );
  const fenceTops: THREE.BufferGeometry[] = [];
  const fencePosts: InstTransform[] = [];
  const addFencePanel = (x0: number, z0: number, x1: number, z1: number, h = 4.0) => {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    const nPosts = Math.max(2, Math.round(len / 5) + 1);
    for (let i = 0; i < nPosts; i++) {
      const t = i / (nPosts - 1);
      fencePosts.push([x0 + dx * t, h / 2, z0 + dz * t, 0, 0, 0]);
    }
    const ct = chainTex.clone();
    ct.needsUpdate = true;
    ct.repeat.set(len / 2.4, h / 2.4);
    const cm = new THREE.MeshStandardMaterial({ map: ct, transparent: true, side: THREE.DoubleSide, roughness: 0.78, alphaTest: 0.15 });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(len, h), cm);
    mesh.position.set((x0 + x1) / 2, h / 2, (z0 + z1) / 2);
    mesh.rotation.y = -Math.atan2(dz, dx);
    sc.add(mesh);
    const rail = box(len, 0.11, 0.11);
    rail.rotateY(-Math.atan2(dz, dx));
    rail.translate((x0 + x1) / 2, h, (z0 + z1) / 2);
    fenceTops.push(rail);
    const midRail = box(len, 0.08, 0.08);
    midRail.rotateY(-Math.atan2(dz, dx));
    midRail.translate((x0 + x1) / 2, h * 0.5, (z0 + z1) / 2);
    fenceTops.push(midRail);
  };
  // North edge split for entry gate at x ∈ [808, 818]
  addFencePanel(773, 156, 808, 156);
  addFencePanel(818, 156, 888, 156);
  for (let i = 1; i < courtFencePoly.length; i++) {
    const a = courtFencePoly[i];
    const b = courtFencePoly[(i + 1) % courtFencePoly.length];
    addFencePanel(a[0], a[1], b[0], b[1]);
  }
  sc.add(instG(box(0.11, 4.0, 0.11), fenceMat, fencePosts));
  addMergedMesh(sc, fenceTops, fenceMat, false);

  // Court floodlight masts along N/mid/S fence
  const courtLampMat = new THREE.MeshStandardMaterial({ color: 0xe6ebf0, emissive: new THREE.Color(0xfff4d8), emissiveIntensity: 0, roughness: 0.45 });
  ctx.nightMats.push({ mat: courtLampMat, night: 2.2 });
  const courtPoleGeo = mergeGeos([box(0.24, 10.5, 0.24, 0, 5.25, 0), box(1.8, 0.2, 0.6, 0, 10.5, 0)]);
  const courtLampTrs: InstTransform[] = [
    [774, 0, 155, 0, 0, 0],
    [826, 0, 155, 0, 0, 0],
    [878, 0, 155, 0, 0, 0],
    [774, 0, 224, 0, 0, 0],
    [826, 0, 224, 0, 0, 0],
    [790, 0, 248, 0, 0, 0],
  ];
  sc.add(instG(courtPoleGeo, P.mullion, courtLampTrs));
  sc.add(instG(box(1.5, 0.18, 0.45, 0, 10.35, 0), courtLampMat, courtLampTrs));

  if (mullionPosts.length) sc.add(instG(box(0.45, 6.2, 0.45), P.mullion, mullionPosts));
  addMergedMesh(sc, trimGeos, P.whiteConcrete, true);
  addMergedMesh(sc, podiumGeos, podiumWallMat, true);
  addMergedMesh(sc, roofWhiteGeos, P.whiteConcrete, true);
  addMergedMesh(sc, roofMembraneGeos, P.slateGrey, false);
  addMergedMesh(sc, glassGeos, skylightGlassMat, false);
  addMergedMesh(sc, railGeos, P.mullion, true);
  addMergedMesh(sc, aluGeos, aluMat, true);
  addMergedMesh(sc, railGlassGeos, M.glass, false);
  addMergedMesh(sc, graniteGeos, P.plazaStone, true);
  addMergedMesh(sc, stepNosingGeos, P.darkGranite, false);
}
