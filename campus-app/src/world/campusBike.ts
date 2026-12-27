import * as THREE from 'three';
import { makeVehicleClearcoat } from '../engine/vehicleFinish';
import { mergeGeos } from './buildings';
import type { CampusContext } from './types';

export interface CampusBikeApi {
  playerBike: THREE.Group;
  updatePlayerBike: (visible: boolean, x: number, y: number, z: number, yaw: number, steer: number, speed: number, dt: number) => void;
  updateTraffic: (dt: number, t: number, camPos?: { x: number; z: number }) => void;
  setVisible: (visible: boolean) => void;
  getPedalPhase: () => number;
  getPlayerBikeY: () => number;
  getBikeLean: () => number;
}

interface BikeRig {
  group: THREE.Group;
  wheelF: THREE.Mesh;
  wheelR: THREE.Mesh;
  fork: THREE.Group;
  crank: THREE.Group;
  shadow: THREE.Mesh;
}

const FRAME_COLORS = [0x2460b8, 0xc93e3e, 0x2f9e6f, 0xe09f2a, 0x45566e, 0x7c4dad];

const _upAxis = new THREE.Vector3(0, 1, 0);

function tubeGeo(p0: [number, number, number], p1: [number, number, number], r: number, seg = 7): THREE.BufferGeometry {
  return taperedTubeGeo(p0, p1, r, r, seg);
}

function taperedTubeGeo(
  p0: [number, number, number],
  p1: [number, number, number],
  r0: number,
  r1: number,
  seg = 7
): THREE.BufferGeometry {
  const a = new THREE.Vector3(...p0);
  const b = new THREE.Vector3(...p1);
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = Math.max(1e-4, dir.length());
  // Cylinder top (+Y) has radius r1, bottom (-Y) has radius r0
  const g = new THREE.CylinderGeometry(r1, r0, len, seg);
  const q = new THREE.Quaternion().setFromUnitVectors(_upAxis, dir.normalize());
  const m = new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
  g.applyMatrix4(m);
  return g;
}

function curvedTubeGeo(pts: Array<[number, number, number]>, r: number, tubSeg = 14, radSeg = 6): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
  return new THREE.TubeGeometry(curve, tubSeg, r, radSeg, false);
}

/**
 * Curved U-profile mudguard fender shell wrapping tightly around a wheel centered at (0, cy, cz).
 * Angle convention around X axis: a=0 is +Z (rear), a=PI/2 is +Y (top), a=PI is -Z (front).
 */
