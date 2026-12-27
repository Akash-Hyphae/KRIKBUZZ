import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { ZodError } from 'zod';
import { env } from '../config/env.ts';

export class AppError extends Error {
  status: number;
  code: string;
  details?: unknown;
  retryAfterMs?: number;

  constructor(
    status: number,
    code: string,
    message: string,
    options?: { details?: unknown; retryAfterMs?: number }
  ) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = options?.details;
    this.retryAfterMs = options?.retryAfterMs;
  }
}

export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  const timestamp = new Date().toISOString();

  if (err instanceof AppError) {
    res.status(err.status).json({
      success: false,
      status: err.status,
      code: err.code,
      error: err.message,
      ...(err.details !== undefined ? { details: err.details } : {}),
      ...(err.retryAfterMs !== undefined ? { retryAfterMs: err.retryAfterMs } : {}),
      timestamp,
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      status: 400,
      code: 'VALIDATION_ERROR',
      error: err.issues[0]?.message || 'Request validation failed.',
      details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      timestamp,
    });
    return;
  }

  const maybeErr = err as { code?: number; name?: string; message?: string; status?: number };

  // MongoDB duplicate key (unique compound index violations)
  if (maybeErr?.code === 11000) {
    res.status(409).json({
      success: false,
      status: 409,
      code: 'CONFLICT',
      error: maybeErr.message || 'A duplicate record already exists.',
      timestamp,
    });
    return;
  }

  if (maybeErr?.name === 'CastError') {
    res.status(400).json({
      success: false,
      status: 400,
      code: 'INVALID_IDENTIFIER',
      error: 'Invalid resource identifier format.',
      timestamp,
    });
    return;
  }

  if (maybeErr?.name === 'ValidationError') {
    res.status(400).json({
      success: false,
      status: 400,
      code: 'SCHEMA_VALIDATION_ERROR',
      error: maybeErr.message || 'Document failed database validation.',
      timestamp,
    });
    return;
  }

  const status = typeof maybeErr?.status === 'number' ? maybeErr.status : 500;
  if (status >= 500) {
    console.error('[error]', maybeErr?.message || err);
  }
  const safeMessage =
    status >= 500 && env.isProd
      ? status === 503
        ? 'Service temporarily unavailable.'
        : 'Internal server error.'
      : maybeErr?.message || 'Internal server error.';
  res.status(status).json({
    success: false,
    status,
    code: status === 503 ? 'SERVICE_UNAVAILABLE' : status >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR',
    error: safeMessage,
    timestamp,
  });
}

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    success: false,
    status: 404,
    code: 'NOT_FOUND',
    error: `API endpoint not found: ${req.method} ${req.path}`,
    timestamp: new Date().toISOString(),
  });
}
