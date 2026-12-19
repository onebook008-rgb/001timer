import 'dotenv/config';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';

type ClientRole = 'controller' | 'display';

interface ClientMeta {
  ws: WebSocket;
  roomId: string | null;
  role: ClientRole | null;
  isAlive: boolean;
}

interface RoomRecord {
  id: string;
  isRunning: boolean;
  accumulatedMs: number;
  startedAtMs: number;
  clients: Set<ClientMeta>;
  lastActivityMs: number;
}

const PORT = Number(process.env.PORT) || 3000;
const MAX_ROOMS = 5000;
const ROOM_TTL_MS = 2 * 60 * 60 * 1000;
const ROOM_ID_REGEX = /^\d{6}$/;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rooms = new Map<string, RoomRecord>();

function computeElapsedMs(room: RoomRecord, now = Date.now()): number {
  if (!room.isRunning) {
    return room.accumulatedMs;
  }
  return room.accumulatedMs + Math.max(0, now - room.startedAtMs);
}

function getPresenceCounts(room: RoomRecord): {
  controllerCount: number;
  displayCount: number;
} {
  let controllerCount = 0;
  let displayCount = 0;
  for (const client of room.clients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    if (client.role === 'controller') controllerCount += 1;
    if (client.role === 'display') displayCount += 1;
  }
  return { controllerCount, displayCount };
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastRoomState(room: RoomRecord): void {
  const now = Date.now();
  const elapsedMs = computeElapsedMs(room, now);
  const { controllerCount, displayCount } = getPresenceCounts(room);

  const payload = {
    type: 'state:sync',
    roomId: room.id,
    isRunning: room.isRunning,
    elapsedMs,
    serverTimeMs: now,
    controllerCount,
    displayCount,
  };

  for (const client of room.clients) {
    sendJson(client.ws, payload);
  }
}

function broadcastPresence(room: RoomRecord): void {
  const { controllerCount, displayCount } = getPresenceCounts(room);
  const payload = {
    type: 'presence:update',
    roomId: room.id,
    controllerCount,
    displayCount,
  };

  for (const client of room.clients) {
    sendJson(client.ws, payload);
  }
}

function generateRoomCode(): string | null {
  if (rooms.size >= MAX_ROOMS) {
    return null;
  }
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const code = String(crypto.randomInt(100000, 1000000));
    if (!rooms.has(code)) {
      return code;
    }
  }
  return null;
}

