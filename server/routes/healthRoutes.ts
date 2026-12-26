import { Router } from 'express';
import { getHealth } from '../controllers/healthController.ts';
import { asyncHandler } from '../middleware/errorHandler.ts';

export const healthRouter = Router();

healthRouter.get('/', asyncHandler(getHealth));
