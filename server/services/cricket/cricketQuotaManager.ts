import { env } from '../../config/env.ts';
import { getRedisCounter, incrRedisCounter } from '../redisCoordinator.ts';
import type { CricketProviderId, ProviderMetricsSnapshot } from '../../types/cricket.ts';

interface ProviderInternalState {
  id: CricketProviderId;
  name: string;
  attributionName: string;
  attributionUrl: string;
  dailyBudget: number | null;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  status: ProviderMetricsSnapshot['status'];
  message: string;
  localDateKey: string;
  localRequestsToday: number;
  providerConfirmedHitsToday: number | null;
  providerConfirmedLimit: number | null;
  providerCreditsLeft: number | null;
  failedRequests: number;
  rateLimitErrors: number;
  consecutiveFailures: number;
  latencySamples: number[];
  lastLatencyMs: number | null;
  retryAfterUntilMs: number;
  circuitState: 'closed' | 'open' | 'half_open';
  circuitOpenUntilMs: number;
}

const CIRCUIT_FAILURE_THRESHOLD = 3;
const CIRCUIT_OPEN_DURATION_MS = 90_000;
const MAX_LATENCY_SAMPLES = 30;
const DAILY_KEY_TTL_SEC = 36 * 60 * 60;

function utcDateKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function createInitialState(
  id: CricketProviderId,
  name: string,
  attributionName: string,
  attributionUrl: string,
  dailyBudget: number | null
): ProviderInternalState {
  return {
    id,
    name,
    attributionName,
    attributionUrl,
    dailyBudget,
    lastAttemptAt: null,
    lastSuccessAt: null,
    lastError: null,
    status: 'unavailable',
    message: `${name} has not been queried yet.`,
    localDateKey: utcDateKey(),
    localRequestsToday: 0,
    providerConfirmedHitsToday: null,
    providerConfirmedLimit: null,
    providerCreditsLeft: null,
    failedRequests: 0,
    rateLimitErrors: 0,
    consecutiveFailures: 0,
    latencySamples: [],
    lastLatencyMs: null,
    retryAfterUntilMs: 0,
    circuitState: 'closed',
    circuitOpenUntilMs: 0,
  };
}

export class CricketQuotaManager {
  private states: Record<CricketProviderId, ProviderInternalState>;
  private fallbackEnabled = true;

  constructor() {
    this.states = {
      sportscore: createInitialState(
        'sportscore',
        'SportScore API',
        'Powered by SportScore',
        'https://sportscore.com/',
        env.sportscoreDailyBudget
      ),
      cricketdata: createInitialState(
        'cricketdata',
        'CricketData API (CricAPI v1)',
        'CricketData.org',
        'https://cricketdata.org/',
        null
      ),
    };
  }

  private ensureToday(state: ProviderInternalState, nowMs = Date.now()): void {
    const today = utcDateKey(new Date(nowMs));
    if (state.localDateKey !== today) {
      state.localDateKey = today;
      state.localRequestsToday = 0;
    }
  }

  setFallbackEnabled(enabled: boolean): void {
    this.fallbackEnabled = Boolean(enabled);
  }

  isFallbackEnabled(): boolean {
    return this.fallbackEnabled;
  }

  setProviderStatusMessage(
    id: CricketProviderId,
    status: ProviderMetricsSnapshot['status'],
    message: string
  ): void {
    const state = this.states[id];
    state.status = status;
    state.message = message;
  }

  /**
   * Checks whether a provider may be called right now considering
   * circuit breaker, HTTP 429 Retry-After cooldown, and daily budget.
   */
  async canCall(id: CricketProviderId, nowMs = Date.now()): Promise<{ allowed: boolean; reason?: string }> {
    const state = this.states[id];
    this.ensureToday(state, nowMs);

    if (id === 'cricketdata' && !env.cricketApiKey) {
      state.status = 'missing_key';
      state.message = 'CRICKET_API_KEY is not configured; fallback provider is standby.';
      return { allowed: false, reason: 'missing_key' };
    }

    if (state.retryAfterUntilMs > nowMs) {
      state.status = 'rate_limited';
      const waitSec = Math.ceil((state.retryAfterUntilMs - nowMs) / 1000);
      return { allowed: false, reason: `rate_limited_retry_after_${waitSec}s` };
    }

    if (state.circuitState === 'open') {
      if (nowMs < state.circuitOpenUntilMs) {
        state.status = 'circuit_open';
        return { allowed: false, reason: 'circuit_open' };
      }
      state.circuitState = 'half_open';
    }

    // Check daily budget (prefer shared Redis counter when available)
    const todayCount = await this.getLocalRequestsToday(id, nowMs);
    if (state.dailyBudget !== null && todayCount >= state.dailyBudget) {
      state.status = 'rate_limited';
      state.message = `Daily local request budget (${state.dailyBudget}) reached for ${state.name}. Serving cached data until UTC midnight.`;
      return { allowed: false, reason: 'daily_budget_exhausted' };
    }

    // If CricketData itself confirmed exhaustion today, block calls cleanly
    if (
      state.providerConfirmedHitsToday !== null &&
      state.providerConfirmedLimit !== null &&
      state.providerConfirmedHitsToday >= state.providerConfirmedLimit
    ) {
      state.status = 'rate_limited';
      return { allowed: false, reason: 'provider_quota_exhausted' };
    }

    return { allowed: true };
  }

