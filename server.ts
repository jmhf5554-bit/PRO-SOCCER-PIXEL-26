import crypto from 'crypto';
import 'dotenv/config';
import express, { NextFunction, Request, Response } from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import {
  getLeaderboard,
  getMatchHistory,
  getOrCreatePlayerByUid,
  getPlayerByUid,
  PublicPlayer,
  recordOnlineMatch,
  updatePlayerProfile
} from './src/db/onlineRepo.ts';
import { AuthRequest, requireAuth, signDeviceToken, verifyBearerToken } from './src/middleware/auth.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;

const app = express();
app.use(express.json({ limit: '256kb' }));

const DISCONNECT_GRACE_MS = 25_000;
const SOCKET_STALE_MS = 45_000;
const ROOM_IDLE_TTL_MS = 25 * 60_000;
const SUPERVISOR_TICK_MS = 5_000;

interface RoomParticipant {
  ws: WebSocket;
  player: PublicPlayer;
  teamId: string;
  useAway: boolean;
  ready: boolean;
  lastSeen: number;
  disconnectedAt: number | null;
}

interface OnlineRoom {
  code: string;
  status: 'waiting' | 'playing';
  weather: 'sunny' | 'night' | 'rain';
  durationSec: number;
  difficulty: 'iniciante' | 'amador' | 'profissional' | 'lenda';
  host: RoomParticipant;
  guest: RoomParticipant | null;
  matchRecorded: boolean;
  createdAt: number;
  lastActivityAt: number;
}

interface QueueEntry {
  ws: WebSocket;
  player: PublicPlayer;
  teamId: string;
  useAway: boolean;
  queuedAt: number;
}

interface ServerPresencePlayer {
  playerId: number;
  nickname: string;
  favoriteTeamId: string;
  elo: number;
  status: 'lobby' | 'room' | 'playing';
  roomCode?: string;
}

interface ServerPresenceEvent {
  id: number;
  playerId: number;
  nickname: string;
  favoriteTeamId: string;
  elo: number;
  event: 'joined' | 'left';
  ts: number;
}

const rooms = new Map<string, OnlineRoom>();
const clientRoom = new Map<WebSocket, string>();
const clientPlayer = new Map<WebSocket, PublicPlayer>();
const socketLastSeen = new Map<WebSocket, number>();
const matchmakingQueue: QueueEntry[] = [];
const presenceEvents: ServerPresenceEvent[] = [];
let nextPresenceEventId = 1;

function isPlayerOnline(playerId: number): boolean {
  for (const [ws, pl] of clientPlayer.entries()) {
    if (pl.id === playerId && ws.readyState === WebSocket.OPEN) {
      return true;
    }
  }
  return false;
}

function getOnlinePlayersList(): ServerPresencePlayer[] {
  const byId = new Map<number, ServerPresencePlayer>();
  for (const [ws, pl] of clientPlayer.entries()) {
    if (ws.readyState !== WebSocket.OPEN) continue;
    const code = clientRoom.get(ws);
    const rm = code ? rooms.get(code) : undefined;
    const status: ServerPresencePlayer['status'] = rm
      ? rm.status === 'playing'
        ? 'playing'
        : 'room'
      : 'lobby';

    const existing = byId.get(pl.id);
    if (!existing || status === 'playing' || (status === 'room' && existing.status === 'lobby')) {
      byId.set(pl.id, {
        playerId: pl.id,
        nickname: pl.nickname,
        favoriteTeamId: pl.favoriteTeamId,
        elo: pl.elo,
        status,
        roomCode: rm?.code
      });
    }
  }
  return Array.from(byId.values()).sort((a, b) => b.elo - a.elo);
}

function recordPresenceEvent(player: PublicPlayer, event: 'joined' | 'left'): ServerPresenceEvent {
  const entry: ServerPresenceEvent = {
    id: nextPresenceEventId++,
    playerId: player.id,
    nickname: player.nickname,
    favoriteTeamId: player.favoriteTeamId,
    elo: player.elo,
    event,
    ts: Date.now()
  };
  presenceEvents.unshift(entry);
  if (presenceEvents.length > 100) {
    presenceEvents.length = 100;
  }
  return entry;
}

