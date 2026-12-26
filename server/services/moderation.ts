// Server-side chat rate limiting (5 messages per 10 seconds per user) and abuse moderation.

const RATE_LIMIT_MAX = 5;
const RATE_LIMIT_WINDOW_MS = 10_000;

const userMessageTimestamps = new Map<string, number[]>();

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
}

export function checkChatRateLimit(userId: string, now = Date.now()): RateLimitResult {
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  const history = (userMessageTimestamps.get(userId) || []).filter((ts) => ts > cutoff);

  if (history.length >= RATE_LIMIT_MAX) {
    const oldestInWindow = history[0];
    const retryAfterMs = Math.max(250, oldestInWindow + RATE_LIMIT_WINDOW_MS - now);
    userMessageTimestamps.set(userId, history);
    return {
      allowed: false,
      remaining: 0,
      retryAfterMs,
    };
  }

  history.push(now);
  userMessageTimestamps.set(userId, history);
  return {
    allowed: true,
    remaining: Math.max(0, RATE_LIMIT_MAX - history.length),
    retryAfterMs: 0,
  };
}

export function resetChatRateLimit(userId?: string): void {
  if (userId) {
    userMessageTimestamps.delete(userId);
  } else {
    userMessageTimestamps.clear();
  }
}

export interface ModerationResult {
  allowed: boolean;
  reason?: string;
  category?: 'abuse' | 'harassment' | 'spam' | 'link_spam' | 'empty';
}

// Comprehensive normalized moderation patterns covering slurs, violent threats, direct abuse, and phishing spam.
const ABUSIVE_PATTERNS: Array<{ pattern: RegExp; category: ModerationResult['category']; reason: string }> = [
  {
    pattern: /\b(idiot|moron|stupid|dumbass|asshole|bastard|bitch|fuck(?:ing|er|off)?|shit(?:ty|head)?|cunt|dickhead|loser\s+trash|retard(?:ed)?|scum(?:bag)?)\b/i,
    category: 'abuse',
    reason: 'Message contains abusive or profane language and was rejected by moderation.',
  },
  {
    pattern: /\b(kill\s+yourself|kys|die\s+in\s+a|i\s+will\s+kill|hope\s+you\s+die|burn\s+in\s+hell|murder\s+you)\b/i,
    category: 'harassment',
    reason: 'Message contains threatening or harassing language and was rejected by moderation.',
  },
  {
    pattern: /\b(nigger|faggot|kike|chink|paki|spic)\b/i,
    category: 'harassment',
    reason: 'Message contains hate speech and was rejected by moderation.',
  },
  {
    pattern: /(https?:\/\/[^\s]+|www\.[^\s]+|bit\.ly\/|t\.me\/|tinyurl\.com\/)/i,
    category: 'link_spam',
    reason: 'External links are not permitted in match chat to protect fans from spam.',
  },
  {
    pattern: /(.)\1{9,}/i,
    category: 'spam',
    reason: 'Message appears to be repetitive character spam.',
  },
];

/**
 * Sanitizes fan chat input server-side: removes control/zero-width chars, strips HTML tags,
 * collapses excessive whitespace, and caps length at 400 characters.
 */
export function sanitizeChatMessage(rawText: string): string {
  return String(rawText ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\uFEFF]/g, '')
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 400);
}

export function moderateChatMessage(rawText: string): ModerationResult {
  const cleaned = sanitizeChatMessage(rawText);
  if (!cleaned) {
    return {
      allowed: false,
      category: 'empty',
      reason: 'Chat message cannot be empty.',
    };
  }

  // Normalize common leetspeak evasions for abuse checking
  const normalized = cleaned
    .toLowerCase()
    .replaceAll('@', 'a')
    .replaceAll('0', 'o')
    .replaceAll('1', 'i')
    .replaceAll('3', 'e')
    .replaceAll('$', 's')
    .replaceAll('*', '');

  for (const rule of ABUSIVE_PATTERNS) {
    if (rule.pattern.test(cleaned) || rule.pattern.test(normalized)) {
      return {
        allowed: false,
        category: rule.category,
        reason: rule.reason,
      };
    }
  }

  // Detect shouting spam (long all-caps strings)
  const lettersOnly = cleaned.replace(/[^a-zA-Z]/g, '');
  if (lettersOnly.length >= 24 && lettersOnly === lettersOnly.toUpperCase()) {
    return {
      allowed: false,
      category: 'spam',
      reason: 'Please avoid posting long messages in all capital letters.',
    };
  }

  return { allowed: true };
}
