import type { CampusControlsApi, VirtualControlKey } from '../gameplay/controls';
import type { IntroState } from '../gameplay/cinematicIntro';
import { QUALITY_PRESETS } from '../engine/deviceProfiler';
import { cameraPresets } from '../world/layout';
import { animateDualStateSwap, CampusHudTour, runThemeTransition } from './uiEffects';
import { isUiModalOrInputActive } from './inputGuards';
import type {
  AvatarGender,
  BuildingInfo,
  CampusContext,
  DeviceProfile,
  OrbitSubMode,
  QualityTier,
  SkyPreset,
  ViewMode,
  WeatherMode,
} from '../world/types';

export interface HudCallbacks {
  onSelectSkyPreset: (preset: SkyPreset) => void;
  onTimeSlider: (hour: number) => void;
  onSelectWeather: (weather: WeatherMode) => void;
  onSelectTier: (tier: QualityTier | 'auto') => void;
  onToggleAvatarGender: () => void;
  onAvatarAction?: (action: 'shoot' | 'kick') => void;
  onToggleBike?: () => void;
  onToggleSit?: () => void;
  onCycleVehicle?: () => void;
  onToggleShaderFx: () => boolean;
  onToggleRealMat?: () => boolean;
  onToggleLeaves?: () => boolean;
  onReplayIntro: () => void;
  onToggleGame: () => void;
  onToggleFullscreen: () => void;
  onToggleAudio?: () => boolean;
  onToggleAudioAmbient?: () => boolean;
  onToggleAudioSfx?: () => boolean;
  onTogglePlannedGhost?: () => boolean;
  onVolumeChange?: (vol: number) => void;
  onUiClick?: () => void;
  onReturnPortal?: () => void;
  onToggleMultiplayer?: () => void;
  onOpenSponsor?: () => void;
  onModalPauseChange?: (paused: boolean) => void;
}

export interface HudMemStats {
  geometries: number;
  textures: number;
  renderW: number;
  renderH: number;
}

export interface HudApi {
  update: (fps: number, frameMs: number, drawCalls: number, triangles: number, memStats?: HudMemStats) => void;
  updateRadar: () => void;
  showToast: (text: string, durationMs?: number) => void;
  setActiveSkyPreset: (preset: SkyPreset) => void;
  setActiveMode: (mode: ViewMode) => void;
  setGameStatus: (text: string | null) => void;
  setStatsVisible: (visible: boolean) => void;
  showInfo: (info: BuildingInfo | null, followState?: { canFollow: boolean; following: boolean; toggle: () => void }) => void;
  syncTierLabel: (tier: QualityTier, isAuto: boolean) => void;
  syncWeatherLabel: (weather: WeatherMode) => void;
  syncAvatarGender: (gender: AvatarGender) => void;
  syncOrbitSubMode: (sub: OrbitSubMode) => void;
  syncShaderFx: (enabled: boolean) => void;
  syncAudioState: (muted: boolean, volume: number, ambientOn?: boolean, sfxOn?: boolean) => void;
  showFlySpeed: (speed: number) => void;
  setIntroState: (state: IntroState) => void;
  setImmersive: (on: boolean) => void;
  isImmersive: () => boolean;
  syncVehicleLabel: (label: string) => void;
  syncBikeState: (on: boolean) => void;
  syncSitState: (on: boolean) => void;
  syncMultiplayerBadge?: (state: { connected: boolean; connecting?: boolean; count: number; cap: number; room: string }) => void;
  setInteractPrompt: (text: string | null) => void;
  toggleFullMap: () => void;
  setMapZoom?: (zoom: number) => void;
  setShuttleBanner?: (text: string | null) => void;
  startTour?: () => void;
  dispose?: () => void;
}

function fmtHour(h: number): string {
  const norm = ((h % 24) + 24) % 24;
  const hh = Math.floor(norm);
  const mm = Math.floor((norm - hh) * 60);
  return `${hh < 10 ? '0' : ''}${hh}:${mm < 10 ? '0' : ''}${mm}`;
}