function broadcastPresence(latestEvent?: ServerPresenceEvent) {
  const onlinePlayers = getOnlinePlayersList();
  const recentEvents = presenceEvents.slice(0, 60);
  for (const [ws] of clientPlayer.entries()) {
    sendJson(ws, {
      type: 'presence_update',
      onlinePlayers,
      presenceEvents: recentEvents,
      ...(latestEvent ? { latestEvent } : {})
    });
  }
}

function serializeRoom(room: OnlineRoom) {
  return {
    code: room.code,
    status: room.status,
    weather: room.weather,
    durationSec: room.durationSec,
    difficulty: room.difficulty,
    host: {
      id: room.host.player.id,
      nickname: room.host.player.nickname,
      elo: room.host.player.elo,
      teamId: room.host.teamId,
      useAway: room.host.useAway,
      ready: room.host.ready,
      reconnecting: room.host.disconnectedAt !== null
    },
    guest: room.guest
      ? {
          id: room.guest.player.id,
          nickname: room.guest.player.nickname,
          elo: room.guest.player.elo,
          teamId: room.guest.teamId,
          useAway: room.guest.useAway,
          ready: room.guest.ready,
          reconnecting: room.guest.disconnectedAt !== null
        }
      : null
  };
}

function getOpenRoomsList() {
  return Array.from(rooms.values())
    .filter((r) => r.status === 'waiting' && r.host.disconnectedAt === null)
    .map(serializeRoom);
}

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true, openRooms: getOpenRoomsList().length, supervisorActive: true });
});

app.get('/api/online/status', (_req: Request, res: Response) => {
  const allRooms = Array.from(rooms.values());
  res.json({
    ok: true,
    connectedPlayers: clientPlayer.size,
    openRooms: getOpenRoomsList().length,
    activeMatches: allRooms.filter((r) => r.status === 'playing').length,
    queueLength: matchmakingQueue.length,
    supervisorActive: true
  });
});

app.post('/api/online/session', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const uid = req.user!.uid;
    const email = req.user!.email || '';
    const googleName = typeof req.user!.name === 'string' ? req.user!.name : '';
    const rawNick = typeof req.body?.nickname === 'string' ? req.body.nickname.trim() : googleName;
    const favoriteTeamId =
      typeof req.body?.favoriteTeamId === 'string' ? req.body.favoriteTeamId.trim().slice(0, 40) : 'flamengo';

    const player = await getOrCreatePlayerByUid(uid, email, rawNick, favoriteTeamId);
    res.json({ player });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Erro ao iniciar sessão online.' });
  }
});

app.post('/api/online/device-session', async (req: Request, res: Response) => {
  try {
    const rawNick = typeof req.body?.nickname === 'string' ? req.body.nickname.trim() : '';
    if (rawNick.length < 2 || rawNick.length > 18 || !/^[a-zA-Z0-9À-ÿ _.-]+$/.test(rawNick)) {
      res.status(400).json({ error: 'Digite um apelido válido com 2 a 18 caracteres.' });
      return;
    }

    const favoriteTeamId =
      typeof req.body?.favoriteTeamId === 'string' ? req.body.favoriteTeamId.trim().slice(0, 40) : 'flamengo';
    const uid = `dev_${crypto.randomUUID()}`;
    const player = await getOrCreatePlayerByUid(uid, '', rawNick, favoriteTeamId);
    const token = signDeviceToken(uid, player.nickname);
    res.json({ token, player });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Erro ao criar acesso online.' });
  }
});

app.get('/api/online/me', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const player = await getPlayerByUid(req.user!.uid);
    if (!player) {
      const created = await getOrCreatePlayerByUid(req.user!.uid, req.user!.email || '');
      res.json({ player: created });
      return;
    }
    res.json({ player });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Erro ao buscar perfil.' });
  }
});

