import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
  arrayUnion,
  arrayRemove,
} from 'firebase/firestore';
import { db } from '../config/firebase';
import type { Chat, ChatMemberState, MemberRole } from '../../shared/types';
import { SCHEMA_LIMITS } from '../../shared/validation/schemas';
import { OperationType, handleFirestoreError } from './firestoreError';

function makeRandomId(prefix: string): string {
  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  return `${prefix}_${rand}`;
}

export function getDirectChatId(uidA: string, uidB: string): string {
  const [first, second] = [uidA, uidB].sort();
  return `dm_${first}_${second}`.slice(0, SCHEMA_LIMITS.ID_MAX);
}

export async function startOrOpenDirectChat(myUid: string, targetUid: string): Promise<string> {
  const chatId = getDirectChatId(myUid, targetUid);
  const chatRef = doc(db, 'chats', chatId);

  try {
    const existing = await getDoc(chatRef);
    if (existing.exists()) {
      return chatId;
    }

    const participantIds = [myUid, targetUid];
    const batch = writeBatch(db);

    batch.set(chatRef, {
      id: chatId,
      type: 'direct',
      title: '',
      description: '',
      avatarUrl: '',
      createdBy: myUid,
      participantIds,
      adminIds: participantIds,
      archivedBy: [],
      lastMessageText: '',
      lastMessageSenderId: '',
      lastMessageType: 'text',
      lastMessageAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    for (const uid of participantIds) {
      batch.set(doc(db, 'chats', chatId, 'members', uid), {
        uid,
        chatId,
        role: uid === myUid ? 'owner' : 'member',
        unreadCount: 0,
        muted: false,
        lastReadAt: serverTimestamp(),
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return chatId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `chats/${chatId}`);
  }
}

export async function createGroupChat(params: {
  creatorUid: string;
  creatorName: string;
  title: string;
  description: string;
  memberUids: string[];
}): Promise<string> {
  const chatId = makeRandomId('grp');
  const uniqueParticipants = Array.from(new Set([params.creatorUid, ...params.memberUids])).slice(
    0,
    SCHEMA_LIMITS.MAX_PARTICIPANTS
  );
  const title = params.title.trim().slice(0, SCHEMA_LIMITS.GROUP_TITLE_MAX) || 'Untitled Group';
  const description = params.description.trim().slice(0, SCHEMA_LIMITS.GROUP_DESC_MAX);
  const sysMsgId = makeRandomId('msg');

  try {
    const batch = writeBatch(db);
    const chatRef = doc(db, 'chats', chatId);

    batch.set(chatRef, {
      id: chatId,
      type: 'group',
      title,
      description,
      avatarUrl: '',
      createdBy: params.creatorUid,
      participantIds: uniqueParticipants,
      adminIds: [params.creatorUid],
      archivedBy: [],
      lastMessageText: `${params.creatorName} created "${title}"`,
      lastMessageSenderId: params.creatorUid,
      lastMessageType: 'system',
      lastMessageAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    for (const uid of uniqueParticipants) {
      batch.set(doc(db, 'chats', chatId, 'members', uid), {
        uid,
        chatId,
        role: uid === params.creatorUid ? 'owner' : 'member',
        unreadCount: uid === params.creatorUid ? 0 : 1,
        muted: false,
        lastReadAt: serverTimestamp(),
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(doc(db, 'chats', chatId, 'messages', sysMsgId), {
      id: sysMsgId,
      chatId,
      senderId: params.creatorUid,
      senderName: params.creatorName.slice(0, SCHEMA_LIMITS.DISPLAY_NAME_MAX),
      senderAvatar: '',
      type: 'system',
      text: `${params.creatorName} created group "${title}"`,
      reactions: {},
      deliveredTo: [params.creatorUid],
      readBy: [params.creatorUid],
      edited: false,
      deleted: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    return chatId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `chats/${chatId}`);
  }
}

export function subscribeUserChats(
  uid: string,
  onData: (chats: Chat[]) => void
): () => void {
  const q = query(
    collection(db, 'chats'),
    where('participantIds', 'array-contains', uid),
    orderBy('lastMessageAt', 'desc'),
    limit(60)
  );

  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as Chat));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'chats')
  );
}

export function subscribeMyMemberState(
  chatId: string,
  uid: string,
  onData: (state: ChatMemberState | null) => void
): () => void {
  const path = `chats/${chatId}/members/${uid}`;
  return onSnapshot(
    doc(db, 'chats', chatId, 'members', uid),
    (snap) => {
      onData(snap.exists() ? (snap.data() as ChatMemberState) : null);
    },
    (error) => handleFirestoreError(error, OperationType.GET, path)
  );
}

export async function markChatAsRead(chatId: string, uid: string): Promise<void> {
  const path = `chats/${chatId}/members/${uid}`;
  try {
    await updateDoc(doc(db, 'chats', chatId, 'members', uid), {
      unreadCount: 0,
      lastReadAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    // Member doc may still be initializing; handle permission errors cleanly
    if (err instanceof Error && err.message.includes('Missing or insufficient permissions')) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  }
}

export async function toggleChatMute(chatId: string, uid: string, muted: boolean): Promise<void> {
  const path = `chats/${chatId}/members/${uid}`;
  try {
    await updateDoc(doc(db, 'chats', chatId, 'members', uid), {
      muted,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function toggleChatArchive(chatId: string, uid: string, archive: boolean): Promise<void> {
  const path = `chats/${chatId}`;
  try {
    await updateDoc(doc(db, 'chats', chatId), {
      archivedBy: archive ? arrayUnion(uid) : arrayRemove(uid),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateGroupInfo(
  chatId: string,
  updates: { title: string; description: string; avatarUrl?: string }
): Promise<void> {
  const path = `chats/${chatId}`;
  try {
    await updateDoc(doc(db, 'chats', chatId), {
      title: updates.title.trim().slice(0, SCHEMA_LIMITS.GROUP_TITLE_MAX) || 'Group',
      description: updates.description.trim().slice(0, SCHEMA_LIMITS.GROUP_DESC_MAX),
      ...(updates.avatarUrl !== undefined
        ? { avatarUrl: updates.avatarUrl.slice(0, SCHEMA_LIMITS.AVATAR_URL_MAX) }
        : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function addGroupMember(chat: Chat, newMemberUid: string): Promise<void> {
  if (chat.participantIds.includes(newMemberUid)) return;
  if (chat.participantIds.length >= SCHEMA_LIMITS.MAX_PARTICIPANTS) {
    throw new Error(`Groups are limited to ${SCHEMA_LIMITS.MAX_PARTICIPANTS} members.`);
  }

  const path = `chats/${chat.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'chats', chat.id), {
      participantIds: [...chat.participantIds, newMemberUid],
      updatedAt: serverTimestamp(),
    });
    const memberRef = doc(db, 'chats', chat.id, 'members', newMemberUid);
    const existingMember = await getDoc(memberRef);
    if (!existingMember.exists()) {
      batch.set(memberRef, {
        uid: newMemberUid,
        chatId: chat.id,
        role: 'member',
        unreadCount: 0,
        muted: false,
        lastReadAt: serverTimestamp(),
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function removeGroupMember(chat: Chat, targetUid: string): Promise<void> {
  const nextParticipants = chat.participantIds.filter((id) => id !== targetUid);
  const nextAdmins = chat.adminIds.filter((id) => id !== targetUid);
  if (nextAdmins.length === 0 && nextParticipants.length > 0) {
    nextAdmins.push(nextParticipants[0]);
  }
  const path = `chats/${chat.id}`;
  try {
    await updateDoc(doc(db, 'chats', chat.id), {
      participantIds: nextParticipants,
      adminIds: nextAdmins,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function setGroupMemberRole(
  chat: Chat,
  targetUid: string,
  role: MemberRole
): Promise<void> {
  const nextAdmins =
    role === 'admin' || role === 'owner'
      ? Array.from(new Set([...chat.adminIds, targetUid])).slice(0, SCHEMA_LIMITS.MAX_ADMINS)
      : chat.adminIds.filter((id) => id !== targetUid);

  if (nextAdmins.length === 0) {
    throw new Error('A group must keep at least one administrator.');
  }

  const path = `chats/${chat.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'chats', chat.id), {
      adminIds: nextAdmins,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'chats', chat.id, 'members', targetUid), {
      role,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function leaveGroupChat(chat: Chat, uid: string): Promise<void> {
  const nextParticipants = chat.participantIds.filter((id) => id !== uid);
  const nextAdmins = chat.adminIds.filter((id) => id !== uid);
  if (nextAdmins.length === 0 && nextParticipants.length > 0) {
    nextAdmins.push(nextParticipants[0]);
  }
  const path = `chats/${chat.id}`;
  try {
    await updateDoc(doc(db, 'chats', chat.id), {
      participantIds: nextParticipants,
      adminIds: nextAdmins,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}
