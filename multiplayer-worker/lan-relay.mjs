/**
 * Zero-dependency local LAN WebSocket relay (pure Node.js http + crypto, RFC 6455).
 * Mirrors Cloudflare Durable Object CampusRoomDO protocol 1:1 for offline/LAN demos & QA.
 *
 * Usage: node lan-relay.mjs   (env: PORT=8787)
 */
import crypto from 'node:crypto';
import http from 'node:http';

const PORT = Number(process.env.PORT || 8787);
const MAX_ROOM_PLAYERS = 12;
const MAX_PAYLOAD_BYTES = 256;
const MAX_MSG_PER_SEC = 10;
const HARD_FLOOD_PER_SEC = 30;
const CHAT_COOLDOWN_MS = 1500;
const ROOM_RE = /^[a-z0-9_-]{4,12}$/i;
const LOBBY_RE = /^lobby-([1-4])$/;
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

/** @type {Map<string, Set<object>>} */
const rooms = new Map();

function stripCtrl(input) {
  return String(input ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim();
}

function sanitizeNick(raw, fallbackId) {
  const clean = stripCtrl(raw).slice(0, 12);
  if (clean.length > 0) return clean;
  const digits = ((parseInt(fallbackId.slice(1), 36) % 9000) + 1000).toString();
  return `新工同学#${digits}`;
}

function sanitizeChat(raw) {
  if (typeof raw !== 'string') return '';
  return stripCtrl(raw).slice(0, 40);
}

function nextLobbyRoom(roomId) {
  const m = LOBBY_RE.exec(roomId);
  return m ? `lobby-${Number(m[1]) + 1}` : null;
}

function finiteClamp(val, fallback, min, max) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function enumInt(val, fallback, min, max) {
  const n = Math.floor(Number(val));
  if (!Number.isFinite(n)) return fallback;
  return n >= min && n <= max ? n : fallback;
}

function publicPeer(att) {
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

function makePid() {
  return 'p' + crypto.randomBytes(4).toString('hex').slice(0, 6);
}

function encodeFrame(opcode, payloadBuf) {
  const len = payloadBuf.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payloadBuf]);
}

function sendText(client, text) {
  if (client.closed || client.socket.destroyed) return;
  try {
    client.socket.write(encodeFrame(0x1, Buffer.from(text, 'utf8')));
  } catch {
    // ignore
  }
}

function closeClient(client, code = 1000, reason = '') {
  if (client.closed) return;
  client.closed = true;
  if (!client.socket.destroyed) {
    const rBuf = Buffer.from(reason, 'utf8').subarray(0, 120);
    const body = Buffer.alloc(2 + rBuf.length);
    body.writeUInt16BE(code, 0);
    rBuf.copy(body, 2);
    try {
      client.socket.write(encodeFrame(0x8, body));
      client.socket.end();
    } catch {
      client.socket.destroy();
    }
  }
}

function broadcast(roomSet, payload, exclude = null) {
  for (const peer of roomSet) {
    if (peer !== exclude) sendText(peer, payload);
  }
}

