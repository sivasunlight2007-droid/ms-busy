import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type {
  PresenceStatus,
  WsInboundMessage,
  WsOutboundMessage,
} from '../../shared/types/index.ts';
import { idSchema } from '../../shared/validation/schemas.ts';
import { verifyFirebaseIdToken } from './firebaseAuthAdmin.ts';
import { isLiveKitConfigured } from './livekitService.ts';
import { logger } from './logger.ts';

interface ClientSocketMeta {
  uid: string;
  displayName: string;
  presenceState: PresenceStatus;
  subscribedChats: Set<string>;
  isAlive: boolean;
  windowCount: number;
  windowResetAt: number;
}

const AUTH_TIMEOUT_MS = 5_000;
const HEARTBEAT_INTERVAL_MS = 30_000;
const PRESENCE_COALESCE_MS = 25;
const MAX_SUBSCRIBED_CHATS = 50;
const WS_RATE_WINDOW_MS = 10_000;
const WS_MAX_MESSAGES_PER_WINDOW = 60;

function isAuthorizedChatSubscription(chatId: string, uid: string): boolean {
  if (chatId.startsWith('dm_')) {
    return chatId.startsWith(`dm_${uid}_`) || chatId.endsWith(`_${uid}`);
  }
  return true;
}

class WsHub {
  private wss: WebSocketServer | null = null;
  private clients = new Map<WebSocket, ClientSocketMeta>();
  private userSockets = new Map<string, Set<WebSocket>>();
  private chatSubscribers = new Map<string, Set<WebSocket>>();
  private pendingPresence = new Map<string, PresenceStatus>();
  private presenceFlushTimer: NodeJS.Timeout | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;

  public attach(server: HttpServer): void {
    this.wss = new WebSocketServer({
      server,
      path: '/ws',
      maxPayload: 65_536,
    });

    this.heartbeatTimer = setInterval(() => {
      for (const [ws, meta] of this.clients.entries()) {
        if (!meta.isAlive) {
          ws.terminate();
          this.handleDisconnect(ws);
          continue;
        }
        meta.isAlive = false;
        if (ws.readyState === WebSocket.OPEN) {
          ws.ping();
        }
      }
    }, HEARTBEAT_INTERVAL_MS);
    this.heartbeatTimer.unref();

    this.wss.on('connection', (ws) => {
      let authenticated = false;
      let authenticating = false;
      const preAuthQueue: string[] = [];

      const authTimer = setTimeout(() => {
        if (!authenticated) {
          ws.close(4001, 'Authentication timeout');
        }
      }, AUTH_TIMEOUT_MS);
      authTimer.unref();

      ws.on('pong', () => {
        const meta = this.clients.get(ws);
        if (meta) meta.isAlive = true;
      });

      ws.on('message', async (raw) => {
        const rawStr = raw.toString();
        if (rawStr.length > 65_536) {
          this.send(ws, { type: 'error', message: 'Payload too large' });
          return;
        }

        if (!authenticated) {
          if (authenticating) {
            if (preAuthQueue.length < 16) preAuthQueue.push(rawStr);
            return;
          }

          let authMsg: WsInboundMessage;
          try {
            authMsg = JSON.parse(rawStr) as WsInboundMessage;
          } catch {
            ws.close(4001, 'Malformed authentication frame');
            return;
          }

          if (authMsg.type !== 'auth' || typeof authMsg.token !== 'string' || !authMsg.token.trim()) {
            ws.close(4001, 'First WebSocket frame must authenticate');
            return;
          }

          authenticating = true;
          try {
            const decoded = await verifyFirebaseIdToken(authMsg.token.trim());
            if (!decoded.email_verified) {
              clearTimeout(authTimer);
              ws.close(4003, 'Verified email is required');
              return;
            }

            if (ws.readyState !== WebSocket.OPEN) {
              clearTimeout(authTimer);
              return;
            }

            clearTimeout(authTimer);
            authenticated = true;

            const uid = decoded.uid;
            const displayName =
              typeof decoded.name === 'string' && decoded.name.trim()
                ? decoded.name.trim()
                : decoded.email?.split('@')[0] || 'User';

            const meta: ClientSocketMeta = {
              uid,
              displayName,
              presenceState: 'online',
              subscribedChats: new Set<string>(),
              isAlive: true,
              windowCount: 0,
              windowResetAt: Date.now() + WS_RATE_WINDOW_MS,
            };

            this.clients.set(ws, meta);
            if (!this.userSockets.has(uid)) {
              this.userSockets.set(uid, new Set());
            }
            const sockets = this.userSockets.get(uid)!;
            const wasOffline = sockets.size === 0;
            sockets.add(ws);

            this.send(ws, { type: 'auth:ok', uid });
            this.send(ws, {
              type: 'presence:snapshot',
              onlineUids: Array.from(this.userSockets.keys()),
            });

            if (wasOffline) {
              this.queuePresenceBroadcast(uid, 'online');
            }

            for (const queued of preAuthQueue.splice(0)) {
              this.handleMessage(ws, meta, queued);
            }
          } catch {
            clearTimeout(authTimer);
            ws.close(4003, 'Invalid authentication token');
          }
          return;
        }

        const meta = this.clients.get(ws);
        if (meta) {
          this.handleMessage(ws, meta, rawStr);
        }
      });

      ws.on('close', () => {
        clearTimeout(authTimer);
        this.handleDisconnect(ws);
      });

      ws.on('error', (err) => {
        const meta = this.clients.get(ws);
        logger.warn('WebSocket socket error', { uid: meta?.uid, err });
      });
    });

    logger.info('WebSocket hub attached at /ws');
  }

