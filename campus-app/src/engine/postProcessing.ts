import * as THREE from 'three';
import type { QualityConfig } from '../world/types';
import { createFilmstock } from './filmstock';

export interface PostProcessingPipeline {
  applyQuality: (cfg: QualityConfig) => void;
  setAoEnabled: (enabled: boolean) => void;
  isAoEnabled: () => boolean;
  resize: (width: number, height: number, dpr: number) => void;
  invalidate: () => void;
  render: (nightFactor: number, baseExposure: number, sunDir?: THREE.Vector3, sunColor?: THREE.Color, hour?: number) => void;
  setShaderEnhanced: (enabled: boolean) => void;
  isShaderEnhanced: () => boolean;
  setSunOccluder: (fn: (camPos: THREE.Vector3, sunDir: THREE.Vector3) => boolean) => void;
  getSceneStats: () => { calls: number; triangles: number };
  dispose: () => void;
}

/**
 * Replaces EffectComposer + 16-sample GTAOPass with mediastorm-style Filmstock HDR pipeline:
 * - Zero extra geometry passes for AO (reads main render's resolved DepthTexture at 1/2 res)
 * - 1/4-res dual-pass optical bloom
 * - NeutralToneMapping + IGN sensor dither
 * - Direct single-pass rendering on medium/low tiers for minimal GPU load
 */
export function createPostProcessing(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  initialConfig: QualityConfig,
  isMobile = false
): PostProcessingPipeline {
  let config = initialConfig;
  const film = createFilmstock(renderer);
  let aoEnabled = initialConfig.tier === 'ultra';
  let shaderEnhanced = true;
  let sceneCalls = 0;
  let sceneTriangles = 0;
  let sunOcclusionFn: ((camPos: THREE.Vector3, sunDir: THREE.Vector3) => boolean) | null = null;
  let sunOccVis = 1.0;
  let sunOccTimer = 0;
  let lastSunOccTarget = 1.0;
  const sunWorldTmp = new THREE.Vector3();
  const sunScreenTmp = new THREE.Vector2(0.5, 0.72);
  const sunColTmp = new THREE.Color(0xffd394);
  const camFwdTmp = new THREE.Vector3();

  const clampDpr = (width: number, height: number, cfg: QualityConfig, dprCap = window.devicePixelRatio || 1) => {
    const safeW = Math.max(1, width);
    const safeH = Math.max(1, height);
    const maxPixels = cfg.maxRenderWidth * (cfg.maxRenderWidth * (9 / 16));
    const pixelCapDpr = Math.sqrt(maxPixels / (safeW * safeH));
    return Math.max(0.75, Math.min(dprCap, cfg.maxDpr, cfg.maxRenderWidth / safeW, pixelCapDpr));
  };

  const syncSize = (width: number, height: number, dpr: number) => {
    const eff = clampDpr(width, height, config, dpr);
    renderer.setPixelRatio(eff);
    renderer.setSize(width, height);
    if (film.supported && config.bloom) {
      film.resize(Math.max(2, Math.floor(width * eff)), Math.max(2, Math.floor(height * eff)), config.msaaSamples);
    }
  };

  const applyQuality = (cfg: QualityConfig) => {
    config = cfg;
    aoEnabled = cfg.tier === 'ultra';
    renderer.shadowMap.enabled = cfg.shadows;
    syncSize(window.innerWidth, window.innerHeight, clampDpr(window.innerWidth, window.innerHeight, cfg));
  };

  applyQuality(initialConfig);

  return {
    applyQuality,
    setAoEnabled: (enabled: boolean) => {
      aoEnabled = enabled;
    },
    isAoEnabled: () => aoEnabled,
    resize: syncSize,
    invalidate: () => {
      film.invalidate();
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      syncSize(w, h, clampDpr(w, h, config));
    },
    render: (nightFactor, baseExposure, sunDir, sunColor, hour = 12.5) => {
      renderer.toneMappingExposure = baseExposure;
      if (film.supported && config.bloom) {
        const dawnG = 1.0 - THREE.MathUtils.clamp(Math.abs(hour - 7.2) / 1.5, 0, 1);
        const duskG = 1.0 - THREE.MathUtils.clamp(Math.abs(hour - 17.9) / 1.85, 0, 1);
        const goldenF = Math.max(dawnG * 0.28, duskG);
        if (sunColor) sunColTmp.copy(sunColor);

        let sunVis = 0;
        if (sunDir && shaderEnhanced) {
          camera.getWorldDirection(camFwdTmp);
          const sunDot = camFwdTmp.dot(sunDir);
          const alignVis = THREE.MathUtils.smoothstep(sunDot, -0.05, 0.55);
          const elevVis = THREE.MathUtils.smoothstep(sunDir.y, 0.01, 0.20);
          sunOccTimer++;
          if (sunOcclusionFn && sunOccTimer % 2 === 1) {
            lastSunOccTarget = sunOcclusionFn(camera.position, sunDir) ? 0.0 : 1.0;
          }
          sunOccVis += (lastSunOccTarget - sunOccVis) * 0.22;
          sunVis = (1.0 - nightFactor * 0.85) * alignVis * elevVis * sunOccVis;
          sunWorldTmp.copy(camera.position).addScaledVector(sunDir, 1200).project(camera);
          sunScreenTmp.set(sunWorldTmp.x * 0.5 + 0.5, sunWorldTmp.y * 0.5 + 0.5);
        }

        const isDesktopUltra = !isMobile && config.tier === 'ultra';
        const st = film.render({
          scene,
          camera,
          bloom: config.bloom,
          aoEnabled: aoEnabled && config.cinematicPost,
          aoHigh: isDesktopUltra,
          sharpen: isDesktopUltra && shaderEnhanced ? 0.22 : 0.0,
          enhanced: shaderEnhanced,
          golden: goldenF,
          night: nightFactor,
          sunScreen: sunScreenTmp,
          sunColor: sunColTmp,
          sunVis,
          fogColor: scene.fog instanceof THREE.FogExp2 || scene.fog instanceof THREE.Fog ? scene.fog.color : undefined,
        });
        sceneCalls = st.calls;
        sceneTriangles = st.triangles;
      } else {
        renderer.toneMappingExposure = baseExposure * 1.04;
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
        sceneCalls = renderer.info.render.calls;
        sceneTriangles = renderer.info.render.triangles;
      }
    },
    setShaderEnhanced: (enabled: boolean) => {
      shaderEnhanced = enabled;
    },
    isShaderEnhanced: () => shaderEnhanced,
    setSunOccluder: (fn) => {
      sunOcclusionFn = fn;
    },
    getSceneStats: () => ({ calls: sceneCalls, triangles: sceneTriangles }),
    dispose: () => film.dispose(),
  };
}
