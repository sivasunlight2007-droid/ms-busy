import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { serverEnv } from '../config/env.ts';
import { logger } from './logger.ts';

function getFirebaseAdminApp() {
  if (!serverEnv.firebaseProjectId) {
    return null;
  }
  if (getApps().length > 0) {
    return getApp();
  }
  return initializeApp({
    projectId: serverEnv.firebaseProjectId,
  });
}

const adminApp = getFirebaseAdminApp();

export function isAuthVerifierReady(): boolean {
  return Boolean(adminApp);
}

export async function verifyFirebaseIdToken(idToken: string): Promise<DecodedIdToken> {
  if (!adminApp) {
    throw new Error('Firebase projectId is not configured on the server');
  }
  try {
    // verifyIdToken(token) verifies cryptographic signature & claims locally without requiring IAM
    return await getAuth(adminApp).verifyIdToken(idToken);
  } catch (err) {
    logger.warn('Firebase ID token verification failed', { err });
    throw err;
  }
}
