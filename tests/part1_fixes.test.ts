import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createAppServer } from '../server.ts';
import { db } from '../server/db/database.ts';
import { mapRawMatchToRecord } from '../server/services/cricketApiProvider.ts';
import { buildMatchSnapshot, recordDelivery } from '../server/services/matchService.ts';
import {
  calculateRunRate,
  calculateStrikeRate,
  computeInningsSummary,
  computeTestMatchLeadTrail,
  formatDismissal,
  formatOvers,
} from '../server/services/scoringEngine.ts';
import { simulator } from '../server/services/simulator.ts';
import type { BallEvent, InningsSummary } from '../server/types/cricket.ts';

function makeBall(overrides: Partial<BallEvent> & { seq: number }): BallEvent {
  return {
    matchId: 'scoring-unit',
    innings: 1,
    overNumber: 1,
    ballInOver: 1,
    oversDisplay: '0.1',
    day: 1,
    session: 'Morning',
    batter: 'Batter A',
    nonStriker: 'Batter B',
    bowler: 'Bowler X',
    battingTeam: 'Team One',
    bowlingTeam: 'Team Two',
    runsOffBat: 0,
    extras: 0,
    extraType: 'none',
    totalRuns: 0,
    legalBall: true,
    isWicket: false,
    shotZone: 'none',
    length: 'good',
    line: 'off',
    speedKph: 138,
    control: true,
    scoreAfter: {
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      overs: '0.0',
      runRate: 0,
    },
    commentary: 'Dot ball.',
    commentarySource: 'engine',
    timestamp: new Date().toISOString(),
    ...overrides,
  };
}

