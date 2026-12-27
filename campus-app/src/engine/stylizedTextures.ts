import * as THREE from 'three';

export interface FacadePbrSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
}

export interface SurfacePbrSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
}

const facadeCache = new Map<string, FacadePbrSet>();
const facadeBaseCache = new Map<string, { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture }>();
const plasterCache = new Map<string, THREE.CanvasTexture>();
const allCanvasTextures: Array<THREE.CanvasTexture | THREE.DataTexture> = [];
let activeAnisotropy = 8;

export function setTextureAnisotropyCap(cap: number) {
  activeAnisotropy = Math.max(1, cap);
  for (let i = 0; i < allCanvasTextures.length; i++) {
    allCanvasTextures[i].anisotropy = activeAnisotropy;
  }
}

export function getAllCanvasTextures(): readonly (THREE.CanvasTexture | THREE.DataTexture)[] {
  return allCanvasTextures;
}

export function heightCanvasToNormalTex(canvas: HTMLCanvasElement, strength = 2.0): THREE.DataTexture {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const src = ctx.getImageData(0, 0, w, h).data;
  const out = new Uint8Array(w * h * 4);
  const sample = (x: number, y: number) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const tc = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const ml = sample(x - 1, y);
      const mr = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const bc = sample(x, y + 1);
      const br = sample(x + 1, y + 1);
      const dx = ((tr + 2 * mr + br) - (tl + 2 * ml + bl)) * strength;
      const dy = ((bl + 2 * bc + br) - (tl + 2 * tc + tr)) * strength;
      let nx = -dx;
      let ny = -dy;
      let nz = 1.0;
      const inv = 1.0 / Math.hypot(nx, ny, nz);
      nx *= inv;
      ny *= inv;
      nz *= inv;
      const idx = (y * w + x) * 4;
      out[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      out[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      out[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(out, w, h, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = activeAnisotropy;
  tex.needsUpdate = true;
  allCanvasTextures.push(tex);
  return tex;
}

export function attachTurfMacroVariation(mat: THREE.MeshStandardMaterial, scale = 0.014): THREE.MeshStandardMaterial {
  const prevCompile = mat.onBeforeCompile;
  const prevKeyFn = mat.customProgramCacheKey;
  mat.customProgramCacheKey = () => {
    const baseKey = prevKeyFn ? prevKeyFn.call(mat) : 'std';
    return `${baseKey}-turf-macro-fbm-${scale.toFixed(4)}`;
  };
  mat.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile.call(mat, shader, renderer);
    shader.vertexShader = 'varying vec3 vTurfWorld;\n' + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      `
      #include <worldpos_vertex>
      vTurfWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
      `
    );
    shader.fragmentShader =
      `
      varying vec3 vTurfWorld;
      float tHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float tNoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(tHash(i), tHash(i + vec2(1.0, 0.0)), f.x),
          mix(tHash(i + vec2(0.0, 1.0)), tHash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
      ` + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `
      #include <color_fragment>
      {
        vec2 wp = vTurfWorld.xz * ${scale.toFixed(4)};
        float m1 = tNoise(wp);
        float m2 = tNoise(wp * 2.73 + vec2(13.4, 7.2));
        float m3 = tNoise(wp * 7.41 + vec2(3.1, 19.8));
        float macro = m1 * 0.52 + m2 * 0.32 + m3 * 0.16;
        vec3 oliveLush = vec3(0.84, 0.90, 0.74);
        vec3 autumnSage = vec3(1.04, 0.96, 0.74);
        vec3 deepMeadow = vec3(0.70, 0.80, 0.64);
        vec3 tint = mix(deepMeadow, oliveLush, smoothstep(0.22, 0.58, macro));
        tint = mix(tint, autumnSage, smoothstep(0.56, 0.88, macro) * 0.65);
        diffuseColor.rgb *= tint;
      }
      `
    );
  };
  return mat;
}

function hash2d(x: number, y: number, seed = 17): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

export function canvasTex(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  srgb = true
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = activeAnisotropy;
  allCanvasTextures.push(t);
  return t;
}

function cloneRepeatingTex(src: THREE.CanvasTexture, rx: number, ry: number): THREE.CanvasTexture {
  const t = src.clone();
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.needsUpdate = true;
  allCanvasTextures.push(t);
  return t;
}

/**
 * Generates hand-painted anime-style architectural facade PBR maps (256x256 per cell).
 * Glass panes carry low roughness (~0.08) so PMREM sky & sunset reflections pop cleanly,
 * while stucco walls carry soft painterly brushstrokes and crisp sill/lintel AO.
 */
export function createStylizedFacadeSet(
  cols: number,
  floors: number,
  warm: boolean,
  ribbon: boolean,
  cream: boolean,
  vert: boolean
): FacadePbrSet {
  const key = `${cols}_${floors}_${warm ? 1 : 0}_${ribbon ? 1 : 0}_${cream ? 1 : 0}_${vert ? 1 : 0}`;
  const cached = facadeCache.get(key);
  if (cached) return cached;

  const baseKey = `${ribbon ? 1 : 0}_${cream ? 1 : 0}_${vert ? 1 : 0}`;
  let baseMaps = facadeBaseCache.get(baseKey);
  if (!baseMaps) {
    const S = 256;
    const baseMap = canvasTex(
    S,
    S,
    (g) => {
      // Base stucco color (luminous anime ivory or warm sunlit cream)
      g.fillStyle = cream ? '#f4ebd8' : '#f7f8fb';
      g.fillRect(0, 0, S, S);

      // Subtle painterly plaster dabs
      for (let i = 0; i < 48; i++) {
        const px = hash2d(i, 1, 9) * S;
        const py = hash2d(i, 2, 9) * S;
        const rx = 16 + hash2d(i, 3, 9) * 34;
        const ry = 8 + hash2d(i, 4, 9) * 16;
        g.fillStyle =
          i % 2 === 0
            ? cream
              ? 'rgba(255,248,232,0.34)'
              : 'rgba(255,255,255,0.45)'
            : cream
              ? 'rgba(218,200,174,0.22)'
              : 'rgba(208,220,234,0.24)';
        g.fillRect(px - rx * 0.5, py - ry * 0.5, rx, ry);
      }

      // Soft anime contact shadow under floor cornice
      const aoGrad = g.createLinearGradient(0, 0, 0, 26);
      aoGrad.addColorStop(0, 'rgba(72, 94, 132, 0.22)');
      aoGrad.addColorStop(1, 'rgba(72, 94, 132, 0)');
      g.fillStyle = aoGrad;
      g.fillRect(0, 0, S, 26);

      const drawAnimeGlass = (x: number, y: number, w: number, h: number, mullions: number) => {
        // Deep window recess frame
        g.fillStyle = '#384659';
        g.fillRect(x - 6, y - 6, w + 12, h + 12);
        // Sunlit bottom sill highlight
        g.fillStyle = '#ffffff';
        g.fillRect(x - 8, y + h + 4, w + 16, 6);

        // Cerulean anime sky gradient inside glass
        const gg = g.createLinearGradient(x, y, x + w * 0.35, y + h);
        if (vert) {
          gg.addColorStop(0, '#44839d');
          gg.addColorStop(0.45, '#6cb2c7');
          gg.addColorStop(1, '#32657c');
        } else {
          gg.addColorStop(0, '#5a99cf');
          gg.addColorStop(0.42, '#8ed0f0');
          gg.addColorStop(1, '#4879aa');
        }
        g.fillStyle = gg;
        g.fillRect(x, y, w, h);

        // Soft interior curtain / shadow at top of glass
        const topSh = g.createLinearGradient(x, y, x, y + h * 0.45);
        topSh.addColorStop(0, 'rgba(24, 42, 68, 0.42)');
        topSh.addColorStop(1, 'rgba(24, 42, 68, 0)');
        g.fillStyle = topSh;
        g.fillRect(x, y, w, h * 0.45);

        // Crisp anime diagonal glass sheen streaks
        g.save();
        g.beginPath();
        g.rect(x, y, w, h);
        g.clip();
        g.fillStyle = 'rgba(255, 255, 255, 0.28)';
        g.beginPath();
        g.moveTo(x + w * 0.12, y);
        g.lineTo(x + w * 0.32, y);
        g.lineTo(x + w * 0.06, y + h);
        g.lineTo(x - w * 0.14, y + h);
        g.closePath();
        g.fill();
        g.fillStyle = 'rgba(255, 255, 255, 0.16)';
        g.beginPath();
        g.moveTo(x + w * 0.40, y);
        g.lineTo(x + w * 0.47, y);
        g.lineTo(x + w * 0.21, y + h);
        g.lineTo(x + w * 0.14, y + h);
        g.closePath();
        g.fill();
        g.restore();

        // Crisp mullions
        g.fillStyle = '#edf2f7';
        for (let m = 1; m < mullions; m++) {
          const mx = x + (w * m) / mullions;
          g.fillRect(mx - 3, y, 6, h);
        }
        if (!vert) {
          g.fillRect(x, y + h * 0.48, w, 5);
        }
      };

      if (vert) {
        g.fillStyle = '#8b96a6';
        g.fillRect(68, 174, 120, 56);
        drawAnimeGlass(72, 24, 112, 154, 2);
        g.fillStyle = '#e7edf3';
        g.fillRect(0, 232, S, 24);
      } else if (ribbon) {
        g.fillStyle = '#e4ebf2';
        g.fillRect(0, 0, S, 36);
        drawAnimeGlass(16, 52, 224, 122, 4);
        g.fillStyle = '#ffffff';
        g.fillRect(0, 194, S, 62);
      } else {
        g.fillStyle = cream ? '#e5d8bf' : '#e6edf4';
        g.fillRect(28, 42, 200, 152);
        drawAnimeGlass(38, 52, 180, 130, 2);
        g.fillStyle = '#ffffff';
        g.fillRect(0, 210, S, 46);
      }
    },
    true
  );

    const baseRoughnessMap = canvasTex(
    S,
    S,
    (g) => {
      // Matte stucco
      g.fillStyle = '#dadada';
      g.fillRect(0, 0, S, S);
      const paintGlassRough = (x: number, y: number, w: number, h: number, mullions: number) => {
        g.fillStyle = '#7a7a7a'; // frame
        g.fillRect(x - 6, y - 6, w + 12, h + 12);
        g.fillStyle = '#141414'; // ultra-glossy anime sky-reflecting glass
        g.fillRect(x, y, w, h);
        g.fillStyle = '#a0a0a0';
        for (let m = 1; m < mullions; m++) {
          g.fillRect(x + (w * m) / mullions - 3, y, 6, h);
        }
      };
      if (vert) paintGlassRough(72, 24, 112, 154, 2);
      else if (ribbon) paintGlassRough(16, 52, 224, 122, 4);
      else paintGlassRough(38, 52, 180, 130, 2);
    },
    false
  );

    const baseBumpMap = canvasTex(
    S,
    S,
    (g) => {
      g.fillStyle = '#c8c8c8';
      g.fillRect(0, 0, S, S);
      const recess = (x: number, y: number, w: number, h: number, mullions: number) => {
        g.fillStyle = '#707070';
        g.fillRect(x - 6, y - 6, w + 12, h + 12);
        g.fillStyle = '#282828';
        g.fillRect(x, y, w, h);
        g.fillStyle = '#f2f2f2';
        g.fillRect(x - 8, y + h + 4, w + 16, 6);
        g.fillStyle = '#b4b4b4';
        for (let m = 1; m < mullions; m++) {
          g.fillRect(x + (w * m) / mullions - 3, y, 6, h);
        }
      };
      if (vert) recess(72, 24, 112, 154, 2);
      else if (ribbon) recess(16, 52, 224, 122, 4);
      else recess(38, 52, 180, 130, 2);
      },
      false
    );
    baseMaps = { map: baseMap, roughnessMap: baseRoughnessMap, bumpMap: baseBumpMap };
    facadeBaseCache.set(baseKey, baseMaps);
  }

  const map = cloneRepeatingTex(baseMaps.map, cols, floors);
  const roughnessMap = cloneRepeatingTex(baseMaps.roughnessMap, cols, floors);
  const bumpMap = cloneRepeatingTex(baseMaps.bumpMap, cols, floors);

  const cell = 28;
  const emissiveMap = canvasTex(
    cols * cell,
    floors * cell,
    (g, w, h) => {
      g.fillStyle = '#000000';
      g.fillRect(0, 0, w, h);
      for (let y = 0; y < floors; y++) {
        for (let x = 0; x < cols; x++) {
          const r = hash2d(x + cols * 0.3, y + floors * 0.7, warm ? 31 : 73);
          let col: string | null = null;
          if (r < 0.46) {
            if (warm) col = r < 0.18 ? '#ffbe6b' : r < 0.34 ? '#ffd88a' : '#ffebbf';
            else col = r < 0.14 ? '#9ae4ff' : r < 0.30 ? '#ffe09b' : '#ffd285';
          } else if (r < 0.64) {
            col = warm ? '#5b432c' : '#304359';
          }
          if (!col) continue;
          const gx = x * cell + 4;
          const gy = y * cell + 5;
          const gw = cell - 8;
          const gh = cell - 10;
          const wg = g.createLinearGradient(gx, gy, gx, gy + gh);
          wg.addColorStop(0, col);
          wg.addColorStop(1, r < 0.46 ? '#ff9f4d' : warm ? '#382a1e' : '#1e2c3d');
          g.fillStyle = wg;
          g.fillRect(gx, gy, gw, gh);
          g.fillStyle = '#12161d';
          g.fillRect(gx + gw * 0.5 - 1, gy, 2, gh);
        }
      }
    },
    true
  );

  const out = { map, roughnessMap, bumpMap, emissiveMap };
  facadeCache.set(key, out);
  return out;
}

export function createStylizedPavingTex(): SurfacePbrSet {
  const S = 512;
  const map = canvasTex(
    S,
    S,
    (g) => {
      g.fillStyle = '#c5bfb3';
      g.fillRect(0, 0, S, S);
      const step = 64;
      for (let y = 0; y < S; y += step) {
        for (let x = 0; x < S; x += step) {
          const n = hash2d(x / step, y / step, 41);
          const shade = Math.round((n - 0.5) * 20);
          g.fillStyle = `rgb(${198 + shade}, ${191 + shade}, ${178 + shade})`;
          g.fillRect(x + 2, y + 2, step - 4, step - 4);
        }
      }
      for (let i = 0; i < 1800; i++) {
        const px = hash2d(i, 1, 61) * S;
        const py = hash2d(i, 2, 61) * S;
        g.fillStyle = i % 2 === 0 ? 'rgba(255, 250, 240, 0.14)' : 'rgba(65, 62, 56, 0.14)';
        g.fillRect(px, py, 2, 2);
      }
      g.strokeStyle = 'rgba(116, 110, 98, 0.52)';
      g.lineWidth = 2;
      for (let i = 0; i <= S; i += step) {
        g.beginPath();
        g.moveTo(i, 0);
        g.lineTo(i, S);
        g.stroke();
        g.beginPath();
        g.moveTo(0, i);
        g.lineTo(S, i);
        g.stroke();
      }
    },
    true
  );

  const roughnessMap = canvasTex(
    S,
    S,
    (g) => {
      g.fillStyle = '#dcdcdc';
      g.fillRect(0, 0, S, S);
      const step = 64;
      for (let y = 0; y < S; y += step) {
        for (let x = 0; x < S; x += step) {
          const n = hash2d(x / step, y / step, 53);
          const v = 188 + Math.round(n * 42);
          g.fillStyle = `rgb(${v},${v},${v})`;
          g.fillRect(x + 2, y + 2, step - 4, step - 4);
        }
      }
    },
    false
  );

  const bumpMap = canvasTex(
    S,
    S,
    (g) => {
      g.fillStyle = '#d4d4d4';
      g.fillRect(0, 0, S, S);
      for (let i = 0; i < 1400; i++) {
        const px = hash2d(i, 4, 61) * S;
        const py = hash2d(i, 5, 61) * S;
        g.fillStyle = i % 2 === 0 ? '#e6e6e6' : '#bebebe';
        g.fillRect(px, py, 2, 2);
      }
      g.strokeStyle = '#585858';
      g.lineWidth = 3;
      for (let i = 0; i <= S; i += 64) {
        g.beginPath();
        g.moveTo(i, 0);
        g.lineTo(i, S);
        g.stroke();
        g.beginPath();
        g.moveTo(0, i);
        g.lineTo(S, i);
        g.stroke();
      }
    },
    false
  );
  const normalMap = heightCanvasToNormalTex(bumpMap.image as HTMLCanvasElement, 1.85);

  for (const t of [map, roughnessMap, bumpMap, normalMap]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(54, 22);
  }
  return { map, roughnessMap, bumpMap, normalMap };
}

export function createStylizedRoadTex(): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
} {
  const S = 512;
  const map = canvasTex(
    S,
    S,
    (g) => {
      g.fillStyle = '#3e4652';
      g.fillRect(0, 0, S, S);
      for (let i = 0; i < 3200; i++) {
        const px = hash2d(i, 1, 88) * S;
        const py = hash2d(i, 2, 88) * S;
        const lum = i % 3 === 0 ? 'rgba(136, 146, 160, 0.16)' : 'rgba(28, 34, 42, 0.22)';
        g.fillStyle = lum;
        g.fillRect(px, py, 2.5, 2.5);
      }
    },
    true
  );
  const roughnessMap = canvasTex(
    S,
    S,
    (g) => {
      g.fillStyle = '#d4d4d4';
      g.fillRect(0, 0, S, S);
      for (let i = 0; i < 1200; i++) {
        const px = hash2d(i, 3, 88) * S;
        const py = hash2d(i, 4, 88) * S;
        g.fillStyle = i % 3 === 0 ? '#989898' : '#eaeaea';
        g.fillRect(px, py, 6, 6);
      }
    },
    false
  );
  const normalMap = heightCanvasToNormalTex(roughnessMap.image as HTMLCanvasElement, 1.35);
  for (const t of [map, roughnessMap, normalMap]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(24, 24);
  }
  return { map, roughnessMap, normalMap };
}

