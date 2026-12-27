import * as THREE from 'three';
import { attachCleanGlassDepth } from '../../engine/realMaterials';
import { attachPbrSet } from '../../engine/pbrLibrary';
import { attachWorldDetailPbr } from '../../engine/worldDetailPbr';
import {
  attachTurfMacroVariation,
  canvasTex,
  createStylizedPlasterTex,
  heightCanvasToNormalTex,
} from '../../engine/stylizedTextures';
import type { BuildingInfo, CampusContext } from '../types';

export const windowTimeUniform = { value: 0 };

/**
 * Injects world-space room-grid night emission variation into window glass materials
 * so continuous facade strips break into realistic lit, curtained-dim, and dark rooms
 * with gentle slow organic switching at zero extra draw calls.
 */
export function attachNightWindowRhythm(
  mat: THREE.MeshStandardMaterial,
  opts: { cellW?: number; cellH?: number; warmMix?: boolean } = {}
): THREE.MeshStandardMaterial {
  const cellW = opts.cellW ?? 3.4;
  const cellH = opts.cellH ?? 3.9;
  const warmMix = opts.warmMix ?? true;
  const prevCompile = mat.onBeforeCompile;
  const prevKeyFn = mat.customProgramCacheKey;
  mat.customProgramCacheKey = () => {
    const baseKey = prevKeyFn ? prevKeyFn.call(mat) : 'std';
    return `${baseKey}-night-win-stable-v5-${cellW}-${cellH}-${warmMix ? 1 : 0}`;
  };
  mat.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile.call(mat, shader, renderer);
    shader.uniforms.uWinTime = windowTimeUniform;
    shader.vertexShader =
      'varying vec3 vWinWorldPos;\nvarying vec3 vWinWorldNorm;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `
      #include <project_vertex>
      vec4 winWp = vec4(transformed, 1.0);
      vec3 winWn = objectNormal;
      #ifdef USE_INSTANCING
        winWp = instanceMatrix * winWp;
        winWn = mat3(instanceMatrix) * winWn;
      #endif
      winWp = modelMatrix * winWp;
      vec3 winWnRaw = mat3(modelMatrix) * winWn;
      winWn = dot(winWnRaw, winWnRaw) > 1e-6 ? normalize(winWnRaw) : vec3(0.0, 1.0, 0.0);
      vWinWorldNorm = winWn;
      vWinWorldPos = winWp.xyz + vec3(0.37, 0.23, 0.41) - winWn * 0.18;
      `
    );
    shader.fragmentShader =
      'uniform float uWinTime;\nvarying vec3 vWinWorldPos;\nvarying vec3 vWinWorldNorm;\n' + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `
      #include <emissivemap_fragment>
      {
        vec3 winN = dot(vWinWorldNorm, vWinWorldNorm) > 1e-6 ? normalize(vWinWorldNorm) : vec3(0.0, 1.0, 0.0);
        vec3 cellCoord = vWinWorldPos / vec3(${cellW.toFixed(2)}, ${cellH.toFixed(2)}, ${cellW.toFixed(2)});
        vec3 wCell = floor(cellCoord);
        vec3 wFrac = fract(cellCoord);

        // Purely world-space smooth Hermite/bilinear neighbor blend (100% view-invariant, zero camera-move flicker)
        vec3 sF = wFrac * wFrac * (3.0 - 2.0 * wFrac);
        float c000 = fract(sin(dot(wCell + vec3(0.0, 0.0, 0.0), vec3(127.1, 311.7, 74.7))) * 43758.5453);
        float c100 = fract(sin(dot(wCell + vec3(1.0, 0.0, 0.0), vec3(127.1, 311.7, 74.7))) * 43758.5453);
        float c010 = fract(sin(dot(wCell + vec3(0.0, 1.0, 0.0), vec3(127.1, 311.7, 74.7))) * 43758.5453);
        float c110 = fract(sin(dot(wCell + vec3(1.0, 1.0, 0.0), vec3(127.1, 311.7, 74.7))) * 43758.5453);
        float c001 = fract(sin(dot(wCell + vec3(0.0, 0.0, 1.0), vec3(127.1, 311.7, 74.7))) * 43758.5453);
        float c101 = fract(sin(dot(wCell + vec3(1.0, 0.0, 1.0), vec3(127.1, 311.7, 74.7))) * 43758.5453);
        float c011 = fract(sin(dot(wCell + vec3(0.0, 1.0, 1.0), vec3(127.1, 311.7, 74.7))) * 43758.5453);
        float c111 = fract(sin(dot(wCell + vec3(1.0, 1.0, 1.0), vec3(127.1, 311.7, 74.7))) * 43758.5453);
        float smoothLvl = mix(
          mix(mix(c000, c100, sF.x), mix(c010, c110, sF.x), sF.y),
          mix(mix(c001, c101, sF.x), mix(c011, c111, sF.x), sF.y),
          sF.z
        );
        float cellSelf = fract(sin(dot(wCell, vec3(269.5, 183.3, 421.1))) * 24634.6345);
        float macroWave = 0.5 + 0.5 * sin(vWinWorldPos.x * 0.055 + vWinWorldPos.z * 0.048 + sin(vWinWorldPos.y * 0.14) * 1.1);
        float blendNoise = clamp(smoothLvl * 0.62 + macroWave * 0.24 + cellSelf * 0.14, 0.0, 1.0);

        float roomU = clamp(abs(winN.x) > 0.5 ? wFrac.z : wFrac.x, 0.0, 1.0);
        float roomV = clamp(wFrac.y, 0.0, 1.0);
        float ceilLight = smoothstep(0.72, 0.88, roomV) * (1.0 - smoothstep(0.92, 0.99, roomV)) * 0.26;
        float backWall = mix(0.68, 1.0, smoothstep(0.08, 0.85, roomV));
        float frameDim = mix(0.62, 1.0, smoothstep(0.02, 0.10, roomU) * smoothstep(0.98, 0.90, roomU) * smoothstep(0.04, 0.14, roomV) * smoothstep(0.97, 0.88, roomV));
        float interiorDepth = clamp((backWall + ceilLight) * frameDim, 0.50, 1.28);

        float winLevel = mix(0.42, 1.12, smoothstep(0.08, 0.92, blendNoise));
        float tempBlend = smoothstep(0.22, 0.82, mix(macroWave, cellSelf, 0.45));
        vec3 winTint = ${
          warmMix
            ? 'mix(vec3(1.10, 0.85, 0.58), vec3(0.96, 0.97, 1.06), tempBlend)'
            : 'mix(vec3(0.91, 0.97, 1.07), vec3(1.07, 0.91, 0.74), tempBlend)'
        };
        totalEmissiveRadiance *= winLevel * interiorDepth * winTint;
      }
      `
    );
  };
  return mat;
}

export function box(w: number, h: number, d: number, x = 0, y = 0, z = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g;
}

export function mergeGeos(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let vo = 0;

  for (const g of geos) {
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const u = g.attributes.uv;
    const ix = g.index;
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nor.push(n ? n.getX(i) : 0, n ? n.getY(i) : 1, n ? n.getZ(i) : 0);
      uv.push(u ? u.getX(i) : 0, u ? u.getY(i) : 0);
    }
    if (ix) {
      for (let j = 0; j < ix.count; j++) idx.push(ix.getX(j) + vo);
    } else {
      for (let j = 0; j < p.count; j++) idx.push(j + vo);
    }
    vo += p.count;
    g.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setIndex(idx);
  return out;
}

export type InstTransform =
  | [number, number, number, number, number, number]
  | [number, number, number, number, number, number, number, number, number];

export function instG(geo: THREE.BufferGeometry, mat: THREE.Material, trs: InstTransform[]): THREE.InstancedMesh {
  const m = new THREE.InstancedMesh(geo, mat, trs.length);
  const d = new THREE.Object3D();
  trs.forEach((tr, i) => {
    d.position.set(tr[0], tr[1], tr[2]);
    d.rotation.set(tr[3], tr[4], tr[5]);
    if (tr.length === 9) d.scale.set(tr[6], tr[7], tr[8]);
    else d.scale.set(1, 1, 1);
    d.updateMatrix();
    m.setMatrixAt(i, d.matrix);
  });
  m.instanceMatrix.needsUpdate = true;
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export function addMergedMesh(
  parent: THREE.Object3D,
  geos: THREE.BufferGeometry[],
  mat: THREE.Material,
  castShadow = false,
  receiveShadow = true
): THREE.Mesh | null {
  if (!geos.length) return null;
  const m = new THREE.Mesh(mergeGeos(geos), mat);
  m.castShadow = castShadow;
  m.receiveShadow = receiveShadow;
  parent.add(m);
  return m;
}

export function createAshlarPbrSet(
  baseHex: string,
  lineHex: string,
  cols = 6,
  rows = 4,
  rx = 2,
  ry = 2
): { map: THREE.CanvasTexture; normalMap: THREE.DataTexture; roughnessMap: THREE.CanvasTexture } {
  const S = 512;
  const map = canvasTex(S, S, (g) => {
    g.fillStyle = baseHex;
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 180; i++) {
      const px = ((i * 73) % (S - 16)) + 4;
      const py = ((i * 131) % (S - 16)) + 4;
      g.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.012)' : 'rgba(38,44,54,0.010)';
      g.fillRect(px, py, 34, 18);
    }
    for (let i = 0; i < 900; i++) {
      const px = (i * 197) % S;
      const py = (i * 353) % S;
      g.fillStyle = i % 2 === 0 ? 'rgba(255,252,244,0.025)' : 'rgba(42,46,52,0.022)';
      g.fillRect(px, py, 2, 2);
    }
    g.strokeStyle = lineHex;
    g.lineWidth = 2.5;
    for (let c = 0; c <= cols; c++) {
      const x = (c * S) / cols;
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, S);
      g.stroke();
    }
    for (let r = 0; r <= rows; r++) {
      const y = (r * S) / rows;
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(S, y);
      g.stroke();
    }
  });
  const roughnessMap = canvasTex(
    S,
    S,
    (g) => {
      g.fillStyle = '#c8c8c8';
      g.fillRect(0, 0, S, S);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const v = 186 + (((r * 17 + c * 31) * 23) % 38);
          g.fillStyle = `rgb(${v},${v},${v})`;
          g.fillRect((c * S) / cols + 2, (r * S) / rows + 2, S / cols - 4, S / rows - 4);
        }
      }
      g.strokeStyle = '#ececec';
      g.lineWidth = 3;
      for (let c = 0; c <= cols; c++) {
        const x = (c * S) / cols;
        g.beginPath();
        g.moveTo(x, 0);
        g.lineTo(x, S);
        g.stroke();
      }
      for (let r = 0; r <= rows; r++) {
        const y = (r * S) / rows;
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(S, y);
        g.stroke();
      }
    },
    false
  );
  const hCanvas = document.createElement('canvas');
  hCanvas.width = S;
  hCanvas.height = S;
  const hg = hCanvas.getContext('2d')!;
  hg.fillStyle = '#d0d0d0';
  hg.fillRect(0, 0, S, S);
  for (let i = 0; i < 900; i++) {
    const px = (i * 197) % S;
    const py = (i * 353) % S;
    hg.fillStyle = i % 2 === 0 ? '#dcdcdc' : '#c0c0c0';
    hg.fillRect(px, py, 2, 2);
  }
  hg.strokeStyle = '#505050';
  hg.lineWidth = 3;
  for (let c = 0; c <= cols; c++) {
    const x = (c * S) / cols;
    hg.beginPath();
    hg.moveTo(x, 0);
    hg.lineTo(x, S);
    hg.stroke();
  }
  for (let r = 0; r <= rows; r++) {
    const y = (r * S) / rows;
    hg.beginPath();
    hg.moveTo(0, y);
    hg.lineTo(S, y);
    hg.stroke();
  }
  const normalMap = heightCanvasToNormalTex(hCanvas, 1.5);
  for (const t of [map, normalMap, roughnessMap]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rx, ry);
  }
  return { map, normalMap, roughnessMap };
}

export function createAshlarTex(baseHex: string, lineHex: string, cols = 6, rows = 4): THREE.CanvasTexture {
  return createAshlarPbrSet(baseHex, lineHex, cols, rows, 1, 1).map;
}

export interface StylePalette {
  whiteConcrete: THREE.MeshStandardMaterial;
  whitePanel: THREE.MeshStandardMaterial;
  warmSand: THREE.MeshStandardMaterial;
  slateGrey: THREE.MeshStandardMaterial;
  lightGranite: THREE.MeshStandardMaterial;
  darkGranite: THREE.MeshStandardMaterial;
  darkBoulder: THREE.MeshStandardMaterial;
  whiteJade: THREE.MeshStandardMaterial;
  terracotta: THREE.MeshStandardMaterial;
  darkGlass: THREE.MeshStandardMaterial;
  nightWindowGlass: THREE.MeshStandardMaterial;
  mullion: THREE.MeshStandardMaterial;
  canopyStone: THREE.MeshStandardMaterial;
  metalCoping: THREE.MeshStandardMaterial;
  roofMembrane: THREE.MeshStandardMaterial;
  warmLedStrip: THREE.MeshStandardMaterial;
  coolLedStrip: THREE.MeshStandardMaterial;
  crimsonSign: THREE.MeshStandardMaterial;
  cobaltSign: THREE.MeshStandardMaterial;
  bronze: THREE.MeshStandardMaterial;
  plazaStone: THREE.MeshStandardMaterial;
  plazaAccent: THREE.MeshStandardMaterial;
  asphaltApron: THREE.MeshStandardMaterial;
  hedgeGreen: THREE.MeshStandardMaterial;
  turfGreen: THREE.MeshStandardMaterial;
  aoSkirt: THREE.MeshBasicMaterial;
}

export function createStylePalette(ctx: CampusContext): StylePalette {
  const registerNight = (mat: THREE.MeshStandardMaterial, night: number) => {
    ctx.nightMats.push({ mat, night });
    return mat;
  };

  const panelPbr = createAshlarPbrSet('#e2e4e7', 'rgba(116, 124, 134, 0.28)', 4, 4, 3, 2);
  const granitePbr = createAshlarPbrSet('#c4c7c9', 'rgba(104, 110, 116, 0.34)', 3, 6, 2, 2);
  const plazaPbr = createAshlarPbrSet('#cfd4d8', 'rgba(118, 124, 134, 0.36)', 8, 8, 4, 4);
  const terraPbr = createAshlarPbrSet('#c9351e', 'rgba(98, 22, 12, 0.30)', 6, 2, 4, 1);

  const hedgeGreen = attachPbrSet(
    new THREE.MeshStandardMaterial({ color: 0x3f7024, roughness: 0.90, envMapIntensity: 0.22 }),
    'grass',
    { repeatX: 6, repeatY: 6, useDiff: false, normalScale: 0.32, roughness: 0.90 }
  );
  const turfGreen = attachTurfMacroVariation(
    attachPbrSet(
      new THREE.MeshStandardMaterial({ color: 0x46963a, roughness: 0.90, envMapIntensity: 0.20 }),
      'grass',
      { repeatX: 12, repeatY: 12, useDiff: true, colorTint: 0x46963a, normalScale: 0.32, roughness: 0.90 }
    ),
    0.022
  );
  ctx.grassMats.push(hedgeGreen, turfGreen);

  return {
    whiteConcrete: attachWorldDetailPbr(
      attachPbrSet(
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: createStylizedPlasterTex('#f0f2f4'),
          roughness: 0.76,
          envMapIntensity: 0.22,
        }),
        'plaster',
        { repeatX: 4, repeatY: 4, useDiff: false, normalScale: 0.28, roughness: 0.76 }
      ),
      { preset: 'stucco', tierGroup: 'core', worldScale: 0.22, normalStrength: 0.45, roughStrength: 0.26, albedoStrength: 0.17 }
    ),
    whitePanel: attachWorldDetailPbr(
      new THREE.MeshStandardMaterial({
        color: 0xf8fafd,
        map: panelPbr.map,
        normalMap: panelPbr.normalMap,
        normalScale: new THREE.Vector2(0.42, 0.42),
        roughnessMap: panelPbr.roughnessMap,
        roughness: 0.80,
        envMapIntensity: 0.22,
      }),
      { preset: 'stucco', tierGroup: 'full', worldScale: 0.24, normalStrength: 0.38, roughStrength: 0.24, albedoStrength: 0.14 }
    ),
    warmSand: attachWorldDetailPbr(
      attachPbrSet(
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: createStylizedPlasterTex('#e8e1d6'),
          roughness: 0.76,
          envMapIntensity: 0.20,
        }),
        'plaster',
        { repeatX: 4, repeatY: 4, useDiff: false, normalScale: 0.30, roughness: 0.76 }
      ),
      { preset: 'stucco', tierGroup: 'core', worldScale: 0.22, normalStrength: 0.46, roughStrength: 0.26, albedoStrength: 0.17 }
    ),
    slateGrey: attachWorldDetailPbr(
      attachPbrSet(
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: createStylizedPlasterTex('#8c9197'),
          roughness: 0.82,
          envMapIntensity: 0.20,
        }),
        'plaster',
        { repeatX: 4, repeatY: 4, useDiff: false, normalScale: 0.34, roughness: 0.82 }
      ),
      { preset: 'stucco', tierGroup: 'core', worldScale: 0.22, normalStrength: 0.44, roughStrength: 0.26, albedoStrength: 0.16 }
    ),
    lightGranite: attachWorldDetailPbr(
      attachPbrSet(
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: granitePbr.map,
          roughness: 0.74,
          envMapIntensity: 0.24,
        }),
        'granite',
        { repeatX: 6, repeatY: 6, useDiff: false, colorTint: 0xffffff, normalScale: 0.42, roughness: 0.74 }
      ),
      { preset: 'granite', tierGroup: 'core', worldScale: 0.34, normalStrength: 0.52, roughStrength: 0.28, albedoStrength: 0.20 }
    ),
    darkGranite: attachWorldDetailPbr(
      attachPbrSet(
        new THREE.MeshStandardMaterial({
          color: 0x7a8088,
          roughness: 0.82,
          envMapIntensity: 0.22,
        }),
        'granite',
        { repeatX: 5, repeatY: 5, useDiff: true, colorTint: 0x7a8088, normalScale: 0.46, roughness: 0.82 }
      ),
      { preset: 'granite', tierGroup: 'full', worldScale: 0.34, normalStrength: 0.54, roughStrength: 0.30, albedoStrength: 0.22 }
    ),
    darkBoulder: attachWorldDetailPbr(
      new THREE.MeshStandardMaterial({
        color: 0x545b61,
        roughness: 0.90,
        envMapIntensity: 0.16,
        flatShading: true,
      }),
      { preset: 'granite', tierGroup: 'full', worldScale: 0.45, normalStrength: 0.40, roughStrength: 0.24, albedoStrength: 0.16 }
    ),
    whiteJade: attachPbrSet(
      new THREE.MeshStandardMaterial({
        color: 0xf4f7f8,
        roughness: 0.28,
        metalness: 0.08,
        envMapIntensity: 0.46,
      }),
      'marble',
      { repeatX: 2, repeatY: 2, useDiff: true, colorTint: 0xf4f7f8, normalScale: 0.20, roughness: 0.28 }
    ),
    terracotta: attachWorldDetailPbr(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: terraPbr.map,
        normalMap: terraPbr.normalMap,
        normalScale: new THREE.Vector2(0.38, 0.38),
        roughnessMap: terraPbr.roughnessMap,
        roughness: 0.56,
        metalness: 0.06,
        envMapIntensity: 0.24,
      }),
      { preset: 'stucco', tierGroup: 'full', worldScale: 0.28, normalStrength: 0.34, roughStrength: 0.24, albedoStrength: 0.12 }
    ),
    darkGlass: attachCleanGlassDepth(
      new THREE.MeshStandardMaterial({
        color: 0x162f46,
        roughness: 0.04,
        metalness: 0.28,
        envMapIntensity: 1.48,
      })
    ),
    nightWindowGlass: attachCleanGlassDepth(
      attachNightWindowRhythm(
        registerNight(
          new THREE.MeshStandardMaterial({
            color: 0x162f46,
            roughness: 0.04,
            metalness: 0.28,
            envMapIntensity: 1.42,
            emissive: new THREE.Color(0xffc96b),
            emissiveIntensity: 0,
          }),
          1.42
        ),
        { cellW: 3.4, cellH: 3.9, warmMix: true }
      )
    ),
    mullion: new THREE.MeshStandardMaterial({
      color: 0x26303d,
      roughness: 0.42,
      metalness: 0.35,
      envMapIntensity: 0.42,
    }),
    canopyStone: attachWorldDetailPbr(
      attachPbrSet(
        new THREE.MeshStandardMaterial({
          color: 0xdfe2e5,
          roughness: 0.70,
          envMapIntensity: 0.22,
        }),
        'plaster',
        { repeatX: 3, repeatY: 3, useDiff: false, normalScale: 0.28, roughness: 0.70 }
      ),
      { preset: 'granite', tierGroup: 'core', worldScale: 0.34, normalStrength: 0.46, roughStrength: 0.26, albedoStrength: 0.16 }
    ),
    metalCoping: attachWorldDetailPbr(
      new THREE.MeshStandardMaterial({
        color: 0x67707a,
        roughness: 0.44,
        metalness: 0.50,
        envMapIntensity: 0.55,
      }),
      { preset: 'trim', tierGroup: 'full', worldScale: 0.90, normalStrength: 0.08, roughStrength: 0.18, albedoStrength: 0.0 }
    ),
    roofMembrane: attachWorldDetailPbr(
      attachPbrSet(
        new THREE.MeshStandardMaterial({
          color: 0xd0d5da,
          roughness: 0.86,
          envMapIntensity: 0.18,
        }),
        'roof',
        { repeatX: 6, repeatY: 6, useDiff: true, colorTint: 0xd0d5da, normalScale: 0.36, roughness: 0.86 }
      ),
      { preset: 'granite', tierGroup: 'full', worldScale: 0.38, normalStrength: 0.24, roughStrength: 0.22, albedoStrength: 0.10 }
    ),
    warmLedStrip: registerNight(
      new THREE.MeshStandardMaterial({
        color: 0xffe4ad,
        emissive: new THREE.Color(0xffb444),
        emissiveIntensity: 0,
        roughness: 0.42,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      1.65
    ),
    coolLedStrip: registerNight(
      new THREE.MeshStandardMaterial({
        color: 0xf7f9fc,
        emissive: new THREE.Color(0xfff5e0),
        emissiveIntensity: 0,
        roughness: 0.42,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      1.55
    ),
    crimsonSign: registerNight(
      new THREE.MeshStandardMaterial({
        color: 0xc62820,
        emissive: new THREE.Color(0xe6452e),
        emissiveIntensity: 0,
        roughness: 0.52,
      }),
      1.05
    ),
    cobaltSign: new THREE.MeshStandardMaterial({
      color: 0x184b8e,
      roughness: 0.42,
    }),
    bronze: attachWorldDetailPbr(
      registerNight(
        new THREE.MeshStandardMaterial({
          color: 0xb2894e,
          roughness: 0.38,
          metalness: 0.60,
          envMapIntensity: 0.72,
          emissive: new THREE.Color(0xc99242),
          emissiveIntensity: 0,
        }),
        0.45
      ),
      { preset: 'trim', tierGroup: 'full', worldScale: 1.10, normalStrength: 0.06, roughStrength: 0.16, albedoStrength: 0.0 }
    ),
    plazaStone: (() => {
      const pm = attachPbrSet(
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: plazaPbr.map,
          roughness: 0.76,
          metalness: 0.04,
          envMapIntensity: 0.26,
        }),
        'granite',
        { repeatX: 12, repeatY: 12, useDiff: false, colorTint: 0xffffff, normalScale: 0.36, roughness: 0.74 }
      );
      const uWet = ctx.roadWetUniforms;
      if (uWet) {
        const prevCompile = pm.onBeforeCompile;
        const prevKey = pm.customProgramCacheKey;
        pm.customProgramCacheKey = () => `${prevKey ? prevKey.call(pm) : 'std'}-plaza-wet-sheen-v1`;
        pm.onBeforeCompile = (shader, renderer) => {
          if (prevCompile) prevCompile.call(pm, shader, renderer);
          shader.uniforms.uRoadWet = uWet.uRoadWet;
          shader.uniforms.uHorizonCol = uWet.uHorizonCol;
          shader.uniforms.uSunDir = uWet.uSunDir;
          shader.vertexShader = 'varying vec3 vPlazaW;\n' + shader.vertexShader;
          shader.vertexShader = shader.vertexShader.replace(
            '#include <project_vertex>',
            `#include <project_vertex>\nvPlazaW = (modelMatrix * vec4(transformed, 1.0)).xyz;\n`
          );
          shader.fragmentShader =
            `uniform float uRoadWet;\nuniform vec3 uHorizonCol;\nuniform vec3 uSunDir;\nvarying vec3 vPlazaW;\n` +
            shader.fragmentShader;
          shader.fragmentShader = shader.fragmentShader.replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>\nfloat pWet = clamp(uRoadWet * 0.55, 0.0, 0.52);\nif (pWet > 0.01) { roughnessFactor = mix(roughnessFactor, 0.14, pWet); }\n`
          );
          shader.fragmentShader = shader.fragmentShader.replace(
            '#include <tonemapping_fragment>',
            `if (uRoadWet > 0.01) {\n  vec3 pv = normalize(cameraPosition - vPlazaW);\n  float pFres = pow(1.0 - clamp(pv.y, 0.0, 1.0), 3.4);\n  vec3 pRefl = reflect(-pv, vec3(0.0, 1.0, 0.0));\n  float pSun = pow(max(dot(pRefl, normalize(uSunDir)), 0.0), 12.0);\n  float pMask = 0.42 + 0.58 * sin(vPlazaW.x * 0.17) * cos(vPlazaW.z * 0.19);\n  float pAmt = clamp(uRoadWet * 0.42, 0.0, 0.44) * pMask;\n  gl_FragColor.rgb += uHorizonCol * (0.28 + 0.95 * pSun) * (0.12 + 0.88 * pFres) * pAmt;\n}\n#include <tonemapping_fragment>`
          );
        };
      }
      return attachWorldDetailPbr(pm, {
        preset: 'paver',
        tierGroup: 'core',
        worldScale: 0.42,
        normalStrength: 0.54,
        roughStrength: 0.30,
        albedoStrength: 0.22,
      });
    })(),
    plazaAccent: attachWorldDetailPbr(
      new THREE.MeshStandardMaterial({
        color: 0x9299a1,
        roughness: 0.86,
        envMapIntensity: 0.20,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      { preset: 'paver', tierGroup: 'core', worldScale: 0.42, normalStrength: 0.46, roughStrength: 0.26, albedoStrength: 0.18 }
    ),
    asphaltApron: attachPbrSet(
      new THREE.MeshStandardMaterial({
        color: 0x6c7078,
        roughness: 0.88,
        envMapIntensity: 0.22,
      }),
      'asphalt',
      { repeatX: 8, repeatY: 8, useDiff: true, colorTint: 0x6c7078, normalScale: 0.44, roughness: 0.88 }
    ),
    hedgeGreen,
    turfGreen,
    aoSkirt: new THREE.MeshBasicMaterial({
      color: 0x1e2228,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  };
}

/**
 * Generates a chamfered hollow rectangular picture-frame (local XY centered, Z in [0, depth]).
 */
export function buildBeveledFrame(
  outerW: number,
  outerH: number,
  borderW: number,
  borderH: number,
  depth: number,
  bevel = 0.25
): THREE.BufferGeometry {
  const hw = outerW / 2;
  const hh = outerH / 2;
  const iw = hw - borderW;
  const ih = hh - borderH;

  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw, hh);
  shape.lineTo(-hw, hh);
  shape.closePath();

  const hole = new THREE.Path();
  hole.moveTo(-iw, -ih);
  hole.lineTo(iw, -ih);
  hole.lineTo(iw, ih);
  hole.lineTo(-iw, ih);
  hole.closePath();
  shape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.1, depth - bevel * 2),
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
    curveSegments: 1,
  });
  geo.translate(0, 0, bevel);
  return geo;
}

