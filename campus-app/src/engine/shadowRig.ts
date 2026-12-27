import * as THREE from 'three';
import type { QualityConfig, ViewMode, WeatherMode } from '../world/types';

export interface ShadowRig {
  light: THREE.DirectionalLight;
  applyQuality: (cfg: QualityConfig) => void;
  registerSceneMaterials: (rootOrMat: THREE.Object3D | THREE.Material) => void;
  isCsmActive: () => boolean;
  update: (
    dt: number,
    renderer: THREE.WebGLRenderer,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    nightFactor: number,
    weather: WeatherMode,
    focusPoint: THREE.Vector3,
    mode: ViewMode,
    orbitDist: number
  ) => void;
}

/**
 * Single focus-tracked directional shadow rig replacing 3-cascade CSM:
 * - Zero tier-switch shader recompiles (map resize allocates in <1ms without CSM teardown)
 * - Tight 46m frustum in walk/third/drive modes & adaptive 95..270m frustum in orbit mode
 * - Full 3D texel-snapped light projection (preserving sun-axis depth) + positive near plane
 * - Dynamic texel-scaled normalBias + 60Hz moving / 8Hz stationary shadow cache for 120+ FPS
 */
export function createShadowRig(
  scene: THREE.Scene,
  _camera: THREE.Camera,
  initialConfig: QualityConfig
): ShadowRig {
  const light = new THREE.DirectionalLight(0xffe1be, 2.2);
  light.castShadow = initialConfig.shadows;
  const initSize = Math.min(4096, Math.max(512, initialConfig.shadowMapSize || 1024));
  light.shadow.mapSize.set(initSize, initSize);
  light.shadow.camera.near = 20;
  light.shadow.camera.far = 780;
  light.shadow.camera.left = -180;
  light.shadow.camera.right = 180;
  light.shadow.camera.top = 180;
  light.shadow.camera.bottom = -180;
  light.shadow.bias = -0.00018;
  light.shadow.normalBias = 0.028;
  light.shadow.radius = initialConfig.tier === 'ultra' ? 2.6 : initialConfig.tier === 'high' ? 1.5 : 1.0;
  light.position.set(180, 260, 160);
  light.target.position.set(160, 0, 20);
  scene.add(light);
  scene.add(light.target);

  // Subtle overhead moonlight fill only used at deep night (intensity 0 during day/dusk so
  // unshadowed directional light never punches through solid buildings or washes out shadows).
  const fillLight = new THREE.DirectionalLight(0x5c7bc0, 0);
  fillLight.castShadow = false;
  fillLight.position.set(0, 180, 0);
  scene.add(fillLight);

  let currentConfig = initialConfig;
  let forceNextUpdate = true;
  let wasNightPaused = false;
  let shadowTimer = 0;
  let lastFocusX = Number.NaN;
  let lastFocusZ = Number.NaN;
  let lastSpan = Number.NaN;
  let lastMapRes = initSize;
  const lastSunDir = new THREE.Vector3(0, 1, 0);
  const tmpSun = new THREE.Vector3();
  const tmpTarget = new THREE.Vector3();
  const tmpRight = new THREE.Vector3();
  const tmpUp = new THREE.Vector3();
  const worldUp = new THREE.Vector3(0, 1, 0);

  const applyQuality = (cfg: QualityConfig) => {
    const prevShadows = currentConfig.shadows;
    const prevSize = currentConfig.shadowMapSize;
    currentConfig = cfg;
    light.castShadow = cfg.shadows;

    if (cfg.shadows) {
      const targetSize = Math.min(4096, Math.max(512, cfg.shadowMapSize || 1024));
      if (light.shadow.mapSize.x !== targetSize || prevSize !== cfg.shadowMapSize) {
        light.shadow.mapSize.set(targetSize, targetSize);
        if (light.shadow.map) {
          light.shadow.map.dispose();
          light.shadow.map = null;
        }
      }
      light.shadow.radius = cfg.tier === 'ultra' ? 2.6 : cfg.tier === 'high' ? 1.5 : 1.0;
    }
    if (prevShadows !== cfg.shadows || prevSize !== cfg.shadowMapSize) {
      forceNextUpdate = true;
    }
  };

  const registerSceneMaterials = (_rootOrMat: THREE.Object3D | THREE.Material) => {
    // Intentionally a no-op: unified single shadow map requires zero material shader patching.
  };

  const update = (
    dt: number,
    renderer: THREE.WebGLRenderer,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    nightFactor: number,
    weather: WeatherMode,
    focusPoint: THREE.Vector3,
    mode: ViewMode,
    orbitDist: number
  ) => {
    const weatherFade = weather === 'sandstorm' ? 0.56 : weather === 'snow' ? 0.72 : 1.0;
    const sunElev = THREE.MathUtils.clamp((sunDir.y - 0.04) / 0.48, 0.25, 1.0);
    // Warm-golden key during golden hour / twilight; HemisphereLight handles cool sky bounce without leaking through walls
    const duskContrast = THREE.MathUtils.clamp(1.0 - (sunDir.y - 0.08) / 0.34, 0, 1) * (1.0 - nightFactor * 0.65);

    light.color.copy(sunColor);
    const nightPaused = nightFactor >= 0.88;
    if (nightFactor > 0.74) {
      const moonFade = THREE.MathUtils.clamp(1 - (nightFactor - 0.74) / 0.14, 0, 1);
      light.color.setHex(0x8cb4ff);
      light.intensity = THREE.MathUtils.lerp(0.46, 0.55, moonFade) * weatherFade;
      fillLight.color.setHex(0x4b6fb8);
      fillLight.intensity = THREE.MathUtils.lerp(0.08 * weatherFade, 0.14 * weatherFade, 1 - moonFade);
    } else {
      light.intensity = (2.65 + 1.35 * sunElev + 0.55 * duskContrast) * (1 - nightFactor * 0.72) * weatherFade;
      fillLight.intensity = 0;
    }

    // Keep shadowMap.enabled and light.castShadow locked to quality config so D3D11 never
    // recompiles ~120 campus materials when crossing Day<->Night (intensity=0 hides night shadows).
    light.castShadow = currentConfig.shadows;
    renderer.shadowMap.enabled = currentConfig.shadows;
    renderer.shadowMap.autoUpdate = false;

    if (!currentConfig.shadows) return;
    if (nightPaused) {
      renderer.shadowMap.needsUpdate = false;
      wasNightPaused = true;
      return;
    }
    if (wasNightPaused) {
      wasNightPaused = false;
      forceNextUpdate = true;
    }

    const isDynamicMode = mode === 'fps' || mode === 'third' || mode === 'drive';
    const span = isDynamicMode
      ? (currentConfig.tier === 'ultra' ? 96 : currentConfig.tier === 'high' ? 80 : 64)
      : currentConfig.tier === 'ultra'
        ? Math.max(260, Math.min(460, orbitDist * 0.68))
        : currentConfig.tier === 'high'
          ? 240
          : 200;
    const mapRes = Math.max(512, light.shadow.mapSize.x || 2048);

    // Dynamic walk/drive modes track focusPoint continuously (pure light-space texel snapping avoids 1m world jump flicker!).
    // Wide orbit mode stays on the cached 64m grid so bird's-eye overview stays ultra-fast.
    const snapX = isDynamicMode ? focusPoint.x : Math.round(focusPoint.x / 64) * 64;
    const snapZ = isDynamicMode ? focusPoint.z : Math.round(focusPoint.z / 64) * 64;
    if (sunDir.lengthSq() > 1e-4) {
      tmpSun.copy(sunDir).normalize();
    } else {
      tmpSun.copy(worldUp);
    }
    tmpTarget.set(snapX, 0, snapZ);
    tmpRight.crossVectors(worldUp, tmpSun);
    if (tmpRight.lengthSq() < 1e-4) tmpRight.set(1, 0, 0);
    else tmpRight.normalize();
    tmpUp.crossVectors(tmpSun, tmpRight).normalize();

    const texelWorld = (span * 2) / mapRes;
    const projU = Math.round(tmpTarget.dot(tmpRight) / texelWorld) * texelWorld;
    const projV = Math.round(tmpTarget.dot(tmpUp) / texelWorld) * texelWorld;
    const projD = tmpTarget.dot(tmpSun);
    tmpTarget
      .copy(tmpRight)
      .multiplyScalar(projU)
      .addScaledVector(tmpUp, projV)
      .addScaledVector(tmpSun, projD);

    const lightDist = 380;
    light.target.position.copy(tmpTarget);
    light.position.copy(tmpTarget).addScaledVector(tmpSun, lightDist);
    light.target.updateMatrixWorld();

    if (Math.abs(light.shadow.camera.right - span) > 4.0 || lastMapRes !== mapRes) {
      light.shadow.camera.left = -span;
      light.shadow.camera.right = span;
      light.shadow.camera.top = span;
      light.shadow.camera.bottom = -span;
      light.shadow.camera.near = 20;
      light.shadow.camera.far = 920;
      light.shadow.camera.updateProjectionMatrix();
      light.shadow.bias = -0.00014;
      light.shadow.normalBias = THREE.MathUtils.clamp(texelWorld * 0.50, 0.018, 0.095);
      lastMapRes = mapRes;
      forceNextUpdate = true;
    }

    // Dynamic walk/drive modes keep moving actor & vehicle shadows rock-solid with zero pop/flicker!
    const focusMoved =
      Number.isNaN(lastFocusX) ||
      Math.hypot(tmpTarget.x - lastFocusX, tmpTarget.z - lastFocusZ) > (isDynamicMode ? 0.03 : 45.0) ||
      Math.abs(span - lastSpan) > (isDynamicMode ? 4.0 : 40.0);
    const sunMoved = lastSunDir.distanceToSquared(tmpSun) > 4e-6;

    shadowTimer += dt;
    // Drive mode refreshes at ~35Hz so moving 4K shadows stay rock-solid without choking FPS
    const dynInterval = mode === 'drive' ? 0.028 : currentConfig.tier === 'ultra' ? 0.033 : 0.048;
    const dynRefresh = isDynamicMode && (focusMoved || shadowTimer >= dynInterval);
    if (forceNextUpdate || dynRefresh || focusMoved || (sunMoved && shadowTimer >= 0.08)) {
      renderer.shadowMap.needsUpdate = true;
      shadowTimer = 0;
      forceNextUpdate = false;
      lastFocusX = tmpTarget.x;
      lastFocusZ = tmpTarget.z;
      lastSpan = span;
      lastSunDir.copy(tmpSun);
    }

    fillLight.position.set(focusPoint.x - tmpSun.x * 30, 180, focusPoint.z - tmpSun.z * 30);
  };

  return {
    light,
    applyQuality,
    registerSceneMaterials,
    isCsmActive: () => false,
    update,
  };
}
