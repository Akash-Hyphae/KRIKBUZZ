import type { Request, Response } from 'express';
import { db } from '../db/database.ts';
import type { AuthedRequest } from '../middleware/auth.ts';
import { AppError } from '../middleware/errorHandler.ts';
import { cricketProviderManager } from '../services/cricket/cricketProviderManager.ts';
import { ingestionService } from '../services/ingestionService.ts';
import { buildMatchSnapshot } from '../services/matchService.ts';
import { computeInningsSummary } from '../services/scoringEngine.ts';
import type { MatchRecord } from '../types/cricket.ts';

async function enrichMatchListItem(m: MatchRecord) {
  const isSim = m.source === 'simulation' || m.isDemo;
  const batTeam = m.teams.home.code === m.battingTeamCode ? m.teams.home : m.teams.away;
  const bowlTeam = m.teams.home.code === m.bowlingTeamCode ? m.teams.home : m.teams.away;

  if (!isSim && m.providerScores && m.providerScores.length > 0) {
    const latest = m.providerScores[m.providerScores.length - 1];
    const legalBalls = Math.floor(latest.o) * 6 + Math.round((latest.o % 1) * 10);
    return {
      ...m,
      source: 'real' as const,
      liveSummary: {
        battingTeam: latest.inning || batTeam.name,
        runs: Number(latest.r || 0),
        wickets: Number(latest.w || 0),
        overs: Number(latest.o || 0).toFixed(1),
        runRate: legalBalls > 0 ? Number(((Number(latest.r || 0) * 6) / legalBalls).toFixed(2)) : 0,
      },
    };
  }

  if (!isSim) {
    return {
      ...m,
      source: 'real' as const,
      liveSummary: {
        battingTeam: batTeam.name,
        runs: 0,
        wickets: 0,
        overs: '0.0',
        runRate: 0,
      },
    };
  }

  const allBalls = await db.getAllBalls(m.id);
  const summary = computeInningsSummary(allBalls, m.currentInnings, batTeam.name, bowlTeam.name);
  return {
    ...m,
    source: 'simulation' as const,
    liveSummary: {
      battingTeam: summary.battingTeam,
      runs: summary.runs,
      wickets: summary.wickets,
      overs: summary.overs,
      runRate: summary.runRate,
    },
  };
}

export async function listMatches(req: Request, res: Response): Promise<void> {
  const sourceFilter = String(req.query.source || '').toLowerCase();
  const allMatches = await db.listMatches();
  const filtered =
    sourceFilter === 'real'
      ? allMatches.filter((m) => m.source === 'real' && !m.isDemo)
      : sourceFilter === 'simulation'
        ? allMatches.filter((m) => m.source === 'simulation' || m.isDemo)
        : allMatches;

  const enriched = await Promise.all(filtered.map(enrichMatchListItem));
  res.json({
    success: true,
    apiStatus: ingestionService.getStatus(),
    matches: enriched,
  });
}

export async function listRealMatchesOverview(_req: Request, res: Response): Promise<void> {
  const realMatches = await db.listRealMatches();
  const enriched = await Promise.all(realMatches.map(enrichMatchListItem));
  const series = await db.listSeries();

  const live = enriched.filter((m) => m.status === 'live');
  const upcoming = enriched
    .filter((m) => m.status === 'upcoming')
    .sort((a, b) => String(a.dateTimeGMT || '').localeCompare(String(b.dateTimeGMT || '')));
  const results = enriched
    .filter((m) => m.status === 'completed')
    .sort((a, b) => String(b.dateTimeGMT || b.updatedAt).localeCompare(String(a.dateTimeGMT || a.updatedAt)));

  res.json({
    success: true,
    apiStatus: ingestionService.getStatus(),
    live,
    upcoming,
    results,
    series,
    counts: {
      live: live.length,
      upcoming: upcoming.length,
      results: results.length,
      series: series.length,
      total: enriched.length,
    },
  });
}

export async function listSeries(_req: Request, res: Response): Promise<void> {
  const series = await db.listSeries();
  res.json({
    success: true,
    apiStatus: ingestionService.getStatus(),
    series,
  });
}

