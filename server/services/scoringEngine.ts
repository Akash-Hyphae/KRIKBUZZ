import type {
  BallEvent,
  BattingLine,
  BowlingLine,
  FallOfWicket,
  InningsSummary,
  MatchDNA,
  MatchRecord,
  OverMomentumPoint,
  Partnership,
  PredictionBucket,
  SessionRecord,
} from '../types/cricket.ts';

export function formatOvers(legalBalls: number): string {
  const completedOvers = Math.floor(legalBalls / 6);
  const rem = legalBalls % 6;
  return `${completedOvers}.${rem}`;
}

export function calculateRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Number(((runs * 6) / legalBalls).toFixed(2));
}

export function calculateStrikeRate(runs: number, balls: number): number {
  if (balls <= 0) return 0;
  return Number(((runs * 100) / balls).toFixed(1));
}

export function formatDismissal(ball: BallEvent): string {
  if (!ball.isWicket) return 'not out';
  const bowlerLast = ball.bowler.split(' ').slice(-1)[0];
  const fielderLast = ball.fielder ? ball.fielder.split(' ').slice(-1)[0] : 'Keeper';
  switch (ball.wicketType) {
    case 'bowled':
      return `b ${bowlerLast}`;
    case 'lbw':
      return `lbw b ${bowlerLast}`;
    case 'caught':
      return `c ${fielderLast} b ${bowlerLast}`;
    case 'stumped':
      return `st ${fielderLast} b ${bowlerLast}`;
    case 'runout':
      return `run out (${fielderLast})`;
    default:
      return `b ${bowlerLast}`;
  }
}

