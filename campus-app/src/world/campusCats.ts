import * as THREE from 'three';
import type { CampusContext } from './types';

export interface CampusCatEntry {
  name: string;
  coat: string;
  x: number;
  z: number;
}

export interface CampusCatsApi {
  update: (dt: number, t: number, player?: { x: number; z: number; active: boolean }, camPos?: { x: number; z: number }) => void;
  list: CampusCatEntry[];
  pet: (idx: number, px: number, pz: number) => string;
  setVisible: (v: boolean) => void;
}

type CoatKind = 'ginger' | 'calico' | 'tuxedo' | 'tabby';

interface CatRig {
  name: string;
  coat: string;
  group: THREE.Group;
  body: THREE.Group;
  torso: THREE.Mesh;
  head: THREE.Group;
  earL: THREE.Group;
  earR: THREE.Group;
  tail: THREE.Group;
  legs: THREE.Group[];
  homeX: number;
  homeZ: number;
  x: number;
  z: number;
  yaw: number;
  wanderT: number;
  targetX: number;
  targetZ: number;
  speed: number;
  followTimer: number;
  happyTimer: number;
  phase: number;
  twitchTimer: number;
  twitchAge: number;
  twitchSide: number;
}

interface HeartSprite {
  sprite: THREE.Sprite;
  age: number;
  maxAge: number;
  vx: number;
  vy: number;
  vz: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeHeartTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 64, 64);
  g.fillStyle = '#ff4f7d';
  g.beginPath();
  g.moveTo(32, 54);
  g.bezierCurveTo(6, 36, 4, 14, 20, 12);
  g.bezierCurveTo(28, 11, 32, 19, 32, 22);
  g.bezierCurveTo(32, 19, 36, 11, 44, 12);
  g.bezierCurveTo(60, 14, 58, 36, 32, 54);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.45)';
  g.beginPath();
  g.ellipse(21, 22, 5, 3, -0.5, 0, Math.PI * 2);
  g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCatShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0.0, 'rgba(8, 10, 16, 0.88)');
  grad.addColorStop(0.40, 'rgba(8, 10, 16, 0.56)');
  grad.addColorStop(0.72, 'rgba(8, 10, 16, 0.20)');
  grad.addColorStop(1.0, 'rgba(8, 10, 16, 0.0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Paint soft multi-layered organic fur blotch with feathered edges (zero hard geometric circles). */
function paintFeatheredBlotch(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rgb: [number, number, number],
  rng: () => number,
  alpha = 0.92
) {
  const [r, gr, b] = rgb;
  const lobes = 6 + Math.floor(rng() * 4);
  for (let i = 0; i < lobes; i++) {
    const ang = (i / lobes) * Math.PI * 2 + (rng() - 0.5) * 0.65;
    const dist = rng() * 0.38;
    const lx = cx + Math.cos(ang) * rx * dist;
    const ly = cy + Math.sin(ang) * ry * dist;
    const lr = Math.max(rx, ry) * (0.48 + rng() * 0.38);
    const grad = g.createRadialGradient(lx, ly, lr * 0.12, lx, ly, lr);
    grad.addColorStop(0.0, `rgba(${r},${gr},${b},${alpha})`);
    grad.addColorStop(0.58, `rgba(${r},${gr},${b},${alpha * 0.85})`);
    grad.addColorStop(0.84, `rgba(${r},${gr},${b},${alpha * 0.32})`);
    grad.addColorStop(1.0, `rgba(${r},${gr},${b},0)`);
    g.fillStyle = grad;
    g.beginPath();
    g.arc(lx, ly, lr, 0, Math.PI * 2);
    g.fill();
  }
  // Feathered edge fur tufts around blotch perimeter
  for (let i = 0; i < 65; i++) {
    const ang = rng() * Math.PI * 2;
    const rr = 0.62 + rng() * 0.38;
    const x = cx + Math.cos(ang) * rx * rr;
    const y = cy + Math.sin(ang) * ry * rr;
    const len = 10 + rng() * 14;
    const dir = ang + (rng() - 0.5) * 0.55;
    g.strokeStyle = `rgba(${r},${gr},${b},${0.22 + rng() * 0.38})`;
    g.lineWidth = 1.6 + rng() * 2.2;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(dir) * len, y + Math.sin(dir) * len);
    g.stroke();
  }
}

/** Paint fine directional painterly fur micro-strokes across a 512x512 coat canvas. */
function paintFurStrokes(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  count: number,
  rng: () => number,
  lightCol: string,
  darkCol: string,
  warmCol?: string
) {
  g.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const x = rng() * w;
    const y = rng() * h;
    const len = 6 + rng() * 12;
    const bend = (rng() - 0.5) * 3.8;
    const sway = (rng() - 0.5) * 3.2;
    const pick = rng();
    g.strokeStyle = pick < 0.44 ? lightCol : pick < 0.86 || !warmCol ? darkCol : warmCol;
    g.lineWidth = 0.7 + rng() * 1.4;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + bend * 0.5, y + len * 0.5, x + sway, y + len);
    g.stroke();
  }
}

/** Draw classic forehead "M" tabby markings centered around x = cx, y = cy. */
function paintForeheadM(g: CanvasRenderingContext2D, cx: number, cy: number, scale: number, rgba: string) {
  g.save();
  g.strokeStyle = rgba;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.lineWidth = 7.5 * scale;
  const drawBranch = (x0: number, y0: number, x1: number, y1: number, x2: number, y2: number) => {
    g.beginPath();
    g.moveTo(cx + x0 * scale, cy + y0 * scale);
    g.quadraticCurveTo(cx + x1 * scale, cy + y1 * scale, cx + x2 * scale, cy + y2 * scale);
    g.stroke();
  };
  // Soft central V + swept outer brow arches forming an authentic tabby M
  drawBranch(-12, 26, -6, -12, -2, -28);
  drawBranch(12, 26, 6, -12, 2, -28);
  drawBranch(-16, 20, -34, -6, -42, -32);
  drawBranch(16, 20, 34, -6, 42, -32);
  g.lineWidth = 4.2 * scale;
  drawBranch(-28, 34, -52, 16, -68, -4);
  drawBranch(28, 34, 52, 16, 68, -4);
  g.restore();
}

