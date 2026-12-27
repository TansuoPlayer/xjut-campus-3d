import * as THREE from 'three';
import {
  canvasTex,
  createPrcFlagTex,
  createRealisticTurfTex,
  createRubberTrackTex,
} from '../../engine/stylizedTextures';
import { attachWorldDetailPbr } from '../../engine/worldDetailPbr';
import type { LandmarkDef } from '../layout';
import type { CampusContext } from '../types';
import { addMergedMesh, box, instG, mergeGeos, type InstTransform } from './architecturalKit';
import { getRealisticCourtAssets, pushRealisticHoop } from './courtFixtures';
import { createTealBasketballCourtTex } from './sportsComplex';

const sportsFlagTime = { value: 0 };

/** Advances GPU wind-wave clock for all East & West Sports Field flags and banners. */
export function updateSportsFlagTime(t: number) {
  sportsFlagTime.value = t;
}

function makeWavingFlagMat(map: THREE.Texture | null, color: number, phase: number): THREE.MeshStandardMaterial {
  const opts: THREE.MeshStandardMaterialParameters = {
    color,
    roughness: 0.62,
    metalness: 0.04,
    side: THREE.DoubleSide,
  };
  if (map) opts.map = map;
  const mat = new THREE.MeshStandardMaterial(opts);
  mat.customProgramCacheKey = () => `xjut-sports-flag-wave-${phase.toFixed(1)}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFlagTime = sportsFlagTime;
    shader.uniforms.uFlagPhase = { value: phase };
    shader.vertexShader =
      'uniform float uFlagTime;\nuniform float uFlagPhase;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        float env = pow(clamp(uv.x, 0.0, 1.0), 1.15);
        float gust = 0.78 + 0.22 * sin(uFlagTime * 1.3 + uFlagPhase);
        float wave = sin(uv.x * 8.2 - uFlagTime * 5.2 + uFlagPhase) * 0.22 * gust
                   + sin(uv.x * 16.0 - uFlagTime * 8.6 + uv.y * 2.4 + uFlagPhase) * 0.06;
        transformed.z += wave * env;
        transformed.y += cos(uv.x * 6.5 - uFlagTime * 4.4 + uFlagPhase) * 0.035 * env;
        `
      );
  };
  return mat;
}

/**
 * Generates an athletic oval stadium shape in 2D (X half-radius `r`, Z straight half-length `a`).
 */
function stadShape(r: number, a: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(r, -a);
  s.lineTo(r, a);
  s.absarc(0, a, r, 0, Math.PI, false);
  s.lineTo(-r, -a);
  s.absarc(0, -a, r, Math.PI, Math.PI * 2, false);
  s.closePath();
  return s;
}

/**
 * Adds a flat extruded horizontal oval ring/disc centered at `(cx, y, cz)`.
 */
function stadRing(
  g: THREE.Group,
  r: number,
  inner: number,
  a: number,
  y: number,
  mat: THREE.Material,
  cx: number,
  cz: number
): THREE.Mesh {
  const s = stadShape(r, a);
  if (inner > 0) s.holes.push(stadShape(inner, a));
  const geo = new THREE.ShapeGeometry(s, 44);
  geo.rotateX(-Math.PI / 2);
  geo.translate(cx, y, cz);
  const m = new THREE.Mesh(geo, mat);
  m.receiveShadow = true;
  g.add(m);
  return m;
}

/**
 * High-resolution (1024x512) outdoor broadcast LED display textures for East Sports Field:
 * - 'north': Live campus football match broadcast & weather bar
 * - 'south': Athletics & playful campus lifestyle highlight poster
 */
function createStadiumScreenTex(variant: 'north' | 'south'): THREE.CanvasTexture {
  const tex = canvasTex(1024, 512, (g, w, h) => {
    if (variant === 'north') {
      const bg = g.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0, '#0c2348');
      bg.addColorStop(0.55, '#0f394e');
      bg.addColorStop(1, '#0e4a38');
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
      // Subtle pitch arc graphics
      g.strokeStyle = 'rgba(255, 255, 255, 0.10)';
      g.lineWidth = 4;
      g.beginPath();
      g.arc(w * 0.5, h * 0.52, 130, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.moveTo(w * 0.5, 92);
      g.lineTo(w * 0.5, h - 68);
      g.stroke();
      // Header bar
      g.fillStyle = 'rgba(8, 22, 46, 0.72)';
      g.fillRect(0, 0, w, 80);
      g.fillStyle = '#e53e34';
      g.fillRect(36, 20, 128, 40);
      g.fillStyle = '#ffffff';
      g.font = 'bold 24px "Microsoft YaHei", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('● LIVE 直播', 100, 40);
      g.textAlign = 'left';
      g.font = 'bold 30px "Microsoft YaHei", sans-serif';
      g.fillText('新疆工业学院 · 东运动场校园联赛', 190, 40);
      g.textAlign = 'right';
      g.fillStyle = '#9fe2ff';
      g.font = '600 22px "Microsoft YaHei", sans-serif';
      g.fillText('和田 · 晴 22°C', w - 36, 40);
      // Main broadcast scoreboard card
      g.fillStyle = 'rgba(9, 26, 48, 0.62)';
      g.beginPath();
      g.roundRect(78, 130, w - 156, 240, 22);
      g.fill();
      g.strokeStyle = 'rgba(130, 205, 255, 0.35)';
      g.lineWidth = 3;
      g.stroke();
      // Team names
      g.fillStyle = '#e8f4ff';
      g.font = 'bold 46px "Microsoft YaHei", sans-serif';
      g.textAlign = 'center';
      g.fillText('工院联队', 265, 225);
      g.fillText('昆仑之星', w - 265, 225);
      g.fillStyle = '#7ad1ff';
      g.font = '600 22px "Microsoft YaHei", sans-serif';
      g.fillText('HOME · 蓝衣', 265, 282);
      g.fillStyle = '#ffd67a';
      g.fillText('AWAY · 金衣', w - 265, 282);
      // Score & clock
      g.fillStyle = '#ffffff';
      g.font = 'bold 112px "Segoe UI", "Consolas", sans-serif';
      g.fillText('2 : 1', w * 0.5, 232);
      g.fillStyle = '#38d98c';
      g.font = 'bold 26px "Microsoft YaHei", sans-serif';
      g.fillText('下半场  78:24', w * 0.5, 326);
      // Bottom ticker
      g.fillStyle = 'rgba(6, 18, 36, 0.80)';
      g.fillRect(0, h - 68, w, 68);
      g.fillStyle = '#f8ca5c';
      g.font = 'bold 26px "Microsoft YaHei", sans-serif';
      g.fillText('把青春种在风沙里  ·  友谊第一，进球第二  ·  加油新疆工业学院', w * 0.5, h - 34);
    } else {
      const bg = g.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0, '#1254a6');
      bg.addColorStop(0.55, '#1978b8');
      bg.addColorStop(1, '#d89b2c');
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
      // Sweeping track lane arcs graphic
      for (let i = 0; i < 4; i++) {
        g.strokeStyle = `rgba(255, 255, 255, ${0.18 - i * 0.03})`;
        g.lineWidth = 10;
        g.beginPath();
        g.arc(w * 0.96, h * 0.92, 180 + i * 38, Math.PI * 0.85, Math.PI * 1.65);
        g.stroke();
      }
      // Header ribbon
      g.fillStyle = 'rgba(10, 34, 72, 0.44)';
      g.fillRect(0, 0, w, 74);
      g.fillStyle = '#fff5da';
      g.font = 'bold 28px "Microsoft YaHei", sans-serif';
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.fillText('新疆工业学院 · 东运动场', 40, 37);
      g.textAlign = 'right';
      g.font = '600 24px "Consolas", monospace';
      g.fillText('XJUT ATHLETICS  ·  1000M READY?', w - 40, 37);
      // Main vibrant headline
      g.textAlign = 'left';
      g.fillStyle = '#ffffff';
      g.shadowColor = 'rgba(12, 34, 72, 0.35)';
      g.shadowBlur = 12;
      g.font = 'bold 74px "Microsoft YaHei", sans-serif';
      g.fillText('今天也来操场', 64, 198);
      g.fillStyle = '#ffe58c';
      g.fillText('跑两圈吧！', 64, 294);
      g.shadowBlur = 0;
      g.fillStyle = 'rgba(255, 255, 255, 0.92)';
      g.font = '600 30px "Microsoft YaHei", sans-serif';
      g.fillText('早八可以偶尔犯困  ·  夜跑和晚风绝不缺席', 64, 378);
      // Bottom badge strip
      g.fillStyle = 'rgba(8, 28, 60, 0.62)';
      g.fillRect(0, h - 68, w, 68);
      g.fillStyle = '#ffffff';
      g.textAlign = 'center';
      g.font = 'bold 25px "Microsoft YaHei", sans-serif';
      g.fillText('跑道全长 400m  ·  请注意热身与补水  ·  XJUT 校园生活频道', w * 0.5, h - 34);
    }
    // Subtle physical 4x2 LED cabinet module hairline seams
    g.strokeStyle = 'rgba(8, 12, 18, 0.16)';
    g.lineWidth = 2;
    for (let cx = 1; cx < 4; cx++) {
      g.beginPath();
      g.moveTo((w * cx) / 4, 0);
      g.lineTo((w * cx) / 4, h);
      g.stroke();
    }
    g.beginPath();
    g.moveTo(0, h * 0.5);
    g.lineTo(w, h * 0.5);
    g.stroke();
  });
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Helper to place a concrete/rail box along an arc segment between angles `a0` and `a1`.
 */
