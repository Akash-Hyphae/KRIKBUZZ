import assert from 'node:assert/strict';
import test from 'node:test';
import { createAppServer } from '../server.ts';
import { db } from '../server/db/database.ts';
import { cricketCacheService } from '../server/services/cricket/cricketCacheService.ts';
import { CricketProviderManager } from '../server/services/cricket/cricketProviderManager.ts';
import { cricketQuotaManager } from '../server/services/cricket/cricketQuotaManager.ts';
import {
  classifySportScoreStatus,
  extractSportScoreSlug,
  findMatchingExistingRecord,
  hasVerifiedScoreChanged,
  normalizeSportScoreMatch,
} from '../server/services/cricket/matchNormalizer.ts';
import { SportScoreProvider } from '../server/services/cricket/sportScoreProvider.ts';

test('SportScore slug extraction & status classification obey strict rules', () => {
  assert.equal(
    extractSportScoreSlug('/cricket/match/australia-vs-new-zealand/'),
    'australia-vs-new-zealand'
  );
  assert.equal(
    extractSportScoreSlug('england-vs-south-africa'),
    'england-vs-south-africa'
  );

  assert.equal(
    classifySportScoreStatus({ status: 'finished', status_text: 'Finished', result_text: 'Central Stags won by 127 runs' }).detailedStatus,
    'COMPLETED'
  );
  assert.equal(
    classifySportScoreStatus({ status: 'finished', status_text: 'Finished' }).status,
    'completed'
  );
  assert.equal(
    classifySportScoreStatus({ status: 'live', status_text: 'End of day' }).detailedStatus,
    'STUMPS'
  );
  assert.equal(
    classifySportScoreStatus({ status: 'live', status_text: 'Innings break' }).detailedStatus,
    'INNINGS BREAK'
  );
  assert.equal(
    classifySportScoreStatus({ status: 'live', status_text: 'Rain delay' }).detailedStatus,
    'DELAYED'
  );
  assert.equal(
    classifySportScoreStatus({ status: 'upcoming', status_text: 'Not started' }).detailedStatus,
    'UPCOMING'
  );
  assert.equal(
    classifySportScoreStatus({ status: 'abandoned', status_text: 'Match abandoned' }).detailedStatus,
    'ABANDONED'
  );
  assert.equal(
    classifySportScoreStatus({ status: 'cancelled', status_text: 'Cancelled' }).detailedStatus,
    'CANCELLED'
  );
});

test('SportScore normalizer handles Test multi-innings, super over, scorecard, and keeps BBB disabled', () => {
  const rawTest = {
    id: 'dn1m1kcg891xqoe',
    home: 'Australia',
    away: 'New Zealand',
    home_logo: 'https://img.example.com/aus.png',
    away_logo: 'https://img.example.com/nz.png',
    home_slug: 'australia',
    away_slug: 'new-zealand',
    status: 'live',
    status_text: 'End of day',
    competition: 'Test Series Australia vs New Zealand',
    competition_slug: 'test-series-aus-nz',
    url: '/cricket/match/australia-vs-new-zealand/',
    time: '2026-12-26T00:00:00+00:00',
    venue: 'Melbourne Cricket Ground (MCG)',
    venue_city: 'Melbourne',
    home_innings: [
      { runs: 228, wickets: 10, overs: '75.4', super_over: false },
      { runs: 140, wickets: 2, overs: '40', super_over: false },
    ],
    away_innings: [
      { runs: 109, wickets: 3, overs: '45', super_over: false },
    ],
    scorecard: {
      innings: [
        {
          inning: 1,
          batting_runs: 228,
          batting_balls: 454,
          extras: 21,
          batting: [
            { name: 'Pat Cummins', runs: 58, balls: 125, fours: 5, sixes: 0, sr: '46.4', out: true, dismissal: 'b Rachin Ravindra' },
          ],
          bowling: [
            { name: 'Rachin Ravindra', overs: '9.4', maidens: 3, runs: 14, wickets: 4, econ: '1.45' },
          ],
        },
      ],
    },
  };

  const normalized = normalizeSportScoreMatch(rawTest, '2026-12-27T04:00:00.000Z');
  assert.ok(normalized);
  assert.equal(normalized.id, 'real-ss-australia-vs-new-zealand');
  assert.equal(normalized.provider, 'sportscore');
  assert.equal(normalized.format, 'TEST');
  assert.equal(normalized.detailedStatus, 'STUMPS');
  assert.equal(normalized.venue, 'Melbourne Cricket Ground (MCG), Melbourne');
  assert.equal(normalized.providerScores?.length, 3);
  assert.equal(normalized.capabilities?.scorecard, true);
  assert.equal(normalized.capabilities?.ballByBall, false);
  assert.equal(normalized.capabilities?.predictions, false);
  assert.equal(normalized.inningsHistory.length, 1);
  assert.equal(normalized.inningsHistory[0].batting[0].name, 'Pat Cummins');
  assert.equal(normalized.inningsHistory[0].bowling[0].wickets, 4);

  const superOverRaw = {
    home: 'Hyderabad',
    away: 'Jharkhand',
    status: 'live',
    status_text: '1st innings (home)',
    competition: 'Vijay Hazare Trophy',
    url: '/cricket/match/jharkhand-vs-hyderabad/',
    home_innings: [
      { runs: 388, wickets: 10, overs: '50', super_over: false },
      { runs: 12, wickets: 1, overs: '1', super_over: true },
    ],
    away_innings: [{ runs: 388, wickets: 10, overs: '49.2', super_over: false }],
  };
  const soNorm = normalizeSportScoreMatch(superOverRaw, '2026-12-27T04:00:00.000Z');
  assert.ok(soNorm);
  assert.equal(soNorm.providerScores?.some((s) => s.superOver === true), true);
  assert.equal(soNorm.format, 'ODI');
});