export function computeInningsSummary(
  balls: BallEvent[],
  innings: 1 | 2 | 3 | 4,
  battingTeam: string,
  bowlingTeam: string,
  openingPair?: [string, string],
  completed = false
): InningsSummary {
  const inningsBalls = balls
    .filter((b) => b.innings === innings)
    .sort((a, b) => a.seq - b.seq);

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let wides = 0;
  let noballs = 0;
  let byes = 0;
  let legbyes = 0;

  const battingMap = new Map<string, BattingLine>();
  const bowlingMap = new Map<string, BowlingLine>();
  const overRunsByBowler = new Map<string, { over: number; bowler: string; runs: number; legal: number }>();
  const fallOfWickets: FallOfWicket[] = [];
  const partnerships: Partnership[] = [];

  let orderCounter = 0;
  const ensureBatter = (name: string) => {
    if (!battingMap.has(name)) {
      orderCounter += 1;
      battingMap.set(name, {
        name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        isOut: false,
        dismissalText: 'not out',
        battingOrder: orderCounter,
      });
    }
    return battingMap.get(name)!;
  };

  const ensureBowler = (name: string) => {
    if (!bowlingMap.has(name)) {
      bowlingMap.set(name, {
        name,
        overs: '0.0',
        legalBalls: 0,
        maidens: 0,
        runs: 0,
        wickets: 0,
        economy: 0,
        dots: 0,
      });
    }
    return bowlingMap.get(name)!;
  };

  if (openingPair) {
    ensureBatter(openingPair[0]);
    ensureBatter(openingPair[1]);
  }

  let currentPartnership: Partnership | null = null;

  for (const ball of inningsBalls) {
    const batter = ensureBatter(ball.batter);
    ensureBatter(ball.nonStriker);
    const bowler = ensureBowler(ball.bowler);

    runs += ball.totalRuns;
    if (ball.legalBall) {
      legalBalls += 1;
      bowler.legalBalls += 1;
    }

    if (ball.extraType === 'wide') wides += ball.extras;
    if (ball.extraType === 'noball') noballs += ball.extras;
    if (ball.extraType === 'bye') byes += ball.extras;
    if (ball.extraType === 'legbye') legbyes += ball.extras;

    // Balls faced: wides do not count as balls faced
    if (ball.extraType !== 'wide') {
      batter.balls += 1;
    }

    batter.runs += ball.runsOffBat;
    if (ball.runsOffBat === 4) batter.fours += 1;
    if (ball.runsOffBat === 6) batter.sixes += 1;

    // Runs conceded by bowler: byes & legbyes do not count against bowler
    const bowlerRuns =
      ball.extraType === 'bye' || ball.extraType === 'legbye'
        ? 0
        : ball.runsOffBat + ball.extras;
    bowler.runs += bowlerRuns;

    if (ball.legalBall && bowlerRuns === 0) {
      bowler.dots += 1;
    }

    const overKey = `${ball.overNumber}-${ball.bowler}`;
    const overStat = overRunsByBowler.get(overKey) || {
      over: ball.overNumber,
      bowler: ball.bowler,
      runs: 0,
      legal: 0,
    };
    overStat.runs += bowlerRuns;
    if (ball.legalBall) overStat.legal += 1;
    overRunsByBowler.set(overKey, overStat);

    if (!currentPartnership) {
      currentPartnership = {
        number: partnerships.length + 1,
        batter1: ball.batter,
        batter2: ball.nonStriker,
        runs: 0,
        balls: 0,
        startedAtScore: runs - ball.totalRuns,
        active: true,
      };
    }
    currentPartnership.runs += ball.totalRuns;
    if (ball.extraType !== 'wide') {
      currentPartnership.balls += 1;
    }

    if (ball.isWicket) {
      wickets += 1;
      const victimName = ball.dismissedBatter || ball.batter;
      const victim = ensureBatter(victimName);
      victim.isOut = true;
      victim.dismissalText = formatDismissal(ball);

      if (ball.wicketType !== 'runout') {
        bowler.wickets += 1;
      }

      fallOfWickets.push({
        wicketNumber: wickets,
        score: runs,
        overs: formatOvers(legalBalls),
        batter: victimName,
        dismissalText: formatDismissal(ball),
        seq: ball.seq,
      });

      currentPartnership.active = false;
      partnerships.push(currentPartnership);
      currentPartnership = null;
    }
  }

  if (currentPartnership) {
    partnerships.push(currentPartnership);
  }

  // Finalize maiden overs
  for (const stat of overRunsByBowler.values()) {
    if (stat.legal === 6 && stat.runs === 0) {
      const b = bowlingMap.get(stat.bowler);
      if (b) b.maidens += 1;
    }
  }

  const batting = Array.from(battingMap.values())
    .sort((a, b) => a.battingOrder - b.battingOrder)
    .map((line) => ({
      ...line,
      strikeRate: calculateStrikeRate(line.runs, line.balls),
    }));

  const bowling = Array.from(bowlingMap.values()).map((line) => ({
    ...line,
    overs: formatOvers(line.legalBalls),
    economy: calculateRunRate(line.runs, line.legalBalls),
  }));

  const topBatter = [...batting].sort((a, b) => b.runs - a.runs)[0];
  const topBowler = [...bowling].sort(
    (a, b) => b.wickets - a.wickets || a.runs - b.runs
  )[0];

  return {
    innings,
    battingTeam,
    bowlingTeam,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(runs, legalBalls),
    extrasTotal: wides + noballs + byes + legbyes,
    extrasBreakdown: { wides, noballs, byes, legbyes },
    completed: completed || wickets >= 10,
    batting,
    bowling,
    fallOfWickets,
    partnerships,
    topBatter: topBatter
      ? { name: topBatter.name, runs: topBatter.runs, balls: topBatter.balls }
      : undefined,
    topBowler: topBowler
      ? { name: topBowler.name, wickets: topBowler.wickets, runs: topBowler.runs }
      : undefined,
  };
}

export interface TestMatchLeadTrail {
  battingTeam: string;
  bowlingTeam: string;
  battingTotal: number;
  bowlingTotal: number;
  diff: number; // positive = battingTeam leads, negative = battingTeam trails
  status: 'level' | 'lead' | 'trail' | 'target_remaining' | 'target_chased';
  target: number | null;
  runsNeeded: number | null;
  label: string;
}

/**
 * Computes deterministic Test match lead, trail, or 4th-innings chase state
 * from persisted completed innings summaries and the active innings summary.
 */
