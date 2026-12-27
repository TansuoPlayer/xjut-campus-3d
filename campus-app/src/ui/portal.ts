import { animateDualStateSwap, bindSpotlightTiles, runThemeTransition } from './uiEffects';
import { detectBrowserCompat } from './browserCompat';

export interface PortalEnterOptions {
  hash?: string;
  mode?: 'orbit' | 'walk' | 'fps' | 'drive' | 'flight';
  openMultiplayer?: boolean;
}

export interface PortalOptions {
  onEnter: (target?: string | PortalEnterOptions) => void;
}

/** 开源仓库直达地址（填写后点击 GitHub 按钮即在新标签页打开仓库；留空则显示即将开源提示） */
export const GITHUB_REPO_URL = 'https://github.com/TansuoPlayer/xjut-campus-3d';

const GITHUB_ICON_SVG = `<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8Z"></path></svg>`;
const GLOBE_ICON_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10Z"></path></svg>`;
const ADMISSIONS_ICON_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 10v6M2 10l10-5 10 5-10 5z"></path><path d="M6 12v5c0 1.7 2.7 3 6 3s6-1.3 6-3v-5"></path></svg>`;
const HEART_ICON_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"></path></svg>`;
const PIN_ICON_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"></path><circle cx="12" cy="10" r="3"></circle></svg>`;
const LOG_ICON_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 8v4l3 3"></path><circle cx="12" cy="12" r="9"></circle></svg>`;

const THEME_STORAGE_KEY = 'campus-theme';
type ThemePref = 'light' | 'dark';

const THEME_ICON_LIGHT = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41"></path></svg>`;
const THEME_ICON_DARK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"></path></svg>`;

function getStoredTheme(): ThemePref {
  try {
    const s = localStorage.getItem(THEME_STORAGE_KEY);
    if (s === 'dark' || s === 'light') return s;
  } catch {
    // ignore storage restriction
  }
  try {
    if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) return 'dark';
  } catch {
    // ignore media query restriction
  }
  return 'light';
}

function applyThemePref(pref: ThemePref, persist = true): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) meta.setAttribute('content', pref);
  document.documentElement.dataset.theme = pref;
  if (persist) {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, pref);
    } catch {
      // ignore storage restriction
    }
  }
}

function detectBrowserSupport(): { ok: boolean; label: string; detail: string } {
  const report = detectBrowserCompat();
  return {
    ok: report.status === 'ok',
    label: report.badgeLabel,
    detail: report.badgeDetail,
  };
}

export interface PortalHandle {
  show: () => void;
  hide: () => void;
  openSponsor: () => void;
  openChangelog: () => void;
}

const SITE_LAUNCH_MS = new Date('2026-12-06T00:00:00+08:00').getTime();

function formatSiteUptime(nowMs = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((nowMs - SITE_LAUNCH_MS) / 1000));
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const minutes = Math.floor((diffSec % 3600) / 60);
  const seconds = diffSec % 60;
  const pad2 = (n: number) => String(n).padStart(2, '0');
  return `安全运行 ${days} 天 ${pad2(hours)} 时 ${pad2(minutes)} 分 ${pad2(seconds)} 秒`;
}

let supportsDisplayTransitionCache: boolean | undefined;
function canTransitionDisplay(): boolean {
  if (supportsDisplayTransitionCache !== undefined) return supportsDisplayTransitionCache;
  if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) return false;
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = 'none';
  supportsDisplayTransitionCache = getComputedStyle(probe).display === 'block';
  probe.remove();
  return supportsDisplayTransitionCache;
}

export function supportsTopLayerExit(): boolean {
  return Boolean(window.CSS?.supports?.('overlay', 'auto')) && canTransitionDisplay();
}

export async function closeDialogSmooth(dlg: HTMLDialogElement): Promise<void> {
  if (!dlg.open) return;
  if (!supportsTopLayerExit()) {
    dlg.setAttribute('data-closing', '');
    const anims = dlg.getAnimations({ subtree: true });
    if (anims.length > 0) {
      await Promise.race([
        Promise.allSettled(anims.map((a) => a.finished)),
        new Promise((r) => setTimeout(r, 420)),
      ]);
    }
    if (!dlg.hasAttribute('data-closing')) return;
    dlg.removeAttribute('data-closing');
  }
  dlg.close();
}

export function wireLiquidDialog(dlg: HTMLDialogElement): void {
  dlg.addEventListener('cancel', (e) => {
    e.preventDefault();
    void closeDialogSmooth(dlg);
  });
  dlg.addEventListener('close', () => {
    dlg.returnValue = '';
  });
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const outside = (e: PointerEvent) => {
      const r = dlg.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    dlg.addEventListener('pointerdown', (e) => {
      pressedOutside = outside(e);
    });
    dlg.addEventListener('pointerup', (e) => {
      if (pressedOutside && outside(e)) void closeDialogSmooth(dlg);
    });
  }
}

export function ensureSponsorDialog(): HTMLDialogElement {
  let existing = document.getElementById('sponsorDialog') as HTMLDialogElement | null;
  if (existing) return existing;
  existing = document.createElement('dialog');
  existing.id = 'sponsorDialog';
  existing.className = 'lg-dialog';
  existing.setAttribute('closedby', 'any');
  existing.setAttribute('aria-labelledby', 'sponsorTitle');
  existing.innerHTML = `
    <div class="sponsor-body">
      <h1 id="sponsorTitle">支持与赞赏</h1>
      <p class="sponsor-sub">如果你喜欢这个三维校园作品，欢迎扫码请作者喝杯热奶茶</p>
      <div class="sponsor-qr-frame">
        <img src="./sponsor-qr.jpg" alt="作者赞赏码" width="290" height="290" decoding="async" />
      </div>
      <form method="dialog">
        <button class="lg-btn lg-btn-primary" type="submit" autofocus>关闭窗口</button>
      </form>
    </div>
  `;
  document.body.appendChild(existing);
  wireLiquidDialog(existing);
  return existing;
}