export function createBarkPbrSet(): { map: THREE.CanvasTexture; normalMap: THREE.DataTexture } {
  const S = 256;
  const map = canvasTex(
    S,
    S,
    (g) => {
      g.fillStyle = '#5c4635';
      g.fillRect(0, 0, S, S);
      for (let i = 0; i < 240; i++) {
        const x = hash2d(i, 1, 211) * S;
        const y = hash2d(i, 2, 211) * S;
        const w = 2 + hash2d(i, 3, 211) * 5;
        const h = 24 + hash2d(i, 4, 211) * 64;
        g.fillStyle = i % 2 === 0 ? 'rgba(42, 30, 22, 0.42)' : 'rgba(128, 108, 86, 0.28)';
        g.fillRect(x, y, w, h);
      }
    },
    true
  );
  const hCanvas = document.createElement('canvas');
  hCanvas.width = S;
  hCanvas.height = S;
  const hg = hCanvas.getContext('2d')!;
  hg.fillStyle = '#808080';
  hg.fillRect(0, 0, S, S);
  for (let i = 0; i < 240; i++) {
    const x = hash2d(i, 1, 211) * S;
    const y = hash2d(i, 2, 211) * S;
    const w = 2 + hash2d(i, 3, 211) * 5;
    const h = 24 + hash2d(i, 4, 211) * 64;
    hg.fillStyle = i % 2 === 0 ? '#404040' : '#c0c0c0';
    hg.fillRect(x, y, w, h);
  }
  const normalMap = heightCanvasToNormalTex(hCanvas, 2.2);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  return { map, normalMap };
}

