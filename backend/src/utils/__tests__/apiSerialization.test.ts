import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    redactServerEnv,
    serializeGameServer,
    serializeGameServerWithInstallProgress,
    serializeInstallationInteraction,
    serializeInstallationProgress,
    serializeServerAction,
} from '../apiSerialization.js';
import type { GameServerRow } from '../../types/gameServer.js';

const baseServer: GameServerRow = {
    id: 7,
    name: 'Test Server',
    provider: 'ovhcloud',
    catalog_id: 'minecraft',
    docker_image: 'ghcr.io/example/mc:1.0.0',
    docker_image_digest: 'sha256:abc',
    status: 'running',
    desired_state: 'running',
    container_status: 'running',
    health_status: 'healthy',
    docker_container_id: 'cid-123',
    docker_container_name: 'gp-test-7',
    ports_json: JSON.stringify({ tcp: [{ host: 25565, container: 25565, label: 'Game' }], udp: [] }),
    healthcheck_json: null,
    resource_limits_json: null,
    mounts_json: JSON.stringify([]),
    env_json: JSON.stringify(['SECRET_KEY=supersecret', 'EULA=TRUE']),
    runtime_config_json: JSON.stringify({ restartPolicy: 'unless-stopped' }),
    provider_metadata_json: JSON.stringify({ game: 'minecraft' }),
    last_error: null,
    created_at: '2026-12-29T10:00:00.000Z',
    updated_at: '2026-12-29T11:00:00.000Z',
};

describe('apiSerialization', () => {
    it('serializes game servers and parses env entries into an object', () => {
        const serialized = serializeGameServer(baseServer);
        assert.equal(serialized.id, 7);
        assert.equal(serialized.name, 'Test Server');
        assert.deepEqual(serialized.env, { SECRET_KEY: 'supersecret', EULA: 'TRUE' });
        assert.deepEqual(serialized.runtimeConfig, { restartPolicy: 'unless-stopped' });
        assert.deepEqual(serialized.providerMetadata, { game: 'minecraft' });
    });

    it('redacts server env without mutating the original object', () => {
        const serialized = serializeGameServer(baseServer);
        const redacted = redactServerEnv(serialized);
        assert.deepEqual(redacted.env, {});
        assert.equal(serialized.env.SECRET_KEY, 'supersecret');
    });

    it('serializes install progress, interaction, and server action rows', () => {
        assert.equal(serializeInstallationProgress(null), undefined);

        const withProgress = serializeGameServerWithInstallProgress(baseServer, {
            id: 1,
            server_id: 7,
            progress_percent: 55,
            status: 'in_progress',
            error_message: null,
            started_at: '2026-12-29T10:00:00.000Z',
            completed_at: null,
            created_at: '2026-12-29T10:00:00.000Z',
            updated_at: '2026-12-29T10:05:00.000Z',
        });
        assert.equal(withProgress.installProgress?.progress, 55);
        assert.equal(withProgress.installProgress?.status, 'in_progress');
        assert.equal(withProgress.installProgress?.completedAt, null);

        const interaction = serializeInstallationInteraction({
            id: 2,
            server_id: 7,
            kind: 'auth',
            status: 'pending',
            payload_json: '{"step":"login"}',
            response_json: null,
            expires_at: '2026-12-29T12:00:00.000Z',
            created_at: '2026-12-29T11:00:00.000Z',
            updated_at: '2026-12-29T11:00:00.000Z',
        });
        assert.deepEqual(interaction.payload, { step: 'login' });
        assert.equal(interaction.response, null);

        const action = serializeServerAction({
            id: 3,
            server_id: 7,
            level: 'info',
            message: 'Started',
            actor_username: 'admin',
            timestamp: '2026-12-29T11:30:00.000Z',
        });
        assert.equal(action.actorUsername, 'admin');
        assert.equal(action.message, 'Started');
    });
});
