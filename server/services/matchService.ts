import { db } from '../db/database.ts';
import { generateBallCommentary } from './geminiService.ts';
import {
  calculateRunRate,
  computeInningsSummary,
  computeMatchDNA,
  computeMomentum,
  computeSessions,
  formatOvers,
  scorePredictionOutcome,
} from './scoringEngine.ts';
import { broadcastBall, broadcastToMatch } from './socket.ts';
import { claimCommentaryTask, withDistributedLock } from './redisCoordinator.ts';
import { queueMatchEventPush, queueWicketPush } from './pushService.ts';
import type {
  BallEvent,
  BallLength,
  BallLine,
  ExtraType,
  InningsSummary,
  MatchRecord,
  MatchSnapshotResponse,
  MomentRecord,
  ShotZone,
  WicketType,
} from '../types/cricket.ts';

export interface CustomDeliveryInput {
  runsOffBat?: number;
  extraType?: ExtraType;
  extras?: number;
  isWicket?: boolean;
  wicketType?: WicketType;
  fielder?: string;
  line?: BallLine;
  length?: BallLength;
  shotZone?: ShotZone;
  speedKph?: number;
  control?: boolean;
  commentary?: string;
}

const LINES: BallLine[] = ['outside_off', 'off', 'middle', 'leg', 'outside_leg'];
const LENGTHS: BallLength[] = ['yorker', 'full', 'good', 'short', 'bouncer'];
const ZONES: ShotZone[] = [
  'fine_leg',
  'square_leg',
  'mid_wicket',
  'long_on',
  'straight',
  'long_off',
  'extra_cover',
  'point',
  'third_man',
];

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function buildDeterministicCommentary(ball: {
  batter: string;
  bowler: string;
  runsOffBat: number;
  extras: number;
  extraType: ExtraType;
  isWicket: boolean;
  wicketType?: WicketType;
  fielder?: string;
  length: BallLength;
  shotZone: ShotZone;
}): string {
  const zoneLabel = ball.shotZone.replace('_', ' ');
  if (ball.isWicket) {
    if (ball.wicketType === 'caught') {
      return `WICKET! ${ball.batter} edges a ${ball.length} delivery from ${ball.bowler}, caught by ${ball.fielder || 'slip'}.`;
    }
    if (ball.wicketType === 'lbw') {
      return `WICKET! ${ball.bowler} pins ${ball.batter} plumb in front on a ${ball.length} line.`;
    }
    return `WICKET! ${ball.bowler} breaks through ${ball.batter}'s defence — ${ball.wicketType || 'bowled'}.`;
  }
  if (ball.extraType === 'wide') return `Wide ball from ${ball.bowler}, straying past the tramlines.`;
  if (ball.extraType === 'noball') return `No ball called against ${ball.bowler} for overstepping; ${ball.runsOffBat} run(s) off the bat.`;
  if (ball.extraType === 'legbye') return `Deflected off ${ball.batter}'s pad toward ${zoneLabel} for ${ball.extras} leg bye(s).`;
  if (ball.extraType === 'bye') return `Beats bat and keeper — ${ball.extras} bye(s) taken.`;
  if (ball.runsOffBat === 6) return `SIX! ${ball.batter} launches ${ball.bowler} clean over ${zoneLabel}.`;
  if (ball.runsOffBat === 4) return `FOUR! ${ball.batter} finds the gap through ${zoneLabel} off a ${ball.length} ball.`;
  if (ball.runsOffBat === 0) return `Dot ball. ${ball.bowler} keeps it tight on a ${ball.length} length; ${ball.batter} plays safely.`;
  return `${ball.batter} works a ${ball.length} ball from ${ball.bowler} into ${zoneLabel} for ${ball.runsOffBat}.`;
}

