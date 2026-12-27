import crypto from 'node:crypto';
import type { Request, Response } from 'express';
import { env } from '../config/env.ts';
import { db } from '../db/database.ts';
import {
  hashPassword,
  sanitizeUser,
  signToken,
  verifyPassword,
  type AuthedRequest,
} from '../middleware/auth.ts';
import { AppError } from '../middleware/errorHandler.ts';
import type { UserRecord } from '../types/cricket.ts';

function timingSafeEqualString(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

let setupAdminPromise: Promise<UserRecord> | null = null;

export async function getSetupStatus(_req: Request, res: Response): Promise<void> {
  const adminCount = await db.countAdmins();
  res.json({
    success: true,
    envAdminConfigured: Boolean(env.adminPassword),
    adminClaimed: adminCount > 0 || Boolean(env.adminPassword),
    needsSetup: adminCount === 0 && !env.adminPassword,
  });
}

export async function setupAdmin(req: Request, res: Response): Promise<void> {
  if (env.adminPassword) {
    throw new AppError(
      403,
      'ADMIN_ENV_MANAGED',
      'Administrator credentials are managed via environment configuration.'
    );
  }

  if (setupAdminPromise) {
    throw new AppError(
      409,
      'ADMIN_ALREADY_CLAIMED',
      'Administrator account setup is already in progress.'
    );
  }

  const { name, email, password } = req.body as {
    name: string;
    email: string;
    password: string;
  };

  const runSetup = async (): Promise<UserRecord> => {
    const existingAdmins = await db.countAdmins();
    if (existingAdmins > 0) {
      throw new AppError(
        409,
        'ADMIN_ALREADY_CLAIMED',
        'Administrator account has already been claimed. Please sign in.'
      );
    }

    const passwordHash = await hashPassword(password);
    const adminUser: UserRecord = {
      id: `admin-${crypto.randomUUID()}`,
      name,
      email: email.toLowerCase(),
      passwordHash,
      role: 'admin',
      favoriteTeam: 'Match Referee',
      createdAt: new Date().toISOString(),
    };

    await db.createUser(adminUser);
    await db.logAudit({
      type: 'admin_setup',
      actor: adminUser.email,
      detail: 'First-run administrator account claimed and locked.',
    });
    return adminUser;
  };

  setupAdminPromise = runSetup();
  let adminUser: UserRecord;
  try {
    adminUser = await setupAdminPromise;
  } finally {
    setupAdminPromise = null;
  }

  const token = signToken(adminUser);
  res.status(201).json({ success: true, token, user: sanitizeUser(adminUser) });
}

export async function signup(req: Request, res: Response): Promise<void> {
  const { name, email, password, favoriteTeam } = req.body as {
    name: string;
    email: string;
    password: string;
    favoriteTeam?: string;
  };
  const normalizedEmail = email.toLowerCase();

  const existing = await db.findUserByEmail(normalizedEmail);
  if (existing) {
    throw new AppError(409, 'EMAIL_EXISTS', 'An account with that email address already exists.');
  }

  const passwordHash = await hashPassword(password);
  // Server strictly enforces 'fan' role regardless of any client-supplied role property.
  const user: UserRecord = {
    id: `user-${crypto.randomUUID()}`,
    name,
    email: normalizedEmail,
    passwordHash,
    role: 'fan',
    favoriteTeam: favoriteTeam || '',
    createdAt: new Date().toISOString(),
  };

  await db.createUser(user);
  await db.logAudit({
    type: 'auth_signup',
    actor: user.email,
    detail: `Fan account registered (${user.name}).`,
  });

  const token = signToken(user);
  res.status(201).json({ success: true, token, user: sanitizeUser(user) });
}

export async function login(req: Request, res: Response): Promise<void> {
  const { email, password } = req.body as { email: string; password: string };
  const normalizedEmail = email.toLowerCase();

  if (env.adminPassword) {
    const targetEmail = (env.adminEmail || 'admin@krikbuzz.live').toLowerCase();
    if (
      timingSafeEqualString(normalizedEmail, targetEmail) &&
      timingSafeEqualString(password, env.adminPassword)
    ) {
      const adminProfile: UserRecord = {
        id: 'env-admin',
        name: 'Match Administrator',
        email: targetEmail,
        passwordHash: '',
        role: 'admin',
        favoriteTeam: 'Match Control',
        createdAt: new Date().toISOString(),
      };
      const token = signToken(adminProfile);
      res.json({ success: true, token, user: sanitizeUser(adminProfile) });
      return;
    }
  }

  const user = await db.findUserByEmail(normalizedEmail);
  if (!user) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  const valid = await verifyPassword(password, user.passwordHash);
  if (!valid) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  await db.updateUserLastLogin(user.id);
  const token = signToken(user);
  res.json({ success: true, token, user: sanitizeUser(user) });
}

export async function getMe(req: AuthedRequest, res: Response): Promise<void> {
  const payload = req.user!;
  if (payload.sub === 'env-admin') {
    res.json({
      success: true,
      user: {
        id: 'env-admin',
        name: payload.name,
        email: payload.email,
        role: 'admin',
        createdAt: new Date().toISOString(),
      },
    });
    return;
  }

  const user = await db.findUserById(payload.sub);
  if (!user) {
    throw new AppError(401, 'ACCOUNT_NOT_FOUND', 'Account no longer exists.');
  }
  res.json({ success: true, user: sanitizeUser(user) });
}
