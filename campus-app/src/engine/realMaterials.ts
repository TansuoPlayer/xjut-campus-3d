import * as THREE from 'three';
import type { QualityTier } from '../world/types';
import { heightCanvasToNormalTex } from './stylizedTextures';
import { setWorldDetailMasterEnabled } from './worldDetailPbr';

export interface StonePbrSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.CanvasTexture;
}

export interface RealMaterialSwapEntry {
  mat: THREE.MeshStandardMaterial;
  enhanced: {
    map?: THREE.Texture | null;
    normalMap?: THREE.Texture | null;
    roughnessMap?: THREE.Texture | null;
    normalScale?: number;
    roughness?: number;
    metalness?: number;
    envMapIntensity?: number;
    color?: number;
  };
  baseline: {
    map: THREE.Texture | null;
    normalMap: THREE.Texture | null;
    roughnessMap: THREE.Texture | null;
    normalScaleX: number;
    normalScaleY: number;
    roughness: number;
    metalness: number;
    envMapIntensity: number;
    color: number;
  };
}

export interface RealMaterialsController {
  enabled: boolean;
  setEnabled: (on: boolean) => void;
  registerSwap: (mat: THREE.MeshStandardMaterial, enhanced: RealMaterialSwapEntry['enhanced']) => void;
  registerReflective: (mat: THREE.MeshStandardMaterial, intensity?: number) => void;
  bakeReflection: (bucketKey: string, force?: boolean) => boolean;
  onSkyBucketChange: (bucketKey: string) => void;
  dispose: () => void;
}

/** Shared uniform toggling clean recessed architectural glass depth (ZERO fake curtains/blinds!) */
export const realMatGlassUniform = { value: 1.0 };
/** Tier-gated curtain-wall glass pane micro-tilt & thermal-bow normal perturbation (ultra/high only) */
export const realMatGlassTiltUniform = { value: 1.0 };

export function setGlassMicroTiltTier(tier: QualityTier): void {
  realMatGlassTiltUniform.value = tier === 'ultra' || tier === 'high' ? 1.0 : 0.0;
}

function hash2(x: number, y: number, seed: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  return [c, c.getContext('2d', { willReadFrequently: true })!];
}

function finishColorTex(canvas: HTMLCanvasElement, rx = 1, ry = 1): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

function finishLinearTex(canvas: HTMLCanvasElement, rx = 1, ry = 1): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

