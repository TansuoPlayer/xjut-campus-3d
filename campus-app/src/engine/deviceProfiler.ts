import type { DeviceProfile, QualityConfig, QualityTier } from '../world/types';

export const QUALITY_PRESETS: Record<QualityTier, QualityConfig> = {
  ultra: {
    tier: 'ultra',
    label: '影视',
    maxDpr: 1.5,
    maxRenderWidth: 2048,
    shadows: true,
    shadowMapSize: 4096,
    bloom: true,
    cinematicPost: true,
    envIntensity: 0.74,
    msaaSamples: 2,
    planarWaterReflector: true,
    reflectorSize: 320,
    reflectorFrameSkip: 3,
    heroLimit: 18,
    foliageScale: 1.0,
    crowdScale: 1.0,
    anisotropy: 8,
    particles: true,
    cloudCount: 38,
    splatBudget: 5_600_000,
  },
  high: {
    tier: 'high',
    label: '高画质',
    maxDpr: 1.5,
    maxRenderWidth: 1920,
    shadows: true,
    shadowMapSize: 2048,
    bloom: true,
    cinematicPost: true,
    envIntensity: 0.70,
    msaaSamples: 2,
    planarWaterReflector: true,
    reflectorSize: 384,
    reflectorFrameSkip: 3,
    heroLimit: 12,
    foliageScale: 0.9,
    crowdScale: 0.85,
    anisotropy: 8,
    particles: true,
    cloudCount: 30,
    splatBudget: 3_000_000,
  },
  medium: {
    tier: 'medium',
    label: '均衡',
    maxDpr: 1.35,
    maxRenderWidth: 1600,
    shadows: true,
    shadowMapSize: 2048,
    bloom: false,
    cinematicPost: false,
    envIntensity: 0.68,
    msaaSamples: 2,
    planarWaterReflector: false,
    reflectorSize: 0,
    reflectorFrameSkip: 0,
    heroLimit: 6,
    foliageScale: 0.75,
    crowdScale: 0.70,
    anisotropy: 8,
    particles: true,
    cloudCount: 18,
    splatBudget: 1_500_000,
  },
  low: {
    tier: 'low',
    label: '省电',
    maxDpr: 1.0,
    maxRenderWidth: 1280,
    shadows: false,
    shadowMapSize: 0,
    bloom: false,
    cinematicPost: false,
    envIntensity: 0.60,
    msaaSamples: 0,
    planarWaterReflector: false,
    reflectorSize: 0,
    reflectorFrameSkip: 0,
    heroLimit: 0,
    foliageScale: 0.45,
    crowdScale: 0.25,
    anisotropy: 2,
    particles: false,
    cloudCount: 5,
    splatBudget: 0,
  },
};

export function getQualityConfig(tier: QualityTier, isMobile = false): QualityConfig {
  const base = { ...QUALITY_PRESETS[tier] };
  if (tier === 'high' && isMobile) {
    // Mobile High guardrails: keep planar water reflector compact & staggered
    base.reflectorSize = 256;
    base.reflectorFrameSkip = 3;
  }
  if (tier === 'ultra') {
    if (!isMobile) {
      // Unlocked Desktop Ultra: 2.5K sweet-spot cap (2560px / ~3.69M px) + 2.0 DPR + 4x MSAA + 16x anisotropy + full-rate reflections
      base.maxDpr = 2.0;
      base.maxRenderWidth = 2560;
      base.msaaSamples = 4;
      base.anisotropy = 16;
      base.shadowMapSize = 4096;
      base.reflectorSize = 768;
      base.reflectorFrameSkip = 1;
    } else {
      // Mobile Ultra guardrails: keep VRAM & thermal budget safe on iOS/Android
      base.maxDpr = 1.5;
      base.maxRenderWidth = 2048;
      base.msaaSamples = 2;
      base.anisotropy = 8;
      base.shadowMapSize = 2048;
      base.reflectorSize = 320;
      base.reflectorFrameSkip = 3;
    }
  }
  return base;
}

