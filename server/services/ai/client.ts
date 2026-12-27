import { GoogleGenAI } from '@google/genai';
import { env } from '../../config/env.ts';

export type GeminiModelName = 'gemini-helium';

export const DEFAULT_MODEL: GeminiModelName = 'gemini-helium';

// Soft safety token budgets (Gemini thinking tokens share max_output_tokens, so keep comfortable headroom
// and enforce crisp prose length in system_instruction).
export const AI_TOKEN_LIMITS = {
  commentary: 160,
  moderation: 220,
  askTheMatch: 900,
  inningsSummary: 700,
  analyst: 1100,
} as const;

export const AI_TIMEOUTS_MS = {
  commentary: 3000,
  moderation: 1200,
  askTheMatch: 8000,
  inningsSummary: 7000,
  analyst: 9000,
} as const;

export interface AiCallMetrics {
  calls: number;
  successes: number;
  failures: number;
  timeouts: number;
  retries: number;
  fallbacks: number;
  lastError: string | null;
  lastLatencyMs: number | null;
}

const metricsByService: Record<string, AiCallMetrics> = {};

function ensureMetrics(service: string): AiCallMetrics {
  if (!metricsByService[service]) {
    metricsByService[service] = {
      calls: 0,
      successes: 0,
      failures: 0,
      timeouts: 0,
      retries: 0,
      fallbacks: 0,
      lastError: null,
      lastLatencyMs: null,
    };
  }
  return metricsByService[service];
}

let sharedClient: GoogleGenAI | null = null;
let cachedKey = '';

export function isGeminiConfigured(): boolean {
  return Boolean((process.env.GEMINI_API_KEY || env.geminiApiKey || '').trim());
}

/**
 * Returns a shared server-side GoogleGenAI client configured with the required User-Agent header.
 * Never imports or exposes GEMINI_API_KEY to frontend bundles.
 */