function detachClientFromRoom(meta: ClientMeta): void {
  if (!meta.roomId) return;
  const room = rooms.get(meta.roomId);
  meta.roomId = null;
  meta.role = null;
  if (!room) return;
  room.clients.delete(meta);
  room.lastActivityMs = Date.now();
  broadcastPresence(room);
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '8kb' }));

  app.post('/api/rooms', (req, res) => {
    const roomId = generateRoomCode();
    if (!roomId) {
      res.status(503).json({ error: 'Server room capacity reached. Try again later.' });
      return;
    }

    const rawElapsed = req.body?.initialElapsedMs;
    const rawRunning = req.body?.isRunning;

    const initialElapsedMs =
      typeof rawElapsed === 'number' && Number.isFinite(rawElapsed) && rawElapsed >= 0
        ? Math.min(rawElapsed, 360_000_000)
        : 0;
    const isRunning = rawRunning === true;
    const now = Date.now();

    const room: RoomRecord = {
      id: roomId,
      isRunning,
      accumulatedMs: initialElapsedMs,
      startedAtMs: isRunning ? now : 0,
      clients: new Set(),
      lastActivityMs: now,
    };

    rooms.set(roomId, room);
    res.status(201).json({ roomId });
  });

  app.get('/api/rooms/:roomId', (req, res) => {
    const { roomId } = req.params;
    if (!ROOM_ID_REGEX.test(roomId)) {
      res.status(400).json({ error: 'Invalid pairing code format.' });
      return;
    }

    const room = rooms.get(roomId);
    if (!room) {
      res.status(404).json({ error: 'Pairing code not found or expired.' });
      return;
    }

    const { controllerCount, displayCount } = getPresenceCounts(room);
    res.json({
      exists: true,
      roomId: room.id,
      controllerCount,
      displayCount,
    });
  });

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 4096,
  });

  wss.on('connection', (ws) => {
    const meta: ClientMeta = {
      ws,
      roomId: null,
      role: null,
      isAlive: true,
    };

    ws.on('pong', () => {
      meta.isAlive = true;
    });

    ws.on('message', (rawData) => {
      let msg: unknown;
      try {
        msg = JSON.parse(rawData.toString('utf8'));
      } catch {
        return;
      }

      if (!msg || typeof msg !== 'object') return;
      const data = msg as Record<string, unknown>;
      const type = data.type;

      if (type === 'clock:ping') {
        const clientSentAt =
          typeof data.clientSentAt === 'number' && Number.isFinite(data.clientSentAt)
            ? data.clientSentAt
            : 0;
        sendJson(ws, {
          type: 'clock:pong',
          clientSentAt,
          serverTimeMs: Date.now(),
        });
        return;
      }

      if (type === 'room:join') {
        const roomId = typeof data.roomId === 'string' ? data.roomId.trim() : '';
        const role = data.role;

        if (!ROOM_ID_REGEX.test(roomId) || (role !== 'controller' && role !== 'display')) {
          sendJson(ws, {
            type: 'room:error',
            message: 'Invalid pairing code or role.',
          });
          return;
        }

        let room = rooms.get(roomId);
        if (!room) {
          if (role === 'controller' && rooms.size < MAX_ROOMS) {
            room = {
              id: roomId,
              isRunning: false,
              accumulatedMs: 0,
              startedAtMs: 0,
              clients: new Set(),
              lastActivityMs: Date.now(),
            };
            rooms.set(roomId, room);
          } else {
            sendJson(ws, {
              type: 'room:error',
              message: 'Pairing code not found or expired.',
            });
            return;
          }
        }

        detachClientFromRoom(meta);

        meta.roomId = roomId;
        meta.role = role;
        room.clients.add(meta);
        room.lastActivityMs = Date.now();

        const now = Date.now();
        const { controllerCount, displayCount } = getPresenceCounts(room);
        sendJson(ws, {
          type: 'state:sync',
          roomId: room.id,
          isRunning: room.isRunning,
          elapsedMs: computeElapsedMs(room, now),
          serverTimeMs: now,
          controllerCount,
          displayCount,
        });

        broadcastPresence(room);
        return;
      }

      if (type === 'room:leave') {
        detachClientFromRoom(meta);
        return;
      }

      if (!meta.roomId) return;
      const room = rooms.get(meta.roomId);
      if (!room) return;
      room.lastActivityMs = Date.now();

      if (type === 'state:request') {
        const now = Date.now();
        const { controllerCount, displayCount } = getPresenceCounts(room);
        sendJson(ws, {
          type: 'state:sync',
          roomId: room.id,
          isRunning: room.isRunning,
          elapsedMs: computeElapsedMs(room, now),
          serverTimeMs: now,
          controllerCount,
          displayCount,
        });
        return;
      }

      // Only controller devices can mutate timer state
      if (meta.role !== 'controller') return;

      if (type === 'timer:start') {
        if (!room.isRunning) {
          room.isRunning = true;
          room.startedAtMs = Date.now();
          broadcastRoomState(room);
        }
        return;
      }

      if (type === 'timer:stop') {
        if (room.isRunning) {
          const now = Date.now();
          room.accumulatedMs += Math.max(0, now - room.startedAtMs);
          room.isRunning = false;
          room.startedAtMs = 0;
          broadcastRoomState(room);
        }
        return;
      }

      if (type === 'timer:reset') {
        room.isRunning = false;
        room.accumulatedMs = 0;
        room.startedAtMs = 0;
        broadcastRoomState(room);
      }
    });

    ws.on('close', () => {
      detachClientFromRoom(meta);
    });
  });

  httpServer.on('upgrade', (req, socket, head) => {
    const reqUrl = req.url ?? '';
    const pathname = reqUrl.split('?')[0];
    if (pathname === '/ws') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    }
  });

  const heartbeatInterval = setInterval(() => {
    for (const ws of wss.clients) {
      ws.ping();
    }
    const now = Date.now();
    for (const [id, room] of rooms.entries()) {
      if (room.clients.size === 0 && now - room.lastActivityMs > ROOM_TTL_MS) {
        rooms.delete(id);
      }
    }
  }, 25_000);

  httpServer.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true' ? { server: httpServer } : false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`LED Digital Timer server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