export function createStylizedGrassTex(): THREE.CanvasTexture {
  const S = 512;
  const t = canvasTex(
    S,
    S,
    (g) => {
      g.fillStyle = '#5e8848';
      g.fillRect(0, 0, S, S);
      for (let i = 0; i < 160; i++) {
        const px = hash2d(i, 1, 101) * S;
        const py = hash2d(i, 2, 101) * S;
        const rad = 18 + hash2d(i, 3, 101) * 42;
        const gr = g.createRadialGradient(px, py, 2, px, py, rad);
        if (i % 3 === 0) {
          gr.addColorStop(0, 'rgba(136, 152, 84, 0.30)');
          gr.addColorStop(1, 'rgba(136, 152, 84, 0)');
        } else if (i % 3 === 1) {
          gr.addColorStop(0, 'rgba(72, 114, 58, 0.28)');
          gr.addColorStop(1, 'rgba(72, 114, 58, 0)');
        } else {
          gr.addColorStop(0, 'rgba(116, 148, 76, 0.26)');
          gr.addColorStop(1, 'rgba(116, 148, 76, 0)');
        }
        g.fillStyle = gr;
        g.beginPath();
        g.arc(px, py, rad, 0, Math.PI * 2);
        g.fill();
      }
      for (let i = 0; i < 650; i++) {
        const px = hash2d(i, 5, 101) * S;
        const py = hash2d(i, 6, 101) * S;
        g.fillStyle = i % 3 === 0 ? 'rgba(154, 174, 96, 0.32)' : 'rgba(54, 96, 48, 0.26)';
        g.fillRect(px, py, 1.5, 6);
      }
    },
    true
  );
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(16, 16);
  return t;
}

