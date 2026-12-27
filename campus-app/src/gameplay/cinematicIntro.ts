import * as THREE from 'three';
import type { CampusControlsApi } from './controls';

export interface IntroSkyTarget {
  setHour: (h: number, immediate?: boolean) => void;
}

export interface IntroState {
  active: boolean;
  paused: boolean;
  finished: boolean;
  progress: number;
  elapsed: number;
  duration: number;
  chapterIndex: number;
  chapterTitle: string;
}

interface IntroChapter {
  until: number;
  title: string;
}

const INTRO_DURATION = 55;
const START_HOUR = 17.45;
const END_HOUR = 20.35;

const SPEED_SAMPLES = 256;
function dwellWeight(u: number): number {
  const peak = (center: number, sigma: number, amp: number) => {
    const d = (u - center) / sigma;
    return amp * Math.exp(-0.5 * d * d);
  };
  return (
    1.0 +
    peak(0.415, 0.032, 0.72) + // Lixue Hall North facade
    peak(0.515, 0.048, 0.78) + // Canteen Red Drum -> Hongyi Motto
    peak(0.712, 0.036, 0.95)   // Gymnasium West slogan 「把青春种在风沙里」
  );
}

const TIME_AT_U = new Float64Array(SPEED_SAMPLES + 1);
{
  let acc = 0;
  let prevW = dwellWeight(0);
  TIME_AT_U[0] = 0;
  for (let i = 1; i <= SPEED_SAMPLES; i++) {
    const u = i / SPEED_SAMPLES;
    const w = dwellWeight(u);
    acc += (0.5 * (prevW + w)) / SPEED_SAMPLES;
    TIME_AT_U[i] = acc;
    prevW = w;
  }
  for (let i = 1; i <= SPEED_SAMPLES; i++) {
    TIME_AT_U[i] /= acc;
  }
  TIME_AT_U[SPEED_SAMPLES] = 1;
}

function timeToArcU(timeFrac: number): number {
  const p = THREE.MathUtils.clamp(timeFrac, 0, 1);
  let lo = 0;
  let hi = SPEED_SAMPLES;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (TIME_AT_U[mid] <= p) lo = mid;
    else hi = mid;
  }
  const t0 = TIME_AT_U[lo];
  const t1 = TIME_AT_U[hi];
  const f = t1 > t0 ? (p - t0) / (t1 - t0) : 0;
  return (lo + f) / SPEED_SAMPLES;
}

function arcUToTime(uFrac: number): number {
  const u = THREE.MathUtils.clamp(uFrac, 0, 1);
  const scaled = u * SPEED_SAMPLES;
  const i0 = Math.min(SPEED_SAMPLES - 1, Math.floor(scaled));
  const f = scaled - i0;
  return TIME_AT_U[i0] + (TIME_AT_U[i0 + 1] - TIME_AT_U[i0]) * f;
}

const CHAPTERS: IntroChapter[] = [
  { until: 0.14, title: '第一幕 · 暮色初临 · 启程北门' },
  { until: 0.45, title: '第二幕 · 昆仑之眼 · 书香励学' },
  { until: 0.58, title: '第三幕 · 食光红鼓 · 弘毅铭志' },
  { until: 0.78, title: '第四幕 · 榴园穿行 · 青春体育馆' },
  { until: 1.01, title: '第五幕 · 东瞰全校 · 昆仑雪山' },
];

// 5-act slow sweeping cinematic spline aligned to true 1:1 metric campus coordinates
const CAM_POINTS: THREE.Vector3[] = [
  new THREE.Vector3(18, 22, -298),
  new THREE.Vector3(-12, 24, -225),
  new THREE.Vector3(-36, 38, -135),
  new THREE.Vector3(52, 42, 20),
  new THREE.Vector3(-165, 52, -32),
  new THREE.Vector3(-320, 62, -98),
  new THREE.Vector3(-185, 45, 95),
  new THREE.Vector3(-16, 34, 138),
  new THREE.Vector3(118, 36, 118),
  new THREE.Vector3(156, 26, 78),
  new THREE.Vector3(178, 28, 12),
  new THREE.Vector3(245, 32, -16),
  new THREE.Vector3(320, 32, -4),
  new THREE.Vector3(530, 32, -4),
  new THREE.Vector3(645, 38, 60),
  new THREE.Vector3(740, 26, 98),
  new THREE.Vector3(758, 24, 116),
  new THREE.Vector3(752, 26, 132),
  new THREE.Vector3(820, 68, 48),
  new THREE.Vector3(980, 185, -130),
  new THREE.Vector3(1220, 360, -340),
];

const LOOK_POINTS: THREE.Vector3[] = [
  new THREE.Vector3(0, 11, -204),
  new THREE.Vector3(0, 12, -100),
  new THREE.Vector3(0, 8, 0),
  new THREE.Vector3(-80, 10, -16),
  new THREE.Vector3(-293, 18, -93),
  new THREE.Vector3(-265, 18, -62),
  new THREE.Vector3(1.5, 20, 235),
  new THREE.Vector3(1.5, 20, 249),
  new THREE.Vector3(212, 16, 60),
  new THREE.Vector3(229, 14, 60),
  new THREE.Vector3(225, 22, -60),
  new THREE.Vector3(225, 22, -60),
  new THREE.Vector3(510, 14, -7),
  new THREE.Vector3(686, 16, 110),
  new THREE.Vector3(790, 18, 105),
  new THREE.Vector3(825, 18, 105),
  new THREE.Vector3(825, 18, 105),
  new THREE.Vector3(825, 18, 105),
  new THREE.Vector3(895, 16, 10),
  new THREE.Vector3(520, 16, 65),
  new THREE.Vector3(250, 14, 55),
];