const FEATURED_SPOTS = [
  {
    hash: '#gate',
    tag: '地标 · 北轴',
    title: '北大门与校徽',
    desc: '单圆弧迎宾大道、立体玫瑰金校徽与中轴仪仗视角',
    sketch: `<svg class="spot-sketch" viewBox="0 0 260 132" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <line x1="10" y1="68" x2="250" y2="68" stroke-width="0.7" stroke-dasharray="3 4" opacity="0.32"/>
      <path d="M12 116 Q130 74 248 116" stroke-width="1.2" opacity="0.58"/>
      <path d="M26 122 Q130 84 234 122" stroke-width="0.9" stroke-dasharray="4 3" opacity="0.45"/>
      <path d="M20 100 Q60 88 92 86 M168 86 Q200 88 240 100" stroke-width="0.9" opacity="0.45"/>
      <ellipse cx="130" cy="96" rx="22" ry="9" stroke="var(--brand-gold-bright)" stroke-width="1.6"/>
      <ellipse cx="130" cy="96" rx="14" ry="5.5" stroke="var(--brand-gold-bright)" stroke-width="1.05" opacity="0.82"/>
      <ellipse cx="130" cy="96" rx="5.5" ry="2.2" fill="var(--brand-gold-bright)" fill-opacity="0.45" stroke="none"/>
      <rect x="26" y="48" width="28" height="24" fill="currentColor" fill-opacity="0.06"/>
      <rect x="206" y="48" width="28" height="24" fill="currentColor" fill-opacity="0.06"/>
      <path d="M22 48 H58 M202 48 H238" stroke-width="1.5"/>
      <path d="M32 54 H48 M32 60 H48 M212 54 H228 M212 60 H228" stroke-width="0.75" opacity="0.45"/>
      <rect x="54" y="34" width="20" height="38" fill="currentColor" fill-opacity="0.10"/>
      <rect x="186" y="34" width="20" height="38" fill="currentColor" fill-opacity="0.10"/>
      <path d="M60 36 V70 M68 36 V70 M192 36 V70 M200 36 V70" stroke-width="0.7" opacity="0.42"/>
      <rect x="86" y="34" width="12" height="38" fill="currentColor" fill-opacity="0.08"/>
      <rect x="162" y="34" width="12" height="38" fill="currentColor" fill-opacity="0.08"/>
      <rect x="44" y="25" width="172" height="10" rx="1" fill="currentColor" fill-opacity="0.12" stroke-width="1.75"/>
      <path d="M40 25 H220" stroke-width="2.0"/>
      <path d="M48 30 H212" stroke-width="0.75" opacity="0.5"/>
      <rect x="102" y="18" width="56" height="7" rx="1" stroke="var(--brand-gold-bright)" fill="currentColor" fill-opacity="0.16" stroke-width="1.35"/>
      <path d="M74 62 H102 M158 62 H186" stroke-width="1.35" stroke-dasharray="6 3" opacity="0.72"/>
      <path d="M98 54 V72 M106 54 V72 M114 54 V72 M122 54 V72 M130 54 V72 M138 54 V72 M146 54 V72 M154 54 V72" stroke-width="0.8" opacity="0.46"/>
      <path d="M98 54 H162" stroke-width="1.2" opacity="0.65"/>
      <circle cx="130" cy="44" r="3.5" stroke="var(--brand-gold-bright)" stroke-width="1.1" opacity="0.75"/>
    </svg>`,
  },
  {
    hash: '#eye',
    tag: '中心 · 枢纽',
    title: '昆仑之眼',
    desc: '全校空间核心环岛、地标雕塑与四季花坛步道交汇处',
    sketch: `<svg class="spot-sketch" viewBox="0 0 260 132" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M8 62 L38 40 L60 50 L86 24 L112 42 L134 30 L160 44 L188 22 L218 46 L252 60" stroke-width="0.85" opacity="0.28"/>
      <path d="M24 66 L58 46 L80 54 L108 36 L142 52 L172 34 L204 54 L236 66" stroke-width="0.7" stroke-dasharray="2 3" opacity="0.24"/>
      <ellipse cx="130" cy="94" rx="102" ry="22" stroke-width="0.9" opacity="0.34"/>
      <ellipse cx="130" cy="94" rx="80" ry="17" stroke-width="1.1" opacity="0.52"/>
      <ellipse cx="130" cy="94" rx="56" ry="12" stroke-width="1.25" opacity="0.72"/>
      <ellipse cx="130" cy="94" rx="34" ry="7.2" fill="currentColor" fill-opacity="0.06" stroke-width="1.1"/>
      <path d="M36 86 L98 92 M224 86 L162 92 M60 108 L108 98 M200 108 L152 98 M130 116 V101" stroke-width="0.85" stroke-dasharray="3 3" opacity="0.45"/>
      <polygon points="104,88 156,88 164,95 96,95" fill="currentColor" fill-opacity="0.12"/>
      <ellipse cx="130" cy="54" rx="34" ry="34" stroke="var(--brand-gold-bright)" stroke-width="2.1"/>
      <ellipse cx="130" cy="54" rx="25" ry="25" stroke="var(--brand-gold-bright)" stroke-width="1.15" opacity="0.75"/>
      <path d="M100 62 C110 26 150 26 160 62" stroke-width="0.9" stroke-dasharray="2 2" opacity="0.48"/>
      <path d="M104 88 L112 79 M156 88 L148 79" stroke-width="1.3"/>
      <ellipse cx="130" cy="54" rx="10" ry="6" stroke-width="1.0" opacity="0.6"/>
      <circle cx="130" cy="54" r="2.2" fill="var(--brand-gold-bright)" stroke="none"/>
      <path d="M46 72 V84 M40 72 Q46 60 52 72 Z M214 72 V84 M208 72 Q214 60 220 72 Z" stroke-width="0.9" opacity="0.5"/>
    </svg>`,
  },
  {
    hash: '#library',
    tag: '学术 · 西区',
    title: '图书馆',
    desc: '四侧礼仪大台阶、环形采光天窗与静谧阅览中庭',
    sketch: `<svg class="spot-sketch" viewBox="0 0 260 132" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <line x1="12" y1="112" x2="248" y2="112" stroke-width="0.8" opacity="0.42"/>
      <ellipse cx="130" cy="22" rx="44" ry="7.5" stroke="var(--brand-gold-bright)" stroke-width="1.7"/>
      <ellipse cx="130" cy="22" rx="28" ry="4.5" stroke="var(--brand-gold-bright)" stroke-width="0.9" opacity="0.7"/>
      <polygon points="44,26 216,26 188,80 72,80" fill="currentColor" fill-opacity="0.06" stroke-width="1.7"/>
      <line x1="51" y1="39" x2="209" y2="39" stroke-width="1.3"/>
      <line x1="58" y1="53" x2="202" y2="53" stroke-width="1.3"/>
      <line x1="65" y1="67" x2="195" y2="67" stroke-width="1.3"/>
      <path d="M62 26 V39 M80 26 V39 M98 26 V39 M116 26 V39 M134 26 V39 M152 26 V39 M170 26 V39 M188 26 V39 M204 26 V39" stroke-width="0.65" opacity="0.38"/>
      <path d="M68 39 V53 M86 39 V53 M104 39 V53 M122 39 V53 M140 39 V53 M158 39 V53 M176 39 V53 M194 39 V53" stroke-width="0.65" opacity="0.38"/>
      <path d="M74 53 V67 M92 53 V67 M110 53 V67 M128 53 V67 M146 53 V67 M164 53 V67 M182 53 V67" stroke-width="0.65" opacity="0.38"/>
      <path d="M44 26 L56 32 M216 26 L204 32 M52 44 L62 49 M208 44 L198 49" stroke="var(--brand-gold-bright)" stroke-width="1.3" opacity="0.72"/>
      <rect x="64" y="80" width="132" height="10" fill="currentColor" fill-opacity="0.10" stroke-width="1.2"/>
      <path d="M84 80 V90 M102 80 V90 M120 80 V90 M140 80 V90 M158 80 V90 M176 80 V90" stroke-width="0.8" opacity="0.5"/>
      <polygon points="84,90 176,90 198,112 62,112" fill="currentColor" fill-opacity="0.06"/>
      <path d="M80 94 H180 M75 99 H185 M70 104 H190 M66 108 H194" stroke-width="0.85" opacity="0.58"/>
      <polygon points="64,80 34,112 62,112 84,90" opacity="0.65"/>
      <polygon points="196,80 226,112 198,112 176,90" opacity="0.65"/>
      <path d="M56 88 H74 M48 96 H68 M40 104 H64 M186 88 H204 M192 96 H212 M196 104 H220" stroke-width="0.75" opacity="0.46"/>
    </svg>`,
  },
  {
    hash: '#lake',
    tag: '生态 · 东南',
    title: '相思湖公园',
    desc: '晨雾倒影、荷花芦苇、亲水拱桥与黑白天鹅栖息岸线',
    sketch: `<svg class="spot-sketch" viewBox="0 0 260 132" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M12 84 Q70 78 130 84 T248 84" stroke-width="1.1" opacity="0.55"/>
      <path d="M26 96 Q86 90 144 96 T234 96" stroke-width="0.85" stroke-dasharray="8 5" opacity="0.4"/>
      <path d="M44 108 Q104 102 164 108 T220 108" stroke-width="0.7" stroke-dasharray="5 6" opacity="0.32"/>
      <path d="M36 82 Q108 38 180 82" stroke-width="2.0"/>
      <path d="M48 82 Q108 49 168 82" stroke-width="1.3" opacity="0.76"/>
      <path d="M62 82 Q108 58 154 82" stroke-width="0.8" stroke-dasharray="3 3" opacity="0.45"/>
      <path d="M56 69 V58 M72 60 V49 M90 55 V44 M108 53 V42 M126 55 V44 M144 60 V49 M160 69 V58" stroke-width="0.95" opacity="0.65"/>
      <path d="M48 64 Q108 27 168 64" stroke-width="1.15" opacity="0.8"/>
      <path d="M74 92 Q108 112 142 92" stroke-width="0.75" stroke-dasharray="3 4" opacity="0.32"/>
      <path d="M180 46 Q204 28 210 22 Q216 28 240 46 Z" stroke="var(--brand-gold-bright)" fill="currentColor" fill-opacity="0.08" stroke-width="1.5"/>
      <path d="M188 46 H232 M194 46 V74 M210 46 V74 M226 46 V74" stroke-width="1.05" opacity="0.72"/>
      <path d="M184 74 H236 L242 82 H178 Z" fill="currentColor" fill-opacity="0.08"/>
      <path d="M192 64 H228" stroke-width="0.9" opacity="0.55"/>
      <path d="M18 82 Q16 62 12 52 M22 82 Q24 58 29 48 M27 82 Q32 66 36 58" stroke-width="0.9" opacity="0.52"/>
      <path d="M198 100 C196 94 202 92 204 96 C206 98 212 97 214 100 Z" fill="currentColor" fill-opacity="0.22" stroke-width="0.9"/>
      <path d="M158 103 C156 99 160 98 162 100 C164 102 168 101 169 103 Z" stroke-width="0.8" opacity="0.65"/>
    </svg>`,
  },
  {
    hash: '#dorm-ave',
    tag: '生活 · 东区',
    title: '榴园生活区',
    desc: '六栋围合院落宿舍、底商街景与林荫主干道',
    sketch: `<svg class="spot-sketch" viewBox="0 0 260 132" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <line x1="10" y1="112" x2="250" y2="112" stroke-width="0.9" opacity="0.52"/>
      <path d="M40 28 H68 M40 34 L50 22 H72 L68 28 M172 28 H200 M172 34 L182 22 H204 L200 28" stroke-width="0.8" opacity="0.45"/>
      <rect x="28" y="34" width="66" height="78" fill="currentColor" fill-opacity="0.06" stroke-width="1.5"/>
      <rect x="94" y="44" width="62" height="68" fill="currentColor" fill-opacity="0.04" stroke-width="1.25"/>
      <rect x="156" y="30" width="68" height="82" fill="currentColor" fill-opacity="0.07" stroke-width="1.55"/>
      <path d="M28 48 H94 M28 62 H94 M28 76 H94 M28 90 H94" stroke-width="0.7" opacity="0.45"/>
      <path d="M156 45 H224 M156 60 H224 M156 75 H224 M156 90 H224" stroke-width="0.7" opacity="0.45"/>
      <path d="M38 38 V90 M52 38 V90 M66 38 V90 M80 38 V90" stroke-width="0.75" opacity="0.38" stroke-dasharray="6 8"/>
      <path d="M168 34 V90 M182 34 V90 M196 34 V90 M210 34 V90" stroke-width="0.75" opacity="0.38" stroke-dasharray="6 9"/>
      <rect x="116" y="44" width="18" height="68" fill="currentColor" fill-opacity="0.08" stroke-width="1.1"/>
      <path d="M125 44 V112 M116 58 H134 M116 72 H134 M116 86 H134" stroke-width="0.7" opacity="0.5"/>
      <rect x="34" y="92" width="54" height="6" rx="1" stroke="var(--brand-gold-bright)" fill="var(--brand-gold-bright)" fill-opacity="0.18"/>
      <rect x="162" y="92" width="56" height="6" rx="1" stroke="var(--brand-gold-bright)" fill="var(--brand-gold-bright)" fill-opacity="0.18"/>
      <path d="M40 98 V112 M56 98 V112 M72 98 V112 M168 98 V112 M186 98 V112 M204 98 V112" stroke-width="0.9" opacity="0.6"/>
      <rect x="74" y="54" width="6" height="6" stroke="var(--brand-gold-bright)" stroke-width="0.9"/>
      <rect x="81" y="56" width="6" height="6" stroke="var(--brand-gold-bright)" stroke-width="0.9"/>
      <rect x="74" y="62" width="6" height="6" stroke="var(--brand-gold-bright)" stroke-width="0.9"/>
      <rect x="81" y="64" width="6" height="6" stroke="var(--brand-gold-bright)" stroke-width="0.9"/>
      <path d="M16 76 C10 72 10 60 16 54 C22 60 22 72 16 76 Z M16 76 V112 M240 72 C234 68 234 56 240 50 C246 56 246 68 240 72 Z M240 72 V112" stroke-width="0.9" opacity="0.55"/>
    </svg>`,
  },
  {
    hash: '#gym',
    tag: '运动 · 东翼',
    title: '体育馆与游泳馆',
    desc: '斜向大台阶连桥、双田径运动场与活力球场',
    sketch: `<svg class="spot-sketch" viewBox="0 0 260 132" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <line x1="10" y1="108" x2="250" y2="108" stroke-width="0.8" opacity="0.46"/>
      <path d="M18 78 Q68 18 148 52 L148 100 H18 Z" fill="currentColor" fill-opacity="0.06" stroke-width="1.65"/>
      <path d="M18 78 Q72 34 148 64" stroke-width="1.1" opacity="0.62"/>
      <path d="M36 62 L36 100 M56 48 L56 100 M78 40 L78 100 M102 40 L102 100 M126 45 L126 100" stroke-width="0.7" opacity="0.38"/>
      <path d="M18 88 H148 M26 94 H140" stroke-width="0.85" opacity="0.55"/>
      <polygon points="154,66 196,36 242,66 218,100 176,100" stroke="var(--brand-gold-bright)" fill="currentColor" fill-opacity="0.05" stroke-width="1.65"/>
      <line x1="196" y1="36" x2="196" y2="100" stroke="var(--brand-gold-bright)" stroke-width="0.85" opacity="0.58"/>
      <path d="M168 72 H228 M174 82 H222 M178 91 H218" stroke-width="0.75" opacity="0.48"/>
      <path d="M144 76 L166 64 L172 72 L148 84" fill="currentColor" fill-opacity="0.12" stroke-width="1.35"/>
      <path d="M24 114 Q112 102 200 116" stroke-width="0.95" stroke-dasharray="6 4" opacity="0.45"/>
      <ellipse cx="86" cy="112" rx="64" ry="8.5" stroke-width="0.95" stroke-dasharray="4 3" opacity="0.42"/>
    </svg>`,
  },
];

