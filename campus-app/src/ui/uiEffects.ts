/**
 * 校园前端微交互与高级视觉引擎（纯离线零依赖实现）
 * 汲取并融合：
 * 1. Theme Transition Toggle — View Transition API 圆形揭幕明暗切换
 * 2. Dual State Toggle — 点击弹性缩放 + 图标模糊旋转/位移动效
 * 3. Spotlight Tile — 1px 跟随指针色调聚光边框 + 内部柔光 + 水印漂移
 * 4. Tour — 遮罩聚焦聚光灯 + 弹簧迁移引导浮层
 */

export type DualStateEffect = 'fade' | 'rotate' | 'slide-up' | 'slide-down' | 'scale';

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

/* ============================================================================
   1. Theme Transition Toggle (View Transition API circular clip-path reveal)
   ============================================================================ */
export function runThemeTransition(
  origin: MouseEvent | PointerEvent | HTMLElement | null | undefined,
  applyTheme: () => void,
  durationMs = 520
): void {
  const doc = document as Document & {
    startViewTransition?: (cb: () => void) => {
      ready: Promise<void>;
      finished: Promise<void>;
    };
  };

  if (!doc.startViewTransition || prefersReducedMotion()) {
    applyTheme();
    return;
  }

  let x = window.innerWidth * 0.5;
  let y = window.innerHeight * 0.5;

  if (origin instanceof HTMLElement) {
    const r = origin.getBoundingClientRect();
    x = r.left + r.width * 0.5;
    y = r.top + r.height * 0.5;
  } else if (origin && typeof origin.clientX === 'number' && typeof origin.clientY === 'number') {
    if (origin.clientX > 0 || origin.clientY > 0) {
      x = origin.clientX;
      y = origin.clientY;
    } else if (origin.currentTarget instanceof HTMLElement) {
      const r = origin.currentTarget.getBoundingClientRect();
      x = r.left + r.width * 0.5;
      y = r.top + r.height * 0.5;
    }
  }

  const endRadius = Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y)
  );

  const root = document.documentElement;
  root.setAttribute('data-theme-transition', 'circle');

  try {
    const transition = doc.startViewTransition(() => {
      applyTheme();
    });

    transition.ready
      .then(() => {
        document.documentElement.animate(
          {
            clipPath: [
              `circle(0px at ${x.toFixed(1)}px ${y.toFixed(1)}px)`,
              `circle(${endRadius.toFixed(1)}px at ${x.toFixed(1)}px ${y.toFixed(1)}px)`,
            ],
          },
          {
            duration: durationMs,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            pseudoElement: '::view-transition-new(root)',
          }
        );
      })
      .catch(() => {
        // Ignore if transition aborted by rapid clicks
      });

    transition.finished.finally(() => {
      root.removeAttribute('data-theme-transition');
    });
  } catch {
    root.removeAttribute('data-theme-transition');
    applyTheme();
  }
}

/* ============================================================================
   2. Dual State Toggle (tactile scale + blur/rotate/slide icon swap)
   ============================================================================ */
export function animateDualStateSwap(
  el: HTMLElement | null,
  effect: DualStateEffect = 'rotate'
): void {
  if (!el || prefersReducedMotion()) return;
  const cls = `dst-anim-${effect}`;
  el.classList.remove('dst-anim-fade', 'dst-anim-rotate', 'dst-anim-slide-up', 'dst-anim-slide-down', 'dst-anim-scale');
  void el.offsetWidth;
  el.classList.add(cls);
  const cleanup = () => {
    el.classList.remove(cls);
  };
  el.addEventListener('animationend', cleanup, { once: true });
}

/* ============================================================================
   3. Spotlight Tile (cursor-tracking 1px tinted border + inner glow)
   ============================================================================ */
export function bindSpotlightTiles(container: ParentNode, selector = '.spotlight-tile'): () => void {
  if (prefersReducedMotion()) return () => {};
  const tiles = Array.from(container.querySelectorAll<HTMLElement>(selector));
  if (tiles.length === 0) return () => {};

  const cleanups: Array<() => void> = [];

  tiles.forEach((tile) => {
    let rafId = 0;
    let lastX = 0;
    let lastY = 0;

    const flush = () => {
      rafId = 0;
      tile.style.setProperty('--sx', `${lastX.toFixed(1)}px`);
      tile.style.setProperty('--sy', `${lastY.toFixed(1)}px`);
    };

    const onMove = (e: PointerEvent) => {
      const r = tile.getBoundingClientRect();
      lastX = e.clientX - r.left;
      lastY = e.clientY - r.top;
      tile.style.setProperty('--sp-active', '1');
      if (!rafId) rafId = window.requestAnimationFrame(flush);
    };

    const onLeave = () => {
      tile.style.setProperty('--sp-active', '0');
    };

    tile.addEventListener('pointermove', onMove, { passive: true });
    tile.addEventListener('pointerleave', onLeave, { passive: true });

    cleanups.push(() => {
      if (rafId) window.cancelAnimationFrame(rafId);
      tile.removeEventListener('pointermove', onMove);
      tile.removeEventListener('pointerleave', onLeave);
    });
  });

  return () => {
    cleanups.forEach((fn) => fn());
  };
}