function buildFenderGeo(
  cy: number,
  cz: number,
  radius: number,
  halfWidth: number,
  archDrop: number,
  thickness: number,
  aStart: number,
  aEnd: number,
  arcSegs = 16
): THREE.BufferGeometry {
  const profN = 5; // 5 points across the arch width
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  // Two concentric sheets (outer + inner) + end/side stitching for solid thickness
  for (let layer = 0; layer < 2; layer++) {
    const rOff = layer === 0 ? 0 : -thickness;
    for (let i = 0; i <= arcSegs; i++) {
      const t = i / arcSegs;
      const a = aStart + (aEnd - aStart) * t;
      const sa = Math.sin(a);
      const ca = Math.cos(a);
      for (let k = 0; k < profN; k++) {
        const s = (k / (profN - 1)) * 2 - 1; // -1 .. +1
        const x = s * halfWidth;
        const rLocal = radius - archDrop * s * s + rOff;
        pos.push(x, cy + rLocal * sa, cz + rLocal * ca);
        uv.push(k / (profN - 1), t);
      }
    }
  }

  const layerVerts = (arcSegs + 1) * profN;
  // Outer surface (facing radially outward: +k=+X, +i=-Z -> (+k)x(+i)=+Y outward)
  for (let i = 0; i < arcSegs; i++) {
    for (let k = 0; k < profN - 1; k++) {
      const a = i * profN + k;
      const b = a + 1;
      const c = a + profN + 1;
      const d = a + profN;
      idx.push(a, b, c, a, c, d);
    }
  }
  // Inner surface (reversed winding)
  for (let i = 0; i < arcSegs; i++) {
    for (let k = 0; k < profN - 1; k++) {
      const a = layerVerts + i * profN + k;
      const b = a + 1;
      const c = a + profN + 1;
      const d = a + profN;
      idx.push(a, d, c, a, c, b);
    }
  }
  // Side lip skirts
  for (let i = 0; i < arcSegs; i++) {
    const oL0 = i * profN;
    const oL1 = oL0 + profN;
    const iL0 = layerVerts + oL0;
    const iL1 = layerVerts + oL1;
    idx.push(oL0, oL1, iL1, oL0, iL1, iL0);

    const oR0 = i * profN + (profN - 1);
    const oR1 = oR0 + profN;
    const iR0 = layerVerts + oR0;
    const iR1 = layerVerts + oR1;
    idx.push(oR0, iR0, iR1, oR0, iR1, oR1);
  }
  // Start & end caps
  for (let k = 0; k < profN - 1; k++) {
    const o0 = k;
    const o1 = k + 1;
    const i0 = layerVerts + k;
    const i1 = layerVerts + k + 1;
    idx.push(o0, o1, i1, o0, i1, i0);

    const base = arcSegs * profN;
    idx.push(base + o0, base + i1, base + o1, base + o0, base + i0, base + i1);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Contoured ergonomic commuter saddle lofted along Z (nose at z=-0.125 -> wide rear tail at z=+0.125). */
function buildSculptedSaddleGeo(cy = 0.98, cz = 0.19): THREE.BufferGeometry {
  // Stations: [zOffset, halfWidth, topY, botY]
  const stations: Array<[number, number, number, number]> = [
    [-0.128, 0.018, 0.022, 0.002],
    [-0.095, 0.024, 0.024, -0.006],
    [-0.048, 0.032, 0.022, -0.014],
    [0.005, 0.046, 0.021, -0.018],
    [0.058, 0.068, 0.025, -0.019],
    [0.098, 0.078, 0.031, -0.016],
    [0.124, 0.064, 0.033, -0.006],
    [0.136, 0.036, 0.028, 0.006],
  ];
  const ringN = 10;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  for (let i = 0; i < stations.length; i++) {
    const [dz, hw, top, bot] = stations[i];
    const mid = (top + bot) * 0.5;
    const ry = Math.max(0.006, (top - bot) * 0.5);
    const v = i / (stations.length - 1);
    for (let k = 0; k < ringN; k++) {
      const a = (k / ringN) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      // Slight central ergonomic relief groove on top cushion rear
      const groove = sa > 0.55 && dz > -0.03 ? -0.004 * Math.pow(sa - 0.55, 1.5) * (1 - Math.abs(ca)) : 0;
      const x = ca * hw;
      const y = mid + sa * ry * (sa > 0 ? 1.0 : 0.85) + groove;
      pos.push(x, cy + y, cz + dz);
      uv.push(k / ringN, v);
    }
  }
  for (let i = 0; i < stations.length - 1; i++) {
    for (let k = 0; k < ringN; k++) {
      const kn = (k + 1) % ringN;
      const a = i * ringN + k;
      const b = i * ringN + kn;
      const c = (i + 1) * ringN + kn;
      const d = (i + 1) * ringN + k;
      idx.push(a, b, c, a, c, d);
    }
  }
  // Front & rear caps
  const fCap = pos.length / 3;
  pos.push(0, cy + 0.012, cz - 0.136);
  uv.push(0.5, 0);
  for (let k = 0; k < ringN; k++) idx.push(fCap, (k + 1) % ringN, k);

  const rCap = pos.length / 3;
  const rBase = (stations.length - 1) * ringN;
  pos.push(0, cy + 0.019, cz + 0.142);
  uv.push(0.5, 1);
  for (let k = 0; k < ringN; k++) idx.push(rCap, rBase + k, rBase + ((k + 1) % ringN));

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Merge geometries preserving vertex color channel for multi-color cyclist meshes. */
function mergeColoredGeos(parts: Array<{ geo: THREE.BufferGeometry; color: number }>): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const tmpColor = new THREE.Color();
  let vo = 0;

  for (const part of parts) {
    const g = part.geo;
    tmpColor.setHex(part.color);
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const u = g.attributes.uv;
    const ix = g.index;
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nor.push(n ? n.getX(i) : 0, n ? n.getY(i) : 1, n ? n.getZ(i) : 0);
      uv.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0);
      col.push(tmpColor.r, tmpColor.g, tmpColor.b);
    }
    if (ix) {
      for (let j = 0; j < ix.count; j++) idx.push(ix.getX(j) + vo);
    } else {
      for (let j = 0; j < p.count; j++) idx.push(j + vo);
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

/** Shared radial-gradient feathered elliptical ground AO shadow texture. */
function makeBikeShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 60);
  grad.addColorStop(0.0, 'rgba(6, 10, 18, 0.72)');
  grad.addColorStop(0.36, 'rgba(6, 10, 18, 0.42)');
  grad.addColorStop(0.72, 'rgba(6, 10, 18, 0.14)');
  grad.addColorStop(1.0, 'rgba(6, 10, 18, 0.0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ── Shared wheel geometries (outer tire radius 0.32 + 0.026 = 0.346, matches ground offset +0.026) ──
const sharedTireGeo = (() => {
  const t = new THREE.TorusGeometry(0.32, 0.026, 8, 24);
  t.rotateY(Math.PI / 2);
  return t;
})();

const sharedRimGeo = (() => {
  const parts: THREE.BufferGeometry[] = [];
  // Deep-section alloy rim via lathe profile rotated around X
  const rimProfile = [
    new THREE.Vector2(0.276, -0.011),
    new THREE.Vector2(0.285, -0.014),
    new THREE.Vector2(0.301, -0.013),
    new THREE.Vector2(0.301, 0.013),
    new THREE.Vector2(0.285, 0.014),
    new THREE.Vector2(0.276, 0.011),
    new THREE.Vector2(0.276, -0.011),
  ];
  const rim = new THREE.LatheGeometry(rimProfile, 22);
  rim.rotateZ(Math.PI / 2);
  parts.push(rim);

  // Machined hub shell + left/right flanges + axle caps
  parts.push(new THREE.CylinderGeometry(0.018, 0.018, 0.096, 10).rotateZ(Math.PI / 2));
  parts.push(new THREE.CylinderGeometry(0.032, 0.032, 0.010, 12).rotateZ(Math.PI / 2).translate(-0.028, 0, 0));
  parts.push(new THREE.CylinderGeometry(0.032, 0.032, 0.010, 12).rotateZ(Math.PI / 2).translate(0.028, 0, 0));
  parts.push(new THREE.CylinderGeometry(0.010, 0.010, 0.122, 8).rotateZ(Math.PI / 2));

  // 12 crisp fine braced spokes alternating left/right hub flanges
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const cross = i % 2 === 0 ? 0.22 : -0.22;
    const side = i % 2 === 0 ? -0.028 : 0.028;
    const p0: [number, number, number] = [side, Math.sin(a + cross) * 0.029, Math.cos(a + cross) * 0.029];
    const p1: [number, number, number] = [0, Math.sin(a) * 0.280, Math.cos(a) * 0.280];
    parts.push(tubeGeo(p0, p1, 0.0023, 4));
  }

  // Disc brake rotor on left side (x = -0.044)
  const rotorOuter = new THREE.TorusGeometry(0.068, 0.0055, 4, 16);
  rotorOuter.rotateY(Math.PI / 2);
  rotorOuter.scale(0.35, 1, 1);
  rotorOuter.translate(-0.044, 0, 0);
  parts.push(rotorOuter);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const arm = tubeGeo(
      [-0.044, Math.sin(a) * 0.018, Math.cos(a) * 0.018],
      [-0.044, Math.sin(a + 0.35) * 0.066, Math.cos(a + 0.35) * 0.066],
      0.0038,
      4
    );
    parts.push(arm);
  }
  return mergeGeos(parts);
})();

const sharedSpokeReflGeo = mergeGeos([
  new THREE.BoxGeometry(0.008, 0.060, 0.020).translate(0, 0.21, 0),
  new THREE.BoxGeometry(0.008, 0.060, 0.020).translate(0, -0.21, 0),
]);

// ── Shared diamond commuter frame + rear curved mudguard fender (clearcoat painted) ──
const sharedFrameGeo = mergeGeos([
  // Head tube + flared top/bottom headset cups
  tubeGeo([0, 0.65, -0.34], [0, 0.85, -0.40], 0.022, 10),
  tubeGeo([0, 0.825, -0.392], [0, 0.852, -0.401], 0.026, 10),
  tubeGeo([0, 0.648, -0.339], [0, 0.675, -0.347], 0.026, 10),
  // Top tube, slightly tapered down tube, seat tube, BB shell
  taperedTubeGeo([0, 0.785, -0.378], [0, 0.72, 0.145], 0.017, 0.016, 8),
  taperedTubeGeo([0, 0.675, -0.348], [0, 0.305, 0.018], 0.021, 0.019, 8),
  tubeGeo([0, 0.30, 0.02], [0, 0.79, 0.16], 0.0185, 8),
  new THREE.CylinderGeometry(0.028, 0.028, 0.074, 10).rotateZ(Math.PI / 2).translate(0, 0.30, 0.02),
  // Twin tapered chainstays & twin tapered seatstays + dropout plates
  taperedTubeGeo([-0.026, 0.30, 0.02], [-0.056, 0.32, 0.52], 0.0125, 0.009, 6),
  taperedTubeGeo([0.026, 0.30, 0.02], [0.056, 0.32, 0.52], 0.0125, 0.009, 6),
  taperedTubeGeo([-0.017, 0.71, 0.138], [-0.056, 0.32, 0.52], 0.0105, 0.008, 6),
  taperedTubeGeo([0.017, 0.71, 0.138], [0.056, 0.32, 0.52], 0.0105, 0.008, 6),
  new THREE.BoxGeometry(0.008, 0.044, 0.036).translate(-0.056, 0.32, 0.52),
  new THREE.BoxGeometry(0.008, 0.044, 0.036).translate(0.056, 0.32, 0.52),
  // Rear curved mudguard fender hugging tire (top clears rack at y=0.72)
  buildFenderGeo(0.32, 0.52, 0.364, 0.034, 0.012, 0.005, 0.08, Math.PI * 0.88, 16),
]);

// ── Shared static alloy metal: seatpost, clamp, luggage rack + spring clip, stays, cassette, derailleur, chain, kickstand ──
const sharedBikeStaticMetal = mergeGeos([
  // Seatpost + collar clamp + quick-release lever + under-saddle rails
  tubeGeo([0, 0.78, 0.158], [0, 0.962, 0.19], 0.0135, 8),
  new THREE.CylinderGeometry(0.023, 0.023, 0.024, 10).translate(0, 0.79, 0.16),
  tubeGeo([0.018, 0.79, 0.172], [0.054, 0.79, 0.188], 0.0045, 5),
  tubeGeo([-0.026, 0.958, 0.13], [-0.026, 0.964, 0.25], 0.0045, 5),
  tubeGeo([0.026, 0.958, 0.13], [0.026, 0.964, 0.25], 0.0045, 5),
  // Rear luggage rack deck (perimeter tubular rails + crossbars + lip + spring clip)
  tubeGeo([-0.072, 0.72, 0.28], [-0.072, 0.72, 0.655], 0.0075, 6),
  tubeGeo([0.072, 0.72, 0.28], [0.072, 0.72, 0.655], 0.0075, 6),
  tubeGeo([-0.072, 0.72, 0.28], [0.072, 0.72, 0.28], 0.0075, 6),
  tubeGeo([-0.072, 0.72, 0.405], [0.072, 0.72, 0.405], 0.006, 5),
  tubeGeo([-0.072, 0.72, 0.53], [0.072, 0.72, 0.53], 0.006, 5),
  tubeGeo([-0.072, 0.72, 0.655], [0.072, 0.72, 0.655], 0.0075, 6),
  tubeGeo([-0.030, 0.72, 0.28], [-0.030, 0.72, 0.655], 0.005, 5),
  tubeGeo([0.030, 0.72, 0.28], [0.030, 0.72, 0.655], 0.005, 5),
  // Upturned front rack lip
  tubeGeo([-0.068, 0.72, 0.28], [-0.064, 0.768, 0.268], 0.006, 5),
  tubeGeo([0.068, 0.72, 0.28], [0.064, 0.768, 0.268], 0.006, 5),
  tubeGeo([-0.064, 0.768, 0.268], [0.064, 0.768, 0.268], 0.006, 5),
  // Spring clip bail & hinge coils
  curvedTubeGeo([[-0.048, 0.732, 0.34], [-0.052, 0.742, 0.54], [0, 0.748, 0.575], [0.052, 0.742, 0.54], [0.048, 0.732, 0.34]], 0.0042, 14, 5),
  new THREE.CylinderGeometry(0.011, 0.011, 0.022, 8).rotateZ(Math.PI / 2).translate(-0.048, 0.732, 0.34),
  new THREE.CylinderGeometry(0.011, 0.011, 0.022, 8).rotateZ(Math.PI / 2).translate(0.048, 0.732, 0.34),
  // Rack support stays (twin rear V + twin front)
  tubeGeo([-0.066, 0.32, 0.52], [-0.072, 0.72, 0.585], 0.007, 5),
  tubeGeo([0.066, 0.32, 0.52], [0.072, 0.72, 0.585], 0.007, 5),
  tubeGeo([-0.066, 0.32, 0.52], [-0.072, 0.72, 0.385], 0.006, 5),
  tubeGeo([0.066, 0.32, 0.52], [0.072, 0.72, 0.385], 0.006, 5),
  tubeGeo([-0.068, 0.72, 0.29], [-0.018, 0.71, 0.145], 0.0065, 5),
  tubeGeo([0.068, 0.72, 0.29], [0.018, 0.71, 0.145], 0.0065, 5),
  // Rear fender stays
  tubeGeo([-0.060, 0.32, 0.52], [-0.036, 0.44, 0.86], 0.0038, 4),
  tubeGeo([0.060, 0.32, 0.52], [0.036, 0.44, 0.86], 0.0038, 4),
  // Rear cassette (4 stepped cogs on drive side +X)
  new THREE.CylinderGeometry(0.050, 0.050, 0.004, 14).rotateZ(Math.PI / 2).translate(0.036, 0.32, 0.52),
  new THREE.CylinderGeometry(0.042, 0.042, 0.004, 12).rotateZ(Math.PI / 2).translate(0.042, 0.32, 0.52),
  new THREE.CylinderGeometry(0.034, 0.034, 0.004, 12).rotateZ(Math.PI / 2).translate(0.048, 0.32, 0.52),
  new THREE.CylinderGeometry(0.026, 0.026, 0.004, 10).rotateZ(Math.PI / 2).translate(0.054, 0.32, 0.52),
  // Rear derailleur body + pulley cage + 2 jockey wheels
  new THREE.BoxGeometry(0.018, 0.036, 0.026).translate(0.064, 0.292, 0.528),
  new THREE.BoxGeometry(0.012, 0.064, 0.020).rotateX(0.32).translate(0.062, 0.256, 0.538),
  new THREE.CylinderGeometry(0.013, 0.013, 0.009, 10).rotateZ(Math.PI / 2).translate(0.062, 0.275, 0.526),
  new THREE.CylinderGeometry(0.013, 0.013, 0.009, 10).rotateZ(Math.PI / 2).translate(0.062, 0.232, 0.548),
  // Folded kickstand on left side
  tubeGeo([-0.046, 0.295, 0.085], [-0.066, 0.285, 0.34], 0.007, 5),
]);

// ── Shared static dark steel/chain/guard/rear cable/reflector bracket ──
const sharedBikeStaticDark = mergeGeos([
  // Sleek upper chain guard arc covering chainring + top chain run
  curvedTubeGeo([[0.058, 0.376, -0.02], [0.060, 0.388, 0.06], [0.056, 0.378, 0.26], [0.050, 0.358, 0.44]], 0.014, 12, 5),
  // Upper & lower chain strips
  tubeGeo([0.053, 0.374, 0.02], [0.046, 0.352, 0.52], 0.0045, 4),
  tubeGeo([0.053, 0.224, 0.02], [0.062, 0.228, 0.546], 0.0045, 4),
  // Rear brake cable run tucked beneath top tube + cable loop to rear brake caliper
  curvedTubeGeo([[0, 0.77, -0.32], [0, 0.742, -0.10], [0, 0.708, 0.14], [0.025, 0.64, 0.29], [0.036, 0.58, 0.37]], 0.003, 12, 4),
  // Rear reflector mounting bracket
  new THREE.BoxGeometry(0.016, 0.034, 0.014).translate(0, 0.702, 0.656),
]);

const sharedRearReflGeo = new THREE.BoxGeometry(0.064, 0.026, 0.012).translate(0, 0.696, 0.666);
const sharedBikeSeatGeo = buildSculptedSaddleGeo(0.98, 0.19);

// ── Shared front fork (pivot at (0, 0.80, -0.38); wheelF local at (0, -0.48, -0.14)) ──
const sharedForkFrameGeo = mergeGeos([
  // Fork crown shoulder bridge connecting head tube bottom (0, -0.15, 0.04) cleanly to twin fork blades
  new THREE.BoxGeometry(0.114, 0.032, 0.038).rotateX(0.28).translate(0, -0.155, 0.032),
  // Twin tapered curved fork blades
  taperedTubeGeo([-0.046, -0.16, 0.028], [-0.054, -0.48, -0.14], 0.0155, 0.010, 8),
  taperedTubeGeo([0.046, -0.16, 0.028], [0.054, -0.48, -0.14], 0.0155, 0.010, 8),
  // Front curved mudguard fender
  buildFenderGeo(-0.48, -0.14, 0.364, 0.034, 0.012, 0.005, 0.18, Math.PI * 0.72, 16),
]);

const sharedForkMetalGeo = mergeGeos([
  // Headset top/bottom alloy locknuts
  new THREE.CylinderGeometry(0.026, 0.026, 0.018, 10).rotateX(0.28).translate(0, 0.058, -0.020),
  new THREE.CylinderGeometry(0.026, 0.026, 0.016, 10).rotateX(0.28).translate(0, -0.140, 0.036),
  // Quill steerer tube + forward-angled alloy stem + faceplate clamp
  tubeGeo([0, 0.045, -0.016], [0, 0.215, 0.012], 0.014, 8),
  tubeGeo([0, 0.205, 0.010], [0, 0.242, -0.045], 0.014, 8),
  new THREE.CylinderGeometry(0.020, 0.020, 0.046, 10).rotateZ(Math.PI / 2).translate(0, 0.242, -0.045),
  // Swept ergonomic commuter handlebar (grips pass cleanly through (±0.24, 0.25, 0.05) for avatar IK!)
  curvedTubeGeo(
    [
      [-0.295, 0.252, 0.072],
      [-0.240, 0.250, 0.050],
      [-0.175, 0.246, 0.015],
      [-0.095, 0.242, -0.036],
      [0.0, 0.242, -0.045],
      [0.095, 0.242, -0.036],
      [0.175, 0.246, 0.015],
      [0.240, 0.250, 0.050],
      [0.295, 0.252, 0.072],
    ],
    0.0125,
    24,
    7
  ),
  // Twin alloy brake levers inboard of rubber grips
  tubeGeo([-0.180, 0.238, 0.008], [-0.215, 0.222, -0.040], 0.006, 5),
  tubeGeo([0.180, 0.238, 0.008], [0.215, 0.222, -0.040], 0.006, 5),
  // Front fender stays
  tubeGeo([-0.058, -0.48, -0.14], [-0.036, -0.40, 0.205], 0.0038, 4),
  tubeGeo([0.058, -0.48, -0.14], [0.036, -0.40, 0.205], 0.0038, 4),
  // Front basket mounting struts (lower axle bosses -> basket bottom + upper stem brackets with clamp collar)
  tubeGeo([-0.052, -0.46, -0.125], [-0.092, 0.048, -0.155], 0.0055, 5),
  tubeGeo([0.052, -0.46, -0.125], [0.092, 0.048, -0.155], 0.0055, 5),
  tubeGeo([-0.078, 0.148, -0.076], [-0.010, 0.158, 0.003], 0.0055, 5),
  tubeGeo([0.078, 0.148, -0.076], [0.010, 0.158, 0.003], 0.0055, 5),
  new THREE.CylinderGeometry(0.020, 0.020, 0.024, 10).rotateX(-0.16).translate(0, 0.158, 0.003),
  // Front LED headlamp body mounted cleanly onto front basket bottom bar
  new THREE.CylinderGeometry(0.025, 0.021, 0.052, 12).rotateX(Math.PI / 2).translate(0, 0.082, -0.278),
  tubeGeo([0, 0.072, -0.268], [0, 0.048, -0.244], 0.006, 5),
]);

// Textured rubber grips + brake lever clamps + short brake cable arcs + woven slatted front wire basket
const sharedForkDarkGeo = (() => {
  const parts: THREE.BufferGeometry[] = [];
  // Ribbed ergonomic rubber grips centered at (±0.24, 0.25, 0.05) along handlebar sweep vector
  const addGrip = (sx: number) => {
    parts.push(tubeGeo([sx * 0.195, 0.248, 0.026], [sx * 0.295, 0.252, 0.072], 0.0195, 9));
    for (let r = 0; r < 3; r++) {
      const t = 0.18 + r * 0.30;
      const gx = sx * (0.195 + 0.100 * t);
      const gy = 0.248 + 0.004 * t;
      const gz = 0.026 + 0.046 * t;
      parts.push(tubeGeo([gx - sx * 0.004, gy, gz - 0.002], [gx + sx * 0.004, gy, gz + 0.002], 0.0218, 9));
    }
    // Brake lever clamp collar
    parts.push(tubeGeo([sx * 0.172, 0.246, 0.013], [sx * 0.188, 0.247, 0.022], 0.018, 7));
  };
  addGrip(-1);
  addGrip(1);

  // Twin graceful front brake cable arcs descending from brake levers toward head tube
  parts.push(
    curvedTubeGeo(
      [
        [-0.175, 0.234, -0.008],
        [-0.145, 0.145, -0.055],
        [-0.075, 0.020, -0.045],
        [-0.018, -0.115, 0.005],
      ],
      0.0032,
      12,
      4
    )
  );
  parts.push(
    curvedTubeGeo(
      [
        [0.175, 0.234, -0.008],
        [0.145, 0.145, -0.055],
        [0.072, 0.030, -0.045],
        [0.018, -0.115, 0.005],
      ],
      0.0032,
      12,
      4
    )
  );

  // Woven/slatted front wire basket centered ahead of stem (z=-0.076..-0.268, y=0.046..0.214)
  const addRectLoop = (y: number, hx: number, zBack: number, zFront: number, r: number) => {
    parts.push(tubeGeo([-hx, y, zBack], [hx, y, zBack], r, 4));
    parts.push(tubeGeo([hx, y, zBack], [hx, y, zFront], r, 4));
    parts.push(tubeGeo([hx, y, zFront], [-hx, y, zFront], r, 4));
    parts.push(tubeGeo([-hx, y, zFront], [-hx, y, zBack], r, 4));
  };
  // Bottom loop, 2 mid loops, reinforced top rim
  addRectLoop(0.046, 0.122, -0.088, -0.244, 0.0046);
  addRectLoop(0.104, 0.132, -0.082, -0.256, 0.0032);
  addRectLoop(0.160, 0.142, -0.078, -0.264, 0.0032);
  addRectLoop(0.214, 0.150, -0.074, -0.272, 0.0058);

  // Vertical slatted ribs around all 4 basket faces
  for (let i = 0; i <= 4; i++) {
    const f = (i / 4) * 2 - 1;
    parts.push(tubeGeo([f * 0.122, 0.046, -0.088], [f * 0.150, 0.214, -0.074], 0.003, 4));
    parts.push(tubeGeo([f * 0.122, 0.046, -0.244], [f * 0.150, 0.214, -0.272], 0.003, 4));
  }
  for (let i = 1; i <= 2; i++) {
    const u = i / 3;
    const zB = -0.088 + (-0.244 - -0.088) * u;
    const zT = -0.074 + (-0.272 - -0.074) * u;
    parts.push(tubeGeo([-0.122, 0.046, zB], [-0.150, 0.214, zT], 0.003, 4));
    parts.push(tubeGeo([0.122, 0.046, zB], [0.150, 0.214, zT], 0.003, 4));
  }
  // Basket bottom cross-slats
  for (const bx of [-0.075, -0.025, 0.025, 0.075]) {
    parts.push(tubeGeo([bx, 0.046, -0.088], [bx, 0.046, -0.244], 0.0028, 4));
  }
  for (const bz of [-0.126, -0.166, -0.206]) {
    parts.push(tubeGeo([-0.122, 0.046, bz], [0.122, 0.046, bz], 0.0028, 4));
  }
  return mergeGeos(parts);
})();

const sharedBellGeo = mergeGeos([
  new THREE.SphereGeometry(0.024, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.62).translate(0.135, 0.264, -0.012),
  new THREE.BoxGeometry(0.008, 0.007, 0.024).rotateY(-0.5).translate(0.118, 0.262, -0.004),
]);

const sharedLampLensGeo = new THREE.CylinderGeometry(0.021, 0.021, 0.008, 12).rotateX(Math.PI / 2).translate(0, 0.082, -0.305);

// ── Shared rotating crank + chainring sprocket disc + dual crank arms ──
const sharedCrankMetalGeo = (() => {
  const parts: THREE.BufferGeometry[] = [];
  // Spindle & drive-side chainring sprocket ring + 5 spider arms
  parts.push(new THREE.CylinderGeometry(0.012, 0.012, 0.148, 8).rotateZ(Math.PI / 2));
  const outerRing = new THREE.TorusGeometry(0.078, 0.0075, 5, 22);
  outerRing.rotateY(Math.PI / 2);
  outerRing.scale(0.45, 1, 1);
  outerRing.translate(0.054, 0, 0);
  parts.push(outerRing);
  const innerRing = new THREE.TorusGeometry(0.052, 0.005, 4, 16);
  innerRing.rotateY(Math.PI / 2);
  innerRing.scale(0.45, 1, 1);
  innerRing.translate(0.054, 0, 0);
  parts.push(innerRing);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    parts.push(tubeGeo([0.054, Math.sin(a) * 0.014, Math.cos(a) * 0.014], [0.054, Math.sin(a) * 0.076, Math.cos(a) * 0.076], 0.0055, 4));
  }
  // Dual tapered crank arms + pedal spindles
  parts.push(taperedTubeGeo([-0.064, 0, 0], [-0.072, 0.16, 0], 0.013, 0.010, 6));
  parts.push(taperedTubeGeo([0.064, 0, 0], [0.072, -0.16, 0], 0.013, 0.010, 6));
  parts.push(new THREE.CylinderGeometry(0.006, 0.006, 0.088, 6).rotateZ(Math.PI / 2).translate(-0.112, 0.16, 0));
  parts.push(new THREE.CylinderGeometry(0.006, 0.006, 0.088, 6).rotateZ(Math.PI / 2).translate(0.112, -0.16, 0));
  return mergeGeos(parts);
})();