test('Match identity matching prevents merging unrelated fixtures with same team names', () => {
  const matchA = normalizeSportScoreMatch({
    home: 'India',
    away: 'Sri Lanka',
    competition: 'T20 Series India vs Sri Lanka',
    url: '/cricket/match/india-vs-sri-lanka-1/',
    time: '2026-12-27T13:30:00+00:00',
    status: 'upcoming',
  })!;
  const matchBUnrelated = normalizeSportScoreMatch({
    home: 'India',
    away: 'Sri Lanka',
    competition: 'T20 Series India vs Sri Lanka',
    url: '/cricket/match/india-vs-sri-lanka-3/',
    time: '2026-12-31T13:30:00+00:00', // 4 days later — different match!
    status: 'upcoming',
  })!;
  const matchBSameDateOtherProvider = {
    ...normalizeSportScoreMatch({
      home: 'Sri Lanka',
      away: 'India',
      competition: 'T20 Series India vs Sri Lanka',
      url: '/cricket/match/sri-lanka-vs-india-alt/',
      time: '2026-12-27T14:00:00+00:00',
      status: 'upcoming',
    })!,
    id: 'real-cd-1234',
    provider: 'cricketdata',
    providerIds: { cricketdata: 'cd-1234' },
    slug: null,
  };

  assert.equal(findMatchingExistingRecord(matchBUnrelated, [matchA]), undefined);
  assert.equal(findMatchingExistingRecord(matchBSameDateOtherProvider, [matchA])?.id, matchA.id);
  assert.equal(hasVerifiedScoreChanged(matchA, { ...matchA }), false);
  assert.equal(
    hasVerifiedScoreChanged(matchA, { ...matchA, rawStatusText: 'Toss delayed' }),
    true
  );
});

test('CricketCacheService caches entries and deduplicates concurrent in-flight calls', async () => {
  cricketCacheService.clearForTests();
  let calls = 0;
  const loader = async () => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 30));
    return { value: 'sportscore-live' };
  };

  const [r1, r2, r3] = await Promise.all([
    cricketCacheService.getOrLoad('test:live', 60, loader),
    cricketCacheService.getOrLoad('test:live', 60, loader),
    cricketCacheService.getOrLoad('test:live', 60, loader),
  ]);
  assert.equal(calls, 1);
  assert.deepEqual(r1, { value: 'sportscore-live' });
  assert.deepEqual(r2, r1);
  assert.deepEqual(r3, r1);
  assert.equal(cricketCacheService.getMetrics().coalescedRequests, 2);

  // Subsequent read should hit cache
  const r4 = await cricketCacheService.getOrLoad('test:live', 60, loader);
  assert.equal(calls, 1);
  assert.deepEqual(r4, r1);
  assert.equal(cricketCacheService.getMetrics().hits, 1);
});

