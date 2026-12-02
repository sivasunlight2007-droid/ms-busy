import React, { useMemo, useState } from 'react';
import { Bell, Check, CheckCheck, Loader2, Search, Trash2, Users, X } from 'lucide-react';
import type { Chat, Message, NotificationItem, UserPublic } from '../../../shared/types';
import { useAuth } from '../../context/AuthContext';
import { createGroupChat, startOrOpenDirectChat } from '../../services/chatService';
import { sendMessage } from '../../services/messageService';
import { deleteNotification, markNotificationRead } from '../../services/notificationService';
import { Avatar } from '../common/Avatar';

export function NewDirectModal({
  open,
  onClose,
  onChatOpened,
}: {
  open: boolean;
  onClose: () => void;
  onChatOpened: (chatId: string) => void;
}) {
  const { firebaseUser, directoryUsers, onlineUids } = useAuth();
  const [queryText, setQueryText] = useState('');
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const candidates = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    return directoryUsers.filter((u) => {
      if (u.uid === firebaseUser?.uid) return false;
      if (!q) return true;
      return u.displayName.toLowerCase().includes(q) || u.handle.toLowerCase().includes(q);
    });
  }, [directoryUsers, firebaseUser?.uid, queryText]);

  if (!open) return null;

  const handleSelectUser = async (target: UserPublic) => {
    if (!firebaseUser) return;
    setBusyUid(target.uid);
    setError(null);
    try {
      const chatId = await startOrOpenDirectChat(firebaseUser.uid, target.uid);
      onChatOpened(chatId);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start conversation.');
    } finally {
      setBusyUid(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#14141F] border border-white/10 rounded-2xl overflow-hidden shadow-2xl">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <h2 className="text-base font-semibold font-display">New direct message</h2>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg text-[#9898AA] hover:text-white hover:bg-white/10 inline-flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-[#68687B] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder="Search people by name or @handle..."
              className="w-full min-h-[42px] pl-9 pr-3 py-2 rounded-xl bg-[#0E0E15] border border-white/10 text-sm text-[#F4F4F7] placeholder:text-[#68687B] focus:outline-none focus:ring-1 focus:ring-violet-500"
            />
          </div>

          {error && <p className="text-xs text-rose-300">{error}</p>}

          <div className="max-h-72 overflow-y-auto space-y-1">
            {candidates.length === 0 ? (
              <p className="text-sm text-[#9898AA] text-center py-8">
                No discoverable users found yet. Sign in from a second account or browser to message directly.
              </p>
            ) : (
              candidates.map((u) => (
                <button
                  key={u.uid}
                  type="button"
                  disabled={busyUid === u.uid}
                  onClick={() => void handleSelectUser(u)}
                  className="w-full flex items-center gap-3 p-2.5 rounded-xl hover:bg-white/[0.05] text-left transition-colors"
                >
                  <Avatar
                    name={u.displayName}
                    src={u.avatarUrl}
                    size="md"
                    presence={onlineUids.has(u.uid) ? 'online' : 'offline'}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-[#F4F4F7] truncate">{u.displayName}</div>
                    <div className="text-xs text-[#9898AA] truncate">@{u.handle}</div>
                  </div>
                  {busyUid === u.uid && <Loader2 className="w-4 h-4 animate-spin text-violet-400" />}
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function NewGroupModal({
  open,
  onClose,
  onGroupCreated,
}: {
  open: boolean;
  onClose: () => void;
  onGroupCreated: (chatId: string) => void;
}) {
  const { firebaseUser, publicProfile, directoryUsers } = useAuth();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [selectedUids, setSelectedUids] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const others = directoryUsers.filter((u) => u.uid !== firebaseUser?.uid);

  const toggleMember = (uid: string) => {
    setSelectedUids((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !title.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const chatId = await createGroupChat({
        creatorUid: firebaseUser.uid,
        creatorName: publicProfile?.displayName || firebaseUser.displayName || 'Owner',
        title,
        description,
        memberUids: selectedUids,
      });
      setTitle('');
      setDescription('');
      setSelectedUids([]);
      onGroupCreated(chatId);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create group.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#14141F] border border-white/10 rounded-2xl overflow-hidden shadow-2xl">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-violet-400" />
            <h2 className="text-base font-semibold font-display">Create group conversation</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg text-[#9898AA] hover:text-white hover:bg-white/10 inline-flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && <p className="text-xs text-rose-300">{error}</p>}

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#B8B8C8]">Group name</label>
            <input
              type="text"
              required
              maxLength={80}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Product Engineering"
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#0E0E15] border border-white/10 text-sm text-[#F4F4F7] focus:outline-none focus:ring-1 focus:ring-violet-500"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#B8B8C8]">Description (optional)</label>
            <input
              type="text"
              maxLength={300}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Release coordination and architecture notes"
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#0E0E15] border border-white/10 text-sm text-[#F4F4F7] focus:outline-none focus:ring-1 focus:ring-violet-500"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-[#9898AA]">
              <span>Add members</span>
              <span className="font-mono tabular-nums">{selectedUids.length} selected</span>
            </div>
            <div className="max-h-48 overflow-y-auto space-y-1 border border-white/[0.06] rounded-xl p-2 bg-[#0E0E15]">
              {others.length === 0 ? (
                <p className="text-xs text-[#68687B] text-center py-4">
                  You can add more members anytime from Group Info.
                </p>
              ) : (
                others.map((u) => {
                  const picked = selectedUids.includes(u.uid);
                  return (
                    <button
                      key={u.uid}
                      type="button"
                      onClick={() => toggleMember(u.uid)}
                      className={`w-full flex items-center gap-2.5 p-2 rounded-lg text-left transition-colors ${
                        picked ? 'bg-violet-600/20 text-white' : 'hover:bg-white/[0.04] text-[#D4D4E0]'
                      }`}
                    >
                      <Avatar name={u.displayName} src={u.avatarUrl} size="sm" />
                      <span className="flex-1 text-sm truncate">{u.displayName}</span>
                      {picked && <Check className="w-4 h-4 text-violet-400" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-sm text-[#9898AA] hover:text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !title.trim()}
              className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-medium inline-flex items-center gap-2 disabled:opacity-50"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              Create group
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function ForwardMessageModal({
  message,
  chats,
  onClose,
  onForwarded,
}: {
  message: Message | null;
  chats: Chat[];
  onClose: () => void;
  onForwarded: (targetChatId: string) => void;
}) {
  const { firebaseUser, publicProfile, directoryUsers } = useAuth();
  const [sendingTo, setSendingTo] = useState<string | null>(null);

  if (!message || !firebaseUser) return null;

  const usersMap = new Map(directoryUsers.map((u) => [u.uid, u]));

  const handleForward = async (targetChat: Chat) => {
    setSendingTo(targetChat.id);
    try {
      await sendMessage({
        chat: targetChat,
        senderId: firebaseUser.uid,
        senderName: publicProfile?.displayName || firebaseUser.displayName || 'Member',
        senderAvatar: publicProfile?.avatarUrl || firebaseUser.photoURL || '',
        type: message.type === 'system' ? 'text' : message.type,
        text: message.text,
        media: message.mediaUrl
          ? {
              url: message.mediaUrl,
              storagePath: message.mediaStoragePath || '',
              fileName: message.mediaFileName || 'Attachment',
              mimeType: message.mediaMimeType || 'application/octet-stream',
              sizeBytes: message.mediaSizeBytes || 0,
            }
          : undefined,
        forwardedFromName: message.senderName,
      });
      onForwarded(targetChat.id);
      onClose();
    } finally {
      setSendingTo(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#14141F] border border-white/10 rounded-2xl overflow-hidden shadow-2xl">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <h2 className="text-base font-semibold font-display">Forward message</h2>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg text-[#9898AA] hover:text-white hover:bg-white/10 inline-flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <div className="p-3 rounded-xl bg-[#0E0E15] border border-white/[0.06] text-xs text-[#B8B8C8] line-clamp-3">
            {message.text || message.mediaFileName || 'Media attachment'}
          </div>

          <div className="max-h-64 overflow-y-auto space-y-1">
            {chats.map((chat) => {
              const otherUid = chat.participantIds.find((id) => id !== firebaseUser.uid);
              const label =
                chat.type === 'group'
                  ? chat.title
                  : (otherUid ? usersMap.get(otherUid)?.displayName : '') || 'Direct Message';

              return (
                <button
                  key={chat.id}
                  type="button"
                  disabled={sendingTo === chat.id}
                  onClick={() => void handleForward(chat)}
                  className="w-full flex items-center justify-between gap-3 p-2.5 rounded-xl hover:bg-white/[0.05] text-left transition-colors"
                >
                  <span className="text-sm text-[#F4F4F7] truncate">{label}</span>
                  {sendingTo === chat.id ? (
                    <Loader2 className="w-4 h-4 animate-spin text-violet-400" />
                  ) : (
                    <span className="text-xs text-violet-400">Send</span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

export function NotificationsModal({
  open,
  notifications,
  onClose,
  onOpenChat,
}: {
  open: boolean;
  notifications: NotificationItem[];
  onClose: () => void;
  onOpenChat: (chatId: string) => void;
}) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#14141F] border border-white/10 rounded-2xl overflow-hidden shadow-2xl">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-violet-400" />
            <h2 className="text-base font-semibold font-display">Notifications</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg text-[#9898AA] hover:text-white hover:bg-white/10 inline-flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 max-h-96 overflow-y-auto space-y-2">
          {notifications.length === 0 ? (
            <p className="text-sm text-[#9898AA] text-center py-8">You are all caught up.</p>
          ) : (
            notifications.map((n) => (
              <div
                key={n.id}
                className={`p-3 rounded-xl border transition-colors ${
                  n.read
                    ? 'bg-[#0E0E15] border-white/[0.06]'
                    : 'bg-violet-600/10 border-violet-500/25'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (!n.read) void markNotificationRead(n.id);
                      if (n.chatId) {
                        onOpenChat(n.chatId);
                        onClose();
                      }
                    }}
                    className="text-left flex-1 min-w-0"
                  >
                    <div className="text-sm font-medium text-[#F4F4F7] truncate">{n.title}</div>
                    {n.body && <p className="text-xs text-[#9898AA] mt-0.5 line-clamp-2">{n.body}</p>}
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    {!n.read && (
                      <button
                        type="button"
                        title="Mark read"
                        onClick={() => void markNotificationRead(n.id)}
                        className="p-1.5 rounded-lg text-violet-300 hover:bg-white/10"
                      >
                        <CheckCheck className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      title="Delete notification"
                      onClick={() => void deleteNotification(n.id)}
                      className="p-1.5 rounded-lg text-[#9898AA] hover:text-rose-300 hover:bg-white/10"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
