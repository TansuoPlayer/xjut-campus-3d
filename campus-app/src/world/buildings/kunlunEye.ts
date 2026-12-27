import * as THREE from 'three';
import { canvasTex } from '../../engine/stylizedTextures';
import { createGlowSpriteTex } from '../../engine/stylizedTextures';
import type { LandmarkDef } from '../layout';
import type { CampusContext } from '../types';
import { addMergedMesh, box, instG, type StylePalette } from './architecturalKit';
import { attachHeroGlb } from '../heroModelLoader';
import type { SharedMaterials } from '../buildings';

function createStelePlaqueTex(): THREE.CanvasTexture {
  return canvasTex(512, 272, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, h);
    gr.addColorStop(0, '#8e6835');
    gr.addColorStop(0.5, '#b68a4d');
    gr.addColorStop(1, '#7a582b');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#d9b578';
    g.lineWidth = 6;
    g.strokeRect(8, 8, w - 16, h - 16);

    // Right-hand vertical title: 昆仑之眼
    g.fillStyle = '#ffe9b8';
    g.font = 'bold 42px "KaiTi", "STKaiti", serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const title = '昆仑之眼';
    for (let i = 0; i < title.length; i++) {
      g.fillText(title[i], w - 58, 52 + i * 52);
    }

    // Left vertical calligraphic inscription columns
    g.fillStyle = 'rgba(255, 232, 185, 0.85)';
    g.font = '18px "KaiTi", "STKaiti", serif';
    const cols = [
      '昆仑巍巍 玉出昆冈',
      '塔里木畔 育才润疆',
      '工铸昆仑 砺志笃行',
      '二〇二四年 甲辰仲秋',
    ];
    cols.forEach((col, ci) => {
      const cx = w - 135 - ci * 74;
      for (let r = 0; r < col.length; r++) {
        const ch = col[r];
        if (ch !== ' ') g.fillText(ch, cx, 42 + r * 22);
      }
    });
  });
}

/**
 * Generates an organically sculpted asymmetric white-jade swirling ring geometry
 * matching the signature fluid twist & pinch profile of 昆仑之眼.
 */
