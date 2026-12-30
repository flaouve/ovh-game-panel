import { constants as fsConstants, createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { extract as createTarExtract, pack as createTarPack, type Pack } from 'tar-stream';
import { getConfig } from '../config.js';
import { parseStoredMounts } from '../providers/runtimeConfig.js';
import type { GameServerRow } from '../types/gameServer.js';
import type { FsEntry } from '../utils/fsBrowser.js';
import { logError } from '../utils/logger.js';
import type { NormalizedMount } from '../utils/mounts.js';

export const FULL_SNAPSHOT_PREFIX = 'full-snapshot-';
export const FULL_SNAPSHOT_NAME_RE = /^full-snapshot-\d{8}-\d{6}(?:-[a-z0-9]{4})?$/;

const BACKUP_MOUNT_KEYS = new Set(['backup', 'backups', 'snapshots']);
const BACKUP_CONTAINER_PATHS = new Set(['/backup', '/backups', '/app/lgsm/backup']);
const MOUNT_KEY_RE = /^[a-zA-Z0-9_-]{1,40}$/;
const activeSnapshotServers = new Set<number>();

export type SnapshotMountArchive = {
    key: string;
    containerPath: string;
    archive: string;
};

export type FullImageSnapshotManifest = {
    version: 1;
    type: 'full-image';
    snapshotName: string;
    serverId: number;
    serverName: string;
    provider: string;
    dockerImage: string;
    dockerImageDigest: string | null;
    ports: unknown;
    mounts: Array<{ key: string; containerPath: string }>;
    healthcheck: unknown;
    resourceLimits: unknown;
    envKeys: string[];
    imageArchive: string;
    mountArchives: SnapshotMountArchive[];
    createdAt: string;
};

export type FullImageSnapshotEntry = FsEntry & {
    backupType: 'full-image';
    kind: 'directory';
};

export type FullImageSnapshotResult = {
    ok: boolean;
    exitCode: number;
    stdout: string;
    stderr: string;
    mode: 'full-image';
    snapshotName: string;
};

type SnapshotPathOptions = {
    serversDir?: string;
};

type CreateSnapshotDeps = SnapshotPathOptions & {
    now?: Date;
    nonce?: string;
    exportImage?: (containerId: string, targetPath: string) => Promise<void>;
    resolveMountHostDir?: (serverId: number, mount: NormalizedMount) => Promise<string | null>;
    archiveVolumeViaContainer?: (params: {
        server: GameServerRow & { docker_container_id: string };
        mount: NormalizedMount;
        mountsOutDir: string;
        archiveFileName: string;
    }) => Promise<void>;
};

export function isFullSnapshotName(value: string): boolean {
    return FULL_SNAPSHOT_NAME_RE.test(value);
}

export function assertValidFullSnapshotName(value: string): string {
    if (!isFullSnapshotName(value)) {
        throw Object.assign(new Error('Invalid snapshot name'), { statusCode: 400 });
    }
    return value;
}

function getServersDir(opts?: SnapshotPathOptions): string {
    return opts?.serversDir ?? getConfig().gamepanelServersDir;
}

function getServerRoot(serverId: number, opts?: SnapshotPathOptions): string {
    if (!Number.isInteger(serverId) || serverId <= 0) {
        throw Object.assign(new Error(`Invalid server id: ${serverId}`), { statusCode: 400 });
    }
    return path.join(getServersDir(opts), String(serverId));
}

export function getSnapshotsDir(serverId: number, opts?: SnapshotPathOptions): string {
    return path.join(getServerRoot(serverId, opts), 'snapshots');
}

function formatSnapshotTimestamp(date: Date): string {
    const pad = (n: number) => String(n).padStart(2, '0');
    return (
        `${date.getUTCFullYear()}` +
        `${pad(date.getUTCMonth() + 1)}` +
        `${pad(date.getUTCDate())}-` +
        `${pad(date.getUTCHours())}` +
        `${pad(date.getUTCMinutes())}` +
        `${pad(date.getUTCSeconds())}`
    );
}

function safeJsonParse(raw: unknown): unknown {
    if (typeof raw !== 'string' || !raw.trim()) return null;
    try {
        return JSON.parse(raw);
    } catch {
        return null;
    }
}

function extractEnvKeys(rawEnv: unknown): string[] {
    const parsed = typeof rawEnv === 'string' ? safeJsonParse(rawEnv) : rawEnv;
    if (Array.isArray(parsed)) {
        const keys = parsed
            .filter((entry): entry is string => typeof entry === 'string')
            .map((entry) => {
                const eq = entry.indexOf('=');
                return eq >= 0 ? entry.slice(0, eq).trim() : entry.trim();
            })
            .filter(Boolean);
        return Array.from(new Set(keys));
    }
    if (parsed && typeof parsed === 'object') {
        return Object.keys(parsed as Record<string, unknown>).filter(Boolean);
    }
    return [];
}

function isExcludedBackupMount(mount: { key: string; containerPath: string }): boolean {
    const normalizedKey = mount.key.trim().toLowerCase();
    const rawPath = mount.containerPath.trim();
    const normalizedPath = rawPath ? path.posix.normalize(rawPath).replace(/\/+$/, '') : '';
    return BACKUP_MOUNT_KEYS.has(normalizedKey) || BACKUP_CONTAINER_PATHS.has(normalizedPath);
}

export function buildSnapshotManifest(input: {
    server: GameServerRow;
    snapshotName: string;
    imageArchive: string;
    mountArchives: SnapshotMountArchive[];
    createdAt: string;
}): FullImageSnapshotManifest {
    const { server } = input;
    const mounts = parseStoredMounts(server).map((mount) => ({
        key: mount.key,
        containerPath: mount.containerPath,
    }));

    return {
        version: 1,
        type: 'full-image',
        snapshotName: input.snapshotName,
        serverId: server.id,
        serverName: server.name,
        provider: server.provider,
        dockerImage: server.docker_image,
        dockerImageDigest: server.docker_image_digest ?? null,
        ports: safeJsonParse(server.ports_json),
        mounts,
        healthcheck: safeJsonParse(server.healthcheck_json),
        resourceLimits: safeJsonParse(server.resource_limits_json),
        envKeys: extractEnvKeys(server.env_json),
        imageArchive: input.imageArchive,
        mountArchives: input.mountArchives,
        createdAt: input.createdAt,
    };
}

async function addDirectoryToTar(
    pack: Pack,
    currentDir: string,
    relativeDir: string,
    counter: { files: number }
): Promise<void> {
    const entries = await fs.readdir(currentDir);
    entries.sort();

    for (const entryName of entries) {
        const absPath = path.join(currentDir, entryName);
        const relPath = relativeDir ? path.posix.join(relativeDir, entryName) : entryName;
        const st = await fs.lstat(absPath).catch(() => null);
        if (!st || st.isSymbolicLink()) {
            continue;
        }

        if (st.isDirectory()) {
            pack.entry({ name: `${relPath}/`, type: 'directory', mode: st.mode & 0o777, mtime: st.mtime });
            await addDirectoryToTar(pack, absPath, relPath, counter);
            continue;
        }

        if (st.isFile()) {
            const openFlags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0);
            const handle = await fs.open(absPath, openFlags).catch((err: NodeJS.ErrnoException) => {
                if (err.code === 'ELOOP' || err.code === 'ENOENT') return null;
                throw err;
            });
            if (!handle) {
                continue;
            }
            try {
                const fdStat = await handle.stat();
                if (!fdStat.isFile()) {
                    continue;
                }
                const entryStream = pack.entry({
                    name: relPath,
                    type: 'file',
                    size: fdStat.size,
                    mode: fdStat.mode & 0o777,
                    mtime: fdStat.mtime,
                });
                await pipeline(handle.createReadStream({ autoClose: false }), entryStream);
                counter.files += 1;
            } finally {
                await handle.close().catch(() => {});
            }
        }
    }
}

