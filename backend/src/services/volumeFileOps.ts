import { createReadStream, createWriteStream, promises as fs } from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import tar from 'tar-stream';
import type { OneShotContainerSpec } from '../utils/docker/containers.js';
import { buildManagedVolumeName } from '../utils/docker/volumes.js';
import { logError } from '../utils/logger.js';
import {
    normalizeLiveContainerRoot,
    resolveLiveContainerTargetPath,
    type ExecInContainerFn,
} from './volumeFileListing.js';

export type RunOneShotFn = (
    spec: OneShotContainerSpec
) => Promise<{ exitCode: number; stdout: string; stderr: string }>;

const READ_DOMAIN_EXIT_CODES = new Set([0, 21, 22, 23, 24]);

const DEFAULT_MAX_INLINE_BYTES = 2 * 1024 * 1024; // 2 MB

// POSIX shell scripts invoked with user-derived paths strictly as positional argv ($1, $2, ...),
// never interpolated into shell text.
// Exit codes:
//   21 = symbolic link rejected
//   22 = target does not exist
//   23 = wrong file type (expected file or directory)
//   24 = file exceeds max size
//   25 = target already exists

const READ_VOLUME_FILE_SCRIPT = [
    'p="$1"',
    'max="$2"',
    'root="$3"',
    'case "$p" in "$root"|"$root"/*) ;; *) exit 21 ;; esac',
    'cur="$p"',
    'while [ "$cur" != "$root" ] && [ "$cur" != "/" ]; do',
    '  [ -L "$cur" ] && exit 21',
    '  cur="$(dirname "$cur")"',
    'done',
    '[ -L "$root" ] && exit 21',
    '[ -e "$p" ] || exit 22',
    '[ -f "$p" ] || exit 23',
    'sz=$(stat -c "%s" "$p" 2>/dev/null || wc -c < "$p" 2>/dev/null || echo 0)',
    'if [ "$sz" -gt "$max" ] 2>/dev/null; then',
    '  exit 24',
    'fi',
    'exec base64 < "$p"',
].join('\n');

const WRITE_VOLUME_FILE_SCRIPT = [
    'set -e',
    'p="$1"',
    '[ -L "$p" ] && exit 21',
    '[ -e "$p" ] || exit 22',
    '[ -f "$p" ] || exit 23',
    'cat /tmp/gp-in/content > "$p"',
].join('\n');

const MKDIR_VOLUME_DIR_SCRIPT = [
    'set -e',
    'parent="$1"',
    'name="$2"',
    '[ -L "$parent" ] && exit 21',
    '[ -e "$parent" ] || exit 22',
    '[ -d "$parent" ] || exit 23',
    'target="$parent/$name"',
    '[ -e "$target" ] || [ -L "$target" ] && exit 25',
    'mkdir "$target"',
].join('\n');

const TOUCH_VOLUME_FILE_SCRIPT = [
    'set -e',
    'parent="$1"',
    'name="$2"',
    '[ -L "$parent" ] && exit 21',
    '[ -e "$parent" ] || exit 22',
    '[ -d "$parent" ] || exit 23',
    'target="$parent/$name"',
    '[ -e "$target" ] || [ -L "$target" ] && exit 25',
    'cp /tmp/gp-in/content "$target"',
].join('\n');

const RENAME_VOLUME_PATH_SCRIPT = [
    'set -e',
    'from="$1"',
    'to="$2"',
    '[ -L "$from" ] && exit 21',
    '[ -e "$from" ] || exit 22',
    'to_parent="$(dirname "$to")"',
    '[ -L "$to_parent" ] && exit 21',
    '[ -e "$to_parent" ] || exit 22',
    '[ -d "$to_parent" ] || exit 23',
    'mv "$from" "$to"',
].join('\n');

const DELETE_VOLUME_PATHS_SCRIPT = [
    'set -e',
    'for p in "$@"; do',
    '  [ -e "$p" ] || [ -L "$p" ] || continue',
    '  [ -L "$p" ] && exit 21',
    '  rm -rf -- "$p"',
    'done',
].join('\n');