/** Paint crisp 512x512 organic painterly fur coat texture. */
function makeCoatTexture(coatType: CoatKind): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const rng = mulberry32(coatType === 'ginger' ? 101 : coatType === 'calico' ? 202 : coatType === 'tuxedo' ? 303 : 404);

  if (coatType === 'ginger') {
    // Warm marmalade dorsal base fading smoothly to creamy ivory belly
    const base = g.createLinearGradient(0, 0, 0, S);
    base.addColorStop(0.0, '#c96f22');
    base.addColorStop(0.32, '#df8834');
    base.addColorStop(0.60, '#eca14f');
    base.addColorStop(0.80, '#f5d8ad');
    base.addColorStop(1.0, '#fbf1e0');
    g.fillStyle = base;
    g.fillRect(0, 0, S, S);

    // Rich dorsal amber stripe
    const spine = g.createLinearGradient(0, 0, 0, 96);
    spine.addColorStop(0, 'rgba(155, 72, 14, 0.56)');
    spine.addColorStop(1, 'rgba(155, 72, 14, 0)');
    g.fillStyle = spine;
    g.fillRect(0, 0, S, 96);

    // Organic curved mackerel stripes (tapered translucent undulating bands)
    for (let i = 0; i < 9; i++) {
      const x0 = 28 + i * 54 + (rng() - 0.5) * 14;
      const curveX = (rng() - 0.5) * 32;
      g.strokeStyle = `rgba(176, 84, 18, ${0.30 + rng() * 0.24})`;
      g.lineWidth = 14 + rng() * 14;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(x0, 0);
      g.bezierCurveTo(x0 + curveX, 110, x0 - curveX * 0.6, 225, x0 + (rng() - 0.5) * 18, 345);
      g.stroke();

      // Secondary feathered darker rib inside each stripe
      g.strokeStyle = `rgba(148, 62, 12, ${0.22 + rng() * 0.16})`;
      g.lineWidth = 6 + rng() * 6;
      g.beginPath();
      g.moveTo(x0 + 2, 0);
      g.bezierCurveTo(x0 + curveX + 2, 108, x0 - curveX * 0.6, 220, x0 + 4, 310);
      g.stroke();
    }

    // Creamy belly wash & subtle forehead M hint (also painted sharply on face map)
    const belly = g.createLinearGradient(0, 325, 0, S);
    belly.addColorStop(0.0, 'rgba(251, 241, 224, 0)');
    belly.addColorStop(0.45, 'rgba(251, 241, 224, 0.78)');
    belly.addColorStop(1.0, 'rgba(253, 246, 234, 0.96)');
    g.fillStyle = belly;
    g.fillRect(0, 325, S, S - 325);
    paintForeheadM(g, 256, 175, 0.85, 'rgba(154, 68, 16, 0.34)');

    paintFurStrokes(g, S, S, 4600, rng, 'rgba(255, 244, 218, 0.16)', 'rgba(142, 62, 12, 0.14)', 'rgba(232, 146, 56, 0.16)');
  } else if (coatType === 'calico') {
    // Soft warm creamy-white base with subtle tonal warmth
    const base = g.createLinearGradient(0, 0, 0, S);
    base.addColorStop(0.0, '#f5ede0');
    base.addColorStop(0.55, '#faf5ec');
    base.addColorStop(1.0, '#f2e8da');
    g.fillStyle = base;
    g.fillRect(0, 0, S, S);

    // Organic feathered ginger & deep charcoal-black blotches (zero hard circles/rects)
    paintFeatheredBlotch(g, 130, 145, 118, 96, [212, 118, 42], rng, 0.92);
    paintFeatheredBlotch(g, 395, 295, 102, 84, [202, 108, 36], rng, 0.88);
    paintFeatheredBlotch(g, 355, 122, 116, 86, [44, 40, 38], rng, 0.92);
    paintFeatheredBlotch(g, 105, 320, 86, 70, [50, 44, 42], rng, 0.88);
    paintFeatheredBlotch(g, 255, 62, 74, 54, [196, 104, 34], rng, 0.72);
    paintFeatheredBlotch(g, 222, 232, 58, 46, [54, 48, 44], rng, 0.56);

    paintFurStrokes(g, S, S, 4600, rng, 'rgba(255, 252, 246, 0.19)', 'rgba(72, 58, 48, 0.11)', 'rgba(218, 128, 52, 0.13)');
  } else if (coatType === 'tuxedo') {
    // Sleek velvet-black coat with subtle cool blue-grey satin sheen
    const base = g.createLinearGradient(0, 0, 0, S);
    base.addColorStop(0.0, '#181c24');
    base.addColorStop(0.45, '#1e2430');
    base.addColorStop(0.75, '#1a1f29');
    base.addColorStop(1.0, '#151921');
    g.fillStyle = base;
    g.fillRect(0, 0, S, S);

    // Subtle cool blue-grey sheen bands across flanks
    const sheen = g.createRadialGradient(256, 148, 20, 256, 148, 240);
    sheen.addColorStop(0.0, 'rgba(92, 116, 152, 0.24)');
    sheen.addColorStop(0.55, 'rgba(72, 92, 122, 0.10)');
    sheen.addColorStop(1.0, 'rgba(24, 28, 36, 0)');
    g.fillStyle = sheen;
    g.fillRect(0, 0, S, S);

    // Crisp feathered white belly & chest bib
    paintFeatheredBlotch(g, 256, 445, 230, 108, [246, 247, 250], rng, 0.98);
    paintFeatheredBlotch(g, 256, 378, 130, 74, [246, 247, 250], rng, 0.92);

    paintFurStrokes(g, S, S, 4600, rng, 'rgba(130, 152, 186, 0.14)', 'rgba(8, 10, 14, 0.26)', 'rgba(248, 249, 252, 0.08)');
  } else {
    // Silver-taupe Chinese dragon-li (狸花) tabby with charcoal mackerel bands & dark spine
    const base = g.createLinearGradient(0, 0, 0, S);
    base.addColorStop(0.0, '#786c5e');
    base.addColorStop(0.32, '#9c8f7d');
    base.addColorStop(0.62, '#b4a896');
    base.addColorStop(0.84, '#dfd3be');
    base.addColorStop(1.0, '#f0e7d6');
    g.fillStyle = base;
    g.fillRect(0, 0, S, S);

    // Dark charcoal dorsal spine stripe
    const spine = g.createLinearGradient(0, 0, 0, 104);
    spine.addColorStop(0.0, 'rgba(34, 30, 26, 0.84)');
    spine.addColorStop(0.6, 'rgba(42, 36, 30, 0.36)');
    spine.addColorStop(1.0, 'rgba(42, 36, 30, 0)');
    g.fillStyle = spine;
    g.fillRect(0, 0, S, 104);

    // Organic charcoal mackerel stripes + subtle flank rosettes/spots
    for (let i = 0; i < 11; i++) {
      const x0 = 18 + i * 45 + (rng() - 0.5) * 12;
      const sway = (rng() - 0.5) * 28;
      g.strokeStyle = `rgba(38, 33, 28, ${0.44 + rng() * 0.28})`;
      g.lineWidth = 10 + rng() * 11;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(x0, 0);
      g.bezierCurveTo(x0 + sway, 105, x0 - sway * 0.5, 220, x0 + (rng() - 0.5) * 16, 335);
      g.stroke();

      // Broken lower flank spots
      if (rng() > 0.3) {
        paintFeatheredBlotch(g, x0 + (rng() - 0.5) * 18, 320 + rng() * 35, 16, 12, [52, 46, 40], rng, 0.52);
      }
    }

    // Soft cream belly fade
    const belly = g.createLinearGradient(0, 340, 0, S);
    belly.addColorStop(0.0, 'rgba(240, 231, 214, 0)');
    belly.addColorStop(0.55, 'rgba(240, 231, 214, 0.72)');
    belly.addColorStop(1.0, 'rgba(246, 239, 226, 0.94)');
    g.fillStyle = belly;
    g.fillRect(0, 340, S, S - 340);
    paintForeheadM(g, 256, 175, 0.85, 'rgba(34, 29, 25, 0.42)');

    paintFurStrokes(g, S, S, 4800, rng, 'rgba(235, 226, 210, 0.17)', 'rgba(32, 27, 22, 0.20)', 'rgba(130, 118, 102, 0.15)');
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Tailored 512x512 face texture with forehead centered at u=0.5 (+Z once skull rotated Y -PI/2). */
function makeFaceTexture(coatType: CoatKind): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const rng = mulberry32(coatType === 'ginger' ? 511 : coatType === 'calico' ? 622 : coatType === 'tuxedo' ? 733 : 844);

  if (coatType === 'ginger') {
    const bg = g.createRadialGradient(256, 285, 28, 256, 256, 280);
    bg.addColorStop(0.0, '#f3c17a');
    bg.addColorStop(0.42, '#e28c38');
    bg.addColorStop(1.0, '#ca6e20');
    g.fillStyle = bg;
    g.fillRect(0, 0, S, S);
    paintForeheadM(g, 256, 198, 1.05, 'rgba(156, 68, 14, 0.62)');
    paintFeatheredBlotch(g, 256, 326, 86, 66, [252, 240, 220], rng, 0.88);
    paintFurStrokes(g, S, S, 3600, rng, 'rgba(255, 244, 218, 0.15)', 'rgba(150, 66, 14, 0.14)');
  } else if (coatType === 'calico') {
    g.fillStyle = '#faf4ea';
    g.fillRect(0, 0, S, S);
    // Keep ginger & charcoal calico patches high on the crown/ear roots so BOTH eyes sit over crisp bright cream fur!
    paintFeatheredBlotch(g, 178, 108, 92, 56, [212, 118, 42], rng, 0.94);
    paintFeatheredBlotch(g, 336, 114, 88, 54, [44, 40, 38], rng, 0.94);
    paintFeatheredBlotch(g, 122, 152, 54, 44, [202, 108, 36], rng, 0.85);
    paintFeatheredBlotch(g, 392, 158, 52, 42, [48, 44, 42], rng, 0.84);
    paintFeatheredBlotch(g, 256, 265, 92, 86, [252, 248, 241], rng, 0.98);
    paintFurStrokes(g, S, S, 3600, rng, 'rgba(255, 252, 246, 0.18)', 'rgba(72, 58, 48, 0.10)', 'rgba(218, 128, 52, 0.11)');
  } else if (coatType === 'tuxedo') {
    g.fillStyle = '#1b2029';
    g.fillRect(0, 0, S, S);
    // Subtle satin forehead sheen
    const sh = g.createRadialGradient(256, 180, 16, 256, 180, 175);
    sh.addColorStop(0.0, 'rgba(104, 128, 166, 0.24)');
    sh.addColorStop(1.0, 'rgba(27, 32, 41, 0)');
    g.fillStyle = sh;
    g.fillRect(0, 0, S, S);
    // Cute white inverted-V muzzle blaze + chin
    paintFeatheredBlotch(g, 256, 296, 72, 58, [246, 247, 250], rng, 0.98);
    paintFeatheredBlotch(g, 256, 238, 28, 48, [246, 247, 250], rng, 0.96);
    paintFeatheredBlotch(g, 256, 362, 82, 56, [246, 247, 250], rng, 0.98);
    paintFurStrokes(g, S, S, 3600, rng, 'rgba(130, 152, 186, 0.13)', 'rgba(8, 10, 14, 0.25)');
  } else {
    const bg = g.createRadialGradient(256, 292, 24, 256, 256, 270);
    bg.addColorStop(0.0, '#ddd2be');
    bg.addColorStop(0.45, '#a29482');
    bg.addColorStop(1.0, '#726658');
    g.fillStyle = bg;
    g.fillRect(0, 0, S, S);
    paintForeheadM(g, 256, 196, 1.08, 'rgba(34, 28, 24, 0.72)');
    paintFeatheredBlotch(g, 256, 322, 80, 62, [242, 235, 222], rng, 0.86);
    // Subtle dark eyeliner sweeps
    g.strokeStyle = 'rgba(30, 26, 22, 0.62)';
    g.lineWidth = 5;
    g.lineCap = 'round';
    g.beginPath(); g.moveTo(192, 244); g.quadraticCurveTo(154, 254, 128, 246); g.stroke();
    g.beginPath(); g.moveTo(320, 244); g.quadraticCurveTo(358, 254, 384, 246); g.stroke();
    paintFurStrokes(g, S, S, 3800, rng, 'rgba(235, 226, 210, 0.16)', 'rgba(32, 27, 22, 0.18)');
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Ensure every triangle's winding faces outward away from a local centerline point. */
function pushOutwardTri(
  pos: number[],
  idx: number[],
  i0: number,
  i1: number,
  i2: number,
  cx: number,
  cy: number,
  cz: number
) {
  const ax = pos[i0 * 3], ay = pos[i0 * 3 + 1], az = pos[i0 * 3 + 2];
  const bx = pos[i1 * 3], by = pos[i1 * 3 + 1], bz = pos[i1 * 3 + 2];
  const dx = pos[i2 * 3], dy = pos[i2 * 3 + 1], dz = pos[i2 * 3 + 2];
  const e1x = bx - ax, e1y = by - ay, e1z = bz - az;
  const e2x = dx - ax, e2y = dy - ay, e2z = dz - az;
  const nx = e1y * e2z - e1z * e2y;
  const ny = e1z * e2x - e1x * e2z;
  const nz = e1x * e2y - e1y * e2x;
  const mx = (ax + bx + dx) / 3 - cx;
  const my = (ay + by + dy) / 3 - cy;
  const mz = (az + bz + dz) / 3 - cz;
  if (nx * mx + ny * my + nz * mz < 0) idx.push(i0, i2, i1);
  else idx.push(i0, i1, i2);
}

/** Smooth plump sculpted torso interpolated via Catmull-Rom (16 longitudinal rings × 24 radial segs, guaranteed outward normals). */
function buildSculptedTorsoGeo(): THREE.BufferGeometry {
  const raw: Array<[number, number, number, number]> = [
    [-0.214, 0.036, 0.038, 0.225],
    [-0.188, 0.088, 0.086, 0.226],
    [-0.130, 0.118, 0.112, 0.232], // plump arched haunches
    [-0.045, 0.110, 0.106, 0.228], // gentle waist
    [0.045, 0.106, 0.104, 0.222],  // plump ribcage
    [0.125, 0.100, 0.104, 0.228],  // shoulders
    [0.180, 0.078, 0.082, 0.252],  // neck transition
    [0.212, 0.056, 0.062, 0.285],  // upper neck into head
  ];
  const makeCh = (pick: (s: [number, number, number, number]) => number) =>
    new THREE.CatmullRomCurve3(
      raw.map((s, i) => new THREE.Vector3(i / (raw.length - 1), pick(s), 0)),
      false,
      'centripetal'
    );
  const cZ = makeCh((s) => s[0]);
  const cRx = makeCh((s) => s[1]);
  const cRy = makeCh((s) => s[2]);
  const cCy = makeCh((s) => s[3]);

  const longSeg = 16;
  const seg = 24;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const centers: Array<[number, number, number]> = [];

  for (let i = 0; i <= longSeg; i++) {
    const u = i / longSeg;
    const z = cZ.getPoint(u).y;
    const rx = Math.max(0.025, cRx.getPoint(u).y);
    const ry = Math.max(0.025, cRy.getPoint(u).y);
    const cy = cCy.getPoint(u).y;
    centers.push([0, cy, z]);
    for (let k = 0; k <= seg; k++) {
      const f = k / seg;
      const a = f * Math.PI * 2;
      const x = Math.sin(a) * rx;
      const y = cy + Math.cos(a) * ry * (Math.cos(a) < 0 ? 1.04 : 0.98);
      // CanvasTexture flipY=true: canvas y=0 (dorsal spine) -> v=1, canvas y=512 (cream belly) -> v=0
      const vDorsal = 1 - Math.abs(Math.sin(a * 0.5));
      pos.push(x, y, z);
      uv.push(u, vDorsal);
    }
  }
  const stride = seg + 1;
  for (let i = 0; i < longSeg; i++) {
    const c0 = centers[i];
    const c1 = centers[i + 1];
    const mcY = (c0[1] + c1[1]) * 0.5;
    const mcZ = (c0[2] + c1[2]) * 0.5;
    for (let k = 0; k < seg; k++) {
      const a = i * stride + k;
      const b = a + 1;
      const c = a + stride + 1;
      const d = a + stride;
      pushOutwardTri(pos, idx, a, d, c, 0, mcY, mcZ);
      pushOutwardTri(pos, idx, a, c, b, 0, mcY, mcZ);
    }
  }
  // Rump & neck end caps with verified outward normals
  const rCap = pos.length / 3;
  pos.push(0, 0.224, -0.224);
  uv.push(0, 0.55);
  for (let k = 0; k < seg; k++) pushOutwardTri(pos, idx, rCap, k, k + 1, 0, centers[0][1], centers[0][2]);

  const fCap = pos.length / 3;
  const fBase = longSeg * stride;
  pos.push(0, 0.295, 0.218);
  uv.push(1, 0.65);
  const lc = centers[longSeg];
  for (let k = 0; k < seg; k++) pushOutwardTri(pos, idx, fCap, fBase + k + 1, fBase + k, 0, lc[1], lc[2]);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Tapered fluffy Catmull-Rom tube with 3-ring rounded dome tip cap and guaranteed outward triangle winding. */
function buildTaperedTailGeo(
  curve: THREE.CatmullRomCurve3,
  tubSeg = 22,
  radSeg = 12,
  rStart = 0.036,
  rEnd = 0.022
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(tubSeg, false);
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const centers: Array<[number, number, number]> = [];
  const p = new THREE.Vector3();
  const v = new THREE.Vector3();

  for (let i = 0; i <= tubSeg; i++) {
    const t = i / tubSeg;
    curve.getPointAt(t, p);
    centers.push([p.x, p.y, p.z]);
    const r = rStart + (rEnd - rStart) * Math.pow(t, 0.78) + Math.sin(t * Math.PI) * 0.004;
    const N = frames.normals[i];
    const B = frames.binormals[i];
    for (let k = 0; k <= radSeg; k++) {
      const a = (k / radSeg) * Math.PI * 2;
      v.copy(p).addScaledVector(N, Math.cos(a) * r).addScaledVector(B, Math.sin(a) * r);
      pos.push(v.x, v.y, v.z);
      uv.push(t, 1 - Math.abs(Math.sin(a * 0.5)));
    }
  }

  // Smooth 3-ring rounded dome tip cap along end tangent (zero flat/open tip hole)
  const endPt = curve.getPointAt(1);
  const endTan = curve.getTangentAt(1).normalize();
  const endN = frames.normals[tubSeg];
  const endB = frames.binormals[tubSeg];
  const domeRings: Array<[number, number]> = [
    [0.36, 0.88],
    [0.68, 0.62],
    [0.92, 0.30],
  ];
  for (const [tanFrac, radFrac] of domeRings) {
    p.copy(endPt).addScaledVector(endTan, rEnd * tanFrac);
    centers.push([p.x, p.y, p.z]);
    const rr = rEnd * radFrac;
    for (let k = 0; k <= radSeg; k++) {
      const a = (k / radSeg) * Math.PI * 2;
      v.copy(p).addScaledVector(endN, Math.cos(a) * rr).addScaledVector(endB, Math.sin(a) * rr);
      pos.push(v.x, v.y, v.z);
      uv.push(1, 1 - Math.abs(Math.sin(a * 0.5)));
    }
  }

  const totalRings = tubSeg + domeRings.length;
  const stride = radSeg + 1;
  for (let i = 0; i < totalRings; i++) {
    // Reference point slightly behind tip curve center so dome triangles always orient outward
    const refC = i < tubSeg ? centers[i] : centers[tubSeg];
    for (let k = 0; k < radSeg; k++) {
      const a = i * stride + k;
      const b = a + 1;
      const c = a + stride + 1;
      const d = a + stride;
      pushOutwardTri(pos, idx, a, b, c, refC[0], refC[1], refC[2]);
      pushOutwardTri(pos, idx, a, c, d, refC[0], refC[1], refC[2]);
    }
  }
  // Tip apex vertex sealing dome cleanly
  const tipRingBase = totalRings * stride;
  const tipApexIdx = pos.length / 3;
  v.copy(endPt).addScaledVector(endTan, rEnd * 1.04);
  pos.push(v.x, v.y, v.z);
  uv.push(1, 0.5);
  const tipRef = centers[tubSeg];
  for (let k = 0; k < radSeg; k++) {
    pushOutwardTri(pos, idx, tipRingBase + k, tipRingBase + k + 1, tipApexIdx, tipRef[0], tipRef[1], tipRef[2]);
  }
  // Base cap tucked inside rump
  const baseIdx = pos.length / 3;
  const startPt = curve.getPointAt(0);
  const baseRef = centers[1];
  pos.push(startPt.x, startPt.y, startPt.z);
  uv.push(0, 0.5);
  for (let k = 0; k < radSeg; k++) {
    pushOutwardTri(pos, idx, k + 1, k, baseIdx, baseRef[0], baseRef[1], baseRef[2]);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Tiny rounded triangular pink cat nose geometry (snug & delicate). */
function buildNoseGeo(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, -0.0055);
  s.quadraticCurveTo(0.0095, -0.0006, 0.0086, 0.0050);
  s.quadraticCurveTo(0, 0.0074, -0.0086, 0.0050);
  s.quadraticCurveTo(-0.0095, -0.0006, 0, -0.0055);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.0046, bevelEnabled: true, bevelThickness: 0.0018, bevelSize: 0.0014, bevelSegments: 2 });
  g.center();
  return g;
}

// ── Shared cat geometries (cached once across all 12 cats!) ──
const catTorsoGeo = buildSculptedTorsoGeo();
const catChestGeo = new THREE.SphereGeometry(0.088, 12, 10).scale(0.98, 0.94, 0.72);
const catSkullGeo = new THREE.SphereGeometry(0.102, 22, 18).rotateY(-Math.PI / 2).scale(1.10, 0.95, 0.96);
const catCheekGeo = new THREE.SphereGeometry(0.028, 12, 10).scale(1.04, 0.72, 0.56);
const catNoseBridgeGeo = new THREE.SphereGeometry(0.022, 8, 6).scale(0.84, 1.05, 0.80);
const catWhiskerPadGeo = new THREE.SphereGeometry(0.022, 10, 8).scale(1.04, 0.84, 0.80);
const catChinGeo = new THREE.SphereGeometry(0.021, 8, 6).scale(1.16, 0.52, 0.66);
const catEarOuterGeo = new THREE.ConeGeometry(0.039, 0.080, 12).scale(1.0, 1.0, 0.56);
const catEarInnerGeo = new THREE.ConeGeometry(0.023, 0.052, 8).scale(1.0, 1.0, 0.42);
const catEarTuftGeo = new THREE.ConeGeometry(0.005, 0.011, 5);
const catEyeGeo = new THREE.SphereGeometry(0.0185, 12, 9).scale(1.14, 0.90, 0.24);
const catPupilGeo = new THREE.SphereGeometry(0.010, 8, 6).scale(0.36, 1.32, 0.42);
const catGlintBigGeo = new THREE.SphereGeometry(0.0046, 6, 6);
const catGlintSmallGeo = new THREE.SphereGeometry(0.0026, 6, 6);
const catNoseGeo = buildNoseGeo();
const catWhiskerGeo = new THREE.CylinderGeometry(0.0005, 0.0012, 0.068, 4);
const catMouthArcGeo = (() => {
  const cL = new THREE.CatmullRomCurve3([new THREE.Vector3(0, -0.020, 0.104), new THREE.Vector3(-0.010, -0.028, 0.105), new THREE.Vector3(-0.020, -0.024, 0.100)]);
  const cR = new THREE.CatmullRomCurve3([new THREE.Vector3(0, -0.020, 0.104), new THREE.Vector3(0.010, -0.028, 0.105), new THREE.Vector3(0.020, -0.024, 0.100)]);
  const g1 = new THREE.TubeGeometry(cL, 6, 0.0016, 4, false);
  const g2 = new THREE.TubeGeometry(cR, 6, 0.0016, 4, false);
  return [g1, g2] as const;
})();
const catLegLowerGeo = new THREE.CylinderGeometry(0.031, 0.022, 0.132, 10).translate(0, -0.068, 0);
const catShoulderGeo = new THREE.SphereGeometry(0.045, 10, 8).scale(0.88, 1.14, 0.98);
const catHaunchGeo = new THREE.SphereGeometry(0.062, 12, 9).scale(0.78, 1.06, 1.14);
const catPawGeo = new THREE.SphereGeometry(0.031, 10, 8).scale(0.98, 0.66, 1.24);
const catToePadGeo = new THREE.SphereGeometry(0.009, 6, 5).scale(1.0, 0.45, 1.0);
const catTailGeo = buildTaperedTailGeo(
  new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0.042, -0.092),
    new THREE.Vector3(0.024, 0.125, -0.145),
    new THREE.Vector3(-0.014, 0.212, -0.122),
    new THREE.Vector3(-0.042, 0.268, -0.088),
  ]),
  22,
  12,
  0.036,
  0.022
);
const catShadowGeo = new THREE.PlaneGeometry(0.58, 0.88).rotateX(-Math.PI / 2);

