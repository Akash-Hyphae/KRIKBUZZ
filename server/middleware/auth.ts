import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.ts';
import type { SafeUser, UserRecord, UserRole } from '../types/cricket.ts';
import { AppError } from './errorHandler.ts';

export interface AuthTokenPayload {
  sub: string;
  email: string;
  name: string;
  role: UserRole;
}

export interface AuthedRequest extends Request {
  user?: AuthTokenPayload;
}

export function sanitizeUser(user: UserRecord): SafeUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    favoriteTeam: user.favoriteTeam,
    createdAt: user.createdAt,
  };
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  if (!hash || hash.startsWith('!')) return false;
  return bcrypt.compare(password, hash);
}

export function signToken(user: { id: string; email: string; name: string; role: UserRole }): string {
  const payload: AuthTokenPayload = {
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
  };
  return jwt.sign(payload, env.jwtSecret, { algorithm: 'HS256', expiresIn: '24h' });
}

export function verifyToken(token: string): AuthTokenPayload | null {
  try {
    const decoded = jwt.verify(token, env.jwtSecret, { algorithms: ['HS256'] }) as AuthTokenPayload;
    if (!decoded?.sub || (decoded.role !== 'fan' && decoded.role !== 'admin')) return null;
    return decoded;
  } catch {
    return null;
  }
}

function extractBearer(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

export function optionalAuth(req: AuthedRequest, _res: Response, next: NextFunction): void {
  const token = extractBearer(req);
  if (token) {
    const payload = verifyToken(token);
    if (payload) req.user = payload;
  }
  next();
}

export function requireAuth(req: AuthedRequest, _res: Response, next: NextFunction): void {
  const token = extractBearer(req);
  if (!token) {
    next(new AppError(401, 'AUTH_REQUIRED', 'Authentication required. Please sign in to continue.'));
    return;
  }
  const payload = verifyToken(token);
  if (!payload) {
    next(new AppError(401, 'INVALID_TOKEN', 'Your session has expired or is invalid. Please sign in again.'));
    return;
  }
  req.user = payload;
  next();
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthedRequest, _res: Response, next: NextFunction): void => {
    const token = extractBearer(req);
    if (!token) {
      next(new AppError(401, 'AUTH_REQUIRED', 'Authentication required for this resource.'));
      return;
    }
    const payload = verifyToken(token);
    if (!payload) {
      next(new AppError(401, 'INVALID_TOKEN', 'Invalid or expired authentication token.'));
      return;
    }
    if (!allowedRoles.includes(payload.role)) {
      next(
        new AppError(
          403,
          'FORBIDDEN',
          `Forbidden: requires one of roles [${allowedRoles.join(', ')}].`
        )
      );
      return;
    }
    req.user = payload;
    next();
  };
}

export const requireAdmin = requireRole('admin');
