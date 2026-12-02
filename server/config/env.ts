import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';

dotenv.config();

interface FirebaseAppletConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket: string;
}

function loadFirebaseAppletConfig(): FirebaseAppletConfig | null {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const raw = fs.readFileSync(configPath, 'utf-8');
    return JSON.parse(raw) as FirebaseAppletConfig;
  } catch {
    return null;
  }
}

const firebaseAppletConfig = loadFirebaseAppletConfig();

export const serverEnv = {
  port: Number(process.env.PORT || 3000),
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction: process.env.NODE_ENV === 'production',
  appUrl: process.env.APP_URL || 'http://localhost:3000',
  corsAllowedOrigins: (process.env.CORS_ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  redisUrl: process.env.REDIS_URL?.trim() || '',
  livekitUrl: process.env.LIVEKIT_URL?.trim() || '',
  livekitApiKey: process.env.LIVEKIT_API_KEY?.trim() || '',
  livekitApiSecret: process.env.LIVEKIT_API_SECRET?.trim() || '',
  turnUrl: process.env.TURN_URL?.trim() || '',
  turnUsername: process.env.TURN_USERNAME?.trim() || '',
  turnCredential: process.env.TURN_CREDENTIAL?.trim() || '',
  firebaseProjectId:
    process.env.FIREBASE_PROJECT_ID?.trim() ||
    firebaseAppletConfig?.projectId ||
    '',
} as const;
