import {
  getDownloadURL,
  ref,
  uploadBytesResumable,
  type UploadTask,
} from 'firebase/storage';
import { storage } from '../config/firebase';
import type { MessageType } from '../../shared/types';
import { ALLOWED_MEDIA_MIME_TYPES, SCHEMA_LIMITS } from '../../shared/validation/schemas';

export interface MediaUploadResult {
  url: string;
  storagePath: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  messageType: MessageType;
}

export function classifyMediaMessageType(mimeType: string): MessageType {
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType.startsWith('video/')) return 'video';
  if (mimeType.startsWith('audio/')) return 'audio';
  return 'document';
}

export function validateChatMediaFile(file: File): string | null {
  if (file.size <= 0) {
    return 'Selected file is empty.';
  }
  if (file.size > SCHEMA_LIMITS.MEDIA_MAX_BYTES) {
    return 'File exceeds the 25 MB upload limit.';
  }
  if (!(ALLOWED_MEDIA_MIME_TYPES as readonly string[]).includes(file.type)) {
    return `Unsupported file type (${file.type || 'unknown'}). Allowed: images, video, audio, PDF, TXT, ZIP, DOCX, XLSX.`;
  }
  return null;
}

export function validateAvatarFile(file: File): string | null {
  if (file.size <= 0) return 'Selected image is empty.';
  if (file.size > SCHEMA_LIMITS.AVATAR_MAX_BYTES) return 'Avatar must be 5 MB or smaller.';
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
    return 'Avatar must be JPG, PNG, WebP, or GIF.';
  }
  return null;
}

export interface ActiveUploadHandle {
  task: UploadTask;
  promise: Promise<MediaUploadResult>;
}

export function uploadChatMedia(
  chatId: string,
  uploaderUid: string,
  file: File,
  onProgress: (percent: number) => void
): ActiveUploadHandle {
  const validationError = validateChatMediaFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const safeName = file.name.replace(/[^a-zA-Z0-9._\-]/g, '_').slice(0, 120);
  const storagePath = `chats/${chatId}/${uploaderUid}/${Date.now()}_${safeName}`;
  const storageRef = ref(storage, storagePath);

  const task = uploadBytesResumable(storageRef, file, {
    contentType: file.type,
  });

  const promise = new Promise<MediaUploadResult>((resolve, reject) => {
    task.on(
      'state_changed',
      (snapshot) => {
        const pct = snapshot.totalBytes > 0
          ? Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100)
          : 0;
        onProgress(pct);
      },
      (err) => {
        reject(new Error(err.message || 'Upload interrupted or failed.'));
      },
      async () => {
        try {
          const url = await getDownloadURL(task.snapshot.ref);
          resolve({
            url,
            storagePath,
            fileName: file.name.slice(0, SCHEMA_LIMITS.MEDIA_FILENAME_MAX),
            mimeType: file.type,
            sizeBytes: file.size,
            messageType: classifyMediaMessageType(file.type),
          });
        } catch (err) {
          reject(err);
        }
      }
    );
  });

  return { task, promise };
}

export async function uploadUserAvatar(uid: string, file: File): Promise<string> {
  const err = validateAvatarFile(file);
  if (err) throw new Error(err);

  const ext = file.name.split('.').pop()?.replace(/[^a-zA-Z0-9]/g, '') || 'jpg';
  const storageRef = ref(storage, `avatars/${uid}/avatar_${Date.now()}.${ext}`);
  const task = uploadBytesResumable(storageRef, file, { contentType: file.type });

  return new Promise<string>((resolve, reject) => {
    task.on(
      'state_changed',
      undefined,
      (error) => reject(error),
      async () => {
        try {
          const url = await getDownloadURL(task.snapshot.ref);
          resolve(url);
        } catch (error) {
          reject(error);
        }
      }
    );
  });
}