const COPY_HOST_FILE_INTO_VOLUME_SCRIPT = [
    'set -e',
    'target="$1"',
    'base="$2"',
    'overwrite="$3"',
    'uid="$4"',
    'gid="$5"',
    'parent="$(dirname "$target")"',
    'cur="$parent"',
    'while [ "$cur" != "/src" ] && [ "$cur" != "/" ]; do',
    '  [ -L "$cur" ] && exit 21',
    '  cur="$(dirname "$cur")"',
    'done',
    'created_parent=0',
    'if [ ! -e "$parent" ]; then created_parent=1; fi',
    'mkdir -p -- "$parent"',
    '[ -L "$parent" ] && exit 21',
    '[ -d "$parent" ] || exit 23',
    '[ -L "$target" ] && exit 21',
    '[ -d "$target" ] && exit 23',
    'if [ "$overwrite" != "1" ] && [ -e "$target" ]; then exit 25; fi',
    'cp -- "/tmp/gp-in/$base" "$target"',
    'if [ -n "$uid" ] && [ -n "$gid" ]; then',
    '  chown "${uid}:${gid}" -- "$target"',
    '  if [ "$created_parent" = "1" ]; then',
    '    chown "${uid}:${gid}" -- "$parent"',
    '  fi',
    'fi',
    'if command -v chcon >/dev/null 2>&1; then',
    '  chcon system_u:object_r:container_file_t:s0 -- "$target" 2>/dev/null || true',
    '  if [ "$created_parent" = "1" ]; then',
    '    chcon system_u:object_r:container_file_t:s0 -- "$parent" 2>/dev/null || true',
    '  fi',
    'fi',
].join('\n');

const STAT_VOLUME_PATH_SCRIPT = [
    'p="$1"',
    '[ -L "$p" ] && exit 21',
    '[ -e "$p" ] || exit 22',
    'if [ -d "$p" ]; then',
    '  printf "d\\t0\\n"',
    'elif [ -f "$p" ]; then',
    '  sz=$(stat -c "%s" "$p" 2>/dev/null || wc -c < "$p" 2>/dev/null || echo 0)',
    '  printf "f\\t%s\\n" "$sz"',
    'else',
    '  exit 23',
    'fi',
].join('\n');

const COPY_VOLUME_FILE_TO_HOST_SCRIPT = [
    'p="$1"',
    'name="$2"',
    '[ -L "$p" ] && exit 21',
    '[ -e "$p" ] || exit 22',
    '[ -f "$p" ] || exit 23',
    'mkdir -p /tmp/gp-out && cp -- "$p" "/tmp/gp-out/$name"',
].join('\n');

const ARCHIVE_VOLUME_DIR_TO_HOST_SCRIPT = [
    'p="$1"',
    'name="$2"',
    '[ -L "$p" ] && exit 21',
    '[ -e "$p" ] || exit 22',
    '[ -d "$p" ] || exit 23',
    'mkdir -p /tmp/gp-out && tar -czf "/tmp/gp-out/$name" -C "$p" .',
].join('\n');

const COPY_HOST_DIR_INTO_VOLUME_SCRIPT = [
    'set -e',
    'dest="$1"',
    'uid="$2"',
    'gid="$3"',
    '[ -L "$dest" ] && exit 21',
    '[ -e "$dest" ] || exit 22',
    '[ -d "$dest" ] || exit 23',
    'if [ ! -d /tmp/gp-in ]; then exit 22; fi',
    'for entry in /tmp/gp-in/* /tmp/gp-in/.[!.]* /tmp/gp-in/..?*; do',
    '  [ -e "$entry" ] || [ -L "$entry" ] || continue',
    '  base="$(basename "$entry")"',
    '  cp -a -- "$entry" "$dest/"',
    '  if [ -n "$uid" ] && [ -n "$gid" ]; then',
    '    chown -R "${uid}:${gid}" -- "$dest/$base"',
    '  fi',
    '  if command -v chcon >/dev/null 2>&1; then',
    '    chcon -R system_u:object_r:container_file_t:s0 -- "$dest/$base" 2>/dev/null || true',
    '  fi',
    'done',
].join('\n');

export function normalizeVolumeApiPath(apiPath: string | undefined): string {
    const raw = String(apiPath ?? '/').trim();
    if (!raw) return '/';

    if (raw.includes('\0') || raw.includes('\n') || raw.includes('\r')) {
        throw Object.assign(new Error('Invalid path'), { statusCode: 400 });
    }
    if (raw.split('/').includes('..')) {
        throw Object.assign(new Error('Invalid path'), { statusCode: 400 });
    }

    let out = raw.startsWith('/') ? raw : `/${raw}`;
    out = path.posix.normalize(out);
    if (out === '.') out = '/';
    if (!out.startsWith('/')) out = `/${out}`;
    if (out.includes('..')) {
        throw Object.assign(new Error('Invalid path'), { statusCode: 400 });
    }

    return out;
}

function toContainerPath(apiPath: string): string {
    return apiPath === '/' ? '/src' : `/src${apiPath}`;
}

function validateEntryName(name: string, label: string): string {
    if (
        !name ||
        name === '.' ||
        name.includes('/') ||
        name.includes('\\') ||
        name.includes('..') ||
        name.includes('\0') ||
        name.includes('\n') ||
        name.includes('\r')
    ) {
        throw Object.assign(new Error(`Invalid ${label}`), { statusCode: 400 });
    }
    return name;
}

