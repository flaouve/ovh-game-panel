import { Plus } from 'lucide-react';
import type { GameServer } from '../../types/gameServer';
import { GameServerCard, type GameServerCardActions } from './GameServerCard';

interface GameServersGridProps extends GameServerCardActions {
  filteredAndSortedServers: GameServer[];
  canOpenInstallModal: boolean;
  canInstall: boolean;
  onOpenInstallModal?: () => void;
}

export function GameServersGrid({
  filteredAndSortedServers,
  canOpenInstallModal,
  canInstall,
  onOpenInstallModal,
  ...cardActions
}: GameServersGridProps) {
  return (
    <div className="gp-game-servers-grid space-y-3 pb-4 md:pb-6">
      {filteredAndSortedServers.length === 0 && (
        <div className="rounded-2xl border border-dashed border-[var(--pal-border-strong)] bg-[var(--pal-input)] p-6 text-center">
          <p className="text-sm text-[var(--pal-text-muted)]">No game servers yet.</p>
          <p className="mt-1 text-xs text-[var(--pal-text-muted)]/80">Use “Add Game Server” to install your first one.</p>
        </div>
      )}

      <div
        className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4"
        role="list"
      >
        {filteredAndSortedServers.map((server) => (
          <GameServerCard key={server.id} server={server} variant="grid" {...cardActions} />
        ))}

        <button
          type="button"
          onClick={() => {
            if (!canOpenInstallModal) return;
            onOpenInstallModal?.();
          }}
          disabled={!canOpenInstallModal}
          title={canInstall ? 'Install game server' : 'Missing permission: server.install'}
          className={`pal-card-lift group flex min-h-[220px] flex-col items-center justify-center gap-2.5 rounded-2xl border-2 border-dashed p-5 font-semibold transition-all ${
            canOpenInstallModal
              ? 'cursor-pointer border-[var(--pal-border-strong)] bg-[var(--pal-accent-soft)]/70 text-[var(--pal-accent-text)] hover:border-[var(--pal-accent)] hover:bg-[var(--pal-primary-hover)] hover:text-[var(--pal-primary-foreground)]'
              : 'cursor-not-allowed border-[var(--pal-border)] bg-[var(--pal-elevated)]/40 text-[var(--pal-text-muted)]'
          }`}
        >
          <span className="inline-flex h-8 w-8 items-center justify-center text-current transition-colors">
            <Plus className="h-6 w-6 stroke-[3]" />
          </span>
          <span>Add Game Server</span>
        </button>
      </div>
    </div>
  );
}