  async getLocalRequestsToday(id: CricketProviderId, nowMs = Date.now()): Promise<number> {
    const state = this.states[id];
    this.ensureToday(state, nowMs);
    const key = `krikbuzz:quota:${id}:${state.localDateKey}`;
    const redisCount = await getRedisCounter(key);
    if (redisCount !== null) {
      state.localRequestsToday = Math.max(state.localRequestsToday, redisCount);
      return state.localRequestsToday;
    }
    return state.localRequestsToday;
  }

  async recordRequestStart(id: CricketProviderId, nowMs = Date.now()): Promise<void> {
    const state = this.states[id];
    this.ensureToday(state, nowMs);
    state.lastAttemptAt = new Date(nowMs).toISOString();
    state.localRequestsToday += 1;

    const key = `krikbuzz:quota:${id}:${state.localDateKey}`;
    const redisCount = await incrRedisCounter(key, DAILY_KEY_TTL_SEC);
    if (redisCount !== null) {
      state.localRequestsToday = Math.max(state.localRequestsToday, redisCount);
    }
  }

  recordSuccess(
    id: CricketProviderId,
    latencyMs: number,
    message?: string,
    nowMs = Date.now()
  ): void {
    const state = this.states[id];
    state.lastSuccessAt = new Date(nowMs).toISOString();
    state.lastError = null;
    state.consecutiveFailures = 0;
    state.circuitState = 'closed';
    state.circuitOpenUntilMs = 0;
    state.status = 'ok';
    state.message = message || `Connected to ${state.name}.`;
    this.pushLatency(state, latencyMs);
  }

  recordFailure(
    id: CricketProviderId,
    errorMessage: string,
    opts: { isRateLimit?: boolean; retryAfterMs?: number; latencyMs?: number } = {},
    nowMs = Date.now()
  ): void {
    const state = this.states[id];
    state.lastError = errorMessage;
    state.failedRequests += 1;
    state.consecutiveFailures += 1;
    if (typeof opts.latencyMs === 'number') {
      this.pushLatency(state, opts.latencyMs);
    }

    if (opts.isRateLimit) {
      state.rateLimitErrors += 1;
      const cooldownMs = Math.max(30_000, Math.min(3_600_000, opts.retryAfterMs ?? 300_000));
      state.retryAfterUntilMs = nowMs + cooldownMs;
      state.status = 'rate_limited';
      state.message = `${state.name} rate limited. Pausing outbound calls until ${new Date(state.retryAfterUntilMs).toISOString()}.`;
      return;
    }

    if (state.consecutiveFailures >= CIRCUIT_FAILURE_THRESHOLD) {
      state.circuitState = 'open';
      state.circuitOpenUntilMs = nowMs + CIRCUIT_OPEN_DURATION_MS;
      state.status = 'circuit_open';
      state.message = `${state.name} circuit breaker opened after ${state.consecutiveFailures} failures. Retrying after cooldown.`;
    } else {
      state.status = 'unavailable';
      state.message = `${state.name} unavailable: ${errorMessage}`;
    }
  }

  updateProviderConfirmedQuota(
    id: CricketProviderId,
    quota: {
      hitsToday?: number | null;
      hitsLimit?: number | null;
      creditsLeft?: number | null;
    }
  ): void {
    const state = this.states[id];
    if (typeof quota.hitsToday === 'number' && Number.isFinite(quota.hitsToday)) {
      state.providerConfirmedHitsToday = quota.hitsToday;
    }
    if (typeof quota.hitsLimit === 'number' && Number.isFinite(quota.hitsLimit)) {
      state.providerConfirmedLimit = quota.hitsLimit;
    }
    if (typeof quota.creditsLeft === 'number' && Number.isFinite(quota.creditsLeft)) {
      state.providerCreditsLeft = quota.creditsLeft;
    }
  }