function resolveRunOneShot(custom?: RunOneShotFn): RunOneShotFn {
    if (custom) return custom;
    return async (spec) => {
        const { runOneShotContainer } = await import('../utils/docker/containers.js');
        return runOneShotContainer(spec);
    };
}

function mapVolumeExitError(
    result: { exitCode: number; stderr: string },
    options: {
        logTag: string;
        fallbackMessage: string;
        notFoundMessage?: string;
        notExpectedTypeMessage?: string;
        existsMessage?: string;
        tooLargeMessage?: string;
        context: Record<string, unknown>;
    }
): never {
    if (result.exitCode === 21) {
        throw Object.assign(new Error('Symbolic links are not allowed'), { statusCode: 400 });
    }
    if (result.exitCode === 22) {
        throw Object.assign(new Error(options.notFoundMessage ?? 'Path not found'), { statusCode: 404 });
    }
    if (result.exitCode === 23) {
        throw Object.assign(new Error(options.notExpectedTypeMessage ?? 'Path is not a valid target'), { statusCode: 400 });
    }
    if (result.exitCode === 24) {
        throw Object.assign(new Error(options.tooLargeMessage ?? 'File too large to display'), { statusCode: 413 });
    }
    if (result.exitCode === 25) {
        throw Object.assign(new Error(options.existsMessage ?? 'File already exists'), { statusCode: 409 });
    }
    logError(options.logTag, new Error(result.stderr || options.fallbackMessage), {
        ...options.context,
        exitCode: result.exitCode,
    });
    throw Object.assign(new Error(options.fallbackMessage), { statusCode: 500 });
}

function createSingleBufferTarStream(entryName: string, content: Buffer): NodeJS.ReadableStream {
    const pack = tar.pack();
    pack.entry({ name: `gp-in/${entryName}`, size: content.length, mode: 0o600 }, content);
    pack.finalize();
    return pack;
}

async function createSingleFileTarStream(
    entryName: string,
    hostFilePath: string
): Promise<NodeJS.ReadableStream> {
    const stat = await fs.stat(hostFilePath);
    const pack = tar.pack();
    const entry = pack.entry({
        name: `gp-in/${entryName}`,
        size: stat.size,
        mode: stat.mode & 0o777,
    });
    const source = createReadStream(hostFilePath);
    source.on('error', (err) => {
        entry.destroy(err);
        pack.destroy(err);
    });
    entry.on('error', (err) => {
        source.destroy(err);
        pack.destroy(err);
    });
    entry.on('finish', () => {
        pack.finalize();
    });
    source.pipe(entry);
    return pack;
}

interface CollectedEntry {
    relPath: string;
    fullPath: string;
    type: 'dir' | 'file';
    size: number;
    mode: number;
}

async function collectDirEntries(
    rootDir: string,
    currentDir: string,
    out: CollectedEntry[]
): Promise<void> {
    const entries = await fs.readdir(currentDir, { withFileTypes: true });
    for (const dirent of entries) {
        if (dirent.isSymbolicLink()) continue;
        const fullPath = path.join(currentDir, dirent.name);
        const relPath = path.relative(rootDir, fullPath).split(path.sep).join('/');
        if (dirent.isDirectory()) {
            const stat = await fs.lstat(fullPath);
            if (stat.isSymbolicLink()) continue;
            out.push({ relPath, fullPath, type: 'dir', size: 0, mode: stat.mode & 0o777 });
            await collectDirEntries(rootDir, fullPath, out);
        } else if (dirent.isFile()) {
            const stat = await fs.lstat(fullPath);
            if (stat.isSymbolicLink()) continue;
            out.push({ relPath, fullPath, type: 'file', size: stat.size, mode: stat.mode & 0o777 });
        }
    }
}

async function createDirectoryTarStream(hostDir: string): Promise<NodeJS.ReadableStream> {
    const collected: CollectedEntry[] = [];
    await collectDirEntries(hostDir, hostDir, collected);

    const pack = tar.pack();
    void (async () => {
        try {
            pack.entry({ name: 'gp-in', type: 'directory', mode: 0o755 });
            for (const item of collected) {
                if (item.type === 'dir') {
                    pack.entry({
                        name: `gp-in/${item.relPath}`,
                        type: 'directory',
                        mode: item.mode,
                    });
                } else {
                    await new Promise<void>((resolve, reject) => {
                        const entry = pack.entry(
                            {
                                name: `gp-in/${item.relPath}`,
                                size: item.size,
                                mode: item.mode,
                            },
                            (err) => {
                                if (err) reject(err);
                                else resolve();
                            }
                        );
                        const source = createReadStream(item.fullPath);
                        source.on('error', (err) => {
                            entry.destroy(err);
                            reject(err);
                        });
                        source.pipe(entry);
                    });
                }
            }
            pack.finalize();
        } catch (err) {
            pack.destroy(err as Error);
        }
    })();

    return pack;
}

