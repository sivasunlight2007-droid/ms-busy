import { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Phone,
  PhoneIncoming,
  PhoneOff,
  SlidersHorizontal,
  Video,
  VideoOff,
  Wifi,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useCall } from '../../context/CallContext';
import { Avatar } from '../common/Avatar';

function formatCallDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function CallOverlay() {
  const { firebaseUser, directoryUsers } = useAuth();
  const {
    activeCall,
    stage,
    callError,
    isMuted,
    isCameraOff,
    durationSeconds,
    localStream,
    remoteStream,
    devices,
    selectedAudioInputId,
    selectedVideoInputId,
    selectedAudioOutputId,
    transportMode,
    acceptCall,
    rejectCall,
    endCall,
    toggleMute,
    toggleCamera,
    switchAudioInput,
    switchVideoInput,
    switchAudioOutput,
    clearCallError,
  } = useCall();

  const [showDevices, setShowDevices] = useState(false);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream]);

  useEffect(() => {
    if (remoteVideoRef.current && remoteStream) {
      remoteVideoRef.current.srcObject = remoteStream;
    }
    if (remoteAudioRef.current && remoteStream) {
      remoteAudioRef.current.srcObject = remoteStream;
      const audioEl = remoteAudioRef.current as HTMLAudioElement & {
        setSinkId?: (id: string) => Promise<void>;
      };
      if (selectedAudioOutputId && typeof audioEl.setSinkId === 'function') {
        audioEl.setSinkId(selectedAudioOutputId).catch(() => {});
      }
    }
  }, [remoteStream, selectedAudioOutputId]);

  if (callError && stage === 'idle') {
    return (
      <div className="fixed bottom-20 md:bottom-6 right-6 z-50 max-w-sm bg-[#14141F] border border-rose-500/35 rounded-2xl p-4 shadow-2xl flex items-start gap-3">
        <div className="flex-1 text-sm text-rose-200">{callError}</div>
        <button
          type="button"
          onClick={clearCallError}
          className="text-xs text-[#9898AA] hover:text-white shrink-0"
        >
          Dismiss
        </button>
      </div>
    );
  }

  if (stage === 'idle' || !activeCall) return null;

  const peerUid =
    activeCall.callerId === firebaseUser?.uid ? activeCall.calleeId : activeCall.callerId;
  const peerUser = directoryUsers.find((u) => u.uid === peerUid);
  const peerName = peerUser?.displayName || 'Participant';
  const isVideo = activeCall.callType === 'video';

  if (stage === 'ringing_incoming') {
    return (
      <div className="fixed bottom-20 md:bottom-6 right-4 left-4 md:left-auto md:w-[360px] z-50 bg-[#14141F] border border-violet-500/40 rounded-2xl p-5 shadow-2xl space-y-4">
        <div className="flex items-center gap-3.5">
          <Avatar name={peerName} src={peerUser?.avatarUrl} size="lg" />
          <div className="min-w-0 flex-1">
            <div className="text-xs text-violet-300 font-medium inline-flex items-center gap-1.5">
              <PhoneIncoming className="w-3.5 h-3.5" />
              Incoming {isVideo ? 'video' : 'voice'} call
            </div>
            <div className="text-base font-semibold text-white truncate mt-0.5">{peerName}</div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => void rejectCall()}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-rose-600/90 hover:bg-rose-500 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors"
          >
            <PhoneOff className="w-4 h-4" />
            Decline
          </button>
          <button
            type="button"
            onClick={() => void acceptCall()}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors"
          >
            <Phone className="w-4 h-4" />
            Accept
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-[#09090E]/95 backdrop-blur-md flex flex-col">
      <audio ref={remoteAudioRef} autoPlay playsInline />

      {/* Top status bar */}
      <div className="px-6 py-4 flex items-center justify-between border-b border-white/[0.08]">
        <div className="flex items-center gap-3">
          <Avatar name={peerName} src={peerUser?.avatarUrl} size="md" />
          <div>
            <div className="text-sm font-semibold text-white">{peerName}</div>
            <div className="text-xs text-[#9898AA] flex items-center gap-2">
              <span>
                {stage === 'ringing_outgoing'
                  ? 'Ringing...'
                  : stage === 'connecting'
                    ? 'Connecting...'
                    : stage === 'reconnecting'
                      ? 'Reconnecting...'
                      : 'Connected'}
              </span>
              {stage === 'connected' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-violet-300">
                    {formatCallDuration(durationSeconds)}
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                <Wifi className="w-3 h-3" />
                {transportMode === 'livekit' ? 'LiveKit' : 'WebRTC'}
              </span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowDevices((v) => !v)}
          className="min-h-[40px] px-3 py-2 rounded-xl bg-[#14141F] border border-white/10 text-xs font-medium text-[#E4E4EE] hover:bg-[#1A1A28] inline-flex items-center gap-2"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          Devices
        </button>
      </div>

      {/* Media viewport */}
      <div className="flex-1 relative flex items-center justify-center p-6 overflow-hidden">
        {isVideo && remoteStream && remoteStream.getVideoTracks().length > 0 ? (
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            className="w-full h-full max-w-5xl rounded-2xl object-cover bg-[#14141F] border border-white/10"
          />
        ) : (
          <div className="flex flex-col items-center gap-4 text-center">
            <Avatar name={peerName} src={peerUser?.avatarUrl} size="xl" />
            <div>
              <div className="text-lg font-semibold font-display text-white">{peerName}</div>
              <p className="text-sm text-[#9898AA] mt-1">
                {stage === 'connected'
                  ? isVideo
                    ? 'Waiting for peer camera stream'
                    : 'Voice call active'
                  : 'Establishing encrypted media session...'}
              </p>
            </div>
          </div>
        )}

        {/* Picture-in-picture self view */}
        {isVideo && localStream && !isCameraOff && (
          <video
            ref={localVideoRef}
            autoPlay
            muted
            playsInline
            className="w-36 sm:w-48 aspect-video rounded-xl object-cover bg-[#14141F] border border-white/20 shadow-xl absolute bottom-6 right-6"
          />
        )}

        {/* Device selector popover */}
        {showDevices && (
          <div className="absolute top-4 right-6 w-80 bg-[#14141F] border border-white/10 rounded-2xl p-4 shadow-2xl space-y-3 z-20">
            <div className="text-xs font-semibold text-white">Audio & Video Devices</div>
            <div className="space-y-1">
              <label className="text-[11px] text-[#9898AA]">Microphone</label>
              <select
                value={selectedAudioInputId}
                onChange={(e) => void switchAudioInput(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg bg-[#0E0E15] border border-white/10 text-xs text-white"
              >
                {devices.audioInputs.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label || `Microphone ${d.deviceId.slice(0, 6)}`}
                  </option>
                ))}
              </select>
            </div>

            {isVideo && (
              <div className="space-y-1">
                <label className="text-[11px] text-[#9898AA]">Camera</label>
                <select
                  value={selectedVideoInputId}
                  onChange={(e) => void switchVideoInput(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg bg-[#0E0E15] border border-white/10 text-xs text-white"
                >
                  {devices.videoInputs.map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label || `Camera ${d.deviceId.slice(0, 6)}`}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {devices.audioOutputs.length > 0 && (
              <div className="space-y-1">
                <label className="text-[11px] text-[#9898AA]">Speaker</label>
                <select
                  value={selectedAudioOutputId}
                  onChange={(e) => void switchAudioOutput(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-lg bg-[#0E0E15] border border-white/10 text-xs text-white"
                >
                  {devices.audioOutputs.map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label || `Speaker ${d.deviceId.slice(0, 6)}`}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom controls */}
      <div className="px-6 py-5 border-t border-white/[0.08] flex items-center justify-center gap-4">
        <button
          type="button"
          onClick={toggleMute}
          aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
          className={`w-12 h-12 rounded-full inline-flex items-center justify-center transition-colors ${
            isMuted
              ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
              : 'bg-[#1A1A28] text-white border border-white/10 hover:bg-[#242436]'
          }`}
        >
          {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
        </button>

        {isVideo && (
          <button
            type="button"
            onClick={toggleCamera}
            aria-label={isCameraOff ? 'Turn camera on' : 'Turn camera off'}
            className={`w-12 h-12 rounded-full inline-flex items-center justify-center transition-colors ${
              isCameraOff
                ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                : 'bg-[#1A1A28] text-white border border-white/10 hover:bg-[#242436]'
            }`}
          >
            {isCameraOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
          </button>
        )}

        <button
          type="button"
          onClick={() => void endCall()}
          aria-label="End call"
          className="px-6 h-12 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-sm font-medium inline-flex items-center gap-2 transition-colors"
        >
          <PhoneOff className="w-5 h-5" />
          End call
        </button>
      </div>
    </div>
  );
}
