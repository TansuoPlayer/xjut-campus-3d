import * as THREE from 'three';

export interface KunlunRangeHandle {
  setLighting: (nightF: number, sunCol?: THREE.Color) => void;
}

interface RidgeBandSpec {
  radius: number;
  depth: number;
  baseY: number;
  minPeak: number;
  maxPeak: number;
  phase: number;
  tier: 'bare' | 'mottled' | 'snow';
}

const BANDS: RidgeBandSpec[] = [
  {
    radius: 2150,
    depth: 480,
    baseY: -48,
    minPeak: 95,
    maxPeak: 210,
    phase: 0.45,
    tier: 'bare',
  },
  {
    radius: 2850,
    depth: 680,
    baseY: -48,
    minPeak: 220,
    maxPeak: 390,
    phase: 1.9,
    tier: 'mottled',
  },
  {
    radius: 3650,
    depth: 940,
    baseY: -48,
    minPeak: 390,
    maxPeak: 640,
    phase: 3.25,
    tier: 'snow',
  },
];

// Cross-section profile from inner northern foothills (j=0) -> alpine crest (j=3) -> southern foothills (j=6)
const PROFILE: Array<{ offset: number; elevWeight: number }> = [
  { offset: -0.52, elevWeight: 0.0 },
  { offset: -0.34, elevWeight: 0.24 },
  { offset: -0.17, elevWeight: 0.60 },
  { offset: 0.0, elevWeight: 1.0 },
  { offset: 0.18, elevWeight: 0.62 },
  { offset: 0.36, elevWeight: 0.24 },
  { offset: 0.52, elevWeight: 0.0 },
];

function ridgeNoise(u: number, spec: RidgeBandSpec): number {
  // Feather E/W endpoints smoothly down into the horizon so mountains never terminate as abrupt vertical walls
  const taper = Math.pow(Math.sin(Math.PI * u), 1.42);
  const a = u * Math.PI * 2 + spec.phase;
  const r1 = 1 - Math.abs(Math.sin(a * 2.15 + 0.35));
  const r2 = 1 - Math.abs(Math.sin(a * 5.2 - 0.85));
  const r3 = 1 - Math.abs(Math.sin(a * 10.6 + 1.4));
  const norm = Math.min(1, Math.pow(r1, 1.45) * 0.55 + Math.pow(r2, 1.4) * 0.30 + Math.pow(r3, 1.35) * 0.15);
  return (spec.minPeak + (spec.maxPeak - spec.minPeak) * norm) * taper;
}

