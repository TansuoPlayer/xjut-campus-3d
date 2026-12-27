/**
 * Native zero-dependency Liquid Glass engine (Apple iOS 26 / visionOS spatial glass):
 * 1. Pre-baked SDF rounded-rect IOR displacement map -> single hidden <svg aria-hidden="true">
 * 2. Strict Chromium + fine-pointer gating (data-glass-refract="true") to prevent Safari/Firefox @supports false positives
 * 3. Quality-tier integration (data-glass-tier="full | frosted | lite") + prefers-reduced-motion / prefers-reduced-transparency
 * 4. Single rAF-throttled pointermove specular listener that auto-pauses during 3D Pointer Lock / camera drag
 */

import type { QualityTier } from '../world/types';

export type GlassTier = 'full' | 'frosted' | 'lite';

interface Vec2 {
  x: number;
  y: number;
}

function smoothStep(a: number, b: number, t: number): number {
  const c = Math.max(0, Math.min(1, (t - a) / (b - a)));
  return c * c * (3 - 2 * c);
}

function roundedRectSDF(x: number, y: number, width: number, height: number, radius: number): number {
  const qx = Math.abs(x) - width + radius;
  const qy = Math.abs(y) - height + radius;
  return Math.min(Math.max(qx, qy), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - radius;
}

function liquidGlassDisplacementFragment(uv: Vec2): Vec2 {
  const ix = uv.x - 0.5;
  const iy = uv.y - 0.5;
  const distToEdge = roundedRectSDF(ix, iy, 0.3, 0.2, 0.6);
  const displacement = smoothStep(0.8, 0, distToEdge - 0.15);
  const scaled = smoothStep(0, 1, displacement);
  return { x: ix * scaled + 0.5, y: iy * scaled + 0.5 };
}

function generateDisplacementDataUrl(width: number, height: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  let maxScale = 1;
  const raw = new Float32Array(width * height * 2);
  let ptr = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const uv = { x: x / width, y: y / height };
      const pos = liquidGlassDisplacementFragment(uv);
      const dx = pos.x * width - x;
      const dy = pos.y * height - y;
      maxScale = Math.max(maxScale, Math.abs(dx), Math.abs(dy));
      raw[ptr++] = dx;
      raw[ptr++] = dy;
    }
  }

  const imageData = ctx.createImageData(width, height);
  const data = imageData.data;
  ptr = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = raw[ptr++];
      const dy = raw[ptr++];
      const edgeDist = Math.min(x, y, width - x - 1, height - y - 1);
      const edgeFactor = Math.min(1, edgeDist / 2);
      const r = (dx * edgeFactor) / maxScale + 0.5;
      const g = (dy * edgeFactor) / maxScale + 0.5;
      const pi = (y * width + x) * 4;
      data[pi] = Math.max(0, Math.min(255, r * 255));
      data[pi + 1] = Math.max(0, Math.min(255, g * 255));
      data[pi + 2] = Math.max(0, Math.min(255, g * 255));
      data[pi + 3] = 255;
    }
  }
  ctx.putImageData(imageData, 0, 0);
  const url = canvas.toDataURL();
  canvas.remove();
  return url;
}

