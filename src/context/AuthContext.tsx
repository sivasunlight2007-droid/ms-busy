import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { auth } from '../config/firebase';
import type { PresenceStatus, UserPrivate, UserPublic } from '../../shared/types';
import {
  ensureUserProfiles,
  setPresenceStatus,
  subscribeDiscoverableUsers,
  subscribePrivateProfile,
  subscribePublicProfile,
} from '../services/userService';
import { wsClient } from '../services/wsClient';

interface AuthContextValue {
  firebaseUser: User | null;
  publicProfile: UserPublic | null;
  privateProfile: UserPrivate | null;
  directoryUsers: UserPublic[];
  onlineUids: Set<string>;
  typingByChat: Record<string, Record<string, string>>;
  isAuthReady: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (displayName: string, email: string, password: string) => Promise<void>;
  resendVerification: () => Promise<void>;
  refreshVerificationStatus: () => Promise<boolean>;
  logout: () => Promise<void>;
  changePresence: (state: PresenceStatus) => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function formatAuthError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('auth/operation-not-allowed')) {
    return 'Email/Password sign-in is not yet enabled in your Firebase Console. Use Google Sign-In below, or enable Email/Password under Authentication > Sign-in method.';
  }
  if (raw.includes('auth/popup-closed-by-user')) {
    return 'Sign-in window was closed before completing authentication.';
  }
  if (raw.includes('auth/invalid-credential') || raw.includes('auth/wrong-password')) {
    return 'Invalid email address or password.';
  }
  if (raw.includes('auth/email-already-in-use')) {
    return 'An account with this email already exists.';
  }
  if (raw.includes('auth/weak-password')) {
    return 'Password should be at least 6 characters.';
  }
  return raw;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [publicProfile, setPublicProfile] = useState<UserPublic | null>(null);
  const [privateProfile, setPrivateProfile] = useState<UserPrivate | null>(null);
  const [directoryUsers, setDirectoryUsers] = useState<UserPublic[]>([]);
  const [onlineUids, setOnlineUids] = useState<Set<string>>(new Set());
  const [typingByChat, setTypingByChat] = useState<Record<string, Record<string, string>>>({});
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    let unsubPublic: (() => void) | null = null;
    let unsubPrivate: (() => void) | null = null;
    let unsubDirectory: (() => void) | null = null;
    let unsubWs: (() => void) | null = null;

    const cleanupSubs = () => {
      unsubPublic?.();
      unsubPrivate?.();
      unsubDirectory?.();
      unsubWs?.();
      unsubPublic = null;
      unsubPrivate = null;
      unsubDirectory = null;
      unsubWs = null;
    };

    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      cleanupSubs();
      setFirebaseUser(user);

      if (!user || !user.emailVerified) {
        setPublicProfile(null);
        setPrivateProfile(null);
        setDirectoryUsers([]);
        setOnlineUids(new Set());
        setTypingByChat({});
        wsClient.disconnect();
        setIsAuthReady(true);
        return;
      }

      try {
        await ensureUserProfiles(user);

        unsubPublic = subscribePublicProfile(user.uid, setPublicProfile);
        unsubPrivate = subscribePrivateProfile(user.uid, setPrivateProfile);
        unsubDirectory = subscribeDiscoverableUsers(setDirectoryUsers);

        unsubWs = wsClient.subscribe((msg) => {
          if (msg.type === 'presence:snapshot' && msg.onlineUids) {
            setOnlineUids(new Set(msg.onlineUids));
          } else if (msg.type === 'presence:changed' && msg.uid) {
            setOnlineUids((prev) => {
              const next = new Set(prev);
              if (msg.presenceState === 'offline') {
                next.delete(msg.uid!);
              } else {
                next.add(msg.uid!);
              }
              return next;
            });
          } else if (msg.type === 'presence:batch' && msg.updates) {
            setOnlineUids((prev) => {
              const next = new Set(prev);
              for (const u of msg.updates!) {
                if (u.presenceState === 'offline') {
                  next.delete(u.uid);
                } else {
                  next.add(u.uid);
                }
              }
              return next;
            });
          } else if (msg.type === 'typing:update' && msg.chatId && msg.uid) {
            setTypingByChat((prev) => {
              const chatTypers = { ...(prev[msg.chatId!] || {}) };
              if (msg.isTyping) {
                chatTypers[msg.uid!] = msg.displayName || 'Someone';
              } else {
                delete chatTypers[msg.uid!];
              }
              return { ...prev, [msg.chatId!]: chatTypers };
            });
          }
        });

        await wsClient.connect();
      } catch (err) {
        console.error('Auth profile bootstrap error:', err);
      } finally {
        setIsAuthReady(true);
      }
    });

    return () => {
      cleanupSubs();
      unsubAuth();
    };
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const cred = await signInWithPopup(auth, provider);
      await ensureUserProfiles(cred.user);
    } catch (err) {
      const formatted = formatAuthError(err);
      setAuthError(formatted);
      throw new Error(formatted);
    }
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    setAuthError(null);
    try {
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      if (cred.user.emailVerified) {
        await ensureUserProfiles(cred.user);
      }
    } catch (err) {
      const formatted = formatAuthError(err);
      setAuthError(formatted);
      throw new Error(formatted);
    }
  }, []);

  const registerWithEmail = useCallback(
    async (displayName: string, email: string, password: string) => {
      setAuthError(null);
      try {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        await updateProfile(cred.user, { displayName: displayName.trim() });
        await sendEmailVerification(cred.user);
      } catch (err) {
        const formatted = formatAuthError(err);
        setAuthError(formatted);
        throw new Error(formatted);
      }
    },
    []
  );

  const resendVerification = useCallback(async () => {
    if (!auth.currentUser) return;
    await sendEmailVerification(auth.currentUser);
  }, []);

  const refreshVerificationStatus = useCallback(async (): Promise<boolean> => {
    if (!auth.currentUser) return false;
    await reload(auth.currentUser);
    const verified = Boolean(auth.currentUser.emailVerified);
    if (verified) {
      await ensureUserProfiles(auth.currentUser);
      setFirebaseUser({ ...auth.currentUser } as User);
    }
    return verified;
  }, []);

  const logout = useCallback(async () => {
    const uid = auth.currentUser?.uid;
    if (uid && auth.currentUser?.emailVerified) {
      await setPresenceStatus(uid, 'offline');
    }
    wsClient.disconnect();
    await signOut(auth);
  }, []);

  const changePresence = useCallback(async (state: PresenceStatus) => {
    wsClient.updatePresence(state);
    if (auth.currentUser?.emailVerified) {
      await setPresenceStatus(auth.currentUser.uid, state);
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      firebaseUser,
      publicProfile,
      privateProfile,
      directoryUsers,
      onlineUids,
      typingByChat,
      isAuthReady,
      authError,
      signInWithGoogle,
      signInWithEmail,
      registerWithEmail,
      resendVerification,
      refreshVerificationStatus,
      logout,
      changePresence,
      clearAuthError: () => setAuthError(null),
    }),
    [
      firebaseUser,
      publicProfile,
      privateProfile,
      directoryUsers,
      onlineUids,
      typingByChat,
      isAuthReady,
      authError,
      signInWithGoogle,
      signInWithEmail,
      registerWithEmail,
      resendVerification,
      refreshVerificationStatus,
      logout,
      changePresence,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
