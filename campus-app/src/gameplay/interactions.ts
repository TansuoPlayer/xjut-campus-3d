import type { CampusContext, PeopleApi } from '../world/types';
import type { CampusControlsApi } from './controls';
import { isUiModalOrInputActive } from '../ui/inputGuards';

export interface InteractionTarget {
  kind: 'cat' | 'roadster' | 'shuttle' | 'swan' | 'npc' | 'bench' | 'bike' | 'basketball' | 'soccer';
  label: string;
  dist: number;
  run: () => void;
}

export interface InteractionDeps {
  ctx: CampusContext;
  controls: CampusControlsApi;
  people: PeopleApi;
  onPrompt: (html: string | null) => void;
  onToast: (msg: string, ms?: number) => void;
  onCatPet: () => void;
  onSyncBike: (on: boolean) => void;
  onSyncSit: (on: boolean) => void;
  onAction: (act: 'shoot' | 'kick') => void;
  onShuttleToggle?: (on: boolean) => void;
}

export interface InteractionController {
  update: () => void;
  trigger: () => boolean;
  current: () => InteractionTarget | null;
  dispose: () => void;
}

// Representative campus sports center coordinates for quick E-key prompts
const B_BALL_SPOTS: Array<[number, number]> = [
  [-246.4, 79], [-229.3, 109], [-246.4, 139], [788, 196], [828, 196],
];
const SOCCER_SPOTS: Array<[number, number]> = [
  [-320, 118], [705.5, 136.5],
];
const SHUTTLE_STOPS: Array<{ name: string; x: number; z: number }> = [
  { name: '西宿舍东站', x: 225, z: 19.5 },
  { name: '榴园中心站', x: 395, z: 19.5 },
  { name: '东区学院站', x: 560, z: 19.5 },
];

/**
 * Unified [E] context-sensitive campus interaction scanner:
 * Prioritizes shuttle exit → stray cats → parked Red Targa Roadster → shuttle stops/bus
 * → swan feeding → NPC greeting → benches → fountain → free basketball/soccer actions.
 */
