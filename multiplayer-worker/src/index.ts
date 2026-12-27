import { DurableObject } from 'cloudflare:workers';

export interface Env {
  CAMPUS_ROOM: DurableObjectNamespace<CampusRoomDO>;
  ALLOWED_ORIGINS?: string;
}

const MAX_ROOM_PLAYERS = 12;
const MAX_PAYLOAD_BYTES = 256;
const MAX_MSG_PER_SEC = 10;
const HARD_FLOOD_PER_SEC = 30;
const CHAT_COOLDOWN_MS = 1500;
const ROOM_RE = /^[a-z0-9_-]{4,12}$/i;
const LOBBY_RE = /^lobby-([1-4])$/;

interface PeerAttachment {
  id: string;
  nick: string;
  g: number;
  m: number;
  a: number;
  v: number;
  x: number;
  y: number;
  z: number;
  r: number;
  s: number;
  lastChat: number;
  winStart: number;
  winCount: number;
}

function stripCtrl(input: string): string {
  return input.replace(/[\u0000-\u001f\u007f]/g, '').trim();
}

function sanitizeNick(raw: string | null | undefined, fallbackId: string): string {
  const clean = stripCtrl(String(raw ?? '')).slice(0, 12);
  if (clean.length > 0) return clean;
  const digits = (parseInt(fallbackId.slice(1), 36) % 9000 + 1000).toString();
  return `新工同学#${digits}`;
}

function sanitizeChat(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return stripCtrl(raw).slice(0, 40);
}

function isOriginAllowed(origin: string | null, rawAllowList: string | undefined): boolean {
  if (!origin) return true; // Non-browser health checks / CLI clients
  const list = (rawAllowList || 'https://*.pages.dev,http://localhost:*,http://127.0.0.1:*')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const pat of list) {
    if (pat === '*') return true;
    const escaped = pat.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*');
    if (new RegExp(`^${escaped}$`, 'i').test(origin)) return true;
  }
  return false;
}

function nextLobbyRoom(roomId: string): string | null {
  const m = LOBBY_RE.exec(roomId);
  return m ? `lobby-${Number(m[1]) + 1}` : null;
}

function publicPeer(att: PeerAttachment) {
  return {
    id: att.id,
    nick: att.nick,
    g: att.g,
    m: att.m,
    a: att.a,
    v: att.v,
    x: att.x,
    y: att.y,
    z: att.z,
    r: att.r,
    s: att.s,
  };
}

