import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Chat, UserPublic } from '../../shared/types';

const mockUseCall = vi.fn();

vi.mock('../../src/context/AuthContext', () => ({
  useAuth: () => ({
    firebaseUser: {
      uid: 'uid_me',
      displayName: 'Me',
      photoURL: '',
      emailVerified: true,
    },
    publicProfile: {
      uid: 'uid_me',
      displayName: 'Me',
      handle: 'me',
      bio: '',
      avatarUrl: '',
      presenceState: 'online',
      lastSeenAt: null,
      createdAt: null,
      updatedAt: null,
    },
    privateProfile: {
      readReceiptsEnabled: true,
      typingIndicatorsEnabled: true,
    },
    directoryUsers: [
      {
        uid: 'uid_peer',
        displayName: 'Jordan Lee',
        handle: 'jordan',
        bio: 'Product Designer',
        statusText: '',
        avatarUrl: '',
        presenceState: 'online',
        discoverable: true,
        lastSeenAt: null,
        createdAt: null,
        updatedAt: null,
      } satisfies UserPublic,
    ],
    onlineUids: new Set(['uid_peer']),
    typingByChat: {},
  }),
}));

vi.mock('../../src/context/CallContext', () => ({
  useCall: () => mockUseCall(),
}));

vi.mock('../../src/services/chatService', () => ({
  markChatAsRead: vi.fn(),
  addGroupMember: vi.fn(),
  leaveGroupChat: vi.fn(),
  removeGroupMember: vi.fn(),
  setGroupMemberRole: vi.fn(),
  subscribeMyMemberState: vi.fn(() => () => undefined),
  toggleChatArchive: vi.fn(),
  toggleChatMute: vi.fn(),
  updateGroupInfo: vi.fn(),
}));

vi.mock('../../src/services/messageService', () => ({
  editMessageText: vi.fn(),
  loadOlderMessages: vi.fn(),
  markMessagesDeliveredAndRead: vi.fn(),
  sendMessage: vi.fn(),
  softDeleteMessage: vi.fn(),
  subscribeRecentMessages: vi.fn(() => () => undefined),
  toggleMessageReaction: vi.fn(),
}));

vi.mock('../../src/services/mediaService', () => ({
  uploadChatMedia: vi.fn(),
}));

vi.mock('../../src/services/wsClient', () => ({
  wsClient: {
    send: vi.fn(),
    sendTyping: vi.fn(),
  },
}));

import { ChatWindow } from '../../src/components/chat/ChatWindow.tsx';
import { ProfileDrawer } from '../../src/components/profile/ProfileDrawer.tsx';

const directChat: Chat = {
  id: 'dm_uid_me_uid_peer',
  type: 'direct',
  title: '',
  description: '',
  avatarUrl: '',
  participantIds: ['uid_me', 'uid_peer'],
  adminIds: [],
  createdBy: 'uid_me',
  lastMessageText: 'Hey!',
  lastMessageSenderId: 'uid_peer',
  lastMessageType: 'text',
  lastMessageAt: null,
  archivedBy: [],
  createdAt: null,
  updatedAt: null,
};

const disabledReason =
  'Voice and video calling is disabled until LiveKit credentials (LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET) are configured.';

describe('Calling UI Gating (ChatWindow & ProfileDrawer)', () => {
  beforeEach(() => {
    mockUseCall.mockReset();
  });

  it('disables Voice and Video call buttons in ChatWindow and shows explanation when calling is disabled', () => {
    mockUseCall.mockReturnValue({
      startCall: vi.fn(),
      callingEnabled: false,
      callingDisabledReason: disabledReason,
    });

    const html = renderToStaticMarkup(
      React.createElement(ChatWindow, {
        chat: directChat,
        onBackMobile: () => undefined,
        onToggleInfo: () => undefined,
        onForwardMessage: () => undefined,
      })
    );

    expect(html).toContain('Calls disabled (LiveKit unconfigured)');
    expect(html).toContain(`aria-label="Voice call unavailable: ${disabledReason}"`);
    expect(html).toContain(`aria-label="Video call unavailable: ${disabledReason}"`);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Voice call unavailable:/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="Video call unavailable:/);
  });

  it('enables Voice and Video call buttons in ChatWindow when calling is enabled', () => {
    mockUseCall.mockReturnValue({
      startCall: vi.fn(),
      callingEnabled: true,
      callingDisabledReason: disabledReason,
    });

    const html = renderToStaticMarkup(
      React.createElement(ChatWindow, {
        chat: directChat,
        onBackMobile: () => undefined,
        onToggleInfo: () => undefined,
        onForwardMessage: () => undefined,
      })
    );

    expect(html).not.toContain('Calls disabled (LiveKit unconfigured)');
    expect(html).toContain('aria-label="Voice call"');
    expect(html).toContain('aria-label="Video call"');
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*aria-label="Voice call"/);
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*aria-label="Video call"/);
  });

  it('disables Audio and Video call buttons in ProfileDrawer and renders explanation when calling is disabled', () => {
    mockUseCall.mockReturnValue({
      startCall: vi.fn(),
      callingEnabled: false,
      callingDisabledReason: disabledReason,
    });

    const html = renderToStaticMarkup(
      React.createElement(ProfileDrawer, {
        chat: directChat,
        onClose: () => undefined,
      })
    );

    expect(html).toContain(disabledReason);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>.*?Audio call<\/button>/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>.*?Video call<\/button>/);
  });

  it('enables Audio and Video call buttons in ProfileDrawer when calling is enabled', () => {
    mockUseCall.mockReturnValue({
      startCall: vi.fn(),
      callingEnabled: true,
      callingDisabledReason: disabledReason,
    });

    const html = renderToStaticMarkup(
      React.createElement(ProfileDrawer, {
        chat: directChat,
        onClose: () => undefined,
      })
    );

    expect(html).not.toContain(disabledReason);
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>.*?Audio call<\/button>/);
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>.*?Video call<\/button>/);
  });
});
