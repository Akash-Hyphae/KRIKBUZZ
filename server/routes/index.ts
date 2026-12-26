import { Router } from 'express';
import { listAllPlayers, listSeries } from '../controllers/matchController.ts';
import { asyncHandler } from '../middleware/errorHandler.ts';
import { validate } from '../middleware/validate.ts';
import { playersQuerySchema } from '../validators/schemas.ts';
import { adminRouter } from './adminRoutes.ts';
import { authRouter } from './authRoutes.ts';
import { healthRouter } from './healthRoutes.ts';
import { matchRouter } from './matchRoutes.ts';

export const apiRouter = Router();

apiRouter.use('/health', healthRouter);
apiRouter.use('/auth', authRouter);
apiRouter.use('/matches', matchRouter);
apiRouter.use('/admin', adminRouter);
apiRouter.get('/series', asyncHandler(listSeries));
apiRouter.get('/players', validate({ query: playersQuerySchema }), asyncHandler(listAllPlayers));