app.post('/api/online/profile', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const rawNick = typeof req.body?.nickname === 'string' ? req.body.nickname.trim() : undefined;
    const rawTeam = typeof req.body?.favoriteTeamId === 'string' ? req.body.favoriteTeamId.trim() : undefined;

    if (rawNick !== undefined && (rawNick.length < 2 || rawNick.length > 18 || !/^[a-zA-Z0-9À-ÿ _.-]+$/.test(rawNick))) {
      res.status(400).json({ error: 'Apelido deve ter entre 2 e 18 caracteres válidos.' });
      return;
    }

    const updated = await updatePlayerProfile(req.user!.uid, {
      nickname: rawNick,
      favoriteTeamId: rawTeam
    });

    for (const [ws, pl] of clientPlayer.entries()) {
      if (pl.uid === updated.uid) {
        clientPlayer.set(ws, updated);
      }
    }
    broadcastPresence();

    res.json({ player: updated });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Erro ao atualizar perfil.' });
  }
});

app.get('/api/online/presence', requireAuth, (_req: AuthRequest, res: Response) => {
  res.json({
    onlinePlayers: getOnlinePlayersList(),
    presenceEvents: presenceEvents.slice(0, 60)
  });
});

app.get('/api/online/leaderboard', async (_req: Request, res: Response) => {
  try {
    const leaderboard = await getLeaderboard();
    res.json({ leaderboard });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Erro ao carregar ranking.' });
  }
});

app.get('/api/online/history', async (_req: Request, res: Response) => {
  try {
    const history = await getMatchHistory();
    res.json({ history });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Erro ao carregar histórico.' });
  }
});

app.get('/api/online/rooms', (_req: Request, res: Response) => {
  res.json({ rooms: getOpenRoomsList() });
});

// ==================== HTTP + WEBSOCKET SERVER ====================
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

function sendJson(ws: WebSocket, msg: Record<string, unknown>) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcastRoom(room: OnlineRoom, msg: Record<string, unknown>) {
  sendJson(room.host.ws, msg);
  if (room.guest) sendJson(room.guest.ws, msg);
}

function broadcastOpenRoomsToLobby() {
  const list = getOpenRoomsList();
  for (const [ws] of clientPlayer.entries()) {
    if (!clientRoom.has(ws)) {
      sendJson(ws, { type: 'rooms_list', rooms: list });
    }
  }
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
    if (!rooms.has(code)) return code;
  }
  return `B${Date.now().toString(36).slice(-3).toUpperCase()}`;
}

function removeFromQueue(ws: WebSocket, playerId?: number) {
  for (let i = matchmakingQueue.length - 1; i >= 0; i--) {
    if (matchmakingQueue[i].ws === ws || (playerId !== undefined && matchmakingQueue[i].player.id === playerId)) {
      matchmakingQueue.splice(i, 1);
    }
  }
}

function evictParticipantFromRoom(room: OnlineRoom, isHost: boolean, reasonNotice?: string) {
  if (isHost) {
    if (room.guest) {
      if (room.guest.disconnectedAt === null) {
        sendJson(room.guest.ws, {
          type: 'room_closed',
          reason: reasonNotice || 'O anfitrião saiu da sala.'
        });
      }
      clientRoom.delete(room.guest.ws);
    }
    clientRoom.delete(room.host.ws);
    rooms.delete(room.code);
    broadcastOpenRoomsToLobby();
  } else if (room.guest) {
    clientRoom.delete(room.guest.ws);
    room.guest = null;
    room.status = 'waiting';
    room.lastActivityAt = Date.now();
    if (room.host.disconnectedAt === null) {
      sendJson(room.host.ws, {
        type: 'room_updated',
        room: serializeRoom(room),
        notice: reasonNotice || 'O visitante saiu da sala.'
      });
    }
    broadcastOpenRoomsToLobby();
    broadcastPresence();
  }
}

function removeFromRoom(ws: WebSocket) {
  const code = clientRoom.get(ws);
  if (!code) return;
  clientRoom.delete(ws);
  const room = rooms.get(code);
  if (!room) return;

  if (room.host.ws === ws) {
    evictParticipantFromRoom(room, true, 'O anfitrião saiu da sala.');
  } else if (room.guest && room.guest.ws === ws) {
    evictParticipantFromRoom(room, false, 'O visitante saiu da sala.');
  }
}