export function createInteractionController(deps: InteractionDeps): InteractionController {
  const { ctx, controls, people } = deps;
  let active: InteractionTarget | null = null;
  let lastHtml: string | null = null;

  const setPrompt = (html: string | null) => {
    if (html === lastHtml) return;
    lastHtml = html;
    deps.onPrompt(html);
  };

  const scan = (): InteractionTarget | null => {
    if (controls.isShuttleTour?.()) {
      return {
        kind: 'shuttle',
        label: '下车（退出观光车巡游）',
        dist: 0,
        run: () => {
          controls.setShuttleTour?.(false);
          deps.onShuttleToggle?.(false);
          deps.onToast('已下车，返回自由视角', 1500);
        },
      };
    }
    if (controls.mode !== 'fps' && controls.mode !== 'third') return null;
    const p = controls.playerRaw();
    const px = p.x;
    const pz = p.z;

    if (p.sitting) {
      return {
        kind: 'bench',
        label: '起身',
        dist: 0,
        run: () => {
          const r = controls.toggleSit();
          deps.onSyncSit(r.sitting);
          deps.onToast('已起身', 1400);
        },
      };
    }

    const candidates: InteractionTarget[] = [];

    // 1. Stray cats (highest delight priority within 4.4m!)
    const cats = ctx.catsApi?.list || [];
    for (let i = 0; i < cats.length; i++) {
      const c = cats[i];
      const d = Math.hypot(c.x - px, c.z - pz);
      if (d <= 4.4) {
        candidates.push({
          kind: 'cat',
          label: `抚摸${c.name}（${c.coat}）`,
          dist: d - 0.8,
          run: () => {
            const msg = ctx.catsApi!.pet(i, px, pz);
            deps.onCatPet();
            if (msg) deps.onToast(msg, 2600);
          },
        });
      }
    }

    // 2. Parked Red Targa Roadster near North Gate plaza
    if (ctx.parkedRoadster && ctx.parkedRoadster.visible) {
      const rx = ctx.parkedRoadster.position.x;
      const rz = ctx.parkedRoadster.position.z;
      const d = Math.hypot(rx - px, rz - pz);
      if (d <= 5.2) {
        candidates.push({
          kind: 'roadster',
          label: '驾驶红色敞篷跑车',
          dist: d - 0.6,
          run: () => {
            ctx.driveCar?.setKind?.('ev-sedan');
            if (controls.enterDriveAt) {
              controls.enterDriveAt(rx, rz, Math.PI * 0.92);
            } else {
              controls.setMode('drive');
            }
            deps.onToast('已坐进红色敞篷跑车 · Shift 加速 · V 换车', 2400);
          },
        });
      }
    }

    // 2.5 Sightseeing shuttle boarding (moving bus or 3 scenic stops along z=12.5 boulevard)
    const sp = ctx.shuttlePose;
    if (sp && sp.active) {
      const sd = Math.hypot(sp.x - px, sp.z - pz);
      if (sd <= 9.5) {
        candidates.push({
          kind: 'shuttle',
          label: '乘坐校园观光车巡游',
          dist: sd - 0.5,
          run: () => {
            const on = controls.setShuttleTour?.(true) ?? false;
            deps.onShuttleToggle?.(on);
            if (on) deps.onToast('🚌 已登上校园观光车 · 按 E 或 Esc 下车', 2400);
          },
        });
      } else {
        for (const st of SHUTTLE_STOPS) {
          const td = Math.hypot(st.x - px, st.z - pz);
          if (td <= 6.5) {
            candidates.push({
              kind: 'shuttle',
              label: `在「${st.name}」乘坐观光车`,
              dist: td - 0.3,
              run: () => {
                const on = controls.setShuttleTour?.(true) ?? false;
                deps.onShuttleToggle?.(on);
                if (on) deps.onToast(`🚌 已从「${st.name}」上车 · 按 E 或 Esc 下车`, 2400);
              },
            });
            break;
          }
        }
      }
    }

    // 2.9 Feed Xiangsi Lake swans along central bank
    if (ctx.feedSwans && px >= 360 && px <= 515 && pz >= 190 && pz <= 298) {
      const distLake = Math.hypot(440 - px, 238 - pz);
      candidates.push({
        kind: 'swan',
        label: '投喂相思湖天鹅',
        dist: Math.min(8, distLake * 0.14),
        run: () => {
          const msg = ctx.feedSwans!(px, pz);
          if (msg) deps.onToast(msg, 2400);
        },
      });
    }

    // 3. Nearby NPC greeting (triggers wave animation + campus Easter-egg dialogue!)
    if (people.waveAt) {
      const nActive = people.active();
      let bestNpc = -1;
      let bestD = 4.2;
      for (let i = 0; i < nActive; i++) {
        const npc = people.list[i];
        const d = Math.hypot(npc.x - px, npc.z - pz);
        if (d < bestD) {
          bestD = d;
          bestNpc = i;
        }
      }
      if (bestNpc >= 0) {
        const info = people.info(bestNpc);
        candidates.push({
          kind: 'npc',
          label: `与${info.name.replace(/（.*）/, '')}打招呼`,
          dist: bestD,
          run: () => {
            const res = people.waveAt!(bestNpc, px, pz);
            if (res) deps.onToast(`👋 ${res.name}：“${res.line}”`, 3200);
          },
        });
      }
    }

    // 4. Benches
    const benches = ctx.benches || [];
    for (const b of benches) {
      const d = Math.hypot(b.x - px, b.z - pz);
      if (d <= 4.2) {
        candidates.push({
          kind: 'bench',
          label: `坐下休息（${b.label || '长椅'}）`,
          dist: d,
          run: () => {
            const r = controls.toggleSit();
            deps.onSyncSit(r.sitting);
            deps.onToast(r.sitting ? `已入座 · ${r.label || '校园长椅'}` : '已起身', 1600);
          },
        });
      }
    }

    // 5. Basketball & Soccer free actions (R shoot / Q kick / E quick trigger)
    for (const [bx, bz] of B_BALL_SPOTS) {
      const d = Math.hypot(bx - px, bz - pz);
      if (d <= 14) {
        candidates.push({
          kind: 'basketball',
          label: '投篮（R）',
          dist: d * 0.42,
          run: () => deps.onAction('shoot'),
        });
        break;
      }
    }
    for (const [sx, sz] of SOCCER_SPOTS) {
      const d = Math.hypot(sx - px, sz - pz);
      if (d <= 38) {
        candidates.push({
          kind: 'soccer',
          label: '踢足球（Q）',
          dist: d * 0.22,
          run: () => deps.onAction('kick'),
        });
        break;
      }
    }

    if (!candidates.length) return null;
    candidates.sort((a, b) => a.dist - b.dist);
    return candidates[0];
  };

  const trigger = (): boolean => {
    const tgt = active ?? scan();
    if (!tgt) return false;
    tgt.run();
    return true;
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.code !== 'KeyE' || e.repeat) return;
    if (isUiModalOrInputActive(e.target)) return;
    if (!controls.isShuttleTour?.() && controls.mode !== 'fps' && controls.mode !== 'third') return;
    if (trigger()) e.preventDefault();
  };
  window.addEventListener('keydown', onKeyDown);

  return {
    update: () => {
      active = scan();
      if (active) {
        setPrompt(`<kbd>E</kbd> ${active.label}`);
      } else {
        setPrompt(null);
      }
    },
    trigger,
    current: () => active,
    dispose: () => {
      window.removeEventListener('keydown', onKeyDown);
      setPrompt(null);
    },
  };
}
