import { promises as fs } from 'node:fs';
import type { GameServerRow } from '../../../../types/gameServer.js';
import { getServerMountTarget } from '../../../../services/fileExplorer.js';
import { listNamedVolumeDirectory } from '../../../../services/volumeFileListing.js';
import { resolveSafeChildPath } from '../../../../utils/fsBrowser.js';
import { resolveRustIdentity } from '../rust.js';

const RUST_SOFT_WIPE_KEEP = new Set(['cfg', 'companion.id']);

export async function resolveRustSoftWipeTargets(server: GameServerRow): Promise<string[]> {
    const identity = resolveRustIdentity(server);
    const saveApiPath = `/server/server/${identity}`;

    const target = await getServerMountTarget({ serverId: server.id, root: 'data' });
    if (target.kind === 'volume') {
        try {
            const listed = await listNamedVolumeDirectory({
                serverId: server.id,
                image: target.server.docker_image,
                mountKey: target.mountKey,
                apiPath: saveApiPath,
            });
            return listed.entries
                .filter((entry) => !RUST_SOFT_WIPE_KEEP.has(entry.name))
                .map((entry) => `${saveApiPath}/${entry.name}`);
        } catch (error) {
            if ((error as { statusCode?: number }).statusCode === 404) return [];
            throw error;
        }
    }

    const { absPath } = resolveSafeChildPath(target.rootDir, saveApiPath);

    let entries;
    try {
        entries = await fs.readdir(absPath, { withFileTypes: true });
    } catch (error) {
        if ((error as { code?: string }).code === 'ENOENT') return [];
        throw error;
    }

    return entries
        .filter((entry) => !RUST_SOFT_WIPE_KEEP.has(entry.name))
        .map((entry) => `${saveApiPath}/${entry.name}`);
}
