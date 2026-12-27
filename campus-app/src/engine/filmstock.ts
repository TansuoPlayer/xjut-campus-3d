import * as THREE from 'three';

/**
 * Lightweight linear-HDR optical filmstock pipeline adapted from mediastorm-campus (MIT):
 * - Single MSAA HalfFloat scene render with DepthTexture (NO extra geometry pass for AO!)
 * - 1/2-res depth-only 12-tap Vogel spiral Contact AO + bilateral depth-aware 3x3 upsample
 * - 1/4-res luminance-thresholded separable Gaussian optical bloom
 * - Develop pass combining HDR + Contact AO + Bloom + optional dusk sun halo + NeutralToneMapping + IGN dither
 */
const FULLSCREEN_VERT = `
  varying vec2 vTex;
  void main() {
    vTex = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const DEPTH_RECONSTRUCT = `
  uniform sampler2D sceneDepth;
  uniform vec4 cameraTerms;
  uniform vec2 centreShift;
  uniform vec2 invSize;
  float linearZ(vec2 p) {
    float d = textureLod(sceneDepth, p, 0.0).r;
    return 1.0 / mix(cameraTerms.x, cameraTerms.y, d);
  }
  vec3 atDepth(vec2 p, float z) {
    return vec3((p * 2.0 - 1.0 + centreShift) * cameraTerms.zw, -1.0) * z;
  }
`;

const CONTACT_AO_FRAG =
  DEPTH_RECONSTRUCT +
  `
  uniform float uAoHigh;
  varying vec2 vTex;
  vec3 stepVector(vec2 p, vec3 center, vec2 d) {
    float a = linearZ(p + d);
    float b = linearZ(p - d);
    return abs(a + center.z) < abs(b + center.z) ? atDepth(p + d, a) - center : center - atDepth(p - d, b);
  }
  void main() {
    vec2 p = (floor(vTex / invSize) + 0.5) * invSize;
    float z = linearZ(p);
    if (z > 240.0) {
      gl_FragColor = vec4(0.0, min(512.0, z), 0.0, 1.0);
      return;
    }
    vec3 center = atDepth(p, z);
    vec3 ax = stepVector(p, center, vec2(invSize.x, 0.0));
    vec3 ay = stepVector(p, center, vec2(0.0, invSize.y));
    vec3 n = cross(ax, ay);
    n *= inversesqrt(max(1e-22, dot(n, n)));
    float mPerPx = z * 2.0 * cameraTerms.w * invSize.y;
    float radius = clamp(0.32 + z * 0.036, 0.28, 2.8);
    float pixels = min(48.0, radius / max(1e-5, mPerPx));
    float spiral = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float turn = 6.2831853 * spiral;
    vec2 dir = vec2(cos(turn), sin(turn));
    const mat2 disk = mat2(-0.7373689, 0.6754903, -0.6754903, -0.7373689);
    float maxSteps = uAoHigh > 0.5 ? 10.0 : 6.0;
    float occ = 0.0;
    for (int i = 0; i < 10; i++) {
      if (float(i) >= maxSteps) break;
      float t = (float(i) + 0.54) / maxSteps;
      vec2 d = round(dir * (1.0 + pixels * t * (0.51 + 0.49 * t))) * invSize;
      vec2 q = clamp(p + d, invSize * 0.5, 1.0 - invSize * 0.5);
      vec3 delta = atDepth(q, linearZ(q)) - center;
      float dist2 = max(dot(delta, delta), 1e-9);
      float taper = max(0.0, 1.0 - dist2 / (radius * radius));
      float cosine = dot(delta, n) * inversesqrt(dist2);
      occ += max(0.0, cosine - 0.10) * taper * taper;
      dir = disk * dir;
    }
    float signal = clamp(occ * (3.0 / maxSteps), 0.0, 0.60);
    gl_FragColor = vec4(signal * (1.0 - smoothstep(140.0, 240.0, z)), z, 0.0, 1.0);
  }
`;

const BLOOM_PREFILTER_FRAG = `
  uniform sampler2D sceneColor;
  uniform vec2 stride;
  uniform float bloomThresh;
  varying vec2 vTex;
  vec3 sampleBright(vec2 pos) {
    vec3 rgb = texture2D(sceneColor, pos).rgb;
    float peak = dot(rgb, vec3(0.283, 0.626, 0.091));
    float w = smoothstep(bloomThresh, bloomThresh + 0.68, peak) * 0.65 + 0.35 * smoothstep(bloomThresh + 0.32, bloomThresh + 2.4, peak);
    return min(rgb, vec3(4.2)) * w;
  }
  void main() {
    vec2 t = stride;
    vec3 c = sampleBright(vTex) * 0.264;
    c += (sampleBright(vTex + t) + sampleBright(vTex - t) + sampleBright(vTex + vec2(-t.x, t.y)) + sampleBright(vTex + vec2(t.x, -t.y))) * 0.184;
    gl_FragColor = vec4(c, 1.0);
  }
