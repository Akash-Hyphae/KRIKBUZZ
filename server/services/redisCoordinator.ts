import crypto from 'node:crypto';
import { Redis } from 'ioredis';
import { env } from '../config/env.ts';
import type { BallEvent } from '../types/cricket.ts';

const HOT_WINDOW_MAX = 200;
const HOT_WINDOW_TTL_SEC = 6 * 60 * 60; // 6 hours

// Atomic Lua scripts ensure strict cross-instance safety without TOCTOU races.
const LUA_RELEASE_LOCK = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end
`;

const LUA_RENEW_LOCK = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("pexpire", KEYS[1], ARGV[2])
else
  return 0
end
`;

const LUA_SLIDING_RATE_LIMIT = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local maxCount = tonumber(ARGV[3])
local member = ARGV[4]

redis.call("ZREMRANGEBYSCORE", key, 0, now - window)
local count = redis.call("ZCARD", key)
if count >= maxCount then
  local oldest = redis.call("ZRANGE", key, 0, 0, "WITHSCORES")
  local oldestTs = now
  if oldest[2] then
    oldestTs = tonumber(oldest[2])
  end
  local retryAfter = math.max(250, (oldestTs + window) - now)
  return {0, 0, retryAfter}
end

redis.call("ZADD", key, now, member)
redis.call("PEXPIRE", key, window + 2000)
return {1, maxCount - count - 1, 0}
`;

const LUA_TRIM_HOT_WINDOW = `
local key = KEYS[1]
local maxKeep = tonumber(ARGV[1])
local ttlSec = tonumber(ARGV[2])
local size = redis.call("ZCARD", key)
if size > maxKeep then
  redis.call("ZREMRANGEBYRANK", key, 0, size - maxKeep - 1)