function buildBandGeometry(spec: RidgeBandSpec, centerX: number, centerZ: number): THREE.BufferGeometry {
  const segs = 112;
  const rows = PROFILE.length;
  const arcHalf = 2.48;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];

  const cBareLow = new THREE.Color('#a48b70');
  const cBareHigh = new THREE.Color('#7a6656');
  const cMidFoot = new THREE.Color('#807368');
  const cMidRock = new THREE.Color('#5a6270');
  const cMidSnow = new THREE.Color('#dde7f2');
  const cBackBase = new THREE.Color('#646f82');
  const cBackSnow = new THREE.Color('#edf3fa');
  const tmp = new THREE.Color();

  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const flankFade = Math.pow(Math.sin(Math.PI * u), 0.72);
    const ang = Math.PI * 0.5 + (u - 0.5) * 2 * arcHalf;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const peakH = ridgeNoise(u, spec);

    for (let j = 0; j < rows; j++) {
      const pr = PROFILE[j];
      const spur = 1 + 0.14 * Math.sin(u * 40.0 + j * 2.1 + spec.phase) * Math.sin(Math.PI * u);
      const rShift = 0.04 * spec.depth * Math.cos(u * 28.0 + j * 1.4) * (pr.elevWeight > 0 && pr.elevWeight < 1 ? 1 : 0);
      const r = spec.radius + pr.offset * spec.depth + rShift;
      const y = pr.elevWeight <= 0 ? spec.baseY : spec.baseY + Math.max(0, peakH - spec.baseY) * pr.elevWeight * spur;
      const x = centerX + ca * r;
      const z = centerZ + sa * r;
      pos.push(x, y, z);

      const hNorm = Math.max(0, Math.min(1, pr.elevWeight * flankFade));
      const mottle = 0.5 + 0.5 * Math.sin(u * 48.0 + pr.offset * 14.0 + spec.phase * 2.3);

      if (spec.tier === 'bare') {
        tmp.copy(cBareLow).lerp(cBareHigh, Math.pow(hNorm, 0.85));
      } else if (spec.tier === 'mottled') {
        if (hNorm < 0.42) {
          tmp.copy(cMidFoot).lerp(cMidRock, hNorm / 0.42);
        } else if (hNorm < 0.78) {
          const bandT = (hNorm - 0.42) / 0.36;
          const snowMix = Math.max(0, Math.min(1, bandT * 0.72 + (mottle - 0.48) * 0.65));
          tmp.copy(cMidRock).lerp(cMidSnow, snowMix);
        } else {
          tmp.copy(cMidSnow);
        }
      } else {
        if (hNorm < 0.36) {
          tmp.copy(cBackBase).lerp(cMidRock, hNorm / 0.36);
        } else if (hNorm < 0.60) {
          const bandT = (hNorm - 0.36) / 0.24;
          const snowMix = Math.max(0, Math.min(1, bandT * 0.8 + (mottle - 0.5) * 0.42));
          tmp.copy(cMidRock).lerp(cBackSnow, snowMix);
        } else {
          tmp.copy(cBackSnow);
        }
      }

      col.push(tmp.r, tmp.g, tmp.b);
    }
  }

  // Front-facing CCW winding for campus-side normals (+Y, -Z): (a, b, d) and (b, c, d)
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < rows - 1; j++) {
      const a = i * rows + j;
      const b = (i + 1) * rows + j;
      const c = (i + 1) * rows + (j + 1);
      const d = i * rows + (j + 1);
      idx.push(a, b, d);
      idx.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the 3-tier faceted Kunlun snow mountain backdrop along the southern horizon
 * (bare ochre foreground foothills -> mottled snowline -> rolling white snow peaks with alpenglow).
 */
export function buildKunlunRange(parent: THREE.Object3D): KunlunRangeHandle {
  const bands: Array<{ mat: THREE.MeshStandardMaterial; tier: RidgeBandSpec['tier']; snowFill: { value: number } }> = [];
  const dayTint = new THREE.Color(0xffffff);
  const nightTint = new THREE.Color(0x3e5274);
  const alpenglow = new THREE.Color(0xffcfa0);
  const work = new THREE.Color();

  for (const spec of BANDS) {
    const geo = buildBandGeometry(spec, 250, 70);
    const snowFill = { value: spec.tier === 'bare' ? 0 : spec.tier === 'mottled' ? 0.07 : 0.11 };
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.0,
      flatShading: false,
    });
    if (spec.tier !== 'bare') {
      mat.customProgramCacheKey = () => `kunlun-snow-${spec.tier}`;
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.uSnowFill = snowFill;
        shader.fragmentShader = 'uniform float uSnowFill;\n' + shader.fragmentShader;
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `
          #include <emissivemap_fragment>
          float snowMask = smoothstep(0.72, 0.94, vColor.b);
          totalEmissiveRadiance += vec3(0.72, 0.80, 0.92) * snowMask * uSnowFill;
          `
        );
      };
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    parent.add(mesh);
    bands.push({ mat, tier: spec.tier, snowFill });
  }

  return {
    setLighting: (nightF: number, sunCol?: THREE.Color) => {
      // Subtle sunset alpenglow on alpine snow (no harsh neon emissive bloom)
      const warmth = sunCol ? Math.max(0, sunCol.r - sunCol.b) : 0;
      const glowAmt = Math.min(0.14, warmth * 0.18) * (1 - Math.min(1, Math.max(0, (nightF - 0.45) / 0.35)));
      for (const b of bands) {
        work.copy(dayTint);
        if (b.tier !== 'bare' && glowAmt > 0.02) {
          work.lerp(alpenglow, b.tier === 'snow' ? glowAmt : glowAmt * 0.5);
        }
        work.lerp(nightTint, nightF);
        b.mat.color.copy(work);
        b.snowFill.value = (b.tier === 'bare' ? 0 : b.tier === 'mottled' ? 0.06 : 0.10) * (1 - nightF * 0.82);
      }
    },
  };
}
