import { useRef } from 'react';
import { AlertTriangle, HardDrive, Layers, X } from 'lucide-react';
import { AppButton } from '../../src/ui/components';
import { useBodyScrollLock } from '../../src/ui/utils/useBodyScrollLock';
import { useFocusTrap } from '../../src/ui/utils/useFocusTrap';

interface BackupMethodChoiceModalProps {
  open: boolean;
  modalBg: string;
  borderColor: string;
  textPrimary: string;
  textSecondary: string;
  hoverBg: string;
  backupNowLoading: boolean;
  onClose: () => void;
  onSelectNative: () => void;
  onSelectFullSnapshot: () => void;
}

export function BackupMethodChoiceModal({
  open,
  modalBg,
  borderColor,
  textPrimary,
  textSecondary,
  hoverBg,
  backupNowLoading,
  onClose,
  onSelectNative,
  onSelectFullSnapshot,
}: BackupMethodChoiceModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useBodyScrollLock(open);
  useFocusTrap(open, dialogRef, {
    onEscape: () => {
      if (!backupNowLoading) onClose();
    },
  });

  if (!open) return null;

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-[60]">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="backup-method-choice-title"
        tabIndex={-1}
        className={`${modalBg} border ${borderColor} rounded-lg shadow-xl max-w-lg w-full p-6 focus:outline-none`}
      >
        <div className="flex items-start justify-between gap-3 mb-4">
          <div>
            <h3 id="backup-method-choice-title" className={`text-lg font-semibold ${textPrimary}`}>
              Choose backup method
            </h3>
            <p className={`text-sm ${textSecondary} mt-1`}>
              Keep the default game backup or try a full container snapshot.
            </p>
          </div>
          <AppButton
            type="button"
            onClick={onClose}
            disabled={backupNowLoading}
            className={`p-2 rounded ${hoverBg} transition-colors ${textSecondary} hover:text-red-400 disabled:opacity-50`}
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </AppButton>
        </div>

        <div className="space-y-3">
          <button
            type="button"
            disabled={backupNowLoading}
            onClick={onSelectNative}
            className={`w-full text-left p-4 rounded-lg border ${borderColor} ${hoverBg} transition-colors disabled:opacity-50 flex items-start gap-3`}
          >
            <div className="p-2 rounded-md bg-[var(--pal-accent-soft)] text-[var(--pal-accent-text)] flex-shrink-0">
              <HardDrive className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className={`font-medium text-sm ${textPrimary}`}>Standard game backup</span>
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--pal-accent-soft)] text-[var(--pal-accent-text)] font-medium">
                  Default
                </span>
              </div>
              <p className={`text-xs ${textSecondary} mt-1`}>
                Uses the built-in backup method for this game. Faster and smaller on disk, with native restore support where available.
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={backupNowLoading}
            onClick={onSelectFullSnapshot}
            className={`w-full text-left p-4 rounded-lg border ${borderColor} ${hoverBg} transition-colors disabled:opacity-50 flex items-start gap-3`}
          >
            <div className="p-2 rounded-md bg-amber-500/10 text-amber-400 flex-shrink-0">
              <Layers className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className={`font-medium text-sm ${textPrimary}`}>Full snapshot (Image + Data)</span>
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400 font-medium">
                  Experimental
                </span>
              </div>
              <p className={`text-xs ${textSecondary} mt-1`}>
                Commits and exports the entire container image plus all mounted data folders (excluding backups) and metadata.
              </p>
              <div className="mt-2 flex items-center gap-1.5 text-[11px] text-amber-400">
                <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
                <span>Uses significantly more disk space and takes longer to complete.</span>
              </div>
            </div>
          </button>
        </div>

        <div className="mt-6 flex items-center justify-end">
          <AppButton
            type="button"
            tone="neutral"
            onClick={onClose}
            disabled={backupNowLoading}
            className="rounded px-4 py-2 text-sm disabled:opacity-60"
          >
            Cancel
          </AppButton>
        </div>
      </div>
    </div>
  );
}
