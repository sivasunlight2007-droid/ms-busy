export type PresenceStatus = 'online' | 'away' | 'busy' | 'offline';
export type ChatType = 'direct' | 'group';
export type MemberRole = 'owner' | 'admin' | 'member';
export type MessageType = 'text' | 'image' | 'video' | 'audio' | 'document' | 'system';
export type CallType = 'audio' | 'video';
export type CallStatus = 'ringing' | 'active' | 'ended' | 'rejected' | 'missed';
export type NotificationType = 'message' | 'call' | 'group_invite' | 'mention';

export interface UserPublic {
  uid: string;
  displayName: string;
  handle: string;
  avatarUrl: string;
  bio: string;
  statusText: string;
  presenceState: PresenceStatus;
  discoverable: boolean;
  lastSeenAt: unknown;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface UserPrivate {
  uid: string;
  email: string;
  readReceiptsEnabled: boolean;
  typingIndicatorsEnabled: boolean;
  desktopNotificationsEnabled: boolean;
  soundEnabled: boolean;
  blockedUserIds: string[];
  createdAt: unknown;
  updatedAt: unknown;
}

export interface Chat {
  id: string;
  type: ChatType;
  title: string;
  description: string;
  avatarUrl: string;
  createdBy: string;
  participantIds: string[];
  adminIds: string[];
  archivedBy: string[];
  lastMessageText: string;
  lastMessageSenderId: string;
  lastMessageType: MessageType;
  lastMessageAt: unknown;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface ChatMemberState {
  uid: string;
  chatId: string;
  role: MemberRole;
  unreadCount: number;
  muted: boolean;
  lastReadAt: unknown;
  joinedAt: unknown;
  updatedAt: unknown;
}

export interface Message {
  id: string;
  chatId: string;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  type: MessageType;
  text: string;
  mediaUrl?: string;
  mediaStoragePath?: string;
  mediaFileName?: string;
  mediaMimeType?: string;
  mediaSizeBytes?: number;
  replyToMessageId?: string;
  replyToSenderName?: string;
  replyToPreview?: string;
  forwardedFromName?: string;
  reactions: Record<string, string[]>;
  deliveredTo: string[];
  readBy: string[];
  edited: boolean;
  deleted: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface CallSession {
  id: string;
  chatId: string;
  callerId: string;
  calleeId: string;
  participantIds: string[];
  callType: CallType;
  status: CallStatus;
  roomName: string;
  offerSdp: string;
  answerSdp: string;
  callerIceCandidates: string[];
  calleeIceCandidates: string[];
  createdAt: unknown;
  updatedAt: unknown;
}

export interface NotificationItem {
  id: string;
  recipientId: string;
  senderId: string;
  type: NotificationType;
  title: string;
  body: string;
  chatId: string;
  read: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface CallTokenResponse {
  mode: 'livekit';
  roomName: string;
  token: string;
  url: string;
  iceServers: IceServerConfig[];
}

export interface CallingStatusResponse {
  enabled: boolean;
  provider: 'livekit';
  reason: string | null;
}

export interface ApiHealthResponse {
  status: 'ok' | 'degraded';
  service: string;
  uptimeSeconds: number;
  timestamp: string;
  checks: {
    redis: 'connected' | 'fallback';
    livekit: 'configured' | 'disabled';
    authVerifier: 'ready' | 'unconfigured';
  };
}

export interface WsInboundMessage {
  type:
    | 'auth'
    | 'presence:update'
    | 'chat:subscribe'
    | 'chat:unsubscribe'
    | 'typing:start'
    | 'typing:stop'
    | 'call:signal';
  token?: string;
  chatId?: string;
  targetUid?: string;
  presenceState?: PresenceStatus;
  payload?: Record<string, unknown>;
}

export interface WsOutboundMessage {
  type:
    | 'auth:ok'
    | 'presence:snapshot'
    | 'presence:changed'
    | 'presence:batch'
    | 'typing:update'
    | 'call:signal'
    | 'error';
  uid?: string;
  chatId?: string;
  presenceState?: PresenceStatus;
  onlineUids?: string[];
  updates?: Array<{ uid: string; presenceState: PresenceStatus }>;
  isTyping?: boolean;
  displayName?: string;
  payload?: Record<string, unknown>;
  message?: string;
}
