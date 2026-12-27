import { Router } from 'express';
import {
  getPushStatus,
  getVapidPublicKey,
  subscribePush,
  subscribePushSchema,
  unsubscribePush,
  unsubscribePushSchema,
  updatePushPreferencesSchema,
  updatePushPrefs,
} from '../controllers/pushController.ts';
import { optionalAuth } from '../middleware/auth.ts';
import { asyncHandler } from '../middleware/errorHandler.ts';
import { validate } from '../middleware/validate.ts';

export const pushRouter = Router();

pushRouter.get('/vapid-public-key', asyncHandler(getVapidPublicKey));
pushRouter.get('/status', asyncHandler(getPushStatus));
pushRouter.post(
  '/subscribe',
  optionalAuth,
  validate({ body: subscribePushSchema }),
  asyncHandler(subscribePush)
);
pushRouter.post(
  '/unsubscribe',
  validate({ body: unsubscribePushSchema }),
  asyncHandler(unsubscribePush)
);
pushRouter.patch(
  '/preferences',
  optionalAuth,
  validate({ body: updatePushPreferencesSchema }),
  asyncHandler(updatePushPrefs)
);
