import { sendNotification, setVapidDetails } from 'web-push';
import { env } from '../config/env.ts';
import { db } from '../db/database.ts';
import type { BallEvent, MatchRecord, PushPreferences, PushSubscriptionRecord } from '../types/cricket.ts';

export interface PushNotificationPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
  matchId: string;
  seq?: number | null;
  eventType: keyof PushPreferences;
  isDemo: boolean;
  icon?: string;
  badge?: string;
}

type SendFn = (
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
  payload: string
) => Promise<unknown>;

let configured = false;
let initError: string | null = null;
let customSendFn: SendFn | null = null;

function initVapid(): void {
  if (env.vapidPublicKey && env.vapidPrivateKey) {
    try {
      setVapidDetails(env.vapidSubject, env.vapidPublicKey, env.vapidPrivateKey);
      configured = true;
      initError = null;
    } catch (err) {
      configured = false;
      initError = (err as Error).message || 'Invalid VAPID key pair';
      console.warn('[push] Failed to initialize VAPID details:', initError);
    }
  } else {
    configured = false;
    initError = 'VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are not configured.';
  }
}

initVapid();

export function getPushPublicConfig(): {
  configured: boolean;
  publicKey: string | null;
  subject: string;
  reason?: string;
} {
  return {
    configured: Boolean(configured && env.vapidPublicKey),
    // Never expose VAPID_PRIVATE_KEY to the frontend
    publicKey: env.vapidPublicKey || null,
    subject: env.vapidSubject,
    ...(!configured && initError ? { reason: initError } : {}),
  };
}

export function setPushSenderForTests(fn: SendFn | null): void {
  customSendFn = fn;
}

export function isValidPushEndpoint(endpoint: string): boolean {
  try {
    const parsed = new URL(endpoint);
    if (parsed.protocol === 'https:') {
      const host = parsed.hostname.toLowerCase();
      // Reject cloud metadata endpoints
      if (host === '169.254.169.254' || host === 'metadata.google.internal') {
        return false;
      }
      return true;
    }
    // Allow http localhost endpoints only outside production for local testing
    if (!env.isProd && parsed.protocol === 'http:') {
      const host = parsed.hostname.toLowerCase();
      return host === 'localhost' || host === '127.0.0.1';
    }
    return false;
  } catch {
    return false;
  }
}

// Bounded non-blocking async queue so push delivery never stalls ball persistence or WS broadcast
const MAX_QUEUE_SIZE = 200;
const queue: Array<() => Promise<void>> = [];
let draining = false;

function enqueuePushTask(task: () => Promise<void>): void {
  if (queue.length >= MAX_QUEUE_SIZE) {
    queue.shift();
  }
  queue.push(task);
  if (!draining) {
    void drainQueue();
  }
}

async function drainQueue(): Promise<void> {
  draining = true;
  try {
    while (queue.length > 0) {
      const job = queue.shift();
      if (!job) continue;
      try {
        await job();
      } catch (err) {
        console.warn('[push] Delivery job error:', (err as Error).message);
      }
    }
  } finally {
    draining = false;
  }
}

async function deliverToSubscribers(
  match: MatchRecord,
  eventKey: string,
  prefKey: keyof PushPreferences,
  payload: PushNotificationPayload
): Promise<{ attempted: number; sent: number; removed: number; skippedDuplicates: number }> {
  const sender: SendFn | null = customSendFn
    ? customSendFn
    : configured
      ? (sub, body) => sendNotification(sub, body, { TTL: 300 })
      : null;

  if (!sender) {
    return { attempted: 0, sent: 0, removed: 0, skippedDuplicates: 0 };
  }

  const isDemo = Boolean(match.isDemo || match.source === 'simulation');
  const subscribers = await db.listPushSubscriptionsForMatch(match.id, isDemo, prefKey);
  if (subscribers.length === 0) {
    return { attempted: 0, sent: 0, removed: 0, skippedDuplicates: 0 };
  }

  const serialized = JSON.stringify(payload);
  let sent = 0;
  let removed = 0;
  let skippedDuplicates = 0;

  await Promise.allSettled(
    subscribers.map(async (sub: PushSubscriptionRecord) => {
      // Idempotent deduplication by (matchId, eventKey, endpoint)
      const claimed = await db.claimPushDelivery(match.id, eventKey, sub.endpoint, payload.seq);
      if (!claimed) {
        skippedDuplicates += 1;
        return;
      }

      try {
        await sender({ endpoint: sub.endpoint, keys: sub.keys }, serialized);
        sent += 1;
      } catch (err) {
        const statusCode = (err as { statusCode?: number }).statusCode;
        // Automatically prune expired / unsubscribed endpoints (HTTP 404 or 410)
        if (statusCode === 404 || statusCode === 410) {
          await db.deletePushSubscription(sub.endpoint);
          removed += 1;
        }
      }
    })
  );

  return { attempted: subscribers.length, sent, removed, skippedDuplicates };
}

