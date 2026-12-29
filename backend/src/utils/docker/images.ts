import { createWriteStream } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { docker } from './client.js';

export type ExportContainerImageOptions = {
    serverId: number;
    comment?: string;
};

/**
 * Commits the container's writable layer + base image into a temporary tag,
 * streams the resulting image tarball directly to `targetPath`, and always
 * removes the temporary tag afterwards.
 */
export async function exportContainerImageSnapshot(
    containerId: string,
    targetPath: string,
    options: ExportContainerImageOptions
): Promise<void> {
    const nonce = randomBytes(4).toString('hex');
    const repo = `gamepanel-snapshot-tmp-${options.serverId}-${nonce}`;
    const tag = 'latest';
    const fullRef = `${repo}:${tag}`;

    const container = docker.getContainer(containerId);
    let committed = false;

    try {
        await container.commit({
            repo,
            tag,
            comment: options.comment ?? `gamepanel full snapshot for server ${options.serverId}`,
        });
        committed = true;

        const imageStream = await docker.getImage(fullRef).get();
        await pipeline(imageStream, createWriteStream(targetPath));
    } finally {
        if (committed) {
            await docker.getImage(fullRef).remove({ force: true }).catch(() => {
                // Best-effort cleanup; do not mask primary error.
            });
        }
    }
}