function buildAshlarStonePbr(opts: {
  size: number;
  cols: number;
  rows: number;
  baseRgb: [number, number, number];
  jointRgb: [number, number, number];
  jointPx: number;
  toneJitter: number;
  speckle: number;
  roughMin: number;
  roughMax: number;
  normalStrength: number;
  stagger: boolean;
  seed: number;
  repeatX?: number;
  repeatY?: number;
  veins?: boolean;
}): StonePbrSet {
  const { size, cols, rows, baseRgb, jointRgb, jointPx, toneJitter, speckle, roughMin, roughMax, normalStrength, stagger, seed } = opts;
  const rx = opts.repeatX ?? 1;
  const ry = opts.repeatY ?? 1;
  const [cCol, gCol] = makeCanvas(size);
  const [cHgt, gHgt] = makeCanvas(size);
  const [cRgh, gRgh] = makeCanvas(size);

  const cellW = size / cols;
  const cellH = size / rows;

  // Background mortar joints
  gCol.fillStyle = `rgb(${jointRgb[0]},${jointRgb[1]},${jointRgb[2]})`;
  gCol.fillRect(0, 0, size, size);
  gHgt.fillStyle = 'rgb(76,76,76)';
  gHgt.fillRect(0, 0, size, size);
  const jointR = Math.round(Math.min(255, roughMax * 255 + 26));
  gRgh.fillStyle = `rgb(${jointR},${jointR},${jointR})`;
  gRgh.fillRect(0, 0, size, size);

  for (let row = 0; row < rows; row++) {
    const off = stagger && row % 2 === 1 ? cellW * 0.5 : 0;
    for (let col = -1; col <= cols; col++) {
      const bx = col * cellW + off + jointPx * 0.5;
      const by = row * cellH + jointPx * 0.5;
      const bw = cellW - jointPx;
      const bh = cellH - jointPx;
      const nTone = (hash2(col + 17, row + 31, seed) - 0.5) * 2 * toneJitter;
      const r = Math.max(0, Math.min(255, Math.round(baseRgb[0] + nTone)));
      const g = Math.max(0, Math.min(255, Math.round(baseRgb[1] + nTone * 0.96)));
      const b = Math.max(0, Math.min(255, Math.round(baseRgb[2] + nTone * 0.92)));
      gCol.fillStyle = `rgb(${r},${g},${b})`;
      gCol.fillRect(bx, by, bw, bh);

      // Subtle bevel edge highlight on height canvas for realistic crisp dry-hung stone shadow joints
      const hVal = Math.round(196 + (hash2(col + 5, row + 13, seed + 2) - 0.5) * 24);
      gHgt.fillStyle = `rgb(${hVal},${hVal},${hVal})`;
      gHgt.fillRect(bx + 1, by + 1, Math.max(1, bw - 2), Math.max(1, bh - 2));
      gHgt.strokeStyle = 'rgb(142,142,142)';
      gHgt.lineWidth = 1.5;
      gHgt.strokeRect(bx + 0.5, by + 0.5, Math.max(1, bw - 1), Math.max(1, bh - 1));

      const rg = Math.round((roughMin + hash2(col + 9, row + 23, seed + 5) * (roughMax - roughMin)) * 255);
      gRgh.fillStyle = `rgb(${rg},${rg},${rg})`;
      gRgh.fillRect(bx, by, bw, bh);
    }
  }

  // Fine mineral crystalline speckles (authentic Xinjiang granite / limestone feel)
  const imgC = gCol.getImageData(0, 0, size, size);
  const imgH = gHgt.getImageData(0, 0, size, size);
  const imgR = gRgh.getImageData(0, 0, size, size);
  const dc = imgC.data;
  const dh = imgH.data;
  const dr = imgR.data;
  for (let i = 0; i < dc.length; i += 4) {
    const px = (i >> 2) % size;
    const py = (i >> 2) / size | 0;
    const grain = (hash2(px * 0.9, py * 0.9, seed + 11) - 0.5) * 2 * speckle;
    const fine = (hash2(px * 0.25, py * 0.25, seed + 19) - 0.5) * speckle * 0.7;
    const delta = grain + fine;
    dc[i] = Math.max(0, Math.min(255, dc[i] + delta));
    dc[i + 1] = Math.max(0, Math.min(255, dc[i + 1] + delta));
    dc[i + 2] = Math.max(0, Math.min(255, dc[i + 2] + delta * 0.95));
    const hDelta = delta * 0.9;
    dh[i] = dh[i + 1] = dh[i + 2] = Math.max(0, Math.min(255, dh[i] + hDelta));
    dr[i] = dr[i + 1] = dr[i + 2] = Math.max(30, Math.min(255, dr[i] - delta * 0.7));
  }
  gCol.putImageData(imgC, 0, 0);
  gHgt.putImageData(imgH, 0, 0);
  gRgh.putImageData(imgR, 0, 0);

  if (opts.veins) {
    gCol.save();
    gCol.lineCap = 'round';
    for (let v = 0; v < 18; v++) {
      const y0 = hash2(v, 3, seed + 7) * size;
      gCol.strokeStyle = `rgba(118, 126, 134, ${0.09 + hash2(v, 9, seed) * 0.14})`;
      gCol.lineWidth = 1.0 + hash2(v, 11, seed) * 2.2;
      gCol.beginPath();
      gCol.moveTo(0, y0);
      for (let x = 0; x <= size; x += 24) {
        const wave = Math.sin(x * 0.015 + v * 1.9) * 18 + Math.cos(x * 0.032 - v) * 9;
        gCol.lineTo(x, y0 + wave);
      }
      gCol.stroke();
    }
    gCol.restore();
  }

  const normalMap = heightCanvasToNormalTex(cHgt, normalStrength);
  normalMap.repeat.set(rx, ry);
  return {
    map: finishColorTex(cCol, rx, ry),
    normalMap,
    roughnessMap: finishLinearTex(cRgh, rx, ry),
  };
}

const pbrMemo = new Map<string, StonePbrSet>();

