import type { Server as HttpServer, IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { createAdapter } from '@socket.io/redis-adapter';
import { Redis } from 'ioredis';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import { WebSocket, WebSocketServer } from 'ws';
import { env } from '../config/env.ts';
import { db } from '../db/database.ts';
import type { BallEvent } from '../types/cricket.ts';

const MATCH_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const REPLAY_BATCH_SIZE = 500;
const BALL_FANOUT_CHANNEL = 'krikbuzz:delivery:ball';
const EVENT_FANOUT_CHANNEL = 'krikbuzz:delivery:event';
const BARRIER_SWEEP_MS = 15_000;
const NATIVE_PING_MS = 10_000;

let io: SocketIOServer | null = null;
let nativeWss: WebSocketServer | null = null;
let redisStatus: 'connected' | 'standalone' | 'error' = 'standalone';
let pubClient: Redis | null = null;
let subClient: Redis | null = null;
let deliverySubClient: Redis | null = null;
let sweepTimer: NodeJS.Timeout | null = null;
let nativePingTimer: NodeJS.Timeout | null = null;

interface ReplayBarrier {
  matchId: string;
  replaying: boolean;
  pendingSince: number | null;
  lastSentSeq: number;
  bufferedLive: BallEvent[];
  connectedAt: number;
  lastHeartbeatAt: number;
}

interface NativeClientMeta extends ReplayBarrier {
  ws: WebSocket;
  isAlive: boolean;
}

const barriers = new Map<string, ReplayBarrier>();
const nativeClients = new Set<NativeClientMeta>();

const metrics = {
  totalDeliveriesBroadcast: 0,
  totalReplaysServed: 0,
  totalReconnectCleanups: 0,
  totalDuplicatesSuppressed: 0,
  lastBroadcastSeq: 0,
  lastBroadcastAt: null as string | null,
};

function sanitizeMatchId(raw: unknown): string {
  const value = String(raw || 'demo').trim();
  return MATCH_ID_RE.test(value) ? value : 'demo';
}

function sanitizeSinceSeq(raw: unknown): number {
  const parsed = Number(raw ?? 0);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0;
}

function sendNative(ws: WebSocket, type: string, payload: Record<string, unknown>): void {
  if (ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify({ type, ...payload }));
  } catch {
    // Drop write errors silently; close handler performs cleanup
  }
}

export function getRedisStatus(): 'connected' | 'standalone' | 'error' {
  return redisStatus;
}

export function getIO(): SocketIOServer | null {
  return io;
}

export function getConnectedClientCount(): number {
  const sioCount = io ? io.engine.clientsCount : 0;
  return sioCount + nativeClients.size;
}

export function getRealtimeMetrics() {
  let replayingSockets = 0;
  const activeRooms: Record<string, number> = {};
  for (const barrier of barriers.values()) {
    if (barrier.replaying) replayingSockets += 1;
    activeRooms[barrier.matchId] = (activeRooms[barrier.matchId] || 0) + 1;
  }
  for (const client of nativeClients) {
    if (client.replaying) replayingSockets += 1;
    activeRooms[client.matchId] = (activeRooms[client.matchId] || 0) + 1;
  }
  return {
    connectedSockets: getConnectedClientCount(),
    nativeWebSocketClients: nativeClients.size,
    socketIoClients: io ? io.engine.clientsCount : 0,
    trackedBarriers: barriers.size + nativeClients.size,
    replayingSockets,
    activeRooms,
    redisAdapter: redisStatus,
    instanceId: env.instanceId,
    ...metrics,
  };
}

/**
 * Delivers a persisted live ball strictly to sockets currently attached to THIS Node instance,
 * honoring every socket's replay barrier (both native WebSocket and Socket.IO clients).
 */
