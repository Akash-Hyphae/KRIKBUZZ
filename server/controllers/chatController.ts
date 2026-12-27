import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { db } from '../db/database.ts';
import type { AuthedRequest } from '../middleware/auth.ts';
import { AppError } from '../middleware/errorHandler.ts';
import { runFullChatModeration } from '../services/ai/index.ts';
import {
  checkChatRateLimitShared,
  sanitizeChatMessage,
} from '../services/moderation.ts';
import { broadcastToMatch } from '../services/socket.ts';
import type { ChatMessageRecord, ChatMuteRecord, ChatReportRecord } from '../types/cricket.ts';

export async function getChatMessages(req: Request, res: Response): Promise<void> {
  const matchId = String(req.params.id);
  const q = req.query as unknown as { page?: number; limit?: number; before?: string };
  const result = await db.getChatPaginated(matchId, {
    page: Number(q.page || 1),
    limit: Number(q.limit || 60),
    before: q.before,
  });
  res.json({ success: true, matchId, ...result });
}

export async function postChatMessage(req: AuthedRequest, res: Response): Promise<void> {
  const matchId = String(req.params.id);
  const user = req.user!;

  // 1. Check active admin mute before allowing message
  const activeMute = await db.getActiveAdminMute(matchId, user.sub);
  if (activeMute) {
    throw new AppError(
      403,
      'USER_MUTED',
      activeMute.reason
        ? `You are muted in this match chat: ${activeMute.reason}`
        : 'You are currently muted in this match chat by a moderator.',
      { details: { expiresAt: activeMute.expiresAt } }
    );
  }

  // 2. Shared server-side sliding-window rate limit (5 messages per 10 seconds per user)
  const rate = await checkChatRateLimitShared(user.sub);
  if (!rate.allowed) {
    await db.logAudit({
      type: 'rate_limit',
      actor: user.email,
      detail: `Rate limit hit on match ${matchId} (5 msgs / 10s).`,
    });
    throw new AppError(
      429,
      'RATE_LIMITED',
      'Slow down — maximum 5 chat messages per 10 seconds.',
      { retryAfterMs: rate.retryAfterMs }
    );
  }

  // 3. Validate & sanitize message server-side
  const sanitized = sanitizeChatMessage((req.body as { text: string }).text);
  if (!sanitized) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Chat message cannot be empty after sanitization.');
  }

  // 4. Unified moderation: fast rules -> Gemini semantic moderation -> safe fallback policy
  const modCheck = await runFullChatModeration(sanitized);
  if (!modCheck.allowed) {
    await db.logAudit({
      type: 'moderation_block',
      actor: user.email,
      detail: `Blocked by ${modCheck.source} (${modCheck.category}) in match ${matchId}.`,
    });
    throw new AppError(
      422,
      'MODERATION_REJECTED',
      modCheck.reason || 'Message rejected by moderation.',
      { details: { category: modCheck.category, moderationSource: modCheck.source } }
    );
  }

  const match = await db.getMatch(matchId);
  const overLabel = match
    ? `${Math.floor(match.totalLegalBallsCurrent / 6)}.${match.totalLegalBallsCurrent % 6}`
    : '';

  const message: ChatMessageRecord = {
    id: `chat-${crypto.randomUUID()}`,
    matchId,
    userId: user.sub,
    userName: user.name,
    userRole: user.role,
    text: sanitized,
    overLabel,
    reportCount: 0,
    moderationSource: modCheck.source === 'gemini' ? 'gemini' : 'rules',
    createdAt: new Date().toISOString(),
  };

  // Persist and broadcast ONLY accepted messages
  await db.insertChatMessage(message);
  broadcastToMatch(matchId, 'chat:message', message);

  res.status(201).json({
    success: true,
    message,
    remainingInWindow: rate.remaining,
    moderationSource: message.moderationSource,
  });
}