export function createStylizedPlasterTex(hex: string): THREE.CanvasTexture {
  const cached = plasterCache.get(hex);
  if (cached) return cached;
  const S = 256;
  const t = canvasTex(
    S,
    S,
    (g) => {
      g.fillStyle = hex;
      g.fillRect(0, 0, S, S);
      for (let i = 0; i < 60; i++) {
        const px = hash2d(i, 1, 7) * S;
        const py = hash2d(i, 2, 7) * S;
        const w = 18 + hash2d(i, 3, 7) * 36;
        const h = 10 + hash2d(i, 4, 7) * 20;
        g.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.09)' : 'rgba(40,60,90,0.06)';
        g.fillRect(px, py, w, h);
      }
    },
    true
  );
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  plasterCache.set(hex, t);
  return t;
}

export function createVSignTex(text: string): THREE.CanvasTexture {
  return canvasTex(128, 84 * text.length + 40, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#1264bd');
    gr.addColorStop(1, '#094387');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,255,255,0.28)';
    g.lineWidth = 4;
    g.strokeRect(4, 4, w - 8, h - 8);
    g.fillStyle = '#ffffff';
    g.font = 'bold 68px "Microsoft YaHei", "PingFang SC", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (let i = 0; i < text.length; i++) {
      g.fillText(text[i], w / 2, 62 + i * 84);
    }
  });
}

