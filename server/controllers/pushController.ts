import type { Request, Response } from 'express';
import { z } from 'zod';
import { db } from '../db/database.ts';
import type { AuthedRequest } from '../middleware/auth.ts';
import { AppError } from '../middleware/errorHandler.ts';
import { getPushPublicConfig, isValidPushEndpoint } from '../services/pushService.ts';

const preferencesSchema = z
  .object({
    wickets: z.boolean().optional(),
    matchStart: z.boolean().optional(),
    inningsComplete: z.boolean().optional(),
    matchResult: z.boolean().optional(),
  })
  .strict();

export const subscribePushSchema = z.object({
  subscription: z.object({
    endpoint: z.string().min(10).max(2048),
    keys: z.object({
      p256dh: z.string().min(10).max(512),
      auth: z.string().min(6).max(256),
    }),
  }),
  followedMatches: z.array(z.string().min(1).max(120)).max(50).optional(),
  // Demo Arena push alerts NEVER enable by default
  isDemoEnabled: z.boolean().optional(),
  preferences: preferencesSchema.optional(),
});

export const unsubscribePushSchema = z.object({
  endpoint: z.string().min(10).max(2048),
});

export const updatePushPreferencesSchema = z.object({
  endpoint: z.string().min(10).max(2048),
  followedMatches: z.array(z.string().min(1).max(120)).max(50).optional(),
  followMatchId: z.string().min(1).max(120).optional(),
  unfollowMatchId: z.string().min(1).max(120).optional(),
  isDemoEnabled: z.boolean().optional(),
  preferences: preferencesSchema.optional(),
});

export async function getVapidPublicKey(_req: Request, res: Response): Promise<void> {
  res.json(getPushPublicConfig());
}

export async function subscribePush(req: AuthedRequest, res: Response): Promise<void> {
  const { subscription, followedMatches, isDemoEnabled, preferences } = req.body as z.infer<
    typeof subscribePushSchema
  >;

  if (!isValidPushEndpoint(subscription.endpoint)) {
    throw new AppError(400, 'INVALID_PUSH_ENDPOINT', 'Push subscription endpoint must be a valid HTTPS URL.');
  }

  const record = await db.upsertPushSubscription({
    endpoint: subscription.endpoint,
    keys: subscription.keys,
    userId: req.user?.sub ?? null,
    followedMatches,
    isDemoEnabled: isDemoEnabled === true ? true : false,
    preferences,
    userAgent: String(req.headers['user-agent'] || '').slice(0, 300) || null,
  });

  res.status(201).json({
    subscribed: true,
    subscription: {
      id: record.id,
      followedMatches: record.followedMatches,
      isDemoEnabled: record.isDemoEnabled,
      preferences: record.preferences,
      updatedAt: record.updatedAt,
    },
  });
}

export async function unsubscribePush(req: Request, res: Response): Promise<void> {
  const { endpoint } = req.body as z.infer<typeof unsubscribePushSchema>;
  const removed = await db.deletePushSubscription(endpoint);
  res.json({ unsubscribed: true, removed });
}

export async function getPushStatus(req: Request, res: Response): Promise<void> {
  const endpoint = String(req.query.endpoint || '').trim();
  const config = getPushPublicConfig();
  if (!endpoint) {
    res.json({ configured: config.configured, publicKey: config.publicKey, subscribed: false, subscription: null });
    return;
  }

  const record = await db.getPushSubscriptionByEndpoint(endpoint);
  res.json({
    configured: config.configured,
    publicKey: config.publicKey,
    subscribed: Boolean(record),
    subscription: record
      ? {
          id: record.id,
          followedMatches: record.followedMatches,
          isDemoEnabled: record.isDemoEnabled,
          preferences: record.preferences,
          updatedAt: record.updatedAt,
        }
      : null,
  });
}

export async function updatePushPrefs(req: Request, res: Response): Promise<void> {
  const body = req.body as z.infer<typeof updatePushPreferencesSchema>;
  const updated = await db.updatePushPreferences(body.endpoint, {
    followedMatches: body.followedMatches,
    followMatchId: body.followMatchId,
    unfollowMatchId: body.unfollowMatchId,
    isDemoEnabled: body.isDemoEnabled,
    preferences: body.preferences,
  });

  if (!updated) {
    throw new AppError(404, 'SUBSCRIPTION_NOT_FOUND', 'Push subscription not found.');
  }

  res.json({
    subscription: {
      id: updated.id,
      followedMatches: updated.followedMatches,
      isDemoEnabled: updated.isDemoEnabled,
      preferences: updated.preferences,
      updatedAt: updated.updatedAt,
    },
  });
}
