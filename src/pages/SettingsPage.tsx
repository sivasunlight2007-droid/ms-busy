import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Check, Loader2, LogOut } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { updatePrivateSettings } from '../services/userService';

export function SettingsPage() {
  const { firebaseUser, privateProfile, directoryUsers, logout } = useAuth();

  const [readReceipts, setReadReceipts] = useState(true);
  const [typingIndicators, setTypingIndicators] = useState(true);
  const [desktopNotifs, setDesktopNotifs] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (!privateProfile) return;
    setReadReceipts(privateProfile.readReceiptsEnabled);
    setTypingIndicators(privateProfile.typingIndicatorsEnabled);
    setDesktopNotifs(privateProfile.desktopNotificationsEnabled);
    setSoundEnabled(privateProfile.soundEnabled);
  }, [privateProfile]);

  const handleSave = async () => {
    if (!firebaseUser) return;
    setSaving(true);
    setSavedNotice(false);
    setSaveError(null);
    try {
      if (
        desktopNotifs &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'default'
      ) {
        void Notification.requestPermission().catch(() => undefined);
      }
      await updatePrivateSettings(firebaseUser.uid, {
        readReceiptsEnabled: readReceipts,
        typingIndicatorsEnabled: typingIndicators,
        desktopNotificationsEnabled: desktopNotifs,
        soundEnabled,
      });
      setSavedNotice(true);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unable to save preferences.');
    } finally {
      setSaving(false);
    }
  };

  const blockedIds = privateProfile?.blockedUserIds || [];

  const handleUnblock = async (targetUid: string) => {
    if (!firebaseUser) return;
    setSaveError(null);
    try {
      await updatePrivateSettings(firebaseUser.uid, {
        blockedUserIds: blockedIds.filter((id) => id !== targetUid),
      });
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unable to unblock contact.');
    }
  };

  return (
    <div className="min-h-screen bg-[#09090E] text-[#F4F4F7] p-6 sm:p-10">
      <div className="max-w-2xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-sm text-[#9898AA] hover:text-white"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to chats
          </Link>
          <Link to="/profile" className="text-sm text-violet-400 hover:text-violet-300">
            Edit public profile
          </Link>
        </div>

        <div className="bg-[#14141F] border border-white/[0.08] rounded-2xl p-6 sm:p-8 space-y-6">
          <div>
            <h1 className="text-xl font-semibold font-display">Privacy & notification settings</h1>
            <p className="text-xs text-[#9898AA] mt-1">
              Signed in as {firebaseUser?.email}
            </p>
          </div>

          {saveError && (
            <div role="alert" className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-200">
              {saveError}
            </div>
          )}

          <div className="space-y-3">
            {(
              [
                {
                  label: 'Read receipts',
                  desc: 'Let conversation participants see when you have read their messages.',
                  checked: readReceipts,
                  onChange: setReadReceipts,
                },
                {
                  label: 'Typing indicators',
                  desc: 'Broadcast live typing state inside active threads.',
                  checked: typingIndicators,
                  onChange: setTypingIndicators,
                },
                {
                  label: 'Desktop notifications',
                  desc: 'Receive alerts for incoming messages and calls.',
                  checked: desktopNotifs,
                  onChange: setDesktopNotifs,
                },
                {
                  label: 'Call & message sounds',
                  desc: 'Play subtle audio cues for incoming calls and messages.',
                  checked: soundEnabled,
                  onChange: setSoundEnabled,
                },
              ] as const
            ).map((item) => (
              <label
                key={item.label}
                className="flex items-center justify-between gap-4 p-4 rounded-xl bg-[#0E0E15] border border-white/[0.06] cursor-pointer"
              >
                <div>
                  <div className="text-sm font-medium text-white">{item.label}</div>
                  <div className="text-xs text-[#9898AA] mt-0.5">{item.desc}</div>
                </div>
                <input
                  type="checkbox"
                  checked={item.checked}
                  onChange={(e) => item.onChange(e.target.checked)}
                  className="w-4 h-4 accent-violet-600 shrink-0"
                />
              </label>
            ))}
          </div>

          {blockedIds.length > 0 && (
            <div className="space-y-2.5 pt-2 border-t border-white/[0.08]">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#9898AA]">
                Blocked contacts
              </h2>
              <div className="space-y-2">
                {blockedIds.map((uid) => {
                  const user = directoryUsers.find((u) => u.uid === uid);
                  return (
                    <div
                      key={uid}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-[#0E0E15] border border-white/[0.06]"
                    >
                      <div className="text-sm text-[#F4F4F7] truncate">
                        {user ? `${user.displayName} (@${user.handle})` : uid}
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleUnblock(uid)}
                        className="text-xs text-violet-400 hover:text-violet-300 font-medium shrink-0"
                      >
                        Unblock
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between pt-2 border-t border-white/[0.08]">
            <button
              type="button"
              onClick={() => void logout()}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-rose-300 text-sm font-medium inline-flex items-center gap-2"
            >
              <LogOut className="w-4 h-4" />
              Sign out
            </button>

            <div className="flex items-center gap-3">
              {savedNotice && (
                <span className="text-xs text-violet-300 inline-flex items-center gap-1">
                  <Check className="w-3.5 h-3.5" />
                  Saved
                </span>
              )}
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave()}
                className="min-h-[42px] px-5 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-medium inline-flex items-center gap-2 disabled:opacity-50"
              >
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                Save preferences
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
