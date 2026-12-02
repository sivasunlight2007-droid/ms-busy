import { auth } from '../config/firebase';
import type { PresenceStatus, WsInboundMessage, WsOutboundMessage } from '../../shared/types';

type MessageListener = (msg: WsOutboundMessage) => void;

class WsClient {
  private socket: WebSocket | null = null;
  private listeners = new Set<MessageListener>();
  private subscribedChats = new Set<string>();
  private reconnectAttempts = 0;
  private reconnectTimer: number | null = null;
  private intentionallyClosed = false;

  public async connect(): Promise<void> {
    const user = auth.currentUser;
    if (!user) return;
    if (this.socket && (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.intentionallyClosed = false;
    try {
      const token = await user.getIdToken();
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;

      const ws = new WebSocket(wsUrl);
      this.socket = ws;

      ws.onopen = () => {
        this.reconnectAttempts = 0;
        ws.send(JSON.stringify({ type: 'auth', token }));
        for (const chatId of this.subscribedChats) {
          this.send({ type: 'chat:subscribe', chatId });
        }
      };

      ws.onmessage = (event) => {
        try {
          const parsed = JSON.parse(String(event.data)) as WsOutboundMessage;
          if (parsed.type === 'auth:ok') return;
          for (const listener of this.listeners) {
            listener(parsed);
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        this.socket = null;
        if (!this.intentionallyClosed && auth.currentUser) {
          this.scheduleReconnect();
        }
      };

      ws.onerror = () => {
        // Error triggers onclose which handles reconnect
      };
    } catch {
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null) return;
    const base = Math.min(15000, 500 * Math.pow(2, this.reconnectAttempts));
    const jitter = Math.floor(Math.random() * 400);
    this.reconnectAttempts += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, base + jitter);
  }

  public disconnect(): void {
    this.intentionallyClosed = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.subscribedChats.clear();
    if (this.socket) {
      this.socket.close(1000, 'Client sign-out');
      this.socket = null;
    }
  }

  public subscribe(listener: MessageListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public send(msg: WsInboundMessage): void {
    if (msg.type === 'chat:subscribe' && msg.chatId) {
      this.subscribedChats.add(msg.chatId);
    } else if (msg.type === 'chat:unsubscribe' && msg.chatId) {
      this.subscribedChats.delete(msg.chatId);
    }

    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(msg));
    }
  }

  public updatePresence(presenceState: PresenceStatus): void {
    this.send({ type: 'presence:update', presenceState });
  }

  public sendTyping(chatId: string, isTyping: boolean): void {
    this.send({ type: isTyping ? 'typing:start' : 'typing:stop', chatId });
  }

  public sendCallSignal(targetUid: string, chatId: string, payload: Record<string, unknown>): void {
    this.send({ type: 'call:signal', targetUid, chatId, payload });
  }
}

export const wsClient = new WsClient();