const CHANGELOG_ITEMS = [
  {
    ver: 'v1.2.0',
    date: '2026/12/27',
    isLatest: true,
    items: [
      '1:1 实测全校重建与核心地标精修：基于 3DGS 点云与 DSM 重绘全校总平面、6 条实测弯道干道与教学/生活/运动建筑群，完整重建昆田万达南侧 156m 主楼与北侧 8 栋金街商业群，并在北大门北侧重塑立体多层玫瑰金浮雕校徽。',
      '官网 VI 双主题与沉浸门户升级：对齐学校官网「工院蓝 + 昆仑流金」双主题体系，采用全屏无遮挡 4K 首屏大片 + 干净实底分屏展陈区，并升级底栏上方轻巧横向快捷动作浮条。',
      '清透锐利写实夜景与纯 GPU 风雪/沙暴天气：收紧夜间宽泛光糊边与路灯点状光晕，彻底消除北大门夜间红晕；重构纯 GPU 六角雪晶与双层和田沙暴天气。',
      '实采多轨音效与沉浸互动扩展：接入 22 组离线实采音效库，新增投篮（R）、踢球（Q）、单车骑行（B）、长椅入座（C）、流浪猫与相思湖天鹅互动及四款车型切换（V）。',
      '道路湿反射全覆盖与无损帧率优化：统一校内、体育馆南侧弯道及周边卫星道路的实时湿反射着色器，移动时每帧同步刷新消除闪烁。',
    ],
  },
  {
    ver: 'v1.1.0',
    date: '2026/12/13',
    items: ['重构榴园底商、西运动场与二三期规划虚影，接入离线 PBR 贴图、昼夜光影、天气系统与空间音景。'],
  },
  {
    ver: 'v1.0.0',
    date: '2026/12/6',
    items: ['完成全校核心建筑首版建模与桌面/移动端交互漫游浏览。'],
  },
];

