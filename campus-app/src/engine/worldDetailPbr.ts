import * as THREE from 'three';
import type { QualityTier } from '../world/types';

export type WorldDetailPreset = 'stucco' | 'granite' | 'paver' | 'trim';
export type WorldDetailTierGroup = 'core' | 'full';

export interface WorldDetailOptions {
  preset: WorldDetailPreset;
  /** 'core' stays active on medium/high/ultra; 'full' is active on high/ultra only; both skip on low */
  tierGroup?: WorldDetailTierGroup;
  /** World-space tiling frequency in cycles per meter */
  worldScale?: number;
  /** Micro & meso-scale normal perturbation amplitude */
  normalStrength?: number;
  /** Roughness delta amplitude around neutral 0.5 */
  roughStrength?: number;
  /** Panel/joint micro-AO & subtle per-block albedo modulation (panel interior stays ~1.0 bright) */
  albedoStrength?: number;
  /** Distance (meters) where meso-scale seams start fading out */
  fadeStart?: number;
  /** Distance (meters) where detail reaches 0 and early-outs */
  fadeEnd?: number;
}

const uWdMasterEnable = { value: 1.0 };
const uWdCoreGate = { value: 1.0 };
const uWdFullGate = { value: 1.0 };

const texCache = new Map<'stucco' | 'granite' | 'paver', THREE.DataTexture>();
let activeAnisotropy = 8;