  private queuePresenceBroadcast(uid: string, presenceState: PresenceStatus): void {
    this.pendingPresence.set(uid, presenceState);
    if (this.presenceFlushTimer) return;

    this.presenceFlushTimer = setTimeout(() => {
      this.presenceFlushTimer = null;
      if (this.pendingPresence.size === 0) return;

      const entries = Array.from(this.pendingPresence.entries()).map(([entryUid, state]) => ({
        uid: entryUid,
        presenceState: state,
      }));
      this.pendingPresence.clear();

      if (entries.length === 1) {
        this.broadcastAll({
          type: 'presence:changed',
          uid: entries[0].uid,
          presenceState: entries[0].presenceState,
        });
      } else {
        this.broadcastAll({
          type: 'presence:batch',
          updates: entries,
        });
      }
    }, PRESENCE_COALESCE_MS);
    this.presenceFlushTimer.unref();
  }

  private handleMessage(ws: WebSocket, meta: ClientSocketMeta, raw: string): void {
    const now = Date.now();
    if (now >= meta.windowResetAt) {
      meta.windowCount = 0;
      meta.windowResetAt = now + WS_RATE_WINDOW_MS;
    }
    meta.windowCount += 1;
    if (meta.windowCount > WS_MAX_MESSAGES_PER_WINDOW) {
      this.send(ws, { type: 'error', message: 'WebSocket rate limit exceeded' });
      return;
    }

    let msg: WsInboundMessage;
    try {
      msg = JSON.parse(raw) as WsInboundMessage;
    } catch {
      this.send(ws, { type: 'error', message: 'Malformed JSON payload' });
      return;
    }

    switch (msg.type) {
      case 'presence:update': {
        const nextState = msg.presenceState;
        if (nextState && ['online', 'away', 'busy', 'offline'].includes(nextState)) {
          meta.presenceState = nextState;
          this.queuePresenceBroadcast(meta.uid, nextState);
        }
        break;
      }

      case 'chat:subscribe': {
        if (!msg.chatId || !idSchema.safeParse(msg.chatId).success) break;
        if (!isAuthorizedChatSubscription(msg.chatId, meta.uid)) {
          this.send(ws, { type: 'error', message: 'Forbidden chat room' });
          break;
        }
        if (meta.subscribedChats.size >= MAX_SUBSCRIBED_CHATS && !meta.subscribedChats.has(msg.chatId)) {
          this.send(ws, { type: 'error', message: 'Maximum subscribed rooms reached' });
          break;
        }
        meta.subscribedChats.add(msg.chatId);
        if (!this.chatSubscribers.has(msg.chatId)) {
          this.chatSubscribers.set(msg.chatId, new Set());
        }
        this.chatSubscribers.get(msg.chatId)!.add(ws);
        break;
      }

      case 'chat:unsubscribe': {
        if (msg.chatId && idSchema.safeParse(msg.chatId).success) {
          meta.subscribedChats.delete(msg.chatId);
          this.chatSubscribers.get(msg.chatId)?.delete(ws);
        }
        break;
      }

      case 'typing:start':
      case 'typing:stop': {
        if (!msg.chatId || !idSchema.safeParse(msg.chatId).success) break;
        if (!isAuthorizedChatSubscription(msg.chatId, meta.uid)) {
          this.send(ws, { type: 'error', message: 'Forbidden chat room' });
          break;
        }
        this.broadcastToChat(
          msg.chatId,
          {
            type: 'typing:update',
            chatId: msg.chatId,
            uid: meta.uid,
            displayName: meta.displayName,
            isTyping: msg.type === 'typing:start',
          },
          ws
        );
        break;
      }

      case 'call:signal': {
        if (!isLiveKitConfigured()) {
          this.send(ws, {
            type: 'error',
            message: 'Voice and video calling is disabled until LiveKit is configured.',
          });
          break;
        }
        if (msg.targetUid && idSchema.safeParse(msg.targetUid).success && msg.payload) {
          this.sendToUser(msg.targetUid, {
            type: 'call:signal',
            uid: meta.uid,
            chatId: msg.chatId,
            payload: {
              ...msg.payload,
              fromUid: meta.uid,
              fromName: meta.displayName,
            },
          });
        }
        break;
      }

      default:
        break;
    }
  }

