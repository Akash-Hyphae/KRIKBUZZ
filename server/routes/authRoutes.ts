import { Router } from 'express';
import {
  getMe,
  getSetupStatus,
  login,
  setupAdmin,
  signup,
} from '../controllers/authController.ts';
import { requireAuth } from '../middleware/auth.ts';
import { asyncHandler } from '../middleware/errorHandler.ts';
import { validate } from '../middleware/validate.ts';
import { adminSetupSchema, loginSchema, signupSchema } from '../validators/schemas.ts';

export const authRouter = Router();

authRouter.get('/setup-status', asyncHandler(getSetupStatus));
authRouter.post('/setup-admin', validate({ body: adminSetupSchema }), asyncHandler(setupAdmin));
authRouter.post('/signup', validate({ body: signupSchema }), asyncHandler(signup));
authRouter.post('/login', validate({ body: loginSchema }), asyncHandler(login));
authRouter.get('/me', requireAuth, asyncHandler(getMe));
