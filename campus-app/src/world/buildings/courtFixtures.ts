import * as THREE from 'three';
import { canvasTex } from '../../engine/stylizedTextures';

export interface RealisticHoopAssets {
  boardMat: THREE.MeshStandardMaterial;
  rimMat: THREE.MeshStandardMaterial;
  postMat: THREE.MeshStandardMaterial;
  hoopNetMat: THREE.MeshStandardMaterial;
  courtNetMat: THREE.MeshStandardMaterial;
  tapeMat: THREE.MeshStandardMaterial;
  antennaMat: THREE.MeshStandardMaterial;
}

let cachedAssets: RealisticHoopAssets | null = null;

/**
 * Shared matte non-reflective basketball backboard, diamond-weave nylon hoop nets,
 * and tensioned badminton / tennis / volleyball court net materials.
 */
export function getRealisticCourtAssets(): RealisticHoopAssets {
  if (cachedAssets) return cachedAssets;

  // Matte tempered-glass / acrylic backboard with crisp white perimeter & FIBA red target square (ZERO reflections!)
  const boardTex = canvasTex(512, 320, (g) => {
    g.fillStyle = '#dde3e8';
    g.fillRect(0, 0, 512, 320);
    // Subtle translucent-look recessed framing border
    g.strokeStyle = '#ffffff';
    g.lineWidth = 18;
    g.strokeRect(9, 9, 494, 302);
    g.strokeStyle = '#39424b';
    g.lineWidth = 3;
    g.strokeRect(18, 18, 476, 284);
    // FIBA red shooter's square centered above rim
    g.strokeStyle = '#d43326';
    g.lineWidth = 12;
    g.strokeRect(172, 138, 168, 128);
  });
  boardTex.colorSpace = THREE.SRGBColorSpace;

  // Crisp diamond-weave white nylon net with transparent holes
  const netTex = canvasTex(128, 128, (g) => {
    g.clearRect(0, 0, 128, 128);
    g.strokeStyle = 'rgba(246, 249, 252, 0.94)';
    g.lineWidth = 3.2;
    for (let i = -128; i <= 256; i += 16) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i + 128, 128);
      g.stroke();
      g.beginPath();
      g.moveTo(i, 128);
      g.lineTo(i + 128, 0);
      g.stroke();
    }
  });
  netTex.wrapS = THREE.RepeatWrapping;
  netTex.wrapT = THREE.RepeatWrapping;
  netTex.colorSpace = THREE.SRGBColorSpace;

  // Dark fine court net mesh (badminton / tennis / volleyball)
  const courtNetTex = canvasTex(128, 64, (g) => {
    g.clearRect(0, 0, 128, 64);
    g.strokeStyle = 'rgba(38, 44, 52, 0.92)';
    g.lineWidth = 2.6;
    for (let x = 0; x <= 128; x += 8) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, 64);
      g.stroke();
    }
    for (let y = 0; y <= 64; y += 8) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(128, y);
      g.stroke();
    }
  });
  courtNetTex.wrapS = THREE.RepeatWrapping;
  courtNetTex.wrapT = THREE.RepeatWrapping;
  courtNetTex.repeat.set(8, 1.5);
  courtNetTex.colorSpace = THREE.SRGBColorSpace;

  cachedAssets = {
    boardMat: new THREE.MeshStandardMaterial({
      map: boardTex,
      roughness: 0.72,
      metalness: 0.0,
      envMapIntensity: 0.0, // Zero mirror glare on basketball backboards!
    }),
    rimMat: new THREE.MeshStandardMaterial({
      color: 0xe34c1e,
      roughness: 0.44,
      metalness: 0.35,
      envMapIntensity: 0.18,
    }),
    postMat: new THREE.MeshStandardMaterial({
      color: 0x26313c,
      roughness: 0.56,
      metalness: 0.32,
      envMapIntensity: 0.18,
    }),
    hoopNetMat: new THREE.MeshStandardMaterial({
      map: netTex,
      alphaTest: 0.18,
      transparent: true,
      side: THREE.DoubleSide,
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.0,
    }),
    courtNetMat: new THREE.MeshStandardMaterial({
      map: courtNetTex,
      alphaTest: 0.14,
      transparent: true,
      side: THREE.DoubleSide,
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.0,
    }),
    tapeMat: new THREE.MeshStandardMaterial({
      color: 0xf6f8fa,
      roughness: 0.85,
      metalness: 0.0,
      envMapIntensity: 0.05,
    }),
    antennaMat: new THREE.MeshStandardMaterial({
      color: 0xd9382c,
      roughness: 0.6,
      metalness: 0.05,
    }),
  };
  return cachedAssets;
}

/**
 * Adds a realistic FIBA-proportioned basketball hoop facing along `axis` ('z' or 'x')
 * with inward sign `inDir` (+1 or -1 pointing from base pole toward court center).
 */
export function pushRealisticHoop(
  buckets: {
    post: THREE.BufferGeometry[];
    board: THREE.BufferGeometry[];
    rim: THREE.BufferGeometry[];
    hoopNet: THREE.BufferGeometry[];
  },
  bx: number,
  bz: number,
  axis: 'z' | 'x',
  inDir: 1 | -1
) {
  const b = (w: number, h: number, d: number, ox: number, oy: number, oz: number) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(ox, oy, oz);
    return g;
  };
  const place = (g: THREE.BufferGeometry) => {
    if (axis === 'x') g.rotateY(inDir > 0 ? Math.PI / 2 : -Math.PI / 2);
    else if (inDir < 0) g.rotateY(Math.PI);
    g.translate(bx, 0, bz);
    return g;
  };

  // Local canonical frame: base at origin, court lies toward +Z
  // Padded base plinth + main column + boom + dual diagonal Y-braces
  buckets.post.push(place(b(0.62, 0.24, 0.72, 0, 0.12, 0)));
  buckets.post.push(place(b(0.20, 3.55, 0.20, 0, 1.82, 0)));
  buckets.post.push(place(b(0.16, 0.16, 1.18, 0, 3.38, 0.56)));
  for (const sx of [-0.36, 0.36]) {
    const brace = new THREE.CylinderGeometry(0.025, 0.025, 0.92, 6);
    brace.rotateX(0.62);
    brace.rotateZ(sx > 0 ? -0.34 : 0.34);
    brace.translate(sx * 0.55, 3.12, 0.72);
    buckets.post.push(place(brace));
  }
  // Matte framed backboard (1.80m x 1.05m x 0.06m) facing +Z
  buckets.board.push(place(b(1.80, 1.05, 0.06, 0, 3.45, 1.16)));
  // Rim mounting bracket + circular orange steel rim
  buckets.post.push(place(b(0.16, 0.12, 0.16, 0, 3.05, 1.24)));
  const rim = new THREE.TorusGeometry(0.23, 0.024, 8, 16);
  rim.rotateX(Math.PI / 2);
  rim.translate(0, 3.05, 1.44);
  buckets.rim.push(place(rim));
  // Tapered white nylon diamond-weave hoop net hanging straight below rim
  const net = new THREE.CylinderGeometry(0.22, 0.125, 0.44, 10, 1, true);
  net.translate(0, 2.83, 1.44);
  buckets.hoopNet.push(place(net));
}
