import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import { createAppServer } from '../server.ts';
import { db } from '../server/db/database.ts';
import { env } from '../server/config/env.ts';
import {
  buildWicketPushPayload,
  dispatchWicketPushNow,
  isValidPushEndpoint,
  setPushSenderForTests,
} from '../server/services/pushService.ts';
import {
  OFFLINE_BANNER_TEXT,
  listCachedMatches,
  loadCachedScorecard,
  removeCachedScorecard,
  saveCachedScorecard,
} from '../src/lib/offlineCache.ts';
import type { BallEvent, MatchRecord } from '../server/types/cricket.ts';
import type { MatchSnapshotResponse } from '../src/types.ts';

function makeMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

describe('Part 3 — Bonus Features (Web Push, Offline PWA Scorecard, Assets)', () => {
  let closeServer: () => Promise<void> = async () => undefined;
  let baseUrl = '';

  before(async () => {
    const { httpServer, close } = await createAppServer({ skipVite: true });
    closeServer = close;
    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', () => resolve()));
    const addr = httpServer.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    setPushSenderForTests(null);
    await closeServer();
  });

  it('never leaks VAPID_PRIVATE_KEY from GET /api/push/vapid-public-key', async () => {
    const resp = await fetch(`${baseUrl}/api/push/vapid-public-key`);
    assert.equal(resp.status, 200);
    const body = (await resp.json()) as Record<string, unknown>;
    assert.equal('privateKey' in body, false);
    assert.equal('vapidPrivateKey' in body, false);
    if (env.vapidPrivateKey) {
      assert.equal(JSON.stringify(body).includes(env.vapidPrivateKey), false);
    }
    assert.equal(typeof body.configured, 'boolean');
  });

  it('validates push endpoint URLs and rejects unsafe schemes or metadata hosts', () => {
    assert.equal(isValidPushEndpoint('https://fcm.googleapis.com/fcm/send/abc123'), true);
    assert.equal(isValidPushEndpoint('http://evil.example/push'), false);
    assert.equal(isValidPushEndpoint('javascript:alert(1)'), false);
    assert.equal(isValidPushEndpoint('https://169.254.169.254/latest/meta-data/'), false);
    assert.equal(isValidPushEndpoint('https://metadata.google.internal/computeMetadata/v1/'), false);
  });

  it('subscribes with isDemoEnabled defaulting to false, updates prefs, and unsubscribes', async () => {
    const endpoint = 'https://fcm.googleapis.com/fcm/send/part3-sub-lifecycle';

    const badResp = await fetch(`${baseUrl}/api/push/subscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subscription: {
          endpoint: 'http://evil.example/push',
          keys: { p256dh: 'p256dh-test-key-value-12345', auth: 'auth-test-12345' },
        },
      }),
    });
    assert.equal(badResp.status, 400);

    const subResp = await fetch(`${baseUrl}/api/push/subscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subscription: {
          endpoint,
          keys: { p256dh: 'p256dh-test-key-value-12345', auth: 'auth-test-12345' },
        },
        followedMatches: ['real-match-1'],
      }),
    });
    assert.equal(subResp.status, 201);
    const subData = (await subResp.json()) as {
      subscribed: boolean;
      subscription: { isDemoEnabled: boolean; followedMatches: string[]; preferences: { wickets: boolean; matchResult: boolean } };
    };
    assert.equal(subData.subscribed, true);
    assert.equal(subData.subscription.isDemoEnabled, false);
    assert.deepEqual(subData.subscription.followedMatches, ['real-match-1']);
    assert.equal(subData.subscription.preferences.wickets, true);
    assert.equal(subData.subscription.preferences.matchResult, false);

    const patchResp = await fetch(`${baseUrl}/api/push/preferences`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        endpoint,
        followMatchId: 'demo',
        isDemoEnabled: true,
        preferences: { matchResult: true },
      }),
    });
    assert.equal(patchResp.status, 200);
    const patchData = (await patchResp.json()) as {
      subscription: { isDemoEnabled: boolean; followedMatches: string[]; preferences: { matchResult: boolean } };
    };
    assert.equal(patchData.subscription.isDemoEnabled, true);
    assert.equal(patchData.subscription.followedMatches.includes('demo'), true);
    assert.equal(patchData.subscription.preferences.matchResult, true);

    const unsubResp = await fetch(`${baseUrl}/api/push/unsubscribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint }),
    });
    assert.equal(unsubResp.status, 200);
    const unsubData = (await unsubResp.json()) as { removed: boolean };
    assert.equal(unsubData.removed, true);
  });

  it('separates demo vs real push alerts, deduplicates (matchId, seq), and prunes 410 expired subscriptions', async () => {
    const sentLog: Array<{ endpoint: string; payload: { title: string; isDemo: boolean; seq: number } }> = [];
    const expiredEndpoint = 'https://fcm.googleapis.com/fcm/send/expired-410';
    const demoOffEndpoint = 'https://fcm.googleapis.com/fcm/send/demo-off';
    const demoOnEndpoint = 'https://fcm.googleapis.com/fcm/send/demo-on';

    await db.upsertPushSubscription({
      endpoint: demoOffEndpoint,
      keys: { p256dh: 'key-demo-off-123456', auth: 'auth-off-123456' },
      followedMatches: ['demo'],
      isDemoEnabled: false,
      preferences: { wickets: true },
    });
    await db.upsertPushSubscription({
      endpoint: demoOnEndpoint,
      keys: { p256dh: 'key-demo-on-123456', auth: 'auth-on-123456' },
      followedMatches: ['demo'],
      isDemoEnabled: true,
      preferences: { wickets: true },
    });
    await db.upsertPushSubscription({
      endpoint: expiredEndpoint,
      keys: { p256dh: 'key-expired-123456', auth: 'auth-exp-123456' },
      followedMatches: ['demo'],
      isDemoEnabled: true,
      preferences: { wickets: true },
    });

    setPushSenderForTests(async (sub, body) => {
      if (sub.endpoint === expiredEndpoint) {
        const err = new Error('Subscription expired') as Error & { statusCode: number };
        err.statusCode = 410;
        throw err;
      }
      sentLog.push({ endpoint: sub.endpoint, payload: JSON.parse(body) });
    });

    const demoMatch = (await db.getMatch('demo')) as MatchRecord;
    assert.ok(demoMatch);

    const wicketBall: BallEvent = {
      matchId: 'demo',
      seq: 99001,
      innings: 1,
      overNumber: 1,
      ballInOver: 3,
      legalBall: true,
      oversDisplay: '0.3',
      batter: 'Joe Root',
      nonStriker: 'Harry Brook',
      bowler: 'Pat Cummins',
      battingTeam: 'England',
      bowlingTeam: 'Australia',
      runsOffBat: 0,
      extras: 0,
      extraType: 'none',
      totalRuns: 0,
      isWicket: true,
      wicketType: 'bowled',
      dismissedBatter: 'Joe Root',
      line: 'middle',
      length: 'good',
      shotZone: 'none',
      speedKph: 141,
      control: false,
      session: 'Morning',
      day: 1,
      scoreAfter: { runs: 12, wickets: 1, legalBalls: 3, overs: '0.3', runRate: 24 },
      commentary: 'Clean bowled on middle stump.',
      commentarySource: 'engine',
      timestamp: new Date().toISOString(),
    };

    const preview = buildWicketPushPayload(demoMatch, wicketBall);
    assert.equal(preview.title.startsWith('Demo Arena — Simulated Wicket'), true);
    assert.equal(preview.isDemo, true);

    const first = await dispatchWicketPushNow(demoMatch, wicketBall);
    assert.equal(first.sent, 1); // Only demoOnEndpoint succeeded
    assert.equal(first.removed, 1); // expiredEndpoint pruned on HTTP 410
    assert.equal(sentLog.length, 1);
    assert.equal(sentLog[0].endpoint, demoOnEndpoint);
    assert.equal(sentLog[0].payload.title.includes('Demo Arena — Simulated Wicket'), true);

    // Ensure expired subscription was actually removed from storage
    assert.equal(await db.getPushSubscriptionByEndpoint(expiredEndpoint), null);

    // Second dispatch for identical (matchId, seq) must deduplicate cleanly
    const second = await dispatchWicketPushNow(demoMatch, wicketBall);
    assert.equal(second.sent, 0);
    assert.equal(second.skippedDuplicates >= 1, true);
    assert.equal(sentLog.length, 1);

    // Clean up test records
    await db.deletePushSubscription(demoOffEndpoint);
    await db.deletePushSubscription(demoOnEndpoint);
  });

  it('caches offline scorecards safely with sync timestamps and exact banner text', () => {
    assert.equal(
      OFFLINE_BANNER_TEXT,
      'You are offline. Showing the last synchronized scorecard.'
    );
    const storage = makeMemoryStorage();
    const fakeSnapshot = {
      match: {
        id: 'test-offline-1',
        title: 'India vs England',
        venue: 'Lord\'s, London',
        format: 'TEST',
        series: 'Test Series',
        isDemo: false,
        detailedStatus: 'LIVE',
        inningsHistory: [],
      },
      currentInnings: {
        innings: 1,
        battingTeam: 'India',
        bowlingTeam: 'England',
        runs: 210,
        wickets: 3,
        overs: '62.4',
        runRate: 3.35,
        batting: [],
        bowling: [],
        fallOfWickets: [],
        partnerships: [],
        extrasTotal: 0,
        extrasBreakdown: { wides: 0, noballs: 0, byes: 0, legbyes: 0 },
        completed: false,
      },
      recentBalls: [],
      sessions: [],
      momentum: [],
      dna: {},
      moments: [],
      pulse: { votes: {}, cheers: {} },
    } as unknown as MatchSnapshotResponse;

    const saved = saveCachedScorecard('test-offline-1', fakeSnapshot, [], storage);
    assert.ok(saved);
    assert.ok(saved.syncedAt);

    const loaded = loadCachedScorecard('test-offline-1', storage);
    assert.ok(loaded);
    assert.equal(loaded.snapshot.currentInnings.runs, 210);
    assert.equal(loaded.syncedAt, saved.syncedAt);

    const index = listCachedMatches(storage);
    assert.equal(index.length, 1);
    assert.equal(index[0].matchId, 'test-offline-1');
    assert.equal(index[0].scoreLabel.includes('210/3'), true);

    removeCachedScorecard('test-offline-1', storage);
    assert.equal(loadCachedScorecard('test-offline-1', storage), null);
    assert.equal(listCachedMatches(storage).length, 0);
  });

  it('ships required PWA icons, push-sw.js handler, and safe Workbox exclusions', () => {
    const root = process.cwd();
    const requiredAssets = [
      'public/pwa-192x192.png',
      'public/pwa-512x512.png',
      'public/pwa-maskable-512x512.png',
      'public/apple-touch-icon.png',
      'public/push-sw.js',
    ];
    for (const rel of requiredAssets) {
      const full = path.join(root, rel);
      assert.equal(fs.existsSync(full), true, `Missing required PWA asset: ${rel}`);
      assert.equal(fs.statSync(full).size > 0, true, `Empty PWA asset: ${rel}`);
    }

    const pushSw = fs.readFileSync(path.join(root, 'public/push-sw.js'), 'utf8');
    assert.equal(pushSw.includes("addEventListener('push'"), true);
    assert.equal(pushSw.includes("addEventListener('notificationclick'"), true);

    const viteCfg = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf8');
    assert.equal(viteCfg.includes("importScripts: ['/push-sw.js']"), true);
    assert.equal(viteCfg.includes("request.headers.has('authorization')"), true);
    for (const excluded of ['/api/auth', '/api/admin', '/api/push', '/chat', '/predictions', '/ask']) {
      assert.equal(viteCfg.includes(excluded), true, `Workbox config must exclude ${excluded}`);
    }
  });
});
