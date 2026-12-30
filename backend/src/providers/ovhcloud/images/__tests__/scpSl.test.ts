import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    buildScpSlProviderMetadata,
    getOvhcloudScpSlImage,
    hasScpSlBackupsMount,
    normalizeScpSlEnv,
    resolveScpSlContainerArchivePath,
    SCP_SL_EXILED_IMAGE_ID,
    SCP_SL_IMAGE_ID,
} from '../scpSl.js';
import { getOvhcloudScpSlMetadata } from '../../../serverMetadata.js';
import type { GameServerRow } from '../../../../types/gameServer.js';

function makeServer(overrides: Partial<GameServerRow> = {}): GameServerRow {
    return {
        id: 1,
        name: 'scp-test',
        provider: 'ovhcloud',
        catalog_id: SCP_SL_IMAGE_ID,
        docker_image: 'ghcr.io/flaouve/pal-game-images-scp-sl:1.1.0',
        docker_image_digest: null,
        docker_container_id: 'container-1',
        provider_metadata_json: JSON.stringify(buildScpSlProviderMetadata({ imageId: SCP_SL_IMAGE_ID, variant: 'vanilla' })),
        runtime_config_json: JSON.stringify({ volumeUid: 10001, volumeGid: 10001 }),
        mounts_json: JSON.stringify([
            { root: 'data', target: '/data', mode: 'rw' },
            { root: 'backup', target: '/backups', mode: 'rw' },
        ]),
        ports_json: JSON.stringify({ tcp: [], udp: [{ host: 7777, container: 7777 }] }),
        env_json: JSON.stringify([]),
        healthcheck_json: null,
        resource_limits_json: null,
        status: 'stopped',
        health_status: 'unknown',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        ...overrides,
    } as GameServerRow;
}

describe('SCP:SL image & env validation', () => {
    it('recognizes scp-sl and scp-sl-exiled imageIds and rejects unknown ids', () => {
        assert.deepEqual(getOvhcloudScpSlImage(SCP_SL_IMAGE_ID), { imageId: 'scp-sl', variant: 'vanilla' });
        assert.deepEqual(getOvhcloudScpSlImage(SCP_SL_EXILED_IMAGE_ID), { imageId: 'scp-sl-exiled', variant: 'exiled' });
        assert.equal(getOvhcloudScpSlImage('minecraft-paper-java21'), null);
        assert.equal(getOvhcloudScpSlImage(''), null);
    });

    it('accepts valid SCP:SL and EXILED env values', () => {
        const result = normalizeScpSlEnv([
            'SERVER_PORT=7777',
            'AUTO_UPDATE=true',
            'VALIDATE_ON_UPDATE=false',
            'STEAM_BETA=public-beta',
            'STEAM_BETA_PASSWORD=',
            'EXILED_AUTO_UPDATE=true',
            'EXILED_VERSION=9.15.3',
            'EXILED_PRE_RELEASE=false',
            'SERVER_CONFIG_DIR=/data/config',
            'SCP_SL_EXTRA_ARGS=--nographics',
            'ACCEPT_SCPSL_EULA=TRUE',
        ]);
        assert.equal(result.length, 11);
    });

    it('rejects blocked loader/shell environment variables', () => {
        assert.throws(() => normalizeScpSlEnv(['LD_PRELOAD=/tmp/evil.so']), /Disallowed environment variable/);
        assert.throws(() => normalizeScpSlEnv(['PATH=/tmp']), /Disallowed environment variable/);
        assert.throws(() => normalizeScpSlEnv(['BASH_ENV=/tmp/pwn']), /Disallowed environment variable/);
    });

    it('rejects control characters, invalid SERVER_PORT, invalid beta/version refs, and escaping SERVER_CONFIG_DIR', () => {
        assert.throws(() => normalizeScpSlEnv(['SCP_SL_EXTRA_ARGS=foo\nbar']), /control characters/);
        assert.throws(() => normalizeScpSlEnv(['SERVER_PORT=0']), /SERVER_PORT/);
        assert.throws(() => normalizeScpSlEnv(['SERVER_PORT=70000']), /SERVER_PORT/);
        assert.throws(() => normalizeScpSlEnv(['STEAM_BETA=bad branch;rm']), /STEAM_BETA/);
        assert.throws(() => normalizeScpSlEnv(['EXILED_VERSION=../1.0']), /EXILED_VERSION/);
        assert.throws(() => normalizeScpSlEnv(['SERVER_CONFIG_DIR=/etc/passwd']), /SERVER_CONFIG_DIR/);
        assert.throws(() => normalizeScpSlEnv(['SERVER_CONFIG_DIR=/data/../etc']), /SERVER_CONFIG_DIR/);
    });
});

describe('SCP:SL metadata & backup archive path safety', () => {
    it('matches only ovhcloud scp-sl servers (vanilla and exiled)', () => {
        const vanilla = getOvhcloudScpSlMetadata(makeServer());
        assert.equal(vanilla.family, 'scp-sl');
        assert.equal(vanilla.edition, 'vanilla');
        assert.equal(vanilla.serverType, 'scp-sl');

        const exiled = getOvhcloudScpSlMetadata(
            makeServer({
                catalog_id: SCP_SL_EXILED_IMAGE_ID,
                provider_metadata_json: JSON.stringify(buildScpSlProviderMetadata({ imageId: SCP_SL_EXILED_IMAGE_ID, variant: 'exiled' })),
            })
        );
        assert.equal(exiled.family, 'scp-sl');
        assert.equal(exiled.edition, 'exiled');

        assert.throws(() => getOvhcloudScpSlMetadata(makeServer({ provider: 'linuxgsm' })), /only available for OVHcloud/);
        assert.throws(
            () =>
                getOvhcloudScpSlMetadata(
                    makeServer({ provider_metadata_json: JSON.stringify({ imageId: 'valheim', family: 'valheim', serverType: 'valheim' }) })
                ),
            /SCP:SL/
        );
    });

    it('normalizes canonical archive paths under /backups and rejects traversal', () => {
        assert.equal(resolveScpSlContainerArchivePath('/scp-sl-backup.tar.gz'), '/backups/scp-sl-backup.tar.gz');
        assert.equal(resolveScpSlContainerArchivePath('sub/backup.tgz'), '/backups/sub/backup.tgz');
        assert.throws(() => resolveScpSlContainerArchivePath('../../etc/passwd'), /escapes \/backups/);
        assert.throws(() => resolveScpSlContainerArchivePath('/'), /escapes \/backups/);
        assert.throws(() => resolveScpSlContainerArchivePath(''), /Invalid backup archive path/);
        assert.throws(() => resolveScpSlContainerArchivePath('bad\nname.tar.gz'), /Invalid backup archive path/);
    });

    it('accepts /backups mount with either backup or backups key (BUG-06)', () => {
        assert.equal(hasScpSlBackupsMount([{ key: 'backup', containerPath: '/backups', mode: 'bind' }]), true);
        assert.equal(hasScpSlBackupsMount([{ key: 'backups', containerPath: '/backups', mode: 'volume' }]), true);
        assert.equal(hasScpSlBackupsMount([{ key: 'data', containerPath: '/data', mode: 'volume' }]), false);
        assert.equal(hasScpSlBackupsMount([{ key: 'backups', containerPath: '/other', mode: 'volume' }]), false);
    });
});
