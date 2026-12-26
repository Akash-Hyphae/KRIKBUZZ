import {
  AI_TIMEOUTS_MS,
  AI_TOKEN_LIMITS,
  DEFAULT_MODEL,
  invokeGemini,
  recordAiFallback,
  safeParseJson,
} from './client.ts';
import type { VerifiedMatchStats } from './matchAggregation.ts';

export interface InningsHighlight {
  title: string;
  detail: string;
  citedSeqs: number[];
}

export interface InningsSummaryResponse {
  matchId: string;
  innings: 1 | 2 | 3 | 4;
  battingTeam: string;
  score: string;
  overs: string;
  highlights: InningsHighlight[];
  dataType: 'ai_interpretation';
  aggregationSource: VerifiedMatchStats['source'];
  source: 'gemini' | 'verified_db_fallback';
  model: string;
  generatedAt: string;
}

function buildFallbackHighlights(stats: VerifiedMatchStats): InningsHighlight[] {
  const list: InningsHighlight[] = [];

  if (stats.topScorer) {
    list.push({
      title: `${stats.topScorer.name} anchors the innings`,
      detail: `Scored ${stats.topScorer.runs} off ${stats.topScorer.balls} balls (${stats.topScorer.fours} fours, ${stats.topScorer.sixes} sixes, SR ${stats.topScorer.strikeRate}).`,
      citedSeqs: [],
    });
  } else {
    list.push({
      title: `${stats.battingTeam} innings underway`,
      detail: `Currently ${stats.score} in ${stats.overs} overs at a run rate of ${stats.runRate}.`,
      citedSeqs: [],
    });
  }

  if (stats.mostWickets && stats.mostWickets.wickets > 0) {
    list.push({
      title: `${stats.mostWickets.name} leads the attack`,
      detail: `Claimed ${stats.mostWickets.wickets}/${stats.mostWickets.runs} across ${stats.mostWickets.overs} overs (economy ${stats.mostWickets.economy}).`,
      citedSeqs: stats.fallOfWickets.slice(-2).map((f) => f.seq),
    });
  } else {
    list.push({
      title: `Scoring tempo at ${stats.runRate} RPO`,
      detail: `${stats.battingTeam} stand at ${stats.score} (${stats.overs} overs) with ${stats.extras.total} extras conceded.`,
      citedSeqs: [],
    });
  }

  if (stats.fallOfWickets.length > 0) {
    const last = stats.fallOfWickets[stats.fallOfWickets.length - 1];
    list.push({
      title: `Key breakthrough at ${last.score}`,
      detail: `${last.batter} departed (${last.dismissalText}) at ${last.overs} overs.`,
      citedSeqs: [last.seq],
    });
  } else if (stats.currentPartnership) {
    const p = stats.currentPartnership;
    list.push({
      title: `Unbroken stand worth ${p.runs}`,
      detail: `${p.batters[0]} and ${p.batters[1]} have added ${p.runs} runs off ${p.balls} deliveries.`,
      citedSeqs: [],
    });
  } else {
    list.push({
      title: `Extras & discipline summary`,
      detail: `Bowling side conceded ${stats.extras.total} extras (wd ${stats.extras.wides}, nb ${stats.extras.noballs}, b ${stats.extras.byes}, lb ${stats.extras.legbyes}).`,
      citedSeqs: [],
    });
  }

  return list.slice(0, 3);
}

/**
 * Generates strictly 3 grounded highlights from stored innings statistics.
 */
export async function generateInningsSummary(
  stats: VerifiedMatchStats
): Promise<InningsSummaryResponse> {
  const response = await invokeGemini({
    service: 'innings-summary',
    systemInstruction:
      'You are a Test cricket editor producing an official innings summary. Write EXACTLY 3 concise highlights using ONLY the supplied innings statistics JSON. Every number, player name, and score MUST match the JSON verbatim. Never invent weather, crowd mood, or career milestones.',
    input: JSON.stringify({
      innings: stats.currentInningsNumber,
      battingTeam: stats.battingTeam,
      bowlingTeam: stats.bowlingTeam,
      score: stats.score,
      overs: stats.overs,
      runRate: stats.runRate,
      extras: stats.extras,
      topScorer: stats.topScorer,
      mostWickets: stats.mostWickets,
      currentPartnership: stats.currentPartnership,
      fallOfWickets: stats.fallOfWickets,
      batting: stats.batting.slice(0, 6),
      bowling: stats.bowling.slice(0, 5),
    }),
    maxOutputTokens: AI_TOKEN_LIMITS.inningsSummary,
    timeoutMs: AI_TIMEOUTS_MS.inningsSummary,
    retries: 1,
    thinkingLevel: 'low',
    jsonSchema: {
      type: 'object',
      properties: {
        highlights: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              detail: { type: 'string' },
              citedSeqs: { type: 'array', items: { type: 'integer' } },
            },
            required: ['title', 'detail', 'citedSeqs'],
          },
        },
      },
      required: ['highlights'],
    },
  });

  if (!response) {
    return {
      matchId: stats.matchId,
      innings: stats.currentInningsNumber,
      battingTeam: stats.battingTeam,
      score: stats.score,
      overs: stats.overs,
      highlights: buildFallbackHighlights(stats),
      dataType: 'ai_interpretation',
      aggregationSource: stats.source,
      source: 'verified_db_fallback',
      model: 'db-summary-fallback',
      generatedAt: new Date().toISOString(),
    };
  }

  const parsed = safeParseJson<{ highlights: InningsHighlight[] }>(response.text);
  if (!parsed || !Array.isArray(parsed.highlights) || parsed.highlights.length === 0) {
    recordAiFallback('innings-summary', 'invalid JSON highlights');
    return {
      matchId: stats.matchId,
      innings: stats.currentInningsNumber,
      battingTeam: stats.battingTeam,
      score: stats.score,
      overs: stats.overs,
      highlights: buildFallbackHighlights(stats),
      dataType: 'ai_interpretation',
      aggregationSource: stats.source,
      source: 'verified_db_fallback',
      model: 'db-summary-fallback',
      generatedAt: new Date().toISOString(),
    };
  }

  const safeHighlights = parsed.highlights.slice(0, 3).map((h) => ({
    title: String(h.title || '').trim(),
    detail: String(h.detail || '').trim(),
    citedSeqs: Array.isArray(h.citedSeqs)
      ? h.citedSeqs.filter((n) => Number.isInteger(n) && n >= 1 && n <= stats.latestSeq)
      : [],
  }));

  return {
    matchId: stats.matchId,
    innings: stats.currentInningsNumber,
    battingTeam: stats.battingTeam,
    score: stats.score,
    overs: stats.overs,
    highlights: safeHighlights.length === 3 ? safeHighlights : buildFallbackHighlights(stats),
    dataType: 'ai_interpretation',
    aggregationSource: stats.source,
    source: 'gemini',
    model: DEFAULT_MODEL,
    generatedAt: new Date().toISOString(),
  };
}