async function extractSingleFileFromTarStream(
    archiveStream: NodeJS.ReadableStream,
    destFilePath: string
): Promise<void> {
    const extract = tar.extract();
    let extracted = false;
    let extractError: Error | null = null;

    extract.on('entry', (header, stream, next) => {
        if (!extracted && header.type === 'file') {
            extracted = true;
            pipeline(stream, createWriteStream(destFilePath))
                .then(() => next())
                .catch((err) => {
                    extractError = err as Error;
                    stream.resume();
                    next(err);
                });
            return;
        }
        stream.on('end', next);
        stream.resume();
    });

    await pipeline(archiveStream, extract);
    if (extractError) {
        throw extractError;
    }
    if (!extracted) {
        throw new Error('Archive stream did not contain a regular file entry');
    }
}

export async function readNamedVolumeFile(params: {
    serverId: number;
    image: string;
    mountKey: string;
    apiPath: string;
    maxBytes?: number;
    containerId?: string | null;
    containerStatus?: string | null;
    containerPath?: string | null;
    execInContainer?: ExecInContainerFn;
    runOneShot?: RunOneShotFn;
}): Promise<{ apiPath: string; buffer: Buffer }> {
    const apiPath = normalizeVolumeApiPath(params.apiPath);
    if (apiPath === '/') {
        throw Object.assign(new Error('Path is not a file'), { statusCode: 400 });
    }
    const maxBytes = params.maxBytes ?? DEFAULT_MAX_INLINE_BYTES;
    const liveContainerId = typeof params.containerId === 'string' ? params.containerId.trim() : '';
    const liveRoot =
        liveContainerId && params.containerStatus === 'running'
            ? normalizeLiveContainerRoot(params.containerPath)
            : null;
    const liveTargetPath = liveRoot
        ? resolveLiveContainerTargetPath(liveRoot, apiPath)
        : null;

    let result: { exitCode: number; stdout: string; stderr: string } | null = null;

    if (liveContainerId && liveRoot && liveTargetPath) {
        const execFn: ExecInContainerFn = params.execInContainer ?? (async (cid, cmd, opts) => {
            const { execInContainer } = await import('../utils/docker/exec.js');
            return execInContainer(cid, cmd, opts);
        });
        try {
            const execResult = await execFn(
                liveContainerId,
                ['sh', '-c', READ_VOLUME_FILE_SCRIPT, '--', liveTargetPath, String(maxBytes), liveRoot],
                { user: '0:0' }
            );
            if (READ_DOMAIN_EXIT_CODES.has(execResult.exitCode)) {
                result = execResult;
            }
        } catch {
            // Container stopped mid-request or exec unavailable; fall back to one-shot.
        }
    }

    if (!result) {
        const targetPath = toContainerPath(apiPath);
        const volumeName = buildManagedVolumeName(params.serverId, params.mountKey);
        const runOneShot = resolveRunOneShot(params.runOneShot);

        result = await runOneShot({
            image: params.image,
            namePrefix: `read-vol-${params.serverId}`,
            entrypoint: [],
            user: '0:0',
            networkMode: 'none',
            cmd: ['sh', '-c', READ_VOLUME_FILE_SCRIPT, '--', targetPath, String(maxBytes), '/src'],
            mounts: [
                {
                    key: params.mountKey,
                    type: 'volume',
                    volumeName,
                    hostPath: '',
                    containerPath: '/src',
                    readOnly: true,
                },
            ],
        });
    }

    if (result.exitCode !== 0) {
        mapVolumeExitError(result, {
            logTag: 'SERVICE:FILE_EXPLORER:VOLUME_READ',
            fallbackMessage: `Failed to read file inside named volume "${params.mountKey}"`,
            notFoundMessage: 'File not found',
            notExpectedTypeMessage: 'Path is not a file',
            tooLargeMessage: 'File too large to display',
            context: { serverId: params.serverId, mountKey: params.mountKey, apiPath },
        });
    }

    const buffer = Buffer.from(result.stdout.replace(/\s+/g, ''), 'base64');
    return { apiPath, buffer };
}

