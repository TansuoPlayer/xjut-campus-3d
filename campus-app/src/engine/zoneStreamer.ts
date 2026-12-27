import * as THREE from 'three';

export interface SpatialZoneSpec {
  id: string;
  bounds: THREE.Box3;
  group: THREE.Group;
  alwaysVisible?: boolean;
  build?: () => void;
}

interface ZoneEntry extends SpatialZoneSpec {
  built: boolean;
  active: boolean;
}

export interface ZoneStreamerStats {
  total: number;
  built: number;
  active: number;
  activeZones: string[];
  preloadedZones: string[];
}

/**
 * Spatial zone streaming controller:
 * - Immediate build & draw when zone intersects camera frustum (with +14deg look-ahead FOV)
 * - Hides out-of-frustum outer zones (`visible = false`, 0 draw calls)
 * - Lazily builds 1 nearest off-screen zone per idle frame when budget allows (`<= 4ms`)
 */
export class SpatialZoneStreamer {
  private zones: ZoneEntry[] = [];
  private frustum = new THREE.Frustum();
  private lookCam = new THREE.PerspectiveCamera();
  private projScreen = new THREE.Matrix4();
  private zoneCenterTmp = new THREE.Vector3();

  public register(spec: SpatialZoneSpec) {
    const built = !spec.build;
    spec.group.visible = Boolean(spec.alwaysVisible);
    this.zones.push({
      ...spec,
      built,
      active: Boolean(spec.alwaysVisible),
    });
  }

  public update(camera: THREE.PerspectiveCamera, budgetMs = 4.0) {
    // Construct +14deg look-ahead frustum so turning the camera wakes bordering zones before popping
    this.lookCam.fov = Math.min(138, camera.fov + 14);
    this.lookCam.aspect = camera.aspect;
    this.lookCam.near = camera.near;
    this.lookCam.far = Math.max(camera.far, 2800);
    this.lookCam.position.copy(camera.position);
    this.lookCam.quaternion.copy(camera.quaternion);
    this.lookCam.updateMatrixWorld(true);
    this.lookCam.updateProjectionMatrix();
    this.projScreen.multiplyMatrices(this.lookCam.projectionMatrix, this.lookCam.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projScreen);

    let budgetUsed = 0;

    // 1) Visible zones in frustum -> ensure built & active immediately
    for (let i = 0; i < this.zones.length; i++) {
      const z = this.zones[i];
      if (z.alwaysVisible) {
        if (!z.built && z.build) {
          z.build();
          z.built = true;
        }
        z.group.visible = true;
        z.active = true;
        continue;
      }
      const inView = this.frustum.intersectsBox(z.bounds);
      if (inView) {
        if (!z.built && z.build) {
          const t0 = performance.now();
          z.build();
          budgetUsed += performance.now() - t0;
          z.built = true;
        }
        z.group.visible = true;
        z.active = true;
      } else {
        z.group.visible = false;
        z.active = false;
      }
    }

    // 2) Idle background preload: build nearest unbuilt off-screen zone within frame budget
    if (budgetUsed < budgetMs * 0.65) {
      let best: ZoneEntry | null = null;
      let bestDistSq = Infinity;
      for (let i = 0; i < this.zones.length; i++) {
        const z = this.zones[i];
        if (z.built || !z.build) continue;
        z.bounds.getCenter(this.zoneCenterTmp);
        const dSq = camera.position.distanceToSquared(this.zoneCenterTmp);
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          best = z;
        }
      }
      if (best && best.build) {
        best.build();
        best.built = true;
        best.group.visible = this.frustum.intersectsBox(best.bounds);
        best.active = best.group.visible;
      }
    }
  }

  public async prewarmAllAsync(
    yieldToMain: () => Promise<void>,
    onBuilt?: (group: THREE.Group) => void
  ): Promise<void> {
    for (let i = 0; i < this.zones.length; i++) {
      const z = this.zones[i];
      if (z.built || !z.build) continue;
      await yieldToMain();
      if (z.built) continue;
      z.build();
      z.built = true;
      // Keep hidden until camera frustum activates it on the next update() tick
      z.group.visible = false;
      z.active = false;
      onBuilt?.(z.group);
    }
  }

  public stats(): ZoneStreamerStats {
    let built = 0;
    let active = 0;
    const activeZones: string[] = [];
    const preloadedZones: string[] = [];
    for (let i = 0; i < this.zones.length; i++) {
      const z = this.zones[i];
      if (z.built) {
        built++;
        preloadedZones.push(z.id);
      }
      if (z.active) {
        active++;
        activeZones.push(z.id);
      }
    }
    return { total: this.zones.length, built, active, activeZones, preloadedZones };
  }
}
