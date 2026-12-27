import * as THREE from 'three';
import { attachCleanGlassDepth } from '../../engine/realMaterials';
import { canvasTex } from '../../engine/stylizedTextures';
import { attachWorldDetailPbr } from '../../engine/worldDetailPbr';
import type { SharedMaterials } from '../buildings';
import { buildings, type BuildingDef } from '../layout';
import type { CampusContext } from '../types';
import {
  addMergedMesh,
  attachNightWindowRhythm,
  box,
  buildContactAOApron,
  buildRecessedWindowWall,
  instG,
  type InstTransform,
  registerBuilding,
  type StylePalette,
} from './architecturalKit';

const tileTexCache = new Map<string, THREE.CanvasTexture>();

function getPlaqueTileTex(ch: string, backlit: boolean): THREE.CanvasTexture {
  const key = `${ch}_${backlit ? 1 : 0}`;
  const cached = tileTexCache.get(key);
  if (cached) return cached;
  const tex = canvasTex(128, 128, (g, w, h) => {
    // Terracotta-red relief tile base with subtle inner bevel highlight
    g.fillStyle = '#ba4a40';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,220,210,0.28)';
    g.lineWidth = 4;
    g.strokeRect(4, 4, w - 8, h - 8);
    g.strokeStyle = 'rgba(70,20,16,0.35)';
    g.lineWidth = 3;
    g.strokeRect(1, 1, w - 2, h - 2);

    // Crisp off-white serif / calligraphic character
    g.fillStyle = '#fff9f4';
    g.font = 'bold 74px "KaiTi", "STKaiti", "Microsoft YaHei", serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(ch, w / 2, h / 2 + 4);
  });
  tex.colorSpace = THREE.SRGBColorSpace;
  tileTexCache.set(key, tex);
  return tex;
}

const tileMatCache = new Map<string, THREE.MeshStandardMaterial>();

function getPlaqueTileMat(ctx: CampusContext, ch: string, backlit: boolean): THREE.MeshStandardMaterial {
  const key = `${ch}_${backlit ? 1 : 0}`;
  const cached = tileMatCache.get(key);
  if (cached) return cached;
  const tex = getPlaqueTileTex(ch, backlit);
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.48,
    metalness: 0.05,
    emissive: new THREE.Color(backlit ? 0xffe8e0 : 0x000000),
    emissiveMap: backlit ? tex : null,
    emissiveIntensity: 0,
  });
  if (backlit) {
    ctx.nightMats.push({ mat, night: 1.15 });
  }
  tileMatCache.set(key, mat);
  return mat;
}

/**
 * Adds a 2x2 staggered terracotta-red building plaque ("榴 / 园 / N / 号").
 * Center (cx, cy, cz) sits right on the outer wall face.
 */
function addDormPlaque(
  ctx: CampusContext,
  parent: THREE.Object3D,
  backingGeos: THREE.BufferGeometry[],
  numChar: string,
  cx: number,
  cy: number,
  cz: number,
  facing: 'N' | 'W',
  backlit: boolean
) {
  // Staggered 2x2 offsets matching real campus photographs:
  // Top-left "榴" highest, top-right "园" slightly lower, bottom-left digit, bottom-right "号" lowest
  const layout: Array<{ ch: string; u: number; v: number }> = [
    { ch: '榴', u: -0.58, v: 0.72 },
    { ch: '园', u: 0.56, v: 0.42 },
    { ch: numChar, u: -0.58, v: -0.44 },
    { ch: '号', u: 0.56, v: -0.74 },
  ];
  const tileSize = 0.92;
  const tileDepth = 0.1;

  for (const item of layout) {
    if (facing === 'N') {
      // Viewer stands north looking south: viewer left is +X, viewer right is -X
      const px = cx - item.u;
      const py = cy + item.v;
      backingGeos.push(box(tileSize, tileSize, tileDepth, px, py, cz - tileDepth * 0.45));
      const m = new THREE.Mesh(new THREE.PlaneGeometry(tileSize - 0.04, tileSize - 0.04), getPlaqueTileMat(ctx, item.ch, backlit));
      m.position.set(px, py, cz - tileDepth - 0.01);
      m.rotation.y = Math.PI;
      parent.add(m);
    } else {
      // Viewer stands west looking east: viewer left is -Z, viewer right is +Z
      const pz = cz + item.u;
      const py = cy + item.v;
      backingGeos.push(box(tileDepth, tileSize, tileSize, cx - tileDepth * 0.45, py, pz));
      const m = new THREE.Mesh(new THREE.PlaneGeometry(tileSize - 0.04, tileSize - 0.04), getPlaqueTileMat(ctx, item.ch, backlit));
      m.position.set(cx - tileDepth - 0.01, py, pz);
      m.rotation.y = -Math.PI / 2;
      parent.add(m);
    }
  }
}

type ShopStyleId =
  | 'mobile'
  | 'post'
  | 'moxuan'
  | 'legou'
  | 'terun'
  | 'youquanjia'
  | 'mingxinPrint'
  | 'chuming'
  | 'guoweixian'
  | 'cotti'
  | 'mixue'
  | 'palace';

interface ShopBoxSpec {
  id: ShopStyleId;
  x0: number;
  x1: number;
  bays: number;
  kind: 'telecom' | 'post' | 'stationery' | 'mart' | 'dairy' | 'snack' | 'print' | 'optical' | 'fruit' | 'cafe' | 'tea' | 'burger';
  litSign: number;
}

const shopInteriorTexCache = new Map<string, THREE.CanvasTexture>();

function createShopInteriorTex(kind: ShopBoxSpec['kind']): THREE.CanvasTexture {
  const cached = shopInteriorTexCache.get(kind);
  if (cached) return cached;
  const tex = canvasTex(512, 256, (g, w, h) => {
    const isWarm = kind === 'cafe' || kind === 'tea' || kind === 'burger';
    const isAmber = kind === 'cafe' || kind === 'burger';
    const wallGrad = g.createLinearGradient(0, 0, 0, h);
    wallGrad.addColorStop(0, isAmber ? '#ffebd1' : isWarm ? '#fff3e2' : '#f2f7fc');
    wallGrad.addColorStop(0.68, isAmber ? '#e4c29f' : isWarm ? '#efe0ce' : '#e5edf4');
    wallGrad.addColorStop(1, '#bcc3cc');
    g.fillStyle = wallGrad;
    g.fillRect(0, 0, w, h);

    g.fillStyle = isAmber ? '#ffe3b3' : '#ffffff';
    for (let lx = 26; lx < w - 50; lx += 116) {
      g.fillRect(lx, 10, 74, 12);
    }

    if (kind === 'cafe') {
      g.fillStyle = '#4e3325';
      g.fillRect(24, 34, w - 48, 120);
      g.fillStyle = '#734b34';
      for (let sx = 32; sx < w - 36; sx += 16) g.fillRect(sx, 36, 7, 114);
      g.fillStyle = '#241812';
      g.fillRect(156, 46, 200, 62);
      g.fillStyle = '#ffdfc4';
      g.fillRect(172, 60, 168, 12);
      g.fillRect(184, 82, 144, 10);
      g.fillStyle = '#2a221f';
      g.fillRect(20, 162, w - 40, 94);
    } else if (kind === 'tea' || kind === 'burger') {
      g.fillStyle = kind === 'tea' ? '#c82424' : '#d6511c';
      g.fillRect(24, 32, w - 48, 52);
      g.fillStyle = '#fff5dc';
      for (let mx = 42; mx < w - 60; mx += 72) g.fillRect(mx, 42, 54, 32);
      g.fillStyle = '#f5f2ed';
      g.fillRect(18, 152, w - 36, 104);
      g.fillStyle = kind === 'tea' ? '#e84141' : '#e68c32';
      g.fillRect(18, 144, w - 36, 10);
    } else if (kind === 'fruit') {
      g.fillStyle = '#216e3f';
      g.fillRect(24, 32, w - 48, 34);
      const binCols = ['#e6533c', '#f2a629', '#56ad45', '#d94868', '#e8c438', '#4ea854'];
      for (let bi = 0; bi < 6; bi++) {
        g.fillStyle = binCols[bi];
        g.fillRect(24 + bi * 78, 116, 68, 42);
        g.fillStyle = '#5c432c';
        g.fillRect(24 + bi * 78, 158, 68, 84);
      }
    } else if (kind === 'dairy') {
      g.fillStyle = '#146bc4';
      g.fillRect(46, 36, 196, 54);
      g.fillRect(268, 36, 196, 54);
      for (let fi = 0; fi < 5; fi++) {
        g.fillStyle = '#d8f0ff';
        g.fillRect(26 + fi * 92, 106, 80, 134);
        g.fillStyle = '#1b76c8';
        g.fillRect(32 + fi * 92, 118, 68, 22);
        g.fillStyle = '#5ab4f2';
        g.fillRect(32 + fi * 92, 154, 68, 22);
      }
    } else if (kind === 'mart' || kind === 'snack' || kind === 'stationery') {
      const cols = kind === 'snack' ? ['#e6547a', '#f2b030', '#48a4f0', '#60bf58'] : ['#3d85d6', '#e85b3f', '#f0c446', '#4cae68'];
      for (let si = 0; si < 5; si++) {
        g.fillStyle = '#d6dfe8';
        g.fillRect(24 + si * 92, 54, 76, 186);
        for (let r = 0; r < 4; r++) {
          g.fillStyle = cols[(si + r) % cols.length];
          g.fillRect(28 + si * 92, 68 + r * 38, 68, 16);
        }
      }
    } else if (kind === 'print') {
      g.fillStyle = '#ffffff';
      g.fillRect(16, 28, w - 32, 140);
      g.fillStyle = '#1a529e';
      g.fillRect(48, 44, 140, 26);
      g.fillStyle = '#2e3844';
      g.fillRect(62, 106, 62, 42);
      g.fillRect(334, 106, 74, 58);
      g.fillStyle = '#92d4ff';
      g.fillRect(68, 112, 50, 26);
      g.fillStyle = '#ebeff4';
      g.fillRect(164, 148, 148, 96);
    } else if (kind === 'optical') {
      g.fillStyle = '#ffffff';
      g.fillRect(16, 26, w - 32, 168);
      for (let vi = 0; vi < 4; vi++) {
        g.fillStyle = '#d9ecf9';
        g.fillRect(30 + vi * 116, 44, 92, 92);
        g.fillStyle = '#55687c';
        g.fillRect(34 + vi * 116, 78, 84, 5);
        g.fillRect(34 + vi * 116, 108, 84, 5);
      }
      g.fillStyle = '#405064';
      g.fillRect(28, 174, w - 56, 74);
    } else if (kind === 'telecom') {
      g.fillStyle = '#e6f2fc';
      g.fillRect(16, 28, w - 32, 180);
      g.fillStyle = '#1b55a4';
      g.fillRect(42, 42, 180, 44);
      g.fillStyle = '#dce4ee';
      g.fillRect(42, 152, w - 84, 86);
    } else {
      g.fillStyle = '#1b643e';
      g.fillRect(24, 34, w - 48, 36);
      for (let si = 0; si < 5; si++) {
        g.fillStyle = '#c4a678';
        g.fillRect(26 + si * 92, 86, 76, 150);
        g.fillStyle = '#d9c098';
        g.fillRect(32 + si * 92, 102, 64, 24);
        g.fillRect(32 + si * 92, 144, 64, 24);
      }
    }
  });
  tex.colorSpace = THREE.SRGBColorSpace;
  shopInteriorTexCache.set(kind, tex);
  return tex;
}

const shopSignTexCache = new Map<string, THREE.CanvasTexture>();

