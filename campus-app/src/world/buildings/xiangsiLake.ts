import * as THREE from 'three';
import { attachPbrSet } from '../../engine/pbrLibrary';
import { attachWorldDetailPbr } from '../../engine/worldDetailPbr';
import { canvasTex, createRoofTextTex } from '../../engine/stylizedTextures';
import { campusWaterBodies, motto, WATER_Y } from '../layout';
import { attachHeroGlb } from '../heroModelLoader';
// Native 1:1 Xiangsi Lake landscape (ZERO runInZoneSpace, ZERO fake west ponds)
import type { CampusContext } from '../types';
import { addMergedMesh, box, instG, mergeGeos, type InstTransform } from './architecturalKit';

/**
 * Generates crisp canvas texture for the FRONT of 「聚力筑梦」纪念墙:
 * off-white circular XJUT emblem + 3 paragraphs describing the 31-university aid mission.
 */
function createWallFrontTex(): THREE.CanvasTexture {
  const tex = canvasTex(512, 420, (g, w, h) => {
    g.fillStyle = '#efe5cf';
    g.fillRect(0, 0, w, h);

    // Top circular XJUT 2024 emblem
    const ex = w / 2;
    const ey = 92;
    g.strokeStyle = '#9e6234';
    g.lineWidth = 6;
    g.beginPath();
    g.arc(ex, ey, 62, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = '#faf5ea';
    g.fill();
    g.stroke();
    g.lineWidth = 3;
    g.beginPath();
    g.arc(ex, ey, 43, 0, Math.PI * 2);
    g.stroke();

    // Inner mountain + lotus/book + 2024 emblem motif
    g.fillStyle = '#8b4e24';
    g.beginPath();
    g.moveTo(ex - 26, ey + 14);
    g.lineTo(ex - 10, ey - 16);
    g.lineTo(ex, ey + 2);
    g.lineTo(ex + 12, ey - 20);
    g.lineTo(ex + 26, ey + 14);
    g.closePath();
    g.fill();
    g.font = 'bold 14px serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('新疆工业学院', ex, ey - 50);
    g.font = 'bold 11px sans-serif';
    g.fillText('2024 · XJUT', ex, ey + 50);

    // 3 paragraphs of commemorative aid inscription
    g.fillStyle = '#3d3934';
    g.font = '18px "Microsoft YaHei", "PingFang SC", sans-serif';
    const lines = [
      '昆仑巍巍，塔里木畔。三十一所高校',
      '以「组团式」格局聚力援建新疆工业',
      '学院，共筑南疆工学新重镇。',
      '自二〇二四年启航以来，各校名师',
      '荟萃、学科共建、薪火相传，同绘',
      '扎根边疆、矢志报国的育人华章。',
      '特立此墙，铭记三十一校深情厚谊，',
      '勉励新工学子砺志笃行，聚力筑梦！',
    ];
    lines.forEach((ln, idx) => {
      g.fillText(ln, w / 2, 188 + idx * 27);
    });
  });
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates crisp canvas texture for the BACK of 「聚力筑梦」纪念墙:
 * copper-bronze title + symmetrical heart-shaped matrix of 32 colored university emblems.
 */
function createWallBackTex(): THREE.CanvasTexture {
  const tex = canvasTex(512, 420, (g, w, h) => {
    g.fillStyle = '#efe5cf';
    g.fillRect(0, 0, w, h);

    // Upper copper-bronze title
    g.fillStyle = '#9c5b2e';
    g.font = 'bold 46px "KaiTi", "STKaiti", "Microsoft YaHei", serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('聚 力 筑 梦', w / 2, 52);

    // Heart-shaped parametric emblem matrix (31 partner schools around perimeter + 1 XJUT crest at cleft)
    const cx = w / 2;
    const cy = 248;
    const emblemColors = ['#1854a4', '#b82924', '#187c5a', '#c97a16', '#5e3b9c', '#1a759f', '#9b2226'];
    const total = 31;
    for (let i = 0; i < total; i++) {
      // Heart curve t in [0, 2PI]
      const t = (i / total) * Math.PI * 2;
      const hx = 16 * Math.pow(Math.sin(t), 3);
      const hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
      const ex = cx + hx * 10.6;
      const ey = cy + hy * 7.8;
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(ex, ey, 14, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = emblemColors[i % emblemColors.length];
      g.lineWidth = 3.5;
      g.stroke();
      g.fillStyle = emblemColors[i % emblemColors.length];
      g.beginPath();
      g.arc(ex, ey, 6.5, 0, Math.PI * 2);
      g.fill();
    }
    // Central-top dark-blue XJUT emblem inside heart cleft
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(cx, cy - 26, 22, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#154b96';
    g.lineWidth = 5;
    g.stroke();
    g.fillStyle = '#154b96';
    g.font = 'bold 12px sans-serif';
    g.fillText('XJUT', cx, cy - 25);
  });
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPlinthTitleTex(): THREE.CanvasTexture {
  const tex = canvasTex(512, 128, (g, w, h) => {
    g.fillStyle = '#383d43';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#be7e43';
    g.font = 'bold 74px "KaiTi", "STKaiti", "Microsoft YaHei", serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('聚 力 筑 梦', w / 2, h / 2 + 4);
  });
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createEpdmTrackTex(baseHex: string, speckHex: string, darkHex: string): THREE.CanvasTexture {
  const tex = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = baseHex;
    g.fillRect(0, 0, w, h);
    let seed = baseHex.charCodeAt(1) * 131 + baseHex.charCodeAt(2) * 17;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 9000; i++) {
      const x = rnd() * w;
      const y = rnd() * h;
      const r = 1.2 + rnd() * 2.8;
      g.fillStyle = rnd() > 0.42 ? speckHex : darkHex;
      g.globalAlpha = 0.34 + rnd() * 0.36;
      g.fillRect(x, y, r, r);
    }
    g.globalAlpha = 1.0;
  });
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.5, 2.5);
  return tex;
}

function createEpdmBumpTex(): THREE.CanvasTexture {
  const tex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#808080';
    g.fillRect(0, 0, w, h);
    let seed = 4219;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 4200; i++) {
      const v = Math.floor(70 + rnd() * 115);
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(rnd() * w, rnd() * h, 1.4, 1.4);
    }
  });
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  return tex;
}

function createLakeBoardwalkWoodTex(): THREE.CanvasTexture {
  const tex = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#9c6c42';
    g.fillRect(0, 0, w, h);
    const planks = 8;
    const pw = w / planks;
    for (let i = 0; i < planks; i++) {
      const shade = (i % 3 === 0 ? 10 : i % 2 === 0 ? -8 : 3);
      g.fillStyle = `rgb(${156 + shade},${108 + Math.floor(shade * 0.7)},${66 + Math.floor(shade * 0.5)})`;
      g.fillRect(i * pw, 0, pw - 2, h);
      g.fillStyle = 'rgba(42,26,14,0.55)';
      g.fillRect((i + 1) * pw - 2, 0, 2, h);
      g.strokeStyle = 'rgba(65,38,18,0.16)';
      g.lineWidth = 1.5;
      for (let s = 0; s < 14; s++) {
        const x = i * pw + 4 + ((s * 7 + i * 13) % (pw - 8));
        g.beginPath();
        g.moveTo(x, 0);
        g.bezierCurveTo(x + (s % 2 ? 3 : -3), h * 0.33, x + (s % 2 ? -2 : 2), h * 0.66, x, h);
        g.stroke();
      }
    }
  });
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

