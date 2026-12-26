import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { AddressInfo } from 'node:net';
import { createAppServer } from '../server.ts';
import { db } from '../server/db/database.ts';
import {
  aggregateVerifiedMatchStats,
  buildFallbackBallCommentary,
  generateBallCommentary,
  runFullChatModeration,
} from '../server/services/ai/index.ts';
import type { BallEvent } from '../server/types/cricket.ts';

function sampleBall(overrides: Partial<BallEvent> = {}): BallEvent {
  return {
    matchId: 'demo',
    seq: 99,
    innings: 2,
    overNumber: 12,
    ballInOver: 3,
    legalBall: true,
    oversDisplay: '11.3',
    batter: 'Joe Root',
    nonStriker: 'Ben Stokes',
    bowler: 'Pat Cummins',
    battingTeam: 'England',
    bowlingTeam: 'Australia',
    runsOffBat: 4,
    extras: 0,
    extraType: 'none',
    totalRuns: 4,
    isWicket: false,
    line: 'off',
    length: 'good',
    shotZone: 'extra_cover',
    speedKph: 140,
    control: true,
    session: 'Afternoon',
    day: 2,
    scoreAfter: { runs: 112, wickets: 2, legalBalls: 69, overs: '11.3', runRate: 9.74 },
    commentary: 'FOUR! Joe Root finds the fence via cover off Pat Cummins.',
    commentarySource: 'engine',
    timestamp: new Date().toISOString(),
    ...overrides,
  };
}