interface CatSharedPalette {
  innerEar: THREE.Material;
  nose: THREE.Material;
  mouth: THREE.Material;
  pupil: THREE.Material;
  glint: THREE.Material;
  whisker: THREE.Material;
  shadow: THREE.Material;
  coats: Map<
    CoatKind,
    {
      fur: THREE.Material;
      face: THREE.Material;
      accent: THREE.Material;
      paw: THREE.Material;
      eye: THREE.Material;
    }
  >;
}

function getCoatMaterials(pal: CatSharedPalette, coatType: CoatKind) {
  let c = pal.coats.get(coatType);
  if (!c) {
    const accentHex =
      coatType === 'ginger' ? 0xf8ebda : coatType === 'calico' ? 0xf7f1e8 : coatType === 'tuxedo' ? 0xf5f6f8 : 0xe8ddc9;
    const pawHex = coatType === 'tabby' ? 0xe0d2bd : 0xf7f1e8;
    const eyeHex = coatType === 'tabby' ? 0x4b8a42 : coatType === 'tuxedo' ? 0xd8a629 : 0xc98824;
    c = {
      fur: new THREE.MeshStandardMaterial({ map: makeCoatTexture(coatType), color: 0xffffff, roughness: 0.87, envMapIntensity: 0.22 }),
      face: new THREE.MeshStandardMaterial({ map: makeFaceTexture(coatType), color: 0xffffff, roughness: 0.85, envMapIntensity: 0.22 }),
      accent: new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.89, envMapIntensity: 0.18 }),
      paw: new THREE.MeshStandardMaterial({ color: pawHex, roughness: 0.88, envMapIntensity: 0.18 }),
      eye: new THREE.MeshStandardMaterial({ color: eyeHex, roughness: 0.08, metalness: 0.14, envMapIntensity: 1.45 }),
    };
    pal.coats.set(coatType, c);
  }
  return c;
}

