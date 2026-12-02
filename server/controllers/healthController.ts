import type { Request, Response } from 'express';
import type { ApiHealthResponse } from '../../shared/types/index.ts';
import { cacheService } from '../services/cacheService.ts';
import { isAuthVerifierReady } from '../services/firebaseAuthAdmin.ts';
import { isLiveKitConfigured } from '../services/livekitService.ts';
import { wsHub } from '../services/wsHub.ts';

let shuttingDown = false;

export function setShuttingDown(value: boolean): void {
  shuttingDown = value;
}

export function getHealth(_req: Request, res: Response): void {
  const payload: ApiHealthResponse = {
    status: shuttingDown ? 'degraded' : 'ok',
    service: 'ms.busy',
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
    checks: {
      redis: cacheService.isRedisActive() ? 'connected' : 'fallback',
      livekit: isLiveKitConfigured() ? 'configured' : 'disabled',
      authVerifier: isAuthVerifierReady() ? 'ready' : 'unconfigured',
    },
  };
  res.status(shuttingDown ? 503 : 200).json(payload);
}

export function getReadiness(_req: Request, res: Response): void {
  if (shuttingDown || !isAuthVerifierReady()) {
    res.status(503).json({
      ready: false,
      reason: shuttingDown ? 'Server is shutting down' : 'Auth verifier unconfigured',
    });
    return;
  }

  res.status(200).json({
    ready: true,
    onlineConnections: wsHub.getOnlineCount(),
    timestamp: new Date().toISOString(),
  });
}