export async function writeNamedVolumeFile(params: {
    serverId: number;
    image: string;
    mountKey: string;
    apiPath: string;
    content: string;
    runOneShot?: RunOneShotFn;
}): Promise<void> {
    const apiPath = normalizeVolumeApiPath(params.apiPath);
    if (apiPath === '/') {
        throw Object.assign(new Error('Path is not a file'), { statusCode: 400 });
    }
    const targetPath = toContainerPath(apiPath);
    const volumeName = buildManagedVolumeName(params.serverId, params.mountKey);
    const runOneShot = resolveRunOneShot(params.runOneShot);

    const result = await runOneShot({
        image: params.image,
        namePrefix: `write-vol-${params.serverId}`,
        entrypoint: [],
        user: '0:0',
        networkMode: 'none',
        cmd: ['sh', '-c', WRITE_VOLUME_FILE_SCRIPT, '--', targetPath],
        mounts: [
            {
                key: params.mountKey,
                type: 'volume',
                volumeName,
                hostPath: '',
                containerPath: '/src',
                readOnly: false,
            },
        ],
        inputArchives: [
            {
                path: '/tmp',
                stream: createSingleBufferTarStream('content', Buffer.from(params.content, 'utf8')),
            },
        ],
    });

    if (result.exitCode !== 0) {
        mapVolumeExitError(result, {
            logTag: 'SERVICE:FILE_EXPLORER:VOLUME_WRITE',
            fallbackMessage: `Failed to write file inside named volume "${params.mountKey}"`,
            notFoundMessage: 'File not found',
            notExpectedTypeMessage: 'Path is not a file',
            context: { serverId: params.serverId, mountKey: params.mountKey, apiPath },
        });
    }
}

export async function mkdirNamedVolumeDir(params: {
    serverId: number;
    image: string;
    mountKey: string;
    basePath: string;
    name: string;
    runOneShot?: RunOneShotFn;
}): Promise<void> {
    const apiPath = normalizeVolumeApiPath(params.basePath);
    const name = validateEntryName(params.name, 'folder name');
    const parentPath = toContainerPath(apiPath);
    const volumeName = buildManagedVolumeName(params.serverId, params.mountKey);
    const runOneShot = resolveRunOneShot(params.runOneShot);

    const result = await runOneShot({
        image: params.image,
        namePrefix: `mkdir-vol-${params.serverId}`,
        entrypoint: [],
        user: '0:0',
        networkMode: 'none',
        cmd: ['sh', '-c', MKDIR_VOLUME_DIR_SCRIPT, '--', parentPath, name],
        mounts: [
            {
                key: params.mountKey,
                type: 'volume',
                volumeName,
                hostPath: '',
                containerPath: '/src',
                readOnly: false,
            },
        ],
    });

    if (result.exitCode !== 0) {
        mapVolumeExitError(result, {
            logTag: 'SERVICE:FILE_EXPLORER:VOLUME_MKDIR',
            fallbackMessage: `Failed to create folder inside named volume "${params.mountKey}"`,
            notFoundMessage: 'Path not found',
            notExpectedTypeMessage: 'Path is not a directory',
            existsMessage: 'Folder already exists',
            context: { serverId: params.serverId, mountKey: params.mountKey, apiPath, name },
        });
    }
}

export async function touchNamedVolumeFile(params: {
    serverId: number;
    image: string;
    mountKey: string;
    basePath: string;
    name: string;
    content: string;
    runOneShot?: RunOneShotFn;
}): Promise<void> {
    const apiPath = normalizeVolumeApiPath(params.basePath);
    const name = validateEntryName(params.name, 'file name');
    const parentPath = toContainerPath(apiPath);
    const volumeName = buildManagedVolumeName(params.serverId, params.mountKey);
    const runOneShot = resolveRunOneShot(params.runOneShot);

    const result = await runOneShot({
        image: params.image,
        namePrefix: `touch-vol-${params.serverId}`,
        entrypoint: [],
        user: '0:0',
        networkMode: 'none',
        cmd: ['sh', '-c', TOUCH_VOLUME_FILE_SCRIPT, '--', parentPath, name],
        mounts: [
            {
                key: params.mountKey,
                type: 'volume',
                volumeName,
                hostPath: '',
                containerPath: '/src',
                readOnly: false,
            },
        ],
        inputArchives: [
            {
                path: '/tmp',
                stream: createSingleBufferTarStream('content', Buffer.from(params.content, 'utf8')),
            },
        ],
    });

    if (result.exitCode !== 0) {
        mapVolumeExitError(result, {
            logTag: 'SERVICE:FILE_EXPLORER:VOLUME_TOUCH',
            fallbackMessage: `Failed to create file inside named volume "${params.mountKey}"`,
            notFoundMessage: 'Path not found',
            notExpectedTypeMessage: 'Path is not a directory',
            existsMessage: 'File already exists',
            context: { serverId: params.serverId, mountKey: params.mountKey, apiPath, name },
        });
    }
}

