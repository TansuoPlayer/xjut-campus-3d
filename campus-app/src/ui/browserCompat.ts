/**
 * 浏览器内核版本与 WebGL 2 运行环境检测（覆盖 Android / iOS / 桌面端）
 * 在用户点击「进入三维校园 / 人物漫游 / 地标直达」时触发，若不满足要求则弹出提示窗口。
 */

export type CompatPlatform = 'android' | 'ios' | 'desktop';
export type CompatStatus = 'ok' | 'warn' | 'block';

export interface BrowserCompatReport {
  status: CompatStatus;
  platform: CompatPlatform;
  platformLabel: string;
  browserName: string;
  kernelLabel: string;
  requiredLabel: string;
  hasWebGL2: boolean;
  gpuShort: string;
  isInAppBrowser: boolean;
  inAppName: string;
  title: string;
  summary: string;
  reasons: string[];
  tips: string[];
  badgeLabel: string;
  badgeDetail: string;
}

const MIN_CHROMIUM = 105;
const MIN_FIREFOX = 110;
const MIN_SAFARI_MAJOR = 16;
const MIN_SAFARI_MINOR = 4;
const WARN_ACCEPTED_KEY = 'campus-compat-warn-accepted';

let cachedReport: BrowserCompatReport | null = null;
let sessionWarnAccepted = (() => {
  try {
    return typeof sessionStorage !== 'undefined' && sessionStorage.getItem(WARN_ACCEPTED_KEY) === '1';
  } catch {
    return false;
  }
})();

function isVersionBelow(major: number, minor: number, reqMajor: number, reqMinor: number): boolean {
  return major < reqMajor || (major === reqMajor && minor < reqMinor);
}

