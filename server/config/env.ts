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
};