const sharedPedalPadGeo = mergeGeos([
  // Flat textured-look platform pedals centered at (±0.11, ±0.16, 0)
  new THREE.BoxGeometry(0.086, 0.018, 0.070).translate(-0.112, 0.16, 0),
  new THREE.BoxGeometry(0.086, 0.018, 0.070).translate(0.112, -0.16, 0),
  new THREE.BoxGeometry(0.088, 0.024, 0.012).translate(-0.112, 0.16, -0.032),
  new THREE.BoxGeometry(0.088, 0.024, 0.012).translate(-0.112, 0.16, 0.032),
  new THREE.BoxGeometry(0.088, 0.024, 0.012).translate(0.112, -0.16, -0.032),
  new THREE.BoxGeometry(0.088, 0.024, 0.012).translate(0.112, -0.16, 0.032),
]);

const sharedShadowGeo = new THREE.PlaneGeometry(0.58, 1.62).rotateX(-Math.PI / 2);

interface BikeSharedAssets {
  tire: THREE.Material;
  metal: THREE.Material;
  dark: THREE.Material;
  seat: THREE.Material;
  bell: THREE.Material;
  reflAmber: THREE.Material;
  reflRed: THREE.Material;
  lampLens: THREE.Material;
  shadow: THREE.Material;
  frameMats: Map<number, THREE.Material>;
}

