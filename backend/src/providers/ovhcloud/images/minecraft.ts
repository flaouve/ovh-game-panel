import { normalizeEnvPayload } from '../../installPayload.js';

export type OvhcloudMinecraftEdition = 'java' | 'bedrock';
export type OvhcloudMinecraftServerType = 'vanilla' | 'paper' | 'fabric' | 'neoforge' | 'forge' | 'bedrock';

export type OvhcloudMinecraftImage = {
    imageId: string;
    edition: OvhcloudMinecraftEdition;
    serverType: OvhcloudMinecraftServerType;
    javaVersion: number | null;
    source?: 'pal-game-images';
};

export const PAL_MINECRAFT_IMAGE_ID = 'pal-minecraft';

export const PAL_MINECRAFT_SERVER_TYPES = [
    'purpur',
    'leaf',
    'leaves',
    'paper',
    'folia',
    'velocity',
    'vanilla',
    'custom',
] as const;

const JAVA_IMAGE_RE = /^minecraft-(java-edition|paper|fabric|neoforge|forge)-java(8|17|21|25)$/;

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
const MEMORY_RE = /^\d+[MGmg]$/;

export const MINECRAFT_BACKUP_EXTENSIONS = ['.tar.gz'];

function javaServerTypeFromImageKind(kind: string): Exclude<OvhcloudMinecraftServerType, 'bedrock'> {
    if (kind === 'java-edition') return 'vanilla';
    return kind as Exclude<OvhcloudMinecraftServerType, 'bedrock'>;
}

export function isPalMinecraftImageId(imageId: string | null | undefined): boolean {
    return imageId === PAL_MINECRAFT_IMAGE_ID;
}

export function getOvhcloudMinecraftImage(imageId: string): OvhcloudMinecraftImage | null {
    if (imageId === PAL_MINECRAFT_IMAGE_ID) {
        return {
            imageId: PAL_MINECRAFT_IMAGE_ID,
            edition: 'java',
            serverType: 'paper',
            javaVersion: 25,
            source: 'pal-game-images',
        };
    }

    if (imageId === 'minecraft-bedrock-edition') {
        return {
            imageId,
            edition: 'bedrock',
            serverType: 'bedrock',
            javaVersion: null,
        };
    }

    const match = JAVA_IMAGE_RE.exec(imageId);
    if (!match) return null;

    const serverType = javaServerTypeFromImageKind(match[1]);
    return {
        imageId,
        edition: 'java',
        serverType,
        javaVersion: Number(match[2]),
    };
}

export function normalizePalMinecraftEnv(payload: unknown): string[] {
    const entries = normalizeEnvPayload(payload);

    for (const entry of entries) {
        const eqIndex = entry.indexOf('=');
        const key = eqIndex >= 0 ? entry.slice(0, eqIndex) : entry;
        const value = eqIndex >= 0 ? entry.slice(eqIndex + 1) : '';

        if (BLOCKED_ENV_KEYS.has(key)) {
            throw Object.assign(new Error(`Disallowed environment variable for Minecraft: ${key}`), { statusCode: 400 });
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

        if (key === 'SERVER_TYPE' && value !== '') {
            if (!PAL_MINECRAFT_SERVER_TYPES.includes(value.toLowerCase() as typeof PAL_MINECRAFT_SERVER_TYPES[number])) {
                throw Object.assign(new Error(`Unsupported SERVER_TYPE: ${value}`), { statusCode: 400 });
            }
        }

        if (key === 'SERVER_MEMORY' && value !== '' && !MEMORY_RE.test(value)) {
            throw Object.assign(new Error('SERVER_MEMORY must match e.g. 2G or 1024M'), { statusCode: 400 });
        }

        if ((key === 'MINECRAFT_VERSION' || key === 'SERVER_BUILD') && !SAFE_REF_RE.test(value)) {
            throw Object.assign(new Error(`${key} contains invalid characters`), { statusCode: 400 });
        }

        if (key === 'CUSTOM_JAR_URL' && value !== '') {
            let parsed: URL;
            try {
                parsed = new URL(value);
            } catch {
                throw Object.assign(new Error('CUSTOM_JAR_URL must be a valid HTTP(S) URL'), { statusCode: 400 });
            }
            if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
                throw Object.assign(new Error('CUSTOM_JAR_URL must use http or https'), { statusCode: 400 });
            }
        }
    }

    return entries;
}

export function normalizeMinecraftEnv(
    image: OvhcloudMinecraftImage,
    payload: unknown
): string[] {
    if (image.source === 'pal-game-images') {
        return normalizePalMinecraftEnv(payload);
    }
    return normalizeEnvPayload(payload);
}

export function buildMinecraftProviderMetadata(image: OvhcloudMinecraftImage): Record<string, unknown> {
    const isPal = image.source === 'pal-game-images';
    return {
        imageId: image.imageId,
        family: 'minecraft',
        edition: image.edition,
        serverType: image.serverType,
        javaVersion: image.javaVersion,
        ...(isPal ? { source: 'pal-game-images' } : {}),
        capabilities: {
            backup: {
                type: 'script',
                script: '/app/backup.sh',
                extensions: MINECRAFT_BACKUP_EXTENSIONS,
                supportsCold: true,
                ...(isPal ? {} : { includeServerArtifactEnv: 'BACKUP_INCLUDE_SERVER_ARTIFACT' }),
            },
            restore: {
                type: 'script',
                script: '/app/restore.sh',
                extensions: MINECRAFT_BACKUP_EXTENSIONS,
            },
            consoleCommand: {
                type: 'script',
                script: '/app/send-command.sh',
            },
            ...(isPal
                ? {
                    plugins: {
                        type: 'script',
                        list: '/app/plugins-list.sh',
                        enable: '/app/plugin-enable.sh',
                        disable: '/app/plugin-disable.sh',
                        modrinthSearch: '/app/modrinth-search.sh',
                        modrinthInstall: '/app/modrinth-install.sh',
                    },
                }
                : {}),
        },
    };
}