function buildCatMesh(coatType: CoatKind, pal: CatSharedPalette) {
  const cm = getCoatMaterials(pal, coatType);

  const group = new THREE.Group();
  const body = new THREE.Group();
  body.scale.setScalar(1.38);
  group.add(body);

  // Grounded feathered oval AO shadow pad hugging right under the paws
  const shadow = new THREE.Mesh(catShadowGeo, pal.shadow);
  shadow.position.set(0, 0.022, 0.015);
  shadow.renderOrder = 5;
  group.add(shadow);

  // Organic plump torso with arched haunches & seamless neck transition
  const torso = new THREE.Mesh(catTorsoGeo, cm.fur);
  torso.castShadow = true;
  torso.receiveShadow = true;
  body.add(torso);

  // Fluffy chest bib puff
  const chest = new THREE.Mesh(catChestGeo, cm.accent);
  chest.position.set(0, 0.214, 0.132);
  body.add(chest);
  const chestFluff = new THREE.Mesh(catChestGeo, cm.accent);
  chestFluff.position.set(0, 0.186, 0.145);
  chestFluff.scale.set(0.72, 0.62, 0.56);
  body.add(chestFluff);

  // Apple-shaped head with soft cheek puffs, nose bridge, ω muzzle, sculpted ears, almond eyes & 3 whisker pairs
  const head = new THREE.Group();
  head.position.set(0, 0.308, 0.215);
  body.add(head);

  const skull = new THREE.Mesh(catSkullGeo, cm.face);
  skull.castShadow = true;
  head.add(skull);

  const noseBridge = new THREE.Mesh(catNoseBridgeGeo, cm.face);
  noseBridge.position.set(0, 0.002, 0.080);
  head.add(noseBridge);

  const chin = new THREE.Mesh(catChinGeo, cm.accent);
  chin.position.set(0, -0.041, 0.081);
  head.add(chin);

  // ω mouth arc + snug tiny triangular pink nose
  const nose = new THREE.Mesh(catNoseGeo, pal.nose);
  nose.position.set(0, -0.009, 0.1045);
  head.add(nose);
  head.add(new THREE.Mesh(catMouthArcGeo[0], pal.mouth));
  head.add(new THREE.Mesh(catMouthArcGeo[1], pal.mouth));

  const ears: THREE.Group[] = [];
  for (const sx of [-1, 1]) {
    // Articulated ear pivot for adorable idle ear twitches (matching coat tip tuft)
    const earGrp = new THREE.Group();
    earGrp.position.set(sx * 0.068, 0.072, -0.005);
    earGrp.rotation.set(0.08, sx * 0.14, -sx * 0.28);
    const earOuter = new THREE.Mesh(catEarOuterGeo, cm.fur);
    earOuter.position.set(0, 0.032, 0);
    earOuter.castShadow = true;
    const earInner = new THREE.Mesh(catEarInnerGeo, pal.innerEar);
    earInner.position.set(0, 0.026, 0.014);
    const earTuft = new THREE.Mesh(catEarTuftGeo, cm.fur);
    earTuft.position.set(0, 0.071, -0.002);
    earGrp.add(earOuter, earInner, earTuft);
    head.add(earGrp);
    ears.push(earGrp);

    // Subtle contoured cheek puffs (using matching face fur so no sharp white bump seam)
    const cheek = new THREE.Mesh(catCheekGeo, cm.face);
    cheek.position.set(sx * 0.046, -0.022, 0.046);
    head.add(cheek);

    const wPad = new THREE.Mesh(catWhiskerPadGeo, cm.accent);
    wPad.position.set(sx * 0.017, -0.024, 0.082);
    head.add(wPad);

    // Expressive almond-angled glossy amber/emerald eyes placed strictly flush along exact skull ellipsoid normal
    const skullRx = 0.102 * 1.10;
    const skullRy = 0.102 * 0.95;
    const skullRz = 0.102 * 0.96;
    const ex = sx * 0.0385;
    const ey = 0.017;
    const ez = skullRz * Math.sqrt(Math.max(0.01, 1 - (ex * ex) / (skullRx * skullRx) - (ey * ey) / (skullRy * skullRy)));
    const eyeNorm = new THREE.Vector3(ex / (skullRx * skullRx), ey / (skullRy * skullRy), ez / (skullRz * skullRz)).normalize();
    const eyeGrp = new THREE.Group();
    eyeGrp.position.set(ex, ey, ez).addScaledVector(eyeNorm, -0.0024);
    eyeGrp.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), eyeNorm);
    const eye = new THREE.Mesh(catEyeGeo, cm.eye);
    const pupil = new THREE.Mesh(catPupilGeo, pal.pupil);
    pupil.position.set(0, 0, 0.0030);
    const glint1 = new THREE.Mesh(catGlintBigGeo, pal.glint);
    glint1.position.set(-sx * 0.0045, 0.0045, 0.0040);
    const glint2 = new THREE.Mesh(catGlintSmallGeo, pal.glint);
    glint2.position.set(sx * 0.0045, -0.0045, 0.0039);
    eyeGrp.add(eye, pupil, glint1, glint2);
    head.add(eyeGrp);

    // 3 pairs of delicate tapered whiskers fanning cleanly outward & slightly swept back (+6°, 0°, -6°)
    const whiskerRows = [
      { y: -0.017, tilt: 0.105, sweep: 0.22 },
      { y: -0.023, tilt: 0.0, sweep: 0.20 },
      { y: -0.029, tilt: -0.105, sweep: 0.24 },
    ];
    for (const row of whiskerRows) {
      const w = new THREE.Mesh(catWhiskerGeo, pal.whisker);
      w.position.set(sx * 0.056, row.y, 0.086);
      w.rotation.order = 'YXZ';
      // Thin tip (+Y) points strictly outward along sx*X, slightly up/level/down, swept gently back (-Z)
      w.rotation.set(0, sx * row.sweep, -sx * (Math.PI / 2 - row.tilt));
      head.add(w);
    }
  }

  // Tapered upright S-curve fluffy tail with rounded tip cap
  const tail = new THREE.Group();
  tail.position.set(0, 0.256, -0.188);
  const tailMesh = new THREE.Mesh(catTailGeo, cm.fur);
  tailMesh.castShadow = true;
  tail.add(tailMesh);
  body.add(tail);

  // 4 articulated limbs (rounded upper shoulder/haunch + tapered lower leg + sculpted white-sock paw + toe pads)
  const legs: THREE.Group[] = [];
  const legSpecs: Array<[number, number, boolean]> = [
    [-0.062, 0.118, true],
    [0.062, 0.118, true],
    [-0.066, -0.116, false],
    [0.066, -0.116, false],
  ];
  for (const [lx, lz, isFront] of legSpecs) {
    const legGrp = new THREE.Group();
    legGrp.position.set(lx, 0.168, lz);

    const upper = new THREE.Mesh(isFront ? catShoulderGeo : catHaunchGeo, cm.fur);
    upper.position.set(0, isFront ? 0.014 : 0.022, isFront ? 0.002 : -0.010);
    upper.castShadow = true;
    const lower = new THREE.Mesh(catLegLowerGeo, cm.fur);
    lower.castShadow = true;
    const paw = new THREE.Mesh(catPawGeo, cm.paw);
    paw.position.set(0, -0.132, 0.014);
    const sockBand = new THREE.Mesh(catPawGeo, cm.paw);
    sockBand.position.set(0, -0.106, 0.002);
    sockBand.scale.set(0.84, 1.30, 0.72);
    legGrp.add(upper, lower, sockBand, paw);

    // Subtle underside pink toe pads (visible during happy stretch / walking!)
    const padCenter = new THREE.Mesh(catToePadGeo, pal.nose);
    padCenter.position.set(0, -0.150, 0.014);
    legGrp.add(padCenter);

    body.add(legGrp);
    legs.push(legGrp);
  }

  return { group, body, torso, head, earL: ears[0], earR: ears[1], tail, legs };
}

