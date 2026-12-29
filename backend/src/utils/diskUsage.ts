import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { serverRepository } from '../database/index.js';
import { parseStoredMounts } from '../providers/runtimeConfig.js';
import { getServerStoragePaths, resolveServerMountHostDir } from './storage.js';
import { logError } from './logger.js';
import { round2 } from './number.js';

const execFileAsync = promisify(execFile);

export const DISK_USAGE_SCAN_INTERVAL_MS = 2 * 60_000;

type DiskCacheEntry = {
  value: number;
  scannedAt: number;
};

const hostDiskCache = new Map<string, DiskCacheEntry>();
const serverDiskCache = new Map<number, DiskCacheEntry>();

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function getFilesystemUsagePercent(targetPath: string): Promise<number> {
  const { stdout } = await execFileAsync('df', ['-Pk', targetPath]);
  const lines = stdout.trim().split('\n');
  if (lines.length < 2) return 0;

  // Filesystem 1024-blocks Used Available Capacity Mounted on
  const parts = lines[1].trim().split(/\s+/);
  const totalKb = Number.parseInt(parts[1] ?? '', 10);
  const usedKb = Number.parseInt(parts[2] ?? '', 10);

  if (!Number.isFinite(totalKb) || totalKb <= 0) return 0;
  if (!Number.isFinite(usedKb) || usedKb < 0) return 0;

  return clampPercent(round2((usedKb / totalKb) * 100));
}

async function getFilesystemTotalBytes(targetPath: string): Promise<number> {
  const { stdout } = await execFileAsync('df', ['-Pk', targetPath]);
  const lines = stdout.trim().split('\n');
  if (lines.length < 2) return 0;

  const parts = lines[1].trim().split(/\s+/);
  const totalKb = Number.parseInt(parts[1] ?? '', 10);

  if (!Number.isFinite(totalKb) || totalKb <= 0) return 0;
  return totalKb * 1024;
}

function parseDuTotalKb(stdout: unknown): number | null {
  if (typeof stdout !== 'string') return null;

  const sizeKb = Number.parseInt(stdout.trim().split(/\s+/)[0] ?? '', 10);
  if (!Number.isFinite(sizeKb) || sizeKb < 0) return null;

  return sizeKb;
}

async function getDirectorySizeBytes(targetPath: string): Promise<number> {
  let stdout: unknown;
  try {
    ({ stdout } = await execFileAsync('du', ['-sk', targetPath]));
  } catch (error) {
    const partial = parseDuTotalKb((error as { stdout?: unknown }).stdout);
    if (partial === null) throw error;
    return partial * 1024;
  }

  return (parseDuTotalKb(stdout) ?? 0) * 1024;
}

function isFresh(entry: DiskCacheEntry | undefined, ttlMs: number): boolean {
  return !!entry && Date.now() - entry.scannedAt < ttlMs;
}

export async function getCachedHostDiskUsagePercent(
  targetPath = '/',
  ttlMs = DISK_USAGE_SCAN_INTERVAL_MS
): Promise<number> {
  const cached = hostDiskCache.get(targetPath);
  if (cached && isFresh(cached, ttlMs)) return cached.value;

  try {
    const value = await getFilesystemUsagePercent(targetPath);
    hostDiskCache.set(targetPath, { value, scannedAt: Date.now() });
    return value;
  } catch (error) {
    logError('UTIL:DISK_USAGE:HOST', error);
    return cached?.value ?? 0;
  }
}

export async function getCachedServerStorageDiskUsagePercent(
  serverId: number,
  ttlMs = DISK_USAGE_SCAN_INTERVAL_MS
): Promise<number> {
  const cached = serverDiskCache.get(serverId);
  if (cached && isFresh(cached, ttlMs)) return cached.value;

  try {
    const { serverRoot } = getServerStoragePaths(serverId);
    const serverRootExists = await pathExists(serverRoot);
    let serverBytes = serverRootExists ? await getDirectorySizeBytes(serverRoot) : 0;
    let fsRefPath: string | null = serverRootExists ? serverRoot : null;

    const seenDirs = new Set<string>();
    if (serverRootExists) {
      seenDirs.add(path.resolve(serverRoot));
    }

    let mounts: ReturnType<typeof parseStoredMounts> = [];
    try {
      const server = await serverRepository.findById(serverId);
      if (server) {
        mounts = parseStoredMounts(server);
      }
    } catch {
      mounts = [];
    }

    for (const mount of mounts) {
      if (mount.mode !== 'volume' && !mount.hostPath) continue;

      let dir: string | null = null;
      try {
        dir = await resolveServerMountHostDir(serverId, mount);
      } catch {
        continue;
      }

      if (!dir) continue;
      const resolvedDir = path.resolve(dir);
      if (seenDirs.has(resolvedDir)) continue;

      try {
        const size = await getDirectorySizeBytes(resolvedDir);
        seenDirs.add(resolvedDir);
        serverBytes += size;
        if (!fsRefPath) {
          fsRefPath = resolvedDir;
        }
      } catch {
        // Silently skip inaccessible or missing mount directories (e.g., ENOENT/EACCES).
        continue;
      }
    }

    if (!fsRefPath) {
      serverDiskCache.set(serverId, { value: 0, scannedAt: Date.now() });
      return 0;
    }

    const filesystemBytes = await getFilesystemTotalBytes(fsRefPath);

    const value = filesystemBytes > 0
      ? clampPercent(round2((serverBytes / filesystemBytes) * 100))
      : 0;

    serverDiskCache.set(serverId, { value, scannedAt: Date.now() });
    return value;
  } catch (error) {
    logError('UTIL:DISK_USAGE:SERVER', error);
    return cached?.value ?? 0;
  }
}
