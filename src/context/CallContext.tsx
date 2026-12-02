import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Room, RoomEvent, Track, type RemoteTrack } from 'livekit-client';
import type { CallSession, CallType } from '../../shared/types';
import {
  acceptCallSession,
  appendIceCandidate,
  createCallSession,
  fetchCallToken,
  fetchCallingStatus,
  makeCallId,
  subscribeCallSession,
  subscribeIncomingCalls,
  updateCallOffer,
  updateCallStatus,
} from '../services/callService';
import { useAuth } from './AuthContext';

export type ActiveCallStage =
  | 'idle'
  | 'ringing_outgoing'
  | 'ringing_incoming'
  | 'connecting'
  | 'connected'
  | 'reconnecting';

export interface MediaDevicesSnapshot {
  audioInputs: MediaDeviceInfo[];
  videoInputs: MediaDeviceInfo[];
  audioOutputs: MediaDeviceInfo[];
}

interface CallContextValue {
  activeCall: CallSession | null;
  stage: ActiveCallStage;
  callError: string | null;
  isMuted: boolean;
  isCameraOff: boolean;
  durationSeconds: number;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  devices: MediaDevicesSnapshot;
  selectedAudioInputId: string;
  selectedVideoInputId: string;
  selectedAudioOutputId: string;
  transportMode: 'livekit' | 'webrtc';
  callingEnabled: boolean;
  callingDisabledReason: string;
  startCall: (chatId: string, calleeUid: string, callType: CallType) => Promise<void>;
  acceptCall: () => Promise<void>;
  rejectCall: () => Promise<void>;
  endCall: () => Promise<void>;
  toggleMute: () => void;
  toggleCamera: () => void;
  switchAudioInput: (deviceId: string) => Promise<void>;
  switchVideoInput: (deviceId: string) => Promise<void>;
  switchAudioOutput: (deviceId: string) => Promise<void>;
  clearCallError: () => void;
}

const CallContext = createContext<CallContextValue | null>(null);

