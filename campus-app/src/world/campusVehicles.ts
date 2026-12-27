import * as THREE from 'three';
import { canvasTex } from '../engine/stylizedTextures';
import {
  buildSplineLoftHull,
  makeVehicleClearcoat,
  makeVehicleGlass,
} from '../engine/vehicleFinish';
import { mergeGeos } from './buildings';
import type { VehicleKind } from './types';

export interface VehicleSpec {
  kind: VehicleKind;
  label: string;
  short: string;
  wheelRadius: number;
  maxSpd: number;
  boostSpd: number;
  accel: number;
  boostAccel: number;
  steerMax: number;
  wheelbase: number;
  camDist: number;
  camHeight: number;
  colRadius: number;
}

export const VEHICLE_ORDER: VehicleKind[] = ['ev-sedan', 'sport-suv', 'campus-bus', 'sightseeing'];

export const VEHICLE_SPECS: Record<VehicleKind, VehicleSpec> = {
  'ev-sedan': {
    kind: 'ev-sedan',
    label: '红色敞篷跑车',
    short: '红色跑车',
    wheelRadius: 0.31,
    maxSpd: 30.0,
    boostSpd: 48.0,
    accel: 25,
    boostAccel: 44,
    steerMax: 0.45,
    wheelbase: 2.55,
    camDist: 8.6,
    camHeight: 1.62,
    colRadius: 1.15,
  },
  'sport-suv': {
    kind: 'sport-suv',
    label: '都市运动 SUV',
    short: '运动 SUV',
    wheelRadius: 0.40,
    maxSpd: 24.0,
    boostSpd: 38.0,
    accel: 20,
    boostAccel: 36,
    steerMax: 0.42,
    wheelbase: 2.85,
    camDist: 10.2,
    camHeight: 2.05,
    colRadius: 1.25,
  },
  'campus-bus': {
    kind: 'campus-bus',
    label: '校园接驳大巴',
    short: '校园大巴',
    wheelRadius: 0.48,
    maxSpd: 16.5,
    boostSpd: 23.0,
    accel: 12,
    boostAccel: 18,
    steerMax: 0.34,
    wheelbase: 5.4,
    camDist: 16.4,
    camHeight: 3.25,
    colRadius: 1.65,
  },
  sightseeing: {
    kind: 'sightseeing',
    label: '校园观光电瓶车',
    short: '观光电瓶车',
    wheelRadius: 0.28,
    maxSpd: 14.0,
    boostSpd: 20.5,
    accel: 15,
    boostAccel: 22,
    steerMax: 0.50,
    wheelbase: 2.95,
    camDist: 9.0,
    camHeight: 2.15,
    colRadius: 1.05,
  },
};

export interface BuiltCampusVehicle {
  group: THREE.Group;
  wheels: THREE.Mesh[];
  spec: VehicleSpec;
}

// Shared cached feathered elliptical contact AO shadow texture & material (matching targaAdapter.ts)
let cachedShadowTex: THREE.CanvasTexture | null = null;
let cachedShadowMat: THREE.MeshBasicMaterial | null = null;

export function getVehicleContactShadowMat(factor = -4): THREE.MeshBasicMaterial {
  if (!cachedShadowTex) {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    const grad = ctx.createRadialGradient(64, 128, 12, 64, 128, 108);
    grad.addColorStop(0, 'rgba(2, 4, 8, 0.62)');
    grad.addColorStop(0.56, 'rgba(2, 4, 8, 0.30)');
    grad.addColorStop(1, 'rgba(2, 4, 8, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 256);
    cachedShadowTex = new THREE.CanvasTexture(c);
  }
  if (factor === -4) {
    if (!cachedShadowMat) {
      cachedShadowMat = new THREE.MeshBasicMaterial({
        map: cachedShadowTex,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      });
    }
    return cachedShadowMat;
  }
  return new THREE.MeshBasicMaterial({
    map: cachedShadowTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: factor,
    polygonOffsetUnits: factor,
  });
}

export function makeContactShadowPad(w: number, d: number, y = 0.035): THREE.Mesh {
  const pad = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2),
    getVehicleContactShadowMat(-4)
  );
  pad.position.set(0, y, 0);
  pad.renderOrder = 1;
  return pad;
}

/** Merge geometries while preserving linear per-part vertex colors (since mergeGeos strips color). */
function mergeColoredGeos(items: Array<{ geo: THREE.BufferGeometry; color: number }>): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  let vo = 0;
  const cTmp = new THREE.Color();

  for (const item of items) {
    const g = item.geo;
    cTmp.setHex(item.color);
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const u = g.attributes.uv;
    const ix = g.index;
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nor.push(n ? n.getX(i) : 0, n ? n.getY(i) : 1, n ? n.getZ(i) : 0);
      uv.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0);
      col.push(cTmp.r, cTmp.g, cTmp.b);
    }
    if (ix) {
      for (let j = 0; j < ix.count; j++) idx.push(ix.getX(j) + vo);
    } else {
      for (let j = 0; j < p.count; j++) idx.push(vo + j);
    }
    vo += p.count;
    g.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  out.setIndex(idx);
  return out;
}

/**
 * Detailed 3-mesh wheel:
 *  1) rounded tire sidewall (twin shoulder tori + inner tread drum)
 *  2) machined alloy rim with 5 split-Y spokes, stepped rim lip & lug hub cap
 *  3) dark recessed brake rotor disc + painted crimson brake caliper (merged via vertex colors)
 */
