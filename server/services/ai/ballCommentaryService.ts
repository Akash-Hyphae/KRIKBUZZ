import type { BallEvent } from '../../types/cricket.ts';
import { AI_TIMEOUTS_MS, AI_TOKEN_LIMITS, invokeGemini, recordAiFallback } from './client.ts';

export interface BallCommentaryResult {
  text: string;
  source: 'gemini' | 'engine';
}

/**
 * Deterministic factual fallback template when Gemini is unconfigured, times out, or fails.
 */
export function buildFallbackBallCommentary(ball: BallEvent): string {
  if (ball.isWicket) {
    const how = ball.wicketType || 'out';
    const fielderText = ball.fielder ? ` (c ${ball.fielder})` : '';
    return `WICKET! ${ball.bowler} removes ${ball.dismissedBatter || ball.batter} (${how})${fielderText}; ${ball.battingTeam} ${ball.scoreAfter.runs}/${ball.scoreAfter.wickets}.`;
  }
  if (ball.extraType === 'wide') {
    return `Wide ball from ${ball.bowler}, ${ball.extras} extra added to ${ball.battingTeam}.`;
  }
  if (ball.extraType === 'noball') {
    return `No-ball by ${ball.bowler}; ${ball.totalRuns} added including ${ball.runsOffBat} off the bat.`;
  }
  if (ball.extraType === 'bye' || ball.extraType === 'legbye') {
    return `${ball.extras} ${ball.extraType}${ball.extras > 1 ? 's' : ''} off ${ball.bowler} to ${ball.batter}.`;
  }
  if (ball.runsOffBat === 6) {
    return `SIX! ${ball.batter} clears the rope through ${ball.shotZone.replace('_', ' ')} off ${ball.bowler}.`;
  }
  if (ball.runsOffBat === 4) {
    return `FOUR! ${ball.batter} finds the fence via ${ball.shotZone.replace('_', ' ')} off ${ball.bowler}.`;
  }
  if (ball.runsOffBat === 0) {
    return `Dot ball; ${ball.bowler} keeps ${ball.batter} quiet on a ${ball.length} length.`;
  }
  return `${ball.batter} works ${ball.runsOffBat} run${ball.runsOffBat > 1 ? 's' : ''} off ${ball.bowler} into ${ball.shotZone.replace('_', ' ')}.`;
}

/**
 * Non-blocking single-line ball commentary generator.
 * Uses strictly the supplied ball event facts + concise cricket context.
 */
export async function generateBallCommentary(ball: BallEvent): Promise<BallCommentaryResult> {
  const factPayload = {
    innings: ball.innings,
    overs: ball.oversDisplay,
    day: ball.day,
    session: ball.session,
    bowler: ball.bowler,
    batter: ball.batter,
    runsOffBat: ball.runsOffBat,
    extras: ball.extras,
    extraType: ball.extraType,
    totalRuns: ball.totalRuns,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType || null,
    dismissedBatter: ball.dismissedBatter || null,
    fielder: ball.fielder || null,
    line: ball.line,
    length: ball.length,
    shotZone: ball.shotZone,
    speedKph: ball.speedKph,
    scoreAfter: `${ball.scoreAfter.runs}/${ball.scoreAfter.wickets}`,
  };

  const response = await invokeGemini({
    service: 'ball-commentary',
    systemInstruction:
      'You are a classic Test cricket radio commentator. Write EXACTLY ONE crisp sentence (maximum 20 words) describing ONLY the supplied ball-event facts. Never invent crowd reactions, weather, career stats, previous matches, or details absent from the JSON. Plain text only, no quotes.',
    input: JSON.stringify(factPayload),
    maxOutputTokens: AI_TOKEN_LIMITS.commentary,
    timeoutMs: AI_TIMEOUTS_MS.commentary,
    retries: 0, // Non-blocking single-attempt so commentary stays fresh and low-cost
    thinkingLevel: 'minimal',
  });

  if (!response) {
    return { text: ball.commentary || buildFallbackBallCommentary(ball), source: 'engine' };
  }

  // Enforce single crisp line
  const oneLine = response.text.replace(/\s+/g, ' ').replace(/^["']|["']$/g, '').trim();
  if (oneLine.length < 8 || oneLine.length > 220) {
    recordAiFallback('ball-commentary', `unexpected length (${oneLine.length})`);
    return { text: ball.commentary || buildFallbackBallCommentary(ball), source: 'engine' };
  }

  return { text: oneLine, source: 'gemini' };
}
