import { docker } from './client.js';
import { buildServerNetworkAlias } from './networks.js';
import { buildBinds, buildSocketSecurityOpts } from './binds.js';
import {
    getCachedRuntime,
    getCachedSelinuxEnabled,
    normalizeImageReference,
} from './runtime.js';
import { buildProjectScopedLabels, MANAGED_LABEL, matchesProjectLabels, PROJECT_LABEL, SERVER_ID_LABEL } from './labels.js';
import { getConfig } from '../../config.js';
import { randomUUID } from 'node:crypto';
import { logInfo } from '../logger.js';
import type { NormalizedPorts } from '../ports.js';
import type { ServerMountPath } from '../storage.js';
import type { NormalizedHealthcheck } from '../healthcheck.js';
import type { NormalizedResourceLimits } from '../resourceLimits.js';
import { resourceLimitsToDockerHostConfig, resourceLimitsToDockerUpdatePayload } from '../resourceLimits.js';
import type { ServerProvider } from '../../providers/types.js';
import { PassThrough, type Readable } from 'stream';
import type { ContainerStatus, HealthStatus } from '../../types/gameServer.js';

interface ContainerInfo {
    id: string;
    name: string;
    status: string;
    healthcheckDefined: boolean;
}

export type ContainerHealthStatus = Extract<HealthStatus, 'healthy' | 'unhealthy' | 'starting'>;

export interface ContainerRuntimeState {
    containerStatus: ContainerStatus;
    healthStatus: HealthStatus;
}

export type ContainerRuntimeSpec = {
    provider: ServerProvider;
    catalogId: string | null;
    image: string;
    env?: string[];
    labels?: Record<string, string>;
    mounts: ServerMountPath[];
    ports: NormalizedPorts;
    healthcheck: NormalizedHealthcheck | null;
    resourceLimits?: NormalizedResourceLimits;
    restartPolicy?: 'no' | 'unless-stopped';
    start?: boolean;
};

export type OneShotContainerSpec = {
    image: string;
    namePrefix: string;
    entrypoint?: string[];
    cmd: string[];
    env?: string[];
    mounts: ServerMountPath[];
    user?: string;
    workdir?: string;
    networkMode?: string;
    labels?: Record<string, string>;
    inputArchives?: Array<{ path: string; stream: NodeJS.ReadableStream }>;
    outputArchive?: {
        path: string;
        consume: (stream: NodeJS.ReadableStream) => Promise<void>;
    };
};

export type PublishedHostPort = {
    protocol: 'tcp' | 'udp';
    hostPort: number;
    containerId: string;
    containerName: string;
    labels: Record<string, string>;
};

function sanitizeContainerName(name: string): string {
    return name
        .toLowerCase()
        .replace(/[^a-z0-9_.-]+/g, '-')
        .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');
}

export function buildManagedContainerName(serverId: number, name: string): string {
    const slug = sanitizeContainerName(name) || 'server';
    return `${slug}-${serverId}`;
}

function buildPortMaps(ports: NormalizedPorts): {
    exposedPorts: Record<string, {}>;
    portBindings: Record<string, Array<{ HostPort: string }>>;
} {
    const exposedPorts: Record<string, {}> = {};
    const portBindings: Record<string, Array<{ HostPort: string }>> = {};

    for (const m of ports.tcp) {
        const key = `${m.container}/tcp`;
        exposedPorts[key] = {};
        portBindings[key] = [{ HostPort: String(m.host) }];
    }

    for (const m of ports.udp) {
        const key = `${m.container}/udp`;
        exposedPorts[key] = {};
        portBindings[key] = [{ HostPort: String(m.host) }];
    }

    return { exposedPorts, portBindings };
}