function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectSourceFiles(full));
    } else if (/\.(ts|tsx|js|jsx|css|html)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

test('Frontend source never imports @google/genai or exposes GEMINI_API_KEY', () => {
  const srcFiles = collectSourceFiles(path.resolve('src'));
  assert.ok(srcFiles.length > 0);
  for (const file of srcFiles) {
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(
      content.includes('@google/genai'),
      false,
      `Forbidden @google/genai import found in ${file}`
    );
    assert.equal(
      content.includes('GEMINI_API_KEY'),
      false,
      `Forbidden GEMINI_API_KEY reference found in ${file}`
    );
  }
});

test('Ball commentary fallback produces one crisp factual line and never throws', async () => {
  const fourLine = buildFallbackBallCommentary(sampleBall({ runsOffBat: 4, totalRuns: 4 }));
  assert.equal(fourLine.includes('\n'), false);
  assert.ok(fourLine.includes('FOUR'));
  assert.ok(fourLine.includes('Joe Root'));

  const wicketLine = buildFallbackBallCommentary(
    sampleBall({
      isWicket: true,
      wicketType: 'caught',
      dismissedBatter: 'Joe Root',
      fielder: 'Steve Smith',
      runsOffBat: 0,
      totalRuns: 0,
    })
  );
  assert.ok(wicketLine.includes('WICKET'));
  assert.ok(wicketLine.includes('Steve Smith'));

  const wideLine = buildFallbackBallCommentary(
    sampleBall({ legalBall: false, extraType: 'wide', extras: 1, runsOffBat: 0, totalRuns: 1 })
  );
  assert.ok(wideLine.toLowerCase().includes('wide'));

  const dotLine = buildFallbackBallCommentary(sampleBall({ runsOffBat: 0, totalRuns: 0 }));
  assert.ok(dotLine.toLowerCase().includes('dot'));

  const result = await generateBallCommentary(sampleBall());
  assert.ok(result.text.length >= 8);
  assert.equal(result.text.includes('\n'), false);
  assert.ok(result.source === 'gemini' || result.source === 'engine');
});

test('Verified match aggregation returns accurate DB figures for numeric AI queries', async () => {
  await db.connect();
  const match = (await db.getMatch('demo'))!;
  assert.ok(match);

  const stats = await aggregateVerifiedMatchStats(match);
  assert.equal(stats.matchId, 'demo');
  assert.ok(stats.source === 'mongodb_aggregation' || stats.source === 'local_aggregation');
  assert.ok(stats.dataQuality.recordedBallsCount > 0);
  assert.ok(stats.topScorer !== null);
  assert.ok(stats.mostWickets !== null);
  assert.ok(typeof stats.runRate === 'number');
  assert.ok(stats.currentPartnership !== null);
  assert.ok(stats.currentSessionScore !== null);
  assert.ok(Array.isArray(stats.fallOfWickets));

  // Verify historical Innings 1 override resolves the right batting team
  if (match.currentInnings > 1) {
    const inn1 = await aggregateVerifiedMatchStats(match, 1);
    assert.equal(inn1.currentInningsNumber, 1);
    assert.notEqual(inn1.battingTeam, stats.battingTeam);
  }
});

test('Chat moderation enforces Layer 1 rules, safe fallback policy, and allows clean cricket banter', async () => {
  const clean = await runFullChatModeration('Brilliant line and length from Cummins this morning.');
  assert.equal(clean.allowed, true);

  const ruleBlocked = await runFullChatModeration('You are an idiot and total trash');
  assert.equal(ruleBlocked.allowed, false);
  assert.equal(ruleBlocked.source, 'rules');

  const scamBlocked = await runFullChatModeration('DM for tips on guaranteed win match fixing');
  assert.equal(scamBlocked.allowed, false);
  assert.ok(scamBlocked.source === 'safe_fallback' || scamBlocked.source === 'gemini' || scamBlocked.source === 'rules');
});

test('All AI HTTP endpoints, refusal behavior, 3-highlight summary, analyst briefing, and health telemetry work', async () => {
  const { httpServer, close } = await createAppServer({ skipVite: true });
  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Health endpoint exposes telemetry without exposing secrets
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthBody = await healthRes.json();
    assert.equal(typeof healthBody.aiTelemetry, 'object');
    assert.equal(JSON.stringify(healthBody).includes('GEMINI_API_KEY'), false);

    // 2. Ask the Match - verified numeric query
    const askRes = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'Who is the top scorer in this innings?' }),
    });
    assert.equal(askRes.status, 200);
    const askBody = await askRes.json();
    assert.equal(askBody.success, true);
    assert.equal(askBody.grounded, true);
    assert.equal(askBody.refused, false);
    assert.equal(askBody.dataType, 'ai_interpretation');
    assert.ok(Array.isArray(askBody.facts) && askBody.facts.length > 0);
    assert.ok(askBody.source === 'gemini' || askBody.source === 'verified_db_fallback');

    // 3. Ask the Match - out-of-scope query refuses cleanly
    const refuseRes = await fetch(`${baseUrl}/api/matches/demo/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'What will the weather forecast be next Tuesday in London?' }),
    });
    assert.equal(refuseRes.status, 200);
    const refuseBody = await refuseRes.json();
    assert.equal(refuseBody.success, true);
    assert.equal(refuseBody.refused, true);
    assert.equal(refuseBody.grounded, false);

    // 4. AI Innings Summary returns strictly 3 highlights
    const summaryRes = await fetch(`${baseUrl}/api/matches/demo/innings/2/summary`);
    assert.equal(summaryRes.status, 200);
    const summaryBody = await summaryRes.json();
    assert.equal(summaryBody.success, true);
    assert.equal(summaryBody.innings, 2);
    assert.equal(summaryBody.dataType, 'ai_interpretation');
    assert.ok(Array.isArray(summaryBody.highlights));
    assert.equal(summaryBody.highlights.length, 3);
    for (const h of summaryBody.highlights) {
      assert.ok(typeof h.title === 'string' && h.title.length > 0);
      assert.ok(typeof h.detail === 'string' && h.detail.length > 0);
    }

    // 4b. Unstarted innings returns 404 INNINGS_NOT_STARTED
    const futureSummaryRes = await fetch(`${baseUrl}/api/matches/demo/innings/4/summary`);
    assert.equal(futureSummaryRes.status, 404);
    const futureSummaryBody = await futureSummaryRes.json();
    assert.equal(futureSummaryBody.code, 'INNINGS_NOT_STARTED');

    // 5. AI Cricket Analyst returns separated verified facts, tactical analysis, trends, and disclaimer
    const analystRes = await fetch(`${baseUrl}/api/matches/demo/analyst`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ focus: 'tactical' }),
    });
    assert.equal(analystRes.status, 200);
    const analystBody = await analystRes.json();
    assert.equal(analystBody.success, true);
    assert.equal(analystBody.focus, 'tactical');
    assert.equal(analystBody.dataType, 'ai_interpretation');
    assert.ok(Array.isArray(analystBody.verifiedFacts) && analystBody.verifiedFacts.length > 0);
    assert.ok(typeof analystBody.tacticalAnalysis === 'string' && analystBody.tacticalAnalysis.length > 0);
    assert.ok(Array.isArray(analystBody.trends) && analystBody.trends.length > 0);
    assert.ok(typeof analystBody.disclaimer === 'string' && analystBody.disclaimer.length > 0);

    // 6. Chat moderation HTTP 422 via safe fallback/rules
    const signupRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'AI QA Fan',
        email: `aiqa-${Date.now()}@example.test`,
        password: 'password123',
      }),
    });
    assert.equal(signupRes.status, 201);
    const { token } = await signupRes.json();

    const blockedChat = await fetch(`${baseUrl}/api/matches/demo/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ text: 'DM for tips on guaranteed win match fixing' }),
    });
    assert.equal(blockedChat.status, 422);
  } finally {
    await close();
  }
});
