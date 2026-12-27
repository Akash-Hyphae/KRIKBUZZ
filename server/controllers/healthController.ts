import type { Request, Response } from 'express';
import { env } from '../config/env.ts';
import { db } from '../db/database.ts';
import { getAiTelemetry, isGeminiConfigured } from '../services/geminiService.ts';
import { ingestionService } from '../services/ingestionService.ts';
import { getPushPublicConfig } from '../services/pushService.ts';
import { simulator } from '../services/simulator.ts';
import { getConnectedClientCount, getRealtimeMetrics, getRedisStatus } from '../services/socket.ts';

const startedAt = Date.now();

export async function getHealth(_req: Request, res: Response): Promise<void> {
  const adminCount = await db.countAdmins();
  res.json({
    success: true,
    status: 'ok',
    service: 'krikbuzz-live',
    instanceId: env.instanceId,
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    storageMode: db.getMode(),
    mongodbRequired: env.requireMongodb,
    redisAdapter: getRedisStatus(),
    geminiConfigured: isGeminiConfigured(),
    aiTelemetry: getAiTelemetry(),
    cricketApi: ingestionService.getStatus(),
    connectedSockets: getConnectedClientCount(),
    realtime: getRealtimeMetrics(),
    simulator: simulator.getStatus(),
    adminClaimed: adminCount > 0 || Boolean(env.adminPassword),
    webPushConfigured: getPushPublicConfig().configured,
    models: [
      'User',
      'Match',
      'Innings',
      'Ball',
      'Counter',
      'Prediction',
      'ChatMessage',
      'Player',
      'Commentary',
      'FanReaction',
      'Notification',
      'Series',
      'PushSubscription',
      'PushDeliveryLog',
    ],
    timestamp: new Date().toISOString(),
  });
}
