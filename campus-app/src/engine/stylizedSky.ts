import * as THREE from 'three';
import type { QualityConfig, WeatherMode } from '../world/types';
import { canvasTex } from './stylizedTextures';
import { normalizeHour, shortestHourDelta, stepHourDamp } from './timeMath';

export function yieldToMain(): Promise<void> {
  const win = typeof window !== 'undefined'
    ? (window as unknown as { scheduler?: { yield?: () => Promise<void> } })
    : undefined;
  if (win?.scheduler && typeof win.scheduler.yield === 'function') {
    return win.scheduler.yield();
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

interface SkyKeyframe {
  hour: number;
  zenith: THREE.Color;
  horizon: THREE.Color;
  fog: THREE.Color;
  sunCol: THREE.Color;
  sunInt: number;
  hemiSky: THREE.Color;
  hemiGnd: THREE.Color;
  hemiInt: number;
  cloudTint: THREE.Color;
  nightF: number;
}

const KEYFRAMES: SkyKeyframe[] = [
  {
    hour: 0,
    zenith: new THREE.Color('#050c1e'),
    horizon: new THREE.Color('#14284c'),
    fog: new THREE.Color('#102140'),
    sunCol: new THREE.Color('#98beff'),
    sunInt: 0.85,
    hemiSky: new THREE.Color('#35568c'),
    hemiGnd: new THREE.Color('#151d2c'),
    hemiInt: 0.30,
    cloudTint: new THREE.Color('#25395b'),
    nightF: 1,
  },
  {
    hour: 5.5,
    zenith: new THREE.Color('#121d44'),
    horizon: new THREE.Color('#5c4b7c'),
    fog: new THREE.Color('#483f6c'),
    sunCol: new THREE.Color('#ffb082'),
    sunInt: 0.85,
    hemiSky: new THREE.Color('#5d629c'),
    hemiGnd: new THREE.Color('#252236'),
    hemiInt: 0.38,
    cloudTint: new THREE.Color('#9a789d'),
    nightF: 0.78,
  },
  {
    hour: 7.2,
    zenith: new THREE.Color('#2160b4'),
    horizon: new THREE.Color('#efd7c2'),
    fog: new THREE.Color('#decbb9'),
    sunCol: new THREE.Color('#ffca88'),
    sunInt: 3.55,
    hemiSky: new THREE.Color('#7eb0e8'),
    hemiGnd: new THREE.Color('#645343'),
    hemiInt: 0.48,
    cloudTint: new THREE.Color('#ffe8cd'),
    nightF: 0.04,
  },
  {
    hour: 12.5,
    zenith: new THREE.Color('#144ca6'),
    horizon: new THREE.Color('#a4d2ee'),
    fog: new THREE.Color('#aed4ec'),
    sunCol: new THREE.Color('#fff3de'),
    sunInt: 3.75,
    hemiSky: new THREE.Color('#6aa4e8'),
    hemiGnd: new THREE.Color('#595043'),
    hemiInt: 0.46,
    cloudTint: new THREE.Color('#fcfdfe'),
    nightF: 0,
  },
  {
    hour: 17.5,
    zenith: new THREE.Color('#213b72'),
    horizon: new THREE.Color('#e8a472'),
    fog: new THREE.Color('#b89b90'),
    sunCol: new THREE.Color('#ffb876'),
    sunInt: 3.45,
    hemiSky: new THREE.Color('#5678b8'),
    hemiGnd: new THREE.Color('#38313c'),
    hemiInt: 0.40,
    cloudTint: new THREE.Color('#f6d4b4'),
    nightF: 0.14,
  },
  {
    hour: 18.4,
    zenith: new THREE.Color('#19285c'),
    horizon: new THREE.Color('#d17d7c'),
    fog: new THREE.Color('#866b80'),
    sunCol: new THREE.Color('#f2906b'),
    sunInt: 2.35,
    hemiSky: new THREE.Color('#5869a6'),
    hemiGnd: new THREE.Color('#242032'),
    hemiInt: 0.36,
    cloudTint: new THREE.Color('#e2a19c'),
    nightF: 0.42,
  },
  {
    hour: 19.2,
    zenith: new THREE.Color('#111a4a'),
    horizon: new THREE.Color('#b8547d'),
    fog: new THREE.Color('#5e3d64'),
    sunCol: new THREE.Color('#ff7864'),
    sunInt: 1.05,
    hemiSky: new THREE.Color('#5b5894'),
    hemiGnd: new THREE.Color('#25203a'),
    hemiInt: 0.38,
    cloudTint: new THREE.Color('#b86c92'),
    nightF: 0.72,
  },
  {
    hour: 20.6,
    zenith: new THREE.Color('#050c1e'),
    horizon: new THREE.Color('#14284c'),
    fog: new THREE.Color('#102140'),
    sunCol: new THREE.Color('#98beff'),
    sunInt: 0.85,
    hemiSky: new THREE.Color('#35568c'),
    hemiGnd: new THREE.Color('#151d2c'),
    hemiInt: 0.30,
    cloudTint: new THREE.Color('#25395b'),
    nightF: 1,
  },
  {
    hour: 24,
    zenith: new THREE.Color('#050c1e'),
    horizon: new THREE.Color('#14284c'),
    fog: new THREE.Color('#102140'),
    sunCol: new THREE.Color('#98beff'),
    sunInt: 0.85,
    hemiSky: new THREE.Color('#35568c'),
    hemiGnd: new THREE.Color('#151d2c'),
    hemiInt: 0.30,
    cloudTint: new THREE.Color('#25395b'),
    nightF: 1,
  },
];

const SNOW_ZENITH = new THREE.Color('#70a6d8');
const SNOW_HORIZON = new THREE.Color('#e4effa');
const SNOW_FOG = new THREE.Color('#d8e8f5');
const SNOW_SUN = new THREE.Color('#f4f9ff');
const SNOW_HEMI_SKY = new THREE.Color('#cde3f8');
const SNOW_HEMI_GND = new THREE.Color('#8ea2b8');

const SAND_ZENITH = new THREE.Color('#7a532d');
const SAND_HORIZON = new THREE.Color('#c28a49');
const SAND_FOG = new THREE.Color('#b68044');
const SAND_SUN = new THREE.Color('#f0ae5e');
const SAND_HEMI_SKY = new THREE.Color('#bd8c52');
const SAND_HEMI_GND = new THREE.Color('#6f4f30');

export const WEATHER_PARTICLE_LAYER = 2;

export interface StylizedSkySystem {
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  hemiLight: THREE.HemisphereLight;
  fog: THREE.Fog;
  horizonColor: THREE.Color;
  zenithColor: THREE.Color;
  getHour: () => number;
  getNightFactor: () => number;
  getExposure: () => number;
  isAuto: () => boolean;
  setHour: (h: number, immediate?: boolean) => void;
  setAuto: (enabled: boolean) => void;
  setWeather: (weather: WeatherMode) => void;
  applyQuality: (cfg: QualityConfig) => void;
  invalidateEnvironment: () => void;
  update: (dt: number, elapsed: number, camPos: THREE.Vector3) => void;
  dispose: () => void;
}

function createSoftParticleTex(): THREE.CanvasTexture {
  return canvasTex(64, 64, (g) => {
    const gr = g.createRadialGradient(32, 32, 2, 32, 32, 30);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.45, 'rgba(255,255,255,0.65)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
  });
}

export function createStylizedSky(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  initialConfig: QualityConfig
): StylizedSkySystem {
  let hour = 7.2;
  let targetHour = 7.2;
  let autoCycle = false;
  let weather: WeatherMode = 'clear';
  let nightFactor = 0;
  let exposure = 1.12;
  let quality = initialConfig;

  const zenithColor = new THREE.Color('#1b6be0');
  const horizonColor = new THREE.Color('#a8e6ff');
  const fogColor = new THREE.Color('#b6e4fa');
  const sunColor = new THREE.Color('#fff9ed');
  const cloudTint = new THREE.Color('#ffffff');
  const sunDir = new THREE.Vector3(-0.5, 0.78, -0.35).normalize();
  const moonDir = new THREE.Vector3(0.45, 0.55, 0.55).normalize();

  const fog = new THREE.Fog(fogColor.getHex(), 860, 5600);
  scene.fog = fog;
  scene.background = horizonColor.clone();

  const hemiLight = new THREE.HemisphereLight(0x9ad7ff, 0x8094ad, 1.08);
  scene.add(hemiLight);

  // Physical Rayleigh + Mie atmospheric scattering sky dome + domain-warped FBM sunlit clouds + starry night
  const skyUniforms = {
    uZenith: { value: zenithColor.clone() },
    uHorizon: { value: horizonColor.clone() },
    uHorizonAway: { value: horizonColor.clone() },
    uSunDir: { value: sunDir.clone() },
    uMoonDir: { value: moonDir.clone() },
    uSunCol: { value: sunColor.clone() },
    uCloudTint: { value: cloudTint.clone() },
    uCloudCov: { value: 0.54 },
    uNight: { value: 0 },
    uTime: { value: 0 },
    uSnow: { value: 0 },
  };

  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    transparent: false,
    depthTest: true,
    depthWrite: false,
    depthFunc: THREE.LessEqualDepth,
    fog: false,
    toneMapped: true,
    uniforms: skyUniforms,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        // Remove view translation so sky always centers on camera; .xyww pins depth to 1.0 (far plane) for Early-Z culling
        mat4 rotView = mat4(mat3(viewMatrix));
        vec4 clipPos = projectionMatrix * rotView * vec4(position, 1.0);
        gl_Position = clipPos.xyww;
      }
    `,
    fragmentShader: `
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uHorizonAway;
      uniform vec3 uSunDir;
      uniform vec3 uMoonDir;
      uniform vec3 uSunCol;
      uniform vec3 uCloudTint;
      uniform float uCloudCov;
      uniform float uNight;
      uniform float uTime;
      uniform float uSnow;
      varying vec3 vDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float vNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float cloudFbm(vec2 p) {
        float v = 0.0;
        float a = 0.52;
        mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
        for (int i = 0; i < 4; i++) {
          v += a * vNoise(p);
          p = rot * p * 2.04 + vec2(11.3, 5.7);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vDir);
        vec3 sDir = normalize(uSunDir);
        float h = clamp(dir.y, 0.0, 1.0);
        float sunCos = max(dot(dir, sDir), 0.0);
        float sunVisibility = (1.0 - smoothstep(0.52, 0.92, uNight)) * (1.0 - uSnow * 0.74);

        // Physical air-mass optical depth & Rayleigh/Mie scattering blend
        float airMass = 1.0 / (max(dir.y, 0.015) + 0.14);
        vec3 rayleighScatter = exp(-vec3(0.24, 0.52, 1.0) * (0.28 * airMass));
        vec3 sDirFlat = normalize(vec3(sDir.x, 0.0, sDir.z) + vec3(0.0001, 0.0, 0.0));
        vec3 dFlat = normalize(vec3(dir.x, 0.0, dir.z) + vec3(0.0001, 0.0, 0.0));
        float sunSide = clamp(dot(dFlat, sDirFlat) * 0.5 + 0.5, 0.0, 1.0);
        vec3 horCol = mix(uHorizonAway, uHorizon, sunSide);
        float zenithT = pow(h, 0.48);
        vec3 col = mix(horCol, uZenith, zenithT);
        float dayness = (1.0 - uNight) * (1.0 - uSnow * 0.7);
        col += (1.0 - rayleighScatter) * mix(vec3(0.08, 0.10, 0.14), uSunCol * 0.22, sunSide) * pow(1.0 - h, 2.8) * dayness;

        // Height-attenuated crisp Xinjiang autumn aerial haze near horizon
        float hazeBand = exp(-max(dir.y, 0.0) * 14.0);
        col = mix(col, horCol * (1.0 + 0.08 * sunSide * dayness), hazeBand * 0.55);

        if (dir.y < 0.0) {
          vec3 groundBounce = mix(horCol * 0.72, uZenith * 0.45, 0.35 + 0.35 * uNight);
          col = mix(horCol, groundBounce, smoothstep(0.0, -0.45, dir.y));
        }

        // Henyey-Greenstein Mie forward solar scattering + balanced sun disc (crisp dawn & filmic dusk, zero East blow-out)
        float g = 0.80;
        float g2 = g * g;
        float miePhase = (1.0 - g2) / pow(max(1.0 + g2 - 2.0 * g * dot(dir, sDir), 0.022), 1.5);
        float lowSunBoost = 1.0 + smoothstep(0.28, 0.05, sDir.y) * 0.42;
        col += uSunCol * clamp(miePhase * 0.018 * lowSunBoost, 0.0, 0.72) * sunVisibility;
        col += uSunCol * pow(sunCos, 180.0) * (0.52 * lowSunBoost) * sunVisibility;
        float sunDisc = smoothstep(0.99925, 0.99968, sunCos);
        col = mix(col, uSunCol * 1.48, sunDisc * sunVisibility);

        // Domain-warped sunlit FBM cloud dome (crisp Xinjiang high-altitude autumn clouds, zero billboard pop)
        if (dir.y > 0.025 && uCloudCov > 0.02) {
          vec2 cUv = dir.xz / (dir.y + 0.22) * 1.35;
          vec2 wind = vec2(uTime * 0.0042, uTime * 0.0018);
          vec2 warp = vec2(cloudFbm(cUv * 0.85 + wind), cloudFbm(cUv * 0.85 - wind * 0.7 + vec2(4.2, 8.1)));
          float cDensity = cloudFbm(cUv * 1.15 + warp * 0.75 + wind * 1.4);
          float cDetail = cloudFbm(cUv * 2.8 - wind * 1.2 + warp * 0.4);
          float rawCloud = cDensity * 0.74 + cDetail * 0.26;
          float thresh = mix(0.72, 0.44, uCloudCov);
          float cAlpha = smoothstep(thresh, thresh + 0.24, rawCloud) * smoothstep(0.025, 0.20, dir.y) * (1.0 - uSnow * 0.55);
          float cLit = cloudFbm((cUv + sDir.xz * 0.14) * 1.15 + warp * 0.75 + wind * 1.4);
          float shadow = clamp(1.0 - (cLit - cDensity) * 2.6, 0.28, 1.0);
          float silver = pow(sunCos, 6.0) * 0.55 * sunVisibility;
          vec3 cloudShadowCol = mix(uZenith * 0.58 + uHorizon * 0.34, vec3(0.14, 0.20, 0.32), uNight);
          vec3 cloudBrightCol = uCloudTint * (0.94 + silver) + uSunCol * silver * 0.45;
          vec3 cloudCol = mix(cloudShadowCol, cloudBrightCol, shadow);
          col = mix(col, cloudCol, cAlpha * (0.82 - 0.48 * uNight));
        }

        // Restrained desert-sky night stars, subtle Milky Way band & moon
        if (uNight > 0.16 && dir.y > 0.02) {
          float nightMask = smoothstep(0.16, 0.72, uNight) * (1.0 - uSnow * 0.78);
          // Subtle diagonal Milky Way stardust band across the Xinjiang desert sky
          float mwDist = dot(dir, normalize(vec3(0.42, 0.34, -0.84)));
          float mwBand = exp(-mwDist * mwDist * 14.0) * smoothstep(0.05, 0.42, dir.y);
          float mwCloud = cloudFbm(dir.xz / (dir.y + 0.35) * 2.2 + vec2(3.1, -1.7));
          col += mix(vec3(0.11, 0.15, 0.28), vec3(0.24, 0.27, 0.42), mwCloud) * mwBand * 0.24 * nightMask;

          // Primary crisp hero stars (calm, restrained density)
          vec2 uv = dir.xz / (dir.y + 0.18) * 34.0;
          vec2 gv = fract(uv) - 0.5;
          vec2 id = floor(uv);
          float n = hash21(id);
          if (n > 0.948) {
            vec2 off = vec2(hash21(id + 3.1), hash21(id + 7.7)) - 0.5;
            float d = length(gv - off * 0.65);
            float twinkle = 0.62 + 0.38 * sin(uTime * (1.4 + n * 3.2) + n * 40.0);
            float star = smoothstep(0.082, 0.012, d) * twinkle * smoothstep(0.02, 0.20, dir.y);
            vec3 starCol = mix(vec3(0.84, 0.90, 1.0), vec3(1.0, 0.92, 0.78), fract(n * 31.7));
            col += starCol * star * 1.20 * nightMask;
          }
          // Subtle sparse background starfield
          vec2 uv2 = dir.xz / (dir.y + 0.22) * 76.0;
          vec2 gv2 = fract(uv2) - 0.5;
          float n2 = hash21(floor(uv2) + 19.3);
          if (n2 > (0.976 - mwBand * 0.025)) {
            float d2 = length(gv2);
            float s2 = smoothstep(0.12, 0.02, d2) * smoothstep(0.04, 0.28, dir.y);
            col += vec3(0.86, 0.92, 1.0) * s2 * (0.24 + 0.30 * mwBand) * nightMask;
          }

          float moonCos = max(dot(dir, normalize(uMoonDir)), 0.0);
          float moonHalo = pow(moonCos, 42.0) * 0.40;
          float moonOuter = pow(moonCos, 6.0) * 0.06;
          float moonDisc = smoothstep(0.9991, 0.99945, moonCos);
          col += vec3(0.76, 0.88, 1.0) * (moonHalo + moonOuter + moonDisc * 1.55) * uNight * (1.0 - uSnow * 0.8);
        }

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(5600, 32, 20), skyMat);
  skyDome.position.set(0, 0, 0);
  // Runs strictly after all opaque meshes (including renderOrder=1 lakebed/kit) and strictly before all transparent meshes
  skyDome.renderOrder = 10;
  skyDome.frustumCulled = false;
  scene.add(skyDome);

  // Dynamic PMREM environment map generator (lightweight gradient scene, quantized cache)
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new THREE.Scene();
  const envMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      uZenith: { value: zenithColor.clone() },
      uHorizon: { value: horizonColor.clone() },
      uSunDir: { value: sunDir.clone() },
      uSunCol: { value: sunColor.clone() },
      uNight: { value: 0 },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uSunDir;
      uniform vec3 uSunCol;
      uniform float uNight;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float up = clamp(d.y, -1.0, 1.0);
        vec3 dayBounce = mix(vec3(0.40, 0.37, 0.30), uSunCol * 0.44, 0.35);
        vec3 ground = mix(dayBounce, vec3(0.14, 0.19, 0.28), uNight);
        vec3 sky = mix(uHorizon, uZenith, pow(max(up, 0.0), 0.48));
        if (up > 0.04) {
          vec2 cuv = d.xz / (up + 0.24) * 1.4;
          float cloudBand = sin(cuv.x * 2.1 + sin(cuv.y * 1.7)) * cos(cuv.y * 1.9 - cuv.x * 0.8);
          float cMask = smoothstep(0.18, 0.75, cloudBand * 0.5 + 0.5) * smoothstep(0.04, 0.28, up) * (1.0 - uNight * 0.72);
          sky = mix(sky, mix(uHorizon * 1.08, vec3(1.0), 0.55) + uSunCol * 0.14, cMask * 0.38);
        }
        vec3 col = up >= 0.0 ? sky : mix(uHorizon * 0.78, ground, clamp(-up * 2.4, 0.0, 1.0));
        float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
        float sunVis = (1.0 - uNight * 0.92);
        float sunHalo = pow(sunDot, 16.0) * 1.65 * sunVis;
        float sunHotspot = pow(sunDot, 220.0) * 12.0 * sunVis;
        col += uSunCol * (sunHalo + sunHotspot);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const envMesh = new THREE.Mesh(new THREE.SphereGeometry(10, 16, 12), envMat);
  envScene.add(envMesh);

  type EnvBucket = 'dawn' | 'day' | 'sunset' | 'night';
  const ENV_BUCKET_HOURS: Record<EnvBucket, number> = { dawn: 7.2, day: 12.5, sunset: 18.0, night: 22.0 };
  const getEnvBucket = (h: number): EnvBucket => {
    const wrapped = ((h % 24) + 24) % 24;
    if (wrapped >= 5.5 && wrapped < 9.0) return 'dawn';
    if (wrapped >= 9.0 && wrapped < 16.5) return 'day';
    if (wrapped >= 16.5 && wrapped < 19.6) return 'sunset';
    return 'night';
  };
  const pmremCache = new Map<EnvBucket, THREE.WebGLRenderTarget>();
  let activeEnvBucket: EnvBucket | null = null;
  let disposed = false;

  const sampleEnvUniformsForHour = (sampleH: number) => {
    const h = ((sampleH % 24) + 24) % 24;
    let k0 = KEYFRAMES[0];
    let k1 = KEYFRAMES[KEYFRAMES.length - 1];
    for (let i = 0; i < KEYFRAMES.length - 1; i++) {
      if (h >= KEYFRAMES[i].hour && h <= KEYFRAMES[i + 1].hour) {
        k0 = KEYFRAMES[i];
        k1 = KEYFRAMES[i + 1];
        break;
      }
    }
    const span = Math.max(0.001, k1.hour - k0.hour);
    const t = THREE.MathUtils.smoothstep((h - k0.hour) / span, 0, 1);
    envMat.uniforms.uZenith.value.copy(k0.zenith).lerp(k1.zenith, t);
    envMat.uniforms.uHorizon.value.copy(k0.horizon).lerp(k1.horizon, t);
    envMat.uniforms.uSunCol.value.copy(k0.sunCol).lerp(k1.sunCol, t);
    envMat.uniforms.uNight.value = THREE.MathUtils.lerp(k0.nightF, k1.nightF, t);

    const dayArc = ((h - 6.5) / 12.5) * Math.PI;
    const isDayArc = h >= 6.0 && h <= 19.6;
    if (isDayArc) {
      const clampedArc = THREE.MathUtils.clamp(dayArc, 0.05, Math.PI - 0.05);
      const elev = Math.max(0.145, Math.sin(clampedArc) * 0.62);
      // Oblique Hotan ~37°N architectural cross-light so even midday keeps lit vs cool-shaded facades
      const azimX = Math.cos(THREE.MathUtils.clamp(dayArc * 0.86 - 0.12, 0, Math.PI));
      envMat.uniforms.uSunDir.value.set(azimX * 0.88, elev, 0.56).normalize();
    } else {
      envMat.uniforms.uSunDir.value.copy(moonDir);
    }
  };

  const getOrBakeBucket = (bucket: EnvBucket): THREE.WebGLRenderTarget => {
    const cached = pmremCache.get(bucket);
    if (cached) return cached;
    sampleEnvUniformsForHour(ENV_BUCKET_HOURS[bucket]);
    const rt = pmrem.fromScene(envScene, 0.028);
    pmremCache.set(bucket, rt);
    return rt;
  };

  const bakeEnvironment = () => {
    const bucket = getEnvBucket(hour);
    if (bucket === activeEnvBucket) return;
    activeEnvBucket = bucket;
    scene.environment = getOrBakeBucket(bucket).texture;
  };

  // Pre-allocated scratch colors & particle textures (zero per-frame allocations)
  const hemiSkyTmp = new THREE.Color();
  const hemiGndTmp = new THREE.Color();
  const particleTex = createSoftParticleTex();

  const createSnowCrystalTex = (): THREE.CanvasTexture => {
    const c = document.createElement('canvas');
    c.width = 96;
    c.height = 96;
    const g = c.getContext('2d')!;
    const cx = 48;
    const cy = 48;
    // Soft glowing winter bokeh halo
    const halo = g.createRadialGradient(cx, cy, 2, cx, cy, 44);
    halo.addColorStop(0, 'rgba(255,255,255,0.96)');
    halo.addColorStop(0.28, 'rgba(240,248,255,0.68)');
    halo.addColorStop(0.62, 'rgba(220,238,255,0.22)');
    halo.addColorStop(1, 'rgba(215,235,255,0)');
    g.fillStyle = halo;
    g.fillRect(0, 0, 96, 96);

    // Delicate 6-point hexagonal ice crystal core
    g.save();
    g.translate(cx, cy);
    g.strokeStyle = 'rgba(255,255,255,0.92)';
    g.lineCap = 'round';
    for (let k = 0; k < 6; k++) {
      g.save();
      g.rotate((k * Math.PI) / 3);
      g.lineWidth = 2.4;
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(0, -31);
      g.stroke();
      g.lineWidth = 1.6;
      for (const r of [14, 23]) {
        g.beginPath();
        g.moveTo(0, -r);
        g.lineTo(-6.5, -r - 6);
        g.moveTo(0, -r);
        g.lineTo(6.5, -r - 6);
        g.stroke();
      }
      g.restore();
    }
    g.restore();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  const snowCrystalTex = createSnowCrystalTex();
  const SNOW_COUNT = 2600;
  const SNOW_BOX_XZ = 150.0;
  const SNOW_BOX_Y = 52.0;
  const snowArr = new Float32Array(SNOW_COUNT * 3);
  // aSnowParams: x = fallSpeed, y = baseSize, z = swayAmp, w = phase/seed
  const snowParams = new Float32Array(SNOW_COUNT * 4);
  for (let i = 0; i < SNOW_COUNT; i++) {
    snowArr[i * 3] = (Math.random() - 0.5) * SNOW_BOX_XZ;
    snowArr[i * 3 + 1] = Math.random() * SNOW_BOX_Y;
    snowArr[i * 3 + 2] = (Math.random() - 0.5) * SNOW_BOX_XZ;
    const tierRoll = Math.random();
    if (tierRoll < 0.16) {
      // Near soft bokeh crystal flakes
      snowParams[i * 4] = 1.45 + Math.random() * 0.95;
      snowParams[i * 4 + 1] = 2.45 + Math.random() * 1.45;
      snowParams[i * 4 + 2] = 1.6 + Math.random() * 1.4;
    } else if (tierRoll < 0.62) {
      // Mid-ground crisp swirling flakes
      snowParams[i * 4] = 2.1 + Math.random() * 1.3;
      snowParams[i * 4 + 1] = 1.25 + Math.random() * 0.95;
      snowParams[i * 4 + 2] = 1.15 + Math.random() * 1.05;
    } else {
      // Far fine winter snow curtain
      snowParams[i * 4] = 2.8 + Math.random() * 1.5;
      snowParams[i * 4 + 1] = 0.65 + Math.random() * 0.55;
      snowParams[i * 4 + 2] = 0.7 + Math.random() * 0.8;
    }
    snowParams[i * 4 + 3] = Math.random() * 62.8318;
  }
  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowArr, 3));
  snowGeo.setAttribute('aSnow', new THREE.BufferAttribute(snowParams, 4));

  const snowUniforms = {
    uTime: { value: 0 },
    uCamPos: { value: new THREE.Vector3() },
    uBoxSize: { value: new THREE.Vector3(SNOW_BOX_XZ, SNOW_BOX_Y, SNOW_BOX_XZ) },
    uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
    uNight: { value: 0 },
    uMap: { value: snowCrystalTex },
  };
  const snowMat = new THREE.ShaderMaterial({
    uniforms: snowUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    vertexShader: `
      attribute vec4 aSnow;
      uniform float uTime;
      uniform vec3 uCamPos;
      uniform vec3 uBoxSize;
      uniform float uPixelRatio;
      varying float vAlpha;
      varying float vRot;
      varying float vSparkle;
      void main() {
        float speed = aSnow.x;
        float baseSize = aSnow.y;
        float sway = aSnow.z;
        float seed = aSnow.w;

        // Global wind gust + gentle 3D helical flutter
        float gust = 1.0 + 0.42 * sin(uTime * 0.34 + seed * 0.08);
        vec3 p = position;
        p.y -= uTime * speed;
        p.x += uTime * 1.15 * gust + sin(uTime * 0.85 + seed) * sway;
        p.z += uTime * 0.55 * gust + cos(uTime * 0.72 + seed * 1.37) * sway * 0.85;

        // Seamless infinite volume wrap around camera (zero CPU updates!)
        vec3 halfBox = uBoxSize * 0.5;
        vec3 rel = mod(p - uCamPos + halfBox, uBoxSize) - halfBox;
        vec3 worldPos = vec3(uCamPos.x + rel.x, max(0.18, rel.y + max(uCamPos.y * 0.55, 16.0)), uCamPos.z + rel.z);

        vec4 mvPos = modelViewMatrix * vec4(worldPos, 1.0);
        float dist = max(-mvPos.z, 0.5);
        gl_Position = projectionMatrix * mvPos;
        gl_PointSize = clamp(baseSize * uPixelRatio * (185.0 / dist), 1.8, 30.0);

        float nearFade = smoothstep(1.3, 4.4, dist);
        float edgeDist = length(rel.xz);
        float farFade = 1.0 - smoothstep(halfBox.x * 0.66, halfBox.x * 0.98, edgeDist);
        float groundFade = smoothstep(0.18, 1.6, worldPos.y);
        vAlpha = nearFade * farFade * groundFade * mix(0.62, 0.94, clamp(baseSize * 0.35, 0.0, 1.0));
        vRot = seed + uTime * (0.45 + 0.25 * sin(seed));
        vSparkle = 0.88 + 0.12 * sin(uTime * 3.2 + seed * 2.1);
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform float uNight;
      varying float vAlpha;
      varying float vRot;
      varying float vSparkle;
      void main() {
        vec2 uv = gl_PointCoord - 0.5;
        float cs = cos(vRot);
        float sn = sin(vRot);
        vec2 ruv = vec2(uv.x * cs - uv.y * sn, uv.x * sn + uv.y * cs) + 0.5;
        vec4 tex = texture2D(uMap, clamp(ruv, 0.0, 1.0));
        float a = tex.a * vAlpha;
        if (a < 0.02) discard;
        vec3 dayCol = vec3(0.96, 0.985, 1.0);
        vec3 nightCol = vec3(0.68, 0.80, 0.96);
        vec3 col = mix(dayCol, nightCol, uNight * 0.78) * vSparkle;
        gl_FragColor = vec4(col, a);
      }
    `,
  });
  const snowPoints = new THREE.Points(snowGeo, snowMat);
  snowPoints.visible = false;
  snowPoints.frustumCulled = false;
  snowPoints.renderOrder = 12;
  snowPoints.layers.set(WEATHER_PARTICLE_LAYER);
  scene.add(snowPoints);

  // Pure-GPU 2-layer Hotan Sandstorm system (fast wind-streaked grit + low-altitude rolling dust plumes, zero CPU loop)
  const SAND_COUNT = 3200;
  const SAND_BOX_XZ = 155;
  const SAND_BOX_Y = 36;
  const sandArr = new Float32Array(SAND_COUNT * 3);
  const sandMeta = new Float32Array(SAND_COUNT * 4); // speed, size, layer (0=grit, 1=dust plume), seed
  for (let i = 0; i < SAND_COUNT; i++) {
    const isPlume = Math.random() < 0.32 ? 1.0 : 0.0;
    sandArr[i * 3] = (Math.random() - 0.5) * SAND_BOX_XZ;
    sandArr[i * 3 + 1] = isPlume > 0.5 ? Math.random() * 16.0 : Math.random() * SAND_BOX_Y;
    sandArr[i * 3 + 2] = (Math.random() - 0.5) * SAND_BOX_XZ;
    sandMeta[i * 4] = isPlume > 0.5 ? 16 + Math.random() * 12 : 28 + Math.random() * 22;
    sandMeta[i * 4 + 1] = isPlume > 0.5 ? 14.0 + Math.random() * 16.0 : 1.5 + Math.random() * 2.2;
    sandMeta[i * 4 + 2] = isPlume;
    sandMeta[i * 4 + 3] = Math.random() * 62.83;
  }
  const sandGeo = new THREE.BufferGeometry();
  sandGeo.setAttribute('position', new THREE.BufferAttribute(sandArr, 3));
  sandGeo.setAttribute('aSand', new THREE.BufferAttribute(sandMeta, 4));
  const sandUniforms = {
    uTime: { value: 0 },
    uCamPos: { value: new THREE.Vector3() },
    uBoxSize: { value: new THREE.Vector3(SAND_BOX_XZ, SAND_BOX_Y, SAND_BOX_XZ) },
    uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, quality.maxDpr || 2) },
    uNight: { value: 0 },
  };
  const sandMat = new THREE.ShaderMaterial({
    uniforms: sandUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    vertexShader: `
      attribute vec4 aSand;
      uniform float uTime;
      uniform vec3 uCamPos;
      uniform vec3 uBoxSize;
      uniform float uPixelRatio;
      varying float vAlpha;
      varying float vLayer;
      varying float vSeed;
      void main() {
        float speed = aSand.x;
        float baseSize = aSand.y;
        float isPlume = aSand.z;
        float seed = aSand.w;

        float gust = 1.0 + 0.35 * sin(uTime * 0.62 + seed * 0.12);
        vec3 p = position;
        p.x -= uTime * speed * gust;
        p.z += uTime * speed * 0.34 * gust + sin(uTime * 1.4 + seed) * (isPlume > 0.5 ? 2.4 : 0.9);
        p.y += sin(uTime * (isPlume > 0.5 ? 0.9 : 2.8) + seed * 1.3) * (isPlume > 0.5 ? 1.6 : 0.85);

        vec3 halfBox = uBoxSize * 0.5;
        vec3 rel = mod(p - uCamPos + halfBox, uBoxSize) - halfBox;
        float yBase = isPlume > 0.5 ? max(0.6, mod(p.y, 16.0)) : max(0.25, rel.y + max(uCamPos.y * 0.45, 12.0));
        vec3 worldPos = vec3(uCamPos.x + rel.x, yBase, uCamPos.z + rel.z);

        vec4 mvPos = modelViewMatrix * vec4(worldPos, 1.0);
        float dist = max(-mvPos.z, 0.6);
        gl_Position = projectionMatrix * mvPos;
        gl_PointSize = clamp(baseSize * uPixelRatio * (190.0 / dist), 1.8, isPlume > 0.5 ? 92.0 : 18.0);

        float nearFade = smoothstep(1.8, isPlume > 0.5 ? 9.0 : 4.2, dist);
        float edgeFade = 1.0 - smoothstep(halfBox.x * 0.62, halfBox.x * 0.98, length(rel.xz));
        float hFade = 1.0 - smoothstep(isPlume > 0.5 ? 11.0 : 28.0, isPlume > 0.5 ? 18.0 : 42.0, worldPos.y);
        vAlpha = nearFade * edgeFade * hFade * (isPlume > 0.5 ? 0.16 : 0.68);
        vLayer = isPlume;
        vSeed = seed;
      }
    `,
    fragmentShader: `
      uniform float uNight;
      varying float vAlpha;
      varying float vLayer;
      varying float vSeed;
      void main() {
        vec2 uv = gl_PointCoord - 0.5;
        // Stretch fast sand grains along wind axis; keep dust plumes soft and cloudy
        vec2 suv = vLayer > 0.5 ? uv * 2.0 : vec2(uv.x * 1.45, uv.y * 3.1);
        float r2 = dot(suv, suv);
        if (r2 > 1.0) discard;
        float soft = exp(-r2 * (vLayer > 0.5 ? 2.8 : 3.6)) * (1.0 - r2);
        float a = soft * vAlpha;
        if (a < 0.012) discard;
        vec3 dayGrit = vec3(0.87, 0.67, 0.41);
        vec3 dayPlume = vec3(0.84, 0.66, 0.44);
        vec3 nightSand = vec3(0.32, 0.25, 0.18);
        vec3 col = mix(mix(dayGrit, dayPlume, vLayer), nightSand, uNight * 0.82);
        gl_FragColor = vec4(col, a);
      }
    `,
  });
  const sandPoints = new THREE.Points(sandGeo, sandMat);
  sandPoints.visible = false;
  sandPoints.frustumCulled = false;
  sandPoints.renderOrder = 11;
  sandPoints.layers.set(WEATHER_PARTICLE_LAYER);
  scene.add(sandPoints);

  const applyTimeState = () => {
    const h = ((hour % 24) + 24) % 24;
    let k0 = KEYFRAMES[0];
    let k1 = KEYFRAMES[KEYFRAMES.length - 1];
    for (let i = 0; i < KEYFRAMES.length - 1; i++) {
      if (h >= KEYFRAMES[i].hour && h <= KEYFRAMES[i + 1].hour) {
        k0 = KEYFRAMES[i];
        k1 = KEYFRAMES[i + 1];
        break;
      }
    }
    const span = Math.max(0.001, k1.hour - k0.hour);
    const t = THREE.MathUtils.smoothstep((h - k0.hour) / span, 0, 1);

    zenithColor.copy(k0.zenith).lerp(k1.zenith, t);
    horizonColor.copy(k0.horizon).lerp(k1.horizon, t);
    fogColor.copy(k0.fog).lerp(k1.fog, t);
    sunColor.copy(k0.sunCol).lerp(k1.sunCol, t);
    cloudTint.copy(k0.cloudTint).lerp(k1.cloudTint, t);

    const sunIntBase = THREE.MathUtils.lerp(k0.sunInt, k1.sunInt, t);
    hemiSkyTmp.copy(k0.hemiSky).lerp(k1.hemiSky, t);
    hemiGndTmp.copy(k0.hemiGnd).lerp(k1.hemiGnd, t);
    let hemiInt = THREE.MathUtils.lerp(k0.hemiInt, k1.hemiInt, t);
    nightFactor = THREE.MathUtils.lerp(k0.nightF, k1.nightF, t);

    // Solar arc: sunrise ~6:30 east (+X), noon south-overhead, sunset ~19:00 west (-X)
    const dayArc = ((h - 6.5) / 12.5) * Math.PI;
    const isDayArc = h >= 6.0 && h <= 19.6;
    if (isDayArc) {
      const clampedArc = THREE.MathUtils.clamp(dayArc, 0.05, Math.PI - 0.05);
      const elev = Math.max(0.145, Math.sin(clampedArc) * 0.62);
      // Oblique Hotan ~37°N architectural cross-light so even midday keeps lit vs cool-shaded facades
      const azimX = Math.cos(THREE.MathUtils.clamp(dayArc * 0.86 - 0.12, 0, Math.PI));
      sunDir.set(azimX * 0.88, elev, 0.56).normalize();
    } else {
      sunDir.copy(moonDir);
    }

    const snowMix = weather === 'snow' ? 1 - nightFactor * 0.55 : 0;
    const sandMix = weather === 'sandstorm' ? 1 - nightFactor * 0.42 : 0;
    if (snowMix > 0) {
      zenithColor.lerp(SNOW_ZENITH, snowMix * 0.82);
      horizonColor.lerp(SNOW_HORIZON, snowMix * 0.86);
      fogColor.lerp(SNOW_FOG, snowMix * 0.88);
      sunColor.lerp(SNOW_SUN, snowMix * 0.85);
      hemiSkyTmp.lerp(SNOW_HEMI_SKY, snowMix * 0.8);
      hemiGndTmp.lerp(SNOW_HEMI_GND, snowMix * 0.7);
      hemiInt = THREE.MathUtils.lerp(hemiInt, 1.15, snowMix * 0.7);
    } else if (sandMix > 0) {
      zenithColor.lerp(SAND_ZENITH, sandMix * 0.90);
      horizonColor.lerp(SAND_HORIZON, sandMix * 0.94);
      fogColor.lerp(SAND_FOG, sandMix * 0.96);
      sunColor.lerp(SAND_SUN, sandMix * 0.88);
      hemiSkyTmp.lerp(SAND_HEMI_SKY, sandMix * 0.85);
      hemiGndTmp.lerp(SAND_HEMI_GND, sandMix * 0.85);
      hemiInt = THREE.MathUtils.lerp(hemiInt, 0.74, sandMix * 0.78);
    }

    scene.background = horizonColor;
    fog.color.copy(fogColor);
    const duskFogF = Math.max(
      1.0 - THREE.MathUtils.clamp(Math.abs(h - 7.2) / 1.5, 0, 1),
      1.0 - THREE.MathUtils.clamp(Math.abs(h - 18.0) / 1.9, 0, 1)
    );
    // Crisp aerial-perspective fog at golden dusk/twilight so campus layers separate cleanly against Kunlun ridges
    fog.near =
      weather === 'sandstorm'
        ? 18
        : weather === 'snow'
          ? 72
          : THREE.MathUtils.lerp(720 - 160 * nightFactor, 360, duskFogF);
    fog.far =
      weather === 'sandstorm'
        ? 310
        : weather === 'snow'
          ? 820
          : THREE.MathUtils.lerp(4800 - 1000 * nightFactor, 2600, duskFogF);

    hemiLight.color.copy(hemiSkyTmp);
    hemiLight.groundColor.copy(hemiGndTmp);
    hemiLight.intensity = hemiInt;

    skyUniforms.uZenith.value.copy(zenithColor);
    skyUniforms.uHorizon.value.copy(horizonColor);
    skyUniforms.uHorizonAway.value.copy(horizonColor).lerp(zenithColor, 0.28 + 0.14 * nightFactor);
    skyUniforms.uSunDir.value.copy(sunDir);
    skyUniforms.uSunCol.value.copy(sunColor);
    skyUniforms.uCloudTint.value.copy(cloudTint);
    skyUniforms.uCloudCov.value = THREE.MathUtils.clamp(quality.cloudCount / 52, 0.22, 0.62);
    skyUniforms.uNight.value = nightFactor;
    skyUniforms.uSnow.value = weather === 'snow' ? 1 : weather === 'sandstorm' ? 0.35 : 0;

    const dawnLift = Math.max(0, 1.0 - Math.abs(h - 7.2) / 1.5);
    exposure = THREE.MathUtils.lerp(weather === 'sandstorm' ? 0.84 : weather === 'snow' ? 0.94 : 1.04 + dawnLift * 0.06, 0.92, nightFactor);
    // Restrained IBL preserves crisp cool-shadow depth vs warm sunlit facades (AgX + oblique sun)
    const baseEnv = THREE.MathUtils.lerp(0.56, 0.28, nightFactor);
    const duskEnv = THREE.MathUtils.lerp(baseEnv, 0.46, duskFogF * (1.0 - nightFactor * 0.5));
    scene.environmentIntensity =
      duskEnv * quality.envIntensity * (weather === 'sandstorm' ? 0.62 : 1.0);

    const snowCountForTier =
      quality.tier === 'ultra' ? SNOW_COUNT : quality.tier === 'high' ? 1900 : quality.tier === 'medium' ? 1100 : 0;
    snowGeo.setDrawRange(0, snowCountForTier);
    snowUniforms.uNight.value = nightFactor;
    const curDpr = Math.min(window.devicePixelRatio || 1, quality.maxDpr || 2);
    snowUniforms.uPixelRatio.value = curDpr;
    snowPoints.visible = quality.particles && weather === 'snow' && snowCountForTier > 0;
    const sandCountForTier =
      quality.tier === 'ultra' ? SAND_COUNT : quality.tier === 'high' ? 2200 : quality.tier === 'medium' ? 1200 : 0;
    sandGeo.setDrawRange(0, sandCountForTier);
    sandUniforms.uNight.value = nightFactor;
    sandUniforms.uPixelRatio.value = curDpr;
    sandPoints.visible = quality.particles && weather === 'sandstorm' && sandCountForTier > 0;

    void sunIntBase;
    bakeEnvironment();
  };

  applyTimeState();

  // Pre-warm remaining PMREM presets across yielded tasks so Day/Night swaps hit zero GPU stalls
  const prewarmOrder: EnvBucket[] = ['day', 'night', 'dawn', 'sunset'];
  void (async () => {
    await new Promise((r) => setTimeout(r, 650));
    for (const bucket of prewarmOrder) {
      if (disposed) return;
      if (pmremCache.has(bucket)) continue;
      await new Promise((r) => setTimeout(r, 220));
      await yieldToMain();
      if (disposed) return;
      getOrBakeBucket(bucket);
    }
  })();

  return {
    sunDir,
    sunColor,
    hemiLight,
    fog,
    horizonColor,
    zenithColor,
    getHour: () => hour,
    getNightFactor: () => nightFactor,
    getExposure: () => exposure,
    isAuto: () => autoCycle,
    setHour: (h: number, immediate = false) => {
      autoCycle = false;
      targetHour = normalizeHour(h);
      if (immediate) {
        hour = targetHour;
        applyTimeState();
      }
    },
    setAuto: (enabled: boolean) => {
      autoCycle = enabled;
      if (enabled) targetHour = hour;
    },
    setWeather: (next: WeatherMode) => {
      weather = next;
      applyTimeState();
    },
    applyQuality: (cfg: QualityConfig) => {
      quality = cfg;
      applyTimeState();
    },
    invalidateEnvironment: () => {
      for (const rt of pmremCache.values()) rt.dispose();
      pmremCache.clear();
      activeEnvBucket = null;
      if (!disposed) applyTimeState();
    },
    update: (dt: number, elapsed: number, camPos: THREE.Vector3) => {
      const safeTime = elapsed % 3600;
      skyUniforms.uTime.value = safeTime;
      if (autoCycle) {
        hour = (hour + (dt * 24) / 96) % 24;
        targetHour = hour;
        applyTimeState();
      } else if (Math.abs(shortestHourDelta(hour, targetHour)) > 0.0001) {
        hour = stepHourDamp(hour, targetHour, dt, 1.85).hour;
        applyTimeState();
      }

      if (snowPoints.visible) {
        snowUniforms.uTime.value = safeTime;
        snowUniforms.uCamPos.value.copy(camPos);
        snowUniforms.uNight.value = nightFactor;
      }

      if (sandPoints.visible) {
        sandUniforms.uTime.value = safeTime;
        sandUniforms.uCamPos.value.copy(camPos);
        sandUniforms.uNight.value = nightFactor;
      }
    },
    dispose: () => {
      disposed = true;
      for (const rt of pmremCache.values()) rt.dispose();
      pmremCache.clear();
      pmrem.dispose();
      envMat.dispose();
      envMesh.geometry.dispose();
      particleTex.dispose();
      snowCrystalTex.dispose();
      snowGeo.dispose();
      snowMat.dispose();
      sandGeo.dispose();
      sandMat.dispose();
      skyMat.dispose();
      skyDome.geometry.dispose();
    },
  };
}