function probeWebGL2(): { hasWebGL2: boolean; gpuRaw: string; gpuShort: string } {
  let hasWebGL2 = false;
  let gpuRaw = '';
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') as WebGL2RenderingContext | null;
    if (gl) {
      hasWebGL2 = true;
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      gpuRaw = String(
        (dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || ''
      );
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    hasWebGL2 = false;
  }
  const gpuShort = gpuRaw
    .replace(/^ANGLE \((.*)\)$/i, '$1')
    .replace(/Direct3D11.*|vs_\d+_\d+.*|OpenGL.*/gi, '')
    .replace(/\s+,/g, ',')
    .trim()
    .slice(0, 32);
  return { hasWebGL2, gpuRaw, gpuShort };
}

function detectInApp(ua: string): { isInApp: boolean; name: string } {
  if (/MicroMessenger/i.test(ua)) return { isInApp: true, name: '微信内置浏览器' };
  if (/QQ\/|MQQBrowser/i.test(ua) && !/Chrome\/1[1-9]\d/i.test(ua)) {
    return { isInApp: true, name: 'QQ 内置浏览器' };
  }
  if (/QQ\//i.test(ua)) return { isInApp: true, name: 'QQ 内置浏览器' };
  if (/Weibo/i.test(ua)) return { isInApp: true, name: '微博内置浏览器' };
  if (/BytedanceWebview|Aweme|Douyin/i.test(ua)) return { isInApp: true, name: '抖音内置浏览器' };
  if (/AlipayClient/i.test(ua)) return { isInApp: true, name: '支付宝内置浏览器' };
  if (/baiduboxapp/i.test(ua)) return { isInApp: true, name: '百度 App 内置浏览器' };
  if (/DingTalk/i.test(ua)) return { isInApp: true, name: '钉钉内置浏览器' };
  return { isInApp: false, name: '' };
}

function detectDesktopBrowserName(ua: string): string {
  if (/Edg\//i.test(ua)) return 'Microsoft Edge';
  if (/OPR\//i.test(ua)) return 'Opera';
  if (/Firefox\//i.test(ua)) return 'Firefox';
  if (/Safari\//i.test(ua) && !/Chrome|Chromium|Edg|OPR/i.test(ua)) return 'Safari';
  if (/Chrome\//i.test(ua)) return 'Chrome';
  if (/Trident|MSIE/i.test(ua)) return 'Internet Explorer';
  if (/Edge\//i.test(ua)) return '旧版 Edge (EdgeHTML)';
  return '桌面浏览器';
}

function detectAndroidBrowserName(ua: string, inAppName: string): string {
  if (inAppName) return inAppName;
  if (/EdgA\//i.test(ua)) return 'Microsoft Edge';
  if (/SamsungBrowser\//i.test(ua)) return '三星浏览器';
  if (/HuaweiBrowser|HMSCore/i.test(ua)) return '华为浏览器';
  if (/MiuiBrowser|XiaoMi/i.test(ua)) return '小米浏览器';
  if (/HeyTapBrowser|OPPO/i.test(ua)) return 'OPPO 浏览器';
  if (/VivoBrowser/i.test(ua)) return 'vivo 浏览器';
  if (/Quark\//i.test(ua)) return '夸克浏览器';
  if (/UCBrowser/i.test(ua)) return 'UC 浏览器';
  if (/Firefox\//i.test(ua)) return 'Firefox';
  if (/OPR\//i.test(ua)) return 'Opera';
  if (/wv\)|; wv\b/i.test(ua)) return 'Android WebView';
  if (/Chrome\//i.test(ua)) return 'Chrome';
  return 'Android 浏览器';
}

export function detectBrowserCompat(forceRefresh = false): BrowserCompatReport {
  if (cachedReport && !forceRefresh) return cachedReport;

  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const maxTouch = typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0;

  const isIPadOSDesktopUA = /Macintosh/i.test(ua) && maxTouch > 1;
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || isIPadOSDesktopUA;
  const isAndroid = !isIOS && /Android/i.test(ua);
  const platform: CompatPlatform = isIOS ? 'ios' : isAndroid ? 'android' : 'desktop';

  let platformLabel = '桌面端';
  if (platform === 'ios') {
    platformLabel = /iPad/i.test(ua) || isIPadOSDesktopUA ? 'iPadOS' : 'iOS 移动端';
  } else if (platform === 'android') {
    platformLabel = 'Android 移动端';
  } else if (/Windows/i.test(ua)) {
    platformLabel = 'Windows 桌面端';
  } else if (/Mac OS X|Macintosh/i.test(ua)) {
    platformLabel = 'macOS 桌面端';
  } else if (/Linux/i.test(ua)) {
    platformLabel = 'Linux 桌面端';
  }

  const inApp = detectInApp(ua);
  const { hasWebGL2, gpuShort } = probeWebGL2();
  const isLegacyIE = /MSIE|Trident|Edge\/\d+/i.test(ua);

  let browserName = '';
  let kernelLabel = '未知内核版本';
  let requiredLabel = '';
  let versionTooOld = false;
  let versionReason = '';

  if (platform === 'ios') {
    requiredLabel = `iOS / iPadOS ${MIN_SAFARI_MAJOR}.${MIN_SAFARI_MINOR}+（Safari 原生内核）`;
    browserName = inApp.isInApp
      ? inApp.name
      : /CriOS\//i.test(ua)
        ? 'Chrome (iOS WebKit)'
        : /EdgiOS\//i.test(ua)
          ? 'Edge (iOS WebKit)'
          : /FxiOS\//i.test(ua)
            ? 'Firefox (iOS WebKit)'
            : 'Safari';

    const iosVerMatch = ua.match(/OS (\d+)[_.](\d+)/i);
    const safariVerMatch = ua.match(/Version\/(\d+)\.(\d+)/i);
    const match = iosVerMatch || safariVerMatch;
    if (match) {
      const major = parseInt(match[1], 10);
      const minor = parseInt(match[2], 10) || 0;
      kernelLabel = `WebKit / iOS ${major}.${minor}`;
      if (isVersionBelow(major, minor, MIN_SAFARI_MAJOR, MIN_SAFARI_MINOR)) {
        versionTooOld = true;
        versionReason = `当前系统 WebKit 版本为 ${major}.${minor}，低于最低要求 ${MIN_SAFARI_MAJOR}.${MIN_SAFARI_MINOR}`;
      }
    } else {
      kernelLabel = 'iOS WebKit';
    }
  } else if (platform === 'android') {
    requiredLabel = `Chromium ${MIN_CHROMIUM}+ / Firefox ${MIN_FIREFOX}+`;
    browserName = detectAndroidBrowserName(ua, inApp.name);

    const chromeMatch = ua.match(/(?:Chrome|Chromium)\/(\d+)/i);
    const firefoxMatch = ua.match(/Firefox\/(\d+)/i);
    if (chromeMatch) {
      const major = parseInt(chromeMatch[1], 10);
      kernelLabel = `Chromium ${major}`;
      if (major < MIN_CHROMIUM) {
        versionTooOld = true;
        versionReason = `当前浏览器 Chromium 内核版本为 ${major}，低于最低要求 ${MIN_CHROMIUM}`;
      }
    } else if (firefoxMatch) {
      const major = parseInt(firefoxMatch[1], 10);
      kernelLabel = `Gecko / Firefox ${major}`;
      if (major < MIN_FIREFOX) {
        versionTooOld = true;
        versionReason = `当前 Firefox 内核版本为 ${major}，低于最低要求 ${MIN_FIREFOX}`;
      }
    }
  } else {
    requiredLabel = `Chrome / Edge ${MIN_CHROMIUM}+ · Safari ${MIN_SAFARI_MAJOR}.${MIN_SAFARI_MINOR}+ · Firefox ${MIN_FIREFOX}+`;
    browserName = detectDesktopBrowserName(ua);

    const chromeMatch = ua.match(/(?:Chrome|Chromium)\/(\d+)/i);
    const firefoxMatch = ua.match(/Firefox\/(\d+)/i);
    const isDesktopSafari = /Safari\//i.test(ua) && !/Chrome|Chromium|Edg|OPR|Firefox/i.test(ua);
    const safariMatch = isDesktopSafari ? ua.match(/Version\/(\d+)\.(\d+)/i) : null;

    if (isLegacyIE) {
      kernelLabel = '旧版 IE / EdgeHTML';
      versionTooOld = true;
      versionReason = '当前浏览器内核已停止维护，无法运行现代 WebGL 2 引擎';
    } else if (chromeMatch) {
      const major = parseInt(chromeMatch[1], 10);
      kernelLabel = `Chromium ${major}`;
      if (major < MIN_CHROMIUM) {
        versionTooOld = true;
        versionReason = `当前 Chromium 内核版本为 ${major}，低于最低要求 ${MIN_CHROMIUM}`;
      }
    } else if (firefoxMatch) {
      const major = parseInt(firefoxMatch[1], 10);
      kernelLabel = `Gecko / Firefox ${major}`;
      if (major < MIN_FIREFOX) {
        versionTooOld = true;
        versionReason = `当前 Firefox 版本为 ${major}，低于最低要求 ${MIN_FIREFOX}`;
      }
    } else if (safariMatch) {
      const major = parseInt(safariMatch[1], 10);
      const minor = parseInt(safariMatch[2], 10) || 0;
      kernelLabel = `Safari ${major}.${minor}`;
      if (isVersionBelow(major, minor, MIN_SAFARI_MAJOR, MIN_SAFARI_MINOR)) {
        versionTooOld = true;
        versionReason = `当前 Safari 版本为 ${major}.${minor}，低于最低要求 ${MIN_SAFARI_MAJOR}.${MIN_SAFARI_MINOR}`;
      }
    }
  }

  const hasCoreApis =
    typeof Promise !== 'undefined' &&
    typeof Float32Array !== 'undefined' &&
    typeof ResizeObserver !== 'undefined';

  const reasons: string[] = [];
  if (!hasWebGL2) {
    reasons.push('当前浏览器未启用或不支持 WebGL 2 图形接口，无法加载三维校园场景。');
  }
  if (versionReason) {
    reasons.push(`${versionReason}，继续进入可能出现白屏、贴图异常或页面闪退。`);
  }
  if (!hasCoreApis) {
    reasons.push('当前浏览器缺少部分现代 Web 运行接口，建议尽快升级。');
  }

  let status: CompatStatus = 'ok';
  if (!hasWebGL2 || isLegacyIE || !hasCoreApis) {
    status = 'block';
  } else if (versionTooOld) {
    status = 'warn';
  }

  const tips: string[] = [];
  if (platform === 'android') {
    if (inApp.isInApp) {
      tips.push(`当前处于${inApp.name}，建议点击右上角「···」选择「在系统浏览器中打开」。`);
    }
    tips.push(`请将手机上的 Chrome、Edge 或系统自带浏览器更新至 Chromium ${MIN_CHROMIUM} 及以上版本。`);
    tips.push('若使用国产手机自带浏览器或 App 内置页，也可在应用商店更新「Android System WebView」。');
  } else if (platform === 'ios') {
    if (inApp.isInApp) {
      tips.push(`当前处于${inApp.name}，建议点击右上角在系统自带 Safari 浏览器中打开。`);
    }
    tips.push(`iOS / iPadOS 上所有浏览器均共享系统内核，请前往「设置 → 通用 → 软件更新」升级至 iOS / iPadOS ${MIN_SAFARI_MAJOR}.${MIN_SAFARI_MINOR} 及以上。`);
  } else {
    tips.push(`请升级至最新版 Chrome / Edge（${MIN_CHROMIUM}+）、Firefox（${MIN_FIREFOX}+）或 macOS Safari（${MIN_SAFARI_MAJOR}.${MIN_SAFARI_MINOR}+）。`);
    if (!hasWebGL2) {
      tips.push('若浏览器已是最新版本，请检查设置中的「使用图形/硬件加速」开关是否已开启，并重启浏览器。');
    }
  }

  let title = '运行环境已就绪';
  let summary = '当前浏览器满足三维校园漫游要求。';
  let badgeLabel = '支持 WebGL 2 硬件加速';
  let badgeDetail = gpuShort ? `当前图形接口：${gpuShort}` : '当前环境满足流畅漫游要求。';

  if (status === 'block') {
    title = '当前浏览器暂不支持进入三维校园';
    summary = '检测到您的浏览器内核过旧或未开启 WebGL 2 硬件加速，请更新或更换浏览器后再体验漫游。';
    badgeLabel = !hasWebGL2 ? '未检测到 WebGL 2' : '浏览器内核版本过低';
    badgeDetail = versionReason || '请升级浏览器或开启硬件加速后再进入三维校园。';
  } else if (status === 'warn') {
    title = '检测到浏览器内核版本偏低';
    summary = '为避免三维场景白屏、卡顿或界面错位，建议先更新浏览器版本后再进入校园漫游。';
    badgeLabel = `${kernelLabel}（建议升级）`;
    badgeDetail = versionReason;
  } else if (inApp.isInApp) {
    badgeLabel = `支持 WebGL 2（${inApp.name}）`;
    badgeDetail = '如遇帧率偏低，建议点击右上角在系统浏览器中打开。';
  }

  cachedReport = {
    status,
    platform,
    platformLabel,
    browserName,
    kernelLabel,
    requiredLabel,
    hasWebGL2,
    gpuShort,
    isInAppBrowser: inApp.isInApp,
    inAppName: inApp.name,
    title,
    summary,
    reasons,
    tips,
    badgeLabel,
    badgeDetail,
  };
  return cachedReport;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * 弹出跨版本兼容的升级提示弹窗（不依赖原生 <dialog>.showModal / :where()，确保旧手机浏览器也能正常弹出）
 * 返回 true 表示用户确认继续尝试进入，返回 false 表示取消/阻断。
 */
export function showBrowserCompatModal(report: BrowserCompatReport): Promise<boolean> {
  return new Promise((resolve) => {
    const existing = document.getElementById('compatModalOverlay');
    if (existing) existing.remove();

    const isBlock = report.status === 'block';
    const overlay = document.createElement('div');
    overlay.id = 'compatModalOverlay';
    overlay.className = 'compat-modal-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'compatModalTitle');

    const iconSvg = isBlock
      ? `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>`
      : `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>`;

    overlay.innerHTML = `
      <div class="compat-modal-card${isBlock ? ' is-block' : ' is-warn'}">
        <div class="compat-modal-head">
          <div class="compat-modal-icon" aria-hidden="true">${iconSvg}</div>
          <div class="compat-modal-head-text">
            <h2 id="compatModalTitle">${escapeHtml(report.title)}</h2>
            <p>${escapeHtml(report.summary)}</p>
          </div>
          <button type="button" class="compat-modal-close" data-compat-close aria-label="关闭提示">✕</button>
        </div>

        <div class="compat-env-box">
          <div class="compat-env-row">
            <span>检测环境</span>
            <strong>${escapeHtml(report.platformLabel)} · ${escapeHtml(report.browserName)}</strong>
          </div>
          <div class="compat-env-row">
            <span>当前内核 / 图形</span>
            <strong>${escapeHtml(report.kernelLabel)} · ${report.hasWebGL2 ? 'WebGL 2 可用' : '无 WebGL 2'}</strong>
          </div>
          <div class="compat-env-row">
            <span>最低建议版本</span>
            <strong>${escapeHtml(report.requiredLabel)}</strong>
          </div>
        </div>

        ${
          report.reasons.length
            ? `<div class="compat-section">
                <div class="compat-section-title">检测到的问题</div>
                <ul class="compat-list compat-list-reasons">
                  ${report.reasons.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}
                </ul>
              </div>`
            : ''
        }

        <div class="compat-section">
          <div class="compat-section-title">升级与处理建议</div>
          <ul class="compat-list">
            ${report.tips.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}
          </ul>
        </div>

        <div class="compat-modal-actions">
          ${
            !isBlock
              ? `<button type="button" class="lg-btn compat-btn-continue" data-compat-continue>仍尝试进入</button>`
              : ''
          }
          <button type="button" class="lg-btn lg-btn-primary compat-btn-ok" data-compat-close>${isBlock ? '我知道了' : '返回升级浏览器'}</button>
        </div>
      </div>
    `;

    let settled = false;
    const finish = (proceed: boolean) => {
      if (settled) return;
      settled = true;
      document.removeEventListener('keydown', onKeyDown);
      overlay.classList.remove('is-open');
      window.setTimeout(() => {
        overlay.remove();
      }, 180);
      resolve(proceed);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        finish(false);
      }
    };

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) finish(false);
    });
    overlay.querySelectorAll('[data-compat-close]').forEach((btn) => {
      btn.addEventListener('click', () => finish(false));
    });
    overlay.querySelector('[data-compat-continue]')?.addEventListener('click', () => {
      sessionWarnAccepted = true;
      try {
        sessionStorage.setItem(WARN_ACCEPTED_KEY, '1');
      } catch {
        // Ignore storage restriction in private browsing
      }
      finish(true);
    });

    document.addEventListener('keydown', onKeyDown);
    document.body.appendChild(overlay);
    // Force layout before adding open class for smooth fade-in
    void overlay.offsetWidth;
    overlay.classList.add('is-open');
    const primaryBtn = overlay.querySelector<HTMLButtonElement>('.compat-btn-ok');
    primaryBtn?.focus();
  });
}

/**
 * 点击进入三维校园前的统一检测门卫：
 * - status === 'ok'：直接放行
 * - status === 'warn'：弹窗提示更新版本；用户点「仍尝试进入」则放行并记住本次会话
 * - status === 'block'：弹窗阻断，返回 false
 */
export async function checkBeforeEnterCampus(): Promise<boolean> {
  const report = detectBrowserCompat();
  if (report.status === 'ok') return true;
  if (report.status === 'warn' && sessionWarnAccepted) return true;
  return await showBrowserCompatModal(report);
}
