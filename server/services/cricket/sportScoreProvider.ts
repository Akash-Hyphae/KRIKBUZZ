import { env } from '../../config/env.ts';
import { cricketQuotaManager } from './cricketQuotaManager.ts';
import type { SportScoreRawMatch } from './matchNormalizer.ts';

export class SportScoreApiError extends Error {
  kind: 'rate_limited' | 'timeout' | 'http_error' | 'network' | 'invalid_payload' | 'budget_exhausted';
  statusCode?: number;
  retryAfterMs?: number;

  constructor(
    kind: SportScoreApiError['kind'],
    message: string,
    opts: { statusCode?: number; retryAfterMs?: number } = {}
  ) {
    super(message);
    this.name = 'SportScoreApiError';
    this.kind = kind;
    this.statusCode = opts.statusCode;
    this.retryAfterMs = opts.retryAfterMs;
  }
}

export interface SportScoreSearchRaw {
  sport?: string;
  query?: string;
  teams?: Array<{ name?: string; slug?: string; logo?: string; url?: string }>;
  competitions?: Array<{ name?: string; slug?: string; logo?: string; url?: string }>;
}

export interface SportScoreTeamRaw {
  sport?: string;
  team?: {
    name?: string;
    slug?: string;
    logo?: string;
    country?: string;
    country_logo?: string;
    url?: string;
  };
  squad?: Array<{ name?: string; role?: string }>;
  matches?: SportScoreRawMatch[];
  count?: number;
  updated?: string;
}

function parseRetryAfterMs(headerVal: string | null): number | undefined {
  if (!headerVal) return undefined;
  const trimmed = headerVal.trim();
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.round(seconds * 1000);
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs) && dateMs > Date.now()) {
    return dateMs - Date.now();
  }
  return undefined;
}

export class SportScoreProvider {
  private baseUrl: string;
  private userAgent: string;
  private timeoutMs: number;
  private fetchImpl: typeof fetch;

  constructor(opts: {
    baseUrl?: string;
    userAgent?: string;
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
  } = {}) {
    this.baseUrl = (opts.baseUrl || env.sportscoreBaseUrl).replace(/\/+$/, '');
    this.userAgent = opts.userAgent || env.sportscoreUserAgent;
    this.timeoutMs = opts.timeoutMs ?? 8000;
    this.fetchImpl = opts.fetchImpl || fetch;
  }

  private async requestJson<T>(pathAndQuery: string, retries = 1): Promise<T> {
    const can = await cricketQuotaManager.canCall('sportscore');
    if (!can.allowed) {
      throw new SportScoreApiError(
        can.reason === 'daily_budget_exhausted' || can.reason?.startsWith('rate_limited')
          ? 'rate_limited'
          : 'budget_exhausted',
        `SportScore outbound request paused (${can.reason}).`
      );
    }

    const url = `${this.baseUrl}${pathAndQuery.startsWith('/') ? '' : '/'}${pathAndQuery}`;
    let attempt = 0;

    while (true) {
      const startedAt = Date.now();
      await cricketQuotaManager.recordRequestStart('sportscore', startedAt);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
      if (typeof timeout.unref === 'function') timeout.unref();

      try {
        const res = await this.fetchImpl(url, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'User-Agent': this.userAgent,
          },
          signal: controller.signal,
        });
        const latencyMs = Date.now() - startedAt;

        if (res.status === 429) {
          const retryAfterMs = parseRetryAfterMs(res.headers.get('retry-after')) ?? 300_000;
          const msg = `SportScore HTTP 429 Too Many Requests.`;
          cricketQuotaManager.recordFailure('sportscore', msg, {
            isRateLimit: true,
            retryAfterMs,
            latencyMs,
          });
          throw new SportScoreApiError('rate_limited', msg, { statusCode: 429, retryAfterMs });
        }

        if (!res.ok) {
          const err = new SportScoreApiError(
            'http_error',
            `SportScore HTTP ${res.status} on ${pathAndQuery}`,
            { statusCode: res.status }
          );
          if (res.status >= 500 && attempt < retries) {
            attempt += 1;
            await new Promise((r) => setTimeout(r, 300 * Math.pow(2, attempt)));
            continue;
          }
          cricketQuotaManager.recordFailure('sportscore', err.message, { latencyMs });
          throw err;
        }

        let payload: T;
        try {
          payload = (await res.json()) as T;
        } catch {
          const err = new SportScoreApiError(
            'invalid_payload',
            `SportScore returned invalid JSON on ${pathAndQuery}`
          );
          cricketQuotaManager.recordFailure('sportscore', err.message, { latencyMs });
          throw err;
        }

        cricketQuotaManager.recordSuccess('sportscore', latencyMs, 'Connected to SportScore API.');
        return payload;
      } catch (err) {
        if (err instanceof SportScoreApiError) {
          throw err;
        }
        const latencyMs = Date.now() - startedAt;
        const isAbort = (err as Error).name === 'AbortError';
        const message = isAbort
          ? `SportScore timeout (${this.timeoutMs}ms) on ${pathAndQuery}`
          : `SportScore network error: ${(err as Error).message}`;

        if (attempt < retries) {
          attempt += 1;
          await new Promise((r) => setTimeout(r, 300 * Math.pow(2, attempt)));
          continue;
        }

        cricketQuotaManager.recordFailure('sportscore', message, { latencyMs });
        throw new SportScoreApiError(isAbort ? 'timeout' : 'network', message);
      } finally {
        clearTimeout(timeout);
      }
    }
  }

  async fetchLive(): Promise<SportScoreRawMatch[]> {
    const data = await this.requestJson<{ matches?: SportScoreRawMatch[] } | SportScoreRawMatch[]>(
      '/cricket/live/'
    );
    if (Array.isArray(data)) return data;
    return Array.isArray(data?.matches) ? data.matches : [];
  }

  async fetchFixtures(dateStr: string): Promise<SportScoreRawMatch[]> {
    const cleanDate = encodeURIComponent(dateStr.trim());
    const data = await this.requestJson<{ matches?: SportScoreRawMatch[] }>(
      `/fixtures/?sport=cricket&date=${cleanDate}`
    );
    return Array.isArray(data?.matches) ? data.matches : [];
  }

  async fetchMatch(slug: string): Promise<SportScoreRawMatch | null> {
    const cleanSlug = encodeURIComponent(slug.trim().toLowerCase());
    const data = await this.requestJson<{ match?: SportScoreRawMatch } | SportScoreRawMatch>(
      `/match/?sport=cricket&slug=${cleanSlug}`
    );
    if (!data) return null;
    if ('match' in data && data.match) return data.match;
    if ('home' in data || 'away' in data) return data as SportScoreRawMatch;
    return null;
  }

  async fetchTeam(slug: string, limit = 5): Promise<SportScoreTeamRaw | null> {
    const cleanSlug = encodeURIComponent(slug.trim().toLowerCase());
    const boundedLimit = Math.max(1, Math.min(20, Math.floor(limit)));
    return await this.requestJson<SportScoreTeamRaw>(
      `/team/?sport=cricket&slug=${cleanSlug}&limit=${boundedLimit}`
    );
  }

  async search(query: string): Promise<SportScoreSearchRaw> {
    const cleanQuery = encodeURIComponent(query.trim().slice(0, 80));
    return await this.requestJson<SportScoreSearchRaw>(`/search/?sport=cricket&q=${cleanQuery}`);
  }
}

export const sportScoreProvider = new SportScoreProvider();
