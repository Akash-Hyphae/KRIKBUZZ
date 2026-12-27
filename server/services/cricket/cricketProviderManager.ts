import { env } from '../../config/env.ts';
import { CRICKET_CACHE_TTLS, cricketCacheService } from './cricketCacheService.ts';
import { cricketDataFallbackProvider } from './cricketDataProvider.ts';
import { cricketQuotaManager } from './cricketQuotaManager.ts';
import {
  extractSportScoreSlug,
  normalizeSportScoreMatch,
  type SportScoreRawMatch,
} from './matchNormalizer.ts';
import { SportScoreApiError, sportScoreProvider, type SportScoreProvider } from './sportScoreProvider.ts';
import type {
  BallEvent,
  CricketProviderId,
  InningsSummary,
  MatchRecord,
  PlayingXITeam,
  SeriesRecord,
  SportScoreSearchResult,
  SportScoreTeamResult,
} from '../../types/cricket.ts';

function utcDateOffset(daysOffset: number, baseDate = new Date()): string {
  const d = new Date(baseDate.getTime() + daysOffset * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

export interface SyncOverviewResult {
  providerUsed: CricketProviderId;
  matches: MatchRecord[];
  series: SeriesRecord[];
  error?: string;
  rateLimited?: boolean;
  fromCache?: boolean;
}

export interface MatchDetailHydrationResult {
  providerUsed: CricketProviderId;
  matchPatch: MatchRecord | null;
  innings: InningsSummary[];
  squad: PlayingXITeam[];
  balls: Array<Omit<BallEvent, 'seq'>>;
}

export class CricketProviderManager {
  private primary: SportScoreProvider;

  constructor(primary: SportScoreProvider = sportScoreProvider) {
    this.primary = primary;
  }

  getPrimaryId(): CricketProviderId {
    return env.cricketPrimaryProvider === 'cricketdata' ? 'cricketdata' : 'sportscore';
  }

  getFallbackId(): CricketProviderId {
    return env.cricketFallbackProvider === 'sportscore' ? 'sportscore' : 'cricketdata';
  }

  private deriveSeriesFromMatches(matches: MatchRecord[], nowIso: string): SeriesRecord[] {
    const map = new Map<string, SeriesRecord>();
    for (const m of matches) {
      const id = m.competitionSlug || m.series.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 64);
      if (!id) continue;
      const existing = map.get(id) || {
        id,
        name: m.series,
        startDate: m.dateTimeGMT || '',
        endDate: m.dateTimeGMT || '',
        odi: 0,
        t20: 0,
        test: 0,
        matches: 0,
        provider: m.provider,
        lastSyncedAt: nowIso,
      };
      existing.matches += 1;
      const fmt = m.format.toUpperCase();
      if (fmt.includes('TEST')) existing.test += 1;
      else if (fmt.includes('ODI')) existing.odi += 1;
      else if (fmt.includes('T20')) existing.t20 += 1;
      if (m.dateTimeGMT) {
        if (!existing.startDate || m.dateTimeGMT < existing.startDate) existing.startDate = m.dateTimeGMT;
        if (!existing.endDate || m.dateTimeGMT > existing.endDate) existing.endDate = m.dateTimeGMT;
      }
      map.set(id, existing);
    }
    return [...map.values()].sort((a, b) => b.matches - a.matches);
  }

  /**
   * Fetches live matches + today/yesterday/tomorrow fixtures from SportScore (primary)
   * with Redis caching and singleflight coalescing. Falls back to CricketData only if
   * primary fails/exhausts budget and fallback is enabled and configured.
   */
  async fetchOverview(opts: { bypassCache?: boolean } = {}): Promise<SyncOverviewResult> {
    const nowIso = new Date().toISOString();
    const today = utcDateOffset(0);
    const yesterday = utcDateOffset(-1);
    const tomorrow = utcDateOffset(1);

    try {
      const [liveRaw, todayRaw, yesterdayRaw, tomorrowRaw] = await Promise.all([
        cricketCacheService.getOrLoad<SportScoreRawMatch[]>(
          'sportscore:live',
          CRICKET_CACHE_TTLS.LIVE_LIST,
          () => this.primary.fetchLive(),
          opts
        ),
        cricketCacheService
          .getOrLoad<SportScoreRawMatch[]>(
            `sportscore:fixtures:${today}`,
            CRICKET_CACHE_TTLS.FIXTURES_UPCOMING,
            () => this.primary.fetchFixtures(today),
            opts
          )
          .catch(() => [] as SportScoreRawMatch[]),
        cricketCacheService
          .getOrLoad<SportScoreRawMatch[]>(
            `sportscore:fixtures:${yesterday}`,
            CRICKET_CACHE_TTLS.RESULTS_HISTORICAL,
            () => this.primary.fetchFixtures(yesterday)
          )
          .catch(() => [] as SportScoreRawMatch[]),
        cricketCacheService
          .getOrLoad<SportScoreRawMatch[]>(
            `sportscore:fixtures:${tomorrow}`,
            CRICKET_CACHE_TTLS.FIXTURES_UPCOMING,
            () => this.primary.fetchFixtures(tomorrow)
          )
          .catch(() => [] as SportScoreRawMatch[]),
      ]);

      const merged = new Map<string, MatchRecord>();
      // Insert historical/scheduled first so live payload always overrides latest state cleanly
      for (const raw of [...yesterdayRaw, ...tomorrowRaw, ...todayRaw, ...liveRaw]) {
        const normalized = normalizeSportScoreMatch(raw, nowIso);
        if (!normalized) continue;
        merged.set(normalized.id, normalized);
      }

      const matches = [...merged.values()];
      const series = this.deriveSeriesFromMatches(matches, nowIso);
      return {
        providerUsed: 'sportscore',
        matches,
        series,
      };
    } catch (primaryErr) {
      const isRateLimit =
        primaryErr instanceof SportScoreApiError && primaryErr.kind === 'rate_limited';
      const primaryMsg = (primaryErr as Error).message || 'SportScore unavailable';

      // Attempt CricketData fallback ONLY when enabled, configured, and within quota
      if (
        cricketQuotaManager.isFallbackEnabled() &&
        cricketDataFallbackProvider.isConfigured()
      ) {
        try {
          const [fbMatches, fbSeries] = await Promise.all([
            cricketDataFallbackProvider.fetchOverviewMatches(nowIso),
            cricketDataFallbackProvider.fetchSeries().catch(() => [] as SeriesRecord[]),
          ]);
          return {
            providerUsed: 'cricketdata',
            matches: fbMatches,
            series: fbSeries.length > 0 ? fbSeries : this.deriveSeriesFromMatches(fbMatches, nowIso),
            error: `Primary provider (SportScore) unavailable: ${primaryMsg}. Serving verified CricketData fallback.`,
          };
        } catch (fbErr) {
          return {
            providerUsed: 'sportscore',
            matches: [],
            series: [],
            rateLimited: isRateLimit,
            error: `SportScore failed (${primaryMsg}); CricketData fallback failed (${(fbErr as Error).message}).`,
          };
        }
      }

      return {
        providerUsed: 'sportscore',
        matches: [],
        series: [],
        rateLimited: isRateLimit,
        error: primaryMsg,
      };
    }
  }

  /**
   * Fetches individual match detail + scorecard.
   * Uses longer cache TTL for completed/historical matches to eliminate wasted polling.
   */
  async fetchMatchDetail(match: MatchRecord, opts: { bypassCache?: boolean } = {}): Promise<MatchDetailHydrationResult> {
    const nowIso = new Date().toISOString();
    const ssSlug = match.providerIds?.sportscore || match.slug || extractSportScoreSlug(match.externalMatchId);
    const cacheTtl =
      match.status === 'completed'
        ? CRICKET_CACHE_TTLS.RESULTS_HISTORICAL
        : match.status === 'upcoming'
          ? CRICKET_CACHE_TTLS.FIXTURES_UPCOMING
          : CRICKET_CACHE_TTLS.MATCH_LIVE;

    if (ssSlug) {
      try {
        const raw = await cricketCacheService.getOrLoad<SportScoreRawMatch | null>(
          `sportscore:match:${ssSlug}`,
          cacheTtl,
          () => this.primary.fetchMatch(ssSlug),
          opts
        );
        if (raw) {
          const normalized = normalizeSportScoreMatch(raw, nowIso);
          if (normalized) {
            return {
              providerUsed: 'sportscore',
              matchPatch: normalized,
              innings: normalized.inningsHistory || [],
              squad: normalized.playingXI || [],
              balls: [],
            };
          }
        }
      } catch {
        // Fall through to CricketData fallback only if explicitly matched by CricketData ID
      }
    }

    const cdId = match.providerIds?.cricketdata;
    if (
      cdId &&
      cricketQuotaManager.isFallbackEnabled() &&
      cricketDataFallbackProvider.isConfigured()
    ) {
      const fbDetail = await cricketDataFallbackProvider.fetchMatchDetail(cdId, match, nowIso);
      return {
        providerUsed: 'cricketdata',
        matchPatch: null,
        innings: fbDetail.innings || [],
        squad: fbDetail.squad || [],
        balls: fbDetail.balls || [],
      };
    }

    return {
      providerUsed: 'sportscore',
      matchPatch: null,
      innings: [],
      squad: [],
      balls: [],
    };
  }

  async search(query: string, localMatches: MatchRecord[]): Promise<SportScoreSearchResult> {
    const cleanQuery = query.trim().slice(0, 80);
    const qLower = cleanQuery.toLowerCase();
    const matchedLocal = localMatches.filter(
      (m) =>
        m.title.toLowerCase().includes(qLower) ||
        m.series.toLowerCase().includes(qLower) ||
        m.venue.toLowerCase().includes(qLower) ||
        (m.country || '').toLowerCase().includes(qLower)
    );

    if (cleanQuery.length < 2) {
      return {
        query: cleanQuery,
        provider: 'sportscore',
        teams: [],
        competitions: [],
        matches: matchedLocal.slice(0, 20),
        attributionName: 'Powered by SportScore',
        attributionUrl: 'https://sportscore.com/',
      };
    }

    const raw = await cricketCacheService.getOrLoad(
      `sportscore:search:${qLower}`,
      CRICKET_CACHE_TTLS.SEARCH,
      () => this.primary.search(cleanQuery)
    );

    return {
      query: cleanQuery,
      provider: 'sportscore',
      teams: (raw.teams || [])
        .filter((t) => t.name && t.slug)
        .map((t) => ({
          name: String(t.name),
          slug: String(t.slug),
          logo: String(t.logo || ''),
          url: String(t.url || ''),
        })),
      competitions: (raw.competitions || [])
        .filter((c) => c.name && c.slug)
        .map((c) => ({
          name: String(c.name),
          slug: String(c.slug),
          logo: String(c.logo || ''),
          url: String(c.url || ''),
        })),
      matches: matchedLocal.slice(0, 20),
      attributionName: 'Powered by SportScore',
      attributionUrl: 'https://sportscore.com/',
    };
  }

  async fetchTeam(slug: string, limit = 5): Promise<SportScoreTeamResult | null> {
    const cleanSlug = slug.trim().toLowerCase();
    if (!cleanSlug) return null;
    const boundedLimit = Math.max(1, Math.min(20, Math.floor(limit)));
    const nowIso = new Date().toISOString();

    const raw = await cricketCacheService.getOrLoad(
      `sportscore:team:${cleanSlug}:${boundedLimit}`,
      CRICKET_CACHE_TTLS.TEAM_PROFILE,
      () => this.primary.fetchTeam(cleanSlug, boundedLimit)
    );
    if (!raw || !raw.team) return null;

    const matches = (raw.matches || [])
      .map((m) => normalizeSportScoreMatch(m, nowIso))
      .filter((m): m is MatchRecord => Boolean(m));

    return {
      provider: 'sportscore',
      team: {
        name: String(raw.team.name || cleanSlug),
        slug: String(raw.team.slug || cleanSlug),
        logo: String(raw.team.logo || ''),
        country: raw.team.country || undefined,
        countryLogo: raw.team.country_logo || undefined,
        url: raw.team.url || undefined,
      },
      squad: Array.isArray(raw.squad) ? raw.squad : [],
      matches,
      updated: raw.updated || null,
      attributionName: 'Powered by SportScore',
      attributionUrl: 'https://sportscore.com/',
    };
  }

  getProvidersSnapshot(nowMs = Date.now()) {
    return {
      primary: cricketQuotaManager.getSnapshot('sportscore', 'primary', true, true, nowMs),
      fallback: cricketQuotaManager.getSnapshot(
        'cricketdata',
        'fallback',
        cricketDataFallbackProvider.isConfigured(),
        cricketQuotaManager.isFallbackEnabled(),
        nowMs
      ),
    };
  }
}

export const cricketProviderManager = new CricketProviderManager();