test('Part 1 — Cricket scoring engine: laws, overs (47 -> 7.5), RR, SR, economy, extras, wickets, Test lead/trail', () => {
  assert.equal(formatOvers(0), '0.0');
  assert.equal(formatOvers(6), '1.0');
  assert.equal(formatOvers(47), '7.5');
  assert.equal(calculateRunRate(47, 47), 6);
  assert.equal(calculateRunRate(18, 12), 9);
  assert.equal(calculateRunRate(10, 0), 0);
  assert.equal(calculateStrikeRate(30, 20), 150);

  // Verify dots, 1s, 4s, 6s, wide, no-ball, bye, leg-bye, wide stumped, no-ball run-out, caught
  const balls: BallEvent[] = [
    makeBall({ seq: 1, overNumber: 1, ballInOver: 1, runsOffBat: 0, totalRuns: 0, legalBall: true }),
    makeBall({ seq: 2, overNumber: 1, ballInOver: 2, runsOffBat: 1, totalRuns: 1, legalBall: true }),
    makeBall({
      seq: 3,
      overNumber: 1,
      ballInOver: 2,
      batter: 'Batter B',
      nonStriker: 'Batter A',
      extraType: 'wide',
      extras: 1,
      totalRuns: 1,
      legalBall: false,
    }),
    makeBall({
      seq: 4,
      overNumber: 1,
      ballInOver: 2,
      batter: 'Batter B',
      nonStriker: 'Batter A',
      extraType: 'noball',
      extras: 1,
      runsOffBat: 4,
      totalRuns: 5,
      legalBall: false,
    }),
    makeBall({
      seq: 5,
      overNumber: 1,
      ballInOver: 3,
      batter: 'Batter B',
      nonStriker: 'Batter A',
      extraType: 'bye',
      extras: 2,
      totalRuns: 2,
      legalBall: true,
    }),
    makeBall({
      seq: 6,
      overNumber: 1,
      ballInOver: 4,
      batter: 'Batter B',
      nonStriker: 'Batter A',
      extraType: 'legbye',
      extras: 1,
      totalRuns: 1,
      legalBall: true,
    }),
    makeBall({
      seq: 7,
      overNumber: 1,
      ballInOver: 5,
      batter: 'Batter A',
      nonStriker: 'Batter B',
      runsOffBat: 6,
      totalRuns: 6,
      legalBall: true,
    }),
    makeBall({
      seq: 8,
      overNumber: 1,
      ballInOver: 5,
      batter: 'Batter A',
      nonStriker: 'Batter B',
      extraType: 'wide',
      extras: 1,
      totalRuns: 1,
      legalBall: false,
      isWicket: true,
      wicketType: 'stumped',
      fielder: 'Alex Carey',
      dismissedBatter: 'Batter A',
    }),
    makeBall({
      seq: 9,
      overNumber: 1,
      ballInOver: 6,
      batter: 'Batter C',
      nonStriker: 'Batter B',
      extraType: 'none',
      totalRuns: 0,
      legalBall: true,
      isWicket: true,
      wicketType: 'runout',
      fielder: 'Ravindra Jadeja',
      dismissedBatter: 'Batter B',
    }),
  ];

  const summary = computeInningsSummary(balls, 1, 'Team One', 'Team Two', ['Batter A', 'Batter B']);
  assert.equal(summary.runs, 17);
  assert.equal(summary.legalBalls, 6);
  assert.equal(summary.overs, '1.0');
  assert.equal(summary.runRate, 17);
  assert.equal(summary.wickets, 2);
  assert.equal(summary.extrasTotal, 6);
  assert.deepEqual(summary.extrasBreakdown, { wides: 2, noballs: 1, byes: 2, legbyes: 1 });

  const batterA = summary.batting.find((b) => b.name === 'Batter A')!;
  const batterB = summary.batting.find((b) => b.name === 'Batter B')!;
  assert.equal(batterA.runs, 7); // 1 + 6
  assert.equal(batterA.balls, 3); // dot + single + six (wide stumped is not a ball faced)
  assert.equal(batterA.isOut, true);
  assert.equal(batterA.dismissalText, 'st Carey b X');
  assert.equal(batterB.runs, 4); // off no-ball
  assert.equal(batterB.balls, 3); // no-ball + bye + leg-bye (wide ignored)
  assert.equal(batterB.fours, 1);
  assert.equal(batterB.isOut, true);
  assert.equal(batterB.dismissalText, 'run out (Jadeja)');

  const bowlerX = summary.bowling[0];
  assert.equal(bowlerX.legalBalls, 6);
  assert.equal(bowlerX.overs, '1.0');
  // Byes (2) and leg-byes (1) are NOT charged to the bowler: 17 - 3 = 14
  assert.equal(bowlerX.runs, 14);
  assert.equal(bowlerX.economy, 14);
  // Stumped counts as bowler wicket; run-out does NOT
  assert.equal(bowlerX.wickets, 1);
  // Legal balls with 0 bowler runs: seq 1 (dot), seq 5 (bye), seq 6 (legbye), seq 9 (runout 0r)
  assert.equal(bowlerX.dots, 4);

  // Dismissal formatting for caught
  assert.equal(
    formatDismissal(makeBall({ seq: 10, isWicket: true, wicketType: 'caught', fielder: 'Joe Root', bowler: 'Pat Cummins' })),
    'c Root b Cummins'
  );

  // Verify Test match lead / trail / level / target remaining / target chased
  const inn1: InningsSummary = { ...summary, innings: 1, battingTeam: 'IND', bowlingTeam: 'AUS', runs: 300, completed: true };
  assert.equal(computeTestMatchLeadTrail([], inn1).status, 'lead');
  assert.match(computeTestMatchLeadTrail([], inn1).label, /batting first/i);

  const inn2Trail: InningsSummary = { ...summary, innings: 2, battingTeam: 'AUS', bowlingTeam: 'IND', runs: 220 };
  const trailRes = computeTestMatchLeadTrail([inn1], inn2Trail);
  assert.equal(trailRes.status, 'trail');
  assert.equal(trailRes.diff, -80);
  assert.equal(trailRes.label, 'AUS trail by 80 runs');

  const inn2Level: InningsSummary = { ...summary, innings: 2, battingTeam: 'AUS', bowlingTeam: 'IND', runs: 300 };
  assert.equal(computeTestMatchLeadTrail([inn1], inn2Level).status, 'level');

  const inn2Lead: InningsSummary = { ...summary, innings: 2, battingTeam: 'AUS', bowlingTeam: 'IND', runs: 345 };
  assert.equal(computeTestMatchLeadTrail([inn1], inn2Lead).diff, 45);
  assert.equal(computeTestMatchLeadTrail([inn1], inn2Lead).status, 'lead');

  const inn3: InningsSummary = { ...summary, innings: 3, battingTeam: 'IND', bowlingTeam: 'AUS', runs: 200, completed: true };
  const inn4Remain: InningsSummary = { ...summary, innings: 4, battingTeam: 'AUS', bowlingTeam: 'IND', runs: 100 };
  const targetRemain = computeTestMatchLeadTrail([inn1, inn2Trail, inn3], inn4Remain, 281);
  assert.equal(targetRemain.status, 'target_remaining');
  assert.equal(targetRemain.runsNeeded, 181);

  const inn4Chased: InningsSummary = { ...summary, innings: 4, battingTeam: 'AUS', bowlingTeam: 'IND', runs: 281 };
  const targetChased = computeTestMatchLeadTrail([inn1, inn2Trail, inn3], inn4Chased, 281);
  assert.equal(targetChased.status, 'target_chased');
  assert.equal(targetChased.runsNeeded, 0);
});

