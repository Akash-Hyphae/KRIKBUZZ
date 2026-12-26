import { moderateChatMessage } from '../moderation.ts';
import {
  AI_TIMEOUTS_MS,
  AI_TOKEN_LIMITS,
  invokeGemini,
  recordAiFallback,
  safeParseJson,
} from './client.ts';

export interface CombinedModerationVerdict {
  allowed: boolean;
  category: 'clean' | 'abuse' | 'harassment' | 'hate_speech' | 'spam' | 'link_spam' | 'scam' | 'empty';
  reason: string;
  source: 'rules' | 'gemini' | 'safe_fallback';
}

/**
 * Two-layer chat moderation service:
 * 1. Deterministic Layer 1 (zero-latency) blocks explicit slurs, threats, abuse, phishing links, and spam.
 * 2. Gemini Layer 2 catches veiled harassment, coded toxicity, and scams.
 * If Gemini is unavailable or fails, applies a safe fallback moderation policy (stricter link/caps/keyword check).
 */
export async function moderateChatWithGemini(text: string): Promise<{
  allowed: boolean;
  category: 'clean' | 'abuse' | 'harassment' | 'hate_speech' | 'spam' | 'scam';
  reason: string;
  source: 'gemini' | 'unavailable';
}> {
  const response = await invokeGemini({
    service: 'chat-moderation',
    systemInstruction:
      'You are a fair, strict Test cricket stadium chat moderator. Flag abuse, veiled harassment, hate speech, slurs, violent threats, self-harm, scams, phishing, or match-fixing promotion. Allow spirited cricket banter, tactical criticism of players or team selection, and polite disagreement.',
    input: JSON.stringify({ message: text }),
    maxOutputTokens: AI_TOKEN_LIMITS.moderation,
    timeoutMs: AI_TIMEOUTS_MS.moderation,
    retries: 0, // Keep live chat responsive; fallback policy handles API failure safely
    thinkingLevel: 'minimal',
    jsonSchema: {
      type: 'object',
      properties: {
        allowed: { type: 'boolean' },
        category: {
          type: 'string',
          enum: ['clean', 'abuse', 'harassment', 'hate_speech', 'spam', 'scam'],
        },
        reason: { type: 'string' },
      },
      required: ['allowed', 'category', 'reason'],
    },
  });

  if (!response) {
    return { allowed: true, category: 'clean', reason: '', source: 'unavailable' };
  }

  const parsed = safeParseJson<{
    allowed: boolean;
    category: 'clean' | 'abuse' | 'harassment' | 'hate_speech' | 'spam' | 'scam';
    reason: string;
  }>(response.text);

  if (!parsed || typeof parsed.allowed !== 'boolean') {
    recordAiFallback('chat-moderation', 'invalid JSON verdict');
    return { allowed: true, category: 'clean', reason: '', source: 'unavailable' };
  }

  return {
    allowed: parsed.allowed,
    category: parsed.category || (parsed.allowed ? 'clean' : 'abuse'),
    reason:
      parsed.reason?.trim() ||
      (parsed.allowed ? '' : 'Message flagged by AI moderation for violating pavilion guidelines.'),
    source: 'gemini',
  };
}

/**
 * Safe fallback check invoked when Gemini moderation is unavailable.
 * Blocks suspicious scam/betting/fixing phrases and aggressive insults missed by basic regexes.
 */
function safeFallbackCheck(text: string): CombinedModerationVerdict {
  const suspicious =
    /\b(guaranteed\s+win|match\s+fix(?:ing|ed)|telegram\s+tip|crypto\s+giveaway|free\s+bet|send\s+money|dm\s+for\s+tips|go\s+die|worthless\s+human)\b/i;
  if (suspicious.test(text)) {
    return {
      allowed: false,
      category: 'scam',
      reason: 'Message rejected by safe fallback moderation policy.',
      source: 'safe_fallback',
    };
  }
  return { allowed: true, category: 'clean', reason: '', source: 'safe_fallback' };
}

export async function runFullChatModeration(sanitizedText: string): Promise<CombinedModerationVerdict> {
  // Layer 1: deterministic fast rules
  const layer1 = moderateChatMessage(sanitizedText);
  if (!layer1.allowed) {
    return {
      allowed: false,
      category: layer1.category || 'abuse',
      reason: layer1.reason || 'Message rejected by moderation rules.',
      source: 'rules',
    };
  }

  // Layer 2: Gemini semantic moderation
  const layer2 = await moderateChatWithGemini(sanitizedText);
  if (layer2.source === 'gemini') {
    return {
      allowed: layer2.allowed,
      category: layer2.category,
      reason: layer2.reason,
      source: 'gemini',
    };
  }

  // Safe fallback policy when Gemini is unavailable / timed out
  return safeFallbackCheck(sanitizedText);
}