function hash2Periodic(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoisePeriodic(u: number, v: number, freq: number, seed: number): number {
  const fx = u * freq;
  const fy = v * freq;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = fx - ix;
  const ty = fy - iy;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const n00 = hash2Periodic(ix, iy, freq, seed);
  const n10 = hash2Periodic(ix + 1, iy, freq, seed);
  const n01 = hash2Periodic(ix, iy + 1, freq, seed);
  const n11 = hash2Periodic(ix + 1, iy + 1, freq, seed);
  return (n00 * (1 - sx) + n10 * sx) * (1 - sy) + (n01 * (1 - sx) + n11 * sx) * sy;
}

function fbmPeriodic(u: number, v: number, baseFreq: number, seed: number): number {
  const a = valueNoisePeriodic(u, v, baseFreq, seed);
  const b = valueNoisePeriodic(u, v, baseFreq * 2, seed + 13.7);
  const c = valueNoisePeriodic(u, v, baseFreq * 4, seed + 29.3);
  return a * 0.54 + b * 0.30 + c * 0.16;
}

/** Smooth 0..1 bevel profile: 0 at joint center, ramps smoothly to 1 across chamfer width */
function bevelProfile(edgeDist: number, grooveHalf: number, bevelWidth: number): number {
  if (edgeDist <= grooveHalf) return 0;
  const t = Math.min(1, (edgeDist - grooveHalf) / Math.max(1e-5, bevelWidth));
  return t * t * (3 - 2 * t);
}

/**
 * Generates a single seamless 512x512 RGBA8 dual-scale (meso architectural seams + micro grain) DataTexture:
 * R = normal.x (0.5 neutral), G = normal.y (0.5 neutral),
 * B = roughness delta (0.5 neutral), A = albedo modulation (panel interior centered at 0.5 -> 1.0x bright,
 * recessed grooves dip cleanly below 0.5 for crisp 5%~10% architectural AO reveal lines).
 */
function buildPackedDetailTex(kind: 'stucco' | 'granite' | 'paver'): THREE.DataTexture {
  const size = 512;
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);
  const albedo = new Float32Array(size * size);

  let panelAlbedoSum = 0;
  let panelCount = 0;
  let roughSum = 0;
  const isPanelMask = new Uint8Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = y * size + x;

      if (kind === 'stucco') {
        // Modern university facade stone-paint / cladding panels:
        // At worldScale = 0.22 (~4.55m tile), 3 cols x 4 rows -> ~1.52m W x 1.14m H per panel
        const cols = 3;
        const rows = 4;
        const col = Math.floor(u * cols);
        const row = Math.floor(v * rows);
        const cellU = u * cols - col;
        const cellV = v * rows - row;
        const distU = Math.min(cellU, 1 - cellU);
        const distV = Math.min(cellV, 1 - cellV);
        const bevelU = bevelProfile(distU, 0.008, 0.016);
        const bevelV = bevelProfile(distV, 0.010, 0.020);
        const panelFactor = Math.min(bevelU, bevelV);

        const panelTone = hash2Periodic(col, row, 12, 17.3) - 0.5;
        const panelRough = hash2Periodic(col, row, 12, 43.9) - 0.5;
        const coarse = fbmPeriodic(u, v, 10, 1.3);
        const fine = valueNoisePeriodic(u, v, 48, 7.9);
        const grit = hash2Periodic(x, y, size, 19.1);
        const micro = coarse * 0.44 + fine * 0.36 + grit * 0.20;

        // Crisp beveled groove + subtle mineral stucco texture inside each panel
        height[idx] = panelFactor * (0.72 + micro * 0.24) + (1 - panelFactor) * 0.06;
        rough[idx] = panelFactor * (0.46 + panelRough * 0.14 + (micro - 0.5) * 0.34) + (1 - panelFactor) * 0.96;
        // Panel interior stays bright (~0.5 +/- 0.08), groove dips to ~0.12 for crisp 6~8% AO line
        albedo[idx] = panelFactor * (0.50 + panelTone * 0.16 + (micro - 0.5) * 0.14) + (1 - panelFactor) * 0.08;
        if (panelFactor > 0.95) {
          panelAlbedoSum += albedo[idx];
          panelCount++;
          isPanelMask[idx] = 1;
        }
      } else if (kind === 'granite') {
        // Staggered dry-hung granite slabs: 4 cols x 6 rows with crisp beveled chamfer joints
        const cols = 4;
        const rows = 6;
        const row = Math.floor(v * rows);
        const uOff = (u + (row % 2 === 1 ? 0.5 / cols : 0)) % 1;
        const col = Math.floor(uOff * cols);
        const cellU = uOff * cols - col;
        const cellV = v * rows - row;
        const distU = Math.min(cellU, 1 - cellU);
        const distV = Math.min(cellV, 1 - cellV);
        const panelFactor = Math.min(bevelProfile(distU, 0.014, 0.022), bevelProfile(distV, 0.018, 0.028));

        const blockTone = hash2Periodic(col, row, 16, 41.2) - 0.5;
        const blockGloss = hash2Periodic(col, row, 16, 71.8) - 0.5;
        const speckle = valueNoisePeriodic(u, v, 40, 11.4) * 0.58 + hash2Periodic(x, y, size, 23.7) * 0.42;

        height[idx] = panelFactor * (0.74 + speckle * 0.24) + (1 - panelFactor) * 0.05;
        rough[idx] = panelFactor * (0.44 + blockGloss * 0.24 + (speckle - 0.5) * 0.36) + (1 - panelFactor) * 0.98;
        albedo[idx] = panelFactor * (0.50 + blockTone * 0.26 + (speckle - 0.5) * 0.16) + (1 - panelFactor) * 0.06;
        if (panelFactor > 0.95) {
          panelAlbedoSum += albedo[idx];
          panelCount++;
          isPanelMask[idx] = 1;
        }
      } else {
        // 40cm campus walkway & plaza permeable paving blocks: staggered 6x6 blocks with deep beveled mortar
        const cols = 6;
        const rows = 6;
        const row = Math.floor(v * rows);
        const uOff = (u + (row % 2 === 1 ? 0.5 / cols : 0)) % 1;
        const col = Math.floor(uOff * cols);
        const cellU = uOff * cols - col;
        const cellV = v * rows - row;
        const distU = Math.min(cellU, 1 - cellU);
        const distV = Math.min(cellV, 1 - cellV);
        const panelFactor = Math.min(bevelProfile(distU, 0.022, 0.032), bevelProfile(distV, 0.022, 0.032));

        const blockTone = hash2Periodic(col, row, 24, 57.3) - 0.5;
        const blockRough = hash2Periodic(col, row, 24, 89.1) - 0.5;
        const grain = fbmPeriodic(u, v, 14, 3.7) * 0.58 + hash2Periodic(x, y, size, 31.9) * 0.42;

        height[idx] = panelFactor * (0.76 + grain * 0.22) + (1 - panelFactor) * 0.04;
        rough[idx] = panelFactor * (0.46 + blockRough * 0.24 + (grain - 0.5) * 0.36) + (1 - panelFactor) * 0.98;
        albedo[idx] = panelFactor * (0.50 + blockTone * 0.28 + (grain - 0.5) * 0.16) + (1 - panelFactor) * 0.05;
        if (panelFactor > 0.95) {
          panelAlbedoSum += albedo[idx];
          panelCount++;
          isPanelMask[idx] = 1;
        }
      }

      roughSum += rough[idx];
    }
  }

  // Keep panel interiors centered at exactly 0.5 (1.0x brightness) while preserving groove AO darkening
  const panelMean = panelCount > 0 ? panelAlbedoSum / panelCount : 0.5;
  const roughMean = roughSum / (size * size);

  const data = new Uint8Array(size * size * 4);
  const normalAmp = kind === 'stucco' ? 4.4 : kind === 'granite' ? 5.6 : 5.8;

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const idx = y * size + x;
      // 3x3 Sobel-like gradient for smooth, anti-aliased bevel slopes
      const dx =
        (height[ym * size + xp] + 2 * height[y * size + xp] + height[yp * size + xp] -
          (height[ym * size + xm] + 2 * height[y * size + xm] + height[yp * size + xm])) *
        0.25 *
        normalAmp;
      const dy =
        (height[yp * size + xm] + 2 * height[yp * size + x] + height[yp * size + xp] -
          (height[ym * size + xm] + 2 * height[ym * size + x] + height[ym * size + xp])) *
        0.25 *
        normalAmp;
      const nx = Math.max(-1, Math.min(1, -dx));
      const ny = Math.max(-1, Math.min(1, -dy));
      const rVal = Math.max(0, Math.min(1, 0.5 + (rough[idx] - roughMean)));
      const aShift = isPanelMask[idx] ? 0.5 + (albedo[idx] - panelMean) : albedo[idx];
      const aVal = Math.max(0, Math.min(1, aShift));

      const pi = idx * 4;
      data[pi] = Math.round((nx * 0.5 + 0.5) * 255);
      data[pi + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[pi + 2] = Math.round(rVal * 255);
      data[pi + 3] = Math.round(aVal * 255);
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = activeAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function getDetailTex(preset: WorldDetailPreset): THREE.DataTexture {
  const key: 'stucco' | 'granite' | 'paver' = preset === 'trim' ? 'stucco' : preset;
  let tex = texCache.get(key);
  if (!tex) {
    tex = buildPackedDetailTex(key);
    texCache.set(key, tex);
  }
  return tex;
}

/**
 * Injects single-fetch Dominant-Axis World-Space Dual-Scale Detail (meso architectural seams + micro grain)
 * onto any MeshStandardMaterial without needing UV unwrapping or vertex tangents.
 * - Strictly 1 texture fetch per fragment when within fadeEnd; early-outs completely beyond fadeEnd or on low tier.
 * - High-frequency roughness micro-grit softly damps beyond 48m while meso panel/paver seams stay readable to 145m.
 */
export function attachWorldDetailPbr<T extends THREE.MeshStandardMaterial>(
  mat: T,
  opts: WorldDetailOptions
): T {
  const preset = opts.preset;
  const tierGroup = opts.tierGroup ?? 'core';
  const worldScale =
    opts.worldScale ?? (preset === 'stucco' ? 0.22 : preset === 'granite' ? 0.34 : preset === 'paver' ? 0.42 : 0.78);
  const normalStrength = opts.normalStrength ?? (preset === 'trim' ? 0.12 : 0.44);
  const roughStrength = opts.roughStrength ?? (preset === 'trim' ? 0.20 : 0.28);
  const albedoStrength = opts.albedoStrength ?? (preset === 'trim' ? 0.0 : 0.16);
  const fadeStart = opts.fadeStart ?? 50.0;
  const fadeEnd = opts.fadeEnd ?? 145.0;

  const detailTex = getDetailTex(preset);
  const gateUniform = tierGroup === 'core' ? uWdCoreGate : uWdFullGate;

  const prevCompile = mat.onBeforeCompile;
  const prevKeyFn = mat.customProgramCacheKey;
  mat.customProgramCacheKey = () => {
    const baseKey = prevKeyFn ? prevKeyFn.call(mat) : 'std';
    return `${baseKey}-wdpbr-v2-${tierGroup}`;
  };

  mat.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile.call(mat, shader, renderer);
    shader.uniforms.uWdDetailMap = { value: detailTex };
    shader.uniforms.uWdMasterEnable = uWdMasterEnable;
    shader.uniforms.uWdTierGate = gateUniform;
    shader.uniforms.uWdScale = { value: worldScale };
    shader.uniforms.uWdNormalStr = { value: normalStrength };
    shader.uniforms.uWdRoughStr = { value: roughStrength };
    shader.uniforms.uWdAlbedoStr = { value: albedoStrength };
    shader.uniforms.uWdFadeStart = { value: fadeStart };
    shader.uniforms.uWdFadeEnd = { value: fadeEnd };

    if (!shader.vertexShader.includes('vWdWorldPos')) {
      shader.vertexShader =
        'varying vec3 vWdWorldPos;\nvarying vec3 vWdWorldNorm;\n' +
        shader.vertexShader.replace(
          '#include <project_vertex>',
          `
          #include <project_vertex>
          {
            vec4 wdWp = vec4(transformed, 1.0);
            vec3 wdWn = objectNormal;
            #ifdef USE_INSTANCING
              wdWp = instanceMatrix * wdWp;
              wdWn = mat3(instanceMatrix) * wdWn;
            #endif
            vWdWorldPos = (modelMatrix * wdWp).xyz;
            vec3 wdWnRaw = mat3(modelMatrix) * wdWn;
            vWdWorldNorm = dot(wdWnRaw, wdWnRaw) > 1e-6 ? normalize(wdWnRaw) : vec3(0.0, 1.0, 0.0);
          }
          `
        );
    }

    if (!shader.fragmentShader.includes('uWdDetailMap')) {
      shader.fragmentShader =
        `
        uniform sampler2D uWdDetailMap;
        uniform float uWdMasterEnable;
        uniform float uWdTierGate;
        uniform float uWdScale;
        uniform float uWdNormalStr;
        uniform float uWdRoughStr;
        uniform float uWdAlbedoStr;
        uniform float uWdFadeStart;
        uniform float uWdFadeEnd;
        varying vec3 vWdWorldPos;
        varying vec3 vWdWorldNorm;
        ` + shader.fragmentShader;

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `
          #include <map_fragment>
          float wdFade = 0.0;
          float wdMicroFade = 0.0;
          vec4 wdSample = vec4(0.5, 0.5, 0.5, 0.5);
          vec3 wdT = vec3(1.0, 0.0, 0.0);
          vec3 wdB = vec3(0.0, 1.0, 0.0);
          float wdGate = uWdMasterEnable * uWdTierGate;
          if (wdGate > 0.01) {
            float wdDist = length(vWdWorldPos - cameraPosition);
            wdFade = (1.0 - smoothstep(uWdFadeStart, uWdFadeEnd, wdDist)) * wdGate;
            wdMicroFade = (1.0 - smoothstep(18.0, 48.0, wdDist)) * wdGate;
            if (wdFade > 0.002) {
              vec3 wdWn = dot(vWdWorldNorm, vWdWorldNorm) > 1e-6 ? normalize(vWdWorldNorm) : vec3(0.0, 1.0, 0.0);
              vec3 wdAbsN = abs(wdWn);
              vec2 wdUv;
              if (wdAbsN.y >= wdAbsN.x && wdAbsN.y >= wdAbsN.z) {
                wdUv = vWdWorldPos.xz;
                wdT = vec3(1.0, 0.0, 0.0);
                wdB = vec3(0.0, 0.0, wdWn.y >= 0.0 ? 1.0 : -1.0);
              } else if (wdAbsN.x >= wdAbsN.z) {
                wdUv = vWdWorldPos.zy;
                wdT = vec3(0.0, 0.0, wdWn.x >= 0.0 ? -1.0 : 1.0);
                wdB = vec3(0.0, 1.0, 0.0);
              } else {
                wdUv = vWdWorldPos.xy;
                wdT = vec3(wdWn.z >= 0.0 ? 1.0 : -1.0, 0.0, 0.0);
                wdB = vec3(0.0, 1.0, 0.0);
              }
              wdSample = texture2D(uWdDetailMap, wdUv * uWdScale);
              if (uWdAlbedoStr > 0.001) {
                diffuseColor.rgb *= (1.0 + (wdSample.a - 0.5) * uWdAlbedoStr * wdFade);
              }
            }
          }
          `
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `
          #include <roughnessmap_fragment>
          if (wdFade > 0.002 && uWdRoughStr > 0.001) {
            float wdRoughAtten = mix(0.48, 1.0, wdMicroFade) * wdFade;
            roughnessFactor = clamp(roughnessFactor + (wdSample.b - 0.5) * uWdRoughStr * wdRoughAtten, 0.06, 0.98);
          }
          `
        )
        .replace(
          '#include <normal_fragment_maps>',
          `
          #include <normal_fragment_maps>
          if (wdFade > 0.002 && uWdNormalStr > 0.001) {
            vec2 wdNxy = (wdSample.rg * 2.0 - 1.0) * (uWdNormalStr * wdFade);
            vec3 wdTv = normalize(mat3(viewMatrix) * wdT);
            vec3 wdBv = normalize(mat3(viewMatrix) * wdB);
            normal = normalize(normal + wdTv * wdNxy.x + wdBv * wdNxy.y);
          }
          `
        );
    }
  };

  mat.needsUpdate = true;
  return mat;
}

export function setWorldDetailQuality(tier: QualityTier, anisotropy: number): void {
  activeAnisotropy = Math.max(1, Math.min(16, Math.round(anisotropy)));
  if (tier === 'ultra' || tier === 'high') {
    uWdCoreGate.value = 1.0;
    uWdFullGate.value = 1.0;
  } else if (tier === 'medium') {
    uWdCoreGate.value = 1.0;
    uWdFullGate.value = 0.0;
  } else {
    uWdCoreGate.value = 0.0;
    uWdFullGate.value = 0.0;
  }
  texCache.forEach((tex) => {
    if (tex.anisotropy !== activeAnisotropy) {
      tex.anisotropy = activeAnisotropy;
      tex.needsUpdate = true;
    }
  });
}

export function setWorldDetailMasterEnabled(enabled: boolean): void {
  uWdMasterEnable.value = enabled ? 1.0 : 0.0;
}

export function invalidateWorldDetailPbrTextures(): void {
  texCache.forEach((tex) => {
    tex.needsUpdate = true;
  });
}

export function disposeWorldDetailPbr(): void {
  texCache.forEach((tex) => tex.dispose());
  texCache.clear();
}