function deliverBallToLocalSockets(matchId: string, ball: BallEvent): void {
  // 1. Native WebSocket clients at /ws?matchId=...&since=...
  for (const client of nativeClients) {
    if (client.matchId !== matchId || client.ws.readyState !== WebSocket.OPEN) continue;

    if (client.replaying) {
      if (ball.seq > client.lastSentSeq) {
        client.bufferedLive.push(ball);
      } else {
        metrics.totalDuplicatesSuppressed += 1;
      }
      continue;
    }

    if (ball.seq > client.lastSentSeq) {
      sendNative(client.ws, 'ball', { ...ball, seq: Math.floor(ball.seq), source: 'live' });
      client.lastSentSeq = ball.seq;
    } else {
      metrics.totalDuplicatesSuppressed += 1;
    }
  }

  // 2. Socket.IO clients (backward compatibility)
  if (!io) return;
  const room = `match:${matchId}`;
  const roomSockets = io.sockets.adapter.rooms.get(room);
  if (!roomSockets || roomSockets.size === 0) return;

  for (const socketId of roomSockets) {
    const sock = io.sockets.sockets.get(socketId);
    const barrier = barriers.get(socketId);
    if (!sock || !sock.connected || !barrier) continue;

    if (barrier.replaying) {
      if (ball.seq > barrier.lastSentSeq) {
        barrier.bufferedLive.push(ball);
      } else {
        metrics.totalDuplicatesSuppressed += 1;
      }
      continue;
    }

    if (ball.seq > barrier.lastSentSeq) {
      sock.emit('ball', { ...ball, type: 'ball', source: 'live' });
      barrier.lastSentSeq = ball.seq;
    } else {
      metrics.totalDuplicatesSuppressed += 1;
    }
  }
}

function deliverEventToNativeSockets(matchId: string, event: string, payload: unknown): void {
  for (const client of nativeClients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    if (matchId === 'global' || client.matchId === matchId) {
      const data =
        payload && typeof payload === 'object' && !Array.isArray(payload)
          ? (payload as Record<string, unknown>)
          : { payload };
      sendNative(client.ws, event, data);
    }
  }
}

async function executeOrderedReplayGeneric(
  isOpen: () => boolean,
  emit: (event: string, payload: Record<string, unknown>) => void,
  barrier: ReplayBarrier,
  requestedSince: number
): Promise<void> {
  if (!isOpen()) return;

  if (barrier.replaying && barrier.pendingSince !== null) {
    barrier.pendingSince = Math.min(barrier.pendingSince, requestedSince);
    return;
  }

  barrier.replaying = true;
  barrier.pendingSince = null;

  let cursor = Math.max(requestedSince, 0);
  let replayedCount = 0;

  try {
    emit('replay:start', {
      matchId: barrier.matchId,
      sinceSeq: cursor,
      instanceId: env.instanceId,
    });

    while (isOpen()) {
      const batch = await db.getBallsSince(barrier.matchId, cursor, REPLAY_BATCH_SIZE);
      if (batch.length === 0) break;

      for (const ball of batch) {
        if (!isOpen()) return;
        if (ball.seq > barrier.lastSentSeq) {
          emit('ball', { ...ball, seq: Math.floor(ball.seq), source: 'replay' });
          barrier.lastSentSeq = ball.seq;
          replayedCount += 1;
        } else {
          metrics.totalDuplicatesSuppressed += 1;
        }
        if (ball.seq > cursor) {
          cursor = ball.seq;
        }
      }

      if (batch.length < REPLAY_BATCH_SIZE) break;
    }

    if (!isOpen()) return;

    const match = await db.getMatch(barrier.matchId);

    if (barrier.bufferedLive.length > 0) {
      const sorted = barrier.bufferedLive.sort((a, b) => a.seq - b.seq);
      barrier.bufferedLive = [];
      for (const liveBall of sorted) {
        if (!isOpen()) return;
        if (liveBall.seq > barrier.lastSentSeq) {
          emit('ball', { ...liveBall, seq: Math.floor(liveBall.seq), source: 'live' });
          barrier.lastSentSeq = liveBall.seq;
        } else {
          metrics.totalDuplicatesSuppressed += 1;
        }
      }
    }

    metrics.totalReplaysServed += 1;
    const latestSeq = Math.max(match?.latestSeq ?? 0, barrier.lastSentSeq);

    if (barrier.pendingSince !== null) {
      const nextSince = barrier.pendingSince;
      barrier.pendingSince = null;
      await executeOrderedReplayGeneric(isOpen, emit, barrier, nextSince);
      return;
    }

    barrier.replaying = false;
    emit('replay:complete', {
      matchId: barrier.matchId,
      lastReplayedSeq: barrier.lastSentSeq,
      latestSeq,
      count: replayedCount,
      instanceId: env.instanceId,
    });
  } catch (err) {
    barrier.replaying = false;
    barrier.pendingSince = null;
    if (isOpen()) {
      emit('replay:error', {
        matchId: barrier.matchId,
        message: (err as Error).message || 'Replay failed',
      });
    }
  }
}

