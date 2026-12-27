import {
  cricketApiProvider,
  CricketApiError,
  isCricketApiConfigured,
  mapBbbToBalls,
  mapRawMatchToRecord,
  mapScorecardToInnings,
} from '../cricketApiProvider.ts';
import { cricketQuotaManager } from './cricketQuotaManager.ts';
import type { BallEvent, InningsSummary, MatchRecord, PlayingXITeam, SeriesRecord } from '../../types/cricket.ts';

export class CricketDataFallbackProvider {
  isConfigured(): boolean {
    return isCricketApiConfigured();
  }

  private async guardedCall<T>(label: string, fn: () => Promise<T>): Promise<T> {
    const can = await cricketQuotaManager.canCall('cricketdata');
    if (!can.allowed) {
      throw new CricketApiError(
        can.reason === 'missing_key' ? 'missing_key' : 'rate_limited',
        `CricketData fallback paused (${can.reason}).`
      );
    }

    const startedAt = Date.now();
    await cricketQuotaManager.recordRequestStart('cricketdata', startedAt);
    try {
      const result = await fn();
      const latencyMs = Date.now() - startedAt;
      cricketQuotaManager.updateProviderConfirmedQuota('cricketdata', {
        creditsLeft: cricketApiProvider.lastCreditsLeft,
      });
      cricketQuotaManager.recordSuccess(
        'cricketdata',
        latencyMs,
        `CricketData fallback healthy (${label}).`
      );
      return result;
    } catch (err) {
      const latencyMs = Date.now() - startedAt;
      const isRateLimit = err instanceof CricketApiError && err.kind === 'rate_limited';
      cricketQuotaManager.recordFailure('cricketdata', (err as Error).message, {
        isRateLimit,
        retryAfterMs: isRateLimit ? 15 * 60_000 : undefined,
        latencyMs,
      });
      throw err;
    }
  }

  async fetchOverviewMatches(nowIso: string): Promise<MatchRecord[]> {
    const [currentRaw, upcomingRaw] = await Promise.all([
      this.guardedCall('currentMatches', () => cricketApiProvider.fetchCurrentMatches(0)),
      this.guardedCall('matches', () => cricketApiProvider.fetchMatches(0)).catch(() => []),
    ]);

    const mapped: MatchRecord[] = [];
    for (const raw of [...currentRaw, ...upcomingRaw]) {
      if (!raw || !raw.id) continue;
      const rec = mapRawMatchToRecord(raw, nowIso);
      rec.providerIds = { ...(rec.providerIds || {}), cricketdata: String(raw.id) };
      mapped.push(rec);
    }
    return mapped;
  }

  async fetchSeries(): Promise<SeriesRecord[]> {
    return this.guardedCall('series', () => cricketApiProvider.fetchSeries(0));
  }

  async fetchMatchDetail(externalId: string, match: MatchRecord, nowIso: string): Promise<{
    innings?: InningsSummary[];
    squad?: PlayingXITeam[];
    balls?: Array<Omit<BallEvent, 'seq'>>;
  }> {
    const out: {
      innings?: InningsSummary[];
      squad?: PlayingXITeam[];
      balls?: Array<Omit<BallEvent, 'seq'>>;
    } = {};

    try {
      const sc = await this.guardedCall('scorecard', () =>
        cricketApiProvider.fetchMatchScorecard(externalId)
      );
      if (sc) {
        out.innings = mapScorecardToInnings(sc, match);
      }
    } catch {
      // Optional enrichment failure
    }

    try {
      const squad = await this.guardedCall('squad', () =>
        cricketApiProvider.fetchMatchSquad(externalId)
      );
      if (squad.length > 0) out.squad = squad;
    } catch {
      // Optional enrichment failure
    }

    try {
      const bbbRaw = await this.guardedCall('bbb', () =>
        cricketApiProvider.fetchMatchBbb(externalId)
      );
      const parsed = bbbRaw ? mapBbbToBalls(bbbRaw, match, nowIso) : [];
      if (parsed.length > 0) out.balls = parsed;
    } catch {
      // Optional enrichment failure
    }

    return out;
  }
}

export const cricketDataFallbackProvider = new CricketDataFallbackProvider();
