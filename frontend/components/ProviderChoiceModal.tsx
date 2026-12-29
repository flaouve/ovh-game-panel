import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, X } from 'lucide-react';
import { AppButton } from '../src/ui/components';
import { useBodyScrollLock } from '../src/ui/utils/useBodyScrollLock';
import { useFocusTrap } from '../src/ui/utils/useFocusTrap';
import { ProviderLogo } from './gameServersTable/ProviderBadge';
import type { LinuxGsmGame } from '../utils/linuxGsmCatalog';

interface ProviderChoiceModalProps {
  gameName: string;
  lgsmGames: LinuxGsmGame[];
  lgsmFlags?: Record<string, { steamCred: boolean; gameCopy: boolean }>;
  primaryProvider?: 'ovhcloud' | 'pal';
  onSelectOvh: () => void;
  onSelectLgsm: (game: LinuxGsmGame) => void;
  onClose: () => void;
}

export function ProviderChoiceModal({
  gameName,
  lgsmGames,
  lgsmFlags,
  primaryProvider = 'ovhcloud',
  onSelectOvh,
  onSelectLgsm,
  onClose,
}: ProviderChoiceModalProps) {
  const [showLgsmVariants, setShowLgsmVariants] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  useBodyScrollLock(true);
  useFocusTrap(true, dialogRef, { onEscape: onClose });

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/55 p-4 backdrop-blur-[3px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="provider-choice-modal-title"
        tabIndex={-1}
        className="pal-island pal-modal-pop w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-3xl focus:outline-none"
      >
        <div className="flex items-start justify-between border-b border-[var(--pal-border)] px-6 py-5">
          <div>
            <h3
              id="provider-choice-modal-title"
              className="text-xl font-bold tracking-tight text-[var(--pal-text)]"
            >
              {gameName}
            </h3>
            <p className="mt-0.5 text-sm text-[var(--pal-text-muted)]">
              {showLgsmVariants ? 'Select a LinuxGSM variant' : 'Choose image provider'}
            </p>
          </div>
          <AppButton
            tone="ghost"
            onClick={onClose}
            className="rounded-xl p-1.5 text-[var(--pal-text-muted)] transition-colors hover:bg-[var(--pal-elevated)] hover:text-[#dc2626] dark:hover:text-[#f87171]"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </AppButton>
        </div>

        <div className="px-6 py-5">
          {!showLgsmVariants ? (
            <div className="grid grid-cols-1 gap-3">
              <button
                type="button"
                onClick={onSelectOvh}
                className="pal-card-lift group flex w-full cursor-pointer items-center gap-4 rounded-2xl border border-[var(--pal-border)] bg-[var(--pal-elevated)]/65 px-4 py-4 text-left transition-colors hover:border-[var(--pal-accent)] hover:bg-[var(--pal-accent-soft)]"
              >
                <div className="flex w-16 flex-shrink-0 items-center justify-center rounded-xl bg-[var(--pal-card)] p-2 shadow-sm">
                  <ProviderLogo provider={primaryProvider} height={primaryProvider === 'pal' ? 26 : 20} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-[var(--pal-text)]">
                    {primaryProvider === 'pal' ? 'Pal Game Images' : 'OVHcloud'}
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--pal-text-muted)]">
                    {primaryProvider === 'pal'
                      ? 'Custom pre-configured game image'
                      : 'Official pre-configured game image'}
                  </p>
                </div>
                <ArrowRight className="h-4 w-4 flex-shrink-0 text-[var(--pal-text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--pal-accent-text)]" />
              </button>

              <button
                type="button"
                onClick={() => {
                  if (lgsmGames.length === 1) {
                    onSelectLgsm(lgsmGames[0]);
                  } else {
                    setShowLgsmVariants(true);
                  }
                }}
                className="pal-card-lift group flex w-full cursor-pointer items-center gap-4 rounded-2xl border border-[var(--pal-border)] bg-[var(--pal-elevated)]/65 px-4 py-4 text-left transition-colors hover:border-[var(--pal-accent)] hover:bg-[var(--pal-accent-soft)]"
              >
                <div className="flex w-16 flex-shrink-0 items-center justify-center rounded-xl bg-[var(--pal-card)] p-2 shadow-sm">
                  <ProviderLogo provider="linuxgsm" height={26} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-[var(--pal-text)]">LinuxGSM</p>
                  <p className="mt-0.5 text-xs text-[var(--pal-text-muted)]">
                    {lgsmGames.length > 1
                      ? `Community LinuxGSM (${lgsmGames.length} variants)`
                      : 'Community LinuxGSM image'}
                  </p>
                </div>
                <ArrowRight className="h-4 w-4 flex-shrink-0 text-[var(--pal-text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--pal-accent-text)]" />
              </button>
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setShowLgsmVariants(false)}
                className="mb-3 inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-[var(--pal-text-muted)] transition-colors hover:bg-[var(--pal-elevated)] hover:text-[var(--pal-text)]"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Back to providers
              </button>
              <div className="grid grid-cols-1 gap-2.5">
                {lgsmGames.map((game) => (
                  <button
                    key={game.shortname}
                    type="button"
                    onClick={() => onSelectLgsm(game)}
                    className="pal-card-lift group flex w-full cursor-pointer items-center gap-3 rounded-2xl border border-[var(--pal-border)] bg-[var(--pal-elevated)]/65 px-4 py-3.5 text-left transition-colors hover:border-[var(--pal-accent)] hover:bg-[var(--pal-accent-soft)]"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-[var(--pal-text)]">{game.gamename}</p>
                      {(lgsmFlags?.[game.shortname]?.steamCred || lgsmFlags?.[game.shortname]?.gameCopy) && (
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {lgsmFlags?.[game.shortname]?.steamCred && (
                            <span className="inline-flex items-center rounded-md border border-[var(--pal-border)] bg-[var(--pal-card)] px-2 py-0.5 text-[10px] font-semibold text-[var(--pal-text-muted)]">
                              Steam login required
                            </span>
                          )}
                          {lgsmFlags?.[game.shortname]?.gameCopy && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-[var(--pal-carrot)]/40 bg-[var(--pal-carrot-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--pal-carrot)]">
                              Own on Steam
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    <ArrowRight className="h-4 w-4 flex-shrink-0 text-[var(--pal-text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--pal-accent-text)]" />
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
