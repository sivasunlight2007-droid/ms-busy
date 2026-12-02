import { useState } from 'react';
import type { PresenceStatus } from '../../../shared/types';
import { getSafeHttpUrl } from '../../utils/urlSafety';

interface AvatarProps {
  name: string;
  src?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  presence?: PresenceStatus;
  isGroup?: boolean;
}

const SIZE_CLASSES = {
  sm: 'w-8 h-8 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-12 h-12 text-base',
  xl: 'w-16 h-16 text-lg',
};

const PRESENCE_DOT_CLASSES: Record<Exclude<PresenceStatus, 'offline'>, string> = {
  online: 'bg-emerald-400',
  away: 'bg-amber-400',
  busy: 'bg-rose-400',
};

export function Avatar({ name, src, size = 'md', presence, isGroup = false }: AvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const safeSrc = getSafeHttpUrl(src);

  const initials = (name || 'M')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');

  return (
    <div className={`relative shrink-0 inline-flex items-center justify-center select-none ${SIZE_CLASSES[size]}`}>
      {safeSrc && !imgFailed ? (
        <img
          src={safeSrc}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className={`w-full h-full object-cover border border-white/10 ${
            isGroup ? 'rounded-xl' : 'rounded-full'
          }`}
        />
      ) : (
        <div
          className={`w-full h-full flex items-center justify-center font-display font-semibold tracking-tight border border-white/10 ${
            isGroup
              ? 'rounded-xl bg-violet-500/15 text-violet-300'
              : 'rounded-full bg-[#1C1C2B] text-[#E4E4EE]'
          }`}
        >
          {initials || 'M'}
        </div>
      )}

      {presence && presence !== 'offline' && !isGroup && (
        <span
          title={presence}
          aria-label={`Status: ${presence}`}
          className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full ring-2 ring-[#0E0E15] ${PRESENCE_DOT_CLASSES[presence]}`}
        />
      )}
    </div>
  );
}
