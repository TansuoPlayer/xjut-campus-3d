import { isOnAnyRoad } from '../world/layout';
import type { ViewMode, WeatherMode } from '../world/types';

export interface AudioFrameInput {
  dt: number;
  simT: number;
  camX: number;
  camY: number;
  camZ: number;
  camYaw?: number;
  mode: ViewMode;
  nightF: number;
  weather?: WeatherMode;
  fountainOn: boolean;
  playerX: number;
  playerZ: number;
  onGround: boolean;
  gaitPhase: number;
  gaitSpd: number;
  carSpeed: number;
  carBoost?: boolean;
}

export interface AudioEngineState {
  muted: boolean;
  ambientEnabled: boolean;
  sfxEnabled: boolean;
  volume: number;
  unlocked: boolean;
  ctxState: AudioContextState | 'uninitialized';
  buffersLoaded: number;
  loadedTracks: string[];
  foleyLoaded: number;
  windGain: number;
  waterGain: number;
  birdsGain: number;
  cricketGain: number;
  carGain: number;
  stepCount: number;
  lastSurface: 'stone' | 'grass';
  nearestWaterDist: number;
  nearestBirdZoneDist: number;
  birdBurstActive: boolean;
}

type TrackId = 'wind' | 'water' | 'birds' | 'crickets';

interface FoleySample {
  buffer: AudioBuffer;
  head: number;
  end: number;
}

interface FoleyLoopLayer {
  src: AudioBufferSourceNode;
  gain: GainNode;
  pan: StereoPannerNode | null;
}

const TRACK_URLS: Record<TrackId, string> = {
  wind: './assets/audio/wind.sfx',
  water: './assets/audio/water.sfx',
  birds: './assets/audio/birds.sfx',
  crickets: './assets/audio/crickets.sfx',
};

const FOLEY_BANK_URL = './assets/audio/foley.json';

// ONLY real surveyed Xiangsi Lake water body (all 6 dry west ponds removed)
const WATER_POINTS: Array<[number, number, number]> = [
  [432, 248, 86],
  [524, 236, 38],
];

// Spatial green/park bird & cricket habitat zones (1:1 real campus coords)
const BIRD_ZONES: Array<[number, number, number]> = [
  [432, 248, 96],   // 相思湖公园湿地
  [112, 240, 44],   // 励学东园草坪树林
  [-166, 80, 42],   // B1 西侧生态林带公园
  [-175, -80, 42],  // 图书馆东侧绿地公园
  [745, -108, 76],  // 东北生态绿地林带
];

function clip(x: number, lo = 0, hi = 1): number {
  return Math.min(hi, Math.max(lo, x));
}

function rise(x: number, lo: number, hi: number): number {
  const k = clip((x - lo) / Math.max(1e-5, hi - lo));
  return k * k * (3 - 2 * k);
}

function unpackBase64(b64: string): ArrayBuffer {
  const raw = atob(b64);
  const data = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) data[i] = raw.charCodeAt(i);
  return data.buffer;
}

/** Classifies ground material accurately across 1:1 campus stone plazas/roads vs lawns/sports turf. */
function isStoneSurface(x: number, z: number): boolean {
  if (isOnAnyRoad(x, z, 4.8)) return true;
  if (Math.hypot(x, z) < 58) return true;
  if (Math.abs(x) < 56 && z >= -232 && z <= -60) return true;
  if (x >= 304 && x <= 618 && z >= -168 && z <= 156) return true;
  if (x >= -210 && x <= 290 && z >= -168 && z <= 305) {
    if (x < -158 && z > -135 && z < 155) return false;
    if (x >= -195 && x <= -110 && z >= 230 && z <= 305) return false;
    if (x >= 72 && x <= 178 && z >= 180 && z <= 305) return false;
    if (x >= 260 && z >= 180) return false;
    return true;
  }
  return false;
}

/**
 * Spatial Zoned Campus Soundscape + Real Sampled Foley Bank (`foley.json` from mediastorm-campus).
 * Balanced mix hierarchy:
 * - Ambient bus: wind, foliage leaves, distant air/city bed, Xiangsi Lake water, spatial birds/crickets
 * - Foley/SFX bus: real 4-variant footsteps (`heel0..3`), grass/snow crunch, jump landing (`bump`),
 *   real multi-layer vehicle engine (`idle` + `rev` + `road` + `friction` + `change` + `horn`),
 *   and crisp tactile interaction cues (`button`, `light`, `lock`, sports, bike bell, cat meow).
 */