export interface RecessedBayOptions {
  /** Center position of the wall face */
  cx: number;
  cz: number;
  /** Outward face normal unit direction in XZ (+Z=south, -Z=north, +X=east, -X=west) */
  normal: 'N' | 'S' | 'E' | 'W';
  /** Total span width of the window zone */
  spanW: number;
  /** Bottom Y and top Y of window opening */
  y0: number;
  y1: number;
  /** Number of window panes across spanW */
  bays: number;
  /** Glass recess depth behind outer face */
  recess?: number;
  /** Width of pier between panes (0 = continuous curtain wall with mullions only) */
  pierW?: number;
  mullionW?: number;
  includeGlass?: boolean;
}

/**
 * Appends recessed glazing, dark interior mullions, and optional solid masonry piers
 * directly into batched geometry arrays (zero extra draw calls).
 */
export function buildRecessedWindowWall(
  opts: RecessedBayOptions,
  out: {
    glass: THREE.BufferGeometry[];
    mullion: THREE.BufferGeometry[];
    piers?: THREE.BufferGeometry[];
  }
) {
  const {
    cx,
    cz,
    normal,
    spanW,
    y0,
    y1,
    bays,
    recess = 0.36,
    pierW = 0,
    mullionW = 0.09,
    includeGlass = true,
  } = opts;
  const h = y1 - y0;
  const yc = (y0 + y1) / 2;
  const horiz = normal === 'N' || normal === 'S';
  const sgn = normal === 'S' || normal === 'E' ? 1 : -1;
  const glassOffset = -sgn * (recess + 0.04);
  const mullionOffset = -sgn * (recess - 0.08);
  const pierOffset = -sgn * (recess * 0.45);

  const addBoxOriented = (
    arr: THREE.BufferGeometry[],
    u: number,
    y: number,
    off: number,
    wAlong: number,
    hh: number,
    dNorm: number
  ) => {
    if (horiz) arr.push(box(wAlong, hh, dNorm, cx + u, y, cz + off));
    else arr.push(box(dNorm, hh, wAlong, cx + off, y, cz + u));
  };

  if (includeGlass) {
    // Inset glass vertically & horizontally strictly inside mullions and 2cm behind mullion back face (zero coplanar flicker!)
    const glassH = Math.max(0.08, h - 0.23);
    const glassW = Math.max(0.08, spanW - 0.12);
    addBoxOriented(out.glass, 0, yc, glassOffset, glassW, glassH, 0.06);
  }

  // Sill & head mullions inset slightly inside opening so top/bottom never Z-fight spandrels at y0 / y1
  addBoxOriented(out.mullion, 0, y0 + 0.068, mullionOffset, spanW, 0.12, 0.14);
  addBoxOriented(out.mullion, 0, y1 - 0.068, mullionOffset, spanW, 0.12, 0.14);

  const step = spanW / bays;
  const vH = Math.max(0.08, h - 0.02);
  for (let i = 0; i <= bays; i++) {
    const u = -spanW / 2 + i * step;
    if (pierW > 0 && out.piers && i > 0 && i < bays) {
      addBoxOriented(out.piers, u, yc, pierOffset, pierW, h, recess);
    } else {
      addBoxOriented(out.mullion, u, yc, mullionOffset, mullionW, vH, 0.14);
    }
  }
}

