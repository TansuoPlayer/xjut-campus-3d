import * as THREE from 'three';

export const ROAD_LAMP_SLOTS = 8;

export interface RoadPavementUniforms {
  uRoadWet: { value: number };
  uHorizonCol: { value: THREE.Color };
  uSunDir: { value: THREE.Vector3 };
  uNightF: { value: number };
  uLampPower: { value: number };
  uLampColor: { value: THREE.Color };
  uLampPos: { value: THREE.Vector4[] };
  uCarPos: { value: THREE.Vector4 };
  uCarFwd: { value: THREE.Vector3 };
  uRainTime: { value: number };
  uBounceMap: { value: THREE.Texture | null };
  uBounceTransform: { value: THREE.Matrix4 };
  uBounceReady: { value: number };
  uTarMap: { value: THREE.Texture | null };
  uHasTarMap: { value: number };
}

let tarLoadStarted = false;
let roadAnisotropy = 8;
const tarTextureHolder: Array<THREE.Texture | null> = [null];
const boundUniforms: RoadPavementUniforms[] = [];

export function setRoadPavementAnisotropy(anisotropy: number): void {
  roadAnisotropy = Math.max(1, Math.min(16, Math.round(anisotropy)));
  const tex = tarTextureHolder[0];
  if (tex && tex.anisotropy !== roadAnisotropy) {
    tex.anisotropy = roadAnisotropy;
    tex.needsUpdate = true;
  }
}

function ensureMediastormAsphalt(): void {
  if (tarLoadStarted) return;
  tarLoadStarted = true;
  fetch('./art/weather.json')
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (!data?.asphalt) return;
      const img = new Image();
      img.onload = () => {
        const tex = new THREE.Texture(img);
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.colorSpace = THREE.NoColorSpace;
        tex.anisotropy = roadAnisotropy;
        tex.generateMipmaps = true;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.needsUpdate = true;
        tarTextureHolder[0] = tex;
        for (const u of boundUniforms) {
          u.uTarMap.value = tex;
          u.uHasTarMap.value = 1;
        }
      };
      img.src = data.asphalt;
    })
    .catch(() => {});
}

export function createRoadPavementUniforms(shared?: {
  uRoadWet: { value: number };
  uHorizonCol: { value: THREE.Color };
  uSunDir: { value: THREE.Vector3 };
}): RoadPavementUniforms {
  const u: RoadPavementUniforms = {
    uRoadWet: shared?.uRoadWet ?? { value: 0.28 },
    uHorizonCol: shared?.uHorizonCol ?? { value: new THREE.Color('#c8d8ee') },
    uSunDir: shared?.uSunDir ?? { value: new THREE.Vector3(0.65, 0.28, -0.45).normalize() },
    uNightF: { value: 0.0 },
    uLampPower: { value: 0.0 },
    uLampColor: { value: new THREE.Color(0xffbd72) },
    uLampPos: {
      value: Array.from({ length: ROAD_LAMP_SLOTS }, () => new THREE.Vector4(0, -100, 0, 0)),
    },
    uCarPos: { value: new THREE.Vector4(0, -100, 0, 0) },
    uCarFwd: { value: new THREE.Vector3(0, 0, -1) },
    uRainTime: { value: 0.0 },
    uBounceMap: { value: null },
    uBounceTransform: { value: new THREE.Matrix4() },
    uBounceReady: { value: 0 },
    uTarMap: { value: tarTextureHolder[0] },
    uHasTarMap: { value: tarTextureHolder[0] ? 1 : 0 },
  };
  boundUniforms.push(u);
  ensureMediastormAsphalt();
  return u;
}

export function updateRoadPavementLights(
  uniforms: RoadPavementUniforms,
  _camPos: THREE.Vector3,
  _lampPositions: Array<[number, number, number]> | undefined,
  nightF: number,
  weather: string,
  carGroup?: THREE.Object3D | null,
  elapsed = 0
): void {
  uniforms.uNightF.value = nightF;
  const lampPower =
    weather === 'sandstorm'
      ? Math.max(nightF, 0.34)
      : Math.max(0, Math.min(1, (nightF - 0.14) / 0.52));
  uniforms.uLampPower.value = lampPower;
  uniforms.uRainTime.value = elapsed;

  if (carGroup && carGroup.visible) {
    const p = carGroup.position;
    uniforms.uCarPos.value.set(p.x, p.y, p.z, lampPower);
    const yaw = carGroup.rotation.y;
    uniforms.uCarFwd.value.set(-Math.sin(yaw), 0, -Math.cos(yaw));
  } else {
    uniforms.uCarPos.value.w = 0;
  }
}

