import Redis from 'ioredis';
import { serverEnv } from '../config/env.ts';
import { logger } from './logger.ts';

interface MemoryEntry {
  value: string;
  expiresAt: number;
}

class CacheService {
  private redis: Redis | null = null;
  private redisConnected = false;
  private memoryCache = new Map<string, MemoryEntry>();
  private readonly maxMemoryKeys = 2000;

  constructor() {
    if (serverEnv.redisUrl) {
      this.initRedis(serverEnv.redisUrl);
    }
  }

  private initRedis(url: string): void {
    try {
      this.redis = new Redis(url, {
        maxRetriesPerRequest: 2,
        enableReadyCheck: true,
        lazyConnect: true,
        retryStrategy: (times) => Math.min(times * 250, 3000),
      });

      this.redis.on('ready', () => {
        this.redisConnected = true;
        logger.info('Redis cache connected');
      });

      this.redis.on('error', (err) => {
        this.redisConnected = false;
        logger.warn('Redis unavailable, using bounded in-memory fallback', { err });
      });

      this.redis.connect().catch((err) => {
        this.redisConnected = false;
        logger.warn('Redis initial connect skipped, using in-memory fallback', { err });
      });
    } catch (err) {
      this.redisConnected = false;
      logger.warn('Redis init failed, using in-memory fallback', { err });
    }
  }

  public isRedisActive(): boolean {
    return Boolean(this.redis && this.redisConnected);
  }

  public getRedisClient(): Redis | null {
    return this.isRedisActive() ? this.redis : null;
  }

  public async get<T>(key: string): Promise<T | null> {
    if (this.redis && this.redisConnected) {
      try {
        const raw = await this.redis.get(key);
        return raw ? (JSON.parse(raw) as T) : null;
      } catch (err) {
        logger.warn('Redis GET failed, falling back to memory', { key, err });
      }
    }

    const entry = this.memoryCache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.memoryCache.delete(key);
      return null;
    }
    return JSON.parse(entry.value) as T;
  }

  public async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    const serialized = JSON.stringify(value);
    if (this.redis && this.redisConnected) {
      try {
        await this.redis.set(key, serialized, 'EX', ttlSeconds);
        return;
      } catch (err) {
        logger.warn('Redis SET failed, falling back to memory', { key, err });
      }
    }

    if (this.memoryCache.size >= this.maxMemoryKeys) {
      const oldestKey = this.memoryCache.keys().next().value;
      if (oldestKey) this.memoryCache.delete(oldestKey);
    }
    this.memoryCache.set(key, {
      value: serialized,
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
  }

  public async invalidate(key: string): Promise<void> {
    this.memoryCache.delete(key);
    if (this.redis && this.redisConnected) {
      try {
        await this.redis.del(key);
      } catch (err) {
        logger.warn('Redis DEL failed', { key, err });
      }
    }
  }

  public async invalidatePrefix(prefix: string): Promise<number> {
    let deletedCount = 0;
    for (const k of this.memoryCache.keys()) {
      if (k.startsWith(prefix)) {
        this.memoryCache.delete(k);
        deletedCount++;
      }
    }
    if (this.redis && this.redisConnected) {
      try {
        let cursor = '0';
        do {
          const [nextCursor, keys] = await this.redis.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 100);
          cursor = nextCursor;
          if (keys.length > 0) {
            await this.redis.del(...keys);
            deletedCount += keys.length;
          }
        } while (cursor !== '0');
      } catch (err) {
        logger.warn('Redis prefix invalidation failed', { prefix, err });
      }
    }
    return deletedCount;
  }

  public async close(): Promise<void> {
    this.memoryCache.clear();
    if (this.redis) {
      await this.redis.quit().catch(() => {});
      this.redisConnected = false;
    }
  }
}

export const cacheService = new CacheService();