export function buildVerticalFins(mat: THREE.Material, trs: InstTransform[]): THREE.InstancedMesh {
  return instG(box(1, 1, 1, 0, 0, 0), mat, trs);
}

export function buildContactAOApron(
  w: number,
  d: number,
  margin: number,
  x: number,
  z: number,
  mat: THREE.Material,
  y = 0.03
): THREE.Mesh {
  const g = new THREE.PlaneGeometry(w + margin * 2, d + margin * 2);
  g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, mat);
  m.position.set(x, y, z);
  m.renderOrder = 1;
  return m;
}

export function registerBuilding(
  ctx: CampusContext,
  parent: THREE.Object3D,
  pickTarget: THREE.Object3D,
  info: BuildingInfo,
  x: number,
  z: number,
  w: number,
  d: number,
  h: number,
  labelY = h + 3,
  skipDefaultAABB = false
) {
  pickTarget.userData.info = info;
  ctx.pickables.push(pickTarget);
  ctx.blockers.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, h });
  if (!skipDefaultAABB) {
    ctx.collide.addAABB(x - w / 2, x + w / 2, z - d / 2, z + d / 2, h, info.name);
  }
  ctx.labels.push({ name: info.name, x, y: labelY, z });
  if (!pickTarget.parent) parent.add(pickTarget);
}

