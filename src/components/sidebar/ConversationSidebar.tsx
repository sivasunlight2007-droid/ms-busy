import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Archive,
  Bell,
  MessageSquarePlus,
  Search,
  Settings,
  Users,
  VolumeX,
} from 'lucide-react';
import type { Chat, ChatMemberState, PresenceStatus, UserPublic } from '../../../shared/types';
import { useAuth } from '../../context/AuthContext';
import { subscribeMyMemberState, toggleChatArchive } from '../../services/chatService';
import { Avatar } from '../common/Avatar';

export type SidebarFilter = 'all' | 'groups' | 'archived';

interface ConversationSidebarProps {
  chats: Chat[];
  loadingChats: boolean;
  selectedChatId: string | null;
  unreadNotificationsCount: number;
  onSelectChat: (chatId: string) => void;
  onOpenNewDirect: () => void;
  onOpenNewGroup: () => void;
  onOpenNotifications: () => void;
}

function formatShortTime(ts: unknown): string {
  if (!ts) return '';
  let date: Date | null = null;
  if (ts instanceof Date) {
    date = ts;
  } else if (typeof (ts as { toDate?: () => Date }).toDate === 'function') {
    date = (ts as { toDate: () => Date }).toDate();
  }
  if (!date) return '';
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function ConversationRow({
  chat,
  myUid,
  selected,
  usersMap,
  onlineUids,
  onSelect,
}: {
  chat: Chat;
  myUid: string;
  selected: boolean;
  usersMap: Map<string, UserPublic>;
  onlineUids: Set<string>;
  onSelect: () => void;
}) {
  const [memberState, setMemberState] = useState<ChatMemberState | null>(null);

  useEffect(() => {
    const unsub = subscribeMyMemberState(chat.id, myUid, setMemberState);
    return () => unsub();
  }, [chat.id, myUid]);

  const otherUid =
    chat.type === 'direct' ? chat.participantIds.find((id) => id !== myUid) || myUid : null;
  const otherUser = otherUid ? usersMap.get(otherUid) : undefined;

  const title = chat.type === 'group' ? chat.title : otherUser?.displayName || 'Direct Message';
  const avatarUrl = chat.type === 'group' ? chat.avatarUrl : otherUser?.avatarUrl || '';
  const presence: PresenceStatus | undefined =
    chat.type === 'direct' && otherUid
      ? onlineUids.has(otherUid)
        ? otherUser?.presenceState && otherUser.presenceState !== 'offline'
          ? otherUser.presenceState
          : 'online'
        : 'offline'
      : undefined;

  const unread = memberState?.unreadCount || 0;
  const isArchived = chat.archivedBy.includes(myUid);

  return (
    <div
      className={`group relative flex items-center gap-3 px-3 py-2.5 rounded-xl transition-colors cursor-pointer ${
        selected
          ? 'bg-violet-600/15 border border-violet-500/30'
          : 'hover:bg-white/[0.04] border border-transparent'
      }`}
      onClick={onSelect}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
    >
      <Avatar name={title} src={avatarUrl} size="md" presence={presence} isGroup={chat.type === 'group'} />

      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-medium text-[#F4F4F7] truncate">{title}</span>
          <span className="text-[11px] font-mono tabular-nums text-[#68687B] shrink-0">
            {formatShortTime(chat.lastMessageAt)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 mt-0.5">
          <p className="text-xs text-[#9898AA] truncate">
            {chat.lastMessageText || (chat.type === 'group' ? `${chat.participantIds.length} members` : 'Start the conversation')}
          </p>

          <div className="flex items-center gap-1.5 shrink-0">
            {memberState?.muted && <VolumeX className="w-3.5 h-3.5 text-[#68687B]" />}
            {unread > 0 && (
              <span className="min-w-[20px] h-5 px-1.5 rounded-md bg-violet-600 text-white text-[11px] font-mono tabular-nums font-medium inline-flex items-center justify-center">
                {unread > 99 ? '99+' : unread}
              </span>
            )}
            <button
              type="button"
              title={isArchived ? 'Unarchive' : 'Archive'}
              onClick={(e) => {
                e.stopPropagation();
                void toggleChatArchive(chat.id, myUid, !isArchived);
              }}
              className="opacity-0 group-hover:opacity-100 p-1 rounded-md text-[#9898AA] hover:text-white hover:bg-white/10 transition-opacity"
            >
              <Archive className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ConversationSidebar({
  chats,
  loadingChats,
  selectedChatId,
  unreadNotificationsCount,
  onSelectChat,
  onOpenNewDirect,
  onOpenNewGroup,
  onOpenNotifications,
}: ConversationSidebarProps) {
  const { firebaseUser, publicProfile, directoryUsers, onlineUids, changePresence } = useAuth();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<SidebarFilter>('all');

  const usersMap = useMemo(() => {
    const map = new Map<string, UserPublic>();
    for (const u of directoryUsers) map.set(u.uid, u);
    return map;
  }, [directoryUsers]);

  const myUid = firebaseUser?.uid || '';

  const filteredChats = useMemo(() => {
    const q = search.trim().toLowerCase();
    return chats.filter((chat) => {
      const isArchived = chat.archivedBy.includes(myUid);
      if (filter === 'archived') {
        if (!isArchived) return false;
      } else {
        if (isArchived) return false;
        if (filter === 'groups' && chat.type !== 'group') return false;
      }

      if (!q) return true;
      if (chat.type === 'group') {
        return chat.title.toLowerCase().includes(q) || chat.lastMessageText.toLowerCase().includes(q);
      }
      const otherUid = chat.participantIds.find((id) => id !== myUid);
      const other = otherUid ? usersMap.get(otherUid) : undefined;
      return (
        (other?.displayName || '').toLowerCase().includes(q) ||
        (other?.handle || '').toLowerCase().includes(q) ||
        chat.lastMessageText.toLowerCase().includes(q)
      );
    });
  }, [chats, filter, myUid, search, usersMap]);

  return (
    <aside className="w-full md:w-[320px] lg:w-[340px] shrink-0 h-full bg-[#0E0E15] border-r border-white/[0.08] flex flex-col">
      {/* Workspace Header */}
      <div className="px-4 pt-4 pb-3 border-b border-white/[0.08] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <Link to="/profile" className="shrink-0">
              <Avatar
                name={publicProfile?.displayName || firebaseUser?.displayName || 'Me'}
                src={publicProfile?.avatarUrl || firebaseUser?.photoURL || ''}
                size="md"
                presence={publicProfile?.presenceState || 'online'}
              />
            </Link>
            <div className="min-w-0">
              <div className="font-display font-bold text-base tracking-tight text-white truncate">
                ms.busy
              </div>
              <select
                aria-label="Availability status"
                value={publicProfile?.presenceState || 'online'}
                onChange={(e) => void changePresence(e.target.value as PresenceStatus)}
                className="text-xs text-[#9898AA] bg-transparent focus:outline-none cursor-pointer hover:text-white"
              >
                <option value="online" className="bg-[#14141F]">Online</option>
                <option value="away" className="bg-[#14141F]">Away</option>
                <option value="busy" className="bg-[#14141F]">Busy</option>
              </select>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              title="New direct message"
              onClick={onOpenNewDirect}
              className="min-w-[38px] min-h-[38px] rounded-xl text-[#9898AA] hover:text-white hover:bg-white/[0.06] inline-flex items-center justify-center transition-colors"
            >
              <MessageSquarePlus className="w-4 h-4" />
            </button>
            <button
              type="button"
              title="New group chat"
              onClick={onOpenNewGroup}
              className="min-w-[38px] min-h-[38px] rounded-xl text-[#9898AA] hover:text-white hover:bg-white/[0.06] inline-flex items-center justify-center transition-colors"
            >
              <Users className="w-4 h-4" />
            </button>
            <button
              type="button"
              title="Notifications"
              onClick={onOpenNotifications}
              className="relative min-w-[38px] min-h-[38px] rounded-xl text-[#9898AA] hover:text-white hover:bg-white/[0.06] inline-flex items-center justify-center transition-colors"
            >
              <Bell className="w-4 h-4" />
              {unreadNotificationsCount > 0 && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-violet-500" />
              )}
            </button>
            <Link
              to="/settings"
              title="Settings"
              className="min-w-[38px] min-h-[38px] rounded-xl text-[#9898AA] hover:text-white hover:bg-white/[0.06] inline-flex items-center justify-center transition-colors"
            >
              <Settings className="w-4 h-4" />
            </Link>
          </div>
        </div>

        {/* Search input */}
        <div className="relative">
          <Search className="w-4 h-4 text-[#68687B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search conversations..."
            className="w-full min-h-[38px] pl-9 pr-3 py-1.5 rounded-xl bg-[#14141F] border border-white/[0.08] text-sm text-[#F4F4F7] placeholder:text-[#68687B] focus:outline-none focus:ring-1 focus:ring-violet-500/60"
          />
        </div>

        {/* Filter segmented tabs */}
        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#14141F] border border-white/[0.06]">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'groups', label: 'Groups' },
              { id: 'archived', label: 'Archived' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`py-1.5 px-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                filter === tab.id
                  ? 'bg-violet-600 text-white'
                  : 'text-[#9898AA] hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Conversation List */}
      <div className="flex-1 overflow-y-auto px-2.5 py-2 space-y-1 pb-20 md:pb-3">
        {loadingChats ? (
          <div className="space-y-2 p-2">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="flex items-center gap-3 p-2 animate-pulse">
                <div className="w-10 h-10 rounded-full bg-white/[0.06]" />
                <div className="flex-1 space-y-2">
                  <div className="h-3.5 w-2/3 rounded bg-white/[0.06]" />
                  <div className="h-3 w-1/2 rounded bg-white/[0.04]" />
                </div>
              </div>
            ))}
          </div>
        ) : filteredChats.length === 0 ? (
          <div className="px-4 py-12 text-center space-y-3">
            <p className="text-sm text-[#9898AA]">
              {filter === 'archived'
                ? 'No archived conversations.'
                : search
                  ? 'No conversations match your search.'
                  : 'No active conversations yet.'}
            </p>
            {filter === 'all' && !search && (
              <button
                type="button"
                onClick={onOpenNewDirect}
                className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium transition-colors"
              >
                Start a conversation
              </button>
            )}
          </div>
        ) : (
          filteredChats.map((chat) => (
            <ConversationRow
              key={chat.id}
              chat={chat}
              myUid={myUid}
              selected={chat.id === selectedChatId}
              usersMap={usersMap}
              onlineUids={onlineUids}
              onSelect={() => onSelectChat(chat.id)}
            />
          ))
        )}
      </div>
    </aside>
  );
}
