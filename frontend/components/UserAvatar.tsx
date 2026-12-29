import { useEffect, useState } from 'react';
import { apiClient } from '../utils/api';
import { isInternalAvatarUrl, resolveAvatarDisplayUrl } from '../utils/avatarHelpers';

interface UserAvatarProps {
  username?: string | null;
  avatarUrl?: string | null;
  sizeClassName?: string;
  textClassName?: string;
  className?: string;
}

export function UserAvatar({
  username,
  avatarUrl,
  sizeClassName = 'h-9 w-9',
  textClassName = 'text-sm',
  className = '',
}: UserAvatarProps) {
  const safeUrl = resolveAvatarDisplayUrl(avatarUrl);
  const needsAuthFetch = isInternalAvatarUrl(safeUrl);
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(needsAuthFetch ? null : safeUrl);
  const [imgFailed, setImgFailed] = useState(false);
  const initial = (username || '?').trim().charAt(0).toUpperCase() || '?';

  useEffect(() => {
    setImgFailed(false);

    if (!safeUrl) {
      setResolvedSrc(null);
      return;
    }

    if (!needsAuthFetch) {
      setResolvedSrc(safeUrl);
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;

    apiClient
      .fetchAvatarBlob(safeUrl)
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setResolvedSrc(objectUrl);
      })
      .catch(() => {
        if (!cancelled) {
          setResolvedSrc(null);
          setImgFailed(true);
        }
      });

    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [safeUrl, needsAuthFetch]);

  const showImage = Boolean(resolvedSrc && !imgFailed);

  return (
    <div
      className={`gp-user-avatar relative flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--pal-sidebar-active-border)] bg-[var(--pal-accent-soft)] font-semibold text-[var(--pal-accent-text)] ${sizeClassName} ${textClassName} ${className}`}
    >
      {showImage ? (
        <img
          src={resolvedSrc!}
          alt={`${username || 'User'} avatar`}
          className="h-full w-full object-cover"
          onError={() => setImgFailed(true)}
          draggable={false}
        />
      ) : (
        <span aria-hidden="true">{initial}</span>
      )}
    </div>
  );
}
