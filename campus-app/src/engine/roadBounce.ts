import * as THREE from 'three';
import type { QualityTier } from '../world/types';

export interface RoadBounceCullGroup {
  obj: THREE.Object3D;
  box: THREE.Box3;
  maxDist?: number;
}

export interface RoadBounceHandle {
  uniforms: {
    uBounceMap: { value: THREE.Texture | null };
    uBounceTransform: { value: THREE.Matrix4 };
    uBounceReady: { value: number };
  };
  update: (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    tier: QualityTier,
    isMobile: boolean,
    roadY?: number,
    hideList?: THREE.Object3D[],
    allowRender?: boolean,
    cullGroups?: RoadBounceCullGroup[]
  ) => void;
  invalidate: () => void;
  getLastPassStats: () => { calls: number; triangles: number; width: number; height: number; active: boolean };
  dispose: () => void;
}

const _plane = new THREE.Plane();
const _normal = new THREE.Vector3(0, 1, 0);
const _point = new THREE.Vector3(0, 0.205, 0);
const _dir = new THREE.Vector3();
const _clip = new THREE.Vector4();
const _q = new THREE.Vector4();
const _up = new THREE.Vector3(0, 1, 0);
const _bufSize = new THREE.Vector2();
const _savedVis: boolean[] = [];
const _savedCullVis: boolean[] = [];

/**
 * Half-resolution oblique-clipped planar reflector for rain-kissed asphalt puddles
 * (adapted from mediastorm-campus/game/bounce.js).
 * Only renders when camera is near ground (y < 18m) on ultra/high desktop tiers.
 */
