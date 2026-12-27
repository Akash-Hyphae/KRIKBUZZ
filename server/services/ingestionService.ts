import crypto from 'node:crypto';
import { env } from '../config/env.ts';
import { db } from '../db/database.ts';
import { cricketCacheService } from './cricket/cricketCacheService.ts';
import { cricketProviderManager } from './cricket/cricketProviderManager.ts';
import { cricketQuotaManager } from './cricket/cricketQuotaManager.ts';
import {
  findMatchingExistingRecord,
  hasVerifiedScoreChanged,
} from './cricket/matchNormalizer.ts';
import {
  releaseLeader,
  tryAcquireOrRenewLeader,
} from './redisCoordinator.ts';
import { broadcastBall, broadcastToMatch } from './socket.ts';
import { queueMatchEventPush, queueWicketPush } from './pushService.ts';
import type { BallEvent, CricketApiStatus, CricketProviderId, MatchRecord } from '../types/cricket.ts';

const MANUAL_SYNC_COOLDOWN_MS = 15_000;
const ACTIVE_VIEW_WINDOW_MS = 5 * 60_000;
const LEASE_NAME = 'cricket-ingestion';

class RealCricketIngestionService {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private syncing = false;
  private lastManualSyncAt = 0;
  private nextSyncAtMs: number | null = null;
  private ownerToken = `${env.instanceId}:${crypto.randomUUID()}`;
  private activeViewedMatches = new Map<string, number>();

  private status: CricketApiStatus = {
    provider: 'sportscore',
    primaryProvider: cricketProviderManager.getPrimaryId(),
    fallbackProvider: cricketProviderManager.getFallbackId(),
    fallbackEnabled: cricketQuotaManager.isFallbackEnabled(),
    configured: true,
    status: 'unavailable',
    message: 'Initializing SportScore cricket feed...',
    lastAttemptAt: null,
    lastSuccessAt: null,
    nextSyncAt: null,
    lastError: null,
    creditsLeft: null,
    currentIntervalMs: env.sportscorePollIdleMs,
    realMatchCount: 0,
    liveRealMatchCount: 0,
    seriesCount: 0,
    consecutiveFailures: 0,
    usingCachedData: false,
    attributionName: 'Powered by SportScore',
    attributionUrl: 'https://sportscore.com/',
  };

  recordMatchView(matchId: string): void {
    if (!matchId || matchId === 'demo') return;
    this.activeViewedMatches.set(matchId, Date.now());
    // Trim stale entries
    if (this.activeViewedMatches.size > 100) {
      const cutoff = Date.now() - ACTIVE_VIEW_WINDOW_MS;
      for (const [id, ts] of this.activeViewedMatches.entries()) {
        if (ts < cutoff) this.activeViewedMatches.delete(id);
      }
    }
  }

  getActiveViewedMatchIds(): string[] {
    const cutoff = Date.now() - ACTIVE_VIEW_WINDOW_MS;
    const ids: string[] = [];
    for (const [id, ts] of this.activeViewedMatches.entries()) {
      if (ts >= cutoff) ids.push(id);
      else this.activeViewedMatches.delete(id);
    }
    return ids;
  }

  getStatus(): CricketApiStatus {
    const providers = cricketProviderManager.getProvidersSnapshot();
    const cache = cricketCacheService.getMetrics();
    return {
      ...this.status,
      primaryProvider: cricketProviderManager.getPrimaryId(),
      fallbackProvider: cricketProviderManager.getFallbackId(),
      fallbackEnabled: cricketQuotaManager.isFallbackEnabled(),
      nextSyncAt: this.nextSyncAtMs ? new Date(this.nextSyncAtMs).toISOString() : null,
      creditsLeft: providers.fallback.providerCreditsLeft,
      cache,
      providers,
    };
  }

  getLastManualSyncAt(): number {
    return this.lastManualSyncAt;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    void this.tickLoop();
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.nextSyncAtMs = null;
    void releaseLeader(LEASE_NAME, this.ownerToken);
  }

  private async tickLoop(): Promise<void> {
    if (!this.running) return;

    // Coordinate polling across horizontal instances via Redis leader lease
    const lease = await tryAcquireOrRenewLeader(LEASE_NAME, this.ownerToken, 90_000);
    if (lease.isLeader) {
      await this.syncAll({ forceSeries: false });
      await this.syncPrioritizedActiveMatches();
    }

    if (!this.running) return;
    const hasLive = this.status.liveRealMatchCount > 0;
    const baseMs = hasLive ? env.sportscorePollLiveMs : env.sportscorePollIdleMs;
    const adaptiveMultiplier = cricketQuotaManager.getAdaptivePollingMultiplier(
      this.status.provider
    );
    const nextMs = Math.min(30 * 60_000, Math.round(baseMs * adaptiveMultiplier));
    this.status.currentIntervalMs = nextMs;
    this.nextSyncAtMs = Date.now() + nextMs;

    this.timer = setTimeout(() => {
      void this.tickLoop();
    }, nextMs);
    if (typeof this.timer.unref === 'function') {
      this.timer.unref();
    }
  }

