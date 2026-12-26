import assert from 'node:assert/strict';
import test from 'node:test';
import type { AddressInfo } from 'node:net';
import { io as ioClient } from 'socket.io-client';
import { createAppServer } from '../server.ts';
import { db } from '../server/db/database.ts';
import {
  checkChatRateLimit,
  moderateChatMessage,
  resetChatRateLimit,
} from '../server/services/moderation.ts';
import {
  computeInningsSummary,
  formatOvers,
  runWhatIfSimulation,
  scorePredictionOutcome,
} from '../server/services/scoringEngine.ts';
import type { BallEvent } from '../server/types/cricket.ts';

function makeBall(overrides: Partial<BallEvent> & { seq: number }): BallEvent {
  return {
    matchId: 'test',
    innings: 1,
    overNumber: 1,
    ballInOver: 1,
    legalBall: true,
    oversDisplay: '0.1',
    batter: 'Batter A',
    nonStriker: 'Batter B',
    bowler: 'Bowler X',
    battingTeam: 'England',
    bowlingTeam: 'Australia',
    runsOffBat: 0,
    extras: 0,
    extraType: 'none',
    totalRuns: 0,
    isWicket: false,
    line: 'off',
    length: 'good',
    shotZone: 'none',
    speedKph: 138,
    control: true,
    session: 'Morning',
    day: 1,
    scoreAfter: { runs: 0, wickets: 0, legalBalls: 1, overs: '0.1', runRate: 0 },
    commentary: 'Dot ball.',
    commentarySource: 'engine',
    timestamp: new Date().toISOString(),
    ...overrides,
  };
}

test('Deterministic scoring engine handles legal balls, wides, noballs, and wickets', () => {
  assert.equal(formatOvers(0), '0.0');
  assert.equal(formatOvers(5), '0.5');
  assert.equal(formatOvers(6), '1.0');
  assert.equal(formatOvers(101), '16.5');

  const balls: BallEvent[] = [
    makeBall({ seq: 1, runsOffBat: 4, totalRuns: 4 }),
    makeBall({ seq: 2, legalBall: false, extraType: 'wide', extras: 1, totalRuns: 1 }),
    makeBall({ seq: 3, legalBall: false, extraType: 'noball', extras: 1, runsOffBat: 1, totalRuns: 2 }),
    makeBall({ seq: 4, isWicket: true, wicketType: 'bowled', dismissedBatter: 'Batter A' }),
  ];

  const summary = computeInningsSummary(balls, 1, 'England', 'Australia');
  assert.equal(summary.runs, 7);
  assert.equal(summary.wickets, 1);
  assert.equal(summary.legalBalls, 2); // wide + noball excluded
  assert.equal(summary.overs, '0.2');
  assert.equal(summary.extrasBreakdown.wides, 1);
  assert.equal(summary.extrasBreakdown.noballs, 1);
});

test('Prediction bucket scoring awards 10 / 3 / 0 deterministically', () => {
  const lowOver: BallEvent[] = [
    makeBall({ seq: 1, runsOffBat: 4, totalRuns: 4 }),
    makeBall({ seq: 2, runsOffBat: 1, totalRuns: 1 }),
  ]; // 5 runs -> '0-5'
  assert.equal(scorePredictionOutcome({ bucket: '0-5' }, lowOver).points, 10);
  assert.equal(scorePredictionOutcome({ bucket: '6-10' }, lowOver).points, 3);
  assert.equal(scorePredictionOutcome({ bucket: '11+' }, lowOver).points, 0);

  const midOver: BallEvent[] = [
    makeBall({ seq: 1, runsOffBat: 4, totalRuns: 4 }),
    makeBall({ seq: 2, runsOffBat: 4, totalRuns: 4 }),
  ]; // 8 runs -> '6-10'
  assert.equal(scorePredictionOutcome({ bucket: '6-10' }, midOver).points, 10);
  assert.equal(scorePredictionOutcome({ bucket: '0-5' }, midOver).points, 3);
  assert.equal(scorePredictionOutcome({ bucket: '11+' }, midOver).points, 3);

  const bigOver: BallEvent[] = [
    makeBall({ seq: 1, runsOffBat: 6, totalRuns: 6 }),
    makeBall({ seq: 2, runsOffBat: 6, totalRuns: 6 }),
  ]; // 12 runs -> '11+'
  assert.equal(scorePredictionOutcome({ bucket: '11+' }, bigOver).points, 10);
  assert.equal(scorePredictionOutcome({ bucket: '6-10' }, bigOver).points, 3);
  assert.equal(scorePredictionOutcome({ bucket: '0-5' }, bigOver).points, 0);
});

