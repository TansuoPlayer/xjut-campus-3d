export const MP_MAX_ROOM_PLAYERS = 12;
export const MP_MAX_LOBBY = 5;
export const MP_MAX_NICK_LEN = 12;
export const MP_MAX_CHAT_LEN = 40;
export const MP_CHAT_COOLDOWN_MS = 1500;
export const MP_IDLE_TIMEOUT_MS = 180_000;
export const MP_HIDDEN_TIMEOUT_MS = 30_000;
export const MP_HEARTBEAT_MS = 25_000;
export const MP_ROOM_RE = /^[a-z0-9_-]{4,12}$/i;
export const MP_WS_STORAGE_KEY = 'xjut-mp-ws-url-v1';
export const MP_NICK_STORAGE_KEY = 'xjut-mp-nick-v1';

export const enum MpMode {
  Orbit = 0,
  Fps = 1,
  Third = 2,
  Drive = 3,
  Bike = 4,
  Sit = 5,
}

export const enum MpAction {
  Idle = 0,
  Walk = 1,
  Run = 2,
  Jump = 3,
  Wave = 4,
  Shoot = 5,
  Kick = 6,
}

export const enum MpGender {
  Male = 0,
  Female = 1,
  Athlete = 2,
}

export interface PeerSnapshot {
  id: string;
  nick: string;
  g: number; // MpGender
  m: number; // MpMode
  a: number; // MpAction
  v: number; // vehicle index 0..4
  x: number;
  y: number;
  z: number;
  r: number; // yaw radians
  s: number; // speed m/s
}

export interface LocalPlayerState {
  m: MpMode;
  a: MpAction;
  g: MpGender;
  v: number;
  x: number;
  y: number;
  z: number;
  r: number;
  s: number;
}

export type ServerMessage =
  | { t: 'welcome'; id: string; room: string; cap: number; nick: string; peers: PeerSnapshot[] }
  | { t: 'j'; peer: PeerSnapshot }
  | { t: 'u'; id: string; x: number; y: number; z: number; r: number; s: number; m: number; a: number; g: number; v: number }
  | { t: 'c'; id: string; text: string }
  | { t: 'n'; id: string; nick: string }
  | { t: 'e'; id: string; a: number }
  | { t: 'l'; id: string }
  | { t: 'err'; code: string; room?: string; nextRoom?: string | null };

export interface MpBadgeState {
  connected: boolean;
  connecting: boolean;
  count: number;
  cap: number;
  room: string;
}

export interface MpClientStats {
  connected: boolean;
  connecting: boolean;
  room: string;
  selfId: string;
  selfNick: string;
  peerCount: number;
  cap: number;
  sentCount: number;
  recvCount: number;
  lastSentAt: number;
  lastCloseReason: string;
}

export interface MultiplayerHost {
  scene: import('three').Scene;
  camera: import('three').PerspectiveCamera;
  hudRoot: HTMLElement;
  roadHideList?: import('three').Object3D[];
  qualityTier: string;
  isMobile: boolean;
  getLocalState: () => LocalPlayerState;
  showToast: (text: string, durationMs?: number) => void;
  onBadgeChange: (state: MpBadgeState) => void;
  onInputFocus?: () => void;
  onTriggerLocalAction?: (act: 'wave' | 'shoot' | 'kick') => void;
}

export interface MultiplayerSession {
  togglePanel: () => void;
  openPanel: () => void;
  closePanel: () => void;
  isPanelOpen: () => boolean;
  connect: (opts: { url?: string; room?: string; nick?: string; idleTimeoutMs?: number; hiddenTimeoutMs?: number }) => void;
  disconnect: (reason?: string) => void;
  sendChat: (text: string) => boolean;
  sendEvent: (act: MpAction) => void;
  tick: (dt: number, elapsed: number) => void;
  onVisibilityChange: (hidden: boolean) => void;
  getStats: () => MpClientStats;
  getRemoteDebugInfo: () => {
    hasRoot: boolean;
    peers: Array<{
      id: string;
      nick: string;
      m: number;
      modeLabel: string;
      x: number;
      y: number;
      z: number;
      avatarVisible: boolean;
      vehicleVisible: boolean;
      bikeVisible: boolean;
      castShadowAny: boolean;
      inRoadHideList: boolean;
      bubbleText: string;
    }>;
  };
  dispose: () => void;
}

function stripCtrl(s: string): string {
  return s.replace(/[\u0000-\u001f\u007f]/g, '').trim();
}

export function generateDefaultNick(): string {
  const n = Math.floor(1000 + Math.random() * 9000);
  return `新工同学#${n}`;
}

export function sanitizeNick(raw: string): string {
  return stripCtrl(raw).slice(0, MP_MAX_NICK_LEN);
}

export function sanitizeChat(raw: string): string {
  return stripCtrl(raw).slice(0, MP_MAX_CHAT_LEN);
}

export function normalizeRoomId(raw: string): string | null {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return 'lobby-1';
  return MP_ROOM_RE.test(cleaned) ? cleaned : null;
}

export function nextLobbyRoom(roomId: string): string | null {
  const m = /^lobby-([1-4])$/.exec(roomId);
  return m ? `lobby-${Number(m[1]) + 1}` : null;
}

export function modeStatusLabel(m: number): string {
  switch (m) {
    case MpMode.Orbit:
      return '俯瞰中';
    case MpMode.Fps:
    case MpMode.Third:
      return '漫步中';
    case MpMode.Drive:
      return '驾车中';
    case MpMode.Bike:
      return '骑行中';
    case MpMode.Sit:
      return '静坐中';
    default:
      return '在线';
  }
}

export function angleDelta(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function encodeStatePacket(s: LocalPlayerState): string {
  return JSON.stringify({
    t: 'u',
    x: Math.round(s.x * 100) / 100,
    y: Math.round(s.y * 100) / 100,
    z: Math.round(s.z * 100) / 100,
    r: Math.round(s.r * 1000) / 1000,
    s: Math.round(s.s * 100) / 100,
    m: s.m,
    a: s.a,
    g: s.g,
    v: s.v,
  });
}

export function parseServerMessage(raw: string): ServerMessage | null {
  if (raw === 'q') return null;
  try {
    const obj = JSON.parse(raw);
    if (!obj || typeof obj !== 'object' || typeof obj.t !== 'string') return null;
    return obj as ServerMessage;
  } catch {
    return null;
  }
}

export function normalizeWsUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'ws:' && u.protocol !== 'wss:') return null;
    return u.origin + u.pathname.replace(/\/+$/, '');
  } catch {
    return null;
  }
}