  /**
   * Refreshes actively viewed live matches at a tighter cadence without polling
   * idle/completed fixtures unnecessarily.
   */
  private async syncPrioritizedActiveMatches(): Promise<void> {
    const activeIds = this.getActiveViewedMatchIds().slice(0, 3);
    for (const id of activeIds) {
      const m = await db.getMatch(id);
      if (!m || m.source !== 'real' || m.isDemo || m.status !== 'live') continue;
      const ageMs = m.lastSyncedAt ? Date.now() - Date.parse(m.lastSyncedAt) : Infinity;
      if (ageMs >= env.sportscorePollMatchMs) {
        await this.syncMatchDetails(id).catch(() => undefined);
      }
    }
  }

  /**
   * Synchronizes real-world matches & derived series from SportScore (primary)
   * with guarded CricketData fallback. Respects manual cooldown when triggered by users.
   */
  async syncAll(opts: {
    forceSeries?: boolean;
    manual?: boolean;
    bypassCache?: boolean;
  } = {}): Promise<CricketApiStatus> {
    if (this.syncing) return this.getStatus();

    const nowMs = Date.now();
    if (opts.manual && nowMs - this.lastManualSyncAt < MANUAL_SYNC_COOLDOWN_MS) {
      // Return current cached status without hammering external provider
      return this.getStatus();
    }

    this.syncing = true;
    if (opts.manual) this.lastManualSyncAt = nowMs;
    const nowIso = new Date(nowMs).toISOString();
    this.status.lastAttemptAt = nowIso;

    try {
      const existingReal = await db.listRealMatches();
      const result = await cricketProviderManager.fetchOverview({
        bypassCache: Boolean(opts.bypassCache),
      });

      if (result.matches.length === 0 && result.error) {
        this.status.consecutiveFailures += 1;
        this.status.lastError = result.error;
        this.status.realMatchCount = existingReal.length;
        this.status.liveRealMatchCount = existingReal.filter((m) => m.status === 'live').length;
        this.status.usingCachedData = existingReal.length > 0;
        this.status.status = result.rateLimited ? 'rate_limited' : 'unavailable';
        this.status.message = result.rateLimited
          ? `Rate limit reached on ${result.providerUsed}. Serving cached verified data.`
          : `External cricket API unavailable: ${result.error}`;

        for (const m of existingReal) {
          if (m.dataFreshness === 'live' || m.dataFreshness === 'cached') {
            m.dataFreshness = 'stale';
            await db.saveMatch(m);
          }
        }
        return this.getStatus();
      }

      const updatedPool = [...existingReal];
      const changedMatches: MatchRecord[] = [];

      for (const incoming of result.matches) {
        const prev = findMatchingExistingRecord(incoming, updatedPool);
        const merged: MatchRecord = prev
          ? {
              ...incoming,
              // Preserve stable internal ID so bookmarks/links/chat history stay attached
              id: prev.id,
              latestSeq: prev.latestSeq,
              providerIds: {
                ...(prev.providerIds || {}),
                ...(incoming.providerIds || {}),
              },
              playingXI: prev.playingXI && prev.playingXI.length > 0 ? prev.playingXI : incoming.playingXI,
              inningsHistory:
                incoming.inningsHistory && incoming.inningsHistory.length > 0
                  ? incoming.inningsHistory
                  : prev.inningsHistory,
              toss: incoming.toss || prev.toss,
              venue:
                incoming.venue && incoming.venue !== 'Venue TBA'
                  ? incoming.venue
                  : prev.venue || incoming.venue,
              capabilities: {
                scorecard: Boolean(
                  prev.capabilities?.scorecard || incoming.capabilities?.scorecard || (prev.inningsHistory?.length ?? 0) > 0
                ),
                squad: Boolean(prev.capabilities?.squad || incoming.capabilities?.squad),
                ballByBall: Boolean(prev.capabilities?.ballByBall || incoming.capabilities?.ballByBall),
                predictions: Boolean(prev.capabilities?.predictions || incoming.capabilities?.predictions),
                commentary: Boolean(prev.capabilities?.commentary || incoming.capabilities?.commentary),
                analytics: Boolean(prev.capabilities?.analytics || incoming.capabilities?.analytics),
              },
            }
          : incoming;

        const scoreChanged = hasVerifiedScoreChanged(prev, merged);
        await db.saveMatch(merged);

        const idx = updatedPool.findIndex((m) => m.id === merged.id);
        if (idx >= 0) updatedPool[idx] = merged;
        else updatedPool.push(merged);

        if (scoreChanged) {
          changedMatches.push(merged);
        }

        if (prev && prev.status === 'upcoming' && merged.status === 'live') {
          queueMatchEventPush(merged, 'matchStart', {
            title: `Match started: ${merged.title}`,
            body: merged.rawStatusText || `Live updates now available from ${merged.venue}.`,
            eventKey: `start:${merged.id}`,
          });
        } else if (prev && prev.status !== 'completed' && merged.status === 'completed') {
          queueMatchEventPush(merged, 'matchResult', {
            title: `Result: ${merged.title}`,
            body: merged.resultText || merged.rawStatusText || 'Match completed.',
            eventKey: `result:${merged.id}`,
          });
        }
      }

      if (result.series.length > 0) {
        await db.upsertSeriesBatch(result.series);
      }

      const allRealAfter = await db.listRealMatches();
      const seriesAfter = await db.listSeries();
      const usedProvider: CricketProviderId = result.providerUsed;

      this.status.provider = usedProvider;
      this.status.configured = true;
      this.status.status = 'ok';
      this.status.message = result.error
        ? result.error
        : usedProvider === 'sportscore'
          ? 'Connected to SportScore API.'
          : 'Connected to CricketData fallback API.';
      this.status.lastSuccessAt = nowIso;
      this.status.lastError = result.error || null;
      this.status.consecutiveFailures = 0;
      this.status.usingCachedData = false;
      this.status.realMatchCount = allRealAfter.length;
      this.status.liveRealMatchCount = allRealAfter.filter((m) => m.status === 'live').length;
      this.status.seriesCount = seriesAfter.length;
      this.status.attributionName =
        usedProvider === 'sportscore' ? 'Powered by SportScore' : 'CricketData.org';
      this.status.attributionUrl =
        usedProvider === 'sportscore' ? 'https://sportscore.com/' : 'https://cricketdata.org/';

      // Broadcast separate snapshot score updates (NEVER emit type: "ball" for snapshot diffs!)
      for (const m of changedMatches) {
        const latestScore = m.providerScores?.[m.providerScores.length - 1];
        broadcastToMatch(m.id, 'score:update', {
          matchId: m.id,
          source: 'snapshot',
          provider: m.provider,
          latestSeq: m.latestSeq,
          status: m.status,
          detailedStatus: m.detailedStatus,
          rawStatusText: m.rawStatusText,
          resultText: m.resultText,
          providerScores: m.providerScores,
          lastSyncedAt: m.lastSyncedAt,
          ...(latestScore
            ? {
                currentInnings: {
                  innings: m.currentInnings,
                  battingTeam: latestScore.inning,
                  bowlingTeam: m.teams.away.name,
                  runs: latestScore.r,
                  wickets: latestScore.w,
                  legalBalls: 0,
                  overs: latestScore.oversText || String(latestScore.o),
                  runRate: 0,
                  extrasTotal: 0,
                  extrasBreakdown: { wides: 0, noballs: 0, byes: 0, legbyes: 0 },
                  completed: m.status === 'completed',
                  batting: [],
                  bowling: [],
                  fallOfWickets: [],
                  partnerships: [],
                },
              }
            : {}),
        });
      }

      broadcastToMatch('global', 'matches:updated', {
        provider: usedProvider,
        lastSyncedAt: nowIso,
        liveCount: this.status.liveRealMatchCount,
        totalReal: this.status.realMatchCount,
      });

      return this.getStatus();
    } catch (err) {
      this.status.consecutiveFailures += 1;
      const msg = (err as Error).message || 'Cricket API unavailable';
      this.status.lastError = msg;
      this.status.status = 'unavailable';
      this.status.message = `External cricket API unavailable: ${msg}`;
      const existingReal = await db.listRealMatches();
      this.status.realMatchCount = existingReal.length;
      this.status.liveRealMatchCount = existingReal.filter((m) => m.status === 'live').length;
      this.status.usingCachedData = existingReal.length > 0;
      return this.getStatus();
    } finally {
      this.syncing = false;
    }
  }