/**
 * Adds a pale waterproof roof membrane deck framed by 4-sided raised parapet walls (女儿墙)
 * and a slim metallic perimeter coping rim, eliminating solid-dark flat roof caps.
 */
export function addParapetRoof(
  cx: number,
  cz: number,
  bw: number,
  bd: number,
  topY: number,
  geos: { parapet: THREE.BufferGeometry[]; roof: THREE.BufferGeometry[]; coping: THREE.BufferGeometry[] },
  opts: { parapetH?: number; parapetT?: number; copingH?: number; overhang?: number } = {}
) {
  const pH = opts.parapetH ?? 0.88;
  const pT = opts.parapetT ?? 0.44;
  const cH = opts.copingH ?? 0.14;
  const ov = opts.overhang ?? 0.12;
  const ow = bw + ov * 2;
  const od = bd + ov * 2;

  geos.roof.push(box(Math.max(0.4, ow - pT * 1.4), 0.14, Math.max(0.4, od - pT * 1.4), cx, topY + 0.07, cz));

  const pCy = topY + pH / 2;
  const ewParapetLen = Math.max(0.1, od - pT * 2);
  geos.parapet.push(box(ow, pH, pT, cx, pCy, cz - od / 2 + pT / 2));
  geos.parapet.push(box(ow, pH, pT, cx, pCy, cz + od / 2 - pT / 2));
  geos.parapet.push(box(pT, pH, ewParapetLen, cx - ow / 2 + pT / 2, pCy, cz));
  geos.parapet.push(box(pT, pH, ewParapetLen, cx + ow / 2 - pT / 2, pCy, cz));

  const cCy = topY + pH + cH / 2;
  const cW = pT + 0.12;
  const ewCopingLen = Math.max(0.1, od - pT * 2 - 0.12);
  geos.coping.push(box(ow + 0.12, cH, cW, cx, cCy, cz - od / 2 + pT / 2));
  geos.coping.push(box(ow + 0.12, cH, cW, cx, cCy, cz + od / 2 - pT / 2));
  geos.coping.push(box(cW, cH, ewCopingLen, cx - ow / 2 + pT / 2, cCy, cz));
  geos.coping.push(box(cW, cH, ewCopingLen, cx + ow / 2 - pT / 2, cCy, cz));
}

