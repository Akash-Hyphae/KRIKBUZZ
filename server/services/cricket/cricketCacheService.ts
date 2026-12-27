import {
  getRedisCacheValue,
  isCoordinatorReady,
  setRedisCacheValue,
} from '../redisCoordinator.ts';
import type { CricketCacheMetrics } from '../../types/cricket.ts';

export const CRICKET_CACHE_TTLS = {
  LIVE_LIST: 50, // seconds — just under 60s live poll
  MATCH_LIVE: 25, // seconds — just under 30s active match poll
  FIXTURES_UPCOMING: 600, // 10 minutes
  RESULTS_HISTORICAL: 6 * 60 * 60, // 6 hours for completed/historical matches
  TEAM_PROFILE: 30 * 60, // 30 minutes
  SEARCH: 15 * 60, // 15 minutes
} as const;

interface MemoryEntry {
  value: string;
  expiresAtMs: number;
}

const MAX_MEMORY_ENTRIES = 250;

export class CricketCacheService {
  private memory = new Map<string, MemoryEntry>();
  private inFlight = new Map<string, Promise<unknown>>();
  private hits = 0;
  private misses = 0;
  private coalescedRequests = 0;

  private fullKey(key: string): string {
    return `krikbuzz:cricket:cache:${key}`;
  }

  async get<T>(key: string, nowMs = Date.now()): Promise<T | null> {
    const namespaced = this.fullKey(key);

    // 1. Check fast process-local memory cache first
    const local = this.memory.get(namespaced);
    if (local) {
      if (local.expiresAtMs > nowMs) {
        this.hits += 1;
        return JSON.parse(local.value) as T;
      }
      this.memory.delete(namespaced);
    }

    // 2. Check shared Redis cache for multi-instance reuse
    const raw = await getRedisCacheValue(namespaced);
    if (raw !== null) {
      this.hits += 1;
      // Backfill short local copy (max 30s) to avoid repeated Redis hops
      this.setMemory(namespaced, raw, 30, nowMs);
      try {
        return JSON.parse(raw) as T;
      } catch {
        return null;
      }
    }

    this.misses += 1;
    return null;
  }

  async set<T>(key: string, value: T, ttlSeconds: number, nowMs = Date.now()): Promise<void> {
    const namespaced = this.fullKey(key);
    const serialized = JSON.stringify(value);
    this.setMemory(namespaced, serialized, ttlSeconds, nowMs);
    await setRedisCacheValue(namespaced, serialized, ttlSeconds);
  }

  private setMemory(namespaced: string, serialized: string, ttlSeconds: number, nowMs: number): void {
    if (this.memory.size >= MAX_MEMORY_ENTRIES) {
      const oldestKey = this.memory.keys().next().value;
      if (oldestKey) this.memory.delete(oldestKey);
    }
    this.memory.set(namespaced, {
      value: serialized,
      expiresAtMs: nowMs + Math.max(1, ttlSeconds) * 1000,
    });
  }

  /**
   * Cache-aside loader with singleflight in-flight request deduplication.
   * Multiple concurrent callers requesting the same key share a single outbound request.
   */
  async getOrLoad<T>(
    key: string,
    ttlSeconds: number,
    loader: () => Promise<T>,
    opts: { bypassCache?: boolean } = {}
  ): Promise<T> {
    if (!opts.bypassCache) {
      const cached = await this.get<T>(key);
      if (cached !== null) {
        return cached;
      }
    }

    const existing = this.inFlight.get(key) as Promise<T> | undefined;
    if (existing) {
      this.coalescedRequests += 1;
      return existing;
    }

    const promise = (async () => {
      try {
        const result = await loader();
        if (result !== null && result !== undefined) {
          await this.set(key, result, ttlSeconds);
        }
        return result;
      } finally {
        this.inFlight.delete(key);
      }
    })();

    this.inFlight.set(key, promise);
    return promise;
  }

  getMetrics(): CricketCacheMetrics {
    const total = this.hits + this.misses;
    return {
      hits: this.hits,
      misses: this.misses,
      hitRatePct: total > 0 ? Number(((this.hits / total) * 100).toFixed(1)) : 0,
      coalescedRequests: this.coalescedRequests,
      memoryEntries: this.memory.size,
      redisEnabled: isCoordinatorReady(),
    };
  }

  clearForTests(): void {
    this.memory.clear();
    this.inFlight.clear();
    this.hits = 0;
    this.misses = 0;
    this.coalescedRequests = 0;
  }
}

export const cricketCacheService = new CricketCacheService();