  /**
   * Computes an adaptive polling multiplier based on remaining budget ratio
   * and recent failures to protect daily quotas gracefully.
   */
  getAdaptivePollingMultiplier(id: CricketProviderId, nowMs = Date.now()): number {
    const state = this.states[id];
    this.ensureToday(state, nowMs);

    let multiplier = 1;
    if (state.consecutiveFailures > 0) {
      multiplier = Math.min(8, Math.pow(2, state.consecutiveFailures));
    }

    if (state.dailyBudget !== null && state.dailyBudget > 0) {
      const remainingRatio = Math.max(0, 1 - state.localRequestsToday / state.dailyBudget);
      if (remainingRatio < 0.1) {
        multiplier = Math.max(multiplier, 6);
      } else if (remainingRatio < 0.25) {
        multiplier = Math.max(multiplier, 3);
      } else if (remainingRatio < 0.5) {
        multiplier = Math.max(multiplier, 1.5);
      }
    }

    return multiplier;
  }

  private pushLatency(state: ProviderInternalState, latencyMs: number): void {
    const clean = Math.max(0, Math.round(latencyMs));
    state.lastLatencyMs = clean;
    state.latencySamples.push(clean);
    if (state.latencySamples.length > MAX_LATENCY_SAMPLES) {
      state.latencySamples.shift();
    }
  }

  getSnapshot(
    id: CricketProviderId,
    role: 'primary' | 'fallback',
    configured: boolean,
    enabled: boolean,
    nowMs = Date.now()
  ): ProviderMetricsSnapshot {
    const state = this.states[id];
    this.ensureToday(state, nowMs);

    const avgLatencyMs =
      state.latencySamples.length > 0
        ? Math.round(
            state.latencySamples.reduce((sum, n) => sum + n, 0) / state.latencySamples.length
          )
        : null;

    let quotaSource: ProviderMetricsSnapshot['quotaSource'] = 'unbounded';
    let remainingBudget: number | null = null;

    if (state.providerConfirmedLimit !== null && state.providerConfirmedHitsToday !== null) {
      quotaSource = 'provider_confirmed';
      remainingBudget = Math.max(0, state.providerConfirmedLimit - state.providerConfirmedHitsToday);
    } else if (state.dailyBudget !== null) {
      quotaSource = 'local_estimate';
      remainingBudget = Math.max(0, state.dailyBudget - state.localRequestsToday);
    }

    let status = state.status;
    let message = state.message;
    if (!configured && id === 'cricketdata') {
      status = 'missing_key';
      message = 'CRICKET_API_KEY is not configured; fallback provider is standby.';
    } else if (state.circuitState === 'open' && nowMs < state.circuitOpenUntilMs) {
      status = 'circuit_open';
    } else if (state.retryAfterUntilMs > nowMs) {
      status = 'rate_limited';
    }

    return {
      id: state.id,
      name: state.name,
      role,
      configured,
      enabled,
      status,
      message,
      lastAttemptAt: state.lastAttemptAt,
      lastSuccessAt: state.lastSuccessAt,
      lastError: state.lastError,
      dailyBudget: state.dailyBudget,
      localRequestsToday: state.localRequestsToday,
      providerConfirmedHitsToday: state.providerConfirmedHitsToday,
      providerConfirmedLimit: state.providerConfirmedLimit,
      providerCreditsLeft: state.providerCreditsLeft,
      remainingBudget,
      quotaSource,
      failedRequests: state.failedRequests,
      rateLimitErrors: state.rateLimitErrors,
      consecutiveFailures: state.consecutiveFailures,
      avgLatencyMs,
      lastLatencyMs: state.lastLatencyMs,
      retryAfterUntil:
        state.retryAfterUntilMs > nowMs ? new Date(state.retryAfterUntilMs).toISOString() : null,
      circuitState:
        state.circuitState === 'open' && nowMs >= state.circuitOpenUntilMs
          ? 'half_open'
          : state.circuitState,
      circuitOpenUntil:
        state.circuitState === 'open' && nowMs < state.circuitOpenUntilMs
          ? new Date(state.circuitOpenUntilMs).toISOString()
          : null,
      attributionName: state.attributionName,
      attributionUrl: state.attributionUrl,
    };
  }

  /** Test helper to reset internal counters between isolated unit tests. */
  resetForTests(): void {
    this.fallbackEnabled = true;
    this.states.sportscore = createInitialState(
      'sportscore',
      'SportScore API',
      'Powered by SportScore',
      'https://sportscore.com/',
      env.sportscoreDailyBudget
    );
    this.states.cricketdata = createInitialState(
      'cricketdata',
      'CricketData API (CricAPI v1)',
      'CricketData.org',
      'https://cricketdata.org/',
      null
    );
  }
}

export const cricketQuotaManager = new CricketQuotaManager();