test('Chat rate limiter allows exactly 5 messages per 10 seconds', () => {
  const uid = 'rate-test-user';
  resetChatRateLimit(uid);
  const t0 = 1_000_000;
  for (let i = 0; i < 5; i += 1) {
    assert.equal(checkChatRateLimit(uid, t0 + i * 200).allowed, true);
  }
  const blocked = checkChatRateLimit(uid, t0 + 1500);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterMs > 0);
  // After 10s window slides past first message
  assert.equal(checkChatRateLimit(uid, t0 + 10_001).allowed, true);
});

test('Chat moderation rejects abuse, threats, and spam links', () => {
  assert.equal(moderateChatMessage('Great spell from Cummins!').allowed, true);
  assert.equal(moderateChatMessage('You are an idiot').allowed, false);
  assert.equal(moderateChatMessage('Check out https://phish.example').allowed, false);
  assert.equal(moderateChatMessage('AAAAAAAAAAAAAAAAAAAAAA').allowed, false);
});

test('Concurrent sequence allocation produces strictly unique increasing sequence numbers', async () => {
  await db.connect();
  const matchId = `concurrent-seq-${Date.now()}`;
  const results = await Promise.all(
    Array.from({ length: 15 }, () => db.nextBallSequence(matchId))
  );
  const unique = new Set(results);
  assert.equal(unique.size, 15);
  const sorted = [...results].sort((a, b) => a - b);
  assert.deepEqual(sorted, Array.from({ length: 15 }, (_, i) => i + 1));
});

test('What If simulation never mutates baseline match summary', async () => {
  await db.connect();
  const match = (await db.getMatch('demo'))!;
  const balls = await db.getAllBalls('demo');
  const summary = computeInningsSummary(balls, match.currentInnings, 'England', 'Australia');
  const beforeRuns = summary.runs;

  const sim = runWhatIfSimulation(match, summary, {
    oversToSimulate: 20,
    tempo: 'aggressive',
    extraWickets: 3,
  });

  assert.equal(sim.dataType, 'hypothetical_simulation');
  assert.equal(summary.runs, beforeRuns);
  assert.ok(sim.projected.runs > beforeRuns);
});

