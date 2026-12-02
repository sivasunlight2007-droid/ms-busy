import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  limit,
} from 'firebase/firestore';
import { onDisconnect, ref as rtdbRef, set as rtdbSet } from 'firebase/database';
import { db, rtdb } from '../config/firebase';
import type { PresenceStatus, UserPrivate, UserPublic } from '../../shared/types';
import { SCHEMA_LIMITS, sanitizeHandle } from '../../shared/validation/schemas';
import { OperationType, handleFirestoreError } from './firestoreError';

export async function ensureUserProfiles(firebaseUser: User, explicitDisplayName?: string): Promise<void> {
  const uid = firebaseUser.uid;
  const publicRef = doc(db, 'users_public', uid);
  const privateRef = doc(db, 'users_private', uid);

  const displayName = (
    explicitDisplayName ||
    firebaseUser.displayName ||
    firebaseUser.email?.split('@')[0] ||
    'Member'
  )
    .trim()
    .slice(0, SCHEMA_LIMITS.DISPLAY_NAME_MAX);

  const email = (firebaseUser.email || `${uid}@ms.busy`).slice(0, SCHEMA_LIMITS.EMAIL_MAX);

  try {
    const publicSnap = await getDoc(publicRef);
    if (!publicSnap.exists()) {
      const baseHandle = sanitizeHandle(displayName || email.split('@')[0] || uid.slice(0, 8));
      const handle = `${baseHandle}_${uid.slice(0, 4).toLowerCase()}`.slice(0, SCHEMA_LIMITS.HANDLE_MAX);
      await setDoc(publicRef, {
        uid,
        displayName,
        handle,
        avatarUrl: (firebaseUser.photoURL || '').slice(0, SCHEMA_LIMITS.AVATAR_URL_MAX),
        bio: '',
        statusText: 'Available',
        presenceState: 'online',
        discoverable: true,
        lastSeenAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (firebaseUser.emailVerified) {
      const existingData = publicSnap.data() as Partial<UserPublic> | undefined;
      if (existingData?.presenceState === 'offline' || !existingData?.presenceState) {
        await updateDoc(publicRef, {
          presenceState: 'online',
          lastSeenAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users_public/${uid}`);
  }

  try {
    const privateSnap = await getDoc(privateRef);
    if (!privateSnap.exists()) {
      await setDoc(privateRef, {
        uid,
        email,
        readReceiptsEnabled: true,
        typingIndicatorsEnabled: true,
        desktopNotificationsEnabled: true,
        soundEnabled: true,
        blockedUserIds: [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users_private/${uid}`);
  }

  // Optional Firebase Realtime Database presence mirror when RTDB databaseURL is configured
  if (rtdb) {
    try {
      const userStatusRef = rtdbRef(rtdb, `presence/${uid}`);
      await rtdbSet(userStatusRef, {
        state: 'online',
        lastChanged: Date.now(),
      });
      await onDisconnect(userStatusRef).set({
        state: 'offline',
        lastChanged: Date.now(),
      });
    } catch {
      // RTDB optional when unprovisioned
    }
  }
}

export function subscribePublicProfile(
  uid: string,
  onData: (profile: UserPublic | null) => void
): () => void {
  const path = `users_public/${uid}`;
  return onSnapshot(
    doc(db, 'users_public', uid),
    (snap) => {
      onData(snap.exists() ? (snap.data() as UserPublic) : null);
    },
    (error) => handleFirestoreError(error, OperationType.GET, path)
  );
}

export function subscribePrivateProfile(
  uid: string,
  onData: (profile: UserPrivate | null) => void
): () => void {
  const path = `users_private/${uid}`;
  return onSnapshot(
    doc(db, 'users_private', uid),
    (snap) => {
      onData(snap.exists() ? (snap.data() as UserPrivate) : null);
    },
    (error) => handleFirestoreError(error, OperationType.GET, path)
  );
}

export function subscribeDiscoverableUsers(
  onData: (users: UserPublic[]) => void
): () => void {
  const path = 'users_public';
  const q = query(
    collection(db, 'users_public'),
    where('discoverable', '==', true),
    orderBy('displayName', 'asc'),
    limit(1000)
  );
  return onSnapshot(
    q,
    (snap) => {
      const users = snap.docs.map((d) => d.data() as UserPublic);
      onData(users);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export async function updatePublicProfile(
  uid: string,
  updates: Partial<Pick<UserPublic, 'displayName' | 'handle' | 'avatarUrl' | 'bio' | 'statusText' | 'presenceState' | 'discoverable'>>
): Promise<void> {
  const path = `users_public/${uid}`;
  const clean: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
    lastSeenAt: serverTimestamp(),
  };

  if (updates.displayName !== undefined) {
    clean.displayName = updates.displayName.trim().slice(0, SCHEMA_LIMITS.DISPLAY_NAME_MAX) || 'Member';
  }
  if (updates.handle !== undefined) {
    clean.handle = sanitizeHandle(updates.handle);
  }
  if (updates.avatarUrl !== undefined) {
    clean.avatarUrl = updates.avatarUrl.slice(0, SCHEMA_LIMITS.AVATAR_URL_MAX);
  }
  if (updates.bio !== undefined) {
    clean.bio = updates.bio.trim().slice(0, SCHEMA_LIMITS.BIO_MAX);
  }
  if (updates.statusText !== undefined) {
    clean.statusText = updates.statusText.trim().slice(0, SCHEMA_LIMITS.STATUS_TEXT_MAX);
  }
  if (updates.presenceState !== undefined) {
    clean.presenceState = updates.presenceState;
  }
  if (updates.discoverable !== undefined) {
    clean.discoverable = updates.discoverable;
  }

  try {
    await updateDoc(doc(db, 'users_public', uid), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function setPresenceStatus(uid: string, presenceState: PresenceStatus): Promise<void> {
  try {
    await updateDoc(doc(db, 'users_public', uid), {
      presenceState,
      lastSeenAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    // Presence update may happen during sign-out transition; log softly if unauthenticated
    if (err instanceof Error && !err.message.includes('Missing or insufficient permissions')) {
      console.warn('Presence update warning:', err.message);
    }
  }
}

export async function updatePrivateSettings(
  uid: string,
  updates: Partial<Pick<UserPrivate, 'readReceiptsEnabled' | 'typingIndicatorsEnabled' | 'desktopNotificationsEnabled' | 'soundEnabled' | 'blockedUserIds'>>
): Promise<void> {
  const path = `users_private/${uid}`;
  const clean: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (updates.readReceiptsEnabled !== undefined) clean.readReceiptsEnabled = updates.readReceiptsEnabled;
  if (updates.typingIndicatorsEnabled !== undefined) clean.typingIndicatorsEnabled = updates.typingIndicatorsEnabled;
  if (updates.desktopNotificationsEnabled !== undefined) clean.desktopNotificationsEnabled = updates.desktopNotificationsEnabled;
  if (updates.soundEnabled !== undefined) clean.soundEnabled = updates.soundEnabled;
  if (updates.blockedUserIds !== undefined) {
    clean.blockedUserIds = updates.blockedUserIds.slice(0, SCHEMA_LIMITS.MAX_BLOCKED_USERS);
  }

  try {
    await updateDoc(doc(db, 'users_private', uid), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}
