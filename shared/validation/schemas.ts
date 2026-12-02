import { z } from 'zod';

/**
 * Volumetric bounds synchronized verbatim with firebase-blueprint.json and firestore.rules
 */
export const SCHEMA_LIMITS = {
  ID_MAX: 128,
  DISPLAY_NAME_MIN: 1,
  DISPLAY_NAME_MAX: 60,
  HANDLE_MIN: 2,
  HANDLE_MAX: 32,
  AVATAR_URL_MAX: 1024,
  BIO_MAX: 200,
  STATUS_TEXT_MAX: 80,
  EMAIL_MAX: 254,
  GROUP_TITLE_MAX: 80,
  GROUP_DESC_MAX: 300,
  MESSAGE_TEXT_MAX: 4000,
  LAST_MESSAGE_TEXT_MAX: 500,
  MEDIA_URL_MAX: 2048,
  MEDIA_PATH_MAX: 512,
  MEDIA_FILENAME_MAX: 255,
  MEDIA_MAX_BYTES: 25 * 1024 * 1024, // 25 MB
  AVATAR_MAX_BYTES: 5 * 1024 * 1024, // 5 MB
  MAX_PARTICIPANTS: 50,
  MAX_ADMINS: 20,
  MAX_BLOCKED_USERS: 100,
  MAX_REACTION_KEYS: 20,
} as const;

export const ID_REGEX = /^[a-zA-Z0-9_\-]+$/;
export const HANDLE_REGEX = /^[a-z0-9_\-]+$/;

export const ALLOWED_MEDIA_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'audio/mpeg',
  'audio/mp4',
  'audio/ogg',
  'audio/webm',
  'audio/wav',
  'application/pdf',
  'text/plain',
  'application/zip',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
] as const;

export const idSchema = z.string().min(1).max(SCHEMA_LIMITS.ID_MAX).regex(ID_REGEX);

export const profileUpdateSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(SCHEMA_LIMITS.DISPLAY_NAME_MIN)
    .max(SCHEMA_LIMITS.DISPLAY_NAME_MAX),
  handle: z
    .string()
    .trim()
    .toLowerCase()
    .min(SCHEMA_LIMITS.HANDLE_MIN)
    .max(SCHEMA_LIMITS.HANDLE_MAX)
    .regex(HANDLE_REGEX, 'Handle may only contain lowercase letters, numbers, underscores, and hyphens'),
  bio: z.string().trim().max(SCHEMA_LIMITS.BIO_MAX),
  statusText: z.string().trim().max(SCHEMA_LIMITS.STATUS_TEXT_MAX),
  discoverable: z.boolean(),
});

export const messageValidateSchema = z.object({
  chatId: idSchema,
  type: z.enum(['text', 'image', 'video', 'audio', 'document', 'system']),
  text: z.string().max(SCHEMA_LIMITS.MESSAGE_TEXT_MAX),
  mediaSizeBytes: z.number().int().min(0).max(SCHEMA_LIMITS.MEDIA_MAX_BYTES).optional(),
  mediaMimeType: z.string().max(128).optional(),
});

export const callTokenRequestSchema = z.object({
  chatId: idSchema,
  roomName: idSchema,
  callType: z.enum(['audio', 'video']),
});

export const createGroupPolicySchema = z.object({
  title: z.string().trim().min(1).max(SCHEMA_LIMITS.GROUP_TITLE_MAX),
  description: z.string().trim().max(SCHEMA_LIMITS.GROUP_DESC_MAX).default(''),
  participantIds: z.array(idSchema).min(1).max(SCHEMA_LIMITS.MAX_PARTICIPANTS),
});

export function sanitizeHandle(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_\-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, SCHEMA_LIMITS.HANDLE_MAX);
  return cleaned.length >= 2 ? cleaned : `user_${cleaned || '01'}`;
}
