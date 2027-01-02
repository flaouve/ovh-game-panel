import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    buildMinecraftProviderMetadata,
    getOvhcloudMinecraftImage,
    normalizeMinecraftEnv,
    PAL_MINECRAFT_IMAGE_ID,
} from '../minecraft.js';

describe('Pal Minecraft image & env validation', () => {
    it('recognizes pal-minecraft with source metadata and plugin script capabilities', () => {
        const image = getOvhcloudMinecraftImage(PAL_MINECRAFT_IMAGE_ID);
        assert.deepEqual(image, {
            imageId: 'pal-minecraft',
            edition: 'java',
            serverType: 'paper',
            javaVersion: 25,
            source: 'pal-game-images',
        });

        const metadata = buildMinecraftProviderMetadata(image);
        assert.equal(metadata.family, 'minecraft');
        assert.equal(metadata.edition, 'java');
        assert.equal(metadata.serverType, 'paper');
        assert.equal(metadata.source, 'pal-game-images');
        const caps = metadata.capabilities as Record<string, Record<string, unknown>>;
        assert.equal(caps.plugins.list, '/app/plugins-list.sh');
        assert.equal(caps.plugins.enable, '/app/plugin-enable.sh');
        assert.equal(caps.plugins.disable, '/app/plugin-disable.sh');
        assert.equal(caps.plugins.modrinthSearch, '/app/modrinth-search.sh');
        assert.equal(caps.plugins.modrinthInstall, '/app/modrinth-install.sh');
    });

    it('accepts valid Pal Minecraft engine and runtime env values', () => {
        const image = getOvhcloudMinecraftImage(PAL_MINECRAFT_IMAGE_ID)!;
        const result = normalizeMinecraftEnv(image, [
            'SERVER_TYPE=purpur',
            'MINECRAFT_VERSION=26.3',
            'SERVER_BUILD=latest',
            'SERVER_PORT=25565',
            'SERVER_MEMORY=4G',
            'EULA=TRUE',
            'AUTO_UPDATE=true',
            'USE_AIKAR_FLAGS=true',
            'SYNC_SERVER_PROPERTIES=true',
            'CUSTOM_JAR_URL=https://example.com/server.jar',
        ]);
        assert.equal(result.length, 10);
    });

    it('rejects blocked env vars, invalid SERVER_TYPE, bad memory/port, and non-http CUSTOM_JAR_URL', () => {
        const image = getOvhcloudMinecraftImage(PAL_MINECRAFT_IMAGE_ID)!;
        assert.throws(() => normalizeMinecraftEnv(image, ['LD_PRELOAD=/tmp/x.so']), /Disallowed environment variable/);
        assert.throws(() => normalizeMinecraftEnv(image, ['SERVER_TYPE=invalid']), /Unsupported SERVER_TYPE/);
        assert.throws(() => normalizeMinecraftEnv(image, ['SERVER_MEMORY=4TB']), /SERVER_MEMORY/);
        assert.throws(() => normalizeMinecraftEnv(image, ['SERVER_PORT=99999']), /SERVER_PORT/);
        assert.throws(() => normalizeMinecraftEnv(image, ['MINECRAFT_VERSION=bad;ver']), /MINECRAFT_VERSION/);
        assert.throws(() => normalizeMinecraftEnv(image, ['CUSTOM_JAR_URL=file:///etc/passwd']), /http or https/);
    });
});
