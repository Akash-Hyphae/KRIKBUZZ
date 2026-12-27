import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import WebSocket from 'ws';
import { createAppServer } from '../server.ts';
import { db } from '../server/db/database.ts';
import { classifyMatchStatus, mapRawMatchToRecord } from '../server/services/cricketApiProvider.ts';
import { buildMatchSnapshot, recordDelivery } from '../server/services/matchService.ts';
import type { BallEvent } from '../server/types/cricket.ts';

test('Upgrade: classifyMatchStatus handles all 10 statuses and never marks passed start time LIVE', () => {
  const pastIso = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
  const futureIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

  // Never mark match LIVE merely because start time passed
  assert.equal(
    classifyMatchStatus({ id: '1', name: 'A vs B', matchStarted: false, matchEnded: false, dateTimeGMT: pastIso, status: 'Match not started' }).detailedStatus,
    'UPCOMING'
  );
  assert.equal(
    classifyMatchStatus({ id: '2', name: 'A vs B', matchStarted: false, matchEnded: false, dateTimeGMT: futureIso, status: 'Starts at 14:00' }).detailedStatus,
    'UPCOMING'
  );
  assert.equal(
    classifyMatchStatus({ id: '3', name: 'A vs B', matchStarted: true, matchEnded: false, status: 'IND 145/2 (18.4)' }).detailedStatus,
    'LIVE'
  );
  assert.equal(
    classifyMatchStatus({ id: '4', name: 'A vs B', matchStarted: true, matchEnded: true, status: 'India won by 6 wickets' }).detailedStatus,
    'COMPLETED'
  );
  assert.equal(
    classifyMatchStatus({ id: '5', name: 'A vs B', matchStarted: true, matchEnded: false, status: 'Match delayed due to rain' }).detailedStatus,
    'DELAYED'
  );
  assert.equal(
    classifyMatchStatus({ id: '6', name: 'A vs B', matchStarted: false, matchEnded: true, status: 'Match abandoned without a ball bowled' }).detailedStatus,
    'ABANDONED'
  );
  assert.equal(
    classifyMatchStatus({ id: '7', name: 'A vs B', matchStarted: false, matchEnded: true, status: 'Match cancelled' }).detailedStatus,
    'CANCELLED'
  );
  assert.equal(
    classifyMatchStatus({ id: '8', name: 'A vs B', matchStarted: true, matchEnded: false, status: 'Innings Break - AUS 312' }).detailedStatus,
    'INNINGS BREAK'
  );
  assert.equal(
    classifyMatchStatus({ id: '9', name: 'A vs B', matchStarted: true, matchEnded: false, status: 'Day 2: Stumps - ENG trail by 40' }).detailedStatus,
    'STUMPS'
  );
  assert.equal(
    classifyMatchStatus({ id: '10', name: 'A vs B', matchStarted: true, matchEnded: false, status: 'Lunch Break' }).detailedStatus,
    'LUNCH BREAK'
  );
  assert.equal(
    classifyMatchStatus({ id: '11', name: 'A vs B', matchStarted: true, matchEnded: false, status: 'Tea Break' }).detailedStatus,
    'TEA BREAK'
  );
});