function generateWeightedDelivery(match: MatchRecord): CustomDeliveryInput {
  const bowlingTeam =
    match.teams.home.code === match.bowlingTeamCode ? match.teams.home : match.teams.away;
  const isSpinner = match.currentBowler.includes('Lyon') || match.currentBowler.includes('Bashir');
  const roll = Math.random();

  if (roll < 0.045) {
    const wTypes: WicketType[] = ['caught', 'bowled', 'lbw', 'caught'];
    const wicketType = pick(wTypes);
    return {
      runsOffBat: 0,
      isWicket: true,
      wicketType,
      fielder: wicketType === 'caught' ? pick(bowlingTeam.players.slice(0, 6)) : undefined,
      line: pick(['off', 'middle', 'outside_off']),
      length: pick(['good', 'full']),
      shotZone: 'none',
      control: false,
      speedKph: isSpinner ? 86 + Math.floor(Math.random() * 6) : 134 + Math.floor(Math.random() * 14),
    };
  }
  if (roll < 0.075) {
    const extraType: ExtraType = Math.random() < 0.55 ? 'wide' : 'legbye';
    return {
      runsOffBat: 0,
      extraType,
      extras: 1,
      line: extraType === 'wide' ? 'outside_leg' : 'leg',
      length: extraType === 'wide' ? 'short' : 'good',
      shotZone: extraType === 'wide' ? 'none' : 'fine_leg',
      control: true,
      speedKph: isSpinner ? 85 : 137,
    };
  }
  if (roll < 0.09) {
    return {
      runsOffBat: Math.random() < 0.4 ? 1 : 0,
      extraType: 'noball',
      extras: 1,
      line: pick(LINES),
      length: pick(['full', 'good']),
      shotZone: 'extra_cover',
      control: true,
      speedKph: 141,
    };
  }
  if (roll < 0.115) {
    return {
      runsOffBat: 6,
      line: pick(['middle', 'leg', 'off']),
      length: pick(['full', 'short']),
      shotZone: pick(['long_on', 'long_off', 'mid_wicket', 'square_leg']),
      control: true,
      speedKph: isSpinner ? 87 : 136,
    };
  }
  if (roll < 0.25) {
    return {
      runsOffBat: 4,
      line: pick(['off', 'outside_off', 'middle', 'leg']),
      length: pick(['full', 'short', 'good']),
      shotZone: pick(['extra_cover', 'point', 'mid_wicket', 'straight', 'third_man', 'square_leg']),
      control: true,
      speedKph: isSpinner ? 88 : 138,
    };
  }
  if (roll < 0.34) {
    return {
      runsOffBat: 2,
      line: pick(LINES),
      length: pick(LENGTHS),
      shotZone: pick(ZONES),
      control: true,
      speedKph: isSpinner ? 86 : 135,
    };
  }
  if (roll < 0.62) {
    return {
      runsOffBat: 1,
      line: pick(LINES),
      length: pick(['good', 'full', 'short']),
      shotZone: pick(ZONES),
      control: true,
      speedKph: isSpinner ? 86 + Math.floor(Math.random() * 4) : 134 + Math.floor(Math.random() * 11),
    };
  }
  return {
    runsOffBat: 0,
    line: pick(['outside_off', 'off', 'middle']),
    length: pick(['good', 'full', 'short']),
    shotZone: Math.random() < 0.45 ? 'none' : pick(['point', 'straight', 'extra_cover']),
    control: Math.random() < 0.82,
    speedKph: isSpinner ? 85 + Math.floor(Math.random() * 5) : 133 + Math.floor(Math.random() * 13),
  };
}

// Serializes delivery writes & prediction submissions per match across both local concurrency
// and multi-instance deployments (Redis lease lock wrapping process-local mutex).
const matchWriteLocks = new Map<string, Promise<unknown>>();

function withLocalMatchLock<T>(matchId: string, fn: () => Promise<T>): Promise<T> {
  const prev = matchWriteLocks.get(matchId) || Promise.resolve();
  const next = prev.then(() => fn(), () => fn());
  matchWriteLocks.set(
    matchId,
    next.then(() => undefined, () => undefined)
  );
  return next;
}

export function withMatchLock<T>(matchId: string, fn: () => Promise<T>): Promise<T> {
  return withLocalMatchLock(matchId, () =>
    withDistributedLock(`match:${matchId}`, fn, { ttlMs: 8000, waitMs: 5000 })
  );
}

let simulatorStatusProvider: (() => {
  running: boolean;
  intervalMs: number;
  tickCount: number;
  lastTickAt: string | null;
}) | null = null;

export function registerSimulatorStatusProvider(
  provider: () => {
    running: boolean;
    intervalMs: number;
    tickCount: number;
    lastTickAt: string | null;
  }
) {
  simulatorStatusProvider = provider;
}