export function getNorthGateGranitePbr(): StonePbrSet {
  const k = 'ng_granite';
  if (!pbrMemo.has(k)) {
    pbrMemo.set(
      k,
      buildAshlarStonePbr({
        size: 512,
        cols: 4,
        rows: 8,
        baseRgb: [212, 216, 220],
        jointRgb: [184, 189, 194],
        jointPx: 1.5,
        toneJitter: 6,
        speckle: 6,
        roughMin: 0.54,
        roughMax: 0.68,
        normalStrength: 1.25,
        stagger: true,
        seed: 101,
        repeatX: 2.5,
        repeatY: 2.5,
      })
    );
  }
  return pbrMemo.get(k)!;
}

export function getNorthGateMarblePbr(): StonePbrSet {
  const k = 'ng_marble';
  if (!pbrMemo.has(k)) {
    pbrMemo.set(
      k,
      buildAshlarStonePbr({
        size: 512,
        cols: 2,
        rows: 2,
        baseRgb: [166, 171, 176],
        jointRgb: [130, 136, 142],
        jointPx: 2,
        toneJitter: 5,
        speckle: 4,
        roughMin: 0.48,
        roughMax: 0.64,
        normalStrength: 1.25,
        stagger: false,
        seed: 202,
        repeatX: 2,
        repeatY: 2,
        veins: true,
      })
    );
  }
  return pbrMemo.get(k)!;
}

export function getLibraryStonePanelPbr(): StonePbrSet {
  const k = 'lib_panel';
  if (!pbrMemo.has(k)) {
    pbrMemo.set(
      k,
      buildAshlarStonePbr({
        size: 512,
        cols: 4,
        rows: 4,
        baseRgb: [235, 238, 241],
        jointRgb: [198, 203, 209],
        jointPx: 1.6,
        toneJitter: 4.5,
        speckle: 4,
        roughMin: 0.50,
        roughMax: 0.64,
        normalStrength: 1.25,
        stagger: false,
        seed: 303,
        repeatX: 1,
        repeatY: 1,
      })
    );
  }
  return pbrMemo.get(k)!;
}

export function getLibraryPlinthGranitePbr(): StonePbrSet {
  const k = 'lib_plinth';
  if (!pbrMemo.has(k)) {
    pbrMemo.set(
      k,
      buildAshlarStonePbr({
        size: 512,
        cols: 4,
        rows: 6,
        baseRgb: [208, 212, 216],
        jointRgb: [176, 181, 187],
        jointPx: 1.6,
        toneJitter: 5.5,
        speckle: 6,
        roughMin: 0.56,
        roughMax: 0.72,
        normalStrength: 1.35,
        stagger: true,
        seed: 404,
        repeatX: 4,
        repeatY: 2,
      })
    );
  }
  return pbrMemo.get(k)!;
}

export function getLibraryTerracottaPbr(): StonePbrSet {
  const k = 'lib_terra';
  if (!pbrMemo.has(k)) {
    pbrMemo.set(
      k,
      buildAshlarStonePbr({
        size: 512,
        cols: 2,
        rows: 6,
        baseRgb: [166, 80, 58],
        jointRgb: [106, 48, 36],
        jointPx: 2.5,
        toneJitter: 7,
        speckle: 7,
        roughMin: 0.60,
        roughMax: 0.78,
        normalStrength: 2.1,
        stagger: true,
        seed: 505,
        repeatX: 1.5,
        repeatY: 2,
      })
    );
  }
  return pbrMemo.get(k)!;
}

/**
 * Low-E architectural glass enhancement (zero extra draw calls, zero fake curtains/blinds):
 * - Deterministic per-pane micro-warpage ("oil-canning") breaks flat CG facade reflections
 * - Schlick Fresnel sky/horizon sheen grazing response + clean recessed floor-slab interior depth
 * - Restrained night grazing sheen so lit warm rooms shine crisply without gray wash
 */
