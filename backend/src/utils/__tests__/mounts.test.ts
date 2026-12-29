import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeMountsPayload } from '../mounts.js';
import { parseStoredMounts } from '../../providers/runtimeConfig.js';
import type { GameServerRow } from '../../types/gameServer.js';

function makeServerRow(mountsJson: string): GameServerRow {
    return {
        id: 1,
        name: 'test-server',
        provider: 'ovhcloud',
        catalog_id: 'minecraft',
        docker_image: 'ovhcom/minecraft:latest',
        docker_image_digest: null,
        status: 'stopped',
        desired_state: 'stopped',
        container_status: 'missing',
        health_status: 'none',
        docker_container_id: null,
        docker_container_name: null,
        ports_json: '{"tcp":[],"udp":[]}',
        healthcheck_json: null,
        resource_limits_json: null,
        mounts_json: mountsJson,
        env_json: '[]',
        runtime_config_json: '{}',
        provider_metadata_json: '{}',
        last_error: null,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
    };
}

describe('normalizeMountsPayload', () => {
    it('defaults mode to volume and omits hostPath when mode is omitted', () => {
        const result = normalizeMountsPayload([{ key: 'data', containerPath: '/data' }]);
        assert.deepEqual(result, [{ key: 'data', containerPath: '/data', mode: 'volume' }]);
        assert.equal('hostPath' in result![0], false);
    });

    it('accepts explicit mode bind without hostPath', () => {
        const result = normalizeMountsPayload([{ key: 'data', containerPath: '/data', mode: 'bind' }]);
        assert.deepEqual(result, [{ key: 'data', containerPath: '/data', mode: 'bind' }]);
        assert.equal(result![0].hostPath, undefined);
    });

    it('accepts explicit mode bind with hostPath', () => {
        const result = normalizeMountsPayload([
            { key: 'data', containerPath: '/data', mode: 'bind', hostPath: '/mnt/ssd/game' },
        ]);
        assert.deepEqual(result, [
            { key: 'data', containerPath: '/data', mode: 'bind', hostPath: '/mnt/ssd/game' },
        ]);
    });

    it('normalizes trailing slashes on hostPath', () => {
        const result = normalizeMountsPayload([
            { key: 'data', containerPath: '/data', mode: 'bind', hostPath: '/mnt/ssd/game/' },
        ]);
        assert.equal(result![0].hostPath, '/mnt/ssd/game');
    });

    it('throws when hostPath is provided with mode volume', () => {
        assert.throws(
            () => normalizeMountsPayload([
                { key: 'data', containerPath: '/data', mode: 'volume', hostPath: '/mnt/ssd/game' },
            ]),
            /mount\.hostPath is only allowed when mode is bind/,
        );
    });

    it('throws on invalid mode', () => {
        assert.throws(
            () => normalizeMountsPayload([
                { key: 'data', containerPath: '/data', mode: 'nfs' },
            ]),
            /mount\.mode must be either "volume" or "bind"/,
        );
    });

    it('rejects dangerous or invalid hostPath values', () => {
        const dangerousPaths = [
            'relative/path',
            '/',
            '/etc',
            '/etc/passwd',
            '/proc/1',
            '/sys/fs',
            '/dev/null',
            '/var/run/docker.sock',
            '/mnt/ssd/../etc',
            '/mnt/a\0b',
            '//etc/passwd',
            '/./etc',
            '/var//run/docker.sock',
            '/var/run/docker.sock/.',
            '/mnt/ssd:ro',
            '/var/lib/docker/volumes',
        ];

        for (const hostPath of dangerousPaths) {
            assert.throws(
                () => normalizeMountsPayload([
                    { key: 'data', containerPath: '/data', mode: 'bind', hostPath },
                ]),
                `Expected hostPath "${hostPath}" to be rejected`,
            );
        }
    });

    it('rejects containerPath containing ":"', () => {
        assert.throws(
            () => normalizeMountsPayload([
                { key: 'data', containerPath: '/data:ro', mode: 'volume' },
            ]),
            /mount\.containerPath contains invalid characters/,
        );
    });
});

describe('parseStoredMounts', () => {
    it('defaults legacy rows without mode to bind', () => {
        const server = makeServerRow('[{"key":"data","containerPath":"/data"}]');
        assert.deepEqual(parseStoredMounts(server), [
            { key: 'data', containerPath: '/data', mode: 'bind' },
        ]);
    });

    it('preserves mode volume on stored rows', () => {
        const server = makeServerRow('[{"key":"data","containerPath":"/data","mode":"volume"}]');
        assert.deepEqual(parseStoredMounts(server), [
            { key: 'data', containerPath: '/data', mode: 'volume' },
        ]);
    });

    it('preserves hostPath when mode is bind', () => {
        const server = makeServerRow('[{"key":"data","containerPath":"/data","mode":"bind","hostPath":"/mnt/ssd/game"}]');
        assert.deepEqual(parseStoredMounts(server), [
            { key: 'data', containerPath: '/data', mode: 'bind', hostPath: '/mnt/ssd/game' },
        ]);
    });
});