function handleNativeConnection(ws: WebSocket, req: IncomingMessage): void {
  const url = new URL(req.url || '/ws', 'http://localhost');
  const matchId = sanitizeMatchId(url.searchParams.get('matchId'));
  const sinceSeq = sanitizeSinceSeq(url.searchParams.get('since'));
  const now = Date.now();

  const meta: NativeClientMeta = {
    ws,
    isAlive: true,
    matchId,
    replaying: true,
    pendingSince: null,
    lastSentSeq: sinceSeq,
    bufferedLive: [],
    connectedAt: now,
    lastHeartbeatAt: now,
  };
  nativeClients.add(meta);

  const isOpen = () => ws.readyState === WebSocket.OPEN;
  const emit = (type: string, payload: Record<string, unknown>) => sendNative(ws, type, payload);

  sendNative(ws, 'connected', {
    matchId,
    sinceSeq,
    instanceId: env.instanceId,
    redisStatus,
    protocol: 'native-websocket',
    heartbeatIntervalMs: NATIVE_PING_MS,
  });

  void executeOrderedReplayGeneric(isOpen, emit, meta, sinceSeq);

  ws.on('pong', () => {
    meta.isAlive = true;
    meta.lastHeartbeatAt = Date.now();
  });

  ws.on('message', async (raw) => {
    meta.isAlive = true;
    meta.lastHeartbeatAt = Date.now();
    try {
      const msg = JSON.parse(String(raw)) as { type?: string; since?: number; clientTs?: number };
      if (msg.type === 'heartbeat') {
        sendNative(ws, 'heartbeat:ack', {
          clientTs: typeof msg.clientTs === 'number' ? msg.clientTs : null,
          serverTs: Date.now(),
          lastSentSeq: meta.lastSentSeq,
          instanceId: env.instanceId,
        });
      } else if (msg.type === 'replay:request') {
        const nextSince = sanitizeSinceSeq(msg.since ?? meta.lastSentSeq);
        if (meta.replaying) {
          meta.pendingSince =
            meta.pendingSince === null ? nextSince : Math.min(meta.pendingSince, nextSince);
          return;
        }
        await executeOrderedReplayGeneric(isOpen, emit, meta, nextSince);
      }
    } catch {
      // Ignore malformed non-JSON frames safely
    }
  });

  const cleanup = () => {
    if (nativeClients.delete(meta)) {
      meta.bufferedLive = [];
      metrics.totalReconnectCleanups += 1;
    }
  };

  ws.on('error', cleanup);
  ws.on('close', cleanup);
}

