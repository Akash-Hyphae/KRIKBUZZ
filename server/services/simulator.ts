import { env } from '../config/env.ts';
import { db } from '../db/database.ts';
import {
  recordDelivery,
  registerSimulatorStatusProvider,
  type CustomDeliveryInput,
} from './matchService.ts';
import { broadcastToMatch, resetMatchBarriers } from './socket.ts';

class MatchSimulator {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private intervalMs = env.simulatorIntervalMs; // Guaranteed <= 3000ms
  private tickCount = 0;
  private lastTickAt: string | null = null;
  private targetMatchId = 'demo';
  private stepping = false;

  constructor() {
    registerSimulatorStatusProvider(() => this.getStatus());
  }

  getStatus() {
    return {
      running: this.running,
      intervalMs: this.intervalMs,
      tickCount: this.tickCount,
      lastTickAt: this.lastTickAt,
    };
  }

  start(matchId = 'demo'): void {
    this.targetMatchId = matchId;
    if (this.running) return;
    this.running = true;
    this.scheduleNext();
    broadcastToMatch(this.targetMatchId, 'simulator:status', this.getStatus());
    console.log(`[simulator] Started continuous demo delivery engine (${this.intervalMs}ms interval)`);
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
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
      try {
        await this.step(this.targetMatchId);
      } catch (err) {
        console.error('[simulator] Tick error (continuing loop):', (err as Error).message);
      }
      this.scheduleNext();
    }, this.intervalMs);
  }

  async step(matchId = 'demo', custom?: CustomDeliveryInput) {
    if (this.stepping && !custom) return null;
    this.stepping = true;
    try {
      const result = await recordDelivery(matchId, custom);
      this.tickCount += 1;
      this.lastTickAt = new Date().toISOString();
      return result;
    } finally {
      this.stepping = false;
    }
  }

  async reset(matchId = 'demo') {
    const resetMatch = await db.resetDemoMatch();
    this.tickCount = 0;
    this.lastTickAt = null;
    resetMatchBarriers(matchId, resetMatch.latestSeq);
    broadcastToMatch(matchId, 'match:reset', {
      matchId,
      latestSeq: resetMatch.latestSeq,
    });
    return resetMatch;
  }
}

export const simulator = new MatchSimulator();
