import {
  AI_TIMEOUTS_MS,
  AI_TOKEN_LIMITS,
  DEFAULT_MODEL,
  invokeGemini,
  recordAiFallback,
  safeParseJson,
} from './client.ts';
import type { VerifiedMatchStats } from './matchAggregation.ts';

export type AnalystFocus = 'situation' | 'batting' | 'bowling' | 'tactical';

export interface CricketAnalystResponse {
  focus: AnalystFocus;
  headline: string;
  verifiedFacts: string[];
  tacticalAnalysis: string;
  trends: string[];
  disclaimer: string;
  dataType: 'ai_interpretation';
  aggregationSource: VerifiedMatchStats['source'];
  source: 'gemini' | 'verified_db_fallback';
  model: string;
  generatedAt: string;
}

const ANALYST_DISCLAIMER =
  'AI tactical interpretation derived strictly from verified match records. Hypothetical viewpoints are not official match facts.';

function buildFallbackAnalyst(
  stats: VerifiedMatchStats,
  focus: AnalystFocus
): CricketAnalystResponse {
  const facts: string[] = [
    `${stats.battingTeam} ${stats.score} in ${stats.overs} overs (RR ${stats.runRate})`,
  ];
  if (stats.topScorer) {
    facts.push(
      `Top scorer: ${stats.topScorer.name} ${stats.topScorer.runs} (${stats.topScorer.balls})`
    );
  }
  if (stats.mostWickets) {
    facts.push(
      `Leading bowler: ${stats.mostWickets.name} ${stats.mostWickets.wickets}/${stats.mostWickets.runs} (${stats.mostWickets.overs} ov)`
    );
  }
  if (stats.currentPartnership) {
    facts.push(
      `Current partnership: ${stats.currentPartnership.runs} runs (${stats.currentPartnership.balls} balls)`
    );
  }

  return {
    focus,
    headline: `${stats.battingTeam} ${stats.score} — ${focus.charAt(0).toUpperCase() + focus.slice(1)} Briefing`,
    verifiedFacts: facts,
    tacticalAnalysis:
      stats.runRate >= 4
        ? `${stats.battingTeam} are scoring briskly at ${stats.runRate} RPO, applying pressure back onto ${stats.bowlingTeam}'s attack.`
        : `${stats.bowlingTeam} are keeping the scoring rate measured at ${stats.runRate} RPO, creating pressure through sustained discipline.`,
    trends: [
      stats.extras.total > 8
        ? `${stats.extras.total} extras conceded have lifted the batting total.`
        : `Extras remain controlled at ${stats.extras.total}.`,
      stats.fallOfWickets.length > 0
        ? `${stats.fallOfWickets.length} wicket${stats.fallOfWickets.length === 1 ? '' : 's'} fallen so far in Innings ${stats.currentInningsNumber}.`
        : 'No wickets fallen in the current innings so far.',
    ],
    disclaimer: ANALYST_DISCLAIMER,
    dataType: 'ai_interpretation',
    aggregationSource: stats.source,
    source: 'verified_db_fallback',
    model: 'db-analyst-fallback',
    generatedAt: new Date().toISOString(),
  };
}

/**
 * AI Cricket Analyst service explaining match situations, player performance, and tactical trends.
 * Explicitly separates verified database facts from AI interpretation.
 */
export async function analyzeMatchWithAI(
  stats: VerifiedMatchStats,
  focus: AnalystFocus = 'situation',
  question?: string
): Promise<CricketAnalystResponse> {
  const response = await invokeGemini({
    service: 'cricket-analyst',
    systemInstruction: `You are KRIKBUZZ Cricket Analyst, a calm, authoritative Test cricket strategist.
Use ONLY the supplied verified match statistics JSON.
CRITICAL SEPARATION RULES:
1. "verifiedFacts": 3–4 short strings containing ONLY exact statistics from the JSON.
2. "tacticalAnalysis": 2–3 crisp sentences explaining the match situation, player performance, or tactical edge implied by those numbers. Never invent pitch weather, crowd noise, historical averages, or future results as facts.
3. "trends": 2–3 concise trend observations grounded in the numbers (e.g., scoring tempo, extras, bowling economy, wicket timing).
4. Never present hypothetical scenarios as actual match data.`,
    input: JSON.stringify({
      focus,
      question: question?.trim() || null,
      stats: {
        title: stats.title,
        day: stats.day,
        session: stats.session,
        innings: stats.currentInningsNumber,
        battingTeam: stats.battingTeam,
        bowlingTeam: stats.bowlingTeam,
        score: stats.score,
        overs: stats.overs,
        runRate: stats.runRate,
        target: stats.target,
        runsNeeded: stats.runsNeeded,
        extras: stats.extras,
        topScorer: stats.topScorer,
        mostWickets: stats.mostWickets,
        currentPartnership: stats.currentPartnership,
        currentSessionScore: stats.currentSessionScore,
        fallOfWickets: stats.fallOfWickets.slice(-5),
        batting: stats.batting.slice(0, 6),
        bowling: stats.bowling.slice(0, 5),
        previousInnings: stats.previousInnings,
      },
    }),
    maxOutputTokens: AI_TOKEN_LIMITS.analyst,
    timeoutMs: AI_TIMEOUTS_MS.analyst,
    retries: 1,
    thinkingLevel: 'low',
    jsonSchema: {
      type: 'object',
      properties: {
        headline: { type: 'string' },
        verifiedFacts: { type: 'array', items: { type: 'string' } },
        tacticalAnalysis: { type: 'string' },
        trends: { type: 'array', items: { type: 'string' } },
      },
      required: ['headline', 'verifiedFacts', 'tacticalAnalysis', 'trends'],
    },
  });

  if (!response) {
    return buildFallbackAnalyst(stats, focus);
  }

  const parsed = safeParseJson<{
    headline: string;
    verifiedFacts: string[];
    tacticalAnalysis: string;
    trends: string[];
  }>(response.text);

  if (!parsed || !parsed.tacticalAnalysis) {
    recordAiFallback('cricket-analyst', 'invalid JSON analyst output');
    return buildFallbackAnalyst(stats, focus);
  }

  return {
    focus,
    headline: String(parsed.headline || `${stats.battingTeam} ${stats.score}`).trim(),
    verifiedFacts: Array.isArray(parsed.verifiedFacts)
      ? parsed.verifiedFacts.slice(0, 5).map(String)
      : [],
    tacticalAnalysis: String(parsed.tacticalAnalysis).trim(),
    trends: Array.isArray(parsed.trends) ? parsed.trends.slice(0, 4).map(String) : [],
    disclaimer: ANALYST_DISCLAIMER,
    dataType: 'ai_interpretation',
    aggregationSource: stats.source,
    source: 'gemini',
    model: DEFAULT_MODEL,
    generatedAt: new Date().toISOString(),
  };
}
