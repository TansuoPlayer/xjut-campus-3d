import './multiplayer.css';
import { MpPanel } from './mpPanel';
import {
  angleDelta,
  encodeStatePacket,
  generateDefaultNick,
  modeStatusLabel,
  MP_MAX_ROOM_PLAYERS,
  MpAction,
  MpMode,
  normalizeRoomId,
  normalizeWsUrl,
  sanitizeNick,
  type LocalPlayerState,
  type MultiplayerHost,
  type MultiplayerSession,
} from './protocol';
import { RemoteEntitiesManager } from './remoteEntities';
import { MpWsClient } from './wsClient';

export function createMultiplayerSession(host: MultiplayerHost): MultiplayerSession {
  const remotes = new RemoteEntitiesManager(host);
  let selfId = '';
  let selfNick = '';
  let lastSent: LocalPlayerState | null = null;
  let lastSendMs = 0;

  const syncUi = () => {
    const connected = ws.isConnected();
    const connecting = ws.isConnecting();
    const count = connected ? remotes.count() + 1 : 0;
    const room = ws.getRoom();
    panel.setStatus({ connected, connecting, room, count, cap: ws.cap });
    host.onBadgeChange({ connected, connecting, count, cap: ws.cap, room });
    if (connected) {
      const local = host.getLocalState();
      panel.setMembers([
        {
          id: selfId || 'self',
          nick: selfNick || '我',
          modeLabel: modeStatusLabel(local.m),
          isSelf: true,
        },
        ...remotes.getList(),
      ]);
    } else {
      panel.setMembers([]);
    }
  };

  const ws = new MpWsClient({
    onToast: (msg, ms) => host.showToast(msg, ms),
    onStatusChange: (st) => {
      if (!st.connected && !st.connecting) {
        selfId = '';
        lastSent = null;
        remotes.clearAll();
      }
      syncUi();
    },
    onMessage: (msg) => {
      switch (msg.t) {
        case 'welcome':
          selfId = msg.id;
          selfNick = msg.nick;
          lastSent = null;
          remotes.clearAll();
          for (const p of msg.peers) remotes.upsert(p);
          host.showToast(`已进入 ${msg.room}（${msg.peers.length + 1}/${msg.cap}）`, 2200);
          // Send initial state once so peers immediately know our mode (e.g. orbit 俯瞰中 or ground)
          {
            const init = host.getLocalState();
            ws.sendState(encodeStatePacket(init));
            lastSent = { ...init };
            lastSendMs = performance.now();
          }
          syncUi();
          break;
        case 'j':
          if (msg.peer.id !== selfId) {
            remotes.upsert(msg.peer);
            syncUi();
          }
          break;
        case 'u':
          if (msg.id !== selfId) {
            remotes.applyState(msg.id, msg.x, msg.y, msg.z, msg.r, msg.s, msg.m, msg.a, msg.g, msg.v);
            syncUi();
          }
          break;
        case 'c':
          if (msg.id === selfId) {
            host.showToast(`我：${msg.text}`, 2200);
          } else {
            remotes.showBubble(msg.id, msg.text);
          }
          break;
        case 'n':
          if (msg.id === selfId) selfNick = msg.nick;
          else remotes.rename(msg.id, msg.nick);
          syncUi();
          break;
        case 'e':
          if (msg.id !== selfId) remotes.triggerEvent(msg.id, msg.a);
          break;
        case 'l':
          remotes.remove(msg.id);
          syncUi();
          break;
        case 'err':
          if (msg.code === 'CHAT_COOLDOWN') {
            host.showToast('发言太快啦，请稍等 1.5 秒', 1500);
          }
          break;
      }
    },
  });

  const panel = new MpPanel(host.hudRoot, {
    onInputFocus: () => host.onInputFocus?.(),
    onToast: (t, ms) => host.showToast(t, ms),
    onJoin: (opts) => {
      const nick = sanitizeNick(opts.nick) || generateDefaultNick();
      selfNick = nick;
      ws.connect({ url: opts.url, room: opts.room, nick });
    },
    onLeave: () => {
      ws.disconnect('manual', true);
      host.showToast('已退出联机，回到单机模式', 1800);
    },
    onSendChat: (text) => ws.sendChat(text),
    onWave: () => {
      if (!ws.isConnected()) return;
      ws.sendEvent(MpAction.Wave);
      host.onTriggerLocalAction?.('wave');
      host.showToast('👋 已向周围挥手', 1200);
    },
  });

  const session: MultiplayerSession = {
    togglePanel: () => panel.toggle(),
    openPanel: () => panel.show(),
    closePanel: () => panel.hide(),
    isPanelOpen: () => panel.isOpen(),
    connect: (opts) => {
      const inputs = panel.getInputs();
      const rawUrl = opts.url ?? inputs.url;
      const normUrl = normalizeWsUrl(rawUrl);
      if (!normUrl) {
        host.showToast('无效的 WebSocket 服务器地址', 2400);
        return;
      }
      const room = normalizeRoomId(opts.room ?? inputs.room) || 'lobby-1';
      const nick = sanitizeNick(opts.nick ?? inputs.nick) || generateDefaultNick();
      selfNick = nick;
      ws.connect({
        url: normUrl,
        room,
        nick,
        idleTimeoutMs: opts.idleTimeoutMs,
        hiddenTimeoutMs: opts.hiddenTimeoutMs,
      });
    },
    disconnect: (reason = 'manual') => ws.disconnect(reason, true),
    sendChat: (text) => ws.sendChat(text),
    sendEvent: (act) => {
      if (ws.isConnected()) ws.sendEvent(act);
    },
    tick: (dt, elapsed) => {
      if (!ws.isConnected()) return;
      remotes.update(dt, elapsed);

      const cur = host.getLocalState();
      const now = performance.now();
      if (!lastSent) {
        ws.sendState(encodeStatePacket(cur));
        lastSent = { ...cur };
        lastSendMs = now;
        syncUi();
        return;
      }

      const metaChanged =
        cur.m !== lastSent.m || cur.a !== lastSent.a || cur.g !== lastSent.g || cur.v !== lastSent.v;

      // In orbit overview mode, emit only on mode/gender change (0 periodic spam)
      if (cur.m === MpMode.Orbit) {
        if (metaChanged) {
          ws.sendState(encodeStatePacket(cur));
          lastSent = { ...cur };
          lastSendMs = now;
          ws.markActive();
          syncUi();
        }
        return;
      }

      const dx = cur.x - lastSent.x;
      const dy = cur.y - lastSent.y;
      const dz = cur.z - lastSent.z;
      const moved = dx * dx + dy * dy + dz * dz >= 0.03 * 0.03;
      const turned = Math.abs(angleDelta(lastSent.r, cur.r)) >= 0.03;

      if (!metaChanged && !moved && !turned) {
        // Strict 0 packets when stationary
        return;
      }

      const isFast = cur.m === MpMode.Drive || cur.m === MpMode.Bike || cur.a === MpAction.Run;
      const minIntervalMs = isFast ? 125 : 166; // 8Hz fast, 6Hz walk/sit
      if (metaChanged || now - lastSendMs >= minIntervalMs) {
        ws.sendState(encodeStatePacket(cur));
        lastSent = { ...cur };
        lastSendMs = now;
        if (moved || turned) ws.markActive();
        if (metaChanged) syncUi();
      }
    },
    onVisibilityChange: (hidden) => ws.onVisibilityChange(hidden),
    getStats: () => ({
      connected: ws.isConnected(),
      connecting: ws.isConnecting(),
      room: ws.getRoom(),
      selfId,
      selfNick,
      peerCount: remotes.count(),
      cap: ws.cap || MP_MAX_ROOM_PLAYERS,
      sentCount: ws.sentCount,
      recvCount: ws.recvCount,
      lastSentAt: ws.lastSentAt,
      lastCloseReason: '',
    }),
    getRemoteDebugInfo: () => remotes.getDebugInfo(),
    dispose: () => {
      ws.dispose();
      remotes.dispose();
      panel.dispose();
    },
  };

  return session;
}