export class CampusAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGainNode: GainNode | null = null;
  private ambientBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private acousticFilter: BiquadFilterNode | null = null;

  private buffers = new Map<TrackId, AudioBuffer>();
  private foley = new Map<string, FoleySample>();
  private foleyLoops = new Map<string, FoleyLoopLayer>();
  private onceCount = 0;
  private loadStarted = false;

  private windGainNode: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private waterGainNode: GainNode | null = null;
  private birdsGainNode: GainNode | null = null;
  private cricketGainNode: GainNode | null = null;

  // Fallback synthesized car layer (silenced seamlessly once real `idle`/`rev`/`road` foley decodes)
  private carGainNode: GainNode | null = null;
  private carEngineGain: GainNode | null = null;
  private carOsc1: OscillatorNode | null = null;
  private carOsc2: OscillatorNode | null = null;
  private carFilter: BiquadFilterNode | null = null;
  private carTireGain: GainNode | null = null;
  private carTireFilter: BiquadFilterNode | null = null;
  private carTurboGain: GainNode | null = null;
  private carTurboFilter: BiquadFilterNode | null = null;

  private muted = false;
  private paused = false;
  private ambientEnabled = true;
  private sfxEnabled = true;
  private volume = 0.65; // Balanced default presence with clean dynamics headroom
  private unlocked = false;
  private lastSinPhase = 0;
  private prevCarSpeed = 0;
  private prevGear = 1;
  private prevOnGround = true;
  private stepCount = 0;
  private lastSurface: 'stone' | 'grass' = 'stone';
  private stepNoiseBuf: AudioBuffer | null = null;
  private lastStepTime = -10;
  private stepSide = 0;

  private wasInBirdZone = false;
  private nextBirdTimer = 1.6;
  private birdBurstStart = -1;
  private birdBurstUntil = -1;

  private curWind = 0;
  private curWater = 0;
  private curBirds = 0;
  private curCricket = 0;
  private curCar = 0;
  private curWaterDist = 999;
  private curBirdDist = 999;

  constructor() {
    this.installUnlockListeners();
  }

  private installUnlockListeners() {
    if (typeof window === 'undefined') return;
    const onFirstGesture = () => {
      this.unlock();
      window.removeEventListener('pointerdown', onFirstGesture, true);
      window.removeEventListener('keydown', onFirstGesture, true);
      window.removeEventListener('touchstart', onFirstGesture, true);
    };
    window.addEventListener('pointerdown', onFirstGesture, true);
    window.addEventListener('keydown', onFirstGesture, true);
    window.addEventListener('touchstart', onFirstGesture, true);
  }

  private masterScale(): number {
    return this.muted || this.paused ? 0 : this.volume * 1.0;
  }

  private ensureGraph(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor =
      typeof window !== 'undefined'
        ? window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        : undefined;
    if (!Ctor) return null;
    try {
      const ctx = new Ctor({ latencyHint: 'interactive' });
      this.ctx = ctx;
      if (ctx.state === 'running') {
        this.unlocked = true;
      }

      // Mastering bus: gentle acoustic lowpass -> dynamics protector -> master gain -> output
      const acoustics = ctx.createBiquadFilter();
      acoustics.type = 'lowpass';
      acoustics.frequency.value = 16500;
      acoustics.Q.value = 0.5;
      this.acousticFilter = acoustics;

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.knee.value = 8;
      comp.ratio.value = 4.0;
      comp.attack.value = 0.004;
      comp.release.value = 0.18;

      const master = ctx.createGain();
      master.gain.value = this.masterScale();

      acoustics.connect(comp).connect(master).connect(ctx.destination);
      this.masterGainNode = master;

      if (this.paused && ctx.state !== 'suspended' && ctx.state !== 'closed') {
        void ctx.suspend().catch(() => {});
      }

      // Balanced sub-buses so ambience never drowns footsteps/interactions and vice versa
      const ambBus = ctx.createGain();
      ambBus.gain.value = 0.88;
      ambBus.connect(acoustics);
      this.ambientBus = ambBus;

      const sfxBus = ctx.createGain();
      sfxBus.gain.value = 1.0;
      sfxBus.connect(acoustics);
      this.sfxBus = sfxBus;

      const makeLoopBus = (lpFreq: number) => {
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = lpFreq;
        const g = ctx.createGain();
        g.gain.value = 0;
        lp.connect(g).connect(ambBus);
        return { lp, g };
      };

      const windBus = makeLoopBus(1050);
      this.windFilter = windBus.lp;
      this.windGainNode = windBus.g;

      const waterBus = makeLoopBus(3200);
      this.waterGainNode = waterBus.g;

      const birdsBus = makeLoopBus(5800);
      this.birdsGainNode = birdsBus.g;

      const cricketBus = makeLoopBus(4800);
      this.cricketGainNode = cricketBus.g;

      // Fallback synthesized vehicle bed (automatically muted once real `idle`/`rev`/`road` foley loads)
      const carMaster = ctx.createGain();
      carMaster.gain.value = 0;
      carMaster.connect(sfxBus);
      this.carGainNode = carMaster;

      const carLp = ctx.createBiquadFilter();
      carLp.type = 'lowpass';
      carLp.frequency.value = 210;
      carLp.Q.value = 1.4;
      const carEngGain = ctx.createGain();
      carEngGain.gain.value = 0.42;
      carLp.connect(carEngGain).connect(carMaster);
      this.carFilter = carLp;
      this.carEngineGain = carEngGain;

      const osc1 = ctx.createOscillator();
      osc1.type = 'triangle';
      osc1.frequency.value = 48;
      const gOsc1 = ctx.createGain();
      gOsc1.gain.value = 0.68;
      osc1.connect(gOsc1).connect(carLp);
      osc1.start();
      this.carOsc1 = osc1;

      const osc2 = ctx.createOscillator();
      osc2.type = 'sine';
      osc2.frequency.value = 96;
      const gOsc2 = ctx.createGain();
      gOsc2.gain.value = 0.28;
      osc2.connect(gOsc2).connect(carLp);
      osc2.start();
      this.carOsc2 = osc2;

      const len = Math.floor(ctx.sampleRate * 2.0);
      const noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.095;
        b6 = white * 0.115926;
      }
      const xfade = Math.min(2048, Math.floor(len * 0.04));
      for (let i = 0; i < xfade; i++) {
        const w = 0.5 - 0.5 * Math.cos((Math.PI * i) / xfade);
        data[i] = data[i] * w + data[len - xfade + i] * (1 - w);
      }

      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = noiseBuf;
      noiseSrc.loop = true;

      const tireBp = ctx.createBiquadFilter();
      tireBp.type = 'bandpass';
      tireBp.frequency.value = 180;
      tireBp.Q.value = 0.75;
      const tireGain = ctx.createGain();
      tireGain.gain.value = 0;
      noiseSrc.connect(tireBp).connect(tireGain).connect(carMaster);
      this.carTireFilter = tireBp;
      this.carTireGain = tireGain;

      const turboBp = ctx.createBiquadFilter();
      turboBp.type = 'bandpass';
      turboBp.frequency.value = 620;
      turboBp.Q.value = 1.05;
      const turboGain = ctx.createGain();
      turboGain.gain.value = 0;
      noiseSrc.connect(turboBp).connect(turboGain).connect(carMaster);
      this.carTurboFilter = turboBp;
      this.carTurboGain = turboGain;

      noiseSrc.start();

      // Reusable 0.28s pink-weighted noise buffer for grass/snow crunch & sports foley
      const stepLen = Math.floor(ctx.sampleRate * 0.28);
      const stepBuf = ctx.createBuffer(1, stepLen, ctx.sampleRate);
      const sData = stepBuf.getChannelData(0);
      let sb0 = 0, sb1 = 0, sb2 = 0;
      for (let i = 0; i < stepLen; i++) {
        const w = Math.random() * 2 - 1;
        sb0 = 0.985 * sb0 + w * 0.08;
        sb1 = 0.92 * sb1 + w * 0.16;
        sb2 = 0.65 * sb2 + w * 0.32;
        sData[i] = (sb0 + sb1 + sb2) * 0.42;
      }
      this.stepNoiseBuf = stepBuf;

      this.preloadBuffers(ctx);
      return ctx;
    } catch {
      return null;
    }
  }

  private startLoopTrack(ctx: AudioContext, id: TrackId, targetNode: AudioNode, trimLoopEdge = 0.08) {
    const buf = this.buffers.get(id);
    if (!buf) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const safeDur = Math.max(0.5, buf.duration - trimLoopEdge);
    src.loopStart = Math.min(0.06, safeDur * 0.05);
    src.loopEnd = safeDur;
    src.connect(targetNode);
    src.start(0, src.loopStart);
  }

  private updateFoleyLoop(
    name: string,
    volume: number,
    rate = 1,
    pan = 0,
    bus: 'ambient' | 'sfx' = 'ambient'
  ) {
    const ctx = this.ctx;
    const sample = this.foley.get(name);
    const targetBus = bus === 'ambient' ? this.ambientBus : this.sfxBus;
    if (!ctx || !sample || !targetBus) return;
    let layer = this.foleyLoops.get(name);
    if (!layer) {
      if (volume < 0.002) return;
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      const panner = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
      src.buffer = sample.buffer;
      src.loop = true;
      src.loopStart = sample.head;
      src.loopEnd = sample.end;
      src.playbackRate.value = clip(rate, 0.4, 2.4);
      gain.gain.value = 0;
      if (panner) {
        panner.pan.value = clip(pan, -0.9, 0.9);
        src.connect(panner).connect(gain).connect(targetBus);
      } else {
        src.connect(gain).connect(targetBus);
      }
      src.start(0, sample.head);
      layer = { src, gain, pan: panner };
      this.foleyLoops.set(name, layer);
    }
    const t = ctx.currentTime;
    layer.gain.gain.setTargetAtTime(Math.max(0, volume), t, volume > 0.01 ? 0.12 : 0.09);
    layer.src.playbackRate.setTargetAtTime(clip(rate, 0.4, 2.4), t, 0.06);
    if (layer.pan) layer.pan.pan.setTargetAtTime(clip(pan, -0.9, 0.9), t, 0.08);
  }

  private playFoleyOnce(name: string, volume = 0.35, rate = 1, pan = 0, lowpassHz?: number): boolean {
    const ctx = this.ctx;
    const sample = this.foley.get(name);
    const targetBus = this.sfxBus;
    if (!ctx || ctx.state !== 'running' || !sample || !targetBus || this.muted || !this.sfxEnabled) return false;
    if (this.onceCount >= 18) return false;
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    src.buffer = sample.buffer;
    src.playbackRate.value = clip(rate, 0.45, 2.4);
    gain.gain.value = volume;
    let tail: AudioNode = src;
    if (lowpassHz && lowpassHz > 0) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = lowpassHz;
      lp.Q.value = 0.55;
      tail.connect(lp);
      tail = lp;
    }
    tail.connect(gain);
    if (pan && typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.value = clip(pan, -0.9, 0.9);
      gain.connect(p).connect(targetBus);
    } else {
      gain.connect(targetBus);
    }
    this.onceCount++;
    src.onended = () => {
      this.onceCount = Math.max(0, this.onceCount - 1);
    };
    const dur = Math.max(0.05, sample.end - sample.head);
    src.start(ctx.currentTime, sample.head, dur);
    return true;
  }

  private triggerBirdChirpBurst(simT: number, panValue: number) {
    const ctx = this.ctx;
    const birdsBusIn = this.birdsGainNode;
    if (!ctx || ctx.state !== 'running' || !birdsBusIn) return false;
    const buf = this.buffers.get('birds');
    if (!buf || buf.duration < 0.8) return false;

    const dur = Math.min(buf.duration - 0.15, 2.6 + Math.random() * 2.2);
    const maxOffset = Math.max(0.05, buf.duration - dur - 0.12);
    const offset = 0.06 + Math.random() * maxOffset;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = 0.94 + Math.random() * 0.12;

    const fadeGain = ctx.createGain();
    const t = ctx.currentTime;
    const fadeEdge = Math.min(0.65, dur * 0.32);
    fadeGain.gain.setValueAtTime(0.0001, t);
    fadeGain.gain.linearRampToValueAtTime(1.0, t + fadeEdge);
    fadeGain.gain.setValueAtTime(1.0, t + Math.max(fadeEdge, dur - fadeEdge));
    fadeGain.gain.linearRampToValueAtTime(0.0001, t + dur);

    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.78, Math.min(0.78, panValue));
      src.connect(fadeGain).connect(panner).connect(birdsBusIn);
    } else {
      src.connect(fadeGain).connect(birdsBusIn);
    }

    src.start(t, offset, dur + 0.05);
    this.birdBurstStart = simT;
    this.birdBurstUntil = simT + dur;
    return true;
  }

  private preloadBuffers(ctx: AudioContext) {
    if (this.loadStarted) return;
    this.loadStarted = true;

    const entries = Object.entries(TRACK_URLS) as Array<[TrackId, string]>;
    entries.forEach(([id, url]) => {
      fetch(url)
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.arrayBuffer();
        })
        .then((ab) => ctx.decodeAudioData(ab))
        .then((decoded) => {
          if (!this.ctx) return;
          this.buffers.set(id, decoded);
          if (id === 'wind' && this.windFilter) this.startLoopTrack(ctx, 'wind', this.windFilter);
          else if (id === 'water' && this.waterGainNode) this.startLoopTrack(ctx, 'water', this.waterGainNode);
          else if (id === 'crickets' && this.cricketGainNode) this.startLoopTrack(ctx, 'crickets', this.cricketGainNode);
        })
        .catch(() => {});
    });

    // Decode offline sampled foley bank (`foley.json` from mediastorm-campus)
    fetch(FOLEY_BANK_URL)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<Record<string, [number, string]>>;
      })
      .then((bank) => {
        const keys = Object.keys(bank);
        keys.forEach((name) => {
          const [length, b64] = bank[name];
          ctx
            .decodeAudioData(unpackBase64(b64))
            .then((buffer) => {
              if (!this.ctx) return;
              const excess = Math.max(0, buffer.duration - length);
              const head = excess > 0.016 ? Math.min(excess, 0.04604) : 0;
              this.foley.set(name, {
                buffer,
                head,
                end: Math.min(buffer.duration, length + head),
              });
            })
            .catch(() => {});
        });
      })
      .catch(() => {});
  }

  public prewarm() {
    if (this.ctx) return;
    this.ensureGraph();
  }

  public unlock() {
    const ctx = this.ensureGraph();
    if (!ctx) return;
    if (this.paused) {
      this.unlocked = true;
      return;
    }
    if (ctx.state !== 'running' && ctx.state !== 'closed') {
      ctx.resume().then(
        () => {
          this.unlocked = true;
          if (this.paused && this.ctx) {
            const now = this.ctx.currentTime;
            this.masterGainNode?.gain.cancelScheduledValues(now);
            this.masterGainNode?.gain.setValueAtTime(0, now);
            void this.ctx.suspend().catch(() => {});
          }
        },
        () => {}
      );
    } else if (ctx.state === 'running') {
      this.unlocked = true;
    }
  }

  public suspendForPause() {
    this.paused = true;
    if (!this.ctx) return;
    // Hard-mute master gain immediately so mobile/desktop never leaks sound while suspend() settles
    if (this.masterGainNode) {
      const now = this.ctx.currentTime;
      this.masterGainNode.gain.cancelScheduledValues(now);
      this.masterGainNode.gain.setValueAtTime(0, now);
    }
    if (this.ctx.state !== 'suspended' && this.ctx.state !== 'closed') {
      void this.ctx.suspend().catch(() => {});
    }
  }

  public resumeFromPause() {
    this.paused = false;
    if (!this.ctx) return;
    if (this.masterGainNode) {
      const now = this.ctx.currentTime;
      this.masterGainNode.gain.cancelScheduledValues(now);
      this.masterGainNode.gain.setTargetAtTime(this.masterScale(), now, 0.04);
    }
    if (!this.muted && this.unlocked && this.ctx.state !== 'running' && this.ctx.state !== 'closed') {
      void this.ctx.resume().catch(() => {});
    }
  }

  public setMuted(m: boolean) {
    this.muted = m;
    if (!m && !this.paused) this.unlock();
    if (this.masterGainNode && this.ctx) {
      this.masterGainNode.gain.setTargetAtTime(this.masterScale(), this.ctx.currentTime, 0.05);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setAmbientEnabled(enabled: boolean) {
    this.ambientEnabled = enabled;
    if (enabled && !this.muted) this.unlock();
  }

  public isAmbientEnabled(): boolean {
    return this.ambientEnabled;
  }

  public setSfxEnabled(enabled: boolean) {
    this.sfxEnabled = enabled;
    if (enabled && !this.muted) this.unlock();
  }

  public isSfxEnabled(): boolean {
    return this.sfxEnabled;
  }

  public setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.volume > 0.01) this.unlock();
    if (this.masterGainNode && this.ctx) {
      this.masterGainNode.gain.setTargetAtTime(this.masterScale(), this.ctx.currentTime, 0.05);
    }
  }

  public getVolume(): number {
    return this.volume;
  }

  public playUiClick() {
    if (this.muted || !this.sfxEnabled) return;
    if (!this.ctx) {
      window.setTimeout(() => this.unlock(), 0);
      return;
    }
    if (this.playFoleyOnce('button', 0.24, 1.12 + Math.random() * 0.08)) return;
    if (this.ctx.state !== 'running' || !this.sfxBus) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(190, now + 0.018);
    g.gain.setValueAtTime(0.06, now);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 0.022);
    osc.connect(g).connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.024);
  }

  public playSwitchTone() {
    if (this.muted || !this.sfxEnabled) return;
    if (!this.ctx) {
      this.unlock();
      return;
    }
    if (!this.playFoleyOnce('light', 0.26, 1.0)) {
      this.playUiClick();
    }
  }

  public playCarHorn() {
    if (this.muted || !this.sfxEnabled) return;
    if (!this.ctx) {
      this.unlock();
      return;
    }
    this.playFoleyOnce('horn', 0.34, 1.04);
  }

  public playActionImpact(kind: 'shoot' | 'kick' | 'sit') {
    if (this.muted || !this.sfxEnabled) return;
    const ctx = this.ctx;
    if (!ctx) {
      this.unlock();
      return;
    }
    if (kind === 'sit') {
      this.playFoleyOnce('lock', 0.24, 0.92);
      return;
    }
    if (kind === 'kick') {
      this.playFoleyOnce('bump', 0.38, 1.28);
      return;
    }
    // Crisp basketball bounce / release whoosh
    this.playFoleyOnce('bump', 0.26, 1.52);
  }

  public playBikeBell() {
    if (this.muted || !this.sfxEnabled) return;
    const ctx = this.ctx;
    if (!ctx) {
      this.unlock();
      return;
    }
    if (ctx.state !== 'running' || !this.sfxBus) return;
    const now = ctx.currentTime;
    for (const off of [0, 0.14]) {
      for (const freq of [1760, 2640]) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + off);
        g.gain.setValueAtTime(freq === 1760 ? 0.11 : 0.055, now + off);
        g.gain.exponentialRampToValueAtTime(0.0008, now + off + 0.28);
        osc.connect(g).connect(this.sfxBus);
        osc.start(now + off);
        osc.stop(now + off + 0.30);
      }
    }
  }

  public playCatMeow() {
    if (this.muted || !this.sfxEnabled) return;
    const ctx = this.ctx;
    if (!ctx) {
      this.unlock();
      return;
    }
    if (ctx.state !== 'running' || !this.sfxBus) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    const base = 620 + Math.random() * 140;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.48, now + 0.08);
    osc.frequency.exponentialRampToValueAtTime(base * 0.86, now + 0.28);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.11, now + 0.04);
    g.gain.exponentialRampToValueAtTime(0.0006, now + 0.30);
    osc.connect(g).connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.32);

    const purr = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoG = ctx.createGain();
    const pg = ctx.createGain();
    purr.type = 'sine';
    purr.frequency.setValueAtTime(115, now + 0.14);
    lfo.frequency.setValueAtTime(24, now + 0.14);
    lfoG.gain.value = 0.018;
    pg.gain.setValueAtTime(0.0001, now + 0.14);
    pg.gain.linearRampToValueAtTime(0.042, now + 0.24);
    pg.gain.exponentialRampToValueAtTime(0.0005, now + 0.62);
    lfo.connect(lfoG).connect(pg.gain);
    purr.connect(pg).connect(this.sfxBus);
    lfo.start(now + 0.14);
    purr.start(now + 0.14);
    lfo.stop(now + 0.64);
    purr.stop(now + 0.64);
  }

  public playScoreChime() {
    if (this.muted || !this.sfxEnabled) return;
    const ctx = this.ctx;
    if (!ctx) {
      this.unlock();
      return;
    }
    if (ctx.state !== 'running' || !this.sfxBus) return;
    const bus = this.sfxBus;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      const st = now + i * 0.075;
      osc.frequency.setValueAtTime(f, st);
      g.gain.setValueAtTime(0.11, st);
      g.gain.exponentialRampToValueAtTime(0.0008, st + 0.28);
      osc.connect(g).connect(bus);
      osc.start(st);
      osc.stop(st + 0.30);
    });
  }

  private playFootstep(surface: 'stone' | 'grass', speedScale = 1, isSnow = false) {
    this.stepCount++;
    this.lastSurface = surface;
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.sfxBus || this.muted || !this.sfxEnabled) return;

    const now = ctx.currentTime;
    // Cadence guard prevents harsh machine-gun tapping during fast sprint
    if (now - this.lastStepTime < 0.22) return;
    this.lastStepTime = now;

    this.stepSide = 1 - this.stepSide;
    const pan = this.stepSide === 0 ? -0.09 : 0.09;
    const spdGain = clip(speedScale, 0.72, 1.06);

    const variant = this.stepCount % 4;
    const heelName = `heel${variant}`;
    const hasHeel = this.foley.has(heelName);
    const sideShift = this.stepSide === 0 ? 0.96 : 1.04;

    if (surface === 'stone') {
      // Softened rubber-sole sneaker impact: lowpass strips hollow wooden click & sharp heel treble
      if (hasHeel) {
        const baseVol = [0.11, 0.09, 0.105, 0.095][variant];
        const rate = (isSnow ? 0.72 : 0.76) + 0.04 * spdGain + (Math.random() - 0.5) * 0.04;
        this.playFoleyOnce(heelName, baseVol * spdGain * (isSnow ? 0.65 : 1.0), rate, pan, isSnow ? 720 : 880);
      }
      if (!this.stepNoiseBuf) return;
      if (isSnow) {
        const crunchSrc = ctx.createBufferSource();
        crunchSrc.buffer = this.stepNoiseBuf;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1550 * sideShift * (0.9 + Math.random() * 0.2);
        bp.Q.value = 1.0;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.075 * spdGain, now + 0.014);
        g.gain.exponentialRampToValueAtTime(0.0005, now + 0.11);
        crunchSrc.connect(bp).connect(g).connect(this.sfxBus);
        crunchSrc.start(now, Math.random() * 0.08, 0.12);
        return;
      }
      // Warm cushioned sneaker sole thump + subtle grit scuff
      const thudSrc = ctx.createBufferSource();
      thudSrc.buffer = this.stepNoiseBuf;
      const thudFilter = ctx.createBiquadFilter();
      thudFilter.type = 'lowpass';
      thudFilter.frequency.value = 240 * sideShift;
      const thudGain = ctx.createGain();
      thudGain.gain.setValueAtTime(0.0001, now);
      thudGain.gain.linearRampToValueAtTime(0.055 * spdGain, now + 0.008);
      thudGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.062);
      thudSrc.connect(thudFilter).connect(thudGain).connect(this.sfxBus);
      thudSrc.start(now, Math.random() * 0.08, 0.075);

      const scuffSrc = ctx.createBufferSource();
      scuffSrc.buffer = this.stepNoiseBuf;
      const scuffFilter = ctx.createBiquadFilter();
      scuffFilter.type = 'bandpass';
      scuffFilter.frequency.value = 1650 * sideShift;
      scuffFilter.Q.value = 0.8;
      const scuffGain = ctx.createGain();
      scuffGain.gain.setValueAtTime(0.0001, now);
      scuffGain.gain.linearRampToValueAtTime(0.018 * spdGain, now + 0.01);
      scuffGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.046);
      scuffSrc.connect(scuffFilter).connect(scuffGain).connect(this.sfxBus);
      scuffSrc.start(now, Math.random() * 0.08, 0.06);
      return;
    }

    if (!this.stepNoiseBuf) return;
    // Soft earth thump + lowpass heel + light grass blade brush (~75% previous gain)
    if (hasHeel) {
      this.playFoleyOnce(heelName, 0.06 * spdGain, 0.72 + 0.04 * spdGain, pan, 650);
    }
    const earthSrc = ctx.createBufferSource();
    earthSrc.buffer = this.stepNoiseBuf;
    const earthFilter = ctx.createBiquadFilter();
    earthFilter.type = 'lowpass';
    earthFilter.frequency.value = 230 * sideShift;
    const earthGain = ctx.createGain();
    earthGain.gain.setValueAtTime(0.0001, now);
    earthGain.gain.linearRampToValueAtTime(0.088 * spdGain, now + 0.012);
    earthGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.095);
    earthSrc.connect(earthFilter).connect(earthGain).connect(this.sfxBus);
    earthSrc.start(now, Math.random() * 0.08, 0.105);

    const brushSrc = ctx.createBufferSource();
    brushSrc.buffer = this.stepNoiseBuf;
    const brushFilter = ctx.createBiquadFilter();
    brushFilter.type = 'bandpass';
    brushFilter.frequency.value = 2400 * sideShift * (0.92 + Math.random() * 0.16);
    brushFilter.Q.value = 0.85;
    const brushGain = ctx.createGain();
    brushGain.gain.setValueAtTime(0.0001, now);
    brushGain.gain.linearRampToValueAtTime(0.05 * spdGain, now + 0.015);
    brushGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.12);
    brushSrc.connect(brushFilter).connect(brushGain).connect(this.sfxBus);
    brushSrc.start(now, Math.random() * 0.08, 0.135);
  }

  public update(inp: AudioFrameInput) {
    const dt = Math.max(0.001, inp.dt);
    let minEdgeDist = 999;
    for (let i = 0; i < WATER_POINTS.length; i++) {
      const [wx, wz, r] = WATER_POINTS[i];
      const d = Math.max(0, Math.hypot(inp.camX - wx, inp.camZ - wz) - r);
      if (d < minEdgeDist) minEdgeDist = d;
    }
    this.curWaterDist = +minEdgeDist.toFixed(1);

    let minBirdDist = 999;
    let nearestBx = inp.camX;
    let nearestBz = inp.camZ;
    for (let i = 0; i < BIRD_ZONES.length; i++) {
      const [bx, bz, r] = BIRD_ZONES[i];
      const d = Math.max(0, Math.hypot(inp.camX - bx, inp.camZ - bz) - r);
      if (d < minBirdDist) {
        minBirdDist = d;
        nearestBx = bx;
        nearestBz = bz;
      }
    }
    this.curBirdDist = +minBirdDist.toFixed(1);

    const cabinDamp = inp.mode === 'drive' ? 0.44 : 1.0;
    const isSandstorm = inp.weather === 'sandstorm';
    const isSnow = inp.weather === 'snow';
    const altRatio = clip((inp.camY - 22) / 150);

    // 1. Wind & weather bed (balanced so desert gale / winter wind feel immersive without clipping)
    const gustWave = isSandstorm ? 0.86 + 0.24 * Math.sin(inp.simT * 0.85) * Math.cos(inp.simT * 0.37) : 1.0;
    const speedBoost = inp.mode === 'drive' ? Math.min(0.14, Math.abs(inp.carSpeed) * 0.0045) : 0;
    const baseWind = isSandstorm ? 0.56 * gustWave : isSnow ? 0.19 : 0.055;
    const targetWind = this.ambientEnabled ? (baseWind + altRatio * 0.20) * cabinDamp + speedBoost : 0;

    // 2. Real foley foliage leaves & subtle open campus air bed (paired smoothly with wind)
    const nearTrees = Math.max(0.22, 1 - minBirdDist / 110);
    const leavesLowAlt = Math.max(0, 1 - Math.max(0, inp.camY - 26) / 60);
    const targetLeaves =
      this.ambientEnabled && !isSandstorm
        ? (isSnow ? 0.05 : 0.16) * nearTrees * leavesLowAlt * cabinDamp
        : 0;
    const targetCityAir =
      this.ambientEnabled ? (0.065 + altRatio * 0.065) * (isSandstorm ? 0.45 : 1.0) * cabinDamp : 0;

    // 3. Spatial lake/fountain water ambience (existing water.sfx + subtle foley.water sheen)
    const waterAltFade = Math.max(0, 1 - Math.max(0, inp.camY - 20) / 38);
    const fountainBoost = inp.fountainOn && Math.hypot(inp.camX - 285, inp.camZ - 170) < 92 ? 0.20 : 0;
    const targetWater = this.ambientEnabled
      ? (Math.max(0, 1 - minEdgeDist / 65) * 0.46 * waterAltFade + fountainBoost * waterAltFade) * cabinDamp
      : 0;

    // 4. Spatially gated intermittent birds (clear/mild daytime near green zones)
    const inBirdHabitat =
      this.ambientEnabled && !isSandstorm && !isSnow && minBirdDist <= 58 && inp.camY < 38 && inp.nightF < 0.35;
    if (inBirdHabitat) {
      if (!this.wasInBirdZone) {
        this.wasInBirdZone = true;
        this.nextBirdTimer = 1.1 + Math.random() * 1.5;
      }
      if (inp.simT > this.birdBurstUntil) {
        this.nextBirdTimer -= dt;
        if (this.nextBirdTimer <= 0) {
          const dx = nearestBx - inp.camX;
          const dz = nearestBz - inp.camZ;
          const dist = Math.hypot(dx, dz) || 1;
          const yaw = inp.camYaw ?? 0;
          const rightDot = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / dist;
          this.triggerBirdChirpBurst(inp.simT, rightDot * 0.72);
          this.nextBirdTimer = 7.5 + Math.random() * 12.0;
        }
      }
    } else {
      this.wasInBirdZone = false;
    }

    const birdEnvDist = Math.max(0, 1 - minBirdDist / 58);
    const birdHeightFade = Math.max(0, 1 - Math.max(0, inp.camY - 14) / 24);
    const burstEnv = inp.simT >= this.birdBurstStart && inp.simT <= this.birdBurstUntil ? 1 : 0;
    const targetBirds = inBirdHabitat ? birdEnvDist * birdHeightFade * cabinDamp * 0.36 * (burstEnv || 0.08) : 0;

    // 5. Night crickets near green/lake zones (silent in winter snow & sandstorm)
    const cricketDistFade = Math.max(0, 1 - minBirdDist / 52);
    const cricketHeightFade = Math.max(0, 1 - Math.max(0, inp.camY - 12) / 24);
    const targetCricket =
      this.ambientEnabled && !isSandstorm && !isSnow && minBirdDist <= 52 && inp.camY < 36
        ? Math.max(0, (inp.nightF - 0.36) / 0.64) * cricketDistFade * cricketHeightFade * cabinDamp * 0.22
        : 0;

    // 6. Vehicle engine + asphalt road + braking friction + gear shift
    const absCarSpd = inp.mode === 'drive' ? Math.abs(inp.carSpeed) : 0;
    const decel = inp.mode === 'drive' ? (Math.abs(this.prevCarSpeed) - absCarSpd) / dt : 0;
    this.prevCarSpeed = inp.carSpeed;
    const boostActive = Boolean(inp.mode === 'drive' && inp.carBoost && absCarSpd > 2.2);
    const targetCar =
      this.sfxEnabled && inp.mode === 'drive'
        ? 0.22 + Math.min(0.36, absCarSpd * 0.014) + (boostActive ? 0.10 : 0) + (decel > 6.5 ? 0.08 : 0)
        : 0;

    this.curWind = +targetWind.toFixed(3);
    this.curWater = +targetWater.toFixed(3);
    this.curBirds = +(inBirdHabitat ? targetBirds : 0).toFixed(3);
    this.curCricket = +targetCricket.toFixed(3);
    this.curCar = +targetCar.toFixed(3);

    // Jump landing tactile thud (`bump`)
    if (this.sfxEnabled && (inp.mode === 'fps' || inp.mode === 'third')) {
      if (!this.prevOnGround && inp.onGround) {
        this.playFoleyOnce('bump', 0.22, 1.38);
      }
      this.prevOnGround = inp.onGround;
    } else {
      this.prevOnGround = true;
    }

    // Synchronize footsteps on gait phase zero-crossings
    if (this.sfxEnabled && (inp.mode === 'fps' || inp.mode === 'third') && inp.onGround && inp.gaitSpd > 0.45) {
      const s = Math.sin(inp.gaitPhase);
      const minInterval = inp.gaitSpd > 6.0 ? 0.22 : 0.29;
      if (
        ((this.lastSinPhase < 0 && s >= 0) || (this.lastSinPhase > 0 && s <= 0)) &&
        inp.simT - this.lastStepTime >= minInterval
      ) {
        this.lastStepTime = inp.simT;
        const surf: 'stone' | 'grass' = isStoneSurface(inp.playerX, inp.playerZ) ? 'stone' : 'grass';
        const spdScale = Math.min(1.22, 0.80 + inp.gaitSpd * 0.045);
        this.playFootstep(surf, spdScale, isSnow);
      }
      this.lastSinPhase = s;
    } else {
      this.lastSinPhase = 0;
    }

    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    this.unlocked = true;
    const t = ctx.currentTime;

    // Gentle acoustic shade (warmer inside car cabin, open crisp outdoors)
    if (this.acousticFilter) {
      const targetCutoff = inp.mode === 'drive' ? 6800 : isSandstorm ? 9200 : 16500;
      this.acousticFilter.frequency.setTargetAtTime(targetCutoff, t, 0.16);
    }

    if (this.windGainNode && this.windFilter) {
      this.windGainNode.gain.setTargetAtTime(targetWind, t, 0.22);
      const wFreq = isSandstorm
        ? 480 + 260 * Math.sin(inp.simT * 0.72) + altRatio * 340
        : isSnow
          ? 640 + altRatio * 720
          : 780 + altRatio * 1350;
      this.windFilter.frequency.setTargetAtTime(Math.max(240, wFreq), t, 0.25);
    }
    if (this.waterGainNode) {
      this.waterGainNode.gain.setTargetAtTime(targetWater, t, 0.22);
    }
    if (this.birdsGainNode) {
      const busGain = inBirdHabitat ? birdEnvDist * birdHeightFade * cabinDamp * 0.38 : 0;
      this.birdsGainNode.gain.setTargetAtTime(busGain, t, 0.28);
    }
    if (this.cricketGainNode) {
      this.cricketGainNode.gain.setTargetAtTime(targetCricket, t, 0.32);
    }

    // Real foley ambient layers
    this.updateFoleyLoop('leaves', targetLeaves, isSnow ? 0.88 : 1.0, 0, 'ambient');
    this.updateFoleyLoop('city', targetCityAir, 0.94 + altRatio * 0.06, 0, 'ambient');
    this.updateFoleyLoop('water', targetWater * 0.35, 0.98, 0, 'ambient');
    // Subtle winter sleet / crisp snow air texture
    this.updateFoleyLoop('rain', this.ambientEnabled && isSnow ? 0.055 * cabinDamp : 0, 0.78, 0, 'ambient');

    // Real multi-layer sampled driving audio (from `mediastorm-campus/game/location-sound.js`)
    const hasRealCarFoley = this.foley.has('idle') && this.foley.has('rev') && this.foley.has('road');
    if (hasRealCarFoley) {
      if (this.carGainNode) this.carGainNode.gain.setTargetAtTime(0, t, 0.12);
      if (this.sfxEnabled && inp.mode === 'drive') {
        const roadNorm = rise(absCarSpd, 0.35, 28.0);
        let gear = 1;
        let rpm = 0.12;
        if (absCarSpd < 7.0) {
          gear = 1;
          rpm = 0.12 + 0.65 * (absCarSpd / 7.0);
        } else if (absCarSpd < 15.0) {
          gear = 2;
          rpm = 0.36 + 0.56 * ((absCarSpd - 7.0) / 8.0);
        } else {
          gear = 3;
          rpm = 0.48 + 0.50 * Math.min(1, (absCarSpd - 15.0) / 14.0);
        }
        if (boostActive) rpm = Math.min(1.0, rpm + 0.16);

        if (gear !== this.prevGear && gear > 1 && absCarSpd > 6.5) {
          this.playFoleyOnce('change', 0.16, 1.28, 0.08);
        }
        this.prevGear = gear;

        const freq = 54.2 + 210 * clip(rpm - 0.10);
        const factor = rise(freq, 65, 138);
        const load = 0.74 + 0.34 * (boostActive ? 1.0 : roadNorm);

        this.updateFoleyLoop('idle', Math.sqrt(1 - factor) * 0.32, clip(freq / 54, 0.88, 2.2), -0.04, 'sfx');
        this.updateFoleyLoop('rev', Math.sqrt(factor) * load * 0.44, clip(freq / 192, 0.44, 1.42), -0.04, 'sfx');
        this.updateFoleyLoop('road', (0.10 + 0.28 * roadNorm) * rise(absCarSpd, 0.2, 4.2), 0.80 + 0.40 * roadNorm, 0, 'sfx');
        const brakeAmt = rise(absCarSpd, 4.0, 22.0) * rise(decel, 5.5, 16.0);
        this.updateFoleyLoop('friction', brakeAmt * 0.28, 0.86 + roadNorm * 0.28, 0, 'sfx');
      } else {
        this.prevGear = 1;
        this.updateFoleyLoop('idle', 0, 1, 0, 'sfx');
        this.updateFoleyLoop('rev', 0, 1, 0, 'sfx');
        this.updateFoleyLoop('road', 0, 1, 0, 'sfx');
        this.updateFoleyLoop('friction', 0, 1, 0, 'sfx');
      }
    } else if (this.carGainNode && this.carFilter) {
      let rpm = 0.08;
      if (absCarSpd < 7.0) rpm = 0.10 + 0.62 * (absCarSpd / 7.0);
      else if (absCarSpd < 15.0) rpm = 0.36 + 0.54 * ((absCarSpd - 7.0) / 8.0);
      else rpm = 0.46 + 0.52 * Math.min(1, (absCarSpd - 15.0) / 14.0);
      if (boostActive) rpm = Math.min(1.0, rpm + 0.14);

      const baseHz = 46 + rpm * 66;
      this.carGainNode.gain.setTargetAtTime(targetCar, t, 0.12);
      if (this.carOsc1) this.carOsc1.frequency.setTargetAtTime(baseHz, t, 0.14);
      if (this.carOsc2) this.carOsc2.frequency.setTargetAtTime(baseHz * 2.0, t, 0.14);
      this.carFilter.frequency.setTargetAtTime(195 + rpm * 340 + (boostActive ? 110 : 0), t, 0.12);
      if (this.carEngineGain) {
        this.carEngineGain.gain.setTargetAtTime(0.36 + rpm * 0.26 + (boostActive ? 0.09 : 0), t, 0.12);
      }
      if (this.carTireGain && this.carTireFilter) {
        const tireLevel = inp.mode === 'drive' && this.sfxEnabled ? Math.min(0.34, absCarSpd * 0.015) : 0;
        this.carTireGain.gain.setTargetAtTime(tireLevel, t, 0.14);
        this.carTireFilter.frequency.setTargetAtTime(150 + Math.min(270, absCarSpd * 11), t, 0.14);
      }
      if (this.carTurboGain && this.carTurboFilter) {
        const turboLevel = inp.mode === 'drive' && this.sfxEnabled && boostActive ? 0.22 : 0;
        this.carTurboGain.gain.setTargetAtTime(turboLevel, t, 0.18);
        this.carTurboFilter.frequency.setTargetAtTime(520 + Math.min(680, absCarSpd * 26), t, 0.16);
      }
    }
  }

  public state(): AudioEngineState {
    return {
      muted: this.muted,
      ambientEnabled: this.ambientEnabled,
      sfxEnabled: this.sfxEnabled,
      volume: +this.volume.toFixed(2),
      unlocked: this.unlocked,
      ctxState: this.ctx ? this.ctx.state : 'uninitialized',
      buffersLoaded: this.buffers.size,
      loadedTracks: Array.from(this.buffers.keys()),
      foleyLoaded: this.foley.size,
      windGain: this.curWind,
      waterGain: this.curWater,
      birdsGain: this.curBirds,
      cricketGain: this.curCricket,
      carGain: this.curCar,
      stepCount: this.stepCount,
      lastSurface: this.lastSurface,
      nearestWaterDist: this.curWaterDist,
      nearestBirdZoneDist: this.curBirdDist,
      birdBurstActive: this.birdBurstUntil >= this.birdBurstStart && this.curBirds > 0,
    };
  }

  public dispose() {
    this.foleyLoops.forEach((l) => {
      try {
        l.src.stop();
      } catch {}
    });
    this.foleyLoops.clear();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
