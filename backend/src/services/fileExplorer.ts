import { promises as fs } from 'node:fs';
import { resolveServerMountHostDir } from '../utils/storage.js';
import {
    ensureResolvedPathInsideRoot,
    listDirectory,
    resolveSafeChildPath,
    type FsEntry
} from '../utils/fsBrowser.js';
import { getServerOrThrow } from './servers.js';
import type { GameServerRow } from '../types/gameServer.js';
import { parseStoredMounts } from '../providers/runtimeConfig.js';
import { buildManagedVolumeName } from '../utils/docker/volumes.js';
import { listNamedVolumeDirectory } from './volumeFileListing.js';

type ListFilesResult = {
    root: string;
    path: string;
    entries: FsEntry[];
    roots: FileRoot[];
};

type FileRoot = {
    key: string;
    containerPath: string;
};

type ServerFsRoot = string;

export type ResolvedMountTarget =
    | { kind: 'host'; server: GameServerRow; root: string; rootDir: string; roots: FileRoot[] }
    | {
          kind: 'volume';
          server: GameServerRow;
          root: string;
          mountKey: string;
          volumeName: string;
          containerPath: string;
          roots: FileRoot[];
      };

export async function getServerMountTarget(params: {
    serverId: number;
    root?: ServerFsRoot;
}): Promise<ResolvedMountTarget> {
    const server = await getServerOrThrow(params.serverId);
    const mounts = parseStoredMounts(server);
    const roots = mounts.map((mount) => ({
        key: mount.key,
        containerPath: mount.containerPath,
    }));

    if (roots.length === 0) {
        throw Object.assign(new Error('No filesystem mounts configured for this server'), { statusCode: 404 });
    }

    const root = params.root || 'data';
    const mount = mounts.find((entry) => entry.key === root);
    if (!mount) {
        throw Object.assign(new Error(`Mount root not found: ${root}`), { statusCode: 404 });
    }

    const rootDir = await resolveServerMountHostDir(params.serverId, mount);
    if (rootDir) {
        return { kind: 'host', server, root, rootDir, roots };
    }

    if (mount.mode === 'volume') {
        return {
            kind: 'volume',
            server,
            root,
            mountKey: mount.key,
            volumeName: buildManagedVolumeName(params.serverId, mount.key),
            containerPath: mount.containerPath,
            roots,
        };
    }

    throw Object.assign(
        new Error(`Named volume "${mount.key}" is not directly accessible from the panel backend container.`),
        { statusCode: 501, publicMessage: true }
    );
}

export async function getServerFsRoot(params: {
    serverId: number;
    root: ServerFsRoot;
}): Promise<{ server: GameServerRow; root: string; rootDir: string; roots: FileRoot[] }> {
    const server = await getServerOrThrow(params.serverId);
    const mounts = parseStoredMounts(server);
    const roots = mounts.map((mount) => ({
        key: mount.key,
        containerPath: mount.containerPath,
    }));

    if (roots.length === 0) {
        throw Object.assign(new Error('No filesystem mounts configured for this server'), { statusCode: 404 });
    }

    const root = params.root || 'data';
    const mount = mounts.find((entry) => entry.key === root);
    if (!mount) {
        throw Object.assign(new Error(`Mount root not found: ${root}`), { statusCode: 404 });
    }

    const rootDir = await resolveServerMountHostDir(params.serverId, mount);
    if (!rootDir) {
        throw Object.assign(
            new Error(`Named volume "${mount.key}" is not directly accessible from the panel backend container.`),
            { statusCode: 501, publicMessage: true }
        );
    }
    return { server, root, rootDir, roots };
}

export async function listServerFileRoots(serverId: number): Promise<{ roots: FileRoot[] }> {
    const server = await getServerOrThrow(serverId);
    const roots = parseStoredMounts(server).map((mount) => ({
        key: mount.key,
        containerPath: mount.containerPath,
    }));

    return { roots };
}

export async function listServerFiles(params: {
    serverId: number;
    path?: string;
    root?: ServerFsRoot;
}): Promise<ListFilesResult> {
    const root = params.root ?? 'data';
    const server = await getServerOrThrow(params.serverId);
    const mounts = parseStoredMounts(server);
    const roots = mounts.map((mount) => ({
        key: mount.key,
        containerPath: mount.containerPath,
    }));

    if (roots.length === 0) {
        throw Object.assign(new Error('No filesystem mounts configured for this server'), { statusCode: 404 });
    }

    const mount = mounts.find((entry) => entry.key === root);
    if (!mount) {
        throw Object.assign(new Error(`Mount root not found: ${root}`), { statusCode: 404 });
    }

    const rootDir = await resolveServerMountHostDir(params.serverId, mount);
    if (!rootDir) {
        if (mount.mode === 'volume') {
            const listed = await listNamedVolumeDirectory({
                serverId: params.serverId,
                image: server.docker_image,
                mountKey: mount.key,
                apiPath: params.path,
                containerId: server.docker_container_id,
                containerStatus: server.container_status,
                containerPath: mount.containerPath,
            });
            return {
                root,
                path: listed.apiPath,
                entries: listed.entries,
                roots,
            };
        }

        throw Object.assign(
            new Error(`Named volume "${mount.key}" is not directly accessible from the panel backend container.`),
            { statusCode: 501, publicMessage: true }
        );
    }

    const resolved = resolveSafeChildPath(rootDir, params.path);
    const st = await fs.lstat(resolved.absPath).catch(() => null);

    if (!st) throw Object.assign(new Error('Path not found'), { statusCode: 404 });
    if (st.isSymbolicLink()) throw Object.assign(new Error('Symbolic links are not allowed'), { statusCode: 400 });
    await ensureResolvedPathInsideRoot(resolved.absPath, rootDir);
    if (!st.isDirectory()) throw Object.assign(new Error('Path is not a directory'), { statusCode: 400 });

    const entries = await listDirectory(resolved.absPath);
    return {
        root,
        path: resolved.apiPath,
        entries,
        roots,
    };
}

export async function resolveServerPath(params: {
    serverId: number;
    path?: string;
    root?: ServerFsRoot;
}): Promise<{ root: string; apiPath: string; absPath: string; rootDir: string }> {
    const root = params.root ?? 'data';
    const fsRoot = await getServerFsRoot({ serverId: params.serverId, root });
    return {
        root: fsRoot.root,
        ...resolveSafeChildPath(fsRoot.rootDir, params.path),
        rootDir: fsRoot.rootDir,
    };
}
