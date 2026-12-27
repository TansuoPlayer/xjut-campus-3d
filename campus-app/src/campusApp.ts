import './ui/style.css';
import * as THREE from 'three';
import { CampusAudioEngine } from './engine/audioEngine';
import { createDynamicBodyShadow } from './engine/bodyShadow';
import { detectDeviceProfile, getQualityConfig, QUALITY_PRESETS } from './engine/deviceProfiler';
import { createGpuPrewarmer } from './engine/gpuPrewarm';
import { getAllPbrTextures, setPbrQuality } from './engine/pbrLibrary';
import { createRealMaterialsController, setGlassMicroTiltTier } from './engine/realMaterials';
import { createPostProcessing } from './engine/postProcessing';
import { createRoadBounce, type RoadBounceCullGroup } from './engine/roadBounce';
import { setRoadPavementAnisotropy, updateRoadPavementLights } from './engine/roadPavement';
import { disposeWorldDetailPbr, invalidateWorldDetailPbrTextures, setWorldDetailQuality } from './engine/worldDetailPbr';
import { isUiModalOrInputActive } from './ui/inputGuards';
import { createShadowRig } from './engine/shadowRig';
import { createStylizedSky, WEATHER_PARTICLE_LAYER } from './engine/stylizedSky';
import { createStylizedWater } from './engine/stylizedWater';
import { createCinematicIntro } from './gameplay/cinematicIntro';
import { createCampusControls } from './gameplay/controls';
import { createInteractionController } from './gameplay/interactions';
import { createCampusHud, type HudApi } from './ui/hud';
import { resolveGlassTier, setGlassTier } from './ui/liquidGlassEngine';
import { buildCampusAvatar } from './world/avatar';
import { buildCampusBuildings } from './world/buildings';
import { windowTimeUniform } from './world/buildings/architecturalKit';
import { updateSportsFlagTime } from './world/buildings/sportsFields';
import { buildCampusBikes } from './world/campusBike';
import { buildCampusCats } from './world/campusCats';
import { buildCampusSports } from './world/campusSports';
import { VEHICLE_ORDER, VEHICLE_SPECS } from './world/campusVehicles';
import { createCollisionSystem } from './world/collision';
import { buildCampusElements } from './world/elements';
import { buildKunlunRange } from './world/kunlunRange';
import { cameraPresets, landmarks } from './world/layout';
import { buildCampusPeople } from './world/people';
import type {
  CampusContext,
  QualityConfig,
  QualityTier,
  SkyPreset,
  VehicleKind,
  ViewMode,
  WeatherMode,
} from './world/types';

export interface BootCampusOptions {
  onReturnPortal?: () => void;
  onOpenSponsor?: () => void;
  openMultiplayer?: boolean;
}

export interface CampusAppHandle {
  pause: () => void;
  resume: () => void;
  applySpot: (hash: string) => void;
  resetDefaultView: () => void;
  setModalPaused: (isOpen: boolean, id?: string) => void;
  openMultiplayer?: () => void;
  dispose: () => void;
}

const APP_VERSION = '1.2.0';

