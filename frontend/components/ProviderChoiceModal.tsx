import { useRef, useState } from 'react';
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
  onSelectOvh: () => void;
  onSelectLgsm: (game: LinuxGsmGame) => void;
  onClose: () => void;
}

export function ProviderChoiceModal({
  gameName,
  lgsmGames,
  lgsmFlags,
  onSelectOvh,
  onSelectLgsm,
  onClose,
}: ProviderChoiceModalProps) {
  const [showLgsmVariants, setShowLgsmVariants] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  useBodyScrollLock(true);
  useFocusTrap(true, dialogRef, { onEscape: onClose });

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="provider-choice-modal-title"
        tabIndex={-1}
        className="bg-white dark:bg-gradient-to-br dark:from-[#1f2937] dark:to-[#111827] border border-gray-200 dark:border-gray-700/50 rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto focus:outline-none"
      >
        <div className="flex items-start justify-between px-6 py-5 border-b border-gray-200 dark:border-gray-700/50">
          <div>
            <h3 id="provider-choice-modal-title" className="text-xl font-bold text-gray-900 dark:text-white">{gameName}</h3>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
              {showLgsmVariants ? 'Select LinuxGSM image' : 'Choose image provider'}
            </p>
          </div>
          <AppButton
            tone="ghost"
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-400 hover:text-red-400 hover:bg-gray-100 dark:hover:bg-white/10"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </AppButton>
        </div>

        <div className="px-6 py-5">
          {!showLgsmVariants ? (
            <>
              <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-3">
                Image Provider
              </p>
              <div className="grid grid-cols-1 gap-2">
                <button
                  type="button"
                  onClick={onSelectOvh}
                  className="w-full flex items-center gap-4 px-4 py-3.5 rounded-xl border text-left transition-all border-gray-200 dark:border-gray-700/40 hover:border-gray-300 dark:hover:border-gray-600/50 bg-gp-surface-elevated"
                >
                  <div className="w-16 flex items-center justify-center flex-shrink-0">
                    <ProviderLogo provider="ovhcloud" height={20} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-gray-900 dark:text-white">OVHcloud</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400">Official OVHcloud image</p>
                  </div>
                  <ArrowRight className="w-4 h-4 flex-shrink-0 text-gray-300 dark:text-gray-600" />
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
                  className="w-full flex items-center gap-4 px-4 py-3.5 rounded-xl border text-left transition-all border-gray-200 dark:border-gray-700/40 hover:border-gray-300 dark:hover:border-gray-600/50 bg-gp-surface-elevated"
                >
                  <div className="w-16 flex items-center justify-center flex-shrink-0">
                    <ProviderLogo provider="linuxgsm" height={26} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-gray-900 dark:text-white">LinuxGSM</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      {lgsmGames.length > 1
                        ? `Community LinuxGSM (${lgsmGames.length} variants)`
                        : 'Community LinuxGSM image'}
                    </p>
                  </div>
                  <ArrowRight className="w-4 h-4 flex-shrink-0 text-gray-300 dark:text-gray-600" />
                </button>
              </div>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setShowLgsmVariants(false)}
                className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 transition-colors mb-3"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back to providers
              </button>
              <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-3">
                LinuxGSM Image
              </p>
              <div className="grid grid-cols-1 gap-2">
                {lgsmGames.map((game) => (
                  <button
                    key={game.shortname}
                    type="button"
                    onClick={() => onSelectLgsm(game)}
                    className="w-full flex items-center gap-3 px-4 py-3 rounded-xl border text-left transition-all border-gray-200 dark:border-gray-700/40 hover:border-gray-300 dark:hover:border-gray-600/50 bg-gp-surface-elevated"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-gray-900 dark:text-white">{game.gamename}</p>
                      {(lgsmFlags?.[game.shortname]?.steamCred || lgsmFlags?.[game.shortname]?.gameCopy) && (
                        <div className="flex gap-1 mt-1 flex-wrap">
                          {lgsmFlags?.[game.shortname]?.steamCred && (
                            <span className="inline-flex items-center text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-[#e8eef5] text-[#1b2838] border border-[#cdd9e5] dark:bg-[#1b2838] dark:text-[#ffffff] dark:border-[#2a475e]">
                              Steam login required
                            </span>
                          )}
                          {lgsmFlags?.[game.shortname]?.gameCopy && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-blue-500/15 text-blue-400 border border-blue-500/30">
                              Own on Steam
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    <ArrowRight className="w-4 h-4 flex-shrink-0 text-gray-300 dark:text-gray-600" />
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
