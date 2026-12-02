# Security Specification — ms.busy Firestore Rules (Phase 0 TDD)

## 1. Data Invariants
1. **Identity Isolation**: No PII (`email`, `blockedUserIds`, notification preferences) is stored in `/users_public/{userId}`. Private user data in `/users_private/{userId}` is strictly readable and writable only by `request.auth.uid == userId`.
2. **Verified Actor Mandate**: All writes require `request.auth != null && request.auth.token.email_verified == true` and valid path IDs (`^[a-zA-Z0-9_\-]+$`, max 128 chars).
3. **Chat Membership Gate**: A user can only read, list, create, or update messages inside `/chats/{chatId}/messages/{messageId}` if `request.auth.uid` is currently in the parent `/chats/{chatId}` `participantIds` array (bounded 1..50). Removing a member from `participantIds` revokes access immediately.
4. **Group Administration Integrity**: Only UIDs in `existing().adminIds` can rename a group, change its avatar/description, or add/remove participants and admins. Non-admin members can only update `lastMessage*` metadata on send or toggle their own UID in `archivedBy`.
5. **Message Integrity & Soft-Delete Preservation**: Messages cannot be hard-deleted (`allow delete: if false`); only the original `senderId` may edit `text` or soft-delete (`deleted = true`, clearing text/media). Other chat participants may only update `deliveredTo`, `readBy`, or `reactions` (never modifying `text`, `senderId`, or `createdAt`).
6. **Temporal Integrity & Immutability**: `createdAt` must equal `request.time` on create and remain immutable on update. `updatedAt` must equal `request.time` on create and update.
7. **Terminal Call State Locking**: Once `/calls/{callId}.status` enters a terminal state (`ended`, `rejected`, `missed`), no further updates are permitted.

## 2. Dirty Dozen Adversarial Payloads
1. **Unverified Email Spoof**: `{ auth: { uid: "u1", token: { email_verified: false } } }` attempting `users_public/u1` create -> **PERMISSION_DENIED**.
2. **PII Leak Read**: User `u2` attempting `get /users_private/u1` -> **PERMISSION_DENIED**.
3. **Shadow Ghost Field Injection**: `users_public/u1` create containing `{ ..., isAdmin: true }` -> **PERMISSION_DENIED** (`hasOnly` rejects unknown key).
4. **ID Poisoning**: Document ID `"a".repeat(200)` or `"../etc/passwd"` on `/chats/{chatId}` -> **PERMISSION_DENIED** (`isValidId` fails).
5. **Sender Spoofing in Message**: User `u2` creating `/chats/c1/messages/m1` with `senderId: "u1"` -> **PERMISSION_DENIED**.
6. **Non-Member Message Snooping**: User `u3` (not in `participantIds`) listing `/chats/c1/messages` -> **PERMISSION_DENIED**.
7. **Timestamp Forgery**: Creating a message with `createdAt` backdated by 1 year (`!= request.time`) -> **PERMISSION_DENIED**.
8. **Member Tampering Message Text**: User `u2` updating message sent by `u1` with `text: "hacked"` -> **PERMISSION_DENIED**.
9. **Group Hijack by Non-Admin**: Regular member `u2` updating `/chats/g1` `adminIds` to promote themselves -> **PERMISSION_DENIED**.
10. **Oversized Message Payload (Denial of Wallet)**: Message with `text` of 10,000 characters (`> 4000`) -> **PERMISSION_DENIED**.
11. **Terminal Call Re-open**: Updating `/calls/call1` from `status: "ended"` back to `"active"` -> **PERMISSION_DENIED**.
12. **Blanket Directory Enumeration**: Listing `/users_public` when `discoverable == false` -> **PERMISSION_DENIED**.
