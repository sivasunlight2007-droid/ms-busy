import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../config/firebase';
import type { NotificationItem, NotificationType } from '../../shared/types';
import { OperationType, handleFirestoreError } from './firestoreError';

export function subscribeNotifications(
  uid: string,
  onData: (items: NotificationItem[]) => void
): () => void {
  const q = query(
    collection(db, 'notifications'),
    where('recipientId', '==', uid),
    orderBy('createdAt', 'desc'),
    limit(25)
  );

  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as NotificationItem));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'notifications')
  );
}

export async function sendNotification(params: {
  recipientId: string;
  senderId: string;
  type: NotificationType;
  title: string;
  body: string;
  chatId: string;
}): Promise<void> {
  const id = `ntf_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const path = `notifications/${id}`;
  try {
    await setDoc(doc(db, 'notifications', id), {
      id,
      recipientId: params.recipientId,
      senderId: params.senderId,
      type: params.type,
      title: params.title.slice(0, 120),
      body: params.body.slice(0, 300),
      chatId: params.chatId.slice(0, 128),
      read: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function markNotificationRead(id: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', id), {
      read: true,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${id}`);
  }
}

export async function deleteNotification(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'notifications', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `notifications/${id}`);
  }
}
