import type { Response } from 'express';
import type { CallingStatusResponse } from '../../shared/types/index.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import {
  LiveKitNotConfiguredError,
  getIceServers,
  isLiveKitConfigured,
  mintCallAccessToken,
} from '../services/livekitService.ts';

export function getCallingStatus(_req: AuthenticatedRequest, res: Response): void {
  const enabled = isLiveKitConfigured();
  const payload: CallingStatusResponse = {
    enabled,
    provider: 'livekit',
    reason: enabled
      ? null
      : 'Voice and video calling is disabled until LiveKit credentials (LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET) are configured.',
  };
  res.status(200).json(payload);
}

export async function createCallToken(req: AuthenticatedRequest, res: Response): Promise<void> {
  const uid = req.user?.uid;
  if (!uid) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  if (!isLiveKitConfigured()) {
    res.status(503).json({
      error: 'Service Unavailable',
      message: 'Voice and video calling is disabled until LiveKit credentials are configured.',
    });
    return;
  }

  const { roomName } = req.body as { chatId: string; roomName: string; callType: 'audio' | 'video' };
  const displayName =
    typeof req.user?.name === 'string' && req.user.name.trim()
      ? req.user.name.trim()
      : req.user?.email?.split('@')[0] || 'Participant';

  try {
    const result = await mintCallAccessToken(uid, displayName, roomName);
    res.status(200).json(result);
  } catch (err) {
    if (err instanceof LiveKitNotConfiguredError) {
      res.status(503).json({
        error: 'Service Unavailable',
        message: err.message,
      });
      return;
    }
    res.status(503).json({
      error: 'Service Unavailable',
      message: 'LiveKit calling service is temporarily unavailable.',
    });
  }
}

export function listIceServers(_req: AuthenticatedRequest, res: Response): void {
  if (!isLiveKitConfigured()) {
    res.status(503).json({
      error: 'Service Unavailable',
      message: 'Voice and video calling is disabled until LiveKit credentials are configured.',
    });
    return;
  }

  res.status(200).json({
    iceServers: getIceServers(),
  });
}
