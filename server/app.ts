import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { serverEnv } from './config/env.ts';
import { getHealth, getReadiness } from './controllers/healthController.ts';
import { errorHandler, HttpError } from './middleware/errorHandler.ts';
import { createRateLimiter } from './middleware/rateLimiter.ts';
import { v1Router } from './routes/v1/index.ts';

function getAllowedCorsOrigins(): Set<string> {
  const allowed = new Set<string>(serverEnv.corsAllowedOrigins);
  for (const urlCandidate of [serverEnv.appUrl, serverEnv.renderExternalUrl]) {
    if (!urlCandidate) continue;
    try {
      allowed.add(new URL(urlCandidate).origin);
    } catch {
      // Validated at startup by validateServerEnv()
    }
  }
  if (!serverEnv.isProduction) {
    allowed.add('http://localhost:3000');
    allowed.add('http://127.0.0.1:3000');
    allowed.add('http://localhost:8080');
    allowed.add('http://127.0.0.1:8080');
  }
  return allowed;
}

function getRequestOrigin(req: express.Request): string | null {
  const host = req.get('host')?.trim();
  if (!host) return null;
  const proto = req.protocol || 'http';
  try {
    return new URL(`${proto}://${host}`).origin;
  } catch {
    return null;
  }
}

export function createExpressApp(options: { attachErrorHandler?: boolean } = {}) {
  const attachErrorHandler = options.attachErrorHandler ?? true;
  const app = express();
  app.set('trust proxy', 1);

  // Security headers tuned for Firebase Google Sign-In popup & WebRTC/LiveKit media
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
    })
  );

  const allowedOrigins = getAllowedCorsOrigins();

  // Strict CORS allowlist for APIs while allowing same-origin requests & static assets
  app.use((req, res, next) => {
    const origin = req.header('Origin');
    if (!origin) {
      next();
      return;
    }

    const requestOrigin = getRequestOrigin(req);
    if (allowedOrigins.has(origin) || (requestOrigin !== null && origin === requestOrigin)) {
      cors({ origin, credentials: true })(req, res, next);
      return;
    }

    // Never block static frontend assets (module scripts/stylesheets with crossorigin)
    const isStaticRead =
      (req.method === 'GET' || req.method === 'HEAD') &&
      !req.path.startsWith('/api') &&
      req.path !== '/ws';
    if (isStaticRead) {
      cors({ origin, credentials: false })(req, res, next);
      return;
    }

    next(new HttpError(403, 'Origin not allowed by CORS'));
  });

  // Payload size caps to prevent resource exhaustion
  app.use(express.json({ limit: '256kb' }));
  app.use(express.urlencoded({ extended: false, limit: '64kb' }));

  const globalIpLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 300,
    keyPrefix: 'global-ip',
    keyBy: 'ip',
  });

  // Root-level Kubernetes & load-balancer probes
  app.get('/health', getHealth);
  app.get('/ready', getReadiness);

  // Versioned API routes
  app.use('/api/v1', globalIpLimiter, v1Router);

  // API 404 fallback
  app.use('/api', (_req, res) => {
    res.status(404).json({
      error: 'Not Found',
      message: 'API endpoint does not exist.',
    });
  });

  if (attachErrorHandler) {
    app.use(errorHandler);
  }
  return app;
}