function getFrameMat(shared: BikeSharedAssets, hex: number): THREE.Material {
  let m = shared.frameMats.get(hex);
  if (!m) {
    m = makeVehicleClearcoat(hex, 0.20, 0.62, 0.04);
    shared.frameMats.set(hex, m);
  }
  return m;
}

function createWheelMesh(shared: BikeSharedAssets): THREE.Mesh {
  const m = new THREE.Mesh(sharedTireGeo, shared.tire);
  m.castShadow = true;
  const r = new THREE.Mesh(sharedRimGeo, shared.metal);
  r.castShadow = false;
  const refl = new THREE.Mesh(sharedSpokeReflGeo, shared.reflAmber);
  m.add(r, refl);
  return m;
}

function createBikeRig(frameHex: number, shared: BikeSharedAssets): BikeRig {
  const group = new THREE.Group();
  const frameMat = getFrameMat(shared, frameHex);

  const frameMesh = new THREE.Mesh(sharedFrameGeo, frameMat);
  frameMesh.castShadow = true;
  const staticMetal = new THREE.Mesh(sharedBikeStaticMetal, shared.metal);
  const staticDark = new THREE.Mesh(sharedBikeStaticDark, shared.dark);
  const rearRefl = new THREE.Mesh(sharedRearReflGeo, shared.reflRed);
  const saddle = new THREE.Mesh(sharedBikeSeatGeo, shared.seat);
  saddle.castShadow = true;

  // Ground contact AO pad sits at local y=-0.018 (world 0.210, 8mm above asphalt 0.202)
  const shadow = new THREE.Mesh(sharedShadowGeo, shared.shadow);
  shadow.position.set(0, -0.018, 0.02);
  shadow.renderOrder = 1;

  group.add(frameMesh, staticMetal, staticDark, rearRefl, saddle, shadow);

  const wheelR = createWheelMesh(shared);
  wheelR.position.set(0, 0.32, 0.52);
  group.add(wheelR);

  const fork = new THREE.Group();
  fork.position.set(0, 0.80, -0.38);
  const forkLegs = new THREE.Mesh(sharedForkFrameGeo, frameMat);
  forkLegs.castShadow = true;
  const forkMetal = new THREE.Mesh(sharedForkMetalGeo, shared.metal);
  const forkDark = new THREE.Mesh(sharedForkDarkGeo, shared.dark);
  const bell = new THREE.Mesh(sharedBellGeo, shared.bell);
  const lampLens = new THREE.Mesh(sharedLampLensGeo, shared.lampLens);
  const wheelF = createWheelMesh(shared);
  wheelF.position.set(0, -0.48, -0.14);
  fork.add(forkLegs, forkMetal, forkDark, bell, lampLens, wheelF);
  group.add(fork);

  const crank = new THREE.Mesh(sharedCrankMetalGeo, shared.metal) as unknown as THREE.Group;
  crank.position.set(0, 0.30, 0.02);
  const pedalPads = new THREE.Mesh(sharedPedalPadGeo, shared.seat);
  crank.add(pedalPads);
  group.add(crank);

  return { group, wheelF, wheelR, fork, crank, shadow };
}

