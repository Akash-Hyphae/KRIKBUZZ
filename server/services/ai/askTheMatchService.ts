import {
  AI_TIMEOUTS_MS,
  AI_TOKEN_LIMITS,
  DEFAULT_MODEL,
  invokeGemini,
  recordAiFallback,
  safeParseJson,
} from './client.ts';
import type { VerifiedMatchStats } from './matchAggregation.ts';

export interface AskTheMatchResponse {
  answer: string;
  facts: string[];
  analysis: string | null;
  grounded: boolean;
  refused: boolean;
  citedSeqs: number[];
  dataType: 'ai_interpretation';
  aggregationSource: VerifiedMatchStats['source'];
  source: 'gemini' | 'verified_db_fallback';
  model: string;
  provenanceNote: string;
  dataTimestamp?: string;
}

/**
 * Deterministic fallback answering direct factual/numeric queries strictly from aggregated DB stats
 * when Gemini is unconfigured, slow, or unavailable. Refuses anything outside recorded match data.
 */
function buildDeterministicDbAnswer(
  question: string,
  stats: VerifiedMatchStats
): AskTheMatchResponse {
  const q = question.toLowerCase();
  const base = {
    dataType: 'ai_interpretation' as const,
    aggregationSource: stats.source,
    source: 'verified_db_fallback' as const,
    model: 'db-aggregation-fallback',
    provenanceNote:
      'Answered directly from verified KRIKBUZZ database aggregations (Gemini currently unavailable).',
    dataTimestamp: new Date().toISOString(),
  };

  if (/\b(top scorer|highest scorer|most runs|leading batter|best batter)\b/.test(q) && stats.topScorer) {
    const t = stats.topScorer;
    return {
      ...base,
      answer: `${t.name} is the top scorer in Innings ${stats.currentInningsNumber} with ${t.runs} runs off ${t.balls} balls (${t.fours} fours, ${t.sixes} sixes, SR ${t.strikeRate}).`,
      facts: [
        `${t.name}: ${t.runs} (${t.balls}), 4s: ${t.fours}, 6s: ${t.sixes}, SR: ${t.strikeRate}, ${t.status}`,
      ],
      analysis: null,
      grounded: true,
      refused: false,
      citedSeqs: [],
    };
  }

  if (/\b(most wickets|leading wicket|top bowler|best bowler|wickets taken)\b/.test(q) && stats.mostWickets) {
    const b = stats.mostWickets;
    return {
      ...base,
      answer: `${b.name} leads the bowling in Innings ${stats.currentInningsNumber} with ${b.wickets} wicket${b.wickets === 1 ? '' : 's'} for ${b.runs} runs in ${b.overs} overs (economy ${b.economy}).`,
      facts: [
        `${b.name}: ${b.wickets}/${b.runs} in ${b.overs} overs (maidens: ${b.maidens}, econ: ${b.economy})`,
      ],
      analysis: null,
      grounded: true,
      refused: false,
      citedSeqs: [],
    };
  }

  if (/\b(run rate|crr|scoring rate)\b/.test(q)) {
    return {
      ...base,
      answer: `${stats.battingTeam} are scoring at ${stats.runRate} runs per over (${stats.score} in ${stats.overs} overs).`,
      facts: [
        `Score: ${stats.battingTeam} ${stats.score} (${stats.overs} ov), CRR: ${stats.runRate}`,
      ],
      analysis: null,
      grounded: true,
      refused: false,
      citedSeqs: [],
    };
  }

  if (/\b(partnership|stand)\b/.test(q) && stats.currentPartnership) {
    const p = stats.currentPartnership;
    return {
      ...base,
      answer: `The current/latest recorded partnership between ${p.batters[0]} and ${p.batters[1]} stands at ${p.runs} runs off ${p.balls} balls.`,
      facts: [`${p.batters[0]} & ${p.batters[1]}: ${p.runs} runs (${p.balls} balls)`],
      analysis: null,
      grounded: true,
      refused: false,
      citedSeqs: [],
    };
  }

  if (/\b(session|session score)\b/.test(q) && stats.currentSessionScore) {
    const s = stats.currentSessionScore;
    return {
      ...base,
      answer: `In ${s.label}, ${stats.battingTeam} have added ${s.runs} runs for ${s.wickets} wicket${s.wickets === 1 ? '' : 's'} across ${s.overs} overs (RR ${s.runRate}).`,
      facts: [`${s.label}: ${s.runs}/${s.wickets} in ${s.overs} overs (RR ${s.runRate})`],
      analysis: null,
      grounded: true,
      refused: false,
      citedSeqs: [],
    };
  }

  if (/\b(fall of wickets|fow|last wicket|wickets fell)\b/.test(q)) {
    if (stats.fallOfWickets.length === 0) {
      return {
        ...base,
        answer: `No wickets have fallen yet in Innings ${stats.currentInningsNumber} (${stats.battingTeam} ${stats.score}).`,
        facts: [`Innings ${stats.currentInningsNumber}: ${stats.score} (${stats.overs} ov)`],
        analysis: null,
        grounded: true,
        refused: false,
        citedSeqs: [],
      };
    }
    const last = stats.fallOfWickets[stats.fallOfWickets.length - 1];
    return {
      ...base,
      answer: `${stats.fallOfWickets.length} wicket${stats.fallOfWickets.length === 1 ? '' : 's'} have fallen in Innings ${stats.currentInningsNumber}. The most recent was ${last.batter} (${last.dismissalText}) at ${last.score} (${last.overs} overs).`,
      facts: stats.fallOfWickets.map(
        (f) => `${f.wicketNumber}-${f.score} (${f.batter}, ${f.overs} ov)`
      ),
      analysis: null,
      grounded: true,
      refused: false,
      citedSeqs: stats.fallOfWickets.map((f) => f.seq),
    };
  }

  if (/\b(score|status|extras)\b/.test(q)) {
    return {
      ...base,
      answer: `${stats.battingTeam} are ${stats.score} in ${stats.overs} overs (RR ${stats.runRate}), with ${stats.extras.total} extras (wd ${stats.extras.wides}, nb ${stats.extras.noballs}, b ${stats.extras.byes}, lb ${stats.extras.legbyes}).`,
      facts: [
        `Score: ${stats.battingTeam} ${stats.score} (${stats.overs} ov)`,
        `Extras: ${stats.extras.total} (wd ${stats.extras.wides}, nb ${stats.extras.noballs}, b ${stats.extras.byes}, lb ${stats.extras.legbyes})`,
      ],
      analysis: null,
      grounded: true,
      refused: false,
      citedSeqs: [],
    };
  }

  return {
    ...base,
    answer:
      'The available match data does not contain enough information to answer this question accurately.',
    facts: [],
    analysis: null,
    grounded: false,
    refused: true,
    citedSeqs: [],
  };
}