export async function syncRealMatches(_req: Request, res: Response): Promise<void> {
  // User-triggered refresh uses cached/cooldown-guarded sync so frontend never hammers external APIs
  const apiStatus = await ingestionService.syncAll({ forceSeries: true, manual: true, bypassCache: false });
  const realMatches = await db.listRealMatches();
  const enriched = await Promise.all(realMatches.map(enrichMatchListItem));
  const series = await db.listSeries();
  res.json({
    success: true,
    apiStatus,
    live: enriched.filter((m) => m.status === 'live'),
    upcoming: enriched.filter((m) => m.status === 'upcoming'),
    results: enriched.filter((m) => m.status === 'completed'),
    series,
  });
}

export async function searchMatchesAndTeams(req: Request, res: Response): Promise<void> {
  const q = String(req.query.q || '').trim().slice(0, 80);
  if (!q) {
    res.json({
      success: true,
      query: '',
      provider: 'sportscore',
      teams: [],
      competitions: [],
      matches: [],
      attributionName: 'Powered by SportScore',
      attributionUrl: 'https://sportscore.com/',
    });
    return;
  }

  const realMatches = await db.listRealMatches();
  try {
    const result = await cricketProviderManager.search(q, realMatches);
    res.json({ success: true, ...result });
  } catch (err) {
    const qLower = q.toLowerCase();
    const localMatches = realMatches.filter(
      (m) =>
        m.title.toLowerCase().includes(qLower) ||
        m.series.toLowerCase().includes(qLower) ||
        m.venue.toLowerCase().includes(qLower)
    );
    res.json({
      success: true,
      query: q,
      provider: 'sportscore',
      teams: [],
      competitions: [],
      matches: localMatches.slice(0, 20),
      searchError: (err as Error).message,
      attributionName: 'Powered by SportScore',
      attributionUrl: 'https://sportscore.com/',
    });
  }
}

export async function getTeamProfile(req: Request, res: Response): Promise<void> {
  const slug = String(req.params.slug || '').trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]{0,80}$/.test(slug)) {
    throw new AppError(400, 'INVALID_TEAM_SLUG', 'Team slug must contain lowercase letters, numbers, or hyphens.');
  }
  const rawLimit = Number(req.query.limit || 5);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(20, Math.floor(rawLimit))) : 5;

  const teamData = await cricketProviderManager.fetchTeam(slug, limit);
  if (!teamData) {
    throw new AppError(404, 'TEAM_NOT_FOUND', `Team '${slug}' was not found.`);
  }
  res.json({ success: true, ...teamData });
}

export async function getMatchById(req: Request, res: Response): Promise<void> {
  const matchId = String(req.params.id);
  const existing = await db.getMatch(matchId);
  if (!existing) {
    throw new AppError(404, 'MATCH_NOT_FOUND', 'Match not found.');
  }

  // Hydrate real-world match details on demand if live/stale or scorecard missing
  if (existing.source === 'real' && !existing.isDemo) {
    ingestionService.recordMatchView(matchId);
    const ageMs = existing.lastSyncedAt ? Date.now() - Date.parse(existing.lastSyncedAt) : Infinity;
    const needsSync =
      (existing.status === 'live' && (ageMs > 30_000 || existing.inningsHistory.length === 0)) ||
      (existing.matchStarted && existing.status !== 'completed' && existing.inningsHistory.length === 0) ||
      (existing.status === 'completed' && existing.inningsHistory.length === 0);
    if (needsSync) {
      await ingestionService.syncMatchDetails(matchId).catch(() => undefined);
    }
  }

  const snapshot = await buildMatchSnapshot(matchId);
  if (!snapshot) {
    throw new AppError(404, 'MATCH_NOT_FOUND', 'Match not found.');
  }
  res.json({
    success: true,
    ...snapshot,
    ...(existing.source === 'real' ? { apiStatus: ingestionService.getStatus() } : {}),
  });
}

