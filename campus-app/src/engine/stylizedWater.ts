import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { QualityConfig } from '../world/types';
import { campusWaterBodies, WATER_Y, type WaterBodyDef } from '../world/layout';
import { canvasTex } from './stylizedTextures';

export interface StylizedWaterSystem {
  applyQuality: (cfg: QualityConfig) => void;
  setVisible: (visible: boolean) => void;
  setReflectorAllowed: (allowed: boolean) => void;
  update: (
    time: number,
    sunDir: THREE.Vector3,
    sunCol: THREE.Color,
    skyZenith: THREE.Color,
    skyHorizon: THREE.Color,
    nightFactor: number
  ) => void;
  dispose: () => void;
}

const WATER_VERT = `
  attribute float aShoreDist;
  attribute float aWaterDepth;
  uniform mat4 textureMatrix;
  varying vec4 vUv;
  varying vec3 vW;
  varying float vShoreDist;
  varying float vWaterDepth;
  void main() {
    vShoreDist = aShoreDist;
    vWaterDepth = aWaterDepth;
    vUv = textureMatrix * vec4(position, 1.0);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vW = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const WATER_FRAG_SHARED = `
  uniform vec3 color;
  uniform float time;
  uniform float strength;
  uniform vec3 sunDir;
  uniform vec3 sunCol;
  uniform vec3 skyZenith;
  uniform vec3 skyHorizon;
  uniform float night;
  uniform sampler2D tNormalA;
  uniform sampler2D tNormalB;
  varying vec4 vUv;
  varying vec3 vW;
  varying float vShoreDist;
  varying float vWaterDepth;

  vec3 computeRealisticNormal(vec2 p, float t, float str) {
    mat2 rot1 = mat2(0.848, -0.530, 0.530, 0.848);
    mat2 rot1T = mat2(0.848, 0.530, -0.530, 0.848);
    mat2 rot2 = mat2(-0.423, -0.906, 0.906, -0.423);
    mat2 rot2T = mat2(-0.423, 0.906, -0.906, -0.423);
    vec2 uvA1 = p * 0.064 + vec2(t * 0.019, -t * 0.013);
    vec2 uvB1 = (rot1 * p) * 0.108 + vec2(-t * 0.017, t * 0.022);
    vec2 uvA2 = (rot2 * p) * 0.215 + vec2(t * 0.026, t * 0.018);
    vec3 nA1 = texture2D(tNormalA, uvA1).xyz * 2.0 - 1.0;
    vec3 nB1 = texture2D(tNormalB, uvB1).xyz * 2.0 - 1.0;
    vec3 nA2 = texture2D(tNormalA, uvA2).xyz * 2.0 - 1.0;
    vec2 s1 = nA1.xy;
    vec2 s2 = rot1T * nB1.xy;
    vec2 s3 = rot2T * nA2.xy;
    vec2 slope = (s1 * 0.46 + s2 * 0.38 + s3 * 0.22) * (0.26 * str);
    float edgeCalm = smoothstep(0.0, 0.12, vWaterDepth);
    slope *= mix(0.35, 1.0, edgeCalm);
    return normalize(vec3(slope.x, 1.0, slope.y));
  }

  float computeCausticWeb(vec2 p, float t) {
    vec2 n1 = texture2D(tNormalA, p * 0.16 + vec2(t * 0.028, -t * 0.021)).xy * 2.0 - 1.0;
    vec2 n2 = texture2D(tNormalB, p * 0.21 + vec2(-t * 0.024, t * 0.031)).xy * 2.0 - 1.0;
    float focus = 1.0 - clamp(length(n1 + n2) * 1.15, 0.0, 1.0);
    return pow(focus, 3.2);
  }
