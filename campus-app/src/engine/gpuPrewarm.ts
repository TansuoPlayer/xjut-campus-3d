import * as THREE from 'three';
import { yieldToMain } from './stylizedSky';

export interface GpuPrewarmStats {
  queued: number;
  deferred: number;
  compiling: number;
  ready: boolean;
}

const MAT_TEX_KEYS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'bumpMap',
  'emissiveMap',
  'alphaMap',
  'aoMap',
  'lightMap',
] as const;

function isTextureReady(tex: THREE.Texture): boolean {
  const img = tex.image as
    | { complete?: boolean; naturalWidth?: number; width?: number; data?: unknown }
    | undefined
    | null;
  if (!img) return false;
  if (typeof HTMLImageElement !== 'undefined' && img instanceof HTMLImageElement) {
    return img.complete && img.naturalWidth > 0;
  }
  if ('data' in img && img.data) return true;
  return typeof img.width === 'number' && img.width > 0;
}

/**
 * Eliminates first-visibility mid-drive shader compile & gl.texImage2D stalls by running
 * parallel `renderer.compileAsync` plus frame-sliced `renderer.initTexture` uploads during startup.
 */
export function createGpuPrewarmer(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera
) {
  const warmedTextures = new WeakSet<THREE.Texture>();
  const queuedSet = new WeakSet<THREE.Texture>();
  const textureQueue: THREE.Texture[] = [];
  const deferredTextures = new Set<THREE.Texture>();
  let activeCompiles = 0;
  let pumping = false;
  let disposed = false;
  let retryTimer: number | null = null;
  let startTimer: number | null = null;
  let warmDrawTimer: number | null = null;
  let warmDrawPending = false;
  let warmDrawCount = 0;
  let warmRT: THREE.WebGLRenderTarget | null = null;

  const enqueueTexture = (tex: THREE.Texture | null | undefined) => {
    if (!tex || !tex.isTexture || warmedTextures.has(tex) || queuedSet.has(tex)) return;
    queuedSet.add(tex);
    textureQueue.push(tex);
  };

  const enqueueMaterial = (mat: THREE.Material | null | undefined) => {
    if (!mat) return;
    const rec = mat as unknown as Record<string, unknown>;
    for (let i = 0; i < MAT_TEX_KEYS.length; i++) {
      const val = rec[MAT_TEX_KEYS[i]];
      if (val && typeof val === 'object' && (val as THREE.Texture).isTexture) {
        enqueueTexture(val as THREE.Texture);
      }
    }
    if ((mat as THREE.ShaderMaterial).isShaderMaterial) {
      const uniforms = (mat as THREE.ShaderMaterial).uniforms;
      if (uniforms) {
        const keys = Object.keys(uniforms);
        for (let i = 0; i < keys.length; i++) {
          const v = uniforms[keys[i]]?.value as THREE.Texture | undefined;
          if (v && v.isTexture) enqueueTexture(v);
        }
      }
    }
  };

  const pumpQueue = async () => {
    if (pumping || disposed) return;
    pumping = true;
    try {
      while (textureQueue.length > 0 && !disposed) {
        await yieldToMain();
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        if (disposed) break;
        const sliceStart = performance.now();
        let uploaded = 0;
        while (textureQueue.length > 0 && uploaded < 3 && performance.now() - sliceStart < 2.2) {
          const tex = textureQueue.shift()!;
          queuedSet.delete(tex);
          if (warmedTextures.has(tex)) continue;
          if (!isTextureReady(tex)) {
            deferredTextures.add(tex);
            continue;
          }
          renderer.initTexture(tex);
          warmedTextures.add(tex);
          uploaded++;
        }
      }
    } finally {
      pumping = false;
    }
  };

  const flushDeferred = () => {
    if (disposed || deferredTextures.size === 0) return;
    let woke = 0;
    for (const tex of deferredTextures) {
      if (isTextureReady(tex)) {
        deferredTextures.delete(tex);
        enqueueTexture(tex);
        woke++;
      }
    }
    if (woke > 0 && textureQueue.length > 0) {
      void pumpQueue();
    }
  };

  const runWarmDraw = () => {
    // Eliminated redundant 64x64 4x MSAA full-scene un-hide hitch: startup Frame 1 already executes renderer.compile(scene, camera).
    warmDrawCount++;
  };

  const scheduleWarmDraw = (_delayMs = 240) => {
    if (disposed) return;
    warmDrawPending = false;
    runWarmDraw();
  };

  const warmObject = (rootOrMat: THREE.Object3D | THREE.Material) => {
    if (disposed) return;
    if ((rootOrMat as THREE.Material).isMaterial) {
      enqueueMaterial(rootOrMat as THREE.Material);
      if (textureQueue.length > 0) void pumpQueue();
      return;
    }
    const obj = rootOrMat as THREE.Object3D;
    obj.traverse((child) => {
      const sk = child as THREE.SkinnedMesh;
      if (sk.isSkinnedMesh && sk.skeleton) {
        if (!sk.skeleton.boneTexture) sk.skeleton.computeBoneTexture();
        enqueueTexture(sk.skeleton.boneTexture);
      }
      const mat = (child as THREE.Mesh).material;
      if (!mat) return;
      if (Array.isArray(mat)) {
        for (let i = 0; i < mat.length; i++) enqueueMaterial(mat[i]);
      } else {
        enqueueMaterial(mat);
      }
    });
    if (textureQueue.length > 0) void pumpQueue();

    try {
      renderer.compile(obj, camera, scene);
    } catch {
      // Ignore compile errors on disposed or context-lost sessions
    }
    scheduleWarmDraw(240);
  };

  const warmAllNow = async (budgetMs = 14) => {
    if (disposed) return;
    scene.traverse((child) => {
      const sk = child as THREE.SkinnedMesh;
      if (sk.isSkinnedMesh && sk.skeleton) {
        if (!sk.skeleton.boneTexture) sk.skeleton.computeBoneTexture();
        enqueueTexture(sk.skeleton.boneTexture);
      }
      const mat = (child as THREE.Mesh).material;
      if (!mat) return;
      if (Array.isArray(mat)) {
        for (let i = 0; i < mat.length; i++) enqueueMaterial(mat[i]);
      } else {
        enqueueMaterial(mat);
      }
    });

    try {
      renderer.compile(scene, camera);
    } catch {
      // Ignore compile errors on disposed or context-lost sessions
    }

    while (textureQueue.length > 0 && !disposed) {
      const sliceStart = performance.now();
      let uploaded = 0;
      while (textureQueue.length > 0 && uploaded < 12 && performance.now() - sliceStart < budgetMs) {
        const tex = textureQueue.shift()!;
        queuedSet.delete(tex);
        if (warmedTextures.has(tex)) continue;
        if (!isTextureReady(tex)) {
          deferredTextures.add(tex);
          continue;
        }
        renderer.initTexture(tex);
        warmedTextures.add(tex);
        uploaded++;
      }
      if (textureQueue.length > 0) {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      }
    }
    warmDrawCount++;
  };

  const warmTextures = (list: readonly THREE.Texture[]) => {
    if (disposed) return;
    for (let i = 0; i < list.length; i++) {
      enqueueTexture(list[i]);
    }
    if (textureQueue.length > 0) void pumpQueue();
  };

  const startInitialWarmup = (
    getCanvasTextures: () => readonly THREE.Texture[],
    getPbrTextures: () => readonly THREE.Texture[]
  ) => {
    if (disposed) return;
    warmTextures(getCanvasTextures());
    warmTextures(getPbrTextures());
    let ticks = 0;
    retryTimer = window.setInterval(() => {
      ticks++;
      flushDeferred();
      if (disposed || (deferredTextures.size === 0 && textureQueue.length === 0) || ticks >= 24) {
        if (retryTimer !== null) {
          window.clearInterval(retryTimer);
          retryTimer = null;
        }
      }
    }, 250);
  };

  const stats = (): GpuPrewarmStats => ({
    queued: textureQueue.length,
    deferred: deferredTextures.size,
    compiling: activeCompiles,
    ready: warmDrawCount > 0 && !warmDrawPending && textureQueue.length === 0 && deferredTextures.size === 0 && activeCompiles === 0,
  });

  const dispose = () => {
    disposed = true;
    if (startTimer !== null) {
      window.clearTimeout(startTimer);
      startTimer = null;
    }
    if (retryTimer !== null) {
      window.clearInterval(retryTimer);
      retryTimer = null;
    }
    if (warmDrawTimer !== null) {
      window.clearTimeout(warmDrawTimer);
      warmDrawTimer = null;
    }
    warmDrawPending = false;
    if (warmRT) {
      warmRT.dispose();
      warmRT = null;
    }
    textureQueue.length = 0;
    deferredTextures.clear();
  };

  return { warmObject, warmAllNow, warmTextures, flushDeferred, startInitialWarmup, stats, dispose };
}
