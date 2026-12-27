import * as THREE from 'three';
import { isUiModalOrInputActive } from '../ui/inputGuards';
import {
  bounds,
  buildings,
  campusWaterBodies,
  EAST_DORM_SW_CURVE_PTS,
  EAST_DORM_SW_CURVE_W,
  EAST_OUTER_ROAD_PTS,
  EAST_OUTER_ROAD_W,
  landmarks,
  NE_CURVE_PTS,
  NE_CURVE_W,
  NORTH_GATE_ARC_PTS,
  NORTH_GATE_ARC_W,
  roads,
  SE_CURVE_PTS,
  SE_CURVE_W,
  WEST_SOUTH_CURVE_PTS,
  WEST_SOUTH_CURVE_W,
} from '../world/layout';
import type { BuildingInfo, CampusContext, ControlsProbeHost, OrbitSubMode, RawPlayerSnapshot, ViewMode } from '../world/types';
import { VEHICLE_SPECS } from '../world/campusVehicles';
import { HERO_LANDMARK_NAMES, resolveLabelCollisions, type LabelCandidate } from './labelLayout';

export type OrbitDragTool = 'rotate' | 'pan';
export type VirtualControlKey = 'throttle' | 'brake' | 'steerLeft' | 'steerRight' | 'boost' | 'handbrake' | 'flyUp' | 'flyDown' | 'jump' | 'sprint';

export interface CampusControlsApi extends ControlsProbeHost {
  update: (dt: number) => void;
  setMode: (m: ViewMode) => void;
  setOrbitSubMode: (sub: OrbitSubMode) => void;
  getOrbitSubMode: () => OrbitSubMode;
  isTouchDefault: () => boolean;
  setVirtualControl: (key: VirtualControlKey, active: boolean) => void;
  clearVirtualControls: () => void;
  setOrbitDragTool: (tool: OrbitDragTool) => void;
  getOrbitDragTool: () => OrbitDragTool;
  getFlySpeed: () => number;
  setFlySpeed: (speed: number) => void;
  requestSpectatorPointerLock: () => void;
  setCameraDirect: (pos: THREE.Vector3, lookAt: THREE.Vector3) => void;
  handOffFromCinematic: (pos: THREE.Vector3, lookAt: THREE.Vector3) => void;
  teleport: (x: number, z: number) => boolean;
  flyTo: (x: number, z: number, dist?: number, pitch?: number, yaw?: number) => void;
  snap: (x: number, z: number, dist?: number, pitch?: number, yaw?: number) => void;
  camPos: () => THREE.Vector3;
  focusTarget: () => THREE.Vector3;
  orbitDist: () => number;
  setYaw: (y: number) => void;
  setFpsPitch?: (p: number) => void;
  setThirdCamYawOff?: (off: number) => void;
  enterDriveAt?: (x: number, z: number, yaw: number) => void;
  setLabelsVisible: (on: boolean) => void;
  areLabelsVisible: () => boolean;
  toggleBike: () => boolean;
  setRidingBike: (on: boolean) => void;
  isRidingBike: () => boolean;
  bikePose: () => { riding: boolean; x: number; y: number; z: number; yaw: number; steer: number; speed: number };
  toggleSit: () => { sitting: boolean; label: string | null };
  isSitting: () => boolean;
  setShuttleTour?: (on: boolean) => boolean;
  isShuttleTour?: () => boolean;
  syncVehicleCam: () => void;
  drawMinimap: (canvas: HTMLCanvasElement, viewMode?: 'radar' | 'full') => void;
  teleportFromMinimap: (clientX: number, clientY: number, rect: DOMRect) => void;
  setMapZoom?: (zoom: number) => number;
  getMapZoom?: () => number;
  panFullMap?: (dxPx: number, dzPx: number, rectW: number, rectH: number) => void;
  probe: () => { mode: ViewMode; x: number; z: number; yaw: number };
  driveCam: () => { yawOff: number; pitchOff: number; dist: number };
  lastReject: () => { x: number; z: number; why: string } | null;
  dispose?: () => void;
  onSelectInfo?: (info: BuildingInfo | null, followState?: { canFollow: boolean; following: boolean; toggle: () => void }) => void;
  onModeChange?: (mode: ViewMode) => void;
  onOrbitDragToolChange?: (tool: OrbitDragTool) => void;
  onOrbitSubModeChange?: (sub: OrbitSubMode) => void;
  onFlySpeedChange?: (speed: number) => void;
  onShuttleTourChange?: (on: boolean) => void;
  onUserInterruptCinematic?: () => void;
  onToggleIntroPause?: () => boolean;
}

interface FlyTween {
  t: number;
  from: { yaw: number; pitch: number; dist: number; target: THREE.Vector3 };
  to: { yaw: number; pitch: number; dist: number; target: THREE.Vector3 };
}

function roundRectPath(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.max(0, Math.min(r, Math.abs(w) * 0.5, Math.abs(h) * 0.5));
  if (typeof g.roundRect === 'function') {
    g.roundRect(x, y, w, h, rad);
    return;
  }
  g.moveTo(x + rad, y);
  g.arcTo(x + w, y, x + w, y + h, rad);
  g.arcTo(x + w, y + h, x, y + h, rad);
  g.arcTo(x, y + h, x, y, rad);
  g.arcTo(x, y, x + w, y, rad);
  g.closePath();
}

