import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { MessageSquare, Settings, User, Users } from 'lucide-react';
import type { Chat, Message, NotificationItem } from '../../shared/types';
import { useAuth } from '../context/AuthContext';
import { subscribeUserChats } from '../services/chatService';
import { subscribeNotifications } from '../services/notificationService';
import { ChatWindow } from '../components/chat/ChatWindow';
import {
  ForwardMessageModal,
  NewDirectModal,
  NewGroupModal,
  NotificationsModal,
} from '../components/modals/WorkspaceModals';
import { ProfileDrawer } from '../components/profile/ProfileDrawer';
import { ConversationSidebar } from '../components/sidebar/ConversationSidebar';

function playSubtleChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    gain.gain.setValueAtTime(0.03, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.16);
    window.setTimeout(() => void ctx.close().catch(() => undefined), 250);
  } catch {
    // Audio playback optional and restricted before user gesture
  }
}

export function DashboardPage() {
  const { chatId: routeChatId } = useParams<{ chatId?: string }>();
  const navigate = useNavigate();
  const { firebaseUser, privateProfile } = useAuth();

  const [chats, setChats] = useState<Chat[]>([]);
  const [loadingChats, setLoadingChats] = useState(true);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [showInfoDrawer, setShowInfoDrawer] = useState(false);

  const [newDirectOpen, setNewDirectOpen] = useState(false);
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [forwardTarget, setForwardTarget] = useState<Message | null>(null);
  const seenNotifIdsRef = useRef<Set<string> | null>(null);

  useEffect(() => {
    if (!firebaseUser?.uid) return;
    setLoadingChats(true);
    seenNotifIdsRef.current = null;
    const unsubChats = subscribeUserChats(firebaseUser.uid, (items) => {
      setChats(items);
      setLoadingChats(false);
    });
    const unsubNotifs = subscribeNotifications(firebaseUser.uid, (items) => {
      setNotifications(items);
      if (seenNotifIdsRef.current === null) {
        seenNotifIdsRef.current = new Set(items.map((n) => n.id));
        return;
      }
      const seen = seenNotifIdsRef.current;
      const freshUnread = items.filter((n) => !n.read && !seen.has(n.id));
      for (const n of items) seen.add(n.id);
      if (freshUnread.length === 0) return;

      const latest = freshUnread[0];
      if (privateProfile?.soundEnabled !== false) {
        playSubtleChime();
      }
      if (
        privateProfile?.desktopNotificationsEnabled !== false &&
        typeof document !== 'undefined' &&
        document.visibilityState === 'hidden' &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted'
      ) {
        try {
          new Notification(latest.title, {
            body: latest.body,
            tag: latest.id,
          });
        } catch {
          // Ignore browser Notification runtime restrictions
        }
      }
    });
    return () => {
      unsubChats();
      unsubNotifs();
    };
  }, [firebaseUser?.uid, privateProfile?.desktopNotificationsEnabled, privateProfile?.soundEnabled]);

  const activeChat = useMemo(
    () => (routeChatId ? chats.find((c) => c.id === routeChatId) || null : null),
    [chats, routeChatId]
  );

  const unreadNotifications = notifications.filter((n) => !n.read).length;

  const handleSelectChat = (id: string) => {
    navigate(`/chats/${id}`);
  };

  return (
    <div className="h-[100dvh] w-full bg-[#09090E] text-[#F4F4F7] flex overflow-hidden">
      {/* Sidebar: visible always on md+, visible on mobile when no active chat selected */}
      <div className={`${activeChat ? 'hidden md:flex' : 'flex w-full md:w-auto'} h-full`}>
        <ConversationSidebar
          chats={chats}
          loadingChats={loadingChats}
          selectedChatId={activeChat?.id || null}
          unreadNotificationsCount={unreadNotifications}
          onSelectChat={handleSelectChat}
          onOpenNewDirect={() => setNewDirectOpen(true)}
          onOpenNewGroup={() => setNewGroupOpen(true)}
          onOpenNotifications={() => setNotificationsOpen(true)}
        />
      </div>

      {/* Main Chat Viewport */}
      <main className={`${activeChat ? 'flex' : 'hidden md:flex'} flex-1 h-full min-w-0`}>
        {activeChat ? (
          <>
            <ChatWindow
              chat={activeChat}
              onBackMobile={() => navigate('/')}
              onToggleInfo={() => setShowInfoDrawer((v) => !v)}
              onForwardMessage={setForwardTarget}
            />
            {showInfoDrawer && (
              <div className="fixed inset-0 z-40 md:static md:z-auto flex justify-end bg-black/50 md:bg-transparent">
                <ProfileDrawer chat={activeChat} onClose={() => setShowInfoDrawer(false)} />
              </div>
            )}
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <div className="max-w-sm space-y-4">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-violet-600/15 border border-violet-500/30 flex items-center justify-center text-violet-300">
                <MessageSquare className="w-5 h-5" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-lg font-semibold font-display text-white">
                  Select a conversation
                </h2>
                <p className="text-sm text-[#9898AA] leading-relaxed">
                  Pick a thread from the sidebar or start a new direct message or group room.
                </p>
              </div>
              <div className="flex items-center justify-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setNewDirectOpen(true)}
                  className="px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium transition-colors"
                >
                  New message
                </button>
                <button
                  type="button"
                  onClick={() => setNewGroupOpen(true)}
                  className="px-4 py-2.5 rounded-xl bg-[#14141F] hover:bg-[#1A1A28] border border-white/10 text-xs font-medium text-[#E4E4EE] transition-colors"
                >
                  New group
                </button>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Mobile Bottom Navigation (only when on conversation list, respecting <= 15% mobile height cap) */}
      {!activeChat && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden fixed bottom-0 left-0 right-0 z-30 h-16 bg-[#0E0E15]/95 backdrop-blur-md border-t border-white/[0.08] grid grid-cols-4 items-center"
        >
          <Link
            to="/"
            className="flex flex-col items-center justify-center gap-1 text-violet-400 min-h-[44px]"
          >
            <MessageSquare className="w-5 h-5" />
            <span className="text-[10px] font-medium">Chats</span>
          </Link>
          <button
            type="button"
            onClick={() => setNewGroupOpen(true)}
            className="flex flex-col items-center justify-center gap-1 text-[#9898AA] hover:text-white min-h-[44px]"
          >
            <Users className="w-5 h-5" />
            <span className="text-[10px] font-medium">New Group</span>
          </button>
          <Link
            to="/profile"
            className="flex flex-col items-center justify-center gap-1 text-[#9898AA] hover:text-white min-h-[44px]"
          >
            <User className="w-5 h-5" />
            <span className="text-[10px] font-medium">Profile</span>
          </Link>
          <Link
            to="/settings"
            className="flex flex-col items-center justify-center gap-1 text-[#9898AA] hover:text-white min-h-[44px]"
          >
            <Settings className="w-5 h-5" />
            <span className="text-[10px] font-medium">Settings</span>
          </Link>
        </nav>
      )}

      {/* Workspace Modals */}
      <NewDirectModal
        open={newDirectOpen}
        onClose={() => setNewDirectOpen(false)}
        onChatOpened={handleSelectChat}
      />
      <NewGroupModal
        open={newGroupOpen}
        onClose={() => setNewGroupOpen(false)}
        onGroupCreated={handleSelectChat}
      />
      <ForwardMessageModal
        message={forwardTarget}
        chats={chats}
        onClose={() => setForwardTarget(null)}
        onForwarded={handleSelectChat}
      />
      <NotificationsModal
        open={notificationsOpen}
        notifications={notifications}
        onClose={() => setNotificationsOpen(false)}
        onOpenChat={handleSelectChat}
      />
    </div>
  );
}