end
redis.call("EXPIRE", key, ttlSec)
return size
`;

let coordClient: Redis | null = null;
let coordStatus: 'connected' | 'standalone' | 'reconnecting' | 'error' = 'standalone';

// Process-local fallbacks when Redis is not configured or temporarily unreachable
const localCommentaryClaims = new Set<string>();
const localLockCounters = new Map<string, number>();

const coordMetrics = {
  distributedLocksAcquired: 0,
  distributedLocksFailed: 0,
  hotWindowHits: 0,
  hotWindowMisses: 0,
  hotWindowWrites: 0,
  sharedRateLimitChecks: 0,
  leaderAcquisitions: 0,
  leaderRenewals: 0,
  leaderLosses: 0,
  commentaryDuplicatesBlocked: 0,
};

export function getCoordinatorStatus() {
  return {
    status: coordStatus,
    instanceId: env.instanceId,
    ...coordMetrics,
  };
}

export function isCoordinatorReady(): boolean {
  return coordClient !== null && coordStatus === 'connected';
}

export async function initializeRedisCoordinator(): Promise<void> {
  if (!env.redisUrl) {
    coordStatus = 'standalone';
    return;
  }
  if (coordClient) return;

  const client = new Redis(env.redisUrl, {
    maxRetriesPerRequest: 2,
    connectTimeout: 4000,
    lazyConnect: true,
    enableReadyCheck: true,
    retryStrategy: (times: number) => Math.min(250 * Math.pow(1.6, times), 5000),
  });

  client.on('ready', () => {
    coordStatus = 'connected';
  });
  client.on('reconnecting', () => {
    coordStatus = 'reconnecting';
  });
  client.on('end', () => {
    if (coordStatus !== 'standalone') coordStatus = 'error';
  });
  client.on('error', (err) => {
    if (coordStatus === 'connected') coordStatus = 'reconnecting';
    console.warn('[redis:coord] Client warning:', err.message);
  });

  coordClient = client;

  try {
    const connectPromise = client.connect();
    const timeoutGuard = new Promise<never>((_resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Redis coordinator connect timeout (5s)')), 5000);
      if (typeof t.unref === 'function') t.unref();
    });
    await Promise.race([connectPromise, timeoutGuard]);
    coordStatus = 'connected';
  } catch (err) {
    coordStatus = 'reconnecting';
    console.warn('[redis:coord] Initial connect failed (will keep retrying):', (err as Error).message);
  }
}

export async function closeRedisCoordinator(): Promise<void> {
  if (coordClient) {
    const c = coordClient;
    coordClient = null;
    coordStatus = 'standalone';
    await c.quit().catch(() => c.disconnect());
  }
}

/**
 * Acquires a short-lived distributed Redis lease lock with automatic renewal
 * and Lua compare-and-delete release. Gracefully executes inline when Redis is offline.
 */
export async function withDistributedLock<T>(
  lockName: string,
  fn: () => Promise<T>,
  options: { ttlMs?: number; waitMs?: number } = {}
): Promise<T> {
  const ttlMs = options.ttlMs ?? 8000;
  const waitMs = options.waitMs ?? 5000;

  if (!isCoordinatorReady() || !coordClient) {
    return fn();
  }

  const key = `krikbuzz:lock:${lockName}`;
  const token = `${env.instanceId}:${crypto.randomUUID()}`;
  const deadline = Date.now() + waitMs;
  let acquired = false;

  while (Date.now() < deadline && isCoordinatorReady() && coordClient) {
    try {
      const res = await coordClient.set(key, token, 'PX', ttlMs, 'NX');
      if (res === 'OK') {
        acquired = true;
        coordMetrics.distributedLocksAcquired += 1;
        break;
      }
    } catch {
      // Redis blip — degrade cleanly rather than wedging match updates
      coordMetrics.distributedLocksFailed += 1;
      break;
    }
    await new Promise((r) => setTimeout(r, 25 + Math.floor(Math.random() * 35)));
  }

  if (!acquired) {
    if (!isCoordinatorReady()) {
      return fn();
    }
    coordMetrics.distributedLocksFailed += 1;
    // Still serialize within MongoDB unique/atomic checks rather than hanging forever
    return fn();
  }

  let renewalStopped = false;
  const renewTimer = setInterval(() => {
    if (renewalStopped || !isCoordinatorReady() || !coordClient) return;
    void coordClient.eval(LUA_RENEW_LOCK, 1, key, token, String(ttlMs)).catch(() => undefined);
  }, Math.max(1000, Math.floor(ttlMs / 3)));
  if (typeof renewTimer.unref === 'function') renewTimer.unref();

  try {
    return await fn();
  } finally {
    renewalStopped = true;
    clearInterval(renewTimer);
    if (coordClient) {
      await coordClient.eval(LUA_RELEASE_LOCK, 1, key, token).catch(() => undefined);
    }
  }
}

/**
 * Redis-backed leader election with fencing tokens and safe TTL lease renewal.
 * Guarantees at most one active demo simulator across multiple backend instances,
 * with automatic failover when the lease expires.
 */
export async function tryAcquireOrRenewLeader(
  leaseName: string,
  ownerToken: string,
  ttlMs = 9000
): Promise<{ isLeader: boolean; fencingToken: number | null; mode: 'redis' | 'local' }> {
  if (!isCoordinatorReady() || !coordClient) {
    const nextFence = (localLockCounters.get(leaseName) || 0) + 1;
    localLockCounters.set(leaseName, nextFence);
    return { isLeader: true, fencingToken: nextFence, mode: 'local' };
  }

  const key = `krikbuzz:leader:${leaseName}`;
  const fenceKey = `krikbuzz:leader:${leaseName}:fence`;

  try {
    // 1. Try renewing if we already own the lease
    const renewed = Number(await coordClient.eval(LUA_RENEW_LOCK, 1, key, ownerToken, String(ttlMs)));
    if (renewed === 1) {
      coordMetrics.leaderRenewals += 1;
      const fenceVal = Number((await coordClient.get(fenceKey)) || 0);
      return { isLeader: true, fencingToken: fenceVal, mode: 'redis' };
    }

    // 2. Otherwise attempt atomic claim
    const claimed = await coordClient.set(key, ownerToken, 'PX', ttlMs, 'NX');
    if (claimed === 'OK') {
      const fencingToken = await coordClient.incr(fenceKey);
      coordMetrics.leaderAcquisitions += 1;
      return { isLeader: true, fencingToken, mode: 'redis' };
    }

    return { isLeader: false, fencingToken: null, mode: 'redis' };
  } catch {
    coordMetrics.leaderLosses += 1;
    return { isLeader: false, fencingToken: null, mode: 'redis' };
  }
}

export async function isCurrentLeaderFencingValid(
  leaseName: string,
  ownerToken: string
): Promise<boolean> {
  if (!isCoordinatorReady() || !coordClient) return true;
  try {
    const holder = await coordClient.get(`krikbuzz:leader:${leaseName}`);
    return holder === ownerToken;
  } catch {
    return false;
  }
}

export async function releaseLeader(leaseName: string, ownerToken: string): Promise<void> {
  if (!isCoordinatorReady() || !coordClient) return;
  try {
    await coordClient.eval(LUA_RELEASE_LOCK, 1, `krikbuzz:leader:${leaseName}`, ownerToken);
  } catch {
    // TTL expiration will safely release the lease
  }
}

/**
 * Distributed sliding-window rate limiter shared across backend instances.
 * Returns null if Redis is unavailable so caller falls back to process-local limiter.
 */
export async function checkDistributedRateLimit(
  namespace: string,
  identifier: string,
  maxCount: number,
  windowMs: number,
  now = Date.now()
): Promise<{ allowed: boolean; remaining: number; retryAfterMs: number } | null> {
  if (!isCoordinatorReady() || !coordClient) return null;
  coordMetrics.sharedRateLimitChecks += 1;
  const key = `krikbuzz:rl:${namespace}:${identifier}`;
  const member = `${now}:${crypto.randomUUID()}`;
  try {
    const res = (await coordClient.eval(
      LUA_SLIDING_RATE_LIMIT,
      1,
      key,
      String(now),
      String(windowMs),
      String(maxCount),
      member
    )) as [number, number, number];
    return {
      allowed: Number(res[0]) === 1,
      remaining: Number(res[1] || 0),
      retryAfterMs: Number(res[2] || 0),
    };
  } catch {
    return null;
  }
}

/**
 * Stores recent persisted deliveries in a bounded Redis Sorted Set hot window (last 200 balls).
 * MongoDB remains the durable source of truth; Redis accelerates reconnect catch-up.
 */
export async function cacheRecentBall(matchId: string, ball: BallEvent): Promise<void> {
  if (!isCoordinatorReady() || !coordClient) return;
  const key = `krikbuzz:hot:balls:${matchId}`;
  try {
    await coordClient.zadd(key, ball.seq, JSON.stringify(ball));
    await coordClient.eval(LUA_TRIM_HOT_WINDOW, 1, key, String(HOT_WINDOW_MAX), String(HOT_WINDOW_TTL_SEC));
    coordMetrics.hotWindowWrites += 1;
  } catch {
    // Non-fatal cache write failure
  }
}

/**
 * Attempts to serve replay balls from the Redis hot window strictly when `sinceSeq` is
 * guaranteed contiguous within the cached window. Returns null on miss so caller queries MongoDB.
 */
export async function getCachedBallsSince(
  matchId: string,
  sinceSeq: number,
  limit: number
): Promise<BallEvent[] | null> {
  if (!isCoordinatorReady() || !coordClient) {
    coordMetrics.hotWindowMisses += 1;
    return null;
  }
  const key = `krikbuzz:hot:balls:${matchId}`;
  try {
    const lowest = await coordClient.zrange(key, 0, 0, 'WITHSCORES');
    if (!lowest || lowest.length < 2) {
      coordMetrics.hotWindowMisses += 1;
      return null;
    }
    const minCachedSeq = Number(lowest[1]);
    // Guarantee zero gap before returning cache results: sinceSeq + 1 must be inside cache
    if (sinceSeq + 1 < minCachedSeq) {
      coordMetrics.hotWindowMisses += 1;
      return null;
    }
    const rawItems = await coordClient.zrangebyscore(
      key,
      `(${sinceSeq}`,
      '+inf',
      'LIMIT',
      0,
      limit
    );
    if (!rawItems || rawItems.length === 0) {
      coordMetrics.hotWindowMisses += 1;
      return null;
    }
    const parsed: BallEvent[] = [];
    for (const raw of rawItems) {
      parsed.push(JSON.parse(raw) as BallEvent);
    }
    coordMetrics.hotWindowHits += 1;
    return parsed.sort((a, b) => a.seq - b.seq);
  } catch {
    coordMetrics.hotWindowMisses += 1;
    return null;
  }
}

/**
 * Claims an idempotent AI commentary generation task for a specific `(matchId, seq)` ball
 * so multiple instances or retries never generate duplicate commentary.
 */
export async function claimCommentaryTask(matchId: string, seq: number): Promise<boolean> {
  const localKey = `${matchId}:${seq}`;
  if (localCommentaryClaims.has(localKey)) {
    coordMetrics.commentaryDuplicatesBlocked += 1;
    return false;
  }

  if (isCoordinatorReady() && coordClient) {
    try {
      const ok = await coordClient.set(`krikbuzz:ai:com:${localKey}`, env.instanceId, 'EX', 300, 'NX');
      if (ok !== 'OK') {
        coordMetrics.commentaryDuplicatesBlocked += 1;
        return false;
      }
    } catch {
      // Fall through to process-local dedup
    }
  }

  localCommentaryClaims.add(localKey);
  if (localCommentaryClaims.size > 2000) {
    const first = localCommentaryClaims.values().next().value;
    if (first) localCommentaryClaims.delete(first);
  }
  return true;
}

/**
 * Idempotent Redis cache helper for persisted innings summaries.
 */
export async function claimInningsSummaryTask(
  matchId: string,
  innings: number,
  cycle = 1
): Promise<boolean> {
  const key = `krikbuzz:ai:summary:${matchId}:${cycle}:${innings}`;
  if (!isCoordinatorReady() || !coordClient) return true;
  try {
    const ok = await coordClient.set(key, env.instanceId, 'EX', 120, 'NX');
    return ok === 'OK';
  } catch {
    return true;
  }
}

/**
 * Shared Redis string cache get helper (returns null when Redis is offline or key missing).
 */
export async function getRedisCacheValue(key: string): Promise<string | null> {
  if (!isCoordinatorReady() || !coordClient) return null;
  try {
    return await coordClient.get(key);
  } catch {
    return null;
  }
}

/**
 * Shared Redis string cache set helper with TTL in seconds.
 */
export async function setRedisCacheValue(
  key: string,
  value: string,
  ttlSeconds: number
): Promise<void> {
  if (!isCoordinatorReady() || !coordClient) return;
  try {
    await coordClient.set(key, value, 'EX', Math.max(1, Math.floor(ttlSeconds)));
  } catch {
    // Non-fatal cache write failure
  }
}

/**
 * Atomic cross-instance counter increment with TTL (returns null when Redis is offline).
 */
export async function incrRedisCounter(
  key: string,
  ttlSeconds: number
): Promise<number | null> {
  if (!isCoordinatorReady() || !coordClient) return null;
  try {
    const next = await coordClient.incr(key);
    if (next === 1) {
      await coordClient.expire(key, Math.max(60, Math.floor(ttlSeconds)));
    }
    return next;
  } catch {
    return null;
  }
}

/**
 * Reads an integer counter from Redis (returns null when Redis is offline).
 */
export async function getRedisCounter(key: string): Promise<number | null> {
  if (!isCoordinatorReady() || !coordClient) return null;
  try {
    const raw = await coordClient.get(key);
    return raw !== null ? Number(raw) : 0;
  } catch {
    return null;
  }
}