function makeWheel(
  radius: number,
  width: number,
  side: -1 | 1,
  tireMat: THREE.Material,
  alloyMat: THREE.Material,
  rotorCaliperMat: THREE.Material,
  caliperHex = 0xc2352c
): THREE.Mesh {
  const wg = new THREE.Group();
  wg.rotation.order = 'YXZ';

  // 1) Rounded tire sidewall + tread drum
  const rt = Math.min(width * 0.24, radius * 0.19);
  const treadW = Math.max(0.04, width - 2 * rt + 0.012);
  const treadR = radius;
  const shoulderR = radius - rt;
  const tireGeos: THREE.BufferGeometry[] = [
    new THREE.CylinderGeometry(treadR, treadR, treadW, 20).rotateZ(Math.PI / 2),
    new THREE.TorusGeometry(shoulderR, rt, 7, 20).rotateY(Math.PI / 2).translate(width * 0.5 - rt, 0, 0),
    new THREE.TorusGeometry(shoulderR, rt, 7, 20).rotateY(Math.PI / 2).translate(-(width * 0.5 - rt), 0, 0),
    // Recessed inner sidewall backing so wheel rim stays airtight from low angles
    new THREE.CylinderGeometry(radius * 0.63, radius * 0.63, width * 0.42, 16).rotateZ(Math.PI / 2).translate(-side * width * 0.18, 0, 0),
  ];
  const tire = new THREE.Mesh(mergeGeos(tireGeos), tireMat);
  tire.castShadow = true;

  // 2) Machined alloy rim: outer lip + inner lip + 5 split-Y spokes + lug hub cap + 5 lug bolts
  const rimR = radius * 0.62;
  const faceX = side * width * 0.41;
  const spokeGeos: THREE.BufferGeometry[] = [
    new THREE.TorusGeometry(rimR, radius * 0.052, 7, 20).rotateY(Math.PI / 2).translate(side * width * 0.44, 0, 0),
    new THREE.TorusGeometry(rimR * 0.99, radius * 0.042, 6, 16).rotateY(Math.PI / 2).translate(-side * width * 0.42, 0, 0),
    new THREE.CylinderGeometry(radius * 0.165, radius * 0.18, width * 0.92, 12).rotateZ(Math.PI / 2),
    new THREE.CylinderGeometry(radius * 0.125, radius * 0.155, width * 0.09, 10).rotateZ(Math.PI / 2).translate(side * (width * 0.45), 0, 0),
  ];
  const spokeThickX = Math.max(0.026, width * 0.13);
  const spokeWidth = radius * 0.068;
  for (let s = 0; s < 5; s++) {
    const a = (s / 5) * Math.PI * 2;
    // Lug nut
    const lug = new THREE.CylinderGeometry(radius * 0.024, radius * 0.024, width * 0.07, 6).rotateZ(Math.PI / 2);
    lug.translate(faceX + side * 0.028, Math.sin(a) * radius * 0.115, Math.cos(a) * radius * 0.115);
    spokeGeos.push(lug);

    // Split-Y stem from hub
    const stemLen = radius * 0.20;
    const stem = new THREE.BoxGeometry(spokeThickX, stemLen, spokeWidth * 1.15);
    const stemMid = radius * 0.21;
    stem.translate(0, stemMid, 0);
    stem.rotateX(a);
    stem.translate(faceX - side * 0.008, 0, 0);
    spokeGeos.push(stem);

    // Two splayed Y arms reaching outer rim lip
    for (const branch of [-1, 1]) {
      const armLen = radius * 0.34;
      const arm = new THREE.BoxGeometry(spokeThickX * 0.9, armLen, spokeWidth * 0.85);
      arm.translate(0, armLen * 0.5, 0);
      arm.rotateX(branch * 0.38);
      arm.translate(0, radius * 0.29, branch * radius * 0.015);
      arm.rotateX(a);
      arm.translate(faceX, 0, 0);
      spokeGeos.push(arm);
    }
  }
  const alloy = new THREE.Mesh(mergeGeos(spokeGeos), alloyMat);

  // 3) Dark recessed brake rotor disc + painted caliper merged into ONE mesh via vertex colors
  const rotorX = side * width * 0.18;
  const rotorGeo = new THREE.CylinderGeometry(radius * 0.49, radius * 0.49, Math.max(0.03, width * 0.14), 16)
    .rotateZ(Math.PI / 2)
    .translate(rotorX, 0, 0);
  const rotorHat = new THREE.CylinderGeometry(radius * 0.22, radius * 0.24, Math.max(0.04, width * 0.22), 12)
    .rotateZ(Math.PI / 2)
    .translate(rotorX + side * width * 0.06, 0, 0);
  const caliperGeo = new THREE.BoxGeometry(width * 0.26, radius * 0.30, radius * 0.17)
    .rotateX(0.28)
    .translate(rotorX + side * width * 0.08, radius * 0.14, -radius * 0.30);
  const rotorCaliperMesh = new THREE.Mesh(
    mergeColoredGeos([
      { geo: rotorGeo, color: 0x3b434f },
      { geo: rotorHat, color: 0x1d232b },
      { geo: caliperGeo, color: caliperHex },
    ]),
    rotorCaliperMat
  );

  wg.add(tire, alloy, rotorCaliperMesh);
  return wg as unknown as THREE.Mesh;
}

function makeDestBoardTex(): THREE.CanvasTexture {
  const tex = canvasTex(512, 96, (g, w, h) => {
    g.fillStyle = '#0c141d';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffbf47';
    g.font = 'bold 31px "Microsoft YaHei", "PingFang SC", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('新工院 1号线 · 环校巴士', w * 0.5, h * 0.52);
  });
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeEvPlateTex(text: string): THREE.CanvasTexture {
  const tex = canvasTex(512, 128, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#eef7f1');
    gr.addColorStop(1, '#36ba76');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#124a2e';
    g.lineWidth = 8;
    g.strokeRect(5, 5, w - 10, h - 10);
    g.fillStyle = '#071b12';
    g.font = 'bold 62px "Microsoft YaHei", "PingFang SC", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, w * 0.5, h * 0.53);
  });
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function mkBox(w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
}

function mkCyl(rt: number, rb: number, h: number, segs: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rt, rb, h, segs);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
}

function flushBucket(parent: THREE.Object3D, geos: THREE.BufferGeometry[], mat: THREE.Material, cast = true) {
  if (!geos.length) return;
  const m = new THREE.Mesh(mergeGeos(geos), mat);
  m.castShadow = cast;
  m.receiveShadow = true;
  parent.add(m);
}

/** Build a sleek curved wheel-arch cladding arc centered at (wx, wy, wz) facing outward along X. */
function makeArchCladding(r: number, tube: number, wx: number, wy: number, wz: number): THREE.BufferGeometry {
  const arc = new THREE.TorusGeometry(r, tube, 6, 12, Math.PI * 1.04);
  arc.rotateY(Math.PI / 2);
  arc.rotateX(-0.02);
  arc.translate(wx, wy, wz);
  return arc;
}

/**
 * 4 streamlined campus vehicles upgraded with Hermite/Catmull-Rom cross-section lofted hulls,
 * metallic-flake GGX clearcoat varnish, 3-mesh split-Y wheels with rotors/calipers,
 * and shared feathered elliptical contact AO pads.
 */
