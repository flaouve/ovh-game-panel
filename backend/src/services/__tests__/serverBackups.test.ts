import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    resolveBackupCapabilities,
    resolveBackupMode,
} from '../backupMode.js';

const noOvhcloud = () => ({ hasBackupList: false, hasBackupCreate: false });
const fullOvhcloud = () => ({ hasBackupList: true, hasBackupCreate: true });

const linuxgsmMetadata = JSON.stringify({
    shortname: 'mc',
    gameservername: 'mcserver',
    gamename: 'Minecraft',
});

function makeServer(overrides: Record<string, unknown> = {}) {
    return {
        id: 1,
        name: 'Test',
        provider: 'external',
        catalog_id: null,
        docker_image: 'custom/image:latest',
        docker_image_digest: null,
        status: 'running',
        desired_state: 'running',
        container_status: 'running',
        health_status: 'none',
        docker_container_id: 'container-1',
        docker_container_name: 'gamepanel-1',
        ports_json: '{"tcp":[],"udp":[]}',
        healthcheck_json: null,
        resource_limits_json: null,
        mounts_json: '[]',
        env_json: '[]',
        runtime_config_json: '{}',
        provider_metadata_json: '{}',
        last_error: null,
        created_at: '2026-12-29T00:00:00.000Z',
        updated_at: '2026-12-29T00:00:00.000Z',
        ...overrides,
    } as any;
}

describe('backupMode capabilities & mode selection', () => {
    it('reports supportsNativeBackup=false and supportsFullSnapshot=true for custom/external images with container', () => {
        const caps = resolveBackupCapabilities(makeServer({ provider: 'external' }), noOvhcloud);
        assert.deepEqual(caps, {
            supportsNativeBackup: false,
            supportsFullSnapshot: true,
        });
    });

    it('reports supportsNativeBackup=true and supportsFullSnapshot=true for LinuxGSM servers with container', () => {
        const caps = resolveBackupCapabilities(
            makeServer({
                provider: 'linuxgsm',
                provider_metadata_json: linuxgsmMetadata,
            }),
            noOvhcloud
        );
        assert.deepEqual(caps, {
            supportsNativeBackup: true,
            supportsFullSnapshot: true,
        });
    });

    it('reports supportsNativeBackup=false for OVHcloud images without native backup.create', () => {
        const caps = resolveBackupCapabilities(
            makeServer({ provider: 'ovhcloud' }),
            () => ({ hasBackupList: true, hasBackupCreate: false })
        );
        assert.deepEqual(caps, {
            supportsNativeBackup: false,
            supportsFullSnapshot: true,
        });
    });

    it('reports supportsFullSnapshot=false when container id is missing', () => {
        const caps = resolveBackupCapabilities(
            makeServer({ provider: 'external', docker_container_id: null }),
            noOvhcloud
        );
        assert.deepEqual(caps, {
            supportsNativeBackup: false,
            supportsFullSnapshot: false,
        });
    });

    it('defaults to full-image for custom/external servers and native for native-capable servers', () => {
        assert.equal(resolveBackupMode(makeServer({ provider: 'external' }), undefined, noOvhcloud), 'full-image');
        assert.equal(resolveBackupMode(makeServer({ provider: 'ovhcloud' }), undefined, fullOvhcloud), 'native');
        assert.equal(
            resolveBackupMode(
                makeServer({
                    provider: 'linuxgsm',
                    provider_metadata_json: linuxgsmMetadata,
                }),
                undefined,
                noOvhcloud
            ),
            'native'
        );
    });

    it('validates explicit mode values and rejects unknown or unsupported modes', () => {
        const external = makeServer({ provider: 'external' });
        assert.equal(resolveBackupMode(external, 'full-image', noOvhcloud), 'full-image');
        assert.throws(() => resolveBackupMode(external, 'native', noOvhcloud), /not supported/i);
        assert.throws(() => resolveBackupMode(external, 'invalid-mode', noOvhcloud), /Invalid backup mode/i);
    });
});
