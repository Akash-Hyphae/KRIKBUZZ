import { env } from '../config/env.ts';
import { db } from '../db/database.ts';
import {
  cricketApiProvider,
  CricketApiError,
  isCricketApiConfigured,
  mapBbbToBalls,
  mapRawMatchToRecord,
  mapScorecardToInnings,
} from './cricketApiProvider.ts';
import { broadcastBall, broadcastToMatch } from './socket.ts';
import type { BallEvent, CricketApiStatus, MatchRecord } from '../types/cricket.ts';

class RealCricketIngestionService {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private syncing = false;
  private lastSeriesSyncAt = 0;
  private status: CricketApiStatus = {
    provider: 'cricketdata',
    configured: isCricketApiConfigured(),
    status: isCricketApiConfigured() ? 'unavailable' : 'missing_key',
    message: isCricketApiConfigured()
      ? 'Initializing real-world cricket feed...'
      : 'CRICKET_API_KEY is not configured. Add it in Google AI Studio Secrets to enable live real-world cricket data.',
    lastAttemptAt: null,
    lastSuccessAt: null,
    lastError: null,
    creditsLeft: null,
    currentIntervalMs: env.cricketPollIdleMs,
    realMatchCount: 0,
    liveRealMatchCount: 0,
    seriesCount: 0,
    consecutiveFailures: 0,
    usingCachedData: false,
  };

