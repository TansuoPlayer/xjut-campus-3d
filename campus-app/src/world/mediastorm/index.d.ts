declare module '*/mediastorm/artStore.js' {
  export const art: Record<string, any>;
  export function loadMediastormArt(base?: string): Promise<Record<string, any>>;
}

declare module '*/mediastorm/actors.js' {
  import type * as THREE from 'three';
  export interface MediastormActorDesc {
    id: string;
    name: string;
    byline?: string;
    job?: string;
    style: number;
    coat: number;
    f?: boolean;
    glasses?: boolean;
    cap?: boolean;
    pony?: boolean;
    hair?: number;
    rim?: number;
    height?: number;
    seed?: number;
    equipment?: boolean;
    en?: string;
  }
  export interface MediastormActor {
    desc: MediastormActorDesc;
    group: THREE.Group;
    mesh: THREE.SkinnedMesh;
    shadow: THREE.Mesh;
    feet: THREE.Mesh[];
    b: Record<string, THREE.Bone>;
    look: any;
    eyes: number;
    gripLight?: { update: (wave: number, free?: boolean) => void };
    pose: (
      t: number,
      gait?: number,
      speed?: number,
      turn?: number,
      chat?: number,
      opts?: Record<string, any>
    ) => void;
    dispose: () => void;
    focus: () => THREE.Vector3;
  }
  export function createActor(desc: MediastormActorDesc): MediastormActor;
}

declare module '*/mediastorm/surface.js' {
  export function prepareSkin(): Promise<void>;
  export function sizeSkin(quality: number, compact: boolean): void;
}

declare module '*/mediastorm/detail-level.js' {
  export function detailLevels(actor: any): void;
  export function shareLevels(mesh: any, source: any): void;
}

declare module '*/mediastorm/stride.js' {
  export function radiansPerMetre(speed: number): number;
}