export async function initializeSocketServer(httpServer: HttpServer): Promise<SocketIOServer> {
  // Capture existing upgrade listeners (e.g. Vite HMR) before attaching Socket.IO
  const priorUpgradeListeners = new Set(httpServer.listeners('upgrade'));

  // Pass httpServer so Socket.IO properly initializes io.engine, polling routes, and io.close()
  io = new SocketIOServer(httpServer, {
    path: '/ws',
    serveClient: false,
    cors: {
      origin: env.allowedOrigins.length > 0 ? env.allowedOrigins : true,
      credentials: true,
    },
    transports: ['websocket', 'polling'],
    pingInterval: 10_000,
    pingTimeout: 8_000,
    maxHttpBufferSize: 1e6,
  });

  // Detach Socket.IO's raw upgrade listener and invoke it only for EIO= handshakes
  const sioUpgradeListeners = httpServer
    .listeners('upgrade')
    .filter((fn) => !priorUpgradeListeners.has(fn));
  for (const fn of sioUpgradeListeners) {
    httpServer.removeListener('upgrade', fn as (...args: unknown[]) => void);
  }

  nativeWss = new WebSocketServer({ noServer: true, maxPayload: 1e6 });
  nativeWss.on('connection', (ws, req) => handleNativeConnection(ws, req));

  httpServer.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      if (url.pathname !== '/ws' && url.pathname !== '/ws/') {
        return; // Let Vite/other upgrade listeners handle non-/ws paths
      }
      if (url.searchParams.has('EIO')) {
        // Socket.IO transport upgrade on /ws
        for (const fn of sioUpgradeListeners) {
          (fn as (r: IncomingMessage, s: Duplex, h: Buffer) => void)(req, socket, head);
        }
      } else {
        // Standard native RFC 6455 WebSocket client at /ws?matchId=<id>&since=<seq>
        nativeWss!.handleUpgrade(req, socket, head, (ws) => {
          nativeWss!.emit('connection', ws, req);
        });
      }
    } catch {
      socket.destroy();
    }
  });

  if (env.redisUrl) {
    try {
      const redisOpts = {
        maxRetriesPerRequest: 2,
        connectTimeout: 4000,
        lazyConnect: true,
        retryStrategy: (times: number) => (times > 3 ? null : Math.min(times * 400, 1500)),
      };
      pubClient = new Redis(env.redisUrl, redisOpts);
      subClient = pubClient.duplicate();
      deliverySubClient = pubClient.duplicate();

      for (const client of [pubClient, subClient, deliverySubClient]) {
        client.on('error', (err) => {
          console.warn('[ws] Redis client error:', err.message);
        });
      }

      const connectWithTimeout = Promise.all([
        pubClient.connect(),
        subClient.connect(),
        deliverySubClient.connect(),
      ]);
      const timeoutGuard = new Promise<never>((_resolve, reject) => {
        const t = setTimeout(() => reject(new Error('Redis connection timed out after 5s')), 5000);
        if (typeof t.unref === 'function') t.unref();
      });
      await Promise.race([connectWithTimeout, timeoutGuard]);

      io.adapter(createAdapter(pubClient, subClient));

      await deliverySubClient.subscribe(BALL_FANOUT_CHANNEL, EVENT_FANOUT_CHANNEL);
      deliverySubClient.on('message', (channel, rawMessage) => {
        try {
          if (channel === BALL_FANOUT_CHANNEL) {
            const parsed = JSON.parse(rawMessage) as { matchId: string; ball: BallEvent };
            if (parsed?.matchId && parsed?.ball) {
              deliverBallToLocalSockets(parsed.matchId, parsed.ball);
            }
          } else if (channel === EVENT_FANOUT_CHANNEL) {
            const parsed = JSON.parse(rawMessage) as {
              matchId: string;
              event: string;
              payload: unknown;
            };
            if (parsed?.matchId && parsed?.event) {
              deliverEventToNativeSockets(parsed.matchId, parsed.event, parsed.payload);
            }
          }
        } catch (err) {
          console.error('[ws] Invalid Redis fanout payload:', (err as Error).message);
        }
      });

      redisStatus = 'connected';
      console.log(`[ws] Redis adapter & native+Socket.IO Pub/Sub connected (${env.instanceId})`);
    } catch (err) {
      redisStatus = 'error';
      console.warn('[ws] Redis adapter unavailable, continuing in standalone mode:', (err as Error).message);
      pubClient?.disconnect();
      subClient?.disconnect();
      deliverySubClient?.disconnect();
      pubClient = null;
      subClient = null;
      deliverySubClient = null;
    }
  } else {
    redisStatus = 'standalone';
  }

  // Native WebSocket ping/pong heartbeat & dead connection cleanup
  nativePingTimer = setInterval(() => {
    for (const client of nativeClients) {
      if (!client.isAlive || client.ws.readyState !== WebSocket.OPEN) {
        nativeClients.delete(client);
        client.bufferedLive = [];
        try {
          client.ws.terminate();
        } catch {
          // ignore
        }
        metrics.totalReconnectCleanups += 1;
        continue;
      }
      client.isAlive = false;
      try {
        client.ws.ping();
      } catch {
        // close listener cleans up
      }
    }
  }, NATIVE_PING_MS);
  if (typeof nativePingTimer.unref === 'function') nativePingTimer.unref();

  // Barrier cleanup sweep
  sweepTimer = setInterval(() => {
    if (!io) return;
    for (const [socketId, barrier] of barriers.entries()) {
      const sock = io.sockets.sockets.get(socketId);
      if (!sock || !sock.connected) {
        barrier.bufferedLive = [];
        barriers.delete(socketId);
        metrics.totalReconnectCleanups += 1;
      }
    }
  }, BARRIER_SWEEP_MS);
  if (typeof sweepTimer.unref === 'function') sweepTimer.unref();

  // Socket.IO connection handler
  io.on('connection', async (socket: Socket) => {
    const matchId = sanitizeMatchId(socket.handshake.query.matchId);
    const sinceSeq = sanitizeSinceSeq(socket.handshake.query.since);
    const room = `match:${matchId}`;
    const now = Date.now();

    const barrier: ReplayBarrier = {
      matchId,
      replaying: true,
      pendingSince: null,
      lastSentSeq: sinceSeq,
      bufferedLive: [],
      connectedAt: now,
      lastHeartbeatAt: now,
    };
    barriers.set(socket.id, barrier);

    await socket.join(room);
    if (!socket.connected) {
      barriers.delete(socket.id);
      return;
    }

    socket.emit('connected', {
      type: 'connected',
      matchId,
      sinceSeq,
      instanceId: env.instanceId,
      redisStatus,
      protocol: 'socket.io',
      heartbeatIntervalMs: 10_000,
    });

    await executeOrderedReplayGeneric(
      () => socket.connected,
      (evt, data) => socket.emit(evt, { type: evt, ...data }),
      barrier,
      sinceSeq
    );

    socket.on('replay:request', async (payload?: { since?: number }) => {
      const nextSince = sanitizeSinceSeq(payload?.since ?? barrier.lastSentSeq);
      if (barrier.replaying) {
        barrier.pendingSince =
          barrier.pendingSince === null ? nextSince : Math.min(barrier.pendingSince, nextSince);
        return;
      }
      await executeOrderedReplayGeneric(
        () => socket.connected,
        (evt, data) => socket.emit(evt, { type: evt, ...data }),
        barrier,
        nextSince
      );
    });

    socket.on('heartbeat', (clientTs?: number) => {
      barrier.lastHeartbeatAt = Date.now();
      socket.emit('heartbeat:ack', {
        type: 'heartbeat:ack',
        clientTs: typeof clientTs === 'number' ? clientTs : null,
        serverTs: barrier.lastHeartbeatAt,
        lastSentSeq: barrier.lastSentSeq,
        instanceId: env.instanceId,
      });
    });

    const cleanup = () => {
      if (barriers.delete(socket.id)) {
        barrier.bufferedLive = [];
        metrics.totalReconnectCleanups += 1;
      }
    };

    socket.on('error', cleanup);
    socket.on('disconnect', cleanup);
  });

  return io;
}

