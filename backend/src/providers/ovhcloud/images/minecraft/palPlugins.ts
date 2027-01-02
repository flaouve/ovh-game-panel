import type { GameServerRow } from '../../../../types/gameServer.js';
import * as dockerUtils from '../../../../utils/docker.js';
import { getOvhcloudMinecraftMetadata } from '../../../serverMetadata.js';
import { isPalMinecraftImageId } from '../minecraft.js';

export type PalMinecraftPluginEntry = {
    name: string;
    status: 'enabled' | 'disabled';
    size_bytes: number;
};

export type PalPluginScriptResult = {
    ok: boolean;
    exitCode: number;
    stdout: string;
    stderr: string;
};

const PLUGIN_NAME_RE = /^[A-Za-z0-9._+() -]{1,160}$/;
const MODRINTH_SLUG_RE = /^[A-Za-z0-9._-]{1,128}$/;
const SAFE_REF_RE = /^[A-Za-z0-9._-]{1,64}$/;
const SAFE_LOADER_RE = /^[A-Za-z0-9_-]{1,32}$/;

export function isPalMinecraftServer(server: GameServerRow): boolean {
    if (server.provider !== 'ovhcloud') return false;
    if (isPalMinecraftImageId(server.catalog_id)) return true;
    const image = server.docker_image?.toLowerCase() ?? '';
    return image.includes('pal-game-images-minecraft');
}

export function assertPalMinecraftServer(server: GameServerRow): void {
    getOvhcloudMinecraftMetadata(server);
    if (!isPalMinecraftServer(server)) {
        throw Object.assign(
            new Error('Script-based plugin management is only available for Pal Minecraft images'),
            { statusCode: 501 }
        );
    }
}

export function validatePalPluginName(raw: unknown): string {
    if (typeof raw !== 'string') {
        throw Object.assign(new Error('Plugin name must be a string'), { statusCode: 400 });
    }
    const name = raw.trim();
    if (!name || name.includes('/') || name.includes('\\') || name.includes('..') || !PLUGIN_NAME_RE.test(name)) {
        throw Object.assign(new Error('Invalid plugin name'), { statusCode: 400 });
    }
    return name;
}

export function validateModrinthProject(raw: unknown): string {
    if (typeof raw !== 'string') {
        throw Object.assign(new Error('Modrinth project slug/id must be a string'), { statusCode: 400 });
    }
    const slug = raw.trim();
    if (!MODRINTH_SLUG_RE.test(slug) || slug.includes('..')) {
        throw Object.assign(new Error('Invalid Modrinth project slug/id'), { statusCode: 400 });
    }
    return slug;
}

export function validateModrinthOptionalRef(raw: unknown, fieldName: string): string | undefined {
    if (raw === undefined || raw === null || raw === '') return undefined;
    if (typeof raw !== 'string') {
        throw Object.assign(new Error(`${fieldName} must be a string`), { statusCode: 400 });
    }
    const value = raw.trim();
    if (!value) return undefined;
    if (!SAFE_REF_RE.test(value) || value.includes('..')) {
        throw Object.assign(new Error(`Invalid ${fieldName}`), { statusCode: 400 });
    }
    return value;
}

export function validateModrinthLoader(raw: unknown): string | undefined {
    if (raw === undefined || raw === null || raw === '') return undefined;
    if (typeof raw !== 'string') {
        throw Object.assign(new Error('loader must be a string'), { statusCode: 400 });
    }
    const value = raw.trim().toLowerCase();
    if (!value) return undefined;
    if (!SAFE_LOADER_RE.test(value)) {
        throw Object.assign(new Error('Invalid loader'), { statusCode: 400 });
    }
    return value;
}

async function execPalScript(
    server: GameServerRow & { docker_container_id: string },
    cmd: string[]
): Promise<PalPluginScriptResult> {
    assertPalMinecraftServer(server);
    const status = await dockerUtils.checkContainerStatus(server.docker_container_id);
    if (status !== 'running') {
        throw Object.assign(
            new Error(`Plugin script requires a running container; current status is ${status}`),
            { statusCode: 409 }
        );
    }

    const result = await dockerUtils.execInContainer(server.docker_container_id, cmd, {
        user: 'gameserver',
        workdir: '/app',
    });

    return {
        ok: result.exitCode === 0,
        exitCode: result.exitCode,
        stdout: result.stdout,
        stderr: result.stderr,
    };
}

export async function listPalMinecraftPlugins(
    server: GameServerRow & { docker_container_id: string }
): Promise<PalMinecraftPluginEntry[]> {
    const result = await execPalScript(server, ['/app/plugins-list.sh', '--json']);
    if (!result.ok) {
        throw Object.assign(
            new Error(result.stderr.trim() || `plugins-list.sh failed (exitCode=${result.exitCode})`),
            { statusCode: 502 }
        );
    }

    try {
        const parsed = JSON.parse(result.stdout.trim() || '[]');
        if (!Array.isArray(parsed)) return [];
        return parsed.filter(
            (entry): entry is PalMinecraftPluginEntry =>
                entry &&
                typeof entry === 'object' &&
                typeof entry.name === 'string' &&
                (entry.status === 'enabled' || entry.status === 'disabled') &&
                typeof entry.size_bytes === 'number'
        );
    } catch {
        throw Object.assign(new Error('Failed to parse plugins-list.sh JSON output'), { statusCode: 502 });
    }
}

export async function setPalMinecraftPluginEnabled(
    server: GameServerRow & { docker_container_id: string },
    rawName: unknown,
    enabled: boolean
): Promise<PalPluginScriptResult> {
    const name = validatePalPluginName(rawName);
    const script = enabled ? '/app/plugin-enable.sh' : '/app/plugin-disable.sh';
    return execPalScript(server, [script, name]);
}

export async function installPalMinecraftModrinthPlugin(
    server: GameServerRow & { docker_container_id: string },
    input: { project: unknown; mcVersion?: unknown; loader?: unknown }
): Promise<PalPluginScriptResult> {
    const project = validateModrinthProject(input.project);
    const mcVersion = validateModrinthOptionalRef(input.mcVersion, 'mcVersion');
    const loader = validateModrinthLoader(input.loader);

    const args = ['/app/modrinth-install.sh', project];
    if (mcVersion || loader) {
        args.push(mcVersion ?? 'any');
    }
    if (loader) {
        args.push(loader);
    }

    return execPalScript(server, args);
}