export function createCampusControls(
  ctx: CampusContext,
  renderer: THREE.WebGLRenderer,
  camera: THREE.PerspectiveCamera,
  joyEl: HTMLElement,
  labelsLayer: HTMLElement,
  touchPreferred = false
): CampusControlsApi {
  const dom = renderer.domElement;
  const col = ctx.collide;
  let mode: ViewMode = 'orbit';

  const coarse = () => (typeof matchMedia === 'function' ? matchMedia('(pointer: coarse)').matches : false);
  const isTouchDefault = () => coarse() || touchPreferred;

  const orbit = {
    yaw: Math.PI * 0.12,
    pitch: 0.52,
    dist: 1050,
    target: new THREE.Vector3(240, 0, 30),
    yawVel: 0,
    pitchVel: 0,
  };

  const spec = {
    pos: new THREE.Vector3(240 + Math.sin(Math.PI * 0.12) * Math.cos(0.52) * 1050, Math.sin(0.52) * 1050, 30 + Math.cos(Math.PI * 0.12) * Math.cos(0.52) * 1050),
    yaw: Math.PI * 0.12,
    pitch: -0.52,
    speed: 62,
    vx: 0,
    vy: 0,
    vz: 0,
  };
  let orbitSubMode: OrbitSubMode = isTouchDefault() ? 'orbit' : 'spectator';
  const specFocus = new THREE.Vector3(240, 0, 30);
  const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

  let shuttleTour = false;
  const shuttleCamPos = new THREE.Vector3();
  const shuttleCamTarget = new THREE.Vector3();
  const shuttleCam = {
    yawOff: 0.14,
    pitchOff: 0.28,
    dist: 8.8,
    smoothYaw: 0,
    smoothPitch: 0.28,
    smoothTarget: new THREE.Vector3(),
    ready: false,
  };

  const fps = {
    pos: new THREE.Vector3(0, 1.7, -210),
    yaw: Math.PI,
    pitch: 0,
    vy: 0,
    vx: 0,
    vz: 0,
    acc: 0,
    coyote: 0,
    onGround: true,
    bobPhase: 0,
    bobEnv: 0,
    dip: 0,
    dipV: 0,
    lean: 0,
    t: 0,
    lastDt: 0,
    hitX: false,
    hitZ: false,
  };

  const drv = {
    x: 0,
    z: -165,
    yaw: Math.PI / 2,
    sp: 0,
    vx: 0,
    vz: 0,
    steer: 0,
    pitch: 0,
    roll: 0,
    t: 0,
    boost: false,
    camYawOff: 0,
    camPitchOff: 0.26,
    camDist: 9.4,
    idleOrbitT: 0,
    smoothCamYaw: Math.PI / 2,
    smoothCamPitch: 0.26,
    smoothTarget: new THREE.Vector3(0, 2.0, -165),
    camReady: false,
  };

  const tp = { dist: 4.2, smoothArm: 4.2, smoothCamY: 3.2, hasCamY: false, camYawOff: 0 };
  let keys: Record<string, boolean> = {};
  const vCtrl: Record<VirtualControlKey, boolean> = {
    throttle: false,
    brake: false,
    steerLeft: false,
    steerRight: false,
    boost: false,
    handbrake: false,
    flyUp: false,
    flyDown: false,
    jump: false,
    sprint: false,
  };
  const joy = { x: 0, y: 0, on: false };
  let fly: FlyTween | null = null;
  let followIdx = -1;
  let orbitDragTool: OrbitDragTool = 'rotate';
  let lastReject: { x: number; z: number; why: string } | null = null;
  let labelsOn = true;
  let ridingBike = false;
  let bikeSteer = 0;
  let bikePedal = 0;
  let bikeSpeed = 0;
  let bikeBellCd = 0;
  let sitting = false;
  let seatedBench: { x: number; z: number; yaw: number; label?: string } | null = null;
  let lastVehicleKind = ctx.driveCar?.kind ?? 'ev-sedan';
  let borrowedParkedRoadster = false;

  const EYE = 1.7;
  const R = 0.34;

    const labelNodes = ctx.labels.map((lb, id) => {
    const isHero = HERO_LANDMARK_NAMES.has(lb.name) || lb.name === '北大门' || lb.name === '北校门2';
    const isSports = /运动场|体育馆|游泳馆|球场/.test(lb.name);
    const isLiving = /榴园|食堂|宿舍|后勤|派出所|锅炉/.test(lb.name);
    const catCls =
      lb.kind === 'planned'
        ? 'campus-label campus-label-planned'
        : lb.kind === 'external'
          ? 'campus-label campus-label-external'
          : isHero
            ? 'campus-label campus-label-hero'
            : isSports
              ? 'campus-label campus-label-sports'
              : isLiving
                ? 'campus-label campus-label-living'
                : 'campus-label campus-label-academic';
    const el = document.createElement('div');
    el.className = catCls;
    el.textContent = lb.name;
    el.style.display = 'none';
    labelsLayer.appendChild(el);
    return {
      id,
      el,
      isPlanned: lb.kind === 'planned',
      v: new THREE.Vector3(lb.x, lb.y, lb.z),
      priority: lb.kind === 'external' ? 0 : isHero ? 3 : isSports ? 2 : 1,
      w: Math.max(48, lb.name.length * 12 + 24),
      h: 26,
      measured: false,
      lastVis: false,
      lastTx: -9999,
      lastTy: -9999,
      lastOp: -1,
    };
  });

  // Pre-filter solid building occluders + label-only raised beams (North Gate lintel) for fast zero-alloc ray culling
  const occluderSolids = ctx.collide.solids.filter((s) =>
    s.t === 0
      ? s.h >= 4.8 && s.maxX - s.minX >= 3.5 && s.maxZ - s.minZ >= 3.5
      : s.t === 1
        ? s.h >= 4.8 && s.hw >= 2.0 && s.hd >= 2.0
        : false
  );
  const rayHitSlab = (
    ox: number, oy: number, oz: number,
    dx: number, dy: number, dz: number,
    x0: number, x1: number, y0: number, y1: number, z0: number, z1: number
  ): boolean => {
    let tmin = 0.02;
    let tmax = 0.92;
    if (Math.abs(dx) < 1e-6) {
      if (ox < x0 || ox > x1) return false;
    } else {
      const inv = 1 / dx;
      let a = (x0 - ox) * inv;
      let b = (x1 - ox) * inv;
      if (a > b) { const tmp = a; a = b; b = tmp; }
      if (a > tmin) tmin = a;
      if (b < tmax) tmax = b;
      if (tmin > tmax) return false;
    }
    if (Math.abs(dy) < 1e-6) {
      if (oy < y0 || oy > y1) return false;
    } else {
      const inv = 1 / dy;
      let a = (y0 - oy) * inv;
      let b = (y1 - oy) * inv;
      if (a > b) { const tmp = a; a = b; b = tmp; }
      if (a > tmin) tmin = a;
      if (b < tmax) tmax = b;
      if (tmin > tmax) return false;
    }
    if (Math.abs(dz) < 1e-6) {
      if (oz < z0 || oz > z1) return false;
    } else {
      const inv = 1 / dz;
      let a = (z0 - oz) * inv;
      let b = (z1 - oz) * inv;
      if (a > b) { const tmp = a; a = b; b = tmp; }
      if (a > tmin) tmin = a;
      if (b < tmax) tmax = b;
      if (tmin > tmax) return false;
    }
    return tmin <= tmax;
  };
  const isLabelOccluded = (ox: number, oy: number, oz: number, tx: number, ty: number, tz: number): boolean => {
    const dx = tx - ox;
    const dy = ty - oy;
    const dz = tz - oz;
    const extra = ctx.labelOccluders;
    if (extra) {
      for (let i = 0; i < extra.length; i++) {
        const b = extra[i];
        if (tx >= b.minX - 2.0 && tx <= b.maxX + 2.0 && tz >= b.minZ - 2.0 && tz <= b.maxZ + 2.0) continue;
        if (rayHitSlab(ox, oy, oz, dx, dy, dz, b.minX, b.maxX, b.base, b.h, b.minZ, b.maxZ)) return true;
      }
    }
    for (let i = 0; i < occluderSolids.length; i++) {
      const s = occluderSolids[i];
      if (s.t === 0) {
        if (tx >= s.minX - 3.5 && tx <= s.maxX + 3.5 && tz >= s.minZ - 3.5 && tz <= s.maxZ + 3.5) continue;
        if (rayHitSlab(ox, oy, oz, dx, dy, dz, s.minX, s.maxX, s.base ?? 0, s.h, s.minZ, s.maxZ)) return true;
      } else if (s.t === 1) {
        const rtx = tx - s.cx;
        const rtz = tz - s.cz;
        const ltx = rtx * s.c + rtz * s.s;
        const ltz = -rtx * s.s + rtz * s.c;
        if (Math.abs(ltx) <= s.hw + 3.5 && Math.abs(ltz) <= s.hd + 3.5) continue;
        const rox = ox - s.cx;
        const roz = oz - s.cz;
        const lox = rox * s.c + roz * s.s;
        const loz = -rox * s.s + roz * s.c;
        const ldx = dx * s.c + dz * s.s;
        const ldz = -dx * s.s + dz * s.c;
        if (rayHitSlab(lox, oy, loz, ldx, dy, ldz, -s.hw, s.hw, s.base ?? 0, s.h, -s.hd, s.hd)) return true;
      }
    }
    return false;
  };

  const ptrs = new Map<number, { x: number; y: number; b: number; type: string; t: number }>();
  let pinch0 = 0;
  let pinchMid0: [number, number] | null = null;
  let dist0 = 0;
  let specY0 = 40;
  let downAt: [number, number] | null = null;
  let wasMultiTouch = false;

  function anchorPinch() {
    if (ptrs.size !== 2) return;
    const a = [...ptrs.values()];
    pinch0 = Math.max(10, Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y));
    pinchMid0 = [(a[0].x + a[1].x) * 0.5, (a[0].y + a[1].y) * 0.5];
    dist0 = shuttleTour ? shuttleCam.dist : mode === 'third' ? tp.dist : mode === 'drive' ? drv.camDist : orbit.dist;
    specY0 = spec.pos.y;
  }

  function syncSpecFromOrbit() {
    const cp = Math.cos(orbit.pitch);
    const sp = Math.sin(orbit.pitch);
    spec.pos.set(
      orbit.target.x + Math.sin(orbit.yaw) * cp * orbit.dist,
      Math.max(2.0, orbit.target.y + sp * orbit.dist),
      orbit.target.z + Math.cos(orbit.yaw) * cp * orbit.dist
    );
    spec.yaw = orbit.yaw;
    spec.pitch = THREE.MathUtils.clamp(-orbit.pitch, -1.46, 1.46);
    spec.vx = spec.vy = spec.vz = 0;
  }

  function getAerialRayTarget(): { target: THREE.Vector3; dist: number } {
    const yaw = orbitSubMode === 'spectator' ? spec.yaw : orbit.yaw;
    const pitch = orbitSubMode === 'spectator' ? spec.pitch : -orbit.pitch;
    const cp = Math.cos(pitch);
    const fwdX = -Math.sin(yaw) * cp;
    const fwdY = Math.sin(pitch);
    const fwdZ = -Math.cos(yaw) * cp;
    const camY = Math.max(2.0, camera.position.y);
    const ahead = fwdY < -0.06 ? THREE.MathUtils.clamp(camY / -fwdY, 24, 620) : Math.max(85, camY * 2.2);
    specFocus.set(camera.position.x + fwdX * ahead, 0, camera.position.z + fwdZ * ahead);
    return { target: specFocus, dist: ahead };
  }

  function syncOrbitFromSpec() {
    const cp = Math.cos(spec.pitch);
    const fwdX = -Math.sin(spec.yaw) * cp;
    const fwdY = Math.sin(spec.pitch);
    const fwdZ = -Math.cos(spec.yaw) * cp;
    const dist = fwdY < -0.06 ? THREE.MathUtils.clamp(spec.pos.y / -fwdY, 24, 620) : 95;
    orbit.target.set(
      THREE.MathUtils.clamp(spec.pos.x + fwdX * dist, bounds.minX - 120, bounds.maxX + 120),
      0,
      THREE.MathUtils.clamp(spec.pos.z + fwdZ * dist, bounds.minZ - 120, bounds.maxZ + 120)
    );
    orbit.dist = Math.max(22, spec.pos.distanceTo(orbit.target));
    orbit.yaw = spec.yaw;
    orbit.pitch = THREE.MathUtils.clamp(-spec.pitch, 0.1, 1.42);
  }

  function setSpecOrientationFromLookAt(pos: THREE.Vector3, lookAt: THREE.Vector3) {
    spec.pos.copy(pos);
    spec.pos.y = Math.max(1.6, spec.pos.y);
    const d = lookAt.clone().sub(spec.pos);
    const len = d.length() || 1;
    d.divideScalar(len);
    spec.pitch = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(d.y, -0.99, 0.99)), -1.46, 1.46);
    spec.yaw = Math.atan2(-d.x, -d.z);
    spec.vx = spec.vy = spec.vz = 0;
    syncOrbitFromSpec();
  }

  function syncCursor() {
    if (mode !== 'orbit') {
      dom.style.cursor = '';
      return;
    }
    const dragging = ptrs.size > 0;
    if (orbitSubMode === 'spectator') {
      dom.style.cursor = dragging ? 'grabbing' : 'grab';
      return;
    }
    if (orbitDragTool === 'pan') dom.style.cursor = dragging ? 'grabbing' : 'grab';
    else dom.style.cursor = dragging ? 'move' : '';
  }

  function panOrbitByDelta(dx: number, dy: number) {
    followIdx = -1;
    if (orbitSubMode === 'spectator') {
      const s = Math.max(0.05, spec.speed * 0.0022);
      const rightX = Math.cos(spec.yaw);
      const rightZ = -Math.sin(spec.yaw);
      spec.pos.x = THREE.MathUtils.clamp(spec.pos.x - dx * rightX * s, bounds.minX - 280, bounds.maxX + 280);
      spec.pos.z = THREE.MathUtils.clamp(spec.pos.z - dx * rightZ * s, bounds.minZ - 280, bounds.maxZ + 280);
      spec.pos.y = THREE.MathUtils.clamp(spec.pos.y + dy * s, 1.6, 420);
      return;
    }
    const s = Math.max(0.06, orbit.dist * 0.0017);
    const rightX = Math.cos(orbit.yaw);
    const rightZ = -Math.sin(orbit.yaw);
    const fwdX = -Math.sin(orbit.yaw);
    const fwdZ = -Math.cos(orbit.yaw);
    orbit.target.x = THREE.MathUtils.clamp(
      orbit.target.x - dx * rightX * s + dy * fwdX * s,
      bounds.minX - 140,
      bounds.maxX + 140
    );
    orbit.target.z = THREE.MathUtils.clamp(
      orbit.target.z - dx * rightZ * s + dy * fwdZ * s,
      bounds.minZ - 140,
      bounds.maxZ + 140
    );
  }

  dom.addEventListener('pointerdown', (e) => {
    apiRef.onUserInterruptCinematic?.();
    downAt = [e.clientX, e.clientY];
    try {
      dom.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic event without active pointer
    }
    const now = performance.now();
    if (ptrs.size === 0) wasMultiTouch = false;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, b: e.button, type: e.pointerType, t: now });
    orbit.yawVel = 0;
    orbit.pitchVel = 0;
    if (ptrs.size >= 2) {
      wasMultiTouch = true;
      if (ptrs.size === 2) anchorPinch();
    }
    if (mode === 'fps' && !isTouchDefault() && document.pointerLockElement !== dom) {
      try {
        Promise.resolve(dom.requestPointerLock?.()).catch(() => {});
      } catch {}
    }
    syncCursor();
  });

  let pointerLockAcquiredAt = 0;
  dom.addEventListener('pointermove', (e) => {
    if (document.pointerLockElement === dom) {
      // 过滤 Windows Chromium 指针锁定瞬间及光标回中产生的异常超大跳变尖峰，彻底杜绝直走时视角突转
      if (performance.now() - pointerLockAcquiredAt < 80) return;
      const rawMx = e.movementX || 0;
      const rawMy = e.movementY || 0;
      if (Math.abs(rawMx) > 260 || Math.abs(rawMy) > 260) return;
      const mx = THREE.MathUtils.clamp(rawMx, -120, 120);
      const my = THREE.MathUtils.clamp(rawMy, -120, 120);
      if (mode === 'fps') {
        fps.yaw -= mx * 0.0024;
        fps.pitch = Math.max(-1.4, Math.min(1.4, fps.pitch - my * 0.0024));
        return;
      }
      if (mode === 'orbit' && orbitSubMode === 'spectator') {
        fly = null;
        followIdx = -1;
        spec.yaw -= mx * 0.0022;
        spec.pitch = Math.max(-1.46, Math.min(1.46, spec.pitch - my * 0.0022));
        return;
      }
    }
    const p = ptrs.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    const now = performance.now();
    const dtMove = Math.max(0.008, Math.min(0.08, (now - p.t) / 1000));
    p.x = e.clientX;
    p.y = e.clientY;
    p.t = now;

    if (ptrs.size === 2) {
      const a = [...ptrs.values()];
      const d = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
      const midX = (a[0].x + a[1].x) * 0.5;
      const midY = (a[0].y + a[1].y) * 0.5;
      if (pinchMid0 && mode === 'orbit') {
        fly = null;
        panOrbitByDelta(midX - pinchMid0[0], midY - pinchMid0[1]);
      }
      pinchMid0 = [midX, midY];
      if (pinch0 > 1 && d > 1) {
        const ratio = pinch0 / d;
        if (shuttleTour) shuttleCam.dist = THREE.MathUtils.clamp(dist0 * ratio, 6.5, 22);
        else if (mode === 'third') tp.dist = Math.max(2.2, Math.min(12, dist0 * ratio));
        else if (mode === 'drive') drv.camDist = THREE.MathUtils.clamp(dist0 * ratio, 5.5, 18);
        else if (orbitSubMode === 'spectator') {
          spec.pos.y = THREE.MathUtils.clamp(specY0 * ratio, 1.6, 360);
        } else {
          orbit.dist = Math.max(18, Math.min(2200, dist0 * ratio));
        }
      }
      return;
    }

    if (shuttleTour) {
      shuttleCam.yawOff = wrapAngle(shuttleCam.yawOff - dx * 0.0055);
      shuttleCam.pitchOff = THREE.MathUtils.clamp(shuttleCam.pitchOff + dy * 0.004, 0.05, 0.92);
      return;
    }

    if (mode === 'orbit') {
      fly = null;
      const isPan = p.b === 2 || p.b === 1 || (p.b === 0 && (e.shiftKey || (orbitSubMode === 'orbit' && orbitDragTool === 'pan')));
      if (isPan) {
        panOrbitByDelta(dx, dy);
      } else if (orbitSubMode === 'spectator') {
        followIdx = -1;
        spec.yaw -= dx * 0.0044;
        spec.pitch = Math.max(-1.46, Math.min(1.46, spec.pitch - dy * 0.0044));
      } else {
        const dyaw = -dx * 0.005;
        const dpitch = dy * 0.005;
        orbit.yaw += dyaw;
        orbit.pitch = Math.max(0.08, Math.min(1.45, orbit.pitch + dpitch));
        if (p.type === 'touch' || isTouchDefault()) {
          const instYawV = THREE.MathUtils.clamp(dyaw / dtMove, -4.5, 4.5);
          const instPitchV = THREE.MathUtils.clamp(dpitch / dtMove, -3.0, 3.0);
          orbit.yawVel = orbit.yawVel * 0.45 + instYawV * 0.55;
          orbit.pitchVel = orbit.pitchVel * 0.45 + instPitchV * 0.55;
        }
      }
    } else if (mode === 'drive') {
      drv.camYawOff = wrapAngle(drv.camYawOff - dx * 0.0055);
      drv.camPitchOff = THREE.MathUtils.clamp(drv.camPitchOff + dy * 0.004, 0.04, 0.95);
      drv.idleOrbitT = 0;
    } else if (mode === 'third') {
      // Smooth 360° free orbit around the character so user can rotate to inspect the front face!
      tp.camYawOff -= dx * 0.006;
      fps.pitch = Math.max(-0.18, Math.min(1.25, fps.pitch - dy * 0.005));
    } else if (p.type === 'touch' || isTouchDefault() || mode === 'fps') {
      const cdx = THREE.MathUtils.clamp(dx, -160, 160);
      const cdy = THREE.MathUtils.clamp(dy, -160, 160);
      fps.yaw -= cdx * 0.005;
      fps.pitch = Math.max(-1.4, Math.min(1.4, fps.pitch - cdy * 0.005));
    }
  });

  const ptrUp = (e: PointerEvent) => {
    const prev = ptrs.get(e.pointerId);
    if (prev && performance.now() - prev.t > 90) {
      orbit.yawVel = 0;
      orbit.pitchVel = 0;
    }
    ptrs.delete(e.pointerId);
    if (ptrs.size === 2) {
      anchorPinch();
    } else {
      pinch0 = 0;
      pinchMid0 = null;
    }
    syncCursor();
  };
  dom.addEventListener('pointerup', ptrUp);
  dom.addEventListener('pointercancel', ptrUp);
  dom.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      if (shuttleTour) {
        shuttleCam.dist = THREE.MathUtils.clamp(shuttleCam.dist * (1 + Math.sign(e.deltaY) * 0.1), 6.5, 22);
      } else if (mode === 'orbit') {
        if (orbitSubMode === 'spectator') {
          const step = e.deltaY < 0 ? 1.15 : 1 / 1.15;
          spec.speed = Math.round(THREE.MathUtils.clamp(spec.speed * step, 8, 180));
          apiRef.onFlySpeedChange?.(spec.speed);
        } else {
          orbit.dist = Math.max(18, Math.min(2200, orbit.dist * (1 + Math.sign(e.deltaY) * 0.12)));
        }
      } else if (mode === 'third') tp.dist = Math.max(2.2, Math.min(12, tp.dist * (1 + Math.sign(e.deltaY) * 0.12)));
      else if (mode === 'drive') drv.camDist = THREE.MathUtils.clamp(drv.camDist * (1 + Math.sign(e.deltaY) * 0.1), 5.5, 18);
    },
    { passive: false }
  );
  dom.addEventListener('contextmenu', (e) => e.preventDefault());
  dom.addEventListener('mousedown', (e) => {
    if (e.button === 1) e.preventDefault();
  });

  // Keyboard bindings (anti-stuck-keys: keyup/blur always clear, modal/popover opening resets movement keys)
  const onKeyDown = (e: KeyboardEvent) => {
    if (isUiModalOrInputActive(e.target)) {
      keys = {};
      return;
    }
    keys[e.code] = true;
    if (e.code === 'Space' && !e.repeat && apiRef.onToggleIntroPause?.()) {
      e.preventDefault();
      return;
    }
    const isFlightKey =
      e.code === 'KeyW' ||
      e.code === 'KeyS' ||
      e.code === 'KeyA' ||
      e.code === 'KeyD' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight' ||
      e.code === 'Escape';
    if (isFlightKey) apiRef.onUserInterruptCinematic?.();
    if (e.code === 'Escape' && shuttleTour) {
      shuttleTour = false;
      apiRef.onShuttleTourChange?.(false);
    }
    if (e.code === 'Space' && (mode !== 'orbit' || orbitSubMode === 'spectator')) e.preventDefault();
    if (e.code === 'KeyL' && !e.repeat && mode === 'orbit' && orbitSubMode === 'spectator') {
      if (document.pointerLockElement === dom) {
        try { document.exitPointerLock?.(); } catch {}
      } else {
        try { Promise.resolve(dom.requestPointerLock?.()).catch(() => {}); } catch {}
      }
    }
  };
  const onKeyUp = (e: KeyboardEvent) => {
    keys[e.code] = false;
  };
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  const resetTransientInputs = () => {
    keys = {};
    endJoy();
    clearVirtualControls();
    ptrs.clear();
    pinch0 = 0;
    pinchMid0 = null;
    wasMultiTouch = false;
    orbit.yawVel = 0;
    orbit.pitchVel = 0;
    syncCursor();
  };
  const onVisibilityChange = () => {
    if (document.hidden) resetTransientInputs();
  };
  const onPopoverToggle = (e: Event) => {
    const target = e.target as HTMLElement | null;
    if (!target || !target.hasAttribute?.('popover')) return;
    const evState = (e as Event & { newState?: string }).newState;
    if (evState === 'open') {
      resetTransientInputs();
    }
  };
  document.addEventListener('visibilitychange', onVisibilityChange);
  document.addEventListener('toggle', onPopoverToggle, true);
  window.addEventListener('blur', resetTransientInputs);

  const crosshairEl = document.getElementById('crosshair');
  function syncCrosshair() {
    if (document.pointerLockElement === dom) {
      pointerLockAcquiredAt = performance.now();
      ptrs.clear();
    }
    if (crosshairEl) {
      crosshairEl.style.display = mode === 'fps' || document.pointerLockElement === dom ? 'block' : 'none';
    }
  }
  document.addEventListener('pointerlockchange', syncCrosshair);
  syncCrosshair();

  const knob = joyEl.querySelector('.knob') as HTMLElement | null;
  let joyRect: DOMRect | null = null;
  let joyPointerId = -1;
  const onWindowResize = () => {
    joyRect = null;
  };
  window.addEventListener('resize', onWindowResize);
  function moveJoy(e: PointerEvent) {
    const r = joyRect || (joyRect = joyEl.getBoundingClientRect());
    const halfW = r.width * 0.5 || 57;
    const halfH = r.height * 0.5 || 57;
    let dx = (e.clientX - r.left - halfW) / halfW;
    let dy = (e.clientY - r.top - halfH) / halfH;
    const m = Math.hypot(dx, dy);
    if (m < 0.14) {
      joy.x = 0;
      joy.y = 0;
      if (knob) knob.style.transform = '';
      return;
    }
    const k = Math.min(1, m);
    dx = (dx / m) * k;
    dy = (dy / m) * k;
    joy.x = dx;
    joy.y = dy;
    if (knob) knob.style.transform = `translate3d(${(dx * 30).toFixed(1)}px, ${(dy * 30).toFixed(1)}px, 0)`;
  }
  function endJoy(e?: PointerEvent) {
    if (e && joyPointerId !== -1 && e.pointerId !== joyPointerId) return;
    joyPointerId = -1;
    joy.on = false;
    joy.x = 0;
    joy.y = 0;
    if (knob) knob.style.transform = '';
  }
  joyEl.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    apiRef.onUserInterruptCinematic?.();
    joyPointerId = e.pointerId;
    joyRect = joyEl.getBoundingClientRect();
    try {
      joyEl.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events
    }
    joy.on = true;
    moveJoy(e);
  });
  joyEl.addEventListener('pointermove', (e) => {
    if (joy.on && e.pointerId === joyPointerId) moveJoy(e);
  });
  joyEl.addEventListener('pointerup', endJoy);
  joyEl.addEventListener('pointercancel', endJoy);
  joyEl.addEventListener('lostpointercapture', endJoy);

  const groundAt = (x: number, z: number, feetY: number) => col.ground(x, z, feetY);
  const v3 = new THREE.Vector3();

  function analyticArmDistance(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxDist: number): number {
    let bestT = maxDist;
    const solids = col.solids;
    const invDx = Math.abs(dx) > 1e-6 ? 1 / dx : 1e9;
    const invDy = Math.abs(dy) > 1e-6 ? 1 / dy : 1e9;
    const invDz = Math.abs(dz) > 1e-6 ? 1 / dz : 1e9;

    for (let i = 0; i < solids.length; i++) {
      const b = solids[i];
      const yMin = b.base || 0;
      const yMax = b.h;
      if (yMax < oy - maxDist || yMin > oy + maxDist) continue;

      if (b.t === 0) {
        if (
          b.maxX < ox - maxDist || b.minX > ox + maxDist ||
          b.maxZ < oz - maxDist || b.minZ > oz + maxDist
        ) {
          continue;
        }
        let tx1 = (b.minX - ox) * invDx;
        let tx2 = (b.maxX - ox) * invDx;
        if (tx1 > tx2) { const tmp = tx1; tx1 = tx2; tx2 = tmp; }
        let ty1 = (yMin - oy) * invDy;
        let ty2 = (yMax - oy) * invDy;
        if (ty1 > ty2) { const tmp = ty1; ty1 = ty2; ty2 = tmp; }
        let tz1 = (b.minZ - oz) * invDz;
        let tz2 = (b.maxZ - oz) * invDz;
        if (tz1 > tz2) { const tmp = tz1; tz1 = tz2; tz2 = tmp; }

        const tEnter = Math.max(tx1, ty1, tz1);
        const tExit = Math.min(tx2, ty2, tz2);
        if (tExit >= Math.max(0.05, tEnter) && tEnter < bestT && tEnter > 0.05) {
          bestT = tEnter;
        }
      } else if (b.t === 1) {
        const relX = ox - b.cx;
        const relZ = oz - b.cz;
        const lox = relX * b.c + relZ * b.s;
        const loz = -relX * b.s + relZ * b.c;
        const ldx = dx * b.c + dz * b.s;
        const ldz = -dx * b.s + dz * b.c;
        const ilx = Math.abs(ldx) > 1e-6 ? 1 / ldx : 1e9;
        const ilz = Math.abs(ldz) > 1e-6 ? 1 / ldz : 1e9;

        let tx1 = (-b.hw - lox) * ilx;
        let tx2 = (b.hw - lox) * ilx;
        if (tx1 > tx2) { const tmp = tx1; tx1 = tx2; tx2 = tmp; }
        let ty1 = (yMin - oy) * invDy;
        let ty2 = (yMax - oy) * invDy;
        if (ty1 > ty2) { const tmp = ty1; ty1 = ty2; ty2 = tmp; }
        let tz1 = (-b.hd - loz) * ilz;
        let tz2 = (b.hd - loz) * ilz;
        if (tz1 > tz2) { const tmp = tz1; tz1 = tz2; tz2 = tmp; }

        const tEnter = Math.max(tx1, ty1, tz1);
        const tExit = Math.min(tx2, ty2, tz2);
        if (tExit >= Math.max(0.05, tEnter) && tEnter < bestT && tEnter > 0.05) {
          bestT = tEnter;
        }
      }
    }
    return bestT < maxDist ? Math.max(1.2, bestT - 0.35) : maxDist;
  }

  function moveFps(dt: number) {
    const ae = document.activeElement;
    const inputBlocked =
      Boolean(ae && (ae.tagName === 'INPUT' || ae.tagName === 'SELECT' || ae.tagName === 'TEXTAREA')) ||
      Boolean(document.querySelector('dialog[open]'));
    const joyMag = inputBlocked ? 0 : Math.hypot(joy.x, joy.y);
    const keyRun = !inputBlocked && !!(keys.ShiftLeft || keys.ShiftRight || vCtrl.sprint);
    let fx = 0;
    let fz = 0;
    if (!inputBlocked) {
      if (keys.KeyW || keys.ArrowUp) fz += 1;
      if (keys.KeyS || keys.ArrowDown) fz -= 1;
      if (keys.KeyA || keys.ArrowLeft) fx -= 1;
      if (keys.KeyD || keys.ArrowRight) fx += 1;
      fx += joy.x;
      fz += -joy.y;
    }
    let mag = Math.hypot(fx, fz);
    if (mag > 1) {
      fx /= mag;
      fz /= mag;
      mag = 1;
    }
    let sp: number;
    let run = keyRun;
    if (sitting && !inputBlocked && (mag > 0.1 || keys.Space)) {
      sitting = false;
      seatedBench = null;
    }
    if (sitting) {
      fps.vx = 0;
      fps.vz = 0;
      fps.acc = 0;
      if (seatedBench) {
        fps.pos.x = seatedBench.x;
        fps.pos.z = seatedBench.z;
        fps.pos.y = groundAt(seatedBench.x, seatedBench.z, 0) + 1.24;
      }
      camera.position.copy(fps.pos);
      camera.rotation.order = 'YXZ';
      camera.rotation.set(fps.pitch, fps.yaw, 0);
      if (mode === 'third') {
        const camYawS = fps.yaw + tp.camYawOff;
        const cp2 = Math.cos(fps.pitch);
        const sp2 = Math.sin(fps.pitch);
        const syS = Math.sin(camYawS);
        const cyS = Math.cos(camYawS);
        camera.position.set(fps.pos.x + syS * cp2 * tp.dist, fps.pos.y + sp2 * tp.dist + 0.35, fps.pos.z + cyS * cp2 * tp.dist);
        camera.lookAt(fps.pos.x, fps.pos.y - 0.12, fps.pos.z);
      }
      return;
    }
    if (ridingBike) {
      if (bikeBellCd > 0) bikeBellCd -= dt;
      if (!inputBlocked && (keys.Space || vCtrl.jump) && bikeBellCd <= 0) {
        ctx.onBikeBell?.();
        bikeBellCd = 0.55;
      }
      const targetSpd = fz >= 0 ? (keyRun ? 13.8 : 9.8) * Math.max(0, fz) : -3.4 * Math.abs(fz);
      const accelRate = fz !== 0 ? 5.2 : 3.2;
      bikeSpeed += (targetSpd - bikeSpeed) * (1 - Math.exp(-accelRate * dt));
      const targetSteer = -fx * 0.85;
      bikeSteer += (targetSteer - bikeSteer) * (1 - Math.exp(-8.5 * dt));
      if (Math.abs(bikeSpeed) > 0.25 && Math.abs(bikeSteer) > 0.01) {
        fps.yaw += bikeSteer * Math.sign(bikeSpeed) * Math.min(1, Math.abs(bikeSpeed) / 4.2) * 1.45 * dt;
      }
      const syB = Math.sin(fps.yaw);
      const cyB = Math.cos(fps.yaw);
      fps.vx = -syB * bikeSpeed;
      fps.vz = -cyB * bikeSpeed;
      bikePedal += (bikeSpeed * dt) / 0.58;
      sp = Math.abs(bikeSpeed);
      run = sp > 9.5;
      const feetB = fps.pos.y - (EYE + 0.14);
      const swB = col.sweep(fps.pos.x, fps.pos.z, fps.vx * dt, fps.vz * dt, 0.52, feetB);
      fps.pos.x = Math.max(bounds.minX, Math.min(bounds.maxX, swB.x));
      fps.pos.z = Math.max(bounds.minZ, Math.min(bounds.maxZ, swB.z));
      fps.hitX = swB.hitX;
      fps.hitZ = swB.hitZ;
      if (swB.hitX || swB.hitZ) bikeSpeed *= 0.2;
      fps.pos.y = groundAt(fps.pos.x, fps.pos.z, feetB) + EYE + 0.14;
      fps.onGround = true;
      if (mode === 'third') {
        const camYawB = fps.yaw + tp.camYawOff;
        const syCam = Math.sin(camYawB);
        const cyCam = Math.cos(camYawB);
        const cpB = Math.cos(fps.pitch);
        const spB = Math.sin(fps.pitch);
        const ox = fps.pos.x;
        const oy = fps.pos.y - 0.12;
        const oz = fps.pos.z;
        const dxB = syCam * cpB;
        const dyB = spB;
        const dzB = cyCam * cpB;
        const bikeBaseDist = Math.max(2.6, tp.dist + 0.4);
        const targetArm = analyticArmDistance(ox, oy, oz, dxB, dyB, dzB, bikeBaseDist);
        const armRate = targetArm < tp.smoothArm ? 22 : 9;
        tp.smoothArm += (targetArm - tp.smoothArm) * (1 - Math.exp(-armRate * dt));
        const dArm = tp.smoothArm;
        const cx = ox + dxB * dArm;
        const cz = oz + dzB * dArm;
        const camY = Math.max(groundAt(cx, cz, 0) + 0.45, oy + 0.28 + dyB * dArm);
        camera.position.set(cx, camY, cz);
        camera.lookAt(ox, oy + 0.05, oz);
      } else {
        camera.position.copy(fps.pos);
        camera.rotation.order = 'YXZ';
        camera.rotation.set(fps.pitch, fps.yaw, bikeSteer * -0.06 * Math.min(1, Math.abs(bikeSpeed) / 8));
      }
      const fovBike = THREE.MathUtils.clamp(68 + Math.abs(bikeSpeed) * 0.75, 68, 79);
      if (Math.abs(camera.fov - fovBike) > 0.08) {
        camera.fov += (fovBike - camera.fov) * (1 - Math.exp(-6 * dt));
        camera.updateProjectionMatrix();
      }
      return;
    }
    if (keyRun) {
      sp = 7.4 * mag;
    } else if (joyMag > 0.01) {
      const sprintBlend = THREE.MathUtils.smoothstep(joyMag, 0.72, 0.98);
      sp = THREE.MathUtils.lerp(3.4, 7.4, sprintBlend) * mag;
      run = sprintBlend > 0.5;
    } else {
      sp = 3.4 * mag;
    }
    const moveYaw = mode === 'third' ? fps.yaw + tp.camYawOff : fps.yaw;
    const syMove = Math.sin(moveYaw);
    const cyMove = Math.cos(moveYaw);

    if (mag > 0) fps.acc = Math.min(1, fps.acc + dt * 12 * (fps.onGround ? 1 : 0.45));
    else fps.acc = 0;

    fps.vx = (fx * cyMove - fz * syMove) * sp * fps.acc;
    fps.vz = (-fx * syMove - fz * cyMove) * sp * fps.acc;
    if (mode === 'third' && mag > 0.05) {
      // Modern 3rd-person feel: character faces movement direction relative to free camera orbit
      const targetCharYaw = Math.atan2(-fps.vx, -fps.vz);
      let dYaw = targetCharYaw - fps.yaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      const step = dYaw * Math.min(1, dt * 12);
      fps.yaw += step;
      // Preserve absolute camera heading while character turns smoothly beneath it
      tp.camYawOff -= step;
    }
    const camYawThird = fps.yaw + tp.camYawOff;
    const sy = Math.sin(mode === 'third' ? camYawThird : fps.yaw);
    const cy = Math.cos(mode === 'third' ? camYawThird : fps.yaw);
    const feet = fps.pos.y - EYE;
    const sw = col.sweep(fps.pos.x, fps.pos.z, fps.vx * dt, fps.vz * dt, R, feet);
    fps.pos.x = Math.max(bounds.minX, Math.min(bounds.maxX, sw.x));
    fps.pos.z = Math.max(bounds.minZ, Math.min(bounds.maxZ, sw.z));
    fps.hitX = sw.hitX;
    fps.hitZ = sw.hitZ;

    const g = groundAt(fps.pos.x, fps.pos.z, feet);
    fps.coyote = fps.onGround ? 0.12 : Math.max(0, fps.coyote - dt);
    if (!inputBlocked && (keys.Space || vCtrl.jump) && fps.coyote > 0) {
      fps.vy = 4.4;
      fps.onGround = false;
      fps.coyote = 0;
    }
    fps.vy -= 12 * dt;
    fps.pos.y += fps.vy * dt;
    if (fps.pos.y - EYE <= g) {
      if (!fps.onGround && fps.vy < -3) fps.dipV = -1.1;
      fps.pos.y = g + EYE;
      fps.vy = 0;
      fps.onGround = true;
    } else {
      fps.onGround = false;
    }

    const spd = Math.hypot(fps.vx, fps.vz);
    fps.lastDt = dt;
    const stride = run ? 1.4 : 0.8;
    fps.bobPhase += dt * (spd / stride) * Math.PI * 2;
    const envT = mag > 0 && fps.onGround ? 1 : 0;
    fps.bobEnv += (envT - fps.bobEnv) * Math.min(1, dt * (envT ? 10 : 6));
    const bobA = fps.bobEnv * Math.min(1, spd / (run ? 6 : 3));
    const ampV = run ? 0.045 : 0.03;
    const ampH = run ? 0.026 : 0.018;
    const p = fps.bobPhase;
    fps.dipV += (-fps.dip * 140 - fps.dipV * 16) * dt;
    fps.dip += fps.dipV * dt;
    fps.t += dt;
    const idle = (1 - Math.min(1, bobA * 4)) * (fps.onGround ? 1 : 0);

    if (mode === 'third') {
      const cp2 = Math.cos(fps.pitch);
      const sp2 = Math.sin(fps.pitch);
      const ox = fps.pos.x;
      const oy = fps.pos.y - 0.1;
      const oz = fps.pos.z;
      const dx2 = sy * cp2;
      const dy2 = sp2;
      const dz2 = cy * cp2;
      const targetArm = analyticArmDistance(ox, oy, oz, dx2, dy2, dz2, tp.dist);
      const armRate = targetArm < tp.smoothArm ? 22 : 9;
      tp.smoothArm += (targetArm - tp.smoothArm) * (1 - Math.exp(-armRate * dt));
      const dArm = tp.smoothArm;

      const cx = ox + dx2 * dArm;
      const cz = oz + dz2 * dArm;
      let targetCamY = oy + 0.1 + dy2 * dArm;
      const gc = groundAt(cx, cz, 0) + 0.3;
      if (targetCamY < gc) targetCamY = gc;
      if (!tp.hasCamY) {
        tp.smoothCamY = targetCamY;
        tp.hasCamY = true;
      } else {
        tp.smoothCamY += (targetCamY - tp.smoothCamY) * (1 - Math.exp(-16 * dt));
      }
      camera.position.set(cx, tp.smoothCamY, cz);
      camera.lookAt(ox, oy, oz);
      const fovT3 = run && fps.acc > 0.5 ? 66 : 60;
      if (Math.abs(camera.fov - fovT3) > 0.05) {
        camera.fov += (fovT3 - camera.fov) * Math.min(1, dt * 6);
        camera.updateProjectionMatrix();
      }
    } else {
      camera.position.copy(fps.pos);
      camera.position.y +=
        (Math.sin(p) + 0.22 * Math.sin(2 * p - 1.2)) * ampV * bobA +
        fps.dip +
        idle * (Math.sin(fps.t * 1.05) * 0.006 + Math.sin(fps.t * 2.7) * 0.0015);
      const lat = Math.cos(p * 0.5) * ampH * bobA;
      camera.position.x += lat * cy;
      camera.position.z -= lat * sy;
      const fovT = run && fps.acc > 0.5 ? 74 : 68;
      if (Math.abs(camera.fov - fovT) > 0.05) {
        camera.fov += (fovT - camera.fov) * Math.min(1, dt * 6);
        camera.updateProjectionMatrix();
      }
      fps.lean += (-fx * 0.012 + (mag > 0 ? fz * 0.004 : 0) - fps.lean) * Math.min(1, dt * 5);
      const rollZ = Math.sin(p * 0.5 + 0.6) * 0.008 * bobA + fps.lean + idle * Math.sin(fps.t * 0.9) * 0.0015;
      camera.rotation.order = 'YXZ';
      camera.rotation.set(fps.pitch, fps.yaw, rollZ);
    }
  }

  const carHit = (x: number, z: number, rad = 1.15) =>
    !!col.blocked(x, z, rad, 0) || x < -590 || x > 1090 || z < -370 || z > 480;

  function moveDrive(dt: number) {
    const vSpec = VEHICLE_SPECS[ctx.driveCar?.kind ?? 'ev-sedan'];
    if (vSpec.kind !== lastVehicleKind) {
      lastVehicleKind = vSpec.kind;
      drv.camDist = vSpec.camDist;
    }
    const boost = !!(keys.ShiftLeft || keys.ShiftRight || vCtrl.boost);
    const hb = !!(keys.Space || vCtrl.handbrake);
    const throttleOn = !!(keys.KeyW || keys.ArrowUp || vCtrl.throttle);
    const brakeOn = !!(keys.KeyS || keys.ArrowDown || vCtrl.brake);
    const steerLeftOn = !!(keys.KeyA || keys.ArrowLeft || vCtrl.steerLeft);
    const steerRightOn = !!(keys.KeyD || keys.ArrowRight || vCtrl.steerRight);
    let sy = Math.sin(drv.yaw);
    let cy = Math.cos(drv.yaw);
    let fx = -sy;
    let fz = -cy;
    let rx = cy;
    let rz = -sy;
    let vf = drv.vx * fx + drv.vz * fz;
    let vl = drv.vx * rx + drv.vz * rz;

    const boostActive = boost && throttleOn;
    drv.boost = boostActive;
    const eng = throttleOn
      ? (boostActive ? vSpec.boostAccel : vSpec.accel)
      : brakeOn
        ? (vf > 0.5 ? -22 : -10)
        : 0;
    vf += eng * dt;
    vf *= Math.pow(boostActive ? 0.990 : 0.986, dt * 60);
    vf = Math.max(-8, Math.min(boostActive ? vSpec.boostSpd : vSpec.maxSpd, vf));
    vl *= Math.exp(-(hb ? 1.6 : 7.5) * dt);

    const steerT = (((steerLeftOn ? 1 : 0) - (steerRightOn ? 1 : 0)) * vSpec.steerMax) / (1 + Math.abs(vf) * 0.055);
    drv.steer += (steerT - drv.steer) * (1 - Math.exp(-8 * dt));
    if (steerT === 0 && Math.abs(drv.steer) < 0.002) drv.steer = 0;
    drv.yaw += (drv.steer * vf * dt) / vSpec.wheelbase;
    sy = Math.sin(drv.yaw);
    cy = Math.cos(drv.yaw);
    fx = -sy;
    fz = -cy;
    rx = cy;
    rz = -sy;
    drv.vx = fx * vf + rx * vl;
    drv.vz = fz * vf + rz * vl;
    const nx = drv.x + drv.vx * dt;
    const nz = drv.z + drv.vz * dt;
    if (carHit(nx, nz, vSpec.colRadius)) {
      vf *= -0.3;
      vl *= 0.3;
      drv.vx = fx * vf + rx * vl;
      drv.vz = fz * vf + rz * vl;
    } else {
      drv.x = nx;
      drv.z = nz;
    }
    drv.sp = vf;

    const dc = ctx.driveCar;
    const wRad = dc?.wheelRadius || vSpec.wheelRadius || 0.34;
    if (dc) {
      dc.group.visible = true;
      if (dc.group.rotation.order !== 'YXZ') dc.group.rotation.order = 'YXZ';
      dc.group.position.set(drv.x, 0.20, drv.z);
      drv.t += dt;
      drv.pitch += (eng * 0.0024 + Math.sin(drv.t * 9) * 0.0025 * Math.min(1, Math.abs(vf) / 8) - drv.pitch) * (1 - Math.exp(-6 * dt));
      drv.roll += (-drv.steer * vf * 0.008 - drv.roll) * (1 - Math.exp(-6 * dt));
      dc.group.rotation.set(drv.pitch, drv.yaw, drv.roll);
      dc.wheels.forEach((w, i) => {
        if (w.rotation.order !== 'YXZ') w.rotation.order = 'YXZ';
        w.rotation.x = (w.rotation.x - (vf * dt) / wRad) % (Math.PI * 2);
        w.rotation.y = i >= 2 ? drv.steer : 0;
      });
    }

    if (Math.abs(vf) > 1.2 && ptrs.size === 0) {
      drv.idleOrbitT += dt;
      if (drv.idleOrbitT > 1.8) {
        drv.camYawOff = wrapAngle(drv.camYawOff) * Math.exp(-3.0 * dt);
        drv.camPitchOff += (0.26 - drv.camPitchOff) * (1 - Math.exp(-2.8 * dt));
      }
    } else if (ptrs.size > 0) {
      drv.idleOrbitT = 0;
    }

    const targetYaw = drv.yaw + drv.camYawOff;
    const targetPitch = drv.camPitchOff;
    v3.set(drv.x, vSpec.camHeight + 0.1, drv.z);
    if (!drv.camReady) {
      drv.smoothCamYaw = targetYaw;
      drv.smoothCamPitch = targetPitch;
      drv.smoothTarget.copy(v3);
      drv.camReady = true;
    } else {
      const yawDelta = wrapAngle(targetYaw - drv.smoothCamYaw);
      const yawRate = ptrs.size > 0 ? 18 : 10;
      drv.smoothCamYaw = wrapAngle(drv.smoothCamYaw + yawDelta * (1 - Math.exp(-yawRate * dt)));
      drv.smoothCamPitch += (targetPitch - drv.smoothCamPitch) * (1 - Math.exp(-14 * dt));
      drv.smoothTarget.lerp(v3, 1 - Math.exp(-15 * dt));
    }
    const cpD = Math.cos(drv.smoothCamPitch);
    const spD = Math.sin(drv.smoothCamPitch);
    camera.position.set(
      drv.smoothTarget.x + Math.sin(drv.smoothCamYaw) * cpD * drv.camDist,
      drv.smoothTarget.y + spD * drv.camDist,
      drv.smoothTarget.z + Math.cos(drv.smoothCamYaw) * cpD * drv.camDist
    );
    const aheadFactor = Math.max(0, 1 - Math.abs(wrapAngle(drv.camYawOff)) * 2.2) * Math.min(1, Math.abs(vf) / 8);
    camera.lookAt(
      drv.smoothTarget.x - Math.sin(drv.yaw) * 1.4 * aheadFactor,
      drv.smoothTarget.y - 0.1,
      drv.smoothTarget.z - Math.cos(drv.yaw) * 1.4 * aheadFactor
    );
    const fovD = Math.min(82, 62 + Math.abs(vf) * 0.55 + (boostActive ? 3.5 : 0));
    if (Math.abs(camera.fov - fovD) > 0.05) {
      camera.fov += (fovD - camera.fov) * Math.min(1, dt * 5);
      camera.updateProjectionMatrix();
    }
  }

  // Picking & double-click teleport
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const apiRef: {
    onSelectInfo?: CampusControlsApi['onSelectInfo'];
    onModeChange?: CampusControlsApi['onModeChange'];
    onOrbitDragToolChange?: CampusControlsApi['onOrbitDragToolChange'];
    onOrbitSubModeChange?: CampusControlsApi['onOrbitSubModeChange'];
    onFlySpeedChange?: CampusControlsApi['onFlySpeedChange'];
    onShuttleTourChange?: CampusControlsApi['onShuttleTourChange'];
    onUserInterruptCinematic?: CampusControlsApi['onUserInterruptCinematic'];
    onToggleIntroPause?: CampusControlsApi['onToggleIntroPause'];
  } = {};

  dom.addEventListener('pointerup', (e) => {
    const skipPick = wasMultiTouch;
    if (ptrs.size === 0) wasMultiTouch = false;
    if (skipPick || e.button !== 0 || !downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 6 || mode !== 'orbit') return;
    ndc.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(ctx.pickables, false)[0];
    if (hit && hit.object.userData.info) {
      apiRef.onSelectInfo?.(hit.object.userData.info as BuildingInfo);
      return;
    }
    if (ctx.peopleApi) {
      let best = -1;
      let bestD = 1e9;
      const pv = new THREE.Vector3();
      const activeN = ctx.peopleApi.active();
      for (let i = 0; i < activeN; i++) {
        const p = ctx.peopleApi.list[i];
        pv.set(p.x, 1, p.z);
        const d = ray.ray.distanceSqToPoint(pv);
        const camD = camera.position.distanceTo(pv);
        if (d < 0.36 && camD < bestD) {
          bestD = camD;
          best = i;
        }
      }
      if (best >= 0) {
        const idx = best;
        const showFollowFor = (targetIdx: number) => {
          apiRef.onSelectInfo?.(ctx.peopleApi!.info(targetIdx), {
            canFollow: true,
            following: followIdx === targetIdx,
            toggle: () => {
              followIdx = followIdx === targetIdx ? -1 : targetIdx;
              showFollowFor(targetIdx);
            },
          });
        };
        showFollowFor(idx);
        return;
      }
    }
    apiRef.onSelectInfo?.(null);
  });

  dom.addEventListener('dblclick', (e) => {
    if (mode === 'fps') return;
    ndc.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const o = ray.ray.origin;
    const dir = ray.ray.direction;
    if (Math.abs(dir.y) < 1e-4) return;
    const tt = (0.16 - o.y) / dir.y;
    if (tt > 0) teleport(o.x + dir.x * tt, o.z + dir.z * tt);
  });

  function teleport(x: number, z: number): boolean {
    lastReject = null;
    if (mode === 'drive') {
      if (x < -440 || x > 850 || z < -265 || z > 320 || col.blocked(x, z, 1, 0)) {
        lastReject = { x, z, why: 'drive-unsafe' };
        return false;
      }
      drv.x = x;
      drv.z = z;
      drv.sp = 0;
      drv.vx = 0;
      drv.vz = 0;
      return true;
    }
    if (mode === 'fps' || mode === 'third') {
      const p = col.findSafe(x, z, R);
      if (!p) {
        lastReject = { x, z, why: 'no-safe' };
        return false;
      }
      fps.pos.set(p.x, col.ground(p.x, p.z, 0) + EYE, p.z);
      fps.vy = 0;
      fps.acc = 0;
      fps.onGround = true;
      return true;
    }
    orbit.target.set(x, 0, z);
    orbit.dist = Math.min(orbit.dist, 120);
    syncSpecFromOrbit();
    return true;
  }

  function syncTouchJoyVisibility() {
    const showJoy = isTouchDefault() && (mode === 'fps' || mode === 'third' || (mode === 'orbit' && orbitSubMode === 'spectator'));
    joyEl.style.display = showJoy ? 'block' : 'none';
    if (!showJoy) endJoy();
  }

  function clearVirtualControls() {
    (Object.keys(vCtrl) as VirtualControlKey[]).forEach((k) => {
      vCtrl[k] = false;
    });
  }

  function setMode(m: ViewMode) {
    const prevMode = mode;
    mode = m;
    if (shuttleTour) {
      shuttleTour = false;
      apiRef.onShuttleTourChange?.(false);
    }
    clearVirtualControls();
    syncTouchJoyVisibility();
    if (m !== 'fps' && document.pointerLockElement === dom) {
      try { document.exitPointerLock?.(); } catch {}
    }
    if (m !== 'fps' && m !== 'third') {
      ridingBike = false;
      bikeSpeed = 0;
      sitting = false;
      seatedBench = null;
    }
    if (ctx.driveCar) ctx.driveCar.group.visible = m === 'drive';
    if (m !== 'drive' && borrowedParkedRoadster) {
      if (ctx.parkedRoadster) ctx.parkedRoadster.visible = true;
      col.setSolidEnabled('红色敞篷跑车', true);
      borrowedParkedRoadster = false;
    }
    if (m === 'fps' || m === 'third') {
      const keepWalkPose = (prevMode === 'fps' && m === 'third') || (prevMode === 'third' && m === 'fps');
      if (!keepWalkPose) {
        if (orbitSubMode === 'spectator') syncOrbitFromSpec();
        const sp = col.findSafe(orbit.target.x, orbit.target.z, R) || { x: 0, z: -150 };
        fps.pos.set(sp.x, col.ground(sp.x, sp.z, 0) + EYE, sp.z);
        fps.yaw = orbit.yaw + Math.PI;
      }
      // Prevent player from spawning trapped inside restored parked roadster AABB when exiting drive mode
      if (fps.pos.x >= 17.0 && fps.pos.x <= 20.0 && fps.pos.z >= -154.6 && fps.pos.z <= -149.4) {
        fps.pos.x = 15.8;
      }
      fps.acc = 0;
      fps.vy = 0;
      fps.onGround = true;
      fps.pitch = m === 'third' ? 0.34 : 0;
      tp.camYawOff = 0;
      tp.smoothArm = tp.dist;
      tp.hasCamY = false;
    } else if (m === 'drive') {
      drv.x = -120;
      drv.z = -177.5;
      drv.yaw = -Math.PI / 2;
      drv.sp = 0;
      drv.vx = 0;
      drv.vz = 0;
      drv.camYawOff = 0;
      drv.camPitchOff = 0.26;
      drv.camDist = 9.4;
      drv.idleOrbitT = 0;
      drv.camReady = false;
      camera.position.set(-129.4, 4.1, -177.5);
      camera.fov = 62;
      camera.updateProjectionMatrix();
    } else {
      camera.fov = 58;
      camera.updateProjectionMatrix();
    }
    syncCursor();
    syncCrosshair();
    apiRef.onModeChange?.(m);
  }

  function setOrbitSubMode(sub: OrbitSubMode) {
    if (orbitSubMode === sub) return;
    clearVirtualControls();
    if (sub === 'orbit') {
      if (document.pointerLockElement === dom) {
        try { document.exitPointerLock?.(); } catch {}
      }
      syncOrbitFromSpec();
    } else {
      syncSpecFromOrbit();
    }
    orbitSubMode = sub;
    syncTouchJoyVisibility();
    syncCursor();
    apiRef.onOrbitSubModeChange?.(sub);
  }

  function flyTo(x: number, z: number, dist = 95, pitch = 0.35, yaw = Math.PI * 0.14) {
    apiRef.onUserInterruptCinematic?.();
    setMode('orbit');
    followIdx = -1;
    if (orbitSubMode === 'spectator') syncOrbitFromSpec();
    fly = {
      t: 0,
      from: { yaw: orbit.yaw, pitch: orbit.pitch, dist: orbit.dist, target: orbit.target.clone() },
      to: { yaw, pitch, dist, target: new THREE.Vector3(x, 0, z) },
    };
  }

  function snap(x: number, z: number, dist = 95, pitch = 0.35, yaw = Math.PI * 0.14) {
    setMode('orbit');
    fly = null;
    followIdx = -1;
    orbit.target.set(x, 0, z);
    orbit.dist = dist;
    orbit.pitch = pitch;
    orbit.yaw = yaw;
    syncSpecFromOrbit();
  }

  // Expanded full-campus map bounds cleanly covering 第三小学, 实验中学 & 昆田万达
  const FULL_MAP_BOUNDS = { minX: -620, maxX: 1020, minZ: -430, maxZ: 430 };
  let mapZoom = 1.0;
  let mapPanX = 0; // world offset relative to bounds center
  let mapPanZ = 0;

  function getMinimapTransform(w: number, h: number, useFull = false) {
    const b = useFull ? FULL_MAP_BOUNDS : bounds;
    const pad = 12;
    const spanX = b.maxX - b.minX;
    const spanZ = b.maxZ - b.minZ;
    const baseScale = Math.min((w - pad * 2) / spanX, (h - pad * 2) / spanZ);
    const scale = useFull ? baseScale * mapZoom : baseScale;
    const cx = useFull ? (b.minX + b.maxX) * 0.5 + mapPanX : (b.minX + b.maxX) * 0.5;
    const cz = useFull ? (b.minZ + b.maxZ) * 0.5 + mapPanZ : (b.minZ + b.maxZ) * 0.5;
    return {
      scale,
      x: (wx: number) => w * 0.5 + (wx - cx) * scale,
      z: (wz: number) => h * 0.5 + (wz - cz) * scale,
      wx: (sx: number) => cx + (sx - w * 0.5) / scale,
      wz: (sz: number) => cz + (sz - h * 0.5) / scale,
    };
  }

  function drawPoly(mg: CanvasRenderingContext2D, mmX: (x: number) => number, mmZ: (z: number) => number, pts: Array<[number, number]>, offX = 0, offZ = 0) {
    mg.beginPath();
    pts.forEach((p, i) => {
      const px = mmX(offX + p[0]);
      const pz = mmZ(offZ + p[1]);
      if (i) mg.lineTo(px, pz);
      else mg.moveTo(px, pz);
    });
    mg.closePath();
    mg.fill();
    mg.stroke();
  }

  const MINIMAP_POIS: Array<{ name: string; short: string; x: number; z: number; dot: string; full: boolean }> = [
    { name: '北大门', short: '北大门', x: -2, z: -188, dot: '#ffd666', full: true },
    { name: '西校门', short: '西校门', x: -380, z: 255, dot: '#ffd666', full: true },
    { name: '昆仑之眼', short: '昆仑之眼', x: 0, z: 0, dot: '#ffe078', full: true },
    { name: '图书馆', short: '图书馆', x: -291, z: -88, dot: '#6eb4ff', full: true },
    { name: '励学楼', short: '励学楼', x: 4, z: 252, dot: '#7ec8ff', full: true },
    { name: '弘毅楼', short: '弘毅楼', x: 223, z: -101, dot: '#7ec8ff', full: true },
    { name: '榴园食光', short: '食堂', x: 217, z: 68, dot: '#f06a56', full: true },
    { name: '榴园宿舍', short: '宿舍区', x: 460, z: -3, dot: '#efc684', full: true },
    { name: '相思湖', short: '相思湖', x: 448, z: 242, dot: '#42d4e8', full: true },
    { name: '西运动场', short: '西操场', x: -320, z: 118, dot: '#6cd688', full: true },
    { name: '东运动场', short: '东操场', x: 706, z: 136, dot: '#6cd688', full: true },
    { name: '体育馆', short: '体育馆', x: 836, z: 108, dot: '#7ec8ff', full: true },
    { name: '游泳馆', short: '游泳馆', x: 896, z: 11, dot: '#66d2f8', full: true },
    { name: '后勤楼', short: '后勤楼', x: -285, z: 260, dot: '#b6c9dc', full: false },
    { name: '昆田万达', short: '昆田万达', x: -245, z: -342, dot: '#e5924f', full: true },
    { name: '鼎盛商业城', short: '鼎盛商业城', x: 146, z: -334, dot: '#9eb6cc', full: true },
    { name: '第三小学', short: '第三小学', x: -514, z: 108, dot: '#9eb6cc', full: true },
    { name: '实验中学', short: '实验中学', x: -492, z: 368, dot: '#9eb6cc', full: true },
  ];

  const radarDirVec = new THREE.Vector3();
  // Offscreen static map caches (Modern Web Guidance large-scene-rendering: single drawImage per frame!)
  const CACHE_W = 1024;
  const CACHE_H = 640;
  const radarCache = document.createElement('canvas');
  radarCache.width = CACHE_W;
  radarCache.height = CACHE_H;
  let radarCacheReady = false;
  const cacheTr = getMinimapTransform(CACHE_W, CACHE_H);

  function paintStaticCampusLayers(
    mg: CanvasRenderingContext2D,
    mmX: (wx: number) => number,
    mmZ: (wz: number) => number,
    mmS: (len: number) => number,
    isRadar: boolean
  ) {
    const rectCenter = (cx: number, cz: number, bw: number, bd: number, stroke?: string) => {
      const rx = mmX(cx - bw / 2);
      const rz = mmZ(cz - bd / 2);
      const rw = Math.max(1.6, mmS(bw));
      const rd = Math.max(1.6, mmS(bd));
      mg.fillRect(rx, rz, rw, rd);
      if (stroke) {
        mg.strokeStyle = stroke;
        mg.lineWidth = isRadar ? 0.9 : 0.7;
        mg.strokeRect(rx, rz, rw, rd);
      }
    };
    const strokePolyline = (pts: Array<[number, number]>, widthM: number, color: string) => {
      if (pts.length < 2) return;
      mg.strokeStyle = color;
      mg.lineWidth = Math.max(1.8, mmS(widthM));
      mg.lineCap = 'round';
      mg.lineJoin = 'round';
      mg.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const sx = mmX(pts[i][0]);
        const sz = mmZ(pts[i][1]);
        if (i === 0) mg.moveTo(sx, sz);
        else mg.lineTo(sx, sz);
      }
      mg.stroke();
    };

    // 1) Surveyed Campus Perimeter & Green Zones (X[-396..956], Z[-188..326])
    mg.fillStyle = 'rgba(26, 66, 62, 0.36)';
    mg.fillRect(mmX(-396), mmZ(-188), mmS(1352), mmS(514));
    mg.save();
    mg.strokeStyle = 'rgba(135, 206, 245, 0.45)';
    mg.lineWidth = isRadar ? 1.5 : 1.3;
    mg.setLineDash([5, 4]);
    mg.strokeRect(mmX(-396), mmZ(-188), mmS(1352), mmS(514));
    mg.restore();

    // Central Plaza Kunlun Eye rings + Lixue East Garden + West Greenbelt
    mg.fillStyle = 'rgba(56, 134, 86, 0.34)';
    rectCenter(-170, 0, 56, 310);
    rectCenter(100, 242, 64, 96);
    mg.beginPath();
    mg.arc(mmX(0), mmZ(0), mmS(52), 0, Math.PI * 2);
    mg.fillStyle = 'rgba(134, 158, 180, 0.36)';
    mg.fill();
    mg.beginPath();
    mg.arc(mmX(0), mmZ(0), mmS(23.5), 0, Math.PI * 2);
    mg.fillStyle = 'rgba(58, 138, 86, 0.56)';
    mg.fill();

    // 2) Sports fields & outdoor courts
    landmarks.forEach((lm) => {
      if (lm.kind === 'field' && lm.w && lm.d) {
        mg.fillStyle = 'rgba(182, 78, 66, 0.88)';
        mg.beginPath();
        roundRectPath(mg, mmX(lm.x - lm.w / 2 - 4), mmZ(lm.z - lm.d / 2 - 4), mmS(lm.w + 8), mmS(lm.d + 8), mmS(28));
        mg.fill();
        mg.fillStyle = 'rgba(58, 154, 88, 0.92)';
        rectCenter(lm.x, lm.z, lm.w * 0.72, lm.d * 0.72);
      }
    });
    mg.fillStyle = 'rgba(46, 154, 166, 0.88)';
    rectCenter(-240, 114, 36, 180, 'rgba(180, 242, 248, 0.45)');
    rectCenter(826, 190, 116, 70, 'rgba(180, 242, 248, 0.45)');
    rectCenter(790, 237, 44, 22, 'rgba(180, 242, 248, 0.45)');

    // 3) ALL 7 surveyed water bodies
    mg.fillStyle = '#2494ad';
    mg.strokeStyle = 'rgba(130, 238, 252, 0.76)';
    mg.lineWidth = isRadar ? 1.3 : 1.0;
    for (let wi = 0; wi < campusWaterBodies.length; wi++) {
      drawPoly(mg, mmX, mmZ, campusWaterBodies[wi].pts, 0, 0);
    }

    // 4) Full surveyed Road Network (2-pass casing + asphalt + yellow boulevard median)
    const curvedRoads: Array<[Array<[number, number]>, number]> = [
      [NORTH_GATE_ARC_PTS, NORTH_GATE_ARC_W],
      [WEST_SOUTH_CURVE_PTS, WEST_SOUTH_CURVE_W],
      [EAST_DORM_SW_CURVE_PTS, EAST_DORM_SW_CURVE_W],
      [NE_CURVE_PTS, NE_CURVE_W],
      [SE_CURVE_PTS, SE_CURVE_W],
      [EAST_OUTER_ROAD_PTS, EAST_OUTER_ROAD_W],
    ];
    mg.fillStyle = '#182b3e';
    roads.forEach((r) => {
      const w = (r.dir === 'h' ? r.len : r.w) + 2.6;
      const d = (r.dir === 'h' ? r.w : r.len) + 2.6;
      mg.fillRect(mmX(r.x - w / 2), mmZ(r.z - d / 2), Math.max(2.2, mmS(w)), Math.max(2.2, mmS(d)));
    });
    for (const [pts, rw] of curvedRoads) {
      strokePolyline(pts, rw + 2.6, '#182b3e');
    }
    mg.fillStyle = '#47698a';
    roads.forEach((r) => {
      const w = r.dir === 'h' ? r.len : r.w;
      const d = r.dir === 'h' ? r.w : r.len;
      mg.fillRect(mmX(r.x - w / 2), mmZ(r.z - d / 2), Math.max(1.5, mmS(w)), Math.max(1.5, mmS(d)));
    });
    for (const [pts, rw] of curvedRoads) {
      strokePolyline(pts, rw, '#47698a');
    }
    mg.strokeStyle = 'rgba(246, 202, 92, 0.78)';
    mg.lineWidth = Math.max(0.8, mmS(0.9));
    mg.beginPath();
    mg.moveTo(mmX(-600), mmZ(-242));
    mg.lineTo(mmX(1108), mmZ(-242));
    mg.stroke();
    mg.fillStyle = 'rgba(154, 178, 200, 0.42)';
    rectCenter(-80, 0, 76, 24);
    rectCenter(90, 0, 96, 24);
    mg.fillStyle = '#537393';
    rectCenter(639.5, -55, 27, 86);

    // 5) Color-coded Campus Buildings
    buildings.forEach((b) => {
      if (b.kind === 'teaching') {
        const sx = b.high.x < 0 ? -1 : 1;
        const sz = b.z < 0 ? -1 : 1;
        const lowZ = b.low.z ?? b.low._z ?? (b.z + (b.low.south ? 46.5 : -46.5));
        mg.fillStyle = '#7ec4fa';
        rectCenter(b.high.x, b.z, b.high.w, b.high.d, 'rgba(220, 242, 255, 0.55)');
        mg.fillStyle = '#62a9e0';
        rectCenter(sx * 43.5, sz * 81, 25, 22);
        if (b.id === 'B1') {
          rectCenter(b.low.x, lowZ, b.low.w, b.low.d);
          mg.fillStyle = '#1b2d40';
          rectCenter(-89, 59.5, 8, 7);
        } else {
          rectCenter(sx * 109.5, lowZ, 19, b.low.d);
          rectCenter(sx * 69.5, lowZ, 27, b.low.d);
          rectCenter(sx * 91.5, sz * 75.5, 17, 13);
          rectCenter(sx * 91.5, sz < 0 ? -34.5 : 35, 17, sz < 0 ? 11 : 10);
        }
        mg.fillStyle = '#89c7f5';
        rectCenter(sx * 65.5, sz < 0 ? -27 : 28, 19, 4);
      } else if (b.kind === 'lixue') {
        const zf = b.z - b.d / 2;
        const zb = b.z + b.d / 2;
        mg.fillStyle = '#8ccdf8';
        rectCenter(b.x - 33.5, zf + 11.5, 43, 23, 'rgba(224, 244, 255, 0.5)');
        rectCenter(b.x + 33.5, zf + 11.5, 43, 23, 'rgba(224, 244, 255, 0.5)');
        rectCenter(b.x, zf + 11.5, 24, 16);
        rectCenter(b.x - 46.5, b.z + 2, 18, 40);
        rectCenter(b.x + 46.5, b.z + 2, 18, 40);
        rectCenter(b.x, zb - 9, b.w, 18);
        mg.fillStyle = '#c8e9ff';
        rectCenter(b.x, b.z + 6, 30.5, 24);
      } else if (b.kind === 'library') {
        mg.fillStyle = '#5fa8fa';
        rectCenter(b.x, b.z, b.w, b.d, 'rgba(224, 244, 255, 0.72)');
        mg.strokeStyle = '#edf7ff';
        mg.lineWidth = isRadar ? 1.6 : 1.2;
        mg.beginPath();
        mg.arc(mmX(b.x), mmZ(b.z), mmS(17.75), 0, Math.PI * 2);
        mg.stroke();
      } else if (b.kind === 'hongyi') {
        mg.fillStyle = '#8bcdfa';
        rectCenter(b.x, b.z + 18.6, 79.1, 25.8, 'rgba(224, 244, 255, 0.52)');
        rectCenter(b.x, b.z - 20.8, 81.5, 21.6, 'rgba(224, 244, 255, 0.52)');
        rectCenter(b.x - 15.5, b.z - 2.1, 12.5, 16);
        rectCenter(b.x + 17.0, b.z - 2.1, 9.3, 16);
      } else if (b.kind === 'canteen') {
        mg.fillStyle = '#ecd2ae';
        rectCenter(206, 38.4, 32, 15.2);
        rectCenter(206.25, 85.75, 31.5, 36.5);
        mg.fillStyle = '#9ec7e8';
        rectCenter(232.75, 67.5, 21.5, 78);
        mg.fillStyle = '#e25644';
        mg.beginPath();
        mg.arc(mmX(202.5), mmZ(56.8), Math.max(3, mmS(11)), 0, Math.PI * 2);
        mg.fill();
        mg.fillStyle = '#89a0b4';
        rectCenter(263, 56.5, 16, 58);
        mg.fillStyle = '#77c2e2';
        rectCenter(256.75, 116.5, 31.5, 5);
      } else if (b.kind === 'dorm') {
        mg.fillStyle = '#e7be7c';
        if (b.z < 0) {
          rectCenter(b.x, b.z - b.d * 0.42, b.w, b.d * 0.16);
          rectCenter(b.x, b.z, b.w, b.d * 0.14);
          rectCenter(b.x, b.z + b.d * 0.42, b.w, b.d * 0.16);
          rectCenter(b.x - b.w * 0.38, b.z, b.w * 0.22, b.d);
          rectCenter(b.x + b.w * 0.38, b.z, b.w * 0.22, b.d);
        } else {
          rectCenter(b.x - b.w * 0.39, b.z, b.w * 0.22, b.d);
          rectCenter(b.x, b.z - b.d * 0.42, b.w, b.d * 0.16);
          rectCenter(b.x, b.z, b.w, b.d * 0.15);
          rectCenter(b.x, b.z + b.d * 0.42, b.w, b.d * 0.16);
        }
      } else if (b.kind === 'pool') {
        mg.save();
        mg.translate(mmX(b.x), mmZ(b.z));
        mg.rotate(Math.PI / 4);
        mg.fillStyle = '#62ccf7';
        mg.fillRect(-mmS(b.w / 2), -mmS(b.d / 2), Math.max(2, mmS(b.w)), Math.max(2, mmS(b.d)));
        mg.strokeStyle = 'rgba(220, 248, 255, 0.72)';
        mg.lineWidth = 0.9;
        mg.strokeRect(-mmS(b.w / 2), -mmS(b.d / 2), Math.max(2, mmS(b.w)), Math.max(2, mmS(b.d)));
        mg.restore();
      } else if (b.kind === 'gym') {
        mg.fillStyle = '#79beee';
        rectCenter(b.x, b.z, b.w, b.d, 'rgba(220, 242, 255, 0.6)');
        rectCenter(888, 99, 39, 47, 'rgba(220, 242, 255, 0.45)');
      } else {
        mg.fillStyle = b.kind === 'box' ? '#c2d3e3' : '#8ec4ee';
        rectCenter(b.x, b.z, b.w, b.d);
      }
    });

    // 6) Gates & Off-Campus Landmarks
    mg.fillStyle = '#2d7a47';
    mg.beginPath();
    mg.ellipse(mmX(-1.5), mmZ(-211), Math.max(2, mmS(6.4)), Math.max(4, mmS(12.5)), 0, 0, Math.PI * 2);
    mg.fill();
    mg.fillStyle = '#ffd666';
    rectCenter(-2.4, -188, 95.7, 12.6);
    rectCenter(869.5, -204.5, 28, 4);
    rectCenter(-380, 255, 8, 24);

    mg.fillStyle = '#7e97b0';
    rectCenter(146, -333, 64, 21);
    rectCenter(-71, -345, 74, 26);
    // 昆田万达（0_0 3DGS 实测 1:1 轮廓: X[-343..-151], Z[-408..-275]，南主楼 + 采光中庭 + 北金街 + 东北大弧翼）
    mg.fillStyle = 'rgba(212, 105, 54, 0.24)';
    rectCenter(-247, -341.5, 192, 133, 'rgba(212, 105, 54, 0.72)');
    mg.fillStyle = '#c8c4be';
    rectCenter(-229, -333, 156, 28);
    mg.fillStyle = '#d46936';
    rectCenter(-179.5, -317.6, 15.6, 4.2);
    mg.fillStyle = '#b4b8bc';
    rectCenter(-268, -379, 104, 54);
    rectCenter(-185, -381, 50, 54);
    // 万达西侧建筑群
    mg.fillStyle = '#758da6';
    rectCenter(-523.5, -375, 143, 50);
    rectCenter(-423, -362, 26, 80);
    rectCenter(-502, -329, 174, 14);
    // 校外西侧：第三小学 & 实验中学
    mg.fillStyle = '#859db5';
    rectCenter(-514, 108, 128, 96, 'rgba(180, 206, 232, 0.35)');
    rectCenter(-496, 368, 136, 108, 'rgba(180, 206, 232, 0.35)');

    mg.fillStyle = '#ffe078';
    mg.beginPath();
    mg.arc(mmX(0), mmZ(0), isRadar ? 4.4 : 3.4, 0, Math.PI * 2);
    mg.fill();
  }

  function ensureRadarCache() {
    if (radarCacheReady) return;
    const cg = radarCache.getContext('2d');
    if (!cg) return;
    cg.clearRect(0, 0, CACHE_W, CACHE_H);
    paintStaticCampusLayers(cg, cacheTr.x, cacheTr.z, (len) => len * cacheTr.scale, true);
    radarCacheReady = true;
  }

  function drawMinimap(mm: HTMLCanvasElement, viewMode: 'radar' | 'full' = 'radar') {
    const mg = mm.getContext('2d');
    if (!mg) return;
    const isRadar = viewMode === 'radar';
    const px = mode === 'fps' || mode === 'third' ? fps.pos.x : mode === 'drive' ? drv.x : orbitSubMode === 'spectator' ? spec.pos.x : orbit.target.x;
    const pz = mode === 'fps' || mode === 'third' ? fps.pos.z : mode === 'drive' ? drv.z : orbitSubMode === 'spectator' ? spec.pos.z : orbit.target.z;
    camera.getWorldDirection(radarDirVec);
    const heading = Math.atan2(radarDirVec.x, -radarDirVec.z);

    const rCx = mm.width * 0.5;
    const rCy = mm.height * 0.5;
    const radarRadius = Math.min(rCx, rCy) - 5;
    const radarRangeM = 205;
    const radarScale = radarRadius / radarRangeM;
    const tr = getMinimapTransform(mm.width, mm.height, !isRadar);

    let nearestPoi = MINIMAP_POIS[2];
    let nearestDistSq = Infinity;
    for (let i = 0; i < MINIMAP_POIS.length; i++) {
      const p = MINIMAP_POIS[i];
      const dSq = (p.x - px) * (p.x - px) + (p.z - pz) * (p.z - pz);
      if (dSq < nearestDistSq) {
        nearestDistSq = dSq;
        nearestPoi = p;
      }
    }

    mg.clearRect(0, 0, mm.width, mm.height);
    mg.save();
    if (isRadar) {
      ensureRadarCache();
      mg.beginPath();
      mg.arc(rCx, rCy, radarRadius, 0, Math.PI * 2);
      mg.clip();
      const bgGrad = mg.createRadialGradient(rCx, rCy, 10, rCx, rCy, radarRadius);
      bgGrad.addColorStop(0, '#142a40');
      bgGrad.addColorStop(0.75, '#0d1e30');
      bgGrad.addColorStop(1, '#081320');
      mg.fillStyle = bgGrad;
      mg.fillRect(0, 0, mm.width, mm.height);
      mg.translate(rCx, rCy);
      mg.rotate(-heading);
      const ratio = radarScale / cacheTr.scale;
      // Gently clamp radar center toward campus during distant outer-oasis aerial views so map never goes blank
      const rPx = Math.max(-380, Math.min(920, px));
      const rPz = Math.max(-310, Math.min(320, pz));
      mg.drawImage(
        radarCache,
        -cacheTr.x(rPx) * ratio,
        -cacheTr.z(rPz) * ratio,
        CACHE_W * ratio,
        CACHE_H * ratio
      );
      mg.restore();
    } else {
      // Crisp real-time transformed full map supporting smooth 1.0x–3.2x zoom & drag pan
      const bgGrad = mg.createLinearGradient(0, 0, 0, mm.height);
      bgGrad.addColorStop(0, '#0f2035');
      bgGrad.addColorStop(1, '#142a44');
      mg.fillStyle = bgGrad;
      mg.fillRect(0, 0, mm.width, mm.height);
      mg.strokeStyle = 'rgba(148, 204, 245, 0.08)';
      mg.lineWidth = 1;
      for (let gx = -600; gx <= 1100; gx += 100) {
        mg.beginPath();
        mg.moveTo(tr.x(gx), 0);
        mg.lineTo(tr.x(gx), mm.height);
        mg.stroke();
      }
      for (let gz = -400; gz <= 500; gz += 100) {
        mg.beginPath();
        mg.moveTo(0, tr.z(gz));
        mg.lineTo(mm.width, tr.z(gz));
        mg.stroke();
      }
      paintStaticCampusLayers(mg, tr.x, tr.z, (len) => len * tr.scale, false);
      mg.restore();
    }

    const drawPillLabel = (cx: number, cy: number, text: string, dotColor: string, fontSize: number) => {
      mg.font = `700 ${fontSize}px "Microsoft YaHei", "PingFang SC", sans-serif`;
      const tw = mg.measureText(text).width;
      const padX = fontSize * 0.55;
      const dotGap = fontSize * 0.72;
      const pw = tw + padX * 2 + dotGap;
      const ph = fontSize + 7;
      const x0 = cx - pw * 0.5;
      const y0 = cy - ph * 0.5;
      mg.fillStyle = 'rgba(7, 17, 29, 0.84)';
      mg.strokeStyle = 'rgba(156, 212, 255, 0.38)';
      mg.lineWidth = 1;
      mg.beginPath();
      roundRectPath(mg, x0, y0, pw, ph, ph * 0.5);
      mg.fill();
      mg.stroke();
      mg.fillStyle = dotColor;
      mg.beginPath();
      mg.arc(x0 + padX + 2, cy, Math.max(2.2, fontSize * 0.22), 0, Math.PI * 2);
      mg.fill();
      mg.fillStyle = '#f2f7fd';
      mg.textAlign = 'left';
      mg.textBaseline = 'middle';
      mg.fillText(text, x0 + padX + dotGap, cy + 0.5);
    };

    if (isRadar) {
      mg.save();
      mg.beginPath();
      mg.arc(rCx, rCy, radarRadius, 0, Math.PI * 2);
      mg.clip();
      mg.strokeStyle = 'rgba(142, 204, 248, 0.16)';
      mg.lineWidth = 1;
      for (const frac of [0.33, 0.67]) {
        mg.beginPath();
        mg.arc(rCx, rCy, radarRadius * frac, 0, Math.PI * 2);
        mg.stroke();
      }
      const coneGrad = mg.createRadialGradient(rCx, rCy, 4, rCx, rCy, radarRadius * 0.74);
      coneGrad.addColorStop(0, 'rgba(255, 232, 148, 0.38)');
      coneGrad.addColorStop(1, 'rgba(255, 232, 148, 0.0)');
      mg.fillStyle = coneGrad;
      mg.beginPath();
      mg.moveTo(rCx, rCy);
      mg.arc(rCx, rCy, radarRadius * 0.74, -Math.PI * 0.5 - 0.44, -Math.PI * 0.5 + 0.44);
      mg.closePath();
      mg.fill();

      const cosH = Math.cos(-heading);
      const sinH = Math.sin(-heading);
      const placed: Array<[number, number]> = [[rCx, rCy]];
      const nearby = MINIMAP_POIS
        .map((poi) => {
          const dx = (poi.x - px) * radarScale;
          const dz = (poi.z - pz) * radarScale;
          const sx = rCx + dx * cosH - dz * sinH;
          const sz = rCy + dx * sinH + dz * cosH;
          const dist = Math.hypot(sx - rCx, sz - rCy);
          return { poi, sx, sz, dist };
        })
        .filter((it) => it.dist > 26 && it.dist < radarRadius - 28)
        .sort((a, b) => a.dist - b.dist);

      let shownCount = 0;
      for (let i = 0; i < nearby.length && shownCount < 4; i++) {
        const { poi, sx, sz } = nearby[i];
        if (sz < 44 || sz > mm.height - 44) continue;
        let clash = false;
        for (let j = 0; j < placed.length; j++) {
          if (Math.abs(sx - placed[j][0]) < 56 && Math.abs(sz - placed[j][1]) < 24) {
            clash = true;
            break;
          }
        }
        if (clash) continue;
        placed.push([sx, sz]);
        drawPillLabel(sx, sz, poi.short, poi.dot, 10.5);
        shownCount++;
      }

      drawPillLabel(rCx, 22, nearestPoi.short, nearestPoi.dot, 11);
      mg.restore();

      mg.save();
      mg.translate(rCx, rCy);
      mg.fillStyle = '#ffdf7a';
      mg.strokeStyle = '#08131f';
      mg.lineWidth = 2.2;
      mg.beginPath();
      mg.moveTo(0, -11.5);
      mg.lineTo(8, 8.5);
      mg.lineTo(0, 4.4);
      mg.lineTo(-8, 8.5);
      mg.closePath();
      mg.fill();
      mg.stroke();
      mg.restore();

      mg.strokeStyle = 'rgba(154, 212, 255, 0.54)';
      mg.lineWidth = 2.4;
      mg.beginPath();
      mg.arc(rCx, rCy, radarRadius - 1, 0, Math.PI * 2);
      mg.stroke();
      for (let d = 0; d < 12; d++) {
        const ang = -heading + (d * Math.PI) / 6;
        const inner = d % 3 === 0 ? radarRadius - 8 : radarRadius - 5;
        mg.strokeStyle = d === 0 ? '#ffdf7a' : 'rgba(170, 218, 255, 0.38)';
        mg.lineWidth = d % 3 === 0 ? 1.8 : 1.0;
        mg.beginPath();
        mg.moveTo(rCx + Math.sin(ang) * inner, rCy - Math.cos(ang) * inner);
        mg.lineTo(rCx + Math.sin(ang) * (radarRadius - 1.5), rCy - Math.cos(ang) * (radarRadius - 1.5));
        mg.stroke();
      }
      const cardinals: Array<[string, number, boolean]> = [
        ['N', 0, true],
        ['E', Math.PI * 0.5, false],
        ['S', Math.PI, false],
        ['W', Math.PI * 1.5, false],
      ];
      for (const [lbl, off, isNorth] of cardinals) {
        const ang = -heading + off;
        const cx = rCx + Math.sin(ang) * (radarRadius - 12);
        const cy = rCy - Math.cos(ang) * (radarRadius - 12);
        mg.fillStyle = isNorth ? '#182b44' : 'rgba(10, 22, 36, 0.86)';
        mg.strokeStyle = isNorth ? '#ffdf7a' : 'rgba(148, 204, 248, 0.42)';
        mg.lineWidth = isNorth ? 1.8 : 1.1;
        mg.beginPath();
        mg.arc(cx, cy, isNorth ? 11.5 : 8.5, 0, Math.PI * 2);
        mg.fill();
        mg.stroke();
        mg.fillStyle = isNorth ? '#ffdf7a' : 'rgba(216, 236, 255, 0.86)';
        mg.font = isNorth ? 'bold 12px sans-serif' : 'bold 9.5px sans-serif';
        mg.textAlign = 'center';
        mg.textBaseline = 'middle';
        mg.fillText(lbl, cx, cy + 0.5);
      }
    } else {
      for (let i = 0; i < MINIMAP_POIS.length; i++) {
        const poi = MINIMAP_POIS[i];
        if (!poi.full) continue;
        drawPillLabel(tr.x(poi.x), tr.z(poi.z), poi.name, poi.dot, 12);
      }

      const pScreenX = tr.x(px);
      const pScreenZ = tr.z(pz);
      const dirAng = heading - Math.PI * 0.5;
      mg.fillStyle = 'rgba(255, 223, 122, 0.34)';
      mg.beginPath();
      mg.moveTo(pScreenX, pScreenZ);
      mg.arc(pScreenX, pScreenZ, 32, dirAng - 0.42, dirAng + 0.42);
      mg.closePath();
      mg.fill();
      mg.strokeStyle = 'rgba(255, 223, 122, 0.58)';
      mg.lineWidth = 1.6;
      mg.beginPath();
      mg.arc(pScreenX, pScreenZ, 12, 0, Math.PI * 2);
      mg.stroke();
      mg.fillStyle = '#ffdf7a';
      mg.strokeStyle = '#08131f';
      mg.lineWidth = 2.2;
      mg.beginPath();
      mg.arc(pScreenX, pScreenZ, 6.5, 0, Math.PI * 2);
      mg.fill();
      mg.stroke();

      // Top-center location badge (cleanly clear of 昆田万达 in upper-left!)
      const locW = 248;
      const locX = (mm.width - locW) * 0.5;
      mg.fillStyle = 'rgba(248, 252, 255, 0.90)';
      mg.strokeStyle = 'rgba(20, 62, 114, 0.22)';
      mg.lineWidth = 1.2;
      mg.beginPath();
      roundRectPath(mg, locX, 12, locW, 34, 17);
      mg.fill();
      mg.stroke();
      mg.fillStyle = '#d98622';
      mg.font = 'bold 13.5px "Microsoft YaHei", sans-serif';
      mg.textAlign = 'left';
      mg.textBaseline = 'middle';
      mg.fillText('N ↑', locX + 14, 29);
      mg.fillStyle = '#12263f';
      mg.font = '600 13px "Microsoft YaHei", sans-serif';
      mg.fillText(`当前位置：${nearestPoi.name}`, locX + 48, 29);

      mg.fillStyle = 'rgba(248, 252, 255, 0.88)';
      mg.beginPath();
      roundRectPath(mg, mm.width - 216, 12, 202, 30, 15);
      mg.fill();
      mg.stroke();
      mg.fillStyle = '#1458a8';
      mg.font = '600 11.5px "Microsoft YaHei", sans-serif';
      mg.textAlign = 'center';
      mg.fillText(`滚轮缩放 (${mapZoom.toFixed(1)}×) · 点击传送`, mm.width - 115, 27.5);

      const legendItems: Array<[string, string]> = [
        ['教学', '#7ec4fa'],
        ['宿舍', '#e7be7c'],
        ['食堂', '#e25644'],
        ['运动', '#46b872'],
        ['水系', '#2494ad'],
        ['校外', '#7e97b0'],
      ];
      mg.fillStyle = 'rgba(8, 18, 30, 0.84)';
      mg.beginPath();
      roundRectPath(mg, 14, mm.height - 38, 336, 26, 13);
      mg.fill();
      mg.stroke();
      mg.font = '600 11.5px "Microsoft YaHei", sans-serif';
      mg.textAlign = 'left';
      mg.textBaseline = 'middle';
      legendItems.forEach(([label, color], idx) => {
        const lx = 26 + idx * 53;
        const ly = mm.height - 25;
        mg.fillStyle = color;
        mg.fillRect(lx, ly - 4.5, 9, 9);
        mg.fillStyle = '#dfeefc';
        mg.fillText(label, lx + 13, ly + 0.5);
      });

      const barPx = Math.max(36, tr.scale * 100);
      const bx1 = mm.width - 20;
      const bx0 = bx1 - barPx;
      const by = mm.height - 20;
      mg.fillStyle = 'rgba(8, 18, 30, 0.82)';
      mg.beginPath();
      roundRectPath(mg, bx0 - 12, by - 19, barPx + 24, 28, 10);
      mg.fill();
      mg.strokeStyle = '#ffdf7a';
      mg.lineWidth = 2;
      mg.beginPath();
      mg.moveTo(bx0, by - 5);
      mg.lineTo(bx0, by);
      mg.lineTo(bx1, by);
      mg.lineTo(bx1, by - 5);
      mg.stroke();
      mg.fillStyle = '#f2f7fd';
      mg.font = 'bold 11px sans-serif';
      mg.textAlign = 'center';
      mg.fillText('100 m', (bx0 + bx1) * 0.5, by - 10);
    }
  }

  function teleportFromMinimap(clientX: number, clientY: number, rect: DOMRect) {
    apiRef.onUserInterruptCinematic?.();
    const tr = getMinimapTransform(rect.width, rect.height, true);
    const x = tr.wx(clientX - rect.left);
    const z = tr.wz(clientY - rect.top);
    teleport(x, z);
  }

  function update(dt: number) {
    if (fly) {
      fly.t += dt / 1.15;
      const k = fly.t >= 1 ? 1 : 1 - Math.pow(1 - fly.t, 3);
      orbit.yaw = fly.from.yaw + (fly.to.yaw - fly.from.yaw) * k;
      orbit.pitch = fly.from.pitch + (fly.to.pitch - fly.from.pitch) * k;
      orbit.dist = fly.from.dist + (fly.to.dist - fly.from.dist) * k;
      orbit.target.lerpVectors(fly.from.target, fly.to.target, k);
      if (fly.t >= 1) fly = null;
    }

    if (shuttleTour && ctx.shuttlePose && ctx.shuttlePose.active) {
      const sp = ctx.shuttlePose;
      shuttleCamTarget.set(sp.x, 2.2, sp.z);
      const desiredYaw = sp.yaw + Math.PI + shuttleCam.yawOff;
      const desiredPitch = shuttleCam.pitchOff;
      if (!shuttleCam.ready || shuttleCam.smoothTarget.distanceTo(shuttleCamTarget) > 28) {
        shuttleCam.smoothTarget.copy(shuttleCamTarget);
        shuttleCam.smoothYaw = desiredYaw;
        shuttleCam.smoothPitch = desiredPitch;
        shuttleCam.ready = true;
      } else {
        const yawDelta = wrapAngle(desiredYaw - shuttleCam.smoothYaw);
        const yawRate = ptrs.size > 0 ? 18 : 8.5;
        shuttleCam.smoothYaw = wrapAngle(shuttleCam.smoothYaw + yawDelta * (1 - Math.exp(-yawRate * dt)));
        shuttleCam.smoothPitch += (desiredPitch - shuttleCam.smoothPitch) * (1 - Math.exp(-12 * dt));
        shuttleCam.smoothTarget.lerp(shuttleCamTarget, 1 - Math.exp(-12 * dt));
      }
      const cpS = Math.cos(shuttleCam.smoothPitch);
      const spS = Math.sin(shuttleCam.smoothPitch);
      shuttleCamPos.set(
        shuttleCam.smoothTarget.x + Math.sin(shuttleCam.smoothYaw) * cpS * shuttleCam.dist,
        Math.max(1.2, shuttleCam.smoothTarget.y + spS * shuttleCam.dist),
        shuttleCam.smoothTarget.z + Math.cos(shuttleCam.smoothYaw) * cpS * shuttleCam.dist
      );
      camera.position.copy(shuttleCamPos);
      camera.lookAt(shuttleCam.smoothTarget);
      if (Math.abs(camera.near - 0.35) > 0.05) {
        camera.near = 0.35;
        camera.updateProjectionMatrix();
      }
    } else if (mode === 'orbit') {
      if (fly) {
        const cp = Math.cos(orbit.pitch);
        const sp = Math.sin(orbit.pitch);
        camera.position.set(
          orbit.target.x + Math.sin(orbit.yaw) * cp * orbit.dist,
          orbit.target.y + sp * orbit.dist,
          orbit.target.z + Math.cos(orbit.yaw) * cp * orbit.dist
        );
        camera.lookAt(orbit.target);
        syncSpecFromOrbit();
      } else if (followIdx >= 0 && ctx.peopleApi && followIdx < ctx.peopleApi.active()) {
        const fp = ctx.peopleApi.list[followIdx];
        orbit.target.lerp(v3.set(fp.x, 1.2, fp.z), 0.12);
        orbit.dist = Math.min(orbit.dist, 24);
        const cp = Math.cos(orbit.pitch);
        const sp = Math.sin(orbit.pitch);
        camera.position.set(
          orbit.target.x + Math.sin(orbit.yaw) * cp * orbit.dist,
          orbit.target.y + sp * orbit.dist,
          orbit.target.z + Math.cos(orbit.yaw) * cp * orbit.dist
        );
        camera.lookAt(orbit.target);
        syncSpecFromOrbit();
      } else if (orbitSubMode === 'spectator') {
        const ae = document.activeElement;
        const typing =
          ae && (ae.tagName === 'INPUT' || ae.tagName === 'SELECT' || ae.tagName === 'TEXTAREA');
        const modalOpen = !!document.querySelector('dialog[open]');
        let tvx = 0;
        let tvy = 0;
        let tvz = 0;
        if (!typing && !modalOpen) {
          const moveF = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0) - joy.y;
          const moveR = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0) + joy.x;
          const moveU = (keys.Space || vCtrl.flyUp ? 1 : 0) - (keys.ShiftLeft || keys.ShiftRight || vCtrl.flyDown ? 1 : 0);
          const boost = keys.ControlLeft || keys.ControlRight || keys.AltLeft ? 2.0 : 1.0;
          const cp = Math.cos(spec.pitch);
          const fwdX = -Math.sin(spec.yaw) * cp;
          const fwdY = Math.sin(spec.pitch);
          const fwdZ = -Math.cos(spec.yaw) * cp;
          const rightX = Math.cos(spec.yaw);
          const rightZ = -Math.sin(spec.yaw);
          const rawX = moveF * fwdX + moveR * rightX;
          const rawY = moveF * fwdY + moveU;
          const rawZ = moveF * fwdZ + moveR * rightZ;
          const rawLen = Math.hypot(rawX, rawY, rawZ);
          if (rawLen > 0.001) {
            const scaleMag = Math.min(1, rawLen);
            const effSp = spec.speed * boost * scaleMag;
            tvx = (rawX / rawLen) * effSp;
            tvy = (rawY / rawLen) * effSp;
            tvz = (rawZ / rawLen) * effSp;
          }
        }
        const damp = 1 - Math.exp(-10 * dt);
        spec.vx += (tvx - spec.vx) * damp;
        spec.vy += (tvy - spec.vy) * damp;
        spec.vz += (tvz - spec.vz) * damp;
        spec.pos.x = THREE.MathUtils.clamp(spec.pos.x + spec.vx * dt, bounds.minX - 320, bounds.maxX + 320);
        spec.pos.y = THREE.MathUtils.clamp(spec.pos.y + spec.vy * dt, 1.6, 820);
        spec.pos.z = THREE.MathUtils.clamp(spec.pos.z + spec.vz * dt, bounds.minZ - 320, bounds.maxZ + 320);

        camera.position.copy(spec.pos);
        camera.rotation.order = 'YXZ';
        camera.rotation.set(spec.pitch, spec.yaw, 0);
      } else {
        const ae = document.activeElement;
        const typing =
          ae && (ae.tagName === 'INPUT' || ae.tagName === 'SELECT' || ae.tagName === 'TEXTAREA');
        const modalOpen = !!document.querySelector('dialog[open]');
        if (!typing && !modalOpen) {
          const moveF = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
          const moveR = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
          if (moveF || moveR) {
            followIdx = -1;
            const sp = Math.max(28, orbit.dist * 0.72) * (keys.ShiftLeft || keys.ShiftRight ? 1.8 : 1.0) * dt;
            const rightX = Math.cos(orbit.yaw);
            const rightZ = -Math.sin(orbit.yaw);
            const fwdX = -Math.sin(orbit.yaw);
            const fwdZ = -Math.cos(orbit.yaw);
            orbit.target.x = THREE.MathUtils.clamp(
              orbit.target.x + (moveR * rightX + moveF * fwdX) * sp,
              bounds.minX - 140,
              bounds.maxX + 140
            );
            orbit.target.z = THREE.MathUtils.clamp(
              orbit.target.z + (moveR * rightZ + moveF * fwdZ) * sp,
              bounds.minZ - 140,
              bounds.maxZ + 140
            );
          }
        }
        // Smooth inertial damping on touch orbit after finger lift
        if (ptrs.size === 0 && (Math.abs(orbit.yawVel) > 0.0005 || Math.abs(orbit.pitchVel) > 0.0005)) {
          orbit.yaw += orbit.yawVel * dt;
          orbit.pitch = Math.max(0.08, Math.min(1.45, orbit.pitch + orbit.pitchVel * dt));
          const decay = Math.exp(-7.5 * dt);
          orbit.yawVel *= decay;
          orbit.pitchVel *= decay;
        }
        const cp = Math.cos(orbit.pitch);
        const sp = Math.sin(orbit.pitch);
        camera.position.set(
          orbit.target.x + Math.sin(orbit.yaw) * cp * orbit.dist,
          orbit.target.y + sp * orbit.dist,
          orbit.target.z + Math.cos(orbit.yaw) * cp * orbit.dist
        );
        camera.lookAt(orbit.target);
      }
    } else if (mode === 'drive') {
      moveDrive(dt);
    } else {
      moveFps(dt);
    }

    const effNearDist = mode === 'orbit' ? Math.max(camera.position.y * 1.5, 22) : 20;
    const targetNear =
      mode === 'orbit'
        ? THREE.MathUtils.clamp(effNearDist * 0.014, 0.4, 5.0)
        : mode === 'fps'
          ? 0.08
          : 0.35;
    if (Math.abs(camera.near - targetNear) > 0.02) {
      camera.near = targetNear;
      camera.updateProjectionMatrix();
    }

    if (labelsOn) {
      camera.updateMatrixWorld();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const candidates: LabelCandidate[] = [];
      const projected = new Map<number, { sx: number; sy: number; d: number }>();

      for (let i = 0; i < labelNodes.length; i++) {
        const lb = labelNodes[i];
        if (lb.isPlanned && !(ctx.isPlannedGhostVisible?.() ?? false)) {
          if (lb.lastVis) {
            lb.el.style.display = 'none';
            lb.lastVis = false;
          }
          continue;
        }
        v3.copy(lb.v).project(camera);
        const behind = v3.z > 1 || v3.z < -1;
        const d = camera.position.distanceTo(lb.v);
        if (behind || d > 680) {
          if (lb.lastVis) {
            lb.el.style.display = 'none';
            lb.lastVis = false;
          }
          continue;
        }
        if (!lb.isPlanned && isLabelOccluded(camera.position.x, camera.position.y, camera.position.z, lb.v.x, lb.v.y, lb.v.z)) {
          if (lb.lastVis) {
            lb.el.style.display = 'none';
            lb.lastVis = false;
          }
          continue;
        }
        const sx = (v3.x * 0.5 + 0.5) * vw;
        const sy = (-v3.y * 0.5 + 0.5) * vh;
        candidates.push({ id: lb.id, x: sx, y: sy, w: lb.w, h: lb.h, dist: d, priority: lb.priority });
        projected.set(lb.id, { sx, sy, d });
      }

      const visibleIds = resolveLabelCollisions(candidates, vw, vh);
      for (let i = 0; i < labelNodes.length; i++) {
        const lb = labelNodes[i];
        const proj = projected.get(lb.id);
        if (!proj || !visibleIds.has(lb.id)) {
          if (lb.lastVis) {
            lb.el.style.display = 'none';
            lb.lastVis = false;
          }
          continue;
        }
        if (!lb.lastVis) {
          lb.el.style.display = 'inline-flex';
          lb.lastVis = true;
        }
        if (Math.abs(proj.sx - lb.lastTx) > 0.35 || Math.abs(proj.sy - lb.lastTy) > 0.35) {
          lb.el.style.transform = `translate3d(${proj.sx.toFixed(1)}px, ${proj.sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
          lb.lastTx = proj.sx;
          lb.lastTy = proj.sy;
        }
        const op = Math.max(0.62, 1 - proj.d / 820);
        if (Math.abs(op - lb.lastOp) > 0.015) {
          lb.el.style.opacity = op.toFixed(3);
          lb.lastOp = op;
        }
        if (!lb.measured) {
          const rect = lb.el.getBoundingClientRect();
          if (rect.width > 10) {
            lb.w = Math.ceil(rect.width);
            lb.h = Math.ceil(rect.height);
            lb.measured = true;
          }
        }
      }
    }
  }

  const rawSnap: RawPlayerSnapshot = {
    mode: 'orbit',
    x: 0,
    y: EYE,
    z: 0,
    yaw: 0,
    feet: 0,
    onGround: true,
    spd: 0,
  };

  function playerRaw(): RawPlayerSnapshot {
    rawSnap.mode = mode;
    if (mode === 'fps' || mode === 'third') {
      rawSnap.x = fps.pos.x;
      rawSnap.y = fps.pos.y;
      rawSnap.z = fps.pos.z;
      rawSnap.yaw = fps.yaw;
      rawSnap.feet = fps.pos.y - EYE;
      rawSnap.onGround = fps.onGround;
      rawSnap.spd = ridingBike ? Math.abs(bikeSpeed) : Math.hypot(fps.vx, fps.vz);
      rawSnap.sprinting = !ridingBike && !sitting && Math.hypot(fps.vx, fps.vz) > 4.6;
      rawSnap.ridingBike = ridingBike;
      rawSnap.bikeSteer = bikeSteer;
      rawSnap.bikePedal = bikePedal;
      rawSnap.sitting = sitting;
    } else if (mode === 'drive') {
      rawSnap.sprinting = false;
      rawSnap.ridingBike = false;
      rawSnap.sitting = false;
      rawSnap.x = drv.x;
      rawSnap.y = 1.4;
      rawSnap.z = drv.z;
      rawSnap.yaw = drv.yaw;
      rawSnap.feet = 0;
      rawSnap.onGround = true;
      rawSnap.spd = Math.abs(drv.sp);
    } else if (orbitSubMode === 'spectator') {
      rawSnap.x = spec.pos.x;
      rawSnap.y = spec.pos.y;
      rawSnap.z = spec.pos.z;
      rawSnap.yaw = spec.yaw;
      rawSnap.feet = spec.pos.y;
      rawSnap.onGround = false;
      rawSnap.spd = Math.hypot(spec.vx, spec.vy, spec.vz);
    } else {
      rawSnap.x = orbit.target.x;
      rawSnap.y = orbit.target.y;
      rawSnap.z = orbit.target.z;
      rawSnap.yaw = orbit.yaw;
      rawSnap.feet = 0;
      rawSnap.onGround = true;
      rawSnap.spd = 0;
    }
    return rawSnap;
  }

  return {
    get mode() {
      return mode;
    },
    set onSelectInfo(fn) {
      apiRef.onSelectInfo = fn;
    },
    get onSelectInfo() {
      return apiRef.onSelectInfo;
    },
    set onModeChange(fn) {
      apiRef.onModeChange = fn;
    },
    get onModeChange() {
      return apiRef.onModeChange;
    },
    set onOrbitDragToolChange(fn) {
      apiRef.onOrbitDragToolChange = fn;
    },
    get onOrbitDragToolChange() {
      return apiRef.onOrbitDragToolChange;
    },
    set onOrbitSubModeChange(fn) {
      apiRef.onOrbitSubModeChange = fn;
    },
    get onOrbitSubModeChange() {
      return apiRef.onOrbitSubModeChange;
    },
    set onFlySpeedChange(fn) {
      apiRef.onFlySpeedChange = fn;
    },
    get onFlySpeedChange() {
      return apiRef.onFlySpeedChange;
    },
    set onShuttleTourChange(fn) {
      apiRef.onShuttleTourChange = fn;
    },
    get onShuttleTourChange() {
      return apiRef.onShuttleTourChange;
    },
    set onUserInterruptCinematic(fn) {
      apiRef.onUserInterruptCinematic = fn;
    },
    get onUserInterruptCinematic() {
      return apiRef.onUserInterruptCinematic;
    },
    set onToggleIntroPause(fn) {
      apiRef.onToggleIntroPause = fn;
    },
    get onToggleIntroPause() {
      return apiRef.onToggleIntroPause;
    },
    update,
    setMode,
    setOrbitSubMode,
    getOrbitSubMode: () => orbitSubMode,
    isTouchDefault,
    setVirtualControl: (key: VirtualControlKey, active: boolean) => {
      vCtrl[key] = active;
    },
    clearVirtualControls,
    setOrbitDragTool: (tool: OrbitDragTool) => {
      orbitDragTool = tool;
      syncCursor();
      apiRef.onOrbitDragToolChange?.(tool);
    },
    getOrbitDragTool: () => orbitDragTool,
    getFlySpeed: () => spec.speed,
    setFlySpeed: (s: number) => {
      spec.speed = Math.round(THREE.MathUtils.clamp(s, 8, 180));
      apiRef.onFlySpeedChange?.(spec.speed);
    },
    requestSpectatorPointerLock: () => {
      if (mode === 'orbit' && orbitSubMode === 'spectator' && !isTouchDefault()) {
        try { Promise.resolve(dom.requestPointerLock?.()).catch(() => {}); } catch {}
      }
    },
    setCameraDirect: (pos: THREE.Vector3, lookAt: THREE.Vector3) => {
      camera.position.copy(pos);
      camera.lookAt(lookAt);
      const near = THREE.MathUtils.clamp(pos.y * 0.015, 0.45, 4.5);
      if (Math.abs(camera.near - near) > 0.05) {
        camera.near = near;
        camera.updateProjectionMatrix();
      }
      setSpecOrientationFromLookAt(pos, lookAt);
    },
    handOffFromCinematic: (pos: THREE.Vector3, lookAt: THREE.Vector3) => {
      mode = 'orbit';
      const targetSub: OrbitSubMode = isTouchDefault() ? 'orbit' : 'spectator';
      orbitSubMode = targetSub;
      fly = null;
      followIdx = -1;
      setSpecOrientationFromLookAt(pos, lookAt);
      if (targetSub === 'spectator') {
        camera.position.copy(spec.pos);
        camera.rotation.order = 'YXZ';
        camera.rotation.set(spec.pitch, spec.yaw, 0);
      } else {
        camera.position.copy(pos);
        camera.lookAt(orbit.target);
      }
      syncTouchJoyVisibility();
      syncCursor();
      apiRef.onModeChange?.('orbit');
      apiRef.onOrbitSubModeChange?.(targetSub);
    },
    teleport,
    flyTo,
    snap,
    camPos: () => camera.position,
    focusTarget: () => {
      if (mode === 'orbit') {
        return getAerialRayTarget().target;
      }
      return mode === 'drive' ? v3.set(drv.x, 0, drv.z) : fps.pos;
    },
    orbitDist: () => (mode === 'orbit' ? getAerialRayTarget().dist : orbit.dist),
    setYaw: (y: number) => {
      if (mode === 'fps' || mode === 'third') fps.yaw = y;
      else if (mode === 'drive') drv.yaw = y;
    },
    setLabelsVisible: (on: boolean) => {
      labelsOn = on;
      labelsLayer.style.display = on ? 'block' : 'none';
    },
    areLabelsVisible: () => labelsOn,
    toggleBike: () => {
      if (mode !== 'fps' && mode !== 'third') {
        setMode('third');
      }
      sitting = false;
      seatedBench = null;
      ridingBike = !ridingBike;
      bikeSpeed = 0;
      bikeSteer = 0;
      return ridingBike;
    },
    setRidingBike: (on: boolean) => {
      if (on && mode !== 'fps' && mode !== 'third') setMode('third');
      sitting = false;
      seatedBench = null;
      ridingBike = on;
      if (!on) bikeSpeed = 0;
    },
    isRidingBike: () => ridingBike,
    bikePose: () => ({
      riding: ridingBike && (mode === 'fps' || mode === 'third'),
      x: fps.pos.x,
      y: groundAt(fps.pos.x, fps.pos.z, 0),
      z: fps.pos.z,
      yaw: fps.yaw,
      steer: bikeSteer,
      speed: bikeSpeed,
    }),
    toggleSit: () => {
      if (sitting) {
        sitting = false;
        seatedBench = null;
        return { sitting: false, label: null };
      }
      if (mode !== 'fps' && mode !== 'third') return { sitting: false, label: null };
      const benches = ctx.benches || [];
      let best: { x: number; z: number; yaw: number; label?: string } | null = null;
      let bestD = 3.8;
      for (const b of benches) {
        const d = Math.hypot(b.x - fps.pos.x, b.z - fps.pos.z);
        if (d < bestD) {
          bestD = d;
          best = b;
        }
      }
      if (!best) return { sitting: false, label: null };
      ridingBike = false;
      bikeSpeed = 0;
      sitting = true;
      seatedBench = best;
      fps.pos.x = best.x;
      fps.pos.z = best.z;
      fps.yaw = best.yaw;
      return { sitting: true, label: best.label || '校园长椅' };
    },
    isSitting: () => sitting,
    setShuttleTour: (on: boolean) => {
      const next = !!on && !!(ctx.shuttlePose && ctx.shuttlePose.active);
      shuttleTour = next;
      if (next) {
        ridingBike = false;
        bikeSpeed = 0;
        sitting = false;
        seatedBench = null;
        shuttleCam.yawOff = 0.14;
        shuttleCam.pitchOff = 0.28;
        shuttleCam.dist = 8.8;
        shuttleCam.ready = false;
      }
      apiRef.onShuttleTourChange?.(next);
      return next;
    },
    isShuttleTour: () => shuttleTour,
    syncVehicleCam: () => {
      const vSpec = VEHICLE_SPECS[ctx.driveCar?.kind ?? 'ev-sedan'];
      lastVehicleKind = vSpec.kind;
      drv.camDist = vSpec.camDist;
    },
    drawMinimap,
    teleportFromMinimap,
    setMapZoom: (zoom: number) => {
      mapZoom = Math.max(1.0, Math.min(3.2, zoom));
      if (mapZoom <= 1.02) {
        mapPanX = 0;
        mapPanZ = 0;
      }
      return mapZoom;
    },
    getMapZoom: () => mapZoom,
    panFullMap: (dxPx: number, dzPx: number, rectW: number, rectH: number) => {
      const tr = getMinimapTransform(rectW, rectH, true);
      mapPanX = Math.max(-520, Math.min(520, mapPanX - dxPx / tr.scale));
      mapPanZ = Math.max(-320, Math.min(320, mapPanZ - dzPx / tr.scale));
    },
    setFpsPitch: (p: number) => {
      fps.pitch = Math.max(-1.4, Math.min(1.4, p));
    },
    setThirdCamYawOff: (off: number) => {
      tp.camYawOff = off;
    },
    enterDriveAt: (x: number, z: number, yaw: number) => {
      setMode('drive');
      // Hide parked display roadster & disable its static collider so player vehicle can drive immediately!
      if (ctx.parkedRoadster) ctx.parkedRoadster.visible = false;
      col.setSolidEnabled('红色敞篷跑车', false);
      borrowedParkedRoadster = true;
      const vSpec = VEHICLE_SPECS[ctx.driveCar?.kind ?? 'ev-sedan'];
      let spawnX = x;
      let spawnZ = z;
      if (carHit(spawnX, spawnZ, vSpec.colRadius)) {
        const sy = Math.sin(yaw);
        const cy = Math.cos(yaw);
        const fwdX = -sy;
        const fwdZ = -cy;
        const latX = cy;
        const latZ = -sy;
        outer: for (const dist of [1.5, 3.0]) {
          for (const [ox, oz] of [
            [fwdX * dist, fwdZ * dist],
            [-fwdX * dist, -fwdZ * dist],
            [latX * dist, latZ * dist],
            [-latX * dist, -latZ * dist],
          ] as const) {
            if (!carHit(x + ox, z + oz, vSpec.colRadius)) {
              spawnX = x + ox;
              spawnZ = z + oz;
              break outer;
            }
          }
        }
      }
      drv.x = spawnX;
      drv.z = spawnZ;
      drv.yaw = yaw;
      drv.sp = 0;
      drv.vx = 0;
      drv.vz = 0;
      drv.camDist = vSpec.camDist;
      drv.camYawOff = 0;
      drv.camPitchOff = 0.26;
      drv.idleOrbitT = 0;
      drv.camReady = false;
      if (ctx.driveCar) {
        ctx.driveCar.group.position.set(spawnX, 0.2, spawnZ);
        ctx.driveCar.group.rotation.y = yaw;
      }
    },
    lastReject: () => lastReject,
    playerRaw,
    player: () => {
      if (mode === 'fps' || mode === 'third') {
        const ft = fps.pos.y - EYE;
        return {
          mode,
          x: +fps.pos.x.toFixed(2),
          z: +fps.pos.z.toFixed(2),
          y: +fps.pos.y.toFixed(2),
          yaw: +fps.yaw.toFixed(3),
          feet: +ft.toFixed(2),
          ground: +col.ground(fps.pos.x, fps.pos.z, ft).toFixed(2),
          onGround: fps.onGround,
          vy: +fps.vy.toFixed(2),
          hitX: fps.hitX,
          hitZ: fps.hitZ,
          safe: col.safe(fps.pos.x, fps.pos.z, R),
          nearest: col.nearest(fps.pos.x, fps.pos.z),
        };
      }
      if (mode === 'drive') {
        return { mode, x: +drv.x.toFixed(2), z: +drv.z.toFixed(2), sp: +drv.sp.toFixed(2), boost: drv.boost };
      }
      if (mode === 'orbit' && orbitSubMode === 'spectator') {
        return {
          mode: 'spectator',
          x: +spec.pos.x.toFixed(2),
          y: +spec.pos.y.toFixed(2),
          z: +spec.pos.z.toFixed(2),
          yaw: +spec.yaw.toFixed(3),
          sp: spec.speed,
        };
      }
      return { mode, x: +orbit.target.x.toFixed(2), z: +orbit.target.z.toFixed(2) };
    },
    probe: () => ({
      mode,
      x: +camera.position.x.toFixed(1),
      z: +camera.position.z.toFixed(1),
      yaw: +(orbitSubMode === 'spectator' ? spec.yaw : orbit.yaw).toFixed(2),
    }),
    driveCam: () => ({
      yawOff: +drv.camYawOff.toFixed(3),
      pitchOff: +drv.camPitchOff.toFixed(3),
      dist: +drv.camDist.toFixed(2),
    }),
    gait: () => ({ phase: fps.bobPhase, env: fps.bobEnv, spd: +Math.hypot(fps.vx, fps.vz).toFixed(3), dip: +fps.dip.toFixed(4), dt: fps.lastDt }),
    dispose: () => {
      resetTransientInputs();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', resetTransientInputs);
      window.removeEventListener('resize', onWindowResize);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      document.removeEventListener('toggle', onPopoverToggle, true);
      document.removeEventListener('pointerlockchange', syncCrosshair);
    },
  };
}
