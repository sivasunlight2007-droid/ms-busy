import {
  arrayUnion,
  collection,
  doc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { db } from '../config/firebase';
import type { Chat, Message, MessageType } from '../../shared/types';
import { SCHEMA_LIMITS } from '../../shared/validation/schemas';
import { OperationType, handleFirestoreError } from './firestoreError';

export const MESSAGE_PAGE_SIZE = 30;

function makeMessageId(): string {
  return `msg_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`;
}

export function subscribeRecentMessages(
  chatId: string,
  onData: (messages: Message[], oldestDoc: QueryDocumentSnapshot | null, hasMore: boolean) => void
): () => void {
  const path = `chats/${chatId}/messages`;
  const q = query(
    collection(db, 'chats', chatId, 'messages'),
    where('chatId', '==', chatId),
    orderBy('createdAt', 'desc'),
    limit(MESSAGE_PAGE_SIZE)
  );

  return onSnapshot(
    q,
    (snap) => {
      const docs = snap.docs;
      const items = docs.map((d) => d.data() as Message).reverse();
      const oldest = docs.length > 0 ? docs[docs.length - 1] : null;
      onData(items, oldest, docs.length >= MESSAGE_PAGE_SIZE);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export async function loadOlderMessages(
  chatId: string,
  cursorDoc: QueryDocumentSnapshot
): Promise<{ messages: Message[]; oldestDoc: QueryDocumentSnapshot | null; hasMore: boolean }> {
  const path = `chats/${chatId}/messages`;
  try {
    const q = query(
      collection(db, 'chats', chatId, 'messages'),
      where('chatId', '==', chatId),
      orderBy('createdAt', 'desc'),
      startAfter(cursorDoc),
      limit(MESSAGE_PAGE_SIZE)
    );
    const snap = await getDocs(q);
    const docs = snap.docs;
    return {
      messages: docs.map((d) => d.data() as Message).reverse(),
      oldestDoc: docs.length > 0 ? docs[docs.length - 1] : null,
      hasMore: docs.length >= MESSAGE_PAGE_SIZE,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export interface SendMessageInput {
  chat: Chat;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  type: MessageType;
  text: string;
  media?: {
    url: string;
    storagePath: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
  };
  replyTo?: {
    messageId: string;
    senderName: string;
    preview: string;
  };
  forwardedFromName?: string;
}

export async function sendMessage(input: SendMessageInput): Promise<string> {
  const messageId = makeMessageId();
  const cleanText = input.text.trim().slice(0, SCHEMA_LIMITS.MESSAGE_TEXT_MAX);
  const path = `chats/${input.chat.id}/messages/${messageId}`;

  const previewSummary =
    cleanText ||
    (input.type === 'image'
      ? 'Shared an image'
      : input.type === 'video'
        ? 'Shared a video'
        : input.type === 'audio'
          ? 'Shared an audio clip'
          : input.media?.fileName || 'Shared an attachment');

  const payload: Record<string, unknown> = {
    id: messageId,
    chatId: input.chat.id,
    senderId: input.senderId,
    senderName: input.senderName.slice(0, SCHEMA_LIMITS.DISPLAY_NAME_MAX) || 'Member',
    senderAvatar: (input.senderAvatar || '').slice(0, SCHEMA_LIMITS.AVATAR_URL_MAX),
    type: input.type,
    text: cleanText,
    reactions: {},
    deliveredTo: [input.senderId],
    readBy: [input.senderId],
    edited: false,
    deleted: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.media) {
    payload.mediaUrl = input.media.url.slice(0, SCHEMA_LIMITS.MEDIA_URL_MAX);
    payload.mediaStoragePath = input.media.storagePath.slice(0, SCHEMA_LIMITS.MEDIA_PATH_MAX);
    payload.mediaFileName = input.media.fileName.slice(0, SCHEMA_LIMITS.MEDIA_FILENAME_MAX);
    payload.mediaMimeType = input.media.mimeType.slice(0, 128);
    payload.mediaSizeBytes = input.media.sizeBytes;
  }

  if (input.replyTo) {
    payload.replyToMessageId = input.replyTo.messageId.slice(0, SCHEMA_LIMITS.ID_MAX);
    payload.replyToSenderName = input.replyTo.senderName.slice(0, SCHEMA_LIMITS.DISPLAY_NAME_MAX);
    payload.replyToPreview = input.replyTo.preview.slice(0, 200);
  }

  if (input.forwardedFromName) {
    payload.forwardedFromName = input.forwardedFromName.slice(0, SCHEMA_LIMITS.DISPLAY_NAME_MAX);
  }

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'chats', input.chat.id, 'messages', messageId), payload);
    batch.update(doc(db, 'chats', input.chat.id), {
      lastMessageText: previewSummary.slice(0, SCHEMA_LIMITS.LAST_MESSAGE_TEXT_MAX),
      lastMessageSenderId: input.senderId,
      lastMessageType: input.type,
      lastMessageAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    for (const participantUid of input.chat.participantIds) {
      if (participantUid !== input.senderId) {
        batch.update(doc(db, 'chats', input.chat.id, 'members', participantUid), {
          unreadCount: increment(1),
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();

    // Non-blocking best-effort in-app notification fanout for peer recipients
    const recipients = input.chat.participantIds
      .filter((uid) => uid !== input.senderId)
      .slice(0, 20);
    if (recipients.length > 0) {
      const notifBatch = writeBatch(db);
      const titleText =
        input.chat.type === 'group'
          ? `${input.senderName} in ${input.chat.title || 'Group'}`
          : input.senderName || 'New message';
      for (const recipientId of recipients) {
        const notifId = `ntf_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
        notifBatch.set(doc(db, 'notifications', notifId), {
          id: notifId,
          recipientId,
          senderId: input.senderId,
          type: 'message',
          title: titleText.slice(0, 120),
          body: previewSummary.slice(0, 300),
          chatId: input.chat.id.slice(0, 128),
          read: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      void notifBatch.commit().catch(() => undefined);
    }

    return messageId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function editMessageText(
  chatId: string,
  messageId: string,
  newText: string
): Promise<void> {
  const path = `chats/${chatId}/messages/${messageId}`;
  const clean = newText.trim().slice(0, SCHEMA_LIMITS.MESSAGE_TEXT_MAX);
  if (!clean) {
    throw new Error('Edited message cannot be empty.');
  }

  try {
    await updateDoc(doc(db, 'chats', chatId, 'messages', messageId), {
      text: clean,
      edited: true,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function softDeleteMessage(chatId: string, messageId: string): Promise<void> {
  const path = `chats/${chatId}/messages/${messageId}`;
  try {
    await updateDoc(doc(db, 'chats', chatId, 'messages', messageId), {
      deleted: true,
      text: '',
      mediaUrl: '',
      mediaStoragePath: '',
      mediaFileName: '',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function toggleMessageReaction(
  chatId: string,
  message: Message,
  uid: string,
  emoji: string
): Promise<void> {
  const path = `chats/${chatId}/messages/${message.id}`;
  const existingMap = { ...(message.reactions || {}) };
  const currentList = existingMap[emoji] || [];
  const hasReacted = currentList.includes(uid);

  const nextList = hasReacted
    ? currentList.filter((id) => id !== uid)
    : Array.from(new Set([...currentList, uid])).slice(0, SCHEMA_LIMITS.MAX_PARTICIPANTS);

  if (nextList.length === 0) {
    delete existingMap[emoji];
  } else {
    existingMap[emoji] = nextList;
  }

  // Enforce max 20 emoji keys per blueprint
  const keys = Object.keys(existingMap);
  if (keys.length > SCHEMA_LIMITS.MAX_REACTION_KEYS) {
    return;
  }

  try {
    await updateDoc(doc(db, 'chats', chatId, 'messages', message.id), {
      reactions: existingMap,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function markMessagesDeliveredAndRead(
  chatId: string,
  messages: Message[],
  uid: string,
  sendReadReceipt: boolean
): Promise<void> {
  const pending = messages.filter((m) => {
    if (m.senderId === uid || m.deleted) return false;
    const needsDelivered = !m.deliveredTo.includes(uid);
    const needsRead = sendReadReceipt && !m.readBy.includes(uid);
    return needsDelivered || needsRead;
  });

  if (pending.length === 0) return;

  const batch = writeBatch(db);
  for (const msg of pending.slice(-15)) {
    const updates: Record<string, unknown> = {
      deliveredTo: arrayUnion(uid),
      updatedAt: serverTimestamp(),
    };
    if (sendReadReceipt) {
      updates.readBy = arrayUnion(uid);
    }
    batch.update(doc(db, 'chats', chatId, 'messages', msg.id), updates);
  }

  try {
    await batch.commit();
  } catch (err) {
    // Non-fatal if a message was deleted concurrently
    if (err instanceof Error && err.message.includes('Missing or insufficient permissions')) {
      handleFirestoreError(err, OperationType.UPDATE, `chats/${chatId}/messages`);
    }
  }
}