export async function archiveMountDirectory(
    sourceDir: string,
    outputTarGzPath: string
): Promise<{ skipped: boolean; fileCount: number }> {
    const st = await fs.lstat(sourceDir).catch(() => null);
    if (!st || st.isSymbolicLink() || !st.isDirectory()) {
        return { skipped: true, fileCount: 0 };
    }

    const pack = createTarPack();
    const counter = { files: 0 };
    const pipePromise = pipeline(pack, createGzip(), createWriteStream(outputTarGzPath, { mode: 0o600 }));

    try {
        await addDirectoryToTar(pack, sourceDir, '', counter);
        pack.finalize();
        await pipePromise;
        return { skipped: false, fileCount: counter.files };
    } catch (error) {
        pack.destroy(error instanceof Error ? error : new Error(String(error)));
        await pipePromise.catch(() => {});
        await fs.unlink(outputTarGzPath).catch(() => {});
        throw error;
    }
}

async function computeDirectorySize(dirPath: string): Promise<number> {
    let total = 0;
    const entries = await fs.readdir(dirPath).catch(() => []);
    for (const entryName of entries) {
        const absPath = path.join(dirPath, entryName);
        const st = await fs.lstat(absPath).catch(() => null);
        if (!st || st.isSymbolicLink()) continue;
        if (st.isDirectory()) {
            total += await computeDirectorySize(absPath);
        } else if (st.isFile()) {
            total += st.size;
        }
    }
    return total;
}