/**
 * Ask the Match service powered by verified DB aggregations + Gemini Interactions API.
 * Strictly separates factual DB outputs from AI interpretation and refuses unknown queries.
 */
export async function askTheMatch(
  question: string,
  stats: VerifiedMatchStats
): Promise<AskTheMatchResponse> {
  const response = await invokeGemini({
    service: 'ask-the-match',
    systemInstruction: `You are KRIKBUZZ Ask-the-Match, a strict database-grounded Test cricket assistant.
Answer using ONLY the verified aggregated match statistics JSON supplied below.
CRITICAL RULES:
1. NEVER invent or estimate numbers. For numeric questions (runs, wickets, run rate, partnership, session score, extras, fall of wickets), quote the EXACT numbers from the JSON.
2. Separate verified facts from optional analysis:
   - Put exact verified figures in "facts" (short factual strings).
   - Put brief tactical/contextual interpretation (if relevant) in "analysis" (or "" if purely factual).
3. If the requested information is NOT in the JSON (e.g., future winners, career stats, weather forecast, injuries, unlisted players), set "refused": true, "grounded": false, "facts": [], "analysis": "", "citedSeqs": [], and set "answer" to EXACTLY: "The available match data does not contain enough information to answer this question accurately."
4. Include relevant delivery seq numbers in "citedSeqs" when citing specific deliveries or wickets.`,
    input: `VERIFIED MATCH AGGREGATIONS:\n${JSON.stringify(stats)}\n\nQUESTION: ${question}`,
    maxOutputTokens: AI_TOKEN_LIMITS.askTheMatch,
    timeoutMs: AI_TIMEOUTS_MS.askTheMatch,
    retries: 1,
    thinkingLevel: 'low',
    jsonSchema: {
      type: 'object',
      properties: {
        answer: { type: 'string' },
        facts: { type: 'array', items: { type: 'string' } },
        analysis: { type: 'string' },
        grounded: { type: 'boolean' },
        refused: { type: 'boolean' },
        citedSeqs: { type: 'array', items: { type: 'integer' } },
      },
      required: ['answer', 'facts', 'analysis', 'grounded', 'refused', 'citedSeqs'],
    },
  });

  if (!response) {
    return buildDeterministicDbAnswer(question, stats);
  }

  const parsed = safeParseJson<{
    answer: string;
    facts: string[];
    analysis: string;
    grounded: boolean;
    refused: boolean;
    citedSeqs: number[];
  }>(response.text);

  if (!parsed || typeof parsed.answer !== 'string') {
    recordAiFallback('ask-the-match', 'invalid JSON response');
    return buildDeterministicDbAnswer(question, stats);
  }

  const safeSeqs = Array.isArray(parsed.citedSeqs)
    ? parsed.citedSeqs.filter((n) => Number.isInteger(n) && n >= 1 && n <= stats.latestSeq)
    : [];

  return {
    answer: parsed.answer.trim(),
    facts: Array.isArray(parsed.facts) ? parsed.facts.slice(0, 6).map(String) : [],
    analysis: parsed.analysis?.trim() ? parsed.analysis.trim() : null,
    grounded: Boolean(parsed.grounded && !parsed.refused),
    refused: Boolean(parsed.refused),
    citedSeqs: safeSeqs,
    dataType: 'ai_interpretation',
    aggregationSource: stats.source,
    source: 'gemini',
    model: DEFAULT_MODEL,
    provenanceNote: 'Numbers verified via database aggregation before composition.',
    dataTimestamp: new Date().toISOString(),
  };
}