function createPlazaGraniteTileTex(): THREE.CanvasTexture {
  const tex = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#d4d6d8';
    g.fillRect(0, 0, w, h);
    const cols = 4;
    const rows = 4;
    const cw = w / cols;
    const ch = h / rows;
    let seed = 8831;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const delta = Math.floor((rnd() - 0.5) * 18);
        g.fillStyle = `rgb(${210 + delta},${212 + delta},${215 + delta})`;
        g.fillRect(c * cw + 2, r * ch + 2, cw - 4, ch - 4);
      }
    }
    for (let i = 0; i < 2400; i++) {
      const v = Math.floor(175 + rnd() * 55);
      g.fillStyle = `rgba(${v},${v},${v},0.16)`;
      g.fillRect(rnd() * w, rnd() * h, 1.8, 1.8);
    }
    g.strokeStyle = 'rgba(110,115,122,0.52)';
    g.lineWidth = 3;
    for (let c = 0; c <= cols; c++) {
      g.beginPath();
      g.moveTo(c * cw, 0);
      g.lineTo(c * cw, h);
      g.stroke();
    }
    for (let r = 0; r <= rows; r++) {
      g.beginPath();
      g.moveTo(0, r * ch);
      g.lineTo(w, r * ch);
      g.stroke();
    }
  });
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  return tex;
}

