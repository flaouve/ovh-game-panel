import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { OneShotContainerSpec } from '../utils/docker/containers.js';
import { buildManagedVolumeName } from '../utils/docker/volumes.js';
import { logError } from '../utils/logger.js';

export type RunOneShotFn = (
    spec: OneShotContainerSpec
) => Promise<{ exitCode: number; stdout: string; stderr: string }>;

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
    '[ -L "$p" ] && exit 21',
    '[ -e "$p" ] || exit 22',
    '[ -f "$p" ] || exit 23',
    'sz=$(stat -c "%s" "$p" 2>/dev/null || wc -c < "$p" 2>/dev/null || echo 0)',
    'if [ "$sz" -gt "$max" ] 2>/dev/null; then',
    '  exit 24',
    'fi',
    'exec base64 < "$p"',
].join('\n');

const WRITE_VOLUME_FILE_SCRIPT = [
    'p="$1"',
    '[ -L "$p" ] && exit 21',
    '[ -e "$p" ] || exit 22',
    '[ -f "$p" ] || exit 23',
    'cat /in/content > "$p"',
].join('\n');

const MKDIR_VOLUME_DIR_SCRIPT = [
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
    'parent="$1"',
    'name="$2"',
    '[ -L "$parent" ] && exit 21',
    '[ -e "$parent" ] || exit 22',
    '[ -d "$parent" ] || exit 23',
    'target="$parent/$name"',
    '[ -e "$target" ] || [ -L "$target" ] && exit 25',
    'cp /in/content "$target"',
].join('\n');

const RENAME_VOLUME_PATH_SCRIPT = [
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
    'for p in "$@"; do',
    '  [ -e "$p" ] || [ -L "$p" ] || continue',
    '  [ -L "$p" ] && exit 21',
    '  rm -rf -- "$p"',
    'done',
].join('\n');

function normalizeVolumeApiPath(apiPath: string | undefined): string {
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

async function withTempContentDir<T>(
    content: string,
    fn: (tempDir: string) => Promise<T>
): Promise<T> {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'gp-vol-write-'));
    try {
        const contentPath = path.join(tempDir, 'content');
        await fs.writeFile(contentPath, content, { encoding: 'utf8', mode: 0o600 });
        return await fn(tempDir);
    } finally {
        await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
    }
}

export async function readNamedVolumeFile(params: {
    serverId: number;
    image: string;
    mountKey: string;
    apiPath: string;
    maxBytes?: number;
    runOneShot?: RunOneShotFn;
}): Promise<{ apiPath: string; buffer: Buffer }> {
    const apiPath = normalizeVolumeApiPath(params.apiPath);
    if (apiPath === '/') {
        throw Object.assign(new Error('Path is not a file'), { statusCode: 400 });
    }
    const maxBytes = params.maxBytes ?? DEFAULT_MAX_INLINE_BYTES;
    const targetPath = toContainerPath(apiPath);
    const volumeName = buildManagedVolumeName(params.serverId, params.mountKey);
    const runOneShot = resolveRunOneShot(params.runOneShot);

    const result = await runOneShot({
        image: params.image,
        namePrefix: `read-vol-${params.serverId}`,
        entrypoint: [],
        user: '0:0',
        networkMode: 'none',
        cmd: ['sh', '-c', READ_VOLUME_FILE_SCRIPT, '--', targetPath, String(maxBytes)],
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

    await withTempContentDir(params.content, async (tempDir) => {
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
                {
                    key: 'in',
                    type: 'bind',
                    hostPath: tempDir,
                    containerPath: '/in',
                    readOnly: true,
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
    });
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

    await withTempContentDir(params.content, async (tempDir) => {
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
                {
                    key: 'in',
                    type: 'bind',
                    hostPath: tempDir,
                    containerPath: '/in',
                    readOnly: true,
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
    });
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