function markParticipantDisconnected(ws: WebSocket) {
  const code = clientRoom.get(ws);
  if (!code) return;
  clientRoom.delete(ws);
  const room = rooms.get(code);
  if (!room) return;

  const now = Date.now();
  if (room.host.ws === ws) {
    room.host.disconnectedAt = now;
    if (room.guest && room.guest.disconnectedAt === null) {
      sendJson(room.guest.ws, {
        type: 'room_updated',
        room: serializeRoom(room),
        notice: `${room.host.player.nickname} perdeu conexão. Aguardando reconexão (25s)...`
      });
    } else if (!room.guest) {
      // No peer waiting; keep brief grace in case host refreshes
      room.lastActivityAt = now;
    }
  } else if (room.guest && room.guest.ws === ws) {
    room.guest.disconnectedAt = now;
    if (room.host.disconnectedAt === null) {
      sendJson(room.host.ws, {
        type: 'room_updated',
        room: serializeRoom(room),
        notice: `${room.guest.player.nickname} perdeu conexão. Aguardando reconexão (25s)...`
      });
    }
  }
}

function joinWaitingRoomAsGuest(
  ws: WebSocket,
  room: OnlineRoom,
  player: PublicPlayer,
  teamId: string,
  useAway: boolean
) {
  removeFromRoom(ws);
  removeFromQueue(ws, player.id);
  const now = Date.now();
  room.guest = {
    ws,
    player,
    teamId,
    useAway,
    ready: false,
    lastSeen: now,
    disconnectedAt: null
  };
  room.lastActivityAt = now;
  clientRoom.set(ws, room.code);
  sendJson(ws, { type: 'room_joined', role: 'guest', room: serializeRoom(room) });
  sendJson(room.host.ws, {
    type: 'room_updated',
    room: serializeRoom(room),
    notice: `${player.nickname} entrou na sala!`
  });
  broadcastOpenRoomsToLobby();
  broadcastPresence();
}

// ==================== ONLINE SUPERVISOR LOOP ====================
setInterval(() => {
  const now = Date.now();
  let roomsChanged = false;

  // 1. Clean up stale/unresponsive WebSockets
  for (const ws of wss.clients) {
    const seen = socketLastSeen.get(ws) ?? now;
    if (now - seen > SOCKET_STALE_MS) {
      ws.terminate();
      continue;
    }
    if (ws.readyState === WebSocket.OPEN) {
      ws.ping();
      sendJson(ws, { type: 'supervisor_heartbeat', ts: now });
    }
  }

  // 2. Evict expired disconnect grace windows and idle rooms
  for (const room of Array.from(rooms.values())) {
    if (room.host.disconnectedAt !== null && now - room.host.disconnectedAt > DISCONNECT_GRACE_MS) {
      evictParticipantFromRoom(room, true, 'O anfitrião desconectou da sala.');
      roomsChanged = true;
      continue;
    }
    if (room.guest && room.guest.disconnectedAt !== null && now - room.guest.disconnectedAt > DISCONNECT_GRACE_MS) {
      evictParticipantFromRoom(room, false, 'O visitante desconectou por tempo limite.');
      roomsChanged = true;
      continue;
    }
    if (
      (room.status === 'waiting' && now - room.lastActivityAt > ROOM_IDLE_TTL_MS) ||
      (room.status === 'playing' && now - room.lastActivityAt > ROOM_IDLE_TTL_MS * 2)
    ) {
      evictParticipantFromRoom(room, true, 'Sala encerrada por inatividade.');
      roomsChanged = true;
    }
  }

  // 3. Clean disconnected sockets from matchmaking queue & pair queued players
  for (let i = matchmakingQueue.length - 1; i >= 0; i--) {
    if (matchmakingQueue[i].ws.readyState !== WebSocket.OPEN) {
      matchmakingQueue.splice(i, 1);
    }
  }
  while (matchmakingQueue.length >= 2) {
    const p1 = matchmakingQueue.shift()!;
    const p2Idx = matchmakingQueue.findIndex((entry) => entry.player.id !== p1.player.id);
    if (p2Idx === -1) {
      matchmakingQueue.unshift(p1);
      break;
    }
    const [p2] = matchmakingQueue.splice(p2Idx, 1);
    const code = generateRoomCode();
    const room: OnlineRoom = {
      code,
      status: 'waiting',
      weather: 'night',
      durationSec: 180,
      difficulty: 'amador',
      host: {
        ws: p1.ws,
        player: p1.player,
        teamId: p1.teamId,
        useAway: p1.useAway,
        ready: true,
        lastSeen: now,
        disconnectedAt: null
      },
      guest: {
        ws: p2.ws,
        player: p2.player,
        teamId: p2.teamId,
        useAway: p2.useAway,
        ready: true,
        lastSeen: now,
        disconnectedAt: null
      },
      matchRecorded: false,
      createdAt: now,
      lastActivityAt: now
    };
    rooms.set(code, room);
    clientRoom.set(p1.ws, code);
    clientRoom.set(p2.ws, code);
    sendJson(p1.ws, {
      type: 'room_joined',
      role: 'host',
      room: serializeRoom(room),
      notice: `Supervisor encontrou adversário: ${p2.player.nickname}!`
    });
    sendJson(p2.ws, {
      type: 'room_joined',
      role: 'guest',
      room: serializeRoom(room),
      notice: `Supervisor conectou você com ${p1.player.nickname}!`
    });
    roomsChanged = true;
  }

  if (roomsChanged) {
    broadcastOpenRoomsToLobby();
    broadcastPresence();
  }
}, SUPERVISOR_TICK_MS);

