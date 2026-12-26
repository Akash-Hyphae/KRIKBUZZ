import type { Request, Response } from 'express';
import { env } from '../config/env.ts';
import { db } from '../db/database.ts';
import type { AuthedRequest } from '../middleware/auth.ts';
import { isGeminiConfigured } from '../services/geminiService.ts';
import { simulator } from '../services/simulator.ts';
import { getConnectedClientCount, getRedisStatus } from '../services/socket.ts';

export async function simulateMatch(req: AuthedRequest, res: Response): Promise<void> {
  const matchId = String(req.params.id);
  const { action, intervalMs, ball } = req.body as {
    action: 'start' | 'stop' | 'step' | 'interval' | 'reset';
    intervalMs?: number;
    ball?: Record<string, unknown>;
  };
  const actor = req.user!.email;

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