`;

const BLOOM_BLUR_FRAG = `
  uniform sampler2D source;
  uniform vec2 delta;
  varying vec2 vTex;
  void main() {
    vec3 c = texture2D(source, vTex).rgb * 0.227027027;
    c += (texture2D(source, vTex + delta * 1.3846154).rgb + texture2D(source, vTex - delta * 1.3846154).rgb) * 0.316216216;
    c += (texture2D(source, vTex + delta * 3.2307692).rgb + texture2D(source, vTex - delta * 3.2307692).rgb) * 0.07027027;
    gl_FragColor = vec4(c, 1.0);
  }
`;

const DEVELOP_FRAG =
  DEPTH_RECONSTRUCT +
  `
  uniform sampler2D sceneColor;
  uniform sampler2D bloom;
  uniform sampler2D bloomWide;
  uniform sampler2D contacts;
  uniform vec2 contactPixel;
  uniform vec2 scenePixel;
  uniform vec3 uFarFogCol;
  uniform float aoStrength;
  uniform vec4 grade; // x: gain, y: bloomAmt, z: sat, w: vignette
  uniform vec2 uSunScreen;
  uniform vec3 uSunCol;
  uniform float uSunVis;
  uniform float uGolden;
  uniform float uNight;
  uniform float uEnhanced;
  uniform float uSharpen;
  varying vec2 vTex;

  float detailShadow(vec2 uv, float z) {
    if (aoStrength < 0.001 || z > 240.0) return 1.0;
    float range = 1.0 / (0.04 + 0.022 * z);
    vec2 grid = uv / contactPixel - 0.5;
    vec2 origin = (floor(grid + 0.5) + 0.5) * contactPixel;
    float sum = 0.203;
    float shadow = 0.0;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 pos = origin + vec2(float(i), float(j)) * contactPixel;
        vec2 c = textureLod(contacts, pos, 0.0).rg;
        vec2 d = (pos - uv) / contactPixel;
        float delta = (z - c.g) * range;
        float w = max(0.0, 1.0 - 0.319 * dot(d, d)) / (1.0 + delta * delta);
        sum += w;
        shadow += c.x * w;
      }
    }
    return 1.0 - aoStrength * (shadow / sum);
  }

  void main() {
    vec3 base = texture2D(sceneColor, vTex).rgb;
    float depthZ = linearZ(vTex);
    // Desktop-ultra restrained Contrast-Adaptive Sharpening (CAS) in Reinhard-compressed luma space (zero white-halo overshoot)
    if (uSharpen > 0.001 && depthZ < 2400.0) {
      vec3 cn = texture2D(sceneColor, vTex + vec2(0.0, scenePixel.y)).rgb;
      vec3 cs = texture2D(sceneColor, vTex - vec2(0.0, scenePixel.y)).rgb;
      vec3 ce = texture2D(sceneColor, vTex + vec2(scenePixel.x, 0.0)).rgb;
      vec3 cw = texture2D(sceneColor, vTex - vec2(scenePixel.x, 0.0)).rgb;
      const vec3 lw = vec3(0.2627, 0.678, 0.0593);
      float cL = dot(base, lw); cL = cL / (1.0 + cL);
      float nL = dot(cn, lw);   nL = nL / (1.0 + nL);
      float sL = dot(cs, lw);   sL = sL / (1.0 + sL);
      float eL = dot(ce, lw);   eL = eL / (1.0 + eL);
      float wL = dot(cw, lw);   wL = wL / (1.0 + wL);
      float minL = min(cL, min(min(nL, sL), min(eL, wL)));
      float maxL = max(cL, max(max(nL, sL), max(eL, wL)));
      float amp = clamp(min(minL, 1.0 - maxL) / max(maxL, 1e-4), 0.0, 1.0);
      float k = -sqrt(amp) * uSharpen * 0.16;
      float sharpL = clamp((cL + (nL + sL + eL + wL) * k) / max(1.0 + 4.0 * k, 1e-4), minL, maxL);
      base *= clamp(sharpL / max(cL, 1e-4), 0.86, 1.16);
    }
    // Zero-extra-pass depth-gated progressive far-distance softening (entire campus & near ring < 720m stay 100% razor sharp!)
    if (uEnhanced > 0.5 && depthZ > 720.0 && depthZ < 4800.0) {
      float farT = smoothstep(720.0, 2100.0, depthZ);
      float rPx = farT * 4.2;
      if (rPx > 0.25) {
        vec2 o3 = vec2(rPx * 0.707, rPx * 0.707) * scenePixel;
        vec2 o4 = vec2(rPx * 0.707, -rPx * 0.707) * scenePixel;
        vec3 acc = base * 1.4;
        float wSum = 1.4;
        vec2 taps[4];
        taps[0] = vTex + o3; taps[1] = vTex - o3;
        taps[2] = vTex + o4; taps[3] = vTex - o4;
        for (int k = 0; k < 4; k++) {
          vec2 suv = clamp(taps[k], vec2(0.002), vec2(0.998));
          float sz = linearZ(suv);
          float w = smoothstep(680.0, 780.0, sz) * (1.0 - step(4900.0, sz));
          acc += texture2D(sceneColor, suv).rgb * w;
          wSum += w;
        }
        base = acc / max(0.001, wSum);
      }
      float farLuma = dot(base, vec3(0.2627, 0.678, 0.0593));
      base = mix(base, vec3(farLuma), farT * 0.20);
      base = mix(base, uFarFogCol, farT * mix(0.22, 0.14, uNight));
    }
    vec3 hazeTight = texture2D(bloom, vTex).rgb;
    vec3 hazeWide = texture2D(bloomWide, vTex).rgb;
    vec3 haze = hazeTight * mix(0.75, 0.84, uNight) + hazeWide * mix(0.22, 0.24, uNight);
    float visible = detailShadow(vTex, depthZ);
    vec3 c = base * grade.x * visible + haze * grade.y * uEnhanced;

    // Gentle dusk sun-halo (zero dark vignette, zero wall bleed)
    if (uEnhanced > 0.5 && uSunVis > 0.004) {
      float sunDist = length((vTex - uSunScreen) * vec2(1.38, 1.0));
      float outer = exp(-sunDist * 2.1) * (0.03 + 0.14 * uGolden) * uSunVis;
      float inner = exp(-sunDist * 6.5) * (0.04 + 0.18 * uGolden) * uSunVis;
      vec3 haloCol = mix(uSunCol, vec3(1.0, 0.78, 0.44), 0.45 * uGolden);
      c += haloCol * outer + vec3(1.0, 0.93, 0.78) * inner;
    }

    float luma = dot(c, vec3(0.2627, 0.678, 0.0593));
    c = mix(vec3(luma), c, grade.z);
    c += vec3(0.0014, 0.0020, 0.0034) * exp(-luma * 4.8) * (0.4 + 0.6 * max(uGolden, uNight));
    vec2 radius = vTex - 0.5;
    c *= 1.0 - grade.w * dot(radius, radius);

    gl_FragColor = vec4(max(c, vec3(0.0)), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    // Fine static IGN dither prevents sky & gradient banding
    float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    gl_FragColor.rgb += (n - 0.5) * 0.0035;
  }
`;

export interface FilmstockPipeline {
  supported: boolean;
  resize: (w: number, h: number, samples: number) => void;
  invalidate: () => void;
  render: (params: {
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    bloom: boolean;
    aoEnabled: boolean;
    aoHigh?: boolean;
    sharpen?: number;
    enhanced: boolean;
    golden: number;
    night: number;
    sunScreen: THREE.Vector2;
    sunColor: THREE.Color;
    sunVis: number;
    fogColor?: THREE.Color;
  }) => { calls: number; triangles: number };
  dispose: () => void;
}

export function createFilmstock(renderer: THREE.WebGLRenderer): FilmstockPipeline {
  const gl = renderer.getContext();
  const isWebGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
  const hasFloatRT =
    isWebGL2 &&
    (renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float'));

  if (!hasFloatRT) {
    return {
      supported: false,
      resize: () => {},
      invalidate: () => {},
      render: ({ scene, camera }) => {
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
        return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
      },
      dispose: () => {},
    };
  }

  let maxSamples = 0;
  try {
    const counts = (gl as WebGL2RenderingContext).getInternalformatParameter(
      gl.RENDERBUFFER,
      (gl as WebGL2RenderingContext).RGBA16F,
      gl.SAMPLES
    );
    if (counts) {
      maxSamples = (Array.from(counts) as number[]).filter((n) => n > 0 && n <= 4).sort((a, b) => b - a)[0] || 0;
    }
  } catch {
    maxSamples = 0;
  }

  let curSamples = Math.min(2, maxSamples);
  let hdr = new THREE.WebGLRenderTarget(2, 2, {
    type: THREE.HalfFloatType,
    samples: curSamples,
    depthBuffer: true,
    resolveDepthBuffer: true,
  });
  hdr.depthTexture = new THREE.DepthTexture(2, 2, THREE.UnsignedIntType);

  const occlusion = new THREE.WebGLRenderTarget(2, 2, {
    type: THREE.HalfFloatType,
    format: THREE.RGFormat,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthBuffer: false,
  });
  const narrow = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, depthBuffer: false });
  const scratch = narrow.clone();
  const wide = narrow.clone();
  const scratch2 = narrow.clone();
  const wide2 = narrow.clone();

  const triGeo = new THREE.BufferGeometry();
  triGeo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const makePass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, toneMapped = false) =>
    new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader,
      uniforms,
      depthTest: false,
      depthWrite: false,
      toneMapped,
      blending: THREE.NoBlending,
    });

  const sceneColorU = { value: hdr.texture };
  const strideU = { value: new THREE.Vector2(1 / 1280, 1 / 720) };
  const threshU = { value: 0.72 };
  const deltaU = { value: new THREE.Vector2() };
  const sourceU = { value: null as THREE.Texture | null };
  const depthU = {
    sceneDepth: { value: hdr.depthTexture },
    cameraTerms: { value: new THREE.Vector4() },
    centreShift: { value: new THREE.Vector2() },
    invSize: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
  };
  const contactPixelU = { value: new THREE.Vector2(1 / 640, 1 / 360) };
  const scenePixelU = { value: new THREE.Vector2(1 / 1280, 1 / 720) };
  const farFogColU = { value: new THREE.Color(0xc4d8e8) };
  const aoStrengthU = { value: 0.72 };
  const gradeU = { value: new THREE.Vector4(1.04, 0.22, 1.0, 0.08) };
  const sunScreenU = { value: new THREE.Vector2(0.5, 0.65) };
  const sunColU = { value: new THREE.Color(0xffcc88) };
  const sunVisU = { value: 0 };
  const goldenU = { value: 0 };
  const nightU = { value: 0 };
  const enhancedU = { value: 1 };
  const aoHighU = { value: 0 };
  const sharpenU = { value: 0 };

  const matAo = makePass(CONTACT_AO_FRAG, { ...depthU, uAoHigh: aoHighU });
  const matPrefilter = makePass(BLOOM_PREFILTER_FRAG, { sceneColor: sceneColorU, stride: strideU, bloomThresh: threshU });
  const matBlur = makePass(BLOOM_BLUR_FRAG, { source: sourceU, delta: deltaU });
  const matDevelop = makePass(
    DEVELOP_FRAG,
    {
      sceneColor: sceneColorU,
      bloom: { value: wide.texture },
      bloomWide: { value: wide2.texture },
      contacts: { value: occlusion.texture },
      contactPixel: contactPixelU,
      scenePixel: scenePixelU,
      uFarFogCol: farFogColU,
      aoStrength: aoStrengthU,
      grade: gradeU,
      ...depthU,
      uSunScreen: sunScreenU,
      uSunCol: sunColU,
      uSunVis: sunVisU,
      uGolden: goldenU,
      uNight: nightU,
      uEnhanced: enhancedU,
      uSharpen: sharpenU,
    },
    true
  );

  const fsMesh = new THREE.Mesh(triGeo, matPrefilter);
  fsMesh.frustumCulled = false;

  const drawFs = (mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) => {
    fsMesh.material = mat;
    renderer.setRenderTarget(target);
    renderer.render(fsMesh, fsCam);
  };

  const rebuildHdr = (w: number, h: number, samples: number, force = false) => {
    const nextSamples = Math.min(samples, maxSamples);
    if (!force && hdr.width === w && hdr.height === h && curSamples === nextSamples) return;
    if (force || curSamples !== nextSamples) {
      hdr.dispose();
      hdr.depthTexture?.dispose();
      curSamples = nextSamples;
      hdr = new THREE.WebGLRenderTarget(w, h, {
        type: THREE.HalfFloatType,
        samples: curSamples,
        depthBuffer: true,
        resolveDepthBuffer: true,
      });
      hdr.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
      sceneColorU.value = hdr.texture;
      depthU.sceneDepth.value = hdr.depthTexture;
    } else {
      hdr.setSize(w, h);
    }
    const bw = Math.max(2, Math.ceil(w / 4));
    const bh = Math.max(2, Math.ceil(h / 4));
    narrow.setSize(bw, bh);
    scratch.setSize(bw, bh);
    wide.setSize(bw, bh);
    const bw2 = Math.max(2, Math.ceil(w / 8));
    const bh2 = Math.max(2, Math.ceil(h / 8));
    scratch2.setSize(bw2, bh2);
    wide2.setSize(bw2, bh2);
    const aw = Math.max(2, Math.ceil(w / 2));
    const ah = Math.max(2, Math.ceil(h / 2));
    occlusion.setSize(aw, ah);
    strideU.value.set(1.2 / w, 1.2 / h);
    depthU.invSize.value.set(1 / w, 1 / h);
    scenePixelU.value.set(1 / w, 1 / h);
    contactPixelU.value.set(1 / aw, 1 / ah);
  };

  const sizeTmp = new THREE.Vector2();

  return {
    supported: true,
    resize: (w, h, samples) => {
      if (w >= 2 && h >= 2) rebuildHdr(w, h, samples);
    },
    invalidate: () => {
      rebuildHdr(Math.max(2, hdr.width), Math.max(2, hdr.height), curSamples, true);
    },
    render: ({ scene, camera, bloom, aoEnabled, aoHigh = false, sharpen = 0, enhanced, golden, night, sunScreen, sunColor, sunVis, fogColor }) => {
      renderer.getDrawingBufferSize(sizeTmp);
      const w = Math.max(2, Math.floor(sizeTmp.x));
      const h = Math.max(2, Math.floor(sizeTmp.y));
      if (hdr.width !== w || hdr.height !== h) {
        rebuildHdr(w, h, curSamples);
      }

      renderer.setRenderTarget(hdr);
      renderer.render(scene, camera);
      const calls = renderer.info.render.calls;
      const triangles = renderer.info.render.triangles;

      depthU.centreShift.value.set(camera.projectionMatrix.elements[8], camera.projectionMatrix.elements[9]);
      depthU.cameraTerms.value.set(
        1 / camera.near,
        1 / camera.far,
        1 / camera.projectionMatrix.elements[0],
        1 / camera.projectionMatrix.elements[5]
      );

      if (aoEnabled) {
        aoHighU.value = aoHigh ? 1.0 : 0.0;
        aoStrengthU.value = 0.64;
        drawFs(matAo, occlusion);
      } else {
        aoStrengthU.value = 0;
      }

      if (bloom && enhanced) {
        const mood = Math.max(golden * 0.85, night);
        threshU.value = THREE.MathUtils.lerp(0.95, 0.78, mood);
        drawFs(matPrefilter, narrow);
        const s = Math.max(0.75, h / 1020);
        sourceU.value = narrow.texture;
        deltaU.value.set((1.42 * s) / narrow.width, 0);
        drawFs(matBlur, scratch);
        sourceU.value = scratch.texture;
        deltaU.value.set(0, (1.42 * s) / narrow.height);
        drawFs(matBlur, wide);
        // Tightened secondary 1/8-res veil keeps night lamps & lit windows crisp instead of hazy fog blobs
        sourceU.value = wide.texture;
        deltaU.value.set((1.45 * s) / wide2.width, 0);
        drawFs(matBlur, scratch2);
        sourceU.value = scratch2.texture;
        deltaU.value.set(0, (1.45 * s) / wide2.height);
        drawFs(matBlur, wide2);
        gradeU.value.set(
          THREE.MathUtils.lerp(1.03, 1.07, mood),
          THREE.MathUtils.lerp(0.14, 0.26, mood),
          THREE.MathUtils.lerp(1.06, 1.08, mood),
          0.07 + 0.05 * golden
        );
      } else {
        gradeU.value.set(1.02, 0.0, 1.0, 0.0);
      }

      sunScreenU.value.copy(sunScreen);
      sunColU.value.copy(sunColor);
      sunVisU.value = sunVis;
      goldenU.value = golden;
      nightU.value = night;
      enhancedU.value = enhanced ? 1.0 : 0.0;
      sharpenU.value = sharpen;
      if (fogColor) farFogColU.value.copy(fogColor);

      drawFs(matDevelop, null);
      return { calls, triangles };
    },
    dispose: () => {
      hdr.depthTexture?.dispose();
      hdr.dispose();
      occlusion.dispose();
      narrow.dispose();
      scratch.dispose();
      wide.dispose();
      scratch2.dispose();
      wide2.dispose();
      triGeo.dispose();
      matAo.dispose();
      matPrefilter.dispose();
      matBlur.dispose();
      matDevelop.dispose();
    },
  };
}