export function computeTestMatchLeadTrail(
  inningsHistory: InningsSummary[],
  currentInnings: InningsSummary,
  target: number | null = null
): TestMatchLeadTrail {
  const sumTeam = (team: string) =>
    inningsHistory
      .filter((inn) => inn.innings !== currentInnings.innings && inn.battingTeam === team)
      .reduce((sum, inn) => sum + inn.runs, 0);

  const battingTotal = sumTeam(currentInnings.battingTeam) + currentInnings.runs;
  const bowlingTotal = sumTeam(currentInnings.bowlingTeam);
  const diff = battingTotal - bowlingTotal;

  if (currentInnings.innings === 4 && target !== null && target > 0) {
    const runsNeeded = target - currentInnings.runs;
    if (runsNeeded <= 0) {
      return {
        battingTeam: currentInnings.battingTeam,
        bowlingTeam: currentInnings.bowlingTeam,
        battingTotal,
        bowlingTotal,
        diff,
        status: 'target_chased',
        target,
        runsNeeded: 0,
        label: `${currentInnings.battingTeam} reached the target of ${target}`,
      };
    }
    return {
      battingTeam: currentInnings.battingTeam,
      bowlingTeam: currentInnings.bowlingTeam,
      battingTotal,
      bowlingTotal,
      diff,
      status: 'target_remaining',
      target,
      runsNeeded,
      label: `${currentInnings.battingTeam} need ${runsNeeded} runs to win`,
    };
  }

  if (currentInnings.innings === 1 && inningsHistory.length === 0) {
    return {
      battingTeam: currentInnings.battingTeam,
      bowlingTeam: currentInnings.bowlingTeam,
      battingTotal,
      bowlingTotal,
      diff,
      status: 'lead',
      target: null,
      runsNeeded: null,
      label: `${currentInnings.battingTeam} batting first`,
    };
  }

  if (diff === 0) {
    return {
      battingTeam: currentInnings.battingTeam,
      bowlingTeam: currentInnings.bowlingTeam,
      battingTotal,
      bowlingTotal,
      diff: 0,
      status: 'level',
      target: null,
      runsNeeded: null,
      label: 'Scores are level',
    };
  }

  if (diff > 0) {
    return {
      battingTeam: currentInnings.battingTeam,
      bowlingTeam: currentInnings.bowlingTeam,
      battingTotal,
      bowlingTotal,
      diff,
      status: 'lead',
      target: null,
      runsNeeded: null,
      label: `${currentInnings.battingTeam} lead by ${diff} runs`,
    };
  }

  return {
    battingTeam: currentInnings.battingTeam,
    bowlingTeam: currentInnings.bowlingTeam,
    battingTotal,
    bowlingTotal,
    diff,
    status: 'trail',
    target: null,
    runsNeeded: null,
    label: `${currentInnings.battingTeam} trail by ${Math.abs(diff)} runs`,
  };
}

export function computeSessions(balls: BallEvent[], currentDay: number, currentSession: 'Morning' | 'Afternoon' | 'Evening', battingTeam: string, bowlingTeam: string): SessionRecord[] {
  const order: Array<'Morning' | 'Afternoon' | 'Evening'> = ['Morning', 'Afternoon', 'Evening'];
  const grouped = new Map<string, BallEvent[]>();

  for (const ball of balls) {
    const key = `${ball.day}-${ball.session}`;
    const list = grouped.get(key) || [];
    list.push(ball);
    grouped.set(key, list);
  }

  const sessions: SessionRecord[] = [];
  const days = new Set<number>([...balls.map((b) => b.day), currentDay]);
  const sortedDays = Array.from(days).sort((a, b) => a - b);

  for (const day of sortedDays) {
    for (const session of order) {
      const key = `${day}-${session}`;
      const sessionBalls = grouped.get(key) || [];
      if (day < currentDay || (day === currentDay && order.indexOf(session) <= order.indexOf(currentSession)) || sessionBalls.length > 0) {
        const runs = sessionBalls.reduce((sum, b) => sum + b.totalRuns, 0);
        const wickets = sessionBalls.filter((b) => b.isWicket).length;
        const legalBalls = sessionBalls.filter((b) => b.legalBall).length;
        const isActive = day === currentDay && session === currentSession;
        const status: SessionRecord['status'] = isActive
          ? 'active'
          : sessionBalls.length > 0
            ? 'completed'
            : 'upcoming';

        let dominantTeam = 'Shared';
        if (wickets >= 3) dominantTeam = bowlingTeam;
        else if (runs >= 80 && wickets <= 1) dominantTeam = battingTeam;
        else if (wickets === 0 && runs >= 40) dominantTeam = battingTeam;
        else if (wickets >= 2 && runs < 60) dominantTeam = bowlingTeam;

        sessions.push({
          day,
          session,
          runs,
          wickets,
          legalBalls,
          overs: formatOvers(legalBalls),
          runRate: calculateRunRate(runs, legalBalls),
          status,
          dominantTeam,
        });
      }
    }
  }

  return sessions;
}