export async function getMatchInnings(req: Request, res: Response): Promise<void> {
  const matchId = String(req.params.id);
  const match = await db.getMatch(matchId);
  if (!match) throw new AppError(404, 'MATCH_NOT_FOUND', 'Match not found.');
  const innings = await db.getInningsForMatch(matchId);
  res.json({ success: true, matchId, innings });
}

export async function getMatchBalls(req: Request, res: Response): Promise<void> {
  const matchId = String(req.params.id);
  const match = await db.getMatch(matchId);
  if (!match) throw new AppError(404, 'MATCH_NOT_FOUND', 'Match not found.');

  const q = req.query as unknown as {
    since?: number;
    page?: number;
    limit?: number;
    innings?: number;
    order?: 'asc' | 'desc';
  };
  const page = Number(q.page || 1);
  const limit = Number(q.limit || 100);
  const since = q.since !== undefined ? Number(q.since) : undefined;
  const innings = q.innings !== undefined ? Number(q.innings) : undefined;
  const order = q.order || 'asc';

  const result = await db.getBallsPaginated(matchId, {
    since,
    page,
    limit,
    innings,
    order,
  });

  res.json({
    success: true,
    matchId,
    since: since ?? 0,
    count: result.balls.length,
    latestSeq: match.latestSeq,
    pagination: result.pagination,
    balls: result.balls,
  });
}

export async function getMatchOver(req: Request, res: Response): Promise<void> {
  const matchId = String(req.params.id);
  const overNumber = Number(req.params.overNumber);
  const match = await db.getMatch(matchId);
  if (!match) throw new AppError(404, 'MATCH_NOT_FOUND', 'Match not found.');

  const balls = await db.getOverBalls(matchId, overNumber, match.currentInnings);
  res.json({
    success: true,
    matchId,
    innings: match.currentInnings,
    overNumber,
    runs: balls.reduce((sum, b) => sum + b.totalRuns, 0),
    wickets: balls.filter((b) => b.isWicket).length,
    legalBalls: balls.filter((b) => b.legalBall).length,
    balls,
  });
}

export async function getMatchCommentary(req: Request, res: Response): Promise<void> {
  const matchId = String(req.params.id);
  const match = await db.getMatch(matchId);
  if (!match) throw new AppError(404, 'MATCH_NOT_FOUND', 'Match not found.');

  const q = req.query as unknown as {
    page?: number;
    limit?: number;
    highlightsOnly?: boolean;
  };
  const result = await db.getCommentaryPaginated(matchId, {
    page: Number(q.page || 1),
    limit: Number(q.limit || 40),
    highlightsOnly: Boolean(q.highlightsOnly),
  });

  res.json({ success: true, matchId, ...result });
}

export async function getMatchPlayers(req: Request, res: Response): Promise<void> {
  const matchId = String(req.params.id);
  const match = await db.getMatch(matchId);
  if (!match) throw new AppError(404, 'MATCH_NOT_FOUND', 'Match not found.');

  const teamCodes = [match.teams.home.code, match.teams.away.code];
  const all = await db.listPlayers();
  const players = all.filter((p) => teamCodes.includes(p.teamCode));
  res.json({ success: true, matchId, players });
}

export async function listAllPlayers(req: Request, res: Response): Promise<void> {
  const q = req.query as { teamCode?: string; role?: string };
  const players = await db.listPlayers({ teamCode: q.teamCode, role: q.role });
  res.json({ success: true, count: players.length, players });
}

export async function getMatchNotifications(req: Request, res: Response): Promise<void> {
  const matchId = String(req.params.id);
  const match = await db.getMatch(matchId);
  if (!match) throw new AppError(404, 'MATCH_NOT_FOUND', 'Match not found.');

  const q = req.query as unknown as { page?: number; limit?: number; type?: string };
  const result = await db.getNotificationsPaginated(matchId, {
    page: Number(q.page || 1),
    limit: Number(q.limit || 30),
    type: q.type,
  });

  res.json({ success: true, matchId, ...result });
}

export async function markNotificationRead(req: AuthedRequest, res: Response): Promise<void> {
  const updated = await db.markNotificationRead(String(req.params.notificationId), req.user!.sub);
  if (!updated) throw new AppError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found.');
  res.json({ success: true, notification: updated });
}
