import { useEffect, useState } from 'react';
import {
  Archive,
  BellOff,
  LogOut,
  Phone,
  Shield,
  UserMinus,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import type { Chat, ChatMemberState, UserPublic } from '../../../shared/types';
import { useAuth } from '../../context/AuthContext';
import { useCall } from '../../context/CallContext';
import {
  addGroupMember,
  leaveGroupChat,
  removeGroupMember,
  setGroupMemberRole,
  subscribeMyMemberState,
  toggleChatArchive,
  toggleChatMute,
  updateGroupInfo,
} from '../../services/chatService';
import { updatePrivateSettings } from '../../services/userService';
import { Avatar } from '../common/Avatar';

export function ProfileDrawer({
  chat,
  onClose,
}: {
  chat: Chat;
  onClose: () => void;
}) {
  const { firebaseUser, privateProfile, directoryUsers, onlineUids } = useAuth();
  const { startCall, callingEnabled, callingDisabledReason } = useCall();
  const myUid = firebaseUser?.uid || '';

  const [memberState, setMemberState] = useState<ChatMemberState | null>(null);
  const [editingGroup, setEditingGroup] = useState(false);
  const [groupTitle, setGroupTitle] = useState(chat.title);
  const [groupDesc, setGroupDesc] = useState(chat.description);
  const [addingMemberUid, setAddingMemberUid] = useState('');
  const [drawerError, setDrawerError] = useState<string | null>(null);

  useEffect(() => {
    setGroupTitle(chat.title);
    setGroupDesc(chat.description);
    setEditingGroup(false);
    const unsub = subscribeMyMemberState(chat.id, myUid, setMemberState);
    return () => unsub();
  }, [chat.id, chat.title, chat.description, myUid]);

  const usersMap = new Map<string, UserPublic>(directoryUsers.map((u) => [u.uid, u]));
  const isGroup = chat.type === 'group';
  const isAdmin = chat.adminIds.includes(myUid);
  const isArchived = chat.archivedBy.includes(myUid);

  const otherUid = !isGroup ? chat.participantIds.find((id) => id !== myUid) || '' : '';
  const otherUser = otherUid ? usersMap.get(otherUid) : undefined;
  const blockedIds = privateProfile?.blockedUserIds || [];
  const isBlocked = Boolean(otherUid && blockedIds.includes(otherUid));

  const availableToAdd = directoryUsers.filter((u) => !chat.participantIds.includes(u.uid));

  const runAction = async (fn: () => Promise<void>, fallbackMsg: string) => {
    setDrawerError(null);
    try {
      await fn();
    } catch (err) {
      setDrawerError(err instanceof Error ? err.message : fallbackMsg);
    }
  };

  return (
    <aside className="w-full md:w-[320px] shrink-0 h-full bg-[#0E0E15] border-l border-white/[0.08] flex flex-col overflow-y-auto">
      <div className="h-16 px-4 border-b border-white/[0.08] flex items-center justify-between shrink-0">
        <h3 className="text-sm font-semibold font-display text-white">
          {isGroup ? 'Group details' : 'Contact profile'}
        </h3>
        <button
          type="button"
          onClick={onClose}
          className="w-8 h-8 rounded-lg text-[#9898AA] hover:text-white hover:bg-white/10 inline-flex items-center justify-center"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-5 space-y-6">
        {drawerError && (
          <div role="alert" className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-200">
            {drawerError}
          </div>
        )}
        {/* Identity Header */}
        <div className="flex flex-col items-center text-center space-y-2.5">
          <Avatar
            name={isGroup ? chat.title : otherUser?.displayName || 'User'}
            src={isGroup ? chat.avatarUrl : otherUser?.avatarUrl || ''}
            size="xl"
            presence={!isGroup && otherUid ? (onlineUids.has(otherUid) ? 'online' : 'offline') : undefined}
            isGroup={isGroup}
          />
          <div>
            <div className="text-base font-semibold text-white">
              {isGroup ? chat.title : otherUser?.displayName || 'Direct Message'}
            </div>
            <div className="text-xs text-[#9898AA] mt-0.5">
              {isGroup
                ? `${chat.participantIds.length} members`
                : otherUser?.handle
                  ? `@${otherUser.handle}`
                  : ''}
            </div>
          </div>

          {!isGroup && otherUser?.bio && (
            <p className="text-xs text-[#B8B8C8] leading-relaxed">{otherUser.bio}</p>
          )}
          {isGroup && chat.description && (
            <p className="text-xs text-[#B8B8C8] leading-relaxed">{chat.description}</p>
          )}
        </div>

        {/* Direct Call Quick Actions */}
        {!isGroup && otherUid && (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!callingEnabled}
                title={callingEnabled ? 'Audio call' : callingDisabledReason}
                onClick={() => void startCall(chat.id, otherUid, 'audio')}
                className={`min-h-[40px] px-3 py-2 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors ${
                  callingEnabled
                    ? 'bg-[#14141F] hover:bg-[#1A1A28] border-white/[0.08] text-white'
                    : 'bg-[#14141F]/60 border-white/[0.05] text-[#68687B] cursor-not-allowed'
                }`}
              >
                <Phone className={`w-3.5 h-3.5 ${callingEnabled ? 'text-violet-400' : 'text-[#68687B]'}`} />
                Audio call
              </button>
              <button
                type="button"
                disabled={!callingEnabled}
                title={callingEnabled ? 'Video call' : callingDisabledReason}
                onClick={() => void startCall(chat.id, otherUid, 'video')}
                className={`min-h-[40px] px-3 py-2 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors ${
                  callingEnabled
                    ? 'bg-[#14141F] hover:bg-[#1A1A28] border-white/[0.08] text-white'
                    : 'bg-[#14141F]/60 border-white/[0.05] text-[#68687B] cursor-not-allowed'
                }`}
              >
                <Video className={`w-3.5 h-3.5 ${callingEnabled ? 'text-violet-400' : 'text-[#68687B]'}`} />
                Video call
              </button>
            </div>
            {!callingEnabled && (
              <p className="text-[11px] text-[#9898AA] leading-relaxed">
                {callingDisabledReason}
              </p>
            )}
          </div>
        )}

        {/* Group Admin Edit */}
        {isGroup && isAdmin && (
          <div className="space-y-3 border-t border-white/[0.08] pt-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#D4D4E0]">Group settings</span>
              <button
                type="button"
                onClick={() => setEditingGroup((v) => !v)}
                className="text-xs text-violet-400 hover:text-violet-300"
              >
                {editingGroup ? 'Cancel' : 'Edit'}
              </button>
            </div>
            {editingGroup && (
              <div className="space-y-2.5">
                <input
                  type="text"
                  maxLength={80}
                  value={groupTitle}
                  onChange={(e) => setGroupTitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#14141F] border border-white/10 text-xs text-white"
                  placeholder="Group title"
                />
                <input
                  type="text"
                  maxLength={300}
                  value={groupDesc}
                  onChange={(e) => setGroupDesc(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#14141F] border border-white/10 text-xs text-white"
                  placeholder="Description"
                />
                <button
                  type="button"
                  onClick={() =>
                    void runAction(async () => {
                      await updateGroupInfo(chat.id, { title: groupTitle, description: groupDesc });
                      setEditingGroup(false);
                    }, 'Unable to update group info.')
                  }
                  className="w-full py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-xs font-medium text-white"
                >
                  Save group details
                </button>
              </div>
            )}
          </div>
        )}

        {/* Group Members */}
        {isGroup && (
          <div className="space-y-3 border-t border-white/[0.08] pt-4">
            <div className="text-xs font-semibold text-[#D4D4E0]">Members</div>

            {isAdmin && availableToAdd.length > 0 && (
              <div className="flex items-center gap-2">
                <select
                  value={addingMemberUid}
                  onChange={(e) => setAddingMemberUid(e.target.value)}
                  className="flex-1 px-2.5 py-2 rounded-xl bg-[#14141F] border border-white/10 text-xs text-white"
                >
                  <option value="">Add member...</option>
                  {availableToAdd.map((u) => (
                    <option key={u.uid} value={u.uid}>
                      {u.displayName} (@{u.handle})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!addingMemberUid}
                  onClick={() => {
                    if (!addingMemberUid) return;
                    void runAction(async () => {
                      await addGroupMember(chat, addingMemberUid);
                      setAddingMemberUid('');
                    }, 'Unable to add member.');
                  }}
                  className="min-w-[36px] min-h-[36px] rounded-xl bg-violet-600 hover:bg-violet-500 text-white inline-flex items-center justify-center disabled:opacity-40"
                >
                  <UserPlus className="w-4 h-4" />
                </button>
              </div>
            )}

            <div className="space-y-1.5">
              {chat.participantIds.map((uid) => {
                const member = usersMap.get(uid);
                const memberIsAdmin = chat.adminIds.includes(uid);
                const isSelf = uid === myUid;
                return (
                  <div
                    key={uid}
                    className="flex items-center justify-between gap-2 p-2 rounded-xl bg-[#14141F]/60 border border-white/[0.05]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar
                        name={member?.displayName || 'Member'}
                        src={member?.avatarUrl}
                        size="sm"
                        presence={onlineUids.has(uid) ? 'online' : 'offline'}
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-white truncate">
                          {member?.displayName || uid.slice(0, 8)} {isSelf && '(You)'}
                        </div>
                        <div className="text-[11px] text-[#9898AA]">
                          {memberIsAdmin ? 'Admin' : 'Member'}
                        </div>
                      </div>
                    </div>

                    {isAdmin && !isSelf && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          title={memberIsAdmin ? 'Demote admin' : 'Make admin'}
                          onClick={() =>
                            void setGroupMemberRole(chat, uid, memberIsAdmin ? 'member' : 'admin')
                          }
                          className="p-1.5 rounded-lg text-[#9898AA] hover:text-violet-300 hover:bg-white/10"
                        >
                          <Shield className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Remove from group"
                          onClick={() => void removeGroupMember(chat, uid)}
                          className="p-1.5 rounded-lg text-[#9898AA] hover:text-rose-300 hover:bg-white/10"
                        >
                          <UserMinus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Thread Controls */}
        <div className="space-y-2 border-t border-white/[0.08] pt-4">
          <button
            type="button"
            onClick={() =>
              void runAction(
                () => toggleChatMute(chat.id, myUid, !memberState?.muted),
                'Unable to toggle notifications.'
              )
            }
            className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-[#14141F] hover:bg-[#1A1A28] border border-white/[0.08] text-xs text-[#E4E4EE] flex items-center justify-between"
          >
            <span className="inline-flex items-center gap-2">
              <BellOff className="w-3.5 h-3.5 text-[#9898AA]" />
              {memberState?.muted ? 'Unmute notifications' : 'Mute notifications'}
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              void runAction(
                () => toggleChatArchive(chat.id, myUid, !isArchived),
                'Unable to update archive state.'
              )
            }
            className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-[#14141F] hover:bg-[#1A1A28] border border-white/[0.08] text-xs text-[#E4E4EE] flex items-center justify-between"
          >
            <span className="inline-flex items-center gap-2">
              <Archive className="w-3.5 h-3.5 text-[#9898AA]" />
              {isArchived ? 'Unarchive conversation' : 'Archive conversation'}
            </span>
          </button>

          {!isGroup && otherUid && myUid && (
            <button
              type="button"
              onClick={() =>
                void runAction(
                  () =>
                    updatePrivateSettings(myUid, {
                      blockedUserIds: isBlocked
                        ? blockedIds.filter((id) => id !== otherUid)
                        : [...blockedIds, otherUid],
                    }),
                  'Unable to update block setting.'
                )
              }
              className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-xs text-rose-300 flex items-center gap-2"
            >
              <Shield className="w-3.5 h-3.5" />
              {isBlocked ? 'Unblock user' : 'Block user'}
            </button>
          )}

          {isGroup && (
            <button
              type="button"
              onClick={() =>
                void runAction(() => leaveGroupChat(chat, myUid), 'Unable to leave group.')
              }
              className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-xs text-rose-300 flex items-center gap-2"
            >
              <LogOut className="w-3.5 h-3.5" />
              Leave group
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
