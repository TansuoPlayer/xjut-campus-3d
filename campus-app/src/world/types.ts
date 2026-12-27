import type * as THREE from 'three';

export type QualityTier = 'ultra' | 'high' | 'medium' | 'low';
export type ViewMode = 'orbit' | 'fps' | 'third' | 'drive';
export type OrbitSubMode = 'spectator' | 'orbit';
export type WeatherMode = 'clear' | 'snow' | 'sandstorm';
export type SkyPreset = 'dawn' | 'day' | 'sunset' | 'night' | 'auto';
export type AvatarGender = 'athlete' | 'male' | 'female';
export type AvatarAction = 'shoot' | 'kick';
export type VehicleKind = 'ev-sedan' | 'sport-suv' | 'campus-bus' | 'sightseeing';
export type BuildingAppearanceMode = 'lightweight' | 'gaussian';
export type SplatLodMode = 'auto' | 'l5' | 'l3' | 'l2' | 'l0' | 'low' | 'mid' | 'high';

export interface SplatFilterConfig {
  enabled: boolean;
  flipX?: boolean;
  maxScale: number;
  minY: number;
  maxY: number;
  featherEnabled: boolean;
  featherCenter: [number, number];
  featherHalfX: number;
  featherHalfZ: number;
  featherWidth: number;
  saturation: number;
  contrast: number;
  brightness: number;
}

export interface SplatTransform {
  pos?: [number, number, number];
  rot?: [number, number, number];
  scale?: number;
  pivot?: [number, number, number];
}

export interface SplatLodAsset {
  url: string;
  splats?: number;
  sizeKB?: number;
  sha256?: string;
}

export interface SplatBuildingEntry {
  id: string;
  name: string;
  cluster?: string;
  center: [number, number, number];
  radius: number;
  bounds?: {
    min: [number, number, number];
    max: [number, number, number];
  };
  transform?: SplatTransform;
  replaceBuilding?: boolean;
  lodL5?: SplatLodAsset;
  lodL3?: SplatLodAsset;
  lodL2?: SplatLodAsset;
  lodL0?: SplatLodAsset;
  lodLow?: SplatLodAsset;
  lodMid?: SplatLodAsset;
  lodHigh?: SplatLodAsset;
  sourceNote?: string;
}

export interface SplatManifest {
  version: string;
  format?: 'pcsogs' | 'pcsogszip';
  baseUrl?: string;
  globalBounds?: {
    min: [number, number, number];
    max: [number, number, number];
  };
  rootTransform?: SplatTransform;
  filterDefaults?: Partial<SplatFilterConfig>;
  buildings: SplatBuildingEntry[];
}

export interface SplatTileState {
  id: string;
  name: string;
  cluster?: string;
  enabled: boolean;
  ready: boolean;
  visible: boolean;
  lod: string | null;
  splats: number;
}

export interface SplatStreamerStats {
  mode: BuildingAppearanceMode;
  lodMode: SplatLodMode;
  manifestLoaded: boolean;
  manifestUrl: string;
  manifestCount: number;
  sparkLoaded: boolean;
  activeIds: string[];
  loadingIds: string[];
  swappedIds: string[];
  totalSplats: number;
  budget: number;
  opacity: number;
  hideCampusBuildings: boolean;
  atmosphereTint: boolean;
  showNpcInRealMode: boolean;
  filter: SplatFilterConfig;
  loadedCount: number;
  enabledCount: number;
  pendingCount: number;
  progressPct: number;
  rootTransform: Required<SplatTransform>;
  tileStates: SplatTileState[];
  lastError: string | null;
}

export interface QualityConfig {
  tier: QualityTier;
  label: string;
  maxDpr: number;
  maxRenderWidth: number;
  shadows: boolean;
  shadowMapSize: number;
  bloom: boolean;
  cinematicPost: boolean;
  envIntensity: number;
  msaaSamples: number;
  planarWaterReflector: boolean;
  reflectorSize: number;
  reflectorFrameSkip: number;
  heroLimit: number;
  foliageScale: number;
  crowdScale: number;
  anisotropy: number;
  particles: boolean;
  cloudCount: number;
  splatBudget: number;
}

export interface DeviceProfile {
  tier: QualityTier;
  config: QualityConfig;
  gpuName: string;
  isMobile: boolean;
  isWeChat: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  isTouch: boolean;
  webgl2: boolean;
  hardwareConcurrency: number;
  deviceMemory: number;
  reasonLabel: string;
}

export interface BuildingInfo {
  name: string;
  tag: string;
  desc: string;
}

export interface CampusLabel {
  name: string;
  x: number;
  y: number;
  z: number;
  kind?: 'planned' | 'external';
}

export interface BlockerBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  h: number;
}

export interface NightMaterialEntry {
  mat: THREE.MeshStandardMaterial;
  night: number;
}

export interface CourtPlanter {
  x: number;
  z: number;
  w: number;
  d: number;
  seed: number;
}

export interface PeopleApi {
  update: (dt: number, t: number) => void;
  count: number;
  active: () => number;
  list: Array<{
    stu: boolean;
    x: number;
    z: number;
    hx: number;
    hz: number;
    dist: number;
    idle: number;
    speed: number;
    mode: string;
  }>;
  info: (i: number) => BuildingInfo;
  probe: () => { x: number; z: number; dist: number; idle: boolean; active: number };
  heroCount?: () => number;
  applyQuality?: (cfg: QualityConfig) => void;
  setVisible?: (visible: boolean) => void;
  waveAt?: (idx: number, px: number, pz: number) => { name: string; line: string } | null;
}