test('SportScoreProvider sends User-Agent, honors HTTP 429 Retry-After, and opens circuit breaker', async () => {
  cricketQuotaManager.resetForTests();
  const capturedHeaders: string[] = [];

  const mock429Fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    const h = init?.headers as Record<string, string>;
    capturedHeaders.push(h?.['User-Agent'] || '');
    return new Response(JSON.stringify({ error: 'rate limit' }), {
      status: 429,
      headers: { 'Retry-After': '120', 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  const provider = new SportScoreProvider({
    baseUrl: 'https://sportscore.test/api/v1',
    userAgent: 'KrikbuzzLive/1.0',
    fetchImpl: mock429Fetch,
  });

  await assert.rejects(() => provider.fetchLive(), /429/);
  assert.equal(capturedHeaders[0], 'KrikbuzzLive/1.0');
  const snapAfter429 = cricketQuotaManager.getSnapshot('sportscore', 'primary', true, true);
  assert.equal(snapAfter429.status, 'rate_limited');
  assert.equal(snapAfter429.rateLimitErrors, 1);
  assert.ok(snapAfter429.retryAfterUntil);

  // Blocked immediately while Retry-After window is active
  const canCall = await cricketQuotaManager.canCall('sportscore');
  assert.equal(canCall.allowed, false);

  // Reset and verify circuit breaker opens after 3 failures
  cricketQuotaManager.resetForTests();
  cricketQuotaManager.recordFailure('sportscore', 'err1');
  cricketQuotaManager.recordFailure('sportscore', 'err2');
  cricketQuotaManager.recordFailure('sportscore', 'err3');
  assert.equal(cricketQuotaManager.getSnapshot('sportscore', 'primary', true, true).circuitState, 'open');
  assert.ok(cricketQuotaManager.getAdaptivePollingMultiplier('sportscore') >= 8);
});

test('CricketProviderManager returns graceful error when SportScore fails and fallback is disabled or unconfigured', async () => {
  cricketQuotaManager.resetForTests();
  cricketCacheService.clearForTests();
  cricketQuotaManager.setFallbackEnabled(false);

  const failingProvider = new SportScoreProvider({
    baseUrl: 'https://sportscore.test/api/v1',
    fetchImpl: (async () => new Response('down', { status: 503 })) as typeof fetch,
  });
  const manager = new CricketProviderManager(failingProvider);
  const res = await manager.fetchOverview({ bypassCache: true });
  assert.equal(res.matches.length, 0);
  assert.ok(res.error);
});

test('Admin provider endpoints enforce RBAC and search endpoint responds cleanly with attribution', async () => {
  const { httpServer, close } = await createAppServer({ skipVite: true });
  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const address = httpServer.address() as { port: number };
  const base = `http://127.0.0.1:${address.port}`;

  try {
    // Seed a real SportScore match in local store to verify search + match centre attribution
    const seeded = normalizeSportScoreMatch({
      home: 'India',
      away: 'Australia',
      competition: 'Border-Gavaskar Test Series',
      url: '/cricket/match/india-vs-australia-test/',
      time: '2026-12-27T00:00:00+00:00',
      status: 'live',
      status_text: 'End of day',
      home_innings: [{ runs: 320, wickets: 6, overs: '90', super_over: false }],
    })!;
    await db.saveMatch(seeded);

    const provUnauth = await fetch(`${base}/api/admin/providers`);
    assert.equal(provUnauth.status, 401);

    const cfgUnauth = await fetch(`${base}/api/admin/providers/config`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fallbackEnabled: false }),
    });
    assert.equal(cfgUnauth.status, 401);

    const syncUnauth = await fetch(`${base}/api/admin/providers/sync`, { method: 'POST' });
    assert.equal(syncUnauth.status, 401);

    // Search with single character returns local match matches cleanly without external network call
    const searchRes = await fetch(`${base}/api/matches/search?q=i`);
    assert.equal(searchRes.status, 200);
    const searchJson = (await searchRes.json()) as {
      provider: string;
      attributionName: string;
      matches: Array<{ id: string }>;
    };
    assert.equal(searchJson.provider, 'sportscore');
    assert.equal(searchJson.attributionName, 'Powered by SportScore');
    assert.ok(searchJson.matches.some((m) => m.id === seeded.id));

    // Invalid team slug returns 400
    const badTeam = await fetch(`${base}/api/teams/bad%20slug!`);
    assert.equal(badTeam.status, 400);

    // GET /api/matches/real includes SportScore attribution metadata
    const realRes = await fetch(`${base}/api/matches/real`);
    assert.equal(realRes.status, 200);
    const realJson = (await realRes.json()) as {
      apiStatus: {
        primaryProvider: string;
        fallbackProvider: string;
        attributionName: string;
        attributionUrl: string;
      };
    };
    assert.equal(realJson.apiStatus.primaryProvider, 'sportscore');
    assert.equal(realJson.apiStatus.fallbackProvider, 'cricketdata');
    assert.equal(realJson.apiStatus.attributionName, 'Powered by SportScore');
    assert.equal(realJson.apiStatus.attributionUrl, 'https://sportscore.com/');
  } finally {
    await close();
  }
});