export async function renameNamedVolumePath(params: {
    serverId: number;
    image: string;
    mountKey: string;
    fromPath: string;
    toPath: string;
    runOneShot?: RunOneShotFn;
}): Promise<void> {
    const fromApiPath = normalizeVolumeApiPath(params.fromPath);
    const toApiPath = normalizeVolumeApiPath(params.toPath);
    if (fromApiPath === '/') {
        throw Object.assign(new Error('Cannot rename mount root'), { statusCode: 400 });
    }
    if (toApiPath === '/') {
        throw Object.assign(new Error('Cannot replace mount root'), { statusCode: 400 });
    }

    const volumeName = buildManagedVolumeName(params.serverId, params.mountKey);
    const runOneShot = resolveRunOneShot(params.runOneShot);

    const result = await runOneShot({
        image: params.image,
        namePrefix: `rename-vol-${params.serverId}`,
        entrypoint: [],
        user: '0:0',
        networkMode: 'none',
        cmd: [
            'sh',
            '-c',
            RENAME_VOLUME_PATH_SCRIPT,
            '--',
            toContainerPath(fromApiPath),
            toContainerPath(toApiPath),
        ],
        mounts: [
            {
                key: params.mountKey,
                type: 'volume',
                volumeName,
                hostPath: '',
                containerPath: '/src',
                readOnly: false,
            },
        ],
    });

    if (result.exitCode !== 0) {
        mapVolumeExitError(result, {
            logTag: 'SERVICE:FILE_EXPLORER:VOLUME_RENAME',
            fallbackMessage: `Failed to rename path inside named volume "${params.mountKey}"`,
            notFoundMessage: 'Path not found',
            notExpectedTypeMessage: 'Destination parent is not a directory',
            context: { serverId: params.serverId, mountKey: params.mountKey, fromApiPath, toApiPath },
        });
    }
}

export async function deleteNamedVolumePaths(params: {
    serverId: number;
    image: string;
    mountKey: string;
    paths: string[];
    runOneShot?: RunOneShotFn;
}): Promise<void> {
    const normalizedTargets: string[] = [];
    for (const raw of params.paths) {
        if (!raw) continue;
        const apiPath = normalizeVolumeApiPath(raw);
        if (apiPath === '/') {
            throw Object.assign(new Error('Cannot delete mount root'), { statusCode: 400 });
        }
        normalizedTargets.push(toContainerPath(apiPath));
    }
    if (normalizedTargets.length === 0) return;

    const volumeName = buildManagedVolumeName(params.serverId, params.mountKey);
    const runOneShot = resolveRunOneShot(params.runOneShot);

    const result = await runOneShot({
        image: params.image,
        namePrefix: `delete-vol-${params.serverId}`,
        entrypoint: [],
        user: '0:0',
        networkMode: 'none',
        cmd: ['sh', '-c', DELETE_VOLUME_PATHS_SCRIPT, '--', ...normalizedTargets],
        mounts: [
            {
                key: params.mountKey,
                type: 'volume',
                volumeName,
                hostPath: '',
                containerPath: '/src',
                readOnly: false,
            },
        ],
    });

    if (result.exitCode !== 0) {
        mapVolumeExitError(result, {
            logTag: 'SERVICE:FILE_EXPLORER:VOLUME_DELETE',
            fallbackMessage: `Failed to delete paths inside named volume "${params.mountKey}"`,
            context: { serverId: params.serverId, mountKey: params.mountKey, count: normalizedTargets.length },
        });
    }
}

export interface VolumeOwnership {
    uid: number;
    gid: number;
}

function normalizeOwnershipArgs(ownership?: VolumeOwnership | null): [string, string] {
    if (!ownership) return ['', ''];
    if (
        !Number.isInteger(ownership.uid) ||
        !Number.isInteger(ownership.gid) ||
        ownership.uid < 0 ||
        ownership.gid < 0
    ) {
        throw Object.assign(new Error('Invalid ownership uid/gid'), { statusCode: 400 });
    }
    return [String(ownership.uid), String(ownership.gid)];
}

