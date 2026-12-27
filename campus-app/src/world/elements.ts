import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { AtlasBatcher } from '../engine/atlasBatch';
import {
  canvasTex,
  createBarkPbrSet,
  createGlowSpriteTex,
  createLeafCardTex,
  createPoplarSprayTex,
  createPrcFlagTex,
  createSoftLightPoolTex,
} from '../engine/stylizedTextures';
import { SpatialZoneStreamer, type ZoneStreamerStats } from '../engine/zoneStreamer';
import { yieldToMain } from '../engine/stylizedSky';
import { box, mergeGeos } from './buildings';
import { buildSportsFields } from './buildings/sportsFields';
import { buildXiangsiLakeLandscape } from './buildings/xiangsiLake';
import { attachHeroGlb } from './heroModelLoader';
import { buildKunlunRange } from './kunlunRange';
import {
  buildings,
  campusWaterBodies,
  EAST_DORM_SW_CURVE_PTS,
  EAST_DORM_SW_CURVE_W,
  isOnAnyRoad,
  landmarks,
  NE_CURVE_PTS,
  NE_CURVE_W,
  roads,
  SE_CURVE_PTS,
  SE_CURVE_W,
  WATER_Y,
  WEST_SOUTH_CURVE_PTS,
  WEST_SOUTH_CURVE_W,
  xiangsiLakePts,
} from './layout';
import { buildMediastormBotanyForest, type BotanyForestHandle } from './botanyAdapter';
import { buildMediastormTargaRoadster } from './targaAdapter';
import {
  buildCampusVehicle,
  getVehicleContactShadowMat,
  VEHICLE_ORDER,
  VEHICLE_SPECS,
  type BuiltCampusVehicle,
} from './campusVehicles';
import {
  buildSplineLoftHull,
  makeVehicleClearcoat,
  makeVehicleGlass,
} from '../engine/vehicleFinish';
import type { CampusContext, QualityConfig, VehicleKind, WeatherMode } from './types';

function createRealisticTrunkGeo(): THREE.BufferGeometry {
  const main = new THREE.CylinderGeometry(0.16, 0.30, 2.6, 7);
  main.translate(0, 1.3, 0);
  const limbs: THREE.BufferGeometry[] = [main];
  const limbSpecs: Array<[number, number, number, number]> = [
    [0.52, 0.15, 2.25, 1.7],
    [-0.48, 2.2, 2.15, 1.65],
    [0.44, 4.3, 2.35, 1.55],
  ];
  for (const [tilt, yaw, baseY, len] of limbSpecs) {
    const b = new THREE.CylinderGeometry(0.06, 0.13, len, 5);
    b.translate(0, len * 0.5, 0);
    b.rotateZ(tilt);
    b.rotateY(yaw);
    b.translate(0, baseY, 0);
    limbs.push(b);
  }
  return mergeGeos(limbs);
}

function createGradientCanopyGeo(): THREE.BufferGeometry {
  // Multi-tiered intersecting botanical leaf-card planes (alphaTest cutout) with natural crown AO vertex colors
  const cards: Array<[number, number, number, number, number, number, number]> = [
    [0.0, 3.85, 0.0, 2.65, 2.35, 0.08, 0.0],
    [0.0, 3.85, 0.0, 2.65, 2.35, -0.1, Math.PI / 3],
    [0.0, 3.85, 0.0, 2.65, 2.35, 0.09, (2 * Math.PI) / 3],
    [0.68, 4.45, 0.35, 1.95, 1.85, 0.24, 0.5],
    [-0.72, 4.35, -0.32, 1.95, 1.85, -0.22, 1.7],
    [0.15, 5.18, -0.12, 1.85, 1.75, 0.35, 2.3],
    [-0.42, 3.38, 0.65, 1.75, 1.65, -0.28, 0.9],
    [0.54, 3.42, -0.62, 1.75, 1.65, 0.26, 2.8],
    [0.0, 4.25, 0.0, 2.8, 2.8, Math.PI / 2 - 0.14, 0.4],
    [0.0, 5.05, 0.0, 2.1, 2.1, Math.PI / 2 + 0.12, 1.9],
  ];
  const planes = cards.map(([tx, ty, tz, w, h, rx, ry]) => {
    const p = new THREE.PlaneGeometry(w, h);
    p.rotateX(rx);
    p.rotateY(ry);
    p.translate(tx, ty, tz);
    return p;
  });
  const geo = mergeGeos(planes);
  const pos = geo.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const norms = new Float32Array(pos.count * 3);
  const cTop = new THREE.Color('#ffffff');
  const cMid = new THREE.Color('#c8d4b8');
  const cBot = new THREE.Color('#5a6b54');
  const tmp = new THREE.Color();
  const nTmp = new THREE.Vector3();

  // Spherical outward normals from crown center (0, 4.10, 0) so crossed leaf-cards
  // shade as a soft volumetric canopy instead of flat intersecting planes.
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const tY = THREE.MathUtils.clamp((vy - 2.3) / 3.9, 0, 1);
    const radAO = THREE.MathUtils.clamp(Math.hypot(vx, vz) / 1.55, 0.28, 1.0);
    const ao = THREE.MathUtils.clamp(tY * 0.72 + radAO * 0.28, 0, 1);
    if (ao < 0.5) tmp.copy(cBot).lerp(cMid, ao * 2);
    else tmp.copy(cMid).lerp(cTop, (ao - 0.5) * 2);
    cols[i * 3] = tmp.r;
    cols[i * 3 + 1] = tmp.g;
    cols[i * 3 + 2] = tmp.b;

    nTmp.set(vx * 0.92, (vy - 4.05) * 0.75 + 0.35, vz * 0.92).normalize();
    norms[i * 3] = nTmp.x;
    norms[i * 3 + 1] = nTmp.y;
    norms[i * 3 + 2] = nTmp.z;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(norms, 3));
  return geo;
}

export interface ElementsController {
  applyQuality: (cfg: QualityConfig) => void;
  updateWeather: (weather: WeatherMode) => void;
  updateNight: (nightF: number, weather: WeatherMode, sunCol?: THREE.Color) => void;
  setStaticDecorVisible: (visible: boolean) => void;
  updateStreamer?: (cam: THREE.PerspectiveCamera) => void;
  zoneStats?: () => ZoneStreamerStats;
  readyPromise?: Promise<void>;
}