export function computeMomentum(
  balls: BallEvent[],
  innings: number,
  target: number | null,
  options: { includeWinProb?: boolean } = { includeWinProb: true }
): OverMomentumPoint[] {
  const inningsBalls = balls
    .filter((b) => b.innings === innings)
    .sort((a, b) => a.seq - b.seq);

  const byOver = new Map<number, BallEvent[]>();
  for (const b of inningsBalls) {
    const list = byOver.get(b.overNumber) || [];
    list.push(b);
    byOver.set(b.overNumber, list);
  }

  const overs = Array.from(byOver.keys()).sort((a, b) => a - b);
  let cumulativeRuns = 0;
  let cumulativeWickets = 0;
  let cumulativeBalls = 0;
  let rollingMomentum = 4;

  return overs.map((overNumber) => {
    const list = byOver.get(overNumber)!;
    const runs = list.reduce((sum, b) => sum + b.totalRuns, 0);
    const wickets = list.filter((b) => b.isWicket).length;
    const legal = list.filter((b) => b.legalBall).length;
    const dots = list.filter((b) => b.legalBall && b.totalRuns === 0).length;

    cumulativeRuns += runs;
    cumulativeWickets += wickets;
    cumulativeBalls += legal;

    // Deterministic over momentum swing: weighted by runs above 3.2/over, wickets taken (-22), and dot-ball pressure (-1.4)
    const overSwing = (runs - 3.2) * 5.2 - wickets * 22 - dots * 1.4;
    rollingMomentum = Math.max(-95, Math.min(95, rollingMomentum * 0.62 + overSwing));

    const pressureIndex = Math.max(
      10,
      Math.min(100, Math.round(dots * 12 + wickets * 28 + Math.max(0, 4 - runs) * 6))
    );

    const point: OverMomentumPoint = {
      overNumber,
      runs,
      wickets,
      cumulativeRuns,
      runRate: calculateRunRate(cumulativeRuns, cumulativeBalls),
      momentumScore: Number(rollingMomentum.toFixed(1)),
      pressureIndex,
    };

    if (options.includeWinProb) {
      let winProbBatting = 50 + rollingMomentum * 0.28 - cumulativeWickets * 4.5 + cumulativeRuns * 0.08;
      if (target && target > 0) {
        const remaining = Math.max(0, target - cumulativeRuns);
        const wicketsLeft = Math.max(0, 10 - cumulativeWickets);
        winProbBatting =
          remaining <= 0
            ? 100
            : 55 + (wicketsLeft - 5) * 8 - remaining * 0.28 + rollingMomentum * 0.14;
      }
      point.winProbBatting = Math.max(4, Math.min(98, Number(winProbBatting.toFixed(1))));
    }

    return point;
  });
}

const ZONE_LABELS: Record<string, string> = {
  fine_leg: 'Fine Leg',
  square_leg: 'Square Leg',
  mid_wicket: 'Mid-Wicket',
  long_on: 'Long-On',
  straight: 'Straight',
  long_off: 'Long-Off',
  extra_cover: 'Extra Cover',
  point: 'Point',
  third_man: 'Third Man',
};