const CAT_SPAWNS: Array<{ name: string; coat: CoatKind; coatLabel: string; x: number; z: number }> = [
  // 相思湖栈道 ×3
  { name: '大橘', coat: 'ginger', coatLabel: '橘猫', x: 402, z: 195 },
  { name: '棉花糖', coat: 'calico', coatLabel: '三花猫', x: 468, z: 282 },
  { name: '墨团', coat: 'tuxedo', coatLabel: '奶牛猫', x: 222, z: 244 },
  // 榴园食光门口 ×2
  { name: '抓饭', coat: 'ginger', coatLabel: '胖橘', x: 191, z: 68 },
  { name: '芝麻', coat: 'tabby', coatLabel: '狸花猫', x: 194, z: 75 },
  // 图书馆台阶 ×2
  { name: '卷卷', coat: 'calico', coatLabel: '三花猫', x: -242, z: -88 },
  { name: '小砚', coat: 'tuxedo', coatLabel: '奶牛猫', x: -244, z: -102 },
  // 昆仑之眼 ×2
  { name: '小雪', coat: 'calico', coatLabel: '三花猫', x: 19, z: -16 },
  { name: '巴图', coat: 'tabby', coatLabel: '狸花猫', x: -18, z: -22 },
  // 榴园宿舍 ×3
  { name: '馒头', coat: 'ginger', coatLabel: '橘猫', x: 432, z: 62 },
  { name: '奥利奥', coat: 'tuxedo', coatLabel: '奶牛猫', x: 492, z: 112 },
  { name: '花卷', coat: 'tabby', coatLabel: '狸花猫', x: 526, z: 48 },
];