/* ============================================================================
   4. Interactive Product Tour (spotlight cutout mask + gliding glass popover)
   ============================================================================ */
export interface TourStep {
  target: string | null;
  title: string;
  content: string;
  html?: string;
  badge?: string;
  placement?: 'bottom' | 'top' | 'left' | 'right' | 'center';
  padding?: number;
}

export interface TourOptions {
  steps: TourStep[];
  onStart?: () => void;
  onEnd?: () => void;
}

export class CampusHudTour {
  private steps: TourStep[];
  private activeSteps: TourStep[] = [];
  private index = 0;
  private isOpen = false;
  private opts: TourOptions;

  private rootEl: HTMLDivElement | null = null;
  private spotlightEl: HTMLDivElement | null = null;
  private popoverEl: HTMLDivElement | null = null;
  private badgeEl: HTMLElement | null = null;
  private titleEl: HTMLElement | null = null;
  private contentEl: HTMLElement | null = null;
  private counterEl: HTMLElement | null = null;
  private progressFillEl: HTMLElement | null = null;
  private prevBtn: HTMLButtonElement | null = null;
  private nextBtn: HTMLButtonElement | null = null;
  private onResizeBound: () => void;
  private onKeyBound: (e: KeyboardEvent) => void;

  constructor(opts: TourOptions) {
    this.steps = opts.steps;
    this.opts = opts;
    this.onResizeBound = () => {
      if (this.isOpen) this.positionCurrent();
    };
    this.onKeyBound = (e: KeyboardEvent) => {
      if (!this.isOpen) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        this.close();
      } else if (e.key === 'ArrowRight' || e.key === 'Enter') {
        e.preventDefault();
        this.next();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        this.prev();
      }
    };
  }

  private ensureDom(): void {
    if (this.rootEl) return;
    const el = document.createElement('div');
    el.id = 'campusTourLayer';
    el.className = 'tour-layer';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', '界面交互引导');
    el.hidden = true;
    el.innerHTML = `
      <div class="tour-click-shield" aria-hidden="true"></div>
      <div class="tour-spotlight" aria-hidden="true"></div>
      <div class="tour-popover liquid-glass" role="document">
        <div class="tour-head">
          <div class="tour-step-meta">
            <span class="tour-badge">界面导览</span>
            <span class="tour-counter">1 / 6</span>
          </div>
          <button type="button" class="tour-skip-x" aria-label="关闭引导">✕</button>
        </div>
        <div class="tour-progress"><span class="tour-progress-fill"></span></div>
        <h3 class="tour-title"></h3>
        <div class="tour-content"></div>
        <div class="tour-foot">
          <button type="button" class="tour-btn-ghost tour-skip-btn">跳过</button>
          <div class="tour-nav-btns">
            <button type="button" class="tour-btn-secondary tour-prev-btn">上一步</button>
            <button type="button" class="tour-btn-primary tour-next-btn">下一步</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(el);
    this.rootEl = el;
    this.spotlightEl = el.querySelector('.tour-spotlight');
    this.popoverEl = el.querySelector('.tour-popover');
    this.badgeEl = el.querySelector('.tour-badge');
    this.titleEl = el.querySelector('.tour-title');
    this.contentEl = el.querySelector('.tour-content');
    this.counterEl = el.querySelector('.tour-counter');
    this.progressFillEl = el.querySelector('.tour-progress-fill');
    this.prevBtn = el.querySelector('.tour-prev-btn');
    this.nextBtn = el.querySelector('.tour-next-btn');

    el.querySelector('.tour-skip-x')?.addEventListener('click', () => this.close());
    el.querySelector('.tour-skip-btn')?.addEventListener('click', () => this.close());
    el.querySelector('.tour-click-shield')?.addEventListener('click', () => this.close());
    this.prevBtn?.addEventListener('click', () => this.prev());
    this.nextBtn?.addEventListener('click', () => this.next());
  }

  public start(): void {
    this.ensureDom();
    // Filter to targets currently visible in the viewport (null target = centered modal step)
    this.activeSteps = this.steps.filter((s) => {
      if (!s.target) return true;
      const target = document.querySelector<HTMLElement>(s.target);
      if (!target) return false;
      const r = target.getBoundingClientRect();
      return r.width > 4 && r.height > 4;
    });
    if (this.activeSteps.length === 0) return;

    this.index = 0;
    this.isOpen = true;
    this.opts.onStart?.();

    if (this.rootEl) {
      this.rootEl.hidden = false;
      requestAnimationFrame(() => {
        this.rootEl?.classList.add('is-open');
        this.renderStep();
      });
    }

    window.addEventListener('resize', this.onResizeBound);
    window.addEventListener('keydown', this.onKeyBound, true);
  }

  public close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    window.removeEventListener('resize', this.onResizeBound);
    window.removeEventListener('keydown', this.onKeyBound, true);
    if (this.rootEl) {
      this.rootEl.classList.remove('is-open');
      setTimeout(() => {
        if (!this.isOpen && this.rootEl) this.rootEl.hidden = true;
      }, 240);
    }
    this.opts.onEnd?.();
  }

  public next(): void {
    if (this.index + 1 >= this.activeSteps.length) {
      this.close();
      return;
    }
    this.index += 1;
    this.renderStep();
  }

  public prev(): void {
    if (this.index <= 0) return;
    this.index -= 1;
    this.renderStep();
  }

  public get open(): boolean {
    return this.isOpen;
  }

  private renderStep(): void {
    const step = this.activeSteps[this.index];
    if (!step) return;
    const total = this.activeSteps.length;
    if (this.badgeEl) this.badgeEl.textContent = step.badge ?? '界面导览';
    if (this.titleEl) this.titleEl.textContent = step.title;
    if (this.contentEl) {
      if (step.html) {
        this.contentEl.innerHTML = step.html;
      } else {
        this.contentEl.textContent = step.content;
      }
    }
    if (this.counterEl) this.counterEl.textContent = `${this.index + 1} / ${total}`;
    if (this.progressFillEl) {
      this.progressFillEl.style.width = `${(((this.index + 1) / total) * 100).toFixed(1)}%`;
    }
    if (this.prevBtn) {
      this.prevBtn.disabled = this.index === 0;
      this.prevBtn.style.opacity = this.index === 0 ? '0.45' : '1';
    }
    if (this.nextBtn) {
      this.nextBtn.textContent = this.index === total - 1 ? '开始漫游' : '下一步';
    }
    this.positionCurrent();
  }

  private positionCurrent(): void {
    const step = this.activeSteps[this.index];
    if (!step || !this.spotlightEl || !this.popoverEl || !this.rootEl) return;
    const isCentered = !step.target || step.placement === 'center';
    this.rootEl.classList.toggle('is-centered-step', isCentered);
    this.popoverEl.classList.toggle('tour-popover--centered', isCentered);

    if (isCentered) {
      this.spotlightEl.style.opacity = '0';
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const popW = Math.min(540, vw - 28);
      this.popoverEl.style.width = `${popW}px`;
      const popH = Math.min(this.popoverEl.offsetHeight || 360, vh - 32);
      const px = Math.max(14, (vw - popW) * 0.5);
      const py = Math.max(16, (vh - popH) * 0.5);
      this.popoverEl.style.left = `${px.toFixed(1)}px`;
      this.popoverEl.style.top = `${py.toFixed(1)}px`;
      return;
    }

    this.spotlightEl.style.opacity = '1';
    const target = document.querySelector<HTMLElement>(step.target!);
    if (!target) return;

    const r = target.getBoundingClientRect();
    const pad = step.padding ?? 8;
    const sx = Math.max(6, r.left - pad);
    const sy = Math.max(6, r.top - pad);
    const sw = Math.min(window.innerWidth - 12, r.width + pad * 2);
    const sh = Math.min(window.innerHeight - 12, r.height + pad * 2);
    const cs = window.getComputedStyle(target);
    const br = parseFloat(cs.borderRadius) || 12;

    this.spotlightEl.style.left = `${sx.toFixed(1)}px`;
    this.spotlightEl.style.top = `${sy.toFixed(1)}px`;
    this.spotlightEl.style.width = `${sw.toFixed(1)}px`;
    this.spotlightEl.style.height = `${sh.toFixed(1)}px`;
    this.spotlightEl.style.borderRadius = `${Math.min(24, br + 4)}px`;

    // Measure popover and place with collision clamping
    const popW = Math.min(316, window.innerWidth - 24);
    this.popoverEl.style.width = `${popW}px`;
    const popH = this.popoverEl.offsetHeight || 176;
    const gap = 14;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let pref = step.placement ?? 'bottom';

    if (pref === 'bottom' && sy + sh + gap + popH > vh - 12) pref = 'top';
    if (pref === 'top' && sy - gap - popH < 12) pref = 'bottom';
    if (pref === 'left' && sx - gap - popW < 12) pref = 'top';
    if (pref === 'right' && sx + sw + gap + popW > vw - 12) pref = 'bottom';

    let px = sx + sw * 0.5 - popW * 0.5;
    let py = sy + sh + gap;

    if (pref === 'top') {
      py = sy - popH - gap;
    } else if (pref === 'left') {
      px = sx - popW - gap;
      py = sy + sh * 0.5 - popH * 0.5;
    } else if (pref === 'right') {
      px = sx + sw + gap;
      py = sy + sh * 0.5 - popH * 0.5;
    }

    px = Math.max(12, Math.min(vw - popW - 12, px));
    py = Math.max(12, Math.min(vh - popH - 12, py));

    this.popoverEl.style.left = `${px.toFixed(1)}px`;
    this.popoverEl.style.top = `${py.toFixed(1)}px`;
  }
}
