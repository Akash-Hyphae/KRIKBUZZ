import assert from 'node:assert/strict';
import test from 'node:test';
import type { AddressInfo } from 'node:net';
import { io as ioClient, type Socket } from 'socket.io-client';
import { createAppServer } from '../server.ts';
import { db } from '../server/db/database.ts';
import { recordDelivery } from '../server/services/matchService.ts';
import { simulator } from '../server/services/simulator.ts';
import { getRealtimeMetrics } from '../server/services/socket.ts';
import type { BallEvent } from '../server/types/cricket.ts';

type TaggedBall = BallEvent & { source?: 'replay' | 'live' };

interface ClientTracker {
  socket: Socket;
  events: TaggedBall[];
  seqs: number[];
  seen: Set<number>;
  duplicates: number[];
  replayDone: Promise<void>;
}

function connectClient(baseUrl: string, matchId: string, since: number): ClientTracker {
  const socket = ioClient(baseUrl, {
    path: '/ws',
    query: { matchId, since: String(since) },
    transports: ['websocket'],
    reconnection: false,
    forceNew: true,
  });

  const events: TaggedBall[] = [];
  const seqs: number[] = [];
  const seen = new Set<number>();
  const duplicates: number[] = [];

  const replayDone = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Client replay timed out (since=${since})`));
    }, 10_000);

    socket.on('ball', (ball: TaggedBall) => {
      events.push(ball);
      if (seen.has(ball.seq)) {
        duplicates.push(ball.seq);
      } else {
        seen.add(ball.seq);
      }
      seqs.push(ball.seq);
    });

    socket.on('replay:complete', () => {
      clearTimeout(timer);
      resolve();
    });

    socket.on('connect_error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });

  return { socket, events, seqs, seen, duplicates, replayDone };
}

async function waitFor(predicate: () => boolean, timeoutMs = 4000, label = 'condition'): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

test('50 simultaneous clients receive ordered replay + live balls with zero duplicates and clean disconnect', async () => {
  const { httpServer, close } = await createAppServer({ skipVite: true });
  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  const clients: ClientTracker[] = [];
  try {
    const matchBefore = (await db.getMatch('demo'))!;
    const baseSeq = matchBefore.latestSeq;

    // 1. Connect 50 simultaneous clients with staggered `since` cursors
    for (let i = 0; i < 50; i += 1) {
      const offset = i % 10; // since ranges across last 0..9 balls
      const since = Math.max(0, baseSeq - offset);
      clients.push(connectClient(baseUrl, 'demo', since));
    }

    // 2. Simultaneously persist and broadcast 5 live deliveries while all 50 clients connect/replay
    const liveSeqs: number[] = [];
    for (let step = 0; step < 5; step += 1) {
      const result = await recordDelivery('demo', {
        runsOffBat: step === 4 ? 4 : 1,
        extraType: 'none',
        isWicket: false,
      });
      liveSeqs.push(result.ball.seq);

      // Verify persist-before-emit: ball MUST already be queryable in DB immediately after recordDelivery
      const persisted = await db.getBallsSince('demo', result.ball.seq - 1, 5);
      assert.ok(persisted.some((b) => b.seq === result.ball.seq));
    }

    const expectedLatest = liveSeqs[liveSeqs.length - 1];

    // 3. Wait for all 50 clients to finish replay and receive up to expectedLatest
    await Promise.all(clients.map((c) => c.replayDone));
    await waitFor(
      () => clients.every((c) => c.seen.has(expectedLatest)),
      8000,
      'all 50 clients receiving final live seq'
    );

    // 4. Assert strict ascending order, replay-before-live ordering, and ZERO duplicates for every client
    for (let idx = 0; idx < clients.length; idx += 1) {
      const c = clients[idx];
      const since = Math.max(0, baseSeq - (idx % 10));

      assert.deepEqual(c.duplicates, [], `Client ${idx} received duplicate seqs: ${c.duplicates}`);

      // Every seq > since up to expectedLatest must be present exactly once
      const expectedCount = expectedLatest - since;
      assert.equal(
        c.seqs.length,
        expectedCount,
        `Client ${idx} expected ${expectedCount} balls, got ${c.seqs.length}`
      );

      let sawLive = false;
      for (let i = 0; i < c.events.length; i += 1) {
        const ev = c.events[i];
        assert.ok(ev.seq > since, `Client ${idx} saw seq ${ev.seq} <= since ${since}`);
        if (i > 0) {
          assert.ok(
            ev.seq > c.events[i - 1].seq,
            `Client ${idx} out of order: ${c.events[i - 1].seq} -> ${ev.seq}`
          );
        }
        if (ev.source === 'live') {
          sawLive = true;
        } else if (ev.source === 'replay') {
          assert.equal(
            sawLive,
            false,
            `Client ${idx} received replay event seq=${ev.seq} AFTER a live event`
          );
        }
      }
    }

    // 5. Verify heartbeat ack on a connected client
    const ack = await new Promise<{ serverTs: number; lastSentSeq: number }>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('heartbeat:ack timeout')), 3000);
      clients[0].socket.once('heartbeat:ack', (payload) => {
        clearTimeout(timer);
        resolve(payload);
      });
      clients[0].socket.emit('heartbeat', Date.now());
    });
    assert.ok(ack.serverTs > 0);
    assert.equal(ack.lastSentSeq, expectedLatest);

    // 6. Abruptly disconnect all 50 clients and verify server cleans up all replay barriers
    for (const c of clients) {
      c.socket.disconnect();
    }
    clients.length = 0;

    await waitFor(
      () => getRealtimeMetrics().trackedBarriers === 0,
      4000,
      'barrier cleanup after abrupt disconnect'
    );
  } finally {
    for (const c of clients) c.socket.disconnect();
    await close();
  }
});

test('Abrupt disconnect + reconnect catch-up and overlapping replay:request preserve exact ordering', async () => {
  const { httpServer, close } = await createAppServer({ skipVite: true });
  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const startSeq = (await db.getMatch('demo'))!.latestSeq;

    // First connection sees 2 live balls, then abruptly drops
    const first = connectClient(baseUrl, 'demo', startSeq);
    await first.replayDone;

    const b1 = (await recordDelivery('demo', { runsOffBat: 2, extraType: 'none', isWicket: false })).ball;
    const b2 = (await recordDelivery('demo', { runsOffBat: 6, extraType: 'none', isWicket: false })).ball;

    await waitFor(() => first.seen.has(b2.seq), 4000, 'first client receiving b1 and b2');
    const lastSeenBeforeDrop = first.seqs[first.seqs.length - 1];
    assert.equal(lastSeenBeforeDrop, b2.seq);
    first.socket.disconnect();

    // While disconnected, 4 more balls are persisted
    const missed: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      const r = await recordDelivery('demo', { runsOffBat: i % 2, extraType: 'none', isWicket: false });
      missed.push(r.ball.seq);
    }

    // Reconnect from lastSeenBeforeDrop AND spam overlapping replay:request calls
    const reconnected = connectClient(baseUrl, 'demo', lastSeenBeforeDrop);
    reconnected.socket.emit('replay:request', { since: lastSeenBeforeDrop });
    reconnected.socket.emit('replay:request', { since: lastSeenBeforeDrop });

    await reconnected.replayDone;
    await waitFor(() => reconnected.seen.has(missed[missed.length - 1]), 4000, 'reconnected catch-up');

    assert.deepEqual(reconnected.duplicates, []);
    assert.deepEqual(reconnected.seqs, missed);
    reconnected.socket.disconnect();

    // Also assert live ball b1 was persisted before any replay
    const fetched = await db.getBallsSince('demo', startSeq, 10);
    assert.ok(fetched.some((b) => b.seq === b1.seq));
  } finally {
    await close();
  }
});

test('Simulator enforces real cricket laws: wides, no-balls, boundaries, wickets, strike rotation, and over rollover', async () => {
  await db.connect();
  const matchId = `rules-test-${Date.now()}`;
  const seeded = await db.getMatch('demo');
  assert.ok(seeded);

  // Clone demo match into an isolated test match so we don't perturb demo state
  const freshMatch = {
    ...structuredClone(seeded!),
    id: matchId,
    isDemo: false,
    latestSeq: 0,
    currentInnings: 1 as const,
    inningsHistory: [],
    battingTeamCode: seeded!.teams.home.code,
    bowlingTeamCode: seeded!.teams.away.code,
    striker: seeded!.teams.home.players[0],
    nonStriker: seeded!.teams.home.players[1],
    nextBatterIndex: 2,
    currentBowler: seeded!.teams.away.bowlers[0],
    lastBowler: seeded!.teams.away.bowlers[1],
    totalLegalBallsCurrent: 0,
    currentOverNumber: 1,
    currentOverStarted: false,
    target: null,
  };
  await db.saveMatch(freshMatch);

  // 1. Wide with 1 extra run ran (extras=2) is illegal, adds 2 runs, does NOT dismiss, rotates strike
  const s1Before = (await db.getMatch(matchId))!.striker;
  const ns1Before = (await db.getMatch(matchId))!.nonStriker;
  const wide = await recordDelivery(matchId, { extraType: 'wide', extras: 2, isWicket: true });
  assert.equal(wide.ball.legalBall, false);
  assert.equal(wide.ball.totalRuns, 2);
  assert.equal(wide.ball.isWicket, false);
  assert.equal(wide.ball.oversDisplay, '0.0');
  assert.equal(wide.match.striker, ns1Before); // rotated on 1 completed run
  assert.equal(wide.match.nonStriker, s1Before);

  // 2a. No-ball with invalid 'bowled' dismissal must NOT record a wicket
  const nbBowled = await recordDelivery(matchId, {
    extraType: 'noball',
    extras: 1,
    runsOffBat: 0,
    isWicket: true,
    wicketType: 'bowled',
  });
  assert.equal(nbBowled.ball.legalBall, false);
  assert.equal(nbBowled.ball.isWicket, false);
  assert.equal(nbBowled.ball.wicketType, undefined);
  assert.equal(nbBowled.ball.oversDisplay, '0.0');

  // 2b. No-ball with valid 'runout' dismissal stays illegal and records the wicket
  const nb = await recordDelivery(matchId, {
    extraType: 'noball',
    extras: 1,
    runsOffBat: 0,
    isWicket: true,
    wicketType: 'runout',
  });
  assert.equal(nb.ball.legalBall, false);
  assert.equal(nb.ball.isWicket, true);
  assert.equal(nb.ball.wicketType, 'runout');
  assert.equal(nb.ball.oversDisplay, '0.0');
  assert.equal(nb.match.striker, freshMatch.teams.home.players[2]); // next batter replaced striker

  // 3. Odd run rotates strike on legal ball
  const strikerBeforeOdd = nb.match.striker;
  const nonStrikerBeforeOdd = nb.match.nonStriker;
  const odd = await recordDelivery(matchId, { extraType: 'none', runsOffBat: 1, isWicket: false });
  assert.equal(odd.ball.legalBall, true);
  assert.equal(odd.ball.oversDisplay, '0.1');
  assert.equal(odd.match.striker, nonStrikerBeforeOdd);
  assert.equal(odd.match.nonStriker, strikerBeforeOdd);

  // 4. Bye & boundary + complete over (5 more legal balls -> 1.0 over, bowler rotates, strike rotates)
  const bye = await recordDelivery(matchId, { extraType: 'bye', extras: 2, isWicket: false });
  assert.equal(bye.ball.legalBall, true);
  assert.equal(bye.ball.runsOffBat, 0);
  assert.equal(bye.ball.totalRuns, 2);

  await recordDelivery(matchId, { extraType: 'legbye', extras: 1, isWicket: false });
  await recordDelivery(matchId, { extraType: 'none', runsOffBat: 4, isWicket: false });
  await recordDelivery(matchId, { extraType: 'none', runsOffBat: 6, isWicket: false });

  const preFinalBall = (await db.getMatch(matchId))!;
  const bowlerBeforeOverEnd = preFinalBall.currentBowler;
  const strikerBeforeOverEnd = preFinalBall.striker;
  const nonStrikerBeforeOverEnd = preFinalBall.nonStriker;

  const overEnd = await recordDelivery(matchId, { extraType: 'none', runsOffBat: 0, isWicket: false });
  assert.equal(overEnd.ball.oversDisplay, '1.0');
  assert.equal(overEnd.match.currentOverNumber, 2);
  assert.equal(overEnd.match.currentOverStarted, false);
  assert.notEqual(overEnd.match.currentBowler, bowlerBeforeOverEnd);
  assert.equal(overEnd.match.striker, nonStrikerBeforeOverEnd); // over-end strike swap
  assert.equal(overEnd.match.nonStriker, strikerBeforeOverEnd);

  // 5. Verify continuous simulator enforces <= 3000ms interval cap
  const capped = simulator.setIntervalMs(9999);
  assert.ok(capped <= 3000);
  simulator.setIntervalMs(2600);
});
