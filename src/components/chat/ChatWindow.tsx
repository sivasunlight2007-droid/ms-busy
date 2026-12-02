import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { QueryDocumentSnapshot } from 'firebase/firestore';
import {
  ArrowLeft,
  Check,
  CheckCheck,
  Download,
  FileText,
  Forward,
  Info,
  Loader2,
  Paperclip,
  Pause,
  Pencil,
  Phone,
  Play,
  Reply,
  Search,
  Send,
  SmilePlus,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import type { Chat, Message, PresenceStatus, UserPublic } from '../../../shared/types';
import { useAuth } from '../../context/AuthContext';
import { useCall } from '../../context/CallContext';
import { markChatAsRead } from '../../services/chatService';
import { uploadChatMedia, type ActiveUploadHandle } from '../../services/mediaService';
import {
  editMessageText,
  loadOlderMessages,
  markMessagesDeliveredAndRead,
  sendMessage,
  softDeleteMessage,
  subscribeRecentMessages,
  toggleMessageReaction,
} from '../../services/messageService';
import { wsClient } from '../../services/wsClient';
import { getSafeHttpUrl } from '../../utils/urlSafety';
import { Avatar } from '../common/Avatar';

const QUICK_REACTIONS = ['👍', '❤️', '🔥', '😂', '🚀'];

function formatTimestamp(ts: unknown): string {
  if (!ts) return '';
  let d: Date | null = null;
  if (ts instanceof Date) d = ts;
  else if (typeof (ts as { toDate?: () => Date }).toDate === 'function') {
    d = (ts as { toDate: () => Date }).toDate();
  }
  if (!d) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatBytes(bytes?: number): string {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ChatWindow({
  chat,
  onBackMobile,
  onToggleInfo,
  onForwardMessage,
}: {
  chat: Chat;
  onBackMobile: () => void;
  onToggleInfo: () => void;
  onForwardMessage: (msg: Message) => void;
}) {
  const { firebaseUser, publicProfile, privateProfile, directoryUsers, onlineUids, typingByChat } =
    useAuth();
  const { startCall, callingEnabled, callingDisabledReason } = useCall();

  const myUid = firebaseUser?.uid || '';
  const usersMap = useMemo(() => new Map<string, UserPublic>(directoryUsers.map((u) => [u.uid, u])), [
    directoryUsers,
  ]);

  const otherUid = chat.type === 'direct' ? chat.participantIds.find((id) => id !== myUid) || '' : '';
  const otherUser = otherUid ? usersMap.get(otherUid) : undefined;
  const chatTitle = chat.type === 'group' ? chat.title : otherUser?.displayName || 'Direct Message';
  const chatAvatar = chat.type === 'group' ? chat.avatarUrl : otherUser?.avatarUrl || '';
  const otherPresence: PresenceStatus | undefined =
    chat.type === 'direct' && otherUid
      ? onlineUids.has(otherUid)
        ? otherUser?.presenceState && otherUser.presenceState !== 'offline'
          ? otherUser.presenceState
          : 'online'
        : 'offline'
      : undefined;

  const [liveMessages, setLiveMessages] = useState<Message[]>([]);
  const [olderMessages, setOlderMessages] = useState<Message[]>([]);
  const [oldestDoc, setOldestDoc] = useState<QueryDocumentSnapshot | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [loadingInitial, setLoadingInitial] = useState(true);

  const [draftText, setDraftText] = useState('');
  const [sending, setSending] = useState(false);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editingMsg, setEditingMsg] = useState<Message | null>(null);
  const [editValue, setEditValue] = useState('');
  const [reactionTargetId, setReactionTargetId] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const isBlockedPeer = Boolean(otherUid && privateProfile?.blockedUserIds?.includes(otherUid));

  const [uploadState, setUploadState] = useState<{
    fileName: string;
    progress: number;
    paused: boolean;
    error: string | null;
    handle: ActiveUploadHandle | null;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const bottomAnchorRef = useRef<HTMLDivElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!lightboxUrl) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxUrl(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxUrl]);

  // Subscribe to real-time recent messages + WS chat room
  useEffect(() => {
    setLoadingInitial(true);
    setOlderMessages([]);
    setOldestDoc(null);
    setHasMore(false);
    setReplyTo(null);
    setEditingMsg(null);
    setActionError(null);

    wsClient.send({ type: 'chat:subscribe', chatId: chat.id });

    const unsub = subscribeRecentMessages(chat.id, (msgs, cursor, more) => {
      setLiveMessages(msgs);
      setOldestDoc(cursor);
      setHasMore(more);
      setLoadingInitial(false);
    });

    if (myUid) {
      void markChatAsRead(chat.id, myUid);
    }

    return () => {
      wsClient.send({ type: 'chat:unsubscribe', chatId: chat.id });
      wsClient.sendTyping(chat.id, false);
      unsub();
    };
  }, [chat.id, myUid]);

  // Combined deduplicated messages
  const messages = useMemo(() => {
    const map = new Map<string, Message>();
    for (const m of olderMessages) map.set(m.id, m);
    for (const m of liveMessages) map.set(m.id, m);
    return Array.from(map.values());
  }, [olderMessages, liveMessages]);

  // Mark incoming messages delivered & read
  useEffect(() => {
    if (!myUid || liveMessages.length === 0) return;
    const sendRead = privateProfile?.readReceiptsEnabled ?? true;
    void markMessagesDeliveredAndRead(chat.id, liveMessages, myUid, sendRead);
    void markChatAsRead(chat.id, myUid);
  }, [chat.id, liveMessages, myUid, privateProfile?.readReceiptsEnabled]);

  // Scroll to bottom on new live messages
  useEffect(() => {
    if (!searchQuery) {
      bottomAnchorRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [liveMessages.length, searchQuery]);

  const activeTypers = useMemo(() => {
    const map = typingByChat[chat.id] || {};
    return Object.entries(map)
      .filter(([uid]) => uid !== myUid)
      .map(([, name]) => name);
  }, [chat.id, myUid, typingByChat]);

  const displayedMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter(
      (m) =>
        m.text.toLowerCase().includes(q) ||
        (m.mediaFileName || '').toLowerCase().includes(q) ||
        m.senderName.toLowerCase().includes(q)
    );
  }, [messages, searchQuery]);

  const handleLoadOlder = async () => {
    if (!oldestDoc || loadingOlder) return;
    setLoadingOlder(true);
    setActionError(null);
    try {
      const res = await loadOlderMessages(chat.id, oldestDoc);
      setOlderMessages((prev) => [...res.messages, ...prev]);
      setOldestDoc(res.oldestDoc);
      setHasMore(res.hasMore);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to load older messages.');
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleDraftChange = (val: string) => {
    setDraftText(val);
    if (privateProfile?.typingIndicatorsEnabled === false) return;
    wsClient.sendTyping(chat.id, val.trim().length > 0);
    if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    typingTimerRef.current = window.setTimeout(() => {
      wsClient.sendTyping(chat.id, false);
    }, 2500);
  };

  const handleSendText = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!firebaseUser || !draftText.trim() || sending || isBlockedPeer) return;
    const textToSend = draftText;
    setDraftText('');
    setSending(true);
    setActionError(null);
    wsClient.sendTyping(chat.id, false);

    try {
      await sendMessage({
        chat,
        senderId: firebaseUser.uid,
        senderName: publicProfile?.displayName || firebaseUser.displayName || 'Member',
        senderAvatar: publicProfile?.avatarUrl || firebaseUser.photoURL || '',
        type: 'text',
        text: textToSend,
        replyTo: replyTo
          ? {
              messageId: replyTo.id,
              senderName: replyTo.senderName,
              preview: replyTo.text || replyTo.mediaFileName || 'Attachment',
            }
          : undefined,
      });
      setReplyTo(null);
    } catch (err) {
      setDraftText(textToSend);
      setActionError(err instanceof Error ? err.message : 'Message failed to send. Please try again.');
    } finally {
      setSending(false);
    }
  };

  const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !firebaseUser) return;

    try {
      const handle = uploadChatMedia(chat.id, firebaseUser.uid, file, (pct) => {
        setUploadState((prev) => (prev ? { ...prev, progress: pct } : prev));
      });
      setUploadState({
        fileName: file.name,
        progress: 0,
        paused: false,
        error: null,
        handle,
      });

      const uploaded = await handle.promise;
      await sendMessage({
        chat,
        senderId: firebaseUser.uid,
        senderName: publicProfile?.displayName || firebaseUser.displayName || 'Member',
        senderAvatar: publicProfile?.avatarUrl || firebaseUser.photoURL || '',
        type: uploaded.messageType,
        text: draftText.trim(),
        media: uploaded,
        replyTo: replyTo
          ? {
              messageId: replyTo.id,
              senderName: replyTo.senderName,
              preview: replyTo.text || replyTo.mediaFileName || 'Attachment',
            }
          : undefined,
      });
      setDraftText('');
      setReplyTo(null);
      setUploadState(null);
    } catch (err) {
      setUploadState((prev) =>
        prev
          ? {
              ...prev,
              error: err instanceof Error ? err.message : 'Upload failed.',
            }
          : {
              fileName: file.name,
              progress: 0,
              paused: false,
              error: err instanceof Error ? err.message : 'Upload invalid.',
              handle: null,
            }
      );
    }
  };

  const handleSaveEdit = async (msg: Message) => {
    if (!editValue.trim()) return;
    setActionError(null);
    try {
      await editMessageText(chat.id, msg.id, editValue);
      setEditingMsg(null);
      setEditValue('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to save message edit.');
    }
  };

  const handleDeleteMessage = async (messageId: string) => {
    setActionError(null);
    try {
      await softDeleteMessage(chat.id, messageId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to delete message.');
    }
  };

  const handleToggleReaction = async (msg: Message, emoji: string) => {
    setActionError(null);
    try {
      await toggleMessageReaction(chat.id, msg, myUid, emoji);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update reaction.');
    }
  };

  return (
    <section className="flex-1 h-full flex flex-col bg-[#09090E] min-w-0">
      {/* Header */}
      <header className="h-16 px-4 border-b border-white/[0.08] bg-[#0E0E15]/90 backdrop-blur-md flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBackMobile}
            aria-label="Back to conversations"
            className="md:hidden min-w-[40px] min-h-[40px] rounded-xl text-[#9898AA] hover:text-white hover:bg-white/[0.06] inline-flex items-center justify-center"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={onToggleInfo}
            className="flex items-center gap-3 min-w-0 text-left group"
          >
            <Avatar
              name={chatTitle}
              src={chatAvatar}
              size="md"
              presence={otherPresence}
              isGroup={chat.type === 'group'}
            />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-white truncate group-hover:text-violet-300 transition-colors">
                {chatTitle}
              </div>
              <div className="text-xs text-[#9898AA] truncate">
                {activeTypers.length > 0
                  ? `${activeTypers.join(', ')} typing...`
                  : chat.type === 'group'
                    ? `${chat.participantIds.length} members`
                    : otherPresence === 'online'
                      ? 'Online'
                      : otherPresence === 'away'
                        ? 'Away'
                        : otherPresence === 'busy'
                          ? 'Busy'
                          : 'Offline'}
              </div>
            </div>
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            title="Search in conversation"
            onClick={() => setSearchOpen((v) => !v)}
            className={`min-w-[40px] min-h-[40px] rounded-xl inline-flex items-center justify-center transition-colors ${
              searchOpen
                ? 'bg-violet-600/20 text-violet-300'
                : 'text-[#9898AA] hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <Search className="w-4 h-4" />
          </button>

          {chat.type === 'direct' && otherUid && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={!callingEnabled}
                title={callingEnabled ? 'Voice call' : callingDisabledReason}
                aria-label={callingEnabled ? 'Voice call' : `Voice call unavailable: ${callingDisabledReason}`}
                onClick={() => void startCall(chat.id, otherUid, 'audio')}
                className={`min-w-[40px] min-h-[40px] rounded-xl inline-flex items-center justify-center transition-colors ${
                  callingEnabled
                    ? 'text-[#9898AA] hover:text-white hover:bg-white/[0.06]'
                    : 'text-[#68687B] opacity-50 cursor-not-allowed'
                }`}
              >
                <Phone className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={!callingEnabled}
                title={callingEnabled ? 'Video call' : callingDisabledReason}
                aria-label={callingEnabled ? 'Video call' : `Video call unavailable: ${callingDisabledReason}`}
                onClick={() => void startCall(chat.id, otherUid, 'video')}
                className={`min-w-[40px] min-h-[40px] rounded-xl inline-flex items-center justify-center transition-colors ${
                  callingEnabled
                    ? 'text-[#9898AA] hover:text-white hover:bg-white/[0.06]'
                    : 'text-[#68687B] opacity-50 cursor-not-allowed'
                }`}
              >
                <Video className="w-4 h-4" />
              </button>
              {!callingEnabled && (
                <span className="hidden lg:inline text-[11px] text-[#68687B] pl-1 whitespace-nowrap">
                  Calls disabled (LiveKit unconfigured)
                </span>
              )}
            </div>
          )}

          <button
            type="button"
            title="Conversation details"
            onClick={onToggleInfo}
            className="min-w-[40px] min-h-[40px] rounded-xl text-[#9898AA] hover:text-white hover:bg-white/[0.06] inline-flex items-center justify-center transition-colors"
          >
            <Info className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Collapsible Message Search */}
      {searchOpen && (
        <div className="px-4 py-2.5 bg-[#0E0E15] border-b border-white/[0.08] flex items-center gap-2">
          <Search className="w-4 h-4 text-[#68687B]" />
          <input
            type="search"
            autoFocus
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter messages in this thread..."
            className="flex-1 bg-transparent text-sm text-[#F4F4F7] placeholder:text-[#68687B] focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="text-xs text-[#9898AA] hover:text-white"
            >
              Clear
            </button>
          )}
        </div>
      )}

      {/* Messages Timeline */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-3">
        {hasMore && !searchQuery && (
          <div className="flex justify-center pb-2">
            <button
              type="button"
              disabled={loadingOlder}
              onClick={() => void handleLoadOlder()}
              className="px-3.5 py-1.5 rounded-xl bg-[#14141F] hover:bg-[#1A1A28] border border-white/[0.08] text-xs text-[#B8B8C8] inline-flex items-center gap-2"
            >
              {loadingOlder && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Load older messages
            </button>
          </div>
        )}

        {loadingInitial ? (
          <div className="flex items-center justify-center h-40 text-sm text-[#9898AA] gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-violet-400" />
            Loading conversation...
          </div>
        ) : displayedMessages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-64 text-center space-y-2">
            <p className="text-sm font-medium text-[#D4D4E0]">
              {searchQuery ? 'No matching messages' : `Say hello in ${chatTitle}`}
            </p>
            <p className="text-xs text-[#68687B] max-w-xs">
              {searchQuery
                ? 'Try a different keyword or clear the filter.'
                : 'Messages, files, and calls stay synced in real time across devices.'}
            </p>
          </div>
        ) : (
          displayedMessages.map((msg) => {
            if (msg.type === 'system') {
              return (
                <div key={msg.id} className="flex justify-center py-1">
                  <span className="text-xs text-[#68687B] px-3 py-1">{msg.text}</span>
                </div>
              );
            }

            const isOwn = msg.senderId === myUid;
            const otherParticipantsCount = Math.max(0, chat.participantIds.length - 1);
            const isReadByPeer =
              otherParticipantsCount > 0 &&
              msg.readBy.some((uid) => uid !== msg.senderId);
            const isDeliveredToPeer =
              otherParticipantsCount > 0 &&
              msg.deliveredTo.some((uid) => uid !== msg.senderId);

            return (
              <div
                key={msg.id}
                className={`group flex items-end gap-2.5 ${isOwn ? 'justify-end' : 'justify-start'}`}
              >
                {!isOwn && (
                  <Avatar name={msg.senderName} src={msg.senderAvatar} size="sm" />
                )}

                <div className={`max-w-[82%] sm:max-w-[68%] space-y-1 ${isOwn ? 'items-end' : 'items-start'} flex flex-col`}>
                  {chat.type === 'group' && !isOwn && (
                    <span className="text-[11px] font-medium text-[#9898AA] px-1">
                      {msg.senderName}
                    </span>
                  )}

                  <div
                    className={`relative rounded-2xl px-3.5 py-2.5 border text-sm leading-relaxed ${
                      isOwn
                        ? 'bg-[#1D1633] border-violet-500/30 text-[#F4F4F7]'
                        : 'bg-[#14141F] border-white/[0.08] text-[#F4F4F7]'
                    }`}
                  >
                    {msg.forwardedFromName && (
                      <div className="text-[11px] text-[#9898AA] mb-1 inline-flex items-center gap-1">
                        <Forward className="w-3 h-3" />
                        Forwarded from {msg.forwardedFromName}
                      </div>
                    )}

                    {msg.replyToMessageId && (
                      <div className="mb-2 px-2.5 py-1.5 rounded-xl bg-black/25 border border-white/[0.08] text-xs">
                        <div className="font-medium text-violet-300">{msg.replyToSenderName}</div>
                        <div className="text-[#9898AA] truncate">{msg.replyToPreview}</div>
                      </div>
                    )}

                    {msg.deleted ? (
                      <p className="italic text-xs text-[#68687B]">This message was deleted</p>
                    ) : editingMsg?.id === msg.id ? (
                      <div className="space-y-2 min-w-[220px]">
                        <input
                          type="text"
                          value={editValue}
                          onChange={(e) => setEditValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void handleSaveEdit(msg);
                            if (e.key === 'Escape') setEditingMsg(null);
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-[#09090E] border border-white/15 text-sm text-white focus:outline-none"
                        />
                        <div className="flex items-center justify-end gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() => setEditingMsg(null)}
                            className="text-[#9898AA] hover:text-white"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleSaveEdit(msg)}
                            className="text-violet-300 hover:text-violet-200 font-medium"
                          >
                            Save
                          </button>
                        </div>
                      </div>
                    ) : (
                      (() => {
                        const safeMediaUrl = getSafeHttpUrl(msg.mediaUrl);
                        return (
                          <div className="space-y-2">
                            {safeMediaUrl && msg.type === 'image' && (
                              <button
                                type="button"
                                onClick={() => setLightboxUrl(safeMediaUrl)}
                                className="block rounded-xl overflow-hidden border border-white/10"
                              >
                                <img
                                  src={safeMediaUrl}
                                  alt={msg.mediaFileName || 'Shared image'}
                                  referrerPolicy="no-referrer"
                                  className="max-h-72 w-auto object-cover"
                                />
                              </button>
                            )}

                            {safeMediaUrl && msg.type === 'video' && (
                              <video
                                src={safeMediaUrl}
                                controls
                                className="max-h-72 rounded-xl border border-white/10"
                              />
                            )}

                            {safeMediaUrl && msg.type === 'audio' && (
                              <audio src={safeMediaUrl} controls className="max-w-full" />
                            )}

                            {safeMediaUrl && msg.type === 'document' && (
                              <a
                                href={safeMediaUrl}
                                target="_blank"
                                rel="noreferrer noopener"
                                download={msg.mediaFileName}
                                className="flex items-center gap-3 p-2.5 rounded-xl bg-black/25 border border-white/10 hover:border-violet-500/40 transition-colors"
                              >
                                <FileText className="w-5 h-5 text-violet-300 shrink-0" />
                                <div className="min-w-0 flex-1">
                                  <div className="text-xs font-medium text-white truncate">
                                    {msg.mediaFileName || 'Document'}
                                  </div>
                                  <div className="text-[11px] font-mono tabular-nums text-[#9898AA]">
                                    {formatBytes(msg.mediaSizeBytes)}
                                  </div>
                                </div>
                                <Download className="w-4 h-4 text-[#9898AA] shrink-0" />
                              </a>
                            )}

                            {msg.text && <p className="whitespace-pre-wrap break-words">{msg.text}</p>}
                          </div>
                        );
                      })()
                    )}

                    {/* Meta row */}
                    <div className="mt-1 flex items-center justify-end gap-1.5 text-[10px] font-mono tabular-nums text-[#8A8A9D]">
                      {msg.edited && !msg.deleted && <span>edited</span>}
                      <span>{formatTimestamp(msg.createdAt)}</span>
                      {isOwn && !msg.deleted && (
                        <span className="inline-flex items-center" title={isReadByPeer ? 'Read' : isDeliveredToPeer ? 'Delivered' : 'Sent'}>
                          {isReadByPeer ? (
                            <CheckCheck className="w-3.5 h-3.5 text-violet-400" />
                          ) : isDeliveredToPeer ? (
                            <CheckCheck className="w-3.5 h-3.5 text-[#8A8A9D]" />
                          ) : (
                            <Check className="w-3.5 h-3.5 text-[#8A8A9D]" />
                          )}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Reactions row */}
                  {Object.keys(msg.reactions || {}).length > 0 && (
                    <div className="flex flex-wrap items-center gap-1 px-1">
                      {Object.entries(msg.reactions).map(([emoji, uids]) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => void handleToggleReaction(msg, emoji)}
                          className={`px-2 py-0.5 rounded-lg text-xs border transition-colors ${
                            uids.includes(myUid)
                              ? 'bg-violet-600/20 border-violet-500/40 text-white'
                              : 'bg-[#14141F] border-white/[0.08] text-[#B8B8C8]'
                          }`}
                        >
                          {emoji} <span className="font-mono tabular-nums text-[11px]">{uids.length}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Message actions toolbar */}
                  {!msg.deleted && (
                    <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex items-center gap-1 px-1">
                      <button
                        type="button"
                        title="React"
                        onClick={() =>
                          setReactionTargetId((prev) => (prev === msg.id ? null : msg.id))
                        }
                        className="p-1 rounded-md text-[#9898AA] hover:text-white hover:bg-white/10"
                      >
                        <SmilePlus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Reply"
                        onClick={() => setReplyTo(msg)}
                        className="p-1 rounded-md text-[#9898AA] hover:text-white hover:bg-white/10"
                      >
                        <Reply className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Forward"
                        onClick={() => onForwardMessage(msg)}
                        className="p-1 rounded-md text-[#9898AA] hover:text-white hover:bg-white/10"
                      >
                        <Forward className="w-3.5 h-3.5" />
                      </button>
                      {isOwn && msg.type === 'text' && (
                        <button
                          type="button"
                          title="Edit"
                          onClick={() => {
                            setEditingMsg(msg);
                            setEditValue(msg.text);
                          }}
                          className="p-1 rounded-md text-[#9898AA] hover:text-white hover:bg-white/10"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {isOwn && (
                        <button
                          type="button"
                          title="Delete"
                          onClick={() => void handleDeleteMessage(msg.id)}
                          className="p-1 rounded-md text-[#9898AA] hover:text-rose-300 hover:bg-white/10"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}

                  {reactionTargetId === msg.id && (
                    <div className="flex items-center gap-1 p-1.5 rounded-xl bg-[#14141F] border border-white/10 shadow-xl">
                      {QUICK_REACTIONS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => {
                            void handleToggleReaction(msg, emoji);
                            setReactionTargetId(null);
                          }}
                          className="w-7 h-7 rounded-lg hover:bg-white/10 flex items-center justify-center text-sm"
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomAnchorRef} />
      </div>

      {/* Composer */}
      <div className="px-4 sm:px-6 pb-20 md:pb-4 pt-2 border-t border-white/[0.08] bg-[#0E0E15]/60 space-y-2 shrink-0">
        {actionError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200"
          >
            <span>{actionError}</span>
            <button
              type="button"
              aria-label="Dismiss error"
              onClick={() => setActionError(null)}
              className="p-0.5 text-rose-200 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {replyTo && (
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#14141F] border border-white/[0.08] text-xs">
            <div className="min-w-0">
              <span className="text-violet-300 font-medium">Replying to {replyTo.senderName}</span>
              <p className="text-[#9898AA] truncate">
                {replyTo.text || replyTo.mediaFileName || 'Attachment'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setReplyTo(null)}
              className="p-1 text-[#9898AA] hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {uploadState && (
          <div className="px-3 py-2 rounded-xl bg-[#14141F] border border-white/[0.08] space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="truncate text-[#F4F4F7]">{uploadState.fileName}</span>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-mono tabular-nums text-violet-300">
                  {uploadState.progress}%
                </span>
                {uploadState.handle && !uploadState.error && (
                  <button
                    type="button"
                    onClick={() => {
                      if (uploadState.paused) uploadState.handle?.task.resume();
                      else uploadState.handle?.task.pause();
                      setUploadState((prev) => (prev ? { ...prev, paused: !prev.paused } : null));
                    }}
                    className="text-[#9898AA] hover:text-white"
                    title={uploadState.paused ? 'Resume upload' : 'Pause upload'}
                  >
                    {uploadState.paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    uploadState.handle?.task.cancel();
                    setUploadState(null);
                  }}
                  className="text-[#9898AA] hover:text-rose-300"
                  title="Cancel upload"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-violet-500 transition-all"
                style={{ width: `${uploadState.progress}%` }}
              />
            </div>
            {uploadState.error && <p className="text-xs text-rose-300">{uploadState.error}</p>}
          </div>
        )}

        {isBlockedPeer ? (
          <div className="px-3.5 py-2.5 rounded-xl bg-[#14141F] border border-white/[0.08] text-xs text-[#9898AA]">
            You blocked this contact. Unblock them in conversation details or Settings to send messages.
          </div>
        ) : (
          <form onSubmit={handleSendText} className="flex items-end gap-2">
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              accept="image/*,video/*,audio/*,.pdf,.txt,.zip,.docx,.xlsx"
              onChange={(e) => void handleFilePicked(e)}
            />
            <button
              type="button"
              title="Attach media or document (up to 25 MB)"
              onClick={() => fileInputRef.current?.click()}
              className="min-w-[44px] min-h-[44px] rounded-xl bg-[#14141F] hover:bg-[#1A1A28] border border-white/[0.08] text-[#9898AA] hover:text-white inline-flex items-center justify-center shrink-0 transition-colors"
            >
              <Paperclip className="w-4 h-4" />
            </button>

            <textarea
              rows={1}
              maxLength={4000}
              value={draftText}
              onChange={(e) => handleDraftChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSendText();
                }
              }}
              placeholder={`Message ${chatTitle}...`}
              className="flex-1 min-h-[44px] max-h-32 px-4 py-2.5 rounded-xl bg-[#14141F] border border-white/[0.08] text-sm text-[#F4F4F7] placeholder:text-[#68687B] resize-none focus:outline-none focus:ring-1 focus:ring-violet-500/70"
            />

            <button
              type="submit"
              disabled={sending || !draftText.trim()}
              aria-label="Send message"
              className="min-w-[44px] min-h-[44px] px-4 rounded-xl bg-violet-600 hover:bg-violet-500 text-white inline-flex items-center justify-center shrink-0 transition-colors disabled:opacity-40"
            >
              {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            </button>
          </form>
        )}
      </div>

      {/* Image Lightbox */}
      {lightboxUrl && getSafeHttpUrl(lightboxUrl) && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            aria-label="Close image preview"
            onClick={() => setLightboxUrl(null)}
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white inline-flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={getSafeHttpUrl(lightboxUrl)}
            alt="Media preview"
            referrerPolicy="no-referrer"
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-full rounded-xl object-contain"
          />
        </div>
      )}
    </section>
  );
}