function escapeRegexLiteral(s: string): string {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function ns(seconds: number): number {
    return seconds * 1_000_000_000;
}

function normalizeContainerStatus(value: unknown): ContainerStatus {
    switch (value) {
        case 'created':
        case 'running':
        case 'paused':
        case 'restarting':
        case 'removing':
        case 'exited':
        case 'dead':
            return value;
        default:
            return 'unknown';
    }
}

function normalizeHealthStatus(value: unknown): HealthStatus {
    switch (value) {
        case 'starting':
        case 'healthy':
        case 'unhealthy':
            return value;
        case undefined:
        case null:
            return 'none';
        default:
            return 'unknown';
    }
}

export async function pullImageByName(image: string): Promise<void> {
    const resolvedImage = normalizeImageReference(image, getCachedRuntime());
    logInfo('DOCKER', `Pulling image: ${resolvedImage}`);

    await new Promise<void>((resolve, reject) => {
        docker.pull(resolvedImage, (err: Error | null, stream: Readable | undefined) => {
            if (err) return reject(err);
            if (!stream) return reject(new Error('Docker pull returned no stream'));

            (docker as any).modem.followProgress(
                stream,
                (e: unknown) => (e ? reject(e) : resolve())
            );
        });
    });
}

async function imageHasHealthcheck(image: string): Promise<boolean> {
    try {
        const resolvedImage = normalizeImageReference(image, getCachedRuntime());
        const imageInspect = await docker.getImage(resolvedImage).inspect();
        const test = imageInspect?.Config?.Healthcheck?.Test;
        return Array.isArray(test) && test.length > 0 && test[0] !== 'NONE';
    } catch {
        return false;
    }
}

export async function imageExists(image: string): Promise<boolean> {
    try {
        const resolvedImage = normalizeImageReference(image, getCachedRuntime());
        await docker.getImage(resolvedImage).inspect();
        return true;
    } catch {
        return false;
    }
}

export function buildDockerHealthcheck(hc: NormalizedHealthcheck | null): any | undefined {
    if (!hc) return undefined;

    if (hc.mode === 'disabled') {
        return { Test: ['NONE'] };
    }

    const base = {
        Interval: ns(hc.intervalSeconds),
        Timeout: ns(hc.timeoutSeconds),
        StartPeriod: ns(hc.startPeriodSeconds),
        Retries: hc.retries,
    };

    if (hc.probe.type === 'tcp_connect') {
        return {
            Test: ['CMD-SHELL', `timeout ${hc.timeoutSeconds} bash -lc '</dev/tcp/127.0.0.1/${hc.probe.port}'`],
            ...base,
        };
    }

    if (hc.probe.type === 'process') {
        if (!/^[A-Za-z0-9._-]{1,128}$/.test(hc.probe.name)) {
            throw new Error('healthcheck.name must match /^[A-Za-z0-9._-]+$/ (max 128 characters)');
        }
        const escaped = escapeRegexLiteral(hc.probe.name);
        const pattern = `[${escaped[0]}]${escaped.slice(1)}`;
        return {
            Test: ['CMD-SHELL', `pgrep -f "${pattern}" >/dev/null || exit 1`],
            ...base,
        };
    }

    return {
        Test: ['CMD', ...hc.probe.command],
        ...base,
    };
}
export async function createContainer(
    spec: ContainerRuntimeSpec,
    serverId: number,
    name: string
): Promise<ContainerInfo> {
    const safeName = sanitizeContainerName(name);
    const resolvedImage = normalizeImageReference(spec.image, getCachedRuntime());
    const { exposedPorts, portBindings } = buildPortMaps(spec.ports);
    const healthcheck = buildDockerHealthcheck(spec.healthcheck);
    const healthcheckDefined = healthcheck
        ? healthcheck.Test?.[0] !== 'NONE'
        : await imageHasHealthcheck(resolvedImage);

    const { gamesNetwork, selinuxRelabel, composeProjectName } = getConfig();
    const binds = buildBinds(spec.mounts, {
        selinuxEnabled: getCachedSelinuxEnabled(),
        selinuxRelabel,
    });

    logInfo('DOCKER', `Creating container ${safeName} (provider=${spec.provider}, image=${resolvedImage})`);

    const container = await docker.createContainer({
        Image: resolvedImage,
        name: safeName,
        Hostname: safeName,
        Env: [
            `GAMEPANEL_PROVIDER=${spec.provider}`,
            ...(spec.catalogId ? [`GAMEPANEL_CATALOG_ID=${spec.catalogId}`] : []),
            ...(spec.env ?? []),
        ],
        Labels: {
            ...(spec.labels ?? {}),
            [PROJECT_LABEL]: composeProjectName,
            [SERVER_ID_LABEL]: String(serverId),
            'gamepanel.provider': spec.provider,
            [MANAGED_LABEL]: 'true',
            ...(spec.catalogId ? { 'gamepanel.catalogId': spec.catalogId } : {}),
        },
        ExposedPorts: exposedPorts,
        ...(healthcheck ? { Healthcheck: healthcheck } : {}),
        NetworkingConfig: {
            EndpointsConfig: {
                [gamesNetwork]: { Aliases: [buildServerNetworkAlias(serverId)] },
            },
        },
        HostConfig: {
            NetworkMode: gamesNetwork,
            PortBindings: portBindings,
            RestartPolicy: { Name: spec.restartPolicy ?? 'unless-stopped' },
            Binds: binds,
            ...resourceLimitsToDockerHostConfig(spec.resourceLimits ?? null),
        },
    });

    const shouldStart = spec.start !== false;
    if (shouldStart) {
        try {
            await container.start();
        } catch (error) {
            try {
                await container.remove({ force: true });
            } catch {
                // If Docker failed during start, remove is best-effort only.
            }
            throw error;
        }
    }

    return {
        id: container.id,
        name: safeName,
        status: shouldStart ? 'running' : 'created',
        healthcheckDefined,
    };
}

export async function runOneShotContainer(
    spec: OneShotContainerSpec
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
    const safeName = sanitizeContainerName(`${spec.namePrefix}-${randomUUID().slice(0, 8)}`);
    const resolvedImage = normalizeImageReference(spec.image, getCachedRuntime());
    const selinuxEnabled = getCachedSelinuxEnabled();
    const binds = buildBinds(spec.mounts, {
        selinuxEnabled,
        // One-shot maintenance containers share mounts with running game servers,
        // so always use shared (:z) relabeling to avoid locking them out.
        selinuxRelabel: 'shared',
    });
    const securityOpt = buildSocketSecurityOpts(selinuxEnabled);

    const container = await docker.createContainer({
        Image: resolvedImage,
        name: safeName,
        ...(spec.entrypoint !== undefined ? { Entrypoint: spec.entrypoint } : {}),
        Cmd: spec.cmd,
        Env: spec.env ?? [],
        User: spec.user,
        WorkingDir: spec.workdir,
        AttachStdout: true,
        AttachStderr: true,
        Labels: {
            ...(spec.labels ?? {}),
            [MANAGED_LABEL]: 'true',
            [PROJECT_LABEL]: getConfig().composeProjectName,
            'gamepanel.oneshot': 'true',
        },
        HostConfig: {
            Binds: binds,
            AutoRemove: false,
            ...(spec.networkMode ? { NetworkMode: spec.networkMode } : {}),
            ...(securityOpt ? { SecurityOpt: securityOpt } : {}),
        },
    });

    try {
        const stream = (await container.attach({
            stream: true,
            stdout: true,
            stderr: true,
        })) as unknown as NodeJS.ReadableStream;

        const stdoutChunks: Buffer[] = [];
        const stderrChunks: Buffer[] = [];
        const stdout = new PassThrough();
        const stderr = new PassThrough();

        (docker as any).modem.demuxStream(stream, stdout, stderr);

        stdout.on('data', (chunk: Buffer) => stdoutChunks.push(chunk));
        stderr.on('data', (chunk: Buffer) => stderrChunks.push(chunk));

        const streamEnded = new Promise<void>((resolve, reject) => {
            stream.on('end', resolve);
            stream.on('error', reject);
        });

        if (spec.inputArchives) {
            for (const archive of spec.inputArchives) {
                await container.putArchive(archive.stream, { path: archive.path });
            }
        }

        await container.start();
        const result = await container.wait();
        await streamEnded.catch(() => undefined);

        const exitCode = Number(result.StatusCode ?? -1);
        if (exitCode === 0 && spec.outputArchive) {
            const archiveStream = (await container.getArchive({
                path: spec.outputArchive.path,
            })) as unknown as NodeJS.ReadableStream;
            await spec.outputArchive.consume(archiveStream);
        }

        return {
            exitCode,
            stdout: Buffer.concat(stdoutChunks).toString('utf-8'),
            stderr: Buffer.concat(stderrChunks).toString('utf-8'),
        };
    } finally {
        try {
            await container.remove({ force: true });
        } catch {
            // Best effort cleanup for short-lived maintenance containers.
        }
    }
}

export async function startContainer(containerId: string): Promise<void> {
    await docker.getContainer(containerId).start();
}

export async function stopContainer(containerId: string, timeoutSeconds = 30): Promise<void> {
    await docker.getContainer(containerId).stop({ t: timeoutSeconds });
}

export async function restartContainer(containerId: string, timeoutSeconds = 30): Promise<void> {
    await docker.getContainer(containerId).restart({ t: timeoutSeconds });
}

export async function updateContainerResourceLimits(
    containerId: string,
    limits: NormalizedResourceLimits
): Promise<void> {
    await docker.getContainer(containerId).update(resourceLimitsToDockerUpdatePayload(limits));
}

export async function removeContainer(containerId: string): Promise<void> {
    const c = docker.getContainer(containerId);

    try {
        await c.stop({ t: 5 });
    } catch {
        // Ignore stop errors and force removal below.
    }

    await c.remove({ force: true });
}

export async function renameContainer(containerId: string, name: string): Promise<void> {
    await docker.getContainer(containerId).rename({ name });
}

export async function removeManagedContainersForServer(serverId: number): Promise<void> {
    const { composeProjectName } = getConfig();
    const containers = await docker.listContainers({
        all: true,
        filters: {
            label: buildProjectScopedLabels(composeProjectName, [
                `${MANAGED_LABEL}=true`,
                `${SERVER_ID_LABEL}=${serverId}`,
            ]),
        } as any,
    });

    await Promise.all(
        containers.map(async (container) => {
            if (!matchesProjectLabels(container.Labels, composeProjectName)) return;
            try {
                await removeContainer(container.Id);
            } catch {
                // Deletion flow is best-effort; callers still remove DB/data.
            }
        })
    );
}

export async function listPublishedHostPorts(params?: {
    excludeContainerIds?: string[];
    excludeServerIds?: number[];
}): Promise<PublishedHostPort[]> {
    const excludedContainerIds = new Set(params?.excludeContainerIds ?? []);
    const excludedServerIds = new Set((params?.excludeServerIds ?? []).map(String));
    const { composeProjectName } = getConfig();
    const containers = await docker.listContainers({ all: true });
    const published: PublishedHostPort[] = [];

    await Promise.all(
        containers.map(async (containerSummary) => {
            if (excludedContainerIds.has(containerSummary.Id)) return;

            let info: any;
            try {
                info = await docker.getContainer(containerSummary.Id).inspect();
            } catch {
                return;
            }

            const labels = (info?.Config?.Labels ?? {}) as Record<string, string>;
            if (
                matchesProjectLabels(labels, composeProjectName) &&
                excludedServerIds.has(String(labels[SERVER_ID_LABEL] ?? ''))
            ) {
                return;
            }

            const bindings = info?.HostConfig?.PortBindings;
            if (!bindings || typeof bindings !== 'object') return;

            const containerName = String(info?.Name ?? containerSummary.Names?.[0] ?? containerSummary.Id).replace(/^\//, '');

            for (const [containerPort, hostBindings] of Object.entries(bindings)) {
                const [, rawProtocol] = containerPort.split('/');
                if (rawProtocol !== 'tcp' && rawProtocol !== 'udp') continue;
                if (!Array.isArray(hostBindings)) continue;

                for (const binding of hostBindings) {
                    const hostPort = Number.parseInt(String((binding as any)?.HostPort ?? ''), 10);
                    if (!Number.isInteger(hostPort) || hostPort < 1 || hostPort > 65535) continue;

                    published.push({
                        protocol: rawProtocol,
                        hostPort,
                        containerId: containerSummary.Id,
                        containerName,
                        labels,
                    });
                }
            }
        })
    );

    return published;
}

export async function checkContainerStatus(containerId: string): Promise<string> {
    const info = await docker.getContainer(containerId).inspect();
    return info.State.Status;
}

export async function inspectContainerRuntime(containerId: string): Promise<ContainerRuntimeState> {
    const info = await docker.getContainer(containerId).inspect();
    return {
        containerStatus: normalizeContainerStatus(info?.State?.Status),
        healthStatus: normalizeHealthStatus(info?.State?.Health?.Status),
    };
}
