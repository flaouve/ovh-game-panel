import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    MAX_DOWNLOAD_TOKENS,
    consumeDownloadToken,
    createDownloadToken,
} from '../downloadTokens.js';

describe('downloadTokens', () => {
    it('creates and consumes a single-use token', () => {
        const { token, expiresInMs } = createDownloadToken({
            serverId: 1,
            userId: 2,
            root: 'data',
            path: '/world.zip',
        });

        assert.ok(token.length >= 32);
        assert.ok(expiresInMs > 0);

        const first = consumeDownloadToken(token);
        assert.deepEqual(first, {
            serverId: 1,
            userId: 2,
            root: 'data',
            path: '/world.zip',
        });

        // Single-use: second consume returns null
        assert.equal(consumeDownloadToken(token), null);
    });

    it('enforces a maximum active token cap', () => {
        assert.ok(Number.isInteger(MAX_DOWNLOAD_TOKENS) && MAX_DOWNLOAD_TOKENS > 0);
        const created: string[] = [];
        for (let i = 0; i < MAX_DOWNLOAD_TOKENS + 25; i++) {
            created.push(
                createDownloadToken({
                    serverId: i,
                    userId: 1,
                    root: 'data',
                    path: `/file-${i}.zip`,
                }).token
            );
        }

        // Oldest tokens were evicted when cap was exceeded
        assert.equal(consumeDownloadToken(created[0]), null);
        // Newest token is still valid
        const latest = created[created.length - 1];
        assert.equal(consumeDownloadToken(latest)?.serverId, MAX_DOWNLOAD_TOKENS + 24);

        // Cleanup remaining
        for (const t of created) consumeDownloadToken(t);
    });
});