export async function copyHostFileIntoNamedVolume(params: {
    serverId: number;
    image: string;
    mountKey: string;
    apiPath: string;
    hostFilePath: string;
    overwrite: boolean;
    ownership?: VolumeOwnership | null;
    runOneShot?: RunOneShotFn;
}): Promise<void> {
    const apiPath = normalizeVolumeApiPath(params.apiPath);
    if (apiPath === '/') {
        throw Object.assign(new Error('Cannot upload over mount root'), { statusCode: 400 });
    }
    const targetPath = toContainerPath(apiPath);
    const hostBase = validateEntryName(path.basename(params.hostFilePath), 'file name');
    const [uid, gid] = normalizeOwnershipArgs(params.ownership);
    const volumeName = buildManagedVolumeName(params.serverId, params.mountKey);
    const runOneShot = resolveRunOneShot(params.runOneShot);
    const inputStream = await createSingleFileTarStream(hostBase, params.hostFilePath);

    const result = await runOneShot({
        image: params.image,
        namePrefix: `upload-vol-${params.serverId}`,
        entrypoint: [],
        user: '0:0',
        networkMode: 'none',
        cmd: [
            'sh',
            '-c',
            COPY_HOST_FILE_INTO_VOLUME_SCRIPT,
            '--',
            targetPath,
            hostBase,
            params.overwrite ? '1' : '0',
            uid,
            gid,
        ],
        mounts: [
            {
                key: params.mountKey,
                type: 'volume',
                volumeName,
                hostPath: '',
                containerPath: '/src',
                readOnly: false,
            },
        ],
        inputArchives: [
            {
                path: '/tmp',
                stream: inputStream,
            },
        ],
    });

    if (result.exitCode !== 0) {
        mapVolumeExitError(result, {
            logTag: 'SERVICE:FILE_TRANSFER:VOLUME_COPY_IN',
            fallbackMessage: `Failed to copy file into named volume "${params.mountKey}"`,
            notExpectedTypeMessage: 'Cannot overwrite directory',
            existsMessage: 'File already exists',
            context: { serverId: params.serverId, mountKey: params.mountKey, apiPath },
        });
    }
}

export async function statNamedVolumePath(params: {
    serverId: number;
    image: string;
    mountKey: string;
    apiPath: string;
    runOneShot?: RunOneShotFn;
}): Promise<{ apiPath: string; type: 'dir' | 'file'; size: number }> {
    const apiPath = normalizeVolumeApiPath(params.apiPath);
    const targetPath = toContainerPath(apiPath);
    const volumeName = buildManagedVolumeName(params.serverId, params.mountKey);
    const runOneShot = resolveRunOneShot(params.runOneShot);

    const result = await runOneShot({
        image: params.image,
        namePrefix: `stat-vol-${params.serverId}`,
        entrypoint: [],
        user: '0:0',
        networkMode: 'none',
        cmd: ['sh', '-c', STAT_VOLUME_PATH_SCRIPT, '--', targetPath],
        mounts: [
            {
                key: params.mountKey,
                type: 'volume',
                volumeName,
                hostPath: '',
                containerPath: '/src',
                readOnly: true,
            },
        ],
    });

    if (result.exitCode !== 0) {
        mapVolumeExitError(result, {
            logTag: 'SERVICE:FILE_TRANSFER:VOLUME_STAT',
            fallbackMessage: `Failed to stat path inside named volume "${params.mountKey}"`,
            notFoundMessage: 'Path not found',
            notExpectedTypeMessage: 'Path is not a regular file or directory',
            context: { serverId: params.serverId, mountKey: params.mountKey, apiPath },
        });
    }

    const line = result.stdout.trim();
    const [kind, sizeStr] = line.split('\t');
    const size = Number.parseInt(sizeStr ?? '0', 10);
    if ((kind !== 'd' && kind !== 'f') || !Number.isFinite(size) || size < 0) {
        logError('SERVICE:FILE_TRANSFER:VOLUME_STAT_PARSE', new Error(`Unexpected stat output: ${line}`), {
            serverId: params.serverId,
            mountKey: params.mountKey,
            apiPath,
        });
        throw Object.assign(
            new Error(`Failed to stat path inside named volume "${params.mountKey}"`),
            { statusCode: 500 }
        );
    }

    return {
        apiPath,
        type: kind === 'd' ? 'dir' : 'file',
        size,
    };
}