function buildFilterXml(id: string, dataUrl: string, displacementScale: number, aberration: number): string {
  const greenScale = displacementScale * (1 - aberration * 0.045);
  const blueScale = displacementScale * (1 - aberration * 0.09);
  const stdDev = Math.max(0.12, 0.42 - aberration * 0.08).toFixed(2);
  return `
    <filter id="${id}" x="-15%" y="-15%" width="130%" height="130%" color-interpolation-filters="sRGB">
      <feImage x="0" y="0" width="100%" height="100%" result="DISPLACEMENT_MAP" href="${dataUrl}" preserveAspectRatio="none" />
      <feColorMatrix in="DISPLACEMENT_MAP" type="matrix"
        values="0.3 0.3 0.3 0 0  0.3 0.3 0.3 0 0  0.3 0.3 0.3 0 0  0 0 0 1 0"
        result="EDGE_INTENSITY" />
      <feComponentTransfer in="EDGE_INTENSITY" result="EDGE_MASK">
        <feFuncA type="discrete" tableValues="0 ${(aberration * 0.045).toFixed(3)} 1" />
      </feComponentTransfer>
      <feOffset in="SourceGraphic" dx="0" dy="0" result="CENTER_ORIGINAL" />
      <feDisplacementMap in="SourceGraphic" in2="DISPLACEMENT_MAP" scale="${displacementScale}" xChannelSelector="R" yChannelSelector="B" result="RED_DISPLACED" />
      <feColorMatrix in="RED_DISPLACED" type="matrix"
        values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="RED_CHANNEL" />
      <feDisplacementMap in="SourceGraphic" in2="DISPLACEMENT_MAP" scale="${greenScale.toFixed(2)}" xChannelSelector="R" yChannelSelector="B" result="GREEN_DISPLACED" />
      <feColorMatrix in="GREEN_DISPLACED" type="matrix"
        values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="GREEN_CHANNEL" />
      <feDisplacementMap in="SourceGraphic" in2="DISPLACEMENT_MAP" scale="${blueScale.toFixed(2)}" xChannelSelector="R" yChannelSelector="B" result="BLUE_DISPLACED" />
      <feColorMatrix in="BLUE_DISPLACED" type="matrix"
        values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="BLUE_CHANNEL" />
      <feBlend in="GREEN_CHANNEL" in2="BLUE_CHANNEL" mode="screen" result="GB_COMBINED" />
      <feBlend in="RED_CHANNEL" in2="GB_COMBINED" mode="screen" result="RGB_COMBINED" />
      <feGaussianBlur in="RGB_COMBINED" stdDeviation="${stdDev}" result="ABERRATED_BLURRED" />
      <feComposite in="ABERRATED_BLURRED" in2="EDGE_MASK" operator="in" result="EDGE_ABERRATION" />
      <feComponentTransfer in="EDGE_MASK" result="INVERTED_MASK">
        <feFuncA type="table" tableValues="1 0" />
      </feComponentTransfer>
      <feComposite in="CENTER_ORIGINAL" in2="INVERTED_MASK" operator="in" result="CENTER_CLEAN" />
      <feComposite in="EDGE_ABERRATION" in2="CENTER_CLEAN" operator="over" />
    </filter>
  `;
}

function prefersReducedTransparency(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-transparency: reduce)').matches;
}

function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Strictly detects Desktop Chromium + fine pointer so Safari/Firefox never hit
 * `@supports (backdrop-filter: url(#...))` false-positive filter drops.
 */
function isDesktopChromiumRefractCapable(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (prefersReducedTransparency()) return false;
  const hasFinePointer =
    typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches;
  if (!hasFinePointer) return false;

  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod|Mobile|Firefox|FxiOS|CriOS|EdgiOS/i.test(ua)) return false;

  const uaData = (navigator as unknown as { userAgentData?: { brands?: Array<{ brand: string }>; mobile?: boolean } })
    .userAgentData;
  if (uaData) {
    if (uaData.mobile) return false;
    if (Array.isArray(uaData.brands) && uaData.brands.length > 0) {
      return uaData.brands.some((b) => /Chromium|Google Chrome|Microsoft Edge/i.test(b.brand));
    }
  }
  return /(Chrome|Chromium|Edg)\/\d+/i.test(ua) && !/OPR\/|Firefox\//i.test(ua);
}

let initialized = false;
let refractCapable = false;
let currentGlassTier: GlassTier = 'frosted';

function ensureSvgFilters(): void {
  if (!refractCapable || typeof document === 'undefined') return;
  if (document.getElementById('xjutLiquidGlassSvg')) return;

  // Pre-bake cached displacement maps once (144x52 pill, 160x112 card) and release temp canvases immediately
  const pillUrl = generateDisplacementDataUrl(144, 52);
  const cardUrl = generateDisplacementDataUrl(160, 112);
  if (!pillUrl || !cardUrl) return;

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.id = 'xjutLiquidGlassSvg';
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.style.cssText = 'position:fixed;width:0;height:0;overflow:hidden;pointer-events:none;z-index:-1;';
  // Restrained scale (14 / 16) avoids edge tearing while producing crisp iOS 26 optical lens curvature
  svg.innerHTML = `<defs>${buildFilterXml('xjut-lg-pill', pillUrl, 14, 1.2)}${buildFilterXml('xjut-lg-card', cardUrl, 16, 1.4)}</defs>`;
  document.body.appendChild(svg);
  document.documentElement.dataset.glassRefract = 'true';
  document.documentElement.classList.add('lg-svg-ready');
}

export function resolveGlassTier(qualityTier: QualityTier, isMobile: boolean): GlassTier {
  if (prefersReducedTransparency() || qualityTier === 'low') return 'lite';
  if (!isMobile && qualityTier === 'ultra' && refractCapable) return 'full';
  return 'frosted';
}