export function ensureChangelogDialog(): HTMLDialogElement {
  let existing = document.getElementById('changelogDialog') as HTMLDialogElement | null;
  if (existing) return existing;
  const latest = CHANGELOG_ITEMS[0];
  const older = CHANGELOG_ITEMS.slice(1);
  existing = document.createElement('dialog');
  existing.id = 'changelogDialog';
  existing.className = 'lg-dialog changelog-dialog';
  existing.setAttribute('closedby', 'any');
  existing.setAttribute('aria-labelledby', 'changelogTitle');
  existing.innerHTML = `
    <div class="changelog-body">
      <div class="changelog-head">
        <div>
          <h1 id="changelogTitle">版本更新日志</h1>
          <p class="changelog-sub">最新 ${latest.ver} · ${latest.date} · 持续迭代打磨</p>
        </div>
        <form method="dialog">
          <button class="lg-btn lg-btn-icon-close" type="submit" aria-label="关闭更新日志">✕</button>
        </form>
      </div>
      <article class="portal-log-entry portal-log-entry--latest">
        <div class="portal-log-head">
          <div class="portal-log-ver-group">
            <span class="portal-log-ver">${latest.ver}</span>
            <span class="portal-log-new-pill">最新版本</span>
          </div>
          <span class="portal-log-date">${latest.date}</span>
        </div>
        <ul>
          ${latest.items.map((it) => `<li>${it}</li>`).join('')}
        </ul>
      </article>
      <details class="changelog-history">
        <summary>查看历史版本（${older.map((o) => o.ver).join(' / ')}）</summary>
        <div class="portal-log-list changelog-older-list">
          ${older
            .map(
              (entry) => `
              <article class="portal-log-entry">
                <div class="portal-log-head">
                  <span class="portal-log-ver">${entry.ver}</span>
                  <span class="portal-log-date">${entry.date}</span>
                </div>
                <ul>
                  ${entry.items.map((it) => `<li>${it}</li>`).join('')}
                </ul>
              </article>
            `
            )
            .join('')}
        </div>
      </details>
      <div class="changelog-foot">
        <form method="dialog">
          <button class="lg-btn lg-btn-primary" type="submit" autofocus>我知道了</button>
        </form>
      </div>
    </div>
  `;
  document.body.appendChild(existing);
  wireLiquidDialog(existing);
  return existing;
}

export function ensureEmblemDialog(): HTMLDialogElement {
  let existing = document.getElementById('emblemDialog') as HTMLDialogElement | null;
  if (existing) return existing;
  existing = document.createElement('dialog');
  existing.id = 'emblemDialog';
  existing.className = 'lg-dialog';
  existing.setAttribute('closedby', 'any');
  existing.setAttribute('aria-labelledby', 'emblemTitle');
  existing.innerHTML = `
    <div class="emblem-lightbox-body">
      <h1 id="emblemTitle">新疆工业学院 · 校徽</h1>
      <div class="emblem-lightbox-ring">
        <img src="./assets/emblem-1024.png" alt="新疆工业学院校徽高清大图" width="300" height="300" decoding="async" />
      </div>
      <p class="emblem-lightbox-sub">新疆维吾尔自治区和田地区 · 黄河路 1 号</p>
      <form method="dialog">
        <button class="lg-btn lg-btn-primary" type="submit" autofocus>关闭窗口</button>
      </form>
    </div>
  `;
  document.body.appendChild(existing);
  wireLiquidDialog(existing);
  return existing;
}