export function createRoofTextTex(text: string, color = '#e63326'): THREE.CanvasTexture {
  return canvasTex(116 * text.length + 120, 152, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = color;
    g.font = 'bold 96px "Microsoft YaHei", "PingFang SC", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2);
  });
}

export function createRoofTextSpacedTex(text: string, color = '#e63326'): THREE.CanvasTexture {
  return canvasTex(text.length * 220, 144, (g, _w, h) => {
    g.clearRect(0, 0, text.length * 220, h);
    g.fillStyle = color;
    g.font = 'bold 104px "Microsoft YaHei", "PingFang SC", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (let i = 0; i < text.length; i++) {
      g.fillText(text[i], i * 220 + 110, h / 2);
    }
  });
}

export function createLedScreenTex(): THREE.CanvasTexture {
  return canvasTex(768, 288, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#a3150b');
    gr.addColorStop(1, '#750b04');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#fff0b8';
    g.font = 'bold 66px "Microsoft YaHei", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('谨防电信诈骗', w / 2, h / 2 - 36);
    g.font = 'bold 44px "Microsoft YaHei", sans-serif';
    g.fillText('不听 不信 不转账', w / 2, h / 2 + 48);
  });
}

export function createPlaqueTex(text: string): THREE.CanvasTexture {
  return canvasTex(144, 576, (g) => {
    g.fillStyle = '#cfa03c';
    g.fillRect(0, 0, 144, 576);
    g.strokeStyle = '#7e5c1a';
    g.lineWidth = 6;
    g.strokeRect(6, 6, 132, 564);
    g.fillStyle = '#5a1e18';
    g.font = 'bold 88px "KaiTi", "STKaiti", serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (let i = 0; i < text.length; i++) {
      g.fillText(text[i], 72, 60 + i * (460 / Math.max(1, text.length - 1 || 1)));
    }
  });
}

