import * as THREE from 'three';

/**
 * Lightweight dynamic actor/vehicle contact shadow map (adapted from mediastorm body-shadow.js):
 * - Keeps the large 4K architectural shadow map cached & static (0.00ms when standing/orbiting)
 * - Uses a compact 1024x1024 frustum following the camera/player for crisp dynamic grounding
 */
export interface DynamicShadowHandle {
  update: (
    renderer: THREE.WebGLRenderer,
    sunDir: THREE.Vector3,
    focus: THREE.Vector3,
    enabled: boolean
  ) => void;
  getLight: () => THREE.DirectionalLight;
  dispose: () => void;
}

export function createDynamicBodyShadow(scene: THREE.Scene): DynamicShadowHandle {
  const light = new THREE.DirectionalLight(0xffffff, 0.0);
  light.castShadow = false;
  light.shadow.mapSize.set(1024, 1024);
  light.shadow.camera.left = -16;
  light.shadow.camera.right = 16;
  light.shadow.camera.top = 16;
  light.shadow.camera.bottom = -16;
  light.shadow.camera.near = 2;
  light.shadow.camera.far = 68;
  light.shadow.bias = -0.00025;
  light.shadow.normalBias = 0.022;
  scene.add(light);
  scene.add(light.target);

  // Subtle projected shadow plane tracking player/nearby cars when static map is wide
  const blobCanvas = document.createElement('canvas');
  blobCanvas.width = 64;
  blobCanvas.height = 64;
  const g = blobCanvas.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 4, 32, 32, 30);
  grad.addColorStop(0, 'rgba(10, 16, 26, 0.56)');
  grad.addColorStop(0.5, 'rgba(12, 18, 30, 0.28)');
  grad.addColorStop(1, 'rgba(12, 18, 30, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const blobTex = new THREE.CanvasTexture(blobCanvas);
  const blobMat = new THREE.MeshBasicMaterial({
    map: blobTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.65,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const blobGeo = new THREE.PlaneGeometry(1.15, 0.92);
  blobGeo.rotateX(-Math.PI / 2);
  const focusBlob = new THREE.Mesh(blobGeo, blobMat);
  focusBlob.visible = false;
  focusBlob.renderOrder = 3;
  focusBlob.userData.noGtao = true;
  scene.add(focusBlob);

  return {
    update: (_renderer, sunDir, focus, enabled) => {
      light.target.position.copy(focus);
      light.position.copy(focus).addScaledVector(sunDir, 28);
      focusBlob.visible = enabled && focus.y < 3.5;
      if (focusBlob.visible) {
        focusBlob.position.set(focus.x - sunDir.x * 0.16, Math.max(0.225, focus.y + 0.045), focus.z - sunDir.z * 0.16);
      }
    },
    getLight: () => light,
    dispose: () => {
      scene.remove(light, light.target, focusBlob);
      blobGeo.dispose();
      blobMat.dispose();
      blobTex.dispose();
      light.shadow.map?.dispose();
    },
  };
}