function addArcSegmentBox(
  arr: THREE.BufferGeometry[],
  cx: number,
  cz: number,
  r: number,
  a0: number,
  a1: number,
  yMid: number,
  radialThick: number,
  h: number,
  pad = 0.16
): void {
  const am = (a0 + a1) / 2;
  const arcLen = 2 * r * Math.sin(Math.abs(a1 - a0) / 2) + pad;
  const b = box(radialThick, h, arcLen, 0, 0, 0);
  // Local +X points radially outward `(cos(am), 0, sin(am))` when rotated by `-am`
  b.rotateY(-am);
  b.translate(cx + Math.cos(am) * r, yMid, cz + Math.sin(am) * r);
  arr.push(b);
}

/**
 * Builds both East (`FIELD_E`) and West (`FIELD_W`) Athletic Sports Fields:
 * - Both: terracotta 8-lane track, teal D-zones, dual-tone striped FIFA turf, markings, goals, high-mast floodlights.
 * - East Field (`FIELD_E`):
 *   - Curved multi-color tiered West main grandstand (crimson center blocks + emerald wings, stairs, silver front guardrails)
 *   - Central VIP Press Box + exposed cantilevered steel space-truss canopy & hanging speaker clusters
 *   - South curved end-zone bleacher with yellow & blue instanced seat blocks
 *   - Elevated SE black LED scoreboard + 3 flagpoles
 * - West Field (`FIELD_W`):
 *   - Removes erroneous West grandstand so West apron is clear
 *   - Adds 4 North white louvered rest pergolas + timber benches matching sand-table layout
 */
