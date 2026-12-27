import { z } from 'zod';

export const matchIdParamsSchema = z.object({
  id: z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/, 'Invalid match ID format.'),
});

export const overParamsSchema = z.object({
  id: z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/, 'Invalid match ID format.'),
  overNumber: z.coerce.number().int().min(1).max(500),
});

export const momentParamsSchema = z.object({
  id: z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/, 'Invalid match ID format.'),
  momentId: z.string().trim().min(1).max(120),
});

export const notificationParamsSchema = z.object({
  id: z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/, 'Invalid match ID format.'),
  notificationId: z.string().trim().min(1).max(120),
});

export const signupSchema = z.object({
  name: z.string().trim().min(2).max(48),
  email: z.string().trim().email().max(120),
  password: z.string().min(6).max(100),
  favoriteTeam: z.string().trim().max(40).optional(),
});

export const loginSchema = z.object({
  email: z.string().trim().email().max(120),
  password: z.string().min(1).max(100),
});

export const adminSetupSchema = z.object({
  name: z.string().trim().min(2).max(48),
  email: z.string().trim().email().max(120),
  password: z.string().min(8).max(100),
});

export const ballsQuerySchema = z.object({
  since: z.coerce.number().int().min(0).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  innings: z.coerce.number().int().min(1).max(4).optional(),
  order: z.enum(['asc', 'desc']).optional(),
});

export const chatQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(60),
  before: z.string().trim().optional(),
});

export const commentaryQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(40),
  highlightsOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

export const notificationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  type: z
    .enum(['wicket', 'milestone', 'prediction_scored', 'over_complete', 'admin_alert'])
    .optional(),
});

export const chatMessageParamsSchema = z.object({
  id: z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/, 'Invalid match ID format.'),
  messageId: z.string().trim().min(1).max(120),
});

export const muteParamsSchema = z.object({
  id: z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/, 'Invalid match ID format.'),
  targetUserId: z.string().trim().min(1).max(120),
});

export const predictionSchema = z
  .object({
    innings: z.number().int().min(1).max(4).optional(),
    over: z.number().int().min(1).max(450).optional(),
    overNumber: z.number().int().min(1).max(450).optional(),
    bucket: z.enum(['0-5', '6-10', '11+']),
  })
  .superRefine((data, ctx) => {
    if (data.over === undefined && data.overNumber === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['over'],
        message: 'A valid integer over number (over or overNumber) is required.',
      });
      return;
    }
    if (data.over !== undefined && data.overNumber !== undefined && data.over !== data.overNumber) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['over'],
        message: 'Conflicting values supplied for over and overNumber.',
      });
    }
  });

export const chatBodySchema = z.object({
  text: z.string().trim().min(1).max(400),
});

export const reportChatSchema = z.object({
  reason: z.enum(['abuse', 'spam', 'harassment', 'off_topic']),
});

export const muteUserSchema = z.object({
  targetUserId: z.string().trim().min(1).max(120),
  targetUserName: z.string().trim().min(1).max(80).optional(),
  scope: z.enum(['personal', 'admin']).optional(),
  durationMinutes: z.number().int().min(1).max(1440).optional(),
  reason: z.string().trim().max(200).optional(),
});

export const askSchema = z.object({
  question: z.string().trim().min(2).max(320),
});

export const inningsParamsSchema = z.object({
  id: z.string().trim().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/, 'Invalid match ID format.'),
  inningsNumber: z.coerce.number().int().min(1).max(4),
});

export const analystBodySchema = z.object({
  focus: z.enum(['situation', 'batting', 'bowling', 'tactical']).optional(),
  question: z.string().trim().max(320).optional(),
});

export const simulateSchema = z
  .object({
    action: z.enum(['start', 'stop', 'step', 'interval', 'reset']).default('step'),
    intervalMs: z.number().int().min(800).max(3000).optional(),
    ball: z
      .object({
        runsOffBat: z.number().int().min(0).max(6).optional(),
        extraType: z.enum(['none', 'wide', 'noball', 'bye', 'legbye']).optional(),
        extras: z.number().int().min(0).max(5).optional(),
        isWicket: z.boolean().optional(),
        wicketType: z.enum(['bowled', 'caught', 'lbw', 'runout', 'stumped']).optional(),
        commentary: z.string().trim().max(220).optional(),
      })
      .optional(),
  })
  .default({ action: 'step' });

export const whatIfSchema = z.object({
  oversToSimulate: z.number().int().min(1).max(90),
  tempo: z.enum(['defensive', 'balanced', 'aggressive']),
  extraWickets: z.number().int().min(0).max(10),
});

export const pulseSchema = z.object({
  kind: z.enum(['vote', 'cheer', 'ball_reaction']),
  key: z.string().trim().min(1).max(40),
  seq: z.number().int().min(1).optional(),
});

export const playersQuerySchema = z.object({
  teamCode: z.string().trim().max(10).optional(),
  role: z.enum(['batter', 'bowler', 'all_rounder', 'wicketkeeper']).optional(),
});