test('Part 1 — Prediction contract, simulate contract, security checks, and continuous cycle rollover', async () => {
  const { httpServer, close } = await createAppServer({ skipVite: true });
  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // --- Security: CORS strict hostname validation ---
    const badCors = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://evil-localhost.com' },
    });
    assert.equal(badCors.headers.get('access-control-allow-origin'), null);

    const goodCors = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'http://localhost:3000' },
    });
    assert.equal(goodCors.headers.get('access-control-allow-origin'), 'http://localhost:3000');

    // --- Security: NoSQL operator injection rejection ---
    const nosqlBody = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: { $gt: '' }, password: 'x' }),
    });
    assert.equal(nosqlBody.status, 400);
    const nosqlQuery = await fetch(`${baseUrl}/api/matches?filter[$ne]=1`);
    assert.equal(nosqlQuery.status, 400);

    // --- Security: Concurrent first-run admin setup race protection + lock ---
    const [adminA, adminB] = await Promise.all([
      fetch(`${baseUrl}/api/auth/setup-admin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Admin A', email: 'admin-a@example.com', password: 'AdminPassword!123' }),
      }),
      fetch(`${baseUrl}/api/auth/setup-admin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Admin B', email: 'admin-b@example.com', password: 'AdminPassword!456' }),
      }),
    ]);
    const adminStatuses = [adminA.status, adminB.status].sort();
    assert.deepEqual(adminStatuses, [201, 409]);
    const adminToken =
      adminA.status === 201
        ? ((await adminA.json()) as { token: string }).token
        : ((await adminB.json()) as { token: string }).token;

    const blockedSetup = await fetch(`${baseUrl}/api/auth/setup-admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Admin C', email: 'admin-c@example.com', password: 'AdminPassword!789' }),
    });
    assert.equal(blockedSetup.status, 409);

    // --- Security: Fan signup cannot escalate role, uses bcrypt, hides passwordHash ---
    const fanEmail = `part1-fan-${Date.now()}@example.com`;
    const signupRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Part1 Fan',
        email: fanEmail,
        password: 'FanPassword!123',
        role: 'admin',
      }),
    });
    assert.equal(signupRes.status, 201);
    const signupJson = (await signupRes.json()) as {
      token: string;
      user: { id: string; role: string; passwordHash?: string };
    };
    assert.equal(signupJson.user.role, 'fan');
    assert.equal(signupJson.user.passwordHash, undefined);
    const fanToken = signupJson.token;

    const storedFan = await db.findUserByEmail(fanEmail);
    assert.ok(storedFan && /^\$2[aby]\$/.test(storedFan.passwordHash));

    // --- Security: JWT alg=none forged token rejected ---
    const b64 = (obj: unknown) => Buffer.from(JSON.stringify(obj)).toString('base64url');
    const noneToken = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: storedFan!.id, email: fanEmail, name: 'Part1 Fan', role: 'admin' })}.`;
    const forgedRes = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${noneToken}` },
    });
    assert.equal(forgedRes.status, 401);

    // --- Simulate endpoint contract ---
    const unauthSim = await fetch(`${baseUrl}/api/matches/demo/simulate`, { method: 'POST' });
    assert.equal(unauthSim.status, 401);

    const fanSim = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
    });
    assert.equal(fanSim.status, 403);

    const unknownSim = await fetch(`${baseUrl}/api/matches/nonexistent-match-xyz/simulate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(unknownSim.status, 404);

    // Real match protection
    const realRecord = mapRawMatchToRecord(
      {
        id: 'part1-real-guard-001',
        name: 'IND vs ENG, 2nd Test',
        matchType: 'test',
        status: 'IND 150/3 (40.0)',
        venue: 'Lord\'s',
        teams: ['IND', 'ENG'],
        matchStarted: true,
        matchEnded: false,
        bbbEnabled: false,
      },
      new Date().toISOString()
    );
    await db.saveMatch(realRecord);

    const realSim = await fetch(`${baseUrl}/api/matches/${realRecord.id}/simulate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(realSim.status, 409);

    // Empty body (no Content-Type) & {} body both default to generating 1 delivery
    const beforeSnap = await buildMatchSnapshot('demo');
    assert.ok(beforeSnap);
    const seq0 = beforeSnap.match.latestSeq;

    const noBodySim = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(noBodySim.status, 200);
    const noBodyJson = (await noBodySim.json()) as { ok: boolean; result: { ball: BallEvent } };
    assert.equal(noBodyJson.ok, true);
    assert.equal(noBodyJson.result.ball.seq, seq0 + 1);

    const emptyObjSim = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({}),
    });
    assert.equal(emptyObjSim.status, 200);
    const emptyObjJson = (await emptyObjSim.json()) as { ok: boolean; result: { ball: BallEvent } };
    assert.equal(emptyObjJson.ok, true);
    assert.equal(emptyObjJson.result.ball.seq, seq0 + 2);

    // Concurrent manual + simulator steps preserve strict unique monotonic seq
    const concurrentResults = await Promise.all([
      simulator.step('demo'),
      simulator.step('demo'),
      simulator.step('demo'),
      recordDelivery('demo', { runsOffBat: 1, extras: 0, extraType: 'none', isWicket: false }),
    ]);
    const concSeqs = concurrentResults
      .map((r) => r?.ball.seq)
      .filter((s): s is number => typeof s === 'number')
      .sort((a, b) => a - b);
    assert.equal(concSeqs.length, 4);
    assert.equal(new Set(concSeqs).size, 4);
    assert.deepEqual(concSeqs, [seq0 + 3, seq0 + 4, seq0 + 5, seq0 + 6]);

    // --- Cricket rule enforcement via recordDelivery: wide allows stumped/runout, no-ball only runout ---
    const wideStumped = await recordDelivery('demo', {
      extraType: 'wide',
      extras: 1,
      runsOffBat: 0,
      isWicket: true,
      wicketType: 'stumped',
    });
    assert.equal(wideStumped.ball.extraType, 'wide');
    assert.equal(wideStumped.ball.isWicket, true);
    assert.equal(wideStumped.ball.wicketType, 'stumped');
    assert.ok(wideStumped.ball.fielder && wideStumped.ball.fielder.length > 0);

    const noBallBowled = await recordDelivery('demo', {
      extraType: 'noball',
      extras: 1,
      runsOffBat: 0,
      isWicket: true,
      wicketType: 'bowled',
    });
    assert.equal(noBallBowled.ball.extraType, 'noball');
    assert.equal(noBallBowled.ball.isWicket, false);

    // --- Prediction API contract ---
    const snapForPred = await buildMatchSnapshot('demo');
    assert.ok(snapForPred);
    const activeInnings = snapForPred.match.currentInnings;
    const futureOver = snapForPred.match.currentOverNumber + 2;
    const futureOverCompat = snapForPred.match.currentOverNumber + 3;

    // 1. Missing over -> 400
    const missingOver = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ innings: activeInnings, bucket: '6-10' }),
    });
    assert.equal(missingOver.status, 400);

    // 2. Conflicting over & overNumber -> 400
    const conflictOver = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ innings: activeInnings, over: futureOver, overNumber: futureOver + 1, bucket: '6-10' }),
    });
    assert.equal(conflictOver.status, 400);

    // 3. Invalid values (float, 0, >450, invalid bucket) -> 400
    for (const badBody of [
      { innings: activeInnings, over: 2.5, bucket: '6-10' },
      { innings: activeInnings, over: 0, bucket: '6-10' },
      { innings: activeInnings, over: 451, bucket: '6-10' },
      { innings: activeInnings, over: futureOver, bucket: '15+' },
    ]) {
      const r = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanToken}` },
        body: JSON.stringify(badBody),
      });
      assert.equal(r.status, 400, `Expected 400 for ${JSON.stringify(badBody)}`);
    }

    // 4. Official `over` field -> 201
    const officialPred = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ innings: activeInnings, over: futureOver, bucket: '6-10' }),
    });
    assert.equal(officialPred.status, 201);

    // 5. Duplicate prediction for same innings+over -> 409
    const dupPred = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ innings: activeInnings, over: futureOver, bucket: '0-5' }),
    });
    assert.equal(dupPred.status, 409);

    // 6. Backward-compatible `overNumber` -> 201
    const compatPred = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ innings: activeInnings, overNumber: futureOverCompat, bucket: '11+' }),
    });
    assert.equal(compatPred.status, 201);

    // 7. Locked past/current over -> 409
    const lockedOver = Math.max(1, snapForPred.match.currentOverNumber);
    const lockedPred = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ innings: activeInnings, over: lockedOver, bucket: '0-5' }),
    });
    assert.equal(lockedPred.status, 409);

    // 8. Real match predictions disabled -> 409
    const realPred = await fetch(`${baseUrl}/api/matches/${realRecord.id}/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' }),
    });
    assert.equal(realPred.status, 409);

    // --- Chat XSS sanitization ---
    const chatRes = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ text: 'Great shot! <script>alert(1)</script> What a cover drive.' }),
    });
    assert.equal(chatRes.status, 201);
    const chatJson = (await chatRes.json()) as { message: { text: string } };
    assert.equal(chatJson.message.text.includes('<script>'), false);
    assert.equal(chatJson.message.text.includes('</script>'), false);

    // --- Cycle rollover separates predictions and NEVER resets seq ---
    const seqBeforeReset = (await db.getMatch('demo'))!.latestSeq;
    const cycleBefore = (await db.getMatch('demo'))!.simulationCycle || 1;
    await simulator.reset('demo');
    const demoAfterReset = await db.getMatch('demo');
    assert.ok(demoAfterReset);
    assert.equal(demoAfterReset.simulationCycle, cycleBefore + 1);
    assert.ok(demoAfterReset.latestSeq >= seqBeforeReset, 'latestSeq must never decrease on reset/rollover');

    const postResetBall = await recordDelivery('demo', { runsOffBat: 4, extras: 0, extraType: 'none', isWicket: false });
    assert.ok(postResetBall.ball.seq > seqBeforeReset, 'seq must strictly continue above previous cycle');

    // Can predict the same (innings: 1, over: 2) in the new simulation cycle without 409 conflict
    const cycle2Pred = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ innings: 1, over: 2, bucket: '6-10' }),
    });
    assert.equal(cycle2Pred.status, 201);
  } finally {
    await close();
  }
});
