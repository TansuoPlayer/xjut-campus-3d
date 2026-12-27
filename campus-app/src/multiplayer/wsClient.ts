import {
  MP_CHAT_COOLDOWN_MS,
  MP_HEARTBEAT_MS,
  MP_HIDDEN_TIMEOUT_MS,
  MP_IDLE_TIMEOUT_MS,
  MP_MAX_ROOM_PLAYERS,
  nextLobbyRoom,
  parseServerMessage,
  sanitizeChat,
  sanitizeNick,
  type ServerMessage,
} from './protocol';

export interface WsClientCallbacks {
  onMessage: (msg: ServerMessage) => void;
  onStatusChange: (status: { connected: boolean; connecting: boolean; room: string; reason?: string }) => void;
  onToast: (msg: string, durationMs?: number) => void;
}

export interface WsConnectOptions {
  url: string;
  room: string;
  nick: string;
  idleTimeoutMs?: number;
  hiddenTimeoutMs?: number;
}

const RECONNECT_DELAYS_MS = [2000, 5000, 10000];

export class MpWsClient {
  private ws: WebSocket | null = null;
  private cb: WsClientCallbacks;
  private currentUrl = '';
  private currentRoom = 'lobby-1';
  private currentNick = '';
  private idleTimeoutMs = MP_IDLE_TIMEOUT_MS;
  private hiddenTimeoutMs = MP_HIDDEN_TIMEOUT_MS;
  private manualClose = false;
  private connected = false;
  private connecting = false;
  private reconnectAttempts = 0;
  private reconnectTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private watchdogTimer: number | null = null;
  private hiddenTimer: number | null = null;
  private lastActiveAt = Date.now();
  private lastChatAt = 0;
  private lastCloseReason = '';
  public sentCount = 0;
  public recvCount = 0;
  public lastSentAt = 0;
  public cap = MP_MAX_ROOM_PLAYERS;

  private readonly onUserActivity = () => {
    this.lastActiveAt = Date.now();
  };

  constructor(cb: WsClientCallbacks) {
    this.cb = cb;
  }

  private bindActivityListeners(on: boolean) {
    if (on) {
      window.addEventListener('pointerdown', this.onUserActivity, { passive: true });
      window.addEventListener('keydown', this.onUserActivity, { passive: true });
      window.addEventListener('touchstart', this.onUserActivity, { passive: true });
    } else {
      window.removeEventListener('pointerdown', this.onUserActivity);
      window.removeEventListener('keydown', this.onUserActivity);
      window.removeEventListener('touchstart', this.onUserActivity);
    }
  }

  private clearTimers() {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.watchdogTimer !== null) {
      window.clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
    if (this.hiddenTimer !== null) {
      window.clearTimeout(this.hiddenTimer);
      this.hiddenTimer = null;
    }
  }

  markActive() {
    this.lastActiveAt = Date.now();
  }

  connect(opts: WsConnectOptions) {
    this.disconnect('switch', false);
    this.currentUrl = opts.url;
    this.currentRoom = opts.room;
    this.currentNick = opts.nick;
    this.idleTimeoutMs = opts.idleTimeoutMs ?? MP_IDLE_TIMEOUT_MS;
    this.hiddenTimeoutMs = opts.hiddenTimeoutMs ?? MP_HIDDEN_TIMEOUT_MS;
    this.manualClose = false;
    this.reconnectAttempts = 0;
    this.lastCloseReason = '';
    this.lastActiveAt = Date.now();
    this.bindActivityListeners(true);
    this.openSocket();
  }

  private openSocket() {
    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }

    const q = new URLSearchParams({ room: this.currentRoom });
    if (this.currentNick) q.set('nick', this.currentNick);
    const fullUrl = `${this.currentUrl}?${q.toString()}`;

    this.connecting = true;
    this.connected = false;
    this.cb.onStatusChange({ connected: false, connecting: true, room: this.currentRoom });

    let sock: WebSocket;
    try {
      sock = new WebSocket(fullUrl);
    } catch (err) {
      this.connecting = false;
      this.lastCloseReason = 'invalid_url';
      this.cb.onToast(`联机地址无效：${String(err)}`, 2600);
      this.cb.onStatusChange({ connected: false, connecting: false, room: this.currentRoom, reason: 'invalid_url' });
      return;
    }
    this.ws = sock;

    let overflowNext: string | null = null;

    sock.onopen = () => {
      if (this.ws !== sock) return;
      this.connecting = false;
      this.connected = true;
      this.reconnectAttempts = 0;
      this.lastActiveAt = Date.now();
      this.cb.onStatusChange({ connected: true, connecting: false, room: this.currentRoom });

      // Edge-answered 'p' -> 'q' heartbeat (zero Durable Object wakeups)
      this.heartbeatTimer = window.setInterval(() => {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          this.ws.send('p');
        }
      }, MP_HEARTBEAT_MS);

