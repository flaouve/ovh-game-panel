export interface ServerLike {
  id: string;
  status?: string | null;
}

export interface PlayersLike {
  count?: number | null;
  max?: number | null;
}

export interface DashboardSummary {
  total: number;
  running: number;
  transitioning: number;
  stopped: number;
  playersOnline: number;
}

export function computeDashboardSummary(
  servers: ServerLike[],
  playersByServer: Record<string, PlayersLike | undefined>
): DashboardSummary {
  let running = 0;
  let transitioning = 0;
  let stopped = 0;
  let playersOnline = 0;

  for (const server of servers) {
    const status = String(server.status ?? '').trim().toLowerCase();
    if (status === 'running' || status === 'unhealthy') {
      running += 1;
    } else if (
      status === 'starting' ||
      status === 'stopping' ||
      status === 'restarting' ||
      status === 'creating' ||
      status === 'installing'
    ) {
      transitioning += 1;
    } else {
      stopped += 1;
    }

    const playerCount = Number(playersByServer[server.id]?.count ?? 0);
    if (Number.isFinite(playerCount) && playerCount > 0) {
      playersOnline += playerCount;
    }
  }

  return {
    total: servers.length,
    running,
    transitioning,
    stopped,
    playersOnline,
  };
}
