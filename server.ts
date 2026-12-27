import http from 'node:http';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { env } from './server/config/env.ts';
import { db } from './server/db/database.ts';
import { errorHandler, notFoundHandler } from './server/middleware/errorHandler.ts';
import { apiRouter } from './server/routes/index.ts';
import { ingestionService } from './server/services/ingestionService.ts';
import { simulator } from './server/services/simulator.ts';
import { closeSocketServer, initializeSocketServer } from './server/services/socket.ts';

export async function createAppServer(options: { skipVite?: boolean } = {}) {
  await db.connect();

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  // Strict origin parser to prevent substring bypasses (e.g. evil-localhost.com)
  const isAllowedOrigin = (origin: string): boolean => {
    if (env.allowedOrigins.includes(origin)) return true;
    try {
      const parsed = new URL(origin);
      const hostname = parsed.hostname.toLowerCase();
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
      if (hostname === 'localhost' || hostname === '127.0.0.1') return true;
      if (parsed.protocol === 'https:' && hostname.endsWith('.run.app')) return true;
      return false;
    } catch {
      return false;
    }
  };

  // Reject MongoDB operator keys ($...) and dotted/prototype-pollution keys in JSON bodies and query strings
  const hasUnsafeKey = (value: unknown, depth = 0): boolean => {
    if (depth > 12 || value === null || typeof value !== 'object') return false;
    if (Array.isArray(value)) {
      return value.some((item) => hasUnsafeKey(item, depth + 1));
    }
    for (const key of Object.keys(value as Record<string, unknown>)) {
      if (
        key.startsWith('$') ||
        key.includes('.') ||
        key === '__proto__' ||
        key === 'constructor' ||
        key === 'prototype'
      ) {
        return true;
      }
      if (hasUnsafeKey((value as Record<string, unknown>)[key], depth + 1)) {
        return true;
      }
    }
    return false;
  };

  // Baseline security headers & origin-aware CORS (never wildcard * with credentials)
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    const origin = req.headers.origin;
    if (origin && isAllowedOrigin(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    if (hasUnsafeKey(req.body) || hasUnsafeKey(req.query)) {
      res.status(400).json({
        success: false,
        status: 400,
        code: 'INVALID_INPUT',
        error: 'Request contains disallowed operator or nested key syntax.',
        timestamp: new Date().toISOString(),
      });
      return;
    }
    next();
  });

  // Mount modular REST API routes
  app.use('/api', apiRouter);
  app.use('/api/*', notFoundHandler);

  // Mount Vite dev middleware or serve compiled production dist/
  let closeVite: (() => Promise<void>) | null = null;
  if (!options.skipVite) {
    if (!env.isProd) {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          hmr: process.env.DISABLE_HMR === 'true' ? false : true,
          watch: process.env.DISABLE_HMR === 'true' ? null : {},
        },
        appType: 'spa',
      });
      app.use(vite.middlewares);
      closeVite = () => vite.close();
    } else {
      const distDir = path.resolve(process.cwd(), 'dist');
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  // Centralized error boundary with consistent HTTP status & JSON envelope
  app.use(errorHandler);

  const httpServer = http.createServer(app);
  await initializeSocketServer(httpServer);

  const close = async () => {
    ingestionService.stop();
    await closeSocketServer();
    if (closeVite) await closeVite().catch(() => undefined);
    await db.close();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  };

  return { app, httpServer, close };
}

const isDirectRun =
  process.argv[1] &&
  (process.argv[1].endsWith('server.ts') || process.argv[1].endsWith('server.js'));

if (isDirectRun) {
  createAppServer()
    .then(({ httpServer }) => {
      httpServer.listen(env.port, '0.0.0.0', () => {
        console.log(`[krikbuzz] Server listening on http://localhost:${env.port} (native WebSocket + Socket.IO /ws)`);
        ingestionService.start();
        if (env.simulatorEnabled) {
          simulator.start('demo');
        }
      });

      const shutdown = async () => {
        ingestionService.stop();
        simulator.stop();
        await closeSocketServer();
        await db.close();
        httpServer.close(() => process.exit(0));
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    })
    .catch((err) => {
      console.error('[krikbuzz] Fatal boot error:', err);
      process.exit(1);
    });
}
