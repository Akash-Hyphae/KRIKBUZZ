import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createAdapter } from '@socket.io/redis-adapter';
import { Redis } from 'ioredis';
import jwt from 'jsonwebtoken';
import { Server as SocketIOServer } from 'socket.io';
import { io as ioClient } from 'socket.io-client';
import { createAppServer } from '../server.ts';
import { env } from '../server/config/env.ts';
import { db } from '../server/db/database.ts';
import { recordDelivery } from '../server/services/matchService.ts';
import { computeInningsSummary } from '../server/services/scoringEngine.ts';
import { simulator } from '../server/services/simulator.ts';
import type { BallEvent } from '../server/types/cricket.ts';

test('Audit: signup, login, wrong-password rejection, and strict JWT validation', async () => {
  const { httpServer, close } = await createAppServer({ skipVite: true });
  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const uniqueEmail = `audit-jwt-${Date.now()}@example.com`;
    const password = 'StrongPassword!99';

    // Signup explicitly attempts role escalation; server must force role = 'fan'
    const signupRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Audit Fan',
        email: uniqueEmail,
        password,
        role: 'admin',
      }),
    });
    assert.equal(signupRes.status, 201);
    const signupJson = (await signupRes.json()) as {
      token: string;
      user: { id: string; email: string; role: string };
    };
    assert.equal(signupJson.user.role, 'fan');
    assert.ok(signupJson.token);

    // Valid login succeeds
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: uniqueEmail, password }),
    });
    assert.equal(loginRes.status, 200);
    const loginJson = (await loginRes.json()) as { token: string; user: { role: string } };
    assert.ok(loginJson.token);
    assert.equal(loginJson.user.role, 'fan');

    // Wrong password rejected with 401
    const badPwRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: uniqueEmail, password: 'WrongPassword!11' }),
    });
    assert.equal(badPwRes.status, 401);

    // Missing Authorization header -> 401
    const missingRes = await fetch(`${baseUrl}/api/auth/me`);
    assert.equal(missingRes.status, 401);

    // Malformed token -> 401
    const malformedRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: 'Bearer not-a-real-jwt' },
    });
    assert.equal(malformedRes.status, 401);

    // Tampered signature -> 401
    const tamperedToken = jwt.sign(
      { sub: signupJson.user.id, email: uniqueEmail, name: 'Audit Fan', role: 'admin' },
      'wrong-secret-signing-key',
      { expiresIn: '1h' }
    );
    const tamperedRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${tamperedToken}` },
    });
    assert.equal(tamperedRes.status, 401);

    // Expired token -> 401
    const expiredToken = jwt.sign(
      { sub: signupJson.user.id, email: uniqueEmail, name: 'Audit Fan', role: 'fan' },
      env.jwtSecret,
      { expiresIn: -10 }
    );
    const expiredRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${expiredToken}` },
    });
    assert.equal(expiredRes.status, 401);

    // Valid token -> 200
    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${loginJson.token}` },
    });
    assert.equal(meRes.status, 200);
    const meJson = (await meRes.json()) as { user: { email: string; role: string } };
    assert.equal(meJson.user.email, uniqueEmail);
    assert.equal(meJson.user.role, 'fan');

    // Admin routes reject unauthenticated (401) and fan (403)
    for (const [method, endpoint, body] of [
      ['GET', '/api/admin/audit', undefined],
      ['GET', '/api/admin/reports', undefined],
      ['POST', '/api/matches/demo/simulate', { action: 'step' }],
    ] as const) {
      const anonRes = await fetch(`${baseUrl}${endpoint}`, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      assert.equal(anonRes.status, 401, `${method} ${endpoint} must return 401 without token`);

      const fanRes = await fetch(`${baseUrl}${endpoint}`, {
        method,
        headers: {
          Authorization: `Bearer ${loginJson.token}`,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      assert.equal(fanRes.status, 403, `${method} ${endpoint} must return 403 for fan role`);
    }
  } finally {
    simulator.stop();
    await close();
  }
});

test('Audit: legal-ball over calculation excludes wides & no-balls and counts byes/leg-byes/wickets', () => {
  const baseBall = (overrides: Partial<BallEvent>, seq: number): BallEvent => ({
    matchId: 'demo',
    seq,
    innings: 1,
    overNumber: 1,
    ballInOver: 1,
    legalBall: true,
    oversDisplay: '0.1',
    batter: 'Batter A',
    nonStriker: 'Batter B',
    bowler: 'Bowler X',
    battingTeam: 'Team Alpha',
    bowlingTeam: 'Team Beta',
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
    commentary: 'test ball',
    commentarySource: 'engine',
    timestamp: new Date().toISOString(),
    ...overrides,
  });

  // 6 legal deliveries + 1 wide + 1 no-ball (with 2 off bat) = exactly 1.0 over (6 legal balls)
  const balls: BallEvent[] = [
    baseBall({ runsOffBat: 1, totalRuns: 1, legalBall: true }, 1),
    baseBall({ extraType: 'wide', extras: 1, totalRuns: 1, legalBall: false }, 2),
    baseBall({ extraType: 'noball', extras: 1, runsOffBat: 2, totalRuns: 3, legalBall: false }, 3),
    baseBall({ extraType: 'bye', extras: 2, totalRuns: 2, legalBall: true }, 4),
    baseBall({ extraType: 'legbye', extras: 1, totalRuns: 1, legalBall: true }, 5),
    baseBall({ runsOffBat: 4, totalRuns: 4, legalBall: true }, 6),
    baseBall({ isWicket: true, wicketType: 'bowled', dismissedBatter: 'Batter A', legalBall: true }, 7),
    baseBall({ batter: 'Batter C', runsOffBat: 0, totalRuns: 0, legalBall: true }, 8),
  ];

  const summary = computeInningsSummary(balls, 1, 'Team Alpha', 'Team Beta');
  assert.equal(summary.legalBalls, 6);
  assert.equal(summary.overs, '1.0');
  assert.equal(summary.runs, 12); // 1 + 1 + 3 + 2 + 1 + 4 + 0 + 0
  assert.equal(summary.wickets, 1);
  assert.equal(summary.extrasBreakdown.wides, 1);
  assert.equal(summary.extrasBreakdown.noballs, 1);
  assert.equal(summary.extrasBreakdown.byes, 2);
  assert.equal(summary.extrasBreakdown.legbyes, 1);
  assert.equal(summary.extrasTotal, 5);
});

test('Audit: simulator runs continuously within <=3s cadence and produces ascending unique sequences', async () => {
  await db.connect();
  const startMatch = await db.getMatch('demo');
  assert.ok(startMatch);
  const startSeq = startMatch.latestSeq;

  simulator.setIntervalMs(800);
  simulator.start('demo');
  try {
    assert.ok(simulator.getStatus().intervalMs <= 3000);
    await new Promise((r) => setTimeout(r, 2700));
  } finally {
    simulator.stop();
  }

  const endMatch = await db.getMatch('demo');
  assert.ok(endMatch);
  assert.ok(
    endMatch.latestSeq >= startSeq + 2,
    `Expected at least 2 automatic deliveries, got ${endMatch.latestSeq - startSeq}`
  );

  const recentBalls = await db.getBallsSince('demo', startSeq, 100);
  for (let i = 1; i < recentBalls.length; i += 1) {
    assert.equal(recentBalls[i].seq, recentBalls[i - 1].seq + 1);
  }
});

test('Audit: recordDelivery is non-blocking with respect to async Gemini AI commentary', async () => {
  await db.connect();
  const startedAt = Date.now();
  const result = await recordDelivery('demo', {
    runsOffBat: 4,
    extraType: 'none',
    extras: 0,
    isWicket: false,
    line: 'off',
    length: 'full',
    shotZone: 'extra_cover',
    speedKph: 139,
    control: true,
  });
  const elapsedMs = Date.now() - startedAt;

  assert.ok(result.ball.seq > 0);
  assert.ok(result.ball.commentary.length > 0);
  assert.ok(
    elapsedMs < 1000,
    `recordDelivery blocked for ${elapsedMs}ms — commentary must execute asynchronously off the critical path`
  );
});

test('Audit: Redis Pub/Sub multi-instance Socket.IO broadcasting', async (t) => {
  if (!env.redisUrl) {
    t.skip(
      'REDIS_URL is not configured in this container — live 2-instance Redis Pub/Sub broadcast test requires a running Redis broker (e.g. via docker compose up --build).'
    );
    return;
  }

  const pubA = new Redis(env.redisUrl);
  const subA = pubA.duplicate();
  const pubB = new Redis(env.redisUrl);
  const subB = pubB.duplicate();

  const srvA = http.createServer();
  const srvB = http.createServer();
  const ioA = new SocketIOServer(srvA, { path: '/ws', adapter: createAdapter(pubA, subA) });
  const ioB = new SocketIOServer(srvB, { path: '/ws', adapter: createAdapter(pubB, subB) });

  ioA.on('connection', (sock) => sock.join('match:redis-audit'));
  ioB.on('connection', (sock) => sock.join('match:redis-audit'));

  await Promise.all([
    new Promise<void>((resolve) => srvA.listen(0, '127.0.0.1', resolve)),
    new Promise<void>((resolve) => srvB.listen(0, '127.0.0.1', resolve)),
  ]);
  const portB = (srvB.address() as AddressInfo).port;
  const clientOnB = ioClient(`http://127.0.0.1:${portB}`, {
    path: '/ws',
    transports: ['websocket'],
  });

  try {
    await new Promise<void>((resolve, reject) => {
      clientOnB.once('connect', resolve);
      clientOnB.once('connect_error', reject);
    });

    const received = new Promise<{ seq: number }>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for cross-instance event')), 3000);
      clientOnB.once('ball', (evt: { seq: number }) => {
        clearTimeout(timer);
        resolve(evt);
      });
    });

    ioA.to('match:redis-audit').emit('ball', { seq: 999999, source: 'redis-test' });
    const payload = await received;
    assert.equal(payload.seq, 999999);
  } finally {
    clientOnB.disconnect();
    ioA.close();
    ioB.close();
    await Promise.all([
      new Promise<void>((r) => srvA.close(() => r())),
      new Promise<void>((r) => srvB.close(() => r())),
    ]);
    await Promise.all([pubA.quit(), subA.quit(), pubB.quit(), subB.quit()]);
  }
});
