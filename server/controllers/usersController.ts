import type { Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import { cacheService } from '../services/cacheService.ts';
import { SCHEMA_LIMITS } from '../../shared/validation/schemas.ts';

export async function getCurrentUserContext(req: AuthenticatedRequest, res: Response): Promise<void> {
  const user = req.user;
  if (!user) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  // Non-sensitive session metadata cached briefly per user (never caching authorization decisions)
  const cacheKey = `user:session-meta:${user.uid}`;
  const cached = await cacheService.get<{ uid: string; limits: typeof SCHEMA_LIMITS }>(cacheKey);
  if (cached) {
    res.status(200).json(cached);
    return;
  }

  const payload = {
    uid: user.uid,
    emailVerified: Boolean(user.email_verified),
    limits: SCHEMA_LIMITS,
  };
  await cacheService.set(cacheKey, payload, 60);
  res.status(200).json(payload);
}

export async function invalidateUserCache(req: AuthenticatedRequest, res: Response): Promise<void> {
  const uid = req.user?.uid;
  if (!uid) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  await cacheService.invalidate(`user:session-meta:${uid}`);
  res.status(200).json({ invalidated: true });
}
