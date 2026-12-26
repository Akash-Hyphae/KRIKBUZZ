import { db } from '../../db/database.ts';
import { BallModel } from '../../models/index.ts';
import type { BallEvent, InningsSummary, MatchRecord } from '../../types/cricket.ts';
import { computeInningsSummary, computeSessions, formatOvers } from '../scoringEngine.ts';

export interface VerifiedMatchStats {
  source: 'mongodb_aggregation' | 'local_aggregation';
  matchId: string;
  title: string;
  venue: string;
  status: string;
  day: number;
  session: string;
  latestSeq: number;
  currentInningsNumber: 1 | 2 | 3 | 4;
  battingTeam: string;
  bowlingTeam: string;
  score: string;
  runs: number;
  wickets: number;
  overs: string;
  legalBalls: number;
  runRate: number;
  target: number | null;
  runsNeeded: number | null;
  striker: string;
  nonStriker: string;
  currentBowler: string;
  extras: InningsSummary['extrasBreakdown'] & { total: number };
  topScorer: { name: string; runs: number; balls: number; fours: number; sixes: number; strikeRate: number; status: string } | null;
  mostWickets: { name: string; wickets: number; runs: number; overs: string; economy: number; maidens: number } | null;
  currentPartnership: { batters: [string, string]; runs: number; balls: number } | null;
  currentSessionScore: { label: string; day: number; session: string; runs: number; wickets: number; overs: string; runRate: number } | null;
  fallOfWickets: Array<{ wicketNumber: number; score: string; overs: string; batter: string; dismissalText: string; seq: number }>;
  batting: InningsSummary['batting'];
  bowling: InningsSummary['bowling'];
  previousInnings: Array<{ innings: number; team: string; score: string; overs: string; runRate: number }>;
  recentDeliveries: Array<{
    seq: number;
    over: string;
    bowler: string;
    batter: string;
    runs: number;
    extraType: string;
    isWicket: boolean;
    wicketType?: string;
    dismissedBatter?: string;
    commentary: string;
  }>;
  dataQuality: {
    recordedBallsCount: number;
    hasWickets: boolean;
    hasPreviousInnings: boolean;
  };
}

/**
 * Executes verified numeric aggregations over persisted match deliveries BEFORE any LLM prompt
 * is built. Uses native MongoDB aggregation pipelines when MongoDB is connected, with identical
 * deterministic math in local-fallback preview mode.
 */