export function createEmblemPartTex(
  img: HTMLImageElement,
  part: { x: number; y: number; w: number; h: number },
  color: string,
  size: number
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d')!;
  g.drawImage(
    img,
    part.x * img.width,
    part.y * img.height,
    part.w * img.width,
    part.h * img.height,
    0,
    0,
    size,
    size
  );
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = color;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createGlowSpriteTex(): THREE.CanvasTexture {
  return canvasTex(128, 128, (g) => {
    const grad = g.createRadialGradient(64, 64, 2, 64, 64, 62);
    grad.addColorStop(0.0, 'rgba(255, 236, 194, 0.95)');
    grad.addColorStop(0.18, 'rgba(255, 224, 168, 0.72)');
    grad.addColorStop(0.38, 'rgba(255, 208, 138, 0.40)');
    grad.addColorStop(0.60, 'rgba(255, 196, 118, 0.16)');
    grad.addColorStop(0.82, 'rgba(255, 188, 108, 0.04)');
    grad.addColorStop(1.0, 'rgba(255, 184, 100, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
  });
}

let cachedSoftLightPoolTex: THREE.CanvasTexture | null = null;
/**
 * 256x256 pixel-computed two-layer Gaussian ground light pool texture.
 * Smoothly vanishes to strictly 0 at r = 1.0 so overlapping road pools blend into
 * a continuous corridor with zero hard circular rings or banding.
 */
export function createSoftLightPoolTex(): THREE.CanvasTexture {
  if (cachedSoftLightPoolTex) return cachedSoftLightPoolTex;
  const size = 256;
  const tex = canvasTex(size, size, (g) => {
    const img = g.createImageData(size, size);
    const data = img.data;
    const half = (size - 1) * 0.5;
    for (let y = 0; y < size; y++) {
      const dy = (y - half) / half;
      for (let x = 0; x < size; x++) {
        const dx = (x - half) / half;
        const r2 = dx * dx + dy * dy;
        const idx = (y * size + x) * 4;
        if (r2 >= 1.0) {
          data[idx + 3] = 0;
          continue;
        }
        const alpha = Math.max(0, Math.min(1, Math.exp(-r2 * 4.2) * Math.pow(1.0 - r2, 1.8)));
        data[idx] = 255;
        data[idx + 1] = 255;
        data[idx + 2] = 255;
        data[idx + 3] = Math.round(alpha * 255);
      }
    }
    g.putImageData(img, 0, 0);
  });
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedSoftLightPoolTex = tex;
  return tex;
}

let cachedPrcFlagTex: THREE.CanvasTexture | null = null;

/**
 * Generates an official-proportion (30x20 grid, 3:2) PRC Five-Star Red Flag (中华人民共和国国旗).
 */
export function createPrcFlagTex(): THREE.CanvasTexture {
  if (cachedPrcFlagTex) return cachedPrcFlagTex;
  const W = 720;
  const H = 480;
  const cell = W / 30;
  const tex = canvasTex(
    W,
    H,
    (g) => {
      g.fillStyle = '#de2910';
      g.fillRect(0, 0, W, H);

      const drawStar = (cx: number, cy: number, outerR: number, angleRad: number) => {
        const innerR = outerR * (Math.sin(Math.PI / 10) / Math.sin((3 * Math.PI) / 10));
        g.save();
        g.translate(cx, cy);
        g.rotate(angleRad);
        g.beginPath();
        for (let i = 0; i < 10; i++) {
          const r = i % 2 === 0 ? outerR : innerR;
          const a = (i * Math.PI) / 5;
          const x = Math.cos(a) * r;
          const y = Math.sin(a) * r;
          if (i === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
        g.closePath();
        g.fillStyle = '#ffde00';
        g.fill();
        g.restore();
      };

      const bigX = 5 * cell;
      const bigY = 5 * cell;
      drawStar(bigX, bigY, 3 * cell, -Math.PI / 2);

      const smallCenters: Array<[number, number]> = [
        [10, 2],
        [12, 4],
        [12, 7],
        [10, 9],
      ];
      for (const [gx, gy] of smallCenters) {
        const sx = gx * cell;
        const sy = gy * cell;
        drawStar(sx, sy, cell, Math.atan2(bigY - sy, bigX - sx));
      }
    },
    true
  );
  tex.anisotropy = 4;
  cachedPrcFlagTex = tex;
  return tex;
}

let cachedMarbleTex: THREE.CanvasTexture | null = null;

/**
 * Generates a subtle veined light-grey/ivory polished marble texture for monumental gate caps & parapets.
 */
export function createMarbleTex(baseHex = '#edeae4', veinColor = 'rgba(126, 134, 146, 0.28)'): THREE.CanvasTexture {
  if (cachedMarbleTex) return cachedMarbleTex;
  const S = 256;
  const tex = canvasTex(
    S,
    S,
    (g) => {
      g.fillStyle = baseHex;
      g.fillRect(0, 0, S, S);

      // Soft warm/cool mineral clouds
      for (let i = 0; i < 18; i++) {
        const cx = hash2d(i, 1, 31) * S;
        const cy = hash2d(i, 2, 31) * S;
        const r = 28 + hash2d(i, 3, 31) * 44;
        const grad = g.createRadialGradient(cx, cy, 4, cx, cy, r);
        grad.addColorStop(0, i % 2 === 0 ? 'rgba(255, 253, 248, 0.34)' : 'rgba(182, 188, 198, 0.22)');
        grad.addColorStop(1, 'rgba(235, 232, 226, 0)');
        g.fillStyle = grad;
        g.fillRect(0, 0, S, S);
      }

      // Organic diagonal marble veins (wrapped subtly across tile edges)
      for (let v = 0; v < 7; v++) {
        let y0 = hash2d(v, 5, 43) * S;
        for (const shiftY of [-S, 0, S]) {
          g.beginPath();
          g.moveTo(0, y0 + shiftY);
          const steps = 8;
          for (let s = 1; s <= steps; s++) {
            const px = (s / steps) * S;
            const py =
              y0 +
              shiftY +
              s * 14 +
              (hash2d(v, s + 10, 43) - 0.5) * 26 +
              Math.sin(s * 0.9 + v) * 8;
            g.lineTo(px, py);
          }
          g.strokeStyle = 'rgba(255, 255, 255, 0.38)';
          g.lineWidth = 2.4;
          g.stroke();
          g.strokeStyle = veinColor;
          g.lineWidth = 0.8 + hash2d(v, 9, 43) * 0.9;
          g.stroke();
        }
        y0 += 0;
      }

      // Fine ashlar marble slab joints
      g.strokeStyle = 'rgba(155, 160, 168, 0.22)';
      g.lineWidth = 1;
      for (let i = 1; i < 4; i++) {
        const p = (i * S) / 4;
        g.beginPath();
        g.moveTo(p, 0);
        g.lineTo(p, S);
        g.stroke();
        g.beginPath();
        g.moveTo(0, p);
        g.lineTo(S, p);
        g.stroke();
      }
    },
    true
  );
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  cachedMarbleTex = tex;
  return tex;
}

let cachedLeafCardTex: THREE.CanvasTexture | null = null;
let cachedPoplarSprayTex: THREE.CanvasTexture | null = null;

/**
 * Procedural branching botanical leaf-card cluster (alphaTest cutout, zero external assets).
 */
export function createLeafCardTex(): THREE.CanvasTexture {
  if (cachedLeafCardTex) return cachedLeafCardTex;
  const S = 256;
  const tex = canvasTex(S, S, (g) => {
    g.clearRect(0, 0, S, S);
    // Subtle dark inner twig stems
    g.strokeStyle = '#3f3528';
    g.lineWidth = 4;
    g.lineCap = 'round';
    for (const [x0, y0, x1, y1] of [
      [128, 240, 128, 70],
      [128, 175, 64, 118],
      [128, 160, 192, 108],
      [128, 118, 86, 62],
      [128, 112, 176, 56],
    ]) {
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1, y1);
      g.stroke();
    }

    // 48 overlapping organic leaves with bright sun-tip highlights & deeper center foliage
    for (let i = 0; i < 48; i++) {
      const ang = hash2d(i, 1, 71) * Math.PI * 2;
      const rad = 14 + Math.pow(hash2d(i, 2, 71), 0.72) * 86;
      const cx = 128 + Math.cos(ang) * rad;
      const cy = 124 + Math.sin(ang) * rad * 0.92;
      const rot = ang + (hash2d(i, 3, 71) - 0.5) * 0.9;
      const rx = 18 + hash2d(i, 4, 71) * 14;
      const ry = 9 + hash2d(i, 5, 71) * 7;
      const shade = 205 + Math.floor(hash2d(i, 6, 71) * 50);
      const warm = 202 + Math.floor(hash2d(i, 7, 71) * 48);
      const deep = 182 + Math.floor(hash2d(i, 8, 71) * 44);
      g.save();
      g.translate(cx, cy);
      g.rotate(rot);
      g.fillStyle = `rgb(${warm}, ${shade}, ${deep})`;
      g.beginPath();
      g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      g.fill();
      // Crisp leaf mid-rib vein
      g.strokeStyle = 'rgba(255,255,240,0.28)';
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(-rx * 0.75, 0);
      g.lineTo(rx * 0.75, 0);
      g.stroke();
      g.restore();
    }
  });
  tex.anisotropy = 4;
  cachedLeafCardTex = tex;
  return tex;
}

/**
 * Procedural vertical Xinjiang Lombardy/White Poplar leaf spray card for windbreaks & parks.
 */
export function createPoplarSprayTex(): THREE.CanvasTexture {
  if (cachedPoplarSprayTex) return cachedPoplarSprayTex;
  const W = 192;
  const H = 384;
  const tex = canvasTex(W, H, (g) => {
    g.clearRect(0, 0, W, H);
    g.strokeStyle = '#5a5244';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(W / 2, H - 10);
    g.lineTo(W / 2, 24);
    g.stroke();

    for (let i = 0; i < 64; i++) {
      const t = i / 63; // 0 bottom .. 1 top
      const envelope = Math.sin(Math.pow(t, 0.7) * Math.PI) * 0.92 + 0.14;
      const spreadX = (hash2d(i, 1, 89) - 0.5) * 116 * envelope;
      const cy = H - 28 - t * (H - 52) + (hash2d(i, 2, 89) - 0.5) * 16;
      const cx = W / 2 + spreadX;
      const rot = (hash2d(i, 3, 89) - 0.5) * 1.4 - Math.PI * 0.35;
      const rx = 14 + hash2d(i, 4, 89) * 12;
      const ry = 8 + hash2d(i, 5, 89) * 6;
      const v = 195 + Math.floor(hash2d(i, 6, 89) * 58);
      g.save();
      g.translate(cx, cy);
      g.rotate(rot);
      g.fillStyle = `rgb(${v}, ${Math.min(255, v + 8)}, ${Math.max(150, v - 22)})`;
      g.beginPath();
      g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
  });
  tex.anisotropy = 4;
  cachedPoplarSprayTex = tex;
  return tex;
}

let cachedTurfTex: THREE.CanvasTexture | null = null;
/** Photorealistic seamless mowed football pitch turf with alternating stripe bands & fine blade grain. */
export function createRealisticTurfTex(): THREE.CanvasTexture {
  if (cachedTurfTex) return cachedTurfTex;
  const tex = canvasTex(512, 512, (g, w, h) => {
    const stripes = 8;
    const sw = w / stripes;
    for (let i = 0; i < stripes; i++) {
      g.fillStyle = i % 2 === 0 ? '#3f8336' : '#4a953d';
      g.fillRect(i * sw, 0, sw + 1, h);
    }
    let s = 9001;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 0x100000000;
    };
    for (let i = 0; i < 18000; i++) {
      const x = rnd() * w;
      const y = rnd() * h;
      const len = 2 + rnd() * 5;
      const bright = rnd();
      g.fillStyle =
        bright < 0.34
          ? 'rgba(34, 74, 28, 0.28)'
          : bright < 0.68
            ? 'rgba(98, 162, 68, 0.24)'
            : 'rgba(134, 188, 92, 0.16)';
      g.fillRect(x, y, 1.3, len);
    }
    // Subtle organic wear patches
    for (let i = 0; i < 42; i++) {
      const px = rnd() * w;
      const py = rnd() * h;
      const r = 10 + rnd() * 26;
      const grad = g.createRadialGradient(px, py, 2, px, py, r);
      grad.addColorStop(0, rnd() < 0.5 ? 'rgba(116, 128, 66, 0.12)' : 'rgba(28, 62, 24, 0.12)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad;
      g.fillRect(px - r, py - r, r * 2, r * 2);
    }
  });
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  cachedTurfTex = tex;
  return tex;
}

let cachedTrackTex: THREE.CanvasTexture | null = null;
/** Speckled synthetic tartan rubber running track texture (terracotta red granules + subtle wear). */
export function createRubberTrackTex(): THREE.CanvasTexture {
  if (cachedTrackTex) return cachedTrackTex;
  const tex = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#aa4538';
    g.fillRect(0, 0, w, h);
    let s = 4242;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 0x100000000;
    };
    for (let i = 0; i < 24000; i++) {
      const x = rnd() * w;
      const y = rnd() * h;
      const v = rnd();
      g.fillStyle =
        v < 0.35
          ? 'rgba(72, 22, 18, 0.28)'
          : v < 0.72
            ? 'rgba(196, 86, 66, 0.24)'
            : 'rgba(222, 146, 118, 0.16)';
      g.fillRect(x, y, 2.0, 2.0);
    }
  });
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  cachedTrackTex = tex;
  return tex;
}

let cachedHotanTex: THREE.CanvasTexture | null = null;
/** Seamlessly toroidal warm Hotan oasis terrain texture (zero aerial grid tiling!). */
export function createHotanTerrainTex(): THREE.CanvasTexture {
  if (cachedHotanTex) return cachedHotanTex;
  const tex = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#c6b18f';
    g.fillRect(0, 0, w, h);
    let s = 7777;
    const rnd = () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 0x100000000;
    };
    // Soft low-contrast wrapped patches (painted at 9 toroidal offsets so edges NEVER seam!)
    for (let i = 0; i < 64; i++) {
      const px = rnd() * w;
      const py = rnd() * h;
      const r = 36 + rnd() * 72;
      const t = rnd();
      const col =
        t < 0.38
          ? 'rgba(138, 146, 102, 0.16)'
          : t < 0.72
            ? 'rgba(182, 158, 122, 0.18)'
            : 'rgba(156, 136, 108, 0.14)';
      for (const ox of [-w, 0, w]) {
        for (const oy of [-h, 0, h]) {
          const cx = px + ox;
          const cy = py + oy;
          if (cx + r < 0 || cx - r > w || cy + r < 0 || cy - r > h) continue;
          const grad = g.createRadialGradient(cx, cy, 4, cx, cy, r);
          grad.addColorStop(0, col);
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          g.fillStyle = grad;
          g.fillRect(cx - r, cy - r, r * 2, r * 2);
        }
      }
    }
    // Fine organic gravel & dry scrub grain
    for (let i = 0; i < 12000; i++) {
      const x = rnd() * w;
      const y = rnd() * h;
      const v = rnd();
      g.fillStyle =
        v < 0.36
          ? 'rgba(104, 92, 70, 0.13)'
          : v < 0.70
            ? 'rgba(222, 206, 178, 0.14)'
            : 'rgba(116, 132, 82, 0.12)';
      g.fillRect(x, y, 1.8, 1.8);
    }
  });
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(18, 18);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  cachedHotanTex = tex;
  return tex;
}
