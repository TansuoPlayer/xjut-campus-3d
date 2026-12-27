import './ui/liquidGlass.css';
import './ui/portal.css';
import { initLiquidGlassEngine } from './ui/liquidGlassEngine';
import { mountCampusPortal, ensureSponsorDialog, type PortalEnterOptions } from './ui/portal';
import { checkBeforeEnterCampus, detectBrowserCompat, showBrowserCompatModal } from './ui/browserCompat';

initLiquidGlassEngine();
const portalRoot = document.getElementById('portalRoot')!;
const loadScreen = document.getElementById('loadScreen')!;

type CampusAppHandle = {
  pause?: () => void;
  resume?: () => void;
  applySpot?: (hash: string) => void;
  resetDefaultView?: () => void;
  setModalPaused?: (isOpen: boolean) => void;
  openMultiplayer?: () => void;
};
let bootPromise: Promise<CampusAppHandle> | null = null;
let appHandle: CampusAppHandle | null = null;
let entering = false;

const clearUrlHash = () => {
  if (window.location.hash) {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
  }
};

async function enterCampus(target?: string | PortalEnterOptions) {
  if (entering) return;
  entering = true;
  const entry: PortalEnterOptions = typeof target === 'string' ? { hash: target } : (target ?? {});
  const spotHash = entry.hash;
  const wantMp = Boolean(entry.openMultiplayer);
  try {
    if (!appHandle) {
      const allowed = await checkBeforeEnterCampus();
      if (!allowed) return;
    }

    // Never persist selected spot hash in URL so refreshes & default entries always start north of North Gate
    clearUrlHash();
    portal.hide();
    portalRoot.style.display = 'none';
    loadScreen.style.display = 'flex';
    loadScreen.style.opacity = '1';

    if (appHandle) {
      loadScreen.style.opacity = '0';
      setTimeout(() => {
        loadScreen.style.display = 'none';
      }, 260);
      if (spotHash) appHandle.applySpot?.(spotHash);
      else appHandle.resetDefaultView?.();
      appHandle.resume?.();
      if (wantMp) appHandle.openMultiplayer?.();
      return;
    }

    if (!bootPromise) {
      bootPromise = (async () => {
        const [{ bootCampusApp }] = await Promise.all([import('./campusApp')]);
        return await bootCampusApp({
          openMultiplayer: wantMp,
          onReturnPortal: () => {
            clearUrlHash();
            document.body.classList.remove('night-ui');
            appHandle?.pause?.();
            portalRoot.style.display = '';
            portal.show();
          },
          onOpenSponsor: () => {
            const dlg = ensureSponsorDialog();
            if (!dlg.open) {
              appHandle?.setModalPaused?.(true);
              dlg.addEventListener(
                'close',
                () => {
                  appHandle?.setModalPaused?.(false);
                },
                { once: true }
              );
              dlg.showModal();
            }
          },
        });
      })().catch((err) => {
        bootPromise = null;
        throw err;
      });
    }
    appHandle = await bootPromise;
    if (spotHash) appHandle.applySpot?.(spotHash);
    else appHandle.resetDefaultView?.();
  } catch (err) {
    console.error('[CampusApp] 启动三维校园失败:', err);
    loadScreen.style.opacity = '0';
    loadScreen.style.display = 'none';
    portalRoot.style.display = '';
    portal.show();
    if (typeof window !== 'undefined' && typeof window.alert === 'function') {
      window.alert('三维校园图形引擎启动失败，可能是当前设备显存不足或浏览器未开启硬件加速。请尝试关闭多余标签页后重试，或更新浏览器版本。');
    }
  } finally {
    entering = false;
  }
}

const portal = mountCampusPortal(portalRoot, {
  onEnter: (target) => {
    void enterCampus(target);
  },
});

(window as unknown as Record<string, unknown>).__portal = {
  openSponsor: () => portal.openSponsor(),
  enter: (target?: string | PortalEnterOptions) => enterCampus(target),
  show: () => portal.show(),
  isActive: () => document.body.classList.contains('portal-active'),
  checkCompat: () => detectBrowserCompat(true),
  previewCompatModal: () => showBrowserCompatModal(detectBrowserCompat(true)),
};

const params = new URLSearchParams(window.location.search);
if (params.get('enter') === '1' || params.has('qa')) {
  void enterCampus();
}
