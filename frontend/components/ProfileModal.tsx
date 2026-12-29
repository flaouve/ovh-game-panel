import { useRef, useState } from 'react';
import { Camera, Globe, Trash2, Upload, X, AlertCircle, CheckCircle2 } from 'lucide-react';
import { apiClient } from '../utils/api';
import {
  formatAvatarMaxSize,
  isLikelyValidEmail,
  validateClientAvatarFile,
} from '../utils/avatarHelpers';
import type { AuthUser } from '../utils/permissions';
import { useBodyScrollLock } from '../src/ui/utils/useBodyScrollLock';
import { useFocusTrap } from '../src/ui/utils/useFocusTrap';
import { UserAvatar } from './UserAvatar';

interface ProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: AuthUser | null;
  onAvatarUpdated: (avatar: {
    avatarMode: 'none' | 'upload' | 'gravatar';
    avatarUrl: string | null;
    gravatarUrl: string | null;
  }) => void;
}

export function ProfileModal({
  isOpen,
  onClose,
  currentUser,
  onAvatarUpdated,
}: ProfileModalProps) {
  const modalRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [gravatarEmail, setGravatarEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useBodyScrollLock(isOpen);
  useFocusTrap(isOpen, modalRef, { onEscape: onClose });

  if (!isOpen) return null;

  const handleFileSelected = async (file: File | undefined | null) => {
    if (!file) return;
    setError(null);
    setSuccess(null);

    const validation = validateClientAvatarFile(file);
    if (!validation.ok) {
      setError(validation.error);
      return;
    }

    setBusy(true);
    try {
      const response = await apiClient.uploadMyAvatar(file);
      onAvatarUpdated(response.avatar);
      setSuccess('Profile photo updated.');
    } catch (err: any) {
      setError(err?.response?.data?.error || 'Failed to upload profile photo.');
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleGravatarSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!isLikelyValidEmail(gravatarEmail)) {
      setError('Enter a valid email address to use Gravatar.');
      return;
    }

    setBusy(true);
    try {
      const response = await apiClient.setMyGravatar(gravatarEmail.trim());
      onAvatarUpdated(response.avatar);
      setGravatarEmail('');
      setSuccess('Gravatar enabled.');
    } catch (err: any) {
      setError(err?.response?.data?.error || 'Failed to save Gravatar.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setError(null);
    setSuccess(null);
    setBusy(true);
    try {
      const response = await apiClient.deleteMyAvatar();
      onAvatarUpdated(response.avatar);
      setSuccess('Avatar removed.');
    } catch (err: any) {
      setError(err?.response?.data?.error || 'Failed to remove avatar.');
    } finally {
      setBusy(false);
    }
  };

  const hasAvatar = Boolean(currentUser?.avatarUrl);

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="pal-profile-modal-title"
        tabIndex={-1}
        className="pal-modal-pop w-full max-w-md overflow-hidden rounded-2xl border border-[var(--pal-border)] bg-[var(--pal-card)] shadow-[var(--pal-shadow-modal)] focus:outline-none"
      >
        <div className="flex items-center justify-between border-b border-[var(--pal-border)] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Camera className="h-5 w-5 text-[var(--pal-accent-text)]" />
            <h2
              id="pal-profile-modal-title"
              className="text-lg font-semibold text-[var(--pal-text)]"
            >
              Profile avatar
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile modal"
            className="cursor-pointer rounded-lg p-1.5 text-[var(--pal-text-muted)] transition-colors hover:bg-[var(--pal-elevated)] hover:text-[var(--pal-text)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 p-6">
          <div className="flex items-center gap-4 rounded-xl border border-[var(--pal-border)] bg-[var(--pal-elevated)]/60 p-4">
            <UserAvatar
              username={currentUser?.username}
              avatarUrl={currentUser?.avatarUrl}
              sizeClassName="h-16 w-16"
              textClassName="text-2xl"
              className="pal-mascot-hover"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-base font-semibold text-[var(--pal-text)]">
                {currentUser?.username || 'User'}
              </p>
              <p className="text-xs text-[var(--pal-text-muted)]">
                {currentUser?.avatarMode === 'upload'
                  ? 'Custom uploaded image'
                  : currentUser?.avatarMode === 'gravatar'
                    ? 'Linked with Gravatar'
                    : 'Using default initial'}
              </p>
              {hasAvatar && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleRemoveAvatar}
                  className="mt-2 inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-[#dc2626] transition-opacity hover:underline disabled:opacity-50 dark:text-[#f87171]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove avatar
                </button>
              )}
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-red-400/40 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-700 dark:text-red-300"
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-xl border border-[var(--pal-accent)]/40 bg-[var(--pal-accent-soft)] px-3.5 py-2.5 text-sm text-[var(--pal-accent-text)]"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{success}</span>
            </div>
          )}

          <div className="space-y-2">
            <p className="text-sm font-medium text-[var(--pal-text)]">Upload an image</p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".png,.jpg,.jpeg,.gif,.webp,image/png,image/jpeg,image/gif,image/webp"
              className="hidden"
              onChange={(e) => void handleFileSelected(e.target.files?.[0])}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
              className="pal-card-lift flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[var(--pal-border-strong)] bg-[var(--pal-input)] px-4 py-4 text-sm font-medium text-[var(--pal-text)] transition-colors hover:border-[var(--pal-accent)] hover:bg-[var(--pal-accent-soft)] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Upload className="h-4 w-4 text-[var(--pal-accent-text)]" />
              <span>{busy ? 'Saving…' : 'Choose PNG, JPG, GIF, or WebP'}</span>
            </button>
            <p className="text-xs text-[var(--pal-text-muted)]">
              Max file size: {formatAvatarMaxSize()}. Files are verified server-side.
            </p>
          </div>

          <div className="border-t border-[var(--pal-border)] pt-4">
            <form onSubmit={handleGravatarSubmit} className="space-y-2.5">
              <label
                htmlFor="pal-gravatar-email"
                className="flex items-center gap-1.5 text-sm font-medium text-[var(--pal-text)]"
              >
                <Globe className="h-4 w-4 text-[var(--pal-accent-text)]" />
                Use Gravatar
              </label>
              <div className="flex gap-2">
                <input
                  id="pal-gravatar-email"
                  type="email"
                  value={gravatarEmail}
                  onChange={(e) => {
                    setGravatarEmail(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="you@example.com"
                  className="min-w-0 flex-1 rounded-xl border border-[var(--pal-border)] bg-[var(--pal-input)] px-3 py-2 text-sm text-[var(--pal-text)] focus:border-[var(--pal-primary)] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="cursor-pointer rounded-xl bg-[var(--pal-primary)] px-4 py-2 text-sm font-semibold text-[var(--pal-primary-foreground)] transition-colors hover:bg-[var(--pal-primary-hover)] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  Save
                </button>
              </div>
              <p className="text-xs text-[var(--pal-text-muted)]">
                Only the SHA-256 hash is stored; your email address is not saved.
              </p>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
