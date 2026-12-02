import http from 'node:http';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';

vi.mock('../../server/services/firebaseAuthAdmin.ts', () => ({
  isAuthVerifierReady: () => true,
  verifyFirebaseIdToken: vi.fn(async (token: string) => {
    if (token === 'verified-user-a') {
      return {
        uid: 'uid_alice',
        name: 'Alice',
        email: 'alice@ms.busy',
        email_verified: true,
      };
    }
    if (token === 'verified-user-b') {
      return {
        uid: 'uid_bob',
        name: 'Bob',
        email: 'bob@ms.busy',
        email_verified: true,
      };
    }
    if (token === 'unverified-user-c') {
      return {
        uid: 'uid_unverified',
        name: 'Unverified',
        email: 'unverified@ms.busy',
        email_verified: false,
      };
    }
    throw new Error('Invalid or expired Firebase token');
  }),
}));

import { createExpressApp } from '../../server/app.ts';
import { wsHub } from '../../server/services/wsHub.ts';
import { ALLOWED_MEDIA_MIME_TYPES, sanitizeHandle } from '../../shared/validation/schemas.ts';

describe('E2E Backend, WebSocket, Security & Validation Audit', () => {
  let server: http.Server;
  let baseUrl = '';
  let wsBaseUrl = '';

  beforeAll(async () => {
    const app = createExpressApp();
    server = http.createServer(app);
    wsHub.attach(server);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
          wsBaseUrl = `ws://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    await wsHub.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('serves all authenticated v1 configuration & validation endpoints', async () => {
    const authHeaders = { Authorization: 'Bearer verified-user-a' };

    const meRes = await fetch(`${baseUrl}/api/v1/users/me`, { headers: authHeaders });
    expect(meRes.status).toBe(200);
    const meJson = (await meRes.json()) as { uid: string; emailVerified: boolean };
    expect(meJson.uid).toBe('uid_alice');
    expect(meJson.emailVerified).toBe(true);

    const invRes = await fetch(`${baseUrl}/api/v1/users/me/cache-invalidate`, {
      method: 'POST',
      headers: authHeaders,
    });
    expect(invRes.status).toBe(200);

    const chatCfgRes = await fetch(`${baseUrl}/api/v1/chats/config`, { headers: authHeaders });
    expect(chatCfgRes.status).toBe(200);

    const msgValRes = await fetch(`${baseUrl}/api/v1/messages/validate`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ chatId: 'dm_1', type: 'text', text: 'Hello world' }),
    });
    expect(msgValRes.status).toBe(200);

    const grpPolRes = await fetch(`${baseUrl}/api/v1/groups/policies`, { headers: authHeaders });
    expect(grpPolRes.status).toBe(200);

    const grpValRes = await fetch(`${baseUrl}/api/v1/groups/validate`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Core Team', participantIds: ['uid_alice', 'uid_bob'] }),
    });
    expect(grpValRes.status).toBe(200);

    const notifRes = await fetch(`${baseUrl}/api/v1/notifications/schema`, { headers: authHeaders });
    expect(notifRes.status).toBe(200);

    const notFoundRes = await fetch(`${baseUrl}/api/v1/nonexistent`, { headers: authHeaders });
    expect(notFoundRes.status).toBe(404);
  });

  it('rejects malformed payloads and oversized bodies safely', async () => {
    const authHeaders = {
      Authorization: 'Bearer verified-user-a',
      'Content-Type': 'application/json',
    };

    const badMsg = await fetch(`${baseUrl}/api/v1/messages/validate`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        chatId: '../traversal',
        type: 'text',
        text: 'ok',
      }),
    });
    expect(badMsg.status).toBe(400);

    const badMime = await fetch(`${baseUrl}/api/v1/messages/validate`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        chatId: 'dm_1',
        type: 'document',
        text: '',
        mediaMimeType: 'text/html',
      }),
    });
    expect(badMime.status).toBe(400);
    expect((ALLOWED_MEDIA_MIME_TYPES as readonly string[]).includes('text/html')).toBe(false);

    // Malformed JSON handling returns clean 400 Bad Request
    const malformedJsonRes = await fetch(`${baseUrl}/api/v1/messages/validate`, {
      method: 'POST',
      headers: authHeaders,
      body: '{"chatId": ',
    });
    expect(malformedJsonRes.status).toBe(400);

    // Disallowed CORS origin rejected with 403
    const corsDenied = await fetch(`${baseUrl}/api/v1/users/me`, {
      headers: {
        Authorization: 'Bearer verified-user-a',
        Origin: 'https://evil-attacker.example.com',
      },
    });
    expect(corsDenied.status).toBe(403);

    // Unverified email user blocked from protected HTTP API with 403
    const unverifiedRes = await fetch(`${baseUrl}/api/v1/users/me`, {
      headers: { Authorization: 'Bearer unverified-user-c' },
    });
    expect(unverifiedRes.status).toBe(403);
  });

  it('rejects unauthenticated, malformed, unverified, and invalid WebSocket handshakes with 4001/4003', async () => {
    const missingCode = await new Promise<number>((resolve) => {
      const ws = new WebSocket(`${wsBaseUrl}/ws`);
      ws.once('open', () => {
        ws.send(JSON.stringify({ type: 'chat:subscribe', chatId: 'dm_1' }));
      });
      ws.on('close', (code) => resolve(code));
    });
    expect(missingCode).toBe(4001);

    const invalidCode = await new Promise<number>((resolve) => {
      const ws = new WebSocket(`${wsBaseUrl}/ws`);
      ws.once('open', () => {
        ws.send(JSON.stringify({ type: 'auth', token: 'bad-token' }));
      });
      ws.on('close', (code) => resolve(code));
    });
    expect(invalidCode).toBe(4003);

    const unverifiedCode = await new Promise<number>((resolve) => {
      const ws = new WebSocket(`${wsBaseUrl}/ws`);
      ws.once('open', () => {
        ws.send(JSON.stringify({ type: 'auth', token: 'unverified-user-c' }));
      });
      ws.on('close', (code) => resolve(code));
    });
    expect(unverifiedCode).toBe(4003);
  });

  it('handles multi-session WebSocket presence, room isolation, and typing cleanup on disconnect', async () => {
    const connectWs = (token: string) =>
      new Promise<{ ws: WebSocket; messages: Array<Record<string, unknown>> }>((resolve) => {
        const messages: Array<Record<string, unknown>> = [];
        const ws = new WebSocket(`${wsBaseUrl}/ws`);
        ws.on('message', (data) => {
          const parsed = JSON.parse(data.toString()) as Record<string, unknown>;
          messages.push(parsed);
          if (parsed.type === 'presence:snapshot') {
            resolve({ ws, messages });
          }
        });
        ws.once('open', () => {
          ws.send(JSON.stringify({ type: 'auth', token }));
        });
      });

    const a1 = await connectWs('verified-user-a');
    const a2 = await connectWs('verified-user-a');
    const b1 = await connectWs('verified-user-b');

    await new Promise((r) => setTimeout(r, 80));
    const snapshotOnB = b1.messages.find((m) => m.type === 'presence:snapshot') as {
      onlineUids: string[];
    };
    expect(snapshotOnB.onlineUids).toContain('uid_alice');
    expect(snapshotOnB.onlineUids).toContain('uid_bob');

    // Attempt subscribing to someone else's DM room -> denied
    a1.ws.send(JSON.stringify({ type: 'chat:subscribe', chatId: 'dm_uid_bob_uid_charlie' }));
    await new Promise((r) => setTimeout(r, 40));
    expect(
      a1.messages.some((m) => m.type === 'error' && m.message === 'Forbidden chat room')
    ).toBe(true);

    // Subscribe both to room & trigger typing
    a1.ws.send(JSON.stringify({ type: 'chat:subscribe', chatId: 'dm_uid_alice_uid_bob' }));
    b1.ws.send(JSON.stringify({ type: 'chat:subscribe', chatId: 'dm_uid_alice_uid_bob' }));
    await new Promise((r) => setTimeout(r, 40));
    a1.ws.send(JSON.stringify({ type: 'typing:start', chatId: 'dm_uid_alice_uid_bob' }));
    await new Promise((r) => setTimeout(r, 60));

    expect(
      b1.messages.some(
        (m) => m.type === 'typing:update' && m.uid === 'uid_alice' && m.isTyping === true
      )
    ).toBe(true);

    // Close Alice's first tab: Alice should STAY online via a2, while typing stops for a1!
    a1.ws.close(1000);
    await new Promise((r) => setTimeout(r, 80));
    expect(
      b1.messages.some(
        (m) => m.type === 'typing:update' && m.uid === 'uid_alice' && m.isTyping === false
      )
    ).toBe(true);
    expect(
      b1.messages.some(
        (m) =>
          (m.type === 'presence:changed' &&
            m.uid === 'uid_alice' &&
            m.presenceState === 'offline') ||
          (m.type === 'presence:batch' &&
            Array.isArray(m.updates) &&
            m.updates.some(
              (u) =>
                (u as { uid?: string; presenceState?: string }).uid === 'uid_alice' &&
                (u as { presenceState?: string }).presenceState === 'offline'
            ))
      )
    ).toBe(false);

    // Close Alice's second tab: NOW Alice transitions to offline (coalesced changed or batch)
    a2.ws.close(1000);
    await new Promise((r) => setTimeout(r, 80));
    expect(
      b1.messages.some(
        (m) =>
          (m.type === 'presence:changed' &&
            m.uid === 'uid_alice' &&
            m.presenceState === 'offline') ||
          (m.type === 'presence:batch' &&
            Array.isArray(m.updates) &&
            m.updates.some(
              (u) =>
                (u as { uid?: string; presenceState?: string }).uid === 'uid_alice' &&
                (u as { presenceState?: string }).presenceState === 'offline'
            ))
      )
    ).toBe(true);

    b1.ws.close(1000);
  });

  it('blocks unsafe URL schemes and permits HTTPS/app-relative URLs', async () => {
    const { getSafeHttpUrl } = await import('../../src/utils/urlSafety.ts');
    expect(getSafeHttpUrl('https://firebasestorage.googleapis.com/v0/b/test/o/avatar.png')).toBe(
      'https://firebasestorage.googleapis.com/v0/b/test/o/avatar.png'
    );
    expect(getSafeHttpUrl('/src/assets/images/prism.jpg')).toBe('/src/assets/images/prism.jpg');
    expect(getSafeHttpUrl('javascript:alert(1)')).toBeUndefined();
    expect(getSafeHttpUrl('data:text/html,<script>alert(1)</script>')).toBeUndefined();
    expect(getSafeHttpUrl('//evil.example.com/payload.png')).toBeUndefined();
  });

  it('sanitizes handles safely', () => {
    expect(sanitizeHandle('Alice! @2026')).toBe('alice_2026');
    expect(sanitizeHandle('a')).toBe('user_a');
    expect(sanitizeHandle('___')).toBe('user_01');
  });

  it('renders React AuthPage login/register UI safely via SSR without crashes', async () => {
    const { AuthProvider } = await import('../../src/context/AuthContext.tsx');
    const { AuthPage } = await import('../../src/pages/AuthPage.tsx');

    const loginHtml = renderToStaticMarkup(
      React.createElement(
        MemoryRouter,
        { initialEntries: ['/login'] },
        React.createElement(AuthProvider, null, React.createElement(AuthPage))
      )
    );
    expect(loginHtml).toContain('Sign in to ms.busy');
    expect(loginHtml).toContain('Continue with Google');

    const regHtml = renderToStaticMarkup(
      React.createElement(
        MemoryRouter,
        { initialEntries: ['/register'] },
        React.createElement(AuthProvider, null, React.createElement(AuthPage))
      )
    );
    expect(regHtml).toContain('Create your account');
    expect(regHtml).toContain('Display name');
  });
});
