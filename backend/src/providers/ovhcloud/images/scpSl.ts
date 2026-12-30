import path from 'node:path';
import { normalizeEnvPayload } from '../../installPayload.js';

export const SCP_SL_IMAGE_ID = 'scp-sl';
export const SCP_SL_EXILED_IMAGE_ID = 'scp-sl-exiled';
export const SCP_SL_BACKUP_EXTENSIONS = ['.tar.gz', '.tgz'];

export type OvhcloudScpSlVariant = 'vanilla' | 'exiled';

export type OvhcloudScpSlImage = {
    imageId: typeof SCP_SL_IMAGE_ID | typeof SCP_SL_EXILED_IMAGE_ID;
    variant: OvhcloudScpSlVariant;
};

const BLOCKED_ENV_KEYS = new Set([
    'LD_PRELOAD',
    'LD_LIBRARY_PATH',
    'LD_AUDIT',
    'BASH_ENV',
    'ENV',
    'PATH',
    'HOME',
    'SHELL',
    'IFS',
]);

const SAFE_REF_RE = /^[A-Za-z0-9._-]{0,64}$/;

export function getOvhcloudScpSlImage(imageId: string): OvhcloudScpSlImage | null {
    if (imageId === SCP_SL_IMAGE_ID) {
        return { imageId: SCP_SL_IMAGE_ID, variant: 'vanilla' };
    }
    if (imageId === SCP_SL_EXILED_IMAGE_ID) {
        return { imageId: SCP_SL_EXILED_IMAGE_ID, variant: 'exiled' };
    }
    return null;
}

export function normalizeScpSlEnv(payload: unknown): string[] {
    const entries = normalizeEnvPayload(payload);

    for (const entry of entries) {
        const eqIndex = entry.indexOf('=');
        const key = eqIndex >= 0 ? entry.slice(0, eqIndex) : entry;
        const value = eqIndex >= 0 ? entry.slice(eqIndex + 1) : '';

        if (BLOCKED_ENV_KEYS.has(key)) {
            throw Object.assign(new Error(`Disallowed environment variable for SCP:SL: ${key}`), { statusCode: 400 });
        }

        if (/[\0\r\n]/.test(value)) {
            throw Object.assign(new Error(`Invalid control characters in environment variable: ${key}`), { statusCode: 400 });
        }

        if (key === 'SERVER_PORT' && value !== '') {
            const port = Number(value);
            if (!Number.isInteger(port) || port < 1 || port > 65535) {
                throw Object.assign(new Error('SERVER_PORT must be an integer between 1 and 65535'), { statusCode: 400 });
            }
        }

        if (key === 'SERVER_CONFIG_DIR' && value !== '') {
            const hasTraversal = value.split('/').some((seg) => seg === '..');
            if (!value.startsWith('/data') || (value !== '/data' && !value.startsWith('/data/')) || hasTraversal) {
                throw Object.assign(new Error('SERVER_CONFIG_DIR must stay within /data'), { statusCode: 400 });
            }
        }

        if (key === 'STEAM_BETA' && !SAFE_REF_RE.test(value)) {
            throw Object.assign(new Error('STEAM_BETA contains invalid characters'), { statusCode: 400 });
        }

        if (key === 'EXILED_VERSION' && !SAFE_REF_RE.test(value)) {
            throw Object.assign(new Error('EXILED_VERSION contains invalid characters'), { statusCode: 400 });
        }
    }

    return entries;
}

export function hasScpSlBackupsMount(
    mounts: ReadonlyArray<{ key?: string; containerPath?: string }>,
): boolean {
    return mounts.some((mount) => mount.containerPath === '/backups');
}

export function resolveScpSlContainerArchivePath(resolvedApiPath: string): string {
    const trimmed = resolvedApiPath.trim();
    if (!trimmed || /[\0\r\n]/.test(trimmed)) {
        throw Object.assign(new Error('Invalid backup archive path'), { statusCode: 400 });
    }

    const relative = trimmed.replace(/^\/+/, '');
    const containerPath = path.posix.resolve('/backups', relative);
    if (!containerPath.startsWith('/backups/') || containerPath === '/backups') {
        throw Object.assign(new Error('Backup archive path escapes /backups'), { statusCode: 400 });
    }

    return containerPath;
}

export function buildScpSlProviderMetadata(
    image: OvhcloudScpSlImage
): Record<string, unknown> {
    return {
        imageId: image.imageId,
        family: 'scp-sl',
        edition: image.variant,
        serverType: 'scp-sl',
        capabilities: {
            backup: {
                type: 'script',
                script: '/app/backup.sh',
                extensions: SCP_SL_BACKUP_EXTENSIONS,
                supportsCold: true,
            },
            restore: {
                type: 'script',
                script: '/app/restore.sh',
                extensions: SCP_SL_BACKUP_EXTENSIONS,
            },
            consoleCommand: {
                type: 'script',
                script: '/app/send-command.sh',
            },
        },
    };
}