export function createRoadBounce(renderer: THREE.WebGLRenderer): RoadBounceHandle {
  const isHalf =
    renderer.extensions.has('EXT_color_buffer_float') ||
    renderer.extensions.has('EXT_color_buffer_half_float');
  const rt = new THREE.WebGLRenderTarget(4, 4, {
    type: isHalf ? THREE.HalfFloatType : THREE.UnsignedByteType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    stencilBuffer: false,
  });
  const mirror = new THREE.PerspectiveCamera();
  const uniforms = {
    uBounceMap: { value: rt.texture as THREE.Texture | null },
    uBounceTransform: { value: new THREE.Matrix4() },
    uBounceReady: { value: 0 },
  };
  let frameTick = 0;
  let lastPassCalls = 0;
  let lastPassTris = 0;
  let lastWidth = 0;
  let lastHeight = 0;
  const lastCamPos = new THREE.Vector3(NaN, NaN, NaN);
  const lastCamQuat = new THREE.Quaternion();

  const placeMirrorCamera = (c: THREE.PerspectiveCamera, roadY: number): boolean => {
    _point.set(c.position.x, roadY, c.position.z);
    const h = c.position.y - roadY;
    if (h < 0.12) return false;
    mirror.position.set(c.position.x, roadY - h, c.position.z);
    mirror.up.copy(_up).applyQuaternion(c.quaternion).reflect(_normal);
    c.getWorldDirection(_dir).reflect(_normal).add(mirror.position);
    mirror.lookAt(_dir);
    mirror.near = c.near;
    mirror.far = Math.min(c.far, 150);
    mirror.fov = c.fov;
    mirror.aspect = c.aspect;
    mirror.updateMatrixWorld();
    mirror.updateProjectionMatrix();
    uniforms.uBounceTransform.value.multiplyMatrices(mirror.projectionMatrix, mirror.matrixWorldInverse);

    _plane.setFromNormalAndCoplanarPoint(_normal, _point);
    _plane.constant -= 0.015;
    _plane.applyMatrix4(mirror.matrixWorldInverse);
    _clip.set(_plane.normal.x, _plane.normal.y, _plane.normal.z, _plane.constant);
    const p = mirror.projectionMatrix.elements;
    _q.set(
      (Math.sign(_clip.x) + p[8]) / p[0],
      (Math.sign(_clip.y) + p[9]) / p[5],
      -1,
      (1 + p[10]) / p[14]
    );
    const f = _clip.dot(_q);
    if (f <= 0.001) return false;
    _clip.multiplyScalar(2 / f);
    p[2] = _clip.x;
    p[6] = _clip.y;
    p[10] = _clip.z + 1 - 0.000056;
    p[14] = _clip.w;
    mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();
    return true;
  };

  const update: RoadBounceHandle['update'] = (r, scene, camera, tier, isMobile, roadY = 0.205, hideList = [], allowRender = true, cullGroups) => {
    const active = !isMobile && (tier === 'ultra' || tier === 'high') && camera.position.y < 20.0;
    if (!active) {
      uniforms.uBounceReady.value = 0;
      lastPassCalls = 0;
      lastPassTris = 0;
      return;
    }
    const isDesktopUltra = !isMobile && tier === 'ultra';
    // Strictly obey even/odd stagger with water Reflector on ALL tiers (including desktop ultra)
    if (!allowRender && uniforms.uBounceReady.value > 0.5) return;
    frameTick++;
    const movedSq = camera.position.distanceToSquared(lastCamPos);
    const rotDot = Math.abs(camera.quaternion.dot(lastCamQuat));
    const isMoving = Number.isNaN(lastCamPos.x) || movedSq > 0.0016 || rotDot < 0.999992;
    const isFast = Number.isNaN(lastCamPos.x) || movedSq >= 0.09;
    // Desktop ultra renders on every allowed odd frame when moving (2-frame cadence with water) & every 12th when stationary
    if (uniforms.uBounceReady.value > 0.5) {
      if (isDesktopUltra) {
        if (!isMoving && frameTick % 12 !== 0) return;
      } else {
        if (!isMoving && frameTick % 12 !== 0) return;
        if (isMoving && !isFast && frameTick % 3 !== 0) return;
        if (isFast && frameTick % 2 !== 0) return;
      }
    }

    if (!placeMirrorCamera(camera, roadY)) {
      uniforms.uBounceReady.value = 0;
      return;
    }
    r.getDrawingBufferSize(_bufSize);
    const scale = isDesktopUltra ? 0.45 : 0.14;
    const maxW = isDesktopUltra ? 768 : 224;
    const maxH = isDesktopUltra ? 432 : 126;
    const w = Math.max(64, Math.min(maxW, Math.ceil(_bufSize.x * scale)));
    const h = Math.max(64, Math.min(maxH, Math.ceil(_bufSize.y * scale)));
    if (rt.width !== w || rt.height !== h) rt.setSize(w, h);

    _savedVis.length = hideList.length;
    for (let i = 0; i < hideList.length; i++) _savedVis[i] = hideList[i].visible;
    const cgLen = cullGroups ? cullGroups.length : 0;
    _savedCullVis.length = cgLen;
    if (cullGroups) {
      for (let i = 0; i < cgLen; i++) {
        _savedCullVis[i] = cullGroups[i].obj.visible;
      }
    }
    const oldRT = r.getRenderTarget();
    const oldShadowNeeds = r.shadowMap.needsUpdate;
    try {
      for (let i = 0; i < hideList.length; i++) hideList[i].visible = false;
      if (cullGroups) {
        for (let i = 0; i < cgLen; i++) {
          const cg = cullGroups[i];
          if (cg.obj.visible && cg.box.distanceToPoint(camera.position) > (cg.maxDist ?? 165)) {
            cg.obj.visible = false;
          }
        }
      }
      r.shadowMap.needsUpdate = false;
      r.setRenderTarget(rt);
      r.render(scene, mirror);
      lastPassCalls = r.info.render.calls;
      lastPassTris = r.info.render.triangles;
      lastWidth = w;
      lastHeight = h;
      lastCamPos.copy(camera.position);
      lastCamQuat.copy(camera.quaternion);
      uniforms.uBounceReady.value = 1;
    } finally {
      for (let i = 0; i < hideList.length; i++) hideList[i].visible = _savedVis[i];
      if (cullGroups) {
        for (let i = 0; i < cgLen; i++) cullGroups[i].obj.visible = _savedCullVis[i];
      }
      r.setRenderTarget(oldRT);
      r.shadowMap.needsUpdate = oldShadowNeeds;
    }
  };

  return {
    uniforms,
    update,
    invalidate: () => {
      uniforms.uBounceReady.value = 0;
      lastCamPos.set(NaN, NaN, NaN);
      frameTick = 0;
      lastPassCalls = 0;
      lastPassTris = 0;
    },
    getLastPassStats: () => ({
      calls: lastPassCalls,
      triangles: lastPassTris,
      width: lastWidth,
      height: lastHeight,
      active: uniforms.uBounceReady.value > 0.5,
    }),
    dispose: () => rt.dispose(),
  };
}
