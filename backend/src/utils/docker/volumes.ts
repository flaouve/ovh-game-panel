import type Docker from 'dockerode';
import { buildProjectScopedLabels, MANAGED_LABEL, SERVER_ID_LABEL } from './labels.js';

export type ManagedVolumeInfo = { name: string; mountpoint: string; created: boolean };
export type ListedManagedVolume = { name: string; key: string; mountpoint: string };
export type VolumeDockerClient = {
    getVolume: (name: string) => {
        inspect: () => Promise<any>;
        remove: (opts?: any) => Promise<any>;
    };
    createVolume: (opts: { Name: string; Labels?: Record<string, string> }) => Promise<any>;
    listVolumes: (opts?: { filters?: { label?: string[] } }) => Promise<{ Volumes?: any[] }>;
};

const VOLUME_KEY_REGEX = /^[a-zA-Z0-9_-]{1,40}$/;
const VOLUME_NAME_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/;

function assertPositiveServerId(serverId: number): void {
    if (!Number.isInteger(serverId) || serverId <= 0) {
        throw new Error(`Invalid serverId: ${serverId}`);
    }
}

function assertValidVolumeName(name: string): void {
    if (!VOLUME_NAME_REGEX.test(name)) {
        throw new Error(`Invalid Docker volume name: ${name}`);
    }
}

function isVolumeNotFoundError(error: unknown): boolean {
    if (!error || typeof error !== 'object') return false;
    const err = error as { statusCode?: unknown; reason?: unknown; message?: unknown };
    if (err.statusCode === 404) return true;
    if (err.reason === 'no such volume') return true;
    if (typeof err.message === 'string' && /no such volume|not found/i.test(err.message)) {
        return true;
    }
    return false;
}

async function resolveDockerClient(client?: VolumeDockerClient): Promise<VolumeDockerClient> {
    if (client) return client;
    // Lazy import avoids triggering config.ts env validation at module load time in unit tests.
    const { docker }: { docker: Docker } = await import('./client.js');
    return docker as unknown as VolumeDockerClient;
}

/** Builds and validates the deterministic managed volume name for a server mount key. */
export function buildManagedVolumeName(serverId: number, key: string): string {
    assertPositiveServerId(serverId);
    if (!VOLUME_KEY_REGEX.test(key)) {
        throw new Error(`Invalid mount key for managed volume: ${key}`);
    }

    const name = `gp-s${serverId}-${key}`;
    assertValidVolumeName(name);
    return name;
}

/** Ensures a Docker/Podman named volume exists, creating it if missing. */
export async function ensureVolume(
    params: { name: string; labels?: Record<string, string> },
    client?: VolumeDockerClient,
): Promise<ManagedVolumeInfo> {
    assertValidVolumeName(params.name);

    const activeClient = await resolveDockerClient(client);
    const volume = activeClient.getVolume(params.name);
    try {
        const info = await volume.inspect();
        return {
            name: String(info?.Name ?? params.name),
            mountpoint: String(info?.Mountpoint ?? ''),
            created: false,
        };
    } catch (error) {
        if (!isVolumeNotFoundError(error)) {
            throw error;
        }
    }

    await activeClient.createVolume({ Name: params.name, Labels: params.labels });
    const info = await volume.inspect();
    return {
        name: String(info?.Name ?? params.name),
        mountpoint: String(info?.Mountpoint ?? ''),
        created: true,
    };
}

/** Removes a named volume, ignoring 404/not-found errors. */
export async function removeVolume(
    name: string,
    options?: { force?: boolean },
    client?: VolumeDockerClient,
): Promise<void> {
    assertValidVolumeName(name);

    const activeClient = await resolveDockerClient(client);
    try {
        await activeClient.getVolume(name).remove({ force: options?.force ?? true });
    } catch (error) {
        if (!isVolumeNotFoundError(error)) {
            throw error;
        }
    }
}

async function resolveProjectName(explicit?: string): Promise<string> {
    if (explicit !== undefined) {
        if (!explicit.trim()) {
            throw new Error('Project name must be a non-empty string');
        }
        return explicit;
    }
    const { getConfig } = await import('../../config.js');
    return getConfig().composeProjectName;
}

/** Lists all gamepanel-managed named volumes belonging to a server. */
export async function listManagedVolumesForServer(
    serverId: number,
    client?: VolumeDockerClient,
    projectName?: string,
): Promise<ListedManagedVolume[]> {
    assertPositiveServerId(serverId);

    const activeClient = await resolveDockerClient(client);
    const activeProject = await resolveProjectName(projectName);
    const res = await activeClient.listVolumes({
        filters: {
            label: buildProjectScopedLabels(activeProject, [`${MANAGED_LABEL}=true`, `${SERVER_ID_LABEL}=${serverId}`]),
        },
    });

    return (res.Volumes ?? []).map((v) => ({
        name: String(v?.Name ?? ''),
        key: String(v?.Labels?.['gamepanel.mountKey'] ?? ''),
        mountpoint: String(v?.Mountpoint ?? ''),
    }));
}

/** Returns the host mountpoint of a named volume, or null if missing or empty. */
export async function inspectVolumeMountpoint(
    name: string,
    client?: VolumeDockerClient,
): Promise<string | null> {
    assertValidVolumeName(name);

    const activeClient = await resolveDockerClient(client);
    try {
        const info = await activeClient.getVolume(name).inspect();
        const mountpoint = info?.Mountpoint ? String(info.Mountpoint) : '';
        return mountpoint.length > 0 ? mountpoint : null;
    } catch (error) {
        if (isVolumeNotFoundError(error)) {
            return null;
        }
        throw error;
    }
}

/** Removes all managed named volumes for a server and returns their names. */
export async function removeManagedVolumesForServer(
    serverId: number,
    client?: VolumeDockerClient,
    projectName?: string,
): Promise<string[]> {
    const activeClient = await resolveDockerClient(client);
    const volumes = await listManagedVolumesForServer(serverId, activeClient, projectName);
    const expectedPrefix = `gp-s${serverId}-`;
    const removed: string[] = [];

    for (const vol of volumes) {
        if (!vol.name.startsWith(expectedPrefix)) {
            continue;
        }
        await removeVolume(vol.name, { force: true }, activeClient);
        removed.push(vol.name);
    }

    return removed;
}
