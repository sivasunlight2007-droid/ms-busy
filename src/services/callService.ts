import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  arrayUnion,
} from 'firebase/firestore';
import { db } from '../config/firebase';
import type {
  CallSession,
  CallStatus,
  CallTokenResponse,
  CallType,
  CallingStatusResponse,
} from '../../shared/types';
import { apiRequest } from './apiClient';
import { OperationType, handleFirestoreError } from './firestoreError';

export function makeCallId(): string {
  return `call_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
}

export async function fetchCallingStatus(): Promise<CallingStatusResponse> {
  return apiRequest<CallingStatusResponse>('/api/v1/calls/status');
}

export async function fetchCallToken(
  chatId: string,
  roomName: string,
  callType: CallType
): Promise<CallTokenResponse> {
  return apiRequest<CallTokenResponse>('/api/v1/calls/token', {
    method: 'POST',
    body: JSON.stringify({ chatId, roomName, callType }),
  });
}

export async function createCallSession(params: {
  callId: string;
  chatId: string;
  callerId: string;
  calleeId: string;
  callType: CallType;
  roomName: string;
  offerSdp?: string;
}): Promise<void> {
  const path = `calls/${params.callId}`;
  try {
    await setDoc(doc(db, 'calls', params.callId), {
      id: params.callId,
      chatId: params.chatId,
      callerId: params.callerId,
      calleeId: params.calleeId,
      participantIds: [params.callerId, params.calleeId],
      callType: params.callType,
      status: 'ringing',
      roomName: params.roomName,
      offerSdp: params.offerSdp || '',
      answerSdp: '',
      callerIceCandidates: [],
      calleeIceCandidates: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateCallOffer(callId: string, offerSdp: string): Promise<void> {
  const path = `calls/${callId}`;
  try {
    await updateDoc(doc(db, 'calls', callId), {
      offerSdp: offerSdp.slice(0, 20000),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function acceptCallSession(callId: string, answerSdp = ''): Promise<void> {
  const path = `calls/${callId}`;
  try {
    await updateDoc(doc(db, 'calls', callId), {
      status: 'active',
      answerSdp: answerSdp.slice(0, 20000),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function appendIceCandidate(
  callId: string,
  role: 'caller' | 'callee',
  candidateJson: string
): Promise<void> {
  const path = `calls/${callId}`;
  try {
    await updateDoc(doc(db, 'calls', callId), {
      ...(role === 'caller'
        ? { callerIceCandidates: arrayUnion(candidateJson) }
        : { calleeIceCandidates: arrayUnion(candidateJson) }),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Ignore late ICE candidates after terminal call transition
  }
}

export async function updateCallStatus(callId: string, status: CallStatus): Promise<void> {
  const path = `calls/${callId}`;
  try {
    await updateDoc(doc(db, 'calls', callId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Terminal state transitions are idempotent; ignore if already ended/rejected
  }
}

export function subscribeIncomingCalls(
  uid: string,
  onCalls: (calls: CallSession[]) => void
): () => void {
  const q = query(
    collection(db, 'calls'),
    where('participantIds', 'array-contains', uid),
    orderBy('createdAt', 'desc'),
    limit(10)
  );

  return onSnapshot(
    q,
    (snap) => {
      onCalls(snap.docs.map((d) => d.data() as CallSession));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, 'calls')
  );
}

export function subscribeCallSession(
  callId: string,
  onCall: (call: CallSession | null) => void
): () => void {
  return onSnapshot(
    doc(db, 'calls', callId),
    (snap) => {
      onCall(snap.exists() ? (snap.data() as CallSession) : null);
    },
    (error) => handleFirestoreError(error, OperationType.GET, `calls/${callId}`)
  );
}