export async function bootCampusApp(opts: BootCampusOptions = {}): Promise<CampusAppHandle> {
  const stage = document.getElementById('stage')!;
  const labelsLayer = document.getElementById('labelsLayer')!;
  const hudRoot = document.getElementById('hudRoot')!;
  const joyPad = document.getElementById('joyPad')!;
  const loadScreen = document.getElementById('loadScreen')!;
  const loadSub = document.getElementById('loadSub');
  const loadFill = document.getElementById('loadProgressFill');
  const loadPct = document.getElementById('loadPct');
  const loadSteps = Array.from(document.querySelectorAll<HTMLElement>('.load-step'));

  const setLoadText = (msg: string, pct?: number) => {
    if (loadSub) loadSub.textContent = msg;
    if (typeof pct === 'number') {
      const clamped = Math.max(8, Math.min(100, Math.round(pct)));
      if (loadFill) loadFill.style.width = `${clamped}%`;
      if (loadPct) loadPct.textContent = `${clamped}%`;
      if (loadSteps.length >= 3) {
        const idx = clamped >= 94 ? 3 : clamped >= 80 ? 2 : clamped >= 50 ? 1 : 0;
        loadSteps.forEach((el, i) => {
          el.classList.toggle('is-done', i < idx);
          el.classList.toggle('is-active', i === idx);
        });
      }
    }
  };
  const paintFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
  setLoadText('正在检测设备性能与初始化 WebGL 2…', 14);
  await paintFrame();

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    stencil: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: false,
  });
  // Bind webglcontextlost immediately so even load-time OOM permits browser context recovery
  let contextLost = false;
  let onContextLostReady: (() => void) | null = null;
  const handleWebglContextLost = (e: Event) => {
    e.preventDefault();
    contextLost = true;
    onContextLostReady?.();
  };
  renderer.domElement.addEventListener('webglcontextlost', handleWebglContextLost, false);

  // AgX tone mapping preserves daylight white architectural highlights & cool shadow depth (Three.js r180 built-in)
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  stage.appendChild(renderer.domElement);

  const deviceProfile = detectDeviceProfile(renderer.getContext());
  const params = new URLSearchParams(window.location.search);
  const tierParam = params.get('tier') as QualityTier | null;
  let isAutoTier = !(tierParam && tierParam in QUALITY_PRESETS);
  let activeQuality: QualityConfig = isAutoTier
    ? { ...deviceProfile.config }
    : getQualityConfig(tierParam!, deviceProfile.isMobile);

  const maxHwAnisotropy = Math.max(1, renderer.capabilities.getMaxAnisotropy());
  const initAniso = Math.min(activeQuality.anisotropy, maxHwAnisotropy);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, activeQuality.maxDpr));
  renderer.setSize(Math.max(1, window.innerWidth), Math.max(1, window.innerHeight));
  renderer.shadowMap.enabled = activeQuality.shadows;
  setPbrQuality(activeQuality.tier, initAniso);
  setWorldDetailQuality(activeQuality.tier, initAniso);
  setGlassMicroTiltTier(activeQuality.tier);
  setRoadPavementAnisotropy(initAniso);
  setGlassTier(resolveGlassTier(activeQuality.tier, deviceProfile.isMobile));

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(48, Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight), 0.5, 6200);
  // Main camera renders weather particles on Layer 2 while planar reflection cameras stay on Layer 0
  camera.layers.enable(WEATHER_PARTICLE_LAYER);
  const collide = createCollisionSystem();

  const ctx: CampusContext = {
    scene,
    renderer,
    camera,
    quality: activeQuality,
    blockers: [],
    pickables: [],
    labels: [],
    nightMats: [],
    extraTrees: [],
    courtPlanters: [],
    hour: 7.2,
    nightF: 0,
    density: 1.0,
    weather: 'clear',
    fountainOn: false,
    grassMats: [],
    lampGlows: [],
    collide,
  };

  setLoadText('正在构建天空大气、静态阴影与水体…', 28);
  await paintFrame();
  const sky = createStylizedSky(scene, renderer, activeQuality);
  const shadowRig = createShadowRig(scene, camera, activeQuality);
  const bodyShadow = createDynamicBodyShadow(scene);
  const roadBounce = createRoadBounce(renderer);
  const post = createPostProcessing(renderer, scene, camera, activeQuality, deviceProfile.isMobile);
  const water = createStylizedWater(scene, activeQuality);
  const kunlun = buildKunlunRange(scene);
  const realMat = createRealMaterialsController({
    renderer,
    scene,
    getHiddenForBake: () => {
      const hidden: THREE.Object3D[] = [];
      scene.traverse((o) => {
        if (o.userData?.noGtao) hidden.push(o);
      });
      return hidden;
    },
    onBeforeBake: () => water.setVisible(false),
    onAfterBake: () => water.setVisible(true),
  });
  ctx.realMat = realMat;

  setLoadText('正在搭建新疆工业学院 1:1 实测建筑与道路…', 50);
  await paintFrame();
  const roadHideList: THREE.Object3D[] = [];
  ctx.roadHideList = roadHideList;
  buildCampusBuildings(ctx);
  const roadCullGroups: RoadBounceCullGroup[] = [];
  if (ctx.buildingVisualGroups) {
    for (const [id, obj] of ctx.buildingVisualGroups.entries()) {
      obj.updateWorldMatrix(true, true);
      const box = new THREE.Box3().setFromObject(obj);
      if (!box.isEmpty()) {
        const maxDist = id === 'EYE' || obj.name === 'building_EYE' ? 260 : 165;
        roadCullGroups.push({ obj, box, maxDist });
      }
    }
  }
  scene.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && ctx.roadMat && (o as THREE.Mesh).material === ctx.roadMat) {
      roadHideList.push(o);
    } else if (
      o.name === 'satellite_surroundings_1_5km' ||
      o.name === 'plannedGhostDistrict' ||
      o.name === 'exterior_districts_1to1'
    ) {
      roadHideList.push(o);
    }
  });

  setLoadText('正在种植植被、路灯与校园载具…', 68);
  await paintFrame();
  const elements = buildCampusElements(ctx);
  // Safety net: deduplicate & hide every mesh sharing ctx.roadMat from roadBounce RT to prevent WebGL feedback loops
  if (ctx.roadMat) {
    const hideSeen = new Set(roadHideList);
    scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && (o as THREE.Mesh).material === ctx.roadMat && !hideSeen.has(o)) {
        hideSeen.add(o);
        roadHideList.push(o);
      }
    });
  }
  const people = buildCampusPeople(ctx);
  ctx.peopleApi = people;
  const avatar = buildCampusAvatar(ctx);
  ctx.avatarApi = avatar;
  const bikes = buildCampusBikes(ctx);
  const sports = buildCampusSports(ctx);
  ctx.sportsApi = sports;
  const cats = buildCampusCats(ctx);
  ctx.catsApi = cats;

  const audio = new CampusAudioEngine();
  audio.prewarm();

  const prewarmer = createGpuPrewarmer(renderer, scene, camera);
  ctx.onMaterialsAdded = (root) => {
    if (root && typeof (root as THREE.Object3D).traverse === 'function') {
      prewarmer.warmObject(root as THREE.Object3D);
    }
  };

  const controls = createCampusControls(ctx, renderer, camera, joyPad, labelsLayer, deviceProfile.isMobile);
  // Classic closer, lower, southward entry framing emblem plaza + North Gate + central axis
  controls.snap(0, -196, 70, 0.14, Math.PI + 0.03);

  let hud: HudApi;
  const intro = createCinematicIntro(controls, sky, (st) => {
    hud?.setIntroState(st);
  });

  // Game / campus check-in loop state
  const gameCheckpoints = [
    { name: '北大门', x: -2.4, z: -188 },
    { name: '昆仑之眼', x: 0, z: 0 },
    { name: '图书馆', x: -291, z: -88 },
    { name: '弘毅楼', x: 223, z: -101 },
    { name: '榴园食光食堂', x: 217, z: 68 },
    { name: '相思湖', x: 432, z: 248 },
    { name: '体育馆', x: 826, z: 108 },
  ];
  let gameActive = false;
  let gameVisited = new Set<number>();
  let gameStartMs = 0;

  const toggleGame = () => {
    audio.playUiClick();
    if (gameActive) {
      gameActive = false;
      hud.setGameStatus(null);
      hud.showToast('已退出校园打卡');
      return;
    }
    gameActive = true;
    gameVisited = new Set<number>();
    gameStartMs = performance.now();
    hud.setGameStatus(`打卡 0/${gameCheckpoints.length} · 下一站：${gameCheckpoints[0].name}`);
    hud.showToast('校园打卡已开始，前往各地标点亮印章');
  };

  const updateGame = () => {
    if (!gameActive) return;
    const p = controls.playerRaw();
    for (let i = 0; i < gameCheckpoints.length; i++) {
      if (gameVisited.has(i)) continue;
      const cp = gameCheckpoints[i];
      if (Math.hypot(p.x - cp.x, p.z - cp.z) < 38) {
        gameVisited.add(i);
        audio.playScoreChime();
        hud.showToast(`已打卡 · ${cp.name} (${gameVisited.size}/${gameCheckpoints.length})`);
      }
    }
    if (gameVisited.size >= gameCheckpoints.length) {
      const sec = ((performance.now() - gameStartMs) / 1000).toFixed(1);
      gameActive = false;
      hud.setGameStatus(null);
      hud.showToast(`恭喜完成全校 ${gameCheckpoints.length} 处地标打卡！用时 ${sec}s`, 4200);
      return;
    }
    const next = gameCheckpoints.find((_, i) => !gameVisited.has(i));
    if (next) {
      const dist = Math.round(Math.hypot(p.x - next.x, p.z - next.z));
      hud.setGameStatus(`打卡 ${gameVisited.size}/${gameCheckpoints.length} · 距${next.name} ${dist}m`);
    }
  };

  const syncSceneAnisotropyAndFoliage = (cfg: QualityConfig) => {
    const targetAniso = Math.min(cfg.anisotropy, maxHwAnisotropy);
    setPbrQuality(cfg.tier, targetAniso);
    setWorldDetailQuality(cfg.tier, targetAniso);
    setGlassMicroTiltTier(cfg.tier);
    setRoadPavementAnisotropy(targetAniso);
    const enableA2C = !deviceProfile.isMobile && cfg.tier === 'ultra' && cfg.msaaSamples > 0;
    const visitedMats = new Set<THREE.Material>();
    const visitedTex = new Set<THREE.Texture>();
    scene.traverse((obj) => {
      const rawMat = (obj as THREE.Mesh).material;
      if (!rawMat) return;
      const mats = Array.isArray(rawMat) ? rawMat : [rawMat];
      for (let i = 0; i < mats.length; i++) {
        const m = mats[i];
        if (!m || visitedMats.has(m)) continue;
        visitedMats.add(m);
        const std = m as THREE.MeshStandardMaterial;
        const maps = [std.map, std.normalMap, std.roughnessMap, std.bumpMap, std.aoMap];
        for (let j = 0; j < maps.length; j++) {
          const t = maps[j];
          if (t && !visitedTex.has(t)) {
            visitedTex.add(t);
            if (t.anisotropy !== targetAniso) {
              t.anisotropy = targetAniso;
              if (t.image) t.needsUpdate = true;
            }
          }
        }
        // Smooth cutout foliage edges under desktop MSAA without affecting transparent materials
        if (typeof std.alphaTest === 'number' && std.alphaTest >= 0.35 && !std.transparent) {
          if (std.alphaToCoverage !== enableA2C) {
            std.alphaToCoverage = enableA2C;
            std.needsUpdate = true;
          }
        }
      }
    });
  };

  const applyTier = (tier: QualityTier | 'auto') => {
    isAutoTier = tier === 'auto';
    const nextTier: QualityTier = tier === 'auto' ? deviceProfile.tier : tier;
    activeQuality = getQualityConfig(nextTier, deviceProfile.isMobile);
    ctx.quality = activeQuality;
    syncSceneAnisotropyAndFoliage(activeQuality);
    setGlassTier(resolveGlassTier(activeQuality.tier, deviceProfile.isMobile));
    sky.applyQuality(activeQuality);
    shadowRig.applyQuality(activeQuality);
    post.applyQuality(activeQuality);
    applyResize(true);
    water.applyQuality(activeQuality);
    elements.applyQuality(activeQuality);
    people.applyQuality?.(activeQuality);
    hud?.syncTierLabel(activeQuality.tier, isAutoTier);
    ctx.onTierApplied?.(activeQuality);
  };

  const applySkyPreset = (preset: SkyPreset) => {
    if (preset === 'auto') {
      sky.setAuto(true);
    } else {
      sky.setAuto(false);
      const h = preset === 'dawn' ? 7.2 : preset === 'day' ? 12.5 : preset === 'sunset' ? 17.5 : 22.0;
      sky.setHour(h, true);
      ctx.hour = h;
    }
    hud?.setActiveSkyPreset(preset);
  };

  const applyWeather = (w: WeatherMode) => {
    ctx.weather = w;
    sky.setWeather(w);
    elements.updateWeather(w);
    ctx.onWeatherChange?.(w);
    hud?.syncWeatherLabel(w);
  };

  const cycleVehicle = () => {
    if (!ctx.driveCar?.setKind) return;
    const cur = ctx.driveCar.kind ?? 'ev-sedan';
    const idx = (VEHICLE_ORDER.indexOf(cur) + 1) % VEHICLE_ORDER.length;
    const next: VehicleKind = VEHICLE_ORDER[idx];
    ctx.driveCar.setKind(next);
    const label = VEHICLE_SPECS[next].label;
    const shortLabel = VEHICLE_SPECS[next].short || label;
    hud?.syncVehicleLabel(shortLabel);
    hud?.showToast(`已切换车型：${label}`);
  };

  ctx.onScoreEvent = (msg) => {
    audio.playScoreChime();
    hud?.showToast(msg, 2200);
  };
  ctx.onBikeBell = () => audio.playBikeBell();

  hud = createCampusHud(hudRoot, ctx, controls, deviceProfile, {
    onSelectSkyPreset: applySkyPreset,
    onTimeSlider: (h) => {
      sky.setAuto(false);
      sky.setHour(h, true);
      ctx.hour = h;
    },
    onSelectWeather: applyWeather,
    onSelectTier: applyTier,
    onToggleAvatarGender: () => {
      const order = ['male', 'female', 'athlete'] as const;
      const next = order[(order.indexOf(avatar.getGender()) + 1) % order.length];
      avatar.setGender(next);
      hud.syncAvatarGender(next);
      hud.showToast(`已切换主角外观：${next === 'athlete' ? '运动型' : next === 'female' ? '女生' : '男生'}`);
    },
    onAvatarAction: (act) => {
      const p = controls.playerRaw();
      avatar.triggerAction(act);
      if (act === 'shoot') {
        const msg = sports.shootBasketball(p.x, p.feet, p.z, p.yaw);
        if (msg) hud.showToast(msg, 1800);
      } else {
        const msg = sports.kickSoccerBall(p.x, p.feet, p.z, p.yaw);
        if (msg) hud.showToast(msg, 1800);
      }
    },
    onToggleBike: () => {
      const on = controls.toggleBike();
      hud.syncBikeState(on);
      hud.showToast(on ? '已骑上校园单车 · 空格响铃' : '已停放校园单车');
    },
    onCycleVehicle: cycleVehicle,
    onToggleShaderFx: () => {
      const next = !post.isShaderEnhanced();
      post.setShaderEnhanced(next);
      return next;
    },
    onToggleRealMat: () => {
      const next = !realMat.enabled;
      realMat.setEnabled(next);
      return next;
    },
    onToggleLeaves: () => {
      const next = !(ctx.isLeavesEnabled?.() ?? true);
      ctx.setLeavesEnabled?.(next);
      return next;
    },
    onReplayIntro: () => {
      intro.start(0);
    },
    onToggleGame: toggleGame,
    onToggleFullscreen: () => {
      if (!document.fullscreenElement) void document.documentElement.requestFullscreen?.();
      else void document.exitFullscreen?.();
    },
    onToggleAudio: () => {
      const nextMuted = !audio.isMuted();
      audio.setMuted(nextMuted);
      return nextMuted;
    },
    onToggleAudioAmbient: () => {
      const next = !audio.isAmbientEnabled();
      audio.setAmbientEnabled(next);
      return next;
    },
    onToggleAudioSfx: () => {
      const next = !audio.isSfxEnabled();
      audio.setSfxEnabled(next);
      return next;
    },
    onTogglePlannedGhost: () => {
      const next = !(ctx.isPlannedGhostVisible?.() ?? false);
      ctx.setPlannedGhostVisible?.(next);
      return next;
    },
    onVolumeChange: (v) => audio.setVolume(v),
    onUiClick: () => audio.playUiClick(),
    onReturnPortal: opts.onReturnPortal,
    onToggleMultiplayer:
      import.meta.env.VITE_ENABLE_MP !== 'false'
        ? () => {
            void ensureMultiplayer().then((s) => s?.togglePanel());
          }
        : undefined,
    onOpenSponsor: opts.onOpenSponsor,
    onModalPauseChange: (isOpen) => setModalPaused(isOpen),
  });

  // Pluggable v1.1 multiplayer (lazy-loaded on first click; dead-code-eliminated when VITE_ENABLE_MP=false)
  let mpSession: import('./multiplayer/protocol').MultiplayerSession | null = null;
  let mpPromise: Promise<import('./multiplayer/protocol').MultiplayerSession | null> | null = null;
  const ensureMultiplayer = async () => {
    if (import.meta.env.VITE_ENABLE_MP === 'false') return null;
    if (mpSession) return mpSession;
    if (!mpPromise) {
      mpPromise = import('./multiplayer')
        .then(({ createMultiplayerSession }) => {
          const s = createMultiplayerSession({
            scene,
            camera,
            hudRoot,
            roadHideList: ctx.roadHideList,
            qualityTier: activeQuality.tier,
            isMobile: deviceProfile.isMobile,
            getLocalState: () => {
              const p = controls.playerRaw();
              const g = avatar.getGender();
              const gNum = g === 'female' ? 1 : g === 'athlete' ? 2 : 0;
              if (controls.mode === 'drive' && ctx.driveCar) {
                const cp = ctx.driveCar.group.position;
                const vIdx = Math.max(0, VEHICLE_ORDER.indexOf(ctx.driveCar.kind ?? 'ev-sedan'));
                return { m: 3, a: 0, g: gNum, v: vIdx, x: cp.x, y: cp.y, z: cp.z, r: ctx.driveCar.group.rotation.y, s: Math.abs(p.spd) };
              }
              if (p.ridingBike) {
                const bp = controls.bikePose();
                return { m: 4, a: 0, g: gNum, v: 0, x: bp.x, y: bp.y, z: bp.z, r: bp.yaw, s: Math.abs(bp.speed) };
              }
              const mNum = controls.mode === 'orbit' ? 0 : controls.mode === 'fps' ? 1 : p.sitting ? 5 : 2;
              const spd = p.sitting ? 0 : Math.abs(p.spd);
              const aNum = !p.onGround ? 3 : spd > 4.2 || p.sprinting ? 2 : spd > 0.15 ? 1 : 0;
              return { m: mNum, a: aNum, g: gNum, v: 0, x: p.x, y: p.feet, z: p.z, r: p.yaw, s: spd };
            },
            showToast: (text, ms) => hud.showToast(text, ms),
            onBadgeChange: (st) => hud.syncMultiplayerBadge?.(st),
            onInputFocus: () => controls.clearVirtualControls(),
            onTriggerLocalAction: (act) => {
              if (act === 'shoot' || act === 'kick') avatar.triggerAction(act);
            },
          });
          mpSession = s;
          avatar.onActionTrigger = (act) => {
            mpSession?.sendEvent(act === 'shoot' ? 5 : 6);
          };
          return s;
        })
        .catch((err) => {
          console.warn('[mp] failed to load multiplayer module:', err);
          hud.showToast('联机模块加载失败，保持单机模式', 2400);
          mpPromise = null;
          return null;
        });
    }
    return mpPromise;
  };

  controls.onSelectInfo = (info, followState) => hud.showInfo(info, followState);
  controls.onModeChange = (mode) => hud.setActiveMode(mode);
  controls.onOrbitSubModeChange = (sub) => hud.syncOrbitSubMode(sub);
  controls.onFlySpeedChange = (spd) => hud.showFlySpeed(spd);
  controls.onShuttleTourChange = (on) =>
    hud.setShuttleBanner?.(on ? '🚌 校园观光车巡游中 · 按 E 或 Esc 下车' : null);
  controls.onUserInterruptCinematic = () => {
    if (intro.state().active) intro.stopAndTakeover();
  };
  controls.onToggleIntroPause = () => {
    if (!intro.state().active) return false;
    intro.togglePause();
    return true;
  };

  const onGlobalShortcutKeyDown = (e: KeyboardEvent) => {
    if (isUiModalOrInputActive(e.target)) return;
    if (e.code === 'KeyV' && controls.mode === 'drive') cycleVehicle();
    if (!e.repeat && (controls.mode === 'fps' || controls.mode === 'third')) {
      if (e.code === 'KeyR') {
        const p = controls.playerRaw();
        avatar.triggerAction('shoot');
        const msg = sports.shootBasketball(p.x, p.feet, p.z, p.yaw);
        if (msg) hud.showToast(msg, 1800);
      } else if (e.code === 'KeyQ') {
        const p = controls.playerRaw();
        avatar.triggerAction('kick');
        const msg = sports.kickSoccerBall(p.x, p.feet, p.z, p.yaw);
        if (msg) hud.showToast(msg, 1800);
      } else if (e.code === 'KeyB') {
        const on = controls.toggleBike();
        hud.syncBikeState(on);
        hud.showToast(on ? '已骑上校园单车 · Shift 加速' : '已停放单车', 1500);
      }
    }
  };
  window.addEventListener('keydown', onGlobalShortcutKeyDown);

  const applySpot = (hash: string) => {
    const h = (hash || '').toLowerCase();
    if (!h) return;
    const findPreset = (name: string) => cameraPresets.find((p) => p.label.includes(name));
    if (h.includes('fps')) {
      controls.setMode('fps');
      return;
    }
    if (h.includes('drive')) {
      controls.setMode('drive');
      return;
    }
    if (h.includes('third')) {
      controls.setMode('third');
      return;
    }
    let p = null;
    if (h.includes('gate')) p = findPreset('北门');
    else if (h.includes('eye')) p = findPreset('昆仑之眼');
    else if (h.includes('library')) p = findPreset('图书馆');
    else if (h.includes('lake')) p = findPreset('相思湖');
    else if (h.includes('dorm')) p = findPreset('榴园宿舍');
    else if (h.includes('gym')) p = findPreset('体育馆');
    else if (h.includes('hongyi')) p = findPreset('弘毅楼');
    else if (h.includes('canteen')) p = findPreset('榴园食光');
    else if (h.includes('lixue')) p = findPreset('励学楼');
    if (p) {
      controls.setMode('orbit');
      controls.snap(p.x, p.z, p.dist, p.pitch, p.yaw);
    }
  };

  let lastPhysW = 0;
  let lastPhysH = 0;
  let lastMaxRenderW = 0;
  let resizeTimer: ReturnType<typeof setTimeout> | null = null;
  const applyResize = (force = false) => {
    const rawW = window.innerWidth;
    const rawH = window.innerHeight;
    if (rawW <= 0 || rawH <= 0) return;
    const w = Math.max(1, rawW);
    const h = Math.max(1, rawH);
    const dpr = Math.min(window.devicePixelRatio || 1, activeQuality.maxDpr);
    const physW = Math.floor(w * dpr);
    const physH = Math.floor(h * dpr);
    const maxRW = activeQuality.maxRenderWidth;
    if (!force && physW === lastPhysW && physH === lastPhysH && maxRW === lastMaxRenderW) return;
    lastPhysW = physW;
    lastPhysH = physH;
    lastMaxRenderW = maxRW;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    post.resize(w, h, dpr);
  };
  const onResize = () => {
    if (resizeTimer !== null) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resizeTimer = null;
      applyResize(false);
    }, 120);
  };
  window.addEventListener('resize', onResize);

  // Sun occlusion ray probe for dusk light halo
  const occRay = new THREE.Raycaster();
  post.setSunOccluder((camPos, sunDir) => {
    if (!ctx.occluders || ctx.occluders.length === 0) return false;
    occRay.set(camPos, sunDir);
    occRay.far = 360;
    return occRay.intersectObjects(ctx.occluders, false).length > 0;
  });

  const syncNightMats = (nightF: number) => {
    const winGlow = THREE.MathUtils.smoothstep(nightF, 0.14, 0.72);
    for (let i = 0; i < ctx.nightMats.length; i++) {
      const nm = ctx.nightMats[i];
      nm.mat.emissiveIntensity = nm.night * winGlow;
    }
  };

  const interactions = createInteractionController({
    ctx,
    controls,
    people,
    onPrompt: (html) => hud.setInteractPrompt(html),
    onToast: (msg, ms) => hud.showToast(msg, ms),
    onCatPet: () => audio.playCatMeow(),
    onSyncBike: (on) => {
      hud.syncBikeState(on);
      audio.playSwitchTone();
    },
    onSyncSit: (on) => {
      hud.syncSitState(on);
      if (on) audio.playActionImpact('sit');
    },
    onAction: (act) => {
      const p = controls.playerRaw();
      avatar.triggerAction(act);
      if (act === 'shoot') {
        audio.playActionImpact('shoot');
        const msg = sports.shootBasketball(p.x, p.feet, p.z, p.yaw);
        if (msg) hud.showToast(msg, 1800);
      } else {
        audio.playActionImpact('kick');
        const msg = sports.kickSoccerBall(p.x, p.feet, p.z, p.yaw);
        if (msg) hud.showToast(msg, 1800);
      }
    },
    onShuttleToggle: (on) => {
      hud.setShuttleBanner?.(on ? '🚌 校园观光车巡游中 · 按 E 或 Esc 下车' : null);
    },
  });
  const interactPromptBtn = hudRoot.querySelector('#interactPrompt');
  const onInteractPromptClick = () => {
    interactions.trigger();
  };
  interactPromptBtn?.addEventListener('click', onInteractPromptClick);

  // Initial warm-up + sync (crisp morning dawn 07:12!)
  sky.setHour(7.2, true);
  sky.update(0, 0, camera.position);
  hud.setActiveSkyPreset('dawn');
  elements.updateNight(sky.getNightFactor(), ctx.weather, sky.sunColor);
  syncNightMats(sky.getNightFactor());
  kunlun.setLighting(sky.getNightFactor(), sky.sunColor);
  prewarmer.startInitialWarmup(() => [], getAllPbrTextures);

  const resetDefaultView = () => {
    if (intro.state().active) intro.stopAndTakeover();
    controls.setShuttleTour?.(false);
    controls.setRidingBike?.(false);
    controls.setMode('orbit');
    controls.snap(0, -196, 70, 0.14, Math.PI + 0.03);
    controls.setOrbitSubMode(controls.isTouchDefault() ? 'orbit' : 'spectator');
  };

  // Optional URL hour/weather overrides for deterministic QA (guard against Infinity/NaN poisoning shaders)
  const qHour = params.get('hour');
  if (qHour && qHour.trim() !== '') {
    const parsedHour = Number(qHour.trim());
    if (Number.isFinite(parsedHour)) {
      const safeHour = ((parsedHour % 24) + 24) % 24;
      sky.setAuto(false);
      sky.setHour(safeHour, true);
      ctx.hour = safeHour;
    }
  }
  const qWeather = params.get('weather') as WeatherMode | null;
  if (qWeather === 'clear' || qWeather === 'snow' || qWeather === 'sandstorm') applyWeather(qWeather);

  // Main render loop with idempotent pause flags (portal / background tab / pagehide / freeze / modal / context lost = 0% GPU + hard audio mute)
  let portalPaused = false;
  const activeModals = new Set<string>();
  let tabHidden = typeof document !== 'undefined' && (document.hidden || document.visibilityState === 'hidden');
  let pageFrozen = false;
  let rafId = 0;
  const isEffectivelyPaused = () =>
    portalPaused || activeModals.size > 0 || tabHidden || pageFrozen || contextLost;
  let elapsed = 0;
  let frameIndex = 0;
  let lastFrameMs = 16.6;
  let fpsAvg = 60;
  let lastHudMs = 0;
  let lastRadarMs = 0;
  let firstFrameDone = false;
  const clock = new THREE.Clock();
  const drawBufSize = new THREE.Vector2();
  const gateCarTarget = { x: 0, z: 0 };
  const gatePlayerTarget = { x: 0, z: 0 };
  const gateTargets: Array<{ x: number; z: number }> = [];
  const catsPlayerPayload = { x: 0, z: 0, active: false };
  const sportsPlayerPayload = { x: 0, z: 0, yaw: 0, feet: 0, active: false };
  const audioFramePayload = {
    dt: 0,
    simT: 0,
    camX: 0,
    camY: 0,
    camZ: 0,
    camYaw: 0,
    mode: 'orbit' as ViewMode,
    nightF: 0,
    weather: 'clear' as WeatherMode,
    fountainOn: false,
    playerX: 0,
    playerZ: 0,
    onGround: true,
    gaitPhase: 0,
    gaitSpd: 0,
    carSpeed: 0,
    carBoost: false,
  };

  const getSkyBucket = (h: number): string => {
    if (h >= 5.0 && h < 9.0) return 'dawn';
    if (h >= 9.0 && h < 16.5) return 'day';
    if (h >= 16.5 && h < 19.2) return 'sunset';
    return 'night';
  };
  let lastReflectBucket = '';

  const renderFrame = (dt: number) => {
    elapsed += dt;
    frameIndex++;
    intro.update(dt);
    controls.update(dt);

    // Dynamic near plane boosts far-building depth precision 2-6x while keeping far=6200 intact for Kunlun mountains
    const targetNear = controls.mode === 'orbit' ? 1.5 : controls.mode === 'fps' ? 0.32 : 0.45;
    if (camera.near !== targetNear) {
      camera.near = targetNear;
      camera.updateProjectionMatrix();
    }

    const pRaw = controls.playerRaw();
    const bp = controls.bikePose();
    bikes.updatePlayerBike(bp.riding, bp.x, bp.y, bp.z, bp.yaw, bp.steer, bp.speed, dt);
    ctx.bikeGroundY = bikes.getPlayerBikeY();
    ctx.bikePedalPhase = bikes.getPedalPhase();
    ctx.bikeLean = bikes.getBikeLean();
    bikes.updateTraffic(dt, elapsed, camera.position);

    people.update(dt, elapsed);
    avatar.update(dt, controls);
    if (mpSession) mpSession.tick(dt, elapsed);
    const isWalkMode = controls.mode === 'fps' || controls.mode === 'third';
    catsPlayerPayload.x = pRaw.x;
    catsPlayerPayload.z = pRaw.z;
    catsPlayerPayload.active = isWalkMode;
    cats.update(dt, elapsed, catsPlayerPayload, camera.position);
    if (ctx.parkedRoadster) ctx.parkedRoadster.visible = controls.mode !== 'drive';
    interactions.update();
    sportsPlayerPayload.x = pRaw.x;
    sportsPlayerPayload.z = pRaw.z;
    sportsPlayerPayload.yaw = pRaw.yaw;
    sportsPlayerPayload.feet = pRaw.feet;
    sportsPlayerPayload.active = isWalkMode;
    sports.update(dt, sportsPlayerPayload);

    windowTimeUniform.value = elapsed;
    updateSportsFlagTime(elapsed);
    ctx.elementsUpdate?.(elapsed, dt, camera.position);
    elements.updateStreamer?.(camera);

    sky.update(dt, elapsed, camera.position);
    ctx.hour = sky.getHour();
    const curBucket = getSkyBucket(ctx.hour);
    if (curBucket !== lastReflectBucket && firstFrameDone) {
      lastReflectBucket = curBucket;
      realMat.onSkyBucketChange(curBucket);
    }
    const nightF = sky.getNightFactor();
    ctx.nightF = nightF;
    document.body.classList.toggle('night-ui', !document.body.classList.contains('portal-active') && nightF > 0.55);
    elements.updateNight(nightF, ctx.weather, sky.sunColor);
    syncNightMats(nightF);
    kunlun.setLighting(nightF, sky.sunColor);

    // Sync wet road & analytical streetlight/headlight shader uniforms + half-res planar road reflection
    if (ctx.roadWetUniforms) {
      const duskPeak = Math.max(0, 1 - Math.abs(ctx.hour - 18.2) / 2.2);
      const duskWet =
        ctx.weather === 'snow'
          ? 0.24
          : ctx.weather === 'sandstorm'
            ? 0.0
            : THREE.MathUtils.clamp((0.34 + duskPeak * 0.16) * (1 - nightF * 0.88), 0.03, 0.48);
      ctx.roadWetUniforms.uRoadWet.value = duskWet;
      ctx.roadWetUniforms.uHorizonCol.value.copy(sky.horizonColor);
      ctx.roadWetUniforms.uSunDir.value.copy(sky.sunDir);
    }
    // All tiers (including desktop ultra) strictly stagger water Reflector (even) and roadBounce (odd)
    const allowWaterReflect = (frameIndex & 1) === 0;
    const allowRoadReflect = (frameIndex & 1) === 1;
    water.setReflectorAllowed(allowWaterReflect);
    if (ctx.roadPavementUniforms) {
      if (ctx.weather !== 'sandstorm' && nightF <= 0.38) {
        // Hide water meshes during roadBounce so water Reflector (frustumCulled=false) never nests inside mirror pass
        water.setVisible(false);
        try {
          roadBounce.update(renderer, scene, camera, activeQuality.tier, deviceProfile.isMobile, 0.205, roadHideList, allowRoadReflect, roadCullGroups);
        } finally {
          water.setVisible(true);
        }
      } else {
        roadBounce.uniforms.uBounceReady.value = 0;
      }
      ctx.roadPavementUniforms.uBounceMap.value = roadBounce.uniforms.uBounceMap.value;
      ctx.roadPavementUniforms.uBounceTransform.value.copy(roadBounce.uniforms.uBounceTransform.value);
      ctx.roadPavementUniforms.uBounceReady.value = roadBounce.uniforms.uBounceReady.value;
      updateRoadPavementLights(
        ctx.roadPavementUniforms,
        camera.position,
        ctx.lampPositions,
        nightF,
        ctx.weather,
        ctx.driveCar?.group ?? null,
        elapsed
      );
    }

    const focus = controls.focusTarget();
    shadowRig.update(dt, renderer, sky.sunDir, sky.sunColor, nightF, ctx.weather, focus, controls.mode, controls.orbitDist());
    bodyShadow.update(renderer, sky.sunDir, focus, controls.mode === 'third' && activeQuality.shadows && nightF < 0.85);
    water.update(elapsed, sky.sunDir, sky.sunColor, sky.zenithColor, sky.horizonColor, nightF);

    if (ctx.gateBarrierUpdate) {
      gateTargets.length = 0;
      if (ctx.driveCar?.group.visible) {
        gateCarTarget.x = ctx.driveCar.group.position.x;
        gateCarTarget.z = ctx.driveCar.group.position.z;
        gateTargets.push(gateCarTarget);
      }
      gatePlayerTarget.x = pRaw.x;
      gatePlayerTarget.z = pRaw.z;
      gateTargets.push(gatePlayerTarget);
      ctx.gateBarrierUpdate(dt, gateTargets);
    }

    post.render(nightF, sky.getExposure(), sky.sunDir, sky.sunColor, ctx.hour);

    const gait = controls.gait();
    const carSpd = controls.mode === 'drive' ? Math.abs(controls.player().sp ?? 0) : 0;
    audioFramePayload.dt = dt;
    audioFramePayload.simT = elapsed;
    audioFramePayload.camX = camera.position.x;
    audioFramePayload.camY = camera.position.y;
    audioFramePayload.camZ = camera.position.z;
    audioFramePayload.camYaw = pRaw.yaw;
    audioFramePayload.mode = controls.mode;
    audioFramePayload.nightF = nightF;
    audioFramePayload.weather = ctx.weather;
    audioFramePayload.fountainOn = ctx.fountainOn;
    audioFramePayload.playerX = pRaw.x;
    audioFramePayload.playerZ = pRaw.z;
    audioFramePayload.onGround = pRaw.onGround;
    audioFramePayload.gaitPhase = gait.phase;
    audioFramePayload.gaitSpd = gait.spd;
    audioFramePayload.carSpeed = carSpd;
    audioFramePayload.carBoost = Boolean(controls.player().boost);
    audio.update(audioFramePayload);

    updateGame();

    if (!firstFrameDone) {
      // Warmup is now performed synchronously under the opaque loading screen before RAF loop begins.
      firstFrameDone = true;
    }

    const now = performance.now();
    // Smooth 30Hz real-time radar updates across all modes
    const radarInterval = 33;
    if (now - lastRadarMs >= radarInterval) {
      lastRadarMs = now;
      hud.updateRadar();
    }
    if (now - lastHudMs > 180) {
      lastHudMs = now;
      const st = post.getSceneStats();
      renderer.getDrawingBufferSize(drawBufSize);
      hud.update(Math.round(fpsAvg), lastFrameMs, st.calls, st.triangles, {
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        renderW: drawBufSize.x,
        renderH: drawBufSize.y,
      });
    }
  };

  const loop = () => {
    if (isEffectivelyPaused()) return;
    rafId = requestAnimationFrame(loop);
    const rawDt = clock.getDelta();
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    const ms = rawDt * 1000;
    if (ms > 0.5 && ms < 250) {
      lastFrameMs = ms;
      fpsAvg += (1000 / ms - fpsAvg) * 0.12;
    }
    renderFrame(dt);
  };

  const stopRaf = () => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  const startLoopIfRunning = () => {
    if (!isEffectivelyPaused() && !rafId) {
      clock.getDelta();
      loop();
    }
  };

  const pause = () => {
    portalPaused = true;
    stopRaf();
    audio.suspendForPause();
  };

  const resume = () => {
    portalPaused = false;
    applyResize(true);
    if (!isEffectivelyPaused()) {
      audio.resumeFromPause();
      startLoopIfRunning();
    }
  };

  const syncPauseTransition = (wasPaused: boolean) => {
    const nowPaused = isEffectivelyPaused();
    if (!wasPaused && nowPaused) {
      stopRaf();
      audio.suspendForPause();
    } else if (wasPaused && !nowPaused) {
      audio.resumeFromPause();
      startLoopIfRunning();
    } else if (nowPaused) {
      // Ensure audio stays muted/suspended even if already paused by another flag
      audio.suspendForPause();
    }
  };

  const setModalPaused = (isOpen: boolean, id = 'default') => {
    const wasPaused = isEffectivelyPaused();
    if (isOpen) activeModals.add(id);
    else activeModals.delete(id);
    syncPauseTransition(wasPaused);
  };

  // Pause 3D loop & hard-mute audio strictly on tab hide / minimize / mobile background / lock screen (no window.blur false pauses)
  const onVisibilityChange = () => {
    const wasPaused = isEffectivelyPaused();
    tabHidden = document.hidden || document.visibilityState === 'hidden';
    if (!tabHidden) pageFrozen = false;
    mpSession?.onVisibilityChange(tabHidden);
    syncPauseTransition(wasPaused);
  };
  const onPageHide = () => {
    const wasPaused = isEffectivelyPaused();
    pageFrozen = true;
    syncPauseTransition(wasPaused);
  };
  const onPageShow = () => {
    const wasPaused = isEffectivelyPaused();
    pageFrozen = false;
    tabHidden = document.hidden || document.visibilityState === 'hidden';
    syncPauseTransition(wasPaused);
  };
  const onFreeze = () => {
    const wasPaused = isEffectivelyPaused();
    pageFrozen = true;
    syncPauseTransition(wasPaused);
  };
  const onDocResume = () => {
    const wasPaused = isEffectivelyPaused();
    pageFrozen = false;
    tabHidden = document.hidden || document.visibilityState === 'hidden';
    syncPauseTransition(wasPaused);
  };
  // Recover iOS Safari AudioContext stuck in 'interrupted' state after background return on next user gesture
  const onGestureAudioRecover = () => {
    if (isEffectivelyPaused() || audio.isMuted()) return;
    const st = audio.state();
    if (st.unlocked && st.ctxState !== 'running' && st.ctxState !== 'uninitialized') {
      audio.unlock();
    }
  };
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('pageshow', onPageShow);
  document.addEventListener('freeze', onFreeze);
  document.addEventListener('resume', onDocResume);
  window.addEventListener('pointerdown', onGestureAudioRecover, { passive: true });
  window.addEventListener('keydown', onGestureAudioRecover, { passive: true });
  if (isEffectivelyPaused()) {
    audio.suspendForPause();
  }

  // Complete WebGL context loss / restore protection (rebuilds PMREM + HDR RTs + reflection probes)
  onContextLostReady = () => {
    stopRaf();
    audio.suspendForPause();
    hud?.showToast('图形上下文已断开，正在尝试自动恢复…', 4000);
  };
  const handleWebglContextRestored = () => {
    contextLost = false;
    sky.invalidateEnvironment();
    post.invalidate();
    roadBounce.invalidate();
    invalidateWorldDetailPbrTextures();
    for (const tex of getAllPbrTextures()) {
      if (tex.image) tex.needsUpdate = true;
    }
    applyResize(true);
    realMat.bakeReflection(lastReflectBucket || getSkyBucket(ctx.hour), true);
    if (!isEffectivelyPaused()) {
      audio.resumeFromPause();
      startLoopIfRunning();
    }
    hud?.showToast('图形渲染已恢复', 2200);
  };
  renderer.domElement.addEventListener('webglcontextrestored', handleWebglContextRestored, false);

  // Expose full QA & diagnostic surface
  (window as unknown as Record<string, unknown>).__campus = {
    ready: true,
    version: APP_VERSION,
    ctx,
    controls,
    people,
    avatar,
    sky,
    post,
    water,
    landmarks,
    stats: () => {
      const st = post.getSceneStats();
      return {
        fps: Math.round(fpsAvg),
        frameMs: +lastFrameMs.toFixed(2),
        calls: st.calls,
        triangles: st.triangles,
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        programs: renderer.info.programs?.length ?? 0,
        tier: activeQuality.tier,
        hour: +ctx.hour.toFixed(2),
        weather: ctx.weather,
        mode: controls.mode,
        heroCount: people.heroCount?.() ?? 0,
        peopleActive: people.active(),
        toneMapping:
          renderer.toneMapping === THREE.AgXToneMapping
            ? 'AgX'
            : renderer.toneMapping === THREE.NeutralToneMapping
              ? 'Neutral'
              : String(renderer.toneMapping),
        prewarm: prewarmer.stats(),
        zones: elements.zoneStats?.() ?? null,
        nightMatsCount: ctx.nightMats.length,
        roadBounceReady: roadBounce.uniforms.uBounceReady.value,
        roadBouncePass: roadBounce.getLastPassStats(),
        roadCullCount: roadCullGroups.length,
        roadsterReady: !!ctx.parkedRoadster,
        catsCount: cats.list.length,
        realMatEnabled: realMat.enabled,
      };
    },
    probe: () => controls.probe(),
    cats,
    toggleFullMap: () => hud.toggleFullMap(),
    setMapZoom: (z: number) => hud.setMapZoom?.(z),
    feedSwans: (x = 440, z = 238) => ctx.feedSwans?.(x, z) ?? null,
    setShuttleTour: (on: boolean) => controls.setShuttleTour?.(on) ?? false,
    showToast: (msg: string, ms?: number) => hud.showToast(msg, ms),
    setThirdCamYawOff: (off: number) => controls.setThirdCamYawOff?.(off),
    triggerInteract: () => interactions.trigger(),
    setHour: (h: number) => {
      sky.setAuto(false);
      sky.setHour(h, true);
      ctx.hour = h;
      const nf = sky.getNightFactor();
      ctx.nightF = nf;
      elements.updateNight(nf, ctx.weather, sky.sunColor);
      syncNightMats(nf);
      const nb = getSkyBucket(h);
      if (nb !== lastReflectBucket) {
        lastReflectBucket = nb;
        realMat.onSkyBucketChange(nb);
      }
      hud?.setActiveSkyPreset(nb as SkyPreset);
    },
    setWeather: applyWeather,
    setTier: applyTier,
    setMode: (m: ViewMode) => controls.setMode(m),
    snap: (x: number, z: number, dist?: number, pitch?: number, yaw?: number) => controls.snap(x, z, dist, pitch, yaw),
    flyTo: (x: number, z: number, dist?: number, pitch?: number, yaw?: number) => controls.flyTo(x, z, dist, pitch, yaw),
    teleport: (x: number, z: number) => controls.teleport(x, z),
    setCameraDirect: (pos: [number, number, number], look: [number, number, number]) =>
      controls.setCameraDirect(new THREE.Vector3(...pos), new THREE.Vector3(...look)),
    renderDirect: (pos: [number, number, number], look: [number, number, number]) => {
      pause();
      camera.position.set(pos[0], pos[1], pos[2]);
      camera.lookAt(look[0], look[1], look[2]);
      camera.updateMatrixWorld(true);
      post.render(sky.getNightFactor(), sky.getExposure(), sky.sunDir, sky.sunColor, ctx.hour);
    },
    captureUltraCover: (
      width: number,
      height: number,
      pos: [number, number, number],
      look: [number, number, number],
      fov = 46,
      mime = 'image/webp',
      quality = 0.92
    ) => {
      pause();
      const prevW = renderer.domElement.width;
      const prevH = renderer.domElement.height;
      const prevPR = renderer.getPixelRatio();
      const prevStyleW = renderer.domElement.style.width;
      const prevStyleH = renderer.domElement.style.height;
      const prevFov = camera.fov;
      const prevAspect = camera.aspect;
      const prevPos = camera.position.clone();
      const prevQuat = camera.quaternion.clone();
      const lblEl = document.getElementById('labelsLayer');
      const hudEl = document.getElementById('hudRoot');
      const prevLabels = lblEl?.style.display ?? '';
      const prevHud = hudEl?.style.display ?? '';
      const prevLabelsVisible = controls.areLabelsVisible();
      if (lblEl) lblEl.style.display = 'none';
      if (hudEl) hudEl.style.display = 'none';
      try {
        controls.setLabelsVisible(false);
        camera.fov = fov;
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        camera.position.set(pos[0], pos[1], pos[2]);
        camera.lookAt(look[0], look[1], look[2]);
        camera.updateMatrixWorld(true);

        // Temporarily lift maxRenderWidth cap so WebGL2 truly renders at native 4K (3840x2160)
        const coverCfg = {
          ...activeQuality,
          maxDpr: 2,
          maxRenderWidth: Math.max(width, activeQuality.maxRenderWidth),
          msaaSamples: width >= 3000 ? 0 : activeQuality.msaaSamples,
        };
        post.applyQuality(coverCfg);
        renderer.setPixelRatio(1);
        renderer.setSize(width, height, false);
        post.resize(width, height, 1);

        // Update sky, shadows and road bounce cleanly for the exact sunset camera pose
        sky.update(0.016, elapsed + 0.016, camera.position);
        const nf = sky.getNightFactor();
        elements.updateNight(nf, ctx.weather, sky.sunColor);
        syncNightMats(nf);
        shadowRig.update(0.016, renderer, sky.sunDir, sky.sunColor, nf, ctx.weather, new THREE.Vector3(...look), 'orbit', 220);
        if (ctx.roadPavementUniforms && ctx.weather !== 'sandstorm') {
          water.setVisible(false);
          try {
            roadBounce.update(renderer, scene, camera, activeQuality.tier, false, 0.205, roadHideList, true, roadCullGroups);
          } finally {
            water.setVisible(true);
          }
          ctx.roadPavementUniforms.uBounceMap.value = roadBounce.uniforms.uBounceMap.value;
          ctx.roadPavementUniforms.uBounceTransform.value.copy(roadBounce.uniforms.uBounceTransform.value);
          ctx.roadPavementUniforms.uBounceReady.value = roadBounce.uniforms.uBounceReady.value;
        }
        post.render(nf, sky.getExposure(), sky.sunDir, sky.sunColor, ctx.hour);
        post.render(nf, sky.getExposure(), sky.sunDir, sky.sunColor, ctx.hour);
        const dataUrl = renderer.domElement.toDataURL(mime, quality);
        return { width: renderer.domElement.width, height: renderer.domElement.height, dataUrl };
      } finally {
        post.applyQuality(activeQuality);
        camera.fov = prevFov;
        camera.aspect = prevAspect;
        camera.position.copy(prevPos);
        camera.quaternion.copy(prevQuat);
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld(true);
        renderer.setPixelRatio(prevPR);
        renderer.setSize(Math.max(1, Math.round(prevW / prevPR)), Math.max(1, Math.round(prevH / prevPR)), false);
        renderer.domElement.style.width = prevStyleW;
        renderer.domElement.style.height = prevStyleH;
        post.resize(Math.max(1, Math.round(prevW / prevPR)), Math.max(1, Math.round(prevH / prevPR)), prevPR);
        controls.setLabelsVisible(prevLabelsVisible);
        if (lblEl) lblEl.style.display = prevLabels;
        if (hudEl) hudEl.style.display = prevHud;
        applyResize(true);
      }
    },
    setLeaves: (on: boolean) => ctx.setLeavesEnabled?.(on),
    setAo: (on: boolean) => post.setAoEnabled(on),
    setShaderFx: (on: boolean) => post.setShaderEnhanced(on),
    setLabels: (on: boolean) => controls.setLabelsVisible(on),
    cycleVehicle,
    toggleBike: () => {
      const on = controls.toggleBike();
      hud.syncBikeState(on);
      return on;
    },
    toggleSit: () => {
      const r = controls.toggleSit();
      hud.syncSitState(r.sitting);
      return r;
    },
    shoot: () => {
      const p = controls.playerRaw();
      avatar.triggerAction('shoot');
      return sports.shootBasketball(p.x, p.feet, p.z, p.yaw);
    },
    kick: () => {
      const p = controls.playerRaw();
      avatar.triggerAction('kick');
      return sports.kickSoccerBall(p.x, p.feet, p.z, p.yaw);
    },
    audioState: () => audio.state(),
    mp: {
      ensure: ensureMultiplayer,
      getSession: () => mpSession,
    },
    isPaused: () => isEffectivelyPaused(),
    setModalPaused,
    pause,
    resume,
    applySpot,
    resetDefaultView,
    tick: (n = 1, dt = 0.016) => {
      for (let i = 0; i < n; i++) renderFrame(dt);
    },
  };

  // Pre-load async campus assets & compile/upload shaders while loading screen stays opaque (zero post-load hitch!)
  setLoadText('正在加载实景植被、载具与角色模型…', 74);
  if (elements.readyPromise) {
    await Promise.race([elements.readyPromise, new Promise<void>((r) => setTimeout(r, 3200))]);
  }
  syncSceneAnisotropyAndFoliage(activeQuality);
  setLoadText('正在预编译着色器与上传 GPU 纹理…', 86);
  await prewarmer.warmAllNow(14);
  setLoadText('正在烘焙环境反射并预热渲染帧…', 95);
  lastReflectBucket = getSkyBucket(ctx.hour);
  realMat.bakeReflection(lastReflectBucket, true);
  for (let wi = 0; wi < 6; wi++) {
    renderFrame(0.016);
  }
  firstFrameDone = true;
  setLoadText('校园已就绪，欢迎进入新疆工业学院', 100);
  loadScreen.style.opacity = '0';
  setTimeout(() => {
    loadScreen.style.display = 'none';
  }, 220);

  const dispose = () => {
    stopRaf();
    if (resizeTimer !== null) {
      clearTimeout(resizeTimer);
      resizeTimer = null;
    }
    window.removeEventListener('resize', onResize);
    window.removeEventListener('keydown', onGlobalShortcutKeyDown);
    interactPromptBtn?.removeEventListener('click', onInteractPromptClick);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('pageshow', onPageShow);
    document.removeEventListener('freeze', onFreeze);
    document.removeEventListener('resume', onDocResume);
    window.removeEventListener('pointerdown', onGestureAudioRecover);
    window.removeEventListener('keydown', onGestureAudioRecover);
    renderer.domElement.removeEventListener('webglcontextlost', handleWebglContextLost);
    renderer.domElement.removeEventListener('webglcontextrestored', handleWebglContextRestored);
    interactions.dispose();
    mpSession?.dispose();
    mpSession = null;
    controls.dispose?.();
    hud?.dispose?.();
    audio.suspendForPause();
    sky.dispose();
    water.dispose();
    post.dispose();
    roadBounce.dispose();
    bodyShadow.dispose();
    shadowRig.light.shadow.map?.dispose();
    shadowRig.light.dispose();
    realMat.dispose();
    disposeWorldDetailPbr();
    renderer.dispose();
  };

  const openMultiplayer = () => {
    if (import.meta.env.VITE_ENABLE_MP === 'false') return;
    void ensureMultiplayer().then((s) => s?.openPanel());
  };

  clock.start();
  loop();

  if (opts.openMultiplayer && import.meta.env.VITE_ENABLE_MP !== 'false') {
    openMultiplayer();
  }

  return { pause, resume, applySpot, resetDefaultView, setModalPaused, openMultiplayer, dispose };
}
