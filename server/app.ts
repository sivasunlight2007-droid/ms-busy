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
  if (serverEnv.appUrl) {
    try {
      allowed.add(new URL(serverEnv.appUrl).origin);
    } catch {
      // Ignore invalid APP_URL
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

export function createExpressApp() {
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

  // Strict CORS allowlist: never wildcard authenticated endpoints
  app.use(
    cors({
      origin: (
        origin: string | undefined,
        callback: (err: Error | null, allow?: boolean) => void
      ) => {
        if (!origin) return callback(null, true);
        if (allowedOrigins.has(origin)) {
          return callback(null, true);
        }
        return callback(new HttpError(403, 'Origin not allowed by CORS'));
      },
      credentials: true,
    })
  );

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

  app.use(errorHandler);
  return app;
}