export function buildXiangsiLakeLandscape(ctx: CampusContext, g: THREE.Object3D) {
  const plazaTileTex = createPlazaGraniteTileTex();
  const stoneLightMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({
      map: plazaTileTex,
      color: 0xffffff,
      roughness: 0.80,
      bumpMap: plazaTileTex,
      bumpScale: 0.025,
    }),
    { preset: 'paver', tierGroup: 'core', worldScale: 0.42, normalStrength: 0.30, roughStrength: 0.24, albedoStrength: 0.14 }
  );
  const stoneMidMat = attachWorldDetailPbr(
    attachPbrSet(
      new THREE.MeshStandardMaterial({ color: 0xb6bcc2, roughness: 0.84 }),
      'granite',
      { repeatX: 6, repeatY: 6, useDiff: true, colorTint: 0xb6bcc2, normalScale: 0.42, roughness: 0.84 }
    ),
    { preset: 'granite', tierGroup: 'core', worldScale: 0.40, normalStrength: 0.24, roughStrength: 0.22, albedoStrength: 0.14 }
  );
  const cobbleMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({ color: 0xa69f93, roughness: 0.92 }),
    { preset: 'granite', tierGroup: 'full', worldScale: 0.55, normalStrength: 0.35, roughStrength: 0.28, albedoStrength: 0.18 }
  );
  const bermGrassMat = attachPbrSet(
    new THREE.MeshStandardMaterial({ color: 0x5aa236, roughness: 0.92 }),
    'grass',
    { repeatX: 10, repeatY: 10, useDiff: true, colorTint: 0x5aa236, normalScale: 0.32, roughness: 0.92 }
  );
  ctx.grassMats.push(bermGrassMat);
  const darkRoofMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({ color: 0x3b4048, roughness: 0.72 }),
    { preset: 'granite', tierGroup: 'full', worldScale: 0.50, normalStrength: 0.26, roughStrength: 0.22, albedoStrength: 0.12 }
  );
  const terracottaPavMat = attachPbrSet(
    new THREE.MeshStandardMaterial({ color: 0xdc6852, roughness: 0.76 }),
    'brick',
    { repeatX: 5, repeatY: 3, useDiff: true, colorTint: 0xdc6852, normalScale: 0.42, roughness: 0.76 }
  );
  const crimsonRedMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({ color: 0xb92924, roughness: 0.48 }),
    { preset: 'stucco', tierGroup: 'full', worldScale: 0.55, normalStrength: 0.18, roughStrength: 0.16, albedoStrength: 0.08 }
  );
  const creamWallMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({ color: 0xefe5cf, roughness: 0.74 }),
    { preset: 'stucco', tierGroup: 'core', worldScale: 0.45, normalStrength: 0.20, roughStrength: 0.18, albedoStrength: 0.10 }
  );
  const charcoalPlinthMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({ color: 0x383d43, roughness: 0.78 }),
    { preset: 'granite', tierGroup: 'core', worldScale: 0.45, normalStrength: 0.24, roughStrength: 0.22, albedoStrength: 0.12 }
  );
  const boardwalkWoodTex = createLakeBoardwalkWoodTex();
  const woodDarkMat = new THREE.MeshStandardMaterial({
    map: boardwalkWoodTex,
    color: 0xffffff,
    roughness: 0.74,
    bumpMap: boardwalkWoodTex,
    bumpScale: 0.03,
  });
  const glassRailMat = new THREE.MeshStandardMaterial({
    color: 0x90cce6,
    roughness: 0.1,
    metalness: 0.25,
    transparent: true,
    opacity: 0.62,
  });
  const trackBump = createEpdmBumpTex();
  const redTrackMat = new THREE.MeshStandardMaterial({
    map: createEpdmTrackTex('#b34b3c', '#df7d6a', '#6b2018'),
    bumpMap: trackBump,
    bumpScale: 0.065,
    roughness: 0.86,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const blueStripeMat = new THREE.MeshStandardMaterial({
    map: createEpdmTrackTex('#2d72a6', '#67b0e0', '#163c5e'),
    bumpMap: trackBump,
    bumpScale: 0.06,
    roughness: 0.84,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const trackLineMat = new THREE.MeshStandardMaterial({
    color: 0xf4f2ea,
    roughness: 0.76,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const uplightMat = new THREE.MeshStandardMaterial({
    color: 0xffdfb0,
    emissive: new THREE.Color(0xffb44b),
    emissiveIntensity: 0,
    roughness: 0.35,
  });
  ctx.nightMats.push({ mat: uplightMat, night: 1.9 });

  const stoneGeos: THREE.BufferGeometry[] = [];
  const cobbleGeos: THREE.BufferGeometry[] = [];
  const bermGeos: THREE.BufferGeometry[] = [];
  const bridgeGeos: THREE.BufferGeometry[] = [];
  const deckGeos: THREE.BufferGeometry[] = [];
  const redPillarGeos: THREE.BufferGeometry[] = [];
  const pavRedGeos: THREE.BufferGeometry[] = [];
  const creamGeos: THREE.BufferGeometry[] = [];
  const plinthGeos: THREE.BufferGeometry[] = [];
  const uplightGeos: THREE.BufferGeometry[] = [];
  const trackRedGeos: THREE.BufferGeometry[] = [];
  const trackBlueGeos: THREE.BufferGeometry[] = [];
  const trackLineGeos: THREE.BufferGeometry[] = [];
  const darkGeos: THREE.BufferGeometry[] = [];
  const glassGeos: THREE.BufferGeometry[] = [];
  const terraGeos: THREE.BufferGeometry[] = [];

  // =========================================================================
  // 1. 聚力筑梦纪念墙 — 迁至食堂正南十字路口 (139, 168) 东南象限西北顶角 (158, 184)，正面朝西北 45° 对向路口
  // =========================================================================
  {
    const wallGrp = new THREE.Group();
    wallGrp.position.set(158, 0, 184);
    wallGrp.rotation.y = -Math.PI * 0.75; // +Z local front faces NW (-0.707, -0.707) toward crossroads!

    const wallApronGeos = [box(12.4, 0.17, 6.0, 0, 0.085, 0)];
    const wallCurbGeos = [box(12.8, 0.11, 6.4, 0, 0.055, 0)];
    plinthGeos.push(box(7.8, 0.52, 1.05, 0, 0.34, 0));
    const titlePlaneFront = new THREE.Mesh(
      new THREE.PlaneGeometry(4.2, 0.44),
      new THREE.MeshStandardMaterial({ map: createPlinthTitleTex(), roughness: 0.55 })
    );
    titlePlaneFront.position.set(0, 0.34, 0.535);
    wallGrp.add(titlePlaneFront);

    creamGeos.push(box(3.4, 2.65, 0.44, 0, 1.92, 0));
    creamGeos.push(new THREE.CylinderGeometry(0.95, 0.95, 0.44, 24).rotateX(Math.PI / 2).translate(0, 3.24, 0));
    const frontFace = new THREE.Mesh(new THREE.PlaneGeometry(3.26, 2.68), new THREE.MeshStandardMaterial({ map: createWallFrontTex(), roughness: 0.6 }));
    frontFace.position.set(0, 2.23, 0.23);
    wallGrp.add(frontFace);
    const backFace = new THREE.Mesh(new THREE.PlaneGeometry(3.26, 2.68), new THREE.MeshStandardMaterial({ map: createWallBackTex(), roughness: 0.6 }));
    backFace.position.set(0, 2.23, -0.23);
    backFace.rotation.y = Math.PI;
    wallGrp.add(backFace);

    const addWingCols = (side: -1 | 1, count: number, startX: number) => {
      for (let i = 0; i < count; i++) {
        const px = startX + side * (i * 0.145);
        const h = 1.9 + ((i * 37 + (side > 0 ? 11 : 3)) % 7) * 0.22;
        redPillarGeos.push(box(0.135, h, 0.34, px, 0.6 + h / 2, ((i % 3) - 1) * 0.11));
      }
    };
    addWingCols(-1, 14, -1.78);
    addWingCols(1, 17, 1.78);
    uplightGeos.push(box(6.6, 0.06, 0.12, 0, 0.63, 0.46), box(6.6, 0.06, 0.12, 0, 0.63, -0.46));
    addMergedMesh(wallGrp, wallApronGeos, stoneLightMat, false, true);
    addMergedMesh(wallGrp, wallCurbGeos, stoneMidMat, false, true);
    addMergedMesh(wallGrp, plinthGeos, charcoalPlinthMat, true, true);
    addMergedMesh(wallGrp, creamGeos, creamWallMat, true, true);
    addMergedMesh(wallGrp, redPillarGeos, crimsonRedMat, true, true);
    addMergedMesh(wallGrp, uplightGeos, uplightMat, false, false);

    const wallPick = new THREE.Mesh(box(7.8, 3.6, 1.4, 0, 1.8, 0), new THREE.MeshBasicMaterial({ visible: false }));
    wallGrp.add(wallPick);
    wallPick.userData.info = { name: '聚力筑梦纪念墙', tag: '援建地标 · 食堂南路口', desc: '位于食堂南十字路口西北顶角（励学楼东面北口），铭记 31 所高校组团援建历程。' };
    ctx.pickables.push(wallPick);
    ctx.labels.push({ name: '聚力筑梦墙', x: 158, y: 5.4, z: 184 });
    ctx.collide.addOBB(158, 184, 4.1, 0.9, Math.PI * 0.75, 3.8, '聚力筑梦纪念墙');
    g.add(wallGrp);
  }

  // =========================================================================
  // 1b. 励学楼东面林荫读书园林（X[150..248], Z[180..298]）：鹅卵石曲径、木格栅读书亭、长椅与花坛
  // =========================================================================
  {
    const gardenStoneGeos: THREE.BufferGeometry[] = [
      box(22, 0.14, 22, 158, 0.07, 184), // 聚力筑梦墙前导广场
    ];
    const gardenWoodGeos: THREE.BufferGeometry[] = [];
    const gardenTurfGeos: THREE.BufferGeometry[] = [
      box(78, 0.08, 92, 198, 0.04, 240), // top y=0.08m, cleanly below gravel bed y=0.122m & cobbles y=0.143m
    ];
    // Continuous curved crushed-gravel bed + closely-packed warm sandstone cobbles (NOT sparse floating discs!)
    const gardenBedGeos: THREE.BufferGeometry[] = [];
    const gardenCobbleGeos: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 68; i++) {
      const t = i / 67;
      const px = 162 + t * 82 + Math.sin(t * Math.PI * 1.8) * 9;
      const pz = 189 + t * 92;
      const nextT = Math.min(1, t + 0.02);
      const nx = 162 + nextT * 82 + Math.sin(nextT * Math.PI * 1.8) * 9;
      const nz = 189 + nextT * 92;
      const yaw = Math.atan2(nx - px, nz - pz);
      const bed = box(3.4, 0.08, 2.5, 0, 0, 0);
      bed.rotateY(yaw);
      bed.translate(px, 0.082, pz);
      gardenBedGeos.push(bed);
      const rowOff = (i % 2 === 0 ? -0.62 : 0.62);
      for (const side of [-0.65, 0.65]) {
        const sx = px + Math.cos(yaw) * (side + rowOff * 0.25);
        const sz = pz - Math.sin(yaw) * (side + rowOff * 0.25);
        const cob = box(0.95 + (i % 3) * 0.14, 0.07, 0.72 + ((i + 1) % 2) * 0.14, 0, 0, 0);
        cob.rotateY(yaw + ((i % 5) - 2) * 0.09);
        cob.translate(sx, 0.108, sz);
        gardenCobbleGeos.push(cob);
      }
    }
    addMergedMesh(g, gardenBedGeos, new THREE.MeshStandardMaterial({ color: 0xb7ab98, roughness: 0.96 }), false, true);
    addMergedMesh(g, gardenCobbleGeos, new THREE.MeshStandardMaterial({ color: 0xd4c2a3, roughness: 0.88 }), false, true);
    // Timber reading pergola at (200, 236) + 2 benches
    const pgX = 200, pgZ = 236;
    gardenStoneGeos.push(box(12.4, 0.16, 7.6, pgX, 0.08, pgZ));
    for (const dx of [-5.2, 0, 5.2]) {
      for (const dz of [-3.0, 3.0]) {
        gardenWoodGeos.push(box(0.28, 3.4, 0.28, pgX + dx, 1.78, pgZ + dz));
      }
    }
    for (let sx = -5.4; sx <= 5.45; sx += 0.85) {
      gardenWoodGeos.push(box(0.16, 0.22, 7.0, pgX + sx, 3.55, pgZ));
    }
    gardenWoodGeos.push(box(3.4, 0.09, 0.55, pgX - 2.6, 0.50, pgZ));
    gardenWoodGeos.push(box(3.4, 0.09, 0.55, pgX + 2.6, 0.50, pgZ));
    ctx.benches?.push(
      { x: pgX - 2.6, z: pgZ, yaw: 0, label: '励学东园读书廊架' },
      { x: pgX + 2.6, z: pgZ, yaw: 0, label: '励学东园读书廊架' }
    );
    // Raised 3D stone planter beds with dark soil, layered green foliage & vibrant multi-tone flower crowns ON TOP (clearly visible!)
    const soilGeos: THREE.BufferGeometry[] = [];
    const shrubGeos: THREE.BufferGeometry[] = [];
    const flowerPinkGeos: THREE.BufferGeometry[] = [];
    const flowerGoldGeos: THREE.BufferGeometry[] = [];
    const flowerLavGeos: THREE.BufferGeometry[] = [];
    for (const [fx, fz] of [[184, 214], [214, 218], [184, 256], [218, 256]] as const) {
      // True hollow stone planter rim (outer r=3.55, inner hole r=3.02, top y=0.56) so soil NEVER shares coplanar top face!
      const rimShape = new THREE.Shape();
      rimShape.absarc(0, 0, 3.55, 0, Math.PI * 2, false);
      const rimHole = new THREE.Path();
      rimHole.absarc(0, 0, 3.02, 0, Math.PI * 2, true);
      rimShape.holes.push(rimHole);
      const rimGeo = new THREE.ExtrudeGeometry(rimShape, { depth: 0.56, bevelEnabled: false, curveSegments: 20 });
      rimGeo.rotateX(-Math.PI / 2);
      rimGeo.translate(fx, 0, fz);
      gardenStoneGeos.push(rimGeo);
      soilGeos.push(new THREE.CylinderGeometry(3.00, 3.00, 0.46, 18).translate(fx, 0.25, fz)); // top y=0.48m, recessed 8cm below rim!
      for (let bi = 0; bi < 14; bi++) {
        const ang = (bi / 14) * Math.PI * 2;
        const rr = 0.85 + (bi % 3) * 0.72;
        const sx = fx + Math.cos(ang) * rr;
        const sz = fz + Math.sin(ang) * rr;
        const bush = new THREE.IcosahedronGeometry(0.46 + (bi % 2) * 0.12, 1);
        bush.scale(1.15, 0.78, 1.1);
        bush.translate(sx, 0.72 + (bi % 2) * 0.10, sz);
        shrubGeos.push(bush);
        // Nestle vivid flower blossoms snugly onto the foliage crowns (never floating!)
        const fGeo = new THREE.IcosahedronGeometry(0.26 + (bi % 2) * 0.06, 1);
        fGeo.scale(1.15, 0.68, 1.15);
        fGeo.translate(sx + Math.cos(ang + 0.3) * 0.10, 0.98 + (bi % 2) * 0.08, sz + Math.sin(ang + 0.3) * 0.10);
        (bi % 3 === 0 ? flowerPinkGeos : bi % 3 === 1 ? flowerGoldGeos : flowerLavGeos).push(fGeo);
      }
    }
    // Flanking shaded bench resting cleanly on its own sandstone patio pad beside the garden path
    gardenStoneGeos.push(box(4.4, 0.12, 2.6, 188, 0.08, 226));
    gardenWoodGeos.push(box(2.8, 0.12, 0.62, 188, 0.52, 226));
    gardenWoodGeos.push(box(0.18, 0.48, 0.52, 186.9, 0.26, 226));
    gardenWoodGeos.push(box(0.18, 0.48, 0.52, 189.1, 0.26, 226));
    addMergedMesh(g, gardenTurfGeos, new THREE.MeshStandardMaterial({
      color: 0x4b7f3a,
      roughness: 0.96,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    }), false, true);
    addMergedMesh(g, gardenStoneGeos, stoneLightMat, false, true);
    addMergedMesh(g, gardenWoodGeos, woodDarkMat, true, true);
    addMergedMesh(g, soilGeos, new THREE.MeshStandardMaterial({ color: 0x4d3a2c, roughness: 0.96 }), false, true);
    addMergedMesh(g, shrubGeos, new THREE.MeshStandardMaterial({ color: 0x3b7032, roughness: 0.92 }), true, true);
    addMergedMesh(g, flowerPinkGeos, new THREE.MeshStandardMaterial({ color: 0xd96884, roughness: 0.84 }), true, true);
    addMergedMesh(g, flowerGoldGeos, new THREE.MeshStandardMaterial({ color: 0xe8b23b, roughness: 0.84 }), true, true);
    addMergedMesh(g, flowerLavGeos, new THREE.MeshStandardMaterial({ color: 0x9472cc, roughness: 0.84 }), true, true);
  }
  // North lakeside viewing plaza (now open lakeside terrace after moving wall to NW crossroads!)
  stoneGeos.push(box(34, 0.14, 33, 402, 0.07, 201.5));

  // =========================================================================
  // 2. 相思湖立石 (SW corner of SE white-tile plaza X[385..419], Z[185..218], y=0.14)
  // =========================================================================
  {
    const cx = 389.6;
    const cz = 213.4;
    stoneGeos.push(box(5.4, 0.42, 4.4, cx, 0.25, cz));
    const peakGeo = new THREE.CylinderGeometry(0.65, 1.45, 2.8, 6);
    peakGeo.rotateY(Math.PI / 6); // align flat broad hex face perpendicular to local +Z
    peakGeo.scale(1.18, 1, 0.62);
    peakGeo.rotateY(Math.PI * 0.75); // broad face points NE (+X, -Z) toward plaza visitors
    peakGeo.translate(cx, 1.85, cz);
    const monoMat = attachWorldDetailPbr(
      new THREE.MeshStandardMaterial({ color: 0xc29b5b, roughness: 0.88, flatShading: true }),
      { preset: 'granite', tierGroup: 'core' }
    );
    const mono = new THREE.Mesh(peakGeo, monoMat);
    mono.castShadow = mono.receiveShadow = true;
    g.add(mono);
    const stTex = createRoofTextTex(motto.lake, '#b81d18');
    const plaqueH = 2.05;
    const plaqueW = (plaqueH * 144) / (96 * 3 + 48);
    // Flat NE face slope at mid-height: z_bot=0.7786, z_mid=0.5638, z_top=0.3490 -> tilt=-0.1522 rad
    const plaqueGrp = new THREE.Group();
    plaqueGrp.rotation.order = 'YXZ';
    plaqueGrp.rotation.y = Math.PI * 0.75;
    plaqueGrp.rotation.x = -0.1522;
    const faceOffset = 0.565;
    plaqueGrp.position.set(cx + Math.SQRT1_2 * faceOffset, 1.85, cz - Math.SQRT1_2 * faceOffset);

    // Carved dark stone outer frame + recessed light limestone tablet backing behind crisp vermilion text
    const frameMesh = new THREE.Mesh(
      new THREE.BoxGeometry(plaqueW + 0.16, plaqueH + 0.16, 0.04),
      new THREE.MeshStandardMaterial({ color: 0x5c4632, roughness: 0.86 })
    );
    frameMesh.position.z = 0.02;
    frameMesh.castShadow = frameMesh.receiveShadow = true;
    plaqueGrp.add(frameMesh);

    const tabletMesh = new THREE.Mesh(
      new THREE.BoxGeometry(plaqueW + 0.06, plaqueH + 0.06, 0.025),
      new THREE.MeshStandardMaterial({ color: 0xd8d2c6, roughness: 0.78 })
    );
    tabletMesh.position.z = 0.039;
    tabletMesh.receiveShadow = true;
    plaqueGrp.add(tabletMesh);

    const stm = new THREE.Mesh(
      new THREE.PlaneGeometry(plaqueH, plaqueW),
      new THREE.MeshStandardMaterial({
        map: stTex,
        transparent: true,
        roughness: 0.68,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      })
    );
    stm.rotation.z = Math.PI / 2;
    stm.position.z = 0.060;
    plaqueGrp.add(stm);
    g.add(plaqueGrp);
    ctx.collide.addAABB(386.9, 392.3, 211.2, 215.6, 3.4, '相思湖立石');
  }

  // =========================================================================
  // 3. Full 0_0 Xiangsi Lake Surroundings (3 Islets, 2 Pavilions, 5 Bridges, Dock, East Amphitheater & Dual Footpath Loops)
  // =========================================================================
  const isletTreeTrs: InstTransform[] = [];
  const addIslet = (ix: number, iz: number, rx: number, rz: number, nTrees: number, tag: string) => {
    const cob = new THREE.CylinderGeometry(rx + 0.9, rx + 2.0, 0.88, 18);
    cob.scale(1, 1, rz / rx);
    cob.translate(ix, -0.12, iz);
    cobbleGeos.push(cob);
    const top = new THREE.CylinderGeometry(rx - 0.5, rx + 0.4, 0.65, 18);
    top.scale(1, 1, rz / rx);
    top.translate(ix, 0.42, iz);
    bermGeos.push(top);
    for (let ti = 0; ti < nTrees; ti++) {
      const ang = (ti / nTrees) * Math.PI * 2 + 0.4;
      isletTreeTrs.push([ix + Math.cos(ang) * rx * 0.45, 0.68, iz + Math.sin(ang) * rz * 0.45, 0, ang, 0, 0.92, 0.92, 0.92]);
    }
    ctx.collide.addAABB(ix - rx, ix + rx, iz - rz, iz + rz, 1.5, tag);
  };
  addIslet(381, 230, 4.2, 4.0, 2, '相思湖西北小岛');
  addIslet(379.5, 269, 9.2, 6.8, 5, '相思湖西南小岛');
  addIslet(249.5, 249, 2.8, 3.8, 1, '相思湖西盆小岛');

  // West waterfront plaza off A10 (roi09w: X[202..229], Z[246..256]) + SE trapezoidal plaza (519, 298) + NE terrace (522, 196)
  stoneGeos.push(box(27, 0.14, 10, 215.5, 0.07, 251));
  stoneGeos.push(box(26, 0.14, 22, 519, 0.07, 298));
  stoneGeos.push(box(15, 0.14, 8, 522.5, 0.07, 196));
  stoneGeos.push(box(6, 0.12, 20, 523, 0.06, 182));

  // Helper to lay segmented footpaths along polylines (optional world-space UV tiling & clean non-overshooting ends!)
  const addPathRibbon = (
    pts: Array<[number, number]>,
    width: number,
    y: number,
    target: THREE.BufferGeometry[],
    uvTileMeters = 0,
    trimEnds = false
  ) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b2 = pts[i + 1];
      const len = Math.hypot(b2[0] - a[0], b2[1] - a[1]);
      if (len < 0.2) continue;
      const ang = -Math.atan2(b2[1] - a[1], b2[0] - a[0]);
      const extStart = trimEnds && i === 0 ? 0 : 0.25;
      const extEnd = trimEnds && i === pts.length - 2 ? 0 : 0.25;
      const segLen = len + extStart + extEnd;
      const seg = box(segLen, 0.06, width);
      if (uvTileMeters > 0) {
        const uv = seg.attributes.uv as THREE.BufferAttribute;
        const uScale = segLen / uvTileMeters;
        const vScale = Math.max(0.4, width / uvTileMeters);
        for (let k = 0; k < uv.count; k++) {
          uv.setXY(k, uv.getX(k) * uScale, uv.getY(k) * vScale);
        }
        uv.needsUpdate = true;
      }
      const dx = (b2[0] - a[0]) / len;
      const dz = (b2[1] - a[1]) / len;
      const shift = (extEnd - extStart) * 0.5;
      seg.rotateY(ang);
      seg.translate((a[0] + b2[0]) / 2 + dx * shift, y, (a[1] + b2[1]) / 2 + dz * shift);
      target.push(seg);
    }
  };
  // Helper: right-hand inward normal offset along CW north->east->SE lakeside path (points strictly lakeward!)
  const offsetPolylineInward = (pts: Array<[number, number]>, dist: number): Array<[number, number]> => {
    const n = pts.length;
    const norms: Array<[number, number]> = [];
    for (let i = 0; i < n - 1; i++) {
      const dx = pts[i + 1][0] - pts[i][0];
      const dz = pts[i + 1][1] - pts[i][1];
      const len = Math.hypot(dx, dz) || 1;
      norms.push([-dz / len, dx / len]);
    }
    return pts.map(([x, z], i) => {
      if (i === 0) return [x + norms[0][0] * dist, z + norms[0][1] * dist];
      if (i === n - 1) return [x + norms[n - 2][0] * dist, z + norms[n - 2][1] * dist];
      const n0 = norms[i - 1];
      const n1 = norms[i];
      let bx = n0[0] + n1[0];
      let bz = n0[1] + n1[1];
      const bl = Math.hypot(bx, bz);
      if (bl < 1e-4) return [x + n0[0] * dist, z + n0[1] * dist];
      bx /= bl;
      bz /= bl;
      const denom = bx * n0[0] + bz * n0[1];
      const scale = Math.min(1.5, Math.max(0.6, 1 / Math.max(0.35, denom)));
      return [x + bx * dist * scale, z + bz * dist * scale];
    });
  };
  // Exact 3DGS two-segment lakeside red/blue track (roi09 + roi09w):
  // - Removes erroneous west overshoot (X < 303)
  // - Breaks cleanly at central north white-tile plaza (X[385..419])
  // - Outer Red lane (2.4m) + Inner Blue lane (1.2m, strictly lakeward!) + crisp white lane divider
  const trackWestNorth: Array<[number, number]> = [
    [303, 187], [320, 188], [353, 178], [384.6, 189],
  ];
  const trackEastSE: Array<[number, number]> = [
    [419.4, 188], [433, 188], [474, 206], [490, 202], [504, 188], [512, 185], [564, 186],
    [577, 191], [587, 202], [593, 218], [594, 232], [587, 245], [576, 255], [563, 265],
    [555, 275], [548, 298],
  ];
  for (const segPts of [trackWestNorth, trackEastSE]) {
    addPathRibbon(segPts, 2.4, 0.112, trackRedGeos, 2.4, true);
    addPathRibbon(offsetPolylineInward(segPts, 1.85), 1.2, 0.116, trackBlueGeos, 2.0, true);
    addPathRibbon(offsetPolylineInward(segPts, 1.22), 0.1, 0.12, trackLineGeos, 0, true);
  }

  // Inner white stone lakeside loops & south promenade
  const innerStoneLoops: Array<Array<[number, number]>> = [
    [[218, 265], [245, 261], [268, 269], [282, 282], [294, 295], [315, 304], [345, 308], [368, 305], [395, 293], [425, 283], [458, 284], [472, 285], [495, 283], [502, 262]],
    [[285, 222], [308, 218], [336, 204], [352, 217]],
    [[419, 211], [445, 208], [464, 198]],
    [[502, 262], [525, 278], [548, 270], [566, 252], [582, 238]],
    [[270, 218], [292, 218], [292, 248], [270, 248], [270, 218]],
  ];
  innerStoneLoops.forEach((lp) => addPathRibbon(lp, 2.2, 0.105, stoneGeos));

  // Clean procedural Chinese octagonal-inspired pavilion (replaces broken hero_pavilion.glb whose Blender plinth/ridge axes were flipped!)
  const addPavilion = (px: number, pz: number, scale: number, tag: string) => {
    const sG: THREE.BufferGeometry[] = [];
    const cobG: THREE.BufferGeometry[] = [];
    const rG: THREE.BufferGeometry[] = [];
    const dG: THREE.BufferGeometry[] = [];
    const tG: THREE.BufferGeometry[] = [];
    const goldG: THREE.BufferGeometry[] = [];
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xd8a848, roughness: 0.30, metalness: 0.72, envMapIntensity: 1.4 });

    // Ground stone courtyard apron + two-tier granite plinth + 4-side flush entry steps
    cobG.push(new THREE.CylinderGeometry(6.8 * scale, 7.0 * scale, 0.16, 16).translate(px, 0.08, pz));
    sG.push(box(9.6 * scale, 0.32, 9.6 * scale, px, 0.24, pz));
    sG.push(box(8.2 * scale, 0.26, 8.2 * scale, px, 0.53, pz));
    for (const [sx, sz, sw, sd] of [
      [0, -4.9 * scale, 2.8 * scale, 0.85 * scale],
      [0, 4.9 * scale, 2.8 * scale, 0.85 * scale],
      [-4.9 * scale, 0, 0.85 * scale, 2.8 * scale],
      [4.9 * scale, 0, 0.85 * scale, 2.8 * scale],
    ] as const) {
      sG.push(box(sw, 0.26, sd, px + sx, 0.16, pz + sz));
    }

    // 8 crimson round columns on stone drum bases + perimeter beams + warm wood beauty benches
    const ringR = 3.15 * scale;
    const pts: Array<[number, number, number]> = [];
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const cx = px + Math.cos(ang) * ringR;
      const cz = pz + Math.sin(ang) * ringR;
      pts.push([cx, cz, ang]);
      sG.push(new THREE.CylinderGeometry(0.28 * scale, 0.34 * scale, 0.28, 12).translate(cx, 0.80, cz));
      rG.push(new THREE.CylinderGeometry(0.18 * scale, 0.21 * scale, 3.05, 14).translate(cx, 2.44, cz));
      goldG.push(box(0.60 * scale, 0.26, 0.60 * scale, cx, 3.88, cz));
    }
    for (let i = 0; i < 8; i++) {
      const a = pts[i];
      const b2 = pts[(i + 1) % 8];
      const mx = (a[0] + b2[0]) * 0.5;
      const mz = (a[1] + b2[1]) * 0.5;
      const segLen = Math.hypot(b2[0] - a[0], b2[1] - a[1]);
      const yaw = -Math.atan2(b2[1] - a[1], b2[0] - a[0]);
      rG.push(box(segLen + 0.12, 0.34, 0.28 * scale).rotateY(yaw).translate(mx, 4.10, mz));
      dG.push(box(segLen - 0.1, 0.16, 0.20 * scale).rotateY(yaw).translate(mx, 3.74, mz));
      // Seating bench & low backrest rail on 4 alternating sides (leaves 4 cardinal entryways open!)
      if (i % 2 === 1) {
        dG.push(box(segLen - 0.35, 0.10, 0.48 * scale).rotateY(yaw).translate(mx, 1.06, mz));
        dG.push(box(segLen - 0.35, 0.08, 0.10 * scale).rotateY(yaw).translate(mx, 1.56, mz));
        for (const u of [-0.32, 0.32]) {
          const lx = mx + (b2[0] - a[0]) * u;
          const lz = mz + (b2[1] - a[1]) * u;
          rG.push(box(0.10, 0.90, 0.10).translate(lx, 1.12, lz));
        }
      }
    }

    // Two-tier octagonal terracotta hip roof + golden finial (proper Y-up geometry, zero flipped spikes!)
    tG.push(new THREE.CylinderGeometry(3.2 * scale, 5.45 * scale, 1.45 * scale, 8, 1).rotateY(Math.PI / 8).translate(px, 4.92 + 0.12, pz));
    rG.push(new THREE.CylinderGeometry(3.1 * scale, 3.1 * scale, 0.42 * scale, 8).rotateY(Math.PI / 8).translate(px, 5.84, pz));
    tG.push(new THREE.ConeGeometry(3.85 * scale, 2.35 * scale, 8).rotateY(Math.PI / 8).translate(px, 6.95, pz));
    goldG.push(new THREE.CylinderGeometry(0.18 * scale, 0.36 * scale, 0.42 * scale, 12).translate(px, 8.15, pz));
    goldG.push(new THREE.SphereGeometry(0.24 * scale, 12, 10).translate(px, 8.48, pz));

    addMergedMesh(g, cobG, cobbleMat, false, true);
    addMergedMesh(g, sG, stoneLightMat, true, true);
    addMergedMesh(g, rG, crimsonRedMat, true, true);
    addMergedMesh(g, dG, woodDarkMat, true, true);
    addMergedMesh(g, tG, terracottaPavMat, true, true);
    addMergedMesh(g, goldG, goldMat, true, true);
    ctx.collide.addAABB(px - 3.9 * scale, px + 3.9 * scale, pz - 3.9 * scale, pz + 3.9 * scale, 5.8, tag);
  };
  // West peninsula courtyard pavilion (roi09: (350.5, 245)) + West Basin square gazebo (roi09w: (246, 263.5))
  addPavilion(350.5, 245, 1.05, '相思湖西半岛亭');
  addPavilion(246, 263.5, 0.72, '相思湖西盆四角亭');

  // South square viewing dock/pier (roi09: X[466..478], Z[261..278], flush stem walkway connecting south promenade Z=285->278!)
  {
    const deckTop = 0.54;
    const dockMinZ = 261.0;
    const dockMaxZ = 278.0;
    const dockD = dockMaxZ - dockMinZ;
    const dockCz = (dockMinZ + dockMaxZ) / 2;
    // Main wide viewing deck extending out over water (Z=261..278) + flush connecting stem walkway (Z=278..288)
    deckGeos.push(box(12.0, 0.24, dockD, 472, deckTop - 0.12, dockCz));
    deckGeos.push(box(6.0, 0.24, 12.0, 472, deckTop - 0.12, 284.0));
    // Gentle transition stone step down to south stone promenade (Z=290)
    stoneGeos.push(box(6.2, 0.18, 2.2, 472, 0.22, 290.6));
    stoneGeos.push(box(6.2, 0.10, 1.6, 472, 0.08, 292.2));
    // Heavy pilings driven cleanly into lakebed (y=-1.2..deckTop-0.2)
    for (const dx of [-5.4, -1.8, 1.8, 5.4]) {
      for (const dz of [-7.6, -2.5, 2.5, 7.6]) {
        deckGeos.push(box(0.32, 1.65, 0.32, 472 + dx, -0.46, dockCz + dz));
      }
    }
    for (const dx of [-2.4, 2.4]) {
      for (const pz of [280.5, 285.5, 289.0]) {
        deckGeos.push(box(0.28, 1.25, 0.28, 472 + dx, -0.18, pz));
      }
    }
    // Full wooden balustrades (top handrail + mid-rail + closely spaced stanchion posts + base shoes)
    const addDockRail = (x0: number, z0: number, x1: number, z1: number) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const ang = -Math.atan2(z1 - z0, x1 - x0);
      const mx = (x0 + x1) / 2;
      const mz = (z0 + z1) / 2;
      deckGeos.push(box(len + 0.16, 0.10, 0.16).rotateY(ang).translate(mx, deckTop + 0.98, mz));
      deckGeos.push(box(len + 0.06, 0.06, 0.09).rotateY(ang).translate(mx, deckTop + 0.56, mz));
      deckGeos.push(box(len + 0.06, 0.06, 0.09).rotateY(ang).translate(mx, deckTop + 0.24, mz));
      const n = Math.max(2, Math.round(len / 1.8));
      for (let i = 0; i <= n; i++) {
        const u = i / n;
        const px = x0 + (x1 - x0) * u;
        const pz = z0 + (z1 - z0) * u;
        deckGeos.push(box(0.14, 1.02, 0.14, px, deckTop + 0.51, pz));
        deckGeos.push(box(0.22, 0.08, 0.22, px, deckTop + 0.04, pz));
      }
    };
    addDockRail(466.15, dockMinZ + 0.15, 477.85, dockMinZ + 0.15);
    addDockRail(466.15, dockMinZ + 0.15, 466.15, dockMaxZ - 0.15);
    addDockRail(477.85, dockMinZ + 0.15, 477.85, dockMaxZ - 0.15);
    addDockRail(466.15, dockMaxZ - 0.15, 469.1, dockMaxZ - 0.15);
    addDockRail(474.9, dockMaxZ - 0.15, 477.85, dockMaxZ - 0.15);
    addDockRail(469.1, dockMaxZ, 469.1, 289.2);
    addDockRail(474.9, dockMaxZ, 474.9, 289.2);
    ctx.collide.addPlatform(466, 478, dockMinZ, dockMaxZ, deckTop, '相思湖南观景台');
    ctx.collide.addPlatform(469, 475, dockMaxZ, 290, deckTop, '相思湖南观景引桥');
  }

  // East semicircular stepped amphitheater (roi09: cx=564, cz=227, radius ~12-15m)
  {
    const ax = 564;
    const az = 227;
    for (let ti = 0; ti < 4; ti++) {
      const rIn = 9.5 + ti * 1.45;
      const rOut = rIn + 1.4;
      const h = 0.28 + ti * 0.36;
      const segs = 12;
      for (let si = 0; si < segs; si++) {
        const a0 = -Math.PI * 0.45 + (si / segs) * Math.PI * 0.9;
        const a1 = -Math.PI * 0.45 + ((si + 1) / segs) * Math.PI * 0.9;
        const am = (a0 + a1) / 2;
        const arcW = rOut * (a1 - a0) + 0.2;
        const st = box(rOut - rIn + 0.1, h, arcW);
        st.rotateY(-am);
        st.translate(ax + Math.cos(am) * ((rIn + rOut) / 2), h / 2, az + Math.sin(am) * ((rIn + rOut) / 2));
        stoneGeos.push(st);
      }
    }
    ctx.collide.addAABB(568, 578, 214, 240, 1.8, '相思湖东半圆观景台');
  }

  // Helper to place stone arched pedestrian bridges with Blender hero_arch_bridge.glb hot-swap
  const addArchBridge = (x0: number, z0: number, x1: number, z1: number, width: number, tag: string) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const mx = (x0 + x1) / 2;
    const mz = (z0 + z1) / 2;
    const ang = -Math.atan2(z1 - z0, x1 - x0);
    const fb = new THREE.Group();
    const sG: THREE.BufferGeometry[] = [];
    const dG: THREE.BufferGeometry[] = [];
    const deck = box(len + 0.8, 0.34, width);
    deck.rotateY(ang);
    deck.translate(mx, 0.62, mz);
    sG.push(deck);
    for (const sd of [-1, 1]) {
      const rail = box(len + 0.6, 0.16, 0.22);
      rail.rotateY(ang);
      rail.translate(mx + Math.sin(ang) * sd * (width * 0.46), 1.48, mz + Math.cos(ang) * sd * (width * 0.46));
      dG.push(rail);
    }
    addMergedMesh(fb, sG, stoneLightMat, false, true);
    addMergedMesh(fb, dG, woodDarkMat, true, true);
    g.add(fb);
    attachHeroGlb({
      url: './assets/models/hero_arch_bridge.glb',
      parent: g,
      position: [mx, 0.02, mz],
      rotationY: ang,
      scale: [len / 12.0, 1.0, width / 3.4],
      fallback: fb,
    });
    const minX = Math.min(x0, x1) - width * 0.5;
    const maxX = Math.max(x0, x1) + width * 0.5;
    const minZ = Math.min(z0, z1) - width * 0.5;
    const maxZ = Math.max(z0, z1) + width * 0.5;
    ctx.collide.addPlatform(minX, maxX, minZ, maxZ, 0.82, tag);
  };
  // All 5 surveyed Xiangsi Lake bridges (roi09 + roi09w exact)
  // East neck 3-pier granite causeway bridge (replaces stretched 37.5m single hero arch!)
  {
    const x0 = 490, z0 = 213, x1 = 496, z1 = 250;
    const len = Math.hypot(x1 - x0, z1 - z0);
    const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
    const ang = -Math.atan2(z1 - z0, x1 - x0);
    const deck = box(len + 1.0, 0.36, 3.6);
    deck.rotateY(ang);
    deck.translate(mx, 0.62, mz);
    stoneGeos.push(deck);
    for (let pi = 0; pi <= 4; pi++) {
      const u = pi / 4;
      const px = x0 + (x1 - x0) * u;
      const pz = z0 + (z1 - z0) * u;
      const pier = box(1.2, 1.4, 3.2);
      pier.rotateY(ang);
      pier.translate(px, -0.02, pz);
      stoneGeos.push(pier);
      for (const sd of [-1, 1]) {
        const post = box(0.24, 1.05, 0.24);
        post.rotateY(ang);
        post.translate(px + Math.sin(ang) * sd * 1.62, 1.24, pz + Math.cos(ang) * sd * 1.62);
        darkGeos.push(post);
      }
    }
    for (const sd of [-1, 1]) {
      const rail = box(len + 0.8, 0.14, 0.18);
      rail.rotateY(ang);
      rail.translate(mx + Math.sin(ang) * sd * 1.62, 1.62, mz + Math.cos(ang) * sd * 1.62);
      bridgeGeos.push(rail);
      const midRail = box(len + 0.8, 0.08, 0.12);
      midRail.rotateY(ang);
      midRail.translate(mx + Math.sin(ang) * sd * 1.62, 1.18, mz + Math.cos(ang) * sd * 1.62);
      darkGeos.push(midRail);
    }
    ctx.collide.addPlatform(487, 499, 212, 251, 0.8, '相思湖东颈步桥');
  }
  stoneGeos.push(box(12, 0.18, 16, 498, 0.09, 253)); // east bridge south oval landing
  addArchBridge(347, 219, 363, 211, 3.0, '相思湖西北桥');
  addArchBridge(347, 279, 360, 279, 3.0, '相思湖西南桥');
  addArchBridge(280, 191, 280, 205, 3.6, '相思湖西一桥');
  addArchBridge(244, 228, 256, 228, 3.6, '相思湖西二桥');

  // Continuous raised stone embankment coping + river-cobble shore revetment along ALL 3 Xiangsi Lake polygons
  campusWaterBodies.slice(0, 3).forEach((wb) => {
    const pts = wb.pts;
    for (let i = 0; i < pts.length; i++) {
      const [p0x, p0z] = pts[i];
      const [p1x, p1z] = pts[(i + 1) % pts.length];
      const segLen = Math.hypot(p1x - p0x, p1z - p0z);
      if (segLen < 0.5) continue;
      const ang = -Math.atan2(p1z - p0z, p1x - p0x);
      const nx = -(p1z - p0z) / segLen;
      const nz = (p1x - p0x) / segLen;
      const mx = (p0x + p1x) / 2;
      const mz = (p0z + p1z) / 2;
      // Skip shoreline stone/cobble blocks where the South viewing dock spans out over the water
      if (mx > 464.5 && mx < 479.5 && mz > 260.0 && mz < 290.0) continue;
      const cg = box(segLen + 1.2, 0.24, 1.8);
      cg.rotateY(ang);
      cg.translate(mx + nx * 0.6, 0.06, mz + nz * 0.6);
      cobbleGeos.push(cg);
      const sg = box(segLen + 1.0, 0.18, 0.7);
      sg.rotateY(ang);
      sg.translate(mx + nx * 0.12, 0.15, mz + nz * 0.12);
      stoneGeos.push(sg);
    }
  });
  // Lakeside spots migrated into authentic botany.js trees via ctx.extraTrees (no scalloped mushroom dome blobs!)
  const willowSpots: Array<[number, number, number]> = [
    [232, 232, 1.0], [268, 212, 0.96], [318, 190, 1.0], [372, 206, 1.08],
    [448, 202, 1.05], [520, 202, 1.02], [562, 244, 1.0], [526, 272, 1.06],
    [438, 288, 1.1], [344, 294, 0.98], [280, 288, 0.95],
  ];
  willowSpots.forEach(([wx, wz, sc]) => {
    ctx.extraTrees.push([wx, wz, sc]);
  });
  void attachHeroGlb;
  void isletTreeTrs;

  // ---- 相思湖浮水荷叶、粉色荷花/花苞与岸边摇曳芦苇（仿「榕川大学」日落湖景前景） ----
  const padTrs: InstTransform[] = [];
  const blossomTrs: InstTransform[] = [];
  const stemTrs: InstTransform[] = [];
  const reedTrs: InstTransform[] = [];
  let lSeed = 4201;
  const lr = () => {
    lSeed = (lSeed * 1103515245 + 12345) & 0x7fffffff;
    return lSeed / 0x7fffffff;
  };
  const isInsideLake = (px: number, pz: number, poly: Array<[number, number]>) => {
    let ins = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, zi] = poly[i];
      const [xj, zj] = poly[j];
      if ((zi > pz) !== (zj > pz) && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-9) + xi) ins = !ins;
    }
    return ins;
  };
  // 排除所有观景木栈道、引桥、剧场、拱桥及西侧广场（+2.2m 安全边距），严禁水生植物穿甲板
  const isInsideDeck = (px: number, pz: number) =>
    (px > 459 && px < 485 && pz > 259 && pz < 309) ||
    (px > 545 && px < 585 && pz > 205 && pz < 252) ||
    (px > 483 && px < 507 && pz > 206 && pz < 264) ||
    (px > 342 && px < 368 && pz > 205 && pz < 286) ||
    (px > 200 && px < 286 && pz > 186 && pz < 260);
  campusWaterBodies.slice(0, 3).forEach((wb) => {
    const pts = wb.pts;
    let cx = 0; let cz = 0;
    for (const [px, pz] of pts) { cx += px; cz += pz; }
    cx /= pts.length; cz /= pts.length;
    for (let i = 0; i < pts.length; i++) {
      const [p0x, p0z] = pts[i];
      const [p1x, p1z] = pts[(i + 1) % pts.length];
      const mx = (p0x + p1x) * 0.5;
      const mz = (p0z + p1z) * 0.5;
      const dx = cx - mx;
      const dz = cz - mz;
      const dLen = Math.hypot(dx, dz) || 1;
      // 岸边丰满芦苇簇（7叶片弯曲丛，密植浅水边 0.4~2.2m，严格避开栈道与桥台）
      for (let ri = 0; ri < 5; ri++) {
        const rx = mx + (dx / dLen) * (0.4 + lr() * 1.8) + (lr() - 0.5) * 3.8;
        const rz = mz + (dz / dLen) * (0.4 + lr() * 1.8) + (lr() - 0.5) * 3.8;
        if (isInsideDeck(rx, rz)) continue;
        const rh = 1.0 + lr() * 0.72;
        reedTrs.push([rx, WATER_Y + 0.02, rz, 0, lr() * Math.PI * 2, 0, 0.9 + lr() * 0.4, rh, 0.9 + lr() * 0.4]);
      }
      // 浅水区成片浮水荷叶与醒目粉色荷花/花苞（严格避开栈道与桥台）
      const lx0 = mx + (dx / dLen) * (2.6 + lr() * 7.5);
      const lz0 = mz + (dz / dLen) * (2.6 + lr() * 7.5);
      for (let k = 0; k < 9; k++) {
        const px = lx0 + (lr() - 0.5) * 6.4;
        const pz = lz0 + (lr() - 0.5) * 6.4;
        if (!isInsideLake(px, pz, pts) || isInsideDeck(px, pz)) continue;
        const psc = 0.76 + lr() * 0.62;
        padTrs.push([px, WATER_Y + 0.04, pz, 0, lr() * Math.PI * 2, 0, psc, 1, psc]);
        if (k === 0 || k === 2 || k === 5) {
          const stemH = 0.45 + lr() * 0.55;
          stemTrs.push([px, WATER_Y + stemH * 0.5, pz, (lr() - 0.5) * 0.14, 0, (lr() - 0.5) * 0.14, 1, stemH, 1]);
          blossomTrs.push([px, WATER_Y + stemH + 0.08, pz, 0, lr() * Math.PI * 2, 0, 1.35 + lr() * 0.55, 1.45 + lr() * 0.5, 1.35 + lr() * 0.55]);
        }
      }
    }
  });
  const lotusPadGeo = new THREE.CircleGeometry(0.78, 12, 0.22, Math.PI * 1.86);
  lotusPadGeo.rotateX(-Math.PI / 2);
  const lotusPadMat = new THREE.MeshStandardMaterial({ color: 0x3b7f36, roughness: 0.54, side: THREE.DoubleSide });
  ctx.grassMats.push(lotusPadMat);
  if (padTrs.length) {
    const padMesh = instG(lotusPadGeo, lotusPadMat, padTrs);
    padMesh.castShadow = false;
    g.add(padMesh);
  }
  const stemGeo = new THREE.CylinderGeometry(0.018, 0.028, 1.0, 5);
  const stemMat = new THREE.MeshStandardMaterial({ color: 0x386634, roughness: 0.8 });
  if (stemTrs.length) {
    const stemMesh = instG(stemGeo, stemMat, stemTrs);
    stemMesh.castShadow = false;
    g.add(stemMesh);
  }
  const blossomGeo = mergeGeos([
    new THREE.ConeGeometry(0.18, 0.24, 6).rotateX(Math.PI).translate(0, 0.02, 0),
    new THREE.ConeGeometry(0.13, 0.26, 6).translate(0, 0.10, 0),
    new THREE.SphereGeometry(0.055, 6, 5).translate(0, 0.16, 0),
  ]);
  const blossomMat = new THREE.MeshStandardMaterial({
    color: 0xf69ebc,
    emissive: new THREE.Color(0x6e243e),
    emissiveIntensity: 0.22,
    roughness: 0.44,
  });
  if (blossomTrs.length) {
    const blossomMesh = instG(blossomGeo, blossomMat, blossomTrs);
    blossomMesh.castShadow = false;
    g.add(blossomMesh);
  }
  // 7 叶片自然弯曲芦苇丛（远看成片翠绿芦苇带）
  const reedBlades: THREE.BufferGeometry[] = [];
  for (let bi = 0; bi < 7; bi++) {
    const ang = (bi / 7) * Math.PI * 2 + (bi % 2) * 0.2;
    const bh = 0.95 + (bi % 3) * 0.22;
    const blade = new THREE.PlaneGeometry(0.095, bh, 1, 2);
    blade.translate(0, bh * 0.5, 0);
    blade.rotateX(0.18 + (bi % 2) * 0.16);
    blade.rotateY(ang);
    blade.translate(Math.cos(ang) * 0.14, 0, Math.sin(ang) * 0.14);
    reedBlades.push(blade);
  }
  const reedGeo = mergeGeos(reedBlades);
  const reedMat = new THREE.MeshStandardMaterial({ color: 0x5c8240, roughness: 0.82, side: THREE.DoubleSide });
  ctx.grassMats.push(reedMat);
  if (reedTrs.length) {
    const reedMesh = instG(reedGeo, reedMat, reedTrs);
    reedMesh.castShadow = false;
    g.add(reedMesh);
  }

  addMergedMesh(g, stoneGeos, stoneLightMat, false, true);
  addMergedMesh(g, bridgeGeos, stoneMidMat, true, true);
  addMergedMesh(g, cobbleGeos, cobbleMat, false, true);
  addMergedMesh(g, bermGeos, bermGrassMat, false, true);
  addMergedMesh(g, deckGeos, woodDarkMat, true, true);
  addMergedMesh(g, pavRedGeos, crimsonRedMat, true, true);
  addMergedMesh(g, darkGeos, darkRoofMat, true, true);
  addMergedMesh(g, glassGeos, glassRailMat, false, false);
  addMergedMesh(g, terraGeos, terracottaPavMat, false, true);
  addMergedMesh(g, trackRedGeos, redTrackMat, false, true);
  addMergedMesh(g, trackBlueGeos, blueStripeMat, false, true);
  addMergedMesh(g, trackLineGeos, trackLineMat, false, true);
}
