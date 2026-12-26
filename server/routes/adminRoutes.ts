import { Router } from 'express';
import { getAdminAudit } from '../controllers/adminController.ts';
import { getAdminReports } from '../controllers/chatController.ts';
import { requireAdmin } from '../middleware/auth.ts';
import { asyncHandler } from '../middleware/errorHandler.ts';

export const adminRouter = Router();

adminRouter.get('/audit', requireAdmin, asyncHandler(getAdminAudit));
adminRouter.get('/reports', requireAdmin, asyncHandler(getAdminReports));
