import path from 'node:path';
import type { FsEntry } from '../utils/fsBrowser.js';
import type { OneShotContainerSpec } from '../utils/docker/containers.js';
import { buildManagedVolumeName } from '../utils/docker/volumes.js';
import { logError } from '../utils/logger.js';

type RunOneShotFn = (
    spec: OneShotContainerSpec
) => Promise<{ exitCode: number; stdout: string; stderr: string }>;

// POSIX shell script invoked with target path as $1 (never interpolated into shell text).
// Exit codes:
//   21 = target is a symlink
//   22 = target does not exist
//   23 = target is not a directory
const LIST_VOLUME_SCRIPT = [
    'p="$1"',
    '[ -L "$p" ] && exit 21',
    '[ -e "$p" ] || exit 22',
    '[ -d "$p" ] || exit 23',
    'if find "$p" -mindepth 0 -maxdepth 0 -printf "" >/dev/null 2>&1; then',
    '  exec find "$p" -mindepth 1 -maxdepth 1 -printf "%y\\t%s\\t%T@\\t%f\\0"',
    'fi',
    'for e in "$p"/* "$p"/.[!.]* "$p"/..?*; do',
    '  [ -e "$e" ] || [ -L "$e" ] || continue',
    '  name="${e##*/}"',
    '  if [ -L "$e" ]; then t="l"; elif [ -d "$e" ]; then t="d"; else t="f"; fi',
    '  sz=$(stat -c "%s" "$e" 2>/dev/null || wc -c < "$e" 2>/dev/null || echo 0)',
    '  mt=$(stat -c "%Y" "$e" 2>/dev/null || echo 0)',
    '  printf "%s\\t%s\\t%s\\t%s\\0" "$t" "$sz" "$mt" "$name"',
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

export function parseVolumeListOutput(stdout: string): FsEntry[] {
    if (!stdout) return [];

    const records = stdout.split('\0');
    const entries: FsEntry[] = [];

    for (const record of records) {
        if (!record) continue;

        const firstTab = record.indexOf('\t');
        const secondTab = firstTab === -1 ? -1 : record.indexOf('\t', firstTab + 1);
        const thirdTab = secondTab === -1 ? -1 : record.indexOf('\t', secondTab + 1);
        if (firstTab === -1 || secondTab === -1 || thirdTab === -1) continue;

        const rawType = record.slice(0, firstTab);
        const rawSize = record.slice(firstTab + 1, secondTab);
        const rawEpoch = record.slice(secondTab + 1, thirdTab);
        const name = record.slice(thirdTab + 1);

        if (!name || name === '.' || name === '..') continue;

        const type: FsEntry['type'] = rawType === 'd'
            ? 'dir'
            : rawType === 'l'
                ? 'symlink'
                : 'file';

        const size = Number.parseInt(rawSize, 10);
        const epochSeconds = Number.parseFloat(rawEpoch);
        const modifiedMs = Number.isFinite(epochSeconds) ? Math.trunc(epochSeconds * 1000) : 0;

        entries.push({
            name,
            type,
            size: Number.isFinite(size) && size >= 0 ? size : 0,
            modifiedAt: new Date(modifiedMs).toISOString(),
        });
    }

    entries.sort((a, b) => {
        if (a.type === 'dir' && b.type !== 'dir') return -1;
        if (a.type !== 'dir' && b.type === 'dir') return 1;
        return a.name.localeCompare(b.name);
    });

    return entries;
}

export async function listNamedVolumeDirectory(params: {
    serverId: number;
    image: string;
    mountKey: string;
    apiPath?: string;
    runOneShot?: RunOneShotFn;
}): Promise<{ apiPath: string; entries: FsEntry[] }> {
    const apiPath = normalizeVolumeApiPath(params.apiPath);
    const targetPath = apiPath === '/' ? '/src' : `/src${apiPath}`;
    const volumeName = buildManagedVolumeName(params.serverId, params.mountKey);

    const runOneShot: RunOneShotFn = params.runOneShot ?? (async (spec) => {
        const { runOneShotContainer } = await import('../utils/docker/containers.js');
        return runOneShotContainer(spec);
    });

    const result = await runOneShot({
        image: params.image,
        namePrefix: `list-vol-${params.serverId}`,
        entrypoint: [],
        user: '0:0',
        networkMode: 'none',
        cmd: ['sh', '-c', LIST_VOLUME_SCRIPT, '--', targetPath],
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

    if (result.exitCode === 21) {
        throw Object.assign(new Error('Symbolic links are not allowed'), { statusCode: 400 });
    }
    if (result.exitCode === 22) {
        throw Object.assign(new Error('Path not found'), { statusCode: 404 });
    }
    if (result.exitCode === 23) {
        throw Object.assign(new Error('Path is not a directory'), { statusCode: 400 });
    }
    if (result.exitCode !== 0) {
        logError('SERVICE:FILE_EXPLORER:VOLUME_LIST', new Error(result.stderr || 'volume list failed'), {
            serverId: params.serverId,
            mountKey: params.mountKey,
            apiPath,
            exitCode: result.exitCode,
        });
        throw Object.assign(
            new Error(`Failed to list files inside named volume "${params.mountKey}"`),
            { statusCode: 500 }
        );
    }

    return {
        apiPath,
        entries: parseVolumeListOutput(result.stdout),
    };
}