export function setGlassTier(tier: GlassTier): void {
  if (typeof document === 'undefined') return;
  const effective: GlassTier = prefersReducedTransparency() ? 'lite' : tier === 'full' && !refractCapable ? 'frosted' : tier;
  currentGlassTier = effective;
  document.documentElement.dataset.glassTier = effective;
  if (effective === 'full') {
    ensureSvgFilters();
  }
}

export function initLiquidGlassEngine(): void {
  if (initialized || typeof window === 'undefined' || typeof document === 'undefined') return;
  initialized = true;

  refractCapable = isDesktopChromiumRefractCapable();
  // Default portal landing tier before 3D engine boots: 'full' on desktop Chromium, 'frosted' on Safari/Firefox/mobile, 'lite' on reduced-transparency
  setGlassTier(prefersReducedTransparency() ? 'lite' : refractCapable ? 'full' : 'frosted');

  const hasFinePointer =
    typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches;
  if (prefersReducedMotion()) return;

  const rootStyle = document.documentElement.style;
  const applySpecularState = (mx: number, my: number) => {
    const nx = mx - 50;
    const ny = my - 50;
    const angle = 135 + nx * 1.15;
    const s1 = Math.max(10, Math.min(48, 32 + ny * 0.28));
    const s2 = Math.max(54, Math.min(90, 66 + ny * 0.36));
    const op1 = Math.min(0.86, 0.42 + Math.abs(nx) * 0.007);
    const op2 = Math.min(0.95, 0.68 + Math.abs(nx) * 0.008);
    rootStyle.setProperty('--mouse-x', `${mx.toFixed(1)}%`);
    rootStyle.setProperty('--mouse-y', `${my.toFixed(1)}%`);
    rootStyle.setProperty('--lg-angle', `${angle.toFixed(1)}deg`);
    rootStyle.setProperty('--lg-stop1', `${s1.toFixed(1)}%`);
    rootStyle.setProperty('--lg-stop2', `${s2.toFixed(1)}%`);
    rootStyle.setProperty('--lg-op1', op1.toFixed(2));
    rootStyle.setProperty('--lg-op2', op2.toFixed(2));
  };

  if (hasFinePointer) {
    // Desktop: single rAF-throttled pointermove listener; pauses automatically during 3D Pointer Lock, camera drag, or lite tier
    let pending = false;
    let px = 0;
    let py = 0;
    window.addEventListener(
      'pointermove',
      (e) => {
        if (currentGlassTier === 'lite') return;
        if (document.pointerLockElement) return;
        if (e.buttons !== 0) return;
        if (prefersReducedMotion()) return;
        px = e.clientX;
        py = e.clientY;
        if (pending) return;
        pending = true;
        requestAnimationFrame(() => {
          pending = false;
          if (currentGlassTier === 'lite' || document.pointerLockElement) return;
          const w = Math.max(1, window.innerWidth);
          const h = Math.max(1, window.innerHeight);
          applySpecularState((px / w) * 100, (py / h) * 100);
        });
      },
      { passive: true }
    );
    return;
  }

  // Mobile / Touch Portal-only dynamic specular light (scroll + passive touchmove, rAF-throttled).
  // Automatically sleeps the moment 3D campus boots (body no longer has .portal-active), zero WebGL contention.
  applySpecularState(34, 24);
  let mobilePending = false;
  let lastTouchX = 0.34;
  let lastTouchY = 0.24;
  const scheduleMobileSpecular = () => {
    if (mobilePending) return;
    mobilePending = true;
    requestAnimationFrame(() => {
      mobilePending = false;
      if (currentGlassTier === 'lite' || prefersReducedMotion()) return;
      if (!document.body.classList.contains('portal-active')) return;
      const scrollY = window.scrollY || document.documentElement.scrollTop || 0;
      const scrollWave = Math.sin(scrollY * 0.0055);
      const scrollShiftY = Math.cos(scrollY * 0.0042);
      const mx = Math.max(12, Math.min(88, lastTouchX * 100 + scrollWave * 22));
      const my = Math.max(10, Math.min(85, lastTouchY * 100 + scrollShiftY * 14));
      applySpecularState(mx, my);
    });
  };
  window.addEventListener(
    'scroll',
    () => {
      if (!document.body.classList.contains('portal-active')) return;
      scheduleMobileSpecular();
    },
    { passive: true }
  );
  window.addEventListener(
    'touchmove',
    (e) => {
      if (!document.body.classList.contains('portal-active')) return;
      const t = e.touches?.[0];
      if (!t) return;
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      lastTouchX = Math.max(0.1, Math.min(0.9, t.clientX / w));
      lastTouchY = Math.max(0.1, Math.min(0.9, t.clientY / h));
      scheduleMobileSpecular();
    },
    { passive: true }
  );
}