  private handleDisconnect(ws: WebSocket): void {
    const meta = this.clients.get(ws);
    if (!meta) return;

    this.clients.delete(ws);
    for (const chatId of meta.subscribedChats) {
      const subs = this.chatSubscribers.get(chatId);
      if (subs) {
        subs.delete(ws);
        if (subs.size === 0) {
          this.chatSubscribers.delete(chatId);
        } else {
          this.broadcastToChat(chatId, {
            type: 'typing:update',
            chatId,
            uid: meta.uid,
            displayName: meta.displayName,
            isTyping: false,
          });
        }
      }
    }

    const userSet = this.userSockets.get(meta.uid);
    if (userSet) {
      userSet.delete(ws);
      if (userSet.size === 0) {
        this.userSockets.delete(meta.uid);
        this.queuePresenceBroadcast(meta.uid, 'offline');
      }
    }
  }

  private send(ws: WebSocket, payload: WsOutboundMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  private broadcastAll(payload: WsOutboundMessage): void {
    const serialized = JSON.stringify(payload);
    for (const ws of this.clients.keys()) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(serialized);
      }
    }
  }

  private broadcastToChat(chatId: string, payload: WsOutboundMessage, exclude?: WebSocket): void {
    const subs = this.chatSubscribers.get(chatId);
    if (!subs) return;
    const serialized = JSON.stringify(payload);
    for (const ws of subs) {
      if (ws !== exclude && ws.readyState === WebSocket.OPEN) {
        ws.send(serialized);
      }
    }
  }

  private sendToUser(targetUid: string, payload: WsOutboundMessage): void {
    const sockets = this.userSockets.get(targetUid);
    if (!sockets) return;
    const serialized = JSON.stringify(payload);
    for (const ws of sockets) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(serialized);
      }
    }
  }

  public getOnlineCount(): number {
    return this.userSockets.size;
  }

  public async close(): Promise<void> {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.presenceFlushTimer) {
      clearTimeout(this.presenceFlushTimer);
      this.presenceFlushTimer = null;
    }
    this.pendingPresence.clear();

    if (!this.wss) return;
    for (const ws of this.clients.keys()) {
      ws.close(1001, 'Server shutting down');
    }
    this.clients.clear();
    this.userSockets.clear();
    this.chatSubscribers.clear();
    await new Promise<void>((resolve) => {
      this.wss?.close(() => resolve());
    });
  }
}

export const wsHub = new WsHub();