export async function reportChatMessage(req: AuthedRequest, res: Response): Promise<void> {
  const matchId = String(req.params.id);
  const messageId = String(req.params.messageId);
  const { reason } = req.body as { reason: ChatReportRecord['reason'] };
  const reporter = req.user!;

  const target = await db.getChatMessageById(matchId, messageId);
  if (!target) {
    throw new AppError(404, 'MESSAGE_NOT_FOUND', 'Chat message not found.');
  }

  if (target.userId === reporter.sub) {
    throw new AppError(400, 'INVALID_REPORT', 'You cannot report your own message.');
  }

  const report: ChatReportRecord = {
    id: `rep-${crypto.randomUUID()}`,
    matchId,
    messageId,
    reportedUserId: target.userId,
    reportedUserName: target.userName,
    reporterUserId: reporter.sub,
    reporterUserName: reporter.name,
    reason,
    messageSnapshot: target.text,
    createdAt: new Date().toISOString(),
  };

  try {
    await db.createChatReport(report);
  } catch (err) {
    if ((err as { code?: number }).code === 11000) {
      throw new AppError(409, 'DUPLICATE_REPORT', 'You have already reported this message.');
    }
    throw err;
  }

  await db.logAudit({
    type: 'moderation_block',
    actor: reporter.email,
    detail: `Reported message ${messageId} (${reason}) from ${target.userName}.`,
  });

  res.status(201).json({ success: true, report });
}

export async function getMyMutes(req: AuthedRequest, res: Response): Promise<void> {
  const matchId = String(req.params.id);
  const mutes = await db.getPersonalMutes(matchId, req.user!.sub);
  res.json({ success: true, matchId, mutes });
}

export async function muteUser(req: AuthedRequest, res: Response): Promise<void> {
  const matchId = String(req.params.id);
  const actor = req.user!;
  const body = req.body as {
    targetUserId: string;
    targetUserName?: string;
    scope?: 'personal' | 'admin';
    durationMinutes?: number;
    reason?: string;
  };

  if (body.targetUserId === actor.sub) {
    throw new AppError(400, 'INVALID_MUTE', 'You cannot mute yourself.');
  }

  const requestedScope = body.scope === 'admin' ? 'admin' : 'personal';
  if (requestedScope === 'admin' && actor.role !== 'admin') {
    throw new AppError(403, 'FORBIDDEN', 'Only admins can apply global match mutes.');
  }

  const expiresAt =
    requestedScope === 'admin' && body.durationMinutes
      ? new Date(Date.now() + body.durationMinutes * 60_000).toISOString()
      : requestedScope === 'admin'
        ? new Date(Date.now() + 30 * 60_000).toISOString()
        : null;

  const mute: ChatMuteRecord = {
    id: `mute-${crypto.randomUUID()}`,
    matchId,
    scope: requestedScope,
    mutedUserId: body.targetUserId,
    mutedUserName: body.targetUserName || 'Member',
    actorUserId: actor.sub,
    reason: body.reason ? sanitizeChatMessage(body.reason) : undefined,
    expiresAt,
    createdAt: new Date().toISOString(),
  };

  await db.upsertChatMute(mute);

  if (requestedScope === 'admin') {
    await db.logAudit({
      type: 'admin_action',
      actor: actor.email,
      detail: `Muted ${mute.mutedUserName} (${mute.mutedUserId}) in ${matchId} until ${expiresAt}.`,
    });
    broadcastToMatch(matchId, 'chat:user_muted', {
      matchId,
      userId: mute.mutedUserId,
      expiresAt: mute.expiresAt,
    });
  }

  res.status(201).json({ success: true, mute });
}

export async function unmuteUser(req: AuthedRequest, res: Response): Promise<void> {
  const matchId = String(req.params.id);
  const targetUserId = String(req.params.targetUserId);
  const scopeParam = req.query.scope === 'admin' ? 'admin' : 'personal';
  const actor = req.user!;

  if (scopeParam === 'admin' && actor.role !== 'admin') {
    throw new AppError(403, 'FORBIDDEN', 'Only admins can remove global match mutes.');
  }

  const removed = await db.removeChatMute(matchId, scopeParam, actor.sub, targetUserId);
  res.json({ success: true, removed, targetUserId, scope: scopeParam });
}

export async function getAdminReports(_req: Request, res: Response): Promise<void> {
  const reports = await db.listChatReports(50);
  res.json({ success: true, count: reports.length, reports });
}
