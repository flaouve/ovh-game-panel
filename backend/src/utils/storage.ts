import path from 'node:path';
import fs from 'node:fs/promises';
import { getConfig } from '../config.js';
import { MANAGED_LABEL, PROJECT_LABEL, SERVER_ID_LABEL } from './docker/labels.js';
import {
  buildManagedVolumeName,
  ensureVolume,
  inspectVolumeMountpoint,
  removeVolume,
} from './docker/volumes.js';
import { logInfo } from './logger.js';
import { isBlockedHostPath, type MountMode, type NormalizedMount } from './mounts.js';

const { gamepanelServersDir } = getConfig();

type ServerStoragePaths = {
  serverRoot: string;
  dataDir: string;
  backupDir: string;
};

export type ServerMountPath = {
  key: string;
  type?: 'volume' | 'bind';
  volumeName?: string;
  hostPath: string;
  containerPath: string;
  readOnly?: boolean;
};

export type ServerMountOwnership = {
  uid: number;
  gid: number;
};

export function getServerStoragePaths(storageKey: string | number): ServerStoragePaths {
  const serverRoot = path.join(gamepanelServersDir, String(storageKey));

  return {
    serverRoot,
    dataDir: path.join(serverRoot, 'data'),
    backupDir: path.join(serverRoot, 'backup'),
  };
}

export async function ensureServerDataDirs(storageKey: string | number): Promise<ServerStoragePaths> {
  const id =
    typeof storageKey === 'number'
      ? storageKey
      : Number.parseInt(String(storageKey), 10);

  if (!Number.isInteger(id) || id <= 0) {
    throw new Error(`Invalid storageKey/serverId: ${String(storageKey)}`);
  }

  const paths = getServerStoragePaths(id);

  await fs.mkdir(paths.dataDir, { recursive: true });
  await fs.mkdir(paths.backupDir, { recursive: true });

  return paths;
}

function assertValidServerId(storageKey: string | number, action: string): number {
  const id =
    typeof storageKey === 'number'
      ? storageKey
      : Number.parseInt(String(storageKey), 10);

  if (!Number.isInteger(id) || id <= 0) {
    throw new Error(`Invalid storageKey/serverId ${action}: ${String(storageKey)}`);
  }

  return id;
}

function getServerMountDir(serverId: number, key: string): string {
  const paths = getServerStoragePaths(serverId);
  return path.join(paths.serverRoot, key);
}

async function chownRecursive(target: string, ownership: ServerMountOwnership): Promise<void> {
  const st = await fs.lstat(target);
  if (st.isSymbolicLink()) return;

  await fs.chown(target, ownership.uid, ownership.gid);

  if (!st.isDirectory()) return;

  const entries = await fs.readdir(target);
  await Promise.all(entries.map((entry) => chownRecursive(path.join(target, entry), ownership)));
}

export async function ensureServerMountDirs(
  storageKey: string | number,
  mounts: Array<{ key: string; containerPath: string; mode?: MountMode; hostPath?: string }>,
  ownership?: ServerMountOwnership
): Promise<ServerMountPath[]> {
  const id = assertValidServerId(storageKey, 'for mount creation');
  const resolved: ServerMountPath[] = [];

  for (const mount of mounts) {
    if (mount.mode === 'volume') {
      const volumeName = buildManagedVolumeName(id, mount.key);
      const { composeProjectName } = getConfig();
      const vol = await ensureVolume({
        name: volumeName,
        labels: {
          [MANAGED_LABEL]: 'true',
          [PROJECT_LABEL]: composeProjectName,
          [SERVER_ID_LABEL]: String(id),
          'gamepanel.mountKey': mount.key,
        },
      });

      if (ownership && vol.created && vol.mountpoint) {
        try {
          await fs.access(vol.mountpoint);
          await chownRecursive(vol.mountpoint, ownership);
        } catch {
          // Best-effort only: volume mountpoint may not be visible inside a containerized backend.
        }
      }

      resolved.push({
        key: mount.key,
        type: 'volume',
        volumeName,
        hostPath: vol.mountpoint,
        containerPath: mount.containerPath,
      });
      continue;
    }

    let hostResolved: string;
    if (mount.hostPath) {
      hostResolved = path.resolve(mount.hostPath);
      const existingRealPath = await fs.realpath(hostResolved).catch(() => null);
      if (existingRealPath && isBlockedHostPath(existingRealPath)) {
        throw new Error(`Refusing to mount protected system path: ${existingRealPath}`);
      }

      await fs.mkdir(hostResolved, { recursive: true });
      const realPath = await fs.realpath(hostResolved);
      if (isBlockedHostPath(realPath)) {
        throw new Error(`Refusing to mount protected system path: ${realPath}`);
      }
    } else {
      const paths = getServerStoragePaths(id);
      const rootResolved = path.resolve(paths.serverRoot);
      hostResolved = path.resolve(getServerMountDir(id, mount.key));

      if (!hostResolved.startsWith(rootResolved + path.sep)) {
        throw new Error(`Refusing to create mount outside server root: ${hostResolved}`);
      }

      await fs.mkdir(hostResolved, { recursive: true });
      if (ownership) {
        await chownRecursive(hostResolved, ownership);
      }
    }

    resolved.push({
      key: mount.key,
      type: 'bind',
      hostPath: hostResolved,
      containerPath: mount.containerPath,
    });
  }

  return resolved;
}