/**
 * Adds realistic rooftop MEP equipment (stair bulkheads, HVAC chiller units, exhaust vents & skylights)
 * inside a parapet roof footprint so aerial and elevated views read like real architectural photography.
 */
export function addRoofMepPack(
  cx: number,
  cz: number,
  bw: number,
  bd: number,
  roofY: number,
  geos: { body: THREE.BufferGeometry[]; frame: THREE.BufferGeometry[] }
) {
  if (bw < 14 || bd < 14) return;
  const offX = bw * 0.24;
  const offZ = bd * 0.22;
  // Staircase / elevator bulkhead penthouse
  geos.body.push(box(Math.min(7.5, bw * 0.16), 2.8, Math.min(6.0, bd * 0.14), cx - offX, roofY + 1.4, cz - offZ));
  geos.frame.push(box(Math.min(7.9, bw * 0.17), 0.22, Math.min(6.4, bd * 0.15), cx - offX, roofY + 2.88, cz - offZ));
  // Paired HVAC chiller housings + exhaust fan ducts
  const nUnits = bw >= 50 ? 3 : 2;
  for (let i = 0; i < nUnits; i++) {
    const ux = cx + offX - (nUnits - 1) * 2.4 + i * 4.8;
    geos.body.push(box(3.4, 1.35, 2.2, ux, roofY + 0.675, cz + offZ));
    geos.frame.push(box(2.8, 0.24, 1.6, ux, roofY + 1.46, cz + offZ));
  }
}