export async function recordDelivery(
  matchId: string,
  custom?: CustomDeliveryInput
): Promise<{ ball: BallEvent; match: MatchRecord; summary: InningsSummary; scoredPredictions: number }> {
  return withMatchLock(matchId, () => recordDeliveryUnlocked(matchId, custom, 0));
}

async function recordDeliveryUnlocked(
  matchId: string,
  custom: CustomDeliveryInput | undefined,
  rolloverDepth: number
): Promise<{ ball: BallEvent; match: MatchRecord; summary: InningsSummary; scoredPredictions: number }> {
    let match = await db.getMatch(matchId);
    if (!match) {
      throw new Error(`Match '${matchId}' not found.`);
    }
    if (match.source === 'real' && !match.isDemo) {
      throw new Error('Simulated deliveries cannot be written to a real-world match record.');
    }

    const battingTeam =
      match.teams.home.code === match.battingTeamCode ? match.teams.home : match.teams.away;
    const bowlingTeam =
      match.teams.home.code === match.bowlingTeamCode ? match.teams.home : match.teams.away;

    const activeCycle = match.simulationCycle || 1;
    const existingBalls = await db.getAllBalls(matchId);
    const cycleBalls = existingBalls.filter((b) => (b.simulationCycle ?? 1) === activeCycle);
    const currentInningsBalls = cycleBalls.filter((b) => b.innings === match!.currentInnings);

    const prevRuns = currentInningsBalls.reduce((sum, b) => sum + b.totalRuns, 0);
    const prevWickets = currentInningsBalls.filter((b) => b.isWicket).length;
    const prevLegalBalls = currentInningsBalls.filter((b) => b.legalBall).length;

    const chaseComplete =
      match.currentInnings === 4 && match.target !== null && prevRuns >= match.target;

    // If innings already all out (10 wickets) or 4th-innings target chased, progress cleanly through Test match innings
    if (prevWickets >= 10 || chaseComplete) {
      if (match.isDemo && match.currentInnings < 4) {
        const completedSummary = computeInningsSummary(
          cycleBalls,
          match.currentInnings,
          battingTeam.name,
          bowlingTeam.name,
          [battingTeam.players[0], battingTeam.players[1]],
          prevWickets >= 10
        );
        const nextHistory = [...match.inningsHistory, completedSummary];
        const nextInningsNumber = (match.currentInnings + 1) as 2 | 3 | 4;
        let nextTarget: number | null = null;

        if (nextInningsNumber === 4) {
          const teamOneFirst = nextHistory
            .filter((inn) => inn.innings === 1 || inn.innings === 3)
            .reduce((sum, inn) => sum + inn.runs, 0);
          const teamTwoFirst = nextHistory
            .filter((inn) => inn.innings === 2)
            .reduce((sum, inn) => sum + inn.runs, 0);
          nextTarget = Math.max(1, teamOneFirst - teamTwoFirst + 1);
        }

        match.inningsHistory = nextHistory;
        match.currentInnings = nextInningsNumber;
        match.target = nextTarget;

        // Swap batting and bowling teams
        const oldBat = match.battingTeamCode;
        match.battingTeamCode = match.bowlingTeamCode;
        match.bowlingTeamCode = oldBat;
        const newBat = match.teams.home.code === match.battingTeamCode ? match.teams.home : match.teams.away;
        const newBowl = match.teams.home.code === match.bowlingTeamCode ? match.teams.home : match.teams.away;
        match.striker = newBat.players[0];
        match.nonStriker = newBat.players[1];
        match.nextBatterIndex = 2;
        match.currentBowler = newBowl.bowlers[0];
        match.lastBowler = newBowl.bowlers[1];
        match.totalLegalBallsCurrent = 0;
        match.currentOverNumber = 1;
        match.currentOverStarted = false;
        match.day = Math.min(5, match.day + 1);
        match.session = 'Morning';
        await db.saveMatch(match);
        queueMatchEventPush(match, 'inningsComplete', {
          title: `Innings ${completedSummary.innings} complete`,
          body: `${completedSummary.battingTeam} finished on ${completedSummary.runs}/${completedSummary.wickets} (${completedSummary.overs} ov).`,
          eventKey: `innings:${activeCycle}:${completedSummary.innings}`,
          seq: match.latestSeq,
        });
        if (rolloverDepth < 3) {
          return recordDeliveryUnlocked(matchId, custom, rolloverDepth + 1);
        }
      } else {
        // Continuous simulation rollover: archive previous-cycle predictions & advance cycle WITHOUT resetting sequence numbers!
        await db.archivePredictionsForCycle(matchId, activeCycle);
        const nextCycle = activeCycle + 1;
        const homeTeam = match.teams.home;
        const awayTeam = match.teams.away;
        match.simulationCycle = nextCycle;
        match.inningsHistory = [];
        match.currentInnings = 1;
        match.target = null;
        match.battingTeamCode = homeTeam.code;
        match.bowlingTeamCode = awayTeam.code;
        match.striker = homeTeam.players[0];
        match.nonStriker = homeTeam.players[1];
        match.nextBatterIndex = 2;
        match.currentBowler = awayTeam.bowlers[0];
        match.lastBowler = awayTeam.bowlers[1];
        match.totalLegalBallsCurrent = 0;
        match.currentOverNumber = 1;
        match.currentOverStarted = false;
        match.day = 1;
        match.session = 'Morning';
        match.updatedAt = new Date().toISOString();
        await db.saveMatch(match);
        if (rolloverDepth < 3) {
          return recordDeliveryUnlocked(matchId, custom, rolloverDepth + 1);
        }
      }
    }

    const input = custom ? { ...generateWeightedDelivery(match), ...custom } : generateWeightedDelivery(match);
    const extraType: ExtraType = input.extraType || 'none';
    const legalBall = extraType !== 'wide' && extraType !== 'noball';
    const runsOffBat =
      extraType === 'wide' || extraType === 'bye' || extraType === 'legbye'
        ? 0
        : Math.max(0, Math.min(6, Math.floor(input.runsOffBat ?? 0)));
    const extras =
      extraType === 'none'
        ? 0
        : Math.max(1, Math.min(5, Math.floor(input.extras ?? 1)));
    const totalRuns = runsOffBat + extras;
    // Enforce cricket laws:
    // - On a wide: only run-out or stumped allowed.
    // - On a no-ball, bye, or leg-bye: only run-out allowed.
    const requestedWicketType = input.wicketType;
    const isWicket =
      Boolean(input.isWicket) &&
      (extraType === 'wide'
        ? requestedWicketType === 'runout' || requestedWicketType === 'stumped'
        : extraType === 'noball' || extraType === 'bye' || extraType === 'legbye'
          ? requestedWicketType === 'runout'
          : true);
    const wicketType = isWicket ? requestedWicketType || 'caught' : undefined;
    const line = input.line || pick(LINES);
    const length = input.length || pick(LENGTHS);
    const shotZone = input.shotZone || (runsOffBat === 0 ? 'none' : pick(ZONES));
    const speedKph =
      input.speedKph ||
      (match.currentBowler.includes('Lyon') || match.currentBowler.includes('Bashir') ? 87 : 138);

    const newLegalBalls = prevLegalBalls + (legalBall ? 1 : 0);
    const newRuns = prevRuns + totalRuns;
    const newWickets = prevWickets + (isWicket ? 1 : 0);
    const oversDisplay = formatOvers(newLegalBalls);
    const overNumber = Math.floor(prevLegalBalls / 6) + 1;
    const ballInOver = (prevLegalBalls % 6) + (legalBall ? 1 : 0);
    const overCompleted = legalBall && newLegalBalls % 6 === 0;

    // Atomic persistent sequence allocation BEFORE insert & broadcast
    const seq = await db.nextBallSequence(matchId);

    const activeBatTeam =
      match.teams.home.code === match.battingTeamCode ? match.teams.home : match.teams.away;
    const activeBowlTeam =
      match.teams.home.code === match.bowlingTeamCode ? match.teams.home : match.teams.away;

    const baseCommentary =
      input.commentary?.trim() ||
      buildDeterministicCommentary({
        batter: match.striker,
        bowler: match.currentBowler,
        runsOffBat,
        extras,
        extraType,
        isWicket,
        wicketType,
        fielder: input.fielder,
        length,
        shotZone,
      });

    const ball: BallEvent = {
      matchId,
      seq,
      innings: match.currentInnings,
      overNumber,
      ballInOver: Math.max(1, ballInOver),
      legalBall,
      oversDisplay,
      batter: match.striker,
      nonStriker: match.nonStriker,
      bowler: match.currentBowler,
      battingTeam: activeBatTeam.name,
      bowlingTeam: activeBowlTeam.name,
      runsOffBat,
      extras,
      extraType,
      totalRuns,
      isWicket,
      wicketType,
      dismissedBatter: isWicket ? match.striker : undefined,
      fielder:
        isWicket && (wicketType === 'caught' || wicketType === 'runout' || wicketType === 'stumped')
          ? input.fielder || activeBowlTeam.players[3]
          : undefined,
      line,
      length,
      shotZone,
      speedKph,
      control: input.control ?? (!isWicket && Math.random() < 0.85),
      session: match.session,
      day: match.day,
      scoreAfter: {
        runs: newRuns,
        wickets: newWickets,
        legalBalls: newLegalBalls,
        overs: oversDisplay,
        runRate: calculateRunRate(newRuns, newLegalBalls),
      },
      commentary: baseCommentary,
      commentarySource: 'engine',
      simulationCycle: activeCycle,
      timestamp: new Date().toISOString(),
    };

    // 1. PERSIST BEFORE BROADCAST (retry sequence allocation on rare E11000 race across multi-instance writers)
    let persistedBall = ball;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        await db.insertBall(persistedBall);
        break;
      } catch (err) {
        const code = (err as { code?: number }).code;
        if (code === 11000 && attempt < 2) {
          const retrySeq = await db.nextBallSequence(matchId);
          persistedBall = { ...persistedBall, seq: retrySeq };
          continue;
        }
        throw err;
      }
    }
    const finalSeq = persistedBall.seq;

    // Persist dedicated Commentary record & incremental Player statistics
    await db.upsertCommentary({
      id: `com-${matchId}-${finalSeq}`,
      matchId,
      seq: finalSeq,
      innings: persistedBall.innings,
      oversDisplay: persistedBall.oversDisplay,
      text: persistedBall.commentary,
      source: persistedBall.commentarySource,
      isHighlight: persistedBall.isWicket || persistedBall.runsOffBat >= 4,
      createdAt: persistedBall.timestamp,
    });
    await db.updatePlayerStatsFromBall(persistedBall);

    // 2. Advance match state (strike rotation, wicket replacement, over rollover, session progression)
    let nextStriker = match.striker;
    let nextNonStriker = match.nonStriker;
    let nextBatterIndex = match.nextBatterIndex;
    let nextBowler = match.currentBowler;
    let lastBowler = match.lastBowler;

    if (isWicket && newWickets < 10) {
      nextStriker = activeBatTeam.players[nextBatterIndex] || activeBatTeam.players[activeBatTeam.players.length - 1];
      nextBatterIndex = Math.min(activeBatTeam.players.length, nextBatterIndex + 1);
    }

    const rotationRuns =
      extraType === 'wide'
        ? Math.max(0, extras - 1)
        : extraType === 'noball'
          ? Math.max(0, totalRuns - 1)
          : totalRuns;
    if (!isWicket && rotationRuns % 2 === 1) {
      [nextStriker, nextNonStriker] = [nextNonStriker, nextStriker];
    }

    if (overCompleted) {
      [nextStriker, nextNonStriker] = [nextNonStriker, nextStriker];
      lastBowler = match.currentBowler;
      const candidates = activeBowlTeam.bowlers.filter((b) => b !== lastBowler);
      nextBowler = candidates[overNumber % candidates.length] || activeBowlTeam.bowlers[0];
    }

    // Rotate Test match sessions naturally every 18 overs in demo mode
    const completedOversTotal = Math.floor(newLegalBalls / 6);
    if (completedOversTotal > 0 && overCompleted && completedOversTotal % 18 === 0) {
      if (match.session === 'Morning') match.session = 'Afternoon';
      else if (match.session === 'Afternoon') match.session = 'Evening';
      else {
        match.session = 'Morning';
        match.day += 1;
      }
    }

    match.striker = nextStriker;
    match.nonStriker = nextNonStriker;
    match.nextBatterIndex = nextBatterIndex;
    match.currentBowler = nextBowler;
    match.lastBowler = lastBowler;
    match.latestSeq = finalSeq;
    match.totalLegalBallsCurrent = newLegalBalls;
    const wasOverStarted = match.currentOverStarted;
    match.currentOverNumber = overCompleted ? overNumber + 1 : overNumber;
    match.currentOverStarted = !overCompleted;
    match.updatedAt = new Date().toISOString();

    await db.saveMatch(match);

    if (!wasOverStarted && !overCompleted) {
      broadcastToMatch(matchId, 'prediction:locked', {
        matchId,
        innings: match.currentInnings,
        overNumber,
        lockedAt: match.updatedAt,
      });
    }

    const allCycleBallsNow = [...cycleBalls, persistedBall];
    const summary = computeInningsSummary(
      allCycleBallsNow,
      match.currentInnings,
      activeBatTeam.name,
      activeBowlTeam.name,
      [activeBatTeam.players[0], activeBatTeam.players[1]],
      newWickets >= 10
    );
    await db.upsertInnings(matchId, summary);

    // 3. Broadcast persisted ball & score update
    broadcastBall(matchId, persistedBall);
    broadcastToMatch(matchId, 'score:update', {
      matchId,
      latestSeq: finalSeq,
      currentInnings: summary,
      striker: match.striker,
      nonStriker: match.nonStriker,
      currentBowler: match.currentBowler,
      currentOverNumber: match.currentOverNumber,
      currentOverStarted: match.currentOverStarted,
      day: match.day,
      session: match.session,
    });

    // 4. Wicket alert + shareable moment + persistent Notification capture
    if (persistedBall.isWicket) {
      const moment: MomentRecord = {
        id: `mom-${matchId}-${finalSeq}`,
        matchId,
        seq: finalSeq,
        type: 'wicket',
        headline: `${persistedBall.dismissedBatter} out (${persistedBall.wicketType})`,
        summary: persistedBall.commentary,
        scoreLabel: `${newRuns}/${newWickets}`,
        oversDisplay,
        batter: persistedBall.batter,
        bowler: persistedBall.bowler,
        createdAt: persistedBall.timestamp,
        shares: 0,
      };
      await db.insertMoment(moment);
      await db.insertNotification({
        matchId,
        userId: null,
        type: 'wicket',
        title: `Wicket: ${persistedBall.dismissedBatter} out`,
        message: `${newRuns}/${newWickets} (${oversDisplay}) — ${persistedBall.commentary}`,
        seq: finalSeq,
      });
      broadcastToMatch(matchId, 'wicket:alert', {
        matchId,
        seq: finalSeq,
        dismissedBatter: persistedBall.dismissedBatter,
        bowler: persistedBall.bowler,
        wicketType: persistedBall.wicketType,
        score: `${newRuns}/${newWickets}`,
        overs: oversDisplay,
        commentary: persistedBall.commentary,
      });
      broadcastToMatch(matchId, 'moment:created', moment);
      queueWicketPush(match, persistedBall);
    } else if (persistedBall.runsOffBat === 6) {
      const moment: MomentRecord = {
        id: `mom-${matchId}-${finalSeq}`,
        matchId,
        seq: finalSeq,
        type: 'six',
        headline: `${persistedBall.batter} hits a six off ${persistedBall.bowler}`,
        summary: persistedBall.commentary,
        scoreLabel: `${newRuns}/${newWickets}`,
        oversDisplay,
        batter: persistedBall.batter,
        bowler: persistedBall.bowler,
        createdAt: persistedBall.timestamp,
        shares: 0,
      };
      await db.insertMoment(moment);
      broadcastToMatch(matchId, 'moment:created', moment);
    }

    // 5. Score locked predictions deterministically & atomically when over completes (10 / 3 / 0)
    let scoredPredictions = 0;
    if (overCompleted) {
      const overBalls = allCycleBallsNow.filter(
        (b) => b.innings === match!.currentInnings && b.overNumber === overNumber
      );
      const pending = await db.getPendingPredictionsForOver(
        matchId,
        match!.currentInnings,
        overNumber
      );
      const settledList = [];
      for (const pred of pending) {
        const result = scorePredictionOutcome(pred, overBalls);
        const updated = await db.scorePredictionAtomically(pred.id, {
          pointsAwarded: result.points,
          actualRuns: result.actualRuns,
          actualBucket: result.actualBucket,
          hitType: result.hitType,
          resultLabel: result.resultLabel,
          scoredAt: new Date().toISOString(),
        });
        if (!updated) continue; // Already scored by another worker (prevents duplicate scoring)

        await db.insertNotification({
          matchId,
          userId: updated.userId,
          type: 'prediction_scored',
          title: `Inn ${match!.currentInnings} · Over ${overNumber} settled`,
          message: result.resultLabel,
          seq: finalSeq,
        });
        settledList.push(updated);
        scoredPredictions += 1;
      }

      if (scoredPredictions > 0) {
        const leaderboard = await db.getLeaderboard(matchId);
        broadcastToMatch(matchId, 'prediction:scored', {
          matchId,
          innings: match!.currentInnings,
          overNumber,
          scoredCount: scoredPredictions,
          settledPredictions: settledList,
          leaderboard,
        });
      }
    }

    // 6. Non-blocking deduplicated Gemini ball-data-only commentary enrichment (never delays delivery cadence)
    void (async () => {
      const claimed = await claimCommentaryTask(matchId, finalSeq);
      if (!claimed) return;
      const enriched = await generateBallCommentary(persistedBall);
      if (enriched.source === 'gemini' && enriched.text !== persistedBall.commentary) {
        await db.updateBallCommentary(matchId, finalSeq, enriched.text, 'gemini');
        await db.upsertCommentary({
          id: `com-${matchId}-${finalSeq}`,
          matchId,
          seq: finalSeq,
          innings: persistedBall.innings,
          oversDisplay: persistedBall.oversDisplay,
          text: enriched.text,
          source: 'gemini',
          isHighlight: persistedBall.isWicket || persistedBall.runsOffBat >= 4,
          createdAt: persistedBall.timestamp,
        });
        broadcastToMatch(matchId, 'commentary:update', {
          matchId,
          seq: finalSeq,
          commentary: enriched.text,
          commentarySource: 'gemini',
        });
      }
    })();

    return { ball: persistedBall, match, summary, scoredPredictions };
}

