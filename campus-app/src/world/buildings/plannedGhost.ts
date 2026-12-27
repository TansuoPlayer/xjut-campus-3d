import * as THREE from 'three';
import type { CampusContext, CampusLabel } from '../types';
import { box, mergeGeos } from './architecturalKit';

/**
 * Builds the 2-draw-call translucent ice-blue massing + crisp cyan wireframe outline
 * for all Phase-1 reserve & Phase-2 planned unbuilt buildings (`E2`, `E3/E4`, `B10`, `C1–C15`, `D8`, `C13`),
 * aligned cleanly with campus roads and non-colliding so exploration remains unobstructed.
 */
export function buildPlannedGhostDistrict(
  ctx: CampusContext,
  parent: THREE.Object3D
): { setVisible: (on: boolean) => void } {
  const ghostGroup = new THREE.Group();
  ghostGroup.name = 'plannedGhostDistrict';
  parent.add(ghostGroup);

  const volGeos: THREE.BufferGeometry[] = [];
  const edgeCoords: number[] = [];

  const pushVolume = (geo: THREE.BufferGeometry) => {
    const eg = new THREE.EdgesGeometry(geo, 18);
    const pos = eg.attributes.position;
    if (pos) {
      for (let i = 0; i < pos.count; i++) {
        edgeCoords.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      }
    }
    eg.dispose();
    volGeos.push(geo);
  };

  const pushBox = (w: number, h: number, d: number, x: number, z: number, base = 0) => {
    pushVolume(box(w, h, d, x, base + h / 2, z));
  };

  const pushGroundPoly = (pts: Array<[number, number]>, y = 0.28) => {
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      edgeCoords.push(a[0], y, a[1], b[0], y, b[1]);
    }
  };

  const pushHollowCourt = (
    cx: number,
    cz: number,
    w: number,
    d: number,
    h: number,
    wingW: number,
    openSouth = false
  ) => {
    const halfW = w / 2;
    const halfD = d / 2;
    pushBox(w, h, wingW, cx, cz - halfD + wingW / 2);
    if (!openSouth) {
      pushBox(w, h, wingW, cx, cz + halfD - wingW / 2);
    }
    const sideLen = d - (openSouth ? wingW : wingW * 2);
    const sideCz = openSouth ? cz + wingW / 2 : cz;
    pushBox(wingW, h, sideLen, cx - halfW + wingW / 2, sideCz);
    pushBox(wingW, h, sideLen, cx + halfW - wingW / 2, sideCz);
  };

  // 1. E2 丝路国际教育学院（对齐新坐标系东北生态预留地块，完全避让 NE_CURVE_PTS 弯道与北环路 z=-176）
  const towerG = new THREE.CylinderGeometry(18.5, 19.0, 34.0, 12);
  towerG.translate(726, 17.0, -112);
  pushVolume(towerG);
  const crownG = new THREE.CylinderGeometry(13.8, 14.2, 3.8, 12);
  crownG.translate(726, 35.9, -112);
  pushVolume(crownG);
  pushBox(40, 6.4, 32, 764, -116);
  pushGroundPoly([
    [692, -148],
    [792, -148],
    [792, -86],
    [692, -86],
  ]);

  // E3 数据中心（严格对准学校派出所南墙 Z=-121 正南侧空地 X[968..1024], Z[-115..-69]，东邻东外环绿化带、西邻东内环路 X=956）
  pushBox(36, 12.0, 24, 995, -92);
  pushBox(16, 2.8, 10, 995, -92, 12.0);
  pushGroundPoly([
    [968, -115],
    [1024, -115],
    [1024, -69],
    [968, -69],
  ]);

  // 2. 西侧扩展：B10 大学生活动中心（按图书馆/弘毅楼同级尺度 76×74m，落位于西主干道 x=-388 以西、第三小学以北预留地块）
  pushHollowCourt(-458, -100, 76, 74, 16.5, 14, false);
  pushBox(36, 13.5, 24, -458, -100);
  pushGroundPoly([
    [-502, -142],
    [-414, -142],
    [-414, -58],
    [-502, -58],
  ]);

  // 3. 南侧二/三期规划区（严格按一期实测建筑 1:1 尺度与南北对称布局：励学楼 z=252 为中轴，北大门 z=-188 与南校门 z=692 距中轴同为 440m）
  // C1–C4 二期教学实验楼群（对齐一期 A1/A2/B1/B2 同级 90×84m 尺度与东西对称轴线）
  pushHollowCourt(-84, 412, 90, 84, 20.5, 18, true);
  pushHollowCourt(84, 412, 90, 84, 20.5, 18, true);
  pushHollowCourt(-84, 578, 90, 84, 20.5, 18, false);
  pushHollowCourt(84, 578, 90, 84, 20.5, 18, false);

  // C13 南校门标志门廊（正对北大门 x=-2.4，落位于 z=692，与北大门 z=-188 距励学楼 z=252 同为 440m，同为 96×12.6×18.5m 门楼尺度）
  const southGateX = -2.4;
  const southGateZ = 692;
  for (const dx of [-40, -14, 14, 40]) {
    pushBox(6.2, 14.8, 8.6, southGateX + dx, southGateZ);
  }
  pushBox(96.0, 3.7, 12.6, southGateX, southGateZ, 14.8);

  // C11 / D8 二期食堂与综合楼（对齐一期食堂 A10 53.5×78m 实测尺度与 x=220 轴线）
  pushBox(56, 18.5, 80, 220, 418);
  pushBox(64, 19.5, 76, 220, 598);

  // C5–C10 6 栋二/三期宿舍组团（严格复刻一期榴园宿舍 77×125m×19.25m 实测尺寸与 x=353 / 461.5 / 570.5 轴线）
  for (const dx of [353, 461.5, 570.5]) {
    pushHollowCourt(dx, 418, 77, 125, 19.25, 14, true);
    pushHollowCourt(dx, 598, 77, 125, 19.25, 14, false);
  }

  // C15 二/三期工程训练中心（对齐东运动场 x=705.5 轴线，南北双组团大尺度对称布局）
  pushHollowCourt(705.5, 418, 92, 110, 18.5, 18, true);
  pushHollowCourt(705.5, 590, 92, 96, 18.5, 18, false);

  pushGroundPoly([
    [-148, 346],
    [768, 346],
    [768, 704],
    [-148, 704],
  ]);

  const massMat = new THREE.MeshStandardMaterial({
    color: 0x74ccff,
    emissive: new THREE.Color(0x2e8ad6),
    emissiveIntensity: 0.14,
    transparent: true,
    opacity: 0.15,
    roughness: 0.25,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  ctx.nightMats.push({ mat: massMat, night: 0.42 });

  const massMesh = new THREE.Mesh(mergeGeos(volGeos), massMat);
  massMesh.castShadow = false;
  massMesh.receiveShadow = false;
  massMesh.renderOrder = 2;
  massMesh.userData.noGtao = true;
  ghostGroup.add(massMesh);

  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(edgeCoords, 3));
  const wireMat = new THREE.LineBasicMaterial({
    color: 0xa4e6ff,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
  });
  const wireLines = new THREE.LineSegments(wireGeo, wireMat);
  wireLines.castShadow = false;
  wireLines.receiveShadow = false;
  wireLines.renderOrder = 2;
  wireLines.userData.noGtao = true;
  ghostGroup.add(wireLines);

  const plannedLabels: CampusLabel[] = [
    { name: '丝路国际教育学院（规划）', x: 742, y: 36, z: -112, kind: 'planned' },
    { name: '数据中心（规划）', x: 995, y: 16, z: -92, kind: 'planned' },
    { name: '大学生活动中心（规划）', x: -458, y: 20, z: -100, kind: 'planned' },
    { name: '二期教学实验楼群（规划）', x: -84, y: 24, z: 495, kind: 'planned' },
    { name: '二期宿舍与食堂区（规划）', x: 461.5, y: 24, z: 508, kind: 'planned' },
    { name: '工程训练中心（规划）', x: 705.5, y: 22, z: 504, kind: 'planned' },
    { name: '南校门（规划）', x: -2.4, y: 22, z: 692, kind: 'planned' },
  ];
  ctx.labels.push(...plannedLabels);

  const setVisible = (on: boolean) => {
    ghostGroup.visible = on;
  };
  ghostGroup.visible = false; // 默认隐藏规划虚影，保持实景纯净（可在设置中一键开启）
  ctx.setPlannedGhostVisible = setVisible;
  ctx.isPlannedGhostVisible = () => ghostGroup.visible;

  return { setVisible };
}
