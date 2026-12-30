import { getConfig } from '../config.js';
import { docker } from '../utils/docker/client.js';
import { getCachedRuntime } from '../utils/docker/runtime.js';
import {
    buildProjectScopedLabels,
    isContainerNotFoundOrStoppedError,
    MANAGED_LABEL,
    matchesProjectLabels,
    SERVER_ID_LABEL,
} from '../utils/docker/labels.js';
import { serverRepository } from '../database/index.js';
import type { ServerStatus } from '../types/gameServer.js';
import { inspectContainerRuntime } from '../utils/docker.js';
import {
    completeServerTransition,
    mapDockerHealthToServerStatus,
    shouldIgnoreDockerHealthStatus,
} from './serverTransitions.js';
import { afterOvhcloudServerStopped } from './ovhcloudLifecycle.js';
import { logError, logWarn, logInfo } from '../utils/logger.js';

type HealthStatus = 'healthy' | 'unhealthy' | 'starting';

export type ParsedContainerEvent = {
    serverId: number;
    containerId: string;
    action: string;
    healthStatus?: HealthStatus;
};

function parseHealthStatus(value: unknown): HealthStatus | undefined {
    if (typeof value !== 'string') return undefined;
    const normalized = value.trim().toLowerCase();
    if (normalized === 'healthy' || normalized === 'unhealthy' || normalized === 'starting') {
        return normalized;
    }
    return undefined;
}

export function parseContainerEvent(evt: any, expectedProjectName?: string): ParsedContainerEvent | null {
    if (!evt || typeof evt !== 'object') return null;
    if (evt.Type !== 'container') return null;

    const rawAction = typeof evt.Action === 'string'
        ? evt.Action
        : typeof evt.status === 'string'
            ? evt.status
            : null;
    if (!rawAction) return null;

    const attrs = evt.Actor?.Attributes ?? {};
    if (attrs['gamepanel.oneshot'] === 'true') return null;
    if (expectedProjectName && !matchesProjectLabels(attrs, expectedProjectName)) return null;

    const serverIdStr = attrs[SERVER_ID_LABEL];
    const serverId = serverIdStr ? Number(serverIdStr) : NaN;
    if (!Number.isInteger(serverId) || serverId <= 0) return null;

    const containerId = String(evt.Actor?.ID ?? evt.id ?? '');
    if (!containerId) return null;

    if (rawAction.startsWith('health_status:')) {
        const healthStatus = parseHealthStatus(rawAction.slice('health_status:'.length));
        return {
            serverId,
            containerId,
            action: 'health_status',
            ...(healthStatus ? { healthStatus } : {}),
        };
    }

    if (rawAction === 'health_status') {
        const healthStatus = parseHealthStatus(evt.HealthStatus);
        return {
            serverId,
            containerId,
            action: 'health_status',
            ...(healthStatus ? { healthStatus } : {}),
        };
    }

    return {
        serverId,
        containerId,
        action: rawAction,
    };
}

async function applyDockerHealthStatus(serverId: number, containerId: string, health: HealthStatus): Promise<void> {
    const current = await serverRepository.findById(serverId);
    if (!current) return;

    const runtime = await inspectContainerRuntime(containerId).catch(() => ({
        containerStatus: 'running' as const,
        healthStatus: health,
    }));

    await serverRepository.updateRuntimeState(serverId, runtime);

    if (shouldIgnoreDockerHealthStatus(serverId, health)) {
        return;
    }

    const nextStatus = mapDockerHealthToServerStatus(current.status as ServerStatus, health);

    if (nextStatus === 'running' || nextStatus === 'unhealthy') {
        await completeServerTransition(serverId, nextStatus);
        return;
    }

    await serverRepository.updateStatusIfChanged(serverId, nextStatus);
}

async function applyDockerContainerState(serverId: number, containerId: string): Promise<void> {
    const current = await serverRepository.findById(serverId);
    if (!current) return;

    const runtime = await inspectContainerRuntime(containerId);
    const state = runtime.containerStatus;
    const health = runtime.healthStatus;

    await serverRepository.updateRuntimeState(serverId, runtime);

    if (state !== 'running') {
        await afterOvhcloudServerStopped(serverId, current).catch(() => undefined);
        await completeServerTransition(serverId, 'stopped');
        return;
    }

    if (health === 'none' || health === 'healthy') {
        await completeServerTransition(serverId, 'running');
        return;
    }

    if (health === 'starting') {
        if (shouldIgnoreDockerHealthStatus(serverId, health)) {
            return;
        }
        if (current.status === 'creating' || current.status === 'installing') {
            return;
        }
        await serverRepository.updateStatusIfChanged(serverId, 'starting');
        return;
    }

    await completeServerTransition(serverId, 'unhealthy');
}

function safeJsonParse(line: string): any | null {
    try {
        return JSON.parse(line);
    } catch {
        return null;
    }
}


let periodicReconcileInFlight = false;

