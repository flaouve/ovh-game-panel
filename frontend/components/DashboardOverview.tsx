import { Plus, Server, Users, Activity, PowerOff } from 'lucide-react';
import { computeDashboardSummary } from '../utils/dashboardSummary';
import type { GameServer, ServerPlayers } from '../types/gameServer';

interface DashboardOverviewProps {
  username?: string;
  servers: GameServer[];
  playersByServer: Record<string, ServerPlayers>;
  canInstall: boolean;
  onOpenInstallModal: () => void;
}

export function DashboardOverview({
  username,
  servers,
  playersByServer,
  canInstall,
  onOpenInstallModal,
}: DashboardOverviewProps) {
  const summary = computeDashboardSummary(servers, playersByServer);
  const displayName = username?.trim() || 'Player';

  return (
    <section
      aria-label="Server overview"
      className="pal-view-enter relative overflow-hidden rounded-2xl border border-[var(--pal-border)] bg-[var(--pal-card)] p-5 shadow-[var(--pal-shadow-card)] sm:p-6"
    >
      <div
        aria-hidden="true"
        className="pal-ambient-orb absolute -right-12 -top-12 h-44 w-44 rounded-full bg-[var(--pal-accent)]/15 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pal-ambient-orb absolute -bottom-16 left-1/3 h-40 w-40 rounded-full bg-[var(--pal-carrot)]/10 blur-3xl"
        style={{ animationDelay: '-4s' }}
      />

      <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-4">
          <img
            src="/pal-mascot.png"
            alt="Pal mascot"
            draggable={false}
            className="pal-mascot-hover hidden h-14 w-auto select-none object-contain drop-shadow-sm sm:block"
          />
          <div>
            <h1 className="text-xl font-bold tracking-tight text-[var(--pal-text)] sm:text-2xl">
              Welcome back, {displayName}
            </h1>
            <p className="mt-0.5 text-sm text-[var(--pal-text-muted)]">
              {summary.total === 0
                ? 'Ready to launch your first game server.'
                : `${summary.running} of ${summary.total} ${summary.total === 1 ? 'server' : 'servers'} running smoothly.`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
          <div className="pal-card-lift flex items-center gap-2.5 rounded-xl border border-[var(--pal-border)] bg-[var(--pal-elevated)]/70 px-3.5 py-2">
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                summary.running > 0 ? 'pal-online-dot bg-[var(--pal-accent)]' : 'bg-[var(--pal-text-muted)]/50'
              }`}
            />
            <div className="leading-tight">
              <div className="text-sm font-bold text-[var(--pal-text)]">{summary.running}</div>
              <div className="text-[11px] text-[var(--pal-text-muted)]">Online</div>
            </div>
          </div>

          <div className="pal-card-lift flex items-center gap-2.5 rounded-xl border border-[var(--pal-border)] bg-[var(--pal-elevated)]/70 px-3.5 py-2">
            <Server className="h-4 w-4 text-[var(--pal-accent-text)]" />
            <div className="leading-tight">
              <div className="text-sm font-bold text-[var(--pal-text)]">{summary.total}</div>
              <div className="text-[11px] text-[var(--pal-text-muted)]">Servers</div>
            </div>
          </div>

          <div className="pal-card-lift flex items-center gap-2.5 rounded-xl border border-[var(--pal-border)] bg-[var(--pal-elevated)]/70 px-3.5 py-2">
            <Users className="h-4 w-4 text-[var(--pal-accent-text)]" />
            <div className="leading-tight">
              <div className="text-sm font-bold text-[var(--pal-text)]">{summary.playersOnline}</div>
              <div className="text-[11px] text-[var(--pal-text-muted)]">Players</div>
            </div>
          </div>

          {summary.transitioning > 0 ? (
            <div className="pal-card-lift flex items-center gap-2.5 rounded-xl border border-[var(--pal-carrot)]/40 bg-[var(--pal-carrot-soft)] px-3.5 py-2">
              <Activity className="h-4 w-4 text-[var(--pal-carrot)]" />
              <div className="leading-tight">
                <div className="text-sm font-bold text-[var(--pal-text)]">{summary.transitioning}</div>
                <div className="text-[11px] text-[var(--pal-text-muted)]">Busy</div>
              </div>
            </div>
          ) : (
            <div className="pal-card-lift flex items-center gap-2.5 rounded-xl border border-[var(--pal-border)] bg-[var(--pal-elevated)]/70 px-3.5 py-2">
              <PowerOff className="h-4 w-4 text-[var(--pal-text-muted)]" />
              <div className="leading-tight">
                <div className="text-sm font-bold text-[var(--pal-text)]">{summary.stopped}</div>
                <div className="text-[11px] text-[var(--pal-text-muted)]">Stopped</div>
              </div>
            </div>
          )}

          {canInstall && (
            <button
              type="button"
              onClick={onOpenInstallModal}
              className="pal-card-lift inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-transparent bg-[var(--pal-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--pal-primary-foreground)] transition-colors hover:bg-[var(--pal-primary-hover)]"
            >
              <Plus className="h-4 w-4" />
              Install server
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