export async function listFullImageSnapshots(
    serverId: number,
    opts?: SnapshotPathOptions
): Promise<FullImageSnapshotEntry[]> {
    const snapshotsDir = getSnapshotsDir(serverId, opts);
    const dirEntries = await fs.readdir(snapshotsDir).catch(() => []);
    const results: FullImageSnapshotEntry[] = [];

    for (const name of dirEntries) {
        if (!isFullSnapshotName(name)) continue;
        const absPath = path.join(snapshotsDir, name);
        const st = await fs.lstat(absPath).catch(() => null);
        if (!st || st.isSymbolicLink() || !st.isDirectory()) continue;

        const size = await computeDirectorySize(absPath);
        results.push({
            name,
            type: 'dir',
            size,
            modifiedAt: st.mtime.toISOString(),
            backupType: 'full-image',
            kind: 'directory',
        });
    }

    return results.sort((a, b) => new Date(b.modifiedAt).getTime() - new Date(a.modifiedAt).getTime());
}

export async function resolveFullImageSnapshotDir(
    serverId: number,
    rawName: string,
    opts?: SnapshotPathOptions
): Promise<{ name: string; rootDir: string; absPath: string }> {
    const name = assertValidFullSnapshotName(rawName.replace(/^\/+/, ''));
    const snapshotsDir = getSnapshotsDir(serverId, opts);
    const rootReal = await fs.realpath(snapshotsDir).catch(() => {
        throw Object.assign(new Error('Snapshot not found'), { statusCode: 404 });
    });

    const candidate = path.join(rootReal, name);
    const st = await fs.lstat(candidate).catch(() => null);
    if (!st) {
        throw Object.assign(new Error('Snapshot not found'), { statusCode: 404 });
    }
    if (st.isSymbolicLink() || !st.isDirectory()) {
        throw Object.assign(new Error('Invalid snapshot target'), { statusCode: 400 });
    }

    const absPath = await fs.realpath(candidate);
    if (!absPath.startsWith(rootReal + path.sep)) {
        throw Object.assign(new Error('Snapshot path escapes root directory'), { statusCode: 400 });
    }

    return { name, rootDir: rootReal, absPath };
}

export async function deleteFullImageSnapshot(
    serverId: number,
    rawName: string,
    opts?: SnapshotPathOptions
): Promise<void> {
    const resolved = await resolveFullImageSnapshotDir(serverId, rawName, opts);
    await fs.rm(resolved.absPath, { recursive: true, force: true });
}