  /**
   * Hydrates a single real-world match with verified scorecard/venue/innings.
   * Stops frequent polling for completed matches via long cache TTLs.
   * Never fabricates deliveries, commentary, or player stats.
   */
  async syncMatchDetails(matchId: string, opts: { bypassCache?: boolean } = {}): Promise<MatchRecord | null> {
    const match = await db.getMatch(matchId);
    if (!match || match.source !== 'real' || match.isDemo) return match;

    const nowIso = new Date().toISOString();
    const hydration = await cricketProviderManager.fetchMatchDetail(match, opts);
    if (!hydration.matchPatch && hydration.innings.length === 0 && hydration.balls.length === 0) {
      return match;
    }

    const updated: MatchRecord = {
      ...match,
      ...(hydration.matchPatch
        ? {
            venue:
              hydration.matchPatch.venue && hydration.matchPatch.venue !== 'Venue TBA'
                ? hydration.matchPatch.venue
                : match.venue,
            status: hydration.matchPatch.status,
            detailedStatus: hydration.matchPatch.detailedStatus,
            rawStatusText: hydration.matchPatch.rawStatusText || match.rawStatusText,
            resultText: hydration.matchPatch.resultText || match.resultText,
            providerScores:
              hydration.matchPatch.providerScores && hydration.matchPatch.providerScores.length > 0
                ? hydration.matchPatch.providerScores
                : match.providerScores,
            homeInningsRaw: hydration.matchPatch.homeInningsRaw || match.homeInningsRaw,
            awayInningsRaw: hydration.matchPatch.awayInningsRaw || match.awayInningsRaw,
            homeLogo: hydration.matchPatch.homeLogo || match.homeLogo,
            awayLogo: hydration.matchPatch.awayLogo || match.awayLogo,
            competitionLogo: hydration.matchPatch.competitionLogo || match.competitionLogo,
            coverageMlive: hydration.matchPatch.coverageMlive ?? match.coverageMlive,
            providerIds: {
              ...(match.providerIds || {}),
              ...(hydration.matchPatch.providerIds || {}),
            },
          }
        : {}),
      id: match.id,
      latestSeq: match.latestSeq,
    };

    const caps = {
      scorecard: false,
      squad: false,
      ballByBall: false,
      predictions: false,
      commentary: false,
      analytics: false,
      ...(match.capabilities || {}),
    };

    if (hydration.innings.length > 0) {
      updated.inningsHistory = hydration.innings;
      updated.currentInnings = Math.min(4, hydration.innings.length) as 1 | 2 | 3 | 4;
      caps.scorecard = true;
      for (const inn of hydration.innings) {
        await db.upsertInnings(updated.id, inn);
      }
      const latestInn = hydration.innings[hydration.innings.length - 1];
      const activeBatters = latestInn.batting.filter((b) => !b.isOut);
      updated.striker = activeBatters[0]?.name || updated.striker;
      updated.nonStriker = activeBatters[1]?.name || updated.nonStriker;
      updated.currentBowler =
        latestInn.bowling[latestInn.bowling.length - 1]?.name || updated.currentBowler;
    }

    if (hydration.squad.length > 0) {
      updated.playingXI = hydration.squad;
      caps.squad = true;
    }

    if (hydration.balls.length > 0) {
      // Only emit type: "ball" for genuine verified ball-by-ball deliveries
      caps.ballByBall = true;
      caps.commentary = true;
      caps.analytics = true;
      const newPersisted: BallEvent[] = [];

      for (const candidate of hydration.balls) {
        if (candidate.externalBallId) {
          const exists = await db.hasBallByExternalId(updated.id, candidate.externalBallId);
          if (exists) continue;
        }
        const seq = await db.nextBallSequence(updated.id);
        const ball: BallEvent = { ...candidate, seq };
        await db.insertBall(ball);
        await db.upsertCommentary({
          id: `com-${updated.id}-${seq}`,
          matchId: updated.id,
          seq,
          innings: ball.innings,
          oversDisplay: ball.oversDisplay,
          text: ball.commentary,
          source: 'provider',
          isHighlight: ball.isWicket || ball.runsOffBat >= 4,
          createdAt: ball.timestamp,
        });
        updated.latestSeq = seq;
        newPersisted.push(ball);
      }

      for (const b of newPersisted) {
        broadcastBall(updated.id, b);
        if (b.isWicket) {
          queueWicketPush(updated, b);
        }
      }
    } else {
      caps.ballByBall = false;
      caps.predictions = false;
      updated.predictionsDisabledReason =
        'Ball-by-ball data is unavailable for this match. Real-match over predictions remain disabled.';
    }

    updated.capabilities = caps;
    updated.lastSyncedAt = nowIso;
    updated.updatedAt = nowIso;
    updated.dataFreshness = updated.status === 'live' ? 'live' : 'cached';

    const scoreChanged = hasVerifiedScoreChanged(match, updated);
    await db.saveMatch(updated);

    if (scoreChanged) {
      broadcastToMatch(updated.id, 'score:update', {
        matchId: updated.id,
        source: 'snapshot',
        provider: updated.provider,
        latestSeq: updated.latestSeq,
        status: updated.status,
        detailedStatus: updated.detailedStatus,
        rawStatusText: updated.rawStatusText,
        resultText: updated.resultText,
        providerScores: updated.providerScores,
        lastSyncedAt: updated.lastSyncedAt,
      });
    }

    return updated;
  }
}

export const ingestionService = new RealCricketIngestionService();
