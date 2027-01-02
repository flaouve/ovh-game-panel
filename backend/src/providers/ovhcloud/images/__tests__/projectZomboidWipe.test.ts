import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildProjectZomboidSoftWipeTargets } from '../projectZomboid/wipeTargets.js';

describe('buildProjectZomboidSoftWipeTargets', () => {
    it('maps whitespace in PZ_SERVERNAME to underscores for Saves/Multiplayer', () => {
        const targets = buildProjectZomboidSoftWipeTargets('Pal Labs');
        assert.deepEqual(targets, [
            '/zomboid/Saves/Multiplayer/Pal_Labs',
            '/zomboid/Saves/Multiplayer/Pal Labs',
        ]);
    });

    it('returns a single target when PZ_SERVERNAME has no whitespace', () => {
        const targets = buildProjectZomboidSoftWipeTargets('servertest');
        assert.deepEqual(targets, ['/zomboid/Saves/Multiplayer/servertest']);
    });
});