function finiteClamp(val: unknown, fallback: number, min: number, max: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function enumInt(val: unknown, fallback: number, min: number, max: number): number {
  const n = Math.floor(Number(val));
  if (!Number.isFinite(n)) return fallback;
  return n >= min && n <= max ? n : fallback;
}

function makePid(): string {
  const rand = crypto.getRandomValues(new Uint32Array(1))[0];
  return 'p' + rand.toString(36).slice(0, 6).padStart(6, '0');
}

export class CampusRoomDO extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Edge handles keep-alive pings ('p' -> 'q') without waking this Durable Object (0 GB-s while idle)
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('p', 'q'));
  }

  private broadcast(payload: string, exclude?: WebSocket) {
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === exclude) continue;
      try {
        ws.send(payload);
      } catch {
        // Stale socket cleaned up on close/error
      }
    }
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 });
    }
    const url = new URL(request.url);
    const rawRoom = (url.searchParams.get('room') || 'lobby-1').toLowerCase();
    const roomId = ROOM_RE.test(rawRoom) ? rawRoom : 'lobby-1';
    const existing = this.ctx.getWebSockets();

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    if (existing.length >= MAX_ROOM_PLAYERS) {
      // Do not register with Hibernation set; send structured ROOM_FULL and close immediately
      server.accept();
      server.send(
        JSON.stringify({
          t: 'err',
          code: 'ROOM_FULL',
          room: roomId,
          nextRoom: nextLobbyRoom(roomId),
        })
      );
      server.close(4001, 'ROOM_FULL');
      return new Response(null, { status: 101, webSocket: client });
    }

    const pid = makePid();
    const att: PeerAttachment = {
      id: pid,
      nick: sanitizeNick(url.searchParams.get('nick'), pid),
      g: 0,
      m: 0,
      a: 0,
      v: 0,
      x: 0,
      y: 0.16,
      z: -150,
      r: 0,
      s: 0,
      lastChat: 0,
      winStart: 0,
      winCount: 0,
    };

    server.serializeAttachment(att);
    this.ctx.acceptWebSocket(server);

    const peers: ReturnType<typeof publicPeer>[] = [];
    for (const ws of existing) {
      const pAtt = ws.deserializeAttachment() as PeerAttachment | null;
      if (pAtt && pAtt.id !== pid) peers.push(publicPeer(pAtt));
    }

    server.send(
      JSON.stringify({
        t: 'welcome',
        id: pid,
        room: roomId,
        cap: MAX_ROOM_PLAYERS,
        nick: att.nick,
        peers,
      })
    );
    this.broadcast(JSON.stringify({ t: 'j', peer: publicPeer(att) }), server);

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (typeof message !== 'string') return;
    if (message.length > MAX_PAYLOAD_BYTES) return;
    const att = ws.deserializeAttachment() as PeerAttachment | null;
    if (!att) return;

    const now = Date.now();
    if (now - att.winStart >= 1000) {
      att.winStart = now;
      att.winCount = 1;
    } else {
      att.winCount += 1;
      if (att.winCount > HARD_FLOOD_PER_SEC) {
        try {
          ws.close(1008, 'RATE_LIMIT');
        } catch {
          // ignore
        }
        return;
      }
      if (att.winCount > MAX_MSG_PER_SEC) {
        ws.serializeAttachment(att);
        return;
      }
    }

    let msg: Record<string, unknown>;
    try {
      const parsed = JSON.parse(message);
      if (!parsed || typeof parsed !== 'object') {
        ws.serializeAttachment(att);
        return;
      }
      msg = parsed as Record<string, unknown>;
    } catch {
      ws.serializeAttachment(att);
      return;
    }

    const type = msg.t;
    if (type === 'u') {
      att.x = Math.round(finiteClamp(msg.x, att.x, -4000, 4000) * 100) / 100;
      att.y = Math.round(finiteClamp(msg.y, att.y, -50, 500) * 100) / 100;
      att.z = Math.round(finiteClamp(msg.z, att.z, -4000, 4000) * 100) / 100;
      att.r = Math.round(finiteClamp(msg.r, att.r, -Math.PI * 4, Math.PI * 4) * 1000) / 1000;
      att.s = Math.round(finiteClamp(msg.s, att.s, 0, 120) * 100) / 100;
      att.m = enumInt(msg.m, att.m, 0, 5);
      att.a = enumInt(msg.a, att.a, 0, 6);
      att.g = enumInt(msg.g, att.g, 0, 2);
      att.v = enumInt(msg.v, att.v, 0, 4);
      ws.serializeAttachment(att);
      this.broadcast(
        JSON.stringify({
          t: 'u',
          id: att.id,
          x: att.x,
          y: att.y,
          z: att.z,
          r: att.r,
          s: att.s,
          m: att.m,
          a: att.a,
          g: att.g,
          v: att.v,
        }),
        ws
      );
      return;
    }

    if (type === 'c') {
      if (now - att.lastChat < CHAT_COOLDOWN_MS) {
        ws.serializeAttachment(att);
        ws.send(JSON.stringify({ t: 'err', code: 'CHAT_COOLDOWN' }));
        return;
      }
      const clean = sanitizeChat(msg.text);
      if (!clean) {
        ws.serializeAttachment(att);
        return;
      }
      att.lastChat = now;
      ws.serializeAttachment(att);
      this.broadcast(JSON.stringify({ t: 'c', id: att.id, text: clean }));
      return;
    }

    if (type === 'n') {
      const nextNick = sanitizeNick(typeof msg.nick === 'string' ? msg.nick : '', att.id);
      att.nick = nextNick;
      ws.serializeAttachment(att);
      this.broadcast(JSON.stringify({ t: 'n', id: att.id, nick: nextNick }));
      return;
    }

    if (type === 'e') {
      const act = enumInt(msg.a, -1, 4, 6);
      ws.serializeAttachment(att);
      if (act >= 4) {
        this.broadcast(JSON.stringify({ t: 'e', id: att.id, a: act }), ws);
      }
      return;
    }

    ws.serializeAttachment(att);
  }

  private handleLeave(ws: WebSocket) {
    const att = ws.deserializeAttachment() as PeerAttachment | null;
    if (att) {
      this.broadcast(JSON.stringify({ t: 'l', id: att.id }), ws);
    }
  }

  async webSocketClose(ws: WebSocket) {
    this.handleLeave(ws);
  }

  async webSocketError(ws: WebSocket) {
    this.handleLeave(ws);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/health') {
      return Response.json({ ok: true, service: 'xjut-campus-mp', maxRoom: MAX_ROOM_PLAYERS });
    }
    const origin = request.headers.get('Origin');
    if (!isOriginAllowed(origin, env.ALLOWED_ORIGINS)) {
      return new Response('Forbidden Origin', { status: 403 });
    }
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 });
    }
    const rawRoom = (url.searchParams.get('room') || 'lobby-1').toLowerCase();
    if (!ROOM_RE.test(rawRoom)) {
      return new Response('Invalid room id (4-12 chars: a-z, 0-9, _, -)', { status: 400 });
    }
    const stub = env.CAMPUS_ROOM.getByName(rawRoom);
    return stub.fetch(request);
  },
} satisfies ExportedHandler<Env>;
