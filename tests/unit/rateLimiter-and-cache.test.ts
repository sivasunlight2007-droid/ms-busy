import { beforeEach, describe, expect, it } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import { createRateLimiter, resetInMemoryRateLimits } from '../../server/middleware/rateLimiter.ts';
import { cacheService } from '../../server/services/cacheService.ts';

function mockReqRes(ip = '127.0.0.1') {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body: unknown = null;

  const req = {
    ip,
    socket: { remoteAddress: ip },
  } as unknown as Request;

  const res = {
    setHeader(name: string, val: string) {
      headers[name] = val;
    },
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: unknown) {
      body = payload;
      return this;
    },
  } as unknown as Response;

  return {
    req,
    res,
    getHeaders: () => headers,
    getStatus: () => statusCode,
    getBody: () => body,
  };
}

describe('Rate Limiter & Cache Service', () => {
  beforeEach(() => {
    resetInMemoryRateLimits();
  });

  it('enforces per-IP rate limits and sets X-RateLimit headers', async () => {
    const limiter = createRateLimiter({
      windowMs: 10_000,
      maxRequests: 2,
      keyPrefix: 'test-ip',
      keyBy: 'ip',
    });

    const r1 = mockReqRes('10.0.0.1');
    let nextCount = 0;
    const next: NextFunction = () => {
      nextCount++;
    };

    await limiter(r1.req, r1.res, next);
    await limiter(r1.req, r1.res, next);
    expect(nextCount).toBe(2);
    expect(r1.getHeaders()['X-RateLimit-Remaining']).toBe('0');

    const r3 = mockReqRes('10.0.0.1');
    await limiter(r3.req, r3.res, next);
    expect(nextCount).toBe(2);
    expect(r3.getStatus()).toBe(429);
    expect((r3.getBody() as { error: string }).error).toBe('Too Many Requests');
  });

  it('caches values with TTL and supports single-key and prefix invalidation', async () => {
    await cacheService.set('user:session-meta:u1', { uid: 'u1' }, 60);
    await cacheService.set('user:session-meta:u2', { uid: 'u2' }, 60);

    expect(await cacheService.get<{ uid: string }>('user:session-meta:u1')).toEqual({ uid: 'u1' });

    await cacheService.invalidate('user:session-meta:u1');
    expect(await cacheService.get('user:session-meta:u1')).toBeNull();
    expect(await cacheService.get<{ uid: string }>('user:session-meta:u2')).toEqual({ uid: 'u2' });

    const cleared = await cacheService.invalidatePrefix('user:session-meta:');
    expect(cleared).toBeGreaterThanOrEqual(1);
    expect(await cacheService.get('user:session-meta:u2')).toBeNull();
  });
});
