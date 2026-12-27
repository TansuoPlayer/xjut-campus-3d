import * as THREE from 'three';
import { canvasTex, createRoofTextSpacedTex, createVSignTex } from '../../engine/stylizedTextures';
import { attachWorldDetailPbr } from '../../engine/worldDetailPbr';
import { motto, type StandardBuildingDef } from '../layout';
import type { CampusContext } from '../types';
import {
  addMergedMesh,
  addParapetRoof,
  attachNightWindowRhythm,
  box,
  buildContactAOApron,
  buildRecessedWindowWall,
  instG,
  type InstTransform,
  registerBuilding,
  type StylePalette,
} from './architecturalKit';
import type { SharedMaterials } from '../buildings';

function createBookStoneTex(): THREE.CanvasTexture {
  return canvasTex(512, 512, (g) => {
    g.fillStyle = '#dedfda';
    g.fillRect(0, 0, 512, 512);
    let seed = 4109;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0xffffffff;
    };
    for (let i = 0; i < 4200; i++) {
      const x = rnd() * 512;
      const y = rnd() * 512;
      const v = 200 + Math.floor(rnd() * 34);
      g.fillStyle = `rgba(${v},${v + 1},${v - 2},${(0.18 + rnd() * 0.22).toFixed(2)})`;
      g.fillRect(x, y, 2, 2);
    }
    // Subtle fair-faced architectural concrete seam variation
    g.strokeStyle = 'rgba(155,160,154,0.16)';
    g.lineWidth = 1.5;
    for (let y = 128; y < 512; y += 128) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(512, y);
      g.stroke();
    }
  });
}

function createBookPageEdgeTex(): THREE.CanvasTexture {
  return canvasTex(512, 256, (g) => {
    g.fillStyle = '#e5e6e0';
    g.fillRect(0, 0, 512, 256);
    for (let y = 6; y < 252; y += 7) {
      g.fillStyle = y % 14 === 0 ? 'rgba(138,142,136,0.46)' : 'rgba(166,170,164,0.28)';
      g.fillRect(0, y, 512, 2);
      g.fillStyle = 'rgba(255,255,252,0.42)';
      g.fillRect(0, y + 2, 512, 1.5);
    }
  });
}

function createBookOpenPageTex(): THREE.CanvasTexture {
  return canvasTex(1024, 512, (g) => {
    g.fillStyle = '#e8e9e4';
    g.fillRect(0, 0, 1024, 512);
    // Soft central spine crease shading
    const spine = g.createLinearGradient(440, 0, 584, 0);
    spine.addColorStop(0, 'rgba(120,124,118,0)');
    spine.addColorStop(0.45, 'rgba(105,109,104,0.26)');
    spine.addColorStop(0.5, 'rgba(84,88,82,0.42)');
    spine.addColorStop(0.55, 'rgba(105,109,104,0.24)');
    spine.addColorStop(1, 'rgba(120,124,118,0)');
    g.fillStyle = spine;
    g.fillRect(440, 0, 144, 512);

    // Subtle carved light-grey reading lines & school motto layout on both open stone pages
    g.fillStyle = 'rgba(116,120,114,0.28)';
    for (const baseX of [76, 566]) {
      g.fillRect(baseX, 62, 382, 4);
      for (let r = 0; r < 11; r++) {
        const w = r === 10 ? 228 : r % 3 === 0 ? 344 : 374;
        g.fillRect(baseX, 102 + r * 30, w, 5);
      }
      g.fillStyle = 'rgba(116,120,114,0.22)';
    }
    // Delicate outer stone margin frame
    g.strokeStyle = 'rgba(130,134,128,0.24)';
    g.lineWidth = 3;
    g.strokeRect(42, 36, 434, 440);
    g.strokeRect(548, 36, 434, 440);
  });
}