export function buildSportsFields(
  ctx: CampusContext,
  g: THREE.Group,
  fieldW: LandmarkDef,
  fieldE: LandmarkDef,
  fieldW2?: LandmarkDef
): void {
  const sf = new THREE.Group();
  g.add(sf);

  const trackMat = new THREE.MeshStandardMaterial({
    map: createRubberTrackTex(),
    color: 0xffffff,
    roughness: 0.92,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const dZoneMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({
      color: 0x4c7c6f,
      roughness: 0.92,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    }),
    { preset: 'paver', tierGroup: 'full', worldScale: 0.48, normalStrength: 0.22, roughStrength: 0.20, albedoStrength: 0.08 }
  );
  const turfMat = new THREE.MeshStandardMaterial({
    map: createRealisticTurfTex(),
    color: 0xffffff,
    roughness: 0.94,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0x4c9a42,
    roughness: 0.94,
    transparent: true,
    opacity: 0.14,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const schoolFlagTex = new THREE.TextureLoader().load('./assets/school-flag.jpg');
  schoolFlagTex.colorSpace = THREE.SRGBColorSpace;
  schoolFlagTex.anisotropy = 4;
  ctx.grassMats.push(turfMat, stripeMat);

  const chalkMat = new THREE.MeshStandardMaterial({
    color: 0xf6f5eb,
    roughness: 0.72,
    polygonOffset: true,
    polygonOffsetFactor: -5,
    polygonOffsetUnits: -5,
  });
  const apronMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({
      color: 0xd8d2c6,
      roughness: 0.92,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
    { preset: 'paver', tierGroup: 'core', worldScale: 0.40, normalStrength: 0.40, roughStrength: 0.24, albedoStrength: 0.14 }
  );
  const standWallMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({ color: 0xebe6db, roughness: 0.78 }),
    { preset: 'stucco', tierGroup: 'core', worldScale: 0.24, normalStrength: 0.44, roughStrength: 0.26, albedoStrength: 0.16 }
  );
  const stepDeckMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({ color: 0xc2c5ca, roughness: 0.86 }),
    { preset: 'granite', tierGroup: 'core', worldScale: 0.34, normalStrength: 0.44, roughStrength: 0.26, albedoStrength: 0.16 }
  );
  const canopyMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({ color: 0xf2f4f7, roughness: 0.42, metalness: 0.25 }),
    { preset: 'trim', tierGroup: 'full', worldScale: 0.80, normalStrength: 0.09, roughStrength: 0.18, albedoStrength: 0.0 }
  );
  const steelMat = new THREE.MeshStandardMaterial({ color: 0xbcc4ce, roughness: 0.34, metalness: 0.58 });
  const pressDarkMat = new THREE.MeshStandardMaterial({ color: 0x2a313b, roughness: 0.35, metalness: 0.4 });
  const woodBenchMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({ color: 0xa66e3c, roughness: 0.76 }),
    { preset: 'trim', tierGroup: 'full', worldScale: 0.68, normalStrength: 0.16, roughStrength: 0.22, albedoStrength: 0.08 }
  );

  const stripeGeos: THREE.BufferGeometry[] = [];
  const chalkGeos: THREE.BufferGeometry[] = [];
  const standWallGeos: THREE.BufferGeometry[] = [];
  const stepDeckGeos: THREE.BufferGeometry[] = [];
  const canopyGeos: THREE.BufferGeometry[] = [];
  const steelGeos: THREE.BufferGeometry[] = [];
  const darkGeos: THREE.BufferGeometry[] = [];
  const benchGeos: THREE.BufferGeometry[] = [];

  // Instanced seat transforms partitioned into 4 material groups (low draw calls!)
  const seatRed: InstTransform[] = [];
  const seatGreen: InstTransform[] = [];
  const seatYellow: InstTransform[] = [];
  const seatBlue: InstTransform[] = [];
  const floodlightTrs: InstTransform[] = [];

  // Shared Track, Turf, Chalk & Floodlight builder
  [fieldW, fieldE].forEach((f, fi) => {
    const w = f.w || 80;
    const d = f.d || 160;
    const R = w / 2;
    const a = (d - w) / 2;
    const lanes = 8;
    const lw = 1.22;
    const inner = R - lanes * lw;

    // Hollow outer white apron ring strictly outside red track (prevents solid white disc bleeding through green D-zone & turf at distance!)
    stadRing(sf, R + 2.4, R - 0.6, a + 2.2, 0.108, apronMat, f.x, f.z);
    stadRing(sf, R, inner, a, 0.126, trackMat, f.x, f.z);
    stadRing(sf, inner, 0, a, 0.136, dZoneMat, f.x, f.z);

    const pw = (inner - 4.2) * 1.52;
    const pd = a * 2 + (inner - 4.2) * 0.9;
    // Main rectangle turf (`y = 0.144`) + lighter alternating bands (`y = 0.150`)
    const fullPitch = new THREE.Mesh(new THREE.PlaneGeometry(pw, pd), turfMat);
    fullPitch.rotation.x = -Math.PI / 2;
    fullPitch.position.set(f.x, 0.144, f.z);
    fullPitch.receiveShadow = true;
    sf.add(fullPitch);
    for (let band = 0; band < 10; band += 2) {
      stripeGeos.push(box(pw, 0.012, pd / 10, f.x, 0.150, f.z - pd / 2 + ((band + 0.5) * pd) / 10));
    }

    // Track lane markings + pitch chalk lines + goals
    for (let ln = 0; ln <= lanes; ln++) {
      stadRing(sf, inner + ln * lw + 0.035, inner + ln * lw - 0.035, a, 0.156, chalkMat, f.x, f.z);
    }
    chalkGeos.push(box(pw, 0.018, 0.11, f.x, 0.160, f.z - pd / 2));
    chalkGeos.push(box(pw, 0.018, 0.11, f.x, 0.160, f.z + pd / 2));
    chalkGeos.push(box(0.11, 0.018, pd, f.x - pw / 2, 0.160, f.z));
    chalkGeos.push(box(0.11, 0.018, pd, f.x + pw / 2, 0.160, f.z));
    chalkGeos.push(box(pw, 0.018, 0.11, f.x, 0.160, f.z));
    const cir = new THREE.RingGeometry(9.15, 9.3, 48);
    cir.rotateX(-Math.PI / 2);
    cir.translate(f.x, 0.164, f.z);
    chalkGeos.push(cir);

    [-1, 1].forEach((sd) => {
      chalkGeos.push(box(22, 0.018, 0.11, f.x, 0.160, f.z + sd * (pd / 2 - 9.5)));
      chalkGeos.push(box(0.11, 0.018, 9.5, f.x - 11, 0.160, f.z + sd * (pd / 2 - 4.75)));
      chalkGeos.push(box(0.11, 0.018, 9.5, f.x + 11, 0.160, f.z + sd * (pd / 2 - 4.75)));
      const front = f.z + sd * (pd / 2 + 0.2);
      const back = front + sd * 1.8;
      const goalDepth = Math.abs(back - front);
      const zMid = (front + back) / 2;
      [-1, 1].forEach((pp) => {
        const px = f.x + pp * 3.66;
        chalkGeos.push(box(0.12, 2.5, 0.12, px, 1.25, front));
        chalkGeos.push(box(0.08, 2.5, 0.08, px, 1.25, back));
        chalkGeos.push(box(0.08, 0.08, goalDepth, px, 2.48, zMid));
        chalkGeos.push(box(0.08, 0.08, goalDepth, px, 0.06, zMid));
        // Left & right side mesh nets
        for (let t = 0.25; t < goalDepth - 0.15; t += 0.36) {
          chalkGeos.push(box(0.025, 2.42, 0.025, px, 1.24, front + sd * t));
        }
        for (let ny = 0.4; ny < 2.45; ny += 0.42) {
          chalkGeos.push(box(0.025, 0.025, goalDepth, px, ny, zMid));
        }
      });
      chalkGeos.push(box(7.44, 0.12, 0.12, f.x, 2.5, front));
      chalkGeos.push(box(7.40, 0.08, 0.08, f.x, 2.48, back));
      chalkGeos.push(box(7.40, 0.08, 0.08, f.x, 0.06, back));
      // Back net
      for (let nx = -3.6; nx <= 3.61; nx += 0.45) chalkGeos.push(box(0.025, 2.44, 0.025, f.x + nx, 1.25, back));
      for (let ny = 0.4; ny < 2.45; ny += 0.42) chalkGeos.push(box(7.32, 0.025, 0.025, f.x, ny, back));
      // Top roof net (`y = 2.48`)
      for (let nx = -3.6; nx <= 3.61; nx += 0.45) chalkGeos.push(box(0.025, 0.025, goalDepth, f.x + nx, 2.48, zMid));
      for (let t = 0.25; t < goalDepth - 0.15; t += 0.36) chalkGeos.push(box(7.32, 0.025, 0.025, f.x, 2.48, front + sd * t));
    });

    // 4 Corner high-mast floodlight positions (`fi === 1` East field slightly taller)
    const mastCorners: Array<[number, number]> = [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ];
    mastCorners.forEach(([sx, sz]) => {
      const mx = f.x + sx * (R + 6.5);
      const mz = f.z + sz * (a + R + 4.5);
      const rot = Math.atan2(-sx, -sz);
      floodlightTrs.push([mx, 0, mz, 0, rot, 0, 1, fi === 1 ? 1.1 : 0.95, 1]);
    });

    // ---- WEST FIELD (`fi === 0`): NO West Stand + 4 North White Rest Pergolas ----
    if (fi === 0) {
      const pergolaZ = f.z - a - R + 8.5; // `55 - 40 - 40 + 8.5 = -16.5`? Wait: `-25 - 6.5 = -31.5`!
      const pZ = f.z - a - R - 6.5; // `55 - 40 - 40 - 6.5 = -31.5`, north of track (`-25`), south of road (`-95`)
      const pergolaXs = [f.x - 27, f.x - 9, f.x + 9, f.x + 27];
      for (const px of pergolaXs) {
        stepDeckGeos.push(box(13.2, 0.18, 4.6, px, 0.09, pZ));
        for (const cxOff of [-5.8, 0, 5.8]) {
          for (const czOff of [-1.85, 1.85]) {
            standWallGeos.push(box(0.28, 3.25, 0.28, px + cxOff, 1.72, pZ + czOff));
          }
        }
        // Perimeter pergola ring beam & 10 roof slats
        canopyGeos.push(box(12.8, 0.34, 0.26, px, 3.45, pZ - 1.85));
        canopyGeos.push(box(12.8, 0.34, 0.26, px, 3.45, pZ + 1.85));
        canopyGeos.push(box(0.26, 0.34, 4.0, px - 6.2, 3.45, pZ));
        canopyGeos.push(box(0.26, 0.34, 4.0, px + 6.2, 3.45, pZ));
        for (let sl = -5.4; sl <= 5.45; sl += 0.9) {
          canopyGeos.push(box(0.14, 0.22, 3.7, px + sl, 3.48, pZ));
        }
        // 2 timber park benches under each pergola
        for (const bxOff of [-2.9, 2.9]) {
          benchGeos.push(box(3.4, 0.09, 0.55, px + bxOff, 0.52, pZ));
          benchGeos.push(box(3.4, 0.36, 0.08, px + bxOff, 0.78, pZ + 0.26));
          steelGeos.push(box(0.1, 0.48, 0.45, px + bxOff - 1.3, 0.28, pZ));
          steelGeos.push(box(0.1, 0.48, 0.45, px + bxOff + 1.3, 0.28, pZ));
        }
        ctx.collide.addAABB(px - 6.0, px + 6.0, pZ - 2.0, pZ + 2.0, 0.6, '西场北廊架', 0);
      }
      // Keep track of helper reference so no unused lint warning on pergolaZ
      void pergolaZ;

      // West Field 3 Ceremonial Flagpoles at East-center edge (`x = f.x + R + 2.4 = -198.6`, clear of basketball courts at x=-196)
      const wFlagX = f.x + R + 2.4;
      const wFlagPoles: THREE.BufferGeometry[] = [];
      const prcFlagTex = createPrcFlagTex();
      standWallGeos.push(box(2.2, 0.45, 8.2, wFlagX, 0.225, f.z));
      [-3.0, 0, 3.0].forEach((dz, wi) => {
        const fh = wi === 1 ? 14.0 : 12.0;
        const fz = f.z + dz;
        wFlagPoles.push(new THREE.CylinderGeometry(0.08, 0.11, fh, 8).translate(wFlagX, fh / 2 + 0.45, fz));
        if (wi === 1) {
          const fm = new THREE.Mesh(
            new THREE.PlaneGeometry(2.4, 1.6, 16, 8),
            makeWavingFlagMat(prcFlagTex, 0xffffff, 0.2)
          );
          fm.position.set(wFlagX - 1.24, fh - 0.52, fz);
          fm.rotation.y = Math.PI; // hoist edge uv.x=0 meets flagpole
          sf.add(fm);
        } else {
          const bm = new THREE.Mesh(
            new THREE.PlaneGeometry(2.3, 1.5, 16, 8),
            makeWavingFlagMat(schoolFlagTex, 0xffffff, 1.4 + wi * 0.9)
          );
          bm.position.set(wFlagX - 1.2, fh - 0.55, fz);
          bm.rotation.y = Math.PI;
          sf.add(bm);
        }
        ctx.collide.addAABB(wFlagX - 0.35, wFlagX + 0.35, fz - 0.35, fz + 0.35, fh, '西场国旗台');
      });
      addMergedMesh(sf, wFlagPoles, steelMat, true);
    }

    // ---- EAST FIELD (`fi === 1`): Curved Multi-Color Stand + Steel Truss Canopy + South Curved Stand + Scoreboard ----
    if (fi === 1) {
      const tiers = 6;
      const tierRun = 1.15;
      const tierRise = 0.46;
      const baseH = 1.8;
      // 0_0 exact West Grandstand front wall X ≈ 652.0 (track outer west edge 660.5, leaving clean 8.5m west apron)
      const frontX = f.x - R - 8.5; // 652.0 -> backX ≈ 642.3 (fits cleanly inside X[631.5..655.0], clear of X=619.5 road!)
      const backX = frontX - 2.0 - tiers * tierRun - 0.8;
      const zMin = f.z - a; // 92.5
      const zMax = f.z + a; // 180.5

      // 1) Straight West Main Grandstand Concrete Plinth, Guardrail, Tiers & Back Parapet
      // Split into 5 structural bays around BOTH the 2 recessed Red-Green junction E-W stairs (jz1, jz2)
      // and the 2 vomitory pass-through portals (vz1, vz2)
      const topH = baseH + tiers * tierRise;
      const vz1 = f.z - 21;
      const vz2 = f.z + 21;
      const jz1 = zMin + 4.8;
      const jz2 = zMax - 4.8;
      const jHalf = 1.5;
      const standBays: Array<[number, number]> = [
        [zMin, jz1 - jHalf],
        [jz1 + jHalf, vz1 - 2.6],
        [vz1 + 2.6, vz2 - 2.6],
        [vz2 + 2.6, jz2 - jHalf],
        [jz2 + jHalf, zMax],
      ];
      for (const [bz0, bz1] of standBays) {
        const bLen = bz1 - bz0;
        const bMid = (bz0 + bz1) / 2;
        standWallGeos.push(box(0.55, baseH, bLen, frontX, baseH / 2, bMid));
        // Start concrete apron strictly behind front retaining wall (frontX-2.00..frontX-0.28, zero overlap!)
        stepDeckGeos.push(box(1.72, baseH, bLen, frontX - 1.14, baseH / 2, bMid));
        for (let t = 0; t < tiers; t++) {
          const tx = frontX - 2.0 - (t + 0.5) * tierRun;
          const th = baseH + (t + 1) * tierRise;
          stepDeckGeos.push(box(tierRun - 0.008, th, bLen, tx, th / 2, bMid));
        }
        standWallGeos.push(box(0.8, topH + 1.15, bLen, backX + 0.4, (topH + 1.15) / 2, bMid));
        darkGeos.push(box(0.96, 0.12, bLen + 0.02, backX + 0.4, topH + 1.21, bMid));
        darkGeos.push(box(0.64, 0.08, bLen, frontX + 0.02, baseH + 0.04, bMid)); // Flush parapet cap atop front retaining wall
        // Crisp non-overlapping stainless vertical-picket guardrail (distinct widths & Z/Y bounds -> zero coplanar flicker!)
        steelGeos.push(box(0.096, 0.064, bLen, frontX + 0.08, baseH + 1.072, bMid)); // Wide top handrail strictly above posts
        steelGeos.push(box(0.044, 0.044, bLen, frontX + 0.08, baseH + 0.92, bMid)); // Upper-mid rail strictly narrower than posts
        steelGeos.push(box(0.044, 0.044, bLen, frontX + 0.08, baseH + 0.18, bMid)); // Lower rail strictly narrower than posts
        const nBayPosts = Math.max(2, Math.round(bLen / 1.8) + 1);
        for (let pi = 0; pi < nBayPosts; pi++) {
          const gz = bz0 + 0.05 + (pi / (nBayPosts - 1)) * Math.max(0.01, bLen - 0.10);
          steelGeos.push(box(0.072, 0.97, 0.072, frontX + 0.08, baseH + 0.565, gz));
        }
        const nPickets = Math.max(1, Math.floor((bLen - 0.30) / 0.45));
        for (let ki = 0; ki <= nPickets; ki++) {
          const pz = bz0 + 0.22 + (ki / Math.max(1, nPickets)) * Math.max(0.01, bLen - 0.44);
          steelGeos.push(box(0.022, 0.72, 0.022, frontX + 0.08, baseH + 0.55, pz));
        }
      }

      // 2 Walkable Vomitory Pass-Through Portals (`vz1 = 79.0` & `vz2 = 121.0`):
      // Suspended overhead upper wall (`y = headY .. topH+1.15`) connects grandstand bays while keeping `2.35m` walkable headroom underneath
      const eastX0 = frontX + 1.4;
      const platX0 = frontX - 7.2;
      const platX1 = frontX - 0.8;
      const platW = platX1 - platX0;
      const platMidX = (platX0 + platX1) / 2;
      const headY = baseH + 2.35;
      const stepDrop = baseH - 0.3;
      const slopeLenE = Math.hypot(2.4, stepDrop);
      const slopeAngE = Math.atan2(-stepDrop, 2.4);
      const slopeLenW = Math.hypot(2.76, stepDrop);
      const slopeAngW = Math.atan2(stepDrop, 2.76);
      for (const vz of [vz1, vz2]) {
        const pW = 5.2;
        standWallGeos.push(box(0.8, topH + 1.15 - headY, pW + 0.04, backX + 0.4, (headY + topH + 1.15) / 2, vz));
        standWallGeos.push(box(2.4, topH - headY, pW + 0.04, backX + 1.9, (headY + topH) / 2, vz));
        for (let es = 0; es < 6; es++) {
          const eh = (es + 1) * 0.3;
          stepDeckGeos.push(box(0.42, eh, pW - 0.3, eastX0 - (es + 0.5) * 0.4, eh / 2, vz));
        }
        stepDeckGeos.push(box(platW, baseH, pW, platMidX, baseH / 2, vz));
        for (let ws = 0; ws < 6; ws++) {
          const wh = (6 - ws) * 0.3;
          stepDeckGeos.push(box(0.48, wh, pW - 0.3, platX0 - (ws + 0.5) * 0.46, wh / 2, vz));
        }
        // Sloped side handrails + posts along East ascending steps, central deck & West descending steps (non-coplanar sizes!)
        for (const gzSide of [vz - pW / 2 + 0.18, vz + pW / 2 - 0.18]) {
          // East stairs rails & posts
          const rEastTop = box(slopeLenE, 0.064, 0.088);
          rEastTop.rotateZ(slopeAngE);
          rEastTop.translate(eastX0 - 1.2, (0.3 + baseH) / 2 + 0.99, gzSide);
          steelGeos.push(rEastTop);
          const rEastMid = box(slopeLenE, 0.044, 0.044);
          rEastMid.rotateZ(slopeAngE);
          rEastMid.translate(eastX0 - 1.2, (0.3 + baseH) / 2 + 0.48, gzSide);
          steelGeos.push(rEastMid);
          for (const f of [0.06, 0.5, 0.96]) {
            const px = eastX0 - f * 2.4;
            const py = 0.3 + f * stepDrop;
            steelGeos.push(box(0.070, 0.95, 0.070, px, py + 0.485, gzSide));
          }

          // Central deck rails & posts
          steelGeos.push(box(platW, 0.064, 0.088, platMidX, baseH + 0.99, gzSide));
          steelGeos.push(box(platW, 0.044, 0.044, platMidX, baseH + 0.48, gzSide));
          for (const px of [platX0 + 0.1, platMidX - 1.4, platMidX + 1.4, platX1 - 0.1]) {
            steelGeos.push(box(0.070, 0.95, 0.070, px, baseH + 0.485, gzSide));
          }

          // West stairs rails & posts
          const rWestTop = box(slopeLenW, 0.064, 0.088);
          rWestTop.rotateZ(slopeAngW);
          rWestTop.translate(platX0 - 1.38, (0.3 + baseH) / 2 + 0.99, gzSide);
          steelGeos.push(rWestTop);
          const rWestMid = box(slopeLenW, 0.044, 0.044);
          rWestMid.rotateZ(slopeAngW);
          rWestMid.translate(platX0 - 1.38, (0.3 + baseH) / 2 + 0.48, gzSide);
          steelGeos.push(rWestMid);
          for (const f of [0.06, 0.5, 0.96]) {
            const px = platX0 - f * 2.76;
            const py = baseH - f * stepDrop;
            steelGeos.push(box(0.070, 0.95, 0.070, px, py + 0.485, gzSide));
          }
        }
        ctx.collide.addSteps({
          x0: eastX0,
          z0: 0,
          axis: 'x',
          dir: -1,
          n: 6,
          rise: 0.3,
          run: 0.4,
          c0: vz - 2.3,
          c1: vz + 2.3,
          top: 'end',
          tag: '看台东上阶',
        });
        ctx.collide.addPlatform(platX0 - 0.1, platX1 + 0.1, vz - 2.4, vz + 2.4, baseH, '看台穿堂平台');
        ctx.collide.addSteps({
          x0: platX0,
          z0: 0,
          axis: 'x',
          dir: -1,
          n: 6,
          rise: 0.3,
          run: 0.46,
          c0: vz - 2.3,
          c1: vz + 2.3,
          top: 'start',
          tag: '看台西下阶',
        });
      }

      // 2 Recessed East→West Carved-In Stairways at the North & South Red-Green junctions (flush with frontX, zero clipping!)
      const jRun = 0.35;
      const jRise = baseH / 6;
      const jSlopeLen = Math.hypot(6 * jRun, baseH - jRise);
      const jSlopeAng = Math.atan2(-(baseH - jRise), 6 * jRun);
      const upperAisleSpanTiers = tiers - 0.4;
      const upperAisleSlopeLen = Math.hypot(upperAisleSpanTiers * tierRun, upperAisleSpanTiers * tierRise);
      const upperAisleSlopeAng = Math.atan2(-upperAisleSpanTiers * tierRise, upperAisleSpanTiers * tierRun);
      for (const jz of [jz1, jz2]) {
        // Lower recessed flight carved cleanly inside standBays slot (width 2.94m -> 3cm clearance each side, zero overlapping cheek walls!)
        for (let es = 0; es < 6; es++) {
          const eh = (es + 1) * jRise;
          stepDeckGeos.push(box(jRun - 0.004, eh, 2.94, frontX + 0.1 - (es + 0.5) * jRun, eh / 2, jz));
        }
        // Sloped side handrails & posts inside the carved recess (non-coplanar widths!)
        for (const gzSide of [jz - 1.34, jz + 1.34]) {
          const rTop = box(jSlopeLen, 0.060, 0.084);
          rTop.rotateZ(jSlopeAng);
          rTop.translate(frontX + 0.1 - 3 * jRun, (jRise + baseH) / 2 + 0.97, gzSide);
          steelGeos.push(rTop);
          const rMid = box(jSlopeLen, 0.042, 0.042);
          rMid.rotateZ(jSlopeAng);
          rMid.translate(frontX + 0.1 - 3 * jRun, (jRise + baseH) / 2 + 0.48, gzSide);
          steelGeos.push(rMid);
          for (const fSub of [0.08, 0.52, 0.94]) {
            const px = frontX + 0.1 - fSub * 6 * jRun;
            const py = jRise + fSub * (baseH - jRise);
            steelGeos.push(box(0.066, 0.94, 0.066, px, py + 0.47, gzSide));
          }
        }
        ctx.collide.addSteps({
          x0: frontX + 0.1,
          z0: 0,
          axis: 'x',
          dir: -1,
          n: 6,
          rise: jRise,
          run: jRun,
          c0: jz - 1.45,
          c1: jz + 1.45,
          top: 'end',
          tag: '看台内凹东西阶梯',
        });

        // Upper E-W aisle flight continuing straight -X through all 6 seating tiers (clean non-overlapping widths + walkable platforms!)
        for (let t = 0; t < tiers; t++) {
          for (let sub = 0; sub < 2; sub++) {
            const halfW = tierRun * 0.5;
            const sx = frontX - 2.0 - (t + sub * 0.5 + 0.25) * tierRun;
            const sh = baseH + (t + (sub + 1) * 0.5) * tierRise;
            stepDeckGeos.push(box(halfW - 0.004, sh, 2.94, sx, sh / 2, jz));
            ctx.collide.addPlatform(sx - halfW * 0.5, sx + halfW * 0.5, jz - 1.45, jz + 1.45, sh, '看台上阶梯');
          }
        }
        // Central steel aisle handrail along upper carved steps (stops 0.45m clear of back retaining wall!)
        const uRailX = frontX - 2.0 - upperAisleSpanTiers * tierRun * 0.5;
        const uRailY = baseH + upperAisleSpanTiers * tierRise * 0.5 + 0.95;
        const uTop = box(upperAisleSlopeLen, 0.060, 0.088);
        uTop.rotateZ(upperAisleSlopeAng);
        uTop.translate(uRailX, uRailY, jz);
        steelGeos.push(uTop);
        for (const tPost of [0, 1.8, 3.6, 5.5]) {
          const px = frontX - 2.0 - tPost * tierRun;
          const py = baseH + tPost * tierRise;
          steelGeos.push(box(0.068, 0.92, 0.068, px, py + 0.46, jz));
        }
        // Flush back retaining wall & continuous black coping cap closing the slot without overlapping adjacent standBays
        standWallGeos.push(box(0.8, topH + 1.15, jHalf * 2 - 0.006, backX + 0.4, (topH + 1.15) / 2, jz));
        darkGeos.push(box(0.96, 0.12, jHalf * 2 - 0.004, backX + 0.4, topH + 1.21, jz));
      }

      // Straight section instanced seats (`Red` central blocks + `Green` end blocks, breaking cleanly at VIP, 2 vomitory portals & 2 recessed E-W stairs!)
      for (let t = 0; t < tiers; t++) {
        const sx = frontX - 2.0 - (t + 0.5) * tierRun;
        const sy = baseH + (t + 1) * tierRise + 0.16;
        for (let sz = zMin; sz <= zMax; sz += 0.92) {
          if (sz >= f.z - 9.0 && sz <= f.z + 9.0) continue;
          if (Math.abs(sz - vz1) < 3.0 || Math.abs(sz - vz2) < 3.0) continue;
          if (Math.abs(sz - jz1) < 1.8 || Math.abs(sz - jz2) < 1.8) continue;
          const isRed = sz >= jz1 + jHalf && sz <= jz2 - jHalf;
          (isRed ? seatRed : seatGreen).push([sx, sy, sz, 0, 0, 0]);
        }
      }

      // 2) North & South Curved End Wings of West Grandstand (flush with straight section at frontX = f.x - R - 8.5!)
      const wingSweeps: Array<{ cz: number; a0: number; a1: number; nSeg: number; tag: string }> = [
        { cz: zMin, a0: Math.PI, a1: Math.PI + 0.34, nSeg: 6, tag: '东运动场北弯翼看台' },
        { cz: zMax, a0: Math.PI - 0.34, a1: Math.PI, nSeg: 6, tag: '东运动场南弯翼看台' },
      ];
      const baseR = R + 8.5;
      for (const ws of wingSweeps) {
        const stepAng = (ws.a1 - ws.a0) / ws.nSeg;
        const wingPoly: Array<[number, number]> = [];
        for (let si = 0; si <= ws.nSeg; si++) {
          const ang = ws.a0 + si * stepAng;
          wingPoly.push([f.x + Math.cos(ang) * (baseR - 0.25), ws.cz + Math.sin(ang) * (baseR - 0.25)]);
        }
        for (let si = ws.nSeg; si >= 0; si--) {
          const ang = ws.a0 + si * stepAng;
          const rOut = baseR + 2.0 + tiers * tierRun + 0.85;
          wingPoly.push([f.x + Math.cos(ang) * rOut, ws.cz + Math.sin(ang) * rOut]);
        }
        ctx.collide.addPoly(wingPoly, topH + 1.15, ws.tag);
        for (let si = 0; si < ws.nSeg; si++) {
          const sa0 = ws.a0 + si * stepAng;
          const sa1 = sa0 + stepAng;
          const sam = (sa0 + sa1) / 2;
          addArcSegmentBox(standWallGeos, f.x, ws.cz, baseR, sa0, sa1, baseH / 2, 0.55, baseH, 0.08);
          addArcSegmentBox(stepDeckGeos, f.x, ws.cz, baseR + 1.14, sa0, sa1, baseH / 2, 1.72, baseH, 0.08);
          addArcSegmentBox(darkGeos, f.x, ws.cz, baseR - 0.02, sa0, sa1, baseH + 0.04, 0.64, 0.08, 0.04); // Continuous front coping cap!
          // Matching non-overlapping stainless vertical-picket guardrail along curved wings!
          addArcSegmentBox(steelGeos, f.x, ws.cz, baseR - 0.08, sa0, sa1, baseH + 1.072, 0.096, 0.064, 0.0);
          addArcSegmentBox(steelGeos, f.x, ws.cz, baseR - 0.08, sa0, sa1, baseH + 0.92, 0.044, 0.044, 0.0);
          addArcSegmentBox(steelGeos, f.x, ws.cz, baseR - 0.08, sa0, sa1, baseH + 0.18, 0.044, 0.044, 0.0);
          for (const pAng of [sa0, sa1]) {
            steelGeos.push(
              box(0.072, 0.97, 0.072, f.x + Math.cos(pAng) * (baseR - 0.08), baseH + 0.565, ws.cz + Math.sin(pAng) * (baseR - 0.08))
            );
          }
          for (const pf of [0.16, 0.34, 0.50, 0.66, 0.84]) {
            const pkAng = sa0 + pf * stepAng;
            steelGeos.push(
              box(0.022, 0.72, 0.022, f.x + Math.cos(pkAng) * (baseR - 0.08), baseH + 0.55, ws.cz + Math.sin(pkAng) * (baseR - 0.08))
            );
          }

          for (let t = 0; t < tiers; t++) {
            const tr = baseR + 2.0 + (t + 0.5) * tierRun;
            const th = baseH + (t + 1) * tierRise;
            addArcSegmentBox(stepDeckGeos, f.x, ws.cz, tr, sa0, sa1, th / 2, tierRun + 0.08, th);
            // 2 emerald green seats per radial segment
            for (const fSub of [-0.25, 0.25]) {
              const sAng = sam + fSub * stepAng;
              const seatX = f.x + Math.cos(sAng) * tr;
              const seatZ = ws.cz + Math.sin(sAng) * tr;
              // Face inward toward arc center `(f.x, ws.cz)`: local +X rotated by `-sAng + Math.PI` points inward
              seatGreen.push([seatX, th + 0.16, seatZ, 0, Math.PI - sAng, 0]);
            }
          }
          addArcSegmentBox(standWallGeos, f.x, ws.cz, baseR + 2.0 + tiers * tierRun + 0.4, sa0, sa1, (topH + 1.15) / 2, 0.8, topH + 1.15);
          addArcSegmentBox(darkGeos, f.x, ws.cz, baseR + 2.0 + tiers * tierRun + 0.4, sa0, sa1, topH + 1.21, 0.96, 0.12, 0.04);
        }
      }

      // 3) Central VIP Press Box + Cantilevered Exposed Steel Space-Truss Canopy
      const vipZ0 = f.z - 8.5;
      const vipZ1 = f.z + 8.5;
      const vipH = 8.4;
      for (const vz of [f.z - 7.8, f.z - 2.6, f.z + 2.6, f.z + 7.8]) {
        standWallGeos.push(box(0.75, vipH - 2.0, 0.85, frontX - 9.0, (vipH + 2.0) / 2, vz));
        standWallGeos.push(box(0.75, vipH - 2.6, 0.85, frontX - 2.8, (vipH + 2.6) / 2, vz));
        standWallGeos.push(box(7.5, 0.68, 0.72, frontX - 5.9, vipH - 0.15, vz));
      }
      darkGeos.push(box(1.6, 3.2, 15.2, frontX - 7.6, 6.2, f.z));
      // VIP press box front window mullions & sill/head frame bars
      steelGeos.push(box(0.18, 0.12, 15.4, frontX - 6.76, 7.82, f.z));
      steelGeos.push(box(0.18, 0.12, 15.4, frontX - 6.76, 4.58, f.z));
      for (let mz = f.z - 7.5; mz <= f.z + 7.55; mz += 2.5) {
        steelGeos.push(box(0.14, 3.24, 0.10, frontX - 6.76, 6.2, mz));
      }
      standWallGeos.push(box(1.8, 1.35, 16.5, frontX - 2.6, 4.9, f.z));
      // Two compact field-side team dugouts nestled inside the 8.5m West apron (clear of vomitory portals & track)
      for (const dzOff of [-10.5, 10.5]) {
        const dz = f.z + dzOff;
        const dx = frontX + 2.4;
        canopyGeos.push(box(1.65, 0.12, 6.6, dx, 2.28, dz));
        darkGeos.push(box(1.75, 0.08, 6.72, dx, 2.36, dz));
        steelGeos.push(box(0.08, 2.26, 0.08, dx - 0.68, 1.13, dz - 3.1));
        steelGeos.push(box(0.08, 2.26, 0.08, dx - 0.68, 1.13, dz + 3.1));
        steelGeos.push(box(0.08, 2.26, 0.08, dx + 0.68, 1.13, dz - 3.1));
        steelGeos.push(box(0.08, 2.26, 0.08, dx + 0.68, 1.13, dz + 3.1));
        benchGeos.push(box(0.55, 0.09, 5.4, dx - 0.35, 0.48, dz));
        benchGeos.push(box(0.08, 0.36, 5.4, dx - 0.62, 0.72, dz));
      }
      // Grandstand back service door frames with rain eyebrows flanking the vomitory portals
      for (const dOff of [-32, 32]) {
        const dz = f.z + dOff;
        darkGeos.push(box(0.18, 2.55, 2.2, backX - 0.04, 1.28, dz));
        canopyGeos.push(box(1.15, 0.12, 2.8, backX - 0.56, 2.66, dz));
      }

      // Cantilevered Steel Space-Truss Roof
      const trX0 = frontX - 10.8;
      const trX1 = frontX + 3.0;
      const trMidX = (trX0 + trX1) / 2;
      const trSpanX = trX1 - trX0;
      const trSpanZ = 19.6;
      canopyGeos.push(box(trSpanX + 0.8, 0.24, trSpanZ + 0.6, trMidX, vipH + 1.08, f.z));
      // Compact rooftop exhaust cowls on VIP canopy roof
      for (const vzOff of [-4.5, 4.5]) {
        standWallGeos.push(box(1.1, 0.55, 1.1, trMidX - 2.8, vipH + 1.48, f.z + vzOff));
        darkGeos.push(box(1.36, 0.12, 1.36, trMidX - 2.8, vipH + 1.80, f.z + vzOff));
      }
      standWallGeos.push(box(0.28, 0.42, trSpanZ + 0.6, trX1 + 0.3, vipH + 0.98, f.z));
      for (let tz = vipZ0 - 1.0; tz <= vipZ1 + 1.05; tz += 2.6) {
        steelGeos.push(box(trSpanX, 0.1, 0.1, trMidX, vipH + 0.18, tz));
        steelGeos.push(box(trSpanX, 0.1, 0.1, trMidX, vipH + 0.92, tz));
        for (let bx = trX0 + 0.9; bx < trX1 - 0.5; bx += 2.2) {
          const diag = box(0.08, 1.05, 0.08, 0, 0, 0);
          diag.rotateZ(bx % 4.4 < 2.2 ? 0.56 : -0.56);
          diag.translate(bx, vipH + 0.55, tz);
          steelGeos.push(diag);
        }
      }
      for (let tx = trX0; tx <= trX1 + 0.1; tx += 2.8) {
        steelGeos.push(box(0.1, 0.1, trSpanZ, tx, vipH + 0.18, f.z));
      }
      for (const spZ of [f.z - 7.2, f.z + 7.2]) {
        steelGeos.push(box(0.12, 1.2, 0.12, trX1 - 0.8, vipH - 0.4, spZ));
        darkGeos.push(box(0.55, 1.35, 0.72, trX1 - 0.8, vipH - 1.35, spZ));
      }

      // 4) Symmetric North & South Curved End-Zone Bleachers (0_0 exact: North Z[26.5..34.7], South Z[238.3..246.5])
      //    Leaves exact 13m concrete apron pocket (Z[34.7..47.5]) between North seats & track for the Flagpole Podium!
      const buildEndZoneStand = (arcCz: number, angStart: number, angEnd: number, colTag: string) => {
        const segs = 18;
        const stepAng = (angEnd - angStart) / segs;
        const endBaseR = R + 12.8; // 57.8m -> front rail at Z=34.7 (N) & Z=238.3 (S), back wall at Z=26.5 (N) & Z=246.5 (S)!
        const endTiers = 5;
        const endRun = 1.1;
        const endRise = 0.44;
        const endBaseH = 1.45;
        const endTopH = endBaseH + endTiers * endRise;

        const polyPts: Array<[number, number]> = [];
        for (let si = 0; si <= segs; si++) {
          const ang = angStart + si * stepAng;
          polyPts.push([f.x + Math.cos(ang) * (endBaseR - 0.2), arcCz + Math.sin(ang) * (endBaseR - 0.2)]);
        }
        for (let si = segs; si >= 0; si--) {
          const ang = angStart + si * stepAng;
          const rOut = endBaseR + 1.4 + endTiers * endRun + 0.7;
          polyPts.push([f.x + Math.cos(ang) * rOut, arcCz + Math.sin(ang) * rOut]);
        }
        ctx.collide.addPoly(polyPts, endTopH + 1.0, colTag);

        for (let si = 0; si < segs; si++) {
          const sa0 = angStart + si * stepAng;
          const sa1 = sa0 + stepAng;
          const sam = (sa0 + sa1) / 2;
          addArcSegmentBox(standWallGeos, f.x, arcCz, endBaseR, sa0, sa1, endBaseH / 2, 0.5, endBaseH, 0.08);
          addArcSegmentBox(stepDeckGeos, f.x, arcCz, endBaseR + 0.87, sa0, sa1, endBaseH / 2, 1.24, endBaseH, 0.08);
          addArcSegmentBox(darkGeos, f.x, arcCz, endBaseR - 0.02, sa0, sa1, endBaseH + 0.04, 0.58, 0.08, 0.04);
          addArcSegmentBox(steelGeos, f.x, arcCz, endBaseR - 0.06, sa0, sa1, endBaseH + 1.05, 0.092, 0.062, 0.0);
          addArcSegmentBox(steelGeos, f.x, arcCz, endBaseR - 0.06, sa0, sa1, endBaseH + 0.90, 0.042, 0.042, 0.0);
          addArcSegmentBox(steelGeos, f.x, arcCz, endBaseR - 0.06, sa0, sa1, endBaseH + 0.18, 0.042, 0.042, 0.0);
          steelGeos.push(
            box(0.070, 0.95, 0.070, f.x + Math.cos(sam) * (endBaseR - 0.06), endBaseH + 0.555, arcCz + Math.sin(sam) * (endBaseR - 0.06))
          );

          const isYellowBlock = Math.floor(si / 3) % 2 === 0;
          for (let t = 0; t < endTiers; t++) {
            const tr = endBaseR + 1.5 + (t + 0.5) * endRun;
            const th = endBaseH + (t + 1) * endRise;
            addArcSegmentBox(stepDeckGeos, f.x, arcCz, tr, sa0, sa1, th / 2, endRun + 0.08, th);
            for (const fSub of [-0.32, 0, 0.32]) {
              const sAng = sam + fSub * stepAng;
              const seatX = f.x + Math.cos(sAng) * tr;
              const seatZ = arcCz + Math.sin(sAng) * tr;
              (isYellowBlock ? seatYellow : seatBlue).push([seatX, th + 0.16, seatZ, 0, Math.PI - sAng, 0]);
            }
          }
          addArcSegmentBox(
            standWallGeos,
            f.x,
            arcCz,
            endBaseR + 1.5 + endTiers * endRun + 0.35,
            sa0,
            sa1,
            (endTopH + 0.9) / 2,
            0.65,
            endTopH + 0.9
          );
        }
      };
      buildEndZoneStand(zMax, 0.22 * Math.PI, 0.78 * Math.PI, '东运动场南弯道看台');
      buildEndZoneStand(zMin, 1.22 * Math.PI, 1.78 * Math.PI, '东运动场北弯道看台');

      // 5) Dual East-side High-Res Broadcast LED Screens with Galvanized Steel Truss Gantries (0_0 roi10 exact)
      const steelMat = new THREE.MeshStandardMaterial({
        color: 0x5b6470,
        roughness: 0.34,
        metalness: 0.80,
        envMapIntensity: 1.18,
      });
      ctx.realMat?.registerReflective(steelMat, 1.18);
      const cabinetMat = new THREE.MeshStandardMaterial({
        color: 0x1e242d,
        roughness: 0.34,
        metalness: 0.62,
        envMapIntensity: 0.9,
      });
      const footingMat = attachWorldDetailPbr(
        new THREE.MeshStandardMaterial({ color: 0xbac0c6, roughness: 0.88 }),
        { preset: 'granite', tierGroup: 'full', worldScale: 0.36, normalStrength: 0.40, roughStrength: 0.24, albedoStrength: 0.14 }
      );
      const sbNorthTex = createStadiumScreenTex('north');
      const sbSouthTex = createStadiumScreenTex('south');
      const makeScreenMat = (tex: THREE.CanvasTexture) => {
        const m = new THREE.MeshStandardMaterial({
          map: tex,
          emissiveMap: tex,
          roughness: 0.24,
          metalness: 0.08,
          emissive: new THREE.Color(0xffffff),
          emissiveIntensity: 0.28,
        });
        ctx.nightMats.push({ mat: m, night: 0.82 });
        return m;
      };
      const sbNorthMat = makeScreenMat(sbNorthTex);
      const sbSouthMat = makeScreenMat(sbSouthTex);

      const braceGeo = (x0: number, y0: number, x1: number, y1: number, thick = 0.14): THREE.BufferGeometry => {
        const len = Math.hypot(x1 - x0, y1 - y0);
        const bg = box(len, thick, thick, 0, 0, 0);
        bg.rotateZ(Math.atan2(y1 - y0, x1 - x0));
        bg.translate((x0 + x1) * 0.5, (y0 + y1) * 0.5, 0);
        return bg;
      };
      const placeScoreboard = (
        sbX: number,
        sbZ: number,
        rotY: number,
        tag: string,
        screenMat: THREE.MeshStandardMaterial
      ) => {
        const sbGroup = new THREE.Group();
        sbGroup.position.set(sbX, 0, sbZ);
        sbGroup.rotation.y = rotY;
        sf.add(sbGroup);

        // Concrete pedestal footings + bolted steel flange baseplates
        const footings = new THREE.Mesh(
          mergeGeos([box(1.7, 0.45, 1.7, -3.6, 0.225, 0), box(1.7, 0.45, 1.7, 3.6, 0.225, 0)]),
          footingMat
        );
        footings.receiveShadow = true;
        sbGroup.add(footings);

        // Galvanized steel twin columns, flanges, horizontal cross-beams, X-braces & rear maintenance stiffeners
        const steelParts: THREE.BufferGeometry[] = [
          box(1.26, 0.16, 1.26, -3.6, 0.53, 0),
          box(1.26, 0.16, 1.26, 3.6, 0.53, 0),
          new THREE.CylinderGeometry(0.32, 0.38, 9.8, 16).translate(-3.6, 5.4, 0),
          new THREE.CylinderGeometry(0.32, 0.38, 9.8, 16).translate(3.6, 5.4, 0),
          box(7.4, 0.32, 0.32, 0, 3.2, 0),
          box(7.4, 0.32, 0.32, 0, 6.6, 0),
          box(8.8, 0.36, 0.38, 0, 9.3, 0),
          braceGeo(-3.6, 3.2, 3.6, 6.6, 0.13),
          braceGeo(3.6, 3.2, -3.6, 6.6, 0.13),
          braceGeo(-3.6, 6.6, 3.6, 9.3, 0.13),
          braceGeo(3.6, 6.6, -3.6, 9.3, 0.13),
          // Rear steel maintenance catwalk & stiffener ribs (no fake back screen!)
          box(12.2, 0.14, 0.65, 0, 9.55, 0.72),
          box(12.2, 0.06, 0.06, 0, 10.6, 1.02),
          box(0.08, 1.1, 0.08, -5.8, 10.1, 1.02),
          box(0.08, 1.1, 0.08, 0, 10.1, 1.02),
          box(0.08, 1.1, 0.08, 5.8, 10.1, 1.02),
          box(12.4, 0.24, 0.22, 0, 11.4, 0.50),
          box(12.4, 0.24, 0.22, 0, 14.2, 0.50),
        ];
        for (const rx of [-5.2, -2.6, 0, 2.6, 5.2]) {
          steelParts.push(box(0.20, 6.4, 0.24, rx, 12.8, 0.50));
        }
        const steelMesh = new THREE.Mesh(mergeGeos(steelParts), steelMat);
        steelMesh.castShadow = true;
        steelMesh.receiveShadow = true;
        sbGroup.add(steelMesh);

        // Beveled metallic cabinet housing with recessed front bezel lip
        const cabParts: THREE.BufferGeometry[] = [
          box(12.8, 6.8, 0.76, 0, 12.8, 0),
          box(13.0, 0.34, 0.90, 0, 16.12, -0.05),
          box(13.0, 0.34, 0.90, 0, 9.48, -0.05),
          box(0.34, 6.96, 0.90, -6.33, 12.8, -0.05),
          box(0.34, 6.96, 0.90, 6.33, 12.8, -0.05),
        ];
        const cabMesh = new THREE.Mesh(mergeGeos(cabParts), cabinetMat);
        cabMesh.castShadow = true;
        cabMesh.receiveShadow = true;
        sbGroup.add(cabMesh);

        // High-res broadcast LED front face pointing straight into the stadium pitch (-Z local)
        const sbScreen = new THREE.Mesh(new THREE.PlaneGeometry(12.16, 6.08), screenMat);
        sbScreen.position.set(0, 12.8, -0.42);
        sbScreen.rotation.y = Math.PI;
        sbGroup.add(sbScreen);
        ctx.collide.addAABB(sbX - 4.4, sbX + 4.4, sbZ - 4.4, sbZ + 4.4, 10.5, tag);
      };
      // 0_0 exact Dual East-side Elevated LED Screens (facing inward SW / NW toward pitch center!)
      placeScoreboard(749.2, 40.3, Math.PI * 0.82, '东运动场北侧电子大屏', sbNorthMat);
      placeScoreboard(749.2, 232.7, Math.PI * 0.18, '东运动场南侧电子大屏', sbSouthMat);

      // 6) 3 Ceremonial Flagpoles TUCKED IMMEDIATELY SOUTH OF NORTH CURVED BLEACHERS (0_0 exact: X[698..711.5], Z[35.5..41.5])
      //    Strictly INSIDE the north concrete terrace pocket (South of North seats Z=34.7, North of red track Z=47.5)!
      const eFlagX = 704.5;
      const eFlagZ = 39.0;
      const flagPoles: THREE.BufferGeometry[] = [];
      const ePrcFlagTex = createPrcFlagTex();
      // Wide paved north terrace apron linking North bleachers (Z=34.7) & track (Z=47.5)
      stepDeckGeos.push(box(22.0, 0.12, 11.5, eFlagX, 0.06, 40.5));
      // Exact 0_0 stepped pale-grey stone flagpole rostrum (13.5m × 6.0m)
      standWallGeos.push(box(13.5, 0.42, 6.0, 704.75, 0.21, 38.5));
      standWallGeos.push(box(11.6, 0.34, 4.4, 704.75, 0.59, 38.6));
      [-3.7, 0, 3.7].forEach((dx, ei) => {
        const fh = ei === 1 ? 18.8 : 15.5;
        const fx = eFlagX + dx;
        flagPoles.push(new THREE.CylinderGeometry(0.08, 0.13, fh, 10).translate(fx, fh / 2 + 0.76, eFlagZ));
        if (ei === 1) {
          const fm = new THREE.Mesh(
            new THREE.PlaneGeometry(3.0, 2.0, 18, 10),
            makeWavingFlagMat(ePrcFlagTex, 0xffffff, 2.1)
          );
          fm.position.set(fx + 1.54, fh - 0.3, eFlagZ);
          sf.add(fm);
        } else {
          const bm = new THREE.Mesh(
            new THREE.PlaneGeometry(2.6, 1.7, 16, 8),
            makeWavingFlagMat(schoolFlagTex, 0xffffff, 3.0 + ei * 0.8)
          );
          bm.position.set(fx + 1.35, fh - 0.35, eFlagZ);
          sf.add(bm);
        }
        ctx.collide.addAABB(fx - 0.4, fx + 0.4, eFlagZ - 0.4, eFlagZ + 0.4, fh, '东场北侧升旗台');
      });
      ctx.collide.addAABB(698.0, 711.5, 35.5, 41.5, 0.9, '东场升旗台基座');
      addMergedMesh(sf, flagPoles, steelMat, true);

      // Colliders for West Grandstand split exactly around the 2 open vomitory portals & 2 carved stairways
      for (const [bz0, bz1] of standBays) {
        ctx.collide.addAABB(backX, frontX + 0.35, bz0, bz1, topH + 1.2, '东运动场主看台');
      }
    }
  });

  // ---- Flush Merged & Instanced Field Batches ----
  addMergedMesh(sf, stripeGeos, stripeMat, false, true);
  addMergedMesh(sf, chalkGeos, chalkMat, false, false);
  addMergedMesh(sf, standWallGeos, standWallMat, true, true);
  addMergedMesh(sf, stepDeckGeos, stepDeckMat, true, true);
  addMergedMesh(sf, canopyGeos, canopyMat, true, true);
  addMergedMesh(sf, steelGeos, steelMat, true, true);
  addMergedMesh(sf, darkGeos, pressDarkMat, true, true);
  addMergedMesh(sf, benchGeos, woodBenchMat, true, true);

  // Shared stadium seat geometry (facing local +X)
  const seatGeo = mergeGeos([box(0.42, 0.1, 0.44, 0, 0.05, 0), box(0.09, 0.38, 0.44, -0.17, 0.28, 0)]);
  if (seatRed.length) sf.add(instG(seatGeo, new THREE.MeshStandardMaterial({ color: 0xc81f37, roughness: 0.48 }), seatRed));
  if (seatGreen.length) sf.add(instG(seatGeo, new THREE.MeshStandardMaterial({ color: 0x288c48, roughness: 0.48 }), seatGreen));
  if (seatYellow.length) sf.add(instG(seatGeo, new THREE.MeshStandardMaterial({ color: 0xe8b422, roughness: 0.48 }), seatYellow));
  if (seatBlue.length) sf.add(instG(seatGeo, new THREE.MeshStandardMaterial({ color: 0x2a72d4, roughness: 0.48 }), seatBlue));

  // Shared 20m tall cylindrical floodlight masts across both fields
  const flMastGeo = mergeGeos([
    new THREE.CylinderGeometry(0.24, 0.42, 20, 10).translate(0, 10, 0),
    box(3.8, 0.3, 0.6, 0, 20.1, 0),
  ]);
  const flHeadGeo = box(3.4, 1.35, 0.32, 0, 20.8, 0.18);
  const flHeadMat = new THREE.MeshStandardMaterial({
    color: 0xeaf0f6,
    emissive: new THREE.Color(0xfff4d4),
    emissiveIntensity: 0,
    roughness: 0.4,
  });
  ctx.nightMats.push({ mat: flHeadMat, night: 2.4 });
  sf.add(instG(flMastGeo, canopyMat, floodlightTrs));
  sf.add(instG(flHeadGeo, flHeadMat, floodlightTrs));

  // FIELD_W2 moved into 和田县第三小学 inside exteriorDistricts.ts (Requirement #3)
  void fieldW2;

  // ---- Cluster A — 0_0 roi04 EXACT: 2 rows × 4 Badminton Courts (N) + 5 rows × 2 Basketball Courts (S) ----
  const courtTealMat = new THREE.MeshStandardMaterial({
    color: 0x2f8791,
    roughness: 0.78,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const courtBorderMat = attachWorldDetailPbr(
    new THREE.MeshStandardMaterial({ color: 0xa13b34, roughness: 0.86 }),
    { preset: 'paver', tierGroup: 'full', worldScale: 0.42, normalStrength: 0.32, roughStrength: 0.22, albedoStrength: 0.10 }
  );
  const fenceMeshMat = new THREE.MeshStandardMaterial({ color: 0x2b4a3e, roughness: 0.55, metalness: 0.45 });
  const netMat = new THREE.MeshStandardMaterial({ color: 0xf4f7fa, roughness: 0.7, transparent: true, opacity: 0.55, side: THREE.DoubleSide });
  const tealGeos: THREE.BufferGeometry[] = [];
  const borderGeos: THREE.BufferGeometry[] = [];
  const lineGeos: THREE.BufferGeometry[] = [];
  const cFenceGeos: THREE.BufferGeometry[] = [];
  const hoopPostGeos: THREE.BufferGeometry[] = [];
  const hoopBoardGeos: THREE.BufferGeometry[] = [];
  const rimGeos: THREE.BufferGeometry[] = [];
  const hoopNetGeos: THREE.BufferGeometry[] = [];
  const netGeos: THREE.BufferGeometry[] = [];
  const netTapeGeos: THREE.BufferGeometry[] = [];
  const courtAssets = getRealisticCourtAssets();

  // Overall maroon court apron strictly below teal & chalk layers (zero Z-fighting!)
  borderGeos.push(box(37.6, 0.08, 183.0, -237.5, 0.04, 124.5));

  // Rows 1–2 (North): 2 rows × 4 Badminton courts = 8 courts with crisp contrasting doubles alleys & back service lines
  const badTex = canvasTex(256, 512, (g2) => {
    g2.fillStyle = '#a13b34';
    g2.fillRect(0, 0, 256, 512);
    // Outer doubles court (bright teal) vs inner singles court (slightly deeper teal) so doubles alleys read crisply at altitude!
    g2.fillStyle = '#369aa2';
    g2.fillRect(14, 18, 228, 476);
    g2.fillStyle = '#267780';
    g2.fillRect(36, 52, 184, 408);
    g2.strokeStyle = '#ffffff';
    g2.lineWidth = 5;
    // Outer doubles boundary
    g2.strokeRect(14, 18, 228, 476);
    // Inner singles sidelines (clear 22px doubles side-alleys on left & right)
    g2.beginPath();
    g2.moveTo(36, 18); g2.lineTo(36, 494);
    g2.moveTo(220, 18); g2.lineTo(220, 494);
    // Back doubles long-service lines (clear 34px back tramlines)
    g2.moveTo(14, 52); g2.lineTo(242, 52);
    g2.moveTo(14, 460); g2.lineTo(242, 460);
    // Short service lines + center split
    g2.moveTo(14, 186); g2.lineTo(242, 186);
    g2.moveTo(14, 326); g2.lineTo(242, 326);
    g2.moveTo(128, 18); g2.lineTo(128, 186);
    g2.moveTo(128, 326); g2.lineTo(128, 494);
    g2.stroke();
    g2.strokeStyle = 'rgba(255,255,255,0.75)';
    g2.lineWidth = 3;
    g2.setLineDash([7, 5]);
    g2.beginPath();
    g2.moveTo(14, 256); g2.lineTo(242, 256);
    g2.stroke();
  });
  const badCourtMat = new THREE.MeshStandardMaterial({
    map: badTex,
    roughness: 0.78,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const bballCourtMat = new THREE.MeshStandardMaterial({
    map: createTealBasketballCourtTex(),
    roughness: 0.78,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  void courtTealMat;
  void lineGeos;

  const badXs = [-250.8, -242.65, -234.7, -226.5];
  const badZs = [41.2, 56.15];
  for (const bz of badZs) {
    for (const bx of badXs) {
      const bw = 6.1;
      const bd = 13.4;
      const bp = new THREE.Mesh(new THREE.PlaneGeometry(bw + 0.8, bd + 0.8), badCourtMat);
      bp.rotation.x = -Math.PI / 2;
      bp.position.set(bx, 0.115, bz);
      bp.receiveShadow = true;
      sf.add(bp);
      hoopPostGeos.push(box(0.08, 1.58, 0.08, bx - bw / 2 - 0.12, 0.86, bz));
      hoopPostGeos.push(box(0.08, 1.58, 0.08, bx + bw / 2 + 0.12, 0.86, bz));
      netGeos.push(new THREE.PlaneGeometry(bw + 0.18, 0.76).translate(bx, 1.18, bz));
      netTapeGeos.push(box(bw + 0.24, 0.06, 0.04, bx, 1.56, bz));
    }
  }

  // Rows 3–7 (South): 5 rows × 2 Full FIBA Basketball courts = 10 courts (crisp textured courts matching Cluster B!)
  const bballRowZs = [78.95, 109.0, 138.95, 169.25, 199.15];
  for (let row = 0; row < bballRowZs.length; row++) {
    const cz = bballRowZs[row];
    const xShift = row * 0.35; // gentle 0.4° CW drift matching roi04
    for (const bx0 of [-246.4, -229.3]) {
      const cx = bx0 + xShift;
      const cp = new THREE.Mesh(new THREE.PlaneGeometry(15.6, 28.8), bballCourtMat);
      cp.rotation.x = -Math.PI / 2;
      cp.position.set(cx, 0.115, cz);
      cp.receiveShadow = true;
      sf.add(cp);
      for (const sd of [-1, 1] as const) {
        pushRealisticHoop(
          { post: hoopPostGeos, board: hoopBoardGeos, rim: rimGeos, hoopNet: hoopNetGeos },
          cx,
          cz + sd * 14.35,
          'z',
          (sd > 0 ? -1 : 1) as 1 | -1
        );
      }
    }
  }
  void tealGeos;
  // Exact Cluster A perimeter fence (X[-256..-219], Z[33..216])
  for (let fz = 33; fz <= 216; fz += 12) {
    cFenceGeos.push(box(0.12, 3.8, 0.12, -256.2, 1.9, fz));
    cFenceGeos.push(box(0.12, 3.8, 0.12, -219.0, 1.9, fz));
  }
  cFenceGeos.push(box(0.1, 0.1, 183, -256.2, 3.75, 124.5));
  cFenceGeos.push(box(0.1, 0.1, 183, -219.0, 3.75, 124.5));
  cFenceGeos.push(box(37.2, 0.1, 0.1, -237.6, 3.75, 33));
  cFenceGeos.push(box(37.2, 0.1, 0.1, -237.6, 3.75, 216));
  addMergedMesh(sf, borderGeos, courtBorderMat, false, true);
  addMergedMesh(sf, tealGeos, courtTealMat, false, true);
  addMergedMesh(sf, lineGeos, chalkMat, false, false);
  void netMat;
  addMergedMesh(sf, netGeos, courtAssets.courtNetMat, false, false);
  addMergedMesh(sf, netTapeGeos, courtAssets.tapeMat, false, false);
  addMergedMesh(sf, cFenceGeos, fenceMeshMat, true, false);
  addMergedMesh(sf, hoopPostGeos, courtAssets.postMat, true, false);
  addMergedMesh(sf, hoopBoardGeos, courtAssets.boardMat, true, false);
  addMergedMesh(sf, rimGeos, courtAssets.rimMat, true, false);
  addMergedMesh(sf, hoopNetGeos, courtAssets.hoopNetMat, false, false);
}