function createShopFasciaTex(id: ShopStyleId): THREE.CanvasTexture {
  const hit = shopSignTexCache.get(id);
  if (hit) return hit;

  const isWide = id === 'post' || id === 'legou' || id === 'youquanjia' || id === 'mingxinPrint' || id === 'palace';
  const cw = isWide ? 1024 : 512;
  const ch = 256;

  const tex = canvasTex(cw, ch, (g, w, h) => {
    g.textBaseline = 'middle';
    if (id === 'mobile') {
      g.fillStyle = '#1b5299';
      g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(255,255,255,0.22)';
      g.fillRect(0, 0, w, 6);
      g.strokeStyle = '#6fe090';
      g.lineWidth = 10;
      g.beginPath();
      g.arc(92, h / 2 - 8, 34, 0, Math.PI * 2);
      g.stroke();
      g.strokeStyle = '#ffffff';
      g.lineWidth = 8;
      g.beginPath();
      g.arc(106, h / 2 + 8, 24, 0.3, Math.PI * 1.85);
      g.stroke();
      g.fillStyle = '#ffffff';
      g.textAlign = 'left';
      g.font = 'bold 74px "Microsoft YaHei", "PingFang SC", sans-serif';
      g.fillText('中国移动', 156, h * 0.44);
      g.font = 'bold 28px "Microsoft YaHei", sans-serif';
      g.fillStyle = '#cfe8ff';
      g.fillText('CHINA MOBILE', 162, h * 0.78);
    } else if (id === 'post') {
      g.fillStyle = '#163d2b';
      g.fillRect(0, 0, w, h * 0.89);
      g.fillStyle = '#6ea832';
      g.fillRect(0, h * 0.89, w, h * 0.11);

      g.fillStyle = '#6ea832';
      g.beginPath();
      g.moveTo(24, 52);
      g.lineTo(106, 52);
      g.lineTo(94, 70);
      g.lineTo(24, 70);
      g.closePath();
      g.fill();
      g.fillRect(32, 80, 62, 12);
      g.fillStyle = '#ffffff';
      g.textAlign = 'left';
      g.font = 'bold 26px "Microsoft YaHei", sans-serif';
      g.fillText('中国邮政', 26, 128);
      g.font = 'bold 14px sans-serif';
      g.fillText('CHINA POST', 26, 156);

      g.strokeStyle = '#ffffff';
      g.lineWidth = 4;
      g.beginPath();
      g.arc(158, 92, 26, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = '#e8f5ee';
      g.textAlign = 'center';
      g.font = 'bold 16px "Microsoft YaHei", sans-serif';
      g.fillText('新疆工业学院', 158, 144);

      g.fillStyle = '#ecf2ee';
      g.font = 'bold 88px "Microsoft YaHei", "PingFang SC", sans-serif';
      g.fillText('综 合 便 民 服 务 站', w * 0.49, h * 0.42, 540);
      g.font = '600 26px "Microsoft YaHei", sans-serif';
      g.fillStyle = '#dce8df';
      g.fillText('快递收发     生活缴费     社区团购     报刊订阅', w * 0.49, h * 0.74, 540);

      g.fillStyle = '#d62828';
      g.fillRect(w - 235, 36, 76, 68);
      g.strokeStyle = '#6ea832';
      g.lineWidth = 6;
      g.beginPath();
      g.arc(w - 197, 36, 18, Math.PI, 0);
      g.stroke();
      g.fillStyle = '#ffffff';
      g.font = 'bold 24px sans-serif';
      g.fillText('ule', w - 197, 72);
      g.textAlign = 'left';
      g.font = 'bold 48px "Microsoft YaHei", sans-serif';
      g.fillText('邮乐购', w - 150, 72);
      g.textAlign = 'center';
      g.font = 'bold 24px "Microsoft YaHei", sans-serif';
      g.fillText('一站式 智慧校园', w - 122, h * 0.68);
    } else if (id === 'moxuan') {
      const sky = g.createLinearGradient(0, 0, 0, h * 0.74);
      sky.addColorStop(0, '#2a79bd');
      sky.addColorStop(1, '#9cd0ef');
      g.fillStyle = sky;
      g.fillRect(0, 0, w, h * 0.74);
      g.fillStyle = 'rgba(255,255,255,0.82)';
      g.beginPath();
      g.arc(88, 54, 24, 0, Math.PI * 2);
      g.arc(114, 58, 20, 0, Math.PI * 2);
      g.arc(412, 52, 22, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#f2b84b';
      g.fillRect(26, 98, 52, 68);
      g.fillStyle = '#d9483b';
      g.beginPath();
      g.moveTo(20, 98);
      g.lineTo(52, 66);
      g.lineTo(84, 98);
      g.closePath();
      g.fill();
      g.fillStyle = '#5bb848';
      g.fillRect(0, h * 0.72, w, h * 0.28);
      g.fillStyle = '#d94c38';
      g.fillRect(0, h * 0.80, w, h * 0.14);
      g.fillStyle = '#ffffff';
      g.fillRect(0, h * 0.86, w, 3);

      g.textAlign = 'center';
      g.font = 'bold 88px "Microsoft YaHei", "PingFang SC", sans-serif';
      g.lineJoin = 'round';
      g.lineWidth = 11;
      g.strokeStyle = '#ffffff';
      g.strokeText('墨 轩 文 体', w * 0.56, h * 0.42);
      g.fillStyle = '#16224a';
      g.fillText('墨 轩 文 体', w * 0.56, h * 0.42);

      g.font = 'bold 29px "Microsoft YaHei", sans-serif';
      g.lineWidth = 6;
      g.strokeText('办公用品  学生用品  文化体育用品', w * 0.55, h * 0.76);
      g.fillStyle = '#b01e22';
      g.fillText('办公用品  学生用品  文化体育用品', w * 0.55, h * 0.76);
    } else if (id === 'legou') {
      const grad = g.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#00c646');
      grad.addColorStop(0.5, '#0ad856');
      grad.addColorStop(1, '#00b840');
      g.fillStyle = grad;
      g.fillRect(0, 0, w, h);

      g.fillStyle = '#ffffff';
      g.textAlign = 'center';
      g.font = 'bold 28px "Microsoft YaHei", sans-serif';
      ['学 习 用 品', '生 活 用 品', '体 育 用 品', '休 闲 零 食'].forEach((line, i) =>
        g.fillText(line, w * 0.082, 46 + i * 54)
      );

      g.font = 'bold 110px "Microsoft YaHei", "PingFang SC", sans-serif';
      g.fillText('新  工  乐  购  超  市', w * 0.49, h * 0.51, 610);

      g.strokeStyle = '#ffffff';
      g.lineWidth = 5;
      g.beginPath();
      g.roundRect(w * 0.815, 58, 164, 140, 22);
      g.stroke();
      g.font = 'bold 42px "KaiTi", "STKaiti", serif';
      g.fillText('东方树叶', w * 0.896, h * 0.50);
      g.font = 'bold 20px sans-serif';
      g.fillText('®', w * 0.962, 80);
    } else if (id === 'terun') {
      g.fillStyle = '#114b9c';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#ffffff';
      g.textAlign = 'center';
      g.font = 'bold 68px "Microsoft YaHei", sans-serif';
      g.fillText('天润乳业', w / 2, h / 2);
    } else if (id === 'youquanjia') {
      g.fillStyle = '#a82480';
      g.fillRect(0, 0, w, h);
      g.strokeStyle = '#ffffff';
      g.lineWidth = 6;
      g.beginPath();
      g.moveTo(0, h * 0.52);
      g.lineTo(w, h * 0.52);
      g.moveTo(w * 0.33, 0);
      g.lineTo(w * 0.33, h);
      g.moveTo(w * 0.67, 0);
      g.lineTo(w * 0.67, h);
      g.stroke();
      g.fillStyle = '#ffffff';
      g.fillRect(w * 0.14, 22, w * 0.42, h * 0.62);
      g.fillStyle = '#2d2784';
      g.textAlign = 'center';
      g.font = 'bold 92px "Microsoft YaHei", sans-serif';
      g.fillText('优全佳', w * 0.35, h * 0.35);
      g.fillStyle = '#f2b71d';
      g.fillRect(w * 0.16, h * 0.64, 118, 36);
      g.fillStyle = '#2e7d32';
      g.fillRect(w * 0.28, h * 0.64, 118, 36);
      g.fillStyle = '#ffffff';
      g.font = 'bold 22px "Microsoft YaHei", sans-serif';
      g.fillText('便民', w * 0.16 + 59, h * 0.72);
      g.fillText('优选', w * 0.28 + 59, h * 0.72);
      g.fillStyle = '#ffffff';
      g.font = 'bold 62px "Microsoft YaHei", sans-serif';
      g.fillText('零食驿站', w * 0.80, h * 0.76);
      g.font = 'bold 34px "Microsoft YaHei", sans-serif';
      g.fillText('精品零食 · 饮品百货', w * 0.80, h * 0.28);
    } else if (id === 'mingxinPrint') {
      g.fillStyle = '#f7faff';
      g.fillRect(0, 0, w, h);
      g.strokeStyle = '#d4e2f2';
      g.lineWidth = 6;
      g.strokeRect(3, 3, w - 6, h - 6);

      g.strokeStyle = '#1854b0';
      g.lineWidth = 10;
      g.beginPath();
      g.arc(72, 108, 30, 0.2, Math.PI * 1.75);
      g.stroke();
      g.fillStyle = '#df2c2c';
      g.beginPath();
      g.arc(82, 92, 9, 0, Math.PI * 2);
      g.fill();

      g.fillStyle = '#144fa8';
      g.textAlign = 'left';
      g.font = 'bold 62px "Microsoft YaHei", sans-serif';
      g.fillText('明鑫广告', 116, 108);
      g.font = 'bold 21px sans-serif';
      g.fillStyle = '#2d68bf';
      g.fillText('MINGXIN GUANGAO', 118, 168);

      g.fillStyle = '#144fa8';
      g.fillRect(w * 0.39, 36, 7, h - 72);

      g.textAlign = 'center';
      g.font = 'bold 116px "Microsoft YaHei", "PingFang SC", sans-serif';
      g.fillText('新 工 智 印', w * 0.70, h * 0.48, 570);
      g.font = '600 26px "Microsoft YaHei", sans-serif';
      g.fillStyle = '#2c6ec4';
      g.fillText('图文印刷 · 喷绘写真 · 24H自助智慧云打印', w * 0.70, h * 0.82, 570);
    } else if (id === 'chuming') {
      g.fillStyle = '#3c8fd9';
      g.fillRect(0, 0, w, h * 0.76);
      g.fillStyle = '#eb6e1f';
      g.fillRect(0, h * 0.76, w, h * 0.24);

      ['匠心', '工艺', '专业', '细节'].forEach((tg, i) => {
        const cxC = 44 + i * 48;
        g.fillStyle = '#f07822';
        g.beginPath();
        g.arc(cxC, 54, 18, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#ffffff';
        g.textAlign = 'center';
        g.font = 'bold 14px "Microsoft YaHei", sans-serif';
        g.fillText(tg, cxC, 55);
      });
      g.fillStyle = '#ffffff';
      g.textAlign = 'left';
      g.font = 'bold 19px "Microsoft YaHei", sans-serif';
      g.fillText('数码抗疲劳 / 渐进片', 26, 108);
      g.fillStyle = '#ffd56a';
      g.fillText('医学验光 · 定制镜片', 26, 148);

      g.strokeStyle = '#ffffff';
      g.lineWidth = 6;
      g.beginPath();
      g.arc(348, 48, 17, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.arc(402, 48, 17, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.moveTo(365, 48);
      g.lineTo(385, 48);
      g.stroke();

      g.fillStyle = '#fff5dc';
      g.beginPath();
      g.roundRect(248, 84, 244, 84, 26);
      g.fill();
      g.fillStyle = '#1b2f4d';
      g.textAlign = 'center';
      g.font = 'bold 54px "Microsoft YaHei", sans-serif';
      g.fillText('楚明眼镜', 370, 127);

      ['专业验光', '专业配镜', '太阳眼镜', '眼镜矫正'].forEach((it, i) => {
        const bx = 22 + i * 120;
        g.fillStyle = '#ffffff';
        g.beginPath();
        g.roundRect(bx, h * 0.80, 106, 36, 14);
        g.fill();
        g.fillStyle = '#d95a14';
        g.font = 'bold 20px "Microsoft YaHei", sans-serif';
        g.fillText(it, bx + 53, h * 0.875);
      });
    } else if (id === 'guoweixian') {
      g.fillStyle = '#d41c24';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#aa1118';
      g.fillRect(0, 0, w * 0.24, h);
      g.strokeStyle = '#ffffff';
      g.lineWidth = 6;
      g.beginPath();
      g.moveTo(14, h * 0.72);
      g.bezierCurveTo(64, h * 0.35, 96, h * 0.82, w * 0.23, h * 0.36);
      g.stroke();
      g.fillStyle = '#ffffff';
      g.textAlign = 'center';
      g.font = 'italic bold 30px Georgia, serif';
      g.fillText('Coca-Cola', w * 0.12, h * 0.34);
      g.font = 'bold 24px "Microsoft YaHei", sans-serif';
      g.fillText('可口可乐', w * 0.12, h * 0.78);

      g.fillStyle = '#ffffff';
      g.font = 'bold 54px "Microsoft YaHei", "PingFang SC", sans-serif';
      g.fillText('果唯鲜水果超市', w * 0.62, h * 0.42, 365);
      g.fillStyle = '#fff3b8';
      g.font = '600 20px "Microsoft YaHei", sans-serif';
      g.fillText('新鲜水果 · 饮品百货   9:00-23:00', w * 0.62, h * 0.76, 365);
    } else if (id === 'cotti') {
      g.fillStyle = '#36241c';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#291a14';
      for (let sx = 0; sx < w; sx += 18) g.fillRect(sx, 0, 6, h);
      g.fillStyle = '#b91c22';
      g.fillRect(28, 46, 18, h - 92);
      g.fillStyle = '#fff5ea';
      g.textAlign = 'center';
      g.font = 'bold 52px Georgia, serif';
      g.fillText('COTTI COFFEE', w * 0.54, h * 0.36, 400);
      g.font = 'bold 62px "Microsoft YaHei", sans-serif';
      g.fillText('库迪咖啡', w * 0.54, h * 0.72, 380);
    } else if (id === 'mixue') {
      g.fillStyle = '#d62222';
      g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(255,255,255,0.18)';
      g.fillRect(0, 0, w, 6);
      g.fillStyle = '#f8c332';
      g.beginPath();
      g.moveTo(56, 56);
      g.lineTo(70, 26);
      g.lineTo(86, 44);
      g.lineTo(102, 26);
      g.lineTo(116, 56);
      g.closePath();
      g.fill();
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(86, 98, 38, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.arc(86, 174, 44, Math.PI * 0.9, Math.PI * 0.1);
      g.fill();
      g.fillStyle = '#d62222';
      g.beginPath();
      g.arc(72, 92, 5, 0, Math.PI * 2);
      g.arc(100, 92, 5, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#f08c28';
      g.beginPath();
      g.arc(86, 104, 7, 0, Math.PI * 2);
      g.fill();

      g.fillStyle = '#ffffff';
      g.textAlign = 'center';
      g.font = 'bold 82px "Microsoft YaHei", "PingFang SC", sans-serif';
      g.fillText('蜜雪冰城', w * 0.62, h * 0.46, 330);
      g.font = 'bold 26px sans-serif';
      g.fillStyle = '#ffe5e5';
      g.fillText('MIXUE · 冰淇淋与茶', w * 0.62, h * 0.78, 320);
    } else if (id === 'palace') {
      g.fillStyle = '#2c221b';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#1f1712';
      for (let gx = 16; gx < w - 16; gx += 28) {
        for (let gy = 16; gy < h - 16; gy += 28) {
          g.beginPath();
          g.arc(gx, gy, 5, 0, Math.PI * 2);
          g.fill();
        }
      }
      g.strokeStyle = '#ff8a1e';
      g.lineWidth = 14;
      g.strokeRect(10, 10, w - 20, h - 20);
      g.strokeStyle = '#ffd27a';
      g.lineWidth = 4;
      g.strokeRect(18, 18, w - 36, h - 36);

      const mx = w * 0.18;
      g.fillStyle = '#f2a829';
      g.beginPath();
      g.arc(mx, 98, 54, Math.PI, 0);
      g.fill();
      g.fillStyle = '#4ea638';
      g.fillRect(mx - 58, 98, 116, 16);
      g.fillStyle = '#ffeed6';
      g.beginPath();
      g.arc(mx, 146, 42, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#d92828';
      g.beginPath();
      g.arc(mx, 146, 13, 0, Math.PI * 2);
      g.fill();

      g.fillStyle = '#ffffff';
      g.textAlign = 'center';
      g.font = 'bold 124px "Microsoft YaHei", "PingFang SC", sans-serif';
      g.fillText('派乐汉堡', w * 0.56, h * 0.50, 560);
      g.font = 'bold 46px "Microsoft YaHei", sans-serif';
      g.fillStyle = '#ffbe66';
      g.fillText('餐', w * 0.89, h * 0.34);
      g.fillText('厅', w * 0.89, h * 0.66);
    }
  });
  tex.colorSpace = THREE.SRGBColorSpace;
  shopSignTexCache.set(id, tex);
  return tex;
}

const terunAwningTexCache = new Map<string, THREE.CanvasTexture>();
function createTerunAwningTex(variant: 'cow' | 'factory'): THREE.CanvasTexture {
  const hit = terunAwningTexCache.get(variant);
  if (hit) return hit;
  const tex = canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = '#114b9c';
    g.fillRect(0, 0, w, h);
    if (variant === 'cow') {
      g.strokeStyle = '#ffffff';
      g.lineWidth = 8;
      g.beginPath();
      g.arc(w / 2, h * 0.44, 62, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.ellipse(w / 2, h * 0.45, 36, 30, 0, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.ellipse(w / 2 - 36, h * 0.36, 16, 9, -0.4, 0, Math.PI * 2);
      g.ellipse(w / 2 + 36, h * 0.36, 16, 9, 0.4, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#114b9c';
      g.beginPath();
      g.arc(w / 2 - 12, h * 0.40, 5, 0, Math.PI * 2);
      g.arc(w / 2 + 12, h * 0.40, 5, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#ffffff';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = 'bold 34px "Microsoft YaHei", sans-serif';
      g.fillText('天润® 小蓝牛 BLUEMOO', w / 2, h * 0.85, w - 32);
    } else {
      g.fillStyle = 'rgba(255,255,255,0.88)';
      for (let i = 0; i < 4; i++) {
        g.fillRect(18, 28 + i * 26, 74, 8);
        g.fillRect(w - 92, 28 + i * 26, 74, 8);
      }
      g.fillStyle = '#ffffff';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = 'bold 46px "Microsoft YaHei", sans-serif';
      g.fillText('天润乳业工厂店', w / 2, h * 0.44, w - 40);
      g.font = 'bold 22px sans-serif';
      g.fillStyle = '#d4ebff';
      g.fillText('TERUN DAIRY FACTORY', w / 2, h * 0.78, w - 40);
    }
  });
  tex.colorSpace = THREE.SRGBColorSpace;
  terunAwningTexCache.set(variant, tex);
  return tex;
}

export function buildDormDistrict(
  ctx: CampusContext,
  group: THREE.Object3D,
  P: StylePalette,
  M: SharedMaterials,
  dormDefsOverride?: BuildingDef[]
) {
  type DormDef = Extract<BuildingDef, { x: number }>;
  const dormDefs = (dormDefsOverride ?? buildings).filter((b): b is DormDef => b.kind === 'dorm' && 'x' in b);
  if (!dormDefs.length) return;

  const whiteWallGeos: THREE.BufferGeometry[] = [];
  const trimGeos: THREE.BufferGeometry[] = [];
  const pierGeos: THREE.BufferGeometry[] = [];
  const copingGeos: THREE.BufferGeometry[] = [];
  const greyPlinthGeos: THREE.BufferGeometry[] = [];
  const warmGrey1FGeos: THREE.BufferGeometry[] = [];
  const mullionGeos: THREE.BufferGeometry[] = [];
  const glassGeos: THREE.BufferGeometry[] = [];
  const darkLouverGlassGeos: THREE.BufferGeometry[] = [];
  const stairGlassGeos: THREE.BufferGeometry[] = [];
  const acUnitGeos: THREE.BufferGeometry[] = [];
  const roofDeckGeos: THREE.BufferGeometry[] = [];
  const solarGeos: THREE.BufferGeometry[] = [];
  const warmLedGeos: THREE.BufferGeometry[] = [];
  const plaqueBackGeos: THREE.BufferGeometry[] = [];
  const shopGlassGeos: THREE.BufferGeometry[] = [];
  const shopSignGeos: THREE.BufferGeometry[] = [];
  const blueAwningGeos: THREE.BufferGeometry[] = [];
  const redPropGeos: THREE.BufferGeometry[] = [];
  const greenPropGeos: THREE.BufferGeometry[] = [];
  const courtPaveGeos: THREE.BufferGeometry[] = [];
  const lawnGeos: THREE.BufferGeometry[] = [];
  const redTrackGeos: THREE.BufferGeometry[] = [];
  const pergolaWhiteGeos: THREE.BufferGeometry[] = [];
  const benchGeos: THREE.BufferGeometry[] = [];
  const waterTankGeos: THREE.BufferGeometry[] = [];
  const ironGateGeos: THREE.BufferGeometry[] = [];
  const turnstileSteelGeos: THREE.BufferGeometry[] = [];
  const turnstileGlowGeos: THREE.BufferGeometry[] = [];
  const shopCeilingGeos: THREE.BufferGeometry[] = [];
  const shopPlateGlassGeos: THREE.BufferGeometry[] = [];
  const fridgeBodyGeos: THREE.BufferGeometry[] = [];
  const decalBlueGeos: THREE.BufferGeometry[] = [];
  const yellowKioskGeos: THREE.BufferGeometry[] = [];
  const terraceSpillGeos: THREE.BufferGeometry[] = [];

  const woodLouverTrs: InstTransform[] = [];
  const bikeTrs: InstTransform[] = [];

  // Shared district materials
  const copingMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({ color: 0x2d3136, roughness: 0.56, metalness: 0.34 }),
    { preset: 'trim', tierGroup: 'full', worldScale: 0.85, normalStrength: 0.09, roughStrength: 0.18, albedoStrength: 0.0 }
  );
  const warmGrey1FMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({ color: 0x5a5856, roughness: 0.86 }),
    { preset: 'stucco', tierGroup: 'core', worldScale: 0.24, normalStrength: 0.42, roughStrength: 0.26, albedoStrength: 0.15 }
  );
  const roofDeckMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({ color: 0xc2c7cd, roughness: 0.88 }),
    { preset: 'granite', tierGroup: 'full', worldScale: 0.36, normalStrength: 0.28, roughStrength: 0.22, albedoStrength: 0.10 }
  );
  const plinthGreyMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({ color: 0x767a7e, roughness: 0.84 }),
    { preset: 'granite', tierGroup: 'core', worldScale: 0.34, normalStrength: 0.46, roughStrength: 0.26, albedoStrength: 0.16 }
  );
  const woodLouverMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({ color: 0x5d402d, roughness: 0.68, metalness: 0.08 }),
    { preset: 'trim', tierGroup: 'full', worldScale: 0.72, normalStrength: 0.14, roughStrength: 0.20, albedoStrength: 0.06 }
  );
  const plaqueBackMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({ color: 0x9b3b32, roughness: 0.52 }),
    { preset: 'stucco', tierGroup: 'full', worldScale: 0.55, normalStrength: 0.22, roughStrength: 0.20, albedoStrength: 0.08 }
  );
  const redTrackMat = new THREE.MeshStandardMaterial({ color: 0x9e483e, roughness: 0.92 });
  const tankWhiteMat = new THREE.MeshStandardMaterial({ color: 0xe9ecef, roughness: 0.42, metalness: 0.2 });
  const ironGateMat = new THREE.MeshStandardMaterial({ color: 0x242a31, roughness: 0.42, metalness: 0.62 });
  const turnstileSteelMat = new THREE.MeshStandardMaterial({ color: 0xd6dde4, roughness: 0.26, metalness: 0.78 });
  const turnstileGlowMat = new THREE.MeshStandardMaterial({
    color: 0x52e0d4,
    roughness: 0.18,
    metalness: 0.15,
    transparent: true,
    opacity: 0.78,
    emissive: new THREE.Color(0x55c4ba),
    emissiveIntensity: 0.12,
  });
  ctx.nightMats.push({ mat: turnstileGlowMat, night: 0.42 });

  /**
   * Builds a large sliding iron-mesh gate (大铁网推拉门) inside a 1F dorm portal.
   * Leaves >55% of the span clearly open so students/walkers can pass through cleanly.
   */
  function addSlidingIronMeshGate(
    cx: number,
    cz: number,
    axis: 'x' | 'z',
    spanLen: number,
    openSide: 1 | -1,
    floorH: number,
    dormName: string
  ) {
    const gateH = 2.65;
    const leafLen = Math.min(spanLen * 0.41, 2.85);
    const leafOff = -openSide * (spanLen / 2 - leafLen / 2 - 0.12);
    const isX = axis === 'x';

    // Full-span ground slide track & top header guide rail
    if (isX) {
      ironGateGeos.push(box(spanLen, 0.08, 0.14, cx, 0.04, cz));
      ironGateGeos.push(box(spanLen, 0.24, 0.24, cx, floorH - 0.12, cz));
      ironGateGeos.push(box(spanLen, 0.14, 0.14, cx, gateH + 0.09, cz));
      // Hanging vertical guide posts at both portal jambs
      ironGateGeos.push(box(0.14, floorH, 0.18, cx - spanLen / 2 + 0.07, floorH / 2, cz));
      ironGateGeos.push(box(0.14, floorH, 0.18, cx + spanLen / 2 - 0.07, floorH / 2, cz));
    } else {
      ironGateGeos.push(box(0.14, 0.08, spanLen, cx, 0.04, cz));
      ironGateGeos.push(box(0.24, 0.24, spanLen, cx, floorH - 0.12, cz));
      ironGateGeos.push(box(0.14, 0.14, spanLen, cx, gateH + 0.09, cz));
      ironGateGeos.push(box(0.18, floorH, 0.14, cx, floorH / 2, cz - spanLen / 2 + 0.07));
      ironGateGeos.push(box(0.18, floorH, 0.14, cx, floorH / 2, cz + spanLen / 2 - 0.07));
    }

    // Telescoping retracted iron-mesh leaf frame + vertical pickets + diamond lattice
    const lx = isX ? cx + leafOff : cx;
    const lz = isX ? cz : cz + leafOff;
    if (isX) {
      ironGateGeos.push(box(leafLen, 0.10, 0.10, lx, 0.12, lz));
      ironGateGeos.push(box(leafLen, 0.08, 0.09, lx, gateH * 0.52, lz));
      ironGateGeos.push(box(leafLen, 0.10, 0.10, lx, gateH, lz));
      ironGateGeos.push(box(0.10, gateH - 0.08, 0.10, lx - leafLen / 2 + 0.05, gateH / 2 + 0.04, lz));
      ironGateGeos.push(box(0.10, gateH - 0.08, 0.10, lx + leafLen / 2 - 0.05, gateH / 2 + 0.04, lz));
      for (let u = -leafLen / 2 + 0.24; u <= leafLen / 2 - 0.2; u += 0.24) {
        ironGateGeos.push(box(0.036, gateH - 0.16, 0.036, lx + u, gateH / 2 + 0.04, lz));
      }
      // Diamond criss-cross iron-mesh struts inside gate leaf
      const diagCount = Math.max(2, Math.floor(leafLen / 0.55));
      for (let di = 0; di < diagCount; di++) {
        const du = -leafLen / 2 + ((di + 0.5) * leafLen) / diagCount;
        const d1 = box(0.035, 2.35, 0.035, 0, 0, 0);
        d1.rotateZ(0.42);
        d1.translate(lx + du, gateH * 0.52, lz);
        ironGateGeos.push(d1);
        const d2 = box(0.035, 2.35, 0.035, 0, 0, 0);
        d2.rotateZ(-0.42);
        d2.translate(lx + du, gateH * 0.52, lz);
        ironGateGeos.push(d2);
      }
      ctx.collide.addAABB(lx - leafLen / 2, lx + leafLen / 2, lz - 0.25, lz + 0.25, gateH, `${dormName}推拉铁门`);
    } else {
      ironGateGeos.push(box(0.10, 0.10, leafLen, lx, 0.12, lz));
      ironGateGeos.push(box(0.09, 0.08, leafLen, lx, gateH * 0.52, lz));
      ironGateGeos.push(box(0.10, 0.10, leafLen, lx, gateH, lz));
      ironGateGeos.push(box(0.10, gateH - 0.08, 0.10, lx, gateH / 2 + 0.04, lz - leafLen / 2 + 0.05));
      ironGateGeos.push(box(0.10, gateH - 0.08, 0.10, lx, gateH / 2 + 0.04, lz + leafLen / 2 - 0.05));
      for (let u = -leafLen / 2 + 0.24; u <= leafLen / 2 - 0.2; u += 0.24) {
        ironGateGeos.push(box(0.036, gateH - 0.16, 0.036, lx, gateH / 2 + 0.04, lz + u));
      }
      const diagCount = Math.max(2, Math.floor(leafLen / 0.55));
      for (let di = 0; di < diagCount; di++) {
        const du = -leafLen / 2 + ((di + 0.5) * leafLen) / diagCount;
        const d1 = box(0.035, 2.35, 0.035, 0, 0, 0);
        d1.rotateX(0.42);
        d1.translate(lx, gateH * 0.52, lz + du);
        ironGateGeos.push(d1);
        const d2 = box(0.035, 2.35, 0.035, 0, 0, 0);
        d2.rotateX(-0.42);
        d2.translate(lx, gateH * 0.52, lz + du);
        ironGateGeos.push(d2);
      }
      ctx.collide.addAABB(lx - 0.25, lx + 0.25, lz - leafLen / 2, lz + leafLen / 2, gateH, `${dormName}推拉铁门`);
    }
  }

  const dormWinMat = attachCleanGlassDepth(
    attachNightWindowRhythm(
      new THREE.MeshStandardMaterial({
        color: 0x132638,
        roughness: 0.06,
        metalness: 0.16,
        envMapIntensity: 1.08,
        emissive: new THREE.Color(0xffebd2),
        emissiveIntensity: 0,
      }),
      { cellW: 3.2, cellH: 3.55, warmMix: true }
    )
  );
  ctx.realMat?.registerReflective(dormWinMat, 1.08);
  ctx.nightMats.push({ mat: dormWinMat, night: 1.16 });

  const shopGlowGlassMat = attachCleanGlassDepth(
    new THREE.MeshStandardMaterial({
      color: 0x1c3448,
      roughness: 0.06,
      metalness: 0.16,
      envMapIntensity: 1.04,
      emissive: new THREE.Color(0xfff1d6),
      emissiveIntensity: 0,
    })
  );
  ctx.realMat?.registerReflective(shopGlowGlassMat, 1.04);
  ctx.nightMats.push({ mat: shopGlowGlassMat, night: 0.68 });

  const shopInteriorMatCache = new Map<ShopBoxSpec['kind'], THREE.MeshStandardMaterial>();
  const getShopInteriorMat = (kind: ShopBoxSpec['kind']) => {
    const hit = shopInteriorMatCache.get(kind);
    if (hit) return hit;
    const tex = createShopInteriorTex(kind);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.42,
      emissive: new THREE.Color(kind === 'cafe' || kind === 'burger' ? 0xffe4bd : 0xf4f9ff),
      emissiveMap: tex,
      emissiveIntensity: 0,
    });
    ctx.nightMats.push({ mat, night: kind === 'post' ? 0.45 : 0.72 });
    shopInteriorMatCache.set(kind, mat);
    return mat;
  };

  const shopSignMatCache = new Map<string, THREE.MeshStandardMaterial>();
  const getShopSignMat = (id: ShopStyleId, nightStrength: number) => {
    const key = `${id}_${nightStrength.toFixed(2)}`;
    const hit = shopSignMatCache.get(key);
    if (hit) return hit;
    const tex = createShopFasciaTex(id);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: nightStrength > 1.0 ? 0.28 : 0.62,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: tex,
      emissiveIntensity: 0,
    });
    ctx.nightMats.push({ mat, night: Math.min(0.82, nightStrength * 0.56) });
    shopSignMatCache.set(key, mat);
    return mat;
  };

  const shopCeilingMat = new THREE.MeshStandardMaterial({ color: 0xedf2f7, emissive: new THREE.Color(0xfff4e0), emissiveIntensity: 0, roughness: 0.4 });
  ctx.nightMats.push({ mat: shopCeilingMat, night: 0.95 });
  const redSignPropMat = new THREE.MeshStandardMaterial({ color: 0xd12626, roughness: 0.48 });
  const greenPropMat = new THREE.MeshStandardMaterial({ color: 0x2b8c48, roughness: 0.56 });
  const fridgeBodyMat = new THREE.MeshStandardMaterial({ color: 0xd0eaff, emissive: new THREE.Color(0xbce2ff), emissiveIntensity: 0, roughness: 0.22 });
  ctx.nightMats.push({ mat: fridgeBodyMat, night: 0.55 });
  const decalBlueMat = new THREE.MeshStandardMaterial({ color: 0x18489c, roughness: 0.38 });
  const yellowKioskMat = new THREE.MeshStandardMaterial({ color: 0xf2b824, emissive: new THREE.Color(0xffdf78), emissiveIntensity: 0, roughness: 0.36 });
  ctx.nightMats.push({ mat: yellowKioskMat, night: 0.85 });
  const posterBannerTex = canvasTex(512, 64, (g, w, h) => {
    const colors = ['#d94126', '#21406e', '#e07a1f', '#1c6b8e', '#1a2f56', '#c9933b'];
    const labels = ['寄递优惠', '一站式服务中心', '校园寄件', '智慧邮政', '24小时自助取件', '惠农专柜'];
    const bw = w / colors.length;
    colors.forEach((c, idx) => {
      g.fillStyle = c;
      g.fillRect(idx * bw + 2, 2, bw - 4, h - 4);
      g.fillStyle = '#ffffff';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = 'bold 14px "Microsoft YaHei", sans-serif';
      g.fillText(labels[idx], idx * bw + bw / 2, h / 2, bw - 8);
    });
  });
  posterBannerTex.colorSpace = THREE.SRGBColorSpace;
  const posterBannerMat = new THREE.MeshStandardMaterial({ map: posterBannerTex, roughness: 0.45 });

  const terunAwningMat = (variant: 'cow' | 'factory') => {
    const tex = createTerunAwningTex(variant);
    return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.46, metalness: 0.08 });
  };

  const blueAwningMat = new THREE.MeshStandardMaterial({ color: 0x1674d1, roughness: 0.42, metalness: 0.12 });

  const shopPlateGlassMat = new THREE.MeshStandardMaterial({
    color: 0xd4eafc,
    roughness: 0.16,
    metalness: 0.24,
    envMapIntensity: 0.62,
    transparent: true,
    opacity: 0.30,
    depthWrite: false,
  });

  function buildRealStorefrontBay(
    spec: ShopBoxSpec,
    zWall: number,
    facing: 'N' | 'S',
    yBase: number,
    fasciaY: number,
    fasciaH: number
  ) {
    const outDir = facing === 'N' ? -1 : 1;
    const inDir = -outDir;
    const cxBay = (spec.x0 + spec.x1) / 2;
    const baySpan = spec.x1 - spec.x0;
    const bayCount = Math.max(1, spec.bays);
    const subW = baySpan / bayCount;
    const openH = 2.28;
    const intDepth = 0.52;

    const backMesh = new THREE.Mesh(new THREE.PlaneGeometry(baySpan - 0.16, openH - 0.08), getShopInteriorMat(spec.kind));
    backMesh.position.set(cxBay, yBase + openH / 2, zWall + inDir * intDepth);
    if (facing === 'N') backMesh.rotation.y = Math.PI;
    group.add(backMesh);

    shopCeilingGeos.push(box(baySpan - 0.16, 0.06, intDepth, cxBay, yBase + openH - 0.04, zWall + inDir * (intDepth / 2)));

    warmGrey1FGeos.push(box(0.18, openH, intDepth + 0.04, spec.x0 + 0.09, yBase + openH / 2, zWall + inDir * (intDepth / 2)));
    warmGrey1FGeos.push(box(0.18, openH, intDepth + 0.04, spec.x1 - 0.09, yBase + openH / 2, zWall + inDir * (intDepth / 2)));

    const glassGeo = new THREE.PlaneGeometry(baySpan - 0.18, openH - 0.06);
    if (facing === 'N') glassGeo.rotateY(Math.PI);
    glassGeo.translate(cxBay, yBase + openH / 2, zWall + outDir * 0.015);
    shopPlateGlassGeos.push(glassGeo);

    for (let bi = 0; bi < bayCount; bi++) {
      const sx0 = spec.x0 + bi * subW;
      const scx = sx0 + subW / 2;
      const cw = subW - 0.18;
      if (bi > 0) {
        warmGrey1FGeos.push(box(0.24, openH, 0.24, sx0, yBase + openH / 2, zWall + inDir * 0.08));
      }
      copingGeos.push(box(cw, 0.07, 0.1, scx, yBase + 2.14, zWall));
      copingGeos.push(box(cw, 0.07, 0.1, scx, yBase + openH - 0.04, zWall));

      const hasDoor = bi === 0 || bi === bayCount - 1 || (spec.id === 'palace' && bi === 1) || (spec.id === 'legou' && bi === 1);
      if (hasDoor) {
        const doorW = Math.min(1.68, cw * 0.54);
        const doorH = 2.12;
        copingGeos.push(box(0.065, doorH, 0.11, scx - doorW / 2, yBase + doorH / 2, zWall));
        copingGeos.push(box(0.065, doorH, 0.11, scx + doorW / 2, yBase + doorH / 2, zWall));
        copingGeos.push(box(0.045, doorH - 0.04, 0.09, scx, yBase + doorH / 2, zWall));
        turnstileSteelGeos.push(box(0.032, 0.68, 0.06, scx - 0.13, yBase + 1.05, zWall + outDir * 0.06));
        turnstileSteelGeos.push(box(0.032, 0.68, 0.06, scx + 0.13, yBase + 1.05, zWall + outDir * 0.06));
      } else {
        copingGeos.push(box(cw, 0.16, 0.14, scx, yBase + 0.08, zWall));
        for (const f of [-0.18, 0.18]) {
          copingGeos.push(box(0.05, 2.08, 0.08, scx + cw * f, yBase + 1.08, zWall));
        }
        for (const yh of [0.85, 1.48]) {
          copingGeos.push(box(cw, 0.05, 0.08, scx, yBase + yh, zWall));
        }
      }
    }

    if (spec.id === 'terun') {
      const awW = subW - 0.14;
      const slopeAng = -(Math.PI / 2 - 0.44);
      for (let bi = 0; bi < bayCount; bi++) {
        const scx = spec.x0 + (bi + 0.5) * subW;
        const variant = bi === 0 || bi === bayCount - 1 ? 'cow' : 'factory';
        const awnGrp = new THREE.Group();
        awnGrp.position.set(scx, yBase + 2.48, zWall + outDir * 0.64);
        if (facing === 'N') awnGrp.rotation.y = Math.PI;
        const slopeMesh = new THREE.Mesh(new THREE.PlaneGeometry(awW, 1.38), terunAwningMat(variant));
        slopeMesh.rotation.x = slopeAng;
        awnGrp.add(slopeMesh);
        group.add(awnGrp);
        const backing = box(awW, 0.05, 1.38).rotateX(facing === 'N' ? -0.44 : 0.44).translate(scx, yBase + 2.45, zWall + outDir * 0.64);
        blueAwningGeos.push(backing);
      }
      for (const px of [spec.x0 + 0.16, spec.x1 - 0.16]) {
        const plaque = new THREE.Mesh(
          new THREE.CircleGeometry(0.28, 24),
          new THREE.MeshStandardMaterial({ map: createTerunAwningTex('cow'), emissive: new THREE.Color(0x90d0ff), emissiveIntensity: 0.45 })
        );
        plaque.position.set(px, yBase + 2.0, zWall + outDir * 0.06);
        if (facing === 'N') plaque.rotation.y = Math.PI;
        group.add(plaque);
      }
    } else {
      const fasciaClampY = yBase > 0.2 ? fasciaY : 2.66;
      const fasciaClampH = yBase > 0.2 ? fasciaH : 0.74;
      const signW = baySpan - 0.14;
      shopSignGeos.push(box(signW + 0.16, fasciaClampH + 0.08, 0.18, cxBay, fasciaClampY, zWall + outDir * 0.09));
      const signMesh = new THREE.Mesh(new THREE.PlaneGeometry(signW, fasciaClampH), getShopSignMat(spec.id, spec.litSign));
      signMesh.position.set(cxBay, fasciaClampY, zWall + outDir * 0.19);
      if (facing === 'N') signMesh.rotation.y = Math.PI;
      group.add(signMesh);
      if (spec.id === 'palace') {
        warmLedGeos.push(box(signW + 0.08, 0.06, 0.06, cxBay, fasciaClampY + fasciaClampH / 2, zWall + outDir * 0.21));
        warmLedGeos.push(box(signW + 0.08, 0.06, 0.06, cxBay, fasciaClampY - fasciaClampH / 2, zWall + outDir * 0.21));
      } else if (spec.id === 'guoweixian') {
        redPropGeos.push(box(signW, 0.28, 0.65, cxBay, fasciaClampY - fasciaClampH / 2 - 0.12, zWall + outDir * 0.34));
      } else if (spec.id === 'mixue') {
        for (const sx of [spec.x0 + subW * 0.3, cxBay, spec.x1 - subW * 0.3]) {
          copingGeos.push(box(0.06, 0.06, 0.42, sx, fasciaClampY + fasciaClampH / 2 + 0.12, zWall + outDir * 0.22));
        }
      }
    }
  }

  const northDormNum: Record<string, string> = { A5: '1', A6: '2', A7: '3' };
  const southDormNum: Record<string, string> = { B3: '6', B4: '5', B5: '4' };

  /** Adds floor spandrel bands + pale-grey membrane roof slab bordered by butt-joined 4-edge white parapet & dark charcoal coping rim */
  function addFloorSpandrels(
    cx: number,
    cz: number,
    bw: number,
    bd: number,
    floors: number,
    fh: number,
    yStart = 1,
    customTopY?: number,
    skipEdge?: 'W' | 'E',
    zSkipRanges?: Array<[number, number]>
  ) {
    // When butt-joining an East wing/cube against the continuous West spine (`skipEdge === 'W'`),
    // trim all horizontal band & parapet/coping West extents cleanly to the spine's East outer face (zero coplanar T-junction overlap!).
    const spW = skipEdge ? bw : bw + 0.12;
    const spCx = skipEdge === 'W' ? cx + 0.06 : skipEdge === 'E' ? cx - 0.06 : cx;
    const roofW = skipEdge ? bw : bw + 0.2;
    const roofCx = skipEdge === 'W' ? cx + 0.1 : skipEdge === 'E' ? cx - 0.1 : cx;
    const parW = skipEdge ? bw : bw + 0.24;
    const parCx = skipEdge === 'W' ? cx + 0.12 : skipEdge === 'E' ? cx - 0.12 : cx;
    const copW = skipEdge ? bw : bw + 0.36;
    const copCx = skipEdge === 'W' ? cx + 0.18 : skipEdge === 'E' ? cx - 0.18 : cx;

    const zSegments: Array<[number, number]> = [];
    if (zSkipRanges && zSkipRanges.length) {
      const zMin = cz - bd / 2 - 0.06;
      const zMax = cz + bd / 2 + 0.06;
      const sorted = zSkipRanges
        .map(([a, b]): [number, number] => [Math.max(zMin, a), Math.min(zMax, b)])
        .filter(([a, b]) => b > a + 0.02)
        .sort((u, v) => u[0] - v[0]);
      let cur = zMin;
      for (const [a, b] of sorted) {
        if (a > cur + 0.02) zSegments.push([cur, a]);
        cur = Math.max(cur, b);
      }
      if (cur < zMax - 0.02) zSegments.push([cur, zMax]);
    } else {
      zSegments.push([cz - bd / 2 - 0.06, cz + bd / 2 + 0.06]);
    }

    for (let fl = yStart; fl < floors; fl++) {
      for (const [za, zb] of zSegments) {
        trimGeos.push(box(spW, 0.36, zb - za, spCx, fl * fh, (za + zb) / 2));
      }
    }
    const topY = customTopY ?? floors * fh;
    trimGeos.push(box(roofW, 0.48, bd + 0.2, roofCx, topY + 0.24, cz));
    roofDeckGeos.push(box(Math.max(0.5, bw - 0.65), 0.12, Math.max(0.5, bd - 0.65), cx, topY + 0.5, cz));
    const rw = 0.42;
    const rh = 0.26;
    const ch = 0.14;
    const cw = rw + 0.08;
    // Butt-joined 4-sided raised white parapet + dark coping rim (zero 4-corner coplanar overlap!)
    const zInnerPar = Math.max(0.2, bd + 0.24 - 2 * rw);
    const zInnerCop = Math.max(0.2, bd + 0.36 - 2 * cw);
    trimGeos.push(box(parW, rh, rw, parCx, topY + 0.48 + rh / 2, cz - bd / 2 + rw / 2 - 0.12));
    trimGeos.push(box(parW, rh, rw, parCx, topY + 0.48 + rh / 2, cz + bd / 2 - rw / 2 + 0.12));
    if (skipEdge !== 'W') {
      trimGeos.push(box(rw, rh, zInnerPar, cx - bw / 2 + rw / 2 - 0.12, topY + 0.48 + rh / 2, cz));
    }
    if (skipEdge !== 'E') {
      trimGeos.push(box(rw, rh, zInnerPar, cx + bw / 2 - rw / 2 + 0.12, topY + 0.48 + rh / 2, cz));
    }
    copingGeos.push(box(copW, ch, cw, copCx, topY + 0.48 + rh + ch / 2, cz - bd / 2 + cw / 2 - 0.18));
    copingGeos.push(box(copW, ch, cw, copCx, topY + 0.48 + rh + ch / 2, cz + bd / 2 - cw / 2 + 0.18));
    if (skipEdge !== 'W') {
      copingGeos.push(box(cw, ch, zInnerCop, cx - bw / 2 + cw / 2 - 0.18, topY + 0.48 + rh + ch / 2, cz));
    }
    if (skipEdge !== 'E') {
      copingGeos.push(box(cw, ch, zInnerCop, cx + bw / 2 - cw / 2 + 0.18, topY + 0.48 + rh + ch / 2, cz));
    }
  }

  /**
   * Builds flush modular dorm facade bays along X or Z without protruding balconies:
   * mirrored room pairs: [Recessed Window | Charcoal AC/Louver Panel] [Charcoal AC/Louver Panel | Recessed Window]
   */
  function addDormModularFacade(
    cx: number,
    cz: number,
    normal: 'N' | 'S' | 'E' | 'W',
    spanW: number,
    floors: number,
    fh: number,
    yStartFloor = 0,
    southStyle = false
  ) {
    const sgn = normal === 'S' || normal === 'E' ? 1 : -1;
    const horiz = normal === 'N' || normal === 'S';
    const pairCount = Math.max(1, Math.floor(spanW / 6.4));
    const pairW = spanW / pairCount;

    for (let fl = yStartFloor; fl < floors; fl++) {
      const y0 = fl * fh + 0.32;
      const y1 = (fl + 1) * fh - 0.24;
      const yc = (y0 + y1) / 2;
      const winH = y1 - y0;

      for (let pi = 0; pi < pairCount; pi++) {
        const pairCenter = -spanW / 2 + (pi + 0.5) * pairW;
        // Two mirrored room halves around pairCenter
        for (const side of [-1, 1] as const) {
          const roomCenter = pairCenter + side * (pairW * 0.25);
          // Outside of pair = tall window; inside of pair = charcoal vent/AC niche
          const winU = roomCenter + side * (pairW * 0.105);
          const acU = roomCenter - side * (pairW * 0.145);
          const winW = pairW * 0.24;
          const acW = pairW * 0.165;

          buildRecessedWindowWall(
            {
              cx: horiz ? cx + winU : cx,
              cz: horiz ? cz : cz + winU,
              normal,
              spanW: winW,
              y0,
              y1,
              bays: 2,
              recess: 0.34,
              mullionW: 0.08,
            },
            { glass: glassGeos, mullion: mullionGeos, piers: pierGeos }
          );

          // Mirrored vertical AC/louver niche
          const acOff = -sgn * 0.24;
          if (horiz) {
            if (southStyle) {
              // Off-white AC niche with white outdoor condenser + slim dark vent grille
              pierGeos.push(box(acW, winH, 0.14, cx + acU, yc, cz + acOff));
              acUnitGeos.push(box(acW * 0.72, 0.62, 0.32, cx + acU, y0 + 0.42, cz + acOff * 0.5));
              mullionGeos.push(box(acW * 0.42, 0.42, 0.04, cx + acU - acW * 0.1, y0 + 0.42, cz + acOff * 0.5 + sgn * 0.165));
              copingGeos.push(box(acW * 0.78, 0.85, 0.08, cx + acU, y1 - 0.55, cz + acOff * 0.7));
            } else {
              // High-contrast charcoal vertical panel matching real North dorm facade + subtle AC vent grille louvers
              copingGeos.push(box(acW, winH, 0.14, cx + acU, yc, cz + acOff));
              mullionGeos.push(box(acW * 0.72, 0.07, 0.10, cx + acU, y1 - 0.42, cz + acOff * 0.62));
              mullionGeos.push(box(acW * 0.72, 0.07, 0.10, cx + acU, y1 - 0.72, cz + acOff * 0.62));
              acUnitGeos.push(box(acW * 0.66, 0.54, 0.22, cx + acU, y0 + 0.36, cz + acOff * 0.55));
              mullionGeos.push(box(acW * 0.38, 0.36, 0.04, cx + acU, y0 + 0.36, cz + acOff * 0.55 + sgn * 0.115));
              mullionGeos.push(box(0.08, winH + 0.08, 0.24, cx + roomCenter - side * pairW * 0.03, yc, cz - sgn * 0.12));
            }
          } else {
            if (southStyle) {
              pierGeos.push(box(0.14, winH, acW, cx + acOff, yc, cz + acU));
              acUnitGeos.push(box(0.32, 0.62, acW * 0.72, cx + acOff * 0.5, y0 + 0.42, cz + acU));
              mullionGeos.push(box(0.04, 0.42, acW * 0.42, cx + acOff * 0.5 + sgn * 0.165, y0 + 0.42, cz + acU - acW * 0.1));
              copingGeos.push(box(0.08, 0.85, acW * 0.78, cx + acOff * 0.7, y1 - 0.55, cz + acU));
            } else {
              copingGeos.push(box(0.14, winH, acW, cx + acOff, yc, cz + acU));
              mullionGeos.push(box(0.10, 0.07, acW * 0.72, cx + acOff * 0.62, y1 - 0.42, cz + acU));
              mullionGeos.push(box(0.10, 0.07, acW * 0.72, cx + acOff * 0.62, y1 - 0.72, cz + acU));
              acUnitGeos.push(box(0.22, 0.54, acW * 0.66, cx + acOff * 0.55, y0 + 0.36, cz + acU));
              mullionGeos.push(box(0.04, 0.36, acW * 0.38, cx + acOff * 0.55 + sgn * 0.115, y0 + 0.36, cz + acU));
              mullionGeos.push(box(0.24, winH + 0.08, 0.08, cx - sgn * 0.12, yc, cz + roomCenter - side * pairW * 0.03));
            }
          }
        }
        // Crisp white pier separating room pairs
        const pierU = -spanW / 2 + pi * pairW;
        if (pi > 0) {
          if (horiz) pierGeos.push(box(0.42, winH + 0.2, 0.44, cx + pierU, yc, cz - sgn * 0.18));
          else pierGeos.push(box(0.44, winH + 0.2, 0.42, cx - sgn * 0.18, yc, cz + pierU));
        }
      }
    }
  }

  // =====================================================================
  // 1. NORTH ROW (A5=1号, A6=2号, A7=3号): Stepped "日" Twin-Courtyard Plan
  // =====================================================================
  const northDorms = dormDefs.filter((b) => b.z < 0).sort((a, b) => a.x - b.x);
  northDorms.forEach((b) => {
    const cx = b.x;
    const cz = b.z;
    const w = b.w; // native 1:1 68m
    const d = b.d; // native 1:1 110m
    const floors = b.floors || 5;
    const fh = b.floorH || 3.8;
    const bH = b.h; // 19.0m
    const xW = cx - w / 2;
    const xE = cx + w / 2;
    const zN = cz - d / 2; // -154
    const zS = cz + d / 2; // -44
    const wing = 13.0;
    const connH = bH - 1.0; // Central E/W recessed louver connector steps down 1m

    const solidWing = (x0: number, x1: number, z0: number, z1: number, hTop = bH, base = 0, addFacadeTrim = true) => {
      const ww = x1 - x0;
      const dd = z1 - z0;
      const hh = hTop - base;
      const wcx = (x0 + x1) / 2;
      const wcz = (z0 + z1) / 2;
      // Recessed opaque structural backing core (0.45m inset horizontally so recessed windows stay visible!)
      whiteWallGeos.push(box(Math.max(0.4, ww - 0.45), hh, Math.max(0.4, dd - 0.45), wcx, base + hh / 2, wcz));
      // Solid roof deck slab
      whiteWallGeos.push(box(ww, 0.55, dd, wcx, hTop - 0.275, wcz));
      // Ground-floor pale grey water-table curb
      if (base === 0) {
        plazaCurb(wcx, wcz, ww, dd);
      }
      if (addFacadeTrim) {
        addFloorSpandrels(wcx, wcz, ww, dd, Math.round(hTop / fh), fh, base > 0 ? 1 : 1);
      }
      ctx.collide.addAABB(x0, x1, z0, z1, hTop, b.name, base);
    };

    const plazaCurb = (wcx: number, wcz: number, ww: number, dd: number) => {
      greyPlinthGeos.push(box(ww + 0.08, 0.42, dd + 0.08, wcx, 0.21, wcz));
    };

    // --- Stepped North Front (`zN = -100`) ---
    // NW Nose: `x ∈ [xW, xW + 17.5]`
    const nwX0 = xW;
    const nwX1 = xW + 17.5;
    solidWing(nwX0, nwX1, zN, zN + wing);
    // Solid blank NW white pier (`x ∈ [xW, xW + 4.1]`) + backlit 2x2 plaque + stair glass slot at `xW + 4.5`
    whiteWallGeos.push(box(4.1, bH, wing, xW + 2.05, bH / 2, zN + wing / 2));
    buildRecessedWindowWall(
      { cx: xW + 4.55, cz: zN, normal: 'N', spanW: 0.9, y0: 0.5, y1: bH - 0.6, bays: 1, recess: 0.28 },
      { glass: stairGlassGeos, mullion: mullionGeos }
    );
    addDormPlaque(ctx, group, plaqueBackGeos, northDormNum[b.id] || '1', xW + 2.05, bH - 2.6, zN - 0.02, 'N', true);
    addDormModularFacade((xW + 5.2 + nwX1) / 2, zN, 'N', nwX1 - (xW + 5.2), floors, fh, 0, false);

    // Central Recessed North Bar: `x ∈ [nwX1, xE - 10.5], z ∈ [-96.4, -87.4]`
    const ncX0 = nwX1;
    const ncX1 = xE - 14.5;
    const npX0 = cx + 1.5; // 1F open portal X range (A6: [321.5, 328.5] includes test point 325,-92)
    const npX1 = cx + 8.5;
    const ncZ0 = zN + 3.6;
    const ncZ1 = zN + 12.6;
    // Left 1F-4F solid piece, Right 1F-4F solid piece, Overhead 2F-4F bridge over 1F portal
    solidWing(ncX0, npX0, ncZ0, ncZ1, bH, 0, false);
    solidWing(npX1, ncX1, ncZ0, ncZ1, bH, 0, false);
    solidWing(npX0, npX1, ncZ0, ncZ1, bH, fh, false);
    addFloorSpandrels((ncX0 + ncX1) / 2, (ncZ0 + ncZ1) / 2, ncX1 - ncX0, ncZ1 - ncZ0, floors, fh, 1);
    addDormModularFacade((ncX0 + ncX1) / 2, ncZ0, 'N', ncX1 - ncX0 - 1.2, floors, fh, 1, false);
    addDormModularFacade((ncX0 + npX0) / 2, ncZ0, 'N', npX0 - ncX0 - 0.8, 1, fh, 0, false);
    // 1F portal entry threshold steps + dark transom + rain canopy fascia + retractable iron-mesh gate
    courtPaveGeos.push(box(npX1 - npX0 + 2.4, 0.16, 4.2, (npX0 + npX1) / 2, 0.08, ncZ0 - 1.9));
    mullionGeos.push(box(npX1 - npX0, 0.35, 0.28, (npX0 + npX1) / 2, fh - 0.18, ncZ0 + 0.15));
    copingGeos.push(box(npX1 - npX0 + 0.6, 0.16, 1.85, (npX0 + npX1) / 2, fh - 0.08, ncZ0 - 0.92));
    for (const bx of [npX0 + 0.35, npX1 - 0.35]) {
      const br = box(0.08, 0.08, 1.8);
      br.rotateX(-0.46);
      br.translate(bx, fh + 0.36, ncZ0 - 0.85);
      mullionGeos.push(br);
    }
    addSlidingIronMeshGate((npX0 + npX1) / 2, ncZ0 + 0.48, 'x', npX1 - npX0, 1, fh, b.name);

    // NE Nose: `x ∈ [xE - 10.5, xE], z ∈ [-100, -90.5]` — architectural gable with dark-wood louver accent & recessed slot
    solidWing(ncX1, xE, zN, zN + wing);
    whiteWallGeos.push(box(xE - ncX1, bH, 0.9, (ncX1 + xE) / 2, bH / 2, zN + 0.45));
    const neMidX = (ncX1 + xE) / 2;
    woodLouverTrs.push([neMidX - 2.2, bH * 0.52, zN - 0.08, 0, 0, 0, 1.8, bH - 2.2, 0.16]);
    buildRecessedWindowWall(
      { cx: neMidX + 1.8, cz: zN, normal: 'N', spanW: 1.6, y0: fh + 0.6, y1: bH - 1.2, bays: 1, recess: 0.3 },
      { glass: stairGlassGeos, mullion: mullionGeos }
    );

    // --- North Courtyard Flanking E/W Wings (`z ∈ [-90.5, -71.5]`) ---
    const zConnN = cz - 7.5;
    const zConnS = cz + 7.5;
    solidWing(xW, xW + wing, zN + wing, zConnN);
    solidWing(xE - wing, xE, zN + wing, zConnN);
    addDormModularFacade(xW, (zN + wing + zConnN) / 2, 'W', zConnN - (zN + wing) - 0.8, floors, fh, 0, false);
    addDormModularFacade(xE, (zN + wing + zConnN) / 2, 'E', zConnN - (zN + wing) - 0.8, floors, fh, 0, false);
    // Courtyard inner faces (North courtyard)
    addDormModularFacade(cx, ncZ1, 'S', w - 2 * wing - 1.2, floors, fh, 0, false);
    addDormModularFacade(xW + wing, (ncZ1 + zConnN + 2) / 2, 'E', zConnN + 2 - ncZ1 - 0.8, floors, fh, 0, false);
    addDormModularFacade(xE - wing, (ncZ1 + zConnN + 2) / 2, 'W', zConnN + 2 - ncZ1 - 0.8, floors, fh, 0, false);

    // --- Outer E/W Dark Horizontal-Louvered Connectors (`z ∈ [-71.5, -58.5]`, stepped height `connH`) ---
    // East connector 1F has large sliding iron-mesh gate (`大铁网推拉门`); West outer wing 1F is solid
    const cpZ0 = cz - 2.5; // [-67.5, -62.5]
    const cpZ1 = cz + 2.5;
    for (const side of ['W', 'E'] as const) {
      const cX0 = side === 'W' ? xW + 0.65 : xE - wing;
      const cX1 = side === 'W' ? xW + wing : xE - 0.65;
      const cCx = (cX0 + cX1) / 2;
      const faceX = side === 'W' ? cX0 : cX1;
      if (side === 'E') {
        solidWing(cX0, cX1, zConnN, cpZ0, connH, 0, false);
        solidWing(cX0, cX1, cpZ1, zConnS, connH, 0, false);
        solidWing(cX0, cX1, cpZ0, cpZ1, connH, fh, false);
        addSlidingIronMeshGate(cX1 - 0.35, cz, 'z', cpZ1 - cpZ0, 1, fh, b.name);
        copingGeos.push(box(1.55, 0.14, cpZ1 - cpZ0 + 0.6, cX1 + 0.72, fh - 0.08, cz));
        for (const bz of [cpZ0 + 0.35, cpZ1 - 0.35]) {
          const br = box(1.5, 0.07, 0.07);
          br.rotateZ(-0.46);
          br.translate(cX1 + 0.68, fh + 0.32, bz);
          mullionGeos.push(br);
        }
        courtPaveGeos.push(box(3.4, 0.14, cpZ1 - cpZ0 + 1.8, cX1 + 1.4, 0.07, cz));
      } else {
        solidWing(cX0, cX1, zConnN, zConnS, connH, 0, false);
        addDormModularFacade(faceX, cz, 'W', zConnS - zConnN - 1.2, 1, fh, 0, false);
      }
      addFloorSpandrels(cCx, cz, cX1 - cX0, zConnS - zConnN, 3, fh, 1, connH);
      // 2F–4F dark horizontal-louvered glass bay matching `08-E-榴园3号东立面.HEIC`
      buildRecessedWindowWall(
        {
          cx: faceX,
          cz,
          normal: side,
          spanW: zConnS - zConnN - 0.6,
          y0: fh + 0.2,
          y1: connH - 0.45,
          bays: 5,
          recess: 0.24,
        },
        { glass: darkLouverGlassGeos, mullion: mullionGeos }
      );
      for (let ly = fh + 0.55; ly < connH - 0.6; ly += 0.46) {
        mullionGeos.push(box(0.16, 0.07, zConnS - zConnN - 0.5, faceX + (side === 'W' ? -0.14 : 0.14), ly, cz));
      }
    }

    // --- Central E–W Cross-Bar (`中间的那一横`, `x ∈ [xW + wing, xE - wing], z ∈ [-69.5, -60.5]`) ---
    // 1F on the WEST side (`x ∈ [cbX0, cbGapX1]`) is suspended/open for courtyard N–S pass-through; EAST side 1F is solid!
    const cbZ0 = cz - 4.5;
    const cbZ1 = cz + 4.5;
    const cbX0 = xW + wing;
    const cbX1 = xE - wing;
    const cbGapX1 = cbX0 + 6.4;
    solidWing(cbX0, cbGapX1, cbZ0, cbZ1, bH, fh, false); // West side 1F suspended open, 2F–4F above
    solidWing(cbGapX1, cbX1, cbZ0, cbZ1, bH, 0, false);   // East side 1F–4F solid
    addFloorSpandrels(cx, cz, cbX1 - cbX0, cbZ1 - cbZ0, floors, fh, 1);
    addDormModularFacade(cx, cbZ0, 'N', cbX1 - cbX0 - 1.0, floors, fh, 1, false);
    addDormModularFacade(cx, cbZ1, 'S', cbX1 - cbX0 - 1.0, floors, fh, 1, false);
    // 1F windows on the solid East section of the cross-bar
    addDormModularFacade((cbGapX1 + cbX1) / 2, cbZ0, 'N', cbX1 - cbGapX1 - 0.8, 1, fh, 0, false);
    addDormModularFacade((cbGapX1 + cbX1) / 2, cbZ1, 'S', cbX1 - cbGapX1 - 0.8, 1, fh, 0, false);
    mullionGeos.push(box(cbGapX1 - cbX0, 0.16, cbZ1 - cbZ0 - 0.4, (cbX0 + cbGapX1) / 2, fh - 0.08, cz));

    // --- South Courtyard Flanking E/W Wings (`z ∈ [-58.5, -39.5]`) ---
    const zSouthWingN = zS - wing; // -39.5
    solidWing(xW, xW + wing, zConnS, zSouthWingN);
    solidWing(xE - wing, xE, zConnS, zSouthWingN);
    addDormModularFacade(xW, (zConnS + zSouthWingN) / 2, 'W', zSouthWingN - zConnS - 0.8, floors, fh, 0, false);
    addDormModularFacade(xE, (zConnS + zSouthWingN) / 2, 'E', zSouthWingN - zConnS - 0.8, floors, fh, 0, false);
    addDormModularFacade(xW + wing, (cbZ1 + zSouthWingN) / 2, 'E', zSouthWingN - cbZ1 - 0.8, floors, fh, 0, false);
    addDormModularFacade(xE - wing, (cbZ1 + zSouthWingN) / 2, 'W', zSouthWingN - cbZ1 - 0.8, floors, fh, 0, false);

    // --- South Wing (`x ∈ [xW, xE], z ∈ [-39.5, -30.0]`): Solid Center/East + Open Walk-Through SW Turnstile Entry ---
    // Elevate the entire SW corner 1F zone + 3.6m courtyard portal (`x ∈ [xW, xW + wing + 3.6], z ∈ [zSouthWingN, zS]`)
    // to `base = fh` (2F–4F overhead) so walking past the widened turnstile lanes leads straight into the South & North courtyards!
    const swPortalX1 = xW + wing + 3.6;
    const isArcadeDorm = b.id === 'A5' || b.id === 'A6';
    if (isArcadeDorm) {
      solidWing(swPortalX1, xE, zSouthWingN, zS, bH, fh, false);
      solidWing(xE - 3.6, xE, zSouthWingN, zS, fh, 0, false);
      const colRecSpan = xE - 3.6 - swPortalX1;
      const colRecD = zS - 3.05 - zSouthWingN;
      whiteWallGeos.push(box(colRecSpan, fh, colRecD, (swPortalX1 + xE - 3.6) / 2, fh / 2, zSouthWingN + colRecD / 2));
      ctx.collide.addAABB(swPortalX1, xE - 3.6, zSouthWingN, zS - 3.05, fh, b.name);

      const arcX0 = swPortalX1 + 0.3;
      const arcX1 = xE - 3.9;
      const arcSpan = arcX1 - arcX0;
      const arcCx = (arcX0 + arcX1) / 2;
      // Slim top colonnade beam (`y = 3.17..3.55m`) keeps the recessed 1F shop fascias completely unobstructed
      whiteWallGeos.push(box(arcSpan + 0.6, 0.38, 0.42, arcCx, fh - 0.19, zS - 0.21));
      for (let ci = 0; ci <= 4; ci++) {
        const pxCol = arcX0 + (ci * arcSpan) / 4;
        whiteWallGeos.push(box(0.56, fh - 0.22, 0.64, pxCol, (fh - 0.22) / 2, zS - 0.32));
        ctx.collide.addAABB(pxCol - 0.3, pxCol + 0.3, zS - 0.68, zS + 0.02, fh, `${b.name}骑楼柱`);
      }
      greyPlinthGeos.push(box(arcSpan + 0.4, 0.08, 2.52, arcCx, fh - 0.22, zS - 1.32));
      courtPaveGeos.push(box(arcSpan + 1.8, 0.08, 6.2, arcCx, 0.04, zS + 0.45));

      const wallZ = zS - 2.45;
      const colUnit = arcSpan / 4;
      const southShops: ShopBoxSpec[] =
        b.id === 'A5'
          ? [
              { id: 'mobile', x0: arcX0 + 0.1, x1: arcX0 + colUnit, bays: 1, kind: 'telecom', litSign: 0.45 },
              { id: 'post', x0: arcX0 + colUnit, x1: arcX1 - 0.1, bays: 3, kind: 'post', litSign: 0.12 },
            ]
          : [
              { id: 'moxuan', x0: arcX0 + 0.1, x1: arcX0 + colUnit * 0.96, bays: 1, kind: 'stationery', litSign: 0.16 },
              { id: 'legou', x0: arcX0 + colUnit * 0.96, x1: arcX1 - 0.1, bays: 3, kind: 'mart', litSign: 1.85 },
            ];
      southShops.forEach((s) => buildRealStorefrontBay(s, wallZ, 'S', 0.04, 2.66, 0.74));

      if (b.id === 'A5') {
        const pMid = (southShops[1].x0 + southShops[1].x1) / 2;
        const pSpan = southShops[1].x1 - southShops[1].x0 - 0.6;
        const pStrip = new THREE.Mesh(new THREE.PlaneGeometry(pSpan, 0.42), posterBannerMat);
        pStrip.position.set(pMid, 0.62, wallZ + 0.04);
        group.add(pStrip);
        yellowKioskGeos.push(box(0.75, 1.32, 0.5, southShops[1].x1 - 0.85, 0.66, wallZ + 0.55));
        for (const bxBin of [arcX0 + colUnit * 3 - 0.55, arcX1 - 0.45]) {
          greenPropGeos.push(box(0.46, 0.82, 0.46, bxBin, 0.41, zS - 0.85));
        }
      } else {
        const mx = southShops[0];
        const lg = southShops[1];
        group.add(new THREE.Mesh(box(0.68, 1.48, 0.08, mx.x1 - 0.15, 0.74, zS - 0.95), posterBannerMat));
        for (let bi = 0; bi < 5; bi++) {
          bikeTrs.push([mx.x0 + 0.65 + bi * 0.88, 0, zS - 1.15, 0, 0.24, 0, 0.9, 0.9, 0.9]);
        }
        const blueGeo = new THREE.PlaneGeometry((lg.x1 - lg.x0) * 0.42, 0.72);
        blueGeo.translate((lg.x0 + lg.x1) / 2 - 1.8, 0.72, wallZ + 0.04);
        decalBlueGeos.push(blueGeo);
        // 3 outdoor illuminated beverage coolers standing cleanly inside colonnade against South front wall
        for (let fi = 0; fi < 3; fi++) {
          const fxLegou = lg.x1 - 1.1 - fi * 1.05;
          redPropGeos.push(box(0.84, 1.92, 0.58, fxLegou, 0.96, wallZ + 0.36));
          fridgeBodyGeos.push(box(0.70, 1.48, 0.04, fxLegou, 1.06, wallZ + 0.67));
        }
        const legouSpillMat = new THREE.MeshStandardMaterial({
          color: 0x000000,
          emissive: 0x1ee068,
          emissiveIntensity: 0,
          roughness: 1,
          metalness: 0,
          transparent: true,
          opacity: 0.48,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        ctx.nightMats.push({ mat: legouSpillMat, night: 0.24 });
        const spill = new THREE.Mesh(new THREE.PlaneGeometry(lg.x1 - lg.x0, 5.2), legouSpillMat);
        spill.rotation.x = -Math.PI / 2;
        spill.position.set((lg.x0 + lg.x1) / 2, 0.09, zS + 0.4);
        spill.userData.noGtao = true;
        group.add(spill);
      }
      solidWing(xW, swPortalX1, zSouthWingN, zS, bH, fh, false);
      addFloorSpandrels(cx, (zSouthWingN + zS) / 2, w, wing, floors, fh, 1);
      addDormModularFacade(cx, zS, 'S', w - 7.5, floors, fh, 1, false);
    } else {
      solidWing(swPortalX1, xE, zSouthWingN, zS, bH, 0, false);
      solidWing(xW, swPortalX1, zSouthWingN, zS, bH, fh, false);
      addFloorSpandrels(cx, (zSouthWingN + zS) / 2, w, wing, floors, fh, 1);
      addDormModularFacade(cx, zS, 'S', w - 7.5, floors, fh, 1, false);
      const s1Span = xE - 3.6 - swPortalX1 - 0.8;
      const s1Cx = (swPortalX1 + xE - 3.6) / 2;
      addDormModularFacade(s1Cx, zS, 'S', s1Span, 1, fh, 0, false);
    }
    // North courtyard-facing facade: 2F–4F full span + 1F East of the open SW courtyard portal
    addDormModularFacade(cx, zSouthWingN, 'N', w - 2 * wing - 1.2, floors, fh, 1, false);
    addDormModularFacade((swPortalX1 + xE - wing) / 2, zSouthWingN, 'N', xE - wing - swPortalX1 - 0.8, 1, fh, 0, false);
    // Blank corner return walls + SE stair slot + dark-wood louver accent panels on exposed South gables
    whiteWallGeos.push(box(1.6, bH - fh, wing, xW + 0.8, fh + (bH - fh) / 2, zS - wing / 2));
    whiteWallGeos.push(box(2.4, bH, wing, xE - 1.2, bH / 2, zS - wing / 2));
    woodLouverTrs.push(
      [xE - 1.8, bH * 0.52, zS + 0.08, 0, 0, 0, 1.8, bH - 2.2, 0.16],
      [xW + 1.8, fh + (bH - fh) * 0.5, zS + 0.08, 0, 0, 0, 1.6, bH - fh - 1.6, 0.16],
      [xW - 0.08, fh + (bH - fh) * 0.5, zS - 6.0, 0, 0, 0, 0.16, bH - fh - 1.6, 1.8],
      [xE + 0.08, bH * 0.52, zS - 6.0, 0, 0, 0, 0.16, bH - 2.2, 1.8]
    );
    buildRecessedWindowWall(
      { cx: xE - 3.2, cz: zS, normal: 'S', spanW: 0.9, y0: 0.5, y1: bH - 0.6, bays: 1, recess: 0.28 },
      { glass: stairGlassGeos, mullion: mullionGeos }
    );

    // SW Corner Open Vestibule: corner square column + compact glass duty-booth (宿管值班室) tucked at NW inner nook
    // + widened turnstile lanes (>= 0.95m clear) opening straight into South courtyard!
    whiteWallGeos.push(box(0.55, fh, 0.55, xW + 0.34, fh / 2, zS - 0.34));
    ctx.collide.addAABB(xW + 0.05, xW + 0.64, zS - 0.64, zS - 0.05, fh, `${b.name}西南角柱`);
    // Extended lobby paving connecting exterior sidewalk through SW vestibule directly into South courtyard
    courtPaveGeos.push(box(wing + 5.8, 0.12, wing + 3.2, xW + (wing + 3.6) / 2 - 0.5, 0.06, zS - wing / 2 + 0.5));
    // Warm ceiling transom strip & glazed interior portal frame facing the South courtyard
    mullionGeos.push(box(swPortalX1 - (xW + wing), 0.24, 0.24, (xW + wing + swPortalX1) / 2, fh - 0.12, zSouthWingN + 0.12));
    warmLedGeos.push(box(wing + 1.8, 0.08, 0.35, xW + (wing + 3.0) / 2, fh - 0.08, zS - wing * 0.45));
    // Glazed partition wall along East interior wall of vestibule (`x = swPortalX1`) + compact NW duty booth (`x ∈ [xW+0.5, xW+3.5], z ∈ [zSouthWingN+0.3, zSouthWingN+2.7]`)
    buildRecessedWindowWall(
      { cx: swPortalX1, cz: zS - wing / 2, normal: 'W', spanW: wing - 1.4, y0: 0.2, y1: fh - 0.3, bays: 3, recess: 0.16 },
      { glass: shopGlassGeos, mullion: mullionGeos }
    );
    // Compact glass-walled duty booth tucked against North-West inner wall (leaves 9.5m+ wide vestibule & 3.6m courtyard portal clear!)
    const boothW = 3.0;
    const boothD = 2.4;
    const boothCx = xW + 2.1;
    const boothCz = zSouthWingN + 1.45;
    whiteWallGeos.push(box(boothW, 0.95, boothD, boothCx, 0.475, boothCz));
    mullionGeos.push(box(boothW + 0.08, 0.14, boothD + 0.08, boothCx, fh - 0.07, boothCz));
    buildRecessedWindowWall(
      { cx: boothCx, cz: boothCz + boothD / 2, normal: 'S', spanW: boothW - 0.3, y0: 0.95, y1: fh - 0.15, bays: 2, recess: 0.08 },
      { glass: shopGlassGeos, mullion: mullionGeos }
    );
    buildRecessedWindowWall(
      { cx: boothCx + boothW / 2, cz: boothCz, normal: 'E', spanW: boothD - 0.3, y0: 0.95, y1: fh - 0.15, bays: 2, recess: 0.08 },
      { glass: shopGlassGeos, mullion: mullionGeos }
    );
    ctx.collide.addAABB(boothCx - boothW / 2, boothCx + boothW / 2, boothCz - boothD / 2, boothCz + boothD / 2, fh, `${b.name}门禁值班室`);

    // 4 South-facing turnstiles + 4 West-facing turnstiles with widened walk-through lanes (`pitch 1.18m`, clear gap `1.04m >= 0.95m`)
    const lanePitch = 1.18;
    for (let gi = 0; gi < 5; gi++) {
      // South row pedestals & 4 open-flap swing-gate lanes (`z = zS - 0.9`)
      const gx = xW + 1.45 + gi * lanePitch;
      const gz = zS - 0.9;
      turnstileSteelGeos.push(box(0.14, 0.96, 1.05, gx, 0.48, gz));
      if (gi < 4) {
        // Retracted transparent swing-gate blades along pedestal side so lanes are visibly passable
        turnstileGlowGeos.push(box(0.18, 0.66, 0.05, gx + 0.18, 0.54, gz - 0.24));
        turnstileGlowGeos.push(box(0.18, 0.66, 0.05, gx + lanePitch - 0.18, 0.54, gz - 0.24));
        turnstileGlowGeos.push(box(0.10, 0.05, 0.14, gx + 0.08, 0.98, gz + 0.32));
      }
      // West column pedestals & 4 open-flap swing-gate lanes (`x = xW + 0.9`)
      const wx = xW + 0.9;
      const wz = zS - 6.15 + gi * lanePitch;
      turnstileSteelGeos.push(box(1.05, 0.96, 0.14, wx, 0.48, wz));
      if (gi < 4) {
        turnstileGlowGeos.push(box(0.05, 0.66, 0.18, wx + 0.24, 0.54, wz + 0.18));
        turnstileGlowGeos.push(box(0.05, 0.66, 0.18, wx + 0.24, 0.54, wz + lanePitch - 0.18));
        turnstileGlowGeos.push(box(0.14, 0.05, 0.10, wx - 0.32, 0.98, wz + 0.08));
      }
    }

    // --- Rooftop: 4 Pale-Grey Penthouses + West Solar Rack + Water Tanks + Continuous Outer-Perimeter Warm-White LED Strip ---
    // Pushed cleanly outside outer cornice (`0.38m`) with thicker 0.28x0.24m profile & full corner bridges (zero flicker, zero breaks)
    const ledYMain = bH + 0.56;
    const ledYConn = connH + 0.56;
    const out = 0.38;
    const stripW = 0.28;
    const stripH = 0.24;
    const ledSegs: Array<[number, number, number, number, number]> = [
      // North stepped outer perimeter (N facing -> Z shifted -out)
      [xW - out, zN - out, nwX1 + out, zN - out, ledYMain],
      [nwX1 + out, zN - out, nwX1 + out, ncZ0 - out, ledYMain],
      [nwX1 + out, ncZ0 - out, ncX1 - out, ncZ0 - out, ledYMain],
      [ncX1 - out, ncZ0 - out, ncX1 - out, zN - out, ledYMain],
      [ncX1 - out, zN - out, xE + out, zN - out, ledYMain],
      // East outer perimeter (main wings + horizontal corner bridges + stepped-down connector)
      [xE + out, zN - out, xE + out, zConnN, ledYMain],
      [xE + out, zConnN, xE - 0.65 + out, zConnN, ledYConn],
      [xE - 0.65 + out, zConnN, xE - 0.65 + out, zConnS, ledYConn],
      [xE - 0.65 + out, zConnS, xE + out, zConnS, ledYConn],
      [xE + out, zConnS, xE + out, zS + out, ledYMain],
      // South outer perimeter
      [xE + out, zS + out, xW - out, zS + out, ledYMain],
      // West outer perimeter (main wings + horizontal corner bridges + stepped-down connector)
      [xW - out, zS + out, xW - out, zConnS, ledYMain],
      [xW - out, zConnS, xW + 0.65 - out, zConnS, ledYConn],
      [xW + 0.65 - out, zConnS, xW + 0.65 - out, zConnN, ledYConn],
      [xW + 0.65 - out, zConnN, xW - out, zConnN, ledYConn],
      [xW - out, zConnN, xW - out, zN - out, ledYMain],
    ];
    for (const [ax, az, bx, bz, ly] of ledSegs) {
      const len = Math.hypot(bx - ax, bz - az);
      if (Math.abs(bz - az) < 0.05) {
        warmLedGeos.push(box(len + stripW, stripH, stripW, (ax + bx) / 2, ly, az));
      } else {
        warmLedGeos.push(box(stripW, stripH, len + stripW, ax, ly, (az + bz) / 2));
      }
    }
    // Vertical LED drops connecting main parapet down to E/W connectors flush with corner bridges
    const dropH = Math.abs(ledYMain - ledYConn) + stripH;
    for (const vx of [xE + out, xW - out]) {
      for (const vz of [zConnN, zConnS]) {
        warmLedGeos.push(box(stripW, dropH, stripW, vx, (ledYMain + ledYConn) / 2, vz));
      }
    }

    // 4 pale grey rooftop penthouses
    const phSpecs: Array<[number, number, number, number, number]> = [
      [xW + 6.5, zN + 5.0, 7.0, 4.6, 2.9], // NW wide
      [xE - 5.2, zN + 4.8, 4.6, 4.4, 2.8], // NE square
      [xE - 6.0, zS - 4.8, 6.8, 4.6, 3.1], // SE larger
      [xW + 5.2, zS - 4.8, 4.6, 4.4, 2.8], // SW compact
    ];
    for (const [px, pz, pw, pd, ph] of phSpecs) {
      trimGeos.push(box(pw, ph, pd, px, bH + ph / 2 + 0.4, pz));
      copingGeos.push(box(pw + 0.2, 0.16, pd + 0.2, px, bH + ph + 0.48, pz));
      // Rooftop parapet exhaust vent cowl per penthouse
      acUnitGeos.push(box(0.85, 0.55, 0.85, px + pw * 0.22, bH + ph + 0.82, pz));
      copingGeos.push(box(1.12, 0.12, 1.12, px + pw * 0.22, bH + ph + 1.14, pz));
    }
    // West wing rooftop tilted solar collector rack + white water tanks
    for (let si = 0; si < 3; si++) {
      const sg = box(5.4, 0.12, 6.2, 0, 0, 0);
      sg.rotateX(0.38);
      sg.translate(xW + 4.8, bH + 1.4, zN + 16 + si * 7.8);
      solarGeos.push(sg);
    }
    for (let ti = 0; ti < 3; ti++) {
      const tk = new THREE.CylinderGeometry(0.65, 0.65, 1.8, 12);
      tk.translate(xW + 4.8, bH + 1.3, zConnS + 6.5 + ti * 2.1);
      waterTankGeos.push(tk);
    }

    // --- Inner Courtyards: Paved Walkways + Twin Landscaped Lawn Beds (`(cx, -79)` unobstructed) ---
    courtPaveGeos.push(box(w - 2 * wing + 0.4, 0.05, ncZ1 - ncZ0 + 38, cx, 0.025, cz));
    const nBeds: Array<[number, number, number, number]> = [
      [cx - 7.6, cz - d * 0.21, 6.4, 10.6],
      [cx + 7.6, cz - d * 0.21, 6.4, 10.6],
      [cx - 7.6, cz + d * 0.21, 6.4, 11.4],
      [cx + 7.6, cz + d * 0.21, 6.4, 11.4],
    ];
    nBeds.forEach(([bx, bz, bw, bd], bi) => {
      lawnGeos.push(box(bw, 0.12, bd, bx, 0.06, bz));
      ctx.courtPlanters.push({ x: bx, z: bz, w: bw, d: bd, seed: (b.x * 5 + bi * 17) | 0 });
      benchGeos.push(box(2.0, 0.42, 0.55, bx, 0.24, bz + bd / 2 + 0.55));
    });

    // Click picking & info registration
    const pickBox = new THREE.Mesh(
      box(w, bH, d, cx, bH / 2, cz),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    registerBuilding(
      ctx,
      group,
      pickBox,
      {
        name: b.name,
        tag: `${floors}F · 榴园宿舍`,
        desc:
          b.id === 'A5'
            ? '学生宿舍楼，一层设移动营业厅与快递便民站。'
            : b.id === 'A6'
              ? '学生宿舍楼，一层设墨轩文体与新工乐购超市。'
              : '四层合院学生宿舍，配屋顶太阳能与晾晒区。',
      },
      cx,
      cz,
      w,
      d,
      bH,
      bH + 3.2,
      true
    );
    group.add(buildContactAOApron(w, d, 2.2, cx, cz, P.aoSkirt, 0.024));
  });

  // 2 Inter-Building 1F Cross-Alley Overhead Connecting Bridges (`A5–A6` & `A6–A7`) + Open-Air Bike Rows
  for (let i = 0; i < northDorms.length - 1; i++) {
    const left = northDorms[i];
    const right = northDorms[i + 1];
    const gx0 = left.x + left.w / 2;
    const gx1 = right.x - right.w / 2;
    const midX = (gx0 + gx1) / 2;
    const alleyW = gx1 - gx0;
    const bridgeZ = left.z + left.d / 2 - 5.5;
    // Overhead 1F connecting bridge (bottom clearance 4.2m, walkable underneath!)
    whiteWallGeos.push(box(alleyW + 0.6, 1.15, 4.2, midX, 4.78, bridgeZ));
    copingGeos.push(box(alleyW + 0.7, 0.16, 4.3, midX, 5.42, bridgeZ));
    warmLedGeos.push(box(alleyW - 0.6, 0.08, 0.6, midX, 4.18, bridgeZ));
    ctx.collide.addAABB(gx0 - 0.2, gx1 + 0.2, bridgeZ - 2.1, bridgeZ + 2.1, 5.5, '宿舍过街连廊', 4.2);

    // Open-air bicycle/e-bike parking rows onto North dorm front aprons (clear of N-S alley roads!)
    const bxStart = left.x - left.w / 2 + 18.0;
    for (let bx = bxStart; bx <= bxStart + 24; bx += 2.2) {
      bikeTrs.push([bx, 0, left.z - left.d / 2 - 2.5, 0, 0.08, 0, 1, 1, 1]);
    }
  }
  // North red perimeter running track alongside dorm north avenue (`z = -159.0`, raised above 0.12 sidewalk)
  redTrackGeos.push(box(296, 0.06, 2.8, 458.8, 0.13, -159.0));

  // =====================================================================
  // 2. SOUTH ROW (B3=6号, B4=5号, B5=4号): E-Shape 3-Slab + West Timber Spine + East 1F Pergola
  // =====================================================================
  const southDorms = dormDefs.filter((b) => b.z > 0).sort((a, b) => a.x - b.x);
  southDorms.forEach((b) => {
    const cx = b.x;
    const cz = b.z;
    const w = b.w; // native 1:1 76–78m
    const d = b.d; // native 1:1 123m
    const floors = b.floors || 5;
    const fh = b.floorH || 3.85;
    const bH = b.h; // 19.25m
    const xW = cx - w / 2;
    const xE = cx + w / 2;
    const zN = cz - d / 2; // 27
    const zS = cz + d / 2; // 150
    const slabD = 13.0;
    const spineW = 13.0;

    // 3 East-West Slabs (cleanly partitioned East of continuous West spine so zero coplanar T-junction overlaps occur!)
    const slabZ0s = [zN, cz - slabD / 2, zS - slabD]; // [25.0, 59.25, 93.5]
    const cz1 = (zN + slabD + (cz - slabD / 2)) / 2; // 47.875
    const cz2 = (cz + slabD / 2 + (zS - slabD)) / 2; // 82.125
    const spCx = xW + spineW / 2;
    const eastWingW = w - spineW;
    const eastWingCx = xW + spineW + eastWingW / 2;
    const wallCoreH = bH - 0.55; // Butt-joins cleanly beneath 0.55m roof slab!

    // Unified continuous West N–S Spine roof slab, parapet & coping along full d = 80m;
    // break 1F-3F horizontal spandrel bands cleanly around the two recessed West wood-louver portals!
    const portalSpan = 10.6;
    const portalFrameHalfZ = portalSpan / 2 + 0.72;
    whiteWallGeos.push(box(spineW, 0.55, d, spCx, bH - 0.275, cz));
    addFloorSpandrels(spCx, cz, spineW, d, floors, fh, 1, undefined, undefined, [
      [cz1 - portalFrameHalfZ, cz1 + portalFrameHalfZ],
      [cz2 - portalFrameHalfZ, cz2 + portalFrameHalfZ],
    ]);

    slabZ0s.forEach((sz0, si) => {
      const sz1 = sz0 + slabD;
      const scz = (sz0 + sz1) / 2;
      const hasNorthShopRow = si === 0 && (b.id === 'B3' || b.id === 'B4');
      if (hasNorthShopRow) {
        whiteWallGeos.push(box(eastWingW - 0.45, fh, slabD - 1.25, eastWingCx - 0.225, fh / 2, scz + 0.4));
        whiteWallGeos.push(box(eastWingW - 0.45, wallCoreH - fh, slabD - 0.85, eastWingCx - 0.225, fh + (wallCoreH - fh) / 2, scz));
        whiteWallGeos.push(box(spineW - 0.5, fh, slabD - 0.84, xW + 0.5 + (spineW - 0.5) / 2, fh / 2, scz + 0.4));
        whiteWallGeos.push(box(spineW - 0.5, wallCoreH - fh, slabD - 0.04, xW + 0.5 + (spineW - 0.5) / 2, fh + (wallCoreH - fh) / 2, scz));
        whiteWallGeos.push(box(0.5, wallCoreH, slabD - 0.04, xW + 0.25, wallCoreH / 2, scz));
      } else {
        whiteWallGeos.push(box(eastWingW - 0.45, wallCoreH, slabD - 0.85, eastWingCx - 0.225, wallCoreH / 2, scz));
        whiteWallGeos.push(box(spineW - 0.5, wallCoreH, slabD - 0.04, xW + 0.5 + (spineW - 0.5) / 2, wallCoreH / 2, scz));
        whiteWallGeos.push(box(0.5, wallCoreH, slabD - 0.04, xW + 0.25, wallCoreH / 2, scz));
      }
      whiteWallGeos.push(box(eastWingW, 0.55, slabD, eastWingCx, bH - 0.275, scz));
      addFloorSpandrels(eastWingCx, scz, eastWingW, slabD, floors, fh, 1, undefined, 'W');
      ctx.collide.addAABB(xW, xE, sz0, sz1, bH, b.name);

      // East blank gable finish stopping cleanly below roof slab (`y = wallCoreH`) + slim dark-glass stair slit
      whiteWallGeos.push(box(0.9, wallCoreH, slabD - 0.04, xE - 0.45, wallCoreH / 2, scz));
      buildRecessedWindowWall(
        { cx: xE, cz: scz, normal: 'E', spanW: 0.9, y0: 0.6, y1: bH - 0.6, bays: 1, recess: 0.28 },
        { glass: stairGlassGeos, mullion: mullionGeos }
      );

      // South slab West gable gets iconic 2x2 red plaque (flush gable already placed above, zero overlap!)
      if (si === 2) {
        addDormPlaque(ctx, group, plaqueBackGeos, southDormNum[b.id] || '6', xW - 0.02, bH - 2.6, sz1 - 3.0, 'W', false);
      }

      // Non-overlapping 1F grey plinth cladding on West gable of North & Middle slabs (trimmed cleanly below y = 3.32)
      if (si === 0 || si === 1) {
        greyPlinthGeos.push(box(0.12, 3.32, slabD - 0.08, xW - 0.06, 1.66, scz));
      }
      // Surface-mounted framed corridor windows proud of West gable xW (2F-4F, avoids buried recess)
      for (let fl = 1; fl < floors; fl++) {
        const wy0 = fl * fh + 0.85;
        const wy1 = (fl + 1) * fh - 0.75;
        const wyc = (wy0 + wy1) * 0.5;
        const wh = wy1 - wy0;
        const span = 3.8;
        stairGlassGeos.push(box(0.06, wh, span, xW - 0.14, wyc, scz));
        mullionGeos.push(box(0.08, 0.1, span + 0.16, xW - 0.18, wy0 - 0.04, scz));
        mullionGeos.push(box(0.08, 0.1, span + 0.16, xW - 0.18, wy1 + 0.04, scz));
        mullionGeos.push(box(0.08, wh + 0.16, 0.1, xW - 0.18, wyc, scz - span * 0.5));
        mullionGeos.push(box(0.08, wh + 0.16, 0.1, xW - 0.18, wyc, scz));
        mullionGeos.push(box(0.08, wh + 0.16, 0.1, xW - 0.18, wyc, scz + span * 0.5));
      }

      // North-facing facade of each slab: 2F-4F modular bays on shop rows; full 1F-4F on B5
      const northStartFl = hasNorthShopRow ? 1 : 0;
      addDormModularFacade(cx + 3.2, sz0, 'N', w - spineW - 9.0, floors, fh, northStartFl, true);
      // South-facing facade of each slab: modular 1F–4F bays
      addDormModularFacade(cx + 4.8, sz1, 'S', w - spineW - 2.0, floors, fh, 0, true);

      // Protruding stairwell shaft: omit on B3 North storefront face; sits cleanly between 明鑫|新工智印 & 楚明眼镜 on B4
      if (!(b.id === 'B3' && si === 0)) {
        const stX = xE - 8.5;
        const stY0 = hasNorthShopRow ? 0.75 : 0;
        const stH = bH + 2.6 - stY0;
        copingGeos.push(box(3.0, stH, 1.05, stX, stY0 + stH / 2, sz0 - 0.52));
        buildRecessedWindowWall(
          { cx: stX, cz: sz0 - 1.05, normal: 'N', spanW: 1.4, y0: stY0 + 0.5, y1: bH + 1.8, bays: 1, recess: 0.22 },
          { glass: stairGlassGeos, mullion: mullionGeos }
        );
      }

      // Rooftop: 2 full-length East-West tilted solar PV collector rows + West light-grey bulkhead
      for (const rowOff of [-2.4, 2.4]) {
        const sg = box(w - 5.0, 0.12, 3.2, 0, 0, 0);
        sg.rotateX(0.38);
        sg.translate(cx, bH + 1.35, scz + rowOff);
        solarGeos.push(sg);
      }
      trimGeos.push(box(4.2, 2.5, 4.0, xW + 4.8, bH + 1.65, scz));
      copingGeos.push(box(4.4, 0.16, 4.2, xW + 4.8, bH + 2.96, scz));
      acUnitGeos.push(box(0.82, 0.52, 0.82, xW + 5.7, bH + 3.28, scz));
      copingGeos.push(box(1.06, 0.12, 1.06, xW + 5.7, bH + 3.58, scz));
    });

    // --- 1F Active Storefronts along North face of North Slab (`z = zN = 25.0`, ONLY on B3 & B4 per real photos) ---
    if (b.id === 'B3' || b.id === 'B4') {
      const yBase = 0.75;
      warmGrey1FGeos.push(box(w - 0.4, 0.92, 0.26, cx, 3.12, zN + 0.08));
      warmGrey1FGeos.push(box(0.9, yBase + 2.66, 0.35, xW + 0.45, (yBase + 2.66) / 2, zN + 0.12));
      warmGrey1FGeos.push(box(0.65, yBase + 2.66, 0.35, xE - 0.32, (yBase + 2.66) / 2, zN + 0.12));

      // Raised light-grey stone terrace plinth (`y = 0..0.75m`) + 5 crisp stone step risers + sidewalk apron
      courtPaveGeos.push(box(w + 0.6, yBase, 2.1, cx, yBase / 2, zN - 0.95));
      for (let ki = 0; ki < 5; ki++) {
        const sy = 0.75 - (ki + 1) * 0.15;
        if (sy > 0.04) {
          courtPaveGeos.push(box(w - 5.2, sy, 0.28, cx, sy / 2, zN - 2.08 - ki * 0.28));
        }
      }
      courtPaveGeos.push(box(w + 2.8, 0.08, 3.2, cx, 0.04, zN - 3.6));

      // Stainless-steel multi-bar accessible ramps (`无障碍坡道`) at East (B3/B4) & West (B4) terrace ends
      const rampEnds = b.id === 'B4' ? [xW + 1.4, xE - 1.4] : [xE - 1.4];
      for (const rx of rampEnds) {
        const rDir = rx < cx ? -1 : 1;
        const rSlug = box(2.8, 0.22, 1.35).rotateZ(rDir * -0.24).translate(rx + rDir * 0.4, 0.4, zN - 1.5);
        courtPaveGeos.push(rSlug);
        const rail = box(2.7, 0.045, 0.045).rotateZ(rDir * -0.24).translate(rx + rDir * 0.4, 1.05, zN - 2.15);
        turnstileSteelGeos.push(rail);
        for (const pxOff of [-0.9, 0, 0.9]) {
          turnstileSteelGeos.push(box(0.045, 0.95, 0.045, rx + rDir * 0.4 + pxOff, 0.68, zN - 2.15));
        }
      }

      // --- Re-anchored 1F shopfronts relative to native xW (real 1:1 human scale!) ---
      const sx = (off: number) => xW + off * (w / 45);
      if (b.id === 'B4') {
        warmGrey1FGeos.push(box(3.2, 2.7, 0.35, sx(2.3), yBase + 1.35, zN + 0.06));
        buildRecessedWindowWall({ cx: sx(2.3), cz: zN, normal: 'N', spanW: 2.2, y0: yBase + 0.2, y1: yBase + 2.4, bays: 2, recess: 0.2 }, { glass: glassGeos, mullion: copingGeos });

        const b4Shops: ShopBoxSpec[] = [
          { id: 'terun', x0: sx(3.7), x1: sx(16.1), bays: 5, kind: 'dairy', litSign: 0.4 },
          { id: 'youquanjia', x0: sx(16.1), x1: sx(25.3), bays: 4, kind: 'snack', litSign: 1.75 },
          { id: 'mingxinPrint', x0: sx(25.3), x1: sx(34.5), bays: 4, kind: 'print', litSign: 1.75 },
          { id: 'chuming', x0: sx(38.4), x1: sx(44.2), bays: 3, kind: 'optical', litSign: 0.88 },
        ];
        b4Shops.forEach((s) => buildRealStorefrontBay(s, zN, 'N', yBase, 3.16, 0.88));
        acUnitGeos.push(box(0.95, 1.35, 0.45, sx(10.1), yBase + 0.68, zN - 0.55));
        acUnitGeos.push(box(0.85, 0.72, 0.42, sx(29.9), yBase + 0.36, zN - 0.52));
        redPropGeos.push(box(0.45, 0.8, 0.45, sx(1.3), 0.4, zN - 2.9));
        for (const pxPlant of [sx(26.0), sx(33.7)]) {
          whiteWallGeos.push(box(0.45, 0.46, 0.45, pxPlant, yBase + 0.23, zN - 0.55));
          greenPropGeos.push(box(0.42, 0.55, 0.42, pxPlant, yBase + 0.72, zN - 0.55));
        }
      } else {
        warmGrey1FGeos.push(box(20.0, 2.7, 0.35, sx(7.6), yBase + 1.35, zN + 0.06));
        for (let wi = 0; wi < 4; wi++) {
          buildRecessedWindowWall(
            { cx: sx(2.6 + wi * 3.25), cz: zN, normal: 'N', spanW: 1.8, y0: yBase + 0.35, y1: yBase + 2.35, bays: 1, recess: 0.22 },
            { glass: glassGeos, mullion: copingGeos }
          );
        }
        benchGeos.push(box(1.1, 0.52, 0.7, sx(13.1), yBase + 0.26, zN - 0.85));

        const b3Shops: ShopBoxSpec[] = [
          { id: 'palace', x0: sx(14.3), x1: sx(23.5), bays: 4, kind: 'burger', litSign: 1.75 },
          { id: 'mixue', x0: sx(23.5), x1: sx(29.7), bays: 3, kind: 'tea', litSign: 0.48 },
          { id: 'cotti', x0: sx(29.7), x1: sx(33.3), bays: 2, kind: 'cafe', litSign: 0.78 },
          { id: 'guoweixian', x0: sx(36.5), x1: sx(44.1), bays: 3, kind: 'fruit', litSign: 1.78 },
        ];
        b3Shops.forEach((s) => buildRealStorefrontBay(s, zN, 'N', yBase, 3.16, 0.88));

        warmGrey1FGeos.push(box(4.6, 2.7, 0.35, sx(34.9), yBase + 1.35, zN + 0.08));
        buildRecessedWindowWall({ cx: sx(34.9), cz: zN, normal: 'N', spanW: 2.1, y0: yBase, y1: yBase + 2.25, bays: 2, recess: 0.22 }, { glass: shopGlassGeos, mullion: copingGeos });

        for (const mxBox of [sx(16.0), sx(21.9)]) {
          yellowKioskGeos.push(box(0.58, 1.36, 0.22, mxBox, yBase + 0.68, zN - 0.55));
        }
        greenPropGeos.push(box(2.4, 0.44, 0.38, sx(15.9), yBase + 0.22, zN - 0.35));
        redPropGeos.push(box(0.08, 0.52, 0.52, sx(14.25), yBase + 2.1, zN - 0.35));
        redPropGeos.push(box(1.9, 0.03, 1.55, sx(25.3), yBase + 0.02, zN - 0.85));
        const cupGeo = new THREE.CylinderGeometry(0.22, 0.16, 1.15, 10);
        cupGeo.translate(sx(28.1), yBase + 0.58, zN - 0.72);
        redPropGeos.push(cupGeo);
        acUnitGeos.push(box(0.85, 0.68, 0.42, sx(23.45), yBase + 0.34, zN - 0.48));
        // Prominent protruding red Cotti blade sign cantilevered at East corner next to dark gap bay
        copingGeos.push(box(0.08, 0.08, 0.65, sx(33.18), yBase + 2.58, zN - 0.34));
        copingGeos.push(box(0.08, 0.08, 0.65, sx(33.18), yBase + 2.12, zN - 0.34));
        redPropGeos.push(box(0.14, 0.84, 0.84, sx(33.18), yBase + 2.35, zN - 0.68));
        const bladeSide = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.64, 0.68), getShopSignMat('cotti', 0.95));
        bladeSide.position.set(sx(33.18), yBase + 2.35, zN - 0.68);
        group.add(bladeSide);
        copingGeos.push(box(0.45, 0.85, 0.32, sx(32.5), yBase + 0.42, zN - 0.68));
        [0xc81e24, 0xc81e24, 0xc81e24, 0x1a3e8c, 0x258a42].forEach((_, fi) => {
          const fx = sx(43.3) - fi * 1.12;
          const bodyGeo = box(0.74, 1.92, 0.62, fx, yBase + 0.96, zN - 0.48);
          if (fi < 3) redPropGeos.push(bodyGeo);
          else if (fi === 3) decalBlueGeos.push(bodyGeo);
          else greenPropGeos.push(bodyGeo);
          fridgeBodyGeos.push(box(0.62, 1.48, 0.04, fx, yBase + 1.06, zN - 0.80));
        });
        for (let ci = 0; ci < 3; ci++) {
          benchGeos.push(box(0.48, 0.35, 0.48, sx(37.1) + ci * 0.55, yBase + 0.18, zN - 0.62));
        }
      }
      const spillW = b.id === 'B4' ? 39.5 : 29.8;
      const spillCx = b.id === 'B4' ? cx + 0.5 : cx + 6.8;
      const tGeo = new THREE.PlaneGeometry(spillW, 4.6);
      tGeo.rotateX(-Math.PI / 2);
      tGeo.translate(spillCx, 0.77, zN - 1.8);
      terraceSpillGeos.push(tGeo);
    } else {
      greyPlinthGeos.push(box(w - 0.3, 0.42, 0.18, cx + 0.05, 0.21, zN - 0.09));
      courtPaveGeos.push(box(w + 2.0, 0.08, 3.4, cx, 0.04, zN - 1.7));
    }

    // --- Continuous West N–S Spine Bridges (`x ∈ [xW, xW + spineW]`) between Slabs ---
    [
      [zN + slabD, cz - slabD / 2, cz1],
      [cz + slabD / 2, zS - slabD, cz2],
    ].forEach(([gapZ0, gapZ1, gapCz]) => {
      const gLen = gapZ1 - gapZ0;
      const pSpan = 10.6;
      const pY0 = 3.85;
      const pY1 = bH - 0.55;
      const pZ0 = gapCz - pSpan / 2;
      const pZ1 = gapCz + pSpan / 2;
      const cheekLen = (gLen - pSpan) / 2;

      // North & South solid spine cheek walls flanking the recessed portal (flush with slabs at x = xW)
      if (cheekLen > 0.1) {
        const nCheekZ = gapZ0 + cheekLen / 2;
        const sCheekZ = gapZ1 - cheekLen / 2;
        whiteWallGeos.push(box(spineW, wallCoreH, cheekLen - 0.02, spCx, wallCoreH / 2, nCheekZ));
        whiteWallGeos.push(box(spineW, wallCoreH, cheekLen - 0.02, spCx, wallCoreH / 2, sCheekZ));
        // Non-overlapping 1F grey plinth cladding strictly on cheek flanks below y = 3.32
        greyPlinthGeos.push(box(0.12, 3.32, cheekLen - 0.08, xW - 0.06, 1.66, nCheekZ));
        greyPlinthGeos.push(box(0.12, 3.32, cheekLen - 0.08, xW - 0.06, 1.66, sCheekZ));
        if (cheekLen > 3.2) {
          const cSpan = Math.min(4.2, cheekLen - 2.0);
          for (const czFlank of [nCheekZ, sCheekZ]) {
            for (let fl = 1; fl < floors; fl++) {
              const wy0 = fl * fh + 0.85;
              const wy1 = (fl + 1) * fh - 0.75;
              const wyc = (wy0 + wy1) * 0.5;
              const wh = wy1 - wy0;
              stairGlassGeos.push(box(0.06, wh, cSpan, xW - 0.14, wyc, czFlank));
              mullionGeos.push(box(0.08, 0.1, cSpan + 0.16, xW - 0.18, wy0 - 0.04, czFlank));
              mullionGeos.push(box(0.08, 0.1, cSpan + 0.16, xW - 0.18, wy1 + 0.04, czFlank));
              mullionGeos.push(box(0.08, wh + 0.16, 0.1, xW - 0.18, wyc, czFlank - cSpan * 0.5));
              mullionGeos.push(box(0.08, wh + 0.16, 0.1, xW - 0.18, wyc, czFlank));
              mullionGeos.push(box(0.08, wh + 0.16, 0.1, xW - 0.18, wyc, czFlank + cSpan * 0.5));
            }
          }
        }
      }

      // Recessed spine backing walls inside the portal Z span:
      // 2F–4F backing cleanly behind louver glass (`xW + 1.15`), 1F backing cleanly behind lobby (`xW + 1.55`)!
      const upperDepth = spineW - 1.15;
      whiteWallGeos.push(box(upperDepth, wallCoreH - pY0, pSpan, xW + 1.15 + upperDepth / 2, pY0 + (wallCoreH - pY0) / 2, gapCz));
      const lobbyDepth = spineW - 1.55;
      whiteWallGeos.push(box(lobbyDepth, pY0, pSpan, xW + 1.55 + lobbyDepth / 2, pY0 / 2, gapCz));
      ctx.collide.addAABB(xW, xW + spineW, gapZ0, gapZ1, bH, b.name);

      // Monumental 2F–4F Deeply Recessed Vertical Dark-Brown Wood-Louver Portal on West Outer Face (`x = xW`)
      // Butt-joined outer projecting picture frame strictly West of spine face (`x ∈ [xW - 1.04, xW - 0.01]`, ZERO coplanar/interpenetrating overlap!)
      const topBeamH = 0.54;
      const botBeamH = 0.50;
      const topBeamYc = pY1 + 0.24; // y ∈ [13.62, 14.16], cleanly below roof spandrel (14.20)
      const botBeamYc = pY0 - botBeamH / 2; // y ∈ [3.35, 3.85], cleanly above 1F grey plinth (3.32)
      const jambY0 = botBeamYc + botBeamH / 2;
      const jambY1 = topBeamYc - topBeamH / 2;
      const jambH = jambY1 - jambY0;
      const jambYc = (jambY0 + jambY1) / 2;
      const frameOuterZ = pSpan + 1.4;
      const frameX = xW - 0.525;
      const frameDepth = 1.03;
      whiteWallGeos.push(box(frameDepth, topBeamH, frameOuterZ, frameX, topBeamYc, gapCz));
      whiteWallGeos.push(box(frameDepth, botBeamH, frameOuterZ, frameX, botBeamYc, gapCz));
      whiteWallGeos.push(box(frameDepth, jambH, 0.70, frameX, jambYc, pZ0 - 0.35));
      whiteWallGeos.push(box(frameDepth, jambH, 0.70, frameX, jambYc, pZ1 + 0.35));
      // Recessed inner horizontal sill & ceiling return strictly inside portal span (`x ∈ [xW, xW + 1.12]`, `z ∈ [pZ0, pZ1]`)
      whiteWallGeos.push(box(1.12, botBeamH, pSpan - 0.02, xW + 0.56, botBeamYc, gapCz));
      // Dark glazing cleanly recessed in front of xW + 1.15 backing wall
      stairGlassGeos.push(box(0.16, jambH - 0.08, pSpan - 0.1, xW + 0.78, jambYc, gapCz));
      // 20 vertical dark-brown wood louvers (unobstructed continuous vertical slats from 2F sill to 4F soffit)
      for (let li = 0; li < 20; li++) {
        const lz = gapCz - (pSpan - 1.2) / 2 + (li * (pSpan - 1.2)) / 19;
        woodLouverTrs.push([xW + 0.14, jambYc, lz, 0, 0, 0, 0.40, jambH - 0.12, 0.11]);
      }

      // Recessed 1F main entrance glazed lobby (cleanly in front of xW + 1.55 backing wall) + rain canopy & granite landing steps
      buildRecessedWindowWall(
        { cx: xW + 0.88, cz: gapCz, normal: 'W', spanW: pSpan - 0.8, y0: 0.35, y1: 3.30, bays: 5, recess: 0.25 },
        { glass: shopGlassGeos, mullion: mullionGeos }
      );
      copingGeos.push(box(1.85, 0.16, pSpan - 0.2, xW - 0.92, 3.52, gapCz));
      for (const rz of [gapCz - (pSpan * 0.42), gapCz + (pSpan * 0.42)]) {
        mullionGeos.push(box(0.12, 3.18, 0.12, xW - 1.72, 1.76, rz));
      }
      courtPaveGeos.push(box(1.9, 0.34, pSpan - 0.4, xW - 0.95, 0.17, gapCz));

      // Projecting 4F White Courtyard Stair/Common Cube (`x ∈ [xW + spineW, xW + spineW + 4.2]`) with 4x4 square windows facing East
      // Butt-joined cleanly East of spine (`skipEdge: 'W'`) so spandrels/parapets never pierce the spine!
      const cbW = 4.2;
      const cbD = 8.8;
      const cbCx = xW + spineW + cbW / 2;
      whiteWallGeos.push(box(cbW - 0.04, wallCoreH, cbD, cbCx + 0.02, wallCoreH / 2, gapCz));
      whiteWallGeos.push(box(cbW, 0.55, cbD, cbCx, bH - 0.275, gapCz));
      addFloorSpandrels(cbCx, gapCz, cbW, cbD, floors, fh, 1, undefined, 'W');
      ctx.collide.addAABB(xW + spineW, xW + spineW + cbW, gapCz - cbD / 2, gapCz + cbD / 2, bH, b.name);
      for (let rf = 0; rf < 4; rf++) {
        buildRecessedWindowWall(
          {
            cx: xW + spineW + cbW,
            cz: gapCz,
            normal: 'E',
            spanW: cbD - 1.6,
            y0: rf * fh + 0.95,
            y1: rf * fh + 2.35,
            bays: 4,
            recess: 0.25,
            pierW: 0.55,
          },
          { glass: glassGeos, mullion: mullionGeos, piers: pierGeos }
        );
      }
      // Penthouse crowning courtyard cube
      trimGeos.push(box(5.4, 3.0, 6.0, xW + spineW - 0.5, bH + 1.9, gapCz));
      copingGeos.push(box(5.6, 0.18, 6.2, xW + spineW - 0.5, bH + 3.48, gapCz));
    });

    // --- East Side OPEN E-Shape 1F White Ladder Pergola Trellis (0_0 roi08 exact: NO solid tall east wing!) ---
    [
      [zN + slabD, cz - slabD / 2, cz1],
      [cz + slabD / 2, zS - slabD, cz2],
    ].forEach(([gapZ0, gapZ1, gapCz]) => {
      const gLen = gapZ1 - gapZ0;
      const pW = 9.8;
      const pX0 = xE - pW;
      const pCx = xE - pW / 2;
      const pH = 3.6;
      // Longitudinal edge beams
      pergolaWhiteGeos.push(box(0.32, 0.34, gLen, pX0 + 0.16, pH, gapCz));
      pergolaWhiteGeos.push(box(0.32, 0.34, gLen, xE - 0.16, pH, gapCz));
      // Slim perimeter columns every ~4.5m + open ground walkway underneath
      const nCols = Math.max(3, Math.round(gLen / 4.8));
      for (let ci = 0; ci <= nCols; ci++) {
        const zc = gapZ0 + 0.6 + (ci / nCols) * (gLen - 1.2);
        pergolaWhiteGeos.push(box(0.36, pH, 0.36, pX0 + 0.18, pH / 2, zc));
        pergolaWhiteGeos.push(box(0.36, pH, 0.36, xE - 0.18, pH / 2, zc));
      }
      // Transverse white louver slats (open sky between ribs!)
      for (let sz = gapZ0 + 0.8; sz < gapZ1 - 0.5; sz += 1.15) {
        pergolaWhiteGeos.push(box(pW - 0.2, 0.18, 0.16, pCx, pH + 0.14, sz));
      }
      // East courtyard mouth decorative plinth curb (low, unobstructed walkway)
      courtPaveGeos.push(box(pW + 1.2, 0.06, gLen, pCx, 0.03, gapCz));
    });
    // Foundation planting strips along S & W walls (north shopfronts on B3/B4 remain completely open!)
    lawnGeos.push(box(w - 6, 0.24, 3.0, cx, 0.12, zS + 2.2));
    lawnGeos.push(box(3.0, 0.24, d - 14, xW - 2.2, 0.12, cz));
    if (b.id === 'B5') {
      lawnGeos.push(box(w - 6, 0.24, 3.0, cx, 0.12, zN - 2.2));
    }

    // --- South Courtyards: Paved Plazas + Twin Lawn Beds (leaving East->Center `(cx+8, cz1)` walkway wide open!) ---
    [cz1, cz2].forEach((cCz, ci) => {
      courtPaveGeos.push(box(w - spineW + 2, 0.05, 22.8, cx + spineW / 2, 0.025, cCz));
      const sBeds: Array<[number, number, number, number]> = [
        [cx - 1.8, cCz, 7.6, 10.4],
        [cx + 13.6, cCz, 5.4, 10.4],
      ];
      sBeds.forEach(([bx, bz, bw, bd], bi) => {
        lawnGeos.push(box(bw, 0.12, bd, bx, 0.06, bz));
        ctx.courtPlanters.push({ x: bx, z: bz, w: bw, d: bd, seed: (b.x * 11 + ci * 29 + bi * 7) | 0 });
        benchGeos.push(box(2.0, 0.42, 0.55, bx, 0.24, bz + bd / 2 + 0.55));
      });
    });

    // Continuous E-shape rooftop golden LED strip matching North Row (A5-A7)
    const eLedY = bH + 0.22;
    const eOut = 0.38;
    const eStripW = 0.28;
    const eStripH = 0.24;
    const eLedSegs: Array<[number, number, number, number]> = [
      [xW - eOut, zN - eOut, xE + eOut, zN - eOut],
      [xE + eOut, zN - eOut, xE + eOut, zN + slabD + eOut],
      [xE + eOut, zN + slabD + eOut, xW + spineW + eOut, zN + slabD + eOut],
      [xW + spineW + eOut, zN + slabD + eOut, xW + spineW + eOut, cz - slabD / 2 - eOut],
      [xW + spineW + eOut, cz - slabD / 2 - eOut, xE + eOut, cz - slabD / 2 - eOut],
      [xE + eOut, cz - slabD / 2 - eOut, xE + eOut, cz + slabD / 2 + eOut],
      [xE + eOut, cz + slabD / 2 + eOut, xW + spineW + eOut, cz + slabD / 2 + eOut],
      [xW + spineW + eOut, cz + slabD / 2 + eOut, xW + spineW + eOut, zS - slabD - eOut],
      [xW + spineW + eOut, zS - slabD - eOut, xE + eOut, zS - slabD - eOut],
      [xE + eOut, zS - slabD - eOut, xE + eOut, zS + eOut],
      [xE + eOut, zS + eOut, xW - eOut, zS + eOut],
      [xW - eOut, zS + eOut, xW - eOut, zN - eOut],
    ];
    for (const [ax, az, bx, bz] of eLedSegs) {
      const len = Math.hypot(bx - ax, bz - az);
      if (Math.abs(bz - az) < 0.05) {
        warmLedGeos.push(box(len + eStripW, eStripH, eStripW, (ax + bx) / 2, eLedY, az));
      } else {
        warmLedGeos.push(box(eStripW, eStripH, len + eStripW, ax, eLedY, (az + bz) / 2));
      }
    }

    const pickBox = new THREE.Mesh(
      box(w, bH, d, cx, bH / 2, cz),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    registerBuilding(
      ctx,
      group,
      pickBox,
      {
        name: b.name,
        tag: `${floors}F · 榴园宿舍`,
        desc:
          b.id === 'B4'
            ? '四层板式学生宿舍，北侧一层为天润与打印眼镜店。'
            : b.id === 'B3'
              ? '四层板式学生宿舍，北侧一层为水果与饮品餐饮店。'
              : '四层学生宿舍楼，配屋顶太阳能热水系统。',
      },
      cx,
      cz,
      w,
      d,
      bH,
      bH + 3.2,
      true
    );
    group.add(buildContactAOApron(w, d, 2.2, cx, cz, P.aoSkirt, 0.024));
  });

    // South lakeside jogging track south of B3–B5 (`z = 156.5`, raised above 0.12 sidewalk)
    redTrackGeos.push(box(296, 0.06, 2.4, 461.5, 0.13, 156.5));

  // Flush all cohesive batched meshes
  addMergedMesh(group, whiteWallGeos, P.whitePanel, true, true);
  addMergedMesh(group, [...trimGeos, ...pierGeos, ...pergolaWhiteGeos], P.whiteConcrete, true, true);
  addMergedMesh(group, copingGeos, copingMat, true, true);
  addMergedMesh(group, roofDeckGeos, roofDeckMat, true, true);
  addMergedMesh(group, greyPlinthGeos, plinthGreyMat, true, true);
  addMergedMesh(group, warmGrey1FGeos, warmGrey1FMat, true, true);
  addMergedMesh(group, mullionGeos, P.mullion, false, true);
  addMergedMesh(group, [...glassGeos, ...stairGlassGeos], dormWinMat, false, false);
  addMergedMesh(group, darkLouverGlassGeos, P.darkGlass, false, false);
  addMergedMesh(group, [...acUnitGeos, ...waterTankGeos], tankWhiteMat, true, true);
  addMergedMesh(group, solarGeos, M.solar, true, true);
  addMergedMesh(group, warmLedGeos, P.warmLedStrip, false, false);
  addMergedMesh(group, plaqueBackGeos, plaqueBackMat, true, true);
  addMergedMesh(group, shopGlassGeos, shopGlowGlassMat, false, false);
  addMergedMesh(group, shopSignGeos, copingMat, false, true);
  if (blueAwningGeos.length) addMergedMesh(group, blueAwningGeos, blueAwningMat, true, true);
  if (redPropGeos.length) addMergedMesh(group, redPropGeos, redSignPropMat, true, true);
  if (greenPropGeos.length) addMergedMesh(group, greenPropGeos, greenPropMat, true, true);
  addMergedMesh(group, courtPaveGeos, P.plazaStone, false, true);
  addMergedMesh(group, lawnGeos, P.turfGreen, false, true);
  addMergedMesh(group, redTrackGeos, redTrackMat, false, true);
  addMergedMesh(group, benchGeos, woodLouverMat, true, true);
  addMergedMesh(group, ironGateGeos, ironGateMat, true, true);
  addMergedMesh(group, turnstileSteelGeos, turnstileSteelMat, true, true);
  addMergedMesh(group, turnstileGlowGeos, turnstileGlowMat, false, false);
  if (shopCeilingGeos.length) addMergedMesh(group, shopCeilingGeos, shopCeilingMat, false, false);
  if (shopPlateGlassGeos.length) {
    const pgMesh = addMergedMesh(group, shopPlateGlassGeos, shopPlateGlassMat, false, false);
    if (pgMesh) {
      pgMesh.userData.noGtao = true;
      pgMesh.renderOrder = 3;
    }
  }
  if (fridgeBodyGeos.length) addMergedMesh(group, fridgeBodyGeos, fridgeBodyMat, false, false);
  if (decalBlueGeos.length) addMergedMesh(group, decalBlueGeos, decalBlueMat, false, true);
  if (yellowKioskGeos.length) addMergedMesh(group, yellowKioskGeos, yellowKioskMat, true, true);
  if (terraceSpillGeos.length) {
    const terraceSpillMat = new THREE.MeshStandardMaterial({
      color: 0x000000,
      emissive: 0xffe4b8,
      emissiveIntensity: 0,
      roughness: 1,
      metalness: 0,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    ctx.nightMats.push({ mat: terraceSpillMat, night: 0.2 });
    const tsMesh = addMergedMesh(group, terraceSpillGeos, terraceSpillMat, false, false);
    if (tsMesh) tsMesh.userData.noGtao = true;
  }

  if (woodLouverTrs.length) {
    const louvers = instG(box(1, 1, 1, 0, 0, 0), woodLouverMat, woodLouverTrs);
    group.add(louvers);
  }

  if (bikeTrs.length) {
    const bikeMat = new THREE.MeshStandardMaterial({ color: 0x3b4856, roughness: 0.45, metalness: 0.65 });
    const bikeGeo = box(1.55, 0.92, 0.42, 0, 0.46, 0);
    const bikes = instG(bikeGeo, bikeMat, bikeTrs);
    group.add(bikes);
  }
}
