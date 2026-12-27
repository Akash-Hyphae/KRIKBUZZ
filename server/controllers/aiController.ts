import type { Request, Response } from 'express';
import { db } from '../db/database.ts';
import { AppError } from '../middleware/errorHandler.ts';
import {
  aggregateVerifiedMatchStats,
  analyzeMatchWithAI,
  askTheMatch,
  generateInningsSummary,
  type AnalystFocus,
} from '../services/ai/index.ts';
import { claimInningsSummaryTask } from '../services/redisCoordinator.ts';

export async function askAnalyst(req: Request, res: Response): Promise<void> {
  const matchId = String(req.params.id);
  const { question } = req.body as { question: string };

  const match = await db.getMatch(matchId);
  if (!match) throw new AppError(404, 'MATCH_NOT_FOUND', 'Match not found.');

  const stats = await aggregateVerifiedMatchStats(match);
  const answer = await askTheMatch(question, stats);
  await db.logAudit({
    type: 'ai_query',
    actor: 'ask-the-match',
    detail: `Match ${matchId} | src=${answer.source} agg=${stats.source} grounded=${answer.grounded} refused=${answer.refused}`,
  });

  res.json({ success: true, ...answer });
}

const completedInningsSummaryCache = new Map<string, Awaited<ReturnType<typeof generateInningsSummary>>>();

export async function getInningsSummaryAI(req: Request, res: Response): Promise<void> {
  const matchId = String(req.params.id);
  const inningsNumber = Number(req.params.inningsNumber) as 1 | 2 | 3 | 4;

  const match = await db.getMatch(matchId);
  if (!match) throw new AppError(404, 'MATCH_NOT_FOUND', 'Match not found.');

  if (inningsNumber > match.currentInnings) {
    throw new AppError(
      404,
      'INNINGS_NOT_STARTED',
      `Innings ${inningsNumber} has not started yet for this match.`
    );
  }

  const cycle = match.simulationCycle || 1;
  const isCompletedInnings = inningsNumber < match.currentInnings || match.status === 'completed';
  const cacheKey = `${matchId}:${cycle}:${inningsNumber}`;

  if (isCompletedInnings && completedInningsSummaryCache.has(cacheKey)) {
    res.json({ success: true, cached: true, ...completedInningsSummaryCache.get(cacheKey)! });
    return;
  }

  const stats = await aggregateVerifiedMatchStats(match, inningsNumber);
  if (isCompletedInnings) {
    await claimInningsSummaryTask(matchId, inningsNumber, cycle);
  }
  const summary = await generateInningsSummary(stats);

  if (isCompletedInnings && summary.highlights.length === 3) {
    completedInningsSummaryCache.set(cacheKey, summary);
    if (completedInningsSummaryCache.size > 200) {
      const oldest = completedInningsSummaryCache.keys().next().value;
      if (oldest) completedInningsSummaryCache.delete(oldest);
    }
  }

  await db.logAudit({
    type: 'ai_query',
    actor: 'innings-summary',
    detail: `Match ${matchId} inn=${inningsNumber} | src=${summary.source}`,
  });

  res.json({ success: true, ...summary });
}

export async function getAnalystBriefing(req: Request, res: Response): Promise<void> {
  const matchId = String(req.params.id);
  const { focus = 'situation', question } = (req.body || {}) as {
    focus?: AnalystFocus;
    question?: string;
  };

  const match = await db.getMatch(matchId);
  if (!match) throw new AppError(404, 'MATCH_NOT_FOUND', 'Match not found.');

  const stats = await aggregateVerifiedMatchStats(match);
  const briefing = await analyzeMatchWithAI(stats, focus, question);

  await db.logAudit({
    type: 'ai_query',
    actor: 'cricket-analyst',
    detail: `Match ${matchId} focus=${focus} | src=${briefing.source}`,
  });

  res.json({ success: true, ...briefing });
}