export function attachCleanGlassDepth(mat: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  const prevCompile = mat.onBeforeCompile;
  const prevKeyFn = mat.customProgramCacheKey;
  mat.customProgramCacheKey = () => {
    const baseKey = prevKeyFn ? prevKeyFn.call(mat) : 'std';
    return `${baseKey}-rmglass-v3`;
  };
  mat.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile.call(mat, shader, renderer);
    shader.uniforms.uRealMatGlass = realMatGlassUniform;
    shader.uniforms.uRealMatGlassTilt = realMatGlassTiltUniform;
    if (!shader.vertexShader.includes('vRmGlassWp')) {
      shader.vertexShader =
        'varying vec3 vRmGlassWp;\nvarying vec3 vRmGlassWn;\n' +
        shader.vertexShader.replace(
          '#include <project_vertex>',
          `
          #include <project_vertex>
          vec4 rmGp = vec4(transformed, 1.0);
          vec3 rmGn = objectNormal;
          #ifdef USE_INSTANCING
            rmGp = instanceMatrix * rmGp;
            rmGn = mat3(instanceMatrix) * rmGn;
          #endif
          vRmGlassWp = (modelMatrix * rmGp).xyz;
          vec3 rmGnRaw = mat3(modelMatrix) * rmGn;
          vRmGlassWn = dot(rmGnRaw, rmGnRaw) > 1e-6 ? normalize(rmGnRaw) : vec3(0.0, 1.0, 0.0);
          `
        );
    }
    shader.fragmentShader =
      'uniform float uRealMatGlass;\nuniform float uRealMatGlassTilt;\nvarying vec3 vRmGlassWp;\nvarying vec3 vRmGlassWn;\n' +
      shader.fragmentShader
        .replace(
          '#include <normal_fragment_maps>',
          `
          #include <normal_fragment_maps>
          if (uRealMatGlass * uRealMatGlassTilt > 0.01) {
            float rmDist = length(vRmGlassWp - cameraPosition);
            float rmTiltFade = (1.0 - smoothstep(55.0, 150.0, rmDist)) * uRealMatGlass * uRealMatGlassTilt;
            if (rmTiltFade > 0.002) {
              vec3 rmWn = dot(vRmGlassWn, vRmGlassWn) > 1e-6 ? normalize(vRmGlassWn) : vec3(0.0, 1.0, 0.0);
              bool rmXFace = abs(rmWn.x) > 0.5;
              float rmU = rmXFace ? vRmGlassWp.z : vRmGlassWp.x;
              vec2 rmPaneCoord = vec2(rmU / 1.55, vRmGlassWp.y / 3.75);
              vec2 rmPaneId = floor(rmPaneCoord);
              vec2 rmPaneUv = fract(rmPaneCoord);
              float rmR1 = fract(sin(dot(rmPaneId, vec2(127.1, 311.7))) * 43758.5453) - 0.5;
              float rmR2 = fract(sin(dot(rmPaneId, vec2(269.5, 183.3))) * 24634.6345) - 0.5;
              // Crisp architectural curtain-wall pane micro-tilt (0.020 rad) + 3~5cm gasket edge bevel roll-off
              float rmBowX = cos(rmPaneUv.x * 3.14159265) * 0.28;
              float rmBowY = cos(rmPaneUv.y * 3.14159265) * 0.22;
              float rmEdgeU = (1.0 - smoothstep(0.0, 0.038, rmPaneUv.x)) - smoothstep(0.962, 1.0, rmPaneUv.x);
              float rmEdgeV = (1.0 - smoothstep(0.0, 0.024, rmPaneUv.y)) - smoothstep(0.976, 1.0, rmPaneUv.y);
              float rmTiltU = ((rmR1 + rmBowX * sign(rmR1 + 0.001)) * 0.021 + rmEdgeU * 0.026) * rmTiltFade;
              float rmTiltV = ((rmR2 + rmBowY * sign(rmR2 + 0.001)) * 0.018 + rmEdgeV * 0.022) * rmTiltFade;
              vec3 rmWt = rmXFace ? vec3(0.0, 0.0, rmWn.x >= 0.0 ? -1.0 : 1.0) : vec3(rmWn.z >= 0.0 ? 1.0 : -1.0, 0.0, 0.0);
              vec3 rmTv = normalize(mat3(viewMatrix) * rmWt);
              vec3 rmBv = normalize(mat3(viewMatrix) * vec3(0.0, 1.0, 0.0));
              normal = normalize(normal + rmTv * rmTiltU + rmBv * rmTiltV);
            }
          }
          `
        )
        .replace(
          '#include <opaque_fragment>',
          `
          if (uRealMatGlass > 0.01) {
            vec3 rmV = normalize(cameraPosition - vRmGlassWp);
            vec3 rmN = dot(vRmGlassWn, vRmGlassWn) > 1e-6 ? normalize(vRmGlassWn) : vec3(0.0, 1.0, 0.0);
            float rmU = abs(rmN.x) > 0.5 ? vRmGlassWp.z : vRmGlassWp.x;
            vec2 rmPaneId = floor(vec2(rmU / 1.55, vRmGlassWp.y / 3.75));
            float rmPaneRand = fract(sin(dot(rmPaneId, vec2(127.1, 311.7))) * 43758.5453);
            float rmPaneRand2 = fract(sin(dot(rmPaneId, vec2(269.5, 183.3))) * 24634.6345);
            // Subtle glass oil-canning micro-tilt per curtain-wall pane
            vec3 rmPert = normalize(rmN + vec3((rmPaneRand - 0.5) * 0.075, (rmPaneRand2 - 0.5) * 0.055, (rmPaneRand - 0.5) * 0.06));
            float ndv = clamp(dot(rmPert, rmV), 0.0, 1.0);
            float schlick = 0.04 + 0.96 * pow(1.0 - ndv, 4.2);

            // Recessed floor-slab shadow + clean pane-edge bevel shadow (NO fake curtains or blinds)
            float slabFrac = fract(vRmGlassWp.y / 3.80);
            float paneFracU = fract(rmU / 1.55);
            float slabDepth = mix(0.66, 1.0, smoothstep(0.03, 0.24, slabFrac) * smoothstep(0.97, 0.76, slabFrac));
            float soffitShade = 1.0 - smoothstep(0.76, 0.99, slabFrac) * 0.28;
            float paneEdge = mix(0.80, 1.0, smoothstep(0.0, 0.08, paneFracU) * smoothstep(1.0, 0.92, paneFracU));
            float dayGate = clamp(1.0 - max(outgoingLight.r, outgoingLight.g) * 0.45, 0.28, 1.0);

            outgoingLight *= mix(1.0, slabDepth * soffitShade * paneEdge, uRealMatGlass * 0.84);
            // Crisp cool Low-E sky/horizon glaze + subtle pane reflectivity variance (single-pass, zero extra IBL lookup)
            vec3 skyTint = mix(vec3(0.56, 0.74, 0.92), vec3(0.28, 0.44, 0.64), rmPaneRand);
            outgoingLight += skyTint * schlick * uRealMatGlass * dayGate * (0.34 + 0.18 * rmPaneRand2);
          }
          #include <opaque_fragment>
          `
        );
  };
  return mat;
}