function easeInOutSine(t: number): number {
  return -(Math.cos(Math.PI * t) - 1) * 0.5;
}

export interface CinematicIntroApi {
  start: (fromProgress?: number) => void;
  pause: () => void;
  resume: () => void;
  togglePause: () => void;
  stopAndTakeover: () => void;
  releaseSkyControl: () => void;
  update: (dt: number) => void;
  state: () => IntroState;
  onStateChange?: (state: IntroState) => void;
}

export function createCinematicIntro(
  controls: CampusControlsApi,
  sky: IntroSkyTarget,
  onStateChange?: (state: IntroState) => void
): CinematicIntroApi {
  const camCurve = new THREE.CatmullRomCurve3(CAM_POINTS, false, 'catmullrom', 0.42);
  const lookCurve = new THREE.CatmullRomCurve3(LOOK_POINTS, false, 'catmullrom', 0.42);
  const camLen = camCurve.getLength();
  const curPos = new THREE.Vector3();
  const curLook = new THREE.Vector3();

  let active = false;
  let paused = false;
  let finished = false;
  let elapsed = 0;
  let driveSky = true;
  let lastNotifiedKey = '';

  const getChapter = (p: number): { index: number; title: string } => {
    for (let i = 0; i < CHAPTERS.length; i++) {
      if (p <= CHAPTERS[i].until) return { index: i, title: CHAPTERS[i].title };
    }
    const last = CHAPTERS.length - 1;
    return { index: last, title: CHAPTERS[last].title };
  };

  const buildState = (): IntroState => {
    const timeProgress = THREE.MathUtils.clamp(elapsed / INTRO_DURATION, 0, 1);
    const arcU = timeToArcU(timeProgress);
    const ch = getChapter(arcU);
    return {
      active,
      paused,
      finished,
      progress: arcU,
      elapsed,
      duration: INTRO_DURATION,
      chapterIndex: ch.index,
      chapterTitle: ch.title,
    };
  };

  const notify = () => {
    const s = buildState();
    lastNotifiedKey = `${s.active}|${s.paused}|${s.finished}|${s.chapterIndex}`;
    if (api.onStateChange) {
      api.onStateChange(s);
    } else {
      onStateChange?.(s);
    }
  };

  const applyAtProgress = (timeFrac: number) => {
    const p = THREE.MathUtils.clamp(timeFrac, 0, 1);
    const u = timeToArcU(p);
    const t = camCurve.getUtoTmapping(u, u * camLen);
    camCurve.getPoint(t, curPos);
    lookCurve.getPoint(t, curLook);
    controls.setCameraDirect(curPos, curLook);

    if (driveSky) {
      const hourT = easeInOutSine(p);
      const hour = THREE.MathUtils.lerp(START_HOUR, END_HOUR, hourT);
      sky.setHour(hour, true);
    }
  };

  const handOff = (markFinished: boolean) => {
    if (!active) return;
    const p = THREE.MathUtils.clamp(elapsed / INTRO_DURATION, 0, 1);
    const u = timeToArcU(p);
    const t = camCurve.getUtoTmapping(u, u * camLen);
    camCurve.getPoint(t, curPos);
    lookCurve.getPoint(t, curLook);
    active = false;
    paused = false;
    finished = markFinished;
    controls.setMode('orbit');
    controls.handOffFromCinematic(curPos, curLook);
    notify();
  };

  const api: CinematicIntroApi = {
    onStateChange,
    start: (fromProgress = 0) => {
      active = true;
      paused = false;
      finished = false;
      driveSky = true;
      lastNotifiedKey = '';
      elapsed = arcUToTime(THREE.MathUtils.clamp(fromProgress, 0, 1)) * INTRO_DURATION;
      controls.setMode('orbit');
      controls.setOrbitSubMode(controls.isTouchDefault() ? 'orbit' : 'spectator');
      applyAtProgress(elapsed / INTRO_DURATION);
      notify();
    },
    pause: () => {
      if (!active || paused) return;
      paused = true;
      notify();
    },
    resume: () => {
      if (!active || !paused) return;
      paused = false;
      notify();
    },
    togglePause: () => {
      if (!active) return;
      paused = !paused;
      notify();
    },
    stopAndTakeover: () => {
      if (!active) return;
      handOff(false);
    },
    releaseSkyControl: () => {
      driveSky = false;
    },
    update: (dt: number) => {
      if (!active || paused) return;
      elapsed += Math.min(dt, 0.1);
      const p = elapsed / INTRO_DURATION;
      if (p >= 1) {
        elapsed = INTRO_DURATION;
        applyAtProgress(1);
        handOff(true);
        return;
      }
      applyAtProgress(p);
      const ch = getChapter(timeToArcU(p));
      const key = `${active}|${paused}|${finished}|${ch.index}`;
      if (key !== lastNotifiedKey) notify();
    },
    state: buildState,
  };

  return api;
}
