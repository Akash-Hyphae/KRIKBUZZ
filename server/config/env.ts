import crypto from 'node:crypto';
import dotenv from 'dotenv';

dotenv.config();

// Ephemeral fallback avoids any hardcoded secret in source while remaining consistent for the process lifetime.
const runtimeJwtFallback = crypto.randomBytes(32).toString('hex');

export const env = {
  port: Number(process.env.PORT || 3000),
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  mongodbUri: (process.env.MONGODB_URI || '').trim(),
  requireMongodb: process.env.REQUIRE_MONGODB === 'true',
  redisUrl: (process.env.REDIS_URL || '').trim(),
  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
  cricketApiKey: (process.env.CRICKET_API_KEY || '').trim(),
  cricketApiBaseUrl: (process.env.CRICKET_API_BASE_URL || 'https://api.cricapi.com/v1')
    .trim()
    .replace(/\/+$/, ''),
  cricketPollLiveMs: Math.max(15_000, Number(process.env.CRICKET_POLL_LIVE_MS || 30_000)),
  cricketPollIdleMs: Math.max(60_000, Number(process.env.CRICKET_POLL_IDLE_MS || 300_000)),
  cricketSeriesPollMs: Math.max(300_000, Number(process.env.CRICKET_SERIES_POLL_MS || 600_000)),
  sportscoreBaseUrl: (process.env.SPORTSCORE_BASE_URL || 'https://sportscore.com/api/v1')
    .trim()
    .replace(/\/+$/, ''),
  sportscoreUserAgent: (process.env.SPORTSCORE_USER_AGENT || 'KrikbuzzLive/1.0').trim(),
  sportscorePollLiveMs: Math.max(20_000, Number(process.env.SPORTSCORE_POLL_LIVE_MS || 60_000)),
  sportscorePollMatchMs: Math.max(15_000, Number(process.env.SPORTSCORE_POLL_MATCH_MS || 30_000)),
  sportscorePollIdleMs: Math.max(60_000, Number(process.env.SPORTSCORE_POLL_IDLE_MS || 900_000)),
  sportscoreDailyBudget: Math.max(50, Number(process.env.SPORTSCORE_DAILY_BUDGET || 8000)),
  cricketPrimaryProvider: (process.env.CRICKET_PRIMARY_PROVIDER || 'sportscore')
    .trim()
    .toLowerCase(),
  cricketFallbackProvider: (process.env.CRICKET_FALLBACK_PROVIDER || 'cricketdata')
    .trim()
    .toLowerCase(),
  jwtSecret: (process.env.JWT_SECRET || '').trim() || runtimeJwtFallback,
  adminEmail: (process.env.ADMIN_EMAIL || '').trim().toLowerCase(),
  adminPassword: (process.env.ADMIN_PASSWORD || '').trim(),
  allowedOrigins: (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  simulatorEnabled: process.env.SIMULATOR_ENABLED !== 'false',
  simulatorIntervalMs: Math.max(
    800,
    Math.min(3000, Number(process.env.SIMULATOR_INTERVAL_MS || 2600))
  ),
  instanceId: (process.env.INSTANCE_ID || `instance-${process.pid}`).trim(),
  vapidPublicKey: (process.env.VAPID_PUBLIC_KEY || '').trim(),
  vapidPrivateKey: (process.env.VAPID_PRIVATE_KEY || '').trim(),
  vapidSubject: (process.env.VAPID_SUBJECT || 'mailto:alerts@krikbuzz.live').trim(),
};
