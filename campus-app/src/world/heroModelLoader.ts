import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const loader = new GLTFLoader();
const templateCache = new Map<string, Promise<THREE.Group | null>>();

function mergeSceneByMaterial(root: THREE.Group): THREE.Group {
  root.updateMatrixWorld(true);
  const mergedGroup = new THREE.Group();
  mergedGroup.name = root.name ? `${root.name}_merged` : 'hero_glb_merged';
  const buckets = new Map<THREE.Material, THREE.Mesh[]>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    if (Array.isArray(mesh.material)) {
      const baked = mesh.geometry.clone();
      baked.applyMatrix4(mesh.matrixWorld);
      const m = new THREE.Mesh(baked, mesh.material);
      m.name = mesh.name;
      mergedGroup.add(m);
      return;
    }
    const list = buckets.get(mesh.material);
    if (list) list.push(mesh);
    else buckets.set(mesh.material, [mesh]);
  });

  buckets.forEach((meshes, mat) => {
    if (meshes.length === 1) {
      const baked = meshes[0].geometry.clone();
      baked.applyMatrix4(meshes[0].matrixWorld);
      const m = new THREE.Mesh(baked, mat);
      m.name = meshes[0].name;
      mergedGroup.add(m);
      return;
    }

    const prepared: THREE.BufferGeometry[] = [];
    for (const mesh of meshes) {
      const cloned = mesh.geometry.clone();
      cloned.applyMatrix4(mesh.matrixWorld);
      const g = cloned.index ? cloned.toNonIndexed() : cloned;
      if (g !== cloned) cloned.dispose();
      if (!g.attributes.normal) g.computeVertexNormals();
      prepared.push(g);
    }

    // Keep only attributes present with matching itemSize on every geometry in this material bucket
    const commonAttrs = Object.keys(prepared[0].attributes).filter((attrName) => {
      if (attrName === 'tangent' || attrName === 'color' || attrName === 'uv1' || attrName === 'uv2') return false;
      const first = prepared[0].attributes[attrName];
      return prepared.every((g) => {
        const attr = g.attributes[attrName];
        return attr && attr.itemSize === first.itemSize && attr.array.constructor === first.array.constructor;
      });
    });

    for (const g of prepared) {
      for (const attrName of Object.keys(g.attributes)) {
        if (!commonAttrs.includes(attrName)) g.deleteAttribute(attrName);
      }
      if (g.morphAttributes) g.morphAttributes = {};
    }

    let merged: THREE.BufferGeometry | null = null;
    try {
      merged = mergeGeometries(prepared, false);
    } catch {
      merged = null;
    }

    if (merged) {
      for (const g of prepared) g.dispose();
      const out = new THREE.Mesh(merged, mat);
      mergedGroup.add(out);
    } else {
      for (const g of prepared) {
        mergedGroup.add(new THREE.Mesh(g, mat));
      }
    }
  });

  return mergedGroup;
}

export function loadHeroModelTemplate(url: string): Promise<THREE.Group | null> {
  let promise = templateCache.get(url);
  if (!promise) {
    promise = new Promise((resolve) => {
      loader.load(
        url,
        (gltf) => resolve(mergeSceneByMaterial(gltf.scene)),
        undefined,
        () => resolve(null)
      );
    });
    templateCache.set(url, promise);
  }
  return promise;
}

export interface HeroGlbOpts {
  url: string;
  parent: THREE.Object3D;
  position: [number, number, number];
  rotationY?: number;
  scale?: [number, number, number] | number;
  fallback?: THREE.Object3D;
  castShadow?: boolean;
  receiveShadow?: boolean;
  onLoaded?: (instance: THREE.Group) => void;
}

/**
 * Asynchronously loads a local Blender-exported `.glb` asset (zero CDN),
 * mounts it on `parent`, and hides `fallback` while keeping all colliders intact.
 */
export function attachHeroGlb(opts: HeroGlbOpts): void {
  loadHeroModelTemplate(opts.url).then((template) => {
    if (!template) return;
    const inst = template.clone(true);
    inst.position.set(opts.position[0], opts.position[1], opts.position[2]);
    if (opts.rotationY) inst.rotation.y = opts.rotationY;
    const sc = opts.scale ?? 1;
    if (typeof sc === 'number') inst.scale.setScalar(sc);
    else inst.scale.set(sc[0], sc[1], sc[2]);
    inst.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.castShadow = opts.castShadow ?? true;
        obj.receiveShadow = opts.receiveShadow ?? true;
      }
    });
    opts.parent.add(inst);
    if (opts.fallback) opts.fallback.visible = false;
    opts.onLoaded?.(inst);
  });
}