export function startPeriodicHealthReconcile(intervalMs = 20_000): { stop: () => void } {
    const handle = setInterval(() => {
        if (periodicReconcileInFlight) return;
        periodicReconcileInFlight = true;
        void reconcileDockerHealthToDb()
            .catch((e) => logError('SERVICE:DOCKER_EVENTS:PERIODIC_RECONCILE', e))
            .finally(() => { periodicReconcileInFlight = false; });
    }, intervalMs);

    return { stop: () => clearInterval(handle) };
}

// One-shot sync at boot: reads current container health and updates DB.
export async function reconcileDockerHealthToDb(): Promise<void> {
    const { composeProjectName } = getConfig();
    const containers = await docker.listContainers({
        all: true,
        filters: {
            label: buildProjectScopedLabels(composeProjectName, [`${MANAGED_LABEL}=true`]),
        } as any,
    });

    for (const c of containers) {
        const containerId = c.Id;
        const labels = c.Labels ?? {};
        if (!matchesProjectLabels(labels, composeProjectName)) continue;
        if (labels['gamepanel.oneshot'] === 'true') continue;

        const serverIdStr = labels[SERVER_ID_LABEL];
        const serverId = serverIdStr ? Number(serverIdStr) : null;

        if (!serverId || !Number.isFinite(serverId)) continue;

        try {
            await applyDockerContainerState(serverId, containerId);
        } catch (e) {
            if (isContainerNotFoundOrStoppedError(e)) continue;
            logError('SERVICE:DOCKER_EVENTS:RECONCILE', e, { containerId });
        }
    }
}

const MAX_EVENT_BUFFER_BYTES = 1024 * 1024;

export function startDockerHealthEventListener(): { stop: () => void } {
    let stopped = false;
    let stream: NodeJS.ReadableStream | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const destroyStream = (target: NodeJS.ReadableStream | null) => {
        if (!target) return;
        try {
            target.removeAllListeners();
            (target as any).destroy?.();
        } catch {
            // Ignore stream cleanup errors.
        }
    };

    const scheduleReconnect = (delayMs: number) => {
        if (stopped || reconnectTimer !== null) return;
        destroyStream(stream);
        stream = null;
        reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            startStream().catch(() => { });
        }, delayMs);
    };

    const startStream = async () => {
        if (stopped) return;

        try {
            const nextStream = (await docker.getEvents()) as unknown as NodeJS.ReadableStream;
            if (stopped) {
                destroyStream(nextStream);
                return;
            }
            stream = nextStream;

            let buffer = '';

            stream.on('data', async (chunk: Buffer) => {
                buffer += chunk.toString('utf-8');
                if (Buffer.byteLength(buffer, 'utf-8') > MAX_EVENT_BUFFER_BYTES) {
                    logWarn('SERVICE:DOCKER_EVENTS', 'Docker event stream buffer exceeded 1 MiB limit; dropping buffer');
                    buffer = '';
                    return;
                }

                let idx: number;
                while ((idx = buffer.indexOf('\n')) >= 0) {
                    const line = buffer.slice(0, idx).trim();
                    buffer = buffer.slice(idx + 1);

                    if (!line) continue;

                    const evt = safeJsonParse(line);
                    const parsed = parseContainerEvent(evt, getConfig().composeProjectName);
                    if (!parsed) continue;

                    const { serverId, containerId, action, healthStatus } = parsed;

                    try {
                        if (action === 'health_status') {
                            if (healthStatus) await applyDockerHealthStatus(serverId, containerId, healthStatus);
                            continue;
                        }

                        if (action === 'start' || action === 'die' || action === 'stop') {
                            await applyDockerContainerState(serverId, containerId);
                        }
                    } catch (e) {
                        if (isContainerNotFoundOrStoppedError(e)) continue;
                        logError('SERVICE:DOCKER_EVENTS:STATUS', e, { serverId, action });
                    }
                }
            });

            stream.on('end', () => {
                if (stopped) return;
                logWarn('SERVICE:DOCKER_EVENTS', 'Docker event stream ended; reconnecting');
                scheduleReconnect(1000);
            });

            stream.on('error', (err) => {
                if (stopped) return;
                logError('SERVICE:DOCKER_EVENTS:STREAM', err);
                scheduleReconnect(1000);
            });

            stream.on('close', () => {
                if (stopped) return;
                scheduleReconnect(1000);
            });

            const runtimeLabel = getCachedRuntime() === 'podman' ? 'Podman' : 'Docker';
            logInfo('SERVICE:DOCKER_EVENTS', `Listening to ${runtimeLabel} health_status events`);
        } catch (err) {
            if (stopped) return;
            logError('SERVICE:DOCKER_EVENTS:OPEN', err);
            scheduleReconnect(2000);
        }
    };

    // Fire and forget
    startStream().catch(() => { });

    return {
        stop: () => {
            stopped = true;
            if (reconnectTimer !== null) {
                clearTimeout(reconnectTimer);
                reconnectTimer = null;
            }
            destroyStream(stream);
            stream = null;
        },
    };
}