      // Watchdog: auto-leave after idleTimeoutMs (default 3 min) without input or motion
      this.watchdogTimer = window.setInterval(() => {
        if (!this.connected) return;
        if (Date.now() - this.lastActiveAt >= this.idleTimeoutMs) {
          this.disconnect('idle', true);
          this.cb.onToast('已超过 3 分钟无操作，自动退出联机回到单机模式', 3200);
        }
      }, Math.min(1000, Math.max(250, Math.floor(this.idleTimeoutMs / 4))));
    };

    sock.onmessage = (ev) => {
      if (this.ws !== sock) return;
      if (typeof ev.data !== 'string') return;
      if (ev.data === 'q') return;
      this.recvCount += 1;
      const msg = parseServerMessage(ev.data);
      if (!msg) return;
      if (msg.t === 'welcome') {
        this.cap = msg.cap || MP_MAX_ROOM_PLAYERS;
        this.currentRoom = msg.room;
        this.currentNick = msg.nick;
      } else if (msg.t === 'err' && msg.code === 'ROOM_FULL') {
        overflowNext = msg.nextRoom ?? nextLobbyRoom(this.currentRoom);
        if (!overflowNext) {
          this.manualClose = true;
          this.cb.onToast(`房间 ${msg.room || this.currentRoom} 已满（${this.cap} 人），请稍后或换用私密房号`, 3200);
        }
        return;
      }
      this.cb.onMessage(msg);
    };

    sock.onclose = (ev) => {
      if (this.ws !== sock) return;
      this.ws = null;
      this.clearTimers();
      this.connected = false;
      this.connecting = false;

      if (overflowNext) {
        const next = overflowNext;
        overflowNext = null;
        this.cb.onToast(`公共大厅 ${this.currentRoom} 已满，自动为您切换至 ${next}`, 2600);
        this.currentRoom = next;
        this.openSocket();
        return;
      }

      if (this.manualClose || ev.code === 4001) {
        this.bindActivityListeners(false);
        this.cb.onStatusChange({
          connected: false,
          connecting: false,
          room: this.currentRoom,
          reason: this.lastCloseReason || ev.reason || 'closed',
        });
        return;
      }

      if (this.reconnectAttempts < RECONNECT_DELAYS_MS.length) {
        const delay = RECONNECT_DELAYS_MS[this.reconnectAttempts++];
        this.cb.onToast(`联机断开，${Math.round(delay / 1000)} 秒后重试 (${this.reconnectAttempts}/${RECONNECT_DELAYS_MS.length})`, 2200);
        this.cb.onStatusChange({ connected: false, connecting: true, room: this.currentRoom, reason: 'reconnecting' });
        this.reconnectTimer = window.setTimeout(() => {
          this.reconnectTimer = null;
          if (!this.manualClose) this.openSocket();
        }, delay);
      } else {
        this.bindActivityListeners(false);
        this.lastCloseReason = 'reconnect_exhausted';
        this.cb.onToast('联机多次重连失败，已自动返回单机模式', 3000);
        this.cb.onStatusChange({ connected: false, connecting: false, room: this.currentRoom, reason: 'reconnect_exhausted' });
      }
    };

    sock.onerror = () => {
      // onclose handles fallback & reconnect
    };
  }

  onVisibilityChange(hidden: boolean) {
    if (!this.connected && !this.connecting) return;
    if (hidden) {
      if (this.hiddenTimer === null) {
        this.hiddenTimer = window.setTimeout(() => {
          this.hiddenTimer = null;
          if (document.hidden && (this.connected || this.connecting)) {
            this.disconnect('hidden', true);
            this.cb.onToast('后台挂起超过 30 秒，已自动释放联机席位', 2800);
          }
        }, this.hiddenTimeoutMs);
      }
    } else if (this.hiddenTimer !== null) {
      window.clearTimeout(this.hiddenTimer);
      this.hiddenTimer = null;
    }
  }

  private sendRaw(payload: string): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(payload);
    this.sentCount += 1;
    this.lastSentAt = Date.now();
    return true;
  }

  sendState(encoded: string): boolean {
    return this.sendRaw(encoded);
  }

  sendChat(raw: string): boolean {
    const clean = sanitizeChat(raw);
    if (!clean) return false;
    const now = Date.now();
    if (now - this.lastChatAt < MP_CHAT_COOLDOWN_MS) {
      const waitS = ((MP_CHAT_COOLDOWN_MS - (now - this.lastChatAt)) / 1000).toFixed(1);
      this.cb.onToast(`发言太快啦，请 ${waitS}s 后再发`, 1500);
      return false;
    }
    this.lastActiveAt = now;
    if (this.sendRaw(JSON.stringify({ t: 'c', text: clean }))) {
      this.lastChatAt = now;
      return true;
    }
    return false;
  }

  sendEvent(act: number): boolean {
    this.lastActiveAt = Date.now();
    return this.sendRaw(JSON.stringify({ t: 'e', a: act }));
  }

  sendRename(raw: string): boolean {
    const clean = sanitizeNick(raw);
    if (!clean) return false;
    this.currentNick = clean;
    this.lastActiveAt = Date.now();
    return this.sendRaw(JSON.stringify({ t: 'n', nick: clean }));
  }

  disconnect(reason = 'manual', emitStatus = true) {
    this.manualClose = true;
    this.lastCloseReason = reason;
    this.clearTimers();
    this.bindActivityListeners(false);
    const sock = this.ws;
    this.ws = null;
    if (sock) {
      try {
        sock.onopen = null;
        sock.onmessage = null;
        sock.onerror = null;
        sock.onclose = null;
        sock.close(1000, reason);
      } catch {
        // ignore
      }
    }
    this.connected = false;
    this.connecting = false;
    if (emitStatus) {
      this.cb.onStatusChange({ connected: false, connecting: false, room: this.currentRoom, reason });
    }
  }

  isConnected(): boolean {
    return this.connected;
  }

  isConnecting(): boolean {
    return this.connecting;
  }

  getRoom(): string {
    return this.currentRoom;
  }

  getNick(): string {
    return this.currentNick;
  }

  resetStats() {
    this.sentCount = 0;
    this.recvCount = 0;
    this.lastSentAt = 0;
  }

  dispose() {
    this.disconnect('dispose', false);
  }
}