// ── Traffic cyclist shared geometries (EXACTLY 5 meshes per cyclist: bodyPack, head, hair, legL, legR) ──
const riderHeadHandsGeo = mergeGeos([
  new THREE.SphereGeometry(0.112, 12, 10).scale(0.95, 1.05, 1.02).translate(0, 1.545, -0.025),
  new THREE.CylinderGeometry(0.044, 0.050, 0.085, 8).rotateX(-0.22).translate(0, 1.445, -0.005),
  // Hands gripping handlebars
  new THREE.SphereGeometry(0.036, 8, 6).translate(-0.235, 1.055, -0.33),
  new THREE.SphereGeometry(0.036, 8, 6).translate(0.235, 1.055, -0.33),
]);
const riderHairGeo = mergeGeos([
  new THREE.SphereGeometry(0.120, 12, 9, 0, Math.PI * 2, 0, Math.PI * 0.62).rotateX(0.26).translate(0, 1.56, -0.006),
  new THREE.SphereGeometry(0.068, 8, 6).scale(1.2, 0.65, 0.85).translate(0, 1.525, 0.068),
]);
const riderLegGeo = mergeColoredGeos([
  // Pants: rounded hip/thigh + knee cap + tapered shin
  { geo: new THREE.CapsuleGeometry(0.064, 0.25, 5, 8).rotateX(0.76).translate(0, -0.155, -0.11), color: 0x283649 },
  { geo: new THREE.SphereGeometry(0.056, 8, 6).translate(0, -0.255, -0.225), color: 0x283649 },
  { geo: taperedTubeGeo([0, -0.255, -0.225], [0, -0.535, -0.165], 0.050, 0.036, 8), color: 0x283649 },
  // Sneaker upper + crisp light sole hugging pedal region
  { geo: new THREE.CapsuleGeometry(0.036, 0.085, 4, 7).rotateX(Math.PI / 2).scale(1.02, 0.72, 1.05).translate(0, -0.555, -0.215), color: 0x3b4859 },
  { geo: new THREE.BoxGeometry(0.072, 0.018, 0.165).translate(0, -0.578, -0.212), color: 0xe6e9ee },
]);

