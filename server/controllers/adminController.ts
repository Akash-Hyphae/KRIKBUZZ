import type { Request, Response } from 'express';
import { env } from '../config/env.ts';
import { db } from '../db/database.ts';
import type { AuthedRequest } from '../middleware/auth.ts';
import { AppError } from '../middleware/errorHandler.ts';
import { getAiQueueMetrics, getAiTelemetry } from '../services/ai/client.ts';
import { cricketCacheService } from '../services/cricket/cricketCacheService.ts';
import { cricketQuotaManager } from '../services/cricket/cricketQuotaManager.ts';
import { isGeminiConfigured } from '../services/geminiService.ts';
import { ingestionService } from '../services/ingestionService.ts';
import { getCoordinatorStatus } from '../services/redisCoordinator.ts';
import { simulator } from '../services/simulator.ts';
import { getConnectedClientCount, getRealtimeMetrics, getRedisStatus } from '../services/socket.ts';

export async function simulateMatch(req: AuthedRequest, res: Response): Promise<void> {
  const matchId = String(req.params.id);
  const body = (req.body || {}) as {
    action?: 'start' | 'stop' | 'step' | 'interval' | 'reset';
    intervalMs?: number;
    ball?: Record<string, unknown>;
  };
  const action = body.action || 'step';
  const intervalMs = body.intervalMs;
  const ball = body.ball;
  const actor = req.user!.email;

  const match = await db.getMatch(matchId);
  if (!match) {
    throw new AppError(404, 'MATCH_NOT_FOUND', `Match '${matchId}' not found.`);
  }
  if (match.source === 'real' && !match.isDemo) {
    throw new AppError(
      409,
      'REAL_MATCH_PROTECTED',
      'Simulation actions are strictly blocked on real-world cricket matches.'
    );
  }

  if (action === 'start') {
    simulator.start(matchId);
    await db.logAudit({ type: 'admin_action', actor, detail: `Started simulator for ${matchId}.` });
    res.json({ success: true, ok: true, simulator: simulator.getStatus() });
    return;
  }

  if (action === 'stop') {
    simulator.stop();
    await db.logAudit({ type: 'admin_action', actor, detail: `Stopped simulator for ${matchId}.` });
    res.json({ success: true, ok: true, simulator: simulator.getStatus() });
    return;
  }

  if (action === 'interval') {
    const updatedMs = simulator.setIntervalMs(intervalMs || 2600);
    await db.logAudit({ type: 'admin_action', actor, detail: `Updated interval to ${updatedMs}ms.` });
    res.json({ success: true, ok: true, simulator: simulator.getStatus() });
    return;
  }

  if (action === 'reset') {
    const resetMatch = await simulator.reset(matchId);
    await db.logAudit({ type: 'admin_action', actor, detail: `Reset demo match ${matchId}.` });
    res.json({ success: true, ok: true, match: resetMatch, simulator: simulator.getStatus() });
    return;
  }

  const result = await simulator.step(matchId, ball);
  await db.logAudit({
    type: 'admin_action',
    actor,
    detail: `Injected delivery seq=${result?.ball.seq} (${result?.ball.totalRuns}r${result?.ball.isWicket ? ' W' : ''}).`,
  });
  res.json({ success: true, ok: true, result, simulator: simulator.getStatus() });
}

export async function getAdminAudit(_req: Request, res: Response): Promise<void> {
  const [userCount, logs] = await Promise.all([db.countUsers(), db.getAuditLogs(40)]);
  res.json({
    success: true,
    userCount,
    connectedSockets: getConnectedClientCount(),
    storageMode: db.getMode(),
    redisAdapter: getRedisStatus(),
    geminiConfigured: isGeminiConfigured(),
    simulator: simulator.getStatus(),
    instanceId: env.instanceId,
    logs,
  });
}

export async function getAdminMetrics(_req: Request, res: Response): Promise<void> {
  res.json({
    success: true,
    timestamp: new Date().toISOString(),
    instanceId: env.instanceId,
    realtime: getRealtimeMetrics(),
    redisCoordinator: getCoordinatorStatus(),
    database: {
      mode: db.getMode(),
      healthy: true,
    },
    simulator: simulator.getStatus(),
    ai: {
      configured: isGeminiConfigured(),
      queue: getAiQueueMetrics(),
      telemetry: getAiTelemetry(),
    },
    cricketApi: ingestionService.getStatus(),
  });
}

export async function getAdminProviders(_req: Request, res: Response): Promise<void> {
  const apiStatus = ingestionService.getStatus();
  res.json({
    success: true,
    timestamp: new Date().toISOString(),
    activeProvider: apiStatus.provider,
    primaryProvider: apiStatus.primaryProvider,
    fallbackProvider: apiStatus.fallbackProvider,
    fallbackEnabled: apiStatus.fallbackEnabled,
    status: apiStatus.status,
    message: apiStatus.message,
    lastAttemptAt: apiStatus.lastAttemptAt,
    lastSuccessAt: apiStatus.lastSuccessAt,
    nextSyncAt: apiStatus.nextSyncAt,
    currentIntervalMs: apiStatus.currentIntervalMs,
    realMatchCount: apiStatus.realMatchCount,
    liveRealMatchCount: apiStatus.liveRealMatchCount,
    seriesCount: apiStatus.seriesCount,
    usingCachedData: apiStatus.usingCachedData,
    activeViewedMatches: ingestionService.getActiveViewedMatchIds().length,
    cache: cricketCacheService.getMetrics(),
    providers: apiStatus.providers,
    infrastructure: {
      mongodb: {
        mode: db.getMode(),
        healthy: true,
      },
      redis: {
        adapter: getRedisStatus(),
        coordinator: getCoordinatorStatus().status,
      },
    },
    attributionName: apiStatus.attributionName,
    attributionUrl: apiStatus.attributionUrl,
  });
}

export async function updateAdminProvidersConfig(req: AuthedRequest, res: Response): Promise<void> {
  const body = (req.body || {}) as { fallbackEnabled?: unknown };
  if (typeof body.fallbackEnabled !== 'boolean') {
    throw new AppError(400, 'INVALID_INPUT', 'fallbackEnabled must be a boolean.');
  }
  cricketQuotaManager.setFallbackEnabled(body.fallbackEnabled);
  await db.logAudit({
    type: 'admin_action',
    actor: req.user!.email,
    detail: `Set fallback provider (${ingestionService.getStatus().fallbackProvider}) enabled=${body.fallbackEnabled}.`,
  });
  res.json({
    success: true,
    fallbackEnabled: cricketQuotaManager.isFallbackEnabled(),
    apiStatus: ingestionService.getStatus(),
  });
}

export async function triggerAdminProviderSync(req: AuthedRequest, res: Response): Promise<void> {
  const apiStatus = await ingestionService.syncAll({
    forceSeries: true,
    manual: true,
    bypassCache: true,
  });
  await db.logAudit({
    type: 'admin_action',
    actor: req.user!.email,
    detail: `Triggered rate-limited real cricket feed sync (provider=${apiStatus.provider}, status=${apiStatus.status}).`,
  });
  res.json({
    success: true,
    apiStatus,
  });
}