`;

const PLANAR_WATER_FRAG = `
  uniform sampler2D tDiffuse;
  ${WATER_FRAG_SHARED}
  void main() {
    vec2 p = vW.xz;
    vec3 wn = computeRealisticNormal(p, time, strength * 0.36);
    vec2 ripple = wn.xz * 0.006;
    vec2 uv = clamp(vUv.xy / max(vUv.w, 0.0001) + ripple, vec2(0.004), vec2(0.996));
    vec3 refl = texture2D(tDiffuse, uv).rgb * 0.62;
    refl += texture2D(tDiffuse, clamp(uv + vec2(0.0007, 0.0004), vec2(0.004), vec2(0.996))).rgb * 0.19;
    refl += texture2D(tDiffuse, clamp(uv - vec2(0.0007, 0.0004), vec2(0.004), vec2(0.996))).rgb * 0.19;

    vec3 V = normalize(cameraPosition - vW);
    float ndv = max(dot(wn, V), 0.0);
    float fres = 0.04 + 0.96 * pow(1.0 - ndv, 4.2);
    float reflWeight = clamp(mix(0.28, 0.92, fres), 0.24, 0.94);

    float depthM = clamp(vWaterDepth, 0.0, 0.56);
    vec3 sigma = vec3(3.15, 1.52, 1.72);
    vec3 transmittance = exp(-sigma * depthM * 2.35);
    vec3 shallowTint = vec3(0.20, 0.40, 0.44);
    vec3 midTint = color;
    vec3 deepTint = vec3(0.04, 0.16, 0.25);
    vec3 bodyCol = mix(shallowTint, midTint, smoothstep(0.06, 0.28, depthM));
    bodyCol = mix(bodyCol, deepTint, smoothstep(0.24, 0.50, depthM));
    bodyCol *= mix(vec3(0.75, 0.88, 0.84), vec3(1.0), 1.0 - transmittance * 0.35);
    bodyCol *= mix(1.0, 0.28, night);

    float sunVis = smoothstep(0.03, 0.30, sunDir.y) * (1.0 - night * 0.88);
    float caus = computeCausticWeb(p, time) * smoothstep(0.02, 0.12, depthM) * (1.0 - smoothstep(0.32, 0.54, depthM));
    bodyCol += mix(vec3(0.18, 0.30, 0.26), sunCol * 0.42, 0.55) * caus * sunVis * 0.28;

    vec3 sDir = normalize(sunDir);
    float duskWarm = (1.0 - smoothstep(0.06, 0.60, sunDir.y)) * (1.0 - night * 0.45);
    // Preserve 82%+ of the real live 512px planar reflector (sky clouds, bridges, pavilions, trees & dorms!)
    vec3 duskWash = mix(vec3(0.12, 0.10, 0.16), skyHorizon * 1.04, 0.60);
    refl = mix(refl, refl * 0.94 + duskWash * 0.12, duskWarm * 0.22);
    bodyCol = mix(bodyCol, mix(vec3(0.04, 0.06, 0.11), skyHorizon * 0.22, 0.45), duskWarm * 0.34);
    vec3 H = normalize(sDir + V);
    float ndh = max(dot(wn, H), 0.0);
    float broad = pow(ndh, 36.0) * (0.24 + duskWarm * 0.62);
    float glint = pow(ndh, 240.0) * 1.85;
    vec3 specTint = mix(sunCol, vec3(0.64, 0.82, 1.0), night);
    vec3 spec = specTint * (broad + glint) * (1.0 - night * 0.62) * smoothstep(-0.02, 0.12, sunDir.y + night * 0.25);

    vec3 outc = mix(bodyCol, refl, reflWeight) + spec;

    float opticalAlpha = 1.0 - exp(-depthM * 4.2);
    float edgeFade = smoothstep(0.0, 0.045, depthM);
    float finalAlpha = clamp(mix(opticalAlpha * 0.88, 0.96, fres * 0.78) * edgeFade, 0.06, 0.96);

    gl_FragColor = vec4(outc, finalAlpha);
  }