export function buildCampusElements(ctx: CampusContext): ElementsController {
  const g = new THREE.Group();
  g.name = 'elements_static_decor';
  ctx.scene.add(g);
  const keepInRealGroup = new THREE.Group();
  keepInRealGroup.name = 'elements_keep_in_real';
  ctx.scene.add(keepInRealGroup);

  let seed = 7;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };

  function inst(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    transforms: Array<[number, number, number, number?, number?, number?, number?, number?, number?]>,
    colors?: THREE.Color[]
  ) {
    const m = new THREE.InstancedMesh(geo, mat, transforms.length);
    const d = new THREE.Object3D();
    transforms.forEach((tr, i) => {
      d.position.set(tr[0], tr[1], tr[2]);
      d.rotation.set(tr[3] || 0, tr[4] || 0, tr[5] || 0);
      d.scale.set(tr[6] || 1, tr[7] || 1, tr[8] || 1);
      d.updateMatrix();
      m.setMatrixAt(i, d.matrix);
      if (colors) m.setColorAt(i, colors[i]);
    });
    m.instanceMatrix.needsUpdate = true;
    if (colors && m.instanceColor) m.instanceColor.needsUpdate = true;
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  const updaters: Array<(t: number, dt: number) => void> = [];
  const windUniform = { value: 0 };
  const nightUniform = { value: 0 };
  const sunDirUniform = { value: new THREE.Vector3(0.55, 0.52, 0.65).normalize() };

  function attachWindSway(mat: THREE.MeshStandardMaterial, swayAmp = 0.085) {
    mat.customProgramCacheKey = () => `foliage-wind-sss-night-${swayAmp.toFixed(4)}`;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = windUniform;
      shader.uniforms.uNightF = nightUniform;
      shader.uniforms.uSunDir = sunDirUniform;
      shader.vertexShader = 'varying vec3 vLeafWorldPos;\nuniform float uWindTime;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        float swayPhase = 0.0;
        #ifdef USE_INSTANCING
          swayPhase = instanceMatrix[3][0] * 0.13 + instanceMatrix[3][2] * 0.17;
        #endif
        float swayH = max(0.0, position.y - 2.2);
        transformed.x += sin(uWindTime * 1.65 + swayPhase + position.y * 0.4) * swayH * ${swayAmp.toFixed(4)};
        transformed.z += cos(uWindTime * 1.28 + swayPhase * 1.3 + position.x * 0.5) * swayH * ${(swayAmp * 0.72).toFixed(4)};
        vec4 leafWp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          leafWp = instanceMatrix * leafWp;
        #endif
        vLeafWorldPos = (modelMatrix * leafWp).xyz;
        `
      );
      shader.fragmentShader =
        'varying vec3 vLeafWorldPos;\nuniform float uNightF;\nuniform vec3 uSunDir;\n' + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        float nightLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        vec3 moonCol = mix(vec3(nightLum), vec3(0.14, 0.22, 0.34), 0.55) * 0.42;
        diffuseColor.rgb = mix(diffuseColor.rgb, moonCol, uNightF * 0.86);
        `
      );
      // 逆光叶片次表面透射光（对齐「榕川大学」金黄/翠绿通透感）
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
        vec3 sViewDir = normalize(vLeafWorldPos - cameraPosition);
        float sssBack = pow(max(dot(sViewDir, normalize(uSunDir)), 0.0), 3.4);
        float sssSunUp = smoothstep(-0.02, 0.30, uSunDir.y) * (1.0 - uNightF);
        outgoingLight += diffuseColor.rgb * vec3(1.18, 1.06, 0.62) * sssBack * sssSunUp * 0.48;
        #include <opaque_fragment>
        `
      );
    };
  }

  function createLeafShadowDepthMat(map: THREE.Texture, swayAmp = 0.08): THREE.MeshDepthMaterial {
    const dm = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map,
      alphaTest: 0.44,
      side: THREE.DoubleSide,
    });
    dm.customProgramCacheKey = () => `foliage-depth-sway-${swayAmp.toFixed(4)}`;
    dm.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = windUniform;
      shader.vertexShader = 'uniform float uWindTime;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        float swayPhase = 0.0;
        #ifdef USE_INSTANCING
          swayPhase = instanceMatrix[3][0] * 0.13 + instanceMatrix[3][2] * 0.17;
        #endif
        float swayH = max(0.0, position.y - 2.2);
        transformed.x += sin(uWindTime * 1.65 + swayPhase + position.y * 0.4) * swayH * ${swayAmp.toFixed(4)};
        transformed.z += cos(uWindTime * 1.28 + swayPhase * 1.3 + position.x * 0.5) * swayH * ${(swayAmp * 0.72).toFixed(4)};
        `
      );
    };
    return dm;
  }

  // ---- 1. 风格化校园乔木（多层蓬松云团冠 + GPU 微风摇曳） ----
  let treePos: Array<[number, number, number?]> = [];
  roads.forEach((r) => {
    if (r.w < 8) return; // Narrow 6m N-S dorm alley roads keep sidewalks clear of street trees
    const inDormZone = r.x >= 290 && r.x <= 630 && r.dir === 'v';
    const spacing = inDormZone ? 36 : 28;
    const n = Math.floor(r.len / spacing);
    for (let i = 0; i <= n; i++) {
      const t = -r.len / 2 + i * spacing;
      if (r.dir === 'h') {
        treePos.push([r.x + t, r.z - r.w / 2 - 4.4]);
        treePos.push([r.x + t, r.z + r.w / 2 + 4.4]);
      } else {
        treePos.push([r.x - r.w / 2 - 4.4, r.z + t]);
        treePos.push([r.x + r.w / 2 + 4.4, r.z + t]);
      }
    }
  });
  xiangsiLakePts.forEach(([lx, lz]) => {
    const dx = lx - 448;
    const dz = lz - 238;
    const d = Math.hypot(dx, dz) || 1;
    treePos.push([lx + (dx / d) * 7.5, lz + (dz / d) * 7.5]);
  });
  // Move extra botany poplars BEFORE treePos.filter so ZERO trees bypass building/road clearance!
  // Removed [-28, -110] and [28, -110] which clipped directly into A1/A2 north corners!
  const extraBotanyPoplars: Array<[number, number, number?]> = [
    [-80, -198, 1.04], [76, -198, 1.04], [-82, -214, 1.0], [78, -214, 1.0],
    [-31, -158, 0.96], [31, -158, 0.96], [-22, -138, 0.94], [22, -138, 0.94],
    [-232, -118, 1.02], [160, -148, 1.0], [160, -64, 1.0],
    [176, 218, 1.08], [224, 218, 1.08], [178, 254, 1.05], [224, 254, 1.05],
  ];
  treePos = treePos.concat(ctx.extraTrees, extraBotanyPoplars);
  function pointInWater(px: number, pz: number, pad = 0): boolean {
    for (let wi = 0; wi < campusWaterBodies.length; wi++) {
      const poly = campusWaterBodies[wi].pts;
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const xi = poly[i][0];
        const zi = poly[i][1];
        const xj = poly[j][0];
        const zj = poly[j][1];
        const hit = zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-9) + xi;
        if (hit) inside = !inside;
        if (pad > 0) {
          const dx = xj - xi;
          const dz = zj - zi;
          const l2 = dx * dx + dz * dz || 1;
          const t = Math.max(0, Math.min(1, ((px - xi) * dx + (pz - zi) * dz) / l2));
          if (Math.hypot(px - (xi + dx * t), pz - (zi + dz * t)) < pad) return true;
        }
      }
      if (inside) return true;
    }
    return false;
  }

  treePos = treePos.filter((p) => {
    if (Math.hypot(p[0], p[1]) < 52) return false;
    if (isOnAnyRoad(p[0], p[1], 1.8)) return false;
    if (pointInWater(p[0], p[1], 2.2)) return false;
    // Keep North Gate frontal sightline, emblem & flanking fenced lawns clear
    if (Math.abs(p[0]) < 130 && p[1] > -244 && p[1] < -170) return false;
    // Keep Library East grand staircase & motto flank sightline completely unobstructed
    if (p[0] > -248 && p[0] < -215 && p[1] > -104 && p[1] < -72) return false;
    if (Math.abs(p[0]) < 66 && p[1] > -226 && p[1] < -200) return false;
    if (Math.abs(p[0]) < 12 && p[1] > -182 && p[1] < -72) return false;
    if (Math.hypot(p[0] + 1.1, p[1] + 212.3) < 12) return false;
    // Keep West/East athletic fields, A8/A9, A9 north parking lot & teal courts clear
    if (p[0] > -386 && p[0] < -256 && p[1] > 20 && p[1] < 220) return false;
    if (p[0] > -472 && p[0] < -400 && p[1] > 58 && p[1] < 196) return false;
    if (p[0] > -262 && p[0] < -215 && p[1] > 28 && p[1] < 220) return false;
    if (p[0] > 626 && p[0] < 772 && p[1] > 14 && p[1] < 252) return false;
    if (p[0] > 768 && p[0] < 892 && p[1] > 152 && p[1] < 262) return false;
    if (p[0] > 780 && p[0] < 944 && p[1] > -46 && p[1] < 142) return false;
    if (p[0] > 892 && p[0] < 944 && p[1] > -162 && p[1] < -58) return false;
    if (p[0] > 230 && p[0] < 278 && p[1] > 106 && p[1] < 124) return false;
    if (p[0] > 272 && p[0] < 290 && p[1] > 28 && p[1] < 88) return false;
    // Keep Police compound & West Entrance apron clear of blocking trees
    if (p[0] > 948 && p[0] < 1034 && p[1] > -212 && p[1] < -116) return false;
    // Keep B7 SW utility compound, East SE station compound & Experimental Middle School courts/south hall clear
    if (p[0] > -382 && p[0] < -324 && p[1] > 280 && p[1] < 352) return false;
    if (p[0] > 894 && p[0] < 940 && p[1] > 224 && p[1] < 270) return false;
    if (p[0] > -478 && p[0] < -400 && p[1] > 328 && p[1] < 476) return false;
    // Keep all 4 Teaching Blocks (A1/A2/B1/B2) full footprints & crowns strictly clear
    if (Math.abs(p[0]) > 23 && Math.abs(p[0]) < 126 && Math.abs(p[1]) > 24 && Math.abs(p[1]) < 121) return false;
    // Keep Library full stepped footprint + east plaza clear
    if (p[0] > -352 && p[0] < -232 && p[1] > -148 && p[1] < -28) return false;
    // Exclude Xiangsi Lake south wooden deck, east amphitheater & Kuntian Wanda lot
    if (p[0] > 462 && p[0] < 482 && p[1] > 262 && p[1] < 306) return false;
    if (p[0] > 548 && p[0] < 580 && p[1] > 210 && p[1] < 245) return false;
    if (p[0] > -358 && p[0] < -138 && p[1] > -422 && p[1] < -268) return false;
    // Keep relocated 聚力筑梦纪念墙 (158, 184) corner plaza & reading pergola clear of blocking trees!
    if (Math.hypot(p[0] - 158, p[1] - 184) < 18) return false;
    if (Math.hypot(p[0] - 200, p[1] - 236) < 11) return false;
    // Strict exclusion around all 6 榴园宿舍 buildings so ZERO trunks/canopies clip into dorm walls or roofs!
    if (p[0] > 304 && p[0] < 397 && ((p[1] > -160 && p[1] < -23) || (p[1] > 18 && p[1] < 162))) return false;
    if (p[0] > 412 && p[0] < 508 && ((p[1] > -161 && p[1] < -24) || (p[1] > 17 && p[1] < 161))) return false;
    if (p[0] > 520 && p[0] < 618 && ((p[1] > -162 && p[1] < -25) || (p[1] > 16 && p[1] < 160))) return false;
    return !ctx.blockers.some(
      (b) => p[0] > b.minX - 9.2 && p[0] < b.maxX + 9.2 && p[1] > b.minZ - 9.2 && p[1] < b.maxZ + 9.2
    );
  });

  const trunkG = createRealisticTrunkGeo();
  const canG = createGradientCanopyGeo();
  const leafCardTex = createLeafCardTex();
  const poplarSprayTex = createPoplarSprayTex();

  const trT: Array<[number, number, number, number, number, number, number, number, number]> = [];
  const caT: Array<[number, number, number, number, number, number, number, number, number]> = [];
  const caC: THREE.Color[] = [];
  treePos.forEach((p) => {
    const s = (p[2] || 1) * (0.85 + rnd() * 0.48);
    trT.push([p[0], 0, p[1], 0, rnd() * 3, 0, s, s, s]);
    caT.push([p[0], 0, p[1], 0, rnd() * 6.28, 0, s, s * (0.92 + rnd() * 0.28), s]);
    // 《介休一中》-inspired vivid autumn contrast: luminous golden ginkgo vs deep emerald forest green + warm russet accents
    const r = rnd();
    if (r < 0.36) caC.push(new THREE.Color().setHSL(0.132 + rnd() * 0.020, 0.94, 0.56 + rnd() * 0.06));
    else if (r < 0.44) caC.push(new THREE.Color().setHSL(0.055 + rnd() * 0.015, 0.85, 0.46 + rnd() * 0.06));
    else caC.push(new THREE.Color().setHSL(0.365 + rnd() * 0.045, 0.65, 0.34 + rnd() * 0.08));
  });

  const barkPbr = createBarkPbrSet();
  const trunkMesh = inst(
    trunkG,
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: barkPbr.map,
      normalMap: barkPbr.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.94,
    }),
    trT
  );
  // Campus tree trunk bottom whitewash band (1.22m matte chalky off-white, +3cm proud of bark trunk so always visible!)
  const whitewashGeo = new THREE.CylinderGeometry(0.268, 0.335, 1.22, 10, 1, false);
  whitewashGeo.translate(0, 0.61, 0);
  const whitewashMat = new THREE.MeshStandardMaterial({
    color: 0xe6e4de,
    roughness: 0.92,
    metalness: 0.0,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const whitewashMesh = inst(whitewashGeo, whitewashMat, trT);
  whitewashMesh.castShadow = false;
  whitewashMesh.receiveShadow = true;

  const canopyMat = new THREE.MeshStandardMaterial({
    map: leafCardTex,
    alphaTest: 0.44,
    side: THREE.DoubleSide,
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.01,
  });
  attachWindSway(canopyMat, 0.08);
  const canMesh = inst(canG, canopyMat, caT, caC);
  // 随风摇曳的斑驳树叶投影（alphaTest 镂空深度材质）
  canMesh.customDepthMaterial = createLeafShadowDepthMat(leafCardTex, 0.08);
  g.add(trunkMesh, whitewashMesh, canMesh);

  // Port mediastorm authentic botany.js multi-branch trees + low shrubs strictly inside lawns/planters (zero plaza debris!)
  let botanyHandle: BotanyForestHandle | null = null;
  let lastSunCol = new THREE.Color(0xfff0d4);
  const botFogCol = new THREE.Color(0xc4d8e8);
  const isOnPavedPlaza = (px: number, pz: number) =>
    (Math.abs(px) < 34 && pz > -176 && pz < -60) || // North Gate central paved plaza
    Math.hypot(px, pz) < 30 || // Kunlun Eye granite plaza
    (Math.abs(px) < 82 && pz > -246 && pz < -172) || // North Gate emblem apron
    (px > 382 && px < 424 && pz > 183.5 && pz < 219.5); // Full Xiangsi SE white-tile plaza & north bench strip
  const shrubPos: Array<[number, number, number?]> = [];
  for (let i = 0; i < treePos.length; i += 4) {
    const [tx, tz] = treePos[i];
    const ang = rnd() * Math.PI * 2;
    const rad = 2.2 + rnd() * 1.3;
    const sx = tx + Math.cos(ang) * rad;
    const sz = tz + Math.sin(ang) * rad;
    const hitsBlocker = ctx.blockers.some(
      (b) => sx > b.minX - 3.8 && sx < b.maxX + 3.8 && sz > b.minZ - 3.8 && sz < b.maxZ + 3.8
    );
    if (!hitsBlocker && !isOnAnyRoad(sx, sz, 2.4) && !pointInWater(sx, sz, 1.6) && !isOnPavedPlaza(sx, sz)) {
      shrubPos.push([sx, sz, 0.72 + rnd() * 0.35]);
    }
  }
  const botanyPromise = buildMediastormBotanyForest(g, treePos, shrubPos, ctx.roadHideList)
    .then((bh) => {
      botanyHandle = bh;
      // Swap out low-poly blob trees once authentic multi-branch canopies are ready
      trunkMesh.visible = false;
      whitewashMesh.visible = false;
      canMesh.visible = false;
      ctx.onMaterialsAdded?.(bh.group);
    })
    .catch((err) => {
      console.warn('[botany] fallback to legacy instanced trees:', err);
    });

  // ---- 1a. 「榕川大学」氛围烟火气：树基红花坛、墨绿白字校园导视牌、玻璃公告栏与户外车棚 ----
  const treeFlowerT: Array<[number, number, number, number, number, number, number, number, number]> = [];
  const treeFlowerC: THREE.Color[] = [];
  const treeStemT: Array<[number, number, number, number, number, number, number, number, number]> = [];
  for (let i = 0; i < trT.length; i++) {
    const tx = trT[i][0];
    const tz = trT[i][2];
    if (tz < -195) continue;
    if (isOnAnyRoad(tx, tz, 2.4) || pointInWater(tx, tz, 1.4) || isOnPavedPlaza(tx, tz)) continue;
    if (Math.abs(tx) < 76 && tz > -235 && tz < -170) continue;
    if (tx > 462 && tx < 482 && tz > 262 && tz < 306) continue;
    if (treeStemT.length >= 620) break;
    treeStemT.push([tx, 0.14, tz, 0, rnd() * Math.PI * 2, 0, 1.35, 0.62, 1.35]);
    for (let k = 0; k < 6; k++) {
      const ang = (k / 6) * Math.PI * 2 + rnd() * 0.7;
      const rr = 0.62 + rnd() * 0.38;
      treeFlowerT.push([tx + Math.cos(ang) * rr, 0.36 + rnd() * 0.18, tz + Math.sin(ang) * rr, 0, rnd() * 6, 0, 0.28 + rnd() * 0.16, 0.26, 0.28 + rnd() * 0.16]);
      treeFlowerC.push(new THREE.Color(k % 2 === 0 ? 0xdc2f50 : 0xf45f80));
    }
  }
  const flowerBushMat = new THREE.MeshStandardMaterial({ color: 0x2e6e36, roughness: 0.90 });
  const flowerBloomMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72 });
  ctx.grassMats.push(flowerBushMat);
  if (treeStemT.length) {
    const bushGeo = new THREE.DodecahedronGeometry(0.72, 0);
    const bloomGeo = new THREE.DodecahedronGeometry(0.48, 0);
    const bushMesh = inst(bushGeo, flowerBushMat, treeStemT);
    bushMesh.castShadow = false;
    bushMesh.frustumCulled = false;
    const bloomMesh = inst(bloomGeo, flowerBloomMat, treeFlowerT, treeFlowerC);
    bloomMesh.castShadow = false;
    bloomMesh.frustumCulled = false;
    g.add(bushMesh, bloomMesh);
    ctx.roadHideList?.push(bushMesh, bloomMesh);
  }

  // 合批静态校园指示牌/公告栏/自行车停车架（通过 2048x2048 AtlasBatcher 将全部标牌与公告栏合并为 1 张纹理 + 1 次 DrawCall！）
  const signPostMat = new THREE.MeshStandardMaterial({ color: 0x263238, roughness: 0.48, metalness: 0.55, envMapIntensity: 0.35 });
  const boardRoofMat = new THREE.MeshStandardMaterial({ color: 0x1c4538, roughness: 0.48, metalness: 0.35, envMapIntensity: 0.30 });
  const signAtlas = new AtlasBatcher(2048, ctx.quality.anisotropy);
  const noticeTile = signAtlas.pack('bulletin_main', 512, 224, (c, w, h) => {
    c.fillStyle = '#efe9dc';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#183f33';
    c.fillRect(0, 0, w, 40);
    c.fillStyle = '#f2f7f4';
    c.font = 'bold 20px "Microsoft YaHei", sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('新疆工业学院 · 校园公告栏', w * 0.5, 21);
    const cards: Array<[number, number, number, number, string, string]> = [
      [18, 56, 110, 146, '#fff4c2', '学术讲座'],
      [142, 56, 110, 146, '#dceeff', '社团招新'],
      [266, 56, 110, 146, '#ffe0dc', '运动会通知'],
      [390, 56, 104, 146, '#ddf3e4', '图书馆开放'],
    ];
    for (const [cx, cy, cw, ch, bg, txt] of cards) {
      c.fillStyle = bg;
      c.fillRect(cx, cy, cw, ch);
      c.strokeStyle = 'rgba(24,48,38,0.22)';
      c.lineWidth = 2;
      c.strokeRect(cx, cy, cw, ch);
      c.fillStyle = '#243440';
      c.font = 'bold 14px "Microsoft YaHei", sans-serif';
      c.fillText(txt, cx + cw * 0.5, cy + 28);
      c.fillStyle = 'rgba(36,52,64,0.35)';
      for (let ly = 54; ly < ch - 18; ly += 14) c.fillRect(cx + 12, cy + ly, cw - 24, 5);
    }
  });
  const signAtlasMat = new THREE.MeshStandardMaterial({ map: signAtlas.texture, roughness: 0.48, metalness: 0.06, envMapIntensity: 0.25 });
  const rackMetalMat = new THREE.MeshStandardMaterial({ color: 0x9aa6b2, roughness: 0.35, metalness: 0.72, envMapIntensity: 0.55 });
  const propPostGeos: THREE.BufferGeometry[] = [];
  const propRoofGeos: THREE.BufferGeometry[] = [];
  const propPaperGeos: THREE.BufferGeometry[] = [];
  const propMetalGeos: THREE.BufferGeometry[] = [];
  const propBikeGeos: THREE.BufferGeometry[] = [];
  const pushPropGeo = (bucket: THREE.BufferGeometry[], geo: THREE.BufferGeometry, x: number, z: number, rotY: number) => {
    geo.rotateY(rotY);
    geo.translate(x, 0.14, z);
    bucket.push(geo);
  };

  const buildCampusSignboard = (x: number, z: number, rotY: number, title: string) => {
    pushPropGeo(propPostGeos, new THREE.CylinderGeometry(0.055, 0.065, 2.35, 8).translate(-1.12, 1.18, 0), x, z, rotY);
    pushPropGeo(propPostGeos, new THREE.CylinderGeometry(0.055, 0.065, 2.35, 8).translate(1.12, 1.18, 0), x, z, rotY);
    pushPropGeo(propPostGeos, new THREE.BoxGeometry(2.54, 1.16, 0.12).translate(0, 1.92, 0), x, z, rotY);
    const tile = signAtlas.pack(`sign_${title}`, 512, 224, (c, w, h) => {
      c.fillStyle = '#183f33';
      c.fillRect(0, 0, w, h);
      c.strokeStyle = 'rgba(232, 240, 234, 0.78)';
      c.lineWidth = 6;
      c.strokeRect(14, 14, w - 28, h - 28);
      c.fillStyle = '#f2f7f4';
      c.font = 'bold 42px "KaiTi", "STKaiti", "Microsoft YaHei", sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('新疆工业学院', w * 0.5, 76);
      c.font = 'bold 54px "Microsoft YaHei", "PingFang SC", sans-serif';
      c.fillText(title, w * 0.5, 150);
    });
    const f1Geo = tile.mapUv(new THREE.PlaneGeometry(2.40, 1.02));
    f1Geo.translate(0, 1.92, 0.066);
    const f2Geo = tile.mapUv(new THREE.PlaneGeometry(2.40, 1.02));
    f2Geo.rotateY(Math.PI);
    f2Geo.translate(0, 1.92, -0.066);
    pushPropGeo(propPaperGeos, f1Geo, x, z, rotY);
    pushPropGeo(propPaperGeos, f2Geo, x, z, rotY);
  };
  buildCampusSignboard(770, 180, -Math.PI / 2, '东区篮球场');
  buildCampusSignboard(390.6, 20.6, 0, '榴园生活区');
  buildCampusSignboard(362, 186, Math.PI, '相思湖景区');

  const buildBulletin = (x: number, z: number, rotY: number) => {
    pushPropGeo(propPostGeos, new THREE.BoxGeometry(0.1, 2.35, 0.1).translate(-1.35, 1.18, 0), x, z, rotY);
    pushPropGeo(propPostGeos, new THREE.BoxGeometry(0.1, 2.35, 0.1).translate(1.35, 1.18, 0), x, z, rotY);
    pushPropGeo(propPostGeos, new THREE.BoxGeometry(2.65, 1.25, 0.18).translate(0, 1.52, 0), x, z, rotY);
    pushPropGeo(propPaperGeos, noticeTile.mapUv(new THREE.BoxGeometry(2.48, 1.08, 0.20)).translate(0, 1.52, 0), x, z, rotY);
    pushPropGeo(propRoofGeos, new THREE.BoxGeometry(3.05, 0.14, 0.85).translate(0, 2.38, 0), x, z, rotY);
    const hw = Math.abs(Math.cos(rotY)) * 1.55 + Math.abs(Math.sin(rotY)) * 0.45;
    const hd = Math.abs(Math.sin(rotY)) * 1.55 + Math.abs(Math.cos(rotY)) * 0.45;
    ctx.collide.addAABB(x - hw, x + hw, z - hd, z + hd, 2.5, '校园公告栏');
  };
  const bikeTube = (a: [number, number, number], b: [number, number, number], r: number, segs = 6): THREE.BufferGeometry => {
    const va = new THREE.Vector3(a[0], a[1], a[2]);
    const vb = new THREE.Vector3(b[0], b[1], b[2]);
    const dir = vb.clone().sub(va);
    const len = dir.length();
    const cyl = new THREE.CylinderGeometry(r, r, len, segs);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    cyl.applyQuaternion(q);
    const mid = va.addScaledVector(dir, len * 0.5);
    cyl.translate(mid.x, mid.y, mid.z);
    return cyl;
  };
  const pushCommuterBikeParts = (
    bx: number,
    frameBucket: THREE.BufferGeometry[],
    metalBucket: THREE.BufferGeometry[],
    darkBucket: THREE.BufferGeometry[]
  ) => {
    // Sloped commuter diamond frame + curved fenders + basket mounting frame
    frameBucket.push(
      bikeTube([bx, 0.72, -0.32], [bx, 0.67, 0.20], 0.021), // top tube
      bikeTube([bx, 0.60, -0.35], [bx, 0.28, 0.08], 0.023), // down tube
      bikeTube([bx, 0.28, 0.08], [bx, 0.70, 0.22], 0.023),  // seat tube
      bikeTube([bx, 0.58, -0.36], [bx, 0.76, -0.30], 0.025), // head tube
      bikeTube([bx - 0.032, 0.28, 0.08], [bx - 0.052, 0.30, 0.48], 0.015), // chainstays
      bikeTube([bx + 0.032, 0.28, 0.08], [bx + 0.052, 0.30, 0.48], 0.015),
      bikeTube([bx - 0.026, 0.67, 0.20], [bx - 0.052, 0.30, 0.48], 0.014), // seatstays
      bikeTube([bx + 0.026, 0.67, 0.20], [bx + 0.052, 0.30, 0.48], 0.014),
      new THREE.TorusGeometry(0.322, 0.021, 4, 10, Math.PI * 0.88).rotateY(Math.PI / 2).rotateX(-0.08).translate(bx, 0.30, 0.48),
      new THREE.TorusGeometry(0.322, 0.021, 4, 10, Math.PI * 0.88).rotateY(Math.PI / 2).rotateX(-0.08).translate(bx, 0.30, -0.48)
    );
    // Front fork, swept alloy handlebar + stem, spoked rims, front basket frame, kickstand & rear rack stays
    metalBucket.push(
      bikeTube([bx - 0.04, 0.58, -0.36], [bx - 0.048, 0.30, -0.48], 0.016),
      bikeTube([bx + 0.04, 0.58, -0.36], [bx + 0.048, 0.30, -0.48], 0.016),
      bikeTube([bx, 0.76, -0.30], [bx, 0.91, -0.32], 0.018),
      bikeTube([bx, 0.91, -0.32], [bx - 0.19, 0.92, -0.28], 0.015),
      bikeTube([bx, 0.91, -0.32], [bx + 0.19, 0.92, -0.28], 0.015),
      bikeTube([bx, 0.70, 0.22], [bx, 0.84, 0.25], 0.015),
      bikeTube([bx - 0.04, 0.28, 0.08], [bx - 0.15, 0.01, 0.14], 0.010),
      // Front wire basket rim + lower struts
      new THREE.BoxGeometry(0.28, 0.018, 0.20).translate(bx, 0.80, -0.46),
      new THREE.BoxGeometry(0.24, 0.018, 0.16).translate(bx, 0.65, -0.45),
      bikeTube([bx - 0.12, 0.65, -0.52], [bx - 0.14, 0.80, -0.55], 0.008),
      bikeTube([bx + 0.12, 0.65, -0.52], [bx + 0.14, 0.80, -0.55], 0.008),
      bikeTube([bx - 0.05, 0.32, -0.48], [bx - 0.10, 0.65, -0.46], 0.008),
      bikeTube([bx + 0.05, 0.32, -0.48], [bx + 0.10, 0.65, -0.46], 0.008),
      // Rear luggage rack deck + stays
      new THREE.BoxGeometry(0.14, 0.018, 0.34).translate(bx, 0.67, 0.44),
      bikeTube([bx - 0.06, 0.67, 0.56], [bx - 0.052, 0.30, 0.48], 0.008),
      bikeTube([bx + 0.06, 0.67, 0.56], [bx + 0.052, 0.30, 0.48], 0.008)
    );
    for (const wz of [-0.48, 0.48]) {
      metalBucket.push(
        new THREE.TorusGeometry(0.262, 0.013, 5, 12).rotateY(Math.PI / 2).translate(bx, 0.30, wz),
        new THREE.CylinderGeometry(0.028, 0.028, 0.10, 6).rotateZ(Math.PI / 2).translate(bx, 0.30, wz)
      );
      for (let sp = 0; sp < 3; sp++) {
        metalBucket.push(new THREE.BoxGeometry(0.008, 0.51, 0.008).rotateX((sp / 3) * Math.PI).translate(bx, 0.30, wz));
      }
    }
    // Rounded torus tires, rubber handlebar grips & contoured saddle
    darkBucket.push(
      new THREE.TorusGeometry(0.292, 0.028, 6, 12).rotateY(Math.PI / 2).translate(bx, 0.30, -0.48),
      new THREE.TorusGeometry(0.292, 0.028, 6, 12).rotateY(Math.PI / 2).translate(bx, 0.30, 0.48),
      bikeTube([bx - 0.19, 0.92, -0.28], [bx - 0.27, 0.91, -0.24], 0.020),
      bikeTube([bx + 0.19, 0.92, -0.28], [bx + 0.27, 0.91, -0.24], 0.020),
      new THREE.BoxGeometry(0.135, 0.05, 0.13).translate(bx, 0.85, 0.29),
      new THREE.BoxGeometry(0.072, 0.044, 0.13).rotateX(0.06).translate(bx, 0.855, 0.19)
    );
  };
  const buildBikeRack = (x: number, z: number, rotY: number) => {
    // Low front-wheel ground-docking rail seated ahead of tire edge (z=-0.82, max height 0.34m, clear of frames/baskets/handlebars)
    pushPropGeo(propMetalGeos, new THREE.BoxGeometry(4.2, 0.055, 0.055).translate(0, 0.14, -0.82), x, z, rotY);
    for (const ex of [-2.07, 2.07]) {
      pushPropGeo(propMetalGeos, new THREE.BoxGeometry(0.06, 0.22, 0.06).translate(ex, 0.11, -0.82), x, z, rotY);
      pushPropGeo(propMetalGeos, new THREE.BoxGeometry(0.16, 0.025, 0.16).translate(ex, 0.012, -0.82), x, z, rotY);
    }
    const hw = Math.abs(Math.cos(rotY)) * 2.1 + Math.abs(Math.sin(rotY)) * 0.65;
    const hd = Math.abs(Math.sin(rotY)) * 2.1 + Math.abs(Math.cos(rotY)) * 0.65;
    ctx.collide.addAABB(x - hw, x + hw, z - hd, z + hd, 1.1, '自行车停放架');
    const bf: THREE.BufferGeometry[] = [];
    const bm: THREE.BufferGeometry[] = [];
    const bd: THREE.BufferGeometry[] = [];
    for (let b = 0; b < 5; b++) {
      const bx = -1.6 + b * 0.82;
      // Low U-slot front-wheel dock brackets cradling front tire at z = -0.48 (max height 0.34m)
      for (const side of [-0.085, 0.085]) {
        bm.push(
          bikeTube([bx + side, 0.02, -0.82], [bx + side, 0.14, -0.82], 0.014, 6),
          bikeTube([bx + side, 0.14, -0.82], [bx + side, 0.30, -0.52], 0.013, 6),
          bikeTube([bx + side, 0.30, -0.52], [bx + side, 0.20, -0.32], 0.013, 6),
          bikeTube([bx + side, 0.20, -0.32], [bx + side, 0.015, -0.32], 0.013, 6)
        );
      }
      bm.push(bikeTube([bx - 0.085, 0.30, -0.52], [bx + 0.085, 0.30, -0.52], 0.013, 6));
      pushCommuterBikeParts(bx, bf, bm, bd);
    }
    bf.forEach((geo) => pushPropGeo(propBikeGeos, geo, x, z, rotY));
    bm.forEach((geo) => pushPropGeo(propMetalGeos, geo, x, z, rotY));
    bd.forEach((geo) => pushPropGeo(propPostGeos, geo, x, z, rotY));
  };
  buildBulletin(386.0, 20.6, 0);
  buildBulletin(-234.5, -98, Math.PI / 2);
  buildBikeRack(380.8, 20.6, 0);
  buildBikeRack(527.0, 20.6, 0);
  buildBikeRack(-234, -96, Math.PI / 2);
  buildBikeRack(768, 190, Math.PI / 2);
  if (propPostGeos.length) { const m = new THREE.Mesh(mergeGeos(propPostGeos), signPostMat); m.castShadow = true; m.receiveShadow = true; g.add(m); ctx.roadHideList?.push(m); }
  if (propRoofGeos.length) { const m = new THREE.Mesh(mergeGeos(propRoofGeos), boardRoofMat); m.castShadow = true; m.receiveShadow = true; g.add(m); ctx.roadHideList?.push(m); }
  if (propPaperGeos.length) { const m = new THREE.Mesh(mergeGeos(propPaperGeos), signAtlasMat); m.receiveShadow = true; g.add(m); ctx.roadHideList?.push(m); }
  if (propMetalGeos.length) { const m = new THREE.Mesh(mergeGeos(propMetalGeos), rackMetalMat); g.add(m); ctx.roadHideList?.push(m); }
  if (propBikeGeos.length) { const m = new THREE.Mesh(mergeGeos(propBikeGeos), makeVehicleClearcoat(0x2878c4, 0.22, 0.48, 0.025)); g.add(m); ctx.roadHideList?.push(m); }

  // 登记可就坐校园长椅坐标（供 [C] 交互坐下/起身使用）
  ctx.benches = [
    { x: -347, z: -31.5, yaw: 0, label: '西场北廊架长椅' },
    { x: -329, z: -31.5, yaw: 0, label: '西场北廊架长椅' },
    { x: -311, z: -31.5, yaw: 0, label: '西场北廊架长椅' },
    { x: -293, z: -31.5, yaw: 0, label: '西场北廊架长椅' },
    { x: 395, z: 192, yaw: Math.PI, label: '相思湖北岸长椅' },
    { x: 412, z: 192, yaw: Math.PI, label: '相思湖北岸长椅' },
    { x: 472, z: 286, yaw: 0, label: '相思湖南岸长椅' },
    { x: 212, z: 248, yaw: -Math.PI / 2, label: '相思湖西岸长椅' },
    { x: -196, z: 253, yaw: 0, label: '南苑湖畔长椅' },
  ];

  // ---- 1b. Fallen Autumn Leaves (Ground Drift Decals + Toggleable Drifting Leaf Particles, f_05) ----
  let leavesEnabled = true;
  const fallenLeafTex = canvasTex(256, 256, (lg, lw, lh) => {
    lg.clearRect(0, 0, lw, lh);
    const palette = ['#efd03c', '#e0ab24', '#f7dd62', '#cf7d24', '#b88c1e'];
    let ls = 1337;
    const lr = () => {
      ls = (ls * 1103515245 + 12345) & 0x7fffffff;
      return ls / 0x7fffffff;
    };
    for (let i = 0; i < 84; i++) {
      const ang = lr() * Math.PI * 2;
      const rad = Math.pow(lr(), 0.65) * 108;
      const lx = lw * 0.5 + Math.cos(ang) * rad;
      const ly = lh * 0.5 + Math.sin(ang) * rad;
      const rx = 6 + lr() * 8;
      const ry = 3.2 + lr() * 4.5;
      lg.save();
      lg.translate(lx, ly);
      lg.rotate(lr() * Math.PI * 2);
      lg.fillStyle = palette[Math.floor(lr() * palette.length)];
      lg.globalAlpha = 0.78 + lr() * 0.22;
      lg.beginPath();
      lg.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      lg.fill();
      lg.restore();
    }
  });
  fallenLeafTex.colorSpace = THREE.SRGBColorSpace;
  const leafDecalT: Array<[number, number, number, number, number, number, number, number, number]> = [];
  for (let i = 0; i < trT.length; i++) {
    const tr = trT[i];
    if (isOnAnyRoad(tr[0], tr[2], 2.6) || pointInWater(tr[0], tr[2], 1.5)) continue;
    if (Math.abs(tr[0]) < 86 && tr[2] > -236 && tr[2] < -168) continue;
    if (tr[0] > 462 && tr[0] < 482 && tr[2] > 262 && tr[2] < 306) continue;
    if (tr[0] > 548 && tr[0] < 580 && tr[2] > 210 && tr[2] < 245) continue;
    if (tr[0] > -358 && tr[0] < -138 && tr[2] > -422 && tr[2] < -268) continue;
    if (leafDecalT.length >= 650) break;
    const sc = 3.0 + rnd() * 2.6;
    // Rotate flat around X=-90°, then yaw around local Z (world Y!) so zero decals tilt vertically underground
    const ly = Math.abs(tr[0] + 2.4) < 10.0 && tr[2] > -163 && tr[2] < -87 ? 0.34 : 0.21;
    leafDecalT.push([tr[0] + (rnd() - 0.5) * 1.4, ly, tr[2] + (rnd() - 0.5) * 1.4, -Math.PI / 2, 0, rnd() * Math.PI * 2, sc, sc, 1]);
  }
  const leafDecalMat = new THREE.MeshStandardMaterial({
    map: fallenLeafTex,
    transparent: true,
    opacity: 0.78,
    alphaTest: 0.08,
    roughness: 0.88,
    metalness: 0.0,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const leafDecalMesh = inst(new THREE.PlaneGeometry(1, 1), leafDecalMat, leafDecalT);
  leafDecalMesh.castShadow = false;
  leafDecalMesh.receiveShadow = false;
  leafDecalMesh.userData.noGtao = true;
  g.add(leafDecalMesh);
  ctx.roadHideList?.push(leafDecalMesh);

  // Drifting autumn leaf light particles (240 fluttering quads in hero zones, toggleable & low-tier disabled)
  const LEAF_PART_COUNT = 240;
  const leafPartState: Array<{ bx: number; bz: number; y: number; ph: number; sp: number; rx: number; rz: number }> = [];
  const leafPartT: Array<[number, number, number, number, number, number, number, number, number]> = [];
  const leafPartC: THREE.Color[] = [];
  const leafCols = [0xefd03c, 0xe0ab24, 0xf7dd62, 0xcf7d24];
  const leafAnchors: Array<[number, number, number]> = [
    [0, -145, 55],
    [0, 0, 52],
    [0, 145, 55],
    [225, -45, 60],
    [400, 195, 70],
    [-250, -90, 50],
  ];
  for (let i = 0; i < LEAF_PART_COUNT; i++) {
    const anc = leafAnchors[i % leafAnchors.length];
    const bx = anc[0] + (rnd() - 0.5) * anc[2] * 2;
    const bz = anc[1] + (rnd() - 0.5) * anc[2] * 2;
    const y = 0.6 + rnd() * 7.5;
    leafPartState.push({ bx, bz, y, ph: rnd() * 6.28, sp: 0.55 + rnd() * 0.65, rx: rnd() * 3.14, rz: rnd() * 3.14 });
    leafPartT.push([bx, y, bz, 0, 0, 0, 0.24, 0.14, 0.24]);
    leafPartC.push(new THREE.Color(leafCols[i % leafCols.length]));
  }
  // Procedural pointed leaf silhouette with stem & midrib (eliminates untextured tilted yellow rectangles!)
  const leafShapeTex = canvasTex(64, 64, (lg, lw, lh) => {
    lg.clearRect(0, 0, lw, lh);
    lg.fillStyle = '#ffffff';
    lg.beginPath();
    lg.moveTo(lw * 0.14, lh * 0.52);
    lg.quadraticCurveTo(lw * 0.42, lh * 0.10, lw * 0.88, lh * 0.46);
    lg.quadraticCurveTo(lw * 0.46, lh * 0.90, lw * 0.14, lh * 0.52);
    lg.closePath();
    lg.fill();
    lg.strokeStyle = '#d9b566';
    lg.lineWidth = 2;
    lg.beginPath();
    lg.moveTo(lw * 0.06, lh * 0.54);
    lg.lineTo(lw * 0.78, lh * 0.47);
    lg.stroke();
  });
  leafShapeTex.colorSpace = THREE.SRGBColorSpace;
  const leafPartMat = new THREE.MeshStandardMaterial({
    map: leafShapeTex,
    alphaTest: 0.45,
    color: 0xffffff,
    roughness: 0.72,
    side: THREE.DoubleSide,
  });
  const leafPartMesh = inst(new THREE.PlaneGeometry(1, 1), leafPartMat, leafPartT, leafPartC);
  leafPartMesh.castShadow = false;
  leafPartMesh.receiveShadow = false;
  leafPartMesh.frustumCulled = false;
  leafPartMesh.userData.noGtao = true;
  g.add(leafPartMesh);
  ctx.roadHideList?.push(leafPartMesh);
  const leafDummy = new THREE.Object3D();
  updaters.push((t, dt) => {
    if (!leafPartMesh.visible) return;
    for (let i = 0; i < LEAF_PART_COUNT; i++) {
      const s = leafPartState[i];
      s.y -= s.sp * dt;
      if (s.y < 0.22) s.y = 6.2 + (i % 5) * 0.6;
      const swayX = Math.sin(t * 1.4 + s.ph) * 1.45;
      const swayZ = Math.cos(t * 1.1 + s.ph * 1.3) * 1.25;
      leafDummy.position.set(s.bx + swayX, s.y, s.bz + swayZ);
      leafDummy.rotation.set(s.rx + t * 2.1, s.ph + t * 1.3, s.rz + Math.sin(t * 2.4 + s.ph));
      leafDummy.scale.set(0.18, 0.12, 0.18);
      leafDummy.updateMatrix();
      leafPartMesh.setMatrixAt(i, leafDummy.matrix);
    }
    leafPartMesh.instanceMatrix.needsUpdate = true;
  });

  // ---- 1c. Close-Up Crossed Animated Grass Blades (26cm height, root->tip gradient + wind sway, f_10) ----
  const grassBladeTex = canvasTex(128, 128, (gg, gw, gh) => {
    gg.clearRect(0, 0, gw, gh);
    const blades = [
      [14, 0.92, -6], [30, 1.0, -3], [48, 0.88, 2], [64, 1.05, 0], [82, 0.95, 4], [98, 0.85, -2], [112, 0.90, 5],
    ];
    for (const [bx, hScale, bend] of blades) {
      const topY = gh * (1.0 - 0.90 * hScale);
      const gr = gg.createLinearGradient(bx, gh, bx + bend, topY);
      gr.addColorStop(0, '#395d1e');
      gr.addColorStop(0.55, '#6fa32b');
      gr.addColorStop(1, '#b8de48');
      gg.fillStyle = gr;
      gg.beginPath();
      gg.moveTo(bx - 5.5, gh);
      gg.quadraticCurveTo(bx - 1.5, (gh + topY) * 0.5, bx + bend, topY);
      gg.quadraticCurveTo(bx + 2.5, (gh + topY) * 0.5, bx + 5.5, gh);
      gg.closePath();
      gg.fill();
    }
  });
  grassBladeTex.colorSpace = THREE.SRGBColorSpace;
  const grassTuftGeo = mergeGeos(
    [0, Math.PI / 3, (2 * Math.PI) / 3].map((ang) => {
      const p = new THREE.PlaneGeometry(0.46, 0.28);
      p.rotateY(ang);
      p.translate(0, 0.14, 0);
      return p;
    })
  );
  const grassBladeMat = new THREE.MeshStandardMaterial({
    map: grassBladeTex,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.82,
    metalness: 0.0,
  });
  grassBladeMat.customProgramCacheKey = () => 'close-grass-blade-sway-v1';
  grassBladeMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniform;
    shader.uniforms.uNightF = nightUniform;
    shader.vertexShader = 'uniform float uWindTime;\nvarying float vBladeH;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `
      #include <begin_vertex>
      vBladeH = clamp(position.y / 0.28, 0.0, 1.0);
      float gPh = 0.0;
      #ifdef USE_INSTANCING
        gPh = instanceMatrix[3][0] * 0.24 + instanceMatrix[3][2] * 0.29;
      #endif
      float bend = vBladeH * vBladeH;
      transformed.x += sin(uWindTime * 2.1 + gPh) * bend * 0.065;
      transformed.z += cos(uWindTime * 1.7 + gPh * 1.2) * bend * 0.048;
      `
    );
    shader.fragmentShader = 'uniform float uNightF;\nvarying float vBladeH;\n' + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      `
      // Strong warm golden dusk tip rim light matching f_10
      float duskTip = smoothstep(0.45, 1.0, vBladeH) * (1.0 - smoothstep(0.58, 0.94, uNightF));
      gl_FragColor.rgb += vec3(0.30, 0.18, 0.05) * duskTip * (0.45 + 0.55 * smoothstep(0.05, 0.45, uNightF));
      #include <dithering_fragment>
      `
    );
  };
  ctx.grassMats.push(grassBladeMat);

  const grassT: Array<[number, number, number, number, number, number, number, number, number]> = [];
  const pushGrassRect = (x0: number, x1: number, z0: number, z1: number, yBase: number, count: number) => {
    for (let i = 0; i < count; i++) {
      const gx = x0 + rnd() * (x1 - x0);
      const gz = z0 + rnd() * (z1 - z0);
      if (isOnAnyRoad(gx, gz, 2.6) || pointInWater(gx, gz, 1.0)) continue;
      // Skip full Xiangsi Lake SE white-tile viewing plaza & bench strips so zero grass pokes through stone tiles
      if (gx > 382 && gx < 424 && gz > 183.5 && gz < 219.5) continue;
      if (gx > 460 && gx < 484 && gz > 266 && gz < 306) continue;
      // Keep Xiangsi Lake north red-blue running track clear of 3D grass tufts
      if (gx > 300 && gx < 596 && gz > 175 && gz < 210) continue;
      const sc = 0.82 + rnd() * 0.55;
      grassT.push([gx, yBase, gz, 0, rnd() * Math.PI * 2, 0, sc, 0.85 + rnd() * 0.45, sc]);
    }
  };
  // Hero close-up lawns: North Gate curved wedges (strictly inside fenced turf), Central Axis bed, Kunlun Eye, Teaching planters, Xiangsi bank
  // Match exact new North Gate symmetric lawns Z[-222..-209] & split median beds Z[-164..-131] / Z[-106..-70] (zero grass on stone plaza!)
  pushGrassRect(-62, -25, -221, -214, 0.27, 140);
  pushGrassRect(22, 59, -221, -214, 0.27, 140);
  pushGrassRect(-10.5, 6.2, -162, -132, 0.32, 260);
  pushGrassRect(-10.5, 6.2, -105, -72, 0.32, 280);
  pushGrassRect(-128, -28, 140, 152, 0.25, 220);
  pushGrassRect(28, 128, 140, 152, 0.25, 220);
  pushGrassRect(330, 520, 182, 208, 0.05, 320);
  for (let i = 0; i < 340; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 9.0 + rnd() * 13.8;
    const gx = Math.cos(a) * r;
    const gz = Math.sin(a) * r;
    if (Math.abs(gx) < 2.6 && gz < 0) continue; // keep Kunlun north stepping stones clear
    const sc = 0.82 + rnd() * 0.48;
    grassT.push([gx, 0.09, gz, 0, rnd() * Math.PI * 2, 0, sc, 0.85 + rnd() * 0.45, sc]);
  }
  const closeGrassMesh = inst(grassTuftGeo, grassBladeMat, grassT);
  closeGrassMesh.castShadow = false;
  closeGrassMesh.receiveShadow = true;
  closeGrassMesh.frustumCulled = false;
  closeGrassMesh.userData.noGtao = true;
  g.add(closeGrassMesh);
  ctx.roadHideList?.push(closeGrassMesh);

  const syncLeavesVisibility = (nf = ctx.nightF) => {
    const showDecals = leavesEnabled && ctx.weather !== 'snow' && ctx.quality.tier !== 'low';
    const showParts = leavesEnabled && ctx.quality.particles && ctx.weather !== 'snow' && ctx.quality.tier !== 'low' && nf < 0.28;
    leafDecalMesh.visible = showDecals;
    leafPartMesh.visible = showParts;
  };
  ctx.setLeavesEnabled = (enabled: boolean) => {
    leavesEnabled = enabled;
    syncLeavesVisibility();
  };
  ctx.isLeavesEnabled = () => leavesEnabled;

  // North Gate & axial tree spots are now populated by authentic botany.js multi-branch trees above
  // (removing legacy yellow-green sphere-cluster hero_poplar_tree.glb + duplicate trunks)
  void attachHeroGlb;

  // ---- 2. 路灯 + 柔化体积光锥 + 10-D U形环冠庭院灯 ----
  const rawLampPos: Array<[number, number, number]> = [];
  roads.forEach((r) => {
    const startT = -r.len / 2 + 12;
    const endT = r.len / 2 - 12;
    for (let t = startT; t <= endT; t += 30) {
      if (r.dir === 'h') {
        rawLampPos.push([r.x + t, r.z - r.w / 2 - 1.4, -Math.PI / 2]);
        if (r.w >= 16) rawLampPos.push([r.x + t, r.z + r.w / 2 + 1.4, Math.PI / 2]);
      } else {
        rawLampPos.push([r.x - r.w / 2 - 1.4, r.z + t, 0]);
      }
    }
  });
  rawLampPos.push([-14, -96, 0], [14, -96, Math.PI], [-14, -70, 0], [14, -70, Math.PI]);
  // Add continuous streetlamps along all 4 curved campus perimeter roads
  const addCurveLamps = (pts: Array<[number, number]>, roadW: number, step = 32) => {
    let acc = 12;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[i + 1];
      const segLen = Math.hypot(bx - ax, bz - az);
      if (segLen < 0.5) continue;
      const tx = (bx - ax) / segLen;
      const tz = (bz - az) / segLen;
      const nx = -tz;
      const nz = tx;
      while (acc <= segLen) {
        const px = ax + tx * acc - nx * (roadW * 0.5 + 1.4);
        const pz = az + tz * acc - nz * (roadW * 0.5 + 1.4);
        rawLampPos.push([px, pz, Math.atan2(-nz, nx)]);
        acc += step;
      }
      acc -= segLen;
    }
  };
  addCurveLamps(WEST_SOUTH_CURVE_PTS, WEST_SOUTH_CURVE_W, 32);
  addCurveLamps(EAST_DORM_SW_CURVE_PTS, EAST_DORM_SW_CURVE_W, 32);
  addCurveLamps(NE_CURVE_PTS, NE_CURVE_W, 32);
  addCurveLamps(SE_CURVE_PTS, SE_CURVE_W, 32);
  const lampPos = rawLampPos.filter((p) => {
    if (isOnAnyRoad(p[0], p[1], 1.2)) return false;
    if (pointInWater(p[0], p[1], 1.6)) return false;
    // Clear lamp poles across North Gate emblem plaza/lawns, A9 north parking, Hongyi NE garage, West Gate & frontal sightline
    if (Math.abs(p[0]) < 130 && p[1] > -244 && p[1] < -135) return false;
    if (Math.abs(p[0]) < 70 && p[1] > -226 && p[1] < -200) return false;
    if (p[0] > 892 && p[0] < 944 && p[1] > -162 && p[1] < -58) return false;
    if (p[0] > 228 && p[0] < 294 && p[1] > 106 && p[1] < 126) return false;
    if (p[0] > 272 && p[0] < 290 && p[1] > 28 && p[1] < 88) return false;
    if (p[0] > 264 && p[0] < 282 && p[1] > -150 && p[1] < -120) return false;
    return !ctx.blockers.some(
      (b) => p[0] > b.minX - 1.2 && p[0] < b.maxX + 1.2 && p[1] > b.minZ - 1.2 && p[1] < b.maxZ + 1.2
    );
  });
  ctx.lampPositions = lampPos;

  const lampBodyG = mergeGeos([
    new THREE.CylinderGeometry(0.08, 0.12, 7.0, 8).translate(0, 3.5, 0),
    new THREE.CylinderGeometry(0.15, 0.17, 0.35, 8).translate(0, 0.175, 0),
    box(1.55, 0.09, 0.10, 0.72, 6.95, 0),
    box(0.55, 0.10, 0.28, 1.48, 6.92, 0),
  ]);
  const headG = box(0.46, 0.06, 0.24, 1.48, 6.86, 0);
  const lpT: Array<[number, number, number, number, number, number]> = lampPos.map((p) => [p[0], 0, p[1], 0, p[2], 0]);

  const lampPoleMat = new THREE.MeshStandardMaterial({ color: 0x2f3640, roughness: 0.56, metalness: 0.25 });
  g.add(inst(lampBodyG, lampPoleMat, lpT));
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xfff0cc,
    emissive: new THREE.Color(0xffe296),
    emissiveIntensity: 0,
    roughness: 0.35,
  });
  g.add(inst(headG, headMat, lpT));
  ctx.nightMats.push({ mat: headMat, night: 1.35 });

  // Matte-charcoal U-yoke 2-tier ring-crown courtyard lamps (`10-D-庭院灯环冠灯头特写`)
  const clPosRaw: Array<[number, number]> = [];
  for (let la = 0; la < 8; la++) {
    const ang = ((la + 0.5) / 8) * Math.PI * 2;
    clPosRaw.push([Math.cos(ang) * 41.2, Math.sin(ang) * 41.2]);
  }
  clPosRaw.push(
    [-75, -18], [-45, -18], [45, -18], [75, -18], [115, -18],
    [-75, 18], [-45, 18], [45, 18], [75, 18], [115, 18],
    [198, 134], [238, 130], [285, 126], [332, 130], [366, 144], [368, 182], [295, 214], [220, 206],
    [76, 174], [124, 174], [-96, 162], [-76, 198]
  );
  const clPos = clPosRaw.filter(
    (c) =>
      !isOnAnyRoad(c[0], c[1], 0.7) &&
      !(c[0] > 228 && c[0] < 294 && c[1] > 108 && c[1] < 132) &&
      !ctx.blockers.some((b) => c[0] > b.minX - 0.8 && c[0] < b.maxX + 0.8 && c[1] > b.minZ - 0.8 && c[1] < b.maxZ + 0.8)
  );
  // Rotate yoke arms cleanly around origin BEFORE translating so both U-arms attach solidly to crossbar & ring crown!
  const yokeLeft = box(0.055, 0.42, 0.06).rotateZ(0.18).translate(-0.145, 3.68, 0);
  const yokeRight = box(0.055, 0.42, 0.06).rotateZ(-0.18).translate(0.145, 3.68, 0);
  const clFrameG = mergeGeos([
    new THREE.CylinderGeometry(0.11, 0.13, 0.32, 10).translate(0, 0.16, 0),
    new THREE.CylinderGeometry(0.06, 0.08, 3.35, 10).translate(0, 1.85, 0),
    new THREE.CylinderGeometry(0.10, 0.07, 0.14, 10).translate(0, 3.50, 0),
    box(0.38, 0.06, 0.08, 0, 3.52, 0),
    yokeLeft,
    yokeRight,
    new THREE.CylinderGeometry(0.24, 0.28, 0.07, 16).translate(0, 3.88, 0),
    new THREE.CylinderGeometry(0.16, 0.24, 0.05, 16).translate(0, 3.94, 0),
  ]);
  const clDiffG = new THREE.CylinderGeometry(0.20, 0.22, 0.04, 16).translate(0, 3.83, 0);
  const clTrs: Array<[number, number, number, number, number, number]> = clPos.map((c, idx) => [c[0], 0, c[1], 0, idx * 0.78, 0]);
  const clDiffMat = new THREE.MeshStandardMaterial({
    color: 0xffe4b8,
    emissive: new THREE.Color(0xffb85c),
    emissiveIntensity: 0,
    roughness: 0.38,
  });
  ctx.nightMats.push({ mat: clDiffMat, night: 1.30 });
  g.add(inst(clFrameG, new THREE.MeshStandardMaterial({ color: 0x262a30, roughness: 0.62, metalness: 0.28 }), clTrs));
  g.add(inst(clDiffG, clDiffMat, clTrs));

  const glowTex = createGlowSpriteTex();
  // Replace 401 individual THREE.Sprite draw calls with 1 InstancedMesh optical 6-point star-glare billboard shader!
  const lampHeadXZ = (p: [number, number, number]): [number, number] => [
    p[0] + Math.cos(p[2]) * 1.48,
    p[1] - Math.sin(p[2]) * 1.48,
  ];
  const starGeo = new THREE.PlaneGeometry(1, 1);
  const starData: Array<{ x: number; y: number; z: number; s: number; phase: number }> = [];
  lampPos.forEach((p, idx) => {
    const [hx, hz] = lampHeadXZ(p);
    starData.push({ x: hx, y: 7.18, z: hz, s: 2.2, phase: idx * 0.73 });
  });
  clPos.forEach((c, idx) => {
    starData.push({ x: c[0], y: 3.45, z: c[1], s: 1.5, phase: idx * 1.19 + 4.1 });
  });
  const starPhases = new Float32Array(starData.length);
  starData.forEach((d, i) => {
    starPhases[i] = d.phase;
  });
  starGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(starPhases, 1));
  const lampStarMat = new THREE.ShaderMaterial({
    uniforms: {
      uOpacity: { value: 0 },
      uTime: { value: 0 },
      uWarmColor: { value: new THREE.Color(0xffcd78) },
      uCoreColor: { value: new THREE.Color(0xfff8e6) },
    },
    vertexShader: `
      attribute float aPhase;
      varying vec2 vUv;
      varying float vPhase;
      varying float vDistFade;
      void main() {
        vUv = uv;
        vPhase = aPhase;
        vec3 instPos = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float baseScale = length(instanceMatrix[0].xyz);
        vec3 wpCenter = (modelMatrix * vec4(instPos, 1.0)).xyz;
        float dist = distance(cameraPosition, wpCenter);
        float distScale = clamp(1.0 + dist * 0.0012, 1.0, 1.45);
        vDistFade = smoothstep(760.0, 140.0, dist);
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 worldPos = wpCenter + (right * position.x + up * position.y) * (baseScale * distScale);
        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      uniform float uTime;
      uniform vec3 uWarmColor;
      uniform vec3 uCoreColor;
      varying vec2 vUv;
      varying float vPhase;
      varying float vDistFade;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;
        float ang = atan(p.y, p.x);
        float shimmer = 0.94 + 0.06 * sin(uTime * 1.9 + vPhase);
        float core = exp(-r * r * 95.0);
        float innerHalo = exp(-r * r * 22.0) * 0.42;
        float outerHalo = pow(max(0.0, 1.0 - r), 4.5) * 0.10;
        // Subtle crisp optical spikes (zero oversized misty blobs)
        float rays6 = pow(max(0.0, cos(ang * 3.0)), 24.0);
        float rays2 = pow(max(0.0, cos(ang)), 44.0) * 0.55;
        float starBurst = (rays6 * 0.18 + rays2 * 0.10) * exp(-r * 3.8) * smoothstep(0.02, 0.10, r);
        vec3 col = mix(uWarmColor, uCoreColor, clamp(core * 1.2 + innerHalo * 0.45, 0.0, 1.0));
        float alpha = (core * 1.1 + innerHalo + outerHalo + starBurst) * uOpacity * vDistFade * shimmer;
        gl_FragColor = vec4(col * (0.95 + core * 0.85), clamp(alpha, 0.0, 1.0));
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });
  const lampStarMesh = new THREE.InstancedMesh(starGeo, lampStarMat, starData.length);
  const starDummy = new THREE.Object3D();
  starData.forEach((d, i) => {
    starDummy.position.set(d.x, d.y, d.z);
    starDummy.rotation.set(0, 0, 0);
    starDummy.scale.setScalar(d.s);
    starDummy.updateMatrix();
    lampStarMesh.setMatrixAt(i, starDummy.matrix);
  });
  lampStarMesh.instanceMatrix.needsUpdate = true;
  lampStarMesh.castShadow = false;
  lampStarMesh.receiveShadow = false;
  lampStarMesh.frustumCulled = false;
  lampStarMesh.renderOrder = 6;
  lampStarMesh.visible = false;
  lampStarMesh.userData.noGtao = true;
  g.add(lampStarMesh);
  ctx.lampGlows.push(lampStarMesh);
  ctx.roadHideList?.push(lampStarMesh);
  void glowTex;

  // Road-aligned elongated Gaussian light pools (19x34m along roads) + 12x12m courtyard lamp pools
  const softPoolTex = createSoftLightPoolTex();
  const poolPlaneGeo = new THREE.PlaneGeometry(1, 1);
  poolPlaneGeo.rotateX(-Math.PI / 2);
  const poolT: Array<[number, number, number, number, number, number, number, number, number]> = lampPos.map((p) => {
    const [hx, hz] = lampHeadXZ(p);
    return [hx, 0.29, hz, 0, p[2], 0, 9.5, 1, 14.0];
  });
  clPos.forEach((c) => {
    poolT.push([c[0], 0.29, c[1], 0, 0, 0, 7.5, 1, 7.5]);
  });
  ctx.poolMat = new THREE.MeshBasicMaterial({
    map: softPoolTex,
    color: 0xffd28a,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    blending: THREE.AdditiveBlending,
  });
  const poolM = inst(poolPlaneGeo, ctx.poolMat, poolT);
  poolM.castShadow = false;
  poolM.receiveShadow = false;
  poolM.renderOrder = 4;
  poolM.frustumCulled = false;
  poolM.visible = false;
  poolM.userData.noGtao = true;
  g.add(poolM);
  ctx.lampPools = poolM;
  ctx.roadHideList?.push(poolM);

  const coneG = new THREE.CylinderGeometry(0.12, 2.6, 6.7, 16, 1, true);
  coneG.translate(0, -3.35, 0);
  const coneT = lampPos.map<[number, number, number]>((p) => {
    const [hx, hz] = lampHeadXZ(p);
    return [hx, 6.78, hz];
  });
  ctx.lampConeMat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      { uColor: { value: new THREE.Color(0xffd284) }, uOpacity: { value: 0 } },
    ]),
    vertexShader: `
      #include <common>
      #include <fog_pars_vertex>
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vV;
      varying vec3 vAxis;
      varying vec3 vW;
      varying float vDistFade;
      void main() {
        vUv = uv;
        vec4 mp = vec4(position, 1.0);
        vec3 n = normal;
        vec3 ax = vec3(0.0, 1.0, 0.0);
        #ifdef USE_INSTANCING
          mp = instanceMatrix * mp;
          n = mat3(instanceMatrix) * n;
          ax = mat3(instanceMatrix) * ax;
        #endif
        vec4 wp = modelMatrix * mp;
        vW = wp.xyz;
        vDistFade = smoothstep(260.0, 88.0, distance(cameraPosition, wp.xyz));
        vec4 mvPosition = viewMatrix * wp;
        vN = normalize(normalMatrix * n);
        vAxis = normalize(normalMatrix * ax);
        vV = -mvPosition.xyz;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vV;
      varying vec3 vAxis;
      varying vec3 vW;
      varying float vDistFade;
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        vec3 N = normalize(vN);
        vec3 V = normalize(vV);
        float h = smoothstep(0.0, 0.25, vUv.y) * pow(clamp(vUv.y, 0.0, 1.0), 1.45);
        float rim = pow(abs(dot(N, V)), 1.65);
        float axial = 1.0 - pow(abs(dot(V, normalize(vAxis))), 2.6);
        float dust = 0.5 + 0.5 * sin(vW.x * 3.1 + sin(vW.z * 2.3 + vW.y * 1.7) * 1.7);
        float a = uOpacity * vDistFade * 0.12 * h * rim * axial * (0.82 + 0.18 * dust);
        gl_FragColor = vec4(uColor, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    fog: true,
  });
  const coneM = inst(coneG, ctx.lampConeMat, coneT);
  coneM.castShadow = false;
  coneM.receiveShadow = false;
  coneM.renderOrder = 5;
  coneM.frustumCulled = false;
  coneM.visible = false;
  coneM.userData.noGtao = true;
  g.add(coneM);
  ctx.lampCones = coneM;
  ctx.roadHideList?.push(coneM);

  const spillT: Array<[number, number, number, number, number, number, number, number, number]> = [];
  buildings.forEach((b) => {
    if (b.kind === 'teaching') {
      const sz = b.z < 0 ? -1 : 1;
      spillT.push([b.high.x, 0.30, b.z + sz * (b.high.d / 2 + 5), -Math.PI / 2, 0, 0, 38, 22, 1]);
    } else if (b.id === 'A10') {
      spillT.push([187, 0.30, 56.8, -Math.PI / 2, 0, 0, 24, 34, 1]);
    } else if (b.w) {
      spillT.push([b.x, 0.30, b.z + b.d / 2 + 5, -Math.PI / 2, 0, 0, Math.min(42, Math.max(28, b.w * 0.62)), 20, 1]);
    }
  });
  ctx.spillMat = new THREE.MeshBasicMaterial({
    map: softPoolTex,
    color: 0xffd592,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    blending: THREE.AdditiveBlending,
  });
  const spillM = inst(new THREE.PlaneGeometry(1, 1), ctx.spillMat, spillT);
  spillM.castShadow = false;
  spillM.receiveShadow = false;
  spillM.renderOrder = 5;
  spillM.visible = false;
  spillM.userData.noGtao = true;
  g.add(spillM);
  ctx.buildingSpills = spillM;
  ctx.roadHideList?.push(spillM);

  // 1-draw-call architectural facade wall-wash uplighting (North Gate, Library, Hongyi, Kunlun Eye, Gym & Pool)
  const washGeo = new THREE.PlaneGeometry(1, 1);
  washGeo.translate(0, 0.5, 0);
  const washMat = new THREE.ShaderMaterial({
    uniforms: { uOpacity: { value: 0 } },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vCol;
      void main() {
        vUv = uv;
        #ifdef USE_INSTANCING_COLOR
          vCol = instanceColor;
        #else
          vCol = vec3(1.0, 0.82, 0.52);
        #endif
        vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vCol;
      void main() {
        float h = pow(clamp(1.0 - vUv.y, 0.0, 1.0), 1.85) * smoothstep(0.0, 0.06, vUv.y);
        float side = pow(sin(vUv.x * 3.14159265), 1.55);
        float a = uOpacity * h * side * 0.18;
        if (a < 0.002) discard;
        gl_FragColor = vec4(vCol * 1.15, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const warmGold = new THREE.Color(0xffcf82);
  const coolCyan = new THREE.Color(0x98d4ff);
  const washEntries: Array<[number, number, number, number, number, number, THREE.Color]> = [];
  const pushWash = (x: number, y: number, z: number, ry: number, w: number, h: number, col: THREE.Color) => {
    washEntries.push([x, y, z, ry, w, h, col]);
  };
  // 北大门 4 monumental piers (tightly matched to 5.0m pier width so zero bleed into night sky or barrier boxes!)
  const gateX = -2.4;
  [-45.0, -15.1, 15.1, 45.0].forEach((ox) => {
    const pzArc = -188.0 - 6.0 * Math.pow(ox / 45.0, 2);
    const yawArc = Math.atan((12.0 * ox) / (45.0 * 45.0));
    pushWash(gateX + ox, 0.45, pzArc - 2.26, yawArc + Math.PI, 4.7, 12.6, warmGold);
    pushWash(gateX + ox, 0.45, pzArc + 2.26, yawArc, 4.7, 12.6, warmGold);
  });
  // (Removed warmRed beam wash behind 北大门 lettering — keeps crisp calligraphy with zero red fog halo)
  // 图书馆 stepped facade uplights (4 warm gold + 4 cool crown)
  pushWash(-291.25, 0.25, -56.0, 0, 46, 18, warmGold);
  pushWash(-291.25, 0.25, -120.2, Math.PI, 46, 18, warmGold);
  pushWash(-259.2, 0.25, -88.1, Math.PI / 2, 46, 18, warmGold);
  pushWash(-323.3, 0.25, -88.1, -Math.PI / 2, 46, 18, warmGold);
  pushWash(-291.25, 16.0, -56.8, 0, 52, 8.5, coolCyan);
  pushWash(-291.25, 16.0, -119.4, Math.PI, 52, 8.5, coolCyan);
  // 弘毅楼 N/S portico warm architectural grazing lights
  pushWash(223.0, 0.2, -133.6, Math.PI, 44, 13.0, warmGold);
  pushWash(223.0, 0.2, -82.0, 0, 44, 13.0, warmGold);
  // 昆仑之眼 central jade & warm gold ring uplighting
  for (let wi = 0; wi < 6; wi++) {
    const ang = (wi / 6) * Math.PI * 2;
    pushWash(Math.cos(ang) * 9.5, 0.4, Math.sin(ang) * 9.5, -ang + Math.PI / 2, 9.5, 10.5, wi % 2 === 0 ? coolCyan : warmGold);
  }
  // 体育馆 & 游泳馆 cool architectural accent grazing
  pushWash(822.0, 0.2, 11.0, Math.PI / 2, 42, 14.0, coolCyan);
  pushWash(895.8, 0.2, -32.0, Math.PI, 48, 12.0, coolCyan);
  pushWash(895.8, 0.2, 54.0, 0, 48, 12.0, coolCyan);
  const washMesh = new THREE.InstancedMesh(washGeo, washMat, washEntries.length);
  const wDummy = new THREE.Object3D();
  washEntries.forEach(([x, y, z, ry, w, h, col], i) => {
    wDummy.position.set(x, y, z);
    wDummy.rotation.set(0, ry, 0);
    wDummy.scale.set(w, h, 1);
    wDummy.updateMatrix();
    washMesh.setMatrixAt(i, wDummy.matrix);
    washMesh.setColorAt(i, col);
  });
  washMesh.instanceMatrix.needsUpdate = true;
  if (washMesh.instanceColor) washMesh.instanceColor.needsUpdate = true;
  washMesh.castShadow = false;
  washMesh.receiveShadow = false;
  washMesh.frustumCulled = false;
  washMesh.renderOrder = 5;
  washMesh.visible = false;
  washMesh.userData.noGtao = true;
  g.add(washMesh);
  ctx.facadeUplights = washMesh;
  ctx.facadeUplightMat = washMat;
  ctx.roadHideList?.push(washMesh);

  // ---- 3. 园区地下缆线管沟化：移除遮挡北大门的架空电线杆与悬线 ----

  // ---- 4. 停车位 + 风格化汽车 + 自行车 ----
  const lineT: Array<[number, number, number, number, number, number]> = [];
  const carT: Array<[number, number, number, number, number, number]> = [];
  const carC: THREE.Color[] = [];
  const bikeT: Array<[number, number, number, number, number, number]> = [];
  const autoPaintPalette = [
    0xf2f4f7, 0xc9d1da, 0x4b5563, 0x1f2937, 0x1e40af,
    0x1d4e89, 0x991b1b, 0xb91c1c, 0x166534, 0x0f766e,
    0x6b7280, 0x9a3412,
  ];
  function parkRow(cx: number, cz: number, n: number, dir: 'h' | 'v') {
    for (let i = 0; i < n; i++) {
      const px = cx + (dir === 'h' ? i * 3 : 0);
      const pz = cz + (dir === 'h' ? 0 : i * 3);
      lineT.push([px, 0.235, pz, 0, dir === 'h' ? 0 : Math.PI / 2, 0]);
      if (rnd() < 0.62) {
        // Seated cleanly on asphalt top (y = 0.20) so tires & contact AO shadow pads never sink below pavement
        carT.push([px, 0.20, pz, 0, dir === 'h' ? 0 : Math.PI / 2, 0]);
        carC.push(new THREE.Color(autoPaintPalette[Math.floor(rnd() * autoPaintPalette.length)]));
      }
    }
  }
  // 0_0 roi11 exact: Parking lot due NORTH of A9 游泳馆 (X[897..940], Z[-156..-66], 3 N-S stall cols + 1 white coach bus!)
  parkRow(904, -150, 24, 'v');
  parkRow(919, -150, 24, 'v');
  parkRow(936, -150, 20, 'v');
  // Canteen east service bay (0_0 roi07: X[278..286], Z[30..85])
  parkRow(281, 36, 14, 'v');
  // Shared vehicle lamp & tire materials hoisted so A9 coach bus + instanced cars + player vehicles share them cleanly
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x1b2028, roughness: 0.85 });
  const hubMat = new THREE.MeshStandardMaterial({ color: 0xd8e0ea, roughness: 0.22, metalness: 0.86, envMapIntensity: 0.9 });
  const carTrimMat = new THREE.MeshStandardMaterial({ color: 0x1b222c, roughness: 0.48, metalness: 0.36, envMapIntensity: 0.38 });
  const carGlassMat = makeVehicleGlass();
  const carBodyMat = makeVehicleClearcoat(0xffffff, 0.16, 0.44, 0.038);
  const carShadowMat = getVehicleContactShadowMat(-3);
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0xb82220,
    emissive: new THREE.Color(0xff2c22),
    emissiveIntensity: 0,
    roughness: 0.32,
  });
  const hlMat = new THREE.MeshStandardMaterial({
    color: 0xfff8dc,
    emissive: new THREE.Color(0xfff0b8),
    emissiveIntensity: 0,
  });
  ctx.nightMats.push({ mat: tailMat, night: 2.2 }, { mat: hlMat, night: 2.6 });

  // Detailed campus coach bus grounded cleanly on asphalt top (y=0.20) along east edge of A9 north lot
  const busBuilt = buildCampusVehicle('campus-bus', { hlMat, tailMat, tireMat });
  busBuilt.group.position.set(936, 0.20, -73.5);
  busBuilt.group.rotation.y = Math.PI; // face south matching original lot orientation
  g.add(busBuilt.group);
  ctx.collide.addAABB(934.2, 937.8, -78.2, -68.8, 3.2, '园区大巴');
  g.add(
    inst(
      new THREE.BoxGeometry(0.18, 0.03, 5.2),
      new THREE.MeshStandardMaterial({ color: 0xf4f7fa, roughness: 0.52, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }),
      lineT
    )
  );

  // Sleek low-poly spline-lofted sedan geometry (built -Z forward, rotated PI so +Z is forward matching routes/lamps!)
  const carHullGeo = buildSplineLoftHull(
    [
      { z: -2.28, yBot: 0.24, yBelt: 0.55, yTop: 0.65, wBot: 0.74, wBelt: 0.83, wTop: 0.72 },
      { z: -1.96, yBot: 0.22, yBelt: 0.69, yTop: 0.77, wBot: 0.84, wBelt: 0.91, wTop: 0.82 },
      { z: -1.55, yBot: 0.21, yBelt: 0.80, yTop: 0.87, wBot: 0.90, wBelt: 0.95, wTop: 0.86 },
      { z: -1.08, yBot: 0.21, yBelt: 0.88, yTop: 0.93, wBot: 0.92, wBelt: 0.96, wTop: 0.87 },
      { z: -0.45, yBot: 0.21, yBelt: 0.89, yTop: 0.94, wBot: 0.92, wBelt: 0.96, wTop: 0.88 },
      { z: 0.20,  yBot: 0.21, yBelt: 0.90, yTop: 0.94, wBot: 0.92, wBelt: 0.96, wTop: 0.88 },
      { z: 0.88,  yBot: 0.21, yBelt: 0.91, yTop: 0.96, wBot: 0.92, wBelt: 0.96, wTop: 0.87 },
      { z: 1.42,  yBot: 0.22, yBelt: 0.92, yTop: 0.97, wBot: 0.91, wBelt: 0.95, wTop: 0.85 },
      { z: 1.88,  yBot: 0.25, yBelt: 0.89, yTop: 0.96, wBot: 0.88, wBelt: 0.92, wTop: 0.82 },
      { z: 2.14,  yBot: 0.29, yBelt: 0.83, yTop: 0.91, wBot: 0.84, wBelt: 0.89, wTop: 0.77 },
      { z: 2.28,  yBot: 0.34, yBelt: 0.74, yTop: 0.83, wBot: 0.76, wBelt: 0.82, wTop: 0.70 },
    ],
    14
  );
  const carG = mergeGeos([
    carHullGeo,
    box(1.24, 0.045, 0.88, 0, 1.355, 0.02),
    box(1.42, 0.04, 0.12, 0, 0.925, 2.14),
    box(0.20, 0.095, 0.14, -0.96, 0.95, -0.72),
    box(0.20, 0.095, 0.14, 0.96, 0.95, -0.72),
  ]).rotateY(Math.PI);
  const carGlassG = buildSplineLoftHull(
    [
      { z: -1.14, yBot: 0.90, yBelt: 0.94, yTop: 0.97, wBot: 0.80, wBelt: 0.78, wTop: 0.72 },
      { z: -0.44, yBot: 0.92, yBelt: 1.15, yTop: 1.35, wBot: 0.82, wBelt: 0.76, wTop: 0.65 },
      { z: 0.44,  yBot: 0.92, yBelt: 1.15, yTop: 1.35, wBot: 0.82, wBelt: 0.76, wTop: 0.64 },
      { z: 1.24,  yBot: 0.93, yBelt: 1.05, yTop: 1.12, wBot: 0.79, wBelt: 0.73, wTop: 0.63 },
      { z: 1.60,  yBot: 0.93, yBelt: 0.96, yTop: 0.98, wBot: 0.75, wBelt: 0.71, wTop: 0.65 },
    ],
    10
  ).rotateY(Math.PI);
  const carTrimG = mergeGeos([
    box(1.80, 0.11, 3.74, 0, 0.25, 0),
    box(1.26, 0.14, 0.07, 0, 0.44, -2.27),
    box(1.48, 0.13, 0.08, 0, 0.34, 2.27),
    box(1.62, 0.10, 0.05, 0, 0.78, 2.275),
    box(0.14, 0.04, 0.06, -0.86, 0.92, -0.72),
    box(0.14, 0.04, 0.06, 0.86, 0.92, -0.72),
    box(0.03, 0.36, 0.08, -0.78, 1.16, 0.05),
    box(0.03, 0.36, 0.08, 0.78, 1.16, 0.05),
  ]).rotateY(Math.PI);
  const wheelPts: Array<[number, number]> = [
    [-0.86, 1.34],
    [0.86, 1.34],
    [-0.86, -1.34],
    [0.86, -1.34],
  ];
  const wheelG = mergeGeos(
    wheelPts.map(([wx, wz]) =>
      new THREE.CylinderGeometry(0.33, 0.33, 0.24, 12).rotateZ(Math.PI / 2).translate(wx, 0.33, wz)
    )
  );
  const hubGeos: THREE.BufferGeometry[] = [];
  for (const [wx, wz] of wheelPts) {
    const side = wx < 0 ? -1 : 1;
    hubGeos.push(
      new THREE.TorusGeometry(0.20, 0.022, 5, 12).rotateY(Math.PI / 2).translate(wx + side * 0.11, 0.33, wz),
      new THREE.CylinderGeometry(0.06, 0.06, 0.25, 8).rotateZ(Math.PI / 2).translate(wx, 0.33, wz)
    );
    for (let sp = 0; sp < 5; sp++) {
      const sb = new THREE.BoxGeometry(0.028, 0.38, 0.036);
      sb.rotateX((sp / 5) * Math.PI);
      sb.translate(wx + side * 0.105, 0.33, wz);
      hubGeos.push(sb);
    }
  }
  const hubG = mergeGeos(hubGeos);
  const tailGeo = mergeGeos([
    box(0.36, 0.065, 0.05, -0.58, 0.78, -2.305),
    box(0.68, 0.042, 0.05, 0, 0.78, -2.305),
    box(0.36, 0.065, 0.05, 0.58, 0.78, -2.305),
  ]);
  const carShadowGeo = new THREE.PlaneGeometry(2.38, 5.05).rotateX(-Math.PI / 2).translate(0, 0.03, 0);
  const parkFallbackGroup = new THREE.Group();
  const parkShadowMesh = inst(carShadowGeo, carShadowMat, carT);
  parkShadowMesh.castShadow = false;
  parkShadowMesh.receiveShadow = false;
  parkShadowMesh.frustumCulled = false;
  parkFallbackGroup.add(
    parkShadowMesh,
    inst(carG, carBodyMat, carT, carC),
    inst(carTrimG, carTrimMat, carT),
    inst(wheelG, tireMat, carT),
    inst(hubG, hubMat, carT),
    inst(carGlassG, carGlassMat, carT),
    inst(tailGeo, tailMat, carT)
  );
  g.add(parkFallbackGroup);

  const bikeC: THREE.Color[] = [];
  const bikePalette = [0x2878c4, 0x269e7a, 0xd8a82e, 0xc8453a, 0xdce4ee];
  for (let bI = 0; bI < 24; bI++) {
    bikeT.push([-125 + (bI % 12) * 1.1, 0, -13 + Math.floor(bI / 12) * 1.4, 0, Math.PI / 2, 0]);
    bikeC.push(new THREE.Color(bikePalette[bI % bikePalette.length]));
  }
  const bFrameParts: THREE.BufferGeometry[] = [];
  const bMetalParts: THREE.BufferGeometry[] = [];
  const bDarkParts: THREE.BufferGeometry[] = [];
  pushCommuterBikeParts(0, bFrameParts, bMetalParts, bDarkParts);
  const bikeFrameMesh = inst(mergeGeos(bFrameParts), makeVehicleClearcoat(0xffffff, 0.22, 0.48, 0.025), bikeT, bikeC);
  const bikeMetalMesh = inst(mergeGeos(bMetalParts), rackMetalMat, bikeT);
  const bikeDarkMesh = inst(mergeGeos(bDarkParts), tireMat, bikeT);
  bikeFrameMesh.frustumCulled = bikeMetalMesh.frustumCulled = bikeDarkMesh.frustumCulled = false;
  g.add(bikeFrameMesh, bikeMetalMesh, bikeDarkMesh);
  ctx.roadHideList?.push(bikeFrameMesh, bikeMetalMesh, bikeDarkMesh);

  // ---- 5. 斑马线 (0_0 real intersections, raised cleanly above 0.202 asphalt) ----
  const zebT: Array<[number, number, number, number, number, number]> = [];
  (
    [
      [0, -257, 0],
      [-130, -257, 0],
      [115, -257, 0],
      [0, -176, 0],
      [405, -18.5, 1],
      [405, 12.5, 1],
      [298, 168, 1],
    ] as const
  ).forEach((z) => {
    for (let i = -4; i <= 4; i++) {
      zebT.push([z[0] + i * 1.1, 0.212, z[1], 0, z[2] ? Math.PI / 2 : 0, 0]);
    }
  });
  const zebMat = new THREE.MeshStandardMaterial({
    color: 0xf7f9fc,
    roughness: 0.25,
    metalness: 0.08,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const zebMesh = inst(new THREE.BoxGeometry(0.6, 0.02, 5.5), zebMat, zebT);
  g.add(zebMesh);
  ctx.roadHideList?.push(zebMesh);
  ctx.nightMats.push({ mat: zebMat, night: 0.25 });

  // ---- 6. 东西运动场 + 西运动场东侧 2排羽毛球+5排篮球（FIELD_W2 已归入和田县第三小学） ----
  buildSportsFields(ctx, g, landmarks[3], landmarks[4]);

  // ---- 7. 相思湖全要素景观（1:1 真实湖盆坐标 448,238） ----
  buildXiangsiLakeLandscape(ctx, g);

  // 精细化相思湖大鹅（流线白羽躯干 + 双折翼 + 上翘尾羽 + S形曲线脖颈 + 橙红扁嘴与额瘤 + 黑眼珠 + 椭圆巡游波纹）
  const gooseBodyGeos: THREE.BufferGeometry[] = [
    new THREE.SphereGeometry(0.46, 12, 10).scale(1.48, 0.72, 0.88).translate(0, 0.28, 0),
    new THREE.SphereGeometry(0.32, 10, 8).scale(1.05, 0.92, 0.86).translate(0.42, 0.34, 0),
    new THREE.SphereGeometry(0.38, 10, 8).scale(1.38, 0.48, 0.32).rotateZ(-0.14).rotateY(0.10).translate(-0.10, 0.44, 0.28),
    new THREE.SphereGeometry(0.38, 10, 8).scale(1.38, 0.48, 0.32).rotateZ(-0.14).rotateY(-0.10).translate(-0.10, 0.44, -0.28),
    new THREE.ConeGeometry(0.24, 0.44, 7).rotateZ(Math.PI * 0.36).translate(-0.72, 0.42, 0),
    new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.42, 0.42, 0),
        new THREE.Vector3(0.56, 0.66, 0),
        new THREE.Vector3(0.48, 0.96, 0),
        new THREE.Vector3(0.54, 1.18, 0),
      ]),
      14,
      0.088,
      8,
      false
    ),
    new THREE.SphereGeometry(0.14, 10, 8).scale(1.22, 0.95, 0.88).translate(0.57, 1.22, 0),
  ];
  const gooseBillGeos: THREE.BufferGeometry[] = [
    new THREE.ConeGeometry(0.068, 0.22, 8).rotateZ(-Math.PI / 2).scale(1, 0.56, 0.86).translate(0.76, 1.20, 0),
    new THREE.SphereGeometry(0.052, 8, 6).translate(0.68, 1.29, 0),
  ];
  const gooseEyeGeos: THREE.BufferGeometry[] = [
    new THREE.SphereGeometry(0.022, 6, 5).translate(0.62, 1.26, 0.095),
    new THREE.SphereGeometry(0.022, 6, 5).translate(0.62, 1.26, -0.095),
  ];
  const gooseSeeds: Array<{ cx: number; cz: number; rx: number; rz: number; spd: number; phase: number }> = [
    { cx: 438, cz: 232, rx: 14, rz: 9, spd: 0.14, phase: 0.0 },
    { cx: 446, cz: 238, rx: 11, rz: 10, spd: -0.11, phase: 1.4 },
    { cx: 430, cz: 244, rx: 10, rz: 7, spd: 0.16, phase: 2.7 },
    { cx: 454, cz: 230, rx: 12, rz: 8, spd: -0.13, phase: 3.9 },
    { cx: 426, cz: 234, rx: 9, rz: 6.5, spd: 0.15, phase: 4.8 },
    { cx: 442, cz: 246, rx: 13, rz: 8.5, spd: -0.12, phase: 5.5 },
  ];
  const swanT: Array<[number, number, number, number, number, number]> = gooseSeeds.map((s) => [s.cx + s.rx, WATER_Y, s.cz, 0, 0, 0]);
  const gooseBodyMat = new THREE.MeshStandardMaterial({ color: 0xfbfcfe, roughness: 0.54, metalness: 0.02 });
  const gooseBillMat = new THREE.MeshStandardMaterial({ color: 0xe36624, roughness: 0.42 });
  const gooseEyeMat = new THREE.MeshStandardMaterial({ color: 0x111317, roughness: 0.12 });
  const gooseRippleMat = new THREE.MeshBasicMaterial({
    color: 0xe8f4ff,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
  });
  const swanBodyMesh = inst(mergeGeos(gooseBodyGeos), gooseBodyMat, swanT);
  const swanBillMesh = inst(mergeGeos(gooseBillGeos), gooseBillMat, swanT);
  const swanEyeMesh = inst(mergeGeos(gooseEyeGeos), gooseEyeMat, swanT);
  const gooseRippleMesh = inst(
    new THREE.RingGeometry(0.42, 0.72, 16).rotateX(-Math.PI / 2).translate(-0.18, 0.02, 0),
    gooseRippleMat,
    swanT
  );
  gooseRippleMesh.castShadow = false;
  gooseRippleMesh.receiveShadow = false;
  gooseRippleMesh.userData.noGtao = true;
  g.add(swanBodyMesh, swanBillMesh, swanEyeMesh, gooseRippleMesh);
  ctx.roadHideList?.push(swanBodyMesh, swanBillMesh, swanEyeMesh, gooseRippleMesh);

  // Interactive swan feeding pellets + expanding ripples + attraction target
  const swanFeedTarget = { x: 440, z: 238, until: -1 };
  let lastSwanTime = 0;
  const pelletCount = 12;
  const pelletMesh = inst(
    new THREE.SphereGeometry(0.11, 6, 5),
    new THREE.MeshStandardMaterial({ color: 0xf6c453, emissive: new THREE.Color(0x9a6410), emissiveIntensity: 0.35, roughness: 0.6 }),
    Array.from({ length: pelletCount }, () => [440, WATER_Y - 2, 238, 0, 0, 0, 0.01, 0.01, 0.01])
  );
  pelletMesh.castShadow = false;
  pelletMesh.receiveShadow = false;
  pelletMesh.frustumCulled = false;
  g.add(pelletMesh);
  ctx.roadHideList?.push(pelletMesh);
  const pelletSeeds = Array.from({ length: pelletCount }, (_, i) => ({
    ang: (i / pelletCount) * Math.PI * 2 + (i % 3) * 0.35,
    rad: 0.8 + (i % 4) * 0.75,
    phase: i * 0.7,
  }));
  const feedRippleMat = new THREE.MeshBasicMaterial({ color: 0xf4fbff, transparent: true, opacity: 0.0, depthWrite: false });
  const feedRipple = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.72, 24).rotateX(-Math.PI / 2), feedRippleMat);
  feedRipple.position.set(440, WATER_Y + 0.025, 238);
  feedRipple.visible = false;
  feedRipple.userData.noGtao = true;
  g.add(feedRipple);
  ctx.roadHideList?.push(feedRipple);
  let feedSplashStart = -99;

  ctx.feedSwans = (px: number, pz: number) => {
    const tx = THREE.MathUtils.clamp(px, 412, 468);
    const tz = THREE.MathUtils.clamp(pz, 214, 260);
    swanFeedTarget.x = tx;
    swanFeedTarget.z = tz;
    swanFeedTarget.until = lastSwanTime + 12.0;
    feedSplashStart = lastSwanTime;
    feedRipple.position.set(tx, WATER_Y + 0.025, tz);
    feedRipple.visible = true;
    return '🦢 已抛洒饲料，相思湖白鹅正在游过来！';
  };

  updaters.push((t) => {
    lastSwanTime = t;
    const d = new THREE.Object3D();
    const feeding = t < swanFeedTarget.until;
    const feedFade = feeding ? THREE.MathUtils.clamp((swanFeedTarget.until - t) / 2.2, 0, 1) : 0;
    gooseSeeds.forEach((s, i) => {
      const ang = t * s.spd + s.phase;
      let gx = s.cx + Math.cos(ang) * s.rx;
      let gz = s.cz + Math.sin(ang) * s.rz;
      let vx = -Math.sin(ang) * s.rx * s.spd;
      let vz = Math.cos(ang) * s.rz * s.spd;
      if (feeding) {
        const pull = 0.62 * THREE.MathUtils.smoothstep(feedFade, 0, 1);
        const slotAng = i * (Math.PI * 2 / gooseSeeds.length) + t * 0.16;
        const tx = swanFeedTarget.x + Math.cos(slotAng) * 4.8;
        const tz = swanFeedTarget.z + Math.sin(slotAng) * 3.8;
        const ox = gx;
        const oz = gz;
        gx = THREE.MathUtils.lerp(gx, tx, pull);
        gz = THREE.MathUtils.lerp(gz, tz, pull);
        vx = (tx - ox) * 0.35 + vx * 0.2;
        vz = (tz - oz) * 0.35 + vz * 0.2;
      }
      const heading = Math.atan2(-vz, vx);
      const bobY = WATER_Y - 0.04 + Math.sin(t * 2.1 + i * 1.7) * 0.028;
      const pitch = Math.sin(t * 1.8 + i * 2.1) * 0.045;
      d.position.set(gx, bobY, gz);
      d.rotation.set(0, heading, pitch);
      d.scale.set(1, 1, 1);
      d.updateMatrix();
      swanBodyMesh.setMatrixAt(i, d.matrix);
      swanBillMesh.setMatrixAt(i, d.matrix);
      swanEyeMesh.setMatrixAt(i, d.matrix);
      const ripScale = 1.0 + 0.16 * Math.sin(t * 3.0 + i * 1.3);
      d.position.set(gx, WATER_Y + 0.015, gz);
      d.rotation.set(0, heading, 0);
      d.scale.set(ripScale * 1.25, 1, ripScale);
      d.updateMatrix();
      gooseRippleMesh.setMatrixAt(i, d.matrix);
    });
    swanBodyMesh.instanceMatrix.needsUpdate = true;
    swanBillMesh.instanceMatrix.needsUpdate = true;
    swanEyeMesh.instanceMatrix.needsUpdate = true;
    gooseRippleMesh.instanceMatrix.needsUpdate = true;

    pelletMesh.visible = feeding;
    if (feeding) {
      pelletSeeds.forEach((ps, pi) => {
        const drift = 0.28 * Math.sin(t * 1.8 + ps.phase);
        const sc = 0.9 + 0.25 * feedFade;
        d.position.set(
          swanFeedTarget.x + Math.cos(ps.ang) * (ps.rad + drift),
          WATER_Y + 0.04 + Math.sin(t * 3.4 + ps.phase) * 0.025,
          swanFeedTarget.z + Math.sin(ps.ang) * (ps.rad + drift)
        );
        d.rotation.set(0, ps.ang, 0);
        d.scale.set(sc, sc * 0.75, sc);
        d.updateMatrix();
        pelletMesh.setMatrixAt(pi, d.matrix);
      });
      pelletMesh.instanceMatrix.needsUpdate = true;
    }
    const rAge = t - feedSplashStart;
    if (rAge >= 0 && rAge < 2.2) {
      const k = rAge / 2.2;
      feedRipple.visible = true;
      feedRipple.scale.setScalar(1 + k * 7.5);
      feedRippleMat.opacity = (1 - k) * 0.55;
    } else {
      feedRipple.visible = false;
    }
  });

  const benT: Array<[number, number, number]> = [
    [395, 0, 192],
    [412, 0, 192],
    [472, 0, 286],
    [-196, 0, 253],
    [212, 0, 248],
  ];
  const benG = mergeGeos([
    box(2, 0.12, 0.6, 0, 0.45, 0),
    box(2, 0.5, 0.1, 0, 0.75, -0.3),
    box(0.12, 0.45, 0.5, -0.85, 0.22, 0),
    box(0.12, 0.45, 0.5, 0.85, 0.22, 0),
  ]);
  const benMesh = inst(benG, new THREE.MeshStandardMaterial({ color: 0x99744a, roughness: 0.88 }), benT);
  g.add(benMesh);
  ctx.roadHideList?.push(benMesh);

  // 花带 + 中轴单旗杆 (座落于 northGate 构建的国旗台基座之上)
  const flT2: Array<[number, number, number, number, number, number, number, number, number]> = [];
  const flC: THREE.Color[] = [];
  for (let fI = 0; fI < 90; fI++) {
    flT2.push([-60 + (fI % 30) * 4.1, 0.25, 190 + Math.floor(fI / 30) * 2.2, 0, 0, 0, 0.85, 0.85, 0.85]);
    flC.push(new THREE.Color().setHSL(rnd() < 0.5 ? 0.94 : 0.11, 0.82, 0.58));
  }
  const flMesh2 = inst(new THREE.IcosahedronGeometry(0.42, 0), new THREE.MeshStandardMaterial({ roughness: 0.9 }), flT2, flC);
  g.add(flMesh2);
  ctx.roadHideList?.push(flMesh2);

  // Exact 0_0 3DGS central axis flagpole at (-1.16, -109.5), total tip height ~19.6m (DSM peak = 19.58m!)
  const flagX = -1.16;
  const flagZ = -109.5;
  const poleT: Array<[number, number, number]> = [[flagX, 0.95, flagZ]];
  const fpG = new THREE.CylinderGeometry(0.08, 0.15, 18.5, 10);
  fpG.translate(0, 9.25, 0);
  g.add(inst(fpG, new THREE.MeshStandardMaterial({ color: 0xe6ecf2, metalness: 0.72, roughness: 0.28 }), poleT));
  const finial = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 12, 10),
    new THREE.MeshStandardMaterial({ color: 0xf4c44e, metalness: 0.78, roughness: 0.22 })
  );
  finial.position.set(flagX, 19.6, flagZ);
  g.add(finial);

  const flagGeo = new THREE.PlaneGeometry(4.8, 3.2, 24, 14);
  const flagMat = new THREE.MeshStandardMaterial({
    map: createPrcFlagTex(),
    roughness: 0.62,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const flag = new THREE.Mesh(flagGeo, flagMat);
  flag.position.set(flagX + 2.4, 17.6, flagZ);
  flag.castShadow = true;
  g.add(flag);

  const basePos = Float32Array.from(flagGeo.attributes.position.array as ArrayLike<number>);
  let flagAcc = 0.04;
  updaters.push((t, dt) => {
    flagAcc += dt;
    if (flagAcc < 0.032) return;
    flagAcc = 0;
    const p = flagGeo.attributes.position;
    const gust = 0.78 + 0.22 * Math.sin(t * 1.15) + 0.12 * Math.sin(t * 2.7 + 0.8);
    for (let i = 0; i < p.count; i++) {
      const bx = basePos[i * 3];
      const by = basePos[i * 3 + 1];
      const k = Math.max(0, (bx + 2.4) / 4.8);
      const env = Math.pow(k, 1.15);
      const waveZ =
        (Math.sin(bx * 1.55 - t * 5.6) * 0.42 +
          Math.sin(bx * 3.1 - t * 8.4 + by * 0.9) * 0.14 +
          Math.cos(by * 2.4 + t * 3.8) * 0.08) *
        env *
        gust;
      const flutterY = (Math.sin(bx * 2.2 - t * 6.2) * 0.16 - 0.18 * (1.0 - gust * 0.55)) * env;
      const pullX = bx - 0.24 * env * env * (0.45 + 0.55 * Math.sin(t * 2.2 + by * 0.4));
      p.setXYZ(i, pullX, by + flutterY, waveZ);
    }
    p.needsUpdate = true;
    flagGeo.computeVertexNormals();
  });

  // ---- 8. 真实 0_0 车道右行车流（零压楼、零穿水，北环路按中国右行标准修正） ----
  const routes = [
    { ax: 'h' as const, fix: -178.2, dir: -1, a: -360, b: 840 },
    { ax: 'h' as const, fix: -173.8, dir: 1, a: -360, b: 840 },
    { ax: 'h' as const, fix: -18.5, dir: -1, a: 155, b: 602 },
    { ax: 'h' as const, fix: 12.5, dir: 1, a: 155, b: 602 },
    { ax: 'h' as const, fix: 165.8, dir: -1, a: -195, b: 595 },
    { ax: 'h' as const, fix: 170.2, dir: 1, a: -195, b: 595 },
    { ax: 'v' as const, fix: -390.2, dir: 1, a: -160, b: 280 },
    { ax: 'v' as const, fix: -385.8, dir: -1, a: -160, b: 280 },
    { ax: 'v' as const, fix: 136.8, dir: 1, a: -160, b: 290 },
    { ax: 'v' as const, fix: 141.2, dir: -1, a: -160, b: 290 },
    { ax: 'v' as const, fix: 295.8, dir: 1, a: -160, b: 155 },
    { ax: 'v' as const, fix: 300.2, dir: -1, a: -160, b: 155 },
  ];
  const mvT: Array<[number, number, number]> = [];
  const mvC: THREE.Color[] = [];
  const mvS: Array<{ s: number; sp: number }> = [];
  routes.forEach((r) => {
    mvT.push([0, 0.20, 0]);
    mvC.push(new THREE.Color(autoPaintPalette[Math.floor(rnd() * autoPaintPalette.length)]));
    mvS.push({ s: r.a + rnd() * (r.b - r.a), sp: 6 + rnd() * 3 });
  });
  const mvFallbackGroup = new THREE.Group();
  const mvMesh = inst(carG, carBodyMat, mvT, mvC);
  mvMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mvMesh.frustumCulled = false;
  mvFallbackGroup.add(mvMesh);

  const mvShadow = inst(carShadowGeo, carShadowMat, mvT);
  mvShadow.castShadow = false;
  mvShadow.receiveShadow = false;
  const mvTrim = inst(carTrimG, carTrimMat, mvT);
  const mvWheel = inst(wheelG, tireMat, mvT);
  const mvHub = inst(hubG, hubMat, mvT);
  const mvGlass = inst(carGlassG, carGlassMat, mvT);
  const mvTail = inst(tailGeo, tailMat, mvT);
  [mvShadow, mvTrim, mvWheel, mvHub, mvGlass, mvTail].forEach((m) => {
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    mvFallbackGroup.add(m);
  });

  const hlGeo = mergeGeos([
    box(0.38, 0.075, 0.06, -0.58, 0.61, 2.295),
    box(0.38, 0.075, 0.06, 0.58, 0.61, 2.295),
  ]);
  const hlMesh = inst(hlGeo, hlMat, mvT);
  hlMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  hlMesh.frustumCulled = false;
  mvFallbackGroup.add(hlMesh);
  g.add(mvFallbackGroup);

  interface GlbTrafficCar {
    group: THREE.Group;
    wheels: THREE.Object3D[];
    lights?: THREE.Mesh[];
  }
  let mvGlbCars: Array<GlbTrafficCar | null> | null = null;

  const mvDummy = new THREE.Object3D();
  updaters.push((t, dt) => {
    void t;
    routes.forEach((r, i) => {
      const st = mvS[i];
      st.s += st.sp * dt * r.dir;
      if (st.s > r.b) st.s = r.a;
      if (st.s < r.a) st.s = r.b;
      const x = r.ax === 'h' ? st.s : r.fix;
      const z = r.ax === 'h' ? r.fix : st.s;
      const ry = r.ax === 'h' ? (r.dir > 0 ? Math.PI / 2 : -Math.PI / 2) : r.dir > 0 ? 0 : Math.PI;
      if (i === 3) {
        if (!ctx.shuttlePose) ctx.shuttlePose = { x, z, yaw: ry, active: true };
        else {
          ctx.shuttlePose.x = x;
          ctx.shuttlePose.z = z;
          ctx.shuttlePose.yaw = ry;
          ctx.shuttlePose.active = true;
        }
      }
      const mc = mvGlbCars && mvGlbCars[i];
      if (mc) {
        mc.group.position.set(x, 0.20, z);
        mc.group.rotation.set(0, ry, 0);
        const wSpin = (st.sp * dt) / 0.34;
        mc.wheels.forEach((w) => {
          w.rotation.x += wSpin;
        });
        mvDummy.position.set(x, -10, z);
        mvDummy.scale.setScalar(0);
      } else {
        mvDummy.position.set(x, 0.20, z);
        mvDummy.rotation.set(0, ry, 0);
        mvDummy.scale.setScalar(1);
      }
      mvDummy.updateMatrix();
      mvMesh.setMatrixAt(i, mvDummy.matrix);
      mvShadow.setMatrixAt(i, mvDummy.matrix);
      mvTrim.setMatrixAt(i, mvDummy.matrix);
      hlMesh.setMatrixAt(i, mvDummy.matrix);
      mvWheel.setMatrixAt(i, mvDummy.matrix);
      mvHub.setMatrixAt(i, mvDummy.matrix);
      mvGlass.setMatrixAt(i, mvDummy.matrix);
      mvTail.setMatrixAt(i, mvDummy.matrix);
    });
    [mvMesh, mvShadow, mvTrim, hlMesh, mvWheel, mvHub, mvGlass, mvTail].forEach((m) => (m.instanceMatrix.needsUpdate = true));
  });

  // ---- 9. 湖喷泉 + 鸟群 ----
  const FN = 110;
  const fPos = new Float32Array(FN * 3);
  const fSeed: Array<[number, number, number]> = [];
  for (let fi2 = 0; fi2 < FN; fi2++) fSeed.push([fi2 % 3, rnd(), rnd()]);
  const fG = new THREE.BufferGeometry();
  fG.setAttribute('position', new THREE.BufferAttribute(fPos, 3));
  const fMat = new THREE.PointsMaterial({
    color: 0xd0f5ff,
    size: 0.38,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const fountain = new THREE.Points(fG, fMat);
  fountain.visible = false;
  fountain.frustumCulled = false;
  g.add(fountain);
  ctx.roadHideList?.push(fountain);

  const birdT: Array<[number, number, number]> = Array.from({ length: 10 }, () => [0, 0, 0]);
  const birdG = mergeGeos([box(0.5, 0.06, 0.12, 0, 0, 0), box(0.5, 0.04, 0.12, -0.25, 0, 0), box(0.5, 0.04, 0.12, 0.25, 0, 0)]);
  const birdMat = new THREE.MeshStandardMaterial({ color: 0x9ea8b4, roughness: 0.88, transparent: true, opacity: 0.55 });
  const birdMesh = inst(birdG, birdMat, birdT);
  birdMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  birdMesh.frustumCulled = false;
  g.add(birdMesh);
  ctx.roadHideList?.push(birdMesh);

  const birdDummy = new THREE.Object3D();
  updaters.push((t) => {
    fountain.visible = ctx.fountainOn && ctx.quality.particles;
    if (fountain.visible) {
      for (let i = 0; i < FN; i++) {
        const sd = fSeed[i];
        const u = (t * 0.55 + sd[1]) % 1;
        const ring = sd[0];
        const rr = 2 + ring * 3 + u * 2.5;
        const ang = sd[2] * Math.PI * 2 + t * 0.2;
        fPos[i * 3] = 448 + Math.cos(ang) * rr;
        fPos[i * 3 + 1] = 0.3 + Math.sin(u * Math.PI) * (7 - ring * 1.6);
        fPos[i * 3 + 2] = 238 + Math.sin(ang) * rr;
      }
      fG.attributes.position.needsUpdate = true;
    }
    birdMat.opacity = 0.55 * (1 - ctx.nightF);
    for (let b2 = 0; b2 < 10; b2++) {
      const ba = t * 0.25 + b2 * 0.63;
      const br = 38 + (b2 % 3) * 10;
      birdDummy.position.set(448 + Math.cos(ba) * br, 32 + Math.sin(t * 0.8 + b2) * 2.5, 238 + Math.sin(ba) * br);
      birdDummy.rotation.set(0, -ba, Math.sin(t * 9 + b2) * 0.5);
      birdDummy.scale.setScalar(1);
      birdDummy.updateMatrix();
      birdMesh.setMatrixAt(b2, birdDummy.matrix);
    }
    birdMesh.instanceMatrix.needsUpdate = true;
  });

  // ---- 10. 西侧围网球场群 / 后勤水系 / 图书馆东水院 ----
  const v5 = new THREE.Group();
  g.add(v5);
  ctx.roadHideList?.push(v5);
  function vAdd(geos: THREE.BufferGeometry[], mat: THREE.Material, shadow = false) {
    if (!geos.length) return null;
    const m = new THREE.Mesh(mergeGeos(geos), mat);
    m.castShadow = shadow;
    m.receiveShadow = true;
    v5.add(m);
    return m;
  }
  const lib = buildings.find((b) => b.kind === 'library')!;

  const chainTex = canvasTex(64, 64, (g2) => {
    g2.clearRect(0, 0, 64, 64);
    g2.strokeStyle = 'rgba(38, 86, 62, 0.95)';
    g2.lineWidth = 2;
    for (let i = -64; i < 128; i += 8) {
      g2.beginPath();
      g2.moveTo(i, 0);
      g2.lineTo(i + 64, 64);
      g2.stroke();
      g2.beginPath();
      g2.moveTo(i + 64, 0);
      g2.lineTo(i, 64);
      g2.stroke();
    }
  });
  chainTex.wrapS = chainTex.wrapT = THREE.RepeatWrapping;
  const chainMat = new THREE.MeshStandardMaterial({ map: chainTex, transparent: true, side: THREE.DoubleSide, roughness: 0.78, alphaTest: 0.15 });
  const fenceMat = new THREE.MeshStandardMaterial({ color: 0x31664d, roughness: 0.65 });

  function fenceRect(x0: number, x1: number, z0: number, z1: number, h: number) {
    const posts: Array<[number, number, number]> = [];
    for (let x = x0; x <= x1 + 0.1; x += 4) {
      posts.push([x, h / 2, z0]);
      posts.push([x, h / 2, z1]);
    }
    for (let z = z0; z <= z1 + 0.1; z += 4) {
      posts.push([x0, h / 2, z]);
      posts.push([x1, h / 2, z]);
    }
    v5.add(inst(box(0.12, h, 0.12, 0, 0, 0), fenceMat, posts));
    const ct1 = chainTex.clone();
    ct1.needsUpdate = true;
    ct1.repeat.set((x1 - x0) / 2.5, h / 2.5);
    const cm1 = chainMat.clone();
    cm1.map = ct1;
    const p1 = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, h), cm1);
    p1.position.set((x0 + x1) / 2, h / 2, z0);
    v5.add(p1);
    const p2 = p1.clone();
    p2.position.z = z1;
    v5.add(p2);

    const ct2 = chainTex.clone();
    ct2.needsUpdate = true;
    ct2.repeat.set((z1 - z0) / 2.5, h / 2.5);
    const cm2 = chainMat.clone();
    cm2.map = ct2;
    const p3 = new THREE.Mesh(new THREE.PlaneGeometry(z1 - z0, h), cm2);
    p3.rotation.y = Math.PI / 2;
    p3.position.set(x0, h / 2, (z0 + z1) / 2);
    v5.add(p3);
    const p4 = p3.clone();
    p4.position.x = x1;
    v5.add(p4);

    vAdd(
      [
        box(x1 - x0, 0.08, 0.08, (x0 + x1) / 2, h, z0),
        box(x1 - x0, 0.08, 0.08, (x0 + x1) / 2, h, z1),
        box(0.08, 0.08, z1 - z0, x0, h, (z0 + z1) / 2),
        box(0.08, 0.08, z1 - z0, x1, h, (z0 + z1) / 2),
      ],
      fenceMat
    );
  }
  // Legacy west basketball courts & floodlights at x=-196..-176 removed (superseded by Cluster A 12 teal courts in sportsFields.ts)
  void fenceRect;
  const spTex = canvasTex(64, 64, (g2) => {
    g2.fillStyle = '#fff';
    g2.beginPath();
    g2.arc(32, 32, 30, 0, Math.PI * 2);
    g2.fill();
    g2.strokeStyle = '#c92222';
    g2.lineWidth = 7;
    g2.beginPath();
    g2.arc(32, 32, 26, 0, Math.PI * 2);
    g2.stroke();
    g2.fillStyle = '#222';
    g2.font = 'bold 30px sans-serif';
    g2.textAlign = 'center';
    g2.textBaseline = 'middle';
    g2.fillText('20', 32, 34);
  });
  // Removed misplaced speed-limit sign inside Basin 2
  void spTex;

  // 西侧无名水系「小湖子」4 盆浅水驳岸、折桥、粉色步道与 Basin 4/后勤东亭桥（ZERO 地名标签！）
  const pebTex = canvasTex(128, 128, (g2) => {
    g2.fillStyle = '#c4bfb4';
    g2.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 220; i++) {
      const px = rnd() * 128;
      const py = rnd() * 128;
      const r = 2 + rnd() * 4;
      g2.fillStyle = `rgb(${(150 + rnd() * 65) | 0}, ${(145 + rnd() * 60) | 0}, ${(135 + rnd() * 55) | 0})`;
      g2.beginPath();
      g2.arc(px, py, r, 0, Math.PI * 2);
      g2.fill();
    }
  });
  pebTex.wrapS = pebTex.wrapT = THREE.RepeatWrapping;
  pebTex.repeat.set(4, 2);
  const pebMat = new THREE.MeshStandardMaterial({ map: pebTex, roughness: 0.92 });
  const westStoneMat = new THREE.MeshStandardMaterial({ color: 0xd8dce0, roughness: 0.85 });
  const westPinkMat = new THREE.MeshStandardMaterial({ color: 0xc27b73, roughness: 0.88 });
  const westCopingGeos: THREE.BufferGeometry[] = [];
  const westPinkGeos: THREE.BufferGeometry[] = [];
  const westBridgeGeos: THREE.BufferGeometry[] = [];

  campusWaterBodies.slice(3).forEach((wb) => {
    const pts = wb.pts;
    for (let i = 0; i < pts.length; i++) {
      const [x0, z0] = pts[i];
      const [x1, z1] = pts[(i + 1) % pts.length];
      const segLen = Math.hypot(x1 - x0, z1 - z0);
      if (segLen < 0.4) continue;
      const ang = -Math.atan2(z1 - z0, x1 - x0);
      const cg = box(segLen + 0.9, 0.2, 1.1);
      cg.rotateY(ang);
      cg.translate((x0 + x1) / 2, 0.06, (z0 + z1) / 2);
      westCopingGeos.push(cg);
    }
  });
  const addWestBridge = (x0: number, z0: number, x1: number, z1: number, w = 2.6, swapHero = false, tag = '西绿带水桥') => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const mx = (x0 + x1) / 2;
    const mz = (z0 + z1) / 2;
    const ang = -Math.atan2(z1 - z0, x1 - x0);
    if (swapHero) {
      const fb = new THREE.Group();
      const bG = box(len + 0.6, 0.3, w);
      bG.rotateY(ang);
      bG.translate(mx, 0.45, mz);
      fb.add(new THREE.Mesh(bG, westStoneMat));
      v5.add(fb);
      attachHeroGlb({
        url: './assets/models/hero_arch_bridge.glb',
        parent: v5,
        position: [mx, 0.02, mz],
        rotationY: ang,
        scale: [len / 12.0, 0.85, w / 3.4],
        fallback: fb,
      });
    } else {
      const bG = box(len + 0.8, 0.26, w);
      bG.rotateY(ang);
      bG.translate(mx, 0.32, mz);
      westBridgeGeos.push(bG);
    }
    ctx.collide.addPlatform(Math.min(x0, x1) - 1.5, Math.max(x0, x1) + 1.5, Math.min(z0, z1) - 1.5, Math.max(z0, z1) + 1.5, 0.55, tag);
  };
  addWestBridge(-181, -88, -160, -76, 2.6, false, '西一池折桥');
  addWestBridge(-179, 55, -158, 55, 2.4, false, '西二池北桥');
  addWestBridge(-185, 92, -162, 98, 2.6, false, '西二池折桥');
  westBridgeGeos.push(box(8, 0.2, 8, -160, 0.14, -21));
  westBridgeGeos.push(box(12, 0.2, 11, -156, 0.14, 134));
  westBridgeGeos.push(box(10, 0.2, 14, -166, 0.14, 215));
  addWestBridge(-152, 293, -139, 307, 2.8, true, '后勤东水盆小桥');

  // West linear pond pink paths handled cleanly by single continuous addWindingRedPath() below (no duplicate floating tabs!)
  [[[-137, 190], [-139, 224], [-142, 248]]].forEach((pts) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b2 = pts[i + 1];
      const len = Math.hypot(b2[0] - a[0], b2[1] - a[1]);
      const ang = -Math.atan2(b2[1] - a[1], b2[0] - a[0]);
      const seg = box(len + 0.5, 0.06, 2.0);
      seg.rotateY(ang);
      seg.translate((a[0] + b2[0]) / 2, 0.09, (a[1] + b2[1]) / 2);
      westPinkGeos.push(seg);
    }
  });
  vAdd(westCopingGeos, pebMat, false);
  vAdd(westPinkGeos, westPinkMat, false);
  vAdd(westBridgeGeos, westStoneMat, true);

  // 后勤楼东侧小亭子（紧邻 Basin 4 西岸 (-158, 285)，接 Blender hero_pavilion.glb 热替换）
  const pavFallback = new THREE.Group();
  const pavG: THREE.BufferGeometry[] = [];
  const pavCol: THREE.BufferGeometry[] = [];
  const pavX = -158;
  const pavZ = 285;
  pavG.push(box(6, 0.5, 6, pavX, 0.25, pavZ));
  for (let pc = 0; pc < 6; pc++) {
    const pa = (pc / 6) * Math.PI * 2;
    pavCol.push(box(0.22, 3, 0.22, pavX + Math.cos(pa) * 2.4, 2, pavZ + Math.sin(pa) * 2.4));
  }
  pavG.push(new THREE.ConeGeometry(3.8, 1.8, 6).translate(pavX, 4.4, pavZ));
  pavG.push(new THREE.ConeGeometry(1.2, 0.8, 6).translate(pavX, 5.5, pavZ));
  pavG.push(box(0.15, 0.8, 0.15, pavX, 6.1, pavZ));
  const pavRoofM = new THREE.Mesh(mergeGeos(pavG), new THREE.MeshStandardMaterial({ color: 0x5d6570, roughness: 0.76 }));
  pavRoofM.castShadow = pavRoofM.receiveShadow = true;
  const pavColM = new THREE.Mesh(mergeGeos(pavCol), new THREE.MeshStandardMaterial({ color: 0x7d3228, roughness: 0.65 }));
  pavColM.castShadow = pavColM.receiveShadow = true;
  pavFallback.add(pavRoofM, pavColM);
  v5.add(pavFallback);
  attachHeroGlb({
    url: './assets/models/hero_pavilion.glb',
    parent: v5,
    position: [pavX, 0, pavZ],
    scale: 0.72,
    fallback: pavFallback,
  });
  ctx.collide.addAABB(pavX - 2.8, pavX + 2.8, pavZ - 2.8, pavZ + 2.8, 5.5, '后勤东小亭');

  // Stone plinth apron beneath B7 east hexagonal pavilion (roi03e: (-158, 285))
  vAdd([box(8.8, 0.18, 8.8, pavX, 0.09, pavZ), box(10.0, 0.10, 10.0, pavX, 0.05, pavZ)], westStoneMat, false);
  const moundMat = new THREE.MeshStandardMaterial({ color: 0x62a650, roughness: 0.96 });
  ctx.grassMats.push(moundMat);

  const supG: THREE.BufferGeometry[] = [];
  [
    [-196, 180],
    [-190, 198],
    [-180, 178],
    [-174, 194],
    [-198, 214],
  ].forEach((tp) => {
    if (isOnAnyRoad(tp[0], tp[1], 2.0)) return;
    for (let s3 = 0; s3 < 3; s3++) {
      const sa = (s3 / 3) * Math.PI * 2;
      const st = new THREE.BoxGeometry(0.08, 2.2, 0.08);
      st.rotateZ(Math.cos(sa) * 0.35);
      st.rotateX(-Math.sin(sa) * 0.35);
      st.translate(tp[0] + Math.cos(sa) * 0.5, 1.0, tp[1] + Math.sin(sa) * 0.5);
      supG.push(st);
    }
  });
  vAdd(supG, new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.75 }));

  const glPole: THREE.BufferGeometry[] = [];
  const glHead: THREE.BufferGeometry[] = [];
  const glHeadMat = new THREE.MeshStandardMaterial({
    color: 0x424852,
    emissive: new THREE.Color(0xffd788),
    emissiveIntensity: 0,
    roughness: 0.45,
  });
  ctx.nightMats.push({ mat: glHeadMat, night: 2.3 });
  [
    [-192, 188],
    [-176, 204],
    [-198, 174],
    [lib.kind !== 'teaching' ? lib.x + 70 : 0, lib.kind !== 'teaching' ? lib.z - 14 : 0],
  ].forEach((lp) => {
    glPole.push(box(0.09, 3, 0.09, lp[0], 1.5, lp[1]));
    glHead.push(new THREE.CylinderGeometry(0.5, 0.42, 0.16, 12).translate(lp[0], 3.1, lp[1]));
  });
  vAdd(glPole, new THREE.MeshStandardMaterial({ color: 0x424852, roughness: 0.55 }), true);
  vAdd(glHead, glHeadMat);

  // 西侧绿带干燥景观公园（已按 3DGS 实景移除全部 6 处不存在的西侧水池，保留草坪、红色园路与白景廊）
  {
    const redPathMat = new THREE.MeshStandardMaterial({ color: 0xc46858, roughness: 0.88 });
    const whitePergMat = new THREE.MeshStandardMaterial({ color: 0xf4f5f6, roughness: 0.62 });
    const pergWhiteGeos: THREE.BufferGeometry[] = [];
    const boulderTrs: Array<[number, number, number, number, number, number, number, number, number]> = [];
    const wgTreeTrs: Array<[number, number, number, number, number, number, number, number, number]> = [];
    const wgTreeCols: THREE.Color[] = [];
    const redPathGeos: THREE.BufferGeometry[] = [];

    const addWhiteShadePergola = (px: number, pz: number, spanZ: number, spanX = 4.2) => {
      const colsZ = Math.max(2, Math.round(spanZ / 4.2) + 1);
      for (let i = 0; i < colsZ; i++) {
        const cz2 = pz - spanZ / 2 + (i / (colsZ - 1)) * spanZ;
        pergWhiteGeos.push(box(0.24, 3.1, 0.24, px - spanX / 2 + 0.2, 1.55, cz2));
        pergWhiteGeos.push(box(0.24, 3.1, 0.24, px + spanX / 2 - 0.2, 1.55, cz2));
      }
      pergWhiteGeos.push(box(spanX, 0.28, spanZ + 0.6, px, 3.22, pz));
    };

    const addWindingRedPath = (pts: Array<[number, number]>, w = 2.1) => {
      for (let i = 0; i < pts.length - 1; i++) {
        const dx = pts[i + 1][0] - pts[i][0];
        const dz = pts[i + 1][1] - pts[i][1];
        const len = Math.hypot(dx, dz);
        const seg = box(len + 0.45, 0.04, w);
        seg.rotateY(-Math.atan2(dz, dx));
        seg.translate((pts[i][0] + pts[i + 1][0]) / 2, 0.08, (pts[i][1] + pts[i + 1][1]) / 2);
        redPathGeos.push(seg);
      }
    };

    // 1) 北段：A1/A2 西侧蜿蜒红园路 + 白景廊（移除覆盖 west-basin-1/2 的旧干爽草坪 box）
    addWindingRedPath([
      [-192, -124],
      [-190, -92],
      [-192, -62],
      [-188, -34],
    ]);
    addWindingRedPath([
      [-164, -124],
      [-162, -80],
      [-164, -34],
    ]);
    for (const pzN of [-102, -78, -54]) addWhiteShadePergola(-160, pzN, 12.5);
    for (const pzW of [-100, -56]) addWhiteShadePergola(-192, pzW, 11.0, 3.4);

    // 2) 南段：B1/B2 西侧干爽草坪与园路 + 白景廊
    addWindingRedPath([
      [-191, 24],
      [-188, 62],
      [-190, 100],
      [-188, 136],
    ]);
    addWindingRedPath([
      [-164, 24],
      [-163, 80],
      [-164, 136],
    ]);
    for (const pzS of [42, 80, 118]) addWhiteShadePergola(-160, pzS, 12.5);

    // 3) 励学楼西侧后勤水盆周圈红园路（移除覆盖 west-basin-4 的旧干爽草坪 box）
    addWindingRedPath([
      [-172, 260],
      [-170, 278],
      [-168, 294],
      [-158, 298],
      [-144, 306],
      [-120, 305],
      [-115, 290],
      [-122, 276],
      [-140, 268],
      [-156, 268],
    ]);

    // 4) 励学楼东侧园景绿地「励学东园」（避开 x=139 东侧主干道）
    vAdd(
      [
        box(64, 0.06, 62, 98, 0.035, 184),
        box(18, 0.06, 26, 74, 0.035, 137),
        box(18, 0.06, 26, 120, 0.035, 137),
      ],
      moundMat
    );
    addWindingRedPath([
      [62, 168],
      [82, 174],
      [104, 184],
      [120, 172],
      [128, 168],
    ]);
    addWindingRedPath([
      [100, 152],
      [102, 184],
      [100, 218],
    ]);
    addWhiteShadePergola(78, 194, 10.5, 4.0);
    addWhiteShadePergola(122, 194, 10.5, 4.0);

    const eastGardenTrees: Array<[number, number, boolean]> = [
      [72, 132, false],
      [126, 132, true],
      [70, 156, true],
      [88, 155, false],
      [114, 155, false],
      [130, 158, true],
      [70, 180, false],
      [92, 188, true],
      [112, 186, false],
      [131, 182, false],
      [70, 208, true],
      [90, 210, false],
      [112, 210, true],
      [130, 208, false],
    ];
    eastGardenTrees.forEach(([tx, tz, isRed], idx) => {
      if (isOnAnyRoad(tx, tz, 3.0) || pointInWater(tx, tz, 1.5)) return;
      wgTreeTrs.push([tx, 0, tz, 0, idx * 0.9, 0, 0.95, 1.05, 0.95]);
      wgTreeCols.push(new THREE.Color(isRed ? 0xe09638 : 0x5da84c));
      if (idx % 2 === 0 && !isOnAnyRoad(tx + 1.4, tz - 1.1, 2.2)) {
        boulderTrs.push([tx + 1.4, 0.14, tz - 1.1, 0, idx, 0, 0.65, 0.36, 0.65]);
      }
    });

    // 水岸垂柳（黄绿）与点景红枫（红叶）— 跳过所有道路及水体范围
    const shrubSpots: Array<[number, number, boolean]> = [
      [-135, -76, true],
      [-149, -62, false],
      [-135, -44, true],
      [-149, -30, false],
      [-135, -24, true],
      [-135, 24, true],
      [-150, 36, false],
      [-135, 48, true],
      [-150, 62, false],
      [-135, 76, true],
      [-150, 88, false],
      [-132, 207, false],
      [-92, 208, true],
    ];
    shrubSpots.forEach(([tx, tz, isRed], idx) => {
      if (isOnAnyRoad(tx, tz, 3.0) || pointInWater(tx, tz, 1.5)) return;
      wgTreeTrs.push([tx, 0, tz, 0, idx * 0.7, 0, 0.88, 0.96, 0.88]);
      wgTreeCols.push(new THREE.Color(isRed ? 0xc83d2e : 0x7cb846));
    });

    v5.add(inst(new THREE.SphereGeometry(1, 6, 4), pebMat, boulderTrs));
    vAdd(redPathGeos, redPathMat);
    vAdd(pergWhiteGeos, whitePergMat, true);
    v5.add(inst(box(0.22, 2.8, 0.22, 0, 1.4, 0), new THREE.MeshStandardMaterial({ color: 0x73513a, roughness: 0.94 }), wgTreeTrs));
    v5.add(inst(canG, canopyMat, wgTreeTrs, wgTreeCols));
  }

  // ---- 11. 宿舍院落多样化风格绿植 ----
  const cpTr: Array<[number, number, number, number, number, number, number, number, number]> = [];
  const cpTrC: THREE.Color[] = [];
  const cpSh: Array<[number, number, number, number, number, number, number, number, number]> = [];
  const cpShC: THREE.Color[] = [];
  const cpFl: Array<[number, number, number, number, number, number, number, number, number]> = [];
  const cpFlC: THREE.Color[] = [];
  const cpBe: Array<[number, number, number, number, number, number]> = [];
  const cpHe: Array<[number, number, number]> = [];

  ctx.courtPlanters.forEach((pl) => {
    const kind = Math.abs(pl.seed) % 4;
    const hw = pl.w / 2 - 1.5;
    const hd = pl.d / 2 - 1.5;
    const tree = (tx: number, tz: number, sc: number, hue: number) => {
      if (isOnAnyRoad(pl.x + tx, pl.z + tz, 2.5)) return;
      cpTr.push([pl.x + tx, 0, pl.z + tz, 0, (pl.seed % 7) * 0.4, 0, sc, sc, sc]);
      cpTrC.push(new THREE.Color().setHSL(hue, 0.54, 0.42 + (Math.abs(pl.seed) % 5) * 0.02));
    };
    const shrub = (sx: number, sz: number, sc: number, hue: number) => {
      cpSh.push([pl.x + sx, 0.45 * sc, pl.z + sz, 0, 0, 0, sc, sc, sc]);
      cpShC.push(new THREE.Color().setHSL(hue, 0.52, 0.42));
    };
    if (kind === 0) {
      tree(-hw * 0.5, -hd * 0.4, 1, 0.28);
      tree(hw * 0.5, hd * 0.4, 0.85, 0.32);
      for (let s0 = 0; s0 < 6; s0++) shrub(-hw + (s0 * (2 * hw)) / 5, hd, 0.8 + (s0 % 3) * 0.15, 0.29);
      for (let f0 = 0; f0 < 8; f0++) {
        cpFl.push([pl.x - hw + (f0 * (2 * hw)) / 7, 0.3, pl.z, 0, 0, 0, 1, 1, 1]);
        cpFlC.push(new THREE.Color().setHSL(f0 % 2 ? 0.96 : 0.12, 0.82, 0.58));
      }
    } else if (kind === 1) {
      for (let r1 = 0; r1 < 2; r1++) {
        for (let f1 = 0; f1 < 7; f1++) {
          cpFl.push([pl.x - hw + (f1 * (2 * hw)) / 6, 0.3, pl.z + (r1 ? hd * 0.5 : -hd * 0.5), 0, 0, 0, 1, 1, 1]);
          cpFlC.push(new THREE.Color().setHSL([0.95, 0.13, 0.82][(f1 + r1) % 3], 0.78, 0.6));
        }
      }
      cpBe.push([pl.x, 0.45, pl.z, 0, 0, 0]);
      [
        [-hw, -hd],
        [hw, -hd],
        [-hw, hd],
        [hw, hd],
      ].forEach((c3) => shrub(c3[0], c3[1], 1, 0.3));
    } else if (kind === 2) {
      for (let h2 = 0; h2 < 8; h2++) {
        cpHe.push([pl.x - hw + (h2 * (2 * hw)) / 7, 0.5, pl.z - hd]);
        cpHe.push([pl.x - hw + (h2 * (2 * hw)) / 7, 0.5, pl.z + hd]);
      }
      tree(-hw * 0.4, 0, 1.1, 0.27);
      tree(0, hd * 0.3, 0.9, 0.33);
      tree(hw * 0.45, -hd * 0.2, 1, 0.12); // Golden courtyard poplar accent
    } else {
      tree(-hw * 0.5, -hd * 0.3, 1.05, 0.3);
      tree(hw * 0.3, -hd * 0.5, 0.9, 0.27);
      tree(hw * 0.1, hd * 0.4, 1.15, 0.32);
      for (let s3 = 0; s3 < 8; s3++) {
        const a3 = (s3 / 8) * Math.PI * 2;
        shrub(Math.cos(a3) * hw * 0.8, Math.sin(a3) * hd * 0.8, 0.7 + (s3 % 2) * 0.2, 0.27 + (s3 % 3) * 0.03);
      }
      cpBe.push([pl.x - hw * 0.6, 0.45, pl.z + hd * 0.6, 0, Math.PI / 2, 0]);
      cpBe.push([pl.x + hw * 0.6, 0.45, pl.z - hd * 0.6, 0, Math.PI / 2, 0]);
    }
  });

  let courtTreeMat: THREE.MeshStandardMaterial | null = null;
  let courtShrubMat: THREE.MeshStandardMaterial | null = null;
  let courtFlowerMat: THREE.MeshStandardMaterial | null = null;
  if (cpTr.length) {
    const mTr = inst(box(0.2, 1.7, 0.2, 0, 0.85, 0), new THREE.MeshStandardMaterial({ color: 0x73513a, roughness: 0.94 }), cpTr);
    courtTreeMat = new THREE.MeshStandardMaterial({
      map: leafCardTex,
      alphaTest: 0.44,
      side: THREE.DoubleSide,
      roughness: 0.86,
    });
    const courtCanopy = mergeGeos([0, Math.PI / 3, (2 * Math.PI) / 3].map((ang) => new THREE.PlaneGeometry(2.3, 2.1).rotateY(ang).translate(0, 2.35, 0)));
    const mCa = inst(courtCanopy, courtTreeMat, cpTr, cpTrC);
    mTr.frustumCulled = mCa.frustumCulled = false;
    g.add(mTr, mCa);
    ctx.roadHideList?.push(mTr, mCa);
  }
  if (cpSh.length) {
    courtShrubMat = new THREE.MeshStandardMaterial({ roughness: 0.92 });
    const mSh = inst(new THREE.SphereGeometry(0.6, 7, 5), courtShrubMat, cpSh, cpShC);
    mSh.frustumCulled = false;
    g.add(mSh);
    ctx.roadHideList?.push(mSh);
  }
  if (cpFl.length) {
    courtFlowerMat = new THREE.MeshStandardMaterial({ roughness: 0.85 });
    const mFl = inst(box(0.55, 0.4, 0.55, 0, 0.2, 0), courtFlowerMat, cpFl, cpFlC);
    mFl.frustumCulled = false;
    g.add(mFl);
    ctx.roadHideList?.push(mFl);
  }
  if (cpHe.length) {
    const hedgeTex = canvasTex(128, 128, (c, w, h) => {
      c.fillStyle = '#4e843c';
      c.fillRect(0, 0, w, h);
      let s = 4219;
      const nr = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
      for (let i = 0; i < 480; i++) {
        const px = nr() * w;
        const py = nr() * h;
        const r = 1.6 + nr() * 3.4;
        const dark = nr() < 0.45;
        c.fillStyle = dark ? 'rgba(22, 48, 18, 0.42)' : 'rgba(116, 168, 76, 0.36)';
        c.beginPath();
        c.arc(px, py, r, 0, Math.PI * 2);
        c.fill();
      }
    });
    hedgeTex.wrapS = hedgeTex.wrapT = THREE.RepeatWrapping;
    hedgeTex.repeat.set(2, 1.4);
    hedgeTex.colorSpace = THREE.SRGBColorSpace;
    const hedgeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: hedgeTex,
      bumpMap: hedgeTex,
      bumpScale: 0.08,
      roughness: 0.94,
    });
    ctx.grassMats.push(hedgeMat);
    const mHe = inst(box(1.1, 0.8, 0.7, 0, 0.4, 0), hedgeMat, cpHe);
    mHe.frustumCulled = false;
    g.add(mHe);
    ctx.roadHideList?.push(mHe);
  }
  if (cpBe.length) {
    const mBe = inst(
      mergeGeos([box(1.7, 0.12, 0.55, 0, 0.45, 0), box(1.7, 0.5, 0.1, 0, 0.75, -0.25), box(0.12, 0.45, 0.5, -0.75, 0.22, 0), box(0.12, 0.45, 0.5, 0.75, 0.22, 0)]),
      new THREE.MeshStandardMaterial({ color: 0x99744a, roughness: 0.85 }),
      cpBe
    );
    mBe.frustumCulled = false;
    g.add(mBe);
    ctx.roadHideList?.push(mBe);
  }

  // ---- 12. 校园沙盘大圆盘外围公园绿带 & 远景昆仑雪山 ----
  // Rolling 3-tier Kunlun Snow Mountains beyond the 1050m circular campus disc (kept visible in Real 3DGS mode)
  const kunlun = buildKunlunRange(keepInRealGroup);

  // Seamless 4-sided Xinjiang Poplar Windbreak Ring clipped inside circular 1:1 disc (R=1560 around 250,60)
  const popT: Array<[number, number, number, number, number, number, number, number, number]> = [];
  const popC: THREE.Color[] = [];
  const pushPoplar = (px2: number, pz2: number, hMin = 7.4, hSpan = 4.2) => {
    if (Math.hypot(px2 - 250, pz2 - 60) > 1515) return;
    if (Math.abs(px2) < 28 && pz2 < -240) return;
    if (Math.abs(px2) < 92 && pz2 < -210 && pz2 > -390) return;
    if (px2 > -365 && px2 < -135 && pz2 > -425 && pz2 < -265) return;
    if (px2 > -602 && px2 < -390 && pz2 > 304 && pz2 < 482) return; // Keep 和田县实验中学 & courts completely clear
    if (px2 > -380 && px2 < -324 && pz2 > 280 && pz2 < 354) return; // Keep B7 SW utility compound clear
    if (Math.abs(pz2 + 261) < 24 || Math.abs(pz2 - 560) < 16) return;
    if (Math.abs(px2 + 680) < 16 || Math.abs(px2 - 1180) < 16) return;
    const crownW = 2.0 + rnd() * 0.85;
    popT.push([px2, -0.08, pz2, 0, rnd() * Math.PI * 2, 0, crownW, hMin + rnd() * hSpan, crownW]);
    popC.push(new THREE.Color().setHSL(rnd() < 0.24 ? 0.11 : 0.28 + rnd() * 0.04, 0.46, 0.40 + rnd() * 0.09));
  };
  for (let row = 0; row < 2; row++) {
    const offN = -402 - row * 34;
    const offS = 352 + row * 34;
    for (let px2 = -600; px2 <= 1080; px2 += 28) {
      if (Math.abs(px2 + 2) > 95 && Math.abs(px2 - 856) > 45) pushPoplar(px2 + (rnd() - 0.5) * 10, offN + (rnd() - 0.5) * 8);
      pushPoplar(px2 + (rnd() - 0.5) * 10, offS + (rnd() - 0.5) * 8);
    }
    const offW = -620 - row * 34;
    const offE = 1120 + row * 34;
    for (let pz2 = -360; pz2 <= 420; pz2 += 28) {
      pushPoplar(offW + (rnd() - 0.5) * 8, pz2 + (rnd() - 0.5) * 10);
      pushPoplar(offE + (rnd() - 0.5) * 8, pz2 + (rnd() - 0.5) * 10);
    }
  }
  // Sparse parkland groves on the outer circular greenbelt (r = 950..1460 around 250,60)
  for (let gi = 0; gi < 48; gi++) {
    const ga = (gi / 48) * Math.PI * 2 + rnd() * 0.09;
    const gr = 950 + rnd() * 510;
    const gcx = 250 + Math.cos(ga) * gr;
    const gcz = 48 + Math.sin(ga) * gr;
    if (Math.abs(gcx) < 42 && gcz < -140 && gcz > -340) continue;
    const clusterN = 3 + (gi % 3);
    for (let k = 0; k < clusterN; k++) {
      pushPoplar(gcx + (rnd() - 0.5) * 28, gcz + (rnd() - 0.5) * 28, 7.5, 5.5);
    }
  }
  const popTrunkG = new THREE.CylinderGeometry(0.06, 0.15, 0.92, 5).translate(0, 0.46, 0);
  const popTrunkMat = new THREE.MeshStandardMaterial({ color: 0xa29c91, roughness: 0.92 });
  const popTrunk = inst(popTrunkG, popTrunkMat, popT);
  popTrunk.frustumCulled = false;
  popTrunk.castShadow = false;

  const popG = mergeGeos(
    [0, Math.PI / 3, (2 * Math.PI) / 3].map((ang) => {
      const p = new THREE.PlaneGeometry(2.45, 1.08);
      p.rotateY(ang);
      p.translate(0, 0.56, 0);
      return p;
    })
  );
  const popMat = new THREE.MeshStandardMaterial({
    map: poplarSprayTex,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.88,
  });
  attachWindSway(popMat, 0.06);
  const pop = inst(popG, popMat, popT, popC);
  pop.frustumCulled = false;
  pop.castShadow = false;
  g.add(popTrunk, pop);

  // ---- 13. 和田绿洲大学城外围生态城郊与动脉交通 (Frustum-Streamed 4 Outer Quadrants) ----
  const streamer = new SpatialZoneStreamer();
  const oasisSandMat = new THREE.MeshStandardMaterial({ color: 0xdecaa7, roughness: 0.88 });
  const oasisTerracottaMat = new THREE.MeshStandardMaterial({ color: 0xc88a64, roughness: 0.84 });
  const oasisRoofMat = new THREE.MeshStandardMaterial({ color: 0x9c8262, roughness: 0.90 });
  const oasisRoadMat = new THREE.MeshStandardMaterial({ color: 0x6c7078, roughness: 0.90 });
  const oasisLineMat = new THREE.MeshStandardMaterial({ color: 0xe6e8ec, roughness: 0.82 });
  const oasisWinMat = new THREE.MeshStandardMaterial({
    color: 0x3b5870,
    roughness: 0.25,
    emissive: new THREE.Color(0xffdfa6),
    emissiveIntensity: 0,
  });
  ctx.nightMats.push({ mat: oasisWinMat, night: 0.72 });
  const oasisFieldMat = new THREE.MeshStandardMaterial({ roughness: 0.94 });
  ctx.grassMats.push(oasisFieldMat);
  const oasisCanalMat = new THREE.MeshStandardMaterial({ color: 0x2c7c94, roughness: 0.22, metalness: 0.18 });
  // Lush rounded multi-crown windbreak canopy (Y normalized for instanced height scale 11~20m!)
  const oasisCanopyGeo = mergeGeos([
    new THREE.IcosahedronGeometry(3.6, 1).scale(1.22, 0.085, 1.08).translate(0, 0.68, 0),
    new THREE.IcosahedronGeometry(2.8, 1).scale(1.12, 0.075, 1.02).translate(2.5, 0.58, 0.9),
    new THREE.IcosahedronGeometry(2.6, 1).scale(1.08, 0.075, 1.12).translate(-2.4, 0.60, -0.8),
  ]);
  const oasisCanopyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, flatShading: true });

  // Connected 4-lane z=-261 West/East wings extended to outer Hotan oasis perimeter [-1860, 2360]
  const extRoadGeos: THREE.BufferGeometry[] = [];
  const extLineGeos: THREE.BufferGeometry[] = [];
  const extYellowLineGeos: THREE.BufferGeometry[] = [];
  extRoadGeos.push(box(1230, 0.155, 30, -1245, 0.0775, -261));
  extRoadGeos.push(box(1230, 0.155, 30, 1745, 0.0775, -261));
  extYellowLineGeos.push(
    box(1230, 0.02, 0.22, -1245, 0.17, -261.35),
    box(1230, 0.02, 0.22, -1245, 0.17, -260.65),
    box(1230, 0.02, 0.22, 1745, 0.17, -261.35),
    box(1230, 0.02, 0.22, 1745, 0.17, -260.65)
  );
  for (let dx = -1840; dx <= -640; dx += 12) {
    extLineGeos.push(box(3.8, 0.02, 0.2, dx, 0.168, -268.2));
    extLineGeos.push(box(3.8, 0.02, 0.2, dx, 0.168, -253.8));
  }
  for (let dx = 1140; dx <= 2348; dx += 12) {
    extLineGeos.push(box(3.8, 0.02, 0.2, dx, 0.168, -268.2));
    extLineGeos.push(box(3.8, 0.02, 0.2, dx, 0.168, -253.8));
  }
  // Only keep the real 4-lane z=-261 arterial extensions (fake outer ring/feeder corridors removed to match 3DGS)
  const extRoadMesh = new THREE.Mesh(mergeGeos(extRoadGeos), ctx.roadMat ?? oasisRoadMat);
  g.add(extRoadMesh);
  ctx.roadHideList?.push(extRoadMesh);
  g.add(new THREE.Mesh(mergeGeos(extLineGeos), oasisLineMat));
  g.add(new THREE.Mesh(mergeGeos(extYellowLineGeos), new THREE.MeshStandardMaterial({ color: 0xebb838, roughness: 0.55 })));

  // Moving 4-lane arterial traffic cars along z = -261
  const extCarG = box(0.1, 0.1, 0.1, 0, 0, 0);
  const extCarMat = new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.4 });
  const EXT_CARS = 12;
  const extCarMesh = new THREE.InstancedMesh(extCarG, extCarMat, EXT_CARS);
  extCarMesh.visible = false;
  extCarMesh.frustumCulled = false;
  const extCarD = new THREE.Object3D();
  g.add(extCarMesh);
  const fourLanes = [-272.5, -265.0, -257.0, -249.5];
  updaters.push((t) => {
    for (let ci = 0; ci < EXT_CARS; ci++) {
      const laneIdx = ci % 4;
      const dir = laneIdx < 2 ? -1 : 1;
      const laneZ = fourLanes[laneIdx];
      const xSpan = 4000;
      const xPos = -1750 + ((((t * (16.5 + (ci % 3) * 1.8) * dir + ci * 315) % xSpan) + xSpan) % xSpan);
      extCarD.position.set(xPos, 0.155, laneZ);
      extCarD.rotation.set(0, dir > 0 ? Math.PI / 2 : -Math.PI / 2, 0);
      extCarD.updateMatrix();
      extCarMesh.setMatrixAt(ci, extCarD.matrix);
    }
    extCarMesh.instanceMatrix.needsUpdate = true;
  });

  // Register 4 lazy-built / frustum-streamed outer Hotan Oasis zones well outside 1:1 campus & exterior districts
  const quadrantSpecs: Array<{
    id: string;
    x0: number;
    x1: number;
    z0: number;
    z1: number;
    seedOff: number;
  }> = [
    { id: 'oasis_nw', x0: -2050, x1: 250, z0: -2220, z1: 60, seedOff: 101 },
    { id: 'oasis_ne', x0: 250, x1: 2550, z0: -2220, z1: 60, seedOff: 202 },
    { id: 'oasis_sw', x0: -2050, x1: 250, z0: 60, z1: 2320, seedOff: 303 },
    { id: 'oasis_se', x0: 250, x1: 2550, z0: 60, z1: 2320, seedOff: 404 },
  ];

  // Keep surveyed campus + ALL exterior districts completely clear of random oasis blocks
  const inOuterOasisBand = (wx: number, wz: number) => {
    const rDisc = Math.hypot(wx - 250, wz - 60);
    if (rDisc < 740 || rDisc > 2240) return false;
    if (wx > -1520 && wx < 2120 && wz > -1320 && wz < 1320) return false;
    if (Math.abs(wz + 261) < 38 || Math.abs(wz - 560) < 28) return false;
    if (Math.abs(wx + 680) < 28 || Math.abs(wx - 1180) < 28) return false;
    return true;
  };

  quadrantSpecs.forEach((qs) => {
    const qGroup = new THREE.Group();
    g.add(qGroup);
    ctx.roadHideList?.push(qGroup);
    const bounds = new THREE.Box3(
      new THREE.Vector3(qs.x0, -10, qs.z0),
      new THREE.Vector3(qs.x1, 45, qs.z1)
    );
    streamer.register({
      id: qs.id,
      bounds,
      group: qGroup,
      build: () => {
        let qSeed = qs.seedOff * 7919;
        const qrnd = () => {
          qSeed = (qSeed * 1664525 + 1013904223) >>> 0;
          return qSeed / 0xffffffff;
        };
        const wallTrs: Array<[number, number, number, number, number, number, number, number, number]> = [];
        const terraTrs: Array<[number, number, number, number, number, number, number, number, number]> = [];
        const roofTrs: Array<[number, number, number, number, number, number, number, number, number]> = [];
        const winTrs: Array<[number, number, number, number, number, number, number, number, number]> = [];
        const fieldTrs: Array<[number, number, number, number, number, number, number, number, number]> = [];
        const fieldCols: THREE.Color[] = [];
        const canalTrs: Array<[number, number, number, number, number, number, number, number, number]> = [];
        const oasisPopTrs: Array<[number, number, number, number, number, number, number, number, number]> = [];
        const oasisPopCols: THREE.Color[] = [];

        const step = 152;
        for (let gx = qs.x0 + 48; gx <= qs.x1 - 48; gx += step) {
          for (let gz = qs.z0 + 48; gz <= qs.z1 - 48; gz += step) {
            if (!inOuterOasisBand(gx, gz)) continue;
            const roll = qrnd();
            // Zero flat pastel rectangular stickers! Build authentic Hotan oasis poplar windbreak groves, canals & low-rise rural adobe courtyards
            if (roll < 0.45) {
              // Curving oasis irrigation canal strip + dense lush double-row poplar windbreaks (full crowns legible from 480m!)
              const len = 135 + qrnd() * 55;
              const yaw = (qrnd() - 0.5) * 0.45;
              canalTrs.push([gx, 0.11, gz, 0, yaw, 0, len, 0.18, 12.0]);
              const trees = 7 + Math.floor(qrnd() * 3);
              for (let ti = 0; ti < trees; ti++) {
                const off = -len * 0.46 + (ti / Math.max(1, trees - 1)) * len * 0.92;
                const tx = gx + Math.cos(yaw) * off + (qrnd() - 0.5) * 6;
                const tz = gz - Math.sin(yaw) * off + (ti % 2 === 0 ? -12 : 12) + (qrnd() - 0.5) * 4;
                oasisPopTrs.push([tx, -0.05, tz, 0, qrnd() * 3.14, 0, 1.55 + qrnd() * 0.4, 14.0 + qrnd() * 6.0, 1.55 + qrnd() * 0.4]);
                oasisPopCols.push(new THREE.Color().setHSL(qrnd() < 0.22 ? 0.11 : 0.27, 0.38, 0.28 + qrnd() * 0.09));
              }
            } else if (roll < 0.72) {
              // Grouped low-rise Hotan rural adobe courtyard cluster (4.6~7.5m flat-roof homes, NO skyscrapers)
              const count = 3 + Math.floor(qrnd() * 2);
              for (let hi = 0; hi < count; hi++) {
                const hw = 18 + qrnd() * 14;
                const hd = 14 + qrnd() * 10;
                const hh = 4.6 + qrnd() * 2.8;
                const hx = gx + (hi - 1.2) * 32 + (qrnd() - 0.5) * 10;
                const hz = gz + (hi % 2 === 0 ? -18 : 18) + (qrnd() - 0.5) * 10;
                const target = qrnd() < 0.62 ? wallTrs : terraTrs;
                target.push([hx, hh * 0.5, hz, 0, 0, 0, hw, hh, hd]);
                roofTrs.push([hx, hh + 0.24, hz, 0, 0, 0, hw + 0.6, 0.48, hd + 0.6]);
                winTrs.push([hx, hh * 0.56, hz + hd * 0.5 + 0.08, 0, 0, 0, hw * 0.55, hh * 0.26, 0.12]);
              }
              for (let ti = 0; ti < 4; ti++) {
                oasisPopTrs.push([gx - 42 + ti * 28, -0.05, gz + 38 + (qrnd() - 0.5) * 8, 0, qrnd() * 3.14, 0, 2.75, 16.0 + qrnd() * 6.0, 2.75]);
                oasisPopCols.push(new THREE.Color().setHSL(0.26, 0.34, 0.28));
              }
            } else {
              // Dense natural desert poplar & olive oasis grove clusters
              const groves = 5;
              for (let gi = 0; gi < groves; gi++) {
                const px = gx + (qrnd() - 0.5) * 76;
                const pz = gz + (qrnd() - 0.5) * 76;
                oasisPopTrs.push([px, -0.05, pz, 0, qrnd() * 3.14, 0, 2.65, 15.0 + qrnd() * 6.5, 2.65]);
                oasisPopCols.push(new THREE.Color().setHSL(qrnd() < 0.30 ? 0.11 : 0.27, 0.35, 0.27));
              }
            }
          }
        }

        const unitBox = box(1, 1, 1, 0, 0, 0);
        const addNoShadowInst = (
          geo: THREE.BufferGeometry,
          mat: THREE.Material,
          trs: typeof wallTrs,
          cols?: THREE.Color[]
        ) => {
          const im = inst(geo, mat, trs, cols);
          im.castShadow = false;
          im.receiveShadow = false;
          qGroup.add(im);
        };
        if (wallTrs.length) addNoShadowInst(unitBox, oasisSandMat, wallTrs);
        if (terraTrs.length) addNoShadowInst(unitBox, oasisTerracottaMat, terraTrs);
        if (roofTrs.length) addNoShadowInst(unitBox, oasisRoofMat, roofTrs);
        if (winTrs.length) addNoShadowInst(unitBox, oasisWinMat, winTrs);
        if (fieldTrs.length) addNoShadowInst(unitBox, oasisFieldMat, fieldTrs, fieldCols);
        if (canalTrs.length) addNoShadowInst(unitBox, oasisCanalMat, canalTrs);
        if (oasisPopTrs.length) {
          addNoShadowInst(popTrunkG, popTrunkMat, oasisPopTrs);
          addNoShadowInst(oasisCanopyGeo, oasisCanopyMat, oasisPopTrs, oasisPopCols);
        }
      },
    });
  });

  // Lake sailboat
  const boat = new THREE.Group();
  boat.add(
    new THREE.Mesh(
      mergeGeos([box(1.2, 0.5, 3.4, 0, 0.25, 0), box(0.1, 3.2, 0.1, 0, 1.8, 0)]),
      new THREE.MeshStandardMaterial({ color: 0x8f552d, roughness: 0.75 })
    )
  );
  const sail = new THREE.Mesh(
    new THREE.ConeGeometry(1.15, 2.6, 3),
    new THREE.MeshStandardMaterial({ color: 0xfaf7f0, roughness: 0.65, side: THREE.DoubleSide })
  );
  sail.scale.set(1, 1, 0.12);
  sail.position.set(0, 2.1, 0.3);
  boat.add(sail);
  boat.position.set(255, 0.12, 160);
  g.add(boat);
  updaters.push((t) => {
    const ba = t * 0.05;
    boat.position.set(448 + Math.cos(ba) * 22, WATER_Y + 0.16 + Math.sin(t * 1.3) * 0.04, 238 + Math.sin(ba) * 14);
    boat.rotation.y = -ba + Math.PI / 2;
    boat.rotation.z = Math.sin(t * 0.9) * 0.04;
  });

  // 4 款高颜值校园主力可驾驶车辆（纯离线 MeshPhysicalMaterial 清漆材质，V 键即时切换）
  const dCar = new THREE.Group();
  dCar.rotation.order = 'YXZ';
  const vehicleBuilds = {} as Record<VehicleKind, BuiltCampusVehicle>;
  for (const vk of VEHICLE_ORDER) {
    const built = buildCampusVehicle(vk, { hlMat, tailMat, tireMat });
    built.group.visible = vk === 'ev-sedan';
    vehicleBuilds[vk] = built;
    dCar.add(built.group);
  }
  let activeVehicleKind: VehicleKind = 'ev-sedan';
  const dWheels = vehicleBuilds[activeVehicleKind].wheels;
  const setVehicleKind = (kind: VehicleKind) => {
    activeVehicleKind = kind;
    for (const vk of VEHICLE_ORDER) {
      vehicleBuilds[vk].group.visible = vk === kind;
    }
    if (ctx.driveCar) {
      ctx.driveCar.kind = kind;
      ctx.driveCar.wheels = vehicleBuilds[kind].wheels;
      ctx.driveCar.wheelRadius = VEHICLE_SPECS[kind].wheelRadius;
    }
  };
  const driveHeadlight = new THREE.SpotLight(0xfff1d6, 0, 72, Math.PI / 4.4, 0.78, 1.8);
  driveHeadlight.castShadow = false;
  // Always visible on root group `g` so NUM_SPOT_LIGHTS never flips 0<->1 during night driving
  driveHeadlight.visible = true;
  const driveHeadlightTarget = new THREE.Object3D();
  driveHeadlight.position.set(0, 1.35, -2.0);
  driveHeadlightTarget.position.set(0, 0, -14);
  driveHeadlight.target = driveHeadlightTarget;
  keepInRealGroup.add(driveHeadlight, driveHeadlightTarget);
  const beamSrcLocal = new THREE.Vector3(0, 1.35, -2.0);
  const beamDstLocal = new THREE.Vector3(0, 0, -14);
  const syncDriveHeadlight = (nightF: number) => {
    const beamOn = dCar.visible && nightF > 0.2;
    driveHeadlight.intensity = beamOn ? ((nightF - 0.2) / 0.8) * 32 : 0;
    if (beamOn) {
      dCar.updateMatrixWorld();
      driveHeadlight.position.copy(beamSrcLocal).applyMatrix4(dCar.matrixWorld);
      driveHeadlightTarget.position.copy(beamDstLocal).applyMatrix4(dCar.matrixWorld);
      driveHeadlightTarget.updateMatrixWorld();
    }
  };

  dCar.visible = false;
  keepInRealGroup.add(dCar);
  ctx.driveCar = {
    group: dCar,
    wheels: dWheels,
    kind: activeVehicleKind,
    setKind: setVehicleKind,
    wheelRadius: VEHICLE_SPECS[activeVehicleKind].wheelRadius,
  };

  // Async upgrade default 'ev-sedan' slot to the sculpted mediastorm red convertible Targa Roadster
  // AND spawn a parked drivable display Roadster right beside North Gate plaza at (18.5, -152)
  const makeRoadsterPlateTex = () => {
    const tex = canvasTex(512, 128, (pg, pw, ph) => {
      const gr = pg.createLinearGradient(0, 0, 0, ph);
      gr.addColorStop(0, '#eef7f1');
      gr.addColorStop(1, '#36ba76');
      pg.fillStyle = gr;
      pg.fillRect(0, 0, pw, ph);
      pg.strokeStyle = '#124a2e';
      pg.lineWidth = 8;
      pg.strokeRect(5, 5, pw - 10, ph - 10);
      pg.fillStyle = '#071b12';
      pg.font = 'bold 62px "Microsoft YaHei", "PingFang SC", sans-serif';
      pg.textAlign = 'center';
      pg.textBaseline = 'middle';
      pg.fillText('新R·D02502', pw * 0.5, ph * 0.53);
    });
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  };
  const targaPromise = buildMediastormTargaRoadster(makeRoadsterPlateTex())
    .then((targa) => {
      const slot = vehicleBuilds['ev-sedan'];
      while (slot.group.children.length) slot.group.remove(slot.group.children[0]);
      slot.group.add(targa.group);
      slot.wheels = targa.wheels;
      if (ctx.driveCar && activeVehicleKind === 'ev-sedan') {
        ctx.driveCar.wheels = targa.wheels;
        ctx.driveCar.wheelRadius = 0.31;
      }
      // Clone parked display Roadster inside North Gate plaza east lane
      const parked = targa.group.clone(true);
      parked.position.set(18.5, 0.115, -152);
      parked.rotation.y = Math.PI * 0.92; // facing south-southwest toward center axis & entry camera!
      keepInRealGroup.add(parked);
      ctx.parkedRoadster = parked;
      ctx.collide.addAABB(17.3, 19.7, -154.3, -149.7, 1.5, '红色敞篷跑车');
      ctx.onMaterialsAdded?.(targa.group);
    })
    .catch((err) => {
      console.warn('[targa] fallback to procedural red coupe:', err);
    });
  ctx.vehicleGlbsLoaded = false;

  // Keep our sleek spline-lofted clearcoat sedans permanently for ALL parked & moving campus sedans
  // (removed boxy Kenney GLB overwrite that hid/disposed parkFallbackGroup & mvFallbackGroup!)
  mvGlbCars = routes.map((_, i) => {
    if (i === 0 || i === 3 || i === 5 || i === 8) {
      const vKind: VehicleKind = i === 0 ? 'campus-bus' : i === 3 ? 'sightseeing' : i === 5 ? 'ev-sedan' : 'sport-suv';
      const built = buildCampusVehicle(vKind, { hlMat, tailMat, tireMat });
      built.group.rotation.y = Math.PI;
      const wrap = new THREE.Group();
      wrap.add(built.group);
      g.add(wrap);
      return { group: wrap, wheels: built.wheels };
    }
    return null;
  });
  // Reuse sleek spline-lofted hull on the outer 4-lane arterial traffic cars too
  extCarMesh.geometry = carG;
  extCarMesh.material = carBodyMat;
  for (let ci = 0; ci < EXT_CARS; ci++) {
    extCarMesh.setColorAt(ci, new THREE.Color(autoPaintPalette[ci % autoPaintPalette.length]));
  }
  if (extCarMesh.instanceColor) extCarMesh.instanceColor.needsUpdate = true;
  extCarMesh.visible = true;
  extCarG.dispose();
  extCarMat.dispose();
  ctx.vehicleGlbsLoaded = true;
  const vehicleGlbsPromise = Promise.resolve();

  // Selective CC0 shoreline boulder accents (lazy-loaded only above 'low' tier)
  const rockFiles = [
    { url: './assets/props/rock-boulder.glb', targetSize: 1.55 },
    { url: './assets/props/rock-cluster.glb', targetSize: 2.35 },
    { url: './assets/props/rock-stream.glb', targetSize: 1.75 },
  ];
  const rockSpots: Array<[number, number, number, number]> = [];
  xiangsiLakePts.forEach(([lx, lz], idx) => {
    if (lx > 462 && lx < 482 && lz > 258 && lz < 294) return; // Keep south wooden viewing dock completely clear of boulders
    if (idx % 2 === 0) {
      rockSpots.push([lx, lz, (idx * 1.37) % (Math.PI * 2), 0.78 + ((idx * 17) % 10) * 0.065]);
    }
  });
  const wgRockSpots: Array<[number, number, number, number]> = [
    [-186, -102, 0.4, 0.95],
    [-166, -94, 1.3, 1.02],
    [-186, -62, 2.1, 0.88],
    [-168, -54, 3.0, 0.96],
    [-184, 38, 0.9, 0.86],
    [-166, 56, 2.5, 0.92],
    [-184, 92, 1.7, 0.90],
    [-166, 118, 0.3, 0.88],
  ];
  for (const rs of wgRockSpots) rockSpots.push(rs);
  const rockBatches: Array<{ mesh: THREE.InstancedMesh; maxCount: number }> = [];
  const rockMats: THREE.MeshStandardMaterial[] = [];
  const gltfLoader = new GLTFLoader();
  let rocksLoadStarted = false;
  const loadRocksIfNeeded = (tier: QualityConfig['tier']) => {
    if (tier === 'low' || rocksLoadStarted) return;
    rocksLoadStarted = true;
    rockFiles.forEach((spec, rIdx) => {
      const spots = rockSpots.filter((_, si) => si % rockFiles.length === rIdx);
      if (!spots.length) return;
      gltfLoader
        .loadAsync(spec.url)
        .then((gltf) => {
          let srcMesh: THREE.Mesh | null = null;
          gltf.scene.traverse((o) => {
            if (!srcMesh && (o as THREE.Mesh).isMesh) srcMesh = o as THREE.Mesh;
          });
          if (!srcMesh) return;
          const m = srcMesh as THREE.Mesh;
          const geo = m.geometry.clone();
          geo.computeBoundingBox();
          const bb = geo.boundingBox!;
          const maxDim = Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z) || 1;
          const normScale = spec.targetSize / maxDim;
          geo.translate(-(bb.min.x + bb.max.x) * 0.5, -bb.min.y, -(bb.min.z + bb.max.z) * 0.5);
          geo.scale(normScale, normScale, normScale);
          const rawMat = Array.isArray(m.material) ? m.material[0] : m.material;
          const mat = (rawMat.clone() as THREE.MeshStandardMaterial) || new THREE.MeshStandardMaterial({ color: 0x7b7974, roughness: 0.9 });
          mat.roughness = 0.88;
          rockMats.push(mat);
          const trs = spots.map<[number, number, number, number, number, number, number, number, number]>((sp) => [
            sp[0],
            0.04,
            sp[1],
            0,
            sp[2],
            0,
            sp[3],
            sp[3] * 0.82,
            sp[3],
          ]);
          const im = inst(geo, mat, trs);
          im.frustumCulled = false;
          im.count = Math.max(2, Math.round(trs.length * ctx.quality.foliageScale));
          ctx.roadHideList?.push(im);
          im.visible = ctx.quality.tier !== 'low';
          g.add(im);
          rockBatches.push({ mesh: im, maxCount: trs.length });
          ctx.onMaterialsAdded?.(im);
        })
        .catch(() => {
          // Optional shore detail fails gracefully if asset unavailable
        });
    });
  };
  loadRocksIfNeeded(ctx.quality.tier);

  let windPhase = 0;
  ctx.elementsUpdate = (t, dt, camPos) => {
    windPhase += dt * (ctx.weather === 'sandstorm' ? 2.4 : 1.0);
    windUniform.value = windPhase;
    lampStarMat.uniforms.uTime.value = t;
    if (ctx.roadWetUniforms?.uSunDir) {
      sunDirUniform.value.copy(ctx.roadWetUniforms.uSunDir.value).normalize();
    }
    syncDriveHeadlight(ctx.nightF);
    if (botanyHandle) {
      botanyHandle.update(t, sunDirUniform.value, lastSunCol, ctx.nightF, botFogCol, camPos);
    }
    updaters.forEach((u) => u(t, dt));
  };

  const applyQuality = (cfg: QualityConfig) => {
    loadRocksIfNeeded(cfg.tier);
    const treeCap = Math.max(12, Math.round(trT.length * cfg.foliageScale));
    if (!botanyHandle) {
      trunkMesh.count = treeCap;
      whitewashMesh.count = treeCap;
      canMesh.count = treeCap;
    } else {
      botanyHandle.setVisible(true);
    }
    const popCap = Math.max(24, Math.round(popT.length * cfg.foliageScale));
    popTrunk.count = popCap;
    pop.count = popCap;
    closeGrassMesh.visible = cfg.tier !== 'low';
    closeGrassMesh.count = Math.max(120, Math.round(grassT.length * cfg.foliageScale));
    leafDecalMesh.count = Math.max(40, Math.round(leafDecalT.length * cfg.foliageScale));
    syncLeavesVisibility();
    birdMesh.visible = cfg.particles;
    rockBatches.forEach((rb) => {
      rb.mesh.visible = cfg.tier !== 'low';
      rb.mesh.count = Math.max(2, Math.round(rb.maxCount * cfg.foliageScale));
    });
  };

  const grassBaseCols = ctx.grassMats.map((m) => m.color.clone());
  const dayWhite = new THREE.Color(0xffffff);
  const moonTreeTint = new THREE.Color(0x3a4d66);
  const moonGrassTint = new THREE.Color(0x28384a);
  const moonMappedTint = new THREE.Color(0x475c74);
  const snowFlatCol = new THREE.Color(0xa3bdce);
  const snowMapCol = new THREE.Color(0xc8dcf0);
  const snowNightCol = new THREE.Color(0x4b627f);
  const moonFlowerCol = new THREE.Color(0x45536b);
  const sandDustCol = new THREE.Color(0xc29864);
  const sandFlatCol = new THREE.Color(0xa68959);
  const sandMapCol = new THREE.Color(0xcfb184);
  const tmpTint = new THREE.Color();

  const discDayGreen = new THREE.Color(0xdcccb0);
  const updateNight = (nightF: number, weather: WeatherMode, sunCol?: THREE.Color) => {
    const snow = weather === 'snow';
    const sand = weather === 'sandstorm';
    if (sunCol) lastSunCol.copy(sunCol);
    if (ctx.scene.fog instanceof THREE.Fog || ctx.scene.fog instanceof THREE.FogExp2) {
      botFogCol.copy(ctx.scene.fog.color);
    }
    nightUniform.value = nightF;
    syncLeavesVisibility(nightF);
    syncDriveHeadlight(nightF);
    const carGlow = nightF > 0.05;
    if (mvGlbCars) {
      for (let ci = 0; ci < mvGlbCars.length; ci++) {
        const ls = mvGlbCars[ci]?.lights;
        if (ls) {
          for (let li = 0; li < ls.length; li++) ls[li].visible = carGlow;
        }
      }
    }
    // Activate restrained dry-warm atmospheric night lighting (crisp lamp heads, gentle pools, subtle cones)
    const lampGlowF = THREE.MathUtils.smoothstep(nightF, 0.12, 0.68);
    const atmScatter = snow ? 1.22 : sand ? 1.15 : 1.0;
    const glowVisible = lampGlowF > 0.01;
    lampStarMat.uniforms.uOpacity.value = Math.min(0.62, lampGlowF * 0.56 * atmScatter);
    for (let gi = 0; gi < ctx.lampGlows.length; gi++) {
      ctx.lampGlows[gi].visible = glowVisible;
    }
    if (ctx.facadeUplights && ctx.facadeUplightMat) {
      ctx.facadeUplights.visible = lampGlowF > 0.02;
      ctx.facadeUplightMat.uniforms.uOpacity.value = Math.min(0.55, lampGlowF * 0.46 * atmScatter);
    }
    if (ctx.lampPools && ctx.poolMat) {
      ctx.lampPools.visible = glowVisible;
      ctx.poolMat.opacity = Math.min(0.15, lampGlowF * 0.12 * atmScatter);
    }
    if (ctx.lampCones && ctx.lampConeMat) {
      ctx.lampCones.visible = lampGlowF > 0.02;
      ctx.lampConeMat.uniforms.uOpacity.value = Math.min(0.28, lampGlowF * (weather === 'clear' ? 0.08 : 0.24) * atmScatter);
    }
    if (ctx.buildingSpills && ctx.spillMat) {
      ctx.buildingSpills.visible = lampGlowF > 0.02;
      ctx.spillMat.opacity = Math.min(0.18, lampGlowF * 0.12 * atmScatter);
    }
    kunlun.setLighting(nightF, sunCol);
    tmpTint.copy(dayWhite);
    if (sand) tmpTint.lerp(sandDustCol, 0.45);
    else if (snow) tmpTint.lerp(snowFlatCol, 0.46);
    tmpTint.lerp(moonTreeTint, nightF * 0.9);
    canopyMat.color.copy(tmpTint);
    leafDecalMat.color.copy(tmpTint);
    leafDecalMat.opacity = snow ? 0.22 * (1 - nightF * 0.6) : 0.78 * (1 - nightF * 0.72);
    popMat.color.copy(tmpTint);
    oasisSandMat.color.setHex(snow ? 0xd9e4f0 : 0xd6c1a2).lerp(moonMappedTint, nightF * 0.82);
    oasisTerracottaMat.color.setHex(snow ? 0xc2ccd8 : 0xb97a57).lerp(moonMappedTint, nightF * 0.82);
    if (courtTreeMat) courtTreeMat.color.copy(tmpTint);
    if (courtShrubMat) courtShrubMat.color.copy(tmpTint);
    if (courtFlowerMat) courtFlowerMat.color.copy(sand ? sandDustCol : snow ? snowFlatCol : dayWhite).lerp(moonFlowerCol, nightF * 0.85);
    rockMats.forEach((rm) => rm.color.copy(tmpTint));
    if (ctx.groundMat) {
      const gCol = snow ? snowMapCol : sand ? sandMapCol : discDayGreen;
      const gNight = snow ? snowNightCol : moonMappedTint;
      ctx.groundMat.color.copy(gCol).lerp(gNight, nightF * 0.86);
    }

    ctx.grassMats.forEach((m, idx) => {
      const base = grassBaseCols[idx] || dayWhite;
      if (snow) {
        const snowCol = m.map ? snowMapCol : snowFlatCol;
        m.color.copy(snowCol).lerp(snowNightCol, nightF * 0.72);
      } else if (sand) {
        const sc = m.map ? sandMapCol : sandFlatCol;
        m.color.copy(base).lerp(sc, 0.55).lerp(moonGrassTint, nightF * 0.8);
      } else {
        const target = m.map ? moonMappedTint : moonGrassTint;
        m.color.copy(base).lerp(target, nightF * 0.66);
      }
    });
  };

  const updateWeather = (weather: WeatherMode) => {
    updateNight(ctx.nightF, weather);
    syncLeavesVisibility();
    if (ctx.roadMat) {
      ctx.roadMat.roughness = weather === 'sandstorm' ? 0.96 : weather === 'snow' ? 0.36 : Math.max(0.4, 0.92 - 0.5 * ctx.nightF);
    }
  };

  applyQuality(ctx.quality);

  // Pre-build outer streamed oasis quadrants lazily across yielded idle tasks
  void (async () => {
    await new Promise((r) => setTimeout(r, 900));
    await streamer.prewarmAllAsync(yieldToMain, (grp) => ctx.onMaterialsAdded?.(grp));
  })();

  const readyPromise = Promise.allSettled([botanyPromise, targaPromise, vehicleGlbsPromise]).then(() => {});

  return {
    applyQuality,
    updateWeather,
    updateNight,
    setStaticDecorVisible: (visible: boolean) => {
      g.visible = visible;
    },
    updateStreamer: (cam) => {
      syncDriveHeadlight(ctx.nightF);
      streamer.update(cam, 4.0);
    },
    zoneStats: () => streamer.stats(),
    readyPromise,
  };
}