export interface AvatarApi {
  ready: boolean;
  failed: string | null;
  group: THREE.Group | null;
  action: string;
  yaw: number;
  getGender: () => AvatarGender;
  setGender: (g: AvatarGender) => void;
  triggerAction: (action: AvatarAction) => void;
  onActionTrigger?: (action: AvatarAction) => void;
  update: (dt: number, controls: ControlsProbeHost) => void;
  info: () => {
    ready: boolean;
    failed: string | null;
    visible: boolean;
    gender: AvatarGender;
    action: string;
    yaw: number;
    x: number;
    y: number;
    z: number;
  };
}

export interface RawPlayerSnapshot {
  mode: ViewMode;
  x: number;
  y: number;
  z: number;
  yaw: number;
  feet: number;
  onGround: boolean;
  spd: number;
  ridingBike?: boolean;
  bikeSteer?: number;
  bikePedal?: number;
  sitting?: boolean;
  sprinting?: boolean;
}

export interface ControlsProbeHost {
  mode: ViewMode;
  playerRaw: () => RawPlayerSnapshot;
  player: () => {
    mode: string;
    x: number;
    z: number;
    y?: number;
    yaw?: number;
    feet?: number;
    ground?: number;
    onGround?: boolean;
    vy?: number;
    hitX?: boolean;
    hitZ?: boolean;
    safe?: boolean;
    nearest?: string | null;
    sp?: number;
    boost?: boolean;
  };
  gait: () => {
    phase: number;
    env: number;
    spd: number;
    dip: number;
    dt: number;
  };
}

export interface CampusContext {
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  quality: QualityConfig;
  blockers: BlockerBox[];
  labelOccluders?: Array<{ minX: number; maxX: number; minZ: number; maxZ: number; base: number; h: number }>;
  pickables: THREE.Object3D[];
  labels: CampusLabel[];
  nightMats: NightMaterialEntry[];
  extraTrees: Array<[number, number, number?]>;
  courtPlanters: CourtPlanter[];
  hour: number;
  nightF: number;
  density: number;
  weather: WeatherMode;
  fountainOn: boolean;
  roadMat?: THREE.MeshStandardMaterial;
  roadWetUniforms?: {
    uRoadWet: { value: number };
    uHorizonCol: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
  };
  roadPavementUniforms?: import('../engine/roadPavement').RoadPavementUniforms;
  roadHideList?: THREE.Object3D[];
  realMat?: import('../engine/realMaterials').RealMaterialsController;
  setLeavesEnabled?: (enabled: boolean) => void;
  isLeavesEnabled?: () => boolean;
  grassMats: THREE.MeshStandardMaterial[];
  groundMat?: THREE.MeshStandardMaterial;
  lampCones?: THREE.InstancedMesh;
  lampConeMat?: THREE.ShaderMaterial;
  lampGlows: THREE.Object3D[];
  lampPositions?: Array<[number, number, number]>;
  lampPools?: THREE.InstancedMesh;
  buildingSpills?: THREE.InstancedMesh;
  facadeUplights?: THREE.InstancedMesh;
  facadeUplightMat?: THREE.ShaderMaterial;
  poolMat?: THREE.MeshBasicMaterial;
  spillMat?: THREE.MeshBasicMaterial;
  driveCar?: {
    group: THREE.Group;
    wheels: THREE.Mesh[];
    kind?: VehicleKind;
    setKind?: (kind: VehicleKind) => void;
    wheelRadius?: number;
  };
  parkedRoadster?: THREE.Group;
  catsApi?: {
    update: (dt: number, t: number, player?: { x: number; z: number; active: boolean }, camPos?: { x: number; z: number }) => void;
    list: Array<{ name: string; coat: string; x: number; z: number }>;
    pet: (idx: number, px: number, pz: number) => string;
  };
  interactPrompt?: (text: string | null) => void;
  feedSwans?: (x: number, z: number) => string;
  shuttlePose?: { x: number; z: number; yaw: number; active: boolean };
  benches?: Array<{ x: number; z: number; yaw: number; label?: string }>;
  sportsApi?: {
    shootBasketball: (px: number, py: number, pz: number, yaw: number) => string;
    kickSoccerBall: (px: number, py: number, pz: number, yaw: number) => string;
    update: (dt: number, player?: { x: number; z: number; yaw: number; feet: number; active: boolean }) => void;
  };
  onScoreEvent?: (msg: string) => void;
  onBikeBell?: () => void;
  bikeGroundY?: number;
  bikePedalPhase?: number;
  bikeLean?: number;
  vehicleGlbsLoaded?: boolean;
  occluders?: THREE.Mesh[];
  armRay?: THREE.Raycaster;
  collide: import('./collision').CollisionSystem;
  peopleApi?: PeopleApi;
  avatarApi?: AvatarApi;
  elementsUpdate?: (t: number, dt: number, camPos?: THREE.Vector3) => void;
  gateBarrierUpdate?: (dt: number, targets: Array<{ x: number; z: number }>) => void;
  gateBarriersState?: () => Array<{ side: string; angle: number; open: boolean }>;
  setPlannedGhostVisible?: (visible: boolean) => void;
  isPlannedGhostVisible?: () => boolean;
  buildingVisualGroups?: Map<string, THREE.Group>;
  proceduralCampusGroup?: THREE.Group;
  setRealModeEnvironment?: (realMode: boolean, showNpc?: boolean) => void;
  onMaterialsAdded?: (root: THREE.Object3D | THREE.Material) => void;
  onTierApplied?: (tier: QualityConfig) => void;
  onWeatherChange?: (weather: WeatherMode) => void;
}