function buildRiderBodyPackGeo(jacketHex: number, packHex: number): THREE.BufferGeometry {
  const collarHex = new THREE.Color(jacketHex).multiplyScalar(0.80).getHex();
  const packAccentHex = new THREE.Color(packHex).multiplyScalar(0.78).getHex();
  return mergeColoredGeos([
    // Rounded sculpted torso leaning forward + subtle waist taper + hip cap
    { geo: new THREE.CapsuleGeometry(0.145, 0.26, 6, 12).scale(1.08, 1.0, 0.80).rotateX(-0.34).translate(0, 1.24, 0.095), color: jacketHex },
    { geo: new THREE.SphereGeometry(0.142, 10, 8).scale(1.05, 0.72, 0.78).translate(0, 1.055, 0.165), color: jacketHex },
    // Rounded collar rim
    { geo: new THREE.TorusGeometry(0.068, 0.022, 6, 12).rotateX(Math.PI / 2 - 0.30).translate(0, 1.405, 0.022), color: collarHex },
    // Articulated shoulders -> elbows -> bent forearms reaching handlebar grips
    { geo: new THREE.SphereGeometry(0.056, 8, 7).translate(-0.165, 1.365, 0.035), color: jacketHex },
    { geo: new THREE.SphereGeometry(0.056, 8, 7).translate(0.165, 1.365, 0.035), color: jacketHex },
    { geo: taperedTubeGeo([-0.165, 1.365, 0.035], [-0.205, 1.185, -0.115], 0.048, 0.040, 7), color: jacketHex },
    { geo: taperedTubeGeo([0.165, 1.365, 0.035], [0.205, 1.185, -0.115], 0.048, 0.040, 7), color: jacketHex },
    { geo: new THREE.SphereGeometry(0.041, 7, 6).translate(-0.205, 1.185, -0.115), color: jacketHex },
    { geo: new THREE.SphereGeometry(0.041, 7, 6).translate(0.205, 1.185, -0.115), color: jacketHex },
    { geo: taperedTubeGeo([-0.205, 1.185, -0.115], [-0.232, 1.060, -0.315], 0.039, 0.032, 7), color: jacketHex },
    { geo: taperedTubeGeo([0.205, 1.185, -0.115], [0.232, 1.060, -0.315], 0.039, 0.032, 7), color: jacketHex },
    // Sleek rounded commuter backpack + top flap + curved shoulder straps
    { geo: new THREE.CapsuleGeometry(0.105, 0.17, 5, 10).scale(1.12, 1.0, 0.62).rotateX(-0.34).translate(0, 1.25, 0.255), color: packHex },
    { geo: new THREE.SphereGeometry(0.102, 10, 7).scale(1.10, 0.45, 0.64).rotateX(-0.34).translate(0, 1.375, 0.220), color: packAccentHex },
    { geo: curvedTubeGeo([[-0.088, 1.39, 0.15], [-0.118, 1.37, 0.02], [-0.118, 1.21, -0.02], [-0.110, 1.09, 0.12]], 0.015, 10, 5), color: packAccentHex },
    { geo: curvedTubeGeo([[0.088, 1.39, 0.15], [0.118, 1.37, 0.02], [0.118, 1.21, -0.02], [0.110, 1.09, 0.12]], 0.015, 10, 5), color: packAccentHex },
  ]);
}

