import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  connectAuthEmulator,
  getAuth,
  setPersistence,
  type Auth,
} from 'firebase/auth';
import { connectDatabaseEmulator, getDatabase, type Database } from 'firebase/database';
import {
  connectFirestoreEmulator,
  doc,
  getDocFromServer,
  getFirestore,
  type Firestore,
} from 'firebase/firestore';
import { connectStorageEmulator, getStorage, type FirebaseStorage } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';

interface ExtendedFirebaseConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  databaseURL?: string;
}

const config = firebaseConfig as ExtendedFirebaseConfig;

const databaseUrlOverride = import.meta.env.VITE_FIREBASE_DATABASE_URL as string | undefined;
const resolvedConfig = databaseUrlOverride
  ? { ...config, databaseURL: databaseUrlOverride }
  : config;

export const firebaseApp: FirebaseApp = initializeApp(resolvedConfig);
export const auth: Auth = getAuth(firebaseApp);
export const db: Firestore = config.firestoreDatabaseId
  ? getFirestore(firebaseApp, config.firestoreDatabaseId)
  : getFirestore(firebaseApp);
export const storage: FirebaseStorage = getStorage(firebaseApp);
export const rtdb: Database | null = resolvedConfig.databaseURL
  ? getDatabase(firebaseApp, resolvedConfig.databaseURL)
  : null;

setPersistence(auth, browserLocalPersistence).catch((err) => {
  console.warn('Unable to configure Firebase Auth local persistence:', err);
});

if (import.meta.env.VITE_FIREBASE_USE_EMULATORS === 'true') {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  connectStorageEmulator(storage, '127.0.0.1', 9199);
  if (rtdb) {
    connectDatabaseEmulator(rtdb, '127.0.0.1', 9000);
  }
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();
