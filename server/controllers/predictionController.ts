import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { db } from '../db/database.ts';
import type { AuthedRequest } from '../middleware/auth.ts';
import { AppError } from '../middleware/errorHandler.ts';
import { withMatchLock } from '../services/matchService.ts';
import type { PredictionBucket, PredictionRecord } from '../types/cricket.ts';

/**
 * Creates a prediction atomically inside the match write lock so an over beginning concurrently
 * can never accept a late submission (zero TOCTOU race). Server is sole source of eligibility.
 */
export async function createPrediction(req: AuthedRequest, res: Response): Promise<void> {
  const matchId = String(req.params.id);
  const { innings: requestedInnings, over, overNumber, bucket } = req.body as {
    innings?: 1 | 2 | 3 | 4;
    over?: number;
    overNumber?: number;
    bucket: PredictionBucket;
  };
  if (over !== undefined && overNumber !== undefined && over !== overNumber) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Conflicting values supplied for over and overNumber.');
  }
  const targetOver = overNumber ?? over;
  if (typeof targetOver !== 'number' || !Number.isInteger(targetOver) || targetOver < 1 || targetOver > 450) {
    throw new AppError(400, 'VALIDATION_ERROR', 'A valid integer over number (over or overNumber) is required.');
  }
  const user = req.user!;

  const pred = await withMatchLock(matchId, async () => {
    const match = await db.getMatch(matchId);
    if (!match) throw new AppError(404, 'MATCH_NOT_FOUND', 'Match not found.');

    if (match.source === 'real' && !match.isDemo && !match.capabilities?.predictions) {
      throw new AppError(
        409,
        'PREDICTIONS_DISABLED',
        match.predictionsDisabledReason ||
          'Predictions are disabled for this real-world match because timely verified ball-by-ball delivery data is unavailable.'
      );
    }

    const targetInnings = (requestedInnings ?? match.currentInnings) as 1 | 2 | 3 | 4;
    const cycle = match.simulationCycle || 1;

    // Server-authoritative lock check: closed once the over has started or the innings moved past it.
    const inningsClosed = targetInnings < match.currentInnings;
    const overAlreadyStarted =
      targetInnings === match.currentInnings &&
      (targetOver < match.currentOverNumber ||
        (targetOver === match.currentOverNumber && match.currentOverStarted));

    if (inningsClosed || overAlreadyStarted) {
      throw new AppError(
        409,
        'PREDICTION_LOCKED',
        `Predictions for Innings ${targetInnings}, Over ${targetOver} are locked because the over has already started.`
      );
    }

    const record: PredictionRecord = {
      id: `pred-${crypto.randomUUID()}`,
      matchId,
      innings: targetInnings,
      userId: user.sub,
      userName: user.name,
      overNumber: targetOver,
      bucket,
      status: 'pending',
      pointsAwarded: 0,
      simulationCycle: cycle,
      createdAt: new Date().toISOString(),
    };

    try {
      await db.createPrediction(record);
    } catch (err) {
      if ((err as { code?: number }).code === 11000) {
        throw new AppError(
          409,
          'DUPLICATE_PREDICTION',
          `You have already locked in a prediction for Innings ${targetInnings}, Over ${targetOver}.`
        );
      }
      throw err;
    }

    return record;
  });

  res.status(201).json({ success: true, prediction: pred });
}

export async function getMyPredictions(req: AuthedRequest, res: Response): Promise<void> {
  const matchId = String(req.params.id);
  const [predictions, leaderboard] = await Promise.all([
    db.getUserPredictions(matchId, req.user!.sub),
    db.getLeaderboard(matchId),
  ]);
  const stats = leaderboard.find((e) => e.userId === req.user!.sub) || null;
  res.json({ success: true, matchId, predictions, stats });
}

export async function getLeaderboard(req: Request, res: Response): Promise<void> {
  const matchId = String(req.params.id);
  const leaderboard = await db.getLeaderboard(matchId);
  res.json({ success: true, matchId, leaderboard });
}