export function broadcastBall(matchId: string, ball: BallEvent): void {
  metrics.totalDeliveriesBroadcast += 1;
  metrics.lastBroadcastSeq = Math.max(metrics.lastBroadcastSeq, ball.seq);
  metrics.lastBroadcastAt = new Date().toISOString();

  if (redisStatus === 'connected' && pubClient) {
    void pubClient
      .publish(BALL_FANOUT_CHANNEL, JSON.stringify({ matchId, ball }))
      .catch((err) => {
        console.error('[ws] Redis publish failed, falling back to local fanout:', (err as Error).message);
        deliverBallToLocalSockets(matchId, ball);
      });
    return;
  }

  deliverBallToLocalSockets(matchId, ball);
}

export function broadcastToMatch(matchId: string, event: string, payload: unknown): void {
  if (io) {
    if (matchId === 'global') {
      io.emit(event, payload);
    } else {
      io.to(`match:${matchId}`).emit(event, payload);
    }
  }
  if (redisStatus === 'connected' && pubClient) {
    void pubClient
      .publish(EVENT_FANOUT_CHANNEL, JSON.stringify({ matchId, event, payload }))
      .catch(() => {
        deliverEventToNativeSockets(matchId, event, payload);
      });
    return;
  }
  deliverEventToNativeSockets(matchId, event, payload);
}

export function resetMatchBarriers(matchId: string, newLatestSeq: number): void {
  for (const barrier of barriers.values()) {
    if (barrier.matchId === matchId) {
      barrier.lastSentSeq = newLatestSeq;
      barrier.bufferedLive = [];
      barrier.pendingSince = null;
      barrier.replaying = false;
    }
  }
  for (const client of nativeClients) {
    if (client.matchId === matchId) {
      client.lastSentSeq = newLatestSeq;
      client.bufferedLive = [];
      client.pendingSince = null;
      client.replaying = false;
    }
  }
}

export async function closeSocketServer(): Promise<void> {
  if (sweepTimer) {
    clearInterval(sweepTimer);
    sweepTimer = null;
  }
  if (nativePingTimer) {
    clearInterval(nativePingTimer);
    nativePingTimer = null;
  }
  for (const client of nativeClients) {
    try {
      client.ws.terminate();
    } catch {
      // ignore
    }
  }
  nativeClients.clear();
  if (nativeWss) {
    await new Promise<void>((resolve) => nativeWss!.close(() => resolve()));
    nativeWss = null;
  }
  if (io) {
    await new Promise<void>((resolve) => io!.close(() => resolve()));
    io = null;
  }
  await Promise.all([
    deliverySubClient?.unsubscribe(BALL_FANOUT_CHANNEL, EVENT_FANOUT_CHANNEL).catch(() => undefined),
    deliverySubClient?.quit().catch(() => undefined),
    pubClient?.quit().catch(() => undefined),
    subClient?.quit().catch(() => undefined),
  ]);
  deliverySubClient = null;
  pubClient = null;
  subClient = null;
  redisStatus = 'standalone';
  barriers.clear();
}
