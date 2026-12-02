import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Camera, Check, Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { uploadUserAvatar } from '../services/mediaService';
import { updatePublicProfile } from '../services/userService';
import { Avatar } from '../components/common/Avatar';

export function ProfilePage() {
  const { firebaseUser, publicProfile } = useAuth();
  const [displayName, setDisplayName] = useState('');
  const [handle, setHandle] = useState('');
  const [bio, setBio] = useState('');
  const [statusText, setStatusText] = useState('');
  const [discoverable, setDiscoverable] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!publicProfile) return;
    setDisplayName(publicProfile.displayName);
    setHandle(publicProfile.handle);
    setBio(publicProfile.bio);
    setStatusText(publicProfile.statusText);
    setDiscoverable(publicProfile.discoverable);
  }, [publicProfile]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setSaving(true);
    setFeedback(null);
    try {
      await updatePublicProfile(firebaseUser.uid, {
        displayName,
        handle,
        bio,
        statusText,
        discoverable,
      });
      setFeedback('Profile updated.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !firebaseUser) return;
    setUploadingAvatar(true);
    setFeedback(null);
    try {
      const url = await uploadUserAvatar(firebaseUser.uid, file);
      await updatePublicProfile(firebaseUser.uid, { avatarUrl: url });
      setFeedback('Avatar updated.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Avatar upload failed.');
    } finally {
      setUploadingAvatar(false);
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
          <Link to="/settings" className="text-sm text-violet-400 hover:text-violet-300">
            Account settings
          </Link>
        </div>

        <div className="bg-[#14141F] border border-white/[0.08] rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="flex items-center gap-4">
            <div className="relative">
              <Avatar
                name={displayName || firebaseUser?.displayName || 'Me'}
                src={publicProfile?.avatarUrl || firebaseUser?.photoURL || ''}
                size="xl"
                presence={publicProfile?.presenceState}
              />
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="hidden"
                onChange={(e) => void handleAvatarChange(e)}
              />
              <button
                type="button"
                disabled={uploadingAvatar}
                onClick={() => fileRef.current?.click()}
                title="Upload avatar"
                className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-violet-600 hover:bg-violet-500 text-white inline-flex items-center justify-center border-2 border-[#14141F]"
              >
                {uploadingAvatar ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Camera className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
            <div>
              <h1 className="text-xl font-semibold font-display">Public profile</h1>
              <p className="text-xs text-[#9898AA] mt-0.5">
                Shown to teammates and contacts across direct messages and groups.
              </p>
            </div>
          </div>

          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#B8B8C8]">Display name</label>
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#0E0E15] border border-white/10 text-sm text-white"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#B8B8C8]">Handle</label>
                <input
                  type="text"
                  required
                  maxLength={32}
                  value={handle}
                  onChange={(e) => setHandle(e.target.value)}
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#0E0E15] border border-white/10 text-sm text-white font-mono"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#B8B8C8]">Status message</label>
              <input
                type="text"
                maxLength={80}
                value={statusText}
                onChange={(e) => setStatusText(e.target.value)}
                placeholder="In deep work until 4pm"
                className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#0E0E15] border border-white/10 text-sm text-white"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#B8B8C8]">Bio</label>
              <textarea
                rows={3}
                maxLength={200}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0E0E15] border border-white/10 text-sm text-white resize-none"
              />
            </div>

            <label className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-[#0E0E15] border border-white/[0.06] cursor-pointer">
              <div>
                <div className="text-sm font-medium text-white">Discoverable in directory</div>
                <div className="text-xs text-[#9898AA]">
                  Allow signed-in members to find you by name or @handle.
                </div>
              </div>
              <input
                type="checkbox"
                checked={discoverable}
                onChange={(e) => setDiscoverable(e.target.checked)}
                className="w-4 h-4 accent-violet-600"
              />
            </label>

            {feedback && (
              <div className="text-xs text-violet-300 inline-flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5" />
                {feedback}
              </div>
            )}

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="min-h-[42px] px-5 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-medium inline-flex items-center gap-2 disabled:opacity-50"
              >
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                Save profile
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