export function computeMatchDNA(balls: BallEvent[], innings: number): MatchDNA {
  const inningsBalls = balls.filter((b) => b.innings === innings);
  const legalBalls = inningsBalls.filter((b) => b.legalBall);
  const totalCount = legalBalls.length || 1;

  const controlled = legalBalls.filter((b) => b.control).length;
  const boundaries = inningsBalls.filter((b) => b.runsOffBat === 4 || b.runsOffBat === 6).length;
  const boundaryRuns = inningsBalls
    .filter((b) => b.runsOffBat === 4 || b.runsOffBat === 6)
    .reduce((sum, b) => sum + b.runsOffBat, 0);
  const totalRuns = inningsBalls.reduce((sum, b) => sum + b.totalRuns, 0) || 1;
  const dots = legalBalls.filter((b) => b.totalRuns === 0).length;
  const rotated = legalBalls.filter((b) => b.runsOffBat === 1 || b.runsOffBat === 2 || b.runsOffBat === 3).length;

  const phases = [
    { label: 'Overs 1–10', min: 1, max: 10 },
    { label: 'Overs 11–20', min: 11, max: 20 },
    { label: 'Overs 21–35', min: 21, max: 35 },
    { label: 'Overs 36+', min: 36, max: 999 },
  ];

  const phaseRunRates = phases
    .map((p) => {
      const subset = inningsBalls.filter((b) => b.overNumber >= p.min && b.overNumber <= p.max);
      const pRuns = subset.reduce((s, b) => s + b.totalRuns, 0);
      const pLegal = subset.filter((b) => b.legalBall).length;
      const pWkts = subset.filter((b) => b.isWicket).length;
      return {
        phase: p.label,
        runRate: calculateRunRate(pRuns, pLegal),
        wickets: pWkts,
        balls: pLegal,
      };
    })
    .filter((p) => p.balls > 0);

  const shotZones = new Map<string, { runs: number; balls: number }>();
  const lengths = new Map<string, { balls: number; runs: number; wickets: number }>();
  const lines = new Map<string, { balls: number; runs: number; wickets: number }>();

  for (const b of inningsBalls) {
    if (b.shotZone !== 'none') {
      const z = shotZones.get(b.shotZone) || { runs: 0, balls: 0 };
      z.runs += b.runsOffBat;
      z.balls += 1;
      shotZones.set(b.shotZone, z);
    }

    const len = lengths.get(b.length) || { balls: 0, runs: 0, wickets: 0 };
    len.balls += 1;
    len.runs += b.totalRuns;
    if (b.isWicket) len.wickets += 1;
    lengths.set(b.length, len);

    const ln = lines.get(b.line) || { balls: 0, runs: 0, wickets: 0 };
    ln.balls += 1;
    ln.runs += b.totalRuns;
    if (b.isWicket) ln.wickets += 1;
    lines.set(b.line, ln);
  }

  const runRate = calculateRunRate(
    inningsBalls.reduce((s, b) => s + b.totalRuns, 0),
    legalBalls.length
  );

  const hasShotData = inningsBalls.some((b) => b.shotZone !== 'none');
  const hasPitchData = inningsBalls.some((b) => b.hasCoordinates === true || b.speedKph > 0);

  return {
    controlPct: Number(((controlled / totalCount) * 100).toFixed(1)),
    boundaryPct: Number(((boundaryRuns / totalRuns) * 100).toFixed(1)),
    dotBallPct: Number(((dots / totalCount) * 100).toFixed(1)),
    strikeRotationPct: Number(((rotated / totalCount) * 100).toFixed(1)),
    aggressionIndex: Math.min(100, Math.round(runRate * 16 + boundaries * 1.2)),
    disciplineIndex: Math.min(100, Math.round((dots / totalCount) * 65 + (controlled / totalCount) * 35)),
    phaseRunRates,
    hasShotData,
    hasPitchData,
    momentumExplanation:
      'Calculated deterministically from verified over-by-over deliveries: rolling swing weights runs above 3.2/over (+5.2/run), wickets (-22/wicket), and dot balls (-1.4/dot).',
    shotDistribution: Object.keys(ZONE_LABELS).map((zone) => {
      const stat = shotZones.get(zone) || { runs: 0, balls: 0 };
      return {
        zone,
        label: ZONE_LABELS[zone],
        runs: stat.runs,
        balls: stat.balls,
      };
    }),
    lengthDistribution: ['yorker', 'full', 'good', 'short', 'bouncer'].map((length) => ({
      length,
      ...(lengths.get(length) || { balls: 0, runs: 0, wickets: 0 }),
    })),
    lineDistribution: ['outside_off', 'off', 'middle', 'leg', 'outside_leg'].map((line) => ({
      line: line.replace('_', ' '),
      ...(lines.get(line) || { balls: 0, runs: 0, wickets: 0 }),
    })),
  };
}

const BUCKET_ORDER: PredictionBucket[] = ['0-5', '6-10', '11+'];

