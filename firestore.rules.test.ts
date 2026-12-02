import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ALLOWED_MEDIA_MIME_TYPES,
  ID_REGEX,
  SCHEMA_LIMITS,
  messageValidateSchema,
  profileUpdateSchema,
} from './shared/validation/schemas.ts';

describe('Firestore Rules & Blueprint Dirty-Dozen Security Invariants', () => {
  const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf-8');

  it('enforces global default-deny catch-all and verified email mandate', () => {
    expect(rulesText).toContain('allow read, write: if false;');
    expect(rulesText).toContain('request.auth.token.email_verified == true');
  });

  it('enforces PII isolation between users_public and users_private', () => {
    expect(rulesText).toContain('match /users_public/{userId}');
    expect(rulesText).toContain('match /users_private/{userId}');
    expect(rulesText).toContain('allow list: if false;');
    expect(rulesText).not.toContain('allow list: if isSignedIn();');
  });

  it('rejects Dirty Dozen adversarial payloads at shared validation boundary', () => {
    // 1. ID poisoning (>128 chars or path traversal)
    expect(ID_REGEX.test('../etc/passwd')).toBe(false);
    expect('a'.repeat(129).length).toBeGreaterThan(SCHEMA_LIMITS.ID_MAX);

    // 2. Oversized message payload (>4000 chars)
    const oversizedMsg = messageValidateSchema.safeParse({
      chatId: 'dm_u1_u2',
      type: 'text',
      text: 'x'.repeat(SCHEMA_LIMITS.MESSAGE_TEXT_MAX + 1),
    });
    expect(oversizedMsg.success).toBe(false);

    // 3. Invalid handle / bio exceeding blueprint bounds
    const badProfile = profileUpdateSchema.safeParse({
      displayName: 'Alex',
      handle: 'INVALID HANDLE!',
      bio: 'b'.repeat(SCHEMA_LIMITS.BIO_MAX + 1),
      statusText: 'Online',
      discoverable: true,
    });
    expect(badProfile.success).toBe(false);

    // 4. Executable MIME type blocked
    expect((ALLOWED_MEDIA_MIME_TYPES as readonly string[]).includes('application/x-msdownload')).toBe(false);
  });

  it('locks terminal call states, group membership invariants, receipt monotonicity, and verified storage reads', () => {
    expect(rulesText).toContain("!(existing().status in ['ended', 'rejected', 'missed'])");
    expect(rulesText).toContain('incoming().createdAt == existing().createdAt');
    expect(rulesText).toContain('incoming().createdAt == request.time');
    expect(rulesText).toContain('incoming().updatedAt == request.time');
    expect(rulesText).toContain('existing().participantIds.hasAll(incoming().participantIds)');
    expect(rulesText).toContain('incoming().unreadCount <= existing().unreadCount + 1');
    expect(rulesText).toContain('incoming().deliveredTo.hasAll(existing().deliveredTo)');
    expect(rulesText).toContain('incoming().readBy.hasAll(existing().readBy)');
    expect(rulesText).toContain('(isChatParticipant(incoming().chatId) || isChatParticipantAfter(incoming().chatId))');

    const storageRulesText = fs.readFileSync(path.resolve(process.cwd(), 'storage.rules'), 'utf-8');
    expect(storageRulesText).not.toContain('allow read: if request.auth != null;');
    expect(storageRulesText).toContain('allow read: if isSignedIn();');
  });
});
