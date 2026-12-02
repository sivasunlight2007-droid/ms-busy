import type { NextFunction, Request, Response } from 'express';
import { cacheService } from '../services/cacheService.ts';
import type { AuthenticatedRequest } from './auth.ts';

interface WindowCounter {
  count: number;
  resetAt: number;
}

export interface RateLimitOptions {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
  keyBy?: 'ip' | 'user';
}

const memoryCounters = new Map<string, WindowCounter>();

export function createRateLimiter(options: RateLimitOptions) {
  const windowSeconds = Math.max(1, Math.ceil(options.windowMs / 1000));

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const authReq = req as AuthenticatedRequest;
    const identity =
      options.keyBy === 'user' && authReq.user?.uid
        ? `user:${authReq.user.uid}`
        : `ip:${req.ip || req.socket.remoteAddress || 'unknown'}`;

    const key = `rl:${options.keyPrefix}:${identity}`;
    const redis = cacheService.getRedisClient();

    let count = 1;
    let resetEpochSeconds = Math.ceil((Date.now() + options.windowMs) / 1000);

    if (redis) {
      try {
        const tx = redis.multi();
        tx.incr(key);
        tx.ttl(key);
        const results = await tx.exec();
        const currentCount = Number(results?.[0]?.[1] ?? 1);
        const currentTtl = Number(results?.[1]?.[1] ?? -1);
        if (currentTtl < 0) {
          await redis.expire(key, windowSeconds);
        }
        count = currentCount;
        resetEpochSeconds = Math.ceil(Date.now() / 1000) + (currentTtl > 0 ? currentTtl : windowSeconds);
      } catch {
        // Fall through to bounded in-memory limiter if Redis hiccups
        const fallback = incrementMemoryCounter(key, options.windowMs);
        count = fallback.count;
        resetEpochSeconds = Math.ceil(fallback.resetAt / 1000);
      }
    } else {
      const mem = incrementMemoryCounter(key, options.windowMs);
      count = mem.count;
      resetEpochSeconds = Math.ceil(mem.resetAt / 1000);
    }

    const remaining = Math.max(0, options.maxRequests - count);
    res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(resetEpochSeconds));

    if (count > options.maxRequests) {
      res.status(429).json({
        error: 'Too Many Requests',
        message: 'Rate limit exceeded. Please wait before retrying.',
        retryAfterSeconds: Math.max(1, resetEpochSeconds - Math.floor(Date.now() / 1000)),
      });
      return;
    }

    next();
  };
}

function incrementMemoryCounter(key: string, windowMs: number): WindowCounter {
  const now = Date.now();
  const existing = memoryCounters.get(key);
  if (!existing || now >= existing.resetAt) {
    if (memoryCounters.size > 10000) {
      memoryCounters.clear();
    }
    const fresh: WindowCounter = { count: 1, resetAt: now + windowMs };
    memoryCounters.set(key, fresh);
    return fresh;
  }
  existing.count += 1;
  return existing;
}

export function resetInMemoryRateLimits(): void {
  memoryCounters.clear();
}