export function runsToPredictionBucket(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

// Deterministic bucket prediction scoring engine: 10 (exact), 3 (adjacent), 0 (non-adjacent).
export function scorePredictionOutcome(
  prediction: { bucket: PredictionBucket },
  overBalls: BallEvent[]
): {
  points: 0 | 3 | 10;
  actualRuns: number;
  actualBucket: PredictionBucket;
  hitType: 'exact' | 'adjacent' | 'miss';
  resultLabel: string;
} {
  const actualRuns = overBalls.reduce((sum, b) => sum + b.totalRuns, 0);
  const actualBucket = runsToPredictionBucket(actualRuns);
  const predIdx = BUCKET_ORDER.indexOf(prediction.bucket);
  const actualIdx = BUCKET_ORDER.indexOf(actualBucket);
  const distance = Math.abs(predIdx - actualIdx);

  if (distance === 0) {
    return {
      points: 10,
      actualRuns,
      actualBucket,
      hitType: 'exact',
      resultLabel: `Exact bucket (${actualBucket}, +10 pts): ${actualRuns} runs`,
    };
  }

  if (distance === 1) {
    return {
      points: 3,
      actualRuns,
      actualBucket,
      hitType: 'adjacent',
      resultLabel: `Adjacent bucket (${actualBucket}, +3 pts): ${actualRuns} runs`,
    };
  }

  return {
    points: 0,
    actualRuns,
    actualBucket,
    hitType: 'miss',
    resultLabel: `Missed bucket (${actualBucket}, 0 pts): ${actualRuns} runs`,
  };
}

// Isolated What If simulator — never mutates persisted match state.
export function runWhatIfSimulation(
  match: MatchRecord,
  currentInnings: InningsSummary,
  params: { oversToSimulate: number; tempo: 'defensive' | 'balanced' | 'aggressive'; extraWickets: number }
) {
  const tempoRate = params.tempo === 'defensive' ? 2.4 : params.tempo === 'balanced' ? 3.5 : 5.2;
  const wicketPenalty = params.extraWickets * 0.35;
  const projectedRunRate = Math.max(1.5, Number((tempoRate - wicketPenalty * 0.4).toFixed(2)));
  const addedRuns = Math.round(params.oversToSimulate * projectedRunRate);
  const projectedScore = currentInnings.runs + addedRuns;
  const projectedWickets = Math.min(10, currentInnings.wickets + params.extraWickets);
  const totalOversAfter = Number(((currentInnings.legalBalls + params.oversToSimulate * 6) / 6).toFixed(1));

  let projectedWinProb = 50;
  let scenarioOutcome = 'Balanced Test Match';
  if (match.target && match.target > 0) {
    const remaining = Math.max(0, match.target - projectedScore);
    const wicketsInHand = Math.max(0, 10 - projectedWickets);
    projectedWinProb =
      remaining <= 0
        ? 99
        : Math.max(4, Math.min(96, Math.round(52 + wicketsInHand * 7 - remaining * 0.35)));
    scenarioOutcome =
      remaining <= 0
        ? `${currentInnings.battingTeam} reaches the target of ${match.target}`
        : `${currentInnings.battingTeam} would still need ${remaining} runs with ${wicketsInHand} wickets in hand`;
  } else {
    const leadProjection = projectedScore - (match.inningsHistory[0]?.runs || 0);
    projectedWinProb = Math.max(12, Math.min(92, Math.round(50 + leadProjection * 0.22 - params.extraWickets * 6)));
    scenarioOutcome =
      leadProjection >= 0
        ? `${currentInnings.battingTeam} projects a lead of ${leadProjection} runs`
        : `${currentInnings.battingTeam} projects trailing by ${Math.abs(leadProjection)} runs`;
  }

  return {
    dataType: 'hypothetical_simulation' as const,
    disclaimer: 'Hypothetical projection calculated independently — actual match state is unchanged.',
    inputs: params,
    baseline: {
      runs: currentInnings.runs,
      wickets: currentInnings.wickets,
      overs: currentInnings.overs,
      runRate: currentInnings.runRate,
    },
    projected: {
      runs: projectedScore,
      wickets: projectedWickets,
      overs: totalOversAfter.toFixed(1),
      addedRuns,
      runRate: projectedRunRate,
      winProbBatting: projectedWinProb,
      scenarioOutcome,
    },
  };
}