function handleMessage(roomSet, client, text) {
  if (text === 'p') {
    sendText(client, 'q');
    return;
  }
  if (text.length > MAX_PAYLOAD_BYTES) return;

  const att = client.att;
  const now = Date.now();
  if (now - att.winStart >= 1000) {
    att.winStart = now;
    att.winCount = 1;
  } else {
    att.winCount += 1;
    if (att.winCount > HARD_FLOOD_PER_SEC) {
      closeClient(client, 1008, 'RATE_LIMIT');
      return;
    }
    if (att.winCount > MAX_MSG_PER_SEC) return;
  }

  let msg;
  try {
    msg = JSON.parse(text);
    if (!msg || typeof msg !== 'object') return;
  } catch {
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
    broadcast(
      roomSet,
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
      client
    );
    return;
  }

  if (type === 'c') {
    if (now - att.lastChat < CHAT_COOLDOWN_MS) {
      sendText(client, JSON.stringify({ t: 'err', code: 'CHAT_COOLDOWN' }));
      return;
    }
    const clean = sanitizeChat(msg.text);
    if (!clean) return;
    att.lastChat = now;
    broadcast(roomSet, JSON.stringify({ t: 'c', id: att.id, text: clean }));
    return;
  }

  if (type === 'n') {
    att.nick = sanitizeNick(typeof msg.nick === 'string' ? msg.nick : '', att.id);
    broadcast(roomSet, JSON.stringify({ t: 'n', id: att.id, nick: att.nick }));
    return;
  }

  if (type === 'e') {
    const act = enumInt(msg.a, -1, 4, 6);
    if (act >= 4) broadcast(roomSet, JSON.stringify({ t: 'e', id: att.id, a: act }), client);
  }
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  if (url.pathname === '/health') {
    const summary = {};
    for (const [r, set] of rooms.entries()) summary[r] = set.size;
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify({ ok: true, service: 'xjut-campus-mp-lan', maxRoom: MAX_ROOM_PLAYERS, rooms: summary }));
    return;
  }
  res.writeHead(426, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Expected WebSocket upgrade');
});

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key || typeof key !== 'string') {
    socket.destroy();
    return;
  }

  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  const rawRoom = (url.searchParams.get('room') || 'lobby-1').toLowerCase();
  if (!ROOM_RE.test(rawRoom)) {
    socket.write('HTTP/1.1 400 Bad Request\r\n\r\nInvalid room id');
    socket.destroy();
    return;
  }

  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write(
    [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '\r\n',
    ].join('\r\n')
  );

  let roomSet = rooms.get(rawRoom);
  if (!roomSet) {
    roomSet = new Set();
    rooms.set(rawRoom, roomSet);
  }

  const client = { socket, closed: false, att: null };

  if (roomSet.size >= MAX_ROOM_PLAYERS) {
    sendText(
      client,
      JSON.stringify({
        t: 'err',
        code: 'ROOM_FULL',
        room: rawRoom,
        nextRoom: nextLobbyRoom(rawRoom),
      })
    );
    closeClient(client, 4001, 'ROOM_FULL');
    return;
  }

  const pid = makePid();
  client.att = {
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

  const peers = [];
  for (const peer of roomSet) peers.push(publicPeer(peer.att));
  roomSet.add(client);

  sendText(
    client,
    JSON.stringify({
      t: 'welcome',
      id: pid,
      room: rawRoom,
      cap: MAX_ROOM_PLAYERS,
      nick: client.att.nick,
      peers,
    })
  );
  broadcast(roomSet, JSON.stringify({ t: 'j', peer: publicPeer(client.att) }), client);

  let buf = Buffer.alloc(0);
  let left = false;
  const cleanup = () => {
    if (left) return;
    left = true;
    client.closed = true;
    roomSet.delete(client);
    if (roomSet.size === 0) rooms.delete(rawRoom);
    else broadcast(roomSet, JSON.stringify({ t: 'l', id: client.att.id }));
  };

  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const b0 = buf[0];
      const b1 = buf[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let offset = 2;

      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        const bigLen = buf.readBigUInt64BE(2);
        if (bigLen > 4096n) {
          closeClient(client, 1009, 'FRAME_TOO_LARGE');
          cleanup();
          return;
        }
        len = Number(bigLen);
        offset = 10;
      }

      if (len > 4096) {
        closeClient(client, 1009, 'FRAME_TOO_LARGE');
        cleanup();
        return;
      }

      const maskLen = masked ? 4 : 0;
      if (buf.length < offset + maskLen + len) return;

      let mask = null;
      if (masked) {
        mask = buf.subarray(offset, offset + 4);
        offset += 4;
      }
      const payload = Buffer.from(buf.subarray(offset, offset + len));
      buf = buf.subarray(offset + len);

      if (mask) {
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      }

      if (opcode === 0x8) {
        closeClient(client, 1000, 'bye');
        cleanup();
        return;
      }
      if (opcode === 0x9) {
        if (!client.closed && !socket.destroyed) socket.write(encodeFrame(0xA, payload));
        continue;
      }
      if (opcode === 0x1) {
        handleMessage(roomSet, client, payload.toString('utf8'));
      }
    }
  });

  socket.on('close', cleanup);
  socket.on('error', cleanup);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[xjut-mp-lan] listening on ws://0.0.0.0:${PORT} (health: http://127.0.0.1:${PORT}/health)`);
});