/**
 * Rain-washed realistic asphalt pavement shader adapted from mediastorm-campus/game/pavement.js:
 * - Real mediastorm dual-rotated asphalt aggregate normal/albedo map from weather.json
 * - Multi-scale rainwater puddle basins + slight sheen even in clear morning dawn
 * - Half-res live planar mirror reflection (bounceMap) on near-ground wet puddles (ultra/high)
 * - 8 nearest analytical lamp pools + grazing asphalt light streaks + twin headlight cones
 */
export function attachRoadPavementShader(
  mat: THREE.MeshStandardMaterial,
  uniforms: RoadPavementUniforms
): THREE.MeshStandardMaterial {
  mat.envMapIntensity = 0.34;
  const prevCompile = mat.onBeforeCompile;
  const prevKeyFn = mat.customProgramCacheKey;
  mat.customProgramCacheKey = () => {
    const baseKey = prevKeyFn ? prevKeyFn.call(mat) : 'std';
    return `${baseKey}-xjut-road-pavement-v4`;
  };
  mat.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile.call(mat, shader, renderer);
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = 'varying vec3 vRoadW;\nvarying vec3 vRoadN;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `
      #include <project_vertex>
      vec4 rwPos = modelMatrix * vec4(transformed, 1.0);
      vRoadW = rwPos.xyz;
      vec3 rwN = mat3(modelMatrix) * objectNormal;
      vRoadN = dot(rwN, rwN) > 1e-6 ? normalize(rwN) : vec3(0.0, 1.0, 0.0);
      `
    );

    shader.fragmentShader =
      `
      uniform float uRoadWet;
      uniform vec3 uHorizonCol;
      uniform vec3 uSunDir;
      uniform float uNightF;
      uniform float uLampPower;
      uniform vec3 uLampColor;
      uniform vec4 uLampPos[${ROAD_LAMP_SLOTS}];
      uniform vec4 uCarPos;
      uniform vec3 uCarFwd;
      uniform float uRainTime;
      uniform sampler2D uBounceMap;
      uniform mat4 uBounceTransform;
      uniform float uBounceReady;
      uniform sampler2D uTarMap;
      uniform float uHasTarMap;
      varying vec3 vRoadW;
      varying vec3 vRoadN;

      float rdHash(vec2 p) {
        p = fract(p * vec2(127.1, 311.7));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }
      float rdNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(rdHash(i), rdHash(i + vec2(1.0, 0.0)), f.x),
          mix(rdHash(i + vec2(0.0, 1.0)), rdHash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
      float rdPuddleMask(vec2 xz) {
        float n = rdNoise(xz * 0.072) * 0.56 + rdNoise(xz * 0.21 + 4.7) * 0.30 + rdNoise(xz * 0.58 - 2.1) * 0.14;
        return smoothstep(0.40, 0.66, n);
      }
      ` + shader.fragmentShader;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `
      #include <color_fragment>
      vec2 rXZ = vRoadW.xz;
      float rMacro = rdNoise(rXZ * 0.045) * 0.6 + rdNoise(rXZ * 0.14 + vec2(7.3, -3.1)) * 0.4;
      float rGrit = rdNoise(rXZ * 2.4) * 0.55 + rdNoise(vec2(rXZ.y, -rXZ.x) * 6.8 + 1.9) * 0.45;
      if (uHasTarMap > 0.5) {
        vec3 tarA = texture2D(uTarMap, rXZ / 4.625).rgb;
        vec3 tarB = texture2D(uTarMap, rXZ.yx * vec2(0.168, -0.146) + 0.419).rgb;
        vec3 tarD = mix(tarA, tarB, 0.26);
        float a = dot(tarD, vec3(0.1365, 0.471, 0.3925));
        float tarGrit = clamp(2.15 * a - 0.18, 0.42, 1.38);
        diffuseColor.rgb = vec3(0.165, 0.172, 0.186) * tarGrit * mix(0.88, 1.18, rMacro);
      } else {
        diffuseColor.rgb = vec3(0.17, 0.178, 0.192) * mix(0.86, 1.24, rMacro) * mix(0.88, 1.10, rGrit);
      }
      float rWetAmt = clamp(uRoadWet, 0.0, 1.0);
      if (rWetAmt > 0.01 && vRoadN.y > 0.65) {
        float rPud = rdPuddleMask(rXZ);
        // Authentic rain-darkened soaked asphalt puddles
        diffuseColor.rgb *= mix(1.0, mix(0.82, 0.48, rPud), rWetAmt * 0.82);
      }
      `
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `
      #include <roughnessmap_fragment>
      float rPuddle = rdPuddleMask(vRoadW.xz);
      float rWetF = clamp(uRoadWet, 0.0, 1.0);
      if (vRoadN.y > 0.65) {
        float dryMicro = mix(0.68, 0.88, rdNoise(vRoadW.xz * 3.1));
        roughnessFactor = mix(roughnessFactor, dryMicro, 0.55);
        if (rWetF > 0.01) {
          float targetRough = mix(0.46, 0.035, rPuddle);
          roughnessFactor = mix(roughnessFactor, targetRough, rWetF);
        }
      }
      `
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `
      #include <emissivemap_fragment>
      if (vRoadN.y > 0.65) {
        vec3 rv = normalize(cameraPosition - vRoadW);
        vec3 rRefl = reflect(-rv, vec3(0.0, 1.0, 0.0));
        float rNdv = clamp(rv.y, 0.0, 1.0);
        float rFres = 0.035 + 0.92 * pow(1.0 - rNdv, 3.8);
        float rPud = rdPuddleMask(vRoadW.xz);
        float rWet = clamp(uRoadWet, 0.0, 1.0);
        float rGloss = clamp(0.14 + rWet * (0.38 + 0.48 * rPud), 0.0, 0.96);

        // Live planar mirror reflection of buildings, trees, lamps, cars & sky across damp/sheen asphalt
        float bounceMixed = 0.0;
        if (uBounceReady > 0.5) {
          vec4 bClip = uBounceTransform * vec4(vRoadW, 1.0);
          vec2 bUv = 0.5 + 0.5 * bClip.xy / max(0.0001, bClip.w);
          vec2 bEdge = min(bUv, 1.0 - bUv);
          float bWt = smoothstep(0.0, 0.06, min(bEdge.x, bEdge.y));
          if (bWt > 0.001) {
            float rip = (rdNoise(vRoadW.xz * 2.1) - 0.5) * mix(0.011, 0.0025, rPud * max(rWet, 0.35));
            vec2 sampleUv = clamp(bUv + vec2(rip, rip * 1.5), 0.003, 0.997);
            float blurOff = mix(0.0088, 0.0038, rPud);
            vec3 bCol = texture2D(uBounceMap, sampleUv).rgb * 0.44
                      + texture2D(uBounceMap, clamp(sampleUv + vec2(blurOff, blurOff * 1.4), 0.003, 0.997)).rgb * 0.28
                      + texture2D(uBounceMap, clamp(sampleUv - vec2(blurOff, blurOff * 1.4), 0.003, 0.997)).rgb * 0.28;
            // Grazing-angle Fresnel reflection across asphalt + restrained damp sheen (readable reflections, natural realism)
            float grazing = 0.06 + 0.94 * pow(1.0 - rNdv, 2.8);
            float dampFactor = mix(0.28, 0.85, clamp(rWet * 0.78 + rPud * 0.42, 0.0, 1.0));
            float sheetAmt = bWt * grazing * dampFactor * (0.32 + 0.68 * rPud) * mix(0.25, 0.48, clamp(rWet + 0.18, 0.0, 1.0));
            totalEmissiveRadiance += min(bCol, vec3(3.0)) * sheetAmt;
            bounceMixed = bWt;
          }
        }

        // Analytical sky/sun wet sheen fallback for elevated/distant views & medium/low tiers (attenuated at night for dry crisp asphalt)
        if (rWet > 0.01) {
          float rSunStr = pow(max(dot(rRefl, normalize(uSunDir)), 0.0), 18.0) * 0.42
                        + pow(max(dot(rRefl, normalize(uSunDir)), 0.0), 150.0) * 1.15;
          float rSheet = (0.20 + 0.80 * rPud) * rWet * (1.0 - uNightF * 0.88) * (1.0 - bounceMixed * 0.72);
          totalEmissiveRadiance += uHorizonCol * (0.24 + rSunStr) * (0.16 + 0.84 * rFres) * rSheet;
        }

        if (uCarPos.w > 0.01) {
          vec2 rel = vRoadW.xz - uCarPos.xz;
          vec2 fwd = normalize(uCarFwd.xz + vec2(0.0001));
          vec2 rgt = vec2(-fwd.y, fwd.x);
          float along = dot(rel, fwd);
          float side = dot(rel, rgt);
          float gap = along - 2.2;
          if (gap > -0.2 && gap < 34.0 && abs(side) < 9.5) {
            float spread = max(0.32, gap * 0.20 + 0.36);
            float cone = (exp(-pow((side - 0.68) / spread, 2.0)) + exp(-pow((side + 0.68) / spread, 2.0)));
            float mask = smoothstep(-0.1, 2.6, gap) * (1.0 - smoothstep(16.0, 34.0, gap));
            float atten = 1.0 / (1.0 + 0.025 * gap * gap);
            totalEmissiveRadiance += vec3(1.0, 0.94, 0.80) * cone * mask * atten * (0.30 + 0.36 * rGloss) * uCarPos.w;
          }
        }
      }
      `
    );
  };
  return mat;
}
