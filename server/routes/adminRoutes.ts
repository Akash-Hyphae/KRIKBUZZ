import { Router } from 'express';
import {
  getAdminAudit,
  getAdminMetrics,
  getAdminProviders,
  triggerAdminProviderSync,
  updateAdminProvidersConfig,
} from '../controllers/adminController.ts';
import { getAdminReports } from '../controllers/chatController.ts';
import { requireAdmin } from '../middleware/auth.ts';
import { asyncHandler } from '../middleware/errorHandler.ts';

export const adminRouter = Router();

adminRouter.get('/audit', requireAdmin, asyncHandler(getAdminAudit));
adminRouter.get('/metrics', requireAdmin, asyncHandler(getAdminMetrics));
adminRouter.get('/reports', requireAdmin, asyncHandler(getAdminReports));
adminRouter.get('/providers', requireAdmin, asyncHandler(getAdminProviders));
adminRouter.patch('/providers/config', requireAdmin, asyncHandler(updateAdminProvidersConfig));
adminRouter.post('/providers/sync', requireAdmin, asyncHandler(triggerAdminProviderSync));