export interface ZoneAffineSpec {
  oldCx: number;
  oldCz: number;
  newCx: number;
  newCz: number;
  sx: number;
  sy: number;
  sz: number;
}

/**
 * Builds an existing finely-sculpted campus building module in its clean legacy coordinate space
 * and maps both its Three.js Group AND every registered collider, blocker, label, and tree
 * atomically into true 1:1 survey metric space — preserving 100% of doors, storefronts, signs,
 * awnings, and interior colliders without risking manual edit drift.
 */
export function runInZoneSpace(
  ctx: CampusContext,
  parent: THREE.Object3D,
  spec: ZoneAffineSpec,
  fn: (scopedCtx: CampusContext, zoneGroup: THREE.Group) => void
): THREE.Group {
  const zoneGroup = new THREE.Group();
  zoneGroup.position.set(spec.newCx - spec.oldCx * spec.sx, 0, spec.newCz - spec.oldCz * spec.sz);
  zoneGroup.scale.set(spec.sx, spec.sy, spec.sz);
  parent.add(zoneGroup);

  const mapX = (x: number) => spec.newCx + (x - spec.oldCx) * spec.sx;
  const mapZ = (z: number) => spec.newCz + (z - spec.oldCz) * spec.sz;
  const mapY = (y: number) => y * spec.sy;

  const baseCol = ctx.collide;
  const collideProxy: CampusContext['collide'] = {
    ...baseCol,
    addAABB: (x0, x1, z0, z1, h, tag, y0) =>
      baseCol.addAABB(
        Math.min(mapX(x0), mapX(x1)),
        Math.max(mapX(x0), mapX(x1)),
        Math.min(mapZ(z0), mapZ(z1)),
        Math.max(mapZ(z0), mapZ(z1)),
        mapY(h),
        tag,
        typeof y0 === 'number' ? mapY(y0) : undefined
      ),
    addPlatform: (x0, x1, z0, z1, topY, tag) =>
      baseCol.addPlatform(
        Math.min(mapX(x0), mapX(x1)),
        Math.max(mapX(x0), mapX(x1)),
        Math.min(mapZ(z0), mapZ(z1)),
        Math.max(mapZ(z0), mapZ(z1)),
        mapY(topY),
        tag
      ),
    addSafe: (x, z, tag) => baseCol.addSafe(mapX(x), mapZ(z), tag),
  };

  const blockersProxy = {
    push: (...items: CampusContext['blockers']) =>
      ctx.blockers.push(
        ...items.map((b) => ({
          minX: Math.min(mapX(b.minX), mapX(b.maxX)),
          maxX: Math.max(mapX(b.minX), mapX(b.maxX)),
          minZ: Math.min(mapZ(b.minZ), mapZ(b.maxZ)),
          maxZ: Math.max(mapZ(b.minZ), mapZ(b.maxZ)),
          h: mapY(b.h),
        }))
      ),
  } as unknown as CampusContext['blockers'];

  const labelsProxy = {
    push: (...items: CampusContext['labels']) =>
      ctx.labels.push(
        ...items.map((lb) => ({
          ...lb,
          x: mapX(lb.x),
          y: Math.min(54, Math.max(4, mapY(lb.y))),
          z: mapZ(lb.z),
        }))
      ),
  } as unknown as CampusContext['labels'];

  const treesProxy = {
    push: (...items: CampusContext['extraTrees']) =>
      ctx.extraTrees.push(
        ...items.map((tr): [number, number, number?] => [mapX(tr[0]), mapZ(tr[1]), tr[2]])
      ),
  } as unknown as CampusContext['extraTrees'];

  const scopedCtx: CampusContext = {
    ...ctx,
    collide: collideProxy,
    blockers: blockersProxy,
    labels: labelsProxy,
    extraTrees: treesProxy,
  };

  fn(scopedCtx, zoneGroup);
  return zoneGroup;
}