export function buildWicketPushPayload(
  match: MatchRecord,
  ball: BallEvent
): PushNotificationPayload {
  const isDemo = Boolean(match.isDemo || match.source === 'simulation');
  const batter = ball.dismissedBatter || ball.batter;
  const score = `${ball.scoreAfter.runs}/${ball.scoreAfter.wickets}`;
  const title = isDemo
    ? `Demo Arena — Simulated Wicket: ${batter} out (${score})`
    : `WICKET! ${batter} departs (${score})`;

  const body = isDemo
    ? `Simulated · ${ball.oversDisplay} ov · ${ball.commentary}`
    : `${match.title} · ${ball.oversDisplay} ov · ${ball.commentary}`;

  return {
    title,
    body: body.slice(0, 220),
    url: isDemo ? '/demo' : `/match/${encodeURIComponent(match.id)}`,
    tag: `krikbuzz-wicket-${match.id}-${ball.seq}`,
    matchId: match.id,
    seq: ball.seq,
    eventType: 'wickets',
    isDemo,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
  };
}

export async function dispatchWicketPushNow(
  match: MatchRecord,
  ball: BallEvent
): Promise<{ attempted: number; sent: number; removed: number; skippedDuplicates: number }> {
  if (!ball.isWicket) {
    return { attempted: 0, sent: 0, removed: 0, skippedDuplicates: 0 };
  }
  const eventKey = `wicket:${ball.seq}`;
  const payload = buildWicketPushPayload(match, ball);
  return deliverToSubscribers(match, eventKey, 'wickets', payload);
}

export function queueWicketPush(match: MatchRecord, ball: BallEvent): void {
  if (!ball.isWicket) return;
  if (!customSendFn && !configured) return;
  enqueuePushTask(async () => {
    await dispatchWicketPushNow(match, ball);
  });
}

export async function dispatchMatchEventPushNow(
  match: MatchRecord,
  eventType: Exclude<keyof PushPreferences, 'wickets'>,
  detail: { title: string; body: string; eventKey: string; seq?: number | null }
): Promise<{ attempted: number; sent: number; removed: number; skippedDuplicates: number }> {
  const isDemo = Boolean(match.isDemo || match.source === 'simulation');
  const title = isDemo ? `Demo Arena — Simulated ${detail.title}` : detail.title;
  const payload: PushNotificationPayload = {
    title,
    body: detail.body.slice(0, 220),
    url: isDemo ? '/demo' : `/match/${encodeURIComponent(match.id)}`,
    tag: `krikbuzz-${eventType}-${match.id}-${detail.eventKey}`,
    matchId: match.id,
    seq: detail.seq ?? null,
    eventType,
    isDemo,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
  };
  return deliverToSubscribers(match, detail.eventKey, eventType, payload);
}

export function queueMatchEventPush(
  match: MatchRecord,
  eventType: Exclude<keyof PushPreferences, 'wickets'>,
  detail: { title: string; body: string; eventKey: string; seq?: number | null }
): void {
  if (!customSendFn && !configured) return;
  enqueuePushTask(async () => {
    await dispatchMatchEventPushNow(match, eventType, detail);
  });
}