function createCyclistRider(
  jacketHex: number,
  packHex: number,
  pantsMat: THREE.Material,
  skinMat: THREE.Material,
  hairMat: THREE.Material
) {
  const rider = new THREE.Group();
  const bodyPackMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 });

  const body = new THREE.Mesh(buildRiderBodyPackGeo(jacketHex, packHex), bodyPackMat);
  body.castShadow = true;
  const head = new THREE.Mesh(riderHeadHandsGeo, skinMat);
  head.castShadow = true;
  const hair = new THREE.Mesh(riderHairGeo, hairMat);

  const legL = new THREE.Mesh(riderLegGeo, pantsMat) as unknown as THREE.Group;
  legL.position.set(-0.098, 1.00, 0.18);
  const legR = new THREE.Mesh(riderLegGeo, pantsMat) as unknown as THREE.Group;
  legR.position.set(0.098, 1.00, 0.18);

  // Exactly 5 merged meshes per cyclist
  rider.add(body, head, hair, legL, legR);
  return { rider, legL, legR };
}

interface CyclistRoute {
  ax: 'h' | 'v';
  fix: number;
  dir: 1 | -1;
  a: number;
  b: number;
  s: number;
  spd: number;
  rig: BikeRig;
  legL: THREE.Group;
  legR: THREE.Group;
  phase: number;
}