  getStatus(): CricketApiStatus {
    return { ...this.status, configured: isCricketApiConfigured() };
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    void this.syncAll({ forceSeries: true });
    this.scheduleNext();
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private scheduleNext(): void {
    if (!this.running) return;
    const baseInterval =
      this.status.liveRealMatchCount > 0 ? env.cricketPollLiveMs : env.cricketPollIdleMs;
    const backoffFactor =
      this.status.consecutiveFailures > 0
        ? Math.min(8, Math.pow(2, this.status.consecutiveFailures))
        : 1;
    const nextMs = Math.min(300_000, baseInterval * backoffFactor);
    this.status.currentIntervalMs = nextMs;

    this.timer = setTimeout(async () => {
      if (!this.running) return;
      await this.syncAll();
      this.scheduleNext();
    }, nextMs);
    if (typeof this.timer.unref === 'function') {
      this.timer.unref();
    }
  }

  async syncAll(opts: { forceSeries?: boolean } = {}): Promise<CricketApiStatus> {
    if (this.syncing) return this.getStatus();
    this.syncing = true;
    const nowIso = new Date().toISOString();
    this.status.lastAttemptAt = nowIso;
    this.status.configured = isCricketApiConfigured();

    try {
      const existingReal = await db.listRealMatches();
      const existingSeries = await db.listSeries();
      this.status.realMatchCount = existingReal.length;
      this.status.liveRealMatchCount = existingReal.filter((m) => m.status === 'live').length;
      this.status.seriesCount = existingSeries.length;

      if (!this.status.configured) {
        this.status.status = 'missing_key';
        this.status.message =
          'Real-world cricket API key (CRICKET_API_KEY) is not configured. Configure it in Google AI Studio Secrets to fetch live, upcoming, and completed matches.';
        this.status.lastError = 'CRICKET_API_KEY missing';
        this.status.usingCachedData = existingReal.length > 0;
        return this.getStatus();
      }

      const [currentRaw, upcomingRaw] = await Promise.all([
        cricketApiProvider.fetchCurrentMatches(0),
        cricketApiProvider.fetchMatches(0).catch(() => []),
      ]);

      const merged = new Map<string, MatchRecord>();
      for (const raw of [...currentRaw, ...upcomingRaw]) {
        if (!raw || !raw.id) continue;
        const mapped = mapRawMatchToRecord(raw, nowIso);
        // Preserve already-synced detailed fields & internal sequence count across list refreshes
        const prev = existingReal.find((m) => m.id === mapped.id);
        if (prev) {
          mapped.latestSeq = prev.latestSeq;
          mapped.playingXI = prev.playingXI && prev.playingXI.length > 0 ? prev.playingXI : mapped.playingXI;
          mapped.inningsHistory =
            prev.inningsHistory && prev.inningsHistory.length > 0
              ? prev.inningsHistory
              : mapped.inningsHistory;
          mapped.toss = mapped.toss || prev.toss;
          if (prev.capabilities) {
            mapped.capabilities = {
              ...mapped.capabilities!,
              ballByBall: prev.capabilities.ballByBall || mapped.capabilities!.ballByBall,
              squad: prev.capabilities.squad || mapped.capabilities!.squad,
            };
          }
        }
        merged.set(mapped.id, mapped);
      }

      for (const match of merged.values()) {
        await db.saveMatch(match);
      }

      // Sync series periodically (or on forced refresh)
      if (opts.forceSeries || Date.now() - this.lastSeriesSyncAt >= env.cricketSeriesPollMs) {
        try {
          const seriesItems = await cricketApiProvider.fetchSeries(0);
          await db.upsertSeriesBatch(seriesItems);
          this.status.seriesCount = seriesItems.length;
          this.lastSeriesSyncAt = Date.now();
        } catch {
          // Keep previously cached series if series endpoint fails transiently
        }
      }

      const allRealAfter = await db.listRealMatches();
      this.status.status = 'ok';
      this.status.message = 'Connected to CricketData API v1.';
      this.status.lastSuccessAt = nowIso;
      this.status.lastError = null;
      this.status.creditsLeft = cricketApiProvider.lastCreditsLeft;
      this.status.consecutiveFailures = 0;
      this.status.usingCachedData = false;
      this.status.realMatchCount = allRealAfter.length;
      this.status.liveRealMatchCount = allRealAfter.filter((m) => m.status === 'live').length;

      broadcastToMatch('global', 'matches:updated', {
        lastSyncedAt: nowIso,
        liveCount: this.status.liveRealMatchCount,
        totalReal: this.status.realMatchCount,
      });

      return this.getStatus();
    } catch (err) {
      this.status.consecutiveFailures += 1;
      const msg = (err as Error).message || 'Cricket API unavailable';
      this.status.lastError = msg;

      const existingReal = await db.listRealMatches();
      this.status.realMatchCount = existingReal.length;
      this.status.liveRealMatchCount = existingReal.filter((m) => m.status === 'live').length;
      this.status.usingCachedData = existingReal.length > 0;

      // Mark cached real matches as stale so UI honestly surfaces potential staleness
      for (const m of existingReal) {
        if (m.dataFreshness === 'live' || m.dataFreshness === 'cached') {
          m.dataFreshness = 'stale';
          await db.saveMatch(m);
        }
      }

      if (err instanceof CricketApiError && err.kind === 'rate_limited') {
        this.status.status = 'rate_limited';
        this.status.message =
          'CricketData API rate limit exceeded. Serving cached verified matches until quota resets.';
      } else if (err instanceof CricketApiError && err.kind === 'missing_key') {
        this.status.status = 'missing_key';
        this.status.message = msg;
      } else {
        this.status.status = 'unavailable';
        this.status.message = `External cricket API unavailable: ${msg}`;
      }

      return this.getStatus();
    } finally {
      this.syncing = false;
    }
  }

  /**
   * Hydrates a single real-world match with scorecard, squad/playing XI, and optional BBB deliveries.
   * Respects provider plan limitations gracefully and never invents missing data.
   */
  async syncMatchDetails(matchId: string): Promise<MatchRecord | null> {
    const match = await db.getMatch(matchId);
    if (!match || match.source !== 'real' || !match.externalMatchId) return match;
    if (!isCricketApiConfigured()) {
      match.dataFreshness = match.lastSyncedAt ? 'stale' : 'unavailable';
      return match;
    }

    const nowIso = new Date().toISOString();
    let updated = { ...match };
    const caps = {
      scorecard: false,
      squad: false,
      ballByBall: false,
      predictions: false,
      commentary: false,
      analytics: false,
      ...(match.capabilities || {}),
    };

    try {
      const info = await cricketApiProvider.fetchMatchInfo(match.externalMatchId);
      if (info) {
        const refreshed = mapRawMatchToRecord(info, nowIso);
        updated = {
          ...updated,
          ...refreshed,
          id: updated.id,
          latestSeq: updated.latestSeq,
          inningsHistory: updated.inningsHistory,
          playingXI: updated.playingXI,
          capabilities: caps,
        };
      }
    } catch {
      // Keep existing match record if info transiently fails
    }

    // Scorecard
    try {
      const sc = await cricketApiProvider.fetchMatchScorecard(match.externalMatchId);
      if (sc) {
        const inningsList = mapScorecardToInnings(sc, updated);
        if (inningsList.length > 0) {
          updated.inningsHistory = inningsList;
          updated.currentInnings = inningsList.length as 1 | 2 | 3 | 4;
          caps.scorecard = true;
          caps.analytics = true;
          for (const inn of inningsList) {
            await db.upsertInnings(updated.id, inn);
          }
          const latestInn = inningsList[inningsList.length - 1];
          const activeBatters = latestInn.batting.filter((b) => !b.isOut);
          updated.striker = activeBatters[0]?.name || updated.striker;
          updated.nonStriker = activeBatters[1]?.name || updated.nonStriker;
          updated.currentBowler = latestInn.bowling[latestInn.bowling.length - 1]?.name || updated.currentBowler;
        }
      }
    } catch (err) {
      if (err instanceof CricketApiError && err.kind === 'unsupported') {
        caps.scorecard = false;
      }
    }

    // Squad / Playing XI
    try {
      const squad = await cricketApiProvider.fetchMatchSquad(match.externalMatchId);
      if (squad.length > 0) {
        updated.playingXI = squad;
        caps.squad = true;
      }
    } catch {
      // Leave squad unchanged if unavailable
    }

    // Ball-by-ball (only when provider supports it on current API plan)
    try {
      const bbbRaw = await cricketApiProvider.fetchMatchBbb(match.externalMatchId);
      const parsedBalls = bbbRaw ? mapBbbToBalls(bbbRaw, updated, nowIso) : [];
      if (parsedBalls.length > 0) {
        caps.ballByBall = true;
        caps.commentary = true;
        caps.analytics = true;
        const newPersisted: BallEvent[] = [];

        for (const candidate of parsedBalls) {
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
        }
      } else {
        caps.ballByBall = false;
        caps.predictions = false;
        updated.predictionsDisabledReason =
          'This match does not provide real-time ball-by-ball data on the current API plan, so over predictions are unavailable.';
      }
    } catch {
      caps.ballByBall = false;
      caps.predictions = false;
      updated.predictionsDisabledReason =
        'Ball-by-ball feed is unavailable on the current CricketData API plan or for this fixture.';
    }

    updated.capabilities = caps;
    updated.lastSyncedAt = nowIso;
    updated.updatedAt = nowIso;
    updated.dataFreshness = updated.status === 'live' ? 'live' : 'cached';
    await db.saveMatch(updated);
    return updated;
  }
}

export const ingestionService = new RealCricketIngestionService();
