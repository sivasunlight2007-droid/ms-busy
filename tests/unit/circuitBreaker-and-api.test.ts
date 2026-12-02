import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../../server/services/firebaseAuthAdmin.ts', () => ({
  isAuthVerifierReady: () => true,
  verifyFirebaseIdToken: vi.fn(async (token: string) => {
    if (token === 'valid-test-token') {
      return {
        uid: 'user_test_1',
        name: 'Test User',
        email: 'test@ms.busy',
        email_verified: true,
      };
    }
    if (token === 'unverified-test-token') {
      return {
        uid: 'user_unverified',
        name: 'Unverified User',
        email: 'unverified@ms.busy',
        email_verified: false,
      };
    }
    throw new Error('Invalid token');
  }),
}));

import { createExpressApp } from '../../server/app.ts';
import { serverEnv } from '../../server/config/env.ts';
import {
  createResilientBreaker,
  retryIdempotentWithJitter,
} from '../../server/services/circuitBreaker.ts';
import {
  LiveKitNotConfiguredError,
  getIceServers,
  isLiveKitConfigured,
  mintCallAccessToken,
} from '../../server/services/livekitService.ts';

describe('Circuit Breaker & Backend REST API', () => {
  let server: http.Server;
  let baseUrl = '';

  beforeAll(async () => {
    const app = createExpressApp();
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('serves /health and /ready endpoints and reports livekit disabled when unconfigured', async () => {
    const healthRes = await fetch(`${baseUrl}/health`);
    expect(healthRes.status).toBe(200);
    const healthJson = (await healthRes.json()) as {
      status: string;
      service: string;
      checks: { redis: string; livekit: string; authVerifier: string };
    };
    expect(healthJson.status).toBe('ok');
    expect(healthJson.service).toBe('ms.busy');
    if (!isLiveKitConfigured()) {
      expect(healthJson.checks.livekit).toBe('disabled');
    }

    const readyRes = await fetch(`${baseUrl}/ready`);
    expect(readyRes.status).toBe(200);
    const readyJson = (await readyRes.json()) as { ready: boolean };
    expect(readyJson.ready).toBe(true);
  });

  it('rejects unauthenticated and unverified requests to protected call endpoints', async () => {
    const statusRes = await fetch(`${baseUrl}/api/v1/calls/status`);
    expect(statusRes.status).toBe(401);

    const unverifiedRes = await fetch(`${baseUrl}/api/v1/calls/status`, {
      headers: { Authorization: 'Bearer unverified-test-token' },
    });
    expect(unverifiedRes.status).toBe(403);

    const tokenRes = await fetch(`${baseUrl}/api/v1/calls/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chatId: 'dm_1', roomName: 'room_1', callType: 'audio' }),
    });
    expect(tokenRes.status).toBe(401);

    const iceRes = await fetch(`${baseUrl}/api/v1/calls/ice-servers`);
    expect(iceRes.status).toBe(401);
  });

  it('reports calling disabled via GET /api/v1/calls/status and returns 503 on call token/ice-servers when LiveKit is unconfigured', async () => {
    expect(isLiveKitConfigured()).toBe(false);

    const statusRes = await fetch(`${baseUrl}/api/v1/calls/status`, {
      headers: { Authorization: 'Bearer valid-test-token' },
    });
    expect(statusRes.status).toBe(200);
    const statusJson = (await statusRes.json()) as {
      enabled: boolean;
      provider: string;
      reason: string | null;
    };
    expect(statusJson).toEqual({
      enabled: false,
      provider: 'livekit',
      reason: expect.stringContaining('LIVEKIT_URL'),
    });

    const tokenRes = await fetch(`${baseUrl}/api/v1/calls/token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer valid-test-token',
      },
      body: JSON.stringify({ chatId: 'dm_1', roomName: 'room_1', callType: 'audio' }),
    });
    expect(tokenRes.status).toBe(503);
    const tokenJson = (await tokenRes.json()) as { error: string; message: string };
    expect(tokenJson.error).toBe('Service Unavailable');
    expect(tokenJson.message).toContain('disabled');

    const iceRes = await fetch(`${baseUrl}/api/v1/calls/ice-servers`, {
      headers: { Authorization: 'Bearer valid-test-token' },
    });
    expect(iceRes.status).toBe(503);

    await expect(mintCallAccessToken('user_1', 'Test User', 'room_1')).rejects.toBeInstanceOf(
      LiveKitNotConfiguredError
    );
  });

  it('keeps TURN configuration server-side only without VITE_ prefix', () => {
    expect(typeof serverEnv.turnUrl).toBe('string');
    expect(typeof serverEnv.turnUsername).toBe('string');
    expect(typeof serverEnv.turnCredential).toBe('string');
    const ice = getIceServers();
    expect(ice.length).toBeGreaterThanOrEqual(2);
    expect(ice[0]?.urls).toContain('stun:');
  });

  it('opens circuit breaker on repeated failures and returns safe fallback', async () => {
    let attempts = 0;
    const breaker = createResilientBreaker(
      async () => {
        attempts++;
        throw new Error('Upstream LiveKit unreachable');
      },
      {
        name: 'test-livekit',
        timeoutMs: 500,
        errorThresholdPercentage: 50,
        resetTimeoutMs: 5000,
        fallback: () => ({ mode: 'livekit', degraded: true }),
      }
    );

    const r1 = await breaker.fire();
    const r2 = await breaker.fire();
    const r3 = await breaker.fire();
    expect(r1).toEqual({ mode: 'livekit', degraded: true });
    expect(r2).toEqual({ mode: 'livekit', degraded: true });
    expect(r3).toEqual({ mode: 'livekit', degraded: true });
    expect(breaker.opened).toBe(true);

    // Subsequent call immediately hits fallback without calling upstream action
    const prevAttempts = attempts;
    const r4 = await breaker.fire();
    expect(r4).toEqual({ mode: 'livekit', degraded: true });
    expect(attempts).toBe(prevAttempts);
  });

  it('retries idempotent reads with exponential backoff and jitter', async () => {
    let count = 0;
    const val = await retryIdempotentWithJitter(
      async () => {
        count++;
        if (count < 3) throw new Error('Transient error');
        return 'ok';
      },
      3,
      10
    );
    expect(val).toBe('ok');
    expect(count).toBe(3);
  });

  it('validates default server environment cleanly for Render production boot', async () => {
    const { validateServerEnv } = await import('../../server/config/env.ts');
    const result = validateServerEnv();
    expect(result.errors).toEqual([]);
  });

  it('allows same-origin and proxied Render Origin headers on API & static paths while rejecting cross-origin API calls', async () => {
    const sameOriginRes = await fetch(`${baseUrl}/api/v1/users/me`, {
      headers: {
        Authorization: 'Bearer valid-test-token',
        Origin: baseUrl,
      },
    });
    expect(sameOriginRes.status).toBe(200);
    expect(sameOriginRes.headers.get('access-control-allow-origin')).toBe(baseUrl);

    const proxiedRes = await new Promise<{
      status: number;
      acao: string | undefined;
    }>((resolve, reject) => {
      const url = new URL(`${baseUrl}/api/v1/users/me`);
      const req = http.request(
        {
          hostname: url.hostname,
          port: url.port,
          path: url.pathname,
          method: 'GET',
          headers: {
            Authorization: 'Bearer valid-test-token',
            Host: 'ms-busy.onrender.com',
            'X-Forwarded-Proto': 'https',
            Origin: 'https://ms-busy.onrender.com',
          },
        },
        (res) => {
          res.resume();
          res.on('end', () => {
            resolve({
              status: res.statusCode ?? 0,
              acao: res.headers['access-control-allow-origin'] as string | undefined,
            });
          });
        }
      );
      req.on('error', reject);
      req.end();
    });
    expect(proxiedRes.status).toBe(200);
    expect(proxiedRes.acao).toBe('https://ms-busy.onrender.com');

    const evilApiRes = await fetch(`${baseUrl}/api/v1/users/me`, {
      headers: {
        Authorization: 'Bearer valid-test-token',
        Origin: 'https://evil-attacker.example.com',
      },
    });
    expect(evilApiRes.status).toBe(403);
  });
});