export function buildCampusBikes(ctx: CampusContext): CampusBikeApi {
  const root = new THREE.Group();
  root.name = 'CampusBikes';
  ctx.scene.add(root);
  ctx.roadHideList?.push(root);

  const shared: BikeSharedAssets = {
    tire: new THREE.MeshStandardMaterial({ color: 0x191c22, roughness: 0.88, metalness: 0.04 }),
    metal: new THREE.MeshStandardMaterial({ color: 0xc9d2dc, roughness: 0.24, metalness: 0.84, envMapIntensity: 1.2 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x262a31, roughness: 0.44, metalness: 0.56 }),
    seat: new THREE.MeshStandardMaterial({ color: 0x22252b, roughness: 0.68, metalness: 0.06 }),
    bell: new THREE.MeshStandardMaterial({ color: 0xf4c443, roughness: 0.20, metalness: 0.88, envMapIntensity: 1.3 }),
    reflAmber: new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: new THREE.Color(0xd97706),
      emissiveIntensity: 0.22,
      roughness: 0.22,
      metalness: 0.12,
    }),
    reflRed: new THREE.MeshStandardMaterial({
      color: 0xd92626,
      emissive: new THREE.Color(0x991b1b),
      emissiveIntensity: 0.28,
      roughness: 0.20,
      metalness: 0.14,
    }),
    lampLens: new THREE.MeshStandardMaterial({
      color: 0xfff8e2,
      emissive: new THREE.Color(0xffefb8),
      emissiveIntensity: 0.65,
      roughness: 0.12,
      metalness: 0.05,
    }),
    shadow: new THREE.MeshBasicMaterial({
      map: makeBikeShadowTexture(),
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    }),
    frameMats: new Map(),
  };

  const playerBike = createBikeRig(0x1f6fb2, shared);
  playerBike.group.visible = false;
  root.add(playerBike.group);

  let pedalPhase = 0;
  let bikeLean = 0;
  let lastPlayerBikeY = 0.228;

  const updatePlayerBike = (
    visible: boolean,
    x: number,
    y: number,
    z: number,
    yaw: number,
    steer: number,
    speed: number,
    dt: number
  ) => {
    playerBike.group.visible = visible;
    if (!visible) return;
    const targetLean = THREE.MathUtils.clamp(-steer * Math.min(1, Math.abs(speed) / 6) * 0.28, -0.24, 0.24);
    bikeLean += (targetLean - bikeLean) * (1 - Math.exp(-10 * dt));
    const groundY = Math.max(y, 0.202) + 0.026;
    lastPlayerBikeY = groundY;
    playerBike.group.position.set(x, groundY, z);
    playerBike.group.rotation.order = 'YXZ';
    playerBike.group.rotation.set(0, yaw, bikeLean);
    playerBike.shadow.rotation.z = -bikeLean;
    playerBike.fork.rotation.y = steer * 0.45;
    const wheelDelta = (speed * dt) / 0.32;
    playerBike.wheelF.rotation.x -= wheelDelta;
    playerBike.wheelR.rotation.x -= wheelDelta;
    pedalPhase += wheelDelta * 0.55;
    playerBike.crank.rotation.x = pedalPhase;
  };

  const pantsMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xebb99b, roughness: 0.60 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x231b16, roughness: 0.52 });
  const jackets = [0x3d7bd9, 0xe8b532, 0xe05d53, 0x3ea87b, 0xf0f4f8, 0xd46f94, 0x5c7290];
  const packs = [0x8b4432, 0x222c3c, 0x336655, 0xc29848, 0x2f4361, 0x6b4b3e, 0x2a4f6e];

  const routeSpecs: Array<{ ax: 'h' | 'v'; fix: number; dir: 1 | -1; a: number; b: number; s: number; spd: number }> = [
    { ax: 'h', fix: -171.2, dir: 1, a: -340, b: 600, s: -90, spd: 5.2 },
    { ax: 'h', fix: -180.8, dir: -1, a: -340, b: 600, s: 180, spd: 4.8 },
    { ax: 'h', fix: -22.2, dir: -1, a: 155, b: 590, s: 410, spd: 4.6 },
    { ax: 'h', fix: 16.2, dir: 1, a: 155, b: 590, s: 250, spd: 5.0 },
    { ax: 'h', fix: 163.2, dir: -1, a: -185, b: 580, s: 320, spd: 4.9 },
    { ax: 'h', fix: 172.8, dir: 1, a: -185, b: 580, s: -40, spd: 4.4 },
    { ax: 'v', fix: 133.5, dir: 1, a: -155, b: 295, s: 65, spd: 4.5 },
  ];

  const cyclists: CyclistRoute[] = routeSpecs.map((spec, idx) => {
    const rig = createBikeRig(FRAME_COLORS[idx % FRAME_COLORS.length], shared);
    const { rider, legL, legR } = createCyclistRider(
      jackets[idx % jackets.length],
      packs[idx % packs.length],
      pantsMat,
      skinMat,
      hairMat
    );
    rig.group.add(rider);
    root.add(rig.group);
    return { ...spec, rig, legL, legR, phase: idx * 1.1 };
  });

  const updateTraffic = (dt: number, _t: number, camPos?: { x: number; z: number }) => {
    for (let i = 0; i < cyclists.length; i++) {
      const c = cyclists[i];
      c.s += c.spd * c.dir * dt;
      if (c.s > c.b) c.s = c.a;
      if (c.s < c.a) c.s = c.b;
      const x = c.ax === 'h' ? c.s : c.fix;
      const z = c.ax === 'h' ? c.fix : c.s;
      const near = !camPos || (x - camPos.x) * (x - camPos.x) + (z - camPos.z) * (z - camPos.z) < 160 * 160;
      c.rig.group.visible = near;
      if (!near) continue;
      const yaw = c.ax === 'h' ? (c.dir > 0 ? -Math.PI / 2 : Math.PI / 2) : c.dir > 0 ? Math.PI : 0;
      const sway = Math.sin(c.phase * 0.5) * 0.025;
      c.rig.group.position.set(x, 0.228, z);
      c.rig.group.rotation.set(0, yaw, sway);
      c.rig.shadow.rotation.z = -sway;
      const wd = (c.spd * dt) / 0.32;
      c.rig.wheelF.rotation.x -= wd;
      c.rig.wheelR.rotation.x -= wd;
      c.phase += wd * 0.55;
      c.rig.crank.rotation.x = c.phase;
      c.legL.rotation.x = Math.sin(c.phase) * 0.32;
      c.legR.rotation.x = Math.sin(c.phase + Math.PI) * 0.32;
    }
  };

  return {
    playerBike: playerBike.group,
    updatePlayerBike,
    updateTraffic,
    setVisible: (v: boolean) => {
      root.visible = v;
    },
    getPedalPhase: () => pedalPhase,
    getPlayerBikeY: () => lastPlayerBikeY,
    getBikeLean: () => bikeLean,
  };
}