export function createRealMaterialsController(opts: {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  getHiddenForBake: () => THREE.Object3D[];
  onBeforeBake?: () => void;
  onAfterBake?: () => void;
}): RealMaterialsController {
  const { renderer, scene, getHiddenForBake, onBeforeBake, onAfterBake } = opts;
  const swapEntries: RealMaterialSwapEntry[] = [];
  const reflectiveEntries: Array<{ mat: THREE.MeshStandardMaterial; intensity: number; baseIntensity: number }> = [];
  const pmremCache = new Map<string, THREE.WebGLRenderTarget>();
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileCubemapShader();

  const cubeRT = new THREE.WebGLCubeRenderTarget(256, {
    type: THREE.HalfFloatType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  const cubeCam = new THREE.CubeCamera(2.0, 1800, cubeRT);
  cubeCam.position.set(0, 26, -38); // Elevated central campus vantage facing North Gate, Eye, Library & teaching blocks

  let enabled = true;
  let activeBucket = 'dawn';
  let cachedHiddenForBake: THREE.Object3D[] | null = null;

  const applyEnvToReflectives = (tex: THREE.Texture | null) => {
    for (let i = 0; i < reflectiveEntries.length; i++) {
      const e = reflectiveEntries[i];
      e.mat.envMap = tex;
      e.mat.envMapIntensity = tex ? e.intensity : e.baseIntensity;
      e.mat.needsUpdate = true;
    }
  };

  const registerSwap = (mat: THREE.MeshStandardMaterial, enhanced: RealMaterialSwapEntry['enhanced']) => {
    const baseline: RealMaterialSwapEntry['baseline'] = {
      map: mat.map,
      normalMap: mat.normalMap,
      roughnessMap: mat.roughnessMap,
      normalScaleX: mat.normalScale.x,
      normalScaleY: mat.normalScale.y,
      roughness: mat.roughness,
      metalness: mat.metalness,
      envMapIntensity: mat.envMapIntensity,
      color: mat.color.getHex(),
    };
    swapEntries.push({ mat, enhanced, baseline });
    if (enabled) applySwap(swapEntries[swapEntries.length - 1], true);
  };

  const applySwap = (entry: RealMaterialSwapEntry, on: boolean) => {
    const { mat, enhanced, baseline } = entry;
    if (on) {
      if (enhanced.map !== undefined) mat.map = enhanced.map;
      if (enhanced.normalMap !== undefined) mat.normalMap = enhanced.normalMap;
      if (enhanced.roughnessMap !== undefined) mat.roughnessMap = enhanced.roughnessMap;
      if (enhanced.normalScale !== undefined) mat.normalScale.set(enhanced.normalScale, enhanced.normalScale);
      if (enhanced.roughness !== undefined) mat.roughness = enhanced.roughness;
      if (enhanced.metalness !== undefined) mat.metalness = enhanced.metalness;
      if (enhanced.envMapIntensity !== undefined) mat.envMapIntensity = enhanced.envMapIntensity;
      if (enhanced.color !== undefined) mat.color.setHex(enhanced.color);
    } else {
      mat.map = baseline.map;
      mat.normalMap = baseline.normalMap;
      mat.roughnessMap = baseline.roughnessMap;
      mat.normalScale.set(baseline.normalScaleX, baseline.normalScaleY);
      mat.roughness = baseline.roughness;
      mat.metalness = baseline.metalness;
      mat.envMapIntensity = baseline.envMapIntensity;
      mat.color.setHex(baseline.color);
    }
    mat.needsUpdate = true;
  };

  const registerReflective = (mat: THREE.MeshStandardMaterial, intensity = 1.25) => {
    reflectiveEntries.push({ mat, intensity, baseIntensity: mat.envMapIntensity });
    if (enabled) {
      const cached = pmremCache.get(activeBucket);
      if (cached) {
        mat.envMap = cached.texture;
        mat.envMapIntensity = intensity;
        mat.needsUpdate = true;
      }
    }
  };

  const bakeReflection = (bucketKey: string, force = false): boolean => {
    activeBucket = bucketKey;
    if (!enabled && !force) return false;
    const hit = pmremCache.get(bucketKey);
    if (hit && !force) {
      applyEnvToReflectives(hit.texture);
      return true;
    }

    if (!cachedHiddenForBake) {
      cachedHiddenForBake = getHiddenForBake();
    }
    const toHide = cachedHiddenForBake;
    const prevVis = toHide.map((o) => o.visible);
    for (let i = 0; i < toHide.length; i++) toHide[i].visible = false;

    const prevShadow = renderer.shadowMap.autoUpdate;
    const prevEnvMap = scene.environment;
    renderer.shadowMap.autoUpdate = false;
    onBeforeBake?.();
    try {
      cubeCam.update(renderer, scene);
      const baked = pmrem.fromCubemap(cubeRT.texture);
      if (hit) hit.dispose();
      pmremCache.set(bucketKey, baked);
      if (enabled) applyEnvToReflectives(baked.texture);
      return true;
    } catch {
      return false;
    } finally {
      onAfterBake?.();
      scene.environment = prevEnvMap;
      renderer.shadowMap.autoUpdate = prevShadow;
      for (let i = 0; i < toHide.length; i++) toHide[i].visible = prevVis[i];
    }
  };

  const setEnabled = (on: boolean) => {
    enabled = on;
    realMatGlassUniform.value = on ? 1.0 : 0.0;
    setWorldDetailMasterEnabled(on);
    for (let i = 0; i < swapEntries.length; i++) applySwap(swapEntries[i], on);
    if (on) {
      bakeReflection(activeBucket, false);
    } else {
      applyEnvToReflectives(null);
    }
  };

  const onSkyBucketChange = (bucketKey: string) => {
    activeBucket = bucketKey;
    if (enabled) {
      // One-shot lazy bake per sky bucket; zero per-frame cost!
      bakeReflection(bucketKey, false);
    }
  };

  const dispose = () => {
    pmremCache.forEach((rt) => rt.dispose());
    pmremCache.clear();
    cubeRT.dispose();
    pmrem.dispose();
  };

  return {
    get enabled() {
      return enabled;
    },
    setEnabled,
    registerSwap,
    registerReflective,
    bakeReflection,
    onSkyBucketChange,
    dispose,
  };
}