`;

const ANALYTICAL_WATER_FRAG = `
  ${WATER_FRAG_SHARED}
  void main() {
    vec2 p = vW.xz;
    vec3 wn = computeRealisticNormal(p, time, strength);
    vec3 V = normalize(cameraPosition - vW);
    vec3 R = reflect(-V, wn);
    float skyT = clamp(R.y, 0.0, 1.0);
    vec3 refl = mix(skyHorizon, skyZenith, pow(skyT, 0.55));
    vec3 sDir = normalize(sunDir);
    float sunHaze = pow(max(dot(R, sDir), 0.0), 18.0);
    vec3 specTint = mix(sunCol, vec3(0.64, 0.82, 1.0), night);
    refl += specTint * sunHaze * (0.42 - night * 0.22);

    float ndv = max(dot(wn, V), 0.0);
    float fres = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
    float reflWeight = clamp(mix(0.16, 0.86, fres), 0.12, 0.88);

    float depthM = clamp(vWaterDepth, 0.0, 0.56);
    vec3 sigma = vec3(3.15, 1.52, 1.72);
    vec3 transmittance = exp(-sigma * depthM * 2.35);
    vec3 shallowTint = vec3(0.24, 0.46, 0.48);
    vec3 midTint = color;
    vec3 deepTint = vec3(0.05, 0.19, 0.28);
    vec3 bodyCol = mix(shallowTint, midTint, smoothstep(0.06, 0.28, depthM));
    bodyCol = mix(bodyCol, deepTint, smoothstep(0.24, 0.50, depthM));
    bodyCol *= mix(vec3(0.75, 0.88, 0.84), vec3(1.0), 1.0 - transmittance * 0.35);
    bodyCol *= mix(1.0, 0.28, night);

    float shoreBounce = smoothstep(5.5, 0.0, vShoreDist);
    vec3 bankCol = mix(vec3(0.08, 0.14, 0.13), skyHorizon * 0.48, 0.50) * mix(1.0, 0.25, night);
    refl = mix(refl, bankCol, shoreBounce * 0.34);

    float sunVis = smoothstep(0.03, 0.30, sunDir.y) * (1.0 - night * 0.88);
    float caus = computeCausticWeb(p, time) * smoothstep(0.02, 0.12, depthM) * (1.0 - smoothstep(0.32, 0.54, depthM));
    bodyCol += mix(vec3(0.18, 0.30, 0.26), sunCol * 0.42, 0.55) * caus * sunVis * 0.36;

    float duskWarm = (1.0 - smoothstep(0.06, 0.60, sunDir.y)) * (1.0 - night * 0.45);
    vec2 rHoriz = normalize(vec2(R.x, R.z) + vec2(1e-4, 0.0));
    vec2 sHoriz = normalize(vec2(sDir.x, sDir.z) + vec2(1e-4, 0.0));
    float azGlow = pow(max(dot(rHoriz, sHoriz), 0.0) * 0.5 + 0.5, 2.5);
    // Physical sky-derived twilight reflection & water body (zero hardcoded linear red-orange!)
    vec3 duskSkyRefl = mix(skyZenith * 0.65, skyHorizon * 0.96, 0.45 + 0.45 * azGlow);
    refl = mix(refl, duskSkyRefl, duskWarm * 0.28);
    vec3 duskBody = mix(vec3(0.04, 0.09, 0.14), skyHorizon * 0.26, 0.42);
    bodyCol = mix(bodyCol, duskBody, duskWarm * 0.32);
    reflWeight = clamp(mix(0.20, 0.84, fres) + duskWarm * 0.04, 0.16, 0.88);
    vec3 H = normalize(sDir + V);
    float ndh = max(dot(wn, H), 0.0);
    float broad = pow(ndh, 36.0) * (0.26 + duskWarm * 0.52);
    float glint = pow(ndh, 220.0) * 1.85;
    vec3 spec = specTint * (broad + glint) * (1.0 - night * 0.62) * smoothstep(-0.02, 0.12, sunDir.y + night * 0.25);

    vec3 outc = mix(bodyCol, refl, reflWeight) + spec;

    float opticalAlpha = 1.0 - exp(-depthM * 4.2);
    float edgeFade = smoothstep(0.0, 0.045, depthM);
    float finalAlpha = clamp(mix(opticalAlpha * 0.88, 0.96, fres * 0.78) * edgeFade, 0.06, 0.96);

    gl_FragColor = vec4(outc, finalAlpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function pointToSegmentDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

function minShoreDistanceLocal(x: number, y: number, localOutlineXY: Array<[number, number]>): number {
  let minD = 1e9;
  for (let j = 0; j < localOutlineXY.length; j++) {
    const a = localOutlineXY[j];
    const b = localOutlineXY[(j + 1) % localOutlineXY.length];
    const dSeg = pointToSegmentDist(x, y, a[0], a[1], b[0], b[1]);
    if (dSeg < minD) minD = dSeg;
  }
  return minD;
}

function createSeamlessWaterNormalTex(seedOffset: number): THREE.DataTexture {
  const size = 512;
  const hField = new Float32Array(size * size);
  const waves: Array<[number, number, number, number]> = [
    [3, 1, 0.24, 0.4 + seedOffset],
    [-1, 4, 0.22, 1.7 + seedOffset * 1.3],
    [5, -2, 0.17, 2.9 + seedOffset * 0.8],
    [-4, -6, 0.14, 4.1 + seedOffset * 1.7],
    [7, 4, 0.10, 0.9 + seedOffset * 2.1],
    [-9, 3, 0.085, 3.6 + seedOffset * 0.6],
    [3, -11, 0.072, 5.2 + seedOffset * 1.1],
    [13, -5, 0.052, 2.2 + seedOffset * 2.4],
    [-7, -15, 0.044, 1.1 + seedOffset * 0.9],
    [17, 9, 0.034, 4.7 + seedOffset * 1.4],
    [-19, 6, 0.028, 0.3 + seedOffset * 1.9],
    [6, 23, 0.022, 3.1 + seedOffset * 0.5],
  ];
  const twoPi = Math.PI * 2;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      let val = 0;
      for (let w = 0; w < waves.length; w++) {
        const [fx, fy, amp, ph] = waves[w];
        val += Math.sin(twoPi * (fx * u + fy * v) + ph) * amp;
      }
      hField[y * size + x] = val;
    }
  }
  const data = new Uint8Array(size * size * 4);
  const strength = 2.65;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const tl = hField[ym * size + xm];
      const tc = hField[ym * size + x];
      const tr = hField[ym * size + xp];
      const ml = hField[y * size + xm];
      const mr = hField[y * size + xp];
      const bl = hField[yp * size + xm];
      const bc = hField[yp * size + x];
      const br = hField[yp * size + xp];
      const dx = ((tr + 2 * mr + br) - (tl + 2 * ml + bl)) * strength;
      const dy = ((bl + 2 * bc + br) - (tl + 2 * tc + tr)) * strength;
      let nx = -dx;
      let ny = -dy;
      let nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;
      const idx = (y * size + x) * 4;
      data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function createLakebedTex(): THREE.CanvasTexture {
  const tex = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#6c6658';
    g.fillRect(0, 0, w, h);
    let seed = 41;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 160; i++) {
      const x = rnd() * w;
      const y = rnd() * h;
      const r = 18 + rnd() * 38;
      g.fillStyle = i % 2 === 0 ? 'rgba(138, 128, 108, 0.28)' : 'rgba(68, 72, 62, 0.28)';
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    for (let i = 0; i < 520; i++) {
      const x = rnd() * w;
      const y = rnd() * h;
      const rx = 2.6 + rnd() * 7.8;
      const ry = 2.0 + rnd() * 5.8;
      const shade = Math.floor(64 + rnd() * 76);
      const warm = Math.floor(rnd() * 14);
      g.save();
      g.translate(x, y);
      g.rotate(rnd() * Math.PI);
      g.fillStyle = `rgb(${shade + warm}, ${shade + Math.floor(warm * 0.7)}, ${shade - 2})`;
      g.beginPath();
      g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = 'rgba(28,26,22,0.28)';
      g.lineWidth = 1;
      g.stroke();
      g.restore();
    }
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface BasinPair {
  basinWorldGeo: THREE.BufferGeometry;
  waterPlaneGeo: THREE.BufferGeometry;
}

function buildRecessedBasinAndWater(def: WaterBodyDef): BasinPair {
  let cx = 0;
  let cz = 0;
  if (def.center) {
    [cx, cz] = def.center;
  } else {
    for (const [wx, wz] of def.pts) {
      cx += wx;
      cz += wz;
    }
    cx /= def.pts.length;
    cz /= def.pts.length;
  }

  const localOutline: Array<[number, number]> = def.pts.map(([wx, wz]) => [wx - cx, -(wz - cz)]);
  let area = 0;
  for (let i = 0; i < localOutline.length; i++) {
    const a = localOutline[i];
    const b = localOutline[(i + 1) % localOutline.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  if (area < 0) localOutline.reverse();

  const subPerEdge = 4;
  const ringPts: Array<[number, number]> = [];
  for (let i = 0; i < localOutline.length; i++) {
    const a = localOutline[i];
    const b = localOutline[(i + 1) % localOutline.length];
    for (let s = 0; s < subPerEdge; s++) {
      const t = s / subPerEdge;
      ringPts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  const nSeg = ringPts.length;

  const waterScales = [0.22, 0.48, 0.68, 0.82, 0.91, 0.965, 1.005];
  const outerCollarScale = Math.max(def.rimScale + 0.055, 1.11);
  const basinScales = [...waterScales, def.rimScale, outerCollarScale];
  const peakRimY = def.id === 'xiangsi-lake' ? 0.055 : Math.max(def.rimY, 0.082);

  const bedYForScale = (sc: number): number => {
    if (sc >= outerCollarScale - 1e-4) {
      return 0.008;
    }
    if (sc >= 1.005) {
      const t = Math.min(1, (sc - 1.005) / Math.max(0.01, def.rimScale - 1.005));
      return THREE.MathUtils.lerp(-0.02, peakRimY, t);
    }
    if (sc >= 0.965) {
      const t = (sc - 0.965) / (1.005 - 0.965);
      return THREE.MathUtils.lerp(-0.18, -0.02, t);
    }
    if (sc >= 0.91) {
      const t = (sc - 0.91) / (0.965 - 0.91);
      return THREE.MathUtils.lerp(-0.36, -0.18, t);
    }
    if (sc >= 0.82) {
      const t = (sc - 0.82) / (0.91 - 0.82);
      return THREE.MathUtils.lerp(def.bedY + 0.04, -0.36, t);
    }
    if (sc >= 0.68) {
      const t = (sc - 0.68) / (0.82 - 0.68);
      return THREE.MathUtils.lerp(def.bedY, def.bedY + 0.04, t);
    }
    return def.bedY;
  };

  const bPos: number[] = [cx, def.bedY, cz];
  const bUv: number[] = [cx * 0.12, cz * 0.12];
  const bCol: number[] = [];
  const cDryRim = new THREE.Color(0x9a9284);
  const cWetCobble = new THREE.Color(0x6e6a5c);
  const cShallowSilt = new THREE.Color(0x4b5448);
  const cDeepSilt = new THREE.Color(0x273532);
  const tmpC = new THREE.Color();

  const colorForBedY = (y: number) => {
    if (y >= -0.04) {
      const t = THREE.MathUtils.clamp((y + 0.04) / Math.max(0.01, def.rimY + 0.04), 0, 1);
      tmpC.copy(cWetCobble).lerp(cDryRim, Math.pow(t, 0.7));
    } else if (y >= -0.24) {
      const t = THREE.MathUtils.clamp((-0.04 - y) / 0.20, 0, 1);
      tmpC.copy(cWetCobble).lerp(cShallowSilt, t);
    } else {
      const t = THREE.MathUtils.clamp((-0.24 - y) / Math.max(0.05, -0.24 - def.bedY), 0, 1);
      tmpC.copy(cShallowSilt).lerp(cDeepSilt, Math.pow(t, 0.8));
    }
    return tmpC;
  };
  const c0 = colorForBedY(def.bedY);
  bCol.push(c0.r, c0.g, c0.b);

  for (const sc of basinScales) {
    const by = bedYForScale(sc);
    const col = colorForBedY(by);
    for (let i = 0; i < nSeg; i++) {
      const lx = ringPts[i][0] * sc;
      const ly = ringPts[i][1] * sc;
      const wx = cx + lx;
      const wz = cz - ly;
      const und = sc < 0.99 ? Math.sin(wx * 0.42 + wz * 0.37) * 0.018 : 0;
      bPos.push(wx, by + und, wz);
      bUv.push(wx * 0.14, wz * 0.14);
      bCol.push(col.r, col.g, col.b);
    }
  }

  const bIdx: number[] = [];
  for (let i = 0; i < nSeg; i++) {
    const nxt = (i + 1) % nSeg;
    bIdx.push(0, 1 + i, 1 + nxt);
  }
  for (let r = 0; r < basinScales.length - 1; r++) {
    const r0 = 1 + r * nSeg;
    const r1 = 1 + (r + 1) * nSeg;
    for (let i = 0; i < nSeg; i++) {
      const nxt = (i + 1) % nSeg;
      const a = r0 + i;
      const b = r0 + nxt;
      const c = r1 + nxt;
      const d = r1 + i;
      bIdx.push(a, d, c, a, c, b);
    }
  }
  const basinWorldGeo = new THREE.BufferGeometry();
  basinWorldGeo.setAttribute('position', new THREE.Float32BufferAttribute(bPos, 3));
  basinWorldGeo.setAttribute('uv', new THREE.Float32BufferAttribute(bUv, 2));
  basinWorldGeo.setAttribute('color', new THREE.Float32BufferAttribute(bCol, 3));
  basinWorldGeo.setIndex(bIdx);
  basinWorldGeo.computeVertexNormals();

  const wPos: number[] = [cx, -cz, 0];
  const wUv: number[] = [cx * 0.05, -cz * 0.05];
  const wShore: number[] = [minShoreDistanceLocal(0, 0, localOutline)];
  const wDepth: number[] = [Math.max(0, WATER_Y - def.bedY)];

  for (const sc of waterScales) {
    const by = bedYForScale(sc);
    const depth = Math.max(0, WATER_Y - by);
    for (let i = 0; i < nSeg; i++) {
      const lx = ringPts[i][0] * sc;
      const ly = ringPts[i][1] * sc;
      const wx = cx + lx;
      const wz = cz - ly;
      const dShore = sc >= 0.999 ? 0 : minShoreDistanceLocal(lx, ly, localOutline);
      wPos.push(wx, -wz, 0);
      wUv.push(wx * 0.05, -wz * 0.05);
      wShore.push(dShore);
      wDepth.push(depth);
    }
  }

  const wIdx: number[] = [];
  for (let i = 0; i < nSeg; i++) {
    const nxt = (i + 1) % nSeg;
    wIdx.push(0, 1 + i, 1 + nxt);
  }
  for (let r = 0; r < waterScales.length - 1; r++) {
    const r0 = 1 + r * nSeg;
    const r1 = 1 + (r + 1) * nSeg;
    for (let i = 0; i < nSeg; i++) {
      const nxt = (i + 1) % nSeg;
      const a = r0 + i;
      const b = r0 + nxt;
      const c = r1 + nxt;
      const d = r1 + i;
      wIdx.push(a, d, c, a, c, b);
    }
  }
  const waterPlaneGeo = new THREE.BufferGeometry();
  waterPlaneGeo.setAttribute('position', new THREE.Float32BufferAttribute(wPos, 3));
  waterPlaneGeo.setAttribute('uv', new THREE.Float32BufferAttribute(wUv, 2));
  waterPlaneGeo.setAttribute('aShoreDist', new THREE.Float32BufferAttribute(wShore, 1));
  waterPlaneGeo.setAttribute('aWaterDepth', new THREE.Float32BufferAttribute(wDepth, 1));
  waterPlaneGeo.setIndex(wIdx);
  waterPlaneGeo.computeVertexNormals();

  return { basinWorldGeo, waterPlaneGeo };
}

export function createStylizedWater(scene: THREE.Scene, initialConfig: QualityConfig): StylizedWaterSystem {
  const normalTexA = createSeamlessWaterNormalTex(0.0);
  const normalTexB = createSeamlessWaterNormalTex(2.35);

  const basinGeos: THREE.BufferGeometry[] = [];
  const waterGeos: THREE.BufferGeometry[] = [];
  for (const wb of campusWaterBodies) {
    const pair = buildRecessedBasinAndWater(wb);
    basinGeos.push(pair.basinWorldGeo);
    waterGeos.push(pair.waterPlaneGeo);
  }

  const mergedBasinGeo = mergeGeometries(basinGeos, false);
  const mergedWaterGeo = mergeGeometries(waterGeos, false);
  mergedBasinGeo.computeBoundingSphere();
  mergedWaterGeo.computeBoundingSphere();
  basinGeos.forEach((g) => g.dispose());
  waterGeos.forEach((g) => g.dispose());

  const causticTime = { value: 0 };
  const causticSunDir = { value: new THREE.Vector3(0.5, 0.8, 0.3) };
  const causticSunCol = { value: new THREE.Color(0xffb86b) };
  const causticNight = { value: 0 };

  const bedTex = createLakebedTex();
  const bedMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: bedTex,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.02,
  });
  bedMat.customProgramCacheKey = () => 'excavated-water-basin-caustics-v1';
  bedMat.onBeforeCompile = (shader) => {
    shader.uniforms.uCausticTime = causticTime;
    shader.uniforms.uCausticSunDir = causticSunDir;
    shader.uniforms.uCausticSunCol = causticSunCol;
    shader.uniforms.uCausticNight = causticNight;
    shader.uniforms.tCausticNormA = { value: normalTexA };
    shader.uniforms.tCausticNormB = { value: normalTexB };
    shader.vertexShader = 'varying vec3 vBasinW;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      `
      #include <worldpos_vertex>
      vBasinW = (modelMatrix * vec4(transformed, 1.0)).xyz;
      `
    );
    shader.fragmentShader =
      `
      uniform float uCausticTime;
      uniform vec3 uCausticSunDir;
      uniform vec3 uCausticSunCol;
      uniform float uCausticNight;
      uniform sampler2D tCausticNormA;
      uniform sampler2D tCausticNormB;
      varying vec3 vBasinW;
      ` + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      `
      float underMask = 1.0 - smoothstep(-0.14, -0.04, vBasinW.y);
      float wetDark = mix(1.0, 0.72, 1.0 - smoothstep(-0.05, 0.03, vBasinW.y));
      vec2 cn1 = texture2D(tCausticNormA, vBasinW.xz * 0.17 + vec2(uCausticTime * 0.028, -uCausticTime * 0.020)).xy * 2.0 - 1.0;
      vec2 cn2 = texture2D(tCausticNormB, vBasinW.xz * 0.22 + vec2(-uCausticTime * 0.023, uCausticTime * 0.029)).xy * 2.0 - 1.0;
      float cWeb = pow(1.0 - clamp(length(cn1 + cn2) * 1.12, 0.0, 1.0), 3.0);
      float sunFactor = smoothstep(0.04, 0.34, uCausticSunDir.y) * (1.0 - uCausticNight * 0.88);
      gl_FragColor.rgb = gl_FragColor.rgb * wetDark + uCausticSunCol * cWeb * underMask * sunFactor * 0.24;
      #include <dithering_fragment>
      `
    );
  };

  const basinMesh = new THREE.Mesh(mergedBasinGeo, bedMat);
  basinMesh.receiveShadow = true;
  basinMesh.renderOrder = 1;
  basinMesh.frustumCulled = true;
  scene.add(basinMesh);

  const analyticalMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    toneMapped: true,
    uniforms: {
      color: { value: new THREE.Color(0x1e6e8c) },
      time: { value: 0 },
      strength: { value: 1 },
      sunDir: { value: new THREE.Vector3(0.5, 0.8, 0.3) },
      sunCol: { value: new THREE.Color(0xffb86b) },
      skyZenith: { value: new THREE.Color(0x234ea3) },
      skyHorizon: { value: new THREE.Color(0xffa85c) },
      night: { value: 0 },
      tNormalA: { value: normalTexA },
      tNormalB: { value: normalTexB },
      textureMatrix: { value: new THREE.Matrix4() },
    },
    vertexShader: WATER_VERT,
    fragmentShader: ANALYTICAL_WATER_FRAG,
  });
  const analyticalMesh = new THREE.Mesh(mergedWaterGeo, analyticalMat);
  analyticalMesh.rotation.x = -Math.PI / 2;
  analyticalMesh.position.set(0, WATER_Y, 0);
  analyticalMesh.renderOrder = 2;
  analyticalMesh.frustumCulled = true;
  scene.add(analyticalMesh);

  let reflector: Reflector | null = null;
  let currentReflectorSize = 0;
  let frameSkip = Math.max(1, initialConfig.reflectorFrameSkip || 1);
  let reflFrameCount = 0;
  let reflectorAllowed = true;
  // Cover ALL 7 campus water bodies (Xiangsi Lake + NW/SW arms + 4 west basins)
  const waterCenters = campusWaterBodies
    .map((wb) => wb.center)
    .filter((c): c is [number, number] => Array.isArray(c));
  const waterWorldBox = new THREE.Box3(
    new THREE.Vector3(-200, -1, -145),
    new THREE.Vector3(620, 2, 340)
  );
  const reflFrustum = new THREE.Frustum();
  const reflProjMat = new THREE.Matrix4();

  const disposeReflector = () => {
    if (reflector) {
      scene.remove(reflector);
      reflector.dispose();
      reflector = null;
      currentReflectorSize = 0;
    }
  };

  const rebuildReflector = (cfg: QualityConfig) => {
    disposeReflector();
    frameSkip = Math.max(1, cfg.reflectorFrameSkip || 1);
    if (!cfg.planarWaterReflector || cfg.reflectorSize <= 0) {
      analyticalMesh.visible = true;
      return;
    }
    const planarShader = {
      name: 'RealisticShallowWater',
      uniforms: {
        color: { value: null },
        tDiffuse: { value: null },
        textureMatrix: { value: null },
        time: { value: 0 },
        strength: { value: 1 },
        sunDir: { value: new THREE.Vector3(0.5, 0.8, 0.3) },
        sunCol: { value: new THREE.Color(0xffb86b) },
        skyZenith: { value: new THREE.Color(0x234ea3) },
        skyHorizon: { value: new THREE.Color(0xffa85c) },
        night: { value: 0 },
        tNormalA: { value: normalTexA },
        tNormalB: { value: normalTexB },
      },
      vertexShader: WATER_VERT,
      fragmentShader: PLANAR_WATER_FRAG,
    };
    const rMesh = new Reflector(mergedWaterGeo, {
      clipBias: 0.003,
      textureWidth: cfg.reflectorSize,
      textureHeight: cfg.reflectorSize,
      color: 0x1e6e8c,
      shader: planarShader,
    });
    const rMat = rMesh.material as THREE.ShaderMaterial;
    rMat.transparent = true;
    rMat.depthWrite = false;
    rMesh.rotation.x = -Math.PI / 2;
    rMesh.position.set(0, WATER_Y, 0);
    rMesh.renderOrder = 2;
    rMesh.frustumCulled = false;
    const origOBR = rMesh.onBeforeRender;
    const prevReflCamPos = new THREE.Vector3(1e9, 1e9, 1e9);
    const prevReflCamQuat = new THREE.Quaternion(0, 0, 0, 1);
    const curReflCamPos = new THREE.Vector3();
    const curReflCamQuat = new THREE.Quaternion();
    let prevReflSunY = -999;
    rMesh.onBeforeRender = function (r, s, c, g, m, grp) {
      // Enable crisp 512px mirror reflections on ALL 7 lakes & west ponds when camera is near any water body
      let minD2 = Infinity;
      for (let i = 0; i < waterCenters.length; i++) {
        const dx = c.position.x - waterCenters[i][0];
        const dz = c.position.z - waterCenters[i][1];
        const d2 = dx * dx + dz * dz;
        if (d2 < minD2) minD2 = d2;
      }
      if (minD2 > 260 * 260) return;
      reflProjMat.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
      reflFrustum.setFromProjectionMatrix(reflProjMat);
      if (!reflFrustum.intersectsBox(waterWorldBox)) return;
      c.getWorldPosition(curReflCamPos);
      c.getWorldQuaternion(curReflCamQuat);
      const posDeltaSq = curReflCamPos.distanceToSquared(prevReflCamPos);
      const curSunY = (rMesh.material as THREE.ShaderMaterial).uniforms.sunDir.value.y as number;
      const sunMoved = Math.abs(curSunY - prevReflSunY) > 0.025;
      const teleported = posDeltaSq > 16 || sunMoved;
      if (!reflectorAllowed && reflFrameCount > 0) return;
      reflFrameCount++;
      if (!teleported && frameSkip > 1 && reflFrameCount % frameSkip !== 0) return;
      prevReflCamPos.copy(curReflCamPos);
      prevReflCamQuat.copy(curReflCamQuat);
      prevReflSunY = curSunY;
      // Never toggle r.shadowMap.enabled here: flipping USE_SHADOWMAP per-frame triggers massive
      // D3D11 shader recompiles when driving past lakes. Only suppress shadow-map re-rendering.
      const prevShadowNeeds = r.shadowMap.needsUpdate;
      r.shadowMap.needsUpdate = false;
      try {
        origOBR.call(this, r, s, c, g, m, grp);
      } finally {
        r.shadowMap.needsUpdate = prevShadowNeeds;
      }
    };
    scene.add(rMesh);
    reflector = rMesh;
    currentReflectorSize = cfg.reflectorSize;
    analyticalMesh.visible = false;
  };

  rebuildReflector(initialConfig);

  const applyQuality = (cfg: QualityConfig) => {
    frameSkip = Math.max(1, cfg.reflectorFrameSkip || 1);
    if (cfg.planarWaterReflector && cfg.reflectorSize > 0) {
      if (!reflector || currentReflectorSize !== cfg.reflectorSize) {
        rebuildReflector(cfg);
      } else {
        reflector.visible = true;
        analyticalMesh.visible = false;
      }
    } else {
      disposeReflector();
      analyticalMesh.visible = true;
    }
  };

  const dayBedTint = new THREE.Color(0xffffff);
  const nightBedTint = new THREE.Color(0x45586e);

  const update = (
    time: number,
    sunDir: THREE.Vector3,
    sunCol: THREE.Color,
    skyZenith: THREE.Color,
    skyHorizon: THREE.Color,
    nightFactor: number
  ) => {
    const safeTime = time % 3600;
    const strength = 1 - 0.35 * nightFactor;
    bedMat.color.copy(dayBedTint).lerp(nightBedTint, nightFactor * 0.85);
    causticTime.value = safeTime;
    causticSunDir.value.copy(sunDir).normalize();
    causticSunCol.value.copy(sunCol);
    causticNight.value = nightFactor;

    if (reflector && reflector.visible) {
      const mat = reflector.material as THREE.ShaderMaterial;
      mat.uniforms.time.value = safeTime;
      mat.uniforms.sunDir.value.copy(sunDir).normalize();
      mat.uniforms.sunCol.value.copy(sunCol);
      mat.uniforms.skyZenith.value.copy(skyZenith);
      mat.uniforms.skyHorizon.value.copy(skyHorizon);
      mat.uniforms.night.value = nightFactor;
      mat.uniforms.strength.value = strength;
    }
    if (analyticalMesh.visible) {
      analyticalMat.uniforms.time.value = safeTime;
      analyticalMat.uniforms.sunDir.value.copy(sunDir).normalize();
      analyticalMat.uniforms.sunCol.value.copy(sunCol);
      analyticalMat.uniforms.skyZenith.value.copy(skyZenith);
      analyticalMat.uniforms.skyHorizon.value.copy(skyHorizon);
      analyticalMat.uniforms.night.value = nightFactor;
      analyticalMat.uniforms.strength.value = strength;
    }
  };

  return {
    applyQuality,
    setVisible: (visible: boolean) => {
      basinMesh.visible = visible;
      if (reflector) {
        reflector.visible = visible;
        analyticalMesh.visible = false;
      } else {
        analyticalMesh.visible = visible;
      }
    },
    setReflectorAllowed: (allowed: boolean) => {
      reflectorAllowed = allowed;
    },
    update,
    dispose: () => {
      disposeReflector();
      scene.remove(basinMesh);
      scene.remove(analyticalMesh);
      mergedBasinGeo.dispose();
      mergedWaterGeo.dispose();
      bedMat.dispose();
      analyticalMat.dispose();
      bedTex.dispose();
      normalTexA.dispose();
      normalTexB.dispose();
    },
  };
}
