import path from 'node:path';

export type MountMode = 'volume' | 'bind';

export type MountsPayload = Array<{
    key?: unknown;
    containerPath?: unknown;
    mode?: unknown;
    hostPath?: unknown;
}>;

export type NormalizedMount = {
    key: string;
    containerPath: string;
    mode: MountMode;
    hostPath?: string;
};

const MOUNT_KEY_RE = /^[a-zA-Z0-9_-]{1,40}$/;
const BLOCKED_HOST_ROOTS = [
    '/etc',
    '/proc',
    '/sys',
    '/dev',
    '/boot',
    '/root',
    '/run',
    '/var/run',
    '/var/lib/docker',
    '/var/lib/containers',
    '/usr',
    '/bin',
    '/sbin',
    '/lib',
    '/lib64',
];

export function isBlockedHostPath(normalizedPath: string): boolean {
    return BLOCKED_HOST_ROOTS.some((root) => normalizedPath === root || normalizedPath.startsWith(`${root}/`));
}

function normalizeContainerPath(value: unknown): string {
    if (typeof value !== 'string') throw new Error('mount.containerPath must be a string');
    const normalized = value.trim();

    if (!normalized.startsWith('/')) {
        throw new Error('mount.containerPath must be an absolute container path');
    }
    if (normalized === '/') {
        throw new Error('mount.containerPath cannot be /');
    }
    if (normalized.includes('\0') || normalized.includes('\n') || normalized.includes('\r') || normalized.includes(':')) {
        throw new Error('mount.containerPath contains invalid characters');
    }

    return normalized.replace(/\/+$/, '') || normalized;
}

function normalizeMountMode(value: unknown, defaultMode: MountMode): MountMode {
    if (value === undefined || value === null || value === '') {
        return defaultMode;
    }
    if (value === 'volume' || value === 'bind') {
        return value;
    }
    throw new Error('mount.mode must be either "volume" or "bind"');
}

function normalizeHostPath(value: unknown): string {
    if (typeof value !== 'string') {
        throw new Error('mount.hostPath must be a string');
    }
    const trimmed = value.trim();
    if (!trimmed) {
        throw new Error('mount.hostPath must be a non-empty string');
    }
    if (trimmed.includes('\0') || trimmed.includes('\n') || trimmed.includes('\r') || trimmed.includes(':')) {
        throw new Error('mount.hostPath contains invalid characters');
    }
    if (!trimmed.startsWith('/')) {
        throw new Error('mount.hostPath must be an absolute path');
    }
    if (trimmed.split('/').some((segment) => segment === '..')) {
        throw new Error('mount.hostPath cannot contain ".." segments');
    }

    const normalized = path.posix.normalize(trimmed).replace(/\/+$/, '') || '/';
    if (normalized === '/') {
        throw new Error('mount.hostPath cannot be /');
    }
    if (normalized.endsWith('.sock')) {
        throw new Error('mount.hostPath cannot target a socket file');
    }
    if (isBlockedHostPath(normalized)) {
        throw new Error('mount.hostPath cannot target a protected system directory');
    }

    return normalized;
}

export function normalizeMountsPayload(
    payload: unknown,
    options?: { defaultMode?: MountMode },
): NormalizedMount[] | null {
    if (payload === undefined || payload === null) return null;
    if (!Array.isArray(payload)) throw new Error('mounts must be an array');

    const defaultMode: MountMode = options?.defaultMode ?? 'volume';
    const keys = new Set<string>();
    const paths = new Set<string>();
    const mounts: NormalizedMount[] = [];

    for (const raw of payload as MountsPayload) {
        if (!raw || typeof raw !== 'object') throw new Error('mount entry must be an object');

        const key = typeof raw.key === 'string' ? raw.key.trim() : '';
        if (!MOUNT_KEY_RE.test(key)) {
            throw new Error('mount.key must contain only letters, numbers, _ or - and be 1..40 chars');
        }

        const containerPath = normalizeContainerPath(raw.containerPath);
        const mode = normalizeMountMode(raw.mode, defaultMode);

        const hasHostPath = typeof raw.hostPath === 'string'
            ? raw.hostPath.trim().length > 0
            : raw.hostPath !== undefined && raw.hostPath !== null;

        let hostPath: string | undefined;
        if (hasHostPath) {
            if (mode === 'volume') {
                throw new Error('mount.hostPath is only allowed when mode is bind');
            }
            hostPath = normalizeHostPath(raw.hostPath);
        }

        if (keys.has(key)) throw new Error(`Duplicate mount key: ${key}`);
        if (paths.has(containerPath)) throw new Error(`Duplicate mount containerPath: ${containerPath}`);

        keys.add(key);
        paths.add(containerPath);
        mounts.push({
            key,
            containerPath,
            mode,
            ...(hostPath ? { hostPath } : {}),
        });
    }

    return mounts;
}