/** Crisp aspect-corrected synchronous vector XJUT circular crest (no opaque-disk/async/oval distortion) */
function drawXjutVectorCrest(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  color: string,
  aspectScaleX = 1
) {
  g.save();
  g.translate(cx, cy);
  g.scale(aspectScaleX, 1);
  g.strokeStyle = color;
  g.fillStyle = color;
  g.lineCap = 'round';
  g.lineJoin = 'round';

  // Outer thick circular seal ring + fine inner ring
  g.lineWidth = r * 0.095;
  g.beginPath();
  g.arc(0, 0, r, 0, Math.PI * 2);
  g.stroke();

  g.lineWidth = r * 0.042;
  g.beginPath();
  g.arc(0, 0, r * 0.72, 0, Math.PI * 2);
  g.stroke();

  // Top arc: spaced Chinese characters "新疆工业学院"
  const topChars = ['新', '疆', '工', '业', '学', '院'];
  const arcR = r * 0.855;
  g.font = `bold ${Math.round(r * 0.165)}px "Microsoft YaHei", "KaiTi", serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let i = 0; i < topChars.length; i++) {
    const ang = -Math.PI * 0.82 + (i / (topChars.length - 1)) * (Math.PI * 0.64);
    g.save();
    g.rotate(ang + Math.PI * 0.5);
    g.fillText(topChars[i], 0, -arcR);
    g.restore();
  }

  // Bottom arc: "2024" + subtle flanking dots
  g.font = `bold ${Math.round(r * 0.14)}px "Arial", "Microsoft YaHei", sans-serif`;
  g.fillText('2024', 0, r * 0.86);
  for (const ang of [-Math.PI * 0.88, -Math.PI * 0.12]) {
    g.beginPath();
    g.arc(Math.cos(ang) * arcR, Math.sin(ang) * arcR, r * 0.028, 0, Math.PI * 2);
    g.fill();
  }

  // Inner core: stylized Kunlun three-peak ridge + open-book V + crisp "XJUT" mark
  g.lineWidth = r * 0.055;
  g.beginPath();
  g.moveTo(-r * 0.44, r * 0.04);
  g.lineTo(-r * 0.24, -r * 0.20);
  g.lineTo(-r * 0.10, -r * 0.04);
  g.lineTo(0, -r * 0.34);
  g.lineTo(r * 0.12, -r * 0.04);
  g.lineTo(r * 0.26, -r * 0.18);
  g.lineTo(r * 0.44, r * 0.04);
  g.stroke();

  g.lineWidth = r * 0.046;
  g.beginPath();
  g.moveTo(-r * 0.36, r * 0.16);
  g.quadraticCurveTo(-r * 0.18, r * 0.05, 0, r * 0.22);
  g.quadraticCurveTo(r * 0.18, r * 0.05, r * 0.36, r * 0.16);
  g.stroke();

  g.font = `900 ${Math.round(r * 0.22)}px "Arial", "Microsoft YaHei", sans-serif`;
  g.fillText('XJUT', 0, r * 0.42);
  g.restore();
}

function createBookPlaqueTex(): THREE.CanvasTexture {
  return canvasTex(1024, 768, (g) => {
    // Match exact cool-grey stone plinth color (#dedfda) so zero sticker-border artifact appears
    g.fillStyle = '#dedfda';
    g.fillRect(0, 0, 1024, 768);
    let seed = 7717;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0xffffffff;
    };
    for (let i = 0; i < 3600; i++) {
      const v = 204 + Math.floor(rnd() * 28);
      g.fillStyle = `rgba(${v},${v + 1},${v - 2},0.22)`;
      g.fillRect(rnd() * 1024, rnd() * 768, 2, 2);
    }

    const crimson = '#9e1f1c';
    // 1024x768 canvas mapped to 2.44x1.56m plane -> aspectScaleX = (1.56/2.44)*(1024/768) = 0.8525
    drawXjutVectorCrest(g, 512, 238, 128, crimson, 0.8525);

    // Single-line horizontal burgundy calligraphic school name
    g.fillStyle = crimson;
    g.font = 'bold 116px "KaiTi", "STKaiti", "FangSong", serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('新疆工业学院', 512, 534);
  });
}

function createLixueBeamSignTex(): THREE.CanvasTexture {
  return canvasTex(384, 96, (g) => {
    g.clearRect(0, 0, 384, 96);
    g.fillStyle = '#c82b20';
    g.font = 'bold 64px "Microsoft YaHei", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('励 学 楼', 192, 48);
  });
}

function createIJutPlaqueTex(): THREE.CanvasTexture {
  return canvasTex(2048, 192, (g) => {
    g.fillStyle = '#d41f30';
    g.fillRect(0, 0, 2048, 192);
    // Subtle satin painted border highlight
    g.strokeStyle = 'rgba(255,255,255,0.18)';
    g.lineWidth = 4;
    g.strokeRect(4, 4, 2040, 184);

    // 2048x192 canvas mapped to 15.6x0.84m plane -> aspectScaleX = (0.84/15.6)*(2048/192) = 0.5744
    drawXjutVectorCrest(g, 608, 96, 68, '#ffffff', 0.5744);

    // Center: calligraphic 新疆工业学院 over Xinjiang University of Technology
    g.fillStyle = '#ffffff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = 'bold 68px "KaiTi", "STKaiti", serif';
    g.fillText('新疆工业学院', 954, 72);
    g.font = 'bold 30px "Microsoft YaHei", Arial, sans-serif';
    g.fillText('Xinjiang University of Technology', 954, 134);

    // Subtle divider line
    g.fillStyle = 'rgba(255,255,255,0.58)';
    g.fillRect(1214, 40, 4, 112);

    // Right: stylized white three-peak mountain mark + 青春新工 / XJUT YOUTH
    g.strokeStyle = '#ffffff';
    g.lineWidth = 8;
    g.lineJoin = 'round';
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(1254, 128);
    g.lineTo(1284, 78);
    g.lineTo(1306, 110);
    g.lineTo(1332, 60);
    g.lineTo(1364, 116);
    g.lineTo(1382, 86);
    g.lineTo(1408, 128);
    g.stroke();

    g.textAlign = 'left';
    g.font = 'bold 52px "Microsoft YaHei", sans-serif';
    g.fillText('青春新工', 1432, 74);
    g.font = 'bold 28px "Microsoft YaHei", Arial, sans-serif';
    g.fillText('XJUT YOUTH', 1434, 128);
  });
}

/**
 * Generates a sculpted gull-wing open book core (`6.9m wide x 3.2m deep`),
 * tilted `-0.20 rad` around X so open pages angle upward facing NORTH (-Z)
 * and the underside / vertical plinth faces SOUTH (+Z) toward Lixue Building.
 */
function gullWingTopY(x: number): number {
  const t = Math.min(1, Math.abs(x) / 3.45);
  // Spine dip at x=0 (1.50m), smooth convex arch crest near t=0.52 (2.28m), flare to outer edge (1.62m)
  return 1.50 + Math.sin(t * Math.PI * 0.96) * 0.80 - t * t * 0.14;
}

function createOpenBookGeo(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-3.45, gullWingTopY(-3.45));
  for (let i = 1; i <= 32; i++) {
    const x = -3.45 + (6.9 * i) / 32;
    s.lineTo(x, gullWingTopY(x));
  }
  // Tapered underside wings meeting central vertical plinth cleanly
  s.lineTo(2.42, 0.24);
  s.quadraticCurveTo(1.12, 0.56, 0, 0.30);
  s.quadraticCurveTo(-1.12, 0.56, -2.42, 0.24);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 3.16,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.04,
    bevelSegments: 2,
    curveSegments: 24,
  });
  geo.translate(0, 0, -1.58);
  geo.rotateX(-0.20);
  return geo;
}

/** Slightly proud carved open-page upper sheets following the gull-wing arch for clean top inscription */
function createOpenBookTopPagesGeo(): THREE.BufferGeometry {
  const segX = 40;
  const zHalf = 1.54;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let iz = 0; iz <= 1; iz++) {
    const z = iz === 0 ? -zHalf : zHalf;
    const v = iz === 0 ? 1 : 0;
    for (let ix = 0; ix <= segX; ix++) {
      const u = ix / segX;
      const x = -3.42 + u * 6.84;
      pos.push(x, gullWingTopY(x) + 0.055, z);
      uv.push(u, v);
    }
  }
  for (let ix = 0; ix < segX; ix++) {
    const a = ix;
    const b = ix + 1;
    const c = segX + 1 + ix;
    const d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.rotateX(-0.20);
  return g;
}

/** Solid lower cover rim wrapping the outer flared edges and underside lip */
function createOpenBookCoverRimGeo(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-3.52, gullWingTopY(-3.45) - 0.12);
  s.lineTo(-2.50, 0.18);
  s.quadraticCurveTo(-1.12, 0.48, 0, 0.22);
  s.quadraticCurveTo(1.12, 0.48, 2.50, 0.18);
  s.lineTo(3.52, gullWingTopY(3.45) - 0.12);
  s.lineTo(3.42, gullWingTopY(3.45) - 0.02);
  s.lineTo(2.40, 0.28);
  s.quadraticCurveTo(1.12, 0.58, 0, 0.34);
  s.quadraticCurveTo(-1.12, 0.58, -2.40, 0.28);
  s.lineTo(-3.42, gullWingTopY(-3.45) - 0.02);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 3.30,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.025,
    bevelSegments: 2,
    curveSegments: 20,
  });
  geo.translate(0, 0, -1.65);
  geo.rotateX(-0.20);
  return geo;
}

/** Sculpted thin horizontal page-layer bands along the north/south curved cross-section ends of the open book */
function createOpenBookPageRidgesGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const segX = 28;
  const bands = 6;
  for (let b = 0; b < bands; b++) {
    const frac = 0.16 + (b / (bands - 1)) * 0.72;
    const pts: Array<[number, number]> = [];
    for (let i = 0; i <= segX; i++) {
      const x = -3.38 + (6.76 * i) / segX;
      const topY = gullWingTopY(x);
      const ax = Math.abs(x);
      const botY = ax > 2.42
        ? 0.24 + ((ax - 2.42) / 1.03) * (gullWingTopY(3.45) - 0.24)
        : 0.30 + Math.sin((ax / 2.42) * Math.PI) * 0.16;
      pts.push([x, botY + (topY - botY) * frac]);
    }
    const bandHalfH = 0.022;
    const s = new THREE.Shape();
    s.moveTo(pts[0][0], pts[0][1] + bandHalfH);
    for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1] + bandHalfH);
    for (let i = pts.length - 1; i >= 0; i--) s.lineTo(pts[i][0], pts[i][1] - bandHalfH);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: 3.30, bevelEnabled: false });
    g.translate(0, 0, -1.65);
    g.rotateX(-0.20);
    parts.push(g);
  }
  const merged = new THREE.BufferGeometry();
  let totalVerts = 0;
  for (const p of parts) totalVerts += p.attributes.position.count;
  const posArr = new Float32Array(totalVerts * 3);
  const normArr = new Float32Array(totalVerts * 3);
  let off = 0;
  for (const p of parts) {
    const pp = p.attributes.position.array as Float32Array;
    const nn = p.attributes.normal.array as Float32Array;
    posArr.set(pp, off);
    normArr.set(nn, off);
    off += pp.length;
    p.dispose();
  }
  merged.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
  return merged;
}

/** Plump, smooth 3D crimson heart (height 2.42m, base tip seated at y=0, extruded Z in [-0.28, +0.28]) */
function createHeartGeo(): THREE.BufferGeometry {
  const hs = new THREE.Shape();
  hs.moveTo(0, 0.0);
  hs.bezierCurveTo(-0.75, 0.58, -1.40, 1.18, -1.32, 1.78);
  hs.bezierCurveTo(-1.26, 2.28, -0.78, 2.52, -0.36, 2.40);
  hs.bezierCurveTo(-0.14, 2.34, -0.04, 2.18, 0, 2.02);
  hs.bezierCurveTo(0.04, 2.18, 0.14, 2.34, 0.36, 2.40);
  hs.bezierCurveTo(0.78, 2.52, 1.26, 2.28, 1.32, 1.78);
  hs.bezierCurveTo(1.40, 1.18, 0.75, 0.58, 0, 0.0);
  const g = new THREE.ExtrudeGeometry(hs, {
    depth: 0.44,
    bevelEnabled: true,
    bevelThickness: 0.14,
    bevelSize: 0.08,
    bevelSegments: 6,
    curveSegments: 28,
  });
  g.translate(0, 0, -0.22);
  // Subtle pillow-puff displacement toward center of heart for plump sculpted volume
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const dNorm = Math.hypot(x / 1.38, (y - 1.32) / 1.32);
    const puff = Math.max(0, 1.0 - dNorm * dNorm) * 0.16;
    pos.setZ(i, z + Math.sign(z) * puff);
  }
  g.computeVertexNormals();
  return g;
}

/** Heavy sans-serif 3D extruded block letter shapes (`height = 2.40m`, seated flush at y=0) */
function extrudeBlockLetter(shapes: THREE.Shape | THREE.Shape[]): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shapes, {
    depth: 0.44,
    bevelEnabled: true,
    bevelThickness: 0.068,
    bevelSize: 0.042,
    bevelSegments: 4,
    curveSegments: 22,
  });
  g.translate(0, 0, -0.22);
  return g;
}

function createBlockLetterGeo(ch: 'I' | 'X' | 'J' | 'U' | 'T'): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const H = 2.40;
  if (ch === 'I') {
    s.moveTo(-0.34, 0);
    s.lineTo(0.34, 0);
    s.lineTo(0.34, H);
    s.lineTo(-0.34, H);
    s.closePath();
  } else if (ch === 'T') {
    s.moveTo(-0.33, 0);
    s.lineTo(0.33, 0);
    s.lineTo(0.33, H - 0.52);
    s.lineTo(0.92, H - 0.52);
    s.lineTo(0.92, H);
    s.lineTo(-0.92, H);
    s.lineTo(-0.92, H - 0.52);
    s.lineTo(-0.33, H - 0.52);
    s.closePath();
  } else if (ch === 'X') {
    s.moveTo(-0.92, 0);
    s.lineTo(-0.32, 0);
    s.lineTo(0, 0.72);
    s.lineTo(0.32, 0);
    s.lineTo(0.92, 0);
    s.lineTo(0.34, H * 0.5);
    s.lineTo(0.90, H);
    s.lineTo(0.30, H);
    s.lineTo(0, 1.66);
    s.lineTo(-0.30, H);
    s.lineTo(-0.90, H);
    s.lineTo(-0.34, H * 0.5);
    s.closePath();
  } else if (ch === 'J') {
    s.moveTo(0.76, H);
    s.lineTo(0.76, 0.80);
    s.bezierCurveTo(0.76, 0.24, 0.36, -0.02, -0.14, -0.02);
    s.bezierCurveTo(-0.62, -0.02, -0.84, 0.24, -0.84, 0.72);
    s.lineTo(-0.28, 0.72);
    s.bezierCurveTo(-0.28, 0.52, -0.20, 0.44, -0.04, 0.44);
    s.bezierCurveTo(0.14, 0.44, 0.22, 0.56, 0.22, 0.84);
    s.lineTo(0.22, H);
    s.closePath();
  } else {
    // 'U'
    s.moveTo(-0.88, H);
    s.lineTo(-0.34, H);
    s.lineTo(-0.34, 0.86);
    s.bezierCurveTo(-0.34, 0.56, -0.20, 0.44, 0, 0.44);
    s.bezierCurveTo(0.20, 0.44, 0.34, 0.56, 0.34, 0.86);
    s.lineTo(0.34, H);
    s.lineTo(0.88, H);
    s.lineTo(0.88, 0.80);
    s.bezierCurveTo(0.88, 0.24, 0.50, -0.02, 0, -0.02);
    s.bezierCurveTo(-0.50, -0.02, -0.88, 0.24, -0.88, 0.80);
    s.closePath();
  }
  return extrudeBlockLetter(s);
}

/**
 * Generates the monolithic cream-white sloped-roof Grand Stepped Lecture Hall volume
 * (`width` along X, `depth` along Z from `zMin` to `zMin+depth`, sloping from `hNorth` down to `hSouth`).
 */
function createSlopedLectureHallGeo(
  cx: number,
  zMin: number,
  width: number,
  depth: number,
  yBase: number,
  hNorth: number,
  hSouth: number
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, yBase);
  shape.lineTo(depth, yBase);
  shape.lineTo(depth, hSouth);
  shape.lineTo(0, hNorth);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
  geo.translate(0, 0, -width / 2);
  geo.rotateY(-Math.PI / 2);
  geo.translate(cx, 0, zMin);
  return geo;
}

export function buildLixueBuilding(
  ctx: CampusContext,
  group: THREE.Object3D,
  b: StandardBuildingDef,
  P: StylePalette,
  _M: SharedMaterials
) {
  const cx = b.x; // 3.75
  const cz = b.z; // 252.0
  const w = b.w || 111.5; // 0_0 exact 111.5m x 80.0m
  const d = b.d || 80.0;
  const h = b.h || 25.8;

  const zf = cz - d / 2; // North main entrance facade (z = 212)
  const zb = cz + d / 2; // South rear facade (z = 292)
  const xw = cx - w / 2; // West outer edge (x = -52)
  const xe = cx + w / 2; // East outer edge (x = +59.5)

  // Real-world spatial divisions verified against 0_0 3DGS orthophoto
  const northD = 23.0;
  const northSouthZ = zf + northD; // z = 235
  const bridgeSpan = 14.0;
  const bridgeSouthZ = northSouthZ + bridgeSpan; // z = 249
  const southD = 18.0;
  const southNorthZ = zb - southD; // z = 274

  const bridgeW = 7.0; // Far-East & Far-West 2F–4F connecting bridges
  const westBridgeInnerX = xw + bridgeW;
  const eastBridgeInnerX = xe - bridgeW;

  const smallHallInnerX = 38.0; // East & West inset 6F small lecture hall wings (~17.75m wide)
  const nsHalf = 12.0; // North 3-bay central portal half-width (24m clear)
  const northWingW = w / 2 - nsHalf;

  const plinthH = 0.48;
  const f1Top = 4.6;
  const f2Top = 8.6;
  const upperH = h - f2Top; // 17.2m across 3F–6F
  const upperFh = upperH / 4; // 4.3m per upper floor
  const pilotisInset = 4.5;

  const whiteGeos: THREE.BufferGeometry[] = [];
  const creamWallGeos: THREE.BufferGeometry[] = [];
  const taupeGeos: THREE.BufferGeometry[] = [];
  const slateGeos: THREE.BufferGeometry[] = [];
  const revealGeos: THREE.BufferGeometry[] = [];
  const iceGlassGeos: THREE.BufferGeometry[] = [];
  const dark6FGlassGeos: THREE.BufferGeometry[] = [];
  const lobbyLitGeos: THREE.BufferGeometry[] = [];
  const blueBridgeGlassGeos: THREE.BufferGeometry[] = [];
  const slitGlassGeos: THREE.BufferGeometry[] = [];
  const mullionGeos: THREE.BufferGeometry[] = [];
  const copingGeos: THREE.BufferGeometry[] = [];
  const roofGeos: THREE.BufferGeometry[] = [];
  const ledCoolGeos: THREE.BufferGeometry[] = [];
  const ledWarmGeos: THREE.BufferGeometry[] = [];
  const plazaGeos: THREE.BufferGeometry[] = [];
  const turfGeos: THREE.BufferGeometry[] = [];
  const woodBenchGeos: THREE.BufferGeometry[] = [];

  // Ice-cyan night glow fenestration for 2F–5F
  const lixueIceMat = attachNightWindowRhythm(
    new THREE.MeshStandardMaterial({
      color: 0x28516c,
      roughness: 0.18,
      metalness: 0.26,
      envMapIntensity: 0.62,
      emissive: new THREE.Color(0x88dcff),
      emissiveIntensity: 0,
    }),
    { cellW: 4.4, cellH: 4.2, warmMix: false }
  );
  ctx.nightMats.push({ mat: lixueIceMat, night: 1.4 });

  // Bright cool-white glazed entrance lobby (`04-NT`)
  const lobbyLitMat = new THREE.MeshStandardMaterial({
    color: 0x3b6078,
    roughness: 0.18,
    metalness: 0.24,
    envMapIntensity: 0.62,
    emissive: new THREE.Color(0xdcf4ff),
    emissiveIntensity: 0,
  });
  ctx.nightMats.push({ mat: lobbyLitMat, night: 1.7 });

  // Warm cream architectural plaster for solid-wall Grand Stepped Lecture Hall & courtyard pergolas (`内视一/三`)
  const warmCreamMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({
      color: 0xeae4d8,
      roughness: 0.80,
    }),
    { preset: 'stucco', tierGroup: 'core', worldScale: 0.22, normalStrength: 0.42, roughStrength: 0.26, albedoStrength: 0.16 }
  );

  // Dark warm taupe ground-floor base walls (`内视一/二` & `架空柱廊入口`)
  const warmTaupeMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({
      color: 0x6f6960,
      roughness: 0.86,
    }),
    { preset: 'stucco', tierGroup: 'core', worldScale: 0.24, normalStrength: 0.44, roughStrength: 0.26, albedoStrength: 0.16 }
  );

  // Timber park bench material inside courtyard pergolas
  const woodBenchMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({
      color: 0x8e5d38,
      roughness: 0.78,
    }),
    { preset: 'trim', tierGroup: 'full', worldScale: 0.72, normalStrength: 0.16, roughStrength: 0.20, albedoStrength: 0.08 }
  );

  // Deep ocean-blue translucent curtain wall for East/West 3F–4F bridges & North 3F–4F portal
  const blueBridgeMat = attachNightWindowRhythm(
    new THREE.MeshStandardMaterial({
      color: 0x1e6aa8,
      roughness: 0.18,
      metalness: 0.25,
      envMapIntensity: 0.68,
      transparent: true,
      opacity: 0.74,
      depthWrite: false,
      emissive: new THREE.Color(0x46b0ee),
      emissiveIntensity: 0,
    }),
    { cellW: 4.4, cellH: 4.2, warmMix: false }
  );
  ctx.nightMats.push({ mat: blueBridgeMat, night: 1.0 });

  // ---------------------------------------------------------------------------
  // 1. Continuous Plinth, Striped E-W Sunlit Walkway & Approach Steps
  // ---------------------------------------------------------------------------
  plazaGeos.push(box(w, plinthH, d, cx, plinthH / 2, cz));
  ctx.collide.addPlatform(xw, xe, zf, zb, plinthH, '励学台基');

  // Longitudinal dark slate paving stripes along straight 14m E-W courtyard walkway
  const bridgeMidZ = (northSouthZ + bridgeSouthZ) / 2;
  for (const stripZ of [northSouthZ + 1.8, northSouthZ + 4.4, bridgeMidZ, bridgeSouthZ - 4.4, bridgeSouthZ - 1.8]) {
    slateGeos.push(box(w - 2.0, 0.025, 0.42, cx, plinthH + 0.012, stripZ));
  }

  // Approach steps at North entrance, South entrance, and East/West 14m suspended courtyard portals
  for (let st = 0; st < 3; st++) {
    plazaGeos.push(box(27, 0.16 * (3 - st), 1.2, cx, 0.08 * (3 - st), zf - 0.6 - st * 1.2));
    plazaGeos.push(box(25, 0.16 * (3 - st), 1.2, cx, 0.08 * (3 - st), zb + 0.6 + st * 1.2));
    plazaGeos.push(box(1.2, 0.16 * (3 - st), bridgeSpan - 1.0, xe + 0.6 + st * 1.2, 0.08 * (3 - st), bridgeMidZ));
    plazaGeos.push(box(1.2, 0.16 * (3 - st), bridgeSpan - 1.0, xw - 0.6 - st * 1.2, 0.08 * (3 - st), bridgeMidZ));
  }
  ctx.collide.addSteps({ x0: 0, z0: zf, axis: 'z', dir: -1, n: 3, rise: 0.16, run: 1.2, c0: cx - 13.5, c1: cx + 13.5, top: 'start', tag: '励学北门台阶' });
  ctx.collide.addSteps({ x0: 0, z0: zb, axis: 'z', dir: 1, n: 3, rise: 0.16, run: 1.2, c0: cx - 12.5, c1: cx + 12.5, top: 'start', tag: '励学南台阶' });
  ctx.collide.addSteps({ x0: xe, z0: 0, axis: 'x', dir: 1, n: 3, rise: 0.16, run: 1.2, c0: northSouthZ + 0.5, c1: bridgeSouthZ - 0.5, top: 'start', tag: '励学东架空台阶' });
  ctx.collide.addSteps({ x0: xw, z0: 0, axis: 'x', dir: -1, n: 3, rise: 0.16, run: 1.2, c0: northSouthZ + 0.5, c1: bridgeSouthZ - 0.5, top: 'start', tag: '励学西架空台阶' });

  const col1FTrs: InstTransform[] = [];
  const colH = f1Top - plinthH;
  const colY = plinthH + colH / 2;
  const pushCol = (px: number, pz: number, s = 0.90) => {
    col1FTrs.push([px, colY, pz, 0, 0, 0, s, colH, s]);
  };

  // ---------------------------------------------------------------------------
  // 2. North Wing (A区, `x ∈ [-55, +55], z ∈ [132, 152]`, 6 Stories)
  // ---------------------------------------------------------------------------
  const northCz = (zf + northSouthZ) / 2; // 142
  const f2BodyH = 3.72;

  // 2a. North Wing 1F Recessed Cores (4.5m N/E/W perimeter pilotis)
  for (const sx of [-1, 1] as const) {
    const cMinX = sx < 0 ? xw + pilotisInset : cx + nsHalf + 0.5;
    const cMaxX = sx < 0 ? cx - nsHalf - 0.5 : xe - pilotisInset;
    const cMinZ = zf + pilotisInset;
    const cMaxZ = northSouthZ - 0.4;
    const coreW = cMaxX - cMinX;
    const coreD = cMaxZ - cMinZ;
    const coreCx = (cMinX + cMaxX) / 2;
    const coreCz = (cMinZ + cMaxZ) / 2;

    taupeGeos.push(box(coreW - 0.5, colH, coreD - 0.5, coreCx, colY, coreCz));
    revealGeos.push(box(coreW - 0.3, 0.32, coreD - 0.3, coreCx, plinthH + 0.16, coreCz));
    buildRecessedWindowWall(
      { cx: coreCx, cz: cMinZ, normal: 'N', spanW: coreW - 3.0, y0: plinthH + 0.35, y1: f1Top - 0.45, bays: 8, recess: 0.36, pierW: 1.25 },
      { glass: lobbyLitGeos, mullion: mullionGeos, piers: taupeGeos }
    );
    buildRecessedWindowWall(
      { cx: coreCx, cz: cMaxZ, normal: 'S', spanW: coreW - 3.0, y0: plinthH + 0.35, y1: f1Top - 0.45, bays: 8, recess: 0.36, pierW: 1.25 },
      { glass: lobbyLitGeos, mullion: mullionGeos, piers: taupeGeos }
    );
    buildRecessedWindowWall(
      { cx: sx < 0 ? cMinX : cMaxX, cz: coreCz, normal: sx < 0 ? 'W' : 'E', spanW: coreD - 2.6, y0: plinthH + 0.35, y1: f1Top - 0.45, bays: 3, recess: 0.36, pierW: 1.2 },
      { glass: lobbyLitGeos, mullion: mullionGeos, piers: taupeGeos }
    );
    ctx.collide.addAABB(cMinX, cMaxX, cMinZ, cMaxZ, h, '励学北楼底层');
  }

  // North 1F perimeter columns + 3-bay entrance piers (`x = ±12.2, ±4.2`)
  for (let i = 0; i < 6; i++) {
    const ox = 18.8 + i * 7.1;
    pushCol(cx - ox, zf + 0.55);
    pushCol(cx + ox, zf + 0.55);
  }
  for (const ex of [-12.2, -4.2, 4.2, 12.2]) {
    pushCol(cx + ex, zf + 0.55, 1.22);
    pushCol(cx + ex, northSouthZ - 0.55, 1.05);
  }
  for (const czCol of [zf + 7.5, zf + 15.0, northSouthZ - 0.55]) {
    pushCol(xw + 0.55, czCol);
    pushCol(xe - 0.55, czCol);
  }

  // Restored North 3-Bay Glazed Entrance Hall (`x ∈ [-12, +12], z ∈ [132.8, 151.4]`)
  whiteGeos.push(box(nsHalf * 2 + 2.0, 0.72, 2.2, cx, f1Top - 0.18, zf + 0.9));
  taupeGeos.push(box(24.0, colH, 16.2, cx, colY, northCz));
  buildRecessedWindowWall(
    { cx, cz: zf + 1.25, normal: 'N', spanW: 24.0, y0: plinthH + 0.05, y1: f1Top - 0.45, bays: 6, recess: 0.25, mullionW: 0.12 },
    { glass: lobbyLitGeos, mullion: mullionGeos }
  );
  buildRecessedWindowWall(
    { cx, cz: northSouthZ - 0.85, normal: 'S', spanW: 24.0, y0: plinthH + 0.05, y1: f1Top - 0.45, bays: 6, recess: 0.25, mullionW: 0.12 },
    { glass: lobbyLitGeos, mullion: mullionGeos }
  );
  mullionGeos.push(box(24.0, 0.14, 0.20, cx, plinthH + 2.55, zf + 1.44));
  for (const dx of [-8.2, 0, 8.2]) {
    mullionGeos.push(box(0.10, 2.55, 0.22, cx + dx, plinthH + 1.28, zf + 1.44));
  }
  copingGeos.push(box(0.06, 0.78, 0.10, cx - 0.24, plinthH + 1.24, zf + 1.32));
  copingGeos.push(box(0.06, 0.78, 0.10, cx + 0.24, plinthH + 1.24, zf + 1.32));
  ledWarmGeos.push(box(22.0, 0.10, 1.4, cx, f1Top - 0.36, zf + 2.2));
  ctx.collide.addAABB(cx - 12.2, cx + 12.2, zf + 0.8, northSouthZ - 0.5, f1Top, '励学北门厅');

  // Brick-red `励 学 楼` transom sign centered over middle bay (`04-D.HEIC`)
  const bsTex = createLixueBeamSignTex();
  const bsMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(4.8, 0.88),
    new THREE.MeshStandardMaterial({ map: bsTex, transparent: true, alphaTest: 0.2, roughness: 0.52 })
  );
  bsMesh.rotation.y = Math.PI;
  bsMesh.position.set(cx, f1Top - 0.14, zf - 0.26);
  group.add(bsMesh);

  // White calligraphic vertical plaque `新疆工业学院` mounted directly on RIGHT MIDDLE ENTRANCE PIER (`x = +4.2`, matching `04-D.HEIC`!)
  const lxBoard = canvasTex(144, 768, (g) => {
    g.fillStyle = '#f6f5f0';
    g.fillRect(0, 0, 144, 768);
    g.fillStyle = '#202428';
    g.font = 'bold 76px "KaiTi", "STKaiti", serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const bn = '新疆工业学院';
    for (let bi = 0; bi < bn.length; bi++) g.fillText(bn[bi], 72, 92 + bi * 116);
  });
  const bm = new THREE.Mesh(
    new THREE.BoxGeometry(1.02, 3.75, 0.22),
    new THREE.MeshStandardMaterial({ map: lxBoard, roughness: 0.62 })
  );
  bm.position.set(cx + 4.2, plinthH + 2.12, zf - 0.18);
  group.add(bm);

  // 2b. North Wing 2F Continuous Vertical-Strip Podium (`y = 4.6 .. 8.6m`)
  whiteGeos.push(box(w - 1.1, f2BodyH, northD - 1.1, cx, f1Top + f2BodyH / 2, northCz));
  whiteGeos.push(box(w, 0.36, northD, cx, f1Top + 0.18, northCz));
  revealGeos.push(box(w - 0.18, 0.24, northD - 0.18, cx, 8.43, northCz));
  whiteGeos.push(box(w, 0.16, northD, cx, 8.60, northCz));
  ledCoolGeos.push(box(w + 0.3, 0.14, 0.14, cx, f2Top + 0.08, zf - 0.10));
  ledCoolGeos.push(box(w + 0.3, 0.14, 0.14, cx, h + 0.16, zf - 0.10));

  buildRecessedWindowWall(
    { cx, cz: zf, normal: 'N', spanW: w - 3.6, y0: f1Top + 0.44, y1: 8.18, bays: 52, recess: 0.36, pierW: 0.72 },
    { glass: iceGlassGeos, mullion: mullionGeos, piers: whiteGeos }
  );
  buildRecessedWindowWall(
    { cx, cz: northSouthZ, normal: 'S', spanW: w - 16.0, y0: f1Top + 0.44, y1: 8.18, bays: 44, recess: 0.36, pierW: 0.72 },
    { glass: iceGlassGeos, mullion: mullionGeos, piers: whiteGeos }
  );
  for (const [norm, fx] of [
    ['W', xw],
    ['E', xe],
  ] as const) {
    buildRecessedWindowWall(
      { cx: fx, cz: northCz, normal: norm, spanW: northD - 3.0, y0: f1Top + 0.44, y1: 8.18, bays: 9, recess: 0.36, pierW: 0.72 },
      { glass: iceGlassGeos, mullion: mullionGeos, piers: whiteGeos }
    );
  }

  // 2c. North Wing 3F–6F Flank Wings + Solid-White Outer Gable with Tall Blue Slit (`04-Side-侧立面.HEIC`)
  for (const sx of [-1, 1] as const) {
    const wx = cx + sx * (nsHalf + northWingW / 2); // ±33.5
    whiteGeos.push(box(northWingW - 1.2, upperH - 0.2, northD - 1.2, wx, f2Top + (upperH - 0.2) / 2, northCz));
    whiteGeos.push(box(northWingW, 0.82, northD, wx, h - 0.41, northCz));
    addParapetRoof(wx, northCz, northWingW, northD, h, { parapet: whiteGeos, roof: roofGeos, coping: copingGeos }, { parapetH: 0.86 });

    // Solid white outer E/W gable slab on North Wing (`04-Side-侧立面.HEIC`)
    whiteGeos.push(box(1.4, upperH, northD, sx < 0 ? xw + 0.7 : xe - 0.7, f2Top + upperH / 2, northCz));
    for (const pzSgn of [-1, 1]) {
      whiteGeos.push(box(2.0, upperH, 2.0, cx + sx * (nsHalf + 1.0), f2Top + upperH / 2, northCz + pzSgn * (northD / 2 - 1.0)));
    }
    for (let fl = 1; fl <= 3; fl++) {
      whiteGeos.push(box(northWingW - 0.2, 0.92, northD - 0.2, wx, f2Top + fl * upperFh, northCz));
    }

    for (let r = 0; r < 4; r++) {
      const y0 = f2Top + r * upperFh + 0.56;
      const y1 = f2Top + (r + 1) * upperFh - 0.42;
      const targetGlass = r === 3 ? dark6FGlassGeos : iceGlassGeos;

      buildRecessedWindowWall(
        { cx: wx, cz: zf, normal: 'N', spanW: northWingW - 4.2, y0, y1, bays: 16, recess: 0.42, pierW: 1.20 },
        { glass: targetGlass, mullion: mullionGeos, piers: whiteGeos }
      );
      buildRecessedWindowWall(
        { cx: wx, cz: northSouthZ, normal: 'S', spanW: northWingW - 6.8, y0, y1, bays: 14, recess: 0.36, pierW: 1.22 },
        { glass: targetGlass, mullion: mullionGeos, piers: whiteGeos }
      );
    }

    const gX = sx < 0 ? xw : xe;
    buildRecessedWindowWall(
      { cx: gX, cz: zf + 11.2, normal: sx < 0 ? 'W' : 'E', spanW: 2.0, y0: f2Top + 0.4, y1: h - 0.85, bays: 1, recess: 0.45, mullionW: 0.14 },
      { glass: slitGlassGeos, mullion: mullionGeos }
    );
  }

  // North Portal (`x ∈ [-12, +12]`): 3F–4F Deep Blue 3-Bay Bridge + 5F–6F 3D White Coffered Sky-Grid (`04-N` & `内视一`)
  const portalColTrs: InstTransform[] = [];
  const portalColsX = [-11.4, -3.8, 3.8, 11.4];
  for (const px of portalColsX) {
    portalColTrs.push([cx + px, f2Top + upperH / 2, zf + 0.55, 0, 0, 0, 1.04, upperH, 1.04]);
    portalColTrs.push([cx + px, f2Top + upperH / 2, northSouthZ - 0.55, 0, 0, 0, 1.04, upperH, 1.04]);
  }
  group.add(instG(box(1, 1, 1, 0, 0, 0), P.whitePanel, portalColTrs));

  for (const gy of [f2Top + upperFh * 3, h - 0.62]) {
    const bh = gy > 24 ? 1.22 : 0.72;
    for (const gz of [zf + 0.55, northCz, northSouthZ - 0.55]) {
      whiteGeos.push(box(nsHalf * 2 + 0.6, bh, 1.05, cx, gy, gz));
    }
    for (const px of portalColsX) {
      whiteGeos.push(box(0.95, bh, northD - 0.6, cx + px, gy, northCz));
    }
  }
  copingGeos.push(box(nsHalf * 2 + 0.6, 0.22, 1.2, cx, h + 0.11, zf + 0.55));
  copingGeos.push(box(nsHalf * 2 + 0.6, 0.22, 1.2, cx, h + 0.11, northSouthZ - 0.55));

  // North Portal 3F–4F Recessed Blue Curtain-Wall Volume (`y = 8.6 .. 17.2m`)
  const northBridgeRoofY = f2Top + upperFh * 2; // 17.2m
  slateGeos.push(box(nsHalf * 2 - 1.6, upperFh * 2 - 0.5, 11.8, cx, f2Top + upperFh - 0.1, northCz));
  whiteGeos.push(box(nsHalf * 2 - 0.4, 0.65, 13.6, cx, northBridgeRoofY - 0.325, northCz));
  addParapetRoof(cx, northCz, nsHalf * 2 - 0.4, 13.6, northBridgeRoofY, { parapet: whiteGeos, roof: roofGeos, coping: copingGeos }, { parapetH: 0.56, parapetT: 0.36, overhang: 0.08 });
  for (const [norm, cZ] of [
    ['N', zf + 3.0],
    ['S', northSouthZ - 3.0],
  ] as const) {
    buildRecessedWindowWall(
      { cx, cz: cZ, normal: norm, spanW: nsHalf * 2 - 0.8, y0: f2Top + 0.35, y1: northBridgeRoofY - 0.45, bays: 12, recess: 0.20, mullionW: 0.13 },
      { glass: blueBridgeGlassGeos, mullion: mullionGeos }
    );
  }
  ctx.collide.addAABB(xw, xe, zf, northSouthZ, h, '励学楼北楼上层', f1Top);

  // ---------------------------------------------------------------------------
  // 3. Far-East & Far-West 2F–4F Connecting Bridges (`x ∈ [±48, ±55], z ∈ [152, 166]`, Tight 14m Span!)
  // ---------------------------------------------------------------------------
  for (const sx of [-1, 1] as const) {
    const outerX = sx < 0 ? xw : xe;
    const innerX = sx < 0 ? westBridgeInnerX : eastBridgeInnerX;
    const bridgeCx = (outerX + innerX) / 2; // ±51.5

    // 1F completely open & suspended with crisp coffered grid soffit ribs (`架空柱廊入口.HEIC`)!
    for (let bz = northSouthZ + 2.8; bz <= bridgeSouthZ - 2.8; bz += 3.5) {
      whiteGeos.push(box(bridgeW, 0.34, 0.42, bridgeCx, f1Top - 0.17, bz));
    }
    whiteGeos.push(box(0.42, 0.34, bridgeSpan, bridgeCx, f1Top - 0.17, bridgeMidZ));

    // 2F continuous white ribbon bridge (`y = 4.6 .. 8.6m`)
    whiteGeos.push(box(bridgeW - 0.9, f2BodyH, bridgeSpan + 0.4, bridgeCx, f1Top + f2BodyH / 2, bridgeMidZ));
    whiteGeos.push(box(bridgeW, 0.36, bridgeSpan + 0.4, bridgeCx, f1Top + 0.18, bridgeMidZ));
    revealGeos.push(box(bridgeW - 0.18, 0.24, bridgeSpan + 0.2, bridgeCx, 8.43, bridgeMidZ));
    whiteGeos.push(box(bridgeW, 0.16, bridgeSpan + 0.4, bridgeCx, 8.60, bridgeMidZ));

    buildRecessedWindowWall(
      { cx: outerX, cz: bridgeMidZ, normal: sx < 0 ? 'W' : 'E', spanW: bridgeSpan - 1.0, y0: f1Top + 0.44, y1: 8.18, bays: 8, recess: 0.36, pierW: 0.65 },
      { glass: iceGlassGeos, mullion: mullionGeos, piers: whiteGeos }
    );
    buildRecessedWindowWall(
      { cx: innerX, cz: bridgeMidZ, normal: sx < 0 ? 'E' : 'W', spanW: bridgeSpan - 1.0, y0: f1Top + 0.44, y1: 8.18, bays: 8, recess: 0.36, pierW: 0.65 },
      { glass: iceGlassGeos, mullion: mullionGeos, piers: whiteGeos }
    );

    // 3F–4F recessed ocean-blue glazed corridor bridge (`x ∈ [±48.0, ±52.2]`)
    const glassBridgeD = 4.2;
    const glassBridgeOuterX = innerX + sx * glassBridgeD; // ±52.2
    const glassBridgeCx = (innerX + glassBridgeOuterX) / 2;
    const bridgeRoofY = f2Top + upperFh * 2; // 17.2m

    whiteGeos.push(box(glassBridgeD, 0.36, bridgeSpan + 0.2, glassBridgeCx, f2Top + upperFh, bridgeMidZ));
    whiteGeos.push(box(glassBridgeD, 0.65, bridgeSpan + 0.4, glassBridgeCx, bridgeRoofY - 0.325, bridgeMidZ));
    addParapetRoof(glassBridgeCx, bridgeMidZ, glassBridgeD, bridgeSpan + 0.4, bridgeRoofY, { parapet: whiteGeos, roof: roofGeos, coping: copingGeos }, { parapetH: 0.52, parapetT: 0.34, overhang: 0.08 });

    buildRecessedWindowWall(
      { cx: glassBridgeOuterX, cz: bridgeMidZ, normal: sx < 0 ? 'W' : 'E', spanW: bridgeSpan - 0.5, y0: f2Top + 0.2, y1: bridgeRoofY - 0.45, bays: 8, recess: 0.18, mullionW: 0.12 },
      { glass: blueBridgeGlassGeos, mullion: mullionGeos }
    );
    buildRecessedWindowWall(
      { cx: innerX, cz: bridgeMidZ, normal: sx < 0 ? 'E' : 'W', spanW: bridgeSpan - 0.5, y0: f2Top + 0.2, y1: bridgeRoofY - 0.45, bays: 8, recess: 0.18, mullionW: 0.12 },
      { glass: blueBridgeGlassGeos, mullion: mullionGeos }
    );

    // 5F–6F open sky with twin parallel overhead white tie beams (`架空柱廊入口.HEIC` & `内视二.HEIC`)
    const outerBeamX = outerX - sx * 1.2; // ±53.8
    const innerBeamX = innerX + sx * 0.7; // ±48.7
    whiteGeos.push(box(2.4, 1.50, bridgeSpan + 0.8, outerBeamX, h - 0.75, bridgeMidZ));
    whiteGeos.push(box(1.4, 1.32, bridgeSpan + 0.8, innerBeamX, h - 0.66, bridgeMidZ));
    copingGeos.push(box(2.55, 0.22, bridgeSpan + 0.8, outerBeamX, h + 0.11, bridgeMidZ));
    copingGeos.push(box(1.55, 0.22, bridgeSpan + 0.8, innerBeamX, h + 0.11, bridgeMidZ));

    const bMinX = Math.min(outerX, innerX);
    const bMaxX = Math.max(outerX, innerX);
    ctx.collide.addAABB(bMinX, bMaxX, northSouthZ, bridgeSouthZ, bridgeRoofY, '励学东西连廊', f1Top);
  }

  // ---------------------------------------------------------------------------
  // 4. East & West Inset 6-Story Small Stepped Lecture Hall Wings (`x ∈ [±36, ±55], z ∈ [166, 186]`)
  //    Each floor (2F–6F) has wide panoramic stepped-classroom windows facing the courtyard (`内视二.HEIC`)!
  // ---------------------------------------------------------------------------
  const smallHallD = southNorthZ - bridgeSouthZ; // 20m (`z ∈ [166, 186]`)
  const smallHallCz = (bridgeSouthZ + southNorthZ) / 2; // 176
  const smallHallW = w / 2 - smallHallInnerX; // 19m (`x ∈ [±36, ±55]`)

  for (const sx of [-1, 1] as const) {
    const outerX = sx < 0 ? xw : xe;
    const innerX = cx + sx * smallHallInnerX; // ±36
    const shCx = (outerX + innerX) / 2; // ±45.5

    // 1F Recessed dark taupe base (outer E/W inset 4.5m for perimeter pilotis; inner faces flush at ±36 & z=166)
    const cMinX = sx < 0 ? xw + pilotisInset : innerX;
    const cMaxX = sx < 0 ? innerX : xe - pilotisInset;
    const cW = cMaxX - cMinX;
    const cCx = (cMinX + cMaxX) / 2;
    taupeGeos.push(box(cW - 0.3, colH, smallHallD - 0.3, cCx, colY, smallHallCz));
    buildRecessedWindowWall(
      { cx: innerX, cz: smallHallCz, normal: sx < 0 ? 'E' : 'W', spanW: smallHallD - 4.0, y0: plinthH + 0.4, y1: f1Top - 0.5, bays: 4, recess: 0.32, pierW: 1.3 },
      { glass: lobbyLitGeos, mullion: mullionGeos, piers: taupeGeos }
    );
    // Side exit stair & railing along the bridge opening (`架空柱廊入口.HEIC` & `内视二.HEIC`)
    plazaGeos.push(box(7.0, 0.65, 1.8, cx + sx * 42.5, plinthH + 0.325, bridgeSouthZ - 0.9));
    mullionGeos.push(box(7.0, 0.95, 0.08, cx + sx * 42.5, plinthH + 1.1, bridgeSouthZ - 1.75));
    ctx.collide.addAABB(cMinX, cMaxX, bridgeSouthZ + 0.2, southNorthZ, h, '励学内嵌小阶梯');

    for (const czCol of [bridgeSouthZ + 0.55, bridgeSouthZ + 8.5, bridgeSouthZ + 16.5, southNorthZ]) {
      pushCol(outerX - sx * 0.55, czCol);
    }

    // 2F Podium (`y = 4.6 .. 8.6m`), flush Z at southNorthZ to seamlessly meet South Wing
    whiteGeos.push(box(smallHallW - 1.1, f2BodyH, smallHallD, shCx, f1Top + f2BodyH / 2, smallHallCz));
    whiteGeos.push(box(smallHallW, 0.36, smallHallD, shCx, f1Top + 0.18, smallHallCz));
    revealGeos.push(box(smallHallW - 0.18, 0.24, smallHallD, shCx, 8.43, smallHallCz));
    whiteGeos.push(box(smallHallW, 0.16, smallHallD, shCx, 8.60, smallHallCz));

    buildRecessedWindowWall(
      { cx: innerX, cz: smallHallCz, normal: sx < 0 ? 'E' : 'W', spanW: smallHallD - 3.6, y0: f1Top + 0.44, y1: 8.18, bays: 6, recess: 0.36, pierW: 0.85 },
      { glass: iceGlassGeos, mullion: mullionGeos, piers: whiteGeos }
    );
    buildRecessedWindowWall(
      { cx: cx + sx * 42.0, cz: bridgeSouthZ, normal: 'N', spanW: 10.6, y0: f1Top + 0.44, y1: 8.18, bays: 4, recess: 0.36, pierW: 0.72 },
      { glass: iceGlassGeos, mullion: mullionGeos, piers: whiteGeos }
    );

    // 3F–6F Upper Inset 6-Story Small Lecture Hall Body (`y = 8.6 .. 25.8m`), flush Z at southNorthZ
    whiteGeos.push(box(smallHallW - 1.2, upperH - 0.2, smallHallD, shCx, f2Top + (upperH - 0.2) / 2, smallHallCz));
    whiteGeos.push(box(smallHallW, 0.82, smallHallD, shCx, h - 0.41, smallHallCz));
    addParapetRoof(shCx, smallHallCz, smallHallW, smallHallD, h, { parapet: whiteGeos, roof: roofGeos, coping: copingGeos }, { parapetH: 0.86, overhang: 0.08 });
    for (let fl = 1; fl <= 3; fl++) {
      whiteGeos.push(box(smallHallW - 0.2, 0.92, smallHallD, shCx, f2Top + fl * upperFh, smallHallCz));
    }

    // WIDE HORIZONTAL STEPPED-CLASSROOM RIBBON WINDOWS ON EVERY FLOOR (3F–6F, matching `内视二.HEIC`)
    for (let r = 0; r < 4; r++) {
      const y0 = f2Top + r * upperFh + 0.65;
      const y1 = f2Top + (r + 1) * upperFh - 0.48;
      const targetGlass = r === 3 ? dark6FGlassGeos : iceGlassGeos;

      for (const zOff of [-4.6, 4.6]) {
        buildRecessedWindowWall(
          { cx: innerX, cz: smallHallCz + zOff, normal: sx < 0 ? 'E' : 'W', spanW: 7.4, y0, y1, bays: 4, recess: 0.36, mullionW: 0.11 },
          { glass: targetGlass, mullion: mullionGeos }
        );
      }
      buildRecessedWindowWall(
        { cx: cx + sx * 42.0, cz: bridgeSouthZ, normal: 'N', spanW: 9.2, y0, y1, bays: 4, recess: 0.36, mullionW: 0.11 },
        { glass: targetGlass, mullion: mullionGeos }
      );
    }

    ctx.collide.addAABB(Math.min(outerX, innerX), Math.max(outerX, innerX), bridgeSouthZ, southNorthZ, h, '励学内嵌小阶梯上层', f1Top);
  }

  // ---------------------------------------------------------------------------
  // 5. South Wing (B区, `x ∈ [-55, +55], z ∈ [186, 206]`, Continuous Full 6 Stories)
  // ---------------------------------------------------------------------------
  const southCz = (southNorthZ + zb) / 2; // 196

  // 5a. South Wing 1F Recessed Core (`4.5m` S/E/W outer pilotis)
  const sCoreMinX = xw + pilotisInset;
  const sCoreMaxX = xe - pilotisInset;
  const sCoreMinZ = southNorthZ + 0.4;
  const sCoreMaxZ = zb - pilotisInset;
  const sCoreW = sCoreMaxX - sCoreMinX;
  const sCoreD = sCoreMaxZ - sCoreMinZ;
  const sCoreCz = (sCoreMinZ + sCoreMaxZ) / 2;
  taupeGeos.push(box(sCoreW - 0.5, colH, sCoreD - 0.5, cx, colY, sCoreCz));
  revealGeos.push(box(sCoreW - 0.3, 0.32, sCoreD - 0.3, cx, plinthH + 0.16, sCoreCz));
  buildRecessedWindowWall(
    { cx, cz: sCoreMaxZ, normal: 'S', spanW: sCoreW - 4.0, y0: plinthH + 0.35, y1: f1Top - 0.45, bays: 20, recess: 0.36, pierW: 1.3 },
    { glass: lobbyLitGeos, mullion: mullionGeos, piers: taupeGeos }
  );
  for (const sx of [-1, 1] as const) {
    buildRecessedWindowWall(
      { cx: cx + sx * 25.5, cz: sCoreMinZ, normal: 'N', spanW: 17.5, y0: plinthH + 0.35, y1: f1Top - 0.45, bays: 4, recess: 0.36, pierW: 1.2 },
      { glass: lobbyLitGeos, mullion: mullionGeos, piers: taupeGeos }
    );
    buildRecessedWindowWall(
      { cx: sx < 0 ? sCoreMinX : sCoreMaxX, cz: sCoreCz, normal: sx < 0 ? 'W' : 'E', spanW: sCoreD - 2.6, y0: plinthH + 0.35, y1: f1Top - 0.45, bays: 3, recess: 0.36, pierW: 1.2 },
      { glass: lobbyLitGeos, mullion: mullionGeos, piers: taupeGeos }
    );
  }
  ctx.collide.addAABB(sCoreMinX, sCoreMaxX, sCoreMinZ, sCoreMaxZ, h, '励学南楼底层');

  for (let px = -54.4; px <= 54.5; px += 7.25) {
    pushCol(cx + px, zb - 0.55);
  }
  for (const czCol of [southNorthZ + 5.5, southNorthZ + 11.8, zb - 0.55]) {
    pushCol(xw + 0.55, czCol);
    pushCol(xe - 0.55, czCol);
  }
  group.add(instG(box(1, 1, 1, 0, 0, 0), P.whitePanel, col1FTrs));

  // 5b. South Wing 2F Continuous Podium (`y = 4.6 .. 8.6m`), flush Z at southNorthZ
  whiteGeos.push(box(w - 1.1, f2BodyH, southD - 0.55, cx, f1Top + f2BodyH / 2, southCz - 0.275));
  whiteGeos.push(box(w, 0.36, southD, cx, f1Top + 0.18, southCz));
  revealGeos.push(box(w - 0.18, 0.24, southD - 0.09, cx, 8.43, southCz - 0.045));
  whiteGeos.push(box(w, 0.16, southD, cx, 8.60, southCz));

  buildRecessedWindowWall(
    { cx, cz: zb, normal: 'S', spanW: w - 3.6, y0: f1Top + 0.44, y1: 8.18, bays: 52, recess: 0.36, pierW: 0.72 },
    { glass: iceGlassGeos, mullion: mullionGeos, piers: whiteGeos }
  );
  buildRecessedWindowWall(
    { cx, cz: southNorthZ, normal: 'N', spanW: 68.0, y0: f1Top + 0.44, y1: 8.18, bays: 32, recess: 0.36, pierW: 0.72 },
    { glass: iceGlassGeos, mullion: mullionGeos, piers: whiteGeos }
  );

  // Unified East & West 2F ribbon across South Half
  for (const [norm, fx] of [
    ['W', xw],
    ['E', xe],
  ] as const) {
    buildRecessedWindowWall(
      { cx: fx, cz: (bridgeSouthZ + zb) / 2, normal: norm, spanW: zb - bridgeSouthZ - 3.0, y0: f1Top + 0.44, y1: 8.18, bays: 18, recess: 0.36, pierW: 0.72 },
      { glass: iceGlassGeos, mullion: mullionGeos, piers: whiteGeos }
    );
  }

  // 5c. South Wing 3F–6F Continuous Uninterrupted 110m × 20m Building + Unified South-Half E/W Gable (`04-Side-侧立面.HEIC`)
  whiteGeos.push(box(w - 1.2, upperH - 0.2, southD - 0.6, cx, f2Top + (upperH - 0.2) / 2, southCz - 0.3));
  whiteGeos.push(box(w, 0.82, southD, cx, h - 0.41, southCz));
  addParapetRoof(cx, southCz - 0.04, w, southD, h, { parapet: whiteGeos, roof: roofGeos, coping: copingGeos }, { parapetH: 0.9, overhang: 0.1 });
  for (let fl = 1; fl <= 3; fl++) {
    whiteGeos.push(box(w - 0.2, 0.92, southD - 0.1, cx, f2Top + fl * upperFh, southCz - 0.05));
  }
  for (let r = 0; r < 4; r++) {
    const y0 = f2Top + r * upperFh + 0.56;
    const y1 = f2Top + (r + 1) * upperFh - 0.42;
    const targetGlass = r === 3 ? dark6FGlassGeos : iceGlassGeos;

    buildRecessedWindowWall(
      { cx, cz: zb, normal: 'S', spanW: w - 4.8, y0, y1, bays: 38, recess: 0.42, pierW: 1.22 },
      { glass: targetGlass, mullion: mullionGeos, piers: whiteGeos }
    );
    buildRecessedWindowWall(
      { cx, cz: southNorthZ, normal: 'N', spanW: 68.0, y0, y1, bays: 26, recess: 0.36, pierW: 1.22 },
      { glass: targetGlass, mullion: mullionGeos, piers: whiteGeos }
    );

    for (const sx of [-1, 1] as const) {
      const gX = sx < 0 ? xw : xe;
      buildRecessedWindowWall(
        { cx: gX, cz: (bridgeSouthZ + zb) / 2 - 2.0, normal: sx < 0 ? 'W' : 'E', spanW: zb - bridgeSouthZ - 16.0, y0, y1, bays: 9, recess: 0.40, pierW: 0.92 },
        { glass: targetGlass, mullion: mullionGeos, piers: whiteGeos }
      );
    }
  }
  for (const sx of [-1, 1] as const) {
    const gX = sx < 0 ? xw : xe;
    buildRecessedWindowWall(
      { cx: gX, cz: zb - 7.0, normal: sx < 0 ? 'W' : 'E', spanW: 2.0, y0: f2Top + 0.4, y1: h - 0.85, bays: 1, recess: 0.45, mullionW: 0.14 },
      { glass: slitGlassGeos, mullion: mullionGeos }
    );
    const st = createVSignTex('励学楼');
    const sm = new THREE.Mesh(
      new THREE.PlaneGeometry(1.45, (1.45 * st.image.height) / st.image.width),
      new THREE.MeshStandardMaterial({ map: st, transparent: true, roughness: 0.5 })
    );
    sm.rotation.y = (sx * Math.PI) / 2;
    sm.position.set(cx + sx * (w / 2 + 0.08), h - 4.8, zb - 3.2);
    group.add(sm);
  }
  ctx.collide.addAABB(xw, xe, southNorthZ, zb, h, '励学南楼上层', f1Top);

  // ---------------------------------------------------------------------------
  // 6. Central `< 3F` Monolithic Solid-Wall Grand Stepped Lecture Hall (`x ∈ [-15, +15], z ∈ [164, 186]`)
  //    SOLID cream-white North wall (NO floor-to-ceiling windows!), sloped roof `9.8m -> 8.4m`,
  //    East & West sides each have 2 recessed doors + canopies + narrow high clerestory strip (`内视一/三.HEIC`)!
  // ---------------------------------------------------------------------------
  const hallW = 30.5;
  const hallHalfW = hallW / 2;
  const hallMinZ = bridgeSouthZ - 2.0; // z = 247 (0_0 exact)
  const hallMaxZ = southNorthZ; // z = 274
  const hallD = hallMaxZ - hallMinZ;
  const hallHNorth = 9.8;
  const hallHSouth = 8.4;

  creamWallGeos.push(createSlopedLectureHallGeo(cx, hallMinZ, hallW, hallD, plinthH, hallHNorth, hallHSouth));
  for (const vx of [-9.5, -3.2, 3.2, 9.5]) {
    revealGeos.push(box(0.08, hallHNorth - plinthH - 0.6, 0.06, cx + vx, (hallHNorth + plinthH) / 2, hallMinZ - 0.02));
  }
  copingGeos.push(box(hallW + 0.25, 0.20, 0.32, cx, hallHNorth + 0.08, hallMinZ + 0.14));

  for (const sx of [-1, 1] as const) {
    const sideX = cx + sx * hallHalfW;
    for (const doorZ of [hallMinZ + 4.5, hallMaxZ - 4.5]) {
      mullionGeos.push(box(0.24, 2.9, 2.6, sideX + sx * 0.04, plinthH + 1.45, doorZ));
      dark6FGlassGeos.push(box(0.14, 2.7, 2.25, sideX + sx * 0.08, plinthH + 1.4, doorZ));
      creamWallGeos.push(box(1.4, 0.16, 3.2, sideX + sx * 0.7, plinthH + 3.15, doorZ));
      copingGeos.push(box(1.48, 0.10, 3.32, sideX + sx * 0.72, plinthH + 3.26, doorZ));
      for (const dzOff of [-1.42, 1.42]) {
        const rod = box(1.22, 0.055, 0.055);
        rod.rotateZ(sx * -0.45);
        rod.translate(sideX + sx * 0.62, plinthH + 3.55, doorZ + dzOff);
        mullionGeos.push(rod);
      }
      plazaGeos.push(box(1.1, 0.22, 3.2, sideX + sx * 0.55, plinthH + 0.11, doorZ));
    }
    buildRecessedWindowWall(
      { cx: sideX + sx * 0.16, cz: (hallMinZ + hallMaxZ) / 2, normal: sx < 0 ? 'W' : 'E', spanW: 16.4, y0: 6.2, y1: 6.95, bays: 8, recess: 0.14, mullionW: 0.10 },
      { glass: dark6FGlassGeos, mullion: mullionGeos }
    );
  }
  ctx.collide.addAABB(cx - hallHalfW, cx + hallHalfW, hallMinZ, hallMaxZ, hallHNorth, '励学楼大阶梯教室');

  // ---------------------------------------------------------------------------
  // 7. East & West Open-Sky White Square-Column Pergolas + Lawn & Benches
  // ---------------------------------------------------------------------------
  const pergColTrs: InstTransform[] = [];
  const pergH = 4.35;
  const pergTopY = plinthH + pergH; // 4.83m
  const pergMidZ = (bridgeSouthZ + southNorthZ) / 2;
  const pergDepth = (southNorthZ - 3.5) - (bridgeSouthZ + 3.5) + 0.7;
  const lawnZ = southNorthZ - 4.8;
  const benchZ = southNorthZ - 8.6;
  for (const sx of [-1, 1] as const) {
    const colXs = [18.5, 23.8, 29.1, 34.0].map((v) => cx + sx * v);
    const colZs = [bridgeSouthZ + 3.5, pergMidZ, southNorthZ - 3.5];
    for (const px of colXs) {
      for (const pz of colZs) {
        pergColTrs.push([px, plinthH + pergH / 2, pz, 0, 0, 0, 0.62, pergH, 0.62]);
      }
    }
    const xMinP = Math.min(...colXs) - 0.35;
    const xMaxP = Math.max(...colXs) + 0.35;
    for (const pz of colZs) {
      creamWallGeos.push(box(xMaxP - xMinP, 0.48, 0.44, (xMinP + xMaxP) / 2, pergTopY, pz));
    }
    for (const px of colXs) {
      creamWallGeos.push(box(0.44, 0.48, pergDepth, px, pergTopY, pergMidZ));
    }

    const lawnCx = cx + sx * 26.2;
    plazaGeos.push(box(15.2, 0.24, 6.2, lawnCx, plinthH + 0.12, lawnZ));
    turfGeos.push(box(14.6, 0.28, 5.6, lawnCx, plinthH + 0.14, lawnZ));
    for (const bx of [22.0, 29.5]) {
      const benchX = cx + sx * bx;
      woodBenchGeos.push(box(2.2, 0.10, 0.52, benchX, plinthH + 0.50, benchZ));
      woodBenchGeos.push(box(2.2, 0.42, 0.08, benchX, plinthH + 0.74, benchZ + 0.25));
      mullionGeos.push(box(0.10, 0.50, 0.48, benchX - 0.85, plinthH + 0.25, benchZ));
      mullionGeos.push(box(0.10, 0.50, 0.48, benchX + 0.85, plinthH + 0.25, benchZ));
    }
  }
  group.add(instG(box(1, 1, 1, 0, 0, 0), warmCreamMat, pergColTrs));

  // ---------------------------------------------------------------------------
  // 8. Rooftop Motto (`为党育人` East +31, `为国育才` West -31)
  // ---------------------------------------------------------------------------
  ([
    [motto.roof[0], 31],
    [motto.roof[1], -31],
  ] as const).forEach(([txt, ox]) => {
    const t = createRoofTextSpacedTex(txt, '#dfb874');
    const rw = 29;
    const rh = (rw * 144) / (txt.length * 220);
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(rw, rh),
      new THREE.MeshStandardMaterial({
        map: t,
        alphaTest: 0.25,
        emissive: new THREE.Color(0xff9c1a),
        emissiveMap: t,
        emissiveIntensity: 0,
        roughness: 0.6,
        side: THREE.DoubleSide,
      })
    );
    m.rotation.y = Math.PI;
    m.position.set(cx + ox, h + 1.08 + rh / 2, zf + 0.45);
    group.add(m);
    ctx.nightMats.push({ mat: m.material, night: 2.35 });
    for (let s = 0; s < 4; s++) {
      copingGeos.push(box(0.08, 1.35, 0.08, cx + ox - 9.5 + s * 6.3, h + 0.68, zf + 0.55));
    }
  });

  // Subtle rooftop HVAC condensers & exhaust cowls behind North & South 6F parapets (clear of rooftop motto!)
  for (const rx of [cx - 38, cx - 32, cx + 32, cx + 38]) {
    slateGeos.push(box(2.8, 1.15, 1.9, rx, h + 0.64, northCz + 2.8));
    copingGeos.push(box(3.0, 0.14, 2.1, rx, h + 1.26, northCz + 2.8));
    slateGeos.push(box(2.8, 1.15, 1.9, rx, h + 0.64, southCz - 1.2));
    copingGeos.push(box(3.0, 0.14, 2.1, rx, h + 1.26, southCz - 1.2));
  }

  // ---------------------------------------------------------------------------
  // 9. North Forecourt Plaza & Sculptures (`z ∈ [108, 132]`)
  // ---------------------------------------------------------------------------
  turfGeos.push(box(14, 0.18, 20, cx, 0.09, zf - 13.5));
  plazaGeos.push(box(78, 0.14, 24, cx, 0.07, zf - 12.0));

  const bookZ = zf - 12.0; // z = 200.0 (native 1:1 separation from I ♥ XJUT)
  const bookStoneTex = createBookStoneTex();
  const bookPageEdgeTex = createBookPageEdgeTex();
  const bookStoneMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: bookStoneTex,
      roughness: 0.78,
      metalness: 0.02,
      envMapIntensity: 0.28,
    }),
    { preset: 'granite', tierGroup: 'core', worldScale: 0.55, normalStrength: 0.42, roughStrength: 0.24, albedoStrength: 0.14 }
  );
  const bookPageMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: bookPageEdgeTex,
      roughness: 0.80,
      metalness: 0.01,
      envMapIntensity: 0.24,
    }),
    { preset: 'stucco', tierGroup: 'full', worldScale: 0.65, normalStrength: 0.14, roughStrength: 0.18, albedoStrength: 0.06 }
  );
  const bookCoverMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({
      color: 0xc2c5be,
      roughness: 0.72,
      metalness: 0.04,
      envMapIntensity: 0.30,
    }),
    { preset: 'granite', tierGroup: 'full', worldScale: 0.65, normalStrength: 0.28, roughStrength: 0.20, albedoStrength: 0.10 }
  );
  const openPageTopMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: createBookOpenPageTex(),
    roughness: 0.76,
    metalness: 0.01,
    envMapIntensity: 0.26,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  // Sculpted open book tilted toward NORTH (-Z), with layered page-edge relief and solid underside cover rim
  const bookCoreGeo = createOpenBookGeo();
  bookCoreGeo.translate(cx, 0.44, bookZ);
  const bookMesh = new THREE.Mesh(bookCoreGeo, bookPageMat);
  bookMesh.castShadow = true;
  bookMesh.receiveShadow = true;
  group.add(bookMesh);

  const bookRidgeGeo = createOpenBookPageRidgesGeo();
  bookRidgeGeo.translate(cx, 0.44, bookZ);
  const bookRidgeMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({ color: 0xc4c7c0, roughness: 0.84, metalness: 0.02 }),
    { preset: 'granite', tierGroup: 'full', worldScale: 0.80, normalStrength: 0.26, roughStrength: 0.18, albedoStrength: 0.08 }
  );
  const bookRidgeMesh = new THREE.Mesh(bookRidgeGeo, bookRidgeMat);
  bookRidgeMesh.receiveShadow = true;
  group.add(bookRidgeMesh);

  const bookCoverGeo = createOpenBookCoverRimGeo();
  bookCoverGeo.translate(cx, 0.44, bookZ);
  const bookCoverMesh = new THREE.Mesh(bookCoverGeo, bookCoverMat);
  bookCoverMesh.castShadow = true;
  bookCoverMesh.receiveShadow = true;
  group.add(bookCoverMesh);

  const bookTopGeo = createOpenBookTopPagesGeo();
  bookTopGeo.translate(cx, 0.44, bookZ);
  const bookTopMesh = new THREE.Mesh(bookTopGeo, openPageTopMat);
  bookTopMesh.receiveShadow = true;
  group.add(bookTopMesh);

  // Single upright matte cool-grey architectural stone plinth (no stepped pyramid — matches 04-D real photo)
  const bookPed = new THREE.Mesh(box(2.50, 1.62, 3.24, cx, 0.81, bookZ), bookStoneMat);
  bookPed.castShadow = true;
  bookPed.receiveShadow = true;
  group.add(bookPed);
  // Subtle flush dark soil/shadow collar where plinth meets grass
  const bookSoilRing = new THREE.Mesh(
    box(2.86, 0.06, 3.60, cx, 0.19, bookZ),
    new THREE.MeshStandardMaterial({ color: 0x625a4e, roughness: 0.96, metalness: 0.0 })
  );
  bookSoilRing.receiveShadow = true;
  group.add(bookSoilRing);

  // South vertical plinth plaque (facing Lixue Building) matching stone tone + deep burgundy emblem & name
  const plaqueMat = new THREE.MeshStandardMaterial({
    map: createBookPlaqueTex(),
    roughness: 0.76,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const bpS = new THREE.Mesh(new THREE.PlaneGeometry(2.44, 1.56), plaqueMat);
  bpS.position.set(cx, 0.86, bookZ + 1.63);
  group.add(bpS);

  // Keep subtle matching north plinth face for clean 360° viewing
  const bpN = new THREE.Mesh(new THREE.PlaneGeometry(2.44, 1.56), plaqueMat);
  bpN.rotation.y = Math.PI;
  bpN.position.set(cx, 0.86, bookZ - 1.63);
  group.add(bpN);
  ctx.collide.addAABB(cx - 3.6, cx + 3.6, bookZ - 2.0, bookZ + 2.0, 2.5, '励学书雕');

  // I ❤️ XJUT Monument (exact 04-N real photo: wide bright-crimson plinth + pure white 3D extruded block letters + red 3D heart)
  const loveZ = zf - 23.0; // z = 189.0
  const crimsonSculptMat = new THREE.MeshStandardMaterial({
    color: 0xd41f30,
    roughness: 0.34,
    metalness: 0.05,
    envMapIntensity: 0.56,
  });
  const whiteSculptMat = new THREE.MeshStandardMaterial({
    color: 0xf6f8fb,
    roughness: 0.28,
    metalness: 0.06,
    envMapIntensity: 0.52,
  });

  // Recessed dark contact shadow reveal + main crimson box plinth + thin overhanging cap
  const loveBaseReveal = new THREE.Mesh(
    box(15.6, 0.08, 1.76, cx, 0.04, loveZ),
    new THREE.MeshStandardMaterial({ color: 0x3b1216, roughness: 0.88 })
  );
  loveBaseReveal.receiveShadow = true;
  group.add(loveBaseReveal);
  const loveBase = new THREE.Mesh(box(15.8, 0.90, 1.90, cx, 0.49, loveZ), crimsonSculptMat);
  loveBase.castShadow = true;
  loveBase.receiveShadow = true;
  group.add(loveBase);
  const loveCap = new THREE.Mesh(box(15.94, 0.06, 2.02, cx, 0.95, loveZ), crimsonSculptMat);
  loveCap.castShadow = true;
  loveCap.receiveShadow = true;
  group.add(loveCap);

  const lovePlaqueMat = new THREE.MeshStandardMaterial({
    map: createIJutPlaqueTex(),
    roughness: 0.38,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const lovePlaque = new THREE.Mesh(new THREE.PlaneGeometry(15.6, 0.84), lovePlaqueMat);
  lovePlaque.rotation.y = Math.PI;
  lovePlaque.position.set(cx, 0.50, loveZ - 0.962);
  group.add(lovePlaque);

  // True volumetric 3D extruded characters reading left-to-right "I ❤️ XJUT" from the NORTH side
  const loveLettersGroup = new THREE.Group();
  loveLettersGroup.position.set(cx, 0.98, loveZ);
  loveLettersGroup.rotation.y = Math.PI;
  const letterSpecs: Array<{ ch: 'I' | 'HEART' | 'X' | 'J' | 'U' | 'T'; x: number }> = [
    { ch: 'I', x: -5.85 },
    { ch: 'HEART', x: -3.55 },
    { ch: 'X', x: -0.78 },
    { ch: 'J', x: 1.48 },
    { ch: 'U', x: 3.68 },
    { ch: 'T', x: 5.92 },
  ];
  for (const sp of letterSpecs) {
    const geo = sp.ch === 'HEART' ? createHeartGeo() : createBlockLetterGeo(sp.ch);
    const mat = sp.ch === 'HEART' ? crimsonSculptMat : whiteSculptMat;
    const m = new THREE.Mesh(geo, mat);
    m.position.set(sp.x, 0, 0);
    m.castShadow = true;
    m.receiveShadow = true;
    loveLettersGroup.add(m);
  }
  group.add(loveLettersGroup);
  ctx.collide.addAABB(cx - 8.1, cx + 8.1, loveZ - 1.15, loveZ + 1.15, 3.6, 'I❤XJUT');

  // ---------------------------------------------------------------------------
  // 10. Batch-Merge Meshes & Register Building Metadata
  // ---------------------------------------------------------------------------
  const lixueMesh = addMergedMesh(group, whiteGeos, P.whitePanel, true)!;
  addMergedMesh(group, creamWallGeos, warmCreamMat, true);
  addMergedMesh(group, taupeGeos, warmTaupeMat, true);
  addMergedMesh(group, slateGeos, P.slateGrey, true);
  addMergedMesh(group, revealGeos, P.darkGranite, false);
  addMergedMesh(group, iceGlassGeos, lixueIceMat, false);
  addMergedMesh(group, dark6FGlassGeos, P.darkGlass, false);
  addMergedMesh(group, slitGlassGeos, lixueIceMat, false);
  addMergedMesh(group, lobbyLitGeos, lobbyLitMat, false);
  addMergedMesh(group, mullionGeos, P.mullion, false);
  addMergedMesh(group, copingGeos, P.metalCoping, true);
  addMergedMesh(group, roofGeos, P.roofMembrane, false);
  addMergedMesh(group, ledCoolGeos, P.coolLedStrip, false);
  addMergedMesh(group, ledWarmGeos, P.warmLedStrip, false);
  addMergedMesh(group, plazaGeos, P.plazaStone, false);
  addMergedMesh(group, turfGeos, P.turfGreen, false);
  addMergedMesh(group, woodBenchGeos, woodBenchMat, true);

  const bridgeGlassMesh = addMergedMesh(group, blueBridgeGlassGeos, blueBridgeMat, false, false);
  if (bridgeGlassMesh) bridgeGlassMesh.renderOrder = 2;

  group.add(buildContactAOApron(w, d, 1.6, cx, cz, P.aoSkirt, 0.035));

  registerBuilding(
    ctx,
    group,
    lixueMesh,
    {
      name: b.name,
      tag: '6F · AB双楼紧凑露天中庭教学中枢',
      desc: '南北双楼阶梯教室集群，承担公共基础授课。',
    },
    cx,
    cz,
    w,
    d,
    h,
    h + 4,
    true
  );
}