export async function copyNamedVolumeFileToHost(params: {
    serverId: number;
    image: string;
    mountKey: string;
    apiPath: string;
    destHostDir: string;
    destFileName: string;
    runOneShot?: RunOneShotFn;
}): Promise<void> {
    const apiPath = normalizeVolumeApiPath(params.apiPath);
    if (apiPath === '/') {
        throw Object.assign(new Error('Path is not a file'), { statusCode: 400 });
    }
    const destFileName = validateEntryName(params.destFileName, 'file name');
    const targetPath = toContainerPath(apiPath);
    const volumeName = buildManagedVolumeName(params.serverId, params.mountKey);
    const runOneShot = resolveRunOneShot(params.runOneShot);

    const result = await runOneShot({
        image: params.image,
        namePrefix: `copyout-vol-${params.serverId}`,
        entrypoint: [],
        user: '0:0',
        networkMode: 'none',
        cmd: ['sh', '-c', COPY_VOLUME_FILE_TO_HOST_SCRIPT, '--', targetPath, destFileName],
        mounts: [
            {
                key: params.mountKey,
                type: 'volume',
                volumeName,
                hostPath: '',
                containerPath: '/src',
                readOnly: true,
            },
        ],
        outputArchive: {
            path: `/tmp/gp-out/${destFileName}`,
            consume: (s) =>
                extractSingleFileFromTarStream(s, path.join(params.destHostDir, destFileName)),
        },
    });

    if (result.exitCode !== 0) {
        mapVolumeExitError(result, {
            logTag: 'SERVICE:FILE_TRANSFER:VOLUME_COPY_OUT',
            fallbackMessage: `Failed to copy file from named volume "${params.mountKey}"`,
            notFoundMessage: 'File not found',
            notExpectedTypeMessage: 'Path is not a regular file',
            context: { serverId: params.serverId, mountKey: params.mountKey, apiPath },
        });
    }
}

export async function archiveNamedVolumeDirToHost(params: {
    serverId: number;
    image: string;
    mountKey: string;
    apiPath: string;
    destHostDir: string;
    destFileName: string;
    runOneShot?: RunOneShotFn;
}): Promise<{ format: 'zip' | 'targz' }> {
    const apiPath = normalizeVolumeApiPath(params.apiPath);
    const destFileName = validateEntryName(params.destFileName, 'archive name');
    const outName = `${destFileName}.tar.gz`;
    const targetPath = toContainerPath(apiPath);
    const volumeName = buildManagedVolumeName(params.serverId, params.mountKey);
    const runOneShot = resolveRunOneShot(params.runOneShot);

    const result = await runOneShot({
        image: params.image,
        namePrefix: `archive-vol-${params.serverId}`,
        entrypoint: [],
        user: '0:0',
        networkMode: 'none',
        cmd: ['sh', '-c', ARCHIVE_VOLUME_DIR_TO_HOST_SCRIPT, '--', targetPath, outName],
        mounts: [
            {
                key: params.mountKey,
                type: 'volume',
                volumeName,
                hostPath: '',
                containerPath: '/src',
                readOnly: true,
            },
        ],
        outputArchive: {
            path: `/tmp/gp-out/${outName}`,
            consume: (s) =>
                extractSingleFileFromTarStream(s, path.join(params.destHostDir, outName)),
        },
    });

    if (result.exitCode !== 0) {
        mapVolumeExitError(result, {
            logTag: 'SERVICE:FILE_TRANSFER:VOLUME_ARCHIVE_OUT',
            fallbackMessage: `Failed to archive directory from named volume "${params.mountKey}"`,
            notFoundMessage: 'Path not found',
            notExpectedTypeMessage: 'Path is not a directory',
            context: { serverId: params.serverId, mountKey: params.mountKey, apiPath },
        });
    }

    return { format: 'targz' };
}

export async function copyHostDirIntoNamedVolume(params: {
    serverId: number;
    image: string;
    mountKey: string;
    destApiPath: string;
    hostDir: string;
    ownership?: VolumeOwnership | null;
    runOneShot?: RunOneShotFn;
}): Promise<void> {
    const destApiPath = normalizeVolumeApiPath(params.destApiPath);
    const destPath = toContainerPath(destApiPath);
    const [uid, gid] = normalizeOwnershipArgs(params.ownership);
    const volumeName = buildManagedVolumeName(params.serverId, params.mountKey);
    const runOneShot = resolveRunOneShot(params.runOneShot);
    const inputStream = await createDirectoryTarStream(params.hostDir);

    const result = await runOneShot({
        image: params.image,
        namePrefix: `copydir-vol-${params.serverId}`,
        entrypoint: [],
        user: '0:0',
        networkMode: 'none',
        cmd: ['sh', '-c', COPY_HOST_DIR_INTO_VOLUME_SCRIPT, '--', destPath, uid, gid],
        mounts: [
            {
                key: params.mountKey,
                type: 'volume',
                volumeName,
                hostPath: '',
                containerPath: '/src',
                readOnly: false,
            },
        ],
        inputArchives: [
            {
                path: '/tmp',
                stream: inputStream,
            },
        ],
    });

    if (result.exitCode !== 0) {
        mapVolumeExitError(result, {
            logTag: 'SERVICE:FILE_TRANSFER:VOLUME_COPY_DIR_IN',
            fallbackMessage: `Failed to copy directory into named volume "${params.mountKey}"`,
            notFoundMessage: 'Destination directory not found',
            notExpectedTypeMessage: 'Destination is not a directory',
            context: { serverId: params.serverId, mountKey: params.mountKey, destApiPath },
        });
    }
}
