import type { Request, Response } from 'express';
import { db } from '../db/database.ts';
import type { AuthedRequest } from '../middleware/auth.ts';
import { AppError } from '../middleware/errorHandler.ts';
import {
  computeInningsSummary,
  computeMatchDNA,
  computeMomentum,
  computeSessions,
  runWhatIfSimulation,
} from '../services/scoringEngine.ts';
import { broadcastToMatch } from '../services/socket.ts';

export async function getMatchAnalytics(req: Request, res: Response): Promise<void> {
  const matchId = String(req.params.id);
  const match = await db.getMatch(matchId);
  if (!match) throw new AppError(404, 'MATCH_NOT_FOUND', 'Match not found.');

  const allBalls = await db.getAllBalls(matchId);
  const batTeam = match.teams.home.code === match.battingTeamCode ? match.teams.home : match.teams.away;
  const bowlTeam = match.teams.home.code === match.bowlingTeamCode ? match.teams.home : match.teams.away;
  const currentInnings = computeInningsSummary(allBalls, match.currentInnings, batTeam.name, bowlTeam.name);

  res.json({
    success: true,
    matchId,
    dataType: 'actual_match_data',
    dna: computeMatchDNA(allBalls, match.currentInnings),
    momentum: computeMomentum(allBalls, match.currentInnings, match.target),
    sessions: computeSessions(allBalls, match.day, match.session, batTeam.name, bowlTeam.name),
    fallOfWickets: currentInnings.fallOfWickets,
    partnerships: currentInnings.partnerships,
    batting: currentInnings.batting,
    bowling: currentInnings.bowling,
  });
}

export async function runWhatIf(req: Request, res: Response): Promise<void> {
  const matchId = String(req.params.id);
  const match = await db.getMatch(matchId);
  if (!match) throw new AppError(404, 'MATCH_NOT_FOUND', 'Match not found.');

  const allBalls = await db.getAllBalls(matchId);
  const batTeam = match.teams.home.code === match.battingTeamCode ? match.teams.home : match.teams.away;
  const bowlTeam = match.teams.home.code === match.bowlingTeamCode ? match.teams.home : match.teams.away;
  const currentInnings = computeInningsSummary(allBalls, match.currentInnings, batTeam.name, bowlTeam.name);

  res.json({
    success: true,
    ...runWhatIfSimulation(match, currentInnings, req.body),
  });
}

export async function getPulse(req: Request, res: Response): Promise<void> {
  const matchId = String(req.params.id);
  const pulse = await db.getPulse(matchId);
  res.json({ success: true, pulse });
}

export async function postPulse(req: AuthedRequest, res: Response): Promise<void> {
  const matchId = String(req.params.id);
  const { kind, key, seq } = req.body as {
    kind: 'vote' | 'cheer' | 'ball_reaction';
    key: string;
    seq?: number;
  };

  // Persist granular FanReaction audit record AND aggregate FanPulse summary
  const reaction = await db.insertFanReaction({
    matchId,
    userId: req.user?.sub ?? null,
    seq: seq ?? null,
    kind,
    key,
  });

  const pulse =
    kind === 'vote' || kind === 'cheer'
      ? await db.recordPulseAction(matchId, kind, key)
      : await db.getPulse(matchId);

  broadcastToMatch(matchId, 'fanpulse:update', pulse);
  res.status(201).json({ success: true, pulse, reaction });
}

export async function getMoments(req: Request, res: Response): Promise<void> {
  const moments = await db.getMoments(String(req.params.id), 30);
  res.json({ success: true, moments });
}

export async function shareMoment(req: Request, res: Response): Promise<void> {
  const updated = await db.incrementMomentShare(String(req.params.momentId));
  if (!updated) throw new AppError(404, 'MOMENT_NOT_FOUND', 'Moment not found.');
  res.json({ success: true, moment: updated });
}