export async function aggregateVerifiedMatchStats(
  match: MatchRecord,
  inningsOverride?: 1 | 2 | 3 | 4
): Promise<VerifiedMatchStats> {
  const targetInnings = inningsOverride ?? match.currentInnings;
  const isMongo = db.getMode() === 'mongodb';

  let allBalls: BallEvent[];
  let aggExtras: (InningsSummary['extrasBreakdown'] & { total: number }) | null = null;
  let aggTopBatter: { _id: string; runs: number; balls: number; fours: number; sixes: number } | null = null;
  let aggTopBowler: { _id: string; wickets: number; runs: number; legalBalls: number } | null = null;

  if (isMongo) {
    const [totalsFacet, balls] = await Promise.all([
      BallModel.aggregate([
        { $match: { matchId: match.id, innings: targetInnings } },
        {
          $facet: {
            extras: [
              {
                $group: {
                  _id: null,
                  wides: { $sum: { $cond: [{ $eq: ['$extraType', 'wide'] }, '$extras', 0] } },
                  noballs: { $sum: { $cond: [{ $eq: ['$extraType', 'noball'] }, '$extras', 0] } },
                  byes: { $sum: { $cond: [{ $eq: ['$extraType', 'bye'] }, '$extras', 0] } },
                  legbyes: { $sum: { $cond: [{ $eq: ['$extraType', 'legbye'] }, '$extras', 0] } },
                  total: { $sum: '$extras' },
                },
              },
            ],
            topBatter: [
              {
                $group: {
                  _id: '$batter',
                  runs: { $sum: '$runsOffBat' },
                  balls: { $sum: { $cond: [{ $ne: ['$extraType', 'wide'] }, 1, 0] } },
                  fours: { $sum: { $cond: [{ $eq: ['$runsOffBat', 4] }, 1, 0] } },
                  sixes: { $sum: { $cond: [{ $eq: ['$runsOffBat', 6] }, 1, 0] } },
                },
              },
              { $sort: { runs: -1, balls: 1 } },
              { $limit: 1 },
            ],
            topBowler: [
              {
                $group: {
                  _id: '$bowler',
                  wickets: {
                    $sum: {
                      $cond: [
                        { $and: ['$isWicket', { $ne: ['$wicketType', 'runout'] }] },
                        1,
                        0,
                      ],
                    },
                  },
                  runs: {
                    $sum: {
                      $cond: [
                        { $in: ['$extraType', ['bye', 'legbye']] },
                        0,
                        '$totalRuns',
                      ],
                    },
                  },
                  legalBalls: { $sum: { $cond: ['$legalBall', 1, 0] } },
                },
              },
              { $sort: { wickets: -1, runs: 1 } },
              { $limit: 1 },
            ],
          },
        },
      ]),
      db.getAllBalls(match.id),
    ]);

    allBalls = balls;
    const facet = totalsFacet?.[0];
    if (facet?.extras?.[0]) {
      const e = facet.extras[0];
      aggExtras = {
        wides: e.wides || 0,
        noballs: e.noballs || 0,
        byes: e.byes || 0,
        legbyes: e.legbyes || 0,
        total: e.total || 0,
      };
    }
    if (facet?.topBatter?.[0]) aggTopBatter = facet.topBatter[0];
    if (facet?.topBowler?.[0]) aggTopBowler = facet.topBowler[0];
  } else {
    allBalls = await db.getAllBalls(match.id);
  }

  const targetInningsBalls = allBalls.filter((b) => b.innings === targetInnings);
  const historicalEntry = match.inningsHistory.find((h) => h.innings === targetInnings);
  const currentBatTeam =
    match.teams.home.code === match.battingTeamCode ? match.teams.home : match.teams.away;
  const currentBowlTeam =
    match.teams.home.code === match.bowlingTeamCode ? match.teams.home : match.teams.away;

  const inferredBatTeamName =
    targetInnings !== match.currentInnings
      ? targetInningsBalls[0]?.battingTeam || historicalEntry?.battingTeam || currentBatTeam.name
      : currentBatTeam.name;
  const batTeam =
    match.teams.home.name === inferredBatTeamName ? match.teams.home : match.teams.away;
  const bowlTeam =
    batTeam.code === match.teams.home.code ? match.teams.away : match.teams.home;
  const resolvedBatName =
    targetInnings === match.currentInnings ? currentBatTeam.name : inferredBatTeamName;
  const resolvedBowlName =
    targetInnings === match.currentInnings
      ? currentBowlTeam.name
      : targetInningsBalls[0]?.bowlingTeam || bowlTeam.name;

  const summary =
    targetInningsBalls.length === 0 && historicalEntry
      ? historicalEntry
      : computeInningsSummary(
          allBalls,
          targetInnings,
          resolvedBatName,
          resolvedBowlName,
          match.isDemo ? [batTeam.players[0], batTeam.players[1]] : undefined,
          targetInnings < match.currentInnings || match.status === 'completed'
        );

  const sessions = computeSessions(allBalls, match.day, match.session, batTeam.name, bowlTeam.name);
  const currentSession = sessions.length > 0 ? sessions[sessions.length - 1] : null;
  const latestPartnership =
    summary.partnerships.length > 0
      ? summary.partnerships[summary.partnerships.length - 1]
      : null;

  const topBatFromSummary = [...summary.batting].sort(
    (a, b) => b.runs - a.runs || a.balls - b.balls
  )[0];
  const topBowlFromSummary = [...summary.bowling].sort(
    (a, b) => b.wickets - a.wickets || a.runs - b.runs
  )[0];

  const topScorer = aggTopBatter
    ? {
        name: aggTopBatter._id,
        runs: aggTopBatter.runs,
        balls: aggTopBatter.balls,
        fours: aggTopBatter.fours,
        sixes: aggTopBatter.sixes,
        strikeRate:
          aggTopBatter.balls > 0
            ? Number(((aggTopBatter.runs * 100) / aggTopBatter.balls).toFixed(1))
            : 0,
        status:
          summary.batting.find((b) => b.name === aggTopBatter!._id)?.dismissalText || 'not out',
      }
    : topBatFromSummary
      ? {
          name: topBatFromSummary.name,
          runs: topBatFromSummary.runs,
          balls: topBatFromSummary.balls,
          fours: topBatFromSummary.fours,
          sixes: topBatFromSummary.sixes,
          strikeRate: topBatFromSummary.strikeRate,
          status: topBatFromSummary.dismissalText,
        }
      : null;

  const mostWickets = aggTopBowler
    ? {
        name: aggTopBowler._id,
        wickets: aggTopBowler.wickets,
        runs: aggTopBowler.runs,
        overs: formatOvers(aggTopBowler.legalBalls),
        economy:
          aggTopBowler.legalBalls > 0
            ? Number(((aggTopBowler.runs * 6) / aggTopBowler.legalBalls).toFixed(2))
            : 0,
        maidens: summary.bowling.find((b) => b.name === aggTopBowler!._id)?.maidens ?? 0,
      }
    : topBowlFromSummary
      ? {
          name: topBowlFromSummary.name,
          wickets: topBowlFromSummary.wickets,
          runs: topBowlFromSummary.runs,
          overs: topBowlFromSummary.overs,
          economy: topBowlFromSummary.economy,
          maidens: topBowlFromSummary.maidens,
        }
      : null;

  const inningsBalls = allBalls.filter((b) => b.innings === targetInnings);

  return {
    source: isMongo ? 'mongodb_aggregation' : 'local_aggregation',
    matchId: match.id,
    title: match.title,
    venue: match.venue,
    status: match.status,
    day: match.day,
    session: match.session,
    latestSeq: match.latestSeq,
    currentInningsNumber: targetInnings,
    battingTeam: summary.battingTeam,
    bowlingTeam: summary.bowlingTeam,
    score: `${summary.runs}/${summary.wickets}`,
    runs: summary.runs,
    wickets: summary.wickets,
    overs: summary.overs,
    legalBalls: summary.legalBalls,
    runRate: summary.runRate,
    target: match.target,
    runsNeeded: match.target !== null ? Math.max(0, match.target - summary.runs) : null,
    striker: match.striker,
    nonStriker: match.nonStriker,
    currentBowler: match.currentBowler,
    extras: aggExtras ?? { ...summary.extrasBreakdown, total: summary.extrasTotal },
    topScorer,
    mostWickets,
    currentPartnership: latestPartnership
      ? {
          batters: [latestPartnership.batter1, latestPartnership.batter2],
          runs: latestPartnership.runs,
          balls: latestPartnership.balls,
        }
      : null,
    currentSessionScore: currentSession
      ? {
          label: `Day ${currentSession.day} ${currentSession.session}`,
          day: currentSession.day,
          session: currentSession.session,
          runs: currentSession.runs,
          wickets: currentSession.wickets,
          overs: currentSession.overs,
          runRate: currentSession.runRate,
        }
      : null,
    fallOfWickets: summary.fallOfWickets.map((f) => ({
      wicketNumber: f.wicketNumber,
      score: String(f.score),
      overs: f.overs,
      batter: f.batter,
      dismissalText: f.dismissalText,
      seq: f.seq,
    })),
    batting: summary.batting,
    bowling: summary.bowling,
    previousInnings: match.inningsHistory.map((inn) => ({
      innings: inn.innings,
      team: inn.battingTeam,
      score: `${inn.runs}/${inn.wickets}`,
      overs: inn.overs,
      runRate: inn.runRate,
    })),
    recentDeliveries: inningsBalls.slice(-20).map((b) => ({
      seq: b.seq,
      over: b.oversDisplay,
      bowler: b.bowler,
      batter: b.batter,
      runs: b.totalRuns,
      extraType: b.extraType,
      isWicket: b.isWicket,
      wicketType: b.wicketType,
      dismissedBatter: b.dismissedBatter,
      commentary: b.commentary,
    })),
    dataQuality: {
      recordedBallsCount: inningsBalls.length,
      hasWickets: summary.fallOfWickets.length > 0,
      hasPreviousInnings: match.inningsHistory.length > 0,
    },
  };
}
