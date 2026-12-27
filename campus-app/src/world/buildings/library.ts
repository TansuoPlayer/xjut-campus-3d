import * as THREE from 'three';
import {
  getLibraryPlinthGranitePbr,
  getLibraryStonePanelPbr,
  getLibraryTerracottaPbr,
} from '../../engine/realMaterials';
import { canvasTex, createRoofTextTex } from '../../engine/stylizedTextures';
import { attachWorldDetailPbr } from '../../engine/worldDetailPbr';
import { motto, type StandardBuildingDef } from '../layout';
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

/**
 * Generates a crisp flat-shaded square frustum with proper outward normals & panel UVs.
 * Widths specify side-to-side dimensions at bottom (y0) and top (y1).
 */
function rakedSquareFrustum(wBot: number, wTop: number, y0: number, y1: number, cx: number, cz: number): THREE.BufferGeometry {
  const hb = wBot / 2;
  const ht = wTop / 2;
  const h = y1 - y0;
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  const pushQuad = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    p3: [number, number, number],
    uScale: number,
    vScale: number
  ) => {
    const base = pos.length / 3;
    const ax = p1[0] - p0[0];
    const ay = p1[1] - p0[1];
    const az = p1[2] - p0[2];
    const bx = p3[0] - p0[0];
    const by = p3[1] - p0[1];
    const bz = p3[2] - p0[2];
    let nx = ay * bz - az * by;
    let ny = az * bx - ax * bz;
    let nz = ax * by - ay * bx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;

    pos.push(
      cx + p0[0], p0[1], cz + p0[2],
      cx + p1[0], p1[1], cz + p1[2],
      cx + p2[0], p2[1], cz + p2[2],
      cx + p3[0], p3[1], cz + p3[2]
    );
    for (let k = 0; k < 4; k++) nor.push(nx, ny, nz);
    uv.push(0, 0, uScale, 0, uScale, vScale, 0, vScale);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  const uvH = Math.max(0.5, h / 3.5);
  const uvW = Math.max(1, (wBot + wTop) / 14);
  // South (+Z), East (+X), North (-Z), West (-X), Top (+Y), Bottom (-Y)
  pushQuad([-hb, y0, hb], [hb, y0, hb], [ht, y1, ht], [-ht, y1, ht], uvW, uvH);
  pushQuad([hb, y0, hb], [hb, y0, -hb], [ht, y1, -ht], [ht, y1, ht], uvW, uvH);
  pushQuad([hb, y0, -hb], [-hb, y0, -hb], [-ht, y1, -ht], [ht, y1, -ht], uvW, uvH);
  pushQuad([-hb, y0, -hb], [-hb, y0, hb], [-ht, y1, ht], [-ht, y1, -ht], uvW, uvH);
  pushQuad([-ht, y1, ht], [ht, y1, ht], [ht, y1, -ht], [-ht, y1, -ht], uvW, uvW);
  pushQuad([-hb, y0, -hb], [hb, y0, -hb], [hb, y0, hb], [-hb, y0, hb], uvW, uvW);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/**
 * Generates an overhanging crimson-red window soffit underside shelf around all 4 sides.
 */
function soffitShelfRing(wInner: number, wOuter: number, y: number, thickness: number, cx: number, cz: number): THREE.BufferGeometry {
  const hi = wInner / 2;
  const ho = wOuter / 2;
  const band = ho - hi;
  const mid = (hi + ho) / 2;
  const parts = [
    box(wOuter, thickness, band, cx, y, cz + mid),
    box(wOuter, thickness, band, cx, y, cz - mid),
    box(band, thickness, wInner, cx + mid, y, cz),
    box(band, thickness, wInner, cx - mid, y, cz),
  ];
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let vo = 0;
  for (const p of parts) {
    const pa = p.attributes.position;
    const na = p.attributes.normal;
    const ua = p.attributes.uv;
    const ix = p.index;
    for (let i = 0; i < pa.count; i++) {
      pos.push(pa.getX(i), pa.getY(i), pa.getZ(i));
      nor.push(na.getX(i), na.getY(i), na.getZ(i));
      uv.push(ua.getX(i), ua.getY(i));
    }
    if (ix) for (let j = 0; j < ix.count; j++) idx.push(ix.getX(j) + vo);
    vo += pa.count;
    p.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setIndex(idx);
  return out;
}

/**
 * Creates a tilted solid white "sliding book drawer" bridge panel + crimson cheek edges
 * spanning a sub-range [t0, t1] (normalized -0.5..+0.5) along one face of a flaring tier.
 */
function buildDrawerBridge(
  face: 'N' | 'S' | 'E' | 'W',
  t0: number,
  t1: number,
  wBot: number,
  wTop: number,
  y0: number,
  y1: number,
  cx: number,
  cz: number,
  whiteOut: THREE.BufferGeometry[],
  crimsonOut: THREE.BufferGeometry[]
) {
  const spanBot = (t1 - t0) * wBot;
  const spanTop = (t1 - t0) * wTop;
  const avgSpan = (spanBot + spanTop) / 2;
  const centerNorm = (t0 + t1) / 2;
  const h = y1 - y0;
  const yc = (y0 + y1) / 2;
  const rMid = (wBot + wTop) / 4;
  const rakeSlope = Math.atan2((wTop - wBot) / 2, h);

  const g = new THREE.BoxGeometry(avgSpan, h + 0.08, 0.85);
  const cLeft = new THREE.BoxGeometry(0.16, h + 0.06, 0.92);
  cLeft.translate(-avgSpan / 2 - 0.06, 0, 0);
  const cRight = new THREE.BoxGeometry(0.16, h + 0.06, 0.92);
  cRight.translate(avgSpan / 2 + 0.06, 0, 0);

  const place = (geo: THREE.BufferGeometry, arr: THREE.BufferGeometry[]) => {
    if (face === 'S') {
      geo.rotateX(rakeSlope);
      geo.translate(cx + centerNorm * ((wBot + wTop) / 2), yc, cz + rMid + 0.08);
    } else if (face === 'N') {
      geo.rotateX(-rakeSlope);
      geo.translate(cx + centerNorm * ((wBot + wTop) / 2), yc, cz - rMid - 0.08);
    } else if (face === 'E') {
      geo.rotateY(Math.PI / 2);
      geo.rotateZ(-rakeSlope);
      geo.translate(cx + rMid + 0.08, yc, cz + centerNorm * ((wBot + wTop) / 2));
    } else {
      geo.rotateY(Math.PI / 2);
      geo.rotateZ(rakeSlope);
      geo.translate(cx - rMid - 0.08, yc, cz + centerNorm * ((wBot + wTop) / 2));
    }
    arr.push(geo);
  };

  place(g, whiteOut);
  place(cLeft, crimsonOut);
  place(cRight, crimsonOut);
}

function createLibrarySignTex(): THREE.CanvasTexture {
  return canvasTex(640, 128, (g) => {
    g.clearRect(0, 0, 640, 128);
    g.fillStyle = '#1f54d6';
    g.font = 'bold 76px "KaiTi", "STKaiti", serif';
    g.textBaseline = 'middle';
    g.fillText('圖書館', 16, 66);
    g.font = 'bold 36px Georgia, serif';
    g.fillText('LIBRARY', 274, 76);
  });
}

export function buildLibraryBuilding(
  ctx: CampusContext,
  group: THREE.Object3D,
  b: StandardBuildingDef,
  P: StylePalette,
  M: SharedMaterials
) {
  const cx = b.x;
  const cz = b.z;
  const tiers = 4; // 4 upper flared stories (3F-6F) over 1F 5.4m plinth + 2F recessed glazed hall
  const plinthH = 5.4; // Full 1-story height so climbing the 4-sided grand stairs lands directly on 2F terrace
  const hall2FH = 5.2; // 2F recessed glazed reading hall (y = 5.4..10.6m)
  const yBaseTop = plinthH + hall2FH; // 10.6m
  const tierH = 7.3; // 4 × 7.3m -> roof 39.8m matching 3DGS DSM h85=39.9m
  const s0 = 59.5;
  const flareStep = 6.0;
  const topS = s0 + tiers * flareStep; // 83.5m exact 0_0 3DGS roof edge
  const topY = yBaseTop + tiers * tierH; // 39.8m

  const whiteGeos: THREE.BufferGeometry[] = [];
  const plinthGeos: THREE.BufferGeometry[] = [];
  const darkGlassGeos: THREE.BufferGeometry[] = [];
  const glowGlassGeos: THREE.BufferGeometry[] = [];
  const mullionGeos: THREE.BufferGeometry[] = [];
  const crimsonGeos: THREE.BufferGeometry[] = [];
  const copingGeos: THREE.BufferGeometry[] = [];
  const roofGeos: THREE.BufferGeometry[] = [];
  const pierRustGeos: THREE.BufferGeometry[] = [];
  const railingGeos: THREE.BufferGeometry[] = [];
  const plazaGeos: THREE.BufferGeometry[] = [];
  const cyanStripGeos: THREE.BufferGeometry[] = [];

  // 1. Ground 1F Granite Plinth (`83.0m x 83.0m`, height `5.4m` = full 1st story) + 2F Terrace Landing
  const plW = 83.0;
  const plH = plW / 2; // 41.5
  plinthGeos.push(box(plW, plinthH, plW, cx, plinthH / 2, cz));
  // Perimeter granite fascia trims dropped 4cm below 2F terrace top (y = 4.40) to prevent coplanar Z-fighting
  const rimT = 0.24;
  const rimSpan = plW + 0.24;
  copingGeos.push(box(rimSpan, 0.18, rimT, cx, plinthH - 0.13, cz - plH));
  copingGeos.push(box(rimSpan, 0.18, rimT, cx, plinthH - 0.13, cz + plH));
  copingGeos.push(box(rimT, 0.18, plW - rimT, cx - plH, plinthH - 0.13, cz));
  copingGeos.push(box(rimT, 0.18, plW - rimT, cx + plH, plinthH - 0.13, cz));
  copingGeos.push(box(plW - 0.06, 0.18, plW - 0.06, cx, 0.36, cz));
  ctx.collide.addAABB(cx - plH, cx + plH, cz - plH, cz + plH, plinthH, b.name, 0);
  ctx.collide.addPlatform(cx - plH, cx + plH, cz - plH, cz + plH, plinthH, '图书馆二层平台');

  // Stair widths (0_0 exact 26.5-27.0m on all 4 sides)
  const eastStairW = 26.5;
  const sideStairW = 27.0;

  // Perimeter Cyan Uplight Strip along 2F terrace cornice (split cleanly around the 4 stair landings)
  const addSplitEdge = (
    edge: 'N' | 'S' | 'E' | 'W',
    openW: number,
    yCenter: number,
    hStrip: number,
    thick: number,
    inset: number,
    target: THREE.BufferGeometry[],
    addCollider = false
  ) => {
    const segLen = (plW - openW) / 2;
    const midOff = openW / 2 + segLen / 2;
    for (const sgn of [-1, 1] as const) {
      if (edge === 'N' || edge === 'S') {
        const ez = cz + (edge === 'S' ? plH - inset : -plH + inset);
        const ex = cx + sgn * midOff;
        target.push(box(segLen, hStrip, thick, ex, yCenter, ez));
        if (addCollider) {
          ctx.collide.addAABB(ex - segLen / 2, ex + segLen / 2, ez - 0.22, ez + 0.22, yCenter + hStrip / 2 + 0.2, '图书馆二层护栏', plinthH);
        }
      } else {
        const ex = cx + (edge === 'E' ? plH - inset : -plH + inset);
        const ez = cz + sgn * midOff;
        target.push(box(thick, hStrip, segLen, ex, yCenter, ez));
        if (addCollider) {
          ctx.collide.addAABB(ex - 0.22, ex + 0.22, ez - segLen / 2, ez + segLen / 2, yCenter + hStrip / 2 + 0.2, '图书馆二层护栏', plinthH);
        }
      }
    }
  };

  addSplitEdge('E', eastStairW, plinthH + 0.04, 0.14, 0.16, -0.04, cyanStripGeos, false);
  addSplitEdge('W', sideStairW, plinthH + 0.04, 0.14, 0.16, -0.04, cyanStripGeos, false);
  addSplitEdge('N', sideStairW, plinthH + 0.04, 0.14, 0.16, -0.04, cyanStripGeos, false);
  addSplitEdge('S', sideStairW, plinthH + 0.04, 0.14, 0.16, -0.04, cyanStripGeos, false);

  // Recessed 2F Curtain Wall Hall (`y = plinthH + 0.04..yBaseTop`) + 4 terracotta corner piers
  const g1W = 54.0;
  plinthGeos.push(box(g1W - 1.6, hall2FH - 0.06, g1W - 1.6, cx, plinthH + 0.04 + (hall2FH - 0.06) / 2, cz));
  for (const [side, cVal, isX] of [
    ['N', cz - g1W / 2, false],
    ['S', cz + g1W / 2, false],
    ['W', cx - g1W / 2, true],
    ['E', cx + g1W / 2, true],
  ] as const) {
    buildRecessedWindowWall(
      {
        cx: isX ? cVal : cx,
        cz: isX ? cz : cVal,
        normal: side,
        spanW: g1W - 2.6,
        y0: plinthH + 0.08,
        y1: yBaseTop - 0.08,
        bays: 20,
        recess: 0.4,
        mullionW: 0.08,
      },
      { glass: glowGlassGeos, mullion: mullionGeos }
    );
  }
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      pierRustGeos.push(box(1.15, hall2FH + 0.05, 1.15, cx + sx * (g1W / 2 - 0.15), plinthH + hall2FH / 2, cz + sz * (g1W / 2 - 0.15)));
    }
  }
  // Pass absolute top Y (yBaseTop = 8.4) instead of thickness!
  ctx.collide.addAABB(cx - g1W / 2, cx + g1W / 2, cz - g1W / 2, cz + g1W / 2, yBaseTop, b.name, plinthH);

  // Clear Glass Balustrade along all 4 sides of 2F terrace, strictly open at the 4 stair landings (lifted 2cm above plinth top)
  addSplitEdge('E', eastStairW, plinthH + 0.57, 1.05, 0.1, 0.16, railingGeos, true);
  addSplitEdge('W', sideStairW, plinthH + 0.57, 1.05, 0.1, 0.16, railingGeos, true);
  addSplitEdge('N', sideStairW, plinthH + 0.57, 1.05, 0.1, 0.16, railingGeos, true);
  addSplitEdge('S', sideStairW, plinthH + 0.57, 1.05, 0.1, 0.16, railingGeos, true);

  // 2. Continuously Flaring 2F–5F Inverted Pyramid Mass + Crimson Soffits & Staggered Drawers
  const drawerPatterns: Record<'N' | 'S' | 'E' | 'W', Array<Array<[number, number]>>> = {
    E: [
      [[-0.48, -0.18], [0.16, 0.48]],
      [[-0.12, 0.34]],
      [[-0.48, -0.05]],
      [[-0.48, 0.04]],
    ],
    S: [
      [[-0.48, -0.16]],
      [[-0.08, 0.48]],
      [[-0.48, -0.12], [0.22, 0.48]],
      [[0.12, 0.48]],
    ],
    N: [
      [[-0.22, 0.18]],
      [[-0.48, -0.14], [0.24, 0.48]],
      [[-0.05, 0.36]],
      [[-0.48, -0.18]],
    ],
    W: [
      [[-0.48, -0.08]],
      [[0.06, 0.48]],
      [[-0.36, 0.04]],
      [[-0.48, -0.22], [0.18, 0.48]],
    ],
  };

  for (let i = 0; i < tiers; i++) {
    const y0 = yBaseTop + i * tierH;
    const wWinBot = s0 + i * flareStep - 0.9;
    const wWinTop = wWinBot + 0.45;
    const wSpBot = s0 + i * flareStep + 0.35;
    const wSpTop = s0 + (i + 1) * flareStep;

    // Dark recessed ribbon window frustum
    glowGlassGeos.push(rakedSquareFrustum(wWinBot, wWinTop, y0, y0 + 1.65, cx, cz));

    // Signature crisp crimson window soffit overhang ring (from glass top to white spandrel lip)
    crimsonGeos.push(soffitShelfRing(wWinTop - 0.15, wSpBot + 0.08, y0 + 1.66, 0.24, cx, cz));

    // Flaring cream-white gridded spandrel band frustum
    whiteGeos.push(rakedSquareFrustum(wSpBot, wSpTop, y0 + 1.68, y0 + tierH, cx, cz));

    // Register sloped floor collider tier cleanly (absolute top Y = y0 + tierH!)
    const hs = wSpTop / 2;
    ctx.collide.addAABB(cx - hs, cx + hs, cz - hs, cz + hs, y0 + tierH, b.name, y0);

    // Subtle dark vertical window mullions along all 4 recessed bands
    const mCount = 16;
    for (const face of ['N', 'S', 'E', 'W'] as const) {
      for (let mi = 1; mi < mCount; mi++) {
        const u = (-0.48 + (mi / mCount) * 0.96) * wWinBot;
        const r = wWinBot / 2 + 0.06;
        if (face === 'N') mullionGeos.push(box(0.09, 1.62, 0.1, cx + u, y0 + 0.82, cz - r));
        else if (face === 'S') mullionGeos.push(box(0.09, 1.62, 0.1, cx + u, y0 + 0.82, cz + r));
        else if (face === 'E') mullionGeos.push(box(0.1, 1.62, 0.09, cx + r, y0 + 0.82, cz + u));
        else mullionGeos.push(box(0.1, 1.62, 0.09, cx - r, y0 + 0.82, cz + u));
      }
      // Staggered sliding book drawer white panels bridging parts of the ribbon slot
      drawerPatterns[face][i].forEach(([t0, t1]) => {
        buildDrawerBridge(face, t0, t1, wWinBot, wSpBot, y0, y0 + 1.72, cx, cz, whiteGeos, crimsonGeos);
      });
    }
  }

  // Main clickable mesh (merge white tiers into primary mesh with dedicated Library dry-hung stone PBR!)
  const libStoneMat = attachWorldDetailPbr(
    (P.whitePanel as THREE.MeshStandardMaterial).clone(),
    { preset: 'stucco', tierGroup: 'core', worldScale: 0.20, normalStrength: 0.42, roughStrength: 0.24, albedoStrength: 0.14 }
  );
  const libStoneSet = getLibraryStonePanelPbr();
  ctx.realMat?.registerSwap(libStoneMat, {
    map: libStoneSet.map,
    normalMap: libStoneSet.normalMap,
    roughnessMap: libStoneSet.roughnessMap,
    normalScale: 0.68,
    roughness: 0.86,
    color: 0xf4f6f8,
  });
  const libBodyMesh = addMergedMesh(group, whiteGeos, libStoneMat, true)!;

  // Crimson window soffit material with glowing night architectural accent (`00-NT-全校夜航拍.jpg`)
  const crimsonSoffitMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({
      color: 0xcc241a,
      emissive: new THREE.Color(0xff3824),
      emissiveIntensity: 0,
      roughness: 0.56,
    }),
    { preset: 'stucco', tierGroup: 'full', worldScale: 0.34, normalStrength: 0.24, roughStrength: 0.20, albedoStrength: 0.08 }
  );
  ctx.nightMats.push({ mat: crimsonSoffitMat, night: 1.45 });
  addMergedMesh(group, crimsonGeos, crimsonSoffitMat, true);

  // 3. Rooftop Deck, Pale Membrane + White Parapet Walls (女儿墙), Circular Skylight Ring & Penthouses
  addParapetRoof(cx, cz, topS, topS, topY, { parapet: plinthGeos, roof: roofGeos, coping: copingGeos }, { parapetH: 0.92, parapetT: 0.48, overhang: 0.14 });
  // Three mechanical penthouses with pale roof membrane caps, metal coping rims & exhaust louver vents (clear of 35.5m skylight ring)
  for (const [px, pz, pw, pd, ph] of [
    [cx - 24, cz - 21, 8.5, 6.2, 2.2],
    [cx + 23, cz + 19, 7.0, 5.2, 2.0],
    [cx + 22, cz - 22, 5.6, 4.8, 1.8],
  ] as const) {
    plinthGeos.push(box(pw, ph, pd, px, topY + ph / 2, pz));
    roofGeos.push(box(pw - 0.2, 0.12, pd - 0.2, px, topY + ph + 0.06, pz));
    copingGeos.push(box(pw + 0.22, 0.14, pd + 0.22, px, topY + ph + 0.14, pz));
    mullionGeos.push(box(pw * 0.56, 0.72, 0.14, px, topY + ph * 0.52, pz + pd / 2 + 0.04));
    mullionGeos.push(box(pw * 0.56, 0.72, 0.14, px, topY + ph * 0.52, pz - pd / 2 - 0.04));
    // Compact rooftop exhaust hood
    plinthGeos.push(box(1.1, 0.65, 1.1, px - pw * 0.24, topY + ph + 0.45, pz));
    copingGeos.push(box(1.42, 0.14, 1.42, px - pw * 0.24, topY + ph + 0.82, pz));
  }
  // Subtle 2F terrace entrance portal canopies & double-door frames on all 4 glazed reading hall faces
  for (const [side, cVal, isX] of [
    ['N', cz - g1W / 2, false],
    ['S', cz + g1W / 2, false],
    ['W', cx - g1W / 2, true],
    ['E', cx + g1W / 2, true],
  ] as const) {
    const sg = side === 'S' || side === 'E' ? 1 : -1;
    if (isX) {
      copingGeos.push(box(2.1, 0.18, 7.6, cVal + sg * 1.05, plinthH + 3.45, cz));
      mullionGeos.push(box(0.22, 3.2, 5.2, cVal + sg * 0.05, plinthH + 1.65, cz));
      mullionGeos.push(box(0.26, 3.2, 0.12, cVal + sg * 0.08, plinthH + 1.65, cz));
      mullionGeos.push(box(0.12, 3.2, 0.12, cVal + sg * 1.95, plinthH + 1.72, cz - 3.4));
      mullionGeos.push(box(0.12, 3.2, 0.12, cVal + sg * 1.95, plinthH + 1.72, cz + 3.4));
    } else {
      copingGeos.push(box(7.6, 0.18, 2.1, cx, plinthH + 3.45, cVal + sg * 1.05));
      mullionGeos.push(box(5.2, 3.2, 0.22, cx, plinthH + 1.65, cVal + sg * 0.05));
      mullionGeos.push(box(0.12, 3.2, 0.26, cx, plinthH + 1.65, cVal + sg * 0.08));
      mullionGeos.push(box(0.12, 3.2, 0.12, cx - 3.4, plinthH + 1.72, cVal + sg * 1.95));
      mullionGeos.push(box(0.12, 3.2, 0.12, cx + 3.4, plinthH + 1.72, cVal + sg * 1.95));
    }
  }
  // Circular louvered ring skylight (0_0 exact outer diameter 35.5m => R_outer=17.75, R_inner=14.5)
  const skyRingShape = new THREE.Shape();
  skyRingShape.absarc(0, 0, 17.75, 0, Math.PI * 2, false);
  const skyHole = new THREE.Path();
  skyHole.absarc(0, 0, 14.5, 0, Math.PI * 2, true);
  skyRingShape.holes.push(skyHole);
  const skyRing = new THREE.ExtrudeGeometry(skyRingShape, { depth: 0.95, bevelEnabled: false, curveSegments: 36 });
  skyRing.rotateX(-Math.PI / 2);
  skyRing.translate(cx, topY + 0.2, cz);
  const ringSkyMat = new THREE.MeshStandardMaterial({
    color: 0xdbe6f0,
    emissive: new THREE.Color(0xbce8ff),
    emissiveIntensity: 0,
    roughness: 0.45,
  });
  ctx.nightMats.push({ mat: ringSkyMat, night: 1.55 });
  const ringSkyMesh = new THREE.Mesh(skyRing, ringSkyMat);
  ringSkyMesh.castShadow = true;
  group.add(ringSkyMesh);

  // 4. Cobalt-Blue Signs: `圖書館 LIBRARY` on East (+X) and West (-X) Upper Tiers
  const signTex = createLibrarySignTex();
  const libSignMat = new THREE.MeshStandardMaterial({
    map: signTex,
    transparent: true,
    alphaTest: 0.2,
    roughness: 0.55,
    emissive: new THREE.Color(0x3a6bff),
    emissiveMap: signTex,
    emissiveIntensity: 0,
  });
  ctx.nightMats.push({ mat: libSignMat, night: 1.8 });
  const wTopBot = s0 + (tiers - 1) * flareStep + 0.35;
  const spH = tierH - 1.68;
  const rakeTop = Math.atan2((topS - wTopBot) / 2, spH);
  const ySign = topY - 1.55;
  const tSign = (ySign - (topY - spH)) / spH;
  const rSign = (wTopBot + (topS - wTopBot) * tSign) / 2 + 0.14;
  for (const sd of [1, -1] as const) {
    const sm = new THREE.Mesh(new THREE.PlaneGeometry(17.5, 3.5), libSignMat);
    sm.rotation.order = 'YXZ';
    sm.rotation.y = (sd * Math.PI) / 2;
    sm.rotation.x = rakeTop;
    sm.position.set(cx + sd * rSign, ySign, cz + (sd === 1 ? topS * 0.18 : -topS * 0.18));
    group.add(sm);
  }

  // 5. Four-Sided Grand Staircases climbing directly from ground to 2F Terrace (`y = 4.4m`)
  // Helper builds crisp stepped stone flight + sloped glass guardrails + lit cyan handrail accent + walkable step collider
  const stepN = 20;
  const rise = plinthH / stepN; // 0.22m per step (20 * 0.22 = 4.40m)

  const addGrandStair = (
    side: 'E' | 'W' | 'N' | 'S',
    stairW: number,
    run: number,
    tag: string
  ) => {
    const totalRun = stepN * run;
    const slope = Math.atan2(plinthH, totalRun);
    const railLen = Math.hypot(totalRun, plinthH) + 0.35;
    const isX = side === 'E' || side === 'W';
    const dir: 1 | -1 = side === 'E' || side === 'S' ? 1 : -1;

    if (isX) {
      const x0 = cx + dir * plH;
      for (let s = 0; s < stepN; s++) {
        const hCur = s === 0 ? (stepN - s) * rise - 0.025 : (stepN - s) * rise;
        plinthGeos.push(box(run - 0.008, hCur, stairW, x0 + dir * (s + 0.5) * run, hCur / 2, cz));
      }
      // Solid sloped granite cheek stringers & lit glass balustrades on both flanks
      for (const sgn of [-1, 1] as const) {
        const rz = cz + sgn * (stairW / 2 + 0.24);
        const cheek = box(railLen, 0.58, 0.38, 0, 0, 0);
        cheek.rotateZ(-dir * slope);
        cheek.translate(x0 + dir * totalRun * 0.5, plinthH * 0.5 + 0.14, rz);
        plinthGeos.push(cheek);

        const rGlass = box(railLen, 1.02, 0.1, 0, 0, 0);
        rGlass.rotateZ(-dir * slope);
        rGlass.translate(x0 + dir * totalRun * 0.5, plinthH * 0.5 + 0.94, rz);
        railingGeos.push(rGlass);

        const rLed = box(railLen, 0.1, 0.14, 0, 0, 0);
        rLed.rotateZ(-dir * slope);
        rLed.translate(x0 + dir * totalRun * 0.5, plinthH * 0.5 + 1.48, rz);
        cyanStripGeos.push(rLed);
      }
      ctx.collide.addSteps({
        x0,
        z0: 0,
        axis: 'x',
        dir,
        n: stepN,
        rise,
        run,
        c0: cz - stairW / 2,
        c1: cz + stairW / 2,
        top: 'start',
        tag,
      });
    } else {
      const z0 = cz + dir * plH;
      for (let s = 0; s < stepN; s++) {
        const hCur = s === 0 ? (stepN - s) * rise - 0.025 : (stepN - s) * rise;
        plinthGeos.push(box(stairW, hCur, run - 0.008, cx, hCur / 2, z0 + dir * (s + 0.5) * run));
      }
      for (const sgn of [-1, 1] as const) {
        const rx = cx + sgn * (stairW / 2 + 0.24);
        const cheek = box(0.38, 0.58, railLen, 0, 0, 0);
        cheek.rotateX(dir * slope);
        cheek.translate(rx, plinthH * 0.5 + 0.14, z0 + dir * totalRun * 0.5);
        plinthGeos.push(cheek);

        const rGlass = box(0.1, 1.02, railLen, 0, 0, 0);
        rGlass.rotateX(dir * slope);
        rGlass.translate(rx, plinthH * 0.5 + 0.94, z0 + dir * totalRun * 0.5);
        railingGeos.push(rGlass);

        const rLed = box(0.14, 0.1, railLen, 0, 0, 0);
        rLed.rotateX(dir * slope);
        rLed.translate(rx, plinthH * 0.5 + 1.48, z0 + dir * totalRun * 0.5);
        cyanStripGeos.push(rLed);
      }
      ctx.collide.addSteps({
        x0: 0,
        z0,
        axis: 'z',
        dir,
        n: stepN,
        rise,
        run,
        c0: cx - stairW / 2,
        c1: cx + stairW / 2,
        top: 'start',
        tag,
      });
    }
  };

  // East main grand stair: 26.5m wide, 20 steps × 0.60m = 12.0m run (0_0 outer edge -237.75)
  const eastRun = 0.60;
  addGrandStair('E', eastStairW, eastRun, '图书馆东大阶');
  // Sloped `工铸昆仑 / 育润万方` motto blocks mounted cleanly along East stair flanks
  const eastTotalRun = stepN * eastRun;
  const eastSlope = Math.atan2(plinthH, eastTotalRun);
  const eastX0 = cx + plH;
  // Right-handed basis standing at East plaza (+X) looking West (-X) UP the stairs:
  // local +X = North (0,0,-1), local +Y = up-slope (-cos, sin, 0), local +Z = outward normal (sin, cos, 0)
  const stepBasis = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(0, 0, -1),
    new THREE.Vector3(-Math.cos(eastSlope), Math.sin(eastSlope), 0),
    new THREE.Vector3(Math.sin(eastSlope), Math.cos(eastSlope), 0)
  );
  const stepQuat = new THREE.Quaternion().setFromRotationMatrix(stepBasis);
  motto.steps.forEach((txt, si) => {
    for (let ci = 0; ci < txt.length; ci++) {
      const distOut = 1.6 + ci * 2.7;
      const sx = eastX0 + distOut;
      const sy = plinthH * (1 - distOut / eastTotalRun) + 0.24;
      const sz = cz + (si ? eastStairW / 2 - 2.3 : -(eastStairW / 2 - 2.3));
      const slab = box(2.35, 0.44, 2.35, 0, 0, 0);
      slab.rotateZ(-eastSlope);
      slab.translate(sx, sy, sz);
      plinthGeos.push(slab);
      const ct = createRoofTextTex(txt[ci], '#c62820');
      const cm = new THREE.Mesh(
        new THREE.PlaneGeometry(2.05, 2.05),
        new THREE.MeshStandardMaterial({ map: ct, transparent: true, alphaTest: 0.2, roughness: 0.72 })
      );
      cm.quaternion.copy(stepQuat);
      cm.position.set(sx + Math.sin(eastSlope) * 0.24, sy + Math.cos(eastSlope) * 0.24, sz);
      group.add(cm);
    }
  });

  // North, South, West centered stairs: 27.0m wide, 20 steps × 0.60m = 12.0m run (0_0 outer extent X[-344.75..-237.75], Z[-141.6..-34.6])
  addGrandStair('N', sideStairW, 0.60, '图书馆北阶梯');
  addGrandStair('S', sideStairW, 0.60, '图书馆南阶梯');
  addGrandStair('W', sideStairW, 0.60, '图书馆西阶梯');

  // Single unified non-overlapping paved plaza apron + North axial plaza (X[-307..-275], Z[-162.3..-141.3]) + flanking north garden beds
  plazaGeos.push(box(116, 0.12, 114, cx, 0.06, cz));
  plazaGeos.push(box(32, 0.13, 21, cx, 0.065, -151.8));
  const libTurfGeos: THREE.BufferGeometry[] = [
    box(18, 0.22, 13, cx - 28, 0.11, -154),
    box(18, 0.22, 13, cx + 28, 0.11, -154),
  ];
  addMergedMesh(group, libTurfGeos, P.hedgeGreen, true, true);

  const cyanUplightMat = new THREE.MeshStandardMaterial({
    color: 0x70deff,
    emissive: new THREE.Color(0x18b4ff),
    emissiveIntensity: 0,
    roughness: 0.35,
  });
  ctx.nightMats.push({ mat: cyanUplightMat, night: 2.6 });
  addMergedMesh(group, cyanStripGeos, cyanUplightMat, false);

  const libPlinthMat = attachWorldDetailPbr(
    (P.lightGranite as THREE.MeshStandardMaterial).clone(),
    { preset: 'granite', tierGroup: 'core', worldScale: 0.34, normalStrength: 0.50, roughStrength: 0.28, albedoStrength: 0.18 }
  );
  const libPlinthSet = getLibraryPlinthGranitePbr();
  ctx.realMat?.registerSwap(libPlinthMat, {
    map: libPlinthSet.map,
    normalMap: libPlinthSet.normalMap,
    roughnessMap: libPlinthSet.roughnessMap,
    normalScale: 0.72,
    roughness: 0.88,
    color: 0xe6e8eb,
  });
  addMergedMesh(group, plinthGeos, libPlinthMat, true);

  const libTerraMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({ color: 0xa2503b, roughness: 0.74 }),
    { preset: 'stucco', tierGroup: 'core', worldScale: 0.28, normalStrength: 0.42, roughStrength: 0.24, albedoStrength: 0.14 }
  );
  const libTerraSet = getLibraryTerracottaPbr();
  ctx.realMat?.registerSwap(libTerraMat, {
    map: libTerraSet.map,
    normalMap: libTerraSet.normalMap,
    roughnessMap: libTerraSet.roughnessMap,
    normalScale: 0.62,
    roughness: 0.86,
    color: 0xe0d8d5,
  });
  addMergedMesh(group, pierRustGeos, libTerraMat, true);
  ctx.realMat?.registerReflective(P.darkGlass, 1.08);
  ctx.realMat?.registerReflective(P.nightWindowGlass, 1.02);
  addMergedMesh(group, darkGlassGeos, P.darkGlass, false);
  addMergedMesh(group, glowGlassGeos, P.nightWindowGlass, false);
  addMergedMesh(group, mullionGeos, P.mullion, false);
  addMergedMesh(group, railingGeos, M.glass, false);
  addMergedMesh(group, copingGeos, P.metalCoping, true);
  addMergedMesh(group, roofGeos, P.roofMembrane, false);
  addMergedMesh(group, plazaGeos, P.plazaStone, false);
  group.add(buildContactAOApron(plW, plW, 1.8, cx, cz, P.aoSkirt, 0.035));

  // Add subtle instanced structural piers around 1F plinth terrace steps
  const dummyTrs: InstTransform[] = [];
  void dummyTrs;
  void instG;

  registerBuilding(
    ctx,
    group,
    libBodyMesh,
    {
      name: b.name,
      tag: '6F倒阶梯 · 图书馆',
      desc: '全校藏书阅览与自习中心，配环形采光顶。',
    },
    cx,
    cz,
    topS,
    topS,
    topY,
    topY + 4,
    true
  );
}