export async function consumeSnapshotArchiveStream(
    archiveStream: NodeJS.ReadableStream,
    outPath: string,
    mountKey: string,
): Promise<void> {
    let found = false;
    const extract = createTarExtract();
    extract.on('entry', (header, entryStream, next) => {
        if (header.type === 'file' && !found) {
            found = true;
            pipeline(entryStream, createWriteStream(outPath, { mode: 0o600 }))
                .then(() => next(), next);
            return;
        }
        entryStream.resume();
        next();
    });

    try {
        await pipeline(archiveStream, extract);
        if (!found) {
            throw new Error(`Snapshot archive missing from container output for volume "${mountKey}"`);
        }
    } catch (error) {
        await fs.unlink(outPath).catch(() => undefined);
        throw error;
    }
}

export async function createFullImageSnapshot(
    server: GameServerRow & { docker_container_id: string },
    deps: CreateSnapshotDeps = {}
): Promise<FullImageSnapshotResult> {
    if (!server.docker_container_id) {
        throw Object.assign(new Error('Cannot create full snapshot without a container'), { statusCode: 409 });
    }
    if (activeSnapshotServers.has(server.id)) {
        throw Object.assign(new Error('A full image snapshot is already in progress for this server'), { statusCode: 409 });
    }

    activeSnapshotServers.add(server.id);
    const now = deps.now ?? new Date();
    const nonce = deps.nonce ?? randomBytes(2).toString('hex');
    const snapshotName = `${FULL_SNAPSHOT_PREFIX}${formatSnapshotTimestamp(now)}-${nonce}`;
    assertValidFullSnapshotName(snapshotName);

    const serverRoot = getServerRoot(server.id, deps);
    const snapshotsDir = getSnapshotsDir(server.id, deps);
    await fs.mkdir(snapshotsDir, { recursive: true, mode: 0o700 });
    await fs.chmod(snapshotsDir, 0o700).catch(() => {});

    const tmpDir = path.join(snapshotsDir, `.tmp-${snapshotName}`);
    const finalDir = path.join(snapshotsDir, snapshotName);
    const mountsOutDir = path.join(tmpDir, 'mounts');
    await fs.mkdir(mountsOutDir, { recursive: true, mode: 0o700 });

    const exportImage = deps.exportImage ?? (
        async (containerId: string, targetPath: string) => {
            const { exportContainerImageSnapshot } = await import('../utils/docker.js');
            await exportContainerImageSnapshot(containerId, targetPath, {
                serverId: server.id,
                comment: `gamepanel full snapshot ${snapshotName}`,
            });
        }
    );

    try {
        const imageArchive = 'image.tar';
        await exportImage(server.docker_container_id, path.join(tmpDir, imageArchive));

        const mountArchives: SnapshotMountArchive[] = [];
        const mounts = parseStoredMounts(server);
        const snapshotsDirResolved = path.resolve(snapshotsDir);
        const serverRootResolved = path.resolve(serverRoot);

        for (const mount of mounts) {
            if (isExcludedBackupMount(mount)) continue;
            if (!MOUNT_KEY_RE.test(mount.key)) continue;

            const archiveFileName = `${mount.key}.tar.gz`;
            const archiveRelPath = `mounts/${archiveFileName}`;

            const useRealResolver = !deps.serversDir || mount.mode === 'volume' || Boolean(deps.resolveMountHostDir);
            if (useRealResolver) {
                const resolveMountHostDir = deps.resolveMountHostDir ?? (
                    async (serverId: number, targetMount: NormalizedMount) => {
                        const { resolveServerMountHostDir } = await import('../utils/storage.js');
                        return resolveServerMountHostDir(serverId, targetMount);
                    }
                );
                const sourceDir = await resolveMountHostDir(server.id, mount);

                if (sourceDir !== null) {
                    const resolvedSourceDir = path.resolve(sourceDir);
                    if (resolvedSourceDir === snapshotsDirResolved) continue;
                    if (mount.mode !== 'volume' && !mount.hostPath && !resolvedSourceDir.startsWith(serverRootResolved + path.sep)) {
                        continue;
                    }

                    const archiveResult = await archiveMountDirectory(resolvedSourceDir, path.join(tmpDir, archiveRelPath));
                    if (!archiveResult.skipped) {
                        mountArchives.push({
                            key: mount.key,
                            containerPath: mount.containerPath,
                            archive: archiveRelPath,
                        });
                    }
                    continue;
                }

                if (mount.mode === 'volume') {
                    const archiveVolumeViaContainer = deps.archiveVolumeViaContainer ?? (
                        async ({ server: targetServer, mount: targetMount, mountsOutDir: outDir, archiveFileName: fileName }) => {
                            const [{ runOneShotContainer }, { buildManagedVolumeName }] = await Promise.all([
                                import('../utils/docker/containers.js'),
                                import('../utils/docker/volumes.js'),
                            ]);
                            const result = await runOneShotContainer({
                                image: targetServer.docker_image,
                                namePrefix: `snapshot-vol-${targetServer.id}`,
                                entrypoint: [],
                                cmd: ['tar', '-czf', '/tmp/gp-snapshot.tar.gz', '-C', '/src', '.'],
                                user: '0:0',
                                networkMode: 'none',
                                mounts: [
                                    {
                                        key: targetMount.key,
                                        type: 'volume',
                                        volumeName: buildManagedVolumeName(targetServer.id, targetMount.key),
                                        hostPath: '',
                                        containerPath: '/src',
                                        readOnly: true,
                                    },
                                ],
                                outputArchive: {
                                    path: '/tmp/gp-snapshot.tar.gz',
                                    consume: (archiveStream) =>
                                        consumeSnapshotArchiveStream(
                                            archiveStream,
                                            path.join(outDir, fileName),
                                            mount.key,
                                        ),
                                },
                            });
                            if (result.exitCode !== 0) {
                                logError(
                                    'SERVICE:FULL_SNAPSHOT:VOLUME_ARCHIVE',
                                    new Error(result.stderr || 'tar failed'),
                                    { serverId: server.id, key: mount.key, exitCode: result.exitCode }
                                );
                                throw new Error(`Failed to archive named volume "${mount.key}" (exit code ${result.exitCode})`);
                            }
                        }
                    );

                    await archiveVolumeViaContainer({
                        server,
                        mount,
                        mountsOutDir,
                        archiveFileName,
                    });
                    mountArchives.push({
                        key: mount.key,
                        containerPath: mount.containerPath,
                        archive: archiveRelPath,
                    });
                }
                continue;
            }

            const sourceDir = path.resolve(path.join(serverRoot, mount.key));
            if (!sourceDir.startsWith(serverRootResolved + path.sep)) continue;
            if (sourceDir === snapshotsDirResolved) continue;

            const archiveResult = await archiveMountDirectory(sourceDir, path.join(tmpDir, archiveRelPath));
            if (!archiveResult.skipped) {
                mountArchives.push({
                    key: mount.key,
                    containerPath: mount.containerPath,
                    archive: archiveRelPath,
                });
            }
        }

        const manifest = buildSnapshotManifest({
            server,
            snapshotName,
            imageArchive,
            mountArchives,
            createdAt: now.toISOString(),
        });
        await fs.writeFile(path.join(tmpDir, 'manifest.json'), JSON.stringify(manifest, null, 2), { encoding: 'utf8', mode: 0o600 });

        await fs.rename(tmpDir, finalDir);

        return {
            ok: true,
            exitCode: 0,
            stdout: `Full image snapshot created: ${snapshotName}`,
            stderr: '',
            mode: 'full-image',
            snapshotName,
        };
    } catch (error) {
        await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
        throw error;
    } finally {
        activeSnapshotServers.delete(server.id);
    }
}