function probeGpu(existingGl?: WebGLRenderingContext | WebGL2RenderingContext | null): {
  gpuName: string;
  webgl2: boolean;
} {
  let gl: WebGLRenderingContext | WebGL2RenderingContext | null = existingGl ?? null;
  let tempCanvas: HTMLCanvasElement | null = null;
  if (!gl) {
    tempCanvas = document.createElement('canvas');
    gl =
      (tempCanvas.getContext('webgl2', { powerPreference: 'high-performance' }) as WebGL2RenderingContext | null) ||
      (tempCanvas.getContext('webgl', { powerPreference: 'high-performance' }) as WebGLRenderingContext | null);
  }
  if (!gl) {
    return { gpuName: 'NoWebGL', webgl2: false };
  }
  const webgl2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
  let gpuName = 'Unknown GPU';
  try {
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      const r = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
      if (typeof r === 'string' && r.trim()) gpuName = r.trim();
    } else {
      const r = gl.getParameter(gl.RENDERER);
      if (typeof r === 'string' && r.trim()) gpuName = r.trim();
    }
  } catch {
    // Some mobile WebViews mask renderer info.
  }
  if (tempCanvas) {
    try {
      const lose = gl.getExtension('WEBGL_lose_context');
      lose?.loseContext();
    } catch {
      // Ignore cleanup failure
    }
  }
  return { gpuName, webgl2 };
}

export function detectDeviceProfile(existingGl?: WebGLRenderingContext | WebGL2RenderingContext | null): DeviceProfile {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isWeChat = /MicroMessenger/i.test(ua);
  const isIOS = /iPhone|iPad|iPod/i.test(ua);
  const isAndroid = /Android/i.test(ua);
  const isCoarse = typeof matchMedia === 'function' ? matchMedia('(pointer: coarse)').matches : false;
  const isTouch = isCoarse || (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0);
  const isMobile = isIOS || isAndroid || /Mobile|Tablet/i.test(ua) || (isCoarse && window.innerWidth <= 1024);

  const hardwareConcurrency = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
  const navMem = typeof navigator !== 'undefined' ? (navigator as unknown as { deviceMemory?: number }).deviceMemory : undefined;
  const deviceMemory = typeof navMem === 'number' ? navMem : 0;

  const { gpuName, webgl2 } = probeGpu(existingGl);

  let tier: QualityTier = 'high';
  let reasonLabel = '默认均衡高画质';

  const isSoftware = /swiftshader|llvmpipe|software|microsoft basic render/i.test(gpuName);
  const isDiscreteDesktop =
    /nvidia|geforce|\brtx\b|\bgtx\b|radeon\s+rx|radeon\s+pro|\barc\b|apple\s+m\d+\s+(pro|max|ultra)/i.test(gpuName);
  const isStrongIntegrated = /iris|uhd|radeon\(tm\)|vega|apple\s+m\d+|apple\s+gpu/i.test(gpuName);

  const isIPad = /iPad/i.test(ua) || (isIOS && Math.min(window.innerWidth, window.innerHeight) >= 700);
  const isHighEndTablet = isIPad || (isMobile && deviceMemory >= 8 && Math.min(window.innerWidth, window.innerHeight) >= 600);

  if (!webgl2 || isSoftware || (isMobile && deviceMemory > 0 && deviceMemory <= 2)) {
    tier = 'low';
    reasonLabel = isSoftware ? '软件渲染保护' : '低内存移动设备';
  } else if (isWeChat) {
    tier = 'medium';
    reasonLabel = '微信浏览器流畅适配';
  } else if (isHighEndTablet) {
    tier = 'high';
    reasonLabel = '高算力平板 · 护栏高画质';
  } else if (isMobile) {
    tier = 'medium';
    reasonLabel = '移动设备均衡适配';
  } else if (isDiscreteDesktop) {
    tier = 'ultra';
    reasonLabel = '桌面独立显卡 · 影视级';
  } else if (isStrongIntegrated || hardwareConcurrency >= 6) {
    tier = 'high';
    reasonLabel = '高性能集成显卡';
  } else {
    tier = 'medium';
    reasonLabel = '轻量均衡模式';
  }

  return {
    tier,
    config: getQualityConfig(tier, isMobile),
    gpuName,
    isMobile,
    isWeChat,
    isIOS,
    isAndroid,
    isTouch,
    webgl2,
    hardwareConcurrency,
    deviceMemory,
    reasonLabel,
  };
}
