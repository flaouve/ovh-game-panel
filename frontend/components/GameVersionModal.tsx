import { useRef } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, X } from 'lucide-react';
import { AppButton } from '../src/ui/components';
import { useBodyScrollLock } from '../src/ui/utils/useBodyScrollLock';
import { useFocusTrap } from '../src/ui/utils/useFocusTrap';
import type { OvhcloudImage } from '../utils/ovhcloudCatalog';

const MC_SERVER_TYPES: { key: string; label: string; desc: string; isPal?: boolean }[] = [
  {
    key: 'pal-minecraft',
    label: 'Pal Multi-Engine',
    desc: 'Purpur, Leaf, Leaves, Paper, Folia, Velocity, Vanilla & Custom (Modrinth + plugin scripts)',
    isPal: true,
  },
  { key: 'vanilla', label: 'Java Edition', desc: 'Official vanilla Minecraft server' },
  { key: 'bedrock', label: 'Bedrock Edition', desc: 'Cross-play for mobile, console & Windows' },
  { key: 'paper', label: 'Paper', desc: 'High-performance fork with plugin support' },
  { key: 'fabric', label: 'Fabric', desc: 'Lightweight, modern modding toolchain' },
  { key: 'neoforge', label: 'NeoForge', desc: 'Community-driven Forge successor' },
  { key: 'forge', label: 'Forge', desc: 'Classic mod loader ecosystem' },
];

const SCPSL_SERVER_TYPES: { key: string; label: string; desc: string }[] = [
  { key: 'scp-sl', label: 'Vanilla', desc: 'Official vanilla SCP:SL dedicated server' },
  { key: 'scp-sl-exiled', label: 'EXILED', desc: 'Modded server with EXILED plugin framework' },
];

function getMcServerType(imageId: string): string {
  if (imageId === 'pal-minecraft') return 'pal-minecraft';
  if (imageId.includes('paper')) return 'paper';
  if (imageId.includes('java-edition')) return 'vanilla';
  if (imageId.includes('fabric')) return 'fabric';
  if (imageId.includes('neoforge')) return 'neoforge'; // must stay ABOVE 'forge'
  if (imageId.includes('forge')) return 'forge';
  if (imageId.includes('bedrock')) return 'bedrock';
  return 'unknown';
}

interface GameVersionModalProps {
  images: OvhcloudImage[];
  onSelect: (image: OvhcloudImage) => void;
  onClose: () => void;
}

export function GameVersionModal({ images, onSelect, onClose }: GameVersionModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useBodyScrollLock(true);
  useFocusTrap(true, dialogRef, { onEscape: onClose });

  const isScpSl = images.length > 0 && images.every((img) => img.family === 'scp-sl');
  const title = isScpSl ? 'SCP: Secret Laboratory' : 'Minecraft';
  const subtitle = isScpSl ? 'Select edition (Vanilla or EXILED)' : 'Select server type';

  const options = isScpSl
    ? SCPSL_SERVER_TYPES.filter((t) => images.some((img) => img.imageId === t.key)).map((t) => ({
        ...t,
        image: images.find((img) => img.imageId === t.key)!,
      }))
    : MC_SERVER_TYPES.filter((t) => images.some((img) => getMcServerType(img.imageId) === t.key)).map((t) => ({
        ...t,
        image: images.filter((img) => getMcServerType(img.imageId) === t.key)[0],
      }));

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
        aria-labelledby="game-version-modal-title"
        tabIndex={-1}
        className="pal-island pal-modal-pop w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-3xl focus:outline-none"
      >
        <div className="flex items-start justify-between border-b border-[var(--pal-border)] px-6 py-5">
          <div>
            <h3
              id="game-version-modal-title"
              className="flex items-center gap-2.5 text-xl font-bold tracking-tight text-[var(--pal-text)]"
            >
              {isScpSl && (
                <img
                  src="/pal-icon.png"
                  alt="Pal Game Images"
                  className="h-7 w-7 rounded-lg object-contain"
                />
              )}
              <span>{title}</span>
            </h3>
            <p className="mt-0.5 text-sm text-[var(--pal-text-muted)]">
              {subtitle}
            </p>
          </div>
          <AppButton
            tone="ghost"
            onClick={onClose}
            aria-label="Close"
            className="rounded-xl p-1.5 text-[var(--pal-text-muted)] transition-colors hover:bg-[var(--pal-elevated)] hover:text-[#dc2626] dark:hover:text-[#f87171]"
          >
            <X className="h-4 w-4" />
          </AppButton>
        </div>

        <div className="px-6 py-5">
          <div className="grid grid-cols-1 gap-2.5">
            {options.map(({ key, label, desc, image }) => {
              const showPalBadge = !isScpSl && key === 'pal-minecraft';
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onSelect(image)}
                  className="pal-card-lift group flex w-full cursor-pointer items-center gap-3 rounded-2xl border border-[var(--pal-border)] bg-[var(--pal-elevated)]/65 px-4 py-3.5 text-left transition-colors hover:border-[var(--pal-accent)] hover:bg-[var(--pal-accent-soft)]"
                >
                  {showPalBadge && (
                    <img
                      src="/pal-icon.png"
                      alt="Pal Game Images"
                      className="h-7 w-7 flex-shrink-0 rounded-lg object-contain"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-[var(--pal-text)]">{label}</p>
                    <p className="mt-0.5 text-xs text-[var(--pal-text-muted)]">{desc}</p>
                  </div>
                  <ArrowRight className="h-4 w-4 flex-shrink-0 text-[var(--pal-text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--pal-accent-text)]" />
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