export function getGeminiClient(): GoogleGenAI | null {
  const key = (process.env.GEMINI_API_KEY || env.geminiApiKey || '').trim();
  if (!key) return null;
  if (!sharedClient || cachedKey !== key) {
    cachedKey = key;
    sharedClient = new GoogleGenAI({
      apiKey: key,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return sharedClient;
}

export function recordAiFallback(service: string, reason: string): void {
  const m = ensureMetrics(service);
  m.fallbacks += 1;
  m.lastError = reason;
  console.warn(`[ai:${service}] fallback triggered: ${reason}`);
}

export const AI_MAX_CONCURRENCY = 3;
export const AI_MAX_QUEUE_SIZE = 40;

let aiInFlight = 0;
let aiDropped = 0;
const aiWaitQueue: Array<() => void> = [];

function acquireAiSlot(): Promise<boolean> {
  if (aiInFlight < AI_MAX_CONCURRENCY) {
    aiInFlight += 1;
    return Promise.resolve(true);
  }
  if (aiWaitQueue.length >= AI_MAX_QUEUE_SIZE) {
    aiDropped += 1;
    return Promise.resolve(false);
  }
  return new Promise<boolean>((resolve) => {
    aiWaitQueue.push(() => {
      aiInFlight += 1;
      resolve(true);
    });
  });
}

function releaseAiSlot(): void {
  aiInFlight = Math.max(0, aiInFlight - 1);
  const next = aiWaitQueue.shift();
  if (next) next();
}

export function getAiQueueMetrics() {
  return {
    inFlight: aiInFlight,
    queued: aiWaitQueue.length,
    dropped: aiDropped,
    maxConcurrency: AI_MAX_CONCURRENCY,
    maxQueueSize: AI_MAX_QUEUE_SIZE,
  };
}

export function getAiTelemetry(): Record<string, AiCallMetrics> {
  return structuredClone(metricsByService);
}

interface InvokeOptions {
  service: string;
  systemInstruction: string;
  input: string;
  maxOutputTokens: number;
  timeoutMs: number;
  retries?: number;
  thinkingLevel?: 'minimal' | 'low' | 'medium';
  jsonSchema?: Record<string, unknown>;
}

/**
 * Unified server-side Gemini Interactions API invoker with:
 * - Bounded per-service timeout (clearable timer, zero handle leaks)
 * - Exponential backoff retry for transient errors
 * - Token cap & thinking level controls
 * - Structured operational logging & metrics (never logs API keys or raw PII)
 */
export async function invokeGemini(opts: InvokeOptions): Promise<{
  text: string;
  model: GeminiModelName;
  latencyMs: number;
} | null> {
  const client = getGeminiClient();
  const m = ensureMetrics(opts.service);

  if (!client) {
    recordAiFallback(opts.service, 'AI API key not configured');
    return null;
  }

  const acquired = await acquireAiSlot();
  if (!acquired) {
    recordAiFallback(opts.service, `AI queue full (${AI_MAX_QUEUE_SIZE})`);
    return null;
  }

  try {
    const maxAttempts = 1 + Math.max(0, Math.min(2, opts.retries ?? 1));
    const startedAt = Date.now();

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      m.calls += 1;
      let timeoutHandle: NodeJS.Timeout | undefined;
      try {
        const requestPromise = client.interactions.create({
          model: DEFAULT_MODEL,
          system_instruction: opts.systemInstruction,
          input: opts.input,
          generation_config: {
            thinking_level: opts.thinkingLevel ?? 'minimal',
            max_output_tokens: opts.maxOutputTokens,
          },
          ...(opts.jsonSchema
            ? {
                response_format: {
                  type: 'text' as const,
                  mime_type: 'application/json',
                  schema: opts.jsonSchema,
                },
              }
            : {}),
          store: false,
        });

        const timeoutPromise = new Promise<'__TIMEOUT__'>((resolve) => {
          timeoutHandle = setTimeout(() => resolve('__TIMEOUT__'), opts.timeoutMs);
        });

        const result = await Promise.race([requestPromise, timeoutPromise]).finally(() => {
          if (timeoutHandle) clearTimeout(timeoutHandle);
        });

        if (result === '__TIMEOUT__') {
          m.timeouts += 1;
          m.lastError = `timeout after ${opts.timeoutMs}ms`;
          console.warn(`[ai:${opts.service}] attempt ${attempt}/${maxAttempts} timed out (${opts.timeoutMs}ms)`);
          if (attempt < maxAttempts) {
            m.retries += 1;
            await new Promise((r) => setTimeout(r, 150 * attempt));
            continue;
          }
          return null;
        }

        const text = result.output_text?.trim();
        const latencyMs = Date.now() - startedAt;
        if (!text) {
          m.failures += 1;
          m.lastError = 'empty model output';
          console.warn(`[ai:${opts.service}] attempt ${attempt}/${maxAttempts} returned empty text`);
          if (attempt < maxAttempts) {
            m.retries += 1;
            await new Promise((r) => setTimeout(r, 150 * attempt));
            continue;
          }
          return null;
        }

        m.successes += 1;
        m.lastLatencyMs = latencyMs;
        m.lastError = null;
        return { text, model: DEFAULT_MODEL, latencyMs };
      } catch (err) {
        m.failures += 1;
        const message = err instanceof Error ? err.message : String(err);
        m.lastError = message.slice(0, 180);
        console.warn(`[ai:${opts.service}] attempt ${attempt}/${maxAttempts} failed: ${m.lastError}`);
        if (attempt < maxAttempts) {
          m.retries += 1;
          await new Promise((r) => setTimeout(r, 200 * attempt));
          continue;
        }
        return null;
      }
    }

    return null;
  } finally {
    releaseAiSlot();
  }
}

export function safeParseJson<T>(raw: string): T | null {
  try {
    const cleaned = raw.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    return JSON.parse(cleaned) as T;
  } catch {
    return null;
  }
}