function createSculptedJadeRingGeo(): THREE.BufferGeometry {
  const U = 72;
  const V = 24;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  for (let i = 0; i <= U; i++) {
    const theta = (i / U) * Math.PI * 2;
    const ct = Math.cos(theta);
    const st = Math.sin(theta);

    // Eccentric eye contour (slightly wider horizontally, fuller top-left crown, slimmer right cheek)
    const asym = 1 + 0.08 * Math.sin(theta + 0.5) - 0.05 * Math.cos(theta * 2);
    const rxCenter = 2.18 * asym;
    const ryCenter = 2.02 * (1 + 0.06 * Math.sin(theta));
    const cxPt = rxCenter * ct;
    const cyPt = 6.32 + ryCenter * st + (st < 0 ? 0.14 * st : 0);

    // Asymmetric cross-section thickness & flowing twist angle
    const pinch = 1 + 0.18 * Math.cos(theta - 2.3) - 0.16 * Math.cos(theta - 0.25);
    const radInPlane = 0.72 * pinch + 0.14 * Math.pow(Math.max(0, -st), 1.4);
    const depthZ = 0.84 * (1 - 0.16 * Math.max(0, st)) + 0.18 * Math.pow(Math.max(0, -st), 1.3);
    const twist = 0.42 * Math.sin(theta * 2 - 0.6);

    const outX = ct;
    const outY = st;

    for (let j = 0; j <= V; j++) {
      const phi = (j / V) * Math.PI * 2;
      const cp = Math.cos(phi);
      const sp = Math.sin(phi);
      // Superellipse bevel profile (square-ish stone arrises rather than floppy dough tube)
      const sc = Math.sign(cp) * Math.pow(Math.abs(cp), 0.78);
      const ss = Math.sign(sp) * Math.pow(Math.abs(sp), 0.78);
      // Subtle sculpted front/back diagonal swirling ridge crease
      const ridge = 0.07 * Math.sin(phi * 2 + theta * 3) * (0.4 + 0.6 * Math.max(0, st));

      const lr = (radInPlane + ridge) * sc;
      const lz = depthZ * ss;
      const rotR = lr * Math.cos(twist) - lz * Math.sin(twist) * 0.25;
      const rotZ = lr * Math.sin(twist) * 0.25 + lz * Math.cos(twist);

      pos.push(cxPt + outX * rotR, cyPt + outY * rotR, rotZ);
      uv.push(i / U, j / V);
    }
  }

  const stride = V + 1;
  for (let i = 0; i < U; i++) {
    for (let j = 0; j < V; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      idx.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

export function buildKunlunEye(
  ctx: CampusContext,
  group: THREE.Object3D,
  eye: LandmarkDef,
  P: StylePalette,
  _M: SharedMaterials
) {
  const ex = eye.x;
  const ez = eye.z;

  const rockGeos: THREE.BufferGeometry[] = [];
  const plazaGeos: THREE.BufferGeometry[] = [];
  const darkSlabGeos: THREE.BufferGeometry[] = [];
  const curbGeos: THREE.BufferGeometry[] = [];
  const turfGeos: THREE.BufferGeometry[] = [];
  const ochreBedGeos: THREE.BufferGeometry[] = [];
  const hedgeGeos: THREE.BufferGeometry[] = [];
  const warmLedGeos: THREE.BufferGeometry[] = [];

  // 1. Rugged Stratified Kunlun Mountain Boulder (`~13.2m wide x 8.2m deep x 3.8m tall`)
  const strata: Array<[number, number, number, number, number, number, number, number]> = [
    [0.0, 1.85, 0.0, 3.8, 0.62, 0.72, 0.15, 0.4],
    [2.3, 1.35, 0.2, 3.2, 0.48, 0.68, -0.1, 1.1],   // Longer gentle East slope (+X)
    [4.6, 0.80, 0.4, 2.5, 0.36, 0.56, 0.08, 0.5],
    [-2.2, 1.55, -0.1, 2.9, 0.60, 0.66, 0.12, 2.0], // Steeper West bluff (-X)
    [-4.1, 0.92, 0.2, 2.0, 0.45, 0.54, -0.15, 1.4],
    [0.2, 2.55, 0.3, 2.6, 0.52, 0.55, 0.05, 0.7],   // Central saddle cradling the jade ring
  ];
  strata.forEach(([ox, oy, oz, rad, sy, sz, rz, ry]) => {
    const g = new THREE.DodecahedronGeometry(rad, 0);
    g.scale(1.0, sy, sz);
    g.rotateZ(rz);
    g.rotateY(ry);
    g.translate(ex + ox, oy, ez + oz);
    rockGeos.push(g);
  });
  const rockMesh = addMergedMesh(group, rockGeos, P.darkBoulder, true);
  if (rockMesh) {
    rockMesh.geometry.computeBoundingBox();
    rockMesh.geometry.computeBoundingSphere();
    rockMesh.frustumCulled = false;
  }

  // 2. Sculpted Asymmetric White-Jade Ring (fallback while Blender hero_kunlun_eye.glb loads asynchronously)
  const jadeMat = P.whiteJade.clone();
  jadeMat.emissive = new THREE.Color(0x9bb8d4);
  jadeMat.emissiveIntensity = 0;
  ctx.nightMats.push({ mat: jadeMat, night: 0.24 });

  const jadeGeo = createSculptedJadeRingGeo();
  jadeGeo.translate(ex, 0, ez);
  const jadeRing = new THREE.Mesh(jadeGeo, jadeMat);
  jadeRing.castShadow = true;
  jadeRing.receiveShadow = true;
  group.add(jadeRing);

  const pickProxy = new THREE.Mesh(
    new THREE.BoxGeometry(6.4, 5.6, 2.4),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  pickProxy.position.set(ex, 6.2, ez);
  group.add(pickProxy);

  attachHeroGlb({
    url: './assets/models/hero_kunlun_eye.glb',
    parent: group,
    position: [ex, 0, ez],
    fallback: jadeRing,
    onLoaded: (inst) => {
      inst.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        const std = mesh.material as THREE.MeshStandardMaterial;
        if (std && std.isMeshStandardMaterial) {
          const cloned = std.clone();
          if (cloned.metalness < 0.4) {
            cloned.emissive = new THREE.Color(0xb6e2d4);
            cloned.emissiveIntensity = 0;
            ctx.nightMats.push({ mat: cloned, night: 0.55 });
          } else {
            cloned.emissive = new THREE.Color(0xffc86b);
            cloned.emissiveIntensity = 0;
            ctx.nightMats.push({ mat: cloned, night: 0.42 });
          }
          mesh.material = cloned;
        }
      });
    },
  });

  // 3. Tilted Antique Bronze Inscription Stele on North Rock Face
  const plaqueTex = createStelePlaqueTex();
  const plaqueMat = new THREE.MeshStandardMaterial({
    map: plaqueTex,
    roughness: 0.42,
    metalness: 0.55,
    emissive: new THREE.Color(0xdca048),
    emissiveMap: plaqueTex,
    emissiveIntensity: 0,
  });
  ctx.nightMats.push({ mat: plaqueMat, night: 0.9 });

  const stele = new THREE.Mesh(new THREE.BoxGeometry(3.0, 1.6, 0.2), P.bronze);
  stele.rotation.order = 'YXZ';
  stele.rotation.y = Math.PI;
  stele.rotation.x = -0.22; // tilted slightly upward so North viewers read clearly
  stele.position.set(ex, 1.45, ez - 2.35);
  stele.castShadow = true;
  group.add(stele);

  const steleFace = new THREE.Mesh(new THREE.PlaneGeometry(2.86, 1.48), plaqueMat);
  steleFace.rotation.order = 'YXZ';
  steleFace.rotation.y = Math.PI;
  steleFace.rotation.x = -0.22;
  steleFace.position.set(ex, 1.48, ez - 2.47);
  group.add(steleFace);

  // Collider for boulder + register pickable landmark on invisible proxy so selection survives GLB swap
  ctx.pickables.push(pickProxy);
  pickProxy.userData.info = {
    name: eye.name,
    tag: '校园中轴 · 核心地标',
    desc: '校园中轴主题雕塑，校史象征核心地标。',
  };
  ctx.labels.push({ name: eye.name, x: ex, y: 9.6, z: ez });
  ctx.blockers.push({ minX: ex - 6.4, maxX: ex + 6.4, minZ: ez - 4.2, maxZ: ez + 4.2, h: 4.5 });
  ctx.collide.addAABB(ex - 6.0, ex + 6.0, ez - 3.6, ez + 3.6, 4.2, '昆仑之眼');

  // 4. Expanded Concentric Circular Plaza (`R = 0..62m`) with clean >=3.5cm Y-axis separation
  // R = 0..8.0m Monument stone apron + warm golden perimeter strip
  const apronGeo = new THREE.CircleGeometry(8.0, 48);
  apronGeo.rotateX(-Math.PI / 2);
  apronGeo.translate(ex, 0.21, ez);
  plazaGeos.push(apronGeo);

  const apronCurb = new THREE.TorusGeometry(8.0, 0.18, 6, 48);
  apronCurb.rotateX(Math.PI / 2);
  apronCurb.translate(ex, 0.22, ez);
  curbGeos.push(apronCurb);

  const apronLed = new THREE.TorusGeometry(8.06, 0.055, 5, 48);
  apronLed.rotateX(Math.PI / 2);
  apronLed.translate(ex, 0.12, ez);
  warmLedGeos.push(apronLed);

  // R = 8.0..23.5m Clean central green circular lawn (clear of pave y=0.015, below promRing y=0.21)
  const innerLawn = new THREE.RingGeometry(8.0, 23.5, 56);
  innerLawn.rotateX(-Math.PI / 2);
  innerLawn.translate(ex, 0.16, ez);
  turfGeos.push(innerLawn);

  // R = 23.5..29.5m Inner 6m granite circular promenade + inner & outer golden under-curb LEDs
  const promRing = new THREE.RingGeometry(23.5, 29.5, 64);
  promRing.rotateX(-Math.PI / 2);
  promRing.translate(ex, 0.21, ez);
  plazaGeos.push(promRing);

  for (const r of [23.5, 29.5]) {
    const c = new THREE.TorusGeometry(r, 0.20, 6, 64);
    c.rotateX(Math.PI / 2);
    c.translate(ex, 0.23, ez);
    curbGeos.push(c);

    const led = new THREE.TorusGeometry(r + (r === 23.5 ? -0.14 : 0.14), 0.06, 5, 64);
    led.rotateX(Math.PI / 2);
    led.translate(ex, 0.13, ez);
    warmLedGeos.push(led);
  }

  // R = 29.5..40.5m Exact 8-Sector Curved Trapezoidal Planting Beds (`06-C` & `06-N`, separated by 8 radial stone walks!)
  const nSeg = 8;
  const fullStep = (Math.PI * 2) / nSeg;
  const bedArc = fullStep * 0.72;
  const startAxisAngle = Math.PI * 0.5;
  const flowerGoldGeos: THREE.BufferGeometry[] = [];
  const flowerCrimsonGeos: THREE.BufferGeometry[] = [];
  const lavenderDeepGeos: THREE.BufferGeometry[] = [];
  const lavenderLightGeos: THREE.BufferGeometry[] = [];
  const sageShrubGeos: THREE.BufferGeometry[] = [];

  // Inner ring (`R = 8.0..23.5m`) continuous soft multi-tone flower tufts & sculpted hedge clusters (zero octagonal pucks!)
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    const fx = ex + Math.cos(a) * 11.4;
    const fz = ez + Math.sin(a) * 11.4;
    if (Math.abs(fx - ex) < 3.4 && fz < ez) continue;
    const fg = new THREE.IcosahedronGeometry(0.38 + (i % 3) * 0.05, 1);
    fg.scale(1.15, 0.62, 1.15);
    fg.translate(fx, 0.29, fz);
    (i % 2 === 0 ? flowerGoldGeos : flowerCrimsonGeos).push(fg);
  }
  for (let i = 0; i < 24; i++) {
    const a = ((i + 0.5) / 24) * Math.PI * 2;
    const sx2 = ex + Math.cos(a) * 19.6;
    const sz2 = ez + Math.sin(a) * 19.6;
    if (Math.abs(sx2 - ex) < 3.6 && sz2 < ez) continue;
    const shMain = new THREE.IcosahedronGeometry(0.92, 1);
    shMain.scale(1.18, 0.62, 1.05);
    shMain.rotateY(a);
    shMain.translate(sx2, 0.52, sz2);
    (i % 2 === 0 ? hedgeGeos : sageShrubGeos).push(shMain);
    const fl = new THREE.IcosahedronGeometry(0.38, 1);
    fl.scale(1.1, 0.58, 1.1);
    fl.translate(ex + Math.cos(a + 0.06) * 18.0, 0.29, ez + Math.sin(a + 0.06) * 18.0);
    (i % 3 === 0 ? flowerCrimsonGeos : flowerGoldGeos).push(fl);
    if (i % 4 === 1) {
      const bld = new THREE.DodecahedronGeometry(0.68, 0);
      bld.scale(1.3, 0.65, 1.0);
      bld.rotateY(a * 1.7);
      bld.translate(ex + Math.cos(a - 0.05) * 20.8, 0.34, ez + Math.sin(a - 0.05) * 20.8);
      rockGeos.push(bld);
    }
  }

  // Base paved ring beneath outer beds (top y = 0.175m, native 1:1 outer radius 46m per crop2)
  const outerRingFloor = new THREE.RingGeometry(29.5, 46, 64);
  outerRingFloor.rotateX(-Math.PI / 2);
  outerRingFloor.translate(ex, 0.175, ez);
  plazaGeos.push(outerRingFloor);

  for (let k = 0; k < nSeg; k++) {
    const bedCenterWorldAng = startAxisAngle + (k + 0.5) * fullStep;
    const w0 = bedCenterWorldAng - bedArc / 2;
    const w1 = bedCenterWorldAng + bedArc / 2;
    // Inner dark-green turf arc + outer warm golden-ochre groundcover arc matching `06-C` & `06-N`
    const s = new THREE.Shape();
    s.absarc(0, 0, 40.2, -w1, -w0, false);
    s.absarc(0, 0, 29.8, -w0, -w1, true);
    s.closePath();

    const bedSolid = new THREE.ExtrudeGeometry(s, { depth: 0.22, bevelEnabled: false, curveSegments: 10 });
    bedSolid.rotateX(-Math.PI / 2);
    bedSolid.translate(ex, 0.16, ez);
    curbGeos.push(bedSolid);

    const sInner = new THREE.Shape();
    sInner.absarc(0, 0, 34.30, -w1 + 0.012, -w0 - 0.012, false);
    sInner.absarc(0, 0, 30.12, -w0 - 0.012, -w1 + 0.012, true);
    sInner.closePath();
    const bedTurf = new THREE.ExtrudeGeometry(sInner, { depth: 0.05, bevelEnabled: false, curveSegments: 10 });
    bedTurf.rotateX(-Math.PI / 2);
    bedTurf.translate(ex, 0.405, ez);
    turfGeos.push(bedTurf);

    // Lush outer dark-green groundcover turf + 3 vibrant concentric scalloped floral ribbons readable from y=115m
    const sOuter = new THREE.Shape();
    sOuter.absarc(0, 0, 39.80, -w1 + 0.012, -w0 - 0.012, false);
    sOuter.absarc(0, 0, 34.35, -w0 - 0.012, -w1 + 0.012, true);
    sOuter.closePath();
    const bedOchre = new THREE.ExtrudeGeometry(sOuter, { depth: 0.05, bevelEnabled: false, curveSegments: 10 });
    bedOchre.rotateX(-Math.PI / 2);
    bedOchre.translate(ex, 0.405, ez);
    ochreBedGeos.push(bedOchre);

    // Concentric low extruded floral carpet bands across each sector (solid color read from high altitude)
    const addFlowerRibbon = (rIn: number, rOut: number, h: number, yBase: number, target: THREE.BufferGeometry[]) => {
      const sh = new THREE.Shape();
      sh.absarc(0, 0, rOut, -w1 + 0.018, -w0 - 0.018, false);
      sh.absarc(0, 0, rIn, -w0 - 0.018, -w1 + 0.018, true);
      sh.closePath();
      const eg = new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false, curveSegments: 8 });
      eg.rotateX(-Math.PI / 2);
      eg.translate(ex, yBase, ez);
      target.push(eg);
    };
    const isAltSector = k % 2 === 1;
    addFlowerRibbon(30.45, 31.85, 0.14, 0.44, isAltSector ? flowerCrimsonGeos : flowerGoldGeos);
    addFlowerRibbon(33.90, 35.40, 0.15, 0.44, lavenderDeepGeos);
    addFlowerRibbon(37.25, 38.95, 0.16, 0.44, isAltSector ? flowerGoldGeos : flowerCrimsonGeos);

    // Dense scalloped blossom mounds along R=31.0, 32.4, 34.5, 38.0 (Icosahedron detail=0 -> 20 tris each)
    const addBlossomRing = (radius: number, count: number, yPos: number, baseRad: number, pick: (idx: number) => THREE.BufferGeometry[]) => {
      for (let fi = 0; fi < count; fi++) {
        const fa = w0 + 0.02 + ((fi + 0.5) / count) * (w1 - w0 - 0.04);
        const fl = new THREE.IcosahedronGeometry(baseRad + ((fi + k) % 2) * 0.05, 0);
        fl.scale(1.22, 0.56, 1.22);
        fl.translate(ex + Math.cos(fa) * radius, yPos, ez + Math.sin(fa) * radius);
        pick(fi).push(fl);
      }
    };
    addBlossomRing(31.0, 8, 0.62, 0.52, (fi) => ((fi + k) % 2 === 0 ? flowerGoldGeos : flowerCrimsonGeos));
    addBlossomRing(32.4, 8, 0.58, 0.50, (fi) => ((fi + k) % 2 === 0 ? flowerCrimsonGeos : lavenderLightGeos));
    addBlossomRing(34.5, 9, 0.62, 0.54, (fi) => ((fi + k) % 3 === 0 ? lavenderLightGeos : lavenderDeepGeos));
    addBlossomRing(38.0, 10, 0.63, 0.55, (fi) => ((fi + k) % 2 === 0 ? flowerGoldGeos : flowerCrimsonGeos));

    // Layer 2 (inner-mid arc R=33.0): Varied height boxwood & sage-green sculpted shrubs
    for (let ti = 0; ti < 5; ti++) {
      const ta = w0 + ((ti + 0.5) / 5) * (w1 - w0);
      const sx2 = ex + Math.cos(ta) * 33.1;
      const sz2 = ez + Math.sin(ta) * 33.1;
      const rad = 0.78 + (ti % 2) * 0.22;
      const sh = new THREE.SphereGeometry(rad, 9, 7);
      sh.scale(1.12, 0.72 + (ti % 3) * 0.14, 1.05);
      sh.translate(sx2, 0.76 + (ti % 2) * 0.1, sz2);
      ((ti + k) % 3 === 0 ? sageShrubGeos : hedgeGeos).push(sh);
    }
    // Layer 3 (outer ochre arc R=36.8): Ornamental trees (`3` per sector, 24 total) + flanking boulders
    for (let oi = 0; oi < 3; oi++) {
      const ta = w0 + ((oi + 0.5) / 3) * (w1 - w0);
      const tx = ex + Math.cos(ta) * 36.8;
      const tz = ez + Math.sin(ta) * 36.8;
      ctx.extraTrees.push([tx, tz, 0.78 + (oi % 2) * 0.16]);
      if (oi === 1) {
        const shOuter = new THREE.SphereGeometry(0.86, 8, 6);
        shOuter.scale(1.25, 0.58, 1.1);
        shOuter.translate(ex + Math.cos(ta + 0.08) * 38.6, 0.72, ez + Math.sin(ta + 0.08) * 38.6);
        sageShrubGeos.push(shOuter);
      }
    }
  }

  // 5. North-Only Staggered Stepping Stone Walkway (`汀步石板路`) + Warm Golden Under-Step Strips & Light Spill
  const nSlabs = 19;
  const zStart = -23.3;
  const zStep = 0.85;
  const spillTrs: Array<[number, number, number, number, number, number, number, number, number]> = [];
  for (let i = 0; i < nSlabs; i++) {
    const sx = ex + (i % 2 === 0 ? -0.40 : 0.40);
    const sz = ez + zStart + i * zStep;
    // Slab rests cleanly above raised turf (innerLawn y=0.16 -> slab bottom y=0.125, top y=0.245)
    darkSlabGeos.push(box(2.2, 0.12, 0.64, sx, 0.185, sz));
    // Glowing golden LED bar tucked cleanly under slab overhang edges above innerLawn y=0.16
    warmLedGeos.push(box(2.14, 0.045, 0.69, sx, 0.162, sz));
    spillTrs.push([sx, 0.168, sz, -Math.PI / 2, 0, 0, 2.7, 1.35, 1]);
  }
  const stepGlowMat = new THREE.MeshBasicMaterial({
    map: createGlowSpriteTex(),
    color: 0xffb338,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const stepSpillMesh = instG(new THREE.PlaneGeometry(1, 1), stepGlowMat, spillTrs);
  stepSpillMesh.castShadow = false;
  stepSpillMesh.receiveShadow = false;
  stepSpillMesh.renderOrder = 4;
  group.add(stepSpillMesh);
  // Sync golden spill opacity smoothly with night factor via Proxy nightMats entry or dedicated emissive/custom sync
  const origNightSync = {
    mat: new THREE.MeshStandardMaterial({ visible: false }),
    night: 1,
  };
  Object.defineProperty(origNightSync.mat, 'emissiveIntensity', {
    get: () => stepGlowMat.opacity,
    set: (v: number) => {
      stepGlowMat.opacity = Math.min(0.68, v * 0.62);
    },
  });
  ctx.nightMats.push(origNightSync);

  // 6. Warm-glowing stone garden bollards (strong dusk & night ground pools + lantern cap halos) + crisp double-row lavender spike ring
  const bollardBodyGeos: THREE.BufferGeometry[] = [];
  const bollardGlowGeos: THREE.BufferGeometry[] = [];
  const bollardHaloTrs: Array<[number, number, number, number, number, number, number, number, number]> = [];
  const bollardCapHaloTrs: Array<[number, number, number, number, number, number, number, number, number]> = [];
  for (let bi = 0; bi < 16; bi++) {
    const ba = (bi / 16) * Math.PI * 2;
    if (Math.abs(Math.sin(ba)) < 0.16 && Math.cos(ba) < 0) continue; // keep North entry path open
    const bx = ex + Math.cos(ba) * 28.4;
    const bz = ez + Math.sin(ba) * 28.4;
    bollardBodyGeos.push(new THREE.CylinderGeometry(0.16, 0.20, 0.90, 10).translate(bx, 0.58, bz));
    bollardGlowGeos.push(new THREE.CylinderGeometry(0.16, 0.16, 0.30, 10).translate(bx, 1.16, bz));
    bollardHaloTrs.push([bx, 0.215, bz, -Math.PI / 2, 0, 0, 5.8, 5.8, 1]);
    bollardCapHaloTrs.push([bx, 1.18, bz, 0, 0, 0, 1.65, 1.65, 1]);
  }
  // Fine double-row lavender floral spike clusters at R=22.4 & R=23.5 (NOT fat pillow blobs!)
  for (let li = 0; li < 112; li++) {
    const la = (li / 112) * Math.PI * 2;
    if (Math.abs(Math.sin(la)) < 0.12 && Math.cos(la) < 0) continue;
    for (let row = 0; row < 2; row++) {
      const rr = row === 0 ? 22.35 : 23.35;
      const jitter = (li % 3 - 1) * 0.16;
      const lx = ex + Math.cos(la + row * 0.014) * (rr + jitter);
      const lz = ez + Math.sin(la + row * 0.014) * (rr + jitter);
      const spike = new THREE.ConeGeometry(0.19, 0.52 + ((li + row) % 3) * 0.12, 6);
      spike.rotateZ((li % 5 - 2) * 0.08);
      spike.translate(lx, 0.36, lz);
      const sageBase = new THREE.IcosahedronGeometry(0.24, 0);
      sageBase.scale(1.15, 0.58, 1.15);
      sageBase.translate(lx, 0.18, lz);
      sageShrubGeos.push(sageBase);
      ((li + row) % 2 === 0 ? lavenderDeepGeos : lavenderLightGeos).push(spike);
    }
  }
  const bollardGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffefc8,
    emissive: new THREE.Color(0xffb848),
    emissiveIntensity: 2.6,
    roughness: 0.16,
  });
  const bollardHaloMat = new THREE.MeshBasicMaterial({
    map: createGlowSpriteTex(),
    color: 0xffb848,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const bollardHaloMesh = instG(new THREE.PlaneGeometry(1, 1), bollardHaloMat, bollardHaloTrs);
  bollardHaloMesh.castShadow = false;
  bollardHaloMesh.receiveShadow = false;
  bollardHaloMesh.renderOrder = 4;
  group.add(bollardHaloMesh);
  const capHaloMat = new THREE.SpriteMaterial({
    map: createGlowSpriteTex(),
    color: 0xffd27a,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  for (const [cx, cy, cz, , , , sx] of bollardCapHaloTrs) {
    const sp = new THREE.Sprite(capHaloMat);
    sp.position.set(cx, cy, cz);
    sp.scale.set(sx, sx, 1);
    group.add(sp);
  }
  const bollardNightProxy = { mat: new THREE.MeshStandardMaterial({ visible: false }), night: 1 };
  Object.defineProperty(bollardNightProxy.mat, 'emissiveIntensity', {
    get: () => bollardHaloMat.opacity,
    set: (v: number) => {
      bollardGlowMat.emissiveIntensity = 2.4 + v * 1.8;
      bollardHaloMat.opacity = 0.48 + Math.min(0.42, v * 0.42);
      capHaloMat.opacity = 0.52 + Math.min(0.42, v * 0.40);
    },
  });
  ctx.nightMats.push(bollardNightProxy);

  const addEyeMerged = (
    geos: THREE.BufferGeometry[],
    mat: THREE.Material,
    castShadow: boolean
  ) => {
    const mesh = addMergedMesh(group, geos, mat, castShadow);
    if (mesh) {
      mesh.geometry.computeBoundingBox();
      mesh.geometry.computeBoundingSphere();
      mesh.frustumCulled = false;
    }
    return mesh;
  };

  addEyeMerged(plazaGeos, P.plazaStone, false);
  addEyeMerged(darkSlabGeos, P.darkGranite, true);
  addEyeMerged(curbGeos, P.plazaAccent, true);
  const eyeTurfMat = P.turfGreen.clone();
  eyeTurfMat.polygonOffset = true;
  eyeTurfMat.polygonOffsetFactor = -2;
  eyeTurfMat.polygonOffsetUnits = -2;
  addEyeMerged(turfGeos, eyeTurfMat, false);
  const ochreBedMat = new THREE.MeshStandardMaterial({
    color: 0x3b6d34,
    roughness: 0.94,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  addEyeMerged(ochreBedGeos, ochreBedMat, false);
  addEyeMerged(hedgeGeos, P.hedgeGreen, true);
  addEyeMerged(sageShrubGeos, new THREE.MeshStandardMaterial({ color: 0x5c8f4c, roughness: 0.9 }), true);
  addEyeMerged(flowerGoldGeos, new THREE.MeshStandardMaterial({ color: 0xf2b52c, roughness: 0.84 }), true);
  addEyeMerged(flowerCrimsonGeos, new THREE.MeshStandardMaterial({ color: 0xd83d5a, roughness: 0.84 }), true);
  addEyeMerged(lavenderDeepGeos, new THREE.MeshStandardMaterial({ color: 0x8e5ce6, roughness: 0.85 }), true);
  addEyeMerged(lavenderLightGeos, new THREE.MeshStandardMaterial({ color: 0xa77cf0, roughness: 0.85 }), true);
  addEyeMerged(bollardBodyGeos, P.darkGranite, true);
  addEyeMerged(bollardGlowGeos, bollardGlowMat, false);
  addEyeMerged(warmLedGeos, P.warmLedStrip, false);
}
