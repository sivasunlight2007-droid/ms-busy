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

function parsePort(raw: string | undefined): number {
  if (!raw || !raw.trim()) return 3000;
  const parsed = Number(raw.trim());
  return parsed;
}

const rawAppUrl =
  process.env.APP_URL?.trim() ||
  process.env.RENDER_EXTERNAL_URL?.trim() ||
  'http://localhost:3000';

export const serverEnv = {
  port: parsePort(process.env.PORT),
  nodeEnv: process.env.NODE_ENV?.trim() || 'development',
  isProduction: process.env.NODE_ENV?.trim() === 'production',
  appUrl: rawAppUrl,
  renderExternalUrl: process.env.RENDER_EXTERNAL_URL?.trim() || '',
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

export function validateServerEnv(): { warnings: string[]; errors: string[] } {
  const warnings: string[] = [];
  const errors: string[] = [];

  if (!Number.isInteger(serverEnv.port) || serverEnv.port < 1 || serverEnv.port > 65535) {
    errors.push(`Invalid PORT "${process.env.PORT}": must be an integer between 1 and 65535.`);
  }

  for (const [label, urlStr] of [
    ['APP_URL', serverEnv.appUrl],
    ['RENDER_EXTERNAL_URL', serverEnv.renderExternalUrl],
  ] as const) {
    if (!urlStr) continue;
    try {
      const parsed = new URL(urlStr);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        errors.push(`Invalid ${label} protocol "${parsed.protocol}": must be http: or https:.`);
      }
    } catch {
      errors.push(`Invalid ${label} "${urlStr}": must be a valid HTTP/HTTPS URL.`);
    }
  }

  for (const origin of serverEnv.corsAllowedOrigins) {
    try {
      const parsed = new URL(origin);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        errors.push(`Invalid CORS_ALLOWED_ORIGINS entry "${origin}": must use http: or https:.`);
      }
    } catch {
      errors.push(`Invalid CORS_ALLOWED_ORIGINS entry "${origin}": must be a valid origin URL.`);
    }
  }

  if (serverEnv.redisUrl) {
    try {
      const parsed = new URL(serverEnv.redisUrl);
      if (parsed.protocol !== 'redis:' && parsed.protocol !== 'rediss:') {
        errors.push(`Invalid REDIS_URL protocol "${parsed.protocol}": must be redis: or rediss:.`);
      }
    } catch {
      errors.push('Invalid REDIS_URL format: must be a valid redis:// or rediss:// connection URI.');
    }
  }

  if (!serverEnv.firebaseProjectId) {
    errors.push(
      'Firebase projectId is missing. Provide FIREBASE_PROJECT_ID or include firebase-applet-config.json.'
    );
  }

  const lkValues = [serverEnv.livekitUrl, serverEnv.livekitApiKey, serverEnv.livekitApiSecret];
  const lkCount = lkValues.filter(Boolean).length;
  if (lkCount > 0 && lkCount < 3) {
    warnings.push(
      'Partial LiveKit configuration detected. Calling remains disabled until LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET are all set.'
    );
  }

  if (serverEnv.turnUrl && (!serverEnv.turnUsername || !serverEnv.turnCredential)) {
    warnings.push('TURN_URL is set without TURN_USERNAME and TURN_CREDENTIAL.');
  }

  if (serverEnv.isProduction && serverEnv.corsAllowedOrigins.length === 0 && !serverEnv.renderExternalUrl && serverEnv.appUrl === 'http://localhost:3000') {
    warnings.push(
      'Production CORS has no external origin configured. Set APP_URL or CORS_ALLOWED_ORIGINS for browser requests.'
    );
  }

  return { warnings, errors };
}
