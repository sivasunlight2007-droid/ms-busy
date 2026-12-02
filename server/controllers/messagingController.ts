import type { Response } from 'express';
import { ALLOWED_MEDIA_MIME_TYPES, SCHEMA_LIMITS } from '../../shared/validation/schemas.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import { cacheService } from '../services/cacheService.ts';

export async function getChatConfig(_req: AuthenticatedRequest, res: Response): Promise<void> {
  const cacheKey = 'config:messaging:v1';
  const cached = await cacheService.get<Record<string, unknown>>(cacheKey);
  if (cached) {
    res.status(200).json(cached);
    return;
  }

  const payload = {
    maxParticipants: SCHEMA_LIMITS.MAX_PARTICIPANTS,
    maxAdmins: SCHEMA_LIMITS.MAX_ADMINS,
    maxMessageLength: SCHEMA_LIMITS.MESSAGE_TEXT_MAX,
    maxUploadBytes: SCHEMA_LIMITS.MEDIA_MAX_BYTES,
    allowedMediaMimeTypes: ALLOWED_MEDIA_MIME_TYPES,
    pageSize: 30,
  };

  await cacheService.set(cacheKey, payload, 300);
  res.status(200).json(payload);
}

export function validateMessagePayload(req: AuthenticatedRequest, res: Response): void {
  const body = req.body as {
    chatId: string;
    type: string;
    text: string;
    mediaSizeBytes?: number;
    mediaMimeType?: string;
  };

  if (
    body.mediaMimeType &&
    !(ALLOWED_MEDIA_MIME_TYPES as readonly string[]).includes(body.mediaMimeType)
  ) {
    res.status(400).json({
      valid: false,
      reason: 'Unsupported media MIME type.',
    });
    return;
  }

  res.status(200).json({
    valid: true,
    chatId: body.chatId,
    type: body.type,
    length: body.text.length,
  });
}

export function getGroupPolicies(_req: AuthenticatedRequest, res: Response): void {
  res.status(200).json({
    maxTitleLength: SCHEMA_LIMITS.GROUP_TITLE_MAX,
    maxDescriptionLength: SCHEMA_LIMITS.GROUP_DESC_MAX,
    maxParticipants: SCHEMA_LIMITS.MAX_PARTICIPANTS,
    maxAdmins: SCHEMA_LIMITS.MAX_ADMINS,
    roles: ['owner', 'admin', 'member'],
  });
}

export function getNotificationPreferencesSchema(_req: AuthenticatedRequest, res: Response): void {
  res.status(200).json({
    channels: ['in_app', 'desktop_push', 'sound'],
    types: ['message', 'call', 'group_invite', 'mention'],
  });
}
