import * as THREE from 'three';
import type { QualityTier } from '../world/types';

export type PbrSetId =
  | 'asphalt'
  | 'plaster'
  | 'granite'
  | 'grass'
  | 'marble'
  | 'brick'
  | 'wood'
  | 'roof';

type PbrChannel = 'diff' | 'nor' | 'rough';

export interface AttachPbrOptions {
  repeatX?: number;
  repeatY?: number;
  useDiff?: boolean;
  useNormal?: boolean;
  useRough?: boolean;
  normalScale?: number;
  roughness?: number;
  metalness?: number;
  colorTint?: number;
}

interface AttachedMaterialEntry {
  mat: THREE.MeshStandardMaterial;
  normalMap: THREE.Texture | null;
  roughnessMap: THREE.Texture | null;
}

const PBR_BASE_URL = './assets/pbr';
const loader = new THREE.TextureLoader();

const baseTexCache = new Map<string, THREE.Texture>();
const allPbrTextures: THREE.Texture[] = [];
const attachedEntries: AttachedMaterialEntry[] = [];
const pbrLoadListeners: Array<() => void> = [];

export function onPbrBaseLoaded(cb: () => void): void {
  pbrLoadListeners.push(cb);
}

export function getAllPbrTextures(): readonly THREE.Texture[] {
  return allPbrTextures;
}

let activeAnisotropy = 8;
let currentTier: QualityTier = 'ultra';

function isImgReady(img: unknown): boolean {
  if (!img) return false;
  if (typeof HTMLImageElement !== 'undefined' && img instanceof HTMLImageElement) {
    return img.complete && img.naturalWidth > 0;
  }
  return true;
}

function getBaseTexture(id: PbrSetId, ch: PbrChannel): THREE.Texture {
  const key = `${id}_${ch}`;
  const hit = baseTexCache.get(key);
  if (hit) return hit;
  const tex = loader.load(`${PBR_BASE_URL}/${key}.webp`, () => {
    for (let i = 0; i < pbrLoadListeners.length; i++) pbrLoadListeners[i]();
  });
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = ch === 'diff' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = activeAnisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  baseTexCache.set(key, tex);
  allPbrTextures.push(tex);
  return tex;
}

/**
 * Returns the single shared GPU Texture handles for an offline Poly Haven CC0 PBR set.
 * Zero Texture.clone() duplication: per-material tiling is applied via shader uniform in attachPbrSet().
 */
export function getPbrMaps(id: PbrSetId): {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
} {
  return {
    map: getBaseTexture(id, 'diff'),
    normalMap: getBaseTexture(id, 'nor'),
    roughnessMap: getBaseTexture(id, 'rough'),
  };
}

/**
 * Injects lightweight per-material UV repeat scaling for shared base PBR textures
 * so different repeatX/repeatY materials strictly reuse ONE WebGLTexture handle per image.
 */
function attachSharedPbrRepeat<T extends THREE.MeshStandardMaterial>(
  mat: T,
  rx: number,
  ry: number,
  scaleDiffMap: boolean
): void {
  if (rx === 1 && ry === 1) return;
  const prevCompile = mat.onBeforeCompile;
  const prevKeyFn = mat.customProgramCacheKey;
  const diffFlag = scaleDiffMap ? 1 : 0;
  mat.customProgramCacheKey = () => {
    const baseKey = prevKeyFn ? prevKeyFn.call(mat) : 'std';
    return `${baseKey}-pbrrep-d${diffFlag}`;
  };
  mat.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile.call(mat, shader, renderer);
    shader.uniforms.uPbrRepeat = { value: new THREE.Vector2(rx, ry) };
    if (!shader.vertexShader.includes('uPbrRepeat')) {
      shader.vertexShader = 'uniform vec2 uPbrRepeat;\n' + shader.vertexShader;
      const diffChunk = scaleDiffMap
        ? `#ifdef USE_MAP\n  vMapUv *= uPbrRepeat;\n#endif\n`
        : '';
      shader.vertexShader = shader.vertexShader.replace(
        '#include <uv_vertex>',
        `
        #include <uv_vertex>
        ${diffChunk}
        #ifdef USE_NORMALMAP
          vNormalMapUv *= uPbrRepeat;
        #endif
        #ifdef USE_ROUGHNESSMAP
          vRoughnessMapUv *= uPbrRepeat;
        #endif
        `
      );
    }
  };
}

/**
 * Attaches an offline CC0 Poly Haven PBR texture set onto a MeshStandard/MeshPhysical material,
 * preserving albedo brightness when `useDiff` is false (e.g. crisp sunlit Xinjiang concrete walls),
 * sharing strictly ONE GPU Texture per image, and registering normal/roughness maps for runtime tier scaling.
 */
export function attachPbrSet<T extends THREE.MeshStandardMaterial>(
  mat: T,
  id: PbrSetId,
  opts: AttachPbrOptions = {}
): T {
  const rx = +(opts.repeatX ?? 1).toFixed(3);
  const ry = +(opts.repeatY ?? 1).toFixed(3);
  const maps = getPbrMaps(id);

  if (opts.useDiff) {
    mat.map = maps.map;
  }
  const nMap = opts.useNormal === false ? null : maps.normalMap;
  const rMap = opts.useRough === false ? null : maps.roughnessMap;

  if (nMap) {
    const ns = opts.normalScale ?? 0.5;
    mat.normalScale.set(ns, ns);
  }
  if (opts.roughness !== undefined) mat.roughness = opts.roughness;
  if (opts.metalness !== undefined) mat.metalness = opts.metalness;
  if (opts.colorTint !== undefined) mat.color.setHex(opts.colorTint);

  attachedEntries.push({ mat, normalMap: nMap, roughnessMap: rMap });

  if (currentTier === 'low') {
    mat.normalMap = null;
    mat.roughnessMap = null;
  } else {
    mat.normalMap = nMap;
    mat.roughnessMap = rMap;
  }

  attachSharedPbrRepeat(mat, rx, ry, Boolean(opts.useDiff));
  mat.needsUpdate = true;
  return mat;
}

/**
 * Updates anisotropy and toggles optional normal/roughness maps across all registered PBR materials
 * without recompiling non-PBR stylized materials unnecessarily.
 */
export function setPbrQuality(tier: QualityTier, anisotropy: number): void {
  const prevTier = currentTier;
  currentTier = tier;
  activeAnisotropy = Math.max(1, Math.min(16, Math.round(anisotropy)));

  for (let i = 0; i < allPbrTextures.length; i++) {
    const tex = allPbrTextures[i];
    if (tex.anisotropy !== activeAnisotropy) {
      tex.anisotropy = activeAnisotropy;
      if (isImgReady(tex.image)) tex.needsUpdate = true;
    }
  }

  const wasLow = prevTier === 'low';
  const isLow = tier === 'low';
  if (wasLow !== isLow) {
    for (let i = 0; i < attachedEntries.length; i++) {
      const entry = attachedEntries[i];
      entry.mat.normalMap = isLow ? null : entry.normalMap;
      entry.mat.roughnessMap = isLow ? null : entry.roughnessMap;
      entry.mat.needsUpdate = true;
    }
  }
}