export function buildCampusVehicle(
  kind: VehicleKind,
  shared: { hlMat: THREE.Material; tailMat: THREE.Material; tireMat: THREE.Material }
): BuiltCampusVehicle {
  const spec = VEHICLE_SPECS[kind];
  const g = new THREE.Group();
  g.rotation.order = 'YXZ';

  const glassMat = makeVehicleGlass();
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x1a2029, roughness: 0.46, metalness: 0.38, envMapIntensity: 0.40 });
  const alloyMat = new THREE.MeshStandardMaterial({ color: 0xd8e0ea, roughness: 0.20, metalness: 0.90, envMapIntensity: 0.95 });
  const rotorCaliperMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.34, metalness: 0.62 });
  const drlMat = new THREE.MeshBasicMaterial({ color: 0xe6f6ff });
  const amberMat = new THREE.MeshStandardMaterial({
    color: 0xea8b1a,
    emissive: new THREE.Color(0xff9c1c),
    emissiveIntensity: 0.85,
    roughness: 0.22,
    metalness: 0.15,
  });
  const tailGlowMat = new THREE.MeshStandardMaterial({
    color: 0xcc1f1a,
    emissive: new THREE.Color(0xff2a1e),
    emissiveIntensity: 1.35,
    roughness: 0.16,
    metalness: 0.15,
  });

  const wheels: THREE.Mesh[] = [];
  const pushWheels = (positions: Array<[number, number]>, r: number, w: number, caliperHex = 0xc2352c) => {
    positions.forEach(([wx, wz]) => {
      const wh = makeWheel(r, w, wx < 0 ? -1 : 1, shared.tireMat, alloyMat, rotorCaliperMat, caliperHex);
      wh.position.set(wx, r, wz);
      g.add(wh);
      wheels.push(wh);
    });
  };

  const trimGeos: THREE.BufferGeometry[] = [];
  const glassGeos: THREE.BufferGeometry[] = [];
  const alloyGeos: THREE.BufferGeometry[] = [];
  const hlGeos: THREE.BufferGeometry[] = [];
  const tailGeos: THREE.BufferGeometry[] = [];
  const drlGeos: THREE.BufferGeometry[] = [];
  const amberGeos: THREE.BufferGeometry[] = [];

  if (kind === 'ev-sedan') {
    const paint = makeVehicleClearcoat(0xcf1c1c, 0.08, 0.56, 0.055);
    const hull = buildSplineLoftHull(
      [
        { z: -2.32, yBot: 0.24, yBelt: 0.56, yTop: 0.66, wBot: 0.76, wBelt: 0.84, wTop: 0.72 },
        { z: -1.85, yBot: 0.22, yBelt: 0.76, yTop: 0.84, wBot: 0.90, wBelt: 0.95, wTop: 0.86 },
        { z: -1.12, yBot: 0.21, yBelt: 0.88, yTop: 0.93, wBot: 0.93, wBelt: 0.97, wTop: 0.88 },
        { z: 0.0,   yBot: 0.21, yBelt: 0.90, yTop: 0.94, wBot: 0.93, wBelt: 0.97, wTop: 0.89 },
        { z: 1.35,  yBot: 0.22, yBelt: 0.92, yTop: 0.98, wBot: 0.93, wBelt: 0.97, wTop: 0.86 },
        { z: 2.12,  yBot: 0.28, yBelt: 0.86, yTop: 0.95, wBot: 0.86, wBelt: 0.91, wTop: 0.80 },
        { z: 2.34,  yBot: 0.34, yBelt: 0.76, yTop: 0.85, wBot: 0.78, wBelt: 0.84, wTop: 0.72 },
      ],
      22
    );
    const bodyMesh = new THREE.Mesh(hull, paint);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    g.add(bodyMesh);

    const canopy = buildSplineLoftHull(
      [
        { z: -1.18, yBot: 0.90, yBelt: 0.94, yTop: 0.97, wBot: 0.80, wBelt: 0.78, wTop: 0.72 },
        { z: -0.45, yBot: 0.92, yBelt: 1.15, yTop: 1.36, wBot: 0.83, wBelt: 0.77, wTop: 0.66 },
        { z: 0.42,  yBot: 0.92, yBelt: 1.15, yTop: 1.36, wBot: 0.83, wBelt: 0.77, wTop: 0.65 },
        { z: 1.24,  yBot: 0.94, yBelt: 1.06, yTop: 1.12, wBot: 0.80, wBelt: 0.74, wTop: 0.64 },
        { z: 1.62,  yBot: 0.94, yBelt: 0.97, yTop: 0.99, wBot: 0.76, wBelt: 0.72, wTop: 0.66 },
      ],
      18
    );
    glassGeos.push(canopy);

    flushBucket(
      g,
      [
        mkBox(1.24, 0.04, 0.84, 0, 1.358, -0.02),
        mkBox(1.48, 0.04, 0.13, 0, 0.945, 2.20),
        mkBox(0.24, 0.10, 0.16, -0.98, 0.96, -0.72),
        mkBox(0.24, 0.10, 0.16, 0.98, 0.96, -0.72),
      ],
      paint,
      true
    );

    // Feathered elliptical contact AO shadow pad
    g.add(makeContactShadowPad(2.26, 4.98, 0.035));

    trimGeos.push(
      mkBox(1.86, 0.11, 3.84, 0, 0.25, 0.0),
      mkBox(1.52, 0.15, 0.10, 0, 0.34, 2.31),
      mkBox(0.05, 0.13, 0.08, -0.36, 0.33, 2.35),
      mkBox(0.05, 0.13, 0.08, 0.36, 0.33, 2.35),
      mkBox(1.36, 0.12, 0.06, 0, 0.34, -2.31),
      mkBox(1.68, 0.11, 0.05, 0, 0.79, 2.33),
      mkBox(0.52, 0.17, 0.04, 0, 0.56, 2.33)
    );
    drlGeos.push(mkBox(1.60, 0.048, 0.06, 0, 0.65, -2.29));
    hlGeos.push(mkBox(0.38, 0.08, 0.06, -0.60, 0.60, -2.29), mkBox(0.38, 0.08, 0.06, 0.60, 0.60, -2.29));
    tailGeos.push(
      mkBox(1.60, 0.055, 0.05, 0, 0.79, 2.355),
      mkBox(0.28, 0.036, 0.04, -0.62, 0.42, 2.35),
      mkBox(0.28, 0.036, 0.04, 0.62, 0.42, 2.35)
    );

    flushBucket(g, trimGeos, trimMat, true);
    flushBucket(g, glassGeos, glassMat, false);
    flushBucket(g, drlGeos, drlMat, false);
    flushBucket(g, hlGeos, shared.hlMat, false);
    flushBucket(g, tailGeos, tailGlowMat, false);

    const sedanPlateMat = new THREE.MeshBasicMaterial({
      map: makeEvPlateTex('新R·D02502'),
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const spR = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.13), sedanPlateMat);
    spR.position.set(0, 0.56, 2.36);
    const spF = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.13), sedanPlateMat);
    spF.position.set(0, 0.46, -2.32);
    spF.rotation.y = Math.PI;
    g.add(spR, spF);
    pushWheels([[-0.88, 1.38], [0.88, 1.38], [-0.88, -1.38], [0.88, -1.38]], 0.34, 0.25, 0xc82c22);
  } else if (kind === 'sport-suv') {
    const paint = makeVehicleClearcoat(0x1e4274, 0.10, 0.58, 0.055);
    const paintGeos: THREE.BufferGeometry[] = [];

    // Sculpted lower SUV body with flared fenders & chamfered nose/tail
    const hull = buildSplineLoftHull(
      [
        { z: -2.36, yBot: 0.32, yBelt: 0.74, yTop: 0.88, wBot: 0.84, wBelt: 0.94, wTop: 0.84 },
        { z: -1.96, yBot: 0.29, yBelt: 0.92, yTop: 1.02, wBot: 0.94, wBelt: 1.01, wTop: 0.91 },
        { z: -1.42, yBot: 0.29, yBelt: 1.01, yTop: 1.09, wBot: 1.00, wBelt: 1.05, wTop: 0.94 },
        { z: -0.92, yBot: 0.28, yBelt: 1.06, yTop: 1.12, wBot: 0.98, wBelt: 1.03, wTop: 0.95 },
        { z: 0.45,  yBot: 0.28, yBelt: 1.07, yTop: 1.13, wBot: 0.98, wBelt: 1.03, wTop: 0.95 },
        { z: 1.42,  yBot: 0.29, yBelt: 1.08, yTop: 1.14, wBot: 1.01, wBelt: 1.05, wTop: 0.95 },
        { z: 2.15,  yBot: 0.30, yBelt: 1.05, yTop: 1.12, wBot: 0.95, wBelt: 0.99, wTop: 0.89 },
        { z: 2.38,  yBot: 0.34, yBelt: 0.94, yTop: 1.04, wBot: 0.87, wBelt: 0.91, wTop: 0.81 },
      ],
      22
    );
    paintGeos.push(hull);

    // Sculpted hood power-dome creases + crisp roof cap perimeter (framed around panoramic sunroof!) + rear spoiler + shark-fin antenna + door handles + mirror shells
    paintGeos.push(
      mkBox(0.06, 0.03, 1.08, -0.38, 1.045, -1.58, 0.11, 0.06, 0),
      mkBox(0.06, 0.03, 1.08, 0.38, 1.045, -1.58, 0.11, -0.06, 0),
      // Roof cap with open center frame for panoramic glass sunroof inset
      mkBox(1.66, 0.07, 0.38, 0, 1.72, -0.18),
      mkBox(1.66, 0.07, 0.72, 0, 1.72, 1.72),
      mkBox(0.24, 0.07, 1.38, -0.71, 1.72, 0.70),
      mkBox(0.24, 0.07, 1.38, 0.71, 1.72, 0.70),
      // Rear roof overhang spoiler
      mkBox(1.56, 0.06, 0.30, 0, 1.71, 2.18, 0.10),
      // Shark-fin antenna
      mkBox(0.065, 0.12, 0.24, 0, 1.80, 1.78, -0.22),
      // Sculpted body-color door handles (4 doors)
      mkBox(0.04, 0.045, 0.20, -1.035, 0.99, -0.36),
      mkBox(0.04, 0.045, 0.20, 1.035, 0.99, -0.36),
      mkBox(0.04, 0.045, 0.20, -1.035, 1.00, 0.62),
      mkBox(0.04, 0.045, 0.20, 1.035, 1.00, 0.62),
      // Mirror housings
      mkBox(0.22, 0.11, 0.15, -1.08, 1.18, -0.78),
      mkBox(0.22, 0.11, 0.15, 1.08, 1.18, -0.78)
    );
    flushBucket(g, paintGeos, paint, true);

    // Curved tinted greenhouse canopy + panoramic sunroof inset
    const canopy = buildSplineLoftHull(
      [
        { z: -0.94, yBot: 1.08, yBelt: 1.14, yTop: 1.20, wBot: 0.91, wBelt: 0.87, wTop: 0.83 },
        { z: -0.28, yBot: 1.10, yBelt: 1.44, yTop: 1.70, wBot: 0.95, wBelt: 0.91, wTop: 0.83 },
        { z: 1.56,  yBot: 1.10, yBelt: 1.44, yTop: 1.70, wBot: 0.95, wBelt: 0.91, wTop: 0.83 },
        { z: 2.18,  yBot: 1.10, yBelt: 1.38, yTop: 1.62, wBot: 0.89, wBelt: 0.85, wTop: 0.79 },
      ],
      16
    );
    glassGeos.push(canopy);
    // Panoramic sunroof glossy glass inset framed cleanly inside roof rails
    glassGeos.push(mkBox(1.18, 0.04, 1.36, 0, 1.732, 0.70));

    // Flared wheel arch black cladding trims + lower rocker cladding + pillars + recessed front grille + mirror stalks
    for (const sx of [-1, 1]) {
      trimGeos.push(
        makeArchCladding(0.455, 0.048, sx * 0.99, 0.40, -1.42),
        makeArchCladding(0.455, 0.048, sx * 0.99, 0.40, 1.42),
        // Rocker cladding
        mkBox(0.11, 0.14, 1.98, sx * 0.99, 0.34, 0.0),
        // Mirror stalk
        mkBox(0.16, 0.04, 0.08, sx * 0.97, 1.13, -0.78),
        // Side window pillar mullions (A / B / C / D)
        mkBox(0.035, 0.62, 0.08, sx * 0.88, 1.41, -0.62, 0.62),
        mkBox(0.035, 0.58, 0.11, sx * 0.90, 1.40, 0.24, 0),
        mkBox(0.035, 0.58, 0.12, sx * 0.895, 1.40, 1.16, -0.10),
        mkBox(0.045, 0.55, 0.16, sx * 0.86, 1.38, 1.98, -0.34),
        // Recessed dual-projector headlamp housings
        mkBox(0.46, 0.13, 0.09, sx * 0.67, 0.81, -2.33),
        // Subtle lower air curtains
        mkBox(0.24, 0.22, 0.08, sx * 0.70, 0.49, -2.345)
      );
      // Mirror turn signal amber strip
      amberGeos.push(mkBox(0.18, 0.022, 0.03, sx * 1.10, 1.18, -0.855));
      // Brushed alloy rocker trim blade & roof rails with 3 mounting feet
      alloyGeos.push(
        mkBox(0.03, 0.045, 1.92, sx * 1.04, 0.34, 0.0),
        mkBox(0.06, 0.055, 2.28, sx * 0.76, 1.80, 0.62),
        mkBox(0.06, 0.065, 0.12, sx * 0.76, 1.76, -0.38),
        mkBox(0.06, 0.065, 0.12, sx * 0.76, 1.76, 0.62),
        mkBox(0.06, 0.065, 0.12, sx * 0.76, 1.76, 1.62),
        // Twin chrome exhaust tips under rear diffuser
        mkCyl(0.062, 0.062, 0.14, 12, sx * 0.58, 0.36, 2.38, Math.PI / 2)
      );
      // Exhaust dark inner recess
      trimGeos.push(mkCyl(0.046, 0.046, 0.15, 10, sx * 0.58, 0.36, 2.39, Math.PI / 2));
    }

    // Recessed front grille cavity + bumper lower intake + rear diffuser + full-width taillight bezel
    trimGeos.push(
      mkBox(1.94, 0.16, 4.44, 0, 0.34, 0),
      mkBox(1.06, 0.34, 0.09, 0, 0.71, -2.35),
      mkBox(1.16, 0.16, 0.09, 0, 0.44, -2.355),
      mkBox(1.54, 0.18, 0.10, 0, 0.36, 2.36),
      mkBox(1.78, 0.13, 0.07, 0, 1.00, 2.37),
      mkBox(0.52, 0.18, 0.05, 0, 0.62, 2.385),
      // Panoramic sunroof rubber seal border
      mkBox(1.24, 0.035, 0.05, 0, 1.74, 0.01),
      mkBox(1.24, 0.035, 0.05, 0, 1.74, 1.39)
    );

    // Metallic grille perimeter bezel + 3 horizontal slats + front/rear lower skid plates + badge disc
    alloyGeos.push(
      mkBox(1.10, 0.03, 0.08, 0, 0.88, -2.385),
      mkBox(1.10, 0.03, 0.08, 0, 0.54, -2.385),
      mkBox(0.035, 0.34, 0.08, -0.54, 0.71, -2.385),
      mkBox(0.035, 0.34, 0.08, 0.54, 0.71, -2.385),
      mkBox(1.04, 0.026, 0.06, 0, 0.79, -2.395),
      mkBox(1.04, 0.026, 0.06, 0, 0.71, -2.395),
      mkBox(1.04, 0.026, 0.06, 0, 0.63, -2.395),
      mkCyl(0.055, 0.055, 0.04, 12, 0, 0.71, -2.41, Math.PI / 2),
      // Lower brushed aluminum front & rear skid plates
      mkBox(1.12, 0.06, 0.28, 0, 0.31, -2.28, -0.26),
      mkBox(1.02, 0.06, 0.24, 0, 0.32, 2.29, 0.24)
    );

    // Dual-projector LED headlamps + DRL brow strips
    drlGeos.push(
      mkBox(0.46, 0.036, 0.05, -0.67, 0.89, -2.38),
      mkBox(0.46, 0.036, 0.05, 0.67, 0.89, -2.38),
      mkBox(0.96, 0.024, 0.04, 0, 0.89, -2.385)
    );
    hlGeos.push(
      mkCyl(0.042, 0.042, 0.06, 10, -0.77, 0.80, -2.375, Math.PI / 2),
      mkCyl(0.042, 0.042, 0.06, 10, -0.58, 0.80, -2.375, Math.PI / 2),
      mkCyl(0.042, 0.042, 0.06, 10, 0.58, 0.80, -2.375, Math.PI / 2),
      mkCyl(0.042, 0.042, 0.06, 10, 0.77, 0.80, -2.375, Math.PI / 2)
    );

    // Full-width 3D taillight bar + end clusters + high-mount stop lamp
    tailGeos.push(
      mkBox(1.68, 0.055, 0.06, 0, 1.00, 2.385),
      mkBox(0.28, 0.11, 0.08, -0.74, 1.00, 2.375),
      mkBox(0.28, 0.11, 0.08, 0.74, 1.00, 2.375),
      mkBox(0.46, 0.032, 0.04, 0, 1.71, 2.33)
    );

    g.add(makeContactShadowPad(2.42, 5.15, 0.035));
    flushBucket(g, trimGeos, trimMat, true);
    flushBucket(g, glassGeos, glassMat, false);
    flushBucket(g, alloyGeos, alloyMat, false);
    flushBucket(g, drlGeos, drlMat, false);
    flushBucket(g, hlGeos, shared.hlMat, false);
    flushBucket(g, amberGeos, amberMat, false);
    flushBucket(g, tailGeos, tailGlowMat, false);

    const suvPlateMat = new THREE.MeshBasicMaterial({
      map: makeEvPlateTex('新R·D02506'),
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const spR = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.13), suvPlateMat);
    spR.position.set(0, 0.62, 2.418);
    const spF = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.13), suvPlateMat);
    spF.position.set(0, 0.44, -2.422);
    spF.rotation.y = Math.PI;
    g.add(spR, spF);
    pushWheels([[-0.99, 1.42], [0.99, 1.42], [-0.99, -1.42], [0.99, -1.42]], 0.40, 0.30, 0xc83a2c);
  } else if (kind === 'campus-bus') {
    const bodyWhite = makeVehicleClearcoat(0xf3f6fa, 0.20, 0.18, 0.02);
    const liveryBlue = makeVehicleClearcoat(0x1662d6, 0.18, 0.30, 0.03);
    const whiteGeos: THREE.BufferGeometry[] = [];
    const blueGeos: THREE.BufferGeometry[] = [];

    // Sculpted modern electric coach hull (curved front nose & rear cap)
    const hull = buildSplineLoftHull(
      [
        { z: -5.20, yBot: 0.64, yBelt: 1.48, yTop: 2.94, wBot: 1.15, wBelt: 1.24, wTop: 1.12 },
        { z: -4.98, yBot: 0.56, yBelt: 1.56, yTop: 3.10, wBot: 1.24, wBelt: 1.28, wTop: 1.20 },
        { z: -4.45, yBot: 0.52, yBelt: 1.60, yTop: 3.18, wBot: 1.27, wBelt: 1.29, wTop: 1.24 },
        { z: 0.0,   yBot: 0.52, yBelt: 1.60, yTop: 3.18, wBot: 1.27, wBelt: 1.29, wTop: 1.24 },
        { z: 4.55,  yBot: 0.52, yBelt: 1.60, yTop: 3.18, wBot: 1.27, wBelt: 1.29, wTop: 1.24 },
        { z: 5.02,  yBot: 0.56, yBelt: 1.56, yTop: 3.10, wBot: 1.24, wBelt: 1.28, wTop: 1.20 },
        { z: 5.18,  yBot: 0.64, yBelt: 1.48, yTop: 2.96, wBot: 1.16, wBelt: 1.23, wTop: 1.14 },
      ],
      20
    );
    whiteGeos.push(hull);

    // Sculpted twin roof HVAC condenser shrouds
    const hvacFront = buildSplineLoftHull(
      [
        { z: -2.45, yBot: 3.16, yBelt: 3.30, yTop: 3.40, wBot: 0.80, wBelt: 0.78, wTop: 0.66 },
        { z: -1.95, yBot: 3.16, yBelt: 3.38, yTop: 3.48, wBot: 0.90, wBelt: 0.86, wTop: 0.76 },
        { z: 0.45,  yBot: 3.16, yBelt: 3.38, yTop: 3.48, wBot: 0.90, wBelt: 0.86, wTop: 0.76 },
        { z: 0.95,  yBot: 3.16, yBelt: 3.28, yTop: 3.38, wBot: 0.78, wBelt: 0.76, wTop: 0.64 },
      ],
      10
    );
    const hvacRear = buildSplineLoftHull(
      [
        { z: 1.85, yBot: 3.16, yBelt: 3.28, yTop: 3.36, wBot: 0.74, wBelt: 0.72, wTop: 0.60 },
        { z: 2.35, yBot: 3.16, yBelt: 3.34, yTop: 3.43, wBot: 0.84, wBelt: 0.80, wTop: 0.68 },
        { z: 3.55, yBot: 3.16, yBelt: 3.34, yTop: 3.43, wBot: 0.84, wBelt: 0.80, wTop: 0.68 },
        { z: 3.98, yBot: 3.16, yBelt: 3.26, yTop: 3.34, wBot: 0.72, wBelt: 0.70, wTop: 0.58 },
      ],
      8
    );
    whiteGeos.push(hvacFront, hvacRear);

    // Livery blue waist band, roof brow, lower bumper cheeks
    blueGeos.push(
      mkBox(2.61, 0.40, 9.75, 0, 1.24, 0),
      mkBox(2.48, 0.14, 9.55, 0, 3.11, 0),
      mkBox(2.34, 0.22, 0.24, 0, 1.22, -5.11),
      mkBox(2.34, 0.22, 0.24, 0, 1.22, 5.09)
    );

    // Curved tinted front windshield + rear upper glass + panoramic side glazing band (proud of nose hull!)
    const frontWindshield = buildSplineLoftHull(
      [
        { z: -5.225, yBot: 1.48, yBelt: 2.08, yTop: 2.74, wBot: 1.13, wBelt: 1.21, wTop: 1.10 },
        { z: -5.00,  yBot: 1.50, yBelt: 2.12, yTop: 2.78, wBot: 1.24, wBelt: 1.29, wTop: 1.20 },
      ],
      4
    );
    glassGeos.push(
      frontWindshield,
      mkBox(2.62, 1.06, 8.75, 0, 2.28, 0.04),
      mkBox(2.22, 1.00, 0.12, 0, 2.34, 5.14),
      // Glazed front & mid passenger doors on curbside flank (+X facing -Z forward)
      mkBox(0.08, 1.98, 0.88, 1.275, 1.66, -3.72),
      mkBox(0.08, 1.98, 0.96, 1.275, 1.66, 0.42)
    );

    // Silver belt trim strips, front badge bar, HVAC trim strips, door handrails
    alloyGeos.push(
      mkBox(2.63, 0.036, 9.76, 0, 1.45, 0),
      mkBox(2.63, 0.036, 9.76, 0, 1.03, 0),
      mkBox(1.52, 0.048, 0.07, 0, 1.18, -5.21),
      mkCyl(0.08, 0.08, 0.05, 12, 0, 1.18, -5.22, Math.PI / 2),
      // HVAC side vent trim bars
      mkBox(1.76, 0.03, 2.72, 0, 3.30, -0.75),
      mkBox(1.62, 0.03, 1.54, 0, 3.27, 2.95)
    );

    // Dark trim: lower skirt, wheel arches, window pillar mullions, door frames, luggage hatch seams, wipers, coach mirrors, HVAC vent grilles
    trimGeos.push(
      mkBox(2.54, 0.24, 9.78, 0, 0.64, 0),
      // Front bumper grille slot + foglamp recesses + wipers + mirror arms & heads
      mkBox(1.48, 0.18, 0.08, 0, 0.86, -5.19),
      mkBox(0.32, 0.14, 0.08, -0.96, 0.72, -5.18),
      mkBox(0.32, 0.14, 0.08, 0.96, 0.72, -5.18),
      mkBox(0.035, 0.035, 0.86, -0.44, 1.54, -5.21, 0, 0, -0.14),
      mkBox(0.035, 0.035, 0.86, 0.44, 1.54, -5.21, 0, 0, -0.14),
      mkBox(0.76, 0.03, 0.03, -0.42, 1.66, -5.225, 0, 0, 0.18),
      mkBox(0.76, 0.03, 0.03, 0.42, 1.66, -5.225, 0, 0, 0.18),
      // HVAC recessed dark vent grilles on top
      mkBox(1.26, 0.04, 1.95, 0, 3.475, -0.75),
      mkBox(1.12, 0.04, 1.08, 0, 3.425, 2.95),
      // Rear engine louver grille + tail-lamp cluster housings + bumper
      mkBox(1.86, 0.34, 0.06, 0, 0.92, 5.18),
      mkBox(0.32, 0.56, 0.07, -1.02, 1.18, 5.16),
      mkBox(0.32, 0.56, 0.07, 1.02, 1.18, 5.16),
      mkBox(2.44, 0.18, 0.10, 0, 0.62, 5.16)
    );

    // Side window vertical pillar mullions + luggage hatch seams + amber side markers + wheel arch trims
    const pillarZs = [-4.22, -2.88, -1.46, -0.08, 1.32, 2.74, 4.18];
    for (const sx of [-1, 1]) {
      for (const pz of pillarZs) {
        trimGeos.push(mkBox(0.04, 1.08, 0.095, sx * 1.312, 2.28, pz));
      }
      // Wheel arch cladding trims
      trimGeos.push(
        makeArchCladding(0.545, 0.055, sx * 1.255, 0.48, -2.65),
        makeArchCladding(0.545, 0.055, sx * 1.255, 0.48, 2.75)
      );
      // Sturdy cantilevered twin-arm coach side mirrors with bracing strut, mounting flange & convex spotter mirror
      trimGeos.push(
        mkBox(0.055, 0.14, 0.08, sx * 1.24, 2.38, -4.90),
        mkBox(0.055, 0.14, 0.08, sx * 1.24, 2.02, -4.94),
        mkBox(0.28, 0.058, 0.058, sx * 1.35, 2.38, -4.92),
        mkBox(0.28, 0.058, 0.058, sx * 1.35, 2.02, -4.96),
        mkBox(0.042, 0.42, 0.042, sx * 1.39, 2.20, -4.94, 0.08, 0, sx * 0.28),
        mkBox(0.15, 0.44, 0.23, sx * 1.48, 2.24, -4.94),
        mkBox(0.12, 0.13, 0.17, sx * 1.48, 1.94, -4.95)
      );
      alloyGeos.push(
        mkBox(0.16, 0.025, 0.24, sx * 1.48, 2.46, -4.94),
        mkBox(0.16, 0.025, 0.24, sx * 1.48, 2.02, -4.94)
      );
      // 3 underfloor luggage hatch seam lines + chrome latch handles between axles
      for (const hz of [-1.72, -0.58, 0.56, 1.70]) {
        trimGeos.push(mkBox(0.025, 0.46, 0.025, sx * 1.288, 0.86, hz));
      }
      trimGeos.push(mkBox(0.025, 0.025, 3.44, sx * 1.288, 1.08, -0.01));
      for (const lz of [-1.15, -0.01, 1.13]) {
        alloyGeos.push(mkBox(0.03, 0.04, 0.14, sx * 1.292, 0.72, lz));
      }
      // Amber side marker lamps spaced along lower skirt
      for (const mz of [-4.25, -1.85, 0.25, 2.10, 4.15]) {
        amberGeos.push(mkBox(0.04, 0.055, 0.14, sx * 1.288, 0.68, mz));
      }
    }
    // Passenger door vertical center splits & frames (+X curbside)
    trimGeos.push(
      mkBox(0.09, 2.02, 0.045, 1.282, 1.66, -3.72),
      mkBox(0.09, 2.02, 0.055, 1.282, 1.66, -4.16),
      mkBox(0.09, 2.02, 0.055, 1.282, 1.66, -3.28),
      mkBox(0.09, 2.02, 0.045, 1.282, 1.66, 0.42),
      mkBox(0.09, 2.02, 0.055, 1.282, 1.66, -0.06),
      mkBox(0.09, 2.02, 0.055, 1.282, 1.66, 0.90)
    );

    // Front headlamps + lower foglamps + rear 3D tail-lamp clusters + high brake light
    hlGeos.push(
      mkBox(0.46, 0.14, 0.08, -0.94, 0.96, -5.19),
      mkBox(0.46, 0.14, 0.08, 0.94, 0.96, -5.19)
    );
    drlGeos.push(
      mkCyl(0.052, 0.052, 0.05, 10, -0.96, 0.72, -5.215, Math.PI / 2),
      mkCyl(0.052, 0.052, 0.05, 10, 0.96, 0.72, -5.215, Math.PI / 2)
    );
    tailGeos.push(
      mkBox(0.22, 0.34, 0.06, -1.02, 1.24, 5.195),
      mkBox(0.22, 0.34, 0.06, 1.02, 1.24, 5.195),
      mkBox(0.62, 0.048, 0.05, 0, 2.98, 5.16)
    );
    amberGeos.push(
      mkBox(0.22, 0.09, 0.06, -1.02, 1.00, 5.195),
      mkBox(0.22, 0.09, 0.06, 1.02, 1.00, 5.195)
    );

    g.add(makeContactShadowPad(3.05, 10.75, 0.035));
    flushBucket(g, whiteGeos, bodyWhite, true);
    flushBucket(g, blueGeos, liveryBlue, true);
    flushBucket(g, trimGeos, trimMat, true);
    flushBucket(g, glassGeos, glassMat, false);
    flushBucket(g, alloyGeos, alloyMat, false);
    flushBucket(g, hlGeos, shared.hlMat, false);
    flushBucket(g, drlGeos, drlMat, false);
    flushBucket(g, amberGeos, amberMat, false);
    flushBucket(g, tailGeos, tailGlowMat, false);

    const busPlateMat = new THREE.MeshBasicMaterial({
      map: makeEvPlateTex('新R·02502D'),
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const bpR = new THREE.Mesh(new THREE.PlaneGeometry(1.04, 0.28), busPlateMat);
    bpR.position.set(0, 0.92, 5.22);
    const bpF = new THREE.Mesh(new THREE.PlaneGeometry(1.04, 0.28), busPlateMat);
    bpF.position.set(0, 0.88, -5.24);
    bpF.rotation.y = Math.PI;
    g.add(bpR, bpF);

    const destMat = new THREE.MeshBasicMaterial({ map: makeDestBoardTex() });
    const destF = new THREE.Mesh(new THREE.PlaneGeometry(1.92, 0.36), destMat);
    destF.position.set(0, 2.86, -5.228);
    destF.rotation.y = Math.PI;
    const destR = new THREE.Mesh(new THREE.PlaneGeometry(1.92, 0.34), destMat);
    destR.position.set(0, 2.86, 5.205);
    g.add(destF, destR);
    pushWheels([[-1.26, 2.75], [1.26, 2.75], [-1.26, -2.65], [1.26, -2.65]], 0.48, 0.42, 0xc2352c);
  } else {
    const emerald = makeVehicleClearcoat(0x269e7a, 0.18, 0.28, 0.028);
    const cream = makeVehicleClearcoat(0xf3f6fa, 0.20, 0.16, 0.0);
    const seatTan = new THREE.MeshStandardMaterial({ color: 0xb97b4c, roughness: 0.68, envMapIntensity: 0.28 });
    const seatInsertMat = new THREE.MeshStandardMaterial({ color: 0x7b4c2e, roughness: 0.78, envMapIntensity: 0.20 });
    const seatGeos: THREE.BufferGeometry[] = [];
    const seatInsertGeos: THREE.BufferGeometry[] = [];
    const emeraldGeos: THREE.BufferGeometry[] = [];
    const creamGeos: THREE.BufferGeometry[] = [];

    // Curved sculpted front cowl + rear body shell
    const frontCowl = buildSplineLoftHull(
      [
        { z: -2.24, yBot: 0.38, yBelt: 0.70, yTop: 0.86, wBot: 0.68, wBelt: 0.76, wTop: 0.66 },
        { z: -1.92, yBot: 0.36, yBelt: 0.82, yTop: 0.96, wBot: 0.80, wBelt: 0.84, wTop: 0.76 },
        { z: -1.48, yBot: 0.36, yBelt: 0.86, yTop: 1.00, wBot: 0.84, wBelt: 0.86, wTop: 0.80 },
        { z: -1.20, yBot: 0.36, yBelt: 0.82, yTop: 0.94, wBot: 0.84, wBelt: 0.86, wTop: 0.78 },
      ],
      10
    );
    const rearCowl = buildSplineLoftHull(
      [
        { z: 1.66, yBot: 0.38, yBelt: 0.76, yTop: 0.92, wBot: 0.82, wBelt: 0.84, wTop: 0.78 },
        { z: 2.02, yBot: 0.38, yBelt: 0.78, yTop: 0.90, wBot: 0.80, wBelt: 0.82, wTop: 0.74 },
        { z: 2.22, yBot: 0.42, yBelt: 0.68, yTop: 0.78, wBot: 0.70, wBelt: 0.72, wTop: 0.64 },
      ],
      8
    );
    emeraldGeos.push(frontCowl, rearCowl);

    // Curved sculpted fiberglass roof canopy + slight longitudinal ribs
    const roofCanopy = buildSplineLoftHull(
      [
        { z: -1.62, yBot: 2.08, yBelt: 2.13, yTop: 2.16, wBot: 0.80, wBelt: 0.78, wTop: 0.70 },
        { z: -1.18, yBot: 2.13, yBelt: 2.19, yTop: 2.23, wBot: 0.88, wBelt: 0.86, wTop: 0.78 },
        { z: 1.48,  yBot: 2.13, yBelt: 2.19, yTop: 2.23, wBot: 0.88, wBelt: 0.86, wTop: 0.78 },
        { z: 1.96,  yBot: 2.08, yBelt: 2.13, yTop: 2.16, wBot: 0.80, wBelt: 0.78, wTop: 0.68 },
      ],
      10
    );
    creamGeos.push(roofCanopy);
    emeraldGeos.push(mkBox(1.56, 0.055, 0.16, 0, 2.155, -1.52, -0.14));

    // Brushed alloy front fascia header, windshield frame, pillars, handrails & side safety armrests
    alloyGeos.push(
      mkBox(1.62, 0.048, 0.10, 0, 2.10, -1.62),
      // Windshield side frame trims
      mkCyl(0.028, 0.028, 1.18, 8, -0.78, 1.54, -1.36, -0.12),
      mkCyl(0.028, 0.028, 1.18, 8, 0.78, 1.54, -1.36, -0.12),
      // Recessed chrome front grille perimeter & 5 vertical chrome bars
      mkBox(0.76, 0.025, 0.06, 0, 0.84, -2.255),
      mkBox(0.76, 0.025, 0.06, 0, 0.54, -2.255),
      mkBox(0.028, 0.30, 0.06, -0.37, 0.69, -2.255),
      mkBox(0.028, 0.30, 0.06, 0.37, 0.69, -2.255),
      // Round headlamp chrome bezels
      new THREE.TorusGeometry(0.115, 0.02, 6, 14).translate(-0.56, 0.74, -2.255),
      new THREE.TorusGeometry(0.115, 0.02, 6, 14).translate(0.56, 0.74, -2.255),
      // Brake & accelerator pedals in footwell
      mkBox(0.09, 0.025, 0.12, -0.30, 0.49, -1.18, 0.65),
      mkBox(0.06, 0.025, 0.14, -0.16, 0.48, -1.19, 0.62)
    );
    for (let gi = -2; gi <= 2; gi++) {
      alloyGeos.push(mkBox(0.02, 0.28, 0.04, gi * 0.13, 0.69, -2.268));
    }
    for (const px of [-0.78, 0.78]) {
      // B/C/D brushed alloy tubular pillars with base flanges
      for (const pz of [-0.14, 0.88, 1.72]) {
        alloyGeos.push(
          mkCyl(0.028, 0.032, 1.24, 8, px, 1.54, pz),
          mkCyl(0.055, 0.055, 0.04, 8, px, 0.94, pz)
        );
      }
      // Overhead grab rails
      alloyGeos.push(mkCyl(0.022, 0.022, 2.95, 8, px * 0.94, 2.02, 0.24, Math.PI / 2));
      // Side bench safety armrests / tubular loops next to each seat row
      for (const rz of [-0.72, 0.30, 1.24]) {
        alloyGeos.push(
          mkCyl(0.02, 0.02, 0.44, 6, px, 0.96, rz, Math.PI / 2),
          mkCyl(0.018, 0.018, 0.22, 6, px, 0.85, rz - 0.18),
          mkCyl(0.018, 0.018, 0.22, 6, px, 0.85, rz + 0.18)
        );
      }
    }

    // 2-tone quilted tan leather benches with rounded upholstery bolsters & contoured headrests
    for (const rz of [-0.72, 0.30, 1.24]) {
      // Plush seat base & angled backrest core
      seatGeos.push(
        mkBox(1.44, 0.13, 0.44, 0, 0.76, rz),
        mkBox(1.44, 0.34, 0.12, 0, 0.99, rz + 0.22, -0.10),
        // Rounded thigh-roll cushion along front seat edge & plush rear roll along backrest top
        mkCyl(0.068, 0.068, 1.44, 10, 0, 0.765, rz - 0.21, 0, 0, Math.PI / 2),
        mkCyl(0.062, 0.062, 1.44, 10, 0, 1.155, rz + 0.235, 0, 0, Math.PI / 2),
        // Molded rear-facing tan upholstery side cheeks so benches read plush from every angle
        mkCyl(0.06, 0.06, 0.42, 8, -0.71, 0.765, rz, Math.PI / 2),
        mkCyl(0.06, 0.06, 0.42, 8, 0.71, 0.765, rz, Math.PI / 2),
        mkCyl(0.056, 0.056, 0.36, 8, -0.71, 0.99, rz + 0.22, -0.10),
        mkCyl(0.056, 0.056, 0.36, 8, 0.71, 0.99, rz + 0.22, -0.10)
      );
      // Darker quilted center cushions, backrests & rounded lumbar pads (3-panel ribbing!)
      for (const qx of [-0.44, 0, 0.44]) {
        seatInsertGeos.push(
          mkBox(0.36, 0.038, 0.38, qx, 0.835, rz - 0.01),
          mkBox(0.36, 0.26, 0.038, qx, 0.985, rz + 0.16, -0.10),
          mkCyl(0.028, 0.028, 0.36, 8, qx, 0.89, rz + 0.145, 0, 0, Math.PI / 2)
        );
      }
      // Sculpted rounded headrests on dual chrome posts
      for (const hx of [-0.48, 0, 0.48]) {
        alloyGeos.push(
          mkCyl(0.011, 0.011, 0.14, 6, hx - 0.055, 1.22, rz + 0.24),
          mkCyl(0.011, 0.011, 0.14, 6, hx + 0.055, 1.22, rz + 0.24)
        );
        seatGeos.push(
          mkBox(0.24, 0.11, 0.085, hx, 1.30, rz + 0.245, -0.10),
          mkCyl(0.044, 0.044, 0.24, 8, hx, 1.355, rz + 0.25, 0, 0, Math.PI / 2),
          mkCyl(0.042, 0.042, 0.24, 8, hx, 1.245, rz + 0.24, 0, 0, Math.PI / 2)
        );
      }
    }

    // Chassis, running boards, rear bumper, dashboard console, steering column, wiper, front grille backing
    trimGeos.push(
      mkBox(1.66, 0.18, 4.38, 0, 0.42, 0),
      // Side anti-slip step running boards
      mkBox(0.18, 0.06, 2.72, -0.88, 0.40, 0.18),
      mkBox(0.18, 0.06, 2.72, 0.88, 0.40, 0.18),
      // Front grille dark cavity
      mkBox(0.72, 0.27, 0.05, 0, 0.69, -2.245),
      // Front dashboard console + gauge hood
      mkBox(1.44, 0.20, 0.34, 0, 0.94, -1.26),
      mkBox(0.46, 0.10, 0.24, -0.36, 1.05, -1.26),
      // Rear dark bumper bar
      mkBox(1.68, 0.12, 0.12, 0, 0.46, 2.22),
      // Tilted steering column + steering wheel + spokes
      mkCyl(0.028, 0.032, 0.34, 8, -0.38, 1.04, -1.16, 0.92),
      new THREE.TorusGeometry(0.165, 0.022, 6, 14).rotateX(Math.PI * 0.30).translate(-0.38, 1.12, -1.04),
      mkBox(0.30, 0.02, 0.02, -0.38, 1.12, -1.04, Math.PI * 0.30),
      // Windshield wiper arm & blade
      mkBox(0.022, 0.46, 0.02, -0.10, 1.24, -1.42, -0.12, 0, -0.36)
    );

    // Slanted windshield glass
    glassGeos.push(mkBox(1.52, 0.96, 0.05, 0, 1.54, -1.36, -0.12));

    // Round LED headlamps, amber corner indicators, rear tail lamps
    hlGeos.push(
      mkCyl(0.095, 0.095, 0.05, 12, -0.56, 0.74, -2.262, Math.PI / 2),
      mkCyl(0.095, 0.095, 0.05, 12, 0.56, 0.74, -2.262, Math.PI / 2)
    );
    amberGeos.push(
      mkBox(0.12, 0.055, 0.05, -0.66, 0.59, -2.25),
      mkBox(0.12, 0.055, 0.05, 0.66, 0.59, -2.25)
    );
    tailGeos.push(
      mkBox(0.28, 0.10, 0.06, -0.58, 0.72, 2.215),
      mkBox(0.28, 0.10, 0.06, 0.58, 0.72, 2.215)
    );

    g.add(makeContactShadowPad(2.12, 4.78, 0.035));
    flushBucket(g, emeraldGeos, emerald, true);
    flushBucket(g, creamGeos, cream, true);
    flushBucket(g, seatGeos, seatTan, false);
    flushBucket(g, seatInsertGeos, seatInsertMat, false);
    flushBucket(g, trimGeos, trimMat, true);
    const clearWindshieldMat = new THREE.MeshPhysicalMaterial({
      color: 0xc2def2,
      roughness: 0.04,
      metalness: 0.10,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      transparent: true,
      opacity: 0.30,
      depthWrite: false,
      envMapIntensity: 1.35,
    });
    flushBucket(g, glassGeos, clearWindshieldMat, false);
    flushBucket(g, alloyGeos, alloyMat, false);
    flushBucket(g, hlGeos, shared.hlMat, false);
    flushBucket(g, amberGeos, amberMat, false);
    flushBucket(g, tailGeos, tailGlowMat, false);
    pushWheels([[-0.84, 1.46], [0.84, 1.46], [-0.84, -1.48], [0.84, -1.48]], 0.28, 0.22, 0x269e7a);
  }

  return { group: g, wheels, spec };
}