wss.on('connection', (ws: WebSocket) => {
  socketLastSeen.set(ws, Date.now());
  ws.on('pong', () => {
    socketLastSeen.set(ws, Date.now());
  });

  ws.on('message', async (raw) => {
    socketLastSeen.set(ws, Date.now());
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw.toString()) as Record<string, unknown>;
    } catch {
      return;
    }

    const type = typeof msg.type === 'string' ? msg.type : '';
    if (type === 'ping' || type === 'pong') {
      if (type === 'ping') sendJson(ws, { type: 'pong', ts: Date.now() });
      return;
    }

    if (type === 'auth') {
      const token = typeof msg.token === 'string' ? msg.token : '';
      if (!token) {
        sendJson(ws, { type: 'error', error: 'Autenticação necessária.' });
        return;
      }
      try {
        const decoded = await verifyBearerToken(token);
        const player =
          (await getPlayerByUid(decoded.uid)) ||
          (await getOrCreatePlayerByUid(decoded.uid, decoded.email || '', decoded.name || undefined));
        const wasOnline = isPlayerOnline(player.id);
        clientPlayer.set(ws, player);
        const joinEvent = !wasOnline ? recordPresenceEvent(player, 'joined') : undefined;
        sendJson(ws, {
          type: 'authed',
          player,
          rooms: getOpenRoomsList(),
          onlinePlayers: getOnlinePlayersList(),
          presenceEvents: presenceEvents.slice(0, 60),
          supervisorActive: true
        });
        broadcastPresence(joinEvent);
      } catch {
        sendJson(ws, { type: 'error', error: 'Sessão expirada. Faça login novamente.' });
      }
      return;
    }

    if (type === 'logout') {
      const leavingPlayer = clientPlayer.get(ws);
      removeFromQueue(ws, leavingPlayer?.id);
      removeFromRoom(ws);
      clientPlayer.delete(ws);
      if (leavingPlayer && !isPlayerOnline(leavingPlayer.id)) {
        const leftEvent = recordPresenceEvent(leavingPlayer, 'left');
        broadcastPresence(leftEvent);
      } else {
        broadcastPresence();
      }
      return;
    }

    if (type === 'list_rooms') {
      sendJson(ws, { type: 'rooms_list', rooms: getOpenRoomsList() });
      return;
    }

    const player = clientPlayer.get(ws);
    if (!player) {
      sendJson(ws, { type: 'error', error: 'Faça login para criar ou entrar em salas online.' });
      return;
    }

    if (type === 'rejoin_room') {
      const code = typeof msg.code === 'string' ? msg.code.trim().toUpperCase() : '';
      const room = rooms.get(code);
      if (!room) {
        sendJson(ws, { type: 'room_closed', reason: 'A sala anterior foi encerrada.' });
        return;
      }
      const now = Date.now();
      if (room.host.player.id === player.id) {
        room.host.ws = ws;
        room.host.lastSeen = now;
        room.host.disconnectedAt = null;
        room.lastActivityAt = now;
        clientRoom.set(ws, room.code);
        sendJson(ws, {
          type: 'room_joined',
          role: 'host',
          room: serializeRoom(room),
          notice: 'Reconectado à sala como anfitrião!'
        });
        if (room.guest && room.guest.disconnectedAt === null) {
          sendJson(room.guest.ws, {
            type: 'room_updated',
            room: serializeRoom(room),
            notice: `${player.nickname} reconectou à sala!`
          });
        }
        broadcastOpenRoomsToLobby();
        broadcastPresence();
      } else if (room.guest && room.guest.player.id === player.id) {
        room.guest.ws = ws;
        room.guest.lastSeen = now;
        room.guest.disconnectedAt = null;
        room.lastActivityAt = now;
        clientRoom.set(ws, room.code);
        sendJson(ws, {
          type: 'room_joined',
          role: 'guest',
          room: serializeRoom(room),
          notice: 'Reconectado à sala como visitante!'
        });
        if (room.host.disconnectedAt === null) {
          sendJson(room.host.ws, {
            type: 'room_updated',
            room: serializeRoom(room),
            notice: `${player.nickname} reconectou à sala!`
          });
        }
        broadcastPresence();
      } else {
        sendJson(ws, { type: 'error', error: 'Você não faz mais parte desta sala.' });
      }
      return;
    }

    if (type === 'quick_match') {
      removeFromRoom(ws);
      removeFromQueue(ws, player.id);
      const latestPlayer = (await getPlayerByUid(player.uid).catch(() => null)) || player;
      clientPlayer.set(ws, latestPlayer);

      const teamId = typeof msg.teamId === 'string' ? msg.teamId.slice(0, 40) : 'flamengo';
      const useAway = Boolean(msg.useAway);

      // 1) Try pairing immediately with someone else in queue
      const queuedIdx = matchmakingQueue.findIndex(
        (entry) => entry.ws.readyState === WebSocket.OPEN && entry.player.id !== latestPlayer.id
      );
      if (queuedIdx !== -1) {
        const [peer] = matchmakingQueue.splice(queuedIdx, 1);
        const now = Date.now();
        const code = generateRoomCode();
        const room: OnlineRoom = {
          code,
          status: 'waiting',
          weather: 'night',
          durationSec: 180,
          difficulty: 'amador',
          host: {
            ws: peer.ws,
            player: peer.player,
            teamId: peer.teamId,
            useAway: peer.useAway,
            ready: true,
            lastSeen: now,
            disconnectedAt: null
          },
          guest: {
            ws,
            player: latestPlayer,
            teamId,
            useAway,
            ready: true,
            lastSeen: now,
            disconnectedAt: null
          },
          matchRecorded: false,
          createdAt: now,
          lastActivityAt: now
        };
        rooms.set(code, room);
        clientRoom.set(peer.ws, code);
        clientRoom.set(ws, code);
        sendJson(peer.ws, {
          type: 'room_joined',
          role: 'host',
          room: serializeRoom(room),
          notice: `Supervisor encontrou adversário: ${latestPlayer.nickname}!`
        });
        sendJson(ws, {
          type: 'room_joined',
          role: 'guest',
          room: serializeRoom(room),
          notice: `Supervisor conectou você com ${peer.player.nickname}!`
        });
        broadcastOpenRoomsToLobby();
        broadcastPresence();
        return;
      }

      // 2) Or pair into an open waiting room if available
      const openRoom = Array.from(rooms.values()).find(
        (r) => r.status === 'waiting' && !r.guest && r.host.disconnectedAt === null && r.host.player.id !== latestPlayer.id
      );
      if (openRoom) {
        joinWaitingRoomAsGuest(ws, openRoom, latestPlayer, teamId, useAway);
        return;
      }

      // 3) Otherwise enter queue
      matchmakingQueue.push({
        ws,
        player: latestPlayer,
        teamId,
        useAway,
        queuedAt: Date.now()
      });
      sendJson(ws, { type: 'matchmaking_waiting', position: matchmakingQueue.length });
      return;
    }

    if (type === 'cancel_quick_match') {
      removeFromQueue(ws, player.id);
      sendJson(ws, { type: 'matchmaking_cancelled' });
      return;
    }

    if (type === 'create_room') {
      removeFromRoom(ws);
      removeFromQueue(ws, player.id);
      const latestPlayer = (await getPlayerByUid(player.uid).catch(() => null)) || player;
      clientPlayer.set(ws, latestPlayer);

      const now = Date.now();
      const code = generateRoomCode();
      const teamId = typeof msg.teamId === 'string' ? msg.teamId.slice(0, 40) : 'flamengo';
      const weather = msg.weather === 'sunny' || msg.weather === 'rain' ? msg.weather : 'night';
      const durationSec = msg.durationSec === 180 || msg.durationSec === 300 || msg.durationSec === 480 ? msg.durationSec : 180;
      const difficulty =
        msg.difficulty === 'iniciante' || msg.difficulty === 'profissional' || msg.difficulty === 'lenda'
          ? msg.difficulty
          : 'amador';

      const room: OnlineRoom = {
        code,
        status: 'waiting',
        weather,
        durationSec,
        difficulty,
        host: {
          ws,
          player: latestPlayer,
          teamId,
          useAway: Boolean(msg.useAway),
          ready: true,
          lastSeen: now,
          disconnectedAt: null
        },
        guest: null,
        matchRecorded: false,
        createdAt: now,
        lastActivityAt: now
      };
      rooms.set(code, room);
      clientRoom.set(ws, code);
      sendJson(ws, { type: 'room_joined', role: 'host', room: serializeRoom(room) });
      broadcastOpenRoomsToLobby();
      broadcastPresence();
      return;
    }

    if (type === 'join_room') {
      const code = typeof msg.code === 'string' ? msg.code.trim().toUpperCase() : '';
      const room = rooms.get(code);
      if (!room) {
        sendJson(ws, { type: 'error', error: `Sala "${code}" não encontrada.` });
        return;
      }
      if (room.status !== 'waiting' || room.guest) {
        sendJson(ws, { type: 'error', error: 'Esta sala já está cheia ou em andamento.' });
        return;
      }
      if (room.host.player.id === player.id) {
        sendJson(ws, { type: 'error', error: 'Você já é o anfitrião desta sala.' });
        return;
      }
      const latestPlayer = (await getPlayerByUid(player.uid).catch(() => null)) || player;
      clientPlayer.set(ws, latestPlayer);

      joinWaitingRoomAsGuest(
        ws,
        room,
        latestPlayer,
        typeof msg.teamId === 'string' ? msg.teamId.slice(0, 40) : 'palmeiras',
        Boolean(msg.useAway)
      );
      return;
    }

    if (type === 'leave_room') {
      removeFromQueue(ws, player.id);
      removeFromRoom(ws);
      sendJson(ws, { type: 'room_left', rooms: getOpenRoomsList() });
      broadcastPresence();
      return;
    }

    const code = clientRoom.get(ws);
    if (!code) return;
    const room = rooms.get(code);
    if (!room) return;

    const isHost = room.host.ws === ws;
    const participant = isHost ? room.host : room.guest?.ws === ws ? room.guest : null;
    if (!participant) return;
    participant.lastSeen = Date.now();
    room.lastActivityAt = Date.now();

    if (type === 'update_setup') {
      if (typeof msg.teamId === 'string' && msg.teamId.trim()) participant.teamId = msg.teamId.trim().slice(0, 40);
      if (typeof msg.useAway === 'boolean') participant.useAway = msg.useAway;
      if (typeof msg.ready === 'boolean') participant.ready = msg.ready;
      if (isHost) {
        if (msg.weather === 'sunny' || msg.weather === 'night' || msg.weather === 'rain') room.weather = msg.weather;
        if (msg.durationSec === 180 || msg.durationSec === 300 || msg.durationSec === 480) room.durationSec = msg.durationSec;
      }
      broadcastRoom(room, { type: 'room_updated', room: serializeRoom(room) });
      return;
    }

    if (type === 'chat') {
      const text = typeof msg.text === 'string' ? msg.text.trim().slice(0, 80) : '';
      if (!text) return;
      broadcastRoom(room, {
        type: 'chat',
        sender: participant.player.nickname,
        text,
        ts: Date.now()
      });
      return;
    }

    if (type === 'start_match') {
      if (!isHost || !room.guest) return;
      room.status = 'playing';
      room.matchRecorded = false;
      broadcastRoom(room, { type: 'match_started', room: serializeRoom(room) });
      broadcastOpenRoomsToLobby();
      broadcastPresence();
      return;
    }

    if (type === 'guest_input') {
      if (!isHost && room.status === 'playing') {
        sendJson(room.host.ws, { type: 'guest_input', input: msg.input });
      }
      return;
    }

    if (type === 'match_state') {
      if (isHost && room.guest && room.status === 'playing') {
        sendJson(room.guest.ws, { type: 'match_state', payload: msg.payload });
      }
      return;
    }

    if (type === 'match_end') {
      if (!isHost || !room.guest || room.matchRecorded) return;
      room.matchRecorded = true;
      room.status = 'waiting';
      room.guest.ready = false;

      const homeScore = Math.max(0, Math.min(99, Math.round(Number(msg.homeScore) || 0)));
      const awayScore = Math.max(0, Math.min(99, Math.round(Number(msg.awayScore) || 0)));
      const homeShots = Math.max(0, Math.min(200, Math.round(Number(msg.homeShots) || 0)));
      const awayShots = Math.max(0, Math.min(200, Math.round(Number(msg.awayShots) || 0)));
      const homePoss = Math.max(0, Math.min(100, Math.round(Number(msg.homePossPct) || 50)));

      try {
        const summary = await recordOnlineMatch({
          roomCode: room.code,
          homePlayerId: room.host.player.id,
          awayPlayerId: room.guest.player.id,
          homeTeamId: room.host.teamId,
          awayTeamId: room.guest.teamId,
          homeScore,
          awayScore,
          homeShots,
          awayShots,
          homePoss
        });

        if (summary) {
          room.host.player.elo = summary.homeElo;
          room.guest.player.elo = summary.awayElo;
        }

        broadcastRoom(room, {
          type: 'match_recorded',
          homeScore,
          awayScore,
          summary,
          room: serializeRoom(room)
        });
      } catch (err) {
        console.error('Error recording online match:', err);
        broadcastRoom(room, {
          type: 'room_updated',
          room: serializeRoom(room),
          notice: `Partida encerrada (${homeScore} x ${awayScore}).`
        });
      }
      broadcastOpenRoomsToLobby();
      broadcastPresence();
    }
  });

  ws.on('close', () => {
    const player = clientPlayer.get(ws);
    removeFromQueue(ws, player?.id);
    markParticipantDisconnected(ws);
    clientPlayer.delete(ws);
    socketLastSeen.delete(ws);
    if (player && !isPlayerOnline(player.id)) {
      const leftEvent = recordPresenceEvent(player, 'left');
      broadcastPresence(leftEvent);
    } else if (player) {
      broadcastPresence();
    }
  });
});

// ==================== VITE / STATIC SERVING ====================
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/ws')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`BRFC Full-Stack Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start BRFC server:', err);
  process.exit(1);
});