export function mountCampusPortal(root: HTMLElement, opts: PortalOptions): PortalHandle {
  const sponsorDlg = ensureSponsorDialog();
  const emblemDlg = ensureEmblemDialog();
  const changelogDlg = ensureChangelogDialog();
  const initialUptime = formatSiteUptime();
  const envInfo = detectBrowserSupport();
  const mpEnabled = import.meta.env.VITE_ENABLE_MP !== 'false';

  root.innerHTML = `
    <div class="portal-root" data-mood="dawn">
      <div id="portalToast" class="portal-toast" role="status" aria-live="polite" hidden></div>

      <header id="portalHeader" class="portal-header" aria-label="门户导航">
        <div class="portal-header-inner">
          <div class="portal-brand">
            <button id="portalEmblemBtn" class="portal-emblem-btn" type="button" title="点击放大查看校徽" aria-label="点击放大查看新疆工业学院校徽">
              <img src="./assets/emblem-1024.png" alt="新疆工业学院校徽" width="40" height="40" />
            </button>
            <div class="portal-brand-text">
              <strong>新疆工业学院</strong>
              <small>交互式三维数字校园</small>
            </div>
          </div>
          <nav class="portal-nav-links" aria-label="站点导航">
            <a class="pnav-item pnav-official" href="https://www.xjut.edu.cn" target="_blank" rel="noopener noreferrer">${GLOBE_ICON_SVG}<span>学校官网</span></a>
            <a class="pnav-item pnav-admissions" href="https://zs.xjut.edu.cn" target="_blank" rel="noopener noreferrer">${ADMISSIONS_ICON_SVG}<span>招生信息网</span></a>
            <button id="portalGithubTop" class="pnav-item pnav-github" type="button" title="访问 GitHub 开源仓库">${GITHUB_ICON_SVG}<span>GitHub</span></button>
            <button id="portalUpdatesNavBtn" class="pnav-item pnav-updates" type="button">
              <span class="pnav-dot" aria-hidden="true"></span>
              <span>更新</span>
              <span class="pnav-ver">v1.2.0</span>
            </button>
            <button id="portalSponsorTop" class="pnav-item pnav-sponsor" type="button">${HEART_ICON_SVG}<span>赞赏支持</span></button>
            <button id="portalThemeBtn" class="pnav-item pnav-theme dst-btn" type="button" title="切换明亮 / 暗夜主题" aria-label="切换页面明暗主题"></button>
          </nav>
        </div>
      </header>

      <section class="portal-hero-stage" aria-label="校园全景主视觉">
        <div class="portal-hero-bg" aria-hidden="true"></div>
        <div class="portal-hero-vignette" aria-hidden="true"></div>
        <div id="portalHeroSentinel" style="position:absolute;top:0;left:0;width:1px;height:68vh;pointer-events:none;" aria-hidden="true"></div>

        <div class="portal-hero-overlay">
          <div class="portal-hero-meta">
            <span class="portal-gold-rule" aria-hidden="true"></span>
            <span>XINJIANG POLYTECHNIC INSTITUTE · <span class="nw">和田</span></span>
          </div>
          <h1 id="portalHeading" class="portal-hero-title" tabindex="-1"><span class="hero-title-part">新疆工业学院</span><span class="hero-title-sep"> · </span><span class="hero-title-part">校园实景漫游</span></h1>
          <p class="portal-hero-sub">
            从北大门的晨光到相思湖的暮色，沉浸式走遍校园<span class="nw">六大地标</span>，自由切换俯瞰、漫步、骑行与驾车视角。
          </p>
          <div class="portal-hero-actions-bar">
            <div class="portal-hero-cta">
              <button id="portalEnterBtn" class="hero-btn-primary" type="button">进入三维校园</button>
              <button id="portalEnterFpsBtn" class="hero-btn-ghost" type="button">人物漫游</button>
              <button id="portalSponsorBtn" class="hero-btn-gold" type="button">${HEART_ICON_SVG}<span>赞赏支持</span></button>
            </div>
            <div class="portal-mood-wrap spotlight-tile" role="group" aria-label="选择入场时段氛围">
              <span class="portal-mood-strip-lbl">入场时段</span>
              <div id="portalMoodTabs" class="clip-tabs">
                <div class="clip-tabs-base">
                  <button type="button" class="clip-tab-btn is-active" aria-pressed="true" data-hour="7.2" data-mood="dawn">清晨</button>
                  <button type="button" class="clip-tab-btn" aria-pressed="false" data-hour="13.5" data-mood="day">正午</button>
                  <button type="button" class="clip-tab-btn" aria-pressed="false" data-hour="17.5" data-mood="sunset">黄昏</button>
                  <button type="button" class="clip-tab-btn" aria-pressed="false" data-hour="21.5" data-mood="night">星夜</button>
                </div>
                <div class="clip-tabs-overlay" aria-hidden="true">
                  <span class="clip-tab-item">清晨</span>
                  <span class="clip-tab-item">正午</span>
                  <span class="clip-tab-item">黄昏</span>
                  <span class="clip-tab-item">星夜</span>
                </div>
              </div>
            </div>
          </div>
          <button id="portalScrollCue" class="portal-scroll-cue" type="button">探索地标与说明 ↓</button>
        </div>
      </section>

      <main id="portalContent" class="portal-content">
        <div class="portal-content-inner">
          <section aria-label="精选机位直达">
            <div class="psec-head">
              <div class="psec-title-group">
                <span class="psec-bar" aria-hidden="true"></span>
                <h2>精选地标直达</h2>
              </div>
              <div class="carousel-head-controls">
                <span>拖拽或翻页浏览 · 点击卡片直达</span>
                <div class="carousel-nav-group">
                  <button id="spotPrevBtn" class="carousel-nav-btn" type="button" aria-label="上一组地标">‹</button>
                  <button id="spotNextBtn" class="carousel-nav-btn" type="button" aria-label="下一组地标">›</button>
                </div>
              </div>
            </div>
            <div id="portalSpotsCarousel" class="portal-carousel">
              <div class="portal-carousel-track" role="region" aria-label="校园六大地标轮播">
                ${FEATURED_SPOTS.map(
                  (s, i) => `
                  <button class="portal-spot-card spotlight-tile" type="button" data-spot="${s.hash}" data-spot-idx="${i}">
                    <div class="spot-head-row">
                      <span class="spot-tag">${s.tag}</span>
                      <span class="spot-idx">0${i + 1}</span>
                    </div>
                    <div class="spot-sketch-frame">${s.sketch}</div>
                    <strong>${s.title}</strong>
                    <small>${s.desc}</small>
                  </button>
                `
                ).join('')}
              </div>
              <div class="carousel-dots" role="tablist" aria-label="地标分页指示器">
                ${FEATURED_SPOTS.map(
                  (s, i) => `<button type="button" class="carousel-dot${i === 0 ? ' is-active' : ''}" data-dot-idx="${i}" role="tab" aria-selected="${i === 0}" aria-label="定位到${s.title}"></button>`
                ).join('')}
              </div>
            </div>
          </section>

          ${
            mpEnabled
              ? `
          <section aria-label="校园多人联机">
            <div class="psec-head">
              <div class="psec-title-group">
                <span class="psec-bar" aria-hidden="true"></span>
                <h2>校园多人联机</h2>
              </div>
              <span>按需开启 · 零后台流量</span>
            </div>
            <div class="portal-panel portal-mp-card spotlight-tile">
              <div class="portal-mp-main">
                <div class="portal-mp-head">
                  <h3>同游新疆工业学院</h3>
                  <span class="portal-mp-badge">默认离线 · 零后台流量</span>
                </div>
                <p class="portal-mp-desc">
                  进入校园默认保持单机离线运行，不产生任何后台网络请求；需要与同学同伴结伴游览时，可随时一键开启联机大厅或输入私密房间码汇合。
                </p>
                <div class="portal-mp-features" role="list" aria-label="联机特性">
                  <span class="portal-mp-chip" role="listitem">公共大厅 lobby-1..5（每房上限 12 人）</span>
                  <span class="portal-mp-chip" role="listitem">支持自定义私密房间码</span>
                  <span class="portal-mp-chip" role="listitem">步行 / 驾车 / 骑行实时同步与聊天气泡</span>
                </div>
              </div>
              <div class="portal-mp-action">
                <button id="portalEnterMpBtn" class="lg-btn portal-mp-cta" type="button">
                  <span>进入校园 · 开启联机</span>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 5l7 7-7 7"></path></svg>
                </button>
              </div>
            </div>
          </section>`
              : ''
          }

          <section aria-label="操作速览">
            <div class="psec-head">
              <div class="psec-title-group">
                <span class="psec-bar" aria-hidden="true"></span>
                <h2>交互操作速览</h2>
              </div>
              <span>桌面键鼠与移动端触屏自适应</span>
            </div>
            <div class="portal-guide-split">
              <div class="portal-panel portal-guide-panel spotlight-tile">
                <div class="portal-guide-title">桌面端键位</div>
                <div class="portal-keys-list portal-keys-grid">
                  <div class="portal-key-row"><span>移动 / 疾跑</span><kbd>WASD + Shift</kbd></div>
                  <div class="portal-key-row"><span>通用交互（猫/车/天鹅/长椅）</span><kbd>E</kbd></div>
                  <div class="portal-key-row"><span>展开 / 缩放全校地图</span><kbd>M / 滚轮</kbd></div>
                  <div class="portal-key-row"><span>环视 / 锁定鼠标</span><kbd>拖拽 / L</kbd></div>
                  <div class="portal-key-row"><span>跳跃 / 骑行车铃</span><kbd>Space</kbd></div>
                  <div class="portal-key-row"><span>投篮 / 踢球 / 换车</span><kbd>R / Q / V</kbd></div>
                  <div class="portal-key-row"><span>骑行校园单车</span><kbd>B</kbd></div>
                  <div class="portal-key-row"><span>全屏沉浸浏览</span><kbd>F / 沉浸</kbd></div>
                </div>
              </div>
              <div class="portal-panel portal-guide-panel spotlight-tile">
                <div class="portal-guide-title">移动端触屏</div>
                <div class="portal-keys-list">
                  <div class="portal-key-row"><span>左下摇杆</span><kbd>移动 / 轻推步行</kbd></div>
                  <div class="portal-key-row"><span>单指滑屏 / 双指</span><kbd>旋转 / 缩放</kbd></div>
                  <div class="portal-key-row"><span>右侧快捷按钮</span><kbd>交互 / 跳跃 / 冲刺</kbd></div>
                  <div class="portal-key-row"><span>驾车触控踏板</span><kbd>油门 / 刹车 / 转向</kbd></div>
                  <div class="portal-key-row"><span>雷达传送</span><kbd>点击雷达放大传送</kbd></div>
                </div>
              </div>
            </div>
          </section>

          <section aria-label="浏览器内核与运行环境要求">
            <div class="psec-head">
              <div class="psec-title-group">
                <span class="psec-bar" aria-hidden="true"></span>
                <h2>浏览器与运行环境</h2>
              </div>
              <span>离线 WebGL 2 渲染建议</span>
            </div>
            <div class="portal-panel spotlight-tile">
              <div class="portal-compat-top">
                <span class="portal-env-detail">${envInfo.detail}</span>
                <span class="portal-env-badge${envInfo.ok ? '' : ' is-warn'}">${envInfo.label}</span>
              </div>
              <div class="portal-compat-grid">
                <div class="portal-compat-item spotlight-tile">
                  <strong>桌面端（Windows / macOS / Linux）</strong>
                  <span class="portal-compat-ver">Chrome / Edge 114+ · Safari 16.4+ · Firefox 115+</span>
                  <p>建议开启硬件加速，独显设备自动启用影视画质。</p>
                </div>
                <div class="portal-compat-item spotlight-tile">
                  <strong>Android 移动端</strong>
                  <span class="portal-compat-ver">Chrome / Edge / 系统 Chromium 114+</span>
                  <p>微信或 QQ 内置浏览如帧率偏低，可切换系统浏览器打开。</p>
                </div>
                <div class="portal-compat-item spotlight-tile">
                  <strong>iOS / iPadOS 移动端</strong>
                  <span class="portal-compat-ver">iOS / iPadOS 16.4+（Safari 原生内核）</span>
                  <p>完整支持 WebGL 2 渲染，低电量模式建议切至均衡或省电档。</p>
                </div>
              </div>
            </div>
          </section>

          <section aria-label="关于构建者与特别致谢">
            <div class="psec-head">
              <div class="psec-title-group">
                <span class="psec-bar" aria-hidden="true"></span>
                <h2>项目信息与致谢</h2>
              </div>
              <span>开源离线项目</span>
            </div>
            <div class="portal-panel portal-credits-card spotlight-tile">
              <div class="portal-credits-header">
                <div class="portal-credits-identity">
                  <h3>程一峰</h3>
                  <span class="portal-credits-class">测绘工程 202502 班 · 项目作者</span>
                  <button id="portalVerBadgeBtn" class="portal-chip portal-chip-ver" type="button" title="查看更新日志">v1.2.0 ▾</button>
                </div>
                <div class="portal-credits-meta">
                  <span class="portal-chip portal-chip-live"><i aria-hidden="true"></i><span id="portalUptimeText">${initialUptime}</span></span>
                  <span class="portal-chip">2026/12/6 建站</span>
                  <button id="portalGithubCard" class="lg-btn portal-github-cta" type="button" title="访问 GitHub 开源仓库">${GITHUB_ICON_SVG}<span>GitHub 仓库</span></button>
                </div>
              </div>

              <div class="rtabs-scroll">
                <div id="portalCreditsTabs" class="rtabs-list" role="tablist" aria-label="项目信息与致谢切换">
                  <div class="rtabs-indicator" aria-hidden="true"></div>
                  <button type="button" class="rtabs-trigger is-active" role="tab" aria-selected="true" data-rtab="note">作者的话</button>
                  <button type="button" class="rtabs-trigger" role="tab" aria-selected="false" data-rtab="thanks">致谢鸣谢</button>
                  <button type="button" class="rtabs-trigger" role="tab" aria-selected="false" data-rtab="about">项目概况</button>
                </div>
              </div>

              <div class="rtabs-panels">
                <div class="rtabs-panel is-active" role="tabpanel" data-rtab-panel="note">
                  <div class="rtabs-panel-head">
                    <h4>作者的话</h4>
                    <span class="rtabs-panel-tag">开源维护</span>
                  </div>
                  <p>因个人原因，本项目即日起转为不限期更新。项目源码已同步开源至 GitHub，欢迎前往自取、二次开发或共同完善。</p>
                </div>
                <div class="rtabs-panel" role="tabpanel" data-rtab-panel="thanks" hidden>
                  <div class="rtabs-panel-head">
                    <h4>特别致谢 · 唐启尧</h4>
                    <span class="rtabs-panel-tag">测绘 202602 班</span>
                  </div>
                  <p>诚挚感谢 <strong>测绘 202602 班 · 唐启尧</strong> 提供高精度 <strong>3DGS（三维高斯泼溅）</strong>校园实景扫描数据，为全校 1:1 空间测绘与建筑位置对齐奠定了重要基础。</p>
                </div>
                <div class="rtabs-panel" role="tabpanel" data-rtab-panel="about" hidden>
                  <div class="rtabs-panel-head">
                    <h4>新疆工业学院 · 交互式三维数字校园</h4>
                    <span class="rtabs-panel-tag rtabs-panel-tag--blue">纯本地离线</span>
                  </div>
                  <p>由 <strong>测绘工程 202502 班 · 程一峰</strong> 独立搭建，融合校园实测空间坐标、昼夜物理光影与多模式漫游体验，点击右上角或上方按钮即可访问 GitHub 开源仓库。</p>
                </div>
              </div>
            </div>
          </section>
        </div>
      </main>

      <footer class="portal-footer-band spotlight-tile">
        <div class="portal-footer-inner">
          <div class="portal-footer-identity">
            <img class="portal-footer-emblem" src="./assets/emblem-1024.png" alt="新疆工业学院校徽" width="36" height="36" />
            <span class="portal-footer-school">新疆工业学院</span>
            <a class="portal-footer-addr spotlight-tile" href="https://www.amap.com/ssr/place/B0LGDCF7GQ?id=B0LGDCF7GQ&name=%E6%96%B0%E7%96%86%E5%B7%A5%E4%B8%9A%E5%AD%A6%E9%99%A2" target="_blank" rel="noopener noreferrer" title="在高德地图中打开新疆工业学院">${PIN_ICON_SVG}<span>新疆维吾尔自治区和田地区和田县经济新区黄河路 1 号</span><span class="addr-map-badge">高德地图 ↗</span></a>
          </div>
          <div class="portal-links">
            <a class="pnav-item pnav-official" href="https://www.xjut.edu.cn" target="_blank" rel="noopener noreferrer">${GLOBE_ICON_SVG}<span>学校官网</span></a>
            <a class="pnav-item pnav-admissions" href="https://zs.xjut.edu.cn" target="_blank" rel="noopener noreferrer">${ADMISSIONS_ICON_SVG}<span>招生信息网</span></a>
            <button id="portalGithubFooter" class="pnav-item pnav-github" type="button" title="访问 GitHub 开源仓库">${GITHUB_ICON_SVG}<span>GitHub</span></button>
            <button id="portalChangelogFooter" class="pnav-item pnav-updates" type="button">${LOG_ICON_SVG}<span>更新日志</span><span class="pnav-ver">v1.2.0</span></button>
            <button id="portalSponsorFooter" class="pnav-item pnav-sponsor" type="button">${HEART_ICON_SVG}<span>赞赏支持</span></button>
          </div>
        </div>
      </footer>
    </div>
  `;

  const portalRootEl = root.querySelector<HTMLElement>('.portal-root')!;
  const headerEl = root.querySelector<HTMLElement>('#portalHeader')!;
  const sentinelEl = root.querySelector<HTMLElement>('#portalHeroSentinel')!;
  const toastEl = root.querySelector<HTMLElement>('#portalToast')!;
  let toastTimer = 0;

  // Toggle header between frameless transparent (over 4K hero) and solid bar (over light/dark sections)
  if (typeof IntersectionObserver !== 'undefined') {
    const io = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        headerEl.classList.toggle('is-scrolled', !entry.isIntersecting);
      },
      { threshold: 0.05 }
    );
    io.observe(sentinelEl);
  }

  root.querySelector('#portalScrollCue')?.addEventListener('click', () => {
    root.querySelector('#portalContent')?.scrollIntoView({ behavior: 'smooth' });
  });

  const showPortalToast = (msg: string) => {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    toastEl.classList.remove('is-show');
    void toastEl.offsetWidth;
    toastEl.classList.add('is-show');
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toastEl.classList.remove('is-show');
      setTimeout(() => {
        if (!toastEl.classList.contains('is-show')) toastEl.hidden = true;
      }, 260);
    }, 3200);
  };

  const openSponsor = () => {
    if (!sponsorDlg.open) sponsorDlg.showModal();
  };
  const openChangelog = () => {
    if (!changelogDlg.open) changelogDlg.showModal();
  };
  const openGithub = () => {
    if (GITHUB_REPO_URL) {
      window.open(GITHUB_REPO_URL, '_blank', 'noopener,noreferrer');
    } else {
      showPortalToast('GitHub 开源仓库正在整理中，配置仓库链接后即可直达');
    }
  };

  let selectedHour: number | null = 7.2;
  const applyPreferredHour = () => {
    if (selectedHour === null) return;
    const h = selectedHour;
    const trySet = (attempts: number) => {
      const c = (window as unknown as { __campus?: { setHour?: (hr: number) => void } }).__campus;
      if (c?.setHour) {
        c.setHour(h);
      } else if (attempts > 0) {
        setTimeout(() => trySet(attempts - 1), 160);
      }
    };
    setTimeout(() => trySet(35), 240);
  };
  const triggerEnter = (hash?: string) => {
    opts.onEnter(hash);
    applyPreferredHour();
  };

  if (mpEnabled) {
    root.querySelector<HTMLButtonElement>('#portalEnterMpBtn')?.addEventListener('click', () => {
      opts.onEnter({ mode: 'orbit', openMultiplayer: true });
      applyPreferredHour();
    });
  }

  const themeBtn = root.querySelector<HTMLButtonElement>('#portalThemeBtn')!;
  const syncThemeBtn = (pref: ThemePref, animate = false) => {
    if (pref === 'dark') {
      themeBtn.innerHTML = `<span class="dst-icon">${THEME_ICON_DARK}</span><span>暗夜</span>`;
      themeBtn.title = '当前：暗夜主题（点击切至明亮）';
    } else {
      themeBtn.innerHTML = `<span class="dst-icon">${THEME_ICON_LIGHT}</span><span>明亮</span>`;
      themeBtn.title = '当前：明亮主题（点击切至暗夜）';
    }
    if (animate) {
      animateDualStateSwap(themeBtn.querySelector<HTMLElement>('.dst-icon'), 'rotate');
    }
  };
  let curTheme: ThemePref = getStoredTheme();
  applyThemePref(curTheme, false);
  syncThemeBtn(curTheme, false);
  themeBtn.addEventListener('click', (ev) => {
    const nextTheme: ThemePref = curTheme === 'dark' ? 'light' : 'dark';
    curTheme = nextTheme;
    runThemeTransition(ev, () => {
      applyThemePref(nextTheme, true);
      syncThemeBtn(nextTheme, true);
      window.dispatchEvent(new CustomEvent('campus-theme-change'));
    });
  });
  const syncThemeFromExternal = () => {
    const next = getStoredTheme();
    if (next !== curTheme) {
      curTheme = next;
      applyThemePref(curTheme, false);
      syncThemeBtn(curTheme, false);
    }
  };
  window.addEventListener('storage', (ev) => {
    if (ev.key === THEME_STORAGE_KEY) syncThemeFromExternal();
  });
  window.addEventListener('campus-theme-change', syncThemeFromExternal);

  root.querySelector('#portalEmblemBtn')?.addEventListener('click', () => {
    if (!emblemDlg.open) emblemDlg.showModal();
  });
  root.querySelector('#portalSponsorTop')?.addEventListener('click', openSponsor);
  root.querySelector('#portalSponsorBtn')?.addEventListener('click', openSponsor);
  root.querySelector('#portalSponsorFooter')?.addEventListener('click', openSponsor);
  root.querySelector('#portalUpdatesNavBtn')?.addEventListener('click', openChangelog);
  root.querySelector('#portalVerBadgeBtn')?.addEventListener('click', openChangelog);
  root.querySelector('#portalChangelogFooter')?.addEventListener('click', openChangelog);
  root.querySelector('#portalGithubTop')?.addEventListener('click', openGithub);
  root.querySelector('#portalGithubCard')?.addEventListener('click', openGithub);
  root.querySelector('#portalGithubFooter')?.addEventListener('click', openGithub);
  root.querySelector('#portalEnterBtn')?.addEventListener('click', () => triggerEnter());
  root.querySelector('#portalEnterFpsBtn')?.addEventListener('click', () => triggerEnter('#third'));
  // QiuYe-style spotlight hover sheen on architectural cards & info panels
  bindSpotlightTiles(root, '.spotlight-tile');

  // Horizontal gallery carousel with drag-to-scroll, prev/next buttons & animated dots
  const carouselEl = root.querySelector<HTMLElement>('#portalSpotsCarousel');
  const trackEl = carouselEl?.querySelector<HTMLElement>('.portal-carousel-track') ?? null;
  const dotBtns = carouselEl ? Array.from(carouselEl.querySelectorAll<HTMLButtonElement>('.carousel-dot')) : [];
  const spotCards = trackEl ? Array.from(trackEl.querySelectorAll<HTMLButtonElement>('.portal-spot-card')) : [];
  const prevBtn = root.querySelector<HTMLButtonElement>('#spotPrevBtn');
  const nextBtn = root.querySelector<HTMLButtonElement>('#spotNextBtn');
  let curSpotIdx = 0;
  let dragMoved = false;

  const setActiveDot = (idx: number) => {
    curSpotIdx = Math.max(0, Math.min(spotCards.length - 1, idx));
    dotBtns.forEach((d, i) => {
      const on = i === curSpotIdx;
      d.classList.toggle('is-active', on);
      d.setAttribute('aria-selected', String(on));
    });
  };
  const scrollToSpot = (idx: number) => {
    if (!trackEl || !spotCards.length) return;
    const clamped = Math.max(0, Math.min(spotCards.length - 1, idx));
    setActiveDot(clamped);
    const card = spotCards[clamped];
    const targetLeft = card.offsetLeft - trackEl.offsetLeft;
    trackEl.scrollTo({ left: targetLeft, behavior: 'smooth' });
  };

  prevBtn?.addEventListener('click', () => scrollToSpot(curSpotIdx - 1));
  nextBtn?.addEventListener('click', () => scrollToSpot(curSpotIdx + 1));
  dotBtns.forEach((d, i) => d.addEventListener('click', () => scrollToSpot(i)));

  if (trackEl) {
    let scrollRaf = 0;
    trackEl.addEventListener(
      'scroll',
      () => {
        if (scrollRaf) return;
        scrollRaf = requestAnimationFrame(() => {
          scrollRaf = 0;
          const sl = trackEl.scrollLeft;
          let bestIdx = 0;
          let bestDist = Infinity;
          spotCards.forEach((c, i) => {
            const dist = Math.abs(c.offsetLeft - trackEl.offsetLeft - sl);
            if (dist < bestDist) {
              bestDist = dist;
              bestIdx = i;
            }
          });
          setActiveDot(bestIdx);
        });
      },
      { passive: true }
    );

    let dragging = false;
    let startX = 0;
    let startScroll = 0;
    trackEl.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      dragging = true;
      dragMoved = false;
      startX = e.clientX;
      startScroll = trackEl.scrollLeft;
      trackEl.classList.add('is-dragging');
    });
    window.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - startX;
      if (Math.abs(dx) > 8) dragMoved = true;
      trackEl.scrollLeft = startScroll - dx;
    });
    window.addEventListener('pointerup', () => {
      if (!dragging) return;
      dragging = false;
      trackEl.classList.remove('is-dragging');
    });
  }

  root.querySelectorAll<HTMLButtonElement>('[data-spot]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      if (dragMoved) {
        e.preventDefault();
        dragMoved = false;
        return;
      }
      triggerEnter(btn.dataset.spot || undefined);
    });
  });

  // QiuYe UI-style clip-path sliding tab indicator for entry time-of-day selector
  const moodTabsEl = root.querySelector<HTMLElement>('#portalMoodTabs');
  const moodOverlayEl = moodTabsEl?.querySelector<HTMLElement>('.clip-tabs-overlay') ?? null;
  const moodBtns = moodTabsEl ? Array.from(moodTabsEl.querySelectorAll<HTMLButtonElement>('.clip-tab-btn')) : [];
  let activeMoodIdx = 0;

  const syncClipTabs = (idx: number) => {
    activeMoodIdx = Math.max(0, Math.min(moodBtns.length - 1, idx));
    moodBtns.forEach((b, i) => {
      const on = i === activeMoodIdx;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', String(on));
    });
    if (!moodOverlayEl || !moodBtns[activeMoodIdx]) return;
    const oRect = moodOverlayEl.getBoundingClientRect();
    const bRect = moodBtns[activeMoodIdx].getBoundingClientRect();
    if (oRect.width <= 0) {
      const step = 100 / Math.max(1, moodBtns.length);
      const l = activeMoodIdx * step;
      const r = 100 - (activeMoodIdx + 1) * step;
      moodOverlayEl.style.clipPath = `inset(0 ${r.toFixed(2)}% 0 ${l.toFixed(2)}% round 999px)`;
      return;
    }
    const leftPct = Math.max(0, Math.min(100, ((bRect.left - oRect.left) / oRect.width) * 100));
    const rightPct = Math.max(0, Math.min(100, ((oRect.right - bRect.right) / oRect.width) * 100));
    moodOverlayEl.style.clipPath = `inset(0 ${rightPct.toFixed(2)}% 0 ${leftPct.toFixed(2)}% round 999px)`;
  };

  moodBtns.forEach((btn, i) => {
    btn.addEventListener('click', () => {
      syncClipTabs(i);
      const hr = Number(btn.dataset.hour);
      if (Number.isFinite(hr)) selectedHour = hr;
      if (btn.dataset.mood) portalRootEl.dataset.mood = btn.dataset.mood;
    });
  });
  requestAnimationFrame(() => syncClipTabs(activeMoodIdx));
  if (typeof ResizeObserver !== 'undefined' && moodTabsEl) {
    const ro = new ResizeObserver(() => syncClipTabs(activeMoodIdx));
    ro.observe(moodTabsEl);
  }

  // QiuYe UI-inspired Responsive Tabs for Project Info & Acknowledgements
  const creditsTabsEl = root.querySelector<HTMLElement>('#portalCreditsTabs');
  const creditsIndicatorEl = creditsTabsEl?.querySelector<HTMLElement>('.rtabs-indicator') ?? null;
  const creditsTabBtns = creditsTabsEl ? Array.from(creditsTabsEl.querySelectorAll<HTMLButtonElement>('.rtabs-trigger')) : [];
  const creditsPanels = Array.from(root.querySelectorAll<HTMLElement>('.rtabs-panel'));
  let activeCreditsTabIdx = 0;

  const syncCreditsTabs = (idx: number) => {
    activeCreditsTabIdx = Math.max(0, Math.min(creditsTabBtns.length - 1, idx));
    const activeBtn = creditsTabBtns[activeCreditsTabIdx];
    const activeKey = activeBtn?.dataset.rtab || 'note';
    creditsTabBtns.forEach((b, i) => {
      const on = i === activeCreditsTabIdx;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
    });
    creditsPanels.forEach((panel) => {
      const on = panel.dataset.rtabPanel === activeKey;
      panel.hidden = !on;
      panel.classList.toggle('is-active', on);
    });
    if (creditsIndicatorEl && activeBtn) {
      creditsIndicatorEl.style.width = `${activeBtn.offsetWidth}px`;
      creditsIndicatorEl.style.transform = `translateX(${activeBtn.offsetLeft}px)`;
    }
  };

  creditsTabBtns.forEach((btn, i) => {
    btn.addEventListener('click', () => syncCreditsTabs(i));
  });
  requestAnimationFrame(() => syncCreditsTabs(activeCreditsTabIdx));
  if (typeof ResizeObserver !== 'undefined' && creditsTabsEl) {
    const roCredits = new ResizeObserver(() => syncCreditsTabs(activeCreditsTabIdx));
    roCredits.observe(creditsTabsEl);
  }

  const uptimeTextEl = root.querySelector<HTMLElement>('#portalUptimeText');
  let uptimeTimer = 0;
  const tickUptime = () => {
    if (uptimeTextEl) uptimeTextEl.textContent = formatSiteUptime();
  };
  const startUptimeTimer = () => {
    if (uptimeTimer || root.hidden || document.hidden) return;
    tickUptime();
    uptimeTimer = window.setInterval(tickUptime, 1000);
  };
  const stopUptimeTimer = () => {
    if (uptimeTimer) {
      window.clearInterval(uptimeTimer);
      uptimeTimer = 0;
    }
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopUptimeTimer();
    else startUptimeTimer();
  });

  const show = () => {
    const apply = () => {
      document.documentElement.classList.add('portal-active');
      document.body.classList.add('portal-active');
      root.hidden = false;
    };
    if (document.startViewTransition) {
      const vt = document.startViewTransition(apply);
      vt.finished.finally(() => {
        requestAnimationFrame(() => {
          syncClipTabs(activeMoodIdx);
          syncCreditsTabs(activeCreditsTabIdx);
        });
        (root.querySelector('#portalHeading') as HTMLElement | null)?.focus();
      });
    } else {
      apply();
      requestAnimationFrame(() => {
        syncClipTabs(activeMoodIdx);
        syncCreditsTabs(activeCreditsTabIdx);
      });
      (root.querySelector('#portalHeading') as HTMLElement | null)?.focus();
    }
    startUptimeTimer();
  };

  const hide = () => {
    stopUptimeTimer();
    document.documentElement.classList.remove('portal-active');
    document.body.classList.remove('portal-active');
    root.hidden = true;
  };

  document.documentElement.classList.add('portal-active');
  document.body.classList.add('portal-active');
  startUptimeTimer();

  return { show, hide, openSponsor, openChangelog };
}