test('End-to-end API contract, RBAC, prediction locks, chat limits, moderation, and ordered Socket.IO replay', async () => {
  const { httpServer, close } = await createAppServer({ skipVite: true });
  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Health check
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.status, 'ok');
    assert.ok(Array.isArray(health.models));
    for (const modelName of [
      'User',
      'Match',
      'Innings',
      'Ball',
      'Prediction',
      'ChatMessage',
      'Player',
      'Commentary',
      'FanReaction',
      'Notification',
    ]) {
      assert.ok(health.models.includes(modelName), `Missing model ${modelName} in health response`);
    }

    // 2. Matches & ordered balls (since + pagination)
    const matchesRes = await fetch(`${baseUrl}/api/matches`);
    assert.equal(matchesRes.status, 200);
    const { matches } = await matchesRes.json();
    assert.ok(matches.some((m: { id: string }) => m.id === 'demo'));

    const ballsRes = await fetch(`${baseUrl}/api/matches/demo/balls?since=0`);
    assert.equal(ballsRes.status, 200);
    const ballsData = await ballsRes.json();
    assert.ok(ballsData.balls.length > 0);
    for (let i = 1; i < ballsData.balls.length; i += 1) {
      assert.ok(ballsData.balls[i].seq > ballsData.balls[i - 1].seq);
    }

    const pagedBallsRes = await fetch(`${baseUrl}/api/matches/demo/balls?page=1&limit=10&order=asc`);
    assert.equal(pagedBallsRes.status, 200);
    const pagedBalls = await pagedBallsRes.json();
    assert.equal(pagedBalls.success, true);
    assert.equal(pagedBalls.balls.length, 10);
    assert.equal(pagedBalls.pagination.page, 1);
    assert.equal(pagedBalls.pagination.limit, 10);
    assert.ok(pagedBalls.pagination.total >= 10);

    // 2b. Innings, Players, Commentary, Notifications, and FanReaction pulse persistence
    const inningsRes = await fetch(`${baseUrl}/api/matches/demo/innings`);
    assert.equal(inningsRes.status, 200);
    const inningsBody = await inningsRes.json();
    assert.ok(inningsBody.innings.length >= 1);

    const playersRes = await fetch(`${baseUrl}/api/matches/demo/players`);
    assert.equal(playersRes.status, 200);
    const playersBody = await playersRes.json();
    assert.ok(playersBody.players.length >= 11);

    const engPlayersRes = await fetch(`${baseUrl}/api/players?teamCode=ENG`);
    assert.equal(engPlayersRes.status, 200);
    const engPlayersBody = await engPlayersRes.json();
    assert.ok(engPlayersBody.players.length > 0);
    assert.ok(engPlayersBody.players.every((p: { teamCode: string }) => p.teamCode === 'ENG'));

    const commentaryRes = await fetch(`${baseUrl}/api/matches/demo/commentary?page=1&limit=10`);
    assert.equal(commentaryRes.status, 200);
    const commentaryBody = await commentaryRes.json();
    assert.equal(commentaryBody.success, true);
    assert.ok(commentaryBody.commentary.length > 0);
    assert.equal(commentaryBody.pagination.limit, 10);

    const notificationsRes = await fetch(`${baseUrl}/api/matches/demo/notifications?page=1&limit=10`);
    assert.equal(notificationsRes.status, 200);
    const notificationsBody = await notificationsRes.json();
    assert.equal(notificationsBody.success, true);
    assert.ok(Array.isArray(notificationsBody.notifications));
    assert.equal(notificationsBody.pagination.page, 1);

    const pulseRes = await fetch(`${baseUrl}/api/matches/demo/pulse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'cheer', key: 'applause' }),
    });
    assert.equal(pulseRes.status, 201);
    const pulseBody = await pulseRes.json();
    assert.equal(pulseBody.success, true);
    assert.ok(pulseBody.reaction);

    // 2c. Validation errors & consistent 404 envelopes
    const badSignup = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'X', email: 'not-an-email', password: 'short' }),
    });
    assert.equal(badSignup.status, 400);
    const badSignupBody = await badSignup.json();
    assert.equal(badSignupBody.success, false);
    assert.equal(badSignupBody.code, 'VALIDATION_ERROR');
    assert.equal(badSignupBody.status, 400);

    const invalidMatchId = await fetch(`${baseUrl}/api/matches/bad%20id!!`);
    assert.equal(invalidMatchId.status, 400);
    const invalidMatchIdBody = await invalidMatchId.json();
    assert.equal(invalidMatchIdBody.code, 'VALIDATION_ERROR');

    const missingMatch = await fetch(`${baseUrl}/api/matches/nonexistent-match-999`);
    assert.equal(missingMatch.status, 404);
    const missingMatchBody = await missingMatch.json();
    assert.equal(missingMatchBody.code, 'MATCH_NOT_FOUND');

    const missingRoute = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(missingRoute.status, 404);
    const missingRouteBody = await missingRoute.json();
    assert.equal(missingRouteBody.code, 'NOT_FOUND');

    // 3. Signup forces role='fan' even if client attempts role='admin'
    const email = `qa-${Date.now()}@example.test`;
    const signupRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'QA Fan',
        email,
        password: 'password123',
        role: 'admin',
      }),
    });
    assert.equal(signupRes.status, 201);
    const signupBody = await signupRes.json();
    assert.equal(signupBody.user.role, 'fan');
    const fanToken = signupBody.token as string;

    // 4. Admin route protection (401 without token, 403 as fan)
    const simNoAuth = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'step' }),
    });
    assert.equal(simNoAuth.status, 401);

    const simAsFan = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fanToken}`,
      },
      body: JSON.stringify({ action: 'step' }),
    });
    assert.equal(simAsFan.status, 403);

    // 5. Prediction lock, duplicate prevention, and atomic no-duplicate scoring
    const matchRes = await fetch(`${baseUrl}/api/matches/demo`);
    const snap = await matchRes.json();
    const lockedOver = Math.max(1, snap.match.currentOverNumber - 1);
    const lockedPred = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fanToken}`,
      },
      body: JSON.stringify({
        innings: snap.match.currentInnings,
        overNumber: lockedOver,
        bucket: '6-10',
      }),
    });
    assert.equal(lockedPred.status, 409);

    const futureOver = snap.match.currentOverNumber + 2;
    const okPred = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fanToken}`,
      },
      body: JSON.stringify({
        innings: snap.match.currentInnings,
        overNumber: futureOver,
        bucket: '11+',
      }),
    });
    assert.equal(okPred.status, 201);
    const okPredBody = await okPred.json();
    assert.equal(okPredBody.prediction.bucket, '11+');
    assert.equal(okPredBody.prediction.innings, snap.match.currentInnings);

    const dupPred = await fetch(`${baseUrl}/api/matches/demo/predictions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fanToken}`,
      },
      body: JSON.stringify({
        innings: snap.match.currentInnings,
        overNumber: futureOver,
        bucket: '0-5',
      }),
    });
    assert.equal(dupPred.status, 409);

    // Verify atomic scoring only settles a prediction ONCE under concurrent attempts
    const scoreAttempts = await Promise.all([
      db.scorePredictionAtomically(okPredBody.prediction.id, {
        pointsAwarded: 10,
        actualRuns: 12,
        actualBucket: '11+',
        hitType: 'exact',
        resultLabel: 'Exact bucket (11+, +10 pts): 12 runs',
        scoredAt: new Date().toISOString(),
      }),
      db.scorePredictionAtomically(okPredBody.prediction.id, {
        pointsAwarded: 10,
        actualRuns: 12,
        actualBucket: '11+',
        hitType: 'exact',
        resultLabel: 'Exact bucket (11+, +10 pts): 12 runs',
        scoredAt: new Date().toISOString(),
      }),
    ]);
    assert.equal(scoreAttempts.filter(Boolean).length, 1);

    // 6. Chat moderation returns HTTP 422
    const badChat = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fanToken}`,
      },
      body: JSON.stringify({ text: 'You are an idiot loser trash' }),
    });
    assert.equal(badChat.status, 422);

    // 7. Chat sanitization + rate limit returns HTTP 429 on 6th message within 10s
    resetChatRateLimit(signupBody.user.id);
    let firstMsgId = '';
    for (let i = 0; i < 5; i += 1) {
      const r = await fetch(`${baseUrl}/api/matches/demo/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${fanToken}`,
        },
        body: JSON.stringify({
          text: i === 0 ? '<b>Clean</b> cricket comment 1' : `Clean cricket comment ${i + 1}`,
        }),
      });
      assert.equal(r.status, 201);
      if (i === 0) {
        const msgJson = await r.json();
        assert.equal(msgJson.message.text, 'Clean cricket comment 1'); // HTML stripped
        firstMsgId = msgJson.message.id;
      }
    }
    const overLimit = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fanToken}`,
      },
      body: JSON.stringify({ text: 'Sixth message should throttle' }),
    });
    assert.equal(overLimit.status, 429);

    // 7a. Second fan can report and personally mute the first fan (fan cannot apply admin mute)
    const fan2Res = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'QA Fan Two',
        email: `qa2-${Date.now()}@example.test`,
        password: 'password123',
      }),
    });
    assert.equal(fan2Res.status, 201);
    const fan2 = await fan2Res.json();

    const reportRes = await fetch(`${baseUrl}/api/matches/demo/chat/${firstMsgId}/report`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fan2.token}`,
      },
      body: JSON.stringify({ reason: 'spam' }),
    });
    assert.equal(reportRes.status, 201);

    const dupReportRes = await fetch(`${baseUrl}/api/matches/demo/chat/${firstMsgId}/report`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fan2.token}`,
      },
      body: JSON.stringify({ reason: 'spam' }),
    });
    assert.equal(dupReportRes.status, 409);

    const forbiddenAdminMute = await fetch(`${baseUrl}/api/matches/demo/chat/mute`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fan2.token}`,
      },
      body: JSON.stringify({
        targetUserId: signupBody.user.id,
        targetUserName: signupBody.user.name,
        scope: 'admin',
      }),
    });
    assert.equal(forbiddenAdminMute.status, 403);

    const personalMuteRes = await fetch(`${baseUrl}/api/matches/demo/chat/mute`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fan2.token}`,
      },
      body: JSON.stringify({
        targetUserId: signupBody.user.id,
        targetUserName: signupBody.user.name,
        scope: 'personal',
      }),
    });
    assert.equal(personalMuteRes.status, 201);

    const myMutesRes = await fetch(`${baseUrl}/api/matches/demo/chat/mutes`, {
      headers: { Authorization: `Bearer ${fan2.token}` },
    });
    const myMutesBody = await myMutesRes.json();
    assert.ok(myMutesBody.mutes.some((m: { mutedUserId: string }) => m.mutedUserId === signupBody.user.id));

    const unmuteRes = await fetch(
      `${baseUrl}/api/matches/demo/chat/mute/${signupBody.user.id}?scope=personal`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${fan2.token}` },
      }
    );
    assert.equal(unmuteRes.status, 200);

    // 7b. Paginated chat history
    const pagedChatRes = await fetch(`${baseUrl}/api/matches/demo/chat?page=1&limit=2`);
    assert.equal(pagedChatRes.status, 200);
    const pagedChat = await pagedChatRes.json();
    assert.equal(pagedChat.success, true);
    assert.equal(pagedChat.messages.length, 2);
    assert.equal(pagedChat.pagination.page, 1);
    assert.equal(pagedChat.pagination.limit, 2);
    assert.ok(pagedChat.pagination.total >= 5);

    // 8. Ordered Socket.IO reconnect replay (/ws?matchId=demo&since=65)
    const since = Math.max(0, snap.match.latestSeq - 6);
    const replayedSeqs: number[] = [];
    await new Promise<void>((resolve, reject) => {
      const client = ioClient(baseUrl, {
        path: '/ws',
        query: { matchId: 'demo', since: String(since) },
        transports: ['websocket'],
      });
      const timeout = setTimeout(() => {
        client.disconnect();
        reject(new Error('Replay timeout'));
      }, 5000);

      client.on('ball', (b: BallEvent) => {
        replayedSeqs.push(b.seq);
      });
      client.on('replay:complete', () => {
        clearTimeout(timeout);
        client.disconnect();
        resolve();
      });
      client.on('connect_error', (err) => {
        clearTimeout(timeout);
        client.disconnect();
        reject(err);
      });
    });

    assert.ok(replayedSeqs.length > 0);
    for (let i = 0; i < replayedSeqs.length; i += 1) {
      assert.ok(replayedSeqs[i] > since);
      if (i > 0) assert.ok(replayedSeqs[i] > replayedSeqs[i - 1]);
    }
  } finally {
    await close();
  }
});
