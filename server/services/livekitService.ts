import { AccessToken } from 'livekit-server-sdk';
import type { CallTokenResponse, IceServerConfig } from '../../shared/types/index.ts';
import { serverEnv } from '../config/env.ts';
import { createResilientBreaker } from './circuitBreaker.ts';

export class LiveKitNotConfiguredError extends Error {
  constructor() {
    super('Voice and video calling is disabled until LiveKit credentials are configured.');
    this.name = 'LiveKitNotConfiguredError';
  }
}

export function getIceServers(): IceServerConfig[] {
  const servers: IceServerConfig[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ];
  if (serverEnv.turnUrl) {
    servers.push({
      urls: serverEnv.turnUrl,
      username: serverEnv.turnUsername || undefined,
      credential: serverEnv.turnCredential || undefined,
    });
  }
  return servers;
}

export function isLiveKitConfigured(): boolean {
  return Boolean(serverEnv.livekitUrl && serverEnv.livekitApiKey && serverEnv.livekitApiSecret);
}

async function generateLiveKitJwt(
  identity: string,
  displayName: string,
  roomName: string
): Promise<CallTokenResponse> {
  if (!isLiveKitConfigured()) {
    throw new LiveKitNotConfiguredError();
  }

  const at = new AccessToken(serverEnv.livekitApiKey, serverEnv.livekitApiSecret, {
    identity,
    name: displayName,
    ttl: '1h',
  });

  at.addGrant({
    roomJoin: true,
    room: roomName,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
  });

  const token = await at.toJwt();
  return {
    mode: 'livekit',
    roomName,
    token,
    url: serverEnv.livekitUrl,
    iceServers: getIceServers(),
  };
}

const livekitBreaker = createResilientBreaker(generateLiveKitJwt, {
  name: 'livekit-token-mint',
  timeoutMs: 3000,
  errorThresholdPercentage: 50,
  resetTimeoutMs: 15000,
});

export async function mintCallAccessToken(
  identity: string,
  displayName: string,
  roomName: string
): Promise<CallTokenResponse> {
  if (!isLiveKitConfigured()) {
    throw new LiveKitNotConfiguredError();
  }
  return livekitBreaker.fire(identity, displayName, roomName);
}