test('Upgrade: native RFC 6455 WebSocket /ws replays strictly ascending balls before live with type="ball"', async () => {
  const { httpServer, close } = await createAppServer({ skipVite: true });
  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address() as AddressInfo;

  try {
    // Seed 3 deliveries before connecting
    for (let i = 0; i < 3; i++) {
      await recordDelivery('demo', {
        runsOffBat: i === 0 ? 4 : 1,
        extras: 0,
        extraType: 'none',
        isWicket: false,
      });
    }

    const demoMatch = await db.getMatch('demo');
    assert.ok(demoMatch && demoMatch.latestSeq >= 3);
    const startSince = demoMatch.latestSeq - 3;

    const received: Array<{ type: string; seq: number; source?: string }> = [];
    let replayCompleted = false;

    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?matchId=demo&since=${startSince}`);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error('Timed out waiting for native WS replay + live ball'));
      }, 6000);

      ws.on('message', async (raw) => {
        const msg = JSON.parse(String(raw)) as { type: string; seq?: number; source?: string };
        if (msg.type === 'ball') {
          assert.equal(typeof msg.seq, 'number');
          assert.equal(Number.isInteger(msg.seq), true);
          received.push({ type: msg.type, seq: msg.seq!, source: msg.source });
          if (received.length >= 4) {
            clearTimeout(timer);
            ws.close();
            resolve();
          }
        } else if (msg.type === 'replay:complete') {
          replayCompleted = true;
          // Trigger one live ball after replay completes
          await recordDelivery('demo', {
            runsOffBat: 2,
            extras: 0,
            extraType: 'none',
            isWicket: false,
          });
        }
      });

      ws.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    assert.equal(replayCompleted, true);
    assert.equal(received.length, 4);
    for (let i = 1; i < received.length; i++) {
      assert.ok(received[i].seq > received[i - 1].seq, 'Sequences must strictly ascend with zero duplicates');
    }
    const seqSet = new Set(received.map((r) => r.seq));
    assert.equal(seqSet.size, received.length);
  } finally {
    await close();
  }
});

test('Upgrade: real vs simulation isolation, prediction 409 guard, omitted winProbBatting, and exact Ask refusal', async () => {
  const { httpServer, close } = await createAppServer({ skipVite: true });
  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. GET /api/matches includes demo tagged as source='simulation', excludes fake archive
    const allRes = await fetch(`${baseUrl}/api/matches`);
    assert.equal(allRes.status, 200);
    const allJson = (await allRes.json()) as { matches: Array<{ id: string; source: string; isDemo: boolean }> };
    const demoEntry = allJson.matches.find((m) => m.id === 'demo');
    assert.ok(demoEntry, 'demo match must remain accessible via GET /api/matches');
    assert.equal(demoEntry.source, 'simulation');
    assert.equal(demoEntry.isDemo, true);
    assert.equal(allJson.matches.some((m) => m.id === 'lords-classic-archive'), false);

    // 2. GET /api/matches/real never includes demo; SportScore is primary (no key needed) and CricketData fallback reports missing_key when unset
    const realRes = await fetch(`${baseUrl}/api/matches/real`);
    assert.equal(realRes.status, 200);
    const realJson = (await realRes.json()) as {
      apiStatus: {
        provider: string;
        status: string;
        providers?: { fallback?: { status: string } };
      };
      live: Array<{ id: string }>;
      upcoming: Array<{ id: string }>;
      results: Array<{ id: string }>;
    };
    assert.equal(realJson.apiStatus.provider, 'sportscore');
    assert.equal(realJson.apiStatus.providers?.fallback?.status, 'missing_key');
    assert.equal([...realJson.live, ...realJson.upcoming, ...realJson.results].some((m) => m.id === 'demo'), false);

    // 3. Insert a synthetic provider-mapped real match directly into DB for guard tests
    const realRecord = mapRawMatchToRecord(
      {
        id: 'test-real-guard-001',
        name: 'Team Alpha vs Team Beta, 1st Test',
        matchType: 'test',
        status: 'Team Alpha 120/2 (32.0)',
        venue: 'Test Ground',
        teams: ['Team Alpha', 'Team Beta'],
        matchStarted: true,
        matchEnded: false,
        bbbEnabled: false,
      },
      new Date().toISOString()
    );
    await db.saveMatch(realRecord);

    // 4. Simulation delivery writes must be rejected on real matches
    await assert.rejects(
      () => recordDelivery(realRecord.id, { runsOffBat: 4, extras: 0, extraType: 'none', isWicket: false }),
      /real/i
    );

    // 5. Predictions disabled server-side (409 PREDICTIONS_DISABLED) on real matches without low-latency timing
    const signupRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Guard Fan',
        email: `guard-${Date.now()}@example.com`,
        password: 'StrongPassword!99',
      }),
    });
    const { token } = (await signupRes.json()) as { token: string };
    const predRes = await fetch(`${baseUrl}/api/matches/${realRecord.id}/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ overNumber: 1, bucket: '6-10' }),
    });
    assert.equal(predRes.status, 409);
    const predBody = (await predRes.json()) as { code?: string };
    assert.equal(predBody.code, 'PREDICTIONS_DISABLED');

    // 6. Snapshot omits winProbBatting on real matches
    const realSnap = await buildMatchSnapshot(realRecord.id);
    assert.ok(realSnap);
    for (const pt of realSnap.momentum) {
      assert.equal(pt.winProbBatting, undefined);
    }

    // 7. Ask the Match returns exact required refusal copy + dataTimestamp for unavailable info
    const askHttpRes = await fetch(`${baseUrl}/api/matches/${realRecord.id}/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'What was the wind speed and crowd attendance at lunch?' }),
    });
    assert.equal(askHttpRes.status, 200);
    const askRes = (await askHttpRes.json()) as {
      refused: boolean;
      answer: string;
      dataTimestamp?: string;
    };
    assert.equal(askRes.refused, true);
    assert.equal(
      askRes.answer,
      'The available match data does not contain enough information to answer this question accurately.'
    );
    assert.ok(typeof askRes.dataTimestamp === 'string' && askRes.dataTimestamp.length > 0);
  } finally {
    await close();
  }
});

// Keep BallEvent type referenced cleanly
export type _EnsureBallEventType = BallEvent;