/**
 * Builds a single continuous watertight extruded quad-strip ribbon mesh along a CatmullRom path.
 * Eliminates jagged box-segment steps, corner gaps, and overlapping coplanar Z-fighting speckles.
 */
export function buildRibbonStripGeo(
  pts: Array<[number, number]>,
  width: number,
  yTop: number,
  thick = 0.155,
  segments = 48
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0, z)));
  const sPts = curve.getPoints(segments);
  const n = sPts.length;
  const hw = width * 0.5;
  const yBot = yTop - thick;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const normalsXZ: Array<[number, number]> = [];
  const arcLen: number[] = [0];
  for (let i = 0; i < n; i++) {
    if (i > 0) arcLen.push(arcLen[i - 1] + sPts[i].distanceTo(sPts[i - 1]));
    const pPrev = sPts[Math.max(0, i - 1)];
    const pNext = sPts[Math.min(n - 1, i + 1)];
    const dx = pNext.x - pPrev.x;
    const dz = pNext.z - pPrev.z;
    const len = Math.hypot(dx, dz) || 1;
    normalsXZ.push([-dz / len, dx / len]);
  }

  // Top face vertices: 2 per cross-section (left, right)
  for (let i = 0; i < n; i++) {
    const p = sPts[i];
    const [nx, nz] = normalsXZ[i];
    const vCoord = arcLen[i] / Math.max(4, width);
    positions.push(p.x - nx * hw, yTop, p.z - nz * hw);
    uvs.push(0, vCoord);
    positions.push(p.x + nx * hw, yTop, p.z + nz * hw);
    uvs.push(1, vCoord);
  }
  for (let i = 0; i < n - 1; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, d, a, d, c);
  }

  // Side curb skirts (left & right) down to yBot so road has crisp solid edges
  const baseLeft = positions.length / 3;
  for (let i = 0; i < n; i++) {
    const p = sPts[i];
    const [nx, nz] = normalsXZ[i];
    const vCoord = arcLen[i] / 8;
    positions.push(p.x - nx * hw, yTop, p.z - nz * hw);
    uvs.push(0, vCoord);
    positions.push(p.x - nx * hw, yBot, p.z - nz * hw);
    uvs.push(0.2, vCoord);
  }
  for (let i = 0; i < n - 1; i++) {
    const a = baseLeft + i * 2;
    indices.push(a, a + 2, a + 3, a, a + 3, a + 1);
  }

  const baseRight = positions.length / 3;
  for (let i = 0; i < n; i++) {
    const p = sPts[i];
    const [nx, nz] = normalsXZ[i];
    const vCoord = arcLen[i] / 8;
    positions.push(p.x + nx * hw, yTop, p.z + nz * hw);
    uvs.push(0, vCoord);
    positions.push(p.x + nx * hw, yBot, p.z + nz * hw);
    uvs.push(0.2, vCoord);
  }
  for (let i = 0; i < n - 1; i++) {
    const a = baseRight + i * 2;
    indices.push(a, a + 1, a + 3, a, a + 3, a + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates crisp non-overlapping edge lines and dashed centerline markings along a CatmullRom ribbon.
 */
export function buildRibbonMarkingsGeos(
  pts: Array<[number, number]>,
  width: number,
  y: number,
  segments = 48,
  opts?: {
    lineWidth?: number;
    edgeInset?: number;
    dashLen?: number;
    dashGap?: number;
    skipCenterDash?: (x: number, z: number) => boolean;
    skipEdge?: (x: number, z: number, side: -1 | 1) => boolean;
  }
): { edges: THREE.BufferGeometry[]; dashes: THREE.BufferGeometry[] } {
  const curve = new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, 0, z)));
  const sPts = curve.getPoints(segments);
  const n = sPts.length;
  const lw = opts?.lineWidth ?? 0.16;
  const edgeOff = width * 0.5 - (opts?.edgeInset ?? 0.42);
  const dashLen = opts?.dashLen ?? 3.2;
  const dashPeriod = dashLen + (opts?.dashGap ?? 4.6);

  const edges: THREE.BufferGeometry[] = [];
  const dashes: THREE.BufferGeometry[] = [];
  const pushQuad = (
    target: THREE.BufferGeometry[],
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    nx0: number,
    nz0: number,
    nx1: number,
    nz1: number,
    hw: number
  ) => {
    const pos = new Float32Array([
      x0 - nx0 * hw, y, z0 - nz0 * hw,
      x0 + nx0 * hw, y, z0 + nz0 * hw,
      x1 + nx1 * hw, y, z1 + nz1 * hw,
      x0 - nx0 * hw, y, z0 - nz0 * hw,
      x1 + nx1 * hw, y, z1 + nz1 * hw,
      x1 - nx1 * hw, y, z1 - nz1 * hw,
    ]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.computeVertexNormals();
    target.push(g);
  };

  const normalsXZ: Array<[number, number]> = [];
  let accDist = 0;
  for (let i = 0; i < n; i++) {
    const pPrev = sPts[Math.max(0, i - 1)];
    const pNext = sPts[Math.min(n - 1, i + 1)];
    const dx = pNext.x - pPrev.x;
    const dz = pNext.z - pPrev.z;
    const len = Math.hypot(dx, dz) || 1;
    normalsXZ.push([-dz / len, dx / len]);
  }
  for (let i = 0; i < n - 1; i++) {
    const p0 = sPts[i];
    const p1 = sPts[i + 1];
    const [nx0, nz0] = normalsXZ[i];
    const [nx1, nz1] = normalsXZ[i + 1];
    const mx = (p0.x + p1.x) * 0.5;
    const mz = (p0.z + p1.z) * 0.5;
    const segLen = p0.distanceTo(p1);
    for (const sd of [-1, 1] as const) {
      if (opts?.skipEdge?.(mx, mz, sd)) continue;
      pushQuad(
        edges,
        p0.x + nx0 * sd * edgeOff,
        p0.z + nz0 * sd * edgeOff,
        p1.x + nx1 * sd * edgeOff,
        p1.z + nz1 * sd * edgeOff,
        nx0, nz0, nx1, nz1, lw * 0.5
      );
    }
    const phase = accDist % dashPeriod;
    if (phase < dashLen && !(opts?.skipCenterDash?.(mx, mz))) {
      pushQuad(dashes, p0.x, p0.z, p1.x, p1.z, nx0, nz0, nx1, nz1, lw * 0.56);
    }
    accDist += segLen;
  }
  return { edges, dashes };
}