/** Resolves the host-accessible directory for a server mount, or null if a volume mountpoint is inaccessible. */
export async function resolveServerMountHostDir(
  serverId: number,
  mount: Pick<NormalizedMount, 'key' | 'mode' | 'hostPath'>
): Promise<string | null> {
  const id = assertValidServerId(serverId, 'for mount resolution');

  if (mount.mode === 'volume') {
    const mountpoint = await inspectVolumeMountpoint(buildManagedVolumeName(id, mount.key));
    if (!mountpoint) return null;

    try {
      await fs.access(mountpoint);
      return mountpoint;
    } catch {
      return null;
    }
  }

  return mount.hostPath
    ? path.resolve(mount.hostPath)
    : path.resolve(getServerMountDir(id, mount.key));
}

/** Removes managed storage (named volume or panel-managed bind directory) for a server mount, skipping custom host paths. */
export async function removeServerMountStorage(
  serverId: number,
  mount: Pick<NormalizedMount, 'key' | 'mode' | 'hostPath'>
): Promise<void> {
  const id = assertValidServerId(serverId, 'for mount deletion');

  if (mount.mode === 'volume') {
    await removeVolume(buildManagedVolumeName(id, mount.key), { force: true });
    return;
  }

  if (mount.hostPath) {
    logInfo(
      'STORAGE:MOUNT_DELETE',
      'Skipping automatic deletion of custom hostPath bind mount',
      { serverId: id, key: mount.key, hostPath: mount.hostPath }
    );
    return;
  }

  await removeServerMountDir(id, mount.key);
}

export async function removeServerDataDir(storageKey: string | number): Promise<void> {
  const id = assertValidServerId(storageKey, 'for deletion');

  const target = path.join(gamepanelServersDir, String(id));
  const rootResolved = path.resolve(gamepanelServersDir);
  const targetResolved = path.resolve(target);

  if (!targetResolved.startsWith(rootResolved + path.sep)) {
    throw new Error(`Refusing to delete outside servers dir: ${targetResolved}`);
  }

  await fs.rm(targetResolved, { recursive: true, force: true });
}

const MOUNT_KEY_RE = /^[a-zA-Z0-9_-]{1,40}$/;

export async function removeServerMountDir(storageKey: string | number, key: string): Promise<void> {
  const id = assertValidServerId(storageKey, 'for mount deletion');
  if (!MOUNT_KEY_RE.test(key)) {
    throw new Error(`Invalid mount key for deletion: ${key}`);
  }

  const paths = getServerStoragePaths(id);
  const rootResolved = path.resolve(paths.serverRoot);
  const targetResolved = path.resolve(path.join(paths.serverRoot, key));

  if (!targetResolved.startsWith(rootResolved + path.sep)) {
    throw new Error(`Refusing to delete mount outside server root: ${targetResolved}`);
  }

  await fs.rm(targetResolved, { recursive: true, force: true });
}
