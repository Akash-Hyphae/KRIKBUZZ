import { Router } from 'express';
import { simulateMatch } from '../controllers/adminController.ts';
import {
  askAnalyst,
  getAnalystBriefing,
  getInningsSummaryAI,
} from '../controllers/aiController.ts';
import {
  getMatchAnalytics,
  getMoments,
  getPulse,
  postPulse,
  runWhatIf,
  shareMoment,
} from '../controllers/analyticsController.ts';
import {
  getChatMessages,
  getMyMutes,
  muteUser,
  postChatMessage,
  reportChatMessage,
  unmuteUser,
} from '../controllers/chatController.ts';
import {
  getMatchBalls,
  getMatchById,
  getMatchCommentary,
  getMatchInnings,
  getMatchNotifications,
  getMatchOver,
  getMatchPlayers,
  listMatches,
  listRealMatchesOverview,
  markNotificationRead,
  searchMatchesAndTeams,
  syncRealMatches,
} from '../controllers/matchController.ts';
import {
  createPrediction,
  getLeaderboard,
  getMyPredictions,
} from '../controllers/predictionController.ts';
import { optionalAuth, requireAdmin, requireAuth } from '../middleware/auth.ts';
import { asyncHandler } from '../middleware/errorHandler.ts';
import { validate } from '../middleware/validate.ts';
import {
  analystBodySchema,
  askSchema,
  ballsQuerySchema,
  chatBodySchema,
  chatMessageParamsSchema,
  chatQuerySchema,
  commentaryQuerySchema,
  inningsParamsSchema,
  matchIdParamsSchema,
  momentParamsSchema,
  muteParamsSchema,
  muteUserSchema,
  notificationParamsSchema,
  notificationsQuerySchema,
  overParamsSchema,
  predictionSchema,
  pulseSchema,
  reportChatSchema,
  simulateSchema,
  whatIfSchema,
} from '../validators/schemas.ts';

export const matchRouter = Router();

matchRouter.get('/', asyncHandler(listMatches));
matchRouter.get('/real', asyncHandler(listRealMatchesOverview));
matchRouter.get('/search', asyncHandler(searchMatchesAndTeams));
matchRouter.post('/sync', asyncHandler(syncRealMatches));
matchRouter.get('/:id', validate({ params: matchIdParamsSchema }), asyncHandler(getMatchById));
matchRouter.get(
  '/:id/innings',
  validate({ params: matchIdParamsSchema }),
  asyncHandler(getMatchInnings)
);
matchRouter.get(
  '/:id/players',
  validate({ params: matchIdParamsSchema }),
  asyncHandler(getMatchPlayers)
);
matchRouter.get(
  '/:id/balls',
  validate({ params: matchIdParamsSchema, query: ballsQuerySchema }),
  asyncHandler(getMatchBalls)
);
matchRouter.get(
  '/:id/over/:overNumber',
  validate({ params: overParamsSchema }),
  asyncHandler(getMatchOver)
);
matchRouter.get(
  '/:id/commentary',
  validate({ params: matchIdParamsSchema, query: commentaryQuerySchema }),
  asyncHandler(getMatchCommentary)
);
matchRouter.get(
  '/:id/notifications',
  validate({ params: matchIdParamsSchema, query: notificationsQuerySchema }),
  asyncHandler(getMatchNotifications)
);
matchRouter.post(
  '/:id/notifications/:notificationId/read',
  requireAuth,
  validate({ params: notificationParamsSchema }),
  asyncHandler(markNotificationRead)
);

// Predictions & Leaderboard
matchRouter.post(
  '/:id/predictions',
  requireAuth,
  validate({ params: matchIdParamsSchema, body: predictionSchema }),
  asyncHandler(createPrediction)
);
matchRouter.get(
  '/:id/predictions/me',
  requireAuth,
  validate({ params: matchIdParamsSchema }),
  asyncHandler(getMyPredictions)
);
matchRouter.get(
  '/:id/leaderboard',
  validate({ params: matchIdParamsSchema }),
  asyncHandler(getLeaderboard)
);

// Fan Chat (paginated GET + rate-limited/moderated POST)
matchRouter.get(
  '/:id/chat',
  validate({ params: matchIdParamsSchema, query: chatQuerySchema }),
  asyncHandler(getChatMessages)
);
matchRouter.post(
  '/:id/chat',
  requireAuth,
  validate({ params: matchIdParamsSchema, body: chatBodySchema }),
  asyncHandler(postChatMessage)
);
matchRouter.post(
  '/:id/chat/:messageId/report',
  requireAuth,
  validate({ params: chatMessageParamsSchema, body: reportChatSchema }),
  asyncHandler(reportChatMessage)
);
matchRouter.get(
  '/:id/chat/mutes',
  requireAuth,
  validate({ params: matchIdParamsSchema }),
  asyncHandler(getMyMutes)
);
matchRouter.post(
  '/:id/chat/mute',
  requireAuth,
  validate({ params: matchIdParamsSchema, body: muteUserSchema }),
  asyncHandler(muteUser)
);
matchRouter.delete(
  '/:id/chat/mute/:targetUserId',
  requireAuth,
  validate({ params: muteParamsSchema }),
  asyncHandler(unmuteUser)
);

// Grounded Gemini AI Layer (Ask the Match, Innings Summary, Cricket Analyst)
matchRouter.post(
  '/:id/ask',
  validate({ params: matchIdParamsSchema, body: askSchema }),
  asyncHandler(askAnalyst)
);
matchRouter.get(
  '/:id/innings/:inningsNumber/summary',
  validate({ params: inningsParamsSchema }),
  asyncHandler(getInningsSummaryAI)
);
matchRouter.post(
  '/:id/analyst',
  validate({ params: matchIdParamsSchema, body: analystBodySchema }),
  asyncHandler(getAnalystBriefing)
);

// Analytics, What-If, FanReaction/Pulse, Moments
matchRouter.get(
  '/:id/analytics',
  validate({ params: matchIdParamsSchema }),
  asyncHandler(getMatchAnalytics)
);
matchRouter.post(
  '/:id/whatif',
  validate({ params: matchIdParamsSchema, body: whatIfSchema }),
  asyncHandler(runWhatIf)
);
matchRouter.get(
  '/:id/pulse',
  validate({ params: matchIdParamsSchema }),
  asyncHandler(getPulse)
);
matchRouter.post(
  '/:id/pulse',
  optionalAuth,
  validate({ params: matchIdParamsSchema, body: pulseSchema }),
  asyncHandler(postPulse)
);
matchRouter.get(
  '/:id/moments',
  validate({ params: matchIdParamsSchema }),
  asyncHandler(getMoments)
);
matchRouter.post(
  '/:id/moments/:momentId/share',
  validate({ params: momentParamsSchema }),
  asyncHandler(shareMoment)
);

// Admin-only simulator control
matchRouter.post(
  '/:id/simulate',
  requireAdmin,
  validate({ params: matchIdParamsSchema, body: simulateSchema }),
  asyncHandler(simulateMatch)
);
