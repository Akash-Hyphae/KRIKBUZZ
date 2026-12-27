import crypto from 'node:crypto';
import { env } from '../config/env.ts';
import { db } from '../db/database.ts';
import {
  recordDelivery,
  registerSimulatorStatusProvider,
  type CustomDeliveryInput,
} from './matchService.ts';
import {
  isCurrentLeaderFencingValid,
  releaseLeader,
  tryAcquireOrRenewLeader,
} from './redisCoordinator.ts';
import { broadcastToMatch, resetMatchBarriers } from './socket.ts';

class MatchSimulator {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private intervalMs = env.simulatorIntervalMs; // Guaranteed <= 3000ms
  private tickCount = 0;
  private lastTickAt: string | null = null;
  private targetMatchId = 'demo';
  private stepping = false;
  private readonly ownerToken = `${env.instanceId}:${crypto.randomUUID()}`;
  private isLeader = false;
  private fencingToken: number | null = null;
  private electionMode: 'redis' | 'local' = 'local';

  constructor() {
    registerSimulatorStatusProvider(() => this.getStatus());
  }

  getStatus() {
    return {
      running: this.running,
      intervalMs: this.intervalMs,
      tickCount: this.tickCount,
      lastTickAt: this.lastTickAt,
      isLeader: this.isLeader,
      fencingToken: this.fencingToken,
      electionMode: this.electionMode,
      instanceId: env.instanceId,
    };
  }

  start(matchId = 'demo'): void {
    this.targetMatchId = matchId;
    if (this.running) return;
    this.running = true;
    this.scheduleNext();
    broadcastToMatch(this.targetMatchId, 'simulator:status', this.getStatus());
    console.log(
      `[simulator] Started continuous demo delivery engine (${this.intervalMs}ms interval, owner=${env.instanceId})`
    );
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.isLeader) {
      this.isLeader = false;
      void releaseLeader('demo-simulator', this.ownerToken);
    }
    broadcastToMatch(this.targetMatchId, 'simulator:status', this.getStatus());
  }

  setIntervalMs(ms: number): number {
    // Cap at 3000ms to continuously meet spec requirement of >=1 delivery every 3 seconds
    this.intervalMs = Math.max(800, Math.min(3000, Math.round(ms)));
    if (this.running) {
      if (this.timer) clearTimeout(this.timer);
      this.scheduleNext();
    }
    broadcastToMatch(this.targetMatchId, 'simulator:status', this.getStatus());
    return this.intervalMs;
  }

  private scheduleNext(): void {
    if (!this.running) return;
    this.timer = setTimeout(async () => {
      if (!this.running) return;
      if (!this.stepping) {
        this.stepping = true;
        try {
          const leaseTtlMs = Math.max(7000, this.intervalMs * 3 + 1500);
          const lease = await tryAcquireOrRenewLeader(
            'demo-simulator',
            this.ownerToken,
            leaseTtlMs
          );
          const leaderChanged = this.isLeader !== lease.isLeader;
          this.isLeader = lease.isLeader;
          this.fencingToken = lease.fencingToken;
          this.electionMode = lease.mode;

          if (leaderChanged) {
            broadcastToMatch(this.targetMatchId, 'simulator:status', this.getStatus());
          }

          if (lease.isLeader) {
            // Re-verify leadership immediately before committing a tick (stale-leader protection)
            const stillLeader =
              lease.mode === 'local' ||
              (await isCurrentLeaderFencingValid('demo-simulator', this.ownerToken));
            if (stillLeader) {
              await this.step(this.targetMatchId);
            } else {
              this.isLeader = false;
            }
          }
        } catch (err) {
          console.error('[simulator] Tick error (continuing loop):', (err as Error).message);
        } finally {
          this.stepping = false;
        }
      }
      this.scheduleNext();
    }, this.intervalMs);
  }

  async step(matchId = 'demo', custom?: CustomDeliveryInput) {
    const result = await recordDelivery(matchId, custom);
    this.tickCount += 1;
    this.lastTickAt = new Date().toISOString();
    return result;
  }

  async reset(matchId = 'demo') {
    const wasRunning = this.running;
    if (wasRunning && this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const existing = await db.getMatch(matchId);
    if (existing) {
      await db.archivePredictionsForCycle(matchId, existing.simulationCycle || 1);
    }
    const resetMatch = await db.resetDemoMatch();
    this.tickCount = 0;
    this.lastTickAt = null;
    resetMatchBarriers(matchId, resetMatch.latestSeq);
    broadcastToMatch(matchId, 'match:reset', {
      matchId,
      latestSeq: resetMatch.latestSeq,
      simulationCycle: resetMatch.simulationCycle || 1,
    });
    if (wasRunning) {
      this.scheduleNext();
    }
    return resetMatch;
  }
}

export const simulator = new MatchSimulator();
