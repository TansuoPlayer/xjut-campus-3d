import * as THREE from 'three';

/**
 * Metallic flake + dielectric clearcoat varnish material enhancer
 * (adapted from mediastorm/game/finishcoat.js while staying native to NeutralToneMapping).
 */
export function makeVehicleClearcoat(
  color: number,
  roughness = 0.14,
  metalness = 0.42,
  flakeAmp = 0.045
): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    color,
    roughness,
    metalness,
    clearcoat: 1.0,
    clearcoatRoughness: 0.055,
    ior: 1.52,
    reflectivity: 0.96,
    envMapIntensity: 1.48,
  });

  if (flakeAmp > 0.001) {
    mat.customProgramCacheKey = () => `xjut-car-flake-${flakeAmp.toFixed(3)}`;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uFlakeAmp = { value: flakeAmp };
      shader.vertexShader = 'varying vec3 vCarLocal;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>\nvCarLocal = position;\n`
      );
      shader.fragmentShader =
        `
        uniform float uFlakeAmp;
        varying vec3 vCarLocal;
        float carHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        ` + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        vec2 fp = floor((vCarLocal.xz + vCarLocal.y * 0.45) * 420.0);
        float fl = carHash(fp);
        diffuseColor.rgb *= (1.0 - uFlakeAmp * 0.5) + uFlakeAmp * fl;
        `
      );
    };
  }
  return mat;
}

export function makeVehicleGlass(): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: 0x0b1622,
    roughness: 0.035,
    metalness: 0.35,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    ior: 1.52,
    reflectivity: 0.98,
    transparent: false,
    envMapIntensity: 1.85,
  });
}

export interface LoftStation {
  z: number;
  yBot: number;
  yBelt: number;
  yTop: number;
  wBot: number;
  wBelt: number;
  wTop: number;
}

/**
 * Smooth cross-section spline lofter inspired by mediastorm/game/targa-body.js.
 * Builds streamlined automotive bodies along -Z (forward) -> +Z (rear) with
 * curved fenders, sloped hoods, chamfered roof shoulders, and watertight end caps.
 */
export function buildSplineLoftHull(
  rawStations: LoftStation[],
  longSamples = 20
): THREE.BufferGeometry {
  const nRaw = rawStations.length;
  const curve = new THREE.CatmullRomCurve3(
    rawStations.map((s) => new THREE.Vector3(0, 0, s.z)),
    false,
    'centripetal'
  );
  // Build separate interpolated Catmull-Rom channels for smooth aerodynamic profiles
  const makeCh = (pick: (s: LoftStation) => number) =>
    new THREE.CatmullRomCurve3(
      rawStations.map((s, i) => new THREE.Vector3(i / Math.max(1, nRaw - 1), pick(s), 0)),
      false,
      'centripetal'
    );
  const cZ = makeCh((s) => s.z);
  const cYBot = makeCh((s) => s.yBot);
  const cYBelt = makeCh((s) => s.yBelt);
  const cYTop = makeCh((s) => s.yTop);
  const cWBot = makeCh((s) => s.wBot);
  const cWBelt = makeCh((s) => s.wBelt);
  const cWTop = makeCh((s) => s.wTop);
  void curve;

  // Exact symmetric 12-point closed profile loop around centerline
  const P: number[] = [];
  const U: number[] = [];
  const I: number[] = [];
  const N = 12;
  for (let i = 0; i <= longSamples; i++) {
    const t = i / longSamples;
    const z = cZ.getPoint(t).y;
    const yBot = cYBot.getPoint(t).y;
    const yBelt = Math.max(yBot + 0.04, cYBelt.getPoint(t).y);
    const yTop = Math.max(yBelt + 0.02, cYTop.getPoint(t).y);
    const wBot = Math.max(0.08, cWBot.getPoint(t).y);
    const wBelt = Math.max(0.08, cWBelt.getPoint(t).y);
    const wTop = Math.max(0.06, cWTop.getPoint(t).y);
    const yMid = yBot + (yBelt - yBot) * 0.46;
    const wMid = Math.max(wBot, wBelt) * 1.015;
    const ySh = yBelt + (yTop - yBelt) * 0.62;
    const wSh = wBelt + (wTop - wBelt) * 0.58;

    const pts: Array<[number, number]> = [
      [0, yTop],
      [wTop, yTop - 0.02],
      [wSh, ySh],
      [wBelt, yBelt],
      [wMid, yMid],
      [wBot, yBot],
      [0, yBot],
      [-wBot, yBot],
      [-wMid, yMid],
      [-wBelt, yBelt],
      [-wSh, ySh],
      [-wTop, yTop - 0.02],
    ];
    for (let k = 0; k < N; k++) {
      P.push(pts[k][0], pts[k][1], z);
      U.push(k / N, t);
    }
  }
  for (let i = 0; i < longSamples; i++) {
    for (let k = 0; k < N; k++) {
      const kNext = (k + 1) % N;
      const a = i * N + k;
      const b = i * N + kNext;
      const c = (i + 1) * N + kNext;
      const d = (i + 1) * N + k;
      I.push(a, d, c, a, c, b);
    }
  }
  // Front & rear watertight end caps
  const fCenterIdx = P.length / 3;
  const f0 = rawStations[0];
  P.push(0, (f0.yBot + f0.yTop) * 0.5, f0.z);
  U.push(0.5, 0);
  for (let k = 0; k < N; k++) {
    const kNext = (k + 1) % N;
    I.push(fCenterIdx, k, kNext);
  }
  const rCenterIdx = P.length / 3;
  const rEnd = rawStations[nRaw - 1];
  const rBase = longSamples * N;
  P.push(0, (rEnd.yBot + rEnd.yTop) * 0.5, rEnd.z);
  U.push(0.5, 1);
  for (let k = 0; k < N; k++) {
    const kNext = (k + 1) % N;
    I.push(rCenterIdx, rBase + kNext, rBase + k);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  geo.setIndex(I);
  geo.computeVertexNormals();
  return geo;
}