const PET_LINES = [
  '发出了满足的呼噜声～',
  '蹭了蹭你的裤脚，喵呜！',
  '开心地甩起尾巴跟在你身后！',
  '眯起眼睛享受你的抚摸，似乎很喜欢你～',
];

/**
 * 12 campus stray cats with gentle stroll/loaf cycles, breathing torso, ear twitch,
 * tail wag, heart burst particles, and ~15s playful follow after petting via [E].
 */
export function buildCampusCats(ctx: CampusContext): CampusCatsApi {
  const root = new THREE.Group();
  root.name = 'campus_stray_cats';
  ctx.scene.add(root);
  ctx.roadHideList?.push(root);

  const pal: CatSharedPalette = {
    innerEar: new THREE.MeshStandardMaterial({ color: 0xf2a5b2, roughness: 0.72 }),
    nose: new THREE.MeshStandardMaterial({ color: 0xe68492, roughness: 0.38 }),
    mouth: new THREE.MeshBasicMaterial({ color: 0x6b4540 }),
    pupil: new THREE.MeshBasicMaterial({ color: 0x0b0e0d }),
    glint: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    whisker: new THREE.MeshBasicMaterial({ color: 0x8e7e6f, transparent: true, opacity: 0.86 }),
    shadow: new THREE.MeshBasicMaterial({
      map: makeCatShadowTexture(),
      transparent: true,
      opacity: 0.90,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -8,
      polygonOffsetUnits: -8,
    }),
    coats: new Map(),
  };

  const heartTex = makeHeartTexture();
  const hearts: HeartSprite[] = [];

  const rigs: CatRig[] = CAT_SPAWNS.map((s, idx) => {
    const built = buildCatMesh(s.coat, pal);
    built.group.position.set(s.x, 0.14, s.z);
    built.group.rotation.y = idx * 1.1;
    root.add(built.group);
    return {
      name: s.name,
      coat: s.coatLabel,
      ...built,
      homeX: s.x,
      homeZ: s.z,
      x: s.x,
      z: s.z,
      yaw: idx * 1.1,
      wanderT: 1 + (idx % 5) * 1.2,
      targetX: s.x,
      targetZ: s.z,
      speed: 0,
      followTimer: 0,
      happyTimer: 0,
      phase: idx * 0.73,
      twitchTimer: 1.8 + (idx % 4) * 1.3,
      twitchAge: -1,
      twitchSide: idx % 2 === 0 ? -1 : 1,
    };
  });

  const list: CampusCatEntry[] = rigs.map((r) => ({ name: r.name, coat: r.coat, x: r.x, z: r.z }));

  const spawnHearts = (x: number, z: number) => {
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.SpriteMaterial({ map: heartTex, transparent: true, depthWrite: false });
      const sp = new THREE.Sprite(mat);
      sp.position.set(x + (Math.random() - 0.5) * 0.35, 0.58 + Math.random() * 0.18, z + (Math.random() - 0.5) * 0.35);
      sp.scale.setScalar(0.28 + Math.random() * 0.12);
      root.add(sp);
      hearts.push({
        sprite: sp,
        age: 0,
        maxAge: 1.4 + Math.random() * 0.5,
        vx: (Math.random() - 0.5) * 0.25,
        vy: 0.55 + Math.random() * 0.28,
        vz: (Math.random() - 0.5) * 0.25,
      });
    }
  };

  const pet = (idx: number, px: number, pz: number): string => {
    const r = rigs[idx];
    if (!r) return '';
    r.yaw = Math.atan2(px - r.x, pz - r.z);
    r.happyTimer = 2.6;
    r.followTimer = 15.0;
    spawnHearts(r.x, r.z);
    const line = PET_LINES[(idx + Math.floor(Math.random() * PET_LINES.length)) % PET_LINES.length];
    return `🐱 ${r.name}（${r.coat}）${line}`;
  };

  const update: CampusCatsApi['update'] = (dt, t, player, camPos) => {
    const cx = camPos?.x ?? player?.x ?? 0;
    const cz = camPos?.z ?? player?.z ?? 0;
    for (let i = 0; i < rigs.length; i++) {
      const r = rigs[i];
      r.phase += dt;
      if (r.happyTimer > 0) r.happyTimer = Math.max(0, r.happyTimer - dt);

      let goalX = r.targetX;
      let goalZ = r.targetZ;
      let maxSpd = 0.72;

      if (r.followTimer > 0 && player?.active) {
        r.followTimer = Math.max(0, r.followTimer - dt);
        const pd = Math.hypot(player.x - r.x, player.z - r.z);
        if (pd > 24) {
          r.followTimer = 0;
        } else if (pd > 1.8) {
          goalX = player.x;
          goalZ = player.z;
          maxSpd = pd > 4.5 ? 2.4 : 1.35;
        } else {
          goalX = r.x;
          goalZ = r.z;
        }
      } else {
        r.followTimer = 0;
        r.wanderT -= dt;
        if (r.wanderT <= 0) {
          if (Math.random() < 0.45) {
            r.targetX = r.x;
            r.targetZ = r.z;
            r.wanderT = 3.0 + Math.random() * 4.0;
          } else {
            const ang = Math.random() * Math.PI * 2;
            const rad = 1.2 + Math.random() * 3.8;
            r.targetX = r.homeX + Math.cos(ang) * rad;
            r.targetZ = r.homeZ + Math.sin(ang) * rad;
            r.wanderT = 4.5 + Math.random() * 4.5;
          }
        }
      }

      const dx = goalX - r.x;
      const dz = goalZ - r.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.25) {
        r.speed = THREE.MathUtils.lerp(r.speed, Math.min(maxSpd, d * 1.4), Math.min(1, dt * 6));
        r.x += (dx / d) * r.speed * dt;
        r.z += (dz / d) * r.speed * dt;
        const targetYaw = Math.atan2(dx, dz);
        let dy = targetYaw - r.yaw;
        while (dy > Math.PI) dy -= Math.PI * 2;
        while (dy < -Math.PI) dy += Math.PI * 2;
        r.yaw += dy * Math.min(1, dt * 8);
      } else {
        r.speed = THREE.MathUtils.lerp(r.speed, 0, Math.min(1, dt * 8));
      }

      const dCam2 = (r.x - cx) * (r.x - cx) + (r.z - cz) * (r.z - cz);
      const vis = dCam2 < 60 * 60 || r.happyTimer > 0;
      r.group.visible = vis;
      list[i].x = r.x;
      list[i].z = r.z;
      if (!vis) continue;

      const gy = Math.max(0.18, ctx.collide.ground(r.x, r.z, 0));
      r.group.position.set(r.x, gy, r.z);
      r.group.rotation.y = r.yaw;

      const walkAmp = Math.min(1, r.speed / 1.2);
      const stride = t * (6.5 + walkAmp * 4.5) + r.phase;
      r.legs[0].rotation.x = Math.sin(stride) * 0.45 * walkAmp;
      r.legs[3].rotation.x = Math.sin(stride) * 0.45 * walkAmp;
      r.legs[1].rotation.x = -Math.sin(stride) * 0.45 * walkAmp;
      r.legs[2].rotation.x = -Math.sin(stride) * 0.45 * walkAmp;

      // Gentle rhythmic torso breathing (slightly faster when purring/happy)
      const breathFreq = r.happyTimer > 0 ? 4.8 : 2.3;
      const breath = Math.sin(t * breathFreq + r.phase);
      r.torso.scale.set(1 + breath * 0.022, 1 + breath * 0.026, 1 - breath * 0.010);

      // Subtle periodic ear twitch animation
      r.twitchTimer -= dt;
      if (r.twitchTimer <= 0) {
        r.twitchTimer = 2.8 + Math.random() * 4.5;
        r.twitchAge = 0;
        r.twitchSide = Math.random() < 0.5 ? -1 : 1;
      }
      let twitchL = 0;
      let twitchR = 0;
      if (r.twitchAge >= 0) {
        r.twitchAge += dt;
        const flick = r.twitchAge < 0.34 ? Math.sin((r.twitchAge / 0.34) * Math.PI * 2) * 0.24 : 0;
        if (r.twitchAge >= 0.34) r.twitchAge = -1;
        if (r.twitchSide < 0) twitchL = flick;
        else twitchR = flick;
      }
      const perk = r.happyTimer > 0 ? 0.14 : 0;
      r.earL.rotation.set(0.08 + perk + twitchL * 0.45, -0.14, 0.28 + twitchL);
      r.earR.rotation.set(0.08 + perk + twitchR * 0.45, 0.14, -0.28 - twitchR);

      // Happy hop & purring head bob when petted
      r.body.position.y = r.happyTimer > 0 ? Math.abs(Math.sin(t * 10)) * 0.05 : Math.sin(t * 2.2 + r.phase) * 0.008;
      r.tail.rotation.z = Math.sin(t * (r.happyTimer > 0 ? 8.5 : 2.6) + r.phase) * (r.happyTimer > 0 ? 0.55 : 0.25);
      r.head.rotation.x = r.happyTimer > 0 ? -0.18 + Math.sin(t * 9) * 0.08 : Math.sin(t * 1.4 + r.phase) * 0.04;
    }

    for (let i = hearts.length - 1; i >= 0; i--) {
      const h = hearts[i];
      h.age += dt;
      if (h.age >= h.maxAge) {
        root.remove(h.sprite);
        h.sprite.material.dispose();
        hearts.splice(i, 1);
        continue;
      }
      h.sprite.position.x += h.vx * dt;
      h.sprite.position.y += h.vy * dt;
      h.sprite.position.z += h.vz * dt;
      h.sprite.material.opacity = 1 - h.age / h.maxAge;
    }
  };

  return {
    update,
    list,
    pet,
    setVisible: (v: boolean) => {
      root.visible = v;
    },
  };
}