export function CallProvider({ children }: { children: React.ReactNode }) {
  const { firebaseUser } = useAuth();
  const [activeCall, setActiveCall] = useState<CallSession | null>(null);
  const [stage, setStage] = useState<ActiveCallStage>('idle');
  const [callError, setCallError] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);
  const [durationSeconds, setDurationSeconds] = useState(0);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [transportMode, setTransportMode] = useState<'livekit' | 'webrtc'>('livekit');
  const [callingEnabled, setCallingEnabled] = useState(false);
  const [callingDisabledReason, setCallingDisabledReason] = useState(
    'Voice and video calling is disabled until LiveKit credentials are configured.'
  );
  const [devices, setDevices] = useState<MediaDevicesSnapshot>({
    audioInputs: [],
    videoInputs: [],
    audioOutputs: [],
  });
  const [selectedAudioInputId, setSelectedAudioInputId] = useState('');
  const [selectedVideoInputId, setSelectedVideoInputId] = useState('');
  const [selectedAudioOutputId, setSelectedAudioOutputId] = useState('');

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const roomRef = useRef<Room | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const appliedCandidatesRef = useRef<Set<string>>(new Set());
  const answerAppliedRef = useRef<boolean>(false);
  const callSessionUnsubRef = useRef<(() => void) | null>(null);

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      setDevices({
        audioInputs: list.filter((d) => d.kind === 'audioinput'),
        videoInputs: list.filter((d) => d.kind === 'videoinput'),
        audioOutputs: list.filter((d) => d.kind === 'audiooutput'),
      });
    } catch {
      // Permission not yet granted
    }
  }, []);

  const cleanupMediaAndPeer = useCallback(() => {
    callSessionUnsubRef.current?.();
    callSessionUnsubRef.current = null;

    if (roomRef.current) {
      void roomRef.current.disconnect();
      roomRef.current = null;
    }

    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }

    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        track.stop();
      }
      localStreamRef.current = null;
    }

    appliedCandidatesRef.current.clear();
    answerAppliedRef.current = false;
    setLocalStream(null);
    setRemoteStream(null);
    setIsMuted(false);
    setIsCameraOff(false);
    setDurationSeconds(0);
  }, []);

  // Call duration clock while connected
  useEffect(() => {
    if (stage !== 'connected') return;
    const timer = window.setInterval(() => {
      setDurationSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [stage]);

  // Fetch LiveKit calling availability when authenticated
  useEffect(() => {
    if (!firebaseUser?.uid || !firebaseUser.emailVerified) {
      setCallingEnabled(false);
      return;
    }
    let cancelled = false;
    fetchCallingStatus()
      .then((res) => {
        if (cancelled) return;
        setCallingEnabled(res.enabled);
        if (res.reason) {
          setCallingDisabledReason(res.reason);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCallingEnabled(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [firebaseUser?.uid, firebaseUser?.emailVerified]);

  // Listen for incoming ringing calls (only active when calling is enabled)
  useEffect(() => {
    if (!firebaseUser?.uid || !callingEnabled) return;
    const unsub = subscribeIncomingCalls(firebaseUser.uid, (calls) => {
      const incomingRinging = calls.find(
        (c) => c.calleeId === firebaseUser.uid && c.status === 'ringing'
      );
      if (incomingRinging && stage === 'idle') {
        setActiveCall(incomingRinging);
        setStage('ringing_incoming');
      }
    });
    return () => unsub();
  }, [firebaseUser?.uid, callingEnabled, stage]);

  const acquireLocalMedia = useCallback(
    async (callType: CallType, audioId?: string, videoId?: string): Promise<MediaStream> => {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: audioId ? { deviceId: { exact: audioId } } : true,
        video:
          callType === 'video'
            ? videoId
              ? { deviceId: { exact: videoId } }
              : { width: { ideal: 1280 }, height: { ideal: 720 } }
            : false,
      });
      localStreamRef.current = stream;
      setLocalStream(stream);
      setIsMuted(false);
      setIsCameraOff(callType === 'audio');
      await refreshDevices();
      return stream;
    },
    [refreshDevices]
  );

  const connectLiveKitRoom = useCallback(
    async (url: string, token: string, callType: CallType) => {
      setTransportMode('livekit');
      const room = new Room({ adaptiveStream: true, dynacast: true });
      roomRef.current = room;

      const remote = new MediaStream();
      setRemoteStream(remote);

      room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
        remote.addTrack(track.mediaStreamTrack);
        setRemoteStream(new MediaStream(remote.getTracks()));
      });

      room.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
        remote.removeTrack(track.mediaStreamTrack);
        setRemoteStream(new MediaStream(remote.getTracks()));
      });

      room.on(RoomEvent.Reconnecting, () => setStage('reconnecting'));
      room.on(RoomEvent.Reconnected, () => setStage('connected'));
      room.on(RoomEvent.Disconnected, () => {
        cleanupMediaAndPeer();
        setActiveCall(null);
        setStage('idle');
      });

      await room.connect(url, token);
      await room.localParticipant.setMicrophoneEnabled(true);
      if (callType === 'video') {
        await room.localParticipant.setCameraEnabled(true);
      }

      const localTracks = new MediaStream();
      for (const pub of room.localParticipant.trackPublications.values()) {
        if (pub.track?.mediaStreamTrack) {
          localTracks.addTrack(pub.track.mediaStreamTrack);
        }
      }
      localStreamRef.current = localTracks;
      setLocalStream(localTracks);
      setStage('connected');
      await refreshDevices();
    },
    [cleanupMediaAndPeer, refreshDevices]
  );

  const setupWebRtcPeer = useCallback(
    async (
      callId: string,
      role: 'caller' | 'callee',
      callType: CallType,
      iceServers: RTCIceServer[]
    ): Promise<RTCPeerConnection> => {
      setTransportMode('webrtc');
      const stream = await acquireLocalMedia(callType, selectedAudioInputId, selectedVideoInputId);
      const pc = new RTCPeerConnection({ iceServers });
      pcRef.current = pc;

      for (const track of stream.getTracks()) {
        pc.addTrack(track, stream);
      }

      const remote = new MediaStream();
      setRemoteStream(remote);

      pc.ontrack = (event) => {
        for (const track of event.streams[0]?.getTracks() || [event.track]) {
          if (!remote.getTracks().some((t) => t.id === track.id)) {
            remote.addTrack(track);
          }
        }
        setRemoteStream(new MediaStream(remote.getTracks()));
      };

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          void appendIceCandidate(callId, role, JSON.stringify(event.candidate.toJSON()));
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          setStage('connected');
        } else if (pc.connectionState === 'connecting') {
          setStage('connecting');
        } else if (pc.connectionState === 'disconnected') {
          setStage('reconnecting');
        } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          void updateCallStatus(callId, 'ended');
          cleanupMediaAndPeer();
          setActiveCall(null);
          setStage('idle');
        }
      };

      return pc;
    },
    [acquireLocalMedia, cleanupMediaAndPeer, selectedAudioInputId, selectedVideoInputId]
  );

  const watchCallSession = useCallback(
    (callId: string, role: 'caller' | 'callee') => {
      callSessionUnsubRef.current?.();
      callSessionUnsubRef.current = subscribeCallSession(callId, async (session) => {
        if (!session) return;
        setActiveCall(session);

        if (session.status === 'ended' || session.status === 'rejected' || session.status === 'missed') {
          cleanupMediaAndPeer();
          setActiveCall(null);
          setStage('idle');
          return;
        }

        const pc = pcRef.current;
        if (!pc) return;

        if (role === 'caller' && session.status === 'active' && session.answerSdp && !answerAppliedRef.current) {
          answerAppliedRef.current = true;
          setStage('connecting');
          await pc.setRemoteDescription(new RTCSessionDescription(JSON.parse(session.answerSdp)));
        }

        const remoteCandidates =
          role === 'caller' ? session.calleeIceCandidates : session.callerIceCandidates;
        for (const raw of remoteCandidates || []) {
          if (appliedCandidatesRef.current.has(raw)) continue;
          appliedCandidatesRef.current.add(raw);
          try {
            if (pc.remoteDescription) {
              await pc.addIceCandidate(new RTCIceCandidate(JSON.parse(raw)));
            }
          } catch {
            // Ignore race before remoteDescription settles
          }
        }
      });
    },
    [cleanupMediaAndPeer]
  );

  const startCall = useCallback(
    async (chatId: string, calleeUid: string, callType: CallType) => {
      if (!firebaseUser) return;
      if (!callingEnabled) {
        setCallError(callingDisabledReason);
        return;
      }
      setCallError(null);
      const callId = makeCallId();
      const roomName = `room_${callId}`;

      try {
        setStage('ringing_outgoing');
        const tokenResp = await fetchCallToken(chatId, roomName, callType);

        if (tokenResp.mode === 'livekit' && tokenResp.token && tokenResp.url) {
          await createCallSession({
            callId,
            chatId,
            callerId: firebaseUser.uid,
            calleeId: calleeUid,
            callType,
            roomName,
          });
          watchCallSession(callId, 'caller');
          await connectLiveKitRoom(tokenResp.url, tokenResp.token, callType);
          return;
        }

        const pc = await setupWebRtcPeer(
          callId,
          'caller',
          callType,
          tokenResp.iceServers as RTCIceServer[]
        );
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);

        await createCallSession({
          callId,
          chatId,
          callerId: firebaseUser.uid,
          calleeId: calleeUid,
          callType,
          roomName,
          offerSdp: JSON.stringify(offer),
        });
        await updateCallOffer(callId, JSON.stringify(offer));
        watchCallSession(callId, 'caller');
      } catch (err) {
        cleanupMediaAndPeer();
        setActiveCall(null);
        setStage('idle');
        setCallError(err instanceof Error ? err.message : 'Unable to start call. Check microphone/camera permissions.');
      }
    },
    [callingDisabledReason, callingEnabled, cleanupMediaAndPeer, connectLiveKitRoom, firebaseUser, setupWebRtcPeer, watchCallSession]
  );

  const acceptCall = useCallback(async () => {
    if (!activeCall) return;
    if (!callingEnabled) {
      setCallError(callingDisabledReason);
      return;
    }
    setCallError(null);
    setStage('connecting');

    try {
      const tokenResp = await fetchCallToken(
        activeCall.chatId,
        activeCall.roomName,
        activeCall.callType
      );

      if (tokenResp.mode === 'livekit' && tokenResp.token && tokenResp.url) {
        await acceptCallSession(activeCall.id, '');
        watchCallSession(activeCall.id, 'callee');
        await connectLiveKitRoom(tokenResp.url, tokenResp.token, activeCall.callType);
        return;
      }

      const pc = await setupWebRtcPeer(
        activeCall.id,
        'callee',
        activeCall.callType,
        tokenResp.iceServers as RTCIceServer[]
      );

      if (activeCall.offerSdp) {
        await pc.setRemoteDescription(
          new RTCSessionDescription(JSON.parse(activeCall.offerSdp))
        );
      }

      for (const raw of activeCall.callerIceCandidates || []) {
        if (!appliedCandidatesRef.current.has(raw)) {
          appliedCandidatesRef.current.add(raw);
          await pc.addIceCandidate(new RTCIceCandidate(JSON.parse(raw)));
        }
      }

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await acceptCallSession(activeCall.id, JSON.stringify(answer));
      watchCallSession(activeCall.id, 'callee');
    } catch (err) {
      await updateCallStatus(activeCall.id, 'ended');
      cleanupMediaAndPeer();
      setActiveCall(null);
      setStage('idle');
      setCallError(err instanceof Error ? err.message : 'Unable to accept call.');
    }
  }, [activeCall, callingDisabledReason, callingEnabled, cleanupMediaAndPeer, connectLiveKitRoom, setupWebRtcPeer, watchCallSession]);

  const rejectCall = useCallback(async () => {
    if (!activeCall) return;
    await updateCallStatus(activeCall.id, 'rejected');
    cleanupMediaAndPeer();
    setActiveCall(null);
    setStage('idle');
  }, [activeCall, cleanupMediaAndPeer]);

  const endCall = useCallback(async () => {
    if (activeCall) {
      await updateCallStatus(activeCall.id, 'ended');
    }
    cleanupMediaAndPeer();
    setActiveCall(null);
    setStage('idle');
  }, [activeCall, cleanupMediaAndPeer]);

  const toggleMute = useCallback(() => {
    const next = !isMuted;
    setIsMuted(next);
    if (roomRef.current) {
      void roomRef.current.localParticipant.setMicrophoneEnabled(!next);
    }
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getAudioTracks()) {
        track.enabled = !next;
      }
    }
  }, [isMuted]);

  const toggleCamera = useCallback(() => {
    const next = !isCameraOff;
    setIsCameraOff(next);
    if (roomRef.current) {
      void roomRef.current.localParticipant.setCameraEnabled(!next);
    }
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getVideoTracks()) {
        track.enabled = !next;
      }
    }
  }, [isCameraOff]);

  const switchAudioInput = useCallback(async (deviceId: string) => {
    setSelectedAudioInputId(deviceId);
    if (roomRef.current) {
      await roomRef.current.switchActiveDevice('audioinput', deviceId);
      return;
    }
    if (pcRef.current && localStreamRef.current) {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        audio: { deviceId: { exact: deviceId } },
      });
      const newTrack = nextStream.getAudioTracks()[0];
      const sender = pcRef.current.getSenders().find((s) => s.track?.kind === 'audio');
      if (sender && newTrack) {
        await sender.replaceTrack(newTrack);
      }
      for (const old of localStreamRef.current.getAudioTracks()) {
        old.stop();
        localStreamRef.current.removeTrack(old);
      }
      if (newTrack) localStreamRef.current.addTrack(newTrack);
      setLocalStream(new MediaStream(localStreamRef.current.getTracks()));
    }
  }, []);

  const switchVideoInput = useCallback(async (deviceId: string) => {
    setSelectedVideoInputId(deviceId);
    if (roomRef.current) {
      await roomRef.current.switchActiveDevice('videoinput', deviceId);
      return;
    }
    if (pcRef.current && localStreamRef.current) {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        video: { deviceId: { exact: deviceId } },
      });
      const newTrack = nextStream.getVideoTracks()[0];
      const sender = pcRef.current.getSenders().find((s) => s.track?.kind === 'video');
      if (sender && newTrack) {
        await sender.replaceTrack(newTrack);
      }
      for (const old of localStreamRef.current.getVideoTracks()) {
        old.stop();
        localStreamRef.current.removeTrack(old);
      }
      if (newTrack) localStreamRef.current.addTrack(newTrack);
      setLocalStream(new MediaStream(localStreamRef.current.getTracks()));
    }
  }, []);

  const switchAudioOutput = useCallback(async (deviceId: string) => {
    setSelectedAudioOutputId(deviceId);
    if (roomRef.current) {
      await roomRef.current.switchActiveDevice('audiooutput', deviceId);
    }
  }, []);

  useEffect(() => {
    return () => {
      cleanupMediaAndPeer();
    };
  }, [cleanupMediaAndPeer]);

  return (
    <CallContext.Provider
      value={{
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
        callingEnabled,
        callingDisabledReason,
        startCall,
        acceptCall,
        rejectCall,
        endCall,
        toggleMute,
        toggleCamera,
        switchAudioInput,
        switchVideoInput,
        switchAudioOutput,
        clearCallError: () => setCallError(null),
      }}
    >
      {children}
    </CallContext.Provider>
  );
}

export function useCall(): CallContextValue {
  const ctx = useContext(CallContext);
  if (!ctx) throw new Error('useCall must be used inside CallProvider');
  return ctx;
}