export async function buildMatchSnapshot(matchId: string): Promise<MatchSnapshotResponse | null> {
  const match = await db.getMatch(matchId);
  if (!match) return null;

  const allBalls = await db.getAllBalls(matchId);
  const activeBatTeam =
    match.teams.home.code === match.battingTeamCode ? match.teams.home : match.teams.away;
  const activeBowlTeam =
    match.teams.home.code === match.bowlingTeamCode ? match.teams.home : match.teams.away;

  const isSim = match.source === 'simulation' || match.isDemo;
  const activeCycle = match.simulationCycle || 1;
  const cycleBalls = isSim
    ? allBalls.filter((b) => (b.simulationCycle ?? 1) === activeCycle)
    : allBalls;
  const computedCurrent = computeInningsSummary(
    cycleBalls,
    match.currentInnings,
    activeBatTeam.name,
    activeBowlTeam.name,
    isSim ? [activeBatTeam.players[0], activeBatTeam.players[1]] : undefined,
    match.status === 'completed'
  );

  // For real-world matches without ball-by-ball feed, prefer verified provider scorecard innings summary
  const providerLatest =
    !isSim && match.inningsHistory.length > 0
      ? match.inningsHistory[match.inningsHistory.length - 1]
      : null;
  const currentInnings =
    !isSim && allBalls.length === 0 && providerLatest ? providerLatest : computedCurrent;

  const previousInnings =
    match.inningsHistory.length > (currentInnings === providerLatest ? 1 : 0)
      ? match.inningsHistory[
          currentInnings === providerLatest
            ? match.inningsHistory.length - 2
            : match.inningsHistory.length - 1
        ]
      : null;

  const sessions = isSim
    ? computeSessions(allBalls, match.day, match.session, activeBatTeam.name, activeBowlTeam.name)
    : allBalls.length > 0
      ? computeSessions(allBalls, match.day, match.session, activeBatTeam.name, activeBowlTeam.name)
      : [];
  const momentum = computeMomentum(allBalls, match.currentInnings, match.target, {
    includeWinProb: isSim,
  });
  const dna = computeMatchDNA(allBalls, match.currentInnings);
  const moments = isSim || allBalls.length > 0 ? await db.getMoments(matchId, 20) : [];
  const pulse = await db.getPulse(matchId);

  return {
    match,
    currentInnings,
    previousInnings,
    recentBalls: allBalls.slice(-60),
    sessions,
    momentum,
    dna,
    moments,
    pulse,
    simulator: isSim && simulatorStatusProvider
      ? simulatorStatusProvider()
      : { running: false, intervalMs: 2600, tickCount: 0, lastTickAt: null },
    dataProvenance: {
      scores: 'actual_match_data',
      ai: 'ai_interpretation',
      whatIf: 'hypothetical_simulation',
    },
  };
}