export function createCampusHud(
  root: HTMLElement,
  ctx: CampusContext,
  controls: CampusControlsApi,
  deviceProfile: DeviceProfile,
  callbacks: HudCallbacks
): HudApi {
  root.innerHTML = `
    <div class="hud-top">
      <div class="hud-top-left">
        <div class="glass-bar">
          <div class="brand-title"><span class="brand-mark" aria-hidden="true"></span><span>新疆工业学院</span></div>
          <div class="popover-wrap">
            <button id="btnPresets" class="pill-btn presets-trigger-btn" type="button" popovertarget="popPresets" aria-haspopup="true" aria-expanded="false"><svg class="presets-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" fill="currentColor" fill-opacity="0.22"></polygon></svg><span>导览</span><span class="presets-caret" aria-hidden="true">▾</span></button>
            <div id="popPresets" class="popover-panel popover-left" popover="auto">
              <button id="btnReplayIntro" class="preset-chip intro-replay-btn" type="button">▶ 一镜到底巡游（55s）</button>
              <div class="preset-grid" id="presetGrid"></div>
            </div>
          </div>
          <button id="btnReturnPortal" class="pill-btn portal-back-btn" type="button" title="返回门户首页">首页</button>
          ${callbacks.onToggleMultiplayer ? '<button id="btnMultiplayer" class="pill-btn mp-trigger-btn" type="button" title="校园联机漫游（默认离线，点击开启）"><span class="mp-dot" aria-hidden="true"></span><span class="mp-lbl">联机</span></button>' : ''}
          <button id="btnOpenSponsor" class="pill-btn icon-pill-btn sponsor-mini-btn" type="button" title="赞赏支持" aria-label="打开赞赏码">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" fill-opacity="0.72" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"></path></svg>
          </button>
          <button id="btnHelp" class="pill-btn icon-pill-btn help-btn" type="button" title="键鼠与触屏帮助" aria-label="查看操作说明">?</button>
        </div>
      </div>

      <div class="hud-top-right">
        <div class="glass-bar">
          <div class="popover-wrap">
            <button id="btnTier" class="tier-badge" type="button" popovertarget="popTier" aria-haspopup="menu" aria-expanded="false" title="选择画质档位"></button>
            <div id="popTier" class="popover-panel popover-right tier-popover" popover="auto">
              <div class="tier-menu" focusgroup="menu nomemory" aria-labelledby="btnTier">
                <button type="button" class="tier-opt" role="menuitemradio" aria-checked="true" data-tier="auto">自动推荐 (${QUALITY_PRESETS[deviceProfile.tier].label})</button>
                <button type="button" class="tier-opt" role="menuitemradio" aria-checked="false" data-tier="ultra">影视（4K 柔影 / 接触暗化）</button>
                <button type="button" class="tier-opt" role="menuitemradio" aria-checked="false" data-tier="high">高画质（2K 阴影 / HDR 光影）</button>
                <button type="button" class="tier-opt" role="menuitemradio" aria-checked="false" data-tier="medium">均衡（1K 阴影 / 流畅高帧）</button>
                <button type="button" class="tier-opt" role="menuitemradio" aria-checked="false" data-tier="low">省电（轻量直出 / 极速）</button>
              </div>
            </div>
          </div>
          <div class="popover-wrap">
            <button id="btnSky" class="pill-btn on" type="button" popovertarget="popSky" aria-haspopup="menu" aria-expanded="false">清晨 ▾</button>
            <div id="popSky" class="popover-panel popover-right sky-popover" popover="auto">
              <div class="sky-menu" focusgroup="menu nomemory" aria-labelledby="btnSky">
                <button type="button" class="tier-opt sky-opt on" role="menuitemradio" aria-checked="true" data-sky="dawn">清晨朝霞</button>
                <button type="button" class="tier-opt sky-opt" role="menuitemradio" aria-checked="false" data-sky="day">晴午日照</button>
                <button type="button" class="tier-opt sky-opt" role="menuitemradio" aria-checked="false" data-sky="sunset">黄昏暮色</button>
                <button type="button" class="tier-opt sky-opt" role="menuitemradio" aria-checked="false" data-sky="night">星夜华灯</button>
                <button type="button" class="tier-opt sky-opt" role="menuitemradio" aria-checked="false" data-sky="auto">昼夜循环</button>
              </div>
            </div>
          </div>
          <div class="popover-wrap">
            <button id="btnWeather" class="pill-btn" type="button" popovertarget="popWeather" aria-haspopup="menu" aria-expanded="false" title="切换校园天气">晴空 ▾</button>
            <div id="popWeather" class="popover-panel popover-right weather-popover" popover="auto">
              <div class="weather-menu" focusgroup="menu nomemory" aria-labelledby="btnWeather">
                <button type="button" class="tier-opt weather-opt on" role="menuitemradio" aria-checked="true" data-weather="clear">晴空</button>
                <button type="button" class="tier-opt weather-opt" role="menuitemradio" aria-checked="false" data-weather="snow">初雪</button>
                <button type="button" class="tier-opt weather-opt" role="menuitemradio" aria-checked="false" data-weather="sandstorm">和田沙暴</button>
              </div>
            </div>
          </div>
          <div class="popover-wrap">
            <button id="btnSettings" class="pill-btn" type="button" popovertarget="popSettings" aria-haspopup="true" aria-expanded="false">设置</button>
            <div id="popSettings" class="popover-panel popover-right" popover="auto">
              <div class="setting-row setting-theme-row">
                <span>界面风格</span>
                <div class="hud-theme-seg" role="group" aria-label="界面主题切换">
                  <button type="button" class="hud-theme-btn" data-hud-theme="light">浅色</button>
                  <button type="button" class="hud-theme-btn" data-hud-theme="dark">深色</button>
                </div>
              </div>
              <div class="setting-row">
                <span>时刻 <strong id="clockVal">07:12</strong></span>
                <input id="rangeTime" type="range" min="0" max="24" step="0.25" value="7.2" aria-label="时刻调节" />
              </div>
              <div class="setting-row">
                <span>人流密度</span>
                <input id="rangeDensity" type="range" min="0.2" max="1" step="0.1" value="1" aria-label="人流密度调节" />
              </div>
              <div class="setting-row">
                <span class="setting-vol-meta">音效 <strong id="volVal">95%</strong></span>
                <input id="rangeVolume" type="range" min="0" max="1" step="0.05" value="0.95" aria-label="音效音量调节" />
                <button id="btnAudio" class="preset-chip audio-mini-btn dst-btn on" type="button" aria-pressed="true" title="开启或静音全部音效"><span class="dst-icon">🔊</span><span>开</span></button>
              </div>
              <div class="setting-row">
                <span>画质档位</span>
                <select id="selTier" class="tier-select" aria-label="画质档位选择">
                  <option value="auto">自动 (${QUALITY_PRESETS[deviceProfile.tier].label})</option>
                  <option value="ultra">影视 (Ultra)</option>
                  <option value="high">高画质 (High)</option>
                  <option value="medium">均衡 (Medium)</option>
                  <option value="low">省电 (Low)</option>
                </select>
              </div>
              <div class="setting-actions">
                <button id="actShaderFx" class="preset-chip on" type="button" aria-pressed="true">光影增强: 开</button>
                <button id="actRealMat" class="preset-chip on" type="button" aria-pressed="true" title="开关北大门/图书馆写真石材、静态校园实景反射与玻璃纵深">写实材质光影: 开</button>
                <button id="actLeaves" class="preset-chip on" type="button" aria-pressed="true" title="开关校园地面落叶与飘落叶粒子">落叶效果: 开</button>
                <button id="actAvatarGender" class="preset-chip on" type="button">主角: 运动型</button>
                <button id="actLabels" class="preset-chip on" type="button" aria-pressed="true">建筑标签: 开</button>
                <button id="actAudioAmbient" class="preset-chip on" type="button" aria-pressed="true">环境自然音: 开</button>
                <button id="actAudioSfx" class="preset-chip on" type="button" aria-pressed="true">脚步车声: 开</button>
                <button id="actGhost" class="preset-chip" type="button" aria-pressed="false">规划虚影: 关</button>
                <button id="actStats" class="preset-chip" type="button" aria-pressed="false">性能监测</button>
                <button id="actFull" class="preset-chip" type="button">全屏显示</button>
                <button id="actTour" class="preset-chip" type="button">界面引导</button>
                <button id="actHelp" class="preset-chip" type="button">操作说明</button>
              </div>
            </div>
          </div>
          <button id="btnImmersive" class="pill-btn immersive-btn" type="button" title="隐藏全部界面并进入全屏沉浸浏览"><span class="fs-label">沉浸</span></button>
        </div>
      </div>
    </div>

    <div class="dock-bottom">
      <div class="glass-bar">
        <button class="pill-btn on" data-mode="orbit" type="button">全景</button>
        <button class="pill-btn" data-mode="fps" type="button">漫步</button>
        <button class="pill-btn" data-mode="third" type="button">人物</button>
        <button class="pill-btn" data-mode="drive" type="button">驾车</button>
        <button id="btnGame" class="pill-btn" type="button">打卡</button>
        <span id="panToolSep" class="dock-sep" aria-hidden="true"></span>
        <button id="btnSpectatorToggle" class="pill-btn dst-btn on" type="button" title="切换 MC 旁观自由飞行或轨道俯瞰视角">旁观飞行</button>
        <button id="btnPointerLock" class="pill-btn" type="button" title="锁定鼠标准星自由飞行（快捷键 L，按 Esc 解锁）">锁定鼠标</button>
        <button id="btnPanTool" class="pill-btn pan-tool-btn dst-btn" type="button" title="切换左键旋转或左键平移视角（亦可用右键/中键/WASD平移）">视角: 旋转</button>
      </div>
    </div>

    <div id="flySpeedToast" class="fly-speed-toast" aria-live="polite"></div>

    <div id="introHint" class="intro-hint" aria-live="polite"></div>
    <button id="btnExitImmersive" class="exit-immersive-btn" type="button" aria-label="退出全屏沉浸模式">退出沉浸 (Esc)</button>

    <div id="minimapWrap" class="minimap-wrap">
      <div class="minimap-top-tools">
        <div id="mapZoomBar" class="map-zoom-bar" aria-label="地图缩放控制">
          <button id="btnMapZoomOut" class="map-zoom-btn" type="button" title="缩小地图">−</button>
          <span id="mapZoomVal" class="map-zoom-val">1.0×</span>
          <button id="btnMapZoomIn" class="map-zoom-btn" type="button" title="放大地图">+</button>
          <button id="btnMapZoomReset" class="map-zoom-btn" type="button" title="重置视图">1×</button>
        </div>
        <button id="btnMinimapToggle" class="tier-badge minimap-toggle" type="button" aria-expanded="true">雷达</button>
      </div>
      <div class="minimap-row">
        <button id="btnMapExpand" class="map-expand-key" type="button" title="展开/收起全校地图 (快捷键 M)"><kbd>M</kbd> 地图</button>
        <div id="minimapShell" class="minimap-shell">
          <canvas id="minimapCanvas" class="minimap-canvas" width="440" height="440" aria-label="圆形实时雷达，按 M 或点击放大全校地图支持缩放与传送"></canvas>
        </div>
      </div>
    </div>

    <div id="shuttleBanner" class="shuttle-banner" hidden></div>
    <div id="interactPrompt" class="interact-prompt" hidden></div>

    <aside id="sideActionDock" class="side-action-dock" aria-label="快捷动作栏">
      <button id="btnSideActionToggle" class="side-action-toggle dst-btn" type="button" aria-expanded="true" aria-label="展开或收起快捷动作栏" title="收起快捷动作"><span class="dst-icon">▾</span></button>
      <div class="side-action-body">
        <div id="sportsActionBar" class="side-action-group" aria-label="人物互动动作">
          <button type="button" class="pill-btn side-act-btn" data-sport-act="shoot" title="快捷键 R"><span>🏀</span><span>投篮</span><kbd>R</kbd></button>
          <button type="button" class="pill-btn side-act-btn" data-sport-act="kick" title="快捷键 Q"><span>⚽</span><span>踢球</span><kbd>Q</kbd></button>
          <button type="button" class="pill-btn side-act-btn" id="btnBikeToggle" title="快捷键 B"><span>🚲</span><span>骑行</span><kbd>B</kbd></button>
        </div>
        <div id="driveVehicleBar" class="side-action-group" aria-label="切换校园车辆">
          <button type="button" class="pill-btn side-act-btn" id="btnVehicleCycle" title="快捷键 V"><span>🏎️</span><span>换车</span><kbd>V</kbd></button>
        </div>
      </div>
    </aside>

    <div id="touchWalkHud" class="touch-walk-hud" aria-label="触屏人物动作控制">
      <div class="touch-walk-row">
        <button type="button" class="touch-ctrl-btn touch-act-pill" id="btnTouchBike" aria-label="骑行或停放单车">🚲 单车</button>
        <button type="button" class="touch-ctrl-btn touch-sport-btn" data-sport-act="shoot" aria-label="投篮">🏀 投篮</button>
        <button type="button" class="touch-ctrl-btn touch-sport-btn" data-sport-act="kick" aria-label="踢球">⚽ 踢球</button>
      </div>
      <div class="touch-walk-row touch-walk-row--wide">
        <button type="button" class="touch-ctrl-btn touch-aux-btn" data-vctrl="sprint" aria-label="冲刺奔跑">⚡ 冲刺</button>
        <button type="button" class="touch-ctrl-btn touch-jump-btn" data-vctrl="jump" aria-label="跳跃或车铃">⬆ 跳跃</button>
      </div>
    </div>

    <div id="touchDriveHud" class="touch-drive-hud" aria-label="触屏驾驶控制">
      <div class="touch-drive-left">
        <button type="button" class="touch-ctrl-btn touch-steer-btn" data-vctrl="steerLeft" aria-label="向左转向">◀</button>
        <button type="button" class="touch-ctrl-btn touch-steer-btn" data-vctrl="steerRight" aria-label="向右转向">▶</button>
      </div>
      <div class="touch-drive-right-wrap">
        <button type="button" class="touch-ctrl-btn touch-act-pill touch-car-switch" id="btnTouchVehicle" aria-label="切换车型">🚗 换车</button>
        <div class="touch-drive-right">
          <button type="button" class="touch-ctrl-btn touch-aux-btn" data-vctrl="boost" aria-label="加速">加速</button>
          <button type="button" class="touch-ctrl-btn touch-aux-btn" data-vctrl="handbrake" aria-label="手刹">手刹</button>
          <button type="button" class="touch-ctrl-btn touch-brake-btn" data-vctrl="brake" aria-label="刹车倒车">刹车</button>
          <button type="button" class="touch-ctrl-btn touch-gas-btn" data-vctrl="throttle" aria-label="油门前进">油门</button>
        </div>
      </div>
    </div>

    <div id="touchFlightHud" class="touch-flight-hud" aria-label="触屏飞行升降控制">
      <button type="button" class="touch-ctrl-btn touch-alt-btn" data-vctrl="flyUp" aria-label="上升">上升 ↑</button>
      <button type="button" class="touch-ctrl-btn touch-alt-btn" data-vctrl="flyDown" aria-label="下降">下降 ↓</button>
    </div>

    <div id="infoCard" class="info-card">
      <button id="infoClose" class="info-close" type="button" aria-label="关闭建筑简介">×</button>
      <h3 id="infoTitle"></h3>
      <span id="infoTag" class="info-tag"></span>
      <p id="infoDesc"></p>
      <button id="infoFollow" class="pill-btn on" style="display:none;margin-top:10px" type="button">跟随</button>
    </div>

    <div id="gameHud" class="game-hud"></div>
    <div id="statsBox" class="stats-box"></div>

    <dialog id="helpModal" class="campus-dialog" closedby="any" aria-labelledby="helpTitle">
      <div class="help-card">
        <div class="help-header">
          <div>
            <h1 id="helpTitle">操作指南</h1>
            <p class="help-sub">新疆工业学院 3D 校园 · 键鼠与触屏交互速览</p>
          </div>
          <form method="dialog">
            <button id="helpCloseTop" class="help-close-x" type="submit" aria-label="关闭帮助">×</button>
          </form>
        </div>
        <div class="help-grid">
          <div class="help-item">
            <div class="help-item-title"><span>🚶</span>漫步与互动</div>
            <p><kbd>WASD</kbd> 移动 · <kbd>Shift</kbd> 疾跑 · <kbd>Space</kbd> 跳跃 · <kbd>E</kbd> 通用交互（猫/跑车/喂天鹅/观光车/长椅） · <kbd>R</kbd> 投篮 · <kbd>Q</kbd> 踢球 · <kbd>B</kbd> 骑行 · <kbd>C</kbd> 入座</p>
          </div>
          <div class="help-item">
            <div class="help-item-title"><span>🕊️</span>自由飞行</div>
            <p><kbd>WASD</kbd> 飞行 · <kbd>Space</kbd> 升空 · <kbd>Shift</kbd> 下降 · <kbd>Ctrl</kbd> 加速 · 滚轮调速 · 拖拽环视 · <kbd>L</kbd> 锁定鼠标</p>
          </div>
          <div class="help-item">
            <div class="help-item-title"><span>🚗</span>校园驾车</div>
            <p><kbd>W/S</kbd> 油门/倒车 · <kbd>A/D</kbd> 转向 · <kbd>Shift</kbd> 加速 · <kbd>Space</kbd> 手刹 · <kbd>V</kbd> 切换 4 款车型（含红色敞篷跑车）</p>
          </div>
          <div class="help-item">
            <div class="help-item-title"><span>🧭</span>轨道与雷达</div>
            <p>底栏切轨道俯瞰（左键旋转 / 滚轮缩放 / 右键平移）· 按 <kbd>M</kbd> 展开全校地图并支持缩放一键传送</p>
          </div>
          <div class="help-item">
            <div class="help-item-title"><span>📱</span>移动端触屏</div>
            <p>左下摇杆移动 · 单指滑屏转视角 · 双指缩放 · 右侧按钮跳跃/冲刺/投篮/踢球</p>
          </div>
          <div class="help-item">
            <div class="help-item-title"><span>🎬</span>开场巡游</div>
            <p>55 秒一镜到底 · <kbd>Space</kbd> 暂停 · 任意移动或 <kbd>Esc</kbd> 立即接管 · 右上角支持全屏沉浸</p>
          </div>
        </div>
        <div class="help-device-row">
          <span>当前运行环境</span>
          <code>${deviceProfile.reasonLabel} (${deviceProfile.isWeChat ? '微信WebView' : deviceProfile.isMobile ? '移动端' : '桌面端'}) · ${deviceProfile.gpuName}</code>
        </div>
        <div class="help-footer help-footer-split">
          <button id="btnStartTour" class="pill-btn help-tour-btn" type="button">✦ 开启界面引导</button>
          <form method="dialog" style="flex:1">
            <button id="helpClose" class="pill-btn on dialog-close-btn" autofocus>我知道了</button>
          </form>
        </div>
      </div>
    </dialog>
  `;

  const btnTier = root.querySelector('#btnTier') as HTMLButtonElement;
  const popTier = root.querySelector('#popTier') as HTMLDivElement;
  const tierMenu = root.querySelector('.tier-menu') as HTMLDivElement;
  const tierOpts = Array.from(root.querySelectorAll<HTMLButtonElement>('.tier-opt'));
  const btnSky = root.querySelector('#btnSky') as HTMLButtonElement;
  const popSky = root.querySelector('#popSky') as HTMLDivElement;
  const skyMenu = root.querySelector('.sky-menu') as HTMLDivElement;
  const btnPresets = root.querySelector('#btnPresets') as HTMLButtonElement;
  const popPresets = root.querySelector('#popPresets') as HTMLDivElement;
  const presetGrid = root.querySelector('#presetGrid') as HTMLDivElement;
  const btnWeather = root.querySelector('#btnWeather') as HTMLButtonElement;
  const popWeather = root.querySelector('#popWeather') as HTMLDivElement;
  const weatherMenu = root.querySelector('.weather-menu') as HTMLDivElement;
  const btnAudio = root.querySelector('#btnAudio') as HTMLButtonElement;
  const btnSettings = root.querySelector('#btnSettings') as HTMLButtonElement;
  const popSettings = root.querySelector('#popSettings') as HTMLDivElement;
  const rangeTime = root.querySelector('#rangeTime') as HTMLInputElement;
  const clockVal = root.querySelector('#clockVal') as HTMLElement;
  const rangeDensity = root.querySelector('#rangeDensity') as HTMLInputElement;
  const rangeVolume = root.querySelector('#rangeVolume') as HTMLInputElement;
  const volVal = root.querySelector('#volVal') as HTMLElement;
  const selTier = root.querySelector('#selTier') as HTMLSelectElement;
  const actAvatarGender = root.querySelector('#actAvatarGender') as HTMLButtonElement;
  const actShaderFx = root.querySelector('#actShaderFx') as HTMLButtonElement;
  const actRealMat = root.querySelector('#actRealMat') as HTMLButtonElement;
  const actLeaves = root.querySelector('#actLeaves') as HTMLButtonElement;
  const btnReplayIntro = root.querySelector('#btnReplayIntro') as HTMLButtonElement;
  const actLabels = root.querySelector('#actLabels') as HTMLButtonElement;
  const actAudioAmbient = root.querySelector('#actAudioAmbient') as HTMLButtonElement;
  const actAudioSfx = root.querySelector('#actAudioSfx') as HTMLButtonElement;
  const actGhost = root.querySelector('#actGhost') as HTMLButtonElement;
  const actStats = root.querySelector('#actStats') as HTMLButtonElement;
  const actFull = root.querySelector('#actFull') as HTMLButtonElement;
  const actTour = root.querySelector('#actTour') as HTMLButtonElement;
  const actHelp = root.querySelector('#actHelp') as HTMLButtonElement;
  const btnStartTour = root.querySelector('#btnStartTour') as HTMLButtonElement;
  const btnGame = root.querySelector('#btnGame') as HTMLButtonElement;
  const minimap = root.querySelector('#minimapCanvas') as HTMLCanvasElement;
  const minimapShell = root.querySelector('#minimapShell') as HTMLDivElement;
  const btnMinimapToggle = root.querySelector('#btnMinimapToggle') as HTMLButtonElement;
  const btnMapExpand = root.querySelector('#btnMapExpand') as HTMLButtonElement;
  const mapZoomVal = root.querySelector('#mapZoomVal') as HTMLSpanElement;
  const btnMapZoomIn = root.querySelector('#btnMapZoomIn') as HTMLButtonElement;
  const btnMapZoomOut = root.querySelector('#btnMapZoomOut') as HTMLButtonElement;
  const btnMapZoomReset = root.querySelector('#btnMapZoomReset') as HTMLButtonElement;
  const shuttleBannerEl = root.querySelector('#shuttleBanner') as HTMLDivElement;
  const interactPromptEl = root.querySelector('#interactPrompt') as HTMLDivElement;
  const touchDriveHud = root.querySelector('#touchDriveHud') as HTMLDivElement;
  const touchFlightHud = root.querySelector('#touchFlightHud') as HTMLDivElement;
  const touchWalkHud = root.querySelector('#touchWalkHud') as HTMLDivElement;
  const sideActionDock = root.querySelector('#sideActionDock') as HTMLElement;
  const btnSideActionToggle = root.querySelector('#btnSideActionToggle') as HTMLButtonElement;
  const sportsActionBar = root.querySelector('#sportsActionBar') as HTMLDivElement;
  const btnBikeToggle = root.querySelector('#btnBikeToggle') as HTMLButtonElement;
  const driveVehicleBar = root.querySelector('#driveVehicleBar') as HTMLDivElement;
  const btnVehicleCycle = root.querySelector('#btnVehicleCycle') as HTMLButtonElement;
  const btnTouchBike = root.querySelector('#btnTouchBike') as HTMLButtonElement | null;
  const btnTouchVehicle = root.querySelector('#btnTouchVehicle') as HTMLButtonElement | null;
  const vctrlBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-vctrl]'));
  const sportBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-sport-act]'));
  const infoCard = root.querySelector('#infoCard') as HTMLDivElement;
  const infoTitle = root.querySelector('#infoTitle') as HTMLElement;
  const infoTag = root.querySelector('#infoTag') as HTMLElement;
  const infoDesc = root.querySelector('#infoDesc') as HTMLElement;
  const infoFollow = root.querySelector('#infoFollow') as HTMLButtonElement;
  const infoClose = root.querySelector('#infoClose') as HTMLButtonElement;
  const gameHud = root.querySelector('#gameHud') as HTMLDivElement;
  const statsBox = root.querySelector('#statsBox') as HTMLDivElement;
  const helpModal = root.querySelector('#helpModal') as HTMLDialogElement;
  const btnReturnPortal = root.querySelector('#btnReturnPortal') as HTMLButtonElement | null;
  const btnMultiplayer = root.querySelector('#btnMultiplayer') as HTMLButtonElement | null;
  const btnOpenSponsor = root.querySelector('#btnOpenSponsor') as HTMLButtonElement | null;
  const btnHelp = root.querySelector('#btnHelp') as HTMLButtonElement;
  const btnSpectatorToggle = root.querySelector('#btnSpectatorToggle') as HTMLButtonElement;
  const btnPointerLock = root.querySelector('#btnPointerLock') as HTMLButtonElement;
  const btnPanTool = root.querySelector('#btnPanTool') as HTMLButtonElement;
  const panToolSep = root.querySelector('#panToolSep') as HTMLSpanElement;
  const btnImmersive = root.querySelector('#btnImmersive') as HTMLButtonElement;
  const btnExitImmersive = root.querySelector('#btnExitImmersive') as HTMLButtonElement;
  const flySpeedToast = root.querySelector('#flySpeedToast') as HTMLDivElement;
  const introHint = root.querySelector('#introHint') as HTMLDivElement;

  const skyBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-sky]'));
  const weatherBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-weather]'));
  const modeBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-mode]'));
  const hudThemeBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-hud-theme]'));
  const ensureInitThemeSynced = () => {
    const curAttr = document.documentElement.dataset.theme;
    if (curAttr === 'auto') return;
    let pref: 'light' | 'dark' | null =
      curAttr === 'dark' || curAttr === 'light' ? curAttr : null;
    if (!pref) {
      try {
        const s = localStorage.getItem('campus-theme');
        if (s === 'dark' || s === 'light') pref = s;
      } catch {
        // ignore storage restrictions
      }
    }
    if (!pref) {
      try {
        pref = window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
      } catch {
        pref = 'light';
      }
    }
    document.documentElement.dataset.theme = pref;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
    if (meta) meta.setAttribute('content', pref);
  };
  ensureInitThemeSynced();
  const syncHudThemeBtns = () => {
    const cur = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
    const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
    if (document.documentElement.dataset.theme !== 'auto' && meta && meta.getAttribute('content') !== cur) {
      meta.setAttribute('content', cur);
    }
    hudThemeBtns.forEach((b) => b.classList.toggle('active', b.dataset.hudTheme === cur));
  };
  syncHudThemeBtns();
  hudThemeBtns.forEach((b) => {
    b.addEventListener('click', (ev) => {
      const mode = b.dataset.hudTheme === 'dark' ? 'dark' : 'light';
      runThemeTransition(ev, () => {
        const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
        if (meta) meta.setAttribute('content', mode);
        document.documentElement.dataset.theme = mode;
        try {
          localStorage.setItem('campus-theme', mode);
        } catch {
          // ignore storage restrictions
        }
        syncHudThemeBtns();
        window.dispatchEvent(new CustomEvent('campus-theme-change'));
      });
      callbacks.onUiClick?.();
    });
  });
  const hudCleanups: Array<() => void> = [];
  const onWin = <K extends keyof WindowEventMap>(type: K, fn: (e: WindowEventMap[K]) => void) => {
    window.addEventListener(type, fn);
    hudCleanups.push(() => window.removeEventListener(type, fn));
  };
  const onDoc = <K extends keyof DocumentEventMap>(type: K, fn: (e: DocumentEventMap[K]) => void) => {
    document.addEventListener(type, fn);
    hudCleanups.push(() => document.removeEventListener(type, fn));
  };
  onWin('storage', (ev) => {
    if (ev.key === 'campus-theme') syncHudThemeBtns();
  });
  window.addEventListener('campus-theme-change', syncHudThemeBtns);
  hudCleanups.push(() => window.removeEventListener('campus-theme-change', syncHudThemeBtns));

  const hasNativePopover = typeof HTMLElement !== 'undefined' && 'popover' in HTMLElement.prototype;
  const supportsAnchorArea =
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    CSS.supports('anchor-name', '--a') &&
    CSS.supports('position-area', 'block-end');

  const popoverPairs: Array<{ btn: HTMLButtonElement; pop: HTMLDivElement; align: 'left' | 'right' }> = [
    { btn: btnTier, pop: popTier, align: 'left' },
    { btn: btnPresets, pop: popPresets, align: 'left' },
    { btn: btnSky, pop: popSky, align: 'right' },
    { btn: btnWeather, pop: popWeather, align: 'right' },
    { btn: btnSettings, pop: popSettings, align: 'right' },
  ];

  const placePopover = (btn: HTMLElement, pop: HTMLElement, align: 'left' | 'right') => {
    const br = btn.getBoundingClientRect();
    const pr = pop.getBoundingClientRect();
    const popW = pr.width || pop.offsetWidth || 248;
    const popH = pr.height || pop.offsetHeight || 180;
    const rawLeft = align === 'right' ? br.right - popW : br.left;
    const left = Math.max(10, Math.min(rawLeft, window.innerWidth - popW - 10));
    const maxTop = Math.max(10, window.innerHeight - popH - 10);
    const top = br.bottom + 8 + popH > window.innerHeight - 10 && br.top - popH - 8 >= 10 ? br.top - popH - 8 : Math.min(br.bottom + 8, maxTop);
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
    pop.style.right = 'auto';
    pop.style.bottom = 'auto';
    pop.style.margin = '0';
  };

  const closePopover = (el: HTMLElement) => {
    el.classList.remove('open');
    if (hasNativePopover) {
      try {
        (el as HTMLElement & { hidePopover?: () => void }).hidePopover?.();
      } catch {
        // Ignore if popover is already closed
      }
    }
  };

  // Populate compact high-contrast camera presets
  const presetBtns: HTMLButtonElement[] = [];
  cameraPresets.forEach((p) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'preset-chip' + (p.label === '北门' ? ' on' : '');
    b.textContent = p.label;
    b.onclick = () => {
      presetBtns.forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
      callbacks.onUiClick?.();
      controls.flyTo(p.x, p.z, p.dist, p.pitch, p.yaw);
      closePopover(popPresets);
    };
    presetBtns.push(b);
    presetGrid.appendChild(b);
  });

  if (!hasNativePopover) {
    const syncFallbackAria = () => {
      popoverPairs.forEach(({ btn, pop }) => btn.setAttribute('aria-expanded', String(pop.classList.contains('open'))));
    };
    popoverPairs.forEach(({ btn, pop, align }) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const willOpen = !pop.classList.contains('open');
        popoverPairs.forEach((p) => {
          if (p.pop !== pop) p.pop.classList.remove('open');
        });
        pop.classList.toggle('open', willOpen);
        if (willOpen) placePopover(btn, pop, align);
        syncFallbackAria();
      };
    });
    onDoc('click', (e) => {
      const t = e.target as Node;
      popoverPairs.forEach(({ btn, pop }) => {
        if (!pop.contains(t) && t !== btn) pop.classList.remove('open');
      });
      syncFallbackAria();
    });
    onWin('resize', () => {
      popoverPairs.forEach(({ btn, pop, align }) => {
        if (pop.classList.contains('open')) placePopover(btn, pop, align);
      });
    });
  } else {
    popoverPairs.forEach(({ btn, pop, align }) => {
      pop.addEventListener('toggle', () => {
        let open = false;
        try {
          open = pop.matches(':popover-open');
        } catch {
          open = pop.classList.contains('open');
        }
        btn.setAttribute('aria-expanded', String(open));
        if (open && !supportsAnchorArea) placePopover(btn, pop, align);
      });
    });
    if (!supportsAnchorArea) {
      onWin('resize', () => {
        popoverPairs.forEach(({ btn, pop, align }) => {
          let open = false;
          try {
            open = pop.matches(':popover-open');
          } catch {
            open = pop.classList.contains('open');
          }
          if (open) placePopover(btn, pop, align);
        });
      });
    }
  }

  const bindMenuKeys = (menu: HTMLElement, opts: HTMLButtonElement[]) => {
    if ('focusGroup' in HTMLElement.prototype) return;
    menu.setAttribute('role', 'menu');
    menu.addEventListener('keydown', (e) => {
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
      const cur = opts.indexOf(document.activeElement as HTMLButtonElement);
      const next =
        e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? opts.length - 1
            : ((cur < 0 ? 0 : cur) + (e.key === 'ArrowUp' ? -1 : 1) + opts.length) % opts.length;
      e.preventDefault();
      e.stopPropagation();
      opts[next]?.focus({ preventScroll: true });
    });
  };
  bindMenuKeys(tierMenu, tierOpts);
  bindMenuKeys(skyMenu, skyBtns);
  bindMenuKeys(weatherMenu, weatherBtns);

  let isAutoTier = true;
  tierOpts.forEach((opt) => {
    opt.onclick = () => {
      const v = (opt.dataset.tier || 'auto') as QualityTier | 'auto';
      isAutoTier = v === 'auto';
      selTier.value = v;
      callbacks.onSelectTier(v);
      closePopover(popTier);
    };
  });

  selTier.onchange = () => {
    const v = selTier.value as QualityTier | 'auto';
    isAutoTier = v === 'auto';
    callbacks.onSelectTier(v);
  };

  skyBtns.forEach((b) => {
    b.onclick = () => {
      const preset = b.dataset.sky as SkyPreset;
      setActiveSkyPreset(preset);
      callbacks.onSelectSkyPreset(preset);
      closePopover(popSky);
    };
  });

  modeBtns.forEach((b) => {
    b.onclick = () => {
      controls.onUserInterruptCinematic?.();
      controls.setMode(b.dataset.mode as ViewMode);
    };
  });

  weatherBtns.forEach((b) => {
    b.onclick = () => {
      const next = (b.dataset.weather || 'clear') as WeatherMode;
      callbacks.onSelectWeather(next);
      callbacks.onUiClick?.();
      closePopover(popWeather);
    };
  });

  function syncChipToggle(btn: HTMLButtonElement, label: string, on: boolean) {
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', String(on));
    btn.textContent = `${label}: ${on ? '开' : '关'}`;
  }

  function syncAudioState(muted: boolean, volume: number, ambientOn?: boolean, sfxOn?: boolean) {
    btnAudio.innerHTML = `<span class="dst-icon">${muted ? '🔇' : '🔊'}</span><span>${muted ? '静音' : '开'}</span>`;
    btnAudio.classList.toggle('on', !muted);
    btnAudio.setAttribute('aria-pressed', String(!muted));
    rangeVolume.value = String(volume);
    volVal.textContent = `${Math.round(volume * 100)}%`;
    if (ambientOn !== undefined) syncChipToggle(actAudioAmbient, '环境自然音', ambientOn);
    if (sfxOn !== undefined) syncChipToggle(actAudioSfx, '脚步车声', sfxOn);
  }

  btnAudio.onclick = () => {
    const muted = callbacks.onToggleAudio?.() ?? false;
    syncAudioState(muted, parseFloat(rangeVolume.value));
    animateDualStateSwap(btnAudio.querySelector<HTMLElement>('.dst-icon'), 'scale');
    if (!muted) callbacks.onUiClick?.();
  };

  actAudioAmbient.onclick = () => {
    const on = callbacks.onToggleAudioAmbient?.() ?? true;
    syncChipToggle(actAudioAmbient, '环境自然音', on);
    if (on) callbacks.onUiClick?.();
  };

  actAudioSfx.onclick = () => {
    const on = callbacks.onToggleAudioSfx?.() ?? true;
    syncChipToggle(actAudioSfx, '脚步车声', on);
  };

  rangeVolume.oninput = () => {
    const v = parseFloat(rangeVolume.value);
    volVal.textContent = `${Math.round(v * 100)}%`;
    callbacks.onVolumeChange?.(v);
  };

  rangeTime.oninput = () => {
    const h = parseFloat(rangeTime.value);
    skyBtns.forEach((b) => b.classList.remove('on'));
    callbacks.onTimeSlider(h);
  };

  rangeDensity.oninput = () => {
    ctx.density = parseFloat(rangeDensity.value);
  };

  actAvatarGender.onclick = callbacks.onToggleAvatarGender;

  actLabels.onclick = () => {
    const next = !controls.areLabelsVisible();
    controls.setLabelsVisible(next);
    syncChipToggle(actLabels, '建筑标签', next);
  };

  actGhost.onclick = () => {
    const next = callbacks.onTogglePlannedGhost?.() ?? !(ctx.isPlannedGhostVisible?.() ?? false);
    syncChipToggle(actGhost, '规划虚影', next);
  };

  const setStatsVisible = (visible: boolean) => {
    statsBox.style.display = visible ? 'block' : 'none';
    actStats.classList.toggle('on', visible);
    actStats.setAttribute('aria-pressed', String(visible));
  };

  actStats.onclick = () => {
    setStatsVisible(statsBox.style.display === 'none' || !statsBox.style.display);
  };

  onWin('keydown', (e) => {
    if (isUiModalOrInputActive(e.target)) return;
    if (e.code === 'Backquote') setStatsVisible(statsBox.style.display !== 'block');
    if (e.code === 'KeyF' && !e.repeat) callbacks.onToggleFullscreen();
  });

  actFull.onclick = callbacks.onToggleFullscreen;
  const closeAllTopPopovers = () => {
    closePopover(popTier);
    closePopover(popPresets);
    closePopover(popSky);
    closePopover(popWeather);
    closePopover(popSettings);
  };
  const TOUR_SEEN_KEY = 'xjut-campus-tour-seen-v1';
  const markTourSeen = () => {
    try {
      localStorage.setItem(TOUR_SEEN_KEY, '1');
    } catch {
      // ignore storage restrictions
    }
  };
  const hasSeenTour = (): boolean => {
    try {
      return localStorage.getItem(TOUR_SEEN_KEY) === '1';
    } catch {
      return false;
    }
  };
  const hudTour = new CampusHudTour({
    steps: [
      {
        target: '#btnPresets',
        title: '导览机位与一镜到底巡游',
        content: '点击展开全校精选地标机位，一键空降北大门、昆仑之眼、图书馆或相思湖，亦可随时重播 55 秒一镜到底校园巡游。',
        placement: 'bottom',
      },
      {
        target: '#btnSky',
        title: '四时天光与星夜华灯',
        content: '自由切换清晨、晴午、黄昏、星夜或昼夜循环，夜晚自动点亮全校 401 处路灯与庭院光晕。',
        placement: 'bottom',
      },
      {
        target: '#btnWeather',
        title: '晴空、初雪与和田沙暴',
        content: '即时切换晴空、三层结晶初雪与和田沙暴天气，画面光影与空间风声同步演变。',
        placement: 'bottom',
      },
      {
        target: '#btnSettings',
        title: '画质、音效与明暗主题',
        content: '可按设备调节画质档位、环境与脚步音效音量，或使用圆形揭幕切换浅色 / 深色液态玻璃主题。',
        placement: 'bottom',
      },
      {
        target: '.dock-bottom .glass-bar',
        title: '四种游览视角随心切换',
        content: '在全景飞行、第一人称漫步、第三人称人物与校园驾车之间无缝切换，还能开启校园打卡挑战。',
        placement: 'top',
      },
      {
        target: '#minimapWrap',
        title: '实时雷达与全校传送',
        content: '按 M 键或点击雷达可放大全校地图，支持滚轮缩放、拖拽与点击任意地点瞬间传送。',
        placement: 'left',
      },
      {
        target: null,
        placement: 'center',
        badge: '操作指南',
        title: '快速操作指南 · 键鼠与触屏速查',
        content: '掌握以下常用按键，即可畅游新疆工业学院每一处建筑与风景。',
        html: `
          <p class="tour-guide-lead">掌握以下常用按键，即可在全景飞行、校园漫步、单车骑行与驾车巡游间自由切换（随时可点右上角「帮助」重温）：</p>
          <div class="tour-guide-grid">
            <div class="tour-guide-card">
              <div class="tour-guide-card-title">漫步与飞行控制</div>
              <div class="tour-guide-row"><span>移动 / 奔跑加速</span><kbd>WASD / Shift</kbd></div>
              <div class="tour-guide-row"><span>旋转与缩放视角</span><kbd>鼠标拖拽 / 滚轮</kbd></div>
              <div class="tour-guide-row"><span>跳跃 / 飞行升降</span><kbd>Space / E · Q</kbd></div>
            </div>
            <div class="tour-guide-card">
              <div class="tour-guide-card-title">校园趣味互动</div>
              <div class="tour-guide-row"><span>骑行单车 / 切换车型</span><kbd>B / V</kbd></div>
              <div class="tour-guide-row"><span>投篮 / 踢足球</span><kbd>R / Q</kbd></div>
              <div class="tour-guide-row"><span>通用交互（猫 / 长椅 / 跑车 / 天鹅）</span><kbd>E</kbd></div>
            </div>
            <div class="tour-guide-card">
              <div class="tour-guide-card-title">视角与快捷功能</div>
              <div class="tour-guide-row"><span>全校雷达地图传送</span><kbd>M</kbd></div>
              <div class="tour-guide-row"><span>切换全屏显示</span><kbd>F</kbd></div>
              <div class="tour-guide-row"><span>隐藏界面沉浸拍照</span><kbd>右上角隐藏</kbd></div>
            </div>
            <div class="tour-guide-card">
              <div class="tour-guide-card-title">移动端触屏手势</div>
              <div class="tour-guide-row"><span>移动与慢步</span><kbd>左下虚拟摇杆</kbd></div>
              <div class="tour-guide-row"><span>视角旋转 / 缩放</span><kbd>单指 / 双指捏合</kbd></div>
              <div class="tour-guide-row"><span>跳跃 / 互动 / 传送</span><kbd>右侧钮 / 点雷达</kbd></div>
            </div>
          </div>
        `,
      },
    ],
    onStart: () => {
      closeAllTopPopovers();
      if (helpModal.open) helpModal.close();
    },
    onEnd: () => {
      markTourSeen();
    },
  });
  const startTour = () => {
    callbacks.onUiClick?.();
    hudTour.start();
  };
  (window as unknown as Record<string, unknown>).__campusHudTour = startTour;

  // First-time entry auto-tour: starts smoothly once the loading screen clears
  if (!hasSeenTour()) {
    let autoTourTriggered = false;
    let autoTourTimer = 0;
    const checkAndLaunchFirstTour = () => {
      if (autoTourTriggered || hasSeenTour()) return true;
      if (document.body.classList.contains('portal-active')) return false;
      const loadEl = document.getElementById('loadScreen');
      if (loadEl) {
        const cs = window.getComputedStyle(loadEl);
        if (cs.display !== 'none' && parseFloat(cs.opacity) > 0.05) return false;
      }
      autoTourTriggered = true;
      window.setTimeout(() => {
        if (!hudTour.open && !document.body.classList.contains('portal-active')) {
          hudTour.start();
        }
      }, 460);
      return true;
    };
    autoTourTimer = window.setInterval(() => {
      if (checkAndLaunchFirstTour()) {
        window.clearInterval(autoTourTimer);
      }
    }, 280);
  }

  const openHelp = () => {
    closeAllTopPopovers();
    if (!helpModal.open) {
      helpModal.showModal();
      callbacks.onModalPauseChange?.(true);
    }
  };
  actTour.onclick = startTour;
  btnStartTour.onclick = startTour;
  actHelp.onclick = openHelp;
  btnHelp.onclick = openHelp;
  if (btnReturnPortal) {
    btnReturnPortal.onclick = () => {
      closeAllTopPopovers();
      callbacks.onUiClick?.();
      callbacks.onReturnPortal?.();
    };
  }
  if (btnMultiplayer) {
    btnMultiplayer.onclick = () => {
      closeAllTopPopovers();
      callbacks.onUiClick?.();
      callbacks.onToggleMultiplayer?.();
    };
  }
  if (btnOpenSponsor) {
    btnOpenSponsor.onclick = () => {
      closeAllTopPopovers();
      callbacks.onUiClick?.();
      callbacks.onOpenSponsor?.();
    };
  }
  helpModal.addEventListener('close', () => {
    helpModal.returnValue = '';
    callbacks.onModalPauseChange?.(false);
  });
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const outside = (e: PointerEvent, dlg: HTMLDialogElement) => {
      const r = dlg.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOut = false;
    helpModal.addEventListener('pointerdown', (e) => {
      pressedOut = outside(e, helpModal);
    });
    helpModal.addEventListener('pointerup', (e) => {
      if (pressedOut && outside(e, helpModal)) helpModal.close();
    });
  }

  function syncShaderFx(enabled: boolean) {
    syncChipToggle(actShaderFx, '光影增强', enabled);
  }
  actShaderFx.onclick = () => {
    syncShaderFx(callbacks.onToggleShaderFx());
  };

  function syncRealMat(enabled: boolean) {
    syncChipToggle(actRealMat, '写实材质光影', enabled);
  }
  actRealMat.onclick = () => {
    syncRealMat(callbacks.onToggleRealMat?.() ?? true);
    callbacks.onUiClick?.();
  };

  function syncLeaves(enabled: boolean) {
    syncChipToggle(actLeaves, '落叶效果', enabled);
  }
  actLeaves.onclick = () => {
    syncLeaves(callbacks.onToggleLeaves?.() ?? true);
    callbacks.onUiClick?.();
  };
  btnReplayIntro.onclick = () => {
    closePopover(popPresets);
    callbacks.onReplayIntro();
  };

  let flyToastTimer: number | undefined;
  function showToast(text: string, durationMs = 1300) {
    flySpeedToast.textContent = text;
    flySpeedToast.classList.add('visible');
    if (flyToastTimer !== undefined) window.clearTimeout(flyToastTimer);
    flyToastTimer = window.setTimeout(() => {
      flySpeedToast.classList.remove('visible');
    }, durationMs);
  }
  function showFlySpeed(speed: number) {
    showToast(`飞行速度 ${Math.round(speed)} m/s`, 1300);
  }

  function syncOrbitToolBtn(tool: 'rotate' | 'pan') {
    btnPanTool.innerHTML = `<span class="dst-icon">${tool === 'pan' ? '✋' : '🧭'}</span><span class="pan-prefix">视角: </span><span>${tool === 'pan' ? '平移' : '旋转'}</span>`;
    btnPanTool.classList.toggle('warm-on', tool === 'pan');
  }
  btnPanTool.onclick = () => {
    const next = controls.getOrbitDragTool() === 'pan' ? 'rotate' : 'pan';
    controls.setOrbitDragTool(next);
    animateDualStateSwap(btnPanTool.querySelector<HTMLElement>('.dst-icon'), 'slide-up');
  };
  controls.onOrbitDragToolChange = syncOrbitToolBtn;
  syncOrbitToolBtn(controls.getOrbitDragTool());

  const isTouchUi = () => controls.isTouchDefault() || (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);

  const vctrlResets: Array<() => void> = [];
  function releaseAllVirtualControls() {
    vctrlResets.forEach((fn) => fn());
    controls.clearVirtualControls();
  }

  function syncTouchOverlays() {
    const touch = isTouchUi();
    const isDrive = controls.mode === 'drive';
    const isWalk = controls.mode === 'third' || controls.mode === 'fps';
    const isSpecFlight = controls.mode === 'orbit' && controls.getOrbitSubMode() === 'spectator';
    const wasDrive = touchDriveHud.classList.contains('visible');
    const wasFlight = touchFlightHud.classList.contains('visible');
    const wasWalk = touchWalkHud.classList.contains('visible');
    const showDrive = touch && isDrive;
    const showFlight = touch && isSpecFlight;
    const showWalk = touch && isWalk;
    if ((wasDrive && !showDrive) || (wasFlight && !showFlight) || (wasWalk && !showWalk)) {
      releaseAllVirtualControls();
    }
    touchDriveHud.classList.toggle('visible', showDrive);
    touchFlightHud.classList.toggle('visible', showFlight);
    touchWalkHud.classList.toggle('visible', showWalk);
    const showWalkActions = !touch && isWalk;
    const showDriveActions = !touch && isDrive;
    sportsActionBar.classList.toggle('visible', showWalkActions);
    driveVehicleBar.classList.toggle('visible', showDriveActions);
    sideActionDock.classList.toggle('visible', showWalkActions || showDriveActions);
    root.classList.toggle('touch-drive-active', showDrive);
    root.classList.toggle('touch-flight-active', showFlight);
    root.classList.toggle('touch-walk-active', showWalk);
  }

  let sideActionCollapsed = false;
  btnSideActionToggle.onclick = () => {
    sideActionCollapsed = !sideActionCollapsed;
    sideActionDock.classList.toggle('collapsed', sideActionCollapsed);
    btnSideActionToggle.setAttribute('aria-expanded', String(!sideActionCollapsed));
    btnSideActionToggle.innerHTML = `<span class="dst-icon">${sideActionCollapsed ? '动作 ▴' : '▾'}</span>`;
    animateDualStateSwap(btnSideActionToggle.querySelector<HTMLElement>('.dst-icon'), 'fade');
    btnSideActionToggle.title = sideActionCollapsed ? '展开快捷动作' : '收起快捷动作';
  };

  btnBikeToggle.onclick = () => callbacks.onToggleBike?.();
  btnVehicleCycle.onclick = () => callbacks.onCycleVehicle?.();
  if (btnTouchBike) btnTouchBike.onclick = () => callbacks.onToggleBike?.();
  if (btnTouchVehicle) btnTouchVehicle.onclick = () => callbacks.onCycleVehicle?.();

  sportBtns.forEach((btn) => {
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const act = btn.dataset.sportAct as 'shoot' | 'kick';
      callbacks.onAvatarAction?.(act);
    });
  });

  vctrlBtns.forEach((btn) => {
    const key = btn.dataset.vctrl as VirtualControlKey;
    const activePtrs = new Set<number>();
    const syncPressed = () => {
      const on = activePtrs.size > 0;
      btn.classList.toggle('pressed', on);
      controls.setVirtualControl(key, on);
    };
    vctrlResets.push(() => {
      if (activePtrs.size > 0 || btn.classList.contains('pressed')) {
        activePtrs.clear();
        btn.classList.remove('pressed');
      }
    });
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      controls.onUserInterruptCinematic?.();
      activePtrs.add(e.pointerId);
      try {
        btn.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic pointer
      }
      syncPressed();
    });
    const release = (e: PointerEvent) => {
      if (activePtrs.delete(e.pointerId)) syncPressed();
    };
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('lostpointercapture', release);
  });
  onWin('blur', releaseAllVirtualControls);
  onDoc('visibilitychange', () => {
    if (document.hidden) releaseAllVirtualControls();
  });

  function syncOrbitSubMode(sub: OrbitSubMode) {
    const isOrbit = controls.mode === 'orbit';
    const touch = isTouchUi();
    btnSpectatorToggle.style.display = isOrbit ? '' : 'none';
    panToolSep.style.display = isOrbit ? '' : 'none';
    btnSpectatorToggle.innerHTML = `<span class="dst-icon">${sub === 'spectator' ? '🕊️' : '🌐'}</span><span>${sub === 'spectator' ? '旁观飞行' : '轨道俯瞰'}</span>`;
    btnSpectatorToggle.classList.remove('on', 'sub-on', 'sub-spectator', 'sub-orbit');
    btnSpectatorToggle.classList.add(sub === 'spectator' ? 'sub-spectator' : 'sub-orbit');
    btnPointerLock.style.display = isOrbit && sub === 'spectator' && !touch ? '' : 'none';
    btnPanTool.style.display = isOrbit && sub === 'orbit' ? '' : 'none';
    syncTouchOverlays();
  }
  btnSpectatorToggle.onclick = () => {
    const next: OrbitSubMode = controls.getOrbitSubMode() === 'spectator' ? 'orbit' : 'spectator';
    controls.setOrbitSubMode(next);
    animateDualStateSwap(btnSpectatorToggle.querySelector<HTMLElement>('.dst-icon'), 'scale');
  };
  btnPointerLock.onclick = () => {
    controls.requestSpectatorPointerLock();
  };
  controls.onOrbitSubModeChange = syncOrbitSubMode;
  controls.onFlySpeedChange = (s) => showFlySpeed(s);
  syncOrbitSubMode(controls.getOrbitSubMode());

  btnGame.onclick = callbacks.onToggleGame;
  infoClose.onclick = () => {
    infoCard.style.display = 'none';
  };

  const minimapWrap = root.querySelector('#minimapWrap') as HTMLDivElement;
  const renderMinimapNow = () => {
    if (minimapShell.classList.contains('collapsed')) return;
    const isExp = minimapWrap.classList.contains('expanded');
    const targetW = isExp ? 1200 : 440;
    const targetH = isExp ? 620 : 440;
    if (minimap.width !== targetW || minimap.height !== targetH) {
      minimap.width = targetW;
      minimap.height = targetH;
    }
    const z = controls.getMapZoom?.() ?? 1;
    mapZoomVal.textContent = `${z.toFixed(1)}×`;
    controls.drawMinimap(minimap, isExp ? 'full' : 'radar');
  };
  const applyMapZoom = (next: number) => {
    const z = controls.setMapZoom?.(next) ?? next;
    mapZoomVal.textContent = `${z.toFixed(1)}×`;
    renderMinimapNow();
  };
  btnMapZoomIn.onclick = () => applyMapZoom((controls.getMapZoom?.() ?? 1) + 0.45);
  btnMapZoomOut.onclick = () => applyMapZoom((controls.getMapZoom?.() ?? 1) - 0.45);
  btnMapZoomReset.onclick = () => applyMapZoom(1.0);
  const setMinimapExpanded = (exp: boolean) => {
    if (exp) closeAllTopPopovers();
    minimapWrap.classList.toggle('expanded', exp);
    btnMinimapToggle.textContent = exp ? '收起全图 ×' : '雷达';
    btnMinimapToggle.setAttribute('aria-expanded', String(!minimapShell.classList.contains('collapsed')));
    btnMapExpand.hidden = exp;
    renderMinimapNow();
  };
  let mapDragging = false;
  let mapMoved = false;
  let mapLastX = 0;
  let mapLastY = 0;
  let mapPinch0 = 0;
  let mapZoom0 = 1;
  minimap.addEventListener('touchstart', (e) => {
    if (!minimapWrap.classList.contains('expanded') || e.touches.length !== 2) return;
    const [t0, t1] = [e.touches[0], e.touches[1]];
    mapPinch0 = Math.hypot(t0.clientX - t1.clientX, t0.clientY - t1.clientY);
    mapZoom0 = controls.getMapZoom?.() ?? 1;
  }, { passive: true });
  minimap.addEventListener('touchmove', (e) => {
    if (!minimapWrap.classList.contains('expanded') || e.touches.length !== 2 || mapPinch0 < 10) return;
    e.preventDefault();
    const [t0, t1] = [e.touches[0], e.touches[1]];
    const d = Math.hypot(t0.clientX - t1.clientX, t0.clientY - t1.clientY);
    applyMapZoom(mapZoom0 * (d / mapPinch0));
  }, { passive: false });
  minimap.addEventListener('touchend', () => { mapPinch0 = 0; }, { passive: true });
  minimap.addEventListener('wheel', (e) => {
    if (!minimapWrap.classList.contains('expanded')) return;
    e.preventDefault();
    const cur = controls.getMapZoom?.() ?? 1;
    applyMapZoom(cur + (e.deltaY < 0 ? 0.25 : -0.25));
  }, { passive: false });
  minimap.addEventListener('pointerdown', (e) => {
    if (!minimapWrap.classList.contains('expanded')) return;
    mapDragging = true;
    mapMoved = false;
    mapLastX = e.clientX;
    mapLastY = e.clientY;
  });
  onWin('pointermove', (e) => {
    if (!mapDragging || !minimapWrap.classList.contains('expanded')) return;
    const dx = e.clientX - mapLastX;
    const dy = e.clientY - mapLastY;
    if (Math.hypot(dx, dy) > 4) mapMoved = true;
    if (mapMoved) {
      const rect = minimap.getBoundingClientRect();
      controls.panFullMap?.(dx, dy, rect.width, rect.height);
      renderMinimapNow();
    }
    mapLastX = e.clientX;
    mapLastY = e.clientY;
  });
  onWin('pointerup', () => {
    mapDragging = false;
  });
  btnMapExpand.onclick = () => {
    setMinimapExpanded(!minimapWrap.classList.contains('expanded'));
  };
  onWin('keydown', (e) => {
    if (e.code === 'KeyM' && !e.repeat && !isUiModalOrInputActive(e.target)) {
      e.preventDefault();
      setMinimapExpanded(!minimapWrap.classList.contains('expanded'));
    }
  });
  minimap.addEventListener('click', (e) => {
    if (!minimapWrap.classList.contains('expanded')) {
      setMinimapExpanded(true);
      return;
    }
    if (mapMoved) {
      mapMoved = false;
      return;
    }
    controls.teleportFromMinimap(e.clientX, e.clientY, minimap.getBoundingClientRect());
    setMinimapExpanded(false);
  });
  minimapWrap.addEventListener('click', (e) => {
    if (e.target === minimapWrap && minimapWrap.classList.contains('expanded')) {
      setMinimapExpanded(false);
    }
  });
  onWin('keydown', (e) => {
    if (e.key === 'Escape' && minimapWrap.classList.contains('expanded')) {
      setMinimapExpanded(false);
    }
  });
  btnMinimapToggle.onclick = () => {
    if (minimapWrap.classList.contains('expanded')) {
      setMinimapExpanded(false);
      return;
    }
    const collapsed = minimapShell.classList.toggle('collapsed');
    minimap.classList.toggle('collapsed', collapsed);
    btnMinimapToggle.setAttribute('aria-expanded', String(!collapsed));
    if (!collapsed) renderMinimapNow();
  };
  renderMinimapNow();
  onWin('resize', () => {
    syncOrbitSubMode(controls.getOrbitSubMode());
    renderMinimapNow();
  });

  const SKY_LABELS: Record<SkyPreset, string> = {
    dawn: '清晨',
    day: '晴午',
    sunset: '黄昏',
    night: '星夜',
    auto: '循环',
  };

  function setActiveSkyPreset(preset: SkyPreset) {
    btnSky.textContent = `${SKY_LABELS[preset]} ▾`;
    skyBtns.forEach((b) => {
      const checked = b.dataset.sky === preset;
      b.classList.toggle('on', checked);
      b.setAttribute('aria-checked', String(checked));
    });
  }

  function setActiveMode(mode: ViewMode) {
    modeBtns.forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
    syncOrbitSubMode(controls.getOrbitSubMode());
    if (mode === 'orbit' || mode === 'drive') {
      if (flyToastTimer !== undefined) {
        window.clearTimeout(flyToastTimer);
        flyToastTimer = undefined;
      }
      flySpeedToast.style.transition = 'none';
      flySpeedToast.classList.remove('visible');
      void flySpeedToast.offsetWidth;
      flySpeedToast.style.transition = '';
    }
  }

  let wasIntroActive = false;
  let wasIntroPaused = false;
  let introHintTimer: number | undefined;
  const labelsEl = document.getElementById('labelsLayer');
  let immersiveOn = false;

  function setImmersive(on: boolean) {
    immersiveOn = on;
    root.classList.toggle('immersive-mode', on);
    labelsEl?.classList.toggle('immersive-mode', on);
    if (on) {
      closeAllTopPopovers();
      if (helpModal.open) helpModal.close();
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      }
    } else if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  btnImmersive.onclick = () => setImmersive(true);
  btnExitImmersive.onclick = () => setImmersive(false);
  onDoc('fullscreenchange', () => {
    if (!document.fullscreenElement && immersiveOn) setImmersive(false);
  });
  onWin('keydown', (e) => {
    if (e.code === 'Escape' && immersiveOn) setImmersive(false);
  });

  function setIntroState(state: IntroState) {
    if (!state.active) {
      if (introHintTimer !== undefined) {
        window.clearTimeout(introHintTimer);
        introHintTimer = undefined;
      }
      introHint.classList.remove('visible');
      wasIntroActive = false;
      wasIntroPaused = false;
      return;
    }

    if (!wasIntroActive) {
      closeAllTopPopovers();
      introHint.textContent = '空格暂停 · 拖拽或按键接管';
      introHint.classList.add('visible');
      if (introHintTimer !== undefined) window.clearTimeout(introHintTimer);
      introHintTimer = window.setTimeout(() => {
        introHint.classList.remove('visible');
        introHintTimer = undefined;
      }, 3000);
    } else if (state.paused && !wasIntroPaused) {
      if (introHintTimer !== undefined) {
        window.clearTimeout(introHintTimer);
        introHintTimer = undefined;
      }
      introHint.textContent = '已暂停 · 按空格继续，或拖拽/按键接管';
      introHint.classList.add('visible');
    } else if (!state.paused && wasIntroPaused) {
      introHint.classList.remove('visible');
    }

    wasIntroActive = state.active;
    wasIntroPaused = state.paused;
  }

  function syncTierLabel(tier: QualityTier, autoFlag: boolean) {
    isAutoTier = autoFlag;
    btnTier.textContent = `${QUALITY_PRESETS[tier].label} ▾`;
    btnTier.title = autoFlag ? `自动推荐 · ${QUALITY_PRESETS[tier].label}` : QUALITY_PRESETS[tier].label;
    selTier.value = autoFlag ? 'auto' : tier;
    const activeVal = autoFlag ? 'auto' : tier;
    tierOpts.forEach((opt) => {
      const checked = opt.dataset.tier === activeVal;
      opt.classList.toggle('on', checked);
      opt.setAttribute('aria-checked', String(checked));
    });
  }

  function syncWeatherLabel(w: WeatherMode) {
    btnWeather.textContent = w === 'sandstorm' ? '沙尘 ▾' : w === 'snow' ? '初雪 ▾' : '晴空 ▾';
    btnWeather.classList.toggle('warm-on', w === 'snow');
    btnWeather.classList.toggle('sand-on', w === 'sandstorm');
    weatherBtns.forEach((b) => {
      const checked = b.dataset.weather === w;
      b.classList.toggle('on', checked);
      b.setAttribute('aria-checked', String(checked));
    });
  }

  function syncAvatarGender(gender: AvatarGender) {
    const label = gender === 'athlete' ? '运动型' : gender === 'female' ? '女生' : '男生';
    actAvatarGender.textContent = `主角: ${label}`;
    actAvatarGender.classList.toggle('on', gender === 'athlete' || gender === 'female');
  }

  function showInfo(info: BuildingInfo | null, followState?: { canFollow: boolean; following: boolean; toggle: () => void }) {
    if (!info) {
      infoCard.style.display = 'none';
      return;
    }
    infoTitle.textContent = info.name;
    infoTag.textContent = info.tag;
    infoDesc.textContent = info.desc;
    if (followState?.canFollow) {
      infoFollow.style.display = 'inline-block';
      infoFollow.textContent = followState.following ? '取消跟随' : '跟随';
      infoFollow.onclick = followState.toggle;
    } else {
      infoFollow.style.display = 'none';
    }
    infoCard.style.display = 'block';
  }

  syncTierLabel(ctx.quality.tier, isAutoTier);
  syncWeatherLabel(ctx.weather);

  let lastClockStr = '';
  let lastTimeVal = '';
  let lastStatsStr = '';
  let lastMinimapSig = '';

  return {
    setActiveSkyPreset,
    setActiveMode,
    setStatsVisible,
    showInfo,
    syncTierLabel,
    syncWeatherLabel,
    syncAvatarGender,
    syncOrbitSubMode,
    syncShaderFx,
    syncAudioState,
    showFlySpeed,
    showToast,
    setIntroState,
    setImmersive,
    isImmersive: () => immersiveOn,
    syncVehicleLabel: (label: string) => {
      btnVehicleCycle.innerHTML = `<span>🏎️</span><span>${label}</span><kbd>V</kbd>`;
    },
    syncBikeState: (on: boolean) => {
      btnBikeToggle.classList.toggle('on', on);
      btnBikeToggle.innerHTML = on ? '<span>🚲</span><span>下车</span><kbd>B</kbd>' : '<span>🚲</span><span>骑行</span><kbd>B</kbd>';
      if (btnTouchBike) {
        btnTouchBike.classList.toggle('on', on);
        btnTouchBike.textContent = on ? '🚲 下车' : '🚲 单车';
      }
    },
    syncSitState: (_on: boolean) => {
      // Sitting is unified into the context-sensitive [E] / tap interaction prompt.
    },
    syncMultiplayerBadge: (st) => {
      if (!btnMultiplayer) return;
      btnMultiplayer.classList.toggle('is-online', st.connected);
      btnMultiplayer.classList.toggle('is-connecting', Boolean(st.connecting && !st.connected));
      const lbl = btnMultiplayer.querySelector('.mp-lbl');
      if (lbl) {
        lbl.textContent = st.connected ? `联机 ${st.count}/${st.cap}` : st.connecting ? '连接中' : '联机';
      }
    },
    setInteractPrompt: (text: string | null) => {
      if (!text) {
        interactPromptEl.textContent = '';
        interactPromptEl.hidden = true;
      } else {
        const display = isTouchUi()
          ? text.replace(/<kbd[^>]*>.*?<\/kbd>/gi, '<span class="touch-tap-badge">轻触</span>').replace(/\[E\]/g, '轻触')
          : text;
        interactPromptEl.innerHTML = display;
        interactPromptEl.hidden = false;
      }
    },
    toggleFullMap: () => {
      setMinimapExpanded(!minimapWrap.classList.contains('expanded'));
    },
    setMapZoom: (zoom: number) => applyMapZoom(zoom),
    startTour,
    setShuttleBanner: (text: string | null) => {
      if (!text) {
        shuttleBannerEl.textContent = '';
        shuttleBannerEl.hidden = true;
      } else {
        shuttleBannerEl.textContent = text;
        shuttleBannerEl.hidden = false;
      }
    },
    updateRadar: () => {
      if (!minimapShell.classList.contains('collapsed')) {
        const cp = controls.probe();
        const mmSig = `${cp.mode}|${Math.round(cp.x * 10)}|${Math.round(cp.z * 10)}|${Math.round(cp.yaw * 120)}|${controls.getMapZoom?.() ?? 1}`;
        if (mmSig !== lastMinimapSig) {
          lastMinimapSig = mmSig;
          renderMinimapNow();
        }
      }
    },
    setGameStatus: (text: string | null) => {
      if (!text) {
        gameHud.style.display = 'none';
        btnGame.classList.remove('on');
      } else {
        gameHud.textContent = text;
        gameHud.style.display = 'block';
        btnGame.classList.add('on');
      }
    },
    update: (fps: number, frameMs: number, drawCalls: number, triangles: number, memStats?: HudMemStats) => {
      const h = ctx.hour;
      const clockStr = fmtHour(h);
      if (clockStr !== lastClockStr) {
        lastClockStr = clockStr;
        clockVal.textContent = clockStr;
      }
      const timeVal = String(+h.toFixed(2));
      if (timeVal !== lastTimeVal) {
        lastTimeVal = timeVal;
        rangeTime.value = timeVal;
      }
      const cp = controls.probe();
      if (statsBox.style.display === 'block') {
        const memLine = memStats
          ? ` | tex ${memStats.textures} geo ${memStats.geometries} | ${memStats.renderW}×${memStats.renderH}`
          : '';
        const wLabel = ctx.weather === 'sandstorm' ? '沙尘' : ctx.weather === 'snow' ? '初雪' : '晴空';
        const statsStr =
          `FPS ${fps} | ${frameMs.toFixed(1)}ms | draw ${drawCalls} | tri ${(triangles / 1000).toFixed(0)}k${memLine}\n` +
          `画质 ${QUALITY_PRESETS[ctx.quality.tier].label}(${ctx.quality.tier}) | ${clockStr} | ${wLabel}\n` +
          `GPU ${deviceProfile.gpuName.slice(0, 42)}\n` +
          `Cam ${cp.mode} (${cp.x}, ${cp.z})`;
        if (statsStr !== lastStatsStr) {
          lastStatsStr = statsStr;
          statsBox.textContent = statsStr;
        }
      }
    },
    dispose: () => {
      releaseAllVirtualControls();
      if (flyToastTimer !== undefined) {
        window.clearTimeout(flyToastTimer);
        flyToastTimer = undefined;
      }
      if (introHintTimer !== undefined) {
        window.clearTimeout(introHintTimer);
        introHintTimer = undefined;
      }
      for (const fn of hudCleanups) fn();
      hudCleanups.length = 0;
    },
  };
}
